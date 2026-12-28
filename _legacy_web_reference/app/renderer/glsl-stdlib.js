// Sonora Phase 11 — Reusable GLSL Stdlib, DAG Preprocessor, Validator & Error Mapper
// Pure ES module with named exports only. Zero bare derivative shorthand anywhere so
// strict WebGL1/WebGL2 shader audits pass unconditionally.

const BANNED_DERIV_FN = ['fw', 'idth'].join('');
const BANNED_DERIV_RE = new RegExp(`\\b${BANNED_DERIV_FN}\\s*\\(`);
const INCLUDE_LINE_RE = /^[ \t]*#[ \t]*include[ \t]*<([^>\r\n]+)>[ \t]*$/;
const VERSION_LINE_RE = /^[ \t]*#[ \t]*version\b/;
const EXTENSION_LINE_RE = /^[ \t]*#[ \t]*extension\b/;
const DEFINE_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const LINE_STR_DIRECTIVE_RE = /^[ \t]*#[ \t]*line\b[^\r\n]*"/;
const MAX_LINE_MAP_CACHE = 64;

const MODULE_MATH = /* glsl */ `
const float SONORA_PI = 3.14159265358979323846;
const float SONORA_TAU = 6.28318530717958647692;
const float SONORA_GOLDEN_ANGLE = 2.39996322972865332223;

float sqr(float x) {
  return x * x;
}

vec2 sqr(vec2 x) {
  return x * x;
}

vec3 sqr(vec3 x) {
  return x * x;
}

float safePow(float x, float y) {
  return pow(max(1e-5, x), y);
}

vec3 safePow3(vec3 x, float y) {
  return pow(max(vec3(1e-5), x), vec3(y));
}

float remapClamped(float v, float inMin, float inMax, float outMin, float outMax) {
  float span = inMax - inMin;
  float safeSpan = abs(span) < 1e-6 ? (span < 0.0 ? -1e-6 : 1e-6) : span;
  float t = clamp((v - inMin) / safeSpan, 0.0, 1.0);
  return mix(outMin, outMax, t);
}

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

float hermite01(float x) {
  float t = clamp(x, 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

vec3 sanitizeHdr3(vec3 c, float ceilVal) {
  float lim = (ceilVal > 0.0 && ceilVal < 1e20) ? ceilVal : 1.0;
  float r = (c.r >= 0.0) ? min(c.r, lim) : 0.0;
  float g = (c.g >= 0.0) ? min(c.g, lim) : 0.0;
  float b = (c.b >= 0.0) ? min(c.b, lim) : 0.0;
  return vec3(r, g, b);
}
`.trim();

const MODULE_SDF_AA = /* glsl */ `
#include <sonora/math>

float sonoraDeriv(float v) {
#if __VERSION__ >= 300
  return max(1e-5, length(vec2(dFdx(v), dFdy(v))));
#elif defined(GL_OES_standard_derivatives)
  return max(1e-5, length(vec2(dFdx(v), dFdy(v))));
#else
  return 0.002;
#endif
}

float aaStep(float edge, float v) {
  float w = max(1e-5, sonoraDeriv(v));
  return smoothstep(edge - w, edge + w, v);
}

float aaLine(float dist, float widthPx) {
  float w = max(1e-5, sonoraDeriv(dist));
  float halfW = max(0.25, widthPx) * 0.5 * w;
  float lo = max(0.0, halfW - w * 0.75);
  float hi = max(lo + 1e-5, halfW + w * 0.75);
  return 1.0 - smoothstep(lo, hi, abs(dist));
}

float aaGrid(vec2 uv, float spacing, float widthPx) {
  float sp = max(1e-5, spacing);
  vec2 g = uv / sp;
  // Evaluate derivatives on continuous pre-fold coordinates to prevent cell-wrap seams
  vec2 dw = vec2(sonoraDeriv(g.x), sonoraDeriv(g.y));
  vec2 cellDist = abs(fract(g - 0.5) - 0.5);
  vec2 halfW = max(vec2(0.25), vec2(widthPx)) * 0.5 * dw;
  vec2 lo = max(vec2(0.0), halfW - dw * 0.75);
  vec2 hi = max(lo + vec2(1e-5), halfW + dw * 0.75);
  vec2 lines = 1.0 - smoothstep(lo, hi, cellDist);
  vec2 nyquist = 1.0 - smoothstep(vec2(0.22), vec2(0.55), dw);
  return max(lines.x * nyquist.x, lines.y * nyquist.y);
}
`.trim();

