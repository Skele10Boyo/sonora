// Sonora Cinema 3D — Pure Camera Framing, Frame-Time Governor & Procedural Math
// Zero DOM dependencies so every math invariant is fast and unit-tested under node:test.

/**
 * Computes an aspect-adaptive camera distance with locked vertical FOV so hero subjects
 * stay cleanly framed inside a 4:3 safe zone without clipping, while 21:9 and 32:9
 * ultrawide monitors seamlessly reveal panoramic terrain, debris rings, and dust lanes.
 */
export function computeAdaptiveCameraDistance({
  baseDist = 18,
  vFovDeg = 42,
  aspect = 16 / 9,
  refAspect = 16 / 9,
  safeMinAspect = 4 / 3,
  heroHalfWidth = 6.2,
  margin = 1.14,
  minFactor = 0.94,
  maxFactor = 1.46,
} = {}) {
  const safeAspect = Math.max(0.5, Math.min(6.0, Number(aspect) || 1.7777));
  const halfVFovRad = (Math.max(15, Math.min(85, vFovDeg)) * Math.PI) / 360;
  const tanHalfV = Math.tan(halfVFovRad);
  const tanHalfH = tanHalfV * safeAspect;

  // Distance required to fit heroHalfWidth * margin cleanly inside horizontal frustum
  const requiredForWidth = (heroHalfWidth * margin) / Math.max(0.15, tanHalfH);

  // Smooth pull-back when narrower than reference 16:9; gentle panoramic hold on ultrawide
  let factor = 1.0;
  if (safeAspect < refAspect) {
    const narrowT = Math.min(1, (refAspect - safeAspect) / Math.max(0.1, refAspect - safeMinAspect));
    factor = 1.0 + narrowT * 0.30;
  } else if (safeAspect > refAspect) {
    const wideT = Math.min(1, (safeAspect - refAspect) / (32 / 9 - refAspect));
    factor = 1.0 - wideT * 0.05;
  }

  const target = Math.max(baseDist * factor, requiredForWidth);
  const clamped = Math.max(baseDist * minFactor, Math.min(baseDist * maxFactor, target));
  return clamped;
}

// BEGIN_GPU_CALIBRATION
export const CALIBRATED_GOVERNOR_THRESHOLDS = Object.freeze({
  default: Object.freeze({ downgradeMs: 8.3, upgradeMs: 6.2 }),
  cinema3d: Object.freeze({ downgradeMs: 8.3, upgradeMs: 6.2 }),
  webgl2: Object.freeze({ downgradeMs: 8.3, upgradeMs: 6.2 }),
  hardware: Object.freeze({ downgradeMs: 8.3, upgradeMs: 6.2 }),
});
// END_GPU_CALIBRATION

import { SONORA_STORAGE_KEYS } from './storage-keys.js';

export const GPU_CALIBRATION_STORAGE_KEY = SONORA_STORAGE_KEYS.GPU_CALIBRATION_V1;

const ALLOWED_RESOLUTION_TIERS = new Set(['5k-ultrawide', 'qhd-4k', 'hd']);
const QUALITY_TIER_LABELS = ['native-sharp', 'high', 'balanced', 'perf-guarded'];
const SHELL_GAPS = [701, 301, 132, 57, 23, 10, 4, 1];
const _defaultPercentileScratch = new Float32Array(120);

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

function roundPos3(n) {
  const r = round3(n);
  return r > 0 ? r : n;
}

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function shellSortFloat32(buf, count) {
  for (let g = 0; g < SHELL_GAPS.length; g++) {
    const gap = SHELL_GAPS[g];
    if (gap >= count) continue;
    for (let i = gap; i < count; i++) {
      const temp = buf[i];
      let j = i;
      while (j >= gap && buf[j - gap] > temp) {
        buf[j] = buf[j - gap];
        j -= gap;
      }
      buf[j] = temp;
    }
  }
}

function lerpSortedPercentile(sortedBuf, count, p) {
  if (count <= 0) return 0;
  if (count === 1) return sortedBuf[0];
  const pct = Math.max(0, Math.min(1, Number(p) || 0));
  const rank = pct * (count - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return sortedBuf[lo];
  return sortedBuf[lo] * (1 - (rank - lo)) + sortedBuf[hi] * (rank - lo);
}

export function classifyResolutionTier(viewportWidth) {
  const w = Number(viewportWidth) || 0;
  if (w >= 3840) return '5k-ultrawide';
  if (w >= 2560) return 'qhd-4k';
  return 'hd';
}

export function computeFloatPercentile(sortedOrUnsorted, count, p, scratch = null) {
  if (!sortedOrUnsorted) return 0;
  const requested = count === undefined ? (sortedOrUnsorted.length || 0) : (count | 0);
  const n = Math.min(sortedOrUnsorted.length || 0, Math.max(0, requested));
  if (n <= 0) return 0;

  const buf = scratch && scratch.length >= n
    ? scratch
    : (n <= _defaultPercentileScratch.length ? _defaultPercentileScratch : new Float32Array(n));
  for (let i = 0; i < n; i++) {
    buf[i] = sortedOrUnsorted[i];
  }
  shellSortFloat32(buf, n);
  return lerpSortedPercentile(buf, n, p);
}

function isUltra120MetricsEligible(resolutionTier, sampleCount, p95Ms, meanMs) {
  return (
    resolutionTier === '5k-ultrawide'
    && sampleCount >= 60
    && Number.isFinite(p95Ms) && p95Ms > 0 && p95Ms < 4.2
    && Number.isFinite(meanMs) && meanMs > 0 && meanMs < 4.2
  );
}

const SOFTWARE_RASTERIZER_RE = /SwiftShader|llvmpipe|Software|Microsoft Basic Render/i;

/**
 * Checks WEBGL_debug_renderer_info (UNMASKED_RENDERER_WEBGL / RENDERER) for known
 * software rasterizers (SwiftShader, llvmpipe, Software, Microsoft Basic Render).
 */
export function isSoftwareRasterizer(gl) {
  if (!gl || typeof gl.getParameter !== 'function') return false;
  try {
    let rendererStr = '';
    if (typeof gl.getExtension === 'function') {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg && dbg.UNMASKED_RENDERER_WEBGL !== undefined) {
        rendererStr = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
      }
    }
    if (!rendererStr) {
      rendererStr = String(gl.getParameter(gl.RENDERER) || '');
    }
    return SOFTWARE_RASTERIZER_RE.test(rendererStr);
  } catch {
    return false;
  }
}

