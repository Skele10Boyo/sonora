// Sonora — Bounded LRU Static-Plate Offscreen Cache for 2D Hardware Decks
// Stage 1 (cached once per resize/DPR/theme/control-state): chassis, shadows,
// brushed textures, bevels, knobs/buttons, graticules, unlit segment grids, silkscreen.
// Stage 2 (per rAF): 1:1 physical-pixel blit + live animated meters, needles, reels, traces.

/**
 * Resolve effective backing-store scale factor from a 2D context transform.
 * Clamped safely to [0.5, 4] so headless mocks and ultrawide DPR caps behave cleanly.
 */
export function resolveCanvasDpr(ctx, fallback = 1) {
  let dpr = fallback;
  try {
    if (ctx && typeof ctx.getTransform === 'function') {
      const m = ctx.getTransform();
      if (m && Number.isFinite(m.a) && m.a > 0) dpr = m.a;
    }
  } catch {
    dpr = fallback;
  }
  return Math.max(0.5, Math.min(4, Math.round(dpr * 1000) / 1000));
}

/**
 * Quantized ambient-backdrop signature so imperceptible lerp ticks do not thrash
 * offscreen plate rebuilds while theme, lighting rig, exposure, and palette shifts invalidate.
 */
export function ambientVariantKey(ambient) {
  if (!ambient) return 'noamb';
  const c0 = ambient.curRgb?.[0] || [0, 0, 0];
  const c1 = ambient.curRgb?.[1] || [0, 0, 0];
  const q = (v) => (v >> 4);
  const expQ = Math.round((ambient.stageExposure ?? 1) * 20);
  const bloomQ = Math.round((ambient.stageBloom ?? 1) * 20);
  return `${ambient.enabled ? 1 : 0}:${ambient.themeId || 'dark'}:${ambient.isLight ? 1 : 0}:${ambient.lightingRig || 'studio'}:${expQ}:${bloomQ}:${q(c0[0])},${q(c0[1])},${q(c0[2])}:${q(c1[0])},${q(c1[1])},${q(c1[2])}`;
}

export class DeckPlateCache {
  constructor({ maxEntries = 48, maxGlowSprites = 96, canvasFactory = null } = {}) {
    this.maxEntries = Math.max(1, maxEntries | 0);
    this.maxGlowSprites = Math.max(8, maxGlowSprites | 0);
    this._canvasFactory = typeof canvasFactory === 'function' ? canvasFactory : null;
    this._entries = new Map();
    this._glowSprites = new Map();
    this._hits = 0;
    this._misses = 0;
    this._evictions = 0;
  }

