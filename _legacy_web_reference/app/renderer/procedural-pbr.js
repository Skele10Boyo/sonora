// Sonora Cinema 3D — One-Time Procedural PBR Texture Synthesizer & PMREM HDR Environment
// Synthesizes seamless tileable normal, roughness, albedo, Voronoi crust, and feathered
// volumetric smoke/nebula sprites purely in code (zero external downloads or 404s).

import * as THREE from 'three';
import {
  tileableFbm2D,
  tileableRidged2D,
  tileableVoronoi2D,
} from './cinema-math.js';
import {
  createVolumetricNoise3D,
  createBlueNoiseTexture,
} from './volumetric-strata.js';

/**
 * Generates a tileable RGBA DataTexture pair (albedo sRGB, normal linear, roughness linear)
 * from a deterministic heightfield callback hFn(u, v) -> { h, rough, tint }.
 */
function buildTileablePBRSet(size, hFn, {
  normalStrength = 3.2,
  repeat = 4,
  anisotropy = 4,
} = {}) {
  const heights = new Float32Array(size * size);
  const albedoData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);
  const normalData = new Uint8Array(size * size * 4);
  const auxData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const sample = hFn(u, v);
      heights[idx] = sample.h;

      const o = idx * 4;
      albedoData[o] = Math.max(0, Math.min(255, Math.round(sample.r * 255)));
      albedoData[o + 1] = Math.max(0, Math.min(255, Math.round(sample.g * 255)));
      albedoData[o + 2] = Math.max(0, Math.min(255, Math.round(sample.b * 255)));
      albedoData[o + 3] = 255;

      const rv = Math.max(0, Math.min(255, Math.round(sample.rough * 255)));
      roughData[o] = rv;
      roughData[o + 1] = rv;
      roughData[o + 2] = rv;
      roughData[o + 3] = 255;

      const aux0 = Math.max(0, Math.min(255, Math.round((sample.crack ?? 0) * 255)));
      const aux1 = Math.max(0, Math.min(255, Math.round((sample.cell ?? 0) * 255)));
      const aux2 = Math.max(0, Math.min(255, Math.round(sample.h * 255)));
      auxData[o] = aux0;
      auxData[o + 1] = aux1;
      auxData[o + 2] = aux2;
      auxData[o + 3] = 255;
    }
  }

  // Sobel-filtered seamless tangent-space normal map
  const mask = size - 1;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1) & mask;
    const yp = (y + 1) & mask;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1) & mask;
      const xp = (x + 1) & mask;

      const tl = heights[ym * size + xm];
      const tc = heights[ym * size + x];
      const tr = heights[ym * size + xp];
      const ml = heights[y * size + xm];
      const mr = heights[y * size + xp];
      const bl = heights[yp * size + xm];
      const bc = heights[yp * size + x];
      const br = heights[yp * size + xp];

      const dx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      const dy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);

      let nx = -dx * normalStrength;
      let ny = -dy * normalStrength;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const o = (y * size + x) * 4;
      normalData[o] = Math.round((nx * 0.5 + 0.5) * 255);
      normalData[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normalData[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normalData[o + 3] = 255;
    }
  }

  const configure = (data, isSRGB) => {
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = anisotropy;
    if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: configure(albedoData, true),
    normalMap: configure(normalData, false),
    roughnessMap: configure(roughData, false),
    auxMap: configure(auxData, false),
  };
}

/**
 * Generates a soft feathered volumetric cloud/nebula sprite with domain-warped fBm
 * internal billow structure and guaranteed zero opacity before quad boundaries.
 */
