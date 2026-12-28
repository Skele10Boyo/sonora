// Sonora — Reusable Full-DPR VFD Optical Faceplate & Hardware Chassis Toolkit
// Zero-NaN, DeckPlateCache-compatible 2D Canvas primitives with zero per-cell shadowBlur loops.
// Named ES exports ONLY.

import { deckPlateCache } from './deck-plate-cache.js';

function deepFreeze(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  Object.freeze(obj);
  for (const key of Object.keys(obj)) {
    deepFreeze(obj[key]);
  }
  return obj;
}

function finiteOr(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(v, lo, hi, fallback = lo) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}

function normalizeHex(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  const s = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toLowerCase();
  }
  return fallback;
}

function hexToRgbTuple(hex, fallback = [74, 244, 232]) {
  const norm = normalizeHex(hex, null);
  if (!norm) return fallback;
  const r = parseInt(norm.slice(1, 3), 16);
  const g = parseInt(norm.slice(3, 5), 16);
  const b = parseInt(norm.slice(5, 7), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return fallback;
  return [r, g, b];
}

function hexToRgbString(hex, fallback = '74,244,232') {
  const [r, g, b] = hexToRgbTuple(hex, fallback.split(',').map((n) => parseInt(n, 10) || 0));
  return `${r},${g},${b}`;
}

function rgba(hex, alpha, fallbackRgb = '74,244,232') {
  const a = clamp(alpha, 0, 1, 1);
  return `rgba(${hexToRgbString(hex, fallbackRgb)}, ${a.toFixed(3)})`;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rx = finiteOr(x, 0);
  const ry = finiteOr(y, 0);
  const rw = Math.max(0, finiteOr(w, 0));
  const rh = Math.max(0, finiteOr(h, 0));
  const rad = Math.max(0, Math.min(finiteOr(r, 0), rw * 0.5, rh * 0.5));
  if (typeof ctx.beginPath === 'function') ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(rx, ry, rw, rh, rad);
    return;
  }
  if (typeof ctx.moveTo !== 'function' || typeof ctx.lineTo !== 'function') return;
  ctx.moveTo(rx + rad, ry);
  ctx.lineTo(rx + rw - rad, ry);
  if (typeof ctx.quadraticCurveTo === 'function') {
    ctx.quadraticCurveTo(rx + rw, ry, rx + rw, ry + rad);
  }
  ctx.lineTo(rx + rw, ry + rh - rad);
  if (typeof ctx.quadraticCurveTo === 'function') {
    ctx.quadraticCurveTo(rx + rw, ry + rh, rx + rw - rad, ry + rh);
  }
  ctx.lineTo(rx + rad, ry + rh);
  if (typeof ctx.quadraticCurveTo === 'function') {
    ctx.quadraticCurveTo(rx, ry + rh, rx, ry + rh - rad);
  }
  ctx.lineTo(rx, ry + rad);
  if (typeof ctx.quadraticCurveTo === 'function') {
    ctx.quadraticCurveTo(rx, ry, rx + rad, ry);
  }
  if (typeof ctx.closePath === 'function') ctx.closePath();
}

function safeSave(ctx) {
  if (typeof ctx.save === 'function') ctx.save();
}

function safeRestore(ctx) {
  if (typeof ctx.restore === 'function') ctx.restore();
}

function safeClip(ctx) {
  if (typeof ctx.clip === 'function') ctx.clip();
}

function hashStep(seed) {
  let x = (seed | 0) || 1;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  return ((x >>> 0) % 10000) / 10000;
}

export const VFD_PHOSPHOR_THEMES = deepFreeze({
  'futaba-cyan': {
    id: 'futaba-cyan',
    label: 'Futaba Cyan',
    primary: '#49f5e0',
    secondary: '#18c8c0',
    peak: '#ff6438',
    dim: '#123d3d',
    filament: '#ff8a4c',
    glowRgb: '73,245,224',
    glassTint: '#050e11',
  },
  'sony-ice-blue': {
    id: 'sony-ice-blue',
    label: 'Sony Ice Blue',
    primary: '#7ce2ff',
    secondary: '#38bdf8',
    peak: '#ff8552',
    dim: '#142f45',
    filament: '#ff965a',
    glowRgb: '124,226,255',
    glassTint: '#050b14',
  },
  'es-amber': {
    id: 'es-amber',
    label: 'ES Amber',
    primary: '#ffb03a',
    secondary: '#df7b1c',
    peak: '#ff4838',
    dim: '#3d280f',
    filament: '#ff7b36',
    glowRgb: '255,176,58',
    glassTint: '#110b05',
  },
  'crimson-peak': {
    id: 'crimson-peak',
    label: 'Crimson Peak',
    primary: '#ff5263',
    secondary: '#d1263f',
    peak: '#ffd166',
    dim: '#3c121a',
    filament: '#ff7652',
    glowRgb: '255,82,99',
    glassTint: '#120508',
  },
  'alpine-emerald': {
    id: 'alpine-emerald',
    label: 'Alpine Emerald',
    primary: '#4ef59d',
    secondary: '#1cb86d',
    peak: '#ff9f43',
    dim: '#103824',
    filament: '#ff924f',
    glowRgb: '78,245,157',
    glassTint: '#04100a',
  },
  'phosphor-green': {
    id: 'phosphor-green',
    label: 'Phosphor Green',
    primary: '#8cff4f',
    secondary: '#45c72c',
    peak: '#ff5e3a',
    dim: '#1e3812',
    filament: '#ff8d47',
    glowRgb: '140,255,79',
    glassTint: '#071005',
  },
});

