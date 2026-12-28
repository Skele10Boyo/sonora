// Sonora — On-Demand Zero-Waste 3D Graphics & Visual Environments Engine
// Strictly dormant (0 MB VRAM, 0% GPU, no WebGL context) until the user opens a 3D World.
// 100% real-time procedural GLSL shaders — zero static background photos or plates.
import { buildTopoShaders } from './topo-shaders.js';
import { buildOpticalMatrixShaders } from './optical-matrix-shaders.js';
import {
  acquireSafeWebGL1Context,
  isWebGLContextUsable,
  patchShaderPrecisionFormat,
} from './webgl-context-guard.js';
import { AudioBallisticsDriver, SCALE_TIERS } from './audio-ballistics.js';
import { validateGlslSource, formatShaderCompileError } from './glsl-stdlib.js';
import { getSdkWebglShader, getPresetOpticalOverrides } from './preset-sdk.js';
import { getPresetMacros, getMacroValues } from './preset-macros.js';

const VERT_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const VERT_SRC_GL2 = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const HEADER_ROT2_BLOCK = `mat2 rot2(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}`;

const COMMON_UNIFORMS_AND_HELPERS = `uniform vec2 uRes;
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
uniform float uDownbeatPulse;
uniform float uBeatPhase;
uniform float uLight;
uniform float uShowEqLine;
uniform vec3 uStage;
uniform vec4 uTint;
uniform vec4 uMacros;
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
float note84(float x) {
  return texture2D(uAudio, vec2(clamp(x, 0.0, 1.0), 0.25)).g;
}
float azimuth16(float x) {
  return texture2D(uAudio, vec2(clamp(x, 0.0, 1.0), 0.25)).b * 2.0 - 1.0;
}`;

const COMMON_POST_DERIV_LIB = `vec3 glslSmoothEqOverlay(vec2 uv, vec3 col, vec3 tint) {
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
${HEADER_ROT2_BLOCK}`;

const COMMON_NOISE_LIB = `float hash(vec2 p) {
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

const COMMON_HEADER = `#ifdef GL_OES_standard_derivatives
#extension GL_OES_standard_derivatives : enable
#endif
precision highp float;
varying vec2 vUv;
${COMMON_UNIFORMS_AND_HELPERS}
float aaLineDeriv(float v, float widthPx) {
#ifdef GL_OES_standard_derivatives
  float d = max(1e-5, length(vec2(dFdx(v), dFdy(v))));
  return 1.0 - smoothstep(widthPx * 0.45 * d, (widthPx * 0.55 + 1.0) * d, abs(v));
#else
  float d = 1.5 / max(320.0, min(uRes.x, uRes.y));
  return 1.0 - smoothstep(widthPx * 0.45 * d, (widthPx * 0.55 + 1.0) * d, abs(v));
#endif
}
${COMMON_POST_DERIV_LIB}
${COMMON_NOISE_LIB}`;

const COMMON_HEADER_GL2 = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 sonoraFragColor;
#define texture2D texture
#define gl_FragColor sonoraFragColor
${COMMON_UNIFORMS_AND_HELPERS}
float aaLineDeriv(float v, float widthPx) {
  float d = max(1e-5, length(vec2(dFdx(v), dFdy(v))));
  return 1.0 - smoothstep(widthPx * 0.45 * d, (widthPx * 0.55 + 1.0) * d, abs(v));
}
${COMMON_POST_DERIV_LIB}
${COMMON_NOISE_LIB}`;

function stripDuplicateRot2(src) {
  return src.replace(HEADER_ROT2_BLOCK, '// rot2 provided by <sonora/math>\n\n\n');
}

function upgradeFragSourceForTarget(src, isWebGL2) {
  if (!src || !isWebGL2) return src;
  if (src.startsWith(COMMON_HEADER)) {
    return COMMON_HEADER_GL2 + src.slice(COMMON_HEADER.length);
  }
  return src;
}