/**
 * Resolves active render profile ('reference-unleashed' | 'ci-software').
 * Explicit ?profile=reference-unleashed wins; otherwise ?profile=ci-software,
 * isSoftwareGl, or a detected software rasterizer selects 'ci-software'.
 */
export function resolveRenderProfile({ gl = null, isSoftwareGl = false, search = '' } = {}) {
  let requested = '';
  if (typeof search === 'string' && search.length > 0) {
    try {
      const q = search.startsWith('?')
        ? search
        : (search.includes('?') ? search.slice(search.indexOf('?')) : search);
      requested = String(new URLSearchParams(q).get('profile') || '').trim().toLowerCase();
    } catch {}
  }
  if (requested === 'reference-unleashed') return 'reference-unleashed';
  if (requested === 'ci-software' || isSoftwareGl || (gl && isSoftwareRasterizer(gl))) {
    return 'ci-software';
  }
  return 'reference-unleashed';
}

/**
 * Frame-time governor supporting three modes:
 *   - 'unleashed' (default on hardware GPUs): tier locked at 0, native DPR up to 2.5, 4x MSAA.
 *   - 'ci-software' (default on software rasterizers): lightweight budget, 0x MSAA, DPR 1.0.
 *   - 'adaptive' (strictly opt-in via setMode('adaptive')): rolling hysteresis auto-scaling.
 */
export class FrameTimeGovernor {
  constructor({
    windowSize = 40,
    downgradeMs = 8.3,
    upgradeMs = 6.2,
    cooldownFrames = 75,
    isSoftwareGl = false,
    mode = null,
  } = {}) {
    this.windowSize = Math.max(8, windowSize | 0);
    this.downgradeMs = downgradeMs;
    this.upgradeMs = upgradeMs;
    this.cooldownFrames = Math.max(10, cooldownFrames | 0);
    this.isSoftwareGl = Boolean(isSoftwareGl);

    this._samples = new Float32Array(this.windowSize);
    this._samples.fill(6.0);
    this._head = 0;
    this._count = 0;
    this._sum = 6.0 * this.windowSize;
    this._cooldown = 0;
    this.tier = 0; // 0 = Native Sharp, 1 = High, 2 = Balanced, 3 = Perf-Guarded
    this.avgMs = 6.0;
    this.targetFps = 0;
    this.ultra120Active = false;

    const initialMode = (mode === 'unleashed' || mode === 'adaptive' || mode === 'ci-software')
      ? mode
      : (this.isSoftwareGl ? 'ci-software' : 'unleashed');
    this.mode = initialMode;
    this.unthrottled = (this.mode === 'unleashed');
    if (this.mode === 'ci-software') {
      this.tier = 2;
    }
  }

  setMode(mode) {
    if (mode !== 'unleashed' && mode !== 'adaptive' && mode !== 'ci-software') {
      return this.mode;
    }
    this.mode = mode;
    this.unthrottled = (this.mode === 'unleashed');
    if (this.mode === 'unleashed') {
      this.tier = 0;
      this._cooldown = 0;
    } else if (this.mode === 'ci-software') {
      this.tier = 2;
      this.ultra120Active = false;
      this._cooldown = 0;
    }
    return this.mode;
  }

  get qualityTierLabel() {
    if (this.ultra120Active && this.mode !== 'ci-software' && this.tier === 0) {
      return 'ultra-120hz';
    }
    return QUALITY_TIER_LABELS[this.tier] || 'perf-guarded';
  }

  applyCalibratedTier(tierName = 'default') {
    const entry = CALIBRATED_GOVERNOR_THRESHOLDS[tierName] || CALIBRATED_GOVERNOR_THRESHOLDS.default;
    if (entry && Number.isFinite(entry.downgradeMs) && Number.isFinite(entry.upgradeMs)) {
      this.downgradeMs = entry.downgradeMs;
      this.upgradeMs = entry.upgradeMs;
    }
    return { downgradeMs: this.downgradeMs, upgradeMs: this.upgradeMs };
  }

  setTargetFps(fps = 0) {
    const n = Number(fps);
    this.targetFps = Number.isFinite(n) && n > 0 ? Math.max(30, Math.min(240, Math.round(n))) : 0;
    if (this.targetFps === 0 || this.targetFps <= 60) {
      this.downgradeMs = 8.3;
      this.upgradeMs = 6.2;
    } else {
      const budgetMs = 1000 / this.targetFps;
      this.downgradeMs = Math.max(3.5, Math.min(8.3, budgetMs * 0.94));
      this.upgradeMs = Math.max(2.4, Math.min(6.2, budgetMs * 0.72));
    }
    return this.targetFps;
  }

  updateUltra120({ timingSource, viewportWidth, sampleCount, p95Ms, avgMs } = {}) {
    const safeWidth = Number(viewportWidth) || 0;
    const safeSamples = Number(sampleCount) || 0;
    const hasP95 = Number.isFinite(p95Ms);
    const hasAvg = Number.isFinite(avgMs);

    if (
      this.mode === 'ci-software'
      || this.tier > 0
      || timingSource !== 'gpu-timer'
      || safeWidth < 3840
      || (hasP95 && p95Ms >= 6.5)
      || (hasAvg && avgMs > 5.8)
    ) {
      this.ultra120Active = false;
      return this.ultra120Active;
    }

    if (
      this.mode !== 'ci-software'
      && this.tier === 0
      && timingSource === 'gpu-timer'
      && safeWidth >= 3840
      && safeSamples >= 60
      && hasP95
      && p95Ms < 4.2
      && (!hasAvg || avgMs < 4.2)
    ) {
      this.ultra120Active = true;
    }
    return this.ultra120Active;
  }