export const VFD_CHASSIS_FINISHES = deepFreeze({
  obsidian: {
    id: 'obsidian',
    label: 'Obsidian Anodized',
    topColor: '#26282e',
    midColor: '#16181c',
    botColor: '#0e0f12',
    bevelLight: 'rgba(255,255,255,0.16)',
    bevelDark: 'rgba(0,0,0,0.72)',
    textColor: '#d8dbe2',
    accentText: '#e6b86a',
    brushAlpha: 0.045,
    hasRosewoodDefault: true,
  },
  'champagne-gold': {
    id: 'champagne-gold',
    label: 'Champagne Gold',
    topColor: '#d4c39e',
    midColor: '#baa378',
    botColor: '#917a52',
    bevelLight: 'rgba(255,248,224,0.58)',
    bevelDark: 'rgba(54,38,14,0.52)',
    textColor: '#2a2112',
    accentText: '#6f4812',
    brushAlpha: 0.06,
    hasRosewoodDefault: true,
  },
  'brushed-silver': {
    id: 'brushed-silver',
    label: 'Brushed Silver',
    topColor: '#d8dde3',
    midColor: '#b9c0c9',
    botColor: '#8d959f',
    bevelLight: 'rgba(255,255,255,0.68)',
    bevelDark: 'rgba(32,38,46,0.48)',
    textColor: '#1f252e',
    accentText: '#0f4c75',
    brushAlpha: 0.065,
    hasRosewoodDefault: false,
  },
  'brushed-titanium': {
    id: 'brushed-titanium',
    label: 'Brushed Titanium',
    topColor: '#777e87',
    midColor: '#555c65',
    botColor: '#373c44',
    bevelLight: 'rgba(235,242,252,0.30)',
    bevelDark: 'rgba(12,15,20,0.68)',
    textColor: '#eef2f6',
    accentText: '#8ad8f8',
    brushAlpha: 0.055,
    hasRosewoodDefault: false,
  },
});

/**
 * Resolve a VFD phosphor theme from an ID string or override descriptor object.
 */
export function resolveVfdTheme(themeOrId, customOverrides = null) {
  let baseId = 'futaba-cyan';
  let cfg = {};

  if (typeof themeOrId === 'string' && Object.prototype.hasOwnProperty.call(VFD_PHOSPHOR_THEMES, themeOrId)) {
    baseId = themeOrId;
  } else if (themeOrId && typeof themeOrId === 'object') {
    const candidate = themeOrId.themeId || themeOrId.vfdThemeId || themeOrId.id;
    if (typeof candidate === 'string' && Object.prototype.hasOwnProperty.call(VFD_PHOSPHOR_THEMES, candidate)) {
      baseId = candidate;
    }
    cfg = themeOrId;
  }

  const ov = customOverrides && typeof customOverrides === 'object' ? customOverrides : null;
  if (ov) {
    const ovId = ov.themeId || ov.vfdThemeId;
    if (typeof ovId === 'string' && Object.prototype.hasOwnProperty.call(VFD_PHOSPHOR_THEMES, ovId)) {
      baseId = ovId;
    }
  }

  const base = VFD_PHOSPHOR_THEMES[baseId];
  const rawPrimary = ov?.primaryHex || ov?.vfdPrimaryHex || ov?.primary || cfg.primaryHex || cfg.vfdPrimaryHex || cfg.primary;
  const rawPeak = ov?.peakHex || ov?.vfdPeakHex || ov?.peak || cfg.peakHex || cfg.vfdPeakHex || cfg.peak;
  const rawSecondary = ov?.secondaryHex || ov?.secondary || cfg.secondaryHex || cfg.secondary;
  const rawDim = ov?.dimHex || ov?.dim || cfg.dimHex || cfg.dim;
  const rawFilament = ov?.filamentHex || ov?.filament || cfg.filamentHex || cfg.filament;

  const primary = normalizeHex(rawPrimary, base.primary);
  const peak = normalizeHex(rawPeak, base.peak);
  const secondary = normalizeHex(rawSecondary, base.secondary);
  const dim = normalizeHex(rawDim, base.dim);
  const filament = normalizeHex(rawFilament, base.filament);
  const filamentGlow = clamp(ov?.filamentGlow ?? cfg.filamentGlow, 0, 1, 0.65);
  const meshIntensity = clamp(ov?.meshIntensity ?? cfg.meshIntensity, 0, 1, 0.55);
  const glowRgb = hexToRgbString(primary, base.glowRgb);
  const isCustom = primary !== base.primary || peak !== base.peak || secondary !== base.secondary || filament !== base.filament;

  return {
    id: base.id,
    label: isCustom ? `${base.label} (Custom)` : base.label,
    primary,
    secondary,
    peak,
    dim,
    filament,
    glowRgb,
    glassTint: base.glassTint,
    filamentGlow,
    meshIntensity,
    isCustom,
  };
}

/**
 * Resolve an anodized chassis finish descriptor by ID or descriptor object.
 */
export function resolveChassisFinish(finishId) {
  let id = 'obsidian';
  if (typeof finishId === 'string' && Object.prototype.hasOwnProperty.call(VFD_CHASSIS_FINISHES, finishId)) {
    id = finishId;
  } else if (finishId && typeof finishId === 'object') {
    const cand = finishId.id || finishId.chassisFinish || finishId.finish;
    if (typeof cand === 'string' && Object.prototype.hasOwnProperty.call(VFD_CHASSIS_FINISHES, cand)) {
      id = cand;
    }
  }
  return VFD_CHASSIS_FINISHES[id];
}

/**
 * Build a deterministic DeckPlateCache key capturing geometry, DPR, chassis finish,
 * VFD theme/custom hex overrides, filament glow, and mesh intensity.
 */
