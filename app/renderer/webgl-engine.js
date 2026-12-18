// Sonora — On-Demand Zero-Waste 3D Graphics & Visual Environments Engine
// Strictly dormant (0 MB VRAM, 0% GPU, no WebGL context) until the user opens a 3D World.
// Automatically releases GPU textures, buffers, programs & WebGL context on exit.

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
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uLight;
uniform sampler2D uAudio;

float fft(float x) {
  return texture2D(uAudio, vec2(clamp(x, 0.0, 1.0), 0.25)).r;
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

  // 5. SILK RIBBON FIELD — Anti-Aliased Volumetric Gossamer Light Ribbons
  xmb: COMMON_HEADER + `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float pxSize = 1.5 / min(uRes.x, uRes.y);
  float t = uTime * 0.32;

  vec3 bgTop = uLight > 0.5 ? vec3(0.90, 0.93, 0.98) : vec3(0.022, 0.048, 0.115);
  vec3 bgBot = uLight > 0.5 ? vec3(0.96, 0.97, 0.99) : vec3(0.007, 0.012, 0.030);
  vec3 col = mix(bgBot, bgTop, smoothstep(0.0, 1.0, uv.y));

  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float depth = 1.0 - fi * 0.13;
    float xFreq = 1.85 + fi * 0.36;
    float wSample = wave(clamp(uv.x * 0.82 + fi * 0.03, 0.0, 1.0));
    float fSample = fft(clamp(abs(uv.x - 0.5) * 1.5, 0.02, 0.92));

    float yCenter = sin(p.x * xFreq + t * (0.72 + fi * 0.15) + uCam.x * 2.0 + fi * 1.05) * (0.15 + uBass * 0.11)
                  + cos(p.x * 1.15 - t * 0.45 + fi * 0.8) * 0.075
                  + wSample * (0.045 + uMid * 0.075)
                  + uCam.y * 0.24;

    // Analytical slope compensation keeps tilted ribbon edges razor-sharp without aliasing
    float slope = cos(p.x * xFreq + t * (0.72 + fi * 0.15) + uCam.x * 2.0 + fi * 1.05) * xFreq * (0.15 + uBass * 0.11);
    float dist = abs(p.y - yCenter) / sqrt(1.0 + slope * slope);
    float thickness = (0.075 + fSample * 0.08) * depth;
    float silk = exp(-dist / max(0.008, thickness));
    float edgeCrest = smoothstep(pxSize * 2.2, 0.0, dist);

    vec3 ribCol = mix(vec3(0.36, 0.80, 1.0), vec3(0.96, 0.82, 0.56), fi / 5.0);
    if (uLight > 0.5) {
      col = mix(col, ribCol * 0.62, clamp(silk * 0.24 + edgeCrest * 0.42, 0.0, 0.82));
    } else {
      col += ribCol * (silk * 0.15 + edgeCrest * 0.52) * (0.72 + uEnergy * 0.6);
    }
  }

  gl_FragColor = vec4(col, 1.0);
}
`,

  // 6. BOREALIS SKY — Volumetric Arctic Ray Curtains & Fjord Mirror Water
  aurora: COMMON_HEADER + `
vec3 evalAurora(vec2 dir, float audioLift) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 18; i++) {
    float fi = float(i) / 17.0;
    float z = 1.1 + fi * 2.6;
    vec2 ap = vec2(dir.x * z * 1.4, z * 0.65);
    float sway = sin(ap.x * 1.8 + uTime * 0.28 + z) * 0.28 + fbm(ap * 1.6 + vec2(uTime * 0.12, -uTime * 0.08)) * 0.55;
    float curtain = exp(-abs(dir.y * z - 0.52 - sway * 0.42) * (9.5 - audioLift * 3.0));
    float rays = 0.45 + 0.55 * sin(ap.x * 16.0 + sway * 9.0 - uTime * 1.1);
    float fBin = fft(clamp(abs(dir.x) * 0.85 + 0.05, 0.02, 0.94));
    vec3 cAlt = mix(vec3(0.10, 0.95, 0.56), vec3(0.18, 0.68, 0.98), fi);
    cAlt = mix(cAlt, vec3(0.88, 0.28, 0.46), smoothstep(0.68, 1.0, fi) * 0.55);
    sum += cAlt * curtain * rays * (0.045 + fBin * 0.065) * (1.0 - fi * 0.45);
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
    skyP.x += (noise(vec2(p.x * 28.0, z * 5.0 - uTime * 2.0)) - 0.5) * 0.035;
  }

  float skyH = max(0.0, skyP.y - horizon);
  vec3 sky = mix(vec3(0.024, 0.055, 0.095), vec3(0.005, 0.010, 0.024), smoothstep(0.0, 0.65, skyH));
  if (!isWater) {
    sky += starField(skyP) * smoothstep(0.06, 0.28, skyH);
  }

  vec3 aur = evalAurora(vec2(skyP.x, skyH + 0.08), uBass * 0.7 + uEnergy * 0.4) * (0.85 + uBass * 0.65);
  vec3 col = sky + aur;

  // Silhouetted Arctic mountain ridge along horizon
  float mtn = (fbm(vec2(skyP.x * 3.4 + 2.1, 1.4)) * 0.09 + ridged3(vec3(skyP.x * 6.5, 1.2, 0.5)) * 0.065)
            * smoothstep(0.0, 0.18, abs(skyP.x) + 0.08);
  if (!isWater && p.y < horizon + mtn) {
    col = vec3(0.008, 0.012, 0.020);
  } else if (isWater) {
    float dy = horizon - p.y;
    float fres = 0.28 + 0.62 * exp(-dy * 5.5);
    col = mix(vec3(0.006, 0.012, 0.022), col, fres);
  }

  if (uLight > 0.5) {
    col = mix(vec3(0.92, 0.95, 0.98), vec3(0.08, 0.48, 0.52), clamp(length(aur) * 0.85, 0.0, 0.85));
  }
  gl_FragColor = vec4(col, 1.0);
}
`,

  // 7. OPTICAL DISPERSION PRISM — Crown-Glass Prism, Cauchy Spectral Fan & Bench Caustics
  prism: COMMON_HEADER + `
float sdTriPrism(vec3 p, vec2 h) {
  vec3 q = abs(p);
  return max(q.z - h.y, max(q.x * 0.866025 + p.y * 0.5, -p.y) - h.x * 0.5);
}

float mapPrism(vec3 p) {
  p.xz = rot2(uCam.x * 1.4 - 0.12) * p.xz;
  p.yz = rot2(uCam.y * 0.65) * p.yz;
  return sdTriPrism(p - vec3(0.0, -0.06, 0.0), vec2(0.92, 0.56)) - 0.018;
}

vec3 prismNorm(vec3 p) {
  vec2 e = vec2(0.0025, 0.0);
  return normalize(vec3(
    mapPrism(p + e.xyy) - mapPrism(p - e.xyy),
    mapPrism(p + e.yxy) - mapPrism(p - e.yxy),
    mapPrism(p + e.yyx) - mapPrism(p - e.yyx)
  ));
}

vec3 wavelengthColor(float u) {
  // Physically inspired visible spectrum: Ruby -> Amber -> Gold -> Emerald -> Cyan -> Sapphire
  vec3 c0 = vec3(1.00, 0.20, 0.14);
  vec3 c1 = vec3(1.00, 0.58, 0.12);
  vec3 c2 = vec3(1.00, 0.86, 0.28);
  vec3 c3 = vec3(0.16, 0.92, 0.56);
  vec3 c4 = vec3(0.18, 0.82, 1.00);
  vec3 c5 = vec3(0.16, 0.44, 1.00);
  if (u < 0.2) return mix(c0, c1, u * 5.0);
  if (u < 0.4) return mix(c1, c2, (u - 0.2) * 5.0);
  if (u < 0.6) return mix(c2, c3, (u - 0.4) * 5.0);
  if (u < 0.8) return mix(c3, c4, (u - 0.6) * 5.0);
  return mix(c4, c5, (u - 0.8) * 5.0);
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(0.0, 0.12, 3.15);
  vec3 rd = normalize(vec3(p, -1.62));

  vec3 bg = uLight > 0.5 ? vec3(0.93, 0.95, 0.98) : vec3(0.010, 0.013, 0.020);
  vec3 col = bg;

  // 2D projected optical plane coordinates for coherent volumetric laser & Cauchy dispersion fan
  vec2 q = p;
  q.x -= uCam.x * 0.15;
  q.y -= uCam.y * 0.15;

  // Incoming coherent white source beam (left of prism, smoothly entering left glass face)
  float inMask = smoothstep(-0.14, -0.25, q.x) * smoothstep(-1.18, -0.80, q.x);
  if (inMask > 0.001) {
    float wMod = wave(clamp((q.x + 1.1) / 0.95, 0.0, 1.0)) * (0.010 + uBass * 0.018);
    float yBeam = -0.14 + (q.x + 0.20) * 0.24 + wMod;
    float dIn = abs(q.y - yBeam);
    float core = exp(-dIn * 115.0) + exp(-dIn * 24.0) * (0.28 + uEnergy * 0.35);
    col += vec3(0.96, 0.98, 1.0) * core * inMask;
  }

  // Internal crystal refraction bridge inside prism (smoothly blended at entry & exit faces — zero vertical seam)
  float midMask = smoothstep(-0.27, -0.15, q.x) * smoothstep(0.25, 0.13, q.x);
  if (midMask > 0.001) {
    float prog = clamp((q.x + 0.20) / 0.39, 0.0, 1.0);
    for (int k = 0; k < 5; k++) {
      float fk = float(k) / 4.0;
      float yMid = mix(-0.14, -0.05 + (fk - 0.5) * 0.06, prog);
      float dMid = abs(q.y - yMid);
      float spreadMid = 0.012 + prog * 0.018;
      col += wavelengthColor(fk) * exp(-dMid / spreadMid) * (0.14 + fft(0.08 + fk * 0.75) * 0.28) * midMask;
    }
  }

  // Dispersed 8-band Cauchy spectral fan (smoothly emerging from right prism face)
  float outMask = smoothstep(0.11, 0.23, q.x);
  if (outMask > 0.001) {
    float dx = max(0.0, q.x - 0.17);
    for (int b = 0; b < 8; b++) {
      float u = float(b) / 7.0;
      float bandMag = fft(0.04 + u * 0.86);
      float angle = -0.04 - (u - 0.35) * (0.42 + uBass * 0.08);
      float yRay = -0.05 + (u - 0.5) * 0.06 + dx * angle;
      float spread = 0.009 + dx * (0.028 + bandMag * 0.024);
      float beam = exp(-abs(q.y - yRay) / spread);
      float laserCore = exp(-abs(q.y - yRay) * 90.0) * (0.42 + bandMag * 1.10);
      col += wavelengthColor(u) * (beam * (0.14 + bandMag * 0.46) + laserCore * 0.62) * outMask;
    }
  }

  // Raymarch Crown-Glass Prism
  float t = 0.0, hit = 0.0;
  for (int i = 0; i < 56; i++) {
    vec3 pos = ro + rd * t;
    float d = mapPrism(pos);
    if (d < 0.0018) { hit = 1.0; break; }
    if (t > 5.5) break;
    t += d * 0.78;
  }

  // Optical bench floor caustics at y = -0.54
  if (rd.y < -0.002) {
    float tf = (-0.54 - ro.y) / rd.y;
    if (tf > 0.0 && tf < 8.5 && (hit < 0.5 || tf < t)) {
      vec3 fp = ro + rd * tf;
      float grid = smoothstep(0.015, 0.0, abs(fract(fp.x * 2.0) - 0.5)) * 0.035
                 + smoothstep(0.015, 0.0, abs(fract(fp.z * 2.0) - 0.5)) * 0.035;
      vec3 bench = (uLight > 0.5 ? vec3(0.88, 0.90, 0.94) : vec3(0.014, 0.018, 0.026)) + vec3(0.25, 0.65, 0.95) * grid;
      if (fp.x > 0.2) {
        float uC = clamp((fp.z + 0.6) / 1.2, 0.0, 1.0);
        float caus = exp(-abs(fp.z) * 2.4) * exp(-abs(fp.x - 1.1) * 1.3);
        bench += wavelengthColor(uC) * caus * (0.25 + uEnergy * 0.55);
      }
      col = mix(col, bench + col * 0.55, 0.55 * exp(-tf * 0.16));
    }
  }

  if (hit > 0.5) {
    vec3 pos = ro + rd * t;
    vec3 n = prismNorm(pos);
    vec3 ref = reflect(rd, n);
    float fres = 0.14 + 0.86 * pow(1.0 - max(dot(n, -rd), 0.0), 3.1);
    vec3 keyL = normalize(vec3(-0.75, 1.35, 1.15));
    vec3 rimL = normalize(vec3(1.15, 0.65, -0.65));
    float spec1 = pow(max(dot(ref, keyL), 0.0), 68.0);
    float spec2 = pow(max(dot(ref, rimL), 0.0), 28.0);
    float edgeGlow = pow(1.0 - abs(dot(n, -rd)), 2.1);
    float skySheen = smoothstep(-0.25, 0.85, ref.y);
    // Crisp beveled crystal edges where triangle face normals meet
    float bevel = smoothstep(0.42, 0.0, abs(abs(pos.x) * 0.866 + pos.y * 0.5 - 0.195)) * 0.18
                + smoothstep(0.035, 0.0, abs(pos.z) - 0.39) * 0.32;

    // Clear BK7 crown glass transmits background beams + adds studio reflection & dispersion rim
    vec3 glassTint = vec3(0.84, 0.93, 1.0);
    col = col * mix(vec3(0.94), glassTint, 0.50);
    col += (uLight > 0.5 ? vec3(0.10, 0.18, 0.28) : vec3(0.065, 0.115, 0.185)) * (0.45 + skySheen * 0.95);
    col += mix(vec3(0.24, 0.84, 1.0), vec3(1.0, 0.78, 0.30), clamp(n.x * 0.5 + 0.5, 0.0, 1.0))
         * (fres * 0.44 + edgeGlow * (0.22 + uHigh * 0.38) + bevel);
    col += vec3(1.0, 0.98, 0.95) * spec1 * 1.35 + vec3(0.42, 0.88, 1.0) * spec2 * 0.55;
  }

  col = col / (1.0 + col * 0.20);
  gl_FragColor = vec4(pow(max(col, 0.0), vec3(0.95)), 1.0);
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

  // 11. MOONLIT SPRUCE TREEHOUSE — Snowy pine canopy terrace over moonlit valley lake
  treehouse: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uCam.x * 0.9 + sin(uTime * 0.05) * 0.12;
  float pitch = clamp(uCam.y * 0.35, -0.25, 0.35);
  float hor = -0.02 + pitch;

  // Deep crisp moonlit sky gradient
  float skyT = clamp((uv.y - hor) * 1.65, 0.0001, 1.0);
  vec3 skyTop = vec3(0.02, 0.04, 0.11);
  vec3 skyHor = vec3(0.14, 0.25, 0.42);
  vec3 col = mix(skyHor, skyTop, pow(skyT, 0.72));

  // Luminous Harvest Full Moon + Silver Corona + Stars
  vec2 moonPos = vec2(-0.22 - yaw * 0.38, hor + 0.28);
  float md = length(uv - moonPos);
  col += vec3(0.86, 0.93, 1.0) * (1.0 - smoothstep(0.068, 0.082, md)) * 1.45;
  col += vec3(0.32, 0.54, 0.85) * exp(-md * 7.5) * 0.65;
  col += vec3(0.75, 0.88, 1.0) * starField(uv * 2.3 + vec2(yaw * 0.5, 0.0)) * smoothstep(hor + 0.08, hor + 0.44, uv.y);

  // Drifting Moonlight Wispy Clouds
  if (uv.y > hor + 0.03) {
    float cl = fbm(vec2((uv.x + yaw * 0.5) * 3.0 + uTime * 0.015, (uv.y - hor) * 5.0));
    col = mix(col, vec3(0.46, 0.60, 0.80), smoothstep(0.46, 0.82, cl) * 0.36 * smoothstep(hor + 0.03, hor + 0.25, uv.y));
  }

  // Far Snow-Capped Alpine Peaks
  float xW = uv.x + yaw * 0.45;
  float peakFar = hor + 0.07 + 0.14 * abs(sin(xW * 2.2 + 0.4)) + fbm(vec2(xW * 4.0, 1.2)) * 0.09;
  if (uv.y < peakFar && uv.y > hor) {
    float slopeShade = 0.5 + 0.5 * sin(xW * 16.0);
    float snowCap = smoothstep(peakFar - 0.055, peakFar - 0.01, uv.y);
    vec3 mCol = mix(vec3(0.07, 0.13, 0.22), vec3(0.62, 0.76, 0.94), snowCap * (0.65 + 0.35 * slopeShade));
    col = mix(mCol, skyHor, 0.28);
  }

  // Mid Spruce Pine Ridge Silhouettes (jagged coniferous tops + mist band)
  float treeJitter = 0.025 * abs(sin((xW * 38.0))) + 0.014 * sin(xW * 84.0);
  float peakMid = hor + 0.015 + 0.055 * cos(xW * 3.1 - 0.5) + treeJitter;
  if (uv.y < peakMid && uv.y > hor - 0.04) {
    col = mix(vec3(0.03, 0.09, 0.09), vec3(0.10, 0.20, 0.28), (1.0 - smoothstep(hor - 0.03, hor + 0.08, uv.y)) * 0.25);
  }

  // Shimmering Moonlit Valley Fjord Lake (below horizon)
  if (uv.y <= hor) {
    float depth = max(0.001, hor - uv.y);
    float rip = sin(uv.x * 28.0 + uTime * 2.1) * 0.008 + wave(clamp(uv.x * 0.5 + 0.5, 0.0, 1.0)) * 0.012;
    vec2 rUv = vec2(uv.x + rip, hor + depth + rip * 0.6);
    vec3 lakeCol = mix(vec3(0.03, 0.08, 0.15), vec3(0.12, 0.24, 0.40), 1.0 - smoothstep(0.0, 0.38, depth));
    // Shimmering vertical moon path column across rippled water
    float moonPath = exp(-abs(rUv.x - moonPos.x) * (10.0 + depth * 18.0));
    float sparkle = 0.5 + 0.5 * sin(uv.y * 120.0 - uTime * 3.5 + sin(uv.x * 40.0) * 3.0);
    lakeCol += vec3(0.75, 0.88, 1.0) * moonPath * (0.35 + 0.85 * sparkle);
    // Subtle cyan audio spectrum ripple band near shore
    float sFft = fft(clamp(uv.x * 0.45 + 0.5, 0.02, 0.98));
    lakeCol += vec3(0.24, 0.72, 0.92) * exp(-abs(depth - 0.14 - sFft * 0.06) * 55.0) * (0.35 + 0.65 * sFft);
    col = lakeCol;
  }

  // Foreground Spruce Silhouettes framing deck edges
  float treeWaveL = sin(uv.y * 42.0) * 0.038;
  float treeWaveR = sin(uv.y * 38.0 + 1.4) * 0.038;
  float spEdgeL = -0.62 - (uv.y + 0.25) * 0.34 + treeWaveL;
  float spEdgeR =  0.64 + (uv.y + 0.25) * 0.34 - treeWaveR;
  if (uv.x < spEdgeL && uv.y < 0.26) col = vec3(0.02, 0.055, 0.05);
  if (uv.x > spEdgeR && uv.y < 0.28) col = vec3(0.02, 0.055, 0.05);

  // Foreground Cozy Treehouse Cedar Gables, Balcony Rail, Corner Posts & Deck
  float lanternGlow = 0.85 + 0.55 * uBass + 0.2 * uMid;
  float roofLine = 0.43 - abs(uv.x) * 0.20;
  float eaveRoof = smoothstep(roofLine - 0.01, roofLine + 0.01, uv.y);
  float railTop = 1.0 - smoothstep(0.005, 0.016, abs(uv.y + 0.33));
  float postL = 1.0 - smoothstep(0.006, 0.020, abs(uv.x + 0.68));
  float postR = 1.0 - smoothstep(0.006, 0.020, abs(uv.x - 0.68));
  float deckFloor = 1.0 - smoothstep(-0.365, -0.35, uv.y);
  float woodMask = clamp(eaveRoof + railTop + postL + postR + deckFloor, 0.0, 1.0);
  float warmProx = exp(-length(uv - vec2(-0.54, 0.20)) * 2.0);
  vec3 cedar = vec3(0.09, 0.05, 0.028) + vec3(0.36, 0.18, 0.05) * warmProx * lanternGlow;
  col = mix(col, cedar, woodMask * 0.96);

  // Hanging Warm Amber Treehouse Lantern
  vec2 lanPos = vec2(-0.54, 0.21);
  float ld = length(uv - lanPos);
  col += vec3(1.0, 0.64, 0.22) * (0.008 / (ld * ld + 0.0025)) * lanternGlow * 0.42;
  col = mix(col, vec3(1.0, 0.90, 0.60), 1.0 - smoothstep(0.012, 0.026, ld));

  // Drifting Golden-Emerald Fireflies reactive to highs
  for (int f = 0; f < 10; f++) {
    float fi = float(f);
    vec2 fp = vec2(sin(fi * 2.1 + uTime * 0.45) * 0.62, cos(fi * 1.7 + uTime * 0.35) * 0.30 - 0.06);
    float fd = length(uv - fp);
    float tw = 0.5 + 0.5 * sin(uTime * 3.0 + fi * 4.0);
    col += mix(vec3(0.4, 1.0, 0.6), vec3(1.0, 0.78, 0.3), mod(fi, 2.0)) * (0.00038 / (fd * fd + 0.0005)) * tw * (0.5 + uHigh);
  }

  if (uLight > 0.5) col = mix(col, vec3(0.84, 0.91, 0.98), 0.12);
  col = col / (1.0 + col * 0.16);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  // 12. OCULUS GLASS VILLA — Cliffside modern mansion terrace, infinity pool & warm hearth
  mansion: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uCam.x * 1.0 + sin(uTime * 0.05) * 0.14;
  float pitch = clamp(uCam.y * 0.45 + 0.02, -0.3, 0.45);
  vec3 ro = vec3(0.0, 1.45, -3.2);
  vec3 rd = normalize(vec3(uv, 1.32));
  rd.yz *= rot2(pitch);
  rd.xz *= rot2(yaw);

  vec3 sunDir = normalize(vec3(0.45, 0.12, 0.88));
  float sDot = max(dot(rd, sunDir), 0.0);
  vec3 sky = mix(vec3(0.96, 0.48, 0.32), vec3(0.08, 0.11, 0.26), pow(clamp(rd.y * 1.8, 0.0, 1.0), 0.65));
  sky += vec3(1.0, 0.72, 0.38) * pow(sDot, 14.0) * 0.75;
  sky += starField(uv * 2.1) * smoothstep(0.18, 0.55, rd.y);
  vec3 col = sky;

  float hill = -0.02 + sin(rd.x * 4.5 + 0.4) * 0.045 + fbm(vec2(rd.x * 5.0, 2.0)) * 0.05;
  if (rd.y < hill && rd.y > -0.14) {
    col = mix(vec3(0.04, 0.04, 0.08), vec3(0.12, 0.10, 0.18), smoothstep(-0.14, hill, rd.y));
    float grid = hash(floor(vec2(rd.x * 160.0, rd.y * 220.0)));
    float cityGlow = step(0.84, grid) * (0.65 + 0.35 * sin(uTime * 2.5 + grid * 30.0));
    col += mix(vec3(1.0, 0.72, 0.32), vec3(0.32, 0.85, 1.0), mod(floor(grid * 20.0), 2.0)) * cityGlow * 0.75 * smoothstep(hill - 0.01, -0.09, rd.y);
  }

  if (rd.y < -0.005) {
    float pt = (ro.y - (-0.35)) / (-rd.y);
    vec3 p = ro + rd * pt;
    float rip = sin(p.x * 5.0 + uTime * 2.1) * sin(p.z * 5.0 - uTime * 1.6) * 0.015
              + wave(fract(p.x * 0.16)) * 0.022;
    vec3 pn = normalize(vec3(rip, 1.0, rip));
    if (p.z > 0.2 && abs(p.x) < 4.8 && p.z < 5.4) {
      vec3 refl = reflect(rd, pn);
      vec3 skyRef = mix(vec3(0.95, 0.50, 0.35), vec3(0.10, 0.14, 0.30), pow(clamp(refl.y * 1.6, 0.0001, 1.0), 0.7));
      float fres = 0.18 + 0.82 * pow(max(0.0001, 1.0 - max(dot(pn, -rd), 0.0)), 4.0);
      float caust = smoothstep(0.45, 0.9, sin(p.x * 6.0 + uTime) * cos(p.z * 6.0 - uTime * 1.2) * 0.5 + 0.5);
      vec3 pool = mix(vec3(0.04, 0.34, 0.46) + vec3(0.12, 0.72, 0.85) * caust * (0.35 + uMid * 0.6), skyRef, fres);
      float specFft = fft(clamp(abs(p.x) * 0.18, 0.02, 0.95));
      pool += vec3(0.25, 0.88, 1.0) * smoothstep(5.05, 5.38, p.z) * (0.45 + specFft * 1.1);
      col = pool;
    } else if (p.z <= 0.25 && abs(p.x) < 6.0) {
      vec2 tile = fract(p.xz * 1.2);
      float seam = 1.0 - smoothstep(0.0, 0.04, min(tile.x, tile.y));
      vec3 stone = mix(vec3(0.14, 0.12, 0.11), vec3(0.08, 0.07, 0.07), seam);
      float fireD = length(p.xz - vec2(-1.55, -0.75));
      float hearthPulse = 0.75 + 0.65 * uBass;
      stone += vec3(1.0, 0.45, 0.12) * exp(-fireD * 1.1) * 0.9 * hearthPulse;
      col = stone;
    } else {
      // Twilight distant bay water below cliff terrace reflecting city/sunset glow
      float baySpark = step(0.86, hash(floor(vec2(rd.x * 160.0, rd.y * 220.0)))) * (0.6 + 0.4 * sin(uTime * 2.5 + rd.x * 50.0));
      vec3 bay = mix(vec3(0.14, 0.11, 0.19), vec3(0.55, 0.32, 0.28), exp(rd.y * 6.0));
      col = bay + mix(vec3(1.0, 0.72, 0.32), vec3(0.32, 0.85, 1.0), mod(floor(rd.x * 40.0), 2.0)) * baySpark * 0.65 * exp(rd.y * 10.0);
    }
  }

  // Slender cantilevered architectural ceiling slab at top + crisp side mullions (center view completely clear)
  float ceilEdge = 0.36 - abs(uv.x) * 0.04;
  float roof = smoothstep(ceilEdge - 0.015, ceilEdge + 0.01, uv.y);
  float sideFraming = smoothstep(0.72, 0.75, abs(uv.x));
  col = mix(col, vec3(0.08, 0.075, 0.085), clamp(roof + sideFraming, 0.0, 1.0) * 0.94);
  float strip = exp(-abs(uv.y - ceilEdge) * 85.0) * step(abs(uv.x), 0.74);
  col += vec3(1.0, 0.72, 0.36) * strip * (0.75 + 0.55 * uMid);

  // Glowing Sunken Villa Patio Firepit Hearth (bottom-left terrace)
  vec2 fUv = (uv - vec2(-0.42, -0.26)) * vec2(1.0, 1.45);
  float fGlow = 0.008 / (dot(fUv, fUv) + 0.0035);
  col += vec3(1.0, 0.50, 0.14) * fGlow * (0.55 + uBass * 0.75);

  if (uLight > 0.5) col = mix(col, vec3(0.95, 0.92, 0.88), 0.14);
  col = col / (1.0 + col * 0.16);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  // 13. ORBITAL OBSERVATORY DECK — Geodesic cupola overlooking ringed exoplanet
  spacestation: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uCam.x * 0.9 + sin(uTime * 0.05) * 0.10;
  float pitch = clamp(uCam.y * 0.45, -0.32, 0.40);
  vec3 ro = vec3(0.0, 0.0, 0.0);
  vec3 rd = normalize(vec3(uv, 1.25));
  rd.yz *= rot2(pitch);
  rd.xz *= rot2(yaw);

  vec3 col = vec3(0.008, 0.012, 0.032);
  float neb = fbm(rd.xy * 2.6 + rd.yz * 1.3 + uTime * 0.01);
  col += mix(vec3(0.04, 0.14, 0.32), vec3(0.18, 0.08, 0.28), neb) * pow(max(0.001, neb), 1.5) * 0.95;
  col += vec3(0.80, 0.90, 1.0) * starField(uv * 2.8 + vec2(yaw, pitch));

  vec3 sunDir = normalize(vec3(-0.62, 0.42, 0.66));
  float sDot = max(dot(rd, sunDir), 0.0);
  col += vec3(1.0, 0.94, 0.80) * pow(max(0.0001, sDot), 85.0) * 1.9;
  col += vec3(0.32, 0.65, 1.0) * pow(max(0.0001, sDot), 10.0) * 0.38;

  // Dramatic Ringed Exoplanet Centered in Panoramic Cupola
  vec3 pCen = vec3(0.24, -0.45, 4.4);
  float pRad = 1.68;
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
      float light = max(dot(pn, sunDir), 0.04);
      float lat = fbm(vec2(pn.y * 6.0, atan(pn.z, pn.x) * 1.5 + uTime * 0.02));
      vec3 surf = mix(vec3(0.08, 0.28, 0.60), vec3(0.36, 0.72, 0.92), smoothstep(0.32, 0.75, lat));
      surf = mix(surf, vec3(0.96, 0.98, 1.0), smoothstep(0.60, 0.86, fbm(pn.xy * 5.0 - uTime * 0.03)) * 0.68);
      float rim = pow(max(0.0001, 1.0 - max(dot(pn, -rd), 0.0)), 3.2);
      vec3 atmo = vec3(0.26, 0.78, 1.0) * rim * (0.9 + uMid * 0.65);
      col = surf * (0.10 + light * 1.2) + atmo;
    }
  }

  vec3 ringN = normalize(vec3(-0.24, 0.84, 0.48));
  float denom = dot(rd, ringN);
  if (abs(denom) > 0.001) {
    float rt = dot(pCen - ro, ringN) / denom;
    if (rt > 0.0 && rt < planetT) {
      vec3 rp = ro + rd * rt - pCen;
      float rLen = length(rp);
      if (rLen > pRad * 1.22 && rLen < pRad * 2.25) {
        float bands = 0.55 + 0.45 * sin(rLen * 28.0 + fft(clamp((rLen - 2.0) * 0.45, 0.05, 0.95)) * 2.5);
        float gap = smoothstep(0.04, 0.09, abs(rLen - pRad * 1.72));
        float alpha = smoothstep(pRad * 1.22, pRad * 1.36, rLen) * (1.0 - smoothstep(pRad * 2.05, pRad * 2.25, rLen)) * gap;
        vec3 ringCol = mix(vec3(0.48, 0.70, 0.90), vec3(0.94, 0.86, 0.74), bands * 0.72);
        col = mix(col, ringCol, alpha * 0.78);
      }
    }
  }

  // Clean Geodesic Perimeter Cupola Struts (leaving planet vista clear)
  float outerArch = smoothstep(0.68, 0.71, length(uv * vec2(0.75, 1.0)));
  float cornerStrutL = 1.0 - smoothstep(0.008, 0.022, abs(uv.x + 0.46 - uv.y * 0.45));
  float cornerStrutR = 1.0 - smoothstep(0.008, 0.022, abs(uv.x - 0.46 + uv.y * 0.45));
  float deckConsole = 1.0 - smoothstep(-0.37, -0.35, uv.y);
  float frame = clamp(outerArch + max(cornerStrutL, cornerStrutR) * step(0.16, abs(uv.x)) + deckConsole, 0.0, 1.0);
  vec3 titanium = vec3(0.08, 0.10, 0.14) + vec3(0.18, 0.44, 0.68) * 0.25 * max(0.0, 0.5 - abs(uv.x));
  col = mix(col, titanium, frame * 0.95);

  float consoleGlow = exp(-abs(uv.y + 0.35) * 65.0) * step(abs(uv.x), 0.78);
  float specBar = fft(clamp(uv.x * 0.55 + 0.5, 0.02, 0.98));
  col += mix(vec3(0.10, 0.78, 1.0), vec3(0.55, 0.95, 1.0), specBar) * consoleGlow * (0.65 + specBar * 1.45);

  if (uLight > 0.5) col = mix(col, vec3(0.84, 0.91, 0.98), 0.10);
  col = col / (1.0 + col * 0.16);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  // 14. ALPINE HEARTH LODGE — Winter cabin cobblestone fireplace, charred logs & snowy peak twilight
  lodge: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * vec2(0.26, 0.14);

  vec3 sky = mix(vec3(0.28, 0.38, 0.58), vec3(0.05, 0.09, 0.22), smoothstep(-0.08, 0.52, p.y));
  float ridgeFar = 0.06 + ridged3(vec3(p.x * 2.4 + 1.2, 0.5, 0.0)) * 0.24;
  float ridgeNear = -0.05 + fbm(vec2(p.x * 3.8 + 4.1, 1.0)) * 0.16;
  vec3 snowPeak = mix(vec3(0.18, 0.25, 0.38), vec3(0.78, 0.87, 0.99), smoothstep(ridgeFar - 0.08, ridgeFar, p.y));
  vec3 col = p.y < ridgeFar ? snowPeak : sky;
  if (p.y < ridgeNear) {
    float pineZig = abs(sin(p.x * 46.0)) * 0.025 + abs(sin(p.x * 19.0)) * 0.022;
    col = mix(col, vec3(0.05, 0.12, 0.14), smoothstep(ridgeNear + pineZig, ridgeNear - 0.02, p.y));
  }

  for (int s = 0; s < 14; s++) {
    float fi = float(s);
    vec2 sp = vec2(fract(fi * 0.37 + sin(uTime * 0.4 + fi) * 0.05) * 1.4 - 0.7,
                   fract(fi * 0.29 - uTime * (0.09 + mod(fi, 3.0) * 0.03)) * 0.9 - 0.32);
    float sd = length(p - sp);
    col += vec3(0.90, 0.95, 1.0) * (1.0 - smoothstep(0.002, 0.011, sd)) * 0.78;
  }

  float inWinX = step(abs(uv.x), 0.62);
  float inWinY = step(-0.18, uv.y) * step(uv.y, 0.42);
  float outside = inWinX * inWinY;
  float mullion = (1.0 - smoothstep(0.004, 0.012, abs(uv.x))) + (1.0 - smoothstep(0.004, 0.012, abs(uv.y - 0.14)));
  vec3 pineWall = vec3(0.13, 0.07, 0.032) * (0.65 + 0.35 * sin(uv.y * 44.0 + sin(uv.x * 7.0)));
  if (outside < 0.5 || mullion > 0.2) {
    col = mix(col, pineWall, 0.96);
  } else {
    col += vec3(0.16, 0.08, 0.03) * 0.22;
  }

  // Timber Mantle Shelf + River-Stone Masonry Fireplace Framing Hearth Firebox
  float floorY = -0.16;
  float fireEnergy = 0.72 + 1.05 * uBass + 0.4 * fft(0.16);
  if (uv.y < floorY) {
    float hearthX = abs(uv.x);
    if (hearthX < 0.30) {
      float row = floor(uv.y * 22.0);
      vec2 brickUv = fract(vec2(uv.x * 8.5 + mod(row, 2.0) * 0.5, uv.y * 22.0)) - 0.5;
      float bevel = smoothstep(0.48, 0.34, max(abs(brickUv.x), abs(brickUv.y)));
      float stoneTone = fract(sin(dot(vec2(floor(uv.x * 8.5 + mod(row, 2.0) * 0.5), row), vec2(12.98, 78.23))) * 43758.5);
      vec3 stoneCol = mix(vec3(0.14, 0.12, 0.11), vec3(0.30, 0.25, 0.22), stoneTone) * (0.45 + 0.55 * bevel);
      float hearthGlow = exp(-length(uv - vec2(0.0, -0.33)) * 2.8) * fireEnergy;
      stoneCol += vec3(0.55, 0.24, 0.06) * hearthGlow * bevel;
      float archBox = length((uv - vec2(0.0, -0.36)) * vec2(1.0, 1.08));
      float firebox = 1.0 - smoothstep(0.155, 0.175, archBox);
      float rimTrim = (1.0 - smoothstep(0.005, 0.012, abs(archBox - 0.172))) * step(-0.46, uv.y);
      col = mix(stoneCol, vec3(0.03, 0.014, 0.010), firebox);
      col = mix(col, vec3(0.06, 0.055, 0.055), rimTrim * 0.9);
    } else {
      col = mix(vec3(0.08, 0.045, 0.025), col * 0.4, 0.35);
    }
  }
  float mantle = (1.0 - smoothstep(0.012, 0.020, abs(uv.y - floorY))) * step(abs(uv.x), 0.34);
  float mantleTop = (1.0 - smoothstep(0.002, 0.006, abs(uv.y - (floorY + 0.014)))) * step(abs(uv.x), 0.34);
  col = mix(col, vec3(0.24, 0.12, 0.055), mantle);
  col += vec3(0.32, 0.18, 0.08) * mantleTop * fireEnergy;

  // Charred Oak Firewood Logs, Glowing Ember Bed & Dancing Multi-Tongue Flame
  float emberBed = (1.0 - smoothstep(0.04, 0.13, length((uv - vec2(0.0, -0.41)) * vec2(0.85, 2.2))));
  col += vec3(1.0, 0.24, 0.02) * emberBed * (0.45 + 0.35 * sin(uTime * 5.0 + uv.x * 24.0)) * fireEnergy;
  float log1 = (1.0 - smoothstep(0.012, 0.018, abs(uv.y + 0.36 - uv.x * 0.28))) * step(abs(uv.x), 0.12);
  float log2 = (1.0 - smoothstep(0.012, 0.018, abs(uv.y + 0.36 + uv.x * 0.28))) * step(abs(uv.x), 0.12);
  vec2 fireP = uv - vec2(0.0, -0.35);
  float curl = sin(fireP.x * 16.0 - uTime * 7.0) * 0.028 + fbm(vec2(fireP.x * 9.0, fireP.y * 6.0 - uTime * 4.2)) * 0.095;
  float dy = clamp(fireP.y + 0.04, 0.0, 0.32);
  float flameW = max(0.02, (0.13 - dy * 0.42) * fireEnergy);
  float flameMask = exp(-pow(abs(fireP.x - curl * (dy * 3.0 + 0.2)) / flameW, 2.0)) * smoothstep(-0.04, 0.02, fireP.y) * (1.0 - smoothstep(0.15 * fireEnergy, 0.24 * fireEnergy, fireP.y));
  col = mix(col, vec3(0.05, 0.02, 0.01), clamp(log1 + log2, 0.0, 1.0));
  vec3 fireCol = mix(vec3(1.0, 0.26, 0.02), vec3(1.0, 0.88, 0.35), clamp(flameMask * 1.1, 0.0, 1.0));
  col += fireCol * flameMask * 1.55;

  // Floating Golden Hearth Sparks reactive to highs
  for (int e = 0; e < 6; e++) {
    float ei = float(e);
    vec2 ep = vec2(sin(ei * 2.4 + uTime * 2.5) * 0.07, -0.33 + fract(ei * 0.23 + uTime * 0.42) * 0.19);
    col += vec3(1.0, 0.65, 0.18) * (1.0 - smoothstep(0.002, 0.007, length(uv - ep))) * (0.6 + uHigh);
  }

  float hearthLight = exp(-length(uv - vec2(0.0, -0.26)) * 2.2) * fireEnergy;
  col += vec3(1.0, 0.45, 0.12) * hearthLight * 0.30;

  if (uLight > 0.5) col = mix(col, vec3(0.96, 0.90, 0.82), 0.14);
  col = col / (1.0 + col * 0.18);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  // 15. ZEN KOI SANCTUARY — Twilight Japanese cypress pavilion, torii gate, glowing lanterns & koi pond
  ryokan: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uCam.x * 0.75;
  float horizon = 0.06 + uCam.y * 0.22;

  vec3 sky = mix(vec3(0.32, 0.22, 0.40), vec3(0.03, 0.06, 0.16), smoothstep(horizon - 0.05, 0.55, uv.y));
  vec2 moonPos = vec2(0.32 - yaw * 0.4, horizon + 0.26);
  float md = length(uv - moonPos);
  sky += vec3(1.0, 0.92, 0.76) * (1.0 - smoothstep(0.072, 0.090, md));
  sky += vec3(0.85, 0.62, 0.48) * exp(-md * 7.5) * 0.40;
  sky += vec3(0.85, 0.90, 1.0) * starField(uv * 2.0 + vec2(yaw, 0.0)) * smoothstep(horizon + 0.12, 0.5, uv.y);

  float mtn = horizon + sin((uv.x + yaw * 0.4) * 3.8) * 0.045 + fbm(vec2((uv.x + yaw * 0.3) * 4.5, 3.0)) * 0.06;
  vec3 col = uv.y < mtn ? vec3(0.04, 0.06, 0.11) : sky;

  // Distant Shoreline Torii Gate Silhouette (left-center bay peninsula)
  vec2 tp = uv - vec2(-0.24 - yaw * 0.35, horizon + 0.035);
  float tPost = (1.0 - smoothstep(0.003, 0.006, abs(abs(tp.x) - 0.024))) * step(-0.035, tp.y) * step(tp.y, 0.032);
  float tTop = (1.0 - smoothstep(0.004, 0.008, abs(tp.y - 0.032 - pow(max(0.0001, abs(tp.x)), 1.5) * 0.8))) * step(abs(tp.x), 0.046);
  float tMid = (1.0 - smoothstep(0.003, 0.006, abs(tp.y - 0.016))) * step(abs(tp.x), 0.036);
  col = mix(col, vec3(0.05, 0.035, 0.055), clamp(tPost + tTop + tMid, 0.0, 1.0));

  if (uv.y < horizon) {
    float depth = horizon - uv.y;
    vec2 pUv = vec2(uv.x / (depth + 0.22), 0.18 / (depth + 0.05));
    float waveAmt = sin(pUv.x * 6.0 + pUv.y * 5.0 - uTime * 2.0) * 0.012;
    float koiRipple1 = sin(length(uv - vec2(-0.22, horizon - 0.24)) * 75.0 - uTime * 4.5) * exp(-length(uv - vec2(-0.22, horizon - 0.24)) * 6.0);
    float koiRipple2 = sin(length(uv - vec2(0.24, horizon - 0.30)) * 68.0 - uTime * 3.8) * exp(-length(uv - vec2(0.24, horizon - 0.30)) * 6.0);
    float rip = waveAmt + (koiRipple1 + koiRipple2) * (0.018 + 0.025 * uBass);
    float shimmer = sin(uv.y * 92.0 + sin(uv.x * 16.0) - uTime * 3.6) * (0.016 + 0.028 * depth);
    vec2 reflUv = vec2(uv.x + rip * 2.5 + shimmer, horizon + depth + rip * 0.9);
    vec3 skyRef = mix(vec3(0.26, 0.19, 0.32), vec3(0.04, 0.07, 0.18), smoothstep(horizon - 0.05, 0.55, reflUv.y));
    float mdR = length((reflUv - moonPos) * vec2(1.15, 0.68));
    float moonGlint = (1.0 - smoothstep(0.045, 0.105, mdR)) * (0.55 + 0.45 * sin(uv.y * 140.0 + uTime * 4.0));
    skyRef += vec3(1.0, 0.90, 0.72) * (moonGlint * 0.62 + exp(-mdR * 6.5) * 0.28);

    // Distinct Articulated Kohaku & Yamabuki Koi Carps Gliding Below Surface
    vec2 k1 = vec2(-0.20 + sin(uTime * 0.5) * 0.12, horizon - 0.23 + cos(uTime * 0.7) * 0.035);
    vec2 k1D = uv - k1;
    k1D.y += sin(k1D.x * 28.0 - uTime * 5.0) * 0.008 * smoothstep(-0.02, -0.09, k1D.x);
    float kd1 = length(k1D * vec2(0.95, 3.0));
    float kt1 = length((k1D + vec2(0.055, 0.0)) * vec2(1.4, 2.1));
    vec2 k2 = vec2(0.22 + cos(uTime * 0.45) * 0.10, horizon - 0.29 + sin(uTime * 0.65) * 0.035);
    vec2 k2D = uv - k2;
    k2D.y += sin(k2D.x * 28.0 + uTime * 4.5) * 0.007 * smoothstep(0.02, 0.09, k2D.x);
    float kd2 = length(k2D * vec2(0.95, 3.0));
    float specWave = fft(clamp(uv.x * 0.45 + 0.5, 0.02, 0.98));
    vec3 pondBase = vec3(0.02, 0.09, 0.14);
    float mK1 = 1.0 - smoothstep(0.022, 0.046, min(kd1, kt1));
    vec3 colK1 = mix(vec3(1.0, 0.36, 0.08), vec3(0.98, 0.95, 0.88), smoothstep(0.0, 0.028, sin(k1D.x * 65.0)));
    pondBase = mix(pondBase, colK1, mK1 * 0.88);
    float mK2 = 1.0 - smoothstep(0.020, 0.042, kd2);
    pondBase = mix(pondBase, vec3(1.0, 0.82, 0.24), mK2 * 0.85);
    pondBase += vec3(0.20, 0.85, 0.75) * exp(-abs(rip) * 45.0) * (0.12 + specWave * 0.45);
    col = mix(pondBase, skyRef, 0.42 + 0.32 * (1.0 - smoothstep(0.0, 0.5, depth)));
  }

  // Timber Ryokan Cypress Pavilion Columns, Roof Eave & Shoji Paper Lanterns with Lattice
  float lanGlow = 0.75 + 0.55 * uMid + 0.3 * uBass;
  float beam = 1.0 - smoothstep(0.005, 0.015, abs(uv.y - (horizon + 0.30)));
  float postL = 1.0 - smoothstep(0.008, 0.022, abs(uv.x + 0.62));
  float postR = 1.0 - smoothstep(0.008, 0.022, abs(uv.x - 0.62));
  float deckL = smoothstep(0.0, 0.012, horizon - 0.36 - uv.y);
  col = mix(col, vec3(0.07, 0.045, 0.03), clamp(beam + postL + postR + deckL, 0.0, 1.0) * 0.94);

  for (int l = 0; l < 2; l++) {
    vec2 lp = vec2(l == 0 ? -0.46 : 0.46, horizon + 0.17);
    vec2 q = (uv - lp) * vec2(1.15, 0.82);
    float d = length(q);
    col += vec3(1.0, 0.62, 0.22) * (0.007 / (d * d + 0.003)) * lanGlow * 0.36;
    float shojiMask = 1.0 - smoothstep(0.024, 0.038, d);
    float lattice = min(1.0 - smoothstep(0.002, 0.004, abs(q.x)), 1.0) + (1.0 - smoothstep(0.002, 0.004, abs(q.y)));
    vec3 lanFill = mix(vec3(1.0, 0.86, 0.52), vec3(0.28, 0.16, 0.08), clamp(lattice, 0.0, 1.0) * 0.65);
    col = mix(col, lanFill, shojiMask);
  }

  // Drifting Sakura Blossom Petals reactive to Highs
  for (int p = 0; p < 8; p++) {
    float pi = float(p);
    vec2 sp = vec2(fract(pi * 0.41 + uTime * 0.04) * 1.4 - 0.7, fract(pi * 0.63 - uTime * 0.07 + sin(uTime + pi) * 0.04) * 0.9 - 0.35);
    float sd = length((uv - sp) * vec2(1.0, 1.8));
    col = mix(col, vec3(1.0, 0.74, 0.84), (1.0 - smoothstep(0.004, 0.009, sd)) * (0.65 + uHigh * 0.35));
  }

  if (uLight > 0.5) col = mix(col, vec3(0.90, 0.88, 0.96), 0.14);
  col = col / (1.0 + col * 0.16);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  // 16. FRUTIGER ECO-DOME ATRIUM — Sunlit geodesic glass conservatory, emerald moss & azure sky-sea
  solardome: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uCam.x * 0.85 + sin(uTime * 0.08) * 0.12;
  float horizon = 0.02 + uCam.y * 0.22;

  vec3 sky = mix(vec3(0.62, 0.94, 1.0), vec3(0.02, 0.44, 0.86), pow(clamp((uv.y - horizon) * 1.4, 0.0001, 1.0), 0.65));
  if (uv.y > horizon) {
    vec2 cUv = vec2((uv.x + yaw * 0.4) / (uv.y - horizon + 0.25), 0.25 / (uv.y - horizon + 0.25)) + uTime * 0.02;
    float cl = fbm(cUv * 1.6);
    sky = mix(sky, vec3(1.0), smoothstep(0.46, 0.82, cl) * 0.68);
  }
  vec2 sunP = vec2(0.28 - yaw * 0.3, horizon + 0.34);
  sky += vec3(1.0, 0.98, 0.86) * exp(-length(uv - sunP) * 6.0) * 0.85;

  vec3 col = sky;
  float hill = horizon + 0.055 * sin((uv.x + yaw * 0.4) * 3.0 + 0.6) + 0.02 * cos((uv.x + yaw * 0.4) * 6.5);
  if (uv.y < hill && uv.y > horizon - 0.10) {
    vec3 grass = mix(vec3(0.18, 0.72, 0.24), vec3(0.56, 0.92, 0.28), smoothstep(horizon - 0.08, hill, uv.y));
    col = grass;
  } else if (uv.y <= horizon - 0.10) {
    float depth = (horizon - 0.10) - uv.y;
    float rip = sin(uv.x * 24.0 + uTime * 2.4) * 0.012 + wave(fract(uv.x * 0.4 + 0.5)) * 0.015;
    float caust = smoothstep(0.4, 0.95, sin(uv.x * 32.0 + uTime * 2.0) * cos(depth * 42.0 - uTime * 2.2) * 0.5 + 0.5);
    vec3 water = mix(vec3(0.02, 0.48, 0.74), vec3(0.25, 0.88, 0.96), 0.5 + 0.5 * sin(depth * 28.0 - uTime * 2.0));
    water += vec3(0.45, 0.96, 1.0) * caust * (0.14 + uMid * 0.25);
    float specWave = fft(clamp(uv.x * 0.48 + 0.5, 0.02, 0.98));
    water += vec3(0.75, 1.0, 0.92) * (1.0 - smoothstep(0.0, 0.06, abs(depth - 0.16 - specWave * 0.08))) * 0.55;
    col = mix(water, sky * 0.9, 0.36 + 0.22 * rip);
  }

  float archR = length(vec2(uv.x, uv.y - horizon) * vec2(0.85, 1.0));
  float domeRing = (1.0 - smoothstep(0.005, 0.016, abs(archR - 0.62))) + (1.0 - smoothstep(0.005, 0.014, abs(archR - 0.42)));
  float angDome = atan(uv.y - horizon, uv.x);
  float spoke = (1.0 - smoothstep(0.006, 0.016, abs(sin(angDome * 6.0)) * archR)) * smoothstep(0.42, 0.64, archR);
  col = mix(col, vec3(0.88, 0.97, 1.0), clamp(domeRing + spoke * 0.65, 0.0, 1.0) * 0.68);

  for (int b = 0; b < 6; b++) {
    float fi = float(b);
    vec2 bp = vec2(sin(fi * 1.9 + uTime * 0.35) * 0.52, cos(fi * 1.5 + uTime * 0.28) * 0.24 + horizon + 0.06);
    float br = 0.055 + mod(fi, 3.0) * 0.025 + fft(0.12 + fi * 0.14) * 0.028;
    float bd = length(uv - bp);
    if (bd < br) {
      float rim = pow(max(0.0001, bd / br), 2.2);
      vec3 bubble = mix(vec3(0.35, 0.92, 1.0), vec3(0.65, 1.0, 0.55), rim);
      col = mix(col, bubble, 0.32 + 0.48 * rim);
      float shine = 1.0 - smoothstep(br * 0.08, br * 0.32, length(uv - (bp + vec2(-br * 0.35, br * 0.35))));
      col += vec3(1.0) * shine * 0.72;
    }
  }

  col = col / (1.0 + col * 0.14);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  // 17. VAULT-TEC OVERLOOK & DUSK WASTES — Atomic blast cog gate over glowing desert mesa
  vaultatrium: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uCam.x * 0.85;
  float pitch = uCam.y * 0.25;
  float horizon = 0.02 + pitch;

  vec3 sky = mix(vec3(0.92, 0.52, 0.20), vec3(0.14, 0.16, 0.22), pow(clamp((uv.y - horizon) * 1.6, 0.0001, 1.0), 0.72));
  vec2 sunPos = vec2(0.05 - yaw * 0.3, horizon + 0.22);
  sky += vec3(1.0, 0.84, 0.48) * exp(-length(uv - sunPos) * 5.2) * 0.65;

  float mesaFar = horizon + floor((fbm(vec2((uv.x + yaw * 0.3) * 3.0, 1.5)) * 0.19) * 5.0) / 5.0;
  float mesaNear = horizon - 0.03 + sin((uv.x + yaw * 0.5) * 4.5) * 0.035;
  vec3 col = sky;
  if (uv.y < mesaFar) col = mix(vec3(0.20, 0.13, 0.10), vec3(0.34, 0.20, 0.12), smoothstep(horizon - 0.05, mesaFar, uv.y));
  if (uv.y < mesaNear) col = mix(vec3(0.08, 0.07, 0.065), vec3(0.15, 0.11, 0.085), smoothstep(-0.3, mesaNear, uv.y));

  float specFft = fft(clamp(uv.x * 0.48 + 0.5, 0.02, 0.98));
  float scanWave = exp(-abs(uv.y - (horizon - 0.08 - specFft * 0.12)) * 85.0);
  col += vec3(0.10, 1.0, 0.40) * scanWave * (0.45 + uMid * 0.9);

  vec2 gUv = uv - vec2(0.0, -0.02);
  float r = length(gUv);
  float ang = atan(gUv.y, gUv.x) + sin(uTime * 0.15) * 0.06;
  float tooth = smoothstep(0.35, 0.55, cos(ang * 8.0));
  float groove = 0.82 + 0.18 * sin(r * 42.0);
  vec3 vaultSteel = mix(vec3(0.14, 0.16, 0.18), vec3(0.10, 0.34, 0.62), smoothstep(0.55, 0.66, r)) * groove;
  if (r > 0.49 - tooth * 0.065) {
    col = mix(col, vaultSteel, 0.94);
    float yellowRim = 1.0 - smoothstep(0.004, 0.018, abs(r - (0.505 - tooth * 0.055)));
    col += vec3(0.98, 0.78, 0.16) * yellowRim * (0.55 + uBass * 0.65);
  }

  // Lower Vault Concrete & Grated Steel Overlook Catwalk Rail + Vertical Stanchions
  if (uv.y < -0.35) {
    float grate = 0.7 + 0.3 * sin(uv.x * 90.0) * sin(uv.y * 90.0);
    col = mix(col, vec3(0.09, 0.11, 0.13) * grate, 0.90);
  }
  float stanchion = (1.0 - smoothstep(0.003, 0.007, abs(fract(uv.x * 6.5 + 0.5) - 0.5) / 6.5)) * step(-0.36, uv.y) * step(uv.y, -0.31) * step(abs(uv.x), 0.44);
  float handRail = (1.0 - smoothstep(0.004, 0.012, abs(uv.y + 0.31))) * step(abs(uv.x), 0.46);
  col = mix(col, vec3(0.95, 0.75, 0.18), clamp(handRail + stanchion * 0.85, 0.0, 1.0) * 0.76);

  float beaconD = length(uv - vec2(-0.56, 0.24));
  float blink = 0.5 + 0.5 * sin(uTime * 3.2 + uBass * 4.0);
  col += vec3(1.0, 0.58, 0.12) * (0.006 / (beaconD * beaconD + 0.002)) * blink * 0.4;

  col *= 1.0 - 0.28 * dot(uv, uv);
  col = col / (1.0 + col * 0.16);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  // 18. WINDOWS VISTA DREAMSCENE — Flowing Aero Aurora light veils & liquid glass orbs
  vistadream: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 cam = uv + uCam * 0.22;
  float diag = cam.x * 0.65 + cam.y * 0.76;

  vec3 col = mix(vec3(0.015, 0.09, 0.22), vec3(0.04, 0.26, 0.46), clamp(cam.y * 0.8 + 0.5, 0.0, 1.0));
  col += vec3(0.85, 0.94, 1.0) * starField(cam * 1.9 + vec2(uTime * 0.02, 0.0)) * 0.42;

  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float freqBand = fft(0.06 + fi * 0.14);
    float ribY = sin(cam.x * (2.4 + fi * 0.4) - uTime * (0.45 + fi * 0.12) + diag * 1.8) * (0.14 + 0.12 * uBass);
    float d = abs(cam.y - (-0.12 + fi * 0.075 + ribY - freqBand * 0.14));
    float veil = exp(-d * (14.0 - fi * 1.5)) * (0.35 + 0.55 * freqBand + uMid * 0.35);
    vec3 ribCol = mix(vec3(0.06, 0.72, 0.95), vec3(0.18, 0.96, 0.65), mod(fi, 2.0));
    col += ribCol * veil;
  }

  for (int b = 0; b < 5; b++) {
    float bi = float(b);
    vec2 bp = vec2(sin(bi * 2.1 + uTime * 0.32) * 0.48, cos(bi * 1.7 + uTime * 0.26) * 0.26);
    float br = 0.045 + mod(bi, 3.0) * 0.022 + fft(0.1 + bi * 0.16) * 0.024;
    float bd = length(cam - bp);
    if (bd < br) {
      float rim = pow(max(0.0001, bd / br), 2.1);
      vec3 glass = mix(vec3(0.45, 0.94, 1.0), vec3(0.90, 1.0, 0.98), rim);
      col = mix(col, glass, 0.30 + 0.50 * rim);
      float glint = 1.0 - smoothstep(br * 0.06, br * 0.28, length(cam - (bp + vec2(-br * 0.34, br * 0.34))));
      col += vec3(1.0) * glint * 0.78;
    }
  }

  if (uLight > 0.5) col = mix(col, vec3(0.84, 0.95, 1.0), 0.22);
  col = col / (1.0 + col * 0.16);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  // 19. WINDOWS 8 METRO TILES 3D — Extruded flat perspective FFT live tiles receding to horizon
  win8metro: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float horizon = 0.12 + uCam.y * 0.18;
  vec3 sky = mix(vec3(0.04, 0.045, 0.06), vec3(0.01, 0.015, 0.02), clamp((uv.y - horizon) * 2.0, 0.0, 1.0));
  sky += vec3(0.0, 0.67, 0.66) * exp(-abs(uv.y - horizon) * 18.0) * (0.35 + uBass * 0.55);

  vec3 col = sky;
  if (uv.y < horizon - 0.005) {
    float dep = max(0.02, horizon - uv.y);
    float z = 0.28 / dep + uTime * 1.1;
    float gx = (uv.x + uCam.x * 0.5) / (dep + 0.16);
    vec2 cell = floor(vec2(gx * 2.2, z * 1.6));
    vec2 fracUv = fract(vec2(gx * 2.2, z * 1.6));
    float binIdx = clamp(abs(cell.x) * 0.085 + fract(cell.y * 0.17) * 0.25, 0.02, 0.96);
    float amp = fft(binIdx);

    float tilePick = mod(abs(cell.x * 3.0 + cell.y * 5.0), 5.0);
    vec3 tileCol = tilePick < 1.0 ? vec3(0.00, 0.67, 0.66)
      : tilePick < 2.0 ? vec3(0.11, 0.63, 0.89)
      : tilePick < 3.0 ? vec3(0.38, 0.66, 0.09)
      : tilePick < 4.0 ? vec3(0.85, 0.00, 0.45)
      : vec3(0.98, 0.41, 0.00);

    float gap = step(0.06, fracUv.x) * step(fracUv.x, 0.94) * step(0.06, fracUv.y) * step(fracUv.y, 0.94);
    float bevel = 0.72 + 0.32 * step(0.82, fracUv.y) + 0.25 * amp;
    float fog = exp(-dep * 2.4);
    col = mix(vec3(0.02, 0.025, 0.03), tileCol * bevel * (0.55 + amp * 0.95), gap);
    col = mix(sky, col, fog);
  }

  // Sharp Metro Top Live Horizon Trace
  float specTrace = fft(clamp(uv.x * 0.48 + 0.5, 0.02, 0.98));
  float lineH = exp(-abs(uv.y - (horizon + specTrace * 0.16)) * 90.0);
  col += vec3(0.00, 0.88, 0.96) * lineH * (0.55 + uMid);

  col = col / (1.0 + col * 0.15);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  // 20. MILKDROP MIRROR KALEIDOSCOPE — 8-fold polar mirror fractal bloom & neon tunnel
  kaleidoscope: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  uv += uCam * 0.16;
  float r = length(uv);
  float a = atan(uv.y, uv.x) + uTime * 0.22;

  float folds = 8.0;
  float sector = 3.14159265 / folds;
  a = mod(a, 2.0 * sector);
  a = abs(a - sector);

  vec2 p = vec2(cos(a), sin(a)) * r;
  p = rot2(sin(uTime * 0.4 + r * 3.0) * 0.6) * p;
  float z = 0.35 / max(0.035, r) - uTime * (1.4 + uBass * 1.2);
  float warp = fbm(vec2(p.x * 4.5, z * 0.7 + p.y * 4.5));
  float spec = fft(clamp(fract(r * 0.85), 0.02, 0.96));

  float rib1 = 1.0 - smoothstep(0.015, 0.08, abs(sin(z * 2.2 + warp * 4.0) * 0.45));
  float rib2 = 1.0 - smoothstep(0.01, 0.05, abs(sin(p.x * 14.0 + p.y * 14.0 - uTime * 2.5)));

  vec3 c1 = vec3(0.18, 0.92, 1.0) * (rib1 * (0.55 + spec * 1.1));
  vec3 c2 = vec3(0.98, 0.28, 0.68) * (rib2 * (0.45 + uMid * 0.9));
  vec3 c3 = vec3(1.0, 0.82, 0.28) * exp(-abs(r - (0.28 + uBass * 0.18)) * 18.0) * (0.5 + uHigh);
  vec3 col = (c1 + c2 + c3) * smoothstep(0.015, 0.12, r);
  col += vec3(0.04, 0.06, 0.14) * warp;

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  // 21. HYPERBOLIC SPECTRUM WORMHOLE — Flying 3D neon wave lattice vortex
  wormhole: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  uv += vec2(sin(uTime * 0.7), cos(uTime * 0.55)) * (0.06 + uBass * 0.06) + uCam * 0.2;
  float r = max(0.025, length(uv));
  float a = atan(uv.y, uv.x);

  float depth = 0.65 / r + uTime * (2.6 + uBass * 1.4);
  float angGrid = abs(fract((a / 6.283185) * 24.0 + sin(depth * 0.5) * 0.4) - 0.5);
  float zGrid = abs(fract(depth * 0.75) - 0.5);

  float spec = fft(clamp(abs(sin(a * 2.0 + depth * 0.2)), 0.02, 0.96));
  float waveOff = wave(clamp(fract(a / 6.283185), 0.0, 1.0)) * 0.18;

  float lineA = 1.0 - smoothstep(0.02, 0.09, angGrid);
  float lineZ = 1.0 - smoothstep(0.02, 0.09, abs(zGrid - waveOff * 0.35));

  vec3 neon1 = mix(vec3(0.05, 0.86, 1.0), vec3(0.98, 0.35, 0.75), 0.5 + 0.5 * sin(depth * 0.4));
  vec3 col = neon1 * (lineA * 0.55 + lineZ * (0.65 + spec * 1.1));
  col += vec3(1.0, 0.86, 0.42) * pow(max(0.0001, lineA * lineZ), 1.5) * (0.6 + uHigh);
  col *= smoothstep(0.02, 0.22, r);
  col += vec3(0.02, 0.03, 0.08);

  col = col / (1.0 + col * 0.20);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  // 22. JULIA ORBIT-TRAP FRACTAL — Complex plane smooth potential audio-morphing fractal
  julia: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 z = uv * (2.35 - uBass * 0.35) + uCam * 0.4;
  float t = uTime * 0.32;
  vec2 c = vec2(-0.745 + cos(t) * 0.065 + uBass * 0.03, 0.186 + sin(t * 1.3) * 0.055 + uMid * 0.03);

  float minTrap = 1e6;
  float smoothIt = 0.0;
  for (int i = 0; i < 36; i++) {
    z = vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + c;
    float d = dot(z, z);
    minTrap = min(minTrap, abs(z.x * z.y) + 0.04 * abs(length(z) - 0.85));
    if (d > 16.0) break;
    smoothIt += 1.0;
  }

  float spec = fft(clamp(fract(smoothIt * 0.06 + uTime * 0.1), 0.02, 0.96));
  float rim = exp(-minTrap * (7.5 - uHigh * 2.5));
  vec3 bodyCol = 0.5 + 0.5 * cos(smoothIt * 0.24 + vec3(0.0, 1.9, 3.8) + uMid * 1.4);
  vec3 col = bodyCol * clamp(smoothIt / 36.0, 0.0, 1.0) * (0.75 + spec * 0.85);
  col += vec3(0.45, 0.96, 1.0) * rim * (0.65 + uBass * 0.65);

  col = col / (1.0 + col * 0.18);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  // 23. ABYSSAL REEF OBSERVATORY — Deep-Ocean Acrylic Dome, Caustics & Bioluminescent Jellyfish
  abyssal: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 look = uv + uCam * 0.22;

  // Deep Ocean Bathyal Gradient
  float depthT = clamp(0.5 - look.y * 0.72, 0.0, 1.0);
  vec3 col = mix(vec3(0.02, 0.28, 0.44), vec3(0.008, 0.035, 0.085), depthT);

  // Volumetric Sunlit Caustic Rays cascading from surface
  float rays = 0.0;
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float rx = look.x - (fi - 2.5) * 0.28 + look.y * 0.22 + sin(uTime * 0.4 + fi) * 0.06;
    rays += exp(-rx * rx * 42.0) * smoothstep(-0.3, 0.55, look.y);
  }
  col += vec3(0.14, 0.76, 0.94) * rays * (0.28 + uMid * 0.32);

  // 6 Bioluminescent Jellyfish Silhouettes pulsing gracefully with Bass/High
  for (int j = 0; j < 6; j++) {
    float fj = float(j);
    vec2 jc = vec2(
      -0.65 + mod(fj * 0.37 + uTime * (0.02 + fj * 0.004), 1.3),
      -0.18 + sin(uTime * 0.65 + fj * 1.4) * 0.22 + mod(fj * 0.19, 0.4) - 0.15
    );
    float jR = 0.048 + mod(fj, 3.0) * 0.015;
    vec2 jd = look - jc;
    float pulse = sin(uTime * 2.2 + fj * 1.1) * (0.14 + uBass * 0.22);
    float bell = length(vec2(jd.x * (1.0 - pulse), jd.y * (1.35 + pulse)));
    if (jd.y > -0.005) {
      float rim = smoothstep(jR + 0.008, jR - 0.008, bell);
      col += mix(vec3(0.18, 0.92, 1.0), vec3(0.92, 0.38, 0.96), mod(fj, 2.0)) * rim * (0.42 + uHigh * 0.45);
    }
    // Hanging tentacles
    float tent = exp(-abs(jd.x - sin(jd.y * 28.0 + uTime * 2.5 + fj) * 0.012) * 140.0)
               * smoothstep(-jR * 2.2, 0.0, jd.y) * smoothstep(0.01, -0.01, jd.y);
    col += vec3(0.28, 0.95, 0.88) * tent * 0.55;
  }

  // Curved Structural Acrylic Observatory Dome Arch Ribs
  float arch1 = exp(-abs(length(uv - vec2(0.0, -0.58)) - 1.12) * 58.0);
  float arch2 = exp(-abs(abs(uv.x) - 0.48 - uv.y * 0.15) * 65.0) * smoothstep(-0.35, 0.5, uv.y);
  col = mix(col, vec3(0.04, 0.08, 0.12), clamp(arch1 * 0.85 + arch2 * 0.55, 0.0, 1.0));
  col += vec3(0.95, 0.68, 0.26) * arch1 * 0.45; // warm cove deck glow on inner arch

  // Bottom Harmonic Sanctuary Floor Wave Arc
  if (uv.y < -0.34) {
    float waveY = -0.40 + fft(clamp(uv.x * 0.5 + 0.5, 0.02, 0.96)) * 0.12;
    float glow = exp(-abs(uv.y - waveY) * 65.0);
    col += vec3(0.18, 0.94, 0.98) * glow * (0.65 + uBass * 0.5);
  }

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  // 25. RAINLIT LOFT CONSERVATORY — Cozy Penthouse Window Rain, City Skyline Bokeh & Hearth
  rainloft: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 look = uv + uCam * 0.25;

  // Midnight Indigo Penthouse Sky + Distant City Horizon Glow
  vec3 col = mix(vec3(0.018, 0.024, 0.055), vec3(0.075, 0.065, 0.16), smoothstep(0.45, -0.25, look.y));

  // Procedural Distant Illuminated Skyscraper Skyline & Street Bokeh
  float bX = floor(look.x * 16.0);
  float bSeed = fract(sin(bX * 127.1) * 43758.5453);
  float bH = -0.32 + bSeed * 0.46;
  if (look.y < bH && look.y > -0.42) {
    col = mix(col, vec3(0.03, 0.04, 0.08), 0.92);
    vec2 winCell = fract(vec2(look.x * 64.0, look.y * 56.0));
    float winRand = fract(sin(dot(floor(vec2(look.x * 64.0, look.y * 56.0)), vec2(12.98, 78.23))) * 43758.54);
    float winOn = step(0.68, winRand) * step(winCell.x, 0.65) * step(winCell.y, 0.58);
    vec3 wCol = mod(floor(winRand * 10.0), 2.0) < 0.5 ? vec3(1.0, 0.72, 0.34) : vec3(0.32, 0.84, 1.0);
    col += wCol * winOn * (0.45 + 0.35 * sin(uTime * 0.8 + winRand * 12.0));
  }

  // Animated Windowpane Rain Streaks & Condensation Bokeh Highlights
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float rx = -0.78 + fi * 0.22 + sin(fi * 3.1) * 0.04;
    float ry = mod(look.y + uTime * (0.28 + mod(fi, 3.0) * 0.09) + fi * 0.41, 1.1) - 0.55;
    float dDrop = length(vec2((look.x - rx) * 2.2, ry * 0.85));
    float bead = smoothstep(0.032, 0.008, dDrop);
    float trail = exp(-abs(look.x - rx) * 180.0) * smoothstep(0.22, 0.0, ry) * smoothstep(-0.01, 0.01, ry);
    col += vec3(0.55, 0.80, 1.0) * (bead * 0.36 + trail * 0.20);
  }

  // Cozy Left-Side Warm Amber Hearth Lamp Glow & Timber Mullions
  float hearth = exp(-length(uv - vec2(-0.74, -0.36)) * 2.4);
  col += vec3(1.0, 0.52, 0.16) * hearth * (0.42 + uBass * 0.25);

  float mullion = exp(-abs(uv.x) * 90.0) + exp(-abs(uv.x - 0.56) * 90.0) + exp(-abs(uv.x + 0.56) * 90.0);
  float sill = step(uv.y, -0.38);
  col = mix(col, vec3(0.055, 0.042, 0.036), clamp(mullion * 0.8 + sill * 0.94, 0.0, 1.0));

  // Standing Neon-Gold & Cyan Spectrum Light Sculpture on Window Sill
  if (uv.y > -0.38 && uv.y < -0.14 && abs(uv.x) < 0.46) {
    float su = (uv.x + 0.46) / 0.92;
    float barE = fft(clamp(floor(su * 32.0) / 32.0, 0.02, 0.96));
    float py = (uv.y + 0.38) / 0.22;
    if (py < barE * 0.95 && fract(su * 32.0) < 0.65) {
      col += mix(vec3(1.0, 0.68, 0.22), vec3(0.24, 0.88, 1.0), py) * 0.95;
    }
  }

  col = col / (1.0 + col * 0.20);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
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

  float wvY = -0.34 + wave(clamp(uv.x * 0.5 + 0.5, 0.02, 0.98)) * 0.09;
  float wGlow = exp(-abs(uv.y - wvY) * 58.0) * smoothstep(0.95, 0.25, abs(uv.x));
  col += vec3(0.32, 0.98, 0.78) * wGlow * (0.25 + uEnergy * 0.65);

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

  // 28. UKIYO-E OCEAN & MOUNT FUJI 3D — Layered Woodblock Waves, Snow-Capped Fuji & Sumi Foam
  hokusai3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 1.2, 0.42 + uCam.y * 0.35, 3.2);
  vec3 rd = normalize(vec3(uv.x, uv.y - 0.04, -1.55));
  rd.xz = rot2(uCam.x * 0.35) * rd.xz;
  rd.yz = rot2(uCam.y * 0.22) * rd.yz;

  // Edo parchment & bokashi indigo sky
  float skyU = clamp(uv.y * 1.2 + 0.35, 0.0, 1.0);
  vec3 col = mix(vec3(0.84, 0.77, 0.64), vec3(0.72, 0.68, 0.58), skyU);
  if (uLight < 0.5) {
    col = mix(vec3(0.88, 0.81, 0.67), vec3(0.42, 0.54, 0.68), smoothstep(0.08, 0.65, uv.y));
  }

  // Stylized Ukiyo-e Edo Sun & Billowing Banded Clouds
  vec2 sunP = vec2(0.46 - uCam.x * 0.2, 0.30);
  float sunD = length(uv - sunP);
  col = mix(col, vec3(0.85, 0.24, 0.16), smoothstep(0.095, 0.088, sunD) * 0.88);
  float cBand = fbm(vec2(uv.x * 2.8 + uTime * 0.04, uv.y * 6.5));
  float cloudMask = smoothstep(0.56, 0.61, cBand) * smoothstep(0.02, 0.28, uv.y);
  col = mix(col, vec3(0.96, 0.93, 0.85), cloudMask * 0.68);

  // Towering Concave Snow-Capped Mount Fuji Strictly Seated on Horizon (Zero Water Bleed!)
  if (rd.y >= -0.022) {
    float fx = uv.x + 0.18 - uCam.x * 0.25;
    float slope = 0.30 / (1.0 + pow(abs(fx) * 3.4, 1.38)) - 0.055;
    float fujiTop = 0.02 + slope;
    if (uv.y < fujiTop) {
      float snowLine = fujiTop - 0.075 - 0.018 * sin(fx * 42.0);
      vec3 fCol = uv.y > snowLine ? vec3(0.97, 0.94, 0.88) : vec3(0.18, 0.27, 0.42);
      if (abs(uv.y - fujiTop) < 0.0045) fCol = vec3(0.07, 0.09, 0.14);
      col = fCol;
    }
  }

  // Perspective 3D Sweeping Quantized Woodblock Swells & Sumi Keyblock Crest Lines
  if (rd.y < -0.02) {
    float tW = (-0.36 - ro.y) / rd.y;
    if (tW > 0.0 && tW < 28.0) {
      vec3 wp = ro + rd * tW;
      float sp = fft(clamp(abs(wp.x) * 0.12, 0.02, 0.96));
      float wv = wave(clamp(wp.x * 0.12 + 0.5, 0.02, 0.98));
      float s1 = sin(wp.z * 1.45 - uTime * 1.45 + sin(wp.x * 0.48) * 1.4) * (0.42 + uBass * 0.42);
      float s2 = cos(wp.z * 2.35 - uTime * 1.85 - wp.x * 0.55) * (0.24 + sp * 0.55) + wv * 0.15;
      float swell = s1 + s2;
      float foam = smoothstep(0.36, 0.58, swell);
      float band = floor(clamp(swell * 1.35 + 1.25, 0.0, 3.0)) / 3.0;
      vec3 prussian = vec3(0.07, 0.17, 0.34);
      vec3 cerulean = vec3(0.18, 0.39, 0.58);
      vec3 seaCol = mix(prussian, cerulean, band);
      seaCol = mix(seaCol, vec3(0.96, 0.93, 0.85), foam);
      float line = exp(-abs(swell - 0.36) * 38.0);
      seaCol = mix(seaCol, vec3(0.06, 0.08, 0.13), line * 0.78);
      float mistFade = exp(-tW * 0.050);
      col = mix(col, seaCol, mistFade);
    }
  }

  col -= (hash(floor(gl_FragCoord.xy * 0.5)) - 0.5) * 0.032;
  col = col / (1.0 + col * 0.16);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  // 29. HAWAIIAN WHALING WALL REEF 3D — Underwater Sanctuary, Sunlit Caustics & Seamless Humpback Whales
  wyland3d: COMMON_HEADER + `
float wylandWhaleMask(vec2 p, float t) {
  // Smooth continuous swim wave down spine from snout (+0.26) to tail fluke (-0.34)
  float tailPhase = smoothstep(0.06, -0.34, p.x);
  float wag = sin(t * 2.2 - p.x * 5.0) * 0.032 * tailPhase;
  float py = p.y - wag;

  // Tapered hydrofoil torso spanning x in [-0.26, +0.26]
  float tx = clamp((p.x + 0.26) / 0.52, 0.0, 1.0);
  float halfH = 0.066 * sin(pow(tx, 0.72) * 3.14159) + 0.011 * (1.0 - tx);
  float torsoD = abs(py) - halfH;
  float maskBody = smoothstep(0.008, -0.008, max(torsoD, abs(p.x) - 0.265));

  // Small dorsal ridge knuckle near x = -0.09
  float dorsal = smoothstep(0.022, -0.006, length(vec2((p.x + 0.09) * 1.4, py - halfH - 0.010)));

  // Attached Crescent Tail Fluke centered cleanly right at tail tip x = -0.265 (zero gap!)
  vec2 fp = vec2(p.x + 0.265, py);
  float fSpan = smoothstep(0.085, 0.0, abs(fp.y));
  float flukeX = -0.038 * (abs(fp.y) / 0.085);
  float flukeD = max(abs(fp.x - flukeX) - (0.018 * fSpan + 0.008), abs(fp.y) - 0.082);
  float maskFluke = smoothstep(0.008, -0.006, flukeD);

  // Gracefully swept Humpback pectoral wing starting under torso (x = +0.06, y = -0.02)
  vec2 wp = vec2(p.x - 0.05, p.y + 0.025);
  float wAng = wp.x * 0.78 + wp.y * 0.62;
  float wPerp = -wp.x * 0.62 + wp.y * 0.78;
  float wingT = clamp(-wAng / 0.17, 0.0, 1.0);
  float maskPec = smoothstep(0.008, -0.006, max(abs(wPerp) - 0.022 * sin(wingT * 3.14159), abs(wAng + 0.075) - 0.085));

  return clamp(max(max(maskBody, dorsal), max(maskFluke, maskPec)), 0.0, 1.0);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 1.2, 0.08 + uCam.y * 0.4, 2.6);
  vec3 rd = normalize(vec3(uv.x, uv.y, -1.5));
  rd.xz = rot2(uCam.x * 0.42) * rd.xz;
  rd.yz = rot2(uCam.y * 0.28) * rd.yz;

  // Tropical Hawaiian Water Column Depth Gradient
  float depthMix = smoothstep(0.55, -0.55, rd.y);
  vec3 col = mix(vec3(0.04, 0.48, 0.66), vec3(0.015, 0.09, 0.24), depthMix);

  // Overhead Snell's Window Sunlit Rippling Pacific Surface
  if (rd.y > 0.03) {
    float tSurf = (0.72 - ro.y) / rd.y;
    if (tSurf > 0.0 && tSurf < 16.0) {
      vec3 spP = ro + rd * tSurf;
      float rS = length(spP.xz);
      float wv = wave(clamp(rS * 0.20, 0.02, 0.98));
      float rip = fbm(spP.xz * 1.8 + vec2(uTime * 0.35, -uTime * 0.25)) + wv * 0.2;
      float snell = exp(-rS * (0.42 - uBass * 0.12)) * smoothstep(0.32, 0.72, rip + 0.18);
      col += mix(vec3(0.35, 0.92, 0.98), vec3(1.0, 0.96, 0.78), 0.5) * snell * (0.65 + uEnergy * 0.45);
    }
  }

  // Diagonal Golden-Aquamarine Volumetric Sunbeams
  float beam = pow(max(0.0, 0.5 + 0.5 * sin(uv.x * 6.4 - uv.y * 2.2 + uTime * 0.28)), 4.0);
  col += vec3(0.28, 0.88, 0.96) * beam * (0.14 + uBass * 0.22);

  // Sunlit Seafloor Caustic Light Webs
  if (rd.y < -0.04) {
    float tFloor = (-0.68 - ro.y) / rd.y;
    if (tFloor > 0.0 && tFloor < 18.0) {
      vec3 fp = ro + rd * tFloor;
      vec2 wWarp = vec2(fbm(fp.xz * 1.4 + uTime * 0.18), fbm(fp.xz * 1.4 - uTime * 0.14));
      float c1 = abs(sin((fp.x + wWarp.x * 1.8) * 3.2));
      float c2 = abs(cos((fp.z + wWarp.y * 1.8) * 3.2));
      float caus = exp(-min(c1, c2) * 18.0);
      float sp = fft(clamp(length(fp.xz) * 0.15, 0.02, 0.94));
      vec3 sandCol = vec3(0.02, 0.14, 0.22) + vec3(0.36, 0.95, 0.98) * caus * (0.28 + sp * 0.95);
      col = mix(col, sandCol, exp(-tFloor * 0.16));
    }
  }

  // Seamless Gliding Mother & Calf Humpback Whale Silhouettes
  vec2 wPos = vec2(uv.x - sin(uTime * 0.22) * 0.18, uv.y - 0.08 - cos(uTime * 0.35) * 0.03);
  float mWhale = wylandWhaleMask(wPos, uTime);
  vec2 cPos = (wPos - vec2(-0.18, -0.14)) * 1.65;
  float cWhale = wylandWhaleMask(cPos, uTime + 1.2);
  col = mix(col, vec3(0.015, 0.068, 0.175), clamp(mWhale + cWhale * 0.82, 0.0, 1.0) * 0.88);

  // Bioluminescent Whale-Song Halo Rings
  float songR = length(wPos);
  float ring = exp(-abs(fract(songR * 3.0 - uTime * 0.35) - 0.5) * 36.0) * exp(-songR * 2.2);
  col += vec3(0.45, 0.94, 1.0) * ring * (0.14 + uBass * 0.45);

  // Foreground Glowing Reef Current Spectrum Ribbon & Rising Micro-Bubbles
  float reefWave = -0.32 + fft(clamp(uv.x * 0.5 + 0.5, 0.02, 0.96)) * 0.14;
  col += vec3(0.38, 0.96, 0.92) * exp(-abs(uv.y - reefWave) * 55.0) * (0.28 + uEnergy * 0.55);

  for (int i = 0; i < 12; i++) {
    float fi = float(i);
    vec2 bp = vec2(sin(fi * 2.1 + uTime * 0.35) * 0.65, fract(fi * 0.41 + uTime * 0.08) * 1.1 - 0.55);
    col += vec3(0.75, 0.98, 1.0) * exp(-length(uv - bp) * 65.0) * (0.4 + uHigh * 0.5);
  }

  col = col / (1.0 + col * 0.20);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  carcockpit3d: COMMON_HEADER + `
float gaugeNeedle(vec2 p, float r, float ang, float val) {
  float a = atan(p.y, p.x);
  float d = length(p);
  float ring = exp(-abs(d - r) * 140.0);
  vec2 dir = vec2(cos(ang), sin(ang));
  float t = clamp(dot(p, dir), 0.0, r * 0.88);
  float needle = exp(-length(p - dir * t) * 155.0);
  return ring * 0.65 + needle * 1.4;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 cuv = vec2(uv.x, uv.y);

  float steer = uCam.x * 0.35 + sin(uTime * 0.42) * 0.16;
  vec3 ro = vec3(steer * 0.4, 0.48, uTime * (1.85 + uBass * 0.9));
  vec3 rd = normalize(vec3(uv.x + steer * 0.25, uv.y - uCam.y * 0.18 + 0.02, 1.15));

  // Night Wangan Expressway Sky & Distant Skyline Glow
  vec3 skyCol = mix(vec3(0.015, 0.024, 0.055), vec3(0.08, 0.035, 0.09), clamp(1.0 - max(rd.y, 0.0) * 2.5, 0.0, 1.0));
  vec3 col = skyCol;

  // Wet Reflective Highway Asphalt (y = 0)
  if (rd.y < -0.004) {
    float tRoad = -ro.y / rd.y;
    if (tRoad > 0.0 && tRoad < 42.0) {
      vec3 hp = ro + rd * tRoad;
      float bend = sin(hp.z * 0.11) * 0.85;
      float rx = hp.x - bend;
      float fog = exp(-tRoad * 0.095);

      // Coarse wet asphalt grain + specular wetness map
      float wet = smoothstep(0.32, 0.72, fbm(vec2(rx * 1.6, hp.z * 0.35)));
      vec3 roadCol = vec3(0.014, 0.018, 0.028) + vec3(0.015, 0.02, 0.032) * wet;

      // Center dashed yellow / white highway stripes
      float centerDash = step(0.45, fract(hp.z * 0.65)) * exp(-abs(rx) * 42.0);
      float edgeLines = exp(-abs(abs(rx) - 1.18) * 38.0);
      roadCol += vec3(1.0, 0.68, 0.18) * centerDash * 0.95;
      roadCol += vec3(0.75, 0.88, 1.0) * edgeLines * 0.75;

      // Overhead Sodium Vapor Amber & Cyan Tunnel Light Streaks reflecting down wet lanes
      float lampZ = fract(hp.z * 0.32) - 0.5;
      float streak = exp(-abs(lampZ) * 4.5) * (0.28 + wet * 0.85);
      vec3 sodium = vec3(1.0, 0.56, 0.14);
      vec3 cyanLed = vec3(0.18, 0.78, 1.0);
      float sideGlow = exp(-abs(abs(rx) - 0.82) * 3.8);
      roadCol += sodium * streak * sideGlow * (1.1 + uBass * 0.75);
      roadCol += cyanLed * streak * exp(-abs(rx) * 2.2) * (0.35 + uMid * 0.65);

      col = mix(skyCol, roadCol, fog);
    }
  }

  // Receding Curved Highway Tunnel / Overpass Overhead Gantries
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float gz = fract(ro.z * 0.16 + fi / 6.0);
    float dist = (1.0 - gz) * 6.2;
    if (dist > 0.18) {
      vec2 gp = rd.xy * dist - vec2(sin((ro.z + dist) * 0.11) * 0.14, 0.16);
      float arch = exp(-abs(length(vec2(gp.x * 0.68, max(gp.y, -0.1))) - 0.92) * 34.0);
      float fade = exp(-dist * 0.42);
      vec3 archCol = mix(vec3(1.0, 0.55, 0.16), vec3(0.25, 0.82, 1.0), mod(fi, 2.0));
      col += archCol * arch * fade * (0.55 + uEnergy * 0.7);
    }
  }

  // Subtle Glinting Night Rain Bokeh on Upper Windshield
  for (int d = 0; d < 10; d++) {
    float fd = float(d);
    vec2 rp = vec2(sin(fd * 3.1 + 0.4) * aspect * 0.44, 0.08 + fract(fd * 0.37 - uTime * 0.06) * 0.38);
    float drop = smoothstep(0.016, 0.004, length(uv - rp));
    col += mix(vec3(1.0, 0.68, 0.25), vec3(0.42, 0.88, 1.0), mod(fd, 2.0)) * drop * 0.28;
  }

  // Sculpted Lower-Third Dashboard Cowl + Twin Gauges + Live Double-DIN Spectrum Console
  float cowlY = -0.12 - 0.06 * smoothstep(0.0, 0.48, abs(uv.x + 0.25));
  float inDash = smoothstep(cowlY + 0.008, cowlY - 0.008, uv.y);
  if (inDash > 0.001) {
    vec3 dashMat = vec3(0.032, 0.036, 0.046) + vec3(0.015, 0.018, 0.024) * smoothstep(cowlY, cowlY - 0.12, uv.y);
    float cowlRim = exp(-abs(uv.y - cowlY) * 140.0);
    dashMat += vec3(0.14, 0.18, 0.24) * cowlRim;

    // Left Gauge Cluster Binnacle (Speedo + Tachometer driven by uBass & uMid)
    vec2 spPos = uv - vec2(-0.34, -0.29);
    vec2 tcPos = uv - vec2(-0.18, -0.29);
    float speedAng = -2.35 + (0.25 + uBass * 0.72) * 3.9;
    float tachAng  = -2.35 + (0.30 + uMid * 0.68) * 3.9;
    float g1 = gaugeNeedle(spPos, 0.062, speedAng, uBass);
    float g2 = gaugeNeedle(tcPos, 0.062, tachAng, uMid);
    dashMat += vec3(0.28, 0.92, 0.72) * g1 * 0.85;
    dashMat += vec3(1.0, 0.56, 0.18) * g2 * 0.90;

    // Center Double-DIN Sony XE-744 Glowing Spectrum Window
    vec2 dinP = uv - vec2(0.26, -0.30);
    float dinBox = step(abs(dinP.x), 0.18) * step(abs(dinP.y), 0.088);
    if (dinBox > 0.5) {
      dashMat = vec3(0.012, 0.018, 0.026);
      vec2 duv = vec2((dinP.x + 0.17) / 0.34, (dinP.y + 0.075) / 0.15);
      if (duv.x > 0.04 && duv.x < 0.96 && duv.y > 0.08 && duv.y < 0.92) {
        float colIdx = floor(duv.x * 14.0);
        float colCell = fract(duv.x * 14.0);
        float segCell = fract(duv.y * 10.0);
        float bVal = fft(clamp((colIdx + 0.5) / 14.0, 0.03, 0.94));
        float onBar = step(duv.y, bVal * 0.92) * step(0.18, colCell) * step(colCell, 0.82) * step(0.22, segCell);
        vec3 barCol = duv.y < 0.42 ? vec3(0.22, 0.52, 1.0) : (duv.y < 0.52 ? vec3(0.95, 0.98, 1.0) : vec3(1.0, 0.56, 0.15));
        dashMat += barCol * onBar * 1.25;
      }
      float dinRim = exp(-abs(max(abs(dinP.x) - 0.18, abs(dinP.y) - 0.088)) * 160.0);
      dashMat += vec3(0.28, 0.48, 0.68) * dinRim * 0.5;
    }

    col = mix(col, dashMat, inDash);
  }

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  carvideo3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float aspect = uRes.x / max(uRes.y, 1.0);

  float steer = uCam.x * 0.32 + sin(uTime * 0.36) * 0.14;
  vec3 ro = vec3(steer * 0.36, 0.52, uTime * (2.15 + uBass * 1.1));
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

  // Sculpted JDM Coupe Dashboard Cowl + Steering Wheel + Digital Cluster + Center 7" Video Deck
  float cowlY = -0.10 - 0.065 * smoothstep(0.0, 0.52, abs(uv.x + 0.18));
  float inDash = smoothstep(cowlY + 0.008, cowlY - 0.008, uv.y);
  if (inDash > 0.001) {
    vec3 dashMat = vec3(0.028, 0.032, 0.044) + vec3(0.015, 0.020, 0.028) * smoothstep(cowlY, cowlY - 0.12, uv.y);
    dashMat += vec3(0.16, 0.24, 0.34) * exp(-abs(uv.y - cowlY) * 145.0);
    // Subtle cyan/magenta screen glow spill across upper dash cowl
    dashMat += vec3(0.18, 0.52, 0.92) * exp(-length(uv - vec2(0.18, cowlY)) * 8.0) * (0.28 + uEnergy * 0.45);

    // Left Sports Steering Wheel Rim + Hub + Spokes
    vec2 swPos = uv - vec2(-0.34, -0.37);
    float swRing = exp(-abs(length(swPos) - 0.145) * 95.0);
    float swHub = smoothstep(0.036, 0.028, length(swPos));
    float spkH = step(abs(swPos.y + 0.005), 0.011) * step(length(swPos), 0.142);
    float spkV = step(abs(swPos.x), 0.011) * step(swPos.y, 0.0) * step(length(swPos), 0.142);
    dashMat = mix(dashMat, vec3(0.06, 0.075, 0.10), clamp(swRing + swHub + spkH * 0.8 + spkV * 0.8, 0.0, 1.0));
    dashMat += vec3(0.25, 0.85, 1.0) * exp(-abs(length(swPos) - 0.145) * 160.0) * 0.25;

    // Digital JDM Sweeping Bar-Graph RPM + Curved Boost Arc above wheel rim
    vec2 clP = uv - vec2(-0.34, -0.168);
    if (abs(clP.x) < 0.12 && abs(clP.y) < 0.036) {
      float tx = (clP.x + 0.12) / 0.24;
      float segOn = step(fract(tx * 16.0), 0.72) * step(tx, 0.20 + uBass * 0.76);
      vec3 tachC = tx > 0.76 ? vec3(1.0, 0.22, 0.35) : vec3(0.20, 0.92, 0.76);
      dashMat += tachC * segOn * 1.15;
    }
    vec2 bArc = uv - vec2(-0.18, -0.175);
    float bR = exp(-abs(length(bArc) - 0.032) * 150.0);
    dashMat += mix(vec3(0.2, 0.85, 1.0), vec3(1.0, 0.6, 0.15), uMid) * bR * 0.75;

    // Center Flip-Out 7-Inch Color Video Deck Screen (Neon Wave + 16-Band Spectrum + Wire Ring)
    vec2 tvP = uv - vec2(0.18, -0.27);
    if (abs(tvP.x) < 0.22 && abs(tvP.y) < 0.115) {
      dashMat = vec3(0.015, 0.022, 0.042);
      vec2 duv = vec2((tvP.x + 0.21) / 0.42, (tvP.y + 0.105) / 0.21);
      if (duv.x > 0.03 && duv.x < 0.97 && duv.y > 0.05 && duv.y < 0.95) {
        // 16-Band Rainbow Spectrum Floor
        float bIdx = floor(duv.x * 16.0);
        float bCell = fract(duv.x * 16.0);
        float fVal = fft(clamp((bIdx + 0.5) / 16.0, 0.04, 0.92));
        float barOn = step(duv.y, fVal * 0.78) * step(0.18, bCell) * step(bCell, 0.82);
        vec3 barCol = mix(vec3(0.20, 0.82, 1.0), vec3(1.0, 0.36, 0.72), bIdx / 15.0);
        dashMat += barCol * barOn * 1.1;

        // Animated Oscillating Audio Video Wave Crest above bars
        float waveY = 0.68 + sin(duv.x * 14.0 - uTime * 3.8) * (0.04 + uEnergy * 0.14);
        dashMat += vec3(0.95, 0.98, 1.0) * exp(-abs(duv.y - waveY) * 58.0) * (0.35 + uEnergy * 1.1);

        // Pulsing Holographic Core Ring
        float rc = length(vec2(duv.x - 0.5, (duv.y - 0.56) * 0.75)) - (0.14 + uBass * 0.08);
        dashMat += vec3(1.0, 0.78, 0.24) * exp(-abs(rc) * 85.0) * 0.85;
      }
      // Illuminated softkey micro-dots along bottom bezel
      float leds = exp(-abs(tvP.y + 0.112) * 260.0) * step(0.65, fract(tvP.x * 22.0)) * step(abs(tvP.x), 0.18);
      dashMat += vec3(0.35, 0.88, 1.0) * leds * 0.9;
      float tvRim = exp(-abs(max(abs(tvP.x) - 0.22, abs(tvP.y) - 0.115)) * 180.0);
      dashMat += vec3(0.28, 0.76, 1.0) * tvRim * 0.65;
    }
    col = mix(col, dashMat, inDash);
  }

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  carsunset3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float steer = uCam.x * 0.30 + sin(uTime * 0.32) * 0.12;
  vec3 ro = vec3(steer * 0.32, 0.46, uTime * (1.75 + uBass * 0.85));
  vec3 rd = normalize(vec3(uv.x + steer * 0.20, uv.y - uCam.y * 0.14 + 0.03, 1.15));

  // Warm Twilight California Sunset Gradient Sky
  float skyH = clamp(rd.y * 2.4, 0.0, 1.0);
  vec3 col = mix(vec3(0.95, 0.38, 0.24), mix(vec3(0.48, 0.12, 0.36), vec3(0.05, 0.04, 0.14), skyH), smoothstep(0.0, 0.55, skyH));

  // Outrun Striped Setting Sun over the Ocean Horizon
  vec2 sunP = vec2(rd.x + 0.22, rd.y - 0.10);
  float sunD = length(sunP);
  float sunMask = smoothstep(0.165, 0.155, sunD);
  float sunStripe = step(0.24, fract(sunP.y * 28.0 + 0.3)) + smoothstep(0.08, 0.14, sunP.y);
  vec3 sunCol = mix(vec3(1.0, 0.25, 0.48), vec3(1.0, 0.86, 0.32), clamp((sunP.y + 0.15) * 3.5, 0.0, 1.0));
  col = mix(col, sunCol, sunMask * clamp(sunStripe, 0.0, 1.0));
  col += vec3(1.0, 0.52, 0.22) * exp(-sunD * 6.5) * (0.35 + uBass * 0.3);

  // Shimmering Pacific Ocean (left of highway) & Wet Coastal Highway (right)
  if (rd.y < -0.002) {
    float tRoad = -ro.y / rd.y;
    if (tRoad > 0.0 && tRoad < 50.0) {
      vec3 hp = ro + rd * tRoad;
      float curve = sin(hp.z * 0.08) * 0.9;
      float rx = hp.x - curve;
      float fog = exp(-tRoad * 0.075);

      if (rx < -0.95) {
        // Golden Sunset Water Reflections
        float rip = fbm(vec2(rx * 1.4, hp.z * 0.6 + uTime * 0.8));
        vec3 sea = mix(vec3(0.06, 0.10, 0.24), vec3(0.98, 0.48, 0.25), smoothstep(0.55, 0.85, rip) * exp(-abs(rx + 2.2) * 0.38));
        col = mix(col, sea, fog);
      } else {
        vec3 roadCol = vec3(0.035, 0.025, 0.055);
        float center = step(0.45, fract(hp.z * 0.6)) * exp(-abs(rx - 0.15) * 40.0);
        float borderL = exp(-abs(rx + 0.92) * 36.0);
        float borderR = exp(-abs(rx - 1.15) * 36.0);
        roadCol += vec3(1.0, 0.72, 0.25) * center * 0.95;
        roadCol += vec3(1.0, 0.32, 0.62) * (borderL + borderR) * 0.85;
        // Sunset reflection strip on asphalt
        roadCol += vec3(1.0, 0.42, 0.28) * exp(-abs(rx - 0.0) * 1.8) * (0.14 + uBass * 0.18);
        col = mix(col, roadCol, fog);
      }
    }
  }

  // Passing Sunset Palm Tree Silhouettes along Roadside
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float pz = fract(ro.z * 0.16 + fi / 6.0);
    float dist = (1.0 - pz) * 6.5;
    if (dist > 0.22) {
      vec2 pUv = rd.xy * dist - vec2(sin((ro.z + dist) * 0.08) * 0.12 + 0.68, -0.02);
      float trunk = step(abs(pUv.x - pUv.y * pUv.y * 0.12), 0.016) * step(-0.22, pUv.y) * step(pUv.y, 0.26);
      vec2 crown = pUv - vec2(0.01, 0.26);
      float fronds = step(length(crown), 0.14) * step(0.25, cos(atan(crown.y, crown.x) * 6.0));
      float treeSil = clamp(trunk + fronds, 0.0, 1.0) * exp(-dist * 0.28);
      col = mix(col, vec3(0.04, 0.02, 0.06), treeSil * 0.92);
    }
  }

  // Open-Top Classic Convertible Dash Cowl + Twin Amber Gauges + Glowing Double-DIN Spectrum
  float cowlY = -0.11 - 0.055 * smoothstep(0.0, 0.45, abs(uv.x + 0.20));
  float inDash = smoothstep(cowlY + 0.008, cowlY - 0.008, uv.y);
  if (inDash > 0.001) {
    vec3 dCol = vec3(0.036, 0.028, 0.034) + vec3(0.024, 0.014, 0.012) * smoothstep(cowlY, cowlY - 0.12, uv.y);
    dCol += vec3(0.35, 0.22, 0.18) * exp(-abs(uv.y - cowlY) * 140.0);

    // Classic Nardi-style Open Steering Wheel Rim
    vec2 swP = uv - vec2(-0.34, -0.39);
    float swR = exp(-abs(length(swP) - 0.13) * 95.0);
    dCol = mix(dCol, vec3(0.18, 0.09, 0.04), clamp(swR, 0.0, 1.0));
    dCol += vec3(0.95, 0.58, 0.24) * exp(-abs(length(swP) - 0.13) * 165.0) * 0.22;

    // Warm Amber Twin Speedo / Tach Gauges
    vec2 gL = uv - vec2(-0.42, -0.18), gR = uv - vec2(-0.26, -0.18);
    dCol += vec3(1.0, 0.65, 0.20) * (exp(-abs(length(gL) - 0.044) * 145.0) + exp(-abs(length(gR) - 0.044) * 145.0)) * 0.85;

    // Center Retro Digital Double-DIN Sunset Spectrum Screen
    vec2 dP = uv - vec2(0.18, -0.27);
    if (abs(dP.x) < 0.20 && abs(dP.y) < 0.095) {
      dCol = vec3(0.015, 0.014, 0.024);
      vec2 duv = vec2((dP.x + 0.19) / 0.38, (dP.y + 0.085) / 0.17);
      if (duv.x > 0.04 && duv.x < 0.96 && duv.y > 0.06 && duv.y < 0.94) {
        float bIdx = floor(duv.x * 14.0);
        float bCell = fract(duv.x * 14.0);
        float val = fft(clamp((bIdx + 0.5) / 14.0, 0.04, 0.92));
        float barOn = step(duv.y, val * 0.88) * step(0.18, bCell) * step(bCell, 0.82) * step(0.22, fract(duv.y * 9.0));
        vec3 sCol = duv.y < 0.45 ? vec3(0.18, 0.85, 0.82) : vec3(1.0, 0.62, 0.22);
        dCol += sCol * barOn * 1.25;
      }
      dCol += vec3(1.0, 0.58, 0.24) * exp(-abs(max(abs(dP.x) - 0.20, abs(dP.y) - 0.095)) * 180.0) * 0.6;
    }
    col = mix(col, dCol, inDash);
  }
  col = col / (1.0 + col * 0.20);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  carcyber3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float roll = sin(uTime * 0.48) * 0.08 + uCam.x * 0.18;
  vec2 tr = uv * mat2(cos(roll), -sin(roll), sin(roll), cos(roll));
  float zFwd = uTime * (2.6 + uBass * 1.4);

  // High-Speed Hexagonal Neon Subway Tunnel
  vec3 col = vec3(0.010, 0.014, 0.032);
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float fz = fract(zFwd * 0.16 + fi / 8.0);
    float dist = (1.0 - fz) * 5.8 + 0.15;
    vec2 p = (tr - vec2(uCam.x * 0.12, uCam.y * 0.08)) * dist * 0.48;
    // Hexagonal SDF
    vec2 q = abs(p);
    float hex = max(q.x * 0.866025 + q.y * 0.5, q.y) - 0.55;
    float edge = exp(-abs(hex) * 42.0) * exp(-dist * 0.34);
    float bEnergy = fft(clamp(fi / 8.0, 0.05, 0.90));
    vec3 hCol = mix(vec3(0.15, 0.88, 1.0), vec3(0.76, 0.32, 1.0), fract(fi * 0.38));
    col += hCol * edge * (0.55 + bEnergy * 1.15);
  }

  // Glowing Tunnel Floor Reflection Track
  if (uv.y < -0.02) {
    float tFloor = 0.48 / max(-uv.y, 0.01);
    float trackX = uv.x * tFloor * 0.35;
    float lane = exp(-abs(abs(trackX) - 0.42) * 32.0) * exp(-tFloor * 0.15);
    float grid = step(0.65, fract(tFloor * 0.55 - zFwd)) * exp(-abs(trackX) * 12.0) * exp(-tFloor * 0.16);
    col += vec3(0.22, 0.88, 1.0) * (lane + grid * 0.8) * (0.45 + uBass * 0.65);
  }

  // Dark Titanium Hypercar Cockpit + Steering Yoke + Panoramic 12.3" OLED Display
  float cowlY = -0.10 - 0.04 * cos(uv.x * 3.4);
  float inDash = smoothstep(cowlY + 0.008, cowlY - 0.008, uv.y);
  if (inDash > 0.001) {
    vec3 hDash = vec3(0.022, 0.026, 0.036);
    hDash += vec3(0.22, 0.78, 1.0) * exp(-abs(uv.y - cowlY) * 165.0) * 0.55;

    // Aggressive Half-Cut Cyber Steering Yoke
    vec2 ykP = uv - vec2(-0.42, -0.35);
    float ykBot = exp(-abs(length(ykP) - 0.13) * 90.0) * step(ykP.y, 0.03);
    float ykBar = step(abs(ykP.y + 0.02), 0.014) * step(abs(ykP.x), 0.13);
    hDash = mix(hDash, vec3(0.06, 0.08, 0.12), clamp(ykBot + ykBar, 0.0, 1.0));
    hDash += vec3(0.22, 0.88, 1.0) * exp(-abs(ykP.y + 0.02) * 180.0) * step(abs(ykP.x), 0.13) * 0.35;

    // Center Wide Panoramic OLED Display (20-Band Holographic FFT + Circular Torque Rings + Horizon Wave)
    vec2 oP = uv - vec2(0.16, -0.25);
    if (abs(oP.x) < 0.30 && abs(oP.y) < 0.115) {
      hDash = vec3(0.010, 0.016, 0.030);
      vec2 ouv = vec2((oP.x + 0.29) / 0.58, (oP.y + 0.105) / 0.21);
      if (ouv.x > 0.03 && ouv.x < 0.97 && ouv.y > 0.06 && ouv.y < 0.94) {
        // Aspect-Corrected Circular Neon Orbital Gauges
        vec2 rL = (ouv - vec2(0.15, 0.54)) * vec2(2.76, 1.0);
        vec2 rR = (ouv - vec2(0.85, 0.54)) * vec2(2.76, 1.0);
        float ringL = exp(-abs(length(rL) - 0.30) * 32.0);
        float ringR = exp(-abs(length(rR) - 0.30) * 32.0);
        hDash += vec3(0.20, 0.90, 1.0) * ringL * (0.7 + uBass * 0.6);
        hDash += vec3(0.85, 0.35, 1.0) * ringR * (0.7 + uMid * 0.6);

        // Horizon Pulse Wave + Center 20-Band Holographic Spectrum
        if (ouv.x > 0.28 && ouv.x < 0.72) {
          float cx = (ouv.x - 0.28) / 0.44;
          float bIdx = floor(cx * 20.0);
          float bCell = fract(cx * 20.0);
          float fv = fft(clamp((bIdx + 0.5) / 20.0, 0.04, 0.92));
          float barOn = step(ouv.y, fv * 0.72) * step(0.2, bCell) * step(bCell, 0.8);
          vec3 bCol = mix(vec3(0.18, 0.88, 1.0), vec3(1.0, 0.42, 0.82), bIdx / 19.0);
          hDash += bCol * barOn * 1.25;
          float waveY = 0.78 + sin(cx * 10.0 - uTime * 4.2) * (0.04 + uEnergy * 0.12);
          hDash += vec3(0.88, 0.98, 1.0) * exp(-abs(ouv.y - waveY) * 48.0) * (0.35 + uEnergy * 0.95);
        }
      }
      hDash += vec3(0.25, 0.85, 1.0) * exp(-abs(max(abs(oP.x) - 0.30, abs(oP.y) - 0.115)) * 180.0) * 0.65;
    }
    col = mix(col, hDash, inDash);
  }
  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  carrain3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float steer = uCam.x * 0.28 + sin(uTime * 0.30) * 0.10;
  vec3 ro = vec3(steer * 0.30, 0.48, uTime * (2.0 + uBass * 0.95));
  vec3 rd = normalize(vec3(uv.x + steer * 0.18, uv.y - uCam.y * 0.14 + 0.02, 1.16));

  // Rainy Midnight German Autobahn Sky + Misty Highway Arches
  float skyG = clamp(rd.y * 2.6, 0.0, 1.0);
  vec3 col = mix(vec3(0.020, 0.036, 0.056), vec3(0.008, 0.012, 0.024), skyG);
  if (rd.y < -0.002) {
    float tR = -ro.y / rd.y;
    if (tR > 0.0 && tR < 42.0) {
      vec3 hp = ro + rd * tR;
      float bend = sin(hp.z * 0.08) * 0.90;
      float rx = hp.x - bend;
      float fog = exp(-tR * 0.095);
      float wet = smoothstep(0.24, 0.78, fbm(vec2(rx * 2.0, hp.z * 0.55)));
      vec3 rCol = vec3(0.012, 0.018, 0.028) + vec3(0.020, 0.040, 0.048) * wet;
      float dash = step(0.42, fract(hp.z * 0.60)) * exp(-abs(rx) * 44.0);
      rCol += vec3(0.95, 0.98, 1.0) * dash * 0.85;
      // Warm amber autobahn sodium lamp reflections + crimson tail lights ahead
      float lamp = exp(-abs(fract(hp.z * 0.22) - 0.5) * 4.5) * (0.35 + wet * 0.85);
      rCol += vec3(1.0, 0.56, 0.14) * lamp * exp(-abs(abs(rx) - 0.92) * 3.5) * (0.85 + uBass * 0.65);
      float tails = exp(-abs(abs(rx - 0.18) - 0.14) * 36.0) * exp(-abs(tR - 9.5) * 0.22);
      rCol += vec3(1.0, 0.14, 0.20) * tails * (0.9 + uEnergy * 0.85);
      col = mix(col, rCol, fog);
    }
  }

  // Autobahn Overhead Highway Lights & Emerald Matrix Sign Gantries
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

  // Windshield Raindrops, Glowing Streaks & Animated Twin Wipers
  float cowlY = -0.11 - 0.055 * smoothstep(0.0, 0.48, abs(uv.x + 0.18));
  if (uv.y > cowlY) {
    float sweep = -0.55 + (0.5 + 0.5 * sin(uTime * 1.65)) * 1.25;
    vec2 wp1 = uv - vec2(-0.34, cowlY - 0.06);
    vec2 wp2 = uv - vec2(0.14, cowlY - 0.06);
    float a1 = atan(wp1.x, wp1.y);
    float a2 = atan(wp2.x, wp2.y);
    float clear1 = smoothstep(0.05, 0.0, abs(a1 - sweep)) * step(length(wp1), 0.42);
    float clear2 = smoothstep(0.05, 0.0, abs(a2 - sweep)) * step(length(wp2), 0.42);
    float blade = max(
      exp(-abs(a1 - sweep) * 95.0) * step(length(wp1), 0.40) * step(0.05, length(wp1)),
      exp(-abs(a2 - sweep) * 95.0) * step(length(wp2), 0.40) * step(0.05, length(wp2))
    );
    // Organic jittered windshield raindrops & vertical streaks + highlighted wiper blades
    vec2 rGrid = vec2(uv.x * 22.0 + sin(uv.y * 4.0) * 0.35, uv.y * 12.0 + uTime * 3.4);
    vec2 cell = floor(rGrid);
    vec2 jit = (hash22(cell) - 0.5) * 0.56;
    vec2 f = fract(rGrid) - 0.5 - jit;
    float rnd = hash(cell);
    float drop = smoothstep(0.18, 0.04, length(f * vec2(1.45, 0.8))) * step(0.68, rnd);
    float trail = exp(-abs(f.x) * 16.0) * smoothstep(0.45, -0.45, f.y) * step(0.86, rnd);
    float wiperMask = 1.0 - 0.72 * max(clear1, clear2);
    vec3 dropTint = mix(vec3(1.0, 0.58, 0.18), vec3(0.32, 0.86, 1.0), fract(rnd * 13.7));
    col += dropTint * (drop * 0.48 + trail * 0.28) * wiperMask * (0.72 + uMid * 0.5);
    col = mix(col, vec3(0.05, 0.06, 0.08), clamp(blade * 1.4, 0.0, 1.0));
    col += vec3(0.28, 0.44, 0.56) * blade * 0.45;
  }

  // European Stitched-Leather Dash + Separated Wheel + Twin Amber Gauges + Vintage Amber Deck
  float inDash = smoothstep(cowlY + 0.008, cowlY - 0.008, uv.y);
  if (inDash > 0.001) {
    vec3 dCol = vec3(0.025, 0.024, 0.028) + vec3(0.022, 0.014, 0.008) * smoothstep(cowlY, cowlY - 0.14, uv.y);
    dCol += vec3(0.85, 0.44, 0.12) * exp(-abs(uv.y - cowlY) * 160.0) * 0.35;

    // Left Sports Steering Wheel Rim (well separated below gauges)
    vec2 swP = uv - vec2(-0.34, -0.40);
    float swR = exp(-abs(length(swP) - 0.125) * 95.0);
    float swSpk = step(abs(swP.y + 0.005), 0.011) * step(length(swP), 0.122);
    dCol = mix(dCol, vec3(0.07, 0.06, 0.06), clamp(swR + swSpk * 0.9, 0.0, 1.0));

    // Twin Classic Autobahn Amber Tach / Speedo Gauges cleanly above wheel rim
    vec2 gL = uv - vec2(-0.42, -0.18), gR = uv - vec2(-0.26, -0.18);
    float gRing = exp(-abs(length(gL) - 0.046) * 145.0) + exp(-abs(length(gR) - 0.046) * 145.0);
    dCol += vec3(1.0, 0.52, 0.10) * gRing * (0.8 + uBass * 0.5);

    // Center Retro Amber Spectrum + Live Waveform Analyzer Screen
    vec2 dP = uv - vec2(0.18, -0.25);
    if (abs(dP.x) < 0.22 && abs(dP.y) < 0.10) {
      dCol = vec3(0.016, 0.010, 0.006);
      vec2 duv = vec2((dP.x + 0.21) / 0.42, (dP.y + 0.09) / 0.18);
      if (duv.x > 0.03 && duv.x < 0.97 && duv.y > 0.05 && duv.y < 0.95) {
        float bIdx = floor(duv.x * 16.0);
        float bCell = fract(duv.x * 16.0);
        float fv = fft(clamp((bIdx + 0.5) / 16.0, 0.04, 0.92));
        float barOn = step(duv.y, fv * 0.68) * step(0.18, bCell) * step(bCell, 0.82) * step(0.22, fract(duv.y * 8.0));
        vec3 aCol = mix(vec3(1.0, 0.46, 0.08), vec3(1.0, 0.82, 0.35), duv.y);
        dCol += aCol * barOn * 1.25;
        float wv = 0.78 + wave(duv.x) * (0.08 + uEnergy * 0.12);
        dCol += vec3(1.0, 0.88, 0.62) * exp(-abs(duv.y - wv) * 48.0) * 0.85;
      }
      dCol += vec3(1.0, 0.50, 0.10) * exp(-abs(max(abs(dP.x) - 0.22, abs(dP.y) - 0.10)) * 180.0) * 0.65;
    }
    col = mix(col, dCol, inDash);
  }
  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  cararcade3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float steer = uCam.x * 0.32 + sin(uTime * 0.42) * 0.14;
  float speed = uTime * (3.6 + uBass * 1.8);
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

  // True 3D Perspective Coastal Highway + Ocean Waves + Sunset Sand
  if (rd.y < -0.002) {
    float tR = -ro.y / rd.y;
    if (tR > 0.0 && tR < 64.0) {
      vec3 hp = ro + rd * tR;
      float bend = sin(hp.z * 0.09) * 1.25;
      float rx = hp.x - bend;
      float fog = exp(-tR * 0.036);

      // Left: Shimmering Pacific Ocean Waves with Sun Specular Path
      float waveH = sin(hp.z * 1.4 + hp.x * 2.2 + uTime * 2.8) * 0.5 + 0.5;
      float sunRefl = exp(-abs(rx + 2.2 + sin(hp.z * 0.5) * 0.2) * 1.2) * (0.5 + waveH * 0.8);
      vec3 oceanCol = mix(vec3(0.02, 0.14, 0.30), vec3(0.06, 0.38, 0.58), waveH);
      oceanCol += vec3(1.0, 0.62, 0.32) * sunRefl * (0.85 + uBass * 0.6);

      // Right: Warm Twilight Coastal Dunes + Boardwalk Guardrail Shadow
      float sandTex = fbm(vec2(rx * 1.8, hp.z * 0.6));
      vec3 sandCol = mix(vec3(0.18, 0.11, 0.16), vec3(0.52, 0.28, 0.22), sandTex);

      vec3 offCol = rx < 0.0 ? oceanCol : sandCol;

      // Detailed Asphalt Road + Red/White Rumble Curbs + Dual Lane Dashes + Specular Sheen
      float roadMask = smoothstep(1.14, 1.09, abs(rx));
      float aspNoise = fbm(vec2(rx * 8.0, hp.z * 2.5)) * 0.04;
      vec3 roadCol = vec3(0.08, 0.08, 0.11) + aspNoise;
      // Wet sunset sheen down road center
      roadCol += vec3(0.95, 0.38, 0.45) * exp(-abs(rx + 0.18) * 1.6) * (0.14 + uEnergy * 0.18);

      float stripeZ = step(0.5, fract(hp.z * 0.65));
      float curb = step(0.95, abs(rx)) * step(abs(rx), 1.12);
      roadCol = mix(roadCol, stripeZ > 0.5 ? vec3(0.94, 0.16, 0.24) : vec3(0.96, 0.96, 0.98), curb);
      float laneL = exp(-abs(abs(rx) - 0.38) * 52.0) * step(0.45, fract(hp.z * 0.65));
      roadCol += vec3(1.0, 0.92, 0.72) * laneL;

      vec3 surf = mix(offCol, roadCol, roadMask);
      col = mix(col, surf, fog);
    }
  }

  // 3D Perspective Coastal Palm Trees & Highway Sodium Lamps Rushing Past
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float pz = fract(ro.z * 0.10 + fi / 6.0);
    float dist = (1.0 - pz) * 9.5 + 0.45;
    vec2 gp = rd.xy * dist - vec2(sin((ro.z + dist) * 0.09) * 0.16, 0.0);
    float fade = exp(-dist * 0.20);
    for (int side = -1; side <= 1; side += 2) {
      float fs = float(side);
      vec2 tp = gp - vec2(fs * 0.84, -0.02);
      // Curved Palm Trunk
      float trunkX = tp.x - sin(tp.y * 2.8 + fi) * 0.035 * step(0.0, tp.y);
      float trunk = exp(-abs(trunkX) * 85.0) * step(-0.25, tp.y) * step(tp.y, 0.46);
      // Palm Frond Canopy (7 radial fronds)
      vec2 crownP = tp - vec2(sin(0.46 * 2.8 + fi) * 0.035, 0.46);
      float cAng = atan(crownP.y, crownP.x);
      float cRad = length(crownP);
      float frond = smoothstep(0.24, 0.04, cRad) * smoothstep(0.15, 0.75, abs(cos(cAng * 3.5 + fi)));
      float palm = clamp(trunk + frond, 0.0, 1.0);
      col = mix(col, vec3(0.04, 0.03, 0.08), palm * fade * 0.92);

      // Glowing Highway Lamp Orb on Shoulder
      vec2 lp = gp - vec2(fs * 0.68, 0.24);
      float pole = exp(-abs(lp.x) * 110.0) * step(-0.25, gp.y) * step(gp.y, 0.24);
      float lamp = exp(-length(lp) * 28.0);
      col += vec3(0.12, 0.12, 0.18) * pole * fade;
      col += mix(vec3(1.0, 0.58, 0.22), vec3(0.22, 0.92, 1.0), mod(fi, 2.0)) * lamp * fade * (0.9 + uBass * 0.7);
    }
  }

  // Sculpted 3D-Shaded Suede/Carbon Rally Dashboard & Realistic Cockpit
  float cowlY = -0.10 - 0.048 * smoothstep(0.0, 0.48, abs(uv.x + 0.18));
  float inDash = smoothstep(cowlY + 0.008, cowlY - 0.008, uv.y);
  if (inDash > 0.001) {
    // Textured Carbon-Suede Dash Surface + Red Double-Stitching Seam
    float tex = fbm(uv * 38.0) * 0.012;
    vec3 aDash = vec3(0.032, 0.034, 0.046) + tex + vec3(0.025, 0.018, 0.035) * smoothstep(cowlY - 0.08, cowlY, uv.y);
    // Warm sunset rim reflection along top of binnacle
    aDash += vec3(1.0, 0.42, 0.56) * exp(-abs(uv.y - cowlY) * 150.0) * 0.45;
    // Red contrast stitching along cowl ridge
    float stitch = exp(-abs(uv.y - (cowlY - 0.014)) * 280.0) * step(0.45, fract(uv.x * 65.0));
    aDash += vec3(0.95, 0.22, 0.30) * stitch * 0.65;

    // Recessed Instrument Binnacle (Twin Analog Needle Gauges: RPM & Boost/Speed)
    vec2 gL = uv - vec2(-0.41, -0.205);
    vec2 gR = uv - vec2(-0.25, -0.205);
    for (int g = 0; g < 2; g++) {
      vec2 gp = g == 0 ? gL : gR;
      float gr = length(gp);
      if (gr < 0.068) {
        aDash = vec3(0.010, 0.014, 0.022);
        // Brushed aluminum bezel ring
        float bezel = exp(-abs(gr - 0.064) * 180.0);
        aDash += vec3(0.45, 0.52, 0.65) * bezel;
        // Tick marks around arc
        float ga = atan(gp.y, gp.x);
        float ticks = step(0.85, cos(ga * 14.0)) * step(0.044, gr) * step(gr, 0.056);
        aDash += vec3(0.25, 0.92, 0.72) * ticks * 0.85;
        // Glowing animated needle
        float val = g == 0 ? (0.25 + uBass * 0.72) : (0.20 + uEnergy * 0.75);
        float nAng = 2.4 - val * 3.8;
        vec2 nDir = vec2(cos(nAng), sin(nAng));
        float proj = clamp(dot(gp, nDir), 0.0, 0.054);
        float nDist = length(gp - nDir * proj);
        aDash += vec3(1.0, 0.24, 0.32) * exp(-nDist * 320.0) * 1.4;
        aDash += vec3(0.32, 0.36, 0.44) * smoothstep(0.012, 0.008, gr);
      }
    }

    // Center Recessed Brushed-Metal 16-Band Pioneer/Sony Spectrum & Waveform Head Unit
    vec2 eqP = uv - vec2(0.18, -0.245);
    if (abs(eqP.x) < 0.235 && abs(eqP.y) < 0.112) {
      // Machined bezel frame
      aDash = vec3(0.055, 0.060, 0.075);
      if (abs(eqP.x) < 0.220 && abs(eqP.y) < 0.098) {
        aDash = vec3(0.008, 0.012, 0.022);
        vec2 duv = vec2((eqP.x + 0.21) / 0.42, (eqP.y + 0.090) / 0.18);
        if (duv.x > 0.02 && duv.x < 0.98 && duv.y > 0.05 && duv.y < 0.95) {
          float bIdx = floor(duv.x * 16.0);
          float bCell = fract(duv.x * 16.0);
          float fv = fft(clamp((bIdx + 0.5) / 16.0, 0.04, 0.92));
          float barOn = step(duv.y, fv * 0.78) * step(0.16, bCell) * step(bCell, 0.84) * step(0.22, fract(duv.y * 12.0));
          vec3 rb = mix(vec3(0.15, 0.95, 0.68), mix(vec3(1.0, 0.82, 0.20), vec3(1.0, 0.22, 0.58), duv.y), duv.y);
          aDash += rb * barOn * 1.35;
          // Top oscilloscope trace inside screen
          float wv = 0.84 + wave(duv.x) * (0.04 + uEnergy * 0.10);
          aDash += vec3(0.75, 0.95, 1.0) * exp(-abs(duv.y - wv) * 65.0) * 0.95;
        }
        // Subtle diagonal glass glare
        aDash += vec3(0.18, 0.24, 0.34) * smoothstep(0.05, 0.0, abs(duv.x - duv.y * 0.6 - 0.15)) * 0.18;
      }
      aDash += vec3(0.28, 0.86, 1.0) * exp(-abs(max(abs(eqP.x) - 0.235, abs(eqP.y) - 0.112)) * 220.0) * 0.72;
    }

    // 3D-Shaded Deep-Dish Suede/Aluminum Rally Steering Wheel (Overlapping Lower Left)
    vec2 swP = uv - vec2(-0.33, -0.405);
    float swAng = atan(swP.y, swP.x);
    float swDist = length(swP);
    float rimD = abs(swDist - 0.138);
    if (rimD < 0.017) {
      float shade = sqrt(max(0.0, 1.0 - pow(rimD / 0.017, 2.0)));
      vec3 rimCol = vec3(0.07, 0.07, 0.09) + vec3(0.18, 0.16, 0.22) * shade;
      // Red 12-o'clock center marker stripe on wheel rim
      float topStripe = step(1.42, swAng) * step(swAng, 1.72);
      rimCol = mix(rimCol, vec3(0.96, 0.16, 0.24) * (0.55 + 0.45 * shade), topStripe);
      aDash = rimCol;
    }
    // Brushed Aluminum 3-Spokes & Center Horn Boss
    float spkH = step(abs(swP.y + 0.005), 0.013) * step(swDist, 0.130);
    float spkV = step(abs(swP.x), 0.013) * step(swP.y, 0.0) * step(swDist, 0.130);
    float hub = smoothstep(0.040, 0.035, swDist);
    float spkMask = clamp(spkH + spkV, 0.0, 1.0);
    aDash = mix(aDash, vec3(0.24, 0.27, 0.34) + vec3(0.12) * (1.0 - abs(swP.y) * 20.0), spkMask);
    aDash = mix(aDash, vec3(0.08, 0.09, 0.12), hub);
    aDash += vec3(0.95, 0.24, 0.36) * exp(-abs(swDist - 0.036) * 240.0);

    col = mix(col, aDash, inDash);
  }

  col = col / (1.0 + col * 0.20);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  icecavern3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uCam.x * 0.42 + sin(uTime * 0.16) * 0.10;
  float pitch = uCam.y * 0.22;
  vec3 ro = vec3(sin(uTime * 0.20) * 0.22, 0.16, uTime * (1.1 + uBass * 0.5));
  vec3 rd = normalize(vec3(uv.x, uv.y - pitch, 1.15));
  rd.xz = rot2(yaw * 0.35) * rd.xz;

  // Subglacial Bioluminescent Ice Vault & Mirror Meltwater
  bool isWater = rd.y < -0.02;
  vec3 rayRd = rd;
  float waterAtten = 1.0;
  vec3 col = mix(vec3(0.012, 0.055, 0.115), vec3(0.004, 0.012, 0.035), clamp(abs(rd.y) * 1.7, 0.0, 1.0));

  if (isWater) {
    float tW = (-0.42 - ro.y) / rd.y;
    vec3 wp = ro + rd * max(0.0, tW);
    float rip = sin(length(wp.xz - ro.xz) * 7.5 - uTime * 4.0) * (0.010 + uBass * 0.028);
    rayRd = normalize(vec3(rd.x + rip, abs(rd.y) + rip * 0.4, rd.z));
    waterAtten = 0.78;
    float caustic = exp(-abs(sin(length(wp.xz - vec2(ro.x, ro.z + 3.2)) * 4.8 - uTime * 3.0)) * 9.0) * exp(-tW * 0.14);
    col += vec3(0.18, 0.88, 1.0) * caustic * (0.28 + uBass * 0.65);
  }

  // True 3D Hexagonal Faceted Crystal Spires & Vaulted Glacial Arches
  for (int i = 0; i < 10; i++) {
    float fi = float(i);
    float fz = fract(ro.z * 0.14 + fi / 10.0);
    float dist = (1.0 - fz) * 8.0 + 0.4;
    vec2 p = rayRd.xy * dist;
    float band = fft(clamp(fi / 10.0, 0.04, 0.92));

    // Angled Hexagonal Crystal Columns on Left & Right Cavern Walls
    for (int side = -1; side <= 1; side += 2) {
      float fs = float(side);
      vec2 cp = p - vec2(fs * (0.78 + 0.14 * sin(fi * 2.1)), 0.12 - 0.10 * cos(fi * 1.4));
      cp = rot2(fs * (0.28 + 0.12 * sin(fi * 1.7))) * cp;
      // Sharp tapered hexagonal prism silhouette
      float tip = max(0.0, 0.75 - abs(cp.y));
      float hexW = 0.11 * clamp(tip * 2.5, 0.0, 1.0);
      float inHex = smoothstep(hexW + 0.015, hexW - 0.01, abs(cp.x)) * step(abs(cp.y), 0.75);
      float facet = 0.5 + 0.5 * sin(cp.x * 48.0 + cp.y * 8.0);
      float rim = exp(-abs(abs(cp.x) - hexW) * 55.0) * step(abs(cp.y), 0.75);
      vec3 cCol = mix(vec3(0.14, 0.84, 1.0), vec3(0.68, 0.34, 1.0), fract(fi * 0.37));
      float fade = exp(-dist * 0.24) * waterAtten;
      col += cCol * (inHex * (0.28 + facet * 0.55) + rim * 0.9) * (0.65 + band * 1.1) * fade;
    }

    // Overhead Icicle Stalactite Clusters
    vec2 sp = p - vec2(sin(fi * 3.1) * 0.38, 0.55);
    float stalW = 0.055 * clamp((0.45 + sp.y) * 2.2, 0.0, 1.0);
    float stal = smoothstep(stalW + 0.01, stalW - 0.005, abs(sp.x)) * step(-0.45, sp.y) * step(sp.y, 0.45);
    col += vec3(0.55, 0.92, 1.0) * stal * (0.45 + uHigh * 0.85) * exp(-dist * 0.25) * waterAtten;
  }

  // Floating Faceted Resonance Geode Octahedron in Center
  vec2 gUv = vec2(rayRd.x, rayRd.y - 0.08) * 1.2;
  vec2 rUv = rot2(uTime * 0.32) * gUv;
  float oct = abs(rUv.x) * 1.35 + abs(rUv.y) * 0.92;
  float inOct = smoothstep(0.14 + uBass * 0.03, 0.12 + uBass * 0.03, oct);
  float octFacet = 0.65 + 0.35 * sign(rUv.x * rUv.y);
  col = mix(col, mix(vec3(0.28, 0.92, 1.0), vec3(0.88, 0.58, 1.0), octFacet) * (0.9 + uEnergy * 0.6), inOct * waterAtten);
  col += vec3(0.32, 0.94, 1.0) * exp(-max(0.0, oct - 0.13) * 22.0) * (0.65 + uEnergy * 0.85) * waterAtten;

  col = col / (1.0 + col * 0.24);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.94)), 1.0);
}
`,

  dyson3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + uCam * 0.22;

  // Deep Space + Starfield + Nebula Glow
  vec3 col = vec3(0.006, 0.010, 0.024) + starField(p * 1.25) * 0.72;
  float r = length(p);
  float ang = atan(p.y, p.x);

  // Turbulent MHD Star Core + Coronal Flares
  float starR = 0.135 + uBass * 0.028;
  float starZ = 0.0;
  if (r < starR) {
    float nz = sqrt(max(0.001, 1.0 - dot(p / starR, p / starR)));
    starZ = nz * starR;
    vec3 sp = normalize(vec3(p / starR, nz));
    sp.xz = rot2(uTime * 0.25) * sp.xz;
    float gran = fbm3(sp * 4.5 + vec3(0.0, uTime * 0.35, 0.0));
    vec3 plasma = mix(vec3(0.96, 0.28, 0.04), vec3(1.0, 0.82, 0.24), smoothstep(0.22, 0.72, gran));
    plasma = mix(plasma, vec3(1.0, 0.98, 0.92), smoothstep(0.66, 0.96, gran + uEnergy * 0.25));
    col = plasma * 1.38;
  } else {
    float flareSpec = fft(clamp(abs(sin(ang * 4.0 - uTime * 0.3)), 0.03, 0.92));
    float corona = exp(-(r - starR) * (10.5 - uBass * 3.5 - flareSpec * 2.8));
    col += mix(vec3(1.0, 0.42, 0.10), vec3(1.0, 0.90, 0.45), corona) * corona * (0.98 + flareSpec * 0.85);
  }

  // 4 True 3D Depth-Sorted Megastructure Dyson Collector Rings
  for (int k = 0; k < 4; k++) {
    float fk = float(k);
    float tilt = 0.42 + fk * 0.22 + sin(uTime * 0.20 + fk) * 0.12;
    float rotA = fk * 0.78 + uTime * (0.12 + fk * 0.04) * (mod(fk, 2.0) == 0.0 ? 1.0 : -1.0);
    vec2 rp = rot2(rotA) * p;
    float zDepth = rp.y * sin(tilt);
    rp.y /= cos(tilt);
    float rr = length(rp);
    float targetR = 0.23 + fk * 0.088;
    float bandW = 0.015 + fk * 0.0025;
    float onRing = smoothstep(bandW, bandW * 0.35, abs(rr - targetR));
    if (onRing > 0.01) {
      // Proper 3D occlusion: rear half passes behind the star!
      bool occluded = (r < starR * 0.98 && zDepth < 0.0);
      if (!occluded) {
        float segA = atan(rp.y, rp.x);
        float tile = step(0.18, fract(segA * (16.0 + fk * 4.0) / 6.28318));
        float fv = fft(clamp((fk * 0.22) + fract(segA / 6.28318) * 0.22, 0.04, 0.92));
        vec3 metal = vec3(0.05, 0.07, 0.12) + vec3(0.16, 0.20, 0.28) * tile;
        vec3 emitter = mix(vec3(0.22, 0.88, 1.0), vec3(1.0, 0.68, 0.20), fk / 3.0) * step(0.55, fract(segA * 32.0 / 6.28318));
        vec3 ringCol = metal + emitter * (0.55 + fv * 1.65);
        col = mix(col, ringCol, onRing * 0.94);
      }
    }
  }

  // Energy-Harvesting Plasma Beams Arcing from Star Poles
  float beam = exp(-abs(p.x) * 42.0) * smoothstep(starR * 0.8, starR + 0.32, abs(p.y));
  col += vec3(0.35, 0.88, 1.0) * beam * (0.35 + uEnergy * 0.85);

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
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
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + vec2(uCam.x * 0.16, -uCam.y * 0.12);

  // Soaring Gothic Cathedral Nave Background + Perspective Stone Arches
  vec3 col = mix(vec3(0.065, 0.036, 0.022), vec3(0.012, 0.010, 0.018), clamp(length(p) * 1.15, 0.0, 1.0));
  for (int a = 0; a < 4; a++) {
    float fa = float(a);
    float sc = 0.52 + fa * 0.18;
    float archD = abs(length(vec2(p.x * 0.82, max(0.0, p.y - 0.05))) - sc);
    float pillar = exp(-abs(abs(p.x) - sc / 0.82) * 45.0) * step(p.y, 0.05);
    col += vec3(0.18, 0.12, 0.08) * (exp(-archD * 55.0) + pillar) * (0.45 - fa * 0.08);
  }

  // Backlit Stained-Glass Clerestory Rose Window
  vec2 roseP = p - vec2(0.0, 0.28);
  float roseR = length(roseP);
  float roseA = atan(roseP.y, roseP.x);
  if (roseR < 0.18) {
    float petal = 0.5 + 0.5 * cos(roseA * 12.0);
    float rSpec = fft(clamp(roseR * 4.5, 0.05, 0.9));
    vec3 glass = mix(vec3(0.18, 0.56, 1.0), vec3(0.98, 0.26, 0.42), petal);
    glass = mix(glass, vec3(1.0, 0.82, 0.28), smoothstep(0.0, 0.07, 0.07 - roseR));
    float lead = smoothstep(0.08, 0.22, abs(sin(roseA * 6.0))) * smoothstep(0.008, 0.016, abs(roseR - 0.11));
    col += glass * lead * (0.45 + rSpec * 1.15);
  }

  // 28 Symmetric Brushed-Tin & Burnished-Brass Baroque Organ Facade Pipes
  float caseW = 0.66;
  if (abs(p.x) < caseW && p.y > -0.32 && p.y < 0.34) {
    float normX = (p.x + caseW) / (2.0 * caseW);
    float idx = floor(normX * 28.0);
    float cell = fract(normX * 28.0);
    float sym = abs(idx - 13.5) / 13.5;
    float tower = 0.52 + 0.42 * abs(cos(sym * 3.14159 * 1.5));
    float pipeTop = -0.24 + tower * 0.50;
    float pipeBot = -0.28;
    float freqU = clamp(abs(idx - 13.5) / 14.0, 0.03, 0.94);
    float amp = fft(freqU);

    if (p.y > pipeBot && p.y < pipeTop && cell > 0.12 && cell < 0.88) {
      float cyl = sin(((cell - 0.12) / 0.76) * 3.14159);
      vec3 brass = mix(vec3(0.24, 0.17, 0.09), vec3(0.96, 0.82, 0.52), pow(cyl, 1.4));
      vec3 tin = mix(vec3(0.18, 0.20, 0.25), vec3(0.90, 0.94, 1.0), pow(cyl, 1.6));
      vec3 pipeCol = mix(brass, tin, mod(idx, 2.0) * 0.55);
      float mouthY = pipeBot + 0.06 + (1.0 - sym) * 0.025;
      float mouth = smoothstep(0.016, 0.004, abs(p.y - mouthY));
      pipeCol = mix(pipeCol, vec3(0.03, 0.02, 0.02), mouth * 0.88);
      pipeCol += vec3(1.0, 0.72, 0.28) * mouth * amp * 1.45;
      col = pipeCol;
    }
    if (p.y >= pipeTop && p.y < pipeTop + 0.18) {
      float plume = exp(-(p.y - pipeTop) * 18.0) * sin(cell * 3.14159);
      col += mix(vec3(1.0, 0.68, 0.22), vec3(0.38, 0.86, 1.0), freqU) * plume * amp * 1.35;
    }
  }

  // Polished Checkerboard Marble Cathedral Floor Reflecting Organ Glow
  if (p.y <= -0.28) {
    float depth = max(0.01, -0.28 - p.y);
    float z = 0.22 / depth;
    float fx = p.x / max(0.08, depth * 1.8);
    float tile = mod(floor(fx * 2.0) + floor(z * 2.0), 2.0);
    vec3 marble = mix(vec3(0.06, 0.045, 0.035), vec3(0.16, 0.13, 0.10), tile) * exp(-depth * 1.4);
    float reflGlow = exp(-abs(p.x) * 2.6) * exp(-depth * 3.5) * (0.45 + uEnergy * 0.75);
    marble += vec3(1.0, 0.72, 0.34) * reflGlow;
    float keys = step(abs(p.x), 0.24) * step(abs(p.y + 0.32), 0.018);
    float ivory = step(0.28, fract(p.x * 48.0));
    marble += vec3(0.95, 0.92, 0.84) * keys * ivory * (0.55 + uEnergy * 0.65);
    col = marble;
  }

  float beam = exp(-abs((p.x - p.y * 0.55) - 0.12) * 5.5) + exp(-abs((p.x - p.y * 0.55) + 0.22) * 6.5);
  col += vec3(1.0, 0.78, 0.42) * beam * (0.07 + uBass * 0.14);

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  skunkmach3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float bank = uCam.x * 0.32 + sin(uTime * 0.38) * 0.14;
  vec2 p = rot2(bank * 0.35) * (uv + vec2(uCam.x * 0.14, -uCam.y * 0.10));

  // Stratospheric Mesosphere Sky + Earth Curvature Horizon + Volumetric Cloud Deck
  float sy = clamp((p.y + 0.12) * 1.5, 0.0, 1.0);
  vec3 col = mix(vec3(0.04, 0.18, 0.46), vec3(0.008, 0.012, 0.036), sy);
  col += starField(p * 1.5) * smoothstep(0.25, 0.85, sy) * 0.85;

  // Curved Stratospheric Horizon & Twilight Cloud Sea Below
  float horY = -0.14 - p.x * p.x * 0.18;
  col += vec3(0.22, 0.65, 1.0) * exp(-abs(p.y - horY) * 28.0) * 0.75;
  if (p.y < horY) {
    float depth = max(0.01, horY - p.y);
    vec2 clP = vec2(p.x / depth * 0.45, 0.6 / depth + uTime * (2.4 + uBass * 1.4));
    float cl = fbm(clP * 1.5);
    col = mix(vec3(0.02, 0.06, 0.14), vec3(0.22, 0.45, 0.72), cl) * exp(-depth * 0.6);
  }

  // Sleek 3D Chase-Cam Skunk Works Twin-Tail Delta Interceptor (Center-Lower Foreground)
  vec2 jP = p - vec2(0.0, -0.06 + sin(uTime * 1.8) * 0.012);
  // Swept Delta Wing Silhouette
  float wingSpan = 0.42 * smoothstep(0.14, -0.10, jP.y);
  float inWing = step(abs(jP.x), wingSpan) * step(-0.10, jP.y) * step(jP.y, 0.14);
  // Twin Canted Vertical Tails
  float tails = step(abs(abs(jP.x) - 0.11 - max(0.0, jP.y + 0.02) * 0.4), 0.018) * step(-0.08, jP.y) * step(jP.y, 0.08);
  // Central Tapered Spine Fuselage
  float spineW = 0.052 * smoothstep(0.20, -0.04, jP.y);
  float spine = smoothstep(spineW, spineW * 0.78, abs(jP.x)) * step(-0.11, jP.y) * step(jP.y, 0.18);
  float jetMask = clamp(inWing + tails + spine, 0.0, 1.0);
  vec3 jetCol = vec3(0.04, 0.05, 0.08) + vec3(0.16, 0.24, 0.38) * smoothstep(0.0, 0.16, jP.y);
  float chine = exp(-abs(abs(jP.x) - wingSpan) * 140.0) * step(-0.10, jP.y) * step(jP.y, 0.14);
  jetCol += vec3(0.25, 0.72, 1.0) * chine * 0.45;
  col = mix(col, jetCol, jetMask);

  // Twin Glowing J58 Afterburner Cones + Audio-Pulsed Mach Shock Rings
  for (int e = -1; e <= 1; e += 2) {
    vec2 eP = jP - vec2(float(e) * 0.062, -0.10);
    float eR = length(eP * vec2(1.0, 0.45));
    float core = exp(-eR * (22.0 - uBass * 7.5));
    float diamond = exp(-abs(eR - (0.04 + 0.03 * fract(uTime * 3.0))) * 48.0) * step(eP.y, 0.02);
    col += mix(vec3(0.24, 0.85, 1.0), vec3(1.0, 0.82, 0.36), core) * core * (1.2 + uEnergy * 1.1);
    col += vec3(1.0, 0.96, 0.82) * diamond * (0.4 + uBass * 0.8);
  }

  // Prandtl-Glauert Vapor Shock Cone Halo Around Wings on Heavy Bass
  float shockCone = exp(-abs(abs(jP.x) - (0.28 + (0.08 - jP.y) * 0.85)) * 38.0) * step(-0.18, jP.y) * step(jP.y, 0.10);
  col += vec3(0.75, 0.92, 1.0) * shockCone * (0.15 + uBass * 0.65);

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  stealthhangar3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + vec2(uCam.x * 0.18, -uCam.y * 0.10);

  // Underground Groom Lake Skunk Works Hangar + Volumetric Overhead Light Shafts
  vec3 col = mix(vec3(0.015, 0.022, 0.034), vec3(0.006, 0.008, 0.014), clamp(length(p) * 1.1, 0.0, 1.0));
  for (int s = -2; s <= 2; s++) {
    float fs = float(s);
    float beam = exp(-abs(p.x - fs * 0.28 - p.y * 0.14) * 14.0) * smoothstep(-0.35, 0.45, p.y);
    col += vec3(0.18, 0.68, 0.92) * beam * (0.12 + uEnergy * 0.18);
  }

  // Wet Reflective Epoxy Hangar Floor
  float floorY = -0.18;
  if (p.y < floorY) {
    float depth = max(0.01, floorY - p.y);
    float grid = exp(-abs(fract(p.x / depth * 0.45) - 0.5) * 18.0) + exp(-abs(fract(0.35 / depth) - 0.5) * 18.0);
    col = vec3(0.014, 0.020, 0.030) + vec3(0.08, 0.28, 0.42) * grid * exp(-depth * 2.2) * 0.35;
  }

  // Suspended Faceted Stealth Prototype Silhouette in Center
  vec2 fP = p - vec2(0.0, -0.02);
  float fSpan = 0.48 * smoothstep(0.10, -0.06, fP.y);
  float inJet = step(abs(fP.x), fSpan) * step(-0.08, fP.y) * step(fP.y, 0.10);
  float facets = 0.5 + 0.5 * sign(fP.x) * cos(fP.x * 24.0 + fP.y * 18.0);
  col = mix(col, vec3(0.03, 0.04, 0.06) + vec3(0.06, 0.10, 0.15) * facets, inJet);

  // 24 Glowing Laser-Sheet Aerodynamic Wind-Tunnel Streamlines Flowing Over Airframe!
  for (int l = 0; l < 24; l++) {
    float fl = float(l);
    float u = fl / 23.0;
    float fv = fft(clamp(u, 0.04, 0.92));
    float yBase = -0.10 + u * 0.34;
    float arch = exp(-p.x * p.x * 16.0) * (0.06 + fv * 0.16);
    float streamY = yBase + arch + sin(p.x * 8.0 - uTime * 3.5 + fl) * 0.008 * fv;
    float line = exp(-abs(p.y - streamY) * 120.0);
    vec3 lCol = mix(vec3(0.14, 0.92, 0.85), vec3(0.28, 0.58, 1.0), u);
    col += lCol * line * (0.28 + fv * 1.15);
  }

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  tokyorain3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uCam.x * 0.28 + sin(uTime * 0.24) * 0.08;
  vec3 ro = vec3(yaw * 0.35, 0.56, uTime * (2.6 + uBass * 1.3));
  vec3 rd = normalize(vec3(uv.x + yaw * 0.16, uv.y - uCam.y * 0.14 + 0.02, 1.18));

  // Midnight Rain-Misted Tokyo Sky + Skyscraper Neon Haze
  vec3 col = mix(vec3(0.035, 0.020, 0.068), vec3(0.006, 0.008, 0.022), clamp(rd.y * 2.2, 0.0, 1.0));

  // Perspective Shuto Expressway Wet Asphalt + Neon Reflections
  if (rd.y < -0.002) {
    float tR = -ro.y / rd.y;
    if (tR > 0.0 && tR < 52.0) {
      vec3 hp = ro + rd * tR;
      float bend = sin(hp.z * 0.08) * 1.1;
      float rx = hp.x - bend;
      float fog = exp(-tR * 0.055);
      float wet = smoothstep(0.25, 0.78, fbm(vec2(rx * 2.4, hp.z * 0.7)));
      vec3 road = vec3(0.012, 0.016, 0.028) + vec3(0.018, 0.032, 0.055) * wet;
      float lane = step(0.45, fract(hp.z * 0.55)) * exp(-abs(rx) * 42.0);
      road += vec3(0.95, 0.98, 1.0) * lane * 0.85;
      // Reflected Crimson Tail-Light Ribbons & Cyan/Magenta Neon Towers
      float reflL = exp(-abs(rx + 0.65) * 3.2) * (0.4 + wet * 0.9);
      float reflR = exp(-abs(rx - 0.65) * 3.2) * (0.4 + wet * 0.9);
      road += vec3(0.14, 0.88, 1.0) * reflL * (0.6 + uMid * 0.7);
      road += vec3(1.0, 0.18, 0.56) * reflR * (0.6 + uBass * 0.7);
      col = mix(col, road, fog);
    }
  }

  // Towering Shinjuku Neon Skyscrapers + Audio-Reactive Holographic Billboards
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

  // Driving Diagonal Neon Rain Streaks
  vec2 rainUv = vec2(uv.x * 28.0 + uv.y * 4.5, uv.y * 10.0 + uTime * 5.2);
  vec2 rCell = floor(rainUv);
  vec2 rf = fract(rainUv) - 0.5;
  float rRnd = hash(rCell);
  float streak = exp(-abs(rf.x) * 24.0) * step(0.84, rRnd);
  col += vec3(0.42, 0.86, 1.0) * streak * (0.28 + uHigh * 0.45);

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  abyssal3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + vec2(uCam.x * 0.18, -uCam.y * 0.12);

  // Mariana Trench Pitch-Black Abyssal Water + Volumetric Submersible Floodlight
  float beam = exp(-abs(p.x - p.y * 0.25) * 4.2) * smoothstep(-0.4, 0.5, p.y);
  vec3 col = vec3(0.002, 0.008, 0.018) + vec3(0.04, 0.24, 0.36) * beam * (0.45 + uEnergy * 0.45);

  // Volcanic Hydrothermal Chimneys & Glowing Magma Fissures Along Trench Floor
  float floorY = -0.22 + 0.04 * sin(p.x * 5.5 + 1.2);
  if (p.y < floorY) {
    float magma = smoothstep(0.55, 0.85, fbm(vec2(p.x * 6.0, p.y * 8.0)));
    col = vec3(0.015, 0.018, 0.024) + vec3(1.0, 0.32, 0.06) * magma * (0.55 + uBass * 0.95);
  }

  // Bioluminescent Deep-Sea Jellyfish & Siphonophores Pulsing to Spectrum
  for (int j = 0; j < 8; j++) {
    float fj = float(j);
    float fv = fft(clamp(fj / 8.0, 0.04, 0.92));
    vec2 jp = vec2(sin(fj * 2.7 + uTime * 0.25) * 0.58, -0.05 + cos(fj * 1.9 + uTime * 0.35) * 0.28);
    vec2 d = p - jp;
    float bell = smoothstep(0.065 + fv * 0.025, 0.02, length(d * vec2(1.0, 1.5))) * step(0.0, d.y + 0.02);
    float tendril = exp(-abs(d.x - sin(d.y * 28.0 + uTime * 3.0) * 0.014) * 65.0) * step(-0.14, d.y) * step(d.y, 0.0);
    vec3 jCol = mix(vec3(0.14, 0.92, 0.88), vec3(0.68, 0.36, 1.0), mod(fj, 2.0));
    col += jCol * (bell * 0.85 + tendril * 0.55) * (0.45 + fv * 1.15);
  }

  // Expanding Sonar Ping Ring
  float pingR = fract(uTime * 0.28) * 0.85;
  float ping = exp(-abs(length(p) - pingR) * 48.0) * (1.0 - pingR);
  col += vec3(0.22, 0.92, 1.0) * ping * (0.45 + uBass * 0.65);

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  vectorcanyon3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uCam.x * 0.30 + sin(uTime * 0.26) * 0.08;
  vec3 ro = vec3(yaw * 0.32, 0.45, uTime * (2.4 + uBass * 1.2));
  vec3 rd = normalize(vec3(uv.x + yaw * 0.16, uv.y - uCam.y * 0.12 + 0.02, 1.18));

  vec3 col = mix(vec3(0.015, 0.024, 0.068), vec3(0.004, 0.006, 0.018), clamp(rd.y * 2.2, 0.0, 1.0));
  col += starField(rd.xy * 1.3) * smoothstep(0.1, 0.7, rd.y) * 0.65;

  // Perspective Tron Vector Laser Grid Floor & Flanking Canyon Walls
  if (rd.y < -0.002) {
    float tR = -ro.y / rd.y;
    if (tR > 0.0 && tR < 48.0) {
      vec3 hp = ro + rd * tR;
      float bend = sin(hp.z * 0.09) * 0.9;
      float rx = hp.x - bend;
      float fog = exp(-tR * 0.05);
      float gx = exp(-abs(fract(rx * 1.2) - 0.5) * 26.0);
      float gz = exp(-abs(fract(hp.z * 0.7) - 0.5) * 26.0);
      vec3 grid = vec3(0.14, 0.88, 1.0) * max(gx, gz) * (0.55 + uEnergy * 0.85);
      float centerBeam = exp(-abs(rx) * 14.0) * (0.45 + uBass * 0.85);
      grid += vec3(1.0, 0.42, 0.16) * centerBeam;
      col = mix(col, grid, fog);
    }
  }

  // Flanking Stepped Vector Canyon Mesa Cliffs
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float fz = fract(ro.z * 0.11 + fi / 8.0);
    float dist = (1.0 - fz) * 8.5 + 0.4;
    vec2 cp = rd.xy * dist - vec2(sin((ro.z + dist) * 0.09) * 0.14, 0.0);
    float fade = exp(-dist * 0.24);
    float fv = fft(clamp(fi / 8.0, 0.04, 0.92));
    for (int s = -1; s <= 1; s += 2) {
      float fs = float(s);
      float wallX = abs(cp.x - fs * (0.85 + 0.15 * sin(fi * 2.1)));
      float hWall = 0.28 + fv * 0.38;
      float inWall = step(wallX, 0.18) * step(-0.28, cp.y) * step(cp.y, hWall);
      float wire = exp(-abs(wallX - 0.18) * 65.0) + exp(-abs(cp.y - hWall) * 65.0);
      col = mix(col, vec3(0.01, 0.015, 0.035), inWall * fade * 0.9);
      col += mix(vec3(0.16, 0.88, 1.0), vec3(1.0, 0.52, 0.18), mod(fi, 2.0)) * wire * fade * (0.65 + fv);
    }
  }

  // Hovering Geometric Vector Octahedron Core
  vec2 cP = uv - vec2(uCam.x * 0.1, 0.12 - uCam.y * 0.08);
  vec2 rP = rot2(uTime * 0.45) * cP;
  float oct = abs(rP.x) + abs(rP.y);
  col += vec3(0.22, 0.94, 1.0) * exp(-abs(oct - (0.12 + uBass * 0.04)) * 42.0) * (0.85 + uEnergy);

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  orbitalcupola3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + vec2(uCam.x * 0.16, -uCam.y * 0.10);

  // Deep Orbital Starfield
  vec3 col = vec3(0.004, 0.007, 0.018) + starField(p * 1.5) * 0.85;

  // Curved Planetary Limb Below (Night Earth + City Lights + Emerald/Violet Aurora Oval)
  vec2 eCenter = vec2(0.0, -1.08);
  float eDist = length(p - eCenter);
  float eRad = 1.02;
  if (eDist < eRad) {
    vec2 ep = (p - eCenter) / eRad;
    float tex = fbm(ep * 5.2 + vec2(uTime * 0.025, 0.0));
    vec3 ocean = mix(vec3(0.008, 0.022, 0.055), vec3(0.02, 0.08, 0.16), smoothstep(0.35, 0.72, tex));
    // Glowing golden orbital city-light clusters on continents
    float cities = step(0.66, tex) * step(0.76, hash(floor(ep * 95.0)));
    ocean += vec3(1.0, 0.78, 0.36) * cities * (0.65 + uMid * 0.65);
    col = ocean;
  }
  // Atmospheric Airglow & Polar Aurora Ribbon Along Horizon Limb
  float limb = exp(-abs(eDist - eRad) * 28.0);
  col += vec3(0.18, 0.68, 1.0) * limb * (0.85 + uEnergy * 0.45);
  float aur = exp(-abs(eDist - (eRad + 0.045 + sin(p.x * 6.0 + uTime * 0.6) * 0.018)) * 34.0);
  float aurSpec = fft(clamp(abs(p.x) * 0.85, 0.04, 0.92));
  col += mix(vec3(0.16, 0.94, 0.62), vec3(0.62, 0.34, 1.0), clamp(p.x + 0.5, 0.0, 1.0)) * aur * (0.45 + aurSpec * 1.2);

  // ISS 7-Pane Trapezoidal Cupola Window Structural Ribs Framing Viewport
  float r = length(uv);
  float ang = atan(uv.y, uv.x);
  float outerRing = smoothstep(0.56, 0.62, r);
  float innerRing = exp(-abs(r - 0.24) * 55.0);
  float spokes = exp(-abs(sin(ang * 3.5)) * 28.0) * step(0.24, r);
  float frame = clamp(outerRing + innerRing + spokes, 0.0, 1.0);
  col = mix(col, vec3(0.025, 0.030, 0.042), frame * 0.92);
  col += vec3(0.24, 0.68, 0.92) * exp(-abs(r - 0.56) * 90.0) * 0.45;

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  trench3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + vec2(uCam.x * 0.14, -uCam.y * 0.10);
  vec3 col = vec3(0.002, 0.006, 0.014);

  // Abyssal trench walls
  float wallL = smoothstep(-0.28, -0.58, p.x + 0.06 * sin(p.y * 5.0));
  float wallR = smoothstep(0.28, 0.58, p.x - 0.06 * cos(p.y * 4.5));
  col += vec3(0.015, 0.032, 0.055) * (wallL + wallR);

  // Hydrothermal vent plumes
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float fv = fft(0.08 + fi * 0.16);
    vec2 vp = vec2(-0.32 + fi * 0.16, -0.36);
    float plume = exp(-length((p - vp) * vec2(4.5, 1.4)) * (3.8 - fv * 1.4));
    col += mix(vec3(0.04, 0.45, 0.55), vec3(0.95, 0.35, 0.08), fv) * plume * (0.45 + uBass * 0.8);
  }

  // Bioluminescent siphonophores
  for (int j = 0; j < 10; j++) {
    float fj = float(j);
    float fv = fft(clamp(fj / 10.0, 0.05, 0.9));
    vec2 sp = vec2(sin(fj * 2.1 + uTime * 0.28) * 0.36, -0.22 + fract(fj * 0.37 + uTime * 0.05) * 0.68);
    float glow = exp(-length(p - sp) * (24.0 - fv * 8.0));
    vec3 sCol = mix(vec3(0.12, 0.95, 0.88), vec3(0.55, 0.35, 1.0), mod(fj, 2.0));
    col += sCol * glow * (0.45 + fv * 1.15);
  }

  col = col / (1.0 + col * 0.2);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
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
  float arcY = uv.y + 0.18 - uCam.y * 0.08 + wave(clamp(uv.x + 0.5, 0.0, 1.0)) * 0.035;
  float spUv = fft(clamp(abs(uv.x) * 1.1, 0.02, 0.94));
  float rib = exp(-abs(arcY - (spUv * 0.18 - 0.04)) * 46.0);
  col += mix(vec3(0.16, 0.78, 1.0), vec3(0.95, 0.58, 0.22), spUv) * rib * (0.55 + uEnergy * 0.85);

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  synapse3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 1.4, uCam.y * 1.0, -3.2);
  vec3 rd = normalize(vec3(uv, 1.3));
  rd.xz *= rot2(uTime * 0.08 + uCam.x * 0.35);
  rd.yz *= rot2(uCam.y * 0.25);

  vec3 col = vec3(0.010, 0.006, 0.024);
  float t = 0.25;
  // Volumetric cortical axon cluster & action potential pulses
  for (int i = 0; i < 36; i++) {
    vec3 p = ro + rd * t;
    vec3 q = p;
    q.xz *= rot2(t * 0.28 + uTime * 0.14);
    float n1 = sin(q.x * 2.4 + fbm3(q * 1.1) * 3.2) * cos(q.y * 2.6 - uTime * 0.4);
    float ax = abs(length(vec2(q.x + n1 * 0.35, q.y + sin(q.z * 1.9) * 0.35)) - (0.35 + uBass * 0.22));
    float soma = length(fract(q * 0.65 + 0.5) - 0.5);
    float fiber = exp(-ax * 14.0);
    float node = exp(-soma * 8.5);
    float band = fract(t * 0.18 + soma * 0.6);
    float sp = fft(clamp(band, 0.03, 0.92));
    float spike = pow(max(0.0, sin(q.z * 5.0 - uTime * (4.0 + uEnergy * 5.0) + sp * 6.0)), 6.0);
    vec3 cFire = mix(vec3(0.18, 0.85, 1.0), vec3(0.95, 0.38, 1.0), clamp(sp * 1.3, 0.0, 1.0));
    col += cFire * (fiber * (0.045 + sp * 0.14 + spike * 0.16) + node * (0.025 + uBass * 0.09));
    t += 0.14;
  }

  // Central focal firing synapse sphere & dendritic wave aura
  float rC = length(uv);
  float wMod = wave(clamp(atan(uv.y, uv.x + 1e-5) / 6.28318 + 0.5, 0.0, 1.0));
  col += vec3(1.0, 0.62, 0.25) * exp(-abs(rC - (0.18 + uBass * 0.09 + wMod * 0.04)) * 36.0) * (0.55 + uHigh);
  col += vec3(0.28, 0.92, 1.0) * exp(-rC * 5.5) * (0.28 + uEnergy * 0.45);

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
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
    float fringe = 0.65 + 0.35 * sin(r * 18.0 - uTime * (3.0 + uEnergy * 4.0));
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

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  pulsar3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv;
  p *= rot2(uCam.x * 0.35 + sin(uTime * 0.4) * 0.08);

  vec3 col = vec3(0.003, 0.006, 0.018) + starField(p * 1.4) * 0.65;
  float spin = uTime * (2.6 + uEnergy * 2.2);
  vec3 beamDir = normalize(vec3(cos(spin) * 0.85, 0.42 + uCam.y * 0.2, sin(spin) * 0.85));

  // Oblique spinning 3D synchrotron lighthouse jets
  float r = length(p);
  float ang = atan(p.y, p.x + 1e-5);
  float jetAngle = abs(sin(ang - atan(beamDir.y, beamDir.x + 1e-5)));
  float jetBeam = exp(-jetAngle * (10.0 - uBass * 4.0)) * exp(-r * (1.5 - uEnergy * 0.5));
  float jetNoise = fbm(vec2(r * 5.0 - uTime * 3.5, ang * 3.0));
  col += vec3(0.32, 0.84, 1.0) * jetBeam * (0.75 + jetNoise * 1.15) * (0.8 + uBass * 1.2);

  // Dipolar magnetic field cage lines pulsing cleanly with FFT
  for (int i = 0; i < 6; i++) {
    float signY = mod(float(i), 2.0) == 0.0 ? 1.0 : -1.0;
    float loopScale = 0.16 + floor(float(i) * 0.5) * 0.13;
    float dDip = abs(r - loopScale * abs(sin(ang * 2.0 + spin * 0.25)) * 1.4 - loopScale * 0.65) + max(0.0, -p.y * signY) * 0.12;
    float sp = fft(clamp(float(i) / 6.0 + 0.08, 0.02, 0.94));
    col += mix(vec3(0.45, 0.38, 1.0), vec3(0.24, 0.96, 1.0), sp) * exp(-dDip * 44.0) * (0.28 + sp * 0.85) * smoothstep(0.05, 0.14, r);
  }

  // Hot swirling equatorial plasma torus & neutron star photosphere
  vec2 ep = vec2(p.x, p.y * 3.2 - uCam.y * 0.4);
  float dRing = abs(length(ep) - (0.34 + uBass * 0.08));
  float spE = fft(clamp(abs(ep.x) * 1.6, 0.02, 0.92));
  col += vec3(1.0, 0.58, 0.22) * exp(-dRing * 28.0) * (0.38 + spE * 0.95);
  float core = exp(-r * (16.0 - uBass * 4.0));
  col += vec3(0.88, 0.98, 1.0) * core * (1.8 + uEnergy * 1.1);

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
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

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  mainframe3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 0.35, 0.05 + uCam.y * 0.25, uTime * 1.8);
  vec3 rd = normalize(vec3(uv, 1.15));

  vec3 col = vec3(0.004, 0.010, 0.022);
  // Perspective optical server-corridor raycast (floor, ceiling, side rack banks)
  float dSide = (0.78 - sign(rd.x) * ro.x) / (abs(rd.x) + 0.001);
  float dVert = (0.48 - sign(rd.y) * ro.y) / (abs(rd.y) + 0.001);
  float tWall = min(dSide, dVert);
  vec3 hp = ro + rd * tWall;

  if (dSide < dVert) {
    // Side server monolith blades with scrolling FFT telemetry LEDs
    float bayZ = fract(hp.z * 0.75);
    float bayId = floor(hp.z * 0.75);
    float bladeY = clamp((hp.y + 0.48) / 0.96, 0.0, 1.0);
    float ledRow = step(0.28, fract(bladeY * 24.0)) * step(0.15, fract(bayZ * 6.0));
    float bin = fract(bayId * 0.13 + floor(bladeY * 12.0) * 0.07);
    float sp = fft(clamp(bin, 0.02, 0.95));
    float barLit = step(fract(bayZ * 2.2), sp * 1.15 + 0.08);
    vec3 rackGlow = mix(vec3(0.04, 0.78, 0.95), vec3(0.18, 1.0, 0.62), sp);
    col += rackGlow * ledRow * barLit * (0.45 + uEnergy * 0.95) * exp(-tWall * 0.14);
    col += vec3(0.06, 0.12, 0.20) * step(0.94, bayZ) * exp(-tWall * 0.15);
  } else {
    // Reflective glass data-floor / ceiling fiber channels
    float lane = exp(-abs(fract(hp.x * 4.0) - 0.5) * 18.0);
    float pulse = pow(fract(hp.z * 0.35 - uTime * 0.8), 6.0);
    float spF = fft(clamp(abs(hp.x) * 1.1, 0.02, 0.94));
    col += vec3(0.08, 0.56, 1.0) * lane * (0.25 + spF * 0.95 + pulse * uBass) * exp(-tWall * 0.18);
  }

  // Central holographic glass prism core & waveform horizon bus
  float prism = exp(-abs(length(uv * vec2(1.4, 0.85)) - (0.16 + uBass * 0.08)) * 34.0);
  float wLine = exp(-abs(uv.y - wave(clamp(uv.x + 0.5, 0.0, 1.0)) * 0.12) * 52.0);
  col += vec3(0.24, 0.96, 1.0) * (prism * (0.55 + uEnergy) + wLine * 0.52);

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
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

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  tornado3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 0.8, 0.08 + uCam.y * 0.35, -2.55);
  vec3 rd = normalize(vec3(uv, 1.35));

  vec3 col = mix(vec3(0.015, 0.020, 0.038), vec3(0.04, 0.06, 0.11), smoothstep(0.6, -0.4, uv.y));
  // Rotating volumetric supercell funnel cloud
  float t = 1.0;
  float flash = pow(max(0.0, uHigh * 0.85 + uBass * 0.55 - 0.25), 1.5);
  for (int i = 0; i < 40; i++) {
    vec3 p = ro + rd * t;
    float hNorm = clamp((p.y + 0.65) * 0.72, 0.0, 1.0);
    float bend = sin(p.y * 2.4 - uTime * 1.6) * (0.14 + uBass * 0.16);
    float radTarget = mix(0.07, 0.68, pow(hNorm, 1.45)) + fft(clamp(hNorm, 0.02, 0.92)) * 0.12;
    float dAxis = length(p.xz - vec2(bend, 0.0));
    float ang = atan(p.z, p.x - bend + 1e-5);
    float swirl = fbm3(vec3(ang * 2.5 + uTime * (4.2 - hNorm * 1.6) + p.y * 3.5, p.y * 4.5, dAxis * 4.0));
    float wall = exp(-abs(dAxis - radTarget) * (8.5 - swirl * 3.5));
    float deck = exp(-max(0.0, 0.42 - p.y) * 9.0) * fbm(p.xz * 2.8 + vec2(uTime * 0.35, 0.0));
    float dens = wall * (0.45 + swirl * 0.9) + deck * 0.35;
    vec3 cloudTone = mix(vec3(0.18, 0.24, 0.34), vec3(0.45, 0.52, 0.65), swirl);
    // Internal lightning illumination triggered by audio transients
    vec3 boltGlow = vec3(0.62, 0.78, 1.0) * flash * (0.65 + swirl * 1.2);
    col += (cloudTone + boltGlow) * dens * 0.075;
    t += 0.085;
  }

  // Swirling dust/debris ground collar & atmospheric barometric pressure shockwave
  float groundRing = exp(-abs(uv.y + 0.54) * 32.0) * exp(-abs(uv.x) * 2.2);
  col += vec3(0.55, 0.44, 0.32) * groundRing * (0.45 + uBass * 0.95);
  col += vec3(0.75, 0.86, 1.0) * flash * 0.18 * smoothstep(0.1, 0.5, uv.y);

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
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

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  clockwork3d: COMMON_HEADER + `
float gearMask(vec2 p, float rad, float teeth, float rot) {
  float a = atan(p.y, p.x + 1e-5) + rot;
  float r = length(p);
  float rim = rad + 0.032 * smoothstep(-0.3, 0.3, sin(a * teeth));
  float outer = smoothstep(rim + 0.006, rim - 0.006, r);
  float bore = smoothstep(rad * 0.22, rad * 0.24, r);
  float spokeAngle = abs(sin(a * 2.5));
  float cut = (r > rad * 0.32 && r < rad * 0.72 && spokeAngle > 0.28) ? 0.0 : 1.0;
  return outer * bore * cut;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + vec2(uCam.x * 0.15, -uCam.y * 0.15);

  vec3 col = vec3(0.014, 0.012, 0.010);
  // Perspective horological movement backing plates (anodized gunmetal + radial Côtes de Genève)
  float radialBrush = 0.5 + 0.5 * sin(length(p) * 140.0);
  col += vec3(0.035, 0.032, 0.028) * (0.6 + 0.4 * radialBrush);

  // Intermeshed tourbillon gear train (tick velocity boosted cleanly by audio)
  float tRate = uTime * 0.65 + uEnergy * 0.45;
  vec2 g1p = p - vec2(-0.24, 0.06);
  vec2 g2p = p - vec2(0.18, -0.08);
  vec2 g3p = p - vec2(0.04, 0.26);
  float m1 = gearMask(g1p, 0.26, 20.0, tRate);
  float m2 = gearMask(g2p, 0.20, 16.0, -tRate * 1.25 + 0.19);
  float m3 = gearMask(g3p, 0.14, 12.0, tRate * 1.666);

  vec3 brass1 = mix(vec3(0.55, 0.38, 0.14), vec3(1.0, 0.84, 0.42), clamp(0.5 + g1p.y * 2.2 + g1p.x, 0.0, 1.0));
  vec3 steel2 = mix(vec3(0.32, 0.36, 0.42), vec3(0.86, 0.90, 0.96), clamp(0.5 + g2p.y * 2.5, 0.0, 1.0));
  vec3 rose3  = mix(vec3(0.58, 0.28, 0.18), vec3(1.0, 0.68, 0.48), clamp(0.5 + g3p.x * 3.0, 0.0, 1.0));

  col = mix(col, rose3, m3);
  col = mix(col, steel2, m2);
  col = mix(col, brass1, m1);

  // Ruby jewel bearings pulsing softly on transient hits
  for (int j = 0; j < 3; j++) {
    vec2 jc = j == 0 ? vec2(-0.24, 0.06) : (j == 1 ? vec2(0.18, -0.08) : vec2(0.04, 0.26));
    float jd = length(p - jc);
    col += vec3(0.98, 0.12, 0.38) * exp(-jd * 54.0) * (0.9 + uBass * 1.1);
  }

  // Harmonic balance-wheel hairspring spiral driven by waveform
  vec2 bp = p - vec2(-0.24, 0.06);
  float br = length(bp);
  float ba = atan(bp.y, bp.x + 1e-5);
  float spW = fft(clamp(br * 2.2, 0.02, 0.92));
  float spiral = exp(-abs(fract(br * 22.0 - ba / 6.28318 + wave(0.25) * 0.4) - 0.5) * 16.0);
  col += vec3(0.45, 0.85, 1.0) * spiral * smoothstep(0.06, 0.22, br) * (1.0 - smoothstep(0.22, 0.26, br)) * (0.45 + spW * 1.1);

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  geode3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 0.45, uCam.y * 0.35, -1.9);
  vec3 rd = normalize(vec3(uv, 1.25));
  rd.xz *= rot2(sin(uTime * 0.22) * 0.28 + uCam.x * 0.4);

  vec3 col = vec3(0.018, 0.008, 0.032);
  // Raymarch faceted hollow amethyst crystal cavity
  float t = 0.2;
  for (int i = 0; i < 36; i++) {
    vec3 p = ro + rd * t;
    float cavity = 1.45 - length(p.xy);
    // Voronoi-like crystal spire facets pointed radially inward
    vec3 gp = vec3(atan(p.y, p.x + 1e-5) * 3.0, p.z * 2.4, length(p.xy) * 2.5);
    vec2 cell = hash22(floor(gp.xy * 2.2));
    float dSpire = cavity + 0.42 * length(fract(gp.xy * 2.2) - 0.5);
    float facet = abs(dSpire);
    float sp = fft(clamp(cell.x, 0.03, 0.92));
    float caustic = exp(-facet * 7.5) * (0.35 + sp * 1.25 + uBass * 0.4);
    vec3 amethyst = mix(vec3(0.55, 0.16, 0.95), vec3(0.98, 0.42, 0.88), cell.y);
    amethyst = mix(amethyst, vec3(0.32, 0.92, 1.0), smoothstep(0.65, 1.0, sp));
    col += amethyst * caustic * 0.14;
    t += 0.095;
  }

  // Faceted prismatic glints at crystal terminations
  float sparkle = smoothstep(0.975, 0.999, hash21(floor(uv * 95.0) + floor(uTime * 6.0)));
  col += vec3(1.0, 0.85, 1.0) * sparkle * (0.4 + uHigh * 1.4);

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  monorail3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv - vec2(uCam.x * 0.15, -0.08 + uCam.y * 0.12);

  // Cyber-metropolis twilight sky + rain streaks
  vec3 col = mix(vec3(0.025, 0.012, 0.055), vec3(0.004, 0.012, 0.028), smoothstep(-0.2, 0.6, p.y));
  float rain = step(0.94, hash21(floor(vec2(p.x * 160.0, p.y * 28.0 + uTime * 18.0))));
  col += vec3(0.42, 0.72, 0.95) * rain * 0.14;

  // Perspective elevated concrete viaduct track receding to vanishing point
  float vpDist = max(0.04, abs(p.y + 0.14));
  float zTrack = 0.28 / vpDist;
  float xTrack = p.x * zTrack;
  if (p.y < -0.14) {
    float rail = exp(-abs(abs(xTrack) - 0.34) * 26.0);
    float sleeper = smoothstep(0.75, 0.98, sin(zTrack * 14.0 - uTime * (12.0 + uEnergy * 8.0)));
    float spG = fft(clamp(fract(zTrack * 0.08), 0.03, 0.92));
    col += mix(vec3(0.08, 0.82, 1.0), vec3(1.0, 0.22, 0.68), spG) * (rail * (0.7 + uBass * 0.8) + sleeper * rail * 0.45) * exp(-zTrack * 0.08);
  }

  // City skyline silhouette towers with FFT window matrix & speeding maglev light streaks
  float bCol = floor((p.x + 1.2) * 14.0);
  float bH = -0.14 + 0.22 + hash21(vec2(bCol, 3.0)) * 0.46;
  if (p.y > -0.14 && p.y < bH) {
    float win = step(0.32, fract(p.x * 70.0)) * step(0.38, fract(p.y * 55.0));
    float bFft = fft(clamp(hash21(vec2(bCol, 7.0)), 0.04, 0.92));
    float barLit = step(p.y + 0.14, (bH + 0.14) * (0.28 + bFft * 0.85));
    col = mix(vec3(0.015, 0.022, 0.038), mix(vec3(0.18, 0.88, 1.0), vec3(1.0, 0.32, 0.68), fract(bCol * 0.37)), win * barLit * 0.85);
  }

  // High-speed streamlined maglev headlights / tail-streaks
  float trainY = p.y + 0.12;
  float trainX = fract(uTime * (0.75 + uEnergy * 0.5)) * 2.4 - 1.2;
  float streak = exp(-abs(trainY) * 85.0) * exp(-abs(p.x - trainX) * 6.0);
  col += vec3(0.95, 0.98, 1.0) * streak * (1.4 + uBass);
  col += vec3(1.0, 0.22, 0.55) * exp(-abs(trainY) * 70.0) * exp(-abs(p.x + trainX) * 5.0) * (1.1 + uHigh);

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  solarsail3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 0.8, uCam.y * 0.6, -2.5);
  vec3 rd = normalize(vec3(uv, 1.35));
  rd.xz *= rot2(uTime * 0.18 + uCam.x * 0.4);
  rd.yz *= rot2(uCam.y * 0.25);

  vec3 col = vec3(0.004, 0.006, 0.018) + starField(uv * 1.4) * 0.7;
  // Photonic propulsion laser beam sweeping behind sailcraft
  vec2 sunC = vec2(0.45, 0.32);
  float ray = exp(-length(uv - sunC) * 4.2);
  col += vec3(0.32, 0.84, 1.0) * ray * (0.45 + uBass * 0.85);

  // Billowing parabolic graphene/Kapton faceted solar sail membrane
  float sailD = abs(uv.x) * 0.72 + abs(uv.y) * 0.92;
  float ripple = wave(clamp(uv.x + 0.5, 0.0, 1.0)) * 0.055 * (0.5 + uBass);
  if (sailD < 0.58 + ripple) {
    float fold = abs(sin(uv.x * 22.0 + uv.y * 14.0 + uTime * 1.4));
    float sp = fft(clamp(sailD * 1.4, 0.02, 0.94));
    vec3 kapton = mix(vec3(0.88, 0.62, 0.14), vec3(0.28, 0.86, 1.0), 0.5 + 0.5 * sin(sailD * 14.0 + uTime * 1.6));
    kapton = mix(kapton, vec3(1.0, 0.96, 0.88), pow(fold, 4.0) * 0.65);
    float truss = exp(-min(abs(uv.x), abs(uv.y)) * 68.0);
    col = mix(col, kapton * (0.55 + sp * 1.3 + uEnergy * 0.5) + vec3(0.95) * truss, 0.94);
  }
  // Golden rim flare along sail edges
  col += vec3(1.0, 0.78, 0.32) * exp(-abs(sailD - (0.58 + ripple)) * 64.0) * (0.7 + uHigh);

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  gargantua3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + vec2(uCam.x * 0.16, -uCam.y * 0.12);
  float r = length(p);
  float bhR = 0.22;

  // Gravitational Einstein-ring lensing bends background starfield radially around photon sphere
  float bend = 0.058 / max(0.06, r * r);
  vec2 lensedUv = p * (1.0 - bend * 0.45);
  vec3 col = vec3(0.002, 0.003, 0.010) + starField(lensedUv * 1.55) * 0.75;

  // Primary equatorial Keplerian accretion disk
  vec2 eq = vec2(p.x, p.y * 4.4);
  float rEq = length(eq);
  float spEq = fft(clamp((rEq - 0.24) * 1.2, 0.02, 0.94));
  float swirlEq = fbm(vec2(rEq * 9.0, atan(eq.y, eq.x + 1e-5) * 2.0 + uTime * 2.2));
  float doppler = clamp(0.75 - p.x * 0.65, 0.25, 1.55);
  vec3 plasma = mix(vec3(1.0, 0.36, 0.08), vec3(1.0, 0.88, 0.58), swirlEq);
  plasma = mix(plasma, vec3(0.42, 0.82, 1.0), smoothstep(1.0, 1.5, doppler));

  float diskMask = smoothstep(0.20, 0.25, rEq) * exp(-abs(rEq - 0.42) * 3.8);
  // Gravitationally lensed upper AND lower Einstein halos wrapping behind event horizon
  float einsteinHalo = exp(-abs(r - (bhR + 0.075 + uBass * 0.02)) * 18.0);
  float lensedSpec = fft(clamp(abs(atan(p.y, p.x + 1e-5)) / 3.14159, 0.02, 0.94));
  float haloTurb = fbm(vec2(r * 14.0, atan(p.y, p.x + 1e-5) * 3.0 - uTime * 1.8));

  col += plasma * einsteinHalo * (0.85 + haloTurb * 1.1 + lensedSpec * 1.15) * doppler;
  // Crisp photon sphere ring + razor-sharp central black-hole event horizon mask
  float holeMask = smoothstep(bhR - 0.01, bhR + 0.01, r);
  col *= holeMask;
  // Foreground half of equatorial disk crosses cleanly IN FRONT of black hole shadow!
  float frontDisk = (p.y < 0.04 ? 1.0 : holeMask) * diskMask;
  col += plasma * frontDisk * (0.9 + swirlEq * 0.8 + spEq * 1.45 + uBass * 0.5) * doppler;
  col += vec3(1.0, 0.92, 0.72) * exp(-abs(r - bhR) * 75.0) * (1.2 + uBass * 1.1);

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  mandelbulb3d: COMMON_HEADER + `
float mbDE(vec3 pos, float power, out float trap) {
  vec3 z = pos;
  float dr = 1.0;
  float r = 0.0;
  trap = 1e6;
  for (int i = 0; i < 6; i++) {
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
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float ang = uTime * 0.28 + uCam.x * 1.4;
  vec3 ro = vec3(sin(ang) * 2.4, uCam.y * 0.8, cos(ang) * 2.4);
  vec3 fw = normalize(-ro);
  vec3 rt = normalize(cross(vec3(0.0, 1.0, 0.0), fw));
  vec3 up = cross(fw, rt);
  vec3 rd = normalize(fw * 1.45 + rt * uv.x + up * uv.y);

  float power = 6.0 + sin(uTime * 0.4) * 1.5 + uBass * 2.2;
  float t = 0.0, trap = 1.0;
  bool hit = false;
  for (int i = 0; i < 42; i++) {
    vec3 p = ro + rd * t;
    float d = mbDE(p, power, trap);
    if (d < 0.003) { hit = true; break; }
    if (t > 5.0) break;
    t += d * 0.85;
  }
  vec3 col = vec3(0.005, 0.008, 0.018);
  if (hit) {
    float fv = fft(clamp(trap, 0.04, 0.92));
    vec3 pal = mix(vec3(0.14, 0.72, 1.0), vec3(0.95, 0.28, 0.68), clamp(trap * 1.3, 0.0, 1.0));
    col = pal * (0.45 + fv * 1.25) * exp(-t * 0.28);
  }
  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  coralreef3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 p = uv + vec2(uCam.x * 0.14, -uCam.y * 0.10);

  // Pelagic depth gradient & volumetric ocean god-rays from undulating surface
  vec3 col = mix(vec3(0.004, 0.018, 0.046), vec3(0.014, 0.095, 0.16), smoothstep(-0.45, 0.55, p.y));
  float rays = pow(max(0.0, sin(p.x * 9.0 + p.y * 3.5 + uTime * 0.9 + fbm(p * 3.0))), 3.0);
  col += vec3(0.16, 0.74, 0.88) * rays * smoothstep(-0.3, 0.55, p.y) * (0.28 + uEnergy * 0.45);

  // 3D layered bioluminescent coral fans & brain-coral ridge domes
  float floorY = -0.34 + sin(p.x * 4.5 + uTime * 0.25) * 0.06;
  for (int k = 0; k < 5; k++) {
    float cx = -0.58 + float(k) * 0.29;
    float sp = fft(clamp(0.08 + float(k) * 0.19, 0.02, 0.94));
    float hCoral = 0.18 + sp * (0.28 + uBass * 0.14);
    vec2 cp = p - vec2(cx, floorY);
    float branch = length(vec2(cp.x + sin(cp.y * 22.0 + float(k) * 1.9 + uTime) * 0.045, max(0.0, cp.y - hCoral)));
    float ridge = 0.5 + 0.5 * sin(cp.x * 65.0 + fbm(cp * 24.0) * 6.0);
    vec3 cBio = k == 0 ? vec3(1.0, 0.28, 0.62) : (k == 1 ? vec3(0.18, 0.96, 0.72) : (k == 2 ? vec3(1.0, 0.56, 0.18) : (k == 3 ? vec3(0.68, 0.36, 1.0) : vec3(0.24, 0.88, 1.0))));
    float cMask = exp(-branch * 24.0) * step(-0.18, cp.y);
    col += cBio * cMask * (0.55 + ridge * 0.65 + sp * 1.25);
  }

  // Rising glowing plankton & micro-bubbles synced to treble
  float plank = step(0.968, hash21(floor(vec2(p.x * 78.0, p.y * 55.0 - uTime * 11.0))));
  col += vec3(0.45, 1.0, 0.88) * plank * (0.55 + uHigh * 1.4);

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,

  tokamak3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 0.55, uCam.y * 0.35, -2.1);
  vec3 rd = normalize(vec3(uv, 1.28));
  rd.xz *= rot2(uCam.x * 0.35 + sin(uTime * 0.35) * 0.14);

  vec3 col = vec3(0.010, 0.006, 0.022);
  // Raymarch steel ITER D-shaped toroidal containment chamber + glowing D-T helical plasma torus
  float t = 0.3;
  for (int i = 0; i < 40; i++) {
    vec3 p = ro + rd * t;
    float R = length(p.xz);
    // D-shaped toroidal plasma centerline (major radius ~1.18, minor radius pulsing with bass)
    float dTorus = length(vec2(R - 1.18, p.y * 0.85));
    float theta = atan(p.z, p.x + 1e-5);
    float poloidal = atan(p.y, R - 1.18 + 1e-5);
    float helix = sin(theta * 6.0 - poloidal * 3.0 + uTime * (5.0 + uEnergy * 4.0));
    float sp = fft(clamp(abs(theta) / 3.14159, 0.02, 0.94));
    float minorR = 0.22 + 0.08 * uBass + 0.07 * sp + 0.03 * helix;
    float plasma = exp(-abs(dTorus - minorR) * 18.0) + exp(-dTorus * 9.0) * 0.55;
    // Segmented tungsten heat-shield wall tiles behind plasma
    float wall = exp(-abs(dTorus - 0.58) * 14.0);
    float tile = step(0.12, fract(theta * 8.0)) * step(0.12, fract(poloidal * 4.0));

    vec3 pCol = mix(vec3(0.68, 0.24, 1.0), vec3(0.28, 0.86, 1.0), 0.5 + 0.5 * helix);
    pCol = mix(pCol, vec3(1.0, 0.95, 1.0), clamp(plasma * 0.65, 0.0, 1.0));
    col += pCol * plasma * (0.09 + uEnergy * 0.14 + sp * 0.12);
    col += vec3(0.10, 0.14, 0.20) * wall * (0.2 + 0.5 * tile) * 0.06;
    t += 0.085;
  }

  col = col / (1.0 + col * 0.22);
  gl_FragColor = vec4(pow(max(col, vec3(0.0001)), vec3(0.95)), 1.0);
}
`,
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
    this.quality = 1.0; // 0.65 Eco, 1.0 Balanced (HiDPI), 1.35 Ultra
    this.camX = 0;
    this.camY = 0;
    this.targetCamX = 0;
    this.targetCamY = 0;
    this.startTime = 0;
    this._accumTime = 0;
    this.audioData = null;
    this.audioData32 = null;
    this.audioTex = null;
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
      uBass: gl.getUniformLocation(prog, 'uBass'),
      uMid: gl.getUniformLocation(prog, 'uMid'),
      uHigh: gl.getUniformLocation(prog, 'uHigh'),
      uEnergy: gl.getUniformLocation(prog, 'uEnergy'),
      uLight: gl.getUniformLocation(prog, 'uLight'),
      uAudio: gl.getUniformLocation(prog, 'uAudio'),
    };
    return { ok: true };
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
          antialias: false,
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
        this.programs = {};
        this.shaders = [];
        this._boundProg = null;
        this.audioData = new Uint8Array(AUDIO_TEX_W * 2 * 4);
        this.audioData32 = new Uint32Array(this.audioData.buffer);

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
    this.audioData = null;
    this.audioData32 = null;
    this.audioTex = null;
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
      uBass: gl.getUniformLocation(prog, 'uBass'),
      uMid: gl.getUniformLocation(prog, 'uMid'),
      uHigh: gl.getUniformLocation(prog, 'uHigh'),
      uEnergy: gl.getUniformLocation(prog, 'uEnergy'),
      uLight: gl.getUniformLocation(prog, 'uLight'),
      uAudio: gl.getUniformLocation(prog, 'uAudio'),
    };
    return this.programs[mode];
  }

  setQuality(scale) {
    this.quality = Math.max(0.5, Math.min(1.5, Number(scale) || 1.0));
    if (this.isMounted) this.resize();
  }

  setTheme(isLight) {
    this.isLight = !!isLight;
  }

  resize() {
    if (!this.isMounted || !this.gl || !this.canvas) return;
    let w, h;
    if (this.offscreen) {
      w = Math.max(1, this._fixedWidth || this.canvas.width || 260);
      h = Math.max(1, this._fixedHeight || this.canvas.height || 114);
    } else {
      const dpr = Math.min(window.devicePixelRatio || 1, 2.0) * this.quality;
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

    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, AUDIO_TEX_W, 2, gl.RGBA, gl.UNSIGNED_BYTE, this.audioData);

    if (this._boundProg !== p.prog) {
      this._boundProg = p.prog;
      gl.useProgram(p.prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.enableVertexAttribArray(p.aPos);
      gl.vertexAttribPointer(p.aPos, 2, gl.FLOAT, false, 0, 0);
      gl.uniform1i(p.uAudio, 0);
    }

    const safeDt = dt > 0.0002 && dt < 0.2 ? dt : 0.01667;
    this._accumTime += safeDt;
    gl.uniform2f(p.uRes, this.canvas.width, this.canvas.height);
    gl.uniform2f(p.uCam, this.camX, this.camY);
    gl.uniform1f(p.uTime, this._accumTime);
    gl.uniform1f(p.uBass, data.bass);
    gl.uniform1f(p.uMid, data.mid);
    gl.uniform1f(p.uHigh, data.high);
    gl.uniform1f(p.uEnergy, Math.min(1, data.rmsLin * 4.0));
    gl.uniform1f(p.uLight, this.isLight ? 1.0 : 0.0);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