function buildVolumetricCloudSprite(size = 256, seed = 101) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ny = (y / (size - 1)) * 2 - 1;
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1)) * 2 - 1;
      const r = Math.hypot(nx, ny);
      const u = x / size;
      const v = y / size;

      // Domain-warped organic cloud density
      const wx = tileableFbm2D(u, v, 4, 3, seed) - 0.5;
      const wy = tileableFbm2D(u + 0.37, v + 0.61, 4, 3, seed + 19) - 0.5;
      const fbm = tileableFbm2D((u + wx * 0.22 + 1) % 1, (v + wy * 0.22 + 1) % 1, 5, 4, seed + 47);
      const ridge = tileableRidged2D((u - wx * 0.14 + 1) % 1, (v + wy * 0.14 + 1) % 1, 6, 3, seed + 83);

      // Strict radial feathering -> zero quad edges ever!
      const radial = Math.max(0, 1.0 - r / 0.92);
      const smoothEdge = radial * radial * (3 - 2 * radial);
      const density = Math.max(0, Math.min(1, smoothEdge * (0.45 + fbm * 0.72 + ridge * 0.22) - 0.06));

      // Encode pseudo-3D puff normal & thickness in RGB for directional/internal lighting
      const normalX = Math.max(0, Math.min(1, nx * 0.45 + (fbm - 0.5) * 0.55 + 0.5));
      const normalY = Math.max(0, Math.min(1, ny * 0.45 + (ridge - 0.5) * 0.55 + 0.5));
      const thickness = Math.max(0, Math.min(1, smoothEdge * (0.35 + fbm * 0.65)));

      const o = (y * size + x) * 4;
      data[o] = Math.round(normalX * 255);
      data[o + 1] = Math.round(normalY * 255);
      data[o + 2] = Math.round(thickness * 255);
      data[o + 3] = Math.round(density * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a tileable 256x256 RGBA procedural noise + Voronoi LUT for instant GPU sampling
 * inside custom GLSL magma, shockwave, and planetary crust shaders.
 */
function buildNoiseLutTexture(size = 256) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const fbm = tileableFbm2D(u, v, 8, 5, 7);
      const ridged = tileableRidged2D(u, v, 8, 4, 29);
      const vor = tileableVoronoi2D(u, v, 10, 61);
      const fine = tileableFbm2D(u, v, 24, 3, 97);

      const o = (y * size + x) * 4;
      data[o] = Math.max(0, Math.min(255, Math.round(fbm * 255)));
      data[o + 1] = Math.max(0, Math.min(255, Math.round(ridged * 255)));
      data[o + 2] = Math.max(0, Math.min(255, Math.round(Math.min(1, vor.edge * 2.2) * 255)));
      data[o + 3] = Math.max(0, Math.min(255, Math.round(fine * 255)));
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Synthesizes a procedural HDR PMREM environment map tailored for dramatic cinema lighting
 * (cool starlight/indigo upper bounce, warm amber/crimson lower horizon bounce, crisp rim panels).
 */
export function createProceduralHDREnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x020307);

  const panelGeo = new THREE.PlaneGeometry(1, 1);
  const addLightPanel = (colorHex, intensity, pos, scale, lookTarget = [0, 0, 0]) => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(panelGeo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    m.scale.set(scale[0], scale[1], 1);
    m.lookAt(lookTarget[0], lookTarget[1], lookTarget[2]);
    envScene.add(m);
  };

  // Cool high-altitude starlight / atmospheric zenith fill
  addLightPanel(0x4a6ea8, 0.72, [0, 14, -4], [16, 12]);
  // Crisp cold stellar key-rim softbox (top-left)
  addLightPanel(0xaac8f5, 1.25, [-14, 9, 8], [7, 7]);
  // Subtle warm volcanic / molten horizon under-bounce (below)
  addLightPanel(0xb83810, 0.48, [0, -12, 2], [18, 12]);
  // Deep indigo back-right rim accent
  addLightPanel(0x2f4178, 0.52, [14, 5, -10], [9, 9]);

  const rt = pmrem.fromScene(envScene, 0.045);

  // Dispose temporary environment scene geometry & materials immediately
  envScene.traverse((obj) => {
    if (obj.isMesh) obj.material.dispose();
  });
  panelGeo.dispose();
  pmrem.dispose();

  return rt; // Caller disposes rt on engine teardown; uses rt.texture as scene.environment
}

/**
 * Shared procedural PBR & volumetric texture library built once per SonoraCinemaEngine instance.
 */