export function buildVfdPlateCacheKey({
  deckId = 'deck',
  finish = 'obsidian',
  theme = 'futaba-cyan',
  width = 1,
  height = 1,
  dpr = 1,
  extra = '',
} = {}) {
  const f = resolveChassisFinish(finish);
  const t = resolveVfdTheme(theme);
  const w = Math.max(1, Math.round(finiteOr(width, 1)));
  const h = Math.max(1, Math.round(finiteOr(height, 1)));
  const d = Math.max(0.5, Math.min(4, Math.round(finiteOr(dpr, 1) * 1000) / 1000));
  const fg = Math.round(t.filamentGlow * 100);
  const mi = Math.round(t.meshIntensity * 100);
  const safeDeck = String(deckId || 'deck').replace(/[^a-zA-Z0-9._-]/g, '_');
  const safeExtra = extra === null || extra === undefined ? '' : String(extra).replace(/\|/g, '_');
  return `${safeDeck}|${f.id}|${t.id}:${t.primary}:${t.peak}:f${fg}:m${mi}|${w}x${h}@${d}|${safeExtra}`;
}

/**
 * Draw an anodized brushed-metal hardware chassis plate with optional figured rosewood side cheeks.
 */
export function drawAnodizedChassisPlate(ctx, x, y, w, h, opts = {}) {
  if (!ctx) return;
  const px = finiteOr(x, 0);
  const py = finiteOr(y, 0);
  const pw = Math.max(0, finiteOr(w, 0));
  const ph = Math.max(0, finiteOr(h, 0));
  if (pw <= 0 || ph <= 0) return;

  const finish = resolveChassisFinish(opts.finish);
  const cornerRadius = clamp(opts.cornerRadius, 0, Math.min(pw, ph) * 0.4, 6);
  const rosewoodCheeks = opts.rosewoodCheeks !== undefined ? Boolean(opts.rosewoodCheeks) : finish.hasRosewoodDefault;
  const sheenAlpha = clamp(opts.sheenAlpha, 0, 0.4, 0.08);
  const cheekW = rosewoodCheeks ? clamp(pw * 0.032, 6, 26, 12) : 0;
  const faceX = px + cheekW;
  const faceW = Math.max(0, pw - cheekW * 2);

  safeSave(ctx);

  // Drop shadow frame beneath plate (single flat offset path, no shadowBlur)
  roundRectPath(ctx, px, py + 2, pw, ph, cornerRadius);
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  if (typeof ctx.fill === 'function') ctx.fill();

  // Optional figured rosewood ES side cheeks
  if (rosewoodCheeks && cheekW > 0) {
    for (let side = 0; side < 2; side++) {
      const cx = side === 0 ? px : px + pw - cheekW;
      safeSave(ctx);
      roundRectPath(ctx, cx, py, cheekW, ph, Math.min(cornerRadius, cheekW * 0.45));
      if (typeof ctx.createLinearGradient === 'function') {
        const wg = ctx.createLinearGradient(cx, py, cx + cheekW, py);
        wg.addColorStop(0.0, '#4f2213');
        wg.addColorStop(0.35, '#34140a');
        wg.addColorStop(0.75, '#5b2816');
        wg.addColorStop(1.0, '#210b05');
        ctx.fillStyle = wg;
      } else {
        ctx.fillStyle = '#3b180d';
      }
      if (typeof ctx.fill === 'function') ctx.fill();
      safeClip(ctx);
      // Wood grain vertical veins
      ctx.fillStyle = 'rgba(18,5,2,0.28)';
      const veinCount = Math.max(3, Math.min(10, Math.round(cheekW * 0.45)));
      for (let i = 0; i < veinCount; i++) {
        const vx = cx + (i + 0.5) * (cheekW / veinCount) + (hashStep(i * 31 + side * 97) - 0.5) * 1.4;
        if (typeof ctx.fillRect === 'function') ctx.fillRect(vx, py, 1, ph);
      }
      // Glossy lacquer specular edge
      ctx.fillStyle = 'rgba(255,212,170,0.18)';
      if (typeof ctx.fillRect === 'function') {
        ctx.fillRect(side === 0 ? cx + 1 : cx + cheekW - 2, py + 2, 1, Math.max(0, ph - 4));
      }
      safeRestore(ctx);
    }
  }

  // Main anodized aluminum/titanium faceplate
  if (faceW > 0) {
    safeSave(ctx);
    roundRectPath(ctx, faceX, py, faceW, ph, rosewoodCheeks ? Math.min(2.5, cornerRadius) : cornerRadius);
    if (typeof ctx.createLinearGradient === 'function') {
      const fg = ctx.createLinearGradient(faceX, py, faceX, py + ph);
      fg.addColorStop(0.0, finish.topColor);
      fg.addColorStop(0.42, finish.midColor);
      fg.addColorStop(1.0, finish.botColor);
      ctx.fillStyle = fg;
    } else {
      ctx.fillStyle = finish.midColor;
    }
    if (typeof ctx.fill === 'function') ctx.fill();
    safeClip(ctx);

    // Deterministic horizontal brushed micro-grain streaks
    const streakStep = Math.max(2, Math.floor(ph / 120));
    const maxStreaks = Math.min(180, Math.ceil(ph / streakStep));
    for (let i = 0; i < maxStreaks; i++) {
      const sy = py + i * streakStep;
      const r = hashStep(i * 7919 + 17);
      const isLight = r > 0.52;
      const a = finish.brushAlpha * (0.35 + (isLight ? (r - 0.5) * 1.3 : (0.52 - r) * 1.3));
      ctx.fillStyle = isLight ? `rgba(255,255,255,${a.toFixed(3)})` : `rgba(0,0,0,${a.toFixed(3)})`;
      if (typeof ctx.fillRect === 'function') ctx.fillRect(faceX, sy, faceW, 1);
    }

    // Subtle overhead studio sheen
    if (sheenAlpha > 0.002 && typeof ctx.createLinearGradient === 'function') {
      const sg = ctx.createLinearGradient(faceX, py, faceX, py + ph * 0.48);
      sg.addColorStop(0.0, `rgba(255,255,255,${sheenAlpha.toFixed(3)})`);
      sg.addColorStop(1.0, 'rgba(255,255,255,0)');
      ctx.fillStyle = sg;
      if (typeof ctx.fillRect === 'function') ctx.fillRect(faceX, py, faceW, ph * 0.48);
    }

    // Top & bottom machined chamfer bevels
    ctx.fillStyle = finish.bevelLight;
    if (typeof ctx.fillRect === 'function') ctx.fillRect(faceX + 1, py + 0.5, Math.max(0, faceW - 2), 1.5);
    ctx.fillStyle = finish.bevelDark;
    if (typeof ctx.fillRect === 'function') ctx.fillRect(faceX, py + ph - 2, faceW, 2);

    safeRestore(ctx);

    // Outer hairline border
    roundRectPath(ctx, faceX + 0.5, py + 0.5, Math.max(0, faceW - 1), Math.max(0, ph - 1), rosewoodCheeks ? Math.min(2.5, cornerRadius) : cornerRadius);
    ctx.strokeStyle = finish.bevelDark;
    ctx.lineWidth = 1;
    if (typeof ctx.stroke === 'function') ctx.stroke();
  }

  safeRestore(ctx);
}