  _createCanvas(pw, ph) {
    let canvas = null;
    if (this._canvasFactory) {
      canvas = this._canvasFactory(pw, ph);
    } else if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      canvas = document.createElement('canvas');
    }
    if (!canvas || typeof canvas.getContext !== 'function') return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    if (canvas.width !== pw) canvas.width = pw;
    if (canvas.height !== ph) canvas.height = ph;
    return { canvas, ctx };
  }

  _releaseCanvas(entry) {
    if (!entry || !entry.canvas) return;
    try {
      entry.canvas.width = 1;
      entry.canvas.height = 1;
    } catch {
      // Ignore read-only mock dimension properties.
    }
    entry.meta = null;
  }

  _buildKey(presetId, pw, ph, dprKey, variantKey) {
    return `${presetId}|${pw}|${ph}|${dprKey}|${variantKey}`;
  }

  /**
   * Fetch an LRU-cached static plate or render it on miss.
   * Returns `{ canvas, ctx, key, presetId, pixelWidth, pixelHeight, dpr, hit, meta }`
   * or `null` if no DOM/factory canvas is available.
   */
  getOrRender({ presetId, w, h, dpr = 1, variantKey = '' }, drawPlateFn) {
    const safeW = Math.max(1, Number(w) || 1);
    const safeH = Math.max(1, Number(h) || 1);
    const safeDpr = Math.max(0.5, Math.min(4, Number(dpr) || 1));
    const dprKey = Math.round(safeDpr * 1000) / 1000;
    const pw = Math.max(1, Math.round(safeW * dprKey));
    const ph = Math.max(1, Math.round(safeH * dprKey));
    const key = this._buildKey(presetId, pw, ph, dprKey, variantKey);

    const existing = this._entries.get(key);
    if (existing) {
      // Refresh LRU order (delete + re-insert makes it MRU)
      this._entries.delete(key);
      this._entries.set(key, existing);
      existing.hit = true;
      this._hits++;
      return existing;
    }

    this._misses++;

    // Reuse evicted canvas backing element when at capacity to avoid DOM/VRAM churn
    let recycled = null;
    if (this._entries.size >= this.maxEntries) {
      const oldestKey = this._entries.keys().next().value;
      if (oldestKey !== undefined) {
        recycled = this._entries.get(oldestKey);
        this._entries.delete(oldestKey);
        this._evictions++;
      }
    }

    let canvas;
    let ctx;
    if (recycled && recycled.canvas && recycled.ctx) {
      canvas = recycled.canvas;
      ctx = recycled.ctx;
      if (canvas.width !== pw) canvas.width = pw;
      if (canvas.height !== ph) canvas.height = ph;
    } else {
      const created = this._createCanvas(pw, ph);
      if (!created) return null;
      canvas = created.canvas;
      ctx = created.ctx;
    }

    // Clear exact physical backing buffer before drawing in logical CSS space
    if (typeof ctx.save === 'function') ctx.save();
    if (typeof ctx.setTransform === 'function') ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (typeof ctx.clearRect === 'function') ctx.clearRect(0, 0, pw, ph);
    if (typeof ctx.setTransform === 'function') ctx.setTransform(dprKey, 0, 0, dprKey, 0, 0);

    const entry = {
      canvas,
      ctx,
      key,
      presetId,
      pixelWidth: pw,
      pixelHeight: ph,
      dpr: dprKey,
      hit: false,
      meta: null,
    };

    try {
      const resultMeta = drawPlateFn(ctx, safeW, safeH, dprKey);
      if (resultMeta !== undefined && entry.meta == null) {
        entry.meta = resultMeta;
      }
    } catch (err) {
      if (typeof ctx.restore === 'function') ctx.restore();
      this._releaseCanvas(entry);
      throw err;
    }

    if (typeof ctx.restore === 'function') ctx.restore();
    this._entries.set(key, entry);
    return entry;
  }

  /**
   * Blit cached physical-pixel plate 1:1 onto targetCtx to avoid double-DPR blur.
   * Restores the caller's logical transform afterward for Stage 2 dynamic overlays.
   */
  blit(targetCtx, entry, { clear = true } = {}) {
    if (!targetCtx || !entry || !entry.canvas) return false;
    if (typeof targetCtx.save === 'function') targetCtx.save();
    if (typeof targetCtx.setTransform === 'function') targetCtx.setTransform(1, 0, 0, 1, 0, 0);
    targetCtx.globalAlpha = 1;
    targetCtx.globalCompositeOperation = 'source-over';
    if (clear && typeof targetCtx.clearRect === 'function') {
      const cw = targetCtx.canvas?.width || entry.pixelWidth;
      const ch = targetCtx.canvas?.height || entry.pixelHeight;
      targetCtx.clearRect(0, 0, cw, ch);
    }
    targetCtx.drawImage(entry.canvas, 0, 0);
    if (typeof targetCtx.restore === 'function') targetCtx.restore();
    return true;
  }

  _parseColorRgb(colorHex) {
    const raw = String(colorHex || '#38bdf8').trim();
    if (raw.startsWith('#')) {
      const hex = raw.slice(1);
      if (hex.length === 3) {
        const r = parseInt(hex[0] + hex[0], 16) || 0;
        const g = parseInt(hex[1] + hex[1], 16) || 0;
        const b = parseInt(hex[2] + hex[2], 16) || 0;
        return `${r},${g},${b}`;
      }
      if (hex.length >= 6) {
        const r = parseInt(hex.slice(0, 2), 16) || 0;
        const g = parseInt(hex.slice(2, 4), 16) || 0;
        const b = parseInt(hex.slice(4, 6), 16) || 0;
        return `${r},${g},${b}`;
      }
    }
    const rgbMatch = raw.match(/(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/);
    if (rgbMatch) {
      return `${Math.min(255, +rgbMatch[1])},${Math.min(255, +rgbMatch[2])},${Math.min(255, +rgbMatch[3])}`;
    }
    return '56,189,248';
  }

  /**
   * Fetch or bake a HiDPI radial soft phosphor glow sprite for fast drawImage() halation blits.
   * Returns `{ canvas, size, half, radius, dpr, rgb }` or `null` in canvas-less environments.
   */
  getGlowSprite(colorHex, radiusPx = 16, dpr = 1) {
    const rgb = this._parseColorRgb(colorHex);
    const r = Math.max(2, Math.min(256, Math.round(Number(radiusPx) || 16)));
    const safeDpr = Math.max(0.5, Math.min(4, Math.round((Number(dpr) || 1) * 4) / 4));
    const key = `${rgb}|${r}|${safeDpr}`;

    const existing = this._glowSprites.get(key);
    if (existing) {
      this._glowSprites.delete(key);
      this._glowSprites.set(key, existing);
      return existing;
    }

    const size = r * 2;
    const pw = Math.max(2, Math.round(size * safeDpr));
    const ph = pw;

    let recycled = null;
    if (this._glowSprites.size >= this.maxGlowSprites) {
      const oldestKey = this._glowSprites.keys().next().value;
      if (oldestKey !== undefined) {
        recycled = this._glowSprites.get(oldestKey);
        this._glowSprites.delete(oldestKey);
      }
    }

    let canvas;
    let ctx;
    if (recycled && recycled.canvas && recycled.ctx) {
      canvas = recycled.canvas;
      ctx = recycled.ctx;
      if (canvas.width !== pw) canvas.width = pw;
      if (canvas.height !== ph) canvas.height = ph;
    } else {
      const created = this._createCanvas(pw, ph);
      if (!created) return null;
      canvas = created.canvas;
      ctx = created.ctx;
    }

    if (typeof ctx.save === 'function') ctx.save();
    if (typeof ctx.setTransform === 'function') ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (typeof ctx.clearRect === 'function') ctx.clearRect(0, 0, pw, ph);
    if (typeof ctx.setTransform === 'function') ctx.setTransform(safeDpr, 0, 0, safeDpr, 0, 0);

    // Dual-radius Gaussian-like phosphor halation curve (hot core + wide soft scatter)
    const grad = ctx.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0.0, `rgba(${rgb}, 0.96)`);
    grad.addColorStop(0.18, `rgba(${rgb}, 0.62)`);
    grad.addColorStop(0.45, `rgba(${rgb}, 0.24)`);
    grad.addColorStop(0.75, `rgba(${rgb}, 0.06)`);
    grad.addColorStop(1.0, `rgba(${rgb}, 0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    if (typeof ctx.restore === 'function') ctx.restore();

    const sprite = { canvas, size, half: r, radius: r, dpr: safeDpr, rgb };
    this._glowSprites.set(key, sprite);
    return sprite;
  }

  invalidate(presetId) {
    const prefix = `${presetId}|`;
    for (const [key, entry] of this._entries) {
      if (entry.presetId === presetId || key.startsWith(prefix)) {
        this._entries.delete(key);
        this._releaseCanvas(entry);
      }
    }
  }

  clear() {
    for (const entry of this._entries.values()) {
      this._releaseCanvas(entry);
    }
    this._entries.clear();
    for (const sp of this._glowSprites.values()) {
      this._releaseCanvas(sp);
    }
    this._glowSprites.clear();
  }

  getStats() {
    let estimatedBytes = 0;
    for (const entry of this._entries.values()) {
      estimatedBytes += entry.pixelWidth * entry.pixelHeight * 4;
    }
    for (const sp of this._glowSprites.values()) {
      estimatedBytes += (sp.canvas?.width || 0) * (sp.canvas?.height || 0) * 4;
    }
    return {
      size: this._entries.size,
      maxEntries: this.maxEntries,
      glowSpriteCount: this._glowSprites.size,
      hits: this._hits,
      misses: this._misses,
      evictions: this._evictions,
      estimatedBytes,
    };
  }
}

export const deckPlateCache = new DeckPlateCache({ maxEntries: 48 });
