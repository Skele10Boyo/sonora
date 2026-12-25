// Sonora Cinema 3D — 3D Noise Volumetric Strata Raymarcher
// Data3DTexture-backed slab/curtain raymarcher with blue-noise ray-start jitter and soft
// 3D boundary/terrain fading (zero hard quad seams) for:
//   - 'aurora'        : multi-curtain 557.7nm emerald -> 630nm crimson -> 427.8nm violet curtains
//   - 'valley-clouds' : alpine sea-of-clouds with warm alpenglow forward-scattering
//   - 'street-fog'    : neon-lit cyberpunk rain-mist pooling in brutalist canyons

import * as THREE from 'three';

function hash3(ix, iy, iz, seed) {
  let n = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1274126177) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function tileableNoise3D(u, v, w, period, seed) {
  const x = ((u % 1) + 1) % 1 * period;
  const y = ((v % 1) + 1) % 1 * period;
  const z = ((w % 1) + 1) % 1 * period;

  const x0 = Math.floor(x) % period;
  const y0 = Math.floor(y) % period;
  const z0 = Math.floor(z) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const z1 = (z0 + 1) % period;

  const fx = fade(x - Math.floor(x));
  const fy = fade(y - Math.floor(y));
  const fz = fade(z - Math.floor(z));

  const c000 = hash3(x0, y0, z0, seed);
  const c100 = hash3(x1, y0, z0, seed);
  const c010 = hash3(x0, y1, z0, seed);
  const c110 = hash3(x1, y1, z0, seed);
  const c001 = hash3(x0, y0, z1, seed);
  const c101 = hash3(x1, y0, z1, seed);
  const c011 = hash3(x0, y1, z1, seed);
  const c111 = hash3(x1, y1, z1, seed);

  const x00 = lerp(c000, c100, fx);
  const x10 = lerp(c010, c110, fx);
  const x01 = lerp(c001, c101, fx);
  const x11 = lerp(c011, c111, fx);

  return lerp(lerp(x00, x10, fy), lerp(x01, x11, fy), fz);
}

/**
 * Generates a tileable 3D RGBA Data3DTexture once per engine library (zero per-frame allocs).
 *   R: smooth 3D fBm billow density
 *   G: ridged ribbon turbulence (aurora curtains & wispy cirrus)
 *   B: fine high-frequency detail
 *   A: soft puffy cumulus envelope
 */
export function createVolumetricNoise3D(size = 32) {
  const data = new Uint8Array(size * size * size * 4);
  let ptr = 0;

  for (let z = 0; z < size; z++) {
    const w = z / size;
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;

        // 3-octave tileable fBm
        const f1 = tileableNoise3D(u, v, w, 4, 17);
        const f2 = tileableNoise3D(u, v, w, 8, 53);
        const f3 = tileableNoise3D(u, v, w, 16, 97);
        const fbm = f1 * 0.56 + f2 * 0.29 + f3 * 0.15;

        // Ridged ribbon field for aurora folds & wispy tendrils
        const r1 = 1.0 - Math.abs(tileableNoise3D(u, v, w, 4, 131) * 2.0 - 1.0);
        const r2 = 1.0 - Math.abs(tileableNoise3D(u, v, w, 8, 173) * 2.0 - 1.0);
        const ridged = Math.pow(r1 * 0.65 + r2 * 0.35, 1.45);

        // High-frequency crisp wisp detail
        const detail = tileableNoise3D(u, v, w, 16, 229) * 0.65 + tileableNoise3D(u, v, w, 8, 263) * 0.35;

        // Puffy cumulus envelope (inverted billow crests)
        const puff = Math.min(1.0, Math.max(0.0, (f1 * 0.62 + (1.0 - Math.abs(f2 - 0.5) * 2.0) * 0.38)));

        data[ptr++] = Math.max(0, Math.min(255, Math.round(fbm * 255)));
        data[ptr++] = Math.max(0, Math.min(255, Math.round(ridged * 255)));
        data[ptr++] = Math.max(0, Math.min(255, Math.round(detail * 255)));
        data[ptr++] = Math.max(0, Math.min(255, Math.round(puff * 255)));
      }
    }
  }

  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.wrapR = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a tileable 64x64 blue-noise / R2 quasirandom jitter texture to eliminate
 * raymarch stepping artifacts without noisy static shimmer.
 */