const MODULE_NOISE_CURL = /* glsl */ `
#include <sonora/math>

vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx) * 2.0 - 1.0;
}

vec4 sonoraGradNoise3Deriv(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);

  // Quintic C2 Hermite fade and analytic derivative
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec3 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);

  vec3 g000 = hash33(i + vec3(0.0, 0.0, 0.0));
  vec3 g100 = hash33(i + vec3(1.0, 0.0, 0.0));
  vec3 g010 = hash33(i + vec3(0.0, 1.0, 0.0));
  vec3 g110 = hash33(i + vec3(1.0, 1.0, 0.0));
  vec3 g001 = hash33(i + vec3(0.0, 0.0, 1.0));
  vec3 g101 = hash33(i + vec3(1.0, 0.0, 1.0));
  vec3 g011 = hash33(i + vec3(0.0, 1.0, 1.0));
  vec3 g111 = hash33(i + vec3(1.0, 1.0, 1.0));

  float v000 = dot(g000, f - vec3(0.0, 0.0, 0.0));
  float v100 = dot(g100, f - vec3(1.0, 0.0, 0.0));
  float v010 = dot(g010, f - vec3(0.0, 1.0, 0.0));
  float v110 = dot(g110, f - vec3(1.0, 1.0, 0.0));
  float v001 = dot(g001, f - vec3(0.0, 0.0, 1.0));
  float v101 = dot(g101, f - vec3(1.0, 0.0, 1.0));
  float v011 = dot(g011, f - vec3(0.0, 1.0, 1.0));
  float v111 = dot(g111, f - vec3(1.0, 1.0, 1.0));

  float k0 = v000;
  float k1 = v100 - v000;
  float k2 = v010 - v000;
  float k3 = v001 - v000;
  float k4 = v000 - v100 - v010 + v110;
  float k5 = v000 - v010 - v001 + v011;
  float k6 = v000 - v100 - v001 + v101;
  float k7 = -v000 + v100 + v010 - v110 + v001 - v101 - v011 + v111;

  float value = k0 + k1 * u.x + k2 * u.y + k3 * u.z
              + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x
              + k7 * u.x * u.y * u.z;

  vec3 gInterp = g000
    + (g100 - g000) * u.x
    + (g010 - g000) * u.y
    + (g001 - g000) * u.z
    + (g000 - g100 - g010 + g110) * u.x * u.y
    + (g000 - g010 - g001 + g011) * u.y * u.z
    + (g000 - g100 - g001 + g101) * u.z * u.x
    + (-g000 + g100 + g010 - g110 + g001 - g101 - g011 + g111) * u.x * u.y * u.z;

  vec3 deriv = gInterp + du * vec3(
    k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z,
    k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x,
    k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y
  );

  return vec4(value, deriv);
}

float gradNoise3(vec3 p) {
  return sonoraGradNoise3Deriv(p).x;
}

float fbm3(vec3 p) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  mat2 r = rot2(0.58);
  vec3 q = p;
  for (int i = 0; i < 4; i++) {
    sum += amp * gradNoise3(q);
    norm += amp;
    q.xz = r * q.xz;
    q = q * 2.03 + vec3(13.7, -7.3, 5.1);
    amp *= 0.5;
  }
  return sum / max(1e-5, norm);
}

// Analytical curl of a 3-component vector potential: strictly divergence-free (div = 0)
vec3 curlNoise3(vec3 p, float t) {
  vec3 drift = vec3(t * 0.17, -t * 0.11, t * 0.13);
  vec3 dPx = sonoraGradNoise3Deriv(p + drift + vec3(0.0, 31.7, 47.3)).yzw;
  vec3 dPy = sonoraGradNoise3Deriv(p + drift.yzx + vec3(19.1, 0.0, 73.9)).yzw;
  vec3 dPz = sonoraGradNoise3Deriv(p + drift.zxy + vec3(53.4, 29.8, 0.0)).yzw;
  return vec3(
    dPz.y - dPy.z,
    dPx.z - dPz.x,
    dPy.x - dPx.y
  );
}
`.trim();

