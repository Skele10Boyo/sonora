// Sonora — Public Preset SDK, Starter GLSL Templates, User Variant & Override Stores
// First-class public authoring API open to all users (zero hidden URL/CLI flags).
// Named ES exports ONLY.

import { SONORA_STORAGE_KEYS } from './storage-keys.js';
import { linkSonoraGlsl, validateGlslSource } from './glsl-stdlib.js';

export const PRESET_SCHEMA_VERSION = 1;
export const PRESET_FILE_EXT = '.sonora-preset.json';
export const PRESET_FILE_MAGIC = 'sonora-preset';

const VALID_ENGINES = new Set(['cinema3d', 'webgl', 'canvas']);
const VALID_VFD_THEMES = new Set([
  'futaba-cyan',
  'sony-ice-blue',
  'es-amber',
  'crimson-peak',
  'alpine-emerald',
  'phosphor-green',
]);
const VALID_CHASSIS_FINISHES = new Set([
  'obsidian',
  'champagne-gold',
  'brushed-silver',
  'brushed-titanium',
]);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const OPTICAL_OVERRIDE_KEYS = [
  'exposure',
  'bloom',
  'contrast',
  'reactivity',
  'vfdThemeId',
  'vfdPrimaryHex',
  'vfdPeakHex',
  'chassisFinish',
  'filamentGlow',
  'meshIntensity',
  'macros',
];

const UNSAFE_SHADER_DERIV_RE = new RegExp('\\bf' + 'width\\s*\\(');
const CAMERA_PAN_RE = /\b(?:uMouse|iMouse|OrbitControls)\b|@camera-pan\b/i;

function deepFreeze(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  Object.freeze(obj);
  for (const key of Object.keys(obj)) {
    deepFreeze(obj[key]);
  }
  return obj;
}

function clamp(v, lo, hi, fallback = lo) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}

function sanitizeSlug(raw, fallback = '') {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

function sanitizeHex(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toLowerCase();
  }
  return null;
}

function hasForbiddenKey(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 6) return false;
  const keys = Object.getOwnPropertyNames(obj);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (FORBIDDEN_KEYS.has(k)) return true;
    const val = obj[k];
    if (val && typeof val === 'object' && hasForbiddenKey(val, depth + 1)) {
      return true;
    }
  }
  return false;
}