// Shared 3D Suspended Micro-LED Strand Curtain Optics (18 staggered depth planes, anti-aliased discrete diode cores,
// controlled optical DOF bokeh halos, whisper-thin vertical tensioned wire glint & wide horizontal/ultrawide framing)
const VOXEL_STRAND_GLSL = `
float vxGyroid(vec3 p) {
  float g1 = dot(sin(p), cos(p.yzx));
  float g2 = dot(sin(p * 1.93 + vec3(1.4, 2.7, 0.9)), cos(p.zxy * 1.93));
  return (g1 * 0.65 + g2 * 0.35) * 0.34 + 0.5;
}
void vxSetupCameraAt(vec2 fragCoord, out vec3 ro, out vec3 rd, out float spanX, float camDist) {
  vec2 uv = (fragCoord - 0.5 * uRes) / max(1.0, uRes.y);
  float hw = glHalfW();
  spanX = clamp(hw * 2.08, 1.75, 4.30);
  // Stationary Studio Camera Lock: fixed sculptural yaw & pitch (aspect-adaptive framing only)
  float yaw = 0.14;
  float pitch = 0.065;
  ro = vec3(sin(yaw) * camDist, pitch * 1.25, cos(yaw) * camDist);
  vec3 ta = vec3(0.0, 0.0, 0.0);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  rd = normalize(uv.x * uu + uv.y * vv + 1.42 * ww);
}
void vxSetupCamera(out vec3 ro, out vec3 rd, out float spanX, float yawAmp, float camDist) {
  vxSetupCameraAt(gl_FragCoord.xy, ro, rd, spanX, camDist);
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
  float cellEdge = max(abs(hp.x - node.x) / 0.041, abs(hp.y - node.y) / 0.0255);
  float cellWin = 1.0 - smoothstep(0.54, 0.98, cellEdge);
  halo *= cellWin;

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

// Active inline WebGL1 shaders kept eagerly.
const SHADERS = {
  // 43. HELIX STRAND RIBBON · VOLUMETRIC LED — 4x RGSS Stationary Double-Helix Silk Matrix
  holoVoxelRibbon3d: COMMON_HEADER + VOXEL_STRAND_GLSL + `