export function createProceduralLibrary(renderer) {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 4);

  // 1. Stratified volcanic basalt rock (craggy, dark obsidian-charcoal, matte with glassy flecks)
  const basalt = buildTileablePBRSet(256, (u, v) => {
    const strata = tileableFbm2D(u * 0.5, v * 2.0, 6, 4, 13);
    const crag = tileableRidged2D(u, v, 8, 5, 31);
    const vor = tileableVoronoi2D(u, v, 10, 57);
    const micro = tileableFbm2D(u, v, 24, 3, 89);

    const crack = Math.max(0, 1.0 - vor.edge * 9.5);
    const h = Math.max(0, Math.min(1, crag * 0.55 + strata * 0.30 + micro * 0.15 - crack * 0.28));
    // Dark charcoal basalt with subtle iron-oxide warm ash undertones
    const base = 0.095 + h * 0.125 - crack * 0.04;
    const warmAsh = Math.max(0, strata - 0.52) * 0.08;
    const rough = Math.max(0.52, Math.min(0.96, 0.88 - crag * 0.14 + crack * 0.12 - (micro > 0.72 ? 0.18 : 0)));

    return {
      h,
      r: base + warmAsh * 1.15,
      g: base * 0.94 + warmAsh * 0.65,
      b: base * 0.92 + warmAsh * 0.35,
      rough,
      crack,
      cell: vor.id,
    };
  }, { normalStrength: 4.4, repeat: 6, anisotropy: maxAniso });

  // 2. Fractured rocky planetary regolith with multi-scale impact craters & tectonic Voronoi crust
  const planetCrust = buildTileablePBRSet(256, (u, v) => {
    const cont = tileableFbm2D(u, v, 4, 5, 103);
    const ridge = tileableRidged2D(u, v, 8, 4, 137);
    const vorMacro = tileableVoronoi2D(u, v, 7, 173);
    const vorCrater = tileableVoronoi2D(u, v, 14, 211);

    // Impact crater profile: depressed bowl with crisp raised rim
    const cr = vorCrater.f1;
    const craterMask = vorCrater.id > 0.56 ? 1.0 : 0.0;
    const bowl = craterMask * (Math.exp(-cr * cr * 26.0) * -0.26 + Math.exp(-Math.pow((cr - 0.24) * 14.0, 2.0)) * 0.14);

    const fissure = Math.max(0, 1.0 - vorMacro.edge * 11.5);
    const h = Math.max(0, Math.min(1, cont * 0.54 + ridge * 0.32 + bowl + 0.16 - fissure * 0.32));

    // Silicate iron-basalt planetary albedo (dusty slate highlands + dark iron mare)
    const highland = Math.max(0, Math.min(1, (cont - 0.35) * 1.8));
    const r = 0.14 + highland * 0.18 + ridge * 0.07;
    const g = 0.13 + highland * 0.15 + ridge * 0.055;
    const b = 0.125 + highland * 0.12 + ridge * 0.045;
    const rough = Math.max(0.60, Math.min(0.96, 0.86 - highland * 0.10 + fissure * 0.12));

    return { h, r, g, b, rough, crack: fissure, cell: vorMacro.id };
  }, { normalStrength: 4.0, repeat: 2, anisotropy: maxAniso });

  // 3. Stratified Dolomites alpine limestone (sedimentary horizontal bedding + vertical tectonic cleavage ribs — zero Voronoi cobbles)
  const alpineLimestone = buildTileablePBRSet(256, (u, v) => {
    const warp = tileableFbm2D(u, v, 4, 3, 311) * 0.38;
    // Horizontal dolomitic limestone bedding layers with uneven geological thickness
    const strataA = Math.sin((v * 14.0 + warp * 2.2) * Math.PI * 2.0) * 0.5 + 0.5;
    const strataB = Math.sin((v * 32.0 - warp * 3.4) * Math.PI * 2.0) * 0.5 + 0.5;
    const strata = strataA * 0.68 + strataB * 0.32;
    // Vertical tectonic fracture chutes & ridged alpine erosion ribs
    const vertRibs = tileableRidged2D(u * 2.4, v * 0.65, 6, 4, 349);
    const fineCrag = tileableRidged2D(u, v, 14, 4, 389);
    const scree = tileableFbm2D(u, v, 24, 3, 419);

    const gully = Math.max(0, Math.min(1, (1.0 - vertRibs) * 0.72 + (1.0 - fineCrag) * 0.28));
    const h = Math.max(0, Math.min(1, vertRibs * 0.44 + strata * 0.26 + fineCrag * 0.18 + scree * 0.12));

    // Pale cool Dolomites dolomite-grey ivory with subtle warm sedimentary ochre bands
    const tone = 0.46 + h * 0.32 - gully * 0.18;
    const warmBand = Math.max(0, strata - 0.52) * 0.14;
    const rough = Math.max(0.64, Math.min(0.96, 0.88 - strata * 0.06 + gully * 0.08));

    return {
      h,
      r: tone + warmBand * 1.15,
      g: tone * 0.97 + warmBand * 0.72,
      b: tone * 0.95 + warmBand * 0.40,
      rough,
      crack: gully,  // Vertical couloir/gully erosion mask for snow accumulation & crevice shading
      cell: strata,  // Horizontal sedimentary limestone strata mask
    };
  }, { normalStrength: 3.6, repeat: 8, anisotropy: maxAniso });

  // 4. Wind-rippled Sahara desert sand (asymmetric aeolian ripples + micro-grain quartz sparkle seed)
  const desertSand = buildTileablePBRSet(256, (u, v) => {
    const warp = tileableFbm2D(u, v, 4, 3, 457) * 0.45;
    const ripplePhase = (v * 22.0 + u * 3.0 + warp * 5.2) * Math.PI * 2.0;
    // Asymmetric windward/leeward sand ripple sawtooth-sine profile
    const primaryRipple = Math.sin(ripplePhase) * 0.5 + Math.sin(ripplePhase * 2.0 + 0.75) * 0.16 + 0.5;
    const fineRipple = Math.sin((v * 44.0 - u * 4.0 + warp * 8.0) * Math.PI * 2.0) * 0.5 + 0.5;
    const grain = tileableFbm2D(u, v, 32, 2, 499);
    const quartzSeed = tileableVoronoi2D(u, v, 32, 541).id;

    const h = Math.max(0, Math.min(1, primaryRipple * 0.68 + fineRipple * 0.16 + grain * 0.16));
    const shade = 0.76 + h * 0.22;
    const rough = Math.max(0.46, Math.min(0.86, 0.72 - primaryRipple * 0.12 + (grain - 0.5) * 0.14));

    return {
      h,
      r: 0.86 * shade,
      g: 0.62 * shade,
      b: 0.34 * shade,
      rough,
      crack: quartzSeed, // Used as per-grain anisotropic quartz glint facet hash
      cell: primaryRipple,
    };
  }, { normalStrength: 3.1, repeat: 12, anisotropy: maxAniso });

  // 5. Brutalist cyber-arcology concrete & restrained horizontal architectural ribbon-window masks
  const cyberFacade = buildTileablePBRSet(256, (u, v) => {
    const cols = 32;
    const rows = 48;
    const gx = u * cols;
    const gy = v * rows;
    const cx = Math.floor(gx);
    const cy = Math.floor(gy);
    const fx = gx - cx;
    const fy = gy - cy;

    // Massive dark precast concrete mega-piers & solid mechanical band floors (~80% dark concrete mass!)
    const megaPillar = (cx % 8 === 0 || cx % 8 === 1);
    const mechFloor = (cy % 6 === 0 || cy % 6 === 1 || cy % 12 === 5);
    const frameMask = (fx > 0.12 && fx < 0.88 && fy > 0.30 && fy < 0.72 && !megaPillar && !mechFloor) ? 1.0 : 0.0;

    // Sparse, realistic high-rise late-night interior occupancy (clustered office bands, never noisy checkerboard!)
    const bandHash = Math.abs(Math.sin(Math.floor(cy / 2) * 41.3 + Math.floor(cx / 4) * 17.7) * 19231.17) % 1;
    const roomHash = Math.abs(Math.sin(cx * 127.1 + cy * 311.7) * 43758.5453) % 1;
    const lit = (frameMask > 0.5 && bandHash > 0.44 && roomHash > 0.74) ? 1.0 : 0.0;

    // Restrained warm sodium-amber & occasional cyan data-floor ribbon windows
    const warmWindow = lit > 0.5 && roomHash < 0.90 ? (0.45 + 0.55 * ((roomHash * 17.3) % 1)) : 0.0;
    const cyanWindow = lit > 0.5 && roomHash >= 0.90 ? (0.55 + 0.45 * ((roomHash * 29.1) % 1)) : 0.0;

    const concreteNoise = tileableFbm2D(u, v, 14, 3, 587);
    const ribGroove = (fx < 0.08 || fy < 0.10) ? 1.0 : 0.0;
    const h = frameMask > 0.5 ? 0.12 : (megaPillar ? 0.92 : (0.64 + concreteNoise * 0.18 - ribGroove * 0.24));

    const concreteBase = (0.055 + concreteNoise * 0.042) * (megaPillar ? 0.78 : 1.0);
    const rough = frameMask > 0.5 ? 0.12 : Math.max(0.52, Math.min(0.90, 0.72 + concreteNoise * 0.14));

    return {
      h,
      r: frameMask > 0.5 ? 0.025 : concreteBase * 0.92,
      g: frameMask > 0.5 ? 0.035 : concreteBase * 1.0,
      b: frameMask > 0.5 ? 0.052 : concreteBase * 1.18,
      rough,
      crack: warmWindow, // auxMap.r -> HDR warm sodium window emission mask
      cell: cyanWindow,  // auxMap.g -> HDR cool cyan window emission mask
    };
  }, { normalStrength: 3.8, repeat: 2, anisotropy: maxAniso });

  // 5b. Tadao Ando board-formed brutalist architectural concrete (horizontal planks, tie-rod cones, aggregate pitting)
  const brutalistConcrete = buildTileablePBRSet(256, (u, v) => {
    const planks = 8;
    const py = v * planks;
    const plankIdx = Math.floor(py);
    const fy = py - plankIdx;
    const seam = (fy < 0.045 || fy > 0.955) ? 1.0 : 0.0;
    const woodGrain = tileableFbm2D(u * 0.45 + plankIdx * 0.17, v * 5.0, 12, 3, 613);
    const fineAgg = tileableFbm2D(u, v, 28, 3, 641);
    const weather = tileableFbm2D(u * 2.0, v * 0.4, 8, 3, 677);

    // Subtle recessed architectural tie-rod cone holes (2x4 rhythmic grid)
    const tx = ((u * 2.0) % 1.0) - 0.5;
    const ty = ((v * 4.0) % 1.0) - 0.5;
    const tieDist = Math.hypot(tx * 2.0, ty);
    const tieCone = tieDist < 0.085 ? (1.0 - tieDist / 0.085) : 0.0;

    const plankTone = 0.92 + ((plankIdx * 37) % 11) * 0.014;
    const h = Math.max(0, Math.min(1,
      0.56 + woodGrain * 0.16 + fineAgg * 0.14 - seam * 0.36 - tieCone * 0.48
    ));
    const base = (0.28 + woodGrain * 0.08 + fineAgg * 0.07 - weather * 0.05) * plankTone * (1.0 - seam * 0.28 - tieCone * 0.34);
    const rough = Math.max(0.58, Math.min(0.95, 0.78 + (1.0 - fineAgg) * 0.14 + seam * 0.10));

    return {
      h,
      r: base * 1.03,
      g: base * 1.01,
      b: base * 0.98,
      rough,
      crack: seam + tieCone,
      cell: woodGrain,
    };
  }, { normalStrength: 3.4, repeat: 4, anisotropy: maxAniso });

  // 5c. Machined aerospace / cryo-titanium brushed metal (fine anisotropic lathe streaks)
  const brushedMetal = buildTileablePBRSet(256, (u, v) => {
    const streak = tileableFbm2D(u * 0.35, v * 10.0, 16, 3, 719);
    const micro = tileableFbm2D(u, v * 6.0, 28, 2, 751);
    const bevelBand = Math.abs(Math.sin(v * Math.PI * 4.0));
    const h = Math.max(0, Math.min(1, 0.48 + streak * 0.28 + micro * 0.16 + bevelBand * 0.08));
    const shade = 0.64 + streak * 0.16 + micro * 0.08;
    const rough = Math.max(0.16, Math.min(0.46, 0.24 + (1.0 - streak) * 0.14 + micro * 0.06));

    return {
      h,
      r: shade * 0.96,
      g: shade * 0.98,
      b: shade * 1.03,
      rough,
      crack: 1.0 - bevelBand,
      cell: streak,
    };
  }, { normalStrength: 1.8, repeat: 3, anisotropy: maxAniso });

  // 6. Soft feathered volumetric smoke & nebula sprites (2 distinct organic shapes)
  const cloudSpriteA = buildVolumetricCloudSprite(256, 307);
  const cloudSpriteB = buildVolumetricCloudSprite(256, 619);

  // 7. Shared GPU noise/Voronoi LUT + 3D volumetric Data3DTexture + blue-noise jitter
  const noiseLut = buildNoiseLutTexture(256);
  const noise3D = createVolumetricNoise3D(32);
  const blueNoise = createBlueNoiseTexture(64);

  // 8. Procedural HDR PMREM reflection environment
  const envRT = createProceduralHDREnvironment(renderer);

  return {
    basalt,
    planetCrust,
    alpineLimestone,
    desertSand,
    cyberFacade,
    brutalistConcrete,
    brushedMetal,
    cloudSpriteA,
    cloudSpriteB,
    noiseLut,
    noise3D,
    blueNoise,
    envRT,
    dispose() {
      const disposeSet = (set) => {
        set.map.dispose();
        set.normalMap.dispose();
        set.roughnessMap.dispose();
        set.auxMap.dispose();
      };
      disposeSet(basalt);
      disposeSet(planetCrust);
      disposeSet(alpineLimestone);
      disposeSet(desertSand);
      disposeSet(cyberFacade);
      disposeSet(brutalistConcrete);
      disposeSet(brushedMetal);
      cloudSpriteA.dispose();
      cloudSpriteB.dispose();
      noiseLut.dispose();
      noise3D.dispose();
      blueNoise.dispose();
      envRT.dispose();
    },
  };
}