function resolveStorage(opts) {
  if (opts && opts.storage !== undefined) {
    if (!opts.storage) return null;
    if (typeof opts.storage.getItem === 'function' && typeof opts.storage.setItem === 'function') {
      return opts.storage;
    }
    return null;
  }
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      const ls = globalThis.localStorage;
      if (typeof ls.getItem === 'function' && typeof ls.setItem === 'function') {
        return ls;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function readStorageJson(key, fallback, opts) {
  const storage = resolveStorage(opts);
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    if (!raw || typeof raw !== 'string') return fallback;
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}

function writeStorageJson(key, value, opts) {
  const storage = resolveStorage(opts);
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// 3 Built-In Stationary-Camera GLSL Starter Templates (WebGL 1 + stdlib DAG)
// ---------------------------------------------------------------------------

const TEMPLATE_HARMONIC_RAYMARCHER = `#ifdef GL_OES_standard_derivatives
#extension GL_OES_standard_derivatives : enable
#endif
precision highp float;

#include <sonora/math>
#include <sonora/sdf_aa>
#include <sonora/optics_dispersion>
#include <sonora/blackbody>

uniform vec2 uRes;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uFastTransient;
uniform float uPunchGroove;
uniform sampler2D uAudio;

float sampleBand(float x) {
  return texture2D(uAudio, vec2(clamp(x, 0.0, 1.0), 0.25)).r;
}

float sdHarmonicShell(vec3 p, float t) {
  float radial = length(p);
  float angle = atan(p.z, p.x);
  float spec = sampleBand(abs(angle) / SONORA_PI);
  float modeA = sin(angle * 4.0 + t * 0.9) * cos(p.y * 3.5);
  float modeB = sin(radial * 5.0 - t * 2.2) * (0.04 + uPunchGroove * 0.06);
  float radius = 0.68 + spec * 0.22 + modeA * (0.06 + uMid * 0.08) + modeB;
  float sphere = radial - radius;
  float ring = length(vec2(length(p.xz) - (0.98 + uBass * 0.14), p.y)) - (0.025 + uFastTransient * 0.025);
  return min(sphere, ring);
}

vec3 calcNormal(vec3 p, float t) {
  vec2 e = vec2(0.0025, -0.0025);
  return normalize(
    e.xyy * sdHarmonicShell(p + e.xyy, t) +
    e.yyx * sdHarmonicShell(p + e.yyx, t) +
    e.yxy * sdHarmonicShell(p + e.yxy, t) +
    e.xxx * sdHarmonicShell(p + e.xxx, t)
  );
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / max(1.0, min(uRes.x, uRes.y));
  // Stationary studio camera lock (aspect-safe framing only)
  vec3 ro = vec3(0.0, 0.36, 2.75);
  vec3 rd = normalize(vec3(uv, -1.65));

  float dist = 0.0;
  float hit = 0.0;
  vec3 pos = ro;
  for (int i = 0; i < 48; i++) {
    pos = ro + rd * dist;
    float d = sdHarmonicShell(pos, uTime);
    if (d < 0.002) {
      hit = 1.0;
      break;
    }
    if (dist > 6.5) break;
    dist += max(0.015, d * 0.85);
  }

  vec3 col = vec3(0.008, 0.012, 0.022);
  float grid = aaGrid(uv * 3.0, 0.5, 1.0);
  col += vec3(0.03, 0.08, 0.13) * grid * exp(-dot(uv, uv) * 1.4);

  if (hit > 0.5) {
    vec3 n = calcNormal(pos, uTime);
    vec3 v = -rd;
    vec3 l = normalize(vec3(0.65, 0.85, 0.72));
    float ndv = max(0.0, dot(n, v));
    float ndl = max(0.0, dot(n, l));
    float fres = schlickFresnel(ndv, 0.05);
    vec3 irid = thinFilmIridescence(ndv, 360.0 + uMid * 220.0 + uHigh * 140.0, 1.46);
    vec3 tempCol = blackbodyKelvinToLinearRgb(2400.0 + uEnergy * 5200.0 + uFastTransient * 3500.0);
    float spec = safePow(max(0.0, dot(reflect(-l, n), v)), 28.0);
    col = irid * (0.18 + ndl * 0.42 + fres * 0.85);
    col += tempCol * spec * (0.65 + uFastTransient * 0.85);
    col += vec3(0.04, 0.16, 0.24) * sqr(1.0 - ndv) * (0.35 + uPunchGroove * 0.65);
  }

  col += filmicHashDither(gl_FragCoord.xy, uTime) * 0.004;
  col = sanitizeHdr3(col, 4.0);
  col = col / (col + vec3(1.0));
  gl_FragColor = vec4(col, 1.0);
}
`;

const TEMPLATE_CQT_RIBBON = `#ifdef GL_OES_standard_derivatives
#extension GL_OES_standard_derivatives : enable
#endif
precision highp float;

#include <sonora/math>
#include <sonora/sdf_aa>
#include <sonora/blackbody>

uniform vec2 uRes;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uFastTransient;
uniform float uPunchGroove;
uniform sampler2D uAudio;

float sampleSpec(float x) {
  return texture2D(uAudio, vec2(clamp(x, 0.0, 1.0), 0.25)).r;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / max(1.0, min(uRes.x, uRes.y));
  // Stationary orthographic ribbon plane
  vec3 col = vec3(0.005, 0.009, 0.014);
  float baseGrid = aaGrid(uv, 0.2, 1.0);
  col += vec3(0.02, 0.06, 0.08) * baseGrid * (0.4 + 0.3 * uEnergy);

  for (int i = 0; i < 6; i++) {
    float fi = float(i) / 5.0;
    float xFreq = clamp((uv.x * 0.55) + 0.5 + (fi - 0.5) * 0.04, 0.02, 0.98);
    float s = sampleSpec(xFreq);
    float wavePhase = uv.x * (3.2 + fi * 2.4) - uTime * (0.85 + fi * 0.28);
    float yOff = (fi - 0.5) * 0.34;
    float amp = 0.08 + s * (0.28 + uPunchGroove * 0.14);
    float curve = yOff + sin(wavePhase) * amp + cos(wavePhase * 0.5 + fi) * 0.03 * uMid;
    float dist = abs(uv.y - curve);
    float line = aaLine(dist, 1.35 + fi * 0.65);
    float halo = exp(-dist * (18.0 - s * 7.0)) * (0.22 + uFastTransient * 0.24);
    vec3 tint = mix(
      vec3(0.14, 0.88, 0.82),
      blackbodyKelvinToLinearRgb(2600.0 + fi * 4800.0 + s * 2800.0),
      0.35 + fi * 0.45
    );
    col += tint * (line * (0.65 + s * 0.85) + halo * (0.45 + uBass * 0.35));
  }

  float vig = 1.0 - smoothstep(0.25, 1.35, length(uv));
  col *= (0.45 + 0.55 * vig);
  col += filmicHashDither(gl_FragCoord.xy, uTime) * 0.003;
  col = sanitizeHdr3(col, 4.0);
  col = col / (col + vec3(1.0));
  gl_FragColor = vec4(col, 1.0);
}
`;

const TEMPLATE_CAUSTIC_FIELD = `#ifdef GL_OES_standard_derivatives
#extension GL_OES_standard_derivatives : enable
#endif
precision highp float;

#include <sonora/math>
#include <sonora/noise_curl>
#include <sonora/optics_dispersion>
#include <sonora/blackbody>

uniform vec2 uRes;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uFastTransient;
uniform float uPunchGroove;
uniform sampler2D uAudio;

float sampleAudio(float x) {
  return texture2D(uAudio, vec2(clamp(x, 0.0, 1.0), 0.25)).r;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / max(1.0, min(uRes.x, uRes.y));
  // Stationary nadir optical tank perspective
  float t = uTime * 0.42;
  vec3 p = vec3(uv * 2.2, t * 0.35);
  vec3 flow = curlNoise3(p * 0.85, t);
  float r = length(uv);
  float spec = sampleAudio(clamp(r * 0.85, 0.02, 0.98));

  float fieldR = fbm3(p + flow * (0.45 + uPunchGroove * 0.25) + vec3(0.03, 0.0, 0.0));
  float fieldG = fbm3(p + flow * (0.45 + uPunchGroove * 0.25));
  float fieldB = fbm3(p + flow * (0.45 + uPunchGroove * 0.25) - vec3(0.03, 0.0, 0.0));

  float ridgeR = safePow(max(0.0, 1.0 - abs(fieldR * 2.0 - 1.0)), 4.5);
  float ridgeG = safePow(max(0.0, 1.0 - abs(fieldG * 2.0 - 1.0)), 4.5);
  float ridgeB = safePow(max(0.0, 1.0 - abs(fieldB * 2.0 - 1.0)), 4.5);

  vec3 caustics = vec3(ridgeR * 0.42, ridgeG * 0.88, ridgeB * 1.15);
  float ndv = clamp(1.0 - r * 0.65, 0.05, 1.0);
  vec3 irid = thinFilmIridescence(ndv, 410.0 + spec * 180.0 + uHigh * 90.0, 1.33);
  vec3 col = vec3(0.004, 0.014, 0.028);
  col += caustics * (0.55 + spec * 0.72 + uFastTransient * 0.65);
  col += irid * sqr(ridgeG) * (0.28 + uMid * 0.45 + uBass * 0.20);
  col += filmicHashDither(gl_FragCoord.xy, uTime) * 0.004;
  col = sanitizeHdr3(col, 4.0);
  col = col / (col + vec3(1.0));
  gl_FragColor = vec4(col, 1.0);
}
`;

export const BUILT_IN_SHADER_TEMPLATES = deepFreeze([
  {
    id: 'harmonic-raymarcher',
    name: 'Harmonic Raymarcher',
    desc: 'Stationary-camera signed-distance harmonic shell with thin-film iridescence and blackbody highlights.',
    fragmentShader: TEMPLATE_HARMONIC_RAYMARCHER,
  },
  {
    id: 'cqt-ribbon',
    name: 'CQT Ribbon',
    desc: 'Anti-aliased multi-band spectral silk ribbons with derivative line precision and blackbody crest tinting.',
    fragmentShader: TEMPLATE_CQT_RIBBON,
  },
  {
    id: 'caustic-field',
    name: 'Caustic Field',
    desc: 'Chromatic curl-advected caustic interference tank driven by transient and groove ballistics.',
    fragmentShader: TEMPLATE_CAUSTIC_FIELD,
  },
]);

// ---------------------------------------------------------------------------
// Internal Built-In SDK Preset Registry
// ---------------------------------------------------------------------------

const _sdkPresetsById = new Map();
const _sdkCanvasRenderers = new Map();
const _sdkCinemaBuilders = new Map();
const _sdkWebglShaders = new Map();
const _sdkMacrosById = new Map();
const _userPresetListeners = new Set();

function normalizeMacros(rawMacros, errors, warnings) {
  if (rawMacros === undefined || rawMacros === null) return [];
  if (!Array.isArray(rawMacros)) {
    errors.push('macros must be an array.');
    return [];
  }
  const seen = new Set();
  const out = [];
  for (let i = 0; i < rawMacros.length; i++) {
    const m = rawMacros[i];
    if (!m || typeof m !== 'object') {
      errors.push(`macros[${i}] must be an object.`);
      continue;
    }
    const id = sanitizeSlug(m.id, '');
    if (!id) {
      errors.push(`macros[${i}].id is required.`);
      continue;
    }
    if (seen.has(id)) {
      warnings.push(`Duplicate macro id "${id}" skipped.`);
      continue;
    }
    seen.add(id);
    const min = Number(m.min);
    const max = Number(m.max);
    if (!Number.isFinite(min) || !Number.isFinite(max) || !(min < max)) {
      errors.push(`macros[${i}] ("${id}") requires finite min < max.`);
      continue;
    }
    const def = clamp(m.default, min, max, (min + max) * 0.5);
    const span = max - min;
    const rawStep = Number(m.step);
    const step = Number.isFinite(rawStep) && rawStep > 0 ? Math.min(rawStep, span) : Number((span / 20).toFixed(4));
    out.push({
      id,
      label: typeof m.label === 'string' && m.label.trim() ? m.label.trim().slice(0, 80) : id,
      min,
      max,
      default: def,
      step,
      unit: typeof m.unit === 'string' ? m.unit.slice(0, 12) : '',
    });
  }
  return out;
}

function normalizeOpticalOverrides(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const themeCand = typeof src.vfdThemeId === 'string' ? src.vfdThemeId : (typeof src.themeId === 'string' ? src.themeId : '');
  const finishCand = typeof src.chassisFinish === 'string' ? src.chassisFinish : (typeof src.finish === 'string' ? src.finish : '');
  const vfdThemeId = VALID_VFD_THEMES.has(themeCand) ? themeCand : null;
  const chassisFinish = VALID_CHASSIS_FINISHES.has(finishCand) ? finishCand : null;
  const vfdPrimaryHex = sanitizeHex(src.vfdPrimaryHex ?? src.primaryHex) || null;
  const vfdPeakHex = sanitizeHex(src.vfdPeakHex ?? src.peakHex) || null;
  const macrosOut = {};
  if (src.macros && typeof src.macros === 'object' && !Array.isArray(src.macros)) {
    for (const [k, v] of Object.entries(src.macros)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      const num = Number(v);
      if (Number.isFinite(num)) macrosOut[k] = num;
    }
  }
  return {
    exposure: clamp(src.exposure, 0.25, 2.5, 1.0),
    bloom: clamp(src.bloom, 0.0, 2.5, 1.0),
    contrast: clamp(src.contrast, 0.4, 2.2, 1.0),
    reactivity: clamp(src.reactivity, 0.1, 3.0, 1.0),
    vfdThemeId,
    vfdPrimaryHex,
    vfdPeakHex,
    chassisFinish,
    filamentGlow: clamp(src.filamentGlow, 0.0, 1.0, 0.65),
    meshIntensity: clamp(src.meshIntensity, 0.0, 1.0, 0.55),
    macros: macrosOut,
  };
}

/**
 * Validate and normalize a Sonora preset specification or user variant.
 * Never throws; returns `{ ok, errors, warnings, normalized }`.
 */
export function validatePresetSpec(spec) {
  const errors = [];
  const warnings = [];

  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return { ok: false, errors: ['Preset spec must be a plain object.'], warnings, normalized: null };
  }
  if (hasForbiddenKey(spec)) {
    return { ok: false, errors: ['Preset spec contains disallowed prototype keys.'], warnings, normalized: null };
  }

  const rawId = typeof spec.id === 'string' ? spec.id.trim() : '';
  const id = sanitizeSlug(rawId, '');
  if (!id || id.length < 2) {
    errors.push('Preset id must be a non-empty alphanumeric slug (at least 2 chars).');
  }

  const name = typeof spec.name === 'string' ? spec.name.trim().slice(0, 100) : '';
  if (!name) {
    errors.push('Preset name is required.');
  }

  const engine = typeof spec.engine === 'string' ? spec.engine.trim() : '';
  if (!VALID_ENGINES.has(engine)) {
    errors.push(`Preset engine must be one of: ${Array.from(VALID_ENGINES).join(', ')}.`);
  }

  const category = typeof spec.category === 'string' && spec.category.trim()
    ? spec.category.trim().slice(0, 64)
    : 'Custom Variants';
  if (!spec.category || !String(spec.category).trim()) {
    warnings.push('Missing category; defaulted to "Custom Variants".');
  }

  if (spec.stationaryCamera === false || spec.allowCameraPan === true) {
    errors.push('Stationary camera lock violation: presets must keep stationaryCamera enabled.');
  }

  const macros = normalizeMacros(spec.macros, errors, warnings);
  const opticalOverrides = normalizeOpticalOverrides(spec.opticalOverrides || spec.optical || spec.overrides);

  let fragmentShader = null;
  let linkedShader = null;
  if (spec.fragmentShader !== undefined && spec.fragmentShader !== null && spec.fragmentShader !== '') {
    if (typeof spec.fragmentShader !== 'string') {
      errors.push('fragmentShader must be a string.');
    } else {
      fragmentShader = spec.fragmentShader;
      if (UNSAFE_SHADER_DERIV_RE.test(fragmentShader)) {
        errors.push('Shader must stay WebGL 1 compatible (use sonoraDeriv/aaLine instead of bare derivative helpers).');
      }
      if (CAMERA_PAN_RE.test(fragmentShader)) {
        errors.push('Stationary camera lock violation: interactive camera-pan uniforms/markers are disallowed.');
      }
      const glslCheck = validateGlslSource(fragmentShader);
      if (!glslCheck.ok) {
        for (let i = 0; i < glslCheck.errors.length; i++) {
          errors.push(`GLSL: ${glslCheck.errors[i]}`);
        }
      }
      if (Array.isArray(glslCheck.warnings)) {
        for (let i = 0; i < glslCheck.warnings.length; i++) {
          warnings.push(`GLSL: ${glslCheck.warnings[i]}`);
        }
      }
      linkedShader = glslCheck.linkedCode || null;
      if (engine === 'webgl') {
        if (!/\buFastTransient\b/.test(fragmentShader)) {
          warnings.push('Custom WebGL shader should reference uFastTransient for crisp transient response.');
        }
        if (!/\buPunchGroove\b/.test(fragmentShader)) {
          warnings.push('Custom WebGL shader should reference uPunchGroove for groove elasticity.');
        }
      }
    }
  }

  const normalized = {
    schemaVersion: PRESET_SCHEMA_VERSION,
    id,
    name,
    engine,
    category,
    tag: typeof spec.tag === 'string' && spec.tag.trim() ? spec.tag.trim().slice(0, 140) : 'Custom Sonora preset',
    accent: sanitizeHex(spec.accent) || '#49f5e0',
    basePresetId: typeof spec.basePresetId === 'string' ? sanitizeSlug(spec.basePresetId, '') || null : null,
    canvasMode: typeof spec.canvasMode === 'string' ? sanitizeSlug(spec.canvasMode, '') || null : null,
    cinemaMode: typeof spec.cinemaMode === 'string' ? sanitizeSlug(spec.cinemaMode, '') || null : null,
    shaderMode: typeof spec.shaderMode === 'string' ? sanitizeSlug(spec.shaderMode, '') || null : null,
    author: typeof spec.author === 'string' ? spec.author.trim().slice(0, 64) : '',
    stationaryCamera: true,
    isUserVariant: Boolean(spec.isUserVariant),
    macros,
    opticalOverrides,
    fragmentShader,
    updatedAt: typeof spec.updatedAt === 'string' ? spec.updatedAt : new Date().toISOString(),
  };

  if (linkedShader) {
    normalized.hasValidGlsl = errors.every((e) => !e.startsWith('GLSL:'));
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    normalized,
  };
}

/**
 * Register a built-in SDK preset (with optional canvasRenderer, cinemaBuilder, webglShader hooks).
 * Returns the frozen preset descriptor object.
 */
export function defineSonoraPreset(spec) {
  const result = validatePresetSpec(spec);
  if (!result.ok) {
    throw new Error(`Invalid Sonora preset spec: ${result.errors.join(' ')}`);
  }
  const n = result.normalized;
  const frozenMacros = deepFreeze(n.macros.map((m) => ({ ...m })));
  const presetObj = deepFreeze({
    ...n,
    isUserVariant: false,
    macros: frozenMacros,
  });

  _sdkPresetsById.set(presetObj.id, presetObj);
  _sdkMacrosById.set(presetObj.id, frozenMacros);

  if (typeof spec.canvasRenderer === 'function') {
    const modeKey = presetObj.canvasMode || presetObj.id;
    _sdkCanvasRenderers.set(modeKey, spec.canvasRenderer);
  }
  if (typeof spec.cinemaBuilder === 'function') {
    const modeKey = presetObj.cinemaMode || presetObj.id;
    _sdkCinemaBuilders.set(modeKey, spec.cinemaBuilder);
  }
  if (typeof spec.webglShader === 'function' || typeof spec.webglShader === 'string' || presetObj.fragmentShader) {
    const modeKey = presetObj.shaderMode || presetObj.id;
    const shaderEntry = spec.webglShader || presetObj.fragmentShader;
    _sdkWebglShaders.set(modeKey, shaderEntry);
  }

  return presetObj;
}

export function getSdkPresets() {
  return Array.from(_sdkPresetsById.values());
}

export function getSdkPresetById(id) {
  if (typeof id !== 'string') return null;
  return _sdkPresetsById.get(id) || null;
}

export function getSdkCanvasRenderer(mode) {
  if (typeof mode !== 'string') return null;
  return _sdkCanvasRenderers.get(mode) || null;
}

export function getSdkCinemaBuilder(mode) {
  if (typeof mode !== 'string') return null;
  return _sdkCinemaBuilders.get(mode) || null;
}

export function getSdkWebglShader(mode) {
  if (typeof mode !== 'string') return null;
  return _sdkWebglShaders.get(mode) || null;
}

export function getSdkMacrosForPreset(id) {
  if (typeof id !== 'string') return Object.freeze([]);
  return _sdkMacrosById.get(id) || Object.freeze([]);
}

// ---------------------------------------------------------------------------
// User Custom Preset Variants (persisted under SONORA_STORAGE_KEYS.USER_PRESETS)
// ---------------------------------------------------------------------------

function readUserVariantList(opts) {
  const data = readStorageJson(SONORA_STORAGE_KEYS.USER_PRESETS, [], opts);
  if (!Array.isArray(data)) return [];
  return data.filter((item) => item && typeof item === 'object' && !Array.isArray(item) && !hasForbiddenKey(item) && typeof item.id === 'string');
}

function notifyUserPresetsChanged(list) {
  for (const cb of _userPresetListeners) {
    try {
      cb(list);
    } catch {
      // Isolate listener errors from storage mutations.
    }
  }
}

export function getUserPresetVariants(opts = {}) {
  return readUserVariantList(opts).map((item) => ({ ...item }));
}

export function saveUserPresetVariant(spec, opts = {}) {
  const now = new Date().toISOString();
  const candidate = spec && typeof spec === 'object'
    ? {
        ...spec,
        id: spec.id ? String(spec.id) : `user-${sanitizeSlug(spec.name, 'variant')}-${Date.now().toString(36)}`,
        isUserVariant: true,
        updatedAt: now,
      }
    : spec;

  const check = validatePresetSpec(candidate);
  if (!check.ok) {
    return { ok: false, preset: null, errors: check.errors, warnings: check.warnings };
  }

  const saved = {
    ...check.normalized,
    isUserVariant: true,
    updatedAt: now,
  };
  const list = readUserVariantList(opts);
  const idx = list.findIndex((item) => item.id === saved.id);
  if (idx >= 0) {
    list[idx] = saved;
  } else {
    list.push(saved);
  }
  writeStorageJson(SONORA_STORAGE_KEYS.USER_PRESETS, list, opts);
  notifyUserPresetsChanged(list.map((item) => ({ ...item })));
  return { ok: true, preset: { ...saved }, errors: [], warnings: check.warnings };
}

export function deleteUserPresetVariant(id, opts = {}) {
  if (typeof id !== 'string' || !id.trim()) return false;
  const list = readUserVariantList(opts);
  const next = list.filter((item) => item.id !== id);
  if (next.length === list.length) return false;
  writeStorageJson(SONORA_STORAGE_KEYS.USER_PRESETS, next, opts);
  notifyUserPresetsChanged(next.map((item) => ({ ...item })));
  return true;
}

export function onUserPresetsChanged(cb) {
  if (typeof cb !== 'function') return () => {};
  _userPresetListeners.add(cb);
  return () => {
    _userPresetListeners.delete(cb);
  };
}

// ---------------------------------------------------------------------------
// Per-Preset Optical & VFD Override Store (SONORA_STORAGE_KEYS.OVERRIDES)
// Preserves any existing unrelated analyzer keys on the same preset entry!
// ---------------------------------------------------------------------------

function readOverridesMap(opts) {
  const data = readStorageJson(SONORA_STORAGE_KEYS.OVERRIDES, {}, opts);
  if (!data || typeof data !== 'object' || Array.isArray(data) || hasForbiddenKey(data)) {
    return {};
  }
  return { ...data };
}

export function getPresetOpticalOverrides(presetId, opts = {}) {
  const map = readOverridesMap(opts);
  const raw = typeof presetId === 'string' && Object.prototype.hasOwnProperty.call(map, presetId)
    ? map[presetId]
    : null;
  return normalizeOpticalOverrides(raw);
}

export function setPresetOpticalOverrides(presetId, partial, opts = {}) {
  if (typeof presetId !== 'string' || !presetId.trim()) {
    return normalizeOpticalOverrides(null);
  }
  const map = readOverridesMap(opts);
  const existingEntry = map[presetId] && typeof map[presetId] === 'object' && !Array.isArray(map[presetId])
    ? { ...map[presetId] }
    : {};
  const mergedInput = {
    ...existingEntry,
    ...(partial && typeof partial === 'object' && !hasForbiddenKey(partial) ? partial : {}),
  };
  if (partial && partial.macros && typeof partial.macros === 'object' && !hasForbiddenKey(partial.macros)) {
    mergedInput.macros = {
      ...(existingEntry.macros && typeof existingEntry.macros === 'object' ? existingEntry.macros : {}),
      ...partial.macros,
    };
  }
  const normalized = normalizeOpticalOverrides(mergedInput);
  map[presetId] = {
    ...existingEntry,
    ...normalized,
  };
  writeStorageJson(SONORA_STORAGE_KEYS.OVERRIDES, map, opts);
  return normalized;
}

export function resetPresetOpticalOverrides(presetId, opts = {}) {
  if (typeof presetId === 'string' && presetId.trim()) {
    const map = readOverridesMap(opts);
    if (Object.prototype.hasOwnProperty.call(map, presetId)) {
      const entry = map[presetId];
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const cleaned = { ...entry };
        for (let i = 0; i < OPTICAL_OVERRIDE_KEYS.length; i++) {
          delete cleaned[OPTICAL_OVERRIDE_KEYS[i]];
        }
        if (Object.keys(cleaned).length === 0) {
          delete map[presetId];
        } else {
          map[presetId] = cleaned;
        }
      } else {
        delete map[presetId];
      }
      writeStorageJson(SONORA_STORAGE_KEYS.OVERRIDES, map, opts);
    }
  }
  return normalizeOpticalOverrides(null);
}

// ---------------------------------------------------------------------------
// .sonora-preset.json Sharing Round-Trip
// ---------------------------------------------------------------------------

/**
 * Serialize a preset ID or preset descriptor into a portable `.sonora-preset.json` string.
 */
export function exportPresetJson(idOrSpec, opts = {}) {
  let presetObj = null;
  if (typeof idOrSpec === 'string') {
    presetObj = getSdkPresetById(idOrSpec)
      || readUserVariantList(opts).find((item) => item.id === idOrSpec)
      || null;
    if (!presetObj) {
      throw new Error(`Preset "${idOrSpec}" not found for export.`);
    }
  } else if (idOrSpec && typeof idOrSpec === 'object') {
    presetObj = idOrSpec;
  } else {
    throw new Error('exportPresetJson expects a preset ID or preset object.');
  }

  const check = validatePresetSpec(presetObj);
  if (!check.ok) {
    throw new Error(`Cannot export invalid preset: ${check.errors.join(' ')}`);
  }

  const hasExplicitOverrides = Boolean(
    typeof idOrSpec === 'object'
    && idOrSpec !== null
    && idOrSpec.opticalOverrides
    && typeof idOrSpec.opticalOverrides === 'object'
  );
  const payload = {
    magic: PRESET_FILE_MAGIC,
    schemaVersion: PRESET_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    preset: {
      ...check.normalized,
      opticalOverrides: hasExplicitOverrides
        ? check.normalized.opticalOverrides
        : (presetObj.id ? getPresetOpticalOverrides(presetObj.id, opts) : check.normalized.opticalOverrides),
    },
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Parse, validate, sanitize, link-check GLSL (if present), and persist an imported `.sonora-preset.json`.
 * Never throws on malformed JSON or invalid payloads.
 */
export function importPresetJson(rawJson, opts = {}) {
  if (typeof rawJson !== 'string' || !rawJson.trim()) {
    return { ok: false, preset: null, errors: ['Empty preset JSON payload.'], warnings: [] };
  }
  if (rawJson.length > 512 * 1024) {
    return { ok: false, preset: null, errors: ['Preset JSON exceeds 512 KB size limit.'], warnings: [] };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      ok: false,
      preset: null,
      errors: [`Invalid JSON: ${err && err.message ? err.message : 'parse error'}`],
      warnings: [],
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, preset: null, errors: ['Preset envelope must be a JSON object.'], warnings: [] };
  }
  if (hasForbiddenKey(parsed)) {
    return { ok: false, preset: null, errors: ['Preset JSON contains disallowed prototype keys.'], warnings: [] };
  }
  if (parsed.magic !== PRESET_FILE_MAGIC) {
    return { ok: false, preset: null, errors: [`Invalid preset magic (expected "${PRESET_FILE_MAGIC}").`], warnings: [] };
  }
  const version = Number(parsed.schemaVersion);
  if (!Number.isInteger(version) || version < 1 || version > PRESET_SCHEMA_VERSION) {
    return {
      ok: false,
      preset: null,
      errors: [`Unsupported preset schemaVersion: ${String(parsed.schemaVersion)}`],
      warnings: [],
    };
  }
  if (!parsed.preset || typeof parsed.preset !== 'object' || Array.isArray(parsed.preset)) {
    return { ok: false, preset: null, errors: ['Preset envelope is missing "preset" object.'], warnings: [] };
  }

  const candidate = {
    ...parsed.preset,
    isUserVariant: true,
  };
  const check = validatePresetSpec(candidate);
  if (!check.ok) {
    return { ok: false, preset: null, errors: check.errors, warnings: check.warnings };
  }

  // Verify GLSL links cleanly through the stdlib DAG if a custom shader is present.
  if (candidate.fragmentShader) {
    try {
      linkSonoraGlsl(candidate.fragmentShader);
    } catch (err) {
      return {
        ok: false,
        preset: null,
        errors: [`GLSL link failed: ${err && err.message ? err.message : 'unknown error'}`],
        warnings: check.warnings,
      };
    }
  }

  const saveRes = saveUserPresetVariant(candidate, opts);
  if (!saveRes.ok) {
    return { ok: false, preset: null, errors: saveRes.errors, warnings: [...check.warnings, ...saveRes.warnings] };
  }
  if (saveRes.preset && saveRes.preset.opticalOverrides) {
    setPresetOpticalOverrides(saveRes.preset.id, saveRes.preset.opticalOverrides, opts);
  }
  return {
    ok: true,
    preset: saveRes.preset,
    errors: [],
    warnings: saveRes.warnings,
  };
}
