// Sonora — On-Demand Zero-Waste 3D Graphics & Visual Environments Engine
// Strictly dormant (0 MB VRAM, 0% GPU, no WebGL context) until the user opens a 3D World.
// 100% real-time procedural GLSL shaders — zero static background photos or plates.
import { buildTopoShaders } from './topo-shaders.js';
import { buildOpticalMatrixShaders } from './optical-matrix-shaders.js';
import { acquireSafeWebGL1Context } from './webgl-context-guard.js';
import { AudioBallisticsDriver, SCALE_TIERS } from './audio-ballistics.js';

const VERT_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const COMMON_HEADER = `#ifdef GL_OES_standard_derivatives
#extension GL_OES_standard_derivatives : enable
#endif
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
uniform float uFastTransient;
uniform float uPunchGroove;
uniform float uMacroEnvelope;
uniform float uLight;
uniform float uShowEqLine;
uniform vec3 uStage;
uniform vec4 uTint;
uniform sampler2D uAudio;

float glHalfW() {
  return 0.5 * uRes.x / max(1.0, min(uRes.x, uRes.y));
}
vec2 fitUv(float minHalfW) {
  float denom = min(uRes.y, uRes.x / max(1.0, 2.0 * minHalfW));
  return (gl_FragCoord.xy - 0.5 * uRes) / max(1.0, denom);
}
float fft(float x) {
  return texture2D(uAudio, vec2(clamp(x, 0.0, 1.0), 0.25)).r;
}
float aaLineDeriv(float v, float widthPx) {
#ifdef GL_OES_standard_derivatives
  float d = max(1e-5, length(vec2(dFdx(v), dFdy(v))));
  return 1.0 - smoothstep(widthPx * 0.45 * d, (widthPx * 0.55 + 1.0) * d, abs(v));
#else
  float d = 1.5 / max(320.0, min(uRes.x, uRes.y));
  return 1.0 - smoothstep(widthPx * 0.45 * d, (widthPx * 0.55 + 1.0) * d, abs(v));
#endif
}
vec3 glslSmoothEqOverlay(vec2 uv, vec3 col, vec3 tint) {
  if (uShowEqLine <= 0.5) return col;
  float mask = smoothstep(0.06, 0.13, uv.x) * smoothstep(0.94, 0.87, uv.x);
  if (mask <= 0.001) return col;
  float x = clamp((uv.x - 0.08) / 0.84, 0.02, 0.98);
  float dx = 0.009;
  float sp =
    fft(clamp(x - 3.0 * dx, 0.02, 0.98)) * 0.05 +
    fft(clamp(x - 2.0 * dx, 0.02, 0.98)) * 0.12 +
    fft(clamp(x - dx, 0.02, 0.98)) * 0.20 +
    fft(x) * 0.26 +
    fft(clamp(x + dx, 0.02, 0.98)) * 0.20 +
    fft(clamp(x + 2.0 * dx, 0.02, 0.98)) * 0.12 +
    fft(clamp(x + 3.0 * dx, 0.02, 0.98)) * 0.05;
  float spL = fft(clamp(x - dx, 0.02, 0.98));
  float spR = fft(clamp(x + dx, 0.02, 0.98));
  float amp = 0.058 + uPunchGroove * 0.018;
  float yCurve = 0.052 + sp * amp;
  float slope = ((spR - spL) * amp) / (2.0 * dx * 0.84);
  float px = 1.0 / max(320.0, uRes.y);
  float dist = abs(uv.y - yCurve) / sqrt(1.0 + slope * slope);
  float line = 1.0 - smoothstep(px * 0.55, px * 1.95, dist);
  float glow = exp(-dist / max(px * 5.0, 0.008)) * 0.28;
  float fill = smoothstep(yCurve, 0.02, uv.y) * smoothstep(0.012, 0.032, uv.y) * 0.08;
  return col + tint * (line * (0.72 + sp * 0.52 + uFastTransient * 0.22) + glow * (0.45 + sp * 0.55) + fill) * mask;
}
vec3 applyStageLight(vec3 x) {
  float stExp = uStage.x > 0.01 ? uStage.x : 1.0;
  float stBloom = uStage.y >= 0.0 ? uStage.y : 1.0;
  float rig = uStage.z;
  vec3 c = x * stExp;
  if (rig > 2.5) {
    c = max(vec3(0.0), c - 0.010) * 1.06;
  } else if (rig > 1.5) {
    float edgeL = exp(-vUv.x * 3.4);
    float edgeR = exp(-(1.0 - vUv.x) * 3.4);
    c += (vec3(0.08, 0.42, 0.78) * edgeL + vec3(0.78, 0.24, 0.48) * edgeR) * (0.06 + uEnergy * 0.08) * stBloom * stExp;
  } else if (rig > 0.5) {
    float cone = exp(-pow((vUv.x - 0.5) * 1.95, 2.0)) * smoothstep(0.08, 0.65, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
    c += vec3(0.56, 0.74, 1.0) * cone * (0.030 + uEnergy * 0.036) * stBloom * stExp;
  }
  vec3 hi = max(vec3(0.0), c - 0.52);
  c += hi * ((stBloom - 1.0) * 0.38 + max(0.0, stBloom - 0.4) * uEnergy * 0.10);
  if (uTint.a > 0.001) {
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float mask = smoothstep(0.035, 0.30, lum);
    vec3 tinted = c * mix(vec3(1.0), uTint.rgb * 1.18, 0.76) + uTint.rgb * (lum * 0.12);
    float tLum = max(0.0001, dot(tinted, vec3(0.2126, 0.7152, 0.0722)));
    tinted *= clamp(lum / tLum, 0.72, 1.28);
    c = mix(c, tinted, uTint.a * mask);
  }
  if (uLight > 0.5) {
    c = c * 1.06 + vec3(0.012, 0.013, 0.015);
  }
  return max(vec3(0.0), c);
}
vec3 acesToneMap(vec3 x) {
  x = applyStageLight(x);
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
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


// Shared 3D Suspended Micro-LED Strand Curtain Optics (18 staggered depth planes, anti-aliased discrete diode cores,
// controlled optical DOF bokeh halos, whisper-thin vertical tensioned wire glint & wide horizontal/ultrawide framing)
const VOXEL_STRAND_GLSL = `
float vxGyroid(vec3 p) {
  float g1 = dot(sin(p), cos(p.yzx));
  float g2 = dot(sin(p * 1.93 + vec3(1.4, 2.7, 0.9)), cos(p.zxy * 1.93));
  return (g1 * 0.65 + g2 * 0.35) * 0.34 + 0.5;
}
void vxSetupCamera(out vec3 ro, out vec3 rd, out float spanX, float yawAmp, float camDist) {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / max(1.0, uRes.y);
  float hw = glHalfW();
  spanX = clamp(hw * 2.08, 1.75, 4.30);
  // Subtle non-zero sculptural yaw & pitch offset prevents orthogonal grid lock while drifting smoothly
  float yaw = 0.14 + sin(uTime * 0.17) * yawAmp + clamp(uCam.x * 0.58, -0.55, 0.55);
  float pitch = 0.065 + sin(uTime * 0.12) * 0.048 + clamp(uCam.y * 0.34, -0.28, 0.28);
  ro = vec3(sin(yaw) * camDist, pitch * 1.25, cos(yaw) * camDist);
  vec3 ta = vec3(0.0, 0.0, 0.0);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  rd = normalize(uv.x * uu + uv.y * vv + 1.42 * ww);
}
vec3 vxBackdrop(vec2 uv, vec3 tintA, vec3 tintB) {
  float r = length(uv * vec2(0.52, 1.08));
  vec3 bg = mix(tintA, vec3(0.002, 0.003, 0.007), smoothstep(0.0, 1.15, r));
  bg += tintB * exp(-r * r * 3.4) * (0.22 + uEnergy * 0.22);
  return bg;
}
vec3 vxShadeBead(vec3 hp, vec3 node, float tHit, float focusDist, float val, vec3 colLo, vec3 colHi, float edgeFade, float depthFade) {
  float pxSz = tHit / max(480.0, uRes.y) * 1.32;
  float dWire = abs(hp.x - node.x);
  float dBead = length(hp.xy - node.xy);

  // Whisper-thin vertical tensioned suspension filament catching delicate light near energized LEDs
  float wireW = max(0.0014, pxSz * 0.52);
  float wire = exp(-pow(dWire / wireW, 2.0));
  vec3 wireCol = mix(vec3(0.18, 0.22, 0.36), colLo, 0.62) * wire * (0.0035 + val * 0.042) * edgeFade * depthFade;

  if (val < 0.035) return wireCol;

  // Perspective-scaled optical bokeh halo & crisp jewel-like incandescent diode core
  float dof = 1.0 + abs(tHit - focusDist) * 0.30;
  float coreR = max(0.0052, pxSz * 1.18) * (0.82 + 0.34 * min(val, 1.2));
  float haloR = max(0.0140, pxSz * 2.55) * dof * (0.76 + 0.38 * min(val, 1.2));

  float core = exp(-pow(dBead / coreR, 2.2));
  float halo = exp(-pow(dBead / haloR, 1.75));

  // Crisp incandescent white-tinted LED pinpoint transitioning smoothly into saturated chroma halo
  float vClamped = clamp(val, 0.0, 1.25);
  float hot = smoothstep(0.45, 1.05, vClamped);
  vec3 ledCol = mix(colLo, colHi, clamp(vClamped * 0.92, 0.0, 1.0));
  vec3 whiteCore = mix(colHi, vec3(0.99, 0.995, 1.0), 0.78);

  vec3 bead = whiteCore * core * (0.88 + hot * 1.15) * vClamped
            + ledCol * halo * (0.20 + vClamped * 0.34);

  return wireCol + bead * edgeFade * depthFade;
}
`;

// Active inline WebGL1 shaders kept eagerly; 118 archived inline shaders live in webgl-shaders-archive.js.
const SHADERS = {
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
      col += vec3(0.03, 0.10, 0.18) * exp(-max(0.0, sqrt(r2) - 0.92) * 2.2) * (uFastTransient * 0.72 + uPunchGroove * 0.48);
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
      pedCol += vec3(0.16, 0.22, 0.28) * exp(-abs(p1.y + 0.445) * 80.0) * (0.4 + uEnergy * 0.5 + uFastTransient * 0.75 + uPunchGroove * 0.42);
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
      pedCol = vec3(0.008, 0.011, 0.018) + vec3(0.02, 0.04, 0.08) * exp(-r * 2.2) * (1.0 + uFastTransient * 1.9 + uPunchGroove * 1.2);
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
        float m = exp(-dRing * (102.0 - uPunchGroove * 26.0)) * (0.35 + 0.65 * dots) * (0.55 + fBin * 0.92 + uFastTransient * 0.82 + uPunchGroove * 0.48);
        ringCol += voxonPalette(fk * 0.55) * m;
        ringGlow += m;
      }
      // Outer subtle optical plate bevel ring
      float bevel = exp(-abs(r - 0.88) * 78.0) * (0.35 + uFastTransient * 0.62 + uPunchGroove * 0.30);
      pedCol += ringCol * 0.98 + vec3(0.30, 0.68, 0.95) * bevel;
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
        float bellY = -0.24 + bounce * (0.58 + fBin * 0.44 + uFastTransient * 0.24) + uPunchGroove * 0.22;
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
        float solidBell = smoothstep(0.118 + uPunchGroove * 0.018, 0.042, bellD) * (1.28 + fBin * 1.45 + uFastTransient * 1.15 + uPunchGroove * 0.65);
        float rimBell = exp(-abs(bellD - (0.078 + uPunchGroove * 0.012)) * 76.0) * (0.95 + fBin * 0.90 + uPunchGroove * 0.85 + uFastTransient * 0.72);
        float core = (solidBell + rimBell) * voxSlice;
        float halo = exp(-bellD * max(7.5, 11.5 - uFastTransient * 2.4)) * (0.18 + fBin * 0.24 + uFastTransient * 0.36 + uPunchGroove * 0.24);

        // Thin vertical laser tether dropping from the bell down to its dotted base ring
        vec3 tetherClosest = ro + rd * clamp(dot(vec3(nodePos.x, -0.44 + (bellY + 0.44) * 0.5, nodePos.z) - ro, rd), tStart, tEnd);
        float dTether = length(tetherClosest.xz - nodePos.xz);
        float inSpan = smoothstep(-0.45, -0.42, tetherClosest.y) * smoothstep(bellY + 0.02, bellY - 0.02, tetherClosest.y);
        float tether = exp(-dTether * (120.0 - uFastTransient * 32.0)) * inSpan * (0.30 + fBin * 0.50 + uFastTransient * 0.85 + uPunchGroove * 0.48);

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
        holoAccum += voxonPalette(fj * 0.75 + 2.0) * exp(-sd * (24.0 - uFastTransient * 5.0)) * (0.85 + fS * 1.1 + uFastTransient * 0.95 + uPunchGroove * 0.55) * slice;
      }

      col += holoAccum * 0.85;
    }
  }

  // Physically-inspired crystal-clear Glass Bell Jar outer Fresnel rim & studio window streaks
  if (hitsDome) {
    vec3 gp = ro + rd * domeT.x;
    vec3 gn = (gp.y >= cyH) ? normalize(gp - vec3(0.0, cyH, 0.0)) : normalize(vec3(gp.x, 0.0, gp.z));
    float ndv = max(dot(gn, -rd), 0.0);
    float fres = pow(max(1e-5, 1.0 - ndv), 3.2);
    // Warm left & cool right studio specular streak reflections on curved glass
    vec3 refl = reflect(rd, gn);
    float specL = pow(max(dot(refl, normalize(vec3(-0.72, 0.38, 0.58))), 0.0), 36.0);
    float specR = pow(max(dot(refl, normalize(vec3(0.75, 0.46, 0.46))), 0.0), 22.0);
    float domeArc = exp(-abs(gp.y - cyH) * 18.0) * (0.04 + uFastTransient * 0.16 + uPunchGroove * 0.08);
    col += vec3(0.45, 0.62, 0.88) * fres * (0.42 + uFastTransient * 0.52 + uPunchGroove * 0.28);
    col += vec3(0.95, 0.86, 0.76) * specL * 0.58;
    col += vec3(0.76, 0.88, 1.00) * specR * 0.42 + domeArc;
  }

  col = glslSmoothEqOverlay(gl_FragCoord.xy / max(vec2(1.0), uRes), col, vec3(0.24, 0.90, 1.0));
  gl_FragColor = vec4(acesToneMap(col * 1.08) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 43. HELIX STRAND RIBBON · VOLUMETRIC LED — Wide Horizontal Double-Helix Silk Waves in Suspended Diamond-Cyan LEDs
  holoVoxelRibbon3d: COMMON_HEADER + VOXEL_STRAND_GLSL + `