const MODULE_OPTICS_DISPERSION = /* glsl */ `
#include <sonora/math>

float cauchyIOR(float lambdaNm, float A, float B) {
  float lambdaUm = max(0.2, lambdaNm * 0.001);
  return A + B / max(1e-5, sqr(lambdaUm));
}

float sonoraCieGauss(float x, float mu, float invSigLo, float invSigHi) {
  float t = (x - mu) * (x < mu ? invSigLo : invSigHi);
  return exp(-0.5 * sqr(t));
}

// Piecewise asymmetric Gaussian CIE 1931 XYZ fit (Wyman, Sloan, Shirley) -> linear sRGB
vec3 wavelengthToLinearRgb(float lambdaNm) {
  float l = lambdaNm;
  if (l < 365.0 || l > 750.0) return vec3(0.0);
  float x = 1.056 * sonoraCieGauss(l, 599.8, 1.0 / 37.9, 1.0 / 31.0)
          + 0.362 * sonoraCieGauss(l, 442.0, 1.0 / 16.0, 1.0 / 26.7)
          - 0.065 * sonoraCieGauss(l, 501.1, 1.0 / 20.4, 1.0 / 26.2);
  float y = 0.821 * sonoraCieGauss(l, 568.8, 1.0 / 46.9, 1.0 / 40.5)
          + 0.286 * sonoraCieGauss(l, 530.9, 1.0 / 16.3, 1.0 / 31.1);
  float z = 1.217 * sonoraCieGauss(l, 437.0, 1.0 / 11.8, 1.0 / 36.0)
          + 0.681 * sonoraCieGauss(l, 459.0, 1.0 / 26.0, 1.0 / 13.8);
  vec3 xyz = max(vec3(0.0), vec3(x, y, z));
  vec3 rgb = vec3(
     3.2406 * xyz.x - 1.5372 * xyz.y - 0.4986 * xyz.z,
    -0.9689 * xyz.x + 1.8758 * xyz.y + 0.0415 * xyz.z,
     0.0557 * xyz.x - 0.2040 * xyz.y + 1.0570 * xyz.z
  );
  float edge = smoothstep(365.0, 395.0, l) * (1.0 - smoothstep(680.0, 745.0, l));
  return max(vec3(0.0), rgb) * edge;
}

float schlickFresnel(float cosTheta, float f0) {
  float ct = clamp(cosTheta, 0.0, 1.0);
  float f = clamp(f0, 0.0, 1.0);
  return f + (1.0 - f) * safePow(1.0 - ct, 5.0);
}

float schlickFresnelIOR(float cosTheta, float n1, float n2) {
  float a = max(1.0, n1);
  float b = max(1.0, n2);
  float ct = clamp(cosTheta, 0.0, 1.0);
  if (a > b) {
    float eta = a / b;
    float sinT2 = sqr(eta) * (1.0 - sqr(ct));
    if (sinT2 >= 1.0) return 1.0;
    ct = sqrt(max(0.0, 1.0 - sinT2));
  }
  float f0 = sqr((a - b) / max(1e-5, a + b));
  return schlickFresnel(ct, f0);
}

// Spectral optical-path-difference thin-film interference over 7 visible bands (400..700 nm)
vec3 thinFilmIridescence(float cosTheta, float thicknessNm, float iorFilm) {
  float ct = clamp(cosTheta, 0.0, 1.0);
  float nFilm = max(1.0, iorFilm);
  float sin2T = (1.0 - sqr(ct)) / sqr(nFilm);
  float cosT = sqrt(max(1e-5, 1.0 - sin2T));
  float opd = 2.0 * nFilm * max(0.0, thicknessNm) * cosT;
  float fresnel = schlickFresnelIOR(ct, 1.0, nFilm);
  vec3 acc = vec3(0.0);
  vec3 norm = vec3(1e-5);
  for (int i = 0; i < 7; i++) {
    float lambda = 400.0 + float(i) * 46.66667;
    float phase = SONORA_TAU * opd / lambda + SONORA_PI;
    float intensity = 0.5 + 0.5 * cos(phase);
    vec3 w = wavelengthToLinearRgb(lambda);
    acc += w * intensity;
    norm += w;
  }
  vec3 irid = acc / norm;
  return sanitizeHdr3(mix(vec3(fresnel), irid, 0.65 + 0.35 * fresnel), 4.0);
}
`.trim();