  recordFrame(frameMs) {
    const ms = Number.isFinite(frameMs) ? Math.max(1.0, Math.min(100.0, frameMs)) : 8.3;
    if (this._count < this.windowSize) {
      if (this._count === 0) this._sum = 0;
      this._samples[this._head] = ms;
      this._sum += ms;
      this._count += 1;
    } else {
      this._sum -= this._samples[this._head];
      this._samples[this._head] = ms;
      this._sum += ms;
    }
    this._head = (this._head + 1) % this.windowSize;
    this.avgMs = this._sum / Math.max(1, this._count);

    if (this.mode === 'ci-software') {
      this.tier = 2;
      this.ultra120Active = false;
      return false;
    }

    if (this.mode === 'unleashed') {
      this.tier = 0;
      return false;
    }

    if (this._cooldown > 0) {
      this._cooldown -= 1;
      return false;
    }
    if (this._count < this.windowSize) return false;

    let changed = false;
    if (this.avgMs > this.downgradeMs && this.tier < 3) {
      this.tier += 1;
      this.ultra120Active = false;
      this._cooldown = this.cooldownFrames;
      changed = true;
    } else if (this.avgMs < this.upgradeMs && this.tier > 0) {
      this.tier -= 1;
      this._cooldown = this.cooldownFrames;
      changed = true;
    }
    return changed;
  }

  getBudget(devicePixelRatio = 1, userQuality = 1.5, viewportWidth = 1920) {
    if (this.mode === 'ci-software') {
      return {
        tier: this.tier,
        dpr: 1.0,
        bloomScale: 0.5,
        volumetricScale: 0.5,
        particleScale: 1.0,
        msaaSamples: 0,
        ultra120Active: false,
        qualityTierLabel: this.qualityTierLabel,
        reflectionScale: 0.35,
        fluidSharpnessScale: 1.0,
        mode: this.mode,
        unthrottled: false,
      };
    }

    if (this.mode === 'unleashed') {
      this.tier = 0;
      const dpr = Math.min(Math.max(1.0, (devicePixelRatio || 1) * (userQuality / 1.5)), 2.5);
      return {
        tier: 0,
        dpr,
        bloomScale: 1.0,
        volumetricScale: 1.0,
        particleScale: 1.0,
        msaaSamples: 4,
        ultra120Active: Boolean(this.ultra120Active),
        qualityTierLabel: this.ultra120Active ? 'ultra-120hz' : (QUALITY_TIER_LABELS[0] || 'native-sharp'),
        reflectionScale: 0.75,
        fluidSharpnessScale: 1.25,
        mode: this.mode,
        unthrottled: true,
      };
    }

    const safeWidth = Math.max(320, viewportWidth || 1920);
    const is4kPlus = safeWidth >= 3840;
    const isUltra120 = Boolean(this.ultra120Active && this.tier === 0 && is4kPlus);
    // Opt-in adaptive DPR capped at 1.5 above 4K width and 2.0 below 4K width
    const tierMaxDpr = is4kPlus
      ? ([1.5, 1.35, 1.2, 1.0][this.tier] || 1.0)
      : ([2.0, 1.75, 1.5, 1.25][this.tier] || 1.25);
    const bloomScale = isUltra120 ? 0.65 : ([0.5, 0.5, 0.42, 0.35][this.tier] || 0.35);
    const volumetricScale = isUltra120 ? 0.62 : ([0.5, 0.5, 0.42, 0.35][this.tier] || 0.35);
    const reflectionScale = isUltra120 ? 0.75 : 0.5;
    const fluidSharpnessScale = isUltra120 ? 1.25 : 1.0;
    const msaaSamples = is4kPlus ? 0 : (this.tier === 0 ? 2 : 0);

    const rawDpr = Math.max(1.0, Math.min(devicePixelRatio || 1, is4kPlus ? 1.5 : 2.0))
      * Math.max(0.75, Math.min(1.25, userQuality / 1.5));
    const max5kDpr = 5120 / safeWidth;
    const dpr = Math.max(1.0, Math.min(rawDpr, tierMaxDpr, max5kDpr));

    return {
      tier: this.tier,
      dpr,
      bloomScale,
      volumetricScale,
      particleScale: 1.0,
      msaaSamples,
      ultra120Active: isUltra120,
      qualityTierLabel: isUltra120 ? 'ultra-120hz' : (QUALITY_TIER_LABELS[this.tier] || 'perf-guarded'),
      reflectionScale,
      fluidSharpnessScale,
      mode: this.mode,
      unthrottled: false,
    };
  }
}

// ---------------- Autonomous Physical-GPU Self-Calibration ----------------

function resolveStorage(storage) {
  try {
    return storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  } catch {
    return null;
  }
}