// Silky-smooth continuous 60-240 Hz analytical advection bokeh & dust field
// Zero grid quantization (no colIdx/rowIdx snapping) and zero time-quantized stepping.
vec3 vxContinuousBokeh(vec2 uv, float spanX, float t, float flow, float beat, float beatPhase, float trans, float groove) {
  vec3 dustCol = vec3(0.0);
  float phaseSin = 0.5 + 0.5 * sin(beatPhase * 6.2831853);
  float px = 1.4 / max(320.0, uRes.y);
  for (int layer = 0; layer < 3; layer++) {
    float fl = float(layer);
    float depthScale = mix(0.55, 1.0, fl * 0.5);
    float baseSpeed = mix(0.042, 0.115, fl * 0.5);
    float baseRadius = mix(0.030, 0.009, fl * 0.5);
    float intensity = mix(0.11, 0.34, fl * 0.5);
    vec3 tint = mix(vec3(0.05, 0.36, 0.88), vec3(0.24, 0.88, 1.00), fl * 0.5);
    for (int k = 0; k < 10; k++) {
      float fk = float(k);
      vec2 sd = hash22(vec2(fk * 13.7 + fl * 41.3 + 2.1, fl * 19.9 + fk * 7.3 + 5.7));
      float speed = baseSpeed * (0.72 + sd.y * 0.68);
      // Pure C1-continuous floating-point advection (never quantized or floor-snapped)
      float life = fract(sd.x + flow * speed * 0.48 + t * speed * 0.52);
      float env = sin(3.14159265 * life);
      env = env * env;
      float travelX = (life - 0.5) * (spanX * 2.15) * (sd.y > 0.5 ? 1.0 : -1.0);
      float baseY = (sd.y - 0.5) * 0.96;
      float driftY = sin(t * (0.48 + sd.x * 0.52) + fk * 2.39996 + fl * 1.4) * (0.048 + 0.025 * depthScale);
      float driftX = cos(t * (0.34 + sd.y * 0.42) + fk * 1.61803) * 0.022;
      vec2 pos = vec2(travelX + driftX, baseY + driftY);

      vec2 diff = uv - pos;
      float d2 = dot(diff, diff);
      float rad = max(px * 1.6, baseRadius * (0.74 + 0.52 * sd.x + 0.14 * groove + 0.12 * beat));
      float rad2 = rad * rad;
      float bokeh = exp(-d2 / max(1e-6, rad2));
      float core = exp(-d2 / max(1e-6, rad2 * 0.18));
      float twinkle = 0.62 + 0.38 * sin(t * (2.1 + sd.y * 2.6 + fl * 0.7) + sd.x * 43.21 + fk * 3.17);
      float energy = (0.58 + uHigh * 0.55 + trans * 0.65 + beat * 0.38 + phaseSin * 0.10) * twinkle;
      vec3 moteCol = mix(tint, vec3(0.86, 0.97, 1.00), core * 0.65);
      dustCol += moteCol * (bokeh * 0.48 + core * 0.72) * env * intensity * energy;
    }
  }
  return dustCol;
}
vec3 evalVoxelRibbon(vec2 fragCoord) {
  vec2 uv = (fragCoord - 0.5 * uRes) / max(1.0, uRes.y);
  float t = uTime;
  vec3 ro, rd;
  float spanX;
  vxSetupCameraAt(fragCoord, ro, rd, spanX, 2.78);

  // Deeper true-black HDR void for crisp Color Tray tint separation
  float beat = uDownbeatPulse;
  float beatPhase = uBeatPhase;
  float snapTrans = uFastTransient;
  float snapGroove = uPunchGroove;
  float flow = t * 0.88 + uFlow * 0.44;
  vec3 col = vxBackdrop(uv, vec3(0.001, 0.005, 0.012), vec3(0.008, 0.048, 0.105) * (1.0 + beat * 0.28 + 0.08 * sin(beatPhase * 6.2831853)));
  col += vxContinuousBokeh(uv, spanX, t, flow, beat, beatPhase, snapTrans, snapGroove);
  float pitchX = 0.084;
  float pitchY = 0.052;
  float spanY = 0.90;
  float spanZ = 1.24;

  vec3 accum = vec3(0.0);
  float trans = 1.0;
  float invRdZ = 1.0 / (abs(rd.z) < 0.001 ? -0.001 : rd.z);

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

    // Primary & secondary octave twisting 3D double-helix silk ribbons
    float phase = nx * 1.68 - flow * 1.05;
    float harm = sin(nx * 3.85 + flow * 0.62) * (0.045 + uMid * 0.035);
    float radAmp = 0.34 + spec * 0.24 + snapGroove * 0.16 + snapTrans * 0.10 + beat * 0.055;
    float y1 = sin(phase) * radAmp + harm + wv * 0.065;
    float z1 = cos(phase) * (0.64 + uMid * 0.16);
    float y2 = sin(phase + 3.14159) * radAmp - harm - wv * 0.065;
    float z2 = cos(phase + 3.14159) * (0.64 + uMid * 0.16);

    // Dual-octave translucent acoustic silk membrane threading through helix core
    float sheetY = sin(nx * 1.15 + zk * 1.55 - flow * 0.72) * (0.14 + spec * 0.16)
                 + cos(nx * 2.65 - zk * 2.30 + flow * 0.92) * (0.04 + uHigh * 0.04);
    float silk = exp(-pow((ny - sheetY) / (0.058 + spec * 0.042), 2.0)) * exp(-abs(zk) * 1.18) * 0.54;

    float dR1 = length(vec2((ny - y1) * 1.18, (zk - z1) * 0.85));
    float dR2 = length(vec2((ny - y2) * 1.18, (zk - z2) * 0.85));
    float thick = 0.118 + spec * 0.056 + snapGroove * 0.018 + beat * 0.012;
    float rib1 = exp(-pow(dR1 / thick, 2.0));
    float rib2 = exp(-pow(dR2 / thick, 2.0));

    // Crisp harmonic phase-rungs snapping cleanly on fast transients & downbeats
    float rungMask = smoothstep(0.75, 0.97, abs(sin(nx * 4.85 - flow * 1.05)));
    float dLine = abs(ny - mix(y1, y2, clamp((zk - z1) / (z2 - z1 + 0.001), 0.0, 1.0)));
    float zSpan = smoothstep(min(z1, z2) - 0.05, min(z1, z2) + 0.04, zk) * smoothstep(max(z1, z2) + 0.05, max(z1, z2) - 0.04, zk);
    float rung = exp(-dLine * 22.0) * rungMask * zSpan * (0.36 + uMid * 0.60 + snapTrans * 0.65 + beat * 0.28);

    // Continuous smooth traveling micro-gleam along strands (zero discrete popping!)
    float gMod = vxGyroid(vec3(nx * 2.0 - flow * 0.5, ny * 2.2, zk * 1.8));
    float gFine = vxGyroid(vec3(nx * 4.2 + flow * 0.35, ny * 4.4, zk * 3.6));
    float microGleam = pow(max(1e-5, 0.5 + 0.5 * sin(nx * 6.4 - flow * 2.35 + zk * 3.1 + ny * 4.2)), 6.0) * (0.14 + uHigh * 0.22 + beat * 0.14);
    float rawVal = max(max(rib1, rib2), max(silk, rung)) * (0.68 + 0.26 * gMod + 0.14 * gFine) * (0.80 + spec * 0.52 + snapGroove * 0.30 + snapTrans * 0.36 + beat * 0.18 + 0.05 * sin(beatPhase * 6.2831853));
    float val = clamp(pow(max(1e-5, smoothstep(0.16, 1.04, rawVal)), 1.42) * 1.24 + microGleam * max(rib1, rib2), 0.0, 1.38);

    // Glacial cyan-aqua on strand 1, royal sapphire-indigo on strand 2, diamond-white incandescent cores
    float mixStrand = rib2 / max(0.001, rib1 + rib2);
    vec3 colLo = mix(vec3(0.02, 0.78, 1.00), vec3(0.28, 0.36, 1.00), mixStrand);
    vec3 colHi = mix(vec3(0.78, 0.98, 1.00), vec3(0.92, 0.95, 1.00), mixStrand);
    float depthFade = mix(1.12, 0.24, fi);

    vec3 contrib = vxShadeBead(hp, node, tHit, 2.78, val, colLo, colHi, edgeFade, depthFade);
    accum += contrib * trans;
    trans *= (1.0 - clamp(val * 0.055 * edgeFade, 0.0, 0.24));
  }

  return col + accum * 0.86;
}
void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  // 4x Rotated-Grid Supersampled Anti-Aliasing (RGSS)
  vec3 col = 0.25 * (
    evalVoxelRibbon(gl_FragCoord.xy + vec2(-0.125, -0.375)) +
    evalVoxelRibbon(gl_FragCoord.xy + vec2( 0.375, -0.125)) +
    evalVoxelRibbon(gl_FragCoord.xy + vec2(-0.375,  0.125)) +
    evalVoxelRibbon(gl_FragCoord.xy + vec2( 0.125,  0.375))
  );
  col = glslSmoothEqOverlay(suv, col, vec3(0.38, 0.90, 1.0));
  gl_FragColor = vec4(acesToneMap(col * 1.12) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  ...buildTopoShaders(COMMON_HEADER),
  ...buildOpticalMatrixShaders(COMMON_HEADER),
};