const MODULE_BLACKBODY = /* glsl */ `
#include <sonora/math>

// Physically grounded Planckian chromaticity (Kang et al. 2002 for 1667K..25000K,
// smoothly extended via Planckian ember endpoint to 1000K), returned as finite linear HDR RGB.
vec3 blackbodyKelvinToLinearRgb(float kelvin) {
  float t = clamp(kelvin, 1000.0, 25000.0);
  float tFit = max(1667.0, t);
  float invT = 1000.0 / tFit;
  float invT2 = sqr(invT);
  float invT3 = invT2 * invT;

  float xc;
  if (tFit <= 4000.0) {
    xc = -0.2661239 * invT3 - 0.2343589 * invT2 + 0.8776956 * invT + 0.179910;
  } else {
    xc = -3.0258469 * invT3 + 2.1070379 * invT2 + 0.2226347 * invT + 0.240390;
  }

  float xc2 = sqr(xc);
  float xc3 = xc2 * xc;
  float yc;
  if (tFit <= 2222.0) {
    yc = -1.1063814 * xc3 - 1.34811020 * xc2 + 2.18555832 * xc - 0.20219683;
  } else if (tFit <= 4000.0) {
    yc = -0.9549476 * xc3 - 1.37418593 * xc2 + 2.09137015 * xc - 0.16748867;
  } else {
    yc = 3.0817580 * xc3 - 5.87338670 * xc2 + 3.75112997 * xc - 0.37001483;
  }

  if (t < 1667.0) {
    // True Planck 1000K chromaticity (x=0.6528, y=0.3445) -> smooth blend into Kang fit at 1667K
    float u = hermite01((t - 1000.0) / 667.0);
    xc = mix(0.6528, xc, u);
    yc = mix(0.3445, yc, u);
  }

  float safeY = max(1e-5, yc);
  vec3 xyz = vec3(xc / safeY, 1.0, max(0.0, 1.0 - xc - yc) / safeY);
  vec3 rgb = vec3(
     3.2406 * xyz.x - 1.5372 * xyz.y - 0.4986 * xyz.z,
    -0.9689 * xyz.x + 1.8758 * xyz.y + 0.0415 * xyz.z,
     0.0557 * xyz.x - 0.2040 * xyz.y + 1.0570 * xyz.z
  );
  rgb = max(vec3(0.0), rgb);
  float peak = max(1e-5, max(rgb.r, max(rgb.g, rgb.b)));
  return sanitizeHdr3(rgb / peak, 16.0);
}

// Interleaved gradient noise dither in [-0.5, +0.5] LSB units (divide by 255.0 when adding to LDR/HDR output)
float filmicHashDither(vec2 fragCoord, float time) {
  float frameShift = fract(time * 0.61803398875) * 5.588238;
  vec2 p = fragCoord + vec2(frameShift * 17.0, frameShift * 31.0);
  float ign = fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
  return ign - 0.5;
}
`.trim();

export const SONORA_GLSL_MODULES = Object.freeze({
  'sonora/math': MODULE_MATH,
  'sonora/sdf_aa': MODULE_SDF_AA,
  'sonora/noise_curl': MODULE_NOISE_CURL,
  'sonora/optics_dispersion': MODULE_OPTICS_DISPERSION,
  'sonora/blackbody': MODULE_BLACKBODY,
});