export function createBlueNoiseTexture(size = 64) {
  const data = new Uint8Array(size * size * 4);
  const g = 1.324717957244746;
  const a1 = 1.0 / g;
  const a2 = 1.0 / (g * g);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Interleaved gradient + R2 low-discrepancy blue-noise approximation
      const idx = y * size + x;
      const ign = ((52.9829189 * ((0.06711056 * x + 0.00583715 * y) % 1)) % 1 + 1) % 1;
      const r2 = ((0.5 + a1 * x + a2 * y) % 1 + 1) % 1;
      const b3 = ((ign * 0.65 + r2 * 0.35) % 1 + 1) % 1;
      const o = idx * 4;
      data[o] = Math.round(ign * 255);
      data[o + 1] = Math.round(r2 * 255);
      data[o + 2] = Math.round(b3 * 255);
      data[o + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

const VOLUMETRIC_STRATA_VERTEX = `
  out vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const VOLUMETRIC_STRATA_FRAGMENT = `
  precision highp float;
  precision highp sampler3D;

  uniform sampler3D uNoise3D;
  uniform sampler2D uBlueNoise;
  uniform vec3 uBoundsMin;
  uniform vec3 uBoundsMax;
  uniform float uMode; // 0 = aurora, 1 = valley-clouds, 2 = street-fog
  uniform float uTime;
  uniform float uDensity;
  uniform float uSteps;
  uniform vec3 uSunDir;
  uniform vec3 uPrimaryColor;
  uniform vec3 uSecondaryColor;
  uniform vec3 uAccentColor;
  uniform float uAudioEnergy;
  uniform float uHighShimmer;
  uniform float uOpacity;

  in vec3 vWorldPos;
  out vec4 fragColor;

  vec2 intersectAABB(vec3 ro, vec3 rd, vec3 bMin, vec3 bMax) {
    vec3 invDir = 1.0 / (rd + vec3(1e-6));
    vec3 t0s = (bMin - ro) * invDir;
    vec3 t1s = (bMax - ro) * invDir;
    vec3 tsmaller = min(t0s, t1s);
    vec3 tbigger = max(t0s, t1s);
    float tNear = max(max(tsmaller.x, tsmaller.y), tsmaller.z);
    float tFar = min(min(tbigger.x, tbigger.y), tbigger.z);
    return vec2(max(tNear, 0.0), tFar);
  }

  float sq(float x) {
    return x * x;
  }

  // Soft 3D box envelope so volume edges dissolve to zero -> ZERO hard quad seams!
  float softBoxEdge(vec3 uvw) {
    vec3 e = smoothstep(vec3(0.0), vec3(0.14, 0.16, 0.14), uvw)
           * smoothstep(vec3(1.0), vec3(0.86, 0.84, 0.86), uvw);
    return e.x * e.y * e.z;
  }

  void main() {
    vec3 ro = cameraPosition;
    vec3 rd = normalize(vWorldPos - cameraPosition);

    vec2 hit = intersectAABB(ro, rd, uBoundsMin, uBoundsMax);
    if (hit.y <= hit.x + 0.001) discard;

    // Limit march distance to the back-face intersection of the volume shell
    float maxDist = length(vWorldPos - cameraPosition);
    float tStart = hit.x;
    float tEnd = min(hit.y, maxDist);
    if (tEnd <= tStart + 0.001) discard;

    int stepCount = int(clamp(uSteps, 12.0, 28.0));
    float marchLen = tEnd - tStart;
    float stepSize = marchLen / float(stepCount);

    // Blue-noise ray-start jitter eliminates 3D slicing artifacts at 5K
    float jitter = texture(uBlueNoise, gl_FragCoord.xy / 64.0).r;
    float t = tStart + jitter * stepSize;

    vec3 boxSize = max(vec3(0.001), uBoundsMax - uBoundsMin);
    vec3 sunDir = normalize(uSunDir);
    float cosSun = dot(rd, sunDir);

    vec3 accumLight = vec3(0.0);
    float transmittance = 1.0;

    for (int i = 0; i < 28; i++) {
      if (i >= stepCount || transmittance < 0.02) break;

      vec3 p = ro + rd * t;
      vec3 uvw = (p - uBoundsMin) / boxSize;
      float edgeFade = softBoxEdge(uvw);

      if (edgeFade > 0.002) {
        if (uMode < 0.5) {
          // ============================================================
          // MODE 0: MULTI-CURTAIN AURORA BOREALIS (557.7nm -> 630nm -> 427.8nm)
          // Normalized optical thickness so slender folded curtains glow crisply
          // over deep starry polar night (zero full-sky mint washout!)
          // ============================================================
          float h = uvw.y;
          float heave = uTime * 0.095 + uAudioEnergy * 0.18;
          vec3 warpSample = texture(uNoise3D, vec3(uvw.x * 1.5 + uTime * 0.014, uvw.y * 0.28, uvw.z * 1.3 - uTime * 0.011)).rgb;

          // 3 distinct sweeping, folded magnetic curtain arcs with dark starry sky between them
          float curve1 = 0.24 + 0.13 * sin(uvw.x * 5.8 + heave) + (warpSample.r - 0.5) * 0.18;
          float curve2 = 0.55 + 0.15 * cos(uvw.x * 4.6 - heave * 0.85 + 1.2) + (warpSample.g - 0.5) * 0.20;
          float curve3 = 0.80 + 0.11 * sin(uvw.x * 6.8 + heave * 0.65 + 2.5) + (warpSample.b - 0.5) * 0.16;

          float sheet1 = exp(-sq((uvw.z - curve1) * 24.0));
          float sheet2 = exp(-sq((uvw.z - curve2) * 21.0)) * 0.90;
          float sheet3 = exp(-sq((uvw.z - curve3) * 23.0)) * 0.65;
          float sheets = sheet1 + sheet2 + sheet3;

          // Crisp vertical magnetic-field plasma ray needles (authentic striated curtain texture!)
          float rayNoise = texture(uNoise3D, vec3(uvw.x * 7.5 + warpSample.r * 0.38, h * 0.16 - uTime * 0.035, uvw.z * 6.0)).g;
          float fineRays = texture(uNoise3D, vec3(uvw.x * 18.0 - uTime * 0.028, h * 0.09, uvw.z * 14.0)).b;
          float striation = smoothstep(0.32, 0.86, rayNoise * 0.66 + fineRays * 0.34) * (0.65 + 0.55 * fineRays) * (1.0 + uHighShimmer * 0.38);

          // Crisp lower ionization edge rising into tall gossamer crimson upper veil
          float bottomEdge = smoothstep(0.04, 0.17, h + (warpSample.r - 0.5) * 0.06);
          float topFade = exp(-max(0.0, h - 0.16) * 2.85);
          float dens = sheets * striation * bottomEdge * topFade * edgeFade * uDensity;

          if (dens > 0.004) {
            // Spectral emission: 427.8nm violet base -> 557.7nm emerald core -> 630nm crimson-magenta crown
            float violetZone = smoothstep(0.18, 0.04, h) * smoothstep(0.02, 0.09, h);
            float greenZone = exp(-sq((h - 0.21) * 5.2));
            float crimsonZone = smoothstep(0.28, 0.68, h) * smoothstep(0.95, 0.42, h);

            vec3 emitCol = uPrimaryColor * (greenZone * 1.42 + 0.12)
                         + uSecondaryColor * (crimsonZone * 1.75)
                         + uAccentColor * (violetZone * 1.55);
            emitCol *= (0.85 + uAudioEnergy * 0.52);

            // Normalized step contribution (independent of world box depth -> zero overexposure!)
            float normStep = stepSize / max(1.0, boxSize.z);
            accumLight += transmittance * emitCol * dens * normStep * 2.15;
            transmittance *= exp(-dens * normStep * 0.55);
          }
        } else if (uMode < 1.5) {
          // ============================================================
          // MODE 1: ALPINE VALLEY SEA-OF-CLOUDS (BACKLIT ALPENGLOW MIE)
          // ============================================================
          vec3 driftUv = vec3(uvw.x * 2.4 + uTime * 0.011, uvw.y * 1.25, uvw.z * 2.2 - uTime * 0.008);
          vec4 nA = texture(uNoise3D, driftUv);
          vec4 nB = texture(uNoise3D, driftUv * 2.25 + vec3(0.31, -uTime * 0.005, 0.47));

          // Plump billowing valley sea-of-clouds pooling between alpine ridges
          float vertProfile = smoothstep(0.0, 0.24, uvw.y) * smoothstep(1.0, 0.36, uvw.y);
          float billow = nA.a * 0.62 + nB.r * 0.38;
          float rawDens = max(0.0, billow - (0.31 + uvw.y * 0.26));
          float dens = rawDens * vertProfile * edgeFade * uDensity * 3.4;

          if (dens > 0.003) {
            // Single-step sun-direction self-shadowing proxy for 3D cloud crest relief
            vec3 sunStepUvw = driftUv + sunDir * vec3(0.08, 0.14, 0.08);
            float shadowDens = texture(uNoise3D, sunStepUvw).a;
            float sunlit = smoothstep(0.84, 0.22, shadowDens) * smoothstep(0.14, 0.72, uvw.y);

            // Henyey-Greenstein warm forward-scattering on backlit cloud crests
            float hgBase = clamp(cosSun * 0.5 + 0.5, 0.0, 1.0);
            float hg = sq(sq(hgBase)) * 0.75 + 0.25;
            vec3 shadowCol = uSecondaryColor; // Cool alpine indigo-blue underbelly
            vec3 crestCol = uPrimaryColor * (1.22 + hg * 0.88) * (1.0 + uAudioEnergy * 0.42);
            vec3 scatterCol = mix(shadowCol, crestCol, clamp(sunlit * 0.88 + uvw.y * 0.24, 0.0, 1.0));
            // Powder-gold rim lining along sunlit cloud billows
            scatterCol += uAccentColor * sunlit * hg * (0.34 + uAudioEnergy * 0.28);

            float ext = dens * stepSize * 0.062;
            float stepAlpha = 1.0 - exp(-ext);
            accumLight += transmittance * scatterCol * stepAlpha;
            transmittance *= (1.0 - stepAlpha);
          }
        } else {
          // ============================================================
          // MODE 2: NEON RAIN-MIST STREET FOG (CYBERPUNK CANYON)
          // ============================================================
          vec3 fogUv = vec3(uvw.x * 1.9 + uTime * 0.016, uvw.y * 1.6 - uTime * 0.010, uvw.z * 1.8 + uTime * 0.012);
          vec4 nF = texture(uNoise3D, fogUv);
          float heightFalloff = exp(-uvw.y * 2.4) * smoothstep(0.0, 0.12, uvw.y);
          // Canyon channel mist is richer near street corridor & distant receding canyon
          float canyonChannel = 0.55 + 0.45 * exp(-sq((uvw.x - 0.5) * 2.2));
          float dens = (0.35 + nF.r * 0.65) * heightFalloff * canyonChannel * edgeFade * uDensity;

          if (dens > 0.002) {
            // Left warm amber/magenta neon pools vs right cyan holographic pools + sweeping searchlight
            float sideBlend = smoothstep(0.18, 0.82, uvw.x + (nF.g - 0.5) * 0.22);
            vec3 neonCol = mix(uPrimaryColor, uSecondaryColor, sideBlend);
            // Sweeping atmospheric searchlight fan through mist
            float sweepX = 0.5 + 0.34 * sin(uTime * 0.22);
            float beam = exp(-sq((uvw.x - sweepX - uvw.y * 0.28) * 7.5)) * smoothstep(0.12, 0.88, uvw.y);
            vec3 scatterCol = neonCol * (0.42 + uAudioEnergy * 0.48) + uAccentColor * beam * (0.85 + uAudioEnergy * 0.65);

            float ext = dens * stepSize * 0.022;
            float stepAlpha = 1.0 - exp(-ext);
            accumLight += transmittance * scatterCol * stepAlpha;
            transmittance *= (1.0 - stepAlpha);
          }
        }
      }

      t += stepSize;
    }

    float outAlpha = clamp((1.0 - transmittance) * uOpacity, 0.0, 0.96);
    // For additive-like aurora curtains, keep clean premultiplied/soft alpha so stars show through
    if (uMode < 0.5) {
      outAlpha = clamp(max(outAlpha, length(accumLight) * 0.68) * uOpacity, 0.0, 0.96);
    }
    if (outAlpha < 0.002) discard;

    fragColor = vec4(clamp(accumLight, vec3(0.0), vec3(48.0)), outAlpha);
  }
`;

const MODE_IDS = {
  'aurora': 0.0,
  'valley-clouds': 1.0,
  'street-fog': 2.0,
};

/**
 * Creates a seam-free 3D raymarched volumetric strata bounding box.
 */
export function createVolumetricStrataLayer({
  type = 'aurora',
  noise3D,
  blueNoise,
  center = [0, 24, -40],
  size = [160, 42, 70],
  density = 1.0,
  steps = 22,
  sunDir = [0.4, 0.2, -0.8],
  primaryColor = 0x22ff9a,
  secondaryColor = 0xd82874,
  accentColor = 0x6b48ff,
  opacity = 1.0,
  additive = false,
} = {}) {
  const geo = new THREE.BoxGeometry(size[0], size[1], size[2]);
  const halfX = size[0] * 0.5;
  const halfY = size[1] * 0.5;
  const halfZ = size[2] * 0.5;

  const uniforms = {
    uNoise3D: { value: noise3D },
    uBlueNoise: { value: blueNoise },
    uBoundsMin: { value: new THREE.Vector3(center[0] - halfX, center[1] - halfY, center[2] - halfZ) },
    uBoundsMax: { value: new THREE.Vector3(center[0] + halfX, center[1] + halfY, center[2] + halfZ) },
    uMode: { value: MODE_IDS[type] ?? 0.0 },
    uTime: { value: 0.0 },
    uDensity: { value: density },
    uSteps: { value: steps },
    uSunDir: { value: new THREE.Vector3(sunDir[0], sunDir[1], sunDir[2]).normalize() },
    uPrimaryColor: { value: new THREE.Color(primaryColor) },
    uSecondaryColor: { value: new THREE.Color(secondaryColor) },
    uAccentColor: { value: new THREE.Color(accentColor) },
    uAudioEnergy: { value: 0.0 },
    uHighShimmer: { value: 0.0 },
    uOpacity: { value: opacity },
  };

  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    vertexShader: VOLUMETRIC_STRATA_VERTEX,
    fragmentShader: VOLUMETRIC_STRATA_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.BackSide, // Renders cleanly whether camera is outside or inside volume
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    fog: false,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(center[0], center[1], center[2]);
  mesh.renderOrder = type === 'aurora' ? 4 : 6;

  return {
    mesh,
    material,
    uniforms,
    dispose() {
      geo.dispose();
      material.dispose();
    },
  };
}