const AUDIO_TEX_W = 256;
// Precomputed 256-texel sub-bin float audio texture LUTs (zero Math.pow per frame)
const FFT_BIN_LUT = new Float32Array(AUDIO_TEX_W);
const WAVE_IDX_LUT = new Uint16Array(AUDIO_TEX_W);
const NOTE84_LUT = new Float32Array(AUDIO_TEX_W);
const AZ16_LUT = new Float32Array(AUDIO_TEX_W);
for (let i = 0; i < AUDIO_TEX_W; i++) {
  const u = i / (AUDIO_TEX_W - 1);
  FFT_BIN_LUT[i] = 1 + Math.pow(u, 1.82) * 860;
  WAVE_IDX_LUT[i] = (u * 512) | 0;
  NOTE84_LUT[i] = u * 83;
  AZ16_LUT[i] = u * 15;
}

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
  static getCommonShaderDeps() {
    return { COMMON_HEADER, VOXEL_STRAND_GLSL };
  }

  static hasShader(mode) {
    return Boolean(SHADERS[mode]);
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
    this.mode = 'holoVoxelRibbon3d';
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
    this._onContextLost = null;
    this._onContextRestored = null;
    this.contextLossCount = 0;
    this._contextLost = false;
    this._wasActiveBeforeContextLoss = false;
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
    this.presetId = null;
    this.isWebGL2 = false;
    this._effectiveDpr = 1;
    this._macroScratch = new Float32Array([1, 1, 1, 1]);
  }

  setPresetId(id = null) {
    this.presetId = (typeof id === 'string' && id.trim()) ? id.trim() : null;
    this._lastSoftMode = null;
    return this.presetId;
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

  _initGpuResources() {
    const gl = this.gl;
    if (!gl) return;
    if (!this.isWebGL2) {
      try { gl.getExtension('OES_standard_derivatives'); } catch {}
    }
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

  mount(mode = 'holoVoxelRibbon3d', presetId = null) {
    this.mode = mode;
    if (presetId !== null && presetId !== undefined) {
      this.setPresetId(presetId);
    }
    this._lastSoftMode = null;
    if (!this.isMounted) {
      try {
        const glAttrs = {
          powerPreference: 'high-performance',
          antialias: false,
          alpha: false,
          stencil: false,
          depth: true,
          preserveDrawingBuffer: this.offscreen,
        };
        const makeCanvas = () => {
          const c = document.createElement('canvas');
          if (this.offscreen) {
            c.width = this._fixedWidth || 260;
            c.height = this._fixedHeight || 114;
          }
          return c;
        };
        let canvas = null;
        let gl = null;
        let isWebGL2 = false;
        try {
          const c2 = makeCanvas();
          const g2 = typeof c2.getContext === 'function' ? c2.getContext('webgl2', glAttrs) : null;
          if (isWebGLContextUsable(g2)) {
            patchShaderPrecisionFormat(g2);
            canvas = c2;
            gl = g2;
            isWebGL2 = true;
          }
        } catch {}
        if (!gl) {
          try {
            const c1 = makeCanvas();
            const g1 = typeof c1.getContext === 'function' ? c1.getContext('webgl', glAttrs) : null;
            if (isWebGLContextUsable(g1)) {
              patchShaderPrecisionFormat(g1);
              canvas = c1;
              gl = g1;
              isWebGL2 = false;
            }
          } catch {}
        }
        if (!gl) {
          const acquired = acquireSafeWebGL1Context(makeCanvas, { preserveDrawingBuffer: this.offscreen });
          if (!acquired) {
            if (this.offscreen) this.supported = false;
            return false;
          }
          canvas = acquired.canvas;
          gl = acquired.gl;
          isWebGL2 = false;
        }
        this.isWebGL2 = isWebGL2;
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

        this._onContextLost = (e) => {
          if (e && typeof e.preventDefault === 'function') e.preventDefault();
          this.contextLossCount += 1;
          this._contextLost = true;
          this._wasActiveBeforeContextLoss = Boolean(this.active);
          this.timerRing.reset();
          this._boundProg = null;
          this._lastSoftMode = null;
          this.active = false;
        };

        this._onContextRestored = () => {
          this._contextLost = false;
          this._initGpuResources();
          this._ensureShader(this.mode);
          this.resize();
          this._lastSoftMode = null;
          this.active = this._wasActiveBeforeContextLoss;
          if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
            try {
              window.dispatchEvent(new CustomEvent('sonora:webgl-context-restored', {
                detail: { engine: 'webgl', mode: this.mode, lossCount: this.contextLossCount },
              }));
            } catch {}
          }
        };

        canvas.addEventListener('webglcontextlost', this._onContextLost, false);
        canvas.addEventListener('webglcontextrestored', this._onContextRestored, false);

        this.startTime = performance.now();
        this.isMounted = true;
        this.supported = true;
        if (!this.offscreen) this._attachOrbitDrag(canvas);
      } catch {
        if (this.offscreen) this.supported = false;
        return false;
      }
    }

    this._ensureShader(this.mode);
    this.resize();
    this.active = true;
    return true;
  }

  simulateContextLossForTest() {
    if (!this.isMounted) return false;
    let ext = null;
    try {
      ext = this.gl?.getExtension?.('WEBGL_lose_context') || null;
    } catch {}
    if (ext && typeof ext.loseContext === 'function') {
      ext.loseContext();
      return true;
    }
    this._onContextLost?.({ preventDefault() {} });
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
      if (this._onContextLost) {
        this.canvas.removeEventListener?.('webglcontextlost', this._onContextLost, false);
        this._onContextLost = null;
      }
      if (this._onContextRestored) {
        this.canvas.removeEventListener?.('webglcontextrestored', this._onContextRestored, false);
        this._onContextRestored = null;
      }
      this.canvas.width = 1;
      this.canvas.height = 1;
      this.canvas.remove();
    }
    this._contextLost = false;
    this._wasActiveBeforeContextLoss = false;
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

  _compileProgramForSource(mode, fragSrc, { lineMap = null, store = true, fallbackLog = true } = {}) {
    if (!this.gl || !fragSrc) {
      return { ok: false, error: 'WebGL context or shader source unavailable.', diagnostics: [], entry: null };
    }
    const gl = this.gl;

    const vs = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vs, this.isWebGL2 ? VERT_SRC_GL2 : VERT_SRC);
    gl.compileShader(vs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(vs) || 'Vertex shader compile error';
      gl.deleteShader(vs);
      if (store) this.programs[mode] = null;
      return { ok: false, error: log, diagnostics: [{ line: 1, message: log }], entry: null };
    }

    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fs, fragSrc);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      const rawLog = gl.getShaderInfoLog(fs) || 'Fragment shader compile error';
      const formatted = formatShaderCompileError(gl, rawLog, fragSrc);
      if (fallbackLog) {
        console.error(`[Sonora WebGL] Fragment shader compile failed for "${mode}":`, formatted);
      }
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (store) this.programs[mode] = null;
      return {
        ok: false,
        error: formatted,
        diagnostics: String(formatted).split('\n').filter(Boolean).map((msg) => ({ message: msg })),
        entry: null,
      };
    }

    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const rawLog = gl.getProgramInfoLog(prog) || 'Program link error';
      const formatted = formatShaderCompileError(gl, rawLog, fragSrc);
      if (fallbackLog) {
        console.error(`[Sonora WebGL] Program link failed for "${mode}":`, formatted);
      }
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (store) this.programs[mode] = null;
      return {
        ok: false,
        error: formatted,
        diagnostics: String(formatted).split('\n').filter(Boolean).map((msg) => ({ message: msg })),
        entry: null,
      };
    }

    this.shaders.push(vs, fs);
    const entry = {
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
      uDownbeatPulse: gl.getUniformLocation(prog, 'uDownbeatPulse'),
      uBeatPhase: gl.getUniformLocation(prog, 'uBeatPhase'),
      uLight: gl.getUniformLocation(prog, 'uLight'),
      uShowEqLine: gl.getUniformLocation(prog, 'uShowEqLine'),
      uStage: gl.getUniformLocation(prog, 'uStage'),
      uTint: gl.getUniformLocation(prog, 'uTint'),
      uMacros: gl.getUniformLocation(prog, 'uMacros'),
      uAudio: gl.getUniformLocation(prog, 'uAudio'),
    };
    if (store) {
      if (this.programs[mode]?.prog && this.programs[mode].prog !== prog) {
        try { gl.deleteProgram(this.programs[mode].prog); } catch {}
      }
      this.programs[mode] = entry;
    }
    return { ok: true, error: null, diagnostics: [], entry };
  }

  compileCustomFragmentShader(mode, fragmentSource) {
    if (!fragmentSource || typeof fragmentSource !== 'string') {
      return { ok: false, error: 'Fragment shader source is empty.', diagnostics: [] };
    }
    const target = this.isWebGL2 ? 'webgl2' : 'webgl1';
    const linked = validateGlslSource(fragmentSource, { target });
    if (!linked.ok) {
      return {
        ok: false,
        error: (linked.errors || []).join('\n') || 'GLSL validation failed.',
        diagnostics: (linked.errors || []).map((msg) => ({ message: msg })),
      };
    }
    const baseHeader = this.isWebGL2 ? COMMON_HEADER_GL2 : COMMON_HEADER;
    const effectiveHeader = linked.includes.includes('sonora/math')
      ? stripDuplicateRot2(baseHeader)
      : baseHeader;
    const fullFrag = `${effectiveHeader}\n${linked.linkedCode}`;
    if (!this.gl) {
      return { ok: true, error: null, diagnostics: [], linkedSource: fullFrag };
    }
    // Compile cleanly without evicting the active working shader on failure
    const res = this._compileProgramForSource(mode, fullFrag, {
      lineMap: linked.lineMap,
      store: false,
      fallbackLog: false,
    });
    if (!res.ok) {
      return { ok: false, error: res.error, diagnostics: res.diagnostics };
    }
    if (this.programs[mode]?.prog) {
      try { this.gl.deleteProgram(this.programs[mode].prog); } catch {}
    }
    this.programs[mode] = res.entry;
    this._boundProg = null;
    this._lastSoftMode = null;
    return { ok: true, error: null, diagnostics: [] };
  }

  _ensureShader(mode) {
    if (!this.gl) return null;
    if (Object.prototype.hasOwnProperty.call(this.programs, mode)) {
      return this.programs[mode];
    }
    const target = this.isWebGL2 ? 'webgl2' : 'webgl1';
    let fragSrc = SHADERS[mode] || null;
    let lineMap = null;
    if (fragSrc) {
      fragSrc = upgradeFragSourceForTarget(fragSrc, this.isWebGL2);
      if (fragSrc.includes('#include <')) {
        const linked = validateGlslSource(fragSrc, { target });
        if (linked.ok) {
          fragSrc = linked.includes.includes('sonora/math')
            ? stripDuplicateRot2(linked.linkedCode)
            : linked.linkedCode;
          lineMap = linked.lineMap;
        } else {
          console.error(`[Sonora WebGL] Shader validation failed for "${mode}":`, linked.errors?.join('; '));
          this.programs[mode] = null;
          return null;
        }
      }
    } else {
      const customRaw = getSdkWebglShader(mode);
      if (typeof customRaw === 'string' && customRaw.trim()) {
        const linked = validateGlslSource(customRaw, { target });
        if (linked.ok) {
          const baseHeader = this.isWebGL2 ? COMMON_HEADER_GL2 : COMMON_HEADER;
          const effectiveHeader = linked.includes.includes('sonora/math')
            ? stripDuplicateRot2(baseHeader)
            : baseHeader;
          fragSrc = `${effectiveHeader}\n${linked.linkedCode}`;
          lineMap = linked.lineMap;
        } else {
          console.error(`[Sonora WebGL] Custom shader validation failed for "${mode}":`, linked.errors?.join('; '));
          this.programs[mode] = null;
          return null;
        }
      }
    }
    if (!fragSrc) {
      return null;
    }
    return this._compileProgramForSource(mode, fragSrc, { lineMap, store: true, fallbackLog: true }).entry;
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
      this._effectiveDpr = 1.0;
    } else {
      const isSoftware = this._detectSoftwareGl();
      const rect = this.hostEl.getBoundingClientRect();
      const baseW = Math.max(1, rect.width);
      const baseH = Math.max(1, rect.height);
      const rawDpr = window.devicePixelRatio || 1;
      const cap = isSoftware ? 0.60 : (baseW >= 3840 ? 1.0 : (baseW >= 3440 ? 1.25 : 1.5));
      const dpr = isSoftware
        ? Math.max(0.45, Math.min(0.60, rawDpr))
        : Math.min(Math.max(1.0, rawDpr), cap);
      this._effectiveDpr = dpr;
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
      effectiveWidth: this.canvas?.width || 0,
      effectiveHeight: this.canvas?.height || 0,
      effectiveDpr: Number((this._effectiveDpr ?? 1).toFixed(2)),
      isWebGL2: Boolean(this.isWebGL2),
    };
  }

  render(data, nowMs, dt = 0.01667, opts = null) {
    if (!this.active || !this.isMounted || !this.gl || this._contextLost) return;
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

    const safeDt = dt > 0.0002 && dt < 0.2 ? dt : 0.01667;
    const b = this.ballistics.update(data, safeDt);
    const bState = this.ballistics.state;

    const camAlpha = 1 - Math.exp(-(dt > 0.0005 && dt < 0.1 ? dt : 0.01667) * 14);
    this.camX += (this.targetCamX - this.camX) * camAlpha;
    this.camY += (this.targetCamY - this.camY) * camAlpha;

    const sFloat = data.specSmooth;
    const f = data.freqMain;
    const fMax = f.length - 1;
    const tL = data.timeL;
    const tMax = tL.length - 1;
    const notes84 = (data.notes84 && data.notes84.length >= 84)
      ? data.notes84
      : ((data.cqt?.notes84 && data.cqt.notes84.length >= 84)
        ? data.cqt.notes84
        : ((bState?.notes84 && bState.notes84.length >= 84) ? bState.notes84 : null));
    const nMax = notes84 ? notes84.length - 1 : 0;
    const az16 = (data.azimuth16 && data.azimuth16.length >= 16)
      ? data.azimuth16
      : ((data.cqt?.azimuth16 && data.cqt.azimuth16.length >= 16)
        ? data.cqt.azimuth16
        : ((bState?.azimuth16 && bState.azimuth16.length >= 16) ? bState.azimuth16 : null));
    const aMax = az16 ? az16.length - 1 : 0;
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
      let nv = 0;
      if (notes84) {
        const nb = NOTE84_LUT[i];
        const n0 = nb < nMax ? (nb | 0) : nMax;
        const n1 = n0 < nMax ? n0 + 1 : nMax;
        const nFrac = nb - (nb | 0);
        const rawN = notes84[n0] + (notes84[n1] - notes84[n0]) * nFrac;
        nv = Number.isFinite(rawN) ? ((rawN * 255 + 0.5) | 0) : 0;
        if (nv < 0) nv = 0; else if (nv > 255) nv = 255;
      }
      let av = 128;
      if (az16) {
        const ab = AZ16_LUT[i];
        const a0 = ab < aMax ? (ab | 0) : aMax;
        const a1 = a0 < aMax ? a0 + 1 : aMax;
        const aFrac = ab - (ab | 0);
        const rawA = az16[a0] + (az16[a1] - az16[a0]) * aFrac;
        av = Number.isFinite(rawA) ? (((rawA * 0.5 + 0.5) * 255 + 0.5) | 0) : 128;
        if (av < 0) av = 0; else if (av > 255) av = 255;
      }
      ad32[i] = 0xff000000 | (av << 16) | (nv << 8) | fv;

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

    const safeBass = Number.isFinite(data.bass) ? Math.max(0, Math.min(2, data.bass)) : 0;
    const safeMid = Number.isFinite(data.mid) ? Math.max(0, Math.min(2, data.mid)) : 0;
    const safeHigh = Number.isFinite(data.high) ? Math.max(0, Math.min(2, data.high)) : 0;
    const safeRms = Number.isFinite(data.rmsLin) ? Math.max(0, data.rmsLin) : 0;
    const rawDownbeat = Number.isFinite(data.downbeatPulse)
      ? data.downbeatPulse
      : (Number.isFinite(b?.downbeatPulse) ? b.downbeatPulse : (Number.isFinite(bState?.downbeatPulse) ? bState.downbeatPulse : 0));
    const rawBeatPhase = Number.isFinite(data.beatPhase)
      ? data.beatPhase
      : (Number.isFinite(b?.beatPhase) ? b.beatPhase : (Number.isFinite(bState?.beatPhase) ? bState.beatPhase : 0));
    const safeDownbeat = Number.isFinite(rawDownbeat) ? Math.max(0, Math.min(1, rawDownbeat)) : 0;
    const safeBeatPhase = Number.isFinite(rawBeatPhase) ? Math.max(0, Math.min(1, rawBeatPhase)) : 0;
    const energy = Math.min(1, safeRms * 4.0);
    this._accumTime += safeDt;
    this._accumFlow += safeDt * (1.0 + b.punchGroove * 0.55 + b.fastTransient * 0.40);
    gl.uniform2f(p.uRes, this.canvas.width, this.canvas.height);
    gl.uniform2f(p.uCam, this.camX, this.camY);
    gl.uniform1f(p.uTime, this._accumTime);
    if (p.uFlow) gl.uniform1f(p.uFlow, this._accumFlow);
    const optOv = getPresetOpticalOverrides(this.mode);
    const ovExp = (optOv && Number.isFinite(optOv.exposure)) ? optOv.exposure : 1.0;
    const ovBloom = (optOv && Number.isFinite(optOv.bloom)) ? optOv.bloom : 1.0;
    const ovReact = (optOv && Number.isFinite(optOv.reactivity)) ? optOv.reactivity : 1.0;
    gl.uniform1f(p.uBass, safeBass * ovReact);
    gl.uniform1f(p.uMid, safeMid * ovReact);
    gl.uniform1f(p.uHigh, safeHigh * ovReact);
    gl.uniform1f(p.uEnergy, Math.min(2, energy * ovReact));
    if (p.uFastTransient) gl.uniform1f(p.uFastTransient, (Number.isFinite(b.fastTransient) ? b.fastTransient : 0) * ovReact);
    if (p.uPunchGroove) gl.uniform1f(p.uPunchGroove, (Number.isFinite(b.punchGroove) ? b.punchGroove : 0) * ovReact);
    if (p.uMacroEnvelope) gl.uniform1f(p.uMacroEnvelope, (Number.isFinite(b.macroEnvelope) ? b.macroEnvelope : 0) * ovReact);
    if (p.uDownbeatPulse) gl.uniform1f(p.uDownbeatPulse, safeDownbeat);
    if (p.uBeatPhase) gl.uniform1f(p.uBeatPhase, safeBeatPhase);
    gl.uniform1f(p.uLight, this.isLight ? 1.0 : 0.0);
    if (p.uShowEqLine) gl.uniform1f(p.uShowEqLine, this.showEqLine ? 1.0 : 0.0);
    if (p.uStage) gl.uniform3f(p.uStage, this.stageExposure * ovExp, this.stageBloom * ovBloom, this.stageRig);
    if (p.uTint) gl.uniform4f(p.uTint, this.colorTintRgb[0], this.colorTintRgb[1], this.colorTintRgb[2], this.colorTintStrength);
    if (p.uMacros) {
      const macroPid = this.presetId || this.mode;
      const defs = getPresetMacros(macroPid);
      const vals = getMacroValues(macroPid);
      const ms = this._macroScratch;
      ms[0] = 1.0; ms[1] = 1.0; ms[2] = 1.0; ms[3] = 1.0;
      for (let i = 0; i < 4 && i < defs.length; i++) {
        const v = vals[defs[i].id];
        if (Number.isFinite(v)) ms[i] = v;
      }
      gl.uniform4f(p.uMacros, ms[0], ms[1], ms[2], ms[3]);
    }

    const timerStarted = this.timerRing.begin();
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (timerStarted) this.timerRing.end();
    this._drawCalls = 1;
    this._triangles = 2;
    this.timerRing.recordCpu(performance.now() - frameStart);
  }
}
