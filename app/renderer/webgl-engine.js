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
    float mask = smoothstep(0.02, 0.28, lum);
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

// Shared 3D-shaded automotive cockpit architecture (aspect-safe from 4:3 to 32:9 ultrawide)
const CAR_COCKPIT_GLSL = `
float ckBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float ckSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(1e-5, dot(ba, ba)), 0.0, 1.0);
  return length(pa - ba * h);
}

// Panoramic A-pillars, headliner, autodimming rear-view mirror & aerodynamic side mirror
vec3 applyCockpitFrame(vec2 euv, float hw, vec3 extCol, vec3 ambLight, float openTop) {
  vec3 c = extCol;
  // Subtle lower windshield interior defroster/cluster reflection on glass
  float cowlBase = -0.155 + 0.058 * exp(-pow((euv.x + 0.32) * 3.8, 2.0));
  if (euv.y > cowlBase && euv.y < cowlBase + 0.14) {
    float glassGhost = exp(-(euv.y - cowlBase) * 26.0) * exp(-pow((euv.x + 0.32) * 4.2, 2.0));
    c += ambLight * glassGhost * 0.09;
  }

  // Aerodynamic left exterior side-view mirror housing & reflective rear-traffic glass (visible on >= 15:9 viewports)
  if (hw > 0.74) {
    vec2 mp = euv - vec2(-hw + 0.155, -0.095);
    vec2 mSkew = vec2(mp.x + mp.y * 0.28, mp.y);
    float dShell = ckBox(mSkew, vec2(0.105, 0.058), 0.028);
    float dArm = ckSeg(euv, vec2(-hw + 0.04, -0.135), vec2(-hw + 0.09, -0.11)) - 0.018;
    float shellM = smoothstep(0.004, -0.003, min(dShell, dArm));
    if (shellM > 0.001) {
      vec3 shellCol = vec3(0.022, 0.025, 0.034) + ambLight * smoothstep(-0.04, 0.06, mp.y) * 0.22;
      float dGlass = ckBox(mSkew - vec2(0.006, -0.002), vec2(0.086, 0.043), 0.020);
      if (dGlass < 0.002) {
        // Reflected trailing headlights & wet road neon behind vehicle
        vec3 rView = mix(vec3(0.015, 0.022, 0.040), ambLight * 0.38, smoothstep(0.04, -0.04, mp.y));
        float hLight1 = exp(-length(mSkew - vec2(-0.02, -0.008)) * 52.0);
        float hLight2 = exp(-length(mSkew - vec2(0.025, -0.008)) * 52.0);
        rView += vec3(1.0, 0.92, 0.78) * (hLight1 + hLight2) * (0.75 + uEnergy * 0.45);
        rView += ambLight * exp(-abs(mp.y + 0.015) * 85.0) * 0.35;
        shellCol = mix(shellCol, rView, smoothstep(0.002, -0.003, dGlass));
      }
      c = mix(c, shellCol, shellM);
    }
  }

  if (openTop < 0.5) {
    // 3D-Shaded Alcantara A-Pillars anchored to true viewport edges (±hw) with recessed tweeter speaker pods
    float slantL = -hw + 0.055 + (euv.y + 0.5) * 0.115;
    float slantR =  hw - 0.055 - (euv.y + 0.5) * 0.115;
    float dPilL = euv.x - slantL;
    float dPilR = slantR - euv.x;
    float pilL = smoothstep(0.006, -0.004, dPilL);
    float pilR = smoothstep(0.006, -0.004, dPilR);
    float roofY = 0.455 - pow(euv.x / max(0.65, hw), 2.0) * 0.028;
    float roofM = smoothstep(roofY - 0.005, roofY + 0.005, euv.y);
    float frameM = clamp(max(max(pilL, pilR), roofM), 0.0, 1.0);
    if (frameM > 0.001) {
      float edgeCyl = max(exp(-abs(dPilL) * 32.0), exp(-abs(dPilR) * 32.0));
      float alcantara = fbm(euv * 95.0) * 0.014;
      vec3 trim = vec3(0.020, 0.023, 0.032) + alcantara + ambLight * edgeCyl * 0.24;
      // A-pillar A/B tweeter mesh grilles near lower base
      vec2 twL = euv - vec2(slantL - 0.030, -0.07);
      vec2 twR = euv - vec2(slantR + 0.030, -0.07);
      float twMask = smoothstep(0.028, 0.023, min(length(twL * vec2(1.2, 0.85)), length(twR * vec2(1.2, 0.85))));
      if (twMask > 0.01) {
        float mesh = 0.55 + 0.45 * sin(euv.x * 420.0) * sin(euv.y * 420.0);
        trim = mix(trim, vec3(0.05, 0.06, 0.08) * mesh, twMask);
        trim += vec3(0.35, 0.40, 0.48) * exp(-abs(min(length(twL * vec2(1.2, 0.85)), length(twR * vec2(1.2, 0.85))) - 0.026) * 380.0);
      }
      c = mix(c, trim, frameM * 0.98);
    }

    // Overhead Frameless Autodimming Rear-View Mirror + Mounting Stalk
    float stalk = smoothstep(0.011, 0.006, abs(euv.x - 0.04)) * step(0.39, euv.y) * step(euv.y, 0.47);
    c = mix(c, vec3(0.025, 0.028, 0.036), stalk);
    vec2 rvP = euv - vec2(0.04, 0.375);
    float dRv = ckBox(rvP, vec2(0.145, 0.036), 0.014);
    float rvM = smoothstep(0.004, -0.003, dRv);
    if (rvM > 0.001) {
      vec3 rvCol = vec3(0.015, 0.020, 0.030);
      if (dRv < -0.004) {
        // Live rear-highway reflection inside mirror glass
        rvCol = mix(vec3(0.012, 0.018, 0.034), ambLight * 0.32, smoothstep(0.03, -0.03, rvP.y));
        float carBehind = exp(-length(rvP - vec2(-0.035, -0.006)) * 65.0) + exp(-length(rvP - vec2(0.015, -0.006)) * 65.0);
        float carFar = exp(-length(rvP - vec2(0.075, 0.002)) * 85.0);
        rvCol += vec3(1.0, 0.92, 0.78) * carBehind * 0.85 + ambLight * carFar * 0.75;
        // Autodimming green power LED dot
        rvCol += vec3(0.12, 0.95, 0.52) * smoothstep(0.004, 0.001, length(rvP - vec2(0.122, -0.022)));
      } else {
        rvCol = vec3(0.08, 0.10, 0.14) + ambLight * 0.18;
      }
      c = mix(c, rvCol, rvM);
    }
  } else {
    // Open-Top Roadster Chrome Windshield Header Rail + Vintage Chrome Pedestal Rear-View Mirror
    float wsTop = 0.445 - pow(euv.x / max(0.65, hw), 2.0) * 0.035;
    float chromeFrame = smoothstep(0.011, 0.004, abs(euv.y - wsTop));
    float sidePost = smoothstep(0.014, 0.006, min(abs(euv.x - (-hw + 0.04 + (euv.y + 0.5) * 0.10)), abs(euv.x - (hw - 0.04 - (euv.y + 0.5) * 0.10)))) * step(euv.y, wsTop + 0.01);
    c = mix(c, vec3(0.55, 0.58, 0.65) + ambLight * 0.35, clamp(max(chromeFrame, sidePost), 0.0, 1.0) * 0.92);
  }
  return c;
}

// High-detail circular analog gauge with machined bezel, 12 major + 36 minor radial ticks, redline sector, needle shadow & glass glare
vec3 drawCockpitDial(vec3 baseCol, vec2 p, float rad, float val, vec3 dialTint, vec3 needleTint) {
  float r = length(p);
  if (r > rad + 0.012) return baseCol;
  float bezelOuter = smoothstep(rad + 0.008, rad + 0.003, r);
  float faceMask = smoothstep(rad - 0.003, rad - 0.007, r);

  // Machined metallic bevel ring with directional top catchlight
  float bevelShade = 0.45 + 0.55 * (p.y / max(0.001, r));
  vec3 bezelCol = mix(vec3(0.08, 0.10, 0.14), vec3(0.52, 0.58, 0.68), bevelShade) + dialTint * 0.18;
  vec3 c = mix(baseCol, bezelCol, bezelOuter);

  if (faceMask > 0.001) {
    // Deep matte-velvet recessed gauge face + subtle inner shadow from bezel overhang
    vec3 face = vec3(0.008, 0.010, 0.016) * (0.75 + 0.25 * smoothstep(rad, rad * 0.6, r));
    // Convention: angle swept clockwise from 7:30 (-2.35 rad from +Y? Use atan(p.x, p.y): 0 = 12 o'clock, -2.35 = 7:30, +2.35 = 4:30)
    float clk = atan(p.x, p.y); // -PI..+PI, 0 at 12 o'clock
    float sweepSpan = step(abs(clk), 2.38);

    // Subtle backlit outer scale halo & redline arc (clk > 1.35 .. 2.36)
    float arcRing = exp(-abs(r - rad * 0.84) * 260.0) * sweepSpan;
    float isRedline = smoothstep(1.32, 1.45, clk) * step(clk, 2.38);
    face += mix(dialTint * 0.55, vec3(1.0, 0.16, 0.20), isRedline) * arcRing;

    // 48 minor ticks + 11 crisp major radial ticks
    float tickNorm = (clk + 2.35) / 4.70;
    if (tickNorm > -0.02 && tickNorm < 1.02) {
      float majPh = abs(fract(tickNorm * 10.0 + 0.5) - 0.5) / 10.0;
      float minPh = abs(fract(tickNorm * 40.0 + 0.5) - 0.5) / 40.0;
      float majTick = smoothstep(0.007, 0.002, majPh) * smoothstep(rad * 0.66, rad * 0.69, r) * smoothstep(rad * 0.86, rad * 0.83, r);
      float minTick = smoothstep(0.004, 0.001, minPh) * smoothstep(rad * 0.75, rad * 0.77, r) * smoothstep(rad * 0.86, rad * 0.84, r);
      vec3 tCol = mix(dialTint, vec3(1.0, 0.20, 0.24), isRedline);
      face += tCol * (majTick * 1.25 + minTick * 0.55);
      // Numeral dot pills inward of major ticks
      float numPip = smoothstep(0.012, 0.004, majPh) * exp(-abs(r - rad * 0.56) * 260.0);
      face += mix(vec3(0.82, 0.88, 0.96), vec3(1.0, 0.28, 0.28), isRedline) * numPip * 0.65;
    }

    // Mini digital OLED gear/odometer window at bottom of dial
    float odoBox = ckBox(p - vec2(0.0, -rad * 0.42), vec2(rad * 0.26, rad * 0.11), 0.003);
    if (odoBox < 0.0) {
      face = vec3(0.012, 0.022, 0.036) + dialTint * (0.35 + 0.35 * step(0.35, fract(p.x * 160.0))) * smoothstep(-0.001, -0.004, odoBox);
    }

    // Illuminated tapered needle + soft drop shadow + brushed center cap
    float tgtClk = -2.32 + clamp(val, 0.0, 1.0) * 4.64;
    vec2 nDir = vec2(sin(tgtClk), cos(tgtClk));
    float shadowD = ckSeg(p - vec2(0.003, -0.004), -nDir * rad * 0.14, nDir * rad * 0.80);
    face *= 1.0 - 0.55 * smoothstep(0.008, 0.002, shadowD);

    float needleD = ckSeg(p, -nDir * rad * 0.14, nDir * rad * 0.80);
    float needleCore = smoothstep(0.0036, 0.0010, needleD);
    float needleGlow = exp(-needleD * 145.0);
    face += needleTint * (needleCore * 1.65 + needleGlow * 0.55);

    // Center spun-aluminum needle boss
    float capM = smoothstep(rad * 0.14, rad * 0.11, r);
    face = mix(face, vec3(0.14, 0.16, 0.22) + vec3(0.45) * smoothstep(0.0, rad * 0.12, p.y), capM);
    face += dialTint * exp(-abs(r - rad * 0.13) * 340.0) * 0.65;

    // Curved anti-reflective watch-crystal glass sheen across upper half
    float glare = smoothstep(0.02, -0.03, p.y - p.x * 0.35 - rad * 0.12) * smoothstep(rad * 0.95, rad * 0.2, r);
    face += vec3(0.65, 0.78, 0.95) * glare * 0.055;

    c = mix(c, face, faceMask);
  }
  return c;
}

// Sculpted Double-DIN Head-Unit Chassis with Physical Knurled Rotary Encoders, Tactile Backlit Buttons & High-Res Spectrum Screen
vec3 drawCockpitHeadUnit(vec3 dashCol, vec2 p, vec2 halfSz, vec3 colLow, vec3 colHigh, float trimStyle) {
  float dChassis = ckBox(p, halfSz + vec2(0.024, 0.020), 0.012);
  if (dChassis > 0.006) return dashCol;

  // Chamfered brushed-metal or satin-obsidian outer DIN bezel
  vec3 bezelBase = trimStyle > 0.5
    ? vec3(0.22, 0.24, 0.28) * (0.85 + 0.15 * sin(p.y * 420.0))
    : vec3(0.035, 0.040, 0.054);
  bezelBase += vec3(0.35, 0.42, 0.52) * exp(-abs(dChassis) * 280.0) * smoothstep(-halfSz.y, halfSz.y, p.y);
  vec3 c = mix(dashCol, bezelBase, smoothstep(0.004, -0.002, dChassis));

  // Inner display glass aperture (inset slightly above bottom button row & between side rotary knobs)
  vec2 scrOff = p - vec2(0.0, 0.005);
  vec2 scrHalf = halfSz - vec2(0.026, 0.016);
  float dScr = ckBox(scrOff, scrHalf, 0.006);
  if (dScr < 0.002) {
    vec2 duv = clamp((scrOff + scrHalf) / (2.0 * scrHalf), 0.0, 1.0);
    vec3 scr = vec3(0.006, 0.010, 0.020);
    // Subtle VFD/OLED pixel graticule
    scr += colLow * 0.025 * step(0.88, fract(duv.y * 16.0));
    if (duv.x > 0.04 && duv.x < 0.96 && duv.y > 0.08 && duv.y < 0.88) {
      float nx = (duv.x - 0.04) / 0.92;
      float bIdx = floor(nx * 20.0);
      float bCell = fract(nx * 20.0);
      float u = (bIdx + 0.5) / 20.0;
      float fv = fft(clamp(0.03 + pow(u, 1.16) * 0.88, 0.03, 0.94));
      float barTop = 0.10 + pow(fv, 0.85) * 0.70;
      float colM = smoothstep(0.12, 0.24, bCell) * smoothstep(0.88, 0.76, bCell);
      float segM = 0.42 + 0.58 * step(0.22, fract((duv.y - 0.08) * 18.0));
      float inBar = step(0.09, duv.y) * smoothstep(barTop + 0.012, barTop - 0.006, duv.y) * colM;
      float peakCap = exp(-abs(duv.y - (barTop + 0.035)) * 95.0) * colM;
      vec3 bTint = mix(colLow, colHigh, clamp(u * 0.65 + (duv.y - 0.1) * 0.55, 0.0, 1.0));
      scr += bTint * inBar * segM * (1.15 + fv * 0.65);
      scr += mix(colHigh, vec3(1.0), 0.55) * peakCap * (0.75 + fv * 0.65);
      if (uShowEqLine > 0.5) {
        float wy = 0.74 + wave(nx) * (0.08 + uEnergy * 0.05);
        scr += vec3(0.92, 0.97, 1.0) * exp(-abs(duv.y - wy) * 68.0) * 0.85;
      }
    }
    // Top OLED status header indicators + diagonal smoked-glass reflection
    float statusPip = step(0.89, duv.y) * step(duv.y, 0.94) * step(0.25, fract(duv.x * 7.0)) * step(duv.x, 0.72);
    scr += colLow * statusPip * 0.55;
    scr += vec3(0.45, 0.58, 0.75) * smoothstep(0.14, -0.08, duv.x - duv.y * 0.75 - 0.12) * 0.065;
    c = mix(c, scr, smoothstep(0.002, -0.002, dScr));
  }

  // Left & Right Physical Knurled Rotary Volume / DSP Encoders with Illuminated Halo Rings
  for (int k = -1; k <= 1; k += 2) {
    vec2 kp = p - vec2(float(k) * (halfSz.x + 0.002), -halfSz.y + 0.012);
    float kr = length(kp);
    if (kr < 0.024) {
      float knurl = 0.75 + 0.25 * cos(atan(kp.y, kp.x) * 20.0);
      vec3 knob = vec3(0.10, 0.12, 0.16) * knurl + vec3(0.35) * smoothstep(-0.015, 0.018, kp.y);
      c = mix(c, knob, smoothstep(0.020, 0.017, kr));
      c += colLow * exp(-abs(kr - 0.020) * 420.0) * 0.95;
    }
  }
  // Row of 6 backlit tactile preset micro-keys along lower DIN chin
  if (abs(p.x) < halfSz.x - 0.032 && abs(p.y - (-halfSz.y - 0.006)) < 0.007) {
    float bx = (p.x + halfSz.x - 0.032) / max(0.01, 2.0 * (halfSz.x - 0.032));
    float keyMask = smoothstep(0.12, 0.20, fract(bx * 6.0)) * smoothstep(0.88, 0.80, fract(bx * 6.0));
    c += mix(colLow, colHigh, bx) * keyMask * exp(-abs(p.y - (-halfSz.y - 0.006)) * 420.0) * 0.85;
  }
  return c;
}

// True 3D-Normal-Shaded Anatomical Steering Wheel (style 0 = Perforated Leather 3-Spoke, 1 = Classic Mahogany Nardi Wood + Slotted Alloy, 2 = Forged-Carbon F1 Yoke)
vec3 drawCockpitWheel(vec3 baseCol, vec2 p, float steerAng, vec3 rimLight, float wheelStyle) {
  // Stationary steering column shroud & turn-signal / wiper stalks behind wheel
  float shroud = smoothstep(0.006, -0.004, ckBox(p - vec2(0.0, -0.02), vec2(0.072, 0.065), 0.025));
  vec3 c = mix(baseCol, vec3(0.016, 0.018, 0.025), shroud * 0.95);
  float stalkL = smoothstep(0.009, 0.004, ckSeg(p, vec2(-0.06, 0.01), vec2(-0.195, 0.055)));
  float stalkR = smoothstep(0.009, 0.004, ckSeg(p, vec2( 0.06, 0.01), vec2( 0.195, 0.055)));
  c = mix(c, vec3(0.028, 0.032, 0.042) + rimLight * 0.08, clamp(max(stalkL, stalkR), 0.0, 1.0));

  vec2 wp = rot2(-steerAng * 0.58) * p;
  float r = length(wp);
  float ang = atan(wp.y, wp.x);

  // Brushed aluminum / carbon shift paddles tucked behind horizontal spokes
  if (wheelStyle != 1.0) {
    vec2 padP = vec2(abs(wp.x) - 0.135, wp.y - 0.042);
    float dPad = ckBox(padP, vec2(0.022, 0.048), 0.008);
    if (dPad < 0.003) {
      c = mix(c, vec3(0.22, 0.25, 0.32) + rimLight * 0.22, smoothstep(0.003, -0.002, dPad));
    }
  }

  float rimD = 1.0;
  float tubeHalf = 0.021;
  if (wheelStyle > 1.5) {
    // Style 2: Angular Forged-Carbon Hypercar / F1 Yoke (open top for unobstructed OLED view!)
    float dRect = abs(ckBox(wp, vec2(0.215, 0.125), 0.048));
    rimD = dRect;
    if (wp.y > 0.085 && abs(wp.x) < 0.145) rimD = 1.0; // open upper yoke cutout
    tubeHalf = 0.020;
  } else {
    // Styles 0 & 1: Circular Sports Wheel with 10-and-2 Anatomical Thumb Bolsters & Optional Flat-Bottom D-Cut
    float flatBot = (wheelStyle < 0.5 && wp.y < -0.190) ? (-0.204 - wp.y) * 0.55 : 0.0;
    float rTarget = 0.238 - max(0.0, flatBot);
    float bolster = (wheelStyle < 0.5) ? 0.0055 * exp(-pow((abs(ang - 1.5708) - 1.05) * 4.5, 2.0)) : 0.0;
    tubeHalf = (wheelStyle > 0.5 ? 0.0175 : 0.0215) + bolster;
    rimD = abs(r - rTarget);
  }

  // 3-Spoke Y-Frame + Sculpted Center Horn / Airbag Boss
  float spkL = ckSeg(wp, vec2(-0.055, -0.005), vec2(-0.222, -0.024)) - 0.021;
  float spkR = ckSeg(wp, vec2( 0.055, -0.005), vec2( 0.222, -0.024)) - 0.021;
  float spkB = ckSeg(wp, vec2(0.0, -0.050), vec2(0.0, -0.222)) - 0.020;
  float dSpokes = min(min(spkL, spkR), spkB);
  float dBoss = length(wp * vec2(0.92, 1.04)) - 0.066;

  // Composite Spokes & Center Hub first, then 3D Toroidal Rim cleanly on top
  float spokeM = smoothstep(0.003, -0.002, dSpokes) * step(r, 0.238);
  if (spokeM > 0.001) {
    vec3 spkCol = wheelStyle > 0.5 && wheelStyle < 1.5
      ? vec3(0.56, 0.60, 0.66) * (0.75 + 0.25 * (wp.y * 5.0 + 0.5)) // Classic Nardi brushed alloy spokes
      : vec3(0.075, 0.085, 0.110) + vec3(0.18) * exp(-abs(wp.y + 0.014) * 90.0);
    // Classic Nardi lightening holes in alloy spokes
    if (wheelStyle > 0.5 && wheelStyle < 1.5) {
      float hole = smoothstep(0.011, 0.007, abs(length(vec2(abs(wp.x) - 0.14, wp.y + 0.015)) - 0.002));
      spkCol = mix(spkCol, baseCol * 0.5, hole * 0.85);
    }
    c = mix(c, spkCol, spokeM);
  }

  float bossM = smoothstep(0.003, -0.002, dBoss);
  if (bossM > 0.001) {
    float domeZ = sqrt(max(0.0, 1.0 - pow(length(wp) / 0.068, 2.0)));
    vec3 bNorm = normalize(vec3(wp.x * 8.0, wp.y * 8.0, domeZ));
    float bLit = max(dot(bNorm, normalize(vec3(-0.2, 0.75, 0.62))), 0.0);
    vec3 bossCol = vec3(0.032, 0.035, 0.046) * (0.45 + bLit * 1.15) + rimLight * pow(max(bNorm.y, 0.0), 2.0) * 0.18;
    // Recessed chrome manufacturer emblem ring in center of horn pad
    float crestRing = exp(-abs(length(wp) - 0.024) * 380.0);
    bossCol += mix(vec3(0.65, 0.70, 0.78), rimLight, 0.35) * crestRing * 0.85;
    c = mix(c, bossCol, bossM);
  }

  float rimM = smoothstep(tubeHalf + 0.0025, tubeHalf - 0.0020, rimD);
  if (rimM > 0.001) {
    // True 3D toroidal tube cross-section normal for lifelike studio/highway rim speculars!
    vec2 radDir = wheelStyle > 1.5 ? normalize(wp + vec2(1e-4)) : (wp / max(1e-4, r));
    float signedCross = (wheelStyle > 1.5 ? (ckBox(wp, vec2(0.215, 0.125), 0.048)) : (r - 0.238)) / tubeHalf;
    signedCross = clamp(signedCross, -0.98, 0.98);
    vec3 tubeN = normalize(vec3(radDir * signedCross, sqrt(max(0.02, 1.0 - signedCross * signedCross))));
    vec3 keyDir = normalize(vec3(0.0, 0.78, 0.62));
    float diff = max(dot(tubeN, keyDir), 0.0);
    float spec = pow(max(dot(reflect(-keyDir, tubeN), vec3(0.0, 0.0, 1.0)), 0.0), wheelStyle > 0.5 && wheelStyle < 1.5 ? 56.0 : 20.0);

    vec3 rimMat;
    if (wheelStyle > 0.5 && wheelStyle < 1.5) {
      // Gloss-lacquered Italian Mahogany Wood Rim with dark ebony inlay pinstripe
      float woodGrain = fbm(vec2(ang * 9.0, r * 45.0));
      rimMat = mix(vec3(0.18, 0.07, 0.025), vec3(0.42, 0.17, 0.06), woodGrain) * (0.35 + diff * 1.15);
      rimMat *= 1.0 - 0.55 * exp(-abs(signedCross) * 14.0); // classic dark Nardi center inlay line
      rimMat += (vec3(1.0, 0.85, 0.68) + rimLight * 0.4) * spec * 0.95;
    } else if (wheelStyle > 1.5) {
      // Forged Carbon + Perforated Alcantara Yoke Grips + Top F1 Shift LEDs
      float weave = 0.82 + 0.18 * sin(wp.x * 280.0) * cos(wp.y * 280.0);
      rimMat = vec3(0.030, 0.035, 0.048) * weave * (0.42 + diff * 1.1) + rimLight * (spec * 0.55 + max(0.0, tubeN.y) * 0.22);
    } else {
      // Nappa Leather + Perforated Side Grip Zones + Red/Amber 12-O'Clock Rally Center Stripe
      float sideGrip = smoothstep(0.35, 0.65, abs(wp.x) / 0.22);
      float perf = 1.0 - 0.28 * sideGrip * smoothstep(0.32, 0.12, length(fract(wp * 165.0) - 0.5));
      rimMat = vec3(0.032, 0.035, 0.046) * perf * (0.40 + diff * 1.05) + (vec3(0.55, 0.62, 0.72) + rimLight * 0.6) * spec * 0.36;
      rimMat += rimLight * max(0.0, tubeN.y) * 0.18;
      // 12 o'clock stitched leather rally centering band
      float topBand = smoothstep(0.016, 0.010, abs(wp.x)) * step(0.18, wp.y);
      rimMat = mix(rimMat, mix(rimLight, vec3(0.92, 0.18, 0.20), 0.65) * (0.5 + diff * 0.8), topBand);
    }
    c = mix(c, rimMat, rimM);
  }
  return c;
}

// Sculpted 3D Dashboard Cowl with Binnacle Recess, Contrast French Stitching, Brushed HVAC Vents & Ambient Light-Pipe
vec3 drawSculptedDashSurface(vec2 euv, float hw, float cowlY, vec3 matBase, vec3 stitchCol, vec3 ambLight, float matStyle) {
  float dy = cowlY - euv.y; // >= 0 inside dash
  // Micro-grain leather / Alcantara / forged-carbon / Italian slatted texture
  float tex = 1.0;
  if (matStyle > 1.5) {
    // Forged carbon weave
    tex = 0.84 + 0.16 * sin((euv.x + euv.y) * 260.0) * cos((euv.x - euv.y) * 260.0);
  } else if (matStyle > 0.5) {
    // 1980s Italian wedge horizontal louver slats on passenger fascia
    float isPass = smoothstep(-0.02, 0.06, euv.x);
    tex = (0.92 + 0.08 * fbm(euv * 130.0)) * (1.0 - 0.22 * isPass * step(0.55, fract(euv.y * 110.0)));
  } else {
    // Fine grained Nappa leather
    tex = 0.90 + 0.10 * fbm(euv * 145.0);
  }

  // Simulated 3D cylindrical top-roll shading along cowl brow + lower ambient footwell shadow
  float topRoll = exp(-dy * 26.0);
  float underBrowShadow = smoothstep(0.0, 0.045, dy);
  vec3 dash = matBase * tex * (0.55 + 0.55 * topRoll) * (0.65 + 0.35 * underBrowShadow);
  dash += ambLight * exp(-dy * 52.0) * (0.42 + uBass * 0.24);

  // Contrast French Double-Stitching Seam following the sculpted cowl contour across the entire cabin!
  float stitchLine1 = exp(-abs(dy - 0.022) * 520.0);
  float stitchLine2 = exp(-abs(dy - 0.030) * 520.0);
  float dashThread = smoothstep(0.28, 0.42, fract(euv.x * 86.0)) * smoothstep(0.86, 0.72, fract(euv.x * 86.0));
  dash = mix(dash, stitchCol * (0.65 + 0.55 * topRoll), clamp((stitchLine1 + stitchLine2) * dashThread, 0.0, 1.0) * 0.88);

  // Recessed Driver Instrument Binnacle Well (centered at x = -0.32, y = -0.275)
  float dBin = ckBox(euv - vec2(-0.32, -0.275), vec2(0.225, 0.105), 0.048);
  if (dBin < 0.012) {
    float hoodBevel = exp(-abs(dBin) * 240.0) * smoothstep(-0.30, -0.16, euv.y);
    dash = mix(dash, vec3(0.007, 0.009, 0.014), smoothstep(0.004, -0.006, dBin) * 0.94);
    dash += (vec3(0.24, 0.28, 0.36) + ambLight * 0.45) * hoodBevel * 0.55;
  }

  // Brushed-Metal / Satin-Chrome HVAC Air Louver Vents (Passenger side + outer ultrawide vent!)
  for (int v = 0; v < 2; v++) {
    float vx = v == 0 ? 0.50 : (hw - 0.18);
    if (v == 1 && hw < 0.88) continue;
    vec2 vp = euv - vec2(vx, -0.245);
    float dVent = ckBox(vp, vec2(0.068, 0.034), 0.008);
    if (dVent < 0.005) {
      float slats = step(0.38, fract(vp.y * 145.0));
      float vaneKnob = smoothstep(0.010, 0.006, ckBox(vp, vec2(0.012, 0.006), 0.002));
      vec3 ventIn = vec3(0.012, 0.015, 0.022) + vec3(0.12, 0.14, 0.18) * slats * 0.55;
      ventIn = mix(ventIn, vec3(0.55, 0.60, 0.68), vaneKnob);
      dash = mix(dash, ventIn, smoothstep(0.003, -0.002, dVent));
      dash += vec3(0.42, 0.48, 0.58) * exp(-abs(dVent) * 340.0) * 0.75;
    }
  }

  // Continuous Fiber-Optic Ambient Cabin Light-Pipe running from center stack to passenger door
  if (euv.x > 0.39) {
    float pipe = exp(-abs(euv.y - (-0.315)) * 380.0) * smoothstep(0.39, 0.43, euv.x) * smoothstep(hw - 0.04, hw - 0.10, euv.x);
    dash += ambLight * pipe * (0.75 + uEnergy * 0.55);
  }
  return dash;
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

const SHADERS = {
  // 1. ORBITAL EARTH — Photorealistic Night-Side Golden City Globe + Dotted Particle Shell + 3D Prismatic Equatorial Spectrum Ring
  gaia: COMMON_HEADER + `
float gaiaHash11(float p) {
  return fract(sin(p * 127.1 + 311.7) * 43758.5453123);
}

float gaiaHash12(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float continentField(vec3 p) {
  vec3 warp = vec3(
    fbm3(p * 2.0 + vec3(0.4, 1.2, 2.4)),
    fbm3(p * 2.0 + vec3(4.1, 0.7, 1.3)),
    fbm3(p * 2.0 + vec3(2.2, 4.9, 0.6))
  );
  // Subtle continental shaping biased toward rich Americas-like north-south landmass silhouette
  float americaBias = exp(-pow((p.x + 0.08 - p.y * 0.22) * 2.2, 2.0)) * smoothstep(-0.85, 0.85, p.y) * 0.14;
  float macro = fbm3(p * 2.25 + (warp - 0.5) * 1.18);
  float detail = fbm3(p * 9.8 + warp * 1.6);
  float mtn = ridged3(p * 14.5 + warp * 1.9);
  return macro * 0.70 + detail * 0.18 + mtn * 0.20 + americaBias - 0.09;
}

float cloudField(vec3 p, float t) {
  vec3 swirl = vec3(
    fbm3(p * 3.1 + vec3(t * 0.025, -t * 0.012, 0.0)),
    fbm3(p * 3.1 + vec3(3.7, t * 0.02, 1.9)),
    fbm3(p * 3.1 + vec3(1.2, 6.1, -t * 0.018))
  );
  float cBase = fbm3(p * 4.4 + (swirl - 0.5) * 1.55 + vec3(t * 0.03, 0.0, 0.0));
  float cFine = fbm3(p * 12.5 + swirl * 2.0 - vec3(t * 0.04, 0.0, 0.0));
  return smoothstep(0.50, 0.80, cBase * 0.76 + cFine * 0.26);
}

vec3 rainbowSpectrum(float u) {
  // Smooth studio-grade prismatic palette: warm amber-gold -> emerald -> cyan -> sapphire -> violet -> rose-gold
  vec3 c0 = vec3(1.00, 0.66, 0.26);
  vec3 c1 = vec3(0.98, 0.84, 0.34);
  vec3 c2 = vec3(0.24, 0.86, 0.56);
  vec3 c3 = vec3(0.22, 0.78, 1.00);
  vec3 c4 = vec3(0.52, 0.44, 0.98);
  vec3 c5 = vec3(0.95, 0.42, 0.72);
  float t = fract(u) * 6.0;
  if (t < 1.0) return mix(c0, c1, t);
  if (t < 2.0) return mix(c1, c2, t - 1.0);
  if (t < 3.0) return mix(c2, c3, t - 2.0);
  if (t < 4.0) return mix(c3, c4, t - 3.0);
  if (t < 5.0) return mix(c4, c5, t - 4.0);
  return mix(c5, c0, t - 5.0);
}

vec3 evalEquatorialRing(vec3 hitP, float rad) {
  float r = length(hitP.xz);
  float ang = atan(hitP.z, hitP.x); // -pi..pi
  float uAng = fract((ang + 3.14159265) / 6.2831853 + 0.58);
  vec3 specCol = rainbowSpectrum(uAng);
  float audioAmp = fft(clamp(abs(sin(ang * 2.0 + uTime * 0.15)) * 0.82 + 0.05, 0.03, 0.92));

  vec3 ringCol = vec3(0.0);

  // 1. Razor-sharp glowing prismatic inner ring encircling the planet
  float coreR = rad * 1.15;
  float dCore = abs(r - coreR);
  float coreLine = exp(-dCore * 76.0);
  float coreGlow = exp(-dCore * 18.0) * 0.48;
  ringCol += (specCol * (coreLine * 1.45 + coreGlow) + vec3(1.0) * coreLine * 0.52) * (0.95 + uEnergy * 0.35);

  // 2. Crisp finely spaced radial equalizer rays radiating outward from coreR
  float raySpan = rad * (0.72 + audioAmp * 0.58 + uBass * 0.16);
  float rStart = coreR + 0.015;
  if (r > rStart && r < rStart + raySpan + 0.12) {
    float spokes = 168.0;
    float aCell = fract(uAng * spokes);
    float spokeMask = smoothstep(0.18, 0.42, aCell) * (1.0 - smoothstep(0.58, 0.82, aCell));
    float spokeId = floor(uAng * spokes);
    float jitter = 0.52 + 0.48 * gaiaHash11(spokeId * 1.37);
    float bandVal = fft(clamp(fract(spokeId / 42.0) * 0.82 + 0.04, 0.02, 0.94));
    float localLen = rad * (0.34 + (0.32 * jitter + 0.58 * bandVal) * (0.85 + uEnergy * 0.45));
    float radProg = clamp((r - rStart) / max(0.05, localLen), 0.0, 1.0);
    float tipFade = (1.0 - smoothstep(0.72, 1.0, radProg)) * smoothstep(0.0, 0.06, radProg);
    float softDisc = exp(-max(0.0, r - coreR) * 2.2) * 0.14;
    ringCol += specCol * (spokeMask * tipFade * 0.88 + softDisc);
  }

  // 3. Delicate outer dotted orbital star-particle belt
  float outerR = rad * 2.32;
  float outerBand = exp(-pow((r - outerR) * 6.5, 2.0));
  if (outerBand > 0.01) {
    vec2 pGrid = vec2(uAng * 190.0, (r - outerR) * 28.0);
    vec2 cellId = floor(pGrid);
    vec2 cellF = fract(pGrid) - 0.5;
    float rnd = gaiaHash12(cellId + vec2(3.7, 9.1));
    float dotMask = smoothstep(0.24, 0.04, length(cellF - (vec2(rnd, fract(rnd * 17.3)) - 0.5) * 0.55));
    float keep = step(0.58, rnd);
    ringCol += mix(vec3(0.95, 0.90, 0.82), specCol, 0.35) * dotMask * keep * outerBand * (0.95 + uHigh * 0.45);
  }
  return ringCol;
}

vec3 evalParticleShell(vec3 ro, vec3 rd, float shellR) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - shellR * shellR;
  float disc = b * b - c;
  if (disc <= 0.0) return vec3(0.0);
  float sq = sqrt(disc);
  vec3 acc = vec3(0.0);
  for (int k = 0; k < 2; k++) {
    float tS = (k == 0) ? (-b - sq) : (-b + sq);
    if (tS <= 0.0) continue;
    vec3 p = normalize(ro + rd * tS);
    p.xz = rot2(-uTime * 0.055) * p.xz;
    float lat = asin(clamp(p.y, -1.0, 1.0));
    float lon = atan(p.z, p.x);
    vec2 g = vec2(lon * 34.0 / 3.14159, lat * 26.0 / 3.14159);
    vec2 cid = floor(g);
    vec2 cf = fract(g) - 0.5;
    float rHash = gaiaHash12(cid + vec2(11.4, 5.2));
    float dotM = smoothstep(0.18, 0.03, length(cf - (vec2(rHash, fract(rHash * 13.7)) - 0.5) * 0.45));
    float edgeHighlight = pow(1.0 - abs(dot(p, -rd)), 1.65);
    float goldArc = smoothstep(0.15, 0.85, dot(p, normalize(vec3(0.65, 0.65, 0.25))));
    vec3 dCol = mix(vec3(0.72, 0.82, 0.95), vec3(1.0, 0.80, 0.44), goldArc * 0.82);
    acc += dCol * dotM * step(0.42, rHash) * (0.24 + edgeHighlight * 0.85) * (k == 0 ? 1.0 : 0.42);
  }
  return acc;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  // Subtle camera elevation looking gently down at the equatorial spectrum plane
  vec3 ro = vec3(0.0, 0.72, 3.35);
  vec3 target = vec3(0.0, -0.02, 0.0);
  vec3 fwd = normalize(target - ro);
  vec3 rightV = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)));
  vec3 upV = cross(rightV, fwd);
  vec3 rd = normalize(fwd * 1.72 + rightV * uv.x + upV * uv.y);

  // Obsidian deep-space backdrop with faint studio radial vignette
  vec3 col = vec3(0.008, 0.011, 0.018) * (1.0 - length(uv) * 0.45) + starField(uv + uCam * 0.08) * 0.55;

  float rad = 0.78 + uBass * 0.010;
  float b = dot(ro, rd);
  float c = dot(ro, ro) - rad * rad;
  float h = b * b - c;
  float tSphere = h > 0.0 ? (-b - sqrt(h)) : 1e9;

  // Ray intersection with tilted equatorial spectrum plane (y = 0)
  vec3 planeN = normalize(vec3(0.0, 1.0, 0.08));
  float denom = dot(rd, planeN);
  float tPlane = abs(denom) > 0.0005 ? (-dot(ro, planeN) / denom) : -1.0;
  vec3 ringHit = ro + rd * max(tPlane, 0.0);
  bool hasRing = tPlane > 0.0;
  vec3 ringCol = hasRing ? evalEquatorialRing(ringHit, rad) : vec3(0.0);

  // Back half of the equatorial spectrum ring renders BEHIND the Earth
  if (hasRing && tPlane >= tSphere) {
    col += ringCol;
  }

  // Sun coming from upper-right-back so the viewer sees a dramatic twilight/night hemisphere
  vec3 sunDir = normalize(vec3(0.55, 0.76, -0.34));

  // Outer cool-silver/cyan Rayleigh atmospheric halo around limb
  float minDist = length(cross(ro, rd));
  float limbDist = max(0.0, minDist - rad);
  float rayleigh = exp(-limbDist * 22.0);
  col += vec3(0.42, 0.68, 0.96) * rayleigh * (0.46 + uEnergy * 0.16);

  if (h > 0.0) {
    vec3 pos = ro + rd * tSphere;
    vec3 n = normalize(pos);

    vec3 rn = n;
    rn.yz = rot2(0.18 + uCam.y * 1.15) * rn.yz;
    rn.xz = rot2(uTime * 0.055 + 0.55 + uCam.x * 2.2) * rn.xz;

    float seaLevel = 0.49;
    float elev = continentField(rn);
    float coast = smoothstep(seaLevel - 0.014, seaLevel + 0.016, elev);
    float landAlt = clamp((elev - seaLevel) / 0.30, 0.0, 1.0);
    float lat = abs(rn.y);

    float ndl = dot(n, sunDir);
    float day = smoothstep(-0.14, 0.28, ndl);
    float clouds = cloudField(rn, uTime);

    // Sleek dark midnight navy oceans & charcoal slate land under grazing polar moonlight/sunlight
    vec3 oceanCol = mix(vec3(0.016, 0.028, 0.056), vec3(0.07, 0.15, 0.28), day);
    vec3 landBase = mix(vec3(0.032, 0.040, 0.052), vec3(0.32, 0.36, 0.42), day);
    vec3 snow = vec3(0.84, 0.90, 0.96);
    float iceMask = smoothstep(0.68, 0.84, lat + (elev - 0.5) * 0.18);
    vec3 surf = mix(oceanCol, landBase, coast);
    surf = mix(surf, snow, iceMask * (0.35 + day * 0.65));

    vec3 litPlanet = surf * (0.14 + max(ndl, 0.0) * 1.15);
    litPlanet = mix(litPlanet, vec3(0.86, 0.91, 0.98) * (0.08 + max(ndl + 0.12, 0.0) * 1.05), clouds * 0.68);

    // Rich golden-amber continental city-light constellations across the night hemisphere
    float urbanFine = ridged3(rn * 48.0);
    float urbanCluster = smoothstep(0.40, 0.72, fbm3(rn * 11.5 + vec3(1.7, 2.9, 0.8)));
    float coastBoost = smoothstep(seaLevel - 0.01, seaLevel + 0.06, elev) * (1.0 - smoothstep(seaLevel + 0.06, seaLevel + 0.24, elev));
    float habitable = coast * (1.0 - iceMask) * (1.0 - clouds * 0.55);
    float fftBand = fft(clamp(abs(rn.y) * 0.80 + 0.06, 0.02, 0.94));
    float nightMask = 1.0 - smoothstep(-0.08, 0.24, ndl);
    float cityDensity = (pow(urbanFine, 2.2) * urbanCluster * 1.35 + coastBoost * urbanFine * 0.85) * habitable * nightMask;
    vec3 cityCol = mix(vec3(1.0, 0.72, 0.30), vec3(1.0, 0.92, 0.68), smoothstep(0.45, 0.95, cityDensity));
    litPlanet += cityCol * cityDensity * (1.35 + fftBand * 0.85 + uMid * 0.45);

    // Crisp sapphire-silver atmospheric Fresnel rim light
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.1);
    vec3 atmoRim = mix(vec3(0.28, 0.62, 0.98), vec3(0.95, 0.97, 1.0), smoothstep(0.15, 0.75, ndl));
    col = litPlanet + atmoRim * fres * (0.28 + 0.76 * smoothstep(-0.35, 0.55, ndl));
  }

  // Translucent spherical dotted particle halo shell enveloping the globe
  col += evalParticleShell(ro, rd, rad * 1.15);

  // Front half of the equatorial spectrum ring wraps cleanly IN FRONT of the Earth
  if (hasRing && tPlane < tSphere) {
    col += ringCol;
  }

  // Filmic studio tone mapping
  col = col / (1.0 + col * 0.20);
  col = pow(max(col, 0.0), vec3(0.95));
  gl_FragColor = vec4(clamp(applyStageLight(col), 0.0, 1.0), 1.0);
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
  gl_FragColor = vec4(clamp(applyStageLight(col), 0.0, 1.0), 1.0);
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

  gl_FragColor = vec4(clamp(applyStageLight(col), 0.0, 1.0), 1.0);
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

  gl_FragColor = vec4(clamp(applyStageLight(col), 0.0, 1.0), 1.0);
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

  // 6. BOREALIS SKY — 4K Lofoten Fjord Volumetric Aurora, Multi-Range Glacial Peaks & Rippled Mirror Water
  aurora: COMMON_HEADER + `
float auroraRidge(float x, float seed, float freq) {
  float h = fbm(vec2(x * freq + seed, seed * 0.7)) * 0.14;
  float r = ridged3(vec3(x * freq * 1.9 + seed, seed * 0.4, 0.35)) * 0.11;
  return max(0.0, h + r - 0.035);
}

vec3 evalAurora(vec2 dir, float audioLift) {
  vec3 sum = vec3(0.0);
  // 26 volumetric altitude slices along geomagnetic field curtains
  for (int i = 0; i < 26; i++) {
    float fi = float(i) / 25.0;
    float z = 0.85 + fi * 3.15;
    vec2 ap = vec2(dir.x * z * 1.32, z * 0.58);
    // Double meandering ribbon bands (primary emerald arc + secondary high-altitude corona)
    float drift = uTime * 0.14;
    float wave1 = sin(ap.x * 1.55 + drift * 1.6 + z * 0.85) * 0.24
                + fbm(ap * 1.45 + vec2(drift, -drift * 0.65)) * 0.52;
    float wave2 = cos(ap.x * 2.35 - drift * 1.2 + z * 1.4) * 0.16
                + fbm(ap * 2.4 + vec2(-drift * 0.8, drift * 0.5)) * 0.28;
    float altY = dir.y * z;
    float ribbon1 = exp(-abs(altY - 0.42 - wave1 * 0.38) * (12.0 - audioLift * 3.2));
    float ribbon2 = exp(-abs(altY - 0.68 - wave2 * 0.44) * (10.5 - audioLift * 2.5)) * 0.62;
    float curtain = ribbon1 + ribbon2;
    // Crisp geomagnetic vertical ray striations
    float rayFine = 0.42 + 0.58 * pow(0.5 + 0.5 * sin(ap.x * 26.0 + wave1 * 12.0 - uTime * 1.35), 2.0);
    float rayMicro = 0.65 + 0.35 * sin(ap.x * 64.0 + wave2 * 18.0 + uTime * 0.9);
    float fBin = fft(clamp(abs(dir.x) * 0.82 + 0.04, 0.02, 0.94));
    // Authentic auroral emission spectrum: N2+ violet-blue bottom edge -> O(1S) 557.7nm emerald -> O(1D) 630nm crimson crown
    vec3 cAlt = mix(vec3(0.28, 0.22, 0.95), vec3(0.06, 0.98, 0.58), smoothstep(0.0, 0.24, fi));
    cAlt = mix(cAlt, vec3(0.10, 0.78, 0.96), smoothstep(0.32, 0.66, fi));
    cAlt = mix(cAlt, vec3(0.92, 0.20, 0.48), smoothstep(0.64, 0.96, fi) * 0.85);
    float fade = smoothstep(0.0, 0.08, fi) * (1.0 - fi * 0.34);
    sum += cAlt * curtain * rayFine * rayMicro * (0.042 + fBin * 0.072) * fade;
  }
  return sum;
}

void main() {
  float px = 1.25 / max(320.0, min(uRes.x, uRes.y));
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  p.x += uCam.x * 0.35;
  float horizon = -0.14 + uCam.y * 0.14;

  bool isWater = p.y < horizon;
  float waterDepth = max(0.0, horizon - p.y);
  float waterZ = 0.20 / max(0.004, waterDepth);
  vec2 skyP = vec2(p.x, isWater ? (horizon + waterDepth * 0.88) : p.y);

  // Rippled Arctic fjord wave normals
  float ripple1 = 0.0;
  float ripple2 = 0.0;
  if (isWater) {
    ripple1 = fbm(vec2(p.x * 16.0, waterZ * 2.8 - uTime * 0.85)) - 0.5;
    ripple2 = (noise(vec2(p.x * 58.0 + uTime * 0.5, waterZ * 9.0 - uTime * 2.1)) - 0.5);
    float dispScale = smoothstep(0.0, 0.04, waterDepth);
    skyP.x += (ripple1 * 0.026 + ripple2 * 0.010) * dispScale;
    skyP.y += ripple2 * 0.008 * dispScale;
  }

  float skyH = max(0.0, skyP.y - horizon);
  // Deep polar night zenith + subtle cold twilight band + Milky Way dust lane
  vec3 sky = mix(vec3(0.020, 0.052, 0.092), vec3(0.003, 0.008, 0.022), smoothstep(0.0, 0.62, skyH));
  float mwBand = exp(-pow((skyP.x * 0.62 - skyH * 0.95 + 0.18), 2.0) * 14.0);
  float mwDust = fbm(skyP * 6.5 + vec2(1.7, 3.1));
  sky += vec3(0.032, 0.048, 0.088) * mwBand * (0.45 + 0.55 * mwDust) * smoothstep(0.08, 0.35, skyH);

  // Crisp multi-scale starfield (reflected softly on water too)
  float starVis = smoothstep(0.04, 0.22, skyH) * (isWater ? 0.45 : 1.0);
  sky += starField(skyP * 1.15) * starVis;
  sky += starField(skyP * 2.4 + vec2(3.1, 1.7)) * 0.45 * starVis;

  vec3 aur = evalAurora(vec2(skyP.x, skyH + 0.05), uBass * 0.72 + uEnergy * 0.42) * (0.94 + uBass * 0.65);
  vec3 col = sky + aur;

  // 3-layer Lofoten glacial mountain amphitheater (distant haze -> mid jagged peaks -> foreground fjord rock)
  float valleyGap = smoothstep(0.02, 0.38, abs(skyP.x - 0.04));
  float hFar = (0.04 + auroraRidge(skyP.x, 1.3, 2.2) * 1.15) * (0.42 + 0.58 * valleyGap);
  float hMid = (0.015 + auroraRidge(skyP.x, 4.7, 3.8) * 1.05) * smoothstep(0.08, 0.48, abs(skyP.x - 0.02));
  float hNear = auroraRidge(skyP.x, 8.9, 5.4) * 0.72 * smoothstep(0.42, 0.88, abs(skyP.x));

  // Evaluate mountains in sky space (and automatically reflect them in the fjord water!)
  vec3 aurBounce = vec3(0.08, 0.36, 0.26) * (0.35 + uMid * 0.55) + aur * 0.18;
  float mFar = smoothstep(px, -px, skyH - hFar);
  if (mFar > 0.001) {
    float snowVeins = smoothstep(0.54, 0.78, fbm(vec2(skyP.x * 22.0, skyH * 36.0)));
    float rim = smoothstep(0.016, 0.0, hFar - skyH);
    vec3 cFar = vec3(0.012, 0.024, 0.044) + aurBounce * (0.28 + 0.42 * snowVeins + 0.65 * rim);
    col = mix(col, cFar, mFar);
  }
  float mMid = smoothstep(px, -px, skyH - hMid);
  if (mMid > 0.001) {
    float crag = ridged3(vec3(skyP.x * 18.0, skyH * 28.0, 1.2));
    float glacier = smoothstep(0.58, 0.84, crag);
    float rim = smoothstep(0.012, 0.0, hMid - skyH);
    vec3 cMid = vec3(0.007, 0.014, 0.026) + aurBounce * (0.18 + 0.48 * glacier + 0.80 * rim);
    col = mix(col, cMid, mMid);
  }
  float mNear = smoothstep(px, -px, skyH - hNear);
  if (mNear > 0.001) {
    float rim = smoothstep(0.008, 0.0, hNear - skyH);
    vec3 cNear = vec3(0.004, 0.007, 0.014) + aurBounce * (0.08 + 0.55 * rim);
    col = mix(col, cNear, mNear);
  }

  // Tiny warm Scandinavian red-rorbu cabin lanterns along the distant shoreline (plus water shimmer!)
  for (int c = 0; c < 3; c++) {
    float fc = float(c);
    vec2 lampPos = vec2(-0.48 + fc * 0.045, 0.008 + mod(fc, 2.0) * 0.004);
    if (fc > 1.5) lampPos = vec2(0.52, 0.010);
    float dL = length(vec2(skyP.x - lampPos.x, (skyH - lampPos.y) * (isWater ? 0.35 : 1.0)));
    float glow = exp(-dL * (isWater ? 85.0 : 220.0));
    col += vec3(1.0, 0.66, 0.24) * glow * (isWater ? 0.55 : 1.45);
  }

  if (isWater) {
    float fres = 0.24 + 0.68 * exp(-waterDepth * 4.4);
    vec3 deepWater = vec3(0.003, 0.009, 0.018);
    // Subtle glint on wave crests from aurora overhead
    float glint = smoothstep(0.22, 0.48, ripple2) * exp(-waterDepth * 3.0);
    col = mix(deepWater, col, fres) + aur * glint * 0.22;
    // Crisp dark shoreline seam
    col *= smoothstep(0.0, 0.006, waterDepth) * 0.65 + 0.35;
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(p.x * 0.55 + 0.5, 0.02, 0.98));
    float yLine = horizon - 0.006 + sp * 0.055;
    float dEq = abs(p.y - yLine);
    col += vec3(0.16, 1.0, 0.74) * (smoothstep(px * 1.4, 0.0, dEq) * 0.85 + exp(-dEq * 130.0) * 0.45) * (0.35 + sp * 0.75);
  }

  if (uLight > 0.5) {
    col = mix(vec3(0.92, 0.95, 0.98), vec3(0.08, 0.48, 0.52), clamp(length(aur) * 0.85, 0.0, 0.85));
  }
  vec3 outCol = uLight > 0.5 ? clamp(col, 0.0, 1.0) : acesToneMap(col * 1.10);
  outCol += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(outCol, 1.0);
}
`,

  // 7. OPTICAL DISPERSION PRISM — Real-Time 3D BK7 Crystal Prism on Anodized Optical Table & Cauchy Dispersion
  prism: COMMON_HEADER + `
vec3 spectralColor(float u) {
  vec3 c0 = vec3(1.00, 0.10, 0.08);
  vec3 c1 = vec3(1.00, 0.44, 0.05);
  vec3 c2 = vec3(1.00, 0.88, 0.14);
  vec3 c3 = vec3(0.12, 0.96, 0.44);
  vec3 c4 = vec3(0.06, 0.86, 1.00);
  vec3 c5 = vec3(0.20, 0.42, 1.00);
  vec3 c6 = vec3(0.62, 0.16, 1.00);
  float s = clamp(u, 0.0, 1.0) * 6.0;
  if (s < 1.0) return mix(c0, c1, s);
  if (s < 2.0) return mix(c1, c2, s - 1.0);
  if (s < 3.0) return mix(c2, c3, s - 2.0);
  if (s < 4.0) return mix(c3, c4, s - 3.0);
  if (s < 5.0) return mix(c4, c5, s - 4.0);
  return mix(c5, c6, s - 5.0);
}

float sdTriPrism(vec3 p, vec2 h) {
  vec3 q = abs(p);
  return max(q.z - h.y, max(q.x * 0.866025 + p.y * 0.5, -p.y) - h.x * 0.5);
}

float mapPrism(vec3 p) {
  vec3 q = p - vec3(0.0, 0.08, 0.0);
  q.xz = rot2(sin(uTime * 0.22) * 0.12 + uCam.x * 0.30) * q.xz;
  return sdTriPrism(q, vec2(0.86, 0.62)) - 0.018;
}

vec3 prismNormal(vec3 p) {
  vec2 e = vec2(0.0025, 0.0);
  return normalize(vec3(
    mapPrism(p + e.xyy) - mapPrism(p - e.xyy),
    mapPrism(p + e.yxy) - mapPrism(p - e.yxy),
    mapPrism(p + e.yyx) - mapPrism(p - e.yyx)
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uCam.x * 0.42 + sin(uTime * 0.14) * 0.08;
  float pitch = clamp(0.24 + uCam.y * 0.26, 0.05, 0.65);
  vec3 ro = vec3(sin(yaw) * 3.68, pitch * 2.15 + 0.22, cos(yaw) * 3.68);
  vec3 ta = vec3(0.0, 0.08, 0.0);
  vec3 cw = normalize(ta - ro);
  vec3 cu = normalize(cross(cw, vec3(0.0, 1.0, 0.0)));
  vec3 cv = cross(cu, cw);
  vec3 rd = normalize(uv.x * cu + uv.y * cv + 1.65 * cw);

  // Dark optical laboratory studio backdrop with subtle softbox gradient
  vec3 col = mix(vec3(0.016, 0.022, 0.036), vec3(0.006, 0.008, 0.015), clamp(rd.y * 1.6 + 0.35, 0.0, 1.0));
  col += vec3(0.06, 0.11, 0.19) * exp(-dot(rd.xy, rd.xy) * 2.2) * (0.42 + uEnergy * 0.28);

  // Precision black-anodized optical breadboard table (y = -0.37) with M6 mounting grid & caustics
  float tableY = -0.37;
  if (rd.y < -0.002) {
    float tTab = (tableY - ro.y) / rd.y;
    if (tTab > 0.0 && tTab < 18.0) {
      vec3 tp = ro + rd * tTab;
      float distFade = exp(-tTab * 0.16);
      float grain = fbm(vec2(tp.x * 18.0, tp.z * 3.5)) * 0.018;
      vec2 grid = fract(tp.xz * 3.4) - 0.5;
      float hole = smoothstep(0.11, 0.075, length(grid));
      float chamf = exp(-abs(length(grid) - 0.11) * 55.0);
      vec3 tabCol = vec3(0.022, 0.026, 0.034) + grain;
      tabCol = mix(tabCol, vec3(0.005, 0.006, 0.009), hole * 0.92);
      tabCol += vec3(0.09, 0.11, 0.15) * chamf * 0.35;

      // Soft contact shadow directly under triangular crystal plinth
      float prSh = exp(-dot(tp.xz * vec2(1.4, 1.25), tp.xz * vec2(1.4, 1.25)) * 2.6);
      tabCol *= 1.0 - prSh * 0.72;

      // Incident white-blue laser reflection pool along left optical axis
      if (tp.x < -0.22) {
        float beamY = -0.08 * (tp.x + 0.25);
        float dL = abs(tp.z - beamY);
        tabCol += vec3(0.68, 0.88, 1.0) * exp(-dL * 8.5) * exp(-abs(tp.x + 0.55) * 0.65) * (0.28 + uEnergy * 0.38);
      }

      // Vivid Cauchy rainbow caustic projection across the anodized breadboard surface (x > 0.2)
      if (tp.x > 0.16) {
        float dx = tp.x - 0.16;
        float fanSpan = 0.22 + dx * 0.72;
        float fanU = (0.12 - tp.z / max(0.2, fanSpan)) * 0.5 + 0.5;
        if (fanU > -0.1 && fanU < 1.1) {
          float fBin = fft(clamp(fanU, 0.03, 0.94));
          float mask = smoothstep(0.0, 0.12, fanU) * smoothstep(1.0, 0.88, fanU) * exp(-dx * 0.55);
          float specCatch = 0.65 + 0.35 * (1.0 - hole) + grain * 18.0;
          float ripple = 0.78 + 0.22 * sin(tp.x * 16.0 - uFlow * 4.0 + fanU * 14.0);
          tabCol += spectralColor(fanU) * mask * specCatch * ripple * (0.22 + fBin * 0.68) * (1.0 - hole * 0.8);
        }
      }
      col = mix(col, tabCol, distFade);
    }
  }

  // Optical collimated laser beam (world-space analytic distance-to-ray from left into left crystal facet)
  vec3 entryW = vec3(-0.26, 0.06, 0.0);
  vec3 inDir = normalize(vec3(1.0, -0.14, 0.0));
  for (int s = 0; s < 16; s++) {
    float frac = float(s) / 15.0;
    vec3 bp = entryW - inDir * (frac * 2.45 + 0.01);
    float wMod = uShowEqLine > 0.5 ? wave(clamp(1.0 - frac, 0.02, 0.98)) * (0.012 + uBass * 0.028) : 0.0;
    bp.y += wMod;
    vec3 rel = bp - ro;
    float tP = max(0.0, dot(rel, rd));
    float dRay = length(ro + rd * tP - bp);
    col += vec3(0.90, 0.96, 1.0) * (exp(-dRay * 65.0) * 0.28 + exp(-dRay * 14.0) * 0.025) * (0.95 + uEnergy * 0.6);
  }

  // Emerging 24-wavelength Cauchy rainbow volumetric light sheet fanning out right of prism
  vec3 exitW = vec3(0.24, 0.03, 0.0);
  vec3 outProj = exitW;
  float tPlane = (ro.z * -1.0) / (abs(rd.z) < 0.0001 ? 0.0001 : rd.z);
  if (tPlane > 0.0 && tPlane < 12.0) {
    vec3 hp = ro + rd * tPlane;
    if (hp.x > 0.22 && hp.x < 3.4) {
      float dx = hp.x - 0.22;
      vec3 fan = vec3(0.0);
      for (int b = 0; b < 24; b++) {
        float u = float(b) / 23.0;
        float mag = fft(0.03 + u * 0.90);
        float bend = pow(u, 1.18);
        float slope = 0.24 - bend * (0.90 + uBass * 0.08);
        float yRay = 0.03 - (u - 0.35) * 0.14 + dx * slope;
        float dRay = abs(hp.y - yRay);
        float spread = 0.018 + dx * (0.068 + mag * 0.028);
        fan += spectralColor(u) * (exp(-dRay / spread) * (0.042 + mag * 0.12) + exp(-dRay * (95.0 / (1.0 + dx * 2.5))) * (0.14 + mag * 0.45));
      }
      col += fan * smoothstep(0.22, 0.30, hp.x) * exp(-dx * 0.42);
    }
    // Fine coherent laser core line in z=0 plane on left side
    if (hp.x < -0.22 && hp.x > -3.2) {
      float dx = -0.22 - hp.x;
      float wMod = uShowEqLine > 0.5 ? wave(clamp(1.0 - dx * 0.36, 0.02, 0.98)) * (0.010 + uBass * 0.024) : 0.0;
      float yIn = 0.06 + dx * 0.14 + wMod;
      float dIn = abs(hp.y - yIn);
      col += vec3(0.92, 0.97, 1.0) * (exp(-dIn * 145.0) * (1.25 + uEnergy * 0.85) + exp(-dIn * 22.0) * 0.18);
      // Glinting lab dust motes floating through laser path
      vec2 dg = vec2(hp.x * 22.0 - uFlow * 1.1, hp.y * 22.0);
      vec2 id = floor(dg), f = fract(dg) - 0.5;
      float mote = smoothstep(0.20, 0.02, length(f)) * step(0.86, hash(id)) * exp(-dIn * 18.0);
      col += vec3(0.92, 0.98, 1.0) * mote * 0.85;
    }
  }

  // Raymarch beveled 3D BK7 optical crystal prism with glass Fresnel & internal rainbow glow
  float t = 0.2;
  bool hit = false;
  for (int i = 0; i < 56; i++) {
    vec3 p = ro + rd * t;
    float d = mapPrism(p);
    if (d < 0.002) { hit = true; break; }
    if (t > 9.0) break;
    t += d * 0.82;
  }
  if (hit) {
    vec3 hp = ro + rd * t;
    vec3 n = prismNormal(hp);
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.2);
    vec3 ref = reflect(rd, n);
    vec3 keyL = normalize(vec3(0.65, 0.88, 0.55));
    float spec = pow(max(dot(ref, keyL), 0.0), 96.0);
    float rim = pow(1.0 - max(dot(n, -rd), 0.0), 5.0);

    // Internal chromatic caustic fanning from left facet to right facet inside crystal body
    float prog = clamp((hp.x + 0.30) / 0.60, 0.0, 1.0);
    vec3 internal = vec3(0.0);
    for (int k = 0; k < 8; k++) {
      float u = float(k) / 7.0;
      float yi = mix(0.06, 0.03 - (u - 0.35) * 0.14, prog);
      float bi = fft(0.04 + u * 0.88);
      internal += spectralColor(u) * exp(-abs(hp.y - yi) / (0.025 + prog * 0.065)) * (0.14 + bi * 0.42);
    }
    vec3 glassTint = mix(vec3(0.06, 0.14, 0.22), vec3(0.65, 0.88, 1.0), fres);
    vec3 prismCol = col * 0.52 + glassTint * (0.28 + fres * 0.72) + internal * 0.72 + vec3(1.0, 0.99, 0.96) * spec * 1.55;
    // Subtle iridescent edge dispersion along beveled crystal ridges
    float edge = smoothstep(0.55, 0.95, rim);
    prismCol += spectralColor(fract(hp.y * 1.4 + uTime * 0.08)) * edge * (0.32 + uHigh * 0.45);
    col = mix(col, prismCol, 0.84 + fres * 0.14);
  }

  // Intense pinpoint facet scatter flare where laser strikes left face
  vec3 relE = entryW - ro;
  float te = max(0.0, dot(relE, rd));
  float de = length(ro + rd * te - entryW);
  col += vec3(0.96, 0.99, 1.0) * exp(-de * 26.0) * (0.58 + uEnergy * 0.68);

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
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
  gl_FragColor = vec4(clamp(applyStageLight(pow(max(col, 0.0), vec3(0.93))), 0.0, 1.0), 1.0);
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
  gl_FragColor = vec4(clamp(applyStageLight(pow(max(col, 0.0), vec3(0.95))), 0.0, 1.0), 1.0);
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
  gl_FragColor = vec4(clamp(applyStageLight(pow(max(col, 0.0), vec3(0.95))), 0.0, 1.0), 1.0);
}
`,

  // 11. MOONLIT SPRUCE TREEHOUSE — Procedural Alpine Ridge, Harvest Moon Lake, Aurora & Cedar Balcony
  treehouse: COMMON_HEADER + `
float spruceRidge(float x, float seed, float freq, float amp) {
  float m = fbm(vec2(x * freq + seed, seed * 0.43)) * amp;
  float pines = abs(sin(x * freq * 38.0 + seed * 7.1)) * 0.014 + abs(sin(x * freq * 67.0 + seed * 3.7)) * 0.008;
  return m + pines;
}

void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 cam = vec2(uCam.x * 0.16 + sin(uTime * 0.12) * 0.025, uCam.y * 0.09);
  vec2 p = uv + cam;

  // Deep alpine twilight sky + twinkling stars
  float horY = -0.04;
  float skyU = clamp((p.y - horY) * 1.45, 0.0, 1.0);
  vec3 col = mix(vec3(0.055, 0.135, 0.215), vec3(0.008, 0.018, 0.048), pow(skyU, 0.82));
  col += starField(p * 1.35) * smoothstep(0.10, 0.58, skyU) * 0.92;

  // Subtle flowing emerald-to-cyan alpine aurora ribbons synced to mids & highs
  for (int k = 0; k < 2; k++) {
    float fk = float(k);
    float bandX = p.x * (1.8 + fk * 0.8) + fk * 1.4;
    float curve = 0.24 + fk * 0.09 + sin(bandX + uTime * (0.24 + fk * 0.08)) * 0.055 + cos(bandX * 1.7 - uTime * 0.18) * 0.028;
    float vert = (p.y - curve);
    float curtain = exp(-abs(vert) * (10.0 - fk * 2.0)) * smoothstep(-0.08, 0.02, vert) * (0.45 + 0.55 * sin(bandX * 9.0 + uTime * 0.45));
    float fAur = fft(clamp(0.12 + abs(p.x) * 0.72 + fk * 0.15, 0.03, 0.92));
    vec3 aCol = mix(vec3(0.12, 0.92, 0.64), vec3(0.28, 0.68, 1.0), clamp(vert * 5.0 + fk * 0.5, 0.0, 1.0));
    col += aCol * curtain * (0.14 + fAur * 0.42 + uHigh * 0.20);
  }

  // Silver Harvest Moon with detailed fBm mare craters & atmospheric corona
  vec2 moonPos = vec2(0.20, 0.24);
  vec2 mp = p - moonPos;
  float md = length(mp);
  float moonR = 0.086 + uBass * 0.004;
  col += vec3(0.55, 0.76, 0.95) * exp(-md * 5.8) * (0.34 + uEnergy * 0.18);
  col += vec3(0.95, 0.94, 0.86) * exp(-md * 18.0) * 0.28;
  if (md < moonR + 0.006) {
    float mask = smoothstep(moonR + 0.004, moonR - 0.004, md);
    vec2 mN = mp / moonR;
    float z = sqrt(max(0.0, 1.0 - dot(mN, mN)));
    float mare = fbm(mN * 4.2 + vec2(1.7, 3.1));
    float craters = fbm(mN * 14.0 + vec2(4.2, 0.8));
    vec3 mSurf = mix(vec3(0.68, 0.72, 0.78), vec3(0.98, 0.96, 0.90), smoothstep(0.32, 0.68, mare * 0.75 + craters * 0.25));
    col = mix(col, mSurf * (0.72 + 0.34 * z), mask);
  }

  // Wispy backlit mountain clouds
  if (p.y > 0.0) {
    float cl = fbm(vec2(p.x * 2.6 + uTime * 0.015, p.y * 5.8));
    float cMask = smoothstep(0.46, 0.78, cl) * smoothstep(0.0, 0.24, p.y) * smoothstep(0.58, 0.14, p.y);
    vec3 cCol = mix(vec3(0.04, 0.08, 0.15), vec3(0.62, 0.76, 0.88), exp(-md * 2.4));
    col = mix(col, cCol, cMask * 0.42);
  }

  // Distant Mountain Lake reflecting moonlit sky & peaks
  if (p.y < horY) {
    float depth = max(0.005, horY - p.y);
    float rip = sin(p.x * 28.0 + 0.8 / depth - uFlow * 2.8) * (0.004 + uBass * 0.012);
    vec3 lakeCol = mix(vec3(0.045, 0.115, 0.185), vec3(0.010, 0.025, 0.055), clamp(depth * 2.6, 0.0, 1.0));
    float mGlint = exp(-abs(p.x - moonPos.x + rip * 2.8) * (9.5 - depth * 6.0)) * exp(-depth * 1.9);
    float waveSpark = pow(max(0.0, 0.5 + 0.5 * sin(0.65 / depth * 4.5 - uFlow * 3.8 + p.x * 16.0)), 6.0);
    lakeCol += vec3(0.86, 0.92, 0.98) * mGlint * (0.38 + waveSpark * 0.65 + uMid * 0.28);
    // Faint aurora mirror shimmer
    lakeCol += vec3(0.10, 0.78, 0.56) * exp(-depth * 3.2) * (0.08 + uHigh * 0.18) * (0.5 + 0.5 * sin(p.x * 7.0 + uTime * 0.6));
    col = lakeCol;
  }

  // Three receding layers of misty PNW spruce-covered mountain ridges
  for (int l = 0; l < 3; l++) {
    float fl = float(l);
    float baseY = horY + 0.015 - fl * 0.032;
    float rh = baseY + spruceRidge(p.x * (1.0 + fl * 0.35), 2.1 + fl * 4.7, 1.6 + fl * 0.7, 0.20 - fl * 0.038);
    if (p.y < rh && p.y > horY - 0.16) {
      vec3 rCol = mix(vec3(0.065, 0.125, 0.195), vec3(0.012, 0.028, 0.044), fl / 2.0);
      float rim = exp(-abs(p.y - rh) * 75.0) * exp(-abs(p.x - moonPos.x) * 1.6);
      rCol += vec3(0.55, 0.76, 0.92) * rim * (0.28 - fl * 0.06);
      col = mix(col, rCol, 0.92);
    }
    // Layered blue valley mist hugging bases of spruce ridges
    float mist = exp(-pow((p.y - (baseY + 0.01)) * 18.0, 2.0)) * (0.45 + 0.55 * fbm(vec2(p.x * 3.2 + uTime * 0.03 * (fl + 1.0), fl * 5.0)));
    col += vec3(0.18, 0.34, 0.46) * mist * (0.14 + uEnergy * 0.08);
  }

  // Floating subtle harmonic spruce-canopy sound motes across valley clearing
  float eqBand = fft(clamp(suv.x, 0.04, 0.94));
  if (uShowEqLine > 0.5) {
    float ly = -0.06 + wave(clamp(suv.x, 0.02, 0.98)) * (0.036 + uEnergy * 0.028);
    col += mix(vec3(0.24, 0.92, 0.72), vec3(1.0, 0.80, 0.38), suv.x) * (exp(-abs(p.y - ly) * 180.0) * 0.95 + exp(-abs(p.y - ly) * 28.0) * 0.18);
  }
  // Golden drifting fireflies synchronized to spectrum
  for (int i = 0; i < 16; i++) {
    float fi = float(i);
    vec2 fp = vec2(sin(fi * 2.7 + uTime * (0.25 + mod(fi, 3.0) * 0.08)) * 0.68, -0.14 + cos(fi * 1.9 + uTime * 0.35) * 0.24);
    float fv = fft(clamp(fi / 16.0, 0.05, 0.92));
    float dF = length(p - fp);
    col += mix(vec3(1.0, 0.84, 0.36), vec3(0.32, 0.96, 0.74), mod(fi, 2.0)) * exp(-dF * (52.0 - fv * 16.0)) * (0.28 + fv * 0.95);
  }

  // Aspect-Adaptive 3D Cedar Treehouse Veranda, Perspective Deck Planks, Spruce Boughs & Brass Lantern (4:3 to 32:9)
  float hw = glHalfW();
  float postX = max(0.56, hw - 0.11);
  vec2 lanPos = vec2(-postX + 0.18 + sin(uTime * 1.15) * 0.012 - uCam.x * 0.04, 0.21 + uCam.y * 0.025);

  // 3D perspective cedar deck planks below lower railing
  float deckHorizon = -0.33 + uCam.y * 0.02;
  if (uv.y < deckHorizon) {
    float dy = max(0.008, deckHorizon - uv.y);
    float pz = 0.24 / dy;
    float px = (uv.x - uCam.x * 0.04) / (0.35 + dy * 1.8);
    float plankId = floor(px * 9.0);
    float plankSeam = smoothstep(0.05, 0.015, abs(fract(px * 9.0) - 0.5));
    float dGrain = fbm(vec2(px * 18.0 + plankId * 3.1, pz * 2.5));
    vec3 deckWood = mix(vec3(0.055, 0.032, 0.018), vec3(0.135, 0.076, 0.040), dGrain) * (1.0 - 0.55 * plankSeam);
    float lanPool = exp(-abs(uv.x - lanPos.x) * 2.6) * exp(-dy * 3.5);
    deckWood += vec3(1.0, 0.58, 0.22) * lanPool * (0.38 + uBass * 0.30);
    deckWood += vec3(0.24, 0.42, 0.62) * exp(-abs(uv.x - moonPos.x) * 2.4) * 0.16;
    col = mix(col, deckWood * exp(-dy * 1.2), smoothstep(deckHorizon + 0.004, deckHorizon - 0.004, uv.y));
  }

  float postL = smoothstep(0.056, 0.048, abs(uv.x + postX - uCam.x * 0.04));
  float postR = smoothstep(0.056, 0.048, abs(uv.x - postX - uCam.x * 0.04));
  float midPosts = hw > 1.12 ? smoothstep(0.042, 0.036, abs(abs(uv.x - uCam.x * 0.04) - 0.72)) : 0.0;
  float eaveY = 0.385 + uCam.y * 0.03 - pow(uv.x / max(0.65, hw), 2.0) * 0.025;
  float eave = smoothstep(eaveY - 0.006, eaveY + 0.006, uv.y);
  float railY = -0.245 + uCam.y * 0.02;
  float railTop = smoothstep(0.022, 0.016, abs(uv.y - railY));
  float railBot = smoothstep(0.016, 0.011, abs(uv.y - (deckHorizon + 0.01)));
  float pickets = smoothstep(0.22, 0.13, abs(fract((uv.x - uCam.x * 0.04) * 11.0) - 0.5)) * step(uv.y, railY) * step(deckHorizon, uv.y);
  float woodMask = clamp(max(max(max(postL, postR), midPosts), max(eave, max(railTop, max(railBot, pickets)))), 0.0, 1.0);
  if (woodMask > 0.001) {
    float grain = fbm(vec2(uv.x * 38.0, uv.y * 9.0));
    vec3 cedar = mix(vec3(0.062, 0.036, 0.020), vec3(0.150, 0.085, 0.046), grain);
    float dLan = length(uv - lanPos);
    cedar += vec3(1.0, 0.58, 0.22) * exp(-dLan * 2.1) * (0.52 + uBass * 0.35);
    // Cylindrical top highlight on cedar handrail & moonlight rim on timber posts
    cedar += vec3(0.45, 0.62, 0.84) * exp(-abs(uv.y - (railY + 0.014)) * 220.0) * 0.32;
    cedar += vec3(0.28, 0.45, 0.66) * exp(-abs(abs(uv.x - uCam.x * 0.04) - (postX - 0.045)) * 180.0) * 0.25;
    col = mix(col, cedar, woodMask);
  }

  // Framing Evergreen Spruce Needle Boughs overhanging upper corners
  for (int b = -1; b <= 1; b += 2) {
    float fb = float(b);
    vec2 bp = vec2(uv.x - fb * (hw - 0.08), uv.y - 0.34);
    float boughR = length(bp * vec2(0.75, 1.45));
    float needles = 0.045 * abs(sin(atan(bp.y, bp.x) * 28.0 + fb));
    float bMask = smoothstep(0.22 + needles, 0.16, boughR) * step(0.16, uv.y);
    col = mix(col, vec3(0.014, 0.032, 0.028) + vec3(0.22, 0.44, 0.62) * smoothstep(0.28, 0.42, uv.y) * 0.18, bMask * 0.88);
  }

  // Hanging Warm Brass Porch Lantern gently swaying from left eave beam
  vec2 lp = uv - lanPos;
  float chain = smoothstep(0.006, 0.002, abs(lp.x)) * step(0.04, lp.y) * step(lp.y, 0.22);
  col = mix(col, vec3(0.10, 0.08, 0.07), chain);
  float glass = smoothstep(0.034, 0.024, abs(lp.x)) * smoothstep(0.048, 0.038, abs(lp.y));
  float lanPulse = 0.86 + 0.10 * sin(uTime * 3.1) + uBass * 0.35;
  col += vec3(1.0, 0.62, 0.20) * exp(-length(lp) * 4.5) * 0.32 * lanPulse;
  col += vec3(1.0, 0.86, 0.52) * exp(-length(lp) * 18.0) * 0.55 * lanPulse;
  col = mix(col, vec3(1.0, 0.92, 0.66) * lanPulse, glass * 0.92);
  float cap = smoothstep(0.044, 0.036, abs(lp.x)) * smoothstep(0.014, 0.006, abs(lp.y - 0.048)) + smoothstep(0.038, 0.032, abs(lp.x)) * smoothstep(0.010, 0.004, abs(lp.y + 0.046));
  col = mix(col, vec3(0.14, 0.09, 0.05), clamp(cap, 0.0, 1.0));

  col += vec3(0.10, 0.45, 0.38) * exp(-abs(p.y - (-0.08 + eqBand * 0.06)) * 42.0) * 0.08;

  gl_FragColor = vec4(acesToneMap(col * 1.08), 1.0);
}
`,

  // 12. OCULUS GLASS VILLA — Cantilevered Coastal Pavilion, Infinity Pool & Frosted Glass Acoustic Fins
  mansion: COMMON_HEADER + `
void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uCam.x * 0.22 + sin(uTime * 0.11) * 0.035;
  float pitch = uCam.y * 0.10;
  vec3 ro = vec3(yaw * 0.8, 0.52 + pitch, 3.2);
  vec3 rd = normalize(vec3(uv.x + yaw * 0.18, uv.y - pitch * 0.3 - 0.04, -1.45));

  // Blue-hour architectural twilight sky with rose-gold western horizon band
  float skyH = clamp(rd.y * 2.1 + 0.02, 0.0, 1.0);
  vec3 skyCol = mix(vec3(0.92, 0.44, 0.28), vec3(0.24, 0.22, 0.44), smoothstep(0.0, 0.34, skyH));
  skyCol = mix(skyCol, vec3(0.025, 0.055, 0.125), smoothstep(0.32, 0.92, skyH));
  skyCol += starField(rd.xy * 1.5) * smoothstep(0.36, 0.88, skyH) * 0.65;
  // Soft western sunset solar glow
  vec2 sunP = vec2(rd.x - 0.28, rd.y - 0.03);
  skyCol += vec3(1.0, 0.56, 0.28) * exp(-length(sunP) * 4.5) * (0.42 + uBass * 0.18);
  // Thin architectural cirrus bands
  if (rd.y > 0.0) {
    vec2 clUv = rd.xz / (rd.y + 0.18);
    float cl = fbm(clUv * 1.2 + vec2(uTime * 0.012, 0.0));
    float cMask = smoothstep(0.50, 0.82, cl) * smoothstep(0.0, 0.14, rd.y) * smoothstep(0.52, 0.12, rd.y);
    skyCol = mix(skyCol, vec3(1.0, 0.64, 0.48), cMask * 0.34);
  }
  vec3 col = skyCol;

  // Distant coastal headland silhouette across twilight bay
  if (rd.y > -0.02 && rd.y < 0.14) {
    float head = 0.012 + 0.055 * fbm(vec2(rd.x * 2.4 + 3.2, 1.1)) * smoothstep(-0.15, 0.6, -rd.x);
    col = mix(col, vec3(0.045, 0.055, 0.095), smoothstep(head + 0.005, head - 0.004, rd.y) * 0.88);
  }

  // Horizon ocean bay water plane behind infinity pool lip
  float horY = 0.0;
  if (rd.y < -0.002) {
    float tOcean = -ro.y / rd.y;
    if (tOcean > 0.0 && tOcean < 65.0) {
      vec3 op = ro + rd * tOcean;
      float w = sin(op.z * 1.8 + op.x * 0.8 + uTime * 1.6) * 0.5 + 0.5;
      vec3 sea = mix(vec3(0.025, 0.065, 0.135), vec3(0.10, 0.18, 0.28), w * 0.55);
      sea += vec3(1.0, 0.58, 0.34) * exp(-abs(op.x - 1.2) * 0.35) * exp(-tOcean * 0.05) * (0.28 + pow(w, 3.0) * 0.45);
      col = mix(skyCol, sea, exp(-tOcean * 0.025));
    }
  }

  // Architectural Infinity Reflection Pool & Honed Travertine Deck (y = -0.18 in screen-space floor plane)
  float poolY = -0.14;
  if (rd.y < poolY * 0.3 + 0.04 && suv.y < 0.44) {
    float yNorm = clamp((0.44 - suv.y) / 0.44, 0.0, 1.0);
    float dPool = max(0.02, 1.0 - yNorm * 0.85);
    float cx = uv.x - yaw * 0.25;
    float rip = sin(yNorm * 46.0 - uFlow * 3.8 + abs(cx) * 14.0) * (0.006 + uBass * 0.018);
    vec2 refDir = normalize(vec2(cx + rip, max(0.04, yNorm * 0.65)));
    vec3 refSky = mix(vec3(0.92, 0.46, 0.30), vec3(0.03, 0.07, 0.16), smoothstep(0.0, 0.55, refDir.y));
    refSky += vec3(1.0, 0.62, 0.34) * exp(-length(vec2(cx - 0.18 + rip * 1.8, yNorm * 0.35)) * 4.2) * 0.42;
    vec3 poolCol = mix(vec3(0.03, 0.09, 0.14), refSky * 0.72, 0.55 + 0.35 * (1.0 - yNorm));
    // Crisp dark stone infinity weir edge lip
    float weir = smoothstep(0.022, 0.0, yNorm);
    poolCol = mix(poolCol, vec3(0.045, 0.052, 0.068), weir * 0.92);
    // Warm architectural underwater strip LED along left stone deck edge
    float sideDeck = smoothstep(0.56, 0.60, -cx + yNorm * 0.36);
    if (sideDeck > 0.001) {
      float tile = 0.88 + 0.12 * fbm(vec2(cx * 22.0, yNorm * 32.0));
      poolCol = mix(poolCol, vec3(0.09, 0.095, 0.115) * tile + vec3(1.0, 0.66, 0.32) * exp(-abs(-cx + yNorm * 0.36 - 0.58) * 35.0) * (0.45 + uBass * 0.25), sideDeck);
    }
    col = mix(col, poolCol, smoothstep(0.45, 0.42, suv.y));
  }

  // Centerpiece 28-Band Frosted-Glass Architectural Acoustic Fins standing along the infinity pool
  if (suv.x > 0.16 && suv.x < 0.84 && suv.y > 0.10 && suv.y < 0.80) {
    float nx = (suv.x - 0.16) / 0.68;
    float bi = floor(nx * 28.0);
    float cell = fract(nx * 28.0);
    float u = (bi + 0.5) / 28.0;
    float fBin = clamp(0.02 + pow(u, 1.18) * 0.86, 0.02, 0.95);
    float amp = fft(fBin);
    float peak = max(amp, max(fft(clamp(fBin - 0.016, 0.01, 0.96)), fft(clamp(fBin + 0.016, 0.01, 0.96))) * 0.94);

    float baseY = 0.43;
    float barH = 0.024 + pow(amp, 0.84) * 0.28;
    float barTop = baseY + barH;
    float capY = barTop + (peak - amp) * 0.22 + 0.012;
    float colM = smoothstep(0.14, 0.28, cell) * smoothstep(0.86, 0.72, cell);
    float bevel = 1.0 - smoothstep(0.28, 0.44, cell) * smoothstep(0.72, 0.56, cell);
    float inBar = smoothstep(baseY - 0.003, baseY + 0.004, suv.y) * smoothstep(barTop + 0.005, barTop - 0.003, suv.y) * colM;
    float hNorm = clamp((suv.y - baseY) / max(0.01, barH), 0.0, 1.0);
    vec3 finCol = mix(vec3(0.32, 0.78, 0.98), vec3(1.0, 0.76, 0.42), u * 0.45 + hNorm * 0.55);

    col = mix(col, col * 0.52 + finCol * (0.48 + amp * 0.72), inBar * 0.72);
    col += finCol * inBar * bevel * (0.42 + amp * 0.55);
    col += vec3(1.0, 0.90, 0.68) * smoothstep(0.005, 0.0014, abs(suv.y - capY)) * colM * (0.78 + amp * 0.55);

    // Real perspective rippled reflection cast down across infinity pool water
    if (suv.y < baseY) {
      float dy = baseY - suv.y;
      float rCell = fract(nx * 28.0 + sin(dy * 95.0 - uFlow * 4.5 + bi) * 0.05);
      float rColM = smoothstep(0.12, 0.28, rCell) * smoothstep(0.88, 0.72, rCell);
      col += finCol * smoothstep(barH * 1.15, 0.0, dy) * rColM * exp(-dy * 5.8) * (0.34 + amp * 0.55);
    }
  }

  // Cantilevered Architectural Board-Formed Concrete Soffit with Elliptical Sky Oculus & Recessed Warm Cove
  float hw = glHalfW();
  float soffitY = 0.78 + uCam.y * 0.03 - pow(uv.x / max(0.65, hw), 2.0) * 0.035;
  // Elliptical oculus aperture cut cleanly through the cantilevered concrete roof slab!
  vec2 oculusP = vec2(uv.x - uCam.x * 0.04, (suv.y - 0.90 - uCam.y * 0.03) * 2.65);
  float dOculus = length(oculusP) - 0.24;
  float inOculus = smoothstep(0.008, -0.008, dOculus);
  float soffitMask = smoothstep(soffitY - 0.008, soffitY + 0.006, suv.y) * (1.0 - inOculus);
  if (soffitMask > 0.001) {
    float conc = 0.86 + 0.14 * fbm(vec2(uv.x * 18.0, suv.y * 14.0));
    float boardSeam = 1.0 - 0.18 * exp(-abs(fract(uv.x * 5.5) - 0.5) * 55.0);
    vec3 concrete = vec3(0.055, 0.062, 0.075) * conc * boardSeam;
    float cove = exp(-abs(suv.y - (soffitY + 0.030)) * 125.0) * smoothstep(0.05, 0.14, suv.x) * smoothstep(0.95, 0.86, suv.x);
    concrete += vec3(1.0, 0.72, 0.38) * cove * (0.78 + uBass * 0.65);
    // Warm architectural ring cove lining the inner concrete thickness of the oculus skylight
    concrete += vec3(1.0, 0.74, 0.42) * exp(-abs(dOculus) * 48.0) * (0.95 + uMid * 0.65);
    col = mix(col, concrete, soffitMask);
  }
  // Oculus inner slab thickness rim visible at edge of skylight
  col += vec3(1.0, 0.76, 0.46) * exp(-abs(dOculus) * 85.0) * smoothstep(soffitY - 0.01, soffitY + 0.02, suv.y) * (0.55 + uEnergy * 0.45);
  col += vec3(1.0, 0.68, 0.34) * exp(-abs(suv.y - soffitY) * 26.0) * (0.14 + uBass * 0.18);

  // Aspect-adaptive slender matte-black steel mullion columns framing the pavilion from 4:3 to 32:9
  float mulPos = max(0.55, hw - 0.16);
  float mulMain = smoothstep(0.018, 0.013, abs(abs(uv.x - uCam.x * 0.03) - mulPos));
  float mulInner = hw > 1.15 ? smoothstep(0.014, 0.010, abs(abs(uv.x - uCam.x * 0.03) - 0.72)) : 0.0;
  float mulMask = clamp(max(mulMain, mulInner), 0.0, 1.0) * (1.0 - inOculus);
  vec3 steelCol = vec3(0.026, 0.030, 0.040) + vec3(0.35, 0.24, 0.14) * exp(-abs(abs(uv.x - uCam.x * 0.03) - (mulPos - 0.014)) * 380.0) * 0.45;
  col = mix(col, steelCol, mulMask);

  if (uShowEqLine > 0.5) {
    float wx = clamp((suv.x - 0.14) / 0.72, 0.01, 0.99);
    float ly = 0.43 + wave(wx) * (0.042 + uEnergy * 0.03);
    float maskX = smoothstep(0.12, 0.18, suv.x) * smoothstep(0.88, 0.82, suv.x);
    col += vec3(0.76, 0.94, 1.0) * (exp(-abs(suv.y - ly) * 195.0) + exp(-abs(suv.y - ly) * 32.0) * 0.22) * maskX;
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

  // Crisp machined aerospace cupola bulkhead with aspect-adaptive panoramic bays (4:3 to 32:9)
  float hw = glHalfW();
  float archX = clamp(hw * 0.90, 0.58, 1.58);
  float archD = length(vec2(uv.x * (0.69 / archX), uv.y)) - 0.69;
  float outerArch = smoothstep(-px, px, archD);
  float strutOff = archX * 0.58;
  float strutLD = abs(uv.x + strutOff - uv.y * 0.44) - 0.014;
  float strutRD = abs(uv.x - strutOff + uv.y * 0.44) - 0.014;
  float cornerStrutL = (1.0 - smoothstep(-px, px, strutLD)) * step(0.16, -uv.x);
  float cornerStrutR = (1.0 - smoothstep(-px, px, strutRD)) * step(0.16, uv.x);
  float wideBayStrut = hw > 1.08 ? (1.0 - smoothstep(-px, px, abs(abs(uv.x) - 0.72) - 0.011)) * smoothstep(-0.36, -0.34, uv.y) : 0.0;
  float deckConsole = 1.0 - smoothstep(-0.355 - px, -0.355 + px, uv.y);
  float frame = clamp(outerArch + max(max(cornerStrutL, cornerStrutR), wideBayStrut) + deckConsole, 0.0, 1.0);
  float chamfer = exp(-abs(archD) * 180.0) + exp(-abs(strutLD) * 240.0) * step(0.16, -uv.x)
                + exp(-abs(strutRD) * 240.0) * step(0.16, uv.x) + exp(-abs(uv.y + 0.355) * 220.0);
  vec3 titanium = vec3(0.055, 0.068, 0.095) + vec3(0.14, 0.24, 0.36) * max(0.0, 0.55 - abs(uv.x) * 0.5) * 0.45;
  col = mix(col, titanium, frame * 0.96);
  col += vec3(0.42, 0.64, 0.85) * chamfer * 0.32;

  // Centerpiece Orbital Holographic 32-Band Curved Spectrum & Telemetry Arc projected on Cupola Glass
  float hudSpan = clamp(archX * 0.72, 0.48, 0.96);
  float hudZone = (1.0 - frame) * smoothstep(-0.36, -0.32, uv.y);
  if (hudZone > 0.005) {
    float hx = clamp((uv.x + hudSpan) / (2.0 * hudSpan), 0.0, 1.0);
    float inSpan = step(-hudSpan, uv.x) * step(uv.x, hudSpan);
    float bId = floor(hx * 32.0);
    float bLoc = fract(hx * 32.0);
    float fCoord = pow((bId + 0.5) / 32.0, 1.25) * 0.90 + 0.03;
    float amp = fft(fCoord) * (0.72 + 0.45 * pow(fCoord, 0.45));
    float normArcX = uv.x / max(0.48, hudSpan);
    float barBaseY = -0.31 + (normArcX * normArcX) * 0.08;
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
  float deckLed = exp(-abs(uv.y + 0.382) * 160.0) * step(abs(uv.x), hudSpan + 0.04);
  float deckBin = fft(clamp(abs(uv.x) / max(0.5, hudSpan), 0.03, 0.94));
  col += mix(vec3(0.10, 0.82, 1.0), vec3(1.0, 0.64, 0.18), deckBin) * deckLed * (0.45 + deckBin * 1.25);

  if (uShowEqLine > 0.5) {
    float wVal = wave(clamp(uv.x / (2.0 * hudSpan) + 0.5, 0.02, 0.98));
    float normArcX = uv.x / max(0.48, hudSpan);
    float wY = -0.33 + (normArcX * normArcX) * 0.07 + wVal * 0.045 * (0.45 + uEnergy);
    col += vec3(0.45, 0.94, 1.0) * exp(-abs(uv.y - wY) * 140.0) * step(abs(uv.x), hudSpan + 0.08) * (0.45 + uMid * 0.85);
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
  float hw = glHalfW();
  float winHalfW = clamp(hw * 0.82, 0.53, 1.48);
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

  // Drifting backlit snowflakes outside panoramic chalet window
  for (int s = 0; s < 20; s++) {
    float fi = float(s);
    vec2 sp = vec2((fract(fi * 0.37 + sin(uTime * 0.35 + fi) * 0.04) * 2.0 - 1.0) * (winHalfW + 0.12),
                   fract(fi * 0.29 - uTime * (0.07 + mod(fi, 3.0) * 0.025)) * 0.68 - 0.20);
    float sd = length(p - sp);
    col += vec3(0.92, 0.96, 1.0) * exp(-sd * 220.0) * 0.85;
  }

  // Timber cabin wall framing panoramic multi-bay picture window with frost-edged cedar mullions
  float winX = abs(uv.x) - winHalfW;
  float winY = max(-0.15 - uv.y, uv.y - 0.41);
  float winDist = max(winX, winY);
  float inWindow = 1.0 - smoothstep(-px, px, winDist);
  float mulV = 1.0 - smoothstep(0.008 - px, 0.008 + px, abs(uv.x));
  float mulSide = winHalfW > 0.85 ? (1.0 - smoothstep(0.008 - px, 0.008 + px, abs(abs(uv.x) - 0.56))) : 0.0;
  float mulH = 1.0 - smoothstep(0.007 - px, 0.007 + px, abs(uv.y - 0.15));
  float mullion = clamp(mulV + mulSide + mulH, 0.0, 1.0);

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

  // 15. ZEN KOI SANCTUARY — Procedural Cypress Pavilion, 3D-Shaded Koi, Lotus Blossoms, Washi Lanterns & Cymatic Moon Pond
  ryokan: COMMON_HEADER + `
// Returns vec3(bodyMask, finMask, cylindricalShade)
vec3 koiShape(vec2 p, vec2 pos, float dir, float phase) {
  vec2 q = p - pos;
  float c = cos(dir), s = sin(dir);
  q = vec2(q.x * c + q.y * s, -q.x * s + q.y * c);
  float wiggle = sin(phase - q.x * 34.0) * 0.013 * smoothstep(0.03, -0.09, q.x);
  q.y -= wiggle;
  float t = clamp((q.x + 0.078) / 0.135, 0.0, 1.0);
  float bodyW = 0.024 * sin(pow(t, 0.64) * 3.14159) + 0.003 * (1.0 - t);
  float body = smoothstep(bodyW + 0.0025, bodyW - 0.002, abs(q.y)) * step(-0.078, q.x) * step(q.x, 0.058);
  // Forked translucent caudal tail + fanned pectoral fins
  float tailW = 0.022 * clamp((-q.x - 0.066) * 26.0, 0.0, 1.0);
  float tailNotch = smoothstep(0.004, 0.010, abs(q.y) + (q.x + 0.105) * 0.25);
  float tail = smoothstep(tailW + 0.002, max(0.0, tailW - 0.008), abs(q.y)) * step(-0.112, q.x) * step(q.x, -0.066) * (0.5 + 0.5 * tailNotch);
  vec2 pecP = vec2(q.x - 0.018, abs(q.y) - bodyW * 0.72);
  pecP = rot2(-0.55) * pecP;
  float pec = smoothstep(0.015, 0.005, length(pecP * vec2(1.4, 0.75))) * step(0.0, abs(q.y) - bodyW * 0.55);
  float cyl = sqrt(max(0.0, 1.0 - pow(q.y / max(0.003, bodyW), 2.0)));
  return vec3(body, clamp(max(tail, pec), 0.0, 1.0), cyl);
}

void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float hw = glHalfW();
  vec2 cam = vec2(uCam.x * 0.14 + sin(uTime * 0.10) * 0.02, uCam.y * 0.08);
  vec2 p = uv + cam;
  float horY = -0.02;

  // Serene twilight indigo-jade garden sky + soft veiled moon
  float skyU = clamp((p.y - horY) * 1.65, 0.0, 1.0);
  vec3 col = mix(vec3(0.065, 0.135, 0.175), vec3(0.012, 0.028, 0.055), skyU);
  col += starField(p * 1.3) * smoothstep(0.18, 0.68, skyU) * 0.55;
  vec2 moonP = p - vec2(-0.12, 0.28);
  float md = length(moonP);
  col += vec3(0.75, 0.88, 0.94) * exp(-md * 6.5) * 0.28;
  col += vec3(0.98, 0.96, 0.88) * smoothstep(0.074, 0.066, md) * 0.92;

  // Layered misty Kyoto cedar & bamboo garden hillside silhouette
  float hill1 = horY + 0.09 + 0.05 * fbm(vec2(p.x * 2.2 + 1.4, 2.0));
  float hill2 = horY + 0.035 + 0.032 * fbm(vec2(p.x * 3.8 + 4.1, 0.7));
  if (p.y < hill1 && p.y >= horY) col = mix(col, vec3(0.028, 0.058, 0.072), 0.88);
  if (p.y < hill2 && p.y >= horY) col = mix(col, vec3(0.012, 0.032, 0.042), 0.94);

  // Distant mossy stone bank & delicate curved garden shrubs
  float bankH = horY + 0.015 + 0.022 * fbm(vec2(p.x * 8.5, 1.5)) * smoothstep(0.22, 0.62, abs(p.x));
  if (p.y < bankH && p.y > horY - 0.02) col = vec3(0.018, 0.030, 0.032);

  // Mirror Koi Pond with river pebbles, bass-driven cymatic concentric ripples & 3D-shaded swimming Koi
  if (p.y < horY) {
    float depth = max(0.005, horY - p.y);
    float dC = length(vec2(p.x * 0.85, (p.y + 0.20) * 1.9));
    float ripWave = sin(dC * 38.0 - uFlow * 4.4) * exp(-dC * 2.4);
    float rip2 = sin(p.x * 24.0 + 0.65 / depth - uFlow * 2.5) * 0.35;
    float ripOff = (ripWave * 0.012 + rip2 * 0.005) * (0.45 + uBass * 1.15);

    // Subtle submerged river-stone pebble mosaic visible through crystal garden water
    float pebbles = fbm(vec2(p.x * 28.0, (0.28 / depth) * 3.5));
    vec3 pond = mix(vec3(0.035, 0.095, 0.130), vec3(0.008, 0.022, 0.040), clamp(depth * 2.2, 0.0, 1.0));
    pond += vec3(0.022, 0.048, 0.055) * smoothstep(0.45, 0.78, pebbles) * smoothstep(0.04, 0.32, depth);
    float mRef = exp(-abs(p.x + 0.12 + ripOff * 2.8) * (7.5 - depth * 4.0)) * exp(-depth * 2.0);
    pond += vec3(0.84, 0.92, 0.96) * mRef * (0.34 + 0.45 * pow(max(0.0, 0.5 + 0.5 * ripWave), 2.0));
    pond += vec3(0.38, 0.84, 0.92) * pow(max(0.0, ripWave), 3.0) * (0.18 + uBass * 0.52);

    // Three graceful 3D-shaded Koi (Kohaku Red/White, Yamabuki Gold, Sanke Tri-Color) with pond-bed shadows & fins
    for (int f = 0; f < 3; f++) {
      float ff = float(f);
      float ph = uTime * (0.34 + ff * 0.09) + ff * 2.15;
      vec2 kPos = vec2(sin(ph) * 0.38 + (ff - 1.0) * 0.12, -0.15 + sin(ph * 1.8) * 0.08 - ff * 0.048);
      vec2 kVel = vec2(cos(ph) * 0.38, cos(ph * 1.8) * 0.144);
      float dir = atan(kVel.y, kVel.x);
      // Submerged shadow cast slightly below koi onto riverbed
      vec3 kShad = koiShape(p, kPos + vec2(0.008, -0.018), dir, uTime * 7.0 + ff * 2.4);
      pond *= 1.0 - 0.42 * max(kShad.x, kShad.y * 0.5);

      vec3 ks = koiShape(p, kPos, dir, uTime * 7.0 + ff * 2.4);
      if (ks.x > 0.001 || ks.y > 0.001) {
        float pat = fbm(p * 26.0 + kPos * 6.0 + ff * 5.0);
        vec3 baseKoi = f == 0
          ? mix(vec3(0.96, 0.94, 0.90), vec3(0.94, 0.24, 0.08), smoothstep(0.42, 0.58, pat))
          : (f == 1 ? vec3(0.98, 0.72, 0.16) : mix(mix(vec3(0.95, 0.93, 0.90), vec3(0.92, 0.22, 0.10), smoothstep(0.38, 0.52, pat)), vec3(0.06, 0.06, 0.08), smoothstep(0.68, 0.76, pat)));
        // 3D dorsal cylindrical shading + wet scale specular shimmer
        vec3 shadedKoi = baseKoi * (0.45 + 0.65 * ks.z) + vec3(1.0, 0.96, 0.86) * pow(ks.z, 8.0) * (0.28 + uEnergy * 0.25);
        pond = mix(pond, vec3(0.96, 0.88, 0.78), ks.y * 0.36);
        pond = mix(pond, shadedKoi, ks.x * 0.92);
      }
    }

    // Veined floating lotus pads & blooming pink-ivory lotus blossoms
    for (int lp = 0; lp < 4; lp++) {
      float fl = float(lp);
      vec2 padPos = vec2((fl - 1.5) * 0.30 + sin(uTime * 0.18 + fl) * 0.02, -0.14 - mod(fl, 2.0) * 0.13);
      vec2 dp = (p - padPos) * vec2(1.0, 2.05);
      float pr = length(dp);
      float pAng = atan(dp.y, dp.x);
      float pad = smoothstep(0.058, 0.050, pr) * smoothstep(0.08, 0.20, abs(pAng + fl * 0.7 - 1.2));
      if (pad > 0.001) {
        float veins = 0.82 + 0.18 * cos(pAng * 12.0) * smoothstep(0.0, 0.05, pr);
        vec3 padCol = mix(vec3(0.024, 0.078, 0.048), vec3(0.058, 0.155, 0.088), smoothstep(0.055, 0.01, pr)) * veins;
        pond = mix(pond, padCol, pad * 0.94);
      }
      // Blooming multi-petal lotus flower on alternating pads
      if (mod(fl, 2.0) < 0.5) {
        vec2 bp = (p - padPos - vec2(0.008, 0.006)) * vec2(1.0, 1.55);
        float br = length(bp);
        float petals = 0.020 + 0.007 * abs(cos(atan(bp.y, bp.x) * 5.0 + fl));
        float bloom = smoothstep(petals, petals - 0.006, br);
        vec3 lotusCol = mix(vec3(0.98, 0.94, 0.88), vec3(0.96, 0.52, 0.68), smoothstep(0.006, petals, br));
        lotusCol = mix(lotusCol, vec3(1.0, 0.82, 0.24), smoothstep(0.007, 0.003, br));
        pond = mix(pond, lotusCol * (0.85 + uMid * 0.35), bloom * 0.96);
      }
    }

    col = pond;
  }

  // Twin Glowing Floating Washi Paper Lanterns on pond + reflected gold shimmer
  for (int k = 0; k < 2; k++) {
    float fk = float(k);
    vec2 lp = vec2(k == 0 ? -0.34 : 0.32, k == 0 ? -0.10 : -0.16) + vec2(sin(uTime * 0.4 + fk * 2.2) * 0.015, cos(uTime * 0.5 + fk) * 0.006);
    float band = fft(k == 0 ? 0.14 : 0.62);
    vec2 dL = p - lp;
    float halo = exp(-length(dL) * 5.8);
    float box = smoothstep(0.040, 0.032, abs(dL.x)) * smoothstep(0.048, 0.040, abs(dL.y));
    float frame = step(0.032, abs(dL.x)) * step(abs(dL.x), 0.042) * step(abs(dL.y), 0.052);
    col += vec3(1.0, 0.62, 0.22) * halo * (0.28 + band * 0.42);
    col = mix(col, vec3(1.0, 0.88, 0.56) * (0.85 + band * 0.45), box * 0.92);
    col = mix(col, vec3(0.10, 0.06, 0.035), frame * 0.88);
    vec2 rL = p - vec2(lp.x, lp.y - 0.09);
    col += vec3(1.0, 0.60, 0.18) * exp(-abs(rL.x + sin(rL.y * 90.0 - uFlow * 4.0) * 0.008) * 26.0) * exp(-abs(rL.y) * 9.5) * smoothstep(0.02, -0.02, rL.y) * (0.40 + band * 0.45);
  }

  // Aspect-Adaptive Hinoki Cypress Pavilion: Left & Right Warm Shoji Screens, Overhanging Eave & Engawa Veranda (4:3 to 32:9)
  float postPos = max(0.55, hw - 0.15);
  float engawaY = -0.39 + uCam.y * 0.02;
  if (uv.y < engawaY) {
    float dy = max(0.006, engawaY - uv.y);
    float px = (uv.x - uCam.x * 0.03) / (0.42 + dy * 1.9);
    float seam = smoothstep(0.045, 0.012, abs(fract(px * 8.0) - 0.5));
    float hGrain = fbm(vec2(px * 22.0, (0.22 / dy) * 2.0));
    vec3 hinoki = mix(vec3(0.075, 0.045, 0.024), vec3(0.165, 0.100, 0.052), hGrain) * (1.0 - 0.5 * seam);
    hinoki += vec3(1.0, 0.64, 0.26) * exp(-abs(abs(uv.x) - postPos) * 2.8) * (0.24 + uBass * 0.18);
    col = mix(col, hinoki, smoothstep(engawaY + 0.004, engawaY - 0.004, uv.y));
  }

  float shojiSpan = smoothstep(postPos, postPos + 0.02, abs(uv.x - uCam.x * 0.03)) * step(engawaY, uv.y) * step(uv.y, 0.40);
  if (shojiSpan > 0.001) {
    float grid = step(0.88, fract((uv.x - uCam.x * 0.03) * 18.0)) + step(0.88, fract(uv.y * 12.0));
    vec3 paper = vec3(0.92, 0.66, 0.34) * (0.30 + uBass * 0.18 + 0.08 * fbm(uv * 45.0));
    col = mix(col, mix(paper, vec3(0.085, 0.050, 0.028), clamp(grid, 0.0, 1.0)), shojiSpan * 0.88);
  }
  float posts = smoothstep(0.042, 0.036, abs(abs(uv.x - uCam.x * 0.03) - postPos));
  float eaveY = 0.395 + uCam.y * 0.02 - pow(uv.x / max(0.65, hw), 2.0) * 0.022;
  float eave = smoothstep(eaveY - 0.006, eaveY + 0.006, uv.y);
  vec3 cypress = mix(vec3(0.048, 0.028, 0.018), vec3(0.11, 0.065, 0.036), fbm(uv * vec2(36.0, 9.0)));
  cypress += vec3(1.0, 0.66, 0.30) * exp(-abs(abs(uv.x - uCam.x * 0.03) - postPos) * 80.0) * 0.18;
  col = mix(col, cypress, clamp(max(posts, eave), 0.0, 1.0));

  if (uShowEqLine > 0.5) {
    float wx = clamp((suv.x - 0.14) / 0.72, 0.01, 0.99);
    float maskX = smoothstep(0.12, 0.18, suv.x) * smoothstep(0.88, 0.82, suv.x);
    float ly = -0.02 + wave(wx) * (0.042 + uEnergy * 0.03);
    col += vec3(1.0, 0.88, 0.56) * (exp(-abs(p.y - ly) * 195.0) * 1.05 + exp(-abs(p.y - ly) * 32.0) * 0.22) * maskX;
  }

  for (int s = 0; s < 12; s++) {
    float fs = float(s);
    vec2 sp = vec2(fract(fs * 0.173 + uTime * 0.032 + sin(uTime * 0.8 + fs) * 0.02) * 1.8 - 0.9, fract(0.85 - fs * 0.23 - uTime * 0.045) * 1.1 - 0.55);
    float pet = smoothstep(0.014, 0.004, length((p - sp) * vec2(1.0, 1.6)));
    col = mix(col, vec3(1.0, 0.78, 0.84), pet * 0.72);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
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
  vec2 uv = suv + pan * 0.45;
  // Bright sunlit botanical sky gradient visible through curved geodesic glass dome
  float skyH = clamp((uv.y - 0.22) * 1.35, 0.0, 1.0);
  vec3 sky = mix(vec3(0.62, 0.86, 0.94), vec3(0.12, 0.44, 0.74), pow(skyH, 0.78));
  // Warm sunlit solar corona shining near upper right dome glass
  float sunD = length((uv - vec2(0.72, 0.84)) * vec2(1.4, 1.0));
  sky += vec3(1.0, 0.94, 0.78) * exp(-sunD * 3.8) * 0.72;
  // Soft sunlit cumulus clouds drifting outside conservatory glass
  float cl = fbm(vec2(uv.x * 3.8 + uTime * 0.012, uv.y * 5.2));
  sky = mix(sky, vec3(0.95, 0.98, 1.0), smoothstep(0.46, 0.82, cl) * smoothstep(0.28, 0.60, uv.y) * 0.56);

  // Curved geodesic steel diagrid ribs & glass oculus skylight
  vec2 dUv = (uv - vec2(0.5, 0.16)) * vec2(1.0, 1.25);
  float rDome = length(dUv);
  float angDome = atan(dUv.y, dUv.x);
  float ribA = exp(-abs(sin(angDome * 12.0 + rDome * 6.5)) * (26.0 - blurAmt * 14.0));
  float ribB = exp(-abs(sin(angDome * 12.0 - rDome * 6.5)) * (26.0 - blurAmt * 14.0));
  float ring = exp(-abs(fract(rDome * 5.2) - 0.5) * (24.0 - blurAmt * 12.0));
  float struts = clamp(max(max(ribA, ribB), ring), 0.0, 1.0) * smoothstep(0.26, 0.44, uv.y);
  // Crisp white-silver painted architectural steel framing + subtle sunlit sky tint
  vec3 col = mix(sky, vec3(0.84, 0.90, 0.93), struts * 0.58);
  // Lower arched glass-curtain shadow framing
  float archGlow = exp(-abs(rDome - 0.88) * 8.0) * 0.25;
  col += vec3(0.85, 0.96, 0.94) * archGlow;

  // Lush layered tropical botanical canopy & palm fronds encircling conservatory basin
  float fol1 = 0.30 + 0.14 * fbm(vec2(uv.x * 7.5 + 1.2, 0.8)) + 0.05 * sin(uv.x * 26.0);
  float fol2 = 0.27 + 0.09 * fbm(vec2(uv.x * 13.0 + 4.4, 2.1)) * (0.45 + 0.55 * abs(uv.x - 0.5) * 2.0);
  if (uv.y < fol1 && uv.y > 0.24) {
    float shade = smoothstep(0.24, fol1, uv.y);
    vec3 fernFar = mix(vec3(0.04, 0.20, 0.16), vec3(0.14, 0.44, 0.28), shade);
    col = mix(col, fernFar, smoothstep(fol1 + 0.015, fol1 - 0.02, uv.y) * 0.92);
  }
  if (uv.y < fol2 && uv.y > 0.23) {
    float shade = smoothstep(0.23, fol2, uv.y);
    vec3 fernNear = mix(vec3(0.02, 0.14, 0.11), vec3(0.10, 0.36, 0.22), shade);
    col = mix(col, fernNear, smoothstep(fol2 + 0.01, fol2 - 0.015, uv.y) * 0.96);
  }
  // Curved white limestone terrace parapet separating botanical garden from lagoon
  float rim = exp(-abs(uv.y - 0.295) * 58.0);
  col = mix(col, vec3(0.76, 0.82, 0.80), rim * 0.55);

  // Shimmering turquoise-emerald conservatory lagoon beneath the amphitheater
  vec3 lagoon = mix(vec3(0.02, 0.22, 0.28), vec3(0.08, 0.48, 0.46), smoothstep(0.0, 0.30, uv.y));
  return mix(lagoon, col, smoothstep(0.27, 0.32, uv.y));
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
        float refSky = smoothstep(0.18, 0.85, refUv.y);
        vec3 envRef = mix(vec3(0.05, 0.30, 0.30), mix(vec3(0.42, 0.74, 0.82), vec3(0.92, 0.96, 0.90), refSky * 0.45), refSky) * vec3(0.55, 0.88, 0.86);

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

      // Refract conservatory sky/canopy tint cleanly without re-evaluating full dome fbm inside the 32-bar loop
      vec3 glassBg = bg * vec3(0.36, 0.60, 0.62) + vec3(0.10, 0.24, 0.28) * clamp(wN.y * 0.5 + 0.5, 0.0, 1.0);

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
  float wideRib = smoothstep(0.68, 0.78, abs(uv.x)) * (0.86 + 0.14 * cos(uv.x * 26.0)) * (0.90 + 0.10 * step(0.86, fract(uv.y * 8.0)));
  vec3 vaultSteel = mix(vec3(0.11, 0.13, 0.16), vec3(0.09, 0.30, 0.58), smoothstep(0.55, 0.66, r)) * groove * steelGrain;
  vaultSteel = mix(vaultSteel, vaultSteel * wideRib + vec3(0.03, 0.035, 0.045) * step(0.88, fract(abs(uv.x) * 3.5)), smoothstep(0.72, 0.92, abs(uv.x)));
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

  // Beveled dark-walnut timber window mullions & oak sill repeating cleanly across 4:3 through 32:9 ultrawide
  float mGrid = abs(fract(uv.x / 0.54 + 0.5) - 0.5) * 0.54;
  float mHoriz = abs(uv.y - 0.24);
  float mullionMask = (1.0 - smoothstep(0.012 - px, 0.012 + px, mGrid))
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
  gl_FragColor = vec4(clamp(applyStageLight(pow(max(col, vec3(0.0001)), vec3(0.95))), 0.0, 1.0), 1.0);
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
  gl_FragColor = vec4(clamp(applyStageLight(pow(max(col, vec3(0.0001)), vec3(0.95))), 0.0, 1.0), 1.0);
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
  gl_FragColor = vec4(clamp(applyStageLight(clamp(col, 0.0, 1.0)), 0.0, 1.0), 1.0);
}
`,

  // 29. HAWAIIAN WHALING WALL REEF 3D — True 3D Raymarched Humpback Whale Mother & Calf, Coral Amphitheater & Snell's Window Caustics
  wyland3d: COMMON_HEADER + `
float wylandSmin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
// True 3D Humpback Whale SDF (+X = rostrum +0.52, -X = tail flukes -0.68, Y = up, Z = lateral)
float sdHumpback3D(vec3 p, float t) {
  float tailPhase = smoothstep(0.10, -0.62, p.x);
  float wagY = sin(t * 1.55 - p.x * 3.6) * 0.078 * tailPhase;
  float pitch = cos(t * 1.55 - p.x * 3.6) * 0.16 * tailPhase;
  vec3 q = vec3(p.x, p.y - wagY, abs(p.z));

  // 1. Torso, ventral rorqual throat pouch & arched tubercle-studded rostrum
  float u = clamp((q.x + 0.56) / 1.08, 0.0, 1.0);
  float baseR = 0.132 * pow(max(0.001, sin(pow(u, 0.68) * 3.14159)), 0.76) + 0.014 * (1.0 - u);
  // Expanded lower throat pleats (u = 0.52..0.88) & flattened upper rostrum jaw (u > 0.74)
  float throatPouch = 0.036 * exp(-pow((u - 0.68) * 4.8, 2.0)) * smoothstep(0.02, -0.06, q.y);
  float rostrumFlat = smoothstep(0.70, 0.96, u);
  vec2 radYZ = vec2(baseR * mix(1.0, 0.56, rostrumFlat) + throatPouch, baseR * mix(0.92, 1.15, rostrumFlat * 0.5));
  float dTorso = (length(vec2(q.y, q.z) / max(vec2(0.006), radYZ)) - 1.0) * min(radYZ.x, radYZ.y);
  dTorso = max(dTorso, abs(q.x + 0.02) - 0.55);
  // Subtle rostral sensory tubercles along upper jaw (tapered off tip to prevent raymarch artifacts)
  if (u > 0.72 && u < 0.96 && q.y > 0.0) {
    dTorso += 0.0018 * (0.5 + 0.5 * sin(q.x * 58.0) * cos(q.z * 62.0)) * rostrumFlat * smoothstep(0.96, 0.82, u);
  }

  // 2. Characteristic low humped dorsal fin at aft third (x = -0.19)
  vec3 dp = vec3((q.x + 0.19) * 1.15, q.y - baseR * 0.86, q.z * 2.8);
  float dDorsal = length(dp * vec2(0.85, 1.35).xyx) - 0.034;
  float body = wylandSmin(dTorso, max(dDorsal, q.z - 0.016), 0.024);

  // 3. Long Sweeping Scalloped 3D Humpback Pectoral Flippers (Megaptera "big-winged")
  float flap = sin(t * 1.55 + 0.7) * 0.11;
  vec3 fp = q - vec3(0.13, -0.052, 0.088);
  // Sweep backward (-X), outward (+Z) & downward (-Y)
  vec3 fAxis = normalize(vec3(-0.46, -0.34 + flap, 0.82));
  float fAlong = clamp(dot(fp, fAxis), 0.0, 0.42);
  float fT = fAlong / 0.42;
  vec3 fPerp = fp - fAxis * fAlong;
  // Chord direction roughly along X, thickness normal perpendicular
  vec3 cDir = normalize(cross(vec3(0.0, 1.0, 0.35), fAxis));
  vec3 tDir = cross(fAxis, cDir);
  float fChordCoord = dot(fPerp, cDir);
  float fThickCoord = dot(fPerp, tDir);
  float scallop = 0.006 * sin(fT * 26.0) * smoothstep(0.05, 0.85, fT);
  float halfChord = (0.044 * sin(pow(fT, 0.55) * 3.14159) + 0.008 * (1.0 - fT)) + scallop;
  float halfThick = 0.011 * (1.0 - fT * 0.72) + 0.002;
  float dFlipper = length(vec2(max(0.0, abs(fChordCoord) - halfChord), max(0.0, abs(fThickCoord) - halfThick))) - 0.003;
  if (dot(fp, fAxis) < -0.02 || dot(fp, fAxis) > 0.43) dFlipper += 0.02;
  body = wylandSmin(body, dFlipper, 0.022);

  // 4. Broad Articulated 3D Horizontal Tail Flukes with Median Notch
  vec3 tp = vec3(q.x + 0.55, q.y, q.z);
  tp.xy = rot2(-pitch) * tp.xy;
  float zSpan = clamp(tp.z / 0.24, 0.0, 1.0);
  float leadX = -0.01 - zSpan * 0.075;
  float trailX = -0.105 - zSpan * 0.045 + 0.022 * exp(-tp.z * 28.0); // median V-notch
  float flukeThick = 0.010 * (1.0 - zSpan * 0.75) + 0.002;
  float dFluke = max(max(tp.x - leadX, trailX - tp.x), max(tp.z - 0.24, abs(tp.y) - flukeThick)) - 0.003;
  body = wylandSmin(body, dFluke, 0.018);

  return body;
}

vec2 mapWylandScene(vec3 p) {
  // Mother whale gliding gracefully across the sunlit reef amphitheater
  vec3 mCen = vec3(sin(uTime * 0.16) * 0.22 - 0.04, 0.11 + cos(uTime * 0.24) * 0.035, 0.0);
  vec3 mp = p - mCen;
  mp.xz = rot2(-0.24 + sin(uTime * 0.14) * 0.08) * mp.xz;
  mp.xy = rot2(0.06 * cos(uTime * 0.24)) * mp.xy;
  float dMom = sdHumpback3D(mp, uTime);

  // Young calf swimming in protective echelon formation slightly above & closer
  vec3 cCen = mCen + vec3(-0.22, -0.21, 0.28);
  vec3 cp = (p - cCen) / 0.54;
  cp.xz = rot2(-0.20 + sin(uTime * 0.14 + 0.6) * 0.09) * cp.xz;
  float dCalf = sdHumpback3D(cp, uTime * 1.25 + 1.4) * 0.54;

  return dMom < dCalf ? vec2(dMom, 0.0) : vec2(dCalf, 1.0);
}

vec3 calcWylandNorm(vec3 p) {
  vec2 e = vec2(0.0035, 0.0);
  return normalize(vec3(
    mapWylandScene(p + e.xyy).x - mapWylandScene(p - e.xyy).x,
    mapWylandScene(p + e.yxy).x - mapWylandScene(p - e.yxy).x,
    mapWylandScene(p + e.yyx).x - mapWylandScene(p - e.yyx).x
  ));
}

float waterCausticPattern(vec2 cUv) {
  vec2 w1 = vec2(fbm(cUv * 0.85 + vec2(uTime * 0.20, -uTime * 0.14)), fbm(cUv * 0.85 - vec2(uTime * 0.16, uTime * 0.18)));
  float c1 = exp(-min(abs(sin((cUv.x + w1.x * 2.2) * 2.9)), abs(cos((cUv.y + w1.y * 2.2) * 2.9))) * 13.0);
  float c2 = exp(-abs(sin((cUv.x - cUv.y + w1.y * 1.8) * 3.4 + uTime * 0.5)) * 15.0);
  return clamp(c1 + c2 * 0.55, 0.0, 1.4);
}

void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = fitUv(0.84);
  vec2 p = uv + vec2(uCam.x * 0.18 + sin(uTime * 0.14) * 0.03, uCam.y * 0.10);

  // 1. Pelagic Hawaiian Ocean Depth Gradient & Overhead Rippling Snell's Window
  float depthMix = smoothstep(0.55, -0.52, p.y);
  vec3 col = mix(vec3(0.08, 0.68, 0.82), vec3(0.008, 0.075, 0.220), pow(depthMix, 0.86));
  if (p.y > 0.16) {
    float ceilY = max(0.01, 0.56 - p.y);
    vec2 sUv = vec2(p.x / (0.40 + ceilY), 0.26 / (0.20 + ceilY) + uTime * 0.12);
    float ripples = fbm(sUv * 4.6 + vec2(sin(uTime * 0.7), cos(uTime * 0.6)));
    float snell = exp(-pow(p.x * 1.05, 2.0)) * smoothstep(0.16, 0.52, p.y);
    col += mix(vec3(0.28, 0.92, 0.96), vec3(0.96, 1.0, 0.96), ripples) * snell * (0.50 + ripples * 0.44);
  }

  // 2. Diagonal Volumetric Sunbeams Piercing Crystal Hawaiian Water
  float rayCoord = p.x * 5.4 - p.y * 2.2;
  float rays = pow(max(0.0, 0.5 + 0.5 * sin(rayCoord + uTime * 0.28)), 5.0)
             * pow(max(0.0, 0.5 + 0.5 * sin(rayCoord * 1.8 - uTime * 0.16 + 1.2)), 2.0);
  float rayFade = smoothstep(-0.34, 0.50, p.y) * smoothstep(1.25, 0.12, abs(p.x));
  col += vec3(0.32, 0.94, 0.98) * rays * rayFade * (0.24 + uBass * 0.24 + uEnergy * 0.16);

  // 3. Far Volcanic Seamount Wall & Sculpted Coral Reef Shelf with Staghorn / Table Corals
  float farReef = -0.18 + 0.17 * fbm(vec2(p.x * 2.4 + 1.8, 1.1)) * smoothstep(0.12, 0.78, abs(p.x));
  if (p.y < farReef) {
    col = mix(col, mix(vec3(0.014, 0.13, 0.27), vec3(0.04, 0.28, 0.38), smoothstep(-0.5, farReef, p.y)), 0.74);
  }
  float staghorn = 0.032 * pow(max(0.0, sin(p.x * 42.0 + sin(p.y * 35.0) * 1.4)), 3.0) * smoothstep(0.18, 0.65, abs(p.x));
  float nearReef = -0.32 + 0.14 * fbm(vec2(p.x * 4.2 + 3.2, 2.3)) + 0.032 * sin(p.x * 15.0) + staghorn;
  if (p.y < nearReef) {
    float caustic = waterCausticPattern(p * vec2(7.2, 5.0));
    float topMask = smoothstep(nearReef - 0.16, nearReef, p.y);
    float polypTex = fbm(p * 32.0);
    vec3 coralTint = mix(vec3(0.06, 0.24, 0.34), mix(vec3(0.72, 0.34, 0.38), vec3(0.84, 0.64, 0.28), polypTex), topMask * 0.62);
    vec3 coralBase = mix(vec3(0.014, 0.065, 0.16), coralTint, 0.35 + 0.65 * topMask);
    coralBase += vec3(0.36, 0.96, 0.98) * caustic * (0.30 + uMid * 0.40) * (0.42 + 0.58 * topMask);
    col = mix(col, coralBase, 0.94);
  }

  // 4. Raymarch True 3D Humpback Whale Mother & Calf with Countershading, Throat Pleats & 3D Caustics
  vec3 ro = vec3(uCam.x * 0.28, uCam.y * 0.18, 2.05);
  vec3 rd = normalize(vec3(uv.x, uv.y, -1.62));
  float t = 0.65;
  bool hit = false;
  float whaleId = 0.0;
  for (int i = 0; i < 48; i++) {
    vec3 hp = ro + rd * t;
    vec2 d = mapWylandScene(hp);
    if (d.x < 0.003) { hit = true; whaleId = d.y; break; }
    if (t > 3.2) break;
    t += max(0.012, d.x * 0.80);
  }

  if (hit) {
    vec3 hp = ro + rd * t;
    vec3 n = calcWylandNorm(hp);
    vec3 sunDir = normalize(vec3(0.15, 0.92, 0.36));
    float ndl = max(dot(n, sunDir), 0.0);
    float ndv = max(dot(n, -rd), 0.0);
    float fres = pow(1.0 - ndv, 3.0);

    // Local coordinates relative to whichever whale was hit for anatomical countershading & throat grooves
    vec3 mCen = vec3(sin(uTime * 0.16) * 0.22 - 0.04, 0.11 + cos(uTime * 0.24) * 0.035, 0.0);
    vec3 cCen = mCen + vec3(-0.22, -0.21, 0.28);
    vec3 lp = whaleId < 0.5 ? (hp - mCen) : ((hp - cCen) / 0.54);
    lp.xz = rot2(whaleId < 0.5 ? (-0.24 + sin(uTime * 0.14) * 0.08) : (-0.20 + sin(uTime * 0.14 + 0.6) * 0.09)) * lp.xz;

    // Countershaded slate-navy dorsal back vs mottled white rorqual grooved ventral throat & pectoral undersides
    float bellyMask = smoothstep(0.01, -0.055, lp.y) * smoothstep(-0.35, 0.05, lp.x);
    float flipperTip = smoothstep(0.16, 0.32, abs(lp.z));
    float mottle = smoothstep(0.38, 0.68, fbm(lp.xy * 18.0 + lp.z * 9.0));
    float whitePatch = clamp(bellyMask * (0.65 + 0.35 * mottle) + flipperTip * 0.78, 0.0, 1.0);
    // Longitudinal ventral rorqual throat pleats (grooves from lower jaw to navel)
    float pleats = 1.0 - 0.38 * bellyMask * smoothstep(-0.08, 0.42, lp.x) * (0.5 + 0.5 * sin((lp.z * 110.0) + lp.y * 65.0));

    vec3 dorsalSkin = vec3(0.032, 0.085, 0.175) * (0.85 + 0.25 * fbm3(lp * 22.0));
    vec3 ventralSkin = vec3(0.62, 0.78, 0.88) * pleats;
    vec3 albedo = mix(dorsalSkin, ventralSkin, whitePatch);

    // 3D underwater sun lighting, abyssal bounce, dancing caustic web across dorsal ridge & turquoise rim scatter
    float wCaustic = waterCausticPattern(hp.xz * 5.2 + hp.xy * 3.4);
    vec3 lit = albedo * (vec3(0.08, 0.26, 0.44) + vec3(0.75, 0.96, 1.0) * ndl * 1.15);
    lit += vec3(0.42, 0.96, 1.0) * wCaustic * pow(max(0.0, n.y * 0.8 + 0.2), 1.6) * (0.38 + uMid * 0.42);
    lit += vec3(0.20, 0.86, 0.98) * fres * (0.45 + 0.35 * max(0.0, n.y));
    lit += vec3(0.85, 0.98, 1.0) * pow(max(dot(reflect(-sunDir, n), -rd), 0.0), 36.0) * 0.38;

    // Depth-accurate turquoise pelagic water attenuation (calf slightly closer than mother)
    float waterFog = exp(-max(0.0, t - 1.35) * 0.62);
    vec3 fogTint = mix(vec3(0.02, 0.24, 0.44), vec3(0.08, 0.56, 0.72), clamp(hp.y + 0.5, 0.0, 1.0));
    col = mix(fogTint, lit, clamp(waterFog, 0.35, 0.96));
  }

  // 5. Bioluminescent Whale-Song Acoustic Sonar Ring & Sparkling Refractive Bubble Columns
  vec2 sC = p - vec2(sin(uTime * 0.16) * 0.16, 0.10);
  float sR = length(sC);
  float aNorm = fract((atan(sC.y, sC.x) + 3.14159) / 6.28318 + uFlow * 0.012);
  float fSonar = fft(clamp(0.03 + abs(aNorm - 0.5) * 1.72, 0.02, 0.94));
  float ringR = 0.30 + uBass * 0.032 + wave(aNorm) * 0.026 + fSonar * 0.042;
  col += mix(vec3(0.12, 0.88, 1.0), vec3(0.45, 1.0, 0.86), fSonar) * (exp(-abs(sR - ringR) * 135.0) * 0.42 + exp(-abs(sR - 0.30) * 95.0) * 0.12);

  for (int i = 0; i < 18; i++) {
    float fi = float(i);
    vec2 bp = vec2(fract(fi * 0.37 + sin(uTime * 0.5 + fi) * 0.02) * 1.7 - 0.85, fract(fi * 0.19 + uTime * (0.09 + mod(fi, 4.0) * 0.025)) * 1.15 - 0.52);
    float rB = 0.004 + mod(fi, 3.0) * 0.0035;
    float dB = length(p - bp);
    col += vec3(0.76, 0.96, 1.0) * (smoothstep(rB * 1.2, rB * 0.4, dB) * 0.35 + exp(-abs(dB - rB) * 260.0) * 0.55);
  }

  if (uShowEqLine > 0.5) {
    float reefWave = -0.34 + wave(clamp(suv.x, 0.02, 0.98)) * (0.038 + uEnergy * 0.028);
    col += vec3(0.48, 0.98, 0.96) * (exp(-abs(p.y - reefWave) * 175.0) + exp(-abs(p.y - reefWave) * 28.0) * 0.22);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  // 30. MIDNIGHT TOUGE CAR COCKPIT 3D — Wet Wangan Expressway & Sculpted 3D GT-R Cabin
  carcockpit3d: COMMON_HEADER + CAR_COCKPIT_GLSL + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float hw = glHalfW();
  float steer = uCam.x * 0.28 + sin(uTime * 0.36) * 0.10;
  vec3 ro = vec3(steer * 0.35, 0.50, uFlow * 2.25);
  vec3 rd = normalize(vec3(uv.x + steer * 0.18, uv.y - uCam.y * 0.10 - 0.03, 1.18));

  // Night Wangan Expressway Sky & Distant Tokyo Skyline
  vec3 skyCol = mix(vec3(0.015, 0.024, 0.062), vec3(0.09, 0.042, 0.125), clamp(1.0 - max(rd.y, 0.0) * 2.4, 0.0, 1.0));
  skyCol += starField(rd.xy * 1.5) * smoothstep(0.16, 0.52, rd.y) * 0.45;
  vec3 col = skyCol;

  // Wet Reflective Highway Asphalt seen cleanly through windshield
  if (rd.y < -0.004) {
    float tRoad = -ro.y / rd.y;
    if (tRoad > 0.0 && tRoad < 48.0) {
      vec3 hp = ro + rd * tRoad;
      float bend = sin(hp.z * 0.095) * 0.88;
      float rx = hp.x - bend;
      float fog = exp(-tRoad * 0.075);
      float wet = smoothstep(0.30, 0.72, fbm(vec2(rx * 1.6, hp.z * 0.35)));
      vec3 roadCol = vec3(0.014, 0.018, 0.030) + vec3(0.018, 0.024, 0.038) * wet;
      float centerDash = step(0.45, fract(hp.z * 0.65)) * exp(-abs(rx) * 42.0);
      float edgeLines = exp(-abs(abs(rx) - 1.18) * 38.0);
      roadCol += vec3(1.0, 0.68, 0.18) * centerDash * 0.95;
      roadCol += vec3(0.75, 0.88, 1.0) * edgeLines * 0.75;
      float lampZ = fract(hp.z * 0.30) - 0.5;
      float streak = exp(-abs(lampZ) * 4.5) * (0.30 + wet * 0.85);
      roadCol += vec3(1.0, 0.56, 0.14) * streak * exp(-abs(abs(rx) - 0.84) * 3.6) * (1.1 + uBass * 0.75);
      roadCol += vec3(0.18, 0.78, 1.0) * streak * exp(-abs(rx) * 2.2) * (0.35 + uMid * 0.65);
      col = mix(skyCol, roadCol, fog);
    }
  }

  // Receding Curved Highway Tunnel / Overpass Overhead Gantries
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float gz = fract(ro.z * 0.16 + fi / 6.0);
    float dist = (1.0 - gz) * 6.2;
    if (dist > 0.22) {
      vec2 gp = rd.xy * dist - vec2(sin((ro.z + dist) * 0.095) * 0.14, 0.16);
      float arch = exp(-abs(length(vec2(gp.x * 0.68, max(gp.y, -0.1))) - 0.92) * 34.0);
      float fade = exp(-dist * 0.42);
      col += mix(vec3(1.0, 0.55, 0.16), vec3(0.25, 0.82, 1.0), mod(fi, 2.0)) * arch * fade * (0.55 + uEnergy * 0.7);
    }
  }

  // Aspect-Adaptive 3D JDM GT-R Cabin: Alcantara A-Pillars, Mirrors, Stitched Cowl, Precision Dials & 3D Toroidal Wheel
  vec3 ambLight = mix(vec3(1.0, 0.56, 0.18), vec3(0.22, 0.82, 1.0), clamp(uv.x * 0.6 + 0.5, 0.0, 1.0));
  col = applyCockpitFrame(uv, hw, col, ambLight, 0.0);

  float cowlY = -0.150 + 0.062 * exp(-pow((uv.x + 0.32) * 3.8, 2.0)) - 0.018 * smoothstep(-0.10, 0.45, uv.x);
  float dashMask = smoothstep(cowlY + 0.005, cowlY - 0.005, uv.y);
  if (dashMask > 0.001) {
    vec3 dash = drawSculptedDashSurface(uv, hw, cowlY, vec3(0.026, 0.028, 0.038), vec3(0.86, 0.28, 0.18), ambLight, 0.0);

    // Driver Twin JDM Analog Tachometer & Speedometer (48 radial ticks, redline sector, glass glare)
    dash = drawCockpitDial(dash, uv - vec2(-0.390, -0.262), 0.062, 0.24 + uBass * 0.68, vec3(0.20, 0.94, 0.76), vec3(1.0, 0.38, 0.14));
    dash = drawCockpitDial(dash, uv - vec2(-0.250, -0.262), 0.062, 0.30 + uMid * 0.60, vec3(1.0, 0.56, 0.18), vec3(1.0, 0.38, 0.14));

    // Classic GT-R Center Triple Angled Boost / Oil-Temp / Torque Auxiliary Pods
    for (int k = 0; k < 3; k++) {
      float fk = float(k);
      float pVal = k == 0 ? (0.35 + uBass * 0.58) : (k == 1 ? (0.44 + uMid * 0.42) : (0.28 + uHigh * 0.60));
      dash = drawCockpitDial(dash, uv - vec2(0.115 + fk * 0.062, -0.198), 0.026, pVal, vec3(1.0, 0.58, 0.18), vec3(1.0, 0.32, 0.14));
    }

    // Recessed Double-DIN 20-Band JDM Spectrum Head-Unit with Knurled Encoders
    dash = drawCockpitHeadUnit(dash, uv - vec2(0.195, -0.340), vec2(0.148, 0.072), vec3(0.18, 0.74, 1.0), vec3(1.0, 0.56, 0.16), 0.0);

    // True 3D-Shaded Perforated Nappa Leather 3-Spoke Wheel with Shift Paddles & Rally Stripe
    dash = drawCockpitWheel(dash, uv - vec2(-0.32, -0.382), steer, ambLight, 0.0);
    col = mix(col, dash, dashMask);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  // 31. TOKYO WANGAN NEON DASH & VIDEO DECK 3D — Rainbow Bridge & Sculpted 3D JDM OLED Cockpit
  carvideo3d: COMMON_HEADER + CAR_COCKPIT_GLSL + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float hw = glHalfW();
  float steer = uCam.x * 0.30 + sin(uTime * 0.36) * 0.12;
  vec3 ro = vec3(steer * 0.36, 0.52, uFlow * 2.25);
  vec3 rd = normalize(vec3(uv.x + steer * 0.20, uv.y - uCam.y * 0.12 + 0.04, 1.18));

  // Midnight Tokyo Bay Rainbow Bridge Sky & Distant City Lights
  vec3 col = mix(vec3(0.012, 0.018, 0.048), vec3(0.06, 0.025, 0.11), clamp(1.0 - max(rd.y, 0.0) * 2.6, 0.0, 1.0));
  if (rd.y > 0.01 && rd.y < 0.28) {
    float skyline = fract(rd.x * 18.0);
    float bH = 0.04 + 0.14 * fract(sin(floor(rd.x * 18.0) * 91.7) * 43758.5);
    if (rd.y < bH && skyline > 0.14 && skyline < 0.86) {
      float win = step(0.65, fract(rd.x * 95.0)) * step(0.55, fract(rd.y * 120.0));
      col += mix(vec3(0.15, 0.65, 1.0), vec3(1.0, 0.45, 0.2), fract(floor(rd.x * 18.0) * 0.37)) * win * (0.28 + uMid * 0.45);
    }
  }

  // Wet Express Highway Deck + Tail-Light Ribbons
  if (rd.y < -0.003) {
    float tRoad = -ro.y / rd.y;
    if (tRoad > 0.0 && tRoad < 46.0) {
      vec3 hp = ro + rd * tRoad;
      float bend = sin(hp.z * 0.09) * 0.95;
      float rx = hp.x - bend;
      float fog = exp(-tRoad * 0.080);
      float wet = smoothstep(0.30, 0.72, fbm(vec2(rx * 1.8, hp.z * 0.4)));
      vec3 roadCol = vec3(0.012, 0.016, 0.030) + vec3(0.016, 0.022, 0.038) * wet;
      roadCol += vec3(0.25, 0.88, 1.0) * step(0.45, fract(hp.z * 0.65)) * exp(-abs(rx) * 44.0) * 0.95;
      roadCol += vec3(1.0, 0.36, 0.65) * exp(-abs(abs(rx) - 1.25) * 40.0) * (0.65 + uBass * 0.55);
      float bayLamp = exp(-abs(fract(hp.z * 0.28) - 0.5) * 4.8) * (0.25 + wet * 0.95);
      roadCol += vec3(0.20, 0.82, 1.0) * bayLamp * exp(-abs(abs(rx) - 0.86) * 3.6) * (0.95 + uBass * 0.75);
      roadCol += vec3(1.0, 0.30, 0.65) * bayLamp * exp(-abs(rx) * 2.5) * (0.35 + uHigh * 0.65);
      roadCol += vec3(1.0, 0.12, 0.22) * exp(-abs(abs(rx - 0.16) - 0.14) * 42.0) * exp(-abs(tRoad - 8.5) * 0.18) * (0.85 + uEnergy * 0.9);
      col = mix(col, roadCol, fog);
    }
  }

  // Twin Glowing Suspension Bridge Pylons Overhead
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float pz = fract(ro.z * 0.14 + fi / 5.0);
    float dist = (1.0 - pz) * 7.2;
    if (dist > 0.25) {
      vec2 gp = rd.xy * dist - vec2(sin((ro.z + dist) * 0.09) * 0.14, 0.18);
      float pylon = exp(-abs(abs(gp.x) - 0.68) * 38.0) * step(gp.y, 0.85) * step(-0.2, gp.y);
      float crossBar = exp(-abs(gp.y - 0.52) * 32.0) * step(abs(gp.x), 0.70);
      col += mix(vec3(0.22, 0.86, 1.0), vec3(1.0, 0.34, 0.68), mod(fi, 2.0)) * (pylon + crossBar) * exp(-dist * 0.36) * (0.65 + uEnergy * 0.8);
    }
  }

  // Aspect-Adaptive 3D JDM Midnight Tuner Cabin & Pioneer Carrozzeria OEL Video Deck
  vec3 ambLight = mix(vec3(0.18, 0.88, 1.0), vec3(1.0, 0.28, 0.68), clamp(uv.x * 0.6 + 0.5, 0.0, 1.0));
  col = applyCockpitFrame(uv, hw, col, ambLight, 0.0);

  float cowlY = -0.148 + 0.060 * exp(-pow((uv.x + 0.32) * 3.8, 2.0)) - 0.018 * smoothstep(-0.10, 0.45, uv.x);
  float dashMask = smoothstep(cowlY + 0.005, cowlY - 0.005, uv.y);
  if (dashMask > 0.001) {
    vec3 dash = drawSculptedDashSurface(uv, hw, cowlY, vec3(0.022, 0.026, 0.042), vec3(0.20, 0.82, 1.0), ambLight, 0.0);

    // Recessed JDM Cyber-VFD Segmented Curve Tachometer & Twin Boost Rings inside Driver Binnacle
    vec2 bp = uv - vec2(-0.32, -0.262);
    float dClust = ckBox(bp, vec2(0.145, 0.062), 0.018);
    if (dClust < 0.003) {
      vec2 guv = clamp((bp + vec2(0.145, 0.062)) / vec2(0.290, 0.124), 0.0, 1.0);
      vec3 hood = vec3(0.006, 0.010, 0.024);
      float bar = step(0.16, fract(guv.x * 22.0)) * step(guv.x, 0.10 + uBass * 0.86) * step(0.60, guv.y) * step(guv.y, 0.88);
      hood += mix(vec3(0.18, 0.92, 1.0), vec3(1.0, 0.24, 0.68), guv.x) * bar * 1.45;
      float spdBar = step(0.18, fract(guv.x * 16.0)) * step(guv.x, 0.18 + uEnergy * 0.76) * step(0.34, guv.y) * step(guv.y, 0.50);
      hood += vec3(1.0, 0.80, 0.24) * spdBar * 1.15;
      float ringL = exp(-abs(length((bp - vec2(-0.085, -0.026)) * vec2(1.0, 1.15)) - 0.022) * 320.0);
      float ringR = exp(-abs(length((bp - vec2( 0.085, -0.026)) * vec2(1.0, 1.15)) - 0.022) * 320.0);
      hood += vec3(0.20, 0.90, 1.0) * ringL + vec3(1.0, 0.34, 0.72) * ringR;
      dash = mix(dash, hood, smoothstep(0.003, -0.002, dClust));
      dash += vec3(0.25, 0.65, 0.95) * exp(-abs(dClust) * 320.0) * 0.55;
    }

    // Center Widescreen Pioneer Carrozzeria OEL Video Double-DIN Spectrum Bay
    dash = drawCockpitHeadUnit(dash, uv - vec2(0.20, -0.312), vec2(0.168, 0.086), vec3(0.18, 0.88, 1.0), vec3(1.0, 0.30, 0.74), 0.0);

    // True 3D-Shaded Perforated Leather Sports Wheel
    dash = drawCockpitWheel(dash, uv - vec2(-0.32, -0.382), steer, ambLight, 0.0);
    col = mix(col, dash, dashMask);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  // 32. PACIFIC COAST SYNTHWAVE CONVERTIBLE 3D — Golden PCH Sunset & Classic Open-Top Italian Spider Cowl
  carsunset3d: COMMON_HEADER + CAR_COCKPIT_GLSL + `
float sdPalmFrond(vec2 p, float dir, float len, float droop) {
  float x = p.x * dir;
  if (x < 0.0 || x > len) return 1.0;
  float t = x / len;
  float archY = sin(t * 2.1) * len * 0.18 - t * t * droop;
  float leaflet = 0.012 * (1.0 - t * 0.65) * (0.55 + 0.45 * abs(sin(t * 26.0)));
  return abs(p.y - archY) - leaflet;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float hw = glHalfW();
  float steer = uCam.x * 0.22 + sin(uTime * 0.28) * 0.08;
  vec3 ro = vec3(steer * 0.30, 0.48, uFlow * 1.35);
  vec3 rd = normalize(vec3(uv.x + steer * 0.14, uv.y - uCam.y * 0.08 + 0.03, 1.25));

  // California Pacific Coast Golden-Hour Sky & Stratified Sunset Clouds
  float skyH = clamp(rd.y * 2.3 + 0.04, 0.0, 1.0);
  vec3 col = mix(vec3(0.98, 0.44, 0.22), mix(vec3(0.46, 0.16, 0.36), vec3(0.05, 0.06, 0.18), skyH), smoothstep(0.0, 0.58, skyH));
  if (rd.y > -0.02) {
    vec2 cldUv = vec2(rd.x, rd.z) / max(0.12, rd.y + 0.18);
    float c1 = fbm(cldUv * 1.4 + vec2(uTime * 0.015, -uFlow * 0.012));
    float c2 = fbm(cldUv * 3.1 - vec2(uTime * 0.01, 0.0));
    float cMask = smoothstep(0.46, 0.80, c1 * 0.68 + c2 * 0.32) * smoothstep(-0.01, 0.28, rd.y);
    col = mix(col, mix(vec3(0.32, 0.14, 0.28), vec3(1.0, 0.62, 0.34), smoothstep(0.26, 0.02, rd.y)), cMask * 0.56);
  }

  vec2 sunP = vec2(rd.x + 0.24, rd.y - 0.11);
  float sunD = length(sunP);
  col += vec3(1.0, 0.58, 0.24) * exp(-sunD * 5.2) * (0.48 + uBass * 0.24);
  col += vec3(1.0, 0.88, 0.62) * smoothstep(0.095, 0.082, sunD) * 1.15;

  float mH = 0.015 + 0.032 * fbm(vec2(rd.x * 3.8 + 1.4, 0.5)) * smoothstep(-0.2, 0.45, rd.x);
  if (rd.y < mH && rd.y > -0.02) {
    col = mix(col, vec3(0.14, 0.07, 0.16), smoothstep(mH, mH - 0.008, rd.y) * 0.85);
  }

  if (rd.y < -0.002) {
    float tRoad = -ro.y / rd.y;
    if (tRoad > 0.0 && tRoad < 65.0) {
      vec3 hp = ro + rd * tRoad;
      float curve = sin(hp.z * 0.07) * 0.85;
      float rx = hp.x - curve;
      float fog = exp(-tRoad * 0.048);
      if (rx < -0.95) {
        float w1 = sin(hp.z * 1.8 + hp.x * 2.4 + uTime * 2.1);
        float w2 = fbm(vec2(rx * 2.2, hp.z * 0.85 + uTime * 0.6));
        float glitter = pow(max(0.0, w1 * 0.5 + 0.5), 4.0) * exp(-abs(rx + 2.4) * 0.48);
        vec3 sea = mix(vec3(0.04, 0.10, 0.24), vec3(0.18, 0.24, 0.36), w2);
        sea += vec3(1.0, 0.66, 0.32) * glitter * (1.25 + uBass * 0.55);
        col = mix(col, sea, fog);
      } else {
        vec3 roadCol = vec3(0.048, 0.044, 0.062) + fbm(vec2(rx * 18.0, hp.z * 3.2)) * 0.022;
        float dblY = (exp(-abs(rx - 0.02) * 85.0) + exp(-abs(rx - 0.10) * 85.0)) * step(0.32, fract(hp.z * 0.55));
        float whiteL = exp(-abs(rx + 0.86) * 58.0) + exp(-abs(rx - 1.06) * 58.0);
        roadCol += vec3(0.98, 0.72, 0.20) * dblY * 0.92 + vec3(0.86, 0.88, 0.94) * whiteL * 0.72;
        roadCol += vec3(1.0, 0.44, 0.26) * exp(-abs(rx + 0.15) * 1.4) * (0.14 + uEnergy * 0.16);
        col = mix(col, roadCol, fog);
      }
    }
  }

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
    col = mix(col, vec3(0.05, 0.025, 0.07), clamp(trunk + fronds, 0.0, 1.0) * fade * 0.92);
  }

  // Open-Top Italian Spider Chrome Windshield Frame, Espresso Stitched Leather Cowl, Veglia Dials & Gloss Nardi Wood Wheel
  vec3 ambLight = vec3(1.0, 0.54, 0.28);
  col = applyCockpitFrame(uv, hw, col, ambLight, 1.0);

  float cowlY = -0.160 + 0.058 * exp(-pow((uv.x + 0.32) * 3.8, 2.0)) - 0.018 * smoothstep(-0.10, 0.45, uv.x);
  float dashMask = smoothstep(cowlY + 0.005, cowlY - 0.005, uv.y);
  if (dashMask > 0.001) {
    vec3 dash = drawSculptedDashSurface(uv, hw, cowlY, vec3(0.052, 0.032, 0.024), vec3(0.86, 0.62, 0.38), ambLight, 0.0);

    // Classic Italian Veglia Borletti Chrome-Bezel Twin Dials
    dash = drawCockpitDial(dash, uv - vec2(-0.388, -0.266), 0.060, 0.26 + uBass * 0.62, vec3(0.95, 0.84, 0.64), vec3(1.0, 0.36, 0.12));
    dash = drawCockpitDial(dash, uv - vec2(-0.252, -0.266), 0.060, 0.32 + uEnergy * 0.56, vec3(0.95, 0.84, 0.64), vec3(1.0, 0.36, 0.12));

    // Brushed-Chrome Vintage Sunset VFD Spectrum Head-Unit
    dash = drawCockpitHeadUnit(dash, uv - vec2(0.19, -0.335), vec2(0.146, 0.072), vec3(0.16, 0.92, 0.90), vec3(1.0, 0.52, 0.28), 1.0);

    // True 3D Gloss-Lacquered Italian Mahogany Nardi Wood & Slotted Brushed-Alloy Wheel
    dash = drawCockpitWheel(dash, uv - vec2(-0.32, -0.386), steer, ambLight, 1.0);
    col = mix(col, dash, dashMask);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.05), 1.0);
}
`,

  // 33. HYPERCAR NEON TUNNEL OLED COCKPIT 3D — Raymarched Hex Tunnel & Forged-Carbon F1 Yoke Cabin
  carcyber3d: COMMON_HEADER + CAR_COCKPIT_GLSL + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float hw = glHalfW();
  float steer = uCam.x * 0.20 + sin(uTime * 0.34) * 0.07;
  float zFwd = uFlow * 2.95;

  // Architectural 3D Hexagonal Concrete-and-Carbon Hypercar Tunnel with Wet Mirror Asphalt
  float roBend = sin(zFwd * 0.065) * 0.65;
  float roadSlope = cos(zFwd * 0.065) * 0.042;
  vec3 ro = vec3(roBend + steer * 0.28, 0.12, zFwd);
  vec3 rd = normalize(vec3(uv.x + roadSlope + steer * 0.16, uv.y - uCam.y * 0.07 - 0.02, 1.26));
  vec3 col = vec3(0.008, 0.012, 0.026);

  float t = 0.0;
  bool hit = false;
  for (int i = 0; i < 52; i++) {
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
    float grain = fbm(vec2(hp.x * 3.5 + hp.y * 3.5, hp.z * 1.4));
    vec3 wallCol = vec3(0.018, 0.024, 0.040) * (0.7 + 0.6 * grain) + neonTint * ribLine * (0.85 + ribBand * 1.55);
    wallCol += vec3(0.82, 0.94, 1.0) * smoothstep(0.92, 1.28, hp.y) * exp(-abs(hp.x - sin(hp.z * 0.065) * 0.65) * 3.8) * (0.65 + uMid * 0.55);
    float rx = hp.x - sin(hp.z * 0.065) * 0.65;
    float wet = smoothstep(0.24, 0.76, fbm(vec2(rx * 2.8, hp.z * 0.65)));
    vec3 roadCol = vec3(0.012, 0.016, 0.028) + vec3(0.018, 0.032, 0.052) * wet;
    roadCol += vec3(0.95, 0.98, 1.0) * step(0.42, fract(hp.z * 0.68)) * exp(-abs(rx) * 46.0) * 0.90;
    roadCol += neonTint * (exp(-abs(abs(rx) - 0.98) * 18.0) * (0.75 + uBass * 0.85) + ribLine * (0.35 + wet * 0.85) * (0.65 + ribBand * 1.1));
    col = mix(vec3(0.008, 0.014, 0.032), mix(wallCol, roadCol, isFloor), fog);
  }
  col += vec3(0.24, 0.78, 1.0) * exp(-length(vec2(rd.x - steer * 0.06, rd.y + 0.03)) * 5.2) * (0.38 + uBass * 0.42);

  // Forged-Carbon Hypercar Cabin, Curved F1 OLED Cluster, 12.3" Sapphire Bay & Open-Top Carbon F1 Steering Yoke
  vec3 tBounce = mix(vec3(0.14, 0.90, 1.0), vec3(0.78, 0.30, 1.0), 0.5 + 0.5 * sin(uFlow * 0.9));
  col = applyCockpitFrame(uv, hw, col, tBounce, 0.0);

  float cowlY = -0.152 + 0.056 * exp(-pow((uv.x + 0.32) * 4.2, 2.0)) - 0.018 * smoothstep(-0.10, 0.45, uv.x);
  float dashMask = smoothstep(cowlY + 0.005, cowlY - 0.005, uv.y);
  if (dashMask > 0.001) {
    vec3 dash = drawSculptedDashSurface(uv, hw, cowlY, vec3(0.020, 0.024, 0.036), vec3(0.18, 0.88, 1.0), tBounce, 2.0);

    // Wide Curved Hypercar F1 Shift-LED & Dual Telemetry Ring OLED Cluster
    vec2 op = uv - vec2(-0.32, -0.258);
    float dOled = ckBox(op, vec2(0.165, 0.068), 0.022);
    if (dOled < 0.003) {
      vec2 guv = clamp((op + vec2(0.165, 0.068)) / vec2(0.330, 0.136), 0.0, 1.0);
      vec3 oled = vec3(0.005, 0.009, 0.020);
      float seg = step(0.22, fract(guv.x * 18.0)) * step(guv.x, 0.08 + uBass * 0.86) * step(0.72, guv.y) * step(guv.y, 0.90);
      oled += (guv.x > 0.78 ? vec3(1.0, 0.18, 0.32) : mix(vec3(0.14, 0.94, 1.0), vec3(0.80, 0.32, 1.0), guv.x)) * seg * 1.45;
      float rL = length(op - vec2(-0.088, -0.012));
      float rR = length(op - vec2( 0.088, -0.012));
      oled += vec3(0.18, 0.92, 1.0) * (exp(-abs(rL - 0.036) * 280.0) + exp(-abs(rL - 0.026) * 320.0) * 0.5) * (0.65 + uBass * 0.7);
      oled += vec3(0.86, 0.34, 1.0) * (exp(-abs(rR - 0.036) * 280.0) + exp(-abs(rR - 0.026) * 320.0) * 0.5) * (0.65 + uMid * 0.7);
      // Central gear / G-force vector crosshair
      oled += tBounce * exp(-length(op - vec2(0.0, -0.012)) * 95.0) * 0.55;
      dash = mix(dash, oled, smoothstep(0.003, -0.002, dOled));
      dash += tBounce * exp(-abs(dOled) * 320.0) * 0.65;
    }

    // Center 12.3" Sapphire-Glass OLED Infotainment Bay
    dash = drawCockpitHeadUnit(dash, uv - vec2(0.205, -0.308), vec2(0.174, 0.088), vec3(0.16, 0.92, 1.0), vec3(0.88, 0.34, 1.0), 0.0);

    // True 3D-Shaded Forged-Carbon Open-Top F1 Steering Yoke with Aluminum Shift Paddles
    dash = drawCockpitWheel(dash, uv - vec2(-0.32, -0.392), steer, tBounce, 2.0);
    col = mix(col, dash, dashMask);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  // 34. RAINY MIDNIGHT AUTOBAHN COCKPIT 3D — Wiper Glass & Classic German Overlapping 5-Dial Amber Cluster
  carrain3d: COMMON_HEADER + CAR_COCKPIT_GLSL + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float hw = glHalfW();
  float steer = uCam.x * 0.24 + sin(uTime * 0.28) * 0.09;
  vec3 ro = vec3(steer * 0.30, 0.52, uFlow * 2.15);
  vec3 rd = normalize(vec3(uv.x + steer * 0.18, uv.y - uCam.y * 0.09 - 0.03, 1.18));

  float skyG = clamp(rd.y * 2.6, 0.0, 1.0);
  vec3 col = mix(vec3(0.022, 0.040, 0.064), vec3(0.008, 0.012, 0.026), skyG);
  if (rd.y < -0.002) {
    float tR = -ro.y / rd.y;
    if (tR > 0.0 && tR < 44.0) {
      vec3 hp = ro + rd * tR;
      float bend = sin(hp.z * 0.08) * 0.90;
      float rx = hp.x - bend;
      float fog = exp(-tR * 0.082);
      float wet = smoothstep(0.24, 0.78, fbm(vec2(rx * 2.0, hp.z * 0.55)));
      vec3 rCol = vec3(0.014, 0.020, 0.032) + vec3(0.022, 0.044, 0.056) * wet;
      rCol += vec3(0.95, 0.98, 1.0) * step(0.42, fract(hp.z * 0.60)) * exp(-abs(rx) * 44.0) * 0.88;
      float lamp = exp(-abs(fract(hp.z * 0.22) - 0.5) * 4.5) * (0.35 + wet * 0.85);
      rCol += vec3(1.0, 0.56, 0.14) * lamp * exp(-abs(abs(rx) - 0.92) * 3.5) * (0.85 + uBass * 0.65);
      rCol += vec3(1.0, 0.14, 0.20) * exp(-abs(abs(rx - 0.18) - 0.14) * 36.0) * exp(-abs(tR - 9.5) * 0.22) * (0.9 + uEnergy * 0.85);
      col = mix(col, rCol, fog);
    }
  }

  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float pz = fract(ro.z * 0.15 + fi * 0.25);
    float dist = (1.0 - pz) * 6.5;
    if (dist > 0.25) {
      vec2 gp = rd.xy * dist - vec2(sin((ro.z + dist) * 0.08) * 0.12, 0.16);
      float bar = exp(-abs(gp.y - 0.44) * 34.0) * step(abs(gp.x), 0.72);
      float orbs = exp(-abs(abs(gp.x) - 0.66) * 28.0) * exp(-abs(gp.y - 0.44) * 28.0);
      col += mix(vec3(1.0, 0.58, 0.16), vec3(0.20, 0.92, 0.55), mod(fi, 2.0)) * (bar * 0.55 + orbs * 1.4) * exp(-dist * 0.35);
    }
  }

  // Windshield Raindrops, Glowing Streaks & Twin Wiper Blades strictly on glass above cowlY
  float cowlY = -0.152 + 0.060 * exp(-pow((uv.x + 0.32) * 3.6, 2.0)) - 0.018 * smoothstep(-0.10, 0.45, uv.x);
  if (uv.y > cowlY) {
    float sweep = -0.52 + (0.5 + 0.5 * sin(uTime * 1.65)) * 1.20;
    vec2 wp1 = uv - vec2(-0.34, -0.19);
    vec2 wp2 = uv - vec2( 0.14, -0.19);
    float a1 = atan(wp1.x, wp1.y);
    float a2 = atan(wp2.x, wp2.y);
    float clear1 = smoothstep(0.06, 0.0, abs(a1 - sweep)) * step(length(wp1), 0.56);
    float clear2 = smoothstep(0.06, 0.0, abs(a2 - sweep)) * step(length(wp2), 0.56);
    float blade = max(
      exp(-abs(a1 - sweep) * 95.0) * step(length(wp1), 0.54) * step(0.04, length(wp1)),
      exp(-abs(a2 - sweep) * 95.0) * step(length(wp2), 0.54) * step(0.04, length(wp2))
    );
    float rainAmt = 0.0;
    float rainTint = 0.0;
    for (int rl = 0; rl < 2; rl++) {
      float fl = float(rl);
      float scX = rl == 0 ? 19.0 : 31.0;
      float scY = rl == 0 ? 9.0 : 14.0;
      vec2 rGrid = vec2(uv.x * scX + fl * 5.7 + sin(uv.y * 3.2 + fl) * 0.25, uv.y * scY + uTime * (2.6 + fl * 1.4));
      vec2 cell = floor(rGrid);
      vec2 off = (hash22(cell + fl * 17.3) - 0.5) * vec2(0.46, 0.28);
      vec2 f = fract(rGrid) - 0.5 - off;
      float rnd = hash(cell + fl * 31.7);
      float cellFade = smoothstep(0.48, 0.24, abs(fract(rGrid).y - 0.5));
      float drop = smoothstep(0.14, 0.03, length(f * vec2(1.65, 0.85))) * step(0.70, rnd) * cellFade;
      float trail = exp(-abs(f.x) * 20.0) * smoothstep(0.28, 0.0, f.y) * smoothstep(-0.32, 0.0, f.y) * step(0.82, rnd) * cellFade;
      rainAmt += drop * 0.44 + trail * 0.22;
      rainTint += fract(rnd * 13.7) * (drop + trail);
    }
    float wiperMask = 1.0 - 0.72 * max(clear1, clear2);
    col += mix(vec3(1.0, 0.58, 0.18), vec3(0.32, 0.86, 1.0), clamp(rainTint, 0.0, 1.0)) * rainAmt * wiperMask * (0.72 + uMid * 0.5);
    col = mix(col, vec3(0.04, 0.05, 0.07), clamp(blade * 1.4, 0.0, 1.0));
  }

  // Aspect-Adaptive German Porsche-Inspired 5-Dial Amber Cockpit & Brushed-Aluminum Double-DIN
  vec3 ambLight = vec3(1.0, 0.54, 0.16);
  col = applyCockpitFrame(uv, hw, col, ambLight, 0.0);

  float dashMask = smoothstep(cowlY + 0.005, cowlY - 0.005, uv.y);
  if (dashMask > 0.001) {
    vec3 dash = drawSculptedDashSurface(uv, hw, cowlY, vec3(0.025, 0.024, 0.030), vec3(0.68, 0.58, 0.48), ambLight, 0.0);

    // Authentic Overlapping 5-Dial German Cluster (Outer Aux -> Inner Speed/Oil -> Center Dominant Tachometer on top!)
    vec3 ambDial = vec3(1.0, 0.56, 0.16);
    vec3 ambNeedle = vec3(1.0, 0.36, 0.10);
    dash = drawCockpitDial(dash, uv - vec2(-0.470, -0.268), 0.035, 0.38 + uHigh * 0.45, ambDial, ambNeedle);
    dash = drawCockpitDial(dash, uv - vec2(-0.170, -0.268), 0.035, 0.46 + uEnergy * 0.40, ambDial, ambNeedle);
    dash = drawCockpitDial(dash, uv - vec2(-0.400, -0.263), 0.045, 0.32 + uMid * 0.56, ambDial, ambNeedle);
    dash = drawCockpitDial(dash, uv - vec2(-0.240, -0.263), 0.045, 0.36 + uEnergy * 0.52, ambDial, ambNeedle);
    dash = drawCockpitDial(dash, uv - vec2(-0.320, -0.258), 0.055, 0.24 + uBass * 0.70, ambDial, vec3(1.0, 0.28, 0.10));

    // Brushed-Aluminum Double-DIN Vintage Amber Spectrum Head-Unit
    dash = drawCockpitHeadUnit(dash, uv - vec2(0.195, -0.330), vec2(0.152, 0.076), vec3(1.0, 0.46, 0.10), vec3(1.0, 0.86, 0.38), 1.0);

    // True 3D-Shaded Perforated Leather Autobahn Wheel
    dash = drawCockpitWheel(dash, uv - vec2(-0.32, -0.384), steer, ambLight, 0.0);
    col = mix(col, dash, dashMask);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  // 35. 1986 SUPER-SCALER ARCADE RALLY DASH 3D — OutRun Coastal Highway & Pininfarina Open-Gate Shifter Cabin
  cararcade3d: COMMON_HEADER + CAR_COCKPIT_GLSL + `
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
  float hw = glHalfW();
  float steer = uCam.x * 0.32 + sin(uTime * 0.42) * 0.14;
  float speed = uFlow * 3.8;
  vec3 ro = vec3(steer * 0.36, 0.52, speed);
  vec3 rd = normalize(vec3(uv.x + steer * 0.18, uv.y - uCam.y * 0.10 + 0.04, 1.18));

  // Rich Twilight Coastal Sky + Volumetric Sunset Clouds + Segmented Synth Sun
  float sy = clamp(rd.y * 2.4, 0.0, 1.0);
  vec3 col = mix(vec3(0.98, 0.36, 0.24), vec3(0.26, 0.12, 0.44), smoothstep(0.0, 0.36, sy));
  col = mix(col, vec3(0.03, 0.05, 0.18), smoothstep(0.36, 0.95, sy));
  col += starField(rd.xy * 1.4) * smoothstep(0.32, 0.85, sy) * 0.65;

  vec2 sunP = rd.xy - vec2(-0.14 - steer * 0.06, 0.17);
  float sunR = length(sunP);
  float sunDisc = smoothstep(0.165, 0.155, sunR);
  float sunStripes = smoothstep(0.18, 0.28, fract((rd.y - 0.02) * 24.0)) + smoothstep(0.10, 0.22, rd.y);
  vec3 sunCol = mix(vec3(1.0, 0.24, 0.52), vec3(1.0, 0.92, 0.38), clamp((rd.y - 0.04) * 4.5, 0.0, 1.0));
  col = mix(col, sunCol * 1.25, sunDisc * clamp(sunStripes, 0.0, 1.0));
  col += vec3(1.0, 0.42, 0.28) * exp(-sunR * 5.2) * (0.42 + uBass * 0.35);

  if (rd.y > 0.01) {
    vec2 clUv = rd.xy / (rd.y + 0.18) * 1.4 + vec2(uTime * 0.04, 0.0);
    float cl = fbm(clUv * 1.8);
    float clMask = smoothstep(0.42, 0.78, cl) * smoothstep(0.01, 0.18, rd.y) * smoothstep(0.65, 0.15, rd.y);
    col = mix(col, mix(vec3(0.22, 0.14, 0.36), vec3(1.0, 0.56, 0.34), exp(-sunR * 3.0)), clMask * 0.65);
  }

  if (rd.y > -0.02 && rd.y < 0.26) {
    float mx = rd.x * 2.2 + steer * 0.35;
    float farM = 0.048 + fbm(vec2(mx * 1.4, 2.3)) * 0.085 + sin(mx * 1.9 + 0.8) * 0.025;
    float nearM = 0.022 + fbm(vec2(mx * 2.7 + 4.1, 1.1)) * 0.055;
    col = mix(col, vec3(0.24, 0.12, 0.26) + vec3(1.0, 0.52, 0.28) * exp(-abs(rd.y - farM) * 90.0) * 0.45, smoothstep(farM + 0.008, farM - 0.004, rd.y) * smoothstep(-0.012, 0.006, rd.y) * 0.85);
    col = mix(col, vec3(0.08, 0.05, 0.13) + vec3(0.75, 0.32, 0.26) * exp(-abs(rd.y - nearM) * 110.0) * 0.35, smoothstep(nearM + 0.006, nearM - 0.004, rd.y) * smoothstep(-0.012, 0.004, rd.y) * 0.92);
  }

  if (rd.y < -0.002) {
    float tR = -ro.y / rd.y;
    if (tR > 0.0 && tR < 68.0) {
      vec3 hp = ro + rd * tR;
      float bend = sin(hp.z * 0.09) * 1.25;
      float rx = hp.x - bend;
      float fog = exp(-tR * 0.034) * smoothstep(0.002, 0.028, -rd.y);
      float w1 = sin(hp.z * 1.5 + hp.x * 2.4 + uTime * 2.6) * 0.5 + 0.5;
      float w2 = sin(hp.z * 3.8 - hp.x * 1.7 + uTime * 3.9) * 0.5 + 0.5;
      float waveH = w1 * 0.65 + w2 * 0.35;
      vec3 oceanCol = mix(vec3(0.02, 0.10, 0.22), vec3(0.07, 0.28, 0.44), waveH) + vec3(1.0, 0.62, 0.30) * exp(-abs(rx + 2.1 + sin(hp.z * 0.45) * 0.22) * 1.15) * (0.45 + pow(waveH, 2.2) * 1.15) * (0.90 + uBass * 0.55);
      vec3 sandCol = mix(vec3(0.14, 0.08, 0.13), vec3(0.42, 0.21, 0.18), fbm(vec2(rx * 2.2, hp.z * 0.7)));
      vec3 offCol = rx < 0.0 ? oceanCol : sandCol;

      float roadMask = smoothstep(1.15, 1.08, abs(rx));
      vec3 roadCol = vec3(0.055, 0.055, 0.075) + fbm(vec2(rx * 12.0, hp.z * 3.2)) * 0.045;
      roadCol += vec3(0.98, 0.44, 0.34) * exp(-abs(rx + 0.16) * 1.45) * (0.18 + uEnergy * 0.20);
      float stripeZ = step(0.5, fract(hp.z * 0.65));
      float curb = step(0.96, abs(rx)) * step(abs(rx), 1.11);
      roadCol = mix(roadCol, stripeZ > 0.5 ? vec3(0.88, 0.18, 0.22) : vec3(0.92, 0.92, 0.95), curb * 0.85);
      roadCol += vec3(1.0, 0.90, 0.68) * exp(-abs(abs(rx) - 0.38) * 58.0) * step(0.45, fract(hp.z * 0.65)) * 0.92;
      col = mix(col, mix(offCol, roadCol, roadMask), fog);
    }
  }

  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float pz = fract(ro.z * 0.10 + fi / 6.0);
    float dist = (1.0 - pz) * 9.5 + 0.45;
    vec2 gp = rd.xy * dist - vec2(sin((ro.z + dist) * 0.09) * 0.16, 0.0);
    float fade = exp(-dist * 0.19);
    vec2 tp = gp - vec2(0.90, -0.02);
    float hN = clamp((tp.y + 0.25) / 0.72, 0.0, 1.0);
    float sway = sin(hN * 2.1 + fi * 1.4) * 0.044;
    float trunk = smoothstep(mix(0.018, 0.008, hN) + 0.003, mix(0.018, 0.008, hN) - 0.002, abs(tp.x - sway)) * step(-0.25, tp.y) * step(tp.y, 0.48);
    vec2 crown = tp - vec2(sin(2.1 + fi * 1.4) * 0.044, 0.47);
    float frond = 0.0;
    frond = max(frond, smoothstep(0.004, -0.002, sdArcadePalmFrond(crown, 1.0, 0.22, 0.12)));
    frond = max(frond, smoothstep(0.004, -0.002, sdArcadePalmFrond(crown, -1.0, 0.21, 0.11)));
    frond = max(frond, smoothstep(0.004, -0.002, sdArcadePalmFrond(crown * rot2(0.36), 1.0, 0.19, 0.08)));
    frond = max(frond, smoothstep(0.004, -0.002, sdArcadePalmFrond(crown * rot2(-0.34), -1.0, 0.19, 0.08)));
    frond = max(frond, smoothstep(0.004, -0.002, sdArcadePalmFrond(crown * rot2(-0.42), 1.0, 0.17, 0.14)));
    frond = max(frond, smoothstep(0.004, -0.002, sdArcadePalmFrond(crown * rot2(0.42), -1.0, 0.17, 0.14)));
    col = mix(col, vec3(0.030, 0.022, 0.052) + vec3(0.92, 0.42, 0.22) * smoothstep(0.0, 0.16, -crown.x) * frond * 0.5, clamp(trunk + frond, 0.0, 1.0) * fade * 0.95);
  }

  // Open-Top 1986 Italian Wedge Spider Cockpit: Slatted Fascia, Arcade LED Bar Tach, FM 98.1 VFD & Ferrari Open-Gate H-Shifter
  vec3 ambLight = mix(vec3(1.0, 0.34, 0.52), vec3(1.0, 0.68, 0.28), clamp(uv.x * 0.6 + 0.5, 0.0, 1.0));
  col = applyCockpitFrame(uv, hw, col, ambLight, 1.0);

  float cowlY = -0.162 + 0.058 * exp(-pow((uv.x + 0.32) * 3.8, 2.0)) - 0.018 * smoothstep(-0.10, 0.45, uv.x);
  float dashMask = smoothstep(cowlY + 0.005, cowlY - 0.005, uv.y);
  if (dashMask > 0.001) {
    vec3 dash = drawSculptedDashSurface(uv, hw, cowlY, vec3(0.030, 0.026, 0.036), vec3(0.94, 0.24, 0.28), ambLight, 1.0);

    // Classic 1986 Arcade Green-Amber-Red Segmented Bar Tachometer + Boost/Oil Strip inside Binnacle
    vec2 ap = uv - vec2(-0.32, -0.265);
    float dPod = ckBox(ap, vec2(0.145, 0.060), 0.016);
    if (dPod < 0.003) {
      vec2 guv = clamp((ap + vec2(0.145, 0.060)) / vec2(0.290, 0.120), 0.0, 1.0);
      vec3 pod = vec3(0.008, 0.008, 0.016);
      float bar = step(0.18, fract(guv.x * 20.0)) * step(guv.x, 0.10 + uBass * 0.88) * step(0.56, guv.y) * step(guv.y, 0.88);
      vec3 tCol = guv.x < 0.55 ? vec3(0.16, 0.96, 0.52) : (guv.x < 0.80 ? vec3(1.0, 0.82, 0.18) : vec3(1.0, 0.20, 0.34));
      pod += tCol * bar * 1.52;
      float aux = step(0.18, fract(guv.x * 14.0)) * step(guv.x, 0.18 + uMid * 0.76) * step(0.20, guv.y) * step(guv.y, 0.38);
      pod += vec3(0.24, 0.92, 1.0) * aux * 1.20;
      dash = mix(dash, pod, smoothstep(0.003, -0.002, dPod));
      dash += vec3(0.95, 0.42, 0.34) * exp(-abs(dPod) * 320.0) * 0.45;
    }

    // Recessed OutRun 1986 FM 98.1 VFD Spectrum Head-Unit
    dash = drawCockpitHeadUnit(dash, uv - vec2(0.175, -0.338), vec2(0.142, 0.070), vec3(0.15, 0.96, 0.72), vec3(1.0, 0.28, 0.62), 0.0);

    // Machined Brushed-Steel Ferrari Open-Gate 6-Slot H-Pattern Shifter Turret + 3D Specular Ball Knob (aspect-safe even on 4:3!)
    vec2 shP = uv - vec2(0.465, -0.385);
    float dPlate = ckBox(shP, vec2(0.068, 0.052), 0.010);
    if (dPlate < 0.004) {
      vec3 plate = vec3(0.38, 0.42, 0.48) * (0.82 + 0.18 * sin(shP.x * 460.0));
      float slots = min(
        ckBox(shP, vec2(0.044, 0.005), 0.002),
        min(ckBox(vec2(abs(shP.x) - 0.032, shP.y), vec2(0.005, 0.034), 0.002), ckBox(shP, vec2(0.005, 0.034), 0.002))
      );
      plate = mix(plate, vec3(0.012, 0.012, 0.018), smoothstep(0.002, -0.002, slots));
      // 4 corner hex screws
      float screw = smoothstep(0.005, 0.003, length(abs(shP) - vec2(0.054, 0.038)));
      plate = mix(plate, vec3(0.12, 0.14, 0.18), screw);
      dash = mix(dash, plate, smoothstep(0.003, -0.002, dPlate));
      dash += vec3(0.75, 0.80, 0.88) * exp(-abs(dPlate) * 360.0) * 0.7;
    }
    // Angled chrome shift lever + glossy 3D black-ebony/chrome shifter ball knob
    vec2 knobC = vec2(0.482, -0.342 + uBass * 0.008);
    float shaft = smoothstep(0.007, 0.003, ckSeg(uv, vec2(0.465, -0.385), knobC));
    dash = mix(dash, vec3(0.68, 0.72, 0.80), shaft);
    vec2 kp = uv - knobC;
    float kr = length(kp);
    if (kr < 0.025) {
      vec3 kn = normalize(vec3(kp / 0.024, sqrt(max(0.02, 1.0 - dot(kp / 0.024, kp / 0.024)))));
      float kSpec = pow(max(dot(kn, normalize(vec3(-0.3, 0.7, 0.65))), 0.0), 32.0);
      vec3 kCol = vec3(0.04, 0.04, 0.055) * (0.4 + 0.9 * max(0.0, kn.y)) + (vec3(1.0, 0.88, 0.82) + ambLight * 0.5) * kSpec * 1.15;
      dash = mix(dash, kCol, smoothstep(0.024, 0.021, kr));
    }

    // True 3D-Shaded Perforated Leather Rally Wheel
    dash = drawCockpitWheel(dash, uv - vec2(-0.32, -0.388), steer, ambLight, 0.0);
    col = mix(col, dash, dashMask);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.05), 1.0);
}
`,

  // 36. SUBGLACIAL BIOLUMINESCENT CRYSTAL CAVERN 3D — Raymarched Ice Cathedral, Skylight Aurora & Mirror Lake
  icecavern3d: COMMON_HEADER + `
float mapIceCave(vec3 p) {
  float twist = sin(p.z * 0.18) * 0.35;
  vec2 q = vec2(p.x - twist, p.y);
  // Elliptical cavern tunnel carved by ancient meltwater
  float shell = 1.92 - length(q * vec2(0.76, 1.02));
  // Fast trig-faceted glacial crystal walls (keeps ridged3 for single hit-point bioluminescent veins!)
  float rough = 0.24 * sin(p.x * 2.2 + p.z * 1.3) * cos(p.y * 2.6 - p.z * 0.9)
              + 0.14 * abs(sin(p.z * 1.85 + p.x * 1.5)) - 0.08;
  float cave = shell + rough;
  // Hanging icicle spears from ceiling
  vec2 grid = fract(p.xz * 0.72) - 0.5;
  float icicle = length(grid) - 0.095 * clamp((p.y - 0.25) * 0.65, 0.0, 1.0);
  cave = min(cave, max(icicle, 0.45 - p.y));
  return cave;
}

vec3 iceNormal(vec3 p) {
  vec2 e = vec2(0.014, 0.0);
  return normalize(vec3(
    mapIceCave(p + e.xyy) - mapIceCave(p - e.xyy),
    mapIceCave(p + e.yxy) - mapIceCave(p - e.yxy),
    mapIceCave(p + e.yyx) - mapIceCave(p - e.yyx)
  ));
}

void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uCam.x * 0.36 + sin(uTime * 0.12) * 0.06;
  float pitch = uCam.y * 0.18;
  vec3 ro = vec3(yaw * 0.42, 0.02 + pitch * 0.4, -2.2 + uFlow * 0.18);
  vec3 rd = normalize(vec3(uv.x + yaw * 0.28, uv.y + pitch * 0.18, 1.38));

  // Deep glacial aurora skylight visible down far cavern exit
  vec3 bg = mix(vec3(0.02, 0.10, 0.24), vec3(0.06, 0.42, 0.68), smoothstep(-0.35, 0.55, rd.y));
  float aur = exp(-abs(rd.y - 0.24 - sin(rd.x * 4.2 + uTime * 0.35) * 0.08) * 9.0);
  bg += mix(vec3(0.12, 0.94, 0.78), vec3(0.32, 0.68, 1.0), clamp(rd.x + 0.5, 0.0, 1.0)) * aur * (0.45 + uHigh * 0.65);
  vec3 col = bg;

  // Raymarch glacial ice cavern interior walls & stalactites
  float waterY = -0.64;
  float tW = rd.y < -0.002 ? (waterY - ro.y) / rd.y : 1e5;
  float t = 0.0;
  bool hit = false;
  for (int i = 0; i < 28; i++) {
    vec3 p = ro + rd * t;
    float d = mapIceCave(p);
    if (d < 0.022) { hit = true; break; }
    if (t > 13.0 || t > tW) break;
    t += max(0.07, d * 0.78);
  }
  if (hit && t < tW) {
    vec3 hp = ro + rd * t;
    vec3 n = -iceNormal(hp);
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 2.8);
    float fog = exp(-t * 0.14);
    float band = fft(clamp(fract(hp.z * 0.18 + hp.x * 0.14), 0.04, 0.94));
    vec3 sss = mix(vec3(0.03, 0.26, 0.56), vec3(0.18, 0.88, 1.0), pow(fres, 0.85));
    // Internal bioluminescent quartz veins pulsing with music
    float vein = pow(ridged3(hp * 2.4 + vec3(0.0, uTime * 0.12, 0.0)), 4.0);
    vec3 iceCol = sss * (0.55 + 0.45 * max(0.0, n.y)) + vec3(0.42, 0.98, 1.0) * vein * (0.28 + band * 0.92 + uBass * 0.35);
    col = mix(bg, iceCol, fog);
  }

  // Subterranean Mirror Meltwater Lake reflecting aurora, ice vaults & crystal organ
  if (tW > 0.0 && tW < 18.0 && (!hit || tW <= t)) {
    vec3 wp = ro + rd * tW;
    float rP = length(wp.xz - vec2(0.0, 2.2));
    float rip = sin(rP * 14.0 - uFlow * 4.2) * exp(-rP * 0.28) * (0.04 + uBass * 0.08);
    vec3 wN = normalize(vec3(wp.x * rip, 1.0, (wp.z - 2.2) * rip));
    float fres = pow(1.0 - max(dot(-rd, wN), 0.0), 3.0);
    float caustic = exp(-abs(sin(wp.x * 4.8 + fbm(wp.xz * 1.4 + uTime * 0.25) * 3.0)) * 10.0);
    vec3 water = mix(vec3(0.015, 0.095, 0.22), bg * 0.85, 0.42 + fres * 0.55);
    water += vec3(0.24, 0.92, 1.0) * caustic * exp(-tW * 0.16) * (0.24 + uMid * 0.38);
    col = mix(bg, water, exp(-tW * 0.11));
  }

  // Integrated Floating Ring of Translucent Crystalline Ice Resonance Prisms inside cavern heart
  for (int k = 0; k < 16; k++) {
    float fk = float(k);
    float u = fk / 15.0;
    float ang = (u - 0.5) * 2.2;
    vec3 pc = vec3(sin(ang) * 1.55, waterY, 2.6 - cos(ang) * 0.85);
    float fBin = fft(clamp(0.04 + u * 0.88, 0.03, 0.94));
    float hP = 0.28 + pow(fBin, 0.84) * 1.35;
    float tZ = (pc.z - ro.z) / (abs(rd.z) < 0.001 ? 0.001 : rd.z);
    if (tZ > 0.2 && tZ < tW + 1.5) {
      vec3 hp = ro + rd * tZ;
      float dx = abs(hp.x - pc.x);
      float inY = smoothstep(waterY - 0.02, waterY + 0.02, hp.y) * smoothstep(waterY + hP + 0.06, waterY + hP - 0.02, hp.y);
      float crys = smoothstep(0.088, 0.052, dx) * inY;
      float facet = 0.55 + 0.45 * abs((hp.x - pc.x) / 0.088);
      vec3 pCol = mix(vec3(0.10, 0.68, 1.0), vec3(0.86, 0.99, 1.0), clamp((hp.y - waterY) / max(0.1, hP), 0.0, 1.0));
      col += pCol * crys * facet * (0.48 + fBin * 0.88);
      // Mirror reflection down meltwater directly below crystal spire
      float refY = smoothstep(waterY + 0.01, waterY - 0.02, hp.y) * smoothstep(waterY - hP * 0.65, waterY, hp.y);
      col += pCol * smoothstep(0.095, 0.03, dx) * refY * 0.34 * (0.4 + fBin * 0.65);
    }
  }

  if (uShowEqLine > 0.5) {
    float ly = -0.18 + wave(clamp(suv.x, 0.02, 0.98)) * (0.04 + uEnergy * 0.03);
    col += vec3(0.58, 0.98, 1.0) * (exp(-abs(uv.y - ly) * 180.0) + exp(-abs(uv.y - ly) * 28.0) * 0.22);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  // 37. SOLAR DYSON SWARM & MEGASTRUCTURE RINGS 3D — True 3D Ray-Traced Convective Star & Occluded Collector Rings
  dyson3d: COMMON_HEADER + `
float starGranules(vec3 p, float t) {
  vec3 w = vec3(
    fbm3(p * 2.8 + vec3(t * 0.05, -t * 0.03, 0.0)),
    fbm3(p * 2.8 + vec3(3.1, t * 0.04, 1.7)),
    fbm3(p * 2.8 + vec3(1.4, 5.2, -t * 0.04))
  );
  float base = fbm3(p * 4.4 + (w - 0.5) * 1.65);
  float flare = ridged3(p * 8.5 + w * 2.1);
  return base * 0.62 + flare * 0.45;
}

vec3 evalDysonRing(vec3 ro, vec3 rd, vec3 nrm, float rIn, float rOut, float tStar, float ringIdx, out float hitDist) {
  hitDist = 1e5;
  float denom = dot(rd, nrm);
  if (abs(denom) < 0.002) return vec3(0.0);
  float t = -dot(ro, nrm) / denom;
  if (t <= 0.05 || t >= tStar) return vec3(0.0);
  vec3 hp = ro + rd * t;
  float r = length(hp);
  if (r < rIn || r > rOut) return vec3(0.0);

  // Build local orthonormal tangent frame on ring plane for clean angular collector nodes
  vec3 refUp = abs(nrm.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 t1 = normalize(cross(refUp, nrm));
  vec3 t2 = cross(nrm, t1);
  float ang = atan(dot(hp, t2), dot(hp, t1));
  float spin = uTime * (0.14 - ringIdx * 0.04) * (mod(ringIdx, 2.0) < 0.5 ? 1.0 : -1.0);
  float a = fract((ang + spin) / 6.2831853);
  float segCount = 36.0 + ringIdx * 12.0;
  float segLoc = fract(a * segCount);
  float segId = floor(a * segCount);
  float fVal = fft(clamp(0.05 + abs(segId / segCount - 0.5) * 1.72, 0.03, 0.94));

  float radial = (r - rIn) / (rOut - rIn);
  float edgeMask = smoothstep(0.0, 0.08, radial) * smoothstep(1.0, 0.92, radial);
  float gapMask = smoothstep(0.06, 0.16, segLoc) * smoothstep(0.94, 0.84, segLoc);
  if (gapMask < 0.05 && abs(radial - 0.5) > 0.18) return vec3(0.0);

  // Solar face-lit underside vs dark space-facing titanium truss
  vec3 starDir = -normalize(hp);
  float hotRim = smoothstep(0.32, 0.0, radial);
  vec3 hull = mix(vec3(0.04, 0.045, 0.06), vec3(0.18, 0.14, 0.10), hotRim * 0.65);
  // Thin gold-to-cyan plasma relay conduit tracking along inner collector rail
  float conduit = exp(-abs(radial - 0.22) * 32.0);
  vec3 relayC = mix(vec3(1.0, 0.68, 0.22), vec3(0.18, 0.90, 1.0), ringIdx * 0.45);
  hull += relayC * conduit * (0.65 + fVal * 1.65 + uBass * 0.45);
  // Illuminated collector chevron panels pulsing cleanly with FFT
  float panelLit = step(0.34, radial) * step(radial, 0.82) * gapMask;
  hull += mix(vec3(0.95, 0.64, 0.22), vec3(0.28, 0.92, 1.0), fract(segId * 0.17)) * panelLit * (0.14 + fVal * 0.72);
  // Subtle molten gold solar-reflection edge along inner perimeter
  hull += vec3(1.0, 0.80, 0.42) * exp(-radial * 18.0) * 0.92;
  // Crisp structural truss spine connecting swarm segments
  float spine = exp(-abs(radial - 0.5) * 26.0) * (1.0 - gapMask * 0.5);
  hull += vec3(0.45, 0.52, 0.62) * spine * 0.35;

  hitDist = t;
  return hull * edgeMask;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uCam.x * 1.25 + uTime * 0.05;
  float pitch = clamp(0.24 + uCam.y * 0.85, -0.75, 0.85);
  vec3 ro = vec3(sin(yaw) * 4.05, pitch * 2.25, cos(yaw) * 4.05);
  vec3 cw = normalize(-ro);
  vec3 cu = normalize(cross(cw, vec3(0.0, 1.0, 0.0)));
  vec3 cv = cross(cu, cw);
  vec3 rd = normalize(uv.x * cu + uv.y * cv + 1.58 * cw);

  // Deep cosmic space + pinpoint starfield + faint galactic dust plane
  vec3 col = vec3(0.004, 0.006, 0.014) + starField(rd.xy * 1.4 + uCam * 0.10);
  float dustBand = exp(-abs(rd.y * 0.9 + rd.x * 0.38) * 6.5) * fbm(rd.xy * 4.5);
  col += vec3(0.08, 0.06, 0.14) * dustBand * 0.45;

  // Analytic Star Sphere Intersection
  float starR = 0.58 + uBass * 0.014;
  float b = dot(ro, rd);
  float c = dot(ro, ro) - starR * starR;
  float h = b * b - c;
  float tStar = 1e5;

  // Fiery outer solar corona & seamless 2D polar-vector flare tendrils (zero atan seam!)
  float minD = length(cross(ro, rd));
  float cDist = max(0.0, minD - starR);
  vec2 cDir = normalize(vec2(dot(rd, cu), dot(rd, cv)) + vec2(1e-5, 0.0));
  float flares = fbm(cDir * 2.6 + vec2(cDist * 3.8 - uFlow * 0.35, -cDist * 2.4));
  float corona = exp(-cDist * (5.2 - uBass * 1.2)) * (0.68 + flares * 0.85);
  col += vec3(1.0, 0.46, 0.12) * corona * (0.72 + uEnergy * 0.35);
  col += vec3(1.0, 0.82, 0.38) * exp(-cDist * 14.0) * 0.78;

  if (h > 0.0) {
    tStar = -b - sqrt(h);
    vec3 pos = ro + rd * tStar;
    vec3 n = normalize(pos);
    vec3 rn = n;
    rn.xz = rot2(uTime * 0.08) * rn.xz;
    float gran = starGranules(rn, uTime);
    float spots = smoothstep(0.26, 0.44, fbm3(rn * 3.8 + vec3(uTime * 0.02, 0.0, 0.0)));
    float ndv = max(dot(n, -rd), 0.0);
    // Physical solar limb darkening: blinding white-gold center -> fiery crimson chromosphere rim
    vec3 coreC = mix(vec3(0.95, 0.24, 0.04), vec3(1.0, 0.76, 0.22), pow(ndv, 0.52));
    coreC = mix(coreC, vec3(1.0, 0.98, 0.88), smoothstep(0.45, 0.92, gran) * (0.45 + 0.55 * ndv));
    coreC *= 0.42 + 0.68 * spots;
    coreC += vec3(1.0, 0.48, 0.10) * pow(1.0 - ndv, 3.2) * (0.95 + uBass * 0.65);
    col = coreC;
  }

  // Three True 3D Counter-Rotating Perspective Dyson Collector Rings with Proper Star Occlusion!
  vec3 n0 = normalize(vec3(0.24, 0.88, 0.42));
  vec3 n1 = normalize(vec3(-0.46, 0.62, 0.64));
  vec3 n2 = normalize(vec3(0.48, 0.52, -0.71));
  float t0, t1, t2;
  vec3 c0 = evalDysonRing(ro, rd, n0, 0.90, 1.10, tStar, 0.0, t0);
  vec3 c1 = evalDysonRing(ro, rd, n1, 1.22, 1.40, tStar, 1.0, t1);
  vec3 c2 = evalDysonRing(ro, rd, n2, 1.50, 1.66, tStar, 2.0, t2);
  // Draw farthest valid front ring hit winning depth test against the star
  if (t0 < 1e4 || t1 < 1e4 || t2 < 1e4) {
    float tBest = 1e5;
    vec3 rCol = vec3(0.0);
    if (t0 < tBest) { tBest = t0; rCol = c0; }
    if (t1 < tBest) { tBest = t1; rCol = c1; }
    if (t2 < tBest) { tBest = t2; rCol = c2; }
    if (length(rCol) > 0.01) col = mix(col, rCol, 0.94);
  }
  // Draw far-side ring arcs passing behind the star cleanly where unobstructed
  if (tStar > 1e4) {
    float bt0, bt1, bt2;
    vec3 b0 = evalDysonRing(ro, rd, n0, 0.90, 1.10, 1e6, 0.0, bt0);
    vec3 b1 = evalDysonRing(ro, rd, n1, 1.22, 1.40, 1e6, 1.0, bt1);
    vec3 b2 = evalDysonRing(ro, rd, n2, 1.50, 1.66, 1e6, 2.0, bt2);
    if (bt0 > 4.05 && length(b0) > 0.01) col = mix(col, b0 * 0.85, 0.90);
    if (bt1 > 4.05 && length(b1) > 0.01) col = mix(col, b1 * 0.85, 0.90);
    if (bt2 > 4.05 && length(b2) > 0.01) col = mix(col, b2 * 0.85, 0.90);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.05), 1.0);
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
  gl_FragColor = vec4(clamp(applyStageLight(pow(max(col, vec3(0.0001)), vec3(0.95))), 0.0, 1.0), 1.0);
}
`,

  // 39. GRAND BAROQUE PIPE-ORGAN CATHEDRAL 3D — Rose Window God-Rays, Vaulted Nave & 40 Resonator Pipes
  organhall3d: COMMON_HEADER + `
void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec2 cam = vec2(uCam.x * 0.16 + sin(uTime * 0.10) * 0.02, uCam.y * 0.08);
  vec2 p = uv + cam;

  float floorY = -0.22;
  vec3 col = vec3(0.016, 0.012, 0.018);

  // 1. Towering Gothic Stained-Glass Rose Window high behind organ case
  vec2 roseC = vec2(0.0, 0.28);
  vec2 rp = p - roseC;
  float rR = length(rp);
  float rAng = atan(rp.y, rp.x);
  if (p.y > floorY) {
    // Vaulted apse stone backdrop with warm limestone gradient
    float apseLight = exp(-length((p - vec2(0.0, 0.18)) * vec2(0.85, 0.95)) * 1.4);
    col = mix(vec3(0.022, 0.016, 0.020), vec3(0.115, 0.075, 0.052), apseLight * 0.85);
    // Pointed Gothic stone wall arch tracery behind organ
    float archD = abs(length(vec2(p.x * 0.92, max(0.0, p.y - 0.05))) - 0.62);
    col += vec3(0.14, 0.10, 0.07) * exp(-archD * 34.0) * 0.55;

    // Rose window kaleidoscopic leaded stained glass (12-fold symmetry)
    if (rR < 0.24) {
      float petal = abs(sin(rAng * 6.0));
      float spokes = smoothstep(0.04, 0.09, abs(sin(rAng * 6.0))) * smoothstep(0.008, 0.016, abs(rR - 0.13)) * smoothstep(0.008, 0.016, abs(rR - 0.21));
      float fRose = fft(clamp(fract(abs(rAng) / 3.14159) * 0.82 + 0.05, 0.03, 0.94));
      vec3 gCol = mix(vec3(0.95, 0.42, 0.14), mix(vec3(0.24, 0.54, 1.0), vec3(0.96, 0.18, 0.36), petal), smoothstep(0.08, 0.20, rR));
      col = mix(col, gCol * (0.65 + fRose * 0.85 + uBass * 0.35), smoothstep(0.23, 0.215, rR) * spokes * 0.92);
      // Warm golden lead-ring stone surround
      col += vec3(0.98, 0.82, 0.48) * exp(-abs(rR - 0.225) * 85.0) * 0.28;
    }
    col += vec3(1.0, 0.72, 0.36) * exp(-rR * 3.2) * (0.28 + uBass * 0.28);
  }

  // 2. Sculpted Walnut & Gilded-Brass Baroque Pipe-Organ Case + 4-Manual Ivory Organ Console Desk
  float caseTop = 0.04 + 0.22 * exp(-pow(p.x * 5.8, 2.0)) + 0.18 * exp(-pow((abs(p.x) - 0.32) * 8.5, 2.0));
  float inCase = smoothstep(0.46, 0.44, abs(p.x)) * smoothstep(floorY - 0.02, floorY, p.y) * smoothstep(caseTop + 0.02, caseTop - 0.01, p.y);
  if (inCase > 0.001) {
    float woodG = fbm(vec2(p.x * 32.0, p.y * 8.0));
    vec3 walnut = mix(vec3(0.058, 0.032, 0.018), vec3(0.135, 0.072, 0.034), woodG);
    float goldTrim = exp(-abs(p.y - (floorY + 0.14)) * 95.0) + exp(-abs(p.y - caseTop) * 85.0);
    walnut += vec3(0.96, 0.74, 0.32) * goldTrim * 0.72;
    // Recessed 4-manual ivory keyboard console & ivory drawstop jambs illuminated by warm music-rack lamp
    if (abs(p.x) < 0.14 && p.y > floorY + 0.020 && p.y < floorY + 0.105) {
      vec3 consoleCol = vec3(0.022, 0.012, 0.008);
      if (abs(p.x) < 0.095) {
        float manRow = fract((p.y - floorY - 0.022) * 52.0);
        float keyX = fract(p.x * 165.0);
        float isIvory = step(0.32, manRow) * step(manRow, 0.82) * step(0.15, keyX);
        consoleCol += vec3(0.94, 0.88, 0.74) * isIvory * (0.75 + uMid * 0.45);
      } else {
        // Flanking ivory drawstop knobs
        float stopDot = smoothstep(0.35, 0.18, length(fract(p * vec2(110.0, 75.0)) - 0.5));
        consoleCol += vec3(0.92, 0.84, 0.68) * stopDot * 0.75;
      }
      consoleCol += vec3(1.0, 0.72, 0.32) * exp(-length(p - vec2(0.0, floorY + 0.09)) * 18.0) * (0.55 + uEnergy * 0.4);
      walnut = consoleCol;
    }
    col = mix(col, walnut, inCase * 0.96);
  }

  // 3. 36 Gleaming Cylindrical Tin & Burnished-Brass Resonator Pipes in Cathedral V-Towers
  float pipeSpan = 0.84;
  float pipeBaseY = floorY + 0.145;
  if (abs(p.x) < pipeSpan * 0.5 && p.y > pipeBaseY - 0.01 && p.y < 0.36) {
    float nx = (p.x + pipeSpan * 0.5) / pipeSpan;
    float pIdx = floor(nx * 36.0);
    float cell = fract(nx * 36.0);
    float px = (pIdx + 0.5) / 36.0;
    float sym = abs(px - 0.5) * 2.0;
    float towerH = 0.14 + 0.18 * exp(-pow(sym * 3.8, 2.0)) + 0.14 * exp(-pow((sym - 0.76) * 6.5, 2.0));
    float fBin = clamp(0.03 + pow(1.0 - sym * 0.82, 1.15) * 0.85, 0.02, 0.94);
    float amp = fft(fBin);
    float pTop = pipeBaseY + towerH;
    float inPipe = smoothstep(0.08, 0.22, cell) * smoothstep(0.92, 0.78, cell)
                 * smoothstep(pipeBaseY - 0.004, pipeBaseY + 0.004, p.y)
                 * smoothstep(pTop + 0.004, pTop - 0.004, p.y);
    if (inPipe > 0.001) {
      float cyl = (cell - 0.5) * 2.0;
      float nz = sqrt(max(0.0, 1.0 - cyl * cyl));
      float spec = pow(max(0.0, nz * 0.78 + cyl * 0.58), 14.0);
      float specL = pow(max(0.0, nz * 0.78 - cyl * 0.58), 22.0);
      vec3 alloy = mix(vec3(0.46, 0.44, 0.42), vec3(0.96, 0.86, 0.68), mod(pIdx, 2.0) * 0.45);
      vec3 metal = alloy * (0.34 + 0.68 * nz) + vec3(1.0, 0.94, 0.80) * spec * 0.95 + vec3(0.48, 0.68, 0.96) * specL * 0.35;
      float mouthY = pipeBaseY + 0.038;
      float mouth = exp(-abs(p.y - mouthY) * 185.0) * smoothstep(0.62, 0.15, abs(cyl));
      metal = mix(metal, vec3(0.04, 0.025, 0.015), smoothstep(0.009, 0.003, abs(p.y - mouthY)) * smoothstep(0.6, 0.2, abs(cyl)));
      metal += vec3(1.0, 0.68, 0.26) * mouth * (0.18 + amp * 1.65);
      float hNorm = clamp((p.y - pipeBaseY) / max(0.01, towerH), 0.0, 1.0);
      float activeGlow = smoothstep(amp + 0.12, amp - 0.18, hNorm) * amp;
      metal += mix(vec3(1.0, 0.66, 0.22), vec3(1.0, 0.94, 0.72), hNorm) * activeGlow * 0.72;
      col = mix(col, metal, inPipe);
    }
  }

  // 4. Polished Dark Checkerboard Marble Cathedral Nave Floor reflecting organ & stained glass
  if (p.y < floorY) {
    float depth = max(0.008, floorY - p.y);
    vec2 fUv = vec2(p.x / (0.28 + depth * 1.45), 0.34 / depth);
    float check = mod(floor(fUv.x * 2.5) + floor(fUv.y * 2.5), 2.0);
    float vein = fbm(fUv * 3.8) * 0.12;
    vec3 marble = mix(vec3(0.026, 0.022, 0.028), vec3(0.095, 0.082, 0.072), check) + vein * 0.16;
    float refPipe = 0.0;
    if (abs(p.x) < pipeSpan * 0.5) {
      float nx = (p.x + pipeSpan * 0.5) / pipeSpan;
      float bi = floor(nx * 36.0);
      float cell = fract(nx * 36.0);
      float sym = abs((bi + 0.5) / 36.0 - 0.5) * 2.0;
      float amp = fft(clamp(0.03 + pow(1.0 - sym * 0.82, 1.15) * 0.85, 0.02, 0.94));
      refPipe = smoothstep(0.14, 0.30, cell) * smoothstep(0.86, 0.70, cell) * amp;
    }
    marble += vec3(1.0, 0.74, 0.34) * refPipe * exp(-depth * 4.2) * 0.58;
    marble += vec3(0.95, 0.58, 0.28) * exp(-abs(p.x) * 3.2) * exp(-depth * 2.4) * (0.18 + uBass * 0.24);
    col = marble * exp(-depth * 0.85);
  }

  // 5. Flanking Gothic Ribbed Limestone Nave Piers, Clerestory Lancets, Vault Ribs & Candle Sconces (4:3 to 32:9!)
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float px = 0.51 + fi * 0.22;
    float pierW = 0.048 + fi * 0.015;
    float ax = abs(p.x);
    // Glowing stained-glass clerestory lancet window recessed between flanking piers
    if (i < 5) {
      float lancetX = px + 0.11;
      float lancetTop = 0.26 - abs(ax - lancetX) * 1.4;
      if (abs(ax - lancetX) < 0.042 && p.y > 0.06 && p.y < lancetTop) {
        vec3 glassC = mix(vec3(0.18, 0.48, 0.96), vec3(0.95, 0.32, 0.20), fract(ax * 22.0 + p.y * 12.0));
        col = mix(col, glassC * (0.45 + uMid * 0.55), 0.72);
      }
    }
    float pier = smoothstep(pierW + 0.006, pierW - 0.004, abs(ax - px));
    if (pier > 0.001) {
      float fluting = 0.82 + 0.18 * cos((ax - px) / max(0.01, pierW) * 9.42);
      float st = fbm(vec2(ax * 24.0, p.y * 12.0));
      vec3 stone = mix(vec3(0.036, 0.030, 0.026), vec3(0.115, 0.095, 0.076), st) * fluting * (0.62 + 0.38 * min(1.0, fi / 3.0));
      col = mix(col, stone, pier * 0.95);
    }
    // Soaring Gothic stone vault rib arching inward from top of each pier toward nave crown
    if (p.y > 0.22) {
      float archRib = abs(p.y - (0.22 + sqrt(max(0.0, px * px - min(px * px, ax * ax))) * 0.42));
      col += vec3(0.13, 0.10, 0.075) * exp(-archRib * 95.0) * step(ax, px) * 0.52;
    }
    // Warm flickering brass candle sconce lighting each flanking nave column
    vec2 scP = vec2(sign(p.x) * px, 0.02 - mod(fi, 3.0) * 0.025);
    float flk = 0.85 + 0.15 * sin(uTime * 5.2 + fi * 2.7) + uBass * 0.32;
    col += vec3(1.0, 0.64, 0.22) * exp(-length(p - scP) * 9.5) * 0.32 * flk;
  }

  // 6. Volumetric Clerestory God-Rays & Drifting Incense Dust Motes
  float rayL = exp(-abs((p.x + 0.22) - (p.y - 0.20) * 0.42) * 8.5) * smoothstep(floorY, 0.48, p.y);
  float rayR = exp(-abs((p.x - 0.22) + (p.y - 0.20) * 0.42) * 8.5) * smoothstep(floorY, 0.48, p.y);
  col += vec3(1.0, 0.80, 0.46) * (rayL + rayR) * (0.08 + uBass * 0.16 + uMid * 0.08);

  if (uShowEqLine > 0.5) {
    float wx = clamp((suv.x - 0.16) / 0.68, 0.01, 0.99);
    float ly = floorY + 0.08 + wave(wx) * (0.04 + uEnergy * 0.03);
    col += vec3(1.0, 0.90, 0.58) * (exp(-abs(p.y - ly) * 195.0) * 0.95 + exp(-abs(p.y - ly) * 32.0) * 0.18) * smoothstep(0.14, 0.20, suv.x) * smoothstep(0.86, 0.80, suv.x);
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  skunkmach3d: COMMON_HEADER + `
float f22Smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float sdF22Box(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}
// Local coordinates: +Z = nose (+1.10), -Z = tail (-0.98), X = wingspan (±0.82), Y = up
vec2 mapF22(vec3 p) {
  vec3 q = vec3(abs(p.x), p.y, p.z);

  // 1. Chined stealth fuselage + twin F119 engine nacelles
  float zNorm = clamp((p.z + 0.90) / 2.02, 0.0, 1.0);
  float noseTaper = pow(smoothstep(1.02, 0.52, zNorm), 0.72);
  float aftTaper = smoothstep(-1.02, -0.72, p.z);
  float halfW = (0.02 + 0.185 * noseTaper) * mix(0.75, 1.0, aftTaper);
  float halfH = (0.014 + 0.078 * noseTaper) * mix(0.68, 1.0, aftTaper);
  // Sharp radar-deflecting horizontal chine crease along y = 0
  float chinePinch = abs(p.y) * 0.55;
  vec2 dFuse2 = vec2(q.x - max(0.008, halfW - chinePinch), abs(p.y + 0.008 * (1.0 - zNorm)) - halfH);
  float dFuse = max(max(dFuse2.x, dFuse2.y), abs(p.z - 0.08) - 1.02) - 0.012;

  // Twin rear engine tunnels & caret intakes
  float dEngine = sdF22Box(vec3(q.x - 0.082, p.y + 0.005, p.z + 0.34), vec3(0.055, 0.044, 0.52)) - 0.018;
  float body = f22Smin(dFuse, dEngine, 0.045);

  // 2. Clipped-diamond supersonic main delta wings (z: -0.56 .. +0.34, x: 0.12 .. 0.80)
  float wx = max(0.0, q.x - 0.11);
  float zLead = 0.34 - wx * 0.96;
  float zTrail = -0.54 + wx * 0.24;
  float wThick = max(0.005, 0.022 * (1.0 - wx / 0.74));
  float dWing = max(max(p.z - zLead, zTrail - p.z), max(q.x - 0.80, abs(p.y + 0.004 + wx * 0.018) - wThick));
  body = f22Smin(body, dWing, 0.024);

  // 3. All-moving horizontal tailerons (z: -0.96 .. -0.58, x: 0.13 .. 0.48)
  float tx = max(0.0, q.x - 0.12);
  float tLead = -0.54 - tx * 0.88;
  float tTrail = -0.94 + tx * 0.22;
  float dStab = max(max(p.z - tLead, tTrail - p.z), max(q.x - 0.48, abs(p.y + 0.006) - 0.009));
  body = min(body, dStab);

  // 4. Iconic 28-deg outward-canted twin vertical stabilizers
  vec3 vp = vec3(q.x - 0.145, p.y - 0.032, p.z + 0.64);
  vp.xy = rot2(-0.47) * vp.xy; // 27 deg outward cant
  float vh = clamp(vp.y / 0.28, 0.0, 1.0);
  float vLead = 0.16 - vh * 0.22;
  float vTrail = -0.20 + vh * 0.06;
  float dVtail = max(max(vp.z - vLead, vTrail - vp.z), max(abs(vp.y - 0.14) - 0.14, abs(vp.x) - (0.012 - vh * 0.005)));
  body = f22Smin(body, dVtail, 0.018);

  // 5. Seamless frameless gold-ITO teardrop bubble canopy (matId = 1.0)
  vec3 cp = vec3(q.x * 1.38, (p.y - 0.052) * 1.45, (p.z - 0.36) * 0.48);
  float dCanopy = length(cp) - 0.135;
  dCanopy = max(dCanopy, -(p.y - 0.025));

  // 6. Rectangular 2D thrust-vectoring titanium nozzles (matId = 2.0)
  float dNoz = sdF22Box(vec3(q.x - 0.082, p.y + 0.005, p.z + 0.90), vec3(0.044, 0.028, 0.07)) - 0.005;

  vec2 res = vec2(body, 0.0);
  if (dCanopy < res.x) res = vec2(dCanopy, 1.0);
  if (dNoz < res.x) res = vec2(dNoz, 2.0);
  return res;
}
vec3 calcF22Normal(vec3 p) {
  vec2 e = vec2(0.004, 0.0);
  return normalize(vec3(
    mapF22(p + e.xyy).x - mapF22(p - e.xyy).x,
    mapF22(p + e.yxy).x - mapF22(p - e.yxy).x,
    mapF22(p + e.yyx).x - mapF22(p - e.yyx).x
  ));
}

void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = fitUv(0.84);
  float bank = -0.34 + uCam.x * 0.42 + sin(uTime * 0.42) * 0.11;
  float pitch = 0.24 + uCam.y * 0.22 + cos(uTime * 0.31) * 0.03;

  // Dynamic 3D chase camera behind & slightly above the banking F-22A Raptor
  float yaw = 0.22 + uCam.x * 0.48 + sin(uTime * 0.24) * 0.08;
  vec3 ro = vec3(sin(yaw) * 2.15, 0.62 + pitch * 0.95, -2.05 * cos(yaw * 0.6));
  vec3 ta = vec3(0.0, 0.02, 0.08);
  vec3 ww = normalize(ta - ro);
  vec3 upVec = normalize(vec3(sin(bank), cos(bank), 0.0));
  vec3 uu = normalize(cross(ww, upVec));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.56 * ww);

  // 1. 65,000 ft Stratosphere, Curved Earth Atmospheric Limb & Supersonic Cloud Sea
  vec3 sunDir = normalize(vec3(0.58, 0.64, 0.50));
  float skyY = clamp(rd.y * 1.4 + 0.25, 0.0, 1.0);
  vec3 col = mix(vec3(0.08, 0.30, 0.68), vec3(0.005, 0.010, 0.035), pow(skyY, 0.68));
  col += starField(rd.xy * 1.8) * smoothstep(0.35, 0.92, skyY) * 0.75;
  float limb = exp(-abs(rd.y + 0.12 + rd.x * rd.x * 0.08) * 24.0);
  col += vec3(0.36, 0.76, 1.0) * limb * 0.88;
  col += vec3(1.0, 0.92, 0.76) * pow(max(dot(rd, sunDir), 0.0), 36.0) * 0.42;

  if (rd.y < -0.10) {
    float tCloud = (-0.85 - ro.y) / min(-0.02, rd.y);
    vec3 cp = ro + rd * min(tCloud, 45.0);
    vec2 clUv = cp.xz * 0.16 + vec2(0.0, -uFlow * 2.4);
    float cl = fbm(clUv) * 0.7 + fbm(clUv * 2.6) * 0.3;
    vec3 cloudLit = mix(vec3(0.04, 0.10, 0.24), vec3(0.76, 0.88, 1.0), smoothstep(0.34, 0.78, cl));
    col = mix(col, cloudLit, smoothstep(-0.10, -0.24, rd.y) * exp(-tCloud * 0.022));
  }

  // 2. Raymarch True 3D F-22A Raptor SDF
  float t = 0.35;
  bool hit = false;
  float matId = 0.0;
  for (int i = 0; i < 54; i++) {
    vec3 hp = ro + rd * t;
    vec2 d = mapF22(hp);
    if (d.x < 0.0032) { hit = true; matId = d.y; break; }
    if (t > 5.5) break;
    t += max(0.010, d.x * 0.82);
  }

  if (hit) {
    vec3 hp = ro + rd * t;
    vec3 n = calcF22Normal(hp);
    float ndl = max(dot(n, sunDir), 0.0);
    float ndv = max(dot(n, -rd), 0.0);
    float fres = pow(1.0 - ndv, 3.6);
    vec3 hVec = normalize(sunDir - rd);
    float spec = pow(max(dot(n, hVec), 0.0), 48.0);

    if (matId > 1.5) {
      // Dark ceramic/titanium thrust-vectoring nozzle paddles + inner core glow
      vec3 nozCol = vec3(0.05, 0.055, 0.07) * (0.4 + ndl * 0.9) + vec3(0.5, 0.6, 0.75) * spec * 0.6;
      float bore = smoothstep(0.036, 0.012, length(vec2(abs(hp.x) - 0.082, hp.y + 0.005))) * step(hp.z, -0.94);
      nozCol += vec3(1.0, 0.58, 0.16) * bore * (1.2 + uBass * 1.4);
      col = nozCol;
    } else if (matId > 0.5) {
      // Gold-ITO radar-shielded polycarbonate bubble canopy with sky reflection & HUD glow
      vec3 refl = reflect(rd, n);
      vec3 env = mix(vec3(0.06, 0.24, 0.58), vec3(0.85, 0.94, 1.0), clamp(refl.y * 0.5 + 0.5, 0.0, 1.0));
      vec3 goldTint = mix(vec3(0.16, 0.13, 0.06), vec3(0.88, 0.66, 0.24), fres * 0.85 + 0.25);
      // Subtle pilot helmet silhouette & green HUD combiner glint inside canopy
      float hudIn = exp(-length(hp - vec3(0.0, 0.075, 0.48)) * 22.0);
      col = mix(goldTint, env * vec3(1.0, 0.86, 0.55), 0.45 + fres * 0.45) + vec3(1.0, 0.97, 0.86) * pow(max(dot(n, hVec), 0.0), 110.0) * 1.8;
      col += vec3(0.12, 1.0, 0.56) * hudIn * (0.45 + uHigh * 0.65);
    } else {
      // Two-tone Raptor metallic-graphite RAM stealth tactical camouflage + sawtooth panel lines
      float camo = smoothstep(0.38, 0.62, fbm(hp.xz * 3.6 + vec2(1.7, -0.9)));
      vec3 ramBase = mix(vec3(0.13, 0.155, 0.195), vec3(0.24, 0.28, 0.34), camo);
      // Leading-edge & sawtooth RAM tape lighter titanium trim
      float leadTrim = smoothstep(0.055, 0.015, abs(hp.z - (0.34 - max(0.0, abs(hp.x) - 0.11) * 0.96))) * step(0.12, abs(hp.x));
      ramBase = mix(ramBase, vec3(0.34, 0.38, 0.45), leadTrim * 0.65);
      float panelGrid = 1.0 - 0.18 * exp(-abs(fract(hp.z * 7.0 + abs(hp.x) * 3.0) - 0.5) * 48.0);
      // Metallic RAM sheen (anisotropic metallic luster characteristic of F-22 coatings)
      float skyFill = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
      float bellyBounce = clamp(-n.y * 0.5 + 0.5, 0.0, 1.0);
      vec3 lit = ramBase * panelGrid * (vec3(0.10, 0.16, 0.28) * skyFill + vec3(0.95, 0.94, 0.90) * ndl * 1.05 + vec3(0.08, 0.14, 0.24) * bellyBounce * 0.45);
      // Warm afterburner light spill onto inner vertical tails & aft tailerons
      float aftGlow = exp(-length(hp - vec3(sign(hp.x) * 0.082, 0.0, -0.98)) * 3.6);
      lit += vec3(1.0, 0.52, 0.16) * aftGlow * (0.28 + uBass * 0.55);
      // Electroluminescent green formation slime-light strips on wingtips & forward fuselage
      float slime = smoothstep(0.014, 0.004, abs(hp.y - 0.015)) * smoothstep(0.68, 0.58, hp.z) * smoothstep(0.46, 0.54, hp.z) * step(0.09, abs(hp.x));
      lit += vec3(0.24, 1.0, 0.58) * slime * 0.75;
      lit += vec3(0.72, 0.86, 1.0) * (spec * 0.85 + fres * 0.34);
      col = lit;
    }
  }

  // 3. Volumetric 3D Twin F119 Afterburner Mach Shock-Diamond Plumes & Wingtip Condensation Vortices (depth-tested against t!)
  float maxRayT = hit ? t : 6.0;
  for (int side = -1; side <= 1; side += 2) {
    float fs = float(side);
    // Analytic closest-approach distance from ray to 3D exhaust plume axis (x = ±0.082, y = -0.005, z < -0.97)
    vec3 p0 = vec3(fs * 0.082, -0.005, -0.97);
    vec3 oa = ro - p0;
    // Plume axis is -Z: d = vec3(0, 0, -1)
    float rdz = -rd.z;
    float oaz = -oa.z;
    float denom = max(0.0001, 1.0 - rdz * rdz);
    float sRay = clamp((rdz * oaz - dot(oa, rd)) / denom, 0.0, maxRayT);
    vec3 cp = ro + rd * sRay;
    float along = -0.97 - cp.z;
    if (along > -0.02 && along < 1.35 && sRay < maxRayT) {
      float al = max(0.0, along);
      float fJet = fft(clamp(al * 0.85, 0.02, 0.94));
      float pLen = 0.45 + uBass * 0.48 + fJet * 0.32;
      float rad = 0.036 * (1.0 - al / (pLen * 1.65)) + 0.006;
      float rPerp = length(cp.xy - p0.xy);
      float plumeEnv = exp(-pow(rPerp / max(0.005, rad), 1.8)) * exp(-al / pLen) * smoothstep(-0.02, 0.02, along);
      float diamonds = pow(0.5 + 0.5 * cos(al * 36.0 - uFlow * 18.0), 5.0) * exp(-pow(rPerp / max(0.004, rad * 0.65), 2.0));
      vec3 flame = mix(vec3(0.24, 0.72, 1.0), vec3(1.0, 0.64, 0.18), smoothstep(0.0, 0.25, al));
      col += flame * plumeEnv * (1.15 + uEnergy * 1.25 + fJet * 0.85);
      col += vec3(1.0, 0.96, 0.86) * diamonds * exp(-al / (pLen * 0.9)) * (0.75 + uBass * 1.15);
    }

    // 3D Wingtip high-G vapor condensation vortex trails streaming aft from (x = ±0.79, y = -0.016, z < -0.42)
    vec3 v0 = vec3(fs * 0.79, -0.016, -0.42);
    vec3 voa = ro - v0;
    float vsRay = clamp((rdz * (-voa.z) - dot(voa, rd)) / denom, 0.0, maxRayT);
    vec3 vp = ro + rd * vsRay;
    float vAlong = -0.42 - vp.z;
    if (vAlong > 0.0 && vAlong < 2.2 && vsRay < maxRayT) {
      vec2 spiral = vec2(cos(vAlong * 14.0 - uFlow * 8.0), sin(vAlong * 14.0 - uFlow * 8.0)) * (0.006 + vAlong * 0.008);
      float vDist = length(vp.xy - v0.xy - spiral);
      float vap = exp(-vDist * (95.0 - min(60.0, vAlong * 22.0))) * exp(-vAlong * 0.85);
      col += vec3(0.84, 0.93, 1.0) * vap * (0.32 + uHigh * 0.55 + uEnergy * 0.35);
    }
  }

  // 4. Crisp Low-Profile Tactical Flight-Test Telemetry HUD along lower viewport
  if (suv.x > 0.14 && suv.x < 0.86 && suv.y > 0.05 && suv.y < 0.21) {
    float nx = (suv.x - 0.14) / 0.72;
    float bi = floor(nx * 32.0);
    float cell = fract(nx * 32.0);
    float u = (bi + 0.5) / 32.0;
    float amp = fft(clamp(0.02 + pow(u, 1.18) * 0.88, 0.02, 0.95));
    float baseY = 0.065;
    float barTop = baseY + 0.008 + pow(amp, 0.84) * 0.125;
    float colM = smoothstep(0.16, 0.30, cell) * smoothstep(0.84, 0.70, cell);
    float seg = 0.55 + 0.45 * smoothstep(0.18, 0.34, fract((suv.y - baseY) * 64.0));
    float inBar = smoothstep(baseY - 0.002, baseY + 0.002, suv.y) * smoothstep(barTop + 0.003, barTop - 0.002, suv.y) * colM;
    vec3 hudCol = mix(vec3(0.10, 0.96, 0.58), vec3(0.32, 0.92, 1.0), u);
    col += hudCol * inBar * seg * (0.62 + amp * 0.95);
  }
  if (uShowEqLine > 0.5) {
    float wx = clamp((suv.x - 0.12) / 0.76, 0.01, 0.99);
    float ly = 0.065 + wave(wx) * (0.030 + uEnergy * 0.024);
    col += vec3(0.28, 1.0, 0.74) * exp(-abs(suv.y - ly) * 210.0) * smoothstep(0.10, 0.16, suv.x) * smoothstep(0.90, 0.84, suv.x) * 0.85;
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  // 41. AREA 51 STEALTH HANGAR & LASER WIND TUNNEL 3D — True 3D Faceted Stealth Airframe, Sting Mount, Wet Epoxy & PIV Lasers
  stealthhangar3d: COMMON_HEADER + `
// True 3D Faceted Low-Observable Stealth Demonstrator Airframe + Wind-Tunnel Sting Mount
// Local coords: -Z = sharp faceted nose (-0.96) pointing into airflow, +Z = serrated trailing edge (+0.88), X = wingspan (±0.94)
vec2 mapStealthBay(vec3 p) {
  vec3 q = vec3(abs(p.x), p.y, p.z);

  // 1. Planar diamond-faceted Have-Blue / F-117 low-observable flying-delta hull
  // Upper faceted pyramid planes + flat bottom radar-deflecting belly
  float leadPlane = (-0.95 - p.z) * 0.78 + q.x * 0.84; // 65-deg sharp swept leading edge
  float trailPlane = (p.z - 0.78) - q.x * 0.32;        // serrated forward-angled trailing W-edge
  float belly = -(p.y + 0.028);
  // 3 distinct planar upper stealth facets meeting along sharp dorsal & wing chines
  float dorsalRoof = (p.y - 0.165) + abs(p.z + 0.14) * 0.13 + q.x * 0.24;
  float cheekFacet = (p.y - 0.185) + q.x * 0.42 + max(0.0, -p.z - 0.08) * 0.16;
  float wingFacet = (p.y - 0.068) + q.x * 0.095 + abs(p.z - 0.12) * 0.055;
  float hull = max(max(leadPlane, trailPlane), max(belly, min(max(dorsalRoof, cheekFacet), max(wingFacet, q.x - 0.22))));
  // Full outer wing panel extending out to x = ±0.92
  float outerWing = max(max(leadPlane, trailPlane), max(belly, max(p.y - (0.062 - q.x * 0.058), q.x - 0.92)));
  float stealth = min(hull, outerWing);

  // 2. Twin faceted V-tail stabilizers canted outward at aft deck
  vec3 vt = vec3(q.x - 0.15, p.y - 0.03, p.z - 0.56);
  vt.xy = rot2(-0.56) * vt.xy;
  float vH = clamp(vt.y / 0.26, 0.0, 1.0);
  float dVtail = max(max(abs(vt.y - 0.13) - 0.13, abs(vt.x) - (0.011 - vH * 0.005)), max(-vt.z - (0.14 - vH * 0.16), vt.z - (0.16 - vH * 0.05)));
  stealth = min(stealth, dVtail);

  // 3. Faceted gold-coated cockpit glass panes (matId = 1.0)
  float inCockpit = max(stealth - 0.002, max(abs(p.z + 0.26) - 0.18, max(q.x - 0.13, 0.075 - p.y)));

  // 4. Aerodynamic articulated wind-tunnel force-balance sting strut & floor pedestal (matId = 2.0)
  vec3 sp = p - vec3(0.0, -0.22, 0.24);
  sp.yz = rot2(0.28) * sp.yz;
  float sting = max(length(sp.xy * vec2(1.6, 1.0)) - 0.034, abs(sp.y) - 0.24);
  float basePod = max(length(p.xz - vec2(0.0, 0.31)) - 0.18, abs(p.y + 0.38) - 0.03);
  float mount = min(sting, basePod);

  vec2 res = vec2(stealth, 0.0);
  if (inCockpit < res.x + 0.003 && p.y > 0.075 && abs(p.z + 0.26) < 0.18 && q.x < 0.13) res = vec2(stealth, 1.0);
  if (mount < res.x) res = vec2(mount, 2.0);
  return res;
}
vec3 calcStealthNorm(vec3 p) {
  vec2 e = vec2(0.003, 0.0);
  return normalize(vec3(
    mapStealthBay(p + e.xyy).x - mapStealthBay(p - e.xyy).x,
    mapStealthBay(p + e.yxy).x - mapStealthBay(p - e.yxy).x,
    mapStealthBay(p + e.yyx).x - mapStealthBay(p - e.yyx).x
  ));
}

void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = fitUv(0.84);
  // Dramatic 3/4 wind-tunnel test-section camera orbiting the sting-mounted 3D stealth airframe
  float yaw = -0.62 + uCam.x * 0.58 + sin(uTime * 0.16) * 0.10;
  float pitch = 0.22 + uCam.y * 0.18;
  vec3 ro = vec3(sin(yaw) * 2.35, 0.36 + pitch * 0.85, cos(yaw) * 2.35);
  vec3 ta = vec3(0.0, -0.02, -0.04);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.54 * ww);

  // 1. Ribbed Steel Wind-Tunnel Test Bay & Upstream Honeycomb Intake Turbine
  vec3 col = mix(vec3(0.014, 0.024, 0.036), vec3(0.005, 0.008, 0.014), clamp(rd.y * 1.4 + 0.35, 0.0, 1.0));
  // Upstream wind-tunnel turbine disc at z = -4.2
  if (rd.z < -0.05) {
    float tTun = (-4.2 - ro.z) / rd.z;
    if (tTun > 0.0 && tTun < 18.0) {
      vec3 tp = ro + rd * tTun;
      float rT = length(tp.xy - vec2(0.0, 0.25));
      float blades = 0.5 + 0.5 * sin(atan(tp.y - 0.25, tp.x) * 16.0 - uFlow * 3.6);
      float shroud = smoothstep(1.95, 1.75, rT);
      float ring = exp(-abs(rT - 1.78) * 18.0) + exp(-abs(rT - 0.42) * 22.0);
      col += vec3(0.06, 0.32, 0.42) * shroud * (0.38 + 0.32 * blades + uBass * 0.35) * exp(-tTun * 0.14);
      col += vec3(0.22, 0.72, 0.88) * ring * 0.38 * exp(-tTun * 0.14);
    }
  }
  // Cylindrical hangar ribs & linear overhead cleanroom LED fixtures along tunnel ceiling
  float cylR = 2.45;
  float aCyl = dot(rd.xy, rd.xy);
  if (aCyl > 0.001) {
    vec2 ro2 = ro.xy - vec2(0.0, 0.22);
    float bCyl = dot(ro2, rd.xy);
    float cCyl = dot(ro2, ro2) - cylR * cylR;
    float disc = bCyl * bCyl - aCyl * cCyl;
    if (disc > 0.0) {
      float tWall = (-bCyl + sqrt(disc)) / aCyl;
      if (tWall > 0.0 && tWall < 16.0) {
        vec3 wp = ro + rd * tWall;
        if (wp.y > -0.38) {
          float rib = exp(-abs(fract(wp.z * 0.72) - 0.5) * 34.0);
          float led = exp(-abs(wp.x) * 3.6) * smoothstep(1.6, 2.3, wp.y) * smoothstep(0.08, 0.22, fract(wp.z * 0.72));
          float sideLed = exp(-abs(abs(wp.x) - 1.85) * 5.0) * smoothstep(0.4, 1.4, wp.y) * smoothstep(0.12, 0.25, fract(wp.z * 0.72));
          float fade = exp(-tWall * 0.16);
          col += vec3(0.08, 0.13, 0.18) * rib * 0.65 * fade;
          col += vec3(0.74, 0.96, 1.0) * (led * 0.95 + sideLed * 0.45) * (0.75 + uMid * 0.35) * fade;
        }
      }
    }
  }

  // 2. Wet Mirror-Epoxy Wind-Tunnel Floor (y = -0.40) with True 3D Airframe AO Shadow & PIV Laser Bounce
  float floorY = -0.40;
  float tFloor = rd.y < -0.002 ? (floorY - ro.y) / rd.y : 1e5;
  if (tFloor > 0.0 && tFloor < 16.0) {
    vec3 fp = ro + rd * tFloor;
    float tile = exp(-abs(fract(fp.x * 0.85) - 0.5) * 55.0) + exp(-abs(fract(fp.z * 0.85) - 0.5) * 55.0);
    float puddle = fbm(fp.xz * 2.2);
    vec3 fCol = vec3(0.010, 0.015, 0.022) * (0.75 + 0.35 * puddle) + vec3(0.03, 0.055, 0.075) * tile * 0.24;
    // Soft shadow directly under the 3D diamond wing planform
    float airShadow = smoothstep(0.06, 0.38, mapStealthBay(vec3(fp.x, 0.01, fp.z)).x);
    fCol *= 0.32 + 0.68 * airShadow;
    // Reflection of overhead cleanroom LED strip & green/cyan PIV laser sheets
    fCol += vec3(0.45, 0.82, 0.96) * exp(-abs(fp.x) * 2.1) * (0.16 + 0.18 * puddle) * exp(-tFloor * 0.14);
    float laserPool = exp(-abs(fp.x) * 2.8) * exp(-fp.z * fp.z * 0.45);
    fCol += vec3(0.06, 0.96, 0.78) * laserPool * (0.28 + uBass * 0.48) * (0.5 + 0.5 * airShadow);
    // Yellow/amber test-cell perimeter hazard line
    fCol += vec3(0.96, 0.64, 0.12) * exp(-abs(abs(fp.x) - 1.35) * 44.0) * exp(-tFloor * 0.15) * 0.52;
    col = mix(col, fCol, exp(-tFloor * 0.08));
  }

  // 3. Raymarch True 3D Faceted Stealth Airframe & Force-Balance Sting
  float t = 0.25;
  bool hit = false;
  float matId = 0.0;
  for (int i = 0; i < 54; i++) {
    vec3 hp = ro + rd * t;
    vec2 d = mapStealthBay(hp);
    if (d.x < 0.0028) { hit = true; matId = d.y; break; }
    if (t > 6.5 || t > tFloor) break;
    t += max(0.010, d.x * 0.80);
  }

  if (hit) {
    vec3 hp = ro + rd * t;
    vec3 n = calcStealthNorm(hp);
    vec3 keyL = normalize(vec3(-0.35, 0.88, -0.32));
    vec3 rimL = normalize(vec3(0.75, 0.35, -0.55));
    float ndl = max(dot(n, keyL), 0.0);
    float ndr = max(dot(n, rimL), 0.0);
    float ndv = max(dot(n, -rd), 0.0);
    float fres = pow(1.0 - ndv, 3.5);
    float spec = pow(max(dot(reflect(-keyL, n), -rd), 0.0), 42.0);

    if (matId > 1.5) {
      // Machined stainless/anodized wind-tunnel sting mount
      col = vec3(0.08, 0.10, 0.13) * (0.35 + ndl * 0.9) + vec3(0.65, 0.82, 0.95) * spec * 0.8;
    } else if (matId > 0.5) {
      // Gold-indium-coated faceted radar-reflective cockpit glass + sawtooth frame
      float sawFrame = smoothstep(0.012, 0.004, abs(hp.x)) + smoothstep(0.014, 0.005, abs(hp.z + 0.26));
      vec3 glass = mix(vec3(0.14, 0.11, 0.04), vec3(0.92, 0.68, 0.22), fres * 0.8 + 0.25) + vec3(0.85, 0.96, 1.0) * pow(max(dot(reflect(-keyL, n), -rd), 0.0), 96.0) * 1.6;
      col = mix(glass, vec3(0.04, 0.05, 0.065), clamp(sawFrame, 0.0, 1.0));
    } else {
      // Matte charcoal Iron-Ball RAM coating with crisp planar facet contrast & PIV laser intersection lines!
      float ramTex = 0.90 + 0.10 * fbm(hp.xz * 18.0);
      vec3 ram = vec3(0.032, 0.038, 0.048) * ramTex;
      vec3 shade = ram * (0.35 + ndl * 1.45 + ndr * 0.55) + vec3(0.42, 0.66, 0.84) * (spec * 0.45 + fres * 0.22);
      // 3 crisp PIV laser cross-section sheets projected directly across the 3D faceted hull at x = 0, ±0.36, ±0.68!
      float sheet0 = exp(-abs(hp.x) * 95.0);
      float sheet1 = exp(-abs(abs(hp.x) - 0.36) * 95.0);
      float sheet2 = exp(-abs(abs(hp.x) - 0.68) * 95.0);
      float f0 = fft(0.14), f1 = fft(0.44), f2 = fft(0.76);
      shade += vec3(0.08, 1.0, 0.78) * sheet0 * (0.85 + f0 * 1.35);
      shade += vec3(0.16, 0.86, 1.0) * sheet1 * (0.75 + f1 * 1.25);
      shade += vec3(0.36, 0.64, 1.0) * sheet2 * (0.65 + f2 * 1.15);
      col = shade;
    }
  }

  // 4. True 3D Volumetric PIV Laser-Sheet Streamlines Slicing Plane x = 0 & Wrapping Over the 3D Airframe!
  float maxT = min(hit ? t : 1e5, tFloor);
  if (abs(rd.x) > 0.004) {
    for (int s = -1; s <= 1; s++) {
      float xPlane = float(s) * 0.36;
      float tPlane = (xPlane - ro.x) / rd.x;
      if (tPlane > 0.15 && tPlane < maxT && tPlane < 6.0) {
        vec3 lp = ro + rd * tPlane;
        if (lp.y > floorY && lp.y < 0.72 && abs(lp.z) < 1.55) {
          // Streamlines deflect upward smoothly around the actual 3D airframe surface height at xPlane!
          float chord = exp(-pow((lp.z + 0.08) * 1.45, 2.0)) * (1.0 - abs(float(s)) * 0.28);
          float fBand = fft(clamp(0.15 + float(s + 1) * 0.28 + (lp.y + 0.2) * 0.4, 0.03, 0.94));
          float deflect = chord * (0.14 + fBand * 0.09) * exp(-max(0.0, lp.y - 0.04) * 3.8);
          float wake = smoothstep(0.35, 1.35, lp.z) * sin(lp.z * 16.0 - uFlow * 9.0 + float(s) * 1.7) * (0.012 + fBand * 0.032) * exp(-abs(lp.y - 0.08) * 4.5);
          float streamY = (lp.y - deflect - wake) * 18.0;
          float streamLine = pow(0.5 + 0.5 * cos(streamY * 6.28318), 10.0) * smoothstep(0.02, 0.08, lp.y - deflect + 0.16);
          float zEnv = smoothstep(1.55, 0.95, abs(lp.z)) * smoothstep(0.72, 0.42, lp.y);
          vec3 sCol = s == 0 ? vec3(0.08, 1.0, 0.80) : vec3(0.18, 0.78, 1.0);
          // Particle seed glints racing down the laser streamlines
          float seeds = smoothstep(0.72, 0.98, sin(lp.z * 28.0 - uFlow * 16.0 + floor(streamY) * 2.7));
          col += sCol * streamLine * zEnv * (0.24 + fBand * 0.75 + seeds * 0.45) * (s == 0 ? 1.0 : 0.62);
        }
      }
    }
  }

  // Floor telemetry waveform trace
  if (uShowEqLine > 0.5) {
    float wx = clamp((suv.x - 0.12) / 0.76, 0.01, 0.99);
    float ly = 0.09 + wave(wx) * (0.032 + uEnergy * 0.025);
    col += vec3(0.24, 0.98, 0.86) * exp(-abs(suv.y - ly) * 205.0) * smoothstep(0.10, 0.16, suv.x) * smoothstep(0.90, 0.84, suv.x) * 0.85;
  }

  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  tokyorain3d: COMMON_HEADER + `
void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float yaw = uCam.x * 0.28 + sin(uTime * 0.24) * 0.08;
  vec3 ro = vec3(yaw * 0.35, 0.54, uFlow * 2.35);
  vec3 rd = normalize(vec3(uv.x + yaw * 0.16, uv.y - uCam.y * 0.14 + 0.03, 1.18));

  // Rain-mist Kabukicho / Shinjuku night sky glowing with scattered city neon
  float skyY = clamp(rd.y * 2.2, 0.0, 1.0);
  vec3 skyCol = mix(vec3(0.085, 0.035, 0.125), vec3(0.008, 0.012, 0.030), skyY);
  skyCol += vec3(0.14, 0.58, 0.78) * exp(-length(vec2(rd.x, max(0.0, rd.y))) * 3.4) * (0.28 + uMid * 0.25);
  vec3 col = skyCol;

  // Wet Puddle-Rippled Tokyo Asphalt, Crosswalk Stripes, Traffic Ribbons & Raindrop Splash Rings
  if (rd.y < -0.003) {
    float tR = -ro.y / rd.y;
    if (tR > 0.0 && tR < 52.0) {
      vec3 hp = ro + rd * tR;
      float bend = sin(hp.z * 0.08) * 1.05;
      float rx = hp.x - bend;
      float fog = exp(-tR * 0.058) * smoothstep(0.003, 0.032, -rd.y);
      float wet = smoothstep(0.22, 0.76, fbm(vec2(rx * 2.4, hp.z * 0.75)));
      // Expanding raindrop ripple rings in street puddles
      vec2 pCell = floor(hp.xz * 3.2);
      vec2 pFrac = fract(hp.xz * 3.2) - 0.5;
      float pPh = fract(uTime * 1.6 + hash(pCell) * 6.3);
      float splash = exp(-abs(length(pFrac) - pPh * 0.42) * 55.0) * (1.0 - pPh) * wet;

      vec3 road = vec3(0.010, 0.014, 0.025) + vec3(0.020, 0.035, 0.058) * wet;
      // Shibuya-style white zebra crosswalk blocks periodically + center dashed line
      float isCross = step(0.86, fract(hp.z * 0.085));
      float zebra = isCross * step(0.35, fract(rx * 2.4)) * step(abs(rx), 0.95);
      float lane = (1.0 - isCross) * smoothstep(0.42, 0.52, fract(hp.z * 0.55)) * exp(-abs(rx) * 44.0);
      road += vec3(0.88, 0.93, 1.0) * (lane * 0.85 + zebra * 0.55);
      // Sidewalk curbs
      road += vec3(0.18, 0.22, 0.30) * exp(-abs(abs(rx) - 0.92) * 38.0) * 0.65;

      // Shimmering vertical neon signboard & crimson taillight reflections warped by puddle ripples
      float warp = sin(hp.z * 8.0 + rx * 14.0 + uTime * 3.5) * 0.04 * wet;
      float reflL = exp(-abs(rx + 0.62 + warp) * 3.0) * (0.35 + wet * 0.95);
      float reflR = exp(-abs(rx - 0.62 - warp) * 3.0) * (0.35 + wet * 0.95);
      float reflAmber = exp(-abs(rx + 0.32 - warp) * 4.2) * wet;
      road += vec3(0.12, 0.90, 1.0) * reflL * (0.72 + uMid * 0.85);
      road += vec3(1.0, 0.18, 0.58) * reflR * (0.72 + uBass * 0.85);
      road += vec3(1.0, 0.64, 0.16) * reflAmber * (0.45 + uHigh * 0.55);
      // Distant car crimson tail-lights & warm oncoming headlights
      road += vec3(1.0, 0.12, 0.22) * exp(-abs(abs(rx - 0.24) - 0.13) * 40.0) * exp(-abs(tR - 9.0) * 0.20) * (0.95 + uBass * 0.85);
      road += vec3(0.55, 0.86, 1.0) * splash * 0.55;
      col = mix(skyCol, road, fog);
    }
  }

  // Multi-Story Tokyo Tower Blocks, Recessed Windows & Cantilevered Vertical Neon Kanji Signboards
  for (int i = 0; i < 9; i++) {
    float fi = float(i);
    float pz = fract(ro.z * 0.095 + fi / 9.0);
    float dist = (1.0 - pz) * 9.8 + 0.42;
    vec2 bp = rd.xy * dist - vec2(sin((ro.z + dist) * 0.08) * 0.14, 0.0);
    float fade = exp(-dist * 0.20);
    float fv = fft(clamp(fi / 9.0, 0.04, 0.92));

    for (int s = -1; s <= 1; s += 2) {
      float fs = float(s);
      float wallX = fs * (0.96 + 0.16 * mod(fi, 2.0));
      float bx = (bp.x - wallX) * fs; // >= -0.24 inside building massing extending outward!
      float bTop = 0.78 + 0.24 * sin(fi * 2.3 + fs);
      if (bx > -0.20 && bp.y > -0.36 && bp.y < bTop) {
        // Architectural concrete floor spandrels & warm/cool lit interior office/izakaya windows
        float flr = fract(bp.y * 15.0);
        float bay = fract(bx * 16.0);
        float isWin = step(0.28, flr) * step(flr, 0.82) * step(0.22, bay) * step(bay, 0.82);
        float roomLit = step(0.38, hash(vec2(floor(bp.y * 15.0) + fi * 7.0, floor(bx * 16.0) + fs * 3.0)));
        vec3 winTint = mix(vec3(1.0, 0.76, 0.44), vec3(0.22, 0.86, 1.0), fract(fi * 0.37 + fs * 0.25));
        vec3 facade = vec3(0.014, 0.017, 0.028) * (0.8 + 0.4 * step(0.88, flr));
        facade += winTint * isWin * roomLit * (0.38 + fv * 0.75);
        // Inner vertical neon edge trim along building corner
        facade += (fs < 0.0 ? vec3(0.14, 0.90, 1.0) : vec3(1.0, 0.22, 0.58)) * exp(-abs(bx + 0.20) * 55.0) * 0.55;
        col = mix(col, facade, fade * 0.94);
      }

      // Projecting Vertical Illuminated Kanji Signboard Lightboxes hanging over street!
      float signInX = wallX - fs * 0.27;
      vec2 sp = vec2(bp.x - signInX, bp.y - (0.06 + 0.14 * mod(fi + fs + 2.0, 3.0)));
      float sH = 0.22 + 0.06 * mod(fi, 2.0);
      if (abs(sp.x) < 0.048 && abs(sp.y) < sH) {
        vec3 sCol = mod(fi + (s > 0 ? 1.0 : 0.0), 3.0) < 0.5
          ? vec3(0.12, 0.92, 1.0)
          : (mod(fi + (s > 0 ? 1.0 : 0.0), 3.0) < 1.5 ? vec3(1.0, 0.20, 0.58) : vec3(1.0, 0.68, 0.16));
        // Procedural stacked Japanese kanji glyph strokes inside glowing Acrylic lightbox
        vec2 gUv = vec2(sp.x / 0.048 * 0.5 + 0.5, (sp.y + sH) / (2.0 * sH) * 5.0);
        vec2 gCell = fract(gUv);
        float charSeed = hash(vec2(floor(gUv.y), fi * 3.0 + fs));
        float glyph = (step(0.22, gCell.x) * step(gCell.x, 0.78) * (step(abs(gCell.y - 0.28), 0.07) + step(abs(gCell.y - 0.68), 0.07))
                    + step(0.22, gCell.y) * step(gCell.y, 0.80) * step(abs(gCell.x - (0.35 + 0.3 * step(0.5, charSeed))), 0.08));
        glyph = clamp(glyph, 0.0, 1.0) * step(0.14, gCell.y) * step(gCell.y, 0.86);
        float border = smoothstep(0.042, 0.047, abs(sp.x)) + smoothstep(sH - 0.012, sH - 0.002, abs(sp.y));
        vec3 boxCol = mix(sCol * (0.85 + fv * 0.85), vec3(0.03, 0.02, 0.05), glyph * 0.78);
        boxCol = mix(boxCol, vec3(0.95, 0.98, 1.0), clamp(border, 0.0, 1.0) * 0.45);
        col = mix(col, boxCol, fade * 0.95);
      }
      // Ambient neon halo spilled around each signboard into the misty rain
      col += (fs < 0.0 ? vec3(0.12, 0.88, 1.0) : vec3(1.0, 0.20, 0.56)) * exp(-length(sp * vec2(3.5, 1.6)) * 4.5) * fade * (0.16 + fv * 0.24);
    }
  }

  // Dual-Layer Parallax Slanted Rain Streaks
  for (int rl = 0; rl < 2; rl++) {
    float fl = float(rl);
    vec2 rainUv = vec2(uv.x * (24.0 + fl * 18.0) + uv.y * 4.2 + fl * 7.3, uv.y * (8.5 + fl * 5.5) + uFlow * (4.4 + fl * 2.2));
    vec2 rCell = floor(rainUv);
    vec2 rf = fract(rainUv) - 0.5;
    float rRnd = hash(rCell + fl * 19.1);
    float streak = exp(-abs(rf.x) * (26.0 + fl * 10.0)) * smoothstep(0.48, 0.1, abs(rf.y)) * step(0.82 + fl * 0.04, rRnd);
    col += mix(vec3(0.42, 0.88, 1.0), vec3(1.0, 0.55, 0.82), fract(rRnd * 9.3)) * streak * (0.26 + uHigh * 0.42);
  }

  if (uShowEqLine > 0.5) {
    float wx = clamp((suv.x - 0.12) / 0.76, 0.01, 0.99);
    float ly = -0.38 + wave(wx) * (0.036 + uEnergy * 0.028);
    col += vec3(0.28, 0.92, 1.0) * exp(-abs(uv.y - ly) * 195.0) * smoothstep(0.10, 0.16, suv.x) * smoothstep(0.90, 0.84, suv.x) * 0.85;
  }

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

  // QUANTUM WAVEFUNCTION — 4K Cryogenic Paul Ion-Trap & 3D Spherical Harmonic Superposition
  quantum3d: COMMON_HEADER + `
float qTrapSDF(vec3 p) {
  // Precision machined gold-plated Paul ion-trap quadrupole ring & endcap electrodes
  float ringOuter = abs(length(vec2(length(p.xz) - 1.38, p.y)) - 0.052) - 0.018;
  float capTop = max(abs(p.y - 1.12) - 0.06, length(p.xz) - 0.36);
  float capBot = max(abs(p.y + 1.12) - 0.06, length(p.xz) - 0.36);
  // 4 radial titanium mounting struts
  vec3 q = p;
  q.xz = abs(q.xz);
  if (q.z > q.x) q.xz = q.zx;
  float strut = max(length(vec2(q.y, q.z)) - 0.028, max(1.36 - q.x, q.x - 2.4));
  return min(min(ringOuter, strut), min(capTop, capBot));
}

vec3 qTrapNorm(vec3 p) {
  vec2 e = vec2(0.0025, 0.0);
  return normalize(vec3(
    qTrapSDF(p + e.xyy) - qTrapSDF(p - e.xyy),
    qTrapSDF(p + e.yxy) - qTrapSDF(p - e.yxy),
    qTrapSDF(p + e.yyx) - qTrapSDF(p - e.yyx)
  ));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(0.0, 0.24, -3.25);
  vec3 rd = normalize(vec3(uv, 1.48));
  rd.yz *= rot2(-0.08 + uCam.y * 0.28);
  mat2 ry = rot2(uTime * 0.24 + uCam.x * 1.15);
  mat2 rx = rot2(uCam.y * 0.55 + sin(uTime * 0.28) * 0.14);

  // Cryogenic vacuum chamber background with subtle radial laboratory grid
  vec3 col = mix(vec3(0.008, 0.016, 0.032), vec3(0.002, 0.004, 0.010), length(uv) * 1.1);
  col += starField(uv * 1.4) * 0.22;

  // March precision metallic Paul ion-trap housing first for physical depth occlusion
  float tHit = 10.0;
  float t = 0.6;
  for (int i = 0; i < 40; i++) {
    vec3 p = ro + rd * t;
    p.xz *= ry;
    p.yz *= rx;
    float d = qTrapSDF(p);
    if (d < 0.002) { tHit = t; break; }
    t += d * 0.85;
    if (t > 6.5) break;
  }

  if (tHit < 9.5) {
    vec3 p = ro + rd * tHit;
    p.xz *= ry;
    p.yz *= rx;
    vec3 n = qTrapNorm(p);
    vec3 v = normalize(-rd);
    v.xz *= ry; v.yz *= rx;
    // Key light from glowing quantum core + cool laboratory rim
    vec3 lCore = normalize(-p);
    vec3 lLab = normalize(vec3(0.6, 0.9, -0.5));
    float diffCore = max(0.0, dot(n, lCore)) / (0.35 + dot(p, p) * 0.65);
    float diffLab = max(0.0, dot(n, lLab));
    float specCore = pow(max(0.0, dot(reflect(-lCore, n), v)), 42.0);
    float specLab = pow(max(0.0, dot(reflect(-lLab, n), v)), 64.0);
    float fres = pow(1.0 - max(0.0, dot(n, v)), 3.2);
    vec3 gold = vec3(0.86, 0.68, 0.34);
    vec3 metal = gold * (0.08 + diffLab * 0.42) + vec3(0.18, 0.95, 0.88) * diffCore * (0.55 + uEnergy * 0.8);
    metal += vec3(0.45, 1.0, 0.96) * specCore * 1.15 + vec3(1.0, 0.92, 0.72) * specLab * 0.85;
    metal += vec3(0.28, 0.56, 0.92) * fres * 0.45;
    col = metal;
  }

  // Volumetric 3D ray-integrated Hydrogenic Y(3,2) + Y(4,1) orbital probability cloud & nodal shells
  float tMax = min(tHit, 5.2);
  float dt = (tMax - 1.35) / 48.0;
  vec3 vol = vec3(0.0);
  if (dt > 0.005) {
    for (int i = 0; i < 48; i++) {
      float ti = 1.35 + (float(i) + 0.5) * dt;
      vec3 p = ro + rd * ti;
      p.xz *= ry;
      p.yz *= rx;
      float r = length(p) + 1e-4;
      if (r < 1.35) {
        float cosT = p.y / r;
        float sinT2 = max(0.0, 1.0 - cosT * cosT);
        float phi = atan(p.z, p.x + 1e-5);
        // Superposition of 3d_z2 + 3d_xy + 4f_xyz harmonics with quantum phase precession
        float y30 = (3.0 * cosT * cosT - 1.0) * 0.5;
        float y32 = sinT2 * cos(2.0 * phi + uTime * 1.25);
        float y41 = cosT * sqrt(sinT2) * sin(phi - uTime * 0.85);
        float psi = y30 * 0.62 + y32 * 0.54 + y41 * (0.28 + uMid * 0.35);
        float specBand = fft(clamp(r * 0.68, 0.03, 0.94));
        // Double radial Laguerre probability shells
        float rad1 = exp(-pow(r - (0.38 + uBass * 0.14), 2.0) * 18.0);
        float rad2 = exp(-pow(r - (0.78 + specBand * 0.22), 2.0) * 10.5) * 0.85;
        float psi2 = pow(abs(psi), 2.15) * (rad1 + rad2);
        // Sharp standing-wave quantum interference phase contours
        float phase = sin(r * 24.0 - uFlow * 2.8 + phi * 2.0);
        float contour = 0.55 + 0.45 * pow(0.5 + 0.5 * phase, 3.0);
        // Phase-mapped quantum palette (cyan-teal + phase, violet-indigo - phase, gold high-energy crest)
        vec3 cPos = vec3(0.06, 0.96, 0.84);
        vec3 cNeg = vec3(0.46, 0.34, 1.00);
        vec3 qCol = mix(cNeg, cPos, smoothstep(-0.25, 0.25, psi));
        qCol = mix(qCol, vec3(1.0, 0.84, 0.34), smoothstep(0.52, 0.95, specBand));
        vol += qCol * psi2 * contour * (0.14 + uEnergy * 0.24) * (dt * 12.0);
        // Glowing trapped atomic nucleus core + laser cooling cross-beams
        float nuc = exp(-r * 16.0);
        vol += vec3(1.0, 0.96, 0.86) * nuc * (0.18 + uBass * 0.25) * (dt * 8.0);
        float beamX = exp(-length(p.yz) * 46.0) * smoothstep(1.3, 0.1, abs(p.x));
        float beamY = exp(-length(p.xz) * 46.0) * smoothstep(1.1, 0.1, abs(p.y));
        vol += vec3(0.24, 0.78, 1.0) * (beamX + beamY) * 0.018 * (0.7 + uHigh * 0.9) * (dt * 10.0);
      }
      // 3D geodesic Bohr-Sommerfeld quantization rings embedded in true 3D space
      for (int k = 0; k < 3; k++) {
        vec3 rp = p;
        float ka = float(k) * 1.0472;
        rp.xy *= rot2(ka + 0.35);
        rp.yz *= rot2(0.55 - ka * 0.4 + uTime * 0.22);
        float dRing = length(vec2(length(rp.xz) - (0.62 + float(k) * 0.16 + uBass * 0.08), rp.y));
        vol += vec3(1.0, 0.82, 0.40) * exp(-dRing * 82.0) * (0.022 + uHigh * 0.036) * (dt * 12.0);
      }
    }
  }
  col += vol;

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

  // RELATIVISTIC ACCRETION QUASAR — True 3D Geodesic Ray-Bent Black Hole, Turbulent MHD Disk & Helical Blazar Jets
  accretion3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  vec3 ro = vec3(uCam.x * 1.15, 0.72 + uCam.y * 0.55, -3.55);
  vec3 rd = normalize(vec3(uv, 1.42));
  rd.yz *= rot2(-0.20 + uCam.y * 0.18);
  rd.xz *= rot2(-uCam.x * 0.24);

  vec3 pos = ro;
  vec3 vel = rd;
  float h2 = dot(cross(pos, vel), cross(pos, vel));
  vec3 accum = vec3(0.0);
  float trans = 1.0;
  bool captured = false;
  float minR = 10.0;
  float rs = 0.42;

  // True 3D general-relativistic null geodesic integration (46 steps)
  for (int i = 0; i < 46; i++) {
    float r = length(pos);
    minR = min(minR, r);
    if (r < rs) { captured = true; break; }
    if (r > 7.5 && dot(pos, vel) > 0.0) break;

    float dt = clamp(r * 0.11, 0.028, 0.24);
    // Schwarzschild geodesic acceleration a = -1.5 * rs * h^2 * pos / r^5
    vec3 acc = -1.5 * rs * h2 * pos / max(0.002, pow(r, 5.0));
    vec3 prevPos = pos;
    vel = normalize(vel + acc * dt);
    pos += vel * dt;

    // Exact equatorial plane crossing (y = 0) with volumetric disk slab
    float slab = exp(-abs(pos.y) * (16.0 - 4.0 * clamp(r * 0.4, 0.0, 1.0)));
    if (r > rs * 1.45 && r < 2.65 && slab > 0.015) {
      float theta = atan(pos.z, pos.x + 1e-5);
      float omega = 1.65 / pow(r, 1.15);
      float spiral = theta + uTime * omega + 3.2 / max(0.35, r);
      float f1 = fbm3(vec3(r * 4.5, cos(spiral) * 1.85, sin(spiral) * 1.85));
      float f2 = fbm3(vec3(r * 10.5 - uTime * 0.8, cos(spiral * 2.0) * 2.4, sin(spiral * 2.0) * 2.4));
      float filaments = clamp(f1 * 0.62 + f2 * 0.55, 0.0, 1.2);
      float sp = fft(clamp((r - 0.60) / 1.95, 0.02, 0.94));
      // Relativistic Doppler beaming: tangential velocity v_phi points along (-z, 0, x)/r
      vec3 tanDir = normalize(vec3(-pos.z, 0.0, pos.x + 1e-5));
      float doppler = clamp(1.0 + dot(tanDir, vel) * 0.68, 0.22, 1.95);
      float radialEnv = smoothstep(rs * 1.45, rs * 1.95, r) * smoothstep(2.65, 0.82, r);
      // Blackbody plasma thermal gradient shifted by Doppler factor
      vec3 cCool = vec3(0.88, 0.18, 0.04);
      vec3 cMid = vec3(1.00, 0.64, 0.22);
      vec3 cHot = vec3(0.76, 0.92, 1.00);
      vec3 diskCol = mix(cCool, cMid, clamp(filaments * 0.95 + sp * 0.35, 0.0, 1.0));
      diskCol = mix(diskCol, cHot, smoothstep(1.05, 1.75, doppler) * 0.82);
      float density = slab * radialEnv * (0.24 + filaments * 0.95 + sp * 0.85 + uBass * 0.35) * dt * 2.4;
      accum += diskCol * density * pow(doppler, 1.45) * trans;
      trans *= exp(-density * 0.58);
    }

    // Helical magnetic polar synchrotron jets along +/- Y axis
    float rCyl = length(pos.xz);
    float yAbs = abs(pos.y);
    float jetRadius = 0.09 + yAbs * 0.14;
    if (yAbs > 0.32 && rCyl < jetRadius * 2.6) {
      float jAng = atan(pos.z, pos.x + 1e-5);
      float helix = pow(0.5 + 0.5 * sin(jAng * 2.0 + yAbs * 7.5 - uTime * 4.8), 2.5);
      float core = exp(-pow(rCyl / jetRadius, 2.0) * 2.6) * exp(-yAbs * 0.52);
      vec3 jetC = mix(vec3(0.18, 0.52, 1.0), vec3(0.76, 0.94, 1.0), helix);
      accum += jetC * core * (0.45 + 0.85 * helix) * (0.32 + uHigh * 0.85) * dt * 1.65 * trans;
    }
  }

  // Gravitationally lensed cosmic starfield & faint nebula behind the curved ray exit direction
  vec3 bg = vec3(0.0);
  if (!captured) {
    vec2 skyUv = vec2(atan(vel.x, vel.z), asin(clamp(vel.y, -1.0, 1.0)));
    float neb = fbm(skyUv * 2.8 + vec2(0.5, 1.2));
    bg = vec3(0.002, 0.003, 0.010)
       + mix(vec3(0.03, 0.05, 0.14), vec3(0.16, 0.05, 0.08), neb) * pow(neb, 2.4) * 0.55
       + starField(skyUv * 1.65) * 0.92;
  }
  vec3 col = bg * trans + accum;

  // Razor-sharp gravitationally-lensed photon sphere ring (critical impact parameter r_ph = 1.5 * rs)
  float photonRing = exp(-abs(minR - rs * 1.48) * 34.0) * (captured ? 0.35 : 1.0);
  col += vec3(1.0, 0.90, 0.68) * photonRing * (0.95 + uBass * 0.95);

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
vec2 mapSatellite(vec3 q) {
  // 1. Octagonal gold-Kapton MLI spacecraft bus + aft reaction thruster ring (partId = 1.0)
  float octXY = max(max(abs(q.x), abs(q.y)), (abs(q.x) + abs(q.y)) * 0.7071) - 0.185;
  float dBus = max(octXY, abs(q.z) - 0.21) - 0.010;
  float dCollar = max(length(q.xy) - 0.12, abs(q.z - 0.23) - 0.035);
  dBus = min(dBus, dCollar);

  // 2. Twin articulated 3-panel Gallium-Arsenide sapphire solar wings (partId = 2.0)
  vec3 wp = q;
  wp.yz = rot2(0.28) * wp.yz; // canted toward orbital sun
  float ax = abs(wp.x);
  vec3 sq = vec3(ax - 0.70, wp.y, wp.z);
  vec3 sb = abs(sq) - vec3(0.44, 0.145, 0.008);
  float dWing = length(max(sb, 0.0)) + min(max(sb.x, max(sb.y, sb.z)), 0.0);
  // Crisp hinge gaps between the 3 solar sub-panels
  float hingeGap = min(abs(ax - 0.55), abs(ax - 0.85));
  dWing = max(dWing, 0.009 - hingeGap);

  // 3. Parabolic Ku-band high-gain dish, tripod feedhorn & deployment yokes (partId = 3.0)
  float rDish = length(q.xy);
  float paraboloid = abs(q.z + 0.235 + rDish * rDish * 1.45) - 0.009;
  float dDish = max(paraboloid, rDish - 0.175);
  // Central LNB feedhorn + 3 thin support struts + yoke boom
  float dFeed = max(length(q.xy) - 0.022, abs(q.z + 0.33) - 0.026);
  float dBoom = max(length(q.xy) - 0.014, abs(q.z + 0.28) - 0.05);
  float dYoke = max(abs(ax - 0.23) - 0.05, max(abs(wp.y) - 0.016, abs(wp.z) - 0.012));
  // Nadir laser comms turret on bottom (-Y) of bus
  float dNadir = max(length(q.xz) - 0.048, abs(q.y + 0.22) - 0.038);
  float dHardware = min(min(dDish, min(dFeed, dBoom)), min(dYoke, dNadir));

  vec2 res = vec2(dBus, 1.0);
  if (dWing < res.x) res = vec2(dWing, 2.0);
  if (dHardware < res.x) res = vec2(dHardware, 3.0);
  return res;
}

vec3 calcSatNorm(vec3 q) {
  vec2 e = vec2(0.0025, 0.0);
  return normalize(vec3(
    mapSatellite(q + e.xyy).x - mapSatellite(q - e.xyy).x,
    mapSatellite(q + e.yxy).x - mapSatellite(q - e.yxy).x,
    mapSatellite(q + e.yyx).x - mapSatellite(q - e.yyx).x
  ));
}

void main() {
  vec2 uv = fitUv(0.84);
  vec2 p = uv + vec2(uCam.x * 0.16, -uCam.y * 0.12);
  vec3 sunDir = normalize(vec3(0.68, 0.48, -0.55));

  // 1. Deep Orbital Starfield & 3D Ray-Intersected Curved Earth Limb Below
  vec3 col = vec3(0.002, 0.005, 0.015) + starField(p * 1.55) * 0.92;
  vec3 eRo = vec3(0.0, 0.0, -2.55);
  vec3 eRd = normalize(vec3(p, 1.55));
  vec3 eCen = vec3(0.0, -2.42, 0.95);
  float eRad = 1.98;
  vec3 oc = eRo - eCen;
  float bE = dot(oc, eRd);
  float cE = dot(oc, oc) - eRad * eRad;
  float discE = bE * bE - cE;
  if (discE > 0.0) {
    float tE = -bE - sqrt(discE);
    if (tE > 0.0) {
      vec3 ep = eRo + eRd * tE;
      vec3 en = normalize(ep - eCen);
      float day = smoothstep(-0.18, 0.28, dot(en, sunDir));
      float lon = atan(en.x, en.z) + uTime * 0.014;
      float cont = fbm(vec2(lon * 5.5, en.y * 6.5));
      float clouds = smoothstep(0.46, 0.80, fbm(vec2(lon * 10.0 + uTime * 0.012, en.y * 12.0 + cont)));
      vec3 daySurf = mix(vec3(0.015, 0.075, 0.22), vec3(0.10, 0.18, 0.12), smoothstep(0.50, 0.58, cont));
      daySurf = mix(daySurf, vec3(0.92, 0.96, 1.0), clouds * 0.85);
      float cities = smoothstep(0.51, 0.60, cont) * (1.0 - clouds * 0.7) * smoothstep(0.74, 0.95, hash(floor(vec2(lon * 150.0, en.y * 150.0))));
      vec3 nightSurf = vec3(0.005, 0.014, 0.036) + vec3(1.0, 0.74, 0.32) * cities * (0.95 + uMid * 0.65);
      float rim = pow(1.0 - max(dot(en, -eRd), 0.0), 3.4);
      col = mix(nightSurf, daySurf * (0.16 + max(dot(en, sunDir), 0.0) * 1.25), day) + vec3(0.20, 0.68, 1.0) * rim * (0.45 + day * 1.1);
    }
  } else {
    float miss = sqrt(max(0.0, -discE));
    col += vec3(0.18, 0.66, 1.0) * exp(-miss * 9.5) * (0.82 + uBass * 0.42);
  }

  // 2. Volumetric Ku-Band / Optical Telemetry Downlink Laser Fan Pulsed by Spectrum
  if (uv.y < 0.06 && uv.y > -0.48) {
    float dy = 0.06 - uv.y;
    float cone = exp(-abs(uv.x) / max(0.018, dy * 0.34) * 1.55) * smoothstep(0.0, 0.04, dy);
    float spD = fft(clamp(dy * 1.9, 0.02, 0.92));
    float packet = smoothstep(0.35, 0.96, sin(uv.y * 52.0 + uTime * 9.5));
    float scanBeam = exp(-abs(uv.x - sin(uTime * 2.2) * dy * 0.24) * 48.0) * smoothstep(0.45, 0.02, dy);
    col += vec3(0.20, 0.92, 1.0) * (cone * (0.14 + packet * spD * 0.85) + scanBeam * (0.35 + uHigh * 0.65));
  }

  // 3. Raymarch True 3D LEO Communications Satellite with Crinkled Gold Kapton MLI & GaAs Solar PBR
  vec3 ro = vec3(0.0, 0.06, -2.45);
  vec3 rd = normalize(vec3(uv - vec2(0.0, 0.08), 1.62));
  float yaw = uTime * 0.24 + uCam.x * 0.85;
  float pitch = -0.24 + uCam.y * 0.50;
  mat2 ry = rot2(yaw);
  mat2 rx = rot2(pitch);
  mat2 ryInv = rot2(-yaw);
  mat2 rxInv = rot2(-pitch);

  float tS = 1.1;
  bool hit = false;
  float partId = 0.0;
  vec3 hpLocal = vec3(0.0);
  for (int i = 0; i < 52; i++) {
    vec3 q = ro + rd * tS;
    q.xz *= ry;
    q.yz *= rx;
    vec2 d = mapSatellite(q);
    if (d.x < 0.0025) {
      hit = true;
      partId = d.y;
      hpLocal = q;
      break;
    }
    if (tS > 4.2) break;
    tS += max(d.x * 0.80, 0.010);
  }

  if (hit) {
    vec3 nLocal = calcSatNorm(hpLocal);
    // Transform local normal back to world space to match orbital sun & Earthshine
    vec3 n = nLocal;
    n.yz *= rxInv;
    n.xz *= ryInv;
    n = normalize(n);

    float earthFill = clamp(-n.y * 0.5 + 0.5, 0.0, 1.0);
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.4);

    if (partId < 1.5) {
      // Crinkled Multi-Layer Gold Kapton MLI Thermal Foil Blanket
      float cr1 = fbm(hpLocal.xy * 34.0 + hpLocal.z * 28.0);
      float cr2 = fbm(hpLocal.yz * 38.0 - hpLocal.x * 24.0);
      vec3 foilPerturb = vec3(cr1 - 0.5, cr2 - 0.5, (cr1 - cr2) * 0.7) * 0.58;
      vec3 nFoil = normalize(n + foilPerturb);
      float ndl = max(dot(nFoil, sunDir), 0.0);
      float spec = pow(max(dot(reflect(-sunDir, nFoil), -rd), 0.0), 28.0);
      float hotGlint = pow(max(dot(reflect(-sunDir, nFoil), -rd), 0.0), 96.0);
      vec3 kaptonBase = mix(vec3(0.42, 0.20, 0.03), vec3(0.98, 0.74, 0.18), 0.35 + 0.65 * cr1);
      vec3 lit = kaptonBase * (0.14 + ndl * 1.25)
               + vec3(0.16, 0.45, 0.88) * earthFill * 0.26
               + vec3(1.0, 0.84, 0.36) * spec * 1.35
               + vec3(1.0, 0.97, 0.86) * hotGlint * 1.85;
      col = lit;
    } else if (partId < 2.5) {
      // Sapphire Gallium-Arsenide Photovoltaic Cells with Silver Busbars & Glass Specular
      vec3 wp = hpLocal;
      wp.yz = rot2(0.28) * wp.yz;
      float cellX = fract(wp.x * 16.0);
      float cellY = fract(wp.y * 14.0);
      float cellMask = smoothstep(0.05, 0.10, cellX) * smoothstep(0.95, 0.90, cellX)
                     * smoothstep(0.06, 0.12, cellY) * smoothstep(0.94, 0.88, cellY);
      float microTrace = step(0.86, fract(wp.x * 64.0)) * cellMask;
      float ndl = max(dot(n, sunDir), 0.0);
      float spec = pow(max(dot(reflect(-sunDir, n), -rd), 0.0), 54.0);
      vec3 wafer = mix(vec3(0.55, 0.62, 0.72), vec3(0.03, 0.16, 0.48), cellMask);
      wafer = mix(wafer, vec3(0.75, 0.80, 0.88), microTrace * 0.45);
      // Thin-film iridescent blue-violet anti-reflective solar cell sheen
      vec3 arCoat = mix(vec3(0.08, 0.48, 0.96), vec3(0.45, 0.22, 0.92), fres);
      col = wafer * (0.20 + ndl * 1.15) + arCoat * (0.22 + fres * 0.65) + vec3(0.20, 0.55, 0.95) * earthFill * 0.25 + vec3(1.0, 0.96, 0.88) * spec * 1.45;
    } else {
      // White Aerospace Ceramic Ku-Band Parabolic Dish, Titanium Struts & Pulsing Feedhorn Beacon
      float ndl = max(dot(n, sunDir), 0.0);
      float spec = pow(max(dot(reflect(-sunDir, n), -rd), 0.0), 36.0);
      float ribs = 0.90 + 0.10 * cos(atan(hpLocal.y, hpLocal.x) * 12.0);
      vec3 hwCol = vec3(0.72, 0.76, 0.82) * ribs * (0.18 + ndl * 1.15)
                 + vec3(0.14, 0.42, 0.82) * earthFill * 0.28
                 + vec3(1.0, 0.96, 0.90) * spec * 0.85;
      // Active cyan transceiver beacon at feedhorn focal point & nadir laser pod
      float beacon = exp(-length(hpLocal - vec3(0.0, 0.0, -0.34)) * 38.0) + exp(-length(hpLocal - vec3(0.0, -0.24, 0.0)) * 34.0);
      hwCol += vec3(0.22, 0.96, 1.0) * beacon * (0.85 + uHigh * 1.15);
      col = hwCol;
    }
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

  // GARGANTUA EVENT HORIZON — 4K True 3D Geodesic Curved-Spacetime Black Hole (Interstellar DNGR Physics)
  gargantua3d: COMMON_HEADER + `
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  // Subtle cinematic Dutch camera roll & low grazing inclination angle
  uv = rot2(-0.09 + uCam.x * 0.08) * uv;
  vec3 ro = vec3(uCam.x * 0.85, 0.34 + uCam.y * 0.42, -4.15);
  vec3 rd = normalize(vec3(uv, 1.56));
  rd.yz *= rot2(-0.082 + uCam.y * 0.12);
  rd.xz *= rot2(-uCam.x * 0.18);

  vec3 pos = ro;
  vec3 vel = rd;
  float h2 = dot(cross(pos, vel), cross(pos, vel));
  vec3 accum = vec3(0.0);
  float trans = 1.0;
  bool captured = false;
  float minR = 10.0;
  float rs = 0.52;

  // 52-step curved-spacetime null geodesic marcher — naturally creates upper & lower Einstein-lensed disk arches!
  for (int i = 0; i < 52; i++) {
    float r = length(pos);
    minR = min(minR, r);
    if (r < rs) { captured = true; break; }
    if (r > 9.0 && dot(pos, vel) > 0.0) break;

    float dt = clamp(r * 0.095, 0.024, 0.25);
    vec3 acc = -1.5 * rs * h2 * pos / max(0.002, pow(r, 5.0));
    vec3 prevPos = pos;
    vel = normalize(vel + acc * dt);
    pos += vel * dt;

    // Exact thin-disk plane crossing interpolation (zero banding, razor-sharp 4K spiral rings!)
    if ((prevPos.y > 0.0 && pos.y <= 0.0) || (prevPos.y < 0.0 && pos.y >= 0.0)) {
      float frac = abs(prevPos.y) / max(1e-5, abs(prevPos.y - pos.y));
      vec3 hit = mix(prevPos, pos, frac);
      float rD = length(hit.xz);
      if (rD > rs * 1.48 && rD < 3.45) {
        float ang = atan(hit.z, hit.x + 1e-5);
        float kepler = ang + uTime * (1.55 / pow(rD, 0.92)) + 5.2 / max(0.45, rD);
        float f1 = fbm(vec2(rD * 7.5, kepler * 1.6));
        float f2 = fbm(vec2(rD * 19.0 - uTime * 0.7, kepler * 3.2));
        float shear = 0.62 + 0.38 * sin(rD * 44.0 - uTime * 2.2 + f1 * 4.5);
        float streaks = clamp(f1 * 0.58 + f2 * 0.52, 0.0, 1.15) * shear;
        float sp = fft(clamp((rD - rs * 1.5) / 2.5, 0.02, 0.94));
        float radialEnv = smoothstep(rs * 1.48, rs * 1.72, rD) * exp(-max(0.0, rD - rs * 1.85) * 0.92);
        // Authentic Gargantua warm amber-white blackbody + mild relativistic Doppler asymmetry
        vec3 tanDir = normalize(vec3(-hit.z, 0.0, hit.x + 1e-5));
        float doppler = clamp(1.0 + dot(tanDir, vel) * 0.52, 0.38, 1.65);
        vec3 cOuter = vec3(0.95, 0.34, 0.06);
        vec3 cMid = vec3(1.00, 0.76, 0.38);
        vec3 cInner = vec3(1.00, 0.97, 0.90);
        vec3 plasma = mix(cOuter, cMid, clamp(streaks * 1.25 + radialEnv * 0.45, 0.0, 1.0));
        plasma = mix(plasma, cInner, smoothstep(0.55, 1.25, streaks + sp * 0.55) * smoothstep(2.6, 0.85, rD));
        plasma = mix(plasma, vec3(0.84, 0.93, 1.0), smoothstep(1.22, 1.62, doppler) * 0.38);
        float bright = radialEnv * (0.52 + streaks * 1.35 + sp * 0.95 + uBass * 0.32) * pow(doppler, 1.25);
        accum += plasma * bright * trans;
        trans *= exp(-radialEnv * (0.42 + streaks * 0.48));
      }
    }
    // Subtle hot optically-thin coronal plasma halo hugging the equatorial sheet
    if (r > rs * 1.42 && r < 2.8 && abs(pos.y) < 0.24) {
      float halo = exp(-abs(pos.y) * 18.0) * smoothstep(rs * 1.42, rs * 1.75, r) * exp(-max(0.0, r - 1.0) * 1.15);
      accum += vec3(1.0, 0.62, 0.22) * halo * (0.14 + uEnergy * 0.22) * dt * trans;
    }
  }

  // Gravitationally lensed deep-space background stars & faint cosmic dust
  vec3 bg = vec3(0.0);
  if (!captured) {
    vec2 skyUv = vec2(atan(vel.x, vel.z), asin(clamp(vel.y, -1.0, 1.0)));
    bg = vec3(0.001, 0.002, 0.005)
       + starField(skyUv * 1.9) * 0.88
       + starField(skyUv * 3.8 + vec2(2.3, 1.4)) * 0.35;
  }
  vec3 col = bg * trans + accum;

  // Blazing razor-thin photon sphere ring & secondary sub-ring at the shadow rim
  float pRing1 = exp(-abs(minR - rs * 1.48) * 58.0) * (captured ? 0.18 : 1.0);
  float pRing2 = exp(-abs(minR - rs * 1.56) * 18.0) * (captured ? 0.12 : 0.45);
  col += vec3(1.0, 0.94, 0.80) * pRing1 * (1.35 + uBass * 0.85) + vec3(1.0, 0.68, 0.28) * pRing2 * 0.45;

  vec3 outCol = acesToneMap(col * 1.06);
  outCol += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(outCol, 1.0);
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

  // 15. NASA T-38 TALON · FREEDOM 250 — True 3D Raymarched Supersonic Jet, Tandem Glass Canopy & Twin J85 Shock Diamonds
  t38freedom3d: COMMON_HEADER + `
float t38Smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
// Local 3D coords: +Z = needle radome nose (+1.16), -Z = twin J85 nozzles (-0.96), X = wingspan (±0.60), Y = up
vec2 mapT38(vec3 p) {
  vec3 q = vec3(abs(p.x), p.y, p.z);
  float zN = clamp((p.z + 0.96) / 2.12, 0.0, 1.0);

  // 1. Area-ruled "Coke-bottle" supersonic needle fuselage
  float noseCone = pow(smoothstep(1.01, 0.54, zN), 0.78);
  float cokeWaist = 1.0 - 0.18 * exp(-pow((p.z + 0.08) * 2.6, 2.0));
  float rW = (0.006 + 0.096 * noseCone) * cokeWaist * smoothstep(-1.02, -0.82, p.z) + 0.012 * step(p.z, 0.95);
  float rH = (0.006 + 0.088 * noseCone) * smoothstep(-1.02, -0.80, p.z) + 0.010 * step(p.z, 0.95);
  float noseDroop = -0.018 * pow(max(0.0, p.z - 0.35), 1.6);
  float dFuse = max((length(vec2(q.x / max(0.008, rW), (p.y - noseDroop) / max(0.008, rH))) - 1.0) * min(rW, rH), abs(p.z - 0.10) - 1.06);

  // Twin side D-intakes & twin J85 aft engine nacelles
  vec3 ip = vec3(q.x - 0.078, p.y + 0.004, p.z + 0.22);
  float dIntake = max(length(ip.xy * vec2(1.1, 1.25)) - 0.052, abs(ip.z) - 0.68);
  float body = t38Smin(dFuse, dIntake, 0.028);

  // 2. Thin supersonic low-aspect trapezoidal main wings (z: -0.44 .. +0.10, x: 0.08 .. 0.58)
  float wx = max(0.0, q.x - 0.08);
  float zLead = 0.08 - wx * 0.62;
  float zTrail = -0.42 + wx * 0.14;
  float wTh = max(0.004, 0.015 * (1.0 - wx / 0.54));
  float dWing = max(max(p.z - zLead, zTrail - p.z), max(q.x - 0.58, abs(p.y + 0.016 + wx * 0.015) - wTh));
  body = t38Smin(body, dWing, 0.016);

  // 3. Anhedral all-moving horizontal tailplanes (z: -0.94 .. -0.62, x: 0.06 .. 0.31)
  float tx = max(0.0, q.x - 0.05);
  float tLead = -0.60 - tx * 0.78;
  float tTrail = -0.93 + tx * 0.18;
  float dHstab = max(max(p.z - tLead, tTrail - p.z), max(q.x - 0.31, abs(p.y + 0.014 + tx * 0.08) - 0.006));
  body = min(body, dHstab);

  // 4. Tall swept single vertical stabilizer (z: -0.94 .. -0.34, y: 0.04 .. 0.37)
  float vh = clamp((p.y - 0.04) / 0.33, 0.0, 1.0);
  float vLead = -0.34 - vh * 0.44;
  float vTrail = -0.92 - vh * 0.04;
  float dVfin = max(max(p.z - vLead, vTrail - p.z), max(abs(p.y - 0.205) - 0.165, q.x - (0.014 - vh * 0.007)));
  body = t38Smin(body, dVfin, 0.018);

  // 5. Tandem dual-cockpit glass bubble canopy (matId = 1.0)
  vec3 cp = vec3(q.x * 1.65, (p.y - 0.056) * 1.55, (p.z - 0.28) * 0.34);
  float dCan = max(length(cp) - 0.118, 0.032 - p.y);

  // 6. Twin side-by-side J85 titanium afterburner nozzle rings (matId = 2.0)
  float dNoz = max(abs(length(vec2(q.x - 0.046, p.y + 0.004)) - 0.034) - 0.007, abs(p.z + 0.94) - 0.05);

  vec2 res = vec2(body, 0.0);
  if (dCan < res.x) res = vec2(dCan, 1.0);
  if (dNoz < res.x) res = vec2(dNoz, 2.0);
  return res;
}
vec3 calcT38Norm(vec3 p) {
  vec2 e = vec2(0.0035, 0.0);
  return normalize(vec3(
    mapT38(p + e.xyy).x - mapT38(p - e.xyy).x,
    mapT38(p + e.yxy).x - mapT38(p - e.yxy).x,
    mapT38(p + e.yyx).x - mapT38(p - e.yyx).x
  ));
}

void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = fitUv(0.84);
  float t = uTime;

  // Dynamic 3/4 aerial wingman camera orbiting the climbing supersonic T-38N Talon
  float yaw = -0.96 + uCam.x * 0.55 + sin(t * 0.22) * 0.12;
  float pitch = 0.14 + uCam.y * 0.20 + cos(t * 0.28) * 0.03;
  float bank = 0.18 + sin(t * 0.36) * 0.06;
  vec3 ro = vec3(sin(yaw) * 2.05, 0.26 + pitch * 0.85, cos(yaw) * 2.05);
  vec3 ta = vec3(0.0, 0.03, 0.04);
  vec3 ww = normalize(ta - ro);
  vec3 upV = normalize(vec3(sin(bank) * 0.45, cos(bank), -sin(bank) * 0.35));
  vec3 uu = normalize(cross(ww, upV));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.56 * ww);

  // 1. 50,000 ft Crisp Stratospheric Sky, Curved Earth Limb & High-Altitude Cumulus Sea
  vec3 sunDir = normalize(vec3(-0.48, 0.72, 0.50));
  float sy = clamp(rd.y * 1.45 + 0.22, 0.0, 1.0);
  vec3 col = mix(vec3(0.32, 0.64, 0.96), vec3(0.012, 0.055, 0.20), pow(sy, 0.70));
  col += starField(rd.xy * 1.7) * smoothstep(0.45, 0.95, sy) * 0.55;
  float limb = exp(-abs(rd.y + 0.13 + rd.x * rd.x * 0.07) * 22.0);
  col += vec3(0.74, 0.91, 1.0) * limb * 0.76;
  col += vec3(1.0, 0.96, 0.86) * pow(max(dot(rd, sunDir), 0.0), 42.0) * 0.50;

  if (rd.y < -0.11) {
    float tCl = (-0.90 - ro.y) / min(-0.02, rd.y);
    vec3 cp = ro + rd * min(tCl, 45.0);
    vec2 clUv = cp.xz * 0.15 + vec2(0.0, -uFlow * 1.9);
    float cl = fbm(clUv) * 0.68 + fbm(clUv * 2.5) * 0.32;
    vec3 cloudCol = mix(vec3(0.16, 0.34, 0.62), vec3(0.95, 0.98, 1.0), smoothstep(0.34, 0.78, cl));
    col = mix(col, cloudCol, smoothstep(-0.11, -0.24, rd.y) * exp(-tCl * 0.02));
  }

  // 2. Raymarch True 3D T-38N Talon SDF
  float rt = 0.25;
  bool hit = false;
  float matId = 0.0;
  for (int i = 0; i < 54; i++) {
    vec3 hp = ro + rd * rt;
    vec2 d = mapT38(hp);
    if (d.x < 0.0028) { hit = true; matId = d.y; break; }
    if (rt > 5.2) break;
    rt += max(0.010, d.x * 0.82);
  }

  if (hit) {
    vec3 hp = ro + rd * rt;
    vec3 n = calcT38Norm(hp);
    float ndl = max(dot(n, sunDir), 0.0);
    float ndv = max(dot(n, -rd), 0.0);
    float fres = pow(1.0 - ndv, 3.8);
    vec3 hVec = normalize(sunDir - rd);
    float spec = pow(max(dot(n, hVec), 0.0), 72.0);

    if (matId > 1.5) {
      // Heat-blued titanium J85 nozzle rings + incandescent afterburner core
      vec3 noz = vec3(0.08, 0.09, 0.12) * (0.35 + ndl) + vec3(0.65, 0.78, 0.95) * spec;
      noz += vec3(1.0, 0.58, 0.18) * smoothstep(-0.92, -0.98, hp.z) * (1.1 + uBass * 1.3);
      col = noz;
    } else if (matId > 0.5) {
      // Tandem dual-cockpit optical glass canopy + central structural arch frame
      float bowFrame = smoothstep(0.018, 0.006, abs(hp.z - 0.28)) + smoothstep(0.016, 0.005, abs(hp.z - 0.56));
      vec3 refl = reflect(rd, n);
      vec3 skyRef = mix(vec3(0.10, 0.30, 0.65), vec3(0.92, 0.97, 1.0), clamp(refl.y * 0.5 + 0.5, 0.0, 1.0));
      // Subtle tandem pilot white flight-helmet glints inside cockpit
      float helmets = exp(-length(hp - vec3(0.0, 0.082, 0.43)) * 28.0) + exp(-length(hp - vec3(0.0, 0.086, 0.13)) * 28.0);
      vec3 glass = mix(vec3(0.04, 0.08, 0.15) + vec3(0.75) * helmets * 0.45, skyRef, 0.42 + fres * 0.52);
      glass += vec3(1.0, 0.98, 0.92) * pow(max(dot(n, hVec), 0.0), 120.0) * 1.9;
      col = mix(glass, vec3(0.88, 0.91, 0.96) * (0.4 + ndl * 0.8), clamp(bowFrame, 0.0, 1.0));
    } else {
      // Authentic "Freedom 250" Glossy Aerospace Livery:
      // Brilliant gloss white forward fuselage & wings -> deep midnight-navy aft sweep & vertical tail + crimson cheatline!
      float aftLine = hp.z + hp.y * 0.65 + 0.14;
      float navyMask = smoothstep(0.02, -0.02, aftLine);
      float redCheat = exp(-abs(hp.y - (0.004 - max(0.0, hp.z - 0.35) * 0.022)) * 88.0) * smoothstep(-0.88, -0.78, hp.z);
      float wingTipRed = smoothstep(0.51, 0.54, abs(hp.x));
      vec3 albedo = mix(vec3(0.93, 0.95, 0.99), vec3(0.035, 0.095, 0.28), navyMask);
      albedo = mix(albedo, vec3(0.86, 0.10, 0.16), clamp(max(redCheat * 1.15, wingTipRed), 0.0, 1.0));

      // Crisp white commemorative starfield markings on the navy vertical stabilizer
      if (hp.y > 0.09 && navyMask > 0.5) {
        vec2 sg = hp.zy * 26.0;
        float sRnd = step(0.72, hash(floor(sg)));
        float sDot = smoothstep(0.26, 0.10, length(fract(sg) - 0.5)) * sRnd;
        albedo = mix(albedo, vec3(0.98, 0.99, 1.0), sDot * 0.92);
      }
      // Anti-glare matte black nose radome tip
      albedo = mix(albedo, vec3(0.04, 0.045, 0.055), smoothstep(1.02, 1.06, hp.z));

      // Physically lit aircraft clearcoat with sky hemisphere fill + cloud deck belly bounce
      float skyFill = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
      float cloudBounce = clamp(-n.y * 0.5 + 0.5, 0.0, 1.0);
      vec3 lit = albedo * (vec3(0.18, 0.28, 0.45) * skyFill + vec3(1.0, 0.97, 0.92) * ndl * 1.08 + vec3(0.22, 0.32, 0.48) * cloudBounce * 0.42);
      lit += vec3(0.95, 0.98, 1.0) * (spec * 0.95 + fres * 0.28);
      col = lit;
    }
  }

  // 3. Volumetric 3D Twin J85 Supersonic Shock-Diamond Afterburner Plumes & Wingtip Vapor Trails
  float maxT = hit ? rt : 5.5;
  float rdz = -rd.z;
  float denom = max(0.0001, 1.0 - rdz * rdz);
  for (int side = -1; side <= 1; side += 2) {
    float fs = float(side);
    vec3 p0 = vec3(fs * 0.046, -0.004, -0.98);
    vec3 oa = ro - p0;
    float sRay = clamp((rdz * (-oa.z) - dot(oa, rd)) / denom, 0.0, maxT);
    vec3 cp = ro + rd * sRay;
    float along = -0.98 - cp.z;
    if (along > -0.02 && along < 1.25 && sRay < maxT) {
      float al = max(0.0, along);
      float fJet = fft(clamp(al * 0.9, 0.02, 0.94));
      float pLen = 0.42 + uBass * 0.44 + fJet * 0.28;
      float rad = 0.026 * (1.0 - al / (pLen * 1.6)) + 0.005;
      float rPerp = length(cp.xy - p0.xy);
      float env = exp(-pow(rPerp / max(0.004, rad), 1.85)) * exp(-al / pLen) * smoothstep(-0.02, 0.02, along);
      float diamonds = pow(0.5 + 0.5 * cos(al * 42.0 - uFlow * 20.0), 5.0) * exp(-pow(rPerp / max(0.003, rad * 0.65), 2.0));
      col += mix(vec3(0.26, 0.70, 1.0), vec3(1.0, 0.62, 0.18), smoothstep(0.0, 0.22, al)) * env * (1.15 + uEnergy * 1.2 + fJet * 0.9);
      col += vec3(1.0, 0.97, 0.88) * diamonds * exp(-al / (pLen * 0.88)) * (0.8 + uBass * 1.1);
    }

    // High-altitude wingtip contrails
    vec3 w0 = vec3(fs * 0.57, -0.022, -0.35);
    vec3 woa = ro - w0;
    float wsRay = clamp((rdz * (-woa.z) - dot(woa, rd)) / denom, 0.0, maxT);
    vec3 wp = ro + rd * wsRay;
    float wAlong = -0.35 - wp.z;
    if (wAlong > 0.0 && wAlong < 2.2 && wsRay < maxT) {
      float wDist = length(wp.xy - w0.xy);
      col += vec3(0.90, 0.96, 1.0) * exp(-wDist * 95.0) * exp(-wAlong * 0.9) * (0.28 + uHigh * 0.45);
    }
  }

  // 4. Translucent Flight-Test Acoustic Telemetry Strip along lower stratosphere
  if (suv.x > 0.12 && suv.x < 0.88 && suv.y > 0.05 && suv.y < 0.21) {
    float nx = (suv.x - 0.12) / 0.76;
    float bi = floor(nx * 32.0);
    float cell = fract(nx * 32.0);
    float u = (bi + 0.5) / 32.0;
    float amp = fft(clamp(0.02 + pow(u, 1.18) * 0.88, 0.02, 0.95));
    float bTop = 0.068 + 0.008 + pow(amp, 0.84) * 0.12;
    float colM = smoothstep(0.16, 0.30, cell) * smoothstep(0.84, 0.70, cell);
    float inBar = smoothstep(0.066, 0.070, suv.y) * smoothstep(bTop + 0.003, bTop - 0.002, suv.y) * colM;
    col += mix(vec3(0.32, 0.88, 1.0), vec3(0.96, 0.24, 0.30), smoothstep(0.60, 0.95, u)) * inBar * (0.65 + amp * 0.90);
  }
  if (uShowEqLine > 0.5) {
    float wx = clamp((suv.x - 0.12) / 0.76, 0.01, 0.99);
    float ly = 0.068 + wave(wx) * (0.030 + uEnergy * 0.024);
    col += vec3(0.92, 0.97, 1.0) * exp(-abs(suv.y - ly) * 205.0) * smoothstep(0.10, 0.16, suv.x) * smoothstep(0.90, 0.84, suv.x) * 0.85;
  }
  gl_FragColor = vec4(acesToneMap(col * 1.05), 1.0);
}
`,

  // 16. JAPANESE MACRO MARINE SPECIMEN TRIO — 4K Botanical & Scientific Kozo-Washi Fine-Art Plate
  marinespec3d: COMMON_HEADER + `
float msSegDist(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(1e-6, dot(ba, ba)), 0.0, 1.0);
  return length(pa - ba * h);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = fitUv(0.84);
  float px = 1.35 / max(320.0, min(uRes.x, uRes.y));
  float t = uTime;

  // 1. Archival 4K Japanese Kozo-Washi Handmade Rag Paper (fine organic mulberry fibers + museum deckle)
  float fiberH = fbm(vec2(uv.x * 42.0, uv.y * 190.0));
  float fiberV = fbm(vec2(uv.x * 165.0, uv.y * 36.0));
  float fineGrain = (hash(floor(gl_FragCoord.xy)) - 0.5) * 0.012;
  float paperTex = (fiberH * 0.58 + fiberV * 0.42 - 0.5) * 0.042 + fineGrain;
  float vig = smoothstep(1.06, 0.24, length((uv - 0.5) * vec2(1.06, 1.0)));
  vec3 col = mix(vec3(0.915, 0.896, 0.858), vec3(0.976, 0.968, 0.946), vig) + paperTex;

  // Subtle museum botanical plate inner hairline framing rule
  vec2 frameQ = abs(uv - 0.5);
  float frameBox = max(frameQ.x - 0.468, frameQ.y - 0.448);
  float frameLine = smoothstep(px * 1.4, px * 0.2, abs(frameBox));
  col = mix(col, vec3(0.58, 0.54, 0.48), frameLine * 0.34);

  // Subtle vermilion Japanese artist Hanko seal in bottom-right plate margin
  vec2 sealP = uv - vec2(0.925, 0.088);
  float sealBox = max(abs(sealP.x) * (uRes.x / max(1.0, uRes.y)) - 0.015, abs(sealP.y) - 0.015);
  float sealBorder = smoothstep(px * 1.6, 0.0, abs(sealBox)) * 0.85;
  float sealCarve = smoothstep(0.0, -px * 1.2, sealBox) * step(0.45, noise(sealP * 240.0 + 3.1));
  col = mix(col, vec3(0.76, 0.14, 0.12), clamp((sealBorder + sealCarve * 0.72) * 0.78, 0.0, 0.85));

  // =========================================================================
  // SPECIMEN 1 (LEFT): STENOPUS HISPIDUS — Articulated Banded Cobalt Coral Shrimp
  // =========================================================================
  {
    vec2 sc = p - vec2(-0.46, 0.055 + sin(t * 1.15) * 0.008);
    float f1 = fft(0.14);
    // Soft ambient paper shadow underneath specimen
    vec2 shP = sc - vec2(0.006, -0.008);
    float shR = length((shP - vec2(-0.005, -0.015)) * vec2(1.0, 1.45));
    col *= 1.0 - exp(-shR * 12.0) * 0.055;

    // Articulated 6-segment curved dorsal carapace + cephalothorax + rostrum
    float bodyMask = 0.0;
    vec3 bodyCol = vec3(0.0);
    float arcR = 0.095;
    vec2 arcC = vec2(-0.005, -0.068);
    vec2 rel = sc - arcC;
    float rArc = length(rel);
    float ang = atan(rel.y, rel.x); // pi/2 at top
    // Tapered carapace thickness along dorsal arch (ang from 0.42..2.58 rad)
    float uSeg = clamp((ang - 0.48) / 2.05, 0.0, 1.0);
    float inArch = smoothstep(0.45, 0.56, ang) * smoothstep(2.60, 2.46, ang);
    float thick = (0.010 + 0.022 * sin(pow(uSeg, 0.72) * 3.14159)) * (1.0 + f1 * 0.08);
    float dCarapace = abs(rArc - arcR) - thick;
    float carapaceM = smoothstep(px * 1.5, -px * 0.8, dCarapace) * inArch;

    // Crisp segmented chitin bands (cobalt -> ultramarine -> ivory pearl band edges)
    float segPhase = fract(uSeg * 7.0);
    float segRidge = smoothstep(0.06, 0.15, segPhase) * smoothstep(0.96, 0.86, segPhase);
    float stripeBand = smoothstep(0.35, 0.44, sin(uSeg * 24.0));
    float dorsalSpec = smoothstep(thick * 0.15, thick * 0.65, rArc - arcR);
    vec3 shrimpInk = mix(vec3(0.05, 0.18, 0.66), vec3(0.14, 0.48, 0.88), dorsalSpec);
    shrimpInk = mix(vec3(0.84, 0.89, 0.96), shrimpInk, 0.35 + stripeBand * 0.65);
    shrimpInk *= 0.78 + segRidge * 0.28;
    // Crisp dark ink anatomical outline along carapace rim
    float rimInk = smoothstep(px * 1.8, px * 0.3, abs(dCarapace)) * inArch;
    shrimpInk = mix(shrimpInk, vec3(0.02, 0.08, 0.34), rimInk * 0.75);
    col = mix(col, shrimpInk, carapaceM * 0.96);

    // Fan-shaped articulated uropod tail (left end of arch)
    for (int f = -1; f <= 1; f++) {
      float ff = float(f);
      vec2 t0 = vec2(-0.082, -0.022);
      vec2 t1 = t0 + vec2(-0.044, -0.018 + ff * 0.016);
      float td = msSegDist(sc, t0, t1) - (0.0065 - 0.002 * abs(ff));
      float tm = smoothstep(px * 1.4, -px * 0.6, td);
      col = mix(col, mix(vec3(0.06, 0.24, 0.74), vec3(0.24, 0.62, 0.94), 0.5 + ff * 0.25), tm * 0.92);
    }

    // Delicate articulated thoracic walking legs & pleopods beneath carapace
    for (int l = 0; l < 5; l++) {
      float fl = float(l);
      float la = 0.85 + fl * 0.28;
      vec2 j0 = arcC + vec2(cos(la), sin(la)) * (arcR - 0.016);
      vec2 j1 = j0 + vec2(0.012 - fl * 0.008, -0.032 - sin(t * 2.4 + fl) * 0.005);
      vec2 j2 = j1 + vec2(0.018 - fl * 0.006, -0.026);
      float ld = min(msSegDist(sc, j0, j1), msSegDist(sc, j1, j2)) - 0.0020;
      col = mix(col, vec3(0.08, 0.26, 0.72), smoothstep(px * 1.3, 0.0, ld) * 0.84);
    }

    // Glossy obsidian stalked compound eye at anterior rostrum
    vec2 eyeP = vec2(0.072, -0.004);
    float dEye = length(sc - eyeP);
    col = mix(col, vec3(0.02, 0.03, 0.08), smoothstep(0.0075 + px, 0.0055, dEye));
    col = mix(col, vec3(0.95, 0.98, 1.0), smoothstep(0.0028, 0.0010, length(sc - (eyeP + vec2(-0.002, 0.002)))));

    // Three razor-sharp gracefully sweeping triple-filament antennae
    for (int a = 0; a < 3; a++) {
      float fa = float(a);
      float axMin = 0.068;
      float axMax = 0.215 - fa * 0.022;
      float ax = clamp((sc.x - axMin) / max(0.001, axMax - axMin), 0.0, 1.0);
      if (sc.x >= axMin - px && sc.x <= axMax + px) {
        float slope = (0.045 - fa * 0.036) * ax;
        float sway = sin(ax * 5.8 - t * (2.6 + fa * 0.4) + fa * 1.7) * (0.010 + ax * 0.014 + f1 * 0.008);
        float ay = -0.004 + slope + sway;
        float wAnt = mix(0.0022, 0.0005, ax);
        float ad = abs(sc.y - ay) - wAnt;
        float am = smoothstep(px * 1.3, 0.0, ad) * smoothstep(0.0, 0.05, ax) * smoothstep(1.0, 0.88, ax);
        col = mix(col, mix(vec3(0.05, 0.24, 0.78), vec3(0.28, 0.64, 0.96), ax), am * 0.92);
      }
    }
  }

  // =========================================================================
  // SPECIMEN 2 (CENTER): HYPSELODORIS FESTIVA — Royal Ultramarine & Molten Gold Nudibranch
  // =========================================================================
  {
    vec2 sc = p - vec2(0.0, 0.055 + cos(t * 0.95) * 0.008);
    float f2 = fft(0.42);
    // Crisp undulating spine curve with organic ruffled mantle perimeter
    float spineY = sin(sc.x * 11.5 - t * 1.65) * 0.024 + cos(sc.x * 5.2 + t * 0.8) * 0.008;
    float uX = sc.x / 0.155;
    float bodyEnv = max(0.0, 1.0 - uX * uX);
    float ruffle = 0.0045 * sin(sc.x * 68.0 - t * 3.2) * sqrt(bodyEnv);
    float halfH = 0.054 * pow(bodyEnv, 0.62) + ruffle;
    float dy = abs(sc.y - spineY);
    float dNudi = dy - halfH;
    float inX = smoothstep(1.02, 0.96, abs(uX));

    // Soft paper drop shadow
    float dSh = abs((sc.y + 0.009) - spineY) - (halfH + 0.004);
    col *= 1.0 - smoothstep(0.022, -0.004, dSh) * inX * 0.07;

    float nudiMask = smoothstep(px * 1.4, -px * 0.7, dNudi) * inX;
    // Deep velvety Prussian-ultramarine body with sculptural 3D dorsal highlight + golden pearl spots
    float normY = clamp((sc.y - spineY) / max(0.005, halfH), -1.0, 1.0);
    float dorsalLit = 0.55 + 0.45 * smoothstep(-0.6, 0.7, normY);
    vec3 mantleCol = mix(vec3(0.04, 0.08, 0.34), vec3(0.11, 0.22, 0.62), dorsalLit);
    // Crisp longitudinal molten-gold dorsal ridge stripes
    float dStripe = smoothstep(0.0042, 0.0012, abs(sc.y - spineY)) * smoothstep(0.86, 0.45, abs(uX));
    float dStripe2 = smoothstep(0.0026, 0.0008, abs(abs(sc.y - spineY) - halfH * 0.46)) * smoothstep(0.80, 0.35, abs(uX));
    // Crisp golden marginal border trim along entire undulating mantle edge
    float goldMargin = smoothstep(0.0068 + px, 0.0022, abs(dNudi + 0.003)) * inX;
    float darkOutline = smoothstep(px * 1.7, px * 0.2, abs(dNudi)) * inX;
    vec3 goldInk = mix(vec3(0.92, 0.60, 0.04), vec3(1.0, 0.84, 0.24), dorsalLit + f2 * 0.25);
    mantleCol = mix(mantleCol, goldInk, clamp(dStripe * 0.85 + dStripe2 * 0.52 + goldMargin * 0.96, 0.0, 1.0));
    mantleCol = mix(mantleCol, vec3(0.03, 0.05, 0.18), darkOutline * 0.55);
    col = mix(col, mantleCol, nudiMask * 0.98);

    // Twin delicate anterior rhinophores (right head end)
    for (int rh = -1; rh <= 1; rh += 2) {
      vec2 r0 = vec2(0.095, sin(0.095 * 11.5 - t * 1.65) * 0.024 + float(rh) * 0.012);
      vec2 r1 = r0 + vec2(0.024, 0.020 + float(rh) * 0.008);
      float rd = msSegDist(sc, r0, r1) - 0.0028;
      col = mix(col, vec3(0.95, 0.64, 0.06), smoothstep(px * 1.3, 0.0, rd) * 0.95);
    }

    // Blooming 6-plume radial posterior branchial gill rosette (left rear end)
    vec2 gillC = vec2(-0.088, sin(-0.088 * 11.5 - t * 1.65) * 0.024 + 0.004);
    for (int g = 0; g < 6; g++) {
      float ga = float(g) * 1.0472 + sin(t * 1.6) * 0.18;
      vec2 g1 = gillC + vec2(cos(ga), sin(ga)) * (0.022 + f2 * 0.006);
      float gd = msSegDist(sc, gillC, g1) - 0.0022;
      col = mix(col, vec3(0.96, 0.68, 0.10), smoothstep(px * 1.3, 0.0, gd) * 0.92);
    }
  }

  // =========================================================================
  // SPECIMEN 3 (RIGHT): CHRYSAORA PELAGIC MEDUSA — Crisp Crystalline Orchid Jellyfish
  // =========================================================================
  {
    vec2 sc = p - vec2(0.46, 0.092 + sin(t * 1.35 + 1.1) * 0.010);
    float f3 = fft(0.72);
    float pulse = 1.0 + sin(t * 2.15) * 0.065 + uHigh * 0.085;
    vec2 bp = vec2(sc.x / pulse, sc.y * 1.18);

    // 8 ultra-crisp, finely tapered, flowing sinusoidal marginal tentacles
    float tSpan = smoothstep(-0.225, -0.02, sc.y) * smoothstep(0.012, -0.014, sc.y);
    for (int i = 0; i < 8; i++) {
      float fi = (float(i) / 7.0 - 0.5) * 2.0; // -1..1
      float xBase = fi * 0.066 * pulse;
      float depthScale = 0.72 + 0.28 * cos(fi * 1.5);
      float sway = sin(sc.y * (26.0 + float(i) * 1.9) - t * (2.5 + float(i) * 0.14) + fi * 3.2) * (0.010 + max(0.0, -sc.y) * 0.09);
      float wT = mix(0.0018, 0.0005, clamp(-sc.y / 0.22, 0.0, 1.0));
      float td = abs(sc.x - (xBase + sway)) - wT;
      float tm = smoothstep(px * 1.3, 0.0, td) * tSpan * smoothstep(-0.225 + abs(fi) * 0.045, -0.15, sc.y);
      vec3 tCol = mix(vec3(0.72, 0.12, 0.52), vec3(0.92, 0.36, 0.68), 0.5 + fi * 0.3);
      col = mix(col, tCol, tm * 0.78 * depthScale);
    }

    // Central ruffled translucent oral arms
    for (int oa = -1; oa <= 1; oa++) {
      float fo = float(oa) * 0.018;
      float ruffleX = fo + sin(sc.y * 42.0 - t * 2.8 + float(oa)) * 0.008;
      float ow = 0.0065 * smoothstep(-0.16, -0.01, sc.y);
      float od = abs(sc.x - ruffleX) - ow;
      float om = smoothstep(px * 1.4, -px * 0.5, od) * smoothstep(-0.16, -0.08, sc.y) * smoothstep(0.01, -0.015, sc.y);
      col = mix(col, vec3(0.86, 0.24, 0.60), om * 0.56);
    }

    // Domed translucent scalloped jellyfish umbrella bell with 4K-crisp margin & Fresnel rim
    float bellR = 0.086 + 0.004 * sin(atan(bp.y, bp.x) * 12.0) * smoothstep(0.04, -0.01, bp.y);
    float dCircle = length(bp) - bellR;
    float dBottom = -(bp.y + 0.006 - 0.005 * cos(bp.x * 58.0));
    float dBell = max(dCircle, dBottom);
    float bellMask = smoothstep(px * 1.4, -px * 0.8, dBell);
    // Volumetric glass thickness + crisp radial exumbrella striations + glowing internal gonads
    float rimFres = smoothstep(0.058, 0.086, length(bp));
    float radialRibs = 0.5 + 0.5 * cos(atan(bp.y, bp.x) * 16.0);
    float gonads = exp(-length((bp - vec2(0.0, 0.022)) * vec2(1.4, 2.2)) * 34.0);
    vec3 bellCol = mix(vec3(0.95, 0.78, 0.88), vec3(0.76, 0.14, 0.52), 0.35 + rimFres * 0.65);
    bellCol = mix(bellCol, vec3(0.98, 0.44, 0.74), radialRibs * 0.22);
    bellCol = mix(bellCol, vec3(0.92, 0.42, 0.18), gonads * (0.48 + f3 * 0.32));
    // Crisp specular dome catchlight
    float domeSpec = smoothstep(0.032, 0.008, length(bp - vec2(-0.026, 0.048)));
    bellCol += vec3(0.28, 0.24, 0.26) * domeSpec;
    // Crisp anatomical ink rim outline
    float bellEdge = smoothstep(px * 1.8, px * 0.2, abs(dBell));
    bellCol = mix(bellCol, vec3(0.48, 0.06, 0.34), bellEdge * 0.72);
    col = mix(col, bellCol, bellMask * 0.92);
  }

  // =========================================================================
  // CALLIGRAPHIC DOUBLE-RING HARMONIC RESONANCE MEDALLIONS (4K Hairline Precision)
  // =========================================================================
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    vec2 q = p - vec2((fk - 1.0) * 0.46, 0.055);
    float r = length(q);
    float ang = atan(q.y, q.x);
    float fVal = fft(clamp(0.06 + fk * 0.28 + abs(ang) / 3.14159 * 0.26, 0.02, 0.94));
    float wVal = wave(fract((ang + 3.14159) / 6.28318));
    vec3 rInk = fk < 0.5 ? vec3(0.05, 0.24, 0.78) : (fk < 1.5 ? vec3(0.84, 0.54, 0.04) : vec3(0.76, 0.12, 0.52));

    // Crisp static reference hairline ring + delicate compass degree ticks
    float dRef = abs(r - 0.198);
    float refLine = smoothstep(px * 1.15, px * 0.2, dRef);
    float tickAng = abs(fract(ang * 36.0 / 6.2831853 + 0.5) - 0.5);
    float tickM = smoothstep(0.06, 0.015, tickAng) * smoothstep(0.205, 0.202, r) * smoothstep(0.194, 0.197, r);
    col = mix(col, rInk, clamp(refLine * 0.36 + tickM * 0.30, 0.0, 0.5));

    // Live audio-reactive precision calligraphic ink wave ring
    float rLive = 0.204 + fVal * 0.036 + wVal * 0.012;
    float dLive = abs(r - rLive);
    float liveCore = smoothstep(px * 1.75, px * 0.35, dLive);
    float liveGlow = exp(-dLive / max(px * 5.0, 0.004)) * 0.18;
    col = mix(col, rInk, clamp(liveCore * (0.78 + fVal * 0.22) + liveGlow, 0.0, 0.95));
  }

  // =========================================================================
  // CRISP 48-BAND ARCHIVAL PIGMENT SPECTRUM SCALE ALONG LOWER PLATE MARGIN
  // =========================================================================
  if (uv.x > 0.12 && uv.x < 0.88 && uv.y > 0.075 && uv.y < 0.24) {
    float nx = (uv.x - 0.12) / 0.76;
    float bi = floor(nx * 48.0);
    float cell = fract(nx * 48.0);
    float u = (bi + 0.5) / 48.0;
    float amp = fft(clamp(0.02 + pow(u, 1.18) * 0.88, 0.02, 0.95));
    float baseY = 0.092;
    float bTop = baseY + 0.004 + pow(amp, 0.86) * 0.128;
    float colM = smoothstep(0.18, 0.24, cell) * smoothstep(0.82, 0.76, cell);
    float inBar = smoothstep(baseY - px, baseY + px * 0.5, uv.y) * smoothstep(bTop + px, bTop - px * 0.5, uv.y) * colM;
    float capLine = smoothstep(px * 1.4, 0.0, abs(uv.y - (bTop + 0.005))) * colM * step(0.02, amp);
    vec3 inkCol = u < 0.5
      ? mix(vec3(0.05, 0.24, 0.78), vec3(0.84, 0.54, 0.04), u * 2.0)
      : mix(vec3(0.84, 0.54, 0.04), vec3(0.76, 0.12, 0.52), (u - 0.5) * 2.0);
    col = mix(col, inkCol, clamp(inBar * 0.86 + capLine * 0.75, 0.0, 0.96));
    // Crisp baseline rule
    float baseRule = smoothstep(px * 1.2, 0.0, abs(uv.y - (baseY - 0.004)));
    col = mix(col, vec3(0.45, 0.42, 0.38), baseRule * 0.35);
  }
  if (uShowEqLine > 0.5) {
    float wx = clamp((uv.x - 0.12) / 0.76, 0.01, 0.99);
    float ly = -0.345 + wave(wx) * (0.026 + uEnergy * 0.020);
    float eqD = abs(p.y - ly);
    float eqLine = smoothstep(px * 1.6, px * 0.2, eqD) * smoothstep(0.11, 0.15, uv.x) * smoothstep(0.89, 0.85, uv.x);
    col = mix(col, mix(vec3(0.06, 0.24, 0.78), vec3(0.76, 0.12, 0.52), uv.x), eqLine * 0.84);
  }
  gl_FragColor = vec4(clamp(applyStageLight(clamp(col, 0.0, 1.0)), 0.0, 1.0), 1.0);
}
`,

  // 17. PORSCHE 911 GT3 RS · LIQUID MARBLE — True 3D Raymarched 992 GT3 RS Coupe, Swan-Neck Wing & Iridescent Clearcoat
  gt3rslivery3d: COMMON_HEADER + `
float gtSmin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float gtSmax(float a, float b, float k) {
  return -gtSmin(-a, -b, k);
}
float sdGtBox(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}
// Local 3D coords: X = length (-1.08 front splitter .. +1.06 rear diffuser), Y = up (0 = studio floor), Z = half-width (±0.50)
vec2 mapGt3Rs(vec3 p) {
  vec3 q = vec3(p.x, p.y, abs(p.z));

  // 1. Sculpted Porsche 992 Widebody Lower Tub + Flared Front/Rear Wheel Haunches + 911 Headlight Fender Pontoons
  float fArch = exp(-pow((p.x + 0.63) * 3.8, 2.0));
  float rArch = exp(-pow((p.x - 0.61) * 3.4, 2.0));
  float nosePlan = smoothstep(-1.10, -0.78, p.x);
  float tailPlan = smoothstep(1.09, 0.84, p.x);
  float halfW = (0.425 + 0.048 * fArch + 0.068 * rArch) * mix(0.68, 1.0, nosePlan) * mix(0.80, 1.0, tailPlan);
  // Subtle inward tumblehome above beltline y = 0.29
  halfW -= max(0.0, p.y - 0.29) * 0.34;

  // Authentic 911 silhouette curve: low sloping frunk + raised round headlight pontoons + fastback teardrop cabin
  float hoodH = mix(0.155, 0.315, smoothstep(-1.05, -0.35, p.x));
  float pontoonLift = 0.036 * exp(-pow((q.z - 0.32) * 8.5, 2.0)) * smoothstep(-0.35, -0.68, p.x) * smoothstep(-1.04, -0.86, p.x);
  // recessed Weissach S-duct center hood channel
  float sDuct = -0.022 * smoothstep(0.19, 0.08, q.z) * smoothstep(-0.88, -0.74, p.x) * smoothstep(-0.40, -0.52, p.x);
  float rearDeck = mix(0.355, 0.295, smoothstep(0.45, 1.04, p.x)) + 0.028 * exp(-pow((p.x - 0.94) * 10.0, 2.0)); // ducktail lip
  float lowerTop = p.x < -0.32 ? (hoodH + pontoonLift + sDuct) : rearDeck;
  lowerTop += 0.024 * rArch * smoothstep(0.26, 0.44, q.z);

  // Teardrop Porsche 911 fastback greenhouse (x: -0.44 .. +0.66)
  float cabU = clamp((p.x + 0.42) / 1.08, 0.0, 1.0);
  float cabProfile = sin(pow(cabU, 0.76) * 3.14159265);
  float cabTop = 0.305 + 0.245 * cabProfile;
  float cabHalfW = (0.355 - 0.055 * cabU) - max(0.0, p.y - 0.32) * 0.42;
  float dCab = max(max(p.y - cabTop, 0.26 - p.y), max(q.z - cabHalfW, max(-0.44 - p.x, p.x - 0.66))) - 0.025;

  float floorClear = 0.072 + 0.018 * smoothstep(0.75, 1.06, p.x);
  float dLower = max(max(p.y - lowerTop, floorClear - p.y), max(q.z - halfW, abs(p.x + 0.01) - 1.05)) - 0.028;
  float body = gtSmin(dLower, dCab, 0.048);

  // Carbon front aero splitter, side skirts & side turbo intake scoop indentation
  float splitter = sdGtBox(vec3(p.x + 0.98, p.y - 0.066, q.z), vec3(0.095, 0.010, 0.42 * mix(0.7, 1.0, nosePlan)));
  float skirt = sdGtBox(vec3(p.x + 0.01, p.y - 0.068, q.z - 0.435), vec3(0.42, 0.011, 0.022));
  body = min(body, min(splitter, skirt));
  float sideScoop = length(vec3((p.x - 0.28) * 1.4, (p.y - 0.23) * 2.2, (q.z - 0.47) * 2.4)) - 0.11;
  body = gtSmax(body, -sideScoop, 0.02);

  // Carve 3D wheel wells cleanly out of fenders
  float wellF = max(length(vec2(p.x + 0.63, p.y - 0.178)) - 0.202, 0.31 - q.z);
  float wellR = max(length(vec2(p.x - 0.61, p.y - 0.188)) - 0.214, 0.32 - q.z);
  body = gtSmax(body, -min(wellF, wellR), 0.016);

  // 2. Towering Weissach Swan-Neck Carbon Rear GT Wing + Endplates (matId = 4.0)
  float wingChord = sdGtBox(vec3(p.x - 0.93 + (q.z * q.z) * 0.04, p.y - 0.595 - (p.x - 0.93) * 0.18, q.z), vec3(0.088, 0.008, 0.465)) - 0.004;
  float endPlate = sdGtBox(vec3(p.x - 0.94, p.y - 0.575, q.z - 0.472), vec3(0.115, 0.068, 0.006)) - 0.003;
  // Twin curved top-mounted swan-neck aluminum pylons at z = ±0.165
  vec3 pyP = vec3(p.x - 0.84 - (p.y - 0.46) * 0.34, p.y - 0.47, abs(q.z - 0.165));
  float pylon = sdGtBox(pyP, vec3(0.028, 0.135, 0.008)) - 0.003;
  float wing = min(min(wingChord, endPlate), pylon);

  // 3. Four True 3D Center-Lock Multi-Spoke Wheels & Michelin Cup 2 Tires (matId = 2.0 tire, 3.0 forged rim)
  vec2 wf = vec2(p.x + 0.63, p.y - 0.176);
  vec2 wr = vec2(p.x - 0.61, p.y - 0.186);
  bool isFront = abs(p.x + 0.63) < abs(p.x - 0.61);
  vec2 wxy = isFront ? wf : wr;
  float wRad = isFront ? 0.176 : 0.188;
  float wZ = isFront ? (q.z - 0.415) : (q.z - 0.432);
  float rCyl = length(wxy);
  float dTire = max(rCyl - wRad, abs(wZ) - 0.068) - 0.012;
  // Concave forged rim cavity on OUTER wheel face (wZ > 0.020)
  float dish = smoothstep(0.0, wRad * 0.72, rCyl) * 0.014;
  float dRim = max(rCyl - wRad * 0.72, abs(wZ - 0.036 + dish) - 0.038);
  dTire = max(dTire, -max(rCyl - wRad * 0.70, 0.022 - wZ));

  // Identify flush curved cabin glass panes (windshield, fastback rear glass, & teardrop side windows: matId = 1.0)
  bool isWindshield = p.y > 0.325 && p.x > -0.40 && p.x < -0.06 && q.z < (0.31 - (p.y - 0.32) * 0.32);
  bool isRearGlass = p.y > 0.34 && p.x > 0.18 && p.x < 0.62 && q.z < (0.28 - (p.y - 0.34) * 0.30);
  bool isSideGlass = p.y > 0.335 && p.y < (cabTop - 0.028) && p.x > -0.26 && p.x < 0.36 && q.z > 0.24;
  float bodyMat = (isWindshield || isRearGlass || isSideGlass) ? 1.0 : 0.0;

  vec2 res = vec2(body, bodyMat);
  if (wing < res.x) res = vec2(wing, 4.0);
  if (dTire < res.x) res = vec2(dTire, 2.0);
  if (dRim < res.x + 0.008 && rCyl < wRad * 0.72 && wZ > 0.0) res = vec2(min(res.x, dRim), 3.0);
  return res;
}
vec3 calcGtNorm(vec3 p) {
  vec2 e = vec2(0.0032, 0.0);
  return normalize(vec3(
    mapGt3Rs(p + e.xyy).x - mapGt3Rs(p - e.xyy).x,
    mapGt3Rs(p + e.yxy).x - mapGt3Rs(p - e.yxy).x,
    mapGt3Rs(p + e.yyx).x - mapGt3Rs(p - e.yyx).x
  ));
}
vec3 evalStudioSoftboxes(vec3 dir) {
  vec3 env = mix(vec3(0.022, 0.026, 0.038), vec3(0.006, 0.008, 0.014), clamp(dir.y * 1.4, 0.0, 1.0));
  if (dir.y > 0.04) {
    vec2 cUv = dir.xz / max(0.12, dir.y);
    // Twin overhead linear motorsport softbox diffuser banks
    float strip1 = smoothstep(0.32, 0.22, abs(abs(cUv.y) - 0.68)) * smoothstep(2.1, 1.5, abs(cUv.x));
    float stripCenter = smoothstep(0.24, 0.12, abs(cUv.y)) * smoothstep(1.8, 1.2, abs(cUv.x));
    env += vec3(0.94, 0.97, 1.0) * (strip1 * 1.35 + stripCenter * 0.95) * smoothstep(0.04, 0.25, dir.y);
  }
  return env;
}

void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = fitUv(0.95);
  float t = uTime;

  // Dynamic 3/4 Turntable Studio Camera Orbiting the 3D 992 GT3 RS Coupe (4:3 to 32:9 safe framing)
  float yaw = -2.24 + uCam.x * 0.85 + sin(t * 0.20) * 0.22;
  float pitch = clamp(0.17 + uCam.y * 0.18, 0.05, 0.42);
  float dist = mix(2.74, 2.48, smoothstep(0.66, 0.88, glHalfW()));
  vec3 ta = vec3(0.02, 0.24, 0.0);
  vec3 ro = ta + vec3(cos(yaw) * dist, pitch * 1.55, sin(yaw) * dist);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.62 * ww);

  // 1. Dark Motorsport Infinity-Cyclorama Studio Backdrop & Overhead Softboxes
  vec3 col = evalStudioSoftboxes(rd);
  // Subtle curved cyclorama rear wall ambient studio glow
  col += mix(vec3(0.04, 0.16, 0.26), vec3(0.18, 0.05, 0.24), suv.x) * exp(-abs(rd.y - 0.05) * 4.2) * (0.22 + uEnergy * 0.24);

  // 2. Raymarch True 3D Porsche 992 GT3 RS SDF
  float tFloor = rd.y < -0.001 ? (-ro.y / rd.y) : 1e5;
  float rt = 0.25;
  bool hit = false;
  float matId = 0.0;
  for (int i = 0; i < 58; i++) {
    vec3 hp = ro + rd * rt;
    vec2 d = mapGt3Rs(hp);
    if (d.x < 0.0026) { hit = true; matId = d.y; break; }
    if (rt > 6.5 || (tFloor > 0.0 && rt > tFloor)) break;
    rt += max(0.010, d.x * 0.80);
  }

  vec3 keyL = normalize(vec3(-0.45, 0.85, 0.35));
  vec3 fillL = normalize(vec3(0.65, 0.55, -0.52));

  if (hit) {
    vec3 hp = ro + rd * rt;
    vec3 n = calcGtNorm(hp);
    float ndv = max(dot(n, -rd), 0.0);
    float fres = pow(1.0 - ndv, 4.0);
    vec3 refl = reflect(rd, n);
    vec3 softRefl = evalStudioSoftboxes(refl);
    float ndl = max(dot(n, keyL), 0.0);
    float ndf = max(dot(n, fillL), 0.0);
    float spec = pow(max(dot(refl, keyL), 0.0), 84.0);

    if (matId > 3.5) {
      // Exposed Weissach Forged/Twill Carbon-Fiber Swan-Neck Wing & Endplates
      float weave = 0.82 + 0.18 * sin((hp.x + hp.z) * 160.0) * sin((hp.x - hp.z) * 160.0);
      col = vec3(0.045, 0.050, 0.062) * weave * (0.45 + ndl * 1.1 + ndf * 0.5) + softRefl * (0.18 + fres * 0.55) + vec3(0.95) * spec * 0.9;
    } else if (matId > 2.5) {
      // Concave Center-Lock Forged Magnesium Rim + Spinning 10-Spoke Star + PCCB Yellow Brake Caliper
      bool isF = abs(hp.x + 0.63) < abs(hp.x - 0.61);
      vec2 wxy = isF ? vec2(hp.x + 0.63, hp.y - 0.176) : vec2(hp.x - 0.61, hp.y - 0.186);
      float rW = length(wxy);
      float ang = atan(wxy.y, wxy.x) + uFlow * 4.5;
      float spokes = smoothstep(0.15, 0.58, abs(cos(ang * 5.0))) * smoothstep(0.032, 0.048, rW);
      float outerLip = smoothstep(0.102, 0.120, rW);
      float centerLock = smoothstep(0.030, 0.018, rW);
      float rimMask = clamp(spokes + outerLip + centerLock, 0.0, 1.0);
      // Drilled steel rotor + Porsche Ceramic Composite Yellow caliper behind spokes
      float calAng = atan(wxy.y, wxy.x);
      float caliper = smoothstep(0.55, 0.20, abs(calAng - (isF ? 0.4 : 2.7))) * smoothstep(0.05, 0.095, rW);
      vec3 innerBrake = mix(vec3(0.22, 0.24, 0.28) * (0.55 + 0.45 * sin(rW * 220.0)), vec3(1.0, 0.78, 0.08), caliper);
      vec3 alloy = vec3(0.72, 0.76, 0.84) * (0.56 + ndl * 0.82 + ndf * 0.55) + softRefl * 0.68 + vec3(1.0) * spec;
      alloy = mix(alloy, vec3(0.92, 0.18, 0.20), centerLock * 0.80); // Red RS center-lock nut
      col = mix(innerBrake * (0.55 + ndl * 0.65), alloy, rimMask);
    } else if (matId > 1.5) {
      // Satin-black Michelin Pilot Sport Cup 2 sidewall & tread shoulder with subtle studio rim bounce
      float tread = 0.88 + 0.12 * sin(atan(hp.y - 0.18, hp.x + (hp.x < 0.0 ? 0.63 : -0.61)) * 46.0);
      col = vec3(0.045, 0.050, 0.062) * tread * (0.58 + ndl * 0.85 + ndf * 0.55) + softRefl * (0.06 + fres * 0.34);
    } else if (matId > 0.5) {
      // Smoked Acoustic Coupe Glass with crisp studio softbox reflection & interior roll-cage hint
      float rollCage = exp(-abs(hp.x - 0.16 - hp.y * 0.35) * 45.0) * 0.18;
      vec3 interior = vec3(0.015, 0.018, 0.026) + vec3(0.22, 0.58, 0.75) * rollCage;
      col = mix(interior, softRefl * 1.15 + vec3(0.08, 0.14, 0.22), 0.28 + fres * 0.72) + vec3(1.0) * spec * 1.4;
    } else {
      // Flowing 3D Iridescent Liquid-Marble Basecoat under Physical High-IOR Automotive Clearcoat!
      vec3 mp = hp * 2.85 + vec3(t * 0.18, -t * 0.12, t * 0.14);
      float w1 = fbm3(mp);
      float w2 = fbm3(mp * 1.8 + vec3(w1 * 2.2));
      vec3 irid = 0.52 + 0.48 * cos(w2 * 6.8 + hp.x * 2.4 + t * 0.55 + vec3(0.0, 1.95, 3.90));
      vec3 marble = mix(vec3(0.04, 0.06, 0.12), irid, smoothstep(0.24, 0.78, w2) * (0.82 + uEnergy * 0.22));
      // Carbon hood vents & front intake grille blackout zones
      float frontGrille = smoothstep(-0.98, -1.03, hp.x) * smoothstep(0.18, 0.13, hp.y) * smoothstep(0.35, 0.30, abs(hp.z));
      float hoodVents = smoothstep(0.18, 0.09, abs(hp.z)) * smoothstep(-0.78, -0.73, hp.x) * smoothstep(-0.63, -0.68, hp.x) * step(0.20, hp.y);
      marble = mix(marble, vec3(0.02, 0.022, 0.028), clamp(frontGrille + hoodVents, 0.0, 1.0));

      vec3 lit = marble * (0.24 + ndl * 0.92 + ndf * 0.45);
      // Automotive Clearcoat Fresnel Softbox Reflections
      lit = mix(lit, softRefl * 1.35, 0.12 + fres * 0.74) + vec3(1.0, 0.99, 0.96) * spec * 1.55;

      // Iconic Porsche 4-Point Matrix LED Headlights & Full-Width 992 Crimson LED Rear Lightbar!
      vec3 hlP = vec3(hp.x + 0.94, hp.y - 0.225, abs(hp.z) - 0.325);
      float hlHousing = smoothstep(0.085, 0.055, length(hlP.yz * vec2(1.25, 1.0)));
      float fourPts = exp(-length(abs(hlP.yz) - vec2(0.018, 0.022)) * 125.0) * smoothstep(-0.84, -0.94, hp.x);
      lit = mix(lit, vec3(0.03, 0.04, 0.06), hlHousing * smoothstep(-0.86, -0.92, hp.x) * 0.7);
      lit += vec3(0.82, 0.95, 1.0) * fourPts * (1.4 + uBass * 1.2);
      // Full-width glowing crimson 992 rear lightblade
      float tailBar = exp(-abs(hp.y - 0.295) * 95.0) * smoothstep(0.96, 1.03, hp.x) * smoothstep(0.43, 0.39, abs(hp.z));
      lit += vec3(1.0, 0.10, 0.18) * tailBar * (1.65 + uBass * 1.35);
      col = lit;
    }
  } else if (tFloor > 0.0 && tFloor < 18.0) {
    // 3. Glossy Studio Epoxy Cyclorama Floor with 3D Car AO Shadow, Iridescent Reflection & 32-Band Radial Telemetry Ring!
    vec3 fp = ro + rd * tFloor;
    float rF = length(fp.xz);
    // True 3D SDF ambient occlusion shadow directly beneath chassis & 4 tires
    float dCar = mapGt3Rs(vec3(fp.x, 0.09, fp.z)).x;
    float ao = smoothstep(-0.02, 0.34, dCar);
    float tireContact = 1.0;
    tireContact *= smoothstep(0.04, 0.19, length(vec2(fp.x + 0.63, abs(fp.z) - 0.415)));
    tireContact *= smoothstep(0.04, 0.20, length(vec2(fp.x - 0.61, abs(fp.z) - 0.432)));
    float shadow = ao * (0.25 + 0.75 * tireContact);

    vec3 reflDir = vec3(rd.x, -rd.y, rd.z);
    vec3 fCol = (vec3(0.014, 0.016, 0.024) + evalStudioSoftboxes(reflDir) * 0.26) * (0.14 + 0.86 * shadow);

    // Iridescent body underglow reflection & headlight/taillight floor pools
    float carFootprint = exp(-dot(fp.xz * vec2(0.75, 1.55), fp.xz * vec2(0.75, 1.55)) * 1.35);
    vec3 iridFloor = 0.5 + 0.5 * cos(fbm(fp.xz * 2.4 + t * 0.18) * 6.28 + t * 0.55 + vec3(0.0, 1.95, 3.90));
    fCol += iridFloor * carFootprint * (0.16 + uEnergy * 0.26) * (0.35 + 0.65 * ao);
    fCol += vec3(0.75, 0.92, 1.0) * exp(-length(fp.xz - vec2(-1.25, 0.0)) * 2.6) * (0.18 + uBass * 0.28);
    fCol += vec3(1.0, 0.12, 0.20) * exp(-length(fp.xz - vec2(1.25, 0.0)) * 2.6) * (0.24 + uBass * 0.34);

    // 64-Segment Recessed Studio Turntable Floor Spectrum Ring encircling the 3D GT3 RS (r = 1.38 .. 1.68)
    if (rF > 1.30 && rF < 1.85) {
      float ang = atan(fp.z, fp.x);
      float aNorm = fract((ang + 3.14159265) / 6.2831853);
      float segId = floor(aNorm * 64.0);
      float segFr = fract(aNorm * 64.0);
      float symU = abs(segId / 32.0 - 1.0);
      float amp = fft(clamp(0.03 + pow(symU, 1.18) * 0.88, 0.03, 0.94));
      float barOuter = 1.36 + 0.03 + pow(amp, 0.84) * 0.38;
      float inSeg = smoothstep(0.16, 0.28, segFr) * smoothstep(0.84, 0.72, segFr)
                  * smoothstep(1.35, 1.365, rF) * smoothstep(barOuter + 0.015, barOuter - 0.01, rF);
      float ringLine = exp(-abs(rF - 1.34) * 90.0) * 0.45;
      vec3 ringCol = mix(vec3(0.14, 0.88, 1.0), vec3(0.96, 0.24, 0.88), symU);
      fCol += ringCol * (inSeg * (0.65 + amp * 1.15) + ringLine * 0.5);
    }

    col = mix(col, fCol, exp(-tFloor * 0.09));
  }

  if (uShowEqLine > 0.5) {
    float wx = clamp((suv.x - 0.12) / 0.76, 0.01, 0.99);
    float ly = 0.065 + wave(wx) * (0.028 + uEnergy * 0.022);
    col += mix(vec3(0.18, 0.90, 1.0), vec3(0.96, 0.32, 0.92), suv.x) * exp(-abs(suv.y - ly) * 210.0) * smoothstep(0.10, 0.16, suv.x) * smoothstep(0.90, 0.84, suv.x) * 0.82;
  }
  gl_FragColor = vec4(acesToneMap(col * 1.06), 1.0);
}
`,

  // 18. LUMAS KINETIC 3D OP-ART TOPOGRAPHIC WALL SCULPTURE — 4K Museum Architectural 36-Layer Laser-Cut Relief
  lumasopart3d: COMMON_HEADER + `
float lumasField(vec2 q, float t, float bass, float mid) {
  float a = atan(q.y, q.x);
  float r = length(q);
  // Refined organic sculptural topographic contour (museum CNC-cut silhouette with subtle harmonic waves)
  float w1 = 0.044 * sin(a * 3.0 + t * 0.45 + 0.4);
  float w2 = 0.031 * cos(a * 5.0 - t * 0.36 + 1.3);
  float w3 = 0.018 * sin(a * 7.0 + t * 0.52);
  float w4 = 0.012 * cos(a * 2.0 - t * 0.22 - 0.7);
  float w5 = 0.008 * sin(a * 9.0 - t * 0.65) * (0.4 + mid * 0.8);
  float baseR = (0.332 + w1 + w2 + w3 + w4 + w5) * (1.0 + bass * 0.052);
  return r - baseR;
}

vec3 lumasMuseumPalette(float u) {
  // Curated fine-art museum lacquer progression (Deep Carmine -> Terracotta -> Burnished Gold -> Botanical Viridian -> Prussian Teal -> Royal Indigo)
  float f = fract(u) * 6.0;
  vec3 c0 = vec3(0.68, 0.12, 0.14);
  vec3 c1 = vec3(0.84, 0.36, 0.10);
  vec3 c2 = vec3(0.88, 0.68, 0.16);
  vec3 c3 = vec3(0.12, 0.54, 0.36);
  vec3 c4 = vec3(0.08, 0.36, 0.58);
  vec3 c5 = vec3(0.28, 0.14, 0.48);
  if (f < 1.0) return mix(c0, c1, smoothstep(0.0, 1.0, f));
  if (f < 2.0) return mix(c1, c2, smoothstep(0.0, 1.0, f - 1.0));
  if (f < 3.0) return mix(c2, c3, smoothstep(0.0, 1.0, f - 2.0));
  if (f < 4.0) return mix(c3, c4, smoothstep(0.0, 1.0, f - 3.0));
  if (f < 5.0) return mix(c4, c5, smoothstep(0.0, 1.0, f - 4.0));
  return mix(c5, c0, smoothstep(0.0, 1.0, f - 5.0));
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float px = 1.35 / max(320.0, min(uRes.x, uRes.y));
  float t = uTime * 0.45;

  // 1. Architectural Museum Gallery Room — Venetian Plaster Wall + Recessed Shadow-Gap Baseboard + Brushed Oak Floor
  float floorY = -0.375;
  float plasterCoarse = fbm(p * 11.0);
  float plasterFine = fbm(p * 68.0) * 0.5 + (hash(floor(gl_FragCoord.xy)) - 0.5) * 0.18;
  vec3 wallCol = mix(vec3(0.61, 0.575, 0.535), vec3(0.75, 0.718, 0.675), smoothstep(floorY, 0.48, p.y));
  wallCol += (plasterCoarse - 0.5) * 0.022 + (plasterFine - 0.5) * 0.012;

  // Directional overhead museum track-halogen gallery spotlight cone (upper-left key light)
  vec2 spotP = (p - vec2(-0.04, 0.15)) * vec2(1.15, 0.85);
  float spotKey = exp(-dot(spotP, spotP) * 2.35);
  float beamCone = exp(-pow((p.x + (0.55 - p.y) * 0.18) * 1.9, 2.0)) * smoothstep(-0.35, 0.50, p.y);
  wallCol += vec3(0.145, 0.132, 0.112) * (spotKey * 0.85 + beamCone * 0.35);
  // Subtle architectural cornice vignette & recessed shadow-gap reveal at floor line
  wallCol *= 1.0 - smoothstep(0.41, 0.50, p.y) * 0.16;
  float revealGap = smoothstep(0.012, 0.0, abs(p.y - (floorY + 0.005)));
  wallCol *= 1.0 - revealGap * 0.58;

  vec3 col = wallCol;
  if (p.y < floorY) {
    // True perspective smoked European oak wide-plank gallery flooring with crisp miter seams & satin reflection
    float depth = max(0.008, floorY - p.y);
    float z = 0.24 / depth;
    float xFloor = p.x * z;
    float plankRow = floor(z * 1.45);
    float plankOffset = hash(vec2(plankRow, 4.7)) * 2.5;
    float plankColId = floor(xFloor * 0.72 + plankOffset);
    float plankTone = hash(vec2(plankRow, plankColId));
    float grain = fbm(vec2(xFloor * 2.4 + plankTone * 10.0, z * 18.0));
    float fineWood = fbm(vec2(xFloor * 24.0, z * 65.0));
    float seamZ = smoothstep(0.024, 0.003, abs(fract(z * 1.45) - 0.5) - 0.478);
    float seamX = smoothstep(0.018, 0.002, abs(fract(xFloor * 0.72 + plankOffset) - 0.5) - 0.484);
    vec3 oak = mix(vec3(0.21, 0.155, 0.112), vec3(0.36, 0.275, 0.205), grain * 0.72 + fineWood * 0.28);
    oak *= 0.88 + plankTone * 0.24;
    oak *= 1.0 - max(seamZ, seamX) * 0.42;
    // Soft warm halogen specular reflection across brushed hardwood planks
    float floorSpec = exp(-pow(p.x * 1.6, 2.0)) * exp(-depth * 7.5);
    oak += vec3(0.14, 0.125, 0.105) * floorSpec;
    // Subtle bounced sculptural ambient shadow on floor beneath installation
    oak *= 1.0 - exp(-pow(p.x * 2.8, 2.0)) * exp(-depth * 14.0) * 0.28;
    // Crisp floor-wall ambient occlusion contact line
    oak *= smoothstep(0.0, 0.010, depth);
    col = oak;
  }

  // 2. Sculptural 34-Layer Physical CNC-Cut Lacquered Acrylic & Aluminum Wall Relief
  vec2 center = vec2(0.0, 0.072);
  vec2 qBase = p - center;
  vec2 lightDir = normalize(vec2(-0.62, 0.78)); // Overhead-left gallery key light
  vec2 shadowStep = vec2(0.0019, -0.0025);      // Physical cast shadow offset per plate thickness

  // Realistic multi-penumbra architectural cast shadow onto Venetian plaster wall
  float wallSh1 = lumasField(qBase - vec2(0.032, -0.042), t, uBass, uMid);
  float wallSh2 = lumasField(qBase - vec2(0.016, -0.021), t, uBass, uMid);
  float wallMask = smoothstep(floorY - 0.006, floorY + 0.012, p.y);
  float umbra = smoothstep(0.048, -0.020, wallSh1) * 0.26 + smoothstep(0.018, -0.008, wallSh2) * 0.24;
  col *= 1.0 - umbra * wallMask;

  // Interactive 3D parallax camera tilt + gentle gallery depth perspective
  vec2 tilt = uCam * 0.048 + vec2(sin(t * 0.35) * 0.009, cos(t * 0.28) * 0.007);

  // Painter's back-to-front stack of 34 precision-cut physical relief plates (each with crisp bevel + cast shadow)
  for (int i = 0; i < 34; i++) {
    float fi = float(i);
    float u = fi / 33.0; // 0 = outer wall-mounted base plate, 1 = deepest/frontmost relief apex
    float sc = mix(1.0, 0.085, pow(u, 0.94));
    vec2 qL = (qBase - tilt * u) / sc;
    float tLayer = t - u * 0.48;
    float d = lumasField(qL, tLayer, uBass, uMid) * sc;

    // Inter-plate physical cast shadow onto the plate directly underneath!
    vec2 qSh = (qBase - tilt * u - shadowStep * (1.2 + u * 2.2)) / sc;
    float dSh = lumasField(qSh, tLayer, uBass, uMid) * sc;
    float plateShadow = smoothstep(0.011 + px * 2.0, -0.002, dSh);
    col *= 1.0 - plateShadow * (0.28 + 0.14 * u);

    if (d < px * 2.0) {
      float fBin = fft(clamp(0.05 + u * 0.86, 0.02, 0.94));
      float mask = smoothstep(px * 1.15, -px * 0.55, d);

      // Compute exact analytical 2D gradient normal of this plate's contour for razor-sharp bevel lighting!
      float eps = 0.0025;
      float gx = lumasField(qL + vec2(eps, 0.0), tLayer, uBass, uMid) - lumasField(qL - vec2(eps, 0.0), tLayer, uBass, uMid);
      float gy = lumasField(qL + vec2(0.0, eps), tLayer, uBass, uMid) - lumasField(qL - vec2(0.0, eps), tLayer, uBass, uMid);
      vec2 n2 = normalize(vec2(gx, gy) + vec2(1e-5));
      float rimLight = dot(n2, lightDir);

      // Curated museum lacquer surface color with seamless C-infinity periodic azimuth gradient (ZERO branch-cut seam!)
      float angL = atan(qL.y, qL.x);
      float hueU = u * 0.86 + 0.14 * cos(angL - 0.65) + 0.06 * sin(angL * 2.0 + 0.4) - t * 0.03 + fBin * 0.06;
      vec3 basePlate = lumasMuseumPalette(hueU);
      // Subtle deep architectural contrast alternating near-matte velvet and rich lacquer
      float sheen = 0.86 + 0.16 * dot(normalize(qBase + vec2(0.001)), lightDir);
      vec3 plateCol = basePlate * sheen * (0.94 + fBin * 0.24);
      // Subtle satin brushed lacquer micro-texture
      plateCol += (noise(p * 180.0 + fi * 3.7) - 0.5) * 0.018;

      // Razor-sharp 4K beveled CNC-cut acrylic rim catchlight (top-left) & dark anodized shadow bevel (bottom-right)
      float edgeBand = smoothstep(-0.0065, -0.0005, d);
      float specBevel = pow(max(0.0, rimLight), 2.2) * edgeBand;
      float darkBevel = max(0.0, -rimLight) * edgeBand;
      plateCol += vec3(0.42, 0.40, 0.36) * specBevel * 0.65;
      plateCol *= 1.0 - darkBevel * 0.48;
      // Subtle recessed inner contour depth shading toward center
      plateCol *= 0.84 + 0.16 * smoothstep(-0.045, 0.0, d);

      // Polished brushed-brass / obsidian museum focal apex cap on top plate
      if (i == 33) {
        vec3 brass = mix(vec3(0.74, 0.56, 0.24), vec3(0.98, 0.88, 0.58), clamp(0.5 + rimLight * 0.5, 0.0, 1.0));
        plateCol = mix(plateCol, brass, 0.85);
      }

      col = mix(col, plateCol, mask);
    }
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(uv.x, 0.02, 0.96));
    float ly = -0.435 + sp * 0.058;
    float eqM = smoothstep(px * 1.5, px * 0.2, abs(p.y - ly));
    col = mix(col, lumasMuseumPalette(uv.x + t * 0.06) * 1.15, eqM * (0.45 + sp * 0.50));
  }
  gl_FragColor = vec4(clamp(applyStageLight(clamp(col, 0.0, 1.0)), 0.0, 1.0), 1.0);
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
        float bellY = -0.24 + bounce * (0.58 + fBin * 0.42 + uFastTransient * 0.14) + uPunchGroove * 0.14;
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
        float solidBell = smoothstep(0.108, 0.042, bellD) * (1.28 + fBin * 1.40 + uFastTransient * 0.45);
        float rimBell = exp(-abs(bellD - 0.074) * 92.0) * (0.95 + fBin * 0.85 + uPunchGroove * 0.35);
        float core = (solidBell + rimBell) * voxSlice;
        float halo = exp(-bellD * 14.0) * (0.16 + fBin * 0.22 + uFastTransient * 0.10);

        // Thin vertical laser tether dropping from the bell down to its dotted base ring
        vec3 tetherClosest = ro + rd * clamp(dot(vec3(nodePos.x, -0.44 + (bellY + 0.44) * 0.5, nodePos.z) - ro, rd), tStart, tEnd);
        float dTether = length(tetherClosest.xz - nodePos.xz);
        float inSpan = smoothstep(-0.45, -0.42, tetherClosest.y) * smoothstep(bellY + 0.02, bellY - 0.02, tetherClosest.y);
        float tether = exp(-dTether * 150.0) * inSpan * (0.28 + fBin * 0.45 + uFastTransient * 0.25);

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
    float fres = pow(max(1e-5, 1.0 - ndv), 3.2);
    // Warm left & cool right studio specular streak reflections on curved glass
    vec3 refl = reflect(rd, gn);
    float specL = pow(max(dot(refl, normalize(vec3(-0.72, 0.38, 0.58))), 0.0), 36.0);
    float specR = pow(max(dot(refl, normalize(vec3(0.75, 0.46, 0.46))), 0.0), 22.0);
    float domeArc = exp(-abs(gp.y - cyH) * 18.0) * 0.04;
    col += vec3(0.45, 0.62, 0.88) * fres * 0.42;
    col += vec3(0.95, 0.86, 0.76) * specL * 0.58;
    col += vec3(0.76, 0.88, 1.00) * specR * 0.42 + domeArc;
  }

  col = glslSmoothEqOverlay(gl_FragCoord.xy / max(vec2(1.0), uRes), col, vec3(0.24, 0.90, 1.0));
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

  // 13. BIOMORPHIC FROSTED RESIN GALLERY — Raymarched 6-Sculpture Translucent Subsurface Acoustic Gallery
  holoResinVein3d: COMMON_HEADER + `
vec2 sdCapsuleParam(vec3 p, vec3 a, vec3 b, float rA, float rB) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(0.0001, dot(ba, ba)), 0.0, 1.0);
  float rad = mix(rA, rB, h);
  float organicBump = sin(p.x * 16.0 + p.y * 12.0) * cos(p.z * 14.0) * 0.022;
  return vec2(length(pa - ba * h) - rad + organicBump, h);
}

vec2 mapResinGallery(vec3 p) {
  vec2 best = vec2(1e4, 0.0);
  // 1. Glacier Cyan Coral Vein (sub-bass)
  vec3 p0 = p - vec3(-1.32, 0.0, 0.0);
  float d0 = min(sdCapsuleParam(p0, vec3(-0.08,-0.46,0.0), vec3(0.04,0.06,0.05), 0.11, 0.085).x,
                 sdCapsuleParam(p0, vec3(0.04,0.06,0.05), vec3(-0.10,0.48,-0.04), 0.085, 0.05).x);
  if (d0 < best.x) best = vec2(d0, 0.0);
  // 2. Amber-Gold Twisted Spine (bass)
  vec3 p1 = p - vec3(-0.78, 0.0, 0.06);
  p1.xz = rot2(p1.y * 2.2) * p1.xz;
  float d1 = sdCapsuleParam(p1, vec3(0.08,-0.46,0.0), vec3(-0.06,0.42,0.02), 0.10, 0.065).x;
  if (d1 < best.x) best = vec2(d1, 1.0);
  // 3. Electric Violet Sea-Fan Arch (vocal/low-mid)
  vec3 p2 = p - vec3(-0.24, -0.05, -0.04);
  float d2 = length(vec2(length(p2.xy) - 0.28, p2.z)) - 0.075 + sin(p2.x * 18.0 + p2.y * 14.0) * 0.015;
  d2 = max(d2, -p2.y - 0.42);
  if (d2 < best.x) best = vec2(d2, 2.0);
  // 4. Emerald-Mint Spiral Helix (mid) — tapered rounded organic capsule endpoints
  vec3 p3 = p - vec3(0.32, 0.0, 0.04);
  float d3 = min(
    sdCapsuleParam(p3, vec3(-0.07, -0.44, -0.02), vec3(0.08, -0.10, 0.06), 0.088, 0.074).x,
    min(
      sdCapsuleParam(p3, vec3(0.08, -0.10, 0.06), vec3(-0.08, 0.18, -0.05), 0.074, 0.068).x,
      sdCapsuleParam(p3, vec3(-0.08, 0.18, -0.05), vec3(0.03, 0.40, 0.02), 0.068, 0.042).x
    )
  );
  if (d3 < best.x) best = vec2(d3, 3.0);
  // 5. Coral-Rose Root Cluster (high-mid)
  vec3 p4 = p - vec3(0.84, 0.0, -0.04);
  float d4 = min(sdCapsuleParam(p4, vec3(-0.06,-0.46,0.0), vec3(0.04,0.34,0.04), 0.105, 0.055).x,
                 sdCapsuleParam(p4, vec3(0.08,-0.42,-0.02), vec3(-0.08,0.22,0.02), 0.085, 0.045).x);
  if (d4 < best.x) best = vec2(d4, 4.0);
  // 6. Sapphire-Ice Biomorphic Torus (treble/air)
  vec3 p5 = p - vec3(1.36, -0.02, 0.02);
  p5.yz = rot2(0.28) * p5.yz;
  float d5 = length(vec2(length(p5.xy) - 0.22, p5.z)) - 0.088 + sin(atan(p5.y, p5.x) * 6.0) * 0.014;
  if (d5 < best.x) best = vec2(d5, 5.0);
  return best;
}

vec3 calcResinNorm(vec3 p) {
  vec2 e = vec2(0.008, 0.0);
  return normalize(vec3(
    mapResinGallery(p + e.xyy).x - mapResinGallery(p - e.xyy).x,
    mapResinGallery(p + e.yxy).x - mapResinGallery(p - e.yxy).x,
    mapResinGallery(p + e.yyx).x - mapResinGallery(p - e.yyx).x
  ));
}

vec3 resinColor(float id) {
  if (id < 0.5) return vec3(0.14, 0.88, 1.00);
  if (id < 1.5) return vec3(1.00, 0.68, 0.20);
  if (id < 2.5) return vec3(0.68, 0.34, 1.00);
  if (id < 3.5) return vec3(0.18, 0.96, 0.64);
  if (id < 4.5) return vec3(1.00, 0.38, 0.56);
  return vec3(0.32, 0.68, 1.00);
}

void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = fitUv(0.86);
  float yaw = uCam.x * 0.28 + sin(uTime * 0.14) * 0.05;
  float pitch = clamp(0.14 + uCam.y * 0.22, -0.1, 0.48);
  vec3 ro = vec3(sin(yaw) * 3.1, 0.24 + pitch * 1.1, cos(yaw) * 3.1);
  vec3 ta = vec3(0.0, -0.02, 0.0);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.50 * ww);

  // Dark gallery backdrop with subtle architectural matte pegboard depth texture
  float peg = smoothstep(0.16, 0.08, length(fract(uv * 22.0) - 0.5));
  vec3 col = mix(vec3(0.014, 0.016, 0.024), vec3(0.008, 0.009, 0.014), peg * 0.45);

  // Dark satin obsidian gallery plinth table (y = -0.46) with bounce reflections
  float plinthY = -0.46;
  float tPlinth = rd.y < -0.002 ? (plinthY - ro.y) / rd.y : 1e5;
  if (tPlinth > 0.0 && tPlinth < 14.0) {
    vec3 pp = ro + rd * tPlinth;
    vec3 pCol = vec3(0.018, 0.020, 0.028) + fbm(pp.xz * 8.0) * 0.008;
    // Soft colored bounce pools beneath each of the 6 frosted-resin sculptures
    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      float xPos = mix(-1.32, 1.36, fi / 5.0);
      float amp = fft(clamp(0.06 + fi * 0.16, 0.04, 0.92));
      float pool = exp(-dot(pp.xz - vec2(xPos, 0.0), pp.xz - vec2(xPos, 0.0)) * 5.2);
      pCol += resinColor(fi) * pool * (0.20 + amp * 0.55);
    }
    col = mix(col, pCol, exp(-tPlinth * 0.12));
  }

  float t = 0.25;
  bool hit = false;
  float hitId = 0.0;
  for (int i = 0; i < 56; i++) {
    vec3 p = ro + rd * t;
    vec2 h = mapResinGallery(p);
    if (h.x < 0.006) { hit = true; hitId = h.y; break; }
    if (t > 8.5 || t > tPlinth) break;
    t += max(0.015, h.x * 0.78);
  }
  if (hit) {
    vec3 hp = ro + rd * t;
    vec3 n = calcResinNorm(hp);
    float ndv = max(dot(n, -rd), 0.0);
    float fres = pow(1.0 - ndv, 3.0);
    float amp = fft(clamp(0.06 + hitId * 0.16, 0.04, 0.92));
    float surge = exp(-pow(fract(hp.y * 1.1 - uTime * 0.38 + hitId * 0.21) - 0.5, 2.0) * 16.0);
    float energy = 0.28 + amp * 1.05 + surge * (0.85 + uBass * 0.45);
    vec3 tint = resinColor(hitId);
    // Frosted-resin subsurface milky-white core + soft satin edge glow
    vec3 sss = mix(tint, vec3(0.96, 0.98, 1.0), smoothstep(0.32, 0.95, pow(ndv, 1.35) * energy));
    vec3 mat = vec3(0.06, 0.07, 0.09) * 0.45 + sss * energy * (0.38 + 0.65 * pow(ndv, 1.2));
    mat += tint * fres * (0.45 + amp * 0.45);
    col = mat;
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(suv.x, 0.02, 0.96));
    col += mix(vec3(0.22, 0.88, 1.0), vec3(0.98, 0.48, 0.65), suv.x) * exp(-abs(uv.y - (-0.42 + sp * 0.07)) * 185.0) * (0.26 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.06) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 14. LIQUID LASER EL PAINT · ELECTROLUMINESCENT COUPE — True 3D Raymarched Hypercar, 3D EL Chevrons & Garage Grating Studio
  holoLiquidLaserCar3d: COMMON_HEADER + `
float elSmin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float elSmax(float a, float b, float k) {
  return -elSmin(-a, -b, k);
}
float sdElBox2D(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
float sdElBox3(vec3 p, vec3 b) {
  vec3 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, max(d.y, d.z)), 0.0);
}
// Local 3D Hypercar Coords: X = length (-1.12 nose .. +1.10 tail), Y = up (0 = grating floor), Z = half-width (±0.50)
vec2 mapLaserCoupe(vec3 p) {
  vec3 q = vec3(p.x, p.y, abs(p.z));
  float fArch = exp(-pow((p.x + 0.65) * 3.8, 2.0));
  float rArch = exp(-pow((p.x - 0.64) * 3.5, 2.0));
  float noseT = smoothstep(-1.14, -0.76, p.x);
  float tailT = smoothstep(1.13, 0.86, p.x);
  // Hourglass hypercar door pinch + muscular front/rear wheel arches
  float doorPinch = -0.028 * exp(-pow(p.x * 2.1, 2.0));
  float halfW = (0.445 + doorPinch + 0.048 * fArch + 0.062 * rArch) * mix(0.62, 1.0, noseT) * mix(0.84, 1.0, tailT);
  halfW -= max(0.0, p.y - 0.27) * 0.36;

  // Low wedge hypercar hood + aggressive fender ridges + sculpted Kammback tail
  float wedgeTop = mix(0.135, 0.295, smoothstep(-1.10, -0.34, p.x));
  float fenderCrease = 0.032 * exp(-pow((q.z - 0.34) * 9.0, 2.0)) * (fArch + rArch * 1.15);
  float aftDeck = mix(0.325, 0.295, smoothstep(0.38, 1.08, p.x)) + 0.032 * smoothstep(0.88, 1.06, p.x);
  float lowerTop = (p.x < -0.34 ? wedgeTop : aftDeck) + fenderCrease;

  // Wrap-around fighter-jet teardrop glass canopy dome (x: -0.46 .. +0.58)
  float cabU = clamp((p.x + 0.44) / 1.02, 0.0, 1.0);
  float cabTop = 0.285 + 0.225 * sin(pow(cabU, 0.74) * 3.14159265);
  float cabW = (0.34 - 0.06 * cabU) - max(0.0, p.y - 0.30) * 0.44;
  float dCab = max(max(p.y - cabTop, 0.24 - p.y), max(q.z - cabW, max(-0.46 - p.x, p.x - 0.58))) - 0.024;

  float floorY = 0.068 + 0.024 * smoothstep(0.76, 1.08, p.x);
  float dBody = max(max(p.y - lowerTop, floorY - p.y), max(q.z - halfW, abs(p.x + 0.01) - 1.09)) - 0.026;
  float body = elSmin(dBody, dCab, 0.044);

  // Front aero chin blade + side carbon rocker blades + rear diffuser strakes
  float chin = sdElBox3(vec3(p.x + 1.02, p.y - 0.060, q.z), vec3(0.09, 0.008, 0.42 * mix(0.65, 1.0, noseT)));
  float rocker = sdElBox3(vec3(p.x, p.y - 0.064, q.z - 0.445), vec3(0.44, 0.010, 0.022));
  body = min(body, min(chin, rocker));

  // Subtractive 3D wheel wells
  float wellF = max(length(vec2(p.x + 0.65, p.y - 0.176)) - 0.200, 0.31 - q.z);
  float wellR = max(length(vec2(p.x - 0.64, p.y - 0.186)) - 0.212, 0.32 - q.z);
  body = elSmax(body, -min(wellF, wellR), 0.015);

  // Four True 3D Forged Wheels & Tires (matId = 2.0 tire, 3.0 EL-rimmed forged wheel)
  bool isF = abs(p.x + 0.65) < abs(p.x - 0.64);
  vec2 wxy = isF ? vec2(p.x + 0.65, p.y - 0.175) : vec2(p.x - 0.64, p.y - 0.185);
  float wRad = isF ? 0.175 : 0.186;
  float wZ = q.z - (isF ? 0.420 : 0.436);
  float rCyl = length(wxy);
  float dTire = max(rCyl - wRad, abs(wZ) - 0.066) - 0.011;
  float dish = smoothstep(0.0, wRad * 0.74, rCyl) * 0.018;
  float dRim = max(rCyl - wRad * 0.73, abs(wZ - 0.016 + dish) - 0.042);
  dTire = max(dTire, -max(rCyl - wRad * 0.70, wZ - 0.022));

  // Flush wrap-around tinted canopy glass (matId = 1.0)
  bool isCanopyGlass = p.y > 0.315 && p.x > -0.42 && p.x < 0.48 && (q.z > 0.22 || p.x < -0.06 || p.x > 0.22) && (p.y < cabTop - 0.018 || p.x < -0.08);
  vec2 res = vec2(body, isCanopyGlass ? 1.0 : 0.0);
  if (dTire < res.x) res = vec2(dTire, 2.0);
  if (dRim < res.x + 0.004 && rCyl < wRad * 0.73 && abs(wZ) < 0.075) res = vec2(min(res.x, dRim), 3.0);
  return res;
}
vec3 calcLaserCoupeNorm(vec3 p) {
  vec2 e = vec2(0.0032, 0.0);
  return normalize(vec3(
    mapLaserCoupe(p + e.xyy).x - mapLaserCoupe(p - e.xyy).x,
    mapLaserCoupe(p + e.yxy).x - mapLaserCoupe(p - e.yxy).x,
    mapLaserCoupe(p + e.yyx).x - mapLaserCoupe(p - e.yyx).x
  ));
}
vec3 evalGarageTubes(vec3 dir) {
  vec3 env = mix(vec3(0.018, 0.024, 0.036), vec3(0.005, 0.007, 0.012), clamp(dir.y * 1.5, 0.0, 1.0));
  if (dir.y > 0.05) {
    vec2 cUv = dir.xz / max(0.12, dir.y);
    // Linear cyan-white cleanroom LED light tubes in dark garage ceiling
    float tubes = exp(-abs(fract(cUv.y * 0.75 + 0.5) - 0.5) * 18.0) * smoothstep(2.2, 1.4, abs(cUv.x)) * smoothstep(1.8, 1.2, abs(cUv.y));
    env += vec3(0.72, 0.92, 1.0) * tubes * 1.45 * smoothstep(0.05, 0.24, dir.y);
  }
  return env;
}

void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = fitUv(0.84);
  vec3 elCyan = vec3(0.04, 0.92, 1.00);
  vec3 elHot  = vec3(0.86, 0.99, 1.00);

  // Dynamic 3/4 Opposing Studio Camera Orbiting the 3D Electroluminescent Hypercar
  float yaw = -0.82 + uCam.x * 0.85 + sin(uTime * 0.19) * 0.20;
  float pitch = clamp(0.16 + uCam.y * 0.18, 0.05, 0.42);
  float dist = 2.50;
  vec3 ta = vec3(-0.02, 0.23, 0.0);
  vec3 ro = ta + vec3(cos(yaw) * dist, pitch * 1.52, sin(yaw) * dist);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.62 * ww);

  vec3 col = evalGarageTubes(rd);
  col += elCyan * exp(-abs(rd.y - 0.04) * 5.0) * (0.06 + uEnergy * 0.10);

  // Raymarch True 3D Fastback Hypercar SDF
  float tFloor = rd.y < -0.001 ? (-ro.y / rd.y) : 1e5;
  float rt = 0.25;
  bool hit = false;
  float matId = 0.0;
  for (int i = 0; i < 58; i++) {
    vec3 hp = ro + rd * rt;
    vec2 d = mapLaserCoupe(hp);
    if (d.x < 0.0026) { hit = true; matId = d.y; break; }
    if (rt > 6.5 || (tFloor > 0.0 && rt > tFloor)) break;
    rt += max(0.010, d.x * 0.80);
  }

  vec3 keyL = normalize(vec3(0.42, 0.88, 0.32));
  vec3 fillL = normalize(vec3(-0.62, 0.50, -0.58));

  if (hit) {
    vec3 hp = ro + rd * rt;
    vec3 n = calcLaserCoupeNorm(hp);
    float ndv = max(dot(n, -rd), 0.0);
    float fres = pow(1.0 - ndv, 3.8);
    vec3 refl = reflect(rd, n);
    vec3 tubeRefl = evalGarageTubes(refl);
    float ndl = max(dot(n, keyL), 0.0);
    float ndf = max(dot(n, fillL), 0.0);
    float spec = pow(max(dot(refl, keyL), 0.0), 76.0);

    if (matId > 2.5) {
      // 3D Concave Forged Wheel with Pulsing Concentric Electroluminescent Rim Rings & 5-Twin Spokes
      bool isF = abs(hp.x + 0.65) < abs(hp.x - 0.64);
      vec2 wxy = isF ? vec2(hp.x + 0.65, hp.y - 0.175) : vec2(hp.x - 0.64, hp.y - 0.185);
      float rW = length(wxy);
      float ang = atan(wxy.y, wxy.x);
      float spokes = smoothstep(0.22, 0.60, abs(cos((ang - uFlow * 4.2) * 5.0))) * smoothstep(0.028, 0.045, rW);
      vec3 rimCol = vec3(0.08, 0.10, 0.14) * (0.4 + ndl * 0.9) + tubeRefl * 0.45 * spokes;
      float segArc = smoothstep(0.10, 0.45, cos(ang * 3.0 + uTime * 2.4 * (isF ? 1.0 : -1.0)));
      float outerEl = exp(-abs(rW - (isF ? 0.122 : 0.130)) * 165.0) * (0.45 + 0.55 * segArc);
      float hubEl = exp(-abs(rW - 0.044) * 155.0);
      rimCol += elCyan * outerEl * (1.15 + uBass * 1.35) + vec3(0.14, 0.72, 1.0) * hubEl * (0.75 + uMid * 0.95);
      col = rimCol;
    } else if (matId > 1.5) {
      // Low-profile performance tire tread & sidewall
      col = vec3(0.018, 0.020, 0.026) * (0.45 + ndl * 0.8 + ndf * 0.35) + tubeRefl * fres * 0.16;
    } else if (matId > 0.5) {
      // Dark Smoked Fighter-Canopy Glass reflecting linear ceiling LED tubes
      col = mix(vec3(0.010, 0.015, 0.024), tubeRefl * 1.25 + elCyan * 0.08, 0.26 + fres * 0.72) + vec3(1.0) * spec * 1.35;
    } else {
      // Satin-Gunmetal Metallic Bodywork + 3D Body-Contoured Electroluminescent Liquid-Laser Chevron Array!
      vec3 gunmetal = vec3(0.052, 0.062, 0.082) * (0.32 + ndl * 1.05 + ndf * 0.48);
      gunmetal = mix(gunmetal, tubeRefl * 1.15, 0.10 + fres * 0.58) + vec3(0.85, 0.95, 1.0) * spec * 0.95;

      // 8 Razor-Sharp 28° Forward-Swept 3D Door & Quarter-Panel EL Chevrons (mapped cleanly on both 3D flanks!)
      float flankMask = smoothstep(0.32, 0.38, abs(hp.z)) * smoothstep(0.42, 0.38, abs(hp.x)) * smoothstep(0.08, 0.10, hp.y) * smoothstep(0.31, 0.28, hp.y);
      float elTotal = 0.0;
      float elHalo = 0.0;
      if (abs(hp.z) > 0.30 && abs(hp.x) < 0.46) {
        vec2 dp = vec2(hp.x, hp.y - 0.195);
        for (int i = 0; i < 8; i++) {
          float fi = float(i);
          float u = fi / 7.0;
          vec2 lp = dp - vec2(mix(-0.33, 0.33, u), 0.0);
          vec2 sp = vec2(lp.x + lp.y * 0.54, lp.y);
          float dBar = sdElBox2D(sp, vec2(0.018, 0.068));
          float fBin = fft(clamp(0.04 + u * 0.86, 0.02, 0.94));
          float sweep = 0.5 + 0.5 * sin(uTime * 2.6 - fi * 0.62);
          float en = smoothstep(0.12, 0.66, fBin * 1.22 + sweep * 0.42 + uBass * 0.40);
          elTotal += smoothstep(0.004, -0.002, dBar) * flankMask * en * (0.95 + fBin * 1.15);
          elHalo += exp(-max(0.0, dBar) * 38.0) * flankMask * en * 0.22;
        }
        // Upper/lower 3D door EL laser rails + carbon rocker-skirt EL plasma strip
        float topRail = smoothstep(0.004, -0.002, sdElBox2D(dp - vec2(0.0, 0.082), vec2(0.37, 0.004))) * smoothstep(0.32, 0.38, abs(hp.z));
        float botRail = smoothstep(0.004, -0.002, sdElBox2D(dp - vec2(0.0, -0.082), vec2(0.37, 0.004))) * smoothstep(0.32, 0.38, abs(hp.z));
        elTotal += max(topRail, botRail) * (0.65 + uBass * 0.85);
      }
      // Lower rocker-skirt EL bar & twin hood chevron pinstripes visible from 3/4 front!
      float skirtEl = exp(-abs(hp.y - 0.072) * 140.0) * smoothstep(0.41, 0.445, abs(hp.z)) * smoothstep(0.46, 0.40, abs(hp.x));
      float hoodEl = exp(-abs(abs(hp.z) - (0.14 + (hp.x + 1.0) * 0.16)) * 130.0) * smoothstep(-1.02, -0.92, hp.x) * smoothstep(-0.38, -0.48, hp.x) * step(0.14, hp.y);
      elTotal += (skirtEl + hoodEl * 0.85) * (0.60 + uEnergy * 0.85 + uBass * 0.55);

      gunmetal += mix(elCyan, elHot, clamp(elTotal * 0.55, 0.0, 1.0)) * elTotal * 1.65 + elCyan * elHalo;

      // Aggressive Cyber-Laser DRL Headlight Blades & Full-Width Rear Laser Lightbar
      float frontBlade = exp(-abs(hp.y - (0.175 + abs(hp.z) * 0.06)) * 115.0) * smoothstep(-0.98, -1.06, hp.x) * smoothstep(0.16, 0.22, abs(hp.z)) * smoothstep(0.41, 0.38, abs(hp.z));
      float rearBlade = exp(-abs(hp.y - 0.285) * 110.0) * smoothstep(1.01, 1.07, hp.x) * smoothstep(0.44, 0.40, abs(hp.z));
      gunmetal += vec3(0.82, 0.97, 1.0) * frontBlade * (1.7 + uBass * 1.3);
      gunmetal += vec3(1.0, 0.12, 0.26) * rearBlade * (1.7 + uBass * 1.2);
      col = gunmetal;
    }
  } else if (tFloor > 0.0 && tFloor < 18.0) {
    // Metallic Garage Grating Studio Floor with True 3D Car AO Shadow & Cyan EL Underbody Bounce!
    vec3 fp = ro + rd * tFloor;
    float grateX = step(0.16, fract(fp.x * 11.0));
    float grateZ = step(0.16, fract(fp.z * 11.0));
    float grate = 0.72 + 0.28 * grateX * grateZ;
    float dCar = mapLaserCoupe(vec3(fp.x, 0.085, fp.z)).x;
    float ao = smoothstep(-0.02, 0.32, dCar);
    float tireAO = smoothstep(0.04, 0.19, length(vec2(fp.x + 0.65, abs(fp.z) - 0.420)))
                 * smoothstep(0.04, 0.20, length(vec2(fp.x - 0.64, abs(fp.z) - 0.436)));

    vec3 reflDir = vec3(rd.x, -rd.y, rd.z);
    vec3 fCol = (vec3(0.012, 0.016, 0.024) + evalGarageTubes(reflDir) * 0.22) * grate * (0.16 + 0.84 * ao * (0.25 + 0.75 * tireAO));

    // Vivid Cyan EL Flank & Underbody Phosphor Bounce pooling through metallic grating
    float flankPool = exp(-pow(abs(fp.z) - 0.46, 2.0) * 14.0) * exp(-fp.x * fp.x * 1.8);
    float underPool = exp(-dot(fp.xz * vec2(0.8, 1.6), fp.xz * vec2(0.8, 1.6)) * 1.6);
    fCol += elCyan * (flankPool * (0.38 + uEnergy * 0.65) + underPool * (0.22 + uBass * 0.45)) * grate;
    fCol += vec3(0.80, 0.96, 1.0) * exp(-length(fp.xz - vec2(-1.30, 0.0)) * 2.6) * (0.20 + uBass * 0.30);
    fCol += vec3(1.0, 0.14, 0.28) * exp(-length(fp.xz - vec2(1.30, 0.0)) * 2.6) * (0.20 + uBass * 0.30);
    col = mix(col, fCol, exp(-tFloor * 0.09));
  }

  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(suv.x, 0.02, 0.96));
    col += elCyan * exp(-abs(suv.y - (0.065 + sp * 0.075)) * 195.0) * smoothstep(0.08, 0.14, suv.x) * smoothstep(0.92, 0.86, suv.x) * (0.34 + sp * 0.65);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.06) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 42. LUMINOUS VOXEL TIDE · 3D LED CURTAIN — Wide Panoramic Suspended LED-Strand Light Swells & Starlight Rain
  holoVoxelTide3d: COMMON_HEADER + VOXEL_STRAND_GLSL + `
void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / max(1.0, uRes.y);
  float t = uTime;
  vec3 ro, rd;
  float spanX;
  vxSetupCamera(ro, rd, spanX, 0.24, 2.75);

  vec3 col = vxBackdrop(uv, vec3(0.010, 0.011, 0.032), vec3(0.05, 0.06, 0.18));
  float pitchX = 0.088;
  float pitchY = 0.056;
  float spanY = 0.92;
  float spanZ = 1.28;

  vec3 accum = vec3(0.0);
  float trans = 1.0;
  float invRdZ = 1.0 / (abs(rd.z) < 0.001 ? -0.001 : rd.z);
  float flow = t * 0.68 + uFlow * 0.34;

  // 18 staggered analytical depth planes of vertical micro-LED strands spanning the full horizontal viewport
  for (int i = 0; i < 18; i++) {
    float fi = float(i) / 17.0;
    float zk = mix(spanZ, -spanZ, fi);
    float tHit = (zk - ro.z) * invRdZ;
    if (tHit <= 0.15) continue;

    vec3 hp = ro + rd * tHit;
    if (abs(hp.x) > spanX + 0.14 || abs(hp.y) > spanY + 0.12) continue;

    // Seamless organic horizontal feather (zero box wall or rectangular border)
    float edgeX = smoothstep(spanX + 0.04, spanX * 0.56, abs(hp.x));
    float edgeY = smoothstep(spanY + 0.04, spanY * 0.68, abs(hp.y));
    float edgeFade = edgeX * edgeY;
    if (edgeFade < 0.008) continue;

    // Per-plane golden-ratio sub-pitch stagger breaks orthogonal grid lock and eliminates crosshair moire
    float stagX = (fract(float(i) * 0.618034) - 0.5) * pitchX;
    float stagY = (fract(float(i) * 0.381966) - 0.5) * pitchY;
    float nx = floor((hp.x - stagX) / pitchX + 0.5) * pitchX + stagX;
    float ny = floor((hp.y - stagY) / pitchY + 0.5) * pitchY + stagY;
    vec3 node = vec3(nx, ny, zk);

    float uFreq = clamp((nx / (spanX * 2.0)) + 0.5, 0.02, 0.96);
    float spec = fft(uFreq);

    // Sculpted 3D billowing light waves (upper tide + lower swell) separated by dark atmospheric canyon
    float turb = vxGyroid(vec3(nx * 1.45 - flow * 0.42, ny * 1.75, zk * 1.35 + flow * 0.28));
    float crestTop = 0.46 + 0.19 * sin(nx * 1.35 - flow * 0.85 + zk * 1.15) + 0.10 * cos(zk * 1.9 - flow * 0.52) + (turb - 0.5) * 0.24;
    float crestBot = -0.46 + 0.19 * cos(nx * 1.25 + flow * 0.78 - zk * 1.25) + 0.10 * sin(nx * 2.1 + zk * 1.4) - (turb - 0.5) * 0.24;

    // Crisp translucent wave-shell envelopes (only crest bands & vortices ignite so dark 3D depth shines through!)
    float bandW = 0.135 + uBass * 0.055 + spec * 0.075;
    float upperWave = exp(-pow((ny - crestTop) / bandW, 2.0)) * (0.72 + 0.28 * smoothstep(crestTop - 0.15, crestTop + 0.12, ny));
    float lowerWave = exp(-pow((ny - crestBot) / bandW, 2.0)) * (0.72 + 0.28 * smoothstep(crestBot + 0.15, crestBot - 0.12, ny));

    // Swirling horizontal S-curve central vortex filament bridging upper and lower LED swells
    float vortexY = sin(nx * 1.15 - flow * 0.72) * 0.22 + cos(zk * 1.55 + flow * 0.48) * 0.12;
    float vortexZ = sin(nx * 0.95 + flow * 0.58) * 0.58;
    float dVortex = length(vec2((ny - vortexY) * 1.35, (zk - vortexZ) * 0.85));
    float bridge = exp(-dVortex * dVortex * (7.5 - uMid * 2.4)) * (0.55 + 0.45 * turb);

    // Cascading fine diamond stardust sparks trickling down vertical LED strands
    float colIdx = floor((nx - stagX) / pitchX + 0.5);
    float rowIdx = floor((ny - stagY + t * 0.46) / (pitchY * 1.8));
    float sparkHash = hash(vec2(colIdx * 1.73 + float(i) * 19.3, rowIdx * 2.17));
    float rain = smoothstep(0.945 - uHigh * 0.055, 0.996, sparkHash) * (0.48 + uHigh * 0.82);

    float rawField = max(max(upperWave, lowerWave), bridge * 0.92) * (0.78 + spec * 0.48 + uEnergy * 0.22 + uPunchGroove * 0.24 + uFastTransient * 0.20);
    float energyField = clamp(pow(max(1e-5, smoothstep(0.14, 1.08, rawField)), 1.35) * 1.12 + rain * (0.72 + uFastTransient * 0.35), 0.0, 1.25);

    // Electric periwinkle-cobalt -> violet-lavender -> incandescent ice-white peaks matching physical LED optics
    vec3 colLo = mix(vec3(0.18, 0.34, 0.98), vec3(0.52, 0.34, 1.00), clamp(0.5 + 0.5 * sin(nx * 0.85 + zk * 1.1 + t * 0.32), 0.0, 1.0));
    vec3 colHi = mix(vec3(0.80, 0.88, 1.00), vec3(0.96, 0.95, 1.00), clamp(turb, 0.0, 1.0));
    float depthFade = mix(1.08, 0.28, fi);

    vec3 contrib = vxShadeBead(hp, node, tHit, 2.75, energyField, colLo, colHi, edgeFade, depthFade);
    accum += contrib * trans;
    trans *= (1.0 - clamp(energyField * 0.055 * edgeFade, 0.0, 0.22));
  }

  col += accum * 0.74;
  col += vec3(0.20, 0.26, 0.78) * exp(-length(uv * vec2(0.55, 1.25)) * 2.6) * (0.04 + uPunchGroove * 0.08);

  col = glslSmoothEqOverlay(suv, col, vec3(0.76, 0.84, 1.0));
  gl_FragColor = vec4(acesToneMap(col * 1.06) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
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

  // 44. SOLAR CORONA LATTICE · AMBER & VIOLET LED — Horizontal Volumetric Aurora Drapes & Warm Gold-Rose LED Strands
  holoVoxelAurora3d: COMMON_HEADER + VOXEL_STRAND_GLSL + `
void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / max(1.0, uRes.y);
  float t = uTime;
  vec3 ro, rd;
  float spanX;
  vxSetupCamera(ro, rd, spanX, 0.24, 2.74);

  vec3 col = vxBackdrop(uv, vec3(0.018, 0.008, 0.022), vec3(0.14, 0.05, 0.10));
  float pitchX = 0.086;
  float pitchY = 0.056;
  float spanY = 0.92;
  float spanZ = 1.28;

  vec3 accum = vec3(0.0);
  float trans = 1.0;
  float invRdZ = 1.0 / (abs(rd.z) < 0.001 ? -0.001 : rd.z);
  float flow = t * 0.62 + uFlow * 0.30;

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

    // Sweeping dual-tier horizontal 3D aurora-curtain folds undulating cleanly in depth (Z)
    float foldZ1 = sin(nx * 1.15 - flow * 0.78) * 0.58 + cos(nx * 2.05 + flow * 0.44) * 0.20;
    float foldZ2 = cos(nx * 0.96 + flow * 0.64) * 0.64 - 0.10;
    float curtain1 = exp(-pow((zk - foldZ1) / 0.26, 2.0));
    float curtain2 = exp(-pow((zk - foldZ2) / 0.28, 2.0));

    // Tall vertical solar-corona plasma plumes rising across the full vertical height of the LED matrix
    float gField = vxGyroid(vec3(nx * 1.55 - flow * 0.34, ny * 1.35 - flow * 0.66, zk * 1.35));
    float baseLine1 = -0.34 + 0.18 * sin(nx * 1.35 + flow * 0.72) + (gField - 0.5) * 0.20;
    float baseLine2 =  0.14 + 0.18 * cos(nx * 1.12 - flow * 0.58) - (gField - 0.5) * 0.18;
    float plumeH = 0.44 + spec * 0.48 + uBass * 0.20;
    float drape1 = smoothstep(baseLine1 - 0.22, baseLine1 + 0.04, ny) * exp(-pow(max(0.0, ny - baseLine1) / plumeH, 1.45));
    float drape2 = smoothstep(baseLine2 - 0.20, baseLine2 + 0.05, ny) * exp(-pow(max(0.0, ny - baseLine2) / (plumeH * 0.88), 1.50));
    float ribCrest = max(exp(-pow((ny - baseLine1) / 0.12, 2.0)), exp(-pow((ny - baseLine2) / 0.11, 2.0)) * 0.92);

    // Expanding radial champagne-gold bass ripple shell + rising golden stardust embers along vertical strands
    float rad3 = length(vec3(nx * 0.55, ny * 1.05, zk * 0.72));
    float pulseRing = exp(-pow((rad3 - fract(t * 0.30 + uBass * 0.14) * 1.75) / 0.13, 2.0)) * (0.34 + uBass * 0.68);
    float colIdx = floor((nx - stagX) / pitchX + 0.5);
    float rowIdx = floor((ny - stagY - t * 0.42) / (pitchY * 1.9));
    float embers = smoothstep(0.955 - uHigh * 0.04, 0.996, hash(vec2(colIdx * 1.87 + float(i) * 15.1, rowIdx * 2.13))) * (0.52 + uHigh * 0.75);

    float cVal1 = curtain1 * max(drape1 * (0.78 + 0.48 * gField), exp(-pow((ny - baseLine1) / 0.12, 2.0)));
    float cVal2 = curtain2 * max(drape2 * (0.76 + 0.46 * gField), exp(-pow((ny - baseLine2) / 0.12, 2.0))) * 0.90;
    float rawVal = (max(cVal1, cVal2) * 1.18 + ribCrest * max(curtain1, curtain2) * 0.35 + pulseRing * 0.58) * (0.86 + spec * 0.52);
    float val = clamp(pow(smoothstep(0.11, 1.02, rawVal), 1.24) * 1.22 + embers * 0.68, 0.0, 1.30);

    // Twilight royal amethyst base -> molten rose-coral midtones -> bright champagne-gold & ivory solar crests
    float hMix = clamp((ny + 0.62) / 1.32, 0.0, 1.0);
    vec3 colLo = mix(vec3(0.62, 0.22, 1.00), vec3(1.00, 0.38, 0.46), smoothstep(0.08, 0.62, hMix));
    vec3 colHi = mix(vec3(1.00, 0.76, 0.30), vec3(1.00, 0.97, 0.86), smoothstep(0.24, 0.86, hMix + spec * 0.22));
    float depthFade = mix(1.12, 0.32, fi);

    vec3 contrib = vxShadeBead(hp, node, tHit, 2.74, val, colLo, colHi, edgeFade, depthFade);
    accum += contrib * trans;
    trans *= (1.0 - clamp(val * 0.052 * edgeFade, 0.0, 0.22));
  }

  col += accum * 0.94;
  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(suv.x, 0.02, 0.96));
    col += vec3(1.0, 0.78, 0.42) * exp(-abs(suv.y - (0.055 + sp * 0.065)) * 210.0) * smoothstep(0.06, 0.14, suv.x) * smoothstep(0.94, 0.86, suv.x) * (0.28 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.08) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,

  // 45. HARMONIC TORUS FIELD · 3D VOXEL MATRIX — Colliding Stereo Acoustic Interference Shells in Suspended Micro-LEDs
  holoVoxelPulse3d: COMMON_HEADER + VOXEL_STRAND_GLSL + `
void main() {
  vec2 suv = gl_FragCoord.xy / uRes;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / max(1.0, uRes.y);
  float t = uTime;
  vec3 ro, rd;
  float spanX;
  vxSetupCamera(ro, rd, spanX, 0.26, 2.78);

  vec3 col = vxBackdrop(uv, vec3(0.004, 0.018, 0.024), vec3(0.03, 0.11, 0.14));
  float pitchX = 0.088;
  float pitchY = 0.056;
  float spanY = 0.92;
  float spanZ = 1.28;

  vec3 accum = vec3(0.0);
  float trans = 1.0;
  float invRdZ = 1.0 / (abs(rd.z) < 0.001 ? -0.001 : rd.z);
  float flow = t * 0.84 + uFlow * 0.40;

  // Twin stereo acoustic emitter foci spread horizontally across the panoramic LED volume
  float focusOff = spanX * 0.34;
  vec3 fL = vec3(-focusOff, sin(flow * 0.62) * 0.16, cos(flow * 0.48) * 0.30);
  vec3 fR = vec3( focusOff, -sin(flow * 0.62) * 0.16, -cos(flow * 0.48) * 0.30);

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

    // Expanding 3D spherical interference wavefront shells colliding from stereo left & right nodes
    float dL = length(node - fL);
    float dR = length(node - fR);
    float waveL = pow(0.5 + 0.5 * sin(dL * 7.2 - flow * 2.6), 5.2) * exp(-dL * 0.62);
    float waveR = pow(0.5 + 0.5 * sin(dR * 7.2 - flow * 2.6 + 1.1), 5.2) * exp(-dR * 0.62);

    // Sculpted rotating 3D harmonic torus ring suspended in the center between emitters
    vec3 tp = node;
    tp.xz = rot2(flow * 0.36) * tp.xz;
    tp.xy = rot2(0.36 * sin(flow * 0.28) + 0.24) * tp.xy;
    float torR = 0.60 + uBass * 0.14;
    float dTorus = abs(length(vec2(length(tp.xz) - torR, tp.y * 1.25)) - (0.075 + uMid * 0.045));
    float torus = exp(-dTorus * 15.0);

    // Constructive interference bursts brighter where stereo wavefronts intersect
    float interf = (waveL + waveR) * 0.72 + (waveL * waveR) * 1.85;
    float rawVal = max(interf, torus * 1.05) * (0.80 + spec * 0.52 + uEnergy * 0.24);
    float val = clamp(pow(smoothstep(0.14, 1.06, rawVal), 1.32) * 1.18, 0.0, 1.25);

    // Bioluminescent emerald-teal on left emitter, ultraviolet on right, ice-mint white on constructive nodes
    float lr = clamp((nx / (spanX * 1.10)) + 0.5, 0.0, 1.0);
    vec3 colLo = mix(vec3(0.06, 0.88, 0.74), vec3(0.58, 0.32, 1.00), lr);
    vec3 colHi = mix(vec3(0.76, 1.00, 0.96), vec3(0.92, 0.88, 1.00), lr);
    float depthFade = mix(1.08, 0.28, fi);

    vec3 contrib = vxShadeBead(hp, node, tHit, 2.78, val, colLo, colHi, edgeFade, depthFade);
    accum += contrib * trans;
    trans *= (1.0 - clamp(val * 0.052 * edgeFade, 0.0, 0.22));
  }

  col += accum * 0.78;
  if (uShowEqLine > 0.5) {
    float sp = fft(clamp(suv.x, 0.02, 0.96));
    col += mix(vec3(0.18, 0.94, 0.82), vec3(0.68, 0.48, 1.0), suv.x) * exp(-abs(suv.y - (0.055 + sp * 0.065)) * 210.0) * smoothstep(0.06, 0.14, suv.x) * smoothstep(0.94, 0.86, suv.x) * (0.28 + sp * 0.55);
  }
  gl_FragColor = vec4(acesToneMap(col * 1.08) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}
`,
  // =========================================================================
  // NEON HORIZON HIGHWAY — 1:1 4K Raymarched Cyberpunk Canyon & Analytical Neon Road
  // True 3D occluded cyan/magenta wireframe mountain canyons, warm peach-gold outer
  // rails, violet perspective shoulder grid, blazing ice-cyan inner lanes, hot-magenta
  // center dashes, glossy wet-asphalt neon reflections & starry twilight violet sky.
  // =========================================================================
  neonHighway: COMMON_HEADER + `
float nhRidged2(vec2 p) {
  float v = 0.0, a = 0.64, w = 1.0;
  mat2 m = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 2; i++) {
    float n = 1.0 - abs(noise(p) * 2.0 - 1.0);
    n = n * n * w;
    w = clamp(n * 1.75, 0.0, 1.0);
    v += n * a;
    p = m * p * 2.04 + vec2(3.7, 1.9);
    a *= 0.48;
  }
  return v;
}

float nhCanyonHeight(vec2 xz, float audioLift) {
  float ax = abs(xz.x);
  float bank = smoothstep(1.38, 4.6, ax);
  if (bank <= 0.0001) return 0.0;
  float farClimb = 1.0 + smoothstep(3.0, 9.5, ax) * 0.85;
  float rMain = nhRidged2(xz * vec2(0.20, 0.16) + vec2(1.4, 0.0));
  float macroWave = 0.76 + 0.30 * sin(xz.y * 0.22 + sign(xz.x) * 1.1) * cos(xz.x * 0.26);
  return (rMain * 2.15) * bank * farClimb * macroWave * (1.0 + audioLift * 0.24);
}

float nhCanyonHeightAt(vec2 xz, float audioLift, float distT) {
  float taper = smoothstep(27.5, 11.5, distT);
  if (taper <= 0.0001) return 0.0;
  return nhCanyonHeight(xz, audioLift) * taper;
}

vec3 nhNeonBeam(float dist, float coreW, vec3 coreCol, vec3 glowCol, vec3 bloomCol, float px) {
  float core = smoothstep(coreW + px * 1.3, coreW * 0.25, dist);
  float innerGlow = exp(-dist / max(px * 1.8, coreW * 2.5));
  float wideBloom = exp(-dist / max(0.016, coreW * 11.5));
  return coreCol * core * 1.45 + glowCol * innerGlow * 0.92 + bloomCol * wideBloom * 0.30;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float aspect = uRes.x / max(1.0, uRes.y);
  float px = 1.15 / max(320.0, min(uRes.x, uRes.y));

  // Camera framing matching reference photo 1:1 (vanishing point slightly above vertical center)
  float hzY = 0.565 + uCam.y * 0.06;
  float camX = uCam.x * 0.22;
  float camH = 1.34;
  float fov = 1.44;
  float scroll = uFlow * 4.4 + uTime * 0.4;

  // 1. Deep Velvet Cosmic-Indigo Twilight Sky + Crisp Twinkling Starfield + Luminous Horizon Haze
  float skyT = clamp((uv.y - (hzY - 0.04)) / max(0.01, 1.0 - (hzY - 0.04)), 0.0, 1.0);
  vec3 col = mix(vec3(0.32, 0.085, 0.50), vec3(0.040, 0.012, 0.105), pow(skyT, 0.62));
  col = mix(col, vec3(0.020, 0.008, 0.062), smoothstep(0.55, 1.0, skyT));

  // Crisp pinpoint twilight stars in upper canopy
  vec3 stars = starField(vec2((uv.x - 0.5) * aspect, uv.y) * 1.05);
  col += stars * smoothstep(hzY + 0.02, hzY + 0.36, uv.y) * 0.85;

  // Radiant violet-magenta atmospheric horizon bloom right at the vanishing point
  vec2 vpDelta = vec2((uv.x - 0.5) * aspect * 0.72, (uv.y - hzY) * 1.65);
  float vpBloom = exp(-dot(vpDelta, vpDelta) * 5.2);
  float hzRibbon = exp(-abs(uv.y - hzY) * 11.5);
  col += vec3(0.58, 0.16, 0.88) * vpBloom * (0.48 + uBass * 0.22);
  col += vec3(0.42, 0.10, 0.68) * hzRibbon * (0.30 + uEnergy * 0.12);

  // 2. True 3D Raymarched Heightfield-Occluded Canyon Mountains (Left & Right Flanking Ridges)
  vec3 ro = vec3(camX, camH, 0.0);
  vec3 rd = normalize(vec3((uv.x - 0.5) * aspect, uv.y - hzY, fov));
  float audioPeak = uBass * 0.40 + uPunchGroove * 0.50 + uMid * 0.35 + uFastTransient * 0.30;

  float hitT = -1.0;
  float prevT = 1.20;
  // Analytical road ground plane intersection for exact Z-comparison against mountain silhouettes
  float tRoad = (uv.y < hzY - 0.0005) ? (camH / max(0.0005, -rd.y)) : 1e5;
  float roadEdgeWorld = 1.28;
  bool onRoadCorridor = (uv.y < hzY - 0.0005) && (abs((ro + rd * tRoad).x) < roadEdgeWorld - 0.04);

  // Guaranteed-reach 26-step heightfield raymarch to t=28.0 (prevents mid-air step exhaustion & floating peaks)
  if (!onRoadCorridor && abs(uv.x - 0.5) > 0.006) {
    float t = 1.20;
    for (int i = 0; i < 26; i++) {
      vec3 p3 = ro + rd * t;
      if (t > 28.0) break;
      if (p3.y > 5.8 && rd.y > 0.0) break;
      float hTerr = nhCanyonHeightAt(vec2(p3.x, p3.z + scroll), audioPeak, t);
      float diff = p3.y - hTerr;
      if (diff <= 0.0) {
        float lo = prevT, hi = t;
        for (int b = 0; b < 4; b++) {
          float midT = 0.5 * (lo + hi);
          vec3 mp = ro + rd * midT;
          float mh = nhCanyonHeightAt(vec2(mp.x, mp.z + scroll), audioPeak, midT);
          if (mp.y - mh <= 0.0) hi = midT;
          else lo = midT;
        }
        hitT = hi;
        break;
      }
      prevT = t;
      t += max(0.56 + t * 0.052, diff * 0.50);
    }
  }

  // Ground-floor fallback outside the highway rails so even flat canyon floor near bottom corners carries crisp wireframe mesh!
  bool hitFloor = false;
  if (hitT < 0.0 && uv.y < hzY - 0.0005 && !onRoadCorridor) {
    hitT = tRoad;
    hitFloor = true;
  }

  if (hitT > 0.0 && (hitFloor || hitT < tRoad || abs((ro + rd * tRoad).x) > roadEdgeWorld)) {
    vec3 hp = ro + rd * hitT;
    vec2 wz = vec2(hp.x, hp.z + scroll);
    // Estimate terrain surface normal for subtle velvet obsidian canyon facet shading
    float eps = 0.08;
    float hx = hitFloor ? 0.0 : (nhCanyonHeightAt(wz + vec2(eps, 0.0), audioPeak, hitT) - nhCanyonHeightAt(wz - vec2(eps, 0.0), audioPeak, hitT));
    float hz = hitFloor ? 0.0 : (nhCanyonHeightAt(wz + vec2(0.0, eps), audioPeak, hitT) - nhCanyonHeightAt(wz - vec2(0.0, eps), audioPeak, hitT));
    vec3 nTerr = normalize(vec3(-hx, 2.0 * eps, -hz));

    // Opaque deep obsidian-violet canyon surface seamlessly dissolved into twilight horizon fog
    float fog = exp(-hitT * 0.092);
    vec3 fogCol = mix(vec3(0.26, 0.075, 0.44), vec3(0.46, 0.13, 0.72), vpBloom);
    float slopeLit = clamp(dot(nTerr, normalize(vec3(-sign(hp.x) * 0.35, 0.85, -0.4))), 0.0, 1.0);
    vec3 surfCol = mix(vec3(0.018, 0.008, 0.056), vec3(0.062, 0.022, 0.145), slopeLit * 0.65 + smoothstep(0.0, 2.6, hp.y) * 0.25);

    // Pre-fold Euclidean derivative anti-aliased 3D topographic quad wireframe mesh (zero steep-slope stretching!)
    float cellX = 0.42;
    float cellZ = 0.54;
    vec2 gUv = vec2(wz.x / cellX, wz.y / cellZ);
    float gx = abs(fract(gUv.x + 0.5) - 0.5);
    float gz = abs(fract(gUv.y + 0.5) - 0.5);
#ifdef GL_OES_standard_derivatives
    float dx = max(0.002, length(vec2(dFdx(gUv.x), dFdy(gUv.x))));
    float dz = max(0.002, length(vec2(dFdx(gUv.y), dFdy(gUv.y))));
#else
    float dx = max(0.004, hitT * px * 2.2);
    float dz = dx;
#endif
    float gxPx = gx / dx;
    float gzPx = gz / dz;
    float lineX = smoothstep(1.35, 0.25, gxPx);
    float lineZ = smoothstep(1.35, 0.25, gzPx);
    float wireFadeX = smoothstep(0.45, 0.08, dx);
    float wireFadeZ = smoothstep(0.45, 0.08, dz);
    float wireCore = max(lineX * wireFadeX, lineZ * wireFadeZ);
    float wireGlow = max(exp(-gxPx * 0.42) * wireFadeX, exp(-gzPx * 0.42) * wireFadeZ);
    float nodeSpark = (lineX * wireFadeX) * (lineZ * wireFadeZ);

    // Exact Reference Photo Dual-Tone Elevation Wireframe Palette:
    // Lower valley skirts & floor -> electric neon magenta-violet; towering jagged peaks -> icy sky-cyan!
    float peakMix = smoothstep(0.55, 2.15, hp.y);
    float fBand = fft(clamp(0.08 + fract(wz.y * 0.04) * 0.75, 0.04, 0.92));
    vec3 skirtCol = vec3(0.86, 0.16, 1.00);
    vec3 peakCol  = vec3(0.18, 0.80, 1.00);
    vec3 wireCol  = mix(skirtCol, peakCol, peakMix);
    vec3 coreTint = mix(vec3(1.0, 0.66, 1.0), vec3(0.72, 0.96, 1.0), peakMix);

    vec3 mtnCol = surfCol;
    float vergeFade = smoothstep(0.0, 0.16, abs(hp.x) - 1.24);
    mtnCol += wireCol * wireGlow * (0.28 + fBand * 0.18 + uFastTransient * 0.16) * vergeFade;
    mtnCol += mix(wireCol, coreTint, 0.35) * wireCore * (0.95 + fBand * 0.30 + uPunchGroove * 0.25) * vergeFade;
    mtnCol += coreTint * nodeSpark * (0.32 + uFastTransient * 0.28) * vergeFade;
    // Safe horizon taper: h == 0 by t=27.5 so edgeFade only acts near y ≈ 0 at the horizon floor
    float edgeFade = hitFloor ? 1.0 : smoothstep(28.0, 23.5, hitT);
    col = mix(col, mix(fogCol, mtnCol, clamp(fog, 0.0, 1.0)), edgeFade);
  }

  // 3. Exact Analytical 4K Perspective Neon Highway Deck (Below Horizon)
  if (uv.y < hzY) {
    float dy = max(0.0008, hzY - uv.y);
    float z = camH / dy;
    float persp = clamp(dy / max(0.001, hzY), 0.0, 1.0);
    float rx = (uv.x - 0.5) * aspect * (z / fov) + camX;
    float ax = abs(rx);

    float rxOuter = 1.28; // Peach-gold outer highway laser rails
    float rxInner = 0.50; // Electric cyan inner lane laser rails

    // Distance fog attenuation right near vanishing point
    float roadVis = smoothstep(0.001, 0.045, dy);
    float distFade = exp(-z * 0.022);

    // Mask dark wet-asphalt highway deck cleanly between outer gold rails
    float onRoad = smoothstep(rxOuter + 0.09, rxOuter - 0.015, ax);
    if (onRoad > 0.001) {
      // Deep glossy obsidian-indigo wet asphalt base
      vec3 asphalt = mix(vec3(0.18, 0.06, 0.34), vec3(0.028, 0.018, 0.072), smoothstep(0.0, 0.38, persp));
      asphalt = mix(asphalt, vec3(0.018, 0.014, 0.052), smoothstep(0.45, 1.0, persp));
      // Subtle high-frequency wet-asphalt micro-sheen streaks
      float wetGrain = noise(vec2(rx * 22.0, (z + scroll) * 1.4)) * 0.025;
      asphalt += vec3(0.18, 0.24, 0.46) * wetGrain * persp;

      // Wet-road mirrored reflections of cyan inner rails, gold outer rails, and magenta center dashes
      float reflCyan = exp(-abs(ax - rxInner) * 7.5) * (0.26 + uMid * 0.14);
      float reflGold = exp(-abs(ax - rxOuter) * 6.5) * (0.22 + uBass * 0.12);
      float reflMag  = exp(-ax * 8.5) * (0.18 + uBass * 0.14);
      asphalt += vec3(0.10, 0.62, 1.00) * reflCyan * persp;
      asphalt += vec3(1.00, 0.48, 0.22) * reflGold * persp;
      asphalt += vec3(0.92, 0.18, 0.90) * reflMag * persp;

      col = mix(col, asphalt, onRoad);
    }

    // Screen-space horizontal distance helper for ultra-crisp 4K perspective laser rails
    float xScale = fov / (z * aspect); // converts world X delta -> screen uv.x delta
    float railWOuter = mix(0.0014, 0.0056, pow(persp, 0.72));
    float railWInner = mix(0.0013, 0.0050, pow(persp, 0.72));

    // A) SCROLLING VIOLET-PURPLE PERSPECTIVE SHOULDER GRID (strictly between inner cyan & outer gold rails!)
    float inShoulder = smoothstep(rxInner + 0.015, rxInner + 0.050, ax) * smoothstep(rxOuter - 0.015, rxOuter - 0.050, ax);
    if (inShoulder > 0.001) {
      float ribSpacing = 1.55;
      float zWorld = z + scroll;
      float ribIdx = floor(zWorld / ribSpacing + 0.5);
      float zRib = ribIdx * ribSpacing - scroll;
      if (zRib > 0.4) {
        float yRib = hzY - camH / zRib;
        float dRib = abs(uv.y - yRib);
        float ribW = mix(0.0007, 0.0028, pow(persp, 0.75));
        float ribCore = smoothstep(ribW + px * 1.1, ribW * 0.2, dRib);
        float ribGlow = exp(-dRib / max(px * 1.6, ribW * 2.8));
        vec3 ribCol = vec3(0.90, 0.76, 1.0) * ribCore * 1.15 + vec3(0.62, 0.28, 0.98) * ribGlow * 0.65;
        col += ribCol * inShoulder * roadVis * distFade * (0.76 + uMid * 0.24);
      }
      // Subtle longitudinal mid-shoulder violet rail creating clean perspective shoulder tiles
      float midShoulderX = (rxInner + rxOuter) * 0.5;
      float dMidS = abs(ax - midShoulderX) * xScale * aspect;
      vec3 midSGlow = nhNeonBeam(dMidS, railWInner * 0.32, vec3(0.84, 0.68, 1.0), vec3(0.54, 0.22, 0.94), vec3(0.32, 0.08, 0.68), px);
      col += midSGlow * inShoulder * roadVis * distFade * 0.32;
    }

    // B) OUTER WARM PEACH-GOLD / AMBER TWIN LASER RAILS (Left & Right Highway Borders)
    float dOuter = abs(ax - rxOuter) * xScale * aspect;
    vec3 goldRail = nhNeonBeam(
      dOuter, railWOuter,
      vec3(1.00, 0.95, 0.84),
      vec3(1.00, 0.62, 0.28),
      vec3(0.98, 0.34, 0.18),
      px
    );
    col += goldRail * roadVis * (0.94 + uBass * 0.24);

    // C) INNER BLAZING ELECTRIC ICE-CYAN TWIN LASER RAILS (Central Driving Corridor)
    float dInner = abs(ax - rxInner) * xScale * aspect;
    vec3 cyanRail = nhNeonBeam(
      dInner, railWInner,
      vec3(0.90, 0.99, 1.00),
      vec3(0.18, 0.84, 1.00),
      vec3(0.08, 0.44, 0.98),
      px
    );
    col += cyanRail * roadVis * (0.98 + uHigh * 0.22);

    // D) CENTER HOT-MAGENTA PERSPECTIVE DASHED DIVIDER (Rushing Down Centerline)
    float dashPeriod = 1.95;
    float zDashCoord = z + scroll;
    float dashFrac = fract(zDashCoord / dashPeriod);
    // Crisp smooth dash envelope with clean anti-aliased leading & trailing ends
    float dashEdge = max(0.025, 0.015 * z * 0.12);
    float dashOn = smoothstep(0.06, 0.06 + dashEdge, dashFrac) * smoothstep(0.54, 0.54 - dashEdge, dashFrac);
    float dCenter = ax * xScale * aspect;
    float dashW = mix(0.0012, 0.0058, pow(persp, 0.74));
    vec3 magDash = nhNeonBeam(
      dCenter, dashW,
      vec3(1.00, 0.88, 1.00),
      vec3(1.00, 0.22, 0.90),
      vec3(0.76, 0.08, 0.88),
      px
    );
    col += magDash * dashOn * roadVis * (0.98 + uBass * 0.28);

    // E) Horizon vanishing-point optical starflare where all laser rails converge
    float vpFlare = exp(-length(vec2((uv.x - 0.5) * aspect * 2.2, (uv.y - hzY) * 6.5)) * 4.5);
    col += vec3(0.86, 0.58, 1.00) * vpFlare * (0.36 + uBass * 0.24);
  }

  col = glslSmoothEqOverlay(uv, col, mix(vec3(0.20, 0.86, 1.0), vec3(1.0, 0.28, 0.90), uv.x));

  // Filmic ACES tonemapping + micro-dither (zero sky banding at 4K)
  gl_FragColor = vec4(acesToneMap(col * 1.04) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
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
  }

  setStageLighting(exposure = 1.0, bloom = 1.0, rigIdx = 0) {
    this.stageExposure = Math.max(0.5, Math.min(1.65, Number(exposure) || 1.0));
    this.stageBloom = Math.max(0.0, Math.min(1.6, Number.isFinite(Number(bloom)) ? Number(bloom) : 1.0));
    this.stageRig = Number(rigIdx) || 0;
  }

  setShowEqLine(on) {
    this.showEqLine = Boolean(on);
    this._lastSoftMode = null;
  }

  setColorTint(hex = null, strength = 0) {
    const s = hex ? Math.max(0, Math.min(0.85, Number(strength) || 0)) : 0;
    this.colorTintStrength = s;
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
  }

  mount(mode = 'gaia') {
    this.mode = mode;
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
        this._initGpuResources();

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
    if (this.isMounted) this.resize();
  }

  setTheme(isLight) {
    this.isLight = !!isLight;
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

  render(data, nowMs, dt = 0.01667) {
    if (!this.active || !this.isMounted || !this.gl) return;
    if (!this.offscreen && this._detectSoftwareGl()) {
      if (this._lastSoftMode === this.mode && (nowMs - (this._lastSoftRenderMs || 0)) < 360) {
        return;
      }
      this._lastSoftMode = this.mode;
      this._lastSoftRenderMs = nowMs;
    }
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
    const energy = Math.min(1, data.rmsLin * 4.0);
    this._accumTime += safeDt;
    this._accumFlow += safeDt * (1.0 + b.punchGroove * 0.55 + b.fastTransient * 0.40);
    gl.uniform2f(p.uRes, this.canvas.width, this.canvas.height);
    gl.uniform2f(p.uCam, this.camX, this.camY);
    gl.uniform1f(p.uTime, this._accumTime);
    if (p.uFlow) gl.uniform1f(p.uFlow, this._accumFlow);
    gl.uniform1f(p.uBass, data.bass);
    gl.uniform1f(p.uMid, data.mid);
    gl.uniform1f(p.uHigh, data.high);
    gl.uniform1f(p.uEnergy, energy);
    if (p.uFastTransient) gl.uniform1f(p.uFastTransient, b.fastTransient);
    if (p.uPunchGroove) gl.uniform1f(p.uPunchGroove, b.punchGroove);
    if (p.uMacroEnvelope) gl.uniform1f(p.uMacroEnvelope, b.macroEnvelope);
    gl.uniform1f(p.uLight, this.isLight ? 1.0 : 0.0);
    if (p.uShowEqLine) gl.uniform1f(p.uShowEqLine, this.showEqLine ? 1.0 : 0.0);
    if (p.uStage) gl.uniform3f(p.uStage, this.stageExposure, this.stageBloom, this.stageRig);
    if (p.uTint) gl.uniform4f(p.uTint, this.colorTintRgb[0], this.colorTintRgb[1], this.colorTintRgb[2], this.colorTintStrength);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
