(function(){
"use strict";
function __install(){
const __mods=window.__SONORA_MODS__;
if(!__mods)return false;
if(window.__SONORA_ARCHIVE_LOADED_ENGINES__&&window.__SONORA_ARCHIVE_LOADED_ENGINES__["cinema"])return true;
if(!__mods["cinema-scenes-archive-core.js"])__mods["cinema-scenes-archive-core.js"]=(function(){
const THREE = __mods["../../node_modules/three/build/three.module.js"];
const { SCALE_TIERS } = __mods["audio-ballistics.js"];
const { evalVolcanoTerrain, tileableFbm2D, tileableRidged2D } = __mods["cinema-math.js"];
const {
createVolcanicEmberSystem,
createKeplerDebrisSystem,
createDeepStarfield,
} = __mods["cinema-particles.js"];
const { NavierStokesSolver } = __mods["fluid-solver.js"];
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
const aScaleRot = new Float32Array(count * 4);
const aParams = new Float32Array(count * 4);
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
let gx = -ex;
let gz = -ez;
const len = Math.hypot(gx, gz);
if (len > 1e-4) {
gx = Math.max(-1, Math.min(1, gx / (len + 0.15)));
gz = Math.max(-1, Math.min(1, gz / (len + 0.15)));
} else {
const rx = x - centerX;
const rz = z - centerZ;
const rLen = Math.hypot(rx, rz) + 1e-4;
gx = (rx / rLen) * 0.45;
gz = (rz / rLen) * 0.45;
}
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
const stars = track(createDeepStarfield({ count: 3200, radius: 245, galaxyTilt: 0.55 }));
scene.add(stars.mesh);
const segX = 200;
const segZ = 148;
const terrainW = 210;
const terrainD = 128;
const terrainGeo = track(new THREE.PlaneGeometry(terrainW, terrainD, segX, segZ));
terrainGeo.rotateX(-Math.PI * 0.5);
const pos = terrainGeo.attributes.position;
const aMagma = new Float32Array(pos.count * 3);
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
color: 0x4e4a50,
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
const bgRangeGeo = track(new THREE.PlaneGeometry(340, 58, 128, 24));
const bgPos = bgRangeGeo.attributes.position;
for (let i = 0; i < bgPos.count; i++) {
const x = bgPos.getX(i);
const y = bgPos.getY(i);
const u = (x + 170) / 340;
const ridge = tileableRidged2D(u, 0.35, 7, 4, 211) * 18.0 + tileableFbm2D(u, 0.65, 5, 3, 73) * 8.0;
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
const hemiLight = new THREE.HemisphereLight(0x283a68, 0x160704, 0.22);
scene.add(hemiLight);
const moonRim = new THREE.DirectionalLight(0x6d92d0, 0.68);
moonRim.position.set(-48, 36, -24);
scene.add(moonRim);
const fillKey = new THREE.DirectionalLight(0x9a441e, 0.10);
fillKey.position.set(22, 14, 34);
scene.add(fillKey);
const craterLight = new THREE.PointLight(0xff3c0a, 24, 46, 2.0);
craterLight.position.set(0, 11.4, -4.5);
scene.add(craterLight);
const lightningLight = new THREE.PointLight(0xa8b8ff, 0, 75, 2.0);
lightningLight.position.set(2.2, 20.0, -5.0);
scene.add(lightningLight);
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
aScaleRot[i * 4 + 2] = rand();
aScaleRot[i * 4 + 3] = isAnvil ? 1.0 : 0.0;
aParams[i * 4] = isAnvil ? (0.018 + rand() * 0.016) : (0.032 + rand() * 0.024);
aParams[i * 4 + 1] = isAnvil ? (9.0 + rand() * 6.0) : (18.5 + rand() * 6.5);
aParams[i * 4 + 2] = (isAnvil ? 14.0 : 7.5) + (rand() - 0.35) * 9.0;
aParams[i * 4 + 3] = (rand() - 0.5) * 0.14;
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
color: new THREE.Color(2.2, 2.35, 3.8),
transparent: true,
opacity: 0,
blending: THREE.AdditiveBlending,
depthWrite: false,
}));
const boltLines = new THREE.LineSegments(boltGeo, boltMat);
scene.add(boltLines);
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
if (stageRig === 1) {
hemiLight.intensity = 0.14;
moonRim.color.setHex(0xa8c8ff);
moonRim.intensity = 1.38;
fillKey.color.setHex(0xd46028);
fillKey.intensity = 0.22;
} else if (stageRig === 2) {
hemiLight.intensity = 0.26;
moonRim.color.setHex(0x38bdf8);
moonRim.intensity = 1.45;
fillKey.color.setHex(0xf43f5e);
fillKey.intensity = 0.92;
} else if (stageRig === 3) {
hemiLight.intensity = 0.03;
moonRim.color.setHex(0x4b6490);
moonRim.intensity = 0.14;
fillKey.color.setHex(0x55220e);
fillKey.intensity = 0.02;
} else {
hemiLight.intensity = 0.22;
moonRim.color.setHex(0x6d92d0);
moonRim.intensity = 0.68;
fillKey.color.setHex(0x9a441e);
fillKey.intensity = 0.10;
}
const rigCraterMul = stageRig === 3 ? 0.85 : stageRig === 1 ? 1.15 : 1.0;
craterLight.intensity = (24 + b.incandescence * 28 + b.coreFlash * 28) * rigCraterMul;
lightningLight.intensity = b.lightningFlash * 28;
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
function buildTheiaImpactScene(scene, library) {
const disposables = [];
const track = (obj) => { disposables.push(obj); return obj; };
scene.background = new THREE.Color(0x010205);
scene.fog = null;
scene.environment = library.envRT.texture;
const sunDir = new THREE.Vector3(-0.76, 0.34, 0.55).normalize();
const impactWorldPos = new THREE.Vector3(3.15, 0.72, 1.35);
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
aParams[i * 4] = 0.0;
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
const debris = track(createKeplerDebrisSystem({
rockCount: 4200,
dustCount: 45800,
impactPoint: impactWorldPos,
sunDir,
}));
scene.add(debris.mesh);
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

return { buildCalderaInfrasoundScene, buildTheiaImpactScene };
})();
if(!__mods["atmosphere-sky.js"])__mods["atmosphere-sky.js"]=(function(){
const THREE = __mods["../../node_modules/three/build/three.module.js"];
const _sunWorld = new THREE.Vector3();
const _sunProj = new THREE.Vector3();
const _camForward = new THREE.Vector3();
function computeRayleighMieSample(cosZenith, cosSun, turbidity = 2.4) {
const cz = Math.max(0.015, Math.min(1.0, cosZenith));
const opticalDepth = 1.0 / (cz + 0.15 * Math.pow(Math.max(0.0, 93.885 - Math.acos(cz) * 57.2958), -1.253) + 0.04);
const rayleighPhase = 0.75 * (1.0 + cosSun * cosSun);
const g = 0.78;
const g2 = g * g;
const miePhase = (1.0 - g2) / (4.0 * Math.PI * Math.pow(Math.max(0.08, 1.0 + g2 - 2.0 * g * cosSun), 1.5));
const turb = Math.max(0.5, turbidity);
return {
opticalDepth,
rayleigh: rayleighPhase * Math.min(8.0, opticalDepth),
mie: miePhase * turb * Math.min(6.0, opticalDepth),
};
}
function projectCrepuscularSource(sunDir, camera, out) {
_sunWorld.copy(sunDir).normalize().multiplyScalar(220.0).add(camera.position);
_sunProj.copy(_sunWorld).project(camera);
camera.getWorldDirection(_camForward);
const facing = _camForward.dot(sunDir);
out.x = _sunProj.x * 0.5 + 0.5;
out.y = _sunProj.y * 0.5 + 0.5;
const offscreen = Math.max(Math.abs(out.x - 0.5) - 0.68, Math.abs(out.y - 0.5) - 0.68, 0.0);
const edgeFade = Math.max(0.0, 1.0 - offscreen * 2.2);
const frontFade = Math.max(0.0, Math.min(1.0, (facing + 0.18) / 0.45));
out.visibility = edgeFade * frontFade;
return out;
}
const ATMOSPHERE_VERTEX_SHADER = `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const ATMOSPHERE_FRAGMENT_SHADER = `
  precision highp float;

  uniform vec3 uSunDir;
  uniform float uSunIntensity;
  uniform float uSunDiscSize;
  uniform float uTurbidity;
  uniform float uMieG;
  uniform float uHorizonHaze;
  uniform vec3 uHorizonColor;
  uniform vec3 uZenithTint;
  uniform vec3 uAlpenglowColor;
  uniform float uAlpenglowStrength;
  uniform float uStarIntensity;
  uniform float uNightFloor;
  uniform float uAudioGlow;
  uniform float uTime;

  varying vec3 vWorldDir;

  // High-precision 3D hash for crisp pinpoint stars (no blocky tiles at 5K)
  float hash31(vec3 p) {
    p = fract(p * vec3(443.8975, 397.2973, 491.1871));
    p += dot(p, p.yxz + 19.19);
    return fract((p.x + p.y) * p.z);
  }

  // Analytical Rayleigh + Ozone + Cornette-Shanks Mie scattering
  vec3 computeAtmosphericSky(vec3 dir, vec3 sunDir) {
    float y = dir.y;
    float sunElev = sunDir.y;

    // Smooth optical airmass (Chapman approximation, clamped gracefully near/below horizon)
    float elevClamped = max(y, 0.0);
    float airmass = 1.0 / (elevClamped + 0.14 * pow(elevClamped + 0.095, -0.82) + 0.025);
    airmass = min(airmass, 28.0);

    // Sun optical depth drives authentic golden-hour / dusk / twilight spectral shift
    float sunAirmass = 1.0 / (max(sunElev + 0.08, 0.015) + 0.12);
    sunAirmass = min(sunAirmass, 26.0);

    // Physical scattering coefficients (Rayleigh RGB + Chappuis Ozone absorption)
    vec3 betaR = vec3(0.058, 0.135, 0.331);
    vec3 betaO = vec3(0.028, 0.072, 0.006); // Ozone creates authentic violet-indigo twilight!
    vec3 betaM = vec3(0.024) * uTurbidity;

    // Transmittance along solar path & viewing path
    vec3 sunTrans = exp(-(betaR * 0.55 + betaO * 0.65 + betaM * 0.32) * sunAirmass);
    vec3 viewTrans = exp(-(betaR * 0.24 + betaO * 0.18 + betaM * 0.18) * airmass);

    float cosTheta = dot(dir, sunDir);
    float rayleighPhase = 0.75 * (1.0 + cosTheta * cosTheta);

    // Cornette-Shanks Mie forward-scattering phase
    float g = clamp(uMieG, 0.2, 0.96);
    float g2 = g * g;
    float denom = pow(max(0.03, 1.0 + g2 - 2.0 * g * cosTheta), 1.5);
    float miePhase = (1.5 * (1.0 - g2) / (2.0 + g2)) * ((1.0 + cosTheta * cosTheta) / denom);

    // Combine Rayleigh sky dome + Mie solar aureole
    vec3 scatterR = betaR * rayleighPhase * (1.0 - viewTrans) * 4.4;
    vec3 scatterM = betaM * miePhase * (1.0 - exp(-0.22 * airmass)) * 0.38;

    float dayWeight = smoothstep(-0.22, 0.14, sunElev);
    vec3 sky = (scatterR + scatterM) * sunTrans * uSunIntensity * (0.28 + 0.72 * dayWeight);

    // Deep indigo-violet zenith atmosphere & night skylight floor
    float zenithMask = smoothstep(-0.04, 0.65, y);
    sky += uZenithTint * (uNightFloor + 0.24 * zenithMask) * (1.0 + uAudioGlow * 0.12);

    // Twilight / Alpenglow horizon band (anti-solar & solar horizon rose-amber belt)
    float horizonBand = exp(-pow(abs(y) * 5.2 + 0.0001, 1.6));
    float solarAzimuth = smoothstep(-0.45, 0.92, cosTheta) * 0.65 + 0.35;
    vec3 alpenglow = uAlpenglowColor * horizonBand * uAlpenglowStrength * solarAzimuth * (1.0 + uAudioGlow * 0.24);
    sky += alpenglow;

    // Warm/cool atmospheric horizon haze blending smoothly into terrain/sea mist
    float hazeCurve = exp(-max(y, 0.0) * (7.5 / max(0.35, uHorizonHaze)));
    sky = mix(sky, uHorizonColor * (1.0 + uAudioGlow * 0.16) + alpenglow * 0.55, clamp(hazeCurve * uHorizonHaze * 0.78, 0.0, 0.94));

    // Below-horizon atmospheric nadir falloff (never harsh black seam)
    if (y < 0.0) {
      float below = smoothstep(0.0, -0.35, y);
      sky = mix(sky, uHorizonColor * 0.36 + uZenithTint * 0.18, below);
    }

    // Optional crisp HDR solar disc & Mie corona
    if (uSunDiscSize > 0.0001 && sunElev > -0.10) {
      float sunAngle = acos(clamp(cosTheta, -1.0, 1.0));
      float disc = smoothstep(uSunDiscSize * 1.45, uSunDiscSize * 0.55, sunAngle);
      float aureole = exp(-sunAngle / max(0.015, uSunDiscSize * 5.2)) * 0.65;
      float horizonOcc = smoothstep(-0.04, 0.04, y);
      vec3 sunCol = mix(vec3(1.0, 0.52, 0.22), vec3(1.0, 0.95, 0.86), clamp(sunElev * 2.8 + 0.25, 0.0, 1.0));
      sky += sunCol * (disc * 4.5 + aureole * 1.35) * uSunIntensity * horizonOcc;
    }

    return clamp(sky, vec3(0.0), vec3(64.0));
  }

  // Crisp multi-scale procedural starfield with subtle Milky Way dust glow
  vec3 computeStarfield(vec3 dir) {
    if (uStarIntensity <= 0.001) return vec3(0.0);
    float aboveHorizon = smoothstep(-0.02, 0.22, dir.y);
    if (aboveHorizon <= 0.001) return vec3(0.0);

    vec3 acc = vec3(0.0);
    // Two angular grids for bright primary stars and faint dense background stars
    vec3 p1 = dir * 165.0;
    vec3 id1 = floor(p1);
    vec3 f1 = fract(p1) - 0.5;
    float h1 = hash31(id1);
    if (h1 > 0.968) {
      vec3 jitter = vec3(hash31(id1 + 11.3), hash31(id1 + 27.9), hash31(id1 + 43.1)) - 0.5;
      float d = length(f1 - jitter * 0.55);
      float star = smoothstep(0.16, 0.015, d);
      float twinkle = 0.78 + 0.22 * sin(uTime * (1.2 + fract(h1 * 31.7) * 2.4) + h1 * 90.0);
      vec3 tempCol = mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.86, 0.68), fract(h1 * 17.3));
      acc += tempCol * star * star * twinkle * (1.2 + fract(h1 * 53.1) * 1.4);
    }

    vec3 p2 = dir * 320.0;
    vec3 id2 = floor(p2);
    vec3 f2 = fract(p2) - 0.5;
    float h2 = hash31(id2 + 71.7);
    if (h2 > 0.955) {
      vec3 jitter2 = vec3(hash31(id2 + 5.1), hash31(id2 + 19.4), hash31(id2 + 37.2)) - 0.5;
      float d2 = length(f2 - jitter2 * 0.52);
      float s2 = smoothstep(0.19, 0.02, d2);
      acc += vec3(0.76, 0.85, 1.0) * s2 * 0.48;
    }

    // Subtle inclined galactic dust band
    float galPlane = abs(dot(dir, normalize(vec3(0.42, 0.68, -0.60))));
    float galBand = exp(-galPlane * galPlane * 14.0) * 0.045;
    acc += vec3(0.32, 0.42, 0.68) * galBand;

    return acc * uStarIntensity * aboveHorizon;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    vec3 sunDir = normalize(uSunDir);

    vec3 color = computeAtmosphericSky(dir, sunDir);
    color += computeStarfield(dir);

    gl_FragColor = vec4(max(vec3(0.0), color), 1.0);
  }
`;
function createAtmosphereSky({
radius = 320,
sunDir = [0.45, 0.14, -0.88],
sunIntensity = 1.4,
sunDiscSize = 0.022,
turbidity = 2.6,
mieG = 0.80,
horizonHaze = 0.65,
horizonColor = 0x2c3648,
zenithTint = 0x0b1630,
alpenglowColor = 0xd96848,
alpenglowStrength = 0.45,
starIntensity = 0.0,
nightFloor = 0.06,
} = {}) {
const geo = new THREE.SphereGeometry(radius, 48, 32);
const sunVec = new THREE.Vector3(sunDir[0], sunDir[1], sunDir[2]).normalize();
const uniforms = {
uSunDir: { value: sunVec },
uSunIntensity: { value: sunIntensity },
uSunDiscSize: { value: sunDiscSize },
uTurbidity: { value: turbidity },
uMieG: { value: mieG },
uHorizonHaze: { value: horizonHaze },
uHorizonColor: { value: new THREE.Color(horizonColor) },
uZenithTint: { value: new THREE.Color(zenithTint) },
uAlpenglowColor: { value: new THREE.Color(alpenglowColor) },
uAlpenglowStrength: { value: alpenglowStrength },
uStarIntensity: { value: starIntensity },
uNightFloor: { value: nightFloor },
uAudioGlow: { value: 0.0 },
uTime: { value: 0.0 },
};
const material = new THREE.ShaderMaterial({
uniforms,
vertexShader: ATMOSPHERE_VERTEX_SHADER,
fragmentShader: ATMOSPHERE_FRAGMENT_SHADER,
side: THREE.BackSide,
depthWrite: false,
depthTest: true,
fog: false,
});
const mesh = new THREE.Mesh(geo, material);
mesh.frustumCulled = false;
mesh.renderOrder = -100;
return {
mesh,
material,
uniforms,
setSunDirection(x, y, z) {
uniforms.uSunDir.value.set(x, y, z).normalize();
},
projectGodRayOrigin(camera, out) {
return projectCrepuscularSource(uniforms.uSunDir.value, camera, out);
},
dispose() {
geo.dispose();
material.dispose();
},
};
}

return { computeRayleighMieSample, projectCrepuscularSource, createAtmosphereSky };
})();
if(!__mods["cinema-iceland-raymarch.js"])__mods["cinema-iceland-raymarch.js"]=(function(){
const THREE = __mods["../../node_modules/three/build/three.module.js"];
function getIcelandRaymarchBudget(qualityTier = 0, isSoftwareGl = false) {
if (isSoftwareGl) {
return {
qualityTier,
auroraSteps: 30,
reflectAuroraSteps: 16,
terrainSteps: 78,
iceSteps: 84,
shadowSteps: 12,
reflectSteps: 28,
};
}
const tier = Math.max(0, Math.min(3, Math.round(Number(qualityTier) || 0)));
const table = [
{ qualityTier: 0, auroraSteps: 40, reflectAuroraSteps: 22, terrainSteps: 118, iceSteps: 108, shadowSteps: 22, reflectSteps: 46 },
{ qualityTier: 1, auroraSteps: 36, reflectAuroraSteps: 20, terrainSteps: 104, iceSteps: 96, shadowSteps: 18, reflectSteps: 40 },
{ qualityTier: 2, auroraSteps: 32, reflectAuroraSteps: 18, terrainSteps: 92, iceSteps: 86, shadowSteps: 16, reflectSteps: 34 },
{ qualityTier: 3, auroraSteps: 28, reflectAuroraSteps: 16, terrainSteps: 80, iceSteps: 76, shadowSteps: 14, reflectSteps: 28 },
];
return table[tier];
}
function createSeamlessNoiseLUT(size = 256) {
const data = new Uint8Array(size * size * 4);
let seed = 0x51a7c3d9;
const nextRand = () => {
seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
return seed >>> 24;
};
for (let i = 0; i < size * size; i++) {
const idx = i * 4;
data[idx] = nextRand();
data[idx + 1] = nextRand();
data[idx + 2] = nextRand();
data[idx + 3] = nextRand();
}
for (let y = 0; y < size; y++) {
for (let x = 0; x < size; x++) {
const x2 = (x + 37) & (size - 1);
const y2 = (y + 17) & (size - 1);
data[(y * size + x) * 4 + 1] = data[(y2 * size + x2) * 4];
const x3 = (x + 91) & (size - 1);
const y3 = (y + 53) & (size - 1);
data[(y * size + x) * 4 + 3] = data[(y3 * size + x3) * 4 + 2];
}
}
const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
tex.wrapS = THREE.RepeatWrapping;
tex.wrapT = THREE.RepeatWrapping;
tex.magFilter = THREE.LinearFilter;
tex.minFilter = THREE.LinearFilter;
tex.generateMipmaps = false;
tex.needsUpdate = true;
return tex;
}
const ICELAND_AURORA_VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;
const ICELAND_AURORA_FRAGMENT_SHADER = `
  precision highp float;

  varying vec2 vUv;

  uniform sampler2D uNoiseTex;
  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uSlowTime;
  uniform float uAudioEnergy;
  uniform float uSubBass;
  uniform float uSpectralFlux;
  uniform float uHighShimmer;
  uniform float uIdleBlend;
  uniform float uStageRig;
  uniform vec3 uCamPos;
  uniform vec3 uCamTarget;
  uniform float uTanHalfFov;
  uniform vec3 uTintColor;
  uniform float uTintStrength;
  uniform float uAuroraSteps;
  uniform float uReflectAuroraSteps;
  uniform float uTerrainSteps;
  uniform float uIceSteps;
  uniform float uShadowSteps;
  uniform float uReflectSteps;

  const float PI = 3.14159265359;
  const float MAX_DIST = 280.0;
  const float AURORA_Y0 = 26.0;
  const float AURORA_Y1 = 88.0;
  const mat2 ROT_OCT = mat2(0.80, -0.60, 0.60, 0.80);

  // ---------------- SAFE MATH & HARDWARE NOISE PRIMITIVES ----------------
  float safePow(float x, float y) {
    return pow(max(x, 1e-5), y);
  }

  vec3 safeNorm(vec3 v) {
    float l2 = dot(v, v);
    return l2 > 1e-10 ? v * inversesqrt(l2) : vec3(0.0, 1.0, 0.0);
  }

  mat2 rot2(float a) {
    float c = cos(a);
    float s = sin(a);
    return mat2(c, -s, s, c);
  }

  vec3 hash33(vec3 p3) {
    p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yxx) * p3.zyx);
  }

  // Interleaved Gradient Noise (Jorge Jimenez) for banding-free ray jitter
  float ign(vec2 fragCoord) {
    return fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
  }

  // Single-fetch hardware-filtered C1-smooth value noise via 256x256 seamless LUT
  float vnoise2(vec2 x) {
    vec2 i = floor(x);
    vec2 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (i + f + 0.5) / 256.0;
    return texture2D(uNoiseTex, uv).r;
  }

  vec2 vnoise2Pair(vec2 x) {
    vec2 i = floor(x);
    vec2 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (i + f + 0.5) / 256.0;
    return texture2D(uNoiseTex, uv).rb;
  }

  float vnoise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (i.xy + vec2(37.0, 17.0) * i.z) + f.xy;
    vec2 rg = texture2D(uNoiseTex, (uv + 0.5) / 256.0).rg;
    return mix(rg.x, rg.y, f.z);
  }

  float smin(float a, float b, float k) {
    float h = clamp(0.5 + 0.5 * (b - a) / max(k, 1e-4), 0.0, 1.0);
    return mix(b, a, h) - k * h * (1.0 - h);
  }

  float smax(float a, float b, float k) {
    return -smin(-a, -b, k);
  }

  // ---------------- COLOR TRAY HARMONIZATION ----------------
  vec3 tintAuroraColor(vec3 col, float weight) {
    if (uTintStrength <= 0.001) return col;
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    vec3 tinted = mix(vec3(lum), uTintColor * (lum * 1.45 + 0.03), 0.92);
    return mix(col, tinted, clamp(uTintStrength * weight, 0.0, 0.85));
  }

  // ---------------- A. VESTRAHORN VOLCANIC BASALT FJORD & REYNISDRANGAR HEADLANDS ----------------
  // Continuous smooth-Lipschitz basalt crag buttress (zero floor() discontinuities, zero isolated cones)
  float basaltHeadlandStack(vec2 p, vec2 center, vec2 radii, float yaw, float peakH, float seed) {
    vec2 q = rot2(yaw) * (p - center);
    vec2 s = q / radii;
    float r2 = dot(s, s);
    if (r2 > 5.5) return 0.0;

    // Asymmetric rocky ridge distortion (breaks radial symmetry cleanly)
    vec2 w = s + (vnoise2Pair(q * 0.16 + seed) - 0.5) * 0.55;
    float crag = length(w);
    float env = exp(-crag * crag * 1.55);

    // Smooth-Lipschitz stepped volcanic terrace strata (continuous sine-terracing, never floor())
    float rawH = env * peakH;
    float terrace = rawH - 0.52 * sin(rawH * 1.35) * smoothstep(0.18, 0.72, env);

    // Craggy vertical basalt ribs carved by warped ridged noise
    float rib = 1.0 - abs(vnoise2(q * vec2(0.55, 0.35) + seed) * 2.0 - 1.0);
    float crestTilt = 0.85 + 0.32 * clamp(w.x * 0.55 - w.y * 0.30, -0.5, 0.6);
    return max(0.0, (terrace + (rib - 0.45) * 2.6 * env) * crestTilt);
  }

  // 9-octave domain-warped ridged multifractal Vestrahorn alpine basalt fjord
  float terrainHeight(vec2 p, float pixelFootprint, int maxOctaves) {
    // Sweeping glacial lagoon channel extending cleanly to the base of the far fjord headwall
    float channelCurve = sin(p.y * 0.015 - 0.25) * 14.0 + cos(p.y * 0.008) * 6.0;
    float distFromCenter = abs(p.x - channelCurve);

    // Left & right Vestrahorn fjord walls rise smoothly from the dark shore (z < -36 keeps open lagoon clean)
    float sideWall = smoothstep(22.0, 66.0, distFromCenter) * smoothstep(36.0, 74.0, -p.y);
    // Dramatic distant fjord headwall closing the valley behind the lagoon
    float headWall = smoothstep(104.0, 162.0, -p.y) * (0.60 + 0.40 * smoothstep(10.0, 48.0, distFromCenter));
    float farMassif = smoothstep(142.0, 218.0, -p.y);

    float mountainMask = clamp(max(sideWall * 1.02, headWall * 0.96) + farMassif * 0.42, 0.0, 1.35);

    // Open foreground lagoon basin stays smoothly underwater
    if (mountainMask < 0.002 && p.y > -52.0) {
      return -2.2;
    }

    // Domain warp for tectonic ridge flow & carved glacial cirques
    vec2 wp = p * 0.013;
    vec2 warp = (vnoise2Pair(wp * 0.90 + vec2(3.1, 7.4)) - 0.5) * 1.10;
    vec2 q = wp + warp * 0.46;

    float h = 0.0;
    float amp = 1.0;
    float freq = 1.0;
    float weight = 1.0;

    for (int i = 0; i < 9; i++) {
      if (i >= maxOctaves) break;
      float worldWaveLen = 1.0 / (0.013 * freq);
      float nyquistAtten = smoothstep(pixelFootprint * 2.2, pixelFootprint * 6.8, worldWaveLen);
      if (nyquistAtten < 0.005) break;

      float n = vnoise2(q * freq + vec2(float(i) * 11.7, float(i) * 5.3));
      float ridge = 1.0 - abs(n * 2.0 - 1.0);
      ridge = ridge * ridge;
      ridge *= weight;
      weight = clamp(ridge * 1.78, 0.16, 1.0);

      h += ridge * amp * nyquistAtten;
      q = ROT_OCT * q;
      freq *= 2.03;
      amp *= 0.49;
    }

    // Continuous alpine elevation (zero hard cliffs that cause floating overhangs)
    float elevation = h * 34.0 * mountainMask - 2.1;

    // Sculpted iconic Vestrahorn twin promontory massifs framing the central aurora window
    vec2 dL = (p - vec2(-58.0, -86.0)) * vec2(0.019, 0.023);
    vec2 dR = (p - vec2(62.0, -90.0)) * vec2(0.018, 0.022);
    vec2 dC = (p - vec2(-4.0, -158.0)) * vec2(0.021, 0.028);
    elevation += exp(-dot(dL, dL)) * (14.5 + h * 15.0);
    elevation += exp(-dot(dR, dR)) * (16.0 + h * 15.5);
    elevation += exp(-dot(dC, dC)) * (11.0 + h * 12.0);

    // Coastal Reynisdrangar volcanic basalt sea-stack clusters integrated organically with the shore
    float stacks = 0.0;
    stacks = max(stacks, basaltHeadlandStack(p, vec2(-34.0, -64.0), vec2(8.5, 6.2), 0.42, 14.5, 1.3));
    stacks = max(stacks, basaltHeadlandStack(p, vec2(-25.5, -72.0), vec2(5.4, 4.5), -0.35, 9.2, 4.7));
    stacks = max(stacks, basaltHeadlandStack(p, vec2(38.0, -68.0), vec2(9.2, 6.8), -0.48, 16.2, 8.9));
    stacks = max(stacks, basaltHeadlandStack(p, vec2(28.5, -78.0), vec2(5.6, 4.6), 0.55, 10.4, 12.4));

    return max(elevation, stacks - 1.8);
  }

  // Distance-scaled terrain normal with Nyquist footprint filtering (zero green speckled aliasing)
  vec3 calcTerrainNormal(vec3 p, float t) {
    float eps = max(0.002, 0.0014 * t);
    float footprint = max(0.0025, (t * uTanHalfFov * 2.0) / max(uResolution.y, 480.0));
    float hL = terrainHeight(p.xz - vec2(eps, 0.0), footprint, 9);
    float hR = terrainHeight(p.xz + vec2(eps, 0.0), footprint, 9);
    float hD = terrainHeight(p.xz - vec2(0.0, eps), footprint, 9);
    float hU = terrainHeight(p.xz + vec2(0.0, eps), footprint, 9);
    return safeNorm(vec3(hL - hR, 2.0 * eps, hD - hU));
  }

  float calcTerrainSoftShadow(vec3 ro, vec3 rd, float maxT) {
    float res = 1.0;
    float t = 0.8;
    int maxSteps = int(uShadowSteps);
    for (int i = 0; i < 24; i++) {
      if (i >= maxSteps || t > maxT) break;
      vec3 p = ro + rd * t;
      float h = p.y - terrainHeight(p.xz, 0.05 + 0.002 * t, 4);
      if (h < 0.01) return 0.16;
      res = min(res, 5.4 * h / t);
      t += clamp(h * 0.45, 0.65, 7.5);
    }
    return clamp(res, 0.16, 1.0);
  }

  // ---------------- B. SCULPTED ASYMMETRIC JÖKULSÁRLÓN GLACIAL ICEBERGS (3D SDF) ----------------
  // Deep concave conchoidal ice-ablation facets (hammered blue glacial glass hollows + sharp crystal crests)
  float conchoidalScallop(vec3 p) {
    vec3 w1 = p * 0.92 + vec3(vnoise3(p * 0.48) - 0.5) * 0.82;
    vec3 f1 = fract(w1) - 0.5;
    float r1 = length(f1);

    vec3 w2 = p * 1.68 + vec3(4.3, 1.7, 8.9);
    w2.xz = ROT_OCT * w2.xz;
    vec3 f2 = fract(w2) - 0.5;
    float r2 = length(f2);

    // Concave hammered scoops with crisp raised crystal ridges along cell borders
    float bowl1 = smoothstep(0.06, 0.54, r1);
    float bowl2 = smoothstep(0.08, 0.52, r2);
    return (bowl1 * 0.66 + bowl2 * 0.34) - 0.52;
  }

  // Organic faceted glacial ridge kernel (ellipsoidal-octahedral blend — ZERO 90-degree box corners!)
  float sdGlacialMass(vec3 p, vec3 r) {
    vec3 q = p / max(r, vec3(0.08));
    // Blend smooth ellipsoid with sharp chiseled octahedral facets for natural calved ice ridges
    float dEllip = (length(q) - 1.0) * min(r.x, min(r.y, r.z));
    float dOct = ((abs(q.x) + abs(q.y) * 1.15 + abs(q.z)) * 0.66 - 1.0) * min(r.x, min(r.y, r.z));
    return mix(dEllip, dOct, 0.46);
  }

  // Oriented box primitive kept strictly for flat chipped brash shards
  float sdBox(vec3 p, vec3 b) {
    vec3 q = abs(p) - b;
    return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
  }

  // Sculpted natural Jökulsárlón glacial iceberg: sweeping carved ridges, asymmetrical crags, melt clefts
  // ZERO 90-degree cube corners AND ZERO smooth geometric pyramids!
  float sdHeroIceberg(vec3 p, vec3 center, vec3 scale, float yaw, float seed, float detailFade, bool includeCarving) {
    vec3 q = p - center;
    float boundR = length(scale) * 1.65 + 1.5;
    if (dot(q, q) > boundR * boundR) return length(q) - boundR + 0.5;

    q.xz = rot2(yaw) * q.xz;

    // Scale-invariant diffeomorphic glacial ridge warp (|d(qw)/dq| < 0.22 for ALL iceberg sizes -> NEVER folds!)
    vec3 qn = q / max(scale, vec3(0.5));
    vec3 qw = q + vec3(
      sin(qn.y * 1.65 + seed * 1.3) * scale.x * 0.11 + cos(qn.z * 1.35 - seed) * scale.x * 0.08,
      cos(qn.x * 1.45 + seed) * scale.y * 0.08,
      sin(qn.y * 1.40 - seed * 0.9) * scale.z * 0.10
    );

    // 1. Broad irregular underwater-grounded glacial hull
    vec3 qHull = qw - vec3(0.0, scale.y * 0.02, 0.0);
    float dHull = sdGlacialMass(qHull, vec3(scale.x * 1.08, scale.y * 0.54, scale.z * 0.84));

    // 2. Primary soaring tilted knife-edge glacial crag (asymmetrical crest)
    vec3 qPeakA = qw - vec3(-scale.x * 0.24, scale.y * 0.36, -scale.z * 0.08);
    qPeakA.xy = rot2(0.32 + 0.16 * sin(seed)) * qPeakA.xy;
    qPeakA.yz = rot2(-0.18) * qPeakA.yz;
    float dPeakA = sdGlacialMass(qPeakA, vec3(scale.x * 0.62, scale.y * 0.86, scale.z * 0.56));

    // 3. Secondary lower cleaved glacial fin sweeping off the right flank
    vec3 qPeakB = qw - vec3(scale.x * 0.44, scale.y * 0.22, scale.z * 0.14);
    qPeakB.xz = rot2(0.48 + seed * 0.22) * qPeakB.xz;
    qPeakB.xy = rot2(-0.38) * qPeakB.xy;
    float dPeakB = sdGlacialMass(qPeakB, vec3(scale.x * 0.64, scale.y * 0.64, scale.z * 0.52));

    // 4. Low stepped glacial calf shoulder near the waterline
    vec3 qShoulder = qw - vec3(scale.x * 0.72, -scale.y * 0.02, -scale.z * 0.16);
    qShoulder.xz = rot2(-0.42) * qShoulder.xz;
    float dShoulder = sdGlacialMass(qShoulder, vec3(scale.x * 0.54, scale.y * 0.36, scale.z * 0.46));

    float d = smin(dHull, dPeakA, 0.28);
    d = smin(d, dPeakB, 0.26);
    d = smin(d, dShoulder, 0.24);

    // Sculpted slanted upper fracture crest with organic ridge undulation (never a laser-cut flat disc)
    vec3 cleaveN = safeNorm(vec3(0.48 * sin(seed + 1.2), 0.80, -0.34 * cos(seed)));
    float cleaveUndul = (sin(qn.x * 2.4 + seed) * 0.09 + cos(qn.z * 2.1 - seed * 0.7) * 0.07) * scale.y;
    float cleavePlane = dot(q - vec3(0.0, scale.y * 0.92 + cleaveUndul, 0.0), cleaveN);
    d = smax(d, cleavePlane, 0.22);

    // Thermal wave-cut waterline undercut groove (classic Jökulsárlón melted notch at y = 0)
    float notchBand = exp(-safePow((p.y - 0.04) / 0.20, 2.0));
    d += notchBand * 0.25;

    // Deep sculpted concave conchoidal ablation hollows & sharp crystalline fracture ridges
    if (includeCarving && detailFade > 0.01 && abs(d) < 0.92) {
      vec3 sp = q * 0.86 + vec3(seed * 3.1, seed * 1.4, -seed * 2.3);
      float scallop = conchoidalScallop(sp);
      float ridgeCrack = abs(vnoise3(sp * 2.15 + vec3(0.0, q.y * 1.8, 0.0)) * 2.0 - 1.0);
      d += (scallop * 0.28 + (ridgeCrack - 0.45) * 0.11) * detailFade;
    }

    return d * 0.68;
  }

  // Organic irregular fractured drifting brash-ice floe (craggy chipped shard, NOT geometric coaster or dome!)
  float sdBrashShard(vec3 p, vec3 center, vec3 size, float yaw, float seed) {
    vec3 q = p - center;
    float rBound = length(size) * 1.6 + 0.5;
    if (dot(q, q) > rBound * rBound) return length(q) - rBound + 0.3;

    q.xz = rot2(yaw) * q.xz;
    // Warped irregular shoreline outline so every drifting ice shard has a unique broken silhouette
    vec2 edgeWarp = (vnoise2Pair(q.xz * 1.45 + seed) - 0.5) * 0.48;
    vec2 w = q.xz + edgeWarp;

    float dBox = sdBox(vec3(w.x, q.y - size.y * 0.35, w.y), vec3(size.x * 0.78, size.y, size.z * 0.68)) - 0.04;
    // Uneven snowy chipped ridge on top
    float topNoise = (vnoise2(q.xz * 2.8 + seed * 3.0) - 0.5) * 0.11;
    float topCut = q.y - (size.y + topNoise + q.x * 0.05);
    float d = max(dBox, topCut);
    return d * 0.78;
  }

  // Full lagoon glacial ice SDF with left/right spatial partition
  float sdIcebergs(vec3 p, float detailFade, bool includeCarving) {
    if (p.y > 12.5 || p.y < -4.5 || p.z > 6.5 || p.z < -72.0 || abs(p.x) > 65.0) {
      return 10.0;
    }

    float d = 1e5;
    if (p.x < 5.0) {
      // Foreground-left hero sculpted cathedral iceberg (primary focal hero)
      d = min(d, sdHeroIceberg(p, vec3(-7.4, 0.14, -17.6), vec3(4.2, 4.9, 3.0), 0.38, 1.7, detailFade, includeCarving));
      // Near-left fractured crystalline ice block
      d = min(d, sdHeroIceberg(p, vec3(-12.8, 0.06, -8.2), vec3(2.4, 1.85, 1.7), 0.94, 5.1, detailFade, includeCarving));
      // Mid-left monumental terraced glacier
      d = min(d, sdHeroIceberg(p, vec3(-21.5, 0.12, -32.0), vec3(5.8, 6.2, 3.8), 0.22, 8.4, detailFade, includeCarving));
      // Far-left ultrawide wing glacier (positioned cleanly inside open lagoon channel ahead of z=-35 shore)
      d = min(d, sdHeroIceberg(p, vec3(-33.5, 0.14, -29.0), vec3(5.2, 5.1, 3.4), 0.56, 12.1, detailFade * 0.85, includeCarving));
      if (p.y < 1.6 && p.z > -27.5) {
        d = min(d, sdBrashShard(p, vec3(-4.0, 0.01, -5.8), vec3(0.88, 0.13, 0.58), 0.42, 0.7));
        d = min(d, sdBrashShard(p, vec3(-11.2, 0.01, -12.6), vec3(1.18, 0.16, 0.74), -0.58, 4.2));
        d = min(d, sdBrashShard(p, vec3(-3.6, 0.01, -24.5), vec3(1.05, 0.14, 0.68), 0.96, 5.4));
        d = min(d, sdBrashShard(p, vec3(-24.8, 0.01, -18.5), vec3(1.38, 0.17, 0.90), 0.35, 7.1));
      }
    }
    if (p.x > -5.0) {
      // Mid-right sculpted asymmetrical twin-ridge iceberg
      d = min(d, sdHeroIceberg(p, vec3(9.8, 0.12, -23.0), vec3(5.0, 5.5, 3.4), -0.62, 3.3, detailFade, includeCarving));
      // Center-right distant ice monolith framing the fjord reflection channel
      d = min(d, sdHeroIceberg(p, vec3(3.2, 0.08, -38.5), vec3(3.1, 3.8, 2.2), -0.26, 6.8, detailFade, includeCarving));
      // Mid-far right wide terraced glacier
      d = min(d, sdHeroIceberg(p, vec3(24.5, 0.14, -34.5), vec3(5.8, 6.0, 3.8), -0.42, 10.2, detailFade, includeCarving));
      // Far-right ultrawide wing glacier (positioned cleanly inside open lagoon channel ahead of z=-35 shore)
      d = min(d, sdHeroIceberg(p, vec3(35.5, 0.14, -29.5), vec3(5.4, 5.3, 3.5), -0.58, 14.5, detailFade * 0.85, includeCarving));
      if (p.y < 1.6 && p.z > -25.0) {
        d = min(d, sdBrashShard(p, vec3(5.4, 0.01, -8.4), vec3(0.98, 0.14, 0.64), -0.78, 1.9));
        d = min(d, sdBrashShard(p, vec3(8.0, 0.01, -13.0), vec3(0.76, 0.12, 0.52), 1.18, 3.1));
        d = min(d, sdBrashShard(p, vec3(15.0, 0.01, -17.0), vec3(1.15, 0.15, 0.70), -1.12, 6.3));
        d = min(d, sdBrashShard(p, vec3(27.5, 0.01, -21.5), vec3(1.42, 0.18, 0.92), -0.35, 8.2));
      }
    }

    return d;
  }

  // Distance-scaled 4-tap tetrahedron SDF normal (zero bias, zero aliasing)
  vec3 calcIceNormal(vec3 p, float t, float detailFade) {
    float eps = max(0.0015, 0.0012 * t);
    vec2 k = vec2(1.0, -1.0);
    return safeNorm(
      k.xyy * sdIcebergs(p + k.xyy * eps, detailFade, true) +
      k.yyx * sdIcebergs(p + k.yyx * eps, detailFade, true) +
      k.yxy * sdIcebergs(p + k.yxy * eps, detailFade, true) +
      k.xxx * sdIcebergs(p + k.xxx * eps, detailFade, true)
    );
  }

  // Fast 2-tap SDF cavity ambient occlusion inside carved conchoidal hollows & clefts
  float calcIceAO(vec3 p, vec3 N, float detailFade) {
    float d1 = sdIcebergs(p + N * 0.22, detailFade, true);
    float d2 = sdIcebergs(p + N * 0.65, 0.0, false);
    float occ = max(0.0, 0.22 - d1) * 1.45 + max(0.0, 0.65 - d2) * 0.65;
    return clamp(1.0 - 1.55 * occ, 0.20, 1.0);
  }

  // ---------------- C. VOLUMETRIC 3D RAZOR-RIBBON AURORA BOREALIS & PINPOINT STARS ----------------
  vec3 starField(vec3 rd) {
    if (rd.y < 0.01) return vec3(0.0);
    vec3 col = vec3(0.0);
    for (int layer = 0; layer < 2; layer++) {
      float scale = layer == 0 ? 150.0 : 280.0;
      vec3 sp = rd * scale;
      vec3 id = floor(sp);
      vec3 f = fract(sp) - 0.5;
      vec3 rnd = hash33(id + float(layer) * 41.3);
      float thresh = layer == 0 ? 0.985 : 0.990;
      if (rnd.x > thresh) {
        vec3 offset = (rnd - 0.5) * 0.58;
        float dist = length(f - offset);
        float core = 1.0 - smoothstep(0.007, 0.088, dist);
        float mag = safePow((rnd.x - thresh) / (1.0 - thresh), 1.9);
        float twinkle = 0.86 + 0.14 * sin(uTime * (1.2 + rnd.y * 2.5) + rnd.z * 50.0);
        vec3 starCol = mix(vec3(0.72, 0.85, 1.0), vec3(1.0, 0.92, 0.78), rnd.z);
        col += starCol * core * (0.45 + 1.85 * mag) * twinkle;
      }
    }
    return col * smoothstep(0.015, 0.20, rd.y);
  }

  // Sweeping S-curved geomagnetic aurora ribbons with crisp vertical field-aligned rays & dark starlit sky gaps
  vec2 evalAuroraRibbon(vec3 p, float altNorm, float ribbonId) {
    float tFlow = uSlowTime * (0.14 + ribbonId * 0.03) + uTime * 0.020;
    vec2 xz = p.xz * 0.0088 + vec2(0.028, -0.020) * (p.y - AURORA_Y0) * 0.009;

    float x = xz.x;
    // Ribbon 0: soaring diagonal S-curve ribbon sweeping left-to-right across upper sky
    float curveA = -1.02 + 0.42 * sin(x * 1.45 + tFlow * 0.70 + 0.35)
                        + 0.18 * cos(x * 2.95 - tFlow * 0.48)
                        + 0.07 * sin(x * 5.30 + tFlow * 1.02);
    // Ribbon 1: distant high-altitude secondary curtain arc leaving clean dark starry sky between arcs
    float curveB = -1.85 + 0.46 * cos(x * 1.20 - tFlow * 0.55 + 1.1)
                        + 0.19 * sin(x * 2.65 + tFlow * 0.62);

    float targetZ = ribbonId < 0.5 ? curveA : curveB;

    float foldWarp = (vnoise2(vec2(x * 1.75 + tFlow * 0.24, xz.y * 0.90 + ribbonId * 7.3)) - 0.5) * 0.14;
    float distToRibbon = abs(xz.y - (targetZ + foldWarp));

    // Tight physical ribbon thickness so 40-50% of the sky stays velvety dark starlit midnight!
    float sheetWidth = mix(0.034, 0.078, altNorm);
    float sheet = exp(-safePow(distToRibbon / sheetWidth, 2.0));

    // Crisp vertical geomagnetic field-aligned ray striations
    float arcCoord = x * 1.38 + (targetZ + foldWarp) * 0.55;
    float ray1 = vnoise2(vec2(arcCoord * 15.0 + tFlow * 0.55, ribbonId * 13.7 + altNorm * 0.14));
    float ray2 = vnoise2(vec2(arcCoord * 32.0 - tFlow * 0.85, ribbonId * 5.1 + altNorm * 0.26));
    float ray3 = vnoise2(vec2(arcCoord * 58.0 + tFlow * 1.20, ribbonId * 19.3 + altNorm * 0.32));
    float striations = smoothstep(0.28, 0.88, ray1 * 0.50 + ray2 * 0.34 + ray3 * 0.16);
    striations = 0.14 + 1.50 * safePow(striations, 1.45);

    // Traveling audio-reactive geomagnetic wave crest along the curtain
    float waveCrest = 1.0 + uSpectralFlux * 0.48 * (0.5 + 0.5 * sin(arcCoord * 3.8 - uTime * 2.5));

    // Sharp intense lower ionization cutoff, tapering smoothly into dark zenith
    float bottomEdge = smoothstep(0.00, 0.08, altNorm);
    float upperFade = exp(-altNorm * (3.15 - uSubBass * 0.35 - uAudioEnergy * 0.28)) * (1.0 - smoothstep(0.72, 1.0, altNorm));
    float vertProfile = bottomEdge * upperFade;

    // Sculpted longitudinal arc window so curtains sweep gracefully from dark starry corners
    float arcCenter = ribbonId < 0.5 ? 0.15 : -0.45;
    float arcEnvelope = exp(-safePow((x - arcCenter) * 0.56, 2.0));

    float density = sheet * striations * vertProfile * waveCrest * (0.12 + 0.88 * arcEnvelope);
    return vec2(density, striations);
  }

  // Volumetric 3D IGN-jittered raymarch through sculpted aurora ribbons (ZERO step-banding)
  vec3 evalAuroraVolume(vec3 ro, vec3 rd, float maxRayDist, float jitter, int steps) {
    if (rd.y <= 0.02) return vec3(0.0);

    float tEnter = (AURORA_Y0 - ro.y) / rd.y;
    float tExit  = (AURORA_Y1 - ro.y) / rd.y;
    if (tExit <= 0.0 || tEnter >= maxRayDist) return vec3(0.0);

    tEnter = max(tEnter, 2.0);
    tExit = min(tExit, min(maxRayDist, 420.0));
    if (tExit <= tEnter) return vec3(0.0);

    float stepLen = (tExit - tEnter) / float(steps);
    float t = tEnter + stepLen * jitter;

    vec3 accLight = vec3(0.0);
    float trans = 1.0;

    // Authentic atmospheric emission lines: N2+ 427.8nm blue, O I 557.7nm emerald, violet, O I 630.0nm crimson
    vec3 colN2Blue  = tintAuroraColor(vec3(0.24, 0.62, 1.42), 0.72);
    vec3 colEmerald = tintAuroraColor(vec3(0.10, 1.48, 0.58), 0.85);
    vec3 colViolet  = tintAuroraColor(vec3(0.72, 0.16, 1.12), 0.78);
    vec3 colCrimson = tintAuroraColor(vec3(1.10, 0.14, 0.36), 0.72);

    float audioGain = 0.88 + uAudioEnergy * 0.48 + uSubBass * 0.25;

    for (int i = 0; i < 40; i++) {
      if (i >= steps || trans < 0.03) break;
      vec3 p = ro + rd * t;
      float altNorm = clamp((p.y - AURORA_Y0) / (AURORA_Y1 - AURORA_Y0), 0.0, 1.0);

      vec2 rA = evalAuroraRibbon(p, altNorm, 0.0);
      vec2 rB = evalAuroraRibbon(p, altNorm, 1.0);
      float dens = rA.x * 1.25 + rB.x * 0.85;

      if (dens > 0.002) {
        vec3 em = mix(colN2Blue, colEmerald, smoothstep(0.01, 0.10, altNorm));
        em = mix(em, colViolet, smoothstep(0.24, 0.56, altNorm));
        em = mix(em, colCrimson, smoothstep(0.54, 0.88, altNorm) * (0.62 + uHighShimmer * 0.38));

        float lowerCrest = exp(-safePow((altNorm - 0.08) / 0.052, 2.0)) * 0.98;
        float stepSample = dens * stepLen * 0.034;
        accLight += trans * em * (1.0 + lowerCrest) * stepSample * audioGain;
        trans *= exp(-stepSample * 0.26);
      }

      t += stepLen;
    }

    float horizonFade = smoothstep(0.02, 0.14, rd.y);
    return accLight * horizonFade;
  }

  vec3 evalSkyAndAurora(vec3 ro, vec3 rd, float jitter, int auroraStepCount) {
    float up = clamp(rd.y, 0.0, 1.0);
    // Deep velvety Arctic midnight sky so twinkling pinpoint stars shine crisply between ribbons
    vec3 zenithCol  = vec3(0.003, 0.007, 0.018);
    vec3 midSkyCol  = vec3(0.007, 0.016, 0.036);
    vec3 horizonCol = vec3(0.015, 0.032, 0.058);

    vec3 sky = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.28, up));
    sky = mix(sky, zenithCol, smoothstep(0.22, 0.78, up));

    // Faint polar horizon glow
    float airglow = exp(-up * 11.5) * (0.035 + uAudioEnergy * 0.018);
    sky += tintAuroraColor(vec3(0.05, 0.22, 0.20), 0.55) * airglow;

    // Subtle Arctic Milky Way dust band across dark upper sky
    float mwBand = exp(-safePow((rd.x * 0.62 + rd.y * 0.78 - 0.46) * 3.8, 2.0)) * smoothstep(0.14, 0.55, up);
    float mwDust = vnoise2(rd.xz / (rd.y + 0.35) * 2.5 + vec2(4.1, 1.8));
    sky += vec3(0.010, 0.015, 0.030) * mwBand * (0.4 + 0.6 * mwDust);

    vec3 stars = starField(rd);
    vec3 aurora = evalAuroraVolume(ro, rd, 420.0, jitter, auroraStepCount);

    float auroraAtten = exp(-dot(aurora, vec3(0.35, 0.55, 0.30)) * 1.55);
    return sky + stars * auroraAtten + aurora;
  }

  // ---------------- D. BLACK GLACIAL LAGOON WATER NORMALS ----------------
  vec3 calcWaterNormal(vec2 xz, float dist) {
    float distAtten = exp(-dist * 0.018);
    float microAtten = exp(-dist * 0.058);
    float t = uTime * 0.80;
    float swellGain = 0.76 + uSubBass * 0.16;

    vec2 grad = vec2(0.0);

    vec2 d1 = vec2(0.84, 0.54);
    grad += d1 * cos(dot(xz, d1) * 0.52 + t * 1.05) * (0.018 * swellGain);

    vec2 d2 = vec2(-0.62, 0.78);
    grad += d2 * cos(dot(xz, d2) * 0.94 - t * 1.30) * (0.012 * swellGain);

    vec2 d3 = vec2(0.32, -0.95);
    grad += d3 * cos(dot(xz, d3) * 1.70 + t * 1.72) * (0.0075 * distAtten);

    vec2 d4 = vec2(-0.91, -0.41);
    grad += d4 * cos(dot(xz, d4) * 3.05 - t * 2.30) * (0.0048 * microAtten);

    if (microAtten > 0.03) {
      vec2 cp = xz * 1.35 + vec2(t * 0.24, -t * 0.18);
      float c0 = vnoise2(cp);
      float cx = vnoise2(cp + vec2(0.07, 0.0));
      float cz = vnoise2(cp + vec2(0.0, 0.07));
      grad += vec2(cx - c0, cz - c0) * (0.13 * microAtten * (0.85 + uHighShimmer * 0.24));
    }

    return safeNorm(vec3(-grad.x, 1.0, -grad.y));
  }

  // ---------------- LIGHTING & MATERIAL SHADING ----------------
  float schlickFresnel(float cosTheta, float f0) {
    return f0 + (1.0 - f0) * safePow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
  }

  float ggxSpec(vec3 N, vec3 V, vec3 L, float roughness) {
    vec3 H = safeNorm(V + L);
    float NoH = max(dot(N, H), 0.0);
    float NoV = max(dot(N, V), 1e-4);
    float NoL = max(dot(N, L), 0.0);
    float a = max(roughness * roughness, 0.004);
    float a2 = a * a;
    float denom = NoH * NoH * (a2 - 1.0) + 1.0;
    float D = a2 / max(PI * denom * denom, 1e-5);
    float k = (roughness + 1.0);
    k = (k * k) / 8.0;
    float G = (NoV / (NoV * (1.0 - k) + k)) * (NoL / (NoL * (1.0 - k) + k));
    return (D * G) / max(4.0 * NoV * NoL, 1e-4);
  }

  vec3 applyArcticAerialPerspective(vec3 col, float dist, vec3 rd) {
    float fog = 1.0 - exp(-safePow(max(dist - 24.0, 0.0) * 0.0048, 1.25));
    vec3 fogCol = mix(vec3(0.009, 0.019, 0.036), vec3(0.015, 0.030, 0.052), smoothstep(-0.08, 0.25, rd.y));
    return mix(col, fogCol, clamp(fog * 0.80, 0.0, 0.76));
  }

  // SHADING: DARK WET VOLCANIC BASALT MOUNTAINS & CRISP ALPINE SNOW SHELVES
  vec3 shadeBasaltTerrain(vec3 p, vec3 N, vec3 V, float t) {
    // Moonlight key angled from front-left-above so Vestrahorn ridges show crisp 3D sculptural relief!
    vec3 Lmoon = safeNorm(vec3(-0.62, 0.50, 0.60));
    vec3 Laurora = safeNorm(vec3(0.16, 0.86, -0.48));

    float shadow = calcTerrainSoftShadow(p + N * 0.25, Lmoon, 64.0);

    // Strictly dark wet charcoal-obsidian basalt albedo (~0.015 - 0.038)
    float rockVar = vnoise2(p.xz * 0.09 + p.y * 0.05);
    vec3 basaltAlbedo = mix(vec3(0.015, 0.017, 0.023), vec3(0.038, 0.041, 0.050), rockVar);

    // Crisp alpine snow shelves resting ONLY on flatter high ledges (N.y > 0.66)
    float snowNoise = vnoise2(p.xz * 0.13 + vec2(2.3, 6.1));
    float elevFactor = smoothstep(2.0, 8.8, p.y + (snowNoise - 0.5) * 3.6);
    float slopeSnow = smoothstep(0.66, 0.86, N.y + (snowNoise - 0.5) * 0.15);
    float snowMask = clamp(slopeSnow * elevFactor, 0.0, 0.92);

    vec3 snowAlbedo = vec3(0.46, 0.55, 0.68);
    vec3 albedo = mix(basaltAlbedo, snowAlbedo, snowMask);
    float roughness = mix(0.74, 0.88, snowMask);

    // Crisp cold Arctic moonlight carving ridge crests and alpine gullies
    float ndlMoon = max(dot(N, Lmoon), 0.0);
    vec3 moonLight = vec3(0.32, 0.44, 0.66) * (0.95 + uStageRig * 0.05);
    vec3 col = albedo * moonLight * ndlMoon * shadow;

    // Deep midnight sky hemisphere ambient
    float hemi = 0.5 + 0.5 * N.y;
    vec3 skyAmb = mix(vec3(0.008, 0.012, 0.024), vec3(0.048, 0.075, 0.118), hemi);
    col += albedo * skyAmb;

    // Subtle crisp wet basalt moonlight specular highlight
    float specMoon = ggxSpec(N, V, Lmoon, roughness) * ndlMoon * shadow;
    col += vec3(0.36, 0.50, 0.72) * specMoon * mix(0.06, 0.02, snowMask);

    // STRICT ANTI-GREEN-WASH RULE: Aurora contributes ONLY a soft low-intensity grazing Fresnel rim!
    float NoV = max(dot(N, V), 0.0);
    float grazingRim = schlickFresnel(NoV, 0.02) * smoothstep(0.18, 0.88, max(dot(N, Laurora), 0.0));
    vec3 auroraRimCol = tintAuroraColor(vec3(0.10, 0.54, 0.32), 0.80);
    col += auroraRimCol * grazingRim * (0.052 + uAudioEnergy * 0.028) * mix(0.60, 0.85, snowMask);

    // Wet shoreline darkening near water level
    float wetBand = 1.0 - smoothstep(-0.05, 1.35, p.y);
    col *= mix(1.0, 0.52, wetBand);

    return col;
  }

  // SHADING: TRANSLUCENT CHISELED GLACIAL ICEBERGS (HIGH-CONTRAST BEER-LAMBERT + CAVITY AO + SNOW SHELVES)
  vec3 shadeGlacialIce(vec3 p, vec3 N, vec3 V, float t, float detailFade) {
    // Directional moonlight from left-front-above carves razor contrast across every concave ice facet!
    vec3 Lmoon = safeNorm(vec3(-0.62, 0.52, 0.58));
    vec3 Lback = safeNorm(vec3(0.22, 0.58, -0.78));
    vec3 Laurora = safeNorm(vec3(0.10, 0.90, -0.42));

    // Real 4-tap SDF cavity occlusion inside carved ablation hollows & fractured clefts
    float ao = calcIceAO(p, N, detailFade);

    // Compressed wind-packed snow crust on flatter upper ledges & brash-ice tops (N.y > 0.62)
    float snowTex = vnoise3(p * 1.55 + vec3(1.2, 4.7, 2.1));
    float isBrash = 1.0 - smoothstep(0.14, 0.44, p.y);
    float snowThreshold = mix(0.62, 0.76, isBrash);
    float snowMask = smoothstep(snowThreshold, snowThreshold + 0.16, N.y + (snowTex - 0.5) * 0.16)
                   * smoothstep(0.05, 0.22, p.y);

    // Internal glacial crystal fracture veins & trapped air-bubble striations
    float veins = smoothstep(0.46, 0.84, vnoise3(p * vec3(1.2, 3.6, 1.2) + vec3(2.5)));

    // 3-tap Beer-Lambert optical extinction through refracted ice chord (true deep vs thin contrast!)
    vec3 refrDir = refract(-V, N, 1.0 / 1.309);
    if (dot(refrDir, refrDir) < 0.01) refrDir = -V;
    float d1 = sdIcebergs(p + refrDir * 0.35, 0.0, false);
    float d2 = sdIcebergs(p + refrDir * 1.10, 0.0, false);
    float d3 = sdIcebergs(p + refrDir * 2.50, 0.0, false);
    float opticalDepth = clamp(max(0.0, -d1) * 1.15 + max(0.0, -d2) * 1.65 + max(0.0, -d3) * 1.95, 0.06, 6.5);

    // Backlight chord taps toward the bright aurora/sky behind the iceberg (thin edges glow!)
    float l1 = sdIcebergs(p + Lback * 0.55, 0.0, false);
    float l2 = sdIcebergs(p + Laurora * 0.95, 0.0, false);
    float thinEdge = exp(-max(0.0, -l1) * 1.85) * 0.60 + exp(-max(0.0, -l2) * 1.45) * 0.40;

    // Glacial ice optical absorption coefficients: thick cores turn deep abyssal sapphire-indigo,
    // while thin fractured edges transmit luminous glacial aquamarine-sapphire!
    vec3 sigmaA = vec3(0.76, 0.28, 0.105);
    vec3 transmittance = exp(-sigmaA * opticalDepth * 1.55);

    // Rich photographic high-contrast glacial palette (deep cobalt shadows + luminous edge glow)
    vec3 deepSapphire = vec3(0.005, 0.022, 0.068);
    vec3 midGlacial   = vec3(0.018, 0.105, 0.245);
    vec3 edgeAqua     = tintAuroraColor(vec3(0.07, 0.46, 0.74), 0.30);

    vec3 iceBody = mix(deepSapphire, midGlacial, clamp(transmittance.b * 0.78, 0.0, 1.0));
    iceBody = mix(iceBody, edgeAqua, clamp(thinEdge * transmittance.g * 0.74, 0.0, 0.78));

    // Directional moonlight diffuse + deep sculpted AO inside concavities
    float ndlMoon = max(dot(N, Lmoon), 0.0);
    float ndlAurora = max(dot(N, Laurora), 0.0);
    float NoV = max(dot(N, V), 0.0);

    vec3 directIce = iceBody * (0.12 * ao + 0.82 * ndlMoon * (0.40 + 0.60 * ao));

    // Backlit Beer-Lambert subsurface scatter concentrated strictly on thin ridges & translucent corners
    vec3 backLight = vec3(0.09, 0.34, 0.62) * thinEdge
                   + tintAuroraColor(vec3(0.07, 0.44, 0.34), 0.68) * (0.16 + uAudioEnergy * 0.16) * thinEdge;
    vec3 sss = transmittance * backLight * (0.22 + 0.68 * thinEdge) * (1.0 - snowMask * 0.88);
    sss += vec3(0.03, 0.10, 0.20) * veins * transmittance.b * (0.26 + 0.42 * ndlMoon) * (1.0 - snowMask);

    // Dielectric Fresnel (ice IOR 1.309 -> F0 = 0.018)
    float fresnel = schlickFresnel(NoV, 0.018);

    // Crisp reflection of dark sky & aurora on cleaved ice facets
    vec3 R = reflect(-V, N);
    vec3 envRefl = mix(vec3(0.006, 0.018, 0.042), vec3(0.04, 0.13, 0.24), clamp(R.y * 0.85 + 0.2, 0.0, 1.0));
    envRefl += tintAuroraColor(vec3(0.08, 0.46, 0.32), 0.78) * smoothstep(0.06, 0.62, R.y) * (0.18 + uAudioEnergy * 0.14);

    // Calibrated crystalline GGX specular glints along sharp fracture ridges
    float roughness = mix(0.24 + veins * 0.14, 0.86, snowMask);
    float specMoon = ggxSpec(N, V, Lmoon, roughness) * ndlMoon;
    float specAurora = ggxSpec(N, V, Laurora, roughness + 0.14) * ndlAurora;
    vec3 specCol = vec3(0.55, 0.76, 0.98) * specMoon * 0.30
                 + tintAuroraColor(vec3(0.16, 0.68, 0.46), 0.78) * specAurora * (0.12 + uAudioEnergy * 0.09);

    // Matte wind-packed arctic snow shelves catching moonlight & faint aurora tint
    vec3 snowBase = vec3(0.40, 0.49, 0.62) * (0.14 * ao + 0.86 * ndlMoon)
                  + tintAuroraColor(vec3(0.08, 0.30, 0.22), 0.65) * ndlAurora * (0.08 + uAudioEnergy * 0.05);

    vec3 iceFinal = directIce + sss + envRefl * fresnel * (0.85 - snowMask * 0.76) * ao + specCol * (1.0 - snowMask * 0.90);
    vec3 col = mix(iceFinal, snowBase, snowMask);

    // Grounding waterline darkening & subtle wet frost rim at y = 0
    float waterContact = 1.0 - smoothstep(0.0, 0.34, p.y);
    col *= mix(1.0, 0.64, waterContact);
    col += vec3(0.05, 0.18, 0.32) * exp(-safePow(p.y / 0.055, 2.0)) * 0.32;

    return col;
  }

  // ---------------- RAYMARCHING INTERSECTORS ----------------
  // Precision terrain raymarch starting at fjord mouth (z=-36) with fine 0.003*t minimum step -> ZERO saw-tooth silhouettes!
  float marchTerrain(vec3 ro, vec3 rd, float maxT) {
    if (rd.y > 0.44) return -1.0;

    float t = 0.8;
    if (ro.z > -35.0 && rd.z < -0.05) {
      t = max(t, (-35.0 - ro.z) / rd.z);
    }

    float prevT = t;
    int maxSteps = int(uTerrainSteps);
    for (int i = 0; i < 120; i++) {
      if (i >= maxSteps || t > maxT) break;
      vec3 p = ro + rd * t;
      if (p.y > 58.0 && rd.y > 0.0) return -1.0;
      float footprint = max(0.004, (t * uTanHalfFov * 2.0) / max(uResolution.y, 480.0));
      float h = p.y - terrainHeight(p.xz, footprint, 6);
      if (h < 0.0018 * t) {
        float lo = prevT;
        float hi = t;
        for (int b = 0; b < 6; b++) {
          float mid = 0.5 * (lo + hi);
          vec3 mp = ro + rd * mid;
          float mh = mp.y - terrainHeight(mp.xz, footprint, 7);
          if (mh < 0.0) hi = mid; else lo = mid;
        }
        return 0.5 * (lo + hi);
      }
      prevT = t;
      // Fine 0.0035*t floor near crests + generous 8.5m cap across open valleys eliminates both saw-teeth & valley gaps!
      t += clamp(h * 0.31, 0.0035 * t, 8.5);
    }
    return -1.0;
  }

  float marchIcebergs(vec3 ro, vec3 rd, float maxT) {
    if (rd.y > 0.30) return -1.0;

    float t = 0.35;
    if (ro.z > 6.5 && rd.z < -0.05) {
      t = max(t, (6.5 - ro.z) / rd.z);
    }

    int maxSteps = int(uIceSteps);
    for (int i = 0; i < 112; i++) {
      if (i >= maxSteps || t > maxT) break;
      vec3 p = ro + rd * t;
      if (p.y > 13.0 && rd.y > 0.0) return -1.0;
      if (p.z < -73.0 && rd.z < 0.0) return -1.0;
      float detailFade = 1.0 - smoothstep(12.0, 58.0, t);
      float d = sdIcebergs(p, detailFade, t < 56.0);
      if (d < max(0.0012, 0.0007 * t)) {
        return t;
      }
      t += max(0.025 + 0.0018 * t, d * 0.84);
    }
    return -1.0;
  }

  // Authentic silky raytraced reflection into sculpted icebergs, basalt fjord, and volumetric aurora
  vec3 traceWaterReflection(vec3 wp, vec3 R, float jitter) {
    vec3 rRo = wp + vec3(0.0, 0.03, 0.0);
    int reflSteps = int(uReflectSteps);

    // 1. Reflected iceberg hit
    float tIce = 0.20;
    bool hitIce = false;
    for (int i = 0; i < 48; i++) {
      if (i >= reflSteps || tIce > 66.0) break;
      vec3 p = rRo + R * tIce;
      if (p.y > 11.0 && R.y > 0.0) break;
      float d = sdIcebergs(p, 0.35, tIce < 36.0);
      if (d < 0.022) {
        hitIce = true;
        break;
      }
      tIce += max(0.10, d * 0.88);
    }

    if (hitIce) {
      vec3 ip = rRo + R * tIce;
      vec3 iN = calcIceNormal(ip, tIce, 0.35);
      vec3 col = shadeGlacialIce(ip, iN, -R, tIce, 0.35);
      return applyArcticAerialPerspective(col, tIce, R);
    }

    // 2. Reflected volcanic basalt mountain silhouette (distance-proportional stepping so zero sky leaks!)
    float tTer = 1.0;
    if (rRo.z > -20.0 && R.z < -0.05) {
      tTer = max(tTer, (-20.0 - rRo.z) / R.z);
    }
    bool hitTer = false;
    int terSteps = max(reflSteps, 38);
    for (int i = 0; i < 50; i++) {
      if (i >= terSteps || tTer > 250.0) break;
      vec3 p = rRo + R * tTer;
      if (p.y > 58.0 && R.y > 0.0) break;
      float h = p.y - terrainHeight(p.xz, 0.06 + 0.002 * tTer, 5);
      if (h < 0.012 * tTer) {
        hitTer = true;
        break;
      }
      tTer += max(0.020 * tTer, h * 0.38);
    }

    if (hitTer) {
      vec3 tp = rRo + R * tTer;
      vec3 tN = calcTerrainNormal(tp, tTer * 1.25);
      vec3 col = shadeBasaltTerrain(tp, tN, -R, tTer);
      return applyArcticAerialPerspective(col, tTer, R);
    }

    // 3. Silky reflected midnight sky + sculpted aurora (softened jitter prevents halftone reflection grain)
    return evalSkyAndAurora(rRo, R, 0.5 * (jitter + 0.5), int(uReflectAuroraSteps));
  }

  void main() {
    vec2 res = max(uResolution, vec2(1.0));
    vec2 ndc = vUv * 2.0 - 1.0;
    float aspect = res.x / res.y;

    // Locked vertical FOV camera basis (seamless 4:3 -> 16:9 -> 21:9 -> 32:9 @ 5K framing)
    vec3 ro = uCamPos;
    vec3 forward = safeNorm(uCamTarget - ro);
    vec3 right = safeNorm(cross(forward, vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(right, forward);

    vec3 rd = safeNorm(forward + (right * (ndc.x * aspect) + up * ndc.y) * uTanHalfFov);
    float jitter = ign(gl_FragCoord.xy + fract(uTime * 0.13) * 19.0);

    // 1. Primary water plane intersection (y = 0.0)
    float tWater = (rd.y < -0.0004 && ro.y > 0.0) ? (-ro.y / rd.y) : MAX_DIST;
    if (tWater < 0.0 || tWater > MAX_DIST) tWater = MAX_DIST;

    // 2. Sculpted glacial icebergs
    float tIce = marchIcebergs(ro, rd, min(tWater, 80.0));

    // 3. Eroded Vestrahorn volcanic basalt fjord & coastal sea-stacks
    float tLimit = min(tWater, tIce > 0.0 ? tIce : MAX_DIST);
    float tTer = marchTerrain(ro, rd, tLimit);

    vec3 color = vec3(0.0);

    if (tIce > 0.0 && (tTer < 0.0 || tIce < tTer) && tIce < tWater) {
      vec3 p = ro + rd * tIce;
      float detailFade = 1.0 - smoothstep(12.0, 56.0, tIce);
      vec3 N = calcIceNormal(p, tIce, detailFade);
      color = shadeGlacialIce(p, N, -rd, tIce, detailFade);
      color = applyArcticAerialPerspective(color, tIce, rd);
    } else if (tTer > 0.0 && tTer < tWater) {
      vec3 p = ro + rd * tTer;
      vec3 N = calcTerrainNormal(p, tTer);
      color = shadeBasaltTerrain(p, N, -rd, tTer);
      color = applyArcticAerialPerspective(color, tTer, rd);
    } else if (tWater < MAX_DIST) {
      vec3 wp = ro + rd * tWater;
      vec3 wN = calcWaterNormal(wp.xz, tWater);
      vec3 V = -rd;
      float NoV = max(dot(wN, V), 0.002);

      // Authentic Schlick Fresnel (water IOR 1.333 -> F0 = 0.02)
      float fresnel = schlickFresnel(NoV, 0.02);

      vec3 R = reflect(rd, wN);
      R.y = max(R.y, 0.006);
      R = safeNorm(R);

      vec3 reflCol = traceWaterReflection(wp, R, jitter);

      // Ink-black volcanic glacial lagoon body
      vec3 waterDeep = vec3(0.003, 0.007, 0.014);

      // Shoreline & iceberg waterline contact AO + subtle submerged sapphire ice-keel scatter
      float dBerg = sdIcebergs(wp, 0.0, false);
      float contactAO = smoothstep(0.0, 1.35, dBerg);
      float submergedKeel = exp(-max(dBerg, 0.0) * 1.85) * (1.0 - smoothstep(8.0, 52.0, tWater));
      vec3 keelGlow = tintAuroraColor(vec3(0.03, 0.22, 0.42), 0.22) * submergedKeel * (0.26 + 0.12 * (1.0 - fresnel));

      float meniscus = exp(-safePow(max(dBerg, 0.0) / 0.13, 2.0)) * (1.0 - smoothstep(6.0, 40.0, tWater));

      vec3 Lmoon = safeNorm(vec3(-0.62, 0.52, 0.58));
      float waterSpec = ggxSpec(wN, V, Lmoon, 0.07) * 0.22 * exp(-tWater * 0.022);

      color = mix(waterDeep + keelGlow, reflCol * 0.86, clamp(fresnel * 0.94 + 0.06, 0.0, 0.96));
      color *= mix(0.42, 1.0, contactAO);
      color += vec3(0.16, 0.34, 0.50) * meniscus * 0.22 + vec3(0.38, 0.54, 0.76) * waterSpec;
      color = applyArcticAerialPerspective(color, tWater, rd);
    } else {
      color = evalSkyAndAurora(ro, rd, jitter, int(uAuroraSteps));
    }

    // Hard NaN/Inf & negative guard (Apple-Metal / WebGL2 HDR bloom safety)
    color = max(color, vec3(0.0));
    if (any(isnan(color)) || any(isinf(color))) {
      color = vec3(0.0);
    }

    gl_FragColor = vec4(color, 1.0);
  }
`;
function buildIcelandAuroraRaymarchScene(scene, _library, options = {}) {
const { qualityTier = 0, isSoftwareGl = false } = options || {};
const root = new THREE.Group();
root.name = 'iceland-aurora-zero-polygon-raymarch';
scene.add(root);
const noiseTex = createSeamlessNoiseLUT(256);
const triGeo = new THREE.BufferGeometry();
triGeo.setAttribute(
'position',
new THREE.BufferAttribute(new Float32Array([
-1, -1, 0,
3, -1, 0,
-1, 3, 0,
]), 3)
);
let activeBudget = getIcelandRaymarchBudget(qualityTier, isSoftwareGl);
const uniforms = {
uNoiseTex: { value: noiseTex },
uResolution: { value: new THREE.Vector2(1600, 1200) },
uTime: { value: 3.6 },
uSlowTime: { value: 1.8 },
uAudioEnergy: { value: 0.42 },
uSubBass: { value: 0.35 },
uSpectralFlux: { value: 0.22 },
uHighShimmer: { value: 0.28 },
uIdleBlend: { value: 0.5 },
uStageRig: { value: 0.0 },
uCamPos: { value: new THREE.Vector3(0.0, 3.25, 16.4) },
uCamTarget: { value: new THREE.Vector3(0.0, 7.0, -48.0) },
uTanHalfFov: { value: Math.tan((42 * Math.PI) / 360) },
uTintColor: { value: new THREE.Color(0xffffff) },
uTintStrength: { value: 0.0 },
uAuroraSteps: { value: activeBudget.auroraSteps },
uReflectAuroraSteps: { value: activeBudget.reflectAuroraSteps },
uTerrainSteps: { value: activeBudget.terrainSteps },
uIceSteps: { value: activeBudget.iceSteps },
uShadowSteps: { value: activeBudget.shadowSteps },
uReflectSteps: { value: activeBudget.reflectSteps },
};
const material = new THREE.ShaderMaterial({
uniforms,
vertexShader: ICELAND_AURORA_VERTEX_SHADER,
fragmentShader: ICELAND_AURORA_FRAGMENT_SHADER,
depthWrite: false,
depthTest: false,
toneMapped: false,
});
const fullscreenTriangle = new THREE.Mesh(triGeo, material);
fullscreenTriangle.frustumCulled = false;
fullscreenTriangle.renderOrder = 0;
root.add(fullscreenTriangle);
let lastResolutionW = 1600;
let lastResolutionH = 1200;
return {
root,
bgColor: 0x020612,
vFovDeg: 42,
exposure: 1.06,
chromatic: 0.0009,
vignette: 0.22,
grain: 0.011,
anamorphic: 0.09,
anamorphicTint: 0x7ef5cb,
gradeSat: 1.06,
bloom: { threshold: 1.18, strength: 0.30, radius: 0.36 },
cameraConfig: { baseDist: 26.0, heroHalfWidth: 16.5, margin: 1.08, minFactor: 0.92, maxFactor: 1.32 },
update({
ballistics: b,
camera,
adaptiveDist,
yaw,
pitch,
stageRig,
qualityTier: liveTier,
colorTintHex,
colorTintStrength,
resolutionWidth,
resolutionHeight,
}) {
const tier = Number.isFinite(liveTier) ? liveTier : qualityTier;
activeBudget = getIcelandRaymarchBudget(tier, isSoftwareGl);
uniforms.uAuroraSteps.value = activeBudget.auroraSteps;
uniforms.uReflectAuroraSteps.value = activeBudget.reflectAuroraSteps;
uniforms.uTerrainSteps.value = activeBudget.terrainSteps;
uniforms.uIceSteps.value = activeBudget.iceSteps;
uniforms.uShadowSteps.value = activeBudget.shadowSteps;
uniforms.uReflectSteps.value = activeBudget.reflectSteps;
if (resolutionWidth > 0 && resolutionHeight > 0) {
lastResolutionW = resolutionWidth;
lastResolutionH = resolutionHeight;
uniforms.uResolution.value.set(resolutionWidth, resolutionHeight);
}
const audioEnergy = Math.max(0.0, Math.min(1.6, b.bass * 0.50 + b.subBass * 0.24 + b.incandescence * 0.26));
uniforms.uTime.value = b.time;
uniforms.uSlowTime.value = b.slowTime;
uniforms.uAudioEnergy.value = audioEnergy;
uniforms.uSubBass.value = Math.max(0.0, Math.min(1.5, b.subBass || 0));
uniforms.uSpectralFlux.value = Math.max(0.0, Math.min(1.5, b.spectralFlux || 0));
uniforms.uHighShimmer.value = Math.max(0.0, Math.min(1.5, b.high * 0.72 + b.mid * 0.28));
uniforms.uIdleBlend.value = b.idleBlend ?? 0.5;
uniforms.uStageRig.value = Number(stageRig) || 0;
if (colorTintHex && colorTintStrength > 0.001) {
uniforms.uTintColor.value.set(colorTintHex);
uniforms.uTintStrength.value = Math.max(0.0, Math.min(0.85, colorTintStrength));
} else {
uniforms.uTintColor.value.setHex(0xffffff);
uniforms.uTintStrength.value = 0.0;
}
const camX = Math.sin(b.slowTime * 0.065) * 1.45 + yaw * 6.8 + (b.tremorX || 0) * 0.8;
const camY = Math.max(1.85, 3.25 + Math.cos(b.slowTime * 0.055) * 0.16 + pitch * 2.6);
const camZ = 16.4 + (adaptiveDist - 26.0) * 0.34;
const targetX = yaw * 3.6;
const targetY = 7.0 + pitch * 6.2;
const targetZ = -48.0;
uniforms.uCamPos.value.set(camX, camY, camZ);
uniforms.uCamTarget.value.set(targetX, targetY, targetZ);
uniforms.uTanHalfFov.value = Math.tan(((camera?.fov || 42) * Math.PI) / 360);
if (camera) {
camera.position.set(camX, camY, camZ);
camera.lookAt(targetX, targetY, targetZ);
}
return {
shockCenterX: 0.5,
shockCenterY: 0.64,
shockRadius: 0.0,
shockStrength: 0.0,
heatShimmer: 0.0,
godRayStrength: 0.0,
};
},
getSceneMetrics() {
return {
pipeline: 'zero-polygon-glsl-raymarch',
polygonMeshes: 0,
fullscreenTriangles: 1,
qualityTier: activeBudget.qualityTier,
auroraSteps: activeBudget.auroraSteps,
reflectAuroraSteps: activeBudget.reflectAuroraSteps,
terrainSteps: activeBudget.terrainSteps,
iceSteps: activeBudget.iceSteps,
shadowSteps: activeBudget.shadowSteps,
reflectSteps: activeBudget.reflectSteps,
resolution: [lastResolutionW, lastResolutionH],
};
},
dispose() {
scene.remove(root);
triGeo.dispose();
material.dispose();
noiseTex.dispose();
},
};
}

return { ICELAND_AURORA_VERTEX_SHADER, ICELAND_AURORA_FRAGMENT_SHADER, getIcelandRaymarchBudget, buildIcelandAuroraRaymarchScene };
})();
if(!__mods["cinema-neon-rain.js"])__mods["cinema-neon-rain.js"]=(function(){
const THREE = __mods["../../node_modules/three/build/three.module.js"];
const { SCALE_TIERS } = __mods["audio-ballistics.js"];
const { createAtmosphereSky } = __mods["atmosphere-sky.js"];
const {
REFLECTION_EXCLUDE_LAYER,
createPlanarReflection,
} = __mods["planar-reflection.js"];
const { createVolumetricStrataLayer } = __mods["volumetric-strata.js"];
const NEON_RAIN_BAND_COUNT = 64;
function createSeededRng(seed = 2049) {
let s = seed >>> 0;
return () => {
s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
return s / 4294967296;
};
}
class NeonRainEqAnalyzer {
constructor(bandCount = NEON_RAIN_BAND_COUNT) {
this.bandCount = bandCount;
this.levels = new Float32Array(bandCount);
this.peaks = new Float32Array(bandCount);
this.peakHang = new Float32Array(bandCount);
this.peakVel = new Float32Array(bandCount);
this.transients = new Float32Array(bandCount);
this.averages = new Float32Array(bandCount);
this.texData = new Uint8Array(bandCount * 2 * 4);
this.meanEnergy = 0;
this.bassEnergy = 0;
this.midEnergy = 0;
this.highEnergy = 0;
}
update(audioData, ballistics, dt = 0.01667) {
const safeDt = Math.max(0.001, Math.min(0.1, Number(dt) || 0.01667));
const n = this.bandCount;
const spec = audioData?.specSmooth;
const freqMain = audioData?.freqMain;
const bands = audioData?.bands;
const specLen = (spec && spec.length >= 16)
? spec.length
: (freqMain && freqMain.length >= 16 ? freqMain.length : 0);
const bandsLen = (bands && bands.length >= 8) ? bands.length : 0;
const t = ballistics?.time ?? 0;
const idleBlend = Math.max(0, Math.min(1, ballistics?.idleBlend ?? 0));
const rawEnergy = Math.max(
Number(audioData?.energy) || 0,
(ballistics?.bass || 0) * 0.5 + (ballistics?.mid || 0) * 0.35 + (ballistics?.high || 0) * 0.25
);
const hasLiveSpectrum = specLen > 0 || bandsLen > 0;
let rawSpecSum = 0;
if (specLen > 0) {
for (let k = 0; k < 16; k++) {
const idx = Math.min(specLen - 1, Math.floor((k / 16) * specLen * 0.5));
rawSpecSum += spec ? (spec[idx] || 0) : ((freqMain[idx] || 0) / 255);
}
} else if (bandsLen > 0) {
for (let k = 0; k < Math.min(16, bandsLen); k++) {
rawSpecSum += bands[k] || 0;
}
}
const isSilentInput = rawSpecSum < 0.002 && (Number(audioData?.energy) || 0) < 0.005;
const attackAlpha = 1 - Math.exp(-safeDt * 28.0);
const decayAlpha = 1 - Math.exp(-safeDt * 5.4);
const avgAlpha = 1 - Math.exp(-safeDt * 2.2);
const transDecay = Math.exp(-safeDt * 12.0);
const hangDuration = 0.24;
const peakGravity = 1.75;
let sumAll = 0;
let sumBass = 0;
let sumMid = 0;
let sumHigh = 0;
for (let i = 0; i < n; i++) {
const u = i / (n - 1);
let raw = 0;
if (hasLiveSpectrum && !isSilentInput) {
if (specLen > 0) {
const binStart = Math.floor(Math.pow(u, 1.62) * (specLen * 0.70));
const binEnd = Math.max(
binStart + 1,
Math.floor(Math.pow(Math.min(1, (i + 1) / n), 1.62) * (specLen * 0.70))
);
let peakBin = 0;
let accBin = 0;
let cnt = 0;
const clampedEnd = Math.min(specLen, binEnd);
for (let b = binStart; b < clampedEnd; b++) {
const v = spec ? (spec[b] || 0) : ((freqMain[b] || 0) / 255);
if (v > peakBin) peakBin = v;
accBin += v;
cnt++;
}
const avgBin = cnt > 0 ? accBin / cnt : 0;
raw = peakBin * 0.62 + avgBin * 0.38;
raw *= 0.88 + Math.pow(u, 0.75) * 0.62;
} else {
const bPos = u * (bandsLen - 1);
const b0 = Math.floor(bPos);
const b1 = Math.min(bandsLen - 1, b0 + 1);
const frac = bPos - b0;
raw = (bands[b0] || 0) * (1 - frac) + (bands[b1] || 0) * frac;
raw *= 0.92 + Math.pow(u, 0.7) * 0.38;
}
}
const livingIdle = isSilentInput
? (0.045 + 0.035 * Math.sin(u * 10.5 + t * 1.15) * Math.sin(u * 5.2 - t * 0.7))
: idleBlend * (
0.075
+ 0.14 * Math.exp(-Math.pow((u - 0.16) / 0.11, 2)) * (0.55 + 0.45 * Math.sin(t * 2.1 + u * 6.0))
+ 0.11 * Math.exp(-Math.pow((u - 0.48) / 0.14, 2)) * (0.5 + 0.5 * Math.cos(t * 1.7 - u * 9.0))
+ 0.08 * Math.exp(-Math.pow((u - 0.78) / 0.12, 2)) * (0.5 + 0.5 * Math.sin(t * 2.9 + u * 13.0))
);
const target = Math.max(0.02, Math.min(1.0, raw * (1.0 - idleBlend * 0.65) + livingIdle));
const prev = this.levels[i];
const next = target > prev
? prev + (target - prev) * attackAlpha
: prev + (target - prev) * decayAlpha;
this.levels[i] = next;
const rise = Math.max(0, target - prev);
this.transients[i] = Math.min(1.0, Math.max(this.transients[i] * transDecay, rise * 3.4));
this.averages[i] += (next - this.averages[i]) * avgAlpha;
if (next >= this.peaks[i]) {
this.peaks[i] = next;
this.peakHang[i] = hangDuration;
this.peakVel[i] = 0;
} else if (this.peakHang[i] > 0) {
this.peakHang[i] = Math.max(0, this.peakHang[i] - safeDt);
} else {
this.peakVel[i] += peakGravity * safeDt;
this.peaks[i] = Math.max(next, this.peaks[i] - this.peakVel[i] * safeDt);
}
sumAll += next;
if (u < 0.30) sumBass += next;
else if (u < 0.68) sumMid += next;
else sumHigh += next;
const o0 = i * 4;
this.texData[o0] = Math.round(Math.max(0, Math.min(1, next)) * 255);
this.texData[o0 + 1] = Math.round(Math.max(0, Math.min(1, this.peaks[i])) * 255);
this.texData[o0 + 2] = Math.round(Math.max(0, Math.min(1, this.transients[i])) * 255);
this.texData[o0 + 3] = Math.round(Math.max(0, Math.min(1, this.averages[i])) * 255);
const o1 = (n + i) * 4;
this.texData[o1] = Math.round(Math.max(0, Math.min(1, this.averages[i])) * 255);
this.texData[o1 + 1] = Math.round(Math.max(0, Math.min(1, Math.max(next, this.peaks[i] * 0.92))) * 255);
this.texData[o1 + 2] = Math.round(Math.max(0, Math.min(1, rawEnergy)) * 255);
this.texData[o1 + 3] = 255;
}
this.meanEnergy = sumAll / n;
this.bassEnergy = sumBass / Math.max(1, Math.floor(n * 0.30));
this.midEnergy = sumMid / Math.max(1, Math.floor(n * 0.38));
this.highEnergy = sumHigh / Math.max(1, Math.ceil(n * 0.32));
}
}
function createFrequencyScaleTexture() {
if (typeof document === 'undefined') {
const fallback = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat);
fallback.needsUpdate = true;
return fallback;
}
const w = 1024;
const h = 128;
const canvas = document.createElement('canvas');
canvas.width = w;
canvas.height = h;
const ctx = canvas.getContext('2d');
ctx.clearRect(0, 0, w, h);
ctx.strokeStyle = 'rgba(170, 224, 255, 0.38)';
ctx.lineWidth = 2;
ctx.beginPath();
ctx.moveTo(16, 20);
ctx.lineTo(w - 16, 20);
ctx.stroke();
ctx.strokeStyle = 'rgba(140, 210, 255, 0.34)';
ctx.lineWidth = 1.5;
for (let i = 0; i <= 48; i++) {
const x = 24 + (i / 48) * (w - 48);
const major = i % 6 === 0;
ctx.beginPath();
ctx.moveTo(x, 20);
ctx.lineTo(x, major ? 44 : 33);
ctx.stroke();
}
const labels = [
{ u: 0.04, text: '32Hz' },
{ u: 0.16, text: '60Hz' },
{ u: 0.31, text: '250Hz' },
{ u: 0.50, text: '1kHz' },
{ u: 0.70, text: '4kHz' },
{ u: 0.88, text: '16kHz' },
];
ctx.font = '600 26px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
ctx.textAlign = 'center';
ctx.textBaseline = 'top';
for (const lbl of labels) {
const x = 24 + lbl.u * (w - 48);
ctx.fillStyle = 'rgba(215, 240, 255, 0.92)';
ctx.fillText(lbl.text, x, 54);
}
ctx.font = '600 18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
ctx.textAlign = 'left';
ctx.fillStyle = 'rgba(255, 165, 92, 0.78)';
ctx.fillText('SONORA RTA-64 // SECTOR 09', 24, 92);
ctx.textAlign = 'right';
ctx.fillStyle = 'rgba(110, 232, 255, 0.78)';
ctx.fillText('PEAK HOLD · dBFS', w - 24, 92);
const tex = new THREE.CanvasTexture(canvas);
tex.colorSpace = THREE.SRGBColorSpace;
tex.wrapS = THREE.ClampToEdgeWrapping;
tex.wrapT = THREE.ClampToEdgeWrapping;
tex.minFilter = THREE.LinearMipmapLinearFilter;
tex.magFilter = THREE.LinearFilter;
tex.needsUpdate = true;
return tex;
}
const ARCOLOGY_FACADE_VERTEX = `
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;
  varying vec3 vTint;

  void main() {
    vUv = uv;
    #ifdef USE_INSTANCING_COLOR
      vTint = instanceColor;
    #else
      vTint = vec3(1.0);
    #endif
    #ifdef USE_INSTANCING
      vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
      mat3 nMat = mat3(modelMatrix) * mat3(instanceMatrix);
    #else
      vec4 wp = modelMatrix * vec4(position, 1.0);
      mat3 nMat = mat3(modelMatrix);
    #endif
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(nMat * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const ARCOLOGY_FACADE_FRAGMENT = `
  precision highp float;

  uniform sampler2D tConcreteAlbedo;
  uniform sampler2D tConcreteNormal;
  uniform sampler2D tConcreteRough;
  uniform float uTime;
  uniform float uAudioBass;
  uniform float uAudioHigh;
  uniform float uRimBoost;
  uniform vec3 uWarmAccent;
  uniform vec3 uCoolAccent;
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;
  varying vec3 vTint;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.57);
    return fract(p.x * p.y);
  }

  vec3 hash32(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xxy + p3.yzz) * p3.zyx);
  }

  // True tangent-space ray-box interior room parallax mapping (ZERO flat checkerboard!)
  vec3 evalParallaxRoom(vec2 roomUv, vec2 cellId, vec3 viewT, float distFade) {
    vec3 rnd = hash32(cellId);
    // Floor occupancy clustering so dark mechanical & unoccupied floors read organically
    float floorCluster = hash21(vec2(cellId.y * 0.5, floor(cellId.x * 0.25)));
    float occupied = step(0.46, floorCluster) * step(0.36, rnd.x);

    // Ray-box intersection inside unit room [-0.5..0.5] with depth 0.85
    vec2 p = roomUv - 0.5;
    float depth = 0.72 + rnd.y * 0.45;
    vec3 rd = normalize(vec3(viewT.x, viewT.y, -max(abs(viewT.z), 0.18)));

    // Intersect back wall, ceiling/floor, and left/right partition walls
    float tBack = depth / max(0.05, -rd.z);
    float tX = ((rd.x > 0.0 ? 0.5 : -0.5) - p.x) / (abs(rd.x) > 0.001 ? rd.x : 0.001);
    float tY = ((rd.y > 0.0 ? 0.5 : -0.5) - p.y) / (abs(rd.y) > 0.001 ? rd.y : 0.001);
    float tHit = min(tBack, min(max(tX, 0.0), max(tY, 0.0)));
    vec3 hitPos = vec3(p, 0.0) + rd * tHit;

    // Determine which interior surface was hit
    bool hitBack = (tBack <= tX && tBack <= tY);
    bool hitFloorCeil = (!hitBack && tY <= tX);
    float depthShade = exp(-tHit * 0.95);

    // Unlit dark architectural glass room silhouette (still shows subtle interior depth & blinds)
    vec3 darkInterior = vec3(0.012, 0.018, 0.028) * (0.6 + 0.4 * depthShade);
    if (occupied < 0.5) {
      return darkInterior;
    }

    // Varied room archetypes: warm tungsten office, cool cyan server rack, amber industrial bay
    float isServer = step(0.76, rnd.z);
    float isAmber = step(0.58, rnd.z) * (1.0 - isServer);
    vec3 warmOffice = mix(vec3(1.0, 0.72, 0.42), vec3(1.0, 0.84, 0.62), rnd.y);
    vec3 serverCol = mix(uCoolAccent, vec3(0.35, 0.88, 1.0), 0.5);
    vec3 amberBay = mix(uWarmAccent, vec3(1.0, 0.48, 0.18), 0.5);
    vec3 roomTint = mix(warmOffice, amberBay, isAmber);
    roomTint = mix(roomTint, serverCol, isServer);

    float lum = 0.0;
    if (hitFloorCeil) {
      // Overhead linear fluorescent ceiling strips vs dark floor bounce
      if (hitPos.y > 0.0) {
        float strip = (1.0 - smoothstep(0.10, 0.28, abs(hitPos.x))) * (1.0 - smoothstep(0.15, 0.45, abs(fract(hitPos.z * 2.2) - 0.5)));
        lum = 0.35 + strip * 1.45;
      } else {
        lum = 0.22 * depthShade;
      }
    } else if (hitBack) {
      // Back wall: desk/cabinet silhouettes or vertical server rack blink columns
      float deskSil = smoothstep(-0.18, -0.05, hitPos.y);
      float blinds = 0.82 + 0.18 * sin(roomUv.y * 26.0);
      if (isServer > 0.5) {
        float rackCols = step(0.18, fract(hitPos.x * 5.0 + 0.5));
        float rackLed = step(0.65, hash21(floor(vec2(hitPos.x * 10.0, hitPos.y * 14.0)) + floor(uTime * 1.6 + rnd.x * 9.0)));
        lum = (0.30 + rackCols * 0.38 + rackLed * 1.25) * depthShade;
      } else {
        lum = (0.28 + 0.62 * deskSil) * depthShade * blinds;
      }
    } else {
      // Interior side partition walls catch warm/cool bounced light
      lum = (0.34 + 0.26 * (hitPos.y + 0.5)) * depthShade;
    }

    // Subtle Venetian blinds / window mullion framing
    float mullion = smoothstep(0.04, 0.08, roomUv.x) * smoothstep(0.04, 0.08, 1.0 - roomUv.x)
                  * smoothstep(0.06, 0.11, roomUv.y) * smoothstep(0.06, 0.11, 1.0 - roomUv.y);
    float intensity = (0.45 + 0.65 * rnd.y) * (0.85 + uAudioBass * 0.18);
    return mix(darkInterior, roomTint * lum * intensity, mullion * distFade);
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float dist = length(cameraPosition - vWorldPos);

    // World-space architectural coordinates for consistent floor & pier proportions
    float isSide = abs(N.x) > abs(N.z) ? 1.0 : 0.0;
    float horiz = mix(vWorldPos.x, vWorldPos.z, isSide);
    float horizFace = step(0.58, abs(N.y));
    float roofMask = step(0.62, N.y);
    float soffitMask = step(0.62, -N.y);

    // Board-formed brutalist precast concrete texture & normal micro-relief
    vec2 concUv = vec2(horiz * 0.11, vWorldPos.y * 0.11);
    vec3 concAlb = texture2D(tConcreteAlbedo, concUv).rgb * vTint;
    vec3 concN = texture2D(tConcreteNormal, concUv).xyz * 2.0 - 1.0;
    float concRough = texture2D(tConcreteRough, concUv).r;

    // Vertical rain streak darkening trails down wet concrete walls
    float rainStreak = sin(horiz * 2.8 + sin(horiz * 0.9) * 1.4) * 0.5 + 0.5;
    float wetPatch = smoothstep(0.32, 0.85, rainStreak * 0.65 + (1.0 - concRough) * 0.55);
    float effectiveRough = mix(0.62, 0.20, wetPatch);

    // Architectural bay layout: realistic skyscraper floor proportions (2.2m bay x 2.75m floor)
    float bayW = 2.2;
    float floorH = 2.75;
    vec2 bayCoord = vec2(horiz / bayW, vWorldPos.y / floorH);
    vec2 bayId = floor(bayCoord);
    vec2 bayF = fract(bayCoord);

    // Heavy precast vertical concrete pilasters (every 4th bay wider mega-pier) & solid utility floors
    float isMegaPier = step(2.6, mod(abs(bayId.x), 4.0));
    float isMechFloor = step(4.5, mod(abs(bayId.y), 6.0));
    float groundPlinth = 1.0 - smoothstep(4.2, 6.2, vWorldPos.y);
    float inWindowX = step(0.20, bayF.x) * step(bayF.x, 0.80);
    float inWindowY = step(0.26, bayF.y) * step(bayF.y, 0.76);
    float windowMask = (1.0 - horizFace) * (1.0 - isMegaPier) * (1.0 - isMechFloor) * (1.0 - groundPlinth) * inWindowX * inWindowY;

    // Construct tangent basis for parallax interior room rays
    vec3 T = isSide > 0.5 ? vec3(0.0, 0.0, sign(N.x)) : vec3(sign(N.z), 0.0, 0.0);
    vec3 B = vec3(0.0, 1.0, 0.0);
    vec3 viewT = vec3(dot(V, T), dot(V, B), dot(V, N));

    // Perturb concrete normal slightly (zero perturbation on flat glass panes)
    vec3 Np = normalize(N + (T * concN.x + B * concN.y) * (0.34 * (1.0 - windowMask)));

    // Local neon billboard spill lights + cold storm sky hemisphere
    vec3 LleftEQ = vec3(-13.4, 11.4, -20.0) - vWorldPos;
    vec3 LrightEQ = vec3(13.4, 11.8, -23.5) - vWorldPos;
    vec3 LbridgeEQ = vec3(0.0, 14.5, -34.0) - vWorldPos;
    float attenL = 1.0 / (1.0 + dot(LleftEQ, LleftEQ) * 0.0018);
    float attenR = 1.0 / (1.0 + dot(LrightEQ, LrightEQ) * 0.0018);
    float attenB = 1.0 / (1.0 + dot(LbridgeEQ, LbridgeEQ) * 0.0015);

    float ndlL = max(0.0, dot(Np, normalize(LleftEQ)));
    float ndlR = max(0.0, dot(Np, normalize(LrightEQ)));
    float ndlB = max(0.0, dot(Np, normalize(LbridgeEQ)));
    float hemi = 0.5 + 0.5 * Np.y;

    // Tactile wet brutalist concrete with crisp precast spandrel ledges & form-tie grooves
    vec3 darkConcrete = concAlb * vec3(0.14, 0.17, 0.23) * mix(1.0, 0.64, wetPatch);
    float slabShadow = 1.0 - 0.42 * (1.0 - smoothstep(0.0, 0.14, abs(bayF.y - 0.12))) * (1.0 - horizFace);
    float pierRib = 1.0 + 0.24 * isMegaPier * (1.0 - smoothstep(0.15, 0.48, abs(bayF.x - 0.5)));
    darkConcrete *= slabShadow * pierRib;

    vec3 litConcrete = darkConcrete * (
      mix(vec3(0.05, 0.07, 0.12), vec3(0.24, 0.34, 0.50), hemi)
      + uWarmAccent * ndlL * attenL * (3.2 + uAudioBass * 1.4)
      + uCoolAccent * ndlR * attenR * (3.4 + uAudioHigh * 1.3)
      + mix(uWarmAccent, uCoolAccent, 0.55) * ndlB * attenB * (2.4 + uAudioBass * 0.9)
    );

    // Wet grazing Fresnel sheen catching neon canyon bounce so brutalist ribbing sculpts cleanly
    float fresnel = pow(max(0.0001, 1.0 - clamp(dot(Np, V), 0.0, 1.0)), 3.2);
    vec3 rimColor = mix(uWarmAccent, uCoolAccent, smoothstep(-18.0, 18.0, vWorldPos.x));
    litConcrete += rimColor * fresnel * (0.28 + 0.34 * wetPatch) * (0.88 + uAudioBass * 0.25) * uRimBoost;

    // Specular wet concrete reflection of nearby EQ billboards
    vec3 H1 = normalize(normalize(LleftEQ) + V);
    vec3 H2 = normalize(normalize(LrightEQ) + V);
    float specPow = mix(20.0, 92.0, 1.0 - effectiveRough);
    float sp1 = pow(max(0.0001, dot(Np, H1)), specPow) * attenL * (1.0 - effectiveRough * 0.58);
    float sp2 = pow(max(0.0001, dot(Np, H2)), specPow) * attenR * (1.0 - effectiveRough * 0.58);
    litConcrete += (uWarmAccent * sp1 * 1.15 + uCoolAccent * sp2 * 1.15);

    // Evaluate ray-box parallax interior room behind recessed glass panes
    vec2 roomUv = vec2((bayF.x - 0.20) / 0.60, (bayF.y - 0.26) / 0.50);
    float distFade = 1.0 - smoothstep(140.0, 290.0, dist);
    vec3 roomCol = windowMask > 0.5 ? evalParallaxRoom(roomUv, bayId + vec2(isSide * 31.0, 0.0), viewT, distFade) : vec3(0.0);
    // Glass exterior reflection of canyon sky & neon
    vec3 glassRefl = mix(vec3(0.05, 0.10, 0.18), rimColor * 0.50, fresnel);
    vec3 glazedBay = roomCol + glassRefl * (0.26 + 0.54 * fresnel);

    vec3 col = mix(litConcrete, glazedBay, windowMask);

    // Recessed mechanical floor louvres & subtle industrial warning trim
    if (isMechFloor > 0.5 && horizFace < 0.5) {
      float louvre = 0.55 + 0.45 * sin(bayF.y * 46.0);
      col *= (0.52 + 0.38 * louvre);
    }

    // Subtle architectural aviation / soffit strips on skybridge undersides & crown edges
    float soffitStrip = soffitMask * smoothstep(0.32, 0.48, abs(vUv.y - 0.5));
    float roofEdge = roofMask * smoothstep(0.45, 0.50, max(abs(vUv.x - 0.5), abs(vUv.y - 0.5)));
    col += uCoolAccent * soffitStrip * (0.55 + uAudioHigh * 0.35);
    col += vec3(1.4, 0.22, 0.18) * roofEdge * (0.45 + 0.35 * sin(uTime * 1.9 + vWorldPos.x * 0.3));

    // Layered atmospheric canyon rain-mist (deep nocturnal blue-teal depth separation, distant monoliths stay crisp!)
    float heightMist = exp(-max(0.0, vWorldPos.y) * 0.019);
    float fogAmt = 1.0 - exp(-pow(max(0.0001, dist * uFogDensity * (0.64 + 0.44 * heightMist)), 1.32));
    vec3 mistCol = mix(uFogColor, uFogColor * 1.28 + vec3(0.012, 0.032, 0.054), heightMist * 0.55);
    col = mix(col, mistCol, clamp(fogAmt, 0.0, 0.86));

    col = max(col, vec3(0.0));
    if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
    gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(48.0)), 1.0);
  }
`;
const EQ_BILLBOARD_VERTEX = `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const EQ_BILLBOARD_FRAGMENT = `
  precision highp float;

  uniform sampler2D uEqDataTex;        // 64x2 live ballistic spectrum (R=bar, G=peak, B=transient, A=avg)
  uniform sampler2D uAudioSpectrumTex; // 256x32 rolling spectrogram from SonoraCinemaEngine
  uniform sampler2D uScaleTex;         // Crisp architectural frequency ticks & dBFS HUD reticle
  uniform float uSpectrumHead;
  uniform float uTime;
  uniform float uColumns;              // 32.0 (vertical/wing), 48.0 (skybridge), 16.0 (VU strip)
  uniform float uRows;                 // 44.0..56.0 micro-segmented horizontal LED bricks
  uniform float uShowScaleHud;         // 1.0 on skybridges & hero vertical displays
  uniform float uMirrorMode;           // 0.0 = low->high left-to-right, 1.0 = mirrored center-out, 2.0 = reversed
  uniform float uBrightness;
  uniform vec3 uTintColor;
  uniform float uTintStrength;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uSeed;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  // Frequency-stratified HDR palette: Amber-Crimson Bass -> Electric Cyan Mid -> Ice-White/Violet High
  vec3 eqBandColor(float bandU, float heightV) {
    vec3 bassLow = vec3(1.15, 0.14, 0.18);
    vec3 bassHigh = vec3(1.45, 0.68, 0.12);
    vec3 midLow = vec3(0.05, 0.72, 0.92);
    vec3 midHigh = vec3(0.18, 1.25, 1.38);
    vec3 highLow = vec3(0.42, 0.48, 1.35);
    vec3 highTop = vec3(1.18, 1.32, 1.55);

    vec3 bassCol = mix(bassLow, bassHigh, smoothstep(0.15, 0.88, heightV));
    vec3 midCol = mix(midLow, midHigh, smoothstep(0.15, 0.88, heightV));
    vec3 highCol = mix(highLow, highTop, smoothstep(0.20, 0.90, heightV));

    float m1 = smoothstep(0.24, 0.38, bandU);
    float m2 = smoothstep(0.62, 0.78, bandU);
    vec3 col = mix(bassCol, midCol, m1);
    col = mix(col, highCol, m2);

    // Optional Top-Bar Color Tray harmonization while preserving crisp multi-band contrast
    if (uTintStrength > 0.001) {
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 warmAlt = mix(uTintColor * 1.45, vec3(1.4, 1.28, 1.08), heightV * 0.45);
      vec3 coolAlt = mix(uTintColor.bgr * 1.25 + vec3(0.12, 0.24, 0.36), vec3(1.15, 1.35, 1.5), heightV * 0.4);
      vec3 tinted = mix(warmAlt, coolAlt, smoothstep(0.25, 0.82, bandU)) * max(0.45, lum);
      col = mix(col, tinted, clamp(uTintStrength * 0.78, 0.0, 0.85));
    }
    return col;
  }

  // Animated raindrop streaks trickling across the billboard's protective weather glass
  float glassRainStreaks(vec2 uv, float t) {
    vec2 g = vec2(uv.x * 26.0, uv.y * 4.5);
    vec2 id = floor(g);
    vec2 f = fract(g);
    float rnd = hash21(id + uSeed * 13.7);
    float speed = 0.28 + rnd * 0.42;
    float dropY = fract(f.y + t * speed + rnd);
    float xOff = (rnd - 0.5) * 0.55 + sin(uv.y * 18.0 + rnd * 12.0) * 0.06;
    float dx = abs(f.x - 0.5 - xOff);
    float head = 1.0 - smoothstep(0.02, 0.11, length(vec2(dx * 2.2, (dropY - 0.15) * 3.5)));
    float trail = (1.0 - smoothstep(0.01, 0.055, dx)) * smoothstep(0.15, 0.72, dropY) * (1.0 - smoothstep(0.72, 0.96, dropY));
    return (head * 0.9 + trail * 0.45) * step(0.42, rnd);
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float dist = length(cameraPosition - vWorldPos);

    // Reserve clean matte black bezel margin + lower HUD frequency ruler strip
    float hudBottom = uShowScaleHud > 0.5 ? 0.125 : 0.03;
    float padX = 0.028;
    float padTop = 0.038;

    vec2 eqUv = vec2(
      (vUv.x - padX) / max(0.001, 1.0 - padX * 2.0),
      (vUv.y - hudBottom) / max(0.001, 1.0 - hudBottom - padTop)
    );
    bool inActiveMatrix = (eqUv.x >= 0.0 && eqUv.x <= 1.0 && eqUv.y >= 0.0 && eqUv.y <= 1.0);

    // Deep anodized black LED PCB cabinet background
    vec3 col = vec3(0.012, 0.016, 0.024);

    // Crisp inner hairline bezel strictly bounded to active screen perimeter (ZERO corner overhang!)
    float inXSpan = step(padX - 0.004, vUv.x) * step(vUv.x, 1.0 - padX + 0.004);
    float inYSpan = step(hudBottom - 0.004, vUv.y) * step(vUv.y, 1.0 - padTop + 0.004);
    float frameX = ((1.0 - smoothstep(0.002, 0.008, abs(vUv.x - padX))) + (1.0 - smoothstep(0.002, 0.008, abs(vUv.x - (1.0 - padX))))) * inYSpan;
    float frameY = ((1.0 - smoothstep(0.002, 0.007, abs(vUv.y - hudBottom))) + (1.0 - smoothstep(0.002, 0.007, abs(vUv.y - (1.0 - padTop))))) * inXSpan;
    float frameLine = clamp(frameX + frameY, 0.0, 1.0) * 0.18;
    col += mix(vec3(0.24, 0.68, 0.90), uTintColor, uTintStrength * 0.6) * frameLine;

    if (inActiveMatrix) {
      // Discrete column & horizontal LED brick quantization
      float colIdx = floor(eqUv.x * uColumns);
      float colF = fract(eqUv.x * uColumns);
      float rowIdx = floor(eqUv.y * uRows);
      float rowF = fract(eqUv.y * uRows);

      float rawU = (colIdx + 0.5) / uColumns;
      float bandU = rawU;
      if (uMirrorMode > 1.5) {
        bandU = 1.0 - rawU;
      } else if (uMirrorMode > 0.5) {
        bandU = abs(rawU * 2.0 - 1.0);
      }

      // Sample live 64-band ballistic EQ texture (Row 0 = live bar/peak/transient)
      vec4 eqSample = texture2D(uEqDataTex, vec2(bandU, 0.25));
      // Also sample SonoraCinemaEngine's live uAudioSpectrumTex for subtle history glow
      float engineSpec = texture2D(uAudioSpectrumTex, vec2(bandU, uSpectrumHead)).r;
      float barLevel = clamp(max(eqSample.r, engineSpec * 0.52), 0.03, 0.99);
      float peakLevel = clamp(max(eqSample.g, barLevel), 0.04, 0.995);
      float transient = eqSample.b;

      float brickY = (rowIdx + 0.5) / uRows;
      float brickStep = 1.0 / uRows;

      // Razor-sharp physical micro-segmented LED brick mask with crisp dark pixel-pitch dividers
      float cellX = smoothstep(0.11, 0.19, colF) * smoothstep(0.11, 0.19, 1.0 - colF);
      float cellY = smoothstep(0.17, 0.27, rowF) * smoothstep(0.17, 0.27, 1.0 - rowF);
      float ledBrick = cellX * cellY;
      // Subtle rounded phosphor hot-core inside each individual LED brick
      float ledCore = 1.0 - length((vec2(colF, rowF) - 0.5) * vec2(1.45, 1.6));
      ledCore = smoothstep(-0.1, 0.78, ledCore);

      // Subtle horizontal reference dB gridlines (-6dB, -12dB, -24dB) on the dark PCB behind LEDs
      float dbGrid = (1.0 - smoothstep(0.002, 0.007, abs(fract(eqUv.y * 4.0) - 0.5))) * 0.04;
      col += vec3(0.28, 0.52, 0.72) * dbGrid;

      // Dim unlit physical LED housing matrix dots visible above the active bars
      col += vec3(0.018, 0.026, 0.038) * ledBrick;

      // Active rising/falling EQ column bricks
      float isBarOn = step(brickY, barLevel);
      // Floating ballistic peak-hold cap (1.2 bricks thick above bar)
      float peakDist = abs(brickY - peakLevel);
      float isPeakCap = 1.0 - smoothstep(brickStep * 0.45, brickStep * 1.15, peakDist);

      vec3 bandCol = eqBandColor(bandU, brickY);

      if (isBarOn > 0.5) {
        // Disciplined HDR luminance: razor-sharp brick separation even at 100% peak volume!
        float crestBoost = smoothstep(max(0.0, barLevel - 0.18), barLevel, brickY);
        float hdrGain = (0.86 + crestBoost * 0.44 + transient * 0.30) * uBrightness;
        col += bandCol * ledBrick * (0.70 + 0.38 * ledCore) * hdrGain;
      }

      if (isPeakCap > 0.01) {
        // Crisp HDR floating peak-hold cap (> 1.35 triggers tight selective bloom without clipping bricks)
        vec3 capCol = mix(bandCol * 1.32, vec3(1.55, 1.68, 1.88), 0.52);
        col += capCol * ledBrick * isPeakCap * (1.38 + transient * 0.45) * uBrightness;
      }

      // Subtle internal phosphor scatter spill across the glass face around active columns
      float glowFalloff = exp(-max(0.0, eqUv.y - barLevel) * 11.5);
      col += bandCol * glowFalloff * 0.08 * barLevel * uBrightness;
    }

    // Crisp architectural frequency scale labels along lower bezel (60Hz · 250Hz · 1kHz · 4kHz · 16kHz)
    if (uShowScaleHud > 0.5 && vUv.y < hudBottom) {
      vec2 scaleUv = vec2(vUv.x, vUv.y / hudBottom);
      vec4 hud = texture2D(uScaleTex, scaleUv);
      vec3 hudTint = mix(vec3(0.85, 0.96, 1.0), uTintColor * 1.3 + vec3(0.35), uTintStrength * 0.45);
      col = mix(col, hud.rgb * hudTint * 1.25, hud.a * 0.92);
    }

    // Protective weather-shield glass reflection & animated raindrop streaks trickling across screen
    float fresnel = pow(max(0.0001, 1.0 - clamp(abs(dot(N, V)), 0.0, 1.0)), 3.2);
    float rainGlint = glassRainStreaks(vUv, uTime);
    col += vec3(0.10, 0.16, 0.26) * fresnel * 0.55;
    col += (vec3(0.45, 0.72, 0.95) + col * 0.35) * rainGlint * 0.24;

    // Gentle distance rain-haze attenuation (billboards punch clearly through mist!)
    float fogAmt = 1.0 - exp(-pow(max(0.0001, dist * uFogDensity * 0.58), 1.35));
    col = mix(col, uFogColor * 1.15, clamp(fogAmt, 0.0, 0.78));

    col = max(col, vec3(0.0));
    if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
    gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(42.0)), 1.0);
  }
`;
const WET_ASPHALT_VERTEX = `
  uniform mat4 uTextureMatrix;
  varying vec4 vReflectCoord;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vReflectCoord = uTextureMatrix * wp;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const WET_ASPHALT_FRAGMENT = `
  precision highp float;

  uniform sampler2D tReflection;
  uniform sampler2D tNormalMap;
  uniform sampler2D tRoughnessMap;
  uniform float uTime;
  uniform float uAudioBass;
  uniform float uAudioHigh;
  uniform vec3 uWarmAccent;
  uniform vec3 uCoolAccent;
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  varying vec4 vReflectCoord;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  vec2 hash22(vec2 p) {
    float n = hash21(p);
    return vec2(n, hash21(p + n * 19.37));
  }

  // Multi-scale animated concentric expanding raindrop splash ripples in standing puddles
  vec2 computeSplashRipples(vec2 pos, float t, float distAtten) {
    if (distAtten < 0.02) return vec2(0.0);
    vec2 slope = vec2(0.0);
    for (int layer = 0; layer < 3; layer++) {
      float fl = float(layer);
      float freq = 0.95 + fl * 0.68;
      vec2 p = pos * freq + vec2(fl * 17.3, fl * 31.7);
      vec2 cell = floor(p);
      vec2 local = fract(p) - 0.5;

      vec2 rnd = hash22(cell + fl * 23.1);
      float life = fract(t * (0.85 + rnd.x * 0.45) + rnd.y);
      vec2 center = (rnd - 0.5) * 0.56;
      vec2 delta = local - center;
      float d = length(delta);

      float radius = life * 0.42;
      float ringDist = d - radius;
      float env = exp(-ringDist * ringDist * 220.0) * (1.0 - life) * smoothstep(0.0, 0.08, life);
      float wave = sin(ringDist * 64.0) * env;
      vec2 dir = delta / max(0.001, d);
      slope += dir * wave * (0.48 + fl * 0.14);
    }
    return slope * distAtten;
  }

  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    float dist = length(cameraPosition - vWorldPos);
    vec2 xz = vWorldPos.xz;

    // Multi-scale weathered tarmac grain & asphalt normal/roughness
    vec2 macroUv = xz * 0.042;
    vec2 microUv = xz * 0.24;
    vec3 nMicro = texture2D(tNormalMap, microUv).xyz * 2.0 - 1.0;
    vec3 nMacro = texture2D(tNormalMap, macroUv).xyz * 2.0 - 1.0;
    float rMicro = texture2D(tRoughnessMap, microUv).r;
    float rMacro = texture2D(tRoughnessMap, macroUv + vec2(0.19, 0.61)).r;

    // Organic rain-slicked puddle layout: deeper puddles in tire tracks (|x| ~ 3.5..9.5) & curb gutters (|x| ~ 12.2)
    float tireTrack = exp(-pow((abs(xz.x) - 4.4) / 2.8, 2.0)) + exp(-pow((abs(xz.x) - 10.6) / 2.2, 2.0)) * 0.85;
    float macroPuddle = sin(xz.x * 0.19 + 0.8) * cos(xz.y * 0.11 - 0.5) * 0.5 + 0.5;
    float puddleField = rMacro * 0.52 + macroPuddle * 0.34 + tireTrack * 0.38;
    float puddleMask = smoothstep(0.42, 0.72, puddleField);

    // Puddles: mirror-slick (roughness ~ 0.040), damp asphalt crown: satin aggregate (0.30..0.48)
    float rough = mix(clamp(0.28 + rMicro * 0.22, 0.24, 0.48), 0.040, puddleMask);

    // Animated concentric raindrop ripples distort reflections physically inside standing puddles
    float rippleAtten = 1.0 - smoothstep(22.0, 82.0, dist);
    vec2 rippleSlope = computeSplashRipples(xz, uTime, rippleAtten) * (0.20 + 0.85 * puddleMask);

    // Perturbed world surface normal (tarmac aggregate on crown, silky rippled mirror in puddles)
    float grainAmp = mix(0.26, 0.022, puddleMask);
    vec3 N = normalize(vec3(
      (nMicro.x * 0.72 + nMacro.x * 0.28) * grainAmp + rippleSlope.x * 0.18,
      1.0,
      (nMicro.y * 0.72 + nMacro.y * 0.28) * grainAmp + rippleSlope.y * 0.18
    ));

    // Projective mirrored-camera UV with physical normal distortion
    vec2 projUv = vReflectCoord.xy / max(0.0001, vReflectCoord.w);
    float distScale = 1.0 / (1.0 + dist * 0.015);
    vec2 perturb = N.xz * (0.20 + rough * 0.88) * distScale;
    vec2 reflUv = clamp(projUv + perturb, 0.002, 0.998);

    // Roughness-weighted anisotropic 7-tap reflection blur (crisp mirror in puddles, vertical wet stretch on damp tarmac!)
    vec3 refl = texture2D(tReflection, reflUv).rgb;
    float blurX = rough * 0.009;
    float blurY = rough * 0.022;
    if (blurY > 0.0012) {
      vec3 acc = refl * 0.28;
      acc += texture2D(tReflection, clamp(reflUv + vec2(blurX, 0.0), 0.002, 0.998)).rgb * 0.12;
      acc += texture2D(tReflection, clamp(reflUv - vec2(blurX, 0.0), 0.002, 0.998)).rgb * 0.12;
      acc += texture2D(tReflection, clamp(reflUv + vec2(0.0, blurY), 0.002, 0.998)).rgb * 0.14;
      acc += texture2D(tReflection, clamp(reflUv - vec2(0.0, blurY), 0.002, 0.998)).rgb * 0.14;
      acc += texture2D(tReflection, clamp(reflUv + vec2(0.0, blurY * 2.1), 0.002, 0.998)).rgb * 0.10;
      acc += texture2D(tReflection, clamp(reflUv - vec2(0.0, blurY * 2.1), 0.002, 0.998)).rgb * 0.10;
      refl = acc;
    }

    // Physical Schlick Fresnel (standing water F0 = 0.045, damp tarmac F0 = 0.03)
    float NdotV = clamp(dot(N, V), 0.02, 1.0);
    float f0 = mix(0.03, 0.055, puddleMask);
    float fresnel = f0 + (1.0 - f0) * pow(max(0.0001, 1.0 - NdotV), 4.2);
    float reflWeight = mix(0.46, 1.18, puddleMask) * (0.42 + 0.58 * fresnel);

    // Dark wet tarmac albedo + worn cracked lane markings + foreground crosswalk bars
    vec3 tarmac = vec3(0.015, 0.019, 0.028) * (0.72 + 0.45 * rMicro);
    float crackMask = 1.0 - smoothstep(0.04, 0.16, abs(nMacro.x + nMacro.y));
    tarmac *= (1.0 - crackMask * 0.25);

    // Double amber center median line + dashed white outer lane dividers (cracked/weathered by tarmac noise)
    float wear = smoothstep(0.24, 0.65, rMicro + 0.18);
    float centerDouble = (1.0 - smoothstep(0.05, 0.14, abs(abs(xz.x) - 0.34))) * step(abs(xz.x), 1.0);
    float outerDash = (1.0 - smoothstep(0.06, 0.16, abs(abs(xz.x) - 6.2))) * step(0.45, fract(xz.y * 0.12));
    float curbStripe = 1.0 - smoothstep(0.07, 0.22, abs(abs(xz.x) - 12.2));
    float crosswalk = step(abs(xz.x), 11.4) * (1.0 - smoothstep(0.18, 0.45, abs(fract(xz.x * 0.42) - 0.5)))
                    * (1.0 - smoothstep(0.6, 1.8, abs(xz.y + 8.5)));

    tarmac += vec3(0.16, 0.11, 0.035) * centerDouble * wear * (1.0 - puddleMask * 0.6);
    tarmac += vec3(0.12, 0.13, 0.15) * (outerDash + crosswalk * 0.7) * wear * (1.0 - puddleMask * 0.55);
    tarmac += vec3(0.06, 0.075, 0.095) * curbStripe;
    // Standing puddles physically darken underlying asphalt via internal absorption
    tarmac *= mix(1.0, 0.40, puddleMask);

    // Specular glints from hero EQ billboards + ripple catchlight strictly modulated by reflected light!
    vec3 L1 = normalize(vec3(-13.4, 11.4, -20.0) - vWorldPos);
    vec3 L2 = normalize(vec3(13.4, 11.8, -23.5) - vWorldPos);
    vec3 H1 = normalize(L1 + V);
    vec3 H2 = normalize(L2 + V);
    float specPow = mix(38.0, 220.0, puddleMask);
    float s1 = pow(max(0.0001, dot(N, H1)), specPow) * (0.45 + 0.55 * puddleMask);
    float s2 = pow(max(0.0001, dot(N, H2)), specPow) * (0.45 + 0.55 * puddleMask);
    vec3 specCol = uWarmAccent * s1 * (0.36 + uAudioBass * 0.28) + uCoolAccent * s2 * (0.36 + uAudioHigh * 0.28);

    float reflLum = clamp(dot(refl, vec3(0.30, 0.58, 0.12)), 0.0, 2.0);
    float ringSpark = length(rippleSlope) * (0.12 + 0.88 * reflLum) * puddleMask * (0.45 + 0.55 * fresnel);
    vec3 ringCol = mix(uWarmAccent, uCoolAccent, smoothstep(-10.0, 10.0, xz.x)) * ringSpark * 0.065;

    vec3 col = tarmac * (1.0 - fresnel * 0.52) + refl * reflWeight + specCol + ringCol;

    // Seamless atmospheric perspective blend into nocturnal canyon mist (ZERO hard horizon seam!)
    float fogFactor = 1.0 - exp(-pow(max(0.0001, dist * uFogDensity * 1.12), 1.32));
    float farHorizonBlend = smoothstep(140.0, 310.0, dist);
    vec3 farFogCol = uFogColor * 1.18 + vec3(0.008, 0.022, 0.042);
    col = mix(col, farFogCol, clamp(max(fogFactor, farHorizonBlend * 0.96), 0.0, 0.99));

    col = max(col, vec3(0.0));
    if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
    gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(48.0)), 1.0);
  }
`;
const VOLUMETRIC_RAIN_VERTEX = `
  attribute vec3 aOffset;
  attribute vec3 aSeed; // x = phase/rand, y = fallSpeed, z = layerId (0=far, 1=mid, 2=near bokeh)

  uniform float uTime;
  uniform float uWindShear;

  varying vec2 vUv;
  varying float vLayer;
  varying float vDepthFade;
  varying vec3 vWorldCenter;
  varying float vPhase;

  void main() {
    vUv = uv;
    vLayer = aSeed.z;
    vPhase = aSeed.x;

    float fallH = 52.0;
    float speed = mix(17.0, 29.0, aSeed.y);
    float y = mod(aOffset.y - uTime * speed + aSeed.x * fallH, fallH);
    float windDrift = (fallH - y) * uWindShear;
    vec3 center = vec3(aOffset.x + windDrift, y, aOffset.z);
    vWorldCenter = center;

    // Refined cinematic DOF streak width & length per depth stratum (ZERO thick white slashes!)
    float widthScale = vLayer > 1.5 ? 0.036 : (vLayer > 0.5 ? 0.020 : 0.028);
    float lenScale = vLayer > 1.5 ? 1.25 : (vLayer > 0.5 ? (1.05 + aSeed.y * 0.55) : 1.65);

    vec3 rainAxis = normalize(vec3(uWindShear, 1.0, 0.0));
    vec3 toCam = normalize(cameraPosition - center);
    vec3 side = normalize(cross(rainAxis, toCam));
    vec3 worldPos = center + side * (position.x * widthScale) + rainAxis * (position.y * lenScale);

    float dist = length(cameraPosition - center);
    if (vLayer > 1.5) {
      // Subtle foreground out-of-focus bokeh streaks (stay away from lens center)
      vDepthFade = smoothstep(3.8, 9.2, dist) * (1.0 - smoothstep(16.0, 25.0, dist));
    } else if (vLayer > 0.5) {
      // Midground crisp specular rain needles
      vDepthFade = smoothstep(6.5, 16.0, dist) * (1.0 - smoothstep(58.0, 92.0, dist));
    } else {
      // Far atmospheric drizzle veil
      vDepthFade = smoothstep(34.0, 58.0, dist) * (1.0 - smoothstep(130.0, 190.0, dist));
    }

    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;
const VOLUMETRIC_RAIN_FRAGMENT = `
  precision highp float;

  uniform float uAudioHigh;
  uniform float uAudioBass;
  uniform vec3 uWarmAccent;
  uniform vec3 uCoolAccent;

  varying vec2 vUv;
  varying float vLayer;
  varying float vDepthFade;
  varying vec3 vWorldCenter;
  varying float vPhase;

  void main() {
    // Tapered raindrop teardrop profile (crisp specular lower tip, soft feathered upper trail)
    float along = smoothstep(0.0, 0.22, vUv.y) * (1.0 - smoothstep(0.32, 1.0, vUv.y));
    float across = vLayer > 1.5
      ? exp(-pow((vUv.x - 0.5) * 3.4, 2.0))
      : (1.0 - smoothstep(0.05, 0.48, abs(vUv.x - 0.5)));

    // Proximity illumination from the flanking hero EQ billboards & skybridge displays!
    float dLeft = length(vWorldCenter - vec3(-13.4, 11.4, -20.0));
    float dRight = length(vWorldCenter - vec3(13.4, 11.8, -23.5));
    float dBridge = length(vWorldCenter - vec3(0.0, 14.5, -34.0));

    float spillL = exp(-dLeft * 0.058);
    float spillR = exp(-dRight * 0.058);
    float spillB = exp(-dBridge * 0.048);
    float totalSpill = spillL + spillR + spillB;

    vec3 baseTint = vec3(0.36, 0.54, 0.78);
    vec3 litTint = baseTint * 0.34
      + uWarmAccent * spillL * (0.85 + uAudioBass * 0.45)
      + uCoolAccent * spillR * (0.95 + uAudioHigh * 0.45)
      + mix(uWarmAccent, uCoolAccent, 0.5) * spillB * 0.65;

    float layerOpacity = vLayer > 1.5 ? 0.065 : (vLayer > 0.5 ? 0.165 : 0.085);
    float glint = 0.68 + 0.42 * step(0.84, fract(vPhase * 19.7 + vUv.y));
    float alpha = along * across * vDepthFade * layerOpacity * (0.72 + totalSpill * 0.85 + uAudioHigh * 0.22);
    if (alpha < 0.004) discard;

    gl_FragColor = vec4(litTint * glint * (0.95 + totalSpill * 0.55), alpha);
  }
`;
const STEAM_PLUME_VERTEX = `
  attribute vec4 aOrigin; // xyz = vent position, w = phase
  attribute vec2 aScale;  // x = base width, y = rise height

  uniform float uTime;

  varying vec2 vUv;
  varying float vLife;
  varying float vSide;
  varying float vPhase;

  void main() {
    vUv = uv;
    float life = fract(uTime * 0.09 + aOrigin.w);
    vLife = life;
    vSide = sign(aOrigin.x);
    vPhase = aOrigin.w;

    // Rising, gently wind-sheared vertical steam ribbon
    float yOff = life * aScale.y;
    float driftX = sin(uTime * 0.35 + aOrigin.w * 6.2831) * 0.85 * life + life * 1.15;
    vec3 center = vec3(aOrigin.x + driftX, aOrigin.y + yOff, aOrigin.z);

    float szW = aScale.x * (0.48 + life * 0.92);
    float szH = aScale.x * (1.25 + life * 1.45);
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 wp = center + right * (position.x * szW) + up * (position.y * szH);

    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  }
`;
const STEAM_PLUME_FRAGMENT = `
  precision highp float;

  uniform sampler2D tCloudSprite;
  uniform float uTime;
  uniform float uAudioBass;
  uniform vec3 uWarmAccent;
  uniform vec3 uCoolAccent;

  varying vec2 vUv;
  varying float vLife;
  varying float vSide;
  varying float vPhase;

  void main() {
    // Curl-distorted wispy vapor silhouette (elongated tendrils instead of round bokeh balls!)
    vec2 warpedUv = vec2(
      vUv.x + sin(vUv.y * 5.2 - uTime * 0.7 + vPhase * 12.0) * 0.14,
      vUv.y
    );
    vec4 s1 = texture2D(tCloudSprite, warpedUv);
    vec4 s2 = texture2D(tCloudSprite, fract(warpedUv * vec2(1.4, 2.2) - vec2(0.0, uTime * 0.18 + vPhase)));
    float edgeMask = (1.0 - smoothstep(0.18, 0.48, abs(vUv.x - 0.5)))
                   * smoothstep(0.04, 0.28, vUv.y) * (1.0 - smoothstep(0.55, 0.96, vUv.y));
    float wisp = s1.a * (0.45 + 0.55 * s2.r) * edgeMask;
    float lifeFade = smoothstep(0.0, 0.20, vLife) * (1.0 - smoothstep(0.45, 1.0, vLife));
    float alpha = wisp * lifeFade * 0.14;
    if (alpha < 0.004) discard;

    // Subtle cool nocturnal steam mist with gentle side-matched neon bounce (NO bright orange orbs!)
    vec3 baseMist = vec3(0.24, 0.36, 0.48);
    vec3 sideGlow = vSide < 0.0 ? mix(baseMist, uWarmAccent * 0.42, 0.32) : mix(baseMist, uCoolAccent * 0.48, 0.38);
    vec3 col = mix(sideGlow, baseMist * 0.85, smoothstep(0.15, 0.75, vLife));
    col *= (0.85 + uAudioBass * 0.20);

    gl_FragColor = vec4(col, alpha);
  }
`;
function buildNeonRainMegastructureScene(scene, library, { hdrFloatSupported = true, isSoftwareGl = false } = {}) {
const disposables = [];
const rng = createSeededRng(204917);
const _dummy = new THREE.Object3D();
const _tmpCol = new THREE.Color();
const _tintCol = new THREE.Color(0x28e2ff);
const _lookTarget = new THREE.Vector3();
const FOG_HEX = 0x0a1422;
scene.background = new THREE.Color(0x060c16);
scene.fog = new THREE.FogExp2(FOG_HEX, 0.0064);
scene.environment = library.envRT.texture;
scene.environmentIntensity = 0.68;
const sky = createAtmosphereSky({
radius: 460,
sunDir: [0.06, -0.14, -0.98],
sunIntensity: 0.16,
sunDiscSize: 0.0,
turbidity: 4.6,
mieG: 0.72,
horizonHaze: 0.92,
horizonColor: 0x0d1b2d,
zenithTint: 0x030710,
alpenglowColor: 0x18324c,
alpenglowStrength: 0.14,
starIntensity: 0.02,
nightFloor: 0.04,
});
scene.add(sky.mesh);
disposables.push(sky);
const eqAnalyzer = new NeonRainEqAnalyzer(NEON_RAIN_BAND_COUNT);
const eqDataTex = new THREE.DataTexture(
eqAnalyzer.texData,
NEON_RAIN_BAND_COUNT,
2,
THREE.RGBAFormat,
THREE.UnsignedByteType
);
eqDataTex.minFilter = THREE.LinearFilter;
eqDataTex.magFilter = THREE.LinearFilter;
eqDataTex.wrapS = THREE.ClampToEdgeWrapping;
eqDataTex.wrapT = THREE.ClampToEdgeWrapping;
eqDataTex.generateMipmaps = false;
eqDataTex.needsUpdate = true;
disposables.push(eqDataTex);
const scaleTex = createFrequencyScaleTexture();
disposables.push(scaleTex);
const fallbackSpecTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
fallbackSpecTex.needsUpdate = true;
disposables.push(fallbackSpecTex);
const reflection = createPlanarReflection({
yLevel: 0.0,
hdrFloatSupported,
clipBias: 0.015,
});
disposables.push(reflection);
const roadUniforms = {
tReflection: { value: reflection.texture },
uTextureMatrix: { value: reflection.textureMatrix },
tNormalMap: { value: library.basalt.normalMap },
tRoughnessMap: { value: library.basalt.roughnessMap },
uTime: { value: 0 },
uAudioBass: { value: 0 },
uAudioHigh: { value: 0 },
uWarmAccent: { value: new THREE.Color(0xff7230) },
uCoolAccent: { value: new THREE.Color(0x20e4ff) },
uFogColor: { value: new THREE.Color(FOG_HEX) },
uFogDensity: { value: 0.0068 },
};
const roadMat = new THREE.ShaderMaterial({
uniforms: roadUniforms,
vertexShader: WET_ASPHALT_VERTEX,
fragmentShader: WET_ASPHALT_FRAGMENT,
depthWrite: true,
depthTest: true,
fog: false,
});
const roadGeo = new THREE.PlaneGeometry(360, 440, 1, 1);
roadGeo.rotateX(-Math.PI / 2);
const roadMesh = new THREE.Mesh(roadGeo, roadMat);
roadMesh.position.set(0, 0, -175);
roadMesh.renderOrder = 1;
scene.add(roadMesh);
disposables.push(roadGeo, roadMat);
const facadeUniforms = {
tConcreteAlbedo: { value: library.brutalistConcrete.map },
tConcreteNormal: { value: library.brutalistConcrete.normalMap },
tConcreteRough: { value: library.brutalistConcrete.roughnessMap },
uTime: { value: 0 },
uAudioBass: { value: 0 },
uAudioHigh: { value: 0 },
uRimBoost: { value: 1.0 },
uWarmAccent: { value: new THREE.Color(0xff7a34) },
uCoolAccent: { value: new THREE.Color(0x22e4ff) },
uFogColor: { value: new THREE.Color(FOG_HEX) },
uFogDensity: { value: 0.0068 },
};
const facadeMat = new THREE.ShaderMaterial({
uniforms: facadeUniforms,
vertexShader: ARCOLOGY_FACADE_VERTEX,
fragmentShader: ARCOLOGY_FACADE_FRAGMENT,
fog: false,
});
disposables.push(facadeMat);
const steelMat = new THREE.MeshStandardMaterial({
color: 0x1a222e,
map: library.brushedMetal.map,
normalMap: library.brushedMetal.normalMap,
roughnessMap: library.brushedMetal.roughnessMap,
metalness: 0.82,
roughness: 0.36,
});
disposables.push(steelMat);
const concreteTrimMat = new THREE.MeshStandardMaterial({
color: 0x263142,
map: library.brutalistConcrete.map,
normalMap: library.brutalistConcrete.normalMap,
roughnessMap: library.brutalistConcrete.roughnessMap,
metalness: 0.12,
roughness: 0.58,
});
disposables.push(concreteTrimMat);
const hemiLight = new THREE.HemisphereLight(0x3a5a8c, 0x0b101a, 0.95);
scene.add(hemiLight);
const keyLight = new THREE.DirectionalLight(0x7cb8ff, 0.85);
keyLight.position.set(-24, 52, 22);
scene.add(keyLight);
const warmBounce = new THREE.PointLight(0xff6b2c, 16, 48, 1.6);
warmBounce.position.set(-12, 10, -20);
scene.add(warmBounce);
const coolBounce = new THREE.PointLight(0x1ee2ff, 18, 52, 1.6);
coolBounce.position.set(12, 11, -24);
scene.add(coolBounce);
const corePlacements = [];
const trimPlacements = [];
const steelPlacements = [];
const beaconPlacements = [];
const pushCore = (x, y, z, sx, sy, sz, tintHex = 0xdbe6f6) => {
corePlacements.push({ x, y, z, sx, sy, sz, tintHex });
};
const pushTrim = (x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0, tintHex = 0x8ea0b8) => {
trimPlacements.push({ x, y, z, sx, sy, sz, rx, ry, rz, tintHex });
};
const pushSteel = (x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0, tintHex = 0x98adc4) => {
steelPlacements.push({ x, y, z, sx, sy, sz, rx, ry, rz, tintHex });
};
const pushBeacon = (x, y, z, sx, sy, sz, colorHex) => {
beaconPlacements.push({ x, y, z, sx, sy, sz, colorHex });
};
const addBrutalistTower = (cx, cz, w, d, h, side, detailLevel = 2) => {
const tint = side < 0 ? 0xdde5f2 : 0xd0e2f5;
const plinthH = 5.4 + rng() * 2.2;
pushCore(cx, plinthH * 0.5, cz, w * 1.08, plinthH, d * 1.08, 0xbcc8da);
pushTrim(cx, plinthH + 0.45, cz, w * 1.14, 0.9, d * 1.14, 0, 0, 0, 0x7a8ca6);
const shaftH = h * 0.68;
const shaftY = plinthH + shaftH * 0.5;
pushCore(cx, shaftY, cz, w, shaftH, d, tint);
const mechY = plinthH + shaftH + 1.8;
pushSteel(cx, mechY, cz, w * 0.88, 3.6, d * 0.88, 0, 0, 0, 0x62748a);
pushTrim(cx, mechY + 2.0, cz, w * 1.05, 0.75, d * 1.05, 0, 0, 0, 0x7f93ad);
const crownH = h * 0.30 + rng() * 12;
const crownW = w * (0.64 + rng() * 0.12);
const crownD = d * (0.66 + rng() * 0.12);
const crownY = mechY + 2.3 + crownH * 0.5;
pushCore(cx + side * (w * 0.10), crownY, cz - 0.5, crownW, crownH, crownD, 0xcad8ee);
if (detailLevel >= 1) {
const innerFaceX = cx - side * (w * 0.5);
const numFins = detailLevel >= 2 ? 4 : 2;
for (let f = 0; f < numFins; f++) {
const fz = cz + ((f / Math.max(1, numFins - 1)) - 0.5) * (d * 0.82);
const finH = plinthH + shaftH + 2.5;
pushTrim(innerFaceX - side * 0.55, finH * 0.5, fz, 1.15, finH, 0.85, 0, 0, 0, 0x7d8fa8);
pushTrim(innerFaceX - side * 0.85, 1.3, fz, 1.1, 2.6, 1.0, 0, 0, 0, 0x6d7f96);
}
if (detailLevel >= 2) {
const frontFaceZ = cz + d * 0.5;
for (const fxOff of [-0.34, 0.34]) {
pushTrim(cx + fxOff * w, (plinthH + shaftH) * 0.5, frontFaceZ + 0.55, 0.95, plinthH + shaftH, 1.1, 0, 0, 0, 0x7688a2);
}
for (let b = 0; b < 3; b++) {
const by = plinthH + 6.5 + b * (shaftH * 0.28);
pushTrim(innerFaceX - side * 0.95, by, cz, 1.7, 0.5, d * 0.78, 0, 0, 0, 0x6c7d94);
pushSteel(innerFaceX - side * 1.7, by + 0.7, cz, 0.16, 0.22, d * 0.78);
}
pushSteel(innerFaceX - side * 0.45, mechY, cz, 0.32, 0.32, d * 0.78, 0.38, 0, 0);
pushSteel(innerFaceX - side * 0.45, mechY, cz, 0.32, 0.32, d * 0.78, -0.38, 0, 0);
pushSteel(innerFaceX - side * 0.38, (plinthH + shaftH) * 0.5, cz + d * 0.28, 0.44, shaftH * 0.85, 0.44);
pushBeacon(innerFaceX - side * 0.62, mechY, cz, 0.20, 0.24, d * 0.72, side < 0 ? 0xff5a2a : 0x1ee2ff);
}
}
const roofY = crownY + crownH * 0.5;
pushSteel(cx + side * 1.2, roofY + 1.6, cz, crownW * 0.42, 3.2, crownD * 0.42);
if (rng() > 0.22) {
const spireH = 12 + rng() * 18;
const sx = cx + side * (w * 0.12);
pushSteel(sx, roofY + spireH * 0.5, cz - 0.4, 0.46, spireH, 0.46);
pushSteel(sx, roofY + spireH * 0.55, cz - 0.4, 2.2, 0.26, 0.26);
pushBeacon(sx, roofY + spireH + 0.4, cz - 0.4, 0.65, 0.65, 0.65, 0xff2824);
}
};
pushTrim(-18.5, 0.16, -155, 12.0, 0.32, 390, 0, 0, 0, 0x5c6b7e);
pushTrim(18.5, 0.16, -155, 12.0, 0.32, 390, 0, 0, 0, 0x5c6b7e);
for (let z = 6; z >= -140; z -= 16) {
for (const side of [-1, 1]) {
const cx = side * 12.7;
pushSteel(cx, 0.34, z, 0.85, 0.10, 2.0);
pushBeacon(cx, 0.37, z, 0.45, 0.06, 1.5, side < 0 ? 0xff4622 : 0x18d4ff);
if (z < -26 || z > -2) {
pushSteel(side * 13.6, 2.4, z, 0.22, 4.8, 0.22);
pushSteel(side * 12.6, 4.75, z, 2.1, 0.18, 0.24);
pushBeacon(side * 11.8, 4.62, z, 0.85, 0.12, 0.30, side < 0 ? 0xffaa54 : 0x70e8ff);
}
}
}
for (let row = 0; row < 14; row++) {
const z = 6 - row * 16.5;
for (const side of [-1, 1]) {
const w = 12.0 + rng() * 6.5;
const d = 11.5 + rng() * 4.5;
const h = 36 + rng() * 34 + row * 2.6;
const setBack = row === 0 ? 22.8 : 16.8;
const cx = side * (setBack + w * 0.5 + rng() * 2.0);
addBrutalistTower(cx, z, w, d, h, side, row < 6 ? 2 : 1);
for (let wing = 1; wing <= 3; wing++) {
const ww = 13 + rng() * 10;
const wd = 12 + rng() * 8;
const wh = 28 + rng() * 48 + wing * 6;
const wx = side * (36 + wing * 24 + rng() * 10);
const wz = z - wing * 5 + (rng() - 0.5) * 12;
addBrutalistTower(wx, wz, ww, wd, wh, side, wing === 1 && row < 4 ? 1 : 0);
}
}
}
const skylineSpecs = [
{ x: -20, z: -175, w: 18, d: 18, h: 78, side: -1 },
{ x: 20, z: -182, w: 18, d: 18, h: 84, side: 1 },
{ x: -16, z: -215, w: 18, d: 20, h: 98, side: -1 },
{ x: 16, z: -222, w: 18, d: 20, h: 102, side: 1 },
{ x: -26, z: -248, w: 26, d: 24, h: 118, side: -1 },
{ x: 28, z: -254, w: 26, d: 24, h: 122, side: 1 },
{ x: -9, z: -272, w: 15, d: 18, h: 112, side: -1 },
{ x: 11, z: -286, w: 16, d: 18, h: 124, side: 1 },
{ x: -38, z: -308, w: 34, d: 28, h: 144, side: -1 },
{ x: 40, z: -314, w: 34, d: 28, h: 148, side: 1 },
{ x: -1, z: -318, w: 22, d: 24, h: 142, side: 1 },
];
for (const s of skylineSpecs) {
addBrutalistTower(s.x, s.z, s.w, s.d, s.h, s.side, 0);
pushBeacon(s.x - s.side * (s.w * 0.22), s.h * 0.42, s.z + s.d * 0.52, 0.35, s.h * 0.52, 0.25, s.side < 0 ? 0x1ee2ff : 0xff7038);
pushBeacon(s.x, s.h * 0.72, s.z + s.d * 0.52, s.w * 0.58, 0.32, 0.25, 0x20e4ff);
}
const skybridges = [
{ z: -34.0, y: 14.5, span: 35.0, h: 4.8, d: 4.6 },
{ z: -66.0, y: 20.5, span: 37.0, h: 5.2, d: 5.0 },
{ z: -108.0, y: 27.0, span: 40.0, h: 4.4, d: 4.6 },
{ z: -146.0, y: 11.5, span: 44.0, h: 2.2, d: 4.2 },
{ z: -192.0, y: 18.0, span: 48.0, h: 2.4, d: 4.4 },
];
for (const sb of skybridges) {
pushSteel(0, sb.y + sb.h * 0.48, sb.z, sb.span, 0.72, sb.d);
pushSteel(0, sb.y - sb.h * 0.48, sb.z, sb.span, 0.78, sb.d);
pushCore(0, sb.y, sb.z, sb.span * 0.94, sb.h * 0.76, sb.d * 0.74, 0xa8bad2);
for (let sx = -15; sx <= 15; sx += 5) {
pushSteel(sx, sb.y, sb.z + sb.d * 0.48, 0.38, sb.h, 0.38);
pushSteel(sx, sb.y, sb.z - sb.d * 0.48, 0.38, sb.h, 0.38);
if (sx < 15) {
pushSteel(sx + 2.5, sb.y, sb.z - sb.d * 0.48, 0.26, sb.h * 1.25, 0.26, 0, 0, 0.65);
pushSteel(sx + 2.5, sb.y, sb.z - sb.d * 0.48, 0.26, sb.h * 1.25, 0.26, 0, 0, -0.65);
}
}
pushBeacon(0, sb.y - sb.h * 0.54, sb.z, sb.span * 0.80, 0.16, 0.24, sb.z < -120 ? 0xff7038 : 0x20e4ff);
}
const billboardSpecs = [
{
name: 'hero-left',
pos: [-13.3, 11.4, -20.0],
rotY: 0.56,
w: 7.4,
h: 12.6,
cols: 32,
rows: 48,
showHud: 1,
mirrorMode: 0,
brightness: 1.12,
wallAnchorX: -16.8,
seed: 1.1,
},
{
name: 'hero-right',
pos: [13.3, 11.8, -23.5],
rotY: -0.56,
w: 7.4,
h: 12.8,
cols: 32,
rows: 48,
showHud: 1,
mirrorMode: 2,
brightness: 1.12,
wallAnchorX: 16.8,
seed: 2.3,
},
{
name: 'bridge-near',
pos: [0.0, 14.5, -31.55],
rotY: 0.0,
w: 22.8,
h: 4.5,
cols: 48,
rows: 32,
showHud: 1,
mirrorMode: 0,
brightness: 1.14,
wallAnchorX: 0.0,
isBridge: true,
seed: 3.7,
},
{
name: 'bridge-mid',
pos: [0.0, 20.5, -63.35],
rotY: 0.0,
w: 25.0,
h: 4.8,
cols: 48,
rows: 32,
showHud: 1,
mirrorMode: 1,
brightness: 1.10,
wallAnchorX: 0.0,
isBridge: true,
seed: 4.9,
},
{
name: 'wing-left',
pos: [-21.2, 11.8, -11.5],
rotY: 0.44,
w: 5.8,
h: 13.2,
cols: 28,
rows: 46,
showHud: 1,
mirrorMode: 0,
brightness: 1.06,
wallAnchorX: -24.5,
seed: 5.5,
},
{
name: 'wing-right',
pos: [21.2, 12.0, -12.0],
rotY: -0.44,
w: 5.8,
h: 13.2,
cols: 28,
rows: 46,
showHud: 1,
mirrorMode: 2,
brightness: 1.06,
wallAnchorX: 24.5,
seed: 6.7,
},
{ name: 'vu-l1', pos: [-14.2, 11.5, -45.5], rotY: 0.46, w: 4.4, h: 13.5, cols: 24, rows: 42, showHud: 0, mirrorMode: 0, brightness: 1.02, wallAnchorX: -16.8, seed: 7.2 },
{ name: 'vu-r1', pos: [14.2, 12.4, -50.0], rotY: -0.46, w: 4.6, h: 14.0, cols: 24, rows: 42, showHud: 0, mirrorMode: 2, brightness: 1.02, wallAnchorX: 16.8, seed: 8.4 },
{ name: 'vu-l2', pos: [-14.6, 15.5, -79.0], rotY: 0.36, w: 5.4, h: 16.0, cols: 24, rows: 40, showHud: 0, mirrorMode: 0, brightness: 0.98, wallAnchorX: -17.2, seed: 9.1 },
{ name: 'vu-r2', pos: [14.6, 16.0, -86.0], rotY: -0.36, w: 5.4, h: 16.0, cols: 24, rows: 40, showHud: 0, mirrorMode: 2, brightness: 0.98, wallAnchorX: 17.2, seed: 10.3 },
];
const sharedQuadGeo = new THREE.PlaneGeometry(1, 1);
disposables.push(sharedQuadGeo);
const billboardMaterials = [];
const heroBillboardMeshes = [];
for (const sp of billboardSpecs) {
const sinR = Math.sin(sp.rotY);
const cosR = Math.cos(sp.rotY);
const backOffset = -0.34;
pushSteel(
sp.pos[0] + sinR * backOffset,
sp.pos[1],
sp.pos[2] + cosR * backOffset,
sp.w + 0.56,
sp.h + 0.56,
0.56,
0,
sp.rotY,
0,
0x687990
);
for (const dy of [-1, 1]) {
pushSteel(
sp.pos[0] + sinR * 0.08,
sp.pos[1] + dy * (sp.h * 0.5 + 0.18),
sp.pos[2] + cosR * 0.08,
sp.w + 0.72,
0.34,
0.48,
0,
sp.rotY,
0,
0x8aa0ba
);
}
for (const dx of [-1, 1]) {
const lx = dx * (sp.w * 0.5 + 0.18);
pushSteel(
sp.pos[0] + cosR * lx + sinR * 0.08,
sp.pos[1],
sp.pos[2] - sinR * lx + cosR * 0.08,
0.34,
sp.h + 0.56,
0.48,
0,
sp.rotY,
0,
0x8aa0ba
);
for (const dy of [-1, 1]) {
const cx = dx * (sp.w * 0.5 + 0.24);
const cy = dy * (sp.h * 0.5 + 0.24);
pushSteel(
sp.pos[0] + cosR * cx + sinR * 0.14,
sp.pos[1] + cy,
sp.pos[2] - sinR * cx + cosR * 0.14,
0.62,
0.62,
0.62,
0,
sp.rotY,
0,
0x9cb2cc
);
}
}
if (!sp.isBridge) {
const anchorX = sp.wallAnchorX;
const signS = Math.sign(anchorX);
const backJoinX = sp.pos[0] + signS * (sp.w * 0.16);
const backJoinZ = sp.pos[2] - Math.abs(sinR) * (sp.w * 0.25) - 0.85;
const midX = (backJoinX + anchorX) * 0.5;
const strutLen = Math.max(1.8, Math.abs(anchorX - backJoinX) + 0.45);
for (const dy of [-0.36, 0.0, 0.36]) {
const sy = sp.pos[1] + dy * sp.h;
pushSteel(midX, sy, backJoinZ, strutLen, 0.34, 0.38);
pushSteel(midX, sy - 0.95, backJoinZ, strutLen * 0.90, 0.22, 0.24, 0, 0, signS * 0.42);
}
}
const mat = new THREE.ShaderMaterial({
uniforms: {
uEqDataTex: { value: eqDataTex },
uAudioSpectrumTex: { value: fallbackSpecTex },
uScaleTex: { value: scaleTex },
uSpectrumHead: { value: 0 },
uTime: { value: 0 },
uColumns: { value: sp.cols },
uRows: { value: sp.rows },
uShowScaleHud: { value: sp.showHud },
uMirrorMode: { value: sp.mirrorMode },
uBrightness: { value: sp.brightness },
uTintColor: { value: new THREE.Color(0x28e2ff) },
uTintStrength: { value: 0 },
uFogColor: { value: new THREE.Color(FOG_HEX) },
uFogDensity: { value: 0.0068 },
uSeed: { value: sp.seed },
},
vertexShader: EQ_BILLBOARD_VERTEX,
fragmentShader: EQ_BILLBOARD_FRAGMENT,
side: THREE.FrontSide,
fog: false,
});
const mesh = new THREE.Mesh(sharedQuadGeo, mat);
mesh.name = `eq-billboard-${sp.name}`;
mesh.position.set(sp.pos[0], sp.pos[1], sp.pos[2]);
mesh.rotation.y = sp.rotY;
mesh.scale.set(sp.w, sp.h, 1);
scene.add(mesh);
billboardMaterials.push(mat);
disposables.push(mat);
if (sp.name === 'hero-left' || sp.name === 'hero-right' || sp.name === 'bridge-near') {
heroBillboardMeshes.push(mesh);
}
}
const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
disposables.push(unitBoxGeo);
const buildInstancedBatch = (items, material) => {
const mesh = new THREE.InstancedMesh(unitBoxGeo, material, items.length);
for (let i = 0; i < items.length; i++) {
const it = items[i];
_dummy.position.set(it.x, it.y, it.z);
_dummy.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0);
_dummy.scale.set(it.sx, it.sy, it.sz);
_dummy.updateMatrix();
mesh.setMatrixAt(i, _dummy.matrix);
_tmpCol.setHex(it.tintHex ?? it.colorHex ?? 0xffffff);
mesh.setColorAt(i, _tmpCol);
}
mesh.instanceMatrix.needsUpdate = true;
if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
mesh.computeBoundingSphere();
scene.add(mesh);
return mesh;
};
buildInstancedBatch(corePlacements, facadeMat);
buildInstancedBatch(trimPlacements, concreteTrimMat);
buildInstancedBatch(steelPlacements, steelMat);
const beaconMat = new THREE.MeshBasicMaterial({
color: 0xffffff,
toneMapped: false,
});
disposables.push(beaconMat);
const beaconMesh = buildInstancedBatch(beaconPlacements, beaconMat);
for (let i = 0; i < beaconPlacements.length; i++) {
_tmpCol.setHex(beaconPlacements[i].colorHex).multiplyScalar(1.85);
beaconMesh.setColorAt(i, _tmpCol);
}
if (beaconMesh.instanceColor) beaconMesh.instanceColor.needsUpdate = true;
const coneGeo = new THREE.ConeGeometry(9.5, 115, 24, 1, true);
coneGeo.translate(0, 57.5, 0);
const coneMat = new THREE.ShaderMaterial({
uniforms: {
uColor: { value: new THREE.Color(0x90d6ff) },
uIntensity: { value: 0.24 },
},
vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
fragmentShader: `
      precision highp float;
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        float ndv = clamp(abs(dot(normalize(vNormalView), normalize(vViewPos))), 0.0, 1.0);
        float edge = pow(max(0.0001, ndv), 1.9);
        float heightFade = smoothstep(0.0, 0.12, vUv.y) * pow(max(0.0001, 1.0 - vUv.y), 1.55);
        float a = edge * heightFade * uIntensity;
        gl_FragColor = vec4(uColor * (1.15 + edge * 0.75), a);
      }
    `,
transparent: true,
depthWrite: false,
side: THREE.DoubleSide,
blending: THREE.AdditiveBlending,
fog: false,
});
disposables.push(coneGeo, coneMat);
const searchlights = [];
const slSpecs = [
[-20, 22, -74, 0.0, 0.25],
[22, 24, -88, 1.7, -0.24],
[-44, 24, -126, 3.1, 0.22],
[46, 26, -138, 4.5, -0.24],
[-16, 38, -210, 1.1, 0.19],
[18, 40, -218, 3.9, -0.19],
];
for (const [x, y, z, phase, amp] of slSpecs) {
const m = new THREE.Mesh(coneGeo, coneMat);
m.position.set(x, y, z);
m.renderOrder = 5;
scene.add(m);
searchlights.push({ mesh: m, phase, amp });
}
const streetFog = createVolumetricStrataLayer({
type: 'street-fog',
noise3D: library.noise3D,
blueNoise: library.blueNoise,
center: [0, 14, -95],
size: [190, 38, 220],
density: 0.48,
steps: isSoftwareGl ? 10 : 16,
primaryColor: 0x16324d,
secondaryColor: 0x0d2138,
accentColor: 0x266c8e,
opacity: 0.28,
});
scene.add(streetFog.mesh);
disposables.push(streetFog);
const STEAM_COUNT = 28;
const steamBase = new THREE.PlaneGeometry(1, 1);
const steamGeo = new THREE.InstancedBufferGeometry();
steamGeo.index = steamBase.index;
steamGeo.attributes.position = steamBase.attributes.position;
steamGeo.attributes.uv = steamBase.attributes.uv;
steamGeo.instanceCount = STEAM_COUNT;
steamBase.dispose();
const steamOrigins = new Float32Array(STEAM_COUNT * 4);
const steamScales = new Float32Array(STEAM_COUNT * 2);
for (let i = 0; i < STEAM_COUNT; i++) {
const side = i % 2 === 0 ? -1 : 1;
const z = 4.0 - Math.floor(i / 2) * 7.8 + (rng() - 0.5) * 2.5;
steamOrigins[i * 4] = side * (12.2 + rng() * 1.4);
steamOrigins[i * 4 + 1] = 0.65;
steamOrigins[i * 4 + 2] = z;
steamOrigins[i * 4 + 3] = rng();
steamScales[i * 2] = 3.2 + rng() * 2.2;
steamScales[i * 2 + 1] = 5.5 + rng() * 3.8;
}
steamGeo.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(steamOrigins, 4));
steamGeo.setAttribute('aScale', new THREE.InstancedBufferAttribute(steamScales, 2));
const steamUniforms = {
tCloudSprite: { value: library.cloudSpriteA },
uTime: { value: 0 },
uAudioBass: { value: 0 },
uWarmAccent: { value: new THREE.Color(0xff5a2c) },
uCoolAccent: { value: new THREE.Color(0x20e4ff) },
};
const steamMat = new THREE.ShaderMaterial({
uniforms: steamUniforms,
vertexShader: STEAM_PLUME_VERTEX,
fragmentShader: STEAM_PLUME_FRAGMENT,
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
fog: false,
});
const steamMesh = new THREE.Mesh(steamGeo, steamMat);
steamMesh.frustumCulled = false;
steamMesh.renderOrder = 6;
scene.add(steamMesh);
disposables.push(steamGeo, steamMat);
const TRAFFIC_COUNT = 84;
const trailBase = new THREE.PlaneGeometry(3.2, 0.24);
const trafficGeo = new THREE.InstancedBufferGeometry();
trafficGeo.index = trailBase.index;
trafficGeo.attributes.position = trailBase.attributes.position;
trafficGeo.attributes.uv = trailBase.attributes.uv;
trafficGeo.instanceCount = TRAFFIC_COUNT;
trailBase.dispose();
const trafficMeta = new Float32Array(TRAFFIC_COUNT * 4);
for (let i = 0; i < TRAFFIC_COUNT; i++) {
const lane = i % 6;
trafficMeta[i * 4] = rng();
trafficMeta[i * 4 + 1] = 11.5 + lane * 6.8 + rng() * 2.4;
trafficMeta[i * 4 + 2] = -36.0 - lane * 34.0 - rng() * 22.0;
trafficMeta[i * 4 + 3] = lane % 2 === 0 ? 1.0 : -1.0;
}
trafficGeo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(trafficMeta, 4));
const trafficMat = new THREE.ShaderMaterial({
uniforms: { uTime: { value: 0 }, uAudio: { value: 0 } },
vertexShader: `
      attribute vec4 aMeta;
      uniform float uTime;
      varying vec2 vUv;
      varying float vDir;
      void main() {
        vUv = uv;
        vDir = aMeta.w;
        float span = 260.0;
        float x = mod(aMeta.x * span + uTime * 10.5 * aMeta.w, span) - span * 0.5;
        vec3 wp = vec3(x + position.x * (1.0 + abs(aMeta.z) * 0.012), aMeta.y + position.y, aMeta.z);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uAudio;
      varying vec2 vUv;
      varying float vDir;
      void main() {
        float head = clamp(vDir > 0.0 ? vUv.x : (1.0 - vUv.x), 0.0, 1.0);
        float streak = pow(max(0.0001, head), 2.4) * max(0.0, 1.0 - abs(vUv.y - 0.5) * 2.0);
        vec3 col = vDir > 0.0 ? vec3(2.3, 0.30, 0.22) : vec3(1.9, 1.65, 1.20);
        gl_FragColor = vec4(col * (1.0 + uAudio * 0.32), streak * 0.90);
      }
    `,
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
fog: false,
});
const trafficMesh = new THREE.Mesh(trafficGeo, trafficMat);
trafficMesh.frustumCulled = false;
trafficMesh.renderOrder = 7;
scene.add(trafficMesh);
disposables.push(trafficGeo, trafficMat);
const RAIN_FAR = 7000;
const RAIN_MID = 8500;
const RAIN_NEAR = 420;
const RAIN_TOTAL = RAIN_FAR + RAIN_MID + RAIN_NEAR;
const rainBase = new THREE.PlaneGeometry(1.0, 1.0);
const rainGeo = new THREE.InstancedBufferGeometry();
rainGeo.index = rainBase.index;
rainGeo.attributes.position = rainBase.attributes.position;
rainGeo.attributes.uv = rainBase.attributes.uv;
rainGeo.instanceCount = RAIN_TOTAL;
rainBase.dispose();
const rainOffsets = new Float32Array(RAIN_TOTAL * 3);
const rainSeeds = new Float32Array(RAIN_TOTAL * 3);
let rIdx = 0;
for (let i = 0; i < RAIN_FAR; i++, rIdx++) {
rainOffsets[rIdx * 3] = (rng() - 0.5) * 160.0;
rainOffsets[rIdx * 3 + 1] = rng() * 52.0;
rainOffsets[rIdx * 3 + 2] = -40.0 - rng() * 130.0;
rainSeeds[rIdx * 3] = rng();
rainSeeds[rIdx * 3 + 1] = 0.35 + rng() * 0.35;
rainSeeds[rIdx * 3 + 2] = 0.0;
}
for (let i = 0; i < RAIN_MID; i++, rIdx++) {
rainOffsets[rIdx * 3] = (rng() - 0.5) * 95.0;
rainOffsets[rIdx * 3 + 1] = rng() * 52.0;
rainOffsets[rIdx * 3 + 2] = 10.0 - rng() * 78.0;
rainSeeds[rIdx * 3] = rng();
rainSeeds[rIdx * 3 + 1] = 0.55 + rng() * 0.45;
rainSeeds[rIdx * 3 + 2] = 1.0;
}
for (let i = 0; i < RAIN_NEAR; i++, rIdx++) {
rainOffsets[rIdx * 3] = (rng() - 0.5) * 34.0;
rainOffsets[rIdx * 3 + 1] = rng() * 32.0;
rainOffsets[rIdx * 3 + 2] = 17.0 - rng() * 20.0;
rainSeeds[rIdx * 3] = rng();
rainSeeds[rIdx * 3 + 1] = 0.72 + rng() * 0.28;
rainSeeds[rIdx * 3 + 2] = 2.0;
}
rainGeo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(rainOffsets, 3));
rainGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(rainSeeds, 3));
const rainUniforms = {
uTime: { value: 0 },
uWindShear: { value: 0.105 },
uAudioHigh: { value: 0 },
uAudioBass: { value: 0 },
uWarmAccent: { value: new THREE.Color(0xff7230) },
uCoolAccent: { value: new THREE.Color(0x20e4ff) },
};
const rainMat = new THREE.ShaderMaterial({
uniforms: rainUniforms,
vertexShader: VOLUMETRIC_RAIN_VERTEX,
fragmentShader: VOLUMETRIC_RAIN_FRAGMENT,
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
fog: false,
});
const rainMesh = new THREE.Mesh(rainGeo, rainMat);
rainMesh.frustumCulled = false;
rainMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
rainMesh.renderOrder = 9;
scene.add(rainMesh);
disposables.push(rainGeo, rainMat);
return {
scaleTier: SCALE_TIERS.TIER_1_COSMIC,
vFovDeg: 45,
initialTime: 4.2,
exposure: 1.08,
chromatic: 0.0014,
vignette: 0.28,
grain: 0.014,
anamorphic: 0.24,
bloom: { threshold: 1.24, strength: 0.36, radius: 0.38 },
cameraConfig: { baseDist: 28.0, heroHalfWidth: 19.5, margin: 1.12, minFactor: 0.90, maxFactor: 1.32 },
heroBillboards: heroBillboardMeshes,
eqAnalyzer,
update({
ballistics: b,
camera,
adaptiveDist,
yaw,
pitch,
dt,
stageRig,
audioData,
audioTextures,
colorTintHex,
colorTintStrength,
}) {
const rigGlow = stageRig === 2 ? 1.28 : stageRig === 1 ? 1.12 : stageRig === 3 ? 0.56 : 1.0;
eqAnalyzer.update(audioData, b, dt);
eqDataTex.needsUpdate = true;
const bassPulse = (b.bass * 0.52 + eqAnalyzer.bassEnergy * 0.48) * rigGlow;
const highShimmer = (b.high * 0.45 + eqAnalyzer.highEnergy * 0.55) * rigGlow;
const tintStr = (colorTintHex && colorTintStrength > 0.001) ? Math.min(1.0, colorTintStrength) : 0.0;
if (tintStr > 0.001) {
_tintCol.set(colorTintHex);
}
const warmBaseHex = stageRig === 2 ? 0xff3c98 : 0xff7630;
const coolBaseHex = stageRig === 2 ? 0x1cf2ff : 0x20e4ff;
facadeUniforms.uWarmAccent.value.setHex(warmBaseHex);
facadeUniforms.uCoolAccent.value.setHex(coolBaseHex);
if (tintStr > 0.001) {
facadeUniforms.uWarmAccent.value.lerp(_tintCol, tintStr * 0.55);
_tmpCol.setRGB(_tintCol.b * 0.6 + 0.2, _tintCol.g * 0.7 + 0.25, _tintCol.r * 0.6 + 0.35);
facadeUniforms.uCoolAccent.value.lerp(_tmpCol, tintStr * 0.45);
}
roadUniforms.uWarmAccent.value.copy(facadeUniforms.uWarmAccent.value);
roadUniforms.uCoolAccent.value.copy(facadeUniforms.uCoolAccent.value);
rainUniforms.uWarmAccent.value.copy(facadeUniforms.uWarmAccent.value);
rainUniforms.uCoolAccent.value.copy(facadeUniforms.uCoolAccent.value);
steamUniforms.uWarmAccent.value.copy(facadeUniforms.uWarmAccent.value);
steamUniforms.uCoolAccent.value.copy(facadeUniforms.uCoolAccent.value);
warmBounce.color.copy(facadeUniforms.uWarmAccent.value);
coolBounce.color.copy(facadeUniforms.uCoolAccent.value);
warmBounce.intensity = (14 + bassPulse * 10) * rigGlow;
coolBounce.intensity = (16 + highShimmer * 10) * rigGlow;
sky.uniforms.uTime.value = b.time;
sky.uniforms.uAudioGlow.value = bassPulse;
facadeUniforms.uTime.value = b.time;
facadeUniforms.uAudioBass.value = bassPulse;
facadeUniforms.uAudioHigh.value = highShimmer;
facadeUniforms.uRimBoost.value = rigGlow;
roadUniforms.uTime.value = b.time;
roadUniforms.uAudioBass.value = bassPulse;
roadUniforms.uAudioHigh.value = highShimmer;
steamUniforms.uTime.value = b.time;
steamUniforms.uAudioBass.value = bassPulse;
rainUniforms.uTime.value = b.time;
rainUniforms.uAudioBass.value = bassPulse;
rainUniforms.uAudioHigh.value = highShimmer;
trafficMat.uniforms.uTime.value = b.time;
trafficMat.uniforms.uAudio.value = bassPulse;
streetFog.uniforms.uTime.value = b.time;
streetFog.uniforms.uAudioEnergy.value = bassPulse;
streetFog.uniforms.uOpacity.value = stageRig === 3 ? 0.18 : 0.28;
coneMat.uniforms.uIntensity.value = (0.20 + bassPulse * 0.14) * (stageRig === 3 ? 0.45 : 1.0);
for (let i = 0; i < searchlights.length; i++) {
const sl = searchlights[i];
sl.mesh.rotation.z = Math.sin(b.slowTime * 0.25 + sl.phase) * sl.amp;
sl.mesh.rotation.x = Math.cos(b.slowTime * 0.19 + sl.phase * 1.3) * 0.12;
}
const specTex = audioTextures?.spectrum || fallbackSpecTex;
const specHead = audioTextures?.spectrumHead ?? 0;
for (let i = 0; i < billboardMaterials.length; i++) {
const u = billboardMaterials[i].uniforms;
u.uAudioSpectrumTex.value = specTex;
u.uSpectrumHead.value = specHead;
u.uTime.value = b.time;
u.uTintColor.value.copy(_tintCol);
u.uTintStrength.value = tintStr;
}
const camX = Math.sin(b.slowTime * 0.10) * 1.65 + yaw * 6.8 + b.tremorX * 1.8;
const camY = 4.5 + Math.cos(b.slowTime * 0.08) * 0.35 + pitch * 3.2 + b.tremorY * 1.6;
const camZ = 15.2 + (adaptiveDist - 28.0) * 0.52;
camera.position.set(camX, Math.max(1.8, camY), camZ);
_lookTarget.set(yaw * 2.6, 11.4 + pitch * 5.2, -88.0);
camera.lookAt(_lookTarget);
return {
anamorphic: 0.24 + eqAnalyzer.bassEnergy * 0.14,
shockCenterX: 0.5,
shockCenterY: 0.5,
shockRadius: 0.0,
shockStrength: 0.0,
heatShimmer: 0.0,
godRayStrength: 0.0,
};
},
preRender(renderer, camera, opts) {
camera.layers.enable(REFLECTION_EXCLUDE_LAYER);
reflection.render(renderer, scene, camera, roadMesh, opts);
},
dispose() {
disposables.forEach((d) => d.dispose?.());
},
};
}

return { NEON_RAIN_BAND_COUNT, NeonRainEqAnalyzer, buildNeonRainMegastructureScene };
})();
if(!__mods["cinema-dolomites-raymarch.js"])__mods["cinema-dolomites-raymarch.js"]=(function(){
const THREE = __mods["../../node_modules/three/build/three.module.js"];
const { SCALE_TIERS } = __mods["audio-ballistics.js"];
const DOLOMITES_MAX_STEP_FACTOR = 0.42;
function getDolomitesRaymarchBudget(qualityTier = 0, isSoftwareGl = false) {
if (isSoftwareGl) {
return {
qualityTier: Math.max(0, Math.min(3, Math.round(Number(qualityTier) || 0))),
terrainSteps: 120,
binaryRefineSteps: 6,
cloudSteps: 26,
crepuscularSteps: 16,
shadowSteps: 16,
stepFactor: 0.38,
};
}
const tier = Math.max(0, Math.min(3, Math.round(Number(qualityTier) || 0)));
const table = [
{ qualityTier: 0, terrainSteps: 156, binaryRefineSteps: 6, cloudSteps: 36, crepuscularSteps: 20, shadowSteps: 24, stepFactor: 0.36 },
{ qualityTier: 1, terrainSteps: 140, binaryRefineSteps: 6, cloudSteps: 32, crepuscularSteps: 18, shadowSteps: 20, stepFactor: 0.38 },
{ qualityTier: 2, terrainSteps: 124, binaryRefineSteps: 6, cloudSteps: 28, crepuscularSteps: 16, shadowSteps: 18, stepFactor: 0.40 },
{ qualityTier: 3, terrainSteps: 108, binaryRefineSteps: 6, cloudSteps: 24, crepuscularSteps: 14, shadowSteps: 16, stepFactor: 0.42 },
];
return table[tier];
}
function clampRange(v, lo, hi) {
if (!Number.isFinite(v)) return lo;
return v < lo ? lo : (v > hi ? hi : v);
}
function computeDolomitesAudioDrive(ballistics = {}, stageRig = 0) {
const rig = Number(stageRig) || 0;
const rigMul = rig === 2 ? 1.20 : rig === 1 ? 1.12 : rig === 3 ? 0.68 : 1.0;
const subBass = clampRange(ballistics.subBass ?? ballistics.bass ?? 0, 0, 1.5);
const bass = clampRange(ballistics.bass ?? subBass, 0, 1.5);
const mid = clampRange(ballistics.mid ?? 0, 0, 1.5);
const high = clampRange(ballistics.high ?? 0, 0, 1.5);
const energy = clampRange(ballistics.energy ?? (bass * 0.55 + mid * 0.30 + high * 0.15), 0, 1.5);
const incand = clampRange(ballistics.incandescence ?? (0.18 + subBass * 0.52 + energy * 0.30), 0, 1.5);
const flux = clampRange(ballistics.spectralFlux ?? 0, 0, 1.5);
const centroid = clampRange(ballistics.spectralCentroid ?? 0.36, 0, 1.0);
const idleBlend = clampRange(ballistics.idleBlend ?? (energy < 0.025 ? 1.0 : 0.0), 0, 1.0);
const activeWeight = clampRange(1.0 - idleBlend * 0.92, 0.08, 1.0);
const swellCore = clampRange((subBass * 0.56 + bass * 0.24 + energy * 0.20) * activeWeight, 0, 1.35);
const alpenglowBoost = clampRange(
(swellCore * 0.88 + Math.max(0, incand - 0.18) * 0.42) * rigMul,
0,
1.45
);
const crepuscularBoost = clampRange(
(swellCore * 0.84 + mid * 0.22 * activeWeight + flux * 0.24) * rigMul,
0,
1.40
);
const cloudBacklight = clampRange(
(swellCore * 0.86 + mid * 0.26 * activeWeight) * rigMul,
0,
1.40
);
const ridgeFlare = clampRange(
(flux * 0.86 + Math.max(0, subBass - 0.30) * 0.34) * activeWeight * rigMul,
0,
1.20
);
const twilightWarmth = clampRange((centroid - 0.38) * 0.72 * activeWeight + swellCore * 0.14, -0.26, 0.40);
return {
alpenglowBoost,
crepuscularBoost,
cloudBacklight,
ridgeFlare,
twilightWarmth,
activeWeight,
rigMul,
idleBlend,
};
}
function createSeamlessNoiseLUT(size = 256) {
const data = new Uint8Array(size * size * 4);
let seed = 0x73c91a4f;
const nextRand = () => {
seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
return seed >>> 24;
};
for (let i = 0; i < size * size; i++) {
const idx = i * 4;
data[idx] = nextRand();
data[idx + 1] = nextRand();
data[idx + 2] = nextRand();
data[idx + 3] = nextRand();
}
for (let y = 0; y < size; y++) {
for (let x = 0; x < size; x++) {
const x2 = (x + 37) & (size - 1);
const y2 = (y + 17) & (size - 1);
data[(y * size + x) * 4 + 1] = data[(y2 * size + x2) * 4];
const x3 = (x + 91) & (size - 1);
const y3 = (y + 53) & (size - 1);
data[(y * size + x) * 4 + 3] = data[(y3 * size + x3) * 4 + 2];
}
}
const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
tex.wrapS = THREE.RepeatWrapping;
tex.wrapT = THREE.RepeatWrapping;
tex.magFilter = THREE.LinearFilter;
tex.minFilter = THREE.LinearFilter;
tex.generateMipmaps = false;
tex.needsUpdate = true;
return tex;
}
const DOLOMITES_VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;
const DOLOMITES_FRAGMENT_SHADER = `
  precision highp float;

  varying vec2 vUv;

  uniform sampler2D uNoiseTex;
  uniform sampler2D uBlueNoiseTex;
  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uSlowTime;
  uniform float uAlpenglowBoost;
  uniform float uCrepuscularBoost;
  uniform float uCloudBacklight;
  uniform float uRidgeFlare;
  uniform float uTwilightWarmth;
  uniform float uStageRig;
  uniform vec3 uCamPos;
  uniform vec3 uCamTarget;
  uniform float uTanHalfFov;
  uniform vec3 uTintColor;
  uniform float uTintStrength;
  uniform float uTerrainSteps;
  uniform float uCloudSteps;
  uniform float uCrepuscularSteps;
  uniform float uShadowSteps;
  uniform float uStepFactor;

  const float PI = 3.14159265359;
  const float MAX_DIST = 285.0;
  const float CLOUD_Y0 = 4.2;
  const float CLOUD_Y1 = 13.8;
  const mat2 ROT_OCT = mat2(0.80, -0.60, 0.60, 0.80);

  // ---------------- SAFE MATH & HARDWARE LUT NOISE ----------------
  float safePow(float x, float y) {
    return pow(max(x, 1e-5), y);
  }

  vec3 safeNorm(vec3 v) {
    float l2 = dot(v, v);
    return l2 > 1e-10 ? v * inversesqrt(l2) : vec3(0.0, 1.0, 0.0);
  }

  mat2 rot2(float a) {
    float c = cos(a);
    float s = sin(a);
    return mat2(c, -s, s, c);
  }

  vec3 hash33(vec3 p3) {
    p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yxx) * p3.zyx);
  }

  // Blue-noise + Interleaved Gradient Noise jitter for banding-free volumetric marching
  float sampleBlueJitter(vec2 fragCoord) {
    float bn = texture2D(uBlueNoiseTex, (fragCoord + vec2(17.0, 31.0)) / 64.0).r;
    float ign = fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
    return fract(mix(ign, bn, 0.65));
  }

  // Single-fetch hardware-filtered C1-smooth value noise via 256x256 seamless LUT
  float vnoise2(vec2 x) {
    vec2 i = floor(x);
    vec2 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (i + f + 0.5) / 256.0;
    return texture2D(uNoiseTex, uv).r;
  }

  vec2 vnoise2Pair(vec2 x) {
    vec2 i = floor(x);
    vec2 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (i + f + 0.5) / 256.0;
    return texture2D(uNoiseTex, uv).rb;
  }

  float vnoise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (i.xy + vec2(37.0, 17.0) * i.z) + f.xy;
    vec2 rg = texture2D(uNoiseTex, (uv + 0.5) / 256.0).rg;
    return mix(rg.x, rg.y, f.z);
  }

  // Smooth C1 maximum to join overlapping massifs with zero hard creases
  float smax(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.0) / max(k, 1e-4);
    return max(a, b) + h * h * k * 0.25;
  }

  // Henyey-Greenstein phase function (g = 0.72 for crisp forward-scattered crepuscular rays & cloud rims)
  float hgPhase(float cosTheta, float g) {
    float g2 = g * g;
    float denom = max(1.0 + g2 - 2.0 * g * cosTheta, 0.045);
    return (1.0 - g2) / (4.0 * PI * denom * sqrt(denom));
  }

  // ---------------- COLOR TRAY HARMONIZATION ----------------
  vec3 tintEnrosadira(vec3 col, float weight) {
    if (uTintStrength <= 0.001) return col;
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    vec3 tinted = mix(vec3(lum), uTintColor * (lum * 1.48 + 0.02), 0.90);
    return mix(col, tinted, clamp(uTintStrength * weight, 0.0, 0.84));
  }

  // ---------------- UNIFIED GRAZING ENROSADIRA SUN DIRECTION ----------------
  // Low front-right grazing sunset rakes directly across the jagged Dolomite limestone faces,
  // igniting south/right facets in fiery crimson-copper Enrosadira while plunging left flanks and
  // vertical couloirs into deep velvety cobalt-indigo twilight shadow!
  vec3 getSunDir() {
    float elev = 0.162 + uTwilightWarmth * 0.014;
    return safeNorm(vec3(0.855, elev, 0.492));
  }

  // Warm sunset horizon azimuth (used for dusk sky glow & diagonal crepuscular saddle shafts)
  vec3 getSkySunsetDir() {
    return safeNorm(vec3(0.76, 0.105, -0.64));
  }

  // ---------------- A. SCULPTED DOLOMITES LIMESTONE MASSIF & VALLEY FLOOR ----------------
  // Rugged Dolomite massif envelope (sculpted multiplicatively by ridged multifractal crags -> ZERO cones!)
  float massifEnvelope(vec2 p, vec2 center, vec2 radii, float yaw, float peakH, float tilt) {
    vec2 q = rot2(yaw) * (p - center);
    q.x *= (q.x > 0.0 ? (1.0 + tilt) : (1.0 - tilt * 0.40));
    vec2 s = q / radii;
    float r2 = dot(s, s);
    float core = exp(-r2 * 1.18) * peakH;
    float apron = exp(-r2 * 0.36) * (peakH * 0.36);
    return core + apron;
  }

  // Tilted Seceda / Odle sawtooth alpine blade envelope (C-infinity continuous, ZERO cutoff steps!)
  float secedaEnvelope(vec2 p) {
    float xSpan = exp(-safePow((p.x + 28.0) / 28.0, 2.0));
    float ridgeZ = -60.0 + (p.x + 28.0) * 0.22 + sin(p.x * 0.065) * 3.5;
    float dz = p.y - ridgeZ;
    float zScale = dz > 0.0 ? 14.5 : 21.0;
    float crossEnv = exp(-safePow(dz / zScale, 2.0));
    float crestUndul = 0.78 + 0.22 * sin(p.x * 0.21 + 0.9) + 0.14 * cos(p.x * 0.41 - 0.5);
    return xSpan * crossEnv * crestUndul * 27.5;
  }

  // 10-octave domain-warped ridged multifractal Dolomites heightfield
  // All hero peaks framed cleanly at ~72-82% viewport height in BOTH 4:3 AND 21:9 (ZERO top clipping!)
  float terrainHeight(vec2 p, float pixelFootprint, int maxOctaves) {
    // 1. Rich undulating alpine valley floor (y ~ 1.2..4.6) with dark forested moraines & glacial basins
    vec2 vp = p * 0.020;
    float v1 = vnoise2(vp + vec2(4.2, 1.9));
    float v2 = vnoise2(vp * 2.5 + vec2(9.1, 3.7));
    float valleyBase = 1.1 + v1 * 2.3 + v2 * 1.0;

    // Dark alpine spruce-pine & rocky outcrop foreground valley shoulders framing lower corners
    float foreRidgeL = exp(-safePow((p.y - 18.0) / 15.0, 2.0)) * smoothstep(10.0, 42.0, -p.x) * 6.2;
    float foreRidgeR = exp(-safePow((p.y - 19.0) / 16.0, 2.0)) * smoothstep(14.0, 46.0, p.x) * 5.6;
    float valleyH = valleyBase + foreRidgeL + foreRidgeR;

    // 2. Macro Tectonic Dolomite Massif Envelopes (broad cathedral ridges + dramatic notched saddles)
    float env = 0.0;

    // Left-Center Hero: Iconic Seceda / Odle tilted sawtooth ridge
    env = smax(env, secedaEnvelope(p), 3.6);

    // Center-Right Hero: Tre Cime di Lavaredo / Cadini di Misurina Cathedral Triad (calibrated heights -> NEVER clipped!)
    env = smax(env, massifEnvelope(p, vec2(-2.5, -66.0), vec2(14.5, 13.0),  0.24, 24.5,  0.34), 3.8); // Cima Ovest
    env = smax(env, massifEnvelope(p, vec2(14.0, -62.0), vec2(16.0, 14.2), -0.22, 28.5,  0.38), 4.0); // Cima Grande (Hero Peak)
    env = smax(env, massifEnvelope(p, vec2(32.0, -65.0), vec2(14.5, 13.0),  0.32, 23.5, -0.28), 3.8); // Cima Piccola
    // Sweeping concave scree & talus foot ridges plunging softly into the valley cloud basin
    env = smax(env, massifEnvelope(p, vec2(8.0, -45.0),  vec2(26.0, 13.5), -0.14, 12.2,  0.18), 4.5);
    env = smax(env, massifEnvelope(p, vec2(-22.0, -44.0),vec2(22.0, 12.5),  0.18, 11.5, -0.18), 4.5);

    // Panoramic 21:9 & 32:9 Alpine Wings (Odle/Puez left, Sorapis/Cristallo right — balanced jagged summits!)
    env = smax(env, massifEnvelope(p, vec2(-62.0, -70.0), vec2(20.0, 16.0),  0.24, 21.5,  0.30), 4.4);
    env = smax(env, massifEnvelope(p, vec2(-96.0, -78.0), vec2(24.0, 18.5), -0.20, 22.0,  0.24), 4.8);
    env = smax(env, massifEnvelope(p, vec2(-132.0,-86.0), vec2(28.0, 21.0),  0.26, 21.0, -0.18), 5.2);
    env = smax(env, massifEnvelope(p, vec2(58.0, -70.0),  vec2(19.0, 15.5), -0.26, 21.5,  0.28), 4.4);
    env = smax(env, massifEnvelope(p, vec2(92.0, -77.0),  vec2(23.0, 18.0),  0.18, 22.5, -0.22), 4.8);
    env = smax(env, massifEnvelope(p, vec2(128.0,-85.0),  vec2(27.0, 20.5), -0.24, 21.0,  0.20), 5.2);

    // Receding Distant Alpine Ridge Tiers (layered atmospheric depth visible through notched mountain saddles)
    float farTier1 = exp(-safePow((p.y + 120.0) / 28.0, 2.0)) * 22.5;
    float farTier2 = exp(-safePow((p.y + 175.0) / 36.0, 2.0)) * 25.5;
    env = smax(env, farTier1, 5.2);
    env = smax(env, farTier2, 6.0);

    // 3. 10-Octave Domain-Warped Ridged Multifractal Dolomite Crag Carving
    vec2 wp = p * 0.025;
    vec2 warp1 = (vnoise2Pair(wp * 0.85 + vec2(3.7, 6.2)) - 0.5) * 1.15;
    vec2 warp2 = (vnoise2Pair(wp * 2.05 + warp1 * 0.65 + vec2(11.3, 2.8)) - 0.5) * 0.44;
    vec2 q = wp + warp1 * 0.48 + warp2 * 0.24;

    float macroRidge = 0.0;
    float fineRidge = 0.0;
    float amp = 1.0;
    float freq = 1.0;
    float weight = 1.0;

    for (int i = 0; i < 10; i++) {
      if (i >= maxOctaves) break;
      float worldWaveLen = 1.0 / (0.025 * freq);
      float nyquistAtten = smoothstep(pixelFootprint * 2.0, pixelFootprint * 6.2, worldWaveLen);
      if (nyquistAtten < 0.004) break;

      float n = vnoise2(q * freq + vec2(float(i) * 13.7, float(i) * 7.3));
      float r = 1.0 - abs(n * 2.0 - 1.0);
      r = r * r;
      r *= weight;
      weight = clamp(r * 1.85, 0.20, 1.0);

      if (i < 3) {
        macroRidge += r * amp * nyquistAtten;
      } else {
        fineRidge += r * amp * nyquistAtten;
      }
      q = ROT_OCT * q;
      freq *= 2.05;
      amp *= 0.49;
    }

    // Directional vertical couloir fluting (authentic Dolomite vertical rock chimneys & buttress ribs)
    vec2 fluteUv = p * vec2(0.095, 0.028) + warp1 * 0.88;
    float f1 = 1.0 - abs(vnoise2(fluteUv) * 2.0 - 1.0);
    float f2 = 1.0 - abs(vnoise2(fluteUv * 2.25 + vec2(5.4, 2.9)) * 2.0 - 1.0);
    float couloirFlute = (f1 * 0.60 + f2 * 0.40);

    // Multiplicative crag sculpting carves broad envelopes into razor sawtooth Dolomite spires!
    float cragFactor = 0.46 + macroRidge * 0.86;
    float sculptedMassif = env * cragFactor;

    float cliffMask = smoothstep(4.5, 17.5, sculptedMassif);
    sculptedMassif += (fineRidge - 0.14) * 11.8 * cliffMask;
    sculptedMassif += (couloirFlute - 0.46) * 4.2 * cliffMask;

    // Subtle organic fractured limestone bedding ledges (noise-warped — ZERO uniform zebra striping!)
    float strataNoise = vnoise2(vec2(sculptedMassif * 0.24 + vnoise2(p * 0.04) * 1.8, p.x * 0.028));
    sculptedMassif += (strataNoise - 0.5) * 0.65 * smoothstep(9.0, 22.0, sculptedMassif);

    // Crisp alpine boulder & spruce-ridge micro-relief across foreground valley floor
    float valleyMask = 1.0 - smoothstep(4.0, 13.0, sculptedMassif);
    float totalH = valleyH + sculptedMassif + (fineRidge - 0.12) * 3.1 * valleyMask;

    return totalH;
  }

  // World-space pixel-footprint finite-difference surface normal (ZERO distant cliff shimmer!)
  vec3 calcTerrainNormal(vec3 p, float t, float pixelFootprintRad) {
    float worldFootprint = t * pixelFootprintRad;
    float eps = max(0.0012, worldFootprint);
    float hL = terrainHeight(p.xz - vec2(eps, 0.0), worldFootprint, 10);
    float hR = terrainHeight(p.xz + vec2(eps, 0.0), worldFootprint, 10);
    float hD = terrainHeight(p.xz - vec2(0.0, eps), worldFootprint, 10);
    float hU = terrainHeight(p.xz + vec2(0.0, eps), worldFootprint, 10);
    return safeNorm(vec3(hL - hR, 2.0 * eps, hD - hU));
  }

  // 3-Tap Raymarched Crevice Micro-AO (darkens recessed vertical limestone couloirs & fractured ledges)
  float calcTerrainMicroAO(vec3 p, vec3 N, float worldFootprint) {
    float d1 = 0.45;
    float d2 = 1.45;
    float d3 = 3.50;

    vec3 p1 = p + N * d1;
    vec3 p2 = p + N * d2;
    vec3 p3 = p + N * d3;

    float h1 = p1.y - terrainHeight(p1.xz, max(worldFootprint, 0.04), 7);
    float h2 = p2.y - terrainHeight(p2.xz, max(worldFootprint, 0.12), 6);
    float h3 = p3.y - terrainHeight(p3.xz, max(worldFootprint, 0.28), 5);

    float occ = clamp(1.0 - h1 / d1, 0.0, 1.0) * 0.46
              + clamp(1.0 - h2 / d2, 0.0, 1.0) * 0.34
              + clamp(1.0 - h3 / d3, 0.0, 1.0) * 0.28;

    return clamp(1.0 - occ * 0.85, 0.15, 1.0);
  }

  // Crisp Raymarched Soft Terrain Shadows toward grazing Enrosadira sun
  float calcSoftShadow(vec3 ro, vec3 rd, float maxT) {
    float res = 1.0;
    float t = 0.50;
    int maxSteps = int(uShadowSteps);
    for (int i = 0; i < 24; i++) {
      if (i >= maxSteps || t > maxT) break;
      vec3 p = ro + rd * t;
      if (p.y > 96.0 && rd.y > 0.0) break;
      float h = p.y - terrainHeight(p.xz, 0.04 + 0.0020 * t, 5);
      if (h < 0.015) return 0.05;
      res = min(res, 6.8 * h / t);
      t += clamp(h * 0.38, 0.40, 6.5);
    }
    return clamp(res, 0.05, 1.0);
  }

  // ---------------- B. RAYLEIGH / MIE / OZONE ALPINE TWILIGHT SKY ----------------
  vec3 starField(vec3 rd) {
    if (rd.y < 0.10) return vec3(0.0);
    vec3 sp = rd * 195.0;
    vec3 id = floor(sp);
    vec3 f = fract(sp) - 0.5;
    vec3 rnd = hash33(id + 23.7);
    if (rnd.x < 0.984) return vec3(0.0);
    vec3 offset = (rnd - 0.5) * 0.54;
    float dist = length(f - offset);
    float core = 1.0 - smoothstep(0.008, 0.080, dist);
    float mag = safePow((rnd.x - 0.984) / 0.016, 1.8);
    float twinkle = 0.85 + 0.15 * sin(uTime * (1.3 + rnd.y * 2.4) + rnd.z * 42.0);
    vec3 col = mix(vec3(0.76, 0.86, 1.0), vec3(1.0, 0.92, 0.80), rnd.z);
    return col * core * (0.35 + 1.35 * mag) * twinkle * smoothstep(0.11, 0.38, rd.y);
  }

  vec3 evalAlpineTwilightSky(vec3 rd, vec3 skySunDir) {
    float up = clamp(rd.y, 0.0, 1.0);
    float sunDot = clamp(dot(rd, skySunDir), -1.0, 1.0);
    float warmShift = uTwilightWarmth;

    // Deep dramatic alpine twilight: royal cobalt-indigo zenith -> steel-violet mid -> warm rose-amber dusk horizon
    vec3 zenithCol = vec3(0.009, 0.020, 0.078) + vec3(0.005, 0.002, -0.004) * warmShift;
    vec3 midSkyCol = vec3(0.044, 0.060, 0.148) + vec3(0.024, 0.009, -0.014) * warmShift;
    vec3 horizonCool = vec3(0.16, 0.12, 0.23);
    vec3 horizonWarm = tintEnrosadira(vec3(0.74, 0.27, 0.18), 0.55);

    float sunAz = smoothstep(-0.35, 0.92, sunDot);
    vec3 horizonCol = mix(horizonCool, horizonWarm, sunAz * 0.80 + 0.14);

    vec3 sky = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.24, up));
    sky = mix(sky, zenithCol, smoothstep(0.18, 0.68, up));

    // Belt of Venus (soft pink-violet anti-twilight glow on left horizon)
    float antiSun = smoothstep(0.05, 0.85, -sunDot);
    float venusBand = exp(-safePow((up - 0.09) / 0.075, 2.0)) * antiSun;
    sky += tintEnrosadira(vec3(0.24, 0.09, 0.17), 0.45) * venusBand * 0.42;

    // Calibrated Mie golden-rose sunset horizon afterglow behind right ridges (NEVER blows out 21:9!)
    float mieGlow = hgPhase(sunDot, 0.62) * 0.22 + hgPhase(sunDot, 0.82) * 0.09;
    vec3 mieCol = tintEnrosadira(vec3(1.18, 0.48, 0.24), 0.66);
    sky += mieCol * mieGlow * (0.78 + uAlpenglowBoost * 0.28) * (1.0 - smoothstep(0.18, 0.62, up));

    // Delicate high-altitude alpine twilight cirrus wisps catching warm rose-gold afterglow
    if (rd.y > 0.03) {
      vec2 cloudUv = rd.xz / (rd.y + 0.22) * 1.25 + vec2(uSlowTime * 0.012, -uSlowTime * 0.005);
      float c1 = vnoise2(cloudUv * vec2(1.4, 3.2));
      float c2 = vnoise2(cloudUv * vec2(3.4, 6.8) + vec2(4.3, 1.7));
      float cirrus = smoothstep(0.58, 0.86, c1 * 0.62 + c2 * 0.38) * smoothstep(0.04, 0.22, rd.y) * (1.0 - smoothstep(0.42, 0.84, rd.y));
      vec3 cirrusCol = mix(vec3(0.19, 0.14, 0.27), tintEnrosadira(vec3(0.95, 0.38, 0.26), 0.65), sunAz * 0.82 + 0.18);
      sky = mix(sky, cirrusCol * (0.88 + uAlpenglowBoost * 0.24), cirrus * 0.46);
    }

    // Crisp emerging evening stars in deep indigo zenith
    sky += starField(rd) * (0.88 - clamp(uAlpenglowBoost * 0.12, 0.0, 0.22));

    return max(sky, vec3(0.0));
  }

  // ---------------- C. VOLUMETRIC CREPUSCULAR LIGHT SHAFTS (MOUNTAIN SADDLES) ----------------
  // Jittered optical-depth march carving distinct warm rose-gold sunbeams through notched Dolomite passes!
  // Uses Henyey-Greenstein g = 0.72 + crisp mountain occlusion shadows (bounded so cliffs never wash white!)
  vec3 evalCrepuscularShafts(vec3 ro, vec3 rd, vec3 skySunDir, float maxRayDist, float jitter) {
    float tStart = 18.0;
    float tEnd = min(maxRayDist, 148.0);
    if (tEnd <= tStart + 3.0) return vec3(0.0);

    float sunDot = dot(rd, skySunDir);
    float hg = hgPhase(sunDot, 0.72);
    float directionalPhase = 0.22 + clamp(hg * 1.05, 0.0, 1.55);

    int steps = int(uCrepuscularSteps);
    float stepLen = (tEnd - tStart) / float(steps);
    float t = tStart + stepLen * jitter;

    float litAccum = 0.0;
    for (int i = 0; i < 20; i++) {
      if (i >= steps) break;
      vec3 p = ro + rd * t;

      // Concentrate shafts cleanly in the mountain saddle & upper valley zone (y in 8..38)
      float altEnv = smoothstep(5.5, 13.5, p.y) * exp(-max(p.y - 12.0, 0.0) * 0.062);
      if (altEnv > 0.015) {
        // 2-tap occlusion probe toward sunset saddles carves crisp sunlit beams & dark shadow bars!
        vec3 s1 = p + skySunDir * 14.0;
        vec3 s2 = p + skySunDir * 34.0;
        float clear1 = smoothstep(-0.4, 2.4, s1.y - terrainHeight(s1.xz, 0.28, 4));
        float clear2 = smoothstep(-0.8, 3.4, s2.y - terrainHeight(s2.xz, 0.52, 4));
        float sunVis = clear1 * clear2;

        // Emphasize shafts right across the notched mountain saddle corridor (z in [-95, -18])
        float corridor = exp(-safePow((p.z + 56.0) / 34.0, 2.0));
        float mistStreak = 0.62 + 0.38 * vnoise2(vec2(p.x * 0.055 - p.y * 0.042, p.z * 0.035 + uSlowTime * 0.08));
        litAccum += sunVis * altEnv * corridor * mistStreak * stepLen;
      }
      t += stepLen;
    }

    vec3 shaftCol = tintEnrosadira(vec3(1.52, 0.62, 0.30), 0.72);
    // Subtle atmospheric depth when silent; clearly visible warm copper-gold saddle shafts on Demo Tone / bass swells!
    float audioGain = 0.24 + uCrepuscularBoost * 0.76 + uRidgeFlare * 0.22;
    float rigScale = uStageRig > 2.5 ? 0.55 : 1.0;
    vec3 raw = shaftCol * (litAccum * 0.0082 * directionalPhase * audioGain * rigScale);
    // Soft shoulder keeps rays atmospheric and translucent — NEVER clips rock behind to white!
    return raw / (1.0 + raw * 1.10);
  }

  // ---------------- D. VOLUMETRIC ALPINE SEA OF CLOUDS (SCULPTED VALLEY INVERSION) ----------------
  // 24-36 blue-noise jittered steps pooling organically across the alpine basin and curling around
  // the sweeping scree bases of Seceda & Tre Cime with soft depth-blended terrain contact!
  float evalCloudDensity(vec3 p, float terH) {
    float hNorm = clamp((p.y - CLOUD_Y0) / (CLOUD_Y1 - CLOUD_Y0), 0.0, 1.0);
    float vertProfile = smoothstep(0.0, 0.22, hNorm) * (1.0 - smoothstep(0.42, 1.0, hNorm));
    if (vertProfile < 0.004) return 0.0;

    // Soft terrain-clearance feathering: clouds curl gently around scree slopes with ZERO hard seams!
    float terrainClear = p.y - terH;
    float terrainSoft = smoothstep(-0.6, 3.0, terrainClear);
    if (terrainSoft < 0.004) return 0.0;

    // Sweeping valley basin sea-of-clouds pooling across z in [-62, +14], clearing gracefully in near foreground
    // so dark alpine spruce-pine ridges & textured valley scree peek clearly at bottom frame!
    float zBasin = (1.0 - smoothstep(2.0, 22.0, p.z)) * (1.0 - smoothstep(64.0, 108.0, -p.z));
    if (zBasin < 0.004) return 0.0;

    // Slow Living Idle alpine wind drift across the valley inversion layer
    vec3 drift = vec3(uSlowTime * 0.60, 0.0, -uSlowTime * 0.14);
    vec3 q = (p + drift) * vec3(0.044, 0.135, 0.044);

    // Multi-octave billowing cumulus deck with crisp wispy edges & shadowed indigo troughs!
    float n1 = vnoise3(q);
    float n2 = vnoise3(q * 2.18 + vec3(7.3, 2.1, 4.9));
    float n3 = vnoise3(q * 4.55 + vec3(13.1, 5.7, 9.4));
    float n4 = vnoise3(q * 8.60 + vec3(21.4, 3.8, 15.2));
    float fbm = n1 * 0.48 + n2 * 0.28 + n3 * 0.15 + n4 * 0.09;

    // Macro drifting cloud-bank architecture spans the full valley width (4:3 -> 32:9) with sculpted billows
    float bankMask = vnoise2((p.xz + drift.xz * 0.65) * 0.021 + vec2(1.8, 5.2));
    float billow = smoothstep(0.35, 0.74, fbm * (0.76 + 0.38 * bankMask) + (0.24 - hNorm * 0.44));
    return billow * vertProfile * terrainSoft * zBasin * 0.80;
  }

  // Returns vec4(scatteredCloudRGB, transmittance)
  vec4 marchValleyClouds(vec3 ro, vec3 rd, vec3 sunDir, float maxRayDist, float jitter) {
    float tA = 0.0;
    float tB = maxRayDist;

    if (abs(rd.y) > 1e-4) {
      float ty0 = (CLOUD_Y0 - ro.y) / rd.y;
      float ty1 = (CLOUD_Y1 - ro.y) / rd.y;
      tA = min(ty0, ty1);
      tB = max(ty0, ty1);
    } else if (ro.y < CLOUD_Y0 || ro.y > CLOUD_Y1) {
      return vec4(0.0, 0.0, 0.0, 1.0);
    }

    float tEnter = max(max(tA, 7.0), 0.0);
    float tExit = min(min(tB, maxRayDist), 140.0);
    if (tExit <= tEnter + 0.4) return vec4(0.0, 0.0, 0.0, 1.0);

    int steps = int(uCloudSteps);
    float stepLen = (tExit - tEnter) / float(steps);
    float t = tEnter + stepLen * jitter;

    float cosTheta = dot(rd, sunDir);
    float phase = mix(hgPhase(cosTheta, 0.72), hgPhase(cosTheta, -0.20), 0.36);

    // Rich high-contrast alpine inversion palette: warm golden-pink crests vs deep blue-slate undersides!
    vec3 sunTopCol = tintEnrosadira(vec3(1.16, 0.50, 0.36), 0.62);
    vec3 internalGlowCol = tintEnrosadira(vec3(1.48, 0.58, 0.28), 0.72);
    vec3 shadowUnderCol = vec3(0.028, 0.052, 0.135);
    vec3 skyBounceCol = vec3(0.115, 0.160, 0.295);

    float rigCloudScale = uStageRig > 2.5 ? 0.68 : 1.0;

    vec3 accumLight = vec3(0.0);
    float trans = 1.0;

    for (int i = 0; i < 36; i++) {
      if (i >= steps || trans < 0.025) break;
      vec3 p = ro + rd * t;
      float terH = terrainHeight(p.xz, 0.28, 4);
      float dens = evalCloudDensity(p, terH);

      if (dens > 0.003) {
        // Soft depth feather right before terrain hit -> ZERO hard intersection seams!
        float depthFeather = smoothstep(0.0, 4.2, maxRayDist - t);
        dens *= depthFeather;

        float hNorm = clamp((p.y - CLOUD_Y0) / (CLOUD_Y1 - CLOUD_Y0), 0.0, 1.0);
        // 2-tap sun extinction through cloud billow
        vec3 sPos1 = p + sunDir * 2.4;
        vec3 sPos2 = p + sunDir * 6.5;
        float dSun1 = evalCloudDensity(sPos1, terH);
        float dSun2 = evalCloudDensity(sPos2, terH);
        float sunOD = (dSun1 * 2.6 + dSun2 * 4.6) * 2.05;

        // Multi-scattering Beer-Lambert approximation (crisp sunlit pillow tops + deep sculpted indigo troughs!)
        float msBeer = 0.62 * exp(-sunOD) + 0.28 * exp(-sunOD * 0.28) + 0.10 * exp(-sunOD * 0.08);
        float powder = 1.0 - 0.54 * exp(-dens * 5.8);

        // Coarse mountain shadow projected across the valley cloud deck
        vec3 mProbe = p + sunDir * 22.0;
        float mtnShadow = smoothstep(-2.0, 6.0, mProbe.y - terrainHeight(mProbe.xz, 0.5, 4));
        float sunLit = msBeer * powder * (0.22 + 0.78 * mtnShadow) * smoothstep(0.10, 0.80, hNorm);

        vec3 direct = sunTopCol * sunLit * (0.55 + phase * 1.05) * (0.76 + uAlpenglowBoost * 0.42);
        vec3 ambient = mix(shadowUnderCol, skyBounceCol, smoothstep(0.08, 0.86, hNorm));

        // Audio-reactive warm internal backlighting glowing through cloud billows on sub-bass swells
        float thinMargin = exp(-dens * 2.6) * (0.32 + 0.68 * hNorm);
        vec3 audioBacklit = internalGlowCol * thinMargin * uCloudBacklight * 0.62 * (0.35 + 0.65 * mtnShadow);

        vec3 sampleCol = (direct + ambient + audioBacklit) * rigCloudScale;
        float stepExt = dens * stepLen * 0.42;
        float stepTrans = exp(-stepExt);
        accumLight += trans * sampleCol * (1.0 - stepTrans);
        trans *= stepTrans;
      }
      t += stepLen;
    }

    return vec4(accumLight, trans);
  }

  // ---------------- E. DOLOMITES LIMESTONE, SNOW & ALPINE VALLEY FLOOR SHADING ----------------
  vec3 applyAerialPerspective(vec3 col, float dist, vec3 p, vec3 rd, vec3 skySunDir) {
    float sunDot = clamp(dot(rd, skySunDir), -1.0, 1.0);
    // Crisp high-altitude mountain air: subtle cool indigo depth separation, NEVER milky wash!
    float valleyDensity = 0.0018 + exp(-max(p.y - 4.0, 0.0) * 0.070) * 0.0022;
    float fogAmt = 1.0 - exp(-safePow(max(dist - 24.0, 0.0) * valleyDensity, 1.28));

    vec3 coolHaze = vec3(0.048, 0.072, 0.168);
    vec3 warmHaze = tintEnrosadira(vec3(0.34, 0.15, 0.21), 0.52);
    float warmBlend = clamp(smoothstep(14.0, 36.0, p.y) * 0.42 + smoothstep(0.15, 0.92, sunDot) * 0.40, 0.0, 0.74);
    vec3 hazeCol = mix(coolHaze, warmHaze, warmBlend) * (0.90 + uAlpenglowBoost * 0.14);

    return mix(col, hazeCol, clamp(fogAmt, 0.0, 0.64));
  }

  // Nyquist-filtered 3D fractured Dolomitic limestone rock detail for sheer vertical cliff walls
  // Carves architectural buttress ribs, sedimentary ledges, and vertical fissures with ZERO distant shimmer!
  float sampleCliffRock3D(vec3 p, float nyqMid, float nyqFine) {
    // 1. Macro Dolomite buttress facets & natural fractured blocks (isotropic -> zero horizontal stripes!)
    vec3 q0 = p * vec3(0.13, 0.11, 0.13);
    float w0 = vnoise3(q0 * 0.78 + vec3(3.1, 1.9, 6.4));
    float macroLedge = (1.0 - abs(vnoise3(q0 + vec3(w0 * 0.90, w0 * 0.85, -w0 * 0.80)) * 2.0 - 1.0));
    macroLedge = macroLedge * macroLedge;

    // 2. Vertical limestone dihedral chimneys & fracture cleavage
    vec3 q1 = p * vec3(0.32, 0.12, 0.32);
    float vertRibs = (1.0 - abs(vnoise3(q1 + vec3(w0 * 0.60, 2.7, -w0 * 0.50)) * 2.0 - 1.0));
    vertRibs = vertRibs * vertRibs;

    // 3. Mid-frequency fractured limestone planes + fine rock grain (Nyquist-attenuated)
    float midCracks = (1.0 - abs(vnoise3(p * vec3(0.42, 0.24, 0.42) + vec3(9.4, 3.2, 6.1)) * 2.0 - 1.0)) * nyqMid;
    float micro = (vnoise3(p * vec3(1.10, 0.90, 1.10) + vec3(4.1, 8.7, 2.9)) - 0.5) * nyqFine;
    return macroLedge * 0.44 + vertRibs * 0.48 + midCracks * 0.26 + micro * 0.16;
  }

  vec3 perturbCliffNormal3D(vec3 p, vec3 N, float worldFootprint, out float cliffCavity) {
    float steepness = smoothstep(0.14, 0.62, 1.0 - clamp(N.y, 0.0, 1.0)) * smoothstep(7.0, 14.5, p.y);
    cliffCavity = 1.0;
    if (steepness < 0.01) return N;
    float nyqMid = smoothstep(worldFootprint * 2.0, worldFootprint * 6.0, 2.2);
    float nyqFine = smoothstep(worldFootprint * 2.0, worldFootprint * 6.0, 0.95);
    float nyqBase = smoothstep(worldFootprint * 2.0, worldFootprint * 6.0, 6.5);
    if (nyqBase < 0.01) return N;

    float e = max(0.10, worldFootprint * 1.9);
    float c0 = sampleCliffRock3D(p, nyqMid, nyqFine);
    float cx = sampleCliffRock3D(p + vec3(e, 0.0, 0.0), nyqMid, nyqFine);
    float cy = sampleCliffRock3D(p + vec3(0.0, e, 0.0), nyqMid, nyqFine);
    float cz = sampleCliffRock3D(p + vec3(0.0, 0.0, e), nyqMid, nyqFine);
    vec3 g = vec3(cx - c0, cy - c0, cz - c0) / e;
    // Cavity darkening inside recessed 3D vertical cracks & fractured buttresses
    cliffCavity = mix(1.0, clamp(0.62 + c0 * 0.56, 0.60, 1.06), steepness * nyqBase);
    // Project gradient tangentially onto cliff surface so micro-relief never flips normal inward
    vec3 tGrad = g - N * dot(g, N);
    return safeNorm(N - tGrad * (1.05 * steepness * nyqBase));
  }

  vec3 shadeDolomitesTerrain(vec3 p, vec3 geoN, vec3 V, vec3 sunDir, float t, float pixelFootprintRad) {
    float worldFootprint = t * pixelFootprintRad;

    // 3D fractured limestone micro-relief normal & fissure cavity on sheer cliff walls (ZERO shimmer!)
    float cliffCavity = 1.0;
    vec3 N = perturbCliffNormal3D(p, geoN, worldFootprint, cliffCavity);

    // 3-Tap Raymarched Crevice Micro-AO & 24-Step Soft Terrain Shadow
    float microAO = calcTerrainMicroAO(p, geoN, worldFootprint) * cliffCavity;
    float shadow = calcSoftShadow(p + geoN * max(0.20, worldFootprint * 2.4), sunDir, 96.0);

    // 1. Natural Organic Dolomitic Sedimentary Strata & Vertical Weathering Fissures (ZERO uniform zebra stripes!)
    float strataWarp = vnoise2(p.xz * 0.038 + vec2(2.1, 5.4)) * 5.2 + vnoise2(p.xz * 0.11) * 1.6;
    float strataY = p.y * 0.42 + p.x * 0.045 + strataWarp;
    // Irregular natural geological layer variation from multi-octave value noise (not periodic sin() stripes!)
    float bed1 = vnoise2(vec2(strataY * 0.55, p.x * 0.025 + p.z * 0.025));
    float bed2 = vnoise2(vec2(strataY * 1.65 + 4.2, p.z * 0.048 - p.x * 0.032));
    float strataVar = clamp(bed1 * 0.62 + bed2 * 0.38, 0.0, 1.0);

    // Subtle thin fracture bedding seams + crisp vertical limestone rainwater weathering streaks
    float fineCrack = smoothstep(0.32, 0.86, vnoise2(vec2(p.x * 0.22 + p.z * 0.18, p.y * 0.36)));
    float vertStreak = smoothstep(0.22, 0.82, vnoise2(vec2(p.x * 0.54 + p.z * 0.42, p.y * 0.085)));

    // Pale Dolomitic limestone carbonate albedo (~0.36 - 0.52): warm ivory-gray & cool silver-carbonate layers
    vec3 limCool = vec3(0.35, 0.36, 0.42);
    vec3 limPale = vec3(0.49, 0.47, 0.46);
    vec3 limWarm = vec3(0.53, 0.48, 0.44);
    vec3 limestoneAlbedo = mix(limCool, mix(limPale, limWarm, fineCrack), smoothstep(0.20, 0.80, strataVar));
    limestoneAlbedo *= (0.76 + 0.26 * vertStreak) * mix(0.84, 1.06, clamp((cliffCavity - 0.54) / 0.54, 0.0, 1.0));

    // 2. Alpine Talus Scree Aprons & Rich Textured Sub-Alpine Spruce-Pine Valley Floor
    float lowSlope = smoothstep(0.44, 0.84, N.y);
    float valleyElev = 1.0 - smoothstep(6.0, 14.5, p.y);
    float screeElev = smoothstep(4.8, 11.5, p.y) * (1.0 - smoothstep(14.5, 23.0, p.y));

    float sc1 = vnoise2(p.xz * 0.46 + vec2(1.4, 8.2));
    float sc2 = vnoise2(p.xz * 1.65 + vec2(6.7, 3.1));
    float sc3 = vnoise2(p.xz * 4.20 + vec2(3.3, 9.5));
    float pineClusters = smoothstep(0.26, 0.78, sc1 * 0.48 + sc2 * 0.34 + sc3 * 0.18);
    float boulderSpeck = smoothstep(0.34, 0.82, sc2 * 0.58 + sc3 * 0.42);

    vec3 screeAlbedo = mix(vec3(0.20, 0.21, 0.25), vec3(0.36, 0.35, 0.37), boulderSpeck);
    vec3 darkSpruce = vec3(0.024, 0.048, 0.044);
    vec3 alpinePine = vec3(0.058, 0.088, 0.062);
    vec3 valleyFloorAlbedo = mix(darkSpruce, alpinePine, pineClusters);
    valleyFloorAlbedo = mix(valleyFloorAlbedo, screeAlbedo * 0.78, smoothstep(0.34, 0.68, 1.0 - N.y));

    float screeMask = clamp(screeElev * lowSlope * 0.84, 0.0, 0.84);
    float valleyMask = clamp(valleyElev * smoothstep(0.28, 0.68, N.y), 0.0, 0.96);

    vec3 albedo = mix(limestoneAlbedo, screeAlbedo, screeMask);
    albedo = mix(albedo, valleyFloorAlbedo, valleyMask);

    // 3. Sheltered Snow Gullies & High Alpine Ledges (strictly smoothstep(0.58, 0.82, N.y) gated by true geometric slope!)
    float snowNoise = vnoise2(p.xz * 0.15 + vec2(4.1, 7.6));
    float gullyPocket = (1.0 - microAO) * 0.12;
    float snowSlope = smoothstep(0.58, 0.82, N.y + (snowNoise - 0.5) * 0.12 + gullyPocket)
                    * smoothstep(0.36, 0.64, geoN.y);
    float snowAlt = smoothstep(12.0, 22.5, p.y + (snowNoise - 0.5) * 4.0);
    float snowMask = clamp(snowSlope * snowAlt, 0.0, 0.92);

    vec3 snowAlbedo = vec3(0.84, 0.88, 0.94);
    albedo = mix(albedo, snowAlbedo, snowMask);

    // 4. Physical "Enrosadira" Grazing Sunset Alpenglow + Controlled HDR Bloom on Active Sub-Bass Swells
    float ndl = max(dot(N, sunDir), 0.0);

    // Lower valley stays in cool deep twilight shadow while upper spires catch blazing Enrosadira!
    float alpenglowElev = smoothstep(9.5, 22.5, p.y + p.x * 0.04);

    // Traveling Spectral Flux sun-break flare rippling warmly across high Dolomite crests
    float flareWave = 0.5 + 0.5 * sin(p.x * 0.13 - uTime * 2.2 + p.y * 0.10);
    float ridgeFlareGain = uRidgeFlare * 0.48 * smoothstep(14.0, 28.0, p.y) * (0.45 + 0.55 * flareWave);

    // Saturated Dolomite Enrosadira chroma (incandescent rose-crimson -> copper-gold -> warm crest glow)
    vec3 roseCrimson = tintEnrosadira(vec3(2.05, 0.48, 0.24), 0.64);
    vec3 copperGold  = tintEnrosadira(vec3(2.45, 0.94, 0.38), 0.56);
    vec3 sunColor = mix(roseCrimson, copperGold, smoothstep(16.0, 34.0, p.y));

    float rigGlow = uStageRig > 1.5 && uStageRig < 2.5 ? 1.16 : (uStageRig > 2.5 ? 0.72 : 1.0);
    // Calibrated HDR range: silent idle stays rich textured rose-amber (~0.85..1.12);
    // active Demo Tone swells ignite grazed spire crowns cleanly into 1.30..1.95 HDR bloom WITHOUT whiteout!
    float sunPower = (1.16 + uAlpenglowBoost * 0.68 + ridgeFlareGain) * rigGlow;
    vec3 rawDirect = albedo * sunColor * ndl * shadow * alpenglowElev * sunPower;
    // Soft highlight compression on broad cliff faces preserves crisp rock texture while letting crests bloom > 1.2!
    vec3 directLight = rawDirect / (1.0 + rawDirect * 0.22);

    // Grazing incandescent rim catch along razor spire crests (pushes peak ridges cleanly over HDR bloom threshold > 1.2!)
    float NoV = max(dot(N, V), 0.0);
    float rim = safePow(1.0 - NoV, 2.8) * smoothstep(-0.08, 0.78, dot(N, sunDir)) * shadow * smoothstep(13.0, 26.0, p.y);
    directLight += tintEnrosadira(vec3(2.15, 0.78, 0.36), 0.64) * rim * (0.20 + uAlpenglowBoost * 0.56 + ridgeFlareGain * 0.52) * rigGlow;

    // Crisp subtle specular glint on high snow ledges & faceted limestone
    vec3 H = safeNorm(sunDir + V);
    float specPow = mix(26.0, 56.0, snowMask);
    float spec = safePow(max(dot(N, H), 0.0), specPow) * ndl * shadow * alpenglowElev;
    directLight += sunColor * spec * mix(0.045, 0.18, snowMask) * (0.85 + uAlpenglowBoost * 0.38);

    // 5. Deep Cobalt-Indigo / Steel-Blue Twilight Hemisphere Skylight + Warm Rock Bounce in Shadows
    float hemi = 0.5 + 0.5 * N.y;
    vec3 deepShadowFill = vec3(0.020, 0.042, 0.118);
    vec3 twilightSkyFill = vec3(0.082, 0.140, 0.305);
    vec3 skyAmbient = mix(deepShadowFill, twilightSkyFill, hemi);

    // Subtle warm bounced alpenglow light inside shadowed cliffs facing sunlit spires
    float bounceFace = clamp(0.5 - 0.5 * dot(N, sunDir), 0.0, 1.0) * smoothstep(10.0, 26.0, p.y);
    vec3 warmBounce = tintEnrosadira(vec3(0.095, 0.036, 0.034), 0.48) * bounceFace * (0.45 + uAlpenglowBoost * 0.42);

    vec3 ambient = albedo * (skyAmbient + warmBounce) * microAO;

    return ambient + directLight;
  }

  // ---------------- F. CONSERVATIVE LIPSCHITZ-SAFE RAYMARCHING + BINARY REFINEMENT ----------------
  float marchTerrain(vec3 ro, vec3 rd, float maxT, float pixelFootprintRad) {
    if (rd.y > 0.56) return -1.0;

    float t = 1.0;
    float prevT = t;
    float stepFactor = min(uStepFactor, 0.44);
    int maxSteps = int(uTerrainSteps);

    for (int i = 0; i < 160; i++) {
      if (i >= maxSteps || t > maxT) break;
      vec3 p = ro + rd * t;
      if (p.y > 96.0 && rd.y > 0.0) return -1.0;

      float worldFootprint = max(0.002, t * pixelFootprintRad);
      float h = p.y - terrainHeight(p.xz, worldFootprint, 7);

      if (h < max(0.0014, 0.0011 * t)) {
        // 6-iteration binary search refinement locks razor-sharp jagged silhouettes with zero edge wobble
        float lo = prevT;
        float hi = t;
        for (int b = 0; b < 6; b++) {
          float mid = 0.5 * (lo + hi);
          vec3 mp = ro + rd * mid;
          float mh = mp.y - terrainHeight(mp.xz, worldFootprint, 8);
          if (mh < 0.0) hi = mid; else lo = mid;
        }
        return 0.5 * (lo + hi);
      }

      prevT = t;
      // Strictly Lipschitz-safe adaptive step <= 0.42*h prevents spire tearing or double-imaging!
      float minStep = max(0.06, 0.0038 * t);
      t += clamp(h * stepFactor, minStep, 7.6);
    }
    // Downward valley rays that exhaust step budget skimming a near ridge land on the alpine basin (zero sky slivers!)
    if (rd.y < -0.008) {
      float tFloor = (2.4 - ro.y) / rd.y;
      if (tFloor > 1.0 && tFloor < maxT) return tFloor;
    }
    return -1.0;
  }

  void main() {
    vec2 res = max(uResolution, vec2(1.0));
    vec2 ndc = vUv * 2.0 - 1.0;
    float aspect = res.x / res.y;

    // Locked vertical FOV camera basis (seamless 4:3 -> 16:9 -> 21:9 -> 32:9 @ 5K framing)
    vec3 ro = uCamPos;
    vec3 forward = safeNorm(uCamTarget - ro);
    vec3 right = safeNorm(cross(forward, vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(right, forward);

    vec3 rd = safeNorm(forward + (right * (ndc.x * aspect) + up * ndc.y) * uTanHalfFov);
    float pixelFootprintRad = (2.0 * uTanHalfFov) / max(res.y, 480.0);
    float jitter = sampleBlueJitter(gl_FragCoord.xy);
    vec3 sunDir = getSunDir();
    vec3 skySunDir = getSkySunsetDir();

    // 1. Raymarch zero-polygon Dolomite limestone massif & alpine valley floor
    float tTer = marchTerrain(ro, rd, MAX_DIST, pixelFootprintRad);
    float sceneDepth = tTer > 0.0 ? tTer : MAX_DIST;

    vec3 color = vec3(0.0);
    if (tTer > 0.0) {
      vec3 p = ro + rd * tTer;
      vec3 N = calcTerrainNormal(p, tTer, pixelFootprintRad);
      color = shadeDolomitesTerrain(p, N, -rd, sunDir, tTer, pixelFootprintRad);
      color = applyAerialPerspective(color, tTer, p, rd, skySunDir);
    } else {
      color = evalAlpineTwilightSky(rd, skySunDir);
    }

    // 2. Composite Volumetric Alpine Sea of Clouds (depth-aware soft contact around mountain feet)
    vec4 clouds = marchValleyClouds(ro, rd, sunDir, sceneDepth, jitter);
    color = color * clouds.a + clouds.rgb;

    // 3. Add Shadow-Carved Volumetric Crepuscular God-Ray Shafts slicing through notched mountain passes
    vec3 godRays = evalCrepuscularShafts(ro, rd, skySunDir, sceneDepth, jitter);
    color += godRays * (0.45 + 0.55 * clouds.a);

    // Hard NaN/Inf & negative guard (Apple-Metal / WebGL2 HDR bloom safety)
    color = max(color, vec3(0.0));
    if (any(isnan(color)) || any(isinf(color))) {
      color = vec3(0.0);
    }

    gl_FragColor = vec4(color, 1.0);
  }
`;
function buildDolomitesRaymarchScene(scene, library, options = {}) {
const { qualityTier = 0, isSoftwareGl = false } = options || {};
const root = new THREE.Group();
root.name = 'dolomites-alpenglow-zero-polygon-raymarch';
scene.add(root);
const noiseTex = createSeamlessNoiseLUT(256);
const blueNoiseTex = library?.blueNoise || noiseTex;
const triGeo = new THREE.BufferGeometry();
triGeo.setAttribute(
'position',
new THREE.BufferAttribute(new Float32Array([
-1, -1, 0,
3, -1, 0,
-1, 3, 0,
]), 3)
);
let activeBudget = getDolomitesRaymarchBudget(qualityTier, isSoftwareGl);
const uniforms = {
uNoiseTex: { value: noiseTex },
uBlueNoiseTex: { value: blueNoiseTex },
uResolution: { value: new THREE.Vector2(1600, 1200) },
uTime: { value: 3.6 },
uSlowTime: { value: 1.8 },
uAlpenglowBoost: { value: 0.25 },
uCrepuscularBoost: { value: 0.20 },
uCloudBacklight: { value: 0.20 },
uRidgeFlare: { value: 0.0 },
uTwilightWarmth: { value: 0.0 },
uStageRig: { value: 0.0 },
uCamPos: { value: new THREE.Vector3(-1.5, 22.8, 46.0) },
uCamTarget: { value: new THREE.Vector3(2.0, 19.6, -56.0) },
uTanHalfFov: { value: Math.tan((42 * Math.PI) / 360) },
uTintColor: { value: new THREE.Color(0xffffff) },
uTintStrength: { value: 0.0 },
uTerrainSteps: { value: activeBudget.terrainSteps },
uCloudSteps: { value: activeBudget.cloudSteps },
uCrepuscularSteps: { value: activeBudget.crepuscularSteps },
uShadowSteps: { value: activeBudget.shadowSteps },
uStepFactor: { value: activeBudget.stepFactor },
};
const material = new THREE.ShaderMaterial({
uniforms,
vertexShader: DOLOMITES_VERTEX_SHADER,
fragmentShader: DOLOMITES_FRAGMENT_SHADER,
depthWrite: false,
depthTest: false,
toneMapped: false,
});
const fullscreenTriangle = new THREE.Mesh(triGeo, material);
fullscreenTriangle.frustumCulled = false;
fullscreenTriangle.renderOrder = 0;
root.add(fullscreenTriangle);
let lastResolutionW = 1600;
let lastResolutionH = 1200;
return {
root,
scaleTier: SCALE_TIERS.TIER_1_COSMIC,
bgColor: 0x080e22,
vFovDeg: 42,
initialTime: 3.6,
exposure: 1.02,
chromatic: 0.0008,
vignette: 0.22,
grain: 0.010,
anamorphic: 0.08,
anamorphicTint: 0xff8254,
gradeSat: 1.08,
bloom: { threshold: 1.24, strength: 0.30, radius: 0.36 },
cameraConfig: { baseDist: 46.0, heroHalfWidth: 28.0, margin: 1.08, minFactor: 0.92, maxFactor: 1.32 },
update({
ballistics: b,
camera,
adaptiveDist,
yaw,
pitch,
stageRig,
qualityTier: liveTier,
colorTintHex,
colorTintStrength,
resolutionWidth,
resolutionHeight,
}) {
const tier = Number.isFinite(liveTier) ? liveTier : qualityTier;
activeBudget = getDolomitesRaymarchBudget(tier, isSoftwareGl);
uniforms.uTerrainSteps.value = activeBudget.terrainSteps;
uniforms.uCloudSteps.value = activeBudget.cloudSteps;
uniforms.uCrepuscularSteps.value = activeBudget.crepuscularSteps;
uniforms.uShadowSteps.value = activeBudget.shadowSteps;
uniforms.uStepFactor.value = activeBudget.stepFactor;
if (resolutionWidth > 0 && resolutionHeight > 0) {
lastResolutionW = resolutionWidth;
lastResolutionH = resolutionHeight;
uniforms.uResolution.value.set(resolutionWidth, resolutionHeight);
}
const drive = computeDolomitesAudioDrive(b, stageRig);
uniforms.uTime.value = b.time;
uniforms.uSlowTime.value = b.slowTime;
uniforms.uAlpenglowBoost.value = drive.alpenglowBoost;
uniforms.uCrepuscularBoost.value = drive.crepuscularBoost;
uniforms.uCloudBacklight.value = drive.cloudBacklight;
uniforms.uRidgeFlare.value = drive.ridgeFlare;
uniforms.uTwilightWarmth.value = drive.twilightWarmth;
uniforms.uStageRig.value = Number(stageRig) || 0;
if (colorTintHex && colorTintStrength > 0.001) {
uniforms.uTintColor.value.set(colorTintHex);
uniforms.uTintStrength.value = Math.max(0.0, Math.min(0.84, colorTintStrength));
} else {
uniforms.uTintColor.value.setHex(0xffffff);
uniforms.uTintStrength.value = 0.0;
}
const camX = -1.5 + Math.sin(b.slowTime * 0.07) * 2.4 + yaw * 11.5 + (b.tremorX || 0) * 0.9;
const camY = Math.max(16.0, 22.8 + Math.cos(b.slowTime * 0.06) * 0.45 + pitch * 3.8);
const camZ = 46.0 + (adaptiveDist - 46.0) * 0.46;
const targetX = 2.0 + yaw * 4.5;
const targetY = 19.6 + pitch * 6.0;
const targetZ = -56.0;
uniforms.uCamPos.value.set(camX, camY, camZ);
uniforms.uCamTarget.value.set(targetX, targetY, targetZ);
uniforms.uTanHalfFov.value = Math.tan(((camera?.fov || 42) * Math.PI) / 360);
if (camera) {
camera.position.set(camX, camY, camZ);
camera.lookAt(targetX, targetY, targetZ);
}
return {
shockCenterX: 0.5,
shockCenterY: 0.56,
shockRadius: 0.0,
shockStrength: 0.0,
heatShimmer: 0.0,
godRayStrength: 0.0,
};
},
getSceneMetrics() {
return {
pipeline: 'zero-polygon-glsl-raymarch',
polygonMeshes: 0,
fullscreenTriangles: 1,
qualityTier: activeBudget.qualityTier,
terrainSteps: activeBudget.terrainSteps,
binaryRefineSteps: activeBudget.binaryRefineSteps,
cloudSteps: activeBudget.cloudSteps,
crepuscularSteps: activeBudget.crepuscularSteps,
shadowSteps: activeBudget.shadowSteps,
stepFactor: activeBudget.stepFactor,
resolution: [lastResolutionW, lastResolutionH],
};
},
dispose() {
scene.remove(root);
triGeo.dispose();
material.dispose();
noiseTex.dispose();
},
};
}

return { DOLOMITES_MAX_STEP_FACTOR, DOLOMITES_VERTEX_SHADER, DOLOMITES_FRAGMENT_SHADER, getDolomitesRaymarchBudget, computeDolomitesAudioDrive, buildDolomitesRaymarchScene };
})();
if(!__mods["cinema-sahara-raymarch.js"])__mods["cinema-sahara-raymarch.js"]=(function(){
const THREE = __mods["../../node_modules/three/build/three.module.js"];
const { SCALE_TIERS } = __mods["audio-ballistics.js"];
const SAHARA_MAX_STEP_FACTOR = 0.45;
function getSaharaRaymarchBudget(qualityTier = 0, isSoftwareGl = false) {
if (isSoftwareGl) {
return {
qualityTier: Math.max(0, Math.min(3, Math.round(Number(qualityTier) || 0))),
terrainSteps: 128,
binaryRefineSteps: 6,
veilSteps: 24,
shadowSteps: 20,
stepFactor: 0.42,
};
}
const tier = Math.max(0, Math.min(3, Math.round(Number(qualityTier) || 0)));
const table = [
{ qualityTier: 0, terrainSteps: 148, binaryRefineSteps: 6, veilSteps: 32, shadowSteps: 28, stepFactor: 0.40 },
{ qualityTier: 1, terrainSteps: 132, binaryRefineSteps: 6, veilSteps: 28, shadowSteps: 24, stepFactor: 0.42 },
{ qualityTier: 2, terrainSteps: 118, binaryRefineSteps: 6, veilSteps: 24, shadowSteps: 20, stepFactor: 0.44 },
{ qualityTier: 3, terrainSteps: 104, binaryRefineSteps: 6, veilSteps: 20, shadowSteps: 18, stepFactor: 0.45 },
];
return table[tier];
}
function clampRange(v, lo, hi) {
if (!Number.isFinite(v)) return lo;
return v < lo ? lo : (v > hi ? hi : v);
}
function computeSaharaAudioDrive(ballistics = {}, stageRig = 0) {
const rig = Number(stageRig) || 0;
const rigMul = rig === 2 ? 1.22 : rig === 1 ? 1.12 : rig === 3 ? 0.64 : 1.0;
const subBass = clampRange(ballistics.subBass ?? ballistics.bass ?? 0, 0, 1.5);
const bass = clampRange(ballistics.bass ?? subBass, 0, 1.5);
const mid = clampRange(ballistics.mid ?? 0, 0, 1.5);
const high = clampRange(ballistics.high ?? 0, 0, 1.5);
const energy = clampRange(ballistics.energy ?? (bass * 0.55 + mid * 0.30 + high * 0.15), 0, 1.5);
const incand = clampRange(ballistics.incandescence ?? (0.16 + subBass * 0.52 + energy * 0.32), 0, 1.5);
const flux = clampRange(ballistics.spectralFlux ?? 0, 0, 1.5);
const centroid = clampRange(ballistics.spectralCentroid ?? 0.38, 0, 1.0);
const idleBlend = clampRange(ballistics.idleBlend ?? (energy < 0.025 ? 1.0 : 0.0), 0, 1.0);
const activeWeight = clampRange(1.0 - idleBlend * 0.92, 0.08, 1.0);
const swellCore = clampRange((subBass * 0.56 + bass * 0.24 + energy * 0.20) * activeWeight, 0, 1.35);
const sunGlowBoost = clampRange(
(swellCore * 0.90 + Math.max(0, incand - 0.16) * 0.44) * rigMul,
0,
1.45
);
const veilBoost = clampRange(
(swellCore * 0.94 + mid * 0.26 * activeWeight + flux * 0.28) * rigMul,
0,
1.45
);
const gustBoost = clampRange(
(flux * 0.92 + Math.max(0, bass - 0.28) * 0.36) * activeWeight * rigMul,
0,
1.30
);
const glintBoost = clampRange(
(high * 0.62 + flux * 0.54 + mid * 0.20) * activeWeight * rigMul,
0,
1.35
);
const heatWarmth = clampRange((centroid - 0.38) * 0.70 * activeWeight + swellCore * 0.16, -0.24, 0.42);
return {
sunGlowBoost,
veilBoost,
gustBoost,
glintBoost,
heatWarmth,
activeWeight,
rigMul,
idleBlend,
};
}
function createSeamlessNoiseLUT(size = 256) {
const data = new Uint8Array(size * size * 4);
let seed = 0x5a7e91d3;
const nextRand = () => {
seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
return seed >>> 24;
};
for (let i = 0; i < size * size; i++) {
const idx = i * 4;
data[idx] = nextRand();
data[idx + 1] = nextRand();
data[idx + 2] = nextRand();
data[idx + 3] = nextRand();
}
for (let y = 0; y < size; y++) {
for (let x = 0; x < size; x++) {
const x2 = (x + 37) & (size - 1);
const y2 = (y + 17) & (size - 1);
data[(y * size + x) * 4 + 1] = data[(y2 * size + x2) * 4];
const x3 = (x + 91) & (size - 1);
const y3 = (y + 53) & (size - 1);
data[(y * size + x) * 4 + 3] = data[(y3 * size + x3) * 4 + 2];
}
}
const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
tex.wrapS = THREE.RepeatWrapping;
tex.wrapT = THREE.RepeatWrapping;
tex.magFilter = THREE.LinearFilter;
tex.minFilter = THREE.LinearFilter;
tex.generateMipmaps = false;
tex.needsUpdate = true;
return tex;
}
const SAHARA_VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;
const SAHARA_FRAGMENT_SHADER = `
  precision highp float;

  varying vec2 vUv;

  uniform sampler2D uNoiseTex;
  uniform sampler2D uBlueNoiseTex;
  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uSlowTime;
  uniform float uSunGlowBoost;
  uniform float uVeilBoost;
  uniform float uGustBoost;
  uniform float uGlintBoost;
  uniform float uHeatWarmth;
  uniform float uStageRig;
  uniform vec3 uCamPos;
  uniform vec3 uCamTarget;
  uniform float uTanHalfFov;
  uniform vec3 uTintColor;
  uniform float uTintStrength;
  uniform float uTerrainSteps;
  uniform float uVeilSteps;
  uniform float uShadowSteps;
  uniform float uStepFactor;

  const float PI = 3.14159265359;
  const float MAX_DIST = 260.0;
  const mat2 ROT_OCT = mat2(0.80, -0.60, 0.60, 0.80);

  // ---------------- SAFE MATH & HARDWARE LUT NOISE ----------------
  float safePow(float x, float y) {
    return pow(max(x, 1e-5), y);
  }

  vec3 safeNorm(vec3 v) {
    float l2 = dot(v, v);
    return l2 > 1e-10 ? v * inversesqrt(l2) : vec3(0.0, 1.0, 0.0);
  }

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  // Blue-noise + Interleaved Gradient Noise jitter for silky banding-free volumetric veils
  float sampleBlueJitter(vec2 fragCoord) {
    float bn = texture2D(uBlueNoiseTex, (fragCoord + vec2(19.0, 37.0)) / 64.0).r;
    float ign = fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
    return fract(mix(ign, bn, 0.65));
  }

  float vnoise2(vec2 x) {
    vec2 i = floor(x);
    vec2 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (i + f + 0.5) / 256.0;
    return texture2D(uNoiseTex, uv).r;
  }

  float vnoise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (i.xy + vec2(37.0, 17.0) * i.z) + f.xy;
    vec2 rg = texture2D(uNoiseTex, (uv + 0.5) / 256.0).rg;
    return mix(rg.x, rg.y, f.z);
  }

  float fbm2(vec2 p) {
    float s = 0.0;
    float a = 0.52;
    for (int i = 0; i < 3; i++) {
      s += vnoise2(p) * a;
      p = ROT_OCT * p * 2.03 + vec2(7.1, 3.7);
      a *= 0.48;
    }
    return s;
  }

  // Smooth C1 maximum for natural sweeping dune saddle intersections
  float smax(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.0) / max(k, 1e-4);
    return max(a, b) + h * h * k * 0.25;
  }

  // Henyey-Greenstein phase function (g = 0.80 for incandescent backlit Saharan sand veils!)
  float hgPhase(float cosTheta, float g) {
    float g2 = g * g;
    float denom = max(1.0 + g2 - 2.0 * g * cosTheta, 0.032);
    return (1.0 - g2) / (4.0 * PI * denom * sqrt(denom));
  }

  // ---------------- COLOR TRAY HARMONIZATION ----------------
  vec3 tintSahara(vec3 col, float weight) {
    if (uTintStrength <= 0.001) return col;
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    vec3 tinted = mix(vec3(lum), uTintColor * (lum * 1.46 + 0.02), 0.88);
    return mix(col, tinted, clamp(uTintStrength * weight, 0.0, 0.84));
  }

  // ---------------- UNIFIED GOLDEN-HOUR SUN & PREVAILING WIND ----------------
  // Low side-raking golden-hour sun positioned perpendicular to the sweeping S-curved dune crests:
  // Right windward slopes blaze in molten honey-amber while steep ~32-deg left leeward slip-faces
  // plunge into velvety burnt-umber / deep violet-slate shadow!
  vec3 getSunDir() {
    float elev = 0.148 + uHeatWarmth * 0.012;
    return safeNorm(vec3(0.84, elev, -0.52));
  }

  // Visible low desert sun azimuth tucked cleanly inside the 4:3 upper-right golden-third
  // (keeps 4:3 and 21:9/32:9 framing balanced without blowing out the right ultrawide edge!)
  vec3 getSkySunDir() {
    float elev = 0.118 + uHeatWarmth * 0.010;
    return safeNorm(vec3(0.38, elev, -0.917));
  }

  // Prevailing Saharan wind blows from right-back (+X, -Z) across razor crests toward left-front (-X, +Z)
  vec2 getWindDir() {
    return normalize(vec2(-0.92, 0.39));
  }

  // ---------------- A. ASYMMETRIC WIND-CARVED BARCHAN & STAR DUNE HEIGHTFIELD ----------------
  // Asymmetric razor-crested barchan dune wave profile:
  //   - Sharp wind-sheared crest: 1.0 - pow(abs(sin(phase)), 0.72)
  //   - Asymmetric phase skew gives a gentle convex windward ramp facing the wind & sun (+X)
  //     and a steep ~32-degree concave avalanche leeward slip-face (-X) dropping into deep shadow!
  float barchanWave(float phase, float skewAmt, out float crestProx) {
    float skewed = phase + skewAmt * sin(phase * 2.0 - 0.30);
    float s = sin(skewed);
    float ridge = 1.0 - safePow(sqrt(s * s + 0.00030), 0.72);
    crestProx = exp(-s * s * 22.0);
    return clamp(ridge, 0.0, 1.0);
  }

  // Sculpted monumental asymmetric S-curved barchan spine:
  //   dx > 0 -> gradual sunlit convex windward slope (~13-16 deg)
  //   dx < 0 -> steep concave shadowed ~32-deg leeward slip-face
  float heroBarchanSpine(vec2 p, float xCenter, float windwardW, float leewardW, float peakH, out float crestProx) {
    float dx = p.x - xCenter;
    float w = dx >= 0.0 ? windwardW : leewardW;
    float u = dx / w;
    float absU = sqrt(u * u + 0.00035);
    float shape = max(0.0, 1.0 - safePow(absU, 0.76)) * exp(-u * u * 0.46);
    if (dx >= 0.0) {
      shape += 0.09 * exp(-u * u * 1.35) * smoothstep(0.0, 0.42, u);
    }
    crestProx = exp(-u * u * 24.0);
    return shape * peakH;
  }

  // Evaluates the full Saharan erg heightfield and returns:
  //   x = terrain height (world meters)
  //   y = razor crest proximity [0..1] (strictly concentrates blowing sand veils on sharp ridges!)
  vec2 evalDuneField(vec2 p) {
    float macroWarp = (vnoise2(p * 0.014 + vec2(2.7, 5.4)) - 0.5) * 4.2;

    // 1. MONUMENTAL FOREGROUND HERO S-CURVE DUNE SPINE (Classic Lawrence of Arabia / Dune leading line!)
    //    Sweeps right through the heart of 4:3: enters lower-center-right, curves gracefully left-center,
    //    then bends back right across midground — dividing luminous rippled gold (+X) from deep shadow slip-face (-X)!
    float heroCenter = 4.2 + sin(p.y * 0.056 + 0.65) * 11.2 + cos(p.y * 0.028 - 0.3) * 4.5 + macroWarp * 0.55;
    float heroSpan = exp(-safePow((p.y + 8.0) / 52.0, 2.0));
    float heroUndul = 0.84 + 0.16 * sin(p.y * 0.048 + 0.8);
    float heroCrestProx = 0.0;
    float heroH = heroBarchanSpine(
      p,
      heroCenter,
      24.0,   // sunlit convex windward ramp (+X)
      10.8,   // steep ~32-degree shadowed leeward slip-face (-X)
      14.2 * heroSpan * heroUndul,
      heroCrestProx
    );
    heroCrestProx *= smoothstep(0.22, 0.72, heroSpan);

    // 2. Left-Midground Sculpted Barchan Crescent Framing the Shadowed Trough
    float leftCenter = -27.0 + sin(p.y * 0.046 - 0.95) * 14.5 + cos(p.y * 0.024) * 5.2 + macroWarp * 0.65;
    float leftSpan = exp(-safePow((p.y + 38.0) / 66.0, 2.0));
    float leftCrestProx = 0.0;
    float leftH = heroBarchanSpine(
      p,
      leftCenter,
      25.5,
      11.5,
      18.6 * leftSpan * (0.82 + 0.18 * cos(p.y * 0.042 + 0.4)),
      leftCrestProx
    );
    leftCrestProx *= smoothstep(0.24, 0.72, leftSpan);

    // 3. Center-Right Sweeping Star-Dune Cathedral Ridge (Midground Hero Silhouette!)
    float midRightCenter = 24.0 + cos(p.y * 0.044 + 0.55) * 14.0 + sin(p.y * 0.022) * 5.8 - macroWarp * 0.55;
    float midRightSpan = exp(-safePow((p.y + 52.0) / 68.0, 2.0));
    float midRightCrestProx = 0.0;
    float midRightH = heroBarchanSpine(
      p,
      midRightCenter,
      27.0,
      12.2,
      19.8 * midRightSpan * (0.84 + 0.16 * sin(p.y * 0.038 - 0.6)),
      midRightCrestProx
    );
    midRightCrestProx *= smoothstep(0.24, 0.72, midRightSpan);

    // 4. Outer Ultrawide Flanks (21:9 & 32:9 endless sweeping barchan ocean!)
    float farLeftCenter = -66.0 + sin(p.y * 0.038 + 0.8) * 18.0;
    float farLeftCrestProx = 0.0;
    float farLeftH = heroBarchanSpine(p, farLeftCenter, 28.0, 13.0, 20.5 * exp(-safePow((p.y + 62.0) / 80.0, 2.0)), farLeftCrestProx);

    float farRightCenter = 66.0 + cos(p.y * 0.036 - 0.5) * 18.0;
    float farRightCrestProx = 0.0;
    float farRightH = heroBarchanSpine(p, farRightCenter, 28.0, 13.0, 20.0 * exp(-safePow((p.y + 64.0) / 80.0, 2.0)), farRightCrestProx);

    // 5. Layered Receding Multi-Scale Erg Dune Sea (6+ Organic Undulating Star-Dune Horizons — ZERO flat line!)
    float domainWarp = (fbm2(p * 0.010 + vec2(4.7, 9.2)) - 0.5) * 4.6;
    // Sweeping diagonal S-curved transverse erg wave family
    vec2 ergCoord1 = vec2(p.x * 0.58 - p.y * 0.815, p.x * 0.815 + p.y * 0.58);
    float sBend1 = sin(ergCoord1.y * 0.032 + 0.7) * 2.15 + domainWarp * 0.75;
    float phase1 = ergCoord1.x * 0.062 + sBend1;
    float c1 = 0.0;
    float wave1 = barchanWave(phase1, 0.36, c1);

    // Intersecting Saharan star-dune ridge family (sculpts pyramidal dune summits & curved horizon peaks!)
    vec2 ergCoord2 = vec2(p.x * 0.88 + p.y * 0.475, -p.x * 0.475 + p.y * 0.88);
    float sBend2 = cos(ergCoord2.y * 0.026 - 0.4) * 2.05 + domainWarp * 0.62;
    float phase2 = ergCoord2.x * 0.052 + sBend2;
    float c2 = 0.0;
    float wave2 = barchanWave(phase2, 0.34, c2);

    // Organic height variation across distant dunes so horizon skyline undulates dramatically (NEVER ruler-flat!)
    float duneScaleVar = 0.58 + 0.78 * vnoise2(p * 0.0085 + vec2(1.4, 6.8));
    float ergGrow = 1.0 - smoothstep(-28.0, 14.0, p.y);
    float outerWings = smoothstep(24.0, 70.0, abs(p.x));
    float ergAmp = mix(3.4, 17.5, clamp(ergGrow + outerWings * 0.55, 0.0, 1.0)) * duneScaleVar;

    // Gentle grand erg dome toward far distance (modulated by duneScaleVar so peaks rise organically!)
    float farTierRise = (1.0 - smoothstep(-175.0, -32.0, p.y)) * (4.5 + 7.5 * duneScaleVar);
    float ergH = smax(wave1 * ergAmp, wave2 * (ergAmp * 0.88), 1.65) + farTierRise;
    float ergCrest = max(c1 * step(wave2 * 0.88, wave1 + 0.10), c2 * step(wave1, wave2 * 0.88 + 0.10))
                   * clamp(ergGrow + outerWings * 0.45, 0.12, 1.0);

    // 6. Smooth-Max Union of Hero Spines + Receding Infinite Star-Dune Sea
    float h = smax(heroH, leftH, 1.8);
    h = smax(h, midRightH, 2.0);
    h = smax(h, farLeftH, 2.2);
    h = smax(h, farRightH, 2.2);
    h = smax(h, ergH, 2.4);

    float megaUndul = (vnoise2(p * 0.008 + vec2(11.3, 4.2)) - 0.5) * 2.6;
    h += megaUndul;

    // Sharp razor-crest mask strictly along the winning visible dune spines
    float crest = max(
      heroCrestProx * smoothstep(h - 1.1, h + 0.05, heroH + megaUndul),
      max(
        leftCrestProx * smoothstep(h - 1.2, h + 0.05, leftH + megaUndul),
        max(
          midRightCrestProx * smoothstep(h - 1.2, h + 0.05, midRightH + megaUndul),
          ergCrest * smoothstep(h - 1.4, h + 0.05, ergH + megaUndul) * 0.72
        )
      )
    );

    return vec2(h, clamp(crest, 0.0, 1.0));
  }

  float duneHeight(vec2 p) {
    return evalDuneField(p).x;
  }

  // World-space pixel-footprint finite-difference normal (silky slopes + razor S-curved crest line!)
  vec3 calcDuneNormal(vec3 p, float t, float pixelFootprintRad) {
    float worldFootprint = t * pixelFootprintRad;
    float eps = max(0.006, worldFootprint * 0.85);
    float hL = duneHeight(p.xz - vec2(eps, 0.0));
    float hR = duneHeight(p.xz + vec2(eps, 0.0));
    float hD = duneHeight(p.xz - vec2(0.0, eps));
    float hU = duneHeight(p.xz + vec2(0.0, eps));
    return safeNorm(vec3(hL - hR, 2.0 * eps, hD - hU));
  }

  // ---------------- B. WIND-RIPPLE MICRO-NORMALS & QUARTZ SPARKLE ----------------
  // Delicate wind-perpendicular aeolian ripples strictly on sunlit windward slopes,
  // suppressed on smooth avalanche leeward slip-faces & filtered by world-space pixel footprint!
  vec3 applyAeolianRipples(vec3 p, vec3 geoN, float t, float pixelFootprintRad, out float windwardMask, out float rippleCrest) {
    vec2 windDir = getWindDir();
    float faceIntoWind = dot(safeNorm(vec3(geoN.x, 0.0, geoN.z) + vec3(1e-4, 0.0, 0.0)), vec3(-windDir.x, 0.0, -windDir.y));
    float slopeAmt = 1.0 - clamp(geoN.y, 0.0, 1.0);
    // Steep leeward avalanche slip-faces (-X) stay velvety smooth; sunlit windward ramps carry delicate ripples!
    float isSlipFace = smoothstep(0.10, 0.30, slopeAmt) * smoothstep(-0.05, 0.30, -faceIntoWind);
    windwardMask = clamp(1.0 - isSlipFace, 0.0, 1.0);

    float worldFootprint = t * pixelFootprintRad;
    // Strict pixel-footprint Nyquist attenuation (ZERO moire shimmer at mid/far distances!)
    float nyq1 = smoothstep(worldFootprint * 2.4, worldFootprint * 8.5, 0.42);
    float nyq2 = smoothstep(worldFootprint * 2.4, worldFootprint * 8.5, 0.22);
    float distFade = 1.0 - smoothstep(24.0, 76.0, t);
    float atten = windwardMask * distFade;
    rippleCrest = 0.0;
    if (atten * nyq1 < 0.004) return geoN;

    vec2 windPerp = vec2(-windDir.y, windDir.x);
    vec2 ruv = vec2(dot(p.xz, windDir), dot(p.xz, windPerp));

    // Organic wind-ripple domain warp creates natural branching sand-ripple forks & delicate sinuosity
    float warp1 = (vnoise2(p.xz * 0.30 + vec2(3.1, 7.4)) - 0.5) * 1.65;
    float warp2 = (vnoise2(p.xz * 0.85 + vec2(11.2, 2.9)) - 0.5) * 0.48;

    // Tactile refined aeolian ripple train (~0.40m wavelength, realistic asymmetric leeward micro-step!)
    float ph1 = ruv.x * 15.2 + warp1 * 2.6 + warp2 * 1.1 + sin(ruv.y * 0.95) * 0.7;
    float r1 = sin(ph1 + 0.32 * sin(ph1));
    float dr1 = cos(ph1 + 0.32 * sin(ph1)) * (1.0 + 0.32 * cos(ph1));

    // Fine foreground micro-ripple harmonic (~0.20m wavelength)
    float ph2 = ruv.x * 30.5 - warp1 * 1.8 + warp2 * 2.4;
    float dr2 = cos(ph2 + 0.24 * sin(ph2)) * (1.0 + 0.24 * cos(ph2));

    float patchVar = 0.62 + 0.38 * vnoise2(p.xz * 0.16 + vec2(5.2, 1.8));
    float slopeGrad = (dr1 * 0.135 * nyq1 + dr2 * 0.055 * nyq2) * atten * patchVar;
    rippleCrest = clamp(0.5 + 0.5 * r1, 0.0, 1.0) * atten * nyq1;

    vec3 rippleTilt = vec3(windDir.x, 0.0, windDir.y) * slopeGrad;
    vec3 tTilt = rippleTilt - geoN * dot(rippleTilt, geoN);
    return safeNorm(geoN + tTilt);
  }

  // Physically plausible stochastic GGX silica quartz micro-facet glints
  // Tiny sparkling sunlit quartz grains along grazing angles without coarse TV static!
  vec3 evalQuartzGlints(vec3 p, vec3 N, vec3 V, vec3 L, float shadow, float t, float pixelFootprintRad) {
    float worldFootprint = t * pixelFootprintRad;
    float distGate = (1.0 - smoothstep(16.0, 62.0, t)) * smoothstep(0.32, 0.82, shadow);
    if (distGate < 0.01) return vec3(0.0);

    vec3 H = safeNorm(L + V);
    float NoH = max(dot(N, H), 0.0);
    if (NoH < 0.28) return vec3(0.0);

    // Fine sub-pixel silica grain cell grid smoothly adapted to camera distance
    float cellScale = mix(14.0, 5.5, smoothstep(5.0, 42.0, t));
    vec2 cellId = floor(p.xz * cellScale);
    vec2 cellF = fract(p.xz * cellScale) - 0.5;
    vec2 rnd = hash22(cellId);

    float crystalMask = smoothstep(0.78, 0.97, rnd.x);
    if (crystalMask < 0.01) return vec3(0.0);

    vec2 jitterOff = (hash22(cellId + 37.2) - 0.5) * 0.56;
    float grainDisk = 1.0 - smoothstep(0.06, 0.30, length(cellF - jitterOff));

    vec2 tilt = (hash22(cellId + 91.7) - 0.5) * 0.58;
    vec3 facetN = safeNorm(N + vec3(tilt.x, 0.0, tilt.y));

    float mNoH = max(dot(facetN, H), 0.0);
    float alpha = 0.048;
    float a2 = alpha * alpha;
    float denom = mNoH * mNoH * (a2 - 1.0) + 1.0;
    float ggx = a2 / max(PI * denom * denom, 1e-4);

    float gustWave = 0.68 + 0.32 * sin(uTime * 2.8 + rnd.y * 42.0 - p.x * 0.18);
    float glintVal = clamp(ggx * 0.016, 0.0, 2.6) * crystalMask * grainDisk * distGate * gustWave;
    float nyqFade = smoothstep(worldFootprint * 1.4, worldFootprint * 4.5, 0.16);

    vec3 glintCol = tintSahara(vec3(3.10, 2.30, 1.32), 0.52);
    return glintCol * glintVal * (0.55 + uGlintBoost * 1.15) * (0.42 + 0.58 * nyqFade);
  }

  // Oren-Nayar powdery rough mineral diffuse (sand reads as soft matte grains, NEVER plastic!)
  float orenNayarDiffuse(vec3 N, vec3 V, vec3 L, float roughness) {
    float NdotL = max(dot(N, L), 0.0);
    float NdotV = max(dot(N, V), 0.0);
    if (NdotL <= 0.0) return 0.0;

    float s2 = roughness * roughness;
    float A = 1.0 - 0.5 * (s2 / (s2 + 0.33));
    float B = 0.45 * (s2 / (s2 + 0.09));

    vec3 lProj = L - N * NdotL;
    vec3 vProj = V - N * NdotV;
    float cosPhi = 0.0;
    float lLen2 = dot(lProj, lProj);
    float vLen2 = dot(vProj, vProj);
    if (lLen2 > 1e-6 && vLen2 > 1e-6) {
      cosPhi = max(0.0, dot(lProj, vProj) * inversesqrt(lLen2 * vLen2));
    }

    float sinAlpha = sqrt(max(0.0, 1.0 - min(NdotL, NdotV) * min(NdotL, NdotV)));
    float tanBeta = sqrt(max(0.0, 1.0 - max(NdotL, NdotV) * max(NdotL, NdotV))) / max(max(NdotL, NdotV), 0.05);
    return NdotL * (A + B * cosPhi * sinAlpha * tanBeta);
  }

  // ---------------- C. RAYMARCHED SOFT TERRAIN SHADOWS ----------------
  float calcSoftShadow(vec3 ro, vec3 rd, float maxT) {
    float res = 1.0;
    float t = 0.28;
    int maxSteps = int(uShadowSteps);
    for (int i = 0; i < 28; i++) {
      if (i >= maxSteps || t > maxT) break;
      vec3 p = ro + rd * t;
      if (p.y > 46.0 && rd.y > 0.0) break;
      float h = p.y - duneHeight(p.xz);
      if (h < 0.012) return 0.015;
      // Razor-crisp desert sunset chiaroscuro penumbra off S-curved dune spines!
      res = min(res, 14.0 * h / t);
      t += clamp(h * 0.44, 0.24, 5.2);
    }
    return clamp(res, 0.015, 1.0);
  }

  // ---------------- D. GOLDEN-HOUR SAHARAN SKY & SUN DISC ----------------
  vec3 evalSaharaSky(vec3 rd, vec3 skySunDir) {
    float up = clamp(rd.y, 0.0, 1.0);
    float sunDot = clamp(dot(rd, skySunDir), -1.0, 1.0);
    float warmShift = uHeatWarmth;

    // Dramatic Lawrence of Arabia / Dune golden-hour twilight gradient:
    // Deep royal indigo-slate zenith -> dusty plum-rose mid -> warm burnt-apricot Saharan horizon (ZERO whiteout!)
    vec3 zenithCol = vec3(0.018, 0.042, 0.125) + vec3(0.010, 0.004, -0.008) * warmShift;
    vec3 midSkyCol = vec3(0.145, 0.115, 0.195) + vec3(0.032, 0.012, -0.016) * warmShift;
    vec3 horizonCool = vec3(0.32, 0.16, 0.15);
    vec3 horizonWarm = tintSahara(vec3(0.84, 0.36, 0.14), 0.56);

    float sunAz = smoothstep(-0.30, 0.94, sunDot);
    vec3 horizonCol = mix(horizonCool, horizonWarm, sunAz * 0.78 + 0.14);

    vec3 sky = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.22, up));
    sky = mix(sky, zenithCol, smoothstep(0.16, 0.66, up));

    // Bounded golden Mie sunset aureole (never blows out 21:9/32:9 right edge!)
    float mieBroad = hgPhase(sunDot, 0.62) * 0.14;
    float mieTight = hgPhase(sunDot, 0.86) * 0.07;
    vec3 mieCol = tintSahara(vec3(1.32, 0.56, 0.20), 0.64);
    float audioSun = 0.82 + uSunGlowBoost * 0.44;
    sky += mieCol * (mieBroad + mieTight) * audioSun * (1.0 - smoothstep(0.20, 0.62, up));
    // Soft shoulder keeps atmospheric sky rich amber-violet even on ultrawide
    sky = sky / (1.0 + sky * 0.26);

    // Iconic molten golden-hour desert sun disc hovering above the distant dune horizon
    float sunAngular = acos(clamp(sunDot, -1.0, 1.0));
    float sunDisc = 1.0 - smoothstep(0.018, 0.028, sunAngular);
    float sunCorona = exp(-sunAngular * 18.0) * 0.48;
    vec3 sunCoreCol = tintSahara(vec3(2.85, 1.65, 0.72), 0.45);
    sky += sunCoreCol * (sunDisc * 1.95 + sunCorona) * (0.78 + uSunGlowBoost * 0.72) * smoothstep(-0.01, 0.025, rd.y);

    // Subtle high desert cirrus dust wisps catching warm gold afterglow
    if (rd.y > 0.03) {
      vec2 duv = rd.xz / (rd.y + 0.26) * 1.25 + vec2(-uSlowTime * 0.012, uSlowTime * 0.004);
      float w1 = vnoise2(duv * vec2(1.2, 3.8));
      float w2 = vnoise2(duv * vec2(2.8, 7.6) + vec2(3.4, 8.1));
      float wisp = smoothstep(0.58, 0.88, w1 * 0.60 + w2 * 0.40) * smoothstep(0.04, 0.18, rd.y) * (1.0 - smoothstep(0.34, 0.74, rd.y));
      vec3 wispCol = tintSahara(vec3(0.92, 0.42, 0.20), 0.58) * (0.82 + uSunGlowBoost * 0.26);
      sky = mix(sky, wispCol, wisp * 0.30);
    }

    return max(sky, vec3(0.0));
  }

  // ---------------- E. VOLUMETRIC WIND-SHEARED BLOWING SAND VEILS (CREST PLUMES) ----------------
  // Silky, dither-free 3D raymarched saltation plumes strictly shearing off razor dune crests!
  // Uses cohesive wind-aligned laminar curl-streamlines + dual-midpoint vertical sampling so
  // plumes read as gossamer golden-peach ribbons curling off sharp ridges into dark slip-faces
  // with ZERO screen-door stippling or blocky noise!
  float evalSandVeilDensity(vec3 p, vec2 windDir, out float heightAbove) {
    vec2 fieldHere = evalDuneField(p.xz);
    heightAbove = p.y - fieldHere.x;
    if (heightAbove < -0.4 || heightAbove > 4.8) return 0.0;

    // Upwind ridge probes: sand lifts STRICTLY off sharp razor crests (pow(crest, 2.0))
    // and streams downwind (leeward -X) in arching aerodynamic ribbons over the shadowed slip-face!
    vec2 upwind1 = evalDuneField(p.xz - windDir * 3.4);
    vec2 upwind2 = evalDuneField(p.xz - windDir * 7.6);
    vec2 upwind3 = evalDuneField(p.xz - windDir * 12.2);

    float c0 = fieldHere.y * fieldHere.y;
    float c1 = upwind1.y * upwind1.y;
    float c2 = upwind2.y * upwind2.y;
    float c3 = upwind3.y * upwind3.y;

    float h0 = max(heightAbove, 0.0);
    float h1 = p.y - (upwind1.x + 0.18);
    float h2 = p.y - (upwind2.x - 0.35);
    float h3 = p.y - (upwind3.x - 1.15);

    float launch = c0 * exp(-h0 * 1.15) * smoothstep(-0.20, 0.18, heightAbove);
    float ribbon1 = c1 * exp(-h1 * h1 * 0.58) * smoothstep(-0.25, 0.35, heightAbove) * 0.95;
    float ribbon2 = c2 * exp(-h2 * h2 * 0.36) * smoothstep(0.0, 0.95, heightAbove) * 0.72;
    float ribbon3 = c3 * exp(-h3 * h3 * 0.24) * smoothstep(0.2, 1.4, heightAbove) * 0.44;

    float crestEnv = max(max(launch, ribbon1), max(ribbon2, ribbon3));
    if (crestEnv < 0.02) return 0.0;

    // Smooth laminar wind-sheared streamlines stretched strongly along windDir (silky ribbons, ZERO blocks!)
    vec2 windPerp = vec2(-windDir.y, windDir.x);
    float gustSpeed = 4.6 + uGustBoost * 3.4;
    vec3 flowPos = vec3(
      dot(p.xz, windDir) * 0.068 - uTime * gustSpeed * 0.14,
      p.y * 0.36 + sin(dot(p.xz, windDir) * 0.16 - uTime * 1.3) * 0.28,
      dot(p.xz, windPerp) * 0.19
    );

    float curlW = vnoise3(flowPos * 0.72 + vec3(2.4, 5.1, 8.7));
    vec3 q = flowPos + vec3(curlW * 0.68, (curlW - 0.5) * 0.48, (curlW - 0.5) * 0.72);

    float s1 = vnoise3(q);
    float s2 = vnoise3(q * vec3(1.9, 2.2, 2.1) + vec3(7.3, 1.9, 4.6));
    float fbm = s1 * 0.64 + s2 * 0.36;

    // Sweeping Spectral Flux wind-shear gusts rolling across the crests
    float gustWave = 0.65 + 0.35 * sin(dot(p.xz, windDir) * 0.075 - uTime * 2.2 + curlW * 2.2);
    float gustMod = mix(1.0, 0.72 + 0.76 * gustWave, clamp(0.24 + uGustBoost * 0.68, 0.0, 1.0));

    float wisp = smoothstep(0.32, 0.78, fbm) * gustMod;
    return crestEnv * wisp * (0.24 + uVeilBoost * 0.44);
  }

  // Returns vec4(scatteredVeilRGB, transmittance) — smooth, banding-free, zero-stipple crest veils!
  vec4 marchBlowingSandVeils(vec3 ro, vec3 rd, vec3 sunDir, vec3 skySunDir, float maxRayDist, float jitter) {
    float tStart = 6.0;
    float tEnd = min(maxRayDist, 108.0);
    if (tEnd <= tStart + 1.0) return vec4(0.0, 0.0, 0.0, 1.0);
    if (rd.y > 0.22) return vec4(0.0, 0.0, 0.0, 1.0);

    int steps = int(uVeilSteps);
    float invSteps = 1.0 / float(steps);
    vec2 windDir = getWindDir();

    // Strong Henyey-Greenstein Mie forward scattering (g = 0.80) backlit by golden desert sun!
    float cosTheta = max(dot(rd, skySunDir), dot(rd, sunDir) * 0.88);
    float hgFwd = hgPhase(cosTheta, 0.80);
    float hgSide = hgPhase(cosTheta, 0.34);
    float phase = clamp(0.28 + hgFwd * 0.62 + hgSide * 0.36, 0.24, 1.95);

    vec3 sunlitVeilCol = tintSahara(vec3(1.75, 0.92, 0.38), 0.62);
    vec3 rimHaloCol    = tintSahara(vec3(2.35, 1.24, 0.56), 0.68);
    vec3 shadowVeilCol = vec3(0.16, 0.095, 0.14);

    float rigScale = uStageRig > 2.5 ? 0.58 : (uStageRig > 1.5 ? 1.18 : 1.0);
    float audioRadiance = (0.68 + uVeilBoost * 1.05 + uSunGlowBoost * 0.38) * rigScale;

    // Gentle low-amplitude jitter (0.32) + dual-point stratified trapezoidal sampling eliminates 1px dither grain!
    float smoothJitter = 0.34 + (jitter - 0.5) * 0.32;
    vec3 accum = vec3(0.0);
    float trans = 1.0;

    for (int i = 0; i < 32; i++) {
      if (i >= steps || trans < 0.10) break;
      float u0 = (float(i) + smoothJitter) * invSteps;
      float u1 = (float(i + 1) + smoothJitter) * invSteps;
      float t0 = mix(tStart, tEnd, u0 * (0.55 + 0.45 * u0));
      float t1 = mix(tStart, tEnd, u1 * (0.55 + 0.45 * u1));
      float dt = max(t1 - t0, 0.25);
      float tMid = 0.5 * (t0 + t1);
      if (tMid >= maxRayDist) break;

      vec3 pA = ro + rd * mix(t0, t1, 0.30);
      vec3 pB = ro + rd * mix(t0, t1, 0.75);
      if (pA.y > 32.0 && pB.y > 32.0) continue;

      float hA = 0.0, hB = 0.0;
      float dens = 0.5 * (evalSandVeilDensity(pA, windDir, hA) + evalSandVeilDensity(pB, windDir, hB));
      if (dens > 0.002) {
        vec3 p = 0.5 * (pA + pB);
        vec3 sp = p + sunDir * 4.8;
        float sunClear = smoothstep(-0.5, 1.6, sp.y - duneHeight(sp.xz));

        float depthSoft = smoothstep(0.0, 2.8, maxRayDist - tMid);
        float nearFade = smoothstep(6.0, 13.0, tMid);
        float farFade = 1.0 - smoothstep(68.0, 106.0, tMid);
        float sigma = dens * depthSoft * nearFade * farFade * 0.40;

        float stepTrans = exp(-sigma * dt);
        float scatterAmt = (1.0 - stepTrans);

        vec3 lit = mix(shadowVeilCol, mix(sunlitVeilCol, rimHaloCol, smoothstep(0.28, 0.90, cosTheta)), sunClear);
        vec3 stepLight = lit * (0.38 + 0.62 * phase * sunClear) * audioRadiance;

        accum += trans * stepLight * scatterAmt;
        trans *= stepTrans;
      }
    }

    return vec4(accum, trans);
  }

  // ---------------- F. SAHARAN SAND SHADING & WARM DUST AERIAL PERSPECTIVE ----------------
  vec3 shadeSaharaDune(vec3 p, vec3 geoN, vec3 V, vec3 sunDir, float t, float pixelFootprintRad) {
    float windwardMask = 0.0;
    float rippleCrest = 0.0;
    vec3 N = applyAeolianRipples(p, geoN, t, pixelFootprintRad, windwardMask, rippleCrest);

    // Crisp raymarched soft terrain shadow from the low side-raking golden-hour sun
    float shadow = calcSoftShadow(p + geoN * max(0.08, t * pixelFootprintRad * 1.8), sunDir, 95.0);

    // Authentic Saharan quartz-iron-oxide mineral sand palette (rich golden ochre & deep sienna)
    float mineralVar = vnoise2(p.xz * 0.024 + vec2(3.4, 7.8));
    float grainVar = vnoise2(p.xz * 0.36 + vec2(8.1, 2.4));
    vec3 sandGold = tintSahara(vec3(0.72, 0.37, 0.14), 0.54);
    vec3 sandOchre = tintSahara(vec3(0.56, 0.24, 0.095), 0.58);
    vec3 sandPale = tintSahara(vec3(0.82, 0.50, 0.22), 0.48);

    vec3 albedo = mix(sandOchre, sandGold, smoothstep(0.20, 0.80, mineralVar));
    albedo = mix(albedo, sandPale, rippleCrest * 0.26 + grainVar * 0.09);
    // Smooth avalanche slip-faces have slightly richer compacted iron-oxide tone
    albedo *= mix(0.84, 1.05, windwardMask);

    // 1. Oren-Nayar powdery rough mineral diffuse (sigma = 0.66 -> velvety sand, NEVER plastic!)
    float onDiff = orenNayarDiffuse(N, V, sunDir, 0.66);
    float rigGlow = uStageRig > 1.5 && uStageRig < 2.5 ? 1.18 : (uStageRig > 2.5 ? 0.66 : 1.0);

    // Rich molten-amber golden-hour sunlight vs crisp slip-face shadow
    vec3 sunCol = tintSahara(vec3(2.45, 1.16, 0.40), 0.60);
    float sunPower = (1.06 + uSunGlowBoost * 0.72) * rigGlow;
    vec3 rawDirect = albedo * sunCol * onDiff * shadow * sunPower;
    vec3 directLight = rawDirect / (1.0 + rawDirect * 0.18);

    // 2. Subtle Subsurface Ochre / Terracotta Rim Wrap along sunlit razor crest edges
    float wrapDiff = max(0.0, (dot(geoN, sunDir) + 0.24) / 1.24);
    float sssRim = safePow(1.0 - max(dot(N, V), 0.0), 3.0) * smoothstep(-0.08, 0.72, dot(geoN, sunDir)) * shadow;
    vec3 ochreWrap = tintSahara(vec3(1.75, 0.62, 0.20), 0.62) * (wrapDiff * 0.065 * shadow + sssRim * (0.24 + uSunGlowBoost * 0.56)) * rigGlow;

    // 3. Deep Velvety Burnt-Umber & Dusky Violet-Slate Shadow Troughs + Subtle Warm Sand Bounce
    float hemi = 0.5 + 0.5 * N.y;
    vec3 shadowTrough = vec3(0.024, 0.018, 0.046);
    vec3 twilightSkyFill = vec3(0.084, 0.072, 0.138);
    vec3 skyFill = mix(shadowTrough, twilightSkyFill, hemi);

    float bounceAmt = clamp(0.5 - 0.5 * dot(geoN, sunDir), 0.0, 1.0) * (1.0 - shadow * 0.78);
    vec3 sandBounce = tintSahara(vec3(0.155, 0.056, 0.024), 0.50) * bounceAmt * (0.58 + uSunGlowBoost * 0.34);
    vec3 ambient = albedo * (skyFill + sandBounce);

    // 4. Delicate Stochastic GGX Quartz Micro-Facet Sparkle Glints
    vec3 quartz = evalQuartzGlints(p, N, V, sunDir, shadow, t, pixelFootprintRad);

    return ambient + directLight + ochreWrap + quartz;
  }

  vec3 applyDesertDustHaze(vec3 col, float dist, vec3 p, vec3 rd, vec3 skySunDir) {
    float cosSun = clamp(dot(rd, skySunDir), -1.0, 1.0);
    // Restrained warm golden Saharan dust haze: foreground & midground chiaroscuro stay razor crisp,
    // while 5+ receding dune horizons melt softly into glowing amber desert dust!
    float dustDensity = 0.0029 + exp(-max(p.y - 2.0, 0.0) * 0.085) * 0.0014;
    float fogAmt = 1.0 - exp(-safePow(max(dist - 28.0, 0.0) * dustDensity, 1.32));

    vec3 coolDust = vec3(0.19, 0.11, 0.14);
    vec3 warmDust = tintSahara(vec3(0.84, 0.40, 0.16), 0.58);
    float sunScatter = smoothstep(-0.20, 0.94, cosSun);
    float mieLift = hgPhase(cosSun, 0.72) * 0.12;
    vec3 hazeCol = (mix(coolDust, warmDust, sunScatter * 0.76 + 0.14) + tintSahara(vec3(0.95, 0.46, 0.18), 0.60) * mieLift)
                 * (0.86 + uSunGlowBoost * 0.32);

    return mix(col, hazeCol, clamp(fogAmt, 0.0, 0.80));
  }

  // ---------------- G. CONSERVATIVE LIPSCHITZ-SAFE RAYMARCHING + BINARY REFINEMENT ----------------
  float marchDunes(vec3 ro, vec3 rd, float maxT) {
    if (rd.y > 0.42) return -1.0;

    float t = 0.6;
    float prevT = t;
    float stepFactor = min(uStepFactor, 0.45);
    int maxSteps = int(uTerrainSteps);

    for (int i = 0; i < 152; i++) {
      if (i >= maxSteps || t > maxT) break;
      vec3 p = ro + rd * t;
      if (p.y > 54.0 && rd.y > 0.0) return -1.0;

      float h = p.y - duneHeight(p.xz);
      if (h < max(0.0012, 0.0009 * t)) {
        // 6-iteration binary refinement locks razor-sharp S-curved dune silhouettes with zero edge wobble!
        float lo = prevT;
        float hi = t;
        for (int b = 0; b < 6; b++) {
          float mid = 0.5 * (lo + hi);
          vec3 mp = ro + rd * mid;
          float mh = mp.y - duneHeight(mp.xz);
          if (mh < 0.0) hi = mid; else lo = mid;
        }
        return 0.5 * (lo + hi);
      }

      prevT = t;
      float minStep = max(0.04, 0.0028 * t);
      t += clamp(h * stepFactor, minStep, 4.8);
    }

    // Downward desert rays that skim far troughs land cleanly on the desert floor (zero sky slivers!)
    if (rd.y < -0.008) {
      float tFloor = (2.0 - ro.y) / rd.y;
      if (tFloor > 0.8 && tFloor < maxT) return tFloor;
    }
    return -1.0;
  }

  void main() {
    vec2 res = max(uResolution, vec2(1.0));
    vec2 ndc = vUv * 2.0 - 1.0;
    float aspect = res.x / res.y;

    // Locked vertical FOV camera basis (seamless 4:3 -> 16:9 -> 21:9 -> 32:9 @ 5K framing)
    vec3 ro = uCamPos;
    vec3 forward = safeNorm(uCamTarget - ro);
    vec3 right = safeNorm(cross(forward, vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(right, forward);

    vec3 rd = safeNorm(forward + (right * (ndc.x * aspect) + up * ndc.y) * uTanHalfFov);
    float pixelFootprintRad = (2.0 * uTanHalfFov) / max(res.y, 480.0);
    float jitter = sampleBlueJitter(gl_FragCoord.xy);
    vec3 sunDir = getSunDir();
    vec3 skySunDir = getSkySunDir();

    // 1. Raymarch zero-polygon asymmetric Saharan Barchan & Star Dune sea
    float tDune = marchDunes(ro, rd, MAX_DIST);
    float sceneDepth = tDune > 0.0 ? tDune : MAX_DIST;

    vec3 color = vec3(0.0);
    vec3 skyCol = evalSaharaSky(rd, skySunDir);
    if (tDune > 0.0) {
      vec3 p = ro + rd * tDune;
      vec3 geoN = calcDuneNormal(p, tDune, pixelFootprintRad);
      color = shadeSaharaDune(p, geoN, -rd, sunDir, tDune, pixelFootprintRad);
      color = applyDesertDustHaze(color, tDune, p, rd, skySunDir);
      // Seamless far-field atmospheric horizon melt eliminates extreme-distance march cutoff teeth!
      float horizonMelt = smoothstep(182.0, MAX_DIST - 4.0, tDune);
      color = mix(color, skyCol, horizonMelt);
    } else {
      color = skyCol;
    }

    // 2. Composite True 3D Raymarched Volumetric Wind-Sheared Blowing Sand Veils (Crest Plumes)
    vec4 veil = marchBlowingSandVeils(ro, rd, sunDir, skySunDir, sceneDepth, jitter);
    color = color * veil.a + veil.rgb;

    // Hard NaN/Inf & negative guard (Apple-Metal / WebGL2 HDR bloom safety)
    color = max(color, vec3(0.0));
    if (any(isnan(color)) || any(isinf(color))) {
      color = vec3(0.0);
    }

    gl_FragColor = vec4(color, 1.0);
  }
`;
function buildSaharaRaymarchScene(scene, library, options = {}) {
const { qualityTier = 0, isSoftwareGl = false } = options || {};
const root = new THREE.Group();
root.name = 'sahara-dunes-zero-polygon-raymarch';
scene.add(root);
const noiseTex = createSeamlessNoiseLUT(256);
const blueNoiseTex = library?.blueNoise || noiseTex;
const triGeo = new THREE.BufferGeometry();
triGeo.setAttribute(
'position',
new THREE.BufferAttribute(new Float32Array([
-1, -1, 0,
3, -1, 0,
-1, 3, 0,
]), 3)
);
let activeBudget = getSaharaRaymarchBudget(qualityTier, isSoftwareGl);
const uniforms = {
uNoiseTex: { value: noiseTex },
uBlueNoiseTex: { value: blueNoiseTex },
uResolution: { value: new THREE.Vector2(1600, 1200) },
uTime: { value: 4.0 },
uSlowTime: { value: 2.0 },
uSunGlowBoost: { value: 0.20 },
uVeilBoost: { value: 0.20 },
uGustBoost: { value: 0.0 },
uGlintBoost: { value: 0.16 },
uHeatWarmth: { value: 0.0 },
uStageRig: { value: 0.0 },
uCamPos: { value: new THREE.Vector3(6.5, 16.0, 31.0) },
uCamTarget: { value: new THREE.Vector3(2.0, 12.6, -54.0) },
uTanHalfFov: { value: Math.tan((42 * Math.PI) / 360) },
uTintColor: { value: new THREE.Color(0xffffff) },
uTintStrength: { value: 0.0 },
uTerrainSteps: { value: activeBudget.terrainSteps },
uVeilSteps: { value: activeBudget.veilSteps },
uShadowSteps: { value: activeBudget.shadowSteps },
uStepFactor: { value: activeBudget.stepFactor },
};
const material = new THREE.ShaderMaterial({
uniforms,
vertexShader: SAHARA_VERTEX_SHADER,
fragmentShader: SAHARA_FRAGMENT_SHADER,
depthWrite: false,
depthTest: false,
toneMapped: false,
});
const fullscreenTriangle = new THREE.Mesh(triGeo, material);
fullscreenTriangle.frustumCulled = false;
fullscreenTriangle.renderOrder = 0;
root.add(fullscreenTriangle);
let lastResolutionW = 1600;
let lastResolutionH = 1200;
return {
root,
scaleTier: SCALE_TIERS.TIER_1_COSMIC,
bgColor: 0x261510,
vFovDeg: 42,
initialTime: 4.0,
exposure: 1.00,
chromatic: 0.0008,
vignette: 0.24,
grain: 0.010,
anamorphic: 0.08,
anamorphicTint: 0xffa048,
gradeSat: 1.08,
bloom: { threshold: 1.24, strength: 0.28, radius: 0.34 },
cameraConfig: { baseDist: 31.0, heroHalfWidth: 26.0, margin: 1.08, minFactor: 0.90, maxFactor: 1.34 },
update({
ballistics: b,
camera,
adaptiveDist,
yaw,
pitch,
stageRig,
qualityTier: liveTier,
colorTintHex,
colorTintStrength,
resolutionWidth,
resolutionHeight,
}) {
const tier = Number.isFinite(liveTier) ? liveTier : qualityTier;
activeBudget = getSaharaRaymarchBudget(tier, isSoftwareGl);
uniforms.uTerrainSteps.value = activeBudget.terrainSteps;
uniforms.uVeilSteps.value = activeBudget.veilSteps;
uniforms.uShadowSteps.value = activeBudget.shadowSteps;
uniforms.uStepFactor.value = activeBudget.stepFactor;
if (resolutionWidth > 0 && resolutionHeight > 0) {
lastResolutionW = resolutionWidth;
lastResolutionH = resolutionHeight;
uniforms.uResolution.value.set(resolutionWidth, resolutionHeight);
}
const drive = computeSaharaAudioDrive(b, stageRig);
uniforms.uTime.value = b.time;
uniforms.uSlowTime.value = b.slowTime;
uniforms.uSunGlowBoost.value = drive.sunGlowBoost;
uniforms.uVeilBoost.value = drive.veilBoost;
uniforms.uGustBoost.value = drive.gustBoost;
uniforms.uGlintBoost.value = drive.glintBoost;
uniforms.uHeatWarmth.value = drive.heatWarmth;
uniforms.uStageRig.value = Number(stageRig) || 0;
if (colorTintHex && colorTintStrength > 0.001) {
uniforms.uTintColor.value.set(colorTintHex);
uniforms.uTintStrength.value = Math.max(0.0, Math.min(0.84, colorTintStrength));
} else {
uniforms.uTintColor.value.setHex(0xffffff);
uniforms.uTintStrength.value = 0.0;
}
const camX = 6.5 + Math.sin(b.slowTime * 0.065) * 2.4 + yaw * 11.0 + (b.tremorX || 0) * 0.8;
const camY = Math.max(12.8, 16.0 + Math.cos(b.slowTime * 0.055) * 0.45 + pitch * 3.6);
const camZ = 31.0 + (adaptiveDist - 31.0) * 0.44;
const targetX = 2.0 + yaw * 4.5;
const targetY = 12.6 + pitch * 5.2;
const targetZ = -54.0;
uniforms.uCamPos.value.set(camX, camY, camZ);
uniforms.uCamTarget.value.set(targetX, targetY, targetZ);
uniforms.uTanHalfFov.value = Math.tan(((camera?.fov || 42) * Math.PI) / 360);
if (camera) {
camera.position.set(camX, camY, camZ);
camera.lookAt(targetX, targetY, targetZ);
}
return {
shockCenterX: 0.5,
shockCenterY: 0.54,
shockRadius: 0.0,
shockStrength: 0.0,
heatShimmer: 0.0003 + drive.sunGlowBoost * 0.0009,
godRayStrength: 0.0,
};
},
getSceneMetrics() {
return {
pipeline: 'zero-polygon-glsl-raymarch',
polygonMeshes: 0,
spriteParticles: 0,
fullscreenTriangles: 1,
qualityTier: activeBudget.qualityTier,
terrainSteps: activeBudget.terrainSteps,
binaryRefineSteps: activeBudget.binaryRefineSteps,
veilSteps: activeBudget.veilSteps,
shadowSteps: activeBudget.shadowSteps,
stepFactor: activeBudget.stepFactor,
resolution: [lastResolutionW, lastResolutionH],
};
},
dispose() {
scene.remove(root);
triGeo.dispose();
material.dispose();
noiseTex.dispose();
},
};
}

return { SAHARA_MAX_STEP_FACTOR, SAHARA_VERTEX_SHADER, SAHARA_FRAGMENT_SHADER, getSaharaRaymarchBudget, computeSaharaAudioDrive, buildSaharaRaymarchScene };
})();
if(!__mods["cinema-scenes-batch1.js"])__mods["cinema-scenes-batch1.js"]=(function(){
const THREE = __mods["../../node_modules/three/build/three.module.js"];
const { SCALE_TIERS } = __mods["audio-ballistics.js"];
const { tileableFbm2D, tileableRidged2D } = __mods["cinema-math.js"];
const { createAtmosphereSky, projectCrepuscularSource } = __mods["atmosphere-sky.js"];
const { buildIcelandAuroraRaymarchScene } = __mods["cinema-iceland-raymarch.js"];
const { buildNeonRainMegastructureScene } = __mods["cinema-neon-rain.js"];
const { buildDolomitesRaymarchScene } = __mods["cinema-dolomites-raymarch.js"];
const { buildSaharaRaymarchScene } = __mods["cinema-sahara-raymarch.js"];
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
const _lookTarget = new THREE.Vector3();
const _godRayOut = { x: 0.5, y: 0.5, visibility: 0.0 };
const _dummyObj = new THREE.Object3D();
const _tmpColor = new THREE.Color();
function buildNeonRainScene(scene, library, options = {}) {
return buildNeonRainMegastructureScene(scene, library, options);
}
function buildIcelandAuroraScene(scene, library, options = {}) {
return buildIcelandAuroraRaymarchScene(scene, library, options);
}
function buildSolarEclipseScene(scene, library) {
const disposables = [];
scene.background = new THREE.Color(0x010206);
scene.environment = library.envRT.texture;
scene.environmentIntensity = 0.25;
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
function buildDolomitesAlpenglowScene(scene, library, options = {}) {
return buildDolomitesRaymarchScene(scene, library, options);
}
function buildSaharaDunesScene(scene, library, options = {}) {
return buildSaharaRaymarchScene(scene, library, options);
}

return { buildNeonRainScene, buildIcelandAuroraScene, buildSolarEclipseScene, buildDolomitesAlpenglowScene, buildSaharaDunesScene };
})();
if(!__mods["cinema-supercell-raymarch.js"])__mods["cinema-supercell-raymarch.js"]=(function(){
const THREE = __mods["../../node_modules/three/build/three.module.js"];
const { SCALE_TIERS } = __mods["audio-ballistics.js"];
const { NavierStokesSolver } = __mods["fluid-solver.js"];
const SUPERCELL_MIN_CLOUD_STEPS = 40;
const SUPERCELL_MAX_CLOUD_STEPS = 64;
function getSupercellRaymarchBudget(qualityTier = 0, isSoftwareGl = false) {
const tier = Math.max(0, Math.min(3, Math.round(Number(qualityTier) || 0)));
if (isSoftwareGl) {
return {
qualityTier: tier,
cloudSteps: 48,
lightSteps: 5,
rainSteps: 12,
terrainSteps: 36,
jacobiIterations: 12,
};
}
const table = [
{ qualityTier: 0, cloudSteps: 64, lightSteps: 6, rainSteps: 16, terrainSteps: 48, jacobiIterations: 20 },
{ qualityTier: 1, cloudSteps: 56, lightSteps: 6, rainSteps: 14, terrainSteps: 42, jacobiIterations: 17 },
{ qualityTier: 2, cloudSteps: 48, lightSteps: 5, rainSteps: 12, terrainSteps: 36, jacobiIterations: 14 },
{ qualityTier: 3, cloudSteps: 40, lightSteps: 4, rainSteps: 10, terrainSteps: 32, jacobiIterations: 12 },
];
return table[tier];
}
function clampRange(v, lo, hi) {
if (!Number.isFinite(v)) return lo;
return v < lo ? lo : (v > hi ? hi : v);
}
function computeSupercellAudioDrive(ballistics = {}, stageRig = 0, ballisticsMode = 'precision') {
const rig = Number(stageRig) || 0;
const modeGain = ballisticsMode === 'club' ? 1.18 : ballisticsMode === 'chill' ? 0.86 : 1.0;
const subBass = clampRange(ballistics.subBass ?? ballistics.bass ?? 0, 0, 1.5);
const bass = clampRange(ballistics.bass ?? subBass, 0, 1.5);
const mid = clampRange(ballistics.mid ?? 0, 0, 1.5);
const high = clampRange(ballistics.high ?? 0, 0, 1.5);
const energy = clampRange(ballistics.energy ?? (bass * 0.55 + mid * 0.30 + high * 0.15), 0, 1.5);
const flux = clampRange(ballistics.spectralFlux ?? 0, 0, 1.5);
const incand = clampRange(ballistics.incandescence ?? (0.18 + subBass * 0.48 + energy * 0.34), 0, 1.5);
const idleBlend = clampRange(ballistics.idleBlend ?? (energy < 0.025 ? 1.0 : 0.0), 0, 1.0);
const simTime = Number.isFinite(ballistics.simTime) ? ballistics.simTime : (Number(ballistics.time) || 0);
const activeWeight = clampRange(1.0 - idleBlend * 0.90, 0.10, 1.0);
const liveDrive = clampRange((subBass * 0.52 + bass * 0.28 + energy * 0.20) * activeWeight, 0, 1.4);
const updraftForce = clampRange((0.92 + subBass * 1.15 + energy * 0.42) * modeGain, 0.82, 2.65);
const inflowTorque = clampRange((0.95 + bass * 0.88 + mid * 0.54) * modeGain, 0.85, 2.55);
const shearEddyBoost = clampRange((0.48 + flux * 1.35 + high * 0.45) * modeGain, 0.42, 2.40);
const swirlStrength = clampRange((1.18 + subBass * 0.96 + mid * 0.32) * modeGain, 1.05, 2.60);
const vorticityStrength = clampRange(22.0 + mid * 8.5 + flux * 12.5, 20.0, 42.0);
const buoyancy = clampRange(0.52 + subBass * 0.44 + energy * 0.18, 0.48, 1.18);
const ballisticsFlash = clampRange(ballistics.lightningFlash ?? 0, 0, 1.5);
const coreFlash = clampRange(ballistics.coreFlash ?? 0, 0, 1.5);
const stormPulseA = Math.pow(0.5 + 0.5 * Math.sin(simTime * 3.15 + 0.6), 4.0);
const stormPulseB = Math.pow(0.5 + 0.5 * Math.sin(simTime * 4.70 + 2.3), 5.0);
const musicalDischargeA = clampRange(
(liveDrive * 0.72 + flux * 0.65) * (0.48 + 0.78 * stormPulseA),
0,
1.35
) * clampRange((energy - 0.08) * 3.5, 0, 1);
const musicalDischargeB = clampRange(
(mid * 0.55 + flux * 0.85 + high * 0.32) * (0.36 + 0.88 * stormPulseB),
0,
1.25
) * clampRange((energy - 0.10) * 3.5, 0, 1);
const rigLightMul = rig === 3 ? 1.28 : rig === 2 ? 1.14 : 1.0;
const lightningA = clampRange(
Math.max(ballisticsFlash * 1.08 + Math.max(0, coreFlash - 0.35) * 0.82, musicalDischargeA) * rigLightMul,
0,
1.55
);
const lightningB = clampRange(
Math.max(ballisticsFlash * 0.62 + flux * 0.58 * activeWeight, musicalDischargeB) * rigLightMul,
0,
1.35
);
const anvilGlowBoost = clampRange((liveDrive * 0.55 + Math.max(0, incand - 0.18) * 0.42), 0, 1.25);
const rotationSpeed = clampRange(0.28 + subBass * 0.24 + energy * 0.14, 0.26, 0.72);
return {
updraftForce,
inflowTorque,
shearEddyBoost,
swirlStrength,
vorticityStrength,
buoyancy,
lightningA,
lightningB,
anvilGlowBoost,
rotationSpeed,
activeWeight,
modeGain,
liveDrive,
};
}
function createSeamlessStormNoiseLUT(size = 256) {
const data = new Uint8Array(size * size * 4);
let seed = 0x3b91f4c7;
const nextRand = () => {
seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
return seed >>> 24;
};
for (let i = 0; i < size * size; i++) {
const idx = i * 4;
data[idx] = nextRand();
data[idx + 1] = nextRand();
data[idx + 2] = nextRand();
data[idx + 3] = nextRand();
}
for (let y = 0; y < size; y++) {
for (let x = 0; x < size; x++) {
const x2 = (x + 37) & (size - 1);
const y2 = (y + 17) & (size - 1);
data[(y * size + x) * 4 + 1] = data[(y2 * size + x2) * 4];
const x3 = (x + 91) & (size - 1);
const y3 = (y + 53) & (size - 1);
data[(y * size + x) * 4 + 3] = data[(y3 * size + x3) * 4 + 2];
}
}
const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
tex.wrapS = THREE.RepeatWrapping;
tex.wrapT = THREE.RepeatWrapping;
tex.magFilter = THREE.LinearFilter;
tex.minFilter = THREE.LinearFilter;
tex.generateMipmaps = false;
tex.needsUpdate = true;
return tex;
}
const SUPERCELL_VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;
const SUPERCELL_FRAGMENT_SHADER = `
  precision highp float;

  varying vec2 vUv;

  uniform sampler2D uNoiseTex;
  uniform sampler2D uBlueNoiseTex;
  uniform sampler2D uFluidVel;
  uniform sampler2D uFluidScalar;
  uniform sampler2D uFluidCurl;
  uniform float uFluidEncoded;
  uniform float uFluidEncodeRange;

  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uSimTime;
  uniform float uStormAngle;
  uniform float uAnvilGlow;
  uniform float uEnergy;
  uniform float uStageRig;

  uniform float uLightningA;
  uniform float uLightningB;
  uniform vec3 uFlashPosA;
  uniform vec3 uFlashPosB;

  uniform vec3 uCamPos;
  uniform vec3 uCamTarget;
  uniform float uTanHalfFov;
  uniform vec3 uTintColor;
  uniform float uTintStrength;

  uniform float uCloudSteps;
  uniform float uLightSteps;
  uniform float uRainSteps;
  uniform float uTerrainSteps;

  const float PI = 3.14159265359;
  const vec3 STORM_CENTER = vec3(0.0, 0.0, -58.0);
  const float STORM_CFD_RADIUS = 44.0;
  const mat2 ROT_OCT = mat2(0.80, -0.60, 0.60, 0.80);

  // ---------------- SAFE MATH & HARDWARE LUT NOISE ----------------
  float safePow(float x, float y) {
    return pow(max(x, 1e-5), y);
  }

  vec3 safeNorm(vec3 v) {
    float l2 = dot(v, v);
    return l2 > 1e-10 ? v * inversesqrt(l2) : vec3(0.0, 1.0, 0.0);
  }

  vec2 rot2(vec2 p, float a) {
    float c = cos(a), s = sin(a);
    return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  }

  float sampleBlueJitter(vec2 fragCoord) {
    float bn = texture2D(uBlueNoiseTex, (fragCoord + vec2(17.0, 41.0)) / 64.0).r;
    float ign = fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
    return fract(mix(ign, bn, 0.65));
  }

  float vnoise2(vec2 x) {
    vec2 i = floor(x);
    vec2 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (i + f + 0.5) / 256.0;
    return texture2D(uNoiseTex, uv).r;
  }

  float vnoise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (i.xy + vec2(37.0, 17.0) * i.z) + f.xy;
    vec2 rg = texture2D(uNoiseTex, (uv + 0.5) / 256.0).rg;
    return mix(rg.x, rg.y, f.z);
  }

  // Smooth 3D Perlin-style FBM (3 octaves)
  float fbm3(vec3 p) {
    float sum = 0.0;
    float amp = 0.52;
    for (int i = 0; i < 3; i++) {
      sum += vnoise3(p) * amp;
      p = vec3(ROT_OCT * p.xz, p.y).xzy * 2.03 + vec3(7.3, 4.1, 11.7);
      amp *= 0.48;
    }
    return sum;
  }

  // Fast 3D Worley cellular cauliflower billow (inverted F1 distance -> puffy cumulus turrets!)
  vec3 hash33(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }

  float worleyBillow3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    float minD = 1.0;
    for (int z = -1; z <= 1; z++) {
      for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
          vec3 g = vec3(float(x), float(y), float(z));
          vec3 o = hash33(i + g);
          vec3 r = g + o - f;
          float d = dot(r, r);
          minD = min(minD, d);
        }
      }
    }
    return clamp(1.0 - sqrt(minD), 0.0, 1.0);
  }

  // Decode signed Navier-Stokes FBO channels seamlessly across HalfFloat & 8-bit fallback
  vec4 decodeFluid(vec4 raw) {
    if (uFluidEncoded > 0.5) {
      return (raw - 0.5) * (2.0 * uFluidEncodeRange);
    }
    return raw;
  }

  // ---------------- DUAL-LOBE HENYEY-GREENSTEIN & COLOR TRAY ----------------
  float hgPhase(float cosTheta, float g) {
    float g2 = g * g;
    float denom = max(1.0 + g2 - 2.0 * g * cosTheta, 0.028);
    return (1.0 - g2) / (4.0 * PI * denom * sqrt(denom));
  }

  // Dual-lobe cloud phase function (g_forward = 0.76 silver-amber rim, g_back = -0.25 silver-lining back-scatter)
  float dualLobeHG(float cosTheta) {
    float fwd = hgPhase(cosTheta, 0.76);
    float back = hgPhase(cosTheta, -0.25);
    return mix(fwd, back, 0.34);
  }

  vec3 tintStorm(vec3 col, float weight) {
    if (uTintStrength <= 0.001) return col;
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    // Preserve ominous deep storm shadow troughs while harmonizing twilight rims & midtones
    float shadowKeep = smoothstep(0.03, 0.24, lum);
    vec3 tinted = mix(vec3(lum), uTintColor * (lum * 1.42 + 0.015), 0.85);
    return mix(col, tinted, clamp(uTintStrength * weight * shadowKeep, 0.0, 0.78));
  }

  vec3 getSunDir() {
    // Low High-Plains western twilight sun carving dramatic backlit silver-amber rims on the anvil & shelves
    return safeNorm(vec3(-0.72, 0.145, -0.68));
  }

  // ---------------- A. COUPLED NAVIER-STOKES STORM CFD SAMPLING ----------------
  // Maps 3D world position inside the supercell onto the aspect-1:1 circular Navier-Stokes grid
  // with baroclinic height twist so live velocity, density, and curl vortices genuinely shear
  // and billow every striated inflow band and spreading anvil filament!
  struct FluidSample {
    vec2 vel;
    float density;
    float billow;
    float curl;
    float shear;
  };

  FluidSample sampleStormCFD(vec3 relP) {
    FluidSample fs;
    float hNorm = clamp((relP.y - 3.5) / 30.0, 0.0, 1.0);
    // Helical vertical corkscrew twist couples the 2D incompressible mesocyclone into 3D altitude
    float twist = uStormAngle + hNorm * 1.35;
    vec2 rotXZ = rot2(relP.xz, twist);
    // Outward radial scale widens in the upper anvil canopy
    float scaleR = mix(STORM_CFD_RADIUS * 0.76, STORM_CFD_RADIUS * 1.55, smoothstep(0.48, 1.0, hNorm));
    vec2 fUv = rotXZ / (2.0 * scaleR) + 0.5;
    vec2 edgeFadeVec = smoothstep(vec2(0.01), vec2(0.14), fUv) * smoothstep(vec2(0.01), vec2(0.14), 1.0 - fUv);
    float mask = edgeFadeVec.x * edgeFadeVec.y;
    vec2 cUv = clamp(fUv, vec2(0.01), vec2(0.99));

    vec4 velRaw = decodeFluid(texture2D(uFluidVel, cUv));
    vec4 scRaw = texture2D(uFluidScalar, cUv);
    vec4 curlRaw = decodeFluid(texture2D(uFluidCurl, cUv));

    fs.vel = rot2(velRaw.xy, -twist) * mask;
    fs.density = clamp(scRaw.r * 0.75 + scRaw.a * 0.35, 0.0, 2.2) * mask;
    fs.billow = clamp(scRaw.g, 0.0, 2.0) * mask;
    fs.curl = clamp(abs(curlRaw.x), 0.0, 2.5) * mask;
    fs.shear = clamp(curlRaw.y + scRaw.b * 0.45, 0.0, 2.5) * mask;
    return fs;
  }

  // ---------------- B. VOLUMETRIC 3D SUPERCELL DENSITY FIELD ----------------
  // Sculpts the iconic Great Plains supercell in true continuous 3D space (ZERO polygons!):
  //   1. Lowering Wall Cloud Pedestal & Curved Inflow Tail Band
  //   2. Rotating Striated Mothership Mesocyclone Collar (stacked laminar spiral shelves)
  //   3. Towering Cauliflower Cumulonimbus Updraft Column & Overshooting Dome
  //   4. Broad Spreading Anvil Canopy, Backlit Mammatus Pouches & Silky Cirrus Outflow
  // Returns vec2(opticalDensity, heightOrStrataFactor)
  vec2 evalSupercellDensity(vec3 p, bool detailed) {
    vec3 rel = p - STORM_CENTER;
    float y = rel.y;
    if (y < 2.6 || y > 36.5) return vec2(0.0);

    // Subtle organic shear tilt of the updraft core (authentic High Plains supercell wind shear!)
    vec2 coreShift = vec2(smoothstep(8.0, 32.0, y) * 5.2, smoothstep(10.0, 32.0, y) * -3.0);
    vec2 xz = rel.xz - coreShift;
    float r = length(xz);
    if (r > 96.0) return vec2(0.0);

    // Live Navier-Stokes CFD coupling: velocity warps 3D sample coordinates & curl/density sculpt billowing folds!
    FluidSample fs = sampleStormCFD(rel);
    vec3 advP = rel;
    advP.xz -= fs.vel * mix(3.4, 6.2, smoothstep(6.0, 28.0, y));
    advP.y -= (fs.billow - 0.35) * 1.45;

    // Azimuthal spiral angle for unmistakable striated rotating mothership shelves
    float az = atan(xz.y, xz.x);
    float spiralPhase = az * 2.0 + y * 0.78 - uStormAngle * 2.5 + fs.density * 1.55 + fs.curl * 0.85;

    // 1. WALL CLOUD LOWERING PEDESTAL (y = 3.6 .. 9.6)
    float wallY = smoothstep(3.6, 5.2, y) * (1.0 - smoothstep(7.8, 10.4, y));
    float wallR = 13.6 + 3.0 * sin(az * 2.0 - uStormAngle * 1.8) + fs.density * 2.1;
    float wallMask = (1.0 - smoothstep(wallR * 0.54, wallR, r)) * wallY;

    // Curved Low-Level Inflow Tail Cloud feeding into the wall cloud from the right-front (+X, +Z)
    vec2 tailRel = rel.xz - vec2(17.5, 9.0);
    vec2 tailRot = rot2(tailRel, -0.42);
    float tailEllip = length(vec2(tailRot.x / 18.0, tailRot.y / 6.0));
    float tailY = smoothstep(4.6, 6.4, y) * (1.0 - smoothstep(7.8, 10.6, y));
    float tailMask = (1.0 - smoothstep(0.42, 1.04, tailEllip)) * tailY * 0.82;

    // 2. ROTATING STRIATED MOTHERSHIP MESOCYCLONE SHELVES (y = 7.2 .. 22.8)
    float mesoH = clamp((y - 7.2) / 15.6, 0.0, 1.0);
    float mesoY = smoothstep(6.8, 9.0, y) * (1.0 - smoothstep(20.5, 24.4, y));
    // Stacked corkscrew terraced shelf collars — crisp laminar grooves widen toward the anvil!
    float shelfTerrace = 0.5 + 0.5 * sin(spiralPhase * 2.8 + r * 0.28);
    float subShelf = 0.5 + 0.5 * sin(spiralPhase * 5.2 - r * 0.16);
    float shelfBlend = shelfTerrace * 0.78 + subShelf * 0.22;
    float mesoTargetR = mix(15.5, 35.5, safePow(mesoH, 0.76)) + (shelfTerrace - 0.5) * 5.4 + (subShelf - 0.5) * 1.8 + fs.density * 3.0;
    // Deep sculptural groove indentation between stacked collars creates unmistakable dark/lit striations!
    float mesoRadial = 1.0 - smoothstep(mesoTargetR * 0.50, mesoTargetR, r);
    float striationCarve = mix(0.38, 1.32, smoothstep(0.16, 0.86, shelfBlend));
    float mesoMask = mesoRadial * mesoY * mix(1.0, striationCarve, smoothstep(mesoTargetR * 0.36, mesoTargetR * 0.90, r));

    // 3. TOWERING CUMULONIMBUS UPDRAFT COLUMN & OVERSHOOTING DOME (y = 14.0 .. 34.8)
    float towerH = clamp((y - 14.0) / 20.5, 0.0, 1.0);
    float towerR = mix(22.5, 12.2, smoothstep(0.34, 1.0, towerH)) + fs.billow * 2.6;
    float towerY = smoothstep(13.0, 16.2, y) * (1.0 - smoothstep(29.2, 35.0, y));
    float towerMask = (1.0 - smoothstep(towerR * 0.34, towerR, r)) * towerY;

    // 4. WIDE SPREADING OVERSHOOTING ANVIL CANOPY & MAMMATUS UNDERSIDE (y = 20.8 .. 32.5)
    // Fans dramatically across 21:9 & 32:9 ultrawide skies, stretched downwind (+X, -Z)
    vec2 anvilXZ = rel.xz - vec2(10.0, -4.0);
    // Elongated majestic High Plains anvil ellipse
    float anvilDist = length(vec2(anvilXZ.x / 84.0, anvilXZ.y / 44.0));
    // Underside lifts slightly as it spreads outward; top flattens cleanly against the tropopause!
    float anvilBot = 21.6 + smoothstep(0.28, 0.96, anvilDist) * 3.8;
    float anvilTop = 31.8 - smoothstep(0.24, 0.98, anvilDist) * 4.6;
    // Backlit mammatus pouches hanging softly beneath the spreading anvil underside!
    float mamCell = 0.0;
    if (detailed && y > 19.2 && y < 26.5 && anvilDist > 0.22 && anvilDist < 0.88) {
      vec3 mamPos = vec3(advP.x * 0.145, advP.y * 0.22, advP.z * 0.145);
      mamCell = worleyBillow3(mamPos) * smoothstep(0.22, 0.44, anvilDist) * (1.0 - smoothstep(0.72, 0.90, anvilDist));
      anvilBot -= mamCell * 2.6;
    }
    float anvilY = smoothstep(anvilBot - 1.5, anvilBot + 2.2, y) * (1.0 - smoothstep(anvilTop - 2.4, anvilTop + 1.8, y));
    float anvilRad = 1.0 - smoothstep(0.34, 1.04, anvilDist);
    float anvilMask = anvilRad * anvilY * 0.86;

    // Smooth volumetric union of all 4 supercell architectural zones
    float macroShape = max(max(wallMask, tailMask), max(mesoMask, max(towerMask, anvilMask)));
    if (macroShape < 0.015) return vec2(0.0);

    // Multi-scale 3D volumetric cloud erosion:
    //   - Rotated & CFD-advected Perlin FBM + 2-octave Worley cauliflower turrets
    //   - Upper anvil transitions smoothly into silky wind-sheared cirrus wisps (ZERO muddy blobs!)
    vec3 rotAdv = vec3(rot2(advP.xz, uStormAngle * 0.85), advP.y).xzy;
    vec3 nCoord = rotAdv * vec3(0.056, 0.088, 0.056) + vec3(-uSimTime * 0.08, -uSimTime * 0.11, uSimTime * 0.06);
    float fbmLow = fbm3(nCoord);

    float anvilZone = smoothstep(21.0, 28.5, y) * smoothstep(0.30, 0.78, anvilDist);
    float detailErode = fbmLow;

    if (detailed) {
      // High-altitude cirrus outflow streaks stretch smoothly downwind along (+X, -Z)
      vec3 wispCoord = vec3(
        advP.x * 0.028 - uSimTime * 0.14,
        advP.y * 0.24,
        advP.z * 0.072 + uSimTime * 0.05
      );
      float cirrusWisp = fbm3(wispCoord);
      // Crisp 2-octave billowing 3D Worley cauliflower puffs on updraft turrets & mothership shelves
      float worley1 = worleyBillow3(rotAdv * 0.088 + vec3(0.0, -uSimTime * 0.15, 0.0));
      float worley2 = worleyBillow3(rotAdv * 0.185 + vec3(3.1, -uSimTime * 0.24, 1.7));
      float worley = worley1 * 0.68 + worley2 * 0.32;
      float cumulusBillow = mix(fbmLow, fbmLow * 0.42 + worley * 0.66, 0.82);
      detailErode = mix(cumulusBillow, fbmLow * 0.44 + cirrusWisp * 0.64, anvilZone * 0.76);
    }

    // Live Navier-Stokes density & curl directly enrich cloud optical density & swirling tendrils!
    float cfdBoost = fs.density * 0.34 + fs.curl * 0.24 + fs.shear * 0.14;
    float erosionThresh = mix(0.26, 0.42, anvilZone);
    // Crisp sculpted cauliflower edges on core mesocyclone/turrets; silky feathery fade on outer cirrus!
    float erosionWidth = mix(0.28, 0.48, anvilZone);
    float dens = smoothstep(erosionThresh, erosionThresh + erosionWidth, macroShape + (detailErode - 0.48) * 0.88 + cfdBoost * 0.36);

    // Dense brooding core for strong Beer-Lambert self-shadowing; whisper-soft feathered outer cirrus
    float densityScale = mix(0.42, 0.14, anvilZone) * (0.94 + uEnergy * 0.14);
    float finalDens = dens * densityScale * (0.82 + 0.34 * striationCarve);

    // Pack height/strata blend for shading (0 = brooding wall-cloud belly/collar trough, 1 = sunlit upper anvil)
    float collarBias = mix(0.76, 1.08, smoothstep(0.38, 1.32, striationCarve));
    float shadeH = clamp(((y - 4.0) / 28.5) * mix(1.0, collarBias, mesoY * 0.75) + mamCell * 0.08, 0.0, 1.0);
    return vec2(max(finalDens, 0.0), shadeH);
  }

  // ---------------- C. VOLUMETRIC LIGHT MARCH (BEER-LAMBERT + POWDER SUGAR) ----------------
  float marchSunOpticalDepth(vec3 pos, vec3 sunDir) {
    float od = 0.0;
    int steps = int(uLightSteps);
    float stepLen = 2.6;
    for (int i = 0; i < 6; i++) {
      if (i >= steps) break;
      float t = (float(i) + 0.45) * stepLen;
      vec2 ds = evalSupercellDensity(pos + sunDir * t, false);
      od += ds.x * stepLen;
      stepLen *= 1.42;
      if (od > 6.5) break;
    }
    return od;
  }

  // ---------------- D. RAYMARCHED GREAT PLAINS PRAIRIE & DISTANT RIDGES ----------------
  // Authentic kilometer-scale Great Plains horizon (ZERO giant rocks, ZERO oversized mud cracks!)
  float prairieHeight(vec2 xz) {
    // Broad rolling multi-kilometer High Plains swells (0.5..1.8m gentle relief)
    float swell1 = (vnoise2(xz * 0.0085 + vec2(3.2, 7.4)) - 0.5) * 1.45;
    float swell2 = (vnoise2(xz * 0.022 + vec2(11.7, 2.9)) - 0.5) * 0.48;
    // Very faint distant High Plains ridge/bluff line far at the horizon flanks
    float distZ = 1.0 - smoothstep(-140.0, -58.0, xz.y);
    float wing = smoothstep(18.0, 95.0, abs(xz.x));
    float ridgeNoise = smoothstep(0.42, 0.82, vnoise2(xz * 0.011 + vec2(5.8, 1.3)));
    float farRidge = ridgeNoise * 3.8 * distZ * (0.28 + 0.72 * wing);
    return swell1 + swell2 + farRidge;
  }

  float marchPrairie(vec3 ro, vec3 rd, float maxT) {
    if (rd.y >= 0.015) return -1.0;
    // Fast analytic starting intersection with upper prairie envelope y = 5.5
    float tStart = max(1.0, (5.5 - ro.y) / min(rd.y, -0.002));
    if (tStart > maxT) return -1.0;

    float t = tStart;
    float prevT = t;
    int steps = int(uTerrainSteps);
    for (int i = 0; i < 48; i++) {
      if (i >= steps || t > maxT) break;
      vec3 p = ro + rd * t;
      float h = p.y - prairieHeight(p.xz);
      if (h < max(0.012, 0.002 * t)) {
        float lo = prevT;
        float hi = t;
        for (int b = 0; b < 4; b++) {
          float mid = 0.5 * (lo + hi);
          vec3 mp = ro + rd * mid;
          if (mp.y - prairieHeight(mp.xz) < 0.0) hi = mid; else lo = mid;
        }
        return 0.5 * (lo + hi);
      }
      prevT = t;
      t += clamp(h * 0.62, max(0.18, 0.008 * t), 10.0);
    }
    if (rd.y < -0.003) {
      float tPlane = (0.0 - ro.y) / rd.y;
      if (tPlane > 1.0 && tPlane < maxT) return tPlane;
    }
    return -1.0;
  }

  vec3 shadeGreatPlains(vec3 p, vec3 rd, vec3 sunDir, float dist, float pixelRad) {
    float eps = max(0.25, dist * pixelRad * 2.2);
    float hL = prairieHeight(p.xz - vec2(eps, 0.0));
    float hR = prairieHeight(p.xz + vec2(eps, 0.0));
    float hD = prairieHeight(p.xz - vec2(0.0, eps));
    float hU = prairieHeight(p.xz + vec2(0.0, eps));
    vec3 N = safeNorm(vec3(hL - hR, 2.0 * eps, hD - hU));
    vec3 V = -rd;

    // Kilometer-scale Great Plains agricultural quilt & rolling tallgrass tonal variation
    // Strictly smooth natural aerial bands — ZERO Voronoi cracks, ZERO giant mud-crack textures!
    float worldFootprint = dist * pixelRad;
    float fieldFade = 1.0 - smoothstep(28.0, 165.0, dist);
    float macroBiome = vnoise2(p.xz * 0.014 + vec2(1.4, 8.2));
    // Authentic kilometer-scale Great Plains farmland section quilt & dark prairie shelterbelts
    vec2 secUv = p.xz * 0.036;
    vec2 secCell = floor(secUv);
    vec2 secF = fract(secUv);
    float patchTone = vnoise2(secCell * 1.37 + vec2(4.1, 9.2));
    float borderX = min(secF.x, 1.0 - secF.x);
    float borderZ = min(secF.y, 1.0 - secF.y);
    float treeLineEdge = 1.0 - smoothstep(0.0, max(0.035, worldFootprint * 0.04), min(borderX, borderZ));
    float patchMix = smoothstep(worldFootprint * 1.8, worldFootprint * 5.2, 14.0) * 0.44 * fieldFade;

    // Subtle directional crop-row tonal variation (Nyquist-safe)
    float rowDir = step(0.5, fract(patchTone * 7.31));
    float rowCoord = mix(p.x, p.z, rowDir) * 0.72;
    float rowNyq = smoothstep(worldFootprint * 2.2, worldFootprint * 6.5, 0.55) * (1.0 - smoothstep(14.0, 62.0, dist));
    float cropRows = sin(rowCoord) * 0.075 * rowNyq;

    // Fine distant grass/crop micro-sheen strictly Nyquist-attenuated
    float microNyq = smoothstep(worldFootprint * 2.4, worldFootprint * 8.0, 0.75) * (1.0 - smoothstep(14.0, 58.0, dist));
    float grassMottle = (vnoise2(p.xz * 0.45) - 0.5) * 0.14 * microNyq;

    vec3 darkGrass = vec3(0.018, 0.028, 0.020);
    vec3 dryPrairie = vec3(0.048, 0.041, 0.024);
    vec3 dampSoil = vec3(0.013, 0.015, 0.019);
    vec3 shelterbelt = vec3(0.008, 0.014, 0.011);
    vec3 albedo = mix(darkGrass, dryPrairie, smoothstep(0.24, 0.78, macroBiome));
    albedo = mix(albedo, dampSoil, patchTone * patchMix) * (1.0 + grassMottle + cropRows);
    albedo = mix(albedo, shelterbelt, treeLineEdge * 0.55 * fieldFade);

    // Iconic Great Plains scale anchor: subtle rain-slicked straight two-lane highway receding toward the storm!
    float roadCenterX = 5.4 + (p.z - 22.0) * 0.052;
    float dRoad = abs(p.x - roadCenterX);
    float roadAa = max(worldFootprint * 1.5, 0.08);
    float roadMask = (1.0 - smoothstep(0.88 - roadAa, 0.98 + roadAa, dRoad)) * (1.0 - smoothstep(85.0, 175.0, dist));
    float shoulderMask = (1.0 - smoothstep(1.25 - roadAa, 1.48 + roadAa, dRoad)) * (1.0 - roadMask) * (1.0 - smoothstep(55.0, 125.0, dist));
    float dashPattern = smoothstep(0.40, 0.56, fract(p.z * 0.24));
    float centerLine = (1.0 - smoothstep(0.03, 0.07 + roadAa * 0.45, dRoad)) * dashPattern * (1.0 - smoothstep(12.0, 54.0, dist));
    float edgeLine = (1.0 - smoothstep(0.025, 0.065 + roadAa * 0.45, abs(dRoad - 0.74))) * (1.0 - smoothstep(14.0, 62.0, dist));

    albedo = mix(albedo, vec3(0.028, 0.026, 0.022), shoulderMask * 0.65);
    albedo = mix(albedo, vec3(0.015, 0.017, 0.021), roadMask * 0.92);
    albedo = mix(albedo, vec3(0.26, 0.20, 0.08), centerLine * 0.62 * roadMask);
    albedo = mix(albedo, vec3(0.18, 0.19, 0.20), edgeLine * 0.42 * roadMask);

    // Storm cloud canopy casts massive dark shadow directly underneath the supercell core!
    float stormDist = length(p.xz - STORM_CENTER.xz);
    float stormShadow = mix(0.16, 1.0, smoothstep(18.0, 76.0, stormDist));
    float sunDiff = max(dot(N, sunDir), 0.0) * stormShadow;

    float rigSun = uStageRig > 2.5 ? 0.24 : (uStageRig > 0.5 && uStageRig < 1.5 ? 1.24 : 1.0);
    vec3 duskSunCol = tintStorm(vec3(0.92, 0.46, 0.20), 0.55) * rigSun;
    vec3 stormSkyFill = tintStorm(vec3(0.072, 0.104, 0.145), 0.48);

    // Subtle rain-slicked dusk grazing Fresnel sheen (stronger on wet asphalt highway & storm-soaked ground)
    float fresnel = safePow(1.0 - max(dot(N, V), 0.0), 4.0);
    float wetPatch = (1.0 - smoothstep(12.0, 42.0, stormDist)) * 0.48 + 0.14 + roadMask * 0.65;
    vec3 sheen = mix(vec3(0.09, 0.13, 0.19), duskSunCol * 0.48, smoothstep(-0.2, 0.85, dot(rd, sunDir))) * fresnel * wetPatch * 0.52;

    // Tightly localized ground reflection of internal sheet-lightning strictly beneath the storm core & wet highway!
    // (Prevents foreground plains from turning flat lavender during active lightning bursts!)
    float dFA = length(p - uFlashPosA);
    float dFB = length(p - uFlashPosB);
    float stormCoreProx = 1.0 - smoothstep(14.0, 62.0, stormDist);
    float lBounce = (exp(-dFA * 0.056) * uLightningA + exp(-dFB * 0.060) * uLightningB * 0.65) * (0.28 + 0.72 * stormCoreProx);
    vec3 flashGroundCol = vec3(0.32, 0.38, 0.82) * lBounce * (0.14 + 0.52 * fresnel + roadMask * 0.55);

    vec3 col = albedo * (stormSkyFill * (0.52 + 0.48 * N.y) + duskSunCol * sunDiff * 0.74) + sheen + flashGroundCol;
    return max(col, vec3(0.0));
  }

  // ---------------- E. TWILIGHT GREAT PLAINS STORM SKY ----------------
  vec3 evalStormSky(vec3 rd, vec3 sunDir) {
    float up = clamp(rd.y, 0.0, 1.0);
    float sunDot = clamp(dot(rd, sunDir), -1.0, 1.0);

    float rigBright = uStageRig > 2.5 ? 0.28 : (uStageRig > 0.5 && uStageRig < 1.5 ? 1.18 : 1.0);
    vec3 zenithCol = tintStorm(vec3(0.014, 0.026, 0.058), 0.45);
    vec3 midSkyCol = tintStorm(vec3(0.052, 0.082, 0.128), 0.55);
    vec3 horCool   = tintStorm(vec3(0.115, 0.145, 0.185), 0.55);
    vec3 horWarm   = tintStorm(vec3(0.76, 0.34, 0.15), 0.62) * rigBright;

    float sunAz = smoothstep(-0.28, 0.92, sunDot);
    vec3 horCol = mix(horCool, horWarm, sunAz * 0.74 + 0.14);

    vec3 sky = mix(horCol, midSkyCol, smoothstep(0.0, 0.24, up));
    sky = mix(sky, zenithCol, smoothstep(0.18, 0.72, up));

    // Low copper-gold sunset break peeking beneath the distant western horizon
    float mieGlow = hgPhase(sunDot, 0.68) * 0.16 * (1.0 - smoothstep(0.18, 0.58, up));
    sky += tintStorm(vec3(1.18, 0.52, 0.22), 0.62) * mieGlow * (0.82 + uAnvilGlow * 0.42) * rigBright;

    // Subtle high twilight cirrus deck framing the monumental supercell
    if (rd.y > 0.04) {
      vec2 suv = rd.xz / (rd.y + 0.32) * 1.1 + vec2(-uSimTime * 0.010, uSimTime * 0.004);
      float w = vnoise2(suv * vec2(1.4, 3.2)) * 0.6 + vnoise2(suv * vec2(3.1, 6.8) + 4.3) * 0.4;
      float cirrus = smoothstep(0.56, 0.86, w) * smoothstep(0.04, 0.16, rd.y) * (1.0 - smoothstep(0.42, 0.78, rd.y));
      vec3 cirrusCol = mix(vec3(0.14, 0.18, 0.26), horWarm * 0.95, sunAz);
      sky = mix(sky, cirrusCol, cirrus * 0.26);
    }

    // Subtle sky scattering glow during strong internal sheet-lightning bursts
    float stormDir = smoothstep(0.42, 0.96, dot(rd, safeNorm(uFlashPosA - uCamPos)));
    sky += vec3(0.16, 0.20, 0.46) * (uLightningA * 0.45 + uLightningB * 0.28) * stormDir;

    return max(sky, vec3(0.0));
  }

  // ---------------- F. VOLUMETRIC RAIN / HAIL PRECIPITATION CURTAINS (VIRGA) ----------------
  vec4 marchRainCurtains(vec3 ro, vec3 rd, vec3 sunDir, float maxDist, float jitter) {
    // Bounding range around flanking precipitation core (sweeping forward-flank rain/hail shaft + rear virga)
    float tNear = 28.0;
    float tFar = min(maxDist, 112.0);
    if (tFar <= tNear + 1.0 || rd.y > 0.24) return vec4(0.0, 0.0, 0.0, 1.0);

    int steps = int(uRainSteps);
    float dt = (tFar - tNear) / float(steps);
    float softJitter = 0.5 + (jitter - 0.5) * 0.55;
    vec3 accum = vec3(0.0);
    float trans = 1.0;

    vec2 rainCenter1 = STORM_CENTER.xz + vec2(16.5, -2.5);
    vec2 rainCenter2 = STORM_CENTER.xz + vec2(-22.5, -7.5);

    for (int i = 0; i < 16; i++) {
      if (i >= steps || trans < 0.18) break;
      float t = tNear + (float(i) + softJitter) * dt;
      if (t >= maxDist) break;
      vec3 p = ro + rd * t;
      if (p.y < -0.5 || p.y > 14.5) continue;

      // Wind-slanted rain shaft coordinates + slight rain-foot flare near ground contact
      float footFlare = 1.0 + (1.0 - smoothstep(0.0, 3.6, p.y)) * 0.34;
      vec2 slantXZ = p.xz + vec2(p.y * 0.36, p.y * 0.08);
      float r1 = length((slantXZ - rainCenter1) / (vec2(17.5, 12.5) * footFlare));
      float r2 = length((slantXZ - rainCenter2) / (vec2(14.5, 11.0) * footFlare));
      float coreEnv = max(1.0 - smoothstep(0.26, 1.0, r1), (1.0 - smoothstep(0.32, 1.0, r2)) * 0.62);
      if (coreEnv < 0.02) continue;

      float vertEnv = smoothstep(-0.3, 1.2, p.y) * (1.0 - smoothstep(7.8, 13.8, p.y));
      // Falling wind-sheared rain streak curtains + soft ground-splash mist veil
      float streak1 = vnoise2(vec2(slantXZ.x * 0.44 + slantXZ.y * 0.18, p.y * 0.12 + uTime * 1.55));
      float streak2 = vnoise2(vec2(slantXZ.x * 0.96 - slantXZ.y * 0.25, p.y * 0.24 + uTime * 2.25));
      float streaks = smoothstep(0.20, 0.80, streak1 * 0.62 + streak2 * 0.38);
      float groundMist = (1.0 - smoothstep(0.0, 3.2, p.y)) * 0.52;

      float dens = coreEnv * vertEnv * (streaks + groundMist) * 0.078;
      if (dens > 0.0008) {
        float stepTrans = exp(-dens * dt);
        float sunScatter = smoothstep(-0.2, 0.9, dot(rd, sunDir));
        vec3 rainBase = tintStorm(vec3(0.032, 0.052, 0.074), 0.48);
        vec3 rainRim = tintStorm(vec3(0.52, 0.27, 0.14), 0.55) * sunScatter * 0.36;
        // Internal sheet-lightning illumination glowing softly through the descending rain curtain!
        float dFA = length(p - uFlashPosA);
        float dFB = length(p - uFlashPosB);
        float flashRain = exp(-dFA * 0.044) * uLightningA + exp(-dFB * 0.046) * uLightningB * 0.70;
        vec3 rainCol = rainBase + rainRim + vec3(0.46, 0.54, 1.15) * flashRain * 0.58;

        accum += trans * rainCol * (1.0 - stepTrans);
        trans *= stepTrans;
      }
    }
    return vec4(accum, trans);
  }

  // ---------------- G. MAIN 3D VOLUMETRIC SUPERCELL RAYMARCHER ----------------
  // Intersects ray with world-space storm bounding box (x: +-96, y: 2.5..37, z: -130..+8)
  vec2 intersectBox(vec3 ro, vec3 rd, vec3 bMin, vec3 bMax) {
    vec3 invD = 1.0 / (rd + vec3(1e-7));
    vec3 t0 = (bMin - ro) * invD;
    vec3 t1 = (bMax - ro) * invD;
    vec3 tSmall = min(t0, t1);
    vec3 tBig = max(t0, t1);
    float tEnter = max(max(tSmall.x, tSmall.y), tSmall.z);
    float tExit = min(min(tBig.x, tBig.y), tBig.z);
    return vec2(max(tEnter, 0.0), tExit);
  }

  vec4 marchSupercellVolume(vec3 ro, vec3 rd, vec3 sunDir, float maxDist, float jitter) {
    // Tight bounding volume around the storm architecture cuts step length ~35% for silky grain-free 1:1 crops
    vec3 bMin = STORM_CENTER + vec3(-86.0, 2.8, -50.0);
    vec3 bMax = STORM_CENTER + vec3( 86.0, 35.6,  42.0);
    vec2 hit = intersectBox(ro, rd, bMin, bMax);
    float tStart = max(hit.x, 4.0);
    float tEnd = min(hit.y, maxDist);
    if (tEnd <= tStart + 0.5) return vec4(0.0, 0.0, 0.0, 1.0);

    int steps = int(uCloudSteps);
    float dt = (tEnd - tStart) / float(steps);
    float softJitter = 0.5 + (jitter - 0.5) * 0.55;
    float cosTheta = clamp(dot(rd, sunDir), -1.0, 1.0);
    float phase = dualLobeHG(cosTheta);

    float rigSun = uStageRig > 2.5 ? 0.24 : (uStageRig > 0.5 && uStageRig < 1.5 ? 1.24 : 1.0);

    // Twisters / Fury Road chiaroscuro storm palette:
    //   - Brooding ominous storm-teal / deep charcoal-slate wall-cloud bellies
    //   - Moody dark storm-indigo mid-shelves
    //   - Crisp molten silver-amber backlit upper anvil & turret crowns
    vec3 deepBellyCol  = tintStorm(vec3(0.014, 0.029, 0.044), 0.42);
    vec3 hailCoreTeal  = tintStorm(vec3(0.018, 0.068, 0.072), 0.46);
    vec3 midStormCol   = tintStorm(vec3(0.046, 0.074, 0.106), 0.55);
    vec3 upperSkyFill  = tintStorm(vec3(0.112, 0.142, 0.198), 0.52);
    vec3 sunLitCol     = tintStorm(vec3(1.88, 1.02, 0.50), 0.60) * rigSun * (0.94 + uAnvilGlow * 0.36);
    vec3 silverRimCol  = tintStorm(vec3(2.35, 1.48, 0.84), 0.56) * rigSun * (0.90 + uAnvilGlow * 0.42);

    vec3 accum = vec3(0.0);
    float trans = 1.0;

    for (int i = 0; i < 64; i++) {
      if (i >= steps || trans < 0.015) break;
      float t = tStart + (float(i) + softJitter) * dt;
      if (t >= maxDist) break;
      vec3 p = ro + rd * t;

      vec2 ds = evalSupercellDensity(p, true);
      float dens = ds.x;
      if (dens > 0.0012) {
        float shadeH = ds.y;

        // 1. Directional Sun Optical Depth -> Deep Beer-Lambert + Powder-Sugar Multi-Scattering!
        float sunOd = marchSunOpticalDepth(p, sunDir);
        float beer = exp(-sunOd * 1.55);
        // Powder-sugar effect: exp(-od) * (1.0 - exp(-2.0 * od)) accentuates billowing cauliflower folds!
        float powder = 1.0 - exp(-2.0 * max(sunOd, 0.05));
        float multiOct = 0.11 * exp(-sunOd * 0.34);
        float directEnergy = mix(beer, beer * powder * 2.55, 0.62) + multiOct;

        // Crisp backlit silver-amber rim strictly on sunlit anvil crowns & convective turret edges
        float rimStrength = smoothstep(0.30, 0.96, shadeH) * (0.42 + 1.88 * phase);
        vec3 sunDirect = mix(sunLitCol, silverRimCol, smoothstep(0.45, 0.95, cosTheta)) * directEnergy * (0.36 + 0.64 * rimStrength);
        // Gentle HDR shoulder prevents left backlit anvil lobe from clipping to flat white
        sunDirect = sunDirect / (1.0 + sunDirect * 0.36);

        // 2. Vertical Ambient Gradient: ominous storm-teal belly -> brooding slate-indigo -> twilight dusk top
        float heightMix = smoothstep(0.04, 0.52, shadeH);
        float topMix = smoothstep(0.48, 0.96, shadeH);
        float coreRad = length(p.xz - STORM_CENTER.xz);
        float hailTint = (1.0 - smoothstep(0.0, 0.38, shadeH)) * (1.0 - smoothstep(8.0, 30.0, coreRad));
        vec3 ambientCol = mix(deepBellyCol, hailCoreTeal, hailTint * 0.72);
        ambientCol = mix(ambientCol, midStormCol, heightMix);
        ambientCol = mix(ambientCol, upperSkyFill, topMix);
        // Subtle warm twilight horizon under-bounce strictly on the lowest western wall-cloud rim
        float westBounce = smoothstep(-0.1, 0.85, dot(safeNorm(p - STORM_CENTER), sunDir)) * (1.0 - smoothstep(0.0, 0.40, shadeH));
        ambientCol += tintStorm(vec3(0.32, 0.14, 0.07), 0.55) * westBounce * 0.30 * rigSun;

        // 3. REAL INTERNAL VOLUMETRIC SHEET-LIGHTNING SCATTERING (ZERO CARTOON ZIGZAG BOLTS!)
        // Electric violet-white point flashes buried inside dark sculpted mesocyclone crevices!
        vec3 lightningLight = vec3(0.0);
        if (uLightningA > 0.01) {
          vec3 toA = uFlashPosA - p;
          float dA = length(toA);
          float attenA = exp(-dA * 0.082) / (1.0 + dA * dA * 0.0055);
          // Sample midpoint cloud opacity toward flash so dense folds carve dramatic dark silhouettes!
          float midDensA = evalSupercellDensity(p + toA * 0.42, false).x;
          float transA = exp(-midDensA * min(dA, 18.0) * 0.95);
          float phaseA = 0.52 + 0.48 * hgPhase(dot(rd, safeNorm(toA)), 0.54);
          vec3 colA = mix(vec3(0.46, 0.56, 1.95), vec3(2.45, 2.38, 3.85), exp(-dA * 0.11));
          lightningLight += colA * attenA * (0.18 + 0.82 * transA) * phaseA * uLightningA * 4.4;
        }
        if (uLightningB > 0.01) {
          vec3 toB = uFlashPosB - p;
          float dB = length(toB);
          float attenB = exp(-dB * 0.086) / (1.0 + dB * dB * 0.0060);
          float midDensB = evalSupercellDensity(p + toB * 0.42, false).x;
          float transB = exp(-midDensB * min(dB, 18.0) * 0.95);
          vec3 colB = mix(vec3(0.42, 0.64, 1.85), vec3(2.15, 2.25, 3.55), exp(-dB * 0.11));
          lightningLight += colB * attenB * (0.18 + 0.82 * transB) * uLightningB * 3.4;
        }

        // Subtle dark twilight perspective blend (keeps rich deep storm chiaroscuro instead of milky washout!)
        float aerial = 1.0 - exp(-max(t - 32.0, 0.0) * 0.0038);
        vec3 hazeTint = mix(vec3(0.036, 0.054, 0.082), tintStorm(vec3(0.28, 0.16, 0.12), 0.52), smoothstep(-0.2, 0.88, cosTheta) * 0.50);

        vec3 stepRad = ambientCol + sunDirect + lightningLight;
        stepRad = mix(stepRad, hazeTint, clamp(aerial * 0.30, 0.0, 0.36));

        // Analytic Beer-Lambert step integration (energy-conserving, zero banding!)
        float stepTrans = exp(-dens * dt);
        vec3 integScatter = stepRad * (1.0 - stepTrans);
        accum += trans * integScatter;
        trans *= stepTrans;
      }
    }

    return vec4(accum, trans);
  }

  void main() {
    vec2 res = max(uResolution, vec2(1.0));
    vec2 ndc = vUv * 2.0 - 1.0;
    float aspect = res.x / res.y;

    // Locked vertical FOV camera basis (heroic 4:3 anchor -> panoramic 21:9 & 32:9 @ 5K!)
    vec3 ro = uCamPos;
    vec3 forward = safeNorm(uCamTarget - ro);
    vec3 right = safeNorm(cross(forward, vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(right, forward);

    vec3 rd = safeNorm(forward + (right * (ndc.x * aspect) + up * ndc.y) * uTanHalfFov);
    float pixelRad = (2.0 * uTanHalfFov) / max(res.y, 480.0);
    float jitter = sampleBlueJitter(gl_FragCoord.xy);
    vec3 sunDir = getSunDir();

    // 1. Raymarch Twilight Sky & Kilometer-Scale Great Plains Prairie Horizon
    vec3 skyCol = evalStormSky(rd, sunDir);
    float tGround = marchPrairie(ro, rd, 240.0);
    float sceneDepth = tGround > 0.0 ? tGround : 240.0;

    vec3 bgCol = skyCol;
    if (tGround > 0.0) {
      vec3 gp = ro + rd * tGround;
      bgCol = shadeGreatPlains(gp, rd, sunDir, tGround, pixelRad);
      // Thick moody Great Plains twilight storm-haze blending prairie seamlessly into the horizon!
      float fogAmt = 1.0 - exp(-safePow(max(tGround - 12.0, 0.0) * 0.0082, 1.28));
      float horizonBlend = smoothstep(145.0, 232.0, tGround);
      vec3 mistCol = mix(
        tintStorm(vec3(0.075, 0.105, 0.145), 0.52),
        tintStorm(vec3(0.42, 0.22, 0.14), 0.58),
        smoothstep(-0.2, 0.9, dot(rd, sunDir)) * 0.58
      );
      bgCol = mix(bgCol, mistCol, clamp(fogAmt, 0.0, 0.88));
      bgCol = mix(bgCol, skyCol, horizonBlend);
    }

    // 2. Composite Translucent Volumetric Rain / Hail Precipitation Curtains (Virga)
    vec4 rain = marchRainCurtains(ro, rd, sunDir, sceneDepth, jitter);
    vec3 col = bgCol * rain.a + rain.rgb;

    // 3. Composite True 3D Volumetric CFD-Coupled Supercell Mesocyclone & Anvil Cloud
    vec4 cloud = marchSupercellVolume(ro, rd, sunDir, sceneDepth, jitter);
    col = col * cloud.a + cloud.rgb;

    // Hard NaN/Inf & negative guard (Apple-Metal / WebGL2 HDR bloom safety)
    col = max(col, vec3(0.0));
    if (any(isnan(col)) || any(isinf(col))) {
      col = vec3(0.0);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;
function configureSupercellCfdEmitters(solver, simTime, drive) {
solver.resetEmitters();
const omega = simTime * (0.82 + drive.rotationSpeed * 0.55);
const updraft = drive.updraftForce;
const torque = drive.inflowTorque;
const shear = drive.shearEddyBoost;
for (let i = 0; i < 4; i++) {
const ang = omega + i * (Math.PI * 0.5);
const rad = 0.20 + 0.035 * Math.sin(omega * 1.15 + i * 1.7);
const cx = 0.50 + Math.cos(ang) * rad;
const cy = 0.50 + Math.sin(ang) * rad;
const tx = -Math.sin(ang);
const ty = Math.cos(ang);
const inX = -Math.cos(ang);
const inY = -Math.sin(ang);
solver.setEmitter(i, {
x: cx,
y: cy,
radius: 0.088,
fx: (tx * 2.65 + inX * 0.62) * torque,
fy: (ty * 2.65 + inY * 0.62) * torque,
temp: 1.05 + updraft * 0.45,
dyeR: 1.42 * (0.78 + updraft * 0.28),
dyeG: 1.08 * (0.72 + torque * 0.30),
dyeB: 0.0,
dyeA: 0.92,
active: 1.0,
});
}
const coreAng = omega * 1.35;
solver.setEmitter(4, {
x: 0.50 + Math.cos(coreAng) * 0.05,
y: 0.50 + Math.sin(coreAng) * 0.05,
radius: 0.115,
fx: -Math.sin(coreAng) * 1.85 * updraft,
fy: Math.cos(coreAng) * 1.85 * updraft,
temp: 1.35 + updraft * 0.55,
dyeR: 1.65,
dyeG: 1.32,
dyeB: 0.0,
dyeA: 1.0,
active: 1.0,
});
const shearAng = -omega * 0.62 + 0.8;
const shearRad = 0.34 + 0.04 * Math.cos(omega * 0.9);
solver.setEmitter(5, {
x: 0.50 + Math.cos(shearAng) * shearRad,
y: 0.50 + Math.sin(shearAng) * shearRad,
radius: 0.092,
fx: (-Math.sin(shearAng) * 2.15 + Math.cos(shearAng) * 0.85) * shear,
fy: (Math.cos(shearAng) * 2.15 + Math.sin(shearAng) * 0.85) * shear,
temp: 0.85 + shear * 0.35,
dyeR: 1.08,
dyeG: 1.24,
dyeB: 0.0,
dyeA: 0.82,
active: 1.0,
});
}
function buildSupercellVolumetricScene(scene, library, options = {}) {
const { renderer = null, qualityTier = 0, isSoftwareGl = false } = options || {};
const root = new THREE.Group();
root.name = 'supercell-mesocyclone-zero-polygon-volumetric';
scene.add(root);
const solver = new NavierStokesSolver(renderer, {
profile: 'storm',
aspect: 1.0,
qualityTier,
isSoftwareGl: Boolean(isSoftwareGl),
baseVelHeight: 256,
dyeMultiplier: 2.0,
jacobiIterations: 20,
wrapS: THREE.ClampToEdgeWrapping,
wrapT: THREE.ClampToEdgeWrapping,
});
const noiseTex = createSeamlessStormNoiseLUT(256);
const blueNoiseTex = library?.blueNoise || noiseTex;
const triGeo = new THREE.BufferGeometry();
triGeo.setAttribute(
'position',
new THREE.BufferAttribute(new Float32Array([
-1, -1, 0,
3, -1, 0,
-1, 3, 0,
]), 3)
);
let activeBudget = getSupercellRaymarchBudget(qualityTier, isSoftwareGl);
let lastDrive = computeSupercellAudioDrive({ energy: 0, bass: 0, mid: 0, high: 0, simTime: 4.0 }, 0, 'precision');
let stormAngle = 0.65;
let lastResolutionW = 1600;
let lastResolutionH = 1200;
const uniforms = {
uNoiseTex: { value: noiseTex },
uBlueNoiseTex: { value: blueNoiseTex },
uFluidVel: { value: solver.velocityTexture },
uFluidScalar: { value: solver.scalarTexture },
uFluidCurl: { value: solver.curlTexture },
uFluidEncoded: { value: solver.encodedMode ? 1.0 : 0.0 },
uFluidEncodeRange: { value: solver.encodeRange },
uResolution: { value: new THREE.Vector2(1600, 1200) },
uTime: { value: 4.0 },
uSimTime: { value: 4.0 },
uStormAngle: { value: stormAngle },
uAnvilGlow: { value: 0.25 },
uEnergy: { value: 0.0 },
uStageRig: { value: 0.0 },
uLightningA: { value: 0.0 },
uLightningB: { value: 0.0 },
uFlashPosA: { value: new THREE.Vector3(2.0, 16.5, -54.0) },
uFlashPosB: { value: new THREE.Vector3(-12.0, 21.0, -60.0) },
uCamPos: { value: new THREE.Vector3(0.0, 4.4, 22.0) },
uCamTarget: { value: new THREE.Vector3(0.0, 14.5, -58.0) },
uTanHalfFov: { value: Math.tan((42 * Math.PI) / 360) },
uTintColor: { value: new THREE.Color(0xffffff) },
uTintStrength: { value: 0.0 },
uCloudSteps: { value: activeBudget.cloudSteps },
uLightSteps: { value: activeBudget.lightSteps },
uRainSteps: { value: activeBudget.rainSteps },
uTerrainSteps: { value: activeBudget.terrainSteps },
};
const material = new THREE.ShaderMaterial({
uniforms,
vertexShader: SUPERCELL_VERTEX_SHADER,
fragmentShader: SUPERCELL_FRAGMENT_SHADER,
depthWrite: false,
depthTest: false,
toneMapped: false,
});
const fullscreenTriangle = new THREE.Mesh(triGeo, material);
fullscreenTriangle.frustumCulled = false;
fullscreenTriangle.renderOrder = 0;
root.add(fullscreenTriangle);
const syncFluidBindings = () => {
uniforms.uFluidVel.value = solver.velocityTexture;
uniforms.uFluidScalar.value = solver.scalarTexture;
uniforms.uFluidCurl.value = solver.curlTexture;
uniforms.uFluidEncoded.value = solver.encodedMode ? 1.0 : 0.0;
uniforms.uFluidEncodeRange.value = solver.encodeRange;
};
if (renderer) {
const initSteps = isSoftwareGl ? 60 : 80;
solver.warmup(renderer, initSteps, (s, _i, _tot, t) => {
const wDrive = computeSupercellAudioDrive({ bass: 0.42, mid: 0.36, high: 0.28, energy: 0.36, simTime: t + 1.0 }, 0, 'precision');
configureSupercellCfdEmitters(s, t + 1.0, wDrive);
}, 1 / 50);
syncFluidBindings();
}
return {
root,
scaleTier: SCALE_TIERS.TIER_1_COSMIC,
bgColor: 0x0a1019,
vFovDeg: 42,
initialTime: 5.5,
exposure: 1.02,
chromatic: 0.0008,
vignette: 0.28,
grain: 0.011,
anamorphic: 0.10,
anamorphicTint: 0x9eb4ff,
gradeSat: 1.06,
bloom: { threshold: 1.18, strength: 0.34, radius: 0.36 },
cameraConfig: { baseDist: 22.0, heroHalfWidth: 34.0, margin: 1.06, minFactor: 0.92, maxFactor: 1.28 },
warmup(ren, steps = 80, audioData = null, opts = {}) {
if (!ren) return;
const tier = opts.qualityTier ?? qualityTier;
const sw = opts.isSoftwareGl ?? Boolean(isSoftwareGl);
solver.syncBudget(ren, { aspect: 1.0, qualityTier: tier, isSoftwareGl: sw });
const b0 = audioData?.bass ?? 0.48;
const m0 = audioData?.mid ?? 0.40;
const h0 = audioData?.high ?? 0.32;
const e0 = audioData?.rmsLin ?? 0.42;
const warmSteps = Math.max(40, Math.min(120, Math.round(Number(steps) || 80)));
solver.warmup(ren, warmSteps, (s, _i, _tot, t) => {
const wDrive = computeSupercellAudioDrive({ bass: b0, mid: m0, high: h0, energy: e0, simTime: t + 1.0 }, 0, 'precision');
configureSupercellCfdEmitters(s, t + 1.0, wDrive);
}, 1 / 50);
syncFluidBindings();
},
update({
ballistics: b,
camera,
adaptiveDist,
yaw,
pitch,
dt = 1 / 60,
stageRig = 0,
ballisticsMode = 'precision',
pointer = null,
qualityTier: liveTier,
colorTintHex,
colorTintStrength,
resolutionWidth,
resolutionHeight,
}) {
const tier = Number.isFinite(liveTier) ? liveTier : qualityTier;
activeBudget = getSupercellRaymarchBudget(tier, isSoftwareGl);
uniforms.uCloudSteps.value = activeBudget.cloudSteps;
uniforms.uLightSteps.value = activeBudget.lightSteps;
uniforms.uRainSteps.value = activeBudget.rainSteps;
uniforms.uTerrainSteps.value = activeBudget.terrainSteps;
if (resolutionWidth > 0 && resolutionHeight > 0) {
lastResolutionW = resolutionWidth;
lastResolutionH = resolutionHeight;
uniforms.uResolution.value.set(resolutionWidth, resolutionHeight);
}
const safeDt = Math.max(0.004, Math.min(0.05, Number(dt) || 1 / 60));
const drive = computeSupercellAudioDrive(b, stageRig, ballisticsMode);
lastDrive = drive;
stormAngle += safeDt * drive.rotationSpeed;
uniforms.uTime.value = b.time;
uniforms.uSimTime.value = b.simTime;
uniforms.uStormAngle.value = stormAngle;
uniforms.uAnvilGlow.value = drive.anvilGlowBoost;
uniforms.uEnergy.value = clampRange(b.energy ?? 0, 0, 1.5);
uniforms.uStageRig.value = Number(stageRig) || 0;
configureSupercellCfdEmitters(solver, b.simTime, drive);
if (pointer && pointer.active > 0.01) {
const wakeForce = 6.5 * drive.modeGain;
solver.setPointerWake({
x: pointer.u,
y: pointer.v,
dx: pointer.du * wakeForce,
dy: pointer.dv * wakeForce,
radius: 0.055,
active: Math.min(0.65, pointer.active),
dyeR: 0.55,
dyeG: 0.65,
dyeB: 0.0,
dyeA: 0.45,
});
}
solver.setDynamicParams({
swirlStrength: drive.swirlStrength,
buoyancy: drive.buoyancy,
vorticityStrength: drive.vorticityStrength,
advectScale: 1.02 + drive.liveDrive * 0.28,
});
const seedA = (b.lightningSeed || 0) * 2.9 + Math.floor(b.simTime * 1.15) * 1.73;
const seedB = seedA * 1.61 + 2.4;
uniforms.uFlashPosA.value.set(
Math.cos(seedA) * 10.5,
12.5 + Math.abs(Math.sin(seedA * 1.3)) * 6.5,
-50.0 + Math.sin(seedA) * 5.5
);
uniforms.uFlashPosB.value.set(
Math.cos(seedB) * 18.0 + 3.0,
19.5 + Math.abs(Math.cos(seedB * 1.1)) * 5.5,
-53.0 + Math.sin(seedB) * 6.5
);
uniforms.uLightningA.value = drive.lightningA;
uniforms.uLightningB.value = drive.lightningB;
if (colorTintHex && colorTintStrength > 0.001) {
uniforms.uTintColor.value.set(colorTintHex);
uniforms.uTintStrength.value = Math.max(0.0, Math.min(0.84, colorTintStrength));
} else {
uniforms.uTintColor.value.setHex(0xffffff);
uniforms.uTintStrength.value = 0.0;
}
const driftX = Math.sin(b.slowTime * 0.085) * 3.8 + yaw * 14.0 + (b.tremorX || 0) * 2.2;
const camY = Math.max(2.6, 4.4 + Math.cos(b.slowTime * 0.075) * 0.35 + pitch * 3.2 + (b.tremorY || 0) * 1.4);
const camZ = 22.0 + (adaptiveDist - 22.0) * 0.36;
const targetX = yaw * 6.5;
const targetY = 14.5 + pitch * 4.0;
const targetZ = -58.0;
uniforms.uCamPos.value.set(driftX, camY, camZ);
uniforms.uCamTarget.value.set(targetX, targetY, targetZ);
uniforms.uTanHalfFov.value = Math.tan(((camera?.fov || 42) * Math.PI) / 360);
if (camera) {
camera.position.set(driftX, camY, camZ);
camera.lookAt(targetX, targetY, targetZ);
}
return {
shockCenterX: 0.5,
shockCenterY: 0.45,
shockRadius: 0.0,
shockStrength: 0.0,
godRayStrength: 0.0,
anamorphic: 0.09 + drive.lightningA * 0.14,
};
},
preRender(ren, _cam, { qualityTier: liveTier = 0, isSoftwareGl: sw = false, dt = 1 / 60, time = 0 } = {}) {
const reallocated = solver.syncBudget(ren, { aspect: 1.0, qualityTier: liveTier, isSoftwareGl: sw });
if (reallocated) {
solver.warmup(ren, sw ? 56 : 80, (s, _i, _tot, t) => {
configureSupercellCfdEmitters(s, t + 1.0, lastDrive);
}, 1 / 50);
}
solver.step(ren, dt, time);
syncFluidBindings();
},
getFluidTelemetry() {
return solver.getTelemetry();
},
getSceneMetrics() {
const fluid = solver.getTelemetry();
return {
pipeline: 'zero-polygon-cfd-volumetric-raymarch',
polygonMeshes: 0,
billboardCards: 0,
fullscreenTriangles: 1,
qualityTier: activeBudget.qualityTier,
cloudSteps: activeBudget.cloudSteps,
lightSteps: activeBudget.lightSteps,
rainSteps: activeBudget.rainSteps,
terrainSteps: activeBudget.terrainSteps,
cfdGrid: [fluid.velWidth, fluid.velHeight],
cfdDyeGrid: [fluid.dyeWidth, fluid.dyeHeight],
jacobiIterations: fluid.jacobiIterations,
cfdStepCount: fluid.stepCount,
resolution: [lastResolutionW, lastResolutionH],
};
},
dispose() {
scene.remove(root);
solver.dispose();
triGeo.dispose();
material.dispose();
noiseTex.dispose();
},
};
}

return { SUPERCELL_MIN_CLOUD_STEPS, SUPERCELL_MAX_CLOUD_STEPS, SUPERCELL_VERTEX_SHADER, SUPERCELL_FRAGMENT_SHADER, getSupercellRaymarchBudget, computeSupercellAudioDrive, buildSupercellVolumetricScene };
})();
if(!__mods["cinema-scenes-fluid.js"])__mods["cinema-scenes-fluid.js"]=(function(){
const THREE = __mods["../../node_modules/three/build/three.module.js"];
const { SCALE_TIERS } = __mods["audio-ballistics.js"];
const { createAtmosphereSky } = __mods["atmosphere-sky.js"];
const { createVolumetricStrataLayer } = __mods["volumetric-strata.js"];
const { NavierStokesSolver } = __mods["fluid-solver.js"];
const { buildSupercellVolumetricScene } = __mods["cinema-supercell-raymarch.js"];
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
function fluidImpulseGain(ballisticsMode) {
if (ballisticsMode === 'fast') return 1.18;
if (ballisticsMode === 'smooth') return 0.78;
if (ballisticsMode === 'analog') return 0.66;
return 1.0;
}
function buildAbyssalInkGoldScene(scene, library, options = {}) {
const disposables = [];
const track = (obj) => { disposables.push(obj); return obj; };
const renderer = options.renderer || null;
const initAspect = Math.max(1.0, Math.min(3.6, Number(options.aspect) || 16 / 9));
scene.background = new THREE.Color(0x030305);
scene.fog = null;
scene.environment = library.envRT.texture;
const solver = track(new NavierStokesSolver(renderer, {
profile: 'ink',
aspect: initAspect,
qualityTier: options.qualityTier ?? 0,
isSoftwareGl: Boolean(options.isSoftwareGl),
baseVelHeight: 160,
dyeMultiplier: 1.5,
jacobiIterations: 12,
}));
const configureInkEmitters = (s, t, bass, mid, high, gain = 1.0, trans = 0, groove = 0) => {
s.resetEmitters();
const slow = t * 0.56;
const bassLift = (0.95 + groove * 1.15 + bass * 0.45) * gain;
const shearPush = (1.05 + mid * 0.72 + high * 0.48 + trans * 1.45) * gain;
const jetSnap = 1.0 + trans * 0.95 + groove * 0.35;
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
function buildPelagicSwellScene(scene, library, options = {}) {
const disposables = [];
const track = (obj) => { disposables.push(obj); return obj; };
const renderer = options.renderer || null;
const initAspect = Math.max(1.0, Math.min(3.6, Number(options.aspect) || 16 / 9));
scene.background = new THREE.Color(0x030812);
scene.fog = new THREE.FogExp2(0x06101e, 0.0052);
scene.environment = library.envRT.texture;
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
dyeR: (1.28 + high * 0.58) * (0.80 + bass * 0.42),
dyeG: (1.35 + bass * 0.95) * (0.78 + mid * 0.50),
dyeB: 0.0,
dyeA: 0.90,
active: 1.0,
});
}
};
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
const sprayCount = 4200;
const rand = mulberry32(6143);
const sprayGeo = track(new THREE.BufferGeometry());
const sPos = new Float32Array(sprayCount * 3);
const sAttr = new Float32Array(sprayCount * 4);
for (let i = 0; i < sprayCount; i++) {
sPos[i * 3] = (rand() - 0.5) * 165.0;
sPos[i * 3 + 1] = 0.2 + rand() * 3.8;
sPos[i * 3 + 2] = -6.0 - rand() * 88.0;
sAttr[i * 4] = rand();
sAttr[i * 4 + 1] = 0.4 + rand();
sAttr[i * 4 + 2] = 0.7 + rand() * 1.4;
sAttr[i * 4 + 3] = rand();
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
if (stageRig === 1) {
sky.uniforms.uSunIntensity.value = 1.32;
sky.uniforms.uHorizonColor.value.setHex(0x273e58);
sky.uniforms.uAlpenglowColor.value.setHex(0x9ec0e8);
oceanUniforms.uSkyHorizon.value.setHex(0x2d4868);
oceanUniforms.uMoonTint.value.setHex(0xd4e8ff);
oceanUniforms.uFogColor.value.setHex(0x0b1829);
} else if (stageRig === 2) {
sky.uniforms.uSunIntensity.value = 1.15;
sky.uniforms.uHorizonColor.value.setHex(0x2a243c);
sky.uniforms.uAlpenglowColor.value.setHex(0xc86a62);
oceanUniforms.uSkyHorizon.value.setHex(0x302944);
oceanUniforms.uMoonTint.value.setHex(0x8ee2ff);
oceanUniforms.uFogColor.value.setHex(0x0c1020);
} else if (stageRig === 3) {
sky.uniforms.uSunIntensity.value = 0.28;
sky.uniforms.uHorizonColor.value.setHex(0x070d16);
sky.uniforms.uAlpenglowColor.value.setHex(0x14263a);
oceanUniforms.uSkyHorizon.value.setHex(0x0a1424);
oceanUniforms.uMoonTint.value.setHex(0x4b749e);
oceanUniforms.uFogColor.value.setHex(0x03070e);
} else {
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
dyeG: 1.65,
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
function buildSupercellMesocycloneScene(scene, library, options = {}) {
return buildSupercellVolumetricScene(scene, library, options);
}

return { buildAbyssalInkGoldScene, buildPelagicSwellScene, buildSupercellMesocycloneScene };
})();
if(!__mods["cinema-metro-monorail.js"])__mods["cinema-metro-monorail.js"]=(function(){
const THREE = __mods["../../node_modules/three/build/three.module.js"];
const { SCALE_TIERS } = __mods["audio-ballistics.js"];
const {
createPlanarReflection,
REFLECTION_EXCLUDE_LAYER,
} = __mods["planar-reflection.js"];
const { createVolumetricStrataLayer } = __mods["volumetric-strata.js"];
const MONORAIL_SPEC = Object.freeze({
vFovDeg: 42,
physicalScaleTier: 2,
trackOffset: 2.48,
beamWidth: 0.92,
beamHeight: 1.56,
inboundCarCount: 5,
outboundCarCount: 4,
carLength: 9.0,
carSpacing: 9.68,
inboundCruiseSpeed: 11.2,
outboundCruiseSpeed: 11.6,
cycleLength: 184.0,
initialTime: 0.0,
inboundStartS: -16.8,
outboundStartS: -23.5,
stationStartS: -20.0,
stationEndS: -66.0,
viaductLedSegments: 48,
canopyLedSegments: 32,
hasFeedbackBuffer: false,
usesMotionTrailSmear: false,
});
function clampVal(v, lo, hi) {
if (!Number.isFinite(v)) return lo;
return v < lo ? lo : (v > hi ? hi : v);
}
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
function evalViaductCurve(s = 0) {
const safeS = Number.isFinite(s) ? s : 0;
const k = 0.0142;
const x = 5.4 * Math.sin(safeS * k) + 0.00048 * safeS * safeS;
const dxds = 5.4 * k * Math.cos(safeS * k) + 0.00096 * safeS;
const invLen = 1.0 / Math.hypot(dxds, 1.0);
const tx = dxds * invLen;
const tz = invLen;
const nx = tz;
const nz = -tx;
const yaw = Math.atan2(tx, tz);
return { x, y: 0, z: safeS, tx, tz, nx, nz, yaw };
}
function evalTrackPoint(s = 0, lateralOffset = 0, y = 0) {
const c = evalViaductCurve(s);
return {
x: c.x + c.nx * lateralOffset,
y,
z: c.z + c.nz * lateralOffset,
tx: c.tx,
tz: c.tz,
nx: c.nx,
nz: c.nz,
yaw: c.yaw,
};
}
function computeMonorailTrainKinematics(simTime = 0, carIndex = 0, direction = 1) {
const t = Number.isFinite(simTime) ? simTime : 0;
const idx = Math.max(0, Math.floor(Number(carIndex) || 0));
const dir = direction >= 0 ? 1 : -1;
const cycle = MONORAIL_SPEC.cycleLength;
let leadS;
let speed;
let trackOffset;
if (dir > 0) {
speed = MONORAIL_SPEC.inboundCruiseSpeed;
const raw = (MONORAIL_SPEC.inboundStartS + t * speed + 136.0) % cycle;
const wrapped = raw < 0 ? raw + cycle : raw;
leadS = wrapped - 136.0;
trackOffset = -MONORAIL_SPEC.trackOffset;
} else {
speed = MONORAIL_SPEC.outboundCruiseSpeed;
const raw = (MONORAIL_SPEC.outboundStartS - t * speed + 162.0) % cycle;
const wrapped = raw < 0 ? raw + cycle : raw;
leadS = wrapped - 162.0;
trackOffset = MONORAIL_SPEC.trackOffset;
}
const sCar = leadS - idx * MONORAIL_SPEC.carSpacing;
const pt = evalTrackPoint(sCar, trackOffset, 0);
return {
s: sCar,
leadS,
x: pt.x,
y: pt.y,
z: pt.z,
yaw: pt.yaw,
tx: pt.tx,
tz: pt.tz,
nx: pt.nx,
nz: pt.nz,
speed,
trackOffset,
};
}
function computeMonorailAudioDrive(ballistics = {}, stageRig = 0) {
const rig = Number(stageRig) || 0;
const rigMul = rig === 1 ? 1.16 : rig === 2 ? 1.24 : rig === 3 ? 0.65 : 1.0;
const subBass = clampVal(ballistics.subBass ?? ballistics.bass ?? 0, 0, 1.5);
const bass = clampVal(ballistics.bass ?? subBass, 0, 1.5);
const mid = clampVal(ballistics.mid ?? 0, 0, 1.5);
const high = clampVal(ballistics.high ?? 0, 0, 1.5);
const energy = clampVal(ballistics.energy ?? (bass * 0.55 + mid * 0.30 + high * 0.15), 0, 1.5);
const incand = clampVal(ballistics.incandescence ?? (0.18 + subBass * 0.50 + energy * 0.32), 0, 1.5);
const flux = clampVal(ballistics.spectralFlux ?? 0, 0, 1.5);
const idleBlend = clampVal(ballistics.idleBlend ?? (energy < 0.025 ? 1.0 : 0.0), 0, 1.0);
const activeWeight = clampVal(1.0 - idleBlend * 0.94, 0.06, 1.0);
const bassPulse = clampVal((subBass * 0.64 + bass * 0.36) * activeWeight * rigMul, 0, 1.45);
const midCascade = clampVal((mid * 0.72 + energy * 0.28) * activeWeight * rigMul, 0, 1.40);
const highSparkle = clampVal((high * 0.75 + flux * 0.45) * activeWeight * rigMul, 0, 1.45);
const mistGlow = clampVal((subBass * 0.62 + Math.max(0, incand - 0.18) * 0.44) * activeWeight * rigMul, 0, 1.35);
const headlampBoost = clampVal((subBass * 0.50 + energy * 0.38) * activeWeight * rigMul, 0, 1.25);
const sparkFlash = clampVal(Math.max(0, flux - 0.10) * 1.55 * activeWeight * rigMul, 0, 1.35);
return {
bassPulse,
midCascade,
highSparkle,
mistGlow,
headlampBoost,
sparkFlash,
activeWeight,
rigMul,
idleBlend,
};
}
function updateMonorailSpectrumBands({
viaductBuf,
canopyBuf,
audioData = null,
ballistics = {},
dt = 1 / 60,
simTime = 0,
}) {
const safeDt = clampVal(dt, 0.001, 0.05);
const atk = 1.0 - Math.exp(-safeDt * 16.0);
const rel = 1.0 - Math.exp(-safeDt * 5.4);
const spec = audioData?.specSmooth;
const freq = audioData?.freqMain;
const len = spec && spec.length >= 16 ? spec.length : (freq && freq.length >= 16 ? freq.length : 0);
const rd = (k) => (spec ? (spec[k] || 0) : ((freq[k] || 0) / 255));
const energy = clampVal(ballistics.energy ?? 0, 0, 1.5);
const subBass = clampVal(ballistics.subBass ?? ballistics.bass ?? 0, 0, 1.5);
const bass = clampVal(ballistics.bass ?? subBass, 0, 1.5);
const mid = clampVal(ballistics.mid ?? 0, 0, 1.5);
const high = clampVal(ballistics.high ?? 0, 0, 1.5);
const idleBlend = clampVal(ballistics.idleBlend ?? (energy < 0.025 ? 1.0 : 0.0), 0, 1.0);
const activeGate = 1.0 - idleBlend * 0.92;
let viaductMean = 0;
for (let i = 0; i < viaductBuf.length; i++) {
const u = i / Math.max(1, viaductBuf.length - 1);
let rawBin = 0;
if (len > 8) {
const idx = Math.floor(Math.pow(u, 1.35) * (len * 0.28));
rawBin = rd(Math.min(len - 1, idx));
}
const wave = 0.58 + 0.42 * Math.sin(simTime * 3.2 - i * 0.46);
const activeVal = clampVal((rawBin * 0.52 + (subBass * 0.58 + bass * 0.42) * 0.72) * (0.64 + 0.36 * wave), 0, 1.0);
const idleVal = 0.11 + 0.035 * Math.sin(simTime * 1.15 - i * 0.35);
const target = clampVal(idleVal * (0.16 + 0.84 * idleBlend) + activeVal * activeGate, 0.07, 1.0);
const prev = Number.isFinite(viaductBuf[i]) ? viaductBuf[i] : idleVal;
const next = prev + (target - prev) * (target > prev ? atk : rel);
viaductBuf[i] = next;
viaductMean += next;
}
let canopyMean = 0;
for (let i = 0; i < canopyBuf.length; i++) {
const u = i / Math.max(1, canopyBuf.length - 1);
let rawBin = 0;
if (len > 8) {
const idx = Math.floor((0.16 + Math.pow(u, 1.25) * 0.56) * (len - 1));
rawBin = rd(Math.min(len - 1, idx));
}
const cascade = 0.54 + 0.46 * Math.sin(simTime * 3.8 - i * 0.52);
const activeVal = clampVal((rawBin * 0.55 + (mid * 0.62 + high * 0.38) * 0.70) * (0.62 + 0.38 * cascade), 0, 1.0);
const idleVal = 0.12 + 0.04 * Math.cos(simTime * 1.25 - i * 0.40);
const target = clampVal(idleVal * (0.16 + 0.84 * idleBlend) + activeVal * activeGate, 0.08, 1.0);
const prev = Number.isFinite(canopyBuf[i]) ? canopyBuf[i] : idleVal;
const next = prev + (target - prev) * (target > prev ? atk : rel);
canopyBuf[i] = next;
canopyMean += next;
}
return {
viaductMean: viaductBuf.length ? viaductMean / viaductBuf.length : 0,
canopyMean: canopyBuf.length ? canopyMean / canopyBuf.length : 0,
};
}
function computeMonorailCameraPose(yaw = 0, pitch = 0, slowTime = 0, aspect = 16 / 9) {
const safeYaw = clampVal(Number(yaw) || 0, -0.85, 0.85);
const safePitch = clampVal(Number(pitch) || 0, -0.45, 0.45);
const t = Number.isFinite(slowTime) ? slowTime : 0;
const safeAspect = clampVal(Number(aspect) || 16 / 9, 0.8, 4.2);
const narrowT = clampVal((1.60 - safeAspect) / 0.35, 0, 1);
const ultraT = clampVal((safeAspect - 1.78) / 1.78, 0, 1);
const swayX = Math.sin(t * 0.16) * 0.32;
const swayY = Math.cos(t * 0.12) * 0.15;
const camX = clampVal(5.75 + narrowT * 0.45 - ultraT * 0.48 + swayX + safeYaw * 4.2, -2.5, 11.5);
const camY = clampVal(4.10 + narrowT * 0.22 - ultraT * 0.22 + swayY + safePitch * 2.2, 1.9, 8.6);
const camZ = clampVal(16.0 + narrowT * 1.65 - ultraT * 1.25, 11.5, 19.2);
const targetX = -0.85 + narrowT * 0.25 + safeYaw * 2.5;
const targetY = 1.24 + safePitch * 1.35;
const targetZ = -33.0;
return { camX, camY, camZ, targetX, targetY, targetZ };
}
function makeCanvasTexture(width, height, drawFn, {
srgb = true,
maxAniso = 8,
repeat = false,
repeatX = 1,
repeatY = 1,
} = {}) {
const canvas = document.createElement('canvas');
canvas.width = width;
canvas.height = height;
const ctx = canvas.getContext('2d');
drawFn(ctx, width, height);
const tex = new THREE.CanvasTexture(canvas);
tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
tex.anisotropy = Math.max(1, maxAniso);
if (repeat || repeatX !== 1 || repeatY !== 1) {
tex.wrapS = THREE.RepeatWrapping;
tex.wrapT = THREE.RepeatWrapping;
tex.repeat.set(repeatX, repeatY);
} else {
tex.wrapS = THREE.ClampToEdgeWrapping;
tex.wrapT = THREE.ClampToEdgeWrapping;
}
tex.needsUpdate = true;
return tex;
}
function createWetConcreteTextures(maxAniso = 8) {
const rng = mulberry32(30917);
const map = makeCanvasTexture(512, 512, (ctx, w, h) => {
ctx.fillStyle = '#434c59';
ctx.fillRect(0, 0, w, h);
for (let i = 0; i < 4600; i++) {
const x = rng() * w;
const y = rng() * h;
const r = 1 + rng() * 3.2;
const v = 50 + Math.floor(rng() * 38);
ctx.fillStyle = `rgba(${v}, ${v + 5}, ${v + 12}, 0.20)`;
ctx.fillRect(x, y, r, r);
}
for (let i = 0; i < 72; i++) {
const sx = rng() * w;
const sw = 2 + rng() * 12;
const grad = ctx.createLinearGradient(0, 0, 0, h);
grad.addColorStop(0, 'rgba(20, 25, 34, 0.30)');
grad.addColorStop(0.5, 'rgba(28, 35, 46, 0.14)');
grad.addColorStop(1, 'rgba(18, 22, 30, 0.26)');
ctx.fillStyle = grad;
ctx.fillRect(sx, 0, sw, h);
}
ctx.strokeStyle = 'rgba(18, 22, 30, 0.68)';
ctx.lineWidth = 2;
for (let y = 0; y < h; y += 128) {
ctx.beginPath();
ctx.moveTo(0, y + 1);
ctx.lineTo(w, y + 1);
ctx.stroke();
}
for (let x = 0; x < w; x += 128) {
ctx.beginPath();
ctx.moveTo(x + 1, 0);
ctx.lineTo(x + 1, h);
ctx.stroke();
}
ctx.fillStyle = 'rgba(15, 19, 27, 0.72)';
for (let y = 32; y < h; y += 64) {
for (let x = 32; x < w; x += 64) {
ctx.beginPath();
ctx.arc(x, y, 2.8, 0, Math.PI * 2);
ctx.fill();
}
}
}, { srgb: true, maxAniso, repeat: true });
const rngR = mulberry32(88413);
const roughnessMap = makeCanvasTexture(256, 256, (ctx, w, h) => {
ctx.fillStyle = '#c2c2c2';
ctx.fillRect(0, 0, w, h);
for (let i = 0; i < 48; i++) {
const px = rngR() * w;
const py = rngR() * h;
const rx = 18 + rngR() * 44;
const ry = 12 + rngR() * 34;
const g = ctx.createRadialGradient(px, py, 2, px, py, Math.max(rx, ry));
g.addColorStop(0, 'rgba(48, 48, 48, 0.88)');
g.addColorStop(0.65, 'rgba(92, 92, 92, 0.45)');
g.addColorStop(1, 'rgba(194, 194, 194, 0)');
ctx.fillStyle = g;
ctx.beginPath();
ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
ctx.fill();
}
}, { srgb: false, maxAniso, repeat: true });
return { map, roughnessMap };
}
function createTokyoSkyscraperFacadeMaps(maxAniso = 8) {
const rng = mulberry32(74191);
const albedo = document.createElement('canvas');
albedo.width = 512;
albedo.height = 1024;
const actx = albedo.getContext('2d');
const emissive = document.createElement('canvas');
emissive.width = 512;
emissive.height = 1024;
const ectx = emissive.getContext('2d');
actx.fillStyle = '#131b2b';
actx.fillRect(0, 0, 512, 1024);
ectx.fillStyle = '#000000';
ectx.fillRect(0, 0, 512, 1024);
const cols = 12;
const rows = 44;
const cw = 512 / cols;
const rh = 1024 / rows;
for (let r = 0; r < rows; r++) {
const isMech = (r % 12 === 5);
const floorOcc = isMech ? 0.02 : (0.08 + rng() * 0.28);
const floorWarmBias = rng();
actx.fillStyle = '#090e18';
actx.fillRect(0, r * rh, 512, 6);
let suiteLit = false;
let suiteCol = '#000000';
for (let c = 0; c < cols; c++) {
const wx = c * cw + 4;
const wy = r * rh + 6;
const ww = cw - 8;
const wh = rh - 10;
actx.fillStyle = '#1a2538';
actx.fillRect(wx, wy, ww, wh);
if (c % 3 === 0 || rng() < 0.45) {
suiteLit = !isMech && rng() < floorOcc;
const isWarm = rng() < (0.40 + floorWarmBias * 0.42);
const lum = 0.38 + rng() * 0.62;
if (isWarm) {
const rr = Math.round(255 * lum);
const gg = Math.round((190 + rng() * 42) * lum);
const bb = Math.round((115 + rng() * 48) * lum);
suiteCol = `rgb(${rr},${gg},${bb})`;
} else {
const rr = Math.round((136 + rng() * 48) * lum);
const gg = Math.round((204 + rng() * 38) * lum);
const bb = Math.round(255 * lum);
suiteCol = `rgb(${rr},${gg},${bb})`;
}
}
if (suiteLit) {
actx.fillStyle = suiteCol;
actx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
ectx.fillStyle = suiteCol;
ectx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
ectx.fillStyle = 'rgba(0,0,0,0.34)';
ectx.fillRect(wx + 1, wy + 1, ww - 2, Math.max(2, wh * 0.25));
}
}
}
actx.fillStyle = '#0a0f19';
for (let c = 0; c <= cols; c++) {
actx.fillRect(c * cw - 1.5, 0, 3, 1024);
}
const map = new THREE.CanvasTexture(albedo);
map.colorSpace = THREE.SRGBColorSpace;
map.wrapS = THREE.RepeatWrapping;
map.wrapT = THREE.RepeatWrapping;
map.anisotropy = Math.max(1, maxAniso);
map.needsUpdate = true;
const emissiveMap = new THREE.CanvasTexture(emissive);
emissiveMap.colorSpace = THREE.SRGBColorSpace;
emissiveMap.wrapS = THREE.RepeatWrapping;
emissiveMap.wrapT = THREE.RepeatWrapping;
emissiveMap.anisotropy = Math.max(1, maxAniso);
emissiveMap.needsUpdate = true;
return { map, emissiveMap };
}
function createStationDepartureBoardTexture(maxAniso = 8) {
return makeCanvasTexture(1024, 256, (ctx, w, h) => {
ctx.fillStyle = '#060b15';
ctx.fillRect(0, 0, w, h);
ctx.strokeStyle = '#28527a';
ctx.lineWidth = 4;
ctx.strokeRect(10, 10, w - 20, h - 20);
ctx.fillStyle = '#18a8f0';
ctx.fillRect(28, 30, 88, 86);
ctx.fillStyle = '#05101d';
ctx.font = 'bold 52px "Inter", system-ui, sans-serif';
ctx.textAlign = 'center';
ctx.textBaseline = 'middle';
ctx.fillText('M4', 72, 74);
ctx.textAlign = 'left';
ctx.fillStyle = '#eaf5ff';
ctx.font = '700 38px "Inter", system-ui, sans-serif';
ctx.fillText('BAYSIDE EXPRESS  ·  HANEDA / SHIBAURA', 138, 58);
ctx.fillStyle = '#6ec8ff';
ctx.font = '600 23px "JetBrains Mono", ui-monospace, monospace';
ctx.fillText('TRACK 1  APPROACHING  ·  5-CAR MONORAIL  ·  ON TIME', 138, 102);
ctx.fillStyle = '#1b3552';
ctx.fillRect(28, 134, w - 56, 3);
ctx.fillStyle = '#ffbe55';
ctx.font = '700 26px "JetBrains Mono", ui-monospace, monospace';
ctx.fillText('01  EXPRESS  ODAIBA-BAY    00:14', 34, 174);
ctx.fillStyle = '#7ce2b8';
ctx.font = '600 24px "JetBrains Mono", ui-monospace, monospace';
ctx.fillText('02  LOCAL    TENNOZU ISLE  03:40', 34, 218);
}, { srgb: true, maxAniso });
}
function createDestinationRollsignTexture(maxAniso = 8) {
return makeCanvasTexture(256, 64, (ctx, w, h) => {
ctx.fillStyle = '#050910';
ctx.fillRect(0, 0, w, h);
ctx.fillStyle = '#ff9e2c';
ctx.fillRect(8, 10, 62, 44);
ctx.fillStyle = '#090b10';
ctx.font = 'bold 28px "Inter", system-ui, sans-serif';
ctx.textAlign = 'center';
ctx.textBaseline = 'middle';
ctx.fillText('EXP', 39, 33);
ctx.fillStyle = '#ffe4a8';
ctx.textAlign = 'left';
ctx.font = '700 24px "JetBrains Mono", ui-monospace, monospace';
ctx.fillText('BAYSIDE 04', 82, 33);
}, { srgb: true, maxAniso });
}
function createTransitPMREMEnvironment(renderer) {
const pmrem = new THREE.PMREMGenerator(renderer);
pmrem.compileEquirectangularShader();
const envScene = new THREE.Scene();
envScene.background = new THREE.Color(0x060b18);
const panelGeo = new THREE.PlaneGeometry(1, 1);
const addPanel = (hex, intensity, pos, scale) => {
const mat = new THREE.MeshBasicMaterial({
color: new THREE.Color(hex).multiplyScalar(intensity),
side: THREE.DoubleSide,
});
const m = new THREE.Mesh(panelGeo, mat);
m.position.set(pos[0], pos[1], pos[2]);
m.scale.set(scale[0], scale[1], 1);
m.lookAt(0, 0, 0);
envScene.add(m);
};
addPanel(0x3e6cb4, 1.15, [0, 14, -4], [26, 20]);
addPanel(0xffbe74, 1.40, [14, 3, -6], [14, 8]);
addPanel(0x40b8ff, 1.15, [-14, 2, -6], [14, 8]);
addPanel(0xff8e48, 0.85, [0, -2, -16], [20, 8]);
addPanel(0x94c2f0, 1.05, [4, 7, 15], [14, 10]);
const rt = pmrem.fromScene(envScene, 0.04);
envScene.traverse((o) => {
if (o.isMesh) o.material.dispose();
});
panelGeo.dispose();
pmrem.dispose();
return rt;
}
function buildSweptTrackGeometry(profilePts, lateralOffset, sStart, sEnd, segments = 120, uScale = 0.25, vScale = 0.25) {
const ringLen = profilePts.length;
const positions = [];
const uvs = [];
const indices = [];
const vCoords = [0];
for (let k = 1; k < ringLen; k++) {
const dx = profilePts[k][0] - profilePts[k - 1][0];
const dy = profilePts[k][1] - profilePts[k - 1][1];
vCoords.push(vCoords[k - 1] + Math.hypot(dx, dy));
}
for (let i = 0; i <= segments; i++) {
const t = i / segments;
const s = sStart + (sEnd - sStart) * t;
const pt = evalTrackPoint(s, lateralOffset, 0);
const u = (s - sStart) * uScale;
for (let k = 0; k < ringLen; k++) {
const lx = profilePts[k][0];
const ly = profilePts[k][1];
positions.push(
pt.x + pt.nx * lx,
ly,
pt.z + pt.nz * lx
);
uvs.push(u, vCoords[k] * vScale);
}
}
for (let i = 0; i < segments; i++) {
for (let k = 0; k < ringLen - 1; k++) {
const a = i * ringLen + k;
const b = (i + 1) * ringLen + k;
const c = (i + 1) * ringLen + (k + 1);
const d = i * ringLen + (k + 1);
indices.push(a, c, b, a, d, c);
}
}
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
geo.setIndex(indices);
geo.computeVertexNormals();
return geo;
}
function mergeSimpleGeometries(geos) {
let totalVerts = 0;
let totalIdx = 0;
for (const g of geos) {
totalVerts += g.attributes.position.count;
totalIdx += g.index ? g.index.count : g.attributes.position.count;
}
const pos = new Float32Array(totalVerts * 3);
const norm = new Float32Array(totalVerts * 3);
const uv = new Float32Array(totalVerts * 2);
const idx = new Uint32Array(totalIdx);
let vOff = 0;
let iOff = 0;
for (const g of geos) {
const pArr = g.attributes.position.array;
const nArr = g.attributes.normal.array;
const uArr = g.attributes.uv ? g.attributes.uv.array : null;
pos.set(pArr, vOff * 3);
norm.set(nArr, vOff * 3);
if (uArr) uv.set(uArr, vOff * 2);
const count = g.attributes.position.count;
if (g.index) {
const srcIdx = g.index.array;
for (let k = 0; k < srcIdx.length; k++) {
idx[iOff + k] = srcIdx[k] + vOff;
}
iOff += srcIdx.length;
} else {
for (let k = 0; k < count; k++) {
idx[iOff + k] = k + vOff;
}
iOff += count;
}
vOff += count;
}
const out = new THREE.BufferGeometry();
out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
out.setIndex(new THREE.BufferAttribute(idx, 1));
return out;
}
function makeBeveledBar(w, h, d, bevel = 0.025) {
const s = new THREE.Shape();
const hw = Math.max(0.01, w * 0.5 - bevel);
const hh = Math.max(0.01, h * 0.5 - bevel);
s.moveTo(-hw, -hh);
s.lineTo(hw, -hh);
s.lineTo(hw, hh);
s.lineTo(-hw, hh);
s.closePath();
const depth = Math.max(0.02, d - bevel * 2);
const geo = new THREE.ExtrudeGeometry(s, {
depth,
bevelEnabled: true,
bevelThickness: bevel,
bevelSize: bevel,
bevelSegments: 1,
});
geo.translate(0, 0, -depth * 0.5);
geo.computeVertexNormals();
return geo;
}
function createTPylonHammerheadGeometry() {
const s = new THREE.Shape();
s.moveTo(-1.12, -2.38);
s.lineTo(1.12, -2.38);
s.lineTo(1.62, -1.52);
s.lineTo(3.75, -0.76);
s.lineTo(3.92, -0.54);
s.lineTo(3.92, 0.0);
s.lineTo(3.05, 0.0);
s.lineTo(2.96, -0.08);
s.lineTo(2.00, -0.08);
s.lineTo(1.92, 0.0);
s.lineTo(-1.92, 0.0);
s.lineTo(-2.00, -0.08);
s.lineTo(-2.96, -0.08);
s.lineTo(-3.05, 0.0);
s.lineTo(-3.92, 0.0);
s.lineTo(-3.92, -0.54);
s.lineTo(-3.75, -0.76);
s.lineTo(-1.62, -1.52);
s.closePath();
const geo = new THREE.ExtrudeGeometry(s, {
depth: 1.56,
bevelEnabled: true,
bevelThickness: 0.09,
bevelSize: 0.07,
bevelSegments: 2,
});
geo.translate(0, 0, -0.78);
geo.computeVertexNormals();
return geo;
}
function createFlutedPylonColumnGeometry() {
const s = new THREE.Shape();
const wx = 1.12;
const wz = 0.92;
const ch = 0.24;
s.moveTo(-wx + ch, -wz);
s.lineTo(-0.32, -wz);
s.lineTo(-0.26, -wz + 0.11);
s.lineTo(0.26, -wz + 0.11);
s.lineTo(0.32, -wz);
s.lineTo(wx - ch, -wz);
s.lineTo(wx, -wz + ch);
s.lineTo(wx, -0.24);
s.lineTo(wx - 0.12, -0.18);
s.lineTo(wx - 0.12, 0.18);
s.lineTo(wx, 0.24);
s.lineTo(wx, wz - ch);
s.lineTo(wx - ch, wz);
s.lineTo(0.32, wz);
s.lineTo(0.26, wz - 0.11);
s.lineTo(-0.26, wz - 0.11);
s.lineTo(-0.32, wz);
s.lineTo(-wx + ch, wz);
s.lineTo(-wx, wz - ch);
s.lineTo(-wx, 0.24);
s.lineTo(-wx + 0.12, 0.18);
s.lineTo(-wx + 0.12, -0.18);
s.lineTo(-wx, -0.24);
s.lineTo(-wx, -wz + ch);
s.closePath();
const geo = new THREE.ExtrudeGeometry(s, {
depth: 22.0,
bevelEnabled: true,
bevelThickness: 0.06,
bevelSize: 0.05,
bevelSegments: 1,
});
geo.rotateX(Math.PI * 0.5);
geo.computeVertexNormals();
return geo;
}
function createBeveledExpansionJointGeometry() {
const hw = MONORAIL_SPEC.beamWidth * 0.5 + 0.045;
const bh = MONORAIL_SPEC.beamHeight + 0.03;
const parts = [];
const collarL = makeBeveledBar(0.08, bh, 0.22, 0.015);
collarL.translate(-hw, -bh * 0.5, 0);
const collarR = makeBeveledBar(0.08, bh, 0.22, 0.015);
collarR.translate(hw, -bh * 0.5, 0);
const topLip = makeBeveledBar(hw * 2 + 0.06, 0.07, 0.22, 0.015);
topLip.translate(0, 0.015, 0);
const padUpper = makeBeveledBar(1.06, 0.12, 1.32, 0.025);
padUpper.translate(0, -bh - 0.04, 0);
const padLower = makeBeveledBar(1.24, 0.14, 1.52, 0.03);
padLower.translate(0, -bh - 0.15, 0);
parts.push(collarL, collarR, topLip, padUpper, padLower);
const merged = mergeSimpleGeometries(parts);
parts.forEach((p) => p.dispose());
return merged;
}
function createPowerRailInsulatorBracketGeometry() {
const parts = [];
const basePlate = makeBeveledBar(0.05, 0.56, 0.18, 0.012);
const topIns = makeBeveledBar(0.11, 0.11, 0.14, 0.02);
topIns.translate(0.04, 0.17, 0);
const botIns = makeBeveledBar(0.11, 0.11, 0.14, 0.02);
botIns.translate(0.04, -0.17, 0);
parts.push(basePlate, topIns, botIns);
const merged = mergeSimpleGeometries(parts);
parts.forEach((p) => p.dispose());
return merged;
}
function createBeveledGantryColumnGeometry() {
const parts = [];
const frontFlange = makeBeveledBar(0.32, 7.1, 0.09, 0.018);
frontFlange.translate(0, 2.55, 0.15);
const rearFlange = makeBeveledBar(0.32, 7.1, 0.09, 0.018);
rearFlange.translate(0, 2.55, -0.15);
const webCore = makeBeveledBar(0.12, 7.0, 0.26, 0.014);
webCore.translate(0, 2.55, 0);
const baseShoe = makeBeveledBar(0.56, 0.28, 0.58, 0.03);
baseShoe.translate(0, -0.92, 0);
parts.push(frontFlange, rearFlange, webCore, baseShoe);
const merged = mergeSimpleGeometries(parts);
parts.forEach((p) => p.dispose());
return merged;
}
function createBeveledSignalGantryTrussGeometry() {
const span = 9.3;
const height = 0.68;
const parts = [];
for (const zOff of [-0.16, 0.16]) {
const topChord = makeBeveledBar(span, 0.11, 0.11, 0.02);
topChord.translate(0, height * 0.5, zOff);
const botChord = makeBeveledBar(span, 0.11, 0.11, 0.02);
botChord.translate(0, -height * 0.5, zOff);
parts.push(topChord, botChord);
}
const bays = 10;
const bayW = (span - 0.5) / bays;
const diagLen = Math.hypot(bayW, height);
const diagAng = Math.atan2(height, bayW);
for (let i = 0; i <= bays; i++) {
const x0 = -span * 0.5 + 0.25 + i * bayW;
const tieTop = makeBeveledBar(0.09, 0.09, 0.34, 0.015);
tieTop.translate(x0, height * 0.5, 0);
const tieBot = makeBeveledBar(0.09, 0.09, 0.34, 0.015);
tieBot.translate(x0, -height * 0.5, 0);
parts.push(tieTop, tieBot);
if (i < bays) {
const xm = x0 + bayW * 0.5;
const sign = i % 2 === 0 ? 1 : -1;
for (const zOff of [-0.16, 0.16]) {
const strut = makeBeveledBar(diagLen, 0.075, 0.075, 0.012);
strut.rotateZ(sign * diagAng);
strut.translate(xm, 0, zOff);
parts.push(strut);
}
}
}
const merged = mergeSimpleGeometries(parts);
parts.forEach((p) => p.dispose());
return merged;
}
function createBeveledSignalHousingGeometry() {
const parts = [];
const body = makeBeveledBar(0.42, 0.96, 0.28, 0.03);
const hoodTop = makeBeveledBar(0.32, 0.06, 0.28, 0.012);
hoodTop.translate(0, 0.30, 0.18);
const hoodBot = makeBeveledBar(0.32, 0.06, 0.24, 0.012);
hoodBot.translate(0, -0.10, 0.16);
parts.push(body, hoodTop, hoodBot);
const merged = mergeSimpleGeometries(parts);
parts.forEach((p) => p.dispose());
return merged;
}
function createStationCanopyRibGeometry() {
const s = new THREE.Shape();
s.moveTo(7.85, 0.24);
s.lineTo(8.52, 0.24);
s.lineTo(8.78, 4.92);
s.lineTo(9.45, 5.20);
s.lineTo(9.45, 5.42);
s.lineTo(8.35, 5.48);
s.lineTo(4.60, 5.88);
s.lineTo(1.42, 6.14);
s.lineTo(1.42, 5.88);
s.lineTo(4.65, 5.56);
s.lineTo(7.72, 5.05);
s.lineTo(7.92, 4.48);
s.closePath();
const geo = new THREE.ExtrudeGeometry(s, {
depth: 0.32,
bevelEnabled: true,
bevelThickness: 0.035,
bevelSize: 0.03,
bevelSegments: 2,
});
geo.translate(0, 0, -0.16);
geo.computeVertexNormals();
return geo;
}
function createBeveledPlatformGateFrameGeometry() {
const parts = [];
const postL = makeBeveledBar(0.14, 1.28, 0.22, 0.02);
postL.translate(0, 0, -1.48);
const postR = makeBeveledBar(0.14, 1.28, 0.22, 0.02);
postR.translate(0, 0, 1.48);
const topRail = makeBeveledBar(0.16, 0.14, 3.16, 0.025);
topRail.translate(0, 0.58, 0);
const kickRail = makeBeveledBar(0.14, 0.18, 3.16, 0.02);
kickRail.translate(0, -0.54, 0);
parts.push(postL, postR, topRail, kickRail);
const merged = mergeSimpleGeometries(parts);
parts.forEach((p) => p.dispose());
return merged;
}
function createMonorailCarBodyGeometry(length = 9.0) {
const s = new THREE.Shape();
s.moveTo(-1.26, 0.24);
s.lineTo(1.26, 0.24);
s.lineTo(1.34, 0.86);
s.lineTo(1.30, 2.20);
s.lineTo(1.06, 2.68);
s.lineTo(0.62, 2.84);
s.lineTo(-0.62, 2.84);
s.lineTo(-1.06, 2.68);
s.lineTo(-1.30, 2.20);
s.lineTo(-1.34, 0.86);
s.closePath();
const geo = new THREE.ExtrudeGeometry(s, {
depth: length,
bevelEnabled: true,
bevelThickness: 0.05,
bevelSize: 0.035,
bevelSegments: 2,
});
geo.translate(0, 0, -length * 0.5);
geo.computeVertexNormals();
return geo;
}
function createStraddleBogieSkirtGeometry(length = 8.92) {
const s = new THREE.Shape();
s.moveTo(-1.32, 0.28);
s.lineTo(1.32, 0.28);
s.lineTo(1.28, -0.78);
s.lineTo(1.12, -0.96);
s.lineTo(0.55, -0.96);
s.lineTo(0.50, 0.04);
s.lineTo(-0.50, 0.04);
s.lineTo(-0.55, -0.96);
s.lineTo(-1.12, -0.96);
s.lineTo(-1.28, -0.78);
s.closePath();
const geo = new THREE.ExtrudeGeometry(s, {
depth: length,
bevelEnabled: true,
bevelThickness: 0.03,
bevelSize: 0.025,
bevelSegments: 1,
});
geo.translate(0, 0, -length * 0.5);
geo.computeVertexNormals();
return geo;
}
function createBeveledHvacPodGeometry() {
const s = new THREE.Shape();
s.moveTo(-0.72, 0.0);
s.lineTo(0.72, 0.0);
s.lineTo(0.58, 0.26);
s.lineTo(-0.58, 0.26);
s.closePath();
const geo = new THREE.ExtrudeGeometry(s, {
depth: 2.32,
bevelEnabled: true,
bevelThickness: 0.04,
bevelSize: 0.04,
bevelSegments: 2,
});
geo.translate(0, 0, -1.16);
geo.computeVertexNormals();
return geo;
}
function createPleatedBellowsGeometry() {
const ribs = [];
for (let r = 0; r < 4; r++) {
const expand = (r % 2) * 0.09;
const s = new THREE.Shape();
const w = 1.16 + expand * 0.5;
s.moveTo(-w + 0.06, 0.30);
s.lineTo(w - 0.06, 0.30);
s.lineTo(w, 0.86);
s.lineTo(w - 0.04, 2.16);
s.lineTo(w * 0.78, 2.66 + expand * 0.3);
s.lineTo(-w * 0.78, 2.66 + expand * 0.3);
s.lineTo(-w + 0.04, 2.16);
s.lineTo(-w, 0.86);
s.closePath();
const rib = new THREE.ExtrudeGeometry(s, {
depth: 0.14,
bevelEnabled: true,
bevelThickness: 0.02,
bevelSize: 0.02,
bevelSegments: 1,
});
rib.translate(0, 0, -0.32 + r * 0.18);
rib.computeVertexNormals();
ribs.push(rib);
}
const merged = mergeSimpleGeometries(ribs);
ribs.forEach((g) => g.dispose());
return merged;
}
function createAerodynamicCabNoseGeometry() {
const s = new THREE.Shape();
s.moveTo(0.0, 0.24);
s.lineTo(2.96, 0.28);
s.lineTo(3.36, 0.64);
s.lineTo(3.22, 1.04);
s.lineTo(1.92, 2.32);
s.lineTo(0.94, 2.74);
s.lineTo(0.0, 2.84);
s.closePath();
const nose = new THREE.ExtrudeGeometry(s, {
depth: 2.52,
bevelEnabled: true,
bevelThickness: 0.07,
bevelSize: 0.05,
bevelSegments: 3,
});
nose.translate(0, 0, -1.26);
nose.rotateY(-Math.PI * 0.5);
const pos = nose.attributes.position;
for (let i = 0; i < pos.count; i++) {
const x = pos.getX(i);
const y = pos.getY(i);
const z = pos.getZ(i);
const zFrac = clampVal(z / 3.42, 0, 1);
const yTaper = y > 1.85 ? (1.0 - (y - 1.85) * 0.14) : 1.0;
const noseTaper = (1.0 - 0.30 * zFrac * zFrac) * yTaper;
pos.setX(i, x * noseTaper);
}
nose.computeVertexNormals();
return nose;
}
function createCabStraddleSkirtExtensionGeometry() {
const geo = createStraddleBogieSkirtGeometry(2.55);
const pos = geo.attributes.position;
for (let i = 0; i < pos.count; i++) {
const x = pos.getX(i);
const y = pos.getY(i);
const z = pos.getZ(i);
const zFrac = clampVal((z + 1.275) / 2.55, 0, 1);
const ax = Math.abs(x);
const newAx = ax > 0.65 ? (0.65 + (ax - 0.65) * (1.0 - 0.35 * zFrac)) : ax;
const newY = y < -0.2 ? y + zFrac * 0.24 : y;
pos.setXYZ(i, Math.sign(x) * newAx, newY, z + 1.25);
}
geo.computeVertexNormals();
return geo;
}
function createRakedWindshieldGeometry(width = 1.74, height = 1.32) {
const geo = new THREE.PlaneGeometry(width, height, 12, 5);
const halfW = width * 0.5;
const pos = geo.attributes.position;
for (let i = 0; i < pos.count; i++) {
const x = pos.getX(i);
const y = pos.getY(i);
const nx = x / halfW;
const curveZ = -nx * nx * 0.13;
const topTaper = 1.0 - Math.max(0, y + height * 0.5) * 0.13;
pos.setXYZ(i, x * topTaper, y, curveZ);
}
geo.rotateX(-0.793);
geo.computeVertexNormals();
return geo;
}
function createChamferedSkyscraperGeometry() {
const s = new THREE.Shape();
const h = 0.5;
const c = 0.085;
const r = 0.025;
s.moveTo(-h + c, -h);
s.lineTo(h - c, -h);
s.lineTo(h - c + r, -h + r);
s.lineTo(h - r, -h + c - r);
s.lineTo(h, -h + c);
s.lineTo(h, h - c);
s.lineTo(h - r, h - c + r);
s.lineTo(h - c + r, h - r);
s.lineTo(h - c, h);
s.lineTo(-h + c, h);
s.lineTo(-h + c - r, h - r);
s.lineTo(-h + r, h - c + r);
s.lineTo(-h, h - c);
s.lineTo(-h, -h + c);
s.lineTo(-h + r, -h + c - r);
s.lineTo(-h + c - r, -h + r);
s.closePath();
const geo = new THREE.ExtrudeGeometry(s, {
depth: 1.0,
bevelEnabled: true,
bevelThickness: 0.008,
bevelSize: 0.008,
bevelSegments: 1,
});
geo.rotateX(-Math.PI * 0.5);
geo.translate(0, -0.5, 0);
geo.computeVertexNormals();
const pos = geo.attributes.position;
const nrm = geo.attributes.normal;
const uvs = new Float32Array(pos.count * 2);
for (let i = 0; i < pos.count; i++) {
const x = pos.getX(i);
const y = pos.getY(i);
const z = pos.getZ(i);
const nx = Math.abs(nrm.getX(i));
const nz = Math.abs(nrm.getZ(i));
const u = (nx > nz ? z : x) + 0.5;
const v = (y + 0.5) * 1.85;
uvs[i * 2] = u;
uvs[i * 2 + 1] = v;
}
geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
return geo;
}
function createBeveledTowerCrownGeometry() {
const parts = [];
const tier1 = makeBeveledBar(1.0, 0.55, 1.0, 0.04);
tier1.translate(0, -0.22, 0);
const tier2 = makeBeveledBar(0.66, 0.45, 0.66, 0.035);
tier2.translate(0, 0.25, 0);
const spire = makeBeveledBar(0.08, 0.65, 0.08, 0.015);
spire.translate(0, 0.72, 0);
parts.push(tier1, tier2, spire);
const merged = mergeSimpleGeometries(parts);
parts.forEach((p) => p.dispose());
return merged;
}
const MONORAIL_SKY_FRAGMENT_SHADER = `
  precision highp float;
  uniform float uMistGlow;
  uniform vec3 uTintColor;
  uniform float uTintStrength;
  varying vec3 vDir;

  vec3 sanitizeRgb(vec3 c, vec3 fallback) {
    bool badR = !(c.r == c.r) || abs(c.r) > 65000.0;
    bool badG = !(c.g == c.g) || abs(c.g) > 65000.0;
    bool badB = !(c.b == c.b) || abs(c.b) > 65000.0;
    if (badR || badG || badB) return fallback;
    return clamp(c, vec3(0.0), vec3(24.0));
  }

  void main() {
    float h = clamp(vDir.y, -0.25, 1.0);
    // Authentic Tokyo nocturnal midnight-slate sky -> cool indigo-violet metropolitan mist horizon
    vec3 zenith = vec3(0.013, 0.021, 0.050);
    vec3 midSky = vec3(0.034, 0.056, 0.116);
    vec3 horizonBase = vec3(0.092, 0.124, 0.214);
    vec3 urbanWarm = vec3(0.15, 0.088, 0.072) * (0.34 + uMistGlow * 0.46);
    vec3 horizon = horizonBase + urbanWarm;

    // Keep zenith pure midnight-slate even when Color Tray tints horizon mist subtly
    vec3 accentHint = mix(vec3(1.0), mix(vec3(1.0), uTintColor * 1.15, 0.28), uTintStrength);
    horizon *= accentHint;

    vec3 col = mix(horizon, midSky, smoothstep(-0.02, 0.22, h));
    col = mix(col, zenith, smoothstep(0.20, 0.78, h));

    float cloudBand = exp(-pow((h - 0.10) * 11.0, 2.0)) * (0.14 + uMistGlow * 0.18);
    col += vec3(0.15, 0.22, 0.35) * cloudBand * accentHint;

    gl_FragColor = vec4(sanitizeRgb(col, vec3(0.014, 0.022, 0.050)), 1.0);
  }
`;
const MONORAIL_CABIN_WINDOW_FRAGMENT_SHADER = `
  precision highp float;

  uniform float uCabinGlow;
  uniform float uTime;
  uniform vec3 uTintColor;
  uniform float uTintStrength;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNorm;

  vec3 sanitizeRgb(vec3 c) {
    bool badR = !(c.r == c.r) || abs(c.r) > 65000.0;
    bool badG = !(c.g == c.g) || abs(c.g) > 65000.0;
    bool badB = !(c.b == c.b) || abs(c.b) > 65000.0;
    if (badR || badG || badB) return vec3(0.05);
    return clamp(c, vec3(0.0), vec3(16.0));
  }

  void main() {
    vec3 N = normalize(vWorldNorm);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);

    // 5 crisp panoramic passenger windows per car side separated by dark obsidian structural mullions & twin transit doors
    float paneIdx = floor(vUv.x * 5.0);
    float px = fract(vUv.x * 5.0);
    float py = vUv.y;

    float pillarX = smoothstep(0.055, 0.095, px) * (1.0 - smoothstep(0.905, 0.945, px));
    float frameY = smoothstep(0.08, 0.14, py) * (1.0 - smoothstep(0.86, 0.92, py));
    float isDoorPane = step(0.5, paneIdx) * (1.0 - step(1.5, paneIdx)) + step(2.5, paneIdx) * (1.0 - step(3.5, paneIdx));
    float doorSeam = 1.0 - isDoorPane * (1.0 - smoothstep(0.016, 0.036, abs(px - 0.50)));
    float transomBar = 1.0 - (1.0 - isDoorPane) * (1.0 - smoothstep(0.012, 0.026, abs(py - 0.72))) * 0.65;
    float glassMask = pillarX * frameY * doorSeam;

    vec3 frameCol = vec3(0.026, 0.035, 0.054) + vec3(0.07, 0.11, 0.17) * pow(1.0 - ndv, 3.0);

    // View-angle interior cabin parallax offset (shifts overhead ceiling tubes, grab poles & seat silhouettes in 3D!)
    vec3 tangentApprox = normalize(cross(vec3(0.0, 1.0, 0.0), N + vec3(0.0001, 0.0, 0.0)));
    float viewParallaxX = dot(V, tangentApprox) * 0.24;
    float viewParallaxY = V.y * 0.18;
    vec2 iuv = vec2(px + viewParallaxX, py + viewParallaxY);

    float ceilingStrip = smoothstep(0.70, 0.94, iuv.y);
    float midWall = smoothstep(0.24, 0.74, iuv.y) * (1.0 - ceilingStrip * 0.42);
    float seatSil = 1.0 - smoothstep(0.22, 0.37, iuv.y + 0.045 * sin(iuv.x * 16.0 + paneIdx * 2.3));
    float grabPole = (1.0 - smoothstep(0.014, 0.032, abs(fract(iuv.x * 2.0 + 0.25) - 0.5))) * 0.62;

    float bayVar = 0.90 + 0.10 * sin(paneIdx * 2.7 + 1.1);

    vec3 ceilingCol = vec3(1.52, 1.34, 1.02);
    vec3 wallCol = vec3(1.02, 0.74, 0.40);
    vec3 seatCol = vec3(0.09, 0.08, 0.11);

    vec3 interior = wallCol * (0.50 + 0.50 * midWall) + ceilingCol * ceilingStrip * 0.95;
    interior = mix(interior, seatCol, seatSil * 0.78);
    interior *= (1.0 - grabPole * 0.56) * transomBar;
    interior *= bayVar * uCabinGlow;

    float fresnel = pow(1.0 - ndv, 3.0);
    vec3 glassRefl = mix(vec3(0.20, 0.38, 0.62), uTintColor * 0.50, uTintStrength * 0.45) * fresnel * 0.68;

    vec3 col = mix(frameCol, interior + glassRefl, glassMask);
    gl_FragColor = vec4(sanitizeRgb(col), 1.0);
  }
`;
const HEADLAMP_CONE_FRAGMENT_SHADER = `
  precision highp float;
  uniform float uIntensity;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying vec3 vNorm;
  varying vec3 vView;

  void main() {
    float axialFade = smoothstep(0.0, 0.24, vUv.y) * smoothstep(0.0, 0.14, 1.0 - vUv.y) * pow(max(0.0001, vUv.y), 1.35);
    float ndv = abs(dot(normalize(vNorm), normalize(vView)));
    float softEdge = pow(clamp(ndv, 0.0, 1.0), 1.85);
    float alpha = clamp(axialFade * softEdge * uIntensity, 0.0, 0.52);
    vec3 col = clamp(uColor * alpha, vec3(0.0), vec3(12.0));
    bool bad = !(col.r == col.r) || !(col.g == col.g) || !(col.b == col.b);
    if (bad || alpha < 0.002) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;
const STATION_BOARD_SPECTRUM_FRAGMENT_SHADER = `
  precision highp float;
  uniform sampler2D uBoardTex;
  uniform float uBands[32];
  uniform float uActivity;
  uniform float uShowSpectrum;
  uniform vec3 uTintColor;
  uniform float uTintStrength;
  varying vec2 vUv;

  float readBand(float u) {
    float idx = clamp(u, 0.0, 1.0) * 31.0;
    int i0 = int(floor(idx));
    int i1 = i0 + 1;
    if (i1 > 31) i1 = 31;
    float f = fract(idx);
    float v0 = 0.0;
    float v1 = 0.0;
    for (int i = 0; i < 32; i++) {
      if (i == i0) v0 = uBands[i];
      if (i == i1) v1 = uBands[i];
    }
    return mix(v0, v1, f);
  }

  void main() {
    vec3 texCol = texture2D(uBoardTex, vUv).rgb;
    vec3 accent = mix(vec3(0.24, 0.84, 1.0), mix(vec3(0.24, 0.84, 1.0), uTintColor * 1.15, 0.72), uTintStrength);

    float inMeterX = smoothstep(0.68, 0.69, vUv.x) * (1.0 - smoothstep(0.95, 0.96, vUv.x));
    float inMeterY = smoothstep(0.09, 0.11, vUv.y) * (1.0 - smoothstep(0.42, 0.44, vUv.y));
    float inMeter = inMeterX * inMeterY * uShowSpectrum;

    vec3 col = texCol * (1.12 + uActivity * 0.28);
    if (inMeter > 0.01) {
      float mx = clamp((vUv.x - 0.69) / 0.26, 0.0, 1.0);
      float my = clamp((vUv.y - 0.11) / 0.31, 0.0, 1.0);
      float amp = readBand(mx);
      float cellX = fract(mx * 16.0);
      float gapX = smoothstep(0.12, 0.22, cellX) * (1.0 - smoothstep(0.78, 0.88, cellX));
      float cellY = fract(my * 6.0);
      float gapY = smoothstep(0.14, 0.24, cellY) * (1.0 - smoothstep(0.76, 0.86, cellY));
      float lit = (1.0 - smoothstep(amp - 0.04, amp + 0.04, my)) * gapX * gapY;
      vec3 barCol = mix(accent, vec3(1.0, 0.76, 0.28), smoothstep(0.55, 0.95, my));
      vec3 meterBg = vec3(0.02, 0.04, 0.08);
      col = mix(col, meterBg + barCol * lit * (1.15 + uActivity * 0.45), inMeter);
    }

    col = clamp(col, vec3(0.0), vec3(16.0));
    bool bad = !(col.r == col.r) || !(col.g == col.g) || !(col.b == col.b);
    gl_FragColor = vec4(bad ? vec3(0.0) : col, 1.0);
  }
`;
const WET_PLATFORM_FRAGMENT_SHADER = `
  precision highp float;
  uniform sampler2D tReflection;
  uniform sampler2D tConcreteMap;
  uniform sampler2D tRoughMap;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uMistGlow;
  varying vec4 vReflectCoord;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    vec2 tileUv = vUv * vec2(2.2, 14.0);
    vec3 stone = texture2D(tConcreteMap, tileUv).rgb * 0.48;
    float rough = texture2D(tRoughMap, tileUv * 0.85).r;
    float wetness = clamp(1.0 - rough, 0.14, 0.90);

    vec3 V = normalize(cameraPosition - vWorldPos);
    float fresnel = 0.10 + 0.74 * pow(1.0 - clamp(V.y, 0.0, 1.0), 3.4);

    vec2 reflUv = vReflectCoord.xy / max(0.0001, vReflectCoord.w);
    vec2 distort = vec2(sin(vWorldPos.z * 3.8 + vWorldPos.x * 4.5), cos(vWorldPos.z * 2.9)) * (0.0025 * (1.0 - wetness * 0.45));
    vec3 refl = texture2D(tReflection, clamp(reflUv + distort, 0.002, 0.998)).rgb;

    vec3 warmAmbient = vec3(0.19, 0.14, 0.09) * (0.68 + uMistGlow * 0.26);
    vec3 col = stone * (0.56 + warmAmbient * 2.2) + refl * fresnel * wetness * 1.15;

    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

    col = clamp(col, vec3(0.0), vec3(24.0));
    bool bad = !(col.r == col.r) || !(col.g == col.g) || !(col.b == col.b);
    gl_FragColor = vec4(bad ? uFogColor : col, 1.0);
  }
`;
function buildMetroMonorailScene(scene, library, options = {}) {
const disposables = [];
const track = (obj) => {
if (obj) disposables.push(obj);
return obj;
};
const renderer = options.renderer || null;
const maxAniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
const hdrFloatSupported = Boolean(options.hdrFloatSupported ?? true);
const isSoftwareGl = Boolean(options.isSoftwareGl ?? false);
const fogHex = 0x091224;
const fogDensity = 0.0104;
scene.background = new THREE.Color(0x060b18);
scene.fog = new THREE.FogExp2(fogHex, fogDensity);
const transitEnvRT = renderer ? track(createTransitPMREMEnvironment(renderer)) : null;
scene.environment = transitEnvRT ? transitEnvRT.texture : (library?.envRT?.texture || null);
const wetConcrete = createWetConcreteTextures(maxAniso);
track(wetConcrete.map);
track(wetConcrete.roughnessMap);
const skyscraperMaps = createTokyoSkyscraperFacadeMaps(maxAniso);
track(skyscraperMaps.map);
track(skyscraperMaps.emissiveMap);
const boardTex = track(createStationDepartureBoardTexture(maxAniso));
const rollsignTex = track(createDestinationRollsignTexture(maxAniso));
const skyUniforms = {
uMistGlow: { value: 0.25 },
uTintColor: { value: new THREE.Color(0xffffff) },
uTintStrength: { value: 0.0 },
};
const skyGeo = track(new THREE.SphereGeometry(290, 32, 20));
const skyMat = track(new THREE.ShaderMaterial({
side: THREE.BackSide,
depthWrite: false,
uniforms: skyUniforms,
vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
fragmentShader: MONORAIL_SKY_FRAGMENT_SHADER,
}));
const skyMesh = new THREE.Mesh(skyGeo, skyMat);
skyMesh.name = 'monorail-nocturnal-sky';
skyMesh.userData.aovHideInGeoPass = true;
scene.add(skyMesh);
const concreteMat = track(new THREE.MeshStandardMaterial({
color: 0xd8dfe8,
map: wetConcrete.map,
roughnessMap: wetConcrete.roughnessMap,
roughness: 0.78,
metalness: 0.10,
...(library?.brutalistConcrete?.normalMap
? { normalMap: library.brutalistConcrete.normalMap }
: (library?.basalt?.normalMap ? { normalMap: library.basalt.normalMap } : {})),
normalScale: new THREE.Vector2(0.22, 0.22),
envMapIntensity: 0.80,
}));
const darkSteelMat = track(new THREE.MeshStandardMaterial({
color: 0x1d2533,
roughness: 0.36,
metalness: 0.86,
envMapIntensity: 1.10,
}));
const brushedSteelMat = track(new THREE.MeshStandardMaterial({
color: 0x9caabd,
roughness: 0.24,
metalness: 0.92,
...(library?.brushedMetal?.roughnessMap ? { roughnessMap: library.brushedMetal.roughnessMap } : {}),
envMapIntensity: 1.32,
}));
const powerRailMat = track(new THREE.MeshStandardMaterial({
color: 0xd0a272,
roughness: 0.20,
metalness: 0.94,
envMapIntensity: 1.45,
}));
const neopreneMat = track(new THREE.MeshStandardMaterial({
color: 0x12161e,
roughness: 0.88,
metalness: 0.08,
}));
const S_START = 36.0;
const S_END = -230.0;
const CURVE_SEGS = 128;
const hw = MONORAIL_SPEC.beamWidth * 0.5;
const bh = MONORAIL_SPEC.beamHeight;
const ch = 0.095;
const straddleProfile = [
[-hw + ch, 0.0],
[hw - ch, 0.0],
[hw, -ch],
[hw, -bh + ch],
[hw - ch, -bh],
[-hw + ch, -bh],
[-hw, -bh + ch],
[-hw, -ch],
[-hw + ch, 0.0],
];
const beamGeoL = buildSweptTrackGeometry(straddleProfile, -MONORAIL_SPEC.trackOffset, S_START, S_END, CURVE_SEGS, 0.24, 0.45);
const beamGeoR = buildSweptTrackGeometry(straddleProfile, MONORAIL_SPEC.trackOffset, S_START, S_END, CURVE_SEGS, 0.24, 0.45);
const ST_S0 = MONORAIL_SPEC.stationStartS;
const ST_S1 = MONORAIL_SPEC.stationEndS;
const ST_Y = 0.24;
const platBaseProf = [
[4.06, ST_Y - 0.02],
[9.72, ST_Y - 0.02],
[9.72, -1.35],
[9.25, -1.82],
[4.48, -1.82],
[4.06, -0.35],
[4.06, ST_Y - 0.02],
];
const platBaseGeo = buildSweptTrackGeometry(platBaseProf, 0, ST_S0, ST_S1, 32, 0.22, 0.35);
const endCapFront = makeBeveledBar(5.60, 2.02, 0.48, 0.04);
const pCap0 = evalTrackPoint(ST_S0 - 0.18, 6.89, -0.80);
endCapFront.rotateY(pCap0.yaw);
endCapFront.translate(pCap0.x, pCap0.y, pCap0.z);
const endCapRear = makeBeveledBar(5.60, 2.02, 0.48, 0.04);
const pCap1 = evalTrackPoint(ST_S1 + 0.18, 6.89, -0.80);
endCapRear.rotateY(pCap1.yaw);
endCapRear.translate(pCap1.x, pCap1.y, pCap1.z);
const mergedBeamsGeo = track(mergeSimpleGeometries([beamGeoL, beamGeoR, platBaseGeo, endCapFront, endCapRear]));
[beamGeoL, beamGeoR, platBaseGeo, endCapFront, endCapRear].forEach((g) => g.dispose());
const straddleBeamsMesh = new THREE.Mesh(mergedBeamsGeo, concreteMat);
straddleBeamsMesh.name = 'monorail-concrete-straddle-beams';
straddleBeamsMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
scene.add(straddleBeamsMesh);
const railProf = [
[-0.032, 0.052],
[0.022, 0.052],
[0.042, 0.032],
[0.042, -0.032],
[0.022, -0.052],
[-0.032, -0.052],
[-0.042, -0.032],
[-0.042, 0.032],
[-0.032, 0.052],
];
const makeBusbar = (trackOff, sideSign, yPos) => {
const prof = railProf.map(([px, py]) => [px * sideSign + sideSign * (hw + 0.052), py + yPos]);
return buildSweptTrackGeometry(prof, trackOff, S_START, S_END, 104, 0.25, 1.0);
};
const busGeos = [
makeBusbar(-MONORAIL_SPEC.trackOffset, 1, -0.44),
makeBusbar(-MONORAIL_SPEC.trackOffset, 1, -0.78),
makeBusbar(-MONORAIL_SPEC.trackOffset, -1, -0.44),
makeBusbar(MONORAIL_SPEC.trackOffset, -1, -0.44),
makeBusbar(MONORAIL_SPEC.trackOffset, -1, -0.78),
makeBusbar(MONORAIL_SPEC.trackOffset, 1, -0.44),
makeBusbar(MONORAIL_SPEC.trackOffset, 1, -0.78),
];
const mergedBusGeo = track(mergeSimpleGeometries(busGeos));
busGeos.forEach((g) => g.dispose());
const busbarsMesh = new THREE.Mesh(mergedBusGeo, powerRailMat);
busbarsMesh.name = 'monorail-side-power-rails';
busbarsMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
scene.add(busbarsMesh);
const _mat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scl = new THREE.Vector3(1, 1, 1);
const _euler = new THREE.Euler();
const bracketStepCount = 54;
const bracketGeo = track(createPowerRailInsulatorBracketGeometry());
const railBrackets = new THREE.InstancedMesh(bracketGeo, darkSteelMat, bracketStepCount * 2);
railBrackets.name = 'monorail-power-rail-brackets';
railBrackets.layers.set(REFLECTION_EXCLUDE_LAYER);
for (let i = 0; i < bracketStepCount; i++) {
const bs = 28.0 - i * 4.2;
const c = evalViaductCurve(bs);
_euler.set(0, c.yaw, 0);
_quat.setFromEuler(_euler);
const pL = evalTrackPoint(bs, -MONORAIL_SPEC.trackOffset + hw + 0.02, -0.61);
_pos.set(pL.x, pL.y, pL.z);
_mat.compose(_pos, _quat, _scl);
railBrackets.setMatrixAt(i * 2, _mat);
const pR = evalTrackPoint(bs, MONORAIL_SPEC.trackOffset + hw + 0.02, -0.61);
_pos.set(pR.x, pR.y, pR.z);
_mat.compose(_pos, _quat, _scl);
railBrackets.setMatrixAt(i * 2 + 1, _mat);
}
railBrackets.instanceMatrix.needsUpdate = true;
railBrackets.computeBoundingSphere();
scene.add(railBrackets);
const catwalkProf = [
[-1.42, -0.84],
[1.42, -0.84],
[1.48, -0.90],
[1.42, -0.98],
[-1.42, -0.98],
[-1.48, -0.90],
[-1.42, -0.84],
];
const catwalkGeo = track(buildSweptTrackGeometry(catwalkProf, 0, S_START, S_END, 96, 0.4, 0.8));
const catwalkMesh = new THREE.Mesh(catwalkGeo, darkSteelMat);
catwalkMesh.name = 'monorail-maintenance-catwalk';
catwalkMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
scene.add(catwalkMesh);
const railPipeProf = [
[-0.022, 0.028],
[0.022, 0.028],
[0.028, 0.0],
[0.022, -0.028],
[-0.022, -0.028],
[-0.028, 0.0],
[-0.022, 0.028],
];
const handrailGeos = [
buildSweptTrackGeometry(railPipeProf.map(([px, py]) => [px - 1.36, py - 0.16]), 0, S_START, S_END, 88, 0.2, 1.0),
buildSweptTrackGeometry(railPipeProf.map(([px, py]) => [px + 1.36, py - 0.16]), 0, S_START, S_END, 88, 0.2, 1.0),
buildSweptTrackGeometry(railPipeProf.map(([px, py]) => [px - 1.36, py - 0.48]), 0, S_START, S_END, 88, 0.2, 1.0),
buildSweptTrackGeometry(railPipeProf.map(([px, py]) => [px + 1.36, py - 0.48]), 0, S_START, S_END, 88, 0.2, 1.0),
];
const mergedHandrailsGeo = track(mergeSimpleGeometries(handrailGeos));
handrailGeos.forEach((g) => g.dispose());
const handrailsMesh = new THREE.Mesh(mergedHandrailsGeo, brushedSteelMat);
handrailsMesh.name = 'monorail-catwalk-handrails';
handrailsMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
scene.add(handrailsMesh);
const pylonCount = 20;
const stPierCount = 4;
const hammerheadGeo = track(createTPylonHammerheadGeometry());
const columnGeo = track(createFlutedPylonColumnGeometry());
const expansionJointGeo = track(createBeveledExpansionJointGeometry());
const pylonCaps = new THREE.InstancedMesh(hammerheadGeo, concreteMat, pylonCount);
const pylonCols = new THREE.InstancedMesh(columnGeo, concreteMat, pylonCount + stPierCount);
const expansionJoints = new THREE.InstancedMesh(expansionJointGeo, neopreneMat, pylonCount * 2);
pylonCaps.name = 'monorail-t-pylon-caps';
pylonCols.name = 'monorail-t-pylon-columns';
expansionJoints.name = 'monorail-expansion-joints';
pylonCaps.layers.set(REFLECTION_EXCLUDE_LAYER);
pylonCols.layers.set(REFLECTION_EXCLUDE_LAYER);
expansionJoints.layers.set(REFLECTION_EXCLUDE_LAYER);
for (let i = 0; i < pylonCount; i++) {
const ps = 24.0 - i * 12.6;
const c = evalViaductCurve(ps);
_euler.set(0, c.yaw, 0);
_quat.setFromEuler(_euler);
_pos.set(c.x, -1.78, c.z);
_mat.compose(_pos, _quat, _scl);
pylonCaps.setMatrixAt(i, _mat);
_pos.set(c.x, -3.92, c.z);
_mat.compose(_pos, _quat, _scl);
pylonCols.setMatrixAt(i, _mat);
for (let side = 0; side < 2; side++) {
const off = side === 0 ? -MONORAIL_SPEC.trackOffset : MONORAIL_SPEC.trackOffset;
const bp = evalTrackPoint(ps, off, 0.0);
_pos.set(bp.x, bp.y, bp.z);
_mat.compose(_pos, _quat, _scl);
expansionJoints.setMatrixAt(i * 2 + side, _mat);
}
}
for (let i = 0; i < stPierCount; i++) {
const ps = ST_S0 - 5.0 - i * ((ST_S0 - ST_S1 - 10.0) / (stPierCount - 1));
const p = evalTrackPoint(ps, 6.9, -1.82);
_euler.set(0, p.yaw, 0);
_quat.setFromEuler(_euler);
_pos.set(p.x, p.y, p.z);
_mat.compose(_pos, _quat, _scl);
pylonCols.setMatrixAt(pylonCount + i, _mat);
}
pylonCaps.instanceMatrix.needsUpdate = true;
pylonCols.instanceMatrix.needsUpdate = true;
expansionJoints.instanceMatrix.needsUpdate = true;
pylonCaps.computeBoundingSphere();
pylonCols.computeBoundingSphere();
expansionJoints.computeBoundingSphere();
scene.add(pylonCaps, pylonCols, expansionJoints);
const gantrySs = [-2.5, -72.0, -104.0, -136.0, -168.0, -200.0];
const gPostL = createBeveledGantryColumnGeometry();
gPostL.translate(-4.38, 0.0, 0.0);
const gPostR = createBeveledGantryColumnGeometry();
gPostR.translate(4.38, 0.0, 0.0);
const gTruss = createBeveledSignalGantryTrussGeometry();
gTruss.translate(0.0, 5.76, 0.0);
const gSigL = createBeveledSignalHousingGeometry();
gSigL.translate(-MONORAIL_SPEC.trackOffset, 5.05, 0.0);
const gSigR = createBeveledSignalHousingGeometry();
gSigR.translate(MONORAIL_SPEC.trackOffset, 5.05, 0.0);
const gantryStructureGeo = track(mergeSimpleGeometries([gPostL, gPostR, gTruss, gSigL, gSigR]));
[gPostL, gPostR, gTruss, gSigL, gSigR].forEach((g) => g.dispose());
const gSigLampGeo = track(new THREE.CircleGeometry(0.125, 16));
const gantryStructures = new THREE.InstancedMesh(gantryStructureGeo, darkSteelMat, gantrySs.length);
const signalLampMat = track(new THREE.MeshBasicMaterial({
color: 0xffffff,
side: THREE.DoubleSide,
toneMapped: false,
}));
const gantrySigLamps = new THREE.InstancedMesh(gSigLampGeo, signalLampMat, gantrySs.length * 2);
gantryStructures.name = 'monorail-signal-gantry-trusses';
gantrySigLamps.name = 'monorail-signal-aspect-lamps';
const _sigCol = new THREE.Color();
for (let i = 0; i < gantrySs.length; i++) {
const gs = gantrySs[i];
const c = evalViaductCurve(gs);
_euler.set(0, c.yaw, 0);
_quat.setFromEuler(_euler);
_pos.set(c.x, 0.0, c.z);
_mat.compose(_pos, _quat, _scl);
gantryStructures.setMatrixAt(i, _mat);
for (let side = 0; side < 2; side++) {
const off = side === 0 ? -MONORAIL_SPEC.trackOffset : MONORAIL_SPEC.trackOffset;
const sp = evalTrackPoint(gs, off, 5.05);
_pos.set(sp.x + c.tx * 0.16, sp.y + 0.10, sp.z + c.tz * 0.16);
_mat.compose(_pos, _quat, _scl);
gantrySigLamps.setMatrixAt(i * 2 + side, _mat);
if (side === 0) {
_sigCol.setRGB(0.24, 2.45, 1.18);
} else {
_sigCol.setRGB(2.45, 1.42, 0.22);
}
gantrySigLamps.setColorAt(i * 2 + side, _sigCol);
}
}
gantryStructures.instanceMatrix.needsUpdate = true;
gantrySigLamps.instanceMatrix.needsUpdate = true;
if (gantrySigLamps.instanceColor) gantrySigLamps.instanceColor.needsUpdate = true;
gantryStructures.computeBoundingSphere();
gantrySigLamps.computeBoundingSphere();
scene.add(gantryStructures, gantrySigLamps);
const VIA_LEDS = MONORAIL_SPEC.viaductLedSegments;
const viaLedGeo = track(makeBeveledBar(0.095, 0.165, 3.05, 0.018));
const viaLedMat = track(new THREE.MeshBasicMaterial({
color: 0xffffff,
toneMapped: false,
}));
const viaductLedInst = new THREE.InstancedMesh(viaLedGeo, viaLedMat, VIA_LEDS * 3);
viaductLedInst.name = 'monorail-viaduct-diegetic-led-ribs';
viaductLedInst.layers.set(REFLECTION_EXCLUDE_LAYER);
const _ledCol = new THREE.Color();
for (let i = 0; i < VIA_LEDS; i++) {
const ls = 18.0 - i * 3.55;
const c = evalViaductCurve(ls);
_euler.set(0, c.yaw, 0);
_quat.setFromEuler(_euler);
const pLInner = evalTrackPoint(ls, -MONORAIL_SPEC.trackOffset + hw + 0.046, -1.18);
_pos.set(pLInner.x, pLInner.y, pLInner.z);
_mat.compose(_pos, _quat, _scl);
viaductLedInst.setMatrixAt(i * 3, _mat);
const pROuter = evalTrackPoint(ls, MONORAIL_SPEC.trackOffset + hw + 0.046, -1.18);
_pos.set(pROuter.x, pROuter.y, pROuter.z);
_mat.compose(_pos, _quat, _scl);
viaductLedInst.setMatrixAt(i * 3 + 1, _mat);
const pLOuter = evalTrackPoint(ls, -(MONORAIL_SPEC.trackOffset + hw + 0.046), -1.18);
_pos.set(pLOuter.x, pLOuter.y, pLOuter.z);
_mat.compose(_pos, _quat, _scl);
viaductLedInst.setMatrixAt(i * 3 + 2, _mat);
_ledCol.setRGB(1.15, 0.50, 0.16);
viaductLedInst.setColorAt(i * 3, _ledCol);
viaductLedInst.setColorAt(i * 3 + 1, _ledCol);
viaductLedInst.setColorAt(i * 3 + 2, _ledCol);
}
viaductLedInst.instanceMatrix.needsUpdate = true;
if (viaductLedInst.instanceColor) viaductLedInst.instanceColor.needsUpdate = true;
viaductLedInst.computeBoundingSphere();
scene.add(viaductLedInst);
const platformReflection = track(createPlanarReflection({
yLevel: ST_Y,
hdrFloatSupported,
clipBias: 0.012,
}));
const platDeckProf = [
[4.10, ST_Y],
[9.65, ST_Y],
];
const platSurfaceGeo = track(buildSweptTrackGeometry(platDeckProf, 0, ST_S0, ST_S1, 32, 0.18, 0.25));
const wetPlatformUniforms = {
tReflection: { value: platformReflection.texture },
uTextureMatrix: { value: platformReflection.textureMatrix },
tConcreteMap: { value: wetConcrete.map },
tRoughMap: { value: wetConcrete.roughnessMap },
uFogColor: { value: new THREE.Color(fogHex) },
uFogDensity: { value: fogDensity },
uMistGlow: { value: 0.25 },
};
const wetPlatformMat = track(new THREE.ShaderMaterial({
uniforms: wetPlatformUniforms,
vertexShader: `
      uniform mat4 uTextureMatrix;
      varying vec4 vReflectCoord;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vReflectCoord = uTextureMatrix * wp;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
fragmentShader: WET_PLATFORM_FRAGMENT_SHADER,
}));
const platformSurfaceMesh = new THREE.Mesh(platSurfaceGeo, wetPlatformMat);
platformSurfaceMesh.name = 'monorail-station-wet-platform';
scene.add(platformSurfaceMesh);
const tactileProf = [
[4.26, ST_Y + 0.025],
[4.70, ST_Y + 0.025],
];
const tactileGeo = track(buildSweptTrackGeometry(tactileProf, 0, ST_S0, ST_S1, 32, 0.4, 1.0));
const tactileMat = track(new THREE.MeshStandardMaterial({
color: 0xffc834,
emissive: 0xffa818,
emissiveIntensity: 0.96,
roughness: 0.45,
metalness: 0.08,
}));
const tactileMesh = new THREE.Mesh(tactileGeo, tactileMat);
tactileMesh.name = 'monorail-station-tactile-strip';
scene.add(tactileMesh);
const gateCount = 13;
const gateFrameGeo = track(createBeveledPlatformGateFrameGeometry());
const gateGlassGeo = track(makeBeveledBar(0.05, 0.92, 2.68, 0.01));
const gateGlassMat = track(new THREE.MeshStandardMaterial({
color: 0x8cccf4,
emissive: 0x184870,
emissiveIntensity: 0.35,
roughness: 0.12,
metalness: 0.25,
transparent: true,
opacity: 0.46,
depthWrite: false,
}));
const gateFrames = new THREE.InstancedMesh(gateFrameGeo, darkSteelMat, gateCount);
const gateGlass = new THREE.InstancedMesh(gateGlassGeo, gateGlassMat, gateCount);
gateFrames.name = 'monorail-platform-gate-frames';
gateGlass.name = 'monorail-platform-gate-glass';
for (let i = 0; i < gateCount; i++) {
const gs = ST_S0 - 1.8 - i * ((ST_S0 - ST_S1 - 3.6) / (gateCount - 1));
const p = evalTrackPoint(gs, 4.18, ST_Y + 0.64);
_euler.set(0, p.yaw, 0);
_quat.setFromEuler(_euler);
_pos.set(p.x, p.y, p.z);
_mat.compose(_pos, _quat, _scl);
gateFrames.setMatrixAt(i, _mat);
_pos.set(p.x, p.y + 0.04, p.z);
_mat.compose(_pos, _quat, _scl);
gateGlass.setMatrixAt(i, _mat);
}
gateFrames.instanceMatrix.needsUpdate = true;
gateGlass.instanceMatrix.needsUpdate = true;
gateFrames.computeBoundingSphere();
gateGlass.computeBoundingSphere();
scene.add(gateFrames, gateGlass);
const canopyRibCount = 10;
const canopyRibGeo = track(createStationCanopyRibGeometry());
const canopyRibs = new THREE.InstancedMesh(canopyRibGeo, darkSteelMat, canopyRibCount);
canopyRibs.name = 'monorail-station-canopy-ribs';
for (let i = 0; i < canopyRibCount; i++) {
const rs = ST_S0 - 1.0 - i * ((ST_S0 - ST_S1 - 2.0) / (canopyRibCount - 1));
const c = evalViaductCurve(rs);
_euler.set(0, c.yaw, 0);
_quat.setFromEuler(_euler);
_pos.set(c.x, 0.0, c.z);
_mat.compose(_pos, _quat, _scl);
canopyRibs.setMatrixAt(i, _mat);
}
canopyRibs.instanceMatrix.needsUpdate = true;
canopyRibs.computeBoundingSphere();
scene.add(canopyRibs);
const canopyRoofProf = [
[1.46, 6.08],
[4.62, 5.82],
[9.45, 5.32],
[9.45, 5.48],
[4.62, 5.98],
[1.46, 6.22],
[1.46, 6.08],
];
const canopyRoofGeo = track(buildSweptTrackGeometry(canopyRoofProf, 0, ST_S0 + 0.6, ST_S1 - 0.6, 32, 0.25, 0.5));
const canopyGlassMat = track(new THREE.MeshStandardMaterial({
color: 0x365474,
roughness: 0.14,
metalness: 0.58,
transparent: true,
opacity: 0.74,
envMapIntensity: 1.45,
}));
const canopyRoofMesh = new THREE.Mesh(canopyRoofGeo, canopyGlassMat);
canopyRoofMesh.name = 'monorail-station-canopy-glass';
scene.add(canopyRoofMesh);
const coveProf = [
[4.85, 5.66],
[6.65, 5.46],
];
const coveGeo = track(buildSweptTrackGeometry(coveProf, 0, ST_S0 - 0.6, ST_S1 + 0.6, 24, 0.2, 1.0));
const coveMat = track(new THREE.MeshBasicMaterial({
color: new THREE.Color(1.52, 1.10, 0.64),
side: THREE.DoubleSide,
toneMapped: false,
}));
const coveMesh = new THREE.Mesh(coveGeo, coveMat);
coveMesh.name = 'monorail-station-warm-cove-light';
scene.add(coveMesh);
const CANOPY_LEDS = MONORAIL_SPEC.canopyLedSegments;
const canopyLedGeo = track(makeBeveledBar(0.18, 0.20, 1.20, 0.025));
const canopyLedMat = track(new THREE.MeshBasicMaterial({
color: 0xffffff,
toneMapped: false,
}));
const canopyLedInst = new THREE.InstancedMesh(canopyLedGeo, canopyLedMat, CANOPY_LEDS * 2);
canopyLedInst.name = 'monorail-station-canopy-diegetic-leds';
for (let i = 0; i < CANOPY_LEDS; i++) {
const cs = ST_S0 - 0.6 - i * ((ST_S0 - ST_S1 - 1.2) / (CANOPY_LEDS - 1));
const pOuter = evalTrackPoint(cs, 1.44, 6.02);
_euler.set(0, pOuter.yaw, 0);
_quat.setFromEuler(_euler);
_pos.set(pOuter.x, pOuter.y, pOuter.z);
_mat.compose(_pos, _quat, _scl);
canopyLedInst.setMatrixAt(i * 2, _mat);
const pSoffit = evalTrackPoint(cs, 4.38, 5.72);
_pos.set(pSoffit.x, pSoffit.y, pSoffit.z);
_mat.compose(_pos, _quat, _scl);
canopyLedInst.setMatrixAt(i * 2 + 1, _mat);
_ledCol.setRGB(0.28, 0.94, 1.38);
canopyLedInst.setColorAt(i * 2, _ledCol);
canopyLedInst.setColorAt(i * 2 + 1, _ledCol);
}
canopyLedInst.instanceMatrix.needsUpdate = true;
if (canopyLedInst.instanceColor) canopyLedInst.instanceColor.needsUpdate = true;
canopyLedInst.computeBoundingSphere();
scene.add(canopyLedInst);
const canopyBands = new Float32Array(CANOPY_LEDS);
canopyBands.fill(0.14);
const viaductBands = new Float32Array(VIA_LEDS);
viaductBands.fill(0.12);
const boardGroup = new THREE.Group();
const boardPt = evalTrackPoint(-23.5, 5.65, 4.32);
boardGroup.position.set(boardPt.x, boardPt.y, boardPt.z);
boardGroup.rotation.y = boardPt.yaw - 0.12;
boardGroup.name = 'monorail-station-departure-board';
const bHouse = makeBeveledBar(4.65, 1.28, 0.26, 0.035);
const bHangL = makeBeveledBar(0.09, 1.25, 0.09, 0.015);
bHangL.translate(-1.65, 0.98, 0);
const bHangR = makeBeveledBar(0.09, 1.25, 0.09, 0.015);
bHangR.translate(1.65, 0.98, 0);
const boardFrameGeo = track(mergeSimpleGeometries([bHouse, bHangL, bHangR]));
[bHouse, bHangL, bHangR].forEach((g) => g.dispose());
const boardHousing = new THREE.Mesh(boardFrameGeo, darkSteelMat);
const boardScreenUniforms = {
uBoardTex: { value: boardTex },
uBands: { value: canopyBands },
uActivity: { value: 0.25 },
uShowSpectrum: { value: 1.0 },
uTintColor: { value: new THREE.Color(0xffffff) },
uTintStrength: { value: 0.0 },
};
const boardScreenMat = track(new THREE.ShaderMaterial({
uniforms: boardScreenUniforms,
vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
fragmentShader: STATION_BOARD_SPECTRUM_FRAGMENT_SHADER,
toneMapped: false,
}));
const boardScreenGeo = track(new THREE.PlaneGeometry(4.38, 1.08));
const boardScreen = new THREE.Mesh(boardScreenGeo, boardScreenMat);
boardScreen.position.z = 0.14;
boardGroup.add(boardHousing, boardScreen);
scene.add(boardGroup);
const TOTAL_CARS = MONORAIL_SPEC.inboundCarCount + MONORAIL_SPEC.outboundCarCount;
const TOTAL_BELLOWS = (MONORAIL_SPEC.inboundCarCount - 1) + (MONORAIL_SPEC.outboundCarCount - 1);
const trainBodyMat = track(new THREE.MeshStandardMaterial({
color: 0xd6dfec,
roughness: 0.24,
metalness: 0.80,
...(library?.brushedMetal?.roughnessMap ? { roughnessMap: library.brushedMetal.roughnessMap } : {}),
envMapIntensity: 1.42,
}));
const trainObsidianMat = track(new THREE.MeshStandardMaterial({
color: 0x141b26,
roughness: 0.30,
metalness: 0.74,
envMapIntensity: 1.14,
}));
const trainLiveryMat = track(new THREE.MeshStandardMaterial({
color: 0x1896e8,
emissive: 0x0c62b2,
emissiveIntensity: 1.05,
roughness: 0.22,
metalness: 0.58,
}));
const cabinWinUniforms = {
uCabinGlow: { value: 1.54 },
uTime: { value: 0.0 },
uTintColor: { value: new THREE.Color(0xffffff) },
uTintStrength: { value: 0.0 },
};
const cabinWinMat = track(new THREE.ShaderMaterial({
uniforms: cabinWinUniforms,
vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNorm;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vWorldNorm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldNorm = normalize(mat3(modelMatrix) * normal);
        #endif
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
fragmentShader: MONORAIL_CABIN_WINDOW_FRAGMENT_SHADER,
toneMapped: false,
}));
const carBodyGeo = track(createMonorailCarBodyGeometry(MONORAIL_SPEC.carLength));
const rawSkirt = createStraddleBogieSkirtGeometry(MONORAIL_SPEC.carLength - 0.08);
const rawHvacF = createBeveledHvacPodGeometry();
rawHvacF.translate(0, 2.82, 2.1);
const rawHvacR = createBeveledHvacPodGeometry();
rawHvacR.translate(0, 2.82, -2.1);
const carChassisGeo = track(mergeSimpleGeometries([rawSkirt, rawHvacF, rawHvacR]));
[rawSkirt, rawHvacF, rawHvacR].forEach((g) => g.dispose());
const winL = new THREE.PlaneGeometry(MONORAIL_SPEC.carLength * 0.88, 0.94);
winL.rotateY(-Math.PI * 0.5);
winL.rotateZ(-0.02985);
winL.translate(-1.370, 1.56, 0);
const winR = new THREE.PlaneGeometry(MONORAIL_SPEC.carLength * 0.88, 0.94);
winR.rotateY(Math.PI * 0.5);
winR.rotateZ(0.02985);
winR.translate(1.370, 1.56, 0);
const carWindowGeo = track(mergeSimpleGeometries([winL, winR]));
winL.dispose();
winR.dispose();
const liveryL = makeBeveledBar(0.048, 0.22, MONORAIL_SPEC.carLength * 0.97, 0.011);
liveryL.translate(-1.384, 0.86, 0);
const liveryR = makeBeveledBar(0.048, 0.22, MONORAIL_SPEC.carLength * 0.97, 0.011);
liveryR.translate(1.384, 0.86, 0);
const carLiveryGeo = track(mergeSimpleGeometries([liveryL, liveryR]));
liveryL.dispose();
liveryR.dispose();
const bellowsGeo = track(createPleatedBellowsGeometry());
const trainBodyInst = new THREE.InstancedMesh(carBodyGeo, trainBodyMat, TOTAL_CARS);
const trainSkirtInst = new THREE.InstancedMesh(carChassisGeo, trainObsidianMat, TOTAL_CARS);
const trainWindowInst = new THREE.InstancedMesh(carWindowGeo, cabinWinMat, TOTAL_CARS);
const trainLiveryInst = new THREE.InstancedMesh(carLiveryGeo, trainLiveryMat, TOTAL_CARS);
const trainBellowsInst = new THREE.InstancedMesh(bellowsGeo, neopreneMat, TOTAL_BELLOWS);
[trainBodyInst, trainSkirtInst, trainWindowInst, trainLiveryInst, trainBellowsInst].forEach((im) => {
im.frustumCulled = false;
});
trainBodyInst.name = 'monorail-train-bodies';
trainSkirtInst.name = 'monorail-train-straddle-skirts';
trainWindowInst.name = 'monorail-train-parallax-windows';
trainLiveryInst.name = 'monorail-train-livery-stripes';
trainBellowsInst.name = 'monorail-train-articulated-bellows';
scene.add(trainBodyInst, trainSkirtInst, trainWindowInst, trainLiveryInst, trainBellowsInst);
const sparkGeo = track(new THREE.SphereGeometry(0.11, 10, 8));
const sparkMat = track(new THREE.MeshBasicMaterial({
color: new THREE.Color(0.60, 1.55, 2.35),
transparent: true,
opacity: 0.0,
blending: THREE.AdditiveBlending,
depthWrite: false,
toneMapped: false,
}));
const sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, MONORAIL_SPEC.inboundCarCount * 2);
sparkInst.frustumCulled = false;
sparkInst.name = 'monorail-power-rail-sparks';
sparkInst.layers.set(REFLECTION_EXCLUDE_LAYER);
scene.add(sparkInst);
const CAB_COUNT = 3;
const cabZ0 = MONORAIL_SPEC.carLength * 0.5 - 0.06;
const cabNosePart = createAerodynamicCabNoseGeometry();
cabNosePart.translate(0, 0, cabZ0);
const cabNoseGeo = track(cabNosePart);
const cabSkirtPart = createCabStraddleSkirtExtensionGeometry();
cabSkirtPart.translate(0, 0, MONORAIL_SPEC.carLength * 0.5 - 0.08);
const cabVisorPart = createRakedWindshieldGeometry(1.88, 1.44);
cabVisorPart.translate(0, 1.68, cabZ0 + 2.68);
const cabObsidianGeo = track(mergeSimpleGeometries([cabSkirtPart, cabVisorPart]));
cabSkirtPart.dispose();
cabVisorPart.dispose();
const wsPart = createRakedWindshieldGeometry(1.72, 1.28);
wsPart.translate(0, 1.68, cabZ0 + 2.72);
const windshieldGeo = track(wsPart);
const windshieldMat = track(new THREE.MeshStandardMaterial({
color: 0x0c182a,
roughness: 0.06,
metalness: 0.82,
envMapIntensity: 1.95,
}));
const nacPart = makeBeveledBar(1.52, 0.30, 0.28, 0.028);
nacPart.translate(0, 0.72, cabZ0 + 3.33);
const nacelleGeo = track(nacPart);
const cabNoseInst = new THREE.InstancedMesh(cabNoseGeo, trainBodyMat, CAB_COUNT);
const cabObsidianInst = new THREE.InstancedMesh(cabObsidianGeo, trainObsidianMat, CAB_COUNT);
const cabWindshieldInst = new THREE.InstancedMesh(windshieldGeo, windshieldMat, CAB_COUNT);
const cabNacelleInst = new THREE.InstancedMesh(nacelleGeo, neopreneMat, CAB_COUNT);
[cabNoseInst, cabObsidianInst, cabWindshieldInst, cabNacelleInst].forEach((im) => {
im.frustumCulled = false;
});
cabNoseInst.name = 'monorail-cab-noses';
cabObsidianInst.name = 'monorail-cab-cowlings-and-visors';
cabWindshieldInst.name = 'monorail-cab-windshields';
cabNacelleInst.name = 'monorail-cab-lamp-nacelles';
scene.add(cabNoseInst, cabObsidianInst, cabWindshieldInst, cabNacelleInst);
const leadCabGroup = new THREE.Group();
leadCabGroup.name = 'monorail-hero-lead-cab';
scene.add(leadCabGroup);
const nsL = makeBeveledBar(0.050, 0.20, 2.35, 0.012);
nsL.rotateY(0.145);
nsL.translate(-1.20, 0.86, cabZ0 + 1.15);
const nsR = makeBeveledBar(0.050, 0.20, 2.35, 0.012);
nsR.rotateY(-0.145);
nsR.translate(1.20, 0.86, cabZ0 + 1.15);
const noseStripesGeo = track(mergeSimpleGeometries([nsL, nsR]));
nsL.dispose();
nsR.dispose();
const noseStripesMesh = new THREE.Mesh(noseStripesGeo, trainLiveryMat);
leadCabGroup.add(noseStripesMesh);
const rollsignGeo = track(new THREE.PlaneGeometry(0.96, 0.21));
const rollsignMat = track(new THREE.MeshBasicMaterial({
map: rollsignTex,
toneMapped: false,
}));
const rollsignMesh = new THREE.Mesh(rollsignGeo, rollsignMat);
rollsignMesh.position.set(0, 2.02, cabZ0 + 2.40);
rollsignMesh.rotation.x = -0.793;
leadCabGroup.add(rollsignMesh);
const headlampMat = track(new THREE.MeshBasicMaterial({
color: new THREE.Color(2.65, 2.44, 2.04),
toneMapped: false,
}));
const hlPartL = makeBeveledBar(0.38, 0.16, 0.10, 0.018);
hlPartL.translate(-0.48, 0.72, cabZ0 + 3.45);
const hlPartR = makeBeveledBar(0.38, 0.16, 0.10, 0.018);
hlPartR.translate(0.48, 0.72, cabZ0 + 3.45);
const hlDrl = makeBeveledBar(0.46, 0.055, 0.09, 0.012);
hlDrl.translate(0.0, 0.72, cabZ0 + 3.44);
const headlampsGeo = track(mergeSimpleGeometries([hlPartL, hlPartR, hlDrl]));
[hlPartL, hlPartR, hlDrl].forEach((g) => g.dispose());
const headlampsMesh = new THREE.Mesh(headlampsGeo, headlampMat);
leadCabGroup.add(headlampsMesh);
const coneLPart = new THREE.ConeGeometry(1.08, 15.5, 20, 1, true);
coneLPart.rotateX(-Math.PI * 0.5);
coneLPart.translate(-0.48, 0.58, cabZ0 + 11.20);
const coneRPart = new THREE.ConeGeometry(1.08, 15.5, 20, 1, true);
coneRPart.rotateX(-Math.PI * 0.5);
coneRPart.translate(0.48, 0.58, cabZ0 + 11.20);
const mergedConesGeo = track(mergeSimpleGeometries([coneLPart, coneRPart]));
coneLPart.dispose();
coneRPart.dispose();
const coneUniforms = {
uIntensity: { value: 0.22 },
uColor: { value: new THREE.Color(1.0, 0.94, 0.80) },
};
const coneMat = track(new THREE.ShaderMaterial({
uniforms: coneUniforms,
vertexShader: `
      varying vec2 vUv;
      varying vec3 vNorm;
      varying vec3 vView;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNorm = normalize(mat3(modelMatrix) * normal);
        vView = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
fragmentShader: HEADLAMP_CONE_FRAGMENT_SHADER,
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
side: THREE.DoubleSide,
toneMapped: false,
}));
const leadConesMesh = new THREE.Mesh(mergedConesGeo, coneMat);
leadConesMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
leadConesMesh.userData.aovHideInGeoPass = true;
leadCabGroup.add(leadConesMesh);
const leadHeadLight = new THREE.PointLight(0xfff0d4, 9.5, 34, 1.5);
leadHeadLight.position.set(0, 1.35, cabZ0 + 5.8);
leadCabGroup.add(leadHeadLight);
const tailLampMat = track(new THREE.MeshBasicMaterial({
color: new THREE.Color(2.95, 0.16, 0.22),
toneMapped: false,
}));
const tBar = makeBeveledBar(1.38, 0.11, 0.10, 0.016);
tBar.translate(0, 0.72, cabZ0 + 3.44);
const tPodL = makeBeveledBar(0.36, 0.17, 0.10, 0.018);
tPodL.translate(-0.48, 0.72, cabZ0 + 3.46);
const tPodR = makeBeveledBar(0.36, 0.17, 0.10, 0.018);
tPodR.translate(0.48, 0.72, cabZ0 + 3.46);
const tailClusterGeo = track(mergeSimpleGeometries([tBar, tPodL, tPodR]));
[tBar, tPodL, tPodR].forEach((g) => g.dispose());
const tailLampsInst = new THREE.InstancedMesh(tailClusterGeo, tailLampMat, 2);
tailLampsInst.frustumCulled = false;
tailLampsInst.name = 'monorail-ruby-tail-lamps';
scene.add(tailLampsInst);
const bldgRng = mulberry32(49103);
const bldgCount = 74;
const bldgGeo = track(createChamferedSkyscraperGeometry());
const crownGeo = track(createBeveledTowerCrownGeometry());
const bldgMat = track(new THREE.MeshStandardMaterial({
color: 0xffffff,
map: skyscraperMaps.map,
emissiveMap: skyscraperMaps.emissiveMap,
emissive: 0xffdfb8,
emissiveIntensity: 0.56,
roughness: 0.44,
metalness: 0.52,
envMapIntensity: 0.62,
}));
const crownMat = track(new THREE.MeshStandardMaterial({
color: 0x111827,
roughness: 0.52,
metalness: 0.64,
}));
const beaconGeo = track(new THREE.SphereGeometry(0.28, 8, 8));
const beaconMat = track(new THREE.MeshBasicMaterial({
color: new THREE.Color(2.4, 0.18, 0.18),
toneMapped: false,
}));
const buildings = new THREE.InstancedMesh(bldgGeo, bldgMat, bldgCount);
const crowns = new THREE.InstancedMesh(crownGeo, crownMat, bldgCount);
const beaconPositions = [];
buildings.name = 'monorail-nocturnal-skyline-towers';
crowns.name = 'monorail-skyline-penthouses';
const _bCol = new THREE.Color();
for (let i = 0; i < bldgCount; i++) {
const side = i % 2 === 0 ? -1 : 1;
const isFar = i >= 46;
const sDist = isFar
? (-112.0 - bldgRng() * 122.0)
: (10.0 - (i * 4.3) - bldgRng() * 6.0);
const c = evalViaductCurve(sDist);
const minOff = (side > 0 && sDist < -12 && sDist > -74) ? 20.5 : 16.5;
const latOff = isFar
? (side * (12.0 + bldgRng() * 66.0))
: (side * (minOff + (i % 3) * 11.2 + bldgRng() * 13.5));
const bw = 6.8 + bldgRng() * 11.5;
const bd = 7.2 + bldgRng() * 12.0;
const bhTower = isFar ? (34.0 + bldgRng() * 74.0) : (24.0 + bldgRng() * 58.0);
const baseY = -19.0;
const wx = c.x + c.nx * latOff;
const wz = c.z + c.nz * latOff;
_euler.set(0, c.yaw + (bldgRng() - 0.5) * 0.08, 0);
_quat.setFromEuler(_euler);
_pos.set(wx, baseY + bhTower * 0.5, wz);
_scl.set(bw, bhTower, bd);
_mat.compose(_pos, _quat, _scl);
buildings.setMatrixAt(i, _mat);
const shade = isFar ? (0.58 + (i % 5) * 0.05) : (0.76 + (i % 4) * 0.07);
_bCol.setRGB(shade * 0.92, shade * 0.96, shade * 1.06);
buildings.setColorAt(i, _bCol);
const cw = bw * (0.58 + bldgRng() * 0.22);
const cd = bd * (0.58 + bldgRng() * 0.22);
const chCrown = 3.2 + bldgRng() * 5.8;
_pos.set(wx, baseY + bhTower + chCrown * 0.45, wz);
_scl.set(cw, chCrown, cd);
_mat.compose(_pos, _quat, _scl);
crowns.setMatrixAt(i, _mat);
if (bhTower > 42.0 && beaconPositions.length < 32) {
beaconPositions.push({
x: wx,
y: baseY + bhTower + chCrown + 0.65,
z: wz,
});
}
}
buildings.instanceMatrix.needsUpdate = true;
if (buildings.instanceColor) buildings.instanceColor.needsUpdate = true;
crowns.instanceMatrix.needsUpdate = true;
buildings.computeBoundingSphere();
crowns.computeBoundingSphere();
scene.add(buildings, crowns);
const beacons = new THREE.InstancedMesh(beaconGeo, beaconMat, Math.max(1, beaconPositions.length));
beacons.name = 'monorail-aviation-beacons';
_scl.set(1, 1, 1);
_quat.identity();
for (let i = 0; i < beaconPositions.length; i++) {
const bp = beaconPositions[i];
_pos.set(bp.x, bp.y, bp.z);
_mat.compose(_pos, _quat, _scl);
beacons.setMatrixAt(i, _mat);
}
beacons.instanceMatrix.needsUpdate = true;
beacons.computeBoundingSphere();
scene.add(beacons);
const avenueGeo = track(new THREE.PlaneGeometry(260, 340));
avenueGeo.rotateX(-Math.PI * 0.5);
const avenueMat = track(new THREE.MeshStandardMaterial({
color: 0x090e18,
roughness: 0.40,
metalness: 0.28,
envMapIntensity: 0.45,
}));
const avenueMesh = new THREE.Mesh(avenueGeo, avenueMat);
avenueMesh.position.set(0, -18.5, -100);
avenueMesh.name = 'monorail-lower-boulevard';
avenueMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
scene.add(avenueMesh);
const TRAFFIC_COUNT = 28;
const trafficGeo = track(makeBeveledBar(0.16, 0.10, 3.2, 0.02));
const trafficMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
const trafficInst = new THREE.InstancedMesh(trafficGeo, trafficMat, TRAFFIC_COUNT);
trafficInst.frustumCulled = false;
trafficInst.name = 'monorail-boulevard-traffic-streaks';
trafficInst.layers.set(REFLECTION_EXCLUDE_LAYER);
const trafficSeeds = [];
const tRng = mulberry32(61421);
for (let i = 0; i < TRAFFIC_COUNT; i++) {
const dir = i % 2 === 0 ? 1 : -1;
trafficSeeds.push({
s0: -180.0 + tRng() * 200.0,
lane: dir * (4.2 + tRng() * 5.4),
speed: 6.5 + tRng() * 5.0,
dir,
});
trafficInst.setColorAt(
i,
dir > 0 ? _bCol.setRGB(1.42, 1.12, 0.66) : _bCol.setRGB(1.75, 0.10, 0.14)
);
}
if (trafficInst.instanceColor) trafficInst.instanceColor.needsUpdate = true;
scene.add(trafficInst);
let mistStrata = null;
if (library?.noise3D && library?.blueNoise) {
mistStrata = track(createVolumetricStrataLayer({
type: 'street-fog',
noise3D: library.noise3D,
blueNoise: library.blueNoise,
center: [0, -9.2, -92],
size: [148, 17, 210],
density: 0.72,
steps: isSoftwareGl ? 6 : 18,
primaryColor: 0x264b82,
secondaryColor: 0x1e6094,
accentColor: 0xffa858,
opacity: 0.58,
additive: false,
}));
mistStrata.mesh.name = 'monorail-volumetric-canyon-mist';
mistStrata.mesh.layers.set(REFLECTION_EXCLUDE_LAYER);
mistStrata.mesh.userData.aovHideInGeoPass = true;
scene.add(mistStrata.mesh);
}
const moonKey = new THREE.DirectionalLight(0x8ebaf2, 1.58);
moonKey.position.set(-16, 28, 22);
scene.add(moonKey);
const nightHemi = new THREE.HemisphereLight(0x4c76b8, 0x281d18, 0.82);
scene.add(nightHemi);
const stPt1 = evalTrackPoint(-28, 5.8, 4.6);
const stationLight1 = new THREE.PointLight(0xffb868, 12.5, 30, 1.55);
stationLight1.position.set(stPt1.x, stPt1.y, stPt1.z);
scene.add(stationLight1);
const stPt2 = evalTrackPoint(-54, 5.8, 4.6);
const stationLight2 = new THREE.PointLight(0xffb868, 11.0, 30, 1.55);
stationLight2.position.set(stPt2.x, stPt2.y, stPt2.z);
scene.add(stationLight2);
const _lookTarget = new THREE.Vector3();
const _tintCol = new THREE.Color(0xffffff);
const _cBase = new THREE.Color();
const _cHot = new THREE.Color();
const _cOut = new THREE.Color();
const _sclUnit = new THREE.Vector3(1, 1, 1);
const metrics = {
leadCarS: MONORAIL_SPEC.inboundStartS,
leadCarX: 0,
leadCarZ: MONORAIL_SPEC.inboundStartS,
outboundCarS: MONORAIL_SPEC.outboundStartS,
viaductLedMean: 0.12,
canopyLedMean: 0.14,
bassPulse: 0,
midCascade: 0,
mistGlow: 0,
hasFeedbackBuffer: false,
usesMotionTrailSmear: false,
};
return {
scaleTier: SCALE_TIERS.TIER_2_ATMOSPHERIC,
vFovDeg: MONORAIL_SPEC.vFovDeg,
initialTime: MONORAIL_SPEC.initialTime,
exposure: 1.06,
chromatic: 0.0004,
vignette: 0.22,
grain: 0.008,
anamorphic: 0.12,
anamorphicTint: 0x76c8ff,
gradeSat: 1.06,
bloom: { threshold: 1.26, strength: 0.35, radius: 0.33 },
cameraConfig: {
baseDist: 16.0,
heroHalfWidth: 7.4,
margin: 1.08,
minFactor: 0.94,
maxFactor: 1.24,
},
update({
ballistics: b,
camera,
yaw,
pitch,
aspect,
dt,
stageRig,
audioData,
colorTintHex,
colorTintStrength,
showEqLine,
eqLineStyle,
}) {
const rig = Number(stageRig) || 0;
const drive = computeMonorailAudioDrive(b, rig);
const pose = computeMonorailCameraPose(yaw, pitch, b.slowTime, aspect);
camera.layers.enable(REFLECTION_EXCLUDE_LAYER);
camera.position.set(pose.camX, pose.camY, pose.camZ);
_lookTarget.set(pose.targetX, pose.targetY, pose.targetZ);
camera.lookAt(_lookTarget);
camera.updateMatrixWorld(true);
const tintStr = colorTintHex && colorTintStrength > 0.001 ? clampVal(colorTintStrength, 0, 0.85) : 0.0;
if (tintStr > 0.001) {
_tintCol.set(colorTintHex);
} else {
_tintCol.setHex(0xffffff);
}
skyUniforms.uMistGlow.value = 0.20 + drive.mistGlow * 0.85;
skyUniforms.uTintColor.value.copy(_tintCol);
skyUniforms.uTintStrength.value = tintStr;
if (mistStrata) {
mistStrata.uniforms.uTime.value = b.simTime;
mistStrata.uniforms.uAudioEnergy.value = drive.mistGlow;
mistStrata.uniforms.uHighShimmer.value = drive.highSparkle;
mistStrata.uniforms.uOpacity.value = 0.46 + drive.mistGlow * 0.22;
if (tintStr > 0.001) {
mistStrata.uniforms.uSecondaryColor.value.setHex(0x1e6094).lerp(_tintCol, tintStr * 0.45);
} else {
mistStrata.uniforms.uSecondaryColor.value.setHex(0x1e6094);
}
}
wetPlatformUniforms.uMistGlow.value = 0.22 + drive.mistGlow * 0.65;
let carSlot = 0;
let bellowSlot = 0;
let prevKin = null;
for (let c = 0; c < MONORAIL_SPEC.inboundCarCount; c++) {
const kin = computeMonorailTrainKinematics(b.simTime, c, 1);
_euler.set(0, kin.yaw, 0);
_quat.setFromEuler(_euler);
_pos.set(kin.x, kin.y, kin.z);
_mat.compose(_pos, _quat, _sclUnit);
trainBodyInst.setMatrixAt(carSlot, _mat);
trainSkirtInst.setMatrixAt(carSlot, _mat);
trainWindowInst.setMatrixAt(carSlot, _mat);
trainLiveryInst.setMatrixAt(carSlot, _mat);
if (c === 0) {
leadCabGroup.position.set(kin.x, kin.y, kin.z);
leadCabGroup.rotation.y = kin.yaw;
cabNoseInst.setMatrixAt(0, _mat);
cabObsidianInst.setMatrixAt(0, _mat);
cabWindshieldInst.setMatrixAt(0, _mat);
cabNacelleInst.setMatrixAt(0, _mat);
metrics.leadCarS = kin.s;
metrics.leadCarX = kin.x;
metrics.leadCarZ = kin.z;
}
if (c === MONORAIL_SPEC.inboundCarCount - 1) {
_euler.set(0, kin.yaw + Math.PI, 0);
_quat.setFromEuler(_euler);
_pos.set(kin.x, kin.y, kin.z);
_mat.compose(_pos, _quat, _sclUnit);
cabNoseInst.setMatrixAt(2, _mat);
cabObsidianInst.setMatrixAt(2, _mat);
cabWindshieldInst.setMatrixAt(2, _mat);
cabNacelleInst.setMatrixAt(2, _mat);
tailLampsInst.setMatrixAt(1, _mat);
}
const spkScale = drive.sparkFlash > 0.08
? (0.45 + 0.85 * Math.abs(Math.sin(b.time * 18.0 + c * 2.3)))
: 0.001;
_euler.set(0, kin.yaw, 0);
_quat.setFromEuler(_euler);
_scl.setScalar(spkScale);
_pos.set(kin.x + kin.nx * 0.54 + kin.tx * 2.6, -0.44, kin.z + kin.nz * 0.54 + kin.tz * 2.6);
_mat.compose(_pos, _quat, _scl);
sparkInst.setMatrixAt(c * 2, _mat);
_pos.set(kin.x + kin.nx * 0.54 - kin.tx * 2.6, -0.78, kin.z + kin.nz * 0.54 - kin.tz * 2.6);
_mat.compose(_pos, _quat, _scl);
sparkInst.setMatrixAt(c * 2 + 1, _mat);
if (prevKin) {
const midS = (prevKin.s + kin.s) * 0.5;
const mp = evalTrackPoint(midS, -MONORAIL_SPEC.trackOffset, 0);
_euler.set(0, mp.yaw, 0);
_quat.setFromEuler(_euler);
_pos.set(mp.x, mp.y, mp.z);
_mat.compose(_pos, _quat, _sclUnit);
trainBellowsInst.setMatrixAt(bellowSlot++, _mat);
}
prevKin = kin;
carSlot++;
}
prevKin = null;
for (let c = 0; c < MONORAIL_SPEC.outboundCarCount; c++) {
const kin = computeMonorailTrainKinematics(b.simTime, c, -1);
_euler.set(0, kin.yaw, 0);
_quat.setFromEuler(_euler);
_pos.set(kin.x, kin.y, kin.z);
_mat.compose(_pos, _quat, _sclUnit);
trainBodyInst.setMatrixAt(carSlot, _mat);
trainSkirtInst.setMatrixAt(carSlot, _mat);
trainWindowInst.setMatrixAt(carSlot, _mat);
trainLiveryInst.setMatrixAt(carSlot, _mat);
if (c === 0) {
cabNoseInst.setMatrixAt(1, _mat);
cabObsidianInst.setMatrixAt(1, _mat);
cabWindshieldInst.setMatrixAt(1, _mat);
cabNacelleInst.setMatrixAt(1, _mat);
tailLampsInst.setMatrixAt(0, _mat);
metrics.outboundCarS = kin.s;
}
if (prevKin) {
const midS = (prevKin.s + kin.s) * 0.5;
const mp = evalTrackPoint(midS, MONORAIL_SPEC.trackOffset, 0);
_euler.set(0, mp.yaw, 0);
_quat.setFromEuler(_euler);
_pos.set(mp.x, mp.y, mp.z);
_mat.compose(_pos, _quat, _sclUnit);
trainBellowsInst.setMatrixAt(bellowSlot++, _mat);
}
prevKin = kin;
carSlot++;
}
trainBodyInst.instanceMatrix.needsUpdate = true;
trainSkirtInst.instanceMatrix.needsUpdate = true;
trainWindowInst.instanceMatrix.needsUpdate = true;
trainLiveryInst.instanceMatrix.needsUpdate = true;
trainBellowsInst.instanceMatrix.needsUpdate = true;
cabNoseInst.instanceMatrix.needsUpdate = true;
cabObsidianInst.instanceMatrix.needsUpdate = true;
cabWindshieldInst.instanceMatrix.needsUpdate = true;
cabNacelleInst.instanceMatrix.needsUpdate = true;
tailLampsInst.instanceMatrix.needsUpdate = true;
sparkInst.instanceMatrix.needsUpdate = true;
sparkMat.opacity = clampVal(drive.sparkFlash * 0.88, 0, 0.92);
const ledStats = updateMonorailSpectrumBands({
viaductBuf: viaductBands,
canopyBuf: canopyBands,
audioData,
ballistics: b,
dt,
simTime: b.simTime,
});
const eqActive = eqLineStyle !== 'off' && showEqLine !== false;
const eqModScale = eqLineStyle === 'off' ? 0.55 : 1.0;
_cBase.setRGB(0.68, 0.17, 0.08);
_cHot.setRGB(1.98, 0.98, 0.28);
if (rig === 2) {
_cBase.setRGB(0.58, 0.12, 0.36);
_cHot.setRGB(1.95, 0.46, 0.94);
}
if (tintStr > 0.001) {
_cBase.lerp(_tintCol, tintStr * 0.56);
_cHot.lerp(_tintCol, tintStr * 0.62);
}
const rigScale = rig === 3 ? 0.58 : 1.0;
for (let i = 0; i < VIA_LEDS; i++) {
const v = viaductBands[i] * eqModScale;
const gain = (0.38 + v * 1.58 + drive.bassPulse * 0.46 * eqModScale) * rigScale;
_cOut.copy(_cBase).lerp(_cHot, clampVal(v * 1.18, 0, 1)).multiplyScalar(gain);
viaductLedInst.setColorAt(i * 3, _cOut);
viaductLedInst.setColorAt(i * 3 + 1, _cOut);
viaductLedInst.setColorAt(i * 3 + 2, _cOut);
}
if (viaductLedInst.instanceColor) viaductLedInst.instanceColor.needsUpdate = true;
_cBase.setRGB(0.14, 0.56, 1.02);
_cHot.setRGB(1.22, 1.94, 2.18);
if (tintStr > 0.001) {
_cBase.lerp(_tintCol, tintStr * 0.64);
_cHot.lerp(_tintCol, tintStr * 0.54);
}
for (let i = 0; i < CANOPY_LEDS; i++) {
const v = canopyBands[i] * eqModScale;
const gain = (0.40 + v * 1.52 + drive.midCascade * 0.44 * eqModScale) * rigScale;
_cOut.copy(_cBase).lerp(_cHot, clampVal(v * 1.20, 0, 1)).multiplyScalar(gain);
canopyLedInst.setColorAt(i * 2, _cOut);
canopyLedInst.setColorAt(i * 2 + 1, _cOut);
}
if (canopyLedInst.instanceColor) canopyLedInst.instanceColor.needsUpdate = true;
boardScreenUniforms.uActivity.value = clampVal(drive.midCascade * 0.72 + drive.highSparkle * 0.35, 0, 1.3);
boardScreenUniforms.uShowSpectrum.value = eqActive ? 1.0 : 0.25;
boardScreenUniforms.uTintColor.value.copy(_tintCol);
boardScreenUniforms.uTintStrength.value = tintStr;
cabinWinUniforms.uCabinGlow.value = (1.44 + drive.bassPulse * 0.26 + drive.midCascade * 0.18) * (rig === 3 ? 0.75 : 1.0);
cabinWinUniforms.uTime.value = b.simTime;
cabinWinUniforms.uTintColor.value.copy(_tintCol);
cabinWinUniforms.uTintStrength.value = tintStr;
if (tintStr > 0.001) {
trainLiveryMat.color.setHex(0x1896e8).lerp(_tintCol, tintStr * 0.68);
trainLiveryMat.emissive.setHex(0x0c62b2).lerp(_tintCol, tintStr * 0.68);
} else {
trainLiveryMat.color.setHex(0x1896e8);
trainLiveryMat.emissive.setHex(0x0c62b2);
}
coneUniforms.uIntensity.value = (0.20 + drive.headlampBoost * 0.18) * rigScale;
leadHeadLight.intensity = (8.8 + drive.headlampBoost * 4.5) * rigScale;
signalLampMat.color.setScalar((0.88 + drive.highSparkle * 0.42) * rigScale);
stationLight1.intensity = (12.0 + drive.midCascade * 2.8) * rigScale;
stationLight2.intensity = (10.5 + drive.midCascade * 2.4) * rigScale;
for (let i = 0; i < TRAFFIC_COUNT; i++) {
const ts = trafficSeeds[i];
let s = ts.s0 + ts.dir * b.simTime * ts.speed;
s = (((s + 210.0) % 230.0) + 230.0) % 230.0 - 210.0;
const tp = evalTrackPoint(s, ts.lane, -18.25);
_euler.set(0, tp.yaw, 0);
_quat.setFromEuler(_euler);
_pos.set(tp.x, tp.y, tp.z);
_mat.compose(_pos, _quat, _sclUnit);
trafficInst.setMatrixAt(i, _mat);
}
trafficInst.instanceMatrix.needsUpdate = true;
const pulseB = 0.55 + 0.45 * Math.sin(b.simTime * 2.4);
beaconMat.color.setRGB(2.0 + pulseB * 1.1, 0.14, 0.16);
metrics.viaductLedMean = ledStats.viaductMean;
metrics.canopyLedMean = ledStats.canopyMean;
metrics.bassPulse = drive.bassPulse;
metrics.midCascade = drive.midCascade;
metrics.mistGlow = drive.mistGlow;
return {
anamorphic: 0.11 + drive.headlampBoost * 0.06,
};
},
warmup(_ren, steps = 28, audioData = null, opts = {}) {
viaductBands.fill(0.11);
canopyBands.fill(0.12);
const inferredEnergy = audioData ? clampVal(audioData.energy ?? audioData.rms ?? 0, 0, 1.2) : 0;
const baseSimTime = Number.isFinite(opts?.ballistics?.simTime) ? opts.ballistics.simTime : 0.25;
const bState = {
energy: inferredEnergy,
bass: audioData ? clampVal(audioData.bass ?? inferredEnergy, 0, 1.2) : 0,
mid: audioData ? clampVal(audioData.mid ?? inferredEnergy, 0, 1.2) : 0,
high: audioData ? clampVal(audioData.high ?? inferredEnergy, 0, 1.2) : 0,
idleBlend: inferredEnergy < 0.04 ? 1.0 : 0.0,
simTime: baseSimTime,
};
const count = Math.max(12, Math.min(64, Math.round(Number(steps) || 28)));
for (let s = 0; s < count; s++) {
updateMonorailSpectrumBands({
viaductBuf: viaductBands,
canopyBuf: canopyBands,
audioData,
ballistics: bState,
dt: 1 / 48,
simTime: baseSimTime,
});
}
},
preRender(ren, cam, ctx) {
platformReflection.render(ren, scene, cam, platformSurfaceMesh, {
qualityTier: ctx?.qualityTier ?? 0,
isSoftwareGl: Boolean(ctx?.isSoftwareGl),
});
},
getSceneMetrics() {
return { ...metrics };
},
dispose() {
if (scene.environment === transitEnvRT?.texture) {
scene.environment = null;
}
disposables.forEach((d) => {
try {
d.dispose?.();
} catch {}
});
},
};
}

return { MONORAIL_SPEC, MONORAIL_SKY_FRAGMENT_SHADER, MONORAIL_CABIN_WINDOW_FRAGMENT_SHADER, HEADLAMP_CONE_FRAGMENT_SHADER, STATION_BOARD_SPECTRUM_FRAGMENT_SHADER, WET_PLATFORM_FRAGMENT_SHADER, evalViaductCurve, evalTrackPoint, computeMonorailTrainKinematics, computeMonorailAudioDrive, updateMonorailSpectrumBands, computeMonorailCameraPose, buildMetroMonorailScene };
})();
if(!__mods["cinema-orbital-observatory.js"])__mods["cinema-orbital-observatory.js"]=(function(){
const THREE = __mods["../../node_modules/three/build/three.module.js"];
const { SCALE_TIERS } = __mods["audio-ballistics.js"];
const ORBITAL_CUPOLA_SPEC = Object.freeze({
cupolaRadius: 5.6,
vFovDeg: 42,
sillTopLipY: -1.66,
headerBottomLipY: 1.72,
avionicsTopY: -1.735,
avionicsBottomY: -1.935,
avionicsHeightRatio: 0.052,
unobstructedCenterRatio43: 0.80,
unobstructedCenterRatio329: 0.79,
mullionAzimuthsDeg: Object.freeze([-74, -50, -25.2, 25.2, 50, 74]),
maxCamOffsetX: 0.42,
maxCamOffsetY: 0.24,
maxCamLookYawRad: 0.14,
maxCamLookPitchRad: 0.095,
sillHarmonicBandCount: 32,
});
function clampVal(v, lo, hi) {
if (!Number.isFinite(v)) return lo;
return v < lo ? lo : (v > hi ? hi : v);
}
function computeOrbitalAudioDrive(ballistics = {}, stageRig = 0) {
const rig = Number(stageRig) || 0;
const rigMul = rig === 1 ? 1.16 : rig === 2 ? 1.24 : rig === 3 ? 0.68 : 1.0;
const subBass = clampVal(ballistics.subBass ?? ballistics.bass ?? 0, 0, 1.5);
const bass = clampVal(ballistics.bass ?? subBass, 0, 1.5);
const mid = clampVal(ballistics.mid ?? 0, 0, 1.5);
const high = clampVal(ballistics.high ?? 0, 0, 1.5);
const energy = clampVal(ballistics.energy ?? (bass * 0.55 + mid * 0.30 + high * 0.15), 0, 1.5);
const incand = clampVal(ballistics.incandescence ?? (0.18 + subBass * 0.52 + energy * 0.30), 0, 1.5);
const flux = clampVal(ballistics.spectralFlux ?? 0, 0, 1.5);
const lightningFlash = clampVal(ballistics.lightningFlash ?? 0, 0, 1.5);
const idleBlend = clampVal(ballistics.idleBlend ?? (energy < 0.025 ? 1.0 : 0.0), 0, 1.0);
const activeWeight = clampVal(1.0 - idleBlend * 0.94, 0.06, 1.0);
const subSwell = clampVal((subBass * 0.58 + bass * 0.24 + energy * 0.18) * activeWeight, 0, 1.4);
const limbBoost = clampVal((subSwell * 0.72 + Math.max(0, incand - 0.18) * 0.38) * rigMul, 0, 1.35);
const airglowBoost = clampVal((subSwell * 0.78 + mid * 0.24 * activeWeight) * rigMul, 0, 1.40);
const cityRadianceBoost = clampVal((subSwell * 0.56 + mid * 0.34 * activeWeight + energy * 0.20 * activeWeight) * rigMul, 0, 1.25);
const auroraBoost = clampVal((subSwell * 0.85 + high * 0.32 * activeWeight + Math.max(0, incand - 0.18) * 0.36) * rigMul, 0, 1.45);
const stormFlash = clampVal((Math.max(0, flux - 0.10) * 1.15 + lightningFlash * 0.95) * activeWeight, 0, 1.25);
const sillActivity = clampVal((energy * 0.72 + subSwell * 0.35 + flux * 0.28) * activeWeight, 0, 1.35);
const sillPulse = clampVal((flux * 0.92 + Math.max(0, subBass - 0.35) * 0.45) * activeWeight, 0, 1.25);
return {
limbBoost,
airglowBoost,
cityRadianceBoost,
auroraBoost,
stormFlash,
sillActivity,
sillPulse,
activeWeight,
rigMul,
idleBlend,
};
}
function computeOrbitalCameraPose(yaw = 0, pitch = 0, slowTime = 0, aspect = 16 / 9) {
const safeYaw = clampVal(Number(yaw) || 0, -1.1, 1.1);
const safePitch = clampVal(Number(pitch) || 0, -0.55, 0.55);
const t = Number.isFinite(slowTime) ? slowTime : 0;
const safeAspect = clampVal(Number(aspect) || 16 / 9, 0.75, 4.2);
const idleSwayX = Math.sin(t * 0.11) * 0.045;
const idleSwayY = Math.cos(t * 0.085) * 0.028;
const camX = clampVal(safeYaw * 0.36 + idleSwayX, -ORBITAL_CUPOLA_SPEC.maxCamOffsetX, ORBITAL_CUPOLA_SPEC.maxCamOffsetX);
const camY = clampVal(safePitch * 0.34 + idleSwayY, -ORBITAL_CUPOLA_SPEC.maxCamOffsetY, ORBITAL_CUPOLA_SPEC.maxCamOffsetY);
const ultrawideT = clampVal((safeAspect - 1.55) / 1.9, 0, 1);
const camZ = 0.08 - ultrawideT * 0.14;
const lookYaw = clampVal(safeYaw * 0.12 + Math.sin(t * 0.07) * 0.012, -ORBITAL_CUPOLA_SPEC.maxCamLookYawRad, ORBITAL_CUPOLA_SPEC.maxCamLookYawRad);
const lookPitch = clampVal(-0.02 + safePitch * 0.14 + Math.cos(t * 0.065) * 0.008, -ORBITAL_CUPOLA_SPEC.maxCamLookPitchRad - 0.02, ORBITAL_CUPOLA_SPEC.maxCamLookPitchRad);
const lookDist = 20.0;
const targetX = camX + Math.sin(lookYaw) * Math.cos(lookPitch) * lookDist;
const targetY = camY + Math.sin(lookPitch) * lookDist;
const targetZ = camZ - Math.cos(lookYaw) * Math.cos(lookPitch) * lookDist;
const earthLonOffset = safeYaw * 0.88 + t * 0.028;
const earthLatTilt = clampVal(safePitch * 0.36, -0.22, 0.22);
const radialFromCenter = Math.hypot(camX, camY, camZ);
const cupolaClearance = ORBITAL_CUPOLA_SPEC.cupolaRadius - radialFromCenter;
return {
camX,
camY,
camZ,
targetX,
targetY,
targetZ,
lookYaw,
lookPitch,
earthLonOffset,
earthLatTilt,
cupolaClearance,
};
}
function updateOrbitalSillHarmonics({
smoothBuf,
audioData = null,
ballistics = {},
dt = 1 / 60,
simTime = 0,
}) {
const n = smoothBuf.length;
const safeDt = clampVal(dt, 0.001, 0.05);
const atk = 1.0 - Math.exp(-safeDt * 12.0);
const rel = 1.0 - Math.exp(-safeDt * 4.5);
const spec = audioData?.specSmooth;
const freq = audioData?.freqMain;
const len = spec && spec.length >= 16 ? spec.length : (freq && freq.length >= 16 ? freq.length : 0);
const energy = clampVal(ballistics.energy ?? 0, 0, 1.5);
const bass = clampVal(ballistics.bass ?? 0, 0, 1.5);
const mid = clampVal(ballistics.mid ?? 0, 0, 1.5);
const high = clampVal(ballistics.high ?? 0, 0, 1.5);
const idleBlend = clampVal(ballistics.idleBlend ?? (energy < 0.025 ? 1.0 : 0.0), 0, 1.0);
let meanLevel = 0;
let peakLevel = 0;
for (let i = 0; i < n; i++) {
const u = i / Math.max(1, n - 1);
const symU = Math.abs(u - 0.5) * 2.0;
let rawBin = 0;
if (len > 8) {
const idx = Math.floor(Math.pow(symU, 1.45) * (len * 0.65));
const i0 = Math.max(0, Math.min(len - 1, idx - 1));
const i1 = Math.max(0, Math.min(len - 1, idx));
const i2 = Math.max(0, Math.min(len - 1, idx + 1));
const rd = (k) => (spec ? (spec[k] || 0) : ((freq[k] || 0) / 255));
rawBin = rd(i0) * 0.25 + rd(i1) * 0.5 + rd(i2) * 0.25;
}
const macro =
bass * Math.exp(-symU * 2.8) * 0.72 +
mid * Math.exp(-Math.pow((symU - 0.45) / 0.34, 2.0)) * 0.66 +
high * Math.exp(-Math.pow((symU - 0.85) / 0.30, 2.0)) * 0.54;
const harmonicRipple = 0.55 + 0.45 * Math.sin(simTime * (2.6 + symU * 1.9) - i * 0.42);
const activeVal = clampVal((rawBin * 0.58 + macro * 0.52) * (0.65 + 0.35 * harmonicRipple), 0, 0.96);
const idleVal = 0.09 + 0.035 * Math.sin(simTime * 0.9 + u * Math.PI * 4.0) * Math.sin(u * Math.PI);
const target = clampVal(idleVal * (0.20 + 0.80 * idleBlend) + activeVal * (1.0 - idleBlend * 0.90), 0.04, 0.96);
const prev = Number.isFinite(smoothBuf[i]) ? smoothBuf[i] : idleVal;
const next = prev + (target - prev) * (target > prev ? atk : rel);
smoothBuf[i] = next;
meanLevel += next;
if (next > peakLevel) peakLevel = next;
}
return {
meanLevel: n > 0 ? meanLevel / n : 0,
peakLevel,
};
}
function createOrbitalNoiseLUT(size = 256) {
const data = new Uint8Array(size * size * 4);
let seed = 0x51a7c3d9;
const nextByte = () => {
seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
return seed >>> 24;
};
for (let i = 0; i < size * size; i++) {
const o = i * 4;
data[o] = nextByte();
data[o + 1] = nextByte();
data[o + 2] = nextByte();
data[o + 3] = nextByte();
}
for (let y = 0; y < size; y++) {
for (let x = 0; x < size; x++) {
const x2 = (x + 37) & (size - 1);
const y2 = (y + 17) & (size - 1);
data[(y * size + x) * 4 + 1] = data[(y2 * size + x2) * 4];
const x3 = (x + 89) & (size - 1);
const y3 = (y + 53) & (size - 1);
data[(y * size + x) * 4 + 3] = data[(y3 * size + x3) * 4 + 2];
}
}
const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
tex.wrapS = THREE.RepeatWrapping;
tex.wrapT = THREE.RepeatWrapping;
tex.magFilter = THREE.LinearFilter;
tex.minFilter = THREE.LinearFilter;
tex.generateMipmaps = false;
tex.needsUpdate = true;
return tex;
}
function createBrushedTitaniumMaps(size = 256, maxAniso = 4) {
const bumpData = new Uint8Array(size * size * 4);
const roughData = new Uint8Array(size * size * 4);
let seed = 0x9e3779b9;
const rand = () => {
seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
return (seed >>> 8) / 16777216;
};
const rowGrain = new Float32Array(size);
for (let y = 0; y < size; y++) rowGrain[y] = rand();
for (let y = 0; y < size; y++) {
const streakBase = rowGrain[y] * 0.65 + rowGrain[(y + 1) & (size - 1)] * 0.35;
for (let x = 0; x < size; x++) {
const micro = rand();
const wave = 0.5 + 0.5 * Math.sin((x / size) * Math.PI * 6.0 + streakBase * 4.0);
const bVal = clampVal(0.45 + (streakBase - 0.5) * 0.42 + (micro - 0.5) * 0.16 + (wave - 0.5) * 0.08, 0, 1);
const rVal = clampVal(0.32 + (1.0 - streakBase) * 0.16 + (micro - 0.5) * 0.06, 0.18, 0.58);
const o = (y * size + x) * 4;
const bb = Math.round(bVal * 255);
const rb = Math.round(rVal * 255);
bumpData[o] = bb;
bumpData[o + 1] = bb;
bumpData[o + 2] = bb;
bumpData[o + 3] = 255;
roughData[o] = rb;
roughData[o + 1] = rb;
roughData[o + 2] = rb;
roughData[o + 3] = 255;
}
}
const makeTex = (buf, repX, repY) => {
const t = new THREE.DataTexture(buf, size, size, THREE.RGBAFormat);
t.wrapS = THREE.RepeatWrapping;
t.wrapT = THREE.RepeatWrapping;
t.repeat.set(repX, repY);
t.generateMipmaps = true;
t.minFilter = THREE.LinearMipmapLinearFilter;
t.magFilter = THREE.LinearFilter;
t.anisotropy = maxAniso;
t.needsUpdate = true;
return t;
};
return {
bumpMap: makeTex(bumpData, 2, 4),
roughnessMap: makeTex(roughData, 2, 4),
};
}
function createForgedCarbonMaps(size = 128, maxAniso = 4) {
const bumpData = new Uint8Array(size * size * 4);
const roughData = new Uint8Array(size * size * 4);
for (let y = 0; y < size; y++) {
for (let x = 0; x < size; x++) {
const cellX = (x >> 2) & 3;
const cellY = (y >> 2) & 3;
const twill = ((cellX + cellY) & 3) < 2 ? 1.0 : 0.0;
const subU = ((x & 3) + 0.5) / 4.0;
const subV = ((y & 3) + 0.5) / 4.0;
const crown = twill > 0.5
? Math.sin(subU * Math.PI)
: Math.sin(subV * Math.PI);
const h = clampVal(0.28 + crown * 0.55 + (twill * 0.12), 0, 1);
const r = clampVal(0.62 + (1.0 - crown) * 0.24, 0.54, 0.88);
const o = (y * size + x) * 4;
const hb = Math.round(h * 255);
const rb = Math.round(r * 255);
bumpData[o] = hb;
bumpData[o + 1] = hb;
bumpData[o + 2] = hb;
bumpData[o + 3] = 255;
roughData[o] = rb;
roughData[o + 1] = rb;
roughData[o + 2] = rb;
roughData[o + 3] = 255;
}
}
const makeTex = (buf) => {
const t = new THREE.DataTexture(buf, size, size, THREE.RGBAFormat);
t.wrapS = THREE.RepeatWrapping;
t.wrapT = THREE.RepeatWrapping;
t.repeat.set(6, 3);
t.generateMipmaps = true;
t.minFilter = THREE.LinearMipmapLinearFilter;
t.magFilter = THREE.LinearFilter;
t.anisotropy = maxAniso;
t.needsUpdate = true;
return t;
};
return {
bumpMap: makeTex(bumpData),
roughnessMap: makeTex(roughData),
};
}
function createOrbitalEarthshineEnvironment(renderer) {
const pmrem = new THREE.PMREMGenerator(renderer);
pmrem.compileEquirectangularShader();
const envScene = new THREE.Scene();
envScene.background = new THREE.Color(0x010205);
const panelGeo = new THREE.PlaneGeometry(1, 1);
const addPanel = (hex, intensity, pos, scale) => {
const mat = new THREE.MeshBasicMaterial({
color: new THREE.Color(hex).multiplyScalar(intensity),
side: THREE.DoubleSide,
});
const m = new THREE.Mesh(panelGeo, mat);
m.position.set(pos[0], pos[1], pos[2]);
m.scale.set(scale[0], scale[1], 1);
m.lookAt(0, 0, 0);
envScene.add(m);
};
addPanel(0x4b8fd6, 0.56, [0, -10, -13], [22, 14]);
addPanel(0xead0aa, 0.44, [-14, -4, -9], [12, 10]);
addPanel(0x886246, 0.24, [13, -5, -10], [10, 8]);
addPanel(0x283a58, 0.36, [0, 5, 12], [14, 10]);
const rt = pmrem.fromScene(envScene, 0.04);
envScene.traverse((o) => {
if (o.isMesh) o.material.dispose();
});
panelGeo.dispose();
pmrem.dispose();
return rt;
}
const ORBITAL_EARTH_VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.9999, 1.0);
  }
`;
const ORBITAL_EARTH_FRAGMENT_SHADER = `
  precision highp float;

  varying vec2 vUv;

  uniform sampler2D uNoiseTex;
  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uSlowTime;
  uniform vec3 uCamPos;
  uniform vec3 uCamForward;
  uniform vec3 uCamRight;
  uniform vec3 uCamUp;
  uniform float uTanHalfFov;
  uniform vec3 uSunDir;
  uniform float uEarthLonOffset;
  uniform float uEarthLatTilt;
  uniform float uLimbBoost;
  uniform float uAirglowBoost;
  uniform float uCityBoost;
  uniform float uAuroraBoost;
  uniform float uStormFlash;
  uniform float uStormSeed;
  uniform float uStageRig;
  uniform vec3 uTintColor;
  uniform float uTintStrength;

  const float PI = 3.14159265359;
  const vec3 EARTH_CENTER = vec3(0.0, -34.2, -31.0);
  const float R_EARTH = 37.2;
  const float R_CLOUD = 37.41;   // Physically elevated cloud deck for parallax & cast shadow offset
  const float R_ATMO  = 39.05;   // Upper atmosphere outer integration shell

  float safePow(float x, float y) {
    return pow(max(x, 1e-5), y);
  }

  vec3 safeNorm(vec3 v) {
    float l2 = dot(v, v);
    return l2 > 1e-10 ? v * inversesqrt(l2) : vec3(0.0, 1.0, 0.0);
  }

  mat2 rot2(float a) {
    float c = cos(a);
    float s = sin(a);
    return mat2(c, -s, s, c);
  }

  // Fast 1-tap hardware-filtered 3D smooth noise using 256x256 seamless RGBA LUT
  // Channel R (.x) = slice z, Channel G (.y) = slice z+1 shifted by (+37, +17) -> 100% seamless C2 continuity!
  float lutNoise3(vec3 x) {
    vec3 p = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (p.xy + vec2(37.0, 17.0) * p.z) + f.xy;
    vec2 rg = texture2D(uNoiseTex, (uv + 0.5) / 256.0).xy;
    return mix(rg.x, rg.y, f.z);
  }

  float hash31(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec3 hash33(vec3 p3) {
    p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yxx) * p3.zyx);
  }

  float fbm5(vec3 p) {
    float v = 0.0;
    float a = 0.52;
    for (int i = 0; i < 5; i++) {
      v += a * lutNoise3(p);
      p = p * 2.04 + vec3(11.7, -7.3, 19.1);
      a *= 0.5;
    }
    return v;
  }

  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.55;
    for (int i = 0; i < 3; i++) {
      v += a * lutNoise3(p);
      p = p * 2.08 + vec3(-5.1, 13.7, 9.3);
      a *= 0.5;
    }
    return v;
  }

  float ridged4(vec3 p) {
    float v = 0.0;
    float a = 0.52;
    float w = 1.0;
    for (int i = 0; i < 4; i++) {
      float n = 1.0 - abs(lutNoise3(p) * 2.0 - 1.0);
      n = n * n * w;
      w = clamp(n * 1.85, 0.15, 1.0);
      v += n * a;
      p = p * 2.12 + vec3(7.3, 15.1, -11.9);
      a *= 0.5;
    }
    return v;
  }

  // Exact analytic ray-sphere intersection: returns vec2(tNear, tFar), tFar < 0 if miss
  vec2 intersectSphere(vec3 ro, vec3 rd, vec3 center, float radius) {
    vec3 oc = ro - center;
    float b = dot(oc, rd);
    float c = dot(oc, oc) - radius * radius;
    float h = b * b - c;
    if (h < 0.0) return vec2(-1.0);
    float sh = sqrt(h);
    return vec2(-b - sh, -b + sh);
  }

  // Rotate unit sphere normal into Earth planet-fixed coordinates with authentic ISS ~51.6deg orbital inclination
  // so the visible hemisphere frames mid-latitude continents/oceans (~24N-58N) & far-limb Arctic aurora!
  vec3 toPlanetSpace(vec3 nWorld) {
    vec3 p = nWorld;
    p.yz = rot2(uEarthLatTilt - 0.56) * p.yz;
    p.xz = rot2(uEarthLonOffset) * p.xz;
    return p;
  }

  // Multi-octave tectonic continental elevation + razor-sharp 4K coastal erosion + mountain cordilleras
  vec2 sampleEarthGeo(vec3 p) {
    vec3 q = p * 3.35;
    vec3 warp = vec3(
      lutNoise3(q * 0.95 + vec3(1.4, -2.1, 0.7)),
      lutNoise3(q * 0.95 + vec3(-3.2, 1.9, 2.6)),
      lutNoise3(q * 0.95 + vec3(2.8, 0.5, -1.7))
    ) - 0.5;

    float baseCont = fbm5(q + warp * 1.15);
    // Crisp 4K multi-scale fractal coastlines, river deltas, islands & fjords (up to 240x frequency!)
    float coastDetail = (lutNoise3(p * 24.0 + warp * 2.2) - 0.5) * 0.085
                      + (lutNoise3(p * 64.0 + warp * 1.4) - 0.5) * 0.044
                      + (lutNoise3(p * 145.0) - 0.5) * 0.022
                      + (lutNoise3(p * 290.0) - 0.5) * 0.011;

    // Tectonic composition across mid-latitude ISS pass:
    // - Open pelagic ocean basin on sunlit left-center (p.x ~ -0.26, p.y ~ 0.52) for dazzling GGX solar glint
    // - Dramatic sunlit peninsula & mountain cordillera on far-left & lower-left for land/ocean contrast
    // - Expansive richly indented coastal landmass across right night hemisphere (p.x > 0.02) for VIIRS city networks
    float rightContinent = smoothstep(-0.04, 0.30, p.x) * 0.185;
    float leftOceanBasin = exp(-dot(p.xy - vec2(-0.24, 0.54), p.xy - vec2(-0.24, 0.54)) * 13.5) * 0.235;
    float leftCordillera = exp(-dot(p.xy - vec2(-0.46, 0.34), p.xy - vec2(-0.46, 0.34)) * 15.0) * 0.215;
    float centerPeninsula = exp(-dot(p.xy - vec2(-0.04, 0.36), p.xy - vec2(-0.04, 0.36)) * 18.0) * 0.165;

    float elev = baseCont + coastDetail + rightContinent + leftCordillera + centerPeninsula - leftOceanBasin;
    float mountains = ridged4(p * 9.5 + warp * 1.5) * 0.78 + ridged4(p * 34.0) * 0.22;
    return vec2(elev, mountains);
  }

  // Elevated Synoptic Cloud Deck: swirling cyclones, crisp 4K trade-wind cumulus puffs & wispy cirrus
  float sampleCloudDeck(vec3 p, float t) {
    vec3 cp = p;
    cp.xz = rot2(t * 0.0085) * cp.xz;

    // Two coherent synoptic cyclonic vortex centers on the visible hemisphere
    vec3 v1 = safeNorm(vec3(-0.34, 0.44, 0.83));
    vec3 v2 = safeNorm(vec3(0.28, 0.62, 0.73));

    float d1 = length(cp - v1);
    float swirl1 = exp(-d1 * d1 * 24.0) * 2.40;
    vec3 rel1 = cp - v1;
    rel1.xy = rot2(swirl1) * rel1.xy;
    vec3 sp1 = v1 + rel1;

    float d2 = length(cp - v2);
    float swirl2 = exp(-d2 * d2 * 20.0) * -2.05;
    vec3 rel2 = sp1 - v2;
    rel2.xy = rot2(swirl2) * rel2.xy;
    vec3 sp = v2 + rel2;

    // Domain-warped trade-wind stretches
    vec3 stretched = vec3(sp.x * 3.6, sp.y * 6.2, sp.z * 3.6);
    vec3 flow = vec3(
      lutNoise3(stretched * 1.15 + vec3(4.1, 1.3, -2.7)),
      lutNoise3(stretched * 1.15 + vec3(-1.9, 6.2, 3.4)),
      lutNoise3(stretched * 1.15 + vec3(2.3, -4.8, 1.1))
    ) - 0.5;

    float synoptic = fbm5(stretched + flow * 1.45);
    // Crisp 4K cumulus billow micro-detail so clouds look razor-sharp at 1:1 512x512 zoom!
    float cumulus = lutNoise3(sp * 32.0 + flow * 2.5) * 0.45
                  + lutNoise3(sp * 88.0 + flow * 1.6) * 0.30
                  + lutNoise3(sp * 195.0) * 0.16
                  + lutNoise3(sp * 380.0) * 0.09;
    float cirrus = fbm3(vec3(sp.x * 10.5, sp.y * 22.0, sp.z * 10.5) + flow * 2.8);

    float cycloneArm = (exp(-d1 * d1 * 22.0) + exp(-d2 * d2 * 18.0) * 0.75) * 0.13;

    // Keep cloud coverage balanced (~35%) so oceans, sunlit glint, coastlines & night cities stay crystal clear
    float deck = smoothstep(0.55, 0.74, synoptic + (cumulus - 0.48) * 0.32 + cycloneArm);
    float wisps = smoothstep(0.64, 0.86, cirrus) * 0.28;
    return clamp(deck + wisps * (1.0 - deck * 0.72), 0.0, 1.0);
  }

  vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  // VIIRS-style NASA Black Marble Clustered Metropolitan City Lights & Organic Coastal/Highway Filaments
  // (Mathematically C-infinity seamless 3x3 accumulation -> ZERO Voronoi polygon lines or cell-boundary seams!)
  vec3 sampleCityLights(vec3 p, float elev, float landMask, float polarIce) {
    if (landMask < 0.08 || polarIce > 0.85) return vec3(0.0);

    // Urbanization concentrates strongly in coastal bays, river plains, and mid-latitude lowlands
    float coastCorridor = smoothstep(0.495, 0.522, elev) * (1.0 - smoothstep(0.555, 0.70, elev));
    float lowland = 1.0 - smoothstep(0.59, 0.76, elev);
    float latBelt = 1.0 - smoothstep(0.72, 0.90, abs(p.y));
    float habitable = landMask * (1.0 - polarIce) * latBelt * (0.34 * lowland + 1.15 * coastCorridor);
    if (habitable < 0.02) return vec3(0.0);

    // Conformal spherical lon/lat coordinates (seam-free across visible hemisphere p.z > 0)
    float latRad = asin(clamp(p.y, -0.999, 0.999));
    float lonRad = atan(p.x, p.z);
    vec2 geoUv = vec2(lonRad * max(0.35, cos(latRad)), latRad);

    // Regional population density envelope (separates vibrant coastal corridors from ink-dark rural wilderness)
    float megaRegion = smoothstep(0.35, 0.68, fbm3(p * 5.8 + vec3(2.1, -1.7, 3.3)));

    // Domain warp for organic urban footprints & winding inter-city corridors
    vec3 wCity = vec3(
      lutNoise3(p * 12.5 + vec3(2.4, -1.3, 4.1)),
      lutNoise3(p * 12.5 + vec3(-3.1, 2.7, -1.8)),
      lutNoise3(p * 12.5 + vec3(1.5, -4.2, 2.2))
    ) - 0.5;
    vec2 uvWarp = geoUv + wCity.xy * 0.012;

    // Layer 1: Primary Metropolitan Hubs (seamless 3x3 Gaussian sum -> crisp golden cores + organic sprawl)
    vec2 sp1 = uvWarp * 40.0;
    vec2 gi1 = floor(sp1);
    vec2 gf1 = fract(sp1);
    float metroCores = 0.0;
    float metroSprawl = 0.0;
    for (int dy = -1; dy <= 1; dy++) {
      for (int dx = -1; dx <= 1; dx++) {
        vec2 off = vec2(float(dx), float(dy));
        vec2 cell = gi1 + off;
        vec2 rnd = hash22(cell);
        float w = smoothstep(0.48, 0.95, rnd.x);
        if (w > 0.01) {
          vec2 jitter = hash22(cell + vec2(19.3, 7.1));
          vec2 d = off + (0.15 + 0.70 * jitter) - gf1;
          float d2 = dot(d, d);
          float w2 = w * w;
          metroCores += exp(-d2 * 165.0) * w2;
          metroSprawl += exp(-d2 * 28.0) * w2 * 0.52;
        }
      }
    }

    // Layer 2: Fine Satellite Towns & Suburban Constellations (3x3 seamless pinpoint clusters)
    vec2 sp2 = geoUv * 108.0;
    vec2 gi2 = floor(sp2);
    vec2 gf2 = fract(sp2);
    float townPinpoints = 0.0;
    for (int dy = -1; dy <= 1; dy++) {
      for (int dx = -1; dx <= 1; dx++) {
        vec2 off = vec2(float(dx), float(dy));
        vec2 cell = gi2 + off;
        vec2 rnd = hash22(cell + vec2(53.7, 29.1));
        float w = smoothstep(0.56, 0.96, rnd.x);
        if (w > 0.01) {
          vec2 jitter = hash22(cell + vec2(11.4, 41.9));
          vec2 d = off + (0.16 + 0.68 * jitter) - gf2;
          float d2 = dot(d, d);
          townPinpoints += exp(-d2 * 185.0) * w;
        }
      }
    }

    // Layer 3: Organic Winding River-Valley / Highway Filaments & Coastal Port Chains (ZERO straight polygons!)
    float roadRidgeA = 1.0 - abs(lutNoise3(p * 24.0 + wCity * 2.2) * 2.0 - 1.0);
    float roadRidgeB = 1.0 - abs(lutNoise3(p * 39.0 - wCity * 1.9 + vec3(5.2, -3.1, 2.8)) * 2.0 - 1.0);
    float highwayWeb = (safePow(roadRidgeA, 11.0) * 0.62 + safePow(roadRidgeB, 13.0) * 0.42)
                     * smoothstep(0.32, 0.68, megaRegion);

    float coastChain = coastCorridor
                     * smoothstep(0.46, 0.76, lutNoise3(p * 48.0 + wCity * 1.6))
                     * (0.35 + 0.65 * megaRegion) * 0.58;

    // Razor-sharp street-block micro-filigree (prevents blurry blobs at 1:1 512x512 crop!)
    float streetSparkle = 0.36
                        + safePow(lutNoise3(p * 195.0), 1.8) * 0.82
                        + safePow(lutNoise3(p * 390.0), 2.4) * 1.35;

    float sprawlLayer = (metroSprawl + highwayWeb + coastChain) * streetSparkle;
    float coreLayer = metroCores * 1.65 + townPinpoints * (0.45 + 0.75 * megaRegion) * 0.95;

    // Keep linear HDR intensity crisp & jewel-like (avoids blooming into giant fuzzy white orbs!)
    float cityIntensity = habitable * (0.24 + 0.92 * megaRegion) * (coreLayer + sprawlLayer);
    cityIntensity = min(cityIntensity, 1.45);

    // Authentic sodium-vapor golden-amber suburbs & corridors -> crisp warm-ivory metropolitan cores
    vec3 suburbanCol = vec3(1.00, 0.54, 0.13);
    vec3 coreCol = vec3(1.00, 0.89, 0.62);
    float coreMix = clamp(metroCores * 1.35 + townPinpoints * 0.40, 0.0, 1.0);
    vec3 col = mix(suburbanCol, coreCol, coreMix);
    return col * cityIntensity;
  }

  // Analytic Sub-Pixel Pinpoint Starfield (Planck B-V colors, zero blurry giant blobs!)
  vec3 evalPinpointStars(vec3 rd, float pixelRad) {
    vec3 dir = rd;
    dir.xz = rot2(uEarthLonOffset * 0.18) * dir.xz;
    dir.yz = rot2(uEarthLatTilt * 0.15) * dir.yz;

    vec3 stars = vec3(0.0);

    // 3 angular density layers: faint deep-field stars, medium stars, rare luminous navigation stars
    for (int layer = 0; layer < 3; layer++) {
      float scale = layer == 0 ? 190.0 : (layer == 1 ? 115.0 : 62.0);
      float prob  = layer == 0 ? 0.86  : (layer == 1 ? 0.92  : 0.965);
      float lumMul = layer == 0 ? 0.42 : (layer == 1 ? 0.85  : 1.55);

      vec3 p = dir * scale;
      vec3 cell = floor(p);
      vec3 f = fract(p) - 0.5;
      vec3 rnd = hash33(cell + float(layer) * 41.7);

      if (rnd.x > prob) {
        vec3 starOffset = (rnd - 0.5) * 0.68;
        float distCell = length(f - starOffset);
        // Convert cell-space distance to angular radians -> exact sub-pixel crispness!
        float angDist = distCell / scale;
        float starRad = max(pixelRad * (layer == 2 ? 1.15 : 0.82), 0.00022);
        float airy = exp(-(angDist * angDist) / (starRad * starRad * 0.62));

        // Planck blackbody B-V color temperature (O/B ice-blue -> G cream -> K warm-gold)
        vec3 sCol = mix(vec3(0.68, 0.82, 1.08), vec3(1.06, 0.86, 0.64), rnd.y);
        float mag = safePow(fract(rnd.z * 17.3), 2.1);
        float twinkle = 0.90 + 0.10 * sin(uTime * (0.9 + rnd.z * 1.4) + rnd.y * 25.0);
        stars += sCol * airy * (0.28 + mag * lumMul) * twinkle;
      }
    }

    // Ultra-faint galactic dust whisper far from Earth limb (keeps deep space rich black)
    float galPlane = exp(-pow(dot(dir, safeNorm(vec3(0.28, 0.86, -0.42))) * 4.5, 2.0));
    float dust = fbm3(dir * 5.2) * galPlane * 0.012;
    stars += vec3(0.45, 0.58, 0.85) * dust;

    return stars;
  }

  // Henyey-Greenstein phase function for forward Mie atmospheric limb scatter
  float hgPhase(float cosTheta, float g) {
    float g2 = g * g;
    float denom = max(0.001, 1.0 + g2 - 2.0 * g * cosTheta);
    return (1.0 - g2) / (4.0 * PI * denom * sqrt(denom));
  }

  // GGX Microfacet Specular BRDF for realistic sunlit ocean solar glint
  float ggxSpec(vec3 N, vec3 V, vec3 L, float roughness) {
    vec3 H = safeNorm(L + V);
    float ndh = max(dot(N, H), 0.0);
    float ndv = max(dot(N, V), 0.001);
    float ndl = max(dot(N, L), 0.0);
    float a = roughness * roughness;
    float a2 = a * a;
    float dDenom = ndh * ndh * (a2 - 1.0) + 1.0;
    float D = a2 / max(0.0001, PI * dDenom * dDenom);
    float k = (roughness + 1.0);
    k = (k * k) * 0.125;
    float gv = ndv / (ndv * (1.0 - k) + k);
    float gl = ndl / (ndl * (1.0 - k) + k);
    float F = 0.02 + 0.98 * safePow(1.0 - max(dot(H, V), 0.0), 5.0);
    return (D * gv * gl * F) / max(0.001, 4.0 * ndv * max(ndl, 0.001));
  }

  void main() {
    // 1. Construct exact perspective camera ray synchronized 1:1 with Three.js PerspectiveCamera
    vec2 ndc = vUv * 2.0 - 1.0;
    float aspect = uResolution.x / max(1.0, uResolution.y);
    vec3 rd = safeNorm(
      uCamForward +
      uCamRight * (ndc.x * aspect * uTanHalfFov) +
      uCamUp * (ndc.y * uTanHalfFov)
    );
    vec3 ro = uCamPos;
    vec3 L = safeNorm(uSunDir);
    float pixelRad = (2.0 * uTanHalfFov) / max(1.0, uResolution.y);

    // 2. Analytic ray-sphere intersections against Earth, Elevated Cloud Deck & Atmosphere Shell
    vec2 hitAtmo  = intersectSphere(ro, rd, EARTH_CENTER, R_ATMO);
    vec2 hitCloud = intersectSphere(ro, rd, EARTH_CENTER, R_CLOUD);
    vec2 hitEarth = intersectSphere(ro, rd, EARTH_CENTER, R_EARTH);

    bool hitsPlanet = hitEarth.x > 0.0;
    vec3 color = vec3(0.0);

    // 3. Deep Space Pinpoint Starfield (rendered strictly behind Earth's solid disk)
    if (!hitsPlanet) {
      color = evalPinpointStars(rd, pixelRad);
    }

    // 4. Hero Planet Earth Surface + Elevated Parallax Cloud Deck + Real Cast Cloud Shadows
    if (hitsPlanet) {
      vec3 surfWorld = ro + rd * hitEarth.x;
      vec3 N = safeNorm(surfWorld - EARTH_CENTER);
      vec3 V = -rd;
      vec3 pPlanet = toPlanetSpace(N);

      vec2 geo = sampleEarthGeo(pPlanet);
      float elev = geo.x;
      float mtn = geo.y;
      float lat = abs(pPlanet.y);

      float landMask = smoothstep(0.494, 0.506, elev);
      float shelfMask = smoothstep(0.435, 0.497, elev) * (1.0 - landMask);

      // Authentic pelagic sapphire oceans + turquoise continental shelves
      vec3 deepOcean = vec3(0.007, 0.028, 0.088);
      vec3 midOcean  = vec3(0.011, 0.056, 0.145);
      vec3 shelfCol  = vec3(0.022, 0.175, 0.275);
      float bathymetry = smoothstep(0.32, 0.48, elev);
      vec3 oceanAlbedo = mix(mix(deepOcean, midOcean, bathymetry), shelfCol, shelfMask);

      // Realistic continental biomes: temperate/boreal forest, steppe, arid ochre desert, alpine granite, polar ice
      float moisture = fbm3(pPlanet * 3.8 + vec3(-4.2, 1.5, 2.8));
      float aridBelt = smoothstep(0.06, 0.44, 1.0 - abs(lat - 0.28) * 3.1) * smoothstep(0.36, 0.64, 1.0 - moisture);
      vec3 lushForest = vec3(0.042, 0.125, 0.055);
      vec3 boreal     = vec3(0.072, 0.115, 0.062);
      vec3 steppe     = vec3(0.185, 0.195, 0.105);
      vec3 desert     = vec3(0.455, 0.345, 0.205);
      vec3 alpineRock = vec3(0.285, 0.275, 0.265);
      vec3 snowCap    = vec3(0.84, 0.89, 0.95);

      vec3 landAlbedo = mix(lushForest, boreal, smoothstep(0.34, 0.62, lat));
      landAlbedo = mix(landAlbedo, steppe, smoothstep(0.51, 0.59, elev));
      landAlbedo = mix(landAlbedo, desert, aridBelt * 0.86);
      float highland = smoothstep(0.60, 0.78, elev + mtn * 0.24);
      landAlbedo = mix(landAlbedo, alpineRock, highland);
      landAlbedo = mix(landAlbedo, snowCap, smoothstep(0.74, 0.86, elev + mtn * 0.30));

      float polarIce = smoothstep(0.75, 0.87, lat + (elev - 0.5) * 0.14);
      landAlbedo = mix(landAlbedo, snowCap, polarIce);

      vec3 albedo = mix(oceanAlbedo, landAlbedo, landMask);

      // Topographic mountain normal relief on land vs subtle capillary micro-wave sheen on oceans
      float eps = 0.0026;
      vec3 tU = safeNorm(cross(abs(N.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), N));
      vec3 tV = cross(N, tU);
      vec3 pU = toPlanetSpace(safeNorm(N + tU * eps));
      vec3 pV = toPlanetSpace(safeNorm(N + tV * eps));
      float hC = elev + mtn * 0.34;
      float hU = sampleEarthGeo(pU).x + sampleEarthGeo(pU).y * 0.34;
      float hV = sampleEarthGeo(pV).x + sampleEarthGeo(pV).y * 0.34;
      vec3 landN = safeNorm(N - (tU * (hU - hC) + tV * (hV - hC)) * 46.0);

      // Fine capillary sea-wave perturbation on oceans for authentic sparkling GGX solar glint
      float waveU = (lutNoise3(pPlanet * 290.0 + vec3(uSlowTime * 0.05, 0.0, 0.0)) - 0.5) * 0.045;
      float waveV = (lutNoise3(pPlanet * 290.0 + vec3(13.7, uSlowTime * 0.04, 7.1)) - 0.5) * 0.045;
      vec3 oceanN = safeNorm(N + tU * waveU + tV * waveV);
      vec3 surfN = safeNorm(mix(oceanN, landN, landMask));

      // Exact geometric directional shadow ray from Earth surface up through elevated cloud deck (R_CLOUD)!
      // Smoothly faded across deep twilight (-0.16..-0.02) so ZERO hard terminator cutoff seam can ever appear!
      float ndlGeom = dot(N, L);
      float ndl = dot(surfN, L);
      float cloudShadow = 0.0;
      float shadowFade = smoothstep(-0.16, -0.015, ndlGeom);
      if (shadowFade > 0.001) {
        vec2 shHit = intersectSphere(surfWorld, L, EARTH_CENTER, R_CLOUD);
        if (shHit.y > 0.0) {
          vec3 shCloudN = safeNorm((surfWorld + L * shHit.y) - EARTH_CENTER);
          float shDens = sampleCloudDeck(toPlanetSpace(shCloudN), uSlowTime);
          cloudShadow = shDens * 0.88 * shadowFade;
        }
      }

      // Physically grounded solar illumination + crisp Rayleigh sunset terminator reddening
      float sunVis = smoothstep(-0.045, 0.13, ndlGeom);
      float grazing = 1.0 - smoothstep(0.0, 0.28, max(ndlGeom, 0.0));
      vec3 sunTransmittance = mix(vec3(1.0, 0.97, 0.92), vec3(1.16, 0.40, 0.12), grazing * grazing);
      float diff = max(ndl, 0.0) * sunVis * (1.0 - cloudShadow);

      // Cool atmospheric skylight fill strictly inside sunlit hemisphere (keeps night hemisphere ink-dark!)
      vec3 skyFill = vec3(0.08, 0.17, 0.34) * smoothstep(-0.01, 0.20, ndlGeom) * 0.22;

      // Dazzling GGX solar glint strictly on open specular ocean water (cleanly sliced by elevated cloud shadows!)
      float oceanMask = (1.0 - landMask) * (1.0 - polarIce * 0.85);
      float glintTight = ggxSpec(oceanN, V, L, 0.18);
      float glintBroad = ggxSpec(oceanN, V, L, 0.34) * 0.68;
      float glintMask = oceanMask * sunVis * (1.0 - cloudShadow * 0.96);
      vec3 oceanGlint = sunTransmittance * (glintTight * 1.45 + glintBroad * 1.25) * glintMask * (2.35 + uLimbBoost * 0.38);
      oceanGlint = min(oceanGlint, vec3(2.25));

      vec3 surfaceCol = albedo * (sunTransmittance * diff * 2.35 + skyFill) + oceanGlint;

      // Dramatic Rayleigh sunset terminator glow band grazing terrain
      float sunsetBand = exp(-pow((ndlGeom + 0.008) * 16.0, 2.0));
      surfaceCol += albedo * vec3(1.25, 0.38, 0.11) * sunsetBand * 0.30 * (1.0 - cloudShadow * 0.65);

      // Night-Side VIIRS Clustered Metropolitan City Light Networks & Coastal Corridors
      float nightMask = 1.0 - smoothstep(-0.10, 0.03, ndlGeom);
      vec3 cityLights = vec3(0.0);
      if (nightMask > 0.02) {
        cityLights = sampleCityLights(pPlanet, elev, landMask, polarIce) * nightMask * (1.45 + uCityBoost * 0.95);
      }

      // Ink-dark night hemisphere floor (subtle nocturnal airglow tint so coasts barely silhouette against dark sea)
      vec3 nightFloor = mix(vec3(0.0007, 0.0014, 0.0034), vec3(0.0016, 0.0023, 0.0038), landMask) * nightMask;
      surfaceCol += nightFloor + cityLights;

      // 4b. Composite Physically Offset Elevated Parallax Cloud Deck over Surface
      if (hitCloud.x > 0.0 && hitCloud.x < hitEarth.x) {
        vec3 cloudWorld = ro + rd * hitCloud.x;
        vec3 cN = safeNorm(cloudWorld - EARTH_CENTER);
        vec3 cp = toPlanetSpace(cN);
        float cDens = sampleCloudDeck(cp, uSlowTime);

        if (cDens > 0.012) {
          // Cloud internal directional self-shadowing (sculpted 3D cloud tops near terminator!)
          vec3 cpSun = toPlanetSpace(safeNorm(cN + L * 0.013));
          float cDensSun = sampleCloudDeck(cpSun, uSlowTime);
          float selfShade = clamp(1.0 - (cDensSun - cDens) * 1.65, 0.38, 1.18);

          float cNdl = dot(cN, L);
          float cSunVis = smoothstep(-0.065, 0.14, cNdl);
          float cGrazing = 1.0 - smoothstep(0.0, 0.32, max(cNdl, 0.0));
          vec3 cSunTint = mix(vec3(0.99, 0.98, 0.96), vec3(1.22, 0.44, 0.14), cGrazing * cGrazing);

          vec3 cloudLit = cSunTint * (0.24 + 0.96 * max(cNdl, 0.0)) * cSunVis * selfShade * 1.32;
          // Subtle twilight underside strictly near sunset zone (keeps night clouds properly dark!)
          vec3 cloudAmb = vec3(0.06, 0.12, 0.24) * smoothstep(-0.08, 0.16, cNdl) * 0.24;
          // Warm city-light diffusion glowing up through thin clouds over night-side metros
          vec3 cityDiffusion = cityLights * 0.30 * cDens;

          // Localized Night-Side Thunderstorm Lightning Glints inside dense storm cells on Spectral Flux onset!
          vec3 stormGlow = vec3(0.0);
          float cNight = 1.0 - smoothstep(-0.12, 0.02, cNdl);
          if (cNight > 0.05 && cDens > 0.38 && uStormFlash > 0.02) {
            vec3 flashCenter = safeNorm(vec3(
              0.24 + 0.18 * sin(uStormSeed * 3.7),
              0.80 + 0.06 * cos(uStormSeed * 5.3),
              0.50 + 0.10 * sin(uStormSeed * 2.1)
            ));
            float flashDist = length(cp - flashCenter);
            float cellFlash = exp(-flashDist * flashDist * 380.0) * smoothstep(0.36, 0.74, cDens);
            stormGlow = vec3(0.80, 0.92, 1.42) * cellFlash * uStormFlash * cNight * 2.6;
          }

          vec3 cloudCol = cloudLit + cloudAmb + cityDiffusion + stormGlow;
          float cloudAlpha = clamp(cDens * 0.90, 0.0, 0.94);
          surfaceCol = mix(surfaceCol, cloudCol, cloudAlpha);
        }
      }

      color = surfaceCol;
    }

    // 5. Physical Volumetric Atmosphere Integration (Rayleigh + Mie + 557.7nm Airglow + 630nm F-Region + Aurora)
    if (hitAtmo.y > 0.0) {
      float tStart = max(0.0, hitAtmo.x);
      float tEnd = hitsPlanet ? min(hitEarth.x, hitAtmo.y) : hitAtmo.y;

      if (tEnd > tStart) {
        const int ATMO_STEPS = 9;
        float stepLen = (tEnd - tStart) / float(ATMO_STEPS);
        float cosTheta = dot(rd, L);
        float phaseR = 0.0596831 * (1.0 + cosTheta * cosTheta);
        float phaseM = hgPhase(cosTheta, 0.76);

        // Scale heights calibrated to Earth's 1.85-unit atmospheric shell
        float H_R = 0.33;
        float H_M = 0.135;
        vec3 betaR = vec3(0.115, 0.275, 0.695);
        float betaM = 0.12;

        // Subtle Color Tray atmospheric harmonic tint (keeps deep space black & shadows grounded!)
        vec3 trayTint = mix(vec3(1.0), mix(vec3(1.0), uTintColor * 1.18, 0.62), uTintStrength);

        vec3 sumR = vec3(0.0);
        vec3 sumM = vec3(0.0);
        vec3 sumAirglow = vec3(0.0);
        vec3 sumAurora = vec3(0.0);
        float optDepthR = 0.0;
        float optDepthM = 0.0;

        for (int i = 0; i < ATMO_STEPS; i++) {
          float tMid = tStart + (float(i) + 0.5) * stepLen;
          vec3 samplePos = ro + rd * tMid;
          vec3 rel = samplePos - EARTH_CENTER;
          float r = length(rel);
          float h = max(0.0, r - R_EARTH);
          vec3 nDir = rel / max(0.001, r);

          float densR = exp(-h / H_R) * stepLen;
          float densM = exp(-h / H_M) * stepLen;
          optDepthR += densR;
          optDepthM += densM;

          // Analytic solar optical depth toward Sun (vivid Rayleigh sunset reddening without washing out night side!)
          float sunCos = dot(nDir, L);
          float sunPathScale = 1.0 / max(0.06, sunCos + 0.22);
          float sunVis = smoothstep(-0.11, 0.13, sunCos);
          if (sunVis > 0.002) {
            float sunOptR = exp(-h / H_R) * H_R * sunPathScale * 1.38;
            float sunOptM = exp(-h / H_M) * H_M * sunPathScale * 1.15;
            vec3 tau = betaR * (optDepthR + sunOptR) + vec3(betaM * 1.15) * (optDepthM + sunOptM);
            vec3 atten = exp(-tau) * sunVis;
            sumR += densR * atten;
            sumM += densM * atten;
          }

          // --- ISS-Authentic Dual-Layer Upper-Atmosphere Airglow (Night & Twilight Limb) ---
          // 1) Thin razor-crisp detached 557.7nm Atomic Oxygen Green-Line Mesopause Airglow (~95km tangent band)
          float hGreen = (h - 0.62) / 0.056;
          float greenShell = exp(-hGreen * hGreen);
          // 2) Faint higher 630nm Crimson-Violet F-Region Ionospheric Glow (~250km tangent band)
          float hRed = (h - 1.12) / 0.165;
          float redShell = exp(-hRed * hRed);

          // Restrict airglow strictly to grazing limb rays so it NEVER hazes over foreground night continents!
          float viewGrazing = 1.0 - smoothstep(0.14, 0.46, abs(dot(nDir, rd)));
          float airglowMask = (1.0 - smoothstep(-0.10, 0.20, sunCos)) * (hitsPlanet ? viewGrazing : 1.0);
          if (airglowMask > 0.01) {
            vec3 greenAirglowCol = vec3(0.32, 1.12, 0.44) * mix(vec3(1.0), trayTint, 0.45);
            vec3 crimsonFRegionCol = vec3(0.76, 0.18, 0.52) * mix(vec3(1.0), trayTint, 0.55);

            sumAirglow += (greenAirglowCol * greenShell * 0.078 + crimsonFRegionCol * redShell * 0.017)
                        * airglowMask * stepLen;

            // --- Delicate High-Latitude Night-Pole Auroral Curtains (STRICTLY on far northern horizon limb!) ---
            float hAur = smoothstep(0.28, 0.58, h) * (1.0 - smoothstep(0.84, 1.48, h));
            float horizonOnly = hitsPlanet ? (1.0 - smoothstep(0.06, 0.24, abs(dot(nDir, rd)))) : 1.0;
            if (hAur > 0.01 && horizonOnly > 0.02) {
              vec3 pAur = toPlanetSpace(nDir);
              // Northern auroral oval at Arctic latitude ~68-74N along the far upper-right night limb
              float ovalDist = abs(pAur.y - 0.90 - sin(pAur.x * 6.5 + uSlowTime * 0.14) * 0.032);
              float ovalMask = exp(-ovalDist * ovalDist * 420.0) * smoothstep(0.08, 0.34, pAur.x);
              if (ovalMask > 0.02) {
                float curtainWave = fbm3(vec3(pAur.x * 24.0 + uSlowTime * 0.16, pAur.z * 24.0 - uSlowTime * 0.10, 1.3));
                float rays = smoothstep(0.42, 0.78, curtainWave);
                float altFrac = clamp((h - 0.28) / 1.10, 0.0, 1.0);
                vec3 aurCol = mix(vec3(0.14, 1.38, 0.58), vec3(0.68, 0.20, 1.15), smoothstep(0.32, 0.84, altFrac));
                aurCol *= mix(vec3(1.0), trayTint, 0.50);
                sumAurora += aurCol * hAur * ovalMask * rays * airglowMask * horizonOnly * stepLen * 0.38;
              }
            }
          }
        }

        vec3 rayleighScatter = sumR * betaR * phaseR * 8.6 * mix(vec3(1.0), trayTint, 0.42);
        vec3 mieScatter = sumM * vec3(1.02, 0.94, 0.84) * betaM * phaseM * 5.4;

        // Atmospheric transmittance keeps night surface & cities razor-clear while tinting grazing limbs
        vec3 viewTransmittance = exp(-(betaR * optDepthR * 0.42 + vec3(betaM) * optDepthM * 0.36));

        float limbGain = 1.0 + uLimbBoost * 0.55;
        float airglowGain = 1.0 + uAirglowBoost * 0.85;
        float auroraGain = 0.55 + uAuroraBoost * 1.15;

        vec3 scatterTotal = (rayleighScatter + mieScatter) * limbGain
                          + sumAirglow * airglowGain
                          + sumAurora * auroraGain;

        color = color * viewTransmittance + scatterTotal;
      }
    }

    // Subtle Stage Rig 1 solar dawn boost / Stage Rig 3 nocturnal calm
    if (uStageRig > 2.5) {
      color *= 0.90;
    } else if (uStageRig > 0.5 && uStageRig < 1.5) {
      color *= 1.06;
    }

    // Hard NaN/Inf & negative guard (Apple-Metal / WebGL2 RGBA16F bloom safety)
    color = max(color, vec3(0.0));
    if (any(isnan(color)) || any(isinf(color))) {
      color = vec3(0.0);
    }

    gl_FragColor = vec4(color, 1.0);
  }
`;
const ORBITAL_SILL_AVIONICS_FRAGMENT_SHADER = `
  precision highp float;

  varying vec2 vUv;

  uniform float uTime;
  uniform float uBands[32];
  uniform float uActivity;
  uniform float uFluxPulse;
  uniform vec3 uTintColor;
  uniform float uTintStrength;
  uniform float uStageRig;

  float sampleBand(float u) {
    float fIdx = clamp(u, 0.0, 1.0) * 31.0;
    int i0 = int(floor(fIdx));
    int i1 = min(31, i0 + 1);
    float frac = fract(fIdx);
    float v0 = 0.0;
    float v1 = 0.0;
    for (int i = 0; i < 32; i++) {
      if (i == i0) v0 = uBands[i];
      if (i == i1) v1 = uBands[i];
    }
    return mix(v0, v1, frac);
  }

  void main() {
    vec2 uv = vUv;
    // Recessed smoked-glass avionics substrate (ultra-dark obsidian-sapphire glass channel)
    vec3 bg = vec3(0.009, 0.014, 0.024);
    float glassSheen = smoothstep(0.72, 1.0, uv.y) * 0.028 + (1.0 - smoothstep(0.0, 0.16, uv.y)) * 0.012;
    bg += vec3(0.24, 0.48, 0.76) * glassSheen;

    // Restrained NASA/ISS instrument ice-cyan + pale warm amber accent (cleanly below HDR bloom blow-out!)
    vec3 baseCyan = vec3(0.34, 0.78, 0.98);
    vec3 baseAmber = vec3(1.00, 0.76, 0.38);
    vec3 accent = mix(baseCyan, mix(baseCyan, uTintColor * 1.12, 0.72), uTintStrength);

    // Subtle recessed perimeter hairline border
    float edgeX = min(uv.x, 1.0 - uv.x);
    float edgeY = min(uv.y, 1.0 - uv.y);
    float innerFrame = (1.0 - smoothstep(0.0, 0.005, edgeX)) + (1.0 - smoothstep(0.0, 0.055, edgeY));
    bg += accent * clamp(innerFrame, 0.0, 1.0) * 0.12;

    // Crisp micro-telemetry calibration ticks along top & bottom edges (precision aerospace ruler)
    float tickPhase = fract(uv.x * 56.0);
    float tickLine = exp(-pow((tickPhase - 0.5) * 20.0, 2.0));
    float majorTick = exp(-pow((fract(uv.x * 8.0) - 0.5) * 36.0, 2.0));
    float topBand = smoothstep(0.78, 0.90, uv.y) * (1.0 - smoothstep(0.92, 0.98, uv.y));
    float botBand = (1.0 - smoothstep(0.10, 0.22, uv.y)) * smoothstep(0.02, 0.08, uv.y);
    float xMargin = smoothstep(0.025, 0.055, uv.x) * (1.0 - smoothstep(0.945, 0.975, uv.x));
    float ticks = (tickLine * 0.42 + majorTick * 0.95) * (topBand + botBand) * xMargin;

    // Fine central horizon baseline hairline
    float centerHairline = exp(-pow((uv.y - 0.50) * 72.0, 2.0)) * xMargin * 0.18;

    // Smooth continuous orbital harmonic waveform curve driven by 32-band audio ballistics
    float amp = sampleBand(uv.x);
    float env = smoothstep(0.025, 0.095, uv.x) * (1.0 - smoothstep(0.905, 0.975, uv.x));
    float wavePhase = uv.x * 30.0 - uTime * 2.1;
    float carrier = sin(wavePhase) * 0.54 + sin(wavePhase * 1.85 + 1.1) * 0.30 + cos(wavePhase * 0.65 - uTime * 0.8) * 0.16;
    float waveY = 0.50 + carrier * (0.065 + amp * 0.33) * env;
    float dWave = abs(uv.y - waveY);

    // Subtle quantized vertical 32-band harmonic micro-bars behind the smooth trace
    float barCell = fract(uv.x * 32.0);
    float barGap = smoothstep(0.12, 0.24, barCell) * (1.0 - smoothstep(0.76, 0.88, barCell));
    float barHalf = (0.03 + amp * 0.29) * env;
    float barFill = (1.0 - smoothstep(0.0, barHalf + 0.015, abs(uv.y - 0.50))) * barGap * (0.14 + uActivity * 0.24);

    float coreLine = exp(-dWave * dWave * 2800.0);
    float haloLine = exp(-dWave * dWave * 260.0) * 0.26;

    // Crisp flanking orbital attitude brackets at far left/right of sill strip
    float sideGaugeL = exp(-pow((uv.x - 0.035) * 110.0, 2.0)) * smoothstep(0.20, 0.32, uv.y) * (1.0 - smoothstep(0.68, 0.80, uv.y));
    float sideGaugeR = exp(-pow((uv.x - 0.965) * 110.0, 2.0)) * smoothstep(0.20, 0.32, uv.y) * (1.0 - smoothstep(0.68, 0.80, uv.y));

    float rigScale = uStageRig > 2.5 ? 0.65 : 1.0;
    float pulseLift = 0.88 + uActivity * 0.42 + uFluxPulse * 0.36;

    vec3 col = bg;
    col += accent * ticks * (0.36 + uFluxPulse * 0.26) * rigScale;
    col += accent * centerHairline * rigScale;
    col += accent * barFill * rigScale;
    col += mix(accent, baseAmber, clamp(uFluxPulse * 0.42 + amp * 0.38, 0.0, 0.68)) * (coreLine * 0.96 + haloLine) * pulseLift * rigScale;
    col += baseAmber * (sideGaugeL + sideGaugeR) * (0.48 + uFluxPulse * 0.38) * rigScale;

    col = clamp(col, vec3(0.0), vec3(1.18));
    if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);

    gl_FragColor = vec4(col, 1.0);
  }
`;
const GLASS_CORNER_SHEEN_FRAGMENT = `
  precision highp float;
  varying vec2 vUv;
  uniform vec3 uEarthshineCol;
  uniform float uIntensity;

  void main() {
    // Strictly confined to the 4 outer corners adjacent to titanium mullions (ZERO horizontal edge bar!);
    // center 88% of glass is mathematically 0.0 (100% unobstructed view of Earth!)
    vec2 p = abs(vUv * 2.0 - 1.0);
    float corner = smoothstep(0.78, 1.0, p.x) * smoothstep(0.76, 1.0, p.y);
    float mask = clamp(corner * 0.72, 0.0, 1.0);
    if (mask < 0.002) discard;

    // Subtle multi-coated optical AR magenta-cyan micro-reflection strictly in window gasket corners
    vec3 arCoat = mix(vec3(0.28, 0.56, 0.86), vec3(0.56, 0.34, 0.74), smoothstep(0.80, 1.0, p.x));
    vec3 col = mix(arCoat, uEarthshineCol, 0.45) * mask * uIntensity;
    gl_FragColor = vec4(col, clamp(mask * 0.09 * uIntensity, 0.0, 0.11));
  }
`;
function createChamferedStrutGeometry(width, height, depth) {
const hw = width * 0.5;
const hd = depth * 0.5;
const ch = Math.min(width, depth) * 0.24;
const shape = new THREE.Shape();
shape.moveTo(-hw + ch, -hd);
shape.lineTo(hw - ch, -hd);
shape.lineTo(hw, -hd + ch);
shape.lineTo(hw, hd - ch);
shape.lineTo(hw - ch, hd);
shape.lineTo(-hw + ch, hd);
shape.lineTo(-hw, hd - ch);
shape.lineTo(-hw, -hd + ch);
shape.closePath();
const geo = new THREE.ExtrudeGeometry(shape, {
depth: height,
bevelEnabled: true,
bevelThickness: 0.015,
bevelSize: 0.012,
bevelSegments: 2,
curveSegments: 1,
});
geo.rotateX(-Math.PI * 0.5);
geo.translate(0, -height * 0.5, 0);
geo.computeVertexNormals();
return geo;
}
function createOctagonalCupolaBandGeometry(radiusInner, radiusOuter, yBottom, yTop, azimuthsDeg, isHeader = false) {
const positions = [];
const uvs = [];
const indices = [];
const rings = isHeader
? [
{ r: radiusOuter, y: yTop },
{ r: radiusOuter, y: yBottom },
{ r: radiusInner + 0.055, y: yBottom - 0.022 },
{ r: radiusInner, y: yBottom + 0.032 },
{ r: radiusInner, y: yTop },
]
: [
{ r: radiusOuter, y: yBottom },
{ r: radiusOuter, y: yTop },
{ r: radiusInner + 0.055, y: yTop + 0.020 },
{ r: radiusInner, y: yTop - 0.032 },
{ r: radiusInner, y: yBottom },
];
const profCount = rings.length;
const count = azimuthsDeg.length;
for (let s = 0; s < count; s++) {
const u = s / Math.max(1, count - 1);
const ang = (azimuthsDeg[s] * Math.PI) / 180;
const sn = Math.sin(ang);
const cs = -Math.cos(ang);
for (let k = 0; k < profCount; k++) {
const { r, y } = rings[k];
positions.push(sn * r, y, cs * r);
uvs.push(u * 5.0, k / (profCount - 1));
}
}
for (let s = 0; s < count - 1; s++) {
for (let k = 0; k < profCount - 1; k++) {
const a = s * profCount + k;
const b = (s + 1) * profCount + k;
const c = (s + 1) * profCount + (k + 1);
const d = s * profCount + (k + 1);
indices.push(a, b, c, a, c, d);
}
}
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
geo.setIndex(indices);
geo.computeVertexNormals();
return geo;
}
function buildOrbitalObservatoryScene(scene, library, options = {}) {
const disposables = [];
const track = (obj) => {
if (obj) disposables.push(obj);
return obj;
};
const renderer = options.renderer || null;
const maxAniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
scene.background = new THREE.Color(0x000000);
scene.fog = null;
const orbitalEnvRT = renderer ? track(createOrbitalEarthshineEnvironment(renderer)) : null;
scene.environment = orbitalEnvRT ? orbitalEnvRT.texture : (library?.envRT?.texture || null);
const noiseTex = track(createOrbitalNoiseLUT(256));
const triGeo = track(new THREE.BufferGeometry());
triGeo.setAttribute(
'position',
new THREE.BufferAttribute(new Float32Array([
-1, -1, 0,
3, -1, 0,
-1, 3, 0,
]), 3)
);
const baseSunDir = new THREE.Vector3(-0.73, 0.315, -0.606).normalize();
const earthUniforms = {
uNoiseTex: { value: noiseTex },
uResolution: { value: new THREE.Vector2(1600, 1200) },
uTime: { value: 2.5 },
uSlowTime: { value: 0.9 },
uCamPos: { value: new THREE.Vector3(0, 0, 0) },
uCamForward: { value: new THREE.Vector3(0, 0, -1) },
uCamRight: { value: new THREE.Vector3(1, 0, 0) },
uCamUp: { value: new THREE.Vector3(0, 1, 0) },
uTanHalfFov: { value: Math.tan((ORBITAL_CUPOLA_SPEC.vFovDeg * Math.PI) / 360) },
uSunDir: { value: baseSunDir.clone() },
uEarthLonOffset: { value: 0.0 },
uEarthLatTilt: { value: 0.0 },
uLimbBoost: { value: 0.0 },
uAirglowBoost: { value: 0.0 },
uCityBoost: { value: 0.0 },
uAuroraBoost: { value: 0.0 },
uStormFlash: { value: 0.0 },
uStormSeed: { value: 1.7 },
uStageRig: { value: 0.0 },
uTintColor: { value: new THREE.Color(0xffffff) },
uTintStrength: { value: 0.0 },
};
const earthMat = track(new THREE.ShaderMaterial({
uniforms: earthUniforms,
vertexShader: ORBITAL_EARTH_VERTEX_SHADER,
fragmentShader: ORBITAL_EARTH_FRAGMENT_SHADER,
depthTest: false,
depthWrite: false,
toneMapped: false,
}));
const earthBackdrop = new THREE.Mesh(triGeo, earthMat);
earthBackdrop.name = 'orbital-earth-optical-backdrop';
earthBackdrop.frustumCulled = false;
earthBackdrop.renderOrder = -10;
earthBackdrop.userData.aovHideInGeoPass = true;
scene.add(earthBackdrop);
const cupolaGroup = new THREE.Group();
cupolaGroup.name = 'iss-cupola-titanium-framing';
scene.add(cupolaGroup);
const titaniumMaps = createBrushedTitaniumMaps(256, maxAniso);
track(titaniumMaps.bumpMap);
track(titaniumMaps.roughnessMap);
const carbonMaps = createForgedCarbonMaps(128, maxAniso);
track(carbonMaps.bumpMap);
track(carbonMaps.roughnessMap);
const anodizedTitaniumMat = track(new THREE.MeshStandardMaterial({
color: 0x222936,
metalness: 0.42,
roughness: 0.64,
bumpMap: titaniumMaps.bumpMap,
bumpScale: 0.010,
roughnessMap: titaniumMaps.roughnessMap,
envMapIntensity: 0.36,
side: THREE.DoubleSide,
}));
const machinedFlangeMat = track(new THREE.MeshStandardMaterial({
color: 0x3b4759,
metalness: 0.80,
roughness: 0.34,
bumpMap: titaniumMaps.bumpMap,
bumpScale: 0.005,
envMapIntensity: 0.68,
side: THREE.DoubleSide,
}));
const sillLipMat = track(new THREE.MeshStandardMaterial({
color: 0x222936,
metalness: 0.24,
roughness: 0.78,
bumpMap: titaniumMaps.bumpMap,
bumpScale: 0.008,
envMapIntensity: 0.24,
side: THREE.DoubleSide,
}));
const forgedCarbonMat = track(new THREE.MeshStandardMaterial({
color: 0x161b24,
metalness: 0.14,
roughness: 0.78,
bumpMap: carbonMaps.bumpMap,
bumpScale: 0.014,
roughnessMap: carbonMaps.roughnessMap,
envMapIntensity: 0.48,
side: THREE.DoubleSide,
}));
const boltMat = track(new THREE.MeshStandardMaterial({
color: 0x627084,
metalness: 0.86,
roughness: 0.28,
envMapIntensity: 0.90,
}));
const R = ORBITAL_CUPOLA_SPEC.cupolaRadius;
const bandAzimuths = [-86, -74, -50, -25.2, 25.2, 50, 74, 86];
const centerCos = Math.cos((25.2 * Math.PI) / 180);
const lowerSillGeo = track(createOctagonalCupolaBandGeometry(R - 0.10, R + 0.58, -2.75, ORBITAL_CUPOLA_SPEC.sillTopLipY, bandAzimuths, false));
const lowerSillMesh = new THREE.Mesh(lowerSillGeo, anodizedTitaniumMat);
lowerSillMesh.name = 'cupola-lower-sill';
cupolaGroup.add(lowerSillMesh);
const lowerTrimGeo = track(createOctagonalCupolaBandGeometry(R - 0.135, R - 0.055, ORBITAL_CUPOLA_SPEC.sillTopLipY - 0.042, ORBITAL_CUPOLA_SPEC.sillTopLipY + 0.010, bandAzimuths, false));
const lowerTrimMesh = new THREE.Mesh(lowerTrimGeo, sillLipMat);
lowerTrimMesh.name = 'cupola-lower-sill-bevel-trim';
cupolaGroup.add(lowerTrimMesh);
const lowerLinerGeo = track(createOctagonalCupolaBandGeometry(R - 0.14, R + 0.36, -2.78, -1.965, bandAzimuths, false));
const lowerLinerMesh = new THREE.Mesh(lowerLinerGeo, forgedCarbonMat);
lowerLinerMesh.name = 'cupola-lower-carbon-liner';
cupolaGroup.add(lowerLinerMesh);
const upperHeaderGeo = track(createOctagonalCupolaBandGeometry(R - 0.08, R + 0.52, ORBITAL_CUPOLA_SPEC.headerBottomLipY, 2.95, bandAzimuths, true));
const upperHeaderMesh = new THREE.Mesh(upperHeaderGeo, anodizedTitaniumMat);
upperHeaderMesh.name = 'cupola-upper-header';
cupolaGroup.add(upperHeaderMesh);
const upperTrimGeo = track(createOctagonalCupolaBandGeometry(R - 0.12, R - 0.04, ORBITAL_CUPOLA_SPEC.headerBottomLipY - 0.010, ORBITAL_CUPOLA_SPEC.headerBottomLipY + 0.042, bandAzimuths, true));
const upperTrimMesh = new THREE.Mesh(upperTrimGeo, sillLipMat);
upperTrimMesh.name = 'cupola-upper-header-bevel-trim';
cupolaGroup.add(upperTrimMesh);
const mullionHeight = 4.05;
const primaryRibGeo = track(createChamferedStrutGeometry(0.155, mullionHeight, 0.25));
const innerFlangeGeo = track(createChamferedStrutGeometry(0.068, mullionHeight - 0.06, 0.28));
const carbonCapGeo = track(createChamferedStrutGeometry(0.115, mullionHeight - 0.10, 0.08));
const mullionDegs = ORBITAL_CUPOLA_SPEC.mullionAzimuthsDeg;
const primaryRibs = new THREE.InstancedMesh(primaryRibGeo, anodizedTitaniumMat, mullionDegs.length);
const innerFlanges = new THREE.InstancedMesh(innerFlangeGeo, machinedFlangeMat, mullionDegs.length);
const carbonCaps = new THREE.InstancedMesh(carbonCapGeo, forgedCarbonMat, mullionDegs.length);
primaryRibs.name = 'cupola-mullion-ribs';
innerFlanges.name = 'cupola-mullion-flanges';
carbonCaps.name = 'cupola-mullion-carbon-caps';
const _mat = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3(1, 1, 1);
const _euler = new THREE.Euler();
const boltGeo = track(new THREE.CylinderGeometry(0.026, 0.030, 0.026, 6));
boltGeo.rotateX(Math.PI * 0.5);
const boltPositions = [];
for (let i = 0; i < mullionDegs.length; i++) {
const ang = (mullionDegs[i] * Math.PI) / 180;
const sn = Math.sin(ang);
const cs = -Math.cos(ang);
const rRib = R - 0.04;
_pos.set(sn * rRib, 0.04, cs * rRib);
_euler.set(0.045 * Math.cos(ang), -ang, -0.045 * Math.sin(ang), 'YXZ');
_quat.setFromEuler(_euler);
_mat.compose(_pos, _quat, _scale);
primaryRibs.setMatrixAt(i, _mat);
_pos.set(sn * (rRib - 0.025), 0.04, cs * (rRib - 0.025));
_mat.compose(_pos, _quat, _scale);
innerFlanges.setMatrixAt(i, _mat);
_pos.set(sn * (rRib - 0.115), 0.04, cs * (rRib - 0.115));
_mat.compose(_pos, _quat, _scale);
carbonCaps.setMatrixAt(i, _mat);
for (let b = 0; b < 5; b++) {
const by = -1.42 + b * 0.72;
const rBolt = rRib - 0.158 - by * 0.042;
boltPositions.push({
x: sn * rBolt,
y: by,
z: cs * rBolt,
ang,
});
}
}
const centerSillFaceZ = -(R - 0.10) * centerCos;
for (const bx of [-2.08, -1.78, -1.46, 1.46, 1.78, 2.08]) {
boltPositions.push({
x: bx,
y: -1.835,
z: centerSillFaceZ + 0.018,
ang: 0,
});
}
primaryRibs.instanceMatrix.needsUpdate = true;
innerFlanges.instanceMatrix.needsUpdate = true;
carbonCaps.instanceMatrix.needsUpdate = true;
primaryRibs.computeBoundingSphere();
innerFlanges.computeBoundingSphere();
carbonCaps.computeBoundingSphere();
cupolaGroup.add(primaryRibs, innerFlanges, carbonCaps);
const boltInst = new THREE.InstancedMesh(boltGeo, boltMat, boltPositions.length);
boltInst.name = 'cupola-recessed-fasteners';
for (let i = 0; i < boltPositions.length; i++) {
const bp = boltPositions[i];
_pos.set(bp.x, bp.y, bp.z);
_euler.set(0, -bp.ang, 0);
_quat.setFromEuler(_euler);
_mat.compose(_pos, _quat, _scale);
boltInst.setMatrixAt(i, _mat);
}
boltInst.instanceMatrix.needsUpdate = true;
boltInst.computeBoundingSphere();
cupolaGroup.add(boltInst);
const glassSheenUniforms = {
uEarthshineCol: { value: new THREE.Color(0x52a6ff) },
uIntensity: { value: 0.58 },
};
const glassSheenMat = track(new THREE.ShaderMaterial({
uniforms: glassSheenUniforms,
vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
fragmentShader: GLASS_CORNER_SHEEN_FRAGMENT,
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
side: THREE.FrontSide,
}));
const paneSpecs = [
{ a0: -25.0, a1: 25.0 },
{ a0: -49.8, a1: -25.4 },
{ a0: 25.4, a1: 49.8 },
];
for (let i = 0; i < paneSpecs.length; i++) {
const p = paneSpecs[i];
const midAng = ((p.a0 + p.a1) * 0.5 * Math.PI) / 180;
const spanRad = ((p.a1 - p.a0) * Math.PI) / 180;
const paneW = 2.0 * (R - 0.02) * Math.sin(spanRad * 0.5);
const paneH = ORBITAL_CUPOLA_SPEC.headerBottomLipY - ORBITAL_CUPOLA_SPEC.sillTopLipY;
const paneGeo = track(new THREE.PlaneGeometry(paneW, paneH, 1, 1));
const paneMesh = new THREE.Mesh(paneGeo, glassSheenMat);
const rPane = (R - 0.02) * Math.cos(spanRad * 0.5);
paneMesh.position.set(Math.sin(midAng) * rPane, 0.03, -Math.cos(midAng) * rPane);
paneMesh.rotation.y = -midAng;
paneMesh.renderOrder = 4;
paneMesh.userData.aovHideInGeoPass = true;
paneMesh.name = `cupola-glass-ar-corner-${i}`;
cupolaGroup.add(paneMesh);
}
const sillBands = new Float32Array(ORBITAL_CUPOLA_SPEC.sillHarmonicBandCount);
sillBands.fill(0.09);
const avionicsW = 2.52;
const avionicsH = ORBITAL_CUPOLA_SPEC.avionicsTopY - ORBITAL_CUPOLA_SPEC.avionicsBottomY;
const avionicsY = (ORBITAL_CUPOLA_SPEC.avionicsTopY + ORBITAL_CUPOLA_SPEC.avionicsBottomY) * 0.5;
const avionicsZ = centerSillFaceZ + 0.032;
const bezelFrameGeo = track(createChamferedStrutGeometry(avionicsW + 0.095, avionicsH + 0.068, 0.036));
const bezelFrame = new THREE.Mesh(bezelFrameGeo, machinedFlangeMat);
bezelFrame.position.set(0, avionicsY, avionicsZ - 0.018);
bezelFrame.rotation.x = -0.06;
bezelFrame.name = 'cupola-sill-avionics-bezel';
cupolaGroup.add(bezelFrame);
const sillAvionicsUniforms = {
uTime: { value: 0 },
uBands: { value: sillBands },
uActivity: { value: 0.15 },
uFluxPulse: { value: 0.0 },
uTintColor: { value: new THREE.Color(0xffffff) },
uTintStrength: { value: 0.0 },
uStageRig: { value: 0.0 },
};
const sillAvionicsMat = track(new THREE.ShaderMaterial({
uniforms: sillAvionicsUniforms,
vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
fragmentShader: ORBITAL_SILL_AVIONICS_FRAGMENT_SHADER,
toneMapped: false,
}));
const avionicsGeo = track(new THREE.PlaneGeometry(avionicsW, avionicsH, 1, 1));
const avionicsMesh = new THREE.Mesh(avionicsGeo, sillAvionicsMat);
avionicsMesh.position.set(0, avionicsY, avionicsZ + 0.022);
avionicsMesh.rotation.x = -0.06;
avionicsMesh.renderOrder = 5;
avionicsMesh.name = 'cupola-sill-avionics-display';
cupolaGroup.add(avionicsMesh);
const earthshineKey = new THREE.DirectionalLight(0x4b85c8, 0.34);
earthshineKey.position.set(-4.5, -7.5, -4.0);
scene.add(earthshineKey);
const solarBounceLight = new THREE.DirectionalLight(0xf5d2a4, 0.64);
solarBounceLight.position.set(-9.0, 2.2, -5.0);
scene.add(solarBounceLight);
const cabinDetailKey = new THREE.PointLight(0x8da6c8, 1.15, 18, 1.4);
cabinDetailKey.position.set(0.3, -0.35, 1.8);
scene.add(cabinDetailKey);
const cabinHemi = new THREE.HemisphereLight(0x465d82, 0x325b8e, 0.58);
scene.add(cabinHemi);
const _lookTarget = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _sunWork = new THREE.Vector3();
const _tintWork = new THREE.Color(0xffffff);
const metrics = {
orbitYaw: 0,
orbitPitch: 0,
earthLonOffset: 0,
earthLatTilt: 0,
camX: 0,
camY: 0,
camZ: 0,
cupolaClearance: ORBITAL_CUPOLA_SPEC.cupolaRadius,
sillHeightRatio: ORBITAL_CUPOLA_SPEC.avionicsHeightRatio,
unobstructedCenterRatio: ORBITAL_CUPOLA_SPEC.unobstructedCenterRatio43,
hasClutterMeshes: false,
limbBoost: 0,
airglowBoost: 0,
cityRadianceBoost: 0,
auroraBoost: 0,
stormFlash: 0,
sillMeanLevel: 0.09,
};
return {
scaleTier: SCALE_TIERS.TIER_1_COSMIC,
vFovDeg: ORBITAL_CUPOLA_SPEC.vFovDeg,
initialTime: 2.8,
exposure: 1.06,
chromatic: 0.0005,
vignette: 0.18,
grain: 0.009,
anamorphic: 0.08,
anamorphicTint: 0x6ec2ff,
gradeSat: 1.06,
bloom: { threshold: 1.22, strength: 0.34, radius: 0.34 },
cameraConfig: {
baseDist: 5.6,
heroHalfWidth: 4.2,
margin: 1.04,
minFactor: 0.96,
maxFactor: 1.12,
},
update({
ballistics: b,
camera,
yaw,
pitch,
aspect,
dt,
stageRig,
audioData,
colorTintHex,
colorTintStrength,
resolutionWidth,
resolutionHeight,
}) {
const rig = Number(stageRig) || 0;
const drive = computeOrbitalAudioDrive(b, rig);
const pose = computeOrbitalCameraPose(yaw, pitch, b.slowTime, aspect);
camera.position.set(pose.camX, pose.camY, pose.camZ);
_lookTarget.set(pose.targetX, pose.targetY, pose.targetZ);
camera.lookAt(_lookTarget);
camera.updateMatrixWorld(true);
_camForward.set(0, 0, -1).transformDirection(camera.matrixWorld).normalize();
_camRight.set(1, 0, 0).transformDirection(camera.matrixWorld).normalize();
_camUp.set(0, 1, 0).transformDirection(camera.matrixWorld).normalize();
if (rig === 2) {
_sunWork.set(-0.79, 0.23, -0.57).normalize();
} else if (rig === 1) {
_sunWork.set(-0.65, 0.37, -0.66).normalize();
} else {
_sunWork.copy(baseSunDir);
}
const tintStr = colorTintHex && colorTintStrength > 0.001 ? clampVal(colorTintStrength, 0, 0.85) : 0.0;
if (tintStr > 0.001) {
_tintWork.set(colorTintHex);
} else {
_tintWork.setHex(0xffffff);
}
const resW = Math.max(64, Number(resolutionWidth) || 1600);
const resH = Math.max(64, Number(resolutionHeight) || 1200);
earthUniforms.uResolution.value.set(resW, resH);
earthUniforms.uTime.value = b.time;
earthUniforms.uSlowTime.value = b.slowTime;
earthUniforms.uCamPos.value.copy(camera.position);
earthUniforms.uCamForward.value.copy(_camForward);
earthUniforms.uCamRight.value.copy(_camRight);
earthUniforms.uCamUp.value.copy(_camUp);
earthUniforms.uTanHalfFov.value = Math.tan(((camera.fov || ORBITAL_CUPOLA_SPEC.vFovDeg) * Math.PI) / 360);
earthUniforms.uSunDir.value.copy(_sunWork);
earthUniforms.uEarthLonOffset.value = pose.earthLonOffset;
earthUniforms.uEarthLatTilt.value = pose.earthLatTilt;
earthUniforms.uLimbBoost.value = drive.limbBoost;
earthUniforms.uAirglowBoost.value = drive.airglowBoost;
earthUniforms.uCityBoost.value = drive.cityRadianceBoost;
earthUniforms.uAuroraBoost.value = drive.auroraBoost;
earthUniforms.uStormFlash.value = drive.stormFlash;
earthUniforms.uStormSeed.value = b.lightningSeed || 1.7;
earthUniforms.uStageRig.value = rig;
earthUniforms.uTintColor.value.copy(_tintWork);
earthUniforms.uTintStrength.value = tintStr;
const sillStats = updateOrbitalSillHarmonics({
smoothBuf: sillBands,
audioData,
ballistics: b,
dt,
simTime: b.simTime,
});
sillAvionicsUniforms.uTime.value = b.simTime;
sillAvionicsUniforms.uActivity.value = drive.sillActivity;
sillAvionicsUniforms.uFluxPulse.value = drive.sillPulse;
sillAvionicsUniforms.uTintColor.value.copy(_tintWork);
sillAvionicsUniforms.uTintStrength.value = tintStr;
sillAvionicsUniforms.uStageRig.value = rig;
const rigLightScale = rig === 3 ? 0.62 : rig === 1 ? 1.12 : 1.0;
earthshineKey.intensity = (0.34 + drive.limbBoost * 0.14) * rigLightScale;
solarBounceLight.intensity = (0.56 + drive.limbBoost * 0.16) * rigLightScale;
glassSheenUniforms.uIntensity.value = (0.48 + drive.limbBoost * 0.18) * rigLightScale;
if (tintStr > 0.001) {
glassSheenUniforms.uEarthshineCol.value.setHex(0x52a6ff).lerp(_tintWork, tintStr * 0.5);
} else {
glassSheenUniforms.uEarthshineCol.value.setHex(0x52a6ff);
}
metrics.orbitYaw = pose.lookYaw;
metrics.orbitPitch = pose.lookPitch;
metrics.earthLonOffset = pose.earthLonOffset;
metrics.earthLatTilt = pose.earthLatTilt;
metrics.camX = pose.camX;
metrics.camY = pose.camY;
metrics.camZ = pose.camZ;
metrics.cupolaClearance = pose.cupolaClearance;
metrics.unobstructedCenterRatio = aspect > 2.2
? ORBITAL_CUPOLA_SPEC.unobstructedCenterRatio329
: ORBITAL_CUPOLA_SPEC.unobstructedCenterRatio43;
metrics.limbBoost = drive.limbBoost;
metrics.airglowBoost = drive.airglowBoost;
metrics.cityRadianceBoost = drive.cityRadianceBoost;
metrics.auroraBoost = drive.auroraBoost;
metrics.stormFlash = drive.stormFlash;
metrics.sillMeanLevel = sillStats.meanLevel;
return {
anamorphic: 0.07 + drive.limbBoost * 0.05,
};
},
getSceneMetrics() {
return { ...metrics };
},
dispose() {
if (scene.environment === orbitalEnvRT?.texture) {
scene.environment = null;
}
disposables.forEach((d) => {
try {
d.dispose?.();
} catch {}
});
},
};
}

return { ORBITAL_CUPOLA_SPEC, ORBITAL_EARTH_VERTEX_SHADER, ORBITAL_EARTH_FRAGMENT_SHADER, ORBITAL_SILL_AVIONICS_FRAGMENT_SHADER, computeOrbitalAudioDrive, computeOrbitalCameraPose, updateOrbitalSillHarmonics, buildOrbitalObservatoryScene };
})();
if(!__mods["cinema-subglacial-cavern.js"])__mods["cinema-subglacial-cavern.js"]=(function(){
const THREE = __mods["../../node_modules/three/build/three.module.js"];
const { SCALE_TIERS } = __mods["audio-ballistics.js"];
const SUBGLACIAL_BAND_COUNT = 20;
function clampVal(v, lo, hi) {
if (!Number.isFinite(v)) return lo;
return v < lo ? lo : (v > hi ? hi : v);
}
function getSubglacialTunnelCenterX(z) {
const zv = Number(z) || 0;
return Math.sin(zv * 0.068) * 1.95 + Math.cos(zv * 0.031) * 0.72;
}
function computeSubglacialCeilingHeight(x, z) {
const cx = getSubglacialTunnelCenterX(z);
const archSpan = 14.5;
const nx = clampVal((Number(x) - cx) / archSpan, -1.0, 1.0);
const arch = Math.sqrt(Math.max(0.02, 1.0 - nx * nx * 0.92));
const domeBase = 1.15 + arch * 6.45;
const ribs = Math.sin(z * 0.26 + x * 0.14) * 0.34 + Math.cos(x * 0.38 - z * 0.18) * 0.22;
const depthSwell = Math.sin(z * 0.085) * 0.42;
return domeBase + ribs + depthSwell;
}
function updateSubglacialSpectrumBands({
smoothBuf,
peakBuf,
audioData = null,
ballistics = {},
dt = 1 / 60,
simTime = 0,
}) {
const count = smoothBuf.length;
const safeDt = clampVal(dt, 0.001, 0.05);
const atk = 1.0 - Math.exp(-safeDt * 11.5);
const rel = 1.0 - Math.exp(-safeDt * 3.8);
const peakFall = safeDt * 0.42;
const spec = audioData?.specSmooth;
const freq = audioData?.freqMain;
const len = spec && spec.length >= 16 ? spec.length : (freq && freq.length >= 16 ? freq.length : 0);
const energy = clampVal(ballistics.energy ?? 0, 0, 1.5);
const bass = clampVal(ballistics.bass ?? 0, 0, 1.5);
const mid = clampVal(ballistics.mid ?? 0, 0, 1.5);
const high = clampVal(ballistics.high ?? 0, 0, 1.5);
const idleBlend = clampVal(ballistics.idleBlend ?? (energy < 0.04 ? 1.0 : 0.0), 0, 1);
let sumHeight = 0;
let maxDelta = 0;
let maxHeight = 0;
for (let i = 0; i < count; i++) {
const u = i / Math.max(1, count - 1);
let rawAudio = 0;
if (len > 8) {
const centerIdx = Math.floor(Math.pow(u, 1.48) * (len * 0.68));
const i0 = Math.max(0, Math.min(len - 1, centerIdx - 1));
const i1 = Math.max(0, Math.min(len - 1, centerIdx));
const i2 = Math.max(0, Math.min(len - 1, centerIdx + 1));
const readBin = (idx) => (spec ? (spec[idx] || 0) : ((freq[idx] || 0) / 255));
rawAudio = readBin(i0) * 0.25 + readBin(i1) * 0.50 + readBin(i2) * 0.25;
}
const bandWeight =
bass * Math.exp(-u * 3.1) * 0.92 +
mid * Math.exp(-Math.pow((u - 0.44) / 0.30, 2.0)) * 0.88 +
high * Math.exp(-Math.pow((u - 0.82) / 0.28, 2.0)) * 0.82;
const musicalWave =
0.5 +
0.5 * Math.sin(simTime * (3.1 + u * 2.4) - i * 0.88) *
(0.62 + 0.38 * Math.cos(simTime * 1.65 + i * 1.32));
const shapedFft = Math.pow(clampVal(rawAudio, 0, 1), 1.15);
const activeSignal = clampVal(
shapedFft * (0.46 + 0.56 * musicalWave) + bandWeight * (0.32 + 0.52 * musicalWave) + energy * 0.08 * musicalWave,
0.0,
0.98
);
const idleWave =
0.095 +
0.045 * Math.sin(simTime * 1.10 - i * 0.48) +
0.025 * Math.cos(simTime * 0.65 + i * 0.78);
const target = clampVal(
idleWave * (0.15 + 0.85 * idleBlend) + activeSignal * (1.0 - idleBlend * 0.88),
0.06,
0.98
);
const prev = Number.isFinite(smoothBuf[i]) ? smoothBuf[i] : idleWave;
const next = prev + (target - prev) * (target > prev ? atk : rel);
const delta = Math.abs(next - prev);
if (delta > maxDelta) maxDelta = delta;
smoothBuf[i] = next;
const prevPeak = Number.isFinite(peakBuf[i]) ? peakBuf[i] : next;
peakBuf[i] = Math.max(next, Math.max(0.06, prevPeak - peakFall));
sumHeight += next;
if (next > maxHeight) maxHeight = next;
}
return {
meanHeight: sumHeight / Math.max(1, count),
maxHeight,
maxDelta,
};
}
function computeSubglacialCamera(aspect = 16 / 9) {
const a = clampVal(Number(aspect) || 16 / 9, 0.8, 4.2);
const wideT = clampVal((a - 1.333) / (3.556 - 1.333), 0.0, 1.0);
return {
vFovDeg: 47.0 - wideT * 5.5,
posY: 1.92 - wideT * 0.14,
posZ: 3.15 - wideT * 0.45,
lookY: 1.85 - wideT * 0.10,
lookZ: -15.5,
};
}
function getSubglacialRaymarchBudget(qualityTier = 0, isSoftwareGl = false) {
const tier = Math.max(0, Math.min(3, Math.round(Number(qualityTier) || 0)));
if (isSoftwareGl) {
return { qualityTier: tier, primarySteps: 90, reflectSteps: 52, volSteps: 22, sssProbes: 3 };
}
const table = [
{ qualityTier: 0, primarySteps: 112, reflectSteps: 64, volSteps: 28, sssProbes: 3 },
{ qualityTier: 1, primarySteps: 96, reflectSteps: 54, volSteps: 24, sssProbes: 3 },
{ qualityTier: 2, primarySteps: 82, reflectSteps: 44, volSteps: 20, sssProbes: 3 },
{ qualityTier: 3, primarySteps: 70, reflectSteps: 36, volSteps: 16, sssProbes: 2 },
];
return table[tier];
}
function createIceNoiseLUT(size = 256) {
const data = new Uint8Array(size * size * 4);
let seed = 0x3b8e5a1d;
const nextByte = () => {
seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
return seed >>> 24;
};
for (let i = 0; i < size * size; i++) {
const o = i * 4;
data[o] = nextByte();
data[o + 1] = nextByte();
data[o + 2] = nextByte();
data[o + 3] = nextByte();
}
for (let y = 0; y < size; y++) {
for (let x = 0; x < size; x++) {
const dst = (y * size + x) * 4;
const sx = (x - 37 + size) & (size - 1);
const sy = (y - 17 + size) & (size - 1);
const src = (sy * size + sx) * 4;
data[dst + 1] = data[src];
}
}
const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
tex.wrapS = THREE.RepeatWrapping;
tex.wrapT = THREE.RepeatWrapping;
tex.magFilter = THREE.LinearFilter;
tex.minFilter = THREE.LinearFilter;
tex.generateMipmaps = false;
tex.needsUpdate = true;
return tex;
}
const SUBGLACIAL_VERT = `
  out vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;
const SUBGLACIAL_FRAG = `
  precision highp float;

  in vec2 vUv;
  out vec4 outColor;

  uniform sampler2D uNoiseTex;
  uniform sampler2D uBandTex;         // 64x1 RGBA: R=smoothHeight, G=peakCap, B=surge
  uniform sampler2D uAudioSpectrumTex;
  uniform float uSpectrumHead;

  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uSimTime;
  uniform float uEnergy;
  uniform float uBass;
  uniform float uMid;
  uniform float uHigh;
  uniform float uIncand;
  uniform float uStageRig;

  uniform vec3 uCamPos;
  uniform vec3 uCamTarget;
  uniform float uTanHalfFov;

  uniform vec3 uTintColor;
  uniform float uTintStrength;

  uniform float uPrimarySteps;
  uniform float uReflectSteps;
  uniform float uVolSteps;

  const float COL_START_Z = -3.8;
  const float COL_STEP_Z  = 1.62;
  const float COL_PAIRS   = 20.0;

  vec3 safeNorm(vec3 v) {
    float l = dot(v, v);
    return l > 1e-12 ? v * inversesqrt(l) : vec3(0.0, 1.0, 0.0);
  }

  float ignJitter(vec2 fc) {
    return fract(52.9829189 * fract(dot(fc, vec2(0.06711056, 0.00583715))));
  }

  // Fast 1-tap 3D smooth value noise via seamless 256x256 LUT
  float n3(vec3 x) {
    vec3 p = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (p.xy + vec2(37.0, 17.0) * p.z) + f.xy;
    vec2 rg = texture(uNoiseTex, (uv + 0.5) / 256.0).yx;
    return mix(rg.x, rg.y, f.z);
  }

  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.52;
    mat3 m = mat3(
       0.80,  0.60,  0.00,
      -0.60,  0.80,  0.00,
       0.00,  0.00,  1.00
    );
    for (int i = 0; i < 4; i++) {
      v += a * n3(p);
      p = m * p * 2.03 + vec3(11.3, 5.7, 8.9);
      a *= 0.48;
    }
    return v;
  }

  // Smooth polynomial union & subtraction (continuous geological smin stalactite attachment!)
  float smin(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.0) / k;
    return min(a, b) - h * h * k * 0.25;
  }

  float smax(float a, float b, float k) {
    return -smin(-a, -b, k);
  }

  // Exact tunnel centerline X(z) (1:1 parity with JS getSubglacialTunnelCenterX)
  float tunnelCenterX(float z) {
    return sin(z * 0.068) * 1.95 + cos(z * 0.031) * 0.72;
  }

  // Authentic Icelandic subglacial meltwater Voronoi scallop dimples (fast analytical 3D cellular cupping)
  float hash13(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  vec3 hash33(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }

  // Smooth concave melt-scallop cupping carved into compressed glacier ice walls (evaluated on surface hits!)
  float voronoiScallops(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    float dMin = 8.0;
    for (int z = -1; z <= 1; z++) {
      for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
          vec3 g = vec3(float(x), float(y), float(z));
          vec3 o = hash33(i + g) * 0.78 + 0.11;
          vec3 r = g + o - f;
          float d = dot(r, r);
          // Smooth-min across neighboring cells creates glossy rounded scallop ridge crests!
          dMin = smin(dMin, sqrt(d), 0.18);
        }
      }
    }
    return clamp(dMin, 0.0, 1.35);
  }

  // Ultra-fast 2-tap analytical concave melt-cupping SDF used inside the 100-step raymarch loop
  float fastScallopCup(vec3 p) {
    float c1 = abs(n3(p * vec3(0.56, 0.64, 0.44)) * 2.0 - 1.0);
    float c2 = abs(n3(p * vec3(1.12, 1.24, 0.92) + vec3(5.3, -2.1, 3.7)) * 2.0 - 1.0);
    return 0.68 * (c1 * c1) + 0.32 * (c2 * c2);
  }

  // Sample ballistically smoothed spectrum band height (0..1) and peak-hold cap
  vec3 sampleBandData(float bandIdx) {
    float u = clamp((bandIdx + 0.5) / 64.0, 0.005, 0.995);
    vec4 b = texture(uBandTex, vec2(u, 0.5));
    // Subtle coupling with cinemaEngine's live rolling uAudioSpectrumTex for fine harmonic shimmer
    float specU = clamp(bandIdx / max(1.0, COL_PAIRS - 1.0), 0.02, 0.98);
    float specLive = texture(uAudioSpectrumTex, vec2(specU, uSpectrumHead)).r;
    float h = clamp(b.r * 0.90 + specLive * 0.12 * clamp(uEnergy, 0.0, 1.0), 0.05, 1.0);
    return vec3(h, max(h, b.g), b.b);
  }

  // Harmonic column color stratification (royal sapphire-indigo sub-bass -> glacier-cyan mids -> aurora-aqua treble)
  vec3 getColumnColor(float bandU, float yFrac) {
    vec3 subBassCol = vec3(0.18, 0.30, 1.48);  // Deep resonant royal sapphire-indigo
    vec3 midTealCol = vec3(0.04, 0.88, 1.32);  // Luminous Icelandic arctic cyan-teal
    vec3 highIceCol = vec3(0.24, 1.08, 1.36);  // Crisp high-register aurora aquamarine
    vec3 baseCol = bandU < 0.48
      ? mix(subBassCol, midTealCol, bandU / 0.48)
      : mix(midTealCol, highIceCol, (bandU - 0.48) / 0.52);

    // Rich saturated crystal prism body rising smoothly to luminous pale-aqua crown (NEVER blown-out white!)
    vec3 col = mix(baseCol * 0.58, mix(baseCol, vec3(0.92, 1.24, 1.44), 0.42), pow(clamp(yFrac, 0.0, 1.0), 1.45));

    // Seamless Top-Bar Color Tray tinting (preserves dark cavern shadows!)
    if (uTintStrength > 0.001) {
      vec3 tintLin = max(uTintColor, vec3(0.02));
      vec3 tinted = mix(col, tintLin * (0.82 + 0.68 * yFrac) * 1.28, uTintStrength * 0.85);
      col = mix(col, tinted, 0.94);
    }
    if (uStageRig > 1.5 && uStageRig < 2.5) {
      col = mix(col, col.bgr * vec3(1.12, 0.90, 1.15), 0.42);
    } else if (uStageRig > 2.5) {
      col *= 0.82;
    }
    return col;
  }

  // ============================================================================
  // ZERO-POLYGON SUBGLACIAL ICE CAVERN SDF (VAULT + SCALLOPS + SMIN STALACTITES)
  // ============================================================================
  // Returns vec2(signedDistance, stalBlend in [0..1]: 0=compressed glacier wall/vault, 1=hanging stalactite)
  vec2 mapCavern(vec3 p) {
    float cx = tunnelCenterX(p.z);
    vec3 q = vec3(p.x - cx, p.y, p.z);

    // Organic glacial nave breathing widening/narrowing down the winding tunnel
    float breathW = 7.35 + sin(p.z * 0.14) * 1.15 + cos(p.z * 0.29) * 0.48;
    float breathH = 6.15 + cos(p.z * 0.12) * 0.72 + sin(p.z * 0.25) * 0.30;

    // Asymmetric vaulted glacial cathedral arch (sweeping compressed ice ribs overhead)
    vec2 archUV = vec2(q.x / breathW, (q.y - 0.30) / breathH);
    float dVault = (1.0 - length(archUV)) * min(breathW, breathH);

    // Sculpt authentic Icelandic concave melt-cupping scallops + directional compressed flow ribs
    float scallops = fastScallopCup(p);
    float flowRibs = (fbm3(p * vec3(0.30, 0.52, 0.21)) - 0.5) * 0.88;
    float shearCrack = abs(n3(p * 1.10 + vec3(0.0, p.z * 0.12, 0.0)) - 0.5) * 0.22;
    dVault += (scallops - 0.35) * 0.82 + flowRibs + shearCrack;

    // C-infinity smooth sculptural glacial arch ribs along outer cavern walls (ZERO mod() seam artifacts!)
    float sideSign = q.x >= 0.0 ? 1.0 : -1.0;
    float ribWave = 0.5 + 0.5 * cos(p.z * 0.92 + sideSign * 0.65 + q.y * 0.18);
    float ribMask = smoothstep(2.4, 5.8, abs(q.x));
    float archRib = pow(ribWave, 2.0) * (0.85 + 0.35 * sin(q.y * 0.75 + p.z * 0.32)) * ribMask;
    dVault -= archRib;

    // Firmly anchored hanging ceiling stalactites & paired icicles (smooth-unioned via smin directly from ceiling!)
    // Strictly restricted to overhead vaulted ceiling arch (|q.x| < 0.78*breathW) -> ZERO side-wall bleed!
    float nxArch = clamp(q.x / (breathW * 0.90), -0.95, 0.95);
    float localCeilY = 0.30 + breathH * sqrt(max(0.05, 1.0 - nxArch * nxArch));

    vec2 cellSize = vec2(2.45, 2.85);
    vec2 stCoord = vec2(q.x, p.z);
    vec2 cellId = floor(stCoord / cellSize);
    vec2 cellLoc = mod(stCoord, cellSize) - 0.5 * cellSize;

    float hSeed = hash13(vec3(cellId.x, cellId.y, 17.3));
    float hSeed2 = hash13(vec3(cellId.x + 5.1, cellId.y - 3.7, 9.2));
    float centerGate = smoothstep(0.45, 2.1, abs(q.x)) * 0.65 + 0.35;
    float dropLen = (0.95 + hSeed * 1.95) * centerGate;
    vec2 jitterXZ = (vec2(hSeed, hSeed2) - 0.5) * cellSize * 0.34;
    vec2 relS = cellLoc - jitterXZ;

    // Continuous smooth flare from ceiling down to delicate needle-thin translucent tip
    float downFromCeil = localCeilY + 0.35 - q.y;
    float tipT = clamp(downFromCeil / max(0.35, dropLen), 0.0, 1.0);
    float angS = atan(relS.y, relS.x);
    float flutes = 1.0 + 0.11 * sin(angS * 5.0 + downFromCeil * 2.2 + hSeed * 6.28);
    float rootFlare = exp(-max(0.0, downFromCeil) * 1.05) * 0.16;
    float tipRadius = (0.19 * pow(1.0 - tipT, 1.32) + 0.018 + rootFlare) * flutes * (0.78 + 0.42 * hSeed2);

    float dCone = length(relS) - tipRadius;
    float dTipCap = (localCeilY - dropLen) - q.y;
    float dStal = smax(dCone, dTipCap, 0.06);

    // Secondary delicate thin needle icicle paired right beside primary stalactite
    vec2 relSub = relS - vec2(0.34 * (hSeed2 - 0.5), 0.32 * (hSeed - 0.5));
    float subLen = dropLen * (0.55 + 0.25 * hSeed2);
    float subT = clamp(downFromCeil / max(0.25, subLen), 0.0, 1.0);
    float subR = 0.095 * pow(1.0 - subT, 1.40) + 0.015;
    float dSub = smax(length(relSub) - subR, (localCeilY - subLen) - q.y, 0.04);
    dStal = smin(dStal, dSub, 0.10);

    // Keep stalactites cleanly confined to the vaulted overhead ceiling (never smearing onto outer side walls!)
    float archMask = smoothstep(breathW * 0.80, breathW * 0.54, abs(q.x));
    dStal += (1.0 - archMask) * 4.5 + smoothstep(2.5, 1.2, q.y) * 1.8;

    // Continuous geological smooth-min fusion (k = 0.38) directly into the vaulted glacier ceiling!
    float dIce = smin(dVault, dStal, 0.38);
    // Smooth continuous stalactite weight in [0..1] (ELIMINATES hard binary cutout seams completely!)
    float stalBlend = smoothstep(0.45, -0.20, dStal - dVault) * archMask * smoothstep(2.0, 3.2, q.y);

    // Organic meandering frozen shoreline ice banks flanking the central glassy meltwater stream
    float shoreMeander = 2.42 + sin(p.z * 0.29) * 0.30 + cos(p.z * 0.17 + sideSign) * 0.20 + (flowRibs * 0.42);
    float bankDist = abs(q.x) - shoreMeander;
    float fissureGroove = -exp(-pow((abs(q.x) - 3.22) * 2.4, 2.0)) * 0.07;
    float bankH = -0.34 + smoothstep(-0.42, 2.15, bankDist) * 1.18
                + (scallops - 0.35) * 0.26
                + fissureGroove;
    float dBank = q.y - bankH;
    // Fuse frozen ice shoreline smoothly with side cavern walls
    if (dBank < dIce + 0.65) {
      dIce = smin(dIce, dBank, 0.48);
      stalBlend *= smoothstep(1.2, 2.4, q.y);
    }

    // Distant backlit translucent sanctuary end-wall closing the tunnel far downrange (z ~ -41)
    float dEnd = (p.z + 41.5) + (scallops - 0.38) * 1.3;
    dIce = smin(dIce, dEnd, 1.6);

    // Lipschitz-safe multiplier guarantees ZERO contour banding or stalactite shoulder rings!
    return vec2(dIce * 0.48, clamp(stalBlend, 0.0, 1.0));
  }

  // Distance-footprint filtered surface normal (resolution-independent from 480p to 16K!)
  vec3 calcIceNormal(vec3 p, float tDist, float pixelRad) {
    float eps = max(0.0024, tDist * pixelRad * 0.72);
    vec2 k = vec2(1.0, -1.0);
    vec3 g =
      k.xyy * mapCavern(p + k.xyy * eps).x +
      k.yyx * mapCavern(p + k.yyx * eps).x +
      k.yxy * mapCavern(p + k.yxy * eps).x +
      k.xxx * mapCavern(p + k.xxx * eps).x;
    return safeNorm(g / eps);
  }

  // Authentic 3D Voronoi melt-cupping scallop + wet flow micro-normal (footprint filtered!)
  vec3 applyIceMicroNormal(vec3 p, vec3 N, float tDist, float pixelRad, out float scallopVal) {
    vec3 sp = p * vec3(0.56, 0.62, 0.46);
    scallopVal = voronoiScallops(sp);
    float fp = tDist * pixelRad;
    float fade = 1.0 - smoothstep(0.016, 0.105, fp);
    if (fade <= 0.001) return N;
    float e = max(0.036, fp * 1.3);
    vec3 gs = vec3(
      voronoiScallops(sp + vec3(e, 0.0, 0.0)) - scallopVal,
      voronoiScallops(sp + vec3(0.0, e, 0.0)) - scallopVal,
      voronoiScallops(sp + vec3(0.0, 0.0, e)) - scallopVal
    ) / e;
    float f0 = n3(p * vec3(2.8, 1.6, 2.8));
    float em = 0.028;
    vec3 gm = vec3(
      n3((p + vec3(em, 0.0, 0.0)) * vec3(2.8, 1.6, 2.8)) - f0,
      n3((p + vec3(0.0, em, 0.0)) * vec3(2.8, 1.6, 2.8)) - f0,
      n3((p + vec3(0.0, 0.0, em)) * vec3(2.8, 1.6, 2.8)) - f0
    ) / em;
    // Strong sculptural Voronoi scallop facet curvature -> unmistakable glossy glacial dimples!
    return safeNorm(N - (gs * 0.44 + gm * 0.085) * fade);
  }

  // Soft glacial cavity ambient occlusion (4 SDF taps, properly unscaled from 0.48 Lipschitz factor!)
  float calcIceAO(vec3 p, vec3 N) {
    float occ = 0.0;
    float w = 1.0;
    for (int i = 1; i <= 4; i++) {
      float h = 0.20 * float(i) * float(i);
      float d = mapCavern(p + N * h).x / 0.48;
      occ += max(0.0, h - d) * w;
      w *= 0.54;
    }
    return clamp(1.0 - 0.62 * occ, 0.16, 1.0);
  }

  // ============================================================================
  // PHYSICAL BEER-LAMBERT ICE THICKNESS PROBE (3 INTERNAL DEPTH SAMPLES!)
  // Thin stalactite tips -> pale translucent cyan-white; thick arches -> deep Cherenkov sapphire!
  // ============================================================================
  float probeIceThickness(vec3 p, vec3 probeDir) {
    float d1 = mapCavern(p + probeDir * 0.42).x;
    float d2 = mapCavern(p + probeDir * 1.25).x;
    float d3 = mapCavern(p + probeDir * 2.85).x;
    float thick = 1.15;
    thick += clamp(-d1 * 3.2, 0.0, 1.9);
    thick += clamp(-d2 * 2.8, 0.0, 3.2);
    thick += clamp(-d3 * 2.4, 0.0, 4.4);
    return thick;
  }

  // Real glacial ice Beer-Lambert wavelength-selective absorption (~2m red extinction!)
  vec3 beerLambertIce(float thicknessMeters) {
    return exp(-vec3(0.55, 0.16, 0.04) * max(0.05, thicknessMeters));
  }

  // GGX isotropic microfacet specular BRDF for glossy wet subglacial ice (F0 = 0.018)
  float ggxSpec(vec3 N, vec3 V, vec3 L, float rough) {
    vec3 H = safeNorm(V + L);
    float ndh = max(0.0, dot(N, H));
    float ndl = max(0.0, dot(N, L));
    float ndv = max(0.001, dot(N, V));
    float a = rough * rough;
    float a2 = a * a;
    float denom = ndh * ndh * (a2 - 1.0) + 1.0;
    float D = a2 / max(3.14159 * denom * denom, 1e-5);
    float k = (rough + 1.0) * (rough + 1.0) * 0.125;
    float G = (ndl / (ndl * (1.0 - k) + k)) * (ndv / (ndv * (1.0 - k) + k));
    return (D * G) / max(4.0 * ndl * ndv, 0.01);
  }

  // ============================================================================
  // REAL COLORED BOUNCE LIGHT FROM THE 40 RISING SPECTRUM COLUMNS ONTO ICE WALLS
  // Physically localized inverse-square falloff -> rich saturated reflections, ZERO washout!
  // ============================================================================
  vec3 computeColumnBounceLight(vec3 p, vec3 N, vec3 V, float rough) {
    float fIdx = (COL_START_Z - p.z) / COL_STEP_Z;
    float baseIdx = clamp(floor(fIdx + 0.5), 0.0, COL_PAIRS - 1.0);
    vec3 bounce = vec3(0.0);

    for (int o = -1; o <= 1; o++) {
      float idx = clamp(baseIdx + float(o), 0.0, COL_PAIRS - 1.0);
      float cz = COL_START_Z - idx * COL_STEP_Z;
      float cx = tunnelCenterX(cz);
      vec3 bData = sampleBandData(idx);
      float colH = 0.34 + bData.x * 4.35;
      float bandU = idx / (COL_PAIRS - 1.0);
      float colRadX = 3.22 + sin(idx * 0.45) * 0.14;

      for (int side = -1; side <= 1; side += 2) {
        vec3 colMid = vec3(cx + float(side) * colRadX, clamp(p.y, 0.18, colH), cz);
        vec3 toCol = colMid - p;
        float d2 = dot(toCol, toCol);
        float d = sqrt(d2 + 1e-4);
        vec3 L = toCol / d;
        float att = 1.0 / (1.0 + d2 * 0.52);
        float ndl = max(0.0, dot(N, L));
        float sp = ggxSpec(N, V, L, rough) * 0.18;
        vec3 cCol = getColumnColor(bandU, clamp(colMid.y / max(0.35, colH), 0.0, 1.0));
        float power = 0.10 + bData.x * 0.46 + uEnergy * 0.12;
        bounce += cCol * att * (ndl * 0.50 + sp) * power;
      }
    }
    return bounce;
  }

  // ============================================================================
  // PHYSICALLY BASED ICELANDIC BLUE-ICE SHADING (ASH STRATA + BEER-LAMBERT SSS)
  // Smooth stalactite root continuity -> ZERO cutout patches!
  // ============================================================================
  vec3 shadeIceSurface(vec3 p, vec3 Ngeom, vec3 V, float tDist, float stalBlend, float pixelRad) {
    float scallopVal = 0.5;
    vec3 N = applyIceMicroNormal(p, Ngeom, tDist, pixelRad, scallopVal);
    float ao = calcIceAO(p, Ngeom);

    // 1. Physical Beer-Lambert optical thickness (thick arches ~6-10m -> deep sapphire; thin tips ~0.7-1.6m -> pale cyan!)
    vec3 skyBackDir = safeNorm(vec3(0.06, 0.90, -0.42));
    float dThick = probeIceThickness(p, skyBackDir);

    // Scallop ridge crests are physically thinner -> translucent backlit glacial cyan edges!
    float ridgeThin = smoothstep(0.46, 0.92, scallopVal);
    dThick *= (1.0 - ridgeThin * 0.34);

    // Smooth continuous thinning ONLY down the stalactite shaft toward the needle tip!
    // Root at ceiling seamlessly matches the exact deep sapphire glacier vault color!
    float stalTipGrad = smoothstep(6.2, 2.8, p.y);
    float stalThinFactor = stalBlend * (0.25 + 0.75 * stalTipGrad);
    dThick = mix(dThick, max(0.65, dThick * 0.28), stalThinFactor);

    vec3 iceTrans = beerLambertIce(dThick * 1.15);
    vec3 deepScatter = beerLambertIce(dThick * 2.15);

    // 2. Authentic Icelandic Vatnajökull trapped dark charcoal volcanic ash strata!
    float warp = fbm3(p * vec3(0.26, 0.34, 0.22)) * 3.8;
    float strataCoord = p.y * 1.25 + p.z * 0.17 + p.x * 0.22 + warp;
    float ashVein1 = pow(max(0.0, 1.0 - abs(sin(strataCoord))), 7.5);
    float ashVein2 = pow(max(0.0, 1.0 - abs(sin(strataCoord * 2.25 + 1.3))), 11.0) * 0.72;
    float ashVein3 = pow(max(0.0, 1.0 - abs(sin(strataCoord * 4.4 - 0.8))), 14.0) * 0.45;
    float ashNoise = smoothstep(0.22, 0.74, fbm3(p * 2.1));
    // Smoothly fade ash ribbons down newly refrozen icicle tips while keeping rich strata on walls & ceiling roots!
    float wallMask = mix(1.0, 0.14, stalThinFactor);
    float ashMask = clamp((ashVein1 + ashVein2 + ashVein3) * ashNoise * wallMask, 0.0, 0.92);

    // 3. Glacial overhead skylight crevasse shafts penetrating the compressed ice ceiling
    float skyCrevasse = smoothstep(1.2, 6.8, p.y) * (0.38 + 0.62 * sin(p.z * 0.19 + 0.8) * sin(p.z * 0.19 + 0.8));
    float distGlow = exp(-max(0.0, (p.z + 36.0) * 0.095));

    vec3 skylightCol = vec3(0.17, 0.35, 0.58) * (0.30 + skyCrevasse * 0.72 + distGlow * 0.64);
    // Deep compressed Cherenkov-sapphire mass + luminous thin-ice Beer-Lambert transmission
    vec3 iceBody = skylightCol * iceTrans * (0.18 + 0.82 * ao)
                 + vec3(0.008, 0.062, 0.215) * deepScatter * (0.28 + 0.72 * ao);

    // Translucent pale-cyan rim glow along thin concave scallop ridge crests & icicle tips
    iceBody += vec3(0.065, 0.25, 0.42) * iceTrans * ridgeThin * 0.30 * ao;
    iceBody += vec3(0.11, 0.38, 0.60) * iceTrans * stalBlend * stalTipGrad * 0.34;

    // Internal frozen air-bubble veins & crystalline micro-fractures
    float fracture = smoothstep(0.73, 0.92, fbm3(p * 3.4 + vec3(0.0, p.z * 0.3, 0.0)));
    iceBody += vec3(0.12, 0.38, 0.62) * iceTrans * fracture * 0.24;

    // Blend dark volcanic basaltic ash ribbons into compressed ice (authentic tonal contrast!)
    vec3 ashCol = vec3(0.0025, 0.0045, 0.0085) * (0.35 + 0.65 * ao);
    iceBody = mix(iceBody, ashCol, ashMask * 0.88);

    // 4. Wet Ice Dielectric Fresnel (F0 = 0.018) & crisp GGX specular glints (roughness 0.07..0.20)
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = 0.018 + 0.982 * pow(1.0 - ndv, 4.8);
    float wetRough = mix(0.072, 0.22, ashMask * 0.72 + (1.0 - ao) * 0.28);

    vec3 keySkyDir = safeNorm(vec3(-0.24, 0.86, 0.45));
    vec3 backCrevDir = safeNorm(vec3(0.14, 0.48, -0.86));
    float specSky = ggxSpec(N, V, keySkyDir, wetRough) * (0.14 + 0.28 * skyCrevasse);
    float specBack = ggxSpec(N, V, backCrevDir, wetRough * 1.15) * (0.18 + 0.36 * distGlow);

    vec3 col = iceBody;
    col += vec3(0.42, 0.72, 0.98) * (specSky + specBack) * (1.0 - ashMask * 0.72);
    col += vec3(0.07, 0.26, 0.48) * fresnel * (0.35 + 0.45 * iceTrans.b) * (1.0 - ashMask * 0.62);

    // 5. Real colored bounce light cast onto surrounding scalloped ice & stalactites from the 40 rising columns!
    vec3 colBounce = computeColumnBounceLight(p, N, V, wetRough);
    col += colBounce * mix(iceTrans * 0.72 + vec3(0.18), vec3(0.05), ashMask * 0.78);

    // 6. Atmospheric deep glacial sapphire mist dissolving smoothly into backlit sanctuary depth
    vec3 mistCol = mix(vec3(0.004, 0.020, 0.056), vec3(0.022, 0.112, 0.238), distGlow * 0.75);
    if (uTintStrength > 0.001) {
      mistCol = mix(mistCol, mistCol * (0.65 + uTintColor * 0.65), uTintStrength * 0.35);
    }
    float fogF = 1.0 - exp(-tDist * 0.028);
    col = mix(col, mistCol, clamp(fogF, 0.0, 0.86));
    return col;
  }

  // ============================================================================
  // VOLUMETRIC RAY-INTEGRATION OF THE 40 RISING HARMONIC SPECTRUM COLUMNS
  // Substantial faceted ice-crystal prisms + razor-crisp diamond chevron caps!
  // ============================================================================
  vec3 integrateSpectrumColumns(vec3 ro, vec3 rd, float maxDist) {
    vec3 accum = vec3(0.0);

    for (int i = 0; i < 20; i++) {
      float fi = float(i);
      float cz = COL_START_Z - fi * COL_STEP_Z;
      float invZ = abs(rd.z) > 1e-4 ? (1.0 / rd.z) : 1e4;
      float tPlane = (cz - ro.z) * invZ;
      if (tPlane < 0.2 || tPlane > maxDist + 1.0) continue;

      float cx = tunnelCenterX(cz);
      vec3 bData = sampleBandData(fi);
      float hNorm = bData.x;
      float pNorm = bData.y;
      // Dramatic height range: serene low 0.35-0.80m when silent -> soaring 1.2-4.6m on Demo Tone!
      float colH = 0.28 + pow(hNorm, 1.05) * 4.45;
      float peakY = 0.28 + pow(pNorm, 1.05) * 4.45 + 0.14;
      float bandU = fi / (COL_PAIRS - 1.0);
      float colRadX = 3.22 + sin(fi * 0.45) * 0.14;

      for (int side = -1; side <= 1; side += 2) {
        vec2 cXZ = vec2(cx + float(side) * colRadX, cz);

        // Exact 2D closest approach of ray (ro.xz + t * rd.xz) to vertical column axis cXZ
        vec2 dRo = ro.xz - cXZ;
        float rdXZ2 = dot(rd.xz, rd.xz);
        float tNear = rdXZ2 > 1e-5 ? clamp(-dot(dRo, rd.xz) / rdXZ2, 0.15, maxDist) : tPlane;
        if (tNear >= maxDist) continue;

        vec3 pHit = ro + rd * tNear;
        vec2 relXZ = pHit.xz - cXZ;
        float radialDist = length(relXZ);

        // Tight spatial reject keeps crisp dark sapphire separation between adjacent columns!
        if (radialDist > 0.78 || pHit.y < -0.10 || pHit.y > peakY + 0.45) continue;

        // Substantial faceted hexagonal crystal prism monolith (NO skinny toothpicks!)
        float ang = atan(relXZ.y, relXZ.x);
        float hexFacet = 0.88 + 0.12 * cos(ang * 6.0 + fi * 0.65);
        float coreRad = (0.165 + 0.032 * hNorm) * hexFacet;

        float yFrac = clamp(pHit.y / max(0.25, colH), 0.0, 1.0);
        // Clean architectural obelisk taper (wide solid crystal base -> crisp faceted pyramid crown)
        float taper = mix(1.0, 0.58, pow(yFrac, 2.4));
        float rEff = radialDist / max(0.02, coreRad * taper);

        // Sharp-edged architectural crystal bar profile (high-order super-gaussian edge!)
        float verticalMask = smoothstep(-0.04, 0.06, pHit.y) * smoothstep(colH + 0.05, colH - 0.07, pHit.y);
        float crystalBody = exp(-pow(rEff, 3.2) * 1.45) * verticalMask;
        // Crystalline faceted Fresnel rim bevel catching light along outer edges of the prism
        float edgeBevel = exp(-pow((rEff - 0.82) * 4.5, 2.0)) * verticalMask;
        float innerCore = exp(-rEff * rEff * 5.2) * verticalMask;
        float outerHalo = exp(-radialDist * radialDist * 9.5)
                        * smoothstep(-0.06, 0.10, pHit.y)
                        * smoothstep(colH + 0.28, colH * 0.35, pHit.y);

        // Crisp ascending harmonic strata bands traveling smoothly up inside each glowing crystal bar!
        float strataWave = 0.82 + 0.18 * sin(pHit.y * 8.5 - uSimTime * (3.8 + uEnergy * 3.0) + fi * 0.9);
        float facetRibs = 0.82 + 0.28 * pow(0.5 + 0.5 * cos(ang * 6.0 + 0.35), 2.5);

        // RAZOR-CRISP FACETED CRYSTAL DIAMOND CROWN CAP (diamond L1 prism — ZERO blurry pills!)
        float dyPeak = abs(pHit.y - peakY) * 14.5;
        float dxPeak = radialDist / max(0.02, coreRad * 0.72);
        float diamondD = dxPeak * 1.15 + dyPeak;
        float peakCap = exp(-pow(diamondD, 3.2) * 1.35) * smoothstep(0.14, 0.40, pNorm);

        // Distance atmospheric attenuation matching cavern ice mist
        float depthAtt = exp(-tNear * 0.026);

        vec3 colCol = getColumnColor(bandU, yFrac);
        float energyBoost = 0.32 + hNorm * 0.78 + uEnergy * 0.22;
        vec3 shaftLight = colCol * (crystalBody * 0.72 * strataWave * facetRibs + outerHalo * 0.14) * energyBoost
                        + mix(colCol, vec3(0.95, 1.32, 1.55), 0.45) * (edgeBevel * 0.42 + innerCore * 0.28) * energyBoost;
        // Crisp jewel-like faceted diamond crown sparkle (saturated arctic-aqua, ZERO blown-out pill!)
        vec3 capLight = mix(colCol, vec3(0.92, 1.32, 1.52), 0.46) * peakCap * (0.64 + pNorm * 0.48);

        // Recessed glowing shoreline fissure ember right where each crystal bar rises from the ice
        float baseGlow = exp(-(radialDist * radialDist * 10.0 + pHit.y * pHit.y * 22.0)) * (0.24 + hNorm * 0.62);
        vec3 fissureLight = colCol * baseGlow * 0.40;

        accum += (shaftLight + capLight + fissureLight) * depthAtt;
      }
    }
    return accum;
  }

  // Gently rippled subglacial meltwater floor micro-normal (y = 0.0)
  vec3 getMeltwaterNormal(vec2 xz, float tDist) {
    float fade = exp(-tDist * 0.036);
    float t = uSimTime;
    float w1 = sin(xz.x * 2.6 + xz.y * 1.25 - t * 1.35);
    float w2 = cos(xz.x * 1.75 - xz.y * 2.95 + t * 1.05);
    float w3 = sin(xz.x * 5.4 + xz.y * 4.6 - t * 2.15) * 0.38;
    float amp = (0.011 + uBass * 0.009 + uEnergy * 0.005) * fade;
    vec3 n = vec3(
      (w1 * 0.55 + w2 * 0.35 + w3) * amp,
      1.0,
      (w2 * 0.55 - w1 * 0.35 + w3) * amp
    );
    return safeNorm(n);
  }

  // Raymarch helper for both primary and meltwater-reflected rays (3-step bisection + grazing-hit guard!)
  bool traceCavern(vec3 ro, vec3 rd, float tStart, float tMax, int maxSteps, float pixelRad, out float outT, out float outMat) {
    float t = tStart;
    float tPrev = tStart;
    float bestD = 1e5;
    float bestT = tMax;
    float bestMat = 0.0;
    outMat = 0.0;

    for (int i = 0; i < 120; i++) {
      if (i >= maxSteps) break;
      vec3 p = ro + rd * t;
      vec2 res = mapCavern(p);
      if (res.x < bestD) {
        bestD = res.x;
        bestT = t;
        bestMat = res.y;
      }
      float eps = max(0.0026, t * pixelRad * 0.45);
      if (res.x < eps) {
        float lo = tPrev;
        float hi = t;
        outMat = res.y;
        for (int b = 0; b < 3; b++) {
          float mid = 0.5 * (lo + hi);
          vec2 rm = mapCavern(ro + rd * mid);
          if (rm.x < eps) {
            hi = mid;
            outMat = rm.y;
          } else {
            lo = mid;
          }
        }
        outT = hi;
        return true;
      }
      tPrev = t;
      t += max(res.x, eps * 0.65);
      if (t > tMax) break;
    }

    // Grazing-angle safety snap eliminates dark cutout seams along distant stalactites & shoreline banks!
    if (bestD < 0.085 && bestT < tMax - 0.15) {
      outT = bestT;
      outMat = bestMat;
      return true;
    }
    outT = tMax;
    return false;
  }

  void main() {
    vec2 res = max(uResolution, vec2(1.0));
    vec2 ndc = vUv * 2.0 - 1.0;
    float aspect = res.x / res.y;

    vec3 ro = uCamPos;
    vec3 forward = safeNorm(uCamTarget - ro);
    vec3 right = safeNorm(cross(forward, vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(right, forward);
    vec3 rd = safeNorm(forward + (right * (ndc.x * aspect) + up * ndc.y) * uTanHalfFov);

    float pixelRad = (2.0 * uTanHalfFov) / max(res.y, 480.0);

    // 1. Intersect primary ray with glassy subglacial meltwater plane (y = 0.0)
    float tWater = (rd.y < -1e-4 && ro.y > 0.0) ? (-ro.y / rd.y) : 1e5;
    float maxSolidT = min(44.0, tWater > 0.05 ? tWater + 0.01 : 44.0);

    // 2. Raymarch primary ray into vaulted blue-ice cavern + smin-anchored stalactites
    float tHit;
    float matHit;
    bool hitIce = traceCavern(ro, rd, 0.15, maxSolidT, int(uPrimarySteps), pixelRad, tHit, matHit);

    // Smooth atmospheric sanctuary depth fallback matching far mist color
    vec3 farMistCol = vec3(0.018, 0.095, 0.215);
    vec3 col = farMistCol;
    float finalDist = maxSolidT;

    bool hitWater = (!hitIce && tWater > 0.05 && tWater < 44.0);

    if (hitWater) {
      // ========================================================================
      // OBSIDIAN-SAPPHIRE SUBGLACIAL MELTWATER FLOOR WITH TRUE RAYTRACED REFLECTION!
      // ========================================================================
      finalDist = tWater;
      vec3 wp = ro + rd * tWater;
      vec3 Nw = getMeltwaterNormal(wp.xz, tWater);
      vec3 V = -rd;
      vec3 reflDir = reflect(rd, Nw);
      if (reflDir.y < 0.015) reflDir.y = abs(reflDir.y) + 0.015;
      reflDir = safeNorm(reflDir);

      // Trace secondary reflected ray straight back into the vaulted blue-ice arch & stalactites!
      float tRefl;
      float matRefl;
      bool hitRefl = traceCavern(wp + vec3(0.0, 0.025, 0.0), reflDir, 0.08, 38.0, int(uReflectSteps), pixelRad * 1.45, tRefl, matRefl);
      vec3 reflCol = farMistCol;
      if (hitRefl) {
        vec3 rp = wp + reflDir * tRefl;
        vec3 rN = calcIceNormal(rp, tRefl, pixelRad * 1.45);
        reflCol = shadeIceSurface(rp, rN, -reflDir, tRefl, matRefl, pixelRad * 1.45);
      }

      // Add live reflected volumetric harmonic spectrum columns directly into the meltwater mirror!
      vec3 reflColsLight = integrateSpectrumColumns(wp + vec3(0.0, 0.02, 0.0), reflDir, hitRefl ? tRefl : 38.0);
      reflCol += reflColsLight * 0.88;

      // Deep dark glacial meltwater absorption + crisp physical Fresnel mirror reflectivity
      float ndvW = clamp(dot(Nw, V), 0.0, 1.0);
      float fresW = 0.025 + 0.975 * pow(1.0 - ndvW, 3.8);
      vec3 waterBed = vec3(0.002, 0.009, 0.024) * (0.72 + 0.28 * n3(vec3(wp.xz * 0.85, 0.5)));
      float cxW = tunnelCenterX(wp.z);
      float shoreBand = smoothstep(1.85, 2.85, abs(wp.x - cxW));
      waterBed += vec3(0.006, 0.026, 0.064) * shoreBand;

      col = mix(waterBed, reflCol, clamp(0.26 + fresW * 0.68, 0.0, 0.93));

      // Subtle mist attenuation across far meltwater channel
      float fogW = 1.0 - exp(-tWater * 0.025);
      col = mix(col, farMistCol * 0.72, clamp(fogW, 0.0, 0.82));
    } else if (hitIce) {
      finalDist = tHit;
      vec3 p = ro + rd * tHit;
      vec3 Ngeom = calcIceNormal(p, tHit, pixelRad);
      col = shadeIceSurface(p, Ngeom, -rd, tHit, matHit, pixelRad);
    }

    // 3. Integrate the 40 Rising Volumetric Harmonic Spectrum Columns in front of solid ice/water!
    vec3 volColumns = integrateSpectrumColumns(ro, rd, finalDist);
    col += volColumns;

    // 4. Diagonal backlit glacial crevasse skylight shafts descending into far ice sanctuary
    vec3 farP = ro + rd * min(finalDist * 0.78, 28.0);
    float farCx = tunnelCenterX(farP.z);
    float diagBeam = exp(-pow(((farP.x - farCx) - (farP.y - 2.2) * 0.32) * 0.42, 2.0));
    float shaft = diagBeam * smoothstep(0.0, 5.4, farP.y) * smoothstep(-10.0, -28.0, farP.z);
    col += vec3(0.032, 0.135, 0.255) * shaft * (0.55 + uEnergy * 0.30);

    // Delicate subglacial ice-crystal motes suspended in the cold cavern air
    vec3 dustP = (ro + rd * min(finalDist * 0.55, 11.5)) * 2.9 + vec3(0.0, -uSimTime * 0.08, 0.0);
    float dust = pow(max(0.0, n3(dustP) * n3(dustP * 2.4 + 3.7)), 14.0);
    col += vec3(0.22, 0.58, 0.88) * dust * (0.35 + uEnergy * 0.35);

    // Hard NaN/Inf guard
    col = max(col, vec3(0.0));
    if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
    outColor = vec4(col, 1.0);
  }
`;
function buildSubglacialCavernScene(scene, library, options = {}) {
const { qualityTier = 0, isSoftwareGl = false } = options || {};
const disposables = [];
const track = (obj) => { disposables.push(obj); return obj; };
scene.background = new THREE.Color(0x020a18);
scene.fog = null;
const noiseTex = track(createIceNoiseLUT(256));
const bandDataBytes = new Uint8Array(64 * 4);
for (let i = 0; i < 64; i++) {
bandDataBytes[i * 4] = 36;
bandDataBytes[i * 4 + 1] = 42;
bandDataBytes[i * 4 + 2] = 0;
bandDataBytes[i * 4 + 3] = 255;
}
const bandTex = track(new THREE.DataTexture(bandDataBytes, 64, 1, THREE.RGBAFormat));
bandTex.wrapS = THREE.ClampToEdgeWrapping;
bandTex.wrapT = THREE.ClampToEdgeWrapping;
bandTex.magFilter = THREE.LinearFilter;
bandTex.minFilter = THREE.LinearFilter;
bandTex.generateMipmaps = false;
bandTex.needsUpdate = true;
const fallbackSpecTex = track(new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat));
fallbackSpecTex.needsUpdate = true;
const smoothBuf = new Float32Array(SUBGLACIAL_BAND_COUNT);
const peakBuf = new Float32Array(SUBGLACIAL_BAND_COUNT);
smoothBuf.fill(0.14);
peakBuf.fill(0.16);
let activeBudget = getSubglacialRaymarchBudget(qualityTier, isSoftwareGl);
let lastResolutionW = 1600;
let lastResolutionH = 1200;
let lastBandStats = { meanHeight: 0.14, maxHeight: 0.18, maxDelta: 0.0 };
const triGeo = track(new THREE.BufferGeometry());
triGeo.setAttribute(
'position',
new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)
);
const uniforms = {
uNoiseTex: { value: noiseTex },
uBandTex: { value: bandTex },
uAudioSpectrumTex: { value: options.audioTextures?.spectrumTex || fallbackSpecTex },
uSpectrumHead: { value: 0.0 },
uResolution: { value: new THREE.Vector2(1600, 1200) },
uTime: { value: 2.6 },
uSimTime: { value: 2.6 },
uEnergy: { value: 0.0 },
uBass: { value: 0.0 },
uMid: { value: 0.0 },
uHigh: { value: 0.0 },
uIncand: { value: 0.25 },
uStageRig: { value: 0.0 },
uCamPos: { value: new THREE.Vector3(0.0, 1.85, 3.0) },
uCamTarget: { value: new THREE.Vector3(0.0, 1.80, -15.5) },
uTanHalfFov: { value: Math.tan((45 * Math.PI) / 360) },
uTintColor: { value: new THREE.Color(0xffffff) },
uTintStrength: { value: 0.0 },
uPrimarySteps: { value: activeBudget.primarySteps },
uReflectSteps: { value: activeBudget.reflectSteps },
uVolSteps: { value: activeBudget.volSteps },
};
const mat = track(new THREE.ShaderMaterial({
glslVersion: THREE.GLSL3,
uniforms,
vertexShader: SUBGLACIAL_VERT,
fragmentShader: SUBGLACIAL_FRAG,
depthTest: false,
depthWrite: false,
toneMapped: false,
}));
const mesh = new THREE.Mesh(triGeo, mat);
mesh.frustumCulled = false;
mesh.renderOrder = 0;
scene.add(mesh);
const _lookTarget = new THREE.Vector3();
const uploadBandTex = (energyVal) => {
const surgeByte = Math.round(clampVal(energyVal, 0, 1) * 255);
for (let i = 0; i < SUBGLACIAL_BAND_COUNT; i++) {
const o = i * 4;
bandDataBytes[o] = Math.round(clampVal(smoothBuf[i], 0, 1) * 255);
bandDataBytes[o + 1] = Math.round(clampVal(peakBuf[i], 0, 1) * 255);
bandDataBytes[o + 2] = surgeByte;
bandDataBytes[o + 3] = 255;
}
bandTex.needsUpdate = true;
};
return {
scaleTier: SCALE_TIERS.TIER_2_FLUID,
vFovDeg: 46,
initialTime: 2.6,
exposure: 0.96,
chromatic: 0.0007,
vignette: 0.26,
grain: 0.011,
anamorphic: 0.10,
anamorphicTint: 0x52dcff,
bloom: { threshold: 1.48, strength: 0.24, radius: 0.28 },
cameraConfig: {
baseDist: 14.0,
heroHalfWidth: 9.5,
margin: 1.08,
minFactor: 0.90,
maxFactor: 1.30,
},
getSceneMetrics() {
return {
pipeline: 'zero-polygon-glsl3-raymarch',
polygonMeshes: 0,
spectrumColumns: SUBGLACIAL_BAND_COUNT * 2,
meanColumnHeight: Number(lastBandStats.meanHeight.toFixed(4)),
maxColumnHeight: Number(lastBandStats.maxHeight.toFixed(4)),
maxBandDelta: Number(lastBandStats.maxDelta.toFixed(4)),
primarySteps: activeBudget.primarySteps,
reflectSteps: activeBudget.reflectSteps,
volSteps: activeBudget.volSteps,
sssProbes: activeBudget.sssProbes,
resolution: [lastResolutionW, lastResolutionH],
};
},
warmup(_rendererRef, steps = 24, audioData = null, opts = {}) {
const inferredEnergy = audioData ? clampVal(audioData.energy ?? audioData.rms ?? 0, 0, 1.2) : 0;
const bState = opts.ballistics || {
energy: inferredEnergy,
bass: audioData ? clampVal(audioData.bass ?? inferredEnergy, 0, 1.2) : 0,
mid: audioData ? clampVal(audioData.mid ?? inferredEnergy, 0, 1.2) : 0,
high: audioData ? clampVal(audioData.high ?? inferredEnergy, 0, 1.2) : 0,
idleBlend: inferredEnergy < 0.04 ? 1.0 : 0.0,
simTime: 2.6,
};
const count = Math.max(4, Math.min(48, Math.round(steps)));
for (let s = 0; s < count; s++) {
lastBandStats = updateSubglacialSpectrumBands({
smoothBuf,
peakBuf,
audioData,
ballistics: bState,
dt: 1 / 48,
simTime: (bState.simTime || 2.6) + s * (1 / 48),
});
}
uploadBandTex(bState.energy || 0);
},
update({
ballistics: b,
camera,
yaw = 0,
pitch = 0,
aspect = 16 / 9,
dt = 1 / 60,
stageRig = 0,
audioData = null,
audioTextures = null,
qualityTier: qTier = 0,
colorTintHex = null,
colorTintStrength = 0,
resolutionWidth = 1600,
resolutionHeight = 1200,
}) {
const t = b.simTime;
lastResolutionW = Math.max(1, Math.round(resolutionWidth || 1600));
lastResolutionH = Math.max(1, Math.round(resolutionHeight || 1200));
activeBudget = getSubglacialRaymarchBudget(qTier, isSoftwareGl);
uniforms.uPrimarySteps.value = activeBudget.primarySteps;
uniforms.uReflectSteps.value = activeBudget.reflectSteps;
uniforms.uVolSteps.value = activeBudget.volSteps;
uniforms.uResolution.value.set(lastResolutionW, lastResolutionH);
if (audioTextures?.spectrumTex) {
uniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
uniforms.uSpectrumHead.value = audioTextures.spectrumHead ?? 0.0;
}
lastBandStats = updateSubglacialSpectrumBands({
smoothBuf,
peakBuf,
audioData,
ballistics: b,
dt,
simTime: t,
});
uploadBandTex(b.energy || 0);
uniforms.uTime.value = b.time;
uniforms.uSimTime.value = t;
uniforms.uEnergy.value = b.energy;
uniforms.uBass.value = b.bass;
uniforms.uMid.value = b.mid;
uniforms.uHigh.value = b.high;
uniforms.uIncand.value = b.incandescence;
uniforms.uStageRig.value = Number(stageRig) || 0;
if (colorTintHex && colorTintStrength > 0.001) {
uniforms.uTintColor.value.set(colorTintHex);
uniforms.uTintStrength.value = clampVal(colorTintStrength, 0, 1);
} else {
uniforms.uTintColor.value.setRGB(1, 1, 1);
uniforms.uTintStrength.value = 0.0;
}
const camFrame = computeSubglacialCamera(aspect);
if (Math.abs(camera.fov - camFrame.vFovDeg) > 0.05) {
camera.fov = camFrame.vFovDeg;
camera.updateProjectionMatrix();
}
const camZ = camFrame.posZ + Math.sin(b.slowTime * 0.14) * 0.48;
const baseCx = getSubglacialTunnelCenterX(camZ);
const camX = baseCx + Math.sin(b.slowTime * 0.18) * 0.55 + yaw * 2.2;
const camY = Math.max(0.65, camFrame.posY + Math.cos(b.slowTime * 0.16) * 0.14 + pitch * 1.15);
const lookCx = getSubglacialTunnelCenterX(camFrame.lookZ);
camera.position.set(camX, camY, camZ);
_lookTarget.set(lookCx + yaw * 1.6, camFrame.lookY + pitch * 0.9, camFrame.lookZ);
camera.lookAt(_lookTarget);
uniforms.uCamPos.value.copy(camera.position);
uniforms.uCamTarget.value.copy(_lookTarget);
uniforms.uTanHalfFov.value = Math.tan((camera.fov * Math.PI) / 360);
return null;
},
dispose() {
disposables.forEach((d) => d.dispose?.());
},
};
}

return { SUBGLACIAL_BAND_COUNT, getSubglacialTunnelCenterX, computeSubglacialCeilingHeight, updateSubglacialSpectrumBands, computeSubglacialCamera, getSubglacialRaymarchBudget, buildSubglacialCavernScene };
})();
if(!__mods["cinema-hydrothermal-vents.js"])__mods["cinema-hydrothermal-vents.js"]=(function(){
const THREE = __mods["../../node_modules/three/build/three.module.js"];
const { SCALE_TIERS } = __mods["audio-ballistics.js"];
const { NavierStokesSolver } = __mods["fluid-solver.js"];
const HYDROTHERMAL_CHIMNEYS = Object.freeze([
Object.freeze({ id: 0, x: -1.65, z: -4.85, height: 4.95, baseRadius: 1.52, topRadius: 0.36, seed: 1.35, domainX: 0.44 }),
Object.freeze({ id: 1, x: 2.35, z: -5.95, height: 5.55, baseRadius: 1.66, topRadius: 0.40, seed: 3.10, domainX: 0.58 }),
Object.freeze({ id: 2, x: -5.85, z: -6.35, height: 4.35, baseRadius: 1.44, topRadius: 0.34, seed: 5.25, domainX: 0.28 }),
Object.freeze({ id: 3, x: 6.45, z: -6.75, height: 4.65, baseRadius: 1.48, topRadius: 0.35, seed: 7.40, domainX: 0.74 }),
Object.freeze({ id: 4, x: -10.45, z: -8.90, height: 5.20, baseRadius: 1.70, topRadius: 0.38, seed: 9.15, domainX: 0.14 }),
]);
function clampVal(v, lo, hi) {
if (!Number.isFinite(v)) return lo;
return v < lo ? lo : (v > hi ? hi : v);
}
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
function getAbyssTerrainHeight(x, z) {
const riftCenter = Math.sin(z * 0.085) * 2.15;
const distRift = Math.abs(x - riftCenter);
const valleyWalls = Math.min(4.85, Math.pow(distRift * 0.145, 1.62) * 3.95);
const crags = Math.sin(x * 0.36 + z * 0.26) * 0.46
+ Math.cos(x * 0.68 - z * 0.52) * 0.24
+ Math.sin(x * 1.28 + z * 1.12) * 0.12;
const fissureCut = -Math.exp(-distRift * distRift * 0.36) * 0.58;
return -3.20 + valleyWalls + crags + fissureCut;
}
function getSeafloorAndVentHeight(x, z, chimneys = HYDROTHERMAL_CHIMNEYS) {
let h = getAbyssTerrainHeight(x, z);
for (let i = 0; i < chimneys.length; i++) {
const ch = chimneys[i];
const baseY = ch.baseY ?? (getAbyssTerrainHeight(ch.x, ch.z) - 0.35);
const dx = x - ch.x;
const dz = z - ch.z;
const r = Math.hypot(dx, dz);
const maxEnvelopeR = (ch.baseRadius || ch.radius || 1.55) * 1.28;
if (r < maxEnvelopeR) {
const frac = Math.max(0, 1.0 - r / maxEnvelopeR);
const topY = baseY + (ch.height || 4.8) + 0.28;
const towerH = baseY + (topY - baseY) * Math.pow(frac, 0.55);
if (towerH > h) h = towerH;
}
}
return h;
}
function enforceJellyfishClearance(
x,
rawY,
z,
chimneys = HYDROTHERMAL_CHIMNEYS,
minTerrainClearance = 1.85,
bellRadius = 0.72
) {
const effectiveClearance = Math.max(minTerrainClearance, bellRadius * 1.85);
let safeX = Number.isFinite(x) ? x : 0;
let safeZ = Number.isFinite(z) ? z : -2.5;
let safeY = Number.isFinite(rawY) ? rawY : 1.5;
for (let pass = 0; pass < 2; pass++) {
for (let i = 0; i < chimneys.length; i++) {
const ch = chimneys[i];
const baseR = ch.baseRadius || ch.radius || 1.55;
const baseY = ch.baseY ?? (getAbyssTerrainHeight(ch.x, ch.z) - 0.35);
const chTop = baseY + (ch.height || 4.8);
const dx = safeX - ch.x;
const dz = safeZ - ch.z;
const horizDist = Math.hypot(dx, dz);
const keepOutRad = baseR * 1.25 + bellRadius * 1.85;
if (horizDist < keepOutRad) {
if (safeY < chTop + effectiveClearance) {
if (horizDist > 0.01) {
const push = (keepOutRad - horizDist) * 1.08;
safeX += (dx / horizDist) * push;
safeZ += (dz / horizDist) * push;
} else {
safeX += keepOutRad;
}
}
}
}
}
const origFloor = getAbyssTerrainHeight(x, z);
const finalTerrain = getAbyssTerrainHeight(safeX, safeZ);
const finalObstacle = getSeafloorAndVentHeight(safeX, safeZ, chimneys);
safeY = Math.max(
safeY,
origFloor + effectiveClearance,
finalTerrain + effectiveClearance,
finalObstacle + effectiveClearance
);
return {
x: safeX,
y: safeY,
z: safeZ,
terrainY: finalTerrain,
obstacleY: finalObstacle,
clearance: safeY - finalObstacle,
terrainClearance: safeY - finalTerrain,
};
}
function computeJellyfishLifecycleAlpha(simTime, phase = 0, cycleSeconds = 26.0, fogFade = 1.0) {
const period = Math.max(12.0, Number(cycleSeconds) || 26.0);
const tCycle = (((Number(simTime) || 0) + (Number(phase) || 0) * 3.7) % period + period) % period;
const fadeDur = 3.6;
let env = 1.0;
if (tCycle < fadeDur) {
const u = tCycle / fadeDur;
env = 0.24 + 0.76 * (0.5 - 0.5 * Math.cos(u * Math.PI));
} else if (tCycle > period - fadeDur) {
const u = (period - tCycle) / fadeDur;
env = 0.24 + 0.76 * (0.5 - 0.5 * Math.cos(u * Math.PI));
}
const breath = 0.90 + 0.10 * Math.sin((Number(simTime) || 0) * 0.42 + (Number(phase) || 0) * 1.9);
return clampVal(env * breath * clampVal(fogFade, 0, 1), 0.0, 1.0);
}
function computeUltrawideAbyssCamera(aspect = 16 / 9) {
const a = clampVal(Number(aspect) || 16 / 9, 0.75, 4.2);
const wideT = clampVal((a - 1.333) / (3.556 - 1.333), 0.0, 1.0);
return {
vFovDeg: 43.0 - wideT * 7.5,
posY: 0.95 - wideT * 0.28,
posZ: 11.4 - wideT * 2.15,
lookY: 0.05 - wideT * 0.18,
lookZ: -5.4,
};
}
function computeHydrothermalAudioDrive(ballistics = {}, stageRig = 0, ballisticsMode = 'precision') {
const rig = Number(stageRig) || 0;
const modeGain = ballisticsMode === 'club' ? 1.18 : ballisticsMode === 'chill' ? 0.86 : 1.0;
const subBass = clampVal(ballistics.subBass ?? ballistics.bass ?? 0, 0, 1.5);
const bass = clampVal(ballistics.bass ?? subBass, 0, 1.5);
const mid = clampVal(ballistics.mid ?? 0, 0, 1.5);
const high = clampVal(ballistics.high ?? 0, 0, 1.5);
const energy = clampVal(ballistics.energy ?? (bass * 0.55 + mid * 0.30 + high * 0.15), 0, 1.5);
const flux = clampVal(ballistics.spectralFlux ?? 0, 0, 1.5);
const incand = clampVal(ballistics.incandescence ?? (0.20 + subBass * 0.45 + energy * 0.35), 0, 1.5);
const buoyancy = clampVal((0.58 + subBass * 0.56 + energy * 0.24) * modeGain, 0.52, 1.45);
const plumeForce = clampVal((1.05 + subBass * 1.15 + energy * 0.45) * modeGain, 0.95, 2.85);
const vorticity = clampVal(19.5 + mid * 9.5 + flux * 13.0, 18.0, 42.0);
const throatGlow = clampVal((0.62 + subBass * 0.92 + incand * 0.52) * (rig === 3 ? 0.78 : 1.0), 0.45, 2.35);
const bioPulse = clampVal((0.45 + energy * 1.15 + bass * 0.65) * modeGain, 0.35, 2.40);
const combSpark = clampVal((0.18 + flux * 1.35 + high * 0.75) * modeGain, 0.15, 2.20);
return {
buoyancy,
plumeForce,
vorticity,
throatGlow,
bioPulse,
combSpark,
energy,
subBass,
mid,
high,
flux,
modeGain,
};
}
function getHydrothermalRaymarchBudget(qualityTier = 0, isSoftwareGl = false) {
const tier = Math.max(0, Math.min(3, Math.round(Number(qualityTier) || 0)));
if (isSoftwareGl) {
return { qualityTier: tier, solidSteps: 82, plumeSteps: 24, shadowSteps: 10, jacobiIterations: 12 };
}
const table = [
{ qualityTier: 0, solidSteps: 96, plumeSteps: 32, shadowSteps: 12, jacobiIterations: 18 },
{ qualityTier: 1, solidSteps: 84, plumeSteps: 26, shadowSteps: 10, jacobiIterations: 16 },
{ qualityTier: 2, solidSteps: 74, plumeSteps: 22, shadowSteps: 8, jacobiIterations: 14 },
{ qualityTier: 3, solidSteps: 64, plumeSteps: 18, shadowSteps: 6, jacobiIterations: 12 },
];
return table[tier];
}
function createAbyssNoiseLUT(size = 256) {
const data = new Uint8Array(size * size * 4);
let seed = 0x51a7c9e3;
const nextByte = () => {
seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
return seed >>> 24;
};
for (let i = 0; i < size * size; i++) {
const idx = i * 4;
data[idx] = nextByte();
data[idx + 1] = nextByte();
data[idx + 2] = nextByte();
data[idx + 3] = nextByte();
}
for (let y = 0; y < size; y++) {
for (let x = 0; x < size; x++) {
const x2 = (x + 37) & (size - 1);
const y2 = (y + 17) & (size - 1);
data[(y * size + x) * 4 + 1] = data[(y2 * size + x2) * 4];
const x3 = (x + 89) & (size - 1);
const y3 = (y + 53) & (size - 1);
data[(y * size + x) * 4 + 3] = data[(y3 * size + x3) * 4 + 2];
}
}
const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
tex.wrapS = THREE.RepeatWrapping;
tex.wrapT = THREE.RepeatWrapping;
tex.magFilter = THREE.LinearFilter;
tex.minFilter = THREE.LinearFilter;
tex.generateMipmaps = false;
tex.needsUpdate = true;
return tex;
}
const ABYSS_RAYMARCH_VERT = `
  out vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;
const ABYSS_RAYMARCH_FRAG = `
  precision highp float;

  in vec2 vUv;
  out vec4 outColor;

  uniform sampler2D uNoiseTex;
  uniform sampler2D uBlueNoiseTex;
  uniform sampler2D uFluidScalar;
  uniform sampler2D uFluidVel;
  uniform sampler2D uFluidNormal;
  uniform float uFluidEncoded;
  uniform float uFluidEncodeRange;

  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uSimTime;
  uniform float uThroatGlow;
  uniform float uBioPulse;
  uniform float uEnergy;
  uniform float uStageRig;

  uniform vec3 uCamPos;
  uniform vec3 uCamTarget;
  uniform float uTanHalfFov;
  uniform mat4 uViewProjMatrix;

  uniform vec3 uTintColor;
  uniform float uTintStrength;
  uniform vec3 uJellyLights[4];
  uniform vec3 uJellyCols[4];

  uniform float uSolidSteps;
  uniform float uPlumeSteps;
  uniform float uShadowSteps;

  // 5 Hero Hydrothermal Chimneys: (x, baseY, z, height) & (baseRadius, topRadius, seed, domainX)
  uniform vec4 uChimneyPos[5];
  uniform vec4 uChimneyMeta[5];

  vec3 safeNorm(vec3 v) {
    float l = dot(v, v);
    return l > 1e-8 ? v * inversesqrt(l) : vec3(0.0, 1.0, 0.0);
  }

  // Analytical Interleaved Gradient Noise (IGN) — ZERO coarse texture checkerboard in volumetric plumes!
  float sampleBlueJitter(vec2 fragCoord) {
    return fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
  }

  // Fast 3D smooth value noise via seamless 256x256 LUT
  float n3(vec3 x) {
    vec3 p = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (p.xy + vec2(37.0, 17.0) * p.z) + f.xy;
    vec2 rg = texture(uNoiseTex, (uv + 0.5) / 256.0).yx;
    return mix(rg.x, rg.y, f.z);
  }

  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.52;
    mat3 m = mat3(
       0.80,  0.60,  0.00,
      -0.60,  0.80,  0.00,
       0.00,  0.00,  1.00
    );
    for (int i = 0; i < 4; i++) {
      v += a * n3(p);
      p = m * p * 2.04 + vec3(13.1, 7.4, 5.2);
      a *= 0.48;
    }
    return v;
  }

  // Smooth polynomial minimum (organic basalt-to-sulfide geological fusion!)
  float smin(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.0) / k;
    return min(a, b) - h * h * k * 0.25;
  }

  // Exact volcanic abyssal rift seabed heightfield (1:1 parity with JS getAbyssTerrainHeight!)
  float getAbyssFloorBase(vec2 xz) {
    float riftCenter = sin(xz.y * 0.085) * 2.15;
    float distRift = abs(xz.x - riftCenter);
    float valleyWalls = min(4.85, pow(distRift * 0.145, 1.62) * 3.95);
    float crags = sin(xz.x * 0.36 + xz.y * 0.26) * 0.46
      + cos(xz.x * 0.68 - xz.y * 0.52) * 0.24
      + sin(xz.x * 1.28 + xz.y * 1.12) * 0.12;
    float fissureCut = -exp(-distRift * distRift * 0.36) * 0.58;
    return -3.20 + valleyWalls + crags + fissureCut;
  }

  // Multi-scale jagged pillow-basalt boulders, fractured volcanic steps & rock outcrops
  float getAbyssFloorDetail(vec3 p) {
    float baseH = getAbyssFloorBase(p.xz);
    float n1 = n3(vec3(p.x * 0.52, 0.2, p.z * 0.52));
    float n2 = n3(vec3(p.x * 1.42 + 4.3, 1.4, p.z * 1.42 - 2.1));
    float n3v = n3(vec3(p.x * 3.6 - 1.7, 2.8, p.z * 3.6 + 5.9));
    // Ridged pillow-basalt lava domes + craggy angular fracture relief
    float ridge1 = (1.0 - abs(n1 * 2.0 - 1.0)) * 0.52;
    float ridge2 = (1.0 - abs(n2 * 2.0 - 1.0)) * 0.24;
    float microCrag = (n3v - 0.5) * 0.10;
    return baseH + ridge1 + ridge2 + microCrag - 0.36;
  }

  // Organic multi-tiered beehive black-smoker sulfide chimney SDF (ZERO smooth cylinders or sticks!)
  float sdSulfideChimney(vec3 p, vec4 cPos, vec4 cMeta) {
    vec3 q = p - vec3(cPos.x, cPos.y, cPos.z);
    float h = cPos.w;
    float rBase = cMeta.x;
    float rTop = cMeta.y;
    float seed = cMeta.z;

    // Subtle organic hydrothermal growth lean / curvature
    float hn = clamp(q.y / max(h, 0.1), 0.0, 1.0);
    q.x += sin(hn * 3.6 + seed) * 0.22 * hn;
    q.z += cos(hn * 3.1 + seed * 1.4) * 0.18 * hn;

    float ang = atan(q.z, q.x);
    // Tapering craggy sulfide trunk + secondary side mineral turret shoulder
    float taper = mix(rBase, rTop, pow(hn, 0.72));
    // Tiered beehive hydrothermal mineral flanges (authentic East Pacific Rise / Endeavour shelves!)
    float flangeWave = sin(q.y * 5.2 + seed * 2.0 + sin(ang * 2.0 + seed) * 0.7);
    float flangeLedge = pow(max(0.0, flangeWave), 3.0) * 0.30 * (1.0 - hn * 0.48) * smoothstep(0.08, 0.22, hn);
    // Irregular lobed cross-section + gnarled rock ridges
    float lobe = (0.14 * sin(ang * 3.0 + q.y * 1.15 + seed)
                + 0.09 * cos(ang * 5.0 - q.y * 1.85 + seed * 1.7)) * (1.0 - hn * 0.35);
    float rockNoise = (n3(q * 1.45 + vec3(seed * 3.1)) - 0.5) * 0.28
                    + (n3(q * 3.8 + vec3(seed * 7.3)) - 0.5) * 0.10;

    float rad = max(0.14, taper + flangeLedge + lobe * rBase + rockNoise);
    float radialDist = length(q.xz) - rad;
    // Vertical cap with sunken ragged crater orifice at top
    float topCap = q.y - h + 0.08 * sin(ang * 4.0 + seed);
    float dBody = max(radialDist, topCap);

    // Side parasitic daughter mineral spire fused naturally onto lower-mid flank
    vec3 qSub = q - vec3(cos(seed * 2.1) * rBase * 0.58, h * 0.36, sin(seed * 2.1) * rBase * 0.58);
    float subHn = clamp((qSub.y + h * 0.36) / (h * 0.52), 0.0, 1.0);
    float subRad = mix(rBase * 0.44, rTop * 0.52, subHn) + (n3(qSub * 2.4 + seed) - 0.5) * 0.14;
    float dSub = max(length(qSub.xz) - subRad, qSub.y - h * 0.22);
    dBody = smin(dBody, dSub, 0.34);

    // Carve glowing recessed superheated 400°C throat crater inside chimney apex
    float craterDepth = 0.55;
    float craterR = rTop * 0.62;
    vec3 qCrater = vec3(q.x, q.y - (h - craterDepth * 0.45), q.z);
    float dCrater = length(vec2(length(qCrater.xz) / max(craterR, 0.12), qCrater.y / craterDepth)) * craterR - craterR;
    dBody = max(dBody, -dCrater * 0.85);

    return dBody * 0.62; // Lipschitz-safe distance multiplier
  }

  // Returns vec2(signedDistance, materialId: 0=basalt seafloor, 1=sulfide chimney, 2=recessed vent orifice throat)
  vec2 mapAbyss(vec3 p) {
    float floorH = getAbyssFloorDetail(p);
    // Strict Lipschitz-safe heightfield multiplier (0.44) prevents ALL grazing-angle contour banding!
    float dFloor = (p.y - floorH) * 0.44;

    float dChim = 1e5;
    int nearIdx = 0;
    for (int i = 0; i < 5; i++) {
      vec4 cp = uChimneyPos[i];
      vec2 dXZ = p.xz - cp.xz;
      float boundR = uChimneyMeta[i].x * 2.35;
      float approxXZ = length(dXZ) - boundR;
      if (approxXZ < dChim && p.y < cp.y + cp.w + 1.4) {
        float d = sdSulfideChimney(p, cp, uChimneyMeta[i]);
        if (d < dChim) {
          dChim = d;
          nearIdx = i;
        }
      }
    }

    // Organic fused sulfide talus skirt where chimney meets volcanic basalt floor
    float dScene = smin(dFloor, dChim, 0.46);
    float matId = dChim < dFloor + 0.14 ? 1.0 : 0.0;

    // Strictly recessed inner throat cavity glow (NEVER paints outer rim yellow!)
    if (matId > 0.5) {
      vec4 cp = uChimneyPos[nearIdx];
      float topY = cp.y + cp.w;
      float rApex = length(p.xz - cp.xz);
      if (rApex < uChimneyMeta[nearIdx].y * 0.68 && p.y > topY - 0.58 && p.y < topY - 0.02) {
        matId = 2.0;
      }
    }
    return vec2(dScene, matId);
  }

  vec3 calcNormal(vec3 p, float tDist, float pixelRad) {
    // Pixel-footprint filtered normal step prevents aliasing sparkle in the far rift!
    float eps = max(0.008, tDist * pixelRad * 1.15);
    vec2 e = vec2(eps, -eps);
    return safeNorm(
      e.xyy * mapAbyss(p + e.xyy).x +
      e.yyx * mapAbyss(p + e.yyx).x +
      e.yxy * mapAbyss(p + e.yxy).x +
      e.xxx * mapAbyss(p + e.xxx).x
    );
  }

  // High-frequency crisp volcanic micro-bump normal perturbation attenuated by pixel footprint
  vec3 applyVolcanicMicroBump(vec3 p, vec3 N, float tDist, float pixelRad) {
    float footprint = tDist * pixelRad;
    float microFade = 1.0 - smoothstep(0.015, 0.095, footprint);
    if (microFade <= 0.001) return N;
    float e = 0.035;
    float f0 = fbm3(p * 3.4);
    vec3 grad = vec3(
      fbm3((p + vec3(e, 0.0, 0.0)) * 3.4) - f0,
      fbm3((p + vec3(0.0, e, 0.0)) * 3.4) - f0,
      fbm3((p + vec3(0.0, 0.0, e)) * 3.4) - f0
    ) / e;
    return safeNorm(N - grad * 0.22 * microFade);
  }

  // Soft underwater ambient occlusion (4 SDF taps)
  float calcAO(vec3 p, vec3 N) {
    float occ = 0.0;
    float w = 1.0;
    for (int i = 1; i <= 4; i++) {
      float h = 0.14 * float(i) * float(i);
      float d = mapAbyss(p + N * h).x;
      occ += (h - d) * w;
      w *= 0.55;
    }
    return clamp(1.0 - 1.45 * occ, 0.12, 1.0);
  }

  // Soft directional key shadow along submersible beam
  float calcSoftShadow(vec3 ro, vec3 rd) {
    float res = 1.0;
    float t = 0.14;
    int maxS = int(uShadowSteps);
    for (int i = 0; i < 14; i++) {
      if (i >= maxS) break;
      float h = mapAbyss(ro + rd * t).x;
      res = min(res, 5.5 * h / t);
      t += clamp(h, 0.16, 0.85);
      if (res < 0.04 || t > 11.0) break;
    }
    return clamp(res, 0.12, 1.0);
  }

  // Sample Navier-Stokes buoyant thermal plume field in world 3D around the 5 black smoker orifices
  vec4 samplePlumeFluid(vec3 p, out vec3 outNormal, out float outHeat) {
    // Map world X in [-13.5 .. +10.5] -> u in [0..1], Y relative to orifice -> v in [0..1]
    float totalDens = 0.0;
    float maxHeat = 0.0;
    vec3 accNorm = vec3(0.0, 1.0, 0.0);

    for (int i = 0; i < 5; i++) {
      vec4 cp = uChimneyPos[i];
      vec4 cm = uChimneyMeta[i];
      float topY = cp.y + cp.w;
      float dy = p.y - (topY - 0.15);
      if (dy < -0.1 || dy > 8.6) continue;

      float hn = clamp(dy / 8.5, 0.0, 1.0);
      // Natural ocean current sway + billowing turbulent expansion radius with height
      float swayX = sin(uSimTime * 0.42 + dy * 0.52 + cm.z) * (0.12 + hn * 0.88) + hn * 0.62;
      float swayZ = cos(uSimTime * 0.35 + dy * 0.45 + cm.z * 1.3) * (0.10 + hn * 0.62);
      vec2 rel = vec2(p.x - (cp.x + swayX), p.z - (cp.z + swayZ));

      float plumeRad = cm.y * 0.92 + pow(hn, 0.72) * 2.15;
      float r2 = dot(rel, rel) / max(plumeRad * plumeRad, 0.05);
      if (r2 > 2.4) continue;

      // Project into live Navier-Stokes FBO domain centered on this chimney's plume slot
      float uF = clamp(cm.w + (rel.x / 18.0), 0.02, 0.98);
      float vF = clamp(0.06 + hn * 0.88, 0.02, 0.98);
      vec4 sc = texture(uFluidScalar, vec2(uF, vF));
      vec4 nf = texture(uFluidNormal, vec2(uF, vF));

      // Combine live CFD scalar density with billowing 3D turbulent cauliflower eddies!
      vec3 advP = vec3(rel.x, dy - uSimTime * (1.35 + uEnergy * 0.52), rel.y);
      float billow1 = fbm3(advP * (1.45 - hn * 0.40) + vec3(cm.z * 2.7, 0.0, cm.z));
      float billow2 = n3(advP * 3.1 + vec3(0.0, -uSimTime * 1.8, cm.z * 4.1));
      float cloudShape = billow1 * 0.72 + billow2 * 0.28;
      float cfdDensity = clamp(sc.r * 0.95 + sc.g * 0.65 + sc.a * 0.42, 0.0, 2.0);
      float envelope = exp(-r2 * 1.25) * smoothstep(0.0, 0.045, hn) * smoothstep(1.0, 0.14, hn);

      float dens = envelope * (0.48 + cfdDensity * 1.15) * smoothstep(0.22, 0.72, cloudShape + cfdDensity * 0.28);
      if (dens > 0.002) {
        totalDens += dens;
        float throatHeat = exp(-hn * 7.8) * (0.65 + sc.r * 0.75) * exp(-r2 * 1.5);
        maxHeat = max(maxHeat, throatHeat);
        vec3 nDec = safeNorm(vec3((nf.x * 2.0 - 1.0) * 1.25, (nf.y * 2.0 - 1.0) * 0.85 + 0.30, nf.z));
        accNorm += nDec * dens;
      }
    }

    outNormal = safeNorm(accNorm);
    outHeat = maxHeat;
    return vec4(accNorm, clamp(totalDens, 0.0, 2.4));
  }

  // Abyssal Beer-Lambert exponential light attenuation: red vanishes fast, deep indigo-blue penetrates!
  vec3 beerLambertWater(float dist) {
    return exp(-vec3(0.18, 0.060, 0.035) * max(0.0, dist));
  }

  vec3 getAbyssWaterBg(vec3 rd) {
    float upT = clamp(rd.y * 0.5 + 0.5, 0.0, 1.0);
    // Authentic 2,500m hadal midnight blue-black pelagic water (BBC Blue Planet II lookdev!)
    vec3 deepTrench = vec3(0.0012, 0.0055, 0.0155);
    vec3 midPelagic = vec3(0.0045, 0.0185, 0.0440);
    vec3 upperGlow  = vec3(0.0105, 0.0410, 0.0880);
    vec3 col = mix(deepTrench, midPelagic, smoothstep(0.18, 0.62, upT));
    col = mix(col, upperGlow, smoothstep(0.56, 0.98, upT) * 0.85);
    // Subtle deep-sea submersible ROV backscatter beam haze
    float cone = pow(max(0.0, dot(rd, safeNorm(vec3(-0.08, 0.32, -0.94)))), 5.0);
    col += vec3(0.008, 0.028, 0.056) * cone * (0.65 + uEnergy * 0.30);
    return col;
  }

  void main() {
    vec2 res = max(uResolution, vec2(1.0));
    vec2 ndc = vUv * 2.0 - 1.0;
    float aspect = res.x / res.y;

    vec3 ro = uCamPos;
    vec3 forward = safeNorm(uCamTarget - ro);
    vec3 right = safeNorm(cross(forward, vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(right, forward);
    vec3 rd = safeNorm(forward + (right * (ndc.x * aspect) + up * ndc.y) * uTanHalfFov);

    float pixelRad = (2.0 * uTanHalfFov) / max(res.y, 480.0);
    float jitter = sampleBlueJitter(gl_FragCoord.xy);

    // 1. High-Precision Raymarching of Abyssal Basalt Seafloor & 5 Sulfide Black-Smoker Chimneys
    //    Includes 3-iteration binary bisection refinement to guarantee ZERO contour banding!
    float t = 0.25;
    float tPrev = 0.25;
    float maxT = 36.0;
    bool hitSolid = false;
    float hitMat = 0.0;
    int maxSolid = int(uSolidSteps);

    for (int i = 0; i < 104; i++) {
      if (i >= maxSolid) break;
      vec3 p = ro + rd * t;
      vec2 resMap = mapAbyss(p);
      float eps = max(0.0035, t * pixelRad * 0.42);
      if (resMap.x < eps) {
        // 3-step secant/bisection refinement locks hit cleanly onto exact rock surface
        float lo = tPrev;
        float hi = t;
        for (int b = 0; b < 3; b++) {
          float mid = 0.5 * (lo + hi);
          vec2 rm = mapAbyss(ro + rd * mid);
          if (rm.x < eps) {
            hi = mid;
            hitMat = rm.y;
          } else {
            lo = mid;
          }
        }
        t = hi;
        hitSolid = true;
        break;
      }
      tPrev = t;
      t += resMap.x;
      if (t > maxT) break;
    }

    vec3 bgCol = getAbyssWaterBg(rd);
    vec3 col = bgCol;
    float sceneDepth = maxT;

    // Submersible ROV twin tungsten-halogen headlamps + faint cold pelagic rim
    vec3 keyDir = safeNorm(vec3(-0.32, 0.68, 0.66));
    vec3 rimDir = safeNorm(vec3(0.45, 0.72, -0.52));
    vec3 keyCol = uStageRig > 2.5 ? vec3(0.62, 0.78, 0.96) : vec3(1.25, 1.04, 0.82);

    if (hitSolid) {
      sceneDepth = t;
      vec3 p = ro + rd * t;
      vec3 Ngeom = calcNormal(p, t, pixelRad);
      vec3 N = applyVolcanicMicroBump(p, Ngeom, t, pixelRad);
      vec3 V = -rd;
      float ao = pow(calcAO(p, Ngeom), 1.42);
      float sh = calcSoftShadow(p + Ngeom * 0.045, keyDir);

      float grain = fbm3(p * 1.45);
      float micro = fbm3(p * 5.2);
      float riftCenter = sin(p.z * 0.085) * 2.15;
      float distRift = abs(p.x - riftCenter);

      // Authentic abyssal mid-ocean ridge geology: dark obsidian-charcoal pillow basalt + warm rust iron-sulfide + pale anhydrite
      vec3 basalt = mix(vec3(0.011, 0.015, 0.022), vec3(0.042, 0.048, 0.056), grain * 0.68 + micro * 0.32);
      vec3 sulfideOchre = vec3(0.22, 0.115, 0.046) * (0.62 + micro * 0.74);
      vec3 anhydriteCrust = vec3(0.32, 0.29, 0.24) * (0.68 + micro * 0.56);

      vec3 albedo = basalt;
      float specRough = 0.52;

      if (hitMat > 0.5) {
        // Black smoker sulfide tower: dark pyrite/chalcopyrite charcoal flanks + rust ochre + pale cream anhydrite flange shelves
        float ledgeMask = smoothstep(0.36, 0.86, N.y) * (0.50 + 0.50 * micro);
        float heightCrust = smoothstep(-0.6, 2.0, p.y) * (0.40 + 0.60 * grain);
        albedo = mix(vec3(0.026, 0.024, 0.024), sulfideOchre, 0.44 + 0.38 * grain);
        albedo = mix(albedo, anhydriteCrust, clamp(ledgeMask * 0.52 + heightCrust * 0.24, 0.0, 0.66));
        specRough = 0.42;
      } else {
        // Volcanic pillow-basalt seafloor with iron-oxide hydrothermal sediment staining along rift floor
        float sedMask = smoothstep(6.8, 0.9, distRift) * smoothstep(0.34, 0.82, grain);
        albedo = mix(basalt, sulfideOchre * 0.62, sedMask * 0.54);
        float matPatch = smoothstep(0.70, 0.88, grain) * smoothstep(5.0, 1.4, distRift) * smoothstep(0.48, 0.85, N.y);
        albedo = mix(albedo, anhydriteCrust * 0.48, matPatch * 0.42);
        specRough = 0.58;
      }

      // High-contrast ROV documentary illumination (deep obsidian crevices + crisp warm headlamp highlights!)
      float diffKey = max(0.0, dot(N, keyDir)) * sh;
      float diffRim = max(0.0, dot(N, rimDir));
      vec3 H = safeNorm(keyDir + V);
      float spec = pow(max(0.0, dot(N, H)), mix(16.0, 44.0, 1.0 - specRough)) * sh * (0.26 + 0.42 * micro);
      float fres = pow(1.0 - max(0.0, dot(N, V)), 4.2);

      // Focused submersible spotlight cone illuminates hero chimneys & foreground basalt while outer rift fades into abyssal dark
      float beamDist = length(p - ro);
      float rovSpot = exp(-beamDist * 0.068) * smoothstep(0.50, 0.96, dot(rd, forward));

      vec3 lit = albedo * (
        vec3(0.014, 0.042, 0.082) * (0.30 + 0.70 * max(0.0, N.y)) * ao
        + keyCol * diffKey * (0.72 + rovSpot * 2.15)
        + vec3(0.06, 0.22, 0.44) * diffRim * 0.48 * ao
      );
      lit += keyCol * spec * (0.28 + rovSpot * 1.15);
      lit += vec3(0.018, 0.072, 0.135) * fres * ao * 0.45;

      // Restrained warm amber-orange 400°C superheated glow localized right around chimney throats
      vec3 thermalBounce = vec3(0.0);
      for (int i = 0; i < 5; i++) {
        vec4 cp = uChimneyPos[i];
        vec3 ventApex = vec3(cp.x, cp.y + cp.w - 0.10, cp.z);
        vec3 toVent = ventApex - p;
        float dv = length(toVent);
        float att = 1.0 / (1.0 + dv * dv * 0.75);
        float ndl = max(0.08, dot(N, toVent / max(dv, 0.001)));
        thermalBounce += vec3(1.35, 0.38, 0.07) * att * ndl * uThroatGlow * 0.85;
      }
      lit += albedo * thermalBounce * 1.65;

      // Deep-throat 400°C molten mineral core strictly recessed inside chimney orifices!
      if (hitMat > 1.5) {
        float throatPulse = 0.82 + 0.18 * sin(uSimTime * 2.2 + p.x * 1.7);
        lit += vec3(2.35, 0.56, 0.09) * uThroatGlow * throatPulse * (0.65 + 0.35 * micro);
      } else if (hitMat < 0.5) {
        // Hair-thin deep tectonic ember fissure strictly in deepest rift cracks
        float crack = abs(p.x - riftCenter + sin(p.z * 0.52) * 0.78);
        float crackMask = exp(-crack * 11.0) * smoothstep(-2.55, -3.40, p.y) * smoothstep(0.35, 0.74, micro);
        lit += vec3(1.45, 0.34, 0.05) * crackMask * uThroatGlow * 0.62;
      }

      // Cool bioluminescent bounce light cast onto dark basalt & sulfide chimneys by passing 3D jellyfish!
      for (int j = 0; j < 4; j++) {
        vec3 toJ = uJellyLights[j] - p;
        float dj = length(toJ);
        float jAtt = 1.0 / (1.0 + dj * dj * 0.22);
        float jNdl = max(0.0, dot(N, toJ / max(dj, 0.001)));
        lit += albedo * uJellyCols[j] * jAtt * (0.32 + 0.68 * jNdl) * (0.68 + uBioPulse * 0.62);
      }

      // True exponential underwater Beer-Lambert light absorption + deep hadal scattering veil!
      vec3 transmittance = beerLambertWater(t);
      vec3 inScatter = bgCol * (vec3(1.0) - transmittance) * 1.08;
      col = lit * transmittance + inScatter;

      // Write TRUE perspective hardware depth so 3D jellyfish are pixel-perfectly occluded behind chimneys & ridges!
      vec4 clipPos = uViewProjMatrix * vec4(p, 1.0);
      gl_FragDepth = clamp((clipPos.z / clipPos.w) * 0.5 + 0.5, 0.0, 0.99999);
    } else {
      gl_FragDepth = 0.99999;
    }

    // 2. Volumetric Raymarching of Buoyant Navier-Stokes Black-Smoker Thermal Plumes
    //    Tight Z-slab intersection cuts raymarch step size by ~3x for silky zero-artifact smoke billows!
    float invRdz = abs(rd.z) > 1e-4 ? (1.0 / rd.z) : 1e4;
    float tzA = (-2.2 - ro.z) * invRdz;
    float tzB = (-11.8 - ro.z) * invRdz;
    float tStart = max(1.5, min(tzA, tzB));
    float tEnd = min(sceneDepth, max(tzA, tzB));

    if (tEnd > tStart + 0.15) {
      int pSteps = int(uPlumeSteps);
      float stepLen = (tEnd - tStart) / float(pSteps);
      vec3 plumeAccum = vec3(0.0);
      float plumeTrans = 1.0;

      for (int s = 0; s < 36; s++) {
        if (s >= pSteps || plumeTrans < 0.03) break;
        float tm = tStart + (float(s) + jitter) * stepLen;
        vec3 mp = ro + rd * tm;
        if (mp.y < -2.4 || mp.y > 10.2) continue;

        vec3 pNorm;
        float pHeat;
        vec4 pSample = samplePlumeFluid(mp, pNorm, pHeat);
        float dens = pSample.a;

        if (dens > 0.006) {
          // Volumetric self-shadowing from Navier-Stokes normalFBO + ROV directional rim
          float ndlKey = clamp(dot(pNorm, keyDir) * 0.5 + 0.5, 0.0, 1.0);
          float ndlTop = clamp(pNorm.y * 0.5 + 0.5, 0.0, 1.0);
          // Authentic BLACK SMOKER dense dark iron-sulfide billowing charcoal-slate soot (high contrast against pelagic blue!)
          vec3 sootDark = vec3(0.005, 0.009, 0.016);
          vec3 sootLit  = vec3(0.042, 0.062, 0.088);
          vec3 sootBase = mix(sootDark, sootLit, pow(ndlKey, 1.35) * 0.72 + ndlTop * 0.28);

          // Dramatic localized warm amber 400°C throat under-lighting inside billowing base of plume
          vec3 throatScatter = vec3(1.95, 0.52, 0.09) * pHeat * uThroatGlow * (0.95 + 0.45 * (1.0 - ndlTop));

          // Subtle bioluminescent cyan/violet bounce light from nearby 3D jellyfish grazing the smoke edges!
          vec3 jellyBounce = vec3(0.0);
          for (int j = 0; j < 4; j++) {
            vec3 dJ = uJellyLights[j] - mp;
            float dist2 = dot(dJ, dJ);
            jellyBounce += uJellyCols[j] * (1.0 / (1.0 + dist2 * 0.22)) * (0.24 + 0.24 * uBioPulse);
          }

          vec3 sampleCol = (sootBase + throatScatter + jellyBounce * 0.52) * beerLambertWater(tm * 0.55);
          // Beer-Lambert optical thickness: dense billowing black-smoker core occludes distant blue water!
          float alpha = 1.0 - exp(-dens * stepLen * 1.42);
          plumeAccum += plumeTrans * sampleCol * alpha;
          plumeTrans *= (1.0 - alpha);
        }
      }

      col = col * plumeTrans + plumeAccum;
    }

    // 3. Subtle suspended abyssal marine-snow glints in the submersible beam
    vec3 snowGrid = (ro + rd * min(sceneDepth * 0.65, 10.5)) * 3.1 + vec3(0.0, -uSimTime * 0.14, 0.0);
    float snowSpec = pow(max(0.0, n3(snowGrid) * n3(snowGrid * 2.3 + 4.1)), 12.0);
    col += vec3(0.14, 0.36, 0.56) * snowSpec * (0.38 + uEnergy * 0.30);

    // Subtle Color Tray accent atmosphere lift (keeps deep hadal ink-blue abyss pure!)
    if (uTintStrength > 0.001) {
      vec3 tintedHaze = mix(vec3(1.0), uTintColor * 1.15, uTintStrength * 0.22);
      col *= mix(vec3(1.0), tintedHaze, 0.38);
    }

    // Hard NaN/Inf & negative guard
    col = max(col, vec3(0.0));
    if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
    outColor = vec4(col, 1.0);
  }
`;
function createSculptedJellyfishBellGeometry() {
const radSegs = 56;
const verSegs = 28;
const positions = [];
const normals = [];
const uvs = [];
const indices = [];
for (let iy = 0; iy <= verSegs; iy++) {
const v = iy / verSegs;
const theta = v * Math.PI * 0.56;
const flare = v > 0.82 ? Math.pow((v - 0.82) / 0.18, 1.5) * 0.08 : 0.0;
const baseR = Math.pow(Math.sin(theta), 0.86) * 0.96 - flare;
const baseY = Math.pow(Math.max(0, Math.cos(theta)), 0.78) * 0.68 - 0.06 - (v > 0.86 ? (v - 0.86) * 0.35 : 0.0);
const marginMask = Math.pow(Math.max(0, (v - 0.60) / 0.40), 1.5);
for (let ix = 0; ix <= radSegs; ix++) {
const u = ix / radSegs;
const phi = u * Math.PI * 2.0;
const lappet = 1.0 + 0.062 * Math.cos(phi * 16.0) * marginMask + 0.024 * Math.cos(phi * 8.0) * Math.sin(v * Math.PI);
const r = Math.max(0.002, baseR * lappet);
const y = baseY - 0.042 * Math.abs(Math.sin(phi * 8.0)) * marginMask;
const x = Math.cos(phi) * r;
const z = Math.sin(phi) * r;
positions.push(x, y, z);
normals.push(x, y + 0.35, z);
uvs.push(u, v);
}
}
const stride = radSegs + 1;
for (let iy = 0; iy < verSegs; iy++) {
for (let ix = 0; ix < radSegs; ix++) {
const a = iy * stride + ix;
const b = a + 1;
const c = a + stride;
const d = c + 1;
indices.push(a, c, b, b, c, d);
}
}
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
geo.setIndex(indices);
geo.computeVertexNormals();
return geo;
}
function createJellyfishInternalOrgansGeometry() {
const radSegs = 48;
const verSegs = 18;
const positions = [];
const uvs = [];
const indices = [];
for (let iy = 0; iy <= verSegs; iy++) {
const v = iy / verSegs;
const theta = v * Math.PI;
const ringProfile = Math.sin(theta) * (0.42 * (1.0 - v * 0.35)) + 0.08 * (1.0 - v);
const y = 0.24 + Math.cos(theta) * 0.16 - v * 0.14;
for (let ix = 0; ix <= radSegs; ix++) {
const u = ix / radSegs;
const phi = u * Math.PI * 2.0;
const clover = 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.cos(phi * 4.0), 1.65);
const ruffle = 1.0 + 0.08 * Math.sin(phi * 16.0 + v * 6.0);
const r = Math.max(0.004, ringProfile * clover * ruffle);
positions.push(Math.cos(phi) * r, y, Math.sin(phi) * r);
uvs.push(u, v);
}
}
const stride = radSegs + 1;
for (let iy = 0; iy < verSegs; iy++) {
for (let ix = 0; ix < radSegs; ix++) {
const a = iy * stride + ix;
const b = a + 1;
const c = a + stride;
const d = c + 1;
indices.push(a, c, b, b, c, d);
}
}
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
geo.setIndex(indices);
geo.computeVertexNormals();
return geo;
}
function createJellyfishAppendagesGeometry() {
const positions = [];
const uvs = [];
const meta = [];
const indices = [];
let vOff = 0;
const addStrand = ({ ringR, length, halfWidth, angle, segs, seed, isOral }) => {
const bx = Math.cos(angle) * ringR;
const bz = Math.sin(angle) * ringR;
const tx = -Math.sin(angle);
const tz = Math.cos(angle);
const rx = Math.cos(angle);
const rz = Math.sin(angle);
for (let s = 0; s <= segs; s++) {
const v = s / segs;
const y = (isOral ? 0.04 : -0.18) - v * length;
const widthScale = isOral
? (0.55 + 0.45 * Math.sin(v * Math.PI * 0.92)) * (1.0 - v * 0.72) * (1.0 + 0.34 * Math.sin(v * 26.0 + seed * 6.28))
: (1.0 - v * 0.84);
const w = halfWidth * Math.max(0.08, widthScale);
const twist = isOral ? (v * 5.2 + seed * 6.28) : (v * 2.1 + seed * 6.28);
const ct = Math.cos(twist);
const st = Math.sin(twist);
const wx = (tx * ct + rx * st) * w;
const wz = (tz * ct + rz * st) * w;
positions.push(bx - wx, y, bz - wz);
positions.push(bx + wx, y, bz + wz);
uvs.push(0.0, v, 1.0, v);
meta.push(seed, isOral ? 1.0 : 0.0, angle, seed, isOral ? 1.0 : 0.0, angle);
}
for (let s = 0; s < segs; s++) {
const i0 = vOff + s * 2;
const i1 = i0 + 1;
const i2 = i0 + 2;
const i3 = i0 + 3;
indices.push(i0, i2, i1, i1, i2, i3);
}
vOff += (segs + 1) * 2;
};
for (let k = 0; k < 4; k++) {
addStrand({
ringR: 0.15,
length: 2.55 + (k % 2) * 0.34,
halfWidth: 0.175,
angle: (k / 4) * Math.PI * 2.0 + 0.35,
segs: 34,
seed: k / 4,
isOral: true,
});
}
for (let k = 0; k < 20; k++) {
const frac = k / 20;
addStrand({
ringR: 0.72 + 0.05 * Math.sin(k * 2.1),
length: 2.10 + 0.92 * Math.abs(Math.sin(k * 1.7 + 0.4)),
halfWidth: 0.015,
angle: frac * Math.PI * 2.0,
segs: 28,
seed: frac,
isOral: false,
});
}
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
geo.setAttribute('aMeta', new THREE.Float32BufferAttribute(meta, 3));
geo.setIndex(indices);
geo.computeVertexNormals();
return geo;
}
function configureHydrothermalPlumeEmitters(solver, simTime, drive) {
solver.resetEmitters();
const force = drive.plumeForce;
const swirl = 0.55 + drive.energy * 0.45;
for (let i = 0; i < HYDROTHERMAL_CHIMNEYS.length; i++) {
const ch = HYDROTHERMAL_CHIMNEYS[i];
const osc = Math.sin(simTime * (1.8 + i * 0.25) + ch.seed);
const sway = Math.cos(simTime * (1.1 + i * 0.18) + ch.seed * 1.7);
solver.setEmitter(i, {
x: ch.domainX + sway * 0.012,
y: 0.09,
radius: 0.044 + (i < 2 ? 0.010 : 0.0),
fx: sway * 0.55 * swirl,
fy: (2.35 + 0.45 * osc) * force,
temp: 1.35 + drive.subBass * 0.65,
dyeR: 1.48 * (0.85 + drive.energy * 0.35),
dyeG: 1.12 * (0.80 + drive.mid * 0.32),
dyeB: 0.0,
dyeA: 0.95,
active: 1.0,
});
}
const eddyX = 0.50 + Math.sin(simTime * 0.42) * 0.32;
const eddyY = 0.56 + Math.cos(simTime * 0.36) * 0.14;
solver.setEmitter(5, {
x: eddyX,
y: eddyY,
radius: 0.085,
fx: Math.cos(simTime * 0.55) * 1.15 * swirl,
fy: 0.85 * force,
temp: 0.55,
dyeR: 0.32,
dyeG: 0.45,
dyeB: 0.0,
dyeA: 0.35,
active: 1.0,
});
}
function buildHydrothermalVentsScene(scene, library, options = {}) {
const { renderer = null, qualityTier = 0, isSoftwareGl = false } = options || {};
const disposables = [];
const track = (obj) => { disposables.push(obj); return obj; };
scene.background = new THREE.Color(0x01060f);
scene.fog = null;
const solver = new NavierStokesSolver(renderer, {
profile: 'ink',
aspect: 1.6,
qualityTier,
isSoftwareGl: Boolean(isSoftwareGl),
baseVelHeight: 224,
dyeMultiplier: 1.75,
jacobiIterations: 18,
wrapS: THREE.ClampToEdgeWrapping,
wrapT: THREE.ClampToEdgeWrapping,
});
const noiseTex = track(createAbyssNoiseLUT(256));
const blueNoiseTex = library?.blueNoise || noiseTex;
const chimneyMeta = HYDROTHERMAL_CHIMNEYS.map((ch) => ({
...ch,
baseY: getAbyssTerrainHeight(ch.x, ch.z) - 0.35,
}));
const chimneyPosArr = chimneyMeta.map((c) => new THREE.Vector4(c.x, c.baseY, c.z, c.height));
const chimneyMetaArr = chimneyMeta.map((c) => new THREE.Vector4(c.baseRadius, c.topRadius, c.seed, c.domainX));
let activeBudget = getHydrothermalRaymarchBudget(qualityTier, isSoftwareGl);
let lastDrive = computeHydrothermalAudioDrive({ energy: 0, bass: 0, mid: 0, high: 0, simTime: 2.5 }, 0, 'precision');
let lastResolutionW = 1600;
let lastResolutionH = 1200;
const triGeo = track(new THREE.BufferGeometry());
triGeo.setAttribute(
'position',
new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)
);
const jellyLightPositions = [
new THREE.Vector3(-3.6, 1.4, -2.6),
new THREE.Vector3(0.4, 1.8, -2.2),
new THREE.Vector3(4.1, 1.3, -3.1),
new THREE.Vector3(-7.6, 2.0, -4.6),
];
const jellyLightColors = [
new THREE.Color(0x28e4ff),
new THREE.Color(0xc848ff),
new THREE.Color(0x3a9cff),
new THREE.Color(0x2ef4b8),
];
const abyssUniforms = {
uNoiseTex: { value: noiseTex },
uBlueNoiseTex: { value: blueNoiseTex },
uFluidScalar: { value: solver.scalarTexture },
uFluidVel: { value: solver.velocityTexture },
uFluidNormal: { value: solver.normalTexture },
uFluidEncoded: { value: solver.encodedMode ? 1.0 : 0.0 },
uFluidEncodeRange: { value: solver.encodeRange },
uResolution: { value: new THREE.Vector2(1600, 1200) },
uTime: { value: 2.5 },
uSimTime: { value: 2.5 },
uThroatGlow: { value: 0.72 },
uBioPulse: { value: 0.55 },
uEnergy: { value: 0.0 },
uStageRig: { value: 0.0 },
uCamPos: { value: new THREE.Vector3(0.0, 0.85, 10.6) },
uCamTarget: { value: new THREE.Vector3(0.0, 0.0, -5.4) },
uTanHalfFov: { value: Math.tan((40 * Math.PI) / 360) },
uViewProjMatrix: { value: new THREE.Matrix4() },
uTintColor: { value: new THREE.Color(0xffffff) },
uTintStrength: { value: 0.0 },
uJellyLights: { value: jellyLightPositions },
uJellyCols: { value: jellyLightColors },
uSolidSteps: { value: activeBudget.solidSteps },
uPlumeSteps: { value: activeBudget.plumeSteps },
uShadowSteps: { value: activeBudget.shadowSteps },
uChimneyPos: { value: chimneyPosArr },
uChimneyMeta: { value: chimneyMetaArr },
};
const abyssMat = track(new THREE.ShaderMaterial({
glslVersion: THREE.GLSL3,
uniforms: abyssUniforms,
vertexShader: ABYSS_RAYMARCH_VERT,
fragmentShader: ABYSS_RAYMARCH_FRAG,
depthTest: false,
depthWrite: true,
toneMapped: false,
}));
const abyssMesh = new THREE.Mesh(triGeo, abyssMat);
abyssMesh.frustumCulled = false;
abyssMesh.renderOrder = 0;
scene.add(abyssMesh);
const syncFluidBindings = () => {
abyssUniforms.uFluidScalar.value = solver.scalarTexture;
abyssUniforms.uFluidVel.value = solver.velocityTexture;
abyssUniforms.uFluidNormal.value = solver.normalTexture;
abyssUniforms.uFluidEncoded.value = solver.encodedMode ? 1.0 : 0.0;
abyssUniforms.uFluidEncodeRange.value = solver.encodeRange;
};
if (renderer) {
solver.setDynamicParams({ buoyancy: 0.68, vorticityStrength: 21.0, swirlStrength: 0.14 });
const initSteps = isSoftwareGl ? 64 : 80;
solver.warmup(renderer, initSteps, (s, _i, _tot, t) => {
const wDrive = computeHydrothermalAudioDrive({ bass: 0.38, mid: 0.34, high: 0.25, energy: 0.34, simTime: t + 1.0 }, 0, 'precision');
configureHydrothermalPlumeEmitters(s, t + 1.0, wDrive);
}, 1 / 48);
syncFluidBindings();
}
const bellGeo = track(createSculptedJellyfishBellGeometry());
const organGeo = track(createJellyfishInternalOrgansGeometry());
const appendGeo = track(createJellyfishAppendagesGeometry());
const jellyPalettes = [
{ core: 0x18c4ff, rim: 0x76f6ff, organ: 0x42e8ff, accent: 0xa45eff },
{ core: 0x8e44ff, rim: 0xff78e8, organ: 0xff52c8, accent: 0x52e8ff },
{ core: 0x2692ff, rim: 0x7cd8ff, organ: 0x62b4ff, accent: 0xc278ff },
{ core: 0x16e8b4, rim: 0x8effe0, organ: 0x38ffd0, accent: 0x48a8ff },
];
const jellySpecs = [
{ cx: -3.55, cz: -1.95, baseY: 1.25, radX: 1.25, radZ: 0.85, speed: 0.22, phase: 0.35, cycle: 28, scale: 0.92, pal: 0 },
{ cx: -0.25, cz: -1.40, baseY: 1.95, radX: 1.05, radZ: 0.80, speed: 0.19, phase: 1.65, cycle: 30, scale: 1.04, pal: 1 },
{ cx: 4.35, cz: -2.45, baseY: 1.35, radX: 1.25, radZ: 0.90, speed: 0.24, phase: 2.85, cycle: 26, scale: 0.88, pal: 2 },
{ cx: -0.95, cz: -7.85, baseY: 2.75, radX: 1.45, radZ: 1.00, speed: 0.18, phase: 4.10, cycle: 29, scale: 0.74, pal: 3 },
{ cx: -7.95, cz: -3.45, baseY: 1.68, radX: 1.55, radZ: 1.10, speed: 0.20, phase: 0.95, cycle: 27, scale: 0.94, pal: 3 },
{ cx: 8.35, cz: -3.80, baseY: 1.65, radX: 1.60, radZ: 1.05, speed: 0.21, phase: 3.45, cycle: 31, scale: 0.90, pal: 0 },
{ cx: -11.4, cz: -5.20, baseY: 2.15, radX: 1.75, radZ: 1.20, speed: 0.17, phase: 5.05, cycle: 28, scale: 0.86, pal: 1 },
{ cx: 11.6, cz: -5.10, baseY: 2.05, radX: 1.75, radZ: 1.15, speed: 0.18, phase: 2.25, cycle: 29, scale: 0.84, pal: 2 },
];
const jellyEntries = jellySpecs.map((js, idx) => {
const pal = jellyPalettes[js.pal % jellyPalettes.length];
const group = new THREE.Group();
scene.add(group);
const bellMat = track(new THREE.ShaderMaterial({
transparent: true,
depthTest: true,
depthWrite: false,
side: THREE.DoubleSide,
blending: THREE.NormalBlending,
uniforms: {
uTime: { value: 0 },
uPhase: { value: js.phase },
uOpacity: { value: 1.0 },
uCoreCol: { value: new THREE.Color(pal.core) },
uRimCol: { value: new THREE.Color(pal.rim) },
uAccentCol: { value: new THREE.Color(pal.accent) },
uTintColor: { value: new THREE.Color(0xffffff) },
uTintStrength: { value: 0.0 },
uBioPulse: { value: 0.55 },
uCombSpark: { value: 0.25 },
},
vertexShader: `
        uniform float uTime;
        uniform float uPhase;
        uniform float uBioPulse;
        varying vec2 vUv;
        varying vec3 vObjPos;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        varying float vWave;
        void main() {
          vUv = uv;
          vec3 p = position;
          // Traveling harmonic swimming contraction wave propagating from apex down to bell margin!
          float margin = smoothstep(0.18, 1.0, uv.y);
          float swimCycle = uTime * 2.15 + uPhase * 1.9 - uv.y * 1.55;
          float pulse = sin(swimCycle);
          vWave = 0.5 + 0.5 * pulse;

          float radialExpand = 1.0 + pulse * (0.16 + 0.04 * min(1.2, uBioPulse)) * margin;
          p.x *= radialExpand;
          p.z *= radialExpand;
          p.y *= 1.0 - sin(uTime * 2.15 + uPhase * 1.9) * 0.095;
          p.y += cos(swimCycle) * 0.038 * margin;

          vObjPos = p;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          vWorldNorm = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
fragmentShader: `
        precision highp float;
        uniform float uTime;
        uniform float uPhase;
        uniform float uOpacity;
        uniform vec3 uCoreCol;
        uniform vec3 uRimCol;
        uniform vec3 uAccentCol;
        uniform vec3 uTintColor;
        uniform float uTintStrength;
        uniform float uBioPulse;
        uniform float uCombSpark;
        varying vec2 vUv;
        varying vec3 vObjPos;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        varying float vWave;

        void main() {
          vec3 N = normalize(gl_FrontFacing ? vWorldNorm : -vWorldNorm);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);

          // Physical gelatinous exumbrella Schlick Fresnel (glassy-transparent center, crisp glowing rim!)
          float fres = 0.04 + 0.96 * pow(1.0 - ndotv, 2.35);
          float phi = atan(vObjPos.z, vObjPos.x);

          // 8 delicate radial comb-row canals carrying traveling bioluminescent wave pulses
          float combMask = pow(0.5 + 0.5 * cos(phi * 8.0), 6.0) * smoothstep(0.06, 0.25, vUv.y);
          float travelWave = pow(0.5 + 0.5 * sin(vUv.y * 9.5 - uTime * 3.8 + uPhase * 2.0), 3.0);
          float combFlicker = 0.45 + 0.55 * sin(vUv.y * 28.0 - uTime * 7.5 + phi * 4.0);
          float combGlow = combMask * (0.35 + travelWave * 1.15 + combFlicker * uCombSpark * 0.75);

          // Scalloped lappet margin bioluminescent ring + subtle apex dome scatter
          float marginRing = exp(-pow((vUv.y - 0.91) * 14.0, 2.0));
          float subScatter = smoothstep(0.95, 0.15, vUv.y) * (0.28 + 0.32 * vWave);

          vec3 coreC = mix(uCoreCol, uTintColor * 1.15, uTintStrength * 0.62);
          vec3 rimC  = mix(uRimCol,  mix(uRimCol, uTintColor * 1.35, 0.75), uTintStrength * 0.70);
          vec3 accC  = mix(uAccentCol, uTintColor * 1.25, uTintStrength * 0.55);

          // Deep glassy mesoglea body + HDR bioluminescent rim & comb-row flares (> 1.3 bloom threshold!)
          vec3 glassBody = coreC * (0.14 + subScatter * 0.28);
          vec3 rimLight = rimC * fres * (1.28 + uBioPulse * 0.72);
          vec3 combLight = mix(rimC, accC, 0.45) * combGlow * (0.85 + uBioPulse * 0.78);
          vec3 lappetLight = rimC * marginRing * (1.35 + uBioPulse * 0.85);
          // Specular wet gelatinous highlight from submersible ROV headlamp
          vec3 L = normalize(vec3(-0.35, 0.72, 0.60));
          vec3 H = normalize(L + V);
          float spec = pow(max(0.0, dot(N, H)), 48.0) * 0.55;

          vec3 col = glassBody + rimLight + combLight + lappetLight + vec3(0.75, 0.92, 1.0) * spec;

          // Match underwater Beer-Lambert distance absorption so distant jellyfish integrate seamlessly!
          float dist = length(cameraPosition - vWorldPos);
          vec3 waterAtt = exp(-vec3(0.11, 0.042, 0.026) * max(0.0, dist - 2.0));
          col *= waterAtt;

          // Glassy translucent center (~0.14 alpha) rising cleanly to luminous rim (~0.88 alpha)
          float alpha = clamp((0.12 + fres * 0.74 + combGlow * 0.34 + marginRing * 0.42) * uOpacity, 0.0, 0.96);
          gl_FragColor = vec4(col, alpha);
        }
      `,
}));
const organMat = track(new THREE.ShaderMaterial({
transparent: true,
depthTest: true,
depthWrite: false,
side: THREE.DoubleSide,
blending: THREE.AdditiveBlending,
uniforms: {
uTime: { value: 0 },
uPhase: { value: js.phase },
uOpacity: { value: 1.0 },
uOrganCol: { value: new THREE.Color(pal.organ) },
uAccentCol: { value: new THREE.Color(pal.accent) },
uTintColor: { value: new THREE.Color(0xffffff) },
uTintStrength: { value: 0.0 },
uBioPulse: { value: 0.55 },
},
vertexShader: `
        uniform float uTime;
        uniform float uPhase;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        void main() {
          vUv = uv;
          vec3 p = position;
          float breathe = 1.0 + sin(uTime * 2.15 + uPhase * 1.9 + 0.35) * 0.08;
          p.xz *= breathe;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          vWorldNorm = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
fragmentShader: `
        precision highp float;
        uniform float uTime;
        uniform float uPhase;
        uniform float uOpacity;
        uniform vec3 uOrganCol;
        uniform vec3 uAccentCol;
        uniform vec3 uTintColor;
        uniform float uTintStrength;
        uniform float uBioPulse;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        void main() {
          vec3 N = normalize(gl_FrontFacing ? vWorldNorm : -vWorldNorm);
          vec3 V = normalize(cameraPosition - vWorldPos);
          // Delicate lacy translucent 4-leaf clover horseshoe gonads (soft Fresnel edge, NEVER a solid opaque egg!)
          float ndv = abs(dot(N, V));
          float lacyRim = pow(1.0 - ndv, 1.45) * 0.82 + 0.18 * ndv;
          float petalRib = 0.55 + 0.45 * pow(0.5 + 0.5 * cos(vUv.x * 25.1327), 2.0);
          float heartPulse = 0.76 + 0.24 * sin(uTime * 2.15 + uPhase * 1.9);
          vec3 c1 = mix(uOrganCol, uTintColor * 1.35, uTintStrength * 0.65);
          vec3 c2 = mix(uAccentCol, uTintColor * 1.15, uTintStrength * 0.55);
          vec3 col = mix(c1, c2, vUv.y * 0.70) * lacyRim * petalRib * heartPulse * (0.78 + uBioPulse * 0.68);
          float dist = length(cameraPosition - vWorldPos);
          col *= exp(-vec3(0.11, 0.042, 0.026) * max(0.0, dist - 2.0));
          float alpha = clamp(lacyRim * petalRib * 0.42 * uOpacity, 0.0, 0.72);
          gl_FragColor = vec4(col * uOpacity, alpha);
        }
      `,
}));
const appendMat = track(new THREE.ShaderMaterial({
transparent: true,
depthTest: true,
depthWrite: false,
side: THREE.DoubleSide,
blending: THREE.AdditiveBlending,
uniforms: {
uTime: { value: 0 },
uPhase: { value: js.phase },
uOpacity: { value: 1.0 },
uCoreCol: { value: new THREE.Color(pal.core) },
uRimCol: { value: new THREE.Color(pal.rim) },
uAccentCol: { value: new THREE.Color(pal.accent) },
uTintColor: { value: new THREE.Color(0xffffff) },
uTintStrength: { value: 0.0 },
uBioPulse: { value: 0.55 },
uVelDrift: { value: new THREE.Vector3(0, 0, 0) },
},
vertexShader: `
        attribute vec3 aMeta;
        uniform float uTime;
        uniform float uPhase;
        uniform vec3 uVelDrift;
        varying vec2 vUv;
        varying float vIsOral;
        varying float vSeed;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vSeed = aMeta.x;
          vIsOral = aMeta.y;
          float v = uv.y;
          vec3 p = position;

          // Match marginal attachment contraction with bell swimming pulse
          float bellSync = sin(uTime * 2.15 + uPhase * 1.9 - 1.35);
          float attachPull = (1.0 - smoothstep(0.0, 0.25, v));
          p.x *= 1.0 + bellSync * 0.14 * attachPull * (1.0 - vIsOral * 0.65);
          p.z *= 1.0 + bellSync * 0.14 * attachPull * (1.0 - vIsOral * 0.65);

          // Smooth phase-lagged 3D hydrodynamic current + swimming wake wave displacement!
          float lag = v * (vIsOral > 0.5 ? 4.4 : 5.6);
          float amp = pow(v, 1.28) * (vIsOral > 0.5 ? 0.36 : 0.56);
          float waveA = uTime * 2.05 - lag + uPhase * 1.6 + vSeed * 6.283;
          float waveB = uTime * 1.45 - lag * 0.78 + uPhase + aMeta.z;

          p.x += sin(waveA) * amp + cos(waveB) * amp * 0.38 - uVelDrift.x * pow(v, 1.4) * 0.55;
          p.z += cos(waveA * 0.88 + 0.6) * amp * 0.86 + sin(waveB) * amp * 0.32 - uVelDrift.z * pow(v, 1.4) * 0.55;
          p.y += sin(waveA * 0.7) * 0.06 * v;

          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
fragmentShader: `
        precision highp float;
        uniform float uTime;
        uniform float uPhase;
        uniform float uOpacity;
        uniform vec3 uCoreCol;
        uniform vec3 uRimCol;
        uniform vec3 uAccentCol;
        uniform vec3 uTintColor;
        uniform float uTintStrength;
        uniform float uBioPulse;
        varying vec2 vUv;
        varying float vIsOral;
        varying float vSeed;
        varying vec3 vWorldPos;

        void main() {
          float v = vUv.y;
          // Cross-ribbon ruffled edge highlight (bright silky frill margins on oral arms!)
          float edge = abs(vUv.x * 2.0 - 1.0);
          float frill = vIsOral > 0.5
            ? (0.28 + 0.72 * pow(edge, 1.6)) * (0.68 + 0.32 * sin(v * 34.0 + vSeed * 12.0))
            : (1.0 - edge * edge * 0.55);

          // Traveling bioluminescent spark nodes streaming down the filaments
          float nodes = 0.55 + 0.45 * pow(0.5 + 0.5 * sin(v * 18.0 - uTime * 3.4 + vSeed * 18.0), 4.0);
          float lenFade = smoothstep(0.0, 0.06, v) * pow(1.0 - v, vIsOral > 0.5 ? 1.15 : 1.45);

          vec3 cCore = mix(uCoreCol, uTintColor * 1.2, uTintStrength * 0.60);
          vec3 cRim  = mix(uRimCol,  uTintColor * 1.35, uTintStrength * 0.68);
          vec3 cAcc  = mix(uAccentCol, uTintColor * 1.25, uTintStrength * 0.55);

          vec3 col = mix(cRim, mix(cCore, cAcc, v * 0.65), v) * frill * nodes * (0.72 + uBioPulse * 0.68);
          float dist = length(cameraPosition - vWorldPos);
          col *= exp(-vec3(0.11, 0.042, 0.026) * max(0.0, dist - 2.0));

          float alpha = lenFade * frill * (vIsOral > 0.5 ? 0.56 : 0.44) * uOpacity;
          gl_FragColor = vec4(col * lenFade * uOpacity, alpha);
        }
      `,
}));
const organMesh = new THREE.Mesh(organGeo, organMat);
organMesh.renderOrder = 10;
const appendMesh = new THREE.Mesh(appendGeo, appendMat);
appendMesh.renderOrder = 12;
const bellMesh = new THREE.Mesh(bellGeo, bellMat);
bellMesh.renderOrder = 14;
group.add(organMesh, appendMesh, bellMesh);
group.scale.setScalar(js.scale);
return {
spec: js,
group,
bellMat,
organMat,
appendMat,
idx,
prevPos: new THREE.Vector3(js.cx, js.baseY, js.cz),
lastAlpha: 1.0,
lastClearance: 2.0,
};
});
const rng = mulberry32(7419);
const SNOW_COUNT = isSoftwareGl ? 320 : 680;
const snowGeo = track(new THREE.BufferGeometry());
const snowPos = new Float32Array(SNOW_COUNT * 3);
const snowSeed = new Float32Array(SNOW_COUNT);
for (let i = 0; i < SNOW_COUNT; i++) {
snowPos[i * 3] = (rng() - 0.5) * 32.0;
snowPos[i * 3 + 1] = -2.2 + rng() * 9.5;
snowPos[i * 3 + 2] = 6.5 - rng() * 19.0;
snowSeed[i] = rng();
}
snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
snowGeo.setAttribute('aSeed', new THREE.BufferAttribute(snowSeed, 1));
const snowMat = track(new THREE.ShaderMaterial({
transparent: true,
depthTest: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
uniforms: {
uTime: { value: 0 },
uBioPulse: { value: 0.5 },
uPixelRatio: { value: 1.0 },
},
vertexShader: `
      attribute float aSeed;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying float vSeed;
      void main() {
        vSeed = aSeed;
        vec3 p = position;
        p.y = mod(p.y + 2.4 - uTime * (0.08 + aSeed * 0.06), 9.6) - 2.4;
        p.x += sin(uTime * 0.35 + aSeed * 18.0) * 0.32;
        p.z += cos(uTime * 0.28 + aSeed * 14.0) * 0.24;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = max(1.5, -mv.z);
        vAlpha = smoothstep(22.0, 4.0, dist) * (0.28 + 0.42 * sin(uTime * 1.6 + aSeed * 25.0) * 0.5 + 0.22);
        gl_PointSize = clamp((14.0 + aSeed * 14.0) * uPixelRatio / dist, 1.2, 4.2);
        gl_Position = projectionMatrix * mv;
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uBioPulse;
      varying float vAlpha;
      varying float vSeed;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float soft = exp(-r2 * 14.0);
        vec3 col = mix(vec3(0.45, 0.72, 0.92), vec3(0.55, 0.92, 1.0), vSeed) * (0.65 + uBioPulse * 0.35);
        gl_FragColor = vec4(col, soft * vAlpha * 0.55);
      }
    `,
}));
const snowPoints = new THREE.Points(snowGeo, snowMat);
snowPoints.renderOrder = 18;
scene.add(snowPoints);
const _lookTarget = new THREE.Vector3();
const _velVec = new THREE.Vector3();
let lastMinClearance = 2.0;
let maxAlphaStepObserved = 0.0;
return {
scaleTier: SCALE_TIERS.TIER_2_FLUID,
vFovDeg: 40,
initialTime: 2.6,
exposure: 1.08,
chromatic: 0.0007,
vignette: 0.24,
grain: 0.010,
anamorphic: 0.09,
anamorphicTint: 0x52e8ff,
bloom: { threshold: 1.32, strength: 0.36, radius: 0.34 },
cameraConfig: {
baseDist: 11.4,
heroHalfWidth: 10.2,
margin: 1.06,
minFactor: 0.85,
maxFactor: 1.25,
},
warmup(ren, steps = 80, audioData = null, opts = {}) {
if (!ren) return;
const tier = opts.qualityTier ?? qualityTier;
const sw = opts.isSoftwareGl ?? Boolean(isSoftwareGl);
solver.syncBudget(ren, { aspect: 1.6, qualityTier: tier, isSoftwareGl: sw });
const b0 = audioData?.bass ?? 0.42;
const m0 = audioData?.mid ?? 0.36;
const h0 = audioData?.high ?? 0.28;
const e0 = audioData?.rmsLin ?? 0.36;
const warmSteps = Math.max(48, Math.min(120, Math.round(Number(steps) || 80)));
solver.warmup(ren, warmSteps, (s, _i, _tot, t) => {
const wDrive = computeHydrothermalAudioDrive({ bass: b0, mid: m0, high: h0, energy: e0, simTime: t + 1.0 }, 0, 'precision');
configureHydrothermalPlumeEmitters(s, t + 1.0, wDrive);
}, 1 / 48);
syncFluidBindings();
},
update({
ballistics: b,
camera,
yaw = 0,
pitch = 0,
aspect = 16 / 9,
pixelRatio = 1,
dt = 1 / 60,
stageRig = 0,
ballisticsMode = 'precision',
pointer = null,
qualityTier: liveTier,
colorTintHex,
colorTintStrength,
resolutionWidth,
resolutionHeight,
}) {
const tier = Number.isFinite(liveTier) ? liveTier : qualityTier;
activeBudget = getHydrothermalRaymarchBudget(tier, isSoftwareGl);
abyssUniforms.uSolidSteps.value = activeBudget.solidSteps;
abyssUniforms.uPlumeSteps.value = activeBudget.plumeSteps;
abyssUniforms.uShadowSteps.value = activeBudget.shadowSteps;
if (resolutionWidth > 0 && resolutionHeight > 0) {
lastResolutionW = resolutionWidth;
lastResolutionH = resolutionHeight;
abyssUniforms.uResolution.value.set(resolutionWidth, resolutionHeight);
}
const t = b.simTime;
const safeDt = Math.max(0.004, Math.min(0.05, Number(dt) || 1 / 60));
const drive = computeHydrothermalAudioDrive(b, stageRig, ballisticsMode);
lastDrive = drive;
abyssUniforms.uTime.value = b.time;
abyssUniforms.uSimTime.value = t;
abyssUniforms.uThroatGlow.value = drive.throatGlow;
abyssUniforms.uBioPulse.value = drive.bioPulse;
abyssUniforms.uEnergy.value = drive.energy;
abyssUniforms.uStageRig.value = Number(stageRig) || 0;
configureHydrothermalPlumeEmitters(solver, t, drive);
if (pointer && pointer.active > 0.01) {
solver.setPointerWake({
x: pointer.u,
y: pointer.v,
dx: pointer.du * 4.5,
dy: pointer.dv * 4.5,
radius: 0.045,
active: Math.min(0.55, pointer.active),
dyeR: 0.35,
dyeG: 0.45,
dyeB: 0.0,
dyeA: 0.30,
});
}
solver.setDynamicParams({
buoyancy: drive.buoyancy,
vorticityStrength: drive.vorticity,
advectScale: 0.90 + drive.energy * 0.25,
});
const hasTint = Boolean(colorTintHex && colorTintStrength > 0.001);
const tintStr = hasTint ? clampVal(colorTintStrength, 0, 0.85) : 0.0;
if (hasTint) {
abyssUniforms.uTintColor.value.set(colorTintHex);
} else {
abyssUniforms.uTintColor.value.setHex(0xffffff);
}
abyssUniforms.uTintStrength.value = tintStr;
const camFrame = computeUltrawideAbyssCamera(aspect);
if (camera && Math.abs(camera.fov - camFrame.vFovDeg) > 0.04) {
camera.fov = camFrame.vFovDeg;
camera.updateProjectionMatrix();
}
const orbX = Math.sin(b.slowTime * 0.11) * 1.15 + yaw * 3.8;
const orbY = clampVal(camFrame.posY + Math.cos(b.slowTime * 0.09) * 0.16 + pitch * 1.65, -0.35, 3.2);
const camZ = camFrame.posZ;
const targetX = yaw * 2.1;
const targetY = camFrame.lookY + pitch * 1.15;
const targetZ = camFrame.lookZ;
if (camera) {
camera.position.set(orbX, orbY, camZ);
_lookTarget.set(targetX, targetY, targetZ);
camera.lookAt(_lookTarget);
camera.updateMatrixWorld(true);
abyssUniforms.uViewProjMatrix.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
}
abyssUniforms.uCamPos.value.set(orbX, orbY, camZ);
abyssUniforms.uCamTarget.value.set(targetX, targetY, targetZ);
abyssUniforms.uTanHalfFov.value = Math.tan(((camera?.fov || camFrame.vFovDeg) * Math.PI) / 360);
let minClear = 999;
for (let i = 0; i < jellyEntries.length; i++) {
const j = jellyEntries[i];
const sp = j.spec;
const ang = t * sp.speed + sp.phase;
const swimThrust = Math.sin(t * 2.15 + sp.phase * 1.9 - 0.65);
const rawX = sp.cx + Math.sin(ang) * sp.radX + Math.sin(ang * 0.5) * 0.35;
const rawZ = sp.cz + Math.cos(ang * 0.76) * sp.radZ;
const rawY = sp.baseY + Math.sin(ang * 1.18) * 0.68 + swimThrust * 0.12;
const bellRadius = 0.94 * sp.scale;
const safe = enforceJellyfishClearance(rawX, rawY, rawZ, chimneyMeta, 1.85, bellRadius);
j.lastClearance = safe.clearance;
if (safe.clearance < minClear) minClear = safe.clearance;
_velVec.set(
(safe.x - j.prevPos.x) / safeDt,
(safe.y - j.prevPos.y) / safeDt,
(safe.z - j.prevPos.z) / safeDt
);
j.prevPos.set(safe.x, safe.y, safe.z);
j.group.position.set(safe.x, safe.y, safe.z);
j.group.rotation.z = clampVal(-Math.cos(ang) * 0.22 - _velVec.x * 0.04, -0.34, 0.34);
j.group.rotation.x = clampVal(Math.sin(ang * 0.76) * 0.14 + _velVec.z * 0.04, -0.26, 0.26);
j.group.rotation.y = ang * 0.28 + sp.phase;
const camDist = Math.hypot(safe.x - orbX, safe.y - orbY, safe.z - camZ);
const fogFade = clampVal(1.0 - Math.max(0, camDist - 15.0) / 14.0, 0.15, 1.0);
const alpha = computeJellyfishLifecycleAlpha(t, sp.phase, sp.cycle, fogFade);
const dAlpha = Math.abs(alpha - j.lastAlpha);
if (dAlpha > maxAlphaStepObserved && t > 0.1) maxAlphaStepObserved = dAlpha;
j.lastAlpha = alpha;
j.bellMat.uniforms.uTime.value = t;
j.bellMat.uniforms.uOpacity.value = alpha;
j.bellMat.uniforms.uBioPulse.value = drive.bioPulse;
j.bellMat.uniforms.uCombSpark.value = drive.combSpark;
j.bellMat.uniforms.uTintStrength.value = tintStr;
if (hasTint) j.bellMat.uniforms.uTintColor.value.set(colorTintHex);
j.organMat.uniforms.uTime.value = t;
j.organMat.uniforms.uOpacity.value = alpha;
j.organMat.uniforms.uBioPulse.value = drive.bioPulse;
j.organMat.uniforms.uTintStrength.value = tintStr;
if (hasTint) j.organMat.uniforms.uTintColor.value.set(colorTintHex);
j.appendMat.uniforms.uTime.value = t;
j.appendMat.uniforms.uOpacity.value = alpha;
j.appendMat.uniforms.uBioPulse.value = drive.bioPulse;
j.appendMat.uniforms.uTintStrength.value = tintStr;
j.appendMat.uniforms.uVelDrift.value.set(
clampVal(_velVec.x, -1.5, 1.5),
clampVal(_velVec.y, -1.0, 1.0),
clampVal(_velVec.z, -1.5, 1.5)
);
if (hasTint) j.appendMat.uniforms.uTintColor.value.set(colorTintHex);
if (i < 4) {
jellyLightPositions[i].set(safe.x, safe.y, safe.z);
const pal = jellyPalettes[sp.pal % jellyPalettes.length];
jellyLightColors[i].setHex(pal.rim);
if (hasTint) jellyLightColors[i].lerp(abyssUniforms.uTintColor.value, tintStr * 0.65);
}
}
lastMinClearance = minClear;
snowMat.uniforms.uTime.value = t;
snowMat.uniforms.uBioPulse.value = drive.bioPulse;
snowMat.uniforms.uPixelRatio.value = Math.min(2.0, pixelRatio || 1.0);
return {
anamorphic: 0.08 + drive.bioPulse * 0.06,
};
},
preRender(ren, _cam, { qualityTier: liveTier = 0, isSoftwareGl: sw = false, dt = 1 / 60, time = 0 } = {}) {
const reallocated = solver.syncBudget(ren, { aspect: 1.6, qualityTier: liveTier, isSoftwareGl: sw });
if (reallocated) {
solver.warmup(ren, sw ? 56 : 80, (s, _i, _tot, t) => {
configureHydrothermalPlumeEmitters(s, t + 1.0, lastDrive);
}, 1 / 48);
}
solver.step(ren, dt, time);
syncFluidBindings();
},
getFluidTelemetry() {
return solver.getTelemetry();
},
getSceneMetrics() {
const fluid = solver.getTelemetry();
return {
pipeline: 'hybrid-raymarch-cfd-3d-jellyfish',
chimneyCount: chimneyMeta.length,
jellyCount: jellyEntries.length,
minJellyClearance: Number(lastMinClearance.toFixed(3)),
zeroRockClipping: lastMinClearance >= 1.5,
maxAlphaStep: Number(maxAlphaStepObserved.toFixed(5)),
cfdGrid: [fluid.velWidth, fluid.velHeight],
cfdDyeGrid: [fluid.dyeWidth, fluid.dyeHeight],
jacobiIterations: fluid.jacobiIterations,
cfdStepCount: fluid.stepCount,
solidSteps: activeBudget.solidSteps,
plumeSteps: activeBudget.plumeSteps,
resolution: [lastResolutionW, lastResolutionH],
chimneysWorld: chimneyMeta.map((c) => ({ x: c.x, baseY: Number(c.baseY.toFixed(2)), topY: Number((c.baseY + c.height).toFixed(2)), z: c.z })),
jelliesWorld: jellyEntries.map((j) => ({
x: Number(j.group.position.x.toFixed(2)),
y: Number(j.group.position.y.toFixed(2)),
z: Number(j.group.position.z.toFixed(2)),
scale: j.spec.scale,
alpha: Number(j.lastAlpha.toFixed(3)),
clearance: Number(j.lastClearance.toFixed(3)),
})),
};
},
dispose() {
solver.dispose();
disposables.forEach((d) => d.dispose?.());
},
};
}

return { HYDROTHERMAL_CHIMNEYS, getAbyssTerrainHeight, getSeafloorAndVentHeight, enforceJellyfishClearance, computeJellyfishLifecycleAlpha, computeUltrawideAbyssCamera, computeHydrothermalAudioDrive, getHydrothermalRaymarchBudget, buildHydrothermalVentsScene };
})();
if(!__mods["cinema-scenes-rebuilds.js"])__mods["cinema-scenes-rebuilds.js"]=(function(){
const __re0 = __mods["cinema-sony-turntable.js"];
const __re1 = __mods["cinema-metro-monorail.js"];
const __re2 = __mods["cinema-orbital-observatory.js"];
const __re3 = __mods["cinema-subglacial-cavern.js"];
const __re4 = __mods["cinema-hydrothermal-vents.js"];

return Object.assign({}, { buildSonyTurntableScene: __re0.buildSonyTurntableScene, computeTurntableTonearmAngle: __re0.computeTurntableTonearmAngle }, { buildMetroMonorailScene: __re1.buildMetroMonorailScene, MONORAIL_SPEC: __re1.MONORAIL_SPEC, evalViaductCurve: __re1.evalViaductCurve, evalTrackPoint: __re1.evalTrackPoint, computeMonorailTrainKinematics: __re1.computeMonorailTrainKinematics, computeMonorailAudioDrive: __re1.computeMonorailAudioDrive, updateMonorailSpectrumBands: __re1.updateMonorailSpectrumBands, computeMonorailCameraPose: __re1.computeMonorailCameraPose }, { buildOrbitalObservatoryScene: __re2.buildOrbitalObservatoryScene, ORBITAL_CUPOLA_SPEC: __re2.ORBITAL_CUPOLA_SPEC, computeOrbitalAudioDrive: __re2.computeOrbitalAudioDrive, computeOrbitalCameraPose: __re2.computeOrbitalCameraPose, updateOrbitalSillHarmonics: __re2.updateOrbitalSillHarmonics }, { buildSubglacialCavernScene: __re3.buildSubglacialCavernScene, computeSubglacialCeilingHeight: __re3.computeSubglacialCeilingHeight, getSubglacialTunnelCenterX: __re3.getSubglacialTunnelCenterX, updateSubglacialSpectrumBands: __re3.updateSubglacialSpectrumBands, computeSubglacialCamera: __re3.computeSubglacialCamera, getSubglacialRaymarchBudget: __re3.getSubglacialRaymarchBudget }, { buildHydrothermalVentsScene: __re4.buildHydrothermalVentsScene, getAbyssTerrainHeight: __re4.getAbyssTerrainHeight, getSeafloorAndVentHeight: __re4.getSeafloorAndVentHeight, enforceJellyfishClearance: __re4.enforceJellyfishClearance, computeUltrawideAbyssCamera: __re4.computeUltrawideAbyssCamera }, {});
})();
if(!__mods["cinema-camera.js"])__mods["cinema-camera.js"]=(function(){
const THREE = __mods["../../node_modules/three/build/three.module.js"];
function computeBenchCameraFraming({
heroHalfHeight = 3.25,
heroHalfWidth = 3.95,
vFovDeg = 32,
aspect = 16 / 9,
verticalMargin = 1.18,
horizontalMargin = 1.12,
} = {}) {
const safeAspect = Math.max(0.75, Math.min(4.2, Number(aspect) || 16 / 9));
const halfFovRad = ((vFovDeg * 0.5) * Math.PI) / 180;
const tanV = Math.tan(halfFovRad);
const tanH = tanV * safeAspect;
const distForHeight = (heroHalfHeight * verticalMargin) / tanV;
const distForWidth = (heroHalfWidth * horizontalMargin) / tanH;
const distance = Math.max(distForHeight, distForWidth);
const visibleHalfHeight = distance * tanV;
const visibleHalfWidth = distance * tanH;
return {
distance,
visibleHalfHeight,
visibleHalfWidth,
aspect: safeAspect,
};
}
class CinemaCameraRig {
constructor(options = {}) {
this.mode = options.mode || 'bench';
this.baseTarget = new THREE.Vector3(
options.targetX ?? 0,
options.targetY ?? 0,
options.targetZ ?? 0
);
this.heroHalfHeight = options.heroHalfHeight ?? 3.25;
this.heroHalfWidth = options.heroHalfWidth ?? 3.95;
this.vFovDeg = options.vFovDeg ?? 32;
this.verticalMargin = options.verticalMargin ?? 1.16;
this.horizontalMargin = options.horizontalMargin ?? 1.12;
this.parallaxYawMax = options.parallaxYawMax ?? 0.10;
this.parallaxPitchMax = options.parallaxPitchMax ?? 0.065;
this.breathAmp = options.breathAmp ?? 0.032;
this.lookOffsetX = options.lookOffsetX ?? 0;
this.lookOffsetY = options.lookOffsetY ?? 0;
this._lookVec = new THREE.Vector3();
}
update(camera, {
time = 0,
slowTime = 0,
aspect = 16 / 9,
yaw = 0,
pitch = 0,
tremorX = 0,
tremorY = 0,
tremorZ = 0,
adaptiveDist = 14,
} = {}) {
if (this.mode === 'bench') {
const framing = computeBenchCameraFraming({
heroHalfHeight: this.heroHalfHeight,
heroHalfWidth: this.heroHalfWidth,
vFovDeg: this.vFovDeg,
aspect,
verticalMargin: this.verticalMargin,
horizontalMargin: this.horizontalMargin,
});
const clampedYaw = Math.max(-this.parallaxYawMax, Math.min(this.parallaxYawMax, yaw * 0.24));
const clampedPitch = Math.max(-this.parallaxPitchMax, Math.min(this.parallaxPitchMax, pitch * 0.20));
const breathX = Math.sin(time * 0.34) * this.breathAmp;
const breathY = Math.cos(time * 0.27) * this.breathAmp * 0.65;
const dist = framing.distance;
const wideFactor = Math.max(0, Math.min(1, (aspect - 1.38) / 1.1));
const cx = this.baseTarget.x + this.lookOffsetX * wideFactor;
const cy = this.baseTarget.y + this.lookOffsetY;
const cz = this.baseTarget.z;
const sinY = Math.sin(clampedYaw);
const cosY = Math.cos(clampedYaw);
const sinP = Math.sin(clampedPitch);
const cosP = Math.cos(clampedPitch);
camera.position.set(
cx + sinY * cosP * dist + breathX,
cy + sinP * dist + breathY,
cz + cosY * cosP * dist
);
this._lookVec.set(cx, cy, cz);
camera.lookAt(this._lookVec);
return framing;
}
const driftYaw = Math.sin(slowTime * 0.14) * 0.18 + yaw * 0.55;
const elev = this.baseTarget.y + 3.0 + Math.sin(slowTime * 0.11) * 0.6 + pitch * 4.0;
camera.position.set(
this.baseTarget.x + Math.sin(driftYaw) * adaptiveDist + tremorX * 8.0,
elev + tremorY * 8.0,
this.baseTarget.z + Math.cos(driftYaw) * adaptiveDist + tremorZ * 6.0
);
this._lookVec.set(
this.baseTarget.x + tremorX * 2.5,
this.baseTarget.y + tremorY * 2.5,
this.baseTarget.z
);
camera.lookAt(this._lookVec);
return { distance: adaptiveDist, aspect };
}
}

return { CinemaCameraRig, computeBenchCameraFraming };
})();
if(!__mods["crt-beam-engine.js"])__mods["crt-beam-engine.js"]=(function(){
const THREE = __mods["../../node_modules/three/build/three.module.js"];
const { tileableFbm2D } = __mods["cinema-math.js"];
const PHOSPHOR_PROFILES = Object.freeze({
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
cascadeCoupling: 1.15,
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
const TRACE_MODES = Object.freeze({
XY: 0,
DUAL_TRACE: 1,
POLAR_VECTOR: 2,
SWEPT_SPECTRUM: 3,
P7_CASCADE_XY: 4,
});
function stepPhosphorDecayCpu(state, excitation = 0, dt = 1 / 60, profileName = 'P7', decayMul = 1.0) {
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
const r = nextFast * prof.fastColor[0] + nextSlow * prof.slowColor[0];
const g = nextFast * prof.fastColor[1] + nextSlow * prof.slowColor[1];
const b = nextFast * prof.fastColor[2] + nextSlow * prof.slowColor[2];
state.fast = nextFast;
state.slow = nextSlow;
return { fast: nextFast, slow: nextSlow, r, g, b };
}
class CrtBeamEngine {
constructor(renderer, options = {}) {
this.renderer = renderer;
this.isSoftwareGl = Boolean(options.isSoftwareGl);
this.hdrFloatSupported = options.hdrFloatSupported !== false;
this.profile = PHOSPHOR_PROFILES[options.phosphor] || PHOSPHOR_PROFILES.P31;
this.traceMode = options.traceMode ?? TRACE_MODES.XY;
this.aspect = options.tubeAspect ?? 1.0;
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
this._orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
this._quadGeo = new THREE.PlaneGeometry(2, 2);
const totalInstances = this.segments * 2;
const segGeo = new THREE.InstancedBufferGeometry();
const baseQuad = new THREE.PlaneGeometry(1, 1);
segGeo.index = baseQuad.index;
segGeo.attributes.position = baseQuad.attributes.position;
segGeo.attributes.uv = baseQuad.attributes.uv;
baseQuad.dispose();
const aSegMeta = new Float32Array(totalInstances * 3);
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
const pu = this._persistMat.uniforms;
pu.uPrevPersist.value = this.persistA.texture;
pu.uBeamTex.value = this.beamRT.texture;
pu.uDt.value = Math.max(0.002, Math.min(0.05, dt));
pu.uDecayMul.value = decayMul;
renderer.setRenderTarget(this.persistB);
renderer.clear(true, false, false);
renderer.render(this._persistScene, this._orthoCam);
const tmp = this.persistA;
this.persistA = this.persistB;
this.persistB = tmp;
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
geo.dispose();
const positions = [];
const uvs = [];
const indices = [];
for (let r = 0; r <= ringSegs; r++) {
const frac = r / ringSegs;
const rad = frac * radius;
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
const segX = 48;
const segY = 40;
const plane = new THREE.PlaneGeometry(width, height, segX, segY);
const pos = plane.attributes.position;
for (let i = 0; i < pos.count; i++) {
const x = pos.getX(i);
const y = pos.getY(i);
const nx = x / (width * 0.5);
const ny = y / (height * 0.5);
const r2 = Math.min(1.35, nx * nx * 0.85 + ny * ny * 0.85);
const z = bulge * Math.max(0, 1.0 - r2 * 0.72);
pos.setZ(i, z);
}
plane.computeVertexNormals();
return plane;
}
function createGraticuleTexture(renderer, drawFn, { width = 1024, height = 1024 } = {}) {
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
function createCrtTubeAssembly(renderer, {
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
gratMesh.position.z = 0.068;
group.add(gratMesh);
}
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
function createInstrumentMetalPBR(renderer, {
style = 'brushed-gold',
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
const streak = tileableFbm2D(u * 0.14, v * 8.0, 4, 2, 41);
const micro = tileableFbm2D(u * 0.5, v * 16.0, 4, 2, 97);
h = streak * 0.72 + micro * 0.28;
rMod = (h - 0.5) * 0.08;
} else if (style === 'crinkle-steel') {
const c1 = tileableFbm2D(u, v, 10, 3, 151);
const c2 = tileableFbm2D(u + 0.3, v + 0.17, 18, 2, 223);
h = Math.sin(c1 * 8.0 + c2 * 4.0) * 0.22 + c2 * 0.44 + 0.34;
rMod = (0.5 - h) * 0.12;
} else if (style === 'broadcast-slate') {
const bead = tileableFbm2D(u, v, 12, 2, 317);
h = 0.5 + (bead - 0.5) * 0.45;
rMod = (bead - 0.5) * 0.07;
} else {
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
function createFaceplateLegendTexture(renderer, width, height, drawFn) {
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
function createSculptedKnobGeometry({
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
geo.rotateX(Math.PI * 0.5);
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
function createCrtBezelGeometry({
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
function createScopeStudioLighting(scene, {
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
hemi.intensity = 0.18;
keyLight.color.setHex(0xfff6e8);
keyLight.intensity = keyIntensity * 1.42;
rimLight.color.setHex(0x78b0ff);
rimLight.intensity = rimIntensity * 1.15;
fillLight.intensity = 0.16;
} else if (stageRig === 2) {
hemi.intensity = 0.28;
keyLight.color.setHex(0x64d2ff);
keyLight.intensity = keyIntensity * 1.15;
rimLight.color.setHex(0xff5a7a);
rimLight.intensity = rimIntensity * 1.55;
fillLight.intensity = 0.34;
} else if (stageRig === 3) {
hemi.intensity = 0.05;
keyLight.color.setHex(0xc8d4e8);
keyLight.intensity = keyIntensity * 0.22;
rimLight.color.setHex(0x526488);
rimLight.intensity = rimIntensity * 0.28;
fillLight.intensity = 0.04;
} else {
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

return { PHOSPHOR_PROFILES, TRACE_MODES, CrtBeamEngine, stepPhosphorDecayCpu, createGraticuleTexture, createCrtTubeAssembly, createInstrumentMetalPBR, createFaceplateLegendTexture, createSculptedKnobGeometry, createCrtBezelGeometry, createScopeStudioLighting };
})();
if(!__mods["cinema-scenes-batch3.js"])__mods["cinema-scenes-batch3.js"]=(function(){
const THREE = __mods["../../node_modules/three/build/three.module.js"];
const { SCALE_TIERS } = __mods["audio-ballistics.js"];
const { createDeepStarfield } = __mods["cinema-particles.js"];
const { createAtmosphereSky } = __mods["atmosphere-sky.js"];
const { createPlanarReflection, createWetSurfaceMaterial, REFLECTION_EXCLUDE_LAYER } = __mods["planar-reflection.js"];
const { createVolumetricStrataLayer } = __mods["volumetric-strata.js"];
const { NavierStokesSolver } = __mods["fluid-solver.js"];
const { CinemaCameraRig } = __mods["cinema-camera.js"];
const { CrtBeamEngine } = __mods["crt-beam-engine.js"];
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
function computeKyotoTerrainHeight(x, z) {
const pathHalfW = 2.35 + Math.sin(z * 0.14) * 0.25;
const distPath = Math.max(0, Math.abs(x) - pathHalfW);
const bankSlope = Math.min(3.6, Math.pow(distPath * 0.22, 1.45) * 2.8);
const undulation = (Math.sin(x * 0.34 + z * 0.22) * 0.32 + Math.cos(x * 0.52 - z * 0.41) * 0.18) * Math.min(1, distPath * 0.35);
return bankSlope + undulation;
}
function computeBambooSwayOffset(yNorm, time, windAmp = 0.42, phase = 0) {
const yn = Math.max(0, Math.min(1.5, Number(yNorm) || 0));
const bend = yn * yn;
const gust = Math.sin(time * 0.85 + phase) + 0.36 * Math.sin(time * 1.92 + phase * 1.7);
const cross = Math.cos(time * 0.63 + phase * 1.3) * 0.45;
return {
dx: (bend * windAmp * gust) || 0,
dz: (bend * windAmp * cross) || 0,
};
}
function computeVeniceCanalWave(x, z, time, swellAmp = 0.085) {
const w1 = Math.sin(z * 0.62 + time * 1.15 + x * 0.18);
const w2 = Math.cos(x * 0.85 - time * 0.92 + z * 0.34) * 0.55;
const w3 = Math.sin((x + z) * 1.35 + time * 1.65) * 0.22;
const y = (w1 + w2 + w3) * swellAmp;
const pitch = (Math.cos(z * 0.62 + time * 1.15 + x * 0.18) * 0.62) * swellAmp * 0.45;
const roll = (-Math.sin(x * 0.85 - time * 0.92 + z * 0.34) * 0.85) * swellAmp * 0.55;
return { y, pitch, roll };
}
function computeNfwHaloDensity(r, rs = 1.25) {
const safeR = Math.max(0.08, Math.abs(Number(r) || 0));
const safeRs = Math.max(0.1, Number(rs) || 1.25);
const x = safeR / safeRs;
return 1.0 / (x * (1.0 + x) * (1.0 + x));
}
function computeLigoQuadrupoleStrain(x, z, time = 0, {
sep = 2.85,
omega = 0.85,
wellDepth = 2.95,
wellRadius = 1.35,
strainAmp = 0.62,
kWave = 0.92,
} = {}) {
const orbitAngle = time * omega;
const bx1 = Math.cos(orbitAngle) * sep;
const bz1 = Math.sin(orbitAngle) * sep;
const bx2 = -bx1;
const bz2 = -bz1;
const d1 = Math.hypot(x - bx1, z - bz1);
const d2 = Math.hypot(x - bx2, z - bz2);
const well1 = -wellDepth / Math.sqrt(d1 * d1 + wellRadius * wellRadius);
const well2 = -wellDepth / Math.sqrt(d2 * d2 + wellRadius * wellRadius);
const r = Math.hypot(x, z);
const phi = Math.atan2(z, x);
const spiralEnv = Math.min(1.0, Math.max(0.0, (r - sep * 0.55) / (sep * 1.15)));
const decay = 1.0 / Math.sqrt(r + 1.85);
const wave = strainAmp * spiralEnv * decay * Math.cos(2.0 * phi - kWave * r + 2.0 * orbitAngle);
return {
y: well1 + well2 + wave,
strain: wave,
well: well1 + well2,
bh1: [bx1, bz1],
bh2: [bx2, bz2],
};
}
function computeLorentzHelixPoint(s, {
radius = 2.2,
charge = 1,
phi0 = 0,
vz = 3.2,
} = {}) {
const q = charge >= 0 ? 1 : -1;
const safeR = Math.max(0.2, Number(radius) || 2.2);
const t = Number(s) || 0;
return {
x: safeR * (Math.cos(q * t + phi0) - Math.cos(phi0)),
y: safeR * (Math.sin(q * t + phi0) - Math.sin(phi0)),
z: vz * t,
};
}
function computeBatch3CameraFraming(aspect = 16 / 9, {
heroHalfWidth = 6.5,
heroHalfHeight = 3.8,
vFovDeg = 46,
minDist = 8.0,
maxDist = 36.0,
} = {}) {
const safeAspect = Math.max(0.85, Math.min(4.2, Number(aspect) || 16 / 9));
const halfFovRad = ((vFovDeg * 0.5) * Math.PI) / 180;
const tanV = Math.tan(halfFovRad);
const tanH = tanV * safeAspect;
const distH = heroHalfHeight / tanV;
const distW = heroHalfWidth / tanH;
const distance = Math.max(minDist, Math.min(maxDist, Math.max(distH, distW)));
const wideFactor = Math.max(0, Math.min(1, (safeAspect - 1.33) / 2.2));
return {
distance,
aspect: safeAspect,
wideFactor,
visibleHalfWidth: distance * tanH,
visibleHalfHeight: distance * tanV,
};
}
function createVeniceObstacleTexture(mooringPoles) {
const size = 128;
const data = new Uint8Array(size * size * 4);
for (let y = 0; y < size; y++) {
const v = y / (size - 1);
const wz = 14.0 - v * 52.0;
for (let x = 0; x < size; x++) {
const u = x / (size - 1);
const wx = (u - 0.5) * 24.0;
let obs = 0.0;
if (Math.abs(wx) > 7.6) {
obs = Math.max(obs, Math.min(1.0, (Math.abs(wx) - 7.6) * 0.85));
}
const dzBridge = Math.abs(wz + 15.5);
if (dzBridge < 2.2 && Math.abs(wx) > 5.5) {
obs = 1.0;
}
const gdx = (wx - 2.15) / 1.05;
const gdz = (wz - 0.85) / 3.4;
if (gdx * gdx + gdz * gdz < 1.0) {
obs = Math.max(obs, 0.92);
}
for (let i = 0; i < mooringPoles.length; i++) {
const p = mooringPoles[i];
const d = Math.hypot(wx - p.x, wz - p.z);
if (d < 0.72) {
obs = Math.max(obs, 1.0 - d / 0.72);
}
}
const idx = (y * size + x) * 4;
const byte = Math.round(Math.min(1, obs) * 255);
data[idx] = byte;
data[idx + 1] = byte;
data[idx + 2] = byte;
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
function buildKyotoBambooRainScene(scene, library, options = {}) {
const disposables = [];
const track = (obj) => {
if (obj) disposables.push(obj);
return obj;
};
const rand = mulberry32(410927);
const hdrFloatSupported = options.hdrFloatSupported !== false;
scene.background = new THREE.Color(0x061018);
scene.fog = new THREE.FogExp2(0x0b1c28, 0.020);
if (library.envRT?.texture) scene.environment = library.envRT.texture;
const sunDir = new THREE.Vector3(-0.14, 0.27, -0.95).normalize();
const sky = track(createAtmosphereSky({
radius: 260,
sunDir: [sunDir.x, sunDir.y, sunDir.z],
sunIntensity: 0.85,
sunDiscSize: 0.036,
turbidity: 3.0,
mieG: 0.78,
horizonHaze: 0.68,
horizonColor: 0x183848,
zenithTint: 0x050e1a,
alpenglowColor: 0x2e6472,
alpenglowStrength: 0.36,
starIntensity: 0.45,
nightFloor: 0.52,
}));
scene.add(sky.mesh);
const hemiLight = new THREE.HemisphereLight(0x5b96b0, 0x0e1c22, 1.15);
scene.add(hemiLight);
const moonLight = new THREE.DirectionalLight(0x9cd4f2, 1.75);
moonLight.position.set(-10, 22, -26);
scene.add(moonLight);
const lanternPos = new THREE.Vector3(-2.75, 1.85, 2.35);
const lanternLight = new THREE.PointLight(0xff9c3b, 16.0, 20.0, 1.6);
lanternLight.position.copy(lanternPos);
scene.add(lanternLight);
const toriiLight = new THREE.PointLight(0xff9234, 24.0, 30.0, 1.45);
toriiLight.position.set(0.0, 4.4, -10.8);
scene.add(toriiLight);
const shrineBackGlow = new THREE.PointLight(0x4698b4, 22.0, 34.0, 1.4);
shrineBackGlow.position.set(0.0, 3.8, -20.5);
scene.add(shrineBackGlow);
const fillLanternR = new THREE.PointLight(0xffa448, 10.5, 18.0, 1.65);
fillLanternR.position.set(3.35, 2.0, -3.55);
scene.add(fillLanternR);
const planarRefl = track(createPlanarReflection({
yLevel: 0.02,
hdrFloatSupported,
clipBias: 0.008,
}));
const wetMatPack = createWetSurfaceMaterial({
reflectionTexture: planarRefl.texture,
textureMatrix: planarRefl.textureMatrix,
normalMap: library.basalt.normalMap,
roughnessMap: library.basalt.roughnessMap,
mode: 'rain-asphalt',
rippleIntensity: 1.0,
reflectStrength: 0.90,
roughnessScale: 0.22,
distortion: 0.026,
baseColor: new THREE.Color(0x0c161c),
fogColor: new THREE.Color(0x0b1c28),
fogDensity: 0.020,
accentLightPos: lanternPos.clone(),
accentLightColor: new THREE.Color(0xff9c3b),
secondLightColor: new THREE.Color(0x52a6c4),
});
track(wetMatPack.material);
const pathGeo = track(new THREE.PlaneGeometry(52, 68, 1, 1));
pathGeo.rotateX(-Math.PI * 0.5);
const pathMesh = new THREE.Mesh(pathGeo, wetMatPack.material);
pathMesh.position.set(0, 0.02, -16);
scene.add(pathMesh);
const stoneGeo = track(new THREE.BoxGeometry(1.0, 0.07, 1.0));
const stoneMat = track(new THREE.MeshStandardMaterial({
color: 0x2a363c,
map: library.basalt.map,
normalMap: library.basalt.normalMap,
normalScale: new THREE.Vector2(0.45, 0.45),
roughness: 0.24,
metalness: 0.08,
}));
const stoneCount = 34;
const stones = new THREE.InstancedMesh(stoneGeo, stoneMat, stoneCount);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
for (let i = 0; i < stoneCount; i++) {
const z = 7.5 - i * 1.15;
const x = Math.sin(z * 0.22) * 0.48 + (i % 2 === 0 ? -0.52 : 0.52);
_e.set(0, (rand() - 0.5) * 0.14, 0);
_q.setFromEuler(_e);
_s.set(1.25 + rand() * 0.45, 1.0, 0.78 + rand() * 0.26);
_v.set(x, 0.015, z);
_m.compose(_v, _q, _s);
stones.setMatrixAt(i, _m);
}
stones.instanceMatrix.needsUpdate = true;
scene.add(stones);
const bankGeo = track(new THREE.PlaneGeometry(68, 66, 72, 64));
bankGeo.rotateX(-Math.PI * 0.5);
const bPos = bankGeo.attributes.position;
for (let i = 0; i < bPos.count; i++) {
const x = bPos.getX(i);
const z = bPos.getZ(i) - 15;
const h = computeKyotoTerrainHeight(x, z);
const y = Math.abs(x) < 2.25 ? -0.18 : h - 0.06;
bPos.setXYZ(i, x, y, z);
}
bankGeo.computeVertexNormals();
const mossMat = track(new THREE.MeshStandardMaterial({
color: 0x1a3829,
map: library.alpineLimestone.map,
normalMap: library.alpineLimestone.normalMap,
normalScale: new THREE.Vector2(0.7, 0.7),
roughness: 0.74,
metalness: 0.04,
}));
const bankMesh = new THREE.Mesh(bankGeo, mossMat);
scene.add(bankMesh);
const graniteMat = track(new THREE.MeshStandardMaterial({
color: 0x525d62,
map: library.basalt.map,
normalMap: library.basalt.normalMap,
normalScale: new THREE.Vector2(0.55, 0.55),
roughness: 0.58,
metalness: 0.08,
}));
const shojiGlowMat = track(new THREE.MeshBasicMaterial({
color: new THREE.Color(1.95, 1.12, 0.36),
}));
function buildToroLantern(lx, lz, scale = 1.0) {
const g = new THREE.Group();
const gy = Math.max(0.02, computeKyotoTerrainHeight(lx, lz) - 0.05);
g.position.set(lx, gy, lz);
g.scale.setScalar(scale);
const kiso = new THREE.Mesh(track(new THREE.CylinderGeometry(0.56, 0.68, 0.28, 6)), graniteMat);
kiso.position.y = 0.14;
g.add(kiso);
const sao = new THREE.Mesh(track(new THREE.CylinderGeometry(0.21, 0.27, 1.15, 10)), graniteMat);
sao.position.y = 0.85;
g.add(sao);
const chudai = new THREE.Mesh(track(new THREE.CylinderGeometry(0.52, 0.30, 0.24, 6)), graniteMat);
chudai.position.y = 1.52;
g.add(chudai);
const core = new THREE.Mesh(track(new THREE.CylinderGeometry(0.26, 0.26, 0.48, 6)), shojiGlowMat);
core.position.y = 1.88;
g.add(core);
const postGeo = track(new THREE.BoxGeometry(0.065, 0.52, 0.065));
const posts = new THREE.InstancedMesh(postGeo, graniteMat, 6);
for (let p = 0; p < 6; p++) {
const a = (p / 6) * Math.PI * 2;
_v.set(Math.cos(a) * 0.34, 1.88, Math.sin(a) * 0.34);
_q.identity();
_s.set(1, 1, 1);
_m.compose(_v, _q, _s);
posts.setMatrixAt(p, _m);
}
posts.instanceMatrix.needsUpdate = true;
g.add(posts);
const kasa = new THREE.Mesh(track(new THREE.ConeGeometry(0.84, 0.42, 6)), graniteMat);
kasa.position.y = 2.34;
g.add(kasa);
const rim = new THREE.Mesh(track(new THREE.CylinderGeometry(0.76, 0.88, 0.08, 6)), graniteMat);
rim.position.y = 2.15;
g.add(rim);
const hoju = new THREE.Mesh(track(new THREE.SphereGeometry(0.14, 12, 10)), graniteMat);
hoju.scale.set(1, 1.38, 1);
hoju.position.y = 2.62;
g.add(hoju);
scene.add(g);
return { group: g, core };
}
buildToroLantern(-2.75, 2.35, 1.05);
buildToroLantern(3.35, -3.55, 0.92);
const vermilionMat = track(new THREE.MeshStandardMaterial({
color: 0xc2281c,
normalMap: library.basalt.normalMap,
normalScale: new THREE.Vector2(0.14, 0.14),
roughness: 0.26,
metalness: 0.12,
emissive: new THREE.Color(0x360805),
emissiveIntensity: 0.55,
}));
const lacquerBlackMat = track(new THREE.MeshStandardMaterial({
color: 0x15181e,
roughness: 0.22,
metalness: 0.38,
}));
const goldTrimMat = track(new THREE.MeshStandardMaterial({
color: 0xe6b454,
roughness: 0.24,
metalness: 0.88,
}));
const toriiGroup = new THREE.Group();
toriiGroup.position.set(0, 0.02, -11.4);
const baseGeo = track(new THREE.CylinderGeometry(0.42, 0.50, 0.85, 16));
const baseL = new THREE.Mesh(baseGeo, lacquerBlackMat);
baseL.position.set(-2.55, 0.42, 0);
const baseR = new THREE.Mesh(baseGeo, lacquerBlackMat);
baseR.position.set(2.55, 0.42, 0);
toriiGroup.add(baseL, baseR);
const pillarGeo = track(new THREE.CylinderGeometry(0.30, 0.36, 6.2, 18));
const pillarL = new THREE.Mesh(pillarGeo, vermilionMat);
pillarL.position.set(-2.45, 3.45, 0);
pillarL.rotation.z = -0.028;
const pillarR = new THREE.Mesh(pillarGeo, vermilionMat);
pillarR.position.set(2.45, 3.45, 0);
pillarR.rotation.z = 0.028;
toriiGroup.add(pillarL, pillarR);
const nuki = new THREE.Mesh(track(new THREE.BoxGeometry(7.2, 0.34, 0.36)), vermilionMat);
nuki.position.set(0, 5.15, 0);
toriiGroup.add(nuki);
const shimaki = new THREE.Mesh(track(new THREE.BoxGeometry(7.9, 0.42, 0.52)), vermilionMat);
shimaki.position.set(0, 6.38, 0);
toriiGroup.add(shimaki);
const kasagiGeo = track(new THREE.BoxGeometry(8.8, 0.30, 0.72, 24, 1, 1));
const kPos = kasagiGeo.attributes.position;
for (let i = 0; i < kPos.count; i++) {
const kx = kPos.getX(i);
const ky = kPos.getY(i);
const lift = Math.pow(Math.abs(kx) / 4.4, 2.3) * 0.62;
kPos.setY(i, ky + lift);
}
kasagiGeo.computeVertexNormals();
const kasagi = new THREE.Mesh(kasagiGeo, lacquerBlackMat);
kasagi.position.set(0, 6.72, 0);
toriiGroup.add(kasagi);
const plaque = new THREE.Mesh(track(new THREE.BoxGeometry(0.76, 1.05, 0.16)), lacquerBlackMat);
plaque.position.set(0, 5.76, 0.06);
const plaqueGold = new THREE.Mesh(track(new THREE.BoxGeometry(0.62, 0.88, 0.19)), goldTrimMat);
plaqueGold.position.set(0, 5.76, 0.06);
toriiGroup.add(plaque, plaqueGold);
const chochinGeo = track(new THREE.SphereGeometry(0.28, 14, 12));
chochinGeo.scale(1, 1.38, 1);
const chochinL = new THREE.Mesh(chochinGeo, shojiGlowMat);
chochinL.position.set(-1.55, 4.52, 0);
const chochinR = new THREE.Mesh(chochinGeo, shojiGlowMat);
chochinR.position.set(1.55, 4.52, 0);
toriiGroup.add(chochinL, chochinR);
scene.add(toriiGroup);
const sanctGroup = new THREE.Group();
sanctGroup.position.set(0, 0.25, -24.5);
const sanctBase = new THREE.Mesh(track(new THREE.BoxGeometry(4.2, 2.2, 3.2)), lacquerBlackMat);
sanctBase.position.y = 1.1;
const sanctWindow = new THREE.Mesh(track(new THREE.PlaneGeometry(1.6, 1.1)), shojiGlowMat);
sanctWindow.position.set(0, 1.35, 1.62);
const sanctRoof = new THREE.Mesh(track(new THREE.ConeGeometry(3.8, 1.55, 4)), lacquerBlackMat);
sanctRoof.rotation.y = Math.PI * 0.25;
sanctRoof.position.y = 2.95;
sanctGroup.add(sanctBase, sanctWindow, sanctRoof);
scene.add(sanctGroup);
const fenceGeo = track(new THREE.CylinderGeometry(0.055, 0.06, 1.0, 8));
const fenceMat = track(new THREE.MeshStandardMaterial({
color: 0x455434,
roughness: 0.42,
metalness: 0.06,
}));
const fencePieces = [];
for (const side of [-1, 1]) {
for (let z = 6.5; z >= -18.5; z -= 2.5) {
const fx = side * (2.65 + Math.sin(z * 0.14) * 0.25);
const fy = computeKyotoTerrainHeight(fx, z);
fencePieces.push({ pos: [fx, fy + 0.65, z], rot: [0, 0, 0], scale: [1.3, 1.35, 1.3] });
if (z > -18.5) {
const nz = z - 2.5;
const nfx = side * (2.65 + Math.sin(nz * 0.14) * 0.25);
const midX = (fx + nfx) * 0.5;
const midZ = (z + nz) * 0.5;
const yawAngle = Math.atan2(nfx - fx, nz - z);
fencePieces.push({ pos: [midX, fy + 1.05, midZ], rot: [Math.PI * 0.5, yawAngle, 0], scale: [0.95, 2.58, 0.95] });
fencePieces.push({ pos: [midX, fy + 0.48, midZ], rot: [Math.PI * 0.5, yawAngle, 0], scale: [0.95, 2.58, 0.95] });
}
}
}
const fenceMesh = new THREE.InstancedMesh(fenceGeo, fenceMat, fencePieces.length);
fencePieces.forEach((fp, i) => {
_e.set(fp.rot[0], fp.rot[1], fp.rot[2]);
_q.setFromEuler(_e);
_v.set(fp.pos[0], fp.pos[1], fp.pos[2]);
_s.set(fp.scale[0], fp.scale[1], fp.scale[2]);
_m.compose(_v, _q, _s);
fenceMesh.setMatrixAt(i, _m);
});
fenceMesh.instanceMatrix.needsUpdate = true;
scene.add(fenceMesh);
const CULM_COUNT = 220;
const culmGeo = track(new THREE.CylinderGeometry(0.11, 0.165, 1.0, 10, 14, false));
culmGeo.translate(0, 0.5, 0);
const aCulmMeta = new Float32Array(CULM_COUNT * 4);
const bambooSpots = [];
for (let i = 0; i < CULM_COUNT; i++) {
const side = i % 2 === 0 ? -1 : 1;
const depthBand = Math.pow(rand(), 0.78);
const z = 7.2 - depthBand * 44.0;
const xSpread = 3.05 + Math.pow(rand(), 1.25) * 24.0;
let cx = side * xSpread + (rand() - 0.5) * 0.9;
if (Math.hypot(cx - lanternPos.x, z - lanternPos.z) < 1.45) {
cx -= 1.5;
}
const cy = computeKyotoTerrainHeight(cx, z) - 0.12;
const height = 11.5 + rand() * 11.5;
const rScale = 0.72 + rand() * 0.68;
const leanX = -side * (0.28 + rand() * 0.65);
const leanZ = (rand() - 0.5) * 0.45;
const phase = rand() * Math.PI * 2;
aCulmMeta[i * 4] = height;
aCulmMeta[i * 4 + 1] = leanX;
aCulmMeta[i * 4 + 2] = leanZ;
aCulmMeta[i * 4 + 3] = phase;
bambooSpots.push({ x: cx, y: cy, z, height, rScale, leanX, leanZ, phase });
}
culmGeo.setAttribute('aCulmMeta', new THREE.InstancedBufferAttribute(aCulmMeta, 4));
const bambooMat = track(new THREE.ShaderMaterial({
uniforms: {
uTime: { value: 0 },
uWindAmp: { value: 0.42 },
uLanternPos: { value: lanternPos.clone() },
uLanternIntensity: { value: 1.0 },
uToriiPos: { value: new THREE.Vector3(0, 4.1, -11.2) },
uMoonDir: { value: sunDir.clone() },
uFogColor: { value: new THREE.Color(0x0b1c28) },
uFogDensity: { value: 0.020 },
uCentroid: { value: 0.45 },
},
vertexShader: `
      attribute vec4 aCulmMeta;
      uniform float uTime;
      uniform float uWindAmp;

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vHeightMeters;
      varying float vSeed;

      void main() {
        float yN = position.y;
        float h = aCulmMeta.x;
        float phase = aCulmMeta.w;

        // Bamboo internode ring bulge every ~0.85m
        float nodeWave = sin(yN * h * 7.2 + phase * 2.0);
        float nodeBulge = 1.0 + 0.14 * pow(max(0.0, nodeWave), 8.0);

        vec3 pLocal = vec3(position.x * nodeBulge, yN, position.z * nodeBulge);
        vec4 wp = modelMatrix * instanceMatrix * vec4(pLocal, 1.0);

        // Euler-Bernoulli y^2 cantilever bending + natural inward arch
        float bend = yN * yN;
        float gust = sin(uTime * 0.85 + phase) + 0.36 * sin(uTime * 1.92 + phase * 1.7);
        float crossW = cos(uTime * 0.63 + phase * 1.3) * 0.45;
        wp.x += bend * (aCulmMeta.y * 1.6 + uWindAmp * gust);
        wp.z += bend * (aCulmMeta.z * 1.4 + uWindAmp * crossW);

        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vHeightMeters = yN * h;
        vSeed = phase;

        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
fragmentShader: `
      precision highp float;
      uniform vec3 uLanternPos;
      uniform float uLanternIntensity;
      uniform vec3 uToriiPos;
      uniform vec3 uMoonDir;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uCentroid;

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vHeightMeters;
      varying float vSeed;

      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 Lmoon = normalize(uMoonDir);

        float nodePhase = fract(vHeightMeters * 1.15 + vSeed * 0.31);
        float groove = smoothstep(0.0, 0.04, nodePhase) * smoothstep(0.11, 0.05, nodePhase);
        float waxRing = smoothstep(0.06, 0.11, nodePhase) * smoothstep(0.18, 0.12, nodePhase);

        vec3 baseGreen = mix(vec3(0.065, 0.18, 0.14), vec3(0.11, 0.27, 0.19), fract(vSeed * 3.17));
        baseGreen = mix(baseGreen, vec3(0.02, 0.05, 0.04), groove * 0.72);
        baseGreen = mix(baseGreen, vec3(0.20, 0.34, 0.28), waxRing * 0.35);

        float ndl = max(0.0, dot(N, Lmoon));
        vec3 Hmoon = normalize(Lmoon + V);
        float specMoon = pow(max(0.0, dot(N, Hmoon)), 42.0) * 0.72;
        float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.0);

        vec3 moonTint = mix(vec3(0.36, 0.68, 0.84), vec3(0.64, 0.88, 0.98), uCentroid);
        vec3 col = baseGreen * (0.34 + 0.92 * ndl * moonTint) + moonTint * (specMoon + fresnel * 0.26);

        vec3 toL = uLanternPos - vWorldPos;
        float distL = length(toL);
        vec3 L1 = toL / max(0.001, distL);
        float atten1 = 1.0 / (1.0 + 0.10 * distL * distL);
        float ndl1 = max(0.0, dot(N, L1));
        vec3 H1 = normalize(L1 + V);
        float spec1 = pow(max(0.0, dot(N, H1)), 28.0) * 0.55;
        col += vec3(1.0, 0.58, 0.20) * uLanternIntensity * atten1 * (baseGreen * 2.2 * ndl1 + spec1 * 0.85);

        vec3 toT = uToriiPos - vWorldPos;
        float distT = length(toT);
        float attenT = 1.0 / (1.0 + 0.045 * distT * distT);
        col += vec3(1.0, 0.45, 0.16) * attenT * max(0.0, dot(N, toT / max(0.001, distT))) * 0.46;

        float camDist = length(cameraPosition - vWorldPos);
        float fogF = 1.0 - exp(-pow(camDist * uFogDensity, 1.32));
        col = mix(col, uFogColor, clamp(fogF, 0.0, 0.92));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
}));
const culmMesh = new THREE.InstancedMesh(culmGeo, bambooMat, CULM_COUNT);
culmMesh.frustumCulled = false;
for (let i = 0; i < CULM_COUNT; i++) {
const b = bambooSpots[i];
_v.set(b.x, b.y, b.z);
_q.identity();
_s.set(b.rScale, b.height, b.rScale);
_m.compose(_v, _q, _s);
culmMesh.setMatrixAt(i, _m);
}
culmMesh.instanceMatrix.needsUpdate = true;
scene.add(culmMesh);
const LEAF_COUNT = 640;
const leafGeo = track(new THREE.PlaneGeometry(1.15, 0.34, 3, 1));
const lPos = leafGeo.attributes.position;
for (let i = 0; i < lPos.count; i++) {
const lx = lPos.getX(i);
const ly = lPos.getY(i);
const taper = 1.0 - Math.pow(Math.abs(lx) / 0.58, 1.8);
lPos.setY(i, ly * Math.max(0.08, taper));
lPos.setZ(i, -lx * lx * 0.28);
}
leafGeo.computeVertexNormals();
const leafMat = track(new THREE.MeshStandardMaterial({
color: 0x1d4a38,
roughness: 0.36,
metalness: 0.05,
side: THREE.DoubleSide,
}));
const leafMesh = new THREE.InstancedMesh(leafGeo, leafMat, LEAF_COUNT);
for (let i = 0; i < LEAF_COUNT; i++) {
const b = bambooSpots[i % bambooSpots.length];
const hFrac = 0.42 + rand() * 0.52;
const ly = b.y + b.height * hFrac;
const lx = b.x + b.leanX * hFrac * hFrac * 1.6 + (rand() - 0.5) * 1.1;
const lz = b.z + b.leanZ * hFrac * hFrac * 1.4 + (rand() - 0.5) * 1.1;
_e.set((rand() - 0.5) * 0.7, rand() * Math.PI * 2, -0.35 + (rand() - 0.5) * 0.6);
_q.setFromEuler(_e);
_s.set(0.8 + rand() * 1.1, 0.8 + rand() * 0.9, 1.0);
_v.set(lx, ly, lz);
_m.compose(_v, _q, _s);
leafMesh.setMatrixAt(i, _m);
}
leafMesh.instanceMatrix.needsUpdate = true;
scene.add(leafMesh);
const mistLayer = track(createVolumetricStrataLayer({
type: 'street-fog',
noise3D: library.noise3D,
blueNoise: library.blueNoise,
center: [0, 2.3, -12.0],
size: [46, 5.4, 34],
density: 0.32,
steps: 22,
sunDir: [sunDir.x, sunDir.y, sunDir.z],
primaryColor: 0x1f5264,
secondaryColor: 0xff9c3b,
accentColor: 0x6fb8cf,
opacity: 0.42,
additive: false,
}));
scene.add(mistLayer.mesh);
const RAIN_COUNT = 1800;
const rainGeo = track(new THREE.PlaneGeometry(0.022, 0.78));
const aRainSeed = new Float32Array(RAIN_COUNT * 4);
for (let i = 0; i < RAIN_COUNT; i++) {
aRainSeed[i * 4] = (rand() - 0.5) * 34.0;
aRainSeed[i * 4 + 1] = rand() * 16.0;
aRainSeed[i * 4 + 2] = 7.5 - rand() * 34.0;
aRainSeed[i * 4 + 3] = 0.72 + rand() * 0.65;
}
rainGeo.setAttribute('aRainSeed', new THREE.InstancedBufferAttribute(aRainSeed, 4));
const rainMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
uniforms: {
uTime: { value: 0 },
uFlux: { value: 0 },
uLanternPos: { value: lanternPos.clone() },
uToriiPos: { value: new THREE.Vector3(0, 4.1, -11.2) },
},
vertexShader: `
      attribute vec4 aRainSeed;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vBright;

      void main() {
        vUv = uv;
        float speed = 13.5 * aRainSeed.w;
        float y = mod(aRainSeed.y - uTime * speed, 16.0);
        float windX = (16.0 - y) * 0.065;
        vec3 center = vec3(aRainSeed.x + windX, y, aRainSeed.z);

        vec3 rawToCam = cameraPosition - center;
        float camDist = max(0.01, length(rawToCam));
        vec3 toCam = rawToCam / camDist;
        vec3 up = normalize(vec3(-0.07, 1.0, 0.0));
        vec3 rawRight = cross(up, toCam);
        float rLen = length(rawRight);
        vec3 right = rLen > 0.001 ? rawRight / rLen : vec3(1.0, 0.0, 0.0);
        vec3 worldPos = center + right * position.x + up * position.y;
        vWorldPos = worldPos;
        vBright = aRainSeed.w;

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uFlux;
      uniform vec3 uLanternPos;
      uniform vec3 uToriiPos;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vBright;

      void main() {
        float xFade = smoothstep(0.0, 0.45, vUv.x) * smoothstep(1.0, 0.55, vUv.x);
        float yFade = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
        float dLantern = length(vWorldPos - uLanternPos);
        float dTorii = length(vWorldPos - uToriiPos);
        float warmGlow = 1.0 / (1.0 + 0.18 * dLantern * dLantern) + 0.7 / (1.0 + 0.09 * dTorii * dTorii);

        vec3 col = mix(vec3(0.45, 0.75, 0.90), vec3(1.15, 0.72, 0.34), clamp(warmGlow * 1.15, 0.0, 1.0));
        float alpha = xFade * yFade * (0.20 + 0.26 * clamp(warmGlow, 0.0, 1.0) + uFlux * 0.24) * vBright;
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
}));
const rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, RAIN_COUNT);
rainMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
rainMesh.frustumCulled = false;
for (let i = 0; i < RAIN_COUNT; i++) {
_m.identity();
rainMesh.setMatrixAt(i, _m);
}
rainMesh.instanceMatrix.needsUpdate = true;
scene.add(rainMesh);
const RING_COUNT = 110;
const ringGeo = track(new THREE.PlaneGeometry(1.0, 1.0));
ringGeo.rotateX(-Math.PI * 0.5);
const aRingSeed = new Float32Array(RING_COUNT * 4);
for (let i = 0; i < RING_COUNT; i++) {
aRingSeed[i * 4] = (rand() - 0.5) * 10.5;
aRingSeed[i * 4 + 1] = 7.0 - rand() * 26.0;
aRingSeed[i * 4 + 2] = rand();
aRingSeed[i * 4 + 3] = 0.55 + rand() * 0.75;
}
ringGeo.setAttribute('aRingSeed', new THREE.InstancedBufferAttribute(aRingSeed, 4));
const ringMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
uniforms: {
uTime: { value: 0 },
uEnergy: { value: 0.35 },
uLanternPos: { value: lanternPos.clone() },
},
vertexShader: `
      attribute vec4 aRingSeed;
      uniform float uTime;
      varying vec2 vUv;
      varying float vLife;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        float life = fract(aRingSeed.z + uTime * (0.65 + aRingSeed.w * 0.35));
        vLife = life;
        float rad = (0.12 + life * 0.62) * aRingSeed.w;
        vec3 wp = vec3(aRingSeed.x + position.x * rad, 0.032, aRingSeed.y + position.z * rad);
        vWorldPos = wp;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uEnergy;
      uniform vec3 uLanternPos;
      varying vec2 vUv;
      varying float vLife;
      varying vec3 vWorldPos;

      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float ring = exp(-pow((d - 0.78) * 14.0, 2.0));
        float inner = exp(-pow((d - 0.48) * 18.0, 2.0)) * 0.45;
        float fade = (1.0 - vLife) * smoothstep(0.0, 0.12, vLife);
        float dL = length(vWorldPos - uLanternPos);
        vec3 col = mix(vec3(0.45, 0.78, 0.92), vec3(1.15, 0.72, 0.30), 1.0 / (1.0 + 0.16 * dL * dL));
        float a = (ring + inner) * fade * (0.28 + uEnergy * 0.45);
        gl_FragColor = vec4(col * a, a);
      }
    `,
}));
const ringMesh = new THREE.InstancedMesh(ringGeo, ringMat, RING_COUNT);
ringMesh.layers.set(REFLECTION_EXCLUDE_LAYER);
ringMesh.frustumCulled = false;
for (let i = 0; i < RING_COUNT; i++) {
_m.identity();
ringMesh.setMatrixAt(i, _m);
}
ringMesh.instanceMatrix.needsUpdate = true;
scene.add(ringMesh);
const lookTarget = new THREE.Vector3(0, 2.55, -11.4);
const godRayOrigin = new THREE.Vector2(0.5, 0.72);
return {
id: 'kyoto-bamboo-rain',
scaleTier: SCALE_TIERS.TIER_2_MEDIUM,
cameraConfig: { fov: 46, near: 0.15, far: 380, minDist: 8.4, maxDist: 16.0, baseDist: 10.6 },
bloomConfig: { strength: 0.52, radius: 0.42, threshold: 0.96 },
getSceneMetrics: () => ({
heroType: 'kyoto-bamboo-shrine',
bambooCulms: CULM_COUNT,
rainStreaks: RAIN_COUNT,
usesPlanarReflection: true,
usesVolumetricStrata: true,
usesAtmosphereSky: true,
}),
preRender(renderer, cam, { qualityTier, isSoftwareGl }) {
planarRefl.render(renderer, scene, cam, pathMesh, { qualityTier, isSoftwareGl });
},
update({ ballistics: b, camera, yaw, pitch, aspect, stageRig = 0 }) {
const framing = computeBatch3CameraFraming(aspect, {
heroHalfWidth: 5.8,
heroHalfHeight: 3.4,
vFovDeg: 46,
minDist: 8.6,
maxDist: 12.2,
});
const sub = b.subEnergy ?? 0;
const flux = b.spectralFlux ?? 0;
const energy = b.energy ?? 0;
const centroid = b.spectralCentroid ?? 0.45;
const lanternRigMul = stageRig === 2 ? 1.45 : stageRig === 3 ? 0.78 : stageRig === 1 ? 1.25 : 1.0;
const moonRigMul = stageRig === 3 ? 1.35 : stageRig === 1 ? 0.75 : 1.0;
const candleBreath = 1.0 + Math.sin(b.time * 4.3) * 0.08 + Math.sin(b.time * 9.7) * 0.04;
const lanternPower = (1.0 + sub * 1.15 + flux * 0.65) * candleBreath * lanternRigMul;
lanternLight.intensity = 15.5 * lanternPower;
toriiLight.intensity = (22.0 + sub * 16.0 + flux * 8.0) * lanternRigMul;
shrineBackGlow.intensity = (20.0 + energy * 12.0) * moonRigMul;
fillLanternR.intensity = 10.0 * lanternPower;
moonLight.intensity = (1.65 + energy * 0.55) * moonRigMul;
shojiGlowMat.color.setRGB(
(1.85 + sub * 0.95 + flux * 0.45) * candleBreath,
(1.04 + sub * 0.52 + flux * 0.28) * candleBreath,
(0.34 + sub * 0.20) * candleBreath
);
const sway = Math.sin(b.time * 1.15) * (0.06 + energy * 0.08);
chochinL.rotation.z = sway;
chochinR.rotation.z = -sway * 0.85;
wetMatPack.uniforms.uTime.value = b.time;
wetMatPack.uniforms.uRippleIntensity.value = 0.82 + sub * 0.85 + flux * 0.55;
wetMatPack.uniforms.uAudioEnergy.value = 0.45 + sub * 0.85 + flux * 0.45;
wetMatPack.uniforms.uReflectStrength.value = 0.88 + (1.0 - energy * 0.15) * 0.10;
bambooMat.uniforms.uTime.value = b.simTime;
bambooMat.uniforms.uWindAmp.value = 0.32 + energy * 0.42 + flux * 0.25;
bambooMat.uniforms.uLanternIntensity.value = lanternPower;
bambooMat.uniforms.uCentroid.value = centroid;
mistLayer.uniforms.uTime.value = b.simTime;
mistLayer.uniforms.uAudioEnergy.value = 0.38 + energy * 0.85;
mistLayer.uniforms.uHighShimmer.value = flux;
mistLayer.uniforms.uOpacity.value = 0.36 + (1.0 - flux * 0.18) * 0.12 + sub * 0.12;
mistLayer.uniforms.uPrimaryColor.value.setRGB(
0.10 + centroid * 0.10,
0.28 + centroid * 0.16,
0.38 + centroid * 0.18
);
rainMat.uniforms.uTime.value = b.simTime;
rainMat.uniforms.uFlux.value = flux;
ringMat.uniforms.uTime.value = b.simTime;
ringMat.uniforms.uEnergy.value = 0.35 + sub * 0.85 + flux * 0.55;
const camYaw = Math.sin(b.slowTime * 0.18) * 0.08 + yaw * 0.34;
const camPitch = Math.cos(b.slowTime * 0.15) * 0.03 + pitch * 0.20;
const camZ = Math.max(8.8, 1.8 + framing.distance * 0.76);
camera.position.set(
Math.sin(camYaw) * 2.0 + b.tremorX * 0.35,
2.15 + camPitch * 1.4 + Math.sin(b.slowTime * 0.35) * 0.08 + b.tremorY * 0.25,
camZ
);
lookTarget.set(Math.sin(camYaw) * 0.55, 2.75 + camPitch * 0.9, -11.4);
camera.lookAt(lookTarget);
camera.updateMatrixWorld();
sky.projectGodRayOrigin(camera, godRayOrigin);
const grVis = Number.isFinite(godRayOrigin.visibility) ? godRayOrigin.visibility : 1.0;
return {
godRayX: Number.isFinite(godRayOrigin.x) ? godRayOrigin.x : 0.46,
godRayY: Number.isFinite(godRayOrigin.y) ? godRayOrigin.y : 0.66,
godRayStrength: (0.20 + flux * 0.22 + energy * 0.10) * moonRigMul * grVis,
godRayColor: 0x8cd1f5,
godRayDecay: 0.955,
heatShimmer: 0.0,
};
},
dispose() {
disposables.forEach((d) => d.dispose?.());
},
};
}
function buildVeniceCanalScene(scene, library, options = {}) {
const disposables = [];
const track = (obj) => {
if (obj) disposables.push(obj);
return obj;
};
const rand = mulberry32(904218);
const hdrFloatSupported = options.hdrFloatSupported !== false;
scene.background = new THREE.Color(0x040a16);
scene.fog = new THREE.FogExp2(0x071326, 0.0145);
if (library.envRT?.texture) scene.environment = library.envRT.texture;
const moonDir = new THREE.Vector3(0.08, 0.34, -0.94).normalize();
const sky = track(createAtmosphereSky({
radius: 320,
sunDir: [moonDir.x, moonDir.y, moonDir.z],
sunIntensity: 0.82,
sunDiscSize: 0.028,
turbidity: 2.2,
mieG: 0.76,
horizonHaze: 0.56,
horizonColor: 0x162e54,
zenithTint: 0x030816,
alpenglowColor: 0x2c4b78,
alpenglowStrength: 0.28,
starIntensity: 0.90,
nightFloor: 0.44,
}));
scene.add(sky.mesh);
const stars = track(createDeepStarfield({ count: 2200, radius: 240, galaxyTilt: 0.35 }));
scene.add(stars.mesh);
const hemiLight = new THREE.HemisphereLight(0x5b82ba, 0x0d1524, 1.05);
scene.add(hemiLight);
const moonLight = new THREE.DirectionalLight(0x9bc4f5, 1.48);
moonLight.position.set(8, 26, -30);
scene.add(moonLight);
const gondolaLampLight = new THREE.PointLight(0xffaa44, 18.0, 18.0, 1.5);
gondolaLampLight.position.set(1.65, 1.85, 3.0);
scene.add(gondolaLampLight);
const bridgeFrontWarm = new THREE.PointLight(0xffb452, 34.0, 28.0, 1.35);
bridgeFrontWarm.position.set(0, 3.8, -11.5);
scene.add(bridgeFrontWarm);
const bridgeApexLight = new THREE.PointLight(0xffb452, 22.0, 26.0, 1.45);
bridgeApexLight.position.set(0, 5.9, -15.2);
scene.add(bridgeApexLight);
const quayLampL = new THREE.PointLight(0xffa038, 18.0, 24.0, 1.55);
quayLampL.position.set(-7.2, 4.2, -2.5);
scene.add(quayLampL);
const quayLampR = new THREE.PointLight(0xffa038, 18.0, 24.0, 1.55);
quayLampR.position.set(7.2, 4.2, -5.5);
scene.add(quayLampR);
const mooringPoles = [
{ x: -6.4, z: 5.5, h: 3.1 },
{ x: -6.1, z: 2.2, h: 2.85 },
{ x: -6.5, z: -4.2, h: 3.0 },
{ x: -6.3, z: -9.8, h: 2.9 },
{ x: 6.3, z: 5.2, h: 3.15 },
{ x: 5.9, z: 2.4, h: 2.85 },
{ x: 6.4, z: -3.2, h: 3.0 },
{ x: 6.2, z: -8.6, h: 2.9 },
{ x: 4.35, z: 2.6, h: 2.75 },
];
const obstacleTex = track(createVeniceObstacleTexture(mooringPoles));
const fluid = options.renderer
? track(new NavierStokesSolver(options.renderer, {
profile: 'ocean',
aspect: 0.72,
qualityTier: options.qualityTier || 'high',
isSoftwareGl: Boolean(options.isSoftwareGl),
obstacleTex,
baseVelHeight: 160,
dyeMultiplier: 2,
jacobiIterations: 18,
}))
: null;
const planarRefl = track(createPlanarReflection({
yLevel: 0.0,
hdrFloatSupported,
clipBias: 0.008,
}));
const canalGeo = track(new THREE.PlaneGeometry(34, 72, 112, 112));
canalGeo.rotateX(-Math.PI * 0.5);
const canalMat = track(new THREE.ShaderMaterial({
uniforms: {
uTime: { value: 0 },
uFluidNormalTex: { value: fluid ? fluid.normalTexture : library.basalt.normalMap },
uFluidScalarTex: { value: fluid ? fluid.scalarTexture : library.noiseLut },
uHasFluid: { value: fluid ? 1.0 : 0.0 },
uReflectionTex: { value: planarRefl.texture },
uTextureMatrix: { value: planarRefl.textureMatrix },
uSwell: { value: 0.14 },
uTungstenGain: { value: 1.0 },
uCentroid: { value: 0.45 },
uFogColor: { value: new THREE.Color(0x071326) },
uFogDensity: { value: 0.0145 },
uMoonDir: { value: moonDir.clone() },
},
vertexShader: `
      uniform float uTime;
      uniform float uSwell;
      uniform mat4 uTextureMatrix;

      varying vec3 vWorldPos;
      varying vec4 vReflCoord;
      varying vec2 vFluidUv;

      void main() {
        vec3 p = position;
        p.z -= 16.0;

        float w1 = sin(p.z * 0.62 + uTime * 1.15 + p.x * 0.18);
        float w2 = cos(p.x * 0.85 - uTime * 0.92 + p.z * 0.34) * 0.55;
        p.y += (w1 + w2) * uSwell * 0.45;

        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vReflCoord = uTextureMatrix * wp;
        vFluidUv = vec2((wp.x / 24.0) + 0.5, (14.0 - wp.z) / 52.0);

        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform sampler2D uFluidNormalTex;
      uniform sampler2D uFluidScalarTex;
      uniform float uHasFluid;
      uniform sampler2D uReflectionTex;
      uniform float uSwell;
      uniform float uTungstenGain;
      uniform float uCentroid;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uMoonDir;

      varying vec3 vWorldPos;
      varying vec4 vReflCoord;
      varying vec2 vFluidUv;

      void main() {
        vec2 fUv = clamp(vFluidUv, vec2(0.01), vec2(0.99));
        vec3 fluidN = vec3(0.0, 1.0, 0.0);
        float fluidFoam = 0.0;
        if (uHasFluid > 0.5) {
          vec3 fn = texture2D(uFluidNormalTex, fUv).xyz * 2.0 - 1.0;
          fluidN = normalize(vec3(fn.x * 0.52, 1.0, fn.y * 0.52));
          vec4 sc = texture2D(uFluidScalarTex, fUv);
          fluidFoam = clamp(length(sc.rgb) * 0.65, 0.0, 0.9);
        }

        // Crisp analytical capillary ripples for broken golden window reflections
        float r1 = cos(vWorldPos.z * 3.1 + uTime * 2.1 + vWorldPos.x * 0.7) * 0.052;
        float r2 = sin(vWorldPos.x * 3.8 - uTime * 1.65 + vWorldPos.z * 1.6) * 0.042;
        float r3 = cos((vWorldPos.x - vWorldPos.z) * 5.8 + uTime * 2.9) * 0.022;
        vec3 N = normalize(vec3(fluidN.x + r2 + r3, 1.0, fluidN.z + r1 - r3));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = max(0.02, dot(N, V));
        float fresnel = 0.032 + 0.968 * pow(1.0 - ndv, 4.2);

        vec2 projUv = vReflCoord.xy / max(0.0001, vReflCoord.w);
        vec2 distUv = clamp(projUv + vec2(N.x * 0.062, N.z * 0.088), vec2(0.002), vec2(0.998));
        vec3 reflCol = texture2D(uReflectionTex, distUv).rgb;

        // Deep midnight Adriatic Prussian-indigo water body
        vec3 deepWater = mix(vec3(0.008, 0.024, 0.048), vec3(0.018, 0.048, 0.082), fluidFoam * 0.65);

        // Tight GGX moonlight & warm Venetian Murano-gold specular glints (no flat white wash!)
        vec3 Lmoon = normalize(uMoonDir);
        vec3 Hmoon = normalize(Lmoon + V);
        float moonSpec = pow(max(0.0, dot(N, Hmoon)), 160.0) * (0.75 + uCentroid * 0.45);

        vec3 Lbridge = normalize(vec3(0.0, 5.8, -15.2) - vWorldPos);
        vec3 Hbridge = normalize(Lbridge + V);
        float bridgeSpec = pow(max(0.0, dot(N, Hbridge)), 92.0) * 0.95 * uTungstenGain;

        vec3 col = mix(deepWater, reflCol * 1.15, clamp(fresnel * 0.88 + 0.14, 0.0, 0.94));
        col += vec3(0.55, 0.76, 1.0) * moonSpec;
        col += vec3(1.18, 0.74, 0.28) * bridgeSpec * (0.55 + 0.45 * fluidFoam);
        col += vec3(0.14, 0.30, 0.45) * fluidFoam * 0.12;

        float camDist = length(cameraPosition - vWorldPos);
        float fogF = 1.0 - exp(-pow(camDist * uFogDensity, 1.3));
        col = mix(col, uFogColor, clamp(fogF, 0.0, 0.92));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
}));
const canalMesh = new THREE.Mesh(canalGeo, canalMat);
scene.add(canalMesh);
const istrianMat = track(new THREE.MeshStandardMaterial({
color: 0x86827a,
map: library.alpineLimestone.map,
normalMap: library.alpineLimestone.normalMap,
normalScale: new THREE.Vector2(0.55, 0.55),
roughness: 0.58,
metalness: 0.06,
}));
const quayGeo = track(new THREE.BoxGeometry(10.0, 1.45, 72.0));
const quayL = new THREE.Mesh(quayGeo, istrianMat);
quayL.position.set(-12.6, 0.45, -16.0);
const quayR = new THREE.Mesh(quayGeo, istrianMat);
quayR.position.set(12.6, 0.45, -16.0);
scene.add(quayL, quayR);
const gondolaGroup = new THREE.Group();
gondolaGroup.position.set(2.05, 0.05, 0.95);
gondolaGroup.rotation.y = -0.36;
const lacquerHullMat = track(new THREE.MeshStandardMaterial({
color: 0x10131a,
roughness: 0.15,
metalness: 0.55,
envMapIntensity: 1.5,
}));
const velvetCrimsonMat = track(new THREE.MeshStandardMaterial({
color: 0x7c121c,
roughness: 0.68,
metalness: 0.05,
}));
const brassMat = track(new THREE.MeshStandardMaterial({
color: 0xdca84e,
roughness: 0.22,
metalness: 0.92,
}));
const steelFerroMat = track(new THREE.MeshStandardMaterial({
color: 0xe2e8f4,
roughness: 0.16,
metalness: 0.96,
envMapIntensity: 1.6,
}));
const lanternGlassMat = track(new THREE.MeshBasicMaterial({
color: new THREE.Color(2.4, 1.48, 0.52),
}));
const hullGeo = track(new THREE.BoxGeometry(1.18, 0.54, 6.2, 8, 4, 24));
const hPos = hullGeo.attributes.position;
for (let i = 0; i < hPos.count; i++) {
const x = hPos.getX(i);
const y = hPos.getY(i);
const z = hPos.getZ(i);
const zn = z / 3.1;
const pinch = Math.max(0.08, 1.0 - Math.pow(Math.abs(zn), 1.65) * 0.92);
const sheer = Math.pow(Math.abs(zn), 2.15) * 0.68;
const keelTaper = y < 0 ? 0.56 : 1.0;
hPos.setXYZ(i, x * pinch * keelTaper, y + sheer + 0.18, z);
}
hullGeo.computeVertexNormals();
const hullMesh = new THREE.Mesh(hullGeo, lacquerHullMat);
gondolaGroup.add(hullMesh);
const deckMesh = new THREE.Mesh(track(new THREE.BoxGeometry(0.84, 0.12, 3.5)), lacquerHullMat);
deckMesh.position.set(0, 0.24, 0);
const seatMesh = new THREE.Mesh(track(new THREE.BoxGeometry(0.76, 0.34, 0.92)), velvetCrimsonMat);
seatMesh.position.set(0, 0.42, -0.15);
const seatBack = new THREE.Mesh(track(new THREE.BoxGeometry(0.78, 0.56, 0.18)), velvetCrimsonMat);
seatBack.position.set(0, 0.68, -0.56);
seatBack.rotation.x = -0.16;
gondolaGroup.add(deckMesh, seatMesh, seatBack);
const ferroGroup = new THREE.Group();
ferroGroup.position.set(0, 1.08, 3.02);
const ferroBlade = new THREE.Mesh(track(new THREE.BoxGeometry(0.055, 0.92, 0.25)), steelFerroMat);
ferroBlade.rotation.x = 0.22;
ferroGroup.add(ferroBlade);
const ferroCap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 16, 1, false, 0, Math.PI * 1.15)), steelFerroMat);
ferroCap.rotation.z = Math.PI * 0.5;
ferroCap.position.set(0, 0.46, 0.09);
ferroGroup.add(ferroCap);
const toothGeo = track(new THREE.BoxGeometry(0.045, 0.048, 0.24));
const teethMesh = new THREE.InstancedMesh(toothGeo, steelFerroMat, 6);
const _tm = new THREE.Matrix4();
for (let t = 0; t < 6; t++) {
_tm.makeTranslation(0, 0.22 - t * 0.095, -0.15);
teethMesh.setMatrixAt(t, _tm);
}
teethMesh.instanceMatrix.needsUpdate = true;
ferroGroup.add(teethMesh);
gondolaGroup.add(ferroGroup);
const trimL = new THREE.Mesh(track(new THREE.TorusGeometry(0.18, 0.028, 8, 14, Math.PI * 1.3)), brassMat);
trimL.position.set(-0.56, 0.56, 0.1);
trimL.rotation.y = Math.PI * 0.5;
const trimR = trimL.clone();
trimR.position.x = 0.56;
const oar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.026, 0.032, 3.6, 8)), track(new THREE.MeshStandardMaterial({ color: 0x6b4528, roughness: 0.52 })));
oar.rotation.x = Math.PI * 0.5 + 0.08;
oar.rotation.z = 0.08;
oar.position.set(0.48, 0.54, -0.65);
gondolaGroup.add(trimL, trimR, oar);
const bowPost = new THREE.Mesh(track(new THREE.CylinderGeometry(0.028, 0.035, 0.65, 8)), brassMat);
bowPost.position.set(0, 0.92, 2.15);
const bowLantern = new THREE.Mesh(track(new THREE.CylinderGeometry(0.12, 0.09, 0.28, 6)), lanternGlassMat);
bowLantern.position.set(0, 1.34, 2.15);
const bowCap = new THREE.Mesh(track(new THREE.ConeGeometry(0.16, 0.12, 6)), brassMat);
bowCap.position.set(0, 1.52, 2.15);
gondolaGroup.add(bowPost, bowLantern, bowCap);
scene.add(gondolaGroup);
const poleGeo = track(new THREE.CylinderGeometry(0.13, 0.15, 1.0, 12, 4));
poleGeo.translate(0, 0.5, 0);
const poleMat = track(new THREE.ShaderMaterial({
uniforms: {
uMoonDir: { value: moonDir.clone() },
uFogColor: { value: new THREE.Color(0x071326) },
uFogDensity: { value: 0.0145 },
},
vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
fragmentShader: `
      precision highp float;
      uniform vec3 uMoonDir;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        float stripe = sin((vUv.y * 8.0 + vUv.x * 2.0) * 6.28318);
        vec3 paint = mix(vec3(0.58, 0.12, 0.12), vec3(0.78, 0.70, 0.56), smoothstep(-0.15, 0.15, stripe));
        float wetMask = smoothstep(0.0, 0.35, vWorldPos.y);
        paint = mix(vec3(0.05, 0.09, 0.07), paint, wetMask);
        float ndl = max(0.0, dot(normalize(vNormal), normalize(uMoonDir)));
        vec3 col = paint * (0.30 + 0.62 * ndl * vec3(0.65, 0.80, 1.0)) + vec3(0.95, 0.58, 0.22) * 0.16;
        float dist = length(cameraPosition - vWorldPos);
        col = mix(col, uFogColor, clamp(1.0 - exp(-pow(dist * uFogDensity, 1.3)), 0.0, 0.92));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
}));
const poleMesh = new THREE.InstancedMesh(poleGeo, poleMat, mooringPoles.length);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
mooringPoles.forEach((p, i) => {
_e.set((rand() - 0.5) * 0.07, rand() * Math.PI * 2, (rand() - 0.5) * 0.07);
_q.setFromEuler(_e);
_v.set(p.x, -0.45, p.z);
_s.set(1.0, p.h, 1.0);
_m.compose(_v, _q, _s);
poleMesh.setMatrixAt(i, _m);
});
poleMesh.instanceMatrix.needsUpdate = true;
scene.add(poleMesh);
const palazzoColors = [0x5a4034, 0x4b3b36, 0x624a38, 0x48423f, 0x583832];
const palazzoGeo = track(new THREE.BoxGeometry(1.0, 1.0, 1.0));
const palazzoMat = track(new THREE.MeshStandardMaterial({
color: 0xffffff,
map: library.alpineLimestone.map,
normalMap: library.alpineLimestone.normalMap,
normalScale: new THREE.Vector2(0.45, 0.45),
roughness: 0.70,
metalness: 0.06,
}));
const buildingSpecs = [];
for (const side of [-1, 1]) {
let zCursor = 11.0;
while (zCursor > -40.0) {
const w = 6.2 + rand() * 3.6;
const h = 9.2 + rand() * 5.8;
const d = 7.4 + rand() * 2.2;
const x = side * (8.6 + d * 0.5);
const z = zCursor - w * 0.5;
buildingSpecs.push({ side, x, z, w, h, d, color: palazzoColors[Math.floor(rand() * palazzoColors.length)] });
zCursor -= w + 0.25;
}
for (let k = 0; k < 5; k++) {
const h = 11.0 + rand() * 6.0;
buildingSpecs.push({
side,
x: side * (17.5 + k * 2.8),
z: -6.0 - k * 7.5,
w: 7.5,
h,
d: 7.5,
color: palazzoColors[k % palazzoColors.length],
});
}
}
const palazzoMesh = new THREE.InstancedMesh(palazzoGeo, palazzoMat, buildingSpecs.length);
const _col = new THREE.Color();
buildingSpecs.forEach((b, i) => {
_v.set(b.x, b.h * 0.5 + 0.6, b.z);
_q.identity();
_s.set(b.d, b.h, b.w);
_m.compose(_v, _q, _s);
palazzoMesh.setMatrixAt(i, _m);
_col.setHex(b.color);
palazzoMesh.setColorAt(i, _col);
});
palazzoMesh.instanceMatrix.needsUpdate = true;
if (palazzoMesh.instanceColor) palazzoMesh.instanceColor.needsUpdate = true;
scene.add(palazzoMesh);
const winGeo = track(new THREE.PlaneGeometry(0.92, 1.72));
const windowSpecs = [];
buildingSpecs.forEach((b) => {
if (Math.abs(b.x) > 15.5) return;
const faceX = b.side * 8.54;
const floors = Math.floor((b.h - 2.2) / 3.0);
const cols = Math.max(2, Math.floor((b.w - 1.2) / 1.75));
for (let fl = 0; fl < floors; fl++) {
for (let c = 0; c < cols; c++) {
if (rand() >= 0.62) continue;
const wz = b.z - b.w * 0.5 + 1.1 + c * ((b.w - 2.2) / Math.max(1, cols - 1));
const wy = 2.65 + fl * 3.0;
windowSpecs.push({
x: faceX,
y: wy,
z: wz,
rotY: b.side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5,
warmth: 0.65 + rand() * 0.65,
});
}
}
});
const aWinWarmth = new Float32Array(windowSpecs.length);
windowSpecs.forEach((w, i) => { aWinWarmth[i] = w.warmth; });
winGeo.setAttribute('aWinWarmth', new THREE.InstancedBufferAttribute(aWinWarmth, 1));
const windowMat = track(new THREE.ShaderMaterial({
uniforms: {
uTungstenGain: { value: 1.0 },
uTime: { value: 0 },
},
vertexShader: `
      attribute float aWinWarmth;
      varying vec2 vUv;
      varying float vWarmth;
      void main() {
        vUv = uv;
        vWarmth = aWinWarmth;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uTungstenGain;
      uniform float uTime;
      varying vec2 vUv;
      varying float vWarmth;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float arch = p.y > 0.25 ? length(vec2(abs(p.x) * 1.18, (p.y - 0.25) / 0.75)) : abs(p.x);
        if (arch > 0.96) discard;
        float mullionV = smoothstep(0.05, 0.08, abs(p.x));
        float mullionH = smoothstep(0.04, 0.07, abs(p.y - 0.15));
        float frame = smoothstep(0.96, 0.84, arch) * mullionV * mullionH;

        float shimmer = 0.94 + 0.06 * sin(uTime * 1.7 + vWarmth * 12.0);
        vec3 warmCol = mix(vec3(1.10, 0.56, 0.16), vec3(1.85, 1.28, 0.58), vWarmth * 0.72);
        vec3 col = warmCol * frame * shimmer * uTungstenGain;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
}));
const winMesh = new THREE.InstancedMesh(winGeo, windowMat, Math.max(1, windowSpecs.length));
windowSpecs.forEach((w, i) => {
_e.set(0, w.rotY, 0);
_q.setFromEuler(_e);
_v.set(w.x, w.y, w.z);
_s.set(1, 1, 1);
_m.compose(_v, _q, _s);
winMesh.setMatrixAt(i, _m);
});
winMesh.instanceMatrix.needsUpdate = true;
scene.add(winMesh);
const bridgeGroup = new THREE.Group();
bridgeGroup.position.set(0, 0, -15.5);
const bridgeMarbleMat = track(new THREE.MeshStandardMaterial({
color: 0xa6a094,
map: library.alpineLimestone.map,
normalMap: library.alpineLimestone.normalMap,
normalScale: new THREE.Vector2(0.55, 0.55),
roughness: 0.48,
metalness: 0.08,
}));
const archShape = new THREE.Shape();
archShape.moveTo(-8.8, 0.0);
archShape.lineTo(-8.8, 2.35);
archShape.quadraticCurveTo(0, 5.1, 8.8, 2.35);
archShape.lineTo(8.8, 0.0);
archShape.lineTo(6.1, 0.0);
archShape.quadraticCurveTo(0, 4.05, -6.1, 0.0);
archShape.closePath();
const archGeo = track(new THREE.ExtrudeGeometry(archShape, {
depth: 3.6,
bevelEnabled: true,
bevelThickness: 0.08,
bevelSize: 0.06,
bevelSegments: 2,
curveSegments: 28,
}));
archGeo.translate(0, 0, -1.8);
bridgeGroup.add(new THREE.Mesh(archGeo, bridgeMarbleMat));
const keystone = new THREE.Mesh(track(new THREE.BoxGeometry(0.68, 0.88, 3.88)), bridgeMarbleMat);
keystone.position.set(0, 3.95, 0);
bridgeGroup.add(keystone);
const railGeo = track(new THREE.BoxGeometry(17.2, 0.26, 0.30, 24, 1, 1));
const rPos = railGeo.attributes.position;
for (let i = 0; i < rPos.count; i++) {
const rx = rPos.getX(i);
const ry = rPos.getY(i);
const curveY = 2.48 + Math.max(0, 1.0 - (rx / 8.6) * (rx / 8.6)) * 1.48;
rPos.setY(i, ry + curveY);
}
railGeo.computeVertexNormals();
const railF = new THREE.Mesh(railGeo, bridgeMarbleMat);
railF.position.z = 1.72;
const railB = new THREE.Mesh(railGeo, bridgeMarbleMat);
railB.position.z = -1.72;
bridgeGroup.add(railF, railB);
const balusterGeo = track(new THREE.CylinderGeometry(0.065, 0.085, 0.82, 8));
const balCount = 24;
const balMesh = new THREE.InstancedMesh(balusterGeo, bridgeMarbleMat, balCount);
for (let i = 0; i < balCount; i++) {
const bx = -7.8 + (i / (balCount - 1)) * 15.6;
const by = 2.08 + Math.max(0, 1.0 - (bx / 8.6) * (bx / 8.6)) * 1.45;
_v.set(bx, by, 1.72);
_q.identity();
_s.set(1, 1, 1);
_m.compose(_v, _q, _s);
balMesh.setMatrixAt(i, _m);
}
balMesh.instanceMatrix.needsUpdate = true;
bridgeGroup.add(balMesh);
const ironMat = track(new THREE.MeshStandardMaterial({ color: 0x16191e, roughness: 0.45, metalness: 0.82 }));
const lampPostGeo = track(new THREE.CylinderGeometry(0.05, 0.08, 1.85, 8));
const lampGlobeGeo = track(new THREE.SphereGeometry(0.22, 12, 10));
const lampPosts = new THREE.InstancedMesh(lampPostGeo, ironMat, 2);
const lampGlobes = new THREE.InstancedMesh(lampGlobeGeo, lanternGlassMat, 2);
[-1.65, 1.65].forEach((lz, idx) => {
_m.makeTranslation(0, 4.75, lz);
lampPosts.setMatrixAt(idx, _m);
_m.makeTranslation(0, 5.75, lz);
lampGlobes.setMatrixAt(idx, _m);
});
lampPosts.instanceMatrix.needsUpdate = true;
lampGlobes.instanceMatrix.needsUpdate = true;
bridgeGroup.add(lampPosts, lampGlobes);
scene.add(bridgeGroup);
const basilicaGroup = new THREE.Group();
basilicaGroup.position.set(0.6, 0.5, -47.0);
const basilicaMat = track(new THREE.MeshStandardMaterial({
color: 0x34445e,
roughness: 0.62,
metalness: 0.14,
}));
const drum = new THREE.Mesh(track(new THREE.CylinderGeometry(5.6, 5.9, 6.2, 24)), basilicaMat);
drum.position.y = 4.2;
const dome = new THREE.Mesh(track(new THREE.SphereGeometry(5.55, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.52)), basilicaMat);
dome.position.y = 7.1;
const cupola = new THREE.Mesh(track(new THREE.CylinderGeometry(0.95, 1.2, 2.5, 12)), basilicaMat);
cupola.position.y = 13.4;
const spire = new THREE.Mesh(track(new THREE.ConeGeometry(0.95, 2.2, 12)), basilicaMat);
spire.position.y = 15.6;
basilicaGroup.add(drum, dome, cupola, spire);
scene.add(basilicaGroup);
const canalMist = track(createVolumetricStrataLayer({
type: 'valley-clouds',
noise3D: library.noise3D,
blueNoise: library.blueNoise,
center: [0, 2.6, -24.0],
size: [36, 4.4, 30],
density: 0.22,
steps: 20,
sunDir: [moonDir.x, moonDir.y, moonDir.z],
primaryColor: 0x1b345c,
secondaryColor: 0xffaa44,
accentColor: 0x5282be,
opacity: 0.30,
additive: false,
}));
scene.add(canalMist.mesh);
const lookTarget = new THREE.Vector3(0.15, 2.4, -15.5);
const godRayOrigin = new THREE.Vector2(0.5, 0.72);
function driveFluidEmitters(t, energy, flux) {
if (!fluid) return;
fluid.resetEmitters();
const swell = 0.70 + energy * 1.15 + flux * 0.65;
fluid.setEmitter(0, {
x: 0.36 + Math.sin(t * 0.48) * 0.11,
y: 0.84,
radius: 0.036,
fx: Math.sin(t * 0.75) * 0.65 * swell,
fy: -1.35 * swell,
temp: 0.22,
dyeR: 0.06 * swell,
dyeG: 0.22 * swell,
dyeB: 0.36 * swell,
dyeA: 1.0,
active: true,
});
fluid.setEmitter(1, {
x: 0.64 + Math.cos(t * 0.55) * 0.11,
y: 0.78,
radius: 0.034,
fx: -0.72 * swell,
fy: -1.15 * swell,
temp: 0.18,
dyeR: 0.30 * swell,
dyeG: 0.18 * swell,
dyeB: 0.05 * swell,
dyeA: 1.0,
active: true,
});
fluid.setEmitter(2, {
x: 0.46 + Math.sin(t * 0.82) * 0.08,
y: 0.34,
radius: 0.032,
fx: Math.cos(t * 1.15) * 0.95 * swell,
fy: -0.85 * swell,
temp: 0.26,
dyeR: 0.26 * swell,
dyeG: 0.20 * swell,
dyeB: 0.10 * swell,
dyeA: 1.0,
active: true,
});
}
return {
id: 'venice-canal',
scaleTier: SCALE_TIERS.TIER_1_MACRO,
cameraConfig: { fov: 46, near: 0.2, far: 450, minDist: 9.2, maxDist: 18.0, baseDist: 12.2 },
bloomConfig: { strength: 0.54, radius: 0.42, threshold: 0.96 },
getFluidDebugTexture: () => (fluid ? fluid.scalarTexture : null),
getSceneMetrics: () => ({
heroType: 'venice-midnight-canal',
palazziCount: buildingSpecs.length,
litWindows: windowSpecs.length,
usesFluidSolver: Boolean(fluid),
usesPlanarReflection: true,
usesVolumetricStrata: true,
usesAtmosphereSky: true,
fluidTelemetry: fluid ? fluid.getTelemetry() : null,
}),
warmup(renderer, steps = 72, _audioData, opts = {}) {
if (!fluid || !renderer) return;
fluid.syncBudget(renderer, {
aspect: 0.72,
qualityTier: opts.qualityTier || 'high',
isSoftwareGl: Boolean(opts.isSoftwareGl),
});
fluid.warmup(renderer, Math.max(48, steps), (simT) => {
driveFluidEmitters(simT, 0.45, 0.12);
}, 1 / 60);
},
preRender(renderer, cam, { qualityTier, isSoftwareGl, dt = 1 / 60, time = 0, ballistics }) {
if (fluid) {
fluid.syncBudget(renderer, { aspect: 0.72, qualityTier, isSoftwareGl });
driveFluidEmitters(time, ballistics?.energy ?? 0.3, ballistics?.spectralFlux ?? 0.08);
fluid.step(renderer, dt, time);
canalMat.uniforms.uFluidNormalTex.value = fluid.normalTexture;
canalMat.uniforms.uFluidScalarTex.value = fluid.scalarTexture;
}
planarRefl.render(renderer, scene, cam, canalMesh, { qualityTier, isSoftwareGl });
},
update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, stageRig = 0 }) {
const framing = computeBatch3CameraFraming(aspect, {
heroHalfWidth: 7.4,
heroHalfHeight: 3.9,
vFovDeg: 46,
minDist: 9.6,
maxDist: 14.5,
});
const sub = b.subEnergy ?? 0;
const flux = b.spectralFlux ?? 0;
const energy = b.energy ?? 0;
const centroid = b.spectralCentroid ?? 0.45;
const warmRig = stageRig === 2 ? 1.42 : stageRig === 3 ? 0.75 : stageRig === 1 ? 1.25 : 1.0;
const moonRig = stageRig === 3 ? 1.38 : stageRig === 1 ? 0.8 : 1.0;
const wave = computeVeniceCanalWave(2.05, 0.95, b.simTime, 0.075 + sub * 0.065);
gondolaGroup.position.y = 0.06 + wave.y;
gondolaGroup.rotation.x = wave.pitch;
gondolaGroup.rotation.z = wave.roll;
const tungstenGain = (0.95 + sub * 0.85 + flux * 0.48) * warmRig;
canalMat.uniforms.uTime.value = b.simTime;
canalMat.uniforms.uSwell.value = 0.11 + sub * 0.12 + flux * 0.06;
canalMat.uniforms.uTungstenGain.value = tungstenGain;
canalMat.uniforms.uCentroid.value = centroid;
windowMat.uniforms.uTungstenGain.value = tungstenGain;
windowMat.uniforms.uTime.value = b.time;
gondolaLampLight.intensity = 16.5 * tungstenGain;
bridgeFrontWarm.intensity = 32.0 * tungstenGain;
bridgeApexLight.intensity = 21.0 * tungstenGain;
quayLampL.intensity = 17.0 * tungstenGain;
quayLampR.intensity = 17.0 * tungstenGain;
moonLight.intensity = (1.42 + energy * 0.42) * moonRig;
lanternGlassMat.color.setRGB(2.2 * tungstenGain, 1.38 * tungstenGain, 0.50 * tungstenGain);
canalMist.uniforms.uTime.value = b.simTime;
canalMist.uniforms.uAudioEnergy.value = 0.35 + energy * 0.72;
canalMist.uniforms.uHighShimmer.value = flux;
stars.update(b.time, pixelRatio);
const camYaw = Math.sin(b.slowTime * 0.16) * 0.065 + yaw * 0.32;
const camPitch = Math.cos(b.slowTime * 0.13) * 0.025 + pitch * 0.20;
camera.position.set(
-0.65 + Math.sin(camYaw) * 2.1 + b.tremorX * 0.3,
2.85 + camPitch * 1.4 + Math.sin(b.slowTime * 0.31) * 0.1 + b.tremorY * 0.2,
Math.max(9.8, framing.distance * 0.94)
);
lookTarget.set(0.25 + Math.sin(camYaw) * 0.7, 2.75 + camPitch * 1.0, -15.5);
camera.lookAt(lookTarget);
camera.updateMatrixWorld();
sky.projectGodRayOrigin(camera, godRayOrigin);
const grVis = Number.isFinite(godRayOrigin.visibility) ? godRayOrigin.visibility : 1.0;
return {
godRayX: Number.isFinite(godRayOrigin.x) ? godRayOrigin.x : 0.54,
godRayY: Number.isFinite(godRayOrigin.y) ? godRayOrigin.y : 0.72,
godRayStrength: (0.16 + flux * 0.18 + energy * 0.08) * moonRig * grVis,
godRayColor: 0x9ec7ff,
godRayDecay: 0.955,
heatShimmer: 0.0,
};
},
dispose() {
disposables.forEach((d) => d.dispose?.());
},
};
}
function buildCosmicWebScene(scene, library) {
const disposables = [];
const track = (obj) => {
if (obj) disposables.push(obj);
return obj;
};
const rand = mulberry32(773159);
scene.background = new THREE.Color(0x010205);
scene.fog = new THREE.FogExp2(0x02040b, 0.0085);
const sky = track(createAtmosphereSky({
radius: 360,
sunDir: [0.2, 0.35, -0.92],
sunIntensity: 0.12,
sunDiscSize: 0.006,
turbidity: 1.1,
mieG: 0.72,
horizonHaze: 0.16,
horizonColor: 0x070d1e,
zenithTint: 0x010206,
alpenglowColor: 0x16244a,
alpenglowStrength: 0.12,
starIntensity: 0.95,
nightFloor: 0.32,
}));
scene.add(sky.mesh);
const stars = track(createDeepStarfield({ count: 3200, radius: 220, galaxyTilt: 0.55 }));
scene.add(stars.mesh);
const hubs = [
{ pos: new THREE.Vector3(0.0, 0.4, -1.8), mass: 1.55, seed: 0.12 },
{ pos: new THREE.Vector3(-6.8, 2.2, -3.5), mass: 1.25, seed: 0.24 },
{ pos: new THREE.Vector3(6.9, -1.8, -3.2), mass: 1.28, seed: 0.36 },
{ pos: new THREE.Vector3(-4.2, -3.6, 1.8), mass: 1.05, seed: 0.48 },
{ pos: new THREE.Vector3(4.5, 3.8, 1.2), mass: 1.12, seed: 0.59 },
{ pos: new THREE.Vector3(-13.8, -0.8, -5.4), mass: 1.18, seed: 0.67 },
{ pos: new THREE.Vector3(14.2, 1.6, -5.8), mass: 1.22, seed: 0.74 },
{ pos: new THREE.Vector3(-10.5, 5.2, -9.2), mass: 0.95, seed: 0.81 },
{ pos: new THREE.Vector3(10.8, -4.8, -8.5), mass: 0.96, seed: 0.88 },
{ pos: new THREE.Vector3(0.8, 5.6, -9.5), mass: 1.04, seed: 0.92 },
{ pos: new THREE.Vector3(-1.4, -5.4, -9.0), mass: 0.98, seed: 0.18 },
{ pos: new THREE.Vector3(-19.5, 2.6, -7.8), mass: 1.02, seed: 0.42 },
{ pos: new THREE.Vector3(19.8, -1.5, -7.2), mass: 1.06, seed: 0.63 },
{ pos: new THREE.Vector3(0.4, -0.4, -14.2), mass: 1.18, seed: 0.79 },
];
const edges = [
[0, 1], [0, 2], [0, 3], [0, 4], [0, 9], [0, 10], [0, 13],
[1, 3], [1, 5], [1, 7], [1, 9],
[2, 4], [2, 6], [2, 8], [2, 10],
[3, 5], [3, 10], [4, 6], [4, 9],
[5, 7], [5, 11], [6, 8], [6, 12],
[7, 9], [7, 11], [7, 13], [8, 10], [8, 12], [8, 13],
[9, 13], [10, 13],
];
const filamentCurves = edges.map(([ia, ib], idx) => {
const a = hubs[ia].pos;
const b = hubs[ib].pos;
const mid1 = a.clone().lerp(b, 0.34);
const mid2 = a.clone().lerp(b, 0.66);
const sway = 1.25 + (idx % 3) * 0.48;
mid1.x += (rand() - 0.5) * sway;
mid1.y += (rand() - 0.5) * sway;
mid1.z += (rand() - 0.5) * sway;
mid2.x += (rand() - 0.5) * sway;
mid2.y += (rand() - 0.5) * sway;
mid2.z += (rand() - 0.5) * sway;
return {
curve: new THREE.CatmullRomCurve3([a, mid1, mid2, b]),
mass: (hubs[ia].mass + hubs[ib].mass) * 0.5,
};
});
const tubePositions = [];
const tubeNormals = [];
const tubeUvs = [];
const tubeIndices = [];
let vertexOffset = 0;
filamentCurves.forEach(({ curve, mass }, idx) => {
const baseRadius = (0.14 + mass * 0.085) * (idx < 14 ? 1.15 : 0.78);
const tGeo = new THREE.TubeGeometry(curve, 32, baseRadius, 8, false);
const pos = tGeo.attributes.position;
const norm = tGeo.attributes.normal;
const uv = tGeo.attributes.uv;
const cPt = new THREE.Vector3();
for (let i = 0; i < pos.count; i++) {
const u = uv.getX(i);
curve.getPoint(Math.max(0, Math.min(1, u)), cPt);
const pinch = 0.52 + 0.85 * Math.pow(Math.abs(u - 0.5) * 2.0, 1.85);
const px = cPt.x + (pos.getX(i) - cPt.x) * pinch;
const py = cPt.y + (pos.getY(i) - cPt.y) * pinch;
const pz = cPt.z + (pos.getZ(i) - cPt.z) * pinch;
tubePositions.push(px, py, pz);
tubeNormals.push(norm.getX(i), norm.getY(i), norm.getZ(i));
tubeUvs.push(u, uv.getY(i) + idx * 0.37);
}
const index = tGeo.index;
for (let i = 0; i < index.count; i++) {
tubeIndices.push(index.getX(i) + vertexOffset);
}
vertexOffset += pos.count;
tGeo.dispose();
});
const mergedFilamentsGeo = track(new THREE.BufferGeometry());
mergedFilamentsGeo.setAttribute('position', new THREE.Float32BufferAttribute(tubePositions, 3));
mergedFilamentsGeo.setAttribute('normal', new THREE.Float32BufferAttribute(tubeNormals, 3));
mergedFilamentsGeo.setAttribute('uv', new THREE.Float32BufferAttribute(tubeUvs, 2));
mergedFilamentsGeo.setIndex(tubeIndices);
const filamentMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
uniforms: {
uTime: { value: 0 },
uSub: { value: 0.25 },
uFlux: { value: 0.1 },
uCentroid: { value: 0.45 },
uRigGain: { value: 1.0 },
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
      uniform float uSub;
      uniform float uFlux;
      uniform float uCentroid;
      uniform float uRigGain;

      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        // Wispy striated filament core (avoids uniform CGI pipe look)
        float core = pow(max(0.0, abs(dot(N, V))), 2.15);
        float striation = 0.65 + 0.35 * sin(vUv.y * 18.0 + sin(vUv.x * 14.0) * 1.8);

        float baoWave = 0.55 + 0.45 * sin(vUv.x * 16.0 - uTime * 1.45 + vUv.y * 4.2);
        float pulse = pow(max(0.0, sin(vUv.x * 6.28318 - uTime * 0.85 + vUv.y * 2.7)), 6.0);
        float nodeBoost = 0.48 + 0.98 * pow(abs(vUv.x - 0.5) * 2.0, 2.1);

        vec3 plasmaDeep = mix(vec3(0.16, 0.32, 0.92), vec3(0.20, 0.62, 1.05), uCentroid);
        vec3 plasmaWarm = vec3(1.18, 0.70, 0.30);
        vec3 col = mix(plasmaDeep, plasmaWarm, clamp((nodeBoost - 0.82) * 0.85 + pulse * 0.25, 0.0, 1.0));

        float intensity = core * striation * (0.28 + 0.34 * baoWave + pulse * (0.45 + uSub * 0.95 + uFlux * 0.65)) * nodeBoost * uRigGain;
        float distFade = exp(-length(cameraPosition - vWorldPos) * 0.017);
        gl_FragColor = vec4(col * intensity * distFade, clamp(intensity * distFade, 0.0, 0.90));
      }
    `,
}));
scene.add(new THREE.Mesh(mergedFilamentsGeo, filamentMat));
const hubGeo = track(new THREE.SphereGeometry(1.0, 16, 12));
const aHubSeed = new Float32Array(hubs.length);
hubs.forEach((h, i) => { aHubSeed[i] = h.seed; });
hubGeo.setAttribute('aHubSeed', new THREE.InstancedBufferAttribute(aHubSeed, 1));
const hubMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
uniforms: {
uTime: { value: 0 },
uSub: { value: 0.25 },
uFlux: { value: 0.1 },
uRigGain: { value: 1.0 },
},
vertexShader: `
      attribute float aHubSeed;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying float vSeed;
      void main() {
        vSeed = aHubSeed;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uSub;
      uniform float uFlux;
      uniform float uRigGain;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying float vSeed;

      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = max(0.0, abs(dot(N, V)));
        float r = sqrt(max(0.0, 1.0 - ndv * ndv));

        float x = max(0.11, r * 3.2);
        float nfw = (1.0 / (x * (1.0 + x) * (1.0 + x))) * pow(ndv, 1.85);
        float flare = 1.0 + uSub * 0.72 + uFlux * 1.15 * pow(max(0.0, sin(uTime * 2.8 + vSeed * 25.0)), 4.0);

        vec3 coreAmber = vec3(1.45, 0.96, 0.48);
        vec3 haloBlue = vec3(0.26, 0.56, 1.18);
        vec3 col = mix(haloBlue, coreAmber, smoothstep(0.62, 0.08, r));

        float a = clamp(nfw * 0.34 * flare * uRigGain, 0.0, 1.35);
        gl_FragColor = vec4(col * a, min(1.0, a));
      }
    `,
}));
const hubMesh = new THREE.InstancedMesh(hubGeo, hubMat, hubs.length);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
hubs.forEach((h, i) => {
_v.copy(h.pos);
_q.identity();
_s.setScalar(h.mass * 1.65);
_m.compose(_v, _q, _s);
hubMesh.setMatrixAt(i, _m);
});
hubMesh.instanceMatrix.needsUpdate = true;
scene.add(hubMesh);
const GALAXY_COUNT = 60000;
const gPos = new Float32Array(GALAXY_COUNT * 3);
const gColor = new Float32Array(GALAXY_COUNT * 3);
const gMeta = new Float32Array(GALAXY_COUNT * 3);
const tmpPt = new THREE.Vector3();
for (let i = 0; i < GALAXY_COUNT; i++) {
let px = 0, py = 0, pz = 0;
let temp = 0.5;
let size = 1.0;
let baoDist = 0.0;
if (i < 38000) {
const fc = filamentCurves[i % filamentCurves.length];
const u = rand();
fc.curve.getPoint(u, tmpPt);
const spread = (0.16 + Math.pow(rand(), 1.85) * 1.65) * (0.65 + Math.sin(u * Math.PI) * 0.65);
const th = rand() * Math.PI * 2;
const ph = Math.acos(2 * rand() - 1);
px = tmpPt.x + Math.sin(ph) * Math.cos(th) * spread;
py = tmpPt.y + Math.sin(ph) * Math.sin(th) * spread;
pz = tmpPt.z + Math.cos(ph) * spread;
temp = 0.35 + rand() * 0.65;
size = 0.65 + Math.pow(rand(), 2.6) * 2.6;
baoDist = Math.hypot(px, py, pz + 2.0);
} else if (i < 56000) {
const h = hubs[i % hubs.length];
const rSample = Math.pow(rand(), 1.75) * 3.1 * h.mass;
const densityWeight = computeNfwHaloDensity(rSample, 1.15);
const th = rand() * Math.PI * 2;
const ph = Math.acos(2 * rand() - 1);
px = h.pos.x + Math.sin(ph) * Math.cos(th) * rSample;
py = h.pos.y + Math.sin(ph) * Math.sin(th) * rSample;
pz = h.pos.z + Math.cos(ph) * rSample;
temp = Math.max(0.0, Math.min(1.0, 0.08 + (1.0 - Math.min(1, densityWeight * 0.45)) * 0.55));
size = 0.8 + Math.pow(rand(), 2.2) * 3.1;
baoDist = rSample;
} else {
px = (rand() - 0.5) * 48.0;
py = (rand() - 0.5) * 18.0;
pz = 4.0 - rand() * 26.0;
temp = rand();
size = 0.55 + rand() * 1.45;
baoDist = Math.hypot(px, py, pz);
}
gPos[i * 3] = px;
gPos[i * 3 + 1] = py;
gPos[i * 3 + 2] = pz;
const rCol = 1.0 - temp * 0.62;
const gCol = 0.62 + Math.sin(temp * Math.PI) * 0.24 + temp * 0.14;
const bCol = 0.34 + temp * 0.66;
gColor[i * 3] = rCol;
gColor[i * 3 + 1] = gCol;
gColor[i * 3 + 2] = bCol;
gMeta[i * 3] = size;
gMeta[i * 3 + 1] = rand() * Math.PI * 2;
gMeta[i * 3 + 2] = baoDist;
}
const galaxyGeo = track(new THREE.BufferGeometry());
galaxyGeo.setAttribute('position', new THREE.BufferAttribute(gPos, 3));
galaxyGeo.setAttribute('aColor', new THREE.BufferAttribute(gColor, 3));
galaxyGeo.setAttribute('aMeta', new THREE.BufferAttribute(gMeta, 3));
const galaxyMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
uniforms: {
uTime: { value: 0 },
uPixelRatio: { value: 1.0 },
uSub: { value: 0.25 },
uFlux: { value: 0.1 },
uCentroid: { value: 0.45 },
uRigGain: { value: 1.0 },
},
vertexShader: `
      attribute vec3 aColor;
      attribute vec3 aMeta;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uSub;
      uniform float uFlux;
      varying vec3 vColor;
      varying float vBright;

      void main() {
        vec3 p = position;
        float bao = sin(aMeta.z * 0.65 - uTime * 1.15) * 0.5 + 0.5;
        float twinkle = 0.78 + 0.22 * sin(uTime * 2.1 + aMeta.y);
        vColor = aColor;
        vBright = (0.54 + 0.46 * bao + uSub * 0.55 + uFlux * 0.72 * pow(twinkle, 3.0)) * twinkle;

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        float dist = max(1.5, -mvPos.z);
        gl_PointSize = clamp((aMeta.x * 26.0 * uPixelRatio) / dist, 1.2, 11.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uCentroid;
      uniform float uRigGain;
      varying vec3 vColor;
      varying float vBright;

      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float core = exp(-r2 * 26.0);
        float halo = exp(-r2 * 7.5) * 0.42;
        vec3 col = mix(vColor, vColor * vec3(0.82, 0.96, 1.22), uCentroid * 0.45);
        float a = (core + halo) * vBright * 0.68 * uRigGain;
        gl_FragColor = vec4(col * a, min(1.0, a));
      }
    `,
}));
scene.add(new THREE.Points(galaxyGeo, galaxyMat));
const whimGas = track(createVolumetricStrataLayer({
type: 'aurora',
noise3D: library.noise3D,
blueNoise: library.blueNoise,
center: [0, 0.2, -9.5],
size: [48, 18, 18],
density: 0.26,
steps: 20,
sunDir: [0.3, 0.6, 0.7],
primaryColor: 0x2658d8,
secondaryColor: 0x6232c4,
accentColor: 0xffb45a,
opacity: 0.34,
additive: true,
}));
scene.add(whimGas.mesh);
const camRig = new CinemaCameraRig({
mode: 'orbital',
targetX: 0,
targetY: 0.2,
targetZ: -4.2,
});
return {
id: 'cosmic-web',
scaleTier: SCALE_TIERS.TIER_1_MACRO,
cameraConfig: { fov: 48, near: 0.2, far: 520, minDist: 14.0, maxDist: 28.0, baseDist: 20.5 },
bloomConfig: { strength: 0.54, radius: 0.45, threshold: 0.96 },
getSceneMetrics: () => ({
heroType: 'dark-matter-cosmic-web',
superclusterHubs: hubs.length,
filamentEdges: edges.length,
galaxyPoints: GALAXY_COUNT,
usesVolumetricStrata: true,
usesAtmosphereSky: true,
usesCinemaCameraRig: true,
}),
update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, stageRig = 0 }) {
const framing = computeBatch3CameraFraming(aspect, {
heroHalfWidth: 11.5,
heroHalfHeight: 6.2,
vFovDeg: 48,
minDist: 15.0,
maxDist: 23.5,
});
const sub = b.subEnergy ?? 0;
const flux = b.spectralFlux ?? 0;
const energy = b.energy ?? 0;
const centroid = b.spectralCentroid ?? 0.45;
const rigGain = stageRig === 1 ? 1.22 : stageRig === 2 ? 1.12 : stageRig === 3 ? 0.82 : 1.0;
filamentMat.uniforms.uTime.value = b.simTime;
filamentMat.uniforms.uSub.value = sub;
filamentMat.uniforms.uFlux.value = flux;
filamentMat.uniforms.uCentroid.value = centroid;
filamentMat.uniforms.uRigGain.value = rigGain;
hubMat.uniforms.uTime.value = b.simTime;
hubMat.uniforms.uSub.value = sub;
hubMat.uniforms.uFlux.value = flux;
hubMat.uniforms.uRigGain.value = rigGain;
galaxyMat.uniforms.uTime.value = b.simTime;
galaxyMat.uniforms.uPixelRatio.value = pixelRatio;
galaxyMat.uniforms.uSub.value = sub;
galaxyMat.uniforms.uFlux.value = flux;
galaxyMat.uniforms.uCentroid.value = centroid;
galaxyMat.uniforms.uRigGain.value = rigGain;
whimGas.uniforms.uTime.value = b.simTime;
whimGas.uniforms.uAudioEnergy.value = 0.35 + energy * 0.85;
whimGas.uniforms.uHighShimmer.value = flux;
whimGas.uniforms.uPrimaryColor.value.setRGB(
0.14 + centroid * 0.12,
0.30 + centroid * 0.32,
0.82 + centroid * 0.18
);
stars.update(b.time, pixelRatio);
camRig.update(camera, {
time: b.time,
slowTime: b.slowTime,
aspect,
yaw,
pitch: pitch * 0.65,
tremorX: b.tremorX * 0.18,
tremorY: b.tremorY * 0.18,
tremorZ: b.tremorZ * 0.14,
adaptiveDist: framing.distance,
});
return {
godRayX: 0.5,
godRayY: 0.52,
godRayStrength: 0.10 + flux * 0.14,
godRayColor: 0x6badff,
godRayDecay: 0.94,
heatShimmer: 0.0,
};
},
dispose() {
disposables.forEach((d) => d.dispose?.());
},
};
}
function buildLigoChirpScene(scene, library, options = {}) {
const disposables = [];
const track = (obj) => {
if (obj) disposables.push(obj);
return obj;
};
scene.background = new THREE.Color(0x010308);
scene.fog = new THREE.FogExp2(0x020612, 0.011);
const sky = track(createAtmosphereSky({
radius: 360,
sunDir: [-0.3, 0.45, -0.84],
sunIntensity: 0.14,
sunDiscSize: 0.008,
turbidity: 1.2,
mieG: 0.74,
horizonHaze: 0.22,
horizonColor: 0x07152a,
zenithTint: 0x010207,
alpenglowColor: 0x163868,
alpenglowStrength: 0.18,
starIntensity: 0.95,
nightFloor: 0.34,
}));
scene.add(sky.mesh);
const stars = track(createDeepStarfield({ count: 3800, radius: 240, galaxyTilt: 0.42 }));
scene.add(stars.mesh);
const fluid = options.renderer
? track(new NavierStokesSolver(options.renderer, {
profile: 'storm',
aspect: 1.0,
qualityTier: options.qualityTier || 'high',
isSoftwareGl: Boolean(options.isSoftwareGl),
baseVelHeight: 160,
dyeMultiplier: 2,
jacobiIterations: 18,
}))
: null;
const manifoldGeo = track(new THREE.PlaneGeometry(54, 42, 180, 180));
manifoldGeo.rotateX(-Math.PI * 0.5);
const mPos = manifoldGeo.attributes.position;
for (let i = 0; i < mPos.count; i++) {
const x = mPos.getX(i);
const z = mPos.getZ(i);
const s = computeLigoQuadrupoleStrain(x, z, 0, { sep: 2.85, wellDepth: 2.6, strainAmp: 0.52 });
mPos.setY(i, s.y - 1.15);
}
manifoldGeo.computeVertexNormals();
const manifoldMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: true,
side: THREE.DoubleSide,
uniforms: {
uTime: { value: 0 },
uOrbitAngle: { value: 0 },
uSep: { value: 2.85 },
uWellDepth: { value: 2.95 },
uStrainAmp: { value: 0.62 },
uChirpPulse: { value: 0.0 },
uCentroid: { value: 0.45 },
uRigGain: { value: 1.0 },
},
vertexShader: `
      uniform float uOrbitAngle;
      uniform float uSep;
      uniform float uWellDepth;
      uniform float uStrainAmp;
      uniform float uChirpPulse;

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying vec2 vPlaneXZ;
      varying float vStrain;
      varying float vWell;

      float evalHeight(vec2 xz, out float outStrain, out float outWell) {
        vec2 bh1 = vec2(cos(uOrbitAngle), sin(uOrbitAngle)) * uSep;
        vec2 bh2 = -bh1;
        float d1 = length(xz - bh1);
        float d2 = length(xz - bh2);
        float rs = 1.32;
        float well = -uWellDepth / sqrt(d1 * d1 + rs * rs) - uWellDepth / sqrt(d2 * d2 + rs * rs);

        float r = length(xz);
        float phi = atan(xz.y, xz.x);
        float env = smoothstep(uSep * 0.45, uSep * 1.45, r);
        float decay = 1.0 / sqrt(r + 1.85);
        float chirp = 1.0 + uChirpPulse * exp(-pow((r - 5.5 - uChirpPulse * 10.0) * 0.35, 2.0)) * 1.25;
        float wave = uStrainAmp * env * decay * chirp * cos(2.0 * phi - 0.92 * r + 2.0 * uOrbitAngle);

        outStrain = wave;
        outWell = well;
        return well + wave;
      }

      void main() {
        vec2 xz = position.xz;
        float s0, w0, sX, wX, sZ, wZ;
        float h = evalHeight(xz, s0, w0);
        float eps = 0.14;
        float hx = evalHeight(xz + vec2(eps, 0.0), sX, wX);
        float hz = evalHeight(xz + vec2(0.0, eps), sZ, wZ);

        vec3 displaced = vec3(xz.x, h - 1.15, xz.y);
        vNormal = normalize(vec3(h - hx, eps, h - hz));
        vec4 wp = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = wp.xyz;
        vPlaneXZ = xz;
        vStrain = s0;
        vWell = w0;

        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uCentroid;
      uniform float uRigGain;

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying vec2 vPlaneXZ;
      varying float vStrain;
      varying float vWell;

      float aaGrid(vec2 coord, float thickness) {
        vec2 g = abs(fract(coord - 0.5) - 0.5) / max(vec2(0.0008), fwidth(coord));
        float line = min(g.x, g.y);
        return 1.0 - smoothstep(thickness, thickness + 1.15, line);
      }

      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(0.0, abs(dot(N, V))), 2.6);

        float majorG = aaGrid(vPlaneXZ * 0.625, 0.72);
        float minorG = aaGrid(vPlaneXZ * 2.5, 0.42) * 0.30;
        float grid = clamp(majorG + minorG, 0.0, 1.0);

        float crest = smoothstep(0.02, 0.32, vStrain);
        float trough = smoothstep(-0.02, -0.32, vStrain);
        float wellGlow = clamp(-vWell * 0.24, 0.0, 1.0);

        vec3 baseSapphire = mix(vec3(0.07, 0.38, 0.92), vec3(0.24, 0.76, 1.0), uCentroid);
        vec3 crestCyan = vec3(0.48, 0.92, 1.05);
        vec3 wellAmber = vec3(1.05, 0.58, 0.20);

        vec3 gridCol = mix(baseSapphire, crestCyan, crest * 0.85);
        gridCol = mix(gridCol, wellAmber, pow(wellGlow, 2.0) * 0.72);

        vec3 surfaceSheen = mix(vec3(0.008, 0.022, 0.056), baseSapphire * 0.18, fresnel + crest * 0.35);
        vec3 col = surfaceSheen + gridCol * grid * (0.72 + crest * 0.85 + wellGlow * 0.45) * uRigGain;
        col += vec3(0.03, 0.12, 0.32) * trough * 0.18;

        float edgeR = length(vec2(vPlaneXZ.x / 25.0, vPlaneXZ.y / 19.5));
        float alpha = smoothstep(1.02, 0.56, edgeR) * clamp(0.46 + grid * 0.50 + fresnel * 0.18, 0.0, 0.96);
        if (alpha < 0.01) discard;

        gl_FragColor = vec4(col, alpha);
      }
    `,
}));
const manifoldMesh = new THREE.Mesh(manifoldGeo, manifoldMat);
manifoldMesh.renderOrder = 1;
scene.add(manifoldMesh);
const fluidPlaneGeo = track(new THREE.PlaneGeometry(18.0, 18.0));
fluidPlaneGeo.rotateX(-Math.PI * 0.5);
const fluidPlaneMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
uniforms: {
uFluidTex: { value: fluid ? fluid.scalarTexture : library.noiseLut },
uHasFluid: { value: fluid ? 1.0 : 0.0 },
uBh1: { value: new THREE.Vector2(2.85, 0) },
uBh2: { value: new THREE.Vector2(-2.85, 0) },
uEnergy: { value: 0.45 },
uRigGain: { value: 1.0 },
},
vertexShader: `
      varying vec2 vUv;
      varying vec2 vXZ;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vXZ = wp.xz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
fragmentShader: `
      precision highp float;
      uniform sampler2D uFluidTex;
      uniform float uHasFluid;
      uniform vec2 uBh1;
      uniform vec2 uBh2;
      uniform float uEnergy;
      uniform float uRigGain;
      varying vec2 vUv;
      varying vec2 vXZ;

      void main() {
        vec2 c = vUv * 2.0 - 1.0;
        float r = length(c);
        float outerMask = smoothstep(0.98, 0.35, r);
        // Carve crisp dark gravitational shadow cutouts right around both black hole horizons
        float d1 = length(vXZ - uBh1);
        float d2 = length(vXZ - uBh2);
        float holeCut = smoothstep(1.02, 1.55, d1) * smoothstep(1.02, 1.55, d2);

        vec4 f = uHasFluid > 0.5 ? texture2D(uFluidTex, vUv) : vec4(0.10, 0.22, 0.38, 0.0);
        float lum = length(f.rgb);
        // Soft S-curve tonal compression prevents any additive whiteout!
        vec3 tinted = vec3(f.r * 0.85, f.g * 0.56, f.b * 0.92) / (1.0 + lum * 1.15);
        vec3 col = tinted * (0.48 + uEnergy * 0.52) * uRigGain * outerMask * holeCut;
        float a = clamp(lum * 0.32 * outerMask * holeCut, 0.0, 0.55);
        gl_FragColor = vec4(col, a);
      }
    `,
}));
const fluidPlaneMesh = new THREE.Mesh(fluidPlaneGeo, fluidPlaneMat);
fluidPlaneMesh.position.y = -0.85;
fluidPlaneMesh.renderOrder = 2;
scene.add(fluidPlaneMesh);
const horizonGeo = track(new THREE.SphereGeometry(1.04, 32, 24));
const horizonMat = track(new THREE.MeshBasicMaterial({ color: 0x000000 }));
const photonRingGeo = track(new THREE.PlaneGeometry(4.2, 4.2));
const photonRingMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
uniforms: {
uEnergy: { value: 0.45 },
uRigGain: { value: 1.0 },
},
vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 center = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 toCam = normalize(cameraPosition - center);
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
        vec3 up = cross(toCam, right);
        vec3 wp = center + (right * position.x + up * position.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uEnergy;
      uniform float uRigGain;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0 || r < 0.49) discard;
        // Razor-thin golden Einstein photon ring right outside the pitch-black Schwarzschild shadow
        float ring = exp(-pow((r - 0.53) * 34.0, 2.0));
        float halo = exp(-pow((r - 0.62) * 7.5, 2.0)) * 0.28;
        vec3 col = mix(vec3(0.24, 0.64, 1.05), vec3(1.45, 0.98, 0.46), smoothstep(0.76, 0.51, r));
        float a = (ring * 1.15 + halo) * (0.72 + uEnergy * 0.48) * uRigGain;
        gl_FragColor = vec4(col * a, min(1.0, a));
      }
    `,
}));
const diskGeo = track(new THREE.RingGeometry(1.18, 2.75, 72, 4));
diskGeo.rotateX(-Math.PI * 0.5);
const diskMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: false,
side: THREE.DoubleSide,
blending: THREE.AdditiveBlending,
uniforms: {
uTime: { value: 0 },
uEnergy: { value: 0.45 },
uRigGain: { value: 1.0 },
},
vertexShader: `
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      void main() {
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
      uniform float uRigGain;
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;

      void main() {
        float r = length(vLocalPos.xz);
        float rn = clamp((r - 1.18) / 1.57, 0.0, 1.0);
        float angle = atan(vLocalPos.z, vLocalPos.x);

        // Relativistic Doppler beaming: approaching gas gleams bright white-gold, receding shifts deep amber-crimson
        vec3 tangent = normalize(vec3(-sin(angle), 0.0, cos(angle)));
        vec3 toCam = normalize(cameraPosition - vWorldPos);
        float beta = 0.48;
        float doppler = 1.0 / (1.14 * (1.0 - beta * dot(tangent, toCam)));
        float dopplerBoost = clamp(pow(doppler, 1.45), 0.25, 1.65);

        float spiral = 0.52 + 0.48 * sin(angle * 3.0 + r * 7.2 - uTime * 4.2);
        float radialFade = smoothstep(0.0, 0.14, rn) * pow(1.0 - rn, 1.65);

        vec3 hotInner = vec3(1.38, 1.02, 0.58);
        vec3 warmMid = vec3(0.95, 0.40, 0.12);
        vec3 coolOuter = vec3(0.18, 0.56, 0.98);
        vec3 col = mix(hotInner, warmMid, smoothstep(0.0, 0.55, rn));
        col = mix(col, coolOuter, smoothstep(0.55, 1.0, rn) * 0.52);

        float a = radialFade * spiral * dopplerBoost * (0.46 + uEnergy * 0.36) * uRigGain;
        gl_FragColor = vec4(col * a, min(0.92, a));
      }
    `,
}));
function createBlackHoleNode(scale = 1.0) {
const g = new THREE.Group();
g.scale.setScalar(scale);
const hMesh = new THREE.Mesh(horizonGeo, horizonMat);
hMesh.renderOrder = 10;
const pMesh = new THREE.Mesh(photonRingGeo, photonRingMat);
pMesh.renderOrder = 11;
const dMesh = new THREE.Mesh(diskGeo, diskMat);
dMesh.renderOrder = 9;
g.add(hMesh, pMesh, dMesh);
scene.add(g);
return g;
}
const bh1 = createBlackHoleNode(1.06);
const bh2 = createBlackHoleNode(0.92);
const nebulaLayer = track(createVolumetricStrataLayer({
type: 'aurora',
noise3D: library.noise3D,
blueNoise: library.blueNoise,
center: [0, 8.5, -20.0],
size: [54, 14, 18],
density: 0.22,
steps: 18,
sunDir: [-0.3, 0.5, -0.8],
primaryColor: 0x1668d8,
secondaryColor: 0x30b4e8,
accentColor: 0xffaa38,
opacity: 0.28,
additive: true,
}));
scene.add(nebulaLayer.mesh);
const lookTarget = new THREE.Vector3(0, -1.25, 0);
let chirpDecay = 0;
function driveFluidBinary(orbitAngle, sep, energy, flux) {
if (!fluid) return;
fluid.resetEmitters();
const s = 0.72 + energy * 0.85 + flux * 0.55;
const u1 = 0.5 + (Math.cos(orbitAngle) * sep) / 18.0;
const v1 = 0.5 + (Math.sin(orbitAngle) * sep) / 18.0;
const u2 = 1.0 - u1;
const v2 = 1.0 - v1;
const tx = -Math.sin(orbitAngle);
const ty = Math.cos(orbitAngle);
fluid.setEmitter(0, {
x: u1, y: v1, radius: 0.026,
fx: tx * 1.55 * s, fy: ty * 1.55 * s,
temp: 0.35,
dyeR: 0.28 * s, dyeG: 0.16 * s, dyeB: 0.06 * s, dyeA: 1.0,
active: true,
});
fluid.setEmitter(1, {
x: u2, y: v2, radius: 0.024,
fx: -tx * 1.55 * s, fy: -ty * 1.55 * s,
temp: 0.30,
dyeR: 0.06 * s, dyeG: 0.20 * s, dyeB: 0.34 * s, dyeA: 1.0,
active: true,
});
}
return {
id: 'ligo-chirp',
scaleTier: SCALE_TIERS.TIER_1_MACRO,
cameraConfig: { fov: 46, near: 0.2, far: 520, minDist: 14.0, maxDist: 28.0, baseDist: 19.5 },
bloomConfig: { strength: 0.46, radius: 0.38, threshold: 1.04 },
getFluidDebugTexture: () => (fluid ? fluid.scalarTexture : null),
getSceneMetrics: () => ({
heroType: 'ligo-binary-black-holes',
manifoldSubdivisions: '180x180',
usesFluidSolver: Boolean(fluid),
usesVolumetricStrata: true,
usesAtmosphereSky: true,
fluidTelemetry: fluid ? fluid.getTelemetry() : null,
}),
warmup(renderer, steps = 72, _audioData, opts = {}) {
if (!fluid || !renderer) return;
fluid.syncBudget(renderer, {
aspect: 1.0,
qualityTier: opts.qualityTier || 'high',
isSoftwareGl: Boolean(opts.isSoftwareGl),
});
fluid.warmup(renderer, Math.max(48, steps), (simT) => {
driveFluidBinary(simT * 0.9, 2.85, 0.48, 0.14);
}, 1 / 60);
},
preRender(renderer, _cam, { qualityTier, isSoftwareGl, dt = 1 / 60, time = 0, ballistics }) {
if (!fluid) return;
fluid.syncBudget(renderer, { aspect: 1.0, qualityTier, isSoftwareGl });
const orbitAngle = (ballistics?.simTime ?? time) * 0.85;
driveFluidBinary(orbitAngle, 2.85, ballistics?.energy ?? 0.35, ballistics?.spectralFlux ?? 0.1);
fluid.step(renderer, dt, time);
fluidPlaneMat.uniforms.uFluidTex.value = fluid.scalarTexture;
},
update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, dt = 1 / 60, stageRig = 0 }) {
const framing = computeBatch3CameraFraming(aspect, {
heroHalfWidth: 10.5,
heroHalfHeight: 5.8,
vFovDeg: 46,
minDist: 14.5,
maxDist: 23.0,
});
const sub = b.subEnergy ?? 0;
const flux = b.spectralFlux ?? 0;
const energy = b.energy ?? 0;
const centroid = b.spectralCentroid ?? 0.45;
const rigGain = stageRig === 1 ? 1.24 : stageRig === 2 ? 1.12 : stageRig === 3 ? 0.84 : 1.0;
chirpDecay = Math.max(flux * 1.4, chirpDecay * Math.exp(-dt * 2.2));
const sep = 2.95 - sub * 0.25;
const orbitAngle = b.simTime * 0.85;
const wellDepth = 2.75 + sub * 1.05;
const strainAmp = 0.52 + energy * 0.42 + chirpDecay * 0.35;
const sample = computeLigoQuadrupoleStrain(0, 0, orbitAngle / 0.85, { sep, omega: 0.85 });
const bhY = -1.15 - sub * 0.28;
bh1.position.set(sample.bh1[0], bhY, sample.bh1[1]);
bh2.position.set(sample.bh2[0], bhY, sample.bh2[1]);
manifoldMat.uniforms.uTime.value = b.simTime;
manifoldMat.uniforms.uOrbitAngle.value = orbitAngle;
manifoldMat.uniforms.uSep.value = sep;
manifoldMat.uniforms.uWellDepth.value = wellDepth;
manifoldMat.uniforms.uStrainAmp.value = strainAmp;
manifoldMat.uniforms.uChirpPulse.value = chirpDecay;
manifoldMat.uniforms.uCentroid.value = centroid;
manifoldMat.uniforms.uRigGain.value = rigGain;
fluidPlaneMat.uniforms.uBh1.value.set(sample.bh1[0], sample.bh1[1]);
fluidPlaneMat.uniforms.uBh2.value.set(sample.bh2[0], sample.bh2[1]);
fluidPlaneMat.uniforms.uEnergy.value = 0.42 + energy * 0.72;
fluidPlaneMat.uniforms.uRigGain.value = rigGain;
photonRingMat.uniforms.uEnergy.value = 0.42 + energy * 0.65 + flux * 0.45;
photonRingMat.uniforms.uRigGain.value = rigGain;
diskMat.uniforms.uTime.value = b.simTime;
diskMat.uniforms.uEnergy.value = 0.42 + sub * 0.65 + energy * 0.40;
diskMat.uniforms.uRigGain.value = rigGain;
nebulaLayer.uniforms.uTime.value = b.simTime;
nebulaLayer.uniforms.uAudioEnergy.value = 0.35 + energy * 0.75;
nebulaLayer.uniforms.uHighShimmer.value = flux;
stars.update(b.time, pixelRatio);
const camYaw = Math.sin(b.slowTime * 0.15) * 0.24 + yaw * 0.52;
const camElev = 0.46 + Math.cos(b.slowTime * 0.12) * 0.06 + pitch * 0.28;
const cosE = Math.cos(camElev);
camera.position.set(
Math.sin(camYaw) * cosE * framing.distance + b.tremorX * 0.6,
Math.sin(camElev) * framing.distance + b.tremorY * 0.4,
Math.cos(camYaw) * cosE * framing.distance
);
camera.lookAt(lookTarget);
return {
shockCenterX: 0.5,
shockCenterY: 0.5,
shockRadius: 0.12 + (1.0 - Math.min(1, chirpDecay)) * 0.45,
shockStrength: chirpDecay * 0.008,
godRayX: 0.5,
godRayY: 0.52,
godRayStrength: 0.10 + flux * 0.14,
godRayColor: 0x75d6ff,
godRayDecay: 0.945,
heatShimmer: 0.0,
};
},
dispose() {
disposables.forEach((d) => d.dispose?.());
},
};
}

return { computeKyotoTerrainHeight, computeBambooSwayOffset, computeVeniceCanalWave, computeNfwHaloDensity, computeLigoQuadrupoleStrain, computeLorentzHelixPoint, computeBatch3CameraFraming, buildKyotoBambooRainScene, buildVeniceCanalScene, buildCosmicWebScene, buildLigoChirpScene };
})();
if(!__mods["cinema-scenes-batch4.js"])__mods["cinema-scenes-batch4.js"]=(function(){
const THREE = __mods["../../node_modules/three/build/three.module.js"];
const { SCALE_TIERS } = __mods["audio-ballistics.js"];
const { createDeepStarfield } = __mods["cinema-particles.js"];
const { createAtmosphereSky } = __mods["atmosphere-sky.js"];
const { createPlanarReflection, createWetSurfaceMaterial, REFLECTION_EXCLUDE_LAYER } = __mods["planar-reflection.js"];
const { createVolumetricStrataLayer } = __mods["volumetric-strata.js"];
const { NavierStokesSolver } = __mods["fluid-solver.js"];
const { CinemaCameraRig } = __mods["cinema-camera.js"];
const { CrtBeamEngine, TRACE_MODES } = __mods["crt-beam-engine.js"];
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
function computeRelativisticDopplerFactor(beta = 0.42, cosPhi = 0.0) {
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
function computeRosensweigHeight(x, z, time = 0, fieldStrength = 1.0, spikeRings = 7) {
const r = Math.hypot(x, z);
const env = Math.exp(-r * r * 0.24);
const bExcess = Math.max(0, fieldStrength - 0.18);
const theta = Math.atan2(z, x);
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
function computeTeslaArcPoint(s, time = 0, seed = 1.0, branchAmp = 0.34) {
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
function computeAnamorphicStreakProfile(x, y, streakLength = 3.2, verticalWidth = 0.08) {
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
function computeOpticalLatticePotential(x, y, z, waveNumber = Math.PI, depth = 1.0) {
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
function computeBatch4CameraFraming(aspect = 16 / 9, {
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
function buildGargantuaAccretionScene(scene, library, options = {}) {
const disposables = [];
const track = (obj) => {
if (obj) disposables.push(obj);
return obj;
};
const rand = mulberry32(811409);
scene.background = new THREE.Color(0x010205);
scene.fog = new THREE.FogExp2(0x020308, 0.0055);
if (library.envRT?.texture) scene.environment = library.envRT.texture;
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
const diskGroup = new THREE.Group();
diskGroup.rotation.z = 0.14;
diskGroup.rotation.x = 0.12;
scene.add(diskGroup);
const diskGeo = track(new THREE.RingGeometry(2.85, 11.65, 144, 42));
diskGeo.rotateX(-Math.PI * 0.5);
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
const eqDiskUpper = new THREE.Mesh(diskGeo, eqDiskMat);
eqDiskUpper.position.y = 0.14;
eqDiskUpper.scale.set(0.96, 1.0, 0.96);
eqDiskUpper.rotation.y = 0.8;
eqDiskUpper.renderOrder = 7;
diskGroup.add(eqDiskUpper);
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
const KNOT_COUNT = 28000;
const knotGeo = track(new THREE.BufferGeometry());
const kPos = new Float32Array(KNOT_COUNT * 3);
const kSeed = new Float32Array(KNOT_COUNT * 4);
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
const __re0 = __mods["cinema-scenes-active-legacy.js"];
function buildAnamorphicRigScene(scene, library, options = {}) {
const disposables = [];
const track = (obj) => {
if (obj) disposables.push(obj);
return obj;
};
const hdrFloatSupported = options.hdrFloatSupported !== false;
scene.background = new THREE.Color(0x04060b);
scene.fog = new THREE.FogExp2(0x050912, 0.016);
if (library.envRT?.texture) scene.environment = library.envRT.texture;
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
const archOuter = new THREE.Mesh(track(new THREE.TorusGeometry(8.8, 0.22, 12, 64, Math.PI)), matteSteelMat);
const archInner = new THREE.Mesh(track(new THREE.TorusGeometry(8.1, 0.16, 12, 64, Math.PI)), matteSteelMat);
archInner.position.z = 0.55;
gantryGroup.add(archOuter, archInner);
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
const opticGroup = new THREE.Group();
opticGroup.position.set(0, 4.15, -1.6);
scene.add(opticGroup);
const outerBarrel = new THREE.Mesh(track(new THREE.TorusGeometry(2.38, 0.18, 20, 64)), matteSteelMat);
const brassFocusRing = new THREE.Mesh(track(new THREE.TorusGeometry(2.14, 0.09, 16, 64)), lensBrassMat);
brassFocusRing.position.z = 0.24;
const innerApertureRing = new THREE.Mesh(track(new THREE.TorusGeometry(1.88, 0.065, 16, 64)), matteSteelMat);
innerApertureRing.position.z = -0.22;
opticGroup.add(outerBarrel, brassFocusRing, innerApertureRing);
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
function buildBoseEinsteinScene(scene, library, options = {}) {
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
const helmholtzGeo = track(new THREE.TorusGeometry(4.45, 0.26, 18, 64));
helmholtzGeo.rotateX(Math.PI * 0.5);
const coilTop = new THREE.Mesh(helmholtzGeo, copperCoilMat);
coilTop.position.y = 2.45;
const coilBot = new THREE.Mesh(helmholtzGeo, copperCoilMat);
coilBot.position.y = -2.45;
chamberGroup.add(coilTop, coilBot);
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
const a = (i / 6) * Math.PI * 2;
_q.identity();
_v.set(Math.cos(a) * 4.85, -0.45, Math.sin(a) * 4.85);
_m.compose(_v, _q, _s);
struts.setMatrixAt(i, _m);
}
struts.instanceMatrix.needsUpdate = true;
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
const NX = 12, NZ = 12, NY = 6;
const ATOM_COUNT = NX * NZ * NY;
const atomGeo = track(new THREE.IcosahedronGeometry(0.066, 2));
const aAtomGrid = new Float32Array(ATOM_COUNT * 4);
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
const CLOUD_COUNT = 20000;
const cloudGeo = track(new THREE.BufferGeometry());
const cPos = new Float32Array(CLOUD_COUNT * 3);
const cSeed = new Float32Array(CLOUD_COUNT * 3);
for (let i = 0; i < CLOUD_COUNT; i++) {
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

return Object.assign({}, { buildFerrofluidCrownScene: __re0.buildFerrofluidCrownScene }, { computeRelativisticDopplerFactor, computeRosensweigHeight, computeTeslaArcPoint, computeAnamorphicStreakProfile, computeOpticalLatticePotential, computeBatch4CameraFraming, buildGargantuaAccretionScene, buildAnamorphicRigScene, buildBoseEinsteinScene });
})();
if(!__mods["cinema-scenes-batch5.js"])__mods["cinema-scenes-batch5.js"]=(function(){
const THREE = __mods["../../node_modules/three/build/three.module.js"];
const { SCALE_TIERS } = __mods["audio-ballistics.js"];
const { createAtmosphereSky } = __mods["atmosphere-sky.js"];
const { createPlanarReflection, createWetSurfaceMaterial, REFLECTION_EXCLUDE_LAYER } = __mods["planar-reflection.js"];
const { createVolumetricStrataLayer } = __mods["volumetric-strata.js"];
const { CrtBeamEngine, TRACE_MODES } = __mods["crt-beam-engine.js"];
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
function computeStainedGlassTransmittance(rNorm = 0.5, theta = 0, petals = 12, bandEnergy = 0.5) {
const r = Math.max(0, Math.min(1.15, Number(rNorm) || 0));
const nPetals = Math.max(4, Math.round(Number(petals) || 12));
const e = Math.max(0, Math.min(2, Number(bandEnergy) || 0));
const sectorAngle = (Math.PI * 2) / nPetals;
const localAng = Math.abs((((theta % sectorAngle) + sectorAngle) % sectorAngle) - sectorAngle * 0.5);
const spokeDist = localAng * Math.max(0.18, r);
const onSpoke = spokeDist < 0.022 && r > 0.14;
const onRing = Math.abs(r - 0.18) < 0.026 || Math.abs(r - 0.54) < 0.028 || Math.abs(r - 0.88) < 0.032 || r > 0.985;
const stoneMask = onSpoke || onRing ? 1.0 : 0.0;
const opticalDepth = 0.45 + 0.55 * r + (stoneMask > 0.5 ? 6.0 : 0.0);
const sectorIdx = Math.floor((((theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / sectorAngle) % 4;
const alphaTable = [
[0.18, 1.85, 1.55],
[1.75, 0.92, 0.14],
[0.12, 0.56, 2.05],
[1.60, 0.24, 0.88],
];
const a = alphaTable[sectorIdx];
const gain = (1.0 - stoneMask) * (0.72 + e * 0.78);
const cr = Math.exp(-a[0] * opticalDepth) * gain;
const cg = Math.exp(-a[1] * opticalDepth) * gain;
const cb = Math.exp(-a[2] * opticalDepth) * gain;
const transmittance = Math.max(0, Math.min(2.5, (0.2126 * cr + 0.7152 * cg + 0.0722 * cb)));
return {
transmittance,
stoneMask,
color: { r: cr, g: cg, b: cb },
};
}
function computeHologramInterferenceField(theta = 0, phi = 0.5, time = 0, subEnergy = 0.5) {
const th = Number(theta) || 0;
const ph = Number(phi) || 0;
const t = Number(time) || 0;
const sub = Math.max(0, Math.min(2, Number(subEnergy) || 0));
const y32 = Math.sin(ph) * Math.sin(ph) * Math.cos(ph) * Math.cos(3.0 * th - t * 1.15);
const y50 = (63.0 * Math.pow(Math.cos(ph), 5) - 70.0 * Math.pow(Math.cos(ph), 3) + 15.0 * Math.cos(ph)) * 0.08 * Math.sin(t * 0.85);
const standing = Math.cos(ph * 6.0 - t * 1.8) * Math.sin(th * 4.0 + t * 0.65) * 0.28;
const amplitude = (0.22 + sub * 0.42) * (y32 * 0.85 + y50 * 0.55 + standing);
const phase = (th * 3.0 + ph * 5.0 - t * 1.4) % (Math.PI * 2);
const ndotv = Math.abs(Math.cos(ph));
const fresnelGain = 0.08 + 0.92 * Math.pow(Math.max(0, 1.0 - ndotv), 3.2);
return {
amplitude,
phase,
fresnelGain,
};
}
function computeInfinityBounceAttenuation(bounceIndex = 0, reflectivity = 0.86, glassAbsorb = 0.045) {
const k = Math.max(0, Number(bounceIndex) || 0);
const R = Math.max(0.1, Math.min(0.99, Number(reflectivity) || 0.86));
const gA = Math.max(0, Math.min(0.4, Number(glassAbsorb) || 0.045));
const base = Math.pow(R, k);
const rGain = base * Math.exp(-gA * 1.45 * k);
const gGain = base * Math.exp(-gA * 0.72 * k);
const bGain = base * Math.exp(-gA * 0.55 * k);
const luminance = 0.2126 * rGain + 0.7152 * gGain + 0.0722 * bGain;
return {
luminance,
rGain,
gGain,
bGain,
};
}
function computeKineticChandelierHeight(ringNorm = 0.5, angle = 0, time = 0, bandEnergy = 0.5, flux = 0.2) {
const rn = Math.max(0, Math.min(1, Number(ringNorm) || 0));
const a = Number(angle) || 0;
const t = Number(time) || 0;
const e = Math.max(0, Math.min(2, Number(bandEnergy) || 0));
const f = Math.max(0, Math.min(2, Number(flux) || 0));
const radialPhase = rn * 5.8 - t * 1.45;
const radialWave = Math.cos(radialPhase) * Math.exp(-rn * 0.45);
const helicalWave = Math.sin(a * 3.0 - rn * 3.2 - t * 0.95) * (0.35 + rn * 0.55);
const domeLift = (1.0 - rn * rn) * (0.28 + e * 0.58);
const yOffset = (0.45 + e * 0.62) * radialWave + (0.26 + f * 0.34) * helicalWave + domeLift;
const velocityHint = -Math.sin(radialPhase) * 1.45 - Math.cos(a * 3.0 - rn * 3.2 - t * 0.95) * 0.95;
const filamentGlow = Math.max(0.18, Math.min(2.4, 0.55 + e * 0.92 + Math.max(0, radialWave) * 0.38 + f * 0.25));
return {
yOffset,
velocityHint,
filamentGlow,
};
}
function computeNeonDischargeRadiance(s = 0.5, tubeIndex = 0, time = 0, bandEnergy = 0.5) {
const u = Math.max(0, Math.min(1, Number(s) || 0));
const idx = Number(tubeIndex) || 0;
const t = Number(time) || 0;
const e = Math.max(0, Math.min(2, Number(bandEnergy) || 0));
const smooth = (edge0, edge1, x) => {
const k = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
return k * k * (3.0 - 2.0 * k);
};
const cathodeMask = smooth(0.0, 0.085, u) * smooth(0.0, 0.085, 1.0 - u);
const ionizationRipple = 1.0 + (0.04 + e * 0.09) * Math.sin(u * 14.0 - t * 5.2 + idx * 1.7);
const radiance = cathodeMask * (0.62 + e * 0.95) * ionizationRipple;
return {
radiance,
cathodeMask,
ionizationRipple,
};
}
function computeBatch5CameraFraming(aspect = 16 / 9, {
heroHalfWidth = 6.8,
heroHalfHeight = 4.2,
vFovDeg = 46,
minDist = 9.0,
maxDist = 26.0,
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
};
}
function buildCathedralRoseScene(scene, library, options = {}) {
const disposables = [];
const track = (obj) => {
if (obj) disposables.push(obj);
return obj;
};
const hdrFloatSupported = options.hdrFloatSupported !== false;
const rand = mulberry32(50101);
scene.background = new THREE.Color(0x06080f);
scene.fog = new THREE.FogExp2(0x070a12, 0.018);
if (library.envRT?.texture) scene.environment = library.envRT.texture;
const sky = track(createAtmosphereSky({
preset: 'alpenglow',
sunElevationDeg: 11.5,
sunAzimuthDeg: 180,
turbidity: 3.4,
rayleigh: 1.5,
mieCoefficient: 0.0085,
exposure: 0.55,
}));
scene.add(sky.mesh);
const hemiLight = new THREE.HemisphereLight(0x5a7cb8, 0x1a1410, 0.85);
scene.add(hemiLight);
const roseSunLight = new THREE.DirectionalLight(0xffb454, 2.35);
roseSunLight.position.set(0.0, 9.0, -14.0);
scene.add(roseSunLight);
const roseOculusPt = new THREE.PointLight(0xff9c38, 36.0, 26.0, 1.45);
roseOculusPt.position.set(0, 6.2, -5.2);
scene.add(roseOculusPt);
const sapphireSideL = new THREE.PointLight(0x3a76ff, 18.0, 20.0, 1.5);
sapphireSideL.position.set(-5.5, 4.4, -2.5);
scene.add(sapphireSideL);
const rubySideR = new THREE.PointLight(0xe0425a, 18.0, 20.0, 1.5);
rubySideR.position.set(5.5, 4.4, -2.5);
scene.add(rubySideR);
const planarRefl = track(createPlanarReflection({
yLevel: 0.0,
hdrFloatSupported,
clipBias: 0.01,
}));
const naveFloorPack = createWetSurfaceMaterial({
reflectionTexture: planarRefl.texture,
textureMatrix: planarRefl.textureMatrix,
normalMap: library.basalt.normalMap,
roughnessMap: library.basalt.roughnessMap,
mode: 'wet-stone',
rippleIntensity: 0.05,
reflectStrength: 0.78,
roughnessScale: 0.24,
distortion: 0.004,
baseColor: new THREE.Color(0x0c0e14),
fogColor: new THREE.Color(0x070a12),
fogDensity: 0.018,
accentLightPos: new THREE.Vector3(0.0, 6.2, -7.2),
accentLightColor: new THREE.Color(0xffaa44),
secondLightColor: new THREE.Color(0x326eff),
});
track(naveFloorPack.material);
const floorGeo = track(new THREE.PlaneGeometry(66, 66, 1, 1));
floorGeo.rotateX(-Math.PI * 0.5);
const floorMesh = new THREE.Mesh(floorGeo, naveFloorPack.material);
scene.add(floorMesh);
const incenseHaze = track(createVolumetricStrataLayer({
type: 'street-fog',
noise3D: library.noise3D,
blueNoise: library.blueNoise,
center: [0, 5.2, -16.5],
size: [30, 14, 10],
density: 0.20,
steps: 18,
colorA: new THREE.Color(0x2c4a82),
colorB: new THREE.Color(0xffa448),
}));
scene.add(incenseHaze.mesh);
const limestoneMat = track(new THREE.MeshStandardMaterial({
color: 0x26252c,
roughness: 0.86,
metalness: 0.04,
normalMap: library.basalt.normalMap,
normalScale: new THREE.Vector2(0.24, 0.24),
roughnessMap: library.basalt.roughnessMap,
}));
const darkTraceryMat = track(new THREE.MeshStandardMaterial({
color: 0x13141a,
roughness: 0.74,
metalness: 0.14,
normalMap: library.basalt.normalMap,
normalScale: new THREE.Vector2(0.22, 0.22),
}));
const gildedBronzeMat = track(new THREE.MeshStandardMaterial({
color: 0xc89a4a,
roughness: 0.28,
metalness: 0.88,
}));
const wroughtIronMat = track(new THREE.MeshStandardMaterial({
color: 0x181a20,
roughness: 0.48,
metalness: 0.78,
}));
const candleWaxMat = track(new THREE.MeshStandardMaterial({
color: 0xd8cdb8,
roughness: 0.65,
metalness: 0.02,
emissive: new THREE.Color(0x3a2008),
emissiveIntensity: 0.35,
}));
const ROSE_Y = 5.65;
const ROSE_Z = -7.6;
const ROSE_R = 4.25;
const wallShape = new THREE.Shape();
wallShape.moveTo(-17, 0);
wallShape.lineTo(17, 0);
wallShape.lineTo(17, 13.5);
wallShape.lineTo(-17, 13.5);
wallShape.closePath();
const roseHole = new THREE.Path();
roseHole.absarc(0, ROSE_Y, ROSE_R + 0.12, 0, Math.PI * 2, true);
wallShape.holes.push(roseHole);
const wallGeo = track(new THREE.ExtrudeGeometry(wallShape, {
depth: 1.15,
bevelEnabled: true,
bevelThickness: 0.10,
bevelSize: 0.08,
bevelSegments: 2,
curveSegments: 64,
}));
const wPos = wallGeo.attributes.position;
const wUv = wallGeo.attributes.uv;
for (let i = 0; i < wPos.count; i++) {
wUv.setXY(i, wPos.getX(i) * 0.14, wPos.getY(i) * 0.14);
}
wUv.needsUpdate = true;
const backWall = new THREE.Mesh(wallGeo, limestoneMat);
backWall.position.set(0, 0, ROSE_Z - 0.55);
scene.add(backWall);
const roseGroup = new THREE.Group();
roseGroup.position.set(0, ROSE_Y, ROSE_Z + 0.18);
scene.add(roseGroup);
const outerMoulding = new THREE.Mesh(track(new THREE.TorusGeometry(ROSE_R + 0.14, 0.26, 16, 64)), limestoneMat);
const gildedTrimRing = new THREE.Mesh(track(new THREE.TorusGeometry(ROSE_R - 0.08, 0.065, 12, 64)), gildedBronzeMat);
gildedTrimRing.position.z = 0.20;
const midTraceryRing = new THREE.Mesh(track(new THREE.TorusGeometry(ROSE_R * 0.56, 0.11, 12, 48)), darkTraceryMat);
midTraceryRing.position.z = 0.12;
const innerOculusRing = new THREE.Mesh(track(new THREE.TorusGeometry(ROSE_R * 0.21, 0.11, 12, 36)), darkTraceryMat);
innerOculusRing.position.z = 0.14;
roseGroup.add(outerMoulding, gildedTrimRing, midTraceryRing, innerOculusRing);
const SPOKE_COUNT = 12;
const spokeGeo = track(new THREE.BoxGeometry(0.11, ROSE_R * 1.96, 0.24));
const spokeMesh = new THREE.InstancedMesh(spokeGeo, darkTraceryMat, SPOKE_COUNT / 2);
const medalGeo = track(new THREE.TorusGeometry(0.46, 0.068, 10, 24));
const medalMesh = new THREE.InstancedMesh(medalGeo, darkTraceryMat, SPOKE_COUNT);
const bossGeo = track(new THREE.OctahedronGeometry(0.16, 0));
const bossMesh = new THREE.InstancedMesh(bossGeo, gildedBronzeMat, SPOKE_COUNT);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _e = new THREE.Euler();
for (let i = 0; i < SPOKE_COUNT / 2; i++) {
const a = (i / (SPOKE_COUNT / 2)) * Math.PI;
_e.set(0, 0, a);
_q.setFromEuler(_e);
_v.set(0, 0, 0.12);
_m.compose(_v, _q, _s);
spokeMesh.setMatrixAt(i, _m);
}
for (let i = 0; i < SPOKE_COUNT; i++) {
const a = ((i + 0.5) / SPOKE_COUNT) * Math.PI * 2;
const mr = ROSE_R * 0.77;
_q.identity();
_v.set(Math.cos(a) * mr, Math.sin(a) * mr, 0.12);
_m.compose(_v, _q, _s);
medalMesh.setMatrixAt(i, _m);
const br = ROSE_R * 0.56;
_v.set(Math.cos(a) * br, Math.sin(a) * br, 0.19);
_m.compose(_v, _q, _s);
bossMesh.setMatrixAt(i, _m);
}
spokeMesh.instanceMatrix.needsUpdate = true;
medalMesh.instanceMatrix.needsUpdate = true;
bossMesh.instanceMatrix.needsUpdate = true;
roseGroup.add(spokeMesh, medalMesh, bossMesh);
const stainedGlassMat = track(new THREE.ShaderMaterial({
side: THREE.FrontSide,
uniforms: {
uTime: { value: 0 },
uEnergy: { value: 0.5 },
uSub: { value: 0.35 },
uFlux: { value: 0.2 },
uCentroid: { value: 0.45 },
uRigGain: { value: 1.0 },
uAudioSpectrumTex: { value: library.noiseLut },
uSpectrumHead: { value: 0.0 },
},
vertexShader: `
      varying vec2 vUv;
      varying vec3 vLocal;
      void main() {
        vUv = uv;
        vLocal = position;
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
      uniform sampler2D uAudioSpectrumTex;
      uniform float uSpectrumHead;
      varying vec2 vUv;
      varying vec3 vLocal;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float ang = atan(p.y, p.x);
        float normAng = fract((ang + 3.14159265) / 6.2831853);

        // 12-fold Gothic rosette symmetry
        float petals = 12.0;
        float sectorId = floor(normAng * petals);
        float secU = fract(normAng * petals);
        float secDist = abs(secU - 0.5) * 2.0;

        // Sample live FFT band per rosette petal
        float bandPos = fract(sectorId / petals * 0.78 + 0.06);
        float spec = texture2D(uAudioSpectrumTex, vec2(bandPos, fract(uSpectrumHead))).r;
        float liveE = clamp(spec * 0.95 + uEnergy * 0.35, 0.12, 1.45);

        // Concentric leaded-glass lancet & trefoil geometry
        float lancetArch = smoothstep(0.03, 0.09, abs(r - (0.36 + 0.16 * (1.0 - secDist * secDist))));
        float outerLobe = smoothstep(0.02, 0.06, abs(r - (0.72 + 0.13 * cos(secDist * 3.14159))));
        float innerOculus = smoothstep(0.18, 0.22, r);
        float spokeLead = smoothstep(0.025, 0.065, secDist * max(0.22, r));
        float radialLead = smoothstep(0.014, 0.035, abs(fract(r * 5.0) - 0.5));
        float leadMask = lancetArch * outerLobe * spokeLead * mix(0.65, 1.0, radialLead);

        // Antique Chartres stained-glass palette (Beer-Lambert backlit jewels)
        vec3 colRuby = vec3(1.55, 0.16, 0.24);
        vec3 colSapphire = vec3(0.14, 0.44, 1.65);
        vec3 colAmber = vec3(1.68, 0.92, 0.18);
        vec3 colEmerald = vec3(0.14, 1.08, 0.62);

        float ringZone = floor(r * 4.0);
        float modIdx = mod(sectorId + ringZone, 4.0);
        vec3 jewel = colAmber;
        if (modIdx < 0.5) jewel = colRuby;
        else if (modIdx < 1.5) jewel = colSapphire;
        else if (modIdx < 2.5) jewel = colAmber;
        else jewel = colEmerald;

        // Warm golden center oculus medallion
        vec3 oculusCol = mix(vec3(1.95, 1.25, 0.42), vec3(1.55, 0.45, 0.22), smoothstep(0.04, 0.19, r));
        jewel = mix(oculusCol, jewel, innerOculus);

        // Centroid color-temperature balance (warm sunset <-> twilight sapphire)
        jewel = mix(jewel, jewel * vec3(0.84, 0.98, 1.24), clamp((uCentroid - 0.42) * 0.75, 0.0, 0.45));

        // Hand-blown medieval glass thickness bubbles & uneven antique texture
        vec2 cell = floor(vec2(normAng * 48.0, r * 18.0));
        float cellVar = 0.76 + 0.42 * hash21(cell);
        float ripple = 0.92 + 0.08 * sin(r * 28.0 + ang * 12.0 + uTime * 0.35);

        // Golden sunbeam hotspot behind upper-center of rose
        float sunHot = exp(-dot(p - vec2(0.0, 0.18), p - vec2(0.0, 0.18)) * 1.85);
        float radGain = (0.72 + sunHot * (0.68 + uSub * 0.45) + liveE * 0.52 + uFlux * 0.22) * uRigGain;

        vec3 glass = jewel * cellVar * ripple * radGain * leadMask;
        // Dark wrought-lead cames with subtle warm rim reflection
        vec3 leadCol = vec3(0.025, 0.024, 0.030);
        vec3 finalCol = mix(leadCol, glass, leadMask);

        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
}));
const roseGlassMesh = new THREE.Mesh(track(new THREE.CircleGeometry(ROSE_R, 64)), stainedGlassMat);
roseGlassMesh.position.z = -0.02;
roseGroup.add(roseGlassMesh);
const pierGroup = new THREE.Group();
scene.add(pierGroup);
const pierXs = [-7.6, 7.6, -11.4, 11.4, -7.6, 7.6];
const pierZs = [-4.2, -4.2, -1.0, -1.0, 2.2, 2.2];
const colShaftGeo = track(new THREE.CylinderGeometry(0.48, 0.56, 12.6, 16));
const colPlinthGeo = track(new THREE.BoxGeometry(1.45, 0.65, 1.45));
const colCapGeo = track(new THREE.CylinderGeometry(0.76, 0.50, 0.62, 12));
const ribColGeo = track(new THREE.CylinderGeometry(0.16, 0.16, 12.2, 8));
const pierShafts = new THREE.InstancedMesh(colShaftGeo, limestoneMat, pierXs.length);
const pierPlinths = new THREE.InstancedMesh(colPlinthGeo, limestoneMat, pierXs.length);
const pierCaps = new THREE.InstancedMesh(colCapGeo, darkTraceryMat, pierXs.length);
const engagedShafts = new THREE.InstancedMesh(ribColGeo, darkTraceryMat, pierXs.length * 4);
for (let i = 0; i < pierXs.length; i++) {
const px = pierXs[i];
const pz = pierZs[i];
_q.identity();
_v.set(px, 6.4, pz);
_m.compose(_v, _q, _s);
pierShafts.setMatrixAt(i, _m);
_v.set(px, 0.325, pz);
_m.compose(_v, _q, _s);
pierPlinths.setMatrixAt(i, _m);
_v.set(px, 11.2, pz);
_m.compose(_v, _q, _s);
pierCaps.setMatrixAt(i, _m);
for (let k = 0; k < 4; k++) {
const ka = (k / 4) * Math.PI * 2 + Math.PI / 4;
_v.set(px + Math.cos(ka) * 0.50, 6.2, pz + Math.sin(ka) * 0.50);
_m.compose(_v, _q, _s);
engagedShafts.setMatrixAt(i * 4 + k, _m);
}
}
pierShafts.instanceMatrix.needsUpdate = true;
pierPlinths.instanceMatrix.needsUpdate = true;
pierCaps.instanceMatrix.needsUpdate = true;
engagedShafts.instanceMatrix.needsUpdate = true;
pierGroup.add(pierShafts, pierPlinths, pierCaps, engagedShafts);
for (const az of [-4.2, 2.2]) {
const archMesh = new THREE.Mesh(track(new THREE.TorusGeometry(7.6, 0.32, 12, 48, Math.PI)), limestoneMat);
archMesh.position.set(0, 10.6, az);
pierGroup.add(archMesh);
}
const candPositions = [[-4.9, -2.6], [4.9, -2.6], [-8.6, 0.4], [8.6, 0.4]];
const flameMeshes = [];
const flameMat = track(new THREE.MeshBasicMaterial({
color: new THREE.Color(2.4, 1.45, 0.42),
}));
const stemGeo = track(new THREE.CylinderGeometry(0.055, 0.085, 2.2, 10));
const baseGeo = track(new THREE.CylinderGeometry(0.32, 0.48, 0.24, 12));
const barGeo = track(new THREE.BoxGeometry(0.95, 0.05, 0.06));
const candleGeo = track(new THREE.CylinderGeometry(0.042, 0.046, 0.38, 10));
const flameGeo = track(new THREE.ConeGeometry(0.045, 0.16, 8));
for (const [cx, cz] of candPositions) {
const cg = new THREE.Group();
cg.position.set(cx, 0, cz);
const base = new THREE.Mesh(baseGeo, wroughtIronMat);
base.position.y = 0.12;
const stem = new THREE.Mesh(stemGeo, wroughtIronMat);
stem.position.y = 1.22;
const bar = new THREE.Mesh(barGeo, gildedBronzeMat);
bar.position.y = 2.30;
cg.add(base, stem, bar);
for (let k = -1; k <= 1; k++) {
const cMesh = new THREE.Mesh(candleGeo, candleWaxMat);
cMesh.position.set(k * 0.36, 2.50, 0);
const fMesh = new THREE.Mesh(flameGeo, flameMat);
fMesh.position.set(k * 0.36, 2.76, 0);
cg.add(cMesh, fMesh);
flameMeshes.push({ mesh: fMesh, phase: rand() * Math.PI * 2 });
}
scene.add(cg);
}
const SHAFT_COUNT = 12;
const shaftGeo = track(new THREE.CylinderGeometry(0.32, 1.38, 11.5, 16, 1, true));
const shaftMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
side: THREE.DoubleSide,
uniforms: {
uTime: { value: 0 },
uEnergy: { value: 0.5 },
uFlux: { value: 0.2 },
uRigGain: { value: 1.0 },
},
vertexShader: `
      attribute vec3 aColor;
      attribute float aPhase;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vCol;
      varying float vPhase;
      void main() {
        vUv = uv;
        vCol = aColor;
        vPhase = aPhase;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormalV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uFlux;
      uniform float uRigGain;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vCol;
      varying float vPhase;
      void main() {
        vec3 V = normalize(vViewPos);
        float edgeFade = pow(abs(dot(normalize(vNormalV), V)), 1.65);
        float topFade = smoothstep(1.0, 0.78, vUv.y);
        float botFade = smoothstep(0.0, 0.36, vUv.y);
        float pulse = 0.75 + 0.25 * sin(uTime * 0.65 + vPhase);
        float alpha = edgeFade * topFade * botFade * (0.048 + uEnergy * 0.048 + uFlux * 0.022) * pulse * uRigGain;
        gl_FragColor = vec4(vCol * alpha * 1.45, alpha);
      }
    `,
}));
const shaftColors = new Float32Array(SHAFT_COUNT * 3);
const shaftPhases = new Float32Array(SHAFT_COUNT);
const paletteShaft = [
[1.35, 0.32, 0.36],
[0.28, 0.62, 1.45],
[1.45, 0.92, 0.30],
[0.24, 1.08, 0.68],
];
const shaftInst = new THREE.InstancedMesh(shaftGeo, shaftMat, SHAFT_COUNT);
shaftInst.layers.set(REFLECTION_EXCLUDE_LAYER);
for (let i = 0; i < SHAFT_COUNT; i++) {
const a = (i / SHAFT_COUNT) * Math.PI * 2;
const rx = Math.cos(a) * (ROSE_R * 0.56);
const ry = ROSE_Y + Math.sin(a) * (ROSE_R * 0.52);
const pStart = new THREE.Vector3(rx, ry, ROSE_Z + 0.5);
const pEnd = new THREE.Vector3(rx * 1.35, 0.1, ROSE_Z + 9.2);
const mid = pStart.clone().add(pEnd).multiplyScalar(0.5);
const dir = pEnd.clone().sub(pStart).normalize();
_q.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
_m.compose(mid, _q, _s);
shaftInst.setMatrixAt(i, _m);
const c = paletteShaft[i % paletteShaft.length];
shaftColors[i * 3] = c[0];
shaftColors[i * 3 + 1] = c[1];
shaftColors[i * 3 + 2] = c[2];
shaftPhases[i] = i * 0.95;
}
shaftGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(shaftColors, 3));
shaftGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(shaftPhases, 1));
shaftInst.instanceMatrix.needsUpdate = true;
scene.add(shaftInst);
const MOTE_COUNT = 4500;
const moteGeo = track(new THREE.BufferGeometry());
const mPos = new Float32Array(MOTE_COUNT * 3);
const mSeed = new Float32Array(MOTE_COUNT * 3);
for (let i = 0; i < MOTE_COUNT; i++) {
mPos[i * 3] = (rand() - 0.5) * 16.0;
mPos[i * 3 + 1] = 0.4 + rand() * 9.5;
mPos[i * 3 + 2] = ROSE_Z + 0.8 + rand() * 11.5;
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
uFlux: { value: 0.2 },
uPixelRatio: { value: 1.0 },
},
vertexShader: `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vTint;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.25 * aSeed.y + aSeed.x) * 0.35;
        p.y = mod(p.y + uTime * 0.14 * aSeed.y, 9.6) + 0.35;
        p.z += cos(uTime * 0.22 * aSeed.y + aSeed.x) * 0.25;
        vTint = aSeed.z;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((1.3 + aSeed.y * 1.4) * uPixelRatio * (10.0 / max(3.0, -mv.z)), 1.0, 4.2);
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uFlux;
      varying float vTint;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float a = exp(-d * d * 4.5) * (0.28 + uFlux * 0.35);
        vec3 col = mix(vec3(1.55, 1.15, 0.55), vec3(0.55, 0.85, 1.55), vTint);
        gl_FragColor = vec4(col * a, a);
      }
    `,
}));
const motePoints = new THREE.Points(moteGeo, moteMat);
motePoints.layers.set(REFLECTION_EXCLUDE_LAYER);
scene.add(motePoints);
const lookTarget = new THREE.Vector3(0, 4.85, ROSE_Z);
const godRayOrigin = { x: 0.5, y: 0.62, visibility: 1.0 };
return {
id: 'cathedral-rose',
scaleTier: SCALE_TIERS.TIER_1_COSMIC,
exposure: 0.96,
cameraConfig: { fov: 46, near: 0.2, far: 300, minDist: 14.5, maxDist: 25.5, baseDist: 18.8 },
bloom: { strength: 0.30, radius: 0.28, threshold: 1.38 },
getSceneMetrics: () => ({
heroType: 'cathedral-rose-window',
rosettePetals: SPOKE_COUNT,
causticShafts: SHAFT_COUNT,
incenseMotes: MOTE_COUNT,
usesPlanarReflection: true,
usesAtmosphereSky: true,
usesVolumetricStrata: true,
usesDiegeticEq: true,
}),
preRender(renderer, cam, { qualityTier, isSoftwareGl }) {
planarRefl.render(renderer, scene, cam, floorMesh, { qualityTier, isSoftwareGl });
},
update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, audioTextures, stageRig = 0 }) {
const framing = computeBatch5CameraFraming(aspect, {
heroHalfWidth: 8.8,
heroHalfHeight: 6.8,
vFovDeg: 46,
minDist: 16.8,
maxDist: 24.8,
});
const sub = b.subEnergy ?? 0;
const flux = b.spectralFlux ?? 0;
const energy = b.energy ?? 0;
const centroid = b.spectralCentroid ?? 0.45;
const rigGain = stageRig === 1 ? 1.22 : stageRig === 2 ? 1.14 : stageRig === 3 ? 0.84 : 1.0;
if (audioTextures?.spectrumTex) {
stainedGlassMat.uniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
stainedGlassMat.uniforms.uSpectrumHead.value = audioTextures.spectrumHead ?? 0.0;
}
stainedGlassMat.uniforms.uTime.value = b.simTime;
stainedGlassMat.uniforms.uEnergy.value = energy;
stainedGlassMat.uniforms.uSub.value = sub;
stainedGlassMat.uniforms.uFlux.value = flux;
stainedGlassMat.uniforms.uCentroid.value = centroid;
stainedGlassMat.uniforms.uRigGain.value = rigGain;
shaftMat.uniforms.uTime.value = b.simTime;
shaftMat.uniforms.uEnergy.value = energy;
shaftMat.uniforms.uFlux.value = flux;
shaftMat.uniforms.uRigGain.value = rigGain;
moteMat.uniforms.uTime.value = b.simTime;
moteMat.uniforms.uFlux.value = flux;
moteMat.uniforms.uPixelRatio.value = pixelRatio || 1.0;
roseOculusPt.intensity = (32.0 + sub * 18.0 + energy * 14.0) * rigGain;
sapphireSideL.intensity = (16.0 + centroid * 12.0 + energy * 8.0) * rigGain;
rubySideR.intensity = (16.0 + sub * 12.0 + energy * 8.0) * rigGain;
for (let i = 0; i < flameMeshes.length; i++) {
const f = flameMeshes[i];
const flick = 0.85 + 0.22 * Math.sin(b.simTime * 8.5 + f.phase);
f.mesh.scale.set(0.92 + 0.1 * flick, flick, 0.92 + 0.1 * flick);
}
naveFloorPack.uniforms.uTime.value = b.simTime;
naveFloorPack.uniforms.uAudioEnergy.value = 0.36 + energy * 0.68;
incenseHaze.uniforms.uTime.value = b.simTime;
incenseHaze.uniforms.uAudioEnergy.value = 0.30 + energy * 0.65;
incenseHaze.uniforms.uHighShimmer.value = flux;
const camYaw = Math.sin(b.slowTime * 0.14) * 0.12 + yaw * 0.32;
const camPitch = Math.cos(b.slowTime * 0.12) * 0.03 + pitch * 0.16;
const dist = framing.distance;
camera.position.set(
Math.sin(camYaw) * dist * 0.28 + b.tremorX * 0.22,
3.20 + camPitch * 1.1 + Math.sin(b.slowTime * 0.22) * 0.08 + b.tremorY * 0.16,
ROSE_Z + dist
);
lookTarget.set(Math.sin(camYaw) * 0.3, 4.35, ROSE_Z);
camera.lookAt(lookTarget);
camera.updateMatrixWorld();
sky.projectGodRayOrigin(camera, godRayOrigin);
return {
godRayX: 0.50 + Math.sin(camYaw) * 0.03,
godRayY: 0.58,
godRayStrength: (0.06 + sub * 0.05 + flux * 0.04) * rigGain,
godRayColor: 0xffbc68,
godRayDecay: 0.935,
heatShimmer: 0.0,
};
},
dispose() {
disposables.forEach((d) => d.dispose?.());
},
};
}
function buildHolographicStageScene(scene, library, options = {}) {
const disposables = [];
const track = (obj) => {
if (obj) disposables.push(obj);
return obj;
};
const hdrFloatSupported = options.hdrFloatSupported !== false;
const rand = mulberry32(50202);
scene.background = new THREE.Color(0x04070e);
scene.fog = new THREE.FogExp2(0x050912, 0.017);
if (library.envRT?.texture) scene.environment = library.envRT.texture;
const hemiLight = new THREE.HemisphereLight(0x5ac8ff, 0x161210, 0.88);
scene.add(hemiLight);
const keyCyan = new THREE.PointLight(0x28d6ff, 40.0, 26.0, 1.45);
keyCyan.position.set(0, 4.6, 1.5);
scene.add(keyCyan);
const trussAmberL = new THREE.PointLight(0xff9638, 22.0, 22.0, 1.5);
trussAmberL.position.set(-6.8, 6.2, -1.0);
scene.add(trussAmberL);
const trussAmberR = new THREE.PointLight(0xff9638, 22.0, 22.0, 1.5);
trussAmberR.position.set(6.8, 6.2, -1.0);
scene.add(trussAmberR);
const planarRefl = track(createPlanarReflection({
yLevel: 0.0,
hdrFloatSupported,
clipBias: 0.01,
}));
const deckPack = createWetSurfaceMaterial({
reflectionTexture: planarRefl.texture,
textureMatrix: planarRefl.textureMatrix,
normalMap: library.basalt.normalMap,
roughnessMap: library.basalt.roughnessMap,
mode: 'wet-stone',
rippleIntensity: 0.04,
reflectStrength: 0.86,
roughnessScale: 0.14,
distortion: 0.003,
baseColor: new THREE.Color(0x070a12),
fogColor: new THREE.Color(0x050912),
fogDensity: 0.017,
accentLightPos: new THREE.Vector3(0.0, 4.4, 0.0),
accentLightColor: new THREE.Color(0x26d8ff),
secondLightColor: new THREE.Color(0xff9638),
});
track(deckPack.material);
const deckGeo = track(new THREE.PlaneGeometry(66, 66, 1, 1));
deckGeo.rotateX(-Math.PI * 0.5);
const deckMesh = new THREE.Mesh(deckGeo, deckPack.material);
scene.add(deckMesh);
const arenaHaze = track(createVolumetricStrataLayer({
type: 'street-fog',
noise3D: library.noise3D,
blueNoise: library.blueNoise,
center: [0, 4.6, -15.5],
size: [34, 14, 10],
density: 0.22,
steps: 18,
colorA: new THREE.Color(0x164a84),
colorB: new THREE.Color(0x30c8ff),
}));
scene.add(arenaHaze.mesh);
const carbonTrussMat = track(new THREE.MeshStandardMaterial({
color: 0x161a24,
roughness: 0.44,
metalness: 0.82,
}));
const brushedTiMat = track(new THREE.MeshStandardMaterial({
color: 0x3c485a,
roughness: 0.26,
metalness: 0.90,
}));
const warmBrassMat = track(new THREE.MeshStandardMaterial({
color: 0xd09a46,
roughness: 0.24,
metalness: 0.92,
}));
const emitterGlowMat = track(new THREE.ShaderMaterial({
uniforms: {
uTime: { value: 0 },
uEnergy: { value: 0.5 },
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
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float ang = atan(p.y, p.x);
        // Sculpted dark sapphire optical projector iris with precision Fresnel emitter rings (zero white blowout!)
        vec3 base = vec3(0.025, 0.055, 0.11);
        float ring1 = smoothstep(0.032, 0.008, abs(r - 0.88));
        float ring2 = smoothstep(0.026, 0.006, abs(r - 0.62));
        float ring3 = smoothstep(0.024, 0.006, abs(r - 0.34));
        float core = exp(-r * r * 14.0) * 0.65;
        float ticks = smoothstep(0.86, 0.96, abs(cos(ang * 12.0))) * smoothstep(0.68, 0.72, r) * smoothstep(0.86, 0.82, r);
        float sweep = 0.75 + 0.25 * sin(r * 16.0 - uTime * 3.2);
        vec3 cyanRing = vec3(0.18, 0.82, 1.28);
        vec3 goldTick = vec3(1.18, 0.76, 0.28);
        vec3 col = base
          + cyanRing * (ring1 * 0.82 + ring2 * 0.68 + ring3 * 0.78 + core) * sweep * (0.72 + uEnergy * 0.45)
          + goldTick * ticks * 0.85;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
}));
const tungstenLampMat = track(new THREE.MeshBasicMaterial({
color: new THREE.Color(1.65, 1.05, 0.42),
}));
const daisGroup = new THREE.Group();
scene.add(daisGroup);
const daisBase = new THREE.Mesh(track(new THREE.CylinderGeometry(3.85, 4.25, 0.36, 6)), carbonTrussMat);
daisBase.position.y = 0.18;
const daisMid = new THREE.Mesh(track(new THREE.CylinderGeometry(3.10, 3.40, 0.34, 6)), brushedTiMat);
daisMid.position.y = 0.52;
const daisRing = new THREE.Mesh(track(new THREE.TorusGeometry(2.65, 0.08, 12, 36)), warmBrassMat);
daisRing.rotation.x = Math.PI * 0.5;
daisRing.position.y = 0.72;
const daisLensGeo = track(new THREE.CircleGeometry(2.25, 48));
daisLensGeo.rotateX(-Math.PI * 0.5);
const daisLens = new THREE.Mesh(daisLensGeo, emitterGlowMat);
daisLens.position.y = 0.715;
daisGroup.add(daisBase, daisMid, daisRing, daisLens);
const POD_COUNT = 12;
const podGeo = track(new THREE.CylinderGeometry(0.16, 0.22, 0.26, 12));
const podMesh = new THREE.InstancedMesh(podGeo, brushedTiMat, POD_COUNT);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _e = new THREE.Euler();
for (let i = 0; i < POD_COUNT; i++) {
const a = (i / POD_COUNT) * Math.PI * 2;
_q.identity();
_v.set(Math.cos(a) * 3.05, 0.76, Math.sin(a) * 3.05);
_m.compose(_v, _q, _s);
podMesh.setMatrixAt(i, _m);
}
podMesh.instanceMatrix.needsUpdate = true;
daisGroup.add(podMesh);
const trussGroup = new THREE.Group();
scene.add(trussGroup);
const topChord = new THREE.Mesh(track(new THREE.BoxGeometry(16.6, 0.24, 0.52)), carbonTrussMat);
topChord.position.set(0, 7.65, -2.2);
const botChord = new THREE.Mesh(track(new THREE.BoxGeometry(16.6, 0.20, 0.52)), carbonTrussMat);
botChord.position.set(0, 7.05, -2.2);
trussGroup.add(topChord, botChord);
for (const tx of [-7.8, 7.8, -11.8, 11.8]) {
const tower = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 7.9, 0.42)), carbonTrussMat);
tower.position.set(tx, 3.95, tx === -11.8 || tx === 11.8 ? -0.8 : -2.2);
const foot = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 0.24, 1.1)), brushedTiMat);
foot.position.set(tx, 0.12, tower.position.z);
trussGroup.add(tower, foot);
}
const HEAD_COUNT = 10;
const headGeo = track(new THREE.CylinderGeometry(0.20, 0.26, 0.42, 12));
const headMesh = new THREE.InstancedMesh(headGeo, brushedTiMat, HEAD_COUNT);
const lampLensGeo = track(new THREE.CircleGeometry(0.19, 12));
const lampLensMesh = new THREE.InstancedMesh(lampLensGeo, tungstenLampMat, HEAD_COUNT);
const beamConeGeo = track(new THREE.CylinderGeometry(0.14, 1.25, 9.2, 16, 1, true));
beamConeGeo.translate(0, -4.6, 0);
const beamConeMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
side: THREE.DoubleSide,
uniforms: {
uEnergy: { value: 0.5 },
uCentroid: { value: 0.45 },
uRigGain: { value: 1.0 },
},
vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormV;
      varying vec3 vViewP;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vViewP = -mv.xyz;
        vNormV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uEnergy;
      uniform float uCentroid;
      uniform float uRigGain;
      varying vec2 vUv;
      varying vec3 vNormV;
      varying vec3 vViewP;
      void main() {
        float edge = pow(abs(dot(normalize(vNormV), normalize(vViewP))), 1.75);
        float lenFade = smoothstep(0.0, 0.48, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        vec3 col = mix(vec3(0.24, 0.82, 1.55), vec3(1.45, 0.82, 0.35), smoothstep(0.55, 0.95, vUv.y) * 0.45);
        float a = edge * lenFade * (0.045 + uEnergy * 0.045) * uRigGain;
        gl_FragColor = vec4(col * a * 1.4, a);
      }
    `,
}));
const beamConeInst = new THREE.InstancedMesh(beamConeGeo, beamConeMat, HEAD_COUNT);
beamConeInst.layers.set(REFLECTION_EXCLUDE_LAYER);
const headPositions = [];
for (let i = 0; i < HEAD_COUNT; i++) {
const x = -6.8 + (i / (HEAD_COUNT - 1)) * 13.6;
headPositions.push(x);
_q.identity();
_v.set(x, 6.82, -2.2);
_m.compose(_v, _q, _s);
headMesh.setMatrixAt(i, _m);
_e.set(Math.PI * 0.5, 0, 0);
_q.setFromEuler(_e);
_v.set(x, 6.60, -2.2);
_m.compose(_v, _q, _s);
lampLensMesh.setMatrixAt(i, _m);
}
headMesh.instanceMatrix.needsUpdate = true;
lampLensMesh.instanceMatrix.needsUpdate = true;
trussGroup.add(headMesh, lampLensMesh, beamConeInst);
const wallMat = track(new THREE.ShaderMaterial({
uniforms: {
uAudioSpectrumTex: { value: library.noiseLut },
uSpectrumHead: { value: 0.0 },
uEnergy: { value: 0.5 },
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
        float cols = 32.0;
        float rows = 14.0;
        float colIdx = floor(vUv.x * cols);
        vec2 cellUv = fract(vec2(vUv.x * cols, vUv.y * rows));
        float symX = abs((colIdx + 0.5) / cols - 0.5) * 2.0;
        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(symX * 0.82 + 0.04, 0.02, 0.96), fract(uSpectrumHead))).r;
        float barH = clamp(0.14 + spec * 0.82 + uEnergy * 0.14, 0.08, 0.96);

        float lit = step(vUv.y, barH);
        float border = smoothstep(0.08, 0.18, cellUv.x) * smoothstep(0.08, 0.18, 1.0 - cellUv.x)
                     * smoothstep(0.10, 0.22, cellUv.y) * smoothstep(0.10, 0.22, 1.0 - cellUv.y);
        // Deep architectural midnight-indigo EQ backdrop with crisp warm-amber peak cells so foreground hologram pops cleanly
        float centerDim = mix(0.42, 1.0, smoothstep(0.18, 0.65, symX));
        vec3 baseCol = mix(vec3(0.06, 0.28, 0.76), vec3(0.95, 0.52, 0.18), smoothstep(0.58, 0.94, vUv.y));
        baseCol = mix(baseCol, vec3(0.18, 0.58, 0.88), clamp((uCentroid - 0.45) * 0.5, 0.0, 0.35));
        vec3 dimBack = vec3(0.012, 0.020, 0.036);
        vec3 col = mix(dimBack, baseCol * (0.44 + uEnergy * 0.30) * centerDim * uRigGain, lit) * border;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
}));
const wallGeo = track(new THREE.CylinderGeometry(11.8, 11.8, 5.4, 48, 1, true, Math.PI * 0.74, Math.PI * 0.52));
wallGeo.scale(-1, 1, 1);
const wallMesh = new THREE.Mesh(wallGeo, wallMat);
wallMesh.position.set(0, 3.1, 3.6);
scene.add(wallMesh);
const HOLO_Y = 3.65;
const holoGroup = new THREE.Group();
holoGroup.position.set(0, HOLO_Y, 0);
scene.add(holoGroup);
const holoMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
side: THREE.FrontSide,
uniforms: {
uTime: { value: 0 },
uSub: { value: 0.35 },
uFlux: { value: 0.2 },
uEnergy: { value: 0.5 },
uCentroid: { value: 0.45 },
uRigGain: { value: 1.0 },
},
vertexShader: `
      uniform float uTime;
      uniform float uSub;
      uniform float uFlux;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying float vDisp;
      varying vec3 vLocal;
      void main() {
        vec3 n = normalize(position);
        float th = atan(n.z, n.x);
        float ph = acos(clamp(n.y, -1.0, 1.0));
        float y32 = sin(ph) * sin(ph) * cos(ph) * cos(3.0 * th - uTime * 1.15);
        float stand = cos(ph * 6.0 - uTime * 1.8) * sin(th * 4.0 + uTime * 0.65) * 0.28;
        float disp = (0.18 + uSub * 0.34 + uFlux * 0.14) * (y32 * 0.85 + stand);
        vec3 pos = position + n * disp;
        vDisp = disp;
        vLocal = pos;
        vec4 wp = modelMatrix * vec4(pos, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * n);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uCentroid;
      uniform float uRigGain;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying float vDisp;
      varying vec3 vLocal;
      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = abs(dot(normalize(vNormalW), V));
        float fresnel = 0.10 + 0.90 * pow(1.0 - ndv, 2.75);
        // Coherent holographic horizontal scanlines
        float scan = 0.65 + 0.35 * sin(vLocal.y * 36.0 - uTime * 4.2);
        float latLine = smoothstep(0.92, 0.99, abs(sin(vLocal.y * 12.0)));
        vec3 colCyan = vec3(0.18, 0.96, 1.65);
        vec3 colGold = vec3(1.55, 0.96, 0.38);
        vec3 col = mix(colCyan, colGold, clamp(vDisp * 1.6 + 0.22, 0.0, 0.55));
        col = mix(col, vec3(0.65, 1.45, 1.85), clamp((uCentroid - 0.45) * 0.7, 0.0, 0.45));
        float a = clamp((fresnel * 0.76 + latLine * 0.32) * scan * (0.68 + uEnergy * 0.48), 0.0, 0.95);
        gl_FragColor = vec4(col * a * 1.35 * uRigGain, a);
      }
    `,
}));
const holoCoreMesh = new THREE.Mesh(track(new THREE.SphereGeometry(1.72, 64, 42)), holoMat);
holoGroup.add(holoCoreMesh);
const icoWireGeo = track(new THREE.EdgesGeometry(track(new THREE.IcosahedronGeometry(2.12, 1))));
const icoWireMat = track(new THREE.LineBasicMaterial({
color: new THREE.Color(0.55, 1.55, 1.95),
transparent: true,
opacity: 0.68,
}));
const icoWire = new THREE.LineSegments(icoWireGeo, icoWireMat);
const gimbalA = new THREE.Mesh(track(new THREE.TorusGeometry(2.42, 0.035, 10, 64)), warmBrassMat);
const gimbalB = new THREE.Mesh(track(new THREE.TorusGeometry(2.64, 0.028, 10, 64)), brushedTiMat);
gimbalB.rotation.x = Math.PI * 0.35;
holoGroup.add(icoWire, gimbalA, gimbalB);
const VOXEL_COUNT = 16000;
const voxGeo = track(new THREE.BufferGeometry());
const vPos = new Float32Array(VOXEL_COUNT * 3);
const vSeed = new Float32Array(VOXEL_COUNT * 3);
for (let i = 0; i < VOXEL_COUNT; i++) {
const u = rand() * 2 - 1;
const th = rand() * Math.PI * 2;
const r = 1.45 + Math.pow(rand(), 0.7) * 2.45;
const sq = Math.sqrt(Math.max(0, 1 - u * u));
vPos[i * 3] = sq * Math.cos(th) * r;
vPos[i * 3 + 1] = u * r * 0.85;
vPos[i * 3 + 2] = sq * Math.sin(th) * r;
vSeed[i * 3] = rand() * Math.PI * 2;
vSeed[i * 3 + 1] = 0.4 + rand() * 0.9;
vSeed[i * 3 + 2] = rand();
}
voxGeo.setAttribute('position', new THREE.BufferAttribute(vPos, 3));
voxGeo.setAttribute('aSeed', new THREE.BufferAttribute(vSeed, 3));
const voxMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
uniforms: {
uTime: { value: 0 },
uFlux: { value: 0.2 },
uPixelRatio: { value: 1.0 },
},
vertexShader: `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vMix;
      void main() {
        float ang = uTime * 0.18 * aSeed.y;
        float ca = cos(ang), sa = sin(ang);
        vec3 p = position;
        p.xz = mat2(ca, -sa, sa, ca) * p.xz;
        p.y += sin(uTime * 0.8 + aSeed.x) * 0.12;
        vMix = aSeed.z;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((1.1 + aSeed.y * 1.1) * uPixelRatio * (10.0 / max(3.0, -mv.z)), 1.0, 3.6);
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uFlux;
      varying float vMix;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float a = exp(-d * d * 4.2) * (0.24 + uFlux * 0.34);
        vec3 col = mix(vec3(0.28, 1.18, 1.75), vec3(1.65, 1.05, 0.42), smoothstep(0.76, 0.98, vMix));
        gl_FragColor = vec4(col * a, a);
      }
    `,
}));
const voxPoints = new THREE.Points(voxGeo, voxMat);
voxPoints.layers.set(REFLECTION_EXCLUDE_LAYER);
holoGroup.add(voxPoints);
const crtBeam = options.renderer
? track(new CrtBeamEngine(options.renderer, {
phosphor: 'P31',
traceMode: TRACE_MODES.DUAL_TRACE,
fboSize: 512,
segments: 256,
gain: 1.15,
}))
: null;
const crtHousingMat = track(new THREE.MeshStandardMaterial({
color: 0x151922,
roughness: 0.64,
metalness: 0.24,
}));
const consoleGroup = new THREE.Group();
consoleGroup.position.set(3.85, 1.42, 1.65);
consoleGroup.rotation.y = -0.36;
consoleGroup.scale.setScalar(0.84);
scene.add(consoleGroup);
const standPedestal = new THREE.Mesh(track(new THREE.BoxGeometry(1.75, 1.05, 0.82)), carbonTrussMat);
standPedestal.position.set(0, -1.24, -0.04);
const chassis = new THREE.Mesh(track(new THREE.BoxGeometry(2.35, 1.52, 1.12)), crtHousingMat);
const bezel = new THREE.Mesh(track(new THREE.BoxGeometry(2.10, 1.24, 0.12)), warmBrassMat);
bezel.position.set(0, 0.04, 0.54);
const crtScreenMat = track(new THREE.MeshBasicMaterial({
map: crtBeam ? crtBeam.texture : library.cloudSpriteA,
color: new THREE.Color(1.18, 1.32, 1.24),
}));
const crtScreen = new THREE.Mesh(track(new THREE.PlaneGeometry(1.92, 1.06)), crtScreenMat);
crtScreen.position.set(0, 0.04, 0.61);
consoleGroup.add(standPedestal, chassis, bezel, crtScreen);
const lookTarget = new THREE.Vector3(0.22, 3.45, -0.8);
return {
id: 'holographic-stage',
scaleTier: SCALE_TIERS.TIER_1_COSMIC,
exposure: 0.96,
cameraConfig: { fov: 45, near: 0.2, far: 280, minDist: 11.2, maxDist: 19.8, baseDist: 13.8 },
bloom: { strength: 0.32, radius: 0.28, threshold: 1.44 },
getBeamTexture: () => (crtBeam ? crtBeam.texture : null),
getSceneMetrics: () => ({
heroType: 'holographic-concert-stage',
trussBeamHeads: HEAD_COUNT,
lightFieldVoxels: VOXEL_COUNT,
usesPlanarReflection: true,
usesCrtBeamEngine: Boolean(crtBeam),
usesVolumetricStrata: true,
usesDiegeticEq: true,
beamTelemetry: crtBeam ? crtBeam.getTelemetry() : null,
}),
warmup(renderer, steps = 40, audioData, opts = {}) {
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
planarRefl.render(renderer, scene, cam, deckMesh, { qualityTier, isSoftwareGl });
},
update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, audioTextures, stageRig = 0 }) {
const framing = computeBatch5CameraFraming(aspect, {
heroHalfWidth: 8.2,
heroHalfHeight: 4.9,
vFovDeg: 45,
minDist: 12.2,
maxDist: 20.2,
});
const sub = b.subEnergy ?? 0;
const flux = b.spectralFlux ?? 0;
const energy = b.energy ?? 0;
const centroid = b.spectralCentroid ?? 0.45;
const rigGain = stageRig === 1 ? 1.24 : stageRig === 2 ? 1.14 : stageRig === 3 ? 0.84 : 1.0;
if (audioTextures?.spectrumTex) {
wallMat.uniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
wallMat.uniforms.uSpectrumHead.value = audioTextures.spectrumHead ?? 0.0;
}
wallMat.uniforms.uEnergy.value = energy;
wallMat.uniforms.uCentroid.value = centroid;
wallMat.uniforms.uRigGain.value = rigGain;
emitterGlowMat.uniforms.uTime.value = b.simTime;
emitterGlowMat.uniforms.uEnergy.value = energy;
holoMat.uniforms.uTime.value = b.simTime;
holoMat.uniforms.uSub.value = sub;
holoMat.uniforms.uFlux.value = flux;
holoMat.uniforms.uEnergy.value = energy;
holoMat.uniforms.uCentroid.value = centroid;
holoMat.uniforms.uRigGain.value = rigGain;
beamConeMat.uniforms.uEnergy.value = energy;
beamConeMat.uniforms.uCentroid.value = centroid;
beamConeMat.uniforms.uRigGain.value = rigGain;
voxMat.uniforms.uTime.value = b.simTime;
voxMat.uniforms.uFlux.value = flux;
voxMat.uniforms.uPixelRatio.value = pixelRatio || 1.0;
for (let i = 0; i < HEAD_COUNT; i++) {
const hx = headPositions[i];
const aimAngle = -hx * 0.06 + Math.sin(b.slowTime * 0.55 + i * 0.72) * 0.22;
const tiltZ = Math.cos(b.slowTime * 0.42 + i * 0.65) * 0.14;
_e.set(tiltZ, 0, aimAngle);
_q.setFromEuler(_e);
_v.set(hx, 6.62, -2.2);
_m.compose(_v, _q, _s);
beamConeInst.setMatrixAt(i, _m);
}
beamConeInst.instanceMatrix.needsUpdate = true;
holoGroup.position.y = HOLO_Y + Math.sin(b.slowTime * 0.9) * 0.16 + sub * 0.18;
icoWire.rotation.y = b.slowTime * 0.32;
icoWire.rotation.x = Math.sin(b.slowTime * 0.24) * 0.28;
gimbalA.rotation.x = b.slowTime * 0.28;
gimbalA.rotation.y = b.slowTime * 0.18;
gimbalB.rotation.z = -b.slowTime * 0.24;
keyCyan.intensity = (36.0 + sub * 20.0 + flux * 14.0) * rigGain;
trussAmberL.intensity = (18.0 + energy * 12.0) * rigGain;
trussAmberR.intensity = (18.0 + energy * 12.0) * rigGain;
deckPack.uniforms.uTime.value = b.simTime;
deckPack.uniforms.uAudioEnergy.value = 0.40 + energy * 0.70;
arenaHaze.uniforms.uTime.value = b.simTime;
arenaHaze.uniforms.uAudioEnergy.value = 0.32 + energy * 0.65;
arenaHaze.uniforms.uHighShimmer.value = flux;
const camYaw = Math.sin(b.slowTime * 0.15) * 0.18 + yaw * 0.34;
const camPitch = Math.cos(b.slowTime * 0.12) * 0.03 + pitch * 0.16;
const dist = framing.distance;
camera.position.set(
Math.sin(camYaw) * dist * 0.56 + b.tremorX * 0.25,
3.55 + camPitch * 1.3 + Math.sin(b.slowTime * 0.26) * 0.10 + b.tremorY * 0.20,
dist - 1.2
);
lookTarget.set(Math.sin(camYaw) * 0.4 + 0.18, 3.45, -1.0);
camera.lookAt(lookTarget);
camera.updateMatrixWorld();
return {
godRayX: 0.50,
godRayY: 0.56,
godRayStrength: (0.06 + flux * 0.08 + sub * 0.05) * rigGain,
godRayColor: 0x5ad8ff,
godRayDecay: 0.93,
heatShimmer: 0.0,
};
},
dispose() {
disposables.forEach((d) => d.dispose?.());
},
};
}
function buildNeonGalleryScene(scene, library, options = {}) {
const disposables = [];
const track = (obj) => {
if (obj) disposables.push(obj);
return obj;
};
const hdrFloatSupported = options.hdrFloatSupported !== false;
scene.background = new THREE.Color(0x06080d);
scene.fog = new THREE.FogExp2(0x07090f, 0.019);
if (library.envRT?.texture) scene.environment = library.envRT.texture;
const hemiLight = new THREE.HemisphereLight(0x5288d0, 0x1e1410, 0.78);
scene.add(hemiLight);
const coralBayL = new THREE.PointLight(0xff3848, 18.0, 22.0, 1.5);
coralBayL.position.set(-4.2, 3.6, -2.5);
scene.add(coralBayL);
const argonBayR = new THREE.PointLight(0x2088ff, 18.0, 22.0, 1.5);
argonBayR.position.set(4.2, 3.6, -5.5);
scene.add(argonBayR);
const turrellEndPt = new THREE.PointLight(0x6448ff, 14.0, 22.0, 1.45);
turrellEndPt.position.set(0, 3.8, -16.8);
scene.add(turrellEndPt);
const planarRefl = track(createPlanarReflection({
yLevel: 0.0,
hdrFloatSupported,
clipBias: 0.01,
}));
const concreteFloorPack = createWetSurfaceMaterial({
reflectionTexture: planarRefl.texture,
textureMatrix: planarRefl.textureMatrix,
normalMap: library.basalt.normalMap,
roughnessMap: library.basalt.roughnessMap,
mode: 'wet-stone',
rippleIntensity: 0.06,
reflectStrength: 0.58,
roughnessScale: 0.28,
distortion: 0.009,
baseColor: new THREE.Color(0x0b0d14),
fogColor: new THREE.Color(0x06080e),
fogDensity: 0.020,
accentLightPos: new THREE.Vector3(-4.2, 3.6, -3.0),
accentLightColor: new THREE.Color(0xff3848),
secondLightColor: new THREE.Color(0x2088ff),
});
track(concreteFloorPack.material);
const floorGeo = track(new THREE.PlaneGeometry(66, 76, 1, 1));
floorGeo.rotateX(-Math.PI * 0.5);
const floorMesh = new THREE.Mesh(floorGeo, concreteFloorPack.material);
floorMesh.position.z = -12;
scene.add(floorMesh);
const galleryMist = track(createVolumetricStrataLayer({
type: 'street-fog',
noise3D: library.noise3D,
blueNoise: library.blueNoise,
center: [0, 3.8, -21.5],
size: [26, 11, 8],
density: 0.18,
steps: 16,
colorA: new THREE.Color(0x204894),
colorB: new THREE.Color(0xd85832),
}));
scene.add(galleryMist.mesh);
const concreteMat = track(new THREE.MeshStandardMaterial({
color: 0x262a34,
roughness: 0.80,
metalness: 0.05,
normalMap: library.basalt.normalMap,
normalScale: new THREE.Vector2(0.42, 0.42),
roughnessMap: library.basalt.roughnessMap,
}));
const brushedAluMat = track(new THREE.MeshStandardMaterial({
color: 0x8a94a4,
roughness: 0.24,
metalness: 0.92,
}));
const benchSlateMat = track(new THREE.MeshStandardMaterial({
color: 0x151820,
roughness: 0.42,
metalness: 0.18,
}));
const BAY_COUNT = 6;
const BAY_W = 10.6;
const BAY_H = 6.8;
const pierGeo = track(new THREE.BoxGeometry(0.92, BAY_H, 1.35));
const lintelGeo = track(new THREE.BoxGeometry(BAY_W + 1.84, 0.95, 1.35));
const leftPiers = new THREE.InstancedMesh(pierGeo, concreteMat, BAY_COUNT);
const rightPiers = new THREE.InstancedMesh(pierGeo, concreteMat, BAY_COUNT);
const lintels = new THREE.InstancedMesh(lintelGeo, concreteMat, BAY_COUNT);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _e = new THREE.Euler();
for (let i = 0; i < BAY_COUNT; i++) {
const bz = 1.8 - i * 3.55;
_q.identity();
_s.set(1, 1, 1);
_v.set(-BAY_W * 0.5 - 0.46, BAY_H * 0.5, bz);
_m.compose(_v, _q, _s);
leftPiers.setMatrixAt(i, _m);
_v.set(BAY_W * 0.5 + 0.46, BAY_H * 0.5, bz);
_m.compose(_v, _q, _s);
rightPiers.setMatrixAt(i, _m);
_v.set(0, BAY_H + 0.47, bz);
_m.compose(_v, _q, _s);
lintels.setMatrixAt(i, _m);
}
leftPiers.instanceMatrix.needsUpdate = true;
rightPiers.instanceMatrix.needsUpdate = true;
lintels.instanceMatrix.needsUpdate = true;
scene.add(leftPiers, rightPiers, lintels);
for (const bx of [-7.8, 7.8]) {
const bTop = new THREE.Mesh(track(new THREE.BoxGeometry(2.6, 0.14, 0.85)), benchSlateMat);
bTop.position.set(bx, 0.54, 1.2);
const bLegA = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.48, 0.72)), brushedAluMat);
bLegA.position.set(bx - 1.0, 0.24, 1.2);
const bLegB = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.48, 0.72)), brushedAluMat);
bLegB.position.set(bx + 1.0, 0.24, 1.2);
scene.add(bTop, bLegA, bLegB);
}
const endWallShape = new THREE.Shape();
endWallShape.moveTo(-12, 0);
endWallShape.lineTo(12, 0);
endWallShape.lineTo(12, 8.5);
endWallShape.lineTo(-12, 8.5);
endWallShape.closePath();
const apertureHole = new THREE.Path();
apertureHole.moveTo(-3.4, 1.65);
apertureHole.lineTo(3.4, 1.65);
apertureHole.lineTo(3.4, 5.45);
apertureHole.lineTo(-3.4, 5.45);
apertureHole.closePath();
endWallShape.holes.push(apertureHole);
const endWallGeo = track(new THREE.ExtrudeGeometry(endWallShape, { depth: 0.75, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 2 }));
const endWall = new THREE.Mesh(endWallGeo, concreteMat);
endWall.position.set(0, 0, -18.8);
scene.add(endWall);
const turrellMat = track(new THREE.ShaderMaterial({
uniforms: {
uTime: { value: 0 },
uEnergy: { value: 0.5 },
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
      uniform float uCentroid;
      uniform float uRigGain;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float rim = smoothstep(1.05, 0.20, max(abs(p.x), abs(p.y)));
        vec3 colA = vec3(0.08, 0.24, 0.78);
        vec3 colB = vec3(0.76, 0.12, 0.26);
        float blend = clamp(vUv.y * 0.85 + sin(uTime * 0.35) * 0.12 + (uCentroid - 0.45) * 0.4, 0.0, 1.0);
        vec3 col = mix(colB, colA, blend) * (0.28 + rim * 0.44 + uEnergy * 0.22) * uRigGain;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
}));
const turrellPlane = new THREE.Mesh(track(new THREE.PlaneGeometry(7.2, 4.1)), turrellMat);
turrellPlane.position.set(0, 3.55, -19.25);
scene.add(turrellPlane);
const tubeMat = track(new THREE.ShaderMaterial({
uniforms: {
uTime: { value: 0 },
uEnergy: { value: 0.5 },
uFlux: { value: 0.2 },
uRigGain: { value: 1.0 },
uAudioSpectrumTex: { value: library.noiseLut },
uSpectrumHead: { value: 0.0 },
},
vertexShader: `
      attribute vec3 aGasColor;
      attribute vec3 aTubeInfo; // x: bandNorm, y: tubeIdx, z: unused
      varying vec2 vUv;
      varying vec3 vNormV;
      varying vec3 vViewP;
      varying vec3 vGasCol;
      varying vec3 vInfo;
      void main() {
        vUv = uv;
        vGasCol = aGasColor;
        vInfo = aTubeInfo;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vViewP = -mv.xyz;
        vNormV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uFlux;
      uniform float uRigGain;
      uniform sampler2D uAudioSpectrumTex;
      uniform float uSpectrumHead;
      varying vec2 vUv;
      varying vec3 vNormV;
      varying vec3 vViewP;
      varying vec3 vGasCol;
      varying vec3 vInfo;
      void main() {
        vec3 N = normalize(vNormV);
        vec3 V = normalize(vViewP);
        float ndv = abs(dot(N, V));

        // Authentic cathode dark-space falloff at both glass ends (vUv.y near 0 and 1)
        float cathode = smoothstep(0.0, 0.08, vUv.y) * smoothstep(0.0, 0.08, 1.0 - vUv.y);
        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(vInfo.x, 0.02, 0.96), fract(uSpectrumHead))).r;
        float ionWave = 1.0 + (0.04 + spec * 0.10) * sin(vUv.y * 14.0 - uTime * 5.0 + vInfo.y * 1.7);

        // Authentic noble-gas glass tube chroma: deeply saturated outer plasma sheath + narrow warm-tinted discharge core (zero whiteout!)
        float core = pow(ndv, 3.6);
        vec3 gasCore = vGasCol * (0.85 + 0.55 * core) + vec3(0.32, 0.30, 0.36) * core * 0.55;
        float lum = cathode * clamp(0.58 + spec * 0.52 + uEnergy * 0.18 + uFlux * 0.12, 0.0, 1.38) * ionWave * uRigGain;
        gl_FragColor = vec4(gasCore * lum, 1.0);
      }
    `,
}));
const LINEAR_TUBE_COUNT = 24;
const tubeGeo = track(new THREE.CylinderGeometry(0.068, 0.068, 1.0, 14, 1, false));
const capEndGeo = track(new THREE.CylinderGeometry(0.092, 0.092, 0.14, 12));
const aGasColor = new Float32Array(LINEAR_TUBE_COUNT * 3);
const aTubeInfo = new Float32Array(LINEAR_TUBE_COUNT * 3);
const tubeInst = new THREE.InstancedMesh(tubeGeo, tubeMat, LINEAR_TUBE_COUNT);
const capInst = new THREE.InstancedMesh(capEndGeo, brushedAluMat, LINEAR_TUBE_COUNT * 2);
const GAS_NEON = [1.58, 0.16, 0.22];
const GAS_ARGON = [0.12, 0.56, 1.65];
const GAS_KRYPTON = [1.48, 0.78, 0.16];
const GAS_XENON = [0.96, 0.22, 1.58];
let tIdx = 0;
const placeLinearTube = (pA, pB, gasRgb, bandNorm) => {
const mid = pA.clone().add(pB).multiplyScalar(0.5);
const diff = pB.clone().sub(pA);
const len = diff.length();
const dir = diff.clone().normalize();
_q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
_s.set(1, len, 1);
_m.compose(mid, _q, _s);
tubeInst.setMatrixAt(tIdx, _m);
_s.set(1, 1, 1);
_m.compose(pA, _q, _s);
capInst.setMatrixAt(tIdx * 2, _m);
_m.compose(pB, _q, _s);
capInst.setMatrixAt(tIdx * 2 + 1, _m);
aGasColor.set(gasRgb, tIdx * 3);
aTubeInfo.set([bandNorm, tIdx, 0], tIdx * 3);
tIdx++;
};
for (let i = 0; i < BAY_COUNT; i++) {
const bz = 1.8 - i * 3.55 + 0.74;
const bn = i / (BAY_COUNT - 1);
placeLinearTube(
new THREE.Vector3(-BAY_W * 0.5 + 0.12, 0.65, bz),
new THREE.Vector3(-BAY_W * 0.5 + 0.12, BAY_H - 0.55, bz),
i % 2 === 0 ? GAS_NEON : GAS_KRYPTON,
0.06 + bn * 0.38
);
placeLinearTube(
new THREE.Vector3(BAY_W * 0.5 - 0.12, 0.65, bz),
new THREE.Vector3(BAY_W * 0.5 - 0.12, BAY_H - 0.55, bz),
i % 2 === 0 ? GAS_ARGON : GAS_XENON,
0.52 + bn * 0.40
);
placeLinearTube(
new THREE.Vector3(-BAY_W * 0.44, BAY_H - 0.12, bz),
new THREE.Vector3(BAY_W * 0.44, BAY_H - 0.12, bz),
i % 3 === 0 ? GAS_KRYPTON : i % 3 === 1 ? GAS_ARGON : GAS_NEON,
0.24 + bn * 0.52
);
const side = i % 2 === 0 ? -1 : 1;
placeLinearTube(
new THREE.Vector3(side * (BAY_W * 0.5 - 0.15), 1.2, bz - 0.95),
new THREE.Vector3(side * (BAY_W * 0.34), 4.6, bz - 0.95),
side < 0 ? GAS_NEON : GAS_ARGON,
0.14 + bn * 0.72
);
}
tubeGeo.setAttribute('aGasColor', new THREE.InstancedBufferAttribute(aGasColor, 3));
tubeGeo.setAttribute('aTubeInfo', new THREE.InstancedBufferAttribute(aTubeInfo, 3));
tubeInst.instanceMatrix.needsUpdate = true;
capInst.instanceMatrix.needsUpdate = true;
scene.add(tubeInst, capInst);
const archTubeMat = track(new THREE.ShaderMaterial({
uniforms: {
uTime: { value: 0 },
uEnergy: { value: 0.5 },
uSub: { value: 0.35 },
uCentroid: { value: 0.45 },
uRigGain: { value: 1.0 },
},
vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormV;
      varying vec3 vViewP;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewP = -mv.xyz;
        vNormV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uSub;
      uniform float uCentroid;
      uniform float uRigGain;
      varying vec2 vUv;
      varying vec3 vNormV;
      varying vec3 vViewP;
      void main() {
        float ndv = abs(dot(normalize(vNormV), normalize(vViewP)));
        float cathode = smoothstep(0.0, 0.06, vUv.x) * smoothstep(0.0, 0.06, 1.0 - vUv.x);
        vec3 colWarm = vec3(1.58, 0.18, 0.24);
        vec3 colCool = vec3(0.14, 0.58, 1.66);
        vec3 gas = mix(colWarm, colCool, clamp(vUv.x + (uCentroid - 0.45) * 0.35, 0.0, 1.0));
        float core = pow(ndv, 3.6);
        vec3 col = gas * (0.85 + 0.52 * core) + vec3(0.30, 0.28, 0.34) * core * 0.50;
        float lum = cathode * clamp(0.68 + uEnergy * 0.40 + uSub * 0.24, 0.0, 1.35) * uRigGain;
        gl_FragColor = vec4(col * lum, 1.0);
      }
    `,
}));
const archZs = [-1.6, -5.2, -8.8, -12.4];
for (let i = 0; i < archZs.length; i++) {
const r = 2.65 - i * 0.14;
const archGeo = track(new THREE.TorusGeometry(r, 0.068, 12, 48, Math.PI));
const archM = new THREE.Mesh(archGeo, archTubeMat);
archM.position.set(0, 2.35, archZs[i]);
scene.add(archM);
}
const crtBeam = options.renderer
? track(new CrtBeamEngine(options.renderer, {
phosphor: 'P7',
traceMode: TRACE_MODES.DUAL_TRACE,
fboSize: 512,
segments: 256,
gain: 1.15,
}))
: null;
const crtCabinetMat = track(new THREE.MeshStandardMaterial({
color: 0x161922,
roughness: 0.64,
metalness: 0.26,
}));
const consoleGroup = new THREE.Group();
consoleGroup.position.set(3.25, 1.56, 2.15);
consoleGroup.rotation.y = -0.34;
consoleGroup.scale.setScalar(0.80);
scene.add(consoleGroup);
const crtPlinth = new THREE.Mesh(track(new THREE.BoxGeometry(1.65, 1.24, 0.78)), concreteMat);
crtPlinth.position.set(0, -1.34, -0.04);
const chassis = new THREE.Mesh(track(new THREE.BoxGeometry(2.25, 1.46, 1.08)), crtCabinetMat);
const bezel = new THREE.Mesh(track(new THREE.BoxGeometry(2.02, 1.20, 0.12)), brushedAluMat);
bezel.position.set(0, 0.04, 0.52);
const crtScreenMat = track(new THREE.MeshBasicMaterial({
map: crtBeam ? crtBeam.texture : library.cloudSpriteA,
color: new THREE.Color(1.24, 1.22, 1.28),
}));
const crtScreen = new THREE.Mesh(track(new THREE.PlaneGeometry(1.86, 1.02)), crtScreenMat);
crtScreen.position.set(0, 0.04, 0.59);
consoleGroup.add(crtPlinth, chassis, bezel, crtScreen);
const lookTarget = new THREE.Vector3(0.18, 3.35, -15.5);
return {
id: 'neon-gallery',
scaleTier: SCALE_TIERS.TIER_2_FLUID,
exposure: 0.96,
cameraConfig: { fov: 46, near: 0.2, far: 260, minDist: 8.6, maxDist: 16.2, baseDist: 10.6 },
bloom: { strength: 0.26, radius: 0.30, threshold: 1.32 },
getBeamTexture: () => (crtBeam ? crtBeam.texture : null),
getSceneMetrics: () => ({
heroType: 'neon-tubing-gallery',
concreteBays: BAY_COUNT,
gasDischargeTubes: LINEAR_TUBE_COUNT + archZs.length,
usesPlanarReflection: true,
usesCrtBeamEngine: Boolean(crtBeam),
usesVolumetricStrata: true,
usesDiegeticEq: true,
beamTelemetry: crtBeam ? crtBeam.getTelemetry() : null,
}),
warmup(renderer, steps = 40, audioData, opts = {}) {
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
planarRefl.render(renderer, scene, cam, floorMesh, { qualityTier, isSoftwareGl });
},
update({ ballistics: b, camera, yaw, pitch, aspect, audioTextures, stageRig = 0 }) {
const framing = computeBatch5CameraFraming(aspect, {
heroHalfWidth: 6.4,
heroHalfHeight: 4.3,
vFovDeg: 46,
minDist: 9.2,
maxDist: 15.2,
});
const sub = b.subEnergy ?? 0;
const flux = b.spectralFlux ?? 0;
const energy = b.energy ?? 0;
const centroid = b.spectralCentroid ?? 0.45;
const rigGain = stageRig === 1 ? 1.22 : stageRig === 2 ? 1.14 : stageRig === 3 ? 0.84 : 1.0;
if (audioTextures?.spectrumTex) {
tubeMat.uniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
tubeMat.uniforms.uSpectrumHead.value = audioTextures.spectrumHead ?? 0.0;
}
tubeMat.uniforms.uTime.value = b.simTime;
tubeMat.uniforms.uEnergy.value = energy;
tubeMat.uniforms.uFlux.value = flux;
tubeMat.uniforms.uRigGain.value = rigGain;
archTubeMat.uniforms.uTime.value = b.simTime;
archTubeMat.uniforms.uEnergy.value = energy;
archTubeMat.uniforms.uSub.value = sub;
archTubeMat.uniforms.uCentroid.value = centroid;
archTubeMat.uniforms.uRigGain.value = rigGain;
turrellMat.uniforms.uTime.value = b.simTime;
turrellMat.uniforms.uEnergy.value = energy;
turrellMat.uniforms.uCentroid.value = centroid;
turrellMat.uniforms.uRigGain.value = rigGain;
coralBayL.intensity = (16.0 + sub * 10.0 + energy * 7.0) * rigGain;
argonBayR.intensity = (16.0 + flux * 10.0 + energy * 7.0) * rigGain;
turrellEndPt.intensity = (13.0 + energy * 8.0) * rigGain;
concreteFloorPack.uniforms.uTime.value = b.simTime;
concreteFloorPack.uniforms.uAudioEnergy.value = 0.36 + energy * 0.65;
galleryMist.uniforms.uTime.value = b.simTime;
galleryMist.uniforms.uAudioEnergy.value = 0.24 + energy * 0.45;
galleryMist.uniforms.uHighShimmer.value = flux;
const camYaw = Math.sin(b.slowTime * 0.14) * 0.12 + yaw * 0.26;
const camPitch = Math.cos(b.slowTime * 0.12) * 0.03 + pitch * 0.14;
camera.position.set(
Math.sin(camYaw) * 1.85 + b.tremorX * 0.18,
3.25 + camPitch * 1.1 + Math.sin(b.slowTime * 0.22) * 0.10 + b.tremorY * 0.16,
framing.distance - 0.6
);
lookTarget.set(Math.sin(camYaw) * -1.2 + 0.16, 3.35, -16.5);
camera.lookAt(lookTarget);
camera.updateMatrixWorld();
return {
godRayX: 0.50,
godRayY: 0.52,
godRayStrength: (0.025 + flux * 0.03 + sub * 0.02) * rigGain,
godRayColor: 0x7ab4ff,
godRayDecay: 0.92,
heatShimmer: 0.0,
};
},
dispose() {
disposables.forEach((d) => d.dispose?.());
},
};
}

return { computeStainedGlassTransmittance, computeHologramInterferenceField, computeInfinityBounceAttenuation, computeKineticChandelierHeight, computeNeonDischargeRadiance, computeBatch5CameraFraming, buildCathedralRoseScene, buildHolographicStageScene, buildNeonGalleryScene };
})();
if(!__mods["cinema-scenes-batch6.js"])__mods["cinema-scenes-batch6.js"]=(function(){
const THREE = __mods["../../node_modules/three/build/three.module.js"];
const { SCALE_TIERS } = __mods["audio-ballistics.js"];
const { createAtmosphereSky, projectCrepuscularSource } = __mods["atmosphere-sky.js"];
const { createPlanarReflection, createWetSurfaceMaterial, REFLECTION_EXCLUDE_LAYER } = __mods["planar-reflection.js"];
const { createVolumetricStrataLayer } = __mods["volumetric-strata.js"];
const { CrtBeamEngine, TRACE_MODES } = __mods["crt-beam-engine.js"];
const { NavierStokesSolver } = __mods["fluid-solver.js"];
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _upY = new THREE.Vector3(0, 1, 0);
const _quatA = new THREE.Quaternion();
const _quatB = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _scaleV = new THREE.Vector3();
const _colA = new THREE.Color();
const _godRayProj = { x: 0.5, y: 0.5, visibility: 0 };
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
function computeBlochSpinorState(theta = Math.PI * 0.35, phi = 0, time = 0, rabiDrive = 0.4) {
const drive = Math.max(0, Math.min(2, Number(rabiDrive) || 0));
const t = Number(time) || 0;
const th = Math.max(0.02, Math.min(Math.PI - 0.02, (Number(theta) || 0) + Math.sin(t * 0.72) * (0.28 + drive * 0.32)));
const ph = (Number(phi) || 0) + t * (0.85 + drive * 0.65);
const cosHalf = Math.cos(th * 0.5);
const sinHalf = Math.sin(th * 0.5);
const prob0 = cosHalf * cosHalf;
const prob1 = sinHalf * sinHalf;
const sinTh = Math.sin(th);
const bx = sinTh * Math.cos(ph);
const by = Math.cos(th);
const bz = sinTh * Math.sin(ph);
const coherence = Math.min(1.0, 2.0 * Math.sqrt(Math.max(0, prob0 * prob1)));
return {
theta: th,
phi: ph,
prob0,
prob1,
coherence,
blochVector: { x: bx, y: by, z: bz },
};
}
function computeFogMatrixScatter(cosAngle = 0.5, opticalDepth = 0.8, fogDensity = 0.6, g = 0.72) {
const mu = Math.max(-1, Math.min(1, Number(cosAngle) || 0));
const depth = Math.max(0, Number(opticalDepth) || 0);
const rho = Math.max(0, Math.min(3, Number(fogDensity) || 0));
const gg = Math.max(-0.92, Math.min(0.92, Number(g) || 0.72));
const denom = Math.pow(Math.max(0.02, 1.0 + gg * gg - 2.0 * gg * mu), 1.5);
const hgPhase = (1.0 - gg * gg) / (4.0 * Math.PI * denom);
const transmittance = Math.exp(-depth * (0.35 + rho * 0.65));
const radiance = Math.min(3.5, hgPhase * transmittance * (0.5 + rho * 1.45));
return {
hgPhase,
transmittance,
radiance,
};
}
function computeMachDiamondField(xNorm = 0.3, rNorm = 0.0, machNumber = 3.2, audioBoost = 0.4) {
const x = Math.max(0, Math.min(1.5, Number(xNorm) || 0));
const r = Math.abs(Number(rNorm) || 0);
const M = Math.max(1.15, Math.min(6.0, (Number(machNumber) || 3.2) + Math.max(0, Number(audioBoost) || 0) * 0.42));
const machAngleRad = Math.asin(1.0 / M);
const beta = Math.sqrt(M * M - 1.0);
const shockWavelength = 1.306 * beta * 0.056;
const phase = (x / Math.max(0.05, shockWavelength)) * Math.PI * 2.0;
const jetRadius = 0.42 + x * 0.24;
const inJet = Math.exp(-Math.pow(r / Math.max(0.1, jetRadius), 2.2));
const decay = Math.exp(-x * 1.35);
const diamondWave = 0.5 + 0.5 * Math.cos(phase - r * beta * 3.8);
const diamondNode = Math.pow(Math.max(0, diamondWave), 3.6) * inJet * decay;
const densityGradient = (-Math.sin(phase - r * beta * 3.8) * (Math.PI * 2.0 / Math.max(0.05, shockWavelength))) * inJet * decay * 0.08;
const refractiveIndex = 1.0 + 0.000293 * (1.0 + diamondNode * 2.4);
return {
machNumber: M,
machAngleRad,
shockWavelength,
diamondNode,
densityGradient,
refractiveIndex,
};
}
function computeMurmurationFlockState(birdIndex = 0, time = 0, audioEnergy = 0.4, flockPhase = 0) {
const idx = Math.max(0, Number(birdIndex) || 0);
const t = Number(time) || 0;
const e = Math.max(0, Math.min(2, Number(audioEnergy) || 0));
const p0 = Number(flockPhase) || 0;
const strand = idx % 3;
const u = ((idx * 0.61803398875) % 1.0) * Math.PI * 2.0;
const spread = (((idx * 0.38196601125) % 1.0) - 0.5) * 2.0;
const sPhase = u + t * (0.48 + e * 0.24) + strand * 2.094 + p0;
const ribbonX = Math.sin(sPhase) * 14.5 + Math.sin(sPhase * 2.0 + t * 0.32) * 3.4;
const ribbonY = 7.4 + Math.cos(sPhase * 1.5 - t * 0.26) * 2.9 + Math.sin(u * 3.0 + t * 0.85) * (0.85 + e * 0.72);
const ribbonZ = -10.5 + Math.cos(sPhase) * 6.4 + Math.sin(sPhase * 2.0 - t * 0.22) * 2.8;
const thickness = 1.15 + 0.85 * Math.sin(u * 4.0 - t * 0.9);
const x = ribbonX + Math.cos(u * 7.0 + strand) * spread * thickness * 1.45;
const y = ribbonY + Math.sin(u * 5.0 - strand * 1.7) * spread * thickness * 0.82;
const z = ribbonZ + Math.sin(u * 9.0 + strand * 2.1) * spread * thickness * 1.25;
const vx = Math.cos(sPhase) * 14.5 + Math.cos(sPhase * 2.0 + t * 0.32) * 6.8;
const vy = -Math.sin(sPhase * 1.5 - t * 0.26) * 4.35;
const vz = -Math.sin(sPhase) * 6.4 + Math.cos(sPhase * 2.0 - t * 0.22) * 5.6;
const speed = Math.hypot(vx, vy, vz) || 1.0;
const lateralAccel = -Math.sin(sPhase) * 0.65;
const bankRoll = Math.atan(lateralAccel * (0.8 + e * 0.45));
const localDensity = 0.55 + 0.45 * Math.cos(u * 2.0 - t * 0.75 + strand);
return {
x,
y,
z,
vx: vx / speed,
vy: vy / speed,
vz: vz / speed,
bankRoll,
localDensity,
};
}
function computeBrutalistShaftIntensity(worldX = 0, worldY = 4.0, worldZ = 0, sunAngleRad = 0.56, dustDensity = 0.6) {
const x = Number(worldX) || 0;
const y = Math.max(0, Number(worldY) || 0);
const z = Number(worldZ) || 0;
const ang = Math.max(0.1, Math.min(1.25, Number(sunAngleRad) || 0.56));
const dust = Math.max(0, Math.min(2, Number(dustDensity) || 0.6));
const slabCenter = (y - 6.0) * Math.tan(ang);
const distToBeam = Math.abs(x - slabCenter);
const zFade = Math.exp(-Math.pow(z / 12.0, 2.0));
const beamCore = Math.exp(-Math.pow(distToBeam / 1.15, 2.0)) * zFade;
const heightDust = dust * Math.exp(-y * 0.085);
const moteRadiance = beamCore * (0.28 + heightDust * 1.15);
return {
beamCore,
heightDust,
moteRadiance,
};
}
function computeBatch6CameraFraming(aspect = 16 / 9, {
heroHalfWidth = 7.5,
heroHalfHeight = 4.6,
vFovDeg = 46,
minDist = 10.5,
maxDist = 25.0,
} = {}) {
const safeAspect = Math.max(0.8, Math.min(4.2, Number(aspect) || 16 / 9));
const halfVFov = ((Number(vFovDeg) || 46) * Math.PI) / 360;
const tanV = Math.tan(halfVFov);
const tanH = tanV * safeAspect;
const distV = heroHalfHeight / Math.max(0.15, tanV);
const distH = heroHalfWidth / Math.max(0.15, tanH);
const rawDist = Math.max(distV, distH) * 1.14;
const distance = Math.max(minDist, Math.min(maxDist, rawDist));
return {
distance,
aspect: safeAspect,
fitsHorizontal: distH <= distance,
fitsVertical: distV <= distance,
};
}
function buildFogMatrixScene(scene, library, options = {}) {
const disposables = [];
const track = (obj) => { disposables.push(obj); return obj; };
const renderer = options.renderer || null;
const hdrFloatSupported = options.hdrFloatSupported !== false;
scene.background = new THREE.Color(0x05070d);
scene.fog = new THREE.FogExp2(0x060810, 0.018);
scene.environment = library.envRT.texture;
const fogSolver = track(new NavierStokesSolver(renderer, {
profile: 'storm',
aspect: 1.4,
qualityTier: options.qualityTier ?? 0,
isSoftwareGl: Boolean(options.isSoftwareGl),
baseVelHeight: 112,
dyeMultiplier: 1.4,
jacobiIterations: 12,
}));
const configureFogFluids = (t, bass, mid, high, gain = 1.0) => {
const slow = t * 0.48;
const drive = (0.72 + bass * 0.85) * gain;
const curl = (0.58 + mid * 0.72 + high * 0.42) * gain;
fogSolver.resetEmitters();
fogSolver.setEmitter(0, {
x: 0.18 + 0.05 * Math.sin(slow * 0.7),
y: 0.35 + 0.16 * Math.cos(slow * 0.55),
radius: 0.085,
fx: (1.15 + 0.35 * Math.sin(slow * 0.8)) * drive,
fy: Math.cos(slow * 0.9) * 0.65 * curl,
temp: 0.92 + bass * 0.45,
dyeR: 1.35,
dyeG: 0.95,
dyeB: 0.42,
dyeA: 1.0,
active: 1.0,
});
fogSolver.setEmitter(1, {
x: 0.82 + 0.05 * Math.cos(slow * 0.65),
y: 0.65 + 0.16 * Math.sin(slow * 0.5),
radius: 0.085,
fx: -(1.12 + 0.35 * Math.cos(slow * 0.75)) * drive,
fy: Math.sin(slow * 0.85) * 0.65 * curl,
temp: 0.88 + mid * 0.45,
dyeR: 0.45,
dyeG: 1.15,
dyeB: 1.45,
dyeA: 1.0,
active: 1.0,
});
fogSolver.setEmitter(2, {
x: 0.50 + 0.18 * Math.sin(slow * 0.42),
y: 0.50 + 0.12 * Math.cos(slow * 0.58),
radius: 0.075,
fx: Math.cos(slow * 1.1) * 0.85 * curl,
fy: Math.sin(slow * 1.1) * 0.85 * curl,
temp: 1.10 + bass * 0.55,
dyeR: 1.05,
dyeG: 1.15,
dyeB: 1.25,
dyeA: 1.0,
active: 1.0,
});
};
const hemiLight = new THREE.HemisphereLight(0x4c6896, 0x16120e, 0.46);
scene.add(hemiLight);
const keyAmber = new THREE.DirectionalLight(0xffb45c, 1.35);
keyAmber.position.set(-10, 14, 6);
scene.add(keyAmber);
const keyCyan = new THREE.DirectionalLight(0x3ec8ff, 1.25);
keyCyan.position.set(10, 14, -4);
scene.add(keyCyan);
const hallAmberPt = new THREE.PointLight(0xffa444, 14.0, 26.0, 1.5);
hallAmberPt.position.set(-4.2, 6.2, -2.0);
scene.add(hallAmberPt);
const hallCyanPt = new THREE.PointLight(0x32ccff, 14.0, 26.0, 1.5);
hallCyanPt.position.set(4.2, 6.2, -3.5);
scene.add(hallCyanPt);
const planarRefl = track(createPlanarReflection({
yLevel: 0.0,
hdrFloatSupported,
clipBias: 0.01,
}));
const slateFloorPack = createWetSurfaceMaterial({
reflectionTexture: planarRefl.texture,
textureMatrix: planarRefl.textureMatrix,
normalMap: library.brutalistConcrete.normalMap,
roughnessMap: library.brutalistConcrete.roughnessMap,
mode: 'glacial-water',
rippleIntensity: 0.025,
reflectStrength: 0.88,
roughnessScale: 0.16,
distortion: 0.003,
baseColor: new THREE.Color(0x070a12),
fogColor: new THREE.Color(0x060a14),
fogDensity: 0.016,
accentLightPos: new THREE.Vector3(-4.0, 6.0, -2.0),
accentLightColor: new THREE.Color(0xffaa48),
secondLightColor: new THREE.Color(0x34ccff),
});
track(slateFloorPack.material);
const floorGeo = track(new THREE.PlaneGeometry(76, 76, 1, 1));
floorGeo.rotateX(-Math.PI * 0.5);
const floorMesh = new THREE.Mesh(floorGeo, slateFloorPack.material);
scene.add(floorMesh);
const hallMist = track(createVolumetricStrataLayer({
type: 'street-fog',
noise3D: library.noise3D,
blueNoise: library.blueNoise,
center: [0, 3.6, -13.5],
size: [36, 10, 10],
density: 0.24,
steps: 10,
colorA: new THREE.Color(0x246aa8),
colorB: new THREE.Color(0xa66428),
}));
scene.add(hallMist.mesh);
const concreteMat = track(new THREE.MeshStandardMaterial({
color: 0x585f6e,
map: library.brutalistConcrete.map,
normalMap: library.brutalistConcrete.normalMap,
normalScale: new THREE.Vector2(1.25, 1.25),
roughnessMap: library.brutalistConcrete.roughnessMap,
roughness: 0.84,
metalness: 0.06,
}));
const trussMat = track(new THREE.MeshStandardMaterial({
color: 0x2c3342,
normalMap: library.brushedMetal.normalMap,
roughnessMap: library.brushedMetal.roughnessMap,
roughness: 0.34,
metalness: 0.84,
}));
const rearWall = new THREE.Mesh(track(new THREE.BoxGeometry(52, 16, 1.4)), concreteMat);
rearWall.position.set(0, 8.0, -18.0);
scene.add(rearWall);
const pierGeo = track(new THREE.BoxGeometry(1.35, 13.5, 1.65));
const benchGeo = track(new THREE.BoxGeometry(1.1, 0.52, 4.6));
for (const side of [-1, 1]) {
for (let b = 0; b < 4; b++) {
const pier = new THREE.Mesh(pierGeo, concreteMat);
pier.position.set(side * 12.6, 6.75, -13.5 + b * 4.8);
scene.add(pier);
}
const bench = new THREE.Mesh(benchGeo, concreteMat);
bench.position.set(side * 9.8, 0.26, -2.5);
scene.add(bench);
}
const COLS = 7;
const ROWS = 5;
const TOTAL_BEAMS = COLS * ROWS;
const CEIL_Y = 9.2;
const longGirderGeo = track(new THREE.BoxGeometry(0.28, 0.34, 15.5));
for (let c = 0; c < COLS; c++) {
const x = (c - (COLS - 1) * 0.5) * 2.85;
const g = new THREE.Mesh(longGirderGeo, trussMat);
g.position.set(x, CEIL_Y + 0.48, -4.2);
scene.add(g);
}
const crossGirderGeo = track(new THREE.BoxGeometry(20.5, 0.30, 0.28));
for (let r = 0; r < ROWS; r++) {
const z = -10.2 + r * 3.0;
const g = new THREE.Mesh(crossGirderGeo, trussMat);
g.position.set(0, CEIL_Y + 0.48, z);
scene.add(g);
}
const headGeo = track(new THREE.CylinderGeometry(0.24, 0.28, 0.56, 16));
const headInst = new THREE.InstancedMesh(headGeo, trussMat, TOTAL_BEAMS);
const lensGeo = track(new THREE.CylinderGeometry(0.21, 0.21, 0.06, 16));
const coneGeo = track(new THREE.ConeGeometry(1.14, 9.5, 24, 1, true));
coneGeo.translate(0, -4.75, 0);
const aBeamMeta = new Float32Array(TOTAL_BEAMS * 4);
let idx = 0;
for (let r = 0; r < ROWS; r++) {
for (let c = 0; c < COLS; c++) {
const x = (c - (COLS - 1) * 0.5) * 2.85;
const z = -10.2 + r * 3.0;
aBeamMeta[idx * 4] = c / (COLS - 1);
aBeamMeta[idx * 4 + 1] = r / (ROWS - 1);
aBeamMeta[idx * 4 + 2] = x;
aBeamMeta[idx * 4 + 3] = z;
_vecA.set(x, CEIL_Y, z);
_quatA.identity();
_scaleV.set(1, 1, 1);
_mat4.compose(_vecA, _quatA, _scaleV);
headInst.setMatrixAt(idx, _mat4);
idx++;
}
}
headInst.instanceMatrix.needsUpdate = true;
headInst.frustumCulled = false;
scene.add(headInst);
lensGeo.setAttribute('aBeamMeta', new THREE.InstancedBufferAttribute(aBeamMeta, 4));
coneGeo.setAttribute('aBeamMeta', new THREE.InstancedBufferAttribute(aBeamMeta, 4));
const beamUniforms = {
uTime: { value: 0 },
uEnergy: { value: 0.45 },
uTransient: { value: 0.0 },
uCentroid: { value: 0.5 },
uAudioSpectrumTex: { value: library.noiseLut },
uFluidScalar: { value: fogSolver.scalarTexture },
uFluidNormal: { value: fogSolver.normalTexture },
};
const lensMat = track(new THREE.ShaderMaterial({
uniforms: beamUniforms,
vertexShader: `
      attribute vec4 aBeamMeta;
      varying vec4 vMeta;
      void main() {
        vMeta = aBeamMeta;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uTransient;
      uniform float uCentroid;
      uniform sampler2D uAudioSpectrumTex;
      varying vec4 vMeta;
      void main() {
        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(vMeta.x * 0.85 + 0.06, 0.02, 0.98), 0.5)).r;
        float rowWave = 0.65 + 0.35 * sin(uTime * 1.45 - vMeta.y * 4.2 + vMeta.x * 2.8);
        float isCyan = smoothstep(0.35, 0.65, fract(vMeta.x * 3.0 + vMeta.y * 2.0) + (uCentroid - 0.5) * 0.25);
        vec3 col = mix(vec3(1.18, 0.72, 0.28), vec3(0.28, 0.96, 1.38), isCyan);
        // Controlled ceiling fixture lens brightness prevents top-edge white hotspot blowout!
        gl_FragColor = vec4(clamp(col * rowWave * (0.62 + spec * 0.55 + uEnergy * 0.25 + uTransient * 0.45), vec3(0.0), vec3(1.85)), 1.0);
      }
    `,
}));
const lensInst = new THREE.InstancedMesh(lensGeo, lensMat, TOTAL_BEAMS);
for (let i = 0; i < TOTAL_BEAMS; i++) {
_vecA.set(aBeamMeta[i * 4 + 2], CEIL_Y - 0.28, aBeamMeta[i * 4 + 3]);
_quatA.identity();
_scaleV.set(1, 1, 1);
_mat4.compose(_vecA, _quatA, _scaleV);
lensInst.setMatrixAt(i, _mat4);
}
lensInst.instanceMatrix.needsUpdate = true;
lensInst.frustumCulled = false;
scene.add(lensInst);
const beamMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: false,
side: THREE.DoubleSide,
blending: THREE.AdditiveBlending,
uniforms: beamUniforms,
vertexShader: `
      attribute vec4 aBeamMeta;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldN;
      varying vec4 vMeta;
      void main() {
        vUv = uv;
        vMeta = aBeamMeta;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uTransient;
      uniform float uCentroid;
      uniform sampler2D uAudioSpectrumTex;
      uniform sampler2D uFluidScalar;
      uniform sampler2D uFluidNormal;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldN;
      varying vec4 vMeta;
      void main() {
        vec3 N = normalize(vWorldN);
        vec3 V = normalize(cameraPosition - vWorldPos);
        // NaN-safe soft volumetric cylindrical scattering profile
        float edge = pow(max(1e-5, abs(dot(N, V))), 1.75);

        vec2 fUv = clamp(vec2((vWorldPos.x + 12.0) / 24.0, (vWorldPos.z + 13.0) / 17.0), vec2(0.01), vec2(0.99));
        vec4 cfd = texture2D(uFluidScalar, fUv);
        vec3 cfdN = texture2D(uFluidNormal, fUv).xyz * 2.0 - 1.0;

        float fogBand = 1.0 - smoothstep(0.2, 9.2, vWorldPos.y);
        float cfdFog = 0.54 + clamp(cfd.r * 0.56 + cfd.g * 0.42 + cfd.b * 0.34, 0.0, 1.25) * (0.48 + fogBand * 0.88);
        // Smooth top-edge roll-off (replaces inverted smoothstep(1.0, 0.92) & kills white ceiling hotspot!)
        float heightFade = smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(0.68, 0.99, vUv.y)) * (0.42 + 0.58 * (1.0 - fogBand * 0.35));

        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(vMeta.x * 0.85 + 0.06, 0.02, 0.98), 0.5)).r;
        float rowWave = 0.58 + 0.42 * sin(uTime * 1.45 - vMeta.y * 4.2 + vMeta.x * 2.8);

        float isCyan = smoothstep(0.35, 0.65, fract(vMeta.x * 3.0 + vMeta.y * 2.0) + (uCentroid - 0.5) * 0.25);
        vec3 amberCol = vec3(1.26, 0.72, 0.24);
        vec3 cyanCol = vec3(0.20, 0.90, 1.38);
        vec3 col = mix(amberCol, cyanCol, isCyan);

        float wisp = 0.76 + 0.42 * clamp(cfdN.x * 0.5 + cfdN.y * 0.5 + 0.5, 0.0, 1.0);
        float intensity = edge * heightFade * cfdFog * wisp * rowWave * (0.30 + spec * 0.54 + uEnergy * 0.20 + uTransient * 0.42);

        gl_FragColor = vec4(clamp(col * intensity * 1.28, vec3(0.0), vec3(2.4)), clamp(intensity, 0.0, 0.60));
      }
    `,
}));
const coneInst = new THREE.InstancedMesh(coneGeo, beamMat, TOTAL_BEAMS);
coneInst.frustumCulled = false;
scene.add(coneInst);
const fogSeaUniforms = {
uFluidScalar: { value: fogSolver.scalarTexture },
uFluidNormal: { value: fogSolver.normalTexture },
uTime: { value: 0 },
uEnergy: { value: 0.45 },
};
const fogSeaMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
uniforms: fogSeaUniforms,
vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
fragmentShader: `
      precision highp float;
      uniform sampler2D uFluidScalar;
      uniform sampler2D uFluidNormal;
      uniform float uTime;
      uniform float uEnergy;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vec4 cfd = texture2D(uFluidScalar, clamp(vUv, vec2(0.01), vec2(0.99)));
        vec3 n = texture2D(uFluidNormal, clamp(vUv, vec2(0.01), vec2(0.99))).xyz * 2.0 - 1.0;
        vec2 edgeD = abs(vUv - 0.5) * 2.0;
        float borderFade = 1.0 - smoothstep(0.36, 1.0, max(edgeD.x, edgeD.y));
        float density = clamp(cfd.r * 0.62 + cfd.g * 0.52 + cfd.b * 0.40, 0.0, 1.35) * borderFade;
        vec3 col = mix(vec3(1.12, 0.64, 0.22), vec3(0.22, 0.88, 1.38), clamp(cfd.b * 0.95 + 0.30 + n.x * 0.28, 0.0, 1.0));
        float a = density * (0.34 + uEnergy * 0.22);
        gl_FragColor = vec4(clamp(col * a * 1.24, vec3(0.0), vec3(2.8)), clamp(a, 0.0, 0.64));
      }
    `,
}));
const fogSeaGeo = track(new THREE.PlaneGeometry(24, 17, 1, 1));
fogSeaGeo.rotateX(-Math.PI * 0.5);
const fogSeaMesh = new THREE.Mesh(fogSeaGeo, fogSeaMat);
fogSeaMesh.position.set(0, 0.55, -4.5);
const fogSeaUpper = new THREE.Mesh(fogSeaGeo, fogSeaMat);
fogSeaUpper.position.set(0, 1.55, -4.5);
scene.add(fogSeaMesh, fogSeaUpper);
const lookTarget = new THREE.Vector3(0, 3.65, -4.5);
let lastBass = 0.45;
let lastMid = 0.35;
let lastHigh = 0.25;
let lastGain = 1.0;
return {
id: 'fog-matrix',
scaleTier: SCALE_TIERS.TIER_1_COSMIC,
vFovDeg: 46,
exposure: 1.00,
chromatic: 0.0009,
vignette: 0.24,
grain: 0.013,
bloom: { strength: 0.28, radius: 0.28, threshold: 1.32 },
cameraConfig: { baseDist: 16.5, heroHalfWidth: 9.2, margin: 1.12, minFactor: 0.88, maxFactor: 1.45 },
getFluidTelemetry: () => fogSolver.getTelemetry(),
getFluidDebugTexture: () => fogSolver.velocityTexture,
getSceneMetrics: () => ({
heroType: 'volumetric-fog-matrix',
beamCount: TOTAL_BEAMS,
usesFluidSolver: true,
usesPlanarReflection: true,
usesVolumetricStrata: true,
usesDiegeticEq: true,
}),
warmup(ren, steps = 48, audioData = null, opts = {}) {
if (!ren) return;
fogSolver.syncBudget(ren, { aspect: 1.4, qualityTier: opts.qualityTier ?? 0, isSoftwareGl: Boolean(opts.isSoftwareGl) });
const b0 = audioData?.bass ?? 0.52;
const m0 = audioData?.mid ?? 0.40;
const h0 = audioData?.high ?? 0.30;
fogSolver.warmup(ren, Math.max(36, steps), (_s, _i, _tot, t) => {
configureFogFluids(t + 1.0, b0, m0, h0, 1.0);
}, 1 / 60);
beamUniforms.uFluidScalar.value = fogSolver.scalarTexture;
beamUniforms.uFluidNormal.value = fogSolver.normalTexture;
fogSeaUniforms.uFluidScalar.value = fogSolver.scalarTexture;
fogSeaUniforms.uFluidNormal.value = fogSolver.normalTexture;
},
preRender(ren, cam, { qualityTier = 0, isSoftwareGl = false, dt = 1 / 60, time = 0 } = {}) {
const rebuilt = fogSolver.syncBudget(ren, { aspect: 1.4, qualityTier, isSoftwareGl });
if (rebuilt) {
fogSolver.warmup(ren, isSoftwareGl ? 32 : 44, (_s, _i, _tot, t) => {
configureFogFluids(t + 1.0, Math.max(0.45, lastBass), Math.max(0.35, lastMid), Math.max(0.25, lastHigh), lastGain);
}, 1 / 60);
}
fogSolver.step(ren, dt, time);
beamUniforms.uFluidScalar.value = fogSolver.scalarTexture;
beamUniforms.uFluidNormal.value = fogSolver.normalTexture;
fogSeaUniforms.uFluidScalar.value = fogSolver.scalarTexture;
fogSeaUniforms.uFluidNormal.value = fogSolver.normalTexture;
planarRefl.render(ren, scene, cam, floorMesh, { qualityTier, isSoftwareGl });
},
update({ ballistics: b, camera, yaw, pitch, aspect, audioTextures, stageRig = 0, ballisticsMode = 'precision', pointer = null }) {
const groove = b.punchGroove ?? b.subBass ?? b.bass ?? 0;
const trans = b.fastTransient ?? b.spectralFlux ?? 0;
const macro = b.macroEnvelope ?? b.energy ?? 0;
const bands64 = b.bands64;
lastBass = groove;
lastMid = b.mid;
lastHigh = b.high;
lastGain = ballisticsMode === 'fast' ? 1.15 : ballisticsMode === 'smooth' ? 0.80 : 1.0;
configureFogFluids(b.simTime, groove, b.mid + trans * 0.45, b.high, lastGain);
if (pointer && pointer.active > 0.01) {
fogSolver.setPointerWake({
x: pointer.u,
y: pointer.v,
dx: pointer.du * 18.0,
dy: pointer.dv * 18.0,
radius: 0.065,
active: Math.min(0.85, pointer.active),
dyeR: 1.1,
dyeG: 1.0,
dyeB: 1.2,
dyeA: 0.9,
});
}
let k = 0;
for (let r = 0; r < ROWS; r++) {
for (let c = 0; c < COLS; c++) {
const x = (c - (COLS - 1) * 0.5) * 2.85;
const z = -10.2 + r * 3.0;
const bandVal = (bands64 && bands64.length >= TOTAL_BEAMS)
? (bands64[Math.min(bands64.length - 1, k)] || 0)
: macro;
const sweepPhase = b.simTime * (0.95 + trans * 0.45) + c * 0.58 + r * 0.42;
const tiltZ = Math.sin(sweepPhase) * (0.16 + bandVal * 0.24 + trans * 0.16);
const tiltX = Math.cos(sweepPhase * 0.82 + r * 0.65) * (0.12 + groove * 0.18 + bandVal * 0.12);
_vecA.set(x, CEIL_Y - 0.18, z);
_quatA.setFromAxisAngle(_vecB.set(1, 0, 0), tiltX);
_quatB.setFromAxisAngle(_vecC.set(0, 0, 1), tiltZ);
_quatA.multiply(_quatB);
const wScale = 0.88 + bandVal * 0.26 + trans * 0.16;
_scaleV.set(wScale, 1.0, wScale);
_mat4.compose(_vecA, _quatA, _scaleV);
coneInst.setMatrixAt(k, _mat4);
k++;
}
}
coneInst.instanceMatrix.needsUpdate = true;
beamUniforms.uTime.value = b.simTime;
beamUniforms.uEnergy.value = macro;
beamUniforms.uTransient.value = Math.min(1.5, trans);
beamUniforms.uCentroid.value = b.spectralCentroid ?? 0.5;
if (audioTextures?.spectrumTex) beamUniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
fogSeaUniforms.uTime.value = b.simTime;
fogSeaUniforms.uEnergy.value = macro + trans * 0.35;
if (stageRig === 1) {
hemiLight.intensity = 0.28;
keyAmber.intensity = 1.85;
keyCyan.intensity = 1.65;
} else if (stageRig === 2) {
keyAmber.color.setHex(0xf43f5e);
keyCyan.color.setHex(0x38bdf8);
} else if (stageRig === 3) {
hemiLight.intensity = 0.08;
keyAmber.intensity = 0.45;
keyCyan.intensity = 0.45;
} else {
keyAmber.color.setHex(0xffb45c);
keyCyan.color.setHex(0x3ec8ff);
hemiLight.intensity = 0.84;
keyAmber.intensity = 1.85;
keyCyan.intensity = 1.75;
}
hallAmberPt.intensity = 16.0 + groove * 14.0 + trans * 8.0;
hallCyanPt.intensity = 16.0 + b.high * 12.0 + trans * 10.0;
hallMist.uniforms.uTime.value = b.simTime;
hallMist.uniforms.uAudioEnergy.value = macro;
hallMist.uniforms.uHighShimmer.value = Math.min(1.2, b.high + trans * 0.5);
slateFloorPack.uniforms.uTime.value = b.simTime;
slateFloorPack.uniforms.uAudioEnergy.value = macro;
const framing = computeBatch6CameraFraming(aspect, {
heroHalfWidth: 9.6,
heroHalfHeight: 5.2,
vFovDeg: 46,
minDist: 15.2,
maxDist: 23.8,
});
const camYaw = Math.sin(b.slowTime * 0.14) * 0.14 + yaw * 0.40;
const camElev = 3.85 + Math.sin(b.slowTime * 0.10) * 0.25 + pitch * 2.0;
camera.position.set(
Math.sin(camYaw) * framing.distance,
camElev,
-4.5 + Math.cos(camYaw) * framing.distance
);
camera.lookAt(lookTarget);
return { heatShimmer: 0.0, shockStrength: 0.0 };
},
dispose() {
disposables.forEach((d) => d.dispose?.());
},
};
}
function buildSchlierenMachScene(scene, library, options = {}) {
const disposables = [];
const track = (obj) => { disposables.push(obj); return obj; };
const renderer = options.renderer || null;
const hdrFloatSupported = options.hdrFloatSupported !== false;
scene.background = new THREE.Color(0x04070e);
scene.fog = new THREE.FogExp2(0x050811, 0.017);
scene.environment = library.envRT.texture;
const jetSolver = track(new NavierStokesSolver(renderer, {
profile: 'ocean',
aspect: 1.8,
qualityTier: options.qualityTier ?? 0,
isSoftwareGl: Boolean(options.isSoftwareGl),
baseVelHeight: 144,
dyeMultiplier: 1.8,
jacobiIterations: 16,
}));
const configureJetFluids = (t, bass, mid, high, gain = 1.0) => {
const thrust = (1.35 + bass * 1.15) * gain;
const shear = (0.45 + mid * 0.65 + high * 0.55) * gain;
jetSolver.resetEmitters();
jetSolver.setEmitter(0, {
x: 0.08,
y: 0.50 + 0.015 * Math.sin(t * 6.0),
radius: 0.068,
fx: 2.35 * thrust,
fy: Math.sin(t * 8.2) * 0.25 * shear,
temp: 1.55 + bass * 0.75,
dyeR: 1.55,
dyeG: 0.92,
dyeB: 0.42,
dyeA: 1.1,
active: 1.0,
});
jetSolver.setEmitter(1, {
x: 0.20,
y: 0.60,
radius: 0.045,
fx: 1.55 * thrust,
fy: (0.28 + Math.sin(t * 7.5) * 0.32) * shear,
temp: 0.85,
dyeR: 0.45,
dyeG: 0.95,
dyeB: 1.45,
dyeA: 0.85,
active: 1.0,
});
jetSolver.setEmitter(2, {
x: 0.20,
y: 0.40,
radius: 0.045,
fx: 1.55 * thrust,
fy: -(0.28 + Math.cos(t * 7.1) * 0.32) * shear,
temp: 0.85,
dyeR: 0.45,
dyeG: 0.95,
dyeB: 1.45,
dyeA: 0.85,
active: 1.0,
});
};
const hemiLight = new THREE.HemisphereLight(0x5684bc, 0x1a120c, 0.68);
scene.add(hemiLight);
const labKey = new THREE.DirectionalLight(0xd8e8ff, 1.55);
labKey.position.set(8, 12, 10);
scene.add(labKey);
const afterburnerPt = new THREE.PointLight(0xff8428, 22.0, 22.0, 1.55);
afterburnerPt.position.set(-2.4, 3.9, 1.2);
scene.add(afterburnerPt);
const diamondBluePt = new THREE.PointLight(0x4ca8ff, 16.0, 20.0, 1.55);
diamondBluePt.position.set(2.2, 3.9, 1.4);
scene.add(diamondBluePt);
const planarRefl = track(createPlanarReflection({
yLevel: 0.0,
hdrFloatSupported,
clipBias: 0.01,
}));
const benchPack = createWetSurfaceMaterial({
reflectionTexture: planarRefl.texture,
textureMatrix: planarRefl.textureMatrix,
normalMap: library.brushedMetal.normalMap,
roughnessMap: library.brushedMetal.roughnessMap,
mode: 'glacial-water',
rippleIntensity: 0.015,
reflectStrength: 0.72,
roughnessScale: 0.22,
distortion: 0.002,
baseColor: new THREE.Color(0x080b12),
fogColor: new THREE.Color(0x050811),
fogDensity: 0.016,
accentLightPos: new THREE.Vector3(-2.4, 3.9, 0.0),
accentLightColor: new THREE.Color(0xff8a2c),
secondLightColor: new THREE.Color(0x4ca8ff),
});
track(benchPack.material);
const floorGeo = track(new THREE.PlaneGeometry(66, 66, 1, 1));
floorGeo.rotateX(-Math.PI * 0.5);
const floorMesh = new THREE.Mesh(floorGeo, benchPack.material);
scene.add(floorMesh);
const cellHaze = track(createVolumetricStrataLayer({
type: 'street-fog',
noise3D: library.noise3D,
blueNoise: library.blueNoise,
center: [3.5, 4.0, -9.5],
size: [28, 10, 8],
density: 0.14,
steps: 18,
colorA: new THREE.Color(0x284e82),
colorB: new THREE.Color(0x8a481e),
}));
scene.add(cellHaze.mesh);
const inconelMat = track(new THREE.MeshPhysicalMaterial({
color: 0x5c6472,
roughness: 0.28,
metalness: 0.92,
clearcoat: 0.30,
normalMap: library.brushedMetal.normalMap,
normalScale: new THREE.Vector2(0.32, 0.32),
roughnessMap: library.brushedMetal.roughnessMap,
}));
const heatBluedMat = track(new THREE.MeshPhysicalMaterial({
color: 0x544b66,
roughness: 0.22,
metalness: 0.94,
iridescence: 0.85,
iridescenceIOR: 1.45,
normalMap: library.brushedMetal.normalMap,
normalScale: new THREE.Vector2(0.24, 0.24),
}));
const titaniumFrameMat = track(new THREE.MeshStandardMaterial({
color: 0x1d2330,
roughness: 0.44,
metalness: 0.78,
normalMap: library.brushedMetal.normalMap,
normalScale: new THREE.Vector2(0.22, 0.22),
}));
const brassActuatorMat = track(new THREE.MeshStandardMaterial({
color: 0xc29248,
roughness: 0.26,
metalness: 0.90,
}));
const mirrorGroup = new THREE.Group();
mirrorGroup.position.set(1.2, 3.9, -4.6);
scene.add(mirrorGroup);
const mirrorRing = new THREE.Mesh(track(new THREE.TorusGeometry(4.35, 0.24, 18, 72)), titaniumFrameMat);
const mirrorBezel = new THREE.Mesh(track(new THREE.TorusGeometry(4.14, 0.08, 12, 72)), brassActuatorMat);
mirrorBezel.position.z = 0.14;
for (const sx of [-3.1, 3.1]) {
const leg = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 4.1, 0.56)), titaniumFrameMat);
leg.position.set(sx, -2.05, -0.15);
mirrorGroup.add(leg);
}
mirrorGroup.add(mirrorRing, mirrorBezel);
const schlierenUniforms = {
uTime: { value: 0 },
uMach: { value: 3.2 },
uEnergy: { value: 0.45 },
uFluidScalar: { value: jetSolver.scalarTexture },
uFluidNormal: { value: jetSolver.normalTexture },
uAudioSpectrumTex: { value: library.noiseLut },
};
const schlierenMirrorMat = track(new THREE.ShaderMaterial({
uniforms: schlierenUniforms,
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
      uniform float uMach;
      uniform float uEnergy;
      uniform sampler2D uFluidScalar;
      uniform sampler2D uFluidNormal;
      uniform sampler2D uAudioSpectrumTex;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float rad = length(p);
        if (rad > 1.0) discard;

        // Concave aluminized parabolic mirror silver-platinum laboratory baseline
        float dish = 0.56 + 0.24 * (1.0 - rad * rad);
        vec3 baseMirror = vec3(0.22, 0.26, 0.34) * dish;

        // Sample live Navier-Stokes shear-layer density gradient (d(rho)/dy knife-edge Schlieren!)
        vec2 jetUv = clamp(vec2(vUv.x * 0.92 + 0.04, (vUv.y - 0.5) * 1.15 + 0.5), vec2(0.01), vec2(0.99));
        vec3 cfdN = texture2D(uFluidNormal, jetUv).xyz * 2.0 - 1.0;
        vec4 cfdS = texture2D(uFluidScalar, jetUv);

        // Crisp NASA Langley Prandtl-Pack oblique shockwave & expansion fan lattice inside supersonic jet
        float x = clamp((vUv.x - 0.02) / 0.92, 0.0, 1.0);
        float y = (vUv.y - 0.5) * 2.0;
        float beta = sqrt(max(0.25, uMach * uMach - 1.0));
        float waveK = 38.0 / max(1.0, beta * 0.62);
        float jetWidth = 0.16 + x * 0.16;
        float inJet = exp(-pow(y / jetWidth, 4.0)) * smoothstep(0.0, 0.06, x) * smoothstep(0.96, 0.66, x);

        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(x * 0.85 + 0.05, 0.02, 0.98), 0.5)).r;
        float obliqueA = sin(x * waveK - abs(y) * waveK * beta * 0.42 - uTime * 2.4);
        float obliqueB = cos(x * waveK * 0.5 + abs(y) * waveK * beta * 0.26);
        float knifeEdge = (obliqueA * 0.68 + obliqueB * 0.26) * inJet * (0.62 + spec * 0.48)
                        + cfdN.y * (0.58 + cfdS.b * 0.42) * smoothstep(0.46, 0.06, abs(y));

        // High-contrast silver-platinum Schlieren bright-crest / dark-trough knife-edge shadowgraphy
        vec3 brightWave = vec3(0.86, 0.94, 1.06) * max(0.0, knifeEdge) * 0.62;
        vec3 darkWave = vec3(0.14, 0.17, 0.24) * max(0.0, -knifeEdge) * 0.78;
        vec3 warmComp = vec3(0.72, 0.42, 0.16) * max(0.0, obliqueA) * inJet * (0.14 + uEnergy * 0.16);

        // Fine etched optical Schlieren mirror reticle + concentric calibration ticks
        float crossH = exp(-abs(y) * 220.0) * 0.16;
        float crossV = exp(-abs(p.x) * 220.0) * 0.16;
        float ringTick = exp(-abs(rad - 0.72) * 180.0) * 0.10;

        vec3 col = max(vec3(0.02), baseMirror + brightWave - darkWave + warmComp + vec3(0.36, 0.58, 0.78) * (crossH + crossV + ringTick));
        col *= smoothstep(1.0, 0.95, rad);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
}));
const mirrorDisc = new THREE.Mesh(track(new THREE.CircleGeometry(4.12, 72)), schlierenMirrorMat);
mirrorDisc.position.z = 0.04;
mirrorGroup.add(mirrorDisc);
const nozzleGroup = new THREE.Group();
nozzleGroup.position.set(-5.65, 3.9, 0.0);
scene.add(nozzleGroup);
const bellPts = [
new THREE.Vector2(1.42, -2.6),
new THREE.Vector2(1.38, -1.6),
new THREE.Vector2(1.02, -0.65),
new THREE.Vector2(0.72, 0.0),
new THREE.Vector2(0.88, 0.72),
new THREE.Vector2(1.08, 1.48),
new THREE.Vector2(0.98, 1.48),
new THREE.Vector2(0.68, 0.0),
];
const bellGeo = track(new THREE.LatheGeometry(bellPts, 44));
bellGeo.rotateZ(-Math.PI * 0.5);
const bellMesh = new THREE.Mesh(bellGeo, inconelMat);
nozzleGroup.add(bellMesh);
const shroudRing = new THREE.Mesh(track(new THREE.CylinderGeometry(1.12, 1.02, 0.85, 32, 1, true)), heatBluedMat);
shroudRing.rotation.z = -Math.PI * 0.5;
shroudRing.position.x = 1.05;
nozzleGroup.add(shroudRing);
for (const rx of [-1.8, -0.8, 0.05, 0.65]) {
const rad = rx < -0.5 ? 1.44 : rx < 0.3 ? 0.92 : 1.06;
const rib = new THREE.Mesh(track(new THREE.TorusGeometry(rad, 0.068, 12, 36)), brassActuatorMat);
rib.rotation.y = Math.PI * 0.5;
rib.position.x = rx;
nozzleGroup.add(rib);
}
const bulkhead = new THREE.Mesh(track(new THREE.BoxGeometry(1.6, 5.4, 3.8)), titaniumFrameMat);
bulkhead.position.set(-2.7, -1.2, 0);
const stanchion = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 3.9, 1.6)), titaniumFrameMat);
stanchion.position.set(-1.1, -1.95, 0);
nozzleGroup.add(bulkhead, stanchion);
const strutGeo = track(new THREE.CylinderGeometry(0.036, 0.036, 1.65, 10));
for (let i = 0; i < 8; i++) {
const a = (i / 8) * Math.PI * 2;
const strut = new THREE.Mesh(strutGeo, brassActuatorMat);
strut.rotation.z = Math.PI * 0.5 + 0.12;
strut.position.set(0.35, Math.cos(a) * 1.18, Math.sin(a) * 1.18);
nozzleGroup.add(strut);
}
const plumeLength = 9.1;
const plumeGeo = track(new THREE.CylinderGeometry(0.92, 0.84, plumeLength, 40, 48, true));
plumeGeo.rotateZ(-Math.PI * 0.5);
plumeGeo.translate(plumeLength * 0.5, 0, 0);
const plumeUniforms = {
uTime: { value: 0 },
uMach: { value: 3.2 },
uEnergy: { value: 0.48 },
uCentroid: { value: 0.5 },
uFluidScalar: { value: jetSolver.scalarTexture },
uAudioSpectrumTex: { value: library.noiseLut },
};
const plumeMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: false,
side: THREE.DoubleSide,
blending: THREE.AdditiveBlending,
uniforms: plumeUniforms,
vertexShader: `
      uniform float uTime;
      uniform float uMach;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldN;
      void main() {
        vUv = uv;
        float x = uv.y;
        float beta = sqrt(max(0.3, uMach * uMach - 1.0));
        float cellWave = sin(x * (28.0 / max(1.0, beta * 0.56)) - uTime * 3.5);
        vec3 p = position;
        float radialPinch = 1.0 + cellWave * 0.12 * exp(-x * 1.5);
        p.yz *= radialPinch;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vWorldN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uMach;
      uniform float uEnergy;
      uniform float uCentroid;
      uniform sampler2D uFluidScalar;
      uniform sampler2D uAudioSpectrumTex;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldN;
      void main() {
        vec3 N = normalize(vWorldN);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float coreAlign = pow(abs(dot(N, V)), 1.65);

        float x = vUv.y; // 0 at nozzle exit -> 1 at right rim of mirror
        float beta = sqrt(max(0.3, uMach * uMach - 1.0));
        float freq = 38.0 / max(1.1, beta * 0.60);

        vec4 cfd = texture2D(uFluidScalar, clamp(vec2(x * 0.92 + 0.04, 0.5 + (vWorldPos.y - 3.9) * 0.25), vec2(0.01), vec2(0.99)));
        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(x * 0.8 + 0.05, 0.02, 0.98), 0.5)).r;

        // Crisp ionized blue-violet shock cone + tight golden Mach compression disks (zero circular blobs!)
        float diamondPhase = 0.5 + 0.5 * cos(x * freq - 0.4);
        float diamond = pow(diamondPhase, 5.4) * exp(-x * 1.65);
        float outerPlasma = exp(-x * 2.15) * (0.24 + cfd.r * 0.18 + spec * 0.20);

        vec3 afterburnerAmber = vec3(1.32, 0.62, 0.16);
        vec3 ionizedBlue = vec3(0.34, 0.72, 1.56);
        vec3 coreWhiteGold = vec3(1.48, 1.18, 0.74);

        vec3 col = mix(ionizedBlue, afterburnerAmber, smoothstep(0.28, 0.88, diamond + (1.0 - uCentroid) * 0.25)) * outerPlasma
                 + mix(afterburnerAmber, coreWhiteGold, pow(diamond, 1.8)) * diamond * (0.76 + uEnergy * 0.48 + spec * 0.30);

        float tailFade = smoothstep(0.98, 0.64, x) * smoothstep(0.0, 0.04, x);
        float alpha = clamp((outerPlasma * 0.44 + diamond * 0.72) * coreAlign * tailFade, 0.0, 0.72);
        gl_FragColor = vec4(col * coreAlign * tailFade, alpha);
      }
    `,
}));
const plumeMesh = new THREE.Mesh(plumeGeo, plumeMat);
plumeMesh.position.set(-4.18, 3.9, 0.0);
scene.add(plumeMesh);
const DIAMOND_COUNT = 6;
const diamondGeo = track(new THREE.OctahedronGeometry(0.46, 0));
diamondGeo.scale(1.52, 0.36, 0.36);
const diamondMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
uniforms: {
uEnergy: { value: 0.48 },
uCentroid: { value: 0.5 },
},
vertexShader: `
      attribute float aDecay;
      varying float vDecay;
      varying vec3 vWorldN;
      varying vec3 vWorldPos;
      void main() {
        vDecay = aDecay;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uEnergy;
      uniform float uCentroid;
      varying float vDecay;
      varying vec3 vWorldN;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(vWorldN);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float core = pow(abs(dot(N, V)), 1.35);
        float edge = pow(1.0 - abs(dot(N, V)), 1.8);
        vec3 col = mix(vec3(1.38, 0.76, 0.24), vec3(0.54, 0.96, 1.62), edge * 0.65 + uCentroid * 0.35);
        float amp = vDecay * (core * 0.75 + edge * 0.42) * (0.48 + uEnergy * 0.36);
        gl_FragColor = vec4(col * amp * 1.05, clamp(amp, 0.0, 0.68));
      }
    `,
}));
const dDecayArr = new Float32Array(DIAMOND_COUNT);
for (let i = 0; i < DIAMOND_COUNT; i++) dDecayArr[i] = Math.exp(-i * 0.30);
diamondGeo.setAttribute('aDecay', new THREE.InstancedBufferAttribute(dDecayArr, 1));
const diamondInst = new THREE.InstancedMesh(diamondGeo, diamondMat, DIAMOND_COUNT);
diamondInst.frustumCulled = false;
scene.add(diamondInst);
const crtBeam = options.renderer
? track(new CrtBeamEngine(options.renderer, {
phosphor: 'P11',
traceMode: TRACE_MODES.DUAL_TRACE,
fboSize: 512,
segments: 256,
gain: 1.14,
}))
: null;
const consoleGroup = new THREE.Group();
consoleGroup.position.set(4.55, 1.48, 2.35);
consoleGroup.rotation.y = -0.38;
consoleGroup.scale.setScalar(0.82);
scene.add(consoleGroup);
const crtPedestal = new THREE.Mesh(track(new THREE.BoxGeometry(1.72, 1.10, 0.80)), titaniumFrameMat);
crtPedestal.position.set(0, -1.25, -0.04);
const crtChassis = new THREE.Mesh(track(new THREE.BoxGeometry(2.34, 1.50, 1.08)), titaniumFrameMat);
const crtBezel = new THREE.Mesh(track(new THREE.BoxGeometry(2.08, 1.22, 0.12)), brassActuatorMat);
crtBezel.position.set(0, 0.04, 0.52);
const crtScreenMat = track(new THREE.MeshBasicMaterial({
map: crtBeam ? crtBeam.texture : library.cloudSpriteA,
color: new THREE.Color(1.06, 1.18, 1.38),
}));
const crtScreen = new THREE.Mesh(track(new THREE.PlaneGeometry(1.90, 1.04)), crtScreenMat);
crtScreen.position.set(0, 0.04, 0.59);
consoleGroup.add(crtPedestal, crtChassis, crtBezel, crtScreen);
const lookTarget = new THREE.Vector3(0.45, 3.65, -0.4);
let lastBass = 0.48;
let lastMid = 0.36;
let lastHigh = 0.28;
let lastGain = 1.0;
return {
id: 'schlieren-mach',
scaleTier: SCALE_TIERS.TIER_2_FLUID,
vFovDeg: 44,
exposure: 0.96,
chromatic: 0.0010,
vignette: 0.26,
grain: 0.014,
bloom: { strength: 0.30, radius: 0.26, threshold: 1.44 },
cameraConfig: { baseDist: 14.5, heroHalfWidth: 8.4, margin: 1.12, minFactor: 0.88, maxFactor: 1.46 },
getFluidTelemetry: () => jetSolver.getTelemetry(),
getFluidDebugTexture: () => jetSolver.velocityTexture,
getBeamTexture: () => (crtBeam ? crtBeam.texture : null),
getSceneMetrics: () => ({
heroType: 'schlieren-mach-diamonds',
shockDiamondCount: DIAMOND_COUNT,
usesFluidSolver: true,
usesPlanarReflection: true,
usesCrtBeamEngine: Boolean(crtBeam),
usesVolumetricStrata: true,
usesDiegeticEq: true,
beamTelemetry: crtBeam ? crtBeam.getTelemetry() : null,
}),
warmup(ren, steps = 48, audioData = null, opts = {}) {
if (!ren) return;
jetSolver.syncBudget(ren, { aspect: 1.8, qualityTier: opts.qualityTier ?? 0, isSoftwareGl: Boolean(opts.isSoftwareGl) });
jetSolver.warmup(ren, Math.max(36, steps), (_s, _i, _tot, t) => {
configureJetFluids(t + 1.0, audioData?.bass ?? 0.5, audioData?.mid ?? 0.4, audioData?.high ?? 0.3, 1.0);
}, 1 / 60);
schlierenUniforms.uFluidScalar.value = jetSolver.scalarTexture;
schlierenUniforms.uFluidNormal.value = jetSolver.normalTexture;
plumeUniforms.uFluidScalar.value = jetSolver.scalarTexture;
if (crtBeam && opts.audioTextures?.scopeWaveTex) {
crtBeam.warmup(ren, 32, {
scopeWaveTex: opts.audioTextures.scopeWaveTex,
uploadAudioStep: opts.uploadAudioStep,
audioData,
decayMul: 1.0,
});
}
},
preRender(ren, cam, { qualityTier = 0, isSoftwareGl = false, dt = 1 / 60, time = 0, audioTextures, ballistics, phosphorDecayMul = 1.0 } = {}) {
const rebuilt = jetSolver.syncBudget(ren, { aspect: 1.8, qualityTier, isSoftwareGl });
if (rebuilt) {
jetSolver.warmup(ren, isSoftwareGl ? 32 : 48, (_s, _i, _tot, t) => {
configureJetFluids(t + 1.0, Math.max(0.45, lastBass), Math.max(0.35, lastMid), Math.max(0.25, lastHigh), lastGain);
}, 1 / 60);
}
jetSolver.step(ren, dt, time);
schlierenUniforms.uFluidScalar.value = jetSolver.scalarTexture;
schlierenUniforms.uFluidNormal.value = jetSolver.normalTexture;
plumeUniforms.uFluidScalar.value = jetSolver.scalarTexture;
if (crtBeam && audioTextures?.scopeWaveTex) {
crtBeam.step(ren, {
scopeWaveTex: audioTextures.scopeWaveTex,
dt,
time,
energy: ballistics?.energy ?? 0.48,
flux: ballistics?.spectralFlux ?? 0.16,
idleBlend: ballistics?.idleBlend ?? 0.0,
decayMul: phosphorDecayMul,
sweepPhase: time,
});
crtScreenMat.map = crtBeam.texture;
}
planarRefl.render(ren, scene, cam, floorMesh, { qualityTier, isSoftwareGl });
},
update({ ballistics: b, camera, yaw, pitch, aspect, audioTextures, stageRig = 0, ballisticsMode = 'precision' }) {
lastBass = b.bass;
lastMid = b.mid;
lastHigh = b.high;
lastGain = ballisticsMode === 'fast' ? 1.15 : ballisticsMode === 'smooth' ? 0.80 : 1.0;
configureJetFluids(b.simTime, b.bass, b.mid, b.high, lastGain);
const mach = 2.85 + b.bass * 0.85 + b.energy * 0.30;
const cellSpacing = 1.24 + (mach - 2.85) * 0.16;
for (let i = 0; i < DIAMOND_COUNT; i++) {
const x = -3.35 + i * cellSpacing;
const sc = (1.0 - i * 0.115) * (0.90 + b.energy * 0.14);
_vecA.set(x, 3.9, 0.0);
_quatA.identity();
_scaleV.set(sc * (1.0 + b.bass * 0.16), sc, sc);
_mat4.compose(_vecA, _quatA, _scaleV);
diamondInst.setMatrixAt(i, _mat4);
}
diamondInst.instanceMatrix.needsUpdate = true;
schlierenUniforms.uTime.value = b.simTime;
schlierenUniforms.uMach.value = mach;
schlierenUniforms.uEnergy.value = b.energy;
plumeUniforms.uTime.value = b.simTime;
plumeUniforms.uMach.value = mach;
plumeUniforms.uEnergy.value = b.energy;
plumeUniforms.uCentroid.value = b.spectralCentroid ?? 0.5;
diamondMat.uniforms.uEnergy.value = b.energy;
diamondMat.uniforms.uCentroid.value = b.spectralCentroid ?? 0.5;
if (audioTextures?.spectrumTex) {
schlierenUniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
plumeUniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
}
if (stageRig === 1) {
hemiLight.intensity = 0.44;
labKey.intensity = 2.25;
} else if (stageRig === 2) {
labKey.color.setHex(0x60a5fa);
} else if (stageRig === 3) {
hemiLight.intensity = 0.14;
labKey.intensity = 0.50;
} else {
labKey.color.setHex(0xd8e8ff);
hemiLight.intensity = 0.82;
labKey.intensity = 1.85;
}
afterburnerPt.intensity = 9.5 + b.bass * 7.5 + b.coreFlash * 4.5;
diamondBluePt.intensity = 8.5 + b.high * 7.5;
cellHaze.uniforms.uTime.value = b.simTime;
cellHaze.uniforms.uAudioEnergy.value = b.energy;
cellHaze.uniforms.uHighShimmer.value = b.high;
benchPack.uniforms.uTime.value = b.simTime;
benchPack.uniforms.uAudioEnergy.value = b.energy;
const framing = computeBatch6CameraFraming(aspect, {
heroHalfWidth: 8.6,
heroHalfHeight: 4.8,
vFovDeg: 44,
minDist: 13.2,
maxDist: 20.6,
});
const camYaw = Math.sin(b.slowTime * 0.15) * 0.10 + yaw * 0.38;
const camElev = 3.85 + Math.sin(b.slowTime * 0.10) * 0.28 + pitch * 2.2;
camera.position.set(
0.45 + Math.sin(camYaw) * framing.distance,
camElev,
Math.cos(camYaw) * framing.distance
);
camera.lookAt(lookTarget);
return {
heatShimmer: 0.0,
shockStrength: 0.0,
schlierenStrength: 0.0022 + b.energy * 0.0018,
schlierenAxisY: 0.52,
};
},
dispose() {
disposables.forEach((d) => d.dispose?.());
},
};
}
function buildStarlingMurmurationScene(scene, library, options = {}) {
const disposables = [];
const track = (obj) => { disposables.push(obj); return obj; };
const hdrFloatSupported = options.hdrFloatSupported !== false;
scene.background = new THREE.Color(0x161224);
scene.fog = new THREE.FogExp2(0x1d172a, 0.0082);
scene.environment = library.envRT.texture;
const sky = track(createAtmosphereSky({
preset: 'alpenglow',
sunElevationDeg: 4.2,
sunAzimuthDeg: 180,
turbidity: 4.2,
rayleigh: 1.9,
mieCoefficient: 0.011,
exposure: 0.72,
}));
scene.add(sky.mesh);
const hemiLight = new THREE.HemisphereLight(0x6d5ca0, 0x261a14, 0.82);
scene.add(hemiLight);
const sunKey = new THREE.DirectionalLight(0xffa452, 2.25);
sunKey.position.set(0.0, 6.5, -45.0);
scene.add(sunKey);
const planarRefl = track(createPlanarReflection({
yLevel: 0.0,
hdrFloatSupported,
clipBias: 0.01,
}));
const estuaryPack = createWetSurfaceMaterial({
reflectionTexture: planarRefl.texture,
textureMatrix: planarRefl.textureMatrix,
normalMap: library.desertSand.normalMap,
roughnessMap: library.desertSand.roughnessMap,
mode: 'glacial-water',
rippleIntensity: 0.24,
reflectStrength: 1.15,
roughnessScale: 0.12,
distortion: 0.011,
baseColor: new THREE.Color(0x110e1c),
fogColor: new THREE.Color(0x2a1f34),
fogDensity: 0.0075,
accentLightPos: new THREE.Vector3(0.0, 5.5, -40.0),
accentLightColor: new THREE.Color(0xff9c4a),
secondLightColor: new THREE.Color(0x6e569c),
});
track(estuaryPack.material);
const waterGeo = track(new THREE.PlaneGeometry(240, 180, 1, 1));
waterGeo.rotateX(-Math.PI * 0.5);
const waterMesh = new THREE.Mesh(waterGeo, estuaryPack.material);
waterMesh.position.set(0, 0, -32);
scene.add(waterMesh);
const duskMist = track(createVolumetricStrataLayer({
type: 'valley-clouds',
noise3D: library.noise3D,
blueNoise: library.blueNoise,
center: [0, 2.0, -34.0],
size: [98, 5.5, 22],
density: 0.22,
steps: 18,
colorA: new THREE.Color(0x524276),
colorB: new THREE.Color(0xffa45c),
}));
scene.add(duskMist.mesh);
const ridgeMat = track(new THREE.MeshStandardMaterial({
color: 0x1c1728,
roughness: 0.94,
metalness: 0.02,
}));
const reedMat = track(new THREE.MeshStandardMaterial({
color: 0x0b0a12,
roughness: 0.92,
metalness: 0.02,
}));
const ridgeGeo = track(new THREE.PlaneGeometry(260, 14, 160, 10));
const rPos = ridgeGeo.attributes.position;
for (let i = 0; i < rPos.count; i++) {
const x = rPos.getX(i);
const y = rPos.getY(i);
const top = Math.max(0, (y + 7) / 14);
const hill = Math.sin(x * 0.038 + 0.7) * 1.9 + Math.cos(x * 0.088) * 0.95 + Math.sin(x * 0.19) * 0.35;
const valleyDip = 1.0 - 0.62 * Math.exp(-Math.pow(x / 40.0, 2.0));
rPos.setY(i, y + (2.6 + hill) * top * valleyDip - 4.2);
}
ridgeGeo.computeVertexNormals();
const ridgeMesh = new THREE.Mesh(ridgeGeo, ridgeMat);
ridgeMesh.position.set(0, 0.85, -82.0);
scene.add(ridgeMesh);
const bankGeo = track(new THREE.CylinderGeometry(8.5, 11.0, 0.65, 24));
const leftBank = new THREE.Mesh(bankGeo, reedMat);
leftBank.scale.set(1.5, 1.0, 0.68);
leftBank.position.set(-17.8, -0.04, -5.8);
const rightBank = new THREE.Mesh(bankGeo, reedMat);
rightBank.scale.set(1.5, 1.0, 0.68);
rightBank.position.set(17.8, -0.04, -6.2);
scene.add(leftBank, rightBank);
const REED_COUNT = 240;
const reedGeo = track(new THREE.CylinderGeometry(0.012, 0.036, 2.3, 5));
reedGeo.translate(0, 1.15, 0);
const reedInst = new THREE.InstancedMesh(reedGeo, reedMat, REED_COUNT);
const reedRand = mulberry32(60401);
for (let i = 0; i < REED_COUNT; i++) {
const side = i < REED_COUNT / 2 ? -1 : 1;
const rx = side * (8.8 + reedRand() * 14.5);
const rz = -10.5 + reedRand() * 10.0;
const h = 0.75 + reedRand() * 1.25;
_vecA.set(rx, -0.05, rz);
_quatA.setFromAxisAngle(_vecB.set(0, 0, 1), (reedRand() - 0.5) * 0.28);
_scaleV.set(1, h, 1);
_mat4.compose(_vecA, _quatA, _scaleV);
reedInst.setMatrixAt(i, _mat4);
}
reedInst.instanceMatrix.needsUpdate = true;
scene.add(reedInst);
const BIRD_COUNT = 4200;
const birdVerts = new Float32Array([
0.0, 0.02, 0.16, 0.0, 0.0, -0.10, -0.46, 0.04, -0.06,
0.0, 0.02, 0.16, 0.46, 0.04, -0.06, 0.0, 0.0, -0.10,
-0.06, 0.0, -0.10, 0.06, 0.0, -0.10, 0.0, 0.05, 0.24,
-0.11, -0.01, -0.28, 0.11, -0.01, -0.28, 0.0, 0.01, -0.06,
]);
const birdGeo = track(new THREE.BufferGeometry());
birdGeo.setAttribute('position', new THREE.BufferAttribute(birdVerts, 3));
birdGeo.computeVertexNormals();
const bRand = mulberry32(60499);
const aBirdSeed = new Float32Array(BIRD_COUNT * 4);
const aBirdOffset = new Float32Array(BIRD_COUNT * 3);
for (let i = 0; i < BIRD_COUNT; i++) {
const strand = i % 3;
const u = ((i * 0.61803398875) % 1.0) * Math.PI * 2.0;
const sp = (bRand() - 0.5) * 2.0;
aBirdSeed[i * 4] = u;
aBirdSeed[i * 4 + 1] = sp;
aBirdSeed[i * 4 + 2] = strand;
aBirdSeed[i * 4 + 3] = 7.5 + bRand() * 4.5;
const ang = bRand() * Math.PI * 2.0;
const rad = Math.pow(bRand(), 0.55);
aBirdOffset[i * 3] = Math.cos(ang) * rad;
aBirdOffset[i * 3 + 1] = Math.sin(ang) * rad;
aBirdOffset[i * 3 + 2] = (bRand() - 0.5) * 2.0;
}
birdGeo.setAttribute('aBirdSeed', new THREE.InstancedBufferAttribute(aBirdSeed, 4));
birdGeo.setAttribute('aBirdOffset', new THREE.InstancedBufferAttribute(aBirdOffset, 3));
const birdUniforms = {
uTime: { value: 0 },
uSlowTime: { value: 0 },
uEnergy: { value: 0.45 },
uBass: { value: 0.4 },
uFlux: { value: 0.2 },
uAudioSpectrumTex: { value: library.noiseLut },
uSunDir: { value: new THREE.Vector3(0.0, 0.14, -1.0).normalize() },
};
const birdMat = track(new THREE.ShaderMaterial({
side: THREE.DoubleSide,
uniforms: birdUniforms,
vertexShader: `
      attribute vec4 aBirdSeed;
      attribute vec3 aBirdOffset;
      uniform float uTime;
      uniform float uSlowTime;
      uniform float uEnergy;
      uniform float uBass;
      uniform float uFlux;
      uniform sampler2D uAudioSpectrumTex;
      varying float vRim;
      varying float vDensity;
      varying float vWing;

      vec3 evalRibbon(float sPhase, float u, float strand, float t, float spec) {
        float x = sin(sPhase) * 14.5 + sin(sPhase * 2.0 + t * 0.34) * 3.6 + cos(strand * 2.1 + t * 0.22) * 2.4;
        float y = 9.4 + cos(sPhase * 1.5 - t * 0.28) * 2.8 + sin(u * 3.0 + t * 0.85) * (0.85 + spec * 1.35);
        float z = -17.5 + cos(sPhase) * 6.8 + sin(sPhase * 2.0 - t * 0.24) * 3.0;
        return vec3(x, y, z);
      }

      void main() {
        float u = aBirdSeed.x;
        float strand = aBirdSeed.z;
        float wingFreq = aBirdSeed.w;

        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(fract(u / 6.28318), 0.03, 0.97), 0.5)).r;
        float sPhase = u + uSlowTime * (0.58 + uEnergy * 0.24) + strand * 2.094;

        vec3 p0 = evalRibbon(sPhase, u, strand, uSlowTime, spec);
        vec3 p1 = evalRibbon(sPhase + 0.04, u + 0.02, strand, uSlowTime, spec);
        vec3 fwd = normalize(p1 - p0 + vec3(0.0001, 0.0, 0.0));
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
        vec3 up = cross(fwd, right);

        // Sweeping ribbon cross-section density wave (pinches & flares organically like real starling flocks!)
        float wavePinch = 0.58 + 0.88 * pow(0.5 + 0.5 * sin(u * 2.0 - uSlowTime * 1.15 + strand * 1.4), 1.5);
        float ribbonW = (1.85 + uBass * 0.65) * wavePinch;
        float ribbonH = (1.15 + uEnergy * 0.45) * wavePinch;
        vec3 center = p0
          + right * (aBirdOffset.x * ribbonW)
          + up * (aBirdOffset.y * ribbonH)
          + fwd * (aBirdOffset.z * 0.85);

        // Sleek natural starling scale + articulated wingbeat flapping
        vec3 lp = position * (0.31 + 0.14 * fract(u * 13.7));
        float wingSpan = abs(position.x);
        float flap = sin(uTime * wingFreq + u * 9.0 + uFlux * 4.0) * 0.26;
        lp.y += wingSpan * flap;
        vWing = wingSpan;

        vec3 worldPos = center + right * lp.x + up * lp.y + fwd * lp.z;
        vec3 toSun = normalize(vec3(0.28, 0.14, -1.0));
        vec3 V = normalize(cameraPosition - worldPos);
        // Subtle directional warm backlight glint strictly on wingtips catching low sunset sun
        vRim = pow(max(0.0, dot(-V, toSun)), 4.0) * smoothstep(0.18, 0.46, wingSpan);
        vDensity = 1.0 - clamp(wavePinch * 0.5, 0.0, 0.8);

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
fragmentShader: `
      precision highp float;
      varying float vRim;
      varying float vDensity;
      varying float vWing;
      void main() {
        // High-contrast inky obsidian-indigo starling silhouettes against glowing sunset sky, with crisp hairline gold rim!
        vec3 plumage = mix(vec3(0.012, 0.012, 0.022), vec3(0.032, 0.028, 0.048), vDensity);
        vec3 sunsetRim = vec3(0.95, 0.48, 0.18) * vRim * (0.45 + vWing * 0.85);
        gl_FragColor = vec4(plumage + sunsetRim, 1.0);
      }
    `,
}));
const birdInst = new THREE.InstancedMesh(birdGeo, birdMat, BIRD_COUNT);
const identM = new THREE.Matrix4();
for (let i = 0; i < BIRD_COUNT; i++) birdInst.setMatrixAt(i, identM);
birdInst.instanceMatrix.needsUpdate = true;
birdInst.frustumCulled = false;
scene.add(birdInst);
const lookTarget = new THREE.Vector3(0.0, 6.4, -17.5);
return {
id: 'starling-murmuration',
scaleTier: SCALE_TIERS.TIER_2_FLUID,
vFovDeg: 46,
exposure: 0.96,
chromatic: 0.0009,
vignette: 0.26,
grain: 0.014,
bloom: { strength: 0.24, radius: 0.26, threshold: 1.48 },
cameraConfig: { baseDist: 16.5, heroHalfWidth: 11.5, margin: 1.10, minFactor: 0.88, maxFactor: 1.45 },
getSceneMetrics: () => ({
heroType: 'starling-murmuration-flock',
birdCount: BIRD_COUNT,
usesAtmosphereSky: true,
usesPlanarReflection: true,
usesVolumetricStrata: true,
usesDiegeticEq: true,
}),
preRender(ren, cam, { qualityTier = 0, isSoftwareGl = false } = {}) {
planarRefl.render(ren, scene, cam, waterMesh, { qualityTier, isSoftwareGl });
},
update({ ballistics: b, camera, yaw, pitch, aspect, audioTextures, stageRig = 0 }) {
birdUniforms.uTime.value = b.simTime;
birdUniforms.uSlowTime.value = b.slowTime;
birdUniforms.uEnergy.value = b.energy;
birdUniforms.uBass.value = b.bass;
birdUniforms.uFlux.value = b.spectralFlux ?? 0.2;
if (audioTextures?.spectrumTex) birdUniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
if (stageRig === 1) {
sunKey.intensity = 2.85;
hemiLight.intensity = 0.56;
} else if (stageRig === 2) {
sunKey.color.setHex(0xff6b8b);
} else if (stageRig === 3) {
sunKey.intensity = 1.05;
hemiLight.intensity = 0.26;
} else {
sunKey.color.setHex(0xffa452);
sunKey.intensity = 2.25;
hemiLight.intensity = 0.82;
}
sky.uniforms.uTime.value = b.simTime;
sky.uniforms.uAudioGlow.value = b.bass * 0.45;
duskMist.uniforms.uTime.value = b.simTime;
duskMist.uniforms.uAudioEnergy.value = b.energy;
duskMist.uniforms.uHighShimmer.value = b.high;
estuaryPack.uniforms.uTime.value = b.simTime;
estuaryPack.uniforms.uAudioEnergy.value = b.energy;
const framing = computeBatch6CameraFraming(aspect, {
heroHalfWidth: 11.0,
heroHalfHeight: 5.8,
vFovDeg: 46,
minDist: 14.0,
maxDist: 22.5,
});
const camYaw = Math.sin(b.slowTime * 0.12) * 0.12 + yaw * 0.36;
const camElev = 3.25 + Math.sin(b.slowTime * 0.09) * 0.28 + pitch * 2.0;
camera.position.set(
Math.sin(camYaw) * framing.distance,
camElev,
-14.5 + Math.cos(camYaw) * framing.distance
);
camera.lookAt(lookTarget);
projectCrepuscularSource(_vecA.set(0.0, 0.08, -1.0), camera, _godRayProj);
return {
heatShimmer: 0.0,
shockStrength: 0.0,
godRayX: _godRayProj.x,
godRayY: _godRayProj.y,
godRayStrength: _godRayProj.visibility * (0.14 + b.bass * 0.10),
godRayColor: 0xffae62,
godRayDecay: 0.90,
};
},
dispose() {
disposables.forEach((d) => d.dispose?.());
},
};
}
function buildBrutalistSanctuaryScene(scene, library, options = {}) {
const disposables = [];
const track = (obj) => { disposables.push(obj); return obj; };
const hdrFloatSupported = options.hdrFloatSupported !== false;
scene.background = new THREE.Color(0x06080d);
scene.fog = new THREE.FogExp2(0x080a10, 0.016);
scene.environment = library.envRT.texture;
const sky = track(createAtmosphereSky({
preset: 'alpenglow',
sunElevationDeg: 14.0,
sunAzimuthDeg: 215,
turbidity: 3.4,
rayleigh: 1.4,
mieCoefficient: 0.012,
exposure: 1.12,
sunIntensity: 2.2,
}));
scene.add(sky.mesh);
const hemiLight = new THREE.HemisphereLight(0x6c84aa, 0x3b2d1f, 0.94);
scene.add(hemiLight);
const sunRake = new THREE.DirectionalLight(0xffc272, 2.85);
sunRake.position.set(-14.0, 22.0, -6.0);
scene.add(sunRake);
const warmBounceL = new THREE.PointLight(0xffaa4c, 22.0, 30.0, 1.45);
warmBounceL.position.set(1.2, 4.4, -2.5);
scene.add(warmBounceL);
const warmBounceR = new THREE.PointLight(0xffb862, 18.0, 28.0, 1.45);
warmBounceR.position.set(2.2, 3.8, -11.5);
scene.add(warmBounceR);
const planarRefl = track(createPlanarReflection({
yLevel: 0.0,
hdrFloatSupported,
clipBias: 0.01,
}));
const basinPack = createWetSurfaceMaterial({
reflectionTexture: planarRefl.texture,
textureMatrix: planarRefl.textureMatrix,
normalMap: library.brutalistConcrete.normalMap,
roughnessMap: library.brutalistConcrete.roughnessMap,
mode: 'glacial-water',
rippleIntensity: 0.02,
reflectStrength: 0.96,
roughnessScale: 0.12,
distortion: 0.0025,
baseColor: new THREE.Color(0x06080e),
fogColor: new THREE.Color(0x090b12),
fogDensity: 0.013,
accentLightPos: new THREE.Vector3(0.0, 8.0, -6.0),
accentLightColor: new THREE.Color(0xffbe68),
secondLightColor: new THREE.Color(0x526e98),
});
track(basinPack.material);
const basinGeo = track(new THREE.PlaneGeometry(66, 76, 1, 1));
basinGeo.rotateX(-Math.PI * 0.5);
const basinMesh = new THREE.Mesh(basinGeo, basinPack.material);
basinMesh.position.set(0, 0, -6.0);
scene.add(basinMesh);
const sanctuaryMist = track(createVolumetricStrataLayer({
type: 'street-fog',
noise3D: library.noise3D,
blueNoise: library.blueNoise,
center: [0, 2.8, -12.0],
size: [32, 9, 14],
density: 0.22,
steps: 18,
colorA: new THREE.Color(0x364b6e),
colorB: new THREE.Color(0xdc9448),
}));
scene.add(sanctuaryMist.mesh);
const concreteWallMat = track(new THREE.MeshStandardMaterial({
color: 0x6f6c68,
map: library.brutalistConcrete.map,
normalMap: library.brutalistConcrete.normalMap,
normalScale: new THREE.Vector2(1.55, 1.55),
roughnessMap: library.brutalistConcrete.roughnessMap,
roughness: 0.86,
metalness: 0.03,
}));
const darkConcreteMat = track(new THREE.MeshStandardMaterial({
color: 0x464850,
map: library.brutalistConcrete.map,
normalMap: library.brutalistConcrete.normalMap,
normalScale: new THREE.Vector2(1.35, 1.35),
roughnessMap: library.brutalistConcrete.roughnessMap,
roughness: 0.88,
metalness: 0.04,
}));
const walkwayGeo = track(new THREE.BoxGeometry(8.5, 0.44, 34.0));
const walkL = new THREE.Mesh(walkwayGeo, darkConcreteMat);
walkL.position.set(-7.6, 0.22, -6.0);
const walkR = new THREE.Mesh(walkwayGeo, darkConcreteMat);
walkR.position.set(7.6, 0.22, -6.0);
scene.add(walkL, walkR);
const buttressGeo = track(new THREE.BoxGeometry(1.75, 13.8, 2.15));
const beamGeo = track(new THREE.BoxGeometry(22.0, 1.45, 1.85));
for (let i = 0; i < 7; i++) {
const z = 4.5 - i * 4.2;
const bL = new THREE.Mesh(buttressGeo, concreteWallMat);
bL.position.set(-8.6, 6.9, z);
bL.rotation.z = -0.055;
const bR = new THREE.Mesh(buttressGeo, concreteWallMat);
bR.position.set(8.6, 6.9, z);
bR.rotation.z = 0.055;
scene.add(bL, bR);
const roofBeam = new THREE.Mesh(beamGeo, darkConcreteMat);
roofBeam.position.set(0, 12.8, z);
scene.add(roofBeam);
}
const rearL = new THREE.Mesh(track(new THREE.BoxGeometry(9.6, 15.0, 2.2)), concreteWallMat);
rearL.position.set(-5.7, 7.5, -22.5);
const rearR = new THREE.Mesh(track(new THREE.BoxGeometry(9.6, 15.0, 2.2)), concreteWallMat);
rearR.position.set(5.7, 7.5, -22.5);
const rearLintel = new THREE.Mesh(track(new THREE.BoxGeometry(3.2, 3.0, 2.2)), concreteWallMat);
rearLintel.position.set(0.0, 13.5, -22.5);
const altarSlab = new THREE.Mesh(track(new THREE.BoxGeometry(3.8, 0.62, 2.2)), darkConcreteMat);
altarSlab.position.set(0.0, 0.31, -13.5);
scene.add(rearL, rearR, rearLintel, altarSlab);
const outerWallGeo = track(new THREE.BoxGeometry(1.6, 15.0, 38.0));
const outerL = new THREE.Mesh(outerWallGeo, darkConcreteMat);
outerL.position.set(-14.5, 7.5, -6.0);
const outerR = new THREE.Mesh(outerWallGeo, darkConcreteMat);
outerR.position.set(14.5, 7.5, -6.0);
scene.add(outerL, outerR);
const SHAFT_COUNT = 7;
const shaftGeo = track(new THREE.PlaneGeometry(2.35, 17.8, 1, 1));
const aShaftIdx = new Float32Array(SHAFT_COUNT);
for (let i = 0; i < SHAFT_COUNT; i++) aShaftIdx[i] = i / (SHAFT_COUNT - 1);
shaftGeo.setAttribute('aShaftIdx', new THREE.InstancedBufferAttribute(aShaftIdx, 1));
const shaftUniforms = {
uTime: { value: 0 },
uEnergy: { value: 0.45 },
uBass: { value: 0.40 },
uAudioSpectrumTex: { value: library.noiseLut },
uNoiseLut: { value: library.noiseLut },
};
const shaftMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: false,
side: THREE.DoubleSide,
blending: THREE.AdditiveBlending,
uniforms: shaftUniforms,
vertexShader: `
      attribute float aShaftIdx;
      varying vec2 vUv;
      varying float vIdx;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vIdx = aShaftIdx;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uBass;
      uniform sampler2D uAudioSpectrumTex;
      uniform sampler2D uNoiseLut;
      varying vec2 vUv;
      varying float vIdx;
      varying vec3 vWorldPos;
      void main() {
        float xNorm = abs(vUv.x - 0.5) * 2.0;
        float core = exp(-xNorm * xNorm * 5.2);
        float verticalFade = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.12, vUv.y);

        vec2 dustUv = vec2(vUv.x * 1.4 + vIdx * 0.37, vUv.y * 1.8 - uTime * 0.04);
        float wisp = 0.72 + 0.42 * texture2D(uNoiseLut, dustUv).r;
        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(vIdx * 0.82 + 0.06, 0.02, 0.98), 0.5)).r;

        // Warm 3300K sandstone-gold crepuscular shafts with luminous upper aperture highlight
        vec3 goldTop = vec3(1.58, 1.10, 0.56);
        vec3 amberBase = vec3(1.08, 0.62, 0.24);
        vec3 col = mix(amberBase, goldTop, pow(vUv.y, 0.85));

        float amp = core * verticalFade * wisp * (0.28 + spec * 0.34 + uBass * 0.14);
        gl_FragColor = vec4(col * amp * 1.24, clamp(amp, 0.0, 0.62));
      }
    `,
}));
const shaftInst = new THREE.InstancedMesh(shaftGeo, shaftMat, SHAFT_COUNT);
for (let i = 0; i < SHAFT_COUNT; i++) {
const z = 3.2 - i * 4.0;
const xOff = -0.35 + (i % 2) * 0.45;
_vecA.set(xOff, 6.8, z);
_quatA.setFromAxisAngle(_vecB.set(0, 0, 1), 0.44);
_scaleV.set(1.0, 1.0, 1.0);
_mat4.compose(_vecA, _quatA, _scaleV);
shaftInst.setMatrixAt(i, _mat4);
}
shaftInst.instanceMatrix.needsUpdate = true;
shaftInst.frustumCulled = false;
scene.add(shaftInst);
const poolGeo = track(new THREE.PlaneGeometry(3.6, 1.85, 1, 1));
poolGeo.rotateX(-Math.PI * 0.5);
poolGeo.setAttribute('aShaftIdx', new THREE.InstancedBufferAttribute(aShaftIdx, 1));
const poolMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
uniforms: shaftUniforms,
vertexShader: `
      attribute float aShaftIdx;
      varying vec2 vUv;
      varying float vIdx;
      void main() {
        vUv = uv;
        vIdx = aShaftIdx;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
fragmentShader: `
      precision highp float;
      uniform float uBass;
      uniform sampler2D uAudioSpectrumTex;
      varying vec2 vUv;
      varying float vIdx;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float glow = exp(-(p.x * p.x * 2.8 + p.y * p.y * 4.5));
        float spec = texture2D(uAudioSpectrumTex, vec2(clamp(vIdx * 0.82 + 0.06, 0.02, 0.98), 0.5)).r;
        vec3 col = vec3(1.85, 1.24, 0.56) * glow * (0.55 + spec * 0.65 + uBass * 0.25);
        gl_FragColor = vec4(col, clamp(glow * 0.72, 0.0, 0.78));
      }
    `,
}));
const poolInst = new THREE.InstancedMesh(poolGeo, poolMat, SHAFT_COUNT);
for (let i = 0; i < SHAFT_COUNT; i++) {
const z = 3.2 - i * 4.0;
const xStrike = 2.65 + (i % 2) * 0.45;
_vecA.set(xStrike, 0.46, z);
_quatA.identity();
_scaleV.set(1.0, 1.0, 1.0);
_mat4.compose(_vecA, _quatA, _scaleV);
poolInst.setMatrixAt(i, _mat4);
}
poolInst.instanceMatrix.needsUpdate = true;
poolInst.frustumCulled = false;
scene.add(poolInst);
const slitGlowMat = track(new THREE.MeshBasicMaterial({
color: new THREE.Color(1.65, 1.18, 0.82),
transparent: true,
opacity: 0.42,
blending: THREE.AdditiveBlending,
depthWrite: false,
}));
const slitGlow = new THREE.Mesh(track(new THREE.PlaneGeometry(1.78, 12.0)), slitGlowMat);
slitGlow.position.set(0.0, 6.2, -21.2);
scene.add(slitGlow);
const MOTE_COUNT = 6000;
const mRand = mulberry32(60505);
const mPos = new Float32Array(MOTE_COUNT * 3);
const mSeed = new Float32Array(MOTE_COUNT * 3);
for (let i = 0; i < MOTE_COUNT; i++) {
const shaftIdx = i % SHAFT_COUNT;
const zBase = 3.2 - shaftIdx * 4.0;
const y = 0.6 + mRand() * 11.2;
const xCenter = -0.35 + (shaftIdx % 2) * 0.45 - (y - 6.8) * Math.tan(0.44);
mPos[i * 3] = xCenter + (mRand() - 0.5) * 2.4;
mPos[i * 3 + 1] = y;
mPos[i * 3 + 2] = zBase + (mRand() - 0.5) * 1.4;
mSeed[i * 3] = mRand();
mSeed[i * 3 + 1] = mRand();
mSeed[i * 3 + 2] = 0.65 + mRand() * 1.15;
}
const moteGeo = track(new THREE.BufferGeometry());
moteGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
moteGeo.setAttribute('aSeed', new THREE.BufferAttribute(mSeed, 3));
const moteUniforms = {
uTime: { value: 0 },
uPixelRatio: { value: 1 },
uFlux: { value: 0.2 },
uEnergy: { value: 0.45 },
};
const moteMat = track(new THREE.ShaderMaterial({
transparent: true,
depthWrite: false,
blending: THREE.AdditiveBlending,
uniforms: moteUniforms,
vertexShader: `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uFlux;
      uniform float uEnergy;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.28 + aSeed.x * 16.0) * 0.28;
        p.y += cos(uTime * 0.22 + aSeed.y * 14.0) * 0.24;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float glint = pow(0.5 + 0.5 * sin(uTime * 1.8 + aSeed.x * 28.0), 2.4);
        vAlpha = (0.26 + glint * (0.64 + uFlux * 0.45 + uEnergy * 0.25));
        gl_PointSize = clamp((19.0 * aSeed.z * uPixelRatio) / max(1.5, -mv.z), 1.6, 8.8);
      }
    `,
fragmentShader: `
      precision highp float;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float core = exp(-d * d * 3.8);
        gl_FragColor = vec4(vec3(1.62, 1.22, 0.64) * core, core * vAlpha);
      }
    `,
}));
const moteCloud = new THREE.Points(moteGeo, moteMat);
moteCloud.layers.set(REFLECTION_EXCLUDE_LAYER);
scene.add(moteCloud);
const lookTarget = new THREE.Vector3(0.9, 4.4, -12.5);
return {
id: 'brutalist-sanctuary',
scaleTier: SCALE_TIERS.TIER_1_COSMIC,
vFovDeg: 46,
exposure: 1.04,
chromatic: 0.0009,
vignette: 0.24,
grain: 0.014,
bloom: { strength: 0.34, radius: 0.30, threshold: 1.10 },
cameraConfig: { baseDist: 16.5, heroHalfWidth: 9.8, margin: 1.12, minFactor: 0.88, maxFactor: 1.44 },
getSceneMetrics: () => ({
heroType: 'brutalist-light-sanctuary',
shaftCount: SHAFT_COUNT,
dustMoteCount: MOTE_COUNT,
usesAtmosphereSky: true,
usesPlanarReflection: true,
usesVolumetricStrata: true,
usesDiegeticEq: true,
}),
preRender(ren, cam, { qualityTier = 0, isSoftwareGl = false } = {}) {
planarRefl.render(ren, scene, cam, basinMesh, { qualityTier, isSoftwareGl });
},
update({ ballistics: b, camera, yaw, pitch, aspect, pixelRatio, audioTextures, stageRig = 0 }) {
shaftUniforms.uTime.value = b.simTime;
shaftUniforms.uEnergy.value = b.energy;
shaftUniforms.uBass.value = b.bass;
if (audioTextures?.spectrumTex) shaftUniforms.uAudioSpectrumTex.value = audioTextures.spectrumTex;
moteUniforms.uTime.value = b.simTime;
moteUniforms.uPixelRatio.value = pixelRatio || 1;
moteUniforms.uFlux.value = b.spectralFlux ?? 0.2;
moteUniforms.uEnergy.value = b.energy;
if (stageRig === 1) {
sunRake.intensity = 3.1;
hemiLight.intensity = 0.34;
} else if (stageRig === 2) {
sunRake.color.setHex(0x60a5fa);
} else if (stageRig === 3) {
sunRake.intensity = 1.1;
hemiLight.intensity = 0.14;
} else {
sunRake.color.setHex(0xffbe68);
sunRake.intensity = 2.85;
hemiLight.intensity = 0.94;
}
warmBounceL.intensity = 20.0 + b.bass * 14.0;
warmBounceR.intensity = 16.0 + b.mid * 12.0;
sky.uniforms.uTime.value = b.simTime;
sky.uniforms.uAudioGlow.value = b.bass * 0.40;
sanctuaryMist.uniforms.uTime.value = b.simTime;
sanctuaryMist.uniforms.uAudioEnergy.value = b.energy;
sanctuaryMist.uniforms.uHighShimmer.value = b.high;
basinPack.uniforms.uTime.value = b.simTime;
basinPack.uniforms.uAudioEnergy.value = b.energy;
const framing = computeBatch6CameraFraming(aspect, {
heroHalfWidth: 9.8,
heroHalfHeight: 5.4,
vFovDeg: 46,
minDist: 14.5,
maxDist: 22.0,
});
const camYaw = -0.17 + Math.sin(b.slowTime * 0.12) * 0.09 + yaw * 0.34;
const camElev = 3.65 + Math.sin(b.slowTime * 0.09) * 0.25 + pitch * 2.0;
camera.position.set(
Math.sin(camYaw) * framing.distance,
camElev,
-6.0 + Math.cos(camYaw) * framing.distance
);
camera.lookAt(lookTarget);
projectCrepuscularSource(_vecA.set(-0.22, 0.32, -1.0), camera, _godRayProj);
return {
heatShimmer: 0.0,
shockStrength: 0.0,
godRayX: _godRayProj.x,
godRayY: _godRayProj.y,
godRayStrength: _godRayProj.visibility * (0.14 + b.bass * 0.10),
godRayColor: 0xffc478,
godRayDecay: 0.90,
};
},
dispose() {
disposables.forEach((d) => d.dispose?.());
},
};
}

return { computeBlochSpinorState, computeFogMatrixScatter, computeMachDiamondField, computeMurmurationFlockState, computeBrutalistShaftIntensity, computeBatch6CameraFraming, buildFogMatrixScene, buildSchlierenMachScene, buildStarlingMurmurationScene, buildBrutalistSanctuaryScene };
})();

const { registerArchivedCinemaBuilders } = __mods['cinema-scenes.js'];
const cinCore = __mods['cinema-scenes-archive-core.js'];
const cinBatch1 = __mods['cinema-scenes-batch1.js'];
const cinFluid = __mods['cinema-scenes-fluid.js'];
const cinRebuilds = __mods['cinema-scenes-rebuilds.js'];
const cinBatch3 = __mods['cinema-scenes-batch3.js'];
const cinBatch4 = __mods['cinema-scenes-batch4.js'];
const cinBatch5 = __mods['cinema-scenes-batch5.js'];
const cinBatch6 = __mods['cinema-scenes-batch6.js'];
registerArchivedCinemaBuilders({
  'caldera-infrasound': cinCore.buildCalderaInfrasoundScene,
  'theia-impact': cinCore.buildTheiaImpactScene,
  'neon-rain': cinBatch1.buildNeonRainScene,
  'iceland-aurora': cinBatch1.buildIcelandAuroraScene,
  'solar-eclipse': cinBatch1.buildSolarEclipseScene,
  'dolomites-alpenglow': cinBatch1.buildDolomitesAlpenglowScene,
  'sahara-dunes': cinBatch1.buildSaharaDunesScene,
  'abyssal-ink-gold': cinFluid.buildAbyssalInkGoldScene,
  'pelagic-swell': cinFluid.buildPelagicSwellScene,
  'supercell-mesocyclone': cinFluid.buildSupercellMesocycloneScene,
  'metro-monorail': cinRebuilds.buildMetroMonorailScene,
  'orbital-observatory': cinRebuilds.buildOrbitalObservatoryScene,
  'subglacial-cavern': cinRebuilds.buildSubglacialCavernScene,
  'hydrothermal-vents': cinRebuilds.buildHydrothermalVentsScene,
  'kyoto-bamboo-rain': cinBatch3.buildKyotoBambooRainScene,
  'venice-canal': cinBatch3.buildVeniceCanalScene,
  'cosmic-web': cinBatch3.buildCosmicWebScene,
  'ligo-chirp': cinBatch3.buildLigoChirpScene,
  'gargantua-accretion': cinBatch4.buildGargantuaAccretionScene,
  'anamorphic-rig': cinBatch4.buildAnamorphicRigScene,
  'bose-einstein': cinBatch4.buildBoseEinsteinScene,
  'cathedral-rose': cinBatch5.buildCathedralRoseScene,
  'holographic-stage': cinBatch5.buildHolographicStageScene,
  'neon-gallery': cinBatch5.buildNeonGalleryScene,
  'fog-matrix': cinBatch6.buildFogMatrixScene,
  'schlieren-mach': cinBatch6.buildSchlierenMachScene,
  'starling-murmuration': cinBatch6.buildStarlingMurmurationScene,
  'brutalist-sanctuary': cinBatch6.buildBrutalistSanctuaryScene,
});
window.__SONORA_ARCHIVE_LOADED_ENGINES__=window.__SONORA_ARCHIVE_LOADED_ENGINES__||{};
window.__SONORA_ARCHIVE_LOADED_ENGINES__["cinema"]=true;
if(window.__SONORA_ARCHIVE_LOADED_ENGINES__.webgl&&window.__SONORA_ARCHIVE_LOADED_ENGINES__.cinema&&window.__SONORA_ARCHIVE_LOADED_ENGINES__.canvas){window.__SONORA_ARCHIVE_CHUNK_LOADED__=true;}
return true;
}
window.__SONORA_ARCHIVE_READY_BY_ENGINE__=window.__SONORA_ARCHIVE_READY_BY_ENGINE__||{};
if(window.__SONORA_MODS__){window.__SONORA_ARCHIVE_READY_BY_ENGINE__["cinema"]=Promise.resolve(__install());}else if(window.__SONORA_BOOT_READY__&&typeof window.__SONORA_BOOT_READY__.then==='function'){window.__SONORA_ARCHIVE_READY_BY_ENGINE__["cinema"]=window.__SONORA_BOOT_READY__.then(function(){return __install();},function(){return false;});}else{window.__SONORA_ARCHIVE_READY_BY_ENGINE__["cinema"]=Promise.resolve(false);}
})();