function validateGpuCalibrationPayload(payload) {
  if (!isPlainObject(payload) || payload.schemaVersion !== 1 || !isPlainObject(payload.buckets)) {
    return null;
  }
  const normalizedBuckets = {};
  const entries = Object.entries(payload.buckets);
  for (let i = 0; i < entries.length; i++) {
    const [key, entry] = entries[i];
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (!isPlainObject(entry)) return null;
    if (typeof entry.renderer !== 'string' || !entry.renderer.trim()) return null;
    if (!ALLOWED_RESOLUTION_TIERS.has(entry.resolutionTier)) return null;
    if (!Number.isInteger(entry.sampleCount) || entry.sampleCount < 0) return null;
    if (!Number.isFinite(entry.p50Ms) || entry.p50Ms <= 0) return null;
    if (!Number.isFinite(entry.p95Ms) || entry.p95Ms <= 0) return null;
    if (!Number.isFinite(entry.meanMs) || entry.meanMs <= 0) return null;
    if (entry.p50Ms > entry.p95Ms + 1e-6) return null;

    const renderer = entry.renderer.trim();
    const vendor = typeof entry.vendor === 'string' && entry.vendor.trim() ? entry.vendor.trim() : 'unknown-vendor';
    const updatedAt = typeof entry.updatedAt === 'string' && !Number.isNaN(Date.parse(entry.updatedAt))
      ? entry.updatedAt
      : null;
    const p95Ms = Math.max(entry.p50Ms, entry.p95Ms);
    normalizedBuckets[key] = {
      renderer,
      vendor,
      resolutionTier: entry.resolutionTier,
      sampleCount: entry.sampleCount,
      p50Ms: entry.p50Ms,
      p95Ms,
      meanMs: entry.meanMs,
      ultra120Eligible: isUltra120MetricsEligible(entry.resolutionTier, entry.sampleCount, p95Ms, entry.meanMs),
      updatedAt,
    };
  }
  return {
    schemaVersion: 1,
    updatedAt: typeof payload.updatedAt === 'string' && !Number.isNaN(Date.parse(payload.updatedAt))
      ? payload.updatedAt
      : null,
    buckets: normalizedBuckets,
  };
}

export function saveGpuCalibrationToStorage(payload, storage = undefined, storageKey = GPU_CALIBRATION_STORAGE_KEY) {
  const valid = validateGpuCalibrationPayload(payload);
  if (!valid) return false;
  const store = resolveStorage(storage);
  if (!store || typeof store.setItem !== 'function') return false;
  try {
    store.setItem(storageKey, JSON.stringify(valid));
    return true;
  } catch {
    return false;
  }
}

export function loadGpuCalibrationFromStorage(storage = undefined, storageKey = GPU_CALIBRATION_STORAGE_KEY) {
  const store = resolveStorage(storage);
  if (!store || typeof store.getItem !== 'function') return null;
  try {
    const raw = store.getItem(storageKey);
    if (typeof raw !== 'string' || !raw.trim()) return null;
    const parsed = JSON.parse(raw);
    return validateGpuCalibrationPayload(parsed);
  } catch {
    return null;
  }
}

function normalizeRendererKey(renderer) {
  const raw = typeof renderer === 'string' && renderer.trim() ? renderer.trim() : 'unknown-gpu';
  return raw.toLowerCase().replace(/\s+/g, ' ').slice(0, 160);
}

function makeCalibrationBucketKey(renderer, resolutionTier) {
  return `${normalizeRendererKey(renderer)}::${resolutionTier}`;
}

function slugifyId(str) {
  return String(str || 'gpu')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'gpu';
}

export class GpuAutoCalibrator {
  constructor({
    storageKey = GPU_CALIBRATION_STORAGE_KEY,
    bucketCapacity = 120,
    warmupFrames = 15,
  } = {}) {
    this.storageKey = typeof storageKey === 'string' && storageKey.trim()
      ? storageKey.trim()
      : GPU_CALIBRATION_STORAGE_KEY;
    this.bucketCapacity = Math.max(8, bucketCapacity | 0);
    this.warmupFrames = Math.max(0, warmupFrames | 0);

    this._scratchSort = new Float32Array(this.bucketCapacity);
    this._buckets = new Map();
    this._presets = new Map();
    this._warmupLeft = this.warmupFrames;
    this._ctx = {
      renderer: 'unknown-gpu',
      vendor: 'unknown-vendor',
      viewportWidth: 1920,
      viewportHeight: 1080,
      dpr: 1,
      timingSource: 'cpu-ema',
      resolutionTier: 'hd',
      bucketKey: makeCalibrationBucketKey('unknown-gpu', 'hd'),
    };
  }

  setContext({ renderer, vendor, viewportWidth, viewportHeight, dpr, timingSource } = {}) {
    if (typeof renderer === 'string') {
      this._ctx.renderer = renderer.trim() || 'unknown-gpu';
    }
    if (typeof vendor === 'string') {
      this._ctx.vendor = vendor.trim() || 'unknown-vendor';
    }
    if (Number.isFinite(viewportWidth) && viewportWidth > 0) {
      this._ctx.viewportWidth = viewportWidth;
    }
    if (Number.isFinite(viewportHeight) && viewportHeight > 0) {
      this._ctx.viewportHeight = viewportHeight;
    }
    if (Number.isFinite(dpr) && dpr > 0) {
      this._ctx.dpr = dpr;
    }
    if (typeof timingSource === 'string' && timingSource.trim()) {
      this._ctx.timingSource = timingSource.trim();
    }
    this._ctx.resolutionTier = classifyResolutionTier(this._ctx.viewportWidth);
    this._ctx.bucketKey = makeCalibrationBucketKey(this._ctx.renderer, this._ctx.resolutionTier);
    return { ...this._ctx };
  }

  onPresetChange() {
    this._warmupLeft = this.warmupFrames;
    return this._warmupLeft;
  }

  _getOrCreateBucket(renderer, vendor, resolutionTier) {
    const cleanRenderer = typeof renderer === 'string' && renderer.trim() ? renderer.trim() : 'unknown-gpu';
    const cleanVendor = typeof vendor === 'string' && vendor.trim() ? vendor.trim() : 'unknown-vendor';
    const key = makeCalibrationBucketKey(cleanRenderer, resolutionTier);
    let bucket = this._buckets.get(key);
    if (!bucket) {
      bucket = {
        key,
        renderer: cleanRenderer,
        vendor: cleanVendor,
        resolutionTier,
        samples: new Float32Array(this.bucketCapacity),
        head: 0,
        count: 0,
        totalCount: 0,
        sum: 0,
        p50Ms: 0,
        p95Ms: 0,
        meanMs: 0,
        ultra120Eligible: false,
        updatedAtMs: 0,
        dirty: false,
        sinceRecompute: 0,
        persisted: false,
        persistedSampleCount: 0,
      };
      this._buckets.set(key, bucket);
    } else if (cleanVendor !== 'unknown-vendor') {
      bucket.vendor = cleanVendor;
    }
    return bucket;
  }