/**
 * Draw a recessed smoked-acrylic VFD display cavity with stepped bevel and subtle glass sheen.
 */
export function drawRecessedSmokedAcrylicWindow(ctx, x, y, w, h, opts = {}) {
  if (!ctx) return;
  const wx = finiteOr(x, 0);
  const wy = finiteOr(y, 0);
  const ww = Math.max(0, finiteOr(w, 0));
  const wh = Math.max(0, finiteOr(h, 0));
  if (ww <= 0 || wh <= 0) return;

  const theme = resolveVfdTheme(opts.theme);
  const cornerRadius = clamp(opts.cornerRadius, 0, Math.min(ww, wh) * 0.35, 4);
  const bevelDepth = clamp(opts.bevelDepth, 0, 12, 4);

  safeSave(ctx);

  // Outer recessed chamfer frame
  roundRectPath(ctx, wx - bevelDepth * 0.5, wy - bevelDepth * 0.5, ww + bevelDepth, wh + bevelDepth, cornerRadius + 1.5);
  if (typeof ctx.createLinearGradient === 'function') {
    const bg = ctx.createLinearGradient(wx, wy - bevelDepth, wx, wy + wh + bevelDepth);
    bg.addColorStop(0.0, 'rgba(0,0,0,0.88)');
    bg.addColorStop(0.5, 'rgba(20,24,30,0.75)');
    bg.addColorStop(1.0, 'rgba(255,255,255,0.16)');
    ctx.fillStyle = bg;
  } else {
    ctx.fillStyle = '#07090b';
  }
  if (typeof ctx.fill === 'function') ctx.fill();

  // Smoked acrylic glass well
  roundRectPath(ctx, wx, wy, ww, wh, cornerRadius);
  if (typeof ctx.createLinearGradient === 'function') {
    const gg = ctx.createLinearGradient(wx, wy, wx, wy + wh);
    gg.addColorStop(0.0, theme.glassTint);
    gg.addColorStop(0.45, '#030608');
    gg.addColorStop(1.0, theme.glassTint);
    ctx.fillStyle = gg;
  } else {
    ctx.fillStyle = theme.glassTint;
  }
  if (typeof ctx.fill === 'function') ctx.fill();
  safeClip(ctx);

  // Subtle internal phosphor ambient tint wash
  if (typeof ctx.createRadialGradient === 'function') {
    const cx = wx + ww * 0.5;
    const cy = wy + wh * 0.5;
    const rad = Math.max(12, Math.max(ww, wh) * 0.65);
    const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    rg.addColorStop(0.0, `rgba(${theme.glowRgb}, 0.09)`);
    rg.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    if (typeof ctx.fillRect === 'function') ctx.fillRect(wx, wy, ww, wh);
  }

  // Deep inner edge shadow along top and sides
  if (typeof ctx.createLinearGradient === 'function') {
    const topSh = ctx.createLinearGradient(wx, wy, wx, wy + Math.min(18, wh * 0.25));
    topSh.addColorStop(0.0, 'rgba(0,0,0,0.62)');
    topSh.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = topSh;
    if (typeof ctx.fillRect === 'function') ctx.fillRect(wx, wy, ww, Math.min(18, wh * 0.25));
  }

  // Subtle upper diagonal acrylic specular reflection
  if (typeof ctx.beginPath === 'function' && typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function') {
    ctx.beginPath();
    ctx.moveTo(wx, wy);
    ctx.lineTo(wx + ww, wy);
    ctx.lineTo(wx + ww, wy + wh * 0.28);
    ctx.lineTo(wx, wy + wh * 0.54);
    if (typeof ctx.closePath === 'function') ctx.closePath();
    if (typeof ctx.createLinearGradient === 'function') {
      const refl = ctx.createLinearGradient(wx, wy, wx, wy + wh * 0.54);
      refl.addColorStop(0.0, 'rgba(255,255,255,0.065)');
      refl.addColorStop(1.0, 'rgba(255,255,255,0.008)');
      ctx.fillStyle = refl;
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.03)';
    }
    if (typeof ctx.fill === 'function') ctx.fill();
  }

  // Bottom lip hairline glow catch
  ctx.fillStyle = 'rgba(255,255,255,0.09)';
  if (typeof ctx.fillRect === 'function') ctx.fillRect(wx + 2, wy + wh - 1, Math.max(0, ww - 4), 1);

  safeRestore(ctx);
}

/**
 * Draw authentic hexagonal/diamond VFD anode wire micro-mesh and glowing tungsten cathode filaments.
 */