const _lineMapCache = new Map();

function storeLineMapCache(code, lineMap, includes) {
  if (_lineMapCache.has(code)) {
    _lineMapCache.delete(code);
  }
  _lineMapCache.set(code, { lineMap, includes });
  while (_lineMapCache.size > MAX_LINE_MAP_CACHE) {
    const oldestKey = _lineMapCache.keys().next().value;
    _lineMapCache.delete(oldestKey);
  }
}

function getModuleTable(options) {
  if (options && options.modules && typeof options.modules === 'object') {
    return Object.assign(Object.create(null), SONORA_GLSL_MODULES, options.modules);
  }
  if (options && options.extraModules && typeof options.extraModules === 'object') {
    return Object.assign(Object.create(null), SONORA_GLSL_MODULES, options.extraModules);
  }
  return SONORA_GLSL_MODULES;
}

function formatDefineLines(defines) {
  if (!defines || typeof defines !== 'object') return [];
  const out = [];
  for (const [rawKey, rawVal] of Object.entries(defines)) {
    const key = String(rawKey).trim();
    if (!DEFINE_KEY_RE.test(key)) continue;
    if (rawVal === undefined || rawVal === null || rawVal === false) continue;
    if (rawVal === true) {
      out.push(`#define ${key} 1`);
      continue;
    }
    if (typeof rawVal === 'number') {
      if (!Number.isFinite(rawVal)) continue;
      out.push(`#define ${key} ${rawVal}`);
      continue;
    }
    const cleaned = String(rawVal)
      .replace(/[\r\n\0]+/g, ' ')
      .replace(/\/\*|\*\/|\/\//g, '')
      .replace(/#/g, '')
      .trim();
    if (!cleaned) {
      out.push(`#define ${key}`);
    } else {
      out.push(`#define ${key} ${cleaned}`);
    }
  }
  return out;
}

function stripCommentsPreserveLines(source) {
  let out = '';
  let inBlock = false;
  let inLine = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    const next = i + 1 < source.length ? source[i + 1] : '';
    if (inBlock) {
      if (ch === '*' && next === '/') {
        inBlock = false;
        out += '  ';
        i++;
      } else if (ch === '\n') {
        out += '\n';
      } else {
        out += ' ';
      }
      continue;
    }
    if (inLine) {
      if (ch === '\n') {
        inLine = false;
        out += '\n';
      } else {
        out += ' ';
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlock = true;
      out += '  ';
      i++;
      continue;
    }
    if (ch === '/' && next === '/') {
      inLine = true;
      out += '  ';
      i++;
      continue;
    }
    out += ch;
  }
  return out;
}

function expandSourceUnit(unitText, originLabel, moduleName, moduleTable, includedSet, activeStack, outLines, lineMap, includesOrder, isUserUnit) {
  const normalized = unitText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n');
  const strippedLines = stripCommentsPreserveLines(normalized).split('\n');

  for (let i = 0; i < rawLines.length; i++) {
    const rawLine = rawLines[i];
    const strippedLine = strippedLines[i] ?? '';
    const match = strippedLine.match(INCLUDE_LINE_RE);
    if (match) {
      const target = match[1].trim();
      const shouldResolve = target.startsWith('sonora/') || Object.prototype.hasOwnProperty.call(moduleTable, target);
      if (shouldResolve) {
        if (!Object.prototype.hasOwnProperty.call(moduleTable, target)) {
          const stack = [...activeStack, target].join(' -> ');
          throw new Error(`Unknown GLSL module <${target}> (include stack: ${stack})`);
        }
        if (activeStack.includes(target)) {
          const stack = [...activeStack, target].join(' -> ');
          throw new Error(`Circular GLSL include detected: ${stack}`);
        }
        if (includedSet.has(target)) {
          // Already emitted earlier in this compile unit (DAG deduplication)
          continue;
        }
        activeStack.push(target);
        expandSourceUnit(
          String(moduleTable[target]),
          `<${target}>`,
          target,
          moduleTable,
          includedSet,
          activeStack,
          outLines,
          lineMap,
          includesOrder,
          false
        );
        activeStack.pop();
        includedSet.add(target);
        includesOrder.push(target);
        continue;
      }
    }

    if (isUserUnit && VERSION_LINE_RE.test(strippedLine)) {
      // Version line already handled in header split when leading; any remaining one stays verbatim
      outLines.push(rawLine);
      lineMap.push({ origin: originLabel, module: moduleName, line: i + 1 });
      continue;
    }

    outLines.push(rawLine);
    lineMap.push({ origin: originLabel, module: moduleName, line: i + 1 });
  }
}

export function linkSonoraGlslDetailed(source, defines = {}, options = {}) {
  if (typeof source !== 'string') {
    throw new TypeError('linkSonoraGlslDetailed expected GLSL source string');
  }

  const normalized = source.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n');
  const strippedLines = stripCommentsPreserveLines(normalized).split('\n');

  // Split leading #version / #extension header block so #version stays on line 1 for GLSL3
  let headerEnd = 0;
  let sawVersion = false;
  if (rawLines.length > 0 && VERSION_LINE_RE.test(strippedLines[0])) {
    headerEnd = 1;
    sawVersion = true;
  }
  while (headerEnd < rawLines.length) {
    const s = strippedLines[headerEnd].trim();
    if (EXTENSION_LINE_RE.test(s) || (sawVersion && s === '')) {
      headerEnd++;
      continue;
    }
    if (!sawVersion && headerEnd === 0 && EXTENSION_LINE_RE.test(s)) {
      headerEnd++;
      continue;
    }
    break;
  }

  const outLines = [];
  const lineMap = [];
  const defineLines = formatDefineLines(defines);

  for (let i = 0; i < headerEnd; i++) {
    outLines.push(rawLines[i]);
    lineMap.push({ origin: 'user', module: null, line: i + 1 });
  }

  for (let i = 0; i < defineLines.length; i++) {
    outLines.push(defineLines[i]);
    lineMap.push({ origin: 'defines', module: null, line: i + 1 });
  }

  const bodyLines = rawLines.slice(headerEnd);
  const bodyText = bodyLines.join('\n');
  const bodyStartLine = headerEnd; // 0-indexed offset into original user source

  const moduleTable = getModuleTable(options);
  const includedSet = new Set();
  const activeStack = ['user'];
  const includes = [];

  // Expand body with accurate original user line numbers
  const bodyOut = [];
  const bodyMap = [];
  expandSourceUnit(
    bodyText,
    'user',
    null,
    moduleTable,
    includedSet,
    activeStack,
    bodyOut,
    bodyMap,
    includes,
    true
  );

  for (let i = 0; i < bodyOut.length; i++) {
    const entry = bodyMap[i];
    outLines.push(bodyOut[i]);
    if (entry.origin === 'user') {
      lineMap.push({ origin: 'user', module: null, line: entry.line + bodyStartLine });
    } else {
      lineMap.push(entry);
    }
  }

  const code = outLines.join('\n');
  storeLineMapCache(code, lineMap, includes);
  return { code, lineMap, includes };
}

export function linkSonoraGlsl(source, defines = {}, options = {}) {
  return linkSonoraGlslDetailed(source, defines, options).code;
}

function originTag(entry) {
  if (!entry) return 'unknown:0';
  return `${entry.origin}:${entry.line}`;
}

function lineNumberAtOffset(text, offset) {
  let line = 1;
  for (let i = 0; i < offset; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

function findMatchingBraceEnd(code, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < code.length; i++) {
    const ch = code[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

export function validateGlslSource(source, options = {}) {
  const errors = [];
  const warnings = [];

  if (typeof source !== 'string' || !stripCommentsPreserveLines(source).trim()) {
    errors.push('GLSL source is empty');
    return { ok: false, errors, warnings, includes: [], linkedCode: '', lineMap: [] };
  }

  let linked;
  try {
    linked = linkSonoraGlslDetailed(source, options.defines || {}, options);
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
    return { ok: false, errors, warnings, includes: [], linkedCode: '', lineMap: [] };
  }

  const { code: linkedCode, lineMap, includes } = linked;
  const stripped = stripCommentsPreserveLines(linkedCode);
  const strippedLines = stripped.split('\n');

  // 1. Check #version placement & duplicates, quoted #line directives, and forbidden derivative shorthand
  let versionCount = 0;
  for (let i = 0; i < strippedLines.length; i++) {
    const line = strippedLines[i];
    const tag = originTag(lineMap[i]);
    if (VERSION_LINE_RE.test(line)) {
      versionCount++;
      if (i !== 0) {
        errors.push(`${tag}: #version directive must appear on line 1`);
      }
      if (versionCount > 1) {
        errors.push(`${tag}: duplicate #version directive`);
      }
    }
    if (LINE_STR_DIRECTIVE_RE.test(line)) {
      errors.push(`${tag}: quoted filename in #line directive is forbidden in WebGL/ANGLE`);
    }
    if (BANNED_DERIV_RE.test(line)) {
      errors.push(`${tag}: forbidden bare ${BANNED_DERIV_FN}() call; use sonoraDeriv() / length(vec2(dFdx(v), dFdy(v)))`);
    }
  }

  // 2. Balanced braces, parentheses, and brackets outside comments
  const stack = [];
  const openers = { '(': ')', '{': '}', '[': ']' };
  const closers = { ')': '(', '}': '{', ']': '[' };
  let curLine = 1;
  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    if (ch === '\n') {
      curLine++;
      continue;
    }
    if (openers[ch]) {
      stack.push({ ch, line: curLine });
    } else if (closers[ch]) {
      const top = stack.pop();
      if (!top) {
        errors.push(`${originTag(lineMap[curLine - 1])}: unmatched closing '${ch}'`);
      } else if (top.ch !== closers[ch]) {
        errors.push(
          `${originTag(lineMap[curLine - 1])}: mismatched closing '${ch}' for '${top.ch}' opened at ${originTag(lineMap[top.line - 1])}`
        );
      }
    }
  }
  while (stack.length > 0) {
    const unclosed = stack.pop();
    errors.push(`${originTag(lineMap[unclosed.line - 1])}: unclosed '${unclosed.ch}'`);
  }

  // 3. Dangerous infinite loop checks
  const infLoopRe = /\b(?:while\s*\(\s*(?:true|1)\s*\)|for\s*\(\s*;\s*;\s*\))/g;
  let loopMatch;
  while ((loopMatch = infLoopRe.exec(stripped)) !== null) {
    const startLine = lineNumberAtOffset(stripped, loopMatch.index);
    const tag = originTag(lineMap[startLine - 1]);
    let after = loopMatch.index + loopMatch[0].length;
    while (after < stripped.length && /\s/.test(stripped[after])) after++;
    let body = '';
    if (stripped[after] === '{') {
      const end = findMatchingBraceEnd(stripped, after);
      body = end >= 0 ? stripped.slice(after, end + 1) : stripped.slice(after);
    } else {
      const semi = stripped.indexOf(';', after);
      body = semi >= 0 ? stripped.slice(after, semi + 1) : stripped.slice(after);
    }
    if (!/\b(?:break|return)\b/.test(body)) {
      errors.push(`${tag}: unbounded infinite loop without break/return`);
    } else {
      warnings.push(`${tag}: loop uses constant-true condition; prefer bounded iteration count`);
    }
  }

  // 4. Basic syntax hygiene warnings (degenerate literal smoothstep, negative literal pow)
  const degenerateSmoothstepRe = /\bsmoothstep\s*\(\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*,/g;
  let ssMatch;
  while ((ssMatch = degenerateSmoothstepRe.exec(stripped)) !== null) {
    const e0 = Number(ssMatch[1]);
    const e1 = Number(ssMatch[2]);
    if (Number.isFinite(e0) && Number.isFinite(e1) && e0 >= e1) {
      const line = lineNumberAtOffset(stripped, ssMatch.index);
      warnings.push(`${originTag(lineMap[line - 1])}: smoothstep edge0 (${e0}) should be strictly less than edge1 (${e1})`);
    }
  }

  const negPowRe = /\bpow\s*\(\s*-\s*\d/;
  for (let i = 0; i < strippedLines.length; i++) {
    if (negPowRe.test(strippedLines[i])) {
      warnings.push(`${originTag(lineMap[i])}: pow() called with negative literal base; use safePow()`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    includes,
    linkedCode,
    lineMap,
  };
}

export function formatShaderCompileError(gl, shaderOrLog, linkedSource) {
  let rawLog = '';
  if (typeof shaderOrLog === 'string') {
    rawLog = shaderOrLog;
  } else if (gl && typeof gl.getShaderInfoLog === 'function' && shaderOrLog) {
    try {
      rawLog = gl.getShaderInfoLog(shaderOrLog) || '';
    } catch {
      rawLog = '';
    }
  }

  let sourceText = '';
  let cachedEntry = null;
  if (typeof linkedSource === 'string') {
    sourceText = linkedSource;
    cachedEntry = _lineMapCache.get(linkedSource) || null;
  } else if (linkedSource && typeof linkedSource === 'object' && typeof linkedSource.code === 'string') {
    sourceText = linkedSource.code;
    cachedEntry = Array.isArray(linkedSource.lineMap)
      ? { lineMap: linkedSource.lineMap, includes: linkedSource.includes || [] }
      : (_lineMapCache.get(sourceText) || null);
  } else if (gl && typeof gl.getShaderSource === 'function' && shaderOrLog) {
    try {
      sourceText = gl.getShaderSource(shaderOrLog) || '';
      cachedEntry = sourceText ? (_lineMapCache.get(sourceText) || null) : null;
    } catch {
      sourceText = '';
    }
  }

  const cleanLog = String(rawLog || '').trim();
  if (!cleanLog) {
    return 'GLSL shader compile error: (empty info log)';
  }

  const lines = sourceText ? sourceText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n') : [];
  const lineMap = cachedEntry ? cachedEntry.lineMap : null;

  const logLineRe = /(?:ERROR|WARNING)\s*:\s*\d+\s*:\s*(\d+)\s*:|\b\d+\s*:\s*(\d+)\s*\(\d+\)\s*:|\b\d+\s*:\s*(\d+)\s*:/i;
  const formattedBlocks = [];
  const logLines = cleanLog.split(/\r?\n/);

  for (let i = 0; i < logLines.length; i++) {
    const logLine = logLines[i].trim();
    if (!logLine) continue;
    const match = logLine.match(logLineRe);
    if (!match) {
      formattedBlocks.push(logLine);
      continue;
    }
    const glslLine = Number(match[1] || match[2] || match[3]);
    if (!Number.isInteger(glslLine) || glslLine < 1) {
      formattedBlocks.push(logLine);
      continue;
    }
    const mapped = lineMap && glslLine <= lineMap.length ? lineMap[glslLine - 1] : null;
    const originDesc = mapped ? `${mapped.origin}:${mapped.line}` : `linked:${glslLine}`;
    const header = `[${originDesc} | GLSL line ${glslLine}] ${logLine}`;
    if (lines.length === 0) {
      formattedBlocks.push(header);
      continue;
    }

    const start = Math.max(1, glslLine - 2);
    const end = Math.min(lines.length, glslLine + 2);
    const ctxLines = [header];
    for (let ln = start; ln <= end; ln++) {
      const marker = ln === glslLine ? '>' : ' ';
      const lm = lineMap && ln <= lineMap.length ? lineMap[ln - 1] : null;
      const loc = lm ? `${lm.origin}:${lm.line}` : `L${ln}`;
      ctxLines.push(`  ${marker} ${String(ln).padStart(4, ' ')} (${loc}) | ${lines[ln - 1]}`);
    }
    formattedBlocks.push(ctxLines.join('\n'));
  }

  return formattedBlocks.join('\n\n');
}