  _getOrCreatePreset(presetId, engine, tier) {
    let entry = this._presets.get(presetId);
    if (!entry) {
      entry = {
        presetId,
        engine,
        tier,
        samples: new Float32Array(this.bucketCapacity),
        head: 0,
        count: 0,
        sum: 0,
        p50Ms: 0,
        p95Ms: 0,
        meanMs: 0,
        dirty: false,
        sinceRecompute: 0,
        lastCpuMs: 0,
        lastWallMs: 0,
        lastQualityLevel: 0,
        lastDrawCalls: 0,
        lastSceneDrawCalls: 0,
        lastTriangles: 0,
      };
      this._presets.set(presetId, entry);
    } else {
      entry.engine = engine;
      entry.tier = tier;
    }
    return entry;
  }

  _recomputeStats(target, isBucket) {
    const n = target.count;
    if (n <= 0) {
      target.dirty = false;
      target.sinceRecompute = 0;
      return;
    }
    const buf = this._scratchSort;
    let exactSum = 0;
    for (let i = 0; i < n; i++) {
      const v = target.samples[i];
      buf[i] = v;
      exactSum += v;
    }
    shellSortFloat32(buf, n);
    target.sum = exactSum;
    target.meanMs = exactSum / n;
    target.p50Ms = lerpSortedPercentile(buf, n, 0.5);
    target.p95Ms = Math.max(target.p50Ms, lerpSortedPercentile(buf, n, 0.95));
    target.dirty = false;
    target.sinceRecompute = 0;
    if (isBucket) {
      target.ultra120Eligible = isUltra120MetricsEligible(
        target.resolutionTier,
        n,
        target.p95Ms,
        target.meanMs
      );
    }
  }

  _readBucketState(bucket) {
    if (!bucket || (bucket.count === 0 && !bucket.persisted)) {
      return { sampleCount: 0, p50Ms: 0, p95Ms: 0, meanMs: 0, ultra120Eligible: false };
    }
    const sampleCount = bucket.count > 0 ? bucket.count : bucket.persistedSampleCount;
    return {
      sampleCount,
      p50Ms: bucket.p50Ms,
      p95Ms: bucket.p95Ms,
      meanMs: bucket.meanMs,
      ultra120Eligible: bucket.ultra120Eligible,
    };
  }

  recordSample(gpuMs, meta = {}) {
    const timingSource = meta.timingSource ?? this._ctx.timingSource;
    const renderer = meta.renderer ?? this._ctx.renderer;
    const vendor = meta.vendor ?? this._ctx.vendor;
    const viewportWidth = meta.viewportWidth ?? this._ctx.viewportWidth;
    const resolutionTier = classifyResolutionTier(viewportWidth);
    const bucketKey = makeCalibrationBucketKey(renderer, resolutionTier);

    if (timingSource !== 'gpu-timer' || !(Number.isFinite(gpuMs) && gpuMs > 0 && gpuMs < 200)) {
      const existing = this._readBucketState(this._buckets.get(bucketKey));
      return { recorded: false, bucketKey, ...existing };
    }

    if (this._warmupLeft > 0) {
      this._warmupLeft -= 1;
      const existing = this._readBucketState(this._buckets.get(bucketKey));
      return { recorded: false, bucketKey, ...existing };
    }

    const bucket = this._getOrCreateBucket(renderer, vendor, resolutionTier);
    if (bucket.count < this.bucketCapacity) {
      if (bucket.count === 0) {
        bucket.sum = 0;
        bucket.head = 0;
        bucket.persisted = false;
      }
      bucket.samples[bucket.head] = gpuMs;
      bucket.sum += gpuMs;
      bucket.count += 1;
    } else {
      bucket.sum -= bucket.samples[bucket.head];
      bucket.samples[bucket.head] = gpuMs;
      bucket.sum += gpuMs;
    }
    bucket.head = (bucket.head + 1) % this.bucketCapacity;
    bucket.totalCount += 1;
    bucket.meanMs = bucket.sum / Math.max(1, bucket.count);
    bucket.updatedAtMs = Date.now();
    bucket.dirty = true;
    bucket.sinceRecompute += 1;

    if (bucket.count === 1 || bucket.count === 60 || bucket.sinceRecompute >= 15 || meta.recompute === true) {
      this._recomputeStats(bucket, true);
    } else {
      bucket.ultra120Eligible = isUltra120MetricsEligible(
        bucket.resolutionTier,
        bucket.count,
        bucket.p95Ms,
        bucket.meanMs
      );
    }

    if (typeof meta.presetId === 'string' && meta.presetId.trim()) {
      const presetId = meta.presetId.trim();
      const engine = typeof meta.engine === 'string' && meta.engine.trim() ? meta.engine.trim() : 'cinema3d';
      const tier = typeof meta.tier === 'string' && meta.tier.trim() ? meta.tier.trim() : 'cinema3d';
      const p = this._getOrCreatePreset(presetId, engine, tier);
      if (p.count < this.bucketCapacity) {
        if (p.count === 0) p.sum = 0;
        p.samples[p.head] = gpuMs;
        p.sum += gpuMs;
        p.count += 1;
      } else {
        p.sum -= p.samples[p.head];
        p.samples[p.head] = gpuMs;
        p.sum += gpuMs;
      }
      p.head = (p.head + 1) % this.bucketCapacity;
      p.meanMs = p.sum / Math.max(1, p.count);
      p.dirty = true;
      p.sinceRecompute += 1;
      if (Number.isFinite(meta.cpuMs) && meta.cpuMs >= 0) p.lastCpuMs = meta.cpuMs;
      if (Number.isFinite(meta.wallMs) && meta.wallMs >= 0) p.lastWallMs = meta.wallMs;
      if (Number.isFinite(meta.qualityLevel) && meta.qualityLevel >= 0) p.lastQualityLevel = meta.qualityLevel;
      if (Number.isFinite(meta.drawCalls) && meta.drawCalls >= 0) p.lastDrawCalls = meta.drawCalls;
      if (Number.isFinite(meta.sceneDrawCalls) && meta.sceneDrawCalls >= 0) p.lastSceneDrawCalls = meta.sceneDrawCalls;
      if (Number.isFinite(meta.triangles) && meta.triangles >= 0) p.lastTriangles = meta.triangles;
      if (p.count === 1 || p.sinceRecompute >= 15 || meta.recompute === true) {
        this._recomputeStats(p, false);
      }
    }

    return {
      recorded: true,
      bucketKey: bucket.key,
      sampleCount: bucket.count,
      p50Ms: bucket.p50Ms,
      p95Ms: bucket.p95Ms,
      meanMs: bucket.meanMs,
      ultra120Eligible: bucket.ultra120Eligible,
    };
  }