void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / max(1.0, uRes.y);
  float t = uTime;
  vec3 ro, rd;
  float spanX;
  vxSetupCamera(ro, rd, spanX, 0.26, 2.78);

  vec3 col = vxBackdrop(uv, vec3(0.005, 0.018, 0.036), vec3(0.02, 0.11, 0.20));
  float pitchX = 0.086;
  float pitchY = 0.054;
  float spanY = 0.90;
  float spanZ = 1.24;

  vec3 accum = vec3(0.0);
  float trans = 1.0;
  float invRdZ = 1.0 / (abs(rd.z) < 0.001 ? -0.001 : rd.z);
  float flow = t * 0.88 + uFlow * 0.42;

  for (int i = 0; i < 18; i++) {
    float fi = float(i) / 17.0;
    float zk = mix(spanZ, -spanZ, fi);
    float tHit = (zk - ro.z) * invRdZ;
    if (tHit <= 0.15) continue;

    vec3 hp = ro + rd * tHit;
    if (abs(hp.x) > spanX + 0.14 || abs(hp.y) > spanY + 0.12) continue;

    float edgeX = smoothstep(spanX + 0.04, spanX * 0.56, abs(hp.x));
    float edgeY = smoothstep(spanY + 0.04, spanY * 0.68, abs(hp.y));
    float edgeFade = edgeX * edgeY;
    if (edgeFade < 0.008) continue;

    float stagX = (fract(float(i) * 0.618034) - 0.5) * pitchX;
    float stagY = (fract(float(i) * 0.381966) - 0.5) * pitchY;
    float nx = floor((hp.x - stagX) / pitchX + 0.5) * pitchX + stagX;
    float ny = floor((hp.y - stagY) / pitchY + 0.5) * pitchY + stagY;
    vec3 node = vec3(nx, ny, zk);

    float uFreq = clamp((nx / (spanX * 2.0)) + 0.5, 0.02, 0.96);
    float spec = fft(uFreq);
    float wv = wave(uFreq);

    // Wide horizontal twisting 3D double-helix silk ribbons sweeping across the suspended LED matrix
    float phase = nx * 1.65 - flow * 1.05;
    float radAmp = 0.34 + spec * 0.22 + uPunchGroove * 0.14 + uFastTransient * 0.08;
    float y1 = sin(phase) * radAmp + wv * 0.06;
    float z1 = cos(phase) * (0.64 + uMid * 0.16);
    float y2 = sin(phase + 3.14159) * radAmp - wv * 0.06;
    float z2 = cos(phase + 3.14159) * (0.64 + uMid * 0.16);

    // Translucent acoustic silk wave threading cleanly through the helix core
    float sheetY = sin(nx * 1.15 + zk * 1.55 - flow * 0.72) * (0.14 + spec * 0.16);
    float silk = exp(-pow((ny - sheetY) / (0.062 + spec * 0.045), 2.0)) * exp(-abs(zk) * 1.15) * 0.52;

    float dR1 = length(vec2((ny - y1) * 1.15, (zk - z1) * 0.85));
    float dR2 = length(vec2((ny - y2) * 1.15, (zk - z2) * 0.85));
    float thick = 0.125 + spec * 0.055;
    float rib1 = exp(-pow(dR1 / thick, 2.0));
    float rib2 = exp(-pow(dR2 / thick, 2.0));

    // Crisp harmonic phase-rungs linking the two strands on beats
    float rungMask = smoothstep(0.76, 0.97, abs(sin(nx * 4.8 - flow * 1.05)));
    float dLine = abs(ny - mix(y1, y2, clamp((zk - z1) / (z2 - z1 + 0.001), 0.0, 1.0)));
    float zSpan = smoothstep(min(z1, z2) - 0.05, min(z1, z2) + 0.04, zk) * smoothstep(max(z1, z2) + 0.05, max(z1, z2) - 0.04, zk);
    float rung = exp(-dLine * 20.0) * rungMask * zSpan * (0.38 + uMid * 0.58);

    // Subtle floating stardust shimmer around the helix
    float colIdx = floor((nx - stagX) / pitchX + 0.5);
    float rowIdx = floor((ny - stagY) / pitchY + 0.5);
    float dust = smoothstep(0.968 - uHigh * 0.03, 0.998, hash(vec2(colIdx * 2.1 + float(i) * 11.7, rowIdx * 1.9 + floor(t * 2.5)))) * (0.58 + uFastTransient * 0.35);

    float gMod = vxGyroid(vec3(nx * 2.0 - flow * 0.5, ny * 2.2, zk * 1.8));
    float rawVal = max(max(rib1, rib2), max(silk, rung)) * (0.76 + 0.34 * gMod) * (0.82 + spec * 0.48 + uPunchGroove * 0.20 + uFastTransient * 0.22);
    float val = clamp(pow(max(1e-5, smoothstep(0.14, 1.06, rawVal)), 1.32) * 1.15 + dust, 0.0, 1.25);

    // Glacial cyan-aqua on strand 1, royal sapphire-indigo on strand 2, diamond-white incandescent cores
    float mixStrand = rib2 / max(0.001, rib1 + rib2);
    vec3 colLo = mix(vec3(0.04, 0.78, 1.00), vec3(0.28, 0.40, 1.00), mixStrand);
    vec3 colHi = mix(vec3(0.76, 0.98, 1.00), vec3(0.90, 0.94, 1.00), mixStrand);
    float depthFade = mix(1.08, 0.28, fi);

    vec3 contrib = vxShadeBead(hp, node, tHit, 2.78, val, colLo, colHi, edgeFade, depthFade);
    accum += contrib * trans;
    trans *= (1.0 - clamp(val * 0.052 * edgeFade, 0.0, 0.22));
  }

  col += accum * 0.78;
  col = glslSmoothEqOverlay(suv, col, vec3(0.38, 0.90, 1.0));
  gl_FragColor = vec4(acesToneMap(col * 1.08) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  ...buildTopoShaders(COMMON_HEADER),
  ...buildOpticalMatrixShaders(COMMON_HEADER),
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

// Module-level lazy registry shared by main & offscreen thumbnail WebGL engines.
const _archivedWebGLShaders = Object.create(null);

// Non-blocking 5-slot EXT_disjoint_timer_query[_webgl2] ring buffer (zero stalls).
class WebGLTimerQueryRing {
  constructor(gl = null, { capacity = 5, disabled = false } = {}) {
    this.capacity = Math.max(1, capacity | 0);
    this.gl = null;
    this.ext = null;
    this.isWebGL2 = false;
    this.supported = false;
    this.disabled = Boolean(disabled);
    this._pending = [];
    this._activeQuery = null;
    this.gpuMs = 0;
    this.lastRawGpuMs = 0;
    this.cpuMs = 0;
    this.hasSample = false;
    this.timingSource = 'cpu-ema';
    this.disjointCount = 0;
    if (gl) this.attach(gl, { disabled });
  }

  attach(gl, { disabled = false } = {}) {
    this.reset();
    this.gl = gl || null;
    this.disabled = Boolean(disabled);
    this.ext = null;
    this.isWebGL2 = false;
    this.supported = false;
    if (!gl || this.disabled) return false;
    try {
      const ext2 = gl.getExtension('EXT_disjoint_timer_query_webgl2');
      if (ext2 && typeof gl.createQuery === 'function' && typeof gl.beginQuery === 'function' && typeof gl.getQueryParameter === 'function') {
        this.ext = ext2;
        this.isWebGL2 = true;
        this.supported = true;
        return true;
      }
      const ext1 = gl.getExtension('EXT_disjoint_timer_query');
      if (ext1 && typeof ext1.createQueryEXT === 'function' && typeof ext1.beginQueryEXT === 'function' && typeof ext1.getQueryObjectEXT === 'function') {
        this.ext = ext1;
        this.isWebGL2 = false;
        this.supported = true;
        return true;
      }
    } catch {}
    return false;
  }

  _deleteQuery(q) {
    if (!q || !this.gl || !this.ext) return;
    try {
      if (this.isWebGL2) this.gl.deleteQuery?.(q);
      else this.ext.deleteQueryEXT?.(q);
    } catch {}
  }

  poll() {
    if (!this.supported || !this.gl || !this.ext) return;
    const gl = this.gl;
    const ext = this.ext;
    let disjoint = false;
    try {
      disjoint = Boolean(gl.getParameter(ext.GPU_DISJOINT_EXT));
    } catch {}
    if (disjoint) {
      this.disjointCount += 1;
      for (let i = 0; i < this._pending.length; i++) this._deleteQuery(this._pending[i]);
      this._pending.length = 0;
      return;
    }
    const availEnum = this.isWebGL2 ? gl.QUERY_RESULT_AVAILABLE : ext.QUERY_RESULT_AVAILABLE_EXT;
    const resultEnum = this.isWebGL2 ? gl.QUERY_RESULT : ext.QUERY_RESULT_EXT;
    while (this._pending.length > 0) {
      const q = this._pending[0];
      let available = false;
      try {
        available = Boolean(this.isWebGL2
          ? gl.getQueryParameter(q, availEnum)
          : ext.getQueryObjectEXT(q, availEnum));
      } catch {
        this._pending.shift();
        this._deleteQuery(q);
        continue;
      }
      if (!available) break;
      this._pending.shift();
      let ns = 0;
      try {
        ns = Number(this.isWebGL2
          ? gl.getQueryParameter(q, resultEnum)
          : ext.getQueryObjectEXT(q, resultEnum));
      } catch {}
      this._deleteQuery(q);
      const ms = ns * 1e-6;
      if (Number.isFinite(ms) && ms >= 0 && ms < 2000) {
        this.lastRawGpuMs = ms;
        this.gpuMs = this.hasSample ? (this.gpuMs * 0.8 + ms * 0.2) : ms;
        this.hasSample = true;
        this.timingSource = 'gpu-timer';
      }
    }
  }

  begin() {
    this.poll();
    if (!this.supported || !this.gl || !this.ext || this._activeQuery) return false;
    if (this._pending.length >= this.capacity) return false;
    try {
      const q = this.isWebGL2 ? this.gl.createQuery() : this.ext.createQueryEXT();
      if (!q) return false;
      if (this.isWebGL2) this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
      else this.ext.beginQueryEXT(this.ext.TIME_ELAPSED_EXT, q);
      this._activeQuery = q;
      return true;
    } catch {
      return false;
    }
  }

  end() {
    if (!this._activeQuery || !this.gl || !this.ext) return;
    const q = this._activeQuery;
    this._activeQuery = null;
    try {
      if (this.isWebGL2) this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      else this.ext.endQueryEXT(this.ext.TIME_ELAPSED_EXT);
      this._pending.push(q);
    } catch {
      this._deleteQuery(q);
    }
  }

  recordCpu(cpuMs) {
    if (!Number.isFinite(cpuMs) || cpuMs < 0) return;
    this.cpuMs = this.cpuMs > 0 ? (this.cpuMs * 0.8 + cpuMs * 0.2) : cpuMs;
    if (!this.hasSample) this.timingSource = 'cpu-ema';
  }

  reset() {
    if (this._activeQuery) {
      try {
        if (this.isWebGL2) this.gl?.endQuery?.(this.ext?.TIME_ELAPSED_EXT);
        else this.ext?.endQueryEXT?.(this.ext?.TIME_ELAPSED_EXT);
      } catch {}
      this._deleteQuery(this._activeQuery);
      this._activeQuery = null;
    }
    for (let i = 0; i < this._pending.length; i++) this._deleteQuery(this._pending[i]);
    this._pending.length = 0;
    this.gpuMs = 0;
    this.lastRawGpuMs = 0;
    this.hasSample = false;
    this.timingSource = 'cpu-ema';
  }
}

export class SonoraWebGLEngine {
  static registerArchivedShaders(shaderMap) {
    if (!shaderMap || typeof shaderMap !== 'object') return 0;
    let added = 0;
    for (const [k, v] of Object.entries(shaderMap)) {
      if (typeof v === 'string' && v.length > 0) {
        _archivedWebGLShaders[k] = v;
        added++;
      }
    }
    return added;
  }

  static getCommonShaderDeps() {
    return { COMMON_HEADER, VOXEL_STRAND_GLSL };
  }

  static hasShader(mode) {
    return Boolean(mode === 'custom' || SHADERS[mode] || _archivedWebGLShaders[mode]);
  }

  constructor(hostEl, opts = {}) {
    this.hostEl = hostEl;
    this.offscreen = Boolean(opts.offscreen);
    this._fixedWidth = Number(opts.width) || 0;
    this._fixedHeight = Number(opts.height) || 0;
    this.canvas = null;
    this.gl = null;
    this.programs = {};
    this.shaders = [];
    this.mode = 'holoVoxonDome3d';
    this.active = false;
    this.isMounted = false;
    this.isLight = false;
    this.showEqLine = true;
    this.quality = 1.5; // Crisp 4K-equivalent HiDPI supersampling by default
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
    this._accumFlow = 0;
    this.stageExposure = 1.0;
    this.stageBloom = 1.0;
    this.stageRig = 0;
    this.colorTintRgb = [1, 1, 1];
    this.colorTintStrength = 0;
    this.ballistics = new AudioBallisticsDriver(SCALE_TIERS.TIER_3_OPTICAL);
    this.timerRing = new WebGLTimerQueryRing(null, { capacity: 5 });
    this._drawCalls = 0;
    this._triangles = 0;
  }

  setStageLighting(exposure = 1.0, bloom = 1.0, rigIdx = 0) {
    this.stageExposure = Math.max(0.5, Math.min(1.65, Number(exposure) || 1.0));
    this.stageBloom = Math.max(0.0, Math.min(1.6, Number.isFinite(Number(bloom)) ? Number(bloom) : 1.0));
    this.stageRig = Number(rigIdx) || 0;
    this._lastSoftMode = null;
  }

  setShowEqLine(on) {
    this.showEqLine = Boolean(on);
    this._lastSoftMode = null;
  }

  setColorTint(hex = null, strength = 0) {
    const s = hex ? Math.max(0, Math.min(0.85, Number(strength) || 0)) : 0;
    this.colorTintStrength = s;
    this._lastSoftMode = null;
    if (hex && typeof hex === 'string' && s > 0.001) {
      let h = hex.trim().replace('#', '');
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      const n = parseInt(h, 16);
      if (!Number.isNaN(n) && h.length === 6) {
        this.colorTintRgb = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
        return;
      }
    }
    this.colorTintRgb = [1, 1, 1];
    this.colorTintStrength = 0;
  }

  _buildCustomFragSource(rawCode) {
    let body = String(rawCode || '').trim();
    if (!body) {
      return COMMON_HEADER + `
/*__SONORA_USER_GLSL__*/
void main() {
  vec2 suv = gl_FragCoord.xy / max(vec2(1.0), uRes);
  vec2 p = fitUv(1.15);
  float r = length(p);
  float ang = atan(p.y, p.x);

  // Obsidian studio backdrop with restrained depth glow
  vec3 col = mix(vec3(0.004, 0.007, 0.016), vec3(0.009, 0.016, 0.036), exp(-r * r * 1.4));

  // Rotating polar aperture grid using extension-safe aaLineDeriv()
  vec2 rp = rot2(uFlow * 0.08 + uCam.x * 0.35) * p;
  float gridVal = min(abs(fract(rp.x * 3.0 + 0.5) - 0.5), abs(fract(rp.y * 3.0 + 0.5) - 0.5));
  float gridLine = aaLineDeriv(gridVal, 1.05) * exp(-r * r * 0.72) * (0.09 + uPunchGroove * 0.08);
  col += vec3(0.08, 0.42, 0.85) * gridLine;

  // Concentric harmonic rings sculpted by FFT, waveform, and uPunchGroove
  float uSpec = abs(ang) / 3.14159265;
  float spec = fft(clamp(uSpec * 0.85 + 0.04, 0.02, 0.96));
  float wv = wave(clamp(uSpec * 0.92 + 0.04, 0.02, 0.96));
  float rBase = 0.38 + uPunchGroove * 0.075 + spec * 0.085 + wv * 0.025;
  float ringInner = aaLineDeriv(r - rBase, 1.45);
  float ringOuter = aaLineDeriv(r - (rBase + 0.14 + uFastTransient * 0.04), 1.05);

  // Traveling transient impulse shockwave ring (signed-safe square)
  float shockR = fract(uTime * 0.48) * 1.35;
  float dShock = (r - shockR) * 12.0;
  float shockMask = exp(-dShock * dShock) * (0.16 + uFastTransient * 0.95);
  float shockEdge = aaLineDeriv(r - shockR, 1.2) * (0.10 + uFastTransient * 0.72);

  // 64 continuous radial harmonic ticks around the optical aperture (no seam at -PI/PI)
  float tickWave = sin((ang + uFlow * 0.04) * 32.0);
  float tickLine = aaLineDeriv(tickWave, 1.1);
  float tickLen = smoothstep(rBase + 0.02, rBase + 0.035, r)
    * (1.0 - smoothstep(rBase + 0.055 + spec * 0.16 + uFastTransient * 0.06, rBase + 0.075 + spec * 0.16 + uFastTransient * 0.06, r));

  vec3 cCyan = vec3(0.10, 0.82, 1.25);
  vec3 cViolet = vec3(0.55, 0.24, 1.15);
  vec3 cHot = vec3(1.55, 1.18, 0.65);
  vec3 ringTint = mix(cCyan, cViolet, 0.5 + 0.5 * sin(ang * 2.0 - uTime * 0.6));

  col += ringTint * (ringInner * (0.68 + uPunchGroove * 0.45 + uFastTransient * 0.55) + ringOuter * 0.36);
  col += mix(cCyan, cHot, clamp(uFastTransient * 0.85, 0.0, 1.0)) * (tickLine * tickLen * (0.42 + spec * 0.75) + shockEdge * 0.65);
  col += cCyan * exp(-abs(r - rBase) * 16.0) * (0.14 + uPunchGroove * 0.18 + uFastTransient * 0.28);
  col += cViolet * shockMask * 0.14;

  // Horizon axis hairline
  float axis = aaLineDeriv(p.y + uCam.y * 0.12, 0.9) * exp(-abs(p.x) * 0.95) * (0.16 + uFastTransient * 0.24);
  col += cCyan * axis;

  col = glslSmoothEqOverlay(suv, col, vec3(0.22, 0.86, 1.0));
  gl_FragColor = vec4(acesToneMap(col) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`;
    }
    body = body.replace(/^\s*precision\s+(lowp|mediump|highp)\s+float\s*;\s*$/gm, '');

    const headerWithCompat = COMMON_HEADER + `
#define iResolution vec3(uRes, 1.0)
#define iTime uTime
#define iMouse vec4((uCam * 0.5 + 0.5) * uRes, 0.0, 0.0)
/*__SONORA_USER_GLSL__*/`;
    if (/void\s+mainImage\s*\(/.test(body) && !/void\s+main\s*\(/.test(body)) {
      return `${headerWithCompat}\n${body}\nvoid main() {\n  vec4 c = vec4(0.0);\n  mainImage(c, gl_FragCoord.xy);\n  gl_FragColor = vec4(acesToneMap(max(vec3(0.0), c.rgb)), 1.0);\n}\n`;
    }
    return `${headerWithCompat}\n${body}\n`;
  }

  setCustomShader(rawCode) {
    const candidateBody = String(rawCode || '');
    const fullSrc = this._buildCustomFragSource(candidateBody);

    if (!this.isMounted || !this.gl) {
      this.customBody = candidateBody;
      SHADERS.custom = fullSrc;
      this._lastSoftMode = null;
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
    this._lastSoftMode = null;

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
      uFastTransient: gl.getUniformLocation(prog, 'uFastTransient'),
      uPunchGroove: gl.getUniformLocation(prog, 'uPunchGroove'),
      uMacroEnvelope: gl.getUniformLocation(prog, 'uMacroEnvelope'),
      uLight: gl.getUniformLocation(prog, 'uLight'),
      uShowEqLine: gl.getUniformLocation(prog, 'uShowEqLine'),
      uStage: gl.getUniformLocation(prog, 'uStage'),
      uTint: gl.getUniformLocation(prog, 'uTint'),
      uAudio: gl.getUniformLocation(prog, 'uAudio'),
    };
    return { ok: true };
  }

  _initGpuResources() {
    const gl = this.gl;
    if (!gl) return;
    try { gl.getExtension('OES_standard_derivatives'); } catch {}
    this.programs = {};
    this.shaders = [];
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

    this.timerRing.attach(gl, { disabled: this._detectSoftwareGl() });
  }

  mount(mode = 'holoVoxonDome3d') {
    this.mode = mode;
    this._lastSoftMode = null;
    if (!this.isMounted) {
      try {
        const acquired = acquireSafeWebGL1Context(
          () => {
            const c = document.createElement('canvas');
            if (this.offscreen) {
              c.width = this._fixedWidth || 260;
              c.height = this._fixedHeight || 114;
            }
            return c;
          },
          { preserveDrawingBuffer: this.offscreen }
        );
        if (!acquired) {
          if (this.offscreen) this.supported = false;
          return false;
        }
        const { canvas, gl } = acquired;
        if (!this.offscreen) {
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
        this.gl = gl;
        this._isSoftwareGl = undefined;
        this._initGpuResources();

        canvas.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          this.timerRing.reset();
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
        this.supported = true;
        if (!this.offscreen) this._attachOrbitDrag(canvas);
      } catch {
        if (this.offscreen) this.supported = false;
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

  /**
   * Pauses WebGL rendering while keeping the persistent WebGL context & compiled
   * shaders warm across rapid engine switches (prevents WebGL context exhaustion).
   */
  suspend() {
    this.active = false;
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
      this.timerRing.reset();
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
    if (Object.prototype.hasOwnProperty.call(this.programs, mode)) {
      return this.programs[mode];
    }
    if (mode === 'custom' && !SHADERS.custom) {
      SHADERS.custom = this._buildCustomFragSource(this.customBody);
    }
    const fragSrc = SHADERS[mode] || _archivedWebGLShaders[mode] || null;
    if (!fragSrc) {
      // Do not cache null for unbundled/unloaded archive shaders so later registration compiles cleanly.
      return null;
    }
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
      console.error(`[Sonora WebGL] Fragment shader compile failed for "${mode}":`, gl.getShaderInfoLog(fs));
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
      console.error(`[Sonora WebGL] Program link failed for "${mode}":`, gl.getProgramInfoLog(prog));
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
      uFastTransient: gl.getUniformLocation(prog, 'uFastTransient'),
      uPunchGroove: gl.getUniformLocation(prog, 'uPunchGroove'),
      uMacroEnvelope: gl.getUniformLocation(prog, 'uMacroEnvelope'),
      uLight: gl.getUniformLocation(prog, 'uLight'),
      uShowEqLine: gl.getUniformLocation(prog, 'uShowEqLine'),
      uStage: gl.getUniformLocation(prog, 'uStage'),
      uTint: gl.getUniformLocation(prog, 'uTint'),
      uAudio: gl.getUniformLocation(prog, 'uAudio'),
    };
    return this.programs[mode];
  }

  setQuality(scale) {
    this.quality = Math.max(0.5, Math.min(2.5, Number(scale) || 1.5));
    this._lastSoftMode = null;
    if (this.isMounted) this.resize();
  }

  setTheme(isLight) {
    this.isLight = !!isLight;
    this._lastSoftMode = null;
  }

  _detectSoftwareGl() {
    if (this._isSoftwareGl !== undefined) return this._isSoftwareGl;
    if (!this.gl) return false;
    let rendererStr = String(this.gl.getParameter(this.gl.RENDERER) || '');
    try {
      const dbg = this.gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        rendererStr += ' ' + String(this.gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
      }
    } catch (_) {}
    this._isSoftwareGl = /swiftshader|llvmpipe|software|mesa offscreen|subzero/i.test(rendererStr);
    return this._isSoftwareGl;
  }

  resize() {
    if (!this.isMounted || !this.gl || !this.canvas) return;
    let w, h;
    if (this.offscreen) {
      w = Math.max(1, this._fixedWidth || this.canvas.width || 448);
      h = Math.max(1, this._fixedHeight || this.canvas.height || 252);
    } else {
      const isSoftware = this._detectSoftwareGl();
      const rect = this.hostEl.getBoundingClientRect();
      const baseW = Math.max(1, rect.width);
      const baseH = Math.max(1, rect.height);
      const maxDpr = isSoftware ? 0.60 : (baseW >= 3840 ? 1.5 : 2.0);
      const targetScale = isSoftware
        ? 0.60
        : Math.min(window.devicePixelRatio || 1, maxDpr) * Math.min(1.25, this.quality);
      const capW = Math.max(baseW, 3840) / baseW;
      const capH = Math.max(baseH, 2160) / baseH;
      const minDpr = isSoftware ? 0.45 : 1.0;
      const dpr = Math.max(minDpr, Math.min(targetScale, maxDpr, capW, capH));
      w = Math.max(1, Math.floor(baseW * dpr));
      h = Math.max(1, Math.floor(baseH * dpr));
    }
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.gl.viewport(0, 0, w, h);
    this._lastSoftMode = null;
  }

  renderForSnapshot() {
    if (this.isMounted && this.active && this.gl) {
      if (!this.canvas || this.canvas.width < 2 || this.canvas.height < 2) this.resize();
      this._lastSoftMode = null;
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
    this.ballistics.reset(timeSec);
    this._lastSoftMode = null;
    this.render(data || this._snapFallback, this.startTime + timeSec * 1000, 0.016);
    return this.canvas;
  }

  setBallisticsMode(mode) {
    const next = this.ballistics.setResponseMode?.(mode);
    this._lastSoftMode = null;
    return next;
  }

  getPerfTelemetry() {
    return {
      gpuMs: Number((this.timerRing.hasSample ? this.timerRing.gpuMs : 0).toFixed(3)),
      cpuMs: Number(this.timerRing.cpuMs.toFixed(3)),
      timingSource: this.timerRing.timingSource,
      qualityLevel: Number(this.quality.toFixed(2)),
      drawCalls: this._drawCalls,
      triangles: this._triangles,
    };
  }

  render(data, nowMs, dt = 0.01667, opts = null) {
    if (!this.active || !this.isMounted || !this.gl) return;
    if (!this.offscreen && this._detectSoftwareGl()) {
      if (!(opts && opts.force) && this._lastSoftMode === this.mode && (nowMs - (this._lastSoftRenderMs || 0)) < 360) {
        return;
      }
      this._lastSoftMode = this.mode;
      this._lastSoftRenderMs = nowMs;
    }
    const p = this._ensureShader(this.mode);
    if (!p) return;
    this._lastData = data;
    const gl = this.gl;
    const frameStart = performance.now();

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
        const rawF = sFloat[i0] + (sFloat[i1] - sFloat[i0]) * frac;
        fv = Number.isFinite(rawF) ? ((rawF * 255 + 0.5) | 0) : 0;
        if (fv < 0) fv = 0; else if (fv > 255) fv = 255;
      } else {
        const bIdx = eb < fMax ? (eb | 0) : fMax;
        fv = f[bIdx] || 0;
      }
      ad32[i] = 0xff000000 | (fv << 16) | (fv << 8) | fv;

      const wIdx = WAVE_IDX_LUT[i];
      const rawW = tL[wIdx < tMax ? wIdx : tMax];
      let wv = Number.isFinite(rawW) ? (((rawW * 0.5 + 0.5) * 255) | 0) : 128;
      if (wv < 0) wv = 0;
      else if (wv > 255) wv = 255;
      ad32[AUDIO_TEX_W + i] = 0xff000000 | (wv << 16) | (wv << 8) | wv;
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.audioTex);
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
    const b = this.ballistics.update(data, safeDt);
    const safeBass = Number.isFinite(data.bass) ? Math.max(0, Math.min(2, data.bass)) : 0;
    const safeMid = Number.isFinite(data.mid) ? Math.max(0, Math.min(2, data.mid)) : 0;
    const safeHigh = Number.isFinite(data.high) ? Math.max(0, Math.min(2, data.high)) : 0;
    const safeRms = Number.isFinite(data.rmsLin) ? Math.max(0, data.rmsLin) : 0;
    const energy = Math.min(1, safeRms * 4.0);
    this._accumTime += safeDt;
    this._accumFlow += safeDt * (1.0 + b.punchGroove * 0.55 + b.fastTransient * 0.40);
    gl.uniform2f(p.uRes, this.canvas.width, this.canvas.height);
    gl.uniform2f(p.uCam, this.camX, this.camY);
    gl.uniform1f(p.uTime, this._accumTime);
    if (p.uFlow) gl.uniform1f(p.uFlow, this._accumFlow);
    gl.uniform1f(p.uBass, safeBass);
    gl.uniform1f(p.uMid, safeMid);
    gl.uniform1f(p.uHigh, safeHigh);
    gl.uniform1f(p.uEnergy, energy);
    if (p.uFastTransient) gl.uniform1f(p.uFastTransient, b.fastTransient);
    if (p.uPunchGroove) gl.uniform1f(p.uPunchGroove, b.punchGroove);
    if (p.uMacroEnvelope) gl.uniform1f(p.uMacroEnvelope, b.macroEnvelope);
    gl.uniform1f(p.uLight, this.isLight ? 1.0 : 0.0);
    if (p.uShowEqLine) gl.uniform1f(p.uShowEqLine, this.showEqLine ? 1.0 : 0.0);
    if (p.uStage) gl.uniform3f(p.uStage, this.stageExposure, this.stageBloom, this.stageRig);
    if (p.uTint) gl.uniform4f(p.uTint, this.colorTintRgb[0], this.colorTintRgb[1], this.colorTintRgb[2], this.colorTintStrength);

    const timerStarted = this.timerRing.begin();
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (timerStarted) this.timerRing.end();
    this._drawCalls = 1;
    this._triangles = 2;
    this.timerRing.recordCpu(performance.now() - frameStart);
  }
}
