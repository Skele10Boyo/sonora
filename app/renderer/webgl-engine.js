// Sonora — On-Demand Zero-Waste 3D Graphics & Visual Environments Engine
// Strictly dormant (0 MB VRAM, 0% GPU, no WebGL context) until the user opens a 3D World.
// Supports full-resolution photographic/museum plate textures composited with real-time GLSL optics.
import { getScenePlate, hasScenePlateKey, preloadAllScenePlates } from './scene-plates.js';
import { buildTopoShaders } from './topo-shaders.js';

const VERT_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const COMMON_HEADER = `
precision highp float;
varying vec2 vUv;
uniform vec2 uRes;
uniform vec2 uCam;
uniform float uTime;
uniform float uFlow;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uLight;
uniform float uShowEqLine;
uniform sampler2D uAudio;
uniform sampler2D uPlate;
uniform float uHasPlate;
uniform vec2 uPlateRes;

float fft(float x) {
  return texture2D(uAudio, vec2(clamp(x, 0.0, 1.0), 0.25)).r;
}
vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}
vec2 plateCoverUv(vec2 screenUv, vec2 pan, float zoom) {
  float viewAsp = uRes.x / max(1.0, uRes.y);
  float imgAsp = uPlateRes.x / max(1.0, uPlateRes.y);
  vec2 uv = screenUv - 0.5;
  if (viewAsp > imgAsp) {
    uv.y *= imgAsp / viewAsp;
  } else {
    uv.x *= viewAsp / imgAsp;
  }
  uv /= max(1.0, zoom);
  uv += 0.5 + pan;
  return clamp(uv, vec2(0.002), vec2(0.998));
}
vec3 samplePlateSharp(vec2 uv, float amount) {
  vec2 texel = 1.0 / max(uPlateRes, vec2(512.0));
  vec3 c = texture2D(uPlate, uv).rgb;
  vec3 blur = 0.25 * (
    texture2D(uPlate, uv + vec2(texel.x, 0.0)).rgb +
    texture2D(uPlate, uv - vec2(texel.x, 0.0)).rgb +
    texture2D(uPlate, uv + vec2(0.0, texel.y)).rgb +
    texture2D(uPlate, uv - vec2(0.0, texel.y)).rgb
  );
  return clamp(c + (c - blur) * amount, 0.0, 1.0);
}
float wave(float x) {
  return texture2D(uAudio, vec2(clamp(x, 0.0, 1.0), 0.75)).r * 2.0 - 1.0;
}
mat2 rot2(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float hash21(vec2 p) { return hash(p); }
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = rot * p * 2.02 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

// Seamless 3D procedural noise & multifractals (zero spherical UV seam!)
float hash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float noise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(hash3(i + vec3(0.0, 0.0, 0.0)), hash3(i + vec3(1.0, 0.0, 0.0)), f.x),
      mix(hash3(i + vec3(0.0, 1.0, 0.0)), hash3(i + vec3(1.0, 1.0, 0.0)), f.x),
      f.y
    ),
    mix(
      mix(hash3(i + vec3(0.0, 0.0, 1.0)), hash3(i + vec3(1.0, 0.0, 1.0)), f.x),
      mix(hash3(i + vec3(0.0, 1.0, 1.0)), hash3(i + vec3(1.0, 1.0, 1.0)), f.x),
      f.y
    ),
    f.z
  );
}
const mat3 FBM_ROT3 = mat3(
   0.00,  0.80,  0.60,
  -0.80,  0.36, -0.48,
  -0.60, -0.48,  0.64
);
float fbm3(vec3 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 6; i++) {
    v += a * noise3(p);
    p = FBM_ROT3 * p * 2.03 + vec3(1.3, 4.7, 2.9);
    a *= 0.5;
  }
  return v;
}
float ridged3(vec3 p) {
  float v = 0.0, a = 0.5, w = 1.0;
  for (int i = 0; i < 5; i++) {
    float n = 1.0 - abs(noise3(p) * 2.0 - 1.0);
    n = n * n * w;
    w = clamp(n * 1.8, 0.0, 1.0);
    v += n * a;
    p = FBM_ROT3 * p * 2.12 + vec3(3.1, 1.7, 5.3);
    a *= 0.5;
  }
  return v;
}
vec3 starField(vec2 uv) {
  vec3 stars = vec3(0.0);
  for (int l = 0; l < 2; l++) {
    float scale = l == 0 ? 95.0 : 185.0;
    vec2 g = uv * scale + float(l) * 37.0;
    vec2 id = floor(g);
    vec2 f = fract(g) - 0.5;
    vec2 rnd = hash22(id);
    if (rnd.x > 0.965) {
      vec2 offset = (rnd - 0.5) * 0.65;
      float d2 = dot(f - offset, f - offset);
      float twinkle = 0.72 + 0.28 * sin(uTime * (1.8 + rnd.y * 3.0) + rnd.x * 50.0);
      float spark = exp(-d2 * (l == 0 ? 420.0 : 680.0)) * twinkle;
      vec3 tint = mix(vec3(0.75, 0.86, 1.0), vec3(1.0, 0.92, 0.78), rnd.y);
      stars += tint * spark * (l == 0 ? 0.9 : 0.55);
    }
  }
  return stars;
}
`;

// Reusable crisp analytical PlayStation button geometry (Triangle, Circle, Cross, Square)
const PS_SYMBOLS_GLSL = `
float psTriRaw(vec2 p, float r) {
  const float k = 1.7320508;
  p.y -= r * 0.14;
  p.x = abs(p.x) - r;
  p.y = p.y + r / k;
  if (p.x + k * p.y > 0.0) p = vec2(p.x - k * p.y, -k * p.x - p.y) * 0.5;
  p.x -= clamp(p.x, -2.0 * r, 0.0);
  return -length(p) * sign(p.y);
}
float psSymbolSDF(vec2 p, float kind, float r, float th) {
  if (kind < 0.5) {
    return abs(psTriRaw(p, r)) - th;
  } else if (kind < 1.5) {
    return abs(length(p) - r * 0.86) - th;
  } else if (kind < 2.5) {
    vec2 q = abs(vec2(p.x + p.y, p.x - p.y) * 0.70710678);
    float arm = r * 0.90;
    float d1 = length(vec2(max(q.x - arm, 0.0), q.y));
    float d2 = length(vec2(q.x, max(q.y - arm, 0.0)));
    return min(d1, d2) - th * 1.15;
  } else {
    vec2 b = abs(p) - vec2(r * 0.78);
    float box = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0);
    return abs(box) - th;
  }
}
vec3 psSymbolColor(float kind) {
  if (kind < 0.5) return vec3(0.02, 0.82, 0.58);      // Triangle Emerald
  if (kind < 1.5) return vec3(0.95, 0.28, 0.36);      // Circle Coral Red
  if (kind < 2.5) return vec3(0.24, 0.56, 1.00);      // Cross Cobalt Blue
  return vec3(0.96, 0.44, 0.74);                      // Square Rose Pink
}
`;

const SHADERS = {
  // 1. ORBITAL EARTH — Seamless 3D Tectonic Terrain, Relief Normals, Cloud Shadows & Rayleigh Limb
  gaia: COMMON_HEADER + `
float continentField(vec3 p) {
  vec3 warp = vec3(
    fbm3(p * 2.1 + vec3(0.0, 1.4, 2.8)),
    fbm3(p * 2.1 + vec3(4.2, 0.5, 1.1)),
    fbm3(p * 2.1 + vec3(2.3, 5.1, 0.4))
  );
  float macro = fbm3(p * 2.35 + (warp - 0.5) * 1.15);
  float detail = fbm3(p * 9.5 + warp * 1.6);
  float mtn = ridged3(p * 15.0 + warp * 2.0);
  return macro * 0.72 + detail * 0.18 + mtn * 0.22 - 0.06;
}

float cloudField(vec3 p, float t) {
  vec3 swirl = vec3(
    fbm3(p * 3.2 + vec3(t * 0.03, -t * 0.015, 0.0)),
    fbm3(p * 3.2 + vec3(3.7, t * 0.025, 1.9)),
    fbm3(p * 3.2 + vec3(1.2, 6.1, -t * 0.02))
  );
  float cBase = fbm3(p * 4.6 + (swirl - 0.5) * 1.65 + vec3(t * 0.04, 0.0, 0.0));
  float cFine = fbm3(p * 13.5 + swirl * 2.1 - vec3(t * 0.05, 0.0, 0.0));
  return smoothstep(0.49, 0.79, cBase * 0.76 + cFine * 0.28);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(0.0, 0.0, 3.25);
  vec3 rd = normalize(vec3(uv, -1.58));

  // Deep space + sub-pixel pinpoint starfield
  vec3 col = vec3(0.006, 0.010, 0.020) + starField(uv + uCam * 0.12);

  float rad = 0.84 + uBass * 0.012;
  float b = dot(ro, rd);
  float c = dot(ro, ro) - rad * rad;
  float h = b * b - c;

  vec3 sunDir = normalize(vec3(1.25, 0.42, 0.78));

  // Outer Rayleigh atmospheric scattering limb
  float minDist = length(cross(ro, rd));
  float limbDist = max(0.0, minDist - rad);
  float sunSide = 0.35 + 0.65 * clamp(dot(normalize(vec3(uv, 0.2)), sunDir), 0.0, 1.0);
  float rayleigh = exp(-limbDist * 16.0) * sunSide;
  col += vec3(0.18, 0.56, 0.98) * rayleigh * (0.48 + uEnergy * 0.22);

  if (h > 0.0) {
    float tHit = -b - sqrt(h);
    vec3 pos = ro + rd * tHit;
    vec3 n = normalize(pos);

    // Axial tilt + smooth orbital rotation + mouse camera orbit
    vec3 rn = n;
    rn.yz = rot2(0.32 + uCam.y * 1.35) * rn.yz;
    rn.xz = rot2(uTime * 0.075 + uCam.x * 2.6) * rn.xz;

    float seaLevel = 0.505;
    float elev = continentField(rn);
    float coast = smoothstep(seaLevel - 0.012, seaLevel + 0.014, elev);
    float landAlt = clamp((elev - seaLevel) / 0.32, 0.0, 1.0);

    // 3D finite-difference terrain relief bump normal (crisp mountain shadows at terminator)
    vec3 upRef = abs(rn.y) < 0.92 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 t1 = normalize(cross(upRef, rn));
    vec3 t2 = cross(rn, t1);
    float eps = 0.0055;
    float dh1 = continentField(normalize(rn + t1 * eps)) - elev;
    float dh2 = continentField(normalize(rn + t2 * eps)) - elev;
    // Rotate relief tangent back to view space normal perturbation
    vec3 viewT1 = normalize(cross(vec3(0.0, 1.0, 0.0), n + vec3(0.0001)));
    vec3 viewT2 = cross(n, viewT1);
    vec3 nBump = normalize(n - (viewT1 * dh1 + viewT2 * dh2) * (coast * 5.2));

    float ndl = dot(n, sunDir);
    float ndlBump = dot(nBump, sunDir);
    float day = smoothstep(-0.10, 0.22, ndl);
    float diffLand = max(0.0, ndlBump);
    float sunset = exp(-pow((ndl - 0.02) * 6.5, 2.0));

    // Bathymetry & realistic ocean shading
    float shelf = smoothstep(seaLevel - 0.085, seaLevel, elev);
    vec3 deepSea = vec3(0.012, 0.048, 0.135);
    vec3 midSea  = vec3(0.024, 0.135, 0.285);
    vec3 reefSea = vec3(0.055, 0.360, 0.460);
    vec3 oceanCol = mix(mix(deepSea, midSea, smoothstep(-0.2, 0.8, ndl)), reefSea, shelf * 0.72);

    // Physical Earth land biomes (forest, savanna/desert belt, alpine rock, snow, polar caps)
    float lat = abs(rn.y);
    float moisture = fbm3(rn * 6.0 + vec3(7.1, 2.3, 4.5));
    float arid = smoothstep(0.14, 0.34, lat) * (1.0 - smoothstep(0.36, 0.58, lat)) * smoothstep(0.35, 0.68, 1.0 - moisture);

    vec3 forest = mix(vec3(0.045, 0.145, 0.065), vec3(0.115, 0.235, 0.095), moisture);
    vec3 desert = mix(vec3(0.46, 0.36, 0.22), vec3(0.62, 0.50, 0.34), moisture);
    vec3 rock   = vec3(0.24, 0.22, 0.20);
    vec3 snow   = vec3(0.92, 0.95, 0.98);

    vec3 landCol = mix(forest, desert, arid * 0.88);
    landCol = mix(landCol, rock, smoothstep(0.38, 0.68, landAlt));
    landCol = mix(landCol, snow, smoothstep(0.66, 0.88, landAlt + lat * 0.28));

    // Polar sea & continental ice caps
    float iceMask = smoothstep(0.76, 0.85, lat + (moisture - 0.5) * 0.16);
    vec3 surf = mix(oceanCol, landCol, coast);
    surf = mix(surf, snow, iceMask);

    // Dual-sample swirling 3D clouds + surface cloud shadow
    float clouds = cloudField(rn, uTime);
    vec3 sunRot = sunDir;
    sunRot.yz = rot2(0.32 + uCam.y * 1.35) * sunRot.yz;
    sunRot.xz = rot2(uTime * 0.075 + uCam.x * 2.6) * sunRot.xz;
    float cloudShd = cloudField(normalize(rn + sunRot * 0.018), uTime);
    surf *= 1.0 - cloudShd * 0.42 * day;

    // Ocean sun specular reflection (masked by land, ice & clouds)
    vec3 halfV = normalize(sunDir - rd);
    float oceanMask = (1.0 - coast) * (1.0 - iceMask) * (1.0 - clouds * 0.85);
    float spec = pow(max(dot(n, halfV), 0.0), 72.0) * oceanMask * day;

    vec3 litPlanet = surf * (0.018 + mix(max(ndl, 0.0), diffLand, coast) * 1.12);
    vec3 cloudTint = mix(vec3(0.95, 0.97, 1.0), vec3(1.0, 0.68, 0.44), sunset * 0.65);
    litPlanet = mix(litPlanet, cloudTint * (0.04 + max(ndl + 0.06, 0.0) * 1.08), clouds * 0.88);
    litPlanet += vec3(1.0, 0.93, 0.80) * spec * 0.85;

    // Fine night-side coastal & urban filament networks (subtle audio response)
    float urban = ridged3(rn * 42.0) * smoothstep(0.48, 0.68, fbm3(rn * 14.0));
    float habitable = coast * (1.0 - iceMask) * (1.0 - smoothstep(0.45, 0.72, landAlt)) * (1.0 - clouds * 0.7);
    float fftBand = fft(clamp(abs(rn.y) * 0.85 + 0.05, 0.02, 0.95));
    float cityGlow = smoothstep(0.42, 0.78, urban) * habitable * (1.0 - smoothstep(-0.14, 0.08, ndl));
    litPlanet += vec3(1.0, 0.74, 0.36) * cityGlow * (0.55 + fftBand * 0.95 + uMid * 0.55);

    // Delicate magnetic-pole aurora crown
    float aurBand = exp(-pow((lat - 0.76) * 14.0, 2.0));
    float aurCurtain = smoothstep(0.45, 0.82, fbm3(vec3(rn.x * 16.0 + uTime * 0.35, rn.z * 16.0, uTime * 0.2)));
    vec3 aurCol = mix(vec3(0.12, 0.92, 0.58), vec3(0.22, 0.68, 1.0), moisture);
    litPlanet += aurCol * aurBand * aurCurtain * (0.28 + uBass * 0.85 + uHigh * 0.45) * (1.0 - day * 0.65);

    // Inner atmospheric Fresnel scatter + golden terminator rim
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.6);
    vec3 atmoRim = mix(vec3(0.20, 0.62, 1.0), vec3(1.0, 0.56, 0.28), sunset * 0.55);
    col = litPlanet + atmoRim * fres * (0.16 + 0.78 * smoothstep(-0.25, 0.45, ndl));
  }

  // Filmic contrast curve
  col = col / (1.0 + col * 0.22);
  col = pow(max(col, 0.0), vec3(0.94));
  gl_FragColor = vec4(col, 1.0);
}
`,

  // 2. FERROFLUID SPHERE — 64-Step Raymarched Chrome Magnetic Ferrofluid
  orb: COMMON_HEADER + `
float mapFerro(vec3 p) {
  p.xz = rot2(uTime * 0.18 + uCam.x * 2.4) * p.xz;
  p.yz = rot2(0.18 + uCam.y * 1.6) * p.yz;
  float r = length(p);
  vec3 dir = p / max(r, 0.0001);

  float bandLo = fft(0.08);
  float bandMid = fft(clamp(abs(dir.y) * 0.65 + 0.12, 0.05, 0.9));
  float spikes = ridged3(dir * (3.6 + uMid * 1.4) + vec3(0.0, uTime * 0.28, 0.0));
  float crown  = pow(spikes, 1.65) * (0.06 + uBass * 0.18 + bandLo * 0.10 + bandMid * 0.08);
  float micro  = sin(dir.x * 14.0 + uTime * 2.2) * cos(dir.y * 14.0 - uTime * 1.8) * sin(dir.z * 14.0) * (0.008 + uHigh * 0.022);
  return r - (0.76 + crown + micro);
}

vec3 calcNormal(vec3 p) {
  vec2 e = vec2(0.0022, 0.0);
  return normalize(vec3(
    mapFerro(p + e.xyy) - mapFerro(p - e.xyy),
    mapFerro(p + e.yxy) - mapFerro(p - e.yxy),
    mapFerro(p + e.yyx) - mapFerro(p - e.yyx)
  ));
}

vec3 studioEnv(vec3 ref) {
  float topBox = smoothstep(0.55, 0.92, ref.y) * smoothstep(0.65, 0.1, abs(ref.x));
  float rimL = pow(max(dot(ref, normalize(vec3(-1.0, 0.35, -0.4))), 0.0), 8.0);
  float rimR = pow(max(dot(ref, normalize(vec3(1.0, -0.2, 0.5))), 0.0), 10.0);
  float horizon = exp(-abs(ref.y + 0.05) * 9.0);
  vec3 env = vec3(0.02, 0.028, 0.042);
  env += vec3(0.88, 0.94, 1.0) * topBox * 1.35;
  env += vec3(0.22, 0.74, 1.0) * (rimL * 0.95 + horizon * 0.28);
  env += vec3(1.0, 0.64, 0.22) * rimR * (0.65 + uBass * 0.55);
  return env;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(0.0, 0.06, 3.15);
  vec3 rd = normalize(vec3(uv, -1.68));

  vec3 bg = uLight > 0.5 ? vec3(0.94, 0.95, 0.97) : vec3(0.018, 0.022, 0.032);
  float glow = exp(-length(uv) * 2.4) * (0.16 + uBass * 0.32);
  vec3 col = bg + (uLight > 0.5 ? vec3(-0.05, -0.03, 0.0) : vec3(0.08, 0.28, 0.46)) * glow;

  // Subtle grounded studio plinth shadow below sphere
  if (rd.y < -0.02) {
    float tp = (-1.05 - ro.y) / rd.y;
    if (tp > 0.0 && tp < 8.0) {
      vec3 fp = ro + rd * tp;
      float sh = exp(-dot(fp.xz, fp.xz) * 1.6);
      col *= 1.0 - sh * (uLight > 0.5 ? 0.22 : 0.65);
    }
  }

  float t = 0.0, hit = 0.0;
  for (int i = 0; i < 64; i++) {
    vec3 p = ro + rd * t;
    float d = mapFerro(p);
    if (d < 0.0016) { hit = 1.0; break; }
    if (t > 5.2) break;
    t += d * 0.68;
  }

  if (hit > 0.5) {
    vec3 p = ro + rd * t;
    vec3 n = calcNormal(p);
    vec3 v = -rd;
    vec3 ref = reflect(rd, n);
    float fres = 0.08 + 0.92 * pow(1.0 - max(dot(n, v), 0.0), 4.0);

    vec3 envCol = studioEnv(ref);
    vec3 keyDir = normalize(vec3(0.85, 1.35, 1.15));
    float spec = pow(max(dot(ref, keyDir), 0.0), 64.0);
    float cav = clamp(length(p) - 0.72, 0.0, 0.25) * 4.0;

    col = mix(vec3(0.015, 0.02, 0.03), envCol, 0.48 + fres * 0.52);
    col += vec3(0.24, 0.78, 1.0) * cav * (0.35 + uHigh * 0.85);
    col += vec3(1.0, 0.97, 0.92) * spec * 1.15;
  }
  gl_FragColor = vec4(col, 1.0);
}
`,

  // 3. OBSIDIAN MONOLITHS — Raymarched 3D Spectral Columns + True Planar Floor Reflection
  cathedral: COMMON_HEADER + `
float sdBox(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

float mapColumns(vec3 p, out float colU, out float colH) {
  colU = 0.0;
  colH = 0.2;
  float d = 1e5;
  for (int i = -6; i <= 6; i++) {
    float fi = float(i);
    float u = (fi + 6.0) / 12.0;
    float sym = abs(fi) / 6.0;
    float hVal = 0.14 + fft(clamp(0.04 + u * 0.88, 0.02, 0.96)) * 1.18;
    vec3 bp = p - vec3(fi * 0.29, -0.68 + hVal * 0.5, -0.35 - sym * 0.52);
    float bd = sdBox(bp, vec3(0.092, hVal * 0.5, 0.092)) - 0.012;
    if (bd < d) {
      d = bd;
      colU = u;
      colH = hVal;
    }
  }
  return d;
}

vec3 calcColNorm(vec3 p) {
  float u, h;
  vec2 e = vec2(0.0025, 0.0);
  return normalize(vec3(
    mapColumns(p + e.xyy, u, h) - mapColumns(p - e.xyy, u, h),
    mapColumns(p + e.yxy, u, h) - mapColumns(p - e.yxy, u, h),
    mapColumns(p + e.yyx, u, h) - mapColumns(p - e.yyx, u, h)
  ));
}

vec3 shadeColumn(vec3 p, vec3 rd, float u, float hVal) {
  vec3 n = calcColNorm(p);
  vec3 l = normalize(vec3(0.7, 1.4, 1.2));
  float diff = max(dot(n, l), 0.0);
  float spec = pow(max(dot(reflect(-l, n), -rd), 0.0), 42.0);
  float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.2);

  // Precision vertical LED slit centered on front face of each monolith
  float localX = abs(mod(p.x + 0.145, 0.29) - 0.145);
  float slit = smoothstep(0.016, 0.004, localX) * smoothstep(-0.66, -0.66 + hVal, p.y) * max(0.0, n.z);
  float capGlow = smoothstep(-0.68 + hVal - 0.05, -0.68 + hVal, p.y);

  vec3 accent = mix(vec3(0.22, 0.78, 1.0), vec3(1.0, 0.66, 0.20), u);
  vec3 c = vec3(0.035, 0.042, 0.058) * (0.35 + diff * 0.9);
  c += accent * (slit * 1.25 + capGlow * 0.85 + fres * 0.35) * (0.65 + uEnergy * 0.55);
  c += vec3(0.95, 0.98, 1.0) * spec * 0.65;
  return c;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 1.5, 0.18 + uCam.y * 0.55, 2.85);
  vec3 target = vec3(0.0, -0.14, -0.45);
  vec3 ww = normalize(target - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.52 * ww);

  vec3 bg = uLight > 0.5 ? vec3(0.93, 0.95, 0.98) : vec3(0.014, 0.018, 0.028);
  vec3 col = bg + vec3(0.06, 0.18, 0.32) * exp(-length(uv) * 2.1) * (0.3 + uBass * 0.45);

  // Raymarch monoliths
  float tCol = 0.0, uHit = 0.0, hHit = 0.2;
  bool hitCol = false;
  for (int i = 0; i < 56; i++) {
    vec3 p = ro + rd * tCol;
    float d = mapColumns(p, uHit, hHit);
    if (d < 0.002) { hitCol = true; break; }
    if (tCol > 7.5) break;
    tCol += d * 0.82;
  }

  // Analytical floor plane at y = -0.68
  float tFloor = rd.y < -0.001 ? (-0.68 - ro.y) / rd.y : 1e5;
  bool useFloor = tFloor > 0.0 && tFloor < 9.0 && (!hitCol || tFloor < tCol);

  if (useFloor) {
    vec3 fp = ro + rd * tFloor;
    float ripple = (noise(fp.xz * 9.0 + vec2(0.0, -uTime * 1.4)) - 0.5) * 0.018;
    vec3 fn = normalize(vec3(ripple, 1.0, ripple));
    vec3 rrd = reflect(rd, fn);

    // Secondary planar reflection march into the 3D monoliths!
    float tr = 0.02, ru = 0.0, rh = 0.2;
    vec3 reflCol = bg;
    for (int j = 0; j < 34; j++) {
      vec3 rp = fp + rrd * tr;
      float d = mapColumns(rp, ru, rh);
      if (d < 0.004) {
        reflCol = shadeColumn(rp, rrd, ru, rh);
        break;
      }
      if (tr > 5.0) break;
      tr += d * 0.9;
    }
    float fres = 0.14 + 0.65 * pow(1.0 - max(dot(fn, -rd), 0.0), 3.0);
    float grid = smoothstep(0.018, 0.0, abs(fract(fp.x / 0.29 + 0.5) - 0.5)) * 0.06;
    vec3 baseFloor = uLight > 0.5 ? vec3(0.86, 0.89, 0.94) : vec3(0.018, 0.022, 0.032);
    col = mix(baseFloor + vec3(0.2, 0.65, 1.0) * grid, reflCol, fres);
    col = mix(col, bg, 1.0 - exp(-tFloor * 0.18));
  } else if (hitCol) {
    vec3 p = ro + rd * tCol;
    col = shadeColumn(p, rd, uHit, hHit);
    col = mix(col, bg, 1.0 - exp(-tCol * 0.14));
  }

  gl_FragColor = vec4(col, 1.0);
}
`,

  // 4. CYMATIC WAVE TANK — 3D Raymarched Chladni Standing-Wave Mercury Basin
  cymatics: COMMON_HEADER + `
float waveHeight(vec2 xz) {
  float r = length(xz);
  float a = atan(xz.y, xz.x);
  float mask = smoothstep(1.38, 1.08, r);
  if (mask <= 0.001) return 0.0;

  float fRing = fft(clamp(r * 0.72, 0.02, 0.95));
  float wSample = wave(clamp(r * 0.65, 0.0, 1.0));
  float m1 = 3.0 + floor(uMid * 4.0 + 0.5);
  float m2 = 6.0;

  float radial1 = cos(r * (14.0 + uBass * 6.0) - uTime * 3.4);
  float chladni = cos(m1 * a + uTime * 0.45) * sin(r * 11.5 - uTime * 2.1)
                + 0.55 * cos(m2 * a - uTime * 0.3) * cos(r * 19.0 + uTime * 2.8);

  float amp = (0.018 + uBass * 0.055 + fRing * 0.048) * radial1
            + (0.012 + uMid * 0.038 + uHigh * 0.025) * chladni
            + wSample * 0.016;
  return amp * mask;
}

float mapTank(vec3 p, out float matId) {
  matId = 0.0; // liquid surface
  float r = length(p.xz);
  float hLiq = waveHeight(p.xz);
  float dLiq = p.y - hLiq;

  // Machined containment bezel ring around radius 1.42
  vec2 ringQ = vec2(r - 1.44, p.y - 0.03);
  float dRing = length(max(abs(ringQ) - vec2(0.075, 0.085), 0.0)) - 0.015;
  if (dRing < dLiq) {
    matId = 1.0;
    return dRing;
  }
  return dLiq;
}

vec3 calcTankNorm(vec3 p) {
  float m;
  vec2 e = vec2(0.003, 0.0);
  return normalize(vec3(
    mapTank(p + e.xyy, m) - mapTank(p - e.xyy, m),
    mapTank(p + e.yxy, m) - mapTank(p - e.yxy, m),
    mapTank(p + e.yyx, m) - mapTank(p - e.yyx, m)
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uCam.x * 2.4 + uTime * 0.06;
  float pitch = 0.92 + uCam.y * 0.45;
  vec3 ro = vec3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)) * 3.42;
  vec3 ww = normalize(vec3(0.0, -0.08, 0.0) - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.65 * ww);

  vec3 bg = uLight > 0.5 ? vec3(0.94, 0.95, 0.97) : vec3(0.012, 0.016, 0.024);
  vec3 col = bg;

  float t = 0.0, mat = 0.0, hit = 0.0;
  for (int i = 0; i < 58; i++) {
    vec3 p = ro + rd * t;
    float d = mapTank(p, mat);
    if (d < 0.002) { hit = 1.0; break; }
    if (t > 6.5) break;
    t += d * 0.72;
  }

  if (hit > 0.5) {
    vec3 p = ro + rd * t;
    float r = length(p.xz);
    if (r < 1.56) {
      vec3 n = calcTankNorm(p);
      vec3 ref = reflect(rd, n);
      vec3 l1 = normalize(vec3(0.8, 1.6, 0.9));
      vec3 l2 = normalize(vec3(-1.1, 0.9, -0.8));
      float spec1 = pow(max(dot(ref, l1), 0.0), 56.0);
      float spec2 = pow(max(dot(ref, l2), 0.0), 28.0);
      float fres = 0.12 + 0.88 * pow(1.0 - max(dot(n, -rd), 0.0), 3.6);

      if (mat > 0.5) {
        // Brushed dark titanium bezel ring
        col = vec3(0.06, 0.07, 0.09) + vec3(0.75, 0.82, 0.92) * spec1 * 0.7 + vec3(0.2, 0.75, 0.9) * fres * 0.25;
      } else {
        float crest = smoothstep(0.005, 0.055, abs(p.y));
        vec3 liqBase = uLight > 0.5 ? vec3(0.76, 0.84, 0.92) : vec3(0.018, 0.032, 0.052);
        vec3 caustic = mix(vec3(0.16, 0.84, 0.82), vec3(0.32, 0.76, 1.0), clamp(r / 1.4, 0.0, 1.0));
        col = liqBase + caustic * (fres * 0.58 + crest * (0.45 + uEnergy * 0.55));
        col += vec3(1.0, 0.72, 0.30) * spec2 * (0.35 + uBass * 0.5);
        col += vec3(0.96, 0.99, 1.0) * spec1 * 1.15;
      }
    }
  }

  gl_FragColor = vec4(col, 1.0);
}
`,

  // 5. SILK RIBBON FIELD — 4K Multi-Layer Iridescent Silk Veils & Optical Bokeh Field
  xmb: COMMON_HEADER + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float pxSize = 1.5 / min(uRes.x, uRes.y);
  float t = uTime * 0.30;

  // Deep satin midnight gradient with subtle zenith luminescence
  vec3 bgTop = uLight > 0.5 ? vec3(0.88, 0.92, 0.97) : vec3(0.014, 0.036, 0.095);
  vec3 bgMid = uLight > 0.5 ? vec3(0.94, 0.96, 0.99) : vec3(0.022, 0.058, 0.135);
  vec3 bgBot = uLight > 0.5 ? vec3(0.96, 0.98, 1.00) : vec3(0.005, 0.010, 0.026);
  vec3 col = mix(bgBot, bgMid, smoothstep(0.0, 0.52, uv.y));
  col = mix(col, bgTop, smoothstep(0.52, 1.0, uv.y));

  // Soft volumetric diagonal light wash across the backdrop
  float wash = exp(-pow((p.y - p.x * 0.25 + 0.06) * 2.4, 2.0));
  col += (uLight > 0.5 ? vec3(-0.04, -0.02, 0.02) : vec3(0.025, 0.075, 0.14)) * wash * (0.7 + uEnergy * 0.5);

  // 9 parallax silk ribbons with woven gossamer sheen & analytical slope anti-aliasing
  for (int i = 0; i < 9; i++) {
    float fi = float(i);
    float u = fi / 8.0;
    float depth = 1.0 - u * 0.52;
    float xFreq = 1.65 + fi * 0.28;
    float phase = t * (0.58 + fi * 0.11) + uCam.x * (1.2 + u * 1.4) + fi * 0.88;
    float wSample = wave(clamp(uv.x * 0.86 + fi * 0.015, 0.0, 1.0));
    float fSample = fft(clamp(abs(uv.x - 0.5) * 1.6 + u * 0.12, 0.02, 0.94));

    float amp1 = (0.14 + uBass * 0.10) * depth;
    float yCenter = sin(p.x * xFreq + phase) * amp1
                  + cos(p.x * (1.05 + fi * 0.12) - t * 0.42 + fi * 0.9) * 0.068 * depth
                  + wSample * (0.032 + uMid * 0.068) * depth
                  + (u - 0.5) * 0.14 + uCam.y * (0.18 + u * 0.16);

    float slope = cos(p.x * xFreq + phase) * xFreq * amp1
                - sin(p.x * (1.05 + fi * 0.12) - t * 0.42 + fi * 0.9) * (1.05 + fi * 0.12) * 0.068 * depth;
    float dist = abs(p.y - yCenter) / sqrt(1.0 + slope * slope);

    float thickness = (0.058 + fSample * 0.065) * depth;
    float body = exp(-dist / max(0.008, thickness));
    // Micro silk-weave interference shimmer inside the ribbon fold
    float weave = 0.72 + 0.28 * sin(p.x * 38.0 + dist * 65.0 - t * 2.2 + fi * 1.7);
    float crest = smoothstep(pxSize * 2.4, 0.0, dist);
    float rimGlow = exp(-dist * 34.0) * 0.45;

    // Thin-film iridescent silk palette (cerulean -> pearl cyan -> warm champagne gold)
    vec3 ribCol = mix(vec3(0.22, 0.74, 1.0), vec3(0.68, 0.88, 1.0), smoothstep(0.0, 0.55, u));
    ribCol = mix(ribCol, vec3(1.0, 0.80, 0.52), smoothstep(0.48, 1.0, u));
    ribCol += vec3(0.14, 0.08, 0.22) * sin(p.x * 2.5 + fi) * 0.35;

    float contrib = (body * 0.14 * weave + rimGlow * 0.22 + crest * 0.58) * (0.68 + uEnergy * 0.55 + fSample * 0.45);
    if (uLight > 0.5) {
      col = mix(col, ribCol * 0.52, clamp(contrib * 0.55, 0.0, 0.78));
    } else {
      col += ribCol * contrib * depth;
    }
  }

  // Drifting out-of-focus optical bokeh motes in foreground & midground
  for (int m = 0; m < 16; m++) {
    float fm = float(m);
    vec2 seed = hash22(vec2(fm * 3.17, fm * 7.31 + 1.4));
    float mx = fract(seed.x + uTime * (0.012 + seed.y * 0.018)) * 2.2 - 1.1;
    float my = (seed.y - 0.5) * 0.92 + sin(uTime * 0.5 + fm * 2.1) * 0.06;
    float mr = 0.010 + fract(seed.x * 5.7) * 0.026;
    float md = length(p - vec2(mx, my));
    float bokeh = smoothstep(mr, mr * 0.32, md) * (0.45 + 0.55 * smoothstep(mr * 0.2, mr * 0.88, md));
    float spark = fft(clamp(seed.x, 0.04, 0.94));
    vec3 bCol = mix(vec3(0.45, 0.85, 1.0), vec3(1.0, 0.86, 0.62), fract(fm * 0.37));
    if (uLight < 0.5) {
      col += bCol * bokeh * (0.08 + spark * 0.16 + uHigh * 0.08);
    }
  }

  // Optional crisp harmonic ribbon trace along lower horizon
  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.98));
    float wv = wave(clamp(uv.x, 0.02, 0.98)) * 0.032;
    float yEq = -0.37 + sp * 0.085 + wv;
    float eqTrace = exp(-abs(p.y - yEq) * 140.0);
    col += vec3(0.48, 0.90, 1.0) * eqTrace * (0.42 + sp * 0.75);
  }

  col *= 1.0 - 0.18 * dot(p, p);
  vec3 mapped = uLight > 0.5 ? clamp(col, 0.0, 1.0) : acesToneMap(col * 1.08);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  // 6. BOREALIS SKY — Volumetric Arctic Ray Curtains & Fjord Mirror Water
  aurora: COMMON_HEADER + `
vec3 evalAurora(vec2 dir, float audioLift) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 20; i++) {
    float fi = float(i) / 19.0;
    float z = 1.1 + fi * 2.6;
    vec2 ap = vec2(dir.x * z * 1.4, z * 0.65);
    float sway = sin(ap.x * 1.8 + uTime * 0.28 + z) * 0.28 + fbm(ap * 1.6 + vec2(uTime * 0.12, -uTime * 0.08)) * 0.55;
    float curtain = exp(-abs(dir.y * z - 0.52 - sway * 0.42) * (9.5 - audioLift * 3.0));
    float rays = 0.45 + 0.55 * sin(ap.x * 16.0 + sway * 9.0 - uTime * 1.1);
    float fBin = fft(clamp(abs(dir.x) * 0.85 + 0.05, 0.02, 0.94));
    vec3 cAlt = mix(vec3(0.10, 0.95, 0.56), vec3(0.18, 0.68, 0.98), fi);
    cAlt = mix(cAlt, vec3(0.88, 0.28, 0.46), smoothstep(0.68, 1.0, fi) * 0.55);
    sum += cAlt * curtain * rays * (0.044 + fBin * 0.068) * (1.0 - fi * 0.42);
  }
  return sum;
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  p.x += uCam.x * 0.35;
  float horizon = -0.14 + uCam.y * 0.15;

  bool isWater = p.y < horizon;
  vec2 skyP = vec2(p.x, isWater ? (horizon + (horizon - p.y) * 0.85) : p.y);
  if (isWater) {
    float z = 0.22 / max(0.006, horizon - p.y);
    skyP.x += (noise(vec2(p.x * 28.0, z * 5.0 - uTime * 2.0)) - 0.5) * 0.036;
  }

  float skyH = max(0.0, skyP.y - horizon);
  vec3 sky = mix(vec3(0.024, 0.055, 0.095), vec3(0.005, 0.010, 0.024), smoothstep(0.0, 0.65, skyH));
  if (!isWater) {
    sky += starField(skyP) * smoothstep(0.06, 0.28, skyH);
  }

  vec3 aur = evalAurora(vec2(skyP.x, skyH + 0.08), uBass * 0.7 + uEnergy * 0.4) * (0.90 + uBass * 0.68);
  vec3 col = sky + aur;

  // Silhouetted Arctic mountain ridge along horizon with subtle rim moonlight
  float mtn = (fbm(vec2(skyP.x * 3.4 + 2.1, 1.4)) * 0.09 + ridged3(vec3(skyP.x * 6.5, 1.2, 0.5)) * 0.065)
            * smoothstep(0.0, 0.18, abs(skyP.x) + 0.08);
  if (!isWater && p.y < horizon + mtn) {
    float snowRim = smoothstep(0.015, 0.0, (horizon + mtn) - p.y);
    col = vec3(0.007, 0.011, 0.020) + vec3(0.08, 0.24, 0.22) * snowRim * (0.35 + uMid * 0.5);
  } else if (isWater) {
    float dy = horizon - p.y;
    float fres = 0.28 + 0.62 * exp(-dy * 5.2);
    col = mix(vec3(0.005, 0.011, 0.022), col, fres);
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(p.x * 0.55 + 0.5, 0.02, 0.98));
    float yLine = horizon - 0.008 + sp * 0.055;
    col += vec3(0.18, 0.98, 0.74) * exp(-abs(p.y - yLine) * 145.0) * (0.36 + sp * 0.65);
  }

  if (uLight > 0.5) {
    col = mix(vec3(0.92, 0.95, 0.98), vec3(0.08, 0.48, 0.52), clamp(length(aur) * 0.85, 0.0, 0.85));
  }
  vec3 outCol = uLight > 0.5 ? clamp(col, 0.0, 1.0) : acesToneMap(col * 1.12);
  outCol += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(outCol, 1.0);
}
`,

  // 7. OPTICAL DISPERSION PRISM — Live 3D Rotating BK7 Crystal Prism, Snell Refraction & 18-Band Cauchy Dispersion
  prism: COMMON_HEADER + `
vec3 spectralColor(float u) {
  vec3 c0 = vec3(1.00, 0.12, 0.10);
  vec3 c1 = vec3(1.00, 0.46, 0.06);
  vec3 c2 = vec3(1.00, 0.88, 0.16);
  vec3 c3 = vec3(0.14, 0.96, 0.42);
  vec3 c4 = vec3(0.06, 0.86, 1.00);
  vec3 c5 = vec3(0.18, 0.42, 1.00);
  vec3 c6 = vec3(0.58, 0.16, 1.00);
  float s = clamp(u, 0.0, 1.0) * 6.0;
  if (s < 1.0) return mix(c0, c1, s);
  if (s < 2.0) return mix(c1, c2, s - 1.0);
  if (s < 3.0) return mix(c2, c3, s - 2.0);
  if (s < 4.0) return mix(c3, c4, s - 3.0);
  if (s < 5.0) return mix(c4, c5, s - 4.0);
  return mix(c5, c6, s - 5.0);
}

void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 pan = vec2(uCam.x * 0.015, uCam.y * 0.012);
  vec2 puv = plateCoverUv(suv, pan, 1.03);

  // 1. High-resolution photographic Thorlabs black-anodized optical bench & stationary BK7 glass prism
  vec3 col;
  if (uHasPlate > 0.5) {
    col = samplePlateSharp(puv, 0.28);
    // Deepen lab ambiance slightly so the optical laser and dispersed spectrum blaze realistically
    col *= 0.92;
  } else {
    col = vec3(0.014, 0.018, 0.026);
  }

  // Exact photographic prism coordinates in plateCoverUv space (stationary, rock-solid on bench!)
  vec2 entryP = vec2(0.395, 0.525);
  vec2 exitP  = vec2(0.605, 0.510);

  // 2. Incoming coherent white-blue laser beam from far left into left crystal facet
  if (puv.x <= entryP.x + 0.015) {
    float dx = max(0.0, entryP.x - puv.x);
    float waveMod = uShowEqLine > 0.5 ? wave(clamp(1.0 - dx * 2.1, 0.02, 0.98)) * (0.002 + uBass * 0.007) : 0.0;
    float yBeam = entryP.y - dx * 0.16 + waveMod;
    float dIn = abs(puv.y - yBeam);
    float inMask = smoothstep(entryP.x + 0.015, entryP.x - 0.008, puv.x);
    float core = exp(-dIn * 360.0) * (1.75 + uEnergy * 0.85);
    float halo = exp(-dIn * 52.0) * (0.28 + uEnergy * 0.42);
    // Real airborne lab dust motes glinting as they drift through the laser beam
    vec2 dGrid = vec2(puv.x * 96.0 - uFlow * 1.4, puv.y * 54.0);
    vec2 dc = floor(dGrid), df = fract(dGrid) - 0.5;
    float mote = smoothstep(0.22, 0.02, length(df)) * step(0.89, hash(dc)) * exp(-dIn * 78.0);
    col += vec3(0.95, 0.985, 1.0) * (core + halo + mote * 0.95) * inMask;
  }

  // Entry facet reflection flare & subtle optical glint
  float entryFlare = exp(-length((puv - entryP) * vec2(1.77, 1.0)) * 34.0);
  col += vec3(0.96, 0.99, 1.0) * entryFlare * (0.52 + uEnergy * 0.65);

  // 3. Internal BK7 crystal caustic dispersion inside the stationary glass body
  float inPrism = smoothstep(entryP.x - 0.012, entryP.x + 0.012, puv.x)
                * smoothstep(exitP.x + 0.012, exitP.x - 0.012, puv.x)
                * smoothstep(0.23, 0.27, puv.y)
                * smoothstep(0.79, 0.75, puv.y);
  if (inPrism > 0.001) {
    float prog = clamp((puv.x - entryP.x) / max(0.01, exitP.x - entryP.x), 0.0, 1.0);
    vec3 internalBeam = vec3(0.0);
    for (int k = 0; k < 9; k++) {
      float u = float(k) / 8.0;
      float yi = mix(entryP.y, exitP.y - (u - 0.35) * 0.095, prog);
      float bi = fft(0.04 + u * 0.88);
      internalBeam += spectralColor(u) * exp(-abs(puv.y - yi) / (0.006 + prog * 0.024)) * (0.14 + bi * 0.36);
    }
    // Subtle vertical prism facet shimmer reacting to high frequencies
    float facetEdge = exp(-abs(puv.x - 0.50) * 95.0) * (0.18 + uHigh * 0.45);
    col += (internalBeam + vec3(0.72, 0.90, 1.0) * facetEdge) * inPrism * 0.85;
  }

  // 4. Emerging 24-wavelength Cauchy rainbow spectral fan + real metal bench caustic reflection
  if (puv.x >= exitP.x - 0.015) {
    float dx = max(0.0, puv.x - exitP.x);
    float outMask = smoothstep(exitP.x - 0.015, exitP.x + 0.012, puv.x);
    vec3 fan = vec3(0.0);
    for (int b = 0; b < 24; b++) {
      float u = float(b) / 23.0;
      float mag = fft(0.03 + u * 0.90);
      float bend = pow(u, 1.22);
      float slope = 0.22 - bend * (0.92 + uBass * 0.10);
      float yRay = exitP.y - (u - 0.35) * 0.088 + dx * slope;
      float dRay = abs(puv.y - yRay);
      float spread = 0.004 + dx * (0.034 + mag * 0.018);
      float beam = exp(-dRay / spread);
      float core = exp(-dRay * (165.0 / (1.0 + dx * 3.8))) * (0.22 + mag * 0.85);
      fan += spectralColor(u) * (beam * (0.055 + mag * 0.16) + core * 0.14);
    }
    col += fan * outMask * exp(-dx * 0.35);

    // Physical colored caustic reflection cast across the scratched anodized steel bench surface below!
    float benchMask = smoothstep(0.46, 0.20, puv.y) * smoothstep(exitP.x - 0.02, exitP.x + 0.06, puv.x);
    if (benchMask > 0.001) {
      float fanU = clamp((0.46 - puv.y) / 0.38 + (puv.x - exitP.x) * 0.18, 0.0, 1.0);
      float bandF = fft(0.04 + fanU * 0.88);
      float surfLum = dot(col, vec3(0.3, 0.59, 0.11));
      // Modulate by real metallic micro-scratches & highlight luminance so threaded holes stay dark!
      float metalCatch = smoothstep(0.04, 0.24, surfLum);
      col += spectralColor(fanU) * benchMask * metalCatch * (0.14 + bandF * 0.42) * exp(-dx * 1.1);
    }
  }

  gl_FragColor = vec4(acesToneMap(col * 1.05), 1.0);
}
`,

  // 8. GRAVITATIONAL SINGULARITY — Relativistic Lensing, Photon Ring & Doppler Spectral Disk
  singularity: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);

  // Camera orbit around tilted relativistic accretion plane
  float yaw = uCam.x * 2.2 + uTime * 0.05;
  float tilt = 0.24 + uCam.y * 0.48;
  vec3 ro = vec3(sin(yaw) * cos(tilt), sin(tilt), cos(yaw) * cos(tilt)) * 3.85;
  vec3 ww = normalize(-ro);
  vec3 uu = normalize(cross(ww, normalize(vec3(0.14, 1.0, 0.0))));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.65 * ww);

  vec3 pos = ro;
  vec3 dir = rd;
  float rs = 0.34 + uBass * 0.025; // Schwarzschild horizon radius
  vec3 diskAccum = vec3(0.0);
  float alphaAccum = 0.0;
  bool swallowed = false;
  float minR = 100.0;

  // Geodesic gravitational ray deflection + equatorial disk crossing integration
  for (int i = 0; i < 68; i++) {
    float r = length(pos);
    minR = min(minR, r);
    if (r < rs) {
      swallowed = true;
      break;
    }
    if (r > 7.5) break;

    float stepLen = clamp(r * 0.085, 0.022, 0.24);
    // Gravitational deflection d(dir)/ds ~ -1.5 * rs * pos / r^3
    vec3 accel = -pos * (0.48 * rs / max(0.02, r * r * r));
    vec3 nextDir = normalize(dir + accel * stepLen);
    vec3 nextPos = pos + nextDir * stepLen;

    // Check equatorial accretion plane crossing (pos.y * nextPos.y <= 0) + volumetric disk haze
    if (pos.y * nextPos.y <= 0.0 || abs(nextPos.y) < 0.028) {
      float tCross = abs(pos.y - nextPos.y) > 1e-5 ? clamp(pos.y / (pos.y - nextPos.y), 0.0, 1.0) : 0.5;
      vec3 hitP = mix(pos, nextPos, tCross);
      float dR = length(hitP.xz);
      if (dR > rs * 1.42 && dR < 2.15) {
        float uDisk = clamp((dR - rs * 1.42) / (2.15 - rs * 1.42), 0.0, 1.0);
        float specBand = fft(clamp(pow(uDisk, 1.25) * 0.92 + 0.02, 0.02, 0.96));
        float angle = atan(hitP.z, hitP.x);
        float omega = 2.6 / pow(max(0.35, dR), 1.35);
        float spiral = fbm(vec2(dR * 7.5, angle * 3.0 - uTime * omega));
        float rings = 0.55 + 0.45 * sin(dR * 36.0 - uTime * 3.2 + spiral * 4.0);

        // Relativistic Doppler beaming: tangent velocity vs ray direction
        vec3 velDir = normalize(vec3(-hitP.z, 0.0, hitP.x));
        float doppler = clamp(1.0 - dot(velDir, nextDir) * 0.62, 0.35, 1.85);
        float radialFade = smoothstep(rs * 1.42, rs * 1.72, dR) * (1.0 - smoothstep(1.55, 2.15, dR));

        vec3 hotCore = vec3(0.95, 0.98, 1.00);
        vec3 midGold = vec3(1.00, 0.72, 0.26);
        vec3 outerEmber = vec3(0.92, 0.30, 0.14);
        vec3 baseCol = mix(hotCore, midGold, smoothstep(0.0, 0.45, uDisk));
        baseCol = mix(baseCol, outerEmber, smoothstep(0.45, 1.0, uDisk));
        // Blue-white shift on approaching side
        baseCol = mix(baseCol, vec3(0.56, 0.88, 1.0), clamp((doppler - 1.05) * 0.55, 0.0, 0.55));

        float weight = (pos.y * nextPos.y <= 0.0) ? 0.82 : 0.14;
        float dens = radialFade * rings * (0.32 + specBand * 1.15) * pow(doppler, 2.2) * weight;
        diskAccum += baseCol * dens * (1.0 - alphaAccum);
        alphaAccum = clamp(alphaAccum + dens * 0.42, 0.0, 0.96);
      }
    }

    pos = nextPos;
    dir = nextDir;
  }

  vec3 bg = uLight > 0.5 ? vec3(0.93, 0.95, 0.98) : vec3(0.005, 0.008, 0.016);
  if (!swallowed && uLight < 0.5) {
    // Gravitationally lensed Einstein-ring starfield along bent exit ray!
    vec2 skyUv = vec2(atan(dir.x, -dir.z) * 0.65, dir.y * 1.1);
    bg += starField(skyUv) * (1.0 - alphaAccum * 0.75);
  } else if (swallowed) {
    bg = uLight > 0.5 ? vec3(0.06, 0.08, 0.12) : vec3(0.0);
  }

  // Razor-sharp relativistic photon ring hugging shadow boundary
  float photonRing = exp(-abs(minR - rs * 1.46) * 48.0) * (0.75 + uEnergy * 0.85 + uHigh * 0.65);
  vec3 col = bg + diskAccum + vec3(1.0, 0.86, 0.58) * photonRing;

  col = col / (1.0 + col * 0.26);
  gl_FragColor = vec4(pow(max(col, 0.0), vec3(0.93)), 1.0);
}
`,

  // 9. KINETIC PENDULUM MATRIX — Architectural Gallery of 81 Brass & Titanium Wave Spheres
  kinetic: COMMON_HEADER + `
float sphereHeight(vec2 id) {
  vec2 normId = id / 4.0; // [-1 .. +1]
  float r = length(normId);
  float uSpec = clamp(r * 0.68 + 0.04, 0.02, 0.94);
  float fVal = fft(uSpec);
  float wVal = wave(clamp(normId.x * 0.5 + 0.5, 0.0, 1.0));
  float ripple = cos(r * 5.2 - uTime * 2.4) * (0.18 + uBass * 0.28)
               + sin(normId.x * 3.1 + uTime * 1.5) * cos(normId.y * 3.1 - uTime * 1.2) * (0.10 + uMid * 0.18);
  return 0.06 + ripple + (fVal - 0.35) * 0.42 + wVal * 0.08;
}

float mapKinetic(vec3 p, out vec2 hitId) {
  hitId = vec2(0.0);
  float cell = 0.36;
  vec2 gid = clamp(floor(p.xz / cell + 0.5), -4.0, 4.0);
  float d = 1e5;

  // Evaluate 3x3 neighbor cells so large vertical wave gradients never clip sphere SDFs!
  for (int dx = -1; dx <= 1; dx++) {
    for (int dz = -1; dz <= 1; dz++) {
      vec2 cid = clamp(gid + vec2(float(dx), float(dz)), -4.0, 4.0);
      float hY = sphereHeight(cid);
      vec3 spCenter = vec3(cid.x * cell, hY, cid.y * cell);
      float sdSp = length(p - spCenter) - 0.092;

      // Gossamer vertical suspension wire above each sphere up to gallery ceiling y = 1.55
      vec2 wireDelta = p.xz - spCenter.xz;
      float sdWire = max(length(wireDelta) - 0.0055, max(spCenter.y - p.y, p.y - 1.55));
      float dCell = min(sdSp, sdWire);
      if (dCell < d) {
        d = dCell;
        hitId = cid;
      }
    }
  }
  return d;
}

vec3 calcKineticNorm(vec3 p) {
  vec2 dummy;
  vec2 e = vec2(0.0022, 0.0);
  return normalize(vec3(
    mapKinetic(p + e.xyy, dummy) - mapKinetic(p - e.xyy, dummy),
    mapKinetic(p + e.yxy, dummy) - mapKinetic(p - e.yxy, dummy),
    mapKinetic(p + e.yyx, dummy) - mapKinetic(p - e.yyx, dummy)
  ));
}

vec3 galleryLight(vec3 ref, vec3 n) {
  float hemi = 0.5 + 0.5 * n.y;
  float softbox1 = smoothstep(0.18, 0.88, ref.y) * smoothstep(0.88, 0.12, abs(ref.x));
  float softbox2 = pow(max(dot(ref, normalize(vec3(-0.85, 0.52, 0.82))), 0.0), 6.0);
  float warmSide = pow(max(dot(ref, normalize(vec3(0.95, 0.35, -0.55))), 0.0), 5.0);
  vec3 env = mix(vec3(0.09, 0.11, 0.15), vec3(0.28, 0.34, 0.44), hemi);
  env += vec3(0.98, 0.99, 1.0) * softbox1 * 1.45;
  env += vec3(0.38, 0.84, 1.0) * softbox2 * 0.92;
  env += vec3(1.0, 0.78, 0.40) * warmSide * (0.88 + uEnergy * 0.55);
  return env;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = 0.62 + uCam.x * 2.1 + uTime * 0.055;
  float pitch = 0.42 + uCam.y * 0.38;
  vec3 ro = vec3(sin(yaw) * cos(pitch), sin(pitch) + 0.22, cos(yaw) * cos(pitch)) * 4.35;
  vec3 ww = normalize(vec3(0.0, -0.04, 0.0) - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.72 * ww);

  vec3 bg = uLight > 0.5 ? vec3(0.93, 0.94, 0.97) : vec3(0.016, 0.021, 0.032);
  vec3 col = bg + vec3(0.10, 0.18, 0.28) * exp(-length(uv) * 1.8) * 0.42;

  float t = 0.0, hit = 0.0;
  vec2 hitId = vec2(0.0);
  for (int i = 0; i < 68; i++) {
    vec3 p = ro + rd * t;
    float d = mapKinetic(p, hitId);
    if (d < 0.0018) { hit = 1.0; break; }
    if (t > 9.0) break;
    t += d * 0.76;
  }

  // Polished dark gallery floor at y = -0.68
  if (rd.y < -0.002) {
    float tf = (-0.68 - ro.y) / rd.y;
    if (tf > 0.0 && tf < 11.0 && (hit < 0.5 || tf < t)) {
      vec3 fp = ro + rd * tf;
      float checker = smoothstep(0.016, 0.0, abs(fract(fp.x / 0.36 + 0.5) - 0.5)) * 0.055
                    + smoothstep(0.016, 0.0, abs(fract(fp.z / 0.36 + 0.5) - 0.5)) * 0.055;
      float poolGlow = exp(-dot(fp.xz, fp.xz) * 0.26) * (0.16 + uBass * 0.26);
      vec3 floorCol = (uLight > 0.5 ? vec3(0.86, 0.88, 0.92) : vec3(0.022, 0.028, 0.038))
                    + vec3(0.96, 0.80, 0.46) * poolGlow + vec3(0.35, 0.78, 1.0) * checker;
      col = mix(floorCol, bg, 1.0 - exp(-tf * 0.12));
    }
  }

  if (hit > 0.5) {
    vec3 p = ro + rd * t;
    vec3 n = calcKineticNorm(p);
    vec3 ref = reflect(rd, n);
    float fres = 0.18 + 0.82 * pow(1.0 - max(dot(n, -rd), 0.0), 3.0);

    // Alternating lathe-turned solid brass and brushed titanium spheres
    float isBrass = mod(abs(hitId.x + hitId.y), 2.0);
    vec3 metalTint = mix(vec3(0.80, 0.86, 0.95), vec3(1.0, 0.80, 0.44), isBrass);
    float hNorm = clamp((p.y + 0.32) / 0.78, 0.0, 1.0);
    vec3 env = galleryLight(ref, n);
    vec3 key = normalize(vec3(0.65, 1.45, 1.05));
    float spec = pow(max(dot(ref, key), 0.0), 54.0);

    col = metalTint * env * (0.68 + fres * 0.58);
    col += mix(vec3(0.28, 0.84, 1.0), vec3(1.0, 0.86, 0.46), hNorm) * (0.12 + hNorm * 0.16 + uHigh * 0.22) * (0.45 + fres);
    col += vec3(1.0, 0.98, 0.92) * spec * 1.15;
    col = mix(col, bg, 1.0 - exp(-t * 0.085));
  }

  col = col / (1.0 + col * 0.18);
  gl_FragColor = vec4(pow(max(col, 0.0), vec3(0.95)), 1.0);
}
`,
  aero: COMMON_HEADER + `
float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

float mapAero(vec3 p, out vec2 idOut) {
  float pulse = 0.055 * uBass + 0.032 * fft(0.14);
  vec3 qp = p - vec3(0.0, 0.28 + sin(uTime * 1.1) * 0.06, 0.0);
  float disp = sin(qp.x * 5.0 + uTime * 1.8) * sin(qp.y * 5.0 - uTime * 1.5) * (0.025 + 0.045 * fft(0.28));
  float core = length(qp) - (0.58 + pulse) + disp;
  float d = core;
  float matId = 0.0;

  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float ang = uTime * (0.42 + fi * 0.07) + fi * 1.25664;
    float orbitR = 1.28 + 0.16 * sin(fi * 1.7 + uTime * 0.9);
    float freqSample = fft(0.10 + fi * 0.16);
    vec3 orbPos = vec3(
      cos(ang) * orbitR,
      0.24 + sin(uTime * 1.3 + fi * 2.1) * 0.22 + freqSample * 0.20,
      sin(ang) * orbitR
    );
    float orbR = 0.22 + 0.06 * freqSample + 0.03 * sin(fi * 3.1);
    float dOrb = length(p - orbPos) - orbR;
    if (dOrb < d) matId = 1.0 + mod(fi, 2.0);
    d = smin(d, dOrb, 0.24);
  }

  // Floating small aqua droplets
  for (int j = 0; j < 4; j++) {
    float fj = float(j);
    float a2 = -uTime * 0.55 + fj * 1.5708 + 0.4;
    vec3 dropP = vec3(cos(a2) * 1.85, -0.05 + fract(uTime * 0.12 + fj * 0.27) * 1.15, sin(a2) * 1.85);
    float dDrop = length(p - dropP) - (0.085 + 0.035 * uHigh);
    if (dDrop < d) matId = 3.0;
    d = min(d, dDrop);
  }

  idOut = vec2(matId, d);
  return d;
}

vec3 calcAeroNorm(vec3 p) {
  vec2 dm;
  vec2 e = vec2(0.0028, 0.0);
  return normalize(vec3(
    mapAero(p + e.xyy, dm) - mapAero(p - e.xyy, dm),
    mapAero(p + e.yxy, dm) - mapAero(p - e.yxy, dm),
    mapAero(p + e.yyx, dm) - mapAero(p - e.yyx, dm)
  ));
}

vec3 aeroSky(vec3 rd) {
  float h = clamp(rd.y, 0.0, 1.0);
  vec3 sunDir = normalize(vec3(0.45, 0.38, 0.80));
  float sunAmt = max(dot(rd, sunDir), 0.0);

  vec3 zenith = uLight > 0.5 ? vec3(0.02, 0.46, 0.88) : vec3(0.02, 0.18, 0.46);
  vec3 horizon = uLight > 0.5 ? vec3(0.68, 0.94, 1.00) : vec3(0.06, 0.52, 0.78);
  vec3 col = mix(horizon, zenith, pow(h, 0.62));

  // Rolling distant Bliss emerald hills above horizon
  if (rd.y >= -0.005) {
    float angAz = atan(rd.z, rd.x);
    float ridge = 0.075 + 0.052 * sin(angAz * 2.5 + 0.7) + 0.026 * cos(angAz * 5.0 - 1.1);
    if (rd.y < ridge) {
      float shade = clamp((rd.y / max(0.001, ridge)), 0.0, 1.0);
      vec3 emerald = mix(vec3(0.04, 0.50, 0.24), vec3(0.48, 0.92, 0.24), 0.35 + 0.65 * shade);
      col = mix(emerald, col, smoothstep(ridge - 0.016, ridge, rd.y));
    }
  }

  // Soft Aero sky clouds & lens bloom
  float cldU = rd.x / max(0.08, rd.y + 0.16);
  float cldV = rd.z / max(0.08, rd.y + 0.16) + uTime * 0.04;
  float cld = smoothstep(0.46, 0.85, noise(vec2(cldU * 1.4, cldV * 1.4)) * 0.7 + noise(vec2(cldU * 3.1, cldV * 3.1)) * 0.3);
  col = mix(col, vec3(0.96, 0.99, 1.0), cld * smoothstep(0.04, 0.42, h) * 0.58);

  col += vec3(1.0, 0.98, 0.88) * pow(sunAmt, 14.0) * (0.45 + 0.25 * uEnergy);
  col += vec3(0.55, 0.95, 1.0) * pow(sunAmt, 3.5) * 0.24;
  return col;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = 0.38 + uCam.x * 2.1 + uTime * 0.08;
  float pitch = clamp(0.05 + uCam.y * 0.30, -0.06, 0.52);
  vec3 ro = vec3(sin(yaw) * cos(pitch), sin(pitch) + 0.09, cos(yaw) * cos(pitch)) * 3.85;
  vec3 ww = normalize(vec3(0.0, 0.24, 0.0) - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.65 * ww);

  vec3 col = aeroSky(vec3(rd.x, max(rd.y, 0.002), rd.z));

  float t = 0.0, hit = 0.0;
  vec2 hitId = vec2(0.0);
  for (int i = 0; i < 64; i++) {
    vec3 p = ro + rd * t;
    float d = mapAero(p, hitId);
    if (d < 0.0022) { hit = 1.0; break; }
    if (t > 10.5) break;
    t += d * 0.78;
  }

  // Undulating audio-reactive Aero turquoise water plane at y = -0.62
  if (rd.y < -0.002) {
    float tw = (-0.62 - ro.y) / rd.y;
    if (tw > 0.0 && tw < 28.0 && (hit < 0.5 || tw < t)) {
      vec3 wp = ro + rd * tw;
      float rDist = length(wp.xz);
      float specMod = fft(clamp(rDist * 0.14, 0.0, 0.95));
      float ripple = sin(rDist * 7.5 - uTime * 3.8) * (0.015 + 0.035 * specMod)
                   + cos(wp.x * 3.4 + wp.z * 2.9 + uTime * 1.9) * 0.012;
      vec3 wn = normalize(vec3(ripple * (wp.x / max(0.2, rDist)), 1.0, ripple * (wp.z / max(0.2, rDist))));
      vec3 rRay = reflect(rd, wn);
      vec3 rSky = aeroSky(vec3(rRay.x, max(rRay.y, 0.02), rRay.z));
      float fresW = 0.18 + 0.82 * pow(1.0 - max(dot(wn, -rd), 0.0), 4.0);
      vec3 waterBase = vec3(0.02, 0.54, 0.68) + vec3(0.18, 0.85, 0.62) * exp(-rDist * 0.35) * (0.28 + uBass * 0.45);
      float caustic = pow(max(0.0, sin(wp.x * 4.5 + uTime) * sin(wp.z * 4.5 - uTime * 1.2)), 4.0);
      vec3 wCol = mix(waterBase + vec3(0.45, 0.98, 1.0) * caustic * 0.25, rSky, fresW);
      float wFog = 1.0 - exp(-tw * 0.075);
      col = mix(wCol, aeroSky(vec3(rd.x, 0.03, rd.z)), clamp(wFog, 0.0, 1.0));
    }
  }

  if (hit > 0.5) {
    vec3 p = ro + rd * t;
    vec3 n = calcAeroNorm(p);
    vec3 ref = reflect(rd, n);
    vec3 skyRef = aeroSky(vec3(ref.x, max(ref.y, 0.04), ref.z));
    float fres = 0.12 + 0.88 * pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
    vec3 sunDir = normalize(vec3(0.45, 0.55, 0.78));
    float spec = pow(max(dot(ref, sunDir), 0.0), 48.0);
    vec3 tint = hitId.x < 0.5
      ? mix(vec3(0.16, 0.84, 1.0), vec3(0.55, 0.96, 0.48), 0.5 + 0.5 * n.y)
      : (hitId.x < 1.5 ? vec3(0.06, 0.74, 0.98) : (hitId.x < 2.5 ? vec3(0.32, 0.90, 0.42) : vec3(0.76, 0.96, 1.0)));
    float innerGlow = 0.38 + 0.62 * max(0.0, dot(n, normalize(vec3(0.0, 0.7, 0.5))));
    vec3 glass = mix(tint * innerGlow * 0.65, skyRef * 1.06, fres);
    glass += tint * (0.18 + 0.36 * fft(clamp(0.15 + hitId.x * 0.22, 0.0, 0.9))) * (1.0 - fres);
    glass += vec3(1.0) * spec * 1.25;
    col = mix(glass, aeroSky(vec3(rd.x, 0.05, rd.z)), 1.0 - exp(-t * 0.045));
  }

  col = col / (1.0 + col * 0.14);
  gl_FragColor = vec4(pow(max(col, 0.0), vec3(0.95)), 1.0);
}
`,

  // 11. MOONLIT SPRUCE TREEHOUSE — Centerpiece 32-Band Canopy Aurora Spectrum & Stereo Canyon Waveform
  treehouse: COMMON_HEADER + `
void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 pan = vec2(uCam.x * 0.022 + sin(uTime * 0.14) * 0.004, uCam.y * 0.015);
  vec2 puv = plateCoverUv(suv, pan, 1.05);

  vec3 bg = uHasPlate > 0.5 ? samplePlateSharp(puv, 0.24) : mix(vec3(0.02, 0.04, 0.08), vec3(0.06, 0.12, 0.18), suv.y);
  float centerDim = exp(-dot((suv - vec2(0.51, 0.52)) * vec2(1.5, 1.3), (suv - vec2(0.51, 0.52)) * vec2(1.5, 1.3)));
  vec3 col = bg * mix(1.0, 0.62, centerDim * 0.65);

  float inOpen = smoothstep(0.24, 0.30, puv.x) * smoothstep(0.78, 0.72, puv.x) * smoothstep(0.14, 0.22, puv.y) * smoothstep(0.94, 0.86, puv.y);

  // 1. Centerpiece 32-Band Luminous Pine-Canopy Lantern & Aurora Spectrum framed inside the cedar deck opening
  if (suv.x > 0.22 && suv.x < 0.80 && suv.y > 0.18 && suv.y < 0.86) {
    float nx = (suv.x - 0.22) / 0.58;
    float bIdx = floor(nx * 32.0);
    float cell = fract(nx * 32.0);
    float u = (bIdx + 0.5) / 32.0;
    float fBin = clamp(0.02 + pow(u, 1.18) * 0.88, 0.02, 0.95);
    float amp = fft(fBin);
    float peak = max(amp, max(fft(clamp(fBin - 0.015, 0.01, 0.96)), fft(clamp(fBin + 0.015, 0.01, 0.96))) * 0.95);

    float baseY = 0.26;
    float barTop = baseY + 0.025 + pow(amp, 0.84) * 0.44;
    float capY = baseY + 0.025 + pow(peak, 0.84) * 0.44 + 0.018;
    float colMask = smoothstep(0.12, 0.26, cell) * smoothstep(0.88, 0.74, cell);
    float inBar = smoothstep(baseY - 0.004, baseY + 0.004, suv.y) * smoothstep(barTop + 0.006, barTop - 0.004, suv.y) * colMask;
    float seg = smoothstep(0.16, 0.32, fract((suv.y - baseY) * 44.0));
    float hNorm = clamp((suv.y - baseY) / max(0.01, barTop - baseY), 0.0, 1.0);

    vec3 barCol = mix(vec3(0.14, 0.88, 0.68), vec3(1.0, 0.78, 0.32), u * 0.55 + hNorm * 0.55);
    col += barCol * inBar * (0.45 + 0.55 * seg) * (0.65 + amp * 1.15);
    // Floating amber peak cap
    float inCap = smoothstep(0.007, 0.002, abs(suv.y - capY)) * colMask;
    col += vec3(1.0, 0.92, 0.64) * inCap * (0.85 + amp * 0.75);
    // Soft mirror reflection into canyon mist below baseY
    if (suv.y < baseY && suv.y > 0.18) {
      float dy = baseY - suv.y;
      float refMask = smoothstep(barTop - baseY, 0.0, dy * 1.9) * colMask;
      col += barCol * refMask * exp(-dy * 16.0) * (0.28 + amp * 0.55);
    }
  }

  // 2. Central Floating Moonlit Acoustic Compass Ring & Live Time-Domain Waveform
  vec2 cPos = (suv - vec2(0.51, 0.64)) * vec2(uRes.x / max(1.0, uRes.y), 1.0);
  float cR = length(cPos);
  float cAng = atan(cPos.y, cPos.x);
  float wVal = wave(fract((cAng + 3.14159) / 6.28318));
  float fRing = fft(clamp(abs(cAng) / 3.14159 * 0.86 + 0.03, 0.02, 0.94));
  float ringTarget = 0.14 + uBass * 0.025 + wVal * 0.032 + fRing * 0.045;
  col += mix(vec3(0.45, 0.96, 0.84), vec3(1.0, 0.84, 0.44), fRing)
    * (exp(-abs(cR - ringTarget) * 145.0) * 1.15 + exp(-abs(cR - ringTarget) * 28.0) * 0.25) * inOpen;

  // 3. Warm brass porch lantern pulse + gentle canyon mist & fireflies
  vec2 lanPos = vec2(0.162, 0.725);
  float lanDist = length((puv - lanPos) * vec2(1.77, 1.0));
  float lanPulse = 0.80 + 0.12 * sin(uTime * 3.4) + uBass * 0.58;
  col += vec3(1.0, 0.62, 0.24) * exp(-lanDist * 4.6) * 0.26 * lanPulse;
  col += vec3(1.0, 0.86, 0.52) * exp(-lanDist * 18.0) * 0.36 * lanPulse;

  if (uShowEqLine > 0.5) {
    float wx = clamp((suv.x - 0.22) / 0.58, 0.01, 0.99);
    float ly = 0.26 + wave(wx) * (0.045 + uEnergy * 0.035);
    float maskX = smoothstep(0.20, 0.25, suv.x) * smoothstep(0.82, 0.77, suv.x);
    col += vec3(0.75, 0.96, 1.0) * (exp(-abs(suv.y - ly) * 210.0) + exp(-abs(suv.y - ly) * 38.0) * 0.26) * maskX;
  }

  gl_FragColor = vec4(acesToneMap(col * 1.05), 1.0);
}
`,

  // 12. OCULUS GLASS VILLA — Centerpiece 36-Band Architectural Glass Spectrum & Honed-Floor Reflections
  mansion: COMMON_HEADER + `
void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 pan = vec2(uCam.x * 0.020 + sin(uTime * 0.12) * 0.004, uCam.y * 0.014);
  vec2 puv = plateCoverUv(suv, pan, 1.05);

  float waterMask = smoothstep(0.28, 0.33, puv.y) * smoothstep(0.54, 0.44, puv.y) * smoothstep(0.28, 0.34, puv.x) * smoothstep(0.96, 0.90, puv.x);
  vec2 wOff = vec2(sin(puv.y * 95.0 - uFlow * 2.0 + puv.x * 24.0), cos(puv.x * 65.0 + uFlow * 1.5)) * (0.0012 + uBass * 0.0024) * waterMask;
  vec3 bg = uHasPlate > 0.5 ? samplePlateSharp(clamp(puv + wOff, vec2(0.002), vec2(0.998)), 0.26) : vec3(0.04, 0.06, 0.09);

  // Subtle architectural contrast framing behind the central spectrum sculpture
  float focus = exp(-dot((suv - vec2(0.56, 0.50)) * vec2(1.4, 1.5), (suv - vec2(0.56, 0.50)) * vec2(1.4, 1.5)));
  vec3 col = bg * mix(1.0, 0.64, focus * 0.58);

  // 1. Centerpiece 36-Band Suspended Frosted-Glass Architectural Spectrum Sculpture + Floor Mirror Reflections
  if (suv.x > 0.24 && suv.x < 0.92 && suv.y > 0.06 && suv.y < 0.84) {
    float nx = (suv.x - 0.24) / 0.68;
    float bi = floor(nx * 36.0);
    float cell = fract(nx * 36.0);
    float u = (bi + 0.5) / 36.0;
    float fBin = clamp(0.02 + pow(u, 1.20) * 0.86, 0.02, 0.95);
    float amp = fft(fBin);
    float peak = max(amp, max(fft(clamp(fBin - 0.014, 0.01, 0.96)), fft(clamp(fBin + 0.014, 0.01, 0.96))) * 0.94);

    float baseY = 0.31;
    float barH = 0.03 + pow(amp, 0.82) * 0.42;
    float barTop = baseY + barH;
    float capY = baseY + 0.03 + pow(peak, 0.82) * 0.42 + 0.016;

    float colM = smoothstep(0.10, 0.24, cell) * smoothstep(0.90, 0.76, cell);
    float bevel = 1.0 - smoothstep(0.24, 0.44, cell) * smoothstep(0.76, 0.56, cell);
    float inBar = smoothstep(baseY - 0.004, baseY + 0.004, suv.y) * smoothstep(barTop + 0.005, barTop - 0.004, suv.y) * colM;
    float hNorm = clamp((suv.y - baseY) / max(0.01, barH), 0.0, 1.0);
    vec3 barCol = mix(vec3(0.24, 0.76, 0.98), vec3(1.0, 0.74, 0.38), u * 0.45 + hNorm * 0.55);

    col = mix(col, col * 0.45 + barCol * (0.72 + amp * 0.95), inBar * 0.82);
    col += barCol * inBar * bevel * (0.48 + amp * 0.70);
    // Warm architectural brushed-brass peak cap
    float inCap = smoothstep(0.006, 0.0015, abs(suv.y - capY)) * colM;
    col += vec3(1.0, 0.90, 0.68) * inCap * (0.95 + amp * 0.75);

    // Real perspective reflection cast onto the polished concrete pavilion floor (suv.y < baseY)
    if (suv.y < baseY) {
      float dy = baseY - suv.y;
      float refM = smoothstep(barH * 0.85, 0.0, dy) * colM;
      float floorGloss = 0.78 + 0.22 * sin(suv.x * 55.0 + uFlow * 1.1);
      col += barCol * refM * exp(-dy * 9.5) * floorGloss * (0.34 + amp * 0.62);
    }
  }

  // 2. Warm linear ceiling cove light synchronized to bass & mids
  float coveMask = smoothstep(0.74, 0.83, puv.y) * smoothstep(0.98, 0.84, puv.y) * smoothstep(0.26, 0.34, puv.x);
  col += vec3(1.0, 0.68, 0.32) * coveMask * exp(-abs(puv.y - 0.81) * 16.0) * (0.14 + uBass * 0.32 + uMid * 0.16);

  // 3. Live Dual-Trace Stereo Oscilloscope across the glass ocean horizon (gated by EQ Line toggle)
  if (uShowEqLine > 0.5) {
    float wx = clamp((suv.x - 0.24) / 0.68, 0.01, 0.99);
    float maskX = smoothstep(0.22, 0.27, suv.x) * smoothstep(0.94, 0.89, suv.x);
    float wY = 0.52 + wave(wx) * (0.055 + uEnergy * 0.04);
    float sY = 0.31 + fft(wx) * 0.04;
    col += vec3(0.68, 0.94, 1.0) * (exp(-abs(suv.y - wY) * 200.0) * 1.15 + exp(-abs(suv.y - wY) * 32.0) * 0.25) * maskX;
    col += vec3(1.0, 0.80, 0.46) * exp(-abs(suv.y - sY) * 185.0) * maskX * 0.55;
  }

  gl_FragColor = vec4(acesToneMap(col * 1.05), 1.0);
}
`,

  // 13. ORBITAL OBSERVATORY DECK — Geodesic cupola overlooking ringed exoplanet
  spacestation: COMMON_HEADER + `
void main() {
  float px = 1.6 / min(uRes.x, uRes.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uCam.x * 0.85 + sin(uTime * 0.05) * 0.08;
  float pitch = clamp(uCam.y * 0.40, -0.28, 0.34);
  vec3 ro = vec3(0.0, 0.0, 0.0);
  vec3 rd = normalize(vec3(uv, 1.32));
  rd.yz *= rot2(pitch);
  rd.xz *= rot2(yaw);

  // Deep orbital starfield & subtle Milky Way dust lane
  vec3 col = vec3(0.005, 0.008, 0.020);
  float band = exp(-abs(rd.y * 1.8 - rd.x * 0.65) * 3.8);
  float neb = fbm(rd.xy * 3.8 + rd.yz * 2.2 + vec2(0.0, uTime * 0.006));
  col += mix(vec3(0.04, 0.11, 0.26), vec3(0.20, 0.11, 0.28), neb) * band * pow(max(0.001, neb), 1.8) * 0.72;
  col += vec3(0.88, 0.94, 1.0) * starField(rd.xy * 3.2 + rd.z * 0.4) * 1.15;

  // High-contrast orbital sun with crisp anamorphic lens streak
  vec3 sunDir = normalize(vec3(-0.66, 0.40, 0.63));
  float sDot = max(dot(rd, sunDir), 0.0);
  col += vec3(1.0, 0.95, 0.84) * pow(max(0.0001, sDot), 240.0) * 3.2;
  col += vec3(0.32, 0.66, 1.0) * pow(max(0.0001, sDot), 14.0) * 0.34;

  // Ray-traced ringed gas/ocean exoplanet with cloud relief & Rayleigh limb
  vec3 pCen = vec3(0.20, -0.36, 4.25);
  float pRad = 1.62;
  vec3 oc = ro - pCen;
  float b = dot(oc, rd);
  float c = dot(oc, oc) - pRad * pRad;
  float disc = b * b - c;
  float planetT = 100.0;
  if (disc > 0.0) {
    planetT = -b - sqrt(disc);
    if (planetT > 0.0) {
      vec3 hp = ro + rd * planetT;
      vec3 pn = normalize(hp - pCen);
      float ndl = max(dot(pn, sunDir), 0.0);
      float lon = atan(pn.z, pn.x) + uTime * 0.016;
      float lat = fbm(vec2(pn.y * 8.5, lon * 2.2));
      float storm = fbm(vec2(pn.y * 16.0 + lat * 2.4, lon * 5.2 - uTime * 0.02));
      float clouds = smoothstep(0.46, 0.78, storm);
      vec3 ocean = mix(vec3(0.03, 0.12, 0.34), vec3(0.14, 0.44, 0.68), smoothstep(0.28, 0.72, lat));
      vec3 surf = mix(ocean, vec3(0.95, 0.97, 1.0), clouds * 0.78);
      vec3 hv = normalize(sunDir - rd);
      float spec = pow(max(dot(pn, hv), 0.0), 48.0) * (1.0 - clouds * 0.85) * 0.55;
      float rim = pow(max(0.0001, 1.0 - max(dot(pn, -rd), 0.0)), 3.6);
      vec3 atmo = vec3(0.24, 0.76, 1.0) * rim * (0.28 + ndl * 1.15 + uMid * 0.38);
      col = surf * (0.04 + ndl * 1.25) + vec3(0.75, 0.92, 1.0) * spec + atmo;
    }
  }

  // Physically shaded planetary rings WITH cast shadow from the planet sphere
  vec3 ringN = normalize(vec3(-0.22, 0.86, 0.46));
  float denom = dot(rd, ringN);
  if (abs(denom) > 0.001) {
    float rt = dot(pCen - ro, ringN) / denom;
    if (rt > 0.0 && rt < planetT) {
      vec3 rp = ro + rd * rt - pCen;
      float rLen = length(rp);
      if (rLen > pRad * 1.20 && rLen < pRad * 2.28) {
        float bands = 0.5 + 0.5 * sin(rLen * 44.0 + fbm(vec2(rLen * 12.0, atan(rp.z, rp.x))) * 2.8);
        float fine = 0.7 + 0.3 * sin(rLen * 135.0);
        float cassini = smoothstep(0.03, 0.075, abs(rLen - pRad * 1.74));
        float encke = smoothstep(0.012, 0.032, abs(rLen - pRad * 2.04));
        float alpha = smoothstep(pRad * 1.20, pRad * 1.28, rLen) * (1.0 - smoothstep(pRad * 2.16, pRad * 2.28, rLen)) * cassini * encke;
        // Shadow cast by planet onto ring plane
        float shB = dot(rp, sunDir);
        float shPerp = length(rp - sunDir * shB);
        float inShadow = (shB < 0.0) ? smoothstep(pRad * 0.96, pRad * 1.04, shPerp) : 1.0;
        vec3 ringCol = mix(vec3(0.46, 0.62, 0.78), vec3(0.92, 0.84, 0.70), bands * 0.75) * fine * (0.14 + 0.86 * inShadow);
        col = mix(col, ringCol, alpha * 0.84);
      }
    }
  }

  // Crisp machined aerospace cupola bulkhead with metallic chamfer speculars
  float archD = length(uv * vec2(0.76, 1.0)) - 0.69;
  float outerArch = smoothstep(-px, px, archD);
  float strutLD = abs(uv.x + 0.45 - uv.y * 0.44) - 0.014;
  float strutRD = abs(uv.x - 0.45 + uv.y * 0.44) - 0.014;
  float cornerStrutL = (1.0 - smoothstep(-px, px, strutLD)) * step(0.16, -uv.x);
  float cornerStrutR = (1.0 - smoothstep(-px, px, strutRD)) * step(0.16, uv.x);
  float deckConsole = 1.0 - smoothstep(-0.355 - px, -0.355 + px, uv.y);
  float frame = clamp(outerArch + max(cornerStrutL, cornerStrutR) + deckConsole, 0.0, 1.0);
  float chamfer = exp(-abs(archD) * 180.0) + exp(-abs(strutLD) * 240.0) * step(0.16, -uv.x)
                + exp(-abs(strutRD) * 240.0) * step(0.16, uv.x) + exp(-abs(uv.y + 0.355) * 220.0);
  vec3 titanium = vec3(0.055, 0.068, 0.095) + vec3(0.14, 0.24, 0.36) * max(0.0, 0.45 - abs(uv.x)) * 0.45;
  col = mix(col, titanium, frame * 0.96);
  col += vec3(0.42, 0.64, 0.85) * chamfer * 0.32;

  // Centerpiece Orbital Holographic 32-Band Curved Spectrum & Telemetry Arc projected on Cupola Glass
  float hudZone = (1.0 - frame) * smoothstep(-0.36, -0.32, uv.y);
  if (hudZone > 0.005) {
    float hx = clamp((uv.x + 0.56) / 1.12, 0.0, 1.0);
    float inSpan = step(-0.56, uv.x) * step(uv.x, 0.56);
    float bId = floor(hx * 32.0);
    float bLoc = fract(hx * 32.0);
    float fCoord = pow((bId + 0.5) / 32.0, 1.25) * 0.90 + 0.03;
    float amp = fft(fCoord) * (0.72 + 0.45 * pow(fCoord, 0.45));
    float barBaseY = -0.31 + (uv.x * uv.x) * 0.16;
    float barTopY = barBaseY + 0.018 + amp * 0.25;
    float inBarX = smoothstep(0.10, 0.22, bLoc) * (1.0 - smoothstep(0.78, 0.90, bLoc));
    float inBarY = smoothstep(barBaseY - px, barBaseY + px, uv.y) * (1.0 - smoothstep(barTopY - px, barTopY + px, uv.y));
    float seg = 0.62 + 0.38 * step(0.24, fract((uv.y - barBaseY) * 84.0));
    float hNorm = clamp((uv.y - barBaseY) / max(0.02, barTopY - barBaseY), 0.0, 1.0);
    vec3 barCol = mix(vec3(0.08, 0.78, 1.0), vec3(0.95, 0.86, 0.46), smoothstep(0.55, 1.0, hNorm));
    float capGlow = exp(-abs(uv.y - (barTopY + 0.014)) * 165.0) * inBarX * inSpan;
    col += barCol * inBarX * inBarY * inSpan * hudZone * seg * (0.65 + amp * 1.15);
    col += vec3(0.88, 0.98, 1.0) * capGlow * hudZone * (0.7 + amp * 1.2);

    // Subtle orbital holographic concentric reticle & live waveform scan
    float rRet = length(uv - vec2(0.0, 0.02));
    float retRing = exp(-abs(rRet - (0.30 + uBass * 0.035)) * 150.0);
    float retDash = smoothstep(0.15, 0.4, sin(atan(uv.y - 0.02, uv.x + 1e-5) * 24.0 + uTime * 0.5));
    col += vec3(0.20, 0.84, 1.0) * retRing * retDash * hudZone * (0.28 + uEnergy * 0.52);
  }

  // Console deck segmented VU indicator glow along the titanium instrument brow
  float deckLed = exp(-abs(uv.y + 0.382) * 160.0) * step(abs(uv.x), 0.58);
  float deckBin = fft(clamp(abs(uv.x) * 1.5, 0.03, 0.94));
  col += mix(vec3(0.10, 0.82, 1.0), vec3(1.0, 0.64, 0.18), deckBin) * deckLed * (0.45 + deckBin * 1.25);

  if (uShowEqLine > 0.5) {
    float wVal = wave(clamp(uv.x * 0.62 + 0.5, 0.02, 0.98));
    float wY = -0.33 + (uv.x * uv.x) * 0.14 + wVal * 0.045 * (0.45 + uEnergy);
    col += vec3(0.45, 0.94, 1.0) * exp(-abs(uv.y - wY) * 140.0) * step(abs(uv.x), 0.68) * (0.45 + uMid * 0.85);
  }

  if (uLight > 0.5) col = mix(col, vec3(0.84, 0.91, 0.98), 0.08);
  gl_FragColor = vec4(acesToneMap(col * 1.08), 1.0);
}
`,

  // 14. ALPINE HEARTH LODGE — Crisp Timber Cabin, River-Stone Masonry Fireplace & Moonlit Alpine Peaks
  lodge: COMMON_HEADER + `
void main() {
  float px = 1.6 / min(uRes.x, uRes.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.22, 0.12);

  // Crisp alpine blue-hour sky with moon & high-altitude stars
  vec3 sky = mix(vec3(0.26, 0.38, 0.62), vec3(0.03, 0.06, 0.16), smoothstep(-0.08, 0.48, p.y));
  sky += vec3(0.88, 0.93, 1.0) * starField(p * 2.8) * smoothstep(0.14, 0.42, p.y) * 0.7;
  vec2 moonPos = vec2(-0.34, 0.33);
  float moonD = length(p - moonPos);
  sky += vec3(0.94, 0.97, 1.0) * (1.0 - smoothstep(0.032 - px, 0.032 + px, moonD)) * 1.4;
  sky += vec3(0.45, 0.68, 0.95) * exp(-moonD * 7.5) * 0.42;

  // Sharp layered snow-draped alpine peaks & spruce treeline
  float rFar = 0.08 + ridged3(vec3(p.x * 2.5 + 1.1, 0.6, 0.0)) * 0.24;
  float rMid = -0.01 + ridged3(vec3(p.x * 3.8 + 4.2, 1.4, 0.0)) * 0.16;
  float pineH = -0.09 + fbm(vec2(p.x * 4.5 + 2.1, 1.0)) * 0.09
              + abs(sin(p.x * 58.0)) * 0.022 + abs(sin(p.x * 124.0)) * 0.011;
  vec3 col = sky;
  float farMask = 1.0 - smoothstep(rFar - px, rFar + px, p.y);
  float slopeFar = ridged3(vec3((p.x + 0.015) * 2.5 + 1.1, 0.6, 0.0)) - ridged3(vec3((p.x - 0.015) * 2.5 + 1.1, 0.6, 0.0));
  vec3 snowFar = mix(vec3(0.14, 0.22, 0.38), vec3(0.84, 0.91, 1.0), clamp(0.45 - slopeFar * 4.5 + smoothstep(rFar - 0.10, rFar, p.y) * 0.45, 0.0, 1.0));
  col = mix(col, snowFar, farMask);

  float midMask = 1.0 - smoothstep(rMid - px, rMid + px, p.y);
  vec3 snowMid = mix(vec3(0.08, 0.13, 0.24), vec3(0.55, 0.67, 0.84), smoothstep(rMid - 0.07, rMid, p.y));
  col = mix(col, snowMid, midMask);

  float pineMask = 1.0 - smoothstep(pineH - px, pineH + px, p.y);
  col = mix(col, vec3(0.025, 0.055, 0.085), pineMask);

  // Drifting backlit snowflakes outside window
  for (int s = 0; s < 16; s++) {
    float fi = float(s);
    vec2 sp = vec2(fract(fi * 0.37 + sin(uTime * 0.35 + fi) * 0.04) * 1.25 - 0.625,
                   fract(fi * 0.29 - uTime * (0.07 + mod(fi, 3.0) * 0.025)) * 0.68 - 0.20);
    float sd = length(p - sp);
    col += vec3(0.92, 0.96, 1.0) * exp(-sd * 220.0) * 0.85;
  }

  // Timber cabin wall framing panoramic picture window with frost-edged cedar mullions
  float winX = abs(uv.x) - 0.60;
  float winY = max(-0.15 - uv.y, uv.y - 0.41);
  float winDist = max(winX, winY);
  float inWindow = 1.0 - smoothstep(-px, px, winDist);
  float mulV = 1.0 - smoothstep(0.008 - px, 0.008 + px, abs(uv.x));
  float mulH = 1.0 - smoothstep(0.007 - px, 0.007 + px, abs(uv.y - 0.15));
  float mullion = clamp(mulV + mulH, 0.0, 1.0);

  // Warm oil-rubbed cedar log planks with realistic woodgrain & warm interior bounce
  float grain = fbm(vec2(uv.x * 6.0, uv.y * 55.0));
  float plankSeam = 1.0 - smoothstep(0.004, 0.012, abs(fract(uv.y * 11.0) - 0.5));
  float fireEnergy = 0.78 + 0.95 * uBass + 0.38 * fft(0.16);
  float wallWarm = exp(-length(uv - vec2(0.0, -0.32)) * 1.9) * fireEnergy;
  vec3 cedar = mix(vec3(0.09, 0.045, 0.020), vec3(0.19, 0.095, 0.042), grain) * (1.0 - plankSeam * 0.55);
  cedar += vec3(0.45, 0.20, 0.05) * wallWarm * 0.55;

  if (inWindow < 0.5 || mullion > 0.5) {
    col = mix(col, cedar, max(1.0 - inWindow, mullion * 0.98));
  } else {
    // Subtle warm indoor reflection on cold glass panes
    float paneRefl = exp(-length(uv - vec2(0.0, -0.22)) * 2.8) * fireEnergy;
    col += vec3(0.28, 0.13, 0.04) * paneRefl * 0.18;
  }
  // Crisp sunlit bevel along inner window frame
  col += vec3(0.32, 0.18, 0.08) * exp(-abs(winDist) * 240.0) * 0.55;

  // Weathered river-stone masonry fireplace & heavy rough-hewn oak mantle
  float floorY = -0.15;
  if (uv.y < floorY) {
    float hearthX = abs(uv.x);
    if (hearthX < 0.31) {
      float row = floor(uv.y * 24.0);
      vec2 bCell = vec2(uv.x * 9.0 + mod(row, 2.0) * 0.5, uv.y * 24.0);
      vec2 brickUv = fract(bCell) - 0.5;
      float mortar = smoothstep(0.47, 0.40, max(abs(brickUv.x), abs(brickUv.y)));
      float stoneRnd = hash(floor(bCell));
      float stoneTex = fbm(bCell * 3.5);
      vec3 stoneCol = mix(vec3(0.10, 0.09, 0.085), vec3(0.27, 0.22, 0.19), stoneRnd * 0.7 + stoneTex * 0.3);
      stoneCol = mix(vec3(0.04, 0.035, 0.032), stoneCol, mortar);
      float hearthGlow = exp(-length(uv - vec2(0.0, -0.34)) * 2.9) * fireEnergy;
      stoneCol += vec3(0.75, 0.32, 0.07) * hearthGlow * mortar * (0.65 + stoneTex * 0.5);

      float archBox = length((uv - vec2(0.0, -0.37)) * vec2(1.0, 1.12));
      float firebox = 1.0 - smoothstep(0.158 - px, 0.158 + px, archBox);
      float ironRim = (1.0 - smoothstep(0.008 - px, 0.008 + px, abs(archBox - 0.165))) * step(-0.48, uv.y);
      col = mix(stoneCol, vec3(0.018, 0.008, 0.006), firebox);
      col = mix(col, vec3(0.04, 0.04, 0.045) + vec3(0.32, 0.14, 0.04) * hearthGlow, ironRim * 0.94);
    } else {
      col = mix(cedar * 0.75, vec3(0.04, 0.022, 0.012), 0.35);
    }
  }
  float mantle = (1.0 - smoothstep(0.015 - px, 0.015 + px, abs(uv.y - floorY))) * step(abs(uv.x), 0.35);
  float mantleHi = exp(-abs(uv.y - (floorY + 0.015)) * 260.0) * step(abs(uv.x), 0.35);
  col = mix(col, vec3(0.16, 0.08, 0.035) * (0.75 + 0.35 * grain), mantle);
  col += vec3(0.45, 0.24, 0.09) * mantleHi * fireEnergy;

  // Charred oak firewood logs, incandescent coal bed & turbulent multi-tongue flame
  float emberBed = 1.0 - smoothstep(0.03, 0.13, length((uv - vec2(0.0, -0.42)) * vec2(0.85, 2.3)));
  float coalNoise = fbm(vec2(uv.x * 45.0, uv.y * 45.0 + uTime * 1.4));
  col += vec3(1.0, 0.24, 0.02) * emberBed * (0.45 + 0.85 * coalNoise) * fireEnergy;
  float log1 = (1.0 - smoothstep(0.013 - px, 0.013 + px, abs(uv.y + 0.37 - uv.x * 0.26))) * step(abs(uv.x), 0.12);
  float log2 = (1.0 - smoothstep(0.013 - px, 0.013 + px, abs(uv.y + 0.37 + uv.x * 0.26))) * step(abs(uv.x), 0.12);
  col = mix(col, vec3(0.035, 0.015, 0.008), clamp(log1 + log2, 0.0, 1.0));

  vec2 fireP = uv - vec2(0.0, -0.36);
  float turb = fbm(vec2(fireP.x * 11.0, fireP.y * 8.5 - uTime * 4.8)) * 0.105
             + sin(fireP.x * 20.0 - uTime * 7.5) * 0.022;
  float dy = clamp(fireP.y + 0.04, 0.0, 0.32);
  float flameW = max(0.016, (0.125 - dy * 0.42) * fireEnergy);
  float flameCore = exp(-pow(abs(fireP.x - turb * (dy * 3.1 + 0.18)) / flameW, 2.0))
                  * smoothstep(-0.04, 0.015, fireP.y) * (1.0 - smoothstep(0.14 * fireEnergy, 0.23 * fireEnergy, fireP.y));
  vec3 fireCol = mix(vec3(1.0, 0.22, 0.02), vec3(1.0, 0.94, 0.56), smoothstep(0.18, 0.85, flameCore));
  col += fireCol * flameCore * 1.75;

  // Floating golden hearth sparks
  for (int e = 0; e < 8; e++) {
    float ei = float(e);
    vec2 ep = vec2(sin(ei * 2.4 + uTime * 2.6) * 0.068, -0.34 + fract(ei * 0.21 + uTime * 0.44) * 0.21);
    col += vec3(1.0, 0.72, 0.24) * exp(-length(uv - ep) * 210.0) * (0.7 + uHigh);
  }

  col += vec3(1.0, 0.44, 0.12) * exp(-length(uv - vec2(0.0, -0.28)) * 2.4) * fireEnergy * 0.26;
  if (uLight > 0.5) col = mix(col, vec3(0.96, 0.90, 0.82), 0.10);
  gl_FragColor = vec4(acesToneMap(col * 1.08), 1.0);
}
`,

  // 15. ZEN KOI SANCTUARY — Centerpiece 28-Band Floating Hinoki Lantern Spectrum, Cymatic Pond & Gold Waveform
  ryokan: COMMON_HEADER + `
void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 pan = vec2(uCam.x * 0.018 + sin(uTime * 0.12) * 0.004, uCam.y * 0.011);
  vec2 puv = plateCoverUv(suv, pan, 1.04);

  float horMask = smoothstep(0.50, 0.42, puv.y);
  float leftDeck = smoothstep(0.22 + (0.44 - puv.y) * 0.16, 0.32 + (0.44 - puv.y) * 0.10, puv.x);
  float rightDeck = smoothstep(0.78 - (0.44 - puv.y) * 0.16, 0.68 - (0.44 - puv.y) * 0.10, puv.x);
  float waterMask = horMask * clamp(leftDeck * rightDeck + smoothstep(0.32, 0.44, puv.y) * 0.65, 0.0, 1.0);

  // Live audio-driven concentric koi-pond cymatic ripples
  float dR1 = length((puv - vec2(0.50, 0.28)) * vec2(1.1, 2.3));
  float ring1 = sin(dR1 * 56.0 - uFlow * 4.4) * exp(-dR1 * 3.0);
  vec2 ripOff = vec2(sin(puv.y * 92.0 - uFlow * 2.2) * 0.4 + ring1, cos(puv.x * 68.0 + uFlow * 1.9) * 0.3) * (0.0014 + uBass * 0.0030) * waterMask;

  vec3 bg = uHasPlate > 0.5
    ? samplePlateSharp(clamp(puv + ripOff, vec2(0.002), vec2(0.998)), 0.28)
    : mix(vec3(0.02, 0.04, 0.07), vec3(0.06, 0.10, 0.16), suv.y);
  float cDim = exp(-dot((suv - vec2(0.50, 0.46)) * vec2(1.5, 1.4), (suv - vec2(0.50, 0.46)) * vec2(1.5, 1.4)));
  vec3 col = bg * mix(1.0, 0.68, cDim * 0.55);

  // 1. Centerpiece 28-Band Floating Washi-Gold Acoustic Columns Rising Above the Moonlit Pond + Pond Reflections
  if (suv.x > 0.20 && suv.x < 0.80 && suv.y > 0.08 && suv.y < 0.82) {
    float nx = (suv.x - 0.20) / 0.60;
    float bi = floor(nx * 28.0);
    float cell = fract(nx * 28.0);
    float u = (bi + 0.5) / 28.0;
    float fBin = clamp(0.02 + pow(u, 1.18) * 0.88, 0.02, 0.94);
    float amp = fft(fBin);
    float peak = max(amp, max(fft(clamp(fBin - 0.016, 0.01, 0.96)), fft(clamp(fBin + 0.016, 0.01, 0.96))) * 0.94);

    float waterLine = 0.38;
    float barH = 0.024 + pow(amp, 0.84) * 0.36;
    float barTop = waterLine + barH;
    float capY = waterLine + 0.024 + pow(peak, 0.84) * 0.36 + 0.016;
    float colM = smoothstep(0.14, 0.28, cell) * smoothstep(0.86, 0.72, cell);
    float inBar = smoothstep(waterLine - 0.003, waterLine + 0.004, suv.y) * smoothstep(barTop + 0.005, barTop - 0.003, suv.y) * colM;
    float hNorm = clamp((suv.y - waterLine) / max(0.01, barH), 0.0, 1.0);
    // Warm hinoki amber -> koi vermilion -> moonlight pearl palette
    vec3 barCol = mix(vec3(1.0, 0.58, 0.20), vec3(0.74, 0.92, 1.0), hNorm * 0.58 + u * 0.28);
    float ribs = 0.72 + 0.28 * sin((suv.y - waterLine) * 145.0);
    col += barCol * inBar * ribs * (0.68 + amp * 1.15);
    float inCap = smoothstep(0.006, 0.0015, abs(suv.y - capY)) * colM;
    col += vec3(1.0, 0.94, 0.74) * inCap * (0.90 + amp * 0.75);

    // Shimmering inverted reflection across the rippled koi pond below waterLine
    if (suv.y < waterLine) {
      float dy = waterLine - suv.y;
      float rShift = sin(dy * 95.0 - uFlow * 4.2 + bi) * 0.06;
      float rCell = fract(nx * 28.0 + rShift);
      float rColM = smoothstep(0.10, 0.26, rCell) * smoothstep(0.90, 0.74, rCell);
      float refM = smoothstep(barH * 0.95, 0.0, dy) * rColM;
      col += barCol * refM * exp(-dy * 9.0) * (0.36 + amp * 0.68);
    }
  }

  // 2. Moonlit Cymatic Pond Ripple Highlights & Breathing Washi Lanterns
  float ripGlow = pow(max(0.0, ring1), 2.0) * waterMask;
  col += vec3(0.55, 0.85, 1.0) * ripGlow * (0.28 + uBass * 0.75);
  float lanPulse = 0.80 + uBass * 0.48 + uMid * 0.22;
  float lanL = exp(-length((puv - vec2(0.380, 0.600)) * vec2(1.5, 1.0)) * 7.5);
  float lanR = exp(-length((puv - vec2(0.672, 0.652)) * vec2(1.5, 1.0)) * 6.8);
  col += vec3(1.0, 0.68, 0.26) * (lanL * 0.24 + lanR * 0.28) * lanPulse;

  // 3. Live Gold-Ink Zen Harmonic Waveform Ribbon across the pond surface (gated by EQ Line toggle)
  if (uShowEqLine > 0.5) {
    float wx = clamp((suv.x - 0.18) / 0.64, 0.01, 0.99);
    float maskX = smoothstep(0.16, 0.22, suv.x) * smoothstep(0.84, 0.78, suv.x);
    float ly = 0.38 + wave(wx) * (0.048 + uEnergy * 0.036);
    col += vec3(1.0, 0.88, 0.58) * (exp(-abs(suv.y - ly) * 200.0) * 1.1 + exp(-abs(suv.y - ly) * 35.0) * 0.25) * maskX;
  }

  gl_FragColor = vec4(acesToneMap(col * 1.05), 1.0);
}
`,

  // 16. ECO-DOME ATRIUM — Centerpiece 3D Hydro-Acoustic Spectrum Amphitheater, Refractive Waveform Core & Conservatory Lagoon
  solardome: COMMON_HEADER + `
vec2 sdBoxIntersect(vec3 ro, vec3 rd, vec3 rad, out vec3 outN) {
  vec3 m = 1.0 / (rd + vec3(1e-6));
  vec3 n = m * ro;
  vec3 k = abs(m) * rad;
  vec3 t1 = -n - k;
  vec3 t2 = -n + k;
  float tN = max(max(t1.x, t1.y), t1.z);
  float tF = min(min(t2.x, t2.y), t2.z);
  if (tN > tF || tF < 0.0) {
    outN = vec3(0.0);
    return vec2(-1.0);
  }
  outN = -sign(rd) * step(t1.yzx, t1.xyz) * step(t1.zxy, t1.xyz);
  return vec2(tN, tF);
}

vec3 sampleAtriumBackdrop(vec2 suv, vec2 pan, float blurAmt) {
  vec2 puv = plateCoverUv(suv, pan, 1.06);
  if (uHasPlate > 0.5) {
    vec2 px = (1.0 / max(uPlateRes, vec2(512.0))) * (1.0 + blurAmt * 3.5);
    vec3 c0 = texture2D(uPlate, puv).rgb;
    vec3 c1 = texture2D(uPlate, clamp(puv + vec2(px.x, px.y), vec2(0.002), vec2(0.998))).rgb;
    vec3 c2 = texture2D(uPlate, clamp(puv + vec2(-px.x, px.y), vec2(0.002), vec2(0.998))).rgb;
    vec3 c3 = texture2D(uPlate, clamp(puv + vec2(px.x, -px.y), vec2(0.002), vec2(0.998))).rgb;
    vec3 c4 = texture2D(uPlate, clamp(puv + vec2(-px.x, -px.y), vec2(0.002), vec2(0.998))).rgb;
    return c0 * 0.44 + (c1 + c2 + c3 + c4) * 0.14;
  }
  // Procedural sunlit geodesic conservatory sky & emerald lagoon fallback
  vec3 sky = mix(vec3(0.18, 0.56, 0.78), vec3(0.05, 0.24, 0.48), clamp(suv.y * 1.15, 0.0, 1.0));
  vec2 gUv = (suv - vec2(0.5, 0.28)) * vec2(10.0, 7.5);
  float strut1 = exp(-abs(fract(gUv.x + gUv.y * 0.55) - 0.5) * 42.0);
  float strut2 = exp(-abs(fract(gUv.x - gUv.y * 0.55) - 0.5) * 42.0);
  float strut3 = exp(-abs(fract(gUv.y * 1.15) - 0.5) * 42.0);
  float struts = max(max(strut1, strut2), strut3) * smoothstep(0.24, 0.44, suv.y);
  vec3 col = mix(sky, vec3(0.86, 0.94, 0.98), struts * 0.55);
  vec3 lagoon = mix(vec3(0.02, 0.26, 0.30), vec3(0.07, 0.44, 0.42), smoothstep(0.0, 0.36, suv.y));
  return mix(lagoon, col, smoothstep(0.26, 0.34, suv.y));
}

vec3 ecoBandColor(float u) {
  // Luminous conservatory palette: deep emerald-jade (sub) -> radiant aqua-turquoise (mids) -> sunlit gold-cyan (highs)
  vec3 cLow  = vec3(0.05, 0.88, 0.56);
  vec3 cMid  = vec3(0.06, 0.84, 0.96);
  vec3 cHigh = vec3(0.98, 0.86, 0.38);
  return u < 0.55
    ? mix(cLow, cMid, u / 0.55)
    : mix(cMid, cHigh, (u - 0.55) / 0.45);
}

void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);

  // Interactive 3D orbital camera framing the floating centerpiece visualizer inside the conservatory
  float yaw = uCam.x * 0.62 + sin(uTime * 0.16) * 0.08;
  float pitch = clamp(uCam.y * 0.32, -0.22, 0.34);
  vec3 ta = vec3(0.0, 0.10, 0.0);
  float camDist = 3.55;
  vec3 ro = vec3(sin(yaw) * camDist, 0.50 + pitch * 1.25, cos(yaw) * camDist);
  vec3 cw = normalize(ta - ro);
  vec3 cu = normalize(cross(cw, vec3(0.0, 1.0, 0.0)));
  vec3 cv = cross(cu, cw);
  vec3 rd = normalize(uv.x * cu + uv.y * cv + 1.58 * cw);

  vec3 sunDir = normalize(vec3(0.55, 0.82, 0.45));
  vec2 bgPan = vec2(uCam.x * 0.028 + sin(uTime * 0.16) * 0.008, uCam.y * 0.016);

  // 1. Beautiful Eco-Dome Atrium Backdrop (gently depth-softened & optically graded so the visualizer commands center stage)
  vec3 bg = sampleAtriumBackdrop(suv, bgPan, 0.65);
  float centerFocus = exp(-dot(uv - vec2(0.0, 0.06), uv - vec2(0.0, 0.06)) * 1.65);
  // Subtle sunlit conservatory atmospheric depth & framing contrast behind the visualizer
  vec3 col = bg * mix(vec3(0.86, 0.92, 0.95), vec3(0.54, 0.68, 0.74), centerFocus * 0.72);
  // Soft volumetric golden sunlight shafts descending through the geodesic glass oculus
  float shaftCoord = (uv.x - 0.12) * 0.72 - (uv.y - 0.55) * 0.36;
  float shafts = pow(0.5 + 0.5 * sin(shaftCoord * 16.0 + uFlow * 0.18), 6.0) * smoothstep(-0.25, 0.65, uv.y);
  col += vec3(1.0, 0.95, 0.78) * shafts * (0.045 + uEnergy * 0.09);

  // 2. Reflective Conservatory Water Basin Plane (y = waterY) with live cymatic bass ripples
  float waterY = -0.36;
  float tWater = 1e5;
  if (rd.y < -0.001) {
    float tw = (waterY - ro.y) / rd.y;
    if (tw > 0.0 && tw < 16.0) {
      vec3 wp = ro + rd * tw;
      float rPool = length(wp.xz);
      float poolMask = smoothstep(3.4, 2.05, rPool);
      if (poolMask > 0.001) {
        tWater = tw;
        // Concentric bass-driven cymatic standing waves radiating outward from beneath the acoustic core
        float ripplePhase = rPool * 18.0 - uFlow * 5.2;
        float cymatic = sin(ripplePhase) * exp(-rPool * 0.58) * (0.35 + uBass * 0.95);
        float wNoise = fbm(wp.xz * 3.8 + vec2(uFlow * 0.24, -uFlow * 0.18)) - 0.5;
        vec3 wN = normalize(vec3(
          wp.x * cymatic * 0.075 + wNoise * 0.08,
          1.0,
          wp.z * cymatic * 0.075 - wNoise * 0.08
        ));
        float fresnel = pow(1.0 - max(dot(-rd, wN), 0.0), 3.2);
        vec3 refDir = reflect(rd, wN);
        vec2 refUv = clamp(suv + vec2(wN.x * 0.14, abs(refDir.y) * 0.24 + wN.z * 0.08), vec2(0.01), vec2(0.99));
        vec3 envRef = sampleAtriumBackdrop(refUv, bgPan, 1.0) * vec3(0.42, 0.76, 0.78);

        // Acoustic caustics & standing-wave rings glowing across the turquoise basin
        float ringCrest = smoothstep(0.55, 0.98, sin(ripplePhase)) * exp(-rPool * 0.72);
        float wWave = wave(clamp(rPool * 0.34, 0.02, 0.98));
        float waveRing = exp(-abs(rPool - (0.65 + uBass * 0.25 + wWave * 0.12)) * 22.0);
        vec3 basinCol = mix(vec3(0.02, 0.22, 0.26), envRef, 0.45 + fresnel * 0.45);
        basinCol += vec3(0.18, 0.96, 0.84) * ringCrest * (0.20 + uBass * 0.55);
        basinCol += vec3(0.55, 1.0, 0.95) * waveRing * (0.28 + uMid * 0.65);

        // Live mirrored reflections of the 32-band spectrum amphitheater directly onto the water!
        float angW = atan(wp.x, -wp.z);
        float arcNorm = (angW / 1.24) * 0.5 + 0.5;
        if (arcNorm >= -0.02 && arcNorm <= 1.02) {
          float bi = clamp(floor(arcNorm * 32.0), 0.0, 31.0);
          float bf = (bi + 0.5) / 32.0;
          float bAmp = clamp(fft(clamp(0.03 + bf * 0.68, 0.03, 0.74)) * (0.82 + 0.72 * bf), 0.0, 1.0);
          float barH = 0.07 + pow(bAmp, 0.86) * 0.94;
          float radDelta = abs(rPool - 1.62);
          float streak = exp(-radDelta * (4.2 - bAmp * 1.4)) * smoothstep(barH + 0.45, 0.0, max(0.0, 1.62 - rPool));
          float cellSep = smoothstep(0.04, 0.20, fract(arcNorm * 32.0)) * smoothstep(0.96, 0.80, fract(arcNorm * 32.0));
          vec3 refBarCol = ecoBandColor(bf);
          basinCol += refBarCol * streak * cellSep * (0.28 + bAmp * 0.95) * (0.78 + 0.22 * sin(rPool * 42.0 - uFlow * 6.0));
        }

        // Reflection of the hovering central hydro-crystal core on the lagoon center
        float coreRefGlow = exp(-rPool * rPool * 3.8);
        basinCol += mix(vec3(0.10, 0.92, 0.78), vec3(0.75, 0.98, 1.0), uBass) * coreRefGlow * (0.35 + uEnergy * 0.75);

        col = mix(col, basinCol, poolMask * 0.86);
      }
    }
  }

  // 3. CENTERPIECE VISUALIZER A: 32-Band Curved 3D Crystal-Glass Spectrum Amphitheater
  // True analytical ray-prism intersection for razor-sharp 4K beveled columns + floating peak caps
  float bestT = 1e5;
  vec3 bestCol = vec3(0.0);
  float bestAlpha = 0.0;
  vec3 prismGlow = vec3(0.0);

  const int NUM_BARS = 32;
  float arcRadius = 1.62;
  float arcHalf = 1.24;

  for (int i = 0; i < NUM_BARS; i++) {
    float fi = float(i);
    float u = (fi + 0.5) / 32.0;
    float fBin = clamp(0.03 + u * 0.68, 0.03, 0.74);
    float tilt = 0.82 + 0.72 * u;
    float amp = clamp(fft(fBin) * tilt, 0.0, 1.0);
    // Smooth neighboring energy for a realistic floating peak-hold crystal cap
    float ampPeak = clamp(max(amp, max(fft(clamp(fBin - 0.015, 0.01, 0.78)), fft(clamp(fBin + 0.015, 0.01, 0.78))) * tilt * 0.94), 0.0, 1.0);

    float ang = (u - 0.5) * 2.0 * arcHalf;
    float sA = sin(ang), cA = cos(ang);
    // Bar center lies on the concave arc facing the camera (-Z side of basin)
    vec3 barBase = vec3(sA * arcRadius, waterY, -cA * arcRadius);
    float barH = 0.075 + pow(amp, 0.82) * 0.98;
    vec3 barCenter = barBase + vec3(0.0, barH * 0.5, 0.0);

    // Transform ray into the bar's local tangent-aligned coordinate frame
    vec3 relO = ro - barCenter;
    vec3 lro = vec3(relO.x * cA + relO.z * sA, relO.y, -relO.x * sA + relO.z * cA);
    vec3 lrd = vec3(rd.x * cA + rd.z * sA, rd.y, -rd.x * sA + rd.z * cA);

    vec3 halfExt = vec3(0.044, barH * 0.5, 0.036);
    vec3 lN;
    vec2 hit = sdBoxIntersect(lro, lrd, halfExt, lN);

    vec3 bandCol = ecoBandColor(u);

    if (hit.x > 0.0 && hit.x < bestT) {
      bestT = hit.x;
      vec3 lp = lro + lrd * hit.x;
      float hNorm = clamp((lp.y + halfExt.y) / max(0.001, barH), 0.0, 1.0);
      // Transform normal back to world space
      vec3 wN = normalize(vec3(lN.x * cA - lN.z * sA, lN.y, lN.x * sA + lN.z * cA));
      float fres = pow(1.0 - max(dot(-rd, wN), 0.0), 2.6);
      float spec = pow(max(dot(reflect(rd, wN), sunDir), 0.0), 42.0);
      float diff = 0.35 + 0.65 * max(dot(wN, sunDir), 0.0);

      // Precision segmented optical liquid-crystal meter ticks inside each glass column
      float segPhase = fract((lp.y + halfExt.y) * 18.0);
      float segMask = smoothstep(0.10, 0.24, segPhase) * smoothstep(0.92, 0.78, segPhase);
      float edgeBevel = smoothstep(0.044, 0.030, abs(lp.x)) * smoothstep(0.036, 0.022, abs(lp.z));
      float rimLight = 1.0 - edgeBevel;

      // Refract conservatory backdrop slightly through the translucent crystal glass body
      vec2 refractUv = clamp(suv + wN.xy * 0.025, vec2(0.01), vec2(0.99));
      vec3 glassBg = sampleAtriumBackdrop(refractUv, bgPan, 0.35) * vec3(0.32, 0.55, 0.58);

      // Vertical luminosity gradient: deep rich sapphire-emerald base -> blazing luminous crown
      vec3 coreLum = mix(bandCol * 0.45, bandCol * 1.45 + vec3(0.18, 0.22, 0.16), pow(hNorm, 1.35));
      float internalGlow = (0.38 + 0.62 * segMask) * (0.45 + amp * 1.15);

      vec3 barShade = mix(glassBg, coreLum, 0.68) * diff * (0.65 + internalGlow * 0.55);
      barShade += bandCol * rimLight * (0.48 + amp * 0.65);
      barShade += vec3(0.88, 0.99, 1.0) * (fres * 0.65 + spec * 0.95);
      // Bright luminous top cap plane
      if (lN.y > 0.5) {
        barShade += mix(bandCol, vec3(1.0, 0.98, 0.88), 0.65) * (0.55 + amp * 0.85);
      }

      bestCol = barShade;
      bestAlpha = 0.92;
    }

    // Floating Luminous Peak-Hold Crystal Cap cleanly hovering above each spectrum column
    float capY = waterY + 0.075 + pow(ampPeak, 0.82) * 0.98 + 0.055;
    vec3 capCenter = vec3(sA * arcRadius, capY, -cA * arcRadius);
    vec3 cRelO = ro - capCenter;
    vec3 clro = vec3(cRelO.x * cA + cRelO.z * sA, cRelO.y, -cRelO.x * sA + cRelO.z * cA);
    vec3 capN;
    vec2 capHit = sdBoxIntersect(clro, lrd, vec3(0.044, 0.013, 0.036), capN);
    if (capHit.x > 0.0 && capHit.x < bestT) {
      bestT = capHit.x;
      vec3 wCapN = normalize(vec3(capN.x * cA - capN.z * sA, capN.y, capN.x * sA + capN.z * cA));
      float cSpec = pow(max(dot(reflect(rd, wCapN), sunDir), 0.0), 36.0);
      bestCol = mix(bandCol * 1.35, vec3(1.0, 0.97, 0.86), 0.58) * (0.85 + amp * 0.65) + vec3(1.0) * cSpec * 0.7;
      bestAlpha = 0.96;
    }

    // Soft additive optical halo around tall active columns (screen-space closest approach)
    vec3 toBar = barCenter - ro;
    float tProj = dot(toBar, rd);
    if (tProj > 0.0 && tProj < 6.0) {
      vec3 clPt = ro + rd * tProj;
      vec3 dV = clPt - barCenter;
      dV.y = max(0.0, abs(dV.y) - barH * 0.5);
      float gDist = length(dV);
      prismGlow += bandCol * exp(-gDist * 14.0) * (0.018 + amp * 0.065);
    }
  }

  // 4. CENTERPIECE VISUALIZER B: Floating Central Hydro-Acoustic Resonance Sphere & Dual 3D Orbital Analyzers
  vec3 hubPos = vec3(0.0, 0.34 + sin(uTime * 1.25) * 0.028, 0.0);
  float hubR = 0.33 + uBass * 0.068;

  // 4A. Back-half & Front-half Dual 3D Tilted Orbital Acoustic Rings (exact analytical ray-plane intersection!)
  // Ring 1: Equatorial 64-Band Radial Spectrum Dial (tilted 24 deg toward camera)
  vec3 r1N = normalize(vec3(sin(uTime * 0.22) * 0.14, 0.91, 0.39));
  vec3 r1U = normalize(cross(vec3(0.0, 0.0, 1.0), r1N));
  vec3 r1V = cross(r1N, r1U);
  float r1Den = dot(rd, r1N);
  float tRing1 = -1.0;
  vec3 ring1Col = vec3(0.0);
  float ring1Alpha = 0.0;
  if (abs(r1Den) > 0.002) {
    float tr = dot(hubPos - ro, r1N) / r1Den;
    if (tr > 0.0 && tr < 12.0) {
      vec3 hp = ro + rd * tr - hubPos;
      vec2 p2 = vec2(dot(hp, r1U), dot(hp, r1V));
      float r = length(p2);
      if (r > hubR * 1.08 && r < 1.38) {
        float ang = atan(p2.y, p2.x);
        float aNorm = fract((ang + 3.14159265) / 6.2831853 + uFlow * 0.02);
        // 64 discrete radial spectrum ticks radiating outward from a crisp circular glass dial ring
        float tickIdx = floor(aNorm * 64.0);
        float tickLocal = fract(aNorm * 64.0);
        float rNorm = abs(tickIdx / 32.0 - 1.0);
        float freq = clamp(0.03 + rNorm * 0.68, 0.03, 0.74);
        float fAmp = clamp(fft(freq) * (0.82 + 0.72 * rNorm), 0.0, 1.0);
        float innerR = hubR + 0.16;
        float tickLen = 0.045 + pow(fAmp, 0.85) * 0.42;
        float tickBar = smoothstep(0.18, 0.32, tickLocal) * smoothstep(0.82, 0.68, tickLocal)
          * smoothstep(innerR - 0.008, innerR + 0.006, r)
          * smoothstep(innerR + tickLen + 0.012, innerR + tickLen - 0.006, r);
        float dialRing = exp(-abs(r - innerR) * 95.0);
        float outerGuide = exp(-abs(r - (innerR + 0.46)) * 115.0) * 0.35;
        vec3 tCol = ecoBandColor(abs(tickIdx / 32.0 - 1.0));
        ring1Col = tCol * tickBar * (1.05 + fAmp * 1.25)
          + vec3(0.68, 0.98, 1.0) * dialRing * (0.75 + uMid * 0.55)
          + vec3(0.45, 0.92, 0.88) * outerGuide;
        ring1Alpha = clamp(tickBar * 0.92 + dialRing * 0.80 + outerGuide * 0.45, 0.0, 1.0);
        tRing1 = tr;
      }
    }
  }

  // Ring 2: Counter-tilted 360-deg Live Stereo Oscilloscope Waveform Halo
  vec3 r2N = normalize(vec3(-0.32, 0.78, -0.54));
  vec3 r2U = normalize(cross(vec3(1.0, 0.0, 0.0), r2N));
  vec3 r2V = cross(r2N, r2U);
  float r2Den = dot(rd, r2N);
  float tRing2 = -1.0;
  vec3 ring2Col = vec3(0.0);
  float ring2Alpha = 0.0;
  if (abs(r2Den) > 0.002) {
    float tr = dot(hubPos - ro, r2N) / r2Den;
    if (tr > 0.0 && tr < 12.0) {
      vec3 hp = ro + rd * tr - hubPos;
      vec2 p2 = vec2(dot(hp, r2U), dot(hp, r2V));
      float r = length(p2);
      if (r > hubR * 1.04 && r < 1.15) {
        float ang = atan(p2.y, p2.x);
        float wNorm = fract((ang + 3.14159265) / 6.2831853);
        float wVal = wave(wNorm);
        float baseR = hubR + 0.24;
        float targetR = baseR + wVal * (0.14 + uEnergy * 0.12);
        float waveLine = exp(-abs(r - targetR) * 82.0);
        float waveGlow = exp(-abs(r - targetR) * 18.0) * 0.38;
        float refCircle = exp(-abs(r - baseR) * 120.0) * 0.28;
        ring2Col = vec3(0.75, 1.0, 0.98) * waveLine * 1.45
          + vec3(0.10, 0.90, 0.82) * waveGlow * (0.65 + uHigh * 0.95)
          + vec3(0.95, 0.90, 0.62) * refCircle;
        ring2Alpha = clamp(waveLine + waveGlow * 0.7 + refCircle, 0.0, 1.0);
        tRing2 = tr;
      }
    }
  }

  // 4B. Central Refractive Hydro-Crystal Acoustic Sphere (exact ray-sphere intersection + Snell refraction)
  vec3 oc = ro - hubPos;
  float bSph = dot(oc, rd);
  float cSph = dot(oc, oc) - hubR * hubR;
  float disc = bSph * bSph - cSph;
  float tSph = 1e5;
  vec3 sphCol = vec3(0.0);
  bool hitSph = false;
  if (disc > 0.0) {
    float ts = -bSph - sqrt(disc);
    if (ts > 0.0) {
      tSph = ts;
      hitSph = true;
      vec3 hp = ro + rd * ts;
      vec3 baseN = normalize(hp - hubPos);

      // Real-time acoustic standing-wave displacement along the liquid crystal surface
      float lat = acos(clamp(baseN.y, -1.0, 1.0)) / 3.14159265;
      float lon = atan(baseN.z, baseN.x);
      float wDisp = wave(lat) * 0.14 + sin(lon * 6.0 - uFlow * 3.8 + lat * 10.0) * (0.04 + uMid * 0.09);
      vec3 tangU = normalize(cross(vec3(0.0, 1.0, 0.001), baseN));
      vec3 tangV = cross(baseN, tangU);
      vec3 N = normalize(baseN + tangU * (wDisp * 0.85) + tangV * (cos(lat * 18.0 - uFlow * 4.2) * (0.04 + uBass * 0.12)));

      // True Snell refraction of the sunlit geodesic conservatory dome behind the sphere
      vec3 refrR = refract(rd, N, 1.0 / 1.33);
      vec2 refrUvR = clamp(suv + refrR.xy * 0.11, vec2(0.01), vec2(0.99));
      vec2 refrUvG = clamp(suv + refrR.xy * 0.125, vec2(0.01), vec2(0.99));
      vec2 refrUvB = clamp(suv + refrR.xy * 0.14, vec2(0.01), vec2(0.99));
      vec3 refracted = vec3(
        sampleAtriumBackdrop(refrUvR, bgPan, 0.15).r,
        sampleAtriumBackdrop(refrUvG, bgPan, 0.15).g,
        sampleAtriumBackdrop(refrUvB, bgPan, 0.15).b
      );

      // Internal bioluminescent hydro-acoustic reactor core reacting directly to sub-bass & mids
      float viewDot = max(dot(-rd, N), 0.0);
      float coreDepth = pow(viewDot, 2.2);
      float plasmaBands = 0.5 + 0.5 * sin(lat * 26.0 - uFlow * 5.0 + fbm(vec2(lon * 2.0, lat * 4.0 + uTime * 0.6)) * 4.5);
      vec3 innerCore = mix(vec3(0.02, 0.78, 0.68), vec3(0.98, 0.92, 0.52), plasmaBands * uHigh + uBass * 0.45);
      float corePulse = coreDepth * (0.42 + uBass * 0.85 + plasmaBands * 0.32);

      // Specular sun reflection & crystal Fresnel rim
      float fres = pow(1.0 - viewDot, 3.0);
      float spec1 = pow(max(dot(reflect(rd, N), sunDir), 0.0), 88.0);
      float spec2 = pow(max(dot(reflect(rd, N), normalize(vec3(-0.6, 0.5, 0.6))), 0.0), 32.0);
      vec3 rimCol = mix(vec3(0.18, 0.98, 0.90), vec3(0.98, 0.96, 0.82), fres);

      sphCol = refracted * vec3(0.68, 0.96, 0.95) * 0.72;
      sphCol += innerCore * corePulse * 0.95;
      sphCol += rimCol * fres * (0.85 + uHigh * 0.45);
      sphCol += vec3(1.0, 0.99, 0.92) * spec1 * 1.45 + vec3(0.45, 0.98, 0.96) * spec2 * 0.45;
    }
  }

  // Proper depth compositing of back orbital rings -> 32-band spectrum columns -> central sphere -> front orbital rings
  // First composite anything behind the sphere & bars
  if (tRing1 > 0.0 && tRing1 > bestT && tRing1 > tSph) col = col + ring1Col * ring1Alpha;
  if (tRing2 > 0.0 && tRing2 > bestT && tRing2 > tSph) col = col + ring2Col * ring2Alpha;

  // Composite 32-band crystal spectrum amphitheater & peak caps
  if (bestAlpha > 0.0 && bestT < tSph) {
    col = mix(col, bestCol, bestAlpha);
  }

  // Composite back-half rings that are in front of the spectrum bars but behind the sphere
  if (tRing1 > 0.0 && tRing1 <= bestT && tRing1 > tSph) col = col + ring1Col * ring1Alpha;
  if (tRing2 > 0.0 && tRing2 <= bestT && tRing2 > tSph) col = col + ring2Col * ring2Alpha;

  // Composite central hydro-crystal sphere
  if (hitSph) {
    col = sphCol;
  }

  // If a spectrum bar is in front of the sphere (when camera orbits steeply)
  if (bestAlpha > 0.0 && bestT >= tSph && !hitSph) {
    col = mix(col, bestCol, bestAlpha);
  }

  // Composite front-half orbital rings in front of the sphere!
  if (tRing1 > 0.0 && tRing1 <= tSph) col = col + ring1Col * ring1Alpha;
  if (tRing2 > 0.0 && tRing2 <= tSph) col = col + ring2Col * ring2Alpha;

  // Subtle volumetric optical bloom from the active spectrum bars & central acoustic hub
  col += prismGlow;
  vec3 toHub = hubPos - ro;
  float tH = dot(toHub, rd);
  if (tH > 0.0) {
    float hubGlowD = length(ro + rd * tH - hubPos);
    col += mix(vec3(0.08, 0.92, 0.80), vec3(0.85, 0.98, 0.72), uHigh)
      * exp(-max(0.0, hubGlowD - hubR) * 5.2) * (0.14 + uBass * 0.28);
  }

  // 5. Optional Live Stereo Waveform Ribbon along the foreground conservatory waterline (gated by EQ Line toggle)
  if (uShowEqLine > 0.5) {
    float xMask = smoothstep(0.06, 0.16, suv.x) * smoothstep(0.94, 0.84, suv.x);
    float wSample = wave(clamp((suv.x - 0.06) / 0.88, 0.01, 0.99));
    float sSample = fft(clamp((suv.x - 0.06) / 0.88, 0.02, 0.96));
    float ly = 0.155 + wSample * (0.042 + uEnergy * 0.032) + sSample * 0.025;
    float coreLine = exp(-abs(suv.y - ly) * 210.0);
    float haloLine = exp(-abs(suv.y - ly) * 34.0) * 0.30;
    vec3 wCol = mix(vec3(0.24, 0.98, 0.88), vec3(1.0, 0.96, 0.76), sSample);
    col += wCol * (coreLine * 1.15 + haloLine) * xMask;
  }

  // Subtle framing vignette keeping full luminous clarity across the centerpiece visualizer
  col *= 1.0 - 0.16 * dot(uv * vec2(0.85, 1.0), uv * vec2(0.85, 1.0));
  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  // 17. VAULT-TEC OVERLOOK & DUSK WASTES — Atomic blast cog gate over glowing desert mesa
  vaultatrium: COMMON_HEADER + `
void main() {
  float px = 1.6 / min(uRes.x, uRes.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uCam.x * 0.82;
  float pitch = uCam.y * 0.22;
  float horizon = 0.02 + pitch;

  vec3 sky = mix(vec3(0.92, 0.50, 0.18), vec3(0.11, 0.14, 0.22), pow(clamp((uv.y - horizon) * 1.6, 0.0001, 1.0), 0.72));
  vec2 sunPos = vec2(0.05 - yaw * 0.28, horizon + 0.21);
  sky += vec3(1.0, 0.86, 0.52) * exp(-length(uv - sunPos) * 5.8) * 0.78;
  sky += vec3(1.0, 0.96, 0.86) * (1.0 - smoothstep(0.036 - px, 0.036 + px, length(uv - sunPos))) * 1.3;

  float mesaFar = horizon + floor((fbm(vec2((uv.x + yaw * 0.3) * 3.0, 1.5)) * 0.19) * 5.0) / 5.0;
  float mesaNear = horizon - 0.03 + sin((uv.x + yaw * 0.5) * 4.5) * 0.035 + fbm(vec2((uv.x + yaw * 0.5) * 14.0, 2.0)) * 0.018;
  vec3 col = sky;
  float farMask = 1.0 - smoothstep(mesaFar - px, mesaFar + px, uv.y);
  float strata = 0.82 + 0.18 * sin(uv.y * 120.0 + fbm(uv * 16.0) * 4.0);
  col = mix(col, mix(vec3(0.18, 0.11, 0.08), vec3(0.36, 0.21, 0.12), smoothstep(horizon - 0.05, mesaFar, uv.y)) * strata, farMask);
  float nearMask = 1.0 - smoothstep(mesaNear - px, mesaNear + px, uv.y);
  col = mix(col, mix(vec3(0.07, 0.055, 0.048), vec3(0.15, 0.10, 0.075), smoothstep(-0.3, mesaNear, uv.y)), nearMask);

  // Volumetric amber desert dust sunbeams streaming through the Vault cog aperture
  float rayAng = atan(uv.y - sunPos.y, uv.x - sunPos.x);
  float sunRays = pow(0.5 + 0.5 * sin(rayAng * 12.0 + uTime * 0.15), 4.0) * exp(-length(uv - sunPos) * 2.2);
  col += vec3(1.0, 0.72, 0.32) * sunRays * (0.18 + uBass * 0.25);

  // Centerpiece Vault-Tec Pip-Boy Phosphor-Green 32-Band Radial & Horizon Acoustic Visualizer
  vec2 gUv = uv - vec2(0.0, -0.02);
  float r = length(gUv);
  float ang = atan(gUv.y, gUv.x) + sin(uTime * 0.15) * 0.05;
  float tooth = smoothstep(0.32, 0.48, cos(ang * 8.0));
  float cogEdge = 0.495 - tooth * 0.068;
  float inDoor = smoothstep(cogEdge - px, cogEdge + px, r);
  float inAperture = 1.0 - inDoor;

  if (inAperture > 0.01) {
    // 32-band segmented Pip-Boy phosphor spectrum columns rising above the overlook catwalk
    float sx = clamp((uv.x + 0.39) / 0.78, 0.0, 1.0);
    float inSpan = step(-0.39, uv.x) * step(uv.x, 0.39);
    float bIdx = floor(sx * 32.0);
    float bLoc = fract(sx * 32.0);
    float fPos = pow((bIdx + 0.5) / 32.0, 1.28) * 0.88 + 0.03;
    float amp = fft(fPos) * (0.70 + 0.45 * pow(fPos, 0.42));
    float baseY = -0.27;
    float topY = baseY + 0.02 + amp * 0.34;
    float inCol = smoothstep(0.12, 0.24, bLoc) * (1.0 - smoothstep(0.76, 0.88, bLoc));
    float inH = smoothstep(baseY - px, baseY + px, uv.y) * (1.0 - smoothstep(topY - px, topY + px, uv.y));
    float seg = 0.55 + 0.45 * step(0.28, fract((uv.y - baseY) * 76.0));
    float scanline = 0.84 + 0.16 * sin(gl_FragCoord.y * 1.8);
    vec3 pipGreen = mix(vec3(0.08, 0.92, 0.36), vec3(0.72, 1.0, 0.46), smoothstep(0.55, 1.0, (uv.y - baseY) / max(0.02, topY - baseY)));
    float cap = exp(-abs(uv.y - (topY + 0.012)) * 170.0) * inCol * inSpan;
    col += pipGreen * inCol * inH * inSpan * inAperture * seg * scanline * (0.58 + amp * 1.15);
    col += vec3(0.84, 1.0, 0.72) * cap * inAperture * (0.65 + amp * 1.2);

    // Subtle Geiger / acoustic radar pulse ring expanding across the aperture
    float radarR = fract(uTime * 0.28) * 0.44;
    float radarRing = exp(-abs(r - radarR) * 95.0) * (1.0 - radarR / 0.46);
    col += vec3(0.16, 1.0, 0.48) * radarRing * inAperture * (0.28 + uBass * 0.65);

    if (uShowEqLine > 0.5) {
      float wVal = wave(clamp(uv.x * 0.9 + 0.5, 0.02, 0.98));
      float scanWave = exp(-abs(uv.y - (horizon - 0.02 + wVal * 0.075 * (0.5 + uEnergy))) * 135.0);
      col += vec3(0.22, 1.0, 0.52) * scanWave * inAperture * (0.45 + uMid * 0.85);
    }
  }

  float groove = 0.84 + 0.16 * sin(r * 52.0);
  float steelGrain = 0.88 + 0.12 * fbm(gUv * 38.0);
  vec3 vaultSteel = mix(vec3(0.11, 0.13, 0.16), vec3(0.09, 0.30, 0.58), smoothstep(0.55, 0.66, r)) * groove * steelGrain;
  col = mix(col, vaultSteel, inDoor * 0.97);
  float yellowRim = (1.0 - smoothstep(0.010 - px, 0.010 + px, abs(r - (cogEdge + 0.014)))) * inDoor;
  col = mix(col, vec3(0.95, 0.72, 0.12) * (0.75 + uBass * 0.35), yellowRim * 0.9);

  if (uv.y < -0.35) {
    float grate = 0.72 + 0.28 * sin(uv.x * 110.0) * sin(uv.y * 110.0);
    col = mix(col, vec3(0.075, 0.09, 0.11) * grate, 0.92);
  }
  float stanchion = (1.0 - smoothstep(0.004 - px, 0.004 + px, abs(fract(uv.x * 6.5 + 0.5) - 0.5) / 6.5)) * step(-0.36, uv.y) * step(uv.y, -0.31) * step(abs(uv.x), 0.44);
  float handRail = (1.0 - smoothstep(0.006 - px, 0.006 + px, abs(uv.y + 0.31))) * step(abs(uv.x), 0.46);
  col = mix(col, vec3(0.95, 0.75, 0.18), clamp(handRail + stanchion * 0.85, 0.0, 1.0) * 0.85);

  // Twin amber Vault klaxon beacons synchronized to bass beats
  float beaconL = length(uv - vec2(-0.56, 0.24));
  float beaconR = length(uv - vec2(0.56, 0.24));
  float blink = 0.45 + 0.55 * sin(uTime * 3.2 + uBass * 4.2);
  col += vec3(1.0, 0.56, 0.12) * (0.0065 / (beaconL * beaconL + 0.002) + 0.0065 / (beaconR * beaconR + 0.002)) * blink * (0.45 + uBass * 0.55);

  col *= 1.0 - 0.26 * dot(uv, uv);
  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  // 18. WINDOWS VISTA DREAMSCENE — 4K Volumetric Aero Glass Aurora & Ray-Traced Refractive Crystal Spheres
  vistadream: COMMON_HEADER + `
vec3 evalVistaBackdrop(vec2 p) {
  float diag = p.x * 0.62 + p.y * 0.78;
  // Iconic Aero teal-cobalt-emerald diagonal horizon sky
  vec3 bg = mix(vec3(0.008, 0.065, 0.175), vec3(0.022, 0.21, 0.39), clamp(p.y * 0.78 + 0.52, 0.0, 1.0));
  bg += vec3(0.02, 0.28, 0.36) * exp(-pow(p.y + 0.15 - p.x * 0.32, 2.0) * 5.2);
  bg += vec3(0.75, 0.92, 1.0) * starField(p * 1.9 + vec2(uTime * 0.015, 0.0)) * 0.32;

  // Sweeping luminous Aero glassmorphic aurora curtains with vertical shimmer filaments
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    float u = fi / 6.0;
    float fBin = fft(clamp(0.05 + u * 0.78, 0.02, 0.94));
    float flow = p.x * (1.85 + fi * 0.32) - uTime * (0.34 + fi * 0.07) + diag * 1.45;
    float curve = sin(flow) * (0.14 + 0.11 * uBass) + cos(p.x * 1.2 + uTime * 0.22 + fi) * 0.055;
    float yOff = -0.18 + u * 0.42 + curve - fBin * 0.10;
    float d = p.y - yOff;
    // Asymmetric upward volumetric fade (crisp glowing bottom edge, soft translucent plume above)
    float sheet = exp(-max(0.0, d) * (5.2 - u * 1.4)) * exp(-max(0.0, -d) * 32.0);
    float rays = 0.65 + 0.35 * sin(p.x * 26.0 + flow * 2.5 - uTime * 0.9 + fi * 1.7);
    float edgeLine = exp(-abs(d) * 95.0);
    vec3 ribCol = mix(vec3(0.04, 0.72, 1.0), vec3(0.14, 0.98, 0.64), smoothstep(0.15, 0.85, u));
    ribCol = mix(ribCol, vec3(0.68, 0.96, 1.0), edgeLine * 0.6);
    bg += ribCol * (sheet * rays * (0.28 + fBin * 0.42 + uMid * 0.25) + edgeLine * (0.24 + fBin * 0.38));
  }
  return bg;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 0.42, uCam.y * 0.28, -2.55);
  vec3 rd = normalize(vec3(uv, 1.52));

  vec3 col = evalVistaBackdrop(uv + uCam * 0.18);

  // Ray-traced 3D crystal glass Aero spheres with Snell refraction, chromatic dispersion & studio glints
  float bestT = 1e6;
  vec3 hitN = vec3(0.0);
  vec3 hitPos = vec3(0.0);
  float hitAmp = 0.0;
  float hitRad = 0.2;
  int hitIdx = -1;

  for (int s = 0; s < 6; s++) {
    float fs = float(s);
    float amp = fft(clamp(0.08 + fs * 0.14, 0.02, 0.94));
    vec3 cen = vec3(
      sin(fs * 2.08 + uTime * (0.26 + fs * 0.03)) * (0.68 + mod(fs, 2.0) * 0.24),
      cos(fs * 1.62 + uTime * (0.22 + fs * 0.025)) * 0.34 + (mod(fs, 3.0) - 1.0) * 0.09,
      -0.25 + sin(fs * 1.3 + uTime * 0.18) * 0.75
    );
    float rad = 0.135 + mod(fs, 3.0) * 0.052 + amp * 0.038;
    vec3 oc = ro - cen;
    float b = dot(oc, rd);
    float c = dot(oc, oc) - rad * rad;
    float disc = b * b - c;
    if (disc > 0.0) {
      float tHit = -b - sqrt(disc);
      if (tHit > 0.05 && tHit < bestT) {
        bestT = tHit;
        hitPos = ro + rd * tHit;
        hitN = normalize(hitPos - cen);
        hitAmp = amp;
        hitRad = rad;
        hitIdx = s;
      }
    }
  }

  if (hitIdx >= 0) {
    // Physical Snell refraction with RGB Cauchy chromatic offset through optical glass sphere
    vec3 refrR = refract(rd, hitN, 1.0 / 1.48);
    vec3 refrG = refract(rd, hitN, 1.0 / 1.51);
    vec3 refrB = refract(rd, hitN, 1.0 / 1.54);
    vec2 bgUv = uv + uCam * 0.18;
    vec3 transCol = vec3(
      evalVistaBackdrop(bgUv + refrR.xy * 0.26).r,
      evalVistaBackdrop(bgUv + refrG.xy * 0.26).g,
      evalVistaBackdrop(bgUv + refrB.xy * 0.26).b
    );
    float ndv = max(dot(hitN, -rd), 0.0);
    float fres = 0.06 + 0.94 * pow(1.0 - ndv, 3.6);
    vec3 reflDir = reflect(rd, hitN);
    vec3 envRefl = evalVistaBackdrop(reflDir.xy * 0.65 + vec2(0.0, 0.12)) * 1.15;

    // Dual studio softbox specular reflections + internal lens caustic bloom
    vec3 keyL = normalize(vec3(-0.55, 0.72, -0.58));
    vec3 rimL = normalize(vec3(0.68, -0.35, -0.45));
    float spec1 = pow(max(dot(reflect(-keyL, hitN), -rd), 0.0), 96.0);
    float spec2 = pow(max(dot(reflect(-rimL, hitN), -rd), 0.0), 32.0);
    float softbox = smoothstep(0.72, 0.92, dot(hitN, normalize(vec3(-0.45, 0.68, -0.58))));
    vec3 tint = mix(vec3(0.32, 0.94, 1.0), vec3(0.45, 1.0, 0.80), float(hitIdx) / 5.0);

    vec3 glass = mix(transCol * (1.12 + hitAmp * 0.35), envRefl + tint * 0.35, fres);
    glass += vec3(0.95, 1.0, 1.0) * (spec1 * 1.9 + softbox * 0.22);
    glass += tint * (spec2 * 0.55 + fres * (0.45 + hitAmp * 0.65));

    // Clean anti-aliased edge blend at grazing angles
    float edgeAA = smoothstep(0.0, 0.16, ndv);
    col = mix(col, glass, edgeAA);
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x * 0.55 + 0.5, 0.02, 0.98));
    float yEq = -0.39 + sp * 0.08 + wave(clamp(uv.x * 0.55 + 0.5, 0.0, 1.0)) * 0.022;
    col += vec3(0.28, 0.98, 0.86) * exp(-abs(uv.y - yEq) * 145.0) * (0.42 + sp * 0.72);
  }

  if (uLight > 0.5) col = mix(col, vec3(0.84, 0.95, 1.0), 0.22);
  col *= 1.0 - 0.20 * dot(uv, uv);
  vec3 mapped = acesToneMap(col * 1.08);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  // 19. WINDOWS 8 METRO TILES 3D — True 3D Raymarched Beveled Live-Tile Panorama Wall (Zero Horizon Aliasing!)
  win8metro: COMMON_HEADER + `
float metroTileAmp(vec2 id) {
  float bin = clamp((id.x + 4.5) / 9.5 * 0.72 + fract(id.y * 0.31 + 0.17) * 0.24, 0.03, 0.95);
  return fft(bin);
}
vec3 metroPalette(vec2 id) {
  float idx = mod(abs(id.x * 3.0 + id.y * 7.0 + 19.0), 7.0);
  if (idx < 1.0) return vec3(0.00, 0.67, 0.66); // Metro Teal
  if (idx < 2.0) return vec3(0.10, 0.63, 0.89); // Cobalt
  if (idx < 3.0) return vec3(0.55, 0.75, 0.15); // Lime
  if (idx < 4.0) return vec3(0.85, 0.00, 0.45); // Magenta
  if (idx < 5.0) return vec3(0.94, 0.59, 0.04); // Amber
  if (idx < 6.0) return vec3(0.42, 0.00, 1.00); // Indigo
  return vec3(0.36, 0.46, 0.56);                // Steel
}
float metroMap(vec3 p, out vec2 tileId, out vec2 localUv, out float tileDepth) {
  // Architectural floating 3D Live-Tile Panorama Wall spanning X in [-4.5..4.5], Y in [-2.2..2.2]
  float wallBound = max(abs(p.x) - 4.42, abs(p.y) - 2.18);
  vec2 cellSz = vec2(0.98, 0.98);
  vec2 g = p.xy / cellSz;
  vec2 id = floor(g);
  // Wide 2x1 Metro tiles on alternating rows/columns
  float isWide = step(0.58, hash(vec2(floor(id.x * 0.5), id.y + 11.0)));
  vec2 effId = id;
  vec2 f = fract(g) - 0.5;
  vec2 halfExt = vec2(0.445, 0.445);
  if (isWide > 0.5) {
    float pairX = floor(id.x * 0.5);
    effId = vec2(pairX * 2.0, id.y);
    float localX = (p.x - (pairX * 2.0 + 1.0) * cellSz.x);
    f = vec2(localX / (cellSz.x * 2.0), f.y);
    halfExt = vec2(0.935, 0.445);
    vec2 qLocal = vec2(localX, (fract(g.y) - 0.5) * cellSz.y);
    float amp = metroTileAmp(effId);
    float extZ = 0.08 + amp * 0.42 + uBass * 0.05;
    vec3 d3 = abs(vec3(qLocal, p.z + extZ * 0.5)) - vec3(halfExt, extZ * 0.5);
    float boxD = length(max(d3, 0.0)) + min(max(d3.x, max(d3.y, d3.z)), 0.0) - 0.018;
    float wallD = max(boxD, wallBound);
    float backD = 0.12 - p.z; // recessed charcoal architectural backplane behind tiles
    tileId = effId;
    localUv = vec2(localX / (halfExt.x * 2.0) + 0.5, qLocal.y / (halfExt.y * 2.0) + 0.5);
    tileDepth = extZ;
    return min(wallD, backD);
  }
  vec2 qLocal = f * cellSz;
  float amp = metroTileAmp(effId);
  float extZ = 0.08 + amp * 0.42 + uBass * 0.05;
  vec3 d3 = abs(vec3(qLocal, p.z + extZ * 0.5)) - vec3(halfExt, extZ * 0.5);
  float boxD = length(max(d3, 0.0)) + min(max(d3.x, max(d3.y, d3.z)), 0.0) - 0.018;
  float wallD = max(boxD, wallBound);
  float backD = 0.12 - p.z;
  tileId = effId;
  localUv = qLocal / (halfExt * 2.0) + 0.5;
  tileDepth = extZ;
  return min(wallD, backD);
}
vec3 metroNormal(vec3 p) {
  vec2 e = vec2(0.0035, 0.0);
  vec2 d1, d2; float d3;
  return normalize(vec3(
    metroMap(p + e.xyy, d1, d2, d3) - metroMap(p - e.xyy, d1, d2, d3),
    metroMap(p + e.yxy, d1, d2, d3) - metroMap(p - e.yxy, d1, d2, d3),
    metroMap(p + e.yyx, d1, d2, d3) - metroMap(p - e.yyx, d1, d2, d3)
  ));
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  // Subtle architectural studio 3/4 camera angle (zero infinite horizon squishing!)
  float yaw = 0.24 + uCam.x * 0.38 + sin(uTime * 0.22) * 0.08;
  float pitch = -0.07 + uCam.y * 0.24 + cos(uTime * 0.18) * 0.04;
  vec3 ro = vec3(sin(yaw) * 4.85, sin(pitch) * 3.1, -cos(yaw) * 4.85);
  vec3 target = vec3(0.0, 0.0, -0.15);
  vec3 fwd = normalize(target - ro);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
  vec3 up = cross(fwd, right);
  vec3 rd = normalize(fwd * 1.48 + right * uv.x + up * uv.y);

  // Clean charcoal architectural studio backdrop
  vec3 col = mix(vec3(0.025, 0.032, 0.048), vec3(0.062, 0.078, 0.105), clamp(1.0 - length(uv) * 0.72, 0.0, 1.0));

  float t = 0.0;
  bool hit = false;
  vec2 tileId = vec2(0.0);
  vec2 localUv = vec2(0.5);
  float tileDepth = 0.1;
  for (int i = 0; i < 64; i++) {
    vec3 p = ro + rd * t;
    float d = metroMap(p, tileId, localUv, tileDepth);
    if (d < 0.0025) { hit = true; break; }
    if (t > 14.0) break;
    t += clamp(d * 0.72, 0.012, 0.45);
  }

  if (hit) {
    vec3 hp = ro + rd * t;
    vec3 n = metroNormal(hp);
    vec3 keyL = normalize(vec3(-0.55, 0.65, -0.78));
    vec3 fillL = normalize(vec3(0.72, -0.25, -0.60));
    float diffK = max(dot(n, keyL), 0.0);
    float diffF = max(dot(n, fillL), 0.0);
    float spec = pow(max(dot(reflect(-keyL, n), -rd), 0.0), 36.0);
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.2);

    if (hp.z > 0.095) {
      // Recessed matte anodized mounting backplane with soft ambient occlusion under extruded tiles
      float ao = smoothstep(0.0, 0.16, abs(fract(hp.x / 0.98) - 0.5)) * smoothstep(0.0, 0.16, abs(fract(hp.y / 0.98) - 0.5));
      col = vec3(0.028, 0.034, 0.046) * (0.55 + 0.45 * ao) + vec3(0.03, 0.05, 0.08) * diffK;
    } else {
      float amp = metroTileAmp(tileId);
      vec3 baseCol = metroPalette(tileId);
      // Slight glossy Metro glass sheen on front face vs darker anodized extruded side walls
      float isFront = smoothstep(0.65, 0.92, -n.z);
      vec3 faceCol = baseCol * (0.58 + 0.55 * diffK + 0.22 * diffF);
      vec3 sideCol = baseCol * 0.34 * (0.45 + 0.65 * diffK + 0.35 * diffF);
      vec3 surf = mix(sideCol, faceCol, isFront);

      // Live audio equalizer bars & Metro tile indicator rendered cleanly on each front tile face
      if (isFront > 0.5) {
        vec2 lu = clamp(localUv, 0.0, 1.0);
        // Subtle Metro inner top-edge sheen
        surf += vec3(0.14) * smoothstep(0.86, 0.98, lu.y);
        // 6 crisp live audio meter bars inside the lower-middle zone of each tile
        float inMeter = step(0.14, lu.x) * step(lu.x, 0.86) * step(0.22, lu.y) * step(lu.y, 0.76);
        if (inMeter > 0.5) {
          float mx = (lu.x - 0.14) / 0.72;
          float my = (lu.y - 0.22) / 0.54;
          float bId = floor(mx * 6.0);
          float bFr = fract(mx * 6.0);
          float bAmp = fft(clamp((tileId.x + 4.5) / 10.0 + bId * 0.06, 0.03, 0.95));
          float barMask = smoothstep(0.12, 0.18, bFr) * smoothstep(0.88, 0.82, bFr)
                        * smoothstep(bAmp + 0.08, bAmp + 0.02, my);
          surf = mix(surf, vec3(1.0, 1.0, 1.0), barMask * (0.36 + amp * 0.44));
        }
        // Bottom-left Metro live-tile status bar line
        float labelBar = smoothstep(0.09, 0.11, lu.y) * smoothstep(0.15, 0.13, lu.y)
                       * smoothstep(0.12, 0.14, lu.x) * smoothstep(0.54, 0.50, lu.x);
        surf = mix(surf, vec3(0.95, 0.98, 1.0), labelBar * 0.45);
      }

      // Crisp specular edge bevel highlight & audio energy emissive lift
      surf += vec3(0.92, 0.96, 1.0) * (spec * 0.34 + fres * 0.22);
      surf += baseCol * (amp * 0.32 * isFront);
      col = surf;
    }
  }

  // Optional clean Metro bottom horizon accent trace (gated by bottom EQ Line toggle)
  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x * 0.55 + 0.5, 0.03, 0.97));
    float yLine = -0.42 + sp * 0.085;
    col += vec3(0.08, 0.86, 0.96) * exp(-abs(uv.y - yLine) * 145.0) * (0.35 + sp * 0.65);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.08), 1.0);
}
`,

  // 20. MILKDROP MIRROR KALEIDOSCOPE — 4K Dichroic Crystal Mirror Chamber & Cauchy Prismatic Dispersion
  kaleidoscope: COMMON_HEADER + `
vec3 evalDichroicCell(vec2 p, float zOff, float spec) {
  vec2 q = rot2(sin(uTime * 0.32 + zOff * 0.45) * 0.55) * p;
  float w1 = fbm(q * 3.8 + vec2(zOff * 0.35, -uTime * 0.22));
  float w2 = fbm(q * 6.4 - vec2(uTime * 0.18, zOff * 0.42) + w1 * 1.6);

  // Beveled triangular crystal lattice facets inside the mirror sector
  vec2 g = q * 7.5 + vec2(w1, w2) * 1.15;
  vec2 f = fract(g) - 0.5;
  float hex = max(abs(f.x) * 0.866 + abs(f.y) * 0.5, abs(f.y));
  float facetEdge = exp(-abs(hex - 0.44) * 34.0);
  float bevel = smoothstep(0.46, 0.18, hex);

  // Thin-film dichroic interference spectrum
  float phase = w2 * 5.2 + zOff * 0.65 + uMid * 1.4;
  vec3 irid = 0.52 + 0.48 * cos(phase + vec3(0.0, 2.094, 4.188));
  vec3 jewel = mix(vec3(0.08, 0.78, 1.0), vec3(0.96, 0.24, 0.72), w1);
  vec3 c = mix(jewel, irid, 0.55) * (0.28 + bevel * 0.65 + spec * 0.85);
  c += vec3(1.0, 0.94, 0.82) * facetEdge * (0.45 + uHigh * 0.85);
  return c;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  uv += uCam * 0.16;
  float r = length(uv);
  float rawA = atan(uv.y, uv.x);
  float a = rawA + uTime * 0.18;

  // 12-fold optical mirror kaleidoscope chamber
  float folds = 12.0;
  float sector = 3.14159265 / folds;
  float sectorLocal = mod(a, 2.0 * sector) - sector;
  float mirrorSeam = abs(sectorLocal);
  float foldA = mirrorSeam;
  vec2 p = vec2(cos(foldA), sin(foldA)) * r;

  float z = 0.42 / max(0.045, r) - uFlow * 1.15;
  float spec = fft(clamp(fract(r * 0.92 + 0.05), 0.02, 0.96));

  // RGB Cauchy chromatic dispersion across 3 optical depth planes
  float disp = (0.012 + uBass * 0.016) * smoothstep(0.04, 0.55, r);
  vec3 layerNear = vec3(
    evalDichroicCell(p * (1.0 + disp), z, spec).r,
    evalDichroicCell(p, z, spec).g,
    evalDichroicCell(p * (1.0 - disp), z, spec).b
  );
  vec3 layerFar = evalDichroicCell(p * 1.85, z * 1.55 + 2.4, spec) * 0.55;

  vec3 col = (layerNear * 0.85 + layerFar * 0.48) * smoothstep(0.015, 0.10, r);

  // Silvered optical mirror join ribs with specular highlights
  float seamDist = min(mirrorSeam, sector - mirrorSeam) * r;
  float mirrorRib = exp(-seamDist * 220.0);
  col += vec3(0.86, 0.94, 1.0) * mirrorRib * (0.38 + uHigh * 0.45) * smoothstep(0.03, 0.16, r);

  // Pulsing golden concentric mandala rings
  float ring1 = exp(-abs(r - (0.26 + uBass * 0.14)) * 42.0);
  float ring2 = exp(-abs(r - (0.48 + uMid * 0.09)) * 34.0);
  col += vec3(1.0, 0.82, 0.38) * ring1 * (0.65 + uBass * 0.85);
  col += vec3(0.24, 0.92, 1.0) * ring2 * (0.45 + uMid * 0.65);
  col += vec3(1.0, 0.96, 0.90) * exp(-r * 18.0) * (0.85 + uEnergy * 0.95);

  if (uShowEqLine > 0.5) {
    float eqR = 0.34 + fft(clamp(foldA / sector, 0.02, 0.96)) * 0.16;
    col += vec3(0.95, 0.98, 1.0) * exp(-abs(r - eqR) * 110.0) * 0.58;
  }

  col *= 1.0 - 0.22 * dot(uv, uv);
  vec3 mapped = acesToneMap(col * 1.05);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  // 21. EINSTEIN-ROSEN WORMHOLE — 4K Curved Spacetime Throat, Gravitational Lensing & Plasma Filaments
  wormhole: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 drift = vec2(sin(uTime * 0.42), cos(uTime * 0.35)) * (0.035 + uBass * 0.03);
  vec3 rd = normalize(vec3(uv + drift, 1.32));
  rd.xz *= rot2(uCam.x * 0.42);
  rd.yz *= rot2(-uCam.y * 0.28);

  float rScreen = length(rd.xy);
  float throatR = 0.24 + uBass * 0.025;
  float ang = atan(rd.y, rd.x + 1e-5);

  // Curved Morris-Thorne metric deflection around the Einstein-Rosen throat
  float deflect = throatR * throatR / max(rScreen * rScreen, 0.014);
  vec2 lensedUv = rd.xy * (1.0 + deflect * 0.58);

  // Entrance universe (deep sapphire cosmos) vs destination universe visible through the throat (warm golden nebula)
  float insideThroat = smoothstep(throatR + 0.015, throatR - 0.015, rScreen);
  vec2 destUv = (rd.xy / max(throatR, 0.05)) * (1.0 + 0.45 / max(throatR - rScreen + 0.18, 0.12));
  float nebDest = fbm(destUv * 2.4 + vec2(uTime * 0.08, -uTime * 0.05));
  vec3 destSpace = vec3(0.025, 0.012, 0.008)
                 + vec3(0.95, 0.56, 0.18) * pow(nebDest, 2.2) * (0.75 + uMid * 0.55)
                 + vec3(1.0, 0.88, 0.65) * starField(destUv * 1.45) * 1.15;

  float nebOuter = fbm(lensedUv * 2.2 - vec2(uTime * 0.04, uTime * 0.03));
  vec3 outerSpace = vec3(0.004, 0.009, 0.024)
                  + vec3(0.08, 0.32, 0.72) * pow(nebOuter, 2.4) * 0.75
                  + vec3(0.82, 0.92, 1.0) * starField(lensedUv * 1.85) * 1.10;

  vec3 col = mix(outerSpace, destSpace, insideThroat);

  // Volumetric relativistic spacetime tunnel & helical plasma streams plunging into the throat
  vec3 plasma = vec3(0.0);
  for (int i = 0; i < 28; i++) {
    float fi = float(i) / 27.0;
    float z = 0.55 + fi * 4.2;
    float twist = ang + z * (0.75 + uMid * 0.35) - uFlow * 0.85;
    float radiusAtZ = throatR + (1.0 - exp(-z * 0.52)) * 0.72;
    float dShell = abs(rScreen - radiusAtZ * 0.88);
    float shell = exp(-dShell * (14.0 - fi * 5.0));

    float nFil = fbm3(vec3(cos(twist) * 2.4, sin(twist) * 2.4, z * 1.35 - uFlow * 1.65));
    float sp = fft(clamp(fract(fi + abs(sin(twist * 2.0)) * 0.25), 0.02, 0.94));
    float filament = pow(smoothstep(0.32, 0.86, nFil), 2.1);

    // Relativistic Doppler color shift (blue-cyan approaching throat -> magenta-gold inner shear)
    vec3 cStream = mix(vec3(0.10, 0.82, 1.0), vec3(0.68, 0.26, 1.0), fi);
    cStream = mix(cStream, vec3(1.0, 0.66, 0.24), smoothstep(0.55, 0.95, sp) * (1.0 - fi * 0.5));
    plasma += cStream * shell * filament * (0.065 + sp * 0.145) * (1.0 - fi * 0.45);
  }
  col += plasma * (0.95 + uEnergy * 0.65);

  // Crisp Einstein photon ring & gravitational shear halo right on the throat boundary
  float photonRing = exp(-abs(rScreen - throatR) * 85.0);
  float innerHalo = exp(-abs(rScreen - throatR) * 14.0);
  col += vec3(0.95, 0.98, 1.0) * photonRing * (1.6 + uBass * 1.4);
  col += mix(vec3(0.18, 0.78, 1.0), vec3(1.0, 0.62, 0.24), 0.5 + 0.5 * cos(ang * 2.0 - uTime)) * innerHalo * (0.42 + uEnergy * 0.55);

  if (uShowEqLine > 0.5) {
    float eqSp = fft(clamp(abs(ang) / 3.14159, 0.02, 0.96));
    float eqRad = throatR + 0.08 + eqSp * 0.16;
    col += vec3(0.38, 0.96, 1.0) * exp(-abs(rScreen - eqRad) * 95.0) * (0.45 + eqSp * 0.75);
  }

  col *= 1.0 - 0.18 * dot(uv, uv);
  vec3 mapped = acesToneMap(col * 1.08);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  // 22. JULIA ORBIT-TRAP FRACTAL — 4K Analytic Distance-Estimated 3D-Lit Iridescent Opal Fractal (Zero Banding!)
  julia: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float zoom = 2.18 - uBass * 0.24;
  vec2 z = uv * zoom + uCam * 0.36;
  vec2 dz = vec2(1.0, 0.0);

  float t = uTime * 0.26;
  vec2 c = vec2(
    -0.745 + cos(t) * 0.052 + uBass * 0.018,
     0.186 + sin(t * 1.27) * 0.044 + uMid * 0.018
  );

  float minCross = 1e6;
  float minRing = 1e6;
  float iter = 0.0;
  float escaped = 0.0;

  // 76 iterations with complex derivative dz for analytic distance estimation & 3D surface normals
  for (int i = 0; i < 76; i++) {
    // dz = 2 * z * dz
    dz = 2.0 * vec2(z.x * dz.x - z.y * dz.y, z.x * dz.y + z.y * dz.x);
    z = vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + c;
    float r2 = dot(z, z);
    minCross = min(minCross, min(abs(z.x), abs(z.y)));
    minRing = min(minRing, abs(sqrt(r2) - (0.82 + uBass * 0.12)));
    if (r2 > 256.0) {
      escaped = 1.0;
      break;
    }
    iter += 1.0;
  }

  float r = sqrt(max(dot(z, z), 1e-6));
  float dr = sqrt(max(dot(dz, dz), 1e-6));
  // Smooth continuous escape potential (eliminates all discrete integer iteration banding)
  float smoothPot = escaped > 0.5 ? (iter + 1.0 - log2(log2(max(r, 1.001)))) : iter;
  float de = escaped > 0.5 ? (0.5 * r * log(max(r, 1.001)) / dr) : 0.0;

  // Analytic 3D surface normal from complex gradient z / dz for real directional metallic-opal lighting
  vec2 grad = vec2(z.x * dz.x + z.y * dz.y, z.y * dz.x - z.x * dz.y) / max(dot(dz, dz), 1e-6);
  vec3 n = normalize(vec3(normalize(grad + vec2(1e-5)) * (escaped > 0.5 ? 0.72 : 0.25), 0.72));
  vec3 lightDir = normalize(vec3(cos(uTime * 0.4) * 0.65, 0.58, 0.78));
  vec3 viewDir = vec3(0.0, 0.0, 1.0);
  float diff = max(dot(n, lightDir), 0.0);
  float spec = pow(max(dot(reflect(-lightDir, n), viewDir), 0.0), 48.0);
  float fres = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0);

  float specBin = fft(clamp(fract(smoothPot * 0.045 + 0.08), 0.02, 0.96));
  // Iridescent labradorite / bismuth-opal cosine palette
  vec3 opal = 0.52 + 0.48 * cos(smoothPot * 0.18 + vec3(0.4, 2.0, 3.6) + uMid * 0.9);
  vec3 deepInterior = mix(vec3(0.012, 0.018, 0.042), vec3(0.10, 0.24, 0.46), exp(-minRing * 6.0));

  vec3 col;
  if (escaped > 0.5) {
    float ao = clamp(pow(de * 28.0, 0.26), 0.14, 1.0);
    float edgeGlow = exp(-de * (120.0 - uBass * 35.0));
    col = opal * (0.20 + diff * 0.88) * ao * (0.72 + specBin * 0.75);
    col += vec3(0.95, 0.98, 1.0) * spec * 0.95 * ao;
    col += mix(vec3(0.24, 0.94, 1.0), vec3(1.0, 0.74, 0.34), specBin) * edgeGlow * (0.85 + uBass * 0.95);
    col += vec3(0.45, 0.85, 1.0) * fres * 0.28;
  } else {
    float trapGlow = exp(-minCross * 9.0) * 0.65 + exp(-minRing * 11.0) * 0.75;
    col = deepInterior + mix(vec3(0.16, 0.92, 1.0), vec3(1.0, 0.58, 0.26), uHigh) * trapGlow * (0.45 + uEnergy * 0.75);
  }

  if (uShowEqLine > 0.5) {
    float spEq = fft(clamp(uv.x * 0.55 + 0.5, 0.02, 0.98));
    float yEq = -0.40 + spEq * 0.08;
    col += vec3(0.42, 0.96, 1.0) * exp(-abs(uv.y - yEq) * 145.0) * (0.38 + spEq * 0.72);
  }

  col *= 1.0 - 0.18 * dot(uv, uv);
  vec3 mapped = acesToneMap(col * 1.08);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  // 23. ABYSSAL REEF OBSERVATORY — Deep-Ocean Acrylic Dome, Caustics & Bioluminescent Jellyfish
  abyssal: COMMON_HEADER + `
void main() {
  float px = 1.6 / min(uRes.x, uRes.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 look = uv + uCam * 0.20;

  // Deep Ocean Bathyal Gradient + crisp surface refraction
  float depthT = clamp(0.5 - look.y * 0.72, 0.0, 1.0);
  vec3 col = mix(vec3(0.015, 0.25, 0.42), vec3(0.004, 0.022, 0.062), depthT);

  // Volumetric Sunlit Caustic Rays cascading from surface
  float rays = 0.0;
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float rx = look.x - (fi - 2.5) * 0.27 + look.y * 0.24 + sin(uTime * 0.38 + fi) * 0.05;
    rays += exp(-rx * rx * 52.0) * smoothstep(-0.32, 0.55, look.y);
  }
  col += vec3(0.14, 0.78, 0.96) * rays * (0.26 + uMid * 0.30);

  // Translucent 3D-shaded Bioluminescent Jellyfish with Fresnel rims & radial canopy ribs
  for (int j = 0; j < 6; j++) {
    float fj = float(j);
    vec2 jc = vec2(
      -0.62 + mod(fj * 0.37 + uTime * (0.018 + fj * 0.003), 1.24),
      -0.14 + sin(uTime * 0.62 + fj * 1.4) * 0.20 + mod(fj * 0.19, 0.38) - 0.15
    );
    float jR = 0.048 + mod(fj, 3.0) * 0.015;
    vec2 jd = look - jc;
    float pulse = sin(uTime * 2.2 + fj * 1.1) * (0.13 + uBass * 0.18);
    vec2 jb = vec2(jd.x * (1.0 - pulse), jd.y * (1.38 + pulse));
    float bell = length(jb);
    vec3 jTint = mix(vec3(0.16, 0.92, 1.0), vec3(0.94, 0.34, 0.94), mod(fj, 2.0));
    if (jd.y > -0.004) {
      float body = 1.0 - smoothstep(jR - px, jR + px, bell);
      float fres = pow(clamp(bell / max(jR, 0.001), 0.0, 1.0), 2.4);
      float ribs = 0.65 + 0.35 * cos(atan(jb.y, jb.x) * 12.0);
      float organ = exp(-length((jd - vec2(0.0, jR * 0.22)) * vec2(1.4, 2.2)) * 45.0);
      col += jTint * body * (0.22 + fres * 0.92 * ribs) * (0.55 + uHigh * 0.45);
      col += vec3(1.0, 0.76, 0.94) * organ * body * 0.75;
    }
    // Triple flowing oral arms & delicate stinging filaments
    for (int t = -1; t <= 1; t++) {
      float ft = float(t);
      float sway = sin(jd.y * 32.0 + uTime * 2.6 + fj + ft * 1.3) * 0.012;
      float tent = exp(-abs(jd.x - ft * jR * 0.26 - sway) * 210.0)
                 * smoothstep(-jR * 2.5, 0.0, jd.y) * smoothstep(0.006, -0.006, jd.y);
      col += jTint * tent * (0.48 - abs(ft) * 0.14);
    }
  }

  // Crisp machined bathysphere acrylic dome structural steel arch & warm brass deck cove
  float archD = abs(length(uv - vec2(0.0, -0.58)) - 1.12) - 0.016;
  float arch1 = 1.0 - smoothstep(-px, px, archD);
  float arch2D = abs(abs(uv.x) - 0.48 - uv.y * 0.15) - 0.011;
  float arch2 = (1.0 - smoothstep(-px, px, arch2D)) * smoothstep(-0.35, 0.5, uv.y);
  col = mix(col, vec3(0.03, 0.055, 0.085), clamp(arch1 * 0.94 + arch2 * 0.72, 0.0, 1.0));
  col += vec3(0.98, 0.68, 0.24) * exp(-abs(archD) * 180.0) * 0.65;

  // Optional bottom harmonic floor wave (gated by EQ Line toggle)
  if (uShowEqLine > 0.5 && uv.y < -0.34) {
    float waveY = -0.40 + fft(clamp(uv.x * 0.5 + 0.5, 0.02, 0.96)) * 0.12;
    float glow = exp(-abs(uv.y - waveY) * 115.0);
    col += vec3(0.18, 0.94, 0.98) * glow * (0.65 + uBass * 0.5);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  // 25. RAINLIT LOFT CONSERVATORY — 4K Refractive Raindrop Lenses, Multi-Depth Skyline Bokeh & Hearth
  rainloft: COMMON_HEADER + `
vec3 evalCityScene(vec2 p, float blurLevel) {
  // Deep rain-soaked twilight sky with warm metropolitan horizon pollution haze
  vec3 sky = mix(vec3(0.012, 0.018, 0.044), vec3(0.065, 0.052, 0.125), smoothstep(0.45, -0.22, p.y));
  sky += vec3(0.18, 0.10, 0.14) * exp(-pow((p.y + 0.22) * 3.8, 2.0));

  // Layer 1: Distant hazy skyscraper range
  float dCol = floor(p.x * 11.0 + 3.2);
  float dH = -0.24 + hash(vec2(dCol, 1.7)) * 0.42;
  if (p.y < dH) {
    sky = mix(sky, vec3(0.028, 0.034, 0.068), 0.78);
  }

  // Layer 2: Midground dark glass towers with warm golden & cyan office windows
  float bCol = floor(p.x * 16.5);
  float bSeed = hash(vec2(bCol, 9.3));
  float bH = -0.32 + bSeed * 0.52;
  if (p.y < bH) {
    sky = mix(sky, vec3(0.016, 0.022, 0.045), 0.92);
    vec2 wGrid = vec2(p.x * 68.0, p.y * 58.0);
    vec2 wCell = fract(wGrid);
    vec2 wId = floor(wGrid);
    float wRnd = hash(wId + vec2(bCol * 3.1, 4.7));
    float wSoft = mix(0.08, 0.28, blurLevel);
    float winMask = smoothstep(0.16 - wSoft, 0.16 + wSoft, wCell.x) * smoothstep(0.84 + wSoft, 0.84 - wSoft, wCell.x)
                  * smoothstep(0.20 - wSoft, 0.20 + wSoft, wCell.y) * smoothstep(0.76 + wSoft, 0.76 - wSoft, wCell.y);
    float lit = step(0.62, wRnd);
    vec3 wTint = mix(vec3(1.0, 0.70, 0.30), vec3(0.28, 0.86, 1.0), step(0.84, wRnd));
    sky += wTint * winMask * lit * (0.48 + 0.25 * sin(uTime * 0.7 + wRnd * 14.0));
  }

  // Layer 3: Soft out-of-focus cinematic city street-lamp & neon bokeh discs
  for (int k = 0; k < 14; k++) {
    float fk = float(k);
    vec2 s = hash22(vec2(fk * 4.13, fk * 2.91 + 0.5));
    vec2 bp = vec2((s.x - 0.5) * 1.65, -0.35 + s.y * 0.42);
    float br = mix(0.024, 0.056, blurLevel) * (0.7 + fract(s.x * 7.3) * 0.65);
    float d = length(p - bp);
    float disc = smoothstep(br, br * 0.28, d);
    float ring = 0.65 + 0.35 * smoothstep(br * 0.45, br * 0.88, d);
    vec3 bCol2 = fk < 5.0 ? vec3(1.0, 0.58, 0.20) : (fk < 10.0 ? vec3(0.24, 0.84, 1.0) : vec3(1.0, 0.26, 0.52));
    sky += bCol2 * disc * ring * (0.28 + 0.14 * sin(uTime * 0.9 + fk * 2.1));
  }
  return sky;
}

vec2 rainDropLayer(vec2 uv, float scale, float speed) {
  vec2 asp = vec2(2.2, 1.0);
  vec2 st = uv * scale * asp;
  float colId = floor(st.x);
  float colOff = hash(vec2(colId, scale)) * 6.283;
  st.y += uTime * speed + colOff;
  vec2 cellId = floor(st);
  vec2 f = fract(st) - 0.5;
  float seed = hash(cellId + vec2(scale * 13.7, 2.3));
  float dropX = (seed - 0.5) * 0.48 + sin(st.y * 2.4 + seed * 9.0) * 0.10;
  float dropY = sin(uTime * speed * 1.4 + seed * 12.0) * 0.26;
  vec2 dVec = (f - vec2(dropX, dropY)) / asp;
  float dropMask = smoothstep(0.072, 0.018, length(dVec));

  // Trailing micro-condensation droplets left behind the sliding main bead
  float trailY = fract(uv.y * scale * 6.0) - 0.5;
  vec2 tVec = vec2((f.x - dropX) / asp.x, trailY * 0.12);
  float trailMask = smoothstep(0.024, 0.008, length(tVec)) * smoothstep(-0.02, 0.38, f.y - dropY) * step(f.y, 0.45);
  return dVec * dropMask * 2.6 + tVec * trailMask * 1.1;
}

void main() {
  float px = 1.6 / min(uRes.x, uRes.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 look = uv + uCam * 0.22;

  // Two optical layers of physical sliding raindrop lenses on the conservatory glass
  vec2 dropN = rainDropLayer(look, 5.2, 0.28) + rainDropLayer(look + vec2(0.37, 0.19), 9.5, 0.18) * 0.65;
  float dropStrength = clamp(length(dropN) * 6.5, 0.0, 1.0);

  // Outside city looks softly defocused through damp glass, but snaps crisp & optically refracted inside each raindrop!
  vec3 mistyBg = evalCityScene(look, 0.85) * 0.92;
  vec3 refracted = evalCityScene(look - dropN * 0.42, 0.18) * 1.24;
  vec3 col = mix(mistyBg, refracted, dropStrength);

  // Crisp raindrop rim specular catching both city cyan & indoor warm hearth amber
  vec2 lightDir2 = normalize(vec2(-0.65, 0.55));
  float dropSpec = pow(max(dot(normalize(dropN + vec2(1e-4)), lightDir2), 0.0), 6.0) * dropStrength;
  col += vec3(0.92, 0.96, 1.0) * dropSpec * 0.58;

  // Warm fireplace hearth bounce on the left conservatory pane & sill
  float hearth = exp(-length(uv - vec2(-0.72, -0.34)) * 2.15);
  col += vec3(1.0, 0.48, 0.14) * hearth * (0.36 + uBass * 0.24 + dropStrength * 0.25);

  // Sculptural backlit smoked-glass spectrum monolith sitting on the oak window sill
  if (uShowEqLine > 0.5 && uv.y > -0.38 && uv.y < -0.15 && abs(uv.x) < 0.44) {
    float su = (uv.x + 0.44) / 0.88;
    float barIdx = floor(su * 36.0);
    float barF = fract(su * 36.0);
    float barE = fft(clamp(barIdx / 36.0, 0.02, 0.96));
    float py = (uv.y + 0.38) / 0.21;
    float barMask = smoothstep(0.14, 0.22, barF) * smoothstep(0.86, 0.78, barF)
                  * smoothstep(barE * 0.96 + 0.03, barE * 0.96 - 0.01, py);
    float peakCap = smoothstep(0.14, 0.22, barF) * smoothstep(0.86, 0.78, barF)
                  * exp(-abs(py - barE * 0.96) * 55.0);
    vec3 barCol = mix(vec3(1.0, 0.62, 0.18), vec3(0.24, 0.88, 1.0), py);
    col += barCol * (barMask * 0.68 + peakCap * 1.15);
  }

  // Beveled dark-walnut timber window mullions & oak sill with warm hearth edge speculars
  float m0 = abs(uv.x);
  float m1 = abs(abs(uv.x) - 0.54);
  float mHoriz = abs(uv.y - 0.24);
  float mullionMask = (1.0 - smoothstep(0.013 - px, 0.013 + px, m0))
                    + (1.0 - smoothstep(0.011 - px, 0.011 + px, m1))
                    + (1.0 - smoothstep(0.008 - px, 0.008 + px, mHoriz));
  float sillMask = 1.0 - smoothstep(-0.38 - px, -0.38 + px, uv.y);
  float frameMask = clamp(mullionMask + sillMask, 0.0, 1.0);
  vec3 woodCol = vec3(0.042, 0.030, 0.024) + vec3(0.12, 0.055, 0.018) * hearth;
  // Subtle specular rim along the top bevel of the oak sill
  float sillRim = exp(-abs(uv.y + 0.38) * 180.0);
  col = mix(col, woodCol, frameMask * 0.96);
  col += vec3(1.0, 0.68, 0.34) * sillRim * (0.28 + hearth * 0.55);

  col *= 1.0 - 0.18 * dot(uv, uv);
  vec3 mapped = acesToneMap(col * 1.08);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  // 26. BIOLUMINESCENT MYCELIUM GROVE — Raytraced Glowing Mushrooms, Neural Veins & Forest Mist
  mycelium: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 1.4, 0.08 + uCam.y * 0.45, 2.35);
  vec3 rd = normalize(vec3(uv.x, uv.y - 0.08, -1.45));
  rd.xz = rot2(uCam.x * 0.45) * rd.xz;
  rd.yz = rot2(uCam.y * 0.30) * rd.yz;

  // Twilight forest canopy & misty bokeh background
  float skyH = clamp(rd.y * 1.4 + 0.35, 0.0, 1.0);
  vec3 col = mix(vec3(0.025, 0.11, 0.14), vec3(0.012, 0.022, 0.055), skyH);

  // Misty silhouetted woodland trunks & diagonal moonbeams
  float trunkMask = smoothstep(0.32, 0.12, abs(fract(uv.x * 2.8 + 0.4) - 0.5)) * smoothstep(-0.35, 0.4, uv.y);
  float trunkShade = hash(vec2(floor(uv.x * 2.8 + 0.4), 3.0));
  if (trunkShade > 0.42) col = mix(col, vec3(0.008, 0.018, 0.032), trunkMask * 0.52);

  float beam = pow(max(0.0, 0.5 + 0.5 * sin(uv.x * 5.2 - uv.y * 1.8 + uTime * 0.15)), 4.0);
  col += vec3(0.14, 0.65, 0.72) * beam * (0.08 + uEnergy * 0.14) * smoothstep(-0.3, 0.5, uv.y);

  // Mossy Forest Floor with Pulsing Neural Mycelium Root Veins
  if (rd.y < -0.02) {
    float tFloor = (-0.58 - ro.y) / rd.y;
    if (tFloor > 0.0 && tFloor < 16.0) {
      vec3 fp = ro + rd * tFloor;
      float rDist = length(fp.xz);
      float fog = exp(-tFloor * 0.24);
      vec2 warp = vec2(fbm(fp.xz * 1.3 + uTime * 0.05), fbm(fp.xz * 1.3 + vec2(4.2, 1.9)));
      float vNet = abs(fract((fp.x + warp.x * 1.6) * 1.9) - 0.5);
      float vNet2 = abs(fract((fp.z + warp.y * 1.6) * 1.9) - 0.5);
      float vein = exp(-min(vNet, vNet2) * 28.0);
      float pulse = 0.5 + 0.5 * sin(rDist * 4.5 - uTime * 2.8);
      float sp = fft(clamp(rDist * 0.18, 0.02, 0.94));
      vec3 moss = vec3(0.018, 0.055, 0.048);
      vec3 mycGlow = mix(vec3(0.08, 0.86, 0.78), vec3(0.34, 0.98, 0.52), pulse);
      vec3 floorCol = moss + mycGlow * vein * (0.28 + sp * 1.35 + uBass * 0.55);
      col = mix(col, floorCol, fog);
    }
  }

  // 5 Sculpted 3D Bioluminescent Forest Mushrooms
  for (int m = 0; m < 5; m++) {
    float fm = float(m);
    vec3 mPos = vec3(-1.08 + fm * 0.54, -0.58, 0.25 - abs(fm - 2.0) * 0.38);
    float sc = 1.0 - abs(fm - 2.0) * 0.16;
    float fVal = fft(0.06 + fm * 0.18);
    float h = (0.36 + fVal * 0.18 + uBass * 0.05) * sc;
    vec3 mTop = mPos + vec3(sin(uTime * 0.9 + fm) * 0.03, h, 0.0);

    vec3 rayPt = ro + rd * ((mPos.z - ro.z) / min(-0.15, rd.z));
    vec2 dp = rayPt.xy - mTop.xy;

    // Translucent curved stem
    vec2 sP = rayPt.xy - mPos.xy;
    float inStem = step(0.0, sP.y) * step(sP.y, h) * smoothstep(0.055 * sc, 0.012 * sc, abs(sP.x - sin(sP.y * 6.0 + fm) * 0.02));
    col += mix(vec3(0.16, 0.45, 0.52), vec3(0.65, 0.98, 0.92), clamp(fVal, 0.0, 1.0)) * inStem * 0.55;

    // Backlit Dome Cap & Glowing Radial Gill Underside
    vec2 capUv = dp / vec2(0.28 * sc, 0.15 * sc);
    float rCap = length(capUv);
    if (capUv.y > -0.25 && rCap < 1.35) {
      float dome = smoothstep(1.02, 0.85, rCap) * smoothstep(-0.18, 0.08, capUv.y);
      float gill = exp(-abs(capUv.y + 0.02) * 18.0) * smoothstep(1.0, 0.15, abs(capUv.x)) * (0.55 + 0.45 * sin(capUv.x * 26.0));
      float rim = exp(-abs(rCap - 0.92) * 14.0) * step(0.0, capUv.y);
      vec3 capHue = mod(fm, 2.0) < 0.5 ? vec3(0.12, 0.92, 0.88) : vec3(0.56, 0.38, 1.0);
      vec3 capCore = vec3(0.88, 1.0, 0.98);
      col += capHue * dome * (0.36 + fVal * 0.65);
      col += capCore * (gill * (0.35 + fVal * 0.9) + rim * (0.28 + uMid * 0.5));
    }
    col += (mod(fm, 2.0) < 0.5 ? vec3(0.10, 0.85, 0.82) : vec3(0.55, 0.35, 0.95)) * exp(-length(dp) * (4.2 / sc)) * (0.14 + fVal * 0.35);
  }

  // Drifting Golden & Cyan Forest Spores + Wave Spore Ribbon
  for (int i = 0; i < 14; i++) {
    float fi = float(i);
    vec2 spPos = vec2(sin(uTime * (0.22 + fi * 0.02) + fi * 1.9) * 0.72, fract(fi * 0.37 + uTime * 0.055) * 1.05 - 0.52);
    float bokeh = exp(-length(uv - spPos) * (28.0 + mod(fi, 3.0) * 10.0));
    vec3 sCol = mod(fi, 2.0) < 0.5 ? vec3(0.98, 0.86, 0.42) : vec3(0.28, 0.96, 0.88);
    col += sCol * bokeh * (0.22 + uHigh * 0.55);
  }

  if (uShowEqLine > 0.5) {
    float wvY = -0.34 + wave(clamp(uv.x * 0.5 + 0.5, 0.02, 0.98)) * 0.09;
    float wGlow = exp(-abs(uv.y - wvY) * 58.0) * smoothstep(0.95, 0.25, abs(uv.x));
    col += vec3(0.32, 0.98, 0.78) * wGlow * (0.25 + uEnergy * 0.65);
  }

  if (uLight > 0.5) {
    col = mix(vec3(0.90, 0.96, 0.95), col * 0.78 + vec3(0.12, 0.22, 0.20), 0.78);
  }
  col = col / (1.0 + col * 0.24);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  // 27. GLASS ORIGAMI PRISM SPIRE — Raymarched Dichroic Crystal Sculpture & Ripple Reflection
  origami: COMMON_HEADER + `
float origamiDE(vec3 p) {
  p.y -= 0.16;
  p.xz = rot2(uTime * 0.32 + uCam.x * 2.2) * p.xz;
  p.yz = rot2(0.24 + uCam.y * 1.2 + sin(uTime * 0.25) * 0.14) * p.yz;
  float pulse = 1.0 + uBass * 0.20;
  p /= pulse;
  for (int i = 0; i < 4; i++) {
    p = abs(p);
    if (p.x < p.y) p.xy = p.yx;
    if (p.x < p.z) p.xz = p.zx;
    if (p.y < p.z) p.yz = p.zy;
    p.xz = rot2(0.36 + uMid * 0.22) * p.xz;
    p -= vec3(0.14, 0.10, 0.07);
  }
  float d = (abs(p.x) + abs(p.y) + abs(p.z) - 0.40) * 0.577;
  return d * pulse;
}

vec3 origamiNorm(vec3 p) {
  vec2 e = vec2(0.003, 0.0);
  return normalize(vec3(
    origamiDE(p + e.xyy) - origamiDE(p - e.xyy),
    origamiDE(p + e.yxy) - origamiDE(p - e.yxy),
    origamiDE(p + e.yyx) - origamiDE(p - e.yyx)
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(0.0, 0.22, 4.75);
  vec3 rd = normalize(vec3(uv, -1.65));

  vec3 col = mix(vec3(0.020, 0.028, 0.068), vec3(0.065, 0.045, 0.13), smoothstep(0.6, -0.25, rd.y));
  if (uLight > 0.5) {
    col = mix(vec3(0.92, 0.94, 0.98), vec3(0.80, 0.86, 0.94), smoothstep(0.55, -0.3, rd.y));
  }

  float horizonSp = fft(clamp(uv.x * 0.45 + 0.5, 0.02, 0.98));
  float horBand = exp(-abs(rd.y + 0.04) * (9.5 - horizonSp * 3.0));
  vec3 auroraHue = 0.5 + 0.5 * cos(vec3(0.0, 2.1, 4.2) + uv.x * 2.4 + uTime * 0.35);
  col += auroraHue * horBand * (0.22 + horizonSp * 0.45);

  float tHit = 0.0;
  float minD = 99.0;
  for (int s = 0; s < 28; s++) {
    vec3 p = ro + rd * tHit;
    float d = origamiDE(p);
    minD = min(minD, d);
    if (d < 0.0035 || tHit > 9.0) break;
    tHit += d * 0.82;
  }

  // Render Mirror Lagoon & Concentric Wave Ripples BEFORE foreground crystal so crystal cleanly occludes behind-water rays
  float tW = (rd.y < -0.02) ? ((-0.82 - ro.y) / rd.y) : -1.0;
  if (tW > 0.0 && tW < 22.0) {
    vec3 wp = ro + rd * tW;
    float rW = length(wp.xz);
    float wv = wave(clamp(rW * 0.18, 0.0, 0.98));
    float rip = sin(rW * 10.0 - uTime * 3.4 - uBass * 3.0) * exp(-rW * 0.32);
    float waterSp = fft(clamp(abs(wp.x) * 0.22, 0.02, 0.96));
    vec3 refHue = 0.5 + 0.5 * cos(vec3(0.0, 2.094, 4.188) + rW * 1.15 - uTime * 0.45);
    vec3 refl = refHue * exp(-length(wp.xz * vec2(0.70, 0.42)) * 0.68) * (0.40 + waterSp * 0.78 + abs(wv) * 0.35);
    refl += vec3(0.45, 0.88, 1.0) * max(0.0, rip) * (0.20 + uEnergy * 0.38);
    float waterFade = exp(-tW * 0.10);
    vec3 waterBase = uLight > 0.5 ? vec3(0.78, 0.84, 0.92) : vec3(0.015, 0.022, 0.048);
    col = mix(col, waterBase + refl, 0.78 * waterFade);
  }

  // Crystal Aura Halo
  col += mix(vec3(0.22, 0.82, 1.0), vec3(0.96, 0.44, 0.88), 0.5 + 0.5 * sin(uTime * 0.5)) * exp(-minD * 8.5) * (0.30 + uBass * 0.48);

  // Foreground Dichroic Origami Crystal Surface (depth-tested against water plane)
  if (tHit < 9.0 && (tW < 0.0 || tHit < tW)) {
    vec3 p = ro + rd * tHit;
    vec3 n = origamiNorm(p);
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 2.0);
    float facetEdge = exp(-abs(origamiDE(p + n * 0.018) - 0.018) * 75.0);
    float sp = fft(clamp(abs(n.y) * 0.65 + abs(n.x) * 0.25, 0.02, 0.95));
    vec3 irid = 0.5 + 0.5 * cos(vec3(0.0, 2.094, 4.188) + fres * 5.2 + dot(n, vec3(1.4, 2.2, 0.8)) + uTime * 0.45);
    vec3 interior = uLight > 0.5 ? vec3(0.84, 0.90, 0.97) : vec3(0.035, 0.06, 0.14);
    vec3 glass = mix(interior, irid, 0.35 + fres * 0.65);
    float rimLight = pow(max(dot(reflect(rd, n), normalize(vec3(0.8, 1.0, 0.6))), 0.0), 28.0);
    col = mix(col * 0.36, glass, 0.82 + fres * 0.16);
    col += irid * (sp * 0.68 + fres * 0.38) + vec3(0.92, 0.97, 1.0) * (rimLight * 0.82 + (1.0 - facetEdge) * 0.16);
  }

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  // 28. UKIYO-E OCEAN & MOUNT FUJI 3D — Living Moving Edo Woodblock Great Wave off Kanagawa (Zero Static Plate)
  hokusai3d: COMMON_HEADER + `
void main() {
  float px = 1.6 / min(uRes.x, uRes.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + vec2(uCam.x * 0.14, -uCam.y * 0.08);

  // 1. Authentic Edo Kozo-Washi Sky with Bokashi Warm Ochre Horizon & Subtle Stylized Cloud Bands
  vec3 washi = vec3(0.92, 0.87, 0.77);
  vec3 ochreSky = vec3(0.86, 0.75, 0.60);
  vec3 indigoTop = vec3(0.76, 0.80, 0.82);
  vec3 col = mix(ochreSky, washi, smoothstep(-0.08, 0.24, p.y));
  col = mix(col, indigoTop, smoothstep(0.24, 0.56, p.y));

  // Stylized drifting Edo woodblock cumulonimbus cloud scroll behind Mount Fuji
  float cldY = 0.04 + sin(p.x * 5.2 - uFlow * 0.14) * 0.055 + cos(p.x * 11.5 - uFlow * 0.18) * 0.025;
  float inCld = smoothstep(cldY + 0.015, cldY - 0.015, p.y) * smoothstep(-0.18, -0.02, p.y);
  col = mix(col, vec3(0.96, 0.92, 0.84), inCld * 0.72);

  // 2. Distant Mount Fuji Framed Under the Wave Arch (Prussian Indigo Cone + Stark Snow Cap)
  vec2 fP = p - vec2(0.18, -0.15);
  float fujiProfile = 0.24 * exp(-abs(fP.x) * 6.2) - 0.012 * exp(-abs(fP.x) * 45.0);
  float inFuji = 1.0 - smoothstep(fujiProfile - px, fujiProfile + px, fP.y);
  if (inFuji > 0.001 && fP.y > -0.08) {
    float snowLine = fujiProfile - 0.055 + sin(fP.x * 95.0) * 0.014;
    vec3 fCol = mix(vec3(0.06, 0.16, 0.34), vec3(0.97, 0.96, 0.91), smoothstep(snowLine - 0.012, snowLine + 0.012, fP.y));
    float inkF = exp(-abs(fP.y - fujiProfile) * 260.0);
    fCol = mix(fCol, vec3(0.04, 0.08, 0.16), inkF * 0.85);
    col = mix(col, fCol, inFuji);
  }

  // 3. Three Rolling, Surging Woodblock Ocean Layers (Driven by Monotonic uFlow + Live Audio Spectrum)
  vec3 prussianDeep = vec3(0.04, 0.14, 0.30);
  vec3 prussianMid = vec3(0.09, 0.30, 0.52);
  vec3 cerulean = vec3(0.24, 0.54, 0.70);
  vec3 ivoryFoam = vec3(0.97, 0.95, 0.89);

  // Far rolling swell behind Mount Fuji
  float farSp = fft(clamp(p.x * 0.55 + 0.5, 0.04, 0.94));
  float farWaveY = -0.14 + sin(p.x * 4.5 - uFlow * 1.1) * 0.032 + farSp * 0.045;
  float farMask = 1.0 - smoothstep(farWaveY - px, farWaveY + px, p.y);
  vec3 farCol = mix(prussianDeep, prussianMid, smoothstep(farWaveY - 0.10, farWaveY, p.y));
  farCol = mix(farCol, ivoryFoam, smoothstep(farWaveY - 0.014, farWaveY - 0.002, p.y));
  col = mix(col, farCol, farMask * 0.95);

  // 4. Iconic Arching Great Wave Wall Surging from the Left with Dynamic Audio-Whipped Eagle-Claw Foam!
  float surge = sin(uFlow * 1.05) * 0.035 + uBass * 0.045;
  // Center of hollow curl pocket around (0.04, -0.02)
  vec2 archC = vec2(0.04 + surge * 0.4, -0.04);
  vec2 ap = p - archC;
  float ang = atan(ap.y, ap.x);
  float rad = length(ap * vec2(0.88, 1.08));

  // Sweeping left rising slope + curling overhanging crest arch
  float waveBand = fft(clamp((p.x + 0.75) * 0.65, 0.03, 0.95));
  float leftRise = -0.22 + smoothstep(0.18, -0.68, p.x) * (0.42 + surge * 1.4) + sin(p.x * 7.0 - uFlow * 1.6) * 0.025;
  float outerArchR = 0.44 + surge + waveBand * 0.065 + sin(ang * 5.0 - uFlow * 1.8) * 0.018;
  float innerPocketR = 0.25 - surge * 0.35 + sin(ang * 4.0 + uFlow * 1.2) * 0.012;

  // Main curling body mask (spans from left rise around top arch down to curling tip on right)
  float inCurlSector = smoothstep(-0.35, 0.15, ang) * smoothstep(3.15, 2.70, ang);
  float curlBody = (1.0 - smoothstep(outerArchR - px, outerArchR + px, rad))
                 * smoothstep(innerPocketR - px, innerPocketR + px, rad) * inCurlSector;
  float leftWall = (1.0 - smoothstep(leftRise - px, leftRise + px, p.y)) * smoothstep(0.12, -0.18, p.x);
  float mainWave = clamp(max(curlBody, leftWall), 0.0, 1.0);

  if (mainWave > 0.001) {
    // Authentic Hokusai sweeping internal woodblock flow striations (Prussian blue -> cerulean -> ivory)
    float flowLine = sin((rad * 34.0 + sin(ang * 3.0 - uFlow * 1.4) * 2.2) - uFlow * 2.2);
    float stripe = smoothstep(0.25, 0.78, 0.5 + 0.5 * flowLine);
    vec3 wCol = mix(prussianDeep, prussianMid, smoothstep(-0.32, 0.18, p.y));
    wCol = mix(wCol, cerulean, stripe * 0.58);
    // Crisp dark indigo woodblock keyblock contour lines
    float inkContour = smoothstep(0.88, 0.98, abs(flowLine)) * 0.45;
    wCol = mix(wCol, vec3(0.02, 0.06, 0.16), inkContour);

    // Dynamic serrated eagle-claw foam crest whipping along the upper curling lip!
    float clawFreq = fft(clamp(fract(ang * 1.6), 0.04, 0.94));
    float clawTooth = sin(ang * 26.0 - uFlow * 2.6) * (0.026 + clawFreq * 0.042);
    float foamEdge = smoothstep(outerArchR - 0.085 - clawTooth, outerArchR - 0.015, rad) * smoothstep(0.25, 0.95, ang);
    float innerFoam = smoothstep(innerPocketR + 0.055 + clawTooth * 0.5, innerPocketR, rad) * smoothstep(0.05, 1.25, ang);
    float foamMask = clamp(foamEdge + innerFoam * 0.75, 0.0, 1.0);
    wCol = mix(wCol, ivoryFoam, foamMask);
    // Sumi-ink crisp outline on foam crest
    float crestInk = exp(-abs(rad - outerArchR) * 185.0) * inCurlSector;
    wCol = mix(wCol, vec3(0.03, 0.07, 0.16), crestInk * 0.75);
    col = mix(col, wCol, mainWave);
  }

  // 5. Foreground Plunging Wave Trough (Right-Bottom) Surging Dynamically with Bass
  float fgSp = fft(clamp(p.x * 0.65 + 0.45, 0.02, 0.95));
  float fgY = -0.28 + sin(p.x * 5.2 - uFlow * 1.9 + 1.2) * 0.055 + cos(p.x * 11.0 - uFlow * 2.4) * 0.022 + fgSp * 0.065;
  float fgMask = 1.0 - smoothstep(fgY - px, fgY + px, p.y);
  if (fgMask > 0.001) {
    float fgStripes = 0.5 + 0.5 * sin((p.y - fgY) * 82.0 + sin(p.x * 9.0 - uFlow * 1.5) * 1.8);
    vec3 fgCol = mix(prussianDeep, prussianMid, smoothstep(fgY - 0.18, fgY, p.y));
    fgCol = mix(fgCol, cerulean, smoothstep(0.55, 0.90, fgStripes) * 0.52);
    float fgFoam = smoothstep(fgY - 0.028 - sin(p.x * 38.0 - uFlow * 3.0) * 0.012, fgY - 0.002, p.y);
    fgCol = mix(fgCol, ivoryFoam, fgFoam);
    fgCol = mix(fgCol, vec3(0.02, 0.06, 0.14), exp(-abs(p.y - fgY) * 240.0) * 0.75);
    col = mix(col, fgCol, fgMask);
  }

  // 6. Ballistic Flying Ivory Sea-Spray Pearls Bursting from the Curling Wave Claw
  for (int i = 0; i < 20; i++) {
    float fi = float(i);
    float sp = fft(0.04 + (fi / 20.0) * 0.88);
    float life = fract(fi * 0.317 + uFlow * (0.22 + mod(fi, 3.0) * 0.05));
    vec2 spPos = vec2(
      0.10 + life * 0.58 + sin(fi * 4.1) * 0.06,
      0.26 - life * life * 0.42 + sin(fi * 2.7 + uFlow) * 0.05 + sp * 0.06
    );
    float dPearl = length(p - spPos);
    float pearl = 1.0 - smoothstep(0.0055 + sp * 0.004, 0.0085 + sp * 0.004, dPearl);
    col = mix(col, ivoryFoam, pearl * 0.92);
  }

  // Optional delicate Prussian foam spectrum trace (strictly gated by bottom EQ Line toggle)
  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x * 0.55 + 0.5, 0.03, 0.96));
    float ly = -0.34 + sp * 0.085;
    col = mix(col, ivoryFoam, exp(-abs(uv.y - ly) * 145.0) * (0.35 + sp * 0.65));
  }

  // Subtle authentic mulberry kozo-washi paper fiber micro-grain
  col -= (hash(floor(gl_FragCoord.xy * 0.75)) - 0.5) * 0.020;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`,

  // 29. HAWAIIAN WHALING WALL REEF 3D — 4K Underwater Sanctuary Plate, Live Optical Caustics & Whale-Song Sonar
  wyland3d: COMMON_HEADER + `
float wylandWhaleMask(vec2 p, float t) {
  float tailPhase = smoothstep(0.06, -0.34, p.x);
  float wag = sin(t * 2.2 - p.x * 5.0) * 0.032 * tailPhase;
  float py = p.y - wag;
  float tx = clamp((p.x + 0.26) / 0.52, 0.0, 1.0);
  float halfH = 0.066 * sin(pow(tx, 0.72) * 3.14159) + 0.011 * (1.0 - tx);
  float torsoD = abs(py) - halfH;
  float maskBody = smoothstep(0.008, -0.008, max(torsoD, abs(p.x) - 0.265));
  float dorsal = smoothstep(0.022, -0.006, length(vec2((p.x + 0.09) * 1.4, py - halfH - 0.010)));
  vec2 fp = vec2(p.x + 0.265, py);
  float fSpan = smoothstep(0.085, 0.0, abs(fp.y));
  float flukeX = -0.038 * (abs(fp.y) / 0.085);
  float flukeD = max(abs(fp.x - flukeX) - (0.018 * fSpan + 0.008), abs(fp.y) - 0.082);
  float maskFluke = smoothstep(0.008, -0.006, flukeD);
  vec2 wp = vec2(p.x - 0.05, p.y + 0.025);
  float wAng = wp.x * 0.78 + wp.y * 0.62;
  float wPerp = -wp.x * 0.62 + wp.y * 0.78;
  float wingT = clamp(-wAng / 0.17, 0.0, 1.0);
  float maskPec = smoothstep(0.008, -0.006, max(abs(wPerp) - 0.022 * sin(wingT * 3.14159), abs(wAng + 0.075) - 0.085));
  return clamp(max(max(maskBody, dorsal), max(maskFluke, maskPec)), 0.0, 1.0);
}

void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 col = vec3(0.0);

  if (uHasPlate > 0.5) {
    // Subtle underwater current parallax + gentle optical water-column micro-refraction
    vec2 drift = vec2(sin(uTime * 0.24) * 0.007 + uCam.x * 0.016, cos(uTime * 0.19) * 0.005 + uCam.y * 0.012);
    vec2 puv = plateCoverUv(suv, drift, 1.045);
    vec2 ripple = vec2(
      sin(puv.y * 16.0 + uTime * 1.15) * cos(puv.x * 9.0 - uTime * 0.7),
      cos(puv.x * 14.0 + uTime * 0.95) * sin(puv.y * 8.0 + uTime * 0.6)
    ) * (0.0014 + uBass * 0.0012);
    vec3 plate = samplePlateSharp(clamp(puv + ripple, 0.002, 0.998), 0.22);
    float lum = dot(plate, vec3(0.299, 0.587, 0.114));

    // Live animated optical caustic light webs dancing over sunlit whale backs & coral ledges
    vec2 cUv = puv * vec2(7.5, 4.8);
    vec2 cWarp = vec2(
      fbm(cUv * 0.75 + vec2(uTime * 0.16, -uTime * 0.11)),
      fbm(cUv * 0.75 - vec2(uTime * 0.13, uTime * 0.15))
    );
    float c1 = abs(sin((cUv.x + cWarp.x * 2.2) * 2.6));
    float c2 = abs(cos((cUv.y + cWarp.y * 2.2) * 2.6));
    float caustic = exp(-min(c1, c2) * 14.0);
    float topSunMask = smoothstep(0.10, 0.92, puv.y) * smoothstep(0.08, 0.58, lum);
    float spMid = fft(clamp(puv.x, 0.04, 0.94));
    col = plate;
    col += mix(vec3(0.22, 0.92, 0.98), vec3(0.95, 0.98, 0.82), puv.y) * caustic * topSunMask * (0.24 + uMid * 0.34 + spMid * 0.22);

    // Diagonal Volumetric Snell's Window Sunbeams pulsing gently with ocean swell & bass
    float rayAngle = puv.x * 5.8 - puv.y * 2.1;
    float rays = pow(max(0.0, 0.5 + 0.5 * sin(rayAngle + uTime * 0.32)), 5.0)
               * pow(max(0.0, 0.5 + 0.5 * sin(rayAngle * 1.7 - uTime * 0.18 + 1.4)), 2.0);
    float rayFade = smoothstep(0.18, 0.95, puv.y) * smoothstep(0.95, 0.15, abs(puv.x - 0.48));
    col += vec3(0.32, 0.90, 0.98) * rays * rayFade * (0.16 + uBass * 0.24 + uEnergy * 0.14);

    // Centerpiece Bioluminescent Whale-Song Hydro-Acoustic Analyzer (48-Band Radial Sonar Halo + 32-Band Reef Spectrum)
    vec2 songCenter = (suv - vec2(0.50, 0.54)) * vec2(uRes.x / max(1.0, uRes.y), 1.0);
    float songR = length(songCenter);
    float songAng = atan(songCenter.y, songCenter.x);
    float aNorm = fract((songAng + 3.14159265) / 6.2831853 + uFlow * 0.015);
    float tIdx = floor(aNorm * 48.0);
    float tLoc = fract(aNorm * 48.0);
    float fSonar = fft(clamp(0.03 + abs(tIdx / 24.0 - 1.0) * 0.86, 0.02, 0.94));
    float baseR = 0.16 + uBass * 0.024;
    float barLen = 0.02 + pow(fSonar, 0.85) * 0.18;
    float radialBar = smoothstep(0.18, 0.32, tLoc) * smoothstep(0.82, 0.68, tLoc)
      * smoothstep(baseR - 0.004, baseR + 0.004, songR)
      * smoothstep(baseR + barLen + 0.006, baseR + barLen - 0.003, songR);
    float waveR = baseR * 0.84 + wave(aNorm) * (0.032 + uEnergy * 0.025);
    float sonarWave = exp(-abs(songR - waveR) * 155.0);
    float sonarRing = exp(-abs(songR - baseR) * 140.0);
    vec3 sonarCol = mix(vec3(0.08, 0.86, 1.0), vec3(0.45, 1.0, 0.86), fSonar);
    col += sonarCol * radialBar * (0.78 + fSonar * 1.15);
    col += vec3(0.75, 0.98, 1.0) * (sonarWave * 0.95 + sonarRing * 0.55);

    // Bottom 32-Band Biomorphic Ocean Spectrum Curtain along the reef floor
    if (suv.x > 0.12 && suv.x < 0.88 && suv.y > 0.06 && suv.y < 0.38) {
      float nx = (suv.x - 0.12) / 0.76;
      float bi = floor(nx * 32.0);
      float cell = fract(nx * 32.0);
      float u = (bi + 0.5) / 32.0;
      float amp = fft(clamp(0.02 + pow(u, 1.18) * 0.88, 0.02, 0.95));
      float bTop = 0.10 + 0.015 + pow(amp, 0.84) * 0.22;
      float colM = smoothstep(0.14, 0.28, cell) * smoothstep(0.86, 0.72, cell);
      float inBar = smoothstep(0.096, 0.104, suv.y) * smoothstep(bTop + 0.005, bTop - 0.003, suv.y) * colM;
      vec3 rCol = mix(vec3(0.04, 0.78, 0.98), vec3(0.32, 1.0, 0.82), u);
      col += rCol * inBar * (0.62 + amp * 0.95);
    }

    if (uShowEqLine > 0.5) {
      float reefWave = -0.36 + wave(clamp(suv.x, 0.02, 0.98)) * (0.042 + uEnergy * 0.03);
      col += vec3(0.55, 0.98, 0.98) * (exp(-abs(uv.y - reefWave) * 165.0) + exp(-abs(uv.y - reefWave) * 30.0) * 0.24);
    }
    gl_FragColor = vec4(acesToneMap(col * 1.04) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
    return;
  }

  // Procedural fallback when plate unavailable
  vec3 ro = vec3(uCam.x * 1.2, 0.08 + uCam.y * 0.4, 2.6);
  vec3 rd = normalize(vec3(uv.x, uv.y, -1.5));
  rd.xz = rot2(uCam.x * 0.42) * rd.xz;
  rd.yz = rot2(uCam.y * 0.28) * rd.yz;
  float depthMix = smoothstep(0.55, -0.55, rd.y);
  col = mix(vec3(0.04, 0.48, 0.66), vec3(0.015, 0.09, 0.24), depthMix);
  float beam = pow(max(0.0, 0.5 + 0.5 * sin(uv.x * 6.4 - uv.y * 2.2 + uTime * 0.28)), 4.0);
  col += vec3(0.28, 0.88, 0.96) * beam * (0.14 + uBass * 0.22);
  vec2 wPos = vec2(uv.x - sin(uTime * 0.22) * 0.18, uv.y - 0.08 - cos(uTime * 0.35) * 0.03);
  float mWhale = wylandWhaleMask(wPos, uTime);
  vec2 cPos = (wPos - vec2(-0.18, -0.14)) * 1.65;
  float cWhale = wylandWhaleMask(cPos, uTime + 1.2);
  vec3 whaleCol = vec3(0.012, 0.052, 0.145) + vec3(0.10, 0.42, 0.58) * smoothstep(-0.02, 0.055, wPos.y);
  col = mix(col, whaleCol, clamp(mWhale + cWhale * 0.84, 0.0, 1.0) * 0.92);
  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  carcockpit3d: COMMON_HEADER + `
void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float aspect = uRes.x / max(uRes.y, 1.0);

  float steer = uCam.x * 0.30 + sin(uTime * 0.36) * 0.12;
  vec3 ro = vec3(steer * 0.35, 0.52, uFlow * 2.15);
  vec3 rd = normalize(vec3(uv.x + steer * 0.22, uv.y - uCam.y * 0.12 - 0.15, 1.18));

  // Night Wangan Expressway Sky & Distant Tokyo Bay Skyline Glow
  vec3 skyCol = mix(vec3(0.015, 0.025, 0.058), vec3(0.08, 0.038, 0.11), clamp(1.0 - max(rd.y, 0.0) * 2.6, 0.0, 1.0));
  vec3 col = skyCol;

  // Wet Reflective Highway Asphalt seen through upper windshield
  if (rd.y < -0.004) {
    float tRoad = -ro.y / rd.y;
    if (tRoad > 0.0 && tRoad < 46.0) {
      vec3 hp = ro + rd * tRoad;
      float bend = sin(hp.z * 0.10) * 0.85;
      float rx = hp.x - bend;
      float fog = exp(-tRoad * 0.085);
      float wet = smoothstep(0.30, 0.72, fbm(vec2(rx * 1.6, hp.z * 0.35)));
      vec3 roadCol = vec3(0.014, 0.018, 0.028) + vec3(0.016, 0.022, 0.035) * wet;
      float centerDash = step(0.45, fract(hp.z * 0.65)) * exp(-abs(rx) * 42.0);
      float edgeLines = exp(-abs(abs(rx) - 1.18) * 38.0);
      roadCol += vec3(1.0, 0.68, 0.18) * centerDash * 0.95;
      roadCol += vec3(0.75, 0.88, 1.0) * edgeLines * 0.75;
      float lampZ = fract(hp.z * 0.32) - 0.5;
      float streak = exp(-abs(lampZ) * 4.5) * (0.28 + wet * 0.85);
      roadCol += vec3(1.0, 0.56, 0.14) * streak * exp(-abs(abs(rx) - 0.82) * 3.8) * (1.1 + uBass * 0.75);
      roadCol += vec3(0.18, 0.78, 1.0) * streak * exp(-abs(rx) * 2.2) * (0.35 + uMid * 0.65);
      col = mix(skyCol, roadCol, fog);
    }
  }

  // Receding Curved Highway Tunnel / Overpass Overhead Gantries
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float gz = fract(ro.z * 0.16 + fi / 6.0);
    float dist = (1.0 - gz) * 6.2;
    if (dist > 0.18) {
      vec2 gp = rd.xy * dist - vec2(sin((ro.z + dist) * 0.10) * 0.14, 0.16);
      float arch = exp(-abs(length(vec2(gp.x * 0.68, max(gp.y, -0.1))) - 0.92) * 34.0);
      float fade = exp(-dist * 0.42);
      vec3 archCol = mix(vec3(1.0, 0.55, 0.16), vec3(0.25, 0.82, 1.0), mod(fi, 2.0));
      col += archCol * arch * fade * (0.55 + uEnergy * 0.7);
    }
  }

  // Bespoke 4K 1990s JDM Skyline GT-R Alcantara & Nismo Cockpit Plate over Wangan Night Expressway
  if (uHasPlate > 0.5) {
    vec2 pan = vec2(uCam.x * 0.010, uCam.y * 0.008);
    vec2 puv = plateCoverUv(suv, pan, 1.02);
    vec3 dashCol = samplePlateSharp(puv, 0.24);
    float lum = max(dashCol.r, max(dashCol.g, dashCol.b));
    float dashMask = clamp(smoothstep(0.022, 0.068, lum) + smoothstep(0.555, 0.525, puv.y), 0.0, 1.0);
    // Wangan tunnel sodium-amber & cyan night lighting cast softly across suede wheel & dash
    dashCol = dashCol * vec3(0.76, 0.80, 0.90) + vec3(0.04, 0.03, 0.018) * (0.35 + uBass * 0.45);

    // Live illuminated GT-R Tachometer & Speedometer needles + triple boost-pod rings
    vec2 dialL = (puv - vec2(0.305, 0.475)) * vec2(1.777, 1.0);
    vec2 dialR = (puv - vec2(0.388, 0.475)) * vec2(1.777, 1.0);
    float aL = 2.55 - (0.28 + uBass * 0.68) * 3.85;
    float aR = 2.55 - (0.32 + uMid * 0.64) * 3.85;
    vec2 dL = vec2(cos(aL), sin(aL)), dR = vec2(cos(aR), sin(aR));
    float tL = clamp(dot(dialL, dL), 0.0, 0.034);
    float tR = clamp(dot(dialR, dR), 0.0, 0.034);
    float nL = exp(-length(dialL - dL * tL) * 460.0);
    float nR = exp(-length(dialR - dR * tR) * 460.0);
    dashCol += vec3(0.24, 0.94, 0.72) * nL * 1.25 + vec3(1.0, 0.46, 0.14) * nR * 1.25;
    float podGlow = exp(-abs(length((puv - vec2(0.573, 0.576)) * vec2(1.777, 1.0)) - 0.024) * 210.0)
                  + exp(-abs(length((puv - vec2(0.626, 0.576)) * vec2(1.777, 1.0)) - 0.024) * 210.0)
                  + exp(-abs(length((puv - vec2(0.678, 0.576)) * vec2(1.777, 1.0)) - 0.024) * 210.0);
    dashCol += vec3(1.0, 0.52, 0.14) * podGlow * (0.28 + uBass * 0.45);

    // Live Sony XE-744 Blue-White-Amber 18-Band Spectrum inside exact recessed JDM Double-DIN bay
    vec2 scrMin = vec2(0.576, 0.202);
    vec2 scrMax = vec2(0.713, 0.334);
    if (puv.x > scrMin.x && puv.x < scrMax.x && puv.y > scrMin.y && puv.y < scrMax.y) {
      vec2 duv = (puv - scrMin) / (scrMax - scrMin);
      vec3 scr = vec3(0.008, 0.014, 0.024);
      // Subtle recessed screen bezel vignette & anti-glare diagonal glass reflection
      float edgeVig = smoothstep(0.0, 0.05, duv.x) * smoothstep(1.0, 0.95, duv.x)
                    * smoothstep(0.0, 0.06, duv.y) * smoothstep(1.0, 0.94, duv.y);
      if (duv.x > 0.04 && duv.x < 0.96 && duv.y > 0.07 && duv.y < 0.93) {
        float bIdx = floor(duv.x * 18.0);
        float bCell = fract(duv.x * 18.0);
        float fv = fft(clamp((bIdx + 0.5) / 18.0, 0.03, 0.94));
        float barOn = step(duv.y, 0.07 + fv * 0.80) * step(0.16, bCell) * step(bCell, 0.84) * step(0.20, fract(duv.y * 12.0));
        float peakPip = exp(-abs(duv.y - (0.09 + fv * 0.82)) * 95.0) * step(0.16, bCell) * step(bCell, 0.84);
        vec3 barCol = duv.y < 0.46 ? vec3(0.18, 0.60, 1.0) : (duv.y < 0.60 ? vec3(0.95, 0.98, 1.0) : vec3(1.0, 0.56, 0.14));
        scr += barCol * barOn * 1.38 + vec3(0.95, 0.98, 1.0) * peakPip * 0.85;
        if (uShowEqLine > 0.5) {
          float wv = 0.80 + wave(duv.x) * (0.06 + uEnergy * 0.10);
          scr += vec3(0.55, 0.92, 1.0) * exp(-abs(duv.y - wv) * 48.0) * 0.78;
        }
      }
      scr += vec3(0.12, 0.18, 0.24) * smoothstep(0.68, 0.96, duv.y - duv.x * 0.35) * 0.22;
      dashCol = mix(dashCol, scr, edgeVig);
    }
    col = mix(col, dashCol, dashMask);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  carvideo3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float aspect = uRes.x / max(uRes.y, 1.0);

  float steer = uCam.x * 0.32 + sin(uTime * 0.36) * 0.14;
  vec3 ro = vec3(steer * 0.36, 0.52, uFlow * 2.25);
  vec3 rd = normalize(vec3(uv.x + steer * 0.22, uv.y - uCam.y * 0.16 + 0.03, 1.18));

  // Midnight Tokyo Bay Rainbow Bridge Sky & Distant City Lights
  vec3 col = mix(vec3(0.012, 0.018, 0.048), vec3(0.06, 0.025, 0.11), clamp(1.0 - max(rd.y, 0.0) * 2.8, 0.0, 1.0));
  if (rd.y > 0.01 && rd.y < 0.28) {
    float skyline = fract(rd.x * 18.0);
    float bH = 0.04 + 0.14 * fract(sin(floor(rd.x * 18.0) * 91.7) * 43758.5);
    if (rd.y < bH && skyline > 0.14 && skyline < 0.86) {
      float win = step(0.65, fract(rd.x * 95.0)) * step(0.55, fract(rd.y * 120.0));
      col += mix(vec3(0.15, 0.65, 1.0), vec3(1.0, 0.45, 0.2), fract(floor(rd.x * 18.0) * 0.37)) * win * (0.28 + uMid * 0.45);
    }
  }

  // Wet Express Highway Deck + Suspension Bridge Cable Pylons
  if (rd.y < -0.003) {
    float tRoad = -ro.y / rd.y;
    if (tRoad > 0.0 && tRoad < 46.0) {
      vec3 hp = ro + rd * tRoad;
      float bend = sin(hp.z * 0.09) * 0.95;
      float rx = hp.x - bend;
      float fog = exp(-tRoad * 0.085);
      float wet = smoothstep(0.30, 0.72, fbm(vec2(rx * 1.8, hp.z * 0.4)));
      vec3 roadCol = vec3(0.012, 0.016, 0.030) + vec3(0.016, 0.022, 0.038) * wet;
      float laneDash = step(0.45, fract(hp.z * 0.65)) * exp(-abs(rx) * 44.0);
      float railEdge = exp(-abs(abs(rx) - 1.25) * 40.0);
      roadCol += vec3(0.25, 0.88, 1.0) * laneDash * 0.95;
      roadCol += vec3(1.0, 0.36, 0.65) * railEdge * (0.65 + uBass * 0.55);

      float bayLamp = exp(-abs(fract(hp.z * 0.28) - 0.5) * 4.8) * (0.25 + wet * 0.95);
      roadCol += vec3(0.20, 0.82, 1.0) * bayLamp * exp(-abs(abs(rx) - 0.86) * 3.6) * (0.95 + uBass * 0.75);
      roadCol += vec3(1.0, 0.30, 0.65) * bayLamp * exp(-abs(rx) * 2.5) * (0.35 + uHigh * 0.65);

      // Receding Twin Crimson Tail-Light Ribbons down wet Wangan lane
      float tlGap = exp(-abs(abs(rx - 0.16) - 0.14) * 42.0) * exp(-abs(tRoad - 8.5) * 0.18);
      roadCol += vec3(1.0, 0.12, 0.22) * tlGap * (0.85 + uEnergy * 0.9);
      col = mix(col, roadCol, fog);
    }
  }

  // Twin Glowing Suspension Bridge Pylons & Cables Overhead
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float pz = fract(ro.z * 0.14 + fi / 5.0);
    float dist = (1.0 - pz) * 7.2;
    if (dist > 0.25) {
      vec2 gp = rd.xy * dist - vec2(sin((ro.z + dist) * 0.09) * 0.14, 0.18);
      float pylon = exp(-abs(abs(gp.x) - 0.68) * 38.0) * step(gp.y, 0.85) * step(-0.2, gp.y);
      float crossBar = exp(-abs(gp.y - 0.52) * 32.0) * step(abs(gp.x), 0.70);
      float archGlow = exp(-dist * 0.36);
      vec3 pCol = mix(vec3(0.22, 0.86, 1.0), vec3(1.0, 0.34, 0.68), mod(fi, 2.0));
      col += pCol * (pylon + crossBar) * archGlow * (0.65 + uEnergy * 0.8);
    }
  }

  // Bespoke 4K JDM Skyline GT-R Cockpit Plate + Pioneer OEL Cyan/Magenta Double-DIN Video Deck
  vec2 suv = gl_FragCoord.xy / uRes;
  if (uHasPlate > 0.5) {
    vec2 pan = vec2(uCam.x * 0.010, uCam.y * 0.008);
    vec2 puv = plateCoverUv(suv, pan, 1.02);
    vec3 dashCol = samplePlateSharp(puv, 0.24);
    float lum = max(dashCol.r, max(dashCol.g, dashCol.b));
    float inDashZone = clamp(smoothstep(0.022, 0.068, lum) + smoothstep(0.555, 0.525, puv.y), 0.0, 1.0);
    // Tokyo Bay neon cyan & magenta city glow softly grazing Alcantara & brushed gauges
    dashCol = dashCol * vec3(0.72, 0.78, 0.94) + vec3(0.025, 0.038, 0.078) * (0.35 + uEnergy * 0.55);

    // Subtle cyan/magenta backlit boost-pod & tachometer glow
    float podGlow = exp(-abs(length((puv - vec2(0.573, 0.576)) * vec2(1.777, 1.0)) - 0.024) * 210.0)
                  + exp(-abs(length((puv - vec2(0.626, 0.576)) * vec2(1.777, 1.0)) - 0.024) * 210.0)
                  + exp(-abs(length((puv - vec2(0.678, 0.576)) * vec2(1.777, 1.0)) - 0.024) * 210.0);
    dashCol += mix(vec3(0.18, 0.88, 1.0), vec3(1.0, 0.30, 0.70), 0.5 + 0.5 * sin(uTime * 1.4)) * podGlow * (0.30 + uMid * 0.45);

    // Center JDM Recessed Double-DIN Pioneer OEL Video Spectrum Bay
    vec2 scrMin = vec2(0.576, 0.202);
    vec2 scrMax = vec2(0.713, 0.334);
    if (puv.x > scrMin.x && puv.x < scrMax.x && puv.y > scrMin.y && puv.y < scrMax.y) {
      vec2 duv = (puv - scrMin) / (scrMax - scrMin);
      vec3 scr = vec3(0.010, 0.015, 0.034);
      float edgeVig = smoothstep(0.0, 0.05, duv.x) * smoothstep(1.0, 0.95, duv.x)
                    * smoothstep(0.0, 0.06, duv.y) * smoothstep(1.0, 0.94, duv.y);
      if (duv.x > 0.04 && duv.x < 0.96 && duv.y > 0.06 && duv.y < 0.94) {
        float bIdx = floor(duv.x * 20.0);
        float bCell = fract(duv.x * 20.0);
        float fVal = fft(clamp((bIdx + 0.5) / 20.0, 0.04, 0.92));
        float barOn = step(duv.y, 0.06 + fVal * 0.74) * step(0.16, bCell) * step(bCell, 0.84) * step(0.20, fract(duv.y * 12.0));
        vec3 barCol = mix(vec3(0.18, 0.86, 1.0), vec3(1.0, 0.32, 0.74), bIdx / 19.0);
        scr += barCol * barOn * 1.32;
        if (uShowEqLine > 0.5) {
          float waveY = 0.76 + wave(duv.x) * (0.06 + uEnergy * 0.12);
          scr += vec3(0.95, 0.98, 1.0) * exp(-abs(duv.y - waveY) * 52.0) * (0.45 + uEnergy * 0.9);
        }
        float rc = length(vec2(duv.x - 0.5, (duv.y - 0.56) * 0.78)) - (0.14 + uBass * 0.07);
        scr += vec3(1.0, 0.78, 0.24) * exp(-abs(rc) * 78.0) * 0.65;
      }
      scr += vec3(0.14, 0.18, 0.28) * smoothstep(0.68, 0.96, duv.y - duv.x * 0.35) * 0.22;
      dashCol = mix(dashCol, scr, edgeVig);
    }
    col = mix(col, dashCol, inDashZone);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  carsunset3d: COMMON_HEADER + `
float sdPalmFrond(vec2 p, float dir, float len, float droop) {
  float x = p.x * dir;
  if (x < 0.0 || x > len) return 1.0;
  float t = x / len;
  float archY = sin(t * 2.1) * len * 0.18 - t * t * droop;
  float leaflet = 0.012 * (1.0 - t * 0.65) * (0.55 + 0.45 * abs(sin(t * 26.0)));
  return abs(p.y - archY) - leaflet;
}

void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float steer = uCam.x * 0.22 + sin(uTime * 0.28) * 0.08;
  vec3 ro = vec3(steer * 0.30, 0.48, uFlow * 1.35);
  vec3 rd = normalize(vec3(uv.x + steer * 0.14, uv.y - uCam.y * 0.10 - 0.02, 1.25));

  // 1. Rich California Pacific Coast Golden-Hour Sky & Stratified Sunset Clouds
  float skyH = clamp(rd.y * 2.3 + 0.04, 0.0, 1.0);
  vec3 col = mix(vec3(0.98, 0.44, 0.22), mix(vec3(0.46, 0.16, 0.36), vec3(0.05, 0.06, 0.18), skyH), smoothstep(0.0, 0.58, skyH));
  if (rd.y > -0.02) {
    vec2 cldUv = vec2(rd.x, rd.z) / max(0.12, rd.y + 0.18);
    float c1 = fbm(cldUv * 1.4 + vec2(uTime * 0.015, -uFlow * 0.012));
    float c2 = fbm(cldUv * 3.1 - vec2(uTime * 0.01, 0.0));
    float cMask = smoothstep(0.46, 0.80, c1 * 0.68 + c2 * 0.32) * smoothstep(-0.01, 0.28, rd.y);
    vec3 cLit = mix(vec3(0.32, 0.14, 0.28), vec3(1.0, 0.62, 0.34), smoothstep(0.26, 0.02, rd.y));
    col = mix(col, cLit, cMask * 0.56);
  }

  // Photorealistic Golden Setting Sun + Atmospheric Mie Glow (clean, realistic horizon sun)
  vec2 sunP = vec2(rd.x + 0.24, rd.y - 0.11);
  float sunD = length(sunP);
  col += vec3(1.0, 0.58, 0.24) * exp(-sunD * 5.2) * (0.48 + uBass * 0.24);
  col += vec3(1.0, 0.88, 0.62) * smoothstep(0.095, 0.082, sunD) * 1.15;

  // Distant Coastal Headland Mountain Silhouette along Pacific Horizon
  float mH = 0.015 + 0.032 * fbm(vec2(rd.x * 3.8 + 1.4, 0.5)) * smoothstep(-0.2, 0.45, rd.x);
  if (rd.y < mH && rd.y > -0.02) {
    col = mix(col, vec3(0.14, 0.07, 0.16), smoothstep(mH, mH - 0.008, rd.y) * 0.85);
  }

  // 2. Dynamic 3D Pacific Ocean & Winding Asphalt Coast Highway
  if (rd.y < -0.002) {
    float tRoad = -ro.y / rd.y;
    if (tRoad > 0.0 && tRoad < 65.0) {
      vec3 hp = ro + rd * tRoad;
      float curve = sin(hp.z * 0.07) * 0.85;
      float rx = hp.x - curve;
      float fog = exp(-tRoad * 0.048);

      if (rx < -0.95) {
        // Shimmering Pacific Ocean Waves + Glittering Golden Sun Reflection Path
        float w1 = sin(hp.z * 1.8 + hp.x * 2.4 + uTime * 2.1);
        float w2 = fbm(vec2(rx * 2.2, hp.z * 0.85 + uTime * 0.6));
        float glitter = pow(max(0.0, w1 * 0.5 + 0.5), 4.0) * exp(-abs(rx + 2.4) * 0.48);
        vec3 sea = mix(vec3(0.04, 0.10, 0.24), vec3(0.18, 0.24, 0.36), w2);
        sea += vec3(1.0, 0.66, 0.32) * glitter * (1.25 + uBass * 0.55);
        col = mix(col, sea, fog);
      } else {
        // Textured Asphalt PCH + Double-Yellow Center Line + Shoulder Guardrail
        float grain = fbm(vec2(rx * 18.0, hp.z * 3.2)) * 0.022;
        vec3 roadCol = vec3(0.048, 0.044, 0.062) + grain;
        float dblY = (exp(-abs(rx - 0.02) * 85.0) + exp(-abs(rx - 0.10) * 85.0)) * step(0.32, fract(hp.z * 0.55));
        float whiteL = exp(-abs(rx + 0.86) * 58.0) + exp(-abs(rx - 1.06) * 58.0);
        roadCol += vec3(0.98, 0.72, 0.20) * dblY * 0.92;
        roadCol += vec3(0.86, 0.88, 0.94) * whiteL * 0.72;
        // Sunset reflection sheen down wet coastal tarmac
        roadCol += vec3(1.0, 0.44, 0.26) * exp(-abs(rx + 0.15) * 1.4) * (0.14 + uEnergy * 0.16);
        col = mix(col, roadCol, fog);
      }
    }
  }

  // 3. Realistic Curved Coastal Palm Trees with Feathered Arching Fronds (ZERO pinwheels!)
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float pz = fract(ro.z * 0.11 + fi / 6.0);
    float dist = (1.0 - pz) * 8.5 + 0.55;
    vec2 pUv = rd.xy * dist - vec2(sin((ro.z + dist) * 0.07) * 0.11 + 0.76, -0.02);
    float fade = exp(-dist * 0.22);
    float lean = (0.04 + 0.025 * sin(fi * 2.1)) * (pUv.y + 0.22) * (pUv.y + 0.22);
    float trunkW = mix(0.016, 0.008, clamp((pUv.y + 0.22) / 0.54, 0.0, 1.0));
    float trunk = smoothstep(trunkW + 0.003, trunkW - 0.002, abs(pUv.x - lean)) * step(-0.24, pUv.y) * step(pUv.y, 0.34);
    vec2 crown = pUv - vec2(0.04 * 0.31 + 0.015 * sin(fi * 2.1), 0.33);
    float fronds = 0.0;
    fronds = max(fronds, smoothstep(0.004, -0.002, sdPalmFrond(crown, 1.0, 0.19, 0.11)));
    fronds = max(fronds, smoothstep(0.004, -0.002, sdPalmFrond(crown, -1.0, 0.18, 0.10)));
    fronds = max(fronds, smoothstep(0.004, -0.002, sdPalmFrond(crown * rot2(0.38), 1.0, 0.16, 0.07)));
    fronds = max(fronds, smoothstep(0.004, -0.002, sdPalmFrond(crown * rot2(-0.36), -1.0, 0.16, 0.07)));
    fronds = max(fronds, smoothstep(0.004, -0.002, sdPalmFrond(crown * rot2(-0.42), 1.0, 0.15, 0.13)));
    fronds = max(fronds, smoothstep(0.004, -0.002, sdPalmFrond(crown * rot2(0.42), -1.0, 0.15, 0.13)));
    float treeSil = clamp(trunk + fronds, 0.0, 1.0) * fade;
    col = mix(col, vec3(0.05, 0.025, 0.07), treeSil * 0.92);
  }

  // 4. Photorealistic Classic Italian Convertible Dashboard Overlay (Nardi Wheel + Analog Cluster + Double-DIN)
  if (uHasPlate > 0.5) {
    vec2 puv = plateCoverUv(suv, vec2(0.0), 1.0);
    vec3 dashTex = samplePlateSharp(puv, 0.24);
    float lum = max(dashTex.r, max(dashTex.g, dashTex.b));
    // Clean upper windshield alpha cutout: pitch-black sky region in plate reveals 3D coastal sunset!
    float isDash = smoothstep(0.025, 0.068, lum) * smoothstep(0.64, 0.59, puv.y);
    // Keep entire lower cabin interior solidly opaque beneath cowl line
    float lowerCabin = smoothstep(0.42, 0.36, puv.y);
    float dashMask = max(isDash, lowerCabin);

    if (dashMask > 0.001) {
      // Warm sunset ambient tint bouncing across the leather dash cowl
      vec3 dashCol = dashTex + vec3(0.16, 0.06, 0.03) * smoothstep(0.42, 0.58, puv.y) * (0.45 + uBass * 0.35);

      // Live glowing analog tachometer & speedometer needles inside the real binnacle gauges!
      vec2 tacC = vec2(0.448, 0.480);
      vec2 spdC = vec2(0.545, 0.480);
      for (int g = 0; g < 2; g++) {
        vec2 gc = g == 0 ? tacC : spdC;
        vec2 gp = (puv - gc) * vec2(1.77, 1.0);
        float gr = length(gp);
        if (gr < 0.055) {
          float val = g == 0 ? (0.28 + uBass * 0.58 + uMid * 0.14) : (0.34 + uEnergy * 0.55);
          float ang = 2.35 - val * 3.9;
          vec2 dir = vec2(cos(ang), sin(ang));
          float proj = clamp(dot(gp, dir), -0.006, 0.044);
          float nDist = length(gp - dir * proj);
          dashCol += vec3(1.0, 0.36, 0.14) * exp(-nDist * 420.0) * 1.45;
          dashCol += vec3(1.0, 0.58, 0.22) * exp(-gr * 140.0) * 0.55;
        }
      }

      // Live 20-Band Sunset Spectrum Analyzer & Optional Waveform inside the real Double-DIN screen!
      vec2 scrMin = vec2(0.707, 0.224);
      vec2 scrMax = vec2(0.816, 0.336);
      if (puv.x > scrMin.x && puv.x < scrMax.x && puv.y > scrMin.y && puv.y < scrMax.y) {
        vec2 duv = (puv - scrMin) / (scrMax - scrMin);
        vec3 scr = vec3(0.012, 0.016, 0.028);
        // Subtle OLED grid
        scr += vec3(0.04, 0.08, 0.12) * (step(0.95, fract(duv.y * 5.0)) * 0.4);
        float bIdx = floor(duv.x * 20.0);
        float bCell = fract(duv.x * 20.0);
        float fv = fft(clamp((bIdx + 0.5) / 20.0, 0.04, 0.94));
        float barOn = step(duv.y, fv * 0.84) * step(0.14, bCell) * step(bCell, 0.86) * step(0.18, fract(duv.y * 12.0));
        vec3 sCol = mix(vec3(0.16, 0.90, 0.92), mix(vec3(1.0, 0.72, 0.22), vec3(1.0, 0.28, 0.42), duv.y), duv.y);
        scr += sCol * barOn * 1.38;
        if (uShowEqLine > 0.5) {
          float wv = 0.82 + wave(duv.x) * (0.04 + uEnergy * 0.12);
          scr += vec3(0.85, 0.96, 1.0) * exp(-abs(duv.y - wv) * 65.0) * 0.92;
        }
        // Subtle diagonal glass anti-glare sheen over Double-DIN bezel
        scr += vec3(0.16, 0.20, 0.26) * smoothstep(0.08, 0.0, abs(duv.x - duv.y * 0.7 - 0.12)) * 0.24;
        dashCol = mix(dashCol, scr, 0.96);
      }

      col = mix(col, dashCol, dashMask);
    }
  }

  gl_FragColor = vec4(acesToneMap(col * 1.05), 1.0);
}
`,

  carcyber3d: COMMON_HEADER + `
void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float steer = uCam.x * 0.20 + sin(uTime * 0.34) * 0.07;
  float zFwd = uFlow * 2.95;

  // 1. Architectural 3D Hexagonal Concrete-and-Carbon Hypercar Tunnel with Wet Mirror Asphalt
  vec3 ro = vec3(steer * 0.32, 0.14, zFwd);
  vec3 rd = normalize(vec3(uv.x + steer * 0.14, uv.y - uCam.y * 0.10 - 0.17, 1.24));
  vec3 col = vec3(0.008, 0.012, 0.026);

  // Raymarch true 3D ribbed hexagonal tunnel walls + floor
  float t = 0.0;
  bool hit = false;
  for (int i = 0; i < 42; i++) {
    vec3 p = ro + rd * t;
    vec2 bend = vec2(sin(p.z * 0.065) * 0.65, 0.0);
    vec2 q = abs(p.xy - bend);
    float hex = 1.48 - max(q.x * 0.866025 + q.y * 0.5, q.y);
    float floorD = p.y + 0.68;
    float d = min(hex, floorD);
    if (d < 0.008) { hit = true; break; }
    if (t > 28.0) break;
    t += max(0.03, d * 0.72);
  }

  if (hit) {
    vec3 hp = ro + rd * t;
    float fog = exp(-t * 0.095);
    float ribZ = fract(hp.z * 0.34) - 0.5;
    float ribLine = exp(-abs(ribZ) * 28.0);
    float ribBand = fft(clamp(fract(floor(hp.z * 0.34) * 0.13), 0.04, 0.94));
    vec3 neonTint = mix(vec3(0.14, 0.90, 1.0), vec3(0.76, 0.28, 1.0), 0.5 + 0.5 * sin(hp.z * 0.28));
    float isFloor = smoothstep(-0.62, -0.67, hp.y);

    // Textured brushed-concrete ribbed tunnel cladding
    float grain = fbm(vec2(hp.x * 3.5 + hp.y * 3.5, hp.z * 1.4));
    vec3 wallCol = vec3(0.018, 0.024, 0.040) * (0.7 + 0.6 * grain);
    // Recessed architectural LED light strips ringing every concrete arch
    wallCol += neonTint * ribLine * (0.85 + ribBand * 1.55);
    // Overhead cool-white longitudinal tunnel diffuser strip
    float topStrip = smoothstep(0.92, 1.28, hp.y) * exp(-abs(hp.x - sin(hp.z * 0.065) * 0.65) * 3.8);
    wallCol += vec3(0.82, 0.94, 1.0) * topStrip * (0.65 + uMid * 0.55);

    // Wet mirror-reflective hypercar tunnel tarmac with glowing cyan lane rails
    float rx = hp.x - sin(hp.z * 0.065) * 0.65;
    float wet = smoothstep(0.24, 0.76, fbm(vec2(rx * 2.8, hp.z * 0.65)));
    vec3 roadCol = vec3(0.012, 0.016, 0.028) + vec3(0.018, 0.032, 0.052) * wet;
    float laneDash = step(0.42, fract(hp.z * 0.68)) * exp(-abs(rx) * 46.0);
    float curbGlow = exp(-abs(abs(rx) - 0.98) * 18.0);
    roadCol += vec3(0.95, 0.98, 1.0) * laneDash * 0.90;
    roadCol += neonTint * (curbGlow * (0.75 + uBass * 0.85) + ribLine * (0.35 + wet * 0.85) * (0.65 + ribBand * 1.1));
    col = mix(vec3(0.008, 0.014, 0.032), mix(wallCol, roadCol, isFloor), fog);
  }
  // Distant glowing tunnel portal exit bloom
  float exitGlow = exp(-length(vec2(rd.x - steer * 0.06, rd.y + 0.03)) * 5.2);
  col += vec3(0.24, 0.78, 1.0) * exitGlow * (0.38 + uBass * 0.42);

  // 2. Photoreal Forged-Carbon & Alcantara Hypercar Cockpit Plate + Live Dual OLED Glass Displays
  if (uHasPlate > 0.5) {
    vec2 pan = vec2(uCam.x * 0.010, uCam.y * 0.008);
    vec2 puv = plateCoverUv(suv, pan, 1.02);
    vec3 dashCol = samplePlateSharp(puv, 0.24);
    float lum = max(dashCol.r, max(dashCol.g, dashCol.b));
    float dashMask = clamp(smoothstep(0.022, 0.062, lum) + smoothstep(0.572, 0.552, puv.y), 0.0, 1.0);
    // Tunnel cyan/violet ambient lighting reflecting subtly across real forged carbon & Alcantara
    vec3 tunnelBounce = mix(vec3(0.14, 0.82, 1.0), vec3(0.72, 0.30, 1.0), 0.5 + 0.5 * sin(uFlow * 0.9));
    dashCol = dashCol * vec3(0.76, 0.82, 0.94) + tunnelBounce * (0.025 + uBass * 0.045) * smoothstep(0.15, 0.65, puv.y);

    // Driver Trapezoidal Digital OLED Cluster behind steering wheel (naturally occluded by rim & paddles)
    if (puv.x > 0.244 && puv.x < 0.436 && puv.y > 0.422 && puv.y < 0.556 && lum < 0.088) {
      vec2 guv = vec2((puv.x - 0.244) / 0.192, (puv.y - 0.422) / 0.134);
      vec3 oled = vec3(0.008, 0.014, 0.028);
      // Curved F1 hypercar rev-shift LED arc + power bar
      float seg = step(0.16, fract(guv.x * 24.0)) * step(guv.x, 0.14 + uBass * 0.80) * step(0.62, guv.y) * step(guv.y, 0.86);
      vec3 revC = guv.x > 0.78 ? vec3(1.0, 0.20, 0.32) : mix(vec3(0.14, 0.92, 1.0), vec3(0.78, 0.32, 1.0), guv.x);
      oled += revC * seg * 1.45;
      // Live mini telemetry dial rings inside cluster
      vec2 cL = (guv - vec2(0.28, 0.34)) * vec2(1.9, 1.0);
      vec2 cR = (guv - vec2(0.72, 0.34)) * vec2(1.9, 1.0);
      oled += vec3(0.18, 0.90, 1.0) * exp(-abs(length(cL) - 0.20) * 34.0) * (0.65 + uBass * 0.7);
      oled += vec3(0.84, 0.34, 1.0) * exp(-abs(length(cR) - 0.20) * 34.0) * (0.65 + uMid * 0.7);
      dashCol = mix(oled, dashCol, smoothstep(0.045, 0.088, lum));
    }

    // Center Brushed-Titanium Recessed 12.3" OLED Infotainment Display (24-Band Spectrum + Dual Telemetry Rings)
    vec2 scrMin = vec2(0.562, 0.214);
    vec2 scrMax = vec2(0.752, 0.390);
    if (puv.x > scrMin.x && puv.x < scrMax.x && puv.y > scrMin.y && puv.y < scrMax.y) {
      vec2 ouv = (puv - scrMin) / (scrMax - scrMin);
      vec3 scr = vec3(0.008, 0.014, 0.028);
      if (ouv.x > 0.03 && ouv.x < 0.97 && ouv.y > 0.05 && ouv.y < 0.95) {
        // Subtle OLED telemetry horizon grid
        float grid = (exp(-abs(fract(ouv.x * 8.0) - 0.5) * 45.0) + exp(-abs(fract(ouv.y * 5.0) - 0.5) * 45.0)) * 0.06;
        scr += vec3(0.16, 0.65, 0.95) * grid;
        // Aspect-corrected dual radial telemetry gauges flanking center spectrum
        vec2 rL = (ouv - vec2(0.15, 0.54)) * vec2(1.85, 1.0);
        vec2 rR = (ouv - vec2(0.85, 0.54)) * vec2(1.85, 1.0);
        float aL = atan(rL.y, rL.x);
        float aR = atan(rR.y, rR.x);
        float arcL = exp(-abs(length(rL) - 0.22) * 38.0) * (0.35 + 0.65 * step(aL, -3.14 + (0.35 + uBass * 0.65) * 6.28));
        float arcR = exp(-abs(length(rR) - 0.22) * 38.0) * (0.35 + 0.65 * step(aR, -3.14 + (0.35 + uMid * 0.65) * 6.28));
        scr += vec3(0.16, 0.92, 1.0) * arcL * (0.85 + uBass * 0.65);
        scr += vec3(0.86, 0.34, 1.0) * arcR * (0.85 + uMid * 0.65);

        // Center 20-Band High-Precision Segmented Holographic Spectrum
        if (ouv.x > 0.28 && ouv.x < 0.72) {
          float cx = (ouv.x - 0.28) / 0.44;
          float bIdx = floor(cx * 20.0);
          float bCell = fract(cx * 20.0);
          float fv = fft(clamp((bIdx + 0.5) / 20.0, 0.04, 0.92));
          float barOn = step(ouv.y, 0.08 + fv * 0.68) * step(0.08, ouv.y) * step(0.18, bCell) * step(bCell, 0.82) * step(0.20, fract(ouv.y * 14.0));
          vec3 bCol = mix(vec3(0.16, 0.90, 1.0), vec3(1.0, 0.38, 0.84), bIdx / 19.0);
          scr += bCol * barOn * 1.35;
          if (uShowEqLine > 0.5) {
            float waveY = 0.82 + wave(cx) * (0.05 + uEnergy * 0.11);
            scr += vec3(0.90, 0.98, 1.0) * exp(-abs(ouv.y - waveY) * 48.0) * (0.45 + uEnergy * 0.95);
          }
        }
      }
      // Subtle diagonal sapphire glass anti-glare sheen
      scr += vec3(0.18, 0.28, 0.40) * smoothstep(0.08, 0.0, abs(ouv.x - ouv.y * 0.7 - 0.12)) * 0.14;
      dashCol = scr;
    }
    col = mix(col, dashCol, dashMask);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  carrain3d: COMMON_HEADER + `
void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float steer = uCam.x * 0.24 + sin(uTime * 0.28) * 0.09;
  vec3 ro = vec3(steer * 0.30, 0.52, uFlow * 2.15);
  vec3 rd = normalize(vec3(uv.x + steer * 0.18, uv.y - uCam.y * 0.12 - 0.15, 1.18));

  // Rainy Midnight German Autobahn Sky + Misty Highway Arches
  float skyG = clamp(rd.y * 2.6, 0.0, 1.0);
  vec3 col = mix(vec3(0.022, 0.040, 0.064), vec3(0.008, 0.012, 0.026), skyG);
  if (rd.y < -0.002) {
    float tR = -ro.y / rd.y;
    if (tR > 0.0 && tR < 44.0) {
      vec3 hp = ro + rd * tR;
      float bend = sin(hp.z * 0.08) * 0.90;
      float rx = hp.x - bend;
      float fog = exp(-tR * 0.088);
      float wet = smoothstep(0.24, 0.78, fbm(vec2(rx * 2.0, hp.z * 0.55)));
      vec3 rCol = vec3(0.014, 0.020, 0.032) + vec3(0.022, 0.044, 0.056) * wet;
      float dash = step(0.42, fract(hp.z * 0.60)) * exp(-abs(rx) * 44.0);
      rCol += vec3(0.95, 0.98, 1.0) * dash * 0.88;
      float lamp = exp(-abs(fract(hp.z * 0.22) - 0.5) * 4.5) * (0.35 + wet * 0.85);
      rCol += vec3(1.0, 0.56, 0.14) * lamp * exp(-abs(abs(rx) - 0.92) * 3.5) * (0.85 + uBass * 0.65);
      float tails = exp(-abs(abs(rx - 0.18) - 0.14) * 36.0) * exp(-abs(tR - 9.5) * 0.22);
      rCol += vec3(1.0, 0.14, 0.20) * tails * (0.9 + uEnergy * 0.85);
      col = mix(col, rCol, fog);
    }
  }

  // Autobahn Overhead Sodium & Emerald Gantry Lights
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float pz = fract(ro.z * 0.15 + fi * 0.25);
    float dist = (1.0 - pz) * 6.5;
    if (dist > 0.25) {
      vec2 gp = rd.xy * dist - vec2(sin((ro.z + dist) * 0.08) * 0.12, 0.16);
      float bar = exp(-abs(gp.y - 0.44) * 34.0) * step(abs(gp.x), 0.72);
      float orbs = exp(-abs(abs(gp.x) - 0.66) * 28.0) * exp(-abs(gp.y - 0.44) * 28.0);
      float fade = exp(-dist * 0.35);
      col += mix(vec3(1.0, 0.58, 0.16), vec3(0.20, 0.92, 0.55), mod(fi, 2.0)) * (bar * 0.55 + orbs * 1.4) * fade;
    }
  }

  // Windshield Raindrops, Glowing Streaks & Animated Twin Wiper Blades across upper glass
  if (suv.y > 0.56) {
    float sweep = -0.52 + (0.5 + 0.5 * sin(uTime * 1.65)) * 1.20;
    vec2 wp1 = uv - vec2(-0.32, 0.02);
    vec2 wp2 = uv - vec2(0.16, 0.02);
    float a1 = atan(wp1.x, wp1.y);
    float a2 = atan(wp2.x, wp2.y);
    float clear1 = smoothstep(0.06, 0.0, abs(a1 - sweep)) * step(length(wp1), 0.46);
    float clear2 = smoothstep(0.06, 0.0, abs(a2 - sweep)) * step(length(wp2), 0.46);
    float blade = max(
      exp(-abs(a1 - sweep) * 95.0) * step(length(wp1), 0.44) * step(0.04, length(wp1)),
      exp(-abs(a2 - sweep) * 95.0) * step(length(wp2), 0.44) * step(0.04, length(wp2))
    );
    vec2 rGrid = vec2(uv.x * 22.0 + sin(uv.y * 4.0) * 0.35, uv.y * 12.0 + uTime * 3.4);
    vec2 cell = floor(rGrid);
    vec2 jit = (hash22(cell) - 0.5) * 0.56;
    vec2 f = fract(rGrid) - 0.5 - jit;
    float rnd = hash(cell);
    float drop = smoothstep(0.18, 0.04, length(f * vec2(1.45, 0.8))) * step(0.66, rnd);
    float trail = exp(-abs(f.x) * 16.0) * smoothstep(0.45, -0.45, f.y) * step(0.84, rnd);
    float wiperMask = 1.0 - 0.72 * max(clear1, clear2);
    vec3 dropTint = mix(vec3(1.0, 0.58, 0.18), vec3(0.32, 0.86, 1.0), fract(rnd * 13.7));
    col += dropTint * (drop * 0.52 + trail * 0.30) * wiperMask * (0.72 + uMid * 0.5);
    col = mix(col, vec3(0.04, 0.05, 0.07), clamp(blade * 1.4, 0.0, 1.0));
    col += vec3(0.28, 0.44, 0.56) * blade * 0.45;
  }

  // Bespoke 4K Classic German 911 Autobahn GT Cockpit Plate with 5-Dial Amber Cluster & Double-DIN Analyzer
  if (uHasPlate > 0.5) {
    vec2 pan = vec2(uCam.x * 0.010, uCam.y * 0.008);
    vec2 puv = plateCoverUv(suv, pan, 1.02);
    vec3 dashCol = samplePlateSharp(puv, 0.24);
    float lum = max(dashCol.r, max(dashCol.g, dashCol.b));
    float dashMask = clamp(smoothstep(0.022, 0.068, lum) + smoothstep(0.562, 0.532, puv.y), 0.0, 1.0);
    // Warm rainy-night Autobahn cabin illumination cast from classic amber dials & sodium gantries
    dashCol = dashCol * vec3(0.78, 0.74, 0.74) + vec3(0.06, 0.032, 0.012) * (0.35 + uBass * 0.45);

    // Live warm-amber illuminated needles across the iconic German 5-dial cluster
    vec2 dialL = (puv - vec2(0.264, 0.448)) * vec2(1.777, 1.0);
    vec2 dialC = (puv - vec2(0.375, 0.448)) * vec2(1.777, 1.0);
    vec2 dialR = (puv - vec2(0.484, 0.448)) * vec2(1.777, 1.0);
    float aL = 2.55 - (0.24 + uMid * 0.64) * 3.85;
    float aC = 2.55 - (0.32 + uBass * 0.68) * 3.85;
    float aR = 2.55 - (0.28 + uEnergy * 0.60) * 3.85;
    vec2 dL = vec2(cos(aL), sin(aL)), dC = vec2(cos(aC), sin(aC)), dR = vec2(cos(aR), sin(aR));
    float nL = exp(-length(dialL - dL * clamp(dot(dialL, dL), 0.0, 0.032)) * 460.0);
    float nC = exp(-length(dialC - dC * clamp(dot(dialC, dC), 0.0, 0.040)) * 420.0);
    float nR = exp(-length(dialR - dR * clamp(dot(dialR, dR), 0.0, 0.032)) * 460.0);
    dashCol += vec3(1.0, 0.54, 0.12) * (nL + nC * 1.25 + nR) * 1.25;
    dashCol += vec3(1.0, 0.50, 0.14) * exp(-abs(length(dialC) - 0.044) * 165.0) * (0.35 + uBass * 0.35);

    // Recessed Brushed-Aluminum Double-DIN Vintage Amber Spectrum + Live Waveform Analyzer
    vec2 scrMin = vec2(0.650, 0.092);
    vec2 scrMax = vec2(0.810, 0.260);
    if (puv.x > scrMin.x && puv.x < scrMax.x && puv.y > scrMin.y && puv.y < scrMax.y) {
      vec2 duv = (puv - scrMin) / (scrMax - scrMin);
      vec3 scr = vec3(0.016, 0.010, 0.006);
      float edgeVig = smoothstep(0.0, 0.045, duv.x) * smoothstep(1.0, 0.955, duv.x)
                    * smoothstep(0.0, 0.05, duv.y) * smoothstep(1.0, 0.95, duv.y);
      if (duv.x > 0.04 && duv.x < 0.96 && duv.y > 0.06 && duv.y < 0.94) {
        float bIdx = floor(duv.x * 16.0);
        float bCell = fract(duv.x * 16.0);
        float fv = fft(clamp((bIdx + 0.5) / 16.0, 0.04, 0.92));
        float barOn = step(duv.y, 0.06 + fv * 0.74) * step(0.16, bCell) * step(bCell, 0.84) * step(0.20, fract(duv.y * 11.0));
        float peakPip = exp(-abs(duv.y - (0.08 + fv * 0.76)) * 95.0) * step(0.16, bCell) * step(bCell, 0.84);
        vec3 aCol = mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.86, 0.38), duv.y);
        scr += aCol * barOn * 1.38 + vec3(1.0, 0.92, 0.68) * peakPip * 0.9;
        if (uShowEqLine > 0.5) {
          float wv = 0.82 + wave(duv.x) * (0.06 + uEnergy * 0.10);
          scr += vec3(1.0, 0.88, 0.62) * exp(-abs(duv.y - wv) * 48.0) * 0.85;
        }
      }
      scr += vec3(0.20, 0.15, 0.10) * smoothstep(0.68, 0.96, duv.y - duv.x * 0.35) * 0.22;
      dashCol = mix(dashCol, scr, edgeVig);
    }
    col = mix(col, dashCol, dashMask);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  cararcade3d: COMMON_HEADER + `
float sdArcadePalmFrond(vec2 p, float dir, float len, float droop) {
  float x = p.x * dir;
  if (x < 0.0 || x > len) return 1.0;
  float t = x / len;
  float archY = sin(t * 2.15) * len * 0.19 - t * t * droop;
  float leaflet = 0.013 * (1.0 - t * 0.62) * (0.52 + 0.48 * abs(sin(t * 28.0)));
  return abs(p.y - archY) - leaflet;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float steer = uCam.x * 0.32 + sin(uTime * 0.42) * 0.14;
  float speed = uFlow * 3.8;
  vec3 ro = vec3(steer * 0.36, 0.52, speed);
  vec3 rd = normalize(vec3(uv.x + steer * 0.18, uv.y - uCam.y * 0.12 + 0.03, 1.18));

  // Rich Twilight Coastal Sky + Volumetric Sunset Clouds + Segmented Synth Sun
  float sy = clamp(rd.y * 2.4, 0.0, 1.0);
  vec3 col = mix(vec3(0.98, 0.36, 0.24), vec3(0.26, 0.12, 0.44), smoothstep(0.0, 0.36, sy));
  col = mix(col, vec3(0.03, 0.05, 0.18), smoothstep(0.36, 0.95, sy));
  col += starField(rd.xy * 1.4) * smoothstep(0.32, 0.85, sy) * 0.65;

  // Sunset Sun with Atmospheric Bloom & Clean Horizontal Scan Cuts
  vec2 sunP = rd.xy - vec2(-0.14 - steer * 0.06, 0.17);
  float sunR = length(sunP);
  float sunDisc = smoothstep(0.165, 0.155, sunR);
  float sunStripes = smoothstep(0.18, 0.28, fract((rd.y - 0.02) * 24.0)) + smoothstep(0.10, 0.22, rd.y);
  vec3 sunCol = mix(vec3(1.0, 0.24, 0.52), vec3(1.0, 0.92, 0.38), clamp((rd.y - 0.04) * 4.5, 0.0, 1.0));
  col = mix(col, sunCol * 1.25, sunDisc * clamp(sunStripes, 0.0, 1.0));
  col += vec3(1.0, 0.42, 0.28) * exp(-sunR * 5.2) * (0.42 + uBass * 0.35);

  // Volumetric Sunset Cloud Banks
  if (rd.y > 0.01) {
    vec2 clUv = rd.xy / (rd.y + 0.18) * 1.4 + vec2(uTime * 0.04, 0.0);
    float cl = fbm(clUv * 1.8);
    float clMask = smoothstep(0.42, 0.78, cl) * smoothstep(0.01, 0.18, rd.y) * smoothstep(0.65, 0.15, rd.y);
    vec3 clCol = mix(vec3(0.22, 0.14, 0.36), vec3(1.0, 0.56, 0.34), exp(-sunR * 3.0));
    col = mix(col, clCol, clMask * 0.65);
  }

  // Layered Santa Monica Coastal Mountain Range & Atmospheric Sunset Mist along Horizon
  if (rd.y > -0.02 && rd.y < 0.26) {
    float mx = rd.x * 2.2 + steer * 0.35;
    float farM = 0.048 + fbm(vec2(mx * 1.4, 2.3)) * 0.085 + sin(mx * 1.9 + 0.8) * 0.025;
    float nearM = 0.022 + fbm(vec2(mx * 2.7 + 4.1, 1.1)) * 0.055;
    float mFarMask = smoothstep(farM + 0.008, farM - 0.004, rd.y) * smoothstep(-0.012, 0.006, rd.y);
    float mNearMask = smoothstep(nearM + 0.006, nearM - 0.004, rd.y) * smoothstep(-0.012, 0.004, rd.y);
    float rimFar = exp(-abs(rd.y - farM) * 90.0) * exp(-abs(rd.x + 0.14) * 1.8);
    vec3 farCol = vec3(0.24, 0.12, 0.26) + vec3(1.0, 0.52, 0.28) * rimFar * 0.55;
    vec3 nearCol = vec3(0.08, 0.05, 0.13) + vec3(0.75, 0.32, 0.26) * exp(-abs(rd.y - nearM) * 110.0) * 0.35;
    col = mix(col, farCol, mFarMask * 0.85);
    col = mix(col, nearCol, mNearMask * 0.92);
  }

  // True 3D Perspective Coastal Highway + Ocean Waves + Wet Specular Sunset Asphalt
  if (rd.y < -0.002) {
    float tR = -ro.y / rd.y;
    if (tR > 0.0 && tR < 68.0) {
      vec3 hp = ro + rd * tR;
      float bend = sin(hp.z * 0.09) * 1.25;
      float rx = hp.x - bend;
      float fog = exp(-tR * 0.034) * smoothstep(0.002, 0.028, -rd.y);

      // Left: Shimmering Pacific Ocean Swells with Sparkling Sun Specular Glitter Path
      float w1 = sin(hp.z * 1.5 + hp.x * 2.4 + uTime * 2.6) * 0.5 + 0.5;
      float w2 = sin(hp.z * 3.8 - hp.x * 1.7 + uTime * 3.9) * 0.5 + 0.5;
      float waveH = w1 * 0.65 + w2 * 0.35;
      float sunRefl = exp(-abs(rx + 2.1 + sin(hp.z * 0.45) * 0.22) * 1.15) * (0.45 + pow(waveH, 2.2) * 1.15);
      vec3 oceanCol = mix(vec3(0.02, 0.10, 0.22), vec3(0.07, 0.28, 0.44), waveH);
      oceanCol += vec3(1.0, 0.62, 0.30) * sunRefl * (0.90 + uBass * 0.55);

      // Right: Warm Twilight Malibu Coastal Bluff & Sand
      float sandTex = fbm(vec2(rx * 2.2, hp.z * 0.7));
      vec3 sandCol = mix(vec3(0.14, 0.08, 0.13), vec3(0.42, 0.21, 0.18), sandTex);

      vec3 offCol = rx < 0.0 ? oceanCol : sandCol;

      // Detailed Wet Coastal Asphalt + W-Beam Steel Shoulder + Dual Lane Dashes + Specular Reflections
      float roadMask = smoothstep(1.15, 1.08, abs(rx));
      float aspNoise = fbm(vec2(rx * 12.0, hp.z * 3.2)) * 0.045;
      vec3 roadCol = vec3(0.055, 0.055, 0.075) + aspNoise;
      // Wet Pacific sunset reflection corridor along road surface
      float wetSheen = exp(-abs(rx + 0.16) * 1.45) * (0.18 + uEnergy * 0.20) * (0.7 + 0.3 * fbm(vec2(rx * 3.5, hp.z * 1.4)));
      roadCol += vec3(0.98, 0.44, 0.34) * wetSheen;
      // Sodium lamp reflection pools along wet shoulders
      float lampPool = exp(-abs(abs(rx) - 0.76) * 6.5) * pow(0.5 + 0.5 * cos(hp.z * 0.628), 6.0);
      roadCol += vec3(1.0, 0.62, 0.26) * lampPool * 0.32;

      float stripeZ = step(0.5, fract(hp.z * 0.65));
      float curb = step(0.96, abs(rx)) * step(abs(rx), 1.11);
      roadCol = mix(roadCol, stripeZ > 0.5 ? vec3(0.88, 0.18, 0.22) : vec3(0.92, 0.92, 0.95), curb * 0.85);
      float laneL = exp(-abs(abs(rx) - 0.38) * 58.0) * step(0.45, fract(hp.z * 0.65));
      roadCol += vec3(1.0, 0.90, 0.68) * laneL * 0.92;

      vec3 surf = mix(offCol, roadCol, roadMask);
      col = mix(col, surf, fog);
    }
  }

  // Sculpted 3D Perspective Coastal Palm Trees & Directional Sodium Lamps (strictly on landward right bluff — NEVER in ocean water!)
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float pz = fract(ro.z * 0.10 + fi / 6.0);
    float dist = (1.0 - pz) * 9.5 + 0.45;
    vec2 gp = rd.xy * dist - vec2(sin((ro.z + dist) * 0.09) * 0.16, 0.0);
    float fade = exp(-dist * 0.19);
    float fs = 1.0;
    vec2 tp = gp - vec2(fs * 0.90, -0.02);
    // Graceful leaning tapering palm trunk rooted on coastal bluff
    float hN = clamp((tp.y + 0.25) / 0.72, 0.0, 1.0);
    float sway = sin(hN * 2.1 + fi * 1.4) * 0.044;
    float trunkW = mix(0.018, 0.008, hN);
    float trunk = smoothstep(trunkW + 0.003, trunkW - 0.002, abs(tp.x - sway)) * step(-0.25, tp.y) * step(tp.y, 0.48);

    // Organic curved pinnate palm canopy using drooping botanical frond curves (zero radial star pinwheels)
    vec2 crown = tp - vec2(sin(2.1 + fi * 1.4) * 0.044, 0.47);
    float frond = 0.0;
    frond = max(frond, smoothstep(0.004, -0.002, sdArcadePalmFrond(crown, 1.0, 0.22, 0.12)));
    frond = max(frond, smoothstep(0.004, -0.002, sdArcadePalmFrond(crown, -1.0, 0.21, 0.11)));
    frond = max(frond, smoothstep(0.004, -0.002, sdArcadePalmFrond(crown * rot2(0.36), 1.0, 0.19, 0.08)));
    frond = max(frond, smoothstep(0.004, -0.002, sdArcadePalmFrond(crown * rot2(-0.34), -1.0, 0.19, 0.08)));
    frond = max(frond, smoothstep(0.004, -0.002, sdArcadePalmFrond(crown * rot2(-0.42), 1.0, 0.17, 0.14)));
    frond = max(frond, smoothstep(0.004, -0.002, sdArcadePalmFrond(crown * rot2(0.42), -1.0, 0.17, 0.14)));
    frond = max(frond, smoothstep(0.004, -0.002, sdArcadePalmFrond(crown * rot2(0.74), 1.0, 0.14, 0.05)));
    frond = max(frond, smoothstep(0.004, -0.002, sdArcadePalmFrond(crown * rot2(-0.74), -1.0, 0.14, 0.05)));

    float palm = clamp(trunk + frond, 0.0, 1.0);
    // Warm golden sunset rim-light grazing the ocean-facing (left) edge of the palm silhouette
    float rimLight = smoothstep(0.0, 0.16, -crown.x) * frond * 0.55 + smoothstep(0.0, 0.014, -(tp.x - sway)) * trunk * 0.38;
    vec3 palmCol = vec3(0.030, 0.022, 0.052) + vec3(0.92, 0.42, 0.22) * rimLight;
    col = mix(col, palmCol, palm * fade * 0.95);

    // Tapered brushed-steel cantilever highway lamp on right bluff + realistic downward volumetric light cone
    if (mod(fi, 2.0) < 0.5) {
      vec2 lp = gp - vec2(0.66, 0.27);
      float pole = exp(-abs(gp.x - 0.74) * 140.0) * step(-0.25, gp.y) * step(gp.y, 0.27);
      float arm = exp(-abs(gp.y - 0.27) * 140.0) * step(0.66, gp.x) * step(gp.x, 0.74);
      col += vec3(0.16, 0.16, 0.22) * (pole + arm) * fade;
      // Compact glowing refractor lens + downward directional sodium cone (no oversized glowing sphere)
      float lampCore = exp(-length(lp) * 58.0);
      float below = clamp(-lp.y, 0.0, 0.52);
      float coneW = 0.03 + below * 0.44;
      float coneMask = smoothstep(coneW, coneW * 0.12, abs(lp.x)) * smoothstep(0.0, 0.02, -lp.y) * exp(-below * 4.5);
      col += (vec3(1.0, 0.96, 0.86) * lampCore + vec3(1.0, 0.64, 0.28) * coneMask * 0.28) * fade * (0.85 + uBass * 0.35);
    }
  }

  // Bespoke 4K 1986 Testarossa OutRun Cockpit Plate + Momo Wheel, Gated Shifter & OutRun VFD Deck
  vec2 suv = gl_FragCoord.xy / uRes;
  if (uHasPlate > 0.5) {
    vec2 pan = vec2(uCam.x * 0.010, uCam.y * 0.008);
    vec2 puv = plateCoverUv(suv, pan, 1.02);
    vec3 dashCol = samplePlateSharp(puv, 0.24);
    float lum = max(dashCol.r, max(dashCol.g, dashCol.b));
    // Cleanly reveals both upper windshield AND left side window where plate is pitch-black
    float dashMask = clamp(smoothstep(0.022, 0.068, lum) + smoothstep(0.42, 0.36, puv.y), 0.0, 1.0);
    // Warm Miami sunset coral & magenta highlight grazing slatted leather dash & gated chrome shifter
    dashCol = dashCol * vec3(0.96, 0.84, 0.84) + vec3(0.07, 0.028, 0.042) * (0.35 + uBass * 0.45);

    // Glowing vintage orange-red tachometer & speedo needles behind the Momo 3-spoke rim
    vec2 dialL = (puv - vec2(0.376, 0.558)) * vec2(1.777, 1.0);
    vec2 dialR = (puv - vec2(0.468, 0.552)) * vec2(1.777, 1.0);
    float aL = 2.50 - (0.28 + uBass * 0.68) * 3.85;
    float aR = 2.50 - (0.32 + uMid * 0.64) * 3.85;
    vec2 dL = vec2(cos(aL), sin(aL)), dR = vec2(cos(aR), sin(aR));
    float nL = exp(-length(dialL - dL * clamp(dot(dialL, dL), 0.0, 0.036)) * 440.0);
    float nR = exp(-length(dialR - dR * clamp(dot(dialR, dR), 0.0, 0.036)) * 440.0);
    dashCol += vec3(1.0, 0.36, 0.14) * (nL + nR) * 1.35;

    // OutRun 1986 FM 98.1 Recessed VFD Head-Unit Spectrum Display
    vec2 scrMin = vec2(0.764, 0.184);
    vec2 scrMax = vec2(0.864, 0.244);
    if (puv.x > scrMin.x && puv.x < scrMax.x && puv.y > scrMin.y && puv.y < scrMax.y) {
      vec2 duv = (puv - scrMin) / (scrMax - scrMin);
      vec3 scr = vec3(0.014, 0.010, 0.026);
      float edgeVig = smoothstep(0.0, 0.06, duv.x) * smoothstep(1.0, 0.94, duv.x)
                    * smoothstep(0.0, 0.08, duv.y) * smoothstep(1.0, 0.92, duv.y);
      if (duv.x > 0.04 && duv.x < 0.96 && duv.y > 0.08 && duv.y < 0.92) {
        float bIdx = floor(duv.x * 14.0);
        float bCell = fract(duv.x * 14.0);
        float fv = fft(clamp((bIdx + 0.5) / 14.0, 0.04, 0.92));
        float barOn = step(duv.y, 0.08 + fv * 0.78) * step(0.16, bCell) * step(bCell, 0.84) * step(0.22, fract(duv.y * 8.0));
        vec3 rb = mix(vec3(0.15, 0.96, 0.72), mix(vec3(1.0, 0.84, 0.20), vec3(1.0, 0.22, 0.58), duv.y), duv.y);
        scr += rb * barOn * 1.45;
        if (uShowEqLine > 0.5) {
          float wv = 0.82 + wave(duv.x) * (0.06 + uEnergy * 0.10);
          scr += vec3(0.85, 0.98, 1.0) * exp(-abs(duv.y - wv) * 44.0) * 0.9;
        }
      }
      dashCol = mix(dashCol, scr, edgeVig * 0.92);
    }
    col = mix(col, dashCol, dashMask);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.05), 1.0);
}
`,

  icecavern3d: COMMON_HEADER + `
void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 pan = vec2(uCam.x * 0.018 + sin(uTime * 0.12) * 0.004, uCam.y * 0.012);
  vec2 puv = plateCoverUv(suv, pan, 1.04);

  float waterMask = smoothstep(0.36, 0.18, puv.y) * smoothstep(0.14, 0.34, puv.x) * smoothstep(0.86, 0.66, puv.x);
  vec2 ripOff = vec2(sin(puv.y * 88.0 - uFlow * 3.0 + puv.x * 20.0), cos(puv.x * 72.0 + uFlow * 2.2)) * (0.0016 + uBass * 0.0032) * waterMask;

  vec3 bg = uHasPlate > 0.5
    ? samplePlateSharp(clamp(puv + ripOff, vec2(0.002), vec2(0.998)), 0.30)
    : mix(vec3(0.015, 0.065, 0.14), vec3(0.18, 0.54, 0.88), suv.y);
  float cFocus = exp(-dot((suv - vec2(0.50, 0.48)) * vec2(1.4, 1.4), (suv - vec2(0.50, 0.48)) * vec2(1.4, 1.4)));
  vec3 col = bg * mix(1.0, 0.66, cFocus * 0.52);

  // 1. Centerpiece 32-Band Glacial Crystal-Prism Organ Spectrum + Meltwater Mirror Reflection
  if (suv.x > 0.16 && suv.x < 0.84 && suv.y > 0.08 && suv.y < 0.84) {
    float nx = (suv.x - 0.16) / 0.68;
    float bi = floor(nx * 32.0);
    float cell = fract(nx * 32.0);
    float u = (bi + 0.5) / 32.0;
    float fBin = clamp(0.02 + pow(u, 1.18) * 0.88, 0.02, 0.95);
    float amp = fft(fBin);
    float peak = max(amp, max(fft(clamp(fBin - 0.015, 0.01, 0.96)), fft(clamp(fBin + 0.015, 0.01, 0.96))) * 0.95);

    float baseY = 0.28;
    float barH = 0.03 + pow(amp, 0.82) * 0.44;
    float barTop = baseY + barH;
    float capY = baseY + 0.03 + pow(peak, 0.82) * 0.44 + 0.018;
    float colM = smoothstep(0.12, 0.26, cell) * smoothstep(0.88, 0.74, cell);
    float facet = 0.65 + 0.35 * abs(cell * 2.0 - 1.0);
    float inBar = smoothstep(baseY - 0.004, baseY + 0.004, suv.y) * smoothstep(barTop + 0.006, barTop - 0.004, suv.y) * colM;
    float hNorm = clamp((suv.y - baseY) / max(0.01, barH), 0.0, 1.0);
    vec3 iceCol = mix(vec3(0.08, 0.68, 1.0), vec3(0.86, 0.98, 1.0), hNorm * 0.72 + u * 0.18);

    col = mix(col, col * 0.35 + iceCol * facet * (0.78 + amp * 1.15), inBar * 0.85);
    col += vec3(0.88, 0.98, 1.0) * smoothstep(0.007, 0.0018, abs(suv.y - capY)) * colM * (0.95 + amp * 0.7);
    if (suv.y < baseY) {
      float dy = baseY - suv.y;
      float refM = smoothstep(barH * 0.92, 0.0, dy) * colM;
      col += iceCol * refM * exp(-dy * 10.0) * (0.38 + amp * 0.72);
    }
  }

  // 2. Suspended Cryo-Resonance Radial Waveform Halo in the cavern skylight
  vec2 hP = (suv - vec2(0.50, 0.56)) * vec2(uRes.x / max(1.0, uRes.y), 1.0);
  float hR = length(hP);
  float hAng = atan(hP.y, hP.x);
  float wRing = 0.17 + uBass * 0.03 + wave(fract((hAng + 3.14159) / 6.28318)) * 0.038;
  col += vec3(0.58, 0.96, 1.0) * (exp(-abs(hR - wRing) * 145.0) * 1.15 + exp(-abs(hR - wRing) * 26.0) * 0.25);

  if (uShowEqLine > 0.5) {
    float wx = clamp((suv.x - 0.14) / 0.72, 0.01, 0.99);
    float ly = 0.28 + wave(wx) * (0.045 + uEnergy * 0.03);
    float mx = smoothstep(0.12, 0.18, suv.x) * smoothstep(0.88, 0.82, suv.x);
    col += vec3(0.62, 0.96, 1.0) * exp(-abs(suv.y - ly) * 190.0) * mx;
  }

  gl_FragColor = vec4(acesToneMap(col * 1.05), 1.0);
}
`,

  dyson3d: COMMON_HEADER + `
void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 pan = vec2(uCam.x * 0.018 + sin(uTime * 0.11) * 0.004, uCam.y * 0.012);
  vec2 puv = plateCoverUv(suv, pan, 1.04);

  vec2 dStar = (suv - vec2(0.50, 0.50)) * vec2(uRes.x / max(1.0, uRes.y), 1.0);
  float rStar = length(dStar);
  float ang = atan(dStar.y, dStar.x);

  float coreMask = smoothstep(0.28, 0.12, rStar);
  vec2 heatOff = vec2(sin(ang * 7.0 + uFlow * 1.8 + rStar * 22.0), cos(ang * 5.0 - uFlow * 1.4 + rStar * 18.0)) * (0.0012 + uBass * 0.0024) * coreMask;

  vec3 col = uHasPlate > 0.5
    ? samplePlateSharp(clamp(puv + heatOff, vec2(0.002), vec2(0.998)), 0.30)
    : vec3(0.01, 0.012, 0.025);

  // 1. Centerpiece 64-Band 360-Degree Orbital Dyson Solar-Collector Spectrum Halo around the blazing star
  float aNorm = fract((ang + 3.14159265) / 6.2831853 + uFlow * 0.018);
  float tIdx = floor(aNorm * 64.0);
  float tLoc = fract(aNorm * 64.0);
  float symFreq = abs(tIdx / 32.0 - 1.0);
  float fBin = clamp(0.02 + pow(symFreq, 1.15) * 0.88, 0.02, 0.95);
  float amp = fft(fBin);
  float peak = max(amp, max(fft(clamp(fBin - 0.016, 0.01, 0.96)), fft(clamp(fBin + 0.016, 0.01, 0.96))) * 0.95);

  float innerR = 0.21 + uBass * 0.025;
  float vaneLen = 0.025 + pow(amp, 0.82) * 0.23;
  float peakR = innerR + 0.025 + pow(peak, 0.82) * 0.23 + 0.016;
  float vaneM = smoothstep(0.16, 0.30, tLoc) * smoothstep(0.84, 0.70, tLoc)
    * smoothstep(innerR - 0.004, innerR + 0.004, rStar)
    * smoothstep(innerR + vaneLen + 0.006, innerR + vaneLen - 0.003, rStar);
  float peakCap = smoothstep(0.16, 0.30, tLoc) * smoothstep(0.84, 0.70, tLoc) * smoothstep(0.006, 0.0015, abs(rStar - peakR));

  vec3 vaneCol = mix(vec3(1.0, 0.68, 0.22), vec3(0.24, 0.90, 1.0), symFreq * 0.75 + clamp((rStar - innerR) / 0.24, 0.0, 1.0) * 0.35);
  col += vaneCol * vaneM * (0.85 + amp * 1.35);
  col += vec3(1.0, 0.96, 0.82) * peakCap * (0.95 + amp * 0.80);

  // 2. Live 360-Degree Plasma Containment Oscilloscope Ring & Structural Orbitals
  float waveR = innerR - 0.022 + wave(aNorm) * (0.036 + uEnergy * 0.028);
  col += vec3(0.45, 0.96, 1.0) * (exp(-abs(rStar - waveR) * 165.0) * 1.2 + exp(-abs(rStar - waveR) * 28.0) * 0.28);
  col += vec3(1.0, 0.84, 0.44) * exp(-abs(rStar - innerR) * 145.0) * (0.55 + uBass * 0.75);

  // 3. Inclined Dyson Megastructure Energy Relay Pulses
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    vec2 rp = rot2(-0.34 + fk * 0.58) * dStar;
    float eDist = length(vec2(rp.x, rp.y * (2.6 - fk * 0.35)));
    float ringR = 0.36 + fk * 0.13;
    float onRing = exp(-abs(eDist - ringR) * 72.0);
    float rAng = atan(rp.y * (2.6 - fk * 0.35), rp.x);
    float bv = fft(clamp(0.10 + fk * 0.28 + fract(rAng / 6.28318) * 0.25, 0.04, 0.94));
    vec3 beamC = mix(vec3(0.22, 0.86, 1.0), vec3(1.0, 0.76, 0.28), fk * 0.48);
    col += beamC * onRing * (0.20 + bv * 1.15);
  }

  if (uShowEqLine > 0.5) {
    float eq = fft(clamp(suv.x, 0.03, 0.97));
    float ly = 0.12 + eq * 0.09;
    col += vec3(1.0, 0.82, 0.38) * exp(-abs(suv.y - ly) * 175.0) * (0.30 + eq * 0.65);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.04), 1.0);
}
`,

  lotuspond3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + vec2(uCam.x * 0.18, -uCam.y * 0.10);
  float horY = -0.04;

  // Moonlit Spirit Sky + Layered Misty Mountains + Aurora Ribbon
  float skyU = clamp((p.y - horY) * 1.8, 0.0, 1.0);
  vec3 sky = mix(vec3(0.045, 0.13, 0.22), vec3(0.010, 0.020, 0.058), skyU);
  sky += starField(p * 1.4) * smoothstep(0.12, 0.65, skyU) * 0.72;

  // Full Harvest Moon
  vec2 moonP = p - vec2(0.0, 0.24);
  float moonD = length(moonP);
  float moon = smoothstep(0.102, 0.094, moonD);
  float craters = fbm(moonP * 28.0) * 0.14;
  sky += vec3(1.0, 0.94, 0.80) * moon * (0.9 + craters) + vec3(0.85, 0.72, 0.45) * exp(-moonD * 7.5) * (0.35 + uMid * 0.35);

  // Shimmering Emerald-Violet Spirit Aurora
  float aur = exp(-abs(p.y - (0.30 + sin(p.x * 3.5 + uTime * 0.4) * 0.05)) * 10.0);
  sky += mix(vec3(0.16, 0.92, 0.68), vec3(0.56, 0.38, 1.0), clamp(p.x + 0.5, 0.0, 1.0)) * aur * (0.28 + uHigh * 0.55);

  // Distant Layered Mountain Silhouettes Along Horizon
  float mtnH = horY + 0.045 + 0.035 * sin(p.x * 4.2 + 0.6) + 0.018 * cos(p.x * 9.5);
  if (p.y > horY && p.y < mtnH) {
    sky = mix(sky, vec3(0.02, 0.045, 0.075), 0.85);
  }
  vec3 col = sky;

  // Organic Weeping Willow Trunks + Hanging Bioluminescent Tendrils
  for (int t = 0; t < 4; t++) {
    float ft = float(t);
    float side = mod(ft, 2.0) == 0.0 ? -1.0 : 1.0;
    float tx = side * (0.50 + floor(ft * 0.5) * 0.22);
    float trunk = exp(-abs(p.x - (tx + sin(p.y * 3.5 + ft) * 0.03)) * 55.0) * step(horY - 0.02, p.y);
    col = mix(col, vec3(0.012, 0.020, 0.035), clamp(trunk, 0.0, 1.0));
    // Hanging glowing willow vines
    float vineX = fract((p.x - tx) * 14.0);
    float vine = exp(-abs(vineX - 0.5) * 16.0) * step(abs(p.x - tx), 0.16) * smoothstep(0.04, 0.42, p.y);
    col += vec3(0.22, 0.92, 0.68) * vine * (0.24 + uHigh * 0.45);
  }

  // Distant Torii Gate Silhouette
  if (p.y > horY && p.y < horY + 0.13) {
    float pillars = step(abs(abs(p.x) - 0.055), 0.007) * step(p.y, horY + 0.11);
    float lintel1 = step(abs(p.y - (horY + 0.11)), 0.007) * step(abs(p.x), 0.085);
    float lintel2 = step(abs(p.y - (horY + 0.085)), 0.005) * step(abs(p.x), 0.068);
    col = mix(col, vec3(0.035, 0.02, 0.025), clamp(pillars + lintel1 + lintel2, 0.0, 1.0));
  }

  // Mirror Forest River + Detailed 3D-Framed Floating Paper Lanterns + Water Reflections
  if (p.y < horY) {
    float depth = max(0.008, horY - p.y);
    float z = 0.32 / depth;
    float rip = sin(z * 3.5 - uTime * 2.6 + p.x * 8.0) * (0.008 + uBass * 0.024);
    vec3 wCol = mix(vec3(0.035, 0.11, 0.20), vec3(0.008, 0.018, 0.045), clamp(depth * 2.4, 0.0, 1.0)) * 0.85;
    wCol += vec3(1.0, 0.86, 0.55) * exp(-abs(p.x + rip * 2.4) * 9.0) * exp(-depth * 3.0) * (0.45 + uBass * 0.45);

    for (int l = 0; l < 7; l++) {
      float fl = float(l);
      float lz = fract(fl / 7.0 + uTime * 0.042);
      float ly = horY - 0.035 - lz * lz * 0.36;
      float lx = sin(fl * 2.4 + uTime * 0.25) * (0.14 + lz * 0.42);
      float lSz = 0.010 + lz * 0.028;
      float band = fft(clamp(fl / 7.0, 0.05, 0.88));
      vec2 dL = p - vec2(lx, ly);

      // Soft warm rice-paper lantern glow + dark cedar wooden frame ribs + water reflection below
      float inLantern = smoothstep(lSz * 0.72, lSz * 0.62, abs(dL.x)) * smoothstep(lSz, lSz * 0.88, abs(dL.y));
      float frame = step(lSz * 0.62, abs(dL.x)) * step(abs(dL.x), lSz * 0.74) * step(abs(dL.y), lSz * 1.05);
      float cap = step(abs(dL.x), lSz * 0.86) * step(lSz * 0.88, abs(dL.y)) * step(abs(dL.y), lSz * 1.06);
      float innerFlame = exp(-length(dL - vec2(0.0, -lSz * 0.15)) / max(0.004, lSz * 0.65));
      vec3 lCol = mix(vec3(0.95, 0.42, 0.10), vec3(1.0, 0.94, 0.68), innerFlame);
      wCol = mix(wCol, lCol, inLantern * 0.92);
      wCol = mix(wCol, vec3(0.14, 0.07, 0.04), clamp(frame + cap, 0.0, 1.0) * 0.88);
      float halo = exp(-length(dL) / max(0.008, lSz * 2.6));
      wCol += vec3(1.0, 0.56, 0.16) * halo * (0.35 + band * 0.75);
      // Shimmering water reflection directly below each lantern
      vec2 rL = p - vec2(lx + rip * 1.5, ly - lSz * 2.1);
      wCol += vec3(1.0, 0.58, 0.18) * exp(-abs(rL.x) / max(0.006, lSz * 0.8)) * exp(-abs(rL.y) / max(0.01, lSz * 1.6)) * 0.35;
    }
    col = wCol;
  }

  for (int f = 0; f < 14; f++) {
    float ff = float(f);
    vec2 fp = vec2(sin(ff * 3.7 + uTime * (0.35 + mod(ff, 3.0) * 0.1)) * 0.68, 0.04 + cos(ff * 2.3 + uTime * 0.45) * 0.30);
    float fv = fft(clamp(ff / 14.0, 0.04, 0.92));
    float glow = exp(-length(p - fp) * (58.0 - fv * 22.0));
    col += mix(vec3(0.45, 1.0, 0.68), vec3(1.0, 0.88, 0.38), mod(ff, 2.0)) * glow * (0.35 + fv * 1.1);
  }

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  organhall3d: COMMON_HEADER + `
void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 pan = vec2(uCam.x * 0.016 + sin(uTime * 0.10) * 0.004, uCam.y * 0.011);
  vec2 puv = plateCoverUv(suv, pan, 1.04);

  vec3 bg = uHasPlate > 0.5
    ? samplePlateSharp(puv, 0.28)
    : mix(vec3(0.02, 0.015, 0.02), vec3(0.07, 0.045, 0.03), suv.y);
  float cDim = exp(-dot((suv - vec2(0.50, 0.52)) * vec2(1.4, 1.3), (suv - vec2(0.50, 0.52)) * vec2(1.4, 1.3)));
  vec3 col = bg * mix(1.0, 0.66, cDim * 0.55);

  // 1. Centerpiece 36-Rank True Height-Driven Cathedral Pipe-Organ Acoustic Spectrum + Marble Nave Reflections
  if (suv.x > 0.14 && suv.x < 0.86 && suv.y > 0.08 && suv.y < 0.92) {
    float nx = (suv.x - 0.14) / 0.72;
    float pIdx = floor(nx * 36.0);
    float cell = fract(nx * 36.0);
    float sym = abs((pIdx + 0.5) / 36.0 - 0.5) * 2.0; // Cathedral V-rank symmetry (tall sub-bass center/flanks)
    float fBin = clamp(0.03 + pow(1.0 - sym * 0.86, 1.12) * 0.86, 0.02, 0.94);
    float amp = fft(fBin);
    float peak = max(amp, max(fft(clamp(fBin - 0.015, 0.01, 0.96)), fft(clamp(fBin + 0.015, 0.01, 0.96))) * 0.95);

    float baseY = 0.28;
    float barH = 0.035 + pow(amp, 0.82) * 0.52;
    float barTop = baseY + barH;
    float capY = baseY + 0.035 + pow(peak, 0.82) * 0.52 + 0.018;
    float pipeM = smoothstep(0.14, 0.28, cell) * smoothstep(0.86, 0.72, cell);
    float cylShade = 0.55 + 0.45 * sin(cell * 3.14159);
    float inPipe = smoothstep(baseY - 0.004, baseY + 0.004, suv.y) * smoothstep(barTop + 0.006, barTop - 0.004, suv.y) * pipeM;
    float hNorm = clamp((suv.y - baseY) / max(0.01, barH), 0.0, 1.0);
    vec3 pipeCol = mix(vec3(0.95, 0.58, 0.18), vec3(1.0, 0.94, 0.68), hNorm * 0.75 + amp * 0.25);

    col = mix(col, col * 0.40 + pipeCol * cylShade * (0.72 + amp * 1.15), inPipe * 0.84);
    col += vec3(1.0, 0.96, 0.78) * smoothstep(0.007, 0.0018, abs(suv.y - capY)) * pipeM * (0.95 + amp * 0.75);
    // Warm golden reflection down the polished marble cathedral nave
    if (suv.y < baseY) {
      float dy = baseY - suv.y;
      float refM = smoothstep(barH * 0.82, 0.0, dy) * pipeM;
      col += pipeCol * refM * exp(-dy * 9.5) * (0.34 + amp * 0.65);
    }
  }

  // Clerestory shafts + live nave waveform arc
  float shaftL = exp(-abs((puv.x - 0.30) - (puv.y - 0.50) * 0.38) * 10.5) * smoothstep(0.10, 0.86, puv.y);
  float shaftR = exp(-abs((puv.x - 0.70) + (puv.y - 0.50) * 0.38) * 10.5) * smoothstep(0.10, 0.86, puv.y);
  col += vec3(1.0, 0.82, 0.46) * (shaftL + shaftR) * (0.06 + uBass * 0.14);

  if (uShowEqLine > 0.5) {
    float wx = clamp((suv.x - 0.14) / 0.72, 0.01, 0.99);
    float ly = 0.28 + wave(wx) * (0.048 + uEnergy * 0.036);
    float mx = smoothstep(0.12, 0.18, suv.x) * smoothstep(0.88, 0.82, suv.x);
    col += vec3(1.0, 0.92, 0.62) * (exp(-abs(suv.y - ly) * 195.0) * 1.15 + exp(-abs(suv.y - ly) * 34.0) * 0.25) * mx;
  }

  gl_FragColor = vec4(acesToneMap(col * 1.04), 1.0);
}
`,

  skunkmach3d: COMMON_HEADER + `
void main() {
  float px = 1.6 / min(uRes.x, uRes.y);
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float bank = uCam.x * 0.30 + sin(uTime * 0.36) * 0.08;
  vec2 p = rot2(bank * 0.28) * (uv + vec2(uCam.x * 0.12, -uCam.y * 0.08));

  // 1. Stratospheric 65,000 ft Sky + Earth Limb + Cloud Sea
  float sy = clamp((p.y + 0.12) * 1.5, 0.0, 1.0);
  vec3 col = mix(vec3(0.05, 0.22, 0.54), vec3(0.006, 0.010, 0.032), pow(sy, 0.72));
  col += starField(p * 1.6) * smoothstep(0.24, 0.84, sy) * 0.85;
  float horY = -0.14 - p.x * p.x * 0.16;
  col += vec3(0.26, 0.68, 1.0) * exp(-abs(p.y - horY) * 26.0) * 0.82;
  if (p.y < horY) {
    float depth = max(0.022, horY - p.y);
    vec2 clP = vec2(p.x / depth * 0.42, 0.55 / depth + uFlow * 2.1);
    float cl = fbm(clP * 1.45);
    col = mix(col, mix(vec3(0.02, 0.06, 0.14), vec3(0.24, 0.48, 0.76), cl) * exp(-depth * 0.52), smoothstep(0.0, 0.055, horY - p.y));
  }

  // 2. Chase-Cam F-22A Raptor Diamond-Delta Silhouette + FFT-Driven Wingtip Vortices & Afterburners
  vec2 jP = p - vec2(0.0, 0.02 + sin(uTime * 1.5) * 0.008);
  float ax = abs(jP.x);
  float mainWingLead = 0.14 - ax * 0.56;
  float mainWingTrail = -0.055 + ax * 0.14;
  float mainWing = (1.0 - smoothstep(mainWingLead - px, mainWingLead + px, jP.y))
                 * smoothstep(mainWingTrail - px, mainWingTrail + px, jP.y)
                 * (1.0 - smoothstep(0.41 - px, 0.41 + px, ax));
  float stabLead = -0.05 - max(0.0, ax - 0.08) * 0.55;
  float stabTrail = -0.125 + max(0.0, ax - 0.08) * 0.12;
  float stabs = (1.0 - smoothstep(stabLead - px, stabLead + px, jP.y))
              * smoothstep(stabTrail - px, stabTrail + px, jP.y)
              * (1.0 - smoothstep(0.21 - px, 0.21 + px, ax)) * smoothstep(0.07, 0.09, ax);
  float fuseW = 0.095 * smoothstep(0.26, 0.02, jP.y) + 0.015;
  float fuselage = (1.0 - smoothstep(fuseW - px, fuseW + px, ax))
                 * smoothstep(-0.115 - px, -0.115 + px, jP.y)
                 * (1.0 - smoothstep(0.24 - px, 0.24 + px, jP.y));
  float tailCenter = 0.088 + max(0.0, jP.y + 0.09) * 0.58;
  float tails = (1.0 - smoothstep(0.014 - px, 0.014 + px, abs(ax - tailCenter)))
              * smoothstep(-0.10 - px, -0.10 + px, jP.y)
              * (1.0 - smoothstep(0.085 - px, 0.085 + px, jP.y));

  float jetMask = clamp(mainWing + stabs + fuselage + tails, 0.0, 1.0);
  if (jetMask > 0.001) {
    float camo = smoothstep(0.42, 0.62, fbm(jP * 14.0 + vec2(1.4, -0.8)));
    vec3 ramCol = mix(vec3(0.065, 0.080, 0.105), vec3(0.145, 0.175, 0.220), camo);
    ramCol += vec3(0.16, 0.26, 0.42) * smoothstep(-0.10, 0.16, jP.y) * 0.65;
    float edgeHighlight = exp(-abs(jP.y - mainWingLead) * 180.0) * step(ax, 0.41) + exp(-abs(ax - tailCenter) * 160.0) * tails;
    ramCol += vec3(0.36, 0.62, 0.92) * edgeHighlight * (0.42 + uHigh * 0.65);
    float canopy = smoothstep(0.024, 0.016, length(vec2(jP.x * 1.6, (jP.y - 0.12) * 0.58)));
    ramCol = mix(ramCol, vec3(0.68, 0.52, 0.22) + vec3(0.35, 0.45, 0.65) * smoothstep(0.08, 0.16, jP.y), canopy * 0.85);
    col = mix(col, ramCol, jetMask);
  }

  // Twin F119 Afterburner Plumes with FFT-modulated Mach shock diamonds
  for (int e = -1; e <= 1; e += 2) {
    vec2 eP = jP - vec2(float(e) * 0.048, -0.118);
    float nozBox = step(abs(eP.x), 0.028) * step(abs(eP.y - 0.006), 0.012);
    col = mix(col, vec3(0.04, 0.04, 0.055), nozBox);
    if (eP.y < 0.015) {
      float down = max(0.0, -eP.y);
      float fPlume = fft(clamp(down * 2.2, 0.03, 0.92));
      float plumeLen = 0.18 + uBass * 0.22 + fPlume * 0.18;
      float width = max(0.008, 0.028 * (1.0 - down / (plumeLen * 1.45)));
      float jetCore = exp(-abs(eP.x) / width) * exp(-down / plumeLen);
      float diamond = pow(max(0.0, cos(down * 68.0 - uFlow * 12.0)), 6.0) * exp(-abs(eP.x) / (width * 0.72)) * exp(-down / (plumeLen * 0.85));
      col += mix(vec3(0.22, 0.72, 1.0), vec3(1.0, 0.66, 0.20), jetCore) * jetCore * (1.15 + uEnergy * 1.1);
      col += vec3(1.0, 0.96, 0.84) * diamond * (0.55 + fPlume * 1.15);
    }
  }

  // 3. Centerpiece Tactical HUD: 32-Band Green-Phosphor Acoustic Spectrum + Wing-Span Mach Oscilloscope
  if (suv.x > 0.14 && suv.x < 0.86 && suv.y > 0.08 && suv.y < 0.42) {
    float nx = (suv.x - 0.14) / 0.72;
    float bi = floor(nx * 32.0);
    float cell = fract(nx * 32.0);
    float u = (bi + 0.5) / 32.0;
    float amp = fft(clamp(0.02 + pow(u, 1.18) * 0.88, 0.02, 0.95));
    float baseY = 0.11;
    float barTop = baseY + 0.015 + pow(amp, 0.82) * 0.24;
    float colM = smoothstep(0.14, 0.28, cell) * smoothstep(0.86, 0.72, cell);
    float seg = smoothstep(0.18, 0.34, fract((suv.y - baseY) * 48.0));
    float inBar = smoothstep(baseY - 0.003, baseY + 0.003, suv.y) * smoothstep(barTop + 0.004, barTop - 0.003, suv.y) * colM;
    vec3 hudCol = mix(vec3(0.08, 0.96, 0.54), vec3(0.25, 0.92, 1.0), u);
    col += hudCol * inBar * (0.50 + 0.50 * seg) * (0.75 + amp * 1.15);
  }

  // Tactical HUD Targeting Reticle + Live Supersonic Pressure Waveform Ring
  float rHud = length(uv - vec2(0.0, 0.02));
  float aHud = atan(uv.y - 0.02, uv.x);
  float wHud = 0.34 + wave(fract((aHud + 3.14159) / 6.28318)) * (0.032 + uEnergy * 0.024);
  float hudArc = step(0.35, abs(cos(aHud))) * exp(-abs(rHud - 0.34) * 185.0);
  col += vec3(0.12, 0.98, 0.56) * (hudArc * 0.65 + exp(-abs(rHud - wHud) * 175.0) * 0.85);

  if (uShowEqLine > 0.5) {
    float wx = clamp((suv.x - 0.12) / 0.76, 0.01, 0.99);
    float ly = 0.11 + wave(wx) * (0.042 + uEnergy * 0.028);
    col += vec3(0.25, 1.0, 0.72) * exp(-abs(suv.y - ly) * 195.0) * smoothstep(0.10, 0.16, suv.x) * smoothstep(0.90, 0.84, suv.x);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  stealthhangar3d: COMMON_HEADER + `
void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 pan = vec2(uCam.x * 0.018 + sin(uTime * 0.11) * 0.004, uCam.y * 0.011);
  vec2 puv = plateCoverUv(suv, pan, 1.04);

  vec3 bg = uHasPlate > 0.5 ? samplePlateSharp(puv, 0.28) : vec3(0.014, 0.020, 0.028);
  vec3 col = bg * 0.82;

  // 1. Centerpiece 32-Band PIV Laser-Sheet Wind-Tunnel Spectrum Array + Wet Epoxy Floor Reflections
  if (suv.x > 0.12 && suv.x < 0.88 && suv.y > 0.06 && suv.y < 0.82) {
    float nx = (suv.x - 0.12) / 0.76;
    float bi = floor(nx * 32.0);
    float cell = fract(nx * 32.0);
    float u = (bi + 0.5) / 32.0;
    float fBin = clamp(0.02 + pow(u, 1.18) * 0.88, 0.02, 0.95);
    float amp = fft(fBin);
    float peak = max(amp, max(fft(clamp(fBin - 0.015, 0.01, 0.96)), fft(clamp(fBin + 0.015, 0.01, 0.96))) * 0.95);

    float baseY = 0.26;
    float barH = 0.025 + pow(amp, 0.82) * 0.42;
    float barTop = baseY + barH;
    float capY = baseY + 0.025 + pow(peak, 0.82) * 0.42 + 0.016;
    float colM = smoothstep(0.14, 0.28, cell) * smoothstep(0.86, 0.72, cell);
    float seg = smoothstep(0.16, 0.30, fract((suv.y - baseY) * 46.0));
    float inBar = smoothstep(baseY - 0.003, baseY + 0.004, suv.y) * smoothstep(barTop + 0.005, barTop - 0.003, suv.y) * colM;
    vec3 barCol = mix(vec3(0.06, 0.98, 0.80), vec3(0.22, 0.68, 1.0), u);

    col += barCol * inBar * (0.48 + 0.52 * seg) * (0.78 + amp * 1.25);
    col += vec3(0.86, 1.0, 0.98) * smoothstep(0.006, 0.0015, abs(suv.y - capY)) * colM * (0.95 + amp * 0.75);
    if (suv.y < baseY) {
      float dy = baseY - suv.y;
      float refM = smoothstep(barH * 0.88, 0.0, dy) * colM;
      col += barCol * refM * exp(-dy * 9.5) * (0.38 + amp * 0.70);
    }
  }

  // 2. 16 Live Laminar PIV Wind-Tunnel Streamlines Arching Through Test Section
  float cx = puv.x - 0.50;
  for (int l = 0; l < 16; l++) {
    float fl = float(l);
    float u = fl / 15.0;
    float fv = fft(clamp(u, 0.03, 0.95));
    float yBase = 0.34 + u * 0.36;
    float arch = exp(-cx * cx * 20.0) * (0.04 + fv * 0.13) * (0.4 + 0.6 * sin(u * 3.14159));
    float wake = smoothstep(0.06, 0.42, cx) * sin(cx * 22.0 - uFlow * 5.0 + fl * 0.85) * (0.006 + fv * 0.020);
    float line = exp(-abs(puv.y - (yBase + arch + wake)) * 220.0) * smoothstep(0.04, 0.16, puv.x) * smoothstep(0.96, 0.84, puv.x);
    col += mix(vec3(0.10, 0.96, 0.82), vec3(0.24, 0.66, 1.0), u) * line * (0.22 + fv * 0.95);
  }

  if (uShowEqLine > 0.5) {
    float wx = clamp((suv.x - 0.10) / 0.80, 0.01, 0.99);
    float ly = 0.26 + wave(wx) * (0.048 + uEnergy * 0.036);
    col += vec3(0.45, 0.98, 1.0) * exp(-abs(suv.y - ly) * 195.0) * smoothstep(0.08, 0.14, suv.x) * smoothstep(0.92, 0.86, suv.x);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.05), 1.0);
}
`,

  tokyorain3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uCam.x * 0.28 + sin(uTime * 0.24) * 0.08;
  vec3 ro = vec3(yaw * 0.35, 0.56, uFlow * 2.45);
  vec3 rd = normalize(vec3(uv.x + yaw * 0.16, uv.y - uCam.y * 0.14 + 0.02, 1.18));

  vec3 col = mix(vec3(0.035, 0.020, 0.068), vec3(0.006, 0.008, 0.022), clamp(rd.y * 2.2, 0.0, 1.0));

  if (rd.y < -0.004) {
    float tR = -ro.y / rd.y;
    if (tR > 0.0 && tR < 52.0) {
      vec3 hp = ro + rd * tR;
      float bend = sin(hp.z * 0.08) * 1.1;
      float rx = hp.x - bend;
      float fog = exp(-tR * 0.062) * smoothstep(0.004, 0.035, -rd.y);
      float wet = smoothstep(0.25, 0.78, fbm(vec2(rx * 2.4, hp.z * 0.7)));
      vec3 road = vec3(0.012, 0.016, 0.028) + vec3(0.018, 0.032, 0.055) * wet;
      float lane = smoothstep(0.40, 0.52, fract(hp.z * 0.55)) * exp(-abs(rx) * 42.0);
      road += vec3(0.95, 0.98, 1.0) * lane * 0.85;
      float reflL = exp(-abs(rx + 0.65) * 3.2) * (0.4 + wet * 0.9);
      float reflR = exp(-abs(rx - 0.65) * 3.2) * (0.4 + wet * 0.9);
      road += vec3(0.14, 0.88, 1.0) * reflL * (0.6 + uMid * 0.7);
      road += vec3(1.0, 0.18, 0.56) * reflR * (0.6 + uBass * 0.7);
      col = mix(col, road, fog);
    }
  }

  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float pz = fract(ro.z * 0.10 + fi / 8.0);
    float dist = (1.0 - pz) * 9.0 + 0.4;
    vec2 bp = rd.xy * dist - vec2(sin((ro.z + dist) * 0.08) * 0.14, 0.0);
    float fade = exp(-dist * 0.22);
    for (int s = -1; s <= 1; s += 2) {
      float fs = float(s);
      float bx = bp.x - fs * (0.95 + 0.18 * mod(fi, 2.0));
      float inBldg = step(abs(bx), 0.22) * step(-0.35, bp.y) * step(bp.y, 0.72 + 0.18 * sin(fi * 2.3));
      if (inBldg > 0.5) {
        float win = step(0.45, fract(bp.x * 24.0)) * step(0.45, fract(bp.y * 22.0));
        float fv = fft(clamp(fi / 8.0, 0.04, 0.92));
        vec3 nCol = fs < 0.0 ? vec3(0.14, 0.88, 1.0) : vec3(1.0, 0.22, 0.58);
        col = mix(col, vec3(0.015, 0.018, 0.030) + nCol * win * (0.45 + fv * 1.15), fade * 0.92);
      }
    }
  }

  vec2 rainUv = vec2(uv.x * 28.0 + uv.y * 4.5, uv.y * 10.0 + uFlow * 4.6);
  vec2 rCell = floor(rainUv);
  vec2 rf = fract(rainUv) - 0.5;
  float rRnd = hash(rCell);
  float streak = exp(-abs(rf.x) * 24.0) * step(0.84, rRnd);
  col += vec3(0.42, 0.86, 1.0) * streak * (0.28 + uHigh * 0.45);

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  abyssal3d: COMMON_HEADER + `
float abyssalMap(vec3 p) {
  // Deep-ocean volcanic basalt seabed with flanking canyon spires & hydrothermal ridges
  float canyon = smoothstep(0.55, 2.3, abs(p.x)) * 1.45;
  float basalt = ridged3(vec3(p.x * 0.72, p.y * 0.45, p.z * 0.62)) * 0.68
               + fbm(p.xz * 1.4) * 0.28;
  float hFloor = -0.82 + canyon + basalt * (0.48 + canyon * 0.42);
  // Volcanic mineral chimneys rising from the canyon floor
  vec2 cId = floor(vec2(p.x * 0.7, p.z * 0.45));
  vec2 cFr = fract(vec2(p.x * 0.7, p.z * 0.45)) - 0.5;
  float seed = hash(cId + vec2(3.7, 9.1));
  float chimR = 0.08 + seed * 0.11;
  float chimH = -0.78 + seed * 0.52 * step(0.58, seed) * step(abs(p.x), 1.4);
  float dChim = max(length(cFr * vec2(1.42, 2.22)) - chimR, p.y - chimH);
  return min(p.y - hFloor, dChim);
}

vec3 abyssalNormal(vec3 p) {
  vec2 e = vec2(0.012, 0.0);
  return normalize(vec3(
    abyssalMap(p + e.xyy) - abyssalMap(p - e.xyy),
    abyssalMap(p + e.yxy) - abyssalMap(p - e.yxy),
    abyssalMap(p + e.yyx) - abyssalMap(p - e.yyx)
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(sin(uTime * 0.18) * 0.35 + uCam.x * 0.65, 0.12 + uCam.y * 0.35, uFlow * 0.75);
  vec3 rd = normalize(vec3(uv, 1.35));
  rd.xz *= rot2(uCam.x * 0.32 + sin(uTime * 0.15) * 0.08);
  rd.yz *= rot2(-0.12 - uCam.y * 0.24);

  // Deep bathyal water gradient + volumetric submersible floodlight cone
  vec3 waterFog = mix(vec3(0.002, 0.010, 0.024), vec3(0.006, 0.032, 0.062), smoothstep(-0.4, 0.6, rd.y));
  vec3 col = waterFog;

  float t = 0.25;
  bool hit = false;
  for (int i = 0; i < 56; i++) {
    vec3 p = ro + rd * t;
    float d = abyssalMap(p);
    if (d < 0.006) { hit = true; break; }
    if (t > 12.0) break;
    t += max(d * 0.52, 0.022);
  }

  vec3 spotDir = normalize(vec3(uCam.x * 0.25, -0.22, 1.0));
  if (hit) {
    vec3 hp = ro + rd * t;
    vec3 n = abyssalNormal(hp);
    vec3 toCam = normalize(ro - hp);
    float spot = pow(max(dot(normalize(hp - ro), spotDir), 0.0), 7.5);
    float diff = max(dot(n, toCam), 0.0);
    float rim = pow(1.0 - max(dot(n, toCam), 0.0), 3.0);

    // Incandescent tectonic magma fissures glowing inside deep basalt cracks
    float crack = smoothstep(0.60, 0.86, ridged3(hp * 1.9 + vec3(0.0, uTime * 0.05, 0.0)))
                * smoothstep(-0.25, -0.78, hp.y);
    float specFloor = fft(clamp(abs(hp.x) * 0.35 + 0.05, 0.02, 0.94));
    // Expanding 3D acoustic sonar wave sweeping across the seabed
    float sonarR = fract(uTime * 0.24) * 9.5;
    float sonar = exp(-abs(length(hp.xz - ro.xz) - sonarR) * 6.5) * (1.0 - sonarR / 9.5);

    vec3 rock = vec3(0.016, 0.032, 0.048) * (0.35 + diff * spot * 3.8);
    rock += vec3(0.08, 0.42, 0.56) * rim * spot * 0.65;
    rock += vec3(1.0, 0.30, 0.05) * crack * (1.2 + uBass * 1.8 + specFloor * 1.1);
    rock += vec3(0.18, 0.96, 1.0) * sonar * (0.9 + uBass * 1.1);

    float fog = exp(-t * 0.24);
    col = mix(waterFog, rock, fog);
  }

  // Volumetric submersible headlight beam scatter in abyssal water
  float beamAlign = pow(max(dot(rd, spotDir), 0.0), 12.0);
  float beamNoise = 0.65 + 0.35 * fbm(vec2(rd.x * 8.0, rd.y * 8.0 - uTime * 0.25));
  col += vec3(0.08, 0.44, 0.60) * beamAlign * beamNoise * (0.28 + uEnergy * 0.32);

  // 3D Floating Bioluminescent Deep-Sea Jellyfish with translucent Fresnel bells & flowing tentacles
  for (int j = 0; j < 5; j++) {
    float fj = float(j);
    float fv = fft(clamp(0.08 + fj * 0.18, 0.02, 0.94));
    vec3 jc = vec3(
      sin(fj * 2.4 + uTime * 0.22) * 1.15,
      -0.02 + cos(fj * 1.7 + uTime * 0.32) * 0.38,
      ro.z + 2.2 + mod(fj * 1.45 - uFlow * 0.15, 5.2)
    );
    vec3 toJ = jc - ro;
    float proj = dot(toJ, rd);
    if (proj > 0.4 && proj < (hit ? t : 12.0)) {
      vec3 nearP = ro + rd * proj - jc;
      float pulse = sin(uTime * 2.4 + fj * 1.3) * (0.14 + uBass * 0.16);
      vec3 bq = vec3(nearP.x * (1.0 - pulse), (nearP.y - 0.04) * (1.45 + pulse), nearP.z);
      float jR = 0.16 + mod(fj, 3.0) * 0.04 + fv * 0.04;
      float bd = length(bq);
      vec3 jCol = mix(vec3(0.10, 0.94, 0.92), vec3(0.76, 0.32, 1.0), mod(fj, 2.0));
      float jFog = exp(-proj * 0.20);
      if (nearP.y > -0.02 && bd < jR) {
        float fres = pow(clamp(bd / jR, 0.0, 1.0), 2.2);
        float ribs = 0.65 + 0.35 * cos(atan(nearP.x, max(nearP.y, 0.01)) * 10.0);
        float coreG = exp(-length(nearP - vec3(0.0, 0.05, 0.0)) * 18.0);
        col += (jCol * (0.28 + fres * 1.15 * ribs) + vec3(1.0, 0.82, 0.96) * coreG * 0.85) * (0.55 + fv * 1.15) * jFog;
      }
      // Trailing glowing oral arms beneath bell
      for (int k = -1; k <= 1; k++) {
        float fk = float(k);
        float sway = sin(nearP.y * 16.0 + uTime * 2.8 + fj + fk * 1.2) * 0.032;
        float td = abs(nearP.x - fk * jR * 0.28 - sway);
        float tent = exp(-td * 75.0) * smoothstep(-jR * 2.6, 0.0, nearP.y) * smoothstep(0.02, -0.02, nearP.y);
        col += jCol * tent * (0.48 + fv * 0.65) * jFog;
      }
    }
  }

  // Drifting abyssal marine snow specks
  float snow = smoothstep(0.978, 0.996, hash21(floor((uv + vec2(0.0, uTime * 0.04)) * 95.0)));
  col += vec3(0.32, 0.78, 0.92) * snow * 0.26;

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x * 0.55 + 0.5, 0.02, 0.98));
    float yEq = -0.40 + sp * 0.085;
    col += vec3(0.14, 0.94, 0.96) * exp(-abs(uv.y - yEq) * 145.0) * (0.38 + sp * 0.75);
  }

  col *= 1.0 - 0.22 * dot(uv, uv);
  vec3 mapped = acesToneMap(col * 1.10);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  vectorcanyon3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uCam.x * 0.30 + sin(uTime * 0.26) * 0.08;
  vec3 ro = vec3(yaw * 0.32, 0.46, uFlow * 2.35);
  vec3 rd = normalize(vec3(uv.x + yaw * 0.16, uv.y - uCam.y * 0.12 + 0.02, 1.18));

  // Brooding IMAX Cyber-Storm Sky + Volumetric Horizon Light Shafts + Distant Citadel Spires
  vec3 col = mix(vec3(0.024, 0.056, 0.105), vec3(0.004, 0.008, 0.022), clamp(rd.y * 2.1, 0.0, 1.0));
  col += starField(rd.xy * 1.45) * smoothstep(0.12, 0.72, rd.y) * 0.55;
  // Storm cloud veil illuminated from below by the cyan/amber canyon grid
  if (rd.y > -0.02) {
    vec2 clUv = rd.xy / (max(0.04, rd.y) + 0.18) * 1.6 + vec2(uTime * 0.02, 0.0);
    float cl = fbm(clUv * 1.9);
    col += vec3(0.06, 0.28, 0.42) * smoothstep(0.35, 0.85, cl) * exp(-max(0.0, rd.y) * 5.0) * (0.35 + uEnergy * 0.35);
    // Volumetric light beam rising from distant citadel core
    float beam = exp(-abs(rd.x - yaw * 0.05) * 14.0) * exp(-max(0.0, rd.y) * 2.8);
    col += vec3(0.16, 0.85, 1.0) * beam * (0.38 + uBass * 0.45);
    // Distant terraced obsidian skyline along horizon
    float spireH = 0.025 + step(0.55, fract(floor((rd.x + 1.5) * 24.0) * 0.37)) * 0.055 * (0.4 + 0.6 * hash(vec2(floor((rd.x + 1.5) * 24.0), 3.1)));
    float spireMask = smoothstep(spireH + 0.004, spireH - 0.003, rd.y) * smoothstep(-0.01, 0.004, rd.y);
    col = mix(col, vec3(0.008, 0.014, 0.028), spireMask * 0.85);
  }

  // Wet Dark Obsidian Mirror Floor + Anti-Aliased Volumetric Cyber-Grid + Specular Reflections
  if (rd.y < -0.004) {
    float tR = -ro.y / rd.y;
    if (tR > 0.0 && tR < 52.0) {
      vec3 hp = ro + rd * tR;
      float bend = sin(hp.z * 0.09) * 0.9;
      float rx = hp.x - bend;
      float fog = exp(-tR * 0.056) * smoothstep(0.004, 0.036, -rd.y);
      float microRough = fbm(vec2(rx * 5.0, hp.z * 2.5)) * 0.03;
      vec3 floorCol = vec3(0.008, 0.014, 0.026) + microRough;
      // Reflected cyan horizon light shaft & warm amber canyon bounce across wet obsidian
      floorCol += vec3(0.10, 0.46, 0.64) * exp(-abs(rx) * 1.4) * (0.28 + uEnergy * 0.24);
      float gx = exp(-abs(fract(rx * 1.2) - 0.5) * 28.0);
      float gz = exp(-abs(fract(hp.z * 0.7) - 0.5) * 28.0);
      floorCol += vec3(0.14, 0.88, 1.0) * max(gx, gz) * (0.48 + uEnergy * 0.72);
      float centerBeam = exp(-abs(rx) * 18.0) * (0.42 + uBass * 0.82);
      floorCol += vec3(1.0, 0.46, 0.16) * centerBeam;
      col = mix(col, floorCol, fog);
    }
  }

  // Sculpted Terraced Obsidian Basalt Canyon Monolith Cliffs with Beveled Specular Rim & Architectural Light Seams
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float fz = fract(ro.z * 0.11 + fi / 8.0);
    float dist = (1.0 - fz) * 8.5 + 0.45;
    vec2 cp = rd.xy * dist - vec2(sin((ro.z + dist) * 0.09) * 0.14, 0.0);
    float fade = exp(-dist * 0.22);
    float fv = fft(clamp(fi / 8.0, 0.04, 0.92));
    for (int s = -1; s <= 1; s += 2) {
      float fs = float(s);
      float centerW = fs * (0.94 + 0.14 * sin(fi * 2.1));
      float relX = (cp.x - centerW) * fs; // positive going outward away from canyon center
      float hOuter = 0.34 + fv * 0.40;
      float hStep = 0.16 + fv * 0.22;
      // Two-tier stepped basalt monolith profile (sloped chamfered cliff face + lower ledge)
      float cliffEdge = mix(-0.24, -0.14, clamp((cp.y + 0.28) / (hOuter + 0.28), 0.0, 1.0));
      float inUpper = smoothstep(cliffEdge - 0.012, cliffEdge + 0.012, relX) * smoothstep(hOuter + 0.012, hOuter - 0.012, cp.y) * smoothstep(-0.30, -0.26, cp.y);
      float inLedge = smoothstep(cliffEdge - 0.10, cliffEdge - 0.075, relX) * smoothstep(hStep + 0.01, hStep - 0.01, cp.y) * smoothstep(-0.30, -0.26, cp.y);
      float cliffMask = clamp(max(inUpper, inLedge), 0.0, 1.0);

      // Subtle basalt rock strata & specular edge lighting
      float strata = fbm(vec2(relX * 8.0 + fi, cp.y * 16.0));
      vec3 rockCol = mix(vec3(0.012, 0.018, 0.036), vec3(0.045, 0.072, 0.115), strata * 0.65);
      float rimEdge = exp(-abs(relX - cliffEdge) * 65.0) * smoothstep(hOuter + 0.02, hOuter - 0.04, cp.y) * smoothstep(-0.30, -0.24, cp.y);
      float topBevel = exp(-abs(cp.y - hOuter) * 70.0) * smoothstep(cliffEdge - 0.02, cliffEdge + 0.04, relX);
      float seamLine = exp(-abs(fract(cp.y * 9.0) - 0.5) * 42.0) * inUpper * smoothstep(0.45, 0.9, strata);
      vec3 accent = mix(vec3(0.14, 0.88, 1.0), vec3(1.0, 0.48, 0.16), mod(fi, 2.0));

      col = mix(col, rockCol, cliffMask * fade * 0.94);
      col += accent * (rimEdge * 0.85 + topBevel * 0.72 + seamLine * 0.45) * fade * (0.55 + fv * 0.95);
    }
  }

  // True 3D Faceted Refractive Crystal Octahedron Core + Orbital Energy Ring
  vec2 cP = uv - vec2(uCam.x * 0.10, 0.13 - uCam.y * 0.08);
  float coreScale = 0.135 + uBass * 0.028;
  vec3 cRo = vec3(0.0, 0.0, -2.4);
  vec3 cRd = normalize(vec3(cP / coreScale, 2.1));
  float tHit = -1.0;
  float tC = 0.0;
  for (int k = 0; k < 28; k++) {
    vec3 p = cRo + cRd * tC;
    p.xz *= rot2(uTime * 0.55);
    p.xy *= rot2(0.32 + sin(uTime * 0.35) * 0.18);
    float d = (abs(p.x) + abs(p.y) + abs(p.z) - 1.0) * 0.57735;
    if (d < 0.004) { tHit = tC; break; }
    tC += d;
    if (tC > 4.5) break;
  }
  if (tHit > 0.0) {
    vec3 p = cRo + cRd * tHit;
    p.xz *= rot2(uTime * 0.55);
    p.xy *= rot2(0.32 + sin(uTime * 0.35) * 0.18);
    vec3 n = normalize(sign(p));
    vec3 lightDir = normalize(vec3(0.4, 0.7, -0.6));
    float diff = max(0.0, dot(n, lightDir));
    float fres = pow(1.0 - max(0.0, dot(n, -cRd)), 2.4);
    float edgeGlow = exp(-min(abs(p.x), min(abs(p.y), abs(p.z))) * 18.0);
    vec3 crys = vec3(0.03, 0.14, 0.24) + vec3(0.18, 0.85, 1.0) * (diff * 0.55 + fres * 0.95);
    crys += vec3(1.0, 0.58, 0.22) * edgeGlow * (0.55 + uEnergy * 0.75);
    col = mix(col, crys, 0.94);
  }
  // Subtle volumetric aura & tilted orbital ring around the octahedron
  float aura = exp(-length(cP) * 9.5) * (0.28 + uBass * 0.42);
  vec2 ringP = rot2(-0.22) * cP;
  float ring = exp(-abs(length(vec2(ringP.x, ringP.y * 3.4)) - (0.19 + uMid * 0.03)) * 85.0);
  col += vec3(0.18, 0.90, 1.0) * (aura + ring * 0.78);

  vec3 mapped = acesToneMap(col * 1.08);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  orbitalcupola3d: COMMON_HEADER + `
void main() {
  float px = 1.6 / min(uRes.x, uRes.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(0.0, 0.0, 0.0);
  vec3 rd = normalize(vec3(uv, 1.38));
  rd.xz *= rot2(uCam.x * 0.35);
  rd.yz *= rot2(-uCam.y * 0.22);

  // Deep orbital starfield
  vec3 col = vec3(0.002, 0.004, 0.012) + starField(rd.xy * 2.8) * 0.95;

  // Ray-traced curved Earth limb below ISS (terminator, specular ocean glint, swirling clouds, nightside cities)
  vec3 eCen = vec3(0.0, -3.55, 2.35);
  float eRad = 3.25;
  vec3 oc = ro - eCen;
  float b = dot(oc, rd);
  float c = dot(oc, oc) - eRad * eRad;
  float disc = b * b - c;
  vec3 sunDir = normalize(vec3(0.68, 0.22, 0.70));
  if (disc > 0.0) {
    float tE = -b - sqrt(disc);
    if (tE > 0.0) {
      vec3 hp = ro + rd * tE;
      vec3 en = normalize(hp - eCen);
      float ndl = dot(en, sunDir);
      float day = smoothstep(-0.14, 0.26, ndl);
      float lon = atan(en.z, en.x) + uTime * 0.012;
      float lat = en.y;
      float cont = fbm(vec2(lon * 4.5, lat * 6.0));
      float cloud = smoothstep(0.48, 0.80, fbm(vec2(lon * 9.0 + uTime * 0.01, lat * 11.0 + cont * 1.4)));
      vec3 ocean = vec3(0.012, 0.055, 0.16);
      vec3 land = mix(vec3(0.06, 0.11, 0.07), vec3(0.24, 0.20, 0.13), smoothstep(0.52, 0.78, cont));
      vec3 surf = mix(ocean, land, smoothstep(0.50, 0.56, cont));
      surf = mix(surf, vec3(0.92, 0.96, 1.0), cloud * 0.82);
      vec3 hv = normalize(sunDir - rd);
      float glint = pow(max(dot(en, hv), 0.0), 64.0) * (1.0 - smoothstep(0.48, 0.55, cont)) * (1.0 - cloud) * day;
      // Glowing golden metropolitan webs on nightside continents
      float cityWeb = smoothstep(0.52, 0.60, cont) * (1.0 - day) * (1.0 - cloud * 0.65)
                    * smoothstep(0.72, 0.94, hash(floor(vec2(lon * 165.0, lat * 165.0))));
      vec3 nightCol = vec3(0.006, 0.014, 0.036) + vec3(1.0, 0.72, 0.30) * cityWeb * (0.95 + uMid * 0.55);
      float rim = pow(max(0.0001, 1.0 - max(dot(en, -rd), 0.0)), 3.2);
      vec3 rayleigh = vec3(0.18, 0.62, 1.0) * rim * (0.35 + day * 1.15);
      col = mix(nightCol, surf * (0.14 + max(ndl, 0.0) * 1.25), day) + vec3(0.85, 0.94, 1.0) * glint * 0.65 + rayleigh;
    }
  } else {
    // Thin glowing orbital atmosphere airglow + curtain aurora borealis just above limb
    float miss = sqrt(max(0.0, -disc));
    float airglow = exp(-miss * 4.8);
    col += vec3(0.16, 0.64, 1.0) * airglow * 0.72;
    float aurH = exp(-abs(miss - 0.28 - sin(rd.x * 7.5 + uTime * 0.5) * 0.06) * 11.0);
    float curtain = 0.55 + 0.45 * sin(rd.x * 38.0 + uTime * 1.4 + fbm(rd.xy * 12.0) * 4.0);
    float aurSpec = fft(clamp(abs(rd.x) * 0.9, 0.04, 0.92));
    col += mix(vec3(0.12, 0.96, 0.58), vec3(0.58, 0.26, 1.0), clamp(rd.x + 0.5, 0.0, 1.0))
         * aurH * curtain * (0.38 + aurSpec * 1.15);
  }

  // Crisp machined 7-pane ISS Cupola viewport struts with chamfered aluminum speculars
  float r = length(uv);
  float ang = atan(uv.y, uv.x);
  float outerMask = smoothstep(0.57 - px, 0.57 + px, r);
  float innerRingD = abs(r - 0.24) - 0.012;
  float innerRing = 1.0 - smoothstep(-px, px, innerRingD);
  float spokeDist = abs(sin(ang * 3.5)) * r - 0.011;
  float spokes = (1.0 - smoothstep(-px, px, spokeDist)) * step(0.24, r);
  float frame = clamp(outerMask + innerRing + spokes, 0.0, 1.0);
  float bevel = exp(-abs(r - 0.57) * 200.0) + exp(-abs(innerRingD) * 240.0) + exp(-abs(spokeDist) * 220.0) * step(0.24, r);
  vec3 cupolaMetal = vec3(0.032, 0.038, 0.052) + vec3(0.06, 0.12, 0.18) * max(0.0, 0.5 - uv.y);
  col = mix(col, cupolaMetal, frame * 0.96);
  col += vec3(0.45, 0.72, 0.96) * bevel * (0.34 + uHigh * 0.22);

  // Centerpiece ISS Cupola Holographic 48-Band Radial Acoustic Telemetry Ring projected onto the central viewport
  float normAng = fract((ang + 3.14159265) / 6.2831853 + uTime * 0.015);
  float mirAng = abs(normAng * 2.0 - 1.0);
  float segCount = 48.0;
  float segIdx = floor(normAng * segCount);
  float segLoc = fract(normAng * segCount);
  float fCoord = pow(abs((segIdx + 0.5) / segCount * 2.0 - 1.0), 1.22) * 0.88 + 0.03;
  float amp = fft(fCoord) * (0.72 + 0.45 * pow(fCoord, 0.45));
  float inSeg = smoothstep(0.14, 0.26, segLoc) * (1.0 - smoothstep(0.74, 0.86, segLoc));
  float rBase = 0.258;
  float rTip = rBase + 0.016 + amp * 0.175;
  float barMask = smoothstep(rBase - px, rBase + px, r) * (1.0 - smoothstep(rTip - px, rTip + px, r));
  float barDash = 0.65 + 0.35 * step(0.25, fract((r - rBase) * 90.0));
  vec3 hudCol = mix(vec3(0.14, 0.86, 1.0), vec3(0.22, 1.0, 0.68), smoothstep(0.35, 1.0, (r - rBase) / max(0.02, rTip - rBase)));
  float tipTick = exp(-abs(r - (rTip + 0.012)) * 180.0) * inSeg;
  float paneClear = 1.0 - clamp(outerMask + innerRing, 0.0, 1.0);
  col += hudCol * barMask * inSeg * barDash * paneClear * (0.62 + amp * 1.15);
  col += vec3(0.86, 0.98, 1.0) * tipTick * paneClear * (0.7 + amp * 1.1);

  // Inner circular orbital waveform scope inside the central 0.23 cupola window
  if (uShowEqLine > 0.5 && r < 0.23) {
    float wR = 0.145 + wave(clamp(mirAng, 0.02, 0.98)) * 0.042 * (0.45 + uEnergy);
    float wGlow = exp(-abs(r - wR) * 145.0);
    col += vec3(0.38, 0.96, 1.0) * wGlow * (0.48 + uMid * 0.95);
    col += vec3(0.16, 0.72, 1.0) * exp(-abs(r - 0.145) * 180.0) * 0.18;
  }

  gl_FragColor = vec4(acesToneMap(col * 1.08), 1.0);
}
`,

  trench3d: COMMON_HEADER + `
float trenchMap(vec3 p) {
  // Narrow winding Mariana abyssal rift gorge with overhanging basalt strata
  float meander = sin(p.z * 0.32) * 0.55 + cos(p.z * 0.14) * 0.28;
  float gx = abs(p.x - meander);
  float strata = (sin(p.y * 5.2 + sin(p.z * 1.4) * 1.1) * 0.5 + 0.5) * 0.26
               + noise3(vec3(p.x * 1.1, p.y * 1.5, p.z * 0.85)) * 0.36;
  float wallWidth = 0.78 + smoothstep(-0.6, 1.4, p.y) * 0.42 - strata * 0.54;
  float dWall = wallWidth - gx;
  float floorH = -0.92 + sin(p.x * 3.1) * cos(p.z * 2.4) * 0.08 + noise(p.xz * 1.6) * 0.14;
  float dFloor = p.y - floorH;

  // Hydrothermal sulfide vent chimneys lining the rift floor
  float cellZ = floor(p.z * 0.55);
  float locZ = fract(p.z * 0.55) - 0.5;
  float side = (mod(cellZ, 2.0) < 0.5 ? -1.0 : 1.0) * 0.28;
  vec2 vOff = vec2(p.x - meander - side, locZ * 1.82);
  float coneR = mix(0.20, 0.065, clamp((p.y + 0.92) / 0.62, 0.0, 1.0));
  float dVent = max(length(vOff) - coneR, p.y - (-0.34));
  return min(min(dWall, dFloor), dVent);
}

vec3 trenchNormal(vec3 p) {
  vec2 e = vec2(0.014, 0.0);
  return normalize(vec3(
    trenchMap(p + e.xyy) - trenchMap(p - e.xyy),
    trenchMap(p + e.yxy) - trenchMap(p - e.yxy),
    trenchMap(p + e.yyx) - trenchMap(p - e.yyx)
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float camZ = uFlow * 0.85;
  float camX = sin(camZ * 0.32) * 0.55 + cos(camZ * 0.14) * 0.28 + uCam.x * 0.32;
  vec3 ro = vec3(camX, 0.02 + uCam.y * 0.28, camZ);
  vec3 rd = normalize(vec3(uv, 1.38));
  rd.xz *= rot2(uCam.x * 0.28 + cos(camZ * 0.32) * 0.12);
  rd.yz *= rot2(-0.08 - uCam.y * 0.20);

  vec3 abyssFog = mix(vec3(0.002, 0.010, 0.024), vec3(0.010, 0.045, 0.068), smoothstep(-0.4, 0.7, rd.y));
  vec3 col = abyssFog;

  float t = 0.2;
  bool hit = false;
  for (int i = 0; i < 46; i++) {
    vec3 p = ro + rd * t;
    float d = trenchMap(p);
    if (d < 0.008) { hit = true; break; }
    if (t > 11.5) break;
    t += max(d * 0.56, 0.026);
  }

  if (hit) {
    vec3 hp = ro + rd * t;
    vec3 n = trenchNormal(hp);
    float meander = sin(hp.z * 0.32) * 0.55 + cos(hp.z * 0.14) * 0.28;
    // Key illumination from cool overhead abyssal rift + localized warm floor vent bounce
    vec3 upLight = normalize(vec3(0.15, 1.0, -0.35));
    float topDiff = max(dot(n, upLight), 0.0);
    float rim = pow(1.0 - max(dot(n, -rd), 0.0), 3.4);

    // Localized glowing molten sulfide throat at top of each hydrothermal chimney
    float cellZ = floor(hp.z * 0.55);
    float locZ = fract(hp.z * 0.55) - 0.5;
    float side = (mod(cellZ, 2.0) < 0.5 ? -1.0 : 1.0) * 0.28;
    float ventDist = length(vec3(hp.x - meander - side, hp.y + 0.36, locZ * 1.82));
    float ventGlow = exp(-ventDist * 3.4) * smoothstep(-0.95, -0.30, hp.y);
    float throat = exp(-length(vec2(hp.x - meander - side, locZ * 1.82)) * 14.0) * smoothstep(-0.55, -0.32, hp.y) * smoothstep(-0.24, -0.34, hp.y);
    float spV = fft(clamp(fract(cellZ * 0.17), 0.04, 0.92));

    // Stratified basalt rock grain & subtle bioluminescent mineral veins
    float strataLine = smoothstep(0.65, 0.98, sin(hp.y * 16.0 + noise3(hp * 2.2) * 3.2));
    vec3 basalt = vec3(0.012, 0.024, 0.042) * (0.22 + topDiff * 1.35 + strataLine * 0.35)
                + vec3(0.06, 0.42, 0.58) * rim * 0.55
                + vec3(0.04, 0.72, 0.76) * strataLine * rim * 0.28
                + vec3(0.95, 0.34, 0.06) * ventGlow * (0.75 + uBass * 0.95)
                + vec3(1.0, 0.62, 0.14) * throat * (2.2 + spV * 2.0 + uBass * 1.2);

    col = mix(abyssFog, basalt, exp(-t * 0.22));
  }

  // Tight, realistic volumetric rising hydrothermal plumes above each floor chimney
  float maxMarch = hit ? min(t, 8.0) : 8.0;
  vec3 plumeSum = vec3(0.0);
  for (int v = 0; v < 12; v++) {
    float sv = 0.75 + (float(v) / 11.0) * max(0.5, maxMarch - 0.75);
    vec3 vp = ro + rd * sv;
    float meander = sin(vp.z * 0.32) * 0.55 + cos(vp.z * 0.14) * 0.28;
    float cellZ = floor(vp.z * 0.55);
    float locZ = fract(vp.z * 0.55) - 0.5;
    float side = (mod(cellZ, 2.0) < 0.5 ? -1.0 : 1.0) * 0.28;
    float rise = vp.y + 0.36;
    if (rise > -0.05 && rise < 1.25) {
      float widen = 0.065 + rise * 0.11;
      float rPlume = length(vec2(vp.x - meander - side, locZ * 1.82));
      float turb = noise3(vec3(vp.x * 3.2, vp.y * 2.6 - uTime * 1.4, vp.z * 2.8));
      float dens = exp(-rPlume * rPlume / (widen * widen)) * smoothstep(-0.04, 0.10, rise) * smoothstep(1.22, 0.18, rise);
      float sp = fft(clamp(fract(cellZ * 0.19 + rise * 0.2), 0.03, 0.94));
      vec3 pCol = mix(vec3(1.0, 0.42, 0.08), vec3(0.06, 0.62, 0.78), smoothstep(0.04, 0.55, rise));
      plumeSum += pCol * dens * (0.35 + turb * 0.85) * (0.022 + sp * 0.042 + uBass * 0.022) * exp(-sv * 0.24);
    }
  }
  col += plumeSum;

  // Subtle volumetric caustic light shafts piercing down from the upper trench rim
  float ray = exp(-pow((uv.x - uv.y * 0.28) * 4.4, 2.0)) * smoothstep(-0.15, 0.55, uv.y);
  float rayFlicker = 0.6 + 0.4 * sin(uv.x * 18.0 + uTime * 0.9 + noise(uv * 5.0) * 3.0);
  col += vec3(0.06, 0.44, 0.62) * ray * rayFlicker * (0.18 + uMid * 0.18);

  // Bioluminescent drifting siphonophore bead chains inside the chasm
  for (int j = 0; j < 6; j++) {
    float fj = float(j);
    float fv = fft(clamp(0.08 + fj * 0.15, 0.02, 0.94));
    vec2 sp2 = vec2(sin(fj * 2.3 + uTime * 0.24) * 0.26, -0.18 + fract(fj * 0.31 + uTime * 0.035) * 0.66);
    vec3 sCol = mix(vec3(0.10, 0.98, 0.90), vec3(0.58, 0.36, 1.0), mod(fj, 2.0));
    for (int b = 0; b < 4; b++) {
      float fb = float(b);
      vec2 bp = sp2 + vec2(sin(uTime * 1.6 + fj + fb * 0.8) * 0.018, -fb * 0.032);
      col += sCol * exp(-length(uv - bp) * (58.0 - fv * 18.0)) * (0.45 + fv * 0.95) * (1.0 - fb * 0.18);
    }
  }

  if (uShowEqLine > 0.5) {
    float spEq = fft(clamp(uv.x * 0.55 + 0.5, 0.02, 0.98));
    float yEq = -0.40 + spEq * 0.08;
    col += vec3(0.16, 0.95, 0.92) * exp(-abs(uv.y - yEq) * 145.0) * (0.38 + spEq * 0.72);
  }

  col *= 1.0 - 0.22 * dot(uv, uv);
  vec3 mapped = acesToneMap(col * 1.12);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  ringworld3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(0.0, -0.34, -1.62);
  vec3 rd = normalize(vec3(uv, 1.38));
  rd.yz *= rot2(uCam.y * 0.25 - 0.14);
  rd.xz *= rot2(uCam.x * 0.35);
  ro.xy *= rot2(0.22);
  rd.xy *= rot2(0.22);

  vec3 col = vec3(0.004, 0.007, 0.020) + starField(rd.xy / (abs(rd.z) + 0.45) * 0.95) * 0.80;

  // Blazing central G2V sun + bass-driven solar corona
  vec3 sunDir = normalize(vec3(0.0, 0.18, 1.0));
  sunDir.xy *= rot2(0.22);
  float sCos = max(dot(rd, sunDir), 0.0);
  float corona = exp(-length(rd - sunDir) * (4.0 - uBass * 1.4));
  col += vec3(1.0, 0.72, 0.34) * pow(sCos, 140.0) * 3.8;
  col += vec3(1.0, 0.46, 0.16) * corona * (0.45 + uBass * 1.15);

  // Analytic inner-cylinder intersection: y^2 + z^2 = R^2 (R = 2.65, half-width W = 0.56 along x)
  float a = dot(rd.yz, rd.yz);
  float b = dot(ro.yz, rd.yz);
  float c = dot(ro.yz, ro.yz) - 2.65 * 2.65;
  float disc = b * b - a * c;
  float tCyl = (-b + sqrt(max(disc, 0.0))) / max(a, 0.0001);
  vec3 pHit = ro + rd * tCyl;
  if (disc > 0.0 && tCyl > 0.0 && abs(pHit.x) < 0.56) {
    float uLon = atan(pHit.y, pHit.z + 1e-5) / 6.2831853 + uTime * 0.010;
    float uLat = pHit.x / 0.56;
    float continent = fbm(vec2(uLon * 22.0, uLat * 6.0));
    float clouds = fbm(vec2(uLon * 34.0 + uTime * 0.02, uLat * 8.5));
    float city = pow(smoothstep(0.58, 0.84, fbm(vec2(uLon * 58.0, uLat * 16.0))), 3.0) * smoothstep(0.42, 0.54, continent);
    float sp = fft(clamp(abs(fract(uLon) - 0.5) * 2.0, 0.02, 0.94));
    vec3 land = mix(vec3(0.03, 0.13, 0.30), vec3(0.14, 0.30, 0.18), smoothstep(0.44, 0.66, continent));
    // Sculpted rimwall mountains & smooth Rayleigh horizon scatter
    float rimMtn = smoothstep(0.80, 0.96, abs(uLat)) * (0.4 + 0.6 * fbm(vec2(uLon * 48.0, uLat * 18.0)));
    land = mix(land, vec3(0.28, 0.32, 0.38), rimMtn);
    land = mix(land, vec3(0.75, 0.88, 1.0), smoothstep(0.56, 0.82, clouds) * 0.42);
    land += vec3(1.0, 0.78, 0.38) * city * (0.75 + sp * 1.5);
    // Audio-reactive equatorial orbital conduit
    land += mix(vec3(0.18, 0.86, 1.0), vec3(1.0, 0.62, 0.24), sp) * exp(-abs(uLat) * 24.0) * (0.35 + sp * 1.65 + uBass * 0.55);
    land += vec3(0.32, 0.78, 1.0) * exp(-abs(abs(uLat) - 0.88) * 14.0) * (0.55 + uEnergy * 0.6);
    float edgeFeather = smoothstep(0.56, 0.52, abs(pHit.x));
    col = mix(col, land, exp(-tCyl * 0.14) * edgeFeather);
  }

  // Crisp subtle harmonic horizon arc driven by FFT and waveform
  if (uShowEqLine > 0.5) {
    float arcY = uv.y + 0.18 - uCam.y * 0.08 + wave(clamp(uv.x + 0.5, 0.0, 1.0)) * 0.035;
    float spUv = fft(clamp(abs(uv.x) * 1.1, 0.02, 0.94));
    float rib = exp(-abs(arcY - (spUv * 0.18 - 0.04)) * 46.0);
    col += mix(vec3(0.16, 0.78, 1.0), vec3(0.95, 0.58, 0.22), spUv) * rib * (0.55 + uEnergy * 0.85);
  }

  vec3 mapped = acesToneMap(col * 1.08);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  synapse3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 1.25, uCam.y * 0.9, -3.15);
  vec3 rd = normalize(vec3(uv, 1.38));
  rd.xz *= rot2(uTime * 0.08 + uCam.x * 0.32);
  rd.yz *= rot2(uCam.y * 0.24);

  // Deep biophysical fluorescence microscopy dark-field backdrop
  vec3 col = mix(vec3(0.006, 0.008, 0.022), vec3(0.016, 0.012, 0.038), smoothstep(-0.6, 0.6, uv.y));
  float t = 0.28;

  // Volumetric cortical axon network with segmented myelin sheaths & traveling action-potential ions
  for (int i = 0; i < 42; i++) {
    vec3 p = ro + rd * t;
    vec3 q = p;
    q.xz *= rot2(t * 0.24 + uTime * 0.12);
    float n1 = sin(q.x * 2.2 + fbm3(q * 1.15) * 3.0) * cos(q.y * 2.4 - uTime * 0.36);
    float ax1 = abs(length(vec2(q.x + n1 * 0.34, q.y + sin(q.z * 1.8) * 0.34)) - (0.36 + uBass * 0.20));
    float ax2 = abs(length(vec2(q.y - n1 * 0.28, q.z * 0.45 + cos(q.x * 2.1) * 0.3)) - (0.48 + uMid * 0.16));
    float ax = min(ax1, ax2);

    // Myelin sheath node-of-Ranvier segmentation along axon length
    float myelin = 0.55 + 0.45 * smoothstep(0.18, 0.42, abs(fract(q.z * 2.6 + n1 * 0.4) - 0.5));
    float soma = length(fract(q * 0.62 + 0.5) - 0.5);
    float fiber = exp(-ax * 15.5) * myelin;
    float node = exp(-soma * 9.5);
    float band = fract(t * 0.16 + soma * 0.55);
    float sp = fft(clamp(band, 0.03, 0.94));
    float spike = pow(max(0.0, sin(q.z * 5.2 - uFlow * 4.6 + sp * 6.4)), 7.0);

    vec3 cMembrane = mix(vec3(0.12, 0.72, 1.0), vec3(0.76, 0.32, 1.0), clamp(sp * 1.25, 0.0, 1.0));
    vec3 cIon = vec3(1.0, 0.78, 0.32);
    float atten = exp(-t * 0.24);
    col += (cMembrane * fiber * (0.042 + sp * 0.13) + cIon * fiber * spike * (0.14 + uHigh * 0.22) + vec3(0.32, 0.92, 1.0) * node * (0.028 + uBass * 0.095)) * atten;
    t += 0.125;
  }

  // Sculpted Centerpiece Pre/Post-Synaptic Cleft & Neurotransmitter Vesicle Burst
  float rC = length(uv);
  float ang = atan(uv.y, uv.x + 1e-5);
  float wMod = wave(clamp(ang / 6.28318 + 0.5, 0.0, 1.0));
  float spRad = fft(clamp(abs(ang) / 3.14159, 0.02, 0.94));
  // Synaptic cleft membrane ring with audio radial standing waves
  float cleftR = 0.19 + uBass * 0.08 + wMod * 0.035 + spRad * 0.045;
  float cleftRing = exp(-abs(rC - cleftR) * 42.0);
  // Radial dendritic harmonic spokes
  float spokes = pow(0.5 + 0.5 * cos(ang * 24.0 + uTime * 1.4), 6.0) * exp(-abs(rC - (cleftR + 0.06 + spRad * 0.12)) * 22.0);
  // Bursting synaptic vesicles inside the cleft
  float ves = smoothstep(0.72, 0.98, sin(uv.x * 48.0 + uTime * 4.0) * cos(uv.y * 48.0 - uTime * 3.5)) * smoothstep(cleftR, 0.04, rC);
  col += vec3(1.0, 0.68, 0.28) * cleftRing * (0.65 + uEnergy * 0.95);
  col += vec3(0.24, 0.94, 1.0) * spokes * (0.32 + spRad * 0.85);
  col += vec3(0.95, 0.88, 1.0) * ves * (0.25 + uMid * 0.75);
  col += vec3(0.22, 0.86, 1.0) * exp(-rC * 6.0) * (0.26 + uEnergy * 0.42);

  col *= 1.0 - 0.22 * dot(uv, uv);
  vec3 mapped = acesToneMap(col * 1.08);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  quantum3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(0.0, 0.0, -2.9);
  vec3 rd = normalize(vec3(uv, 1.4));
  mat2 ry = rot2(uTime * 0.28 + uCam.x * 1.2);
  mat2 rx = rot2(uCam.y * 0.9 + sin(uTime * 0.35) * 0.2);

  vec3 col = vec3(0.003, 0.008, 0.018) + starField(uv * 1.2) * 0.35;
  float t = 1.2;
  // Ray-integrated 3D hydrogen atomic orbital lobes Y(3,2) + quantized shells
  for (int i = 0; i < 38; i++) {
    vec3 p = ro + rd * t;
    p.xz *= ry;
    p.yz *= rx;
    float r = length(p) + 1e-4;
    float cosT = p.y / r;
    float sinT2 = max(0.0, 1.0 - cosT * cosT);
    float phi = atan(p.z, p.x + 1e-5);
    // 3d-orbital angular probability lobes & radial standing wave nodes
    float angular = abs((3.0 * cosT * cosT - 1.0) * 0.5 + 0.45 * sinT2 * cos(2.0 * phi + uTime * 1.4));
    float specBand = fft(clamp(r * 0.55, 0.03, 0.92));
    float radial = exp(-pow(r - (0.52 + 0.26 * uBass + 0.18 * specBand), 2.0) * 7.5);
    float psi2 = pow(angular, 2.2) * radial;
    // Standing probability interference fringes
    float fringe = 0.65 + 0.35 * sin(r * 18.0 - uFlow * 3.2);
    vec3 qCol = mix(vec3(0.08, 0.92, 0.78), vec3(0.55, 0.38, 1.0), clamp(r * 0.8, 0.0, 1.0));
    qCol = mix(qCol, vec3(1.0, 0.82, 0.32), smoothstep(0.6, 1.0, specBand));
    col += qCol * psi2 * fringe * (0.14 + uEnergy * 0.26);
    t += 0.09;
  }

  // Spinning golden phase rings (Bohr-Sommerfeld quantization orbits)
  for (int k = 0; k < 3; k++) {
    vec2 rp = uv;
    rp *= rot2(float(k) * 1.047 + uTime * (0.45 - float(k) * 0.16) + uCam.x);
    rp.y *= 2.8;
    float rw = wave(clamp(abs(rp.x) + 0.1, 0.0, 1.0)) * 0.035;
    float ringD = abs(length(rp) - (0.42 + uBass * 0.12 + rw));
    col += vec3(0.95, 0.82, 0.42) * exp(-ringD * 48.0) * (0.38 + uHigh * 0.8);
  }

  vec3 mapped = acesToneMap(col * 1.08);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  pulsar3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(0.0, 0.32 + uCam.y * 0.55, -2.95);
  vec3 rd = normalize(vec3(uv, 1.48));
  rd.yz *= rot2(-0.12 - uCam.y * 0.24);
  rd.xz *= rot2(uCam.x * 0.45);

  // Deep interstellar cosmos & subtle Crab-nebula synchrotron dust wash
  vec3 col = vec3(0.002, 0.005, 0.014) + starField(rd.xy * 1.65) * 0.85;
  float neb = fbm(rd.xy * 3.2 + vec2(uTime * 0.02, -uTime * 0.015));
  col += mix(vec3(0.04, 0.14, 0.32), vec3(0.22, 0.08, 0.34), neb) * pow(neb, 2.2) * 0.45;

  // Oblique magnetic dipole axis precessing rapidly around the neutron star spin axis
  float spin = uFlow * 2.1;
  float tilt = 0.56 + sin(uTime * 0.35) * 0.08;
  vec3 magAxis = normalize(vec3(sin(tilt) * cos(spin), cos(tilt), sin(tilt) * sin(spin)));

  // Analytic ray-sphere intersection with the super-dense magnetized neutron star photosphere
  float starR = 0.20 + uBass * 0.018;
  float bS = dot(ro, rd);
  float cS = dot(ro, ro) - starR * starR;
  float discS = bS * bS - cS;
  float tStar = 1e6;
  bool hitStar = false;
  if (discS > 0.0) {
    float ts = -bS - sqrt(discS);
    if (ts > 0.0) { tStar = ts; hitStar = true; }
  }

  // 3D volumetric ray integration: twin synchrotron lighthouse beams, 3D dipolar field shells & equatorial shock torus
  vec3 vol = vec3(0.0);
  float t = 1.15;
  for (int i = 0; i < 40; i++) {
    if (t > tStar) break;
    vec3 p = ro + rd * t;
    float r = length(p) + 1e-4;
    vec3 pDir = p / r;

    // 1. Twin relativistic synchrotron lighthouse jets aligned to 3D magAxis
    float cosTheta = abs(dot(pDir, magAxis));
    float coneAng = acos(clamp(cosTheta, 0.0, 1.0));
    float jetW = 0.16 + 0.09 * smoothstep(0.2, 2.0, r) + uBass * 0.05;
    float jetCore = exp(-(coneAng * coneAng) / (jetW * jetW)) * exp(-r * 0.72) * smoothstep(starR * 0.9, starR * 1.4, r);
    float jetTurb = 0.55 + 0.45 * fbm3(p * 3.5 - magAxis * (uTime * 3.8));
    vol += mix(vec3(0.18, 0.78, 1.0), vec3(0.86, 0.96, 1.0), jetCore) * jetCore * jetTurb * (0.14 + uBass * 0.18);

    // 2. True 3D Dipolar Magnetic Field Shells: r = L * sin^2(theta)
    float sin2 = max(0.001, 1.0 - cosTheta * cosTheta);
    float Lshell = r / sin2;
    float phi = atan(p.z, p.x + 1e-5);
    float ringBand = abs(fract(Lshell * 1.45) - 0.5);
    float azimSpoke = abs(fract((phi + spin * 0.5) * 1.9098) - 0.5);
    float fieldLine = exp(-ringBand * 36.0) * exp(-azimSpoke * 14.0)
                    * smoothstep(starR * 1.25, starR * 1.8, r) * exp(-r * 0.95);
    float spDip = fft(clamp(fract(Lshell * 0.45), 0.03, 0.94));
    vol += mix(vec3(0.36, 0.34, 1.0), vec3(0.18, 0.95, 1.0), spDip) * fieldLine * (0.09 + spDip * 0.22);

    // 3. Relativistic equatorial pulsar wind shock torus (tilted gently)
    float eqY = p.y * 1.0 + p.z * 0.18;
    float eqR = length(p.xz);
    float dTorus = length(vec2(eqR - (0.92 + uBass * 0.14), eqY * 2.2));
    float torusDens = exp(-dTorus * 7.5);
    float swirlT = 0.5 + 0.5 * fbm3(vec3(atan(p.z, p.x + 1e-5) * 3.0 + uTime * 1.8, eqR * 4.5, eqY * 6.0));
    float spT = fft(clamp(abs(eqR - 0.45) * 0.75, 0.02, 0.94));
    vol += mix(vec3(1.0, 0.52, 0.18), vec3(0.34, 0.88, 1.0), swirlT) * torusDens * swirlT * (0.06 + spT * 0.14);

    t += 0.092;
  }

  if (hitStar) {
    vec3 hp = ro + rd * tStar;
    vec3 n = normalize(hp);
    float poleHeat = pow(abs(dot(n, magAxis)), 5.0);
    float crust = fbm3(n * 8.0 + vec3(spin * 0.4, 0.0, 0.0));
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 2.5);
    vec3 starCol = mix(vec3(0.45, 0.78, 1.0), vec3(1.0, 0.98, 1.0), 0.45 + crust * 0.35 + poleHeat * 0.85);
    starCol += vec3(0.24, 0.88, 1.0) * fres * 1.4 + vec3(1.0, 0.95, 0.85) * poleHeat * (1.8 + uBass * 1.6);
    col = starCol;
  }

  // Intense gravitational corona bloom around the neutron star core
  float bCore = length(cross(ro, rd));
  col += vec3(0.48, 0.86, 1.0) * exp(-bCore * (5.2 - uBass * 1.2)) * (0.65 + uEnergy * 0.55);
  col += vol;

  if (uShowEqLine > 0.5) {
    float spEq = fft(clamp(uv.x * 0.55 + 0.5, 0.02, 0.98));
    float yEq = -0.40 + spEq * 0.085;
    col += vec3(0.32, 0.94, 1.0) * exp(-abs(uv.y - yEq) * 145.0) * (0.38 + spEq * 0.72);
  }

  col *= 1.0 - 0.18 * dot(uv, uv);
  vec3 mapped = acesToneMap(col * 1.06);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  accretion3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 1.2, 0.78 + uCam.y * 0.5, -2.75);
  vec3 rd = normalize(vec3(uv, 1.35));
  rd.yz *= rot2(-0.28 + uCam.y * 0.25);

  vec3 col = vec3(0.003, 0.004, 0.012) + starField(uv * 1.5) * 0.6;
  // Schwarzschild horizon shadow & Einstein photon ring
  float bImp = length(cross(ro, rd));
  float bhMask = smoothstep(0.32, 0.36, bImp);
  float photonRing = exp(-abs(bImp - 0.355) * 48.0);

  // Intersect inclined y = 0 relativistic accretion plane with raymarch glow
  float tPlane = -ro.y / (rd.y + (abs(rd.y) < 0.001 ? 0.001 : 0.0));
  vec3 diskCol = vec3(0.0);
  float frontFactor = bhMask;
  if (tPlane > 0.0) {
    vec3 hp = ro + rd * tPlane;
    float rD = length(hp.xz);
    frontFactor = hp.z < 0.0 ? 1.0 : bhMask;
    if (rD > 0.36 && rD < 1.85) {
      float theta = atan(hp.z, hp.x + 1e-5);
      float kepler = uTime * (1.8 / (rD + 0.2)) + theta;
      float turb = fbm3(vec3(rD * 4.2, cos(kepler) * 2.0, sin(kepler) * 2.0));
      float sp = fft(clamp((rD - 0.36) / 1.45, 0.02, 0.94));
      float doppler = clamp(0.65 - hp.x * 0.42, 0.22, 1.45);
      vec3 hot = mix(vec3(0.95, 0.28, 0.06), vec3(1.0, 0.85, 0.52), clamp(turb * 1.4 + sp * 0.5, 0.0, 1.0));
      hot = mix(hot, vec3(0.45, 0.82, 1.0), smoothstep(0.95, 1.42, doppler));
      float maskR = smoothstep(0.36, 0.44, rD) * smoothstep(1.85, 0.72, rD);
      diskCol = hot * maskR * (0.48 + turb * 1.1 + sp * 1.3 + uBass * 0.5) * doppler;
    }
  }
  col = col * bhMask + diskCol * frontFactor;
  col += vec3(1.0, 0.86, 0.58) * photonRing * (0.95 + uBass * 1.15);

  // Polar relativistic jet cones driven by mid/high
  float jetAxis = abs(uv.x - uCam.x * 0.12);
  float polarJet = exp(-jetAxis * (28.0 - uEnergy * 8.0)) * smoothstep(0.18, 0.6, abs(uv.y)) * exp(-abs(uv.y) * 1.6);
  col += vec3(0.42, 0.76, 1.0) * polarJet * (0.35 + uHigh * 0.95);

  vec3 mapped = acesToneMap(col * 1.08);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  mainframe3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 0.32, 0.04 + uCam.y * 0.22, uTime * 1.65);
  vec3 rd = normalize(vec3(uv, 1.18));

  vec3 col = vec3(0.004, 0.009, 0.020);
  // Perspective optical server-corridor raycast (anodized rack walls, reflective floor, overhead busway)
  float dSide = (0.80 - sign(rd.x) * ro.x) / (abs(rd.x) + 0.001);
  float dVert = (0.50 - sign(rd.y) * ro.y) / (abs(rd.y) + 0.001);
  float tWall = min(dSide, dVert);
  vec3 hp = ro + rd * tWall;
  float fog = exp(-tWall * 0.13);

  if (dSide < dVert) {
    // Brushed titanium monolith server cabinets with recessed cooling louvers & FFT telemetry blades
    float bayZ = fract(hp.z * 0.72);
    float bayId = floor(hp.z * 0.72);
    float bladeY = clamp((hp.y + 0.50) / 1.00, 0.0, 1.0);
    float rackSeam = smoothstep(0.03, 0.06, bayZ) * smoothstep(0.97, 0.94, bayZ);
    float chassisMetal = (0.045 + 0.035 * sin(hp.y * 120.0)) * rackSeam;
    float louver = step(0.32, fract(bladeY * 28.0));
    float ledMask = louver * step(0.14, fract(bayZ * 8.0)) * rackSeam;
    float bin = fract(bayId * 0.11 + floor(bladeY * 14.0) * 0.065);
    float sp = fft(clamp(bin, 0.02, 0.95));
    float barLit = step(fract(bayZ * 1.9), sp * 1.12 + 0.06);
    float statusLed = step(0.91, bayZ) * step(0.75, fract(bladeY * 16.0)) * smoothstep(0.35, 0.85, sp);

    vec3 rackGlow = mix(vec3(0.04, 0.72, 0.98), vec3(0.18, 1.0, 0.64), sp);
    rackGlow = mix(rackGlow, vec3(1.0, 0.62, 0.18), smoothstep(0.76, 0.98, sp));
    col += vec3(0.10, 0.15, 0.22) * chassisMetal * fog;
    col += rackGlow * ledMask * barLit * (0.48 + uEnergy * 0.92) * fog;
    col += vec3(1.0, 0.35, 0.22) * statusLed * (0.4 + uHigh * 0.9) * fog;
    // Vertical brushed-steel rack frame pillars catching specular light
    col += vec3(0.14, 0.24, 0.36) * (1.0 - rackSeam) * (0.55 + uBass * 0.45) * fog;
  } else {
    // Glossy obsidian glass data-floor & overhead fiber-optic cable tray
    float isFloor = step(rd.y, 0.0);
    float lane = exp(-abs(fract(hp.x * 4.5) - 0.5) * 20.0);
    float crossRib = exp(-abs(fract(hp.z * 0.72) - 0.5) * 26.0);
    float pulse = pow(fract(hp.z * 0.32 - uTime * 0.85), 6.0);
    float spF = fft(clamp(abs(hp.x) * 1.05, 0.02, 0.94));
    // Floor specular reflection of flanking cyan/emerald server walls
    float edgeBounce = smoothstep(0.20, 0.78, abs(hp.x)) * (0.28 + spF * 0.68) * isFloor;
    col += vec3(0.03, 0.06, 0.12) * (0.4 + 0.6 * crossRib) * fog;
    col += vec3(0.08, 0.62, 1.0) * lane * (0.22 + spF * 0.88 + pulse * (0.45 + uBass)) * fog;
    col += mix(vec3(0.05, 0.75, 0.95), vec3(0.16, 1.0, 0.64), spF) * edgeBounce * fog;
  }

  // Centerpiece 3D Rotating Holographic Glass Spectrum Core & Segmented Optical Ring
  float rC = length(uv);
  float ang = atan(uv.y, uv.x + 1e-5);
  float spRing = fft(clamp(abs(ang) / 3.14159, 0.02, 0.95));
  float seg = step(0.22, fract((ang + 3.14159) / 6.28318 * 32.0));
  float barOut = smoothstep(0.14, 0.145, rC) * smoothstep(0.15 + spRing * 0.18 + uBass * 0.04, 0.145 + spRing * 0.18 + uBass * 0.04, rC);
  float octCore = exp(-abs(max(abs(uv.x), abs(uv.y)) + (abs(uv.x) + abs(uv.y)) * 0.42 - (0.14 + uBass * 0.05)) * 42.0);
  float wLine = uShowEqLine > 0.5 ? exp(-abs(uv.y - wave(clamp(uv.x + 0.5, 0.0, 1.0)) * 0.11) * 58.0) : 0.0;

  col += mix(vec3(0.12, 0.86, 1.0), vec3(0.32, 1.0, 0.72), spRing) * barOut * seg * (0.72 + uEnergy * 0.65);
  col += vec3(0.38, 0.96, 1.0) * (octCore * (0.62 + uEnergy * 0.75) + wLine * 0.55);
  col += vec3(0.08, 0.48, 0.85) * exp(-rC * 4.5) * (0.28 + uBass * 0.35);

  col *= 1.0 - 0.18 * dot(uv, uv);
  vec3 mapped = acesToneMap(col * 1.06);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  satellite3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + vec2(uCam.x * 0.18, -uCam.y * 0.14);

  vec3 col = vec3(0.003, 0.006, 0.018) + starField(p * 1.45) * 0.85;
  // Curved Earth night limb + city-light swarm below
  float eD = length(p - vec2(0.0, -1.28));
  float eR = 1.06;
  if (eD < eR) {
    vec2 ep = (p - vec2(0.0, -1.28)) / eR;
    float tex = fbm(ep * 5.0 + vec2(uTime * 0.02, 0.0));
    col = mix(vec3(0.008, 0.025, 0.068), vec3(0.022, 0.08, 0.16), smoothstep(0.36, 0.72, tex));
    col += vec3(1.0, 0.78, 0.36) * step(0.64, tex) * step(0.78, hash21(floor(ep * 110.0))) * (0.7 + uMid);
  }
  col += vec3(0.20, 0.72, 1.0) * exp(-abs(eD - eR) * 32.0) * (0.85 + uBass * 0.65);

  // 3D raymarched LEO communications satellite bus + solar wings
  vec3 ro = vec3(0.0, 0.06, -2.55);
  vec3 rd = normalize(vec3(uv - vec2(0.0, 0.08), 1.65));
  mat2 ry = rot2(uTime * 0.26 + uCam.x * 0.8);
  mat2 rx = rot2(-0.22 + uCam.y * 0.5);
  float tS = 0.0;
  float hit = 0.0;
  float partId = 0.0;
  vec3 hpS = vec3(0.0);
  for (int i = 0; i < 40; i++) {
    vec3 q = ro + rd * tS;
    q.xz *= ry; q.yz *= rx;
    // Gold Kapton central octagonal bus
    vec3 bq = abs(q) - vec3(0.18, 0.18, 0.20);
    float dBus = length(max(bq, 0.0)) + min(max(bq.x, max(bq.y, bq.z)), 0.0);
    // Twin articulated sapphire solar panels
    vec3 sq = vec3(abs(q.x) - 0.68, abs(q.y), abs(q.z)) - vec3(0.42, 0.14, 0.015);
    float dWing = length(max(sq, 0.0)) + min(max(sq.x, max(sq.y, sq.z)), 0.0);
    // High-gain parabolic Ku-band dish
    float dDish = max(abs(length(q.xy) - 0.15) - 0.015, abs(q.z + 0.25) - 0.04);
    float d = min(dBus, min(dWing, dDish));
    if (d < 0.004 || tS > 5.0) {
      hit = step(d, 0.02);
      partId = d == dBus ? 1.0 : (d == dWing ? 2.0 : 3.0);
      hpS = q;
      break;
    }
    tS += max(d * 0.85, 0.015);
  }
  if (hit > 0.5) {
    float sheen = 0.6 + 0.4 * sin(hpS.x * 16.0 + hpS.y * 12.0);
    vec3 goldFoil = vec3(0.95, 0.72, 0.22) * (0.7 + 0.35 * fbm(hpS.xy * 18.0));
    float grid = step(0.12, fract(hpS.x * 12.0)) * step(0.12, fract(hpS.y * 14.0));
    vec3 solarBlue = vec3(0.06, 0.28, 0.68) * (0.4 + 0.6 * grid) + vec3(0.28, 0.78, 1.0) * sheen * 0.22;
    vec3 sCol = partId < 1.5 ? goldFoil : (partId < 2.5 ? solarBlue : vec3(0.82, 0.88, 0.94));
    col = mix(col, sCol * (0.75 + uEnergy * 0.45), 0.95);
  }

  // Animated Ku-band telemetry downlink laser fan pulsed by FFT
  if (uv.y < 0.10) {
    float cone = exp(-abs(uv.x) / max(0.03, (0.12 - uv.y) * 0.38) * 1.4);
    float spD = fft(clamp(abs(uv.y) * 1.8, 0.02, 0.92));
    float packet = smoothstep(0.4, 0.95, sin(uv.y * 44.0 + uTime * 9.0));
    col += vec3(0.24, 0.94, 1.0) * cone * (0.12 + packet * spD * 0.85 + uBass * 0.22);
  }

  vec3 mapped = acesToneMap(col * 1.08);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  tornado3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 0.72, 0.05 + uCam.y * 0.32, -2.55);
  vec3 rd = normalize(vec3(uv, 1.38));

  // Dramatic Great Plains supercell twilight sky + prairie horizon
  float flash = pow(max(0.0, uHigh * 0.85 + uBass * 0.60 - 0.22), 1.45);
  vec3 skyCol = mix(vec3(0.018, 0.028, 0.048), vec3(0.06, 0.085, 0.125), smoothstep(0.55, -0.35, uv.y));
  skyCol += vec3(0.28, 0.16, 0.08) * exp(-abs(uv.y + 0.36) * 8.0) * 0.45;
  vec3 col = skyCol;

  // Rotating volumetric EF-5 supercell mesocyclone funnel, mammatus wall cloud & spiral wind streamlines
  float t = 0.95;
  for (int i = 0; i < 44; i++) {
    vec3 p = ro + rd * t;
    float hNorm = clamp((p.y + 0.62) * 0.76, 0.0, 1.0);
    float bend = sin(p.y * 2.5 - uTime * 1.55) * (0.14 + uBass * 0.15) + cos(p.y * 1.3 + uTime * 0.7) * 0.06;
    float spH = fft(clamp(hNorm, 0.02, 0.94));
    float radTarget = mix(0.065, 0.72, pow(hNorm, 1.48)) + spH * 0.13;
    float dAxis = length(p.xz - vec2(bend, 0.0));
    float ang = atan(p.z, p.x - bend + 1e-5);
    float swirl = fbm3(vec3(ang * 2.6 + uTime * (4.4 - hNorm * 1.5) + p.y * 3.8, p.y * 4.2, dAxis * 4.2));
    float wall = exp(-abs(dAxis - radTarget) * (9.2 - swirl * 3.6));
    // Spiraling ionized acoustic barometric pressure ribbon around funnel
    float helix = pow(0.5 + 0.5 * sin(ang * 2.0 + p.y * 12.0 - uFlow * 5.2), 6.0) * exp(-abs(dAxis - (radTarget + 0.05)) * 18.0);
    // Overhead rotating mesocyclone mammatus canopy
    float deck = exp(-max(0.0, 0.40 - p.y) * 8.5) * fbm(p.xz * 2.6 + vec2(uTime * 0.32, -uTime * 0.18));
    float dens = wall * (0.45 + swirl * 0.95) + deck * 0.42;

    // Directional storm rim-lighting (cool steel shadow, warm prairie horizon under-glow, blue lightning flash)
    float rim = smoothstep(-0.2, 0.6, (p.x - bend) / (radTarget + 0.1));
    vec3 cloudTone = mix(vec3(0.11, 0.16, 0.24), vec3(0.46, 0.54, 0.66), swirl * 0.7 + rim * 0.35);
    cloudTone += vec3(0.32, 0.20, 0.12) * (1.0 - hNorm) * 0.38;
    vec3 boltGlow = vec3(0.58, 0.80, 1.0) * flash * (0.7 + swirl * 1.25);
    vec3 bandGlow = mix(vec3(0.28, 0.86, 1.0), vec3(0.95, 0.78, 0.42), spH) * helix * (0.35 + spH * 0.95);
    col += ((cloudTone + boltGlow) * dens * 0.072 + bandGlow * 0.085);
    t += 0.082;
  }

  // Procedural jagged fork lightning bolt crackling down the funnel flank on audio transients
  float boltX = 0.28 * sin(floor(uTime * 4.5) * 12.7) + 0.14 * fbm(vec2(uv.y * 8.5, floor(uTime * 4.5)));
  float boltMask = smoothstep(-0.36, 0.42, uv.y) * smoothstep(0.56, 0.35, uv.y);
  float boltCore = exp(-abs(uv.x - boltX) * 85.0) * boltMask * (0.15 + flash * 1.45);
  col += vec3(0.74, 0.90, 1.0) * boltCore;

  // Ground prairie plane + swirling dust debris collar + barometric shockwave ring
  if (uv.y < -0.36) {
    float gDepth = (-0.36 - uv.y) / 0.64;
    float prairie = fbm(vec2(uv.x * 6.0 / (gDepth + 0.12), 1.5 / (gDepth + 0.08) + uTime * 0.4));
    vec3 groundCol = mix(vec3(0.06, 0.055, 0.045), vec3(0.14, 0.12, 0.09), prairie);
    // Wet ground lightning & debris reflection
    groundCol += vec3(0.45, 0.62, 0.88) * flash * exp(-abs(uv.x) * 3.5) * 0.35;
    col = mix(col, groundCol, smoothstep(-0.36, -0.40, uv.y) * 0.88);
  }
  float debrisCollar = exp(-abs(uv.y + 0.38) * 26.0) * exp(-abs(uv.x) * 2.2);
  col += vec3(0.62, 0.48, 0.34) * debrisCollar * (0.48 + uBass * 1.05);

  col *= 1.0 - 0.18 * dot(uv, uv);
  vec3 mapped = acesToneMap(col * 1.06);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  caldera3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 1.0, 0.95 + uCam.y * 0.4, -2.5);
  vec3 rd = normalize(vec3(uv, 1.3));
  rd.yz *= rot2(-0.38 + uCam.y * 0.25);
  rd.xz *= rot2(uTime * 0.08 + uCam.x * 0.6);

  vec3 col = vec3(0.025, 0.008, 0.005);
  // Raymarch obsidian caldera crater rim above convective lava basin
  float t = 0.0;
  float hitType = 0.0;
  vec3 hp = vec3(0.0);
  for (int i = 0; i < 52; i++) {
    vec3 p = ro + rd * t;
    float r = length(p.xz);
    float ridge = ridged3(p * 1.45) * 0.48;
    float rimH = smoothstep(0.45, 1.25, r) * (0.65 + ridge) - 0.32;
    float dRock = p.y - rimH;
    float dLava = p.y + 0.24 - sin(r * 10.0 - uTime * 3.0) * (0.018 + uBass * 0.045);
    float d = min(dRock, dLava);
    if (d < 0.008 || t > 6.5) {
      if (d < 0.03) hitType = dLava <= dRock ? 2.0 : 1.0;
      hp = p;
      break;
    }
    t += max(d * 0.55, 0.025);
  }

  if (hitType > 1.5) {
    // Glowing convective crustal magma lake pulsed by FFT ring spectrum
    float rL = length(hp.xz);
    float sp = fft(clamp(rL * 0.75, 0.02, 0.94));
    float crack = smoothstep(0.44, 0.76, fbm(hp.xz * 4.5 + vec2(uTime * 0.14, -uTime * 0.09)) + sp * 0.42);
    vec3 lava = mix(vec3(0.14, 0.03, 0.02), vec3(1.0, 0.34, 0.04), crack);
    lava += vec3(1.0, 0.88, 0.35) * pow(crack, 2.2) * (1.2 + uBass * 1.4);
    col = mix(col, lava, exp(-t * 0.15));
  } else if (hitType > 0.5) {
    // Obsidian rock illuminated from beneath by glowing caldera floor
    float tex = ridged3(hp * 3.8);
    vec3 glow = vec3(1.0, 0.28, 0.04) * exp(-max(0.0, hp.y + 0.22) * 3.2) * (0.55 + uBass * 1.1);
    col = vec3(0.06, 0.04, 0.04) * (0.6 + tex) + glow;
  }

  // Rising volcanic ember sparks
  float sparks = step(0.972, hash21(floor(uv * vec2(85.0, 65.0) - vec2(0.0, uTime * 16.0))));
  col += vec3(1.0, 0.65, 0.18) * sparks * (0.55 + uEnergy * 1.2);

  vec3 mapped = acesToneMap(col * 1.08);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  clockwork3d: COMMON_HEADER + `
float sdGear3D(vec3 p, float rad, float teeth, float thick, float rot) {
  vec2 q = rot2(rot) * p.xy;
  float r = length(q);
  float a = atan(q.y, q.x + 1e-5);
  // Crisp involute gear tooth profile with rounded chamfer
  float tooth = smoothstep(-0.28, 0.28, sin(a * teeth)) * (rad * 0.115);
  float outerD = r - (rad + tooth);
  // 5 machined radial skeleton cutouts leaving sculpted horological spokes
  float spoke = abs(sin(a * 2.5)) * r - (rad * 0.095);
  float cutout = max(max(rad * 0.30 - r, r - rad * 0.74), -spoke);
  float bore = rad * 0.19 - r;
  float d2D = max(outerD, max(-cutout, bore));
  vec2 w = vec2(d2D, abs(p.z) - thick);
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - 0.007;
}

float clockMap(vec3 p, out float matId) {
  float tRate = uTime * 0.62 + uFlow * 0.28;
  // Recessed Côtes de Genève gunmetal mainplate
  float dPlate = 0.24 - p.z;
  matId = 0.0;
  float dMin = dPlate;

  // Gear 1: Large 18k Yellow-Gold Mainspring Wheel (left-center)
  float dG1 = sdGear3D(p - vec3(-0.34, 0.04, 0.06), 0.38, 22.0, 0.042, tRate);
  if (dG1 < dMin) { dMin = dG1; matId = 1.0; }

  // Gear 2: Brushed Rhodium-Steel Escape Wheel (right-lower, counter-meshed)
  float dG2 = sdGear3D(p - vec3(0.28, -0.14, 0.02), 0.30, 18.0, 0.038, -tRate * 1.222 + 0.16);
  if (dG2 < dMin) { dMin = dG2; matId = 2.0; }

  // Gear 3: 18k Rose-Gold Tourbillon Fourth Wheel (upper-right)
  float dG3 = sdGear3D(p - vec3(0.16, 0.36, -0.02), 0.22, 14.0, 0.036, tRate * 1.571);
  if (dG3 < dMin) { dMin = dG3; matId = 3.0; }

  // Sculpted bevel-chamfered horological bridge strut arching across the train
  vec3 bp = p - vec3(-0.04, 0.12, -0.085);
  bp.xy *= rot2(-0.38);
  vec3 bd = abs(bp) - vec3(0.46, 0.048, 0.022);
  float dBridge = length(max(bd, 0.0)) + min(max(bd.x, max(bd.y, bd.z)), 0.0) - 0.008;
  if (dBridge < dMin) { dMin = dBridge; matId = 4.0; }

  // 3 Synthetic Pigeon-Blood Ruby Jewel Bearings seated at each gear arbor
  float dJ1 = length(p - vec3(-0.34, 0.04, -0.015)) - 0.062;
  float dJ2 = length(p - vec3(0.28, -0.14, -0.042)) - 0.052;
  float dJ3 = length(p - vec3(0.16, 0.36, -0.078)) - 0.044;
  float dJewels = min(dJ1, min(dJ2, dJ3));
  if (dJewels < dMin) { dMin = dJewels; matId = 5.0; }

  // Blued-steel oscillating Breguet balance rim around the main tourbillon wheel
  float balAngle = sin(uTime * 4.2 + uBass * 1.6) * 0.85;
  vec3 balP = p - vec3(-0.34, 0.04, -0.075);
  balP.xy *= rot2(balAngle);
  float dBalRim = length(vec2(length(balP.xy) - 0.27, balP.z)) - 0.014;
  float dBalArm = max(abs(balP.y) - 0.012, max(abs(balP.x) - 0.27, abs(balP.z) - 0.010));
  float dBal = min(dBalRim, dBalArm);
  if (dBal < dMin) { dMin = dBal; matId = 6.0; }

  return dMin;
}

vec3 clockNormal(vec3 p) {
  vec2 e = vec2(0.003, 0.0);
  float m;
  return normalize(vec3(
    clockMap(p + e.xyy, m) - clockMap(p - e.xyy, m),
    clockMap(p + e.yxy, m) - clockMap(p - e.yxy, m),
    clockMap(p + e.yyx, m) - clockMap(p - e.yyx, m)
  ));
}

float clockShadow(vec3 ro, vec3 rd) {
  float res = 1.0;
  float t = 0.025;
  float m;
  for (int i = 0; i < 16; i++) {
    float h = clockMap(ro + rd * t, m);
    res = min(res, 10.0 * h / t);
    t += clamp(h, 0.02, 0.12);
    if (res < 0.05 || t > 1.2) break;
  }
  return clamp(res, 0.15, 1.0);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  // Macro horological watchmaker 3/4 camera angle
  float yaw = 0.16 + uCam.x * 0.42 + sin(uTime * 0.25) * 0.07;
  float pitch = -0.14 + uCam.y * 0.30 + cos(uTime * 0.21) * 0.05;
  vec3 ro = vec3(sin(yaw) * 1.58, sin(pitch) * 1.35, -cos(yaw) * 1.58);
  vec3 target = vec3(0.0, 0.03, 0.05);
  vec3 fwd = normalize(target - ro);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
  vec3 up = cross(fwd, right);
  vec3 rd = normalize(fwd * 1.55 + right * uv.x + up * uv.y);

  vec3 col = vec3(0.012, 0.011, 0.010);
  float t = 0.1;
  bool hit = false;
  float matId = 0.0;
  for (int i = 0; i < 64; i++) {
    vec3 p = ro + rd * t;
    float d = clockMap(p, matId);
    if (d < 0.002) { hit = true; break; }
    if (t > 4.5) break;
    t += clamp(d * 0.78, 0.006, 0.16);
  }

  if (hit) {
    vec3 hp = ro + rd * t;
    vec3 n = clockNormal(hp);
    vec3 keyL = normalize(vec3(-0.55, 0.68, -0.75));
    vec3 rimL = normalize(vec3(0.72, -0.35, -0.58));
    float sh = clockShadow(hp + n * 0.008, keyL);
    float diff1 = max(dot(n, keyL), 0.0) * sh;
    float diff2 = max(dot(n, rimL), 0.0);
    float spec1 = pow(max(dot(reflect(-keyL, n), -rd), 0.0), 64.0) * sh;
    float spec2 = pow(max(dot(reflect(-rimL, n), -rd), 0.0), 32.0);
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.2);

    // Anisotropic brushed Côtes de Genève stripes & circular graining micro-sheen
    float geneve = 0.55 + 0.45 * sin(hp.x * 58.0 + sin(hp.y * 8.0) * 1.2);
    float radialGrain = 0.65 + 0.35 * sin(length(hp.xy) * 140.0);

    vec3 baseCol = vec3(0.036, 0.040, 0.052) * (0.58 + 0.42 * geneve);
    vec3 specTint = vec3(0.62, 0.68, 0.78);
    float metallic = 0.85;

    if (matId < 0.5) {
      // Dark Anthracite Gunmetal Côtes de Genève Mainplate
      baseCol = vec3(0.036, 0.040, 0.052) * (0.58 + 0.42 * geneve);
      specTint = vec3(0.50, 0.58, 0.70);
      metallic = 0.65;
    } else if (matId < 1.5) {
      // 18k Yellow Gold Gear
      baseCol = vec3(0.95, 0.68, 0.18) * (0.76 + 0.24 * radialGrain);
      specTint = vec3(1.0, 0.88, 0.48);
    } else if (matId < 2.5) {
      // Brushed Rhodium Steel Escape Wheel
      baseCol = vec3(0.56, 0.62, 0.70) * (0.76 + 0.24 * radialGrain);
      specTint = vec3(0.92, 0.96, 1.0);
    } else if (matId < 3.5) {
      // 18k Rose Gold Wheel
      baseCol = vec3(0.88, 0.44, 0.28) * (0.76 + 0.24 * radialGrain);
      specTint = vec3(1.0, 0.78, 0.62);
    } else if (matId < 4.5) {
      // Chamfered Anthracite Geneva-Stripe Bridge Plate with Blued End-Screws
      baseCol = vec3(0.18, 0.21, 0.27) * (0.68 + 0.32 * geneve);
      specTint = vec3(0.90, 0.94, 1.0);
      vec3 bpLocal = hp - vec3(-0.04, 0.12, -0.085);
      bpLocal.xy *= rot2(-0.38);
      float screwD = min(length(bpLocal.xy - vec2(-0.37, 0.0)), length(bpLocal.xy - vec2(0.37, 0.0)));
      if (screwD < 0.026) {
        baseCol = vec3(0.06, 0.22, 0.68);
        specTint = vec3(0.55, 0.85, 1.0);
        if (abs(bpLocal.y) < 0.004) baseCol *= 0.25;
      }
    } else if (matId < 5.5) {
      // Deep Pigeon-Blood Corundum Ruby Jewel Bearing
      baseCol = vec3(0.52, 0.015, 0.09);
      specTint = vec3(1.0, 0.86, 0.90);
      metallic = 0.35;
      float internalGlow = pow(max(0.0, dot(n, -rd)), 1.6);
      col = baseCol * (0.35 + diff1 * 1.15)
          + vec3(0.92, 0.06, 0.20) * internalGlow * (0.45 + uBass * 0.75)
          + specTint * (pow(max(dot(reflect(-keyL, n), -rd), 0.0), 96.0) * 3.0 + fres * 0.35);
    } else {
      // Heat-Blued Steel Balance Wheel
      baseCol = vec3(0.06, 0.24, 0.68);
      specTint = vec3(0.55, 0.86, 1.0);
    }

    if (matId < 4.8 || matId > 5.2) {
      col = baseCol * (0.16 + diff1 * 1.15 + diff2 * 0.36)
          + specTint * (spec1 * 1.65 + spec2 * 0.55 + fres * 0.45 * metallic);
    }

    // Glowing blued-steel harmonic hairspring coil recessed cleanly UNDER the horological bridge
    vec2 bp = hp.xy - vec2(-0.34, 0.04);
    float br = length(bp);
    if (abs(matId - 4.0) > 0.5 && br > 0.06 && br < 0.24 && abs(hp.z - 0.04) < 0.22) {
      float ba = atan(bp.y, bp.x + 1e-5);
      float spW = fft(clamp(br * 3.5, 0.02, 0.94));
      float coil = exp(-abs(fract(br * 28.0 - ba / 6.28318 + wave(0.25) * 0.35) - 0.5) * 20.0);
      col += vec3(0.28, 0.78, 1.0) * coil * (0.55 + spW * 1.35);
    }
  }

  // Subtle anti-reflective domed sapphire crystal diagonal glare across the movement
  float crystalGlare = exp(-pow((uv.x * 0.65 + uv.y * 0.76 - 0.26) * 5.2, 2.0)) * 0.075;
  col += vec3(0.68, 0.84, 1.0) * crystalGlare;

  if (uShowEqLine > 0.5) {
    float spEq = fft(clamp(uv.x * 0.55 + 0.5, 0.02, 0.98));
    float yEq = -0.41 + spEq * 0.075;
    col += vec3(1.0, 0.78, 0.34) * exp(-abs(uv.y - yEq) * 145.0) * (0.40 + spEq * 0.72);
  }

  col *= 1.0 - 0.22 * dot(uv, uv);
  vec3 mapped = acesToneMap(col * 1.08);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  geode3d: COMMON_HEADER + `
float geodeMap(vec3 p, out vec2 cid) {
  float ang = atan(p.y, p.x + 1e-5);
  vec2 g = vec2(ang * 2.8648, p.z * 2.1);
  vec2 fl = floor(g);
  vec2 fr = fract(g) - 0.5;
  cid = hash22(fl);
  // Crisp hexagonal pyramid crystal termination pointing inward
  float hex = max(abs(fr.x) * 0.866 + abs(fr.y) * 0.5, abs(fr.y));
  float spireLen = 0.22 + cid.x * 0.36 + fft(clamp(cid.y, 0.04, 0.92)) * 0.14;
  return (1.38 - length(p.xy)) + (hex - 0.28) * 0.72 - spireLen;
}
vec3 geodeNormal(vec3 p) {
  vec2 e = vec2(0.003, 0.0);
  vec2 d;
  return normalize(vec3(
    geodeMap(p + e.xyy, d) - geodeMap(p - e.xyy, d),
    geodeMap(p + e.yxy, d) - geodeMap(p - e.yxy, d),
    geodeMap(p + e.yyx, d) - geodeMap(p - e.yyx, d)
  ));
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 0.35, uCam.y * 0.28, -2.0 + uTime * 0.22);
  vec3 rd = normalize(vec3(uv, 1.32));
  rd.xz *= rot2(sin(uTime * 0.20) * 0.24 + uCam.x * 0.35);

  float t = 0.25;
  bool hit = false;
  vec2 cid = vec2(0.5);
  for (int i = 0; i < 48; i++) {
    vec3 p = ro + rd * t;
    float d = geodeMap(p, cid);
    if (d < 0.004) { hit = true; break; }
    if (t > 6.5) break;
    t += max(0.015, d * 0.55);
  }

  vec3 col = vec3(0.012, 0.005, 0.025);
  if (hit) {
    vec3 hp = ro + rd * t;
    vec3 n = geodeNormal(hp);
    vec3 l1 = normalize(vec3(0.45, 0.65, -0.6));
    vec3 l2 = normalize(vec3(-0.6, -0.25, -0.75));
    float diff1 = max(dot(n, l1), 0.0);
    float diff2 = max(dot(n, l2), 0.0);
    float spec1 = pow(max(dot(reflect(-l1, n), -rd), 0.0), 64.0);
    float spec2 = pow(max(dot(reflect(-l2, n), -rd), 0.0), 42.0);
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
    float sp = fft(clamp(cid.x, 0.04, 0.92));
    vec3 base = mix(vec3(0.28, 0.06, 0.56), vec3(0.72, 0.18, 0.86), cid.y);
    vec3 inner = mix(vec3(0.95, 0.42, 0.96), vec3(0.32, 0.92, 1.0), smoothstep(0.55, 0.95, sp));
    col = base * (0.18 + diff1 * 0.95 + diff2 * 0.45)
        + inner * fres * (0.65 + sp * 1.25 + uBass * 0.35)
        + vec3(1.0, 0.92, 1.0) * (spec1 * 1.4 + spec2 * 0.75);
    col *= exp(-t * 0.24);
  }

  float sparkle = smoothstep(0.982, 0.999, hash21(floor(uv * 110.0) + floor(uTime * 5.0)));
  col += vec3(1.0, 0.88, 1.0) * sparkle * (0.35 + uHigh * 1.2);
  gl_FragColor = vec4(acesToneMap(col * 1.12), 1.0);
}
`,

  monorail3d: COMMON_HEADER + `
float monoMap(vec3 p, out float matId, out vec2 bldId) {
  float bend = sin(p.z * 0.06) * 0.65;
  float rx = p.x - bend;

  // 1. Elevated brutalist concrete maglev viaduct deck + side parapet walls
  vec2 deckD = abs(vec2(rx, p.y + 0.72)) - vec2(0.76, 0.14);
  float dDeck = length(max(deckD, 0.0)) + min(max(deckD.x, deckD.y), 0.0);
  vec2 paraD = abs(vec2(abs(rx) - 0.72, p.y + 0.52)) - vec2(0.06, 0.11);
  float dPara = length(max(paraD, 0.0)) + min(max(paraD.x, paraD.y), 0.0);
  float pz = fract(p.z * 0.20) - 0.5;
  vec3 pierD = abs(vec3(rx, p.y + 1.85, pz * 5.0)) - vec3(0.28, 1.1, 0.24);
  float dPier = length(max(pierD, 0.0)) + min(max(pierD.x, max(pierD.y, pierD.z)), 0.0);
  float dViaduct = min(min(dDeck, dPara), dPier);

  // 2. Central linear-induction guideway beam + sleek overhead catenary gantry arches
  vec2 beamD = abs(vec2(rx, p.y + 0.50)) - vec2(0.14, 0.08);
  float dBeam = length(max(beamD, 0.0)) + min(max(beamD.x, beamD.y), 0.0);
  float gz = fract(p.z * 0.14) - 0.5;
  float dGantryPost = length(max(abs(vec3(abs(rx) - 0.84, p.y - 0.18, gz * 7.14)) - vec3(0.055, 0.74, 0.055), 0.0));
  float dGantryBar = length(max(abs(vec3(rx, p.y - 0.92, gz * 7.14)) - vec3(0.88, 0.05, 0.055), 0.0));
  float dStruct = min(dBeam, min(dGantryPost, dGantryBar));

  // 3. Speeding aerodynamic Neo-Tokyo Maglev Express gliding down the guideway ahead of the camera
  float camZ = uFlow * 2.2;
  float trainHeadZ = camZ + 5.8 + sin(uTime * 0.65) * 1.4;
  vec3 tp = vec3(rx, p.y + 0.24, p.z - trainHeadZ);
  float noseTaper = clamp(1.0 - max(0.0, abs(tp.z) - 2.0) * 0.45, 0.18, 1.0);
  vec3 trD = abs(tp) - vec3(0.24 * noseTaper, 0.17 * noseTaper, 3.0);
  float dTrain = length(max(trD, 0.0)) + min(max(trD.x, max(trD.y, trD.z)), 0.0) - 0.035;

  // 4. Clean continuous symmetric Neo-Tokyo skyscraper rows flanking the corridor (zero domain-jump slicing)
  float sideSign = rx < 0.0 ? -1.0 : 1.0;
  float cellZ = floor(p.z * 0.25);
  float locZ = (fract(p.z * 0.25) - 0.5) * 4.0;
  vec2 bCell = vec2(sideSign, cellZ);
  float hSeed = hash(bCell + vec2(3.7, 9.1));
  float bHeight = 2.6 + hSeed * 3.8;
  float setback = 2.85 + hash(bCell + vec2(11.3, 2.4)) * 0.35;
  vec3 bD = abs(vec3(abs(rx) - setback, p.y - (bHeight * 0.5 - 1.6), locZ)) - vec3(0.95, bHeight * 0.5, 1.32);
  float dBld = length(max(bD, 0.0)) + min(max(bD.x, max(bD.y, bD.z)), 0.0);

  matId = 1.0;
  bldId = bCell;
  float dMin = dViaduct;
  if (dStruct < dMin) { dMin = dStruct; matId = 2.0; }
  if (dTrain < dMin) { dMin = dTrain; matId = 3.0; }
  if (dBld < dMin) { dMin = dBld; matId = 4.0; }
  return dMin;
}

vec3 monoNormal(vec3 p) {
  vec2 e = vec2(0.010, 0.0);
  float m; vec2 b;
  return normalize(vec3(
    monoMap(p + e.xyy, m, b) - monoMap(p - e.xyy, m, b),
    monoMap(p + e.yxy, m, b) - monoMap(p - e.yxy, m, b),
    monoMap(p + e.yyx, m, b) - monoMap(p - e.yyx, m, b)
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float camZ = uFlow * 2.2;
  float camBend = sin(camZ * 0.06) * 0.65;
  vec3 ro = vec3(camBend + uCam.x * 0.42, 0.42 + uCam.y * 0.34, camZ);
  vec3 rd = normalize(vec3(uv, 1.36));
  rd.xz *= rot2(uCam.x * 0.30 - cos(camZ * 0.06) * 0.05);
  rd.yz *= rot2(-0.14 - uCam.y * 0.20);

  // Rainy Neo-Tokyo midnight indigo-magenta atmospheric haze
  vec3 skyCol = mix(vec3(0.052, 0.018, 0.095), vec3(0.005, 0.012, 0.032), smoothstep(-0.1, 0.65, rd.y));
  skyCol += vec3(0.05, 0.22, 0.36) * exp(-abs(rd.y - 0.01) * 7.5);
  vec3 col = skyCol;

  float t = 0.25;
  bool hit = false;
  float matId = 0.0;
  vec2 bldId = vec2(0.0);
  for (int i = 0; i < 68; i++) {
    vec3 p = ro + rd * t;
    float d = monoMap(p, matId, bldId);
    if (d < 0.005) { hit = true; break; }
    if (t > 26.0) break;
    t += clamp(d * 0.52, 0.012, 0.38);
  }

  if (hit) {
    vec3 hp = ro + rd * t;
    vec3 n = monoNormal(hp);
    float bend = sin(hp.z * 0.06) * 0.65;
    float rx = hp.x - bend;
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
    float spZ = fft(clamp(fract(hp.z * 0.06), 0.02, 0.94));
    vec3 surf = vec3(0.02, 0.028, 0.045);

    if (matId < 1.5) {
      // Wet rain-slick concrete viaduct reflecting cyan/magenta guideway rails
      float railGlow = exp(-abs(abs(rx) - 0.20) * 26.0);
      float edgeStrip = exp(-abs(abs(rx) - 0.66) * 32.0);
      float wetNoise = noise(vec2(rx * 5.0, hp.z * 1.4));
      surf = vec3(0.022, 0.028, 0.044) * (0.72 + 0.28 * wetNoise);
      surf += vec3(0.08, 0.90, 1.0) * railGlow * (1.25 + uBass * 1.4 + spZ * 0.9);
      surf += vec3(1.0, 0.22, 0.65) * edgeStrip * (0.75 + uMid * 0.85);
      surf += vec3(0.18, 0.56, 0.92) * fres * 0.45 * wetNoise;
    } else if (matId < 2.5) {
      // Electromagnetic induction beam & gantry arches with pulsing linear-motor coils
      float coil = smoothstep(0.55, 0.95, sin(hp.z * 14.0 - uFlow * 12.0));
      surf = vec3(0.032, 0.042, 0.064) + vec3(0.10, 0.92, 1.0) * coil * (0.85 + uBass * 1.2);
      surf += vec3(0.95, 0.28, 0.72) * step(0.84, hp.y) * (0.7 + uHigh * 0.9);
    } else if (matId < 3.5) {
      // Sleek pearlescent metallic maglev fuselage with illuminated panoramic cabin windows & red taillights
      float trainHeadZ = camZ + 5.8 + sin(uTime * 0.65) * 1.4;
      float tz = hp.z - trainHeadZ;
      float winBand = smoothstep(0.05, 0.01, abs(hp.y + 0.20)) * step(abs(tz), 2.25) * step(0.18, fract(tz * 2.2));
      float tailGlow = exp(-abs(tz + 2.95) * 5.0) * smoothstep(0.24, 0.04, abs(rx));
      surf = vec3(0.14, 0.18, 0.26) + vec3(0.55, 0.85, 1.0) * fres * 1.35;
      surf += vec3(0.85, 0.96, 1.0) * winBand * 1.6;
      surf += vec3(1.0, 0.14, 0.36) * tailGlow * (2.6 + uBass * 1.8);
    } else {
      // Crisp 3D Neo-Tokyo glass skyscrapers with luminous office grids & vertical neon lightboxes
      float bSp = fft(clamp(hash(bldId + vec2(1.9, 5.3)), 0.04, 0.94));
      float winZ = smoothstep(0.18, 0.24, fract(hp.z * 2.6)) * smoothstep(0.88, 0.82, fract(hp.z * 2.6));
      float winY = smoothstep(0.24, 0.30, fract(hp.y * 4.2)) * smoothstep(0.86, 0.80, fract(hp.y * 4.2));
      float winRand = hash(floor(vec2(hp.z * 2.6, hp.y * 4.2)) + bldId * 7.0);
      float lit = step(0.46 - bSp * 0.26, winRand) * winZ * winY;
      vec3 neon = hash(bldId) > 0.5 ? vec3(0.10, 0.88, 1.0) : vec3(1.0, 0.24, 0.64);
      float cornerAccent = smoothstep(0.82, 0.98, abs(sin(hp.z * 1.57))) * step(-0.5, hp.y) * step(abs(n.x), 0.95);
      surf = vec3(0.012, 0.018, 0.036) + neon * (lit * (0.72 + bSp * 0.95) + cornerAccent * 0.55);
      surf += vec3(0.16, 0.38, 0.68) * fres * 0.32;
    }

    float fog = exp(-t * 0.075);
    col = mix(skyCol, surf, fog);
  }

  // Fine cinema diagonal rain streaks catching subtle cyan/magenta cyberpunk bloom
  vec2 rainUv = uv * vec2(1.0, 0.28) + vec2(uv.y * 0.12, uTime * 2.8);
  vec2 rGrid = vec2(220.0, 32.0);
  float rCell = hash21(floor(rainUv * rGrid));
  vec2 rLoc = fract(rainUv * rGrid) - 0.5;
  float rStreak = step(0.968, rCell) * exp(-abs(rLoc.x) * 28.0) * smoothstep(0.5, 0.0, abs(rLoc.y));
  col += vec3(0.45, 0.82, 1.0) * rStreak * (0.26 + uHigh * 0.30);

  if (uShowEqLine > 0.5) {
    float spEq = fft(clamp(uv.x * 0.55 + 0.5, 0.02, 0.98));
    float yEq = -0.41 + spEq * 0.08;
    col += mix(vec3(0.12, 0.92, 1.0), vec3(1.0, 0.26, 0.68), spEq) * exp(-abs(uv.y - yEq) * 145.0) * (0.40 + spEq * 0.75);
  }

  col *= 1.0 - 0.20 * dot(uv, uv);
  vec3 mapped = acesToneMap(col * 1.08);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  solarsail3d: COMMON_HEADER + `
void main() {
  float px = 1.6 / min(uRes.x, uRes.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + vec2(uCam.x * 0.16, -uCam.y * 0.10);

  // Deep interstellar cosmos + razor-sharp stars + distant blue-white Dyson laser array
  vec3 col = vec3(0.003, 0.005, 0.014) + starField(p * 2.3) * 0.85;
  vec2 sunC = vec2(-0.56, 0.28);
  float dSun = length(p - sunC);
  col += vec3(0.35, 0.78, 1.0) * exp(-dSun * 7.5) * (0.55 + uBass * 0.45);
  col += vec3(1.0, 0.96, 0.88) * exp(-dSun * 38.0) * 1.3;
  // Tight collimated propulsion laser beam from distant array to sail hub
  vec2 beamDir = normalize(vec2(0.0, 0.0) - sunC);
  float proj = dot(p - sunC, beamDir);
  float perp = abs(dot(p - sunC, vec2(-beamDir.y, beamDir.x)));
  float beam = exp(-perp * 150.0) * smoothstep(0.0, 0.08, proj) * smoothstep(length(sunC) + 0.02, length(sunC) - 0.04, proj);
  col += vec3(0.36, 0.86, 1.0) * beam * (0.45 + uEnergy * 0.75);

  // Perspective-tilted octagonal Kapton gold-foil solar sail (4 crisp quadrant membranes)
  vec2 sp = rot2(0.14 + sin(uTime * 0.22) * 0.05) * (p - vec2(0.06, -0.02));
  sp.x *= 1.18;
  float sailD = abs(sp.x) * 0.86 + abs(sp.y) * 0.94;
  float sailR = 0.46 + wave(clamp(sp.x + 0.5, 0.02, 0.98)) * 0.018 * (0.3 + uBass);
  float sailMask = 1.0 - smoothstep(sailR - px, sailR + px, sailD);
  if (sailMask > 0.001) {
    // Micro-faceted Kapton thermal creases & metallic specular reflections
    vec2 cell = fract(sp * 9.0) - 0.5;
    float seam = smoothstep(0.46, 0.50, max(abs(cell.x), abs(cell.y)));
    float band = fft(clamp(sailD * 1.9, 0.03, 0.92));
    float wrinkle = sin((abs(sp.x) - abs(sp.y)) * 34.0 + fbm(sp * 8.0 + uTime * 0.25) * 3.5);
    vec3 n = normalize(vec3(sp.x * 1.6 + wrinkle * 0.14, sp.y * 1.6 - wrinkle * 0.14, 1.0));
    vec3 lDir = normalize(vec3(-0.62, 0.48, 0.62));
    float diff = max(dot(n, lDir), 0.0);
    float spec = pow(max(dot(reflect(-lDir, n), vec3(0.0, 0.0, 1.0)), 0.0), 36.0);
    // Warm Kapton copper-gold foil with subtle iridescent cyan photonic sheen
    vec3 foil = mix(vec3(0.34, 0.18, 0.03), vec3(0.92, 0.64, 0.18), 0.32 + diff * 0.68);
    foil = mix(foil, vec3(0.24, 0.72, 0.95), smoothstep(0.55, 1.0, abs(wrinkle)) * (0.14 + band * 0.34));
    foil *= (1.0 - seam * 0.35);
    foil += vec3(1.0, 0.92, 0.72) * spec * (0.65 + uHigh * 0.65);
    // Dark graphite-carbon structural cross-spars & central payload bus
    float spar = 1.0 - smoothstep(0.004, 0.009, min(abs(sp.x), abs(sp.y)));
    float hub = 1.0 - smoothstep(0.042, 0.048, length(sp));
    foil = mix(foil, vec3(0.08, 0.10, 0.14), max(spar * 0.85, hub * 0.92));
    foil += vec3(0.36, 0.88, 1.0) * exp(-length(sp) * 38.0) * (0.6 + uBass * 0.8);
    col = mix(col, foil, sailMask);
  }
  // Crisp thin metallic rim edge around sail perimeter
  col += vec3(1.0, 0.78, 0.34) * exp(-abs(sailD - sailR) * 180.0) * (0.48 + uHigh * 0.45);

  gl_FragColor = vec4(acesToneMap(col * 1.02), 1.0);
}
`,

  gargantua3d: COMMON_HEADER + `
void main() {
  float px = 1.6 / min(uRes.x, uRes.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + vec2(uCam.x * 0.16, -uCam.y * 0.10);
  // Subtle relativistic orbital tilt
  p = rot2(-0.08 + uCam.x * 0.06) * p;
  float r = length(p);
  float bhR = 0.205;

  // Gravitational Einstein-ring deflection of background starfield
  float bend = 0.052 / max(0.045, r * r);
  vec2 lensedUv = p * (1.0 - bend * 0.52);
  vec3 col = vec3(0.001, 0.002, 0.006) + starField(lensedUv * 2.2) * 0.85;

  // Doppler-beamed relativistic accretion plasma color (hot blue-white approaching left, amber-crimson receding right)
  float doppler = clamp(0.92 - p.x * 0.95, 0.24, 1.75);
  vec2 eq = vec2(p.x, p.y * 5.2);
  float rEq = length(eq);
  float angEq = atan(eq.y, eq.x + 1e-5);
  float spEq = fft(clamp((rEq - 0.21) * 1.35, 0.02, 0.94));
  float fil1 = fbm(vec2(rEq * 15.0, angEq * 3.0 + uTime * 2.4));
  float fil2 = fbm(vec2(rEq * 32.0 - uTime * 1.2, angEq * 6.0 + uTime * 3.6));
  float streaks = 0.55 * fil1 + 0.45 * fil2;
  vec3 plasma = mix(vec3(1.0, 0.26, 0.04), vec3(1.0, 0.86, 0.54), streaks);
  plasma = mix(plasma, vec3(0.66, 0.88, 1.0), smoothstep(1.08, 1.65, doppler));

  // Gravitationally lensed upper & lower secondary arches of far-side accretion disk
  float angP = atan(p.y, p.x + 1e-5);
  float archTurb = fbm(vec2(r * 24.0, angP * 4.0 - uTime * 2.0));
  float archMask = exp(-abs(r - (bhR + 0.058 + uBass * 0.015)) * 26.0)
                 * smoothstep(0.02, 0.14, abs(p.y));
  float archFine = exp(-abs(r - (bhR + 0.028)) * 68.0) * smoothstep(0.01, 0.08, abs(p.y));
  col += plasma * (archMask * (0.85 + archTurb * 1.2) + archFine * 1.1) * doppler;

  // Razor-sharp black hole shadow (event horizon)
  float holeMask = smoothstep(bhR - px, bhR + px, r);
  col *= holeMask;

  // Equatorial accretion disk crossing cleanly IN FRONT of shadow with fine shear rings
  float diskMask = smoothstep(0.19, 0.23, rEq) * exp(-max(0.0, rEq - 0.26) * 3.6);
  float shear = 0.65 + 0.35 * sin(rEq * 92.0 - uTime * 4.0);
  float frontDisk = (p.y < 0.028 ? 1.0 : holeMask) * diskMask;
  col += plasma * frontDisk * shear * (0.95 + streaks * 1.15 + spEq * 1.35 + uBass * 0.45) * doppler;

  // Blazing razor-thin photon sphere ring
  float photonRing = exp(-abs(r - (bhR + 0.005)) * 185.0);
  col += vec3(1.0, 0.94, 0.78) * photonRing * (1.8 + uBass * 1.1) * (0.75 + 0.35 * doppler);

  gl_FragColor = vec4(acesToneMap(col * 1.05), 1.0);
}
`,

  mandelbulb3d: COMMON_HEADER + `
float mbDE(vec3 pos, float power, out float trap) {
  vec3 z = pos;
  float dr = 1.0;
  float r = 0.0;
  trap = 1e6;
  for (int i = 0; i < 8; i++) {
    r = length(z);
    if (r > 2.2) break;
    trap = min(trap, r);
    float theta = acos(clamp(z.z / max(r, 0.0001), -1.0, 1.0));
    float phi = atan(z.y, z.x);
    dr = pow(r, power - 1.0) * power * dr + 1.0;
    float zr = pow(r, power);
    theta *= power;
    phi *= power;
    z = zr * vec3(sin(theta) * cos(phi), sin(phi) * sin(theta), cos(theta)) + pos;
  }
  return 0.5 * log(max(r, 0.0001)) * r / max(dr, 0.0001);
}
vec3 mbNormal(vec3 p, float power) {
  vec2 e = vec2(0.0016, 0.0);
  float tr;
  return normalize(vec3(
    mbDE(p + e.xyy, power, tr) - mbDE(p - e.xyy, power, tr),
    mbDE(p + e.yxy, power, tr) - mbDE(p - e.yxy, power, tr),
    mbDE(p + e.yyx, power, tr) - mbDE(p - e.yyx, power, tr)
  ));
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float ang = uTime * 0.22 + uCam.x * 1.4;
  vec3 ro = vec3(sin(ang) * 2.35, 0.22 + uCam.y * 0.85, cos(ang) * 2.35);
  vec3 fw = normalize(-ro);
  vec3 rt = normalize(cross(vec3(0.0, 1.0, 0.0), fw));
  vec3 up = cross(fw, rt);
  vec3 rd = normalize(fw * 1.55 + rt * uv.x + up * uv.y);

  float power = 7.2 + sin(uTime * 0.35) * 1.1 + uBass * 1.6;
  float t = 0.0, trap = 1.0;
  float steps = 0.0;
  bool hit = false;
  for (int i = 0; i < 64; i++) {
    vec3 p = ro + rd * t;
    float d = mbDE(p, power, trap);
    steps = float(i);
    if (d < 0.0014) { hit = true; break; }
    if (t > 4.6) break;
    t += d * 0.82;
  }

  // Deep obsidian gallery backdrop with subtle rim vignette
  vec3 col = mix(vec3(0.008, 0.012, 0.026), vec3(0.002, 0.004, 0.010), length(uv));
  if (hit) {
    vec3 hp = ro + rd * t;
    vec3 n = mbNormal(hp, power);
    float ao = clamp(1.0 - steps / 62.0, 0.08, 1.0);
    vec3 keyL = normalize(vec3(0.65, 0.75, 0.45));
    vec3 fillL = normalize(vec3(-0.7, -0.2, -0.6));
    float diffK = max(dot(n, keyL), 0.0);
    float diffF = max(dot(n, fillL), 0.0);
    float spec = pow(max(dot(reflect(-keyL, n), -rd), 0.0), 42.0);
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
    float fv = fft(clamp(trap, 0.04, 0.92));

    // Iridescent metallic bronze-to-cobalt sculpture palette with glowing recessed crevices
    vec3 albedo = mix(vec3(0.14, 0.64, 0.96), vec3(0.95, 0.42, 0.24), clamp(trap * 1.25, 0.0, 1.0));
    albedo = mix(albedo, vec3(0.96, 0.82, 0.56), smoothstep(0.65, 1.0, trap));
    col = albedo * (0.10 + diffK * 1.05 + diffF * 0.35) * ao
        + vec3(0.95, 0.97, 1.0) * spec * ao * 0.95
        + mix(vec3(0.24, 0.86, 1.0), vec3(1.0, 0.48, 0.78), fv) * fres * (0.55 + fv * 0.95);
    // Warm incandescent subsurface glow inside deep fractal cavities
    col += vec3(1.0, 0.42, 0.16) * (1.0 - ao) * (0.28 + uBass * 0.65);
  } else {
    float glow = exp(-steps * 0.045);
    col += vec3(0.10, 0.32, 0.55) * (1.0 - glow) * (0.18 + uEnergy * 0.25);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.10), 1.0);
}
`,

  coralreef3d: COMMON_HEADER + `
void main() {
  float px = 1.6 / min(uRes.x, uRes.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + vec2(uCam.x * 0.14, -uCam.y * 0.10);

  // Pelagic sunlit ocean cathedral gradient (surface turquoise fading into cobalt abyss)
  vec3 col = mix(vec3(0.004, 0.022, 0.056), vec3(0.020, 0.20, 0.32), smoothstep(-0.46, 0.52, p.y));
  // Overhead Snell's window & rippling sunlit water surface
  float surf = smoothstep(0.32, 0.56, p.y);
  float surfRip = 0.5 + 0.5 * sin(p.x * 18.0 + fbm(vec2(p.x * 5.0, uTime * 0.45)) * 4.5);
  col += vec3(0.28, 0.86, 0.96) * surf * (0.28 + surfRip * 0.34);

  // Dramatic diagonal volumetric underwater god-rays streaming from Snell's window
  float rayCoord = p.x * 1.15 - p.y * 0.42;
  float r1 = pow(max(0.0, sin(rayCoord * 12.0 + uTime * 0.35 + fbm(vec2(rayCoord * 3.0, uTime * 0.15)) * 2.2)), 4.0);
  float r2 = pow(max(0.0, sin(rayCoord * 23.0 - uTime * 0.25 + 1.4)), 5.0);
  float rayFade = smoothstep(-0.36, 0.48, p.y) * smoothstep(0.95, 0.10, abs(p.x));
  col += vec3(0.24, 0.86, 0.96) * (r1 * 0.26 + r2 * 0.14) * rayFade * (0.75 + uEnergy * 0.65);

  // Perspective sunlit limestone & white-sand seafloor with crisp double-layer Voronoi caustic net
  float floorY = -0.18 + fbm(vec2(p.x * 2.2 + 1.5, 0.5)) * 0.08 - 0.04;
  if (p.y < floorY) {
    float dep = max(0.02, floorY - p.y);
    vec2 sandUv = vec2(p.x / (dep + 0.26) * 2.0, 0.46 / (dep + 0.14));
    float wA = fbm(sandUv * 1.3 + vec2(uTime * 0.18, -uTime * 0.12));
    float wB = fbm(sandUv * 1.7 - vec2(uTime * 0.14, uTime * 0.16));
    float caust = pow(clamp(1.0 - abs(wA - wB) * 3.8, 0.0, 1.0), 4.0);
    float spFloor = fft(clamp(p.x * 0.5 + 0.5, 0.04, 0.92));
    vec3 sand = mix(vec3(0.020, 0.095, 0.15), vec3(0.07, 0.24, 0.32), smoothstep(0.0, 0.35, dep));
    sand += vec3(0.45, 0.96, 1.0) * caust * (0.48 + spFloor * 0.55 + uMid * 0.35) * smoothstep(0.0, 0.08, dep);
    col = mix(col, sand, smoothstep(floorY, floorY - 0.025, p.y));
  }

  // Layered underwater reef rock ledges & natural silhouette coral formations (foreground + midground depth)
  float midReef = -0.24 + fbm(vec2(p.x * 3.6 + 4.1, 1.2)) * 0.18 * smoothstep(0.12, 0.65, abs(p.x));
  float midMask = 1.0 - smoothstep(-px * 2.0, px * 2.0, p.y - midReef);
  float midRim = exp(-abs(p.y - midReef) * 90.0) * smoothstep(0.05, 0.6, abs(p.x));
  col = mix(col, vec3(0.012, 0.052, 0.092), midMask * 0.85);
  col += vec3(0.24, 0.88, 0.96) * midRim * (0.35 + uMid * 0.45);

  // Foreground dark reef framing arches on left & right with subtle warm sea-anemone & gorgonian accents
  float fgReef = -0.35 + pow(max(0.0, abs(p.x) - 0.28), 1.35) * 0.72 + fbm(vec2(p.x * 8.5, 2.7)) * 0.09;
  float fgMask = 1.0 - smoothstep(-px * 1.5, px * 1.5, p.y - fgReef);
  float polypGlow = smoothstep(0.58, 0.82, fbm(p * 24.0 + vec2(0.0, uTime * 0.12))) * fgMask * smoothstep(-0.48, -0.10, p.y);
  vec3 reefCol = vec3(0.008, 0.026, 0.048) + vec3(0.95, 0.36, 0.44) * polypGlow * (0.28 + uBass * 0.55);
  col = mix(col, reefCol, fgMask * 0.96);

  // Distant schooling fish silhouettes drifting across sunlit column
  for (int f = 0; f < 9; f++) {
    float ff = float(f);
    vec2 fp = vec2(fract(ff * 0.17 + uTime * (0.028 + mod(ff, 3.0) * 0.006)) * 1.7 - 0.85,
                   0.06 + sin(ff * 2.4 + uTime * 0.6) * 0.14);
    vec2 df = (p - fp) * vec2(1.0, 2.8);
    float fish = 1.0 - smoothstep(0.014, 0.019, length(df));
    col = mix(col, vec3(0.01, 0.06, 0.10), fish * 0.72);
  }

  // Rising micro-bubbles & bioluminescent plankton
  for (int b = 0; b < 14; b++) {
    float fb = float(b);
    vec2 bp = vec2(sin(fb * 2.3 + uTime * 0.32) * 0.74, fract(fb * 0.37 + uTime * 0.065) * 1.02 - 0.48);
    col += vec3(0.62, 0.98, 1.0) * exp(-length(p - bp) * 210.0) * (0.45 + uHigh * 0.85);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.04), 1.0);
}
`,

  tokamak3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 0.45, uCam.y * 0.28, -2.02);
  vec3 rd = normalize(vec3(uv, 1.34));
  rd.xz *= rot2(uCam.x * 0.35 + sin(uTime * 0.28) * 0.14);

  // Dark metallic ITER tokamak toroidal vacuum vessel interior
  vec3 col = vec3(0.006, 0.009, 0.018);
  float t = 0.42;
  vec3 plasmaAccum = vec3(0.0);
  vec3 wallAccum = vec3(0.0);

  for (int i = 0; i < 44; i++) {
    vec3 p = ro + rd * t;
    float R = length(p.xz);
    // Authentic ITER D-shaped elongated cross-section (kappa = 1.35)
    float dr = R - 1.16;
    float dy = p.y * 0.78;
    float dTorus = length(vec2(dr, dy));
    float theta = atan(p.z, p.x + 1e-5);
    float poloidal = atan(dy, dr + 1e-5);
    float sp = fft(clamp(abs(theta) / 3.14159, 0.02, 0.94));
    float wOsc = wave(clamp(poloidal / 6.28318 + 0.5, 0.0, 1.0));

    // Helical q-profile magnetic confinement flux surfaces + ELM filament bursts
    float helix = sin(theta * 8.0 - poloidal * 3.0 + uFlow * 4.4);
    float turb = fbm3(vec3(theta * 3.5 + uTime * 1.6, poloidal * 2.5, dTorus * 6.0));
    float minorR = 0.19 + 0.055 * uBass + 0.048 * sp + 0.024 * helix + 0.015 * wOsc;

    float shell = exp(-abs(dTorus - minorR) * 28.0);
    float filament = pow(0.5 + 0.5 * helix, 5.0) * exp(-abs(dTorus - minorR) * 15.0) * (0.65 + 0.65 * turb);
    float elmArc = pow(max(0.0, sin(theta * 14.0 + uFlow * 6.2) * turb), 4.0) * exp(-abs(dTorus - (minorR + 0.08)) * 22.0) * uHigh;
    float core = exp(-dTorus * 13.5) * 0.25;

    // Segmented machined-tungsten beryllium first-wall armor tiles + superconducting TF coil ribs + lower divertor
    float wall = exp(-abs(dTorus - 0.58) * 24.0);
    float tile = smoothstep(0.06, 0.13, fract(theta * 10.0)) * smoothstep(0.06, 0.13, fract(poloidal * 6.0));
    float tfRib = exp(-abs(fract(theta * 2.865) - 0.5) * 16.0); // 18 Toroidal Field coils
    float divertorGlow = smoothstep(-0.35, -0.58, p.y) * exp(-abs(dTorus - 0.52) * 18.0);

    vec3 pCol = mix(vec3(0.62, 0.16, 1.0), vec3(0.14, 0.84, 1.0), 0.5 + 0.5 * helix);
    pCol = mix(pCol, vec3(1.0, 0.88, 0.98), clamp(filament * 0.72 + sp * 0.28, 0.0, 1.0));

    plasmaAccum += pCol * (shell * 0.034 + filament * 0.046 + core * 0.024) * (0.65 + sp * 0.85 + uEnergy * 0.35);
    plasmaAccum += vec3(0.95, 0.65, 1.0) * elmArc * 0.16;
    plasmaAccum += vec3(1.0, 0.42, 0.14) * divertorGlow * (0.04 + uBass * 0.12);
    wallAccum += mix(vec3(0.10, 0.14, 0.22), vec3(0.28, 0.34, 0.44), tfRib * 0.65) * wall * (0.20 + 0.68 * tile) * 0.040;
    t += 0.080;
  }

  col += wallAccum + plasmaAccum;
  // Physical specular plasma bounce lighting across brushed tungsten armor tiles
  col += wallAccum * clamp(length(plasmaAccum) * 0.65, 0.0, 1.15) * mix(vec3(0.62, 0.34, 1.0), vec3(0.24, 0.82, 1.0), uMid);

  if (uShowEqLine > 0.5) {
    float spEq = fft(clamp(uv.x * 0.55 + 0.5, 0.02, 0.98));
    float yEq = -0.41 + spEq * 0.08;
    col += vec3(0.45, 0.88, 1.0) * exp(-abs(uv.y - yEq) * 145.0) * (0.32 + spEq * 0.68);
  }

  col *= 1.0 - 0.18 * dot(uv, uv);
  vec3 mapped = acesToneMap(col * 1.02);
  mapped += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(mapped, 1.0);
}
`,

  // =========================================================================
  // FRACTAL GEOMETRY SUITE — 6 Real-Time GPU Raymarched & Analytic Fractals
  // =========================================================================
  mandelbulb_gold3d: COMMON_HEADER + `
vec2 deBulb(vec3 p) {
  float rBound = length(p);
  if (rBound > 1.55) return vec2(rBound - 1.28, 1.0);
  vec3 z = p;
  float dr = 1.0;
  float r = 0.0;
  float trap = 1e5;
  float power = 8.0 + sin(uFlow * 0.22) * 0.55 + uBass * 0.45;
  for (int i = 0; i < 7; i++) {
    r = length(z);
    if (r > 2.2) break;
    trap = min(trap, r);
    float theta = acos(clamp(z.z / max(r, 1e-5), -1.0, 1.0));
    float phi = atan(z.y, z.x);
    dr = pow(r, power - 1.0) * power * dr + 1.0;
    float zr = pow(r, power);
    theta *= power;
    phi = phi * power + uFlow * 0.08;
    z = zr * vec3(sin(theta) * cos(phi), sin(phi) * sin(theta), cos(theta)) + p;
  }
  return vec2(0.5 * log(max(r, 1e-5)) * r / max(dr, 1e-4), trap);
}

vec3 calcBulbNorm(vec3 p) {
  vec2 e = vec2(0.0024, 0.0);
  return normalize(vec3(
    deBulb(p + e.xyy).x - deBulb(p - e.xyy).x,
    deBulb(p + e.yxy).x - deBulb(p - e.yxy).x,
    deBulb(p + e.yyx).x - deBulb(p - e.yyx).x
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uFlow * 0.14 + uCam.x * 1.4;
  float pitch = clamp(0.22 + sin(uFlow * 0.09) * 0.28 + uCam.y * 0.65, -0.85, 0.85);
  float distCam = 2.65 - uBass * 0.18;
  vec3 ro = vec3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)) * distCam;
  vec3 ww = normalize(-ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.65 * ww);

  vec3 col = mix(vec3(0.012, 0.018, 0.036), vec3(0.004, 0.006, 0.014), clamp(length(uv), 0.0, 1.0));
  col += starField(rd.xy * 2.2) * 0.25;

  float t = 0.75;
  float trap = 1.0;
  float steps = 0.0;
  bool hit = false;
  for (int i = 0; i < 46; i++) {
    vec3 p = ro + rd * t;
    vec2 res = deBulb(p);
    trap = res.y;
    if (res.x < 0.0022) { hit = true; break; }
    if (t > 5.0) break;
    t += res.x * 0.90;
    steps += 1.0;
  }

  if (hit) {
    vec3 hp = ro + rd * t;
    vec3 n = calcBulbNorm(hp);
    float ao = clamp(1.0 - steps / 72.0, 0.08, 1.0);
    vec3 l1 = normalize(vec3(0.65, 0.72, 0.45));
    vec3 l2 = normalize(vec3(-0.70, -0.35, 0.55));
    float d1 = max(dot(n, l1), 0.0);
    float d2 = max(dot(n, l2), 0.0);
    float sp = pow(max(dot(reflect(-l1, n), -rd), 0.0), 42.0);
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.2);

    float fv = fft(clamp(fract(trap * 1.45), 0.04, 0.94));
    vec3 base = 0.52 + 0.48 * cos(6.28318 * (trap * 1.25 + vec3(0.02, 0.24, 0.52) + uMid * 0.14));
    vec3 metal = mix(vec3(0.10, 0.18, 0.30), base, 0.85);
    col = metal * (0.14 + d1 * 1.15 + d2 * 0.38) * ao;
    col += vec3(1.0, 0.88, 0.68) * sp * (0.75 + uHigh * 0.65) * ao;
    col += mix(vec3(0.20, 0.88, 1.0), vec3(1.0, 0.62, 0.22), fv) * fres * (0.55 + fv * 1.15);
  } else {
    float glow = exp(-steps * 0.045) * 0.12 + pow(steps / 84.0, 1.6) * (0.45 + uBass * 0.55);
    col += mix(vec3(0.14, 0.62, 1.0), vec3(1.0, 0.52, 0.24), uMid) * glow;
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x * 0.55 + 0.5, 0.03, 0.96));
    col += vec3(0.38, 0.92, 1.0) * exp(-abs(uv.y - (-0.38 + sp * 0.10)) * 160.0) * (0.28 + sp * 0.62);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.08), 1.0);
}
`,

  juliaelectric: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float zoom = 1.28 - uBass * 0.10;
  vec2 z = rot2(uFlow * 0.06 + uCam.x * 0.8) * (uv * zoom) + vec2(uCam.x * 0.18, uCam.y * 0.14);
  vec2 dz = vec2(1.0, 0.0);

  // Smooth audio-guided Julia constant along the cardioid boundary of maximum filament intricacy
  float tA = uFlow * 0.16;
  vec2 c = vec2(-0.745 + cos(tA) * 0.075 + uMid * 0.018, 0.186 + sin(tA * 1.13) * 0.068 + uBass * 0.016);

  float minTrap = 1e5;
  float crossTrap = 1e5;
  float iter = 0.0;
  for (int i = 0; i < 160; i++) {
    dz = 2.0 * vec2(z.x * dz.x - z.y * dz.y, z.x * dz.y + z.y * dz.x);
    z = vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + c;
    float r2 = dot(z, z);
    minTrap = min(minTrap, r2);
    crossTrap = min(crossTrap, min(abs(z.x), abs(z.y)));
    if (r2 > 256.0) break;
    iter += 1.0;
  }

  float r = sqrt(max(dot(z, z), 1e-6));
  float smoothIt = iter - log2(max(1.0, log2(max(r, 1.001)))) + 4.0;
  float de = 0.5 * r * log(max(r, 1.0001)) / max(length(dz), 1e-5);
  float fil = exp(-de * (120.0 - uBass * 35.0));

  float fv = fft(clamp(fract(smoothIt * 0.032), 0.04, 0.94));
  vec3 pal = 0.50 + 0.50 * cos(6.28318 * (smoothIt * 0.024 + vec3(0.05, 0.22, 0.48) + uHigh * 0.10));
  vec3 col = pal * (0.28 + 0.85 * exp(-minTrap * 1.6)) * (0.65 + fv * 0.72);
  // Crisp electric golden-cyan distance-estimated filament glow
  col += mix(vec3(0.24, 0.90, 1.0), vec3(1.0, 0.82, 0.34), clamp(fv * 1.2, 0.0, 1.0)) * fil * (0.85 + uEnergy * 0.95);
  col += vec3(0.95, 0.86, 0.62) * exp(-crossTrap * 14.0) * (0.18 + uHigh * 0.42);
  if (iter >= 159.0) {
    col = mix(vec3(0.012, 0.018, 0.038), vec3(0.16, 0.44, 0.72), exp(-minTrap * 2.2)) * (0.65 + uBass * 0.55);
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x * 0.55 + 0.5, 0.03, 0.96));
    col += vec3(0.45, 0.94, 1.0) * exp(-abs(uv.y - (-0.38 + sp * 0.10)) * 160.0) * (0.26 + sp * 0.62);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  mandelbrotdeep: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  // Smooth oscillatory deep-zoom into Seahorse Valley spiral filaments (zero float32 precision breakdown)
  float zCycle = 0.5 - 0.5 * cos(uFlow * 0.14);
  float scale = exp(-mix(0.4, 7.6, zCycle));
  vec2 target = vec2(-0.743643887, 0.131825904);
  vec2 c = target + rot2(uFlow * 0.05 + uCam.x * 0.5) * (uv * scale) + vec2(uCam.x, uCam.y) * scale * 0.25;

  vec2 z = vec2(0.0);
  vec2 dz = vec2(0.0);
  float iter = 0.0;
  float minR = 1e5;
  for (int i = 0; i < 200; i++) {
    dz = 2.0 * vec2(z.x * dz.x - z.y * dz.y, z.x * dz.y + z.y * dz.x) + vec2(1.0, 0.0);
    z = vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + c;
    float r2 = dot(z, z);
    minR = min(minR, r2);
    if (r2 > 256.0) break;
    iter += 1.0;
  }

  vec3 col = vec3(0.008, 0.012, 0.022);
  if (iter < 199.0) {
    float r = sqrt(max(dot(z, z), 1e-6));
    float nu = iter - log2(max(1.0, log2(max(r, 1.001))));
    // Normal-mapped exterior ridge shading from complex derivative z / dz
    vec2 u = vec2(z.x * dz.x + z.y * dz.y, z.y * dz.x - z.x * dz.y) / max(dot(dz, dz), 1e-8);
    u = normalize(u);
    float diff = clamp(0.55 + 0.45 * dot(u, normalize(vec2(cos(uFlow * 0.25), sin(uFlow * 0.25)))), 0.0, 1.0);
    float de = 0.5 * r * log(max(r, 1.0001)) / max(length(dz), 1e-6);
    float edge = clamp(pow(de / max(scale, 1e-6), 0.22), 0.0, 1.0);

    float fv = fft(clamp(fract(nu * 0.028), 0.04, 0.94));
    vec3 goldSapph = 0.52 + 0.48 * cos(6.28318 * (nu * 0.022 + vec3(0.00, 0.16, 0.36) + uMid * 0.08));
    col = goldSapph * (0.28 + 0.85 * diff) * (0.45 + 0.55 * edge) * (0.72 + fv * 0.65);
    col += vec3(1.0, 0.84, 0.45) * (1.0 - edge) * (0.35 + uBass * 0.65);
  } else {
    col = vec3(0.012, 0.018, 0.036) + vec3(0.14, 0.36, 0.62) * exp(-minR * 8.0) * (0.45 + uBass * 0.45);
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x * 0.55 + 0.5, 0.03, 0.96));
    col += vec3(1.0, 0.82, 0.36) * exp(-abs(uv.y - (-0.38 + sp * 0.10)) * 160.0) * (0.26 + sp * 0.62);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  apollonian3d: COMMON_HEADER + `
vec2 deApol(vec3 p) {
  float scale = 1.0;
  float trap = 1e5;
  float kMod = 1.18 + sin(uFlow * 0.18) * 0.08 + uBass * 0.08;
  for (int i = 0; i < 8; i++) {
    p = -1.0 + 2.0 * fract(0.5 * p + 0.5);
    float r2 = dot(p, p);
    trap = min(trap, r2);
    float k = kMod / max(r2, 0.12);
    p *= k;
    scale *= k;
  }
  return vec2(0.24 * abs(p.y) / max(scale, 1e-4), trap);
}

vec3 calcApolNorm(vec3 p) {
  vec2 e = vec2(0.002, 0.0);
  return normalize(vec3(
    deApol(p + e.xyy).x - deApol(p - e.xyy).x,
    deApol(p + e.yxy).x - deApol(p - e.yxy).x,
    deApol(p + e.yyx).x - deApol(p - e.yyx).x
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(sin(uFlow * 0.14) * 0.55 + uCam.x * 0.45, cos(uFlow * 0.11) * 0.35 + uCam.y * 0.35, uFlow * 0.42);
  vec3 rd = normalize(vec3(uv.x, uv.y, 1.38));
  rd.xz = rot2(sin(uFlow * 0.10) * 0.25 + uCam.x * 0.5) * rd.xz;
  rd.yz = rot2(cos(uFlow * 0.09) * 0.18 - uCam.y * 0.35) * rd.yz;

  float t = 0.0;
  float trap = 1.0;
  float steps = 0.0;
  bool hit = false;
  for (int i = 0; i < 72; i++) {
    vec2 res = deApol(ro + rd * t);
    trap = res.y;
    if (res.x < 0.0018) { hit = true; break; }
    if (t > 12.0) break;
    t += res.x * 0.85;
    steps += 1.0;
  }

  vec3 bg = vec3(0.012, 0.018, 0.032);
  vec3 col = bg;
  if (hit) {
    vec3 hp = ro + rd * t;
    vec3 n = calcApolNorm(hp);
    float ao = clamp(1.0 - steps / 68.0, 0.10, 1.0);
    vec3 lDir = normalize(vec3(0.45, 0.82, -0.35));
    float diff = max(dot(n, lDir), 0.0);
    float spec = pow(max(dot(reflect(-lDir, n), -rd), 0.0), 36.0);
    float fv = fft(clamp(fract(trap * 0.85), 0.04, 0.94));
    vec3 goldObs = mix(vec3(0.10, 0.14, 0.20), vec3(0.92, 0.72, 0.36), smoothstep(0.18, 0.78, trap));
    col = goldObs * (0.18 + diff * 1.15) * ao + vec3(1.0, 0.92, 0.72) * spec * 0.85 * ao;
    col += mix(vec3(0.18, 0.86, 1.0), vec3(1.0, 0.66, 0.22), fv) * pow(1.0 - ao, 1.8) * (0.45 + fv * 1.1);
    col = mix(col, bg, 1.0 - exp(-t * 0.18));
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x * 0.55 + 0.5, 0.03, 0.96));
    col += vec3(1.0, 0.80, 0.36) * exp(-abs(uv.y - (-0.38 + sp * 0.10)) * 160.0) * (0.26 + sp * 0.62);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.08), 1.0);
}
`,

  menger3d: COMMON_HEADER + `
vec2 deMenger(vec3 p) {
  p.xy = rot2(p.z * 0.065) * p.xy;
  p = mod(p + 1.5, 3.0) - 1.5;
  float s = 1.0;
  float trap = 1e5;
  for (int i = 0; i < 4; i++) {
    p = abs(p);
    if (p.x < p.y) p.xy = p.yx;
    if (p.x < p.z) p.xz = p.zx;
    if (p.y < p.z) p.yz = p.zy;
    p = p * 3.0 - 2.0;
    if (p.z < -1.0) p.z += 2.0;
    s *= 3.0;
    trap = min(trap, length(p));
  }
  vec3 d = abs(p) - vec3(1.0);
  float boxD = (min(max(d.x, max(d.y, d.z)), 0.0) + length(max(d, 0.0))) / s;
  return vec2(boxD, trap);
}

vec3 calcMengerNorm(vec3 p) {
  vec2 e = vec2(0.0022, 0.0);
  return normalize(vec3(
    deMenger(p + e.xyy).x - deMenger(p - e.xyy).x,
    deMenger(p + e.yxy).x - deMenger(p - e.yxy).x,
    deMenger(p + e.yyx).x - deMenger(p - e.yyx).x
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(sin(uFlow * 0.16) * 0.18 + uCam.x * 0.25, cos(uFlow * 0.14) * 0.18 + uCam.y * 0.25, uFlow * 0.65);
  vec3 rd = normalize(vec3(uv.x, uv.y, 1.32));
  rd.xy = rot2(sin(uFlow * 0.09) * 0.16) * rd.xy;

  float t = 0.0;
  float trap = 1.0;
  float steps = 0.0;
  bool hit = false;
  for (int i = 0; i < 72; i++) {
    vec2 res = deMenger(ro + rd * t);
    trap = res.y;
    if (res.x < 0.0018) { hit = true; break; }
    if (t > 14.0) break;
    t += res.x * 0.90;
    steps += 1.0;
  }

  vec3 fogCol = mix(vec3(0.015, 0.018, 0.028), vec3(0.18, 0.10, 0.06), 0.35 + uBass * 0.35);
  vec3 col = fogCol;
  if (hit) {
    vec3 hp = ro + rd * t;
    vec3 n = calcMengerNorm(hp);
    float ao = clamp(1.0 - steps / 64.0, 0.08, 1.0);
    vec3 lDir = normalize(vec3(0.35, 0.72, -0.58));
    float diff = max(dot(n, lDir), 0.0);
    float spec = pow(max(dot(reflect(-lDir, n), -rd), 0.0), 32.0);
    float fv = fft(clamp(fract(hp.z * 0.22), 0.04, 0.94));
    vec3 bronze = mix(vec3(0.09, 0.10, 0.13), vec3(0.76, 0.44, 0.24), smoothstep(0.35, 1.35, trap));
    col = bronze * (0.20 + diff * 1.18) * ao + vec3(1.0, 0.86, 0.64) * spec * 0.75 * ao;
    // Glowing architectural cyan/amber light seams along fractal chambers
    float seam = smoothstep(0.82, 0.98, abs(sin(hp.z * 6.0))) * (0.35 + fv * 1.25);
    col += mix(vec3(1.0, 0.62, 0.20), vec3(0.22, 0.88, 1.0), mod(floor(hp.z), 2.0)) * seam * 0.42;
    col = mix(col, fogCol, 1.0 - exp(-t * 0.17));
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x * 0.55 + 0.5, 0.03, 0.96));
    col += vec3(1.0, 0.72, 0.30) * exp(-abs(uv.y - (-0.38 + sp * 0.10)) * 160.0) * (0.26 + sp * 0.62);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.08), 1.0);
}
`,

  kalibox3d: COMMON_HEADER + `
vec2 deKali(vec3 p) {
  vec4 q = vec4(p, 1.0);
  vec3 fold = vec3(1.05 + sin(uFlow * 0.14) * 0.08, 1.12 + uBass * 0.06, 0.96);
  float trap = 1e5;
  for (int i = 0; i < 9; i++) {
    q.xyz = abs(q.xyz) - fold;
    q.xy = rot2(0.42 + uFlow * 0.03) * q.xy;
    float r2 = dot(q.xyz, q.xyz);
    trap = min(trap, r2);
    float k = 1.68 / clamp(r2, 0.22, 1.0);
    q *= k;
    q.xyz += vec3(0.24, -0.32, 0.18);
  }
  return vec2((length(q.xyz) - 0.85) / max(q.w, 1e-4), trap);
}

vec3 calcKaliNorm(vec3 p) {
  vec2 e = vec2(0.002, 0.0);
  return normalize(vec3(
    deKali(p + e.xyy).x - deKali(p - e.xyy).x,
    deKali(p + e.yxy).x - deKali(p - e.yxy).x,
    deKali(p + e.yyx).x - deKali(p - e.yyx).x
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uFlow * 0.12 + uCam.x * 1.3;
  float pitch = clamp(0.18 + uCam.y * 0.6, -0.75, 0.75);
  vec3 ro = vec3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)) * 3.1;
  vec3 ww = normalize(-ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.55 * ww);

  vec3 col = vec3(0.008, 0.010, 0.022) + starField(rd.xy * 2.5) * 0.35;
  float t = 0.0;
  float trap = 1.0;
  float steps = 0.0;
  bool hit = false;
  for (int i = 0; i < 76; i++) {
    vec2 res = deKali(ro + rd * t);
    trap = res.y;
    if (res.x < 0.0018) { hit = true; break; }
    if (t > 8.5) break;
    t += res.x * 0.82;
    steps += 1.0;
  }

  if (hit) {
    vec3 hp = ro + rd * t;
    vec3 n = calcKaliNorm(hp);
    float ao = clamp(1.0 - steps / 70.0, 0.08, 1.0);
    vec3 lDir = normalize(vec3(0.55, 0.75, 0.42));
    float diff = max(dot(n, lDir), 0.0);
    float spec = pow(max(dot(reflect(-lDir, n), -rd), 0.0), 48.0);
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
    float fv = fft(clamp(fract(trap * 0.9), 0.04, 0.94));
    vec3 jewel = 0.52 + 0.48 * cos(6.28318 * (trap * 0.85 + vec3(0.56, 0.22, 0.08) + uMid * 0.12));
    col = jewel * (0.16 + diff * 1.15) * ao + vec3(0.95, 0.96, 1.0) * spec * (0.8 + uHigh * 0.6) * ao;
    col += mix(vec3(0.22, 0.88, 1.0), vec3(0.96, 0.36, 0.82), fv) * fres * (0.55 + fv * 1.2);
  } else {
    col += mix(vec3(0.20, 0.65, 1.0), vec3(0.86, 0.32, 0.92), uMid) * pow(steps / 76.0, 1.65) * (0.48 + uBass * 0.52);
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x * 0.55 + 0.5, 0.03, 0.96));
    col += vec3(0.48, 0.92, 1.0) * exp(-abs(uv.y - (-0.38 + sp * 0.10)) * 160.0) * (0.26 + sp * 0.62);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.08), 1.0);
}
`,

  // ============================================================================
  // PLAYSTATION VISUALIZERS — 1:1 AUTHENTIC PS3 / PS2 / PS1 / PSP / PS4 SUITE
  // ============================================================================

  // PS3 TYPE 2: CANYON WAVES (Q-Games Fluid Terrain — 4K Masterwork Silky Cobalt Rift <-> Glacial Sky Mist)
  ps3canyon3d: COMMON_HEADER + `
float ps3CanyonH(vec2 p, float depthMix, float t) {
  float flowZ = p.y - t * 1.45;
  float ax = abs(p.x);
  // Velvety smooth Q-Games PS3 sculptural canyon flanks
  float valleyCurve = smoothstep(0.32, 3.85, ax);
  float wall = valleyCurve * valleyCurve * (0.68 + depthMix * 1.52 + uBass * 0.62);
  // Broad fluid silk-blanket swells sweeping continuously down the valley
  float waveA = sin(flowZ * 0.52 + cos(p.x * 0.45) * 1.15) * (0.21 + uBass * 0.15);
  float waveB = cos(p.x * 0.62 - flowZ * 0.34) * (0.16 + uMid * 0.12);
  // Smooth 3-tap FFT transverse frequency ribbon gliding across canyon slopes
  float freqU = clamp(ax * 0.18 + 0.04, 0.02, 0.88);
  float fSmooth = (fft(freqU) + fft(clamp(freqU + 0.04, 0.02, 0.92)) + fft(clamp(freqU - 0.04, 0.02, 0.92))) * 0.333;
  float specSwell = fSmooth * (0.30 + uEnergy * 0.25) * smoothstep(0.14, 2.05, ax);
  // Crisp micro-silk acoustic ripples for 4K resolution detail
  float silkFold = sin(flowZ * 1.65 + ax * 0.92) * (0.048 + uMid * 0.044) * exp(-ax * 0.16);
  float fineGloss = sin(flowZ * 4.2 + p.x * 0.48) * (0.014 + uHigh * 0.012) * exp(-ax * 0.20);
  return wall + waveA + waveB + specSwell + silkFold + fineGloss - 0.68;
}

vec3 ps3CanyonNorm(vec2 p, float depthMix, float t) {
  float e = 0.075;
  float hL = ps3CanyonH(p - vec2(e, 0.0), depthMix, t);
  float hR = ps3CanyonH(p + vec2(e, 0.0), depthMix, t);
  float hD = ps3CanyonH(p - vec2(0.0, e), depthMix, t);
  float hU = ps3CanyonH(p + vec2(0.0, e), depthMix, t);
  return normalize(vec3(hL - hR, 2.0 * e, hD - hU));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uFlow * 0.78;

  // Authentic PS3 Type 2 drift: Deep Electric Cobalt Canyon <-> Glacial Mist Sea
  float moodCycle = 0.5 + 0.5 * sin(uTime * 0.13 - 1.05);
  float mistPhase = smoothstep(0.38, 0.94, moodCycle);
  float riftIntensity = clamp(1.0 - mistPhase * 0.78 + uBass * 0.22, 0.14, 1.0);

  float camAlt = mix(1.08, 1.85, mistPhase) - uBass * 0.10 + uCam.y * 0.85;
  float camSway = sin(uTime * 0.18) * 0.26 + uCam.x * 1.4;
  vec3 ro = vec3(camSway, camAlt, 0.0);
  vec3 target = vec3(camSway * 0.20, mix(0.68, 1.38, mistPhase) + uCam.y * 0.45, -7.2);
  vec3 ww = normalize(target - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.32 * ww);

  vec3 skyZenithCobalt = vec3(0.004, 0.072, 0.48);
  vec3 skyHorizCobalt  = vec3(0.055, 0.46, 0.99);
  vec3 skyZenithMist   = vec3(0.34, 0.68, 0.96);
  vec3 skyHorizMist    = vec3(0.85, 0.95, 1.00);
  vec3 skyZenith = mix(skyZenithCobalt, skyZenithMist, mistPhase);
  vec3 skyHoriz  = mix(skyHorizCobalt, skyHorizMist, mistPhase);
  vec3 skyCol = mix(skyHoriz, skyZenith, smoothstep(-0.04, 0.52, rd.y));

  vec3 lightDir = normalize(vec3(0.14 * sin(uTime * 0.16), 0.36 + mistPhase * 0.16, -0.92));
  float sunGlow = pow(max(dot(rd, lightDir), 0.0), 4.5);
  float mieCore = pow(max(dot(rd, lightDir), 0.0), 22.0);
  skyCol += mix(vec3(0.14, 0.72, 1.0), vec3(0.96, 0.99, 1.0), mistPhase) * (sunGlow * (0.36 + uHigh * 0.16) + mieCore * 0.24);

  float dist = 0.26;
  float prevDiff = 0.0;
  float prevDist = dist;
  bool hit = false;
  for (int i = 0; i < 68; i++) {
    vec3 p = ro + rd * dist;
    float h = ps3CanyonH(p.xz, riftIntensity, t);
    float diff = p.y - h;
    if (diff < 0.006) {
      float frac = prevDiff / max(0.0001, prevDiff - diff);
      dist = mix(prevDist, dist, clamp(frac, 0.0, 1.0));
      hit = true;
      break;
    }
    prevDiff = diff;
    prevDist = dist;
    dist += max(0.065, diff * 0.45 + dist * 0.017);
    if (dist > 30.0) break;
  }

  vec3 col = skyCol;
  if (hit) {
    vec3 hp = ro + rd * dist;
    vec3 n = ps3CanyonNorm(hp.xz, riftIntensity, t);
    float ndl = max(dot(n, lightDir), 0.0);
    float ndv = max(dot(n, -rd), 0.0);
    float fres = pow(1.0 - ndv, 2.9);
    float spec = pow(max(dot(reflect(-lightDir, n), -rd), 0.0), 24.0);
    float sheen = pow(max(dot(reflect(-lightDir, n), -rd), 0.0), 6.0);

    // 3-band translucent liquid-silk subsurface scattering along glowing canyon ridges
    float backLit = pow(clamp(dot(rd, lightDir) * 0.5 + 0.5, 0.0, 1.0), 2.2);
    float sss = backLit * smoothstep(-0.35, 1.28, hp.y) * (0.68 + uEnergy * 0.58);
    // Subtle 4K harmonic contour glint riding along silk wave ridges
    float contour = pow(clamp(1.0 - abs(fract((hp.z - t * 1.45) * 0.42 + abs(hp.x) * 0.22) - 0.5) * 2.0, 0.0, 1.0), 14.0);

    vec3 troughCol = mix(vec3(0.002, 0.015, 0.115), vec3(0.24, 0.52, 0.80), mistPhase);
    vec3 wallCol   = mix(vec3(0.010, 0.25, 0.88), vec3(0.54, 0.80, 0.96), mistPhase);
    vec3 crestCol  = mix(vec3(0.16, 0.84, 1.00), vec3(0.93, 0.98, 1.00), mistPhase);

    float hMask = smoothstep(-0.72, 1.48, hp.y);
    vec3 surf = mix(troughCol, wallCol, smoothstep(0.0, 0.56, hMask));
    surf = mix(surf, crestCol, smoothstep(0.40, 1.0, hMask) * (0.58 + 0.42 * ndl));

    vec3 lit = surf * (0.36 + 0.95 * ndl);
    lit += crestCol * sss * mix(0.78, 0.36, mistPhase);
    lit += crestCol * contour * (0.09 + uHigh * 0.16) * (1.0 - mistPhase * 0.5);
    lit = mix(lit, skyCol * 1.06, fres * (0.54 + 0.24 * mistPhase));
    lit += mix(vec3(0.38, 0.90, 1.0), vec3(1.0, 1.0, 1.0), mistPhase) * (spec * (0.42 + uHigh * 0.34) + sheen * 0.12);

    float fog = 1.0 - exp(-pow(dist * mix(0.060, 0.076, mistPhase), 1.55));
    col = mix(lit, skyCol, clamp(fog, 0.0, 1.0));
  }

  float horizonMist = exp(-abs(rd.y + 0.01) * 14.5);
  col = mix(col, skyHoriz * 1.06, horizonMist * (0.26 + mistPhase * 0.32));

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    float yLine = -0.39 + sp * 0.09;
    col += vec3(0.58, 0.92, 1.0) * exp(-abs(uv.y - yLine) * 170.0) * (0.22 + sp * 0.55);
  }

  // 4K 10-bit anti-banding dither
  vec3 outCol = acesToneMap(col * 1.08) + (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(outCol, 1.0);
}
`,

  // PS3 TYPE 2: HORIZON WAVES (4K Masterwork Match to Video 1 — Golden-Olive/Chartreuse Silk Ripples & Cool Sky)
  ps3horizon3d: COMMON_HEADER + `
float ps3HorizonH(vec2 p, float t) {
  float flowZ = p.y - t * 1.15;
  float ax = abs(p.x);
  // Signature twin smooth curling lateral wing swells on far edges
  float wingL = exp(-pow((ax - 2.65) * 0.82, 2.0)) * (0.38 + uMid * 0.32 + 0.09 * sin(flowZ * 0.55));
  float gentleBowl = smoothstep(1.15, 5.2, ax) * 0.26;
  // Crisp concentric horizontal acoustic wave ripples receding smoothly to atmospheric mist
  float radial = length(vec2(p.x * 0.42, flowZ * 0.85));
  float fBand = (fft(clamp(ax * 0.14 + 0.04, 0.02, 0.88)) + fft(clamp(ax * 0.14 + 0.08, 0.02, 0.92))) * 0.5;
  float parRipples = sin(flowZ * 4.8 + cos(p.x * 0.55) * 0.65) * (0.030 + fBand * 0.038) * exp(-ax * 0.35);
  float secondaryRipple = sin(radial * 6.4 - t * 1.6) * (0.015 + uBass * 0.019) * exp(-ax * 0.44);
  float microSilk = sin(flowZ * 10.5 + p.x * 0.8) * (0.005 + uHigh * 0.006) * exp(-ax * 0.52);
  float calmSwell = sin(flowZ * 0.45 + p.x * 0.22) * (0.09 + uBass * 0.08);
  return wingL + gentleBowl + parRipples + secondaryRipple + microSilk + calmSwell - 0.34;
}

vec3 ps3HorizonNorm(vec2 p, float t) {
  float e = 0.055;
  return normalize(vec3(
    ps3HorizonH(p - vec2(e, 0.0), t) - ps3HorizonH(p + vec2(e, 0.0), t),
    2.0 * e,
    ps3HorizonH(p - vec2(0.0, e), t) - ps3HorizonH(p + vec2(0.0, e), t)
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uFlow * 0.68;

  // Authentic Video 1 atmospheric temperature drift: golden-olive amber <-> sunlit chartreuse-meadow under cool periwinkle sky
  float drift = 0.5 + 0.5 * sin(uTime * 0.12 - 0.55);
  vec3 skyTop   = mix(vec3(0.32, 0.46, 0.78), vec3(0.34, 0.64, 0.86), drift);
  vec3 skyHoriz = mix(vec3(0.77, 0.84, 0.95), vec3(0.77, 0.91, 0.97), drift);

  vec3 ro = vec3(sin(uTime * 0.14) * 0.18 + uCam.x * 1.2, 0.64 + uCam.y * 0.55, 0.0);
  vec3 target = vec3(0.0, 0.52 + uCam.y * 0.35, -8.0);
  vec3 ww = normalize(target - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.50 * ww);

  vec3 skyCol = mix(skyHoriz, skyTop, smoothstep(-0.02, 0.42, rd.y));
  vec3 sunDir = normalize(vec3(0.04, 0.22, -0.97));
  float sunHalo = pow(max(dot(rd, sunDir), 0.0), 4.5);
  skyCol += vec3(0.98, 0.97, 0.92) * sunHalo * 0.22;

  float dist = 0.24;
  float prevDiff = 0.0;
  float prevDist = dist;
  bool hit = false;
  for (int i = 0; i < 66; i++) {
    vec3 p = ro + rd * dist;
    float h = ps3HorizonH(p.xz, t);
    float diff = p.y - h;
    if (diff < 0.005) {
      float frac = prevDiff / max(0.0001, prevDiff - diff);
      dist = mix(prevDist, dist, clamp(frac, 0.0, 1.0));
      hit = true;
      break;
    }
    prevDiff = diff;
    prevDist = dist;
    dist += max(0.05, diff * 0.44 + dist * 0.019);
    if (dist > 30.0) break;
  }

  vec3 col = skyCol;
  if (hit) {
    vec3 hp = ro + rd * dist;
    vec3 n = ps3HorizonNorm(hp.xz, t);
    float ndl = max(dot(n, sunDir), 0.0);
    float ndv = max(dot(n, -rd), 0.0);
    float fres = pow(1.0 - ndv, 3.1);
    float spec = pow(max(dot(reflect(-sunDir, n), -rd), 0.0), 34.0);
    float sss = pow(clamp(dot(rd, sunDir) * 0.5 + 0.5, 0.0, 1.0), 2.4) * smoothstep(-0.3, 0.25, hp.y);

    vec3 deepTone  = mix(vec3(0.24, 0.22, 0.10), vec3(0.16, 0.34, 0.06), drift);
    vec3 midGold   = mix(vec3(0.69, 0.59, 0.26), vec3(0.57, 0.75, 0.15), drift);
    vec3 crestGlow = mix(vec3(0.97, 0.93, 0.73), vec3(0.91, 0.99, 0.59), drift);

    float hMask = smoothstep(-0.46, 0.18, hp.y);
    float rippleShade = clamp(0.5 + n.z * 2.5, 0.0, 1.0);
    vec3 surf = mix(deepTone, midGold, smoothstep(0.0, 0.72, hMask) * (0.54 + 0.46 * rippleShade));
    surf = mix(surf, crestGlow, smoothstep(0.54, 1.0, hMask) * (0.5 + 0.5 * rippleShade));

    vec3 lit = surf * (0.48 + 0.85 * ndl) + crestGlow * sss * (0.28 + uEnergy * 0.22);
    lit = mix(lit, skyCol * 1.05, fres * 0.48);
    lit += vec3(1.0, 0.98, 0.86) * spec * (0.62 + uHigh * 0.38);

    float fog = 1.0 - exp(-pow(dist * 0.066, 1.48));
    col = mix(lit, skyHoriz, clamp(fog, 0.0, 1.0));
  }

  float mistSeam = exp(-abs(rd.y + 0.005) * 18.5);
  col = mix(col, skyHoriz * 1.04, mistSeam * 0.44);

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    col += vec3(0.96, 0.95, 0.78) * exp(-abs(uv.y - (-0.39 + sp * 0.09)) * 170.0) * (0.22 + sp * 0.52);
  }

  vec3 outCol = acesToneMap(col * 1.04) + (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(outCol, 1.0);
}
`,


  // PS3 TYPE 1: XMB WAVE & SPARKLES (Classic PlayStation 3 CrossMediaBar Silk Ribbons)
  ps3xmb3d: COMMON_HEADER + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float px = 1.5 / min(uRes.x, uRes.y);
  float t = uTime * 0.26;

  // Authentic PS3 XMB time-of-day velvet gradient (classic PlayStation Royal Cobalt / Indigo)
  float monthDrift = 0.5 + 0.5 * sin(uTime * 0.05);
  vec3 bgTop = mix(vec3(0.012, 0.055, 0.18), vec3(0.028, 0.035, 0.14), monthDrift);
  vec3 bgMid = mix(vec3(0.032, 0.165, 0.44), vec3(0.075, 0.125, 0.38), monthDrift);
  vec3 bgBot = mix(vec3(0.008, 0.028, 0.095), vec3(0.014, 0.022, 0.075), monthDrift);
  vec3 col = mix(bgBot, bgMid, smoothstep(0.0, 0.52, uv.y));
  col = mix(col, bgTop, smoothstep(0.48, 1.0, uv.y));
  // Subtle XMB diagonal studio bloom
  col += vec3(0.04, 0.14, 0.34) * exp(-dot(p - vec2(-0.18, 0.08), p - vec2(-0.18, 0.08)) * 1.4);

  // 8 layered translucent PS3 silk wave sheets with analytical edge crests & downward gossamer drape
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float u = fi / 7.0;
    float freqA = 1.45 + fi * 0.24;
    float freqB = 0.82 + fi * 0.17;
    float phase = t * (0.68 + fi * 0.11) + fi * 0.85 + uCam.x * 1.8;

    float wSamp = wave(clamp(uv.x * 0.88 + u * 0.08, 0.02, 0.98));
    float fSamp = fft(clamp(uv.x * 0.82 + 0.06, 0.02, 0.92));

    float yCurve = sin(p.x * freqA + phase) * (0.14 + uBass * 0.095)
                 + cos(p.x * freqB - phase * 0.72 + fi) * 0.075
                 + sin(p.x * 2.6 + t * 1.15 - fi * 0.6) * (0.024 + fSamp * 0.032)
                 + wSamp * (0.022 + uMid * 0.048)
                 + (u - 0.5) * 0.14 + uCam.y * 0.28;

    // Slope-normalized distance keeps angled silk folds anti-aliased and gossamer-thin
    float slope = cos(p.x * freqA + phase) * freqA * (0.14 + uBass * 0.095)
                - sin(p.x * freqB - phase * 0.72 + fi) * freqB * 0.075;
    float dy = (p.y - yCurve) / sqrt(1.0 + slope * slope);

    // Classic PS3 silk sheet: crisp luminous top rim fading softly downward
    float upperFade = exp(-max(0.0, dy) * 32.0);
    float lowerDrape = exp(-max(0.0, -dy) * (6.2 + u * 4.5));
    float sheet = (dy >= 0.0 ? upperFade : lowerDrape) * (0.11 + 0.05 * (1.0 - u));
    float rim = smoothstep(px * 2.8, 0.0, abs(dy)) * (0.38 + fSamp * 0.34);

    // Subtle iridescent fold tint (cool pearl-white with soft sapphire/ice-cyan edges)
    vec3 silkTint = mix(vec3(0.76, 0.90, 1.00), vec3(0.96, 0.98, 1.00), 0.5 + 0.5 * sin(p.x * 2.0 + fi));
    col += silkTint * (sheet * (0.78 + uEnergy * 0.42) + rim * (0.62 + uHigh * 0.38));
  }

  // Authentic PS3 floating XMB sparkle / dust-mote particle field (3 depth parallax layers)
  for (int l = 0; l < 3; l++) {
    float fl = float(l);
    float scale = 11.0 + fl * 9.0;
    vec2 driftUv = p * scale + vec2(-uTime * (0.28 + fl * 0.16), -uTime * (0.14 + fl * 0.08));
    vec2 cell = floor(driftUv);
    vec2 f = fract(driftUv) - 0.5;
    vec2 rnd = hash22(cell + fl * 41.7);
    if (rnd.x > 0.78) {
      vec2 pos = (rnd - 0.5) * 0.42 + vec2(sin(uTime * 0.8 + rnd.y * 12.0), cos(uTime * 0.7 + rnd.x * 12.0)) * 0.04;
      float d = length(f - pos);
      float cellMask = smoothstep(0.24, 0.05, d);
      float twinkle = 0.45 + 0.55 * sin(uTime * (1.8 + rnd.y * 3.4) + rnd.x * 40.0);
      float bokeh = exp(-d * d * (44.0 + fl * 32.0)) * cellMask * (0.45 + uHigh * 0.55);
      float core = exp(-d * d * 240.0) * cellMask;
      vec3 moteCol = mix(vec3(0.70, 0.88, 1.0), vec3(1.0, 0.98, 0.92), rnd.y);
      col += moteCol * (bokeh * 0.34 + core * 0.78) * twinkle * (1.0 - fl * 0.22);
    }
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.96));
    col += vec3(0.75, 0.93, 1.0) * exp(-abs(p.y - (-0.39 + sp * 0.09)) * 180.0) * (0.24 + sp * 0.55);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.04), 1.0);
}
`,

  // PS3 TYPE 3: GAIA EARTH (Q-Games Orbital XMB Planet with City Lights, Dual Cloud Decks & Polar Aurora)
  ps3gaia3d: COMMON_HEADER + `
float ps3Land(vec3 p) {
  vec3 w = vec3(
    fbm3(p * 2.0 + vec3(0.4, 1.8, 2.2)),
    fbm3(p * 2.0 + vec3(3.9, 0.2, 1.5)),
    fbm3(p * 2.0 + vec3(1.7, 4.6, 0.8))
  );
  float c = fbm3(p * 2.4 + (w - 0.5) * 1.2);
  float m = ridged3(p * 12.0 + w * 1.8);
  return c * 0.76 + m * 0.24 - 0.04;
}

float ps3Clouds(vec3 p, float t) {
  vec3 sw = vec3(
    fbm3(p * 3.1 + vec3(t * 0.024, -t * 0.012, 0.0)),
    fbm3(p * 3.1 + vec3(2.8, t * 0.02, 1.4)),
    fbm3(p * 3.1 + vec3(0.9, 5.2, -t * 0.016))
  );
  float c1 = fbm3(p * 4.4 + (sw - 0.5) * 1.7 + vec3(t * 0.032, 0.0, 0.0));
  float c2 = fbm3(p * 11.5 + sw * 2.0 - vec3(t * 0.04, 0.0, 0.0));
  return smoothstep(0.47, 0.80, c1 * 0.74 + c2 * 0.30);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  // Classic PS3 Gaia close-orbit framing (subtle planetary tilt + slow graceful drift)
  vec3 ro = vec3(0.0, 0.05, 2.68);
  vec3 rd = normalize(vec3(uv, -1.52));

  // Crisp deep-space starfield + faint Milky Way stardust band
  vec3 col = vec3(0.004, 0.007, 0.016) + starField(uv + uCam * 0.14) * 1.15;
  float mw = exp(-pow((uv.y - uv.x * 0.42 + 0.12) * 3.2, 2.0)) * fbm(uv * 5.0 + vec2(1.4, 2.7));
  col += vec3(0.04, 0.07, 0.14) * mw * 0.55;

  float rad = 0.92 + uBass * 0.010;
  float b = dot(ro, rd);
  float c = dot(ro, ro) - rad * rad;
  float h = b * b - c;

  // Slowly orbiting sun direction for authentic PS3 day/night terminator sweep
  float sunAng = 0.55 + sin(uTime * 0.05) * 0.28;
  vec3 sunDir = normalize(vec3(cos(sunAng) * 1.15, 0.38, sin(sunAng) * 0.85));

  // Outer PS3 electric-cobalt Rayleigh atmospheric halo + solar corona rim
  float minDist = length(cross(ro, rd));
  float limb = max(0.0, minDist - rad);
  float sunAlign = clamp(dot(normalize(vec3(uv, 0.25)), sunDir), 0.0, 1.0);
  float rayleigh = exp(-limb * 15.5) * (0.30 + 0.70 * sunAlign);
  col += vec3(0.14, 0.58, 1.0) * rayleigh * (0.62 + uEnergy * 0.26);
  float solarFlare = exp(-limb * 28.0) * pow(sunAlign, 8.0);
  col += vec3(0.85, 0.95, 1.0) * solarFlare * (0.55 + uHigh * 0.35);

  if (h > 0.0) {
    float tHit = -b - sqrt(h);
    vec3 pos = ro + rd * tHit;
    vec3 n = normalize(pos);
    vec3 rn = n;
    rn.yz = rot2(0.36 + uCam.y * 1.35) * rn.yz;
    rn.xz = rot2(uTime * 0.062 + uCam.x * 2.5) * rn.xz;

    float sea = 0.50;
    float elev = ps3Land(rn);
    float coast = smoothstep(sea - 0.012, sea + 0.015, elev);
    float alt = clamp((elev - sea) / 0.30, 0.0, 1.0);
    float lat = abs(rn.y);

    float ndl = dot(n, sunDir);
    float day = smoothstep(-0.12, 0.22, ndl);
    float dusk = exp(-pow((ndl - 0.01) * 7.2, 2.0));

    // Ocean bathymetry + sun glint
    float shelf = smoothstep(sea - 0.08, sea, elev);
    vec3 oceanCol = mix(vec3(0.012, 0.068, 0.22), vec3(0.03, 0.26, 0.48), shelf);
    float oceanSpec = pow(max(dot(reflect(-sunDir, n), -rd), 0.0), 42.0) * (1.0 - coast) * day;

    // Land biomes (forest, desert ochre, alpine rock, polar snowcaps)
    vec3 biome = mix(vec3(0.07, 0.24, 0.10), vec3(0.56, 0.48, 0.32), smoothstep(0.18, 0.45, fbm3(rn * 4.0)) * (1.0 - lat));
    biome = mix(biome, vec3(0.38, 0.34, 0.30), smoothstep(0.48, 0.78, alt));
    float ice = smoothstep(0.74, 0.90, lat + alt * 0.22);
    biome = mix(biome, vec3(0.90, 0.94, 0.98), ice);

    vec3 surface = mix(oceanCol, biome, coast) * (0.04 + 1.08 * max(0.0, ndl));
    surface += vec3(0.78, 0.90, 1.0) * oceanSpec * 0.52;
    surface += vec3(0.88, 0.42, 0.16) * dusk * 0.18;

    // Warm golden city-light constellations on the night hemisphere (iconic PS3 Gaia signature!)
    float nightMask = smoothstep(0.08, -0.18, ndl);
    float cityZone = coast * (1.0 - ice) * smoothstep(0.02, 0.25, elev - sea) * (1.0 - smoothstep(0.35, 0.65, alt));
    float clusters = smoothstep(0.58, 0.78, fbm3(rn * 16.0)) * smoothstep(0.54, 0.82, fbm3(rn * 48.0));
    float cityPulse = 0.85 + 0.35 * fft(clamp(fract(rn.x * 2.5 + rn.z), 0.04, 0.92));
    surface += vec3(1.0, 0.74, 0.32) * clusters * cityZone * nightMask * (1.45 + uMid * 0.65) * cityPulse;

    // Swirling volumetric cloud layer + subtle cloud shadow onto Earth
    float cl = ps3Clouds(rn, uTime);
    float clShadow = ps3Clouds(normalize(rn + sunDir * 0.012), uTime);
    surface *= 1.0 - clShadow * 0.38 * day;
    vec3 cloudLit = vec3(0.92, 0.95, 1.0) * (0.05 + 1.05 * max(0.0, ndl)) + vec3(0.85, 0.45, 0.22) * dusk * 0.24;
    surface = mix(surface, cloudLit, cl * 0.86);

    // Subtle audio-reactive polar aurora rings around high latitudes
    float auroraBand = exp(-pow((lat - 0.82) * 11.0, 2.0));
    float auroraWave = 0.5 + 0.5 * sin(atan(rn.z, rn.x) * 7.0 + uTime * 1.4 + fbm3(rn * 6.0) * 4.0);
    surface += mix(vec3(0.10, 0.95, 0.62), vec3(0.24, 0.72, 1.0), auroraWave) * auroraBand * auroraWave * (0.22 + uEnergy * 0.62) * (0.35 + 0.65 * nightMask);

    // Inner atmospheric Fresnel scatter
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.4);
    surface += vec3(0.20, 0.62, 1.0) * fres * (0.38 + 0.68 * day + uEnergy * 0.18);
    col = surface;
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    col += vec3(0.35, 0.82, 1.0) * exp(-abs(uv.y - (-0.40 + sp * 0.08)) * 180.0) * (0.24 + sp * 0.55);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  // PS2 BIOS / AUDIO CD: TOWERS OF LIGHT & SEVEN ORBITING PLASMA ORBS
  ps2towers3d: COMMON_HEADER + `
vec3 ps2TowerDE(vec3 p) {
  float cellSize = 1.18;
  vec2 id = floor((p.xz + cellSize * 0.5) / cellSize);
  vec2 q = mod(p.xz + cellSize * 0.5, cellSize) - cellSize * 0.5;
  float cid = hash(id);
  float freqBin = clamp(fract(cid * 3.71) * 0.82 + 0.04, 0.02, 0.94);
  float bE = fft(freqBin);
  // Sparse cathedral of PS2 translucent crystal monolith towers
  float centerClear = smoothstep(0.65, 2.35, length(id));
  float towerH = (0.45 + cid * 2.45 + bE * 1.25) * centerClear;
  vec3 d = abs(vec3(q.x, p.y - (towerH * 0.5 - 2.15), q.y)) - vec3(0.22, towerH * 0.5 + 0.05, 0.22);
  float boxD = length(max(d, 0.0)) + min(max(d.x, max(d.y, d.z)), 0.0);
  float floorD = p.y + 2.15;
  return vec3(min(boxD, floorD), cid, bE);
}

vec3 ps2OrbPos(float idx, float t) {
  float a = t * (0.72 + idx * 0.055) + idx * 0.8976;
  float r = 0.88 + 0.26 * sin(t * 0.45 + idx * 1.3) + uBass * 0.24;
  float x = cos(a) * r * (1.0 + 0.22 * sin(t * 0.35 + idx));
  float y = sin(a * 1.35 + idx * 0.9) * (0.42 + uMid * 0.24) + 0.12;
  float z = sin(a) * r - 3.6;
  return vec3(x, y, z);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uTime * 0.88;

  // Classic PS2 midnight abyssal sapphire fog backdrop
  vec3 col = mix(vec3(0.004, 0.012, 0.040), vec3(0.020, 0.075, 0.225), smoothstep(-0.45, 0.35, uv.y));
  col += vec3(0.040, 0.16, 0.44) * exp(-dot(uv, uv) * 2.1) * (0.85 + uBass * 0.45);

  float yaw = sin(uTime * 0.14) * 0.32 + uCam.x * 1.4;
  float pitch = -0.16 + uCam.y * 0.6;
  vec3 ro = vec3(sin(yaw) * 1.2, 0.68 + sin(uTime * 0.24) * 0.18, 0.8 - uFlow * 0.35);
  vec3 ww = normalize(vec3(0.0, pitch - 0.14, -1.0));
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.45 * ww);

  // Volumetric frosted-glass crystal towers raymarch (translucent PS2 monoliths)
  float dist = 0.4;
  vec3 towerAccum = vec3(0.0);
  for (int i = 0; i < 40; i++) {
    vec3 p = ro + rd * dist;
    vec3 res = ps2TowerDE(p);
    float d = res.x;
    float bandE = res.z;
    float edgeGlow = exp(-abs(d) * 13.0) * exp(-dist * 0.125);
    vec3 glassTint = mix(vec3(0.08, 0.38, 0.90), vec3(0.36, 0.82, 1.0), bandE);
    towerAccum += glassTint * edgeGlow * (0.068 + bandE * 0.058);
    if (d < 0.014) {
      float depthFog = exp(-dist * 0.15);
      float topFace = smoothstep(-0.2, 0.85, p.y + 1.25);
      col += mix(vec3(0.025, 0.14, 0.42), vec3(0.22, 0.62, 1.0), topFace * (0.5 + bandE * 0.5)) * depthFog * 0.48;
      dist += 0.22;
    } else {
      dist += max(0.10, d * 0.78);
    }
    if (dist > 17.5) break;
  }
  col += towerAccum;

  // The iconic Seven Luminous PS2 Orbs + Silky Comet Ribbon Trails
  vec3 orbOrigin = vec3(0.0, 0.0, 0.0);
  vec3 camFwd = normalize(vec3(0.0, -0.04, -1.0));
  vec3 camRight = normalize(cross(camFwd, vec3(0.0, 1.0, 0.0)));
  vec3 camUp = cross(camRight, camFwd);
  vec3 orbRd = normalize(uv.x * camRight + uv.y * camUp + 1.45 * camFwd);
  mat2 orbRot = rot2(uCam.x * 0.85);

  for (int o = 0; o < 7; o++) {
    float fi = float(o);
    float obFreq = fft(clamp(0.06 + fi * 0.12, 0.02, 0.92));
    for (int k = 0; k < 5; k++) {
      float fk = float(k);
      float trailT = t - fk * 0.068;
      vec3 op = ps2OrbPos(fi, trailT);
      op.xz = orbRot * (op.xz - vec2(0.0, -3.6)) + vec2(0.0, -3.6);
      op.y += uCam.y * 0.55;
      float proj = dot(op - orbOrigin, orbRd);
      if (proj > 0.1) {
        vec3 closest = orbOrigin + orbRd * proj;
        float d2 = dot(closest - op, closest - op);
        float decay = exp(-fk * 0.46);
        float sizeBoost = 1.0 + obFreq * 0.48;
        float core = exp(-d2 * (k == 0 ? 440.0 / sizeBoost : 300.0)) * decay;
        float halo = exp(-d2 * 32.0) * decay * 0.40;
        vec3 orbCol = mix(vec3(0.28, 0.80, 1.0), vec3(0.92, 0.97, 1.0), k == 0 ? 0.78 : 0.28);
        col += orbCol * (core * (1.38 + uEnergy * 0.55) + halo * (0.54 + obFreq * 0.65));
      }
    }
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    col += vec3(0.38, 0.82, 1.0) * exp(-abs(uv.y - (-0.40 + sp * 0.09)) * 175.0) * (0.24 + sp * 0.55);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  // PS1 SOUNDSCOPE (1994 PlayStation Audio CD Visualizer — Gouraud Phosphor Ribbons & Morphing Star Polyhedra)
  ps1soundscope3d: COMMON_HEADER + `
vec3 ps1Rainbow(float x) {
  return 0.52 + 0.48 * cos(6.28318 * (x + vec3(0.00, 0.33, 0.67)));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uTime * 0.95;

  // Pitch-black Sony Trinitron CRT void with delicate warm phosphor ambient
  vec3 col = vec3(0.004, 0.005, 0.010);

  // Subtle camera spin + interactive orbit
  vec2 p = rot2(sin(t * 0.22) * 0.35 + uCam.x * 1.6) * uv;
  p *= 1.0 - uBass * 0.08 + uCam.y * 0.25;

  // 1. Classic PS1 SoundScope morphing 3D kaleidoscopic star-ribbon rings (8 decaying phosphor echo frames)
  float r = length(p);
  float ang = atan(p.y, p.x);
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float lagT = t - fi * 0.085;
    float petals = 3.0 + floor(mod(uTime * 0.08, 4.0));
    float spin = lagT * (0.65 + fi * 0.06) * (mod(fi, 2.0) < 0.5 ? 1.0 : -1.0);
    float aRot = ang + spin;
    float fBin = fft(clamp(abs(sin(aRot * 0.5)) * 0.88 + 0.04, 0.02, 0.94));
    float wVal = wave(clamp(fract(aRot / 6.28318 + 0.5), 0.01, 0.99));

    float targetR = 0.20 + fi * 0.036
                  + sin(aRot * petals + lagT * 1.8) * (0.085 + uBass * 0.095)
                  + cos(aRot * (petals + 2.0) - lagT * 1.2) * (0.04 + uMid * 0.065)
                  + wVal * (0.035 + uEnergy * 0.055)
                  + fBin * 0.09;

    float d = abs(r - targetR);
    float line = exp(-d * 115.0) * (1.0 - fi * 0.095);
    float glow = exp(-d * 24.0) * 0.16 * (1.0 - fi * 0.09);
    vec3 cRib = ps1Rainbow(aRot / 6.28318 + lagT * 0.16 + fi * 0.09);
    col += cRib * (line * 0.88 + glow * (0.5 + uHigh * 0.6));
  }

  // 2. PS1 twin stereo Lissajous / oscilloscope Gouraud ribbon sweeping across center
  float xNorm = clamp(uv.x * 0.58 + 0.5, 0.01, 0.99);
  float wL = wave(xNorm);
  float wR = wave(clamp(1.0 - xNorm, 0.01, 0.99));
  float yRibbon1 = wL * (0.24 + uMid * 0.14) + sin(uv.x * 4.5 + t * 2.2) * 0.045;
  float yRibbon2 = wR * (0.22 + uBass * 0.14) - cos(uv.x * 3.8 - t * 1.8) * 0.045;
  float dRib1 = abs(uv.y - yRibbon1);
  float dRib2 = abs(uv.y - yRibbon2);
  col += ps1Rainbow(xNorm + t * 0.24) * (exp(-dRib1 * 135.0) * 0.72 + exp(-dRib1 * 26.0) * 0.18);
  col += ps1Rainbow(xNorm + 0.45 - t * 0.18) * (exp(-dRib2 * 135.0) * 0.58 + exp(-dRib2 * 26.0) * 0.15);

  // 3. Radial dot-matrix phosphor spark vertices (signature PS1 CD player starbursts)
  for (int k = 0; k < 16; k++) {
    float fk = float(k);
    float ka = fk * 0.392699 + t * 0.45;
    float fv = fft(clamp(0.05 + fk * 0.055, 0.02, 0.94));
    vec2 spPos = vec2(cos(ka), sin(ka)) * (0.14 + fv * 0.34);
    float sd = length(p - spPos);
    col += ps1Rainbow(fk / 16.0 + t * 0.2) * (exp(-sd * 95.0) * 0.85 + exp(-sd * 18.0) * 0.16);
  }

  // Subtle authentic Sony Trinitron CRT micro-scanline modulation (very gentle, razor sharp)
  float scan = 0.94 + 0.06 * sin(gl_FragCoord.y * 3.14159);
  col *= scan;

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    col += vec3(0.42, 0.96, 1.0) * exp(-abs(uv.y - (-0.42 + sp * 0.08)) * 180.0) * (0.25 + sp * 0.55);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.08), 1.0);
}
`,

  // PSP MUSIC VISUALIZER (PlayStation Portable Liquid Silk Waves & Glowing Harmonic Light Strands)
  pspxmb3d: COMMON_HEADER + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float px = 1.5 / min(uRes.x, uRes.y);
  float t = uFlow * 0.72;

  // Glossy PSP dynamic color mood (cycles gently between Royal Cobalt, Twilight Amethyst & Warm Sunset Rose)
  float cyc = uTime * 0.07;
  vec3 cA = mix(vec3(0.02, 0.09, 0.30), vec3(0.16, 0.04, 0.24), 0.5 + 0.5 * sin(cyc));
  vec3 cB = mix(vec3(0.05, 0.26, 0.62), vec3(0.42, 0.12, 0.34), 0.5 + 0.5 * sin(cyc + 1.4));
  vec3 col = mix(cA * 0.45, cB, smoothstep(0.0, 0.65, uv.y) * (1.0 - 0.35 * abs(uv.x - 0.5)));
  col += cB * 0.35 * exp(-dot(p - vec2(0.0, 0.05), p - vec2(0.0, 0.05)) * 1.8);

  // 12 interwoven PSP glowing liquid-light sine strands forming a silky translucent ribbon curtain
  for (int i = 0; i < 12; i++) {
    float fi = float(i);
    float u = fi / 11.0;
    float fBin = fft(clamp(uv.x * 0.84 + 0.04, 0.02, 0.94));
    float wVal = wave(clamp(uv.x * 0.90 + u * 0.05, 0.01, 0.99));

    float k1 = 1.65 + u * 1.45;
    float k2 = 2.95 - u * 0.95;
    float ph1 = t * (0.95 + u * 0.42) + fi * 0.34 + uCam.x * 2.0;
    float ph2 = -t * (0.62 + u * 0.28) + fi * 0.52;

    float yS = sin(p.x * k1 + ph1) * (0.14 + uBass * 0.11)
             + cos(p.x * k2 + ph2) * (0.055 + fBin * 0.085)
             + wVal * (0.032 + uMid * 0.055)
             + (u - 0.5) * 0.08 + uCam.y * 0.24;

    float slope = cos(p.x * k1 + ph1) * k1 * (0.14 + uBass * 0.11);
    float dist = abs(p.y - yS) / sqrt(1.0 + slope * slope);

    float strand = smoothstep(px * 2.4, 0.0, dist);
    float silkHalo = exp(-dist * (16.0 + u * 10.0));
    vec3 tint = mix(vec3(0.32, 0.84, 1.0), vec3(1.0, 0.66, 0.88), u);
    tint = mix(tint, vec3(1.0, 0.94, 0.72), fBin * 0.45);
    col += tint * (strand * 0.34 + silkHalo * (0.095 + fBin * 0.085)) * (0.78 + uEnergy * 0.55);
  }

  // Glossy PSP upper glass reflection sheen & fine trailing sparkles
  float glassSheen = smoothstep(0.62, 0.98, uv.y) * 0.08;
  col += vec3(0.75, 0.90, 1.0) * glassSheen;
  col += starField(p * 0.75 + vec2(-uTime * 0.06, 0.0)) * (0.35 + uHigh * 0.45);

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.96));
    col += vec3(0.78, 0.94, 1.0) * exp(-abs(p.y - (-0.40 + sp * 0.09)) * 180.0) * (0.24 + sp * 0.55);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.05), 1.0);
}
`,

  // PS4 / PS VITA FLOW (Signature PlayStation Cobalt Wave Curtain & Volumetric Bokeh Spheres)
  ps4flow3d: COMMON_HEADER + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uTime * 0.32;

  // Signature PlayStation 4 Cobalt-Blue luminous backdrop (#001f66 -> #0058c4 -> #0092ff)
  vec3 deepPs = vec3(0.008, 0.055, 0.24);
  vec3 midPs  = vec3(0.015, 0.22, 0.66);
  vec3 glowPs = vec3(0.10, 0.58, 0.98);
  vec3 col = mix(deepPs, midPs, smoothstep(0.0, 0.72, uv.y + 0.15 * uv.x));
  col += glowPs * 0.36 * exp(-dot(p - vec2(0.12, -0.05), p - vec2(0.12, -0.05)) * 1.35);

  // Flowing 3D translucent draped PS4 "Flow" volumetric silk curtains
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float u = fi / 4.0;
    vec2 wp = p * (1.25 + u * 0.45) + vec2(uCam.x * 0.5, uCam.y * 0.35);
    float n1 = fbm(vec2(wp.x * 1.15 + t * (0.26 + u * 0.08) + fi * 1.7, wp.y * 0.85 - t * 0.14));
    float fSamp = fft(clamp(uv.x * 0.85 + 0.04, 0.02, 0.92));
    float ridge = sin(wp.x * 2.1 + wp.y * 1.4 + n1 * 4.2 + t * (0.55 + u * 0.18));
    float fold = pow(0.5 + 0.5 * ridge, 4.0);
    float causticRim = pow(1.0 - abs(ridge), 9.0) * (0.35 + fSamp * 0.75);
    vec3 foldCol = mix(vec3(0.06, 0.48, 0.98), vec3(0.62, 0.92, 1.0), u * 0.55 + causticRim * 0.45);
    col += foldCol * (fold * 0.085 + causticRim * 0.15) * (0.80 + uBass * 0.52);
  }

  // Drifting soft-focus PS4 / PS Vita translucent bokeh light spheres
  for (int b = 0; b < 14; b++) {
    float fb = float(b);
    vec2 seed = hash22(vec2(fb * 7.31, fb * 19.17));
    float speed = 0.06 + seed.x * 0.10;
    vec2 bp = vec2(
      fract(seed.x + uTime * speed * 0.35) * 2.2 - 1.1,
      fract(seed.y + uTime * speed * 0.22 + sin(uTime * 0.4 + fb) * 0.04) * 1.35 - 0.675
    );
    float rad = 0.028 + seed.y * 0.068 + uBass * 0.008;
    float d = length(p - bp);
    float disc = smoothstep(rad, rad * 0.35, d);
    float ring = smoothstep(rad * 1.05, rad * 0.82, d) * smoothstep(rad * 0.58, rad * 0.88, d);
    float pulse = 0.55 + 0.45 * sin(uTime * (0.9 + seed.x * 1.8) + fb * 2.1);
    vec3 bCol = mix(vec3(0.32, 0.78, 1.0), vec3(0.88, 0.96, 1.0), seed.y);
    col += bCol * (disc * 0.075 + ring * 0.055) * pulse * (0.85 + uHigh * 0.55);
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.96));
    col += vec3(0.55, 0.90, 1.0) * exp(-abs(p.y - (-0.40 + sp * 0.09)) * 180.0) * (0.24 + sp * 0.55);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.05), 1.0);
}
`,

  // =========================================================================================
  // PLAYSTATION BACKGROUNDS & 30TH ANNIVERSARY COLLECTION (PS5 / PS4 / PS3 / PS2 / PS1 / VITA)
  // =========================================================================================

  // 1. PS5 GOLDEN STARDUST (Launch Boot & Welcome Hub Warm Amber/Gold Particle Wave)
  ps5boot3d: COMMON_HEADER + PS_SYMBOLS_GLSL + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uTime * 0.28;

  // Deep obsidian-midnight PS5 launch backdrop with warm bronze lower bloom
  vec3 col = mix(vec3(0.014, 0.018, 0.036), vec3(0.032, 0.028, 0.052), smoothstep(0.0, 1.0, uv.y));
  col += vec3(0.18, 0.11, 0.04) * exp(-dot(p - vec2(0.12, -0.06), p - vec2(0.12, -0.06)) * 1.35) * (0.85 + uBass * 0.45);
  col += vec3(0.05, 0.10, 0.22) * exp(-dot(p - vec2(-0.45, 0.28), p - vec2(-0.45, 0.28)) * 1.5);

  // Diagonal undulating PS5 golden silk-stardust currents
  vec2 dp = rot2(-0.32 + uCam.x * 0.25) * p + vec2(0.0, uCam.y * 0.2);
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float u = fi / 5.0;
    float fBin = fft(clamp(0.08 + u * 0.72, 0.02, 0.94));
    float yStream = sin(dp.x * (1.8 + u * 0.9) + t * (1.1 + u * 0.35) + fi * 1.1) * (0.14 + uBass * 0.07)
                  + cos(dp.x * 3.2 - t * 0.8 + fi * 1.7) * 0.045
                  + (u - 0.5) * 0.28;
    float dist = abs(dp.y - yStream);
    float ribbon = exp(-dist * (12.0 + u * 7.0)) * (0.16 + fBin * 0.22);
    float goldCore = exp(-dist * 46.0) * (0.14 + uMid * 0.22);
    vec3 goldCol = mix(vec3(0.95, 0.68, 0.26), vec3(1.0, 0.90, 0.64), 0.4 + 0.6 * sin(dp.x * 2.5 + fi));
    col += goldCol * (ribbon + goldCore) * (0.78 + uEnergy * 0.45);
  }

  // 4 parallax layers of iconic PS5 shimmering golden stardust motes & tiny bokeh embers
  for (int l = 0; l < 4; l++) {
    float fl = float(l);
    float sc = 12.0 + fl * 10.0;
    vec2 sp = dp * sc + vec2(-uTime * (0.55 + fl * 0.22), sin(dp.x * 1.4 + uTime * 0.3 + fl) * 0.7);
    vec2 cell = floor(sp);
    vec2 f = fract(sp) - 0.5;
    vec2 rnd = hash22(cell + fl * 53.1);
    if (rnd.x > 0.52) {
      vec2 pos = (rnd - 0.5) * 0.42;
      float d = length(f - pos);
      float mask = smoothstep(0.24, 0.04, d);
      float bandEnv = exp(-pow(dp.y * (2.2 + fl * 0.35), 2.0));
      float twinkle = 0.45 + 0.55 * sin(uTime * (2.4 + rnd.y * 4.0) + rnd.x * 32.0);
      float glow = (exp(-d * d * (55.0 + fl * 28.0)) * 0.42 + exp(-d * d * 280.0) * 0.95) * mask;
      vec3 sparkCol = mix(vec3(1.0, 0.72, 0.28), vec3(1.0, 0.95, 0.80), rnd.y);
      col += sparkCol * glow * twinkle * (0.35 + 0.85 * bandEnv) * (0.85 + uHigh * 0.75);
    }
  }

  // Subtle distant PS5 golden micro-symbol glints drifting in the stardust
  vec2 symUv = p * 5.2 + vec2(-uTime * 0.14, uTime * 0.08) + uCam * 0.35;
  vec2 sCell = floor(symUv);
  vec2 sF = fract(symUv) - 0.5;
  vec2 sRnd = hash22(sCell + 19.3);
  if (sRnd.x > 0.78) {
    vec2 q = rot2(uTime * 0.35 + sRnd.y * 6.28) * (sF - (sRnd - 0.5) * 0.26);
    float sd = psSymbolSDF(q, floor(sRnd.y * 4.0), 0.14, 0.018);
    float env = smoothstep(0.46, 0.26, max(abs(sF.x), abs(sF.y)));
    float stroke = smoothstep(0.022, 0.0, sd) * env;
    col += vec3(1.0, 0.84, 0.48) * stroke * (0.16 + uHigh * 0.22);
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.96));
    col += vec3(1.0, 0.82, 0.44) * exp(-abs(p.y - (-0.40 + sp * 0.09)) * 180.0) * (0.24 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.08), 1.0);
}
`,

  // 2. PS5 30TH ANNIVERSARY EDITION (Heritage Matte Grey, Quad-Color Ribbons & Embossed Glass Symbols)
  ps530th3d: COMMON_HEADER + PS_SYMBOLS_GLSL + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float px = 1.6 / min(uRes.x, uRes.y);
  float t = uTime * 0.24;

  // Authentic PlayStation 30th Anniversary Heritage Grey studio canvas
  vec3 bgTop = vec3(0.76, 0.77, 0.79);
  vec3 bgMid = vec3(0.60, 0.62, 0.65);
  vec3 bgBot = vec3(0.41, 0.43, 0.47);
  vec3 col = mix(bgBot, bgMid, smoothstep(0.0, 0.52, uv.y));
  col = mix(col, bgTop, smoothstep(0.48, 1.0, uv.y));
  // Subtle diagonal brushed console-shell specular studio sweep
  float studioLight = exp(-pow((p.x * 0.62 + p.y * 0.78 - 0.14) * 1.45, 2.0));
  col += vec3(0.11, 0.11, 0.12) * studioLight;
  // Micro-fine anodized matte grain
  col += (hash(gl_FragCoord.xy * 0.5) - 0.5) * 0.012;

  // 4 iconic PlayStation 30th Anniversary heritage silk ribbons (Crimson, Gold, Emerald, Cobalt)
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float u = fi / 3.0;
    float fBin = fft(clamp(0.10 + u * 0.70, 0.02, 0.94));
    float yRib = sin(p.x * (1.45 + fi * 0.22) + t * (0.95 + fi * 0.14) + fi * 0.75 + uCam.x * 1.4) * (0.11 + uBass * 0.065)
               + cos(p.x * 0.85 - t * 0.65 + fi) * 0.055
               + (u - 0.5) * 0.14 + uCam.y * 0.22;
    float dy = p.y - yRib;
    float band = exp(-abs(dy) * 16.0) * (0.28 + fBin * 0.22);
    float edge = smoothstep(px * 2.5, 0.0, abs(dy)) * 0.26;
    vec3 cH = (i == 0) ? vec3(0.88, 0.18, 0.22) :
              (i == 1) ? vec3(0.96, 0.72, 0.10) :
              (i == 2) ? vec3(0.04, 0.68, 0.44) :
                         vec3(0.08, 0.42, 0.92);
    col = mix(col, cH, clamp(band * 0.58 + edge * 0.45, 0.0, 0.82));
  }

  // Celebratory floating 3D parallax PlayStation button symbols (Triangle, Circle, Cross, Square)
  for (int l = 0; l < 2; l++) {
    float fl = float(l);
    float scale = (l == 0) ? 3.2 : 5.4;
    vec2 sp = p * scale + vec2(-uTime * (0.10 + fl * 0.07), uTime * (0.05 + fl * 0.04)) + uCam * (0.45 + fl * 0.25);
    vec2 cell = floor(sp);
    vec2 f = fract(sp) - 0.5;
    vec2 rnd = hash22(cell + fl * 31.7 + 7.1);
    if (rnd.x > 0.36) {
      float kind = mod(cell.x + cell.y * 2.0 + fl, 4.0);
      vec2 off = (rnd - 0.5) * 0.20;
      float ang = sin(uTime * 0.45 + rnd.y * 6.28) * 0.42;
      vec2 q = rot2(ang) * (f - off);
      vec2 qSh = rot2(ang) * (f - off - vec2(0.025, -0.032));
      float r = (l == 0) ? 0.19 : 0.16;
      float th = (l == 0) ? 0.028 : 0.024;
      float d = psSymbolSDF(q, kind, r, th);
      float dSh = psSymbolSDF(qSh, kind, r, th);
      float env = smoothstep(0.47, 0.30, max(abs(f.x), abs(f.y)));
      float shadow = smoothstep(0.055, -0.01, dSh) * 0.18 * env;
      float fill = smoothstep(px * scale * 1.4, -px * scale * 0.5, d) * env;
      float beatGlow = exp(-max(0.0, d) * 14.0) * (0.14 + uEnergy * 0.24) * env;
      vec3 symCol = psSymbolColor(kind);
      col *= (1.0 - shadow);
      col = mix(col, mix(symCol, vec3(0.98), 0.16), fill * (l == 0 ? 0.92 : 0.62));
      col += symCol * beatGlow * (l == 0 ? 0.45 : 0.24);
    }
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.96));
    col = mix(col, vec3(0.08, 0.42, 0.92), exp(-abs(p.y - (-0.41 + sp * 0.09)) * 170.0) * (0.45 + sp * 0.50));
  }
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`,

  // 3. PS5 30TH ANNIVERSARY: PS1 CLASSIC THEME (1994 Warm Stone Grey & Iconic Boot Diamond Glow)
  ps5annivps13d: COMMON_HEADER + PS_SYMBOLS_GLSL + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float px = 1.6 / min(uRes.x, uRes.y);
  float t = uTime * 0.22;

  // Classic 1994 PlayStation pale studio grey with subtle console lid contour shading
  vec3 col = mix(vec3(0.74, 0.75, 0.77), vec3(0.89, 0.90, 0.91), smoothstep(0.0, 0.85, uv.y));
  // Subtle Sony PS1 top-shell vent louvers in background
  float vents = smoothstep(0.82, 0.96, sin(uv.y * 145.0)) * smoothstep(0.68, 0.98, uv.y) * 0.032;
  col -= vec3(vents);

  // Iconic 1994 PS1 SCE boot amber-gold & ruby faceted diamond radiance in center
  vec2 dp = rot2(0.785398 + sin(t * 0.4) * 0.05 + uCam.x * 0.35) * (p - vec2(0.0, 0.03 + uCam.y * 0.15));
  float diam = max(abs(dp.x), abs(dp.y));
  float outerDia = smoothstep(0.272 + uBass * 0.032, 0.266 + uBass * 0.032, diam);
  float innerDia = smoothstep(0.140 + uMid * 0.022, 0.135 + uMid * 0.022, diam);
  vec3 amberGrad = mix(vec3(0.95, 0.42, 0.06), vec3(1.0, 0.82, 0.22), clamp(p.y * 2.4 + 0.5, 0.0, 1.0));
  vec3 rubyGrad = mix(vec3(0.84, 0.12, 0.10), vec3(0.98, 0.54, 0.10), clamp(-p.x * 2.2 + 0.5, 0.0, 1.0));
  // Crisp beveled triangular fold shading across the SCE diamond
  float bevelSplit = smoothstep(-0.008, 0.008, dp.x + dp.y);
  amberGrad *= mix(0.88, 1.08, bevelSplit);
  rubyGrad *= mix(1.08, 0.88, bevelSplit);
  col += vec3(0.22, 0.11, 0.03) * exp(-diam * 4.5) * (0.45 + uBass * 0.45);
  col = mix(col, amberGrad, outerDia * 0.94);
  col = mix(col, rubyGrad, innerDia * 0.96);
  // Crisp specular diamond rim highlight
  float diaRim = exp(-abs(diam - (0.269 + uBass * 0.032)) * 220.0);
  col += vec3(1.0, 0.94, 0.72) * diaRim * 0.45;
  // Crisp concentric diamond acoustic rings pulsing outward
  for (int r = 0; r < 4; r++) {
    float fr = float(r);
    float rad = fract(t * 0.28 + fr * 0.25) * 0.65 + 0.24;
    float ring = exp(-abs(diam - rad) * 85.0) * (1.0 - (rad - 0.24) / 0.65);
    col = mix(col, vec3(0.96, 0.58, 0.14), ring * (0.35 + uEnergy * 0.40));
  }

  // Subtle embossed architectural △ ○ × □ watermarks across the studio grey field
  vec2 gp = p * 5.6 + vec2(uTime * 0.06, -uTime * 0.03);
  vec2 cell = floor(gp);
  vec2 f = fract(gp) - 0.5;
  float kind = mod(cell.x + cell.y, 4.0);
  float d = psSymbolSDF(f, kind, 0.17, 0.022);
  float dHi = psSymbolSDF(f - vec2(-0.015, 0.015), kind, 0.17, 0.022);
  float env = smoothstep(0.46, 0.28, max(abs(f.x), abs(f.y)));
  float mask = smoothstep(0.018, 0.0, d) * env;
  float hi = smoothstep(0.018, 0.0, dHi) * env;
  float radialFade = smoothstep(0.32, 0.62, length(p));
  col -= vec3(0.055) * mask * radialFade;
  col += vec3(0.045) * hi * radialFade;

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.96));
    col = mix(col, vec3(0.90, 0.34, 0.08), exp(-abs(p.y - (-0.41 + sp * 0.08)) * 175.0) * (0.45 + sp * 0.55));
  }
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`,

  // 4. PS5 30TH ANNIVERSARY: PS2 MIDNIGHT VOID THEME (Diagonal Glass Beams & Sapphire Mist)
  ps5annivps23d: COMMON_HEADER + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uTime * 0.30;

  // Deep velvety PS2 midnight abyssal void
  vec3 col = mix(vec3(0.005, 0.010, 0.032), vec3(0.012, 0.042, 0.145), smoothstep(0.0, 0.85, 1.0 - uv.y));

  // Rolling volumetric sapphire fog clouds along the lower void
  float n1 = fbm(vec2(p.x * 1.4 + t * 0.22 + uCam.x * 0.8, p.y * 1.8 - t * 0.12));
  float n2 = fbm(vec2(p.x * 2.8 - t * 0.18, p.y * 2.4 + t * 0.15));
  float mistBand = smoothstep(0.35, -0.50, p.y) * (0.45 + 0.55 * n1) * (0.55 + 0.45 * n2);
  col += vec3(0.05, 0.26, 0.78) * mistBand * (0.75 + uBass * 0.55);

  // Iconic PS2 30th Anniversary diagonal translucent frosted-glass prism beams
  vec2 bp = rot2(0.44 + uCam.x * 0.25) * p;
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    float xBeam = (fi - 3.0) * 0.26 + sin(t * 0.45 + fi * 1.1) * 0.06;
    float fBin = fft(clamp(0.08 + fi * 0.12, 0.02, 0.94));
    float d = abs(bp.x - xBeam);
    float shaft = exp(-d * 18.0) * (0.14 + fBin * 0.24);
    float edge = exp(-abs(d - 0.048) * 120.0) * (0.20 + uHigh * 0.28);
    float vFade = smoothstep(-0.75, 0.15, bp.y) * smoothstep(0.85, -0.15, bp.y);
    col += mix(vec3(0.08, 0.42, 0.96), vec3(0.55, 0.88, 1.0), edge) * (shaft + edge) * vFade;
  }

  // Drifting sapphire light-orb fireflies
  for (int k = 0; k < 10; k++) {
    float fk = float(k);
    vec2 sd = hash22(vec2(fk * 11.7, fk * 29.3));
    vec2 op = vec2(
      sin(t * (0.5 + sd.x * 0.4) + fk * 1.9) * 0.62,
      cos(t * (0.42 + sd.y * 0.35) + fk * 2.3) * 0.32 + uCam.y * 0.25
    );
    float d = length(p - op);
    float fv = fft(clamp(0.05 + fk * 0.085, 0.02, 0.92));
    col += vec3(0.32, 0.78, 1.0) * (exp(-d * 18.0) * 0.22 + exp(-d * 68.0) * 0.85) * (0.75 + fv * 0.85);
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.96));
    col += vec3(0.35, 0.82, 1.0) * exp(-abs(p.y - (-0.41 + sp * 0.09)) * 180.0) * (0.25 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.08), 1.0);
}
`,

  // 5. PS5 30TH ANNIVERSARY: PS3 SILK HORIZON THEME (4K Modernized Satin Sapphire & Silver Silk)
  ps5annivps33d: COMMON_HEADER + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float px = 1.5 / min(uRes.x, uRes.y);
  float t = uTime * 0.24;

  // Modernized 4K PS5-era PS3 Anniversary deep sapphire-slate backdrop
  vec3 col = mix(vec3(0.015, 0.032, 0.095), vec3(0.055, 0.145, 0.34), smoothstep(0.0, 0.65, uv.y));
  col = mix(col, vec3(0.018, 0.048, 0.14), smoothstep(0.60, 1.0, uv.y));
  col += vec3(0.08, 0.20, 0.44) * exp(-dot(p - vec2(0.15, 0.06), p - vec2(0.15, 0.06)) * 1.3);

  // Diagonal 4K satin frosted-glass ribbon curtain (iconic PS5 30th PS3 sweep)
  vec2 dp = rot2(0.14) * p;
  for (int i = 0; i < 10; i++) {
    float fi = float(i);
    float u = fi / 9.0;
    float fBin = fft(clamp(uv.x * 0.84 + 0.04, 0.02, 0.94));
    float yW = sin(dp.x * (1.55 + u * 1.1) + t * (0.72 + u * 0.32) + fi * 0.52 + uCam.x * 1.6) * (0.14 + uBass * 0.08)
             + cos(dp.x * 2.4 - t * 0.55 + fi * 0.8) * (0.042 + fBin * 0.045)
             + (u - 0.5) * 0.18 + uCam.y * 0.22;
    float slope = cos(dp.x * (1.55 + u * 1.1) + t * (0.72 + u * 0.32) + fi * 0.52 + uCam.x * 1.6) * (1.55 + u * 1.1) * (0.14 + uBass * 0.08);
    float dy = (dp.y - yW) / sqrt(1.0 + slope * slope);
    float drape = (dy > 0.0 ? exp(-dy * 38.0) : exp(dy * (7.5 + u * 5.0))) * 0.105;
    float edge = smoothstep(px * 2.4, 0.0, abs(dy)) * (0.34 + fBin * 0.30);
    vec3 tint = mix(vec3(0.76, 0.88, 1.0), vec3(1.0, 0.94, 0.82), 0.22 * sin(dp.x * 2.0 + fi) + 0.22);
    col += tint * (drape + edge * 0.72) * (0.82 + uEnergy * 0.38);
  }

  // Delicate warm silver-gold bokeh sparkles (zero square cell clipping)
  for (int l = 0; l < 2; l++) {
    float fl = float(l);
    vec2 sp = p * (9.0 + fl * 7.0) + vec2(-uTime * (0.18 + fl * 0.10), uTime * 0.08);
    vec2 cell = floor(sp);
    vec2 f = fract(sp) - 0.5;
    vec2 rnd = hash22(cell + fl * 47.3);
    if (rnd.x > 0.72) {
      vec2 pos = (rnd - 0.5) * 0.40;
      float d = length(f - pos);
      float mask = smoothstep(0.24, 0.04, d);
      float tw = 0.5 + 0.5 * sin(uTime * (1.6 + rnd.y * 2.8) + rnd.x * 30.0);
      col += mix(vec3(0.84, 0.92, 1.0), vec3(1.0, 0.90, 0.68), rnd.y) * (exp(-d * d * 48.0) * 0.36 + exp(-d * d * 240.0) * 0.72) * mask * tw * (0.75 + uHigh * 0.55);
    }
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.96));
    col += vec3(0.80, 0.92, 1.0) * exp(-abs(p.y - (-0.41 + sp * 0.08)) * 180.0) * (0.24 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.05), 1.0);
}
`,

  // 6. PS5 30TH ANNIVERSARY: PS4 COBALT WAVE THEME (Vibrant Electric Royal Blue & Glass Symbols)
  ps5annivps43d: COMMON_HEADER + PS_SYMBOLS_GLSL + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float px = 1.6 / min(uRes.x, uRes.y);
  float t = uTime * 0.30;

  // Signature PlayStation 4 electric cobalt studio gradient (#002678 -> #0066d6 -> #10a4ff)
  vec3 col = mix(vec3(0.008, 0.085, 0.36), vec3(0.020, 0.36, 0.84), smoothstep(0.0, 0.78, uv.y * 0.8 + uv.x * 0.3));
  col += vec3(0.14, 0.62, 1.0) * exp(-dot(p - vec2(-0.35, 0.32), p - vec2(-0.35, 0.32)) * 1.2) * (0.55 + uBass * 0.35);

  // Broad sweeping translucent PS4 wave folds
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float u = fi / 5.0;
    vec2 wp = p * (1.1 + u * 0.35) + vec2(uCam.x * 0.4, uCam.y * 0.3);
    float fSamp = fft(clamp(uv.x * 0.82 + 0.05, 0.02, 0.92));
    float w = sin(wp.x * 1.85 + wp.y * 1.15 + t * (0.62 + u * 0.16) + fi * 1.25 + fbm(wp * 1.1 + t * 0.14) * 2.4);
    float ridge = pow(0.5 + 0.5 * w, 3.6);
    float highlight = pow(1.0 - abs(w), 10.0) * (0.35 + fSamp * 0.65);
    col += mix(vec3(0.08, 0.54, 1.0), vec3(0.74, 0.94, 1.0), highlight) * (ridge * 0.08 + highlight * 0.14) * (0.85 + uBass * 0.45);
  }

  // Crisp frosted-glass drifting PlayStation △ ○ × □ watermarks
  vec2 sp = p * 3.8 + vec2(-uTime * 0.12, uTime * 0.06) + uCam * 0.35;
  vec2 cell = floor(sp);
  vec2 f = fract(sp) - 0.5;
  vec2 rnd = hash22(cell + 13.7);
  if (rnd.x > 0.42) {
    float kind = mod(cell.x + cell.y * 3.0, 4.0);
    vec2 q = rot2(sin(uTime * 0.35 + rnd.y * 6.28) * 0.45) * (f - (rnd - 0.5) * 0.18);
    float d = psSymbolSDF(q, kind, 0.17, 0.022);
    float env = smoothstep(0.46, 0.28, max(abs(f.x), abs(f.y)));
    float stroke = smoothstep(px * 4.5, 0.0, d) * env;
    float aura = exp(-max(0.0, d) * 16.0) * env;
    col += vec3(0.72, 0.92, 1.0) * (stroke * 0.28 + aura * 0.12) * (0.8 + uHigh * 0.5);
  }

  if (uShowEqLine > 0.5) {
    float spEq = fft(clamp(uv.x, 0.02, 0.96));
    col += vec3(0.70, 0.94, 1.0) * exp(-abs(p.y - (-0.41 + spEq * 0.09)) * 180.0) * (0.26 + spEq * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.04), 1.0);
}
`,

  // 7. PS5 WELCOME HUB: COSMIC NEBULA & ORBITAL HORIZON
  ps5cosmos3d: COMMON_HEADER + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uTime * 0.18;

  // Deep velvet space + crisp starfield
  vec3 col = vec3(0.008, 0.010, 0.028) + starField(p * 0.85 + vec2(uTime * 0.008, 0.0) + uCam * 0.18) * (0.9 + uHigh * 0.5);

  // Swirling PS5 Welcome Hub sapphire-violet & rose-gold cosmic dust clouds
  vec2 np = p * 1.35 + uCam * 0.28;
  float nA = fbm(np + vec2(t * 0.25, -t * 0.14));
  float nB = fbm(np * 1.9 + vec2(nA * 1.6 - t * 0.18, nA * 1.2 + t * 0.12));
  float nC = fbm(np * 3.1 - vec2(nB * 1.4, t * 0.22));
  vec3 neb = mix(vec3(0.06, 0.14, 0.48), vec3(0.42, 0.12, 0.56), smoothstep(0.28, 0.72, nA));
  neb = mix(neb, vec3(0.95, 0.58, 0.28), smoothstep(0.56, 0.86, nB * nC * 1.65));
  col += neb * smoothstep(0.22, 0.78, nB) * (0.68 + uMid * 0.48);

  // Luminous backlit orbital planet limb rising from the lower-right
  vec2 planetCtr = vec2(0.42, -0.92) + uCam * 0.14;
  float planetR = 0.82 + uBass * 0.015;
  float dP = length(p - planetCtr) - planetR;
  float limbGlow = exp(-max(0.0, dP) * 14.0) * smoothstep(-0.08, 0.02, dP);
  float sunArc = smoothstep(-0.3, 0.85, dot(normalize(p - planetCtr), normalize(vec2(-0.55, 0.82))));
  col += mix(vec3(0.18, 0.56, 1.0), vec3(1.0, 0.82, 0.48), sunArc * 0.75) * limbGlow * (1.25 + uEnergy * 0.65);
  // Dark shadowed planet silhouette eclipsing the background nebula
  float bodyMask = smoothstep(0.008, -0.012, dP);
  vec3 nightPlanet = vec3(0.012, 0.018, 0.042) + vec3(0.10, 0.32, 0.72) * exp(-abs(dP) * 28.0) * sunArc;
  col = mix(col, nightPlanet, bodyMask);

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.96));
    col += vec3(0.96, 0.78, 0.46) * exp(-abs(p.y - (-0.41 + sp * 0.09)) * 180.0) * (0.26 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  // 8. PS5 DUALSENSE & ASTRO SYMBOLS (Futuristic White Hardware Studio & Blue LED Rim)
  ps5astro3d: COMMON_HEADER + PS_SYMBOLS_GLSL + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float px = 1.6 / min(uRes.x, uRes.y);
  float t = uTime * 0.25;

  // Ultra-clean PlayStation 5 matte-white & brushed platinum studio backdrop
  vec3 col = mix(vec3(0.84, 0.87, 0.92), vec3(0.96, 0.97, 0.99), smoothstep(0.0, 0.78, uv.y));
  // Signature PS5 curved faceplate cobalt-blue LED ambient wash along left & right edges
  float sideLed = pow(abs(uv.x - 0.5) * 2.0, 2.6);
  col = mix(col, vec3(0.14, 0.48, 0.98), sideLed * (0.28 + uBass * 0.22));
  // Subtle curved white faceplate highlight arc
  float arc = exp(-pow((p.y + 0.34 - p.x * p.x * 0.22) * 5.2, 2.0));
  col += vec3(0.06, 0.14, 0.28) * arc * (0.35 + uMid * 0.45);

  // 3 depth-parallax architectural layers of PlayStation DualSense micro-texture symbols
  for (int l = 0; l < 3; l++) {
    float fl = float(l);
    float scale = 3.0 + fl * 2.4;
    vec2 sp = p * scale + vec2(-t * (0.24 + fl * 0.16), t * (0.12 - fl * 0.06)) + uCam * (0.55 - fl * 0.14);
    vec2 cell = floor(sp);
    vec2 f = fract(sp) - 0.5;
    vec2 rnd = hash22(cell + fl * 37.9 + 3.1);
    if (rnd.x > 0.28) {
      float kind = mod(cell.x + cell.y * 2.0 + fl, 4.0);
      vec2 off = (rnd - 0.5) * 0.20;
      float ang = sin(t * 1.1 + rnd.y * 6.28) * 0.38;
      vec2 q = rot2(ang) * (f - off);
      vec2 qSh = rot2(ang) * (f - off - vec2(0.028, -0.034));
      float r = 0.18 - fl * 0.015;
      float th = 0.028 - fl * 0.003;
      float d = psSymbolSDF(q, kind, r, th);
      float dSh = psSymbolSDF(qSh, kind, r, th);
      float env = smoothstep(0.47, 0.28, max(abs(f.x), abs(f.y)));
      float fBin = fft(clamp(0.06 + fract(rnd.y * 3.7) * 0.82, 0.02, 0.94));

      // Soft architectural studio drop shadow
      col -= vec3(0.11, 0.13, 0.17) * smoothstep(0.05, -0.01, dSh) * (0.42 - fl * 0.10) * env;
      // Crisp embossed white symbol with electric PlayStation cobalt-blue LED pulse
      float fill = smoothstep(px * scale * 1.4, -px * scale * 0.4, d) * env;
      vec3 symCol = mix(vec3(0.99, 0.995, 1.0), vec3(0.04, 0.48, 1.0), clamp(0.22 + fBin * 0.78, 0.0, 1.0));
      col = mix(col, symCol, fill * (0.94 - fl * 0.20));
      col += vec3(0.06, 0.52, 1.0) * exp(-max(0.0, d) * 14.0) * (0.14 + fBin * 0.36) * env * (1.0 - fl * 0.24);
    }
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.96));
    col = mix(col, vec3(0.04, 0.44, 0.98), exp(-abs(p.y - (-0.41 + sp * 0.09)) * 175.0) * (0.48 + sp * 0.52));
  }
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`,

  // 9. PS5 MIDNIGHT BLACK & COBALT EDGE (DualSense Edge / PS5 Pro Carbon Silk & Blue Fiber Light)
  ps5darksilk3d: COMMON_HEADER + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float px = 1.5 / min(uRes.x, uRes.y);
  float t = uTime * 0.26;

  // Satin matte carbon-obsidian PS5 Midnight Black base
  vec3 col = mix(vec3(0.012, 0.014, 0.022), vec3(0.035, 0.042, 0.064), smoothstep(0.0, 0.85, uv.y));
  // Subtle diagonal architectural carbon rib relief
  float ribs = 0.5 + 0.5 * sin((p.x * 1.4 - p.y * 0.8) * 16.0 + fbm(p * 1.6 + t * 0.14) * 3.2);
  col += vec3(0.016, 0.022, 0.036) * pow(ribs, 3.0);

  // Sweeping PlayStation Cobalt-Blue DualSense Edge LED light-bar ribbons
  vec2 dp = rot2(-0.18) * p;
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    float u = fi / 6.0;
    float fBin = fft(clamp(uv.x * 0.84 + 0.05, 0.02, 0.94));
    float yCurve = sin(dp.x * (1.7 + u * 0.65) + t * (0.85 + u * 0.22) + fi * 0.45 + uCam.x * 1.5) * (0.14 + uBass * 0.085)
                 + cos(dp.x * 0.9 - t * 0.5 + fi) * 0.055
                 + (u - 0.5) * 0.16 + uCam.y * 0.24;
    float dist = abs(dp.y - yCurve);
    float fiber = smoothstep(px * 2.5, 0.0, dist);
    float halo = exp(-dist * (18.0 + u * 8.0));
    vec3 ledCol = mix(vec3(0.02, 0.36, 1.0), vec3(0.45, 0.88, 1.0), 0.35 + 0.65 * fBin);
    col += ledCol * (fiber * (0.65 + fBin * 0.55) + halo * (0.12 + uEnergy * 0.16));
  }

  // Fine platinum-white micro-sparks
  col += starField(p * 0.9 + vec2(-uTime * 0.04, 0.0)) * (0.28 + uHigh * 0.45);

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.96));
    col += vec3(0.24, 0.72, 1.0) * exp(-abs(p.y - (-0.41 + sp * 0.09)) * 180.0) * (0.28 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.08), 1.0);
}
`,

  // 10. PS2 BIOS CRYSTAL CLOCK & BLUE NEBULA (2000 System Configuration Orbital Ring)
  ps2clock3d: COMMON_HEADER + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uTime * 0.72;

  // Classic PS2 BIOS deep sapphire-black ambient backdrop
  vec3 col = mix(vec3(0.004, 0.008, 0.026), vec3(0.012, 0.036, 0.12), smoothstep(0.65, 0.0, length(p)));

  // Swirling translucent sapphire-cyan PS2 System Clock cosmic mist vortex
  float r = length(p);
  float ang = atan(p.y, p.x);
  vec2 swirlUv = rot2(r * 1.4 - t * 0.28 + uCam.x) * p * 2.2;
  float mist1 = fbm(swirlUv + vec2(t * 0.18, -t * 0.14));
  float mist2 = fbm(swirlUv * 1.8 - vec2(mist1 * 1.5, t * 0.20));
  float vortex = exp(-r * 2.4) * (0.45 + 0.55 * mist1) * (0.45 + 0.55 * mist2);
  col += vec3(0.08, 0.42, 0.98) * vortex * (1.45 + uBass * 0.85);
  col += vec3(0.42, 0.84, 1.0) * exp(-r * 6.5) * (0.45 + uEnergy * 0.45);

  // Subtle crystalline circular clock ring
  float clockR = 0.24 + uBass * 0.022;
  float ringGlow = exp(-abs(r - clockR) * 42.0) * (0.32 + 0.22 * sin(ang * 7.0 - t * 2.4));
  col += vec3(0.28, 0.72, 1.0) * ringGlow * (0.85 + uMid * 0.55);

  // Iconic PS2 rotating ring of 7 crystalline blue-white clock orbs with comet trails
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    float fBin = fft(clamp(0.06 + fi * 0.12, 0.02, 0.92));
    for (int k = 0; k < 5; k++) {
      float fk = float(k);
      float a = -t * 0.85 + fi * 0.8975979 + fk * 0.10;
      float rad = clockR + sin(t * 0.9 + fi * 1.4) * 0.028;
      vec2 op = vec2(cos(a) * rad, sin(a) * rad * (0.82 + uCam.y * 0.25));
      op = rot2(uCam.x * 0.5) * op;
      float d = length(p - op);
      float decay = exp(-fk * 0.52);
      float core = exp(-d * d * (k == 0 ? 2200.0 : 1200.0)) * decay;
      float halo = exp(-d * d * 110.0) * decay * 0.42;
      vec3 orbC = mix(vec3(0.26, 0.78, 1.0), vec3(0.94, 0.98, 1.0), k == 0 ? 0.82 : 0.30);
      col += orbC * (core * (1.55 + fBin * 0.95) + halo * (0.60 + fBin * 0.65));
    }
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.96));
    col += vec3(0.42, 0.86, 1.0) * exp(-abs(p.y - (-0.41 + sp * 0.09)) * 180.0) * (0.25 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.08), 1.0);
}
`,

  // 11. PS3 XMB NIGHT: OBSIDIAN & SILVER SPARKLE (PS3 Slim Nighttime Automatic XMB Theme)
  ps3xmbnoir3d: COMMON_HEADER + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float px = 1.5 / min(uRes.x, uRes.y);
  float t = uTime * 0.24;

  // Classic PS3 Slim Nighttime Obsidian-Charcoal velvet gradient
  vec3 col = mix(vec3(0.014, 0.016, 0.022), vec3(0.055, 0.062, 0.078), smoothstep(0.0, 0.54, uv.y));
  col = mix(col, vec3(0.018, 0.020, 0.028), smoothstep(0.50, 1.0, uv.y));
  col += vec3(0.055, 0.065, 0.085) * exp(-dot(p - vec2(-0.1, 0.05), p - vec2(-0.1, 0.05)) * 1.45);

  // 8 razor-fine silver-pearl XMB silk ribbons
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float u = fi / 7.0;
    float fBin = fft(clamp(uv.x * 0.84 + 0.05, 0.02, 0.94));
    float yCurve = sin(p.x * (1.42 + fi * 0.22) + t * (0.68 + fi * 0.10) + fi * 0.82 + uCam.x * 1.6) * (0.14 + uBass * 0.085)
                 + cos(p.x * (0.80 + fi * 0.15) - t * 0.55 + fi) * 0.072
                 + (u - 0.5) * 0.13 + uCam.y * 0.25;
    float slope = cos(p.x * (1.42 + fi * 0.22) + t * (0.68 + fi * 0.10) + fi * 0.82 + uCam.x * 1.6) * (1.42 + fi * 0.22) * (0.14 + uBass * 0.085);
    float dy = (p.y - yCurve) / sqrt(1.0 + slope * slope);
    float drape = (dy >= 0.0 ? exp(-dy * 34.0) : exp(dy * (6.8 + u * 4.5))) * (0.095 + 0.04 * (1.0 - u));
    float rim = smoothstep(px * 2.5, 0.0, abs(dy)) * (0.38 + fBin * 0.34);
    vec3 silver = mix(vec3(0.76, 0.80, 0.88), vec3(0.98, 0.98, 1.0), 0.5 + 0.5 * sin(p.x * 2.4 + fi));
    col += silver * (drape + rim * 0.65) * (0.82 + uEnergy * 0.42);
  }

  // Iconic PS3 Firmware 3.00 XMB fine silver glitter sparkles (zero tile borders)
  for (int l = 0; l < 3; l++) {
    float fl = float(l);
    vec2 sp = p * (12.0 + fl * 9.0) + vec2(-uTime * (0.24 + fl * 0.12), -uTime * (0.11 + fl * 0.06));
    vec2 cell = floor(sp);
    vec2 f = fract(sp) - 0.5;
    vec2 rnd = hash22(cell + fl * 43.1);
    if (rnd.x > 0.72) {
      vec2 pos = (rnd - 0.5) * 0.42;
      float d = length(f - pos);
      float mask = smoothstep(0.24, 0.04, d);
      float tw = 0.4 + 0.6 * sin(uTime * (2.2 + rnd.y * 3.8) + rnd.x * 40.0);
      col += vec3(0.90, 0.93, 1.0) * (exp(-d * d * 56.0) * 0.34 + exp(-d * d * 280.0) * 0.85) * mask * tw * (0.78 + uHigh * 0.65);
    }
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.96));
    col += vec3(0.88, 0.92, 1.0) * exp(-abs(p.y - (-0.41 + sp * 0.09)) * 180.0) * (0.24 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  // 12. PS3 XMB AUTUMN: CRIMSON & AMBER SILK (October / November Warm Sunset Palette)
  ps3xmbember3d: COMMON_HEADER + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float px = 1.5 / min(uRes.x, uRes.y);
  float t = uTime * 0.25;

  // Classic PS3 Autumn Crimson-Ruby to Molten-Amber XMB velvet backdrop
  vec3 col = mix(vec3(0.14, 0.014, 0.024), vec3(0.56, 0.14, 0.045), smoothstep(0.0, 0.55, uv.y));
  col = mix(col, vec3(0.20, 0.022, 0.045), smoothstep(0.50, 1.0, uv.y));
  col += vec3(0.36, 0.16, 0.04) * exp(-dot(p - vec2(0.08, 0.04), p - vec2(0.08, 0.04)) * 1.45);

  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float u = fi / 7.0;
    float fBin = fft(clamp(uv.x * 0.84 + 0.05, 0.02, 0.94));
    float yCurve = sin(p.x * (1.46 + fi * 0.22) + t * (0.70 + fi * 0.10) + fi * 0.88 + uCam.x * 1.6) * (0.14 + uBass * 0.09)
                 + cos(p.x * (0.85 + fi * 0.14) - t * 0.58 + fi) * 0.072
                 + (u - 0.5) * 0.13 + uCam.y * 0.25;
    float slope = cos(p.x * (1.46 + fi * 0.22) + t * (0.70 + fi * 0.10) + fi * 0.88 + uCam.x * 1.6) * (1.46 + fi * 0.22) * (0.14 + uBass * 0.09);
    float dy = (p.y - yCurve) / sqrt(1.0 + slope * slope);
    float drape = (dy >= 0.0 ? exp(-dy * 34.0) : exp(dy * (6.6 + u * 4.5))) * (0.105 + 0.04 * (1.0 - u));
    float rim = smoothstep(px * 2.5, 0.0, abs(dy)) * (0.38 + fBin * 0.34);
    vec3 goldSilk = mix(vec3(1.0, 0.74, 0.44), vec3(1.0, 0.95, 0.84), 0.5 + 0.5 * sin(p.x * 2.0 + fi));
    col += goldSilk * (drape + rim * 0.65) * (0.80 + uEnergy * 0.42);
  }

  // Warm floating ember-gold sparkles
  for (int l = 0; l < 3; l++) {
    float fl = float(l);
    vec2 sp = p * (11.0 + fl * 8.0) + vec2(-uTime * (0.24 + fl * 0.12), -uTime * (0.16 + fl * 0.08));
    vec2 cell = floor(sp);
    vec2 f = fract(sp) - 0.5;
    vec2 rnd = hash22(cell + fl * 51.9);
    if (rnd.x > 0.74) {
      vec2 pos = (rnd - 0.5) * 0.42;
      float d = length(f - pos);
      float mask = smoothstep(0.24, 0.04, d);
      float tw = 0.45 + 0.55 * sin(uTime * (2.0 + rnd.y * 3.2) + rnd.x * 36.0);
      col += mix(vec3(1.0, 0.68, 0.32), vec3(1.0, 0.96, 0.84), rnd.y) * (exp(-d * d * 52.0) * 0.36 + exp(-d * d * 260.0) * 0.82) * mask * tw * (0.80 + uHigh * 0.60);
    }
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.96));
    col += vec3(1.0, 0.84, 0.52) * exp(-abs(p.y - (-0.41 + sp * 0.09)) * 180.0) * (0.24 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.05), 1.0);
}
`,

  // 13. PS4 20TH ANNIVERSARY EDITION (Classic Warm Grey, Micro-Symbol Pattern & 4-Color Ribbon)
  ps4classic20th3d: COMMON_HEADER + PS_SYMBOLS_GLSL + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float px = 1.6 / min(uRes.x, uRes.y);
  float t = uTime * 0.24;

  // Classic 2014 PS4 20th Anniversary soft platinum-grey surface
  vec3 col = mix(vec3(0.68, 0.70, 0.72), vec3(0.84, 0.85, 0.87), smoothstep(0.0, 1.0, uv.y));
  col += vec3(0.07) * exp(-dot(p - vec2(-0.25, 0.28), p - vec2(-0.25, 0.28)) * 1.4);

  // Signature embossed PS4 20th Anniversary micro-pattern grid of △ ○ × □ icons
  vec2 gp = p * 9.2 + vec2(t * 0.14, -t * 0.06) + uCam * 0.35;
  vec2 cell = floor(gp);
  vec2 f = fract(gp) - 0.5;
  float kind = mod(cell.x + cell.y * 2.0, 4.0);
  float dSym = psSymbolSDF(f, kind, 0.19, 0.028);
  float env = smoothstep(0.46, 0.30, max(abs(f.x), abs(f.y)));
  float symMask = smoothstep(0.024, 0.0, dSym) * env;
  float waveGlow = exp(-abs(p.y - sin(p.x * 1.6 + t) * 0.10) * 5.0);
  col = mix(col, col - vec3(0.065), symMask * 0.85);
  col = mix(col, psSymbolColor(kind), symMask * waveGlow * (0.28 + uEnergy * 0.42));

  // Crisp PlayStation 4-color heritage silk stripe ribbon gliding smoothly across center
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float fBin = fft(clamp(0.12 + fi * 0.22, 0.02, 0.94));
    float yLine = sin(p.x * 1.65 + t * 0.95 + fi * 0.26 + uCam.x * 1.2) * (0.095 + uBass * 0.06)
                + (fi - 1.5) * 0.044 + uCam.y * 0.18;
    float d = abs(p.y - yLine);
    float stripe = smoothstep(0.022 + fBin * 0.008, 0.012, d);
    vec3 c4 = (i == 0) ? vec3(0.90, 0.18, 0.20) :
              (i == 1) ? vec3(0.96, 0.74, 0.08) :
              (i == 2) ? vec3(0.04, 0.68, 0.44) :
                         vec3(0.06, 0.44, 0.92);
    col = mix(col, c4, stripe * 0.88);
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.96));
    col = mix(col, vec3(0.08, 0.44, 0.92), exp(-abs(p.y - (-0.41 + sp * 0.08)) * 175.0) * (0.45 + sp * 0.50));
  }
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`,

  // 14. PS VITA / PSP CLASSIC WAVE (Glossy Pearl Aqua, Seafoam Emerald & Floating Glass Bubbles)
  psvitawave3d: COMMON_HEADER + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float px = 1.5 / min(uRes.x, uRes.y);
  float t = uTime * 0.30;

  // Glossy luminous PS Vita turquoise-aqua to emerald-teal gradient
  vec3 col = mix(vec3(0.018, 0.26, 0.38), vec3(0.055, 0.62, 0.72), smoothstep(0.0, 0.62, uv.y));
  col = mix(col, vec3(0.14, 0.78, 0.88), smoothstep(0.55, 1.0, uv.y));
  col += vec3(0.18, 0.52, 0.46) * exp(-dot(p - vec2(0.28, -0.18), p - vec2(0.28, -0.18)) * 1.6);

  // 7 glossy translucent liquid-glass Vita wave layers
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    float u = fi / 6.0;
    float fBin = fft(clamp(uv.x * 0.82 + 0.05, 0.02, 0.94));
    float yW = sin(p.x * (1.55 + u * 0.95) + t * (0.82 + u * 0.28) + fi * 0.62 + uCam.x * 1.5) * (0.12 + uBass * 0.08)
             + cos(p.x * 2.2 - t * 0.6 + fi) * (0.036 + fBin * 0.04)
             + (u - 0.5) * 0.24 + uCam.y * 0.22;
    float dy = p.y - yW;
    float fill = smoothstep(0.015, -0.015, dy) * 0.085;
    float crest = smoothstep(px * 3.0, 0.0, abs(dy)) * (0.42 + fBin * 0.32);
    float caustic = exp(-abs(dy) * 18.0) * 0.14;
    vec3 aquaCol = mix(vec3(0.22, 0.92, 0.78), vec3(0.84, 0.98, 1.0), 0.45 + 0.55 * u);
    col += aquaCol * (fill + crest * 0.55 + caustic) * (0.85 + uEnergy * 0.35);
  }

  // Glossy PS Vita floating translucent glass bubbles
  for (int b = 0; b < 10; b++) {
    float fb = float(b);
    vec2 sd = hash22(vec2(fb * 8.3, fb * 17.9));
    vec2 bp = vec2(
      fract(sd.x + uTime * (0.035 + sd.y * 0.03)) * 2.1 - 1.05,
      fract(sd.y + uTime * (0.045 + sd.x * 0.035)) * 1.3 - 0.65
    );
    float rad = 0.032 + sd.y * 0.058 + uBass * 0.008;
    float d = length(p - bp);
    float body = smoothstep(rad, rad * 0.4, d) * 0.09;
    float rim = smoothstep(rad * 1.05, rad * 0.86, d) * smoothstep(rad * 0.68, rad * 0.90, d) * 0.24;
    float spec = exp(-dot(p - (bp + vec2(-rad * 0.32, rad * 0.32)), p - (bp + vec2(-rad * 0.32, rad * 0.32))) / max(0.0002, rad * rad * 0.08)) * 0.42;
    col += vec3(0.82, 0.98, 1.0) * (body + rim + spec);
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.96));
    col += vec3(0.88, 1.0, 0.98) * exp(-abs(p.y - (-0.41 + sp * 0.08)) * 180.0) * (0.30 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.02), 1.0);
}
`,

  // =========================================================================================
  // CURATED REFERENCE MASTERPIECES (Aerospace, Macro Marine Art, Op-Art, String Polyhedron, GT3 RS)
  // =========================================================================================

  // 15. NASA T-38 TALON · FREEDOM 250 — Flight-Test 32-Band Telemetry Spectrum, Mach Wave HUD & Afterburners
  t38freedom3d: COMMON_HEADER + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uTime;

  vec2 pan = vec2(uCam.x * 0.035 + sin(t * 0.55) * 0.005, uCam.y * 0.035 + cos(t * 0.72) * 0.004);
  vec2 pUv = plateCoverUv(uv, pan, 1.04 + uBass * 0.015);
  vec3 col = (uHasPlate > 0.5) ? samplePlateSharp(pUv, 0.38) : mix(vec3(0.06, 0.26, 0.64), vec3(0.18, 0.48, 0.88), uv.y);

  // Twin J85 supersonic afterburner shock diamonds driven by FFT
  vec2 nozOrigin = vec2(0.805, 0.265) - pan * 0.8;
  vec2 jetDir = normalize(vec2(0.90, -0.44));
  vec2 jetPerp = vec2(-jetDir.y, jetDir.x);
  vec2 rel = uv - nozOrigin;
  float along = dot(rel, jetDir);
  float across = dot(rel, jetPerp);
  if (along > -0.02 && along < 0.36) {
    float spread = 0.016 + max(0.0, along) * 0.095;
    float fJet = fft(clamp(along * 2.5, 0.02, 0.94));
    float plumeEnv = exp(-pow(across / spread, 2.0)) * smoothstep(-0.015, 0.012, along) * exp(-max(0.0, along) * (7.2 - uBass * 3.4));
    float diamonds = pow(0.5 + 0.5 * cos(along * 92.0 - t * 28.0), 3.0);
    col += mix(vec3(0.28, 0.62, 1.0), vec3(1.0, 0.64, 0.28), diamonds * 0.75) * plumeEnv * (0.35 + fJet * 1.1 + diamonds * (0.35 + uEnergy * 0.65));
  }

  // Centerpiece Flight-Test Telemetry HUD: 32-Band Acoustic Spectrum Corridor + Mach Oscilloscope
  if (uv.x > 0.08 && uv.x < 0.92 && uv.y > 0.08 && uv.y < 0.38) {
    float nx = (uv.x - 0.08) / 0.84;
    float bi = floor(nx * 32.0);
    float cell = fract(nx * 32.0);
    float u = (bi + 0.5) / 32.0;
    float amp = fft(clamp(0.02 + pow(u, 1.18) * 0.88, 0.02, 0.95));
    float baseY = 0.10;
    float barTop = baseY + 0.015 + pow(amp, 0.82) * 0.22;
    float colM = smoothstep(0.14, 0.28, cell) * smoothstep(0.86, 0.72, cell);
    float seg = smoothstep(0.16, 0.30, fract((uv.y - baseY) * 48.0));
    float inBar = smoothstep(baseY - 0.003, baseY + 0.003, uv.y) * smoothstep(barTop + 0.004, barTop - 0.003, uv.y) * colM;
    // Translucent dark telemetry ribbon backing for 10/10 daylight sky legibility
    float backMask = smoothstep(0.08, 0.11, uv.y) * smoothstep(0.36, 0.10, uv.y) * smoothstep(0.07, 0.10, uv.x) * smoothstep(0.93, 0.90, uv.x);
    col = mix(col, col * 0.45, backMask * 0.55);
    vec3 hudC = mix(vec3(0.24, 0.86, 1.0), vec3(1.0, 0.38, 0.34), smoothstep(0.65, 0.98, u));
    col += hudC * inBar * (0.50 + 0.50 * seg) * (0.85 + amp * 1.15);
  }

  if (uShowEqLine > 0.5) {
    float wx = clamp((uv.x - 0.08) / 0.84, 0.01, 0.99);
    float ly = 0.10 + 0.12 + wave(wx) * (0.045 + uEnergy * 0.032);
    float mx = smoothstep(0.07, 0.12, uv.x) * smoothstep(0.93, 0.88, uv.x);
    col += vec3(0.88, 0.96, 1.0) * exp(-abs(uv.y - ly) * 195.0) * mx;
  }
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`,

  // 16. JAPANESE MACRO MARINE SPECIMEN TRIO — Fine-Art Ink 32-Band Spectrum & Chromatic Resonance Rings
  marinespec3d: COMMON_HEADER + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uTime;

  float rippleX = sin(uv.y * 12.0 + t * 1.6) * (0.0015 + uMid * 0.0028);
  float rippleY = cos(uv.x * 10.0 - t * 1.3) * (0.0015 + uBass * 0.0028);
  vec2 pUv = plateCoverUv(uv, vec2(uCam.x * 0.03 + rippleX, uCam.y * 0.03 + rippleY), 1.02 + uBass * 0.012);
  vec3 col = (uHasPlate > 0.5) ? samplePlateSharp(pUv, 0.36) : vec3(0.97, 0.97, 0.98);

  // 1. Centerpiece Fine-Art 32-Band Cobalt-Orchid-Gold Pigment Spectrum anchored cleanly along the gallery plate
  if (uv.x > 0.10 && uv.x < 0.90 && uv.y > 0.08 && uv.y < 0.42) {
    float nx = (uv.x - 0.10) / 0.80;
    float bi = floor(nx * 32.0);
    float cell = fract(nx * 32.0);
    float u = (bi + 0.5) / 32.0;
    float fBin = clamp(0.02 + pow(u, 1.18) * 0.88, 0.02, 0.95);
    float amp = fft(fBin);
    float peak = max(amp, max(fft(clamp(fBin - 0.015, 0.01, 0.96)), fft(clamp(fBin + 0.015, 0.01, 0.96))) * 0.95);

    float baseY = 0.10;
    float barTop = baseY + 0.015 + pow(amp, 0.82) * 0.25;
    float capY = baseY + 0.015 + pow(peak, 0.82) * 0.25 + 0.014;
    float colM = smoothstep(0.18, 0.32, cell) * smoothstep(0.82, 0.68, cell);
    float inBar = smoothstep(baseY - 0.003, baseY + 0.003, uv.y) * smoothstep(barTop + 0.004, barTop - 0.003, uv.y) * colM;
    float inCap = smoothstep(0.005, 0.0015, abs(uv.y - capY)) * colM;
    vec3 inkCol = u < 0.5
      ? mix(vec3(0.06, 0.24, 0.78), vec3(0.84, 0.56, 0.08), u * 2.0)
      : mix(vec3(0.84, 0.56, 0.08), vec3(0.76, 0.14, 0.54), (u - 0.5) * 2.0);
    col = mix(col, inkCol, clamp(inBar * 0.82 + inCap * 0.95, 0.0, 1.0));
  }

  // 2. Three Harmonic Pigment Resonance Rings framing the specimen trio
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    vec2 center = vec2((fk - 1.0) * 0.46, 0.06);
    vec2 q = p - center;
    float r = length(q);
    float ang = atan(q.y, q.x);
    float fVal = fft(clamp(0.08 + fk * 0.30 + abs(ang) / 3.14159 * 0.24, 0.02, 0.94));
    float wVal = wave(fract((ang + 3.14159) / 6.28318));
    float rTgt = 0.19 + fVal * 0.045 + wVal * 0.018;
    float ring = exp(-abs(r - rTgt) * 195.0);
    vec3 rInk = fk < 0.5 ? vec3(0.06, 0.26, 0.82) : (fk < 1.5 ? vec3(0.86, 0.56, 0.06) : vec3(0.78, 0.14, 0.56));
    col = mix(col, rInk, clamp(ring * (0.55 + fVal * 0.45), 0.0, 0.92));
  }

  if (uShowEqLine > 0.5) {
    float wx = clamp((uv.x - 0.10) / 0.80, 0.01, 0.99);
    float ly = -0.38 + wave(wx) * (0.042 + uEnergy * 0.03);
    float mx = smoothstep(0.08, 0.14, uv.x) * smoothstep(0.92, 0.86, uv.x);
    vec3 traceCol = mix(vec3(0.08, 0.26, 0.82), vec3(0.80, 0.16, 0.58), uv.x);
    col = mix(col, traceCol, clamp(exp(-abs(p.y - ly) * 200.0) * mx * 0.88, 0.0, 0.95));
  }
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`,

  // 17. PORSCHE 911 GT3 RS · LIQUID MARBLE — 32-Band Motorsport Telemetry Spectrum, Tach Arc & Chroma Livery
  gt3rslivery3d: COMMON_HEADER + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uTime;

  vec2 pan = vec2(uCam.x * 0.035, uCam.y * 0.03);
  vec2 pUv = plateCoverUv(uv, pan, 1.03 + uBass * 0.014);
  vec3 col = (uHasPlate > 0.5) ? samplePlateSharp(pUv, 0.42) : vec3(0.10, 0.10, 0.14);

  // Chroma-keyed iridescent liquid-marble livery pulse driven by FFT energy
  float maxC = max(col.r, max(col.g, col.b));
  float minC = min(col.r, min(col.g, col.b));
  float sat = (maxC > 0.001) ? (maxC - minC) / maxC : 0.0;
  float wrapMask = smoothstep(0.32, 0.58, sat) * smoothstep(0.18, 0.36, col.b + col.r * 0.55) * smoothstep(0.76, 0.54, uv.y);
  float swirl = fbm(pUv * 7.5 + vec2(t * 0.26, -t * 0.18));
  vec3 irid = 0.52 + 0.48 * cos(swirl * 6.28318 + t * 0.85 + pUv.x * 3.0 + vec3(0.0, 1.7, 3.6));
  float glossBand = pow(0.5 + 0.5 * sin(pUv.x * 16.0 - pUv.y * 9.0 + swirl * 6.0 - t * 2.2), 4.0);
  col = mix(col, col * (0.72 + 0.62 * irid) + irid * glossBand * (0.28 + uEnergy * 0.58), wrapMask * (0.58 + uBass * 0.38));

  // PDLS+ LED headlight pulse on bass transients
  vec2 hlL = vec2(0.415, 0.455) - pan * 0.8;
  vec2 hlR = vec2(0.205, 0.545) - pan * 0.8;
  col += vec3(0.72, 0.88, 1.0) * (exp(-length((uv - hlL) * vec2(1.75, 1.0)) * 24.0) + exp(-length((uv - hlR) * vec2(1.75, 1.0)) * 28.0) * 0.72) * (0.24 + uBass * 0.82);

  // Centerpiece 32-Band Motorsport Telemetry Spectrum Bar + Studio Floor Mirror Reflection
  if (uv.x > 0.10 && uv.x < 0.90 && uv.y > 0.04 && uv.y < 0.36) {
    float nx = (uv.x - 0.10) / 0.80;
    float bi = floor(nx * 32.0);
    float cell = fract(nx * 32.0);
    float u = (bi + 0.5) / 32.0;
    float fBin = clamp(0.02 + pow(u, 1.18) * 0.88, 0.02, 0.95);
    float amp = fft(fBin);
    float peak = max(amp, max(fft(clamp(fBin - 0.015, 0.01, 0.96)), fft(clamp(fBin + 0.015, 0.01, 0.96))) * 0.95);

    float baseY = 0.13;
    float barH = 0.016 + pow(amp, 0.82) * 0.19;
    float barTop = baseY + barH;
    float capY = baseY + 0.016 + pow(peak, 0.82) * 0.19 + 0.012;
    float colM = smoothstep(0.14, 0.28, cell) * smoothstep(0.86, 0.72, cell);
    float seg = smoothstep(0.18, 0.34, fract((uv.y - baseY) * 52.0));
    float inBar = smoothstep(baseY - 0.003, baseY + 0.003, uv.y) * smoothstep(barTop + 0.004, barTop - 0.003, uv.y) * colM;
    float inCap = smoothstep(0.005, 0.0015, abs(uv.y - capY)) * colM;
    vec3 teleCol = mix(vec3(0.16, 0.88, 1.0), vec3(0.92, 0.24, 1.0), u);
    if (u > 0.84) teleCol = vec3(1.0, 0.24, 0.32); // GT3 RS 9,000 RPM redline zone

    // Sleek smoked telemetry floor reflection band
    float bandBg = smoothstep(0.04, 0.12, uv.y) * smoothstep(0.35, 0.13, uv.y) * smoothstep(0.08, 0.12, uv.x) * smoothstep(0.92, 0.88, uv.x);
    col = mix(col, col * 0.42, bandBg * 0.52);
    col += teleCol * inBar * (0.50 + 0.50 * seg) * (0.82 + amp * 1.15);
    col += vec3(0.95, 0.98, 1.0) * inCap * (0.95 + amp * 0.75);
    if (uv.y < baseY) {
      float dy = baseY - uv.y;
      col += teleCol * smoothstep(barH * 0.75, 0.0, dy) * colM * exp(-dy * 14.0) * (0.36 + amp * 0.65);
    }
  }

  if (uShowEqLine > 0.5) {
    float wx = clamp((uv.x - 0.10) / 0.80, 0.01, 0.99);
    float ly = 0.13 + wave(wx) * (0.042 + uEnergy * 0.03);
    vec3 eqCol = mix(vec3(0.18, 0.88, 1.0), vec3(0.88, 0.28, 1.0), uv.x);
    col += eqCol * exp(-abs(uv.y - ly) * 195.0) * smoothstep(0.08, 0.14, uv.x) * smoothstep(0.92, 0.86, uv.x);
  }
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`,

  // 18. LUMAS KINETIC 3D OP-ART TOPOGRAPHIC WALL SCULPTURE (Sunlit Gallery Wall + 26 Stacked Chromatic Layers)
  lumasopart3d: COMMON_HEADER + `
float lumasAmoeba(vec2 q, float t, float bass, float mid) {
  float a = atan(q.y, q.x);
  float r = length(q);
  float warp = 0.048 * sin(a * 3.0 + t * 0.75)
             + 0.036 * cos(a * 5.0 - t * 0.62 + 1.1)
             + 0.024 * sin(a * 7.0 + t * 0.95)
             + 0.014 * cos(a * 2.0 - t * 0.40);
  float radialPulse = 1.0 + bass * 0.085 + mid * 0.035 * sin(a * 4.0 - t * 1.4);
  return r / max(0.25, (0.365 + warp) * radialPulse);
}

vec3 lumasPalette(float h) {
  // Authentic LUMAS kinetic op-art spectrum: Crimson -> Tangerine -> Molten Gold -> Chartreuse -> Neon Green -> Electric Violet
  float f = fract(h) * 6.0;
  vec3 c0 = vec3(0.92, 0.10, 0.06);
  vec3 c1 = vec3(0.98, 0.42, 0.02);
  vec3 c2 = vec3(0.98, 0.82, 0.02);
  vec3 c3 = vec3(0.68, 0.94, 0.04);
  vec3 c4 = vec3(0.08, 0.78, 0.16);
  vec3 c5 = vec3(0.42, 0.10, 0.86);
  if (f < 1.0) return mix(c0, c1, f);
  if (f < 2.0) return mix(c1, c2, f - 1.0);
  if (f < 3.0) return mix(c2, c3, f - 2.0);
  if (f < 4.0) return mix(c3, c4, f - 3.0);
  if (f < 5.0) return mix(c4, c5, f - 4.0);
  return mix(c5, c0, f - 5.0);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uTime * 0.55;

  // Warm minimalist sunlit architectural museum wall + warm wide-plank oak gallery floor below
  float floorY = -0.37;
  vec3 wallCol = mix(vec3(0.60, 0.53, 0.45), vec3(0.75, 0.67, 0.58), smoothstep(-0.37, 0.48, p.y));
  // Overhead gallery track spotlight cone
  float spot = exp(-dot(p - vec2(0.0, 0.16), p - vec2(0.0, 0.16)) * 2.1);
  wallCol += vec3(0.11, 0.095, 0.075) * spot;
  // Subtle plaster wall texture
  wallCol += (noise(gl_FragCoord.xy * 0.25) - 0.5) * 0.012;
  // Ceiling shadow trim line
  wallCol *= 1.0 - smoothstep(0.42, 0.50, p.y) * 0.16;

  // Oak wood floor below floorY with perspective plank lines & warm window light reflection
  vec3 col = wallCol;
  if (p.y < floorY) {
    float depth = max(0.015, floorY - p.y);
    float z = 0.22 / depth;
    float xFloor = p.x * z;
    float grain = fbm(vec2(xFloor * 1.4, z * 9.0));
    float plankSeam = smoothstep(0.04, 0.0, abs(fract(z * 1.8) - 0.5) - 0.47);
    vec3 oak = mix(vec3(0.28, 0.19, 0.12), vec3(0.48, 0.36, 0.24), grain);
    oak *= (1.0 - plankSeam * 0.28);
    // Warm sunlit highlight band across floor
    oak += vec3(0.14, 0.11, 0.08) * exp(-pow((depth - 0.03) * 18.0, 2.0));
    col = mix(oak, wallCol * 0.62, exp(-depth * 75.0));
  }

  // Center sculpture anchor (slightly above center on the gallery wall)
  vec2 center = vec2(0.0, 0.045);
  vec2 qBase = p - center;
  // Soft realistic cast wall drop-shadow offset down-right
  float dShadow = lumasAmoeba(qBase - vec2(0.022, -0.028), t, uBass, uMid);
  float wallShadow = smoothstep(1.06, 0.90, dShadow) * smoothstep(floorY - 0.02, floorY + 0.05, p.y);
  col *= (1.0 - wallShadow * 0.34);

  // 24 stacked physical 3D parallax topographic contour layers (back-to-front painter's stack!)
  vec2 tilt = uCam * 0.055 + vec2(sin(t * 0.42) * 0.014, cos(t * 0.35) * 0.010);
  for (int i = 0; i < 24; i++) {
    float fi = float(i);
    float u = fi / 23.0; // 0 = back outer layer, 1 = front bullseye peak
    float layerScale = 1.0 - u * 0.92;
    vec2 q = qBase - tilt * u;
    // Slight organic phase shift per layer creates authentic undulating op-art topographic ridges
    float d = lumasAmoeba(q, t - u * 0.38, uBass, uMid) / max(0.06, layerScale);
    if (d < 1.015) {
      float fBin = fft(clamp(0.06 + u * 0.84, 0.02, 0.94));
      // Razor-sharp outer beveled color rim + jet-black recessed inner groove (signature LUMAS op-art depth!)
      float outerMask = smoothstep(1.008, 0.985, d);
      float rimBand = smoothstep(0.84, 0.94, d);
      float hue = atan(q.y, q.x) / 6.28318 + u * 0.65 - t * 0.08 + fBin * 0.14;
      vec3 edgeCol = lumasPalette(hue) * (0.95 + fBin * 0.42);
      // Directional gallery top-left rim lighting across the sculpted edge
      float light = 0.78 + 0.32 * dot(normalize(q + vec2(0.0001)), normalize(vec2(-0.55, 0.82)));
      vec3 grooveCol = vec3(0.035, 0.030, 0.038);
      vec3 layerCol = mix(grooveCol, edgeCol * light, rimBand);
      // Bright bullseye core cap on top layer
      if (i == 23) {
        layerCol = lumasPalette(t * 0.15 + 0.22) * (1.05 + uEnergy * 0.35);
      }
      col = mix(col, layerCol, outerMask);
    }
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.96));
    col = mix(col, lumasPalette(uv.x + t * 0.1), exp(-abs(p.y - (-0.43 + sp * 0.07)) * 185.0) * (0.45 + sp * 0.55));
  }
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`,

  // 19. NEON GEOMETRY STRING-ART STAR POLYHEDRON (3D Rotating Merkaba Star + Glowing Orange & Cobalt Tension Strings)
  neonstring3d: COMMON_HEADER + `
float segDist2D(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(0.00001, dot(ba, ba)), 0.0, 1.0);
  return length(pa - ba * h);
}

vec2 projStar(vec3 v, mat2 rx, mat2 ry) {
  v.xz = ry * v.xz;
  v.yz = rx * v.yz;
  float persp = 2.65 / (3.35 - v.z);
  return v.xy * persp;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uTime * 0.42;

  // Sleek dark architectural studio desk-mat backdrop with warm light-oak wood table edge in lower-right
  vec3 col = mix(vec3(0.030, 0.032, 0.042), vec3(0.085, 0.090, 0.105), smoothstep(-0.35, 0.48, p.y));
  // Subtle matte-black desk pad bevel & warm oak corner border (faithful to studio photograph!)
  float padEdge = (p.x * 0.42 - p.y * 0.91) - 0.44;
  if (padEdge > 0.0) {
    float oakGrain = fbm(vec2(p.x * 8.0 + p.y * 3.0, p.y * 28.0));
    vec3 oak = mix(vec3(0.46, 0.35, 0.25), vec3(0.64, 0.52, 0.38), oakGrain);
    col = mix(col, oak, smoothstep(0.0, 0.008, padEdge));
  }
  // Soft luminous colored reflection bloom on the matte desk pad underneath the sculpture
  col += vec3(0.28, 0.06, 0.02) * exp(-dot(p - vec2(0.0, -0.24), p - vec2(0.0, -0.24)) * 6.5) * (0.55 + uBass * 0.55);
  col += vec3(0.03, 0.10, 0.32) * exp(-dot(p - vec2(0.05, -0.10), p - vec2(0.05, -0.10)) * 8.0) * (0.45 + uMid * 0.55);

  // 3D rotation of the Stellated Octahedron (interlocking compound of two regular tetrahedra)
  float yaw = t * 0.52 + uCam.x * 2.2;
  float pitch = 0.34 + sin(t * 0.35) * 0.18 + uCam.y * 1.4;
  mat2 ry = rot2(yaw);
  mat2 rx = rot2(pitch);
  float sc = 0.35 + uBass * 0.022;

  // Tetrahedron A vertices (Fiery Neon Coral-Orange string fans)
  vec2 a0 = projStar(vec3( 1.0,  1.0,  1.0) * sc, rx, ry);
  vec2 a1 = projStar(vec3( 1.0, -1.0, -1.0) * sc, rx, ry);
  vec2 a2 = projStar(vec3(-1.0,  1.0, -1.0) * sc, rx, ry);
  vec2 a3 = projStar(vec3(-1.0, -1.0,  1.0) * sc, rx, ry);

  // Tetrahedron B vertices (Electric Sapphire-Cobalt inner string fans)
  vec2 b0 = projStar(vec3(-1.0, -1.0, -1.0) * sc, rx, ry);
  vec2 b1 = projStar(vec3(-1.0,  1.0,  1.0) * sc, rx, ry);
  vec2 b2 = projStar(vec3( 1.0, -1.0,  1.0) * sc, rx, ry);
  vec2 b3 = projStar(vec3( 1.0,  1.0, -1.0) * sc, rx, ry);

  vec3 orangeNeon = vec3(1.0, 0.28, 0.08);
  vec3 amberNeon  = vec3(1.0, 0.56, 0.24);
  vec3 cobaltNeon = vec3(0.16, 0.48, 1.0);
  vec3 cyanNeon   = vec3(0.45, 0.82, 1.0);

  // Render taut hyperbolic-paraboloid neon string-art fans across 4 primary star faces (9 strings per fan)
  for (int i = 0; i < 9; i++) {
    float fi = float(i);
    float s = (fi + 0.5) / 9.0;
    float fBin = fft(clamp(0.06 + s * 0.84, 0.02, 0.94));
    float vib = sin(uTime * 14.0 + fi * 1.9) * (0.001 + fBin * 0.004);
    vec2 vOff = vec2(vib, -vib * 0.7);

    // Orange Fan 1 (a0-a1 to a1-a2)
    float dO1 = segDist2D(p, mix(a0, a1, s) + vOff, mix(a1, a2, s));
    // Orange Fan 2 (a0-a3 to a3-a1)
    float dO2 = segDist2D(p, mix(a0, a3, s), mix(a3, a1, s) + vOff);
    // Orange Fan 3 (a2-a3 to a3-a0)
    float dO3 = segDist2D(p, mix(a2, a3, s) + vOff, mix(a3, a0, s));
    float dO = min(dO1, min(dO2, dO3));

    // Cobalt Fan 1 (b0-b1 to b1-b2) & Cobalt Fan 2 (b1-b3 to b3-b2)
    float dB1 = segDist2D(p, mix(b0, b1, s) - vOff, mix(b1, b2, s));
    float dB2 = segDist2D(p, mix(b1, b3, s), mix(b3, b2, s) - vOff);
    float dB = min(dB1, dB2);

    vec3 cO = mix(orangeNeon, amberNeon, s * 0.75 + fBin * 0.25);
    vec3 cB = mix(cobaltNeon, cyanNeon, s * 0.65 + fBin * 0.35);

    col += cO * (exp(-dO * 420.0) * (0.62 + fBin * 0.75) + exp(-dO * 48.0) * (0.055 + fBin * 0.095));
    col += cB * (exp(-dB * 420.0) * (0.58 + fBin * 0.75) + exp(-dB * 48.0) * (0.055 + fBin * 0.095));
  }

  // Crisp matte-black architectural frame struts of both interlocking tetrahedra
  float dStrut = 999.0;
  dStrut = min(dStrut, segDist2D(p, a0, a1));
  dStrut = min(dStrut, segDist2D(p, a0, a2));
  dStrut = min(dStrut, segDist2D(p, a0, a3));
  dStrut = min(dStrut, segDist2D(p, a1, a2));
  dStrut = min(dStrut, segDist2D(p, a1, a3));
  dStrut = min(dStrut, segDist2D(p, a2, a3));
  dStrut = min(dStrut, segDist2D(p, b0, b1));
  dStrut = min(dStrut, segDist2D(p, b0, b2));
  dStrut = min(dStrut, segDist2D(p, b0, b3));
  dStrut = min(dStrut, segDist2D(p, b1, b2));
  dStrut = min(dStrut, segDist2D(p, b1, b3));
  dStrut = min(dStrut, segDist2D(p, b2, b3));
  float frameMask = smoothstep(0.0085, 0.0045, dStrut);
  float frameRim = smoothstep(0.010, 0.006, dStrut) - frameMask;
  col = mix(col, vec3(0.035, 0.038, 0.048), frameMask * 0.92);
  col += vec3(0.32, 0.24, 0.22) * max(0.0, frameRim) * 0.45;

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.96));
    vec3 eqCol = mix(orangeNeon, cobaltNeon, uv.x);
    col += eqCol * exp(-abs(p.y - (-0.42 + sp * 0.09)) * 185.0) * (0.30 + sp * 0.60);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.08), 1.0);
}
`,

  // ============================================================================
  // 4K FLUID HORIZONS — EXPANDED Q-GAMES LIQUID-SILK MASTERWORK SUITE
  // ============================================================================

  // 1. 4K LIQUID HORIZON: BOREALIS GLASS RIFT (Polar Emerald, Teal & Violet Aurora Canyon)
  ps3aurora4k: COMMON_HEADER + `
float auroraH(vec2 p, float t) {
  float z = p.y - t * 1.35;
  float ax = abs(p.x);
  float vCurve = smoothstep(0.28, 3.7, ax);
  float wall = vCurve * vCurve * (1.28 + uBass * 0.56);
  float swellA = sin(z * 0.55 + cos(p.x * 0.48) * 1.1) * (0.20 + uBass * 0.14);
  float swellB = cos(p.x * 0.66 - z * 0.36) * (0.14 + uMid * 0.10);
  float fu = clamp(ax * 0.17 + 0.04, 0.02, 0.88);
  float fVal = (fft(fu) + fft(clamp(fu + 0.04, 0.02, 0.92))) * 0.5;
  float spec = fVal * (0.32 + uEnergy * 0.24) * smoothstep(0.15, 2.0, ax);
  float ripple = sin(z * 2.1 + ax * 1.1) * (0.036 + uHigh * 0.025) * exp(-ax * 0.20);
  return wall + swellA + swellB + spec + ripple - 0.66;
}

vec3 auroraN(vec2 p, float t) {
  float e = 0.07;
  return normalize(vec3(
    auroraH(p - vec2(e, 0.0), t) - auroraH(p + vec2(e, 0.0), t),
    2.0 * e,
    auroraH(p - vec2(0.0, e), t) - auroraH(p + vec2(0.0, e), t)
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uFlow * 0.72;
  vec3 ro = vec3(sin(uTime * 0.15) * 0.24 + uCam.x * 1.3, 1.18 + uCam.y * 0.7, 0.0);
  vec3 ta = vec3(0.0, 0.72 + uCam.y * 0.35, -7.4);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.34 * ww);

  // Arctic twilight sky with drifting translucent emerald & orchid aurora curtains
  vec3 skyTop = vec3(0.014, 0.028, 0.095);
  vec3 skyHor = vec3(0.04, 0.26, 0.34);
  vec3 skyCol = mix(skyHor, skyTop, smoothstep(-0.04, 0.52, rd.y));
  float aurY = max(0.0, rd.y + 0.02);
  float curtain1 = exp(-pow((rd.x * 1.7 + sin(rd.y * 4.5 + uTime * 0.28) * 0.35), 2.0) * 3.2)
                 * smoothstep(0.0, 0.22, aurY) * exp(-aurY * 3.4);
  float curtain2 = exp(-pow((rd.x * 1.4 - 0.55 + cos(rd.y * 5.2 - uTime * 0.22) * 0.28), 2.0) * 4.0)
                 * smoothstep(0.02, 0.26, aurY) * exp(-aurY * 3.8);
  vec3 aurGreen = vec3(0.08, 0.96, 0.62);
  vec3 aurViolet = vec3(0.56, 0.24, 0.98);
  skyCol += aurGreen * curtain1 * (0.48 + uMid * 0.36);
  skyCol += mix(aurViolet, vec3(0.14, 0.85, 0.95), 0.5 + 0.5 * sin(uTime * 0.2)) * curtain2 * (0.36 + uHigh * 0.32);

  vec3 lightDir = normalize(vec3(0.18 * sin(uTime * 0.14), 0.38, -0.90));
  float dist = 0.26, prevDiff = 0.0, prevDist = dist;
  bool hit = false;
  for (int i = 0; i < 62; i++) {
    vec3 p = ro + rd * dist;
    float diff = p.y - auroraH(p.xz, t);
    if (diff < 0.007) {
      dist = mix(prevDist, dist, clamp(prevDiff / max(0.0001, prevDiff - diff), 0.0, 1.0));
      hit = true;
      break;
    }
    prevDiff = diff;
    prevDist = dist;
    dist += max(0.07, diff * 0.47 + dist * 0.019);
    if (dist > 28.0) break;
  }

  vec3 col = skyCol;
  if (hit) {
    vec3 hp = ro + rd * dist;
    vec3 n = auroraN(hp.xz, t);
    float ndl = max(dot(n, lightDir), 0.0);
    float ndv = max(dot(n, -rd), 0.0);
    float fres = pow(1.0 - ndv, 2.8);
    float spec = pow(max(dot(reflect(-lightDir, n), -rd), 0.0), 28.0);
    float sss = pow(clamp(dot(rd, lightDir) * 0.5 + 0.5, 0.0, 1.0), 2.1) * smoothstep(-0.35, 1.25, hp.y);

    vec3 deepTrough = vec3(0.006, 0.030, 0.068);
    vec3 midTeal    = vec3(0.025, 0.42, 0.48);
    vec3 crestAur   = mix(vec3(0.16, 0.98, 0.72), vec3(0.62, 0.42, 1.0), 0.5 + 0.5 * sin(hp.z * 0.18 + uTime * 0.25));
    float hm = smoothstep(-0.68, 1.42, hp.y);
    vec3 surf = mix(deepTrough, midTeal, smoothstep(0.0, 0.58, hm));
    surf = mix(surf, crestAur, smoothstep(0.42, 1.0, hm) * (0.55 + 0.45 * ndl));
    vec3 lit = surf * (0.34 + 0.92 * ndl) + crestAur * sss * (0.68 + uEnergy * 0.52);
    lit = mix(lit, skyCol * 1.15, fres * 0.58);
    lit += vec3(0.55, 1.0, 0.90) * spec * (0.44 + uHigh * 0.34);
    float fog = 1.0 - exp(-pow(dist * 0.064, 1.55));
    col = mix(lit, skyCol, clamp(fog, 0.0, 1.0));
  }

  col = mix(col, skyHor * 1.15, exp(-abs(rd.y + 0.01) * 15.0) * 0.28);
  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    col += aurGreen * exp(-abs(uv.y - (-0.39 + sp * 0.09)) * 170.0) * (0.24 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.08) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 2. 4K LIQUID HORIZON: KYOTO DAWN SILK (Pearlescent Sakura Rose-Quartz & Champagne Mist Sea)
  ps3sakura4k: COMMON_HEADER + `
float sakuraH(vec2 p, float t) {
  float z = p.y - t * 1.05;
  float ax = abs(p.x);
  float wings = exp(-pow((ax - 2.7) * 0.80, 2.0)) * (0.38 + uMid * 0.28 + 0.08 * sin(z * 0.52));
  float bowl = smoothstep(1.2, 5.4, ax) * 0.24;
  float fBand = (fft(clamp(ax * 0.14 + 0.05, 0.02, 0.88)) + fft(clamp(ax * 0.14 + 0.09, 0.02, 0.92))) * 0.5;
  float rip1 = sin(z * 4.5 + cos(p.x * 0.52) * 0.65) * (0.028 + fBand * 0.035) * exp(-ax * 0.34);
  float rip2 = sin(length(vec2(p.x * 0.44, z * 0.82)) * 5.8 - t * 1.45) * (0.014 + uBass * 0.018) * exp(-ax * 0.42);
  float swell = sin(z * 0.44 + p.x * 0.20) * (0.085 + uBass * 0.075);
  return wings + bowl + rip1 + rip2 + swell - 0.34;
}

vec3 sakuraN(vec2 p, float t) {
  float e = 0.055;
  return normalize(vec3(
    sakuraH(p - vec2(e, 0.0), t) - sakuraH(p + vec2(e, 0.0), t),
    2.0 * e,
    sakuraH(p - vec2(0.0, e), t) - sakuraH(p + vec2(0.0, e), t)
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uFlow * 0.64;
  float drift = 0.5 + 0.5 * sin(uTime * 0.11);

  vec3 skyTop = mix(vec3(0.40, 0.42, 0.72), vec3(0.56, 0.48, 0.78), drift);
  vec3 skyHor = mix(vec3(0.96, 0.82, 0.84), vec3(0.98, 0.88, 0.82), drift);

  vec3 ro = vec3(sin(uTime * 0.13) * 0.18 + uCam.x * 1.2, 0.64 + uCam.y * 0.55, 0.0);
  vec3 ta = vec3(0.0, 0.52 + uCam.y * 0.35, -8.0);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.50 * ww);

  vec3 skyCol = mix(skyHor, skyTop, smoothstep(-0.02, 0.44, rd.y));
  vec3 sunDir = normalize(vec3(0.06, 0.20, -0.97));
  skyCol += vec3(1.0, 0.94, 0.90) * pow(max(dot(rd, sunDir), 0.0), 5.0) * 0.26;

  float dist = 0.24, prevDiff = 0.0, prevDist = dist;
  bool hit = false;
  for (int i = 0; i < 62; i++) {
    vec3 p = ro + rd * dist;
    float diff = p.y - sakuraH(p.xz, t);
    if (diff < 0.005) {
      dist = mix(prevDist, dist, clamp(prevDiff / max(0.0001, prevDiff - diff), 0.0, 1.0));
      hit = true;
      break;
    }
    prevDiff = diff;
    prevDist = dist;
    dist += max(0.055, diff * 0.45 + dist * 0.020);
    if (dist > 28.0) break;
  }

  vec3 col = skyCol;
  if (hit) {
    vec3 hp = ro + rd * dist;
    vec3 n = sakuraN(hp.xz, t);
    float ndl = max(dot(n, sunDir), 0.0);
    float ndv = max(dot(n, -rd), 0.0);
    float fres = pow(1.0 - ndv, 3.0);
    float spec = pow(max(dot(reflect(-sunDir, n), -rd), 0.0), 32.0);

    vec3 deepRose = mix(vec3(0.32, 0.16, 0.24), vec3(0.38, 0.19, 0.22), drift);
    vec3 midSilk  = mix(vec3(0.86, 0.56, 0.64), vec3(0.92, 0.68, 0.58), drift);
    vec3 pearlTop = vec3(1.0, 0.95, 0.93);

    float hm = smoothstep(-0.46, 0.18, hp.y);
    float rShade = clamp(0.5 + n.z * 2.4, 0.0, 1.0);
    vec3 surf = mix(deepRose, midSilk, smoothstep(0.0, 0.70, hm) * (0.55 + 0.45 * rShade));
    surf = mix(surf, pearlTop, smoothstep(0.52, 1.0, hm) * (0.5 + 0.5 * rShade));
    vec3 lit = surf * (0.52 + 0.80 * ndl);
    lit = mix(lit, skyCol * 1.04, fres * 0.48);
    lit += vec3(1.0, 0.96, 0.94) * spec * (0.58 + uHigh * 0.34);
    float fog = 1.0 - exp(-pow(dist * 0.068, 1.48));
    col = mix(lit, skyHor, clamp(fog, 0.0, 1.0));
  }

  col = mix(col, skyHor * 1.03, exp(-abs(rd.y + 0.004) * 18.0) * 0.44);
  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    col += vec3(1.0, 0.82, 0.88) * exp(-abs(uv.y - (-0.39 + sp * 0.09)) * 170.0) * (0.24 + sp * 0.52);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.03) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 3. 4K LIQUID HORIZON: CHROMATIC LIQUID MERCURY (Mirror Platinum Sea & Thin-Film Prism Crests)
  ps3mercury4k: COMMON_HEADER + `
float mercH(vec2 p, float t) {
  float z = p.y - t * 1.25;
  float ax = abs(p.x);
  float swell = sin(z * 0.65 + cos(p.x * 0.52) * 1.2) * (0.18 + uBass * 0.14);
  float crossW = cos(p.x * 0.72 - z * 0.44) * (0.14 + uMid * 0.11);
  float fu = clamp(ax * 0.16 + 0.04, 0.02, 0.88);
  float fVal = (fft(fu) + fft(clamp(fu + 0.04, 0.02, 0.92))) * 0.5;
  float ring = sin(length(vec2(p.x * 0.55, z * 0.9)) * 4.4 - t * 1.8) * (0.045 + fVal * 0.065);
  float wall = smoothstep(0.9, 4.4, ax) * (0.48 + uBass * 0.28);
  return wall + swell + crossW + ring - 0.48;
}

vec3 mercN(vec2 p, float t) {
  float e = 0.055;
  return normalize(vec3(
    mercH(p - vec2(e, 0.0), t) - mercH(p + vec2(e, 0.0), t),
    2.0 * e,
    mercH(p - vec2(0.0, e), t) - mercH(p + vec2(0.0, e), t)
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uFlow * 0.74;
  vec3 ro = vec3(sin(uTime * 0.15) * 0.22 + uCam.x * 1.25, 0.96 + uCam.y * 0.6, 0.0);
  vec3 ta = vec3(0.0, 0.54 + uCam.y * 0.32, -7.8);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.42 * ww);

  // High-key studio cyclorama alabaster-platinum sky
  vec3 skyTop = vec3(0.62, 0.67, 0.75);
  vec3 skyHor = vec3(0.95, 0.96, 0.98);
  vec3 skyCol = mix(skyHor, skyTop, smoothstep(-0.02, 0.48, rd.y));
  vec3 sunDir = normalize(vec3(0.12 * sin(uTime * 0.18), 0.34, -0.93));
  skyCol += vec3(1.0) * pow(max(dot(rd, sunDir), 0.0), 8.0) * 0.25;

  float dist = 0.25, prevDiff = 0.0, prevDist = dist;
  bool hit = false;
  for (int i = 0; i < 62; i++) {
    vec3 p = ro + rd * dist;
    float diff = p.y - mercH(p.xz, t);
    if (diff < 0.006) {
      dist = mix(prevDist, dist, clamp(prevDiff / max(0.0001, prevDiff - diff), 0.0, 1.0));
      hit = true;
      break;
    }
    prevDiff = diff;
    prevDist = dist;
    dist += max(0.06, diff * 0.45 + dist * 0.020);
    if (dist > 28.0) break;
  }

  vec3 col = skyCol;
  if (hit) {
    vec3 hp = ro + rd * dist;
    vec3 n = mercN(hp.xz, t);
    vec3 refl = reflect(rd, n);
    float ndv = max(dot(n, -rd), 0.0);
    float fres = 0.22 + 0.78 * pow(1.0 - ndv, 3.2);
    // Crisp studio chrome environment reflection bands
    float envGrad = smoothstep(-0.25, 0.55, refl.y);
    vec3 envRefl = mix(vec3(0.08, 0.10, 0.14), vec3(0.96, 0.98, 1.0), envGrad);
    float strip = smoothstep(0.18, 0.24, abs(refl.y - 0.14));
    envRefl = mix(vec3(1.0), envRefl, strip);
    // Thin-film chromatic prism interference along grazing liquid-mercury ridges
    float phase = (1.0 - ndv) * 6.5 + hp.y * 2.2 + uTime * 0.4;
    vec3 irid = 0.5 + 0.5 * cos(phase + vec3(0.0, 2.1, 4.2));
    float spec = pow(max(dot(reflect(-sunDir, n), -rd), 0.0), 48.0);

    vec3 lit = envRefl * (0.45 + 0.55 * fres);
    lit = mix(lit, lit * (0.72 + 0.62 * irid), (0.28 + uEnergy * 0.36) * pow(1.0 - ndv, 1.4));
    lit += vec3(1.0, 0.99, 1.0) * spec * (0.78 + uHigh * 0.40);
    float fog = 1.0 - exp(-pow(dist * 0.066, 1.52));
    col = mix(lit, skyHor, clamp(fog, 0.0, 1.0));
  }

  col = mix(col, skyHor, exp(-abs(rd.y + 0.005) * 18.0) * 0.42);
  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    col += vec3(0.28, 0.62, 0.95) * exp(-abs(uv.y - (-0.39 + sp * 0.09)) * 170.0) * (0.26 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.02) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 4. 4K LIQUID HORIZON: AMBER SOLAR SEA (Molten Copper & Golden Subsurface Canyon)
  ps3solar4k: COMMON_HEADER + `
float solarH(vec2 p, float t) {
  float z = p.y - t * 1.38;
  float ax = abs(p.x);
  float v = smoothstep(0.32, 3.85, ax);
  float wall = v * v * (1.36 + uBass * 0.58);
  float w1 = sin(z * 0.50 + cos(p.x * 0.42) * 1.1) * (0.22 + uBass * 0.14);
  float w2 = cos(p.x * 0.58 - z * 0.34) * (0.15 + uMid * 0.11);
  float fVal = fft(clamp(ax * 0.18 + 0.04, 0.02, 0.88));
  float spec = fVal * (0.28 + uEnergy * 0.24) * smoothstep(0.14, 2.0, ax);
  float silk = sin(z * 2.0 + ax * 0.9) * (0.036 + uMid * 0.032) * exp(-ax * 0.18);
  return wall + w1 + w2 + spec + silk - 0.66;
}

vec3 solarN(vec2 p, float t) {
  float e = 0.075;
  return normalize(vec3(
    solarH(p - vec2(e, 0.0), t) - solarH(p + vec2(e, 0.0), t),
    2.0 * e,
    solarH(p - vec2(0.0, e), t) - solarH(p + vec2(0.0, e), t)
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uFlow * 0.74;
  vec3 ro = vec3(sin(uTime * 0.16) * 0.24 + uCam.x * 1.35, 1.14 + uCam.y * 0.75, 0.0);
  vec3 ta = vec3(0.0, 0.70 + uCam.y * 0.4, -7.2);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.32 * ww);

  vec3 skyTop = vec3(0.05, 0.09, 0.26);
  vec3 skyMid = vec3(0.32, 0.18, 0.28);
  vec3 skyHor = vec3(0.98, 0.62, 0.26);
  vec3 skyCol = mix(skyHor, skyMid, smoothstep(-0.02, 0.20, rd.y));
  skyCol = mix(skyCol, skyTop, smoothstep(0.18, 0.56, rd.y));
  vec3 sunDir = normalize(vec3(0.08 * sin(uTime * 0.14), 0.16, -0.98));
  skyCol += vec3(1.0, 0.86, 0.52) * pow(max(dot(rd, sunDir), 0.0), 10.0) * 0.65;

  float dist = 0.26, prevDiff = 0.0, prevDist = dist;
  bool hit = false;
  for (int i = 0; i < 62; i++) {
    vec3 p = ro + rd * dist;
    float diff = p.y - solarH(p.xz, t);
    if (diff < 0.007) {
      dist = mix(prevDist, dist, clamp(prevDiff / max(0.0001, prevDiff - diff), 0.0, 1.0));
      hit = true;
      break;
    }
    prevDiff = diff;
    prevDist = dist;
    dist += max(0.07, diff * 0.46 + dist * 0.019);
    if (dist > 28.0) break;
  }

  vec3 col = skyCol;
  if (hit) {
    vec3 hp = ro + rd * dist;
    vec3 n = solarN(hp.xz, t);
    float ndl = max(dot(n, sunDir), 0.0);
    float ndv = max(dot(n, -rd), 0.0);
    float fres = pow(1.0 - ndv, 2.8);
    float spec = pow(max(dot(reflect(-sunDir, n), -rd), 0.0), 26.0);
    float sss = pow(clamp(dot(rd, sunDir) * 0.5 + 0.5, 0.0, 1.0), 2.2) * smoothstep(-0.35, 1.25, hp.y);

    vec3 deepObs = vec3(0.10, 0.03, 0.02);
    vec3 copper  = vec3(0.76, 0.28, 0.07);
    vec3 molten  = vec3(1.00, 0.84, 0.34);
    float hm = smoothstep(-0.70, 1.40, hp.y);
    vec3 surf = mix(deepObs, copper, smoothstep(0.0, 0.58, hm));
    surf = mix(surf, molten, smoothstep(0.45, 1.0, hm) * (0.55 + 0.45 * ndl));
    vec3 lit = surf * (0.34 + 0.94 * ndl) + molten * sss * (0.76 + uEnergy * 0.52);
    lit = mix(lit, skyCol * 1.06, fres * 0.50);
    lit += vec3(1.0, 0.92, 0.65) * spec * (0.58 + uHigh * 0.36);
    float fog = 1.0 - exp(-pow(dist * 0.062, 1.52));
    col = mix(lit, skyCol, clamp(fog, 0.0, 1.0));
  }

  col = mix(col, skyHor * 1.05, exp(-abs(rd.y + 0.01) * 14.5) * 0.32);
  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    col += vec3(1.0, 0.78, 0.32) * exp(-abs(uv.y - (-0.39 + sp * 0.09)) * 170.0) * (0.24 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.06) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 5. 4K LIQUID HORIZON: OBSIDIAN & SAPPHIRE SILK (True OLED Midnight Glass Canyon)
  ps3obsidian4k: COMMON_HEADER + `
float obsH(vec2 p, float t) {
  float z = p.y - t * 1.42;
  float ax = abs(p.x);
  float v = smoothstep(0.30, 3.75, ax);
  float wall = v * v * (1.42 + uBass * 0.64);
  float w1 = sin(z * 0.56 + cos(p.x * 0.46) * 1.15) * (0.20 + uBass * 0.14);
  float w2 = cos(p.x * 0.64 - z * 0.38) * (0.14 + uMid * 0.11);
  float fVal = fft(clamp(ax * 0.18 + 0.04, 0.02, 0.88));
  float spec = fVal * (0.30 + uEnergy * 0.26) * smoothstep(0.14, 2.0, ax);
  float fine = sin(z * 3.6 + ax * 1.4) * (0.022 + uHigh * 0.018) * exp(-ax * 0.22);
  return wall + w1 + w2 + spec + fine - 0.68;
}

vec3 obsN(vec2 p, float t) {
  float e = 0.065;
  return normalize(vec3(
    obsH(p - vec2(e, 0.0), t) - obsH(p + vec2(e, 0.0), t),
    2.0 * e,
    obsH(p - vec2(0.0, e), t) - obsH(p + vec2(0.0, e), t)
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uFlow * 0.78;
  vec3 ro = vec3(sin(uTime * 0.15) * 0.22 + uCam.x * 1.35, 1.10 + uCam.y * 0.72, 0.0);
  vec3 ta = vec3(0.0, 0.66 + uCam.y * 0.36, -7.4);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.34 * ww);

  // True OLED obsidian night dome with narrow sapphire horizon seam
  vec3 skyTop = vec3(0.001, 0.003, 0.010);
  vec3 skyHor = vec3(0.015, 0.10, 0.34);
  vec3 skyCol = mix(skyHor, skyTop, smoothstep(-0.03, 0.34, rd.y));
  vec3 lightDir = normalize(vec3(0.12 * sin(uTime * 0.18), 0.28, -0.95));
  skyCol += vec3(0.10, 0.62, 1.0) * pow(max(dot(rd, lightDir), 0.0), 16.0) * 0.55;

  float dist = 0.26, prevDiff = 0.0, prevDist = dist;
  bool hit = false;
  for (int i = 0; i < 64; i++) {
    vec3 p = ro + rd * dist;
    float diff = p.y - obsH(p.xz, t);
    if (diff < 0.006) {
      dist = mix(prevDist, dist, clamp(prevDiff / max(0.0001, prevDiff - diff), 0.0, 1.0));
      hit = true;
      break;
    }
    prevDiff = diff;
    prevDist = dist;
    dist += max(0.065, diff * 0.45 + dist * 0.018);
    if (dist > 28.0) break;
  }

  vec3 col = skyCol;
  if (hit) {
    vec3 hp = ro + rd * dist;
    vec3 n = obsN(hp.xz, t);
    float ndl = max(dot(n, lightDir), 0.0);
    float ndv = max(dot(n, -rd), 0.0);
    float fres = pow(1.0 - ndv, 3.6);
    float spec = pow(max(dot(reflect(-lightDir, n), -rd), 0.0), 56.0);
    float contour = pow(clamp(1.0 - abs(fract((hp.z - t * 1.42) * 0.55 + abs(hp.x) * 0.28) - 0.5) * 2.0, 0.0, 1.0), 18.0);

    vec3 glassBase = vec3(0.002, 0.005, 0.016);
    vec3 sapphRim  = vec3(0.04, 0.48, 1.0);
    vec3 cyanEdge  = vec3(0.45, 0.94, 1.0);
    vec3 lit = glassBase + sapphRim * fres * (1.25 + uEnergy * 0.85) + sapphRim * ndl * 0.16;
    lit += cyanEdge * contour * (0.20 + uHigh * 0.34);
    lit += vec3(0.75, 0.96, 1.0) * spec * (1.15 + uHigh * 0.65);
    float fog = 1.0 - exp(-pow(dist * 0.064, 1.6));
    col = mix(lit, skyCol, clamp(fog, 0.0, 1.0));
  }

  col += vec3(0.08, 0.52, 1.0) * exp(-abs(rd.y + 0.005) * 24.0) * (0.34 + uBass * 0.28);
  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    col += vec3(0.32, 0.82, 1.0) * exp(-abs(uv.y - (-0.39 + sp * 0.09)) * 180.0) * (0.28 + sp * 0.60);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.12) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 6. 4K ACOUSTIC CANYON: DUAL-HORIZON MIRROR RIFT (Twin Floor & Canopy Silk Horizons Framing Luminous Rift)
  ps3cathedral4k: COMMON_HEADER + `
float dualH(vec2 p, float t) {
  float z = p.y - t * 1.48;
  float ax = abs(p.x);
  float v = smoothstep(0.34, 3.8, ax);
  float wall = v * v * (0.85 + uBass * 0.42);
  float w1 = sin(z * 0.58 + cos(p.x * 0.5) * 1.1) * (0.16 + uBass * 0.12);
  float fVal = fft(clamp(ax * 0.18 + 0.04, 0.02, 0.88));
  float spec = fVal * (0.24 + uEnergy * 0.22) * smoothstep(0.12, 2.0, ax);
  float fine = sin(z * 2.6 + ax * 1.0) * (0.028 + uMid * 0.024) * exp(-ax * 0.2);
  return wall + w1 + spec + fine;
}

vec3 dualN(vec2 p, float t) {
  float e = 0.07;
  return normalize(vec3(
    dualH(p - vec2(e, 0.0), t) - dualH(p + vec2(e, 0.0), t),
    2.0 * e,
    dualH(p - vec2(0.0, e), t) - dualH(p + vec2(0.0, e), t)
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uFlow * 0.78;
  float riftGap = 0.92 + uBass * 0.24;
  vec3 ro = vec3(sin(uTime * 0.18) * 0.22 + uCam.x * 1.2, uCam.y * 0.45, 0.0);
  vec3 ta = vec3(0.0, uCam.y * 0.25, -8.0);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.36 * ww);

  // Luminous infinity horizon light rift between twin liquid-silk oceans
  float drift = 0.5 + 0.5 * sin(uTime * 0.14);
  vec3 riftCore = mix(vec3(0.28, 0.86, 1.0), vec3(1.0, 0.82, 0.46), drift);
  vec3 riftEdge = mix(vec3(0.04, 0.16, 0.52), vec3(0.26, 0.14, 0.46), drift);
  vec3 col = mix(riftEdge, riftCore * 1.35, exp(-abs(rd.y) * 9.5));

  float dist = 0.28, prevDiff = 0.0, prevDist = dist;
  bool hit = false;
  float hitSign = 1.0;
  for (int i = 0; i < 62; i++) {
    vec3 p = ro + rd * dist;
    float h = dualH(p.xz, t);
    float dFloor = p.y - (-riftGap + h * 0.75);
    float dCeil  = (riftGap - h * 0.75) - p.y;
    float diff = min(dFloor, dCeil);
    if (diff < 0.007) {
      dist = mix(prevDist, dist, clamp(prevDiff / max(0.0001, prevDiff - diff), 0.0, 1.0));
      hitSign = (dFloor < dCeil) ? 1.0 : -1.0;
      hit = true;
      break;
    }
    prevDiff = diff;
    prevDist = dist;
    dist += max(0.065, diff * 0.46 + dist * 0.019);
    if (dist > 28.0) break;
  }

  if (hit) {
    vec3 hp = ro + rd * dist;
    vec3 n = dualN(hp.xz, t);
    n.y *= hitSign;
    n = normalize(n);
    vec3 lightDir = normalize(vec3(0.0, 0.05 * hitSign, -1.0));
    float ndl = max(dot(n, lightDir), 0.0);
    float ndv = max(dot(n, -rd), 0.0);
    float fres = pow(1.0 - ndv, 2.7);
    float spec = pow(max(dot(reflect(-lightDir, n), -rd), 0.0), 26.0);

    vec3 deepCol = mix(vec3(0.008, 0.035, 0.16), vec3(0.08, 0.04, 0.16), drift);
    vec3 midCol  = mix(vec3(0.03, 0.34, 0.88), vec3(0.68, 0.34, 0.42), drift);
    vec3 lit = mix(deepCol, midCol, 0.35 + 0.65 * ndl);
    lit = mix(lit, riftCore * 1.12, fres * 0.62);
    lit += riftCore * spec * (0.65 + uHigh * 0.45);
    float fog = 1.0 - exp(-pow(dist * 0.068, 1.5));
    col = mix(lit, col, clamp(fog, 0.0, 1.0));
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    col += riftCore * exp(-abs(uv.y - (-0.39 + sp * 0.09)) * 175.0) * (0.24 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.08) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // ============================================================================
  // HOLOGRAPHIC & KINETIC LIGHT SUITE — VOLUMETRIC BELL JARS, LASERS & LIGHT ART
  // ============================================================================

  // 1. VOXON POLYRHYTHM · VOLUMETRIC GLASS DOME (1:1 Faithful Match to Voxon Photonics Bell-Jar Demo)
  holoVoxonDome3d: COMMON_HEADER + `
vec3 voxonPalette(float idx) {
  vec3 c0 = vec3(0.08, 0.95, 1.00); // Electric Cyan
  vec3 c1 = vec3(0.16, 0.58, 1.00); // Azure Cobalt
  vec3 c2 = vec3(0.68, 0.30, 1.00); // Violet Orchid
  vec3 c3 = vec3(1.00, 0.34, 0.22); // Coral Vermilion
  vec3 c4 = vec3(1.00, 0.72, 0.24); // Warm Amber Gold
  vec3 c5 = vec3(0.18, 1.00, 0.72); // Mint Aqua
  float m = mod(idx, 6.0);
  if (m < 1.0) return mix(c0, c1, fract(m));
  if (m < 2.0) return mix(c1, c2, fract(m));
  if (m < 3.0) return mix(c2, c3, fract(m));
  if (m < 4.0) return mix(c3, c4, fract(m));
  if (m < 5.0) return mix(c4, c5, fract(m));
  return mix(c5, c0, fract(m));
}

// Ray-cylinder + hemisphere glass bell jar intersection helper
vec2 intersectDome(vec3 ro, vec3 rd, float R, float cyH) {
  // Cylinder body y in [-0.45, cyH]
  float a = dot(rd.xz, rd.xz);
  float b = dot(ro.xz, rd.xz);
  float c = dot(ro.xz, ro.xz) - R * R;
  float disc = b * b - a * c;
  float tNear = 1e5, tFar = -1e5;
  if (disc > 0.0 && a > 1e-5) {
    float s = sqrt(disc);
    float t1 = (-b - s) / a;
    float t2 = (-b + s) / a;
    vec3 p1 = ro + rd * t1;
    vec3 p2 = ro + rd * t2;
    if (t1 > 0.0 && p1.y >= -0.46 && p1.y <= cyH) { tNear = min(tNear, t1); tFar = max(tFar, t1); }
    if (t2 > 0.0 && p2.y >= -0.46 && p2.y <= cyH) { tNear = min(tNear, t2); tFar = max(tFar, t2); }
  }
  // Top hemisphere centered at (0, cyH, 0)
  vec3 oc = ro - vec3(0.0, cyH, 0.0);
  float bs = dot(oc, rd);
  float cs = dot(oc, oc) - R * R;
  float ds = bs * bs - cs;
  if (ds > 0.0) {
    float sq = sqrt(ds);
    float s1 = -bs - sq;
    float s2 = -bs + sq;
    vec3 q1 = ro + rd * s1;
    vec3 q2 = ro + rd * s2;
    if (s1 > 0.0 && q1.y >= cyH) { tNear = min(tNear, s1); tFar = max(tFar, s1); }
    if (s2 > 0.0 && q2.y >= cyH) { tNear = min(tNear, s2); tFar = max(tFar, s2); }
  }
  return vec2(tNear, tFar);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uTime * 0.24 + uCam.x * 2.6;
  float pitch = 0.36 + sin(uTime * 0.19) * 0.12 + uCam.y * 0.85;
  vec3 ro = vec3(sin(yaw) * cos(pitch), sin(pitch) + 0.14, cos(yaw) * cos(pitch)) * 3.95;
  vec3 ta = vec3(0.0, 0.14, 0.0);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.55 * ww);

  // Warm-dark desk studio backdrop with subtle soft bokeh studio depth
  vec3 col = mix(vec3(0.022, 0.017, 0.016), vec3(0.055, 0.036, 0.028), smoothstep(-0.5, 0.55, uv.y));
  col += vec3(0.06, 0.045, 0.032) * exp(-dot(uv - vec2(0.32, 0.28), uv - vec2(0.32, 0.28)) * 3.0);

  // Desk plane y = -1.06 & matte-black Voxon cylindrical pedestal (R = 0.94, y in [-1.06, -0.44])
  if (rd.y < -0.001) {
    float td = (-1.06 - ro.y) / rd.y;
    if (td > 0.0 && td < 24.0) {
      vec3 dp = ro + rd * td;
      float r2 = dot(dp.xz, dp.xz);
      vec3 wood = vec3(0.042, 0.030, 0.024) * (0.86 + 0.14 * sin(dp.x * 16.0 + dp.z * 3.0));
      float pedShadow = smoothstep(0.92, 1.48, sqrt(r2));
      col = wood * (0.32 + 0.68 * pedShadow);
    }
  }

  // Matte-black cylindrical Voxon pedestal body
  float Rped = 0.95;
  float aP = dot(rd.xz, rd.xz);
  float bP = dot(ro.xz, rd.xz);
  float cP = dot(ro.xz, ro.xz) - Rped * Rped;
  float dP = bP * bP - aP * cP;
  float tPed = 1e5;
  vec3 pedCol = vec3(0.0);
  bool hitPed = false;
  if (dP > 0.0 && aP > 1e-5) {
    float t1 = (-bP - sqrt(dP)) / aP;
    vec3 p1 = ro + rd * t1;
    if (t1 > 0.0 && p1.y >= -1.06 && p1.y <= -0.44) {
      tPed = t1;
      vec3 n = normalize(vec3(p1.x, 0.0, p1.z));
      float rim = pow(1.0 - max(dot(n, -rd), 0.0), 2.5);
      float key = max(dot(n, normalize(vec3(0.6, 0.5, 0.6))), 0.0);
      pedCol = vec3(0.020, 0.021, 0.026) + vec3(0.055, 0.058, 0.068) * key + vec3(0.08, 0.09, 0.11) * rim;
      // Subtle top chamfer ring seam
      pedCol += vec3(0.16, 0.22, 0.28) * exp(-abs(p1.y + 0.445) * 90.0) * (0.4 + uEnergy * 0.5);
      hitPed = true;
    }
  }
  // Dark optical projection top plate of pedestal y = -0.44
  float tFloor = 1e5;
  if (abs(rd.y) > 0.001) {
    float tf = (-0.44 - ro.y) / rd.y;
    vec3 fp = ro + rd * tf;
    if (tf > 0.0 && length(fp.xz) <= Rped && tf < tPed) {
      tFloor = tf;
      tPed = tf;
      float r = length(fp.xz);
      pedCol = vec3(0.008, 0.011, 0.018) + vec3(0.02, 0.04, 0.08) * exp(-r * 2.4);
      // Concentric dotted Voxon Polyrhythm phase rings on the optical plate!
      float ringGlow = 0.0;
      vec3 ringCol = vec3(0.0);
      for (int k = 0; k < 12; k++) {
        float fk = float(k);
        float ang = fk * 6.283185 / 12.0 + uTime * 0.14;
        float rad = mix(0.26, 0.74, mod(fk, 3.0) * 0.5);
        vec2 cPos = vec2(cos(ang), sin(ang)) * rad;
        float dRing = abs(length(fp.xz - cPos) - 0.11);
        float aDot = atan(fp.z - cPos.y, fp.x - cPos.x);
        float dots = smoothstep(0.25, 0.85, cos(aDot * 16.0 + uTime * (1.2 + mod(fk, 4.0) * 0.5)));
        float fBin = fft(clamp(0.05 + fk * 0.075, 0.02, 0.94));
        float m = exp(-dRing * 115.0) * (0.35 + 0.65 * dots) * (0.55 + fBin * 0.85);
        ringCol += voxonPalette(fk * 0.55) * m;
        ringGlow += m;
      }
      // Outer subtle optical plate bevel ring
      float bevel = exp(-abs(r - 0.88) * 90.0) * 0.35;
      pedCol += ringCol * 0.95 + vec3(0.30, 0.68, 0.95) * bevel;
      hitPed = true;
    }
  }
  if (hitPed) col = pedCol;

  // Volumetric Glass Bell Jar intersection (R = 0.90, cylinder up to y = 0.62, dome top at 1.52)
  float Rdome = 0.90;
  float cyH = 0.60;
  vec2 domeT = intersectDome(ro, rd, Rdome, cyH);
  bool hitsDome = (domeT.x < 1e4 && domeT.x < tPed);

  // Volumetric 3D Polyrhythm Hologram inside the glass bell jar!
  if (domeT.x < 1e4) {
    float tStart = max(0.02, domeT.x);
    float tEnd = min(domeT.y, tPed);
    if (tEnd > tStart) {
      vec3 holoAccum = vec3(0.0);
      // 12 polyrhythmic floating glowing voxel bells/mushrooms + vertical light tethers
      for (int i = 0; i < 12; i++) {
        float fi = float(i);
        float ang = fi * 6.283185 / 12.0 + uTime * 0.14;
        float rad = mix(0.26, 0.72, mod(fi, 3.0) * 0.5);
        float fBin = fft(clamp(0.04 + fi * 0.075, 0.02, 0.94));
        // Polyrhythmic vertical bounce ratio (2:3:4:5:6)
        float ratio = 1.0 + mod(fi, 5.0) * 0.35;
        float bounce = abs(sin(uTime * 1.15 * ratio + fi * 0.9));
        float bellY = -0.24 + bounce * (0.58 + fBin * 0.42) + uBass * 0.08;
        vec3 nodePos = vec3(cos(ang) * rad, bellY, sin(ang) * rad);
        vec3 nodeCol = voxonPalette(fi * 0.55 + uTime * 0.08);

        // Closest approach of ray to the hovering volumetric mushroom/bell node
        float tProj = clamp(dot(nodePos - ro, rd), tStart, tEnd);
        vec3 q = ro + rd * tProj;
        vec3 d = q - nodePos;
        // Sculpted mushroom/bell silhouette (crisp rounded dome cap on top, tapered glowing stem below)
        float capShape = length(vec3(d.x, (d.y - 0.032) * 1.55, d.z));
        float stemShape = length(vec3(d.x * 2.35, clamp(d.y + 0.045, -0.09, 0.04), d.z * 2.35));
        float bellD = min(capShape, stemShape);
        // Authentic Voxon horizontal volumetric sweep-plane voxel scanlines with crisp edge rim!
        float voxSlice = 0.58 + 0.42 * sin(q.y * 230.0 + uTime * 20.0);
        float solidBell = smoothstep(0.108, 0.042, bellD) * (1.28 + fBin * 1.40);
        float rimBell = exp(-abs(bellD - 0.074) * 92.0) * (0.95 + fBin * 0.85);
        float core = (solidBell + rimBell) * voxSlice;
        float halo = exp(-bellD * 14.0) * (0.16 + fBin * 0.22);

        // Thin vertical laser tether dropping from the bell down to its dotted base ring
        vec3 tetherClosest = ro + rd * clamp(dot(vec3(nodePos.x, -0.44 + (bellY + 0.44) * 0.5, nodePos.z) - ro, rd), tStart, tEnd);
        float dTether = length(tetherClosest.xz - nodePos.xz);
        float inSpan = step(-0.44, tetherClosest.y) * step(tetherClosest.y, bellY);
        float tether = exp(-dTether * 150.0) * inSpan * (0.28 + fBin * 0.45);

        // Top harmonic chime pulse ring expanding near dome crown on high FFT
        holoAccum += nodeCol * (core + halo) + mix(nodeCol, vec3(1.0), 0.45) * tether;
      }

      // Central floating polyrhythmic harmonic spiral core (like the top spiral of the Voxon demo)
      for (int j = 0; j < 8; j++) {
        float fj = float(j);
        float sAng = fj * 0.78 + uTime * 0.95;
        float sR = 0.10 + fj * 0.055;
        float sY = 0.48 + fj * 0.085 + sin(uTime * 2.2 + fj) * 0.04;
        vec3 sp = vec3(cos(sAng) * sR, sY, sin(sAng) * sR);
        float tP = clamp(dot(sp - ro, rd), tStart, tEnd);
        float sd = length((ro + rd * tP) - sp);
        float fS = fft(clamp(0.35 + fj * 0.07, 0.05, 0.95));
        float slice = 0.70 + 0.30 * sin((ro.y + rd.y * tP) * 210.0);
        holoAccum += voxonPalette(fj * 0.75 + 2.0) * exp(-sd * 26.0) * (0.85 + fS * 1.1) * slice;
      }

      col += holoAccum * 0.85;
    }
  }

  // Physically-inspired crystal-clear Glass Bell Jar outer Fresnel rim & studio window streaks
  if (hitsDome) {
    vec3 gp = ro + rd * domeT.x;
    vec3 gn = (gp.y >= cyH) ? normalize(gp - vec3(0.0, cyH, 0.0)) : normalize(vec3(gp.x, 0.0, gp.z));
    float ndv = max(dot(gn, -rd), 0.0);
    float fres = pow(1.0 - ndv, 3.2);
    // Warm left & cool right studio specular streak reflections on curved glass
    vec3 refl = reflect(rd, gn);
    float specL = pow(max(dot(refl, normalize(vec3(-0.72, 0.38, 0.58))), 0.0), 36.0);
    float specR = pow(max(dot(refl, normalize(vec3(0.75, 0.46, 0.46))), 0.0), 22.0);
    float domeArc = exp(-abs(gp.y - cyH) * 18.0) * 0.04;
    col += vec3(0.45, 0.62, 0.88) * fres * 0.42;
    col += vec3(0.95, 0.86, 0.76) * specL * 0.58;
    col += vec3(0.76, 0.88, 1.00) * specR * 0.42 + domeArc;
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    col += vec3(0.24, 0.90, 1.0) * exp(-abs(uv.y - (-0.43 + sp * 0.08)) * 185.0) * (0.26 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.08) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 2. VOLUMETRIC BELL JAR · DOUBLE-HELIX DNA & PARTICLE LATTICE (Drastic Voxon Expansion)
  holoHelixDome3d: COMMON_HEADER + `
vec2 intersectGlassJar(vec3 ro, vec3 rd, float R, float cyH) {
  float a = dot(rd.xz, rd.xz), b = dot(ro.xz, rd.xz), c = dot(ro.xz, ro.xz) - R * R;
  float disc = b * b - a * c;
  float tN = 1e5, tF = -1e5;
  if (disc > 0.0 && a > 1e-5) {
    float s = sqrt(disc);
    float t1 = (-b - s) / a, t2 = (-b + s) / a;
    vec3 p1 = ro + rd * t1, p2 = ro + rd * t2;
    if (t1 > 0.0 && p1.y >= -0.48 && p1.y <= cyH) { tN = min(tN, t1); tF = max(tF, t1); }
    if (t2 > 0.0 && p2.y >= -0.48 && p2.y <= cyH) { tN = min(tN, t2); tF = max(tF, t2); }
  }
  vec3 oc = ro - vec3(0.0, cyH, 0.0);
  float bs = dot(oc, rd), cs = dot(oc, oc) - R * R, ds = bs * bs - cs;
  if (ds > 0.0) {
    float sq = sqrt(ds);
    float s1 = -bs - sq, s2 = -bs + sq;
    vec3 q1 = ro + rd * s1, q2 = ro + rd * s2;
    if (s1 > 0.0 && q1.y >= cyH) { tN = min(tN, s1); tF = max(tF, s1); }
    if (s2 > 0.0 && q2.y >= cyH) { tN = min(tN, s2); tF = max(tF, s2); }
  }
  return vec2(tN, tF);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uTime * 0.30 + uCam.x * 2.6;
  float pitch = 0.28 + sin(uTime * 0.17) * 0.12 + uCam.y * 0.85;
  vec3 ro = vec3(sin(yaw) * cos(pitch), sin(pitch) + 0.14, cos(yaw) * cos(pitch)) * 3.85;
  vec3 ta = vec3(0.0, 0.16, 0.0);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.56 * ww);

  vec3 col = mix(vec3(0.010, 0.014, 0.024), vec3(0.024, 0.032, 0.052), smoothstep(-0.5, 0.6, uv.y));

  // Pedestal base cylinder
  float Rped = 0.94;
  float aP = dot(rd.xz, rd.xz), bP = dot(ro.xz, rd.xz), cP = dot(ro.xz, ro.xz) - Rped * Rped;
  float dP = bP * bP - aP * cP;
  float tPed = 1e5;
  if (dP > 0.0 && aP > 1e-5) {
    float t1 = (-bP - sqrt(dP)) / aP;
    vec3 p1 = ro + rd * t1;
    if (t1 > 0.0 && p1.y >= -1.10 && p1.y <= -0.46) {
      tPed = t1;
      vec3 n = normalize(vec3(p1.x, 0.0, p1.z));
      float rim = pow(1.0 - max(dot(n, -rd), 0.0), 2.6);
      col = vec3(0.016, 0.020, 0.028) + vec3(0.06, 0.12, 0.18) * rim;
    }
  }
  if (abs(rd.y) > 0.001) {
    float tf = (-0.46 - ro.y) / rd.y;
    vec3 fp = ro + rd * tf;
    if (tf > 0.0 && length(fp.xz) <= Rped && tf < tPed) {
      tPed = tf;
      float r = length(fp.xz);
      float grid = exp(-abs(fract(r * 6.0 - uTime * 0.4) - 0.5) * 40.0);
      col = vec3(0.008, 0.014, 0.028) + vec3(0.08, 0.72, 1.0) * grid * 0.25 * smoothstep(0.9, 0.1, r);
    }
  }

  float Rdome = 0.89, cyH = 0.66;
  vec2 domeT = intersectGlassJar(ro, rd, Rdome, cyH);
  if (domeT.x < 1e4) {
    float tS = max(0.02, domeT.x), tE = min(domeT.y, tPed);
    if (tE > tS) {
      vec3 acc = vec3(0.0);
      // 16 volumetric base-pair rungs & dual helix backbone nodes
      for (int i = 0; i < 16; i++) {
        float fi = float(i);
        float u = fi / 15.0;
        float fBin = fft(clamp(0.04 + u * 0.88, 0.02, 0.94));
        float y = -0.34 + u * 1.48;
        float ang = u * 7.8 + uTime * 0.95;
        float rad = 0.34 + fBin * 0.14 + sin(uTime * 1.6 + fi * 0.5) * 0.03;
        vec3 pA = vec3(cos(ang) * rad, y, sin(ang) * rad);
        vec3 pB = vec3(-cos(ang) * rad, y, -sin(ang) * rad);

        // Strand A & B glowing voxel nodes
        float tA = clamp(dot(pA - ro, rd), tS, tE);
        float tB = clamp(dot(pB - ro, rd), tS, tE);
        float dA = length((ro + rd * tA) - pA);
        float dB = length((ro + rd * tB) - pB);
        float sliceA = 0.68 + 0.32 * sin((ro.y + rd.y * tA) * 200.0 + uTime * 18.0);
        acc += vec3(0.08, 0.92, 1.0) * (exp(-dA * 24.0) * (1.1 + fBin * 1.2) + exp(-dA * 8.0) * 0.18) * sliceA;
        acc += vec3(0.98, 0.34, 0.68) * (exp(-dB * 24.0) * (1.1 + fBin * 1.2) + exp(-dB * 8.0) * 0.18) * sliceA;

        // Volumetric bridge rung midpoint & inner voxel dots
        vec3 midP = mix(pA, pB, 0.5);
        float tM = clamp(dot(midP - ro, rd), tS, tE);
        vec3 qM = ro + rd * tM;
        vec3 ab = pB - pA;
        float h = clamp(dot(qM - pA, ab) / max(0.0001, dot(ab, ab)), 0.0, 1.0);
        float dRung = length((qM - pA) - ab * h);
        float rungColMix = smoothstep(0.25, 0.75, h);
        vec3 rCol = mix(vec3(0.15, 0.95, 0.85), vec3(1.0, 0.45, 0.72), rungColMix);
        acc += rCol * exp(-dRung * 58.0) * (0.45 + fBin * 0.95);
      }
      // Ascending horizontal voxel scan plane pulsing on bass
      float scanY = -0.38 + fract(uTime * 0.24) * 1.65;
      if (abs(rd.y) > 0.001) {
        float ts = (scanY - ro.y) / rd.y;
        if (ts > tS && ts < tE) {
          vec3 sp = ro + rd * ts;
          float sr = length(sp.xz);
          if (sr < Rdome * 0.94) {
            acc += vec3(0.25, 0.85, 1.0) * exp(-abs(sr - 0.55) * 14.0) * (0.28 + uBass * 0.45);
          }
        }
      }
      col += acc * 0.76;
    }
  }

  if (domeT.x < 1e4 && domeT.x < tPed) {
    vec3 gp = ro + rd * domeT.x;
    vec3 gn = (gp.y >= cyH) ? normalize(gp - vec3(0.0, cyH, 0.0)) : normalize(vec3(gp.x, 0.0, gp.z));
    float fres = pow(1.0 - max(dot(gn, -rd), 0.0), 3.1);
    vec3 refl = reflect(rd, gn);
    float spec = pow(max(dot(refl, normalize(vec3(-0.65, 0.48, 0.58))), 0.0), 32.0);
    col += vec3(0.35, 0.68, 1.0) * fres * 0.45 + vec3(0.88, 0.96, 1.0) * spec * 0.55;
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    col += vec3(0.22, 0.92, 1.0) * exp(-abs(uv.y - (-0.43 + sp * 0.08)) * 185.0) * (0.24 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.06) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 3. VOLUMETRIC BELL JAR · CELESTIAL PULSAR ORRERY (Nested Tilted Holographic Orbits Inside Glass Dome)
  holoOrreryDome3d: COMMON_HEADER + `
vec2 intersectOrrDome(vec3 ro, vec3 rd, float R, float cyH) {
  float a = dot(rd.xz, rd.xz), b = dot(ro.xz, rd.xz), c = dot(ro.xz, ro.xz) - R * R;
  float disc = b * b - a * c;
  float tN = 1e5, tF = -1e5;
  if (disc > 0.0 && a > 1e-5) {
    float s = sqrt(disc);
    float t1 = (-b - s) / a, t2 = (-b + s) / a;
    vec3 p1 = ro + rd * t1, p2 = ro + rd * t2;
    if (t1 > 0.0 && p1.y >= -0.48 && p1.y <= cyH) { tN = min(tN, t1); tF = max(tF, t1); }
    if (t2 > 0.0 && p2.y >= -0.48 && p2.y <= cyH) { tN = min(tN, t2); tF = max(tF, t2); }
  }
  vec3 oc = ro - vec3(0.0, cyH, 0.0);
  float bs = dot(oc, rd), cs = dot(oc, oc) - R * R, ds = bs * bs - cs;
  if (ds > 0.0) {
    float sq = sqrt(ds);
    float s1 = -bs - sq, s2 = -bs + sq;
    vec3 q1 = ro + rd * s1, q2 = ro + rd * s2;
    if (s1 > 0.0 && q1.y >= cyH) { tN = min(tN, s1); tF = max(tF, s1); }
    if (s2 > 0.0 && q2.y >= cyH) { tN = min(tN, s2); tF = max(tF, s2); }
  }
  return vec2(tN, tF);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uTime * 0.22 + uCam.x * 2.5;
  float pitch = 0.34 + sin(uTime * 0.16) * 0.12 + uCam.y * 0.8;
  vec3 ro = vec3(sin(yaw) * cos(pitch), sin(pitch) + 0.16, cos(yaw) * cos(pitch)) * 3.85;
  vec3 ta = vec3(0.0, 0.18, 0.0);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.56 * ww);

  vec3 col = mix(vec3(0.008, 0.010, 0.020), vec3(0.018, 0.024, 0.044), smoothstep(-0.5, 0.6, uv.y));

  float Rped = 0.94, tPed = 1e5;
  float aP = dot(rd.xz, rd.xz), bP = dot(ro.xz, rd.xz), cP = dot(ro.xz, ro.xz) - Rped * Rped;
  float dP = bP * bP - aP * cP;
  if (dP > 0.0 && aP > 1e-5) {
    float t1 = (-bP - sqrt(dP)) / aP;
    vec3 p1 = ro + rd * t1;
    if (t1 > 0.0 && p1.y >= -1.12 && p1.y <= -0.46) {
      tPed = t1;
      vec3 n = normalize(vec3(p1.x, 0.0, p1.z));
      col = vec3(0.015, 0.018, 0.026) + vec3(0.10, 0.08, 0.05) * pow(1.0 - max(dot(n, -rd), 0.0), 2.5);
    }
  }
  if (abs(rd.y) > 0.001) {
    float tf = (-0.46 - ro.y) / rd.y;
    vec3 fp = ro + rd * tf;
    if (tf > 0.0 && length(fp.xz) <= Rped && tf < tPed) {
      tPed = tf;
      float r = length(fp.xz);
      float rings = exp(-abs(fract(r * 7.5) - 0.5) * 44.0) * smoothstep(0.92, 0.12, r);
      col = vec3(0.008, 0.012, 0.024) + vec3(1.0, 0.72, 0.28) * rings * 0.24;
    }
  }

  float Rdome = 0.89, cyH = 0.66;
  vec2 domeT = intersectOrrDome(ro, rd, Rdome, cyH);
  if (domeT.x < 1e4) {
    float tS = max(0.02, domeT.x), tE = min(domeT.y, tPed);
    if (tE > tS) {
      vec3 acc = vec3(0.0);
      vec3 center = vec3(0.0, 0.34, 0.0);
      // Central glowing volumetric pulsar sun-core + polar relativistic jets
      float tC = clamp(dot(center - ro, rd), tS, tE);
      vec3 qc = ro + rd * tC - center;
      float dCore = length(qc);
      float vSlice = 0.70 + 0.30 * sin((qc.y + center.y) * 200.0 + uTime * 22.0);
      acc += vec3(1.0, 0.78, 0.34) * (exp(-dCore * 11.0) * (1.8 + uBass * 1.4) + exp(-dCore * 4.2) * 0.35) * vSlice;
      // Twin polar relativistic pulsar beams tilted by 24 deg
      vec3 jetAxis = normalize(vec3(sin(uTime * 0.45) * 0.32, 1.0, cos(uTime * 0.45) * 0.32));
      float dJet = length(qc - jetAxis * dot(qc, jetAxis));
      float jetLen = smoothstep(0.88, 0.05, abs(dot(qc, jetAxis)));
      acc += vec3(0.32, 0.88, 1.0) * exp(-dJet * 55.0) * jetLen * (0.75 + uHigh * 0.95);

      // 6 tilted Keplerian volumetric orbital rings + orbiting voxel planets
      for (int i = 0; i < 6; i++) {
        float fi = float(i);
        float rOrb = 0.24 + fi * 0.105;
        float fBin = fft(clamp(0.06 + fi * 0.14, 0.02, 0.94));
        float tilt = 0.28 * sin(fi * 1.7 + 0.4);
        vec3 nPlane = normalize(vec3(sin(fi * 1.1) * tilt, 1.0, cos(fi * 1.3) * tilt));
        float denom = dot(rd, nPlane);
        if (abs(denom) > 0.002) {
          float tPl = dot(center - ro, nPlane) / denom;
          if (tPl > tS && tPl < tE) {
            vec3 hp = ro + rd * tPl - center;
            float dr = abs(length(hp) - rOrb);
            float a = atan(hp.z, hp.x);
            float dash = 0.55 + 0.45 * sin(a * (14.0 + fi * 4.0) - uTime * (1.5 - fi * 0.16));
            vec3 oCol = mix(vec3(0.18, 0.85, 1.0), vec3(1.0, 0.62, 0.24), fi / 5.0);
            acc += oCol * exp(-dr * 120.0) * dash * (0.55 + fBin * 0.85);
          }
        }
        // Orbiting voxel planet sphere along ring
        float pAng = uTime * (1.25 - fi * 0.14) + fi * 2.1;
        vec3 uAx = normalize(cross(nPlane, vec3(0.0, 0.0, 1.0)));
        vec3 vAx = cross(nPlane, uAx);
        vec3 pPos = center + (uAx * cos(pAng) + vAx * sin(pAng)) * rOrb;
        float tP = clamp(dot(pPos - ro, rd), tS, tE);
        float dp = length((ro + rd * tP) - pPos);
        vec3 pCol = mix(vec3(0.28, 0.96, 1.0), vec3(1.0, 0.46, 0.72), mod(fi * 0.37, 1.0));
        acc += pCol * (exp(-dp * 28.0) * (1.35 + fBin * 1.4) + exp(-dp * 9.0) * 0.22);
      }
      col += acc * 0.82;
    }
  }

  if (domeT.x < 1e4 && domeT.x < tPed) {
    vec3 gp = ro + rd * domeT.x;
    vec3 gn = (gp.y >= cyH) ? normalize(gp - vec3(0.0, cyH, 0.0)) : normalize(vec3(gp.x, 0.0, gp.z));
    float fres = pow(1.0 - max(dot(gn, -rd), 0.0), 3.1);
    float spec = pow(max(dot(reflect(rd, gn), normalize(vec3(0.68, 0.48, 0.55))), 0.0), 34.0);
    col += vec3(0.42, 0.68, 1.0) * fres * 0.44 + vec3(1.0, 0.95, 0.88) * spec * 0.52;
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    col += vec3(1.0, 0.78, 0.36) * exp(-abs(uv.y - (-0.43 + sp * 0.08)) * 185.0) * (0.24 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.06) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 4. VOLUMETRIC BELL JAR · HOLOGRAPHIC ACOUSTIC SPIRE (3D Voxel Megastructure Extruded from Live FFT)
  holoCityDome3d: COMMON_HEADER + `
vec2 intersectCityDome(vec3 ro, vec3 rd, float R, float cyH) {
  float a = dot(rd.xz, rd.xz), b = dot(ro.xz, rd.xz), c = dot(ro.xz, ro.xz) - R * R;
  float disc = b * b - a * c;
  float tN = 1e5, tF = -1e5;
  if (disc > 0.0 && a > 1e-5) {
    float s = sqrt(disc);
    float t1 = (-b - s) / a, t2 = (-b + s) / a;
    vec3 p1 = ro + rd * t1, p2 = ro + rd * t2;
    if (t1 > 0.0 && p1.y >= -0.48 && p1.y <= cyH) { tN = min(tN, t1); tF = max(tF, t1); }
    if (t2 > 0.0 && p2.y >= -0.48 && p2.y <= cyH) { tN = min(tN, t2); tF = max(tF, t2); }
  }
  vec3 oc = ro - vec3(0.0, cyH, 0.0);
  float bs = dot(oc, rd), cs = dot(oc, oc) - R * R, ds = bs * bs - cs;
  if (ds > 0.0) {
    float sq = sqrt(ds);
    float s1 = -bs - sq, s2 = -bs + sq;
    vec3 q1 = ro + rd * s1, q2 = ro + rd * s2;
    if (s1 > 0.0 && q1.y >= cyH) { tN = min(tN, s1); tF = max(tF, s1); }
    if (s2 > 0.0 && q2.y >= cyH) { tN = min(tN, s2); tF = max(tF, s2); }
  }
  return vec2(tN, tF);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uTime * 0.20 + uCam.x * 2.5;
  float pitch = 0.44 + sin(uTime * 0.15) * 0.12 + uCam.y * 0.8;
  vec3 ro = vec3(sin(yaw) * cos(pitch), sin(pitch) + 0.14, cos(yaw) * cos(pitch)) * 3.85;
  vec3 ta = vec3(0.0, 0.15, 0.0);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.56 * ww);

  vec3 col = mix(vec3(0.008, 0.012, 0.022), vec3(0.018, 0.028, 0.048), smoothstep(-0.5, 0.6, uv.y));
  float Rped = 0.95, tPed = 1e5;
  float aP = dot(rd.xz, rd.xz), bP = dot(ro.xz, rd.xz), cP = dot(ro.xz, ro.xz) - Rped * Rped;
  float dP = bP * bP - aP * cP;
  if (dP > 0.0 && aP > 1e-5) {
    float t1 = (-bP - sqrt(dP)) / aP;
    vec3 p1 = ro + rd * t1;
    if (t1 > 0.0 && p1.y >= -1.12 && p1.y <= -0.46) {
      tPed = t1;
      vec3 n = normalize(vec3(p1.x, 0.0, p1.z));
      col = vec3(0.014, 0.018, 0.024) + vec3(0.06, 0.12, 0.16) * pow(1.0 - max(dot(n, -rd), 0.0), 2.6);
    }
  }
  if (abs(rd.y) > 0.001) {
    float tf = (-0.46 - ro.y) / rd.y;
    vec3 fp = ro + rd * tf;
    if (tf > 0.0 && length(fp.xz) <= Rped && tf < tPed) {
      tPed = tf;
      vec2 g = abs(fract(fp.xz * 7.0) - 0.5);
      float gridLine = exp(-min(g.x, g.y) * 32.0);
      col = vec3(0.006, 0.014, 0.028) + vec3(0.08, 0.78, 1.0) * gridLine * 0.28 * smoothstep(0.92, 0.2, length(fp.xz));
    }
  }

  float Rdome = 0.90, cyH = 0.64;
  vec2 domeT = intersectCityDome(ro, rd, Rdome, cyH);
  if (domeT.x < 1e4) {
    float tS = max(0.02, domeT.x), tE = min(domeT.y, tPed);
    if (tE > tS) {
      vec3 acc = vec3(0.0);
      // Volumetric raymarch through 3D FFT-extruded holographic crystalline spires inside dome
      const int STEPS = 36;
      float dt = (tE - tS) / float(STEPS);
      for (int i = 0; i < STEPS; i++) {
        float tCur = tS + (float(i) + 0.5) * dt;
        vec3 p = ro + rd * tCur;
        float r = length(p.xz);
        if (r < 0.78 && p.y > -0.45 && p.y < 1.05) {
          vec2 cell = floor(p.xz * 5.2);
          vec2 fCell = abs(fract(p.xz * 5.2) - 0.5);
          float hSeed = hash(cell);
          float fBin = fft(clamp(r * 0.95 + 0.04, 0.02, 0.94));
          float spireH = -0.44 + (0.24 + hSeed * 0.42 + fBin * 0.58) * smoothstep(0.84, 0.14, r);
          float boxEdge = max(fCell.x, fCell.y);
          if (p.y < spireH && boxEdge < 0.38) {
            float wallRim = smoothstep(0.22, 0.37, boxEdge);
            float topCap = smoothstep(spireH - 0.04, spireH, p.y);
            float voxSlice = 0.65 + 0.35 * sin(p.y * 180.0 + uTime * 12.0);
            vec3 spireCol = mix(vec3(0.05, 0.58, 1.0), vec3(0.18, 1.0, 0.85), clamp((p.y + 0.44) * 1.1, 0.0, 1.0));
            spireCol = mix(spireCol, vec3(1.0, 0.52, 0.28), smoothstep(0.62, 0.95, fBin) * topCap);
            acc += spireCol * (0.045 + wallRim * 0.095 + topCap * 0.16) * voxSlice * dt * 5.2;
          }
        }
      }
      col += acc;
    }
  }

  if (domeT.x < 1e4 && domeT.x < tPed) {
    vec3 gp = ro + rd * domeT.x;
    vec3 gn = (gp.y >= cyH) ? normalize(gp - vec3(0.0, cyH, 0.0)) : normalize(vec3(gp.x, 0.0, gp.z));
    float fres = pow(1.0 - max(dot(gn, -rd), 0.0), 3.1);
    float spec = pow(max(dot(reflect(rd, gn), normalize(vec3(-0.68, 0.45, 0.58))), 0.0), 34.0);
    col += vec3(0.32, 0.68, 1.0) * fres * 0.46 + vec3(0.92, 0.97, 1.0) * spec * 0.56;
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    col += vec3(0.18, 0.96, 0.88) * exp(-abs(uv.y - (-0.43 + sp * 0.08)) * 185.0) * (0.24 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.08) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 5. VOLUMETRIC LASER PYRAMID · OBSIDIAN MIRROR GALLERY (1:1 Faithful Match to @danilobarros_md Laser Installation)
  holoLaserPyramid3d: COMMON_HEADER + `
float raySegDist(vec3 ro, vec3 rd, vec3 a, vec3 b) {
  vec3 u = rd;
  vec3 v = b - a;
  vec3 w = ro - a;
  float a1 = dot(u, u), b1 = dot(u, v), c1 = dot(v, v);
  float d1 = dot(u, w), e1 = dot(v, w);
  float D = a1 * c1 - b1 * b1;
  float sc, tc;
  if (D < 1e-5) {
    sc = 0.0;
    tc = (b1 > c1 ? d1 / b1 : e1 / c1);
  } else {
    sc = (b1 * e1 - c1 * d1) / D;
    tc = (a1 * e1 - b1 * d1) / D;
  }
  sc = max(0.0, sc);
  tc = clamp(tc, 0.0, 1.0);
  vec3 dP = (ro + u * sc) - (a + v * tc);
  return length(dP);
}

// Ray-triangle intersection returning vec2(t, hitFlag)
vec2 hitTri(vec3 ro, vec3 rd, vec3 v0, vec3 v1, vec3 v2) {
  vec3 e1 = v1 - v0, e2 = v2 - v0;
  vec3 pvec = cross(rd, e2);
  float det = dot(e1, pvec);
  if (abs(det) < 1e-5) return vec2(1e5, 0.0);
  float invDet = 1.0 / det;
  vec3 tvec = ro - v0;
  float u = dot(tvec, pvec) * invDet;
  if (u < 0.0 || u > 1.0) return vec2(1e5, 0.0);
  vec3 qvec = cross(tvec, e1);
  float v = dot(rd, qvec) * invDet;
  if (v < 0.0 || u + v > 1.0) return vec2(1e5, 0.0);
  float t = dot(e2, qvec) * invDet;
  return (t > 0.02) ? vec2(t, 1.0) : vec2(1e5, 0.0);
}

vec3 evalLaserPyramid(vec3 ro, vec3 rd, float phase, float morphRad, float energyBoost) {
  vec3 apex = vec3(0.0, 1.62, 0.0);
  float floorY = -0.82;
  vec3 acc = vec3(0.0);

  vec3 amberBeam = vec3(1.00, 0.36, 0.07);
  vec3 cyanBeam  = vec3(0.04, 0.78, 1.00);
  vec3 hazeCyan  = vec3(0.03, 0.44, 0.72);
  vec3 hazeAmber = vec3(0.88, 0.34, 0.08);

  // Singularity central white column (dominant when morphRad -> 0 like 0:02 of video)
  float colPresence = smoothstep(0.32, 0.02, morphRad);
  if (colPresence > 0.01) {
    float dCol = raySegDist(ro, rd, apex, vec3(0.0, floorY, 0.0));
    acc += vec3(0.96, 0.94, 1.0) * (exp(-dCol * 78.0) * 2.2 + exp(-dCol * 14.0) * 0.35) * colPresence;
  }

  // 6 Hexagonal pyramid vertices on the black mirror plinth
  float rotOff = uTime * 0.12;
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float a0 = fi * 1.0471975 + rotOff;
    float a1 = (fi + 1.0) * 1.0471975 + rotOff;
    float fBin = fft(clamp(0.06 + fi * 0.14, 0.02, 0.94));
    float rad = max(0.02, morphRad * (1.02 + fBin * 0.14 + uBass * 0.08));
    vec3 p0 = vec3(cos(a0) * rad, floorY, sin(a0) * rad);
    vec3 p1 = vec3(cos(a1) * rad, floorY, sin(a1) * rad);

    // Translucent volumetric laser haze sheet on each triangular pyramid face
    vec2 ht = hitTri(ro, rd, apex, p0, p1);
    if (ht.y > 0.5) {
      vec3 hp = ro + rd * ht.x;
      float hGrad = clamp((hp.y - floorY) / (apex.y - floorY), 0.0, 1.0);
      float hazeNoise = 0.78 + 0.22 * sin(hp.y * 5.0 - uTime * 1.2 + fi * 1.3);
      float warmFace = smoothstep(0.45, 0.85, sin(phase * 0.8 + fi * 1.05));
      vec3 sheetCol = mix(hazeCyan, hazeAmber, warmFace * 0.75);
      acc += sheetCol * (0.14 + 0.18 * hGrad + fBin * 0.14) * hazeNoise * smoothstep(0.04, 0.35, morphRad);
    }

    // Razor-sharp diagonal amber-orange laser edge beam from apex to hexagon corner
    float dEdge = raySegDist(ro, rd, apex, p0);
    acc += amberBeam * (exp(-dEdge * 145.0) * (1.45 + fBin * 0.75) + exp(-dEdge * 22.0) * 0.12) * smoothstep(0.03, 0.20, morphRad);

    // Crisp glowing cyan-blue floor perimeter laser beam
    float dBase = raySegDist(ro, rd, p0, p1);
    acc += cyanBeam * (exp(-dBase * 135.0) * (1.35 + fBin * 0.75) + exp(-dBase * 20.0) * 0.11) * smoothstep(0.06, 0.26, morphRad);

    // Hot specular laser impact star at each floor vertex
    float tV = max(0.0, dot(p0 - ro, rd));
    float dV = length((ro + rd * tV) - p0);
    acc += vec3(1.0, 0.72, 0.45) * exp(-dV * 36.0) * 0.85 * smoothstep(0.05, 0.25, morphRad);
  }

  // Intense white-hot overhead laser projector emitter star at apex
  float tA = max(0.0, dot(apex - ro, rd));
  float dApex = length((ro + rd * tA) - apex);
  acc += vec3(0.95, 0.98, 1.0) * (exp(-dApex * 28.0) * 2.4 + exp(-dApex * 7.0) * 0.28) * energyBoost;
  return acc;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  // Smooth choreography cycling like the video: wide hexagonal pyramid -> singularity beam -> orbital sweep
  float cycle = 0.5 + 0.5 * sin(uTime * 0.22);
  float morphRad = mix(0.02, 1.08, smoothstep(0.12, 0.42, cycle));

  float yaw = 0.35 + sin(uTime * 0.18) * 0.55 + uCam.x * 2.4;
  float pitch = 0.16 + sin(uTime * 0.14) * 0.14 + uCam.y * 0.75;
  float camDist = mix(4.25, 3.35, smoothstep(0.75, 1.0, cycle));
  vec3 ro = vec3(sin(yaw) * cos(pitch), sin(pitch) + 0.18, cos(yaw) * cos(pitch)) * camDist;
  vec3 ta = vec3(0.0, 0.36, 0.0);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.48 * ww);

  // Pitch-black museum gallery with subtle ambient volumetric mist
  vec3 col = vec3(0.004, 0.008, 0.015) + vec3(0.008, 0.020, 0.036) * exp(-length(uv) * 2.2);

  // Glossy black obsidian mirror plinth floor at y = -0.82
  float floorY = -0.82;
  if (rd.y < -0.001) {
    float tf = (floorY - ro.y) / rd.y;
    if (tf > 0.0 && tf < 28.0) {
      vec3 fp = ro + rd * tf;
      float plinth = step(max(abs(fp.x), abs(fp.z)), 1.95);
      float edgeLine = exp(-abs(max(abs(fp.x), abs(fp.z)) - 1.95) * 90.0) * 0.22;
      vec3 reflRo = vec3(fp.x, floorY + 0.002, fp.z);
      vec3 reflRd = vec3(rd.x, -rd.y, rd.z);
      float fres = 0.32 + 0.52 * pow(1.0 - max(-rd.y, 0.0), 3.0);
      vec3 floorRefl = evalLaserPyramid(reflRo, reflRd, uTime, morphRad, 0.85) * fres * (0.52 + 0.40 * plinth);
      col = vec3(0.005, 0.008, 0.014) + floorRefl + vec3(0.14, 0.34, 0.48) * edgeLine;
    }
  }

  // Primary volumetric laser pyramid & beams in front of gallery background
  col += evalLaserPyramid(ro, rd, uTime, morphRad, 1.0 + uEnergy * 0.35);

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    vec3 eqC = mix(vec3(0.06, 0.82, 1.0), vec3(1.0, 0.42, 0.12), sp);
    col += eqC * exp(-abs(uv.y - (-0.43 + sp * 0.08)) * 185.0) * (0.26 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.06) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 6. VOLUMETRIC LASER ARRAY · KINETIC BEAM HALL (Drastic Architectural Laser Expansion)
  holoLaserCathedral3d: COMMON_HEADER + `
float segDist3(vec3 ro, vec3 rd, vec3 a, vec3 b) {
  vec3 u = rd, v = b - a, w = ro - a;
  float a1 = dot(u, u), b1 = dot(u, v), c1 = dot(v, v), d1 = dot(u, w), e1 = dot(v, w);
  float D = a1 * c1 - b1 * b1;
  float sc = (D < 1e-5) ? 0.0 : max(0.0, (b1 * e1 - c1 * d1) / D);
  float tc = clamp((D < 1e-5) ? (e1 / max(c1, 1e-5)) : (a1 * e1 - b1 * d1) / D, 0.0, 1.0);
  return length((ro + u * sc) - (a + v * tc));
}

vec3 evalLaserHall(vec3 ro, vec3 rd) {
  vec3 acc = vec3(0.0);
  float floorY = -0.88;
  float ceilY  = 1.65;
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float z = -1.2 - fi * 1.15;
    float fBin = fft(clamp(0.05 + fi * 0.11, 0.02, 0.94));
    float sway = sin(uTime * 0.65 + fi * 0.72) * (0.95 + fBin * 0.45);
    float xTop = (mod(fi, 2.0) < 0.5 ? -0.95 : 0.95) + sin(uTime * 0.3 + fi) * 0.25;
    vec3 src = vec3(xTop, ceilY, z);
    vec3 dstL = vec3(sway - 0.75, floorY, z);
    vec3 dstR = vec3(sway + 0.75, floorY, z);

    float dL = segDist3(ro, rd, src, dstL);
    float dR = segDist3(ro, rd, src, dstR);
    float dF = segDist3(ro, rd, dstL, dstR);

    vec3 edgeCol = mix(vec3(1.0, 0.36, 0.08), vec3(0.10, 0.85, 1.0), mod(fi, 2.0));
    vec3 baseCol = mix(vec3(0.06, 0.82, 1.0), vec3(1.0, 0.56, 0.18), mod(fi, 2.0));

    // Volumetric mist fan plane at z = z
    if (abs(rd.z) > 0.002) {
      float tz = (z - ro.z) / rd.z;
      if (tz > 0.05 && tz < 18.0) {
        vec3 hp = ro + rd * tz;
        if (hp.y >= floorY && hp.y <= ceilY) {
          float hT = (ceilY - hp.y) / (ceilY - floorY);
          float xMin = mix(src.x, dstL.x, hT);
          float xMax = mix(src.x, dstR.x, hT);
          if (hp.x >= min(xMin, xMax) && hp.x <= max(xMin, xMax)) {
            float haze = 0.72 + 0.28 * sin(hp.y * 4.0 - uTime * 1.4 + fi);
            acc += mix(edgeCol, baseCol, 0.5) * (0.065 + fBin * 0.085) * haze * exp(-tz * 0.12);
          }
        }
      }
    }

    acc += edgeCol * (exp(-dL * 115.0) + exp(-dR * 115.0)) * (1.05 + fBin * 0.85);
    acc += baseCol * exp(-dF * 110.0) * (0.95 + fBin * 0.75);
  }
  return acc;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(sin(uTime * 0.22) * 0.65 + uCam.x * 1.6, 0.18 + uCam.y * 0.7, 2.45);
  vec3 ta = vec3(0.0, 0.14, -4.2);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.44 * ww);

  vec3 col = vec3(0.004, 0.007, 0.014);
  float floorY = -0.88;
  if (rd.y < -0.001) {
    float tf = (floorY - ro.y) / rd.y;
    if (tf > 0.0 && tf < 26.0) {
      vec3 fp = ro + rd * tf;
      vec3 refl = evalLaserHall(vec3(fp.x, floorY + 0.002, fp.z), vec3(rd.x, -rd.y, rd.z));
      float fres = 0.30 + 0.55 * pow(1.0 - max(-rd.y, 0.0), 3.0);
      col += refl * fres * 0.68;
    }
  }
  col += evalLaserHall(ro, rd);

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    col += vec3(0.12, 0.84, 1.0) * exp(-abs(uv.y - (-0.43 + sp * 0.08)) * 185.0) * (0.26 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.06) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 7. LAURIDS GALLEE · SCULPTURAL CAST-RESIN LIGHT GALLERY (Multi-Color & Multi-Shape Resin Luminaires)
  holoLauridsGallery3d: COMMON_HEADER + `
float sdBoxRound(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}

// Returns vec2(dist, matID):
// 1 = Amber PLS-02 Fluted Pendant, 2 = Mint-Jade Stepped Monolith, 3 = Seafoam-Teal Ribbed Column,
// 4 = Cobalt-Chrome Array Totem, 5 = Ruby-Honey Sculpted Pillar, 6 = Gallery Floor, 7 = Gallery Back Wall
vec2 mapLaurids(vec3 p, float t) {
  vec2 res = vec2(p.y + 1.05, 6.0); // Gallery polished concrete/travertine floor
  // Gallery architectural plaster back wall at z = -2.65 with subtle pleated studio curtain folds
  float curtain = sin(p.x * 5.8) * 0.045;
  float dWall = (p.z + 2.65) + curtain;
  if (dWall < res.x) res = vec2(dWall, 7.0);

  // Piece 1: Suspended Overhead Amber-Orange Fluted PLS-02 Pendant (Laurids Gallee signature horizontal wing)
  vec3 p1 = p - vec3(0.0, 0.68 + sin(t * 0.7) * 0.025, 0.0);
  p1.xz = rot2(0.24 + sin(t * 0.25) * 0.08) * p1.xz;
  float spine = sdBoxRound(p1, vec3(0.11, 0.14, 1.05), 0.04);
  vec3 wingP = p1;
  wingP.x = abs(wingP.x) - 0.30;
  wingP.y -= wingP.x * 0.26;
  float fluteRibs = sin(wingP.x * 38.0) * 0.014;
  float wings = sdBoxRound(wingP, vec3(0.26, 0.065 + fluteRibs, 1.02), 0.035);
  float dPls = min(spine, wings);
  if (dPls < res.x) res = vec2(dPls, 1.0);

  // Piece 2: Left Foreground Stepped Mint-Jade Fluted Cast-Resin Monolith (Art-Deco multi-step silhouette)
  vec3 p2 = p - vec3(-1.55, -0.35, 0.25);
  float dJ1 = sdBoxRound(p2, vec3(0.22, 0.68, 0.22), 0.06);
  float dJ2 = sdBoxRound(p2 - vec3(0.0, -0.14, 0.0), vec3(0.32, 0.54, 0.18), 0.055);
  float dJ3 = sdBoxRound(p2 - vec3(0.0, -0.28, 0.0), vec3(0.42, 0.40, 0.14), 0.05);
  float dJade = min(dJ1, min(dJ2, dJ3)) + sin(p2.x * 42.0) * 0.008;
  if (dJade < res.x) res = vec2(dJade, 2.0);

  // Piece 3: Mid-Left Tall Seafoam-Teal Cast-Resin Column Lamp
  vec3 p3 = p - vec3(-0.76, -0.18, -0.45);
  float dTeal = sdBoxRound(p3, vec3(0.14, 0.86, 0.14), 0.07) + sin(p3.y * 14.0) * 0.010;
  float dTealSide = sdBoxRound(p3 - vec3(0.12, -0.18, 0.04), vec3(0.09, 0.66, 0.10), 0.045);
  dTeal = min(dTeal, dTealSide);
  if (dTeal < res.x) res = vec2(dTeal, 3.0);

  // Piece 4: Mid-Right Cobalt-Blue & Chrome Undulating Array-01 Sculptural Totem
  vec3 p4 = p - vec3(0.84, -0.08, -0.35);
  float waveCarve = sin(p4.y * 9.5 + t * 0.4) * 0.045;
  float dCob = sdBoxRound(p4 - vec3(waveCarve, 0.0, 0.0), vec3(0.13, 0.96, 0.13), 0.05);
  if (dCob < res.x) res = vec2(dCob, 4.0);

  // Piece 5: Right Foreground Warm Ruby-Amber & Honey Organic Ribbed Resin Pillar
  vec3 p5 = p - vec3(1.58, -0.28, 0.30);
  p5.xz = rot2(p5.y * 0.65) * p5.xz;
  float dRub = sdBoxRound(p5, vec3(0.20, 0.76, 0.16), 0.075) + sin(p5.z * 32.0) * 0.011;
  if (dRub < res.x) res = vec2(dRub, 5.0);

  return res;
}

vec3 calcLauridsNorm(vec3 p, float t) {
  vec2 e = vec2(0.008, 0.0);
  return normalize(vec3(
    mapLaurids(p + e.xyy, t).x - mapLaurids(p - e.xyy, t).x,
    mapLaurids(p + e.yxy, t).x - mapLaurids(p - e.yxy, t).x,
    mapLaurids(p + e.yyx, t).x - mapLaurids(p - e.yyx, t).x
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uTime * 0.6;
  float camX = sin(uTime * 0.16) * 0.55 + uCam.x * 1.9;
  float camY = 0.06 + sin(uTime * 0.12) * 0.14 + uCam.y * 0.85;
  vec3 ro = vec3(camX, camY, 3.78);
  vec3 ta = vec3(0.0, 0.02, -0.10);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.48 * ww);

  // Audio-modulated glowing resin channels per sculpture
  float fAmber = 0.78 + fft(0.10) * 0.85 + uBass * 0.45;
  float fJade  = 0.72 + fft(0.26) * 0.90 + uMid * 0.35;
  float fTeal  = 0.74 + fft(0.44) * 0.90 + uMid * 0.35;
  float fCob   = 0.74 + fft(0.64) * 0.90 + uHigh * 0.40;
  float fRuby  = 0.76 + fft(0.80) * 0.90 + uEnergy * 0.40;

  vec3 cAmber = vec3(1.00, 0.36, 0.05);
  vec3 cJade  = vec3(0.32, 0.92, 0.62);
  vec3 cTeal  = vec3(0.08, 0.76, 0.78);
  vec3 cCob   = vec3(0.24, 0.54, 1.00);
  vec3 cRuby  = vec3(0.98, 0.22, 0.28);

  float dist = 0.1;
  float mat = 0.0;
  for (int i = 0; i < 64; i++) {
    vec3 p = ro + rd * dist;
    vec2 h = mapLaurids(p, t);
    if (h.x < 0.005) { mat = h.y; break; }
    dist += h.x * 0.85;
    if (dist > 14.0) break;
  }

  vec3 col = vec3(0.032, 0.030, 0.028);
  if (mat > 0.5) {
    vec3 hp = ro + rd * dist;
    vec3 n = calcLauridsNorm(hp, t);
    vec3 keyDir = normalize(vec3(0.35, 0.85, 0.45));
    float ndl = max(dot(n, keyDir), 0.0);
    float ndv = max(dot(n, -rd), 0.0);
    float fres = pow(1.0 - ndv, 3.0);
    float spec = pow(max(dot(reflect(-keyDir, n), -rd), 0.0), 42.0);

    if (mat > 5.5) {
      // Gallery floor (mat 6) or pleated plaster curtain wall (mat 7) catching colored pools from all 5 sculptures!
      vec3 baseMat = (mat < 6.5) ? vec3(0.055, 0.052, 0.048) : vec3(0.11, 0.105, 0.098);
      vec3 glowPool = vec3(0.0);
      glowPool += cAmber * exp(-length(hp - vec3(0.0, 0.68, 0.0)) * 0.72) * fAmber * 0.55;
      glowPool += cJade  * exp(-length(hp - vec3(-1.55, -0.35, 0.25)) * 1.15) * fJade * 0.65;
      glowPool += cTeal  * exp(-length(hp - vec3(-0.76, -0.18, -0.45)) * 1.15) * fTeal * 0.62;
      glowPool += cCob   * exp(-length(hp - vec3(0.84, -0.08, -0.35)) * 1.15) * fCob * 0.62;
      glowPool += cRuby  * exp(-length(hp - vec3(1.58, -0.28, 0.30)) * 1.15) * fRuby * 0.65;
      col = baseMat * (0.35 + 0.55 * ndl) + glowPool;
      if (mat < 6.5) col += glowPool * fres * 0.85; // Glossy gallery floor bounce
    } else {
      // Translucent cast-resin Laurids Gallee luminaire with glowing internal ribs & glossy glass clearcoat!
      vec3 resCol = cAmber;
      float energy = fAmber;
      float ribPattern = 0.55 + 0.45 * sin(hp.x * 36.0 + hp.y * 12.0);
      if (mat > 1.5 && mat < 2.5) { resCol = cJade;  energy = fJade;  ribPattern = 0.62 + 0.38 * sin(hp.x * 40.0); }
      if (mat > 2.5 && mat < 3.5) { resCol = cTeal;  energy = fTeal;  ribPattern = 0.60 + 0.40 * sin(hp.y * 24.0 + uTime * 2.0); }
      if (mat > 3.5 && mat < 4.5) { resCol = cCob;   energy = fCob;   ribPattern = 0.55 + 0.45 * sin(hp.y * 16.0 - uTime * 2.4); }
      if (mat > 4.5 && mat < 5.5) { resCol = cRuby;  energy = fRuby;  ribPattern = 0.58 + 0.42 * sin(hp.y * 22.0 + hp.z * 26.0); }

      // Subsurface internal light core (brightest in center, deeper saturated resin along thick edges)
      vec3 coreGlow = mix(resCol, vec3(1.0, 0.96, 0.88), 0.42 * pow(ndv, 1.4));
      vec3 resinEdge = resCol * 0.28;
      col = mix(resinEdge, coreGlow, 0.35 + 0.65 * pow(ndv, 0.85)) * energy * (0.72 + 0.42 * ribPattern);
      // Glossy hand-polished resin Fresnel rim & studio specular reflection
      col += mix(resCol, vec3(1.0), 0.72) * spec * 1.25;
      col += mix(resCol, vec3(0.95, 0.98, 1.0), 0.45) * fres * 0.65;
    }
  }

  // Subtle steel suspension cables holding overhead PLS-02 pendant
  vec3 c1 = vec3(-0.34, 0.78, 0.0);
  vec3 c2 = vec3( 0.34, 0.78, 0.0);
  for (int k = 0; k < 2; k++) {
    vec3 anchor = (k == 0) ? c1 : c2;
    float tc = max(0.0, dot(anchor - ro, rd));
    vec3 qp = ro + rd * tc;
    if (qp.y > 0.74 && qp.y < 2.2) {
      float dc = length(qp.xz - anchor.xz);
      col = mix(col, vec3(0.45, 0.46, 0.48), smoothstep(0.012, 0.004, dc));
    }
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    vec3 eqC = mix(cAmber, cTeal, gl_FragCoord.x / max(1.0, uRes.x));
    col += eqC * exp(-abs(uv.y - (-0.43 + sp * 0.08)) * 185.0) * (0.24 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.05) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 8. LIQUID TILES · KINETIC ARC WALL INSTALLATION (1:1 Match to Lightnet GmbH LIT Award 2026)
  holoLiquidTiles3d: COMMON_HEADER + `
// SDF of a curved quarter-arc luminaire tile inside a unit cell [-0.5, 0.5]^2
float sdQuarterArc(vec2 p, float rad, float halfThick) {
  vec2 q = p - vec2(-0.5, -0.5);
  float dR = abs(length(q) - rad);
  // Clip to quadrant x >= -0.5, y >= -0.5 and keep clean rounded endcaps
  vec2 c0 = vec2(rad - 0.5, -0.5);
  vec2 c1 = vec2(-0.5, rad - 0.5);
  float inQuad = step(0.0, q.x) * step(0.0, q.y);
  float dEnd = min(length(p - c0), length(p - c1));
  return mix(dEnd, dR, inQuad) - halfThick;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  // Cinematic gallery perspective wall angle (like 0:00-0:12 of the Lightnet Liquid Tiles video)
  float yaw = -0.34 + sin(uTime * 0.16) * 0.16 + uCam.x * 0.85;
  float pitch = 0.04 + uCam.y * 0.45;
  vec3 ro = vec3(sin(yaw) * 2.6, pitch * 1.4, cos(yaw) * 2.6);
  vec3 ta = vec3(0.12, 0.0, 0.0);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.48 * ww);

  // Dark architectural exhibition hall backdrop
  vec3 col = mix(vec3(0.018, 0.022, 0.036), vec3(0.042, 0.036, 0.046), smoothstep(-0.5, 0.6, uv.y));

  // Ray-plane intersection with the matte architectural light-tile wall at z = 0
  if (abs(rd.z) > 0.002) {
    float tw = (0.0 - ro.z) / rd.z;
    if (tw > 0.05 && tw < 24.0) {
      vec3 wp = ro + rd * tw;
      // Wall coordinates scaled to precision 14x9 motorized tile grid
      vec2 gp = wp.xy * 3.45;
      vec2 id = floor(gp);
      vec2 f  = fract(gp) - 0.5;

      // Flowing serpentine contour field that drives both tile motor rotation & amber/cobalt LED color!
      float t = uTime * 0.52;
      float field = sin(id.x * 0.48 + t) * 0.55
                  + cos(id.y * 0.56 - t * 0.82 + sin(id.x * 0.32) * 1.4) * 0.55
                  + sin((id.x - id.y) * 0.34 + t * 0.65) * 0.38;
      float fBin = fft(clamp(0.06 + (id.x + 8.0) * 0.052, 0.02, 0.94));
      field += (fBin - 0.3) * 0.85 + uBass * 0.45;

      // Quantized + smoothly easing motorized 90-deg tile rotation (creates connected Truchet serpentine paths!)
      float rotIdx = floor((field * 1.45 + 2.0));
      float rotSmooth = rotIdx + smoothstep(0.35, 0.65, fract(field * 1.45 + 2.0));
      float ang = rotSmooth * 1.5707963;
      vec2 rf = rot2(ang) * f;

      // Dual nested Truchet quarter-arc luminaires per tile (classic Lightnet Liquid Tiles module)
      float dArc1 = sdQuarterArc(rf, 0.50, 0.052);
      float dArc2 = sdQuarterArc(-rf, 0.50, 0.052);
      float dTile = min(dArc1, dArc2);

      // Subtle depth standoff drop-shadow projected onto matte plaster wall
      vec2 shOff = vec2(0.065, -0.055);
      vec2 rfs = rot2(ang) * (f - shOff);
      float dSh = min(sdQuarterArc(rfs, 0.50, 0.058), sdQuarterArc(-rfs, 0.50, 0.058));
      float shadow = smoothstep(-0.04, 0.09, dSh);

      // Serpentine glowing amber-orange boundary ridge vs deep cobalt-blue & ice-cyan surrounding fields!
      float ridge = exp(-abs(field - 0.15) * 3.4);
      float cyanMask = smoothstep(-0.2, 0.55, sin(id.x * 0.35 - id.y * 0.42 + t));
      vec3 warmAmber = vec3(1.00, 0.36, 0.04);
      vec3 hotGold   = vec3(1.00, 0.78, 0.42);
      vec3 coolCobalt = vec3(0.05, 0.28, 1.00);
      vec3 coolCyan   = vec3(0.06, 0.82, 1.00);

      vec3 tileGlowCol = mix(mix(coolCobalt, coolCyan, cyanMask), warmAmber, smoothstep(0.22, 0.72, ridge));
      float lumBoost = 0.52 + 0.68 * ridge + fBin * 0.78 + uEnergy * 0.35;

      // Matte architectural plaster wall catching soft real-time diffuse wall-wash glow from adjacent arcs!
      vec3 plaster = vec3(0.095, 0.102, 0.125) * (0.62 + 0.38 * shadow);
      float wallWash = exp(-max(0.0, dTile) * 4.8);
      vec3 wallCol = plaster + tileGlowCol * wallWash * (0.62 + 0.45 * ridge) * lumBoost;

      // Raised 3D white-acrylic sculptural tile casing with bright backlit core & beveled side edge
      float tileBody = smoothstep(0.012, -0.010, dTile);
      float innerCore = smoothstep(0.004, -0.036, dTile);
      vec3 casingCol = mix(tileGlowCol * 0.78, mix(tileGlowCol, hotGold, 0.35 * ridge + 0.25 * innerCore) * 1.45, innerCore);
      // Slight 3D top bevel sheen
      float bevel = smoothstep(0.014, 0.0, abs(dTile)) * 0.35;
      col = mix(wallCol, casingCol * lumBoost + vec3(0.85, 0.90, 0.96) * bevel, tileBody);

      // Gallery framing vignette & subtle distance atmospheric depth along angled wall
      float wallFade = smoothstep(3.8, 0.4, abs(wp.x)) * smoothstep(2.4, 0.2, abs(wp.y));
      col *= (0.28 + 0.72 * wallFade) * exp(-max(0.0, tw - 2.6) * 0.12);
    }
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    vec3 eqC = mix(vec3(0.06, 0.74, 1.0), vec3(1.0, 0.42, 0.08), sp);
    col += eqC * exp(-abs(uv.y - (-0.43 + sp * 0.08)) * 185.0) * (0.26 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.06) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 9. LIQUID TILES · TWIN HARMONIC BLOOM WALL (Lightnet Concentric Peach/Aqua Ripple Vortices & Blue Shutter)
  holoLiquidRipples3d: COMMON_HEADER + `
float sdArcBar(vec2 p, float rad, float halfThick) {
  vec2 q = p - vec2(0.0, -rad);
  float dR = abs(length(q) - rad);
  float ang = abs(atan(q.x, q.y));
  float inArc = step(ang, 0.58);
  vec2 ePos = vec2(sin(0.58), cos(0.58)) * rad;
  float dEnd = length(vec2(abs(q.x), q.y) - ePos);
  return mix(dEnd, dR, inArc) - halfThick;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = sin(uTime * 0.14) * 0.22 + uCam.x * 0.75;
  float pitch = uCam.y * 0.45;
  vec3 ro = vec3(sin(yaw) * 2.55, pitch * 1.2, cos(yaw) * 2.55);
  vec3 ta = vec3(0.0, 0.0, 0.0);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.50 * ww);

  vec3 col = vec3(0.04, 0.042, 0.052);
  if (abs(rd.z) > 0.002) {
    float tw = (0.0 - ro.z) / rd.z;
    if (tw > 0.05 && tw < 24.0) {
      vec3 wp = ro + rd * tw;
      vec2 gp = wp.xy * 4.2;
      vec2 id = floor(gp);
      vec2 f  = fract(gp) - 0.5;
      vec2 cellCenter = (id + 0.5) / 4.2;

      // Two harmonic acoustic vortex centers (Warm Coral-Peach on left, Glacial Aqua-Cyan on right — Video 3 0:21!)
      vec2 cLeft  = vec2(-0.56 + sin(uTime * 0.35) * 0.12, -0.06 + cos(uTime * 0.28) * 0.10);
      vec2 cRight = vec2( 0.54 + cos(uTime * 0.31) * 0.12,  0.14 + sin(uTime * 0.24) * 0.10);
      vec2 dL = cellCenter - cLeft;
      vec2 dR = cellCenter - cRight;
      float rL = length(dL);
      float rR = length(dR);

      float fBass = fft(clamp(0.06 + rL * 0.22, 0.02, 0.94));
      float fHigh = fft(clamp(0.32 + rR * 0.25, 0.02, 0.94));
      float waveL = sin(rL * 11.5 - uTime * 2.6) * 0.5 + 0.5;
      float waveR = sin(rR * 11.5 - uTime * 2.3 + 1.4) * 0.5 + 0.5;

      // Each physical curved arc tile aligns tangentially to whichever ripple vortex dominates its position
      float wMix = smoothstep(-0.32, 0.32, rL - rR);
      float angL = atan(dL.y, dL.x) + (waveL - 0.5) * 0.55;
      float angR = atan(dR.y, dR.x) + (waveR - 0.5) * 0.55;
      float tileAng = mix(angL, angR, wMix);
      vec2 rf = rot2(-tileAng) * f;

      float dArc = sdArcBar(rf, 0.52, 0.056);
      float dSh  = sdArcBar(rot2(-tileAng) * (f - vec2(0.055, -0.055)), 0.52, 0.062);
      float sh = smoothstep(-0.04, 0.10, dSh);

      // Gallery warm coral-apricot glow on left bloom vs cool aquamarine-cyan glow on right bloom
      vec3 warmPeach = mix(vec3(1.00, 0.44, 0.26), vec3(1.00, 0.80, 0.62), waveL);
      vec3 coolAqua  = mix(vec3(0.08, 0.54, 1.00), vec3(0.32, 0.94, 1.00), waveR);
      vec3 glowCol = mix(warmPeach, coolAqua, wMix);
      float amp = mix(0.45 + waveL * (0.55 + fBass * 0.85), 0.45 + waveR * (0.55 + fHigh * 0.85), wMix);

      // Sunlit gallery matte-white architectural wall with crisp soft backlit wash & sculptural relief shadow
      vec3 plaster = vec3(0.34, 0.35, 0.39) * (0.72 + 0.28 * sh);
      float wash = exp(-max(0.0, dArc) * 4.2);
      vec3 wallCol = plaster * 0.65 + glowCol * wash * amp * 0.88;

      float tileMask = smoothstep(0.012, -0.010, dArc);
      vec3 tileSurf = mix(vec3(0.86, 0.88, 0.92), vec3(1.0, 0.99, 0.97), 0.5 + 0.5 * rf.y) * (0.68 + 0.32 * amp);
      tileSurf += glowCol * 0.32 * amp;
      col = mix(wallCol, tileSurf, tileMask);

      float vign = smoothstep(2.6, 0.3, length(wp.xy * vec2(0.75, 1.0)));
      col *= (0.35 + 0.65 * vign);
    }
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    vec3 eqC = mix(vec3(1.0, 0.52, 0.34), vec3(0.24, 0.90, 1.0), gl_FragCoord.x / max(1.0, uRes.x));
    col += eqC * exp(-abs(uv.y - (-0.43 + sp * 0.08)) * 185.0) * (0.26 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.04) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 10. MACRO CHROMATIC WATER CYMATICS · LEVITATING DROPLET (1:1 Match to @juliuscesarr Macro Footage)
  holoCymaticMacro3d: COMMON_HEADER + `
float cymaticH(vec2 p, float t) {
  float r = length(p);
  float a = atan(p.y, p.x);
  // Concentric high-Q standing Faraday cymatic rings radiating from bouncing center droplet
  float fLow = fft(0.08);
  float fMid = fft(0.28);
  float fHi  = fft(0.62);
  float ring1 = cos(r * 13.5 - t * 2.4) * exp(-r * 0.58) * (0.12 + fLow * 0.14 + uBass * 0.08);
  float ring2 = cos(r * 23.0 + t * 1.8) * exp(-r * 0.72) * (0.045 + fMid * 0.065);
  // Subtle azimuthal Faraday petal modes (m = 6 & m = 10)
  float petal = cos(a * 6.0 + t * 0.45) * sin(r * 11.0 - t * 1.6) * exp(-r * 0.68) * (0.032 + fHi * 0.048);
  float crater = -exp(-r * r * 14.0) * (0.14 + uBass * 0.10);
  return ring1 + ring2 + petal + crater;
}

vec3 cymaticNorm(vec2 p, float t) {
  float e = 0.014;
  return normalize(vec3(
    cymaticH(p - vec2(e, 0.0), t) - cymaticH(p + vec2(e, 0.0), t),
    2.0 * e,
    cymaticH(p - vec2(0.0, e), t) - cymaticH(p + vec2(0.0, e), t)
  ));
}

// Physical RGB / Rainbow Studio Softbox Ring reflected in glossy obsidian water (creates authentic liquid-chrome caustics!)
vec3 sampleChromaticStudioEnv(vec3 rDir) {
  float elev = rDir.y;
  float az = atan(rDir.z, rDir.x);
  // Multiple distinct saturated RGB/CMY studio softbox bands separated by pitch-black dark gaps (critical for high contrast!)
  float band1 = smoothstep(0.08, 0.36, elev) * smoothstep(0.84, 0.42, elev);
  float ringStripes = smoothstep(0.18, 0.72, sin(elev * 18.0 + sin(az * 2.0) * 1.2));
  float huePhase = az * 2.0 + elev * 7.5 + uTime * 0.25;
  vec3 rainbow = clamp(abs(fract(huePhase * 0.15915494 + vec3(0.0, 0.6667, 0.3333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
  // Crisp pure spectral primaries (crimson, tangerine, emerald, electric cyan, cobalt)
  rainbow = pow(rainbow, vec3(1.15));
  vec3 softbox = rainbow * band1 * (0.35 + 0.85 * ringStripes) * 1.95;
  // Crisp overhead white macro ring-light specular glint
  float whiteGlint = pow(max(dot(rDir, normalize(vec3(0.25, 0.92, 0.28))), 0.0), 46.0);
  return softbox + vec3(1.0, 0.98, 0.96) * whiteGlint * 1.85;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uFlow * 0.82;
  // Slow-motion macro camera hovering over the vibrating acrylic water surface
  float camPitch = 0.62 + sin(uTime * 0.18) * 0.22 + uCam.y * 0.65;
  float camYaw   = uTime * 0.16 + uCam.x * 2.2;
  vec3 ro = vec3(sin(camYaw) * cos(camPitch), sin(camPitch) + 0.18, cos(camYaw) * cos(camPitch)) * 2.15;
  vec3 ta = vec3(0.0, 0.04, 0.0);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.68 * ww);

  vec3 col = vec3(0.004, 0.005, 0.008);

  // Heightfield raymarch of glossy obsidian water
  float dist = 0.35, prevDiff = 0.0, prevDist = dist;
  bool hitW = false;
  for (int i = 0; i < 60; i++) {
    vec3 p = ro + rd * dist;
    float diff = p.y - cymaticH(p.xz, t);
    if (diff < 0.004) {
      dist = mix(prevDist, dist, clamp(prevDiff / max(0.0001, prevDiff - diff), 0.0, 1.0));
      hitW = true;
      break;
    }
    prevDiff = diff;
    prevDist = dist;
    dist += max(0.028, diff * 0.48 + dist * 0.015);
    if (dist > 10.0) break;
  }

  float tWater = hitW ? dist : 1e5;
  if (hitW) {
    vec3 hp = ro + rd * dist;
    vec3 n = cymaticNorm(hp.xz, t);
    vec3 refl = reflect(rd, n);
    float ndv = max(dot(n, -rd), 0.0);
    float fres = 0.18 + 0.82 * pow(1.0 - ndv, 3.0);
    // Chromatic dispersion micro-offset on R, G, B reflection vectors!
    vec3 rR = sampleChromaticStudioEnv(normalize(refl + vec3(0.018, 0.008, 0.0)));
    vec3 rG = sampleChromaticStudioEnv(refl);
    vec3 rB = sampleChromaticStudioEnv(normalize(refl - vec3(0.018, 0.008, 0.0)));
    vec3 specRefl = vec3(rR.r, rG.g, rB.b);
    col = specRefl * fres * (0.95 + uEnergy * 0.35) * exp(-length(hp.xz) * 0.24);
  }

  // Crystal-clear bouncing levitating central macro water droplet (Video 4 0:00 & 0:03!)
  float dropBounce = abs(sin(t * 2.4)) * (0.16 + uBass * 0.14);
  vec3 dropCenter = vec3(0.0, 0.15 + dropBounce, 0.0);
  float dropR = 0.145 + uBass * 0.022;
  vec3 oc = ro - dropCenter;
  float b = dot(oc, rd);
  float c = dot(oc, oc) - dropR * dropR;
  float disc = b * b - c;
  if (disc > 0.0) {
    float td = -b - sqrt(disc);
    if (td > 0.0 && td < tWater) {
      vec3 dp = ro + rd * td;
      vec3 dn = normalize(dp - dropCenter);
      vec3 dRefl = reflect(rd, dn);
      vec3 dRefr = refract(rd, dn, 0.75);
      float ndv = max(dot(dn, -rd), 0.0);
      float fres = 0.12 + 0.88 * pow(1.0 - ndv, 3.4);
      vec3 glassRefl = sampleChromaticStudioEnv(dRefl) * 1.25;
      vec3 glassInner = sampleChromaticStudioEnv(-dRefr) * 0.55;
      col = mix(glassInner, glassRefl, fres);
      col += vec3(1.0) * pow(max(dot(dRefl, normalize(vec3(0.3, 0.9, 0.4))), 0.0), 48.0) * 1.8;
    }
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    vec3 eqC = 0.5 + 0.5 * cos(gl_FragCoord.x / max(1.0, uRes.x) * 6.283 + vec3(0.0, 2.1, 4.2));
    col += eqC * exp(-abs(uv.y - (-0.43 + sp * 0.08)) * 185.0) * (0.28 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.08) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 11. FARADAY LIQUID CHROME · CHROMATIC STANDING FIELD (1:1 Match to @juliuscesarr 0:05-0:15 Ultra-Macro)
  holoCymaticLattice3d: COMMON_HEADER + `
float faradayH(vec2 p, float t) {
  float fBass = fft(0.10);
  float fMid  = fft(0.38);
  float fHi   = fft(0.72);
  // Authentic 3-axis hexagonal + square Faraday standing-wave interference lattice on shallow vibrating liquid
  vec2 q1 = p * 3.8;
  vec2 q2 = rot2(1.0472) * q1;
  vec2 q3 = rot2(2.0944) * q1;
  float s1 = cos(q1.x + sin(q1.y * 0.6 + t * 0.85)) * cos(q1.y - t * 0.65);
  float s2 = cos(q2.x - t * 0.72) * cos(q2.y + sin(q2.x * 0.5 - t * 0.55));
  float s3 = sin(q3.x * 1.15 + t * 0.95) * cos(q3.y * 1.15 - t * 0.52);
  return (s1 * (0.14 + fBass * 0.14) + s2 * (0.11 + fMid * 0.12) + s3 * (0.075 + fHi * 0.095));
}

vec3 faradayNorm(vec2 p, float t) {
  float e = 0.016;
  return normalize(vec3(
    faradayH(p - vec2(e, 0.0), t) - faradayH(p + vec2(e, 0.0), t),
    2.0 * e,
    faradayH(p - vec2(0.0, e), t) - faradayH(p + vec2(0.0, e), t)
  ));
}

vec3 studioNeonPanel(vec3 r) {
  // Bold separated red / amber-gold / emerald / electric-cyan / cobalt overhead RGB bar array on pure black studio ceiling
  float pitch = r.y;
  float az = atan(r.z, r.x);
  float barMask = smoothstep(0.12, 0.42, pitch) * smoothstep(0.92, 0.52, pitch);
  float stripe = smoothstep(0.15, 0.68, cos(az * 3.0 + pitch * 11.0 - uTime * 0.45));
  float bandId = fract((az * 0.3183099 + pitch * 1.65 + uTime * 0.06));
  vec3 c = clamp(abs(fract(bandId + vec3(0.0, 0.6667, 0.3333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
  c = pow(c, vec3(1.1));
  return c * barMask * stripe * 2.4;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float t = uFlow * 0.75;
  // Tight slow-motion macro overhead-tilted perspective filling 100% of frame with liquid chrome lobes
  vec3 ro = vec3(sin(uTime * 0.14) * 0.35 + uCam.x * 1.2, 1.48 + uCam.y * 0.45, 0.92);
  vec3 ta = vec3(0.0, 0.0, -0.35);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.58 * ww);

  vec3 col = vec3(0.002, 0.003, 0.005);
  float dist = 0.4, prevDiff = 0.0, prevDist = dist;
  bool hit = false;
  for (int i = 0; i < 56; i++) {
    vec3 p = ro + rd * dist;
    float diff = p.y - faradayH(p.xz, t);
    if (diff < 0.004) {
      dist = mix(prevDist, dist, clamp(prevDiff / max(0.0001, prevDiff - diff), 0.0, 1.0));
      hit = true;
      break;
    }
    prevDiff = diff;
    prevDist = dist;
    dist += max(0.03, diff * 0.48 + dist * 0.014);
    if (dist > 9.0) break;
  }

  if (hit) {
    vec3 hp = ro + rd * dist;
    vec3 n = faradayNorm(hp.xz, t);
    vec3 refl = reflect(rd, n);
    float ndv = max(dot(n, -rd), 0.0);
    float fres = 0.24 + 0.76 * pow(1.0 - ndv, 2.6);
    // Physical prismatic dispersion across steep liquid-chrome menisci
    vec3 cR = studioNeonPanel(normalize(refl + vec3(0.032, 0.015, 0.0)));
    vec3 cG = studioNeonPanel(refl);
    vec3 cB = studioNeonPanel(normalize(refl - vec3(0.032, 0.015, 0.0)));
    vec3 chroma = vec3(cR.r, cG.g, cB.b);
    float glint = pow(max(dot(refl, normalize(vec3(0.2, 0.95, 0.25))), 0.0), 52.0);
    col = chroma * fres * (0.95 + uEnergy * 0.40) + vec3(1.0) * glint * 1.35;
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    vec3 eqC = 0.5 + 0.5 * cos(gl_FragCoord.x / max(1.0, uRes.x) * 6.283 + vec3(0.0, 2.1, 4.2));
    col += eqC * exp(-abs(uv.y - (-0.43 + sp * 0.08)) * 185.0) * (0.28 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.06) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 12. VOLUMETRIC GLASS-PLATE ARRAY · LIGHT TUNNEL (1:1 Match to @perspek.steven Hanging Glass Array)
  holoGlassPlates3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  // 3/4 gallery perspective looking diagonally across 10 suspended translucent acrylic/glass plates!
  float yaw = -0.62 + sin(uTime * 0.16) * 0.20 + uCam.x * 1.15;
  float pitch = 0.16 + sin(uTime * 0.14) * 0.08 + uCam.y * 0.55;
  vec3 ro = vec3(sin(yaw) * cos(pitch), sin(pitch) + 0.12, cos(yaw) * cos(pitch)) * 3.25;
  vec3 ta = vec3(0.0, -0.02, 0.0);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.48 * ww);

  // Dim minimalist studio room backdrop with subtle warm overhead architectural wall
  vec3 col = mix(vec3(0.018, 0.024, 0.036), vec3(0.055, 0.052, 0.056), smoothstep(-0.5, 0.65, uv.y));

  // White overhead gallery suspension bar along X axis at y = 0.92, z = 0
  float barY = 0.92;
  vec3 barP = ro + rd * clamp(dot(vec3(0.0, barY, 0.0) - ro, rd), 0.1, 10.0);
  float dBar = length(vec2(barP.y - barY, barP.z));
  if (abs(barP.x) < 1.85) {
    col = mix(col, vec3(0.68, 0.70, 0.72), smoothstep(0.034, 0.024, dBar));
  }

  // 10 hanging translucent frosted square glass plates arranged along X from -1.35 to +1.35
  // Back-to-front or additive volumetric light slicing across every glass plane!
  vec3 plateAccum = vec3(0.0);
  float pulseX = sin(uTime * 0.85) * 1.15;
  float pulseX2 = cos(uTime * 0.62) * 1.10;
  for (int i = 0; i < 10; i++) {
    float fi = float(i);
    float u = fi / 9.0;
    float px = mix(-1.35, 1.35, u);
    float fBin = fft(clamp(0.04 + u * 0.86, 0.02, 0.94));

    // Thin dark steel suspension cables from overhead bar down to plate top edge (y = 0.48)
    for (int c = 0; c < 2; c++) {
      float cz = (c == 0) ? -0.34 : 0.34;
      vec3 cabAnchor = vec3(px, 0.70, cz);
      float tc = max(0.0, dot(cabAnchor - ro, rd));
      vec3 qp = ro + rd * tc;
      if (qp.y >= 0.46 && qp.y <= barY) {
        float dc = length(vec2(qp.x - px, qp.z - cz));
        col = mix(col, vec3(0.18, 0.20, 0.24), smoothstep(0.009, 0.003, dc));
      }
    }

    // Ray-plane intersection with vertical glass plate x = px
    if (abs(rd.x) > 0.002) {
      float tp = (px - ro.x) / rd.x;
      if (tp > 0.05 && tp < 14.0) {
        vec3 hp = ro + rd * tp;
        // Square glass plate bounds: y in [-0.48, 0.48], z in [-0.48, 0.48]
        vec2 q = hp.yz;
        float boxD = max(abs(q.x), abs(q.y));
        if (boxD < 0.48) {
          float r2d = length(q);
          // 3D volumetric light-sphere & expanding concentric acoustic ring sliced at x = px!
          float distToSphere1 = length(vec3(px - pulseX, q.x, q.y));
          float ringR = 0.22 + fBin * 0.20 + uBass * 0.08;
          float ring1 = exp(-abs(distToSphere1 - ringR) * 24.0) * (1.15 + fBin * 1.15);
          float core1 = exp(-distToSphere1 * 5.2) * (0.62 + uEnergy * 0.55);

          float distToSphere2 = length(vec3(px - pulseX2, q.x * 1.1, q.y * 1.1));
          float ring2 = exp(-abs(distToSphere2 - (0.14 + uMid * 0.16)) * 28.0) * 0.72;

          // Authentic @perspek.steven frosted glass cyan-to-cobalt gradient across the array
          vec3 plateTint = mix(vec3(0.04, 0.48, 1.00), vec3(0.05, 0.94, 0.88), u);
          vec3 ringGlow  = mix(vec3(0.22, 0.88, 1.00), vec3(0.55, 1.00, 0.96), u);
          // Frosted acrylic edge-lit rim highlight
          float edgeRim = smoothstep(0.43, 0.48, boxD);
          float frostedBase = 0.11 + 0.08 * exp(-r2d * 2.2) + edgeRim * 0.34;
          vec3 lightOnGlass = plateTint * frostedBase + ringGlow * (ring1 + core1 + ring2);
          plateAccum += lightOnGlass * (0.28 + 0.05 * fBin);
        }
      }
    }
  }

  col += plateAccum;
  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(gl_FragCoord.x / max(1.0, uRes.x), 0.02, 0.96));
    col += vec3(0.12, 0.92, 1.0) * exp(-abs(uv.y - (-0.43 + sp * 0.08)) * 185.0) * (0.24 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.05) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 13. BIOMORPHIC FROSTED RESIN GALLERY · 6-SCULPTURE MULTI-COLOR ACOUSTIC LIGHT VEINS (@psywhisper)
  holoResinVein3d: COMMON_HEADER + `
vec2 sdCapsuleParam(vec3 p, vec3 a, vec3 b, float rA, float rB) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(0.0001, dot(ba, ba)), 0.0, 1.0);
  float rad = mix(rA, rB, h);
  float organicBump = sin(p.x * 16.0 + p.y * 12.0) * cos(p.z * 14.0) * 0.026;
  return vec2(length(pa - ba * h) - rad + organicBump, h);
}

vec2 mapResinVein(vec3 p) {
  vec3 k0 = vec3(-1.18, -0.76,  0.35);
  vec3 k1 = vec3(-0.36, -0.34,  0.12);
  vec3 k2 = vec3( 0.08,  0.18, -0.08);
  vec3 k3 = vec3(-0.18,  0.66, -0.18);
  vec3 k4 = vec3( 0.62,  0.88, -0.22);
  vec3 k5 = vec3( 1.24,  0.54,  0.04);
  vec2 d0 = sdCapsuleParam(p, k0, k1, 0.14, 0.18);
  vec2 d1 = sdCapsuleParam(p, k1, k2, 0.18, 0.16);
  vec2 d2 = sdCapsuleParam(p, k2, k3, 0.16, 0.19);
  vec2 d3 = sdCapsuleParam(p, k3, k4, 0.19, 0.15);
  vec2 d4 = sdCapsuleParam(p, k4, k5, 0.15, 0.09);
  vec2 br = sdCapsuleParam(p, k2, vec3(0.76, -0.05, 0.22), 0.12, 0.07);
  vec2 best = vec2(d0.x, d0.y * 0.20);
  if (d1.x < best.x) best = vec2(d1.x, 0.20 + d1.y * 0.20);
  if (d2.x < best.x) best = vec2(d2.x, 0.40 + d2.y * 0.20);
  if (d3.x < best.x) best = vec2(d3.x, 0.60 + d3.y * 0.20);
  if (d4.x < best.x) best = vec2(d4.x, 0.80 + d4.y * 0.20);
  if (br.x < best.x) best = vec2(br.x, 0.42 + br.y * 0.28);
  return best;
}

vec3 calcResinNorm(vec3 p) {
  vec2 e = vec2(0.010, 0.0);
  return normalize(vec3(
    mapResinVein(p + e.xyy).x - mapResinVein(p - e.xyy).x,
    mapResinVein(p + e.yxy).x - mapResinVein(p - e.yxy).x,
    mapResinVein(p + e.yyx).x - mapResinVein(p - e.yyx).x
  ));
}

void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);

  // Bespoke 4K 6-Sculpture Multi-Color Translucent Frosted-Resin Gallery Plate
  if (uHasPlate > 0.5) {
    vec2 pan = vec2(uCam.x * 0.014 + sin(uTime * 0.18) * 0.005, uCam.y * 0.010);
    vec2 puv = plateCoverUv(suv, pan, 1.03);
    vec3 base = samplePlateSharp(puv, 0.24);
    float maxC = max(base.r, max(base.g, base.b));
    float minC = min(base.r, min(base.g, base.b));
    float sat = maxC - minC;
    float lum = dot(base, vec3(0.299, 0.587, 0.114));

    // Isolate the 6 translucent frosted-resin sculptures & soft optical spill halo onto dark pegboard workbench
    float resinCore = smoothstep(0.14, 0.56, maxC) * smoothstep(0.05, 0.26, sat + lum * 0.42);
    float resinShell = smoothstep(0.07, 0.34, maxC) * smoothstep(0.03, 0.18, sat + lum * 0.30);

    // 4-tap local optical subsurface bloom sample for realistic workbench & pegboard light bounce
    vec2 bo = vec2(0.014, 0.024);
    vec3 blurCol = 0.25 * (
      texture2D(uPlate, clamp(puv + vec2( bo.x,  bo.y), 0.002, 0.998)).rgb +
      texture2D(uPlate, clamp(puv + vec2(-bo.x,  bo.y), 0.002, 0.998)).rgb +
      texture2D(uPlate, clamp(puv + vec2( bo.x, -bo.y), 0.002, 0.998)).rgb +
      texture2D(uPlate, clamp(puv + vec2(-bo.x, -bo.y), 0.002, 0.998)).rgb
    );

    // 6 distinct sculpture zones across the workbench, each mapped to its own frequency band & traveling LED wave:
    // 1. Glacier Cyan Coral Vein (x < 0.25)        -> Sub-bass
    // 2. Amber-Gold Twisted Spine (0.25..0.37)     -> Bass / Kick
    // 3. Electric Violet Sea-Fan Arch (0.37..0.55) -> Vocal / Low-Mid
    // 4. Emerald-Mint Spiral Helix (0.54..0.64)    -> Mid
    // 5. Coral-Rose Root Cluster (0.64..0.79)      -> High-Mid
    // 6. Sapphire-Ice Biomorphic Torus (0.79..1.0) -> Treble / Air
    float w1 = smoothstep(0.28, 0.20, puv.x);
    float w2 = smoothstep(0.21, 0.27, puv.x) * smoothstep(0.39, 0.33, puv.x);
    float w3 = smoothstep(0.34, 0.41, puv.x) * smoothstep(0.57, 0.51, puv.x);
    float w4 = smoothstep(0.51, 0.56, puv.x) * smoothstep(0.67, 0.62, puv.x);
    float w5 = smoothstep(0.62, 0.67, puv.x) * smoothstep(0.81, 0.76, puv.x);
    float w6 = smoothstep(0.76, 0.82, puv.x);

    float f1 = fft(0.06);
    float f2 = fft(0.18);
    float f3 = fft(0.34);
    float f4 = fft(0.52);
    float f5 = fft(0.70);
    float f6 = fft(0.86);

    // Traveling internal white-hot LED surges racing up/around each organic sculpture
    float p1 = exp(-pow(fract(puv.y * 1.45 - uTime * 0.36 + puv.x * 0.8) - 0.5, 2.0) * 18.0);
    float p2 = exp(-pow(fract(puv.y * 1.65 - uTime * 0.42 + 0.22) - 0.5, 2.0) * 20.0);
    float p3 = exp(-pow(fract(length((puv - vec2(0.46, 0.42)) * vec2(1.77, 1.0)) * 2.4 - uTime * 0.34) - 0.5, 2.0) * 16.0);
    float p4 = exp(-pow(fract(puv.y * 2.1 - uTime * 0.48 + sin(puv.y * 16.0) * 0.08) - 0.5, 2.0) * 18.0);
    float p5 = exp(-pow(fract(puv.y * 1.55 - uTime * 0.38 + puv.x * 1.1) - 0.5, 2.0) * 18.0);
    float p6 = exp(-pow(fract(atan(puv.y - 0.48, puv.x - 0.89) / 6.28318 + uTime * 0.32) - 0.5, 2.0) * 14.0);

    float bandDrive = w1 * (f1 * 1.15 + uBass * 0.45) + w2 * (f2 * 1.15 + uBass * 0.35)
                    + w3 * (f3 * 1.20 + uMid * 0.45)  + w4 * (f4 * 1.20 + uMid * 0.35)
                    + w5 * (f5 * 1.20 + uHigh * 0.40) + w6 * (f6 * 1.25 + uHigh * 0.55);
    float surge = w1 * p1 + w2 * p2 + w3 * p3 + w4 * p4 + w5 * p5 + w6 * p6;

    // Modulate base brightness so quiet moments feel moody & dark, then ignite vividly with audio!
    float darkMod = mix(0.68, 1.05, clamp(bandDrive * 0.65 + surge * 0.35, 0.0, 1.0));
    vec3 col = base * mix(0.84, darkMod, resinShell);

    // Subsurface internal chroma amplification + blinding milky-white LED core inside the frosted resin
    vec3 pureTint = base / max(maxC, 0.08);
    float hotCore = resinCore * (0.22 + bandDrive * 0.72 + surge * (0.78 + uEnergy * 0.55));
    vec3 sssGlow = mix(pureTint, vec3(0.95, 0.98, 1.0), smoothstep(0.45, 1.25, hotCore));
    col += sssGlow * hotCore * 0.62;

    // Soft colored workbench & pegboard bounce light expanding around energized pieces
    float spillEnergy = 0.16 + bandDrive * 0.42 + surge * 0.36;
    col += blurCol * spillEnergy * (1.0 - resinCore * 0.5) * 0.48;

    if (uShowEqLine > 0.5) {
      float sp = fft(clamp(suv.x, 0.02, 0.96));
      vec3 eqC = mix(vec3(0.22, 0.88, 1.0), vec3(0.98, 0.48, 0.65), suv.x);
      col += eqC * exp(-abs(uv.y - (-0.43 + sp * 0.08)) * 185.0) * (0.22 + sp * 0.52);
    }
    gl_FragColor = vec4(acesToneMap(col * 1.04) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
    return;
  }

  // Procedural raymarched fallback when plate unavailable
  float yaw = sin(uTime * 0.15) * 0.28 + uCam.x * 1.4;
  float pitch = 0.22 + uCam.y * 0.7;
  vec3 ro = vec3(sin(yaw) * 2.55, pitch * 1.2, cos(yaw) * 2.55);
  vec3 ta = vec3(0.0, 0.08, 0.0);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.48 * ww);
  vec3 col = vec3(0.012, 0.014, 0.018);
  float dist = 0.2;
  bool hit = false;
  float prog = 0.0;
  for (int i = 0; i < 60; i++) {
    vec3 p = ro + rd * dist;
    vec2 h = mapResinVein(p);
    if (h.x < 0.005) { hit = true; prog = h.y; break; }
    dist += h.x * 0.82;
    if (dist > 8.0) break;
  }
  if (hit) {
    vec3 hp = ro + rd * dist;
    vec3 n = calcResinNorm(hp);
    float ndv = max(dot(n, -rd), 0.0);
    float fBin = fft(clamp(0.04 + prog * 0.88, 0.02, 0.94));
    float surge1 = exp(-pow((prog - fract(uTime * 0.34)) * 4.5, 2.0));
    float coreEnergy = 0.28 + surge1 * (1.35 + uBass * 0.85) + fBin * 1.15;
    vec3 internalGlow = mix(vec3(0.18, 0.76, 1.00), vec3(0.92, 0.98, 1.00), smoothstep(0.28, 0.86, pow(ndv, 1.25) * coreEnergy));
    col = vec3(0.16, 0.20, 0.25) * 0.35 + internalGlow * coreEnergy * (0.45 + 0.75 * pow(ndv, 1.25));
  }
  gl_FragColor = vec4(acesToneMap(col * 1.06) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 14. LIQUID LASER EL PAINT · 4K PHOTOREAL ELECTROLUMINESCENT COUPE (@liquidlaser.system)
  holoLiquidLaserCar3d: COMMON_HEADER + `
float sdBox2D(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 elCyan = vec3(0.04, 0.92, 1.00);
  vec3 elHot  = vec3(0.84, 0.99, 1.00);

  // Bespoke 4K Satin-Gunmetal Coupe Plate with Spray-Masked Electroluminescent Door Chevrons & Wheel Arcs
  if (uHasPlate > 0.5) {
    vec2 pan = vec2(uCam.x * 0.012 + sin(uTime * 0.22) * 0.004, uCam.y * 0.008);
    vec2 puv = plateCoverUv(suv, pan, 1.03);
    vec3 col = samplePlateSharp(puv, 0.26);
    float lum = dot(col, vec3(0.299, 0.587, 0.114));

    // Slightly deepen ambient studio lighting so EL phosphor paint pops like high-voltage AC panels
    col *= 0.88;
    // Audio-reactive overhead garage LED light-bar pulse reflected across hood & roof
    float overheadBar = smoothstep(0.68, 0.92, puv.y) * smoothstep(0.32, 0.72, lum);
    col += vec3(0.35, 0.72, 1.0) * overheadBar * (0.14 + uHigh * 0.42);

    // Work in aspect-corrected coordinates centered on the coupe's broad unmarked satin door panel
    // Door panel bounds in liquid_laser_coupe.jpg: puv.x in [0.335..0.675], puv.y in [0.320..0.485]
    vec2 doorOrigin = vec2(0.505, 0.402);
    vec2 dp = (puv - doorOrigin) * vec2(1.777, 1.0);
    // Clean door panel boundary mask so EL chevrons sit exclusively on sculpted sheet metal
    float doorClip = smoothstep(0.300, 0.285, abs(dp.x)) * smoothstep(0.088, 0.076, abs(dp.y));
    float metalMask = smoothstep(0.015, 0.065, lum); // Avoid painting over deep pitch-black wheel wells

    float elTotal = 0.0;
    float elStencil = 0.0;
    float elHalo = 0.0;

    // 8 razor-sharp 26-degree forward-swept electroluminescent Liquid-Laser door chevron bars
    for (int i = 0; i < 8; i++) {
      float fi = float(i);
      float u = fi / 7.0;
      float cx = mix(-0.235, 0.235, u);
      vec2 lp = dp - vec2(cx, 0.0);
      vec2 sp = vec2(lp.x - lp.y * 0.48, lp.y);
      float dBar = sdBox2D(sp, vec2(0.016, 0.056));
      float barM = smoothstep(0.0028, -0.0018, dBar) * doorClip * metalMask;
      elStencil = max(elStencil, barM);

      // Live 8-band audio FFT + sequential AC electroluminescent sweep wave
      float fBin = fft(clamp(0.05 + u * 0.85, 0.02, 0.94));
      float sweep = 0.5 + 0.5 * sin(uTime * 2.4 - fi * 0.65);
      float energized = smoothstep(0.14, 0.68, fBin * 1.18 + sweep * 0.44 + uBass * 0.42);
      elTotal += barM * energized * (0.85 + fBin * 1.05);
      elHalo += exp(-max(0.0, dBar) * 44.0) * energized * doorClip * 0.18;
    }

    // Precision upper & lower electroluminescent door-rail pinstripes framing the chevron array
    float topRail = smoothstep(0.0026, -0.0016, sdBox2D(dp - vec2(0.0,  0.070), vec2(0.268, 0.0042))) * metalMask;
    float botRail = smoothstep(0.0026, -0.0016, sdBox2D(dp - vec2(0.0, -0.070), vec2(0.268, 0.0042))) * metalMask;
    // Lower carbon rocker-skirt EL pulse bar
    float skirtBar = smoothstep(0.0032, -0.0018, sdBox2D((puv - vec2(0.505, 0.298)) * vec2(1.777, 1.0), vec2(0.285, 0.0055)));
    // Front fender side-vent EL chevron accent near puv (0.295, 0.435)
    vec2 fvp = (puv - vec2(0.295, 0.438)) * vec2(1.777, 1.0);
    float fVent = smoothstep(0.0028, -0.0018, sdBox2D(vec2(fvp.x - fvp.y * 0.52, fvp.y), vec2(0.030, 0.0065))) * metalMask;

    float rails = max(max(topRail, botRail), max(skirtBar, fVent));
    elStencil = max(elStencil, rails);
    float railEnergy = 0.52 + uBass * 0.85 + uEnergy * 0.45;
    elTotal += rails * railEnergy;

    // Subtle matte-silver unlit EL phosphor stencil + vivid self-emissive cyan-to-white ignition
    col = mix(col, col + vec3(0.11, 0.14, 0.17), elStencil * 0.42);
    col += mix(elCyan, elHot, clamp(elTotal * 0.52, 0.0, 1.0)) * elTotal * 1.42;
    col += elCyan * elHalo;

    // Pulsing Concentric Electroluminescent Wheel-Lip Arcs on Front (0.214, 0.354) & Rear (0.793, 0.354) Forged Wheels
    vec2 wF = (puv - vec2(0.214, 0.354)) * vec2(1.777, 1.0);
    vec2 wR = (puv - vec2(0.793, 0.354)) * vec2(1.777, 1.0);
    for (int w = 0; w < 2; w++) {
      vec2 wp = (w == 0) ? wF : wR;
      float r = length(wp);
      float ang = atan(wp.y, wp.x);
      float segArc = smoothstep(0.15, 0.45, cos(ang * 3.0 + uTime * 2.2 * (w == 0 ? 1.0 : -1.0)));
      float outerRing = exp(-abs(r - 0.072) * 195.0) * (0.45 + 0.55 * segArc);
      float caliperGlow = exp(-abs(r - 0.044) * 140.0) * smoothstep(0.0, 0.4, (w == 0 ? wp.x : -wp.x) / max(r, 0.001));
      col += elCyan * outerRing * (0.42 + uBass * 0.95);
      col += vec3(0.10, 0.72, 1.0) * caliperGlow * (0.35 + uMid * 0.65);
    }

    // Soft Cyan Underbody Bounce Reflection pooling across the metallic garage floor grating
    float floorMask = smoothstep(0.305, 0.245, puv.y) * smoothstep(0.05, 0.22, puv.y);
    float underCarX = exp(-pow((puv.x - 0.505) * 2.6, 2.0));
    col += elCyan * floorMask * underCarX * (0.18 + uEnergy * 0.42 + uBass * 0.35);

    if (uShowEqLine > 0.5) {
      float sp = fft(clamp(suv.x, 0.02, 0.96));
      col += elCyan * exp(-abs(uv.y - (-0.43 + sp * 0.08)) * 185.0) * (0.26 + sp * 0.55);
    }
    gl_FragColor = vec4(acesToneMap(col * 1.04) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
    return;
  }

  // Procedural fallback when plate unavailable
  vec2 p = uv + vec2(uCam.x * 0.18 + sin(uTime * 0.25) * 0.03, uCam.y * 0.12);
  vec3 col = mix(vec3(0.015, 0.018, 0.026), vec3(0.042, 0.048, 0.062), smoothstep(-0.45, 0.55, uv.y));
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float u = fi / 7.0;
    vec2 lp = p - vec2(mix(-0.30, 0.33, u), -0.105);
    vec2 sp = vec2(lp.x - lp.y * 0.46, lp.y);
    float dBar = sdBox2D(sp, vec2(0.026, 0.095));
    float fBin = fft(clamp(0.05 + u * 0.85, 0.02, 0.94));
    col += mix(elCyan, elHot, fBin) * smoothstep(0.004, -0.003, dBar) * (0.65 + fBin * 1.1);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.06) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,
  ...buildTopoShaders(COMMON_HEADER),
};

const AUDIO_TEX_W = 256;
// Precomputed 256-texel sub-bin float audio texture LUTs (zero Math.pow per frame)
const FFT_BIN_LUT = new Float32Array(AUDIO_TEX_W);
const WAVE_IDX_LUT = new Uint16Array(AUDIO_TEX_W);
for (let i = 0; i < AUDIO_TEX_W; i++) {
  const u = i / (AUDIO_TEX_W - 1);
  FFT_BIN_LUT[i] = 1 + Math.pow(u, 1.82) * 860;
  WAVE_IDX_LUT[i] = (u * 512) | 0;
}

export class SonoraWebGLEngine {
  constructor(hostEl, opts = {}) {
    this.hostEl = hostEl;
    this.offscreen = Boolean(opts.offscreen);
    this._fixedWidth = Number(opts.width) || 0;
    this._fixedHeight = Number(opts.height) || 0;
    this.canvas = null;
    this.gl = null;
    this.programs = {};
    this.shaders = [];
    this.mode = 'gaia';
    this.active = false;
    this.isMounted = false;
    this.isLight = false;
    this.showEqLine = true;
    this.quality = 1.25; // High-fidelity native HiDPI scaling by default
    this.camX = 0;
    this.camY = 0;
    this.targetCamX = 0;
    this.targetCamY = 0;
    this.startTime = 0;
    this._accumTime = 0;
    this.audioData = null;
    this.audioData32 = null;
    this.audioTex = null;
    this.dummyPlateTex = null;
    this.plateTextures = {};
    this.quadBuf = null;
    this._boundProg = null;
    this._onWinMove = null;
    this._onWinUp = null;
    this._lastData = null;
    this._snapFallback = {
      specSmooth: new Float32Array(1024),
      freqMain: new Uint8Array(1024),
      timeL: new Float32Array(1024),
      bass: 0.14,
      mid: 0.10,
      high: 0.07,
      rmsLin: 0.05,
    };
    this.supported = true;
    this.customBody = '';
    this._accumFlow = 0;
  }

  setShowEqLine(on) {
    this.showEqLine = Boolean(on);
  }

  _buildCustomFragSource(rawCode) {
    let body = String(rawCode || '').trim();
    if (!body) {
      return COMMON_HEADER + '\n/*__SONORA_USER_GLSL__*/\nvoid main() { gl_FragColor = vec4(0.04, 0.06, 0.1, 1.0); }\n';
    }
    body = body.replace(/^\s*precision\s+(lowp|mediump|highp)\s+float\s*;\s*$/gm, '');

    const headerWithCompat = COMMON_HEADER + `
#define iResolution vec3(uRes, 1.0)
#define iTime uTime
#define iMouse vec4((uCam * 0.5 + 0.5) * uRes, 0.0, 0.0)
/*__SONORA_USER_GLSL__*/`;
    if (/void\s+mainImage\s*\(/.test(body) && !/void\s+main\s*\(/.test(body)) {
      return `${headerWithCompat}\n${body}\nvoid main() {\n  vec4 c = vec4(0.0);\n  mainImage(c, gl_FragCoord.xy);\n  gl_FragColor = vec4(c.rgb, 1.0);\n}\n`;
    }
    return `${headerWithCompat}\n${body}\n`;
  }

  setCustomShader(rawCode) {
    const candidateBody = String(rawCode || '');
    const fullSrc = this._buildCustomFragSource(candidateBody);

    if (!this.isMounted || !this.gl) {
      this.customBody = candidateBody;
      SHADERS.custom = fullSrc;
      return { ok: true, deferred: true };
    }

    const gl = this.gl;
    const markerIdx = fullSrc.indexOf('/*__SONORA_USER_GLSL__*/');
    const headerLines = markerIdx >= 0 ? (fullSrc.slice(0, markerIdx).match(/\n/g) || []).length + 1 : 0;

    const vs = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vs, VERT_SRC);
    gl.compileShader(vs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(vs) || 'Vertex shader error';
      gl.deleteShader(vs);
      return { ok: false, error: err };
    }

    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fs, fullSrc);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      let rawLog = gl.getShaderInfoLog(fs) || 'Fragment shader compile error';
      rawLog = rawLog.replace(/ERROR:\s*\d+:(\d+):/g, (_, ln) => {
        const adj = Math.max(1, Number(ln) - headerLines);
        return `Line ${adj}:`;
      });
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return { ok: false, error: rawLog.trim() };
    }

    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const linkErr = gl.getProgramInfoLog(prog) || 'Program link error';
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return { ok: false, error: linkErr.trim() };
    }

    this.customBody = candidateBody;
    SHADERS.custom = fullSrc;

    if (this.programs.custom?.prog) {
      if (this._boundProg === this.programs.custom.prog) this._boundProg = null;
      gl.deleteProgram(this.programs.custom.prog);
    }

    this.shaders.push(vs, fs);
    this.programs.custom = {
      prog,
      aPos: gl.getAttribLocation(prog, 'aPos'),
      uRes: gl.getUniformLocation(prog, 'uRes'),
      uCam: gl.getUniformLocation(prog, 'uCam'),
      uTime: gl.getUniformLocation(prog, 'uTime'),
      uFlow: gl.getUniformLocation(prog, 'uFlow'),
      uBass: gl.getUniformLocation(prog, 'uBass'),
      uMid: gl.getUniformLocation(prog, 'uMid'),
      uHigh: gl.getUniformLocation(prog, 'uHigh'),
      uEnergy: gl.getUniformLocation(prog, 'uEnergy'),
      uLight: gl.getUniformLocation(prog, 'uLight'),
      uShowEqLine: gl.getUniformLocation(prog, 'uShowEqLine'),
      uAudio: gl.getUniformLocation(prog, 'uAudio'),
      uPlate: gl.getUniformLocation(prog, 'uPlate'),
      uHasPlate: gl.getUniformLocation(prog, 'uHasPlate'),
      uPlateRes: gl.getUniformLocation(prog, 'uPlateRes'),
    };
    return { ok: true };
  }

  _initGpuResources() {
    const gl = this.gl;
    if (!gl) return;
    this.programs = {};
    this.shaders = [];
    this.plateTextures = {};
    this._boundProg = null;
    if (!this.audioData) {
      this.audioData = new Uint8Array(AUDIO_TEX_W * 2 * 4);
      this.audioData32 = new Uint32Array(this.audioData.buffer);
    }

    this.quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    this.audioTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.audioTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, AUDIO_TEX_W, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.audioData);

    // 1x1 dark fallback plate texture on TEXTURE1 so samplers are always complete
    this.dummyPlateTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.dummyPlateTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([8, 10, 14, 255]));
    gl.activeTexture(gl.TEXTURE0);
  }

  mount(mode = 'gaia') {
    this.mode = mode;
    if (!this.isMounted) {
      const canvas = document.createElement('canvas');
      if (this.offscreen) {
        canvas.width = this._fixedWidth || 260;
        canvas.height = this._fixedHeight || 114;
      } else {
        canvas.id = 'stageGL';
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        canvas.style.display = 'block';
        if (this.hostEl) {
          this.hostEl.innerHTML = '';
          this.hostEl.appendChild(canvas);
        }
      }
      this.canvas = canvas;

      try {
        const gl = canvas.getContext('webgl', {
          alpha: false,
          antialias: true,
          depth: false,
          stencil: false,
          preserveDrawingBuffer: this.offscreen,
          powerPreference: 'high-performance',
        });
        if (!gl) {
          this.supported = false;
          return false;
        }
        this.gl = gl;
        this._initGpuResources();

        preloadAllScenePlates();

        canvas.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          this.active = false;
        }, false);

        canvas.addEventListener('webglcontextrestored', () => {
          this._initGpuResources();
          this._ensureShader(this.mode);
          this.resize();
          this.active = true;
        }, false);

        this.startTime = performance.now();
        this.isMounted = true;
        if (!this.offscreen) this._attachOrbitDrag(canvas);
      } catch {
        this.supported = false;
        return false;
      }
    }

    if (this.mode === 'custom' && !SHADERS.custom) {
      SHADERS.custom = this._buildCustomFragSource(this.customBody);
    }

    this._ensureShader(this.mode);
    this.resize();
    this.active = true;
    return true;
  }

  _bindPlateTexture(mode) {
    const gl = this.gl;
    if (!gl) return { ready: false, w: 1, h: 1 };
    if (!hasScenePlateKey(mode)) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.dummyPlateTex);
      gl.activeTexture(gl.TEXTURE0);
      return { ready: false, w: 1, h: 1 };
    }
    const existing = this.plateTextures[mode];
    if (existing && existing.ready) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, existing.tex);
      gl.activeTexture(gl.TEXTURE0);
      return existing;
    }
    const entry = getScenePlate(mode);
    if (entry && entry.ready && entry.img) {
      const tex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, entry.img);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.activeTexture(gl.TEXTURE0);
      const rec = { tex, ready: true, w: entry.width || 1600, h: entry.height || 900 };
      this.plateTextures[mode] = rec;
      return rec;
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.dummyPlateTex);
    gl.activeTexture(gl.TEXTURE0);
    return { ready: false, w: 1, h: 1 };
  }

  dispose() {
    this.active = false;
    if (this._onWinMove) {
      window.removeEventListener('pointermove', this._onWinMove);
      this._onWinMove = null;
    }
    if (this._onWinUp) {
      window.removeEventListener('pointerup', this._onWinUp);
      this._onWinUp = null;
    }
    if (!this.isMounted) return;
    try {
      const gl = this.gl;
      if (gl) {
        Object.values(this.programs).forEach((p) => { if (p?.prog) gl.deleteProgram(p.prog); });
        this.shaders.forEach((s) => gl.deleteShader(s));
        if (this.audioTex) gl.deleteTexture(this.audioTex);
        if (this.dummyPlateTex) gl.deleteTexture(this.dummyPlateTex);
        Object.values(this.plateTextures || {}).forEach((rec) => { if (rec?.tex) gl.deleteTexture(rec.tex); });
        if (this.quadBuf) gl.deleteBuffer(this.quadBuf);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
    } catch {}
    if (this.canvas) {
      this.canvas.width = 1;
      this.canvas.height = 1;
      this.canvas.remove();
    }
    this.canvas = null;
    this.gl = null;
    this.programs = {};
    this.shaders = [];
    this.plateTextures = {};
    this.audioData = null;
    this.audioData32 = null;
    this.audioTex = null;
    this.dummyPlateTex = null;
    this.quadBuf = null;
    this._boundProg = null;
    this._lastData = null;
    this.isMounted = false;
  }

  _attachOrbitDrag(canvas) {
    if (this._onWinMove) window.removeEventListener('pointermove', this._onWinMove);
    if (this._onWinUp) window.removeEventListener('pointerup', this._onWinUp);
    let dragging = false, lx = 0, ly = 0;
    canvas.addEventListener('pointerdown', (e) => {
      dragging = true; lx = e.clientX; ly = e.clientY;
    });
    this._onWinMove = (e) => {
      if (!dragging || !this.active) return;
      const dx = (e.clientX - lx) / Math.max(300, window.innerWidth);
      const dy = (e.clientY - ly) / Math.max(300, window.innerHeight);
      lx = e.clientX; ly = e.clientY;
      this.targetCamX = Math.max(-1.6, Math.min(1.6, this.targetCamX + dx * 2.2));
      this.targetCamY = Math.max(-0.85, Math.min(0.85, this.targetCamY - dy * 1.8));
    };
    this._onWinUp = () => { dragging = false; };
    window.addEventListener('pointermove', this._onWinMove, { passive: true });
    window.addEventListener('pointerup', this._onWinUp, { passive: true });
    canvas.addEventListener('dblclick', () => { this.targetCamX = 0; this.targetCamY = 0; });
  }

  _ensureShader(mode) {
    if (!this.gl) return null;
    if (Object.prototype.hasOwnProperty.call(this.programs, mode)) return this.programs[mode];
    if (mode === 'custom' && !SHADERS.custom) {
      SHADERS.custom = this._buildCustomFragSource(this.customBody);
    }
    const fragSrc = SHADERS[mode] || SHADERS.gaia;
    const gl = this.gl;

    const vs = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vs, VERT_SRC);
    gl.compileShader(vs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
      gl.deleteShader(vs);
      this.programs[mode] = null;
      return null;
    }

    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fs, fragSrc);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (mode === 'custom') {
        SHADERS.custom = this._buildCustomFragSource('');
        return this._ensureShader('custom');
      }
      this.programs[mode] = null;
      return null;
    }

    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      this.programs[mode] = null;
      return null;
    }

    this.shaders.push(vs, fs);
    this.programs[mode] = {
      prog,
      aPos: gl.getAttribLocation(prog, 'aPos'),
      uRes: gl.getUniformLocation(prog, 'uRes'),
      uCam: gl.getUniformLocation(prog, 'uCam'),
      uTime: gl.getUniformLocation(prog, 'uTime'),
      uFlow: gl.getUniformLocation(prog, 'uFlow'),
      uBass: gl.getUniformLocation(prog, 'uBass'),
      uMid: gl.getUniformLocation(prog, 'uMid'),
      uHigh: gl.getUniformLocation(prog, 'uHigh'),
      uEnergy: gl.getUniformLocation(prog, 'uEnergy'),
      uLight: gl.getUniformLocation(prog, 'uLight'),
      uShowEqLine: gl.getUniformLocation(prog, 'uShowEqLine'),
      uAudio: gl.getUniformLocation(prog, 'uAudio'),
      uPlate: gl.getUniformLocation(prog, 'uPlate'),
      uHasPlate: gl.getUniformLocation(prog, 'uHasPlate'),
      uPlateRes: gl.getUniformLocation(prog, 'uPlateRes'),
    };
    return this.programs[mode];
  }

  setQuality(scale) {
    this.quality = Math.max(0.5, Math.min(2.0, Number(scale) || 1.25));
    if (this.isMounted) this.resize();
  }

  setTheme(isLight) {
    this.isLight = !!isLight;
  }

  resize() {
    if (!this.isMounted || !this.gl || !this.canvas) return;
    let w, h;
    if (this.offscreen) {
      w = Math.max(1, this._fixedWidth || this.canvas.width || 448);
      h = Math.max(1, this._fixedHeight || this.canvas.height || 252);
    } else {
      const rendererStr = String(this.gl.getParameter(this.gl.RENDERER) || '');
      const isSoftware = /swiftshader|llvmpipe|software|mesa offscreen/i.test(rendererStr);
      const maxDpr = isSoftware ? 1.0 : 2.5;
      const dpr = Math.min((window.devicePixelRatio || 1) * (isSoftware ? Math.min(1.0, this.quality) : this.quality), maxDpr);
      const rect = this.hostEl.getBoundingClientRect();
      w = Math.max(1, Math.floor(rect.width * dpr));
      h = Math.max(1, Math.floor(rect.height * dpr));
    }
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.gl.viewport(0, 0, w, h);
  }

  renderForSnapshot() {
    if (this.isMounted && this.active && this.gl) {
      if (!this.canvas || this.canvas.width < 2 || this.canvas.height < 2) this.resize();
      this.render(this._lastData || this._snapFallback, performance.now());
    }
  }

  renderThumbnail(mode, data, timeSec = 4.2) {
    if (!this.supported) return null;
    if (!this.isMounted) {
      if (!this.mount(mode)) return null;
    } else {
      this.mode = mode;
    }
    if (!this.gl || !this.canvas) return null;
    this.active = true;
    this.resize();
    this.camX = 0;
    this.camY = 0;
    this.targetCamX = 0;
    this.targetCamY = 0;
    this.startTime = 1000;
    this._accumTime = Math.max(0, timeSec - 0.016);
    this._accumFlow = Math.max(0, timeSec - 0.016);
    this.render(data || this._snapFallback, this.startTime + timeSec * 1000, 0.016);
    return this.canvas;
  }

  render(data, nowMs, dt = 0.01667) {
    if (!this.active || !this.isMounted || !this.gl) return;
    const p = this._ensureShader(this.mode);
    if (!p) return;
    this._lastData = data;
    const gl = this.gl;

    const camAlpha = 1 - Math.exp(-(dt > 0.0005 && dt < 0.1 ? dt : 0.01667) * 14);
    this.camX += (this.targetCamX - this.camX) * camAlpha;
    this.camY += (this.targetCamY - this.camY) * camAlpha;

    const sFloat = data.specSmooth;
    const f = data.freqMain;
    const fMax = f.length - 1;
    const tL = data.timeL;
    const tMax = tL.length - 1;
    const ad32 = this.audioData32;
    for (let i = 0; i < AUDIO_TEX_W; i++) {
      const eb = FFT_BIN_LUT[i];
      let fv = 0;
      if (sFloat) {
        const i0 = eb < fMax ? (eb | 0) : fMax;
        const i1 = i0 < fMax ? i0 + 1 : fMax;
        const frac = eb - (eb | 0);
        fv = ((sFloat[i0] + (sFloat[i1] - sFloat[i0]) * frac) * 255 + 0.5) | 0;
        if (fv < 0) fv = 0; else if (fv > 255) fv = 255;
      } else {
        const bIdx = eb < fMax ? (eb | 0) : fMax;
        fv = f[bIdx] || 0;
      }
      ad32[i] = 0xff000000 | (fv << 16) | (fv << 8) | fv;

      const wIdx = WAVE_IDX_LUT[i];
      let wv = ((tL[wIdx < tMax ? wIdx : tMax] * 0.5 + 0.5) * 255) | 0;
      if (wv < 0) wv = 0;
      else if (wv > 255) wv = 255;
      ad32[AUDIO_TEX_W + i] = 0xff000000 | (wv << 16) | (wv << 8) | wv;
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.audioTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, AUDIO_TEX_W, 2, gl.RGBA, gl.UNSIGNED_BYTE, this.audioData);

    const plateInfo = this._bindPlateTexture(this.mode);

    if (this._boundProg !== p.prog) {
      this._boundProg = p.prog;
      gl.useProgram(p.prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.enableVertexAttribArray(p.aPos);
      gl.vertexAttribPointer(p.aPos, 2, gl.FLOAT, false, 0, 0);
      gl.uniform1i(p.uAudio, 0);
      if (p.uPlate) gl.uniform1i(p.uPlate, 1);
    }

    const safeDt = dt > 0.0002 && dt < 0.2 ? dt : 0.01667;
    const energy = Math.min(1, data.rmsLin * 4.0);
    this._accumTime += safeDt;
    this._accumFlow += safeDt * (1.0 + Math.min(1, data.bass || 0) * 0.42 + energy * 0.30);
    gl.uniform2f(p.uRes, this.canvas.width, this.canvas.height);
    gl.uniform2f(p.uCam, this.camX, this.camY);
    gl.uniform1f(p.uTime, this._accumTime);
    if (p.uFlow) gl.uniform1f(p.uFlow, this._accumFlow);
    gl.uniform1f(p.uBass, data.bass);
    gl.uniform1f(p.uMid, data.mid);
    gl.uniform1f(p.uHigh, data.high);
    gl.uniform1f(p.uEnergy, energy);
    gl.uniform1f(p.uLight, this.isLight ? 1.0 : 0.0);
    if (p.uShowEqLine) gl.uniform1f(p.uShowEqLine, this.showEqLine ? 1.0 : 0.0);
    if (p.uHasPlate) gl.uniform1f(p.uHasPlate, plateInfo.ready ? 1.0 : 0.0);
    if (p.uPlateRes) gl.uniform2f(p.uPlateRes, plateInfo.w, plateInfo.h);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