  getBucketSummary(renderer = this._ctx.renderer, viewportWidth = this._ctx.viewportWidth) {
    const resolutionTier = classifyResolutionTier(viewportWidth);
    const key = makeCalibrationBucketKey(renderer, resolutionTier);
    const bucket = this._buckets.get(key);
    if (!bucket || (bucket.count === 0 && !bucket.persisted)) return null;
    if (bucket.dirty) this._recomputeStats(bucket, true);
    return {
      renderer: bucket.renderer,
      resolutionTier: bucket.resolutionTier,
      sampleCount: bucket.count > 0 ? bucket.count : bucket.persistedSampleCount,
      p50Ms: bucket.p50Ms,
      p95Ms: bucket.p95Ms,
      meanMs: bucket.meanMs,
      ultra120Eligible: bucket.ultra120Eligible,
      updatedAt: bucket.updatedAtMs ? new Date(bucket.updatedAtMs).toISOString() : null,
    };
  }

  getAllBuckets() {
    const out = [];
    for (const bucket of this._buckets.values()) {
      if (bucket.count === 0 && !bucket.persisted) continue;
      if (bucket.dirty) this._recomputeStats(bucket, true);
      out.push({
        renderer: bucket.renderer,
        resolutionTier: bucket.resolutionTier,
        sampleCount: bucket.count > 0 ? bucket.count : bucket.persistedSampleCount,
        p50Ms: bucket.p50Ms,
        p95Ms: bucket.p95Ms,
        meanMs: bucket.meanMs,
        ultra120Eligible: bucket.ultra120Eligible,
        updatedAt: bucket.updatedAtMs ? new Date(bucket.updatedAtMs).toISOString() : null,
      });
    }
    return out;
  }

  save(storage = undefined) {
    const buckets = {};
    for (const bucket of this._buckets.values()) {
      const sampleCount = bucket.count > 0 ? bucket.count : bucket.persistedSampleCount;
      if (sampleCount <= 0 && !bucket.persisted) continue;
      if (bucket.dirty) this._recomputeStats(bucket, true);
      if (!(bucket.p50Ms > 0 && bucket.p95Ms > 0 && bucket.meanMs > 0)) continue;
      const p50Ms = roundPos3(bucket.p50Ms);
      const p95Ms = Math.max(p50Ms, roundPos3(bucket.p95Ms));
      const meanMs = roundPos3(bucket.meanMs);
      buckets[bucket.key] = {
        renderer: bucket.renderer,
        vendor: bucket.vendor,
        resolutionTier: bucket.resolutionTier,
        sampleCount,
        p50Ms,
        p95Ms,
        meanMs,
        ultra120Eligible: isUltra120MetricsEligible(bucket.resolutionTier, sampleCount, p95Ms, meanMs),
        updatedAt: bucket.updatedAtMs ? new Date(bucket.updatedAtMs).toISOString() : new Date().toISOString(),
      };
    }
    return saveGpuCalibrationToStorage(
      {
        schemaVersion: 1,
        updatedAt: new Date().toISOString(),
        buckets,
      },
      storage,
      this.storageKey
    );
  }