export function drawVfdAnodeMicroMeshAndFilaments(ctx, x, y, w, h, opts = {}) {
  if (!ctx) return;
  const mx = finiteOr(x, 0);
  const my = finiteOr(y, 0);
  const mw = Math.max(0, finiteOr(w, 0));
  const mh = Math.max(0, finiteOr(h, 0));
  if (mw <= 2 || mh <= 2) return;

  const theme = resolveVfdTheme(opts.theme);
  const meshIntensity = clamp(opts.meshIntensity, 0, 1, theme.meshIntensity);
  const filamentGlow = clamp(opts.filamentGlow, 0, 1, theme.filamentGlow);
  const filamentCount = Math.max(0, Math.min(8, Math.round(finiteOr(opts.filamentCount, 3))));

  safeSave(ctx);
  if (typeof ctx.beginPath === 'function' && typeof ctx.rect === 'function') {
    ctx.beginPath();
    ctx.rect(mx, my, mw, mh);
    safeClip(ctx);
  }

  // Fine hexagonal-diamond anode screen lines
  if (meshIntensity > 0.01 && typeof ctx.beginPath === 'function' && typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function') {
    const pitch = clamp(mw / 110, 4, 9, 6);
    const meshAlpha = meshIntensity * 0.095;
    ctx.strokeStyle = rgba(theme.primary, meshAlpha, theme.glowRgb);
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    const diagSpan = mh;
    for (let dx = -diagSpan; dx < mw + diagSpan; dx += pitch) {
      ctx.moveTo(mx + dx, my);
      ctx.lineTo(mx + dx + diagSpan * 0.62, my + mh);
      ctx.moveTo(mx + dx, my);
      ctx.lineTo(mx + dx - diagSpan * 0.62, my + mh);
    }
    if (typeof ctx.stroke === 'function') ctx.stroke();

    // Subtle horizontal anode grid lines
    const hPitch = pitch * 1.1;
    ctx.strokeStyle = `rgba(0,0,0,${(meshIntensity * 0.24).toFixed(3)})`;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (let hy = my + hPitch * 0.5; hy < my + mh; hy += hPitch) {
      ctx.moveTo(mx, hy);
      ctx.lineTo(mx + mw, hy);
    }
    if (typeof ctx.stroke === 'function') ctx.stroke();
  }

  // Horizontal glowing warm tungsten cathode filament wires + ceramic end posts
  if (filamentCount > 0 && filamentGlow > 0.01) {
    const postW = clamp(mw * 0.012, 2, 6, 3);
    const postH = 4;
    const filRgb = hexToRgbString(theme.filament, '255,138,76');
    for (let i = 0; i < filamentCount; i++) {
      const fy = my + mh * ((i + 1) / (filamentCount + 1));

      // Wide ambient warm filament haze (batched stroke, zero shadowBlur)
      if (typeof ctx.beginPath === 'function' && typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function') {
        ctx.beginPath();
        ctx.moveTo(mx + postW, fy);
        ctx.lineTo(mx + mw - postW, fy);
        ctx.strokeStyle = `rgba(${filRgb}, ${(filamentGlow * 0.14).toFixed(3)})`;
        ctx.lineWidth = 4.0;
        if (typeof ctx.stroke === 'function') ctx.stroke();

        // Crisp hot incandescent core filament wire
        ctx.beginPath();
        ctx.moveTo(mx + postW, fy);
        ctx.lineTo(mx + mw - postW, fy);
        ctx.strokeStyle = `rgba(${filRgb}, ${(filamentGlow * 0.52).toFixed(3)})`;
        ctx.lineWidth = 0.9;
        if (typeof ctx.stroke === 'function') ctx.stroke();
      }

      // Ceramic support end posts
      ctx.fillStyle = `rgba(18, 18, 22, 0.92)`;
      if (typeof ctx.fillRect === 'function') {
        ctx.fillRect(mx, fy - postH * 0.5, postW, postH);
        ctx.fillRect(mx + mw - postW, fy - postH * 0.5, postW, postH);
      }
    }
  }

  safeRestore(ctx);
}

/**
 * Draw a crisp multi-column segmented VFD phosphor bar matrix with zero per-cell shadowBlur.
 */
