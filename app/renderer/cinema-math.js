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

/**
 * Rolling 40-frame hysteresis frame-time governor enforcing < 8.3ms GPU target up to 5K ultrawide.
 * Steps down volumetric/bloom scale and DPR smoothly if rolling average exceeds 8.3ms,
 * and steps back up only when sustained average stays below 6.2ms (zero oscillation/pop).
 */
export class FrameTimeGovernor {
  constructor({
    windowSize = 40,
    downgradeMs = 8.3,
    upgradeMs = 6.2,
    cooldownFrames = 75,
    isSoftwareGl = false,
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

    if (this.isSoftwareGl) {
      this.tier = 2;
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
    if (this.isSoftwareGl) {
      return {
        tier: this.tier,
        dpr: 1.0,
        bloomScale: 0.5,
        volumetricScale: 0.5,
        particleScale: 1.0,
        msaaSamples: 0,
      };
    }

    const safeWidth = Math.max(320, viewportWidth || 1920);
    const is4kPlus = safeWidth >= 3840;
    // Crisp native DPR capped at 1.5 above 4K width and 2.0 below 4K width
    const tierMaxDpr = is4kPlus
      ? ([1.5, 1.35, 1.2, 1.0][this.tier] || 1.0)
      : ([2.0, 1.75, 1.5, 1.25][this.tier] || 1.25);
    const bloomScale = [0.5, 0.5, 0.42, 0.35][this.tier] || 0.35;
    const volumetricScale = [0.5, 0.5, 0.42, 0.35][this.tier] || 0.35;
    // Eliminate 4x MSAA RGBA16F bandwidth explosion above 4K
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
    };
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