  load(storage = undefined) {
    const data = loadGpuCalibrationFromStorage(storage, this.storageKey);
    if (!data) return false;
    const entries = Object.values(data.buckets);
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const bucket = this._getOrCreateBucket(entry.renderer, entry.vendor, entry.resolutionTier);
      bucket.count = 0;
      bucket.head = 0;
      bucket.sum = 0;
      bucket.dirty = false;
      bucket.sinceRecompute = 0;
      bucket.persisted = true;
      bucket.persistedSampleCount = entry.sampleCount;
      bucket.p50Ms = entry.p50Ms;
      bucket.p95Ms = entry.p95Ms;
      bucket.meanMs = entry.meanMs;
      bucket.ultra120Eligible = isUltra120MetricsEligible(
        entry.resolutionTier,
        entry.sampleCount,
        entry.p95Ms,
        entry.meanMs
      );
      bucket.updatedAtMs = entry.updatedAt ? (Date.parse(entry.updatedAt) || Date.now()) : Date.now();
    }
    return true;
  }

  exportCalibratedTelemetryReport({ userAgent, viewport, width, height } = {}) {
    const results = [];
    let maxSampleCount = 0;
    let fallbackRenderer = '';
    let fallbackVendor = '';

    for (const p of this._presets.values()) {
      if (p.count <= 0) continue;
      if (p.dirty) this._recomputeStats(p, false);
      maxSampleCount = Math.max(maxSampleCount, p.count);
      const p50Ms = roundPos3(p.p50Ms);
      const p95Ms = Math.max(p50Ms, roundPos3(p.p95Ms));
      const meanMs = roundPos3(p.meanMs);
      results.push({
        presetId: p.presetId,
        engine: p.engine,
        tier: p.tier,
        p50Ms,
        p95Ms,
        meanMs,
        gpuMs: meanMs,
        cpuMs: round3(p.lastCpuMs),
        wallMs: round3(p.lastWallMs),
        timingSource: 'gpu-timer',
        qualityLevel: p.lastQualityLevel,
        drawCalls: p.lastDrawCalls,
        sceneDrawCalls: p.lastSceneDrawCalls,
        triangles: p.lastTriangles,
      });
    }

    const bucketList = [];
    for (const bucket of this._buckets.values()) {
      const sampleCount = bucket.count > 0 ? bucket.count : bucket.persistedSampleCount;
      if (sampleCount <= 0 && !bucket.persisted) continue;
      if (bucket.dirty) this._recomputeStats(bucket, true);
      if (!(bucket.p50Ms > 0 && bucket.p95Ms > 0 && bucket.meanMs > 0)) continue;
      bucketList.push({ bucket, sampleCount });
      maxSampleCount = Math.max(maxSampleCount, sampleCount);
      if (!fallbackRenderer && bucket.renderer) fallbackRenderer = bucket.renderer;
      if (!fallbackVendor && bucket.vendor) fallbackVendor = bucket.vendor;
    }

    if (results.length === 0 && bucketList.length > 0) {
      const seenIds = new Set();
      for (let i = 0; i < bucketList.length; i++) {
        const { bucket } = bucketList[i];
        let presetId = `calibrated-${slugifyId(bucket.renderer)}-${bucket.resolutionTier}`;
        if (seenIds.has(presetId)) presetId = `${presetId}-${i}`;
        seenIds.add(presetId);
        const p50Ms = roundPos3(bucket.p50Ms);
        const p95Ms = Math.max(p50Ms, roundPos3(bucket.p95Ms));
        const meanMs = roundPos3(bucket.meanMs);
        results.push({
          presetId,
          engine: 'cinema3d',
          tier: 'cinema3d',
          p50Ms,
          p95Ms,
          meanMs,
          gpuMs: meanMs,
          cpuMs: 0,
          wallMs: 0,
          timingSource: 'gpu-timer',
          qualityLevel: 0,
          drawCalls: 0,
          sceneDrawCalls: 0,
          triangles: 0,
        });
      }
    }

    const safeWidth = Math.max(1, Math.round(Number(width ?? viewport?.width ?? this._ctx.viewportWidth) || 1920));
    const safeHeight = Math.max(1, Math.round(Number(height ?? viewport?.height ?? this._ctx.viewportHeight) || 1080));
    const safeDpr = Math.max(0.5, Number(viewport?.dpr ?? this._ctx.dpr) || 1);
    const hasGpuResults = results.length > 0;
    const renderer = (this._ctx.renderer && this._ctx.renderer !== 'unknown-gpu' ? this._ctx.renderer : fallbackRenderer) || 'unknown-gpu';
    const vendor = (this._ctx.vendor && this._ctx.vendor !== 'unknown-vendor' ? this._ctx.vendor : fallbackVendor) || 'unknown-vendor';
    const resolvedUa = typeof userAgent === 'string' && userAgent.trim()
      ? userAgent.trim()
      : (typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string' && navigator.userAgent.trim()
        ? navigator.userAgent
        : 'Sonora-AutoCalibrator');

    const report = {
      schemaVersion: 1,
      timestamp: new Date().toISOString(),
      renderer,
      vendor,
      userAgent: resolvedUa,
      viewport: {
        width: safeWidth,
        height: safeHeight,
        dpr: safeDpr,
      },
      width: safeWidth,
      height: safeHeight,
      framesPerPreset: Math.max(1, Math.round(maxSampleCount || this.bucketCapacity)),
      timingSource: hasGpuResults ? 'gpu-timer' : 'cpu-ema',
      results,
    };
    if (!hasGpuResults) {
      report.warnings = ['No calibrated gpu-timer samples captured yet'];
    }
    return report;
  }
}

// ---------------- Deterministic Seamless Tileable Procedural Noise ----------------

export function hash2Tile(ix, iy, periodX, periodY, seed = 0) {
  const x = ((ix % periodX) + periodX) % periodX;
  const y = ((iy % periodY) + periodY) % periodY;
  let n = (x * 374761393 + y * 668265263 + (seed | 0) * 1442695041) | 0;
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177) | 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function tileableValueNoise2D(u, v, periodX, periodY, seed = 0) {
  const x = u * periodX;
  const y = v * periodY;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const a = hash2Tile(ix, iy, periodX, periodY, seed);
  const b = hash2Tile(ix + 1, iy, periodX, periodY, seed);
  const c = hash2Tile(ix, iy + 1, periodX, periodY, seed);
  const d = hash2Tile(ix + 1, iy + 1, periodX, periodY, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

export function tileableFbm2D(u, v, basePeriod = 8, octaves = 5, seed = 0) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += tileableValueNoise2D(u, v, p, p, seed + i * 31) * amp;
    norm += amp;
    p *= 2;
    amp *= 0.5;
  }
  return sum / Math.max(1e-6, norm);
}

export function tileableRidged2D(u, v, basePeriod = 8, octaves = 5, seed = 0) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let i = 0; i < octaves; i++) {
    const n = tileableValueNoise2D(u, v, p, p, seed + i * 53);
    const r = 1.0 - Math.abs(n * 2.0 - 1.0);
    sum += r * r * amp;
    norm += amp;
    p *= 2;
    amp *= 0.5;
  }
  return sum / Math.max(1e-6, norm);
}

/**
 * Seamless tileable Voronoi F1 and F2-F1 (edge fissure distance) for fractured
 * basalt crusts, planetary tectonic plates, and convective cellular patterns.
 */
export function tileableVoronoi2D(u, v, cells = 8, seed = 0) {
  const x = u * cells;
  const y = v * cells;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;

  let d1 = 9.0;
  let d2 = 9.0;
  let bestId = 0;

  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = ix + ox;
      const cy = iy + oy;
      const rx = hash2Tile(cx, cy, cells, cells, seed + 11);
      const ry = hash2Tile(cx, cy, cells, cells, seed + 29);
      const dx = ox + rx - fx;
      const dy = oy + ry - fy;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        bestId = hash2Tile(cx, cy, cells, cells, seed + 71);
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  return { f1: d1, edge: Math.max(0, d2 - d1), id: bestId };
}