export function drawPhosphorBarMatrix(ctx, x, y, w, h, values, peaks, opts = {}) {
  if (!ctx) return;
  const bx = finiteOr(x, 0);
  const by = finiteOr(y, 0);
  const bw = Math.max(0, finiteOr(w, 0));
  const bh = Math.max(0, finiteOr(h, 0));
  if (bw <= 1 || bh <= 1) return;

  const theme = resolveVfdTheme(opts.theme);
  const valsLen = values && typeof values.length === 'number' ? values.length : 0;
  const cols = Math.max(1, Math.min(128, Math.round(finiteOr(opts.cols, valsLen || 16))));
  const rows = Math.max(1, Math.min(64, Math.round(finiteOr(opts.rows, 14))));
  const gapX = clamp(opts.gapX, 0, 12, 2);
  const gapY = clamp(opts.gapY, 0, 8, 1.5);
  const hotTopRows = Math.max(0, Math.min(rows, Math.round(finiteOr(opts.hotTopRows, 3))));
  const unlitAlpha = clamp(opts.unlitAlpha, 0, 0.5, 0.14);

  const cellW = (bw - gapX * (cols - 1)) / cols;
  const cellH = (bh - gapY * (rows - 1)) / rows;
  if (cellW <= 0.2 || cellH <= 0.2) return;

  safeSave(ctx);
  if (typeof ctx.fillRect !== 'function') {
    safeRestore(ctx);
    return;
  }

  // Pass 1: unlit phosphor substrate cells
  if (unlitAlpha > 0.002) {
    ctx.fillStyle = rgba(theme.dim, Math.min(0.95, unlitAlpha * 3.5), theme.glowRgb);
    for (let c = 0; c < cols; c++) {
      const cx = bx + c * (cellW + gapX);
      for (let r = 0; r < rows; r++) {
        const cy = by + bh - (r + 1) * cellH - r * gapY;
        ctx.fillRect(cx, cy, cellW, cellH);
      }
    }
  }

  const hotStartRow = Math.max(0, rows - hotTopRows);
  const glowSprite = (opts.useGlowSprite !== false && typeof ctx.drawImage === 'function')
    ? deckPlateCache.getGlowSprite(theme.primary, Math.max(8, Math.round(cellW * 1.4)), opts.dpr || 1)
    : null;
  const peakSprite = (opts.useGlowSprite !== false && typeof ctx.drawImage === 'function')
    ? deckPlateCache.getGlowSprite(theme.peak, Math.max(8, Math.round(cellW * 1.3)), opts.dpr || 1)
    : null;

  // Pass 2: lit phosphor body cells (secondary / primary)
  ctx.fillStyle = theme.secondary;
  for (let c = 0; c < cols; c++) {
    const raw = c < valsLen ? values[c] : 0;
    const norm = clamp(raw, 0, 1, 0);
    const litRows = Math.min(hotStartRow, Math.round(norm * rows));
    const cx = bx + c * (cellW + gapX);
    for (let r = 0; r < litRows; r++) {
      if (r >= Math.floor(hotStartRow * 0.55)) continue;
      const cy = by + bh - (r + 1) * cellH - r * gapY;
      ctx.fillRect(cx, cy, cellW, cellH);
    }
  }

  ctx.fillStyle = theme.primary;
  for (let c = 0; c < cols; c++) {
    const raw = c < valsLen ? values[c] : 0;
    const norm = clamp(raw, 0, 1, 0);
    const litRows = Math.min(hotStartRow, Math.round(norm * rows));
    const cx = bx + c * (cellW + gapX);
    const startR = Math.floor(hotStartRow * 0.55);
    for (let r = startR; r < litRows; r++) {
      const cy = by + bh - (r + 1) * cellH - r * gapY;
      ctx.fillRect(cx, cy, cellW, cellH);
    }
  }

  // Pass 3: hot peak zone segments
  if (hotTopRows > 0) {
    ctx.fillStyle = theme.peak;
    for (let c = 0; c < cols; c++) {
      const raw = c < valsLen ? values[c] : 0;
      const norm = clamp(raw, 0, 1, 0);
      const litRows = Math.round(norm * rows);
      if (litRows <= hotStartRow) continue;
      const cx = bx + c * (cellW + gapX);
      for (let r = hotStartRow; r < Math.min(rows, litRows); r++) {
        const cy = by + bh - (r + 1) * cellH - r * gapY;
        ctx.fillRect(cx, cy, cellW, cellH);
      }
    }
  }

  // Pass 4: peak-hold segments + optional cached phosphor halation sprite blit
  const peaksLen = peaks && typeof peaks.length === 'number' ? peaks.length : 0;
  for (let c = 0; c < cols; c++) {
    const pkRaw = c < peaksLen ? peaks[c] : 0;
    const pk = clamp(pkRaw, 0, 1, 0);
    if (pk <= 0.015) continue;
    const rowIdx = Math.max(0, Math.min(rows - 1, Math.round(pk * rows) - 1));
    const cx = bx + c * (cellW + gapX);
    const cy = by + bh - (rowIdx + 1) * cellH - rowIdx * gapY;
    const isHot = rowIdx >= hotStartRow;
    ctx.fillStyle = isHot ? theme.peak : theme.primary;
    ctx.fillRect(cx, cy, cellW, cellH);

    const sp = isHot ? peakSprite : glowSprite;
    if (sp && sp.canvas) {
      const prevAlpha = ctx.globalAlpha;
      const prevComp = ctx.globalCompositeOperation;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.22;
      ctx.drawImage(sp.canvas, cx + cellW * 0.5 - sp.half, cy + cellH * 0.5 - sp.half, sp.size, sp.size);
      ctx.globalCompositeOperation = prevComp || 'source-over';
      ctx.globalAlpha = Number.isFinite(prevAlpha) ? prevAlpha : 1;
    }
  }

  safeRestore(ctx);
}