/**
 * Analytic continuous volcanic terrain heightfield evaluator shared between the 3D
 * displaced caldera mesh and magma channel placement so lava rivers follow true gullies.
 */
export function evalVolcanoTerrain(x, z) {
  // Normalized world coordinates: hero stratovolcano centered at (0, -6)
  const vx = x;
  const vz = z + 4.5;
  const r = Math.hypot(vx, vz);
  const ang = Math.atan2(vz, vx);

  // Asymmetric breached stratovolcano profile
  const coneSlope = 14.5 * Math.exp(-Math.pow(r / 17.5, 1.38));

  // Deep dramatic caldera bowl at the summit (radius ~4.4) with jagged rim peaks
  const rimNoise = Math.sin(ang * 3.0 + 0.6) * 0.72 + Math.cos(ang * 5.0 - 1.1) * 0.48 + Math.sin(ang * 9.0 + 2.1) * 0.25;
  const calderaRadius = 4.35 + rimNoise * 0.55;
  const craterBowl = 5.6 * Math.exp(-Math.pow(r / Math.max(1.8, calderaRadius * 0.72), 2.4));

  // Breached front lip facing camera (+Z) so magma lake & primary rivers spill down toward viewer
  const frontAngleDiff = Math.atan2(Math.sin(ang - Math.PI * 0.5), Math.cos(ang - Math.PI * 0.5));
  const breachMask = Math.exp(-Math.pow(frontAngleDiff / 0.42, 2.0)) * Math.exp(-Math.pow((r - 4.4) / 2.6, 2.0));

  // Radial eroded drainage gullies (3 major braided lava chutes + secondary flanks)
  const gullyAngles = [Math.PI * 0.52, Math.PI * 0.34, Math.PI * 0.72, Math.PI * 0.16, Math.PI * 0.88];
  let gullyCarve = 0;
  let lavaChannel = 0;
  for (let i = 0; i < gullyAngles.length; i++) {
    const ga = gullyAngles[i];
    // Sinusoidal meandering path down the slope
    const meander = Math.sin(r * 0.34 + i * 2.1) * 0.12 + Math.cos(r * 0.68 - i * 1.4) * 0.05;
    const da = Math.atan2(Math.sin(ang - ga - meander), Math.cos(ang - ga - meander));
    const angularWidth = (i < 3 ? 0.085 : 0.065) * (0.75 + 0.35 * Math.min(1, r / 18));
    const radialMask = Math.max(0, Math.min(1, (r - 2.6) / 2.2)) * Math.exp(-Math.pow(Math.max(0, r - 20) / 14, 2.0));
    const g = Math.exp(-Math.pow(da / angularWidth, 2.0)) * radialMask;
    gullyCarve += g * (i < 3 ? 1.15 : 0.75);
    if (i < 3) {
      lavaChannel = Math.max(lavaChannel, g);
    } else {
      lavaChannel = Math.max(lavaChannel, g * 0.65);
    }
  }

  // Multi-scale jagged basalt ridges extending seamlessly across 32:9 ultrawide flanks (±110)
  const u1 = x * 0.012 + 0.5;
  const v1 = z * 0.012 + 0.5;
  const ridgeBase = tileableRidged2D(u1, v1, 6, 4, 17);
  const fineCrag = tileableFbm2D(x * 0.032 + 0.5, z * 0.032 + 0.5, 8, 3, 41);

  // Flanking subsidiary volcanic massifs on left & right wings (fills 21:9 & 32:9 dramatically!)
  const leftPeakR = Math.hypot(x + 34, z + 14);
  const rightPeakR = Math.hypot(x - 38, z + 16);
  const farLeftR = Math.hypot(x + 68, z + 22);
  const farRightR = Math.hypot(x - 72, z + 20);
  const flanks = 7.8 * Math.exp(-Math.pow(leftPeakR / 18.5, 1.5))
    + 8.4 * Math.exp(-Math.pow(rightPeakR / 19.5, 1.5))
    + 6.2 * Math.exp(-Math.pow(farLeftR / 22.0, 1.45))
    + 6.6 * Math.exp(-Math.pow(farRightR / 23.0, 1.45));

  // Foreground volcanic valley / basalt apron
  const slopeCrag = (ridgeBase * 3.1 + (fineCrag - 0.5) * 1.4) * (0.35 + 0.65 * Math.min(1, r / 12));
  const y = coneSlope - craterBowl - breachMask * 2.15 + flanks + slopeCrag - gullyCarve;

  // Summit lava lake factor inside caldera floor
  const craterLake = Math.exp(-Math.pow(r / 3.25, 3.2));
  const magmaIntensity = Math.min(1, Math.max(craterLake, lavaChannel * 0.96));

  return { y, magma: magmaIntensity, craterLake, ridge: ridgeBase };
}

/**
 * Physically grounded blackbody thermal color ramp (linear HDR RGB).
 * t in [0..1]: 0 = obsidian crust -> crimson -> molten orange -> yellow-white HDR core.
 */
export function evalBlackbodyHDR(t, intensity = 1.0) {
  const x = Math.max(0, Math.min(1.5, t));
  if (x < 0.25) {
    const k = x / 0.25;
    return [k * 0.42 * intensity, k * k * 0.035 * intensity, 0.004 * intensity];
  }
  if (x < 0.6) {
    const k = (x - 0.25) / 0.35;
    return [
      (0.42 + k * 1.55) * intensity,
      (0.035 + k * k * 0.58) * intensity,
      (0.004 + k * k * 0.05) * intensity,
    ];
  }
  const k = Math.min(1.5, (x - 0.6) / 0.4);
  return [
    (1.97 + k * 2.2) * intensity,
    (0.615 + k * 2.05) * intensity,
    (0.054 + k * k * 1.45) * intensity,
  ];
}