// Compact 7x5 bitmap font covering A-Z, 0-9, and common hardware display punctuation.
// Each character holds 7 rows; bit 4 (0x10) is the left column, bit 0 (0x01) is the right column.
const FONT_7X5 = Object.freeze({
  ' ': [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
  'A': [0x0E, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11],
  'B': [0x1E, 0x11, 0x11, 0x1E, 0x11, 0x11, 0x1E],
  'C': [0x0E, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0E],
  'D': [0x1C, 0x12, 0x11, 0x11, 0x11, 0x12, 0x1C],
  'E': [0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x1F],
  'F': [0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x10],
  'G': [0x0E, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0F],
  'H': [0x11, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11],
  'I': [0x0E, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0E],
  'J': [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0C],
  'K': [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  'L': [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1F],
  'M': [0x11, 0x1B, 0x15, 0x15, 0x11, 0x11, 0x11],
  'N': [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  'O': [0x0E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E],
  'P': [0x1E, 0x11, 0x11, 0x1E, 0x10, 0x10, 0x10],
  'Q': [0x0E, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0D],
  'R': [0x1E, 0x11, 0x11, 0x1E, 0x14, 0x12, 0x11],
  'S': [0x0F, 0x10, 0x10, 0x0E, 0x01, 0x01, 0x1E],
  'T': [0x1F, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  'U': [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E],
  'V': [0x11, 0x11, 0x11, 0x11, 0x11, 0x0A, 0x04],
  'W': [0x11, 0x11, 0x11, 0x15, 0x15, 0x1B, 0x11],
  'X': [0x11, 0x11, 0x0A, 0x04, 0x0A, 0x11, 0x11],
  'Y': [0x11, 0x11, 0x0A, 0x04, 0x04, 0x04, 0x04],
  'Z': [0x1F, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1F],
  '0': [0x0E, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0E],
  '1': [0x04, 0x0C, 0x04, 0x04, 0x04, 0x04, 0x0E],
  '2': [0x0E, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1F],
  '3': [0x1E, 0x01, 0x01, 0x0E, 0x01, 0x01, 0x1E],
  '4': [0x02, 0x06, 0x0A, 0x12, 0x1F, 0x02, 0x02],
  '5': [0x1F, 0x10, 0x1E, 0x01, 0x01, 0x11, 0x0E],
  '6': [0x06, 0x08, 0x10, 0x1E, 0x11, 0x11, 0x0E],
  '7': [0x1F, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  '8': [0x0E, 0x11, 0x11, 0x0E, 0x11, 0x11, 0x0E],
  '9': [0x0E, 0x11, 0x11, 0x0F, 0x01, 0x02, 0x0C],
  '-': [0x00, 0x00, 0x00, 0x1F, 0x00, 0x00, 0x00],
  '_': [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1F],
  '+': [0x00, 0x04, 0x04, 0x1F, 0x04, 0x04, 0x00],
  '=': [0x00, 0x00, 0x1F, 0x00, 0x1F, 0x00, 0x00],
  '.': [0x00, 0x00, 0x00, 0x00, 0x00, 0x0C, 0x0C],
  ',': [0x00, 0x00, 0x00, 0x00, 0x04, 0x04, 0x08],
  ':': [0x00, 0x0C, 0x0C, 0x00, 0x0C, 0x0C, 0x00],
  ';': [0x00, 0x04, 0x04, 0x00, 0x04, 0x04, 0x08],
  '/': [0x01, 0x01, 0x02, 0x04, 0x08, 0x10, 0x10],
  '\\': [0x10, 0x10, 0x08, 0x04, 0x02, 0x01, 0x01],
  '(': [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
  ')': [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
  '[': [0x0E, 0x08, 0x08, 0x08, 0x08, 0x08, 0x0E],
  ']': [0x0E, 0x02, 0x02, 0x02, 0x02, 0x02, 0x0E],
  '!': [0x04, 0x04, 0x04, 0x04, 0x04, 0x00, 0x04],
  '?': [0x0E, 0x11, 0x01, 0x02, 0x04, 0x00, 0x04],
  '%': [0x18, 0x19, 0x02, 0x04, 0x08, 0x13, 0x03],
  '#': [0x0A, 0x0A, 0x1F, 0x0A, 0x1F, 0x0A, 0x0A],
  '*': [0x00, 0x15, 0x0E, 0x1F, 0x0E, 0x15, 0x00],
  '~': [0x00, 0x08, 0x15, 0x02, 0x00, 0x00, 0x00],
  '<': [0x02, 0x04, 0x08, 0x10, 0x08, 0x04, 0x02],
  '>': [0x08, 0x04, 0x02, 0x01, 0x02, 0x04, 0x08],
  '\'': [0x04, 0x04, 0x08, 0x00, 0x00, 0x00, 0x00],
  '"': [0x0A, 0x0A, 0x00, 0x00, 0x00, 0x00, 0x00],
  '°': [0x06, 0x09, 0x06, 0x00, 0x00, 0x00, 0x00],
  '^': [0x04, 0x0A, 0x11, 0x00, 0x00, 0x00, 0x00],
});

/**
 * Render crisp 7x5 VFD dot-matrix phosphor characters without per-dot shadowBlur.
 */
export function drawDotMatrix7x5Text(ctx, text, x, y, opts = {}) {
  if (!ctx || typeof ctx.fillRect !== 'function') return 0;
  const theme = resolveVfdTheme(opts.theme);
  const dotSize = clamp(opts.dotSize, 0.75, 16, 2);
  const dotGap = clamp(opts.dotGap, 0, 8, 1);
  const charGap = clamp(opts.charGap, 0, 24, 2);
  const maxChars = Math.max(0, Math.round(finiteOr(opts.maxChars, 0)));
  const align = opts.align === 'center' || opts.align === 'right' ? opts.align : 'left';
  const glowAlpha = clamp(opts.glowAlpha, 0, 0.8, 0.18);

  let str = String(text ?? '').toUpperCase();
  if (maxChars > 0 && str.length > maxChars) {
    str = str.slice(0, maxChars);
  }
  if (!str.length) return 0;

  const pitch = dotSize + dotGap;
  const charW = 5 * dotSize + 4 * dotGap;
  const totalW = str.length * charW + (str.length - 1) * charGap;

  let startX = finiteOr(x, 0);
  const startY = finiteOr(y, 0);
  if (align === 'center') startX -= totalW * 0.5;
  else if (align === 'right') startX -= totalW;

  safeSave(ctx);

  // Subtle expanded single-pass phosphor bloom backing (no shadowBlur!)
  if (glowAlpha > 0.005) {
    const pad = dotSize * 0.45;
    ctx.fillStyle = rgba(theme.primary, glowAlpha, theme.glowRgb);
    for (let i = 0; i < str.length; i++) {
      const glyph = FONT_7X5[str[i]] || FONT_7X5[' '];
      const gx = startX + i * (charW + charGap);
      for (let row = 0; row < 7; row++) {
        const mask = glyph[row];
        if (!mask) continue;
        const dy = startY + row * pitch;
        for (let col = 0; col < 5; col++) {
          if (mask & (16 >> col)) {
            ctx.fillRect(gx + col * pitch - pad, dy - pad, dotSize + pad * 2, dotSize + pad * 2);
          }
        }
      }
    }
  }

  // Crisp lit phosphor dots
  ctx.fillStyle = theme.primary;
  for (let i = 0; i < str.length; i++) {
    const glyph = FONT_7X5[str[i]] || FONT_7X5[' '];
    const gx = startX + i * (charW + charGap);
    for (let row = 0; row < 7; row++) {
      const mask = glyph[row];
      if (!mask) continue;
      const dy = startY + row * pitch;
      for (let col = 0; col < 5; col++) {
        if (mask & (16 >> col)) {
          ctx.fillRect(gx + col * pitch, dy, dotSize, dotSize);
        }
      }
    }
  }

  safeRestore(ctx);
  return totalW;
}

/**
 * Draw a lathe-turned motorized aluminum volume attenuator dial with tick scale and active LED pip.
 */
export function drawMotorizedVolumeDial(ctx, cx, cy, radius, normalizedVol, opts = {}) {
  if (!ctx) return;
  const x = finiteOr(cx, 0);
  const y = finiteOr(cy, 0);
  const r = Math.max(0, finiteOr(radius, 0));
  if (r <= 1) return;

  const vol = clamp(normalizedVol, 0, 1, 0.5);
  const finish = resolveChassisFinish(opts.finish);
  const theme = resolveVfdTheme(opts.theme);
  const label = typeof opts.label === 'string' ? opts.label : '';
  const activeLedColor = normalizeHex(opts.activeLedColor, theme.primary);

  const startRad = (135 * Math.PI) / 180;
  const sweepRad = (270 * Math.PI) / 180;
  const angle = startRad + vol * sweepRad;

  safeSave(ctx);

  // Outer graduated scale ticks (-inf .. 0 dB)
  const tickCount = 21;
  const rTickIn = r * 1.13;
  const rTickOutMajor = r * 1.27;
  const rTickOutMinor = r * 1.21;
  if (typeof ctx.beginPath === 'function' && typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function') {
    for (let i = 0; i < tickCount; i++) {
      const frac = i / (tickCount - 1);
      const a = startRad + frac * sweepRad;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const major = i % 5 === 0;
      const rOut = major ? rTickOutMajor : rTickOutMinor;
      ctx.beginPath();
      ctx.moveTo(x + cos * rTickIn, y + sin * rTickIn);
      ctx.lineTo(x + cos * rOut, y + sin * rOut);
      ctx.strokeStyle = frac <= vol + 0.005 ? activeLedColor : finish.textColor;
      ctx.globalAlpha = frac <= vol + 0.005 ? 0.92 : (major ? 0.45 : 0.25);
      ctx.lineWidth = major ? 1.5 : 0.9;
      if (typeof ctx.stroke === 'function') ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // Recessed machined dial well shadow
  if (typeof ctx.beginPath === 'function' && typeof ctx.arc === 'function') {
    ctx.beginPath();
    ctx.arc(x, y + Math.max(1.5, r * 0.08), r * 1.05, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.58)';
    if (typeof ctx.fill === 'function') ctx.fill();

    // Knurled outer skirt ring
    ctx.beginPath();
    ctx.arc(x, y, r * 1.02, 0, Math.PI * 2);
    ctx.fillStyle = finish.botColor;
    if (typeof ctx.fill === 'function') ctx.fill();
    ctx.strokeStyle = finish.bevelDark;
    ctx.lineWidth = 1.2;
    if (typeof ctx.stroke === 'function') ctx.stroke();

    // Lathe-turned anisotropic face (conic gradient with linear fallback for mocks/legacy engines)
    ctx.beginPath();
    ctx.arc(x, y, r * 0.90, 0, Math.PI * 2);
    if (typeof ctx.createConicGradient === 'function') {
      const cg = ctx.createConicGradient(-Math.PI * 0.5, x, y);
      cg.addColorStop(0.0, finish.topColor);
      cg.addColorStop(0.18, finish.botColor);
      cg.addColorStop(0.36, finish.topColor);
      cg.addColorStop(0.54, finish.midColor);
      cg.addColorStop(0.75, finish.botColor);
      cg.addColorStop(0.92, finish.topColor);
      cg.addColorStop(1.0, finish.topColor);
      ctx.fillStyle = cg;
    } else if (typeof ctx.createLinearGradient === 'function') {
      const lg = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
      lg.addColorStop(0.0, finish.topColor);
      lg.addColorStop(0.5, finish.midColor);
      lg.addColorStop(1.0, finish.botColor);
      ctx.fillStyle = lg;
    } else {
      ctx.fillStyle = finish.midColor;
    }
    if (typeof ctx.fill === 'function') ctx.fill();

    // Chamfer inner specular lip
    ctx.beginPath();
    ctx.arc(x, y, r * 0.90, 0, Math.PI * 2);
    ctx.strokeStyle = finish.bevelLight;
    ctx.lineWidth = 1.1;
    if (typeof ctx.stroke === 'function') ctx.stroke();

    // Subtle concentric lathe grooves
    ctx.strokeStyle = 'rgba(0,0,0,0.08)';
    ctx.lineWidth = 0.7;
    for (let g = 1; g <= 3; g++) {
      ctx.beginPath();
      ctx.arc(x, y, r * (0.24 + g * 0.16), 0, Math.PI * 2);
      if (typeof ctx.stroke === 'function') ctx.stroke();
    }

    // Active motorized position LED indicator pip + soft halo
    const ledX = x + Math.cos(angle) * r * 0.64;
    const ledY = y + Math.sin(angle) * r * 0.64;
    ctx.beginPath();
    ctx.arc(ledX, ledY, Math.max(2.2, r * 0.14), 0, Math.PI * 2);
    ctx.fillStyle = rgba(activeLedColor, 0.28, theme.glowRgb);
    if (typeof ctx.fill === 'function') ctx.fill();

    ctx.beginPath();
    ctx.arc(ledX, ledY, Math.max(1.4, r * 0.068), 0, Math.PI * 2);
    ctx.fillStyle = activeLedColor;
    if (typeof ctx.fill === 'function') ctx.fill();
  }

  // Optional bottom silkscreen caption
  if (label && typeof ctx.fillText === 'function') {
    ctx.fillStyle = finish.textColor;
    ctx.globalAlpha = 0.78;
    ctx.font = `600 ${Math.max(8, Math.round(r * 0.24))}px "Inter", -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(label.toUpperCase(), x, y + r * 1.33);
  }

  safeRestore(ctx);
}
