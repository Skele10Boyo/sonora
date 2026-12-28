// Sonora — SDK Proof-of-Architecture Suite: Vintage Sony Heritage VFD Decks
// Built exclusively via defineSonoraPreset() + vfd-optics-kit.js + DeckPlateCache.
// Named ES exports ONLY (no default export, no dynamic import, no raw storage keys).

import {
  defineSonoraPreset,
  getPresetOpticalOverrides,
} from './preset-sdk.js';
import {
  VFD_PHOSPHOR_THEMES,
  VFD_CHASSIS_FINISHES,
  resolveVfdTheme,
  resolveChassisFinish,
  buildVfdPlateCacheKey,
  drawAnodizedChassisPlate,
  drawRecessedSmokedAcrylicWindow,
  drawVfdAnodeMicroMeshAndFilaments,
  drawPhosphorBarMatrix,
  drawDotMatrix7x5Text,
  drawMotorizedVolumeDial,
} from './vfd-optics-kit.js';
import { DeckPlateCache, deckPlateCache } from './deck-plate-cache.js';

const FONT_UI = '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const FONT_MONO = '"JetBrains Mono", "SF Mono", "Cascadia Mono", ui-monospace, monospace';
const BLIT_NO_CLEAR = { clear: false };

const ID_STR_D1011S = 'hw-sony-str-d1011s';
const ID_MHC_99ES = 'hw-sony-mhc-99es';

const FINISH_MACRO_ORDER = Object.freeze([
  'obsidian',
  'brushed-titanium',
  'champagne-gold',
  'brushed-silver',
]);

const STR_RTA_BANDS = 16;
const STR_RTA_LABELS = Object.freeze([
  '32', '50', '80', '125', '200', '315', '500', '800',
  '1.2k', '2k', '3.1k', '5k', '8k', '10k', '12.5k', '16k',
]);
const STR_INPUT_SOURCES = Object.freeze(['CD', 'DAT', 'TUNER', 'PHONO', 'VIDEO 1', 'VIDEO 2']);
const STR_SURROUND_TAGS = Object.freeze(['L', 'C', 'R', 'S']);

const STR_BUTTONS = Object.freeze([
  { label: 'HALL', action: 'setSoundfield', param: 'hall', kind: 'sf', ledCol: '#49f5e0' },
  { label: 'THEATER / OPERA', action: 'setSoundfield', param: 'opera', kind: 'sf', ledCol: '#49f5e0' },
  { label: 'JAZZ', action: 'setSoundfield', param: 'jazz', kind: 'sf', ledCol: '#49f5e0' },
  { label: 'STADIUM', action: 'setSoundfield', param: 'stadium', kind: 'sf', ledCol: '#49f5e0' },
  { label: 'DBFB', action: 'dbfb', param: 0, kind: 'dsp', ledCol: '#ffb03a' },
  { label: 'BYPASS', action: 'setSoundfield', param: 'off', kind: 'sf', ledCol: '#38f298' },
]);

const CQT_COLS = 42;
const AZ_BANDS = 16;
const WF_CELL_W = 4;
const WF_W = CQT_COLS * WF_CELL_W; // 168 px aligned cleanly to 42 CQT columns
const WF_H = 52;
const EQ_CENTER_FREQS = Object.freeze([60, 230, 910, 3600, 12000]);
const EQ_LABELS = Object.freeze(['60', '230', '910', '3.6k', '12k']);
const CQT_OCTAVE_LABELS = Object.freeze(['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7']);

const MHC_BUTTONS = Object.freeze([
  { label: 'HALL', action: 'setSoundfield', param: 'hall', kind: 'sf', w: 112, ledCol: '#7ce2ff' },
  { label: 'OPERA', action: 'setSoundfield', param: 'opera', kind: 'sf', w: 114, ledCol: '#7ce2ff' },
  { label: 'JAZZ', action: 'setSoundfield', param: 'jazz', kind: 'sf', w: 108, ledCol: '#7ce2ff' },
  { label: 'STUDIO', action: 'setSoundfield', param: 'studio', kind: 'sf', w: 120, ledCol: '#7ce2ff' },
  { label: 'DBFB', action: 'dbfb', param: 0, kind: 'dsp', w: 106, ledCol: '#ffb03a' },
  { label: 'CROSSFEED', action: 'toggleCrossfeed', param: 0, kind: 'xf', w: 148, ledCol: '#49f5e0' },
  { label: 'DIRECT / BYPASS', action: 'setSoundfield', param: 'off', kind: 'sf', w: 260, ledCol: '#38f298' },
]);

const SOUNDFIELD_NAMES = Object.freeze({
  off: 'DIRECT',
  hall: 'CONCERT HALL',
  opera: 'THEATER / OPERA',
  church: 'CHURCH',
  jazz: 'JAZZ CLUB',
  stadium: 'STADIUM',
  studio: 'STUDIO',
});

const DECK_DEFAULTS = Object.freeze({
  [ID_STR_D1011S]: Object.freeze({
    vfdThemeId: 'futaba-cyan',
    chassisFinish: 'obsidian',
    peakDefault: '#ff334d',
    filamentGlow: 0.72,
    meshIntensity: 0.58,
    macros: Object.freeze({
      'filament-glow': 0.72,
      'anode-mesh-depth': 0.58,
      'spectrum-peak-hold': 0.75,
      'chassis-finish': 0,
    }),
  }),
  [ID_MHC_99ES]: Object.freeze({
    vfdThemeId: 'sony-ice-blue',
    chassisFinish: 'champagne-gold',
    peakDefault: null,
    filamentGlow: 0.62,
    meshIntensity: 0.50,
    macros: Object.freeze({
      'waterfall-decay': 0.92,
      'vfd-brightness': 1.0,
      'azimuth-span': 1.0,
      'eq-presence': 1.0,
    }),
  }),
});

const MACRO_KEY_ALIASES = Object.freeze({
  'filament-glow': ['filament-glow', 'filamentGlow', 'filamentglow'],
  'anode-mesh-depth': ['anode-mesh-depth', 'anodeMeshDepth', 'anodemeshdepth'],
  'spectrum-peak-hold': ['spectrum-peak-hold', 'spectrumPeakHold', 'spectrumpeakhold'],
  'chassis-finish': ['chassis-finish', 'chassisFinish', 'chassisfinish'],
  'waterfall-decay': ['waterfall-decay', 'waterfallDecay', 'waterfalldecay'],
  'vfd-brightness': ['vfd-brightness', 'vfdBrightness', 'vfdbrightness'],
  'azimuth-span': ['azimuth-span', 'azimuthSpan', 'azimuthspan'],
  'eq-presence': ['eq-presence', 'eqPresence', 'eqpresence'],
});

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x01020304]).buffer)[0] === 4;

function packRGBA32(r, g, b, a = 255) {
  return IS_LITTLE_ENDIAN
    ? (((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0
    : (((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | (a & 255)) >>> 0;
}

function fin(v, fallback = 0) {
  if (v === null || v === undefined || typeof v === 'boolean') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(v, lo, hi, fallback = lo) {
  const n = fin(v, fallback);
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}

function unitClamp(v) {
  if (v === null || v === undefined || typeof v === 'boolean') return 0;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n >= 1 ? 1 : n;
}

function bipolarClamp(v) {
  if (v === null || v === undefined || typeof v === 'boolean') return 0;
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return n < -1 ? -1 : (n > 1 ? 1 : n);
}

function hexToRgbTuple(hex, fallback = [73, 245, 224]) {
  if (typeof hex !== 'string') return fallback;
  const s = hex.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) {
    return [
      parseInt(s.slice(1, 3), 16),
      parseInt(s.slice(3, 5), 16),
      parseInt(s.slice(5, 7), 16),
    ];
  }
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return [
      parseInt(s[1] + s[1], 16),
      parseInt(s[2] + s[2], 16),
      parseInt(s[3] + s[3], 16),
    ];
  }
  return fallback;
}

function rgbaStr(rgb, alpha) {
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${clamp(alpha, 0, 1, 1).toFixed(3)})`;
}

function isLightFinish(finish) {
  return finish.id === 'champagne-gold' || finish.id === 'brushed-silver';
}

function canonicalPresetId(presetId) {
  const s = String(presetId || '').trim().toLowerCase();
  if (s === ID_MHC_99ES || s === 'mhc-99es' || s === 'sony-99es' || s === 'hw-99es' || s === '99es') {
    return ID_MHC_99ES;
  }
  return ID_STR_D1011S;
}

function nowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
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

function roundRectPath(ctx, x, y, w, h, r) {
  const rx = fin(x, 0);
  const ry = fin(y, 0);
  const rw = Math.max(0, fin(w, 0));
  const rh = Math.max(0, fin(h, 0));
  const rad = Math.max(0, Math.min(fin(r, 0), rw * 0.5, rh * 0.5));
  if (typeof ctx.beginPath === 'function') ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(rx, ry, rw, rh, rad);
    return;
  }
  if (typeof ctx.rect === 'function') {
    ctx.rect(rx, ry, rw, rh);
  }
}

function fillRoundedRect(ctx, x, y, w, h, r, fillStyle) {
  roundRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = fillStyle;
  if (typeof ctx.fill === 'function') {
    ctx.fill();
  } else if (typeof ctx.fillRect === 'function') {
    ctx.fillRect(fin(x, 0), fin(y, 0), Math.max(0, fin(w, 0)), Math.max(0, fin(h, 0)));
  }
}

function strokeRoundedRect(ctx, x, y, w, h, r, strokeStyle, lineWidth = 1) {
  roundRectPath(ctx, x, y, w, h, r);
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  if (typeof ctx.stroke === 'function') {
    ctx.stroke();
  } else if (typeof ctx.strokeRect === 'function') {
    ctx.strokeRect(fin(x, 0), fin(y, 0), Math.max(0, fin(w, 0)), Math.max(0, fin(h, 0)));
  }
}

function drawSafeLine(ctx, x0, y0, x1, y1, color, width = 1) {
  if (typeof ctx.beginPath !== 'function' || typeof ctx.moveTo !== 'function' || typeof ctx.lineTo !== 'function') {
    return;
  }
  ctx.beginPath();
  ctx.moveTo(fin(x0, 0), fin(y0, 0));
  ctx.lineTo(fin(x1, 0), fin(y1, 0));
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  if (typeof ctx.stroke === 'function') ctx.stroke();
}

function drawSafeCircle(ctx, cx, cy, r, fillStyle, strokeStyle = null, lineWidth = 1) {
  if (typeof ctx.beginPath !== 'function' || typeof ctx.arc !== 'function') return;
  ctx.beginPath();
  ctx.arc(fin(cx, 0), fin(cy, 0), Math.max(0.1, fin(r, 1)), 0, Math.PI * 2);
  if (fillStyle) {
    ctx.fillStyle = fillStyle;
    if (typeof ctx.fill === 'function') ctx.fill();
  }
  if (strokeStyle) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    if (typeof ctx.stroke === 'function') ctx.stroke();
  }
}

function drawSafeText(ctx, text, x, y, {
  font = `600 10px ${FONT_UI}`,
  color = '#d8dbe2',
  align = 'left',
  baseline = 'alphabetic',
  maxWidth = undefined,
} = {}) {
  if (typeof ctx.fillText !== 'function') return;
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  if (maxWidth !== undefined && Number.isFinite(maxWidth) && maxWidth > 0) {
    ctx.fillText(String(text ?? ''), fin(x, 0), fin(y, 0), maxWidth);
  } else {
    ctx.fillText(String(text ?? ''), fin(x, 0), fin(y, 0));
  }
}

function isArrayLike(val) {
  return Boolean(val) && (Array.isArray(val) || ArrayBuffer.isView(val)) && typeof val.length === 'number';
}

function readMacroFromObject(obj, canonicalKey) {
  if (!obj || typeof obj !== 'object') return undefined;
  const aliases = MACRO_KEY_ALIASES[canonicalKey] || [canonicalKey];
  for (let i = 0; i < aliases.length; i++) {
    const k = aliases[i];
    if (Object.prototype.hasOwnProperty.call(obj, k)) {
      const n = Number(obj[k]);
      if (Number.isFinite(n)) return n;
    }
  }
  return undefined;
}

function extractTrackTitle(audio, opts, fallbackTitle) {
  const smtc = (audio?.smtcMeta?.active ? audio.smtcMeta : null)
    || (opts?.smtcMeta?.active ? opts.smtcMeta : null)
    || (audio?.smtcMeta && typeof audio.smtcMeta === 'object' && (audio.smtcMeta.title || audio.smtcMeta.artist) ? audio.smtcMeta : null)
    || (opts?.smtcMeta && typeof opts.smtcMeta === 'object' && (opts.smtcMeta.title || opts.smtcMeta.artist) ? opts.smtcMeta : null);

  if (smtc) {
    const artist = String(smtc.artist || '').trim();
    const title = String(smtc.title || '').trim();
    if (artist && title) return `${artist} - ${title}`.toUpperCase();
    if (title) return title.toUpperCase();
    if (artist) return artist.toUpperCase();
  }
  const direct = String(opts?.trackTitle || audio?.trackTitle || '').trim();
  return direct ? direct.toUpperCase() : fallbackTitle;
}

function windowMarquee(str, maxChars, timeSec, paused = false) {
  const clean = String(str || '').trim().toUpperCase();
  if (clean.length <= maxChars || paused || maxChars <= 4) {
    return clean.slice(0, maxChars);
  }
  const padded = `${clean}   *   `;
  const span = padded.length;
  const t = Math.max(0, fin(timeSec, 0));
  const offset = Math.floor(t * 2.2) % span;
  const doubled = padded + padded;
  return doubled.slice(offset, offset + maxChars);
}

function createWaterfallSurface(w, h) {
  try {
    let canvas = null;
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
    } else if (typeof OffscreenCanvas !== 'undefined') {
      canvas = new OffscreenCanvas(w, h);
    }
    if (!canvas || typeof canvas.getContext !== 'function') return null;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof ctx.createImageData !== 'function' || typeof ctx.putImageData !== 'function') {
      return null;
    }
    const img = ctx.createImageData(w, h);
    if (!img || !img.data || img.data.length < w * h * 4) return null;
    const u32 = new Uint32Array(img.data.buffer, img.data.byteOffset, w * h);
    return { canvas, ctx, img, u32 };
  } catch {
    return null;
  }
}

function evalEqGainDb(gains, freqs, qs, dbfbOn, dseeOn, hz) {
  const f = clamp(hz, 20, 20000, 1000);
  let db = dbfbOn && f < 130 ? 5.0 * Math.exp(-Math.pow(Math.log2(f / 58), 2)) : 0;
  if (dseeOn && f > 5500) db += 3.5 * Math.min(1, (f - 5500) / 10500);
  for (let k = 0; k < 5; k++) {
    const g = fin(gains[k], 0);
    if (g === 0) continue;
    const cf = Math.max(20, fin(freqs[k], EQ_CENTER_FREQS[k]));
    const oct = Math.log2(f / cf);
    const qMul = qs && isArrayLike(qs) ? clamp(qs[k], 0.35, 6, 1.1) * 1.32 : 1.45;
    if (k === 0) db += g / (1 + Math.exp(oct * 2.1));
    else if (k === 4) db += g / (1 + Math.exp(-oct * 2.1));
    else db += g * Math.exp(-(oct * oct) * qMul);
  }
  return clamp(db, -14, 14, 0);
}

// ---------------------------------------------------------------------------
// SdkHeritageVfdRenderer — Zero-GC, DeckPlateCache-Backed 2D Hardware Renderer
// ---------------------------------------------------------------------------

export class SdkHeritageVfdRenderer {
  constructor(opts = {}) {
    if (opts && opts.cache && typeof opts.cache.getOrRender === 'function') {
      this._cache = opts.cache;
    } else if (opts && typeof opts.canvasFactory === 'function') {
      this._cache = new DeckPlateCache({ maxEntries: 16, canvasFactory: opts.canvasFactory });
    } else {
      this._cache = deckPlateCache;
    }
    this._ownsCache = Boolean(opts && typeof opts.canvasFactory === 'function' && !opts.cache);
    this._storage = opts && opts.storage !== undefined ? opts.storage : undefined;
    this.onAction = typeof opts?.onAction === 'function' ? opts.onAction : null;

    this._themeOverrides = new Map();
    this._macroValues = new Map();
    this._plateIds = new Set();

    // Shared DSP & transport state (updated from audio.dsp or clicks)
    this._curSoundfield = 'off';
    this._curMasterBypass = false;
    this._curCalBypass = false;
    this._curDbfb = false;
    this._curDsee = false;
    this._curCrossfeedMode = 'off';
    this._curEqGains = new Float32Array(5);
    this._curEqFreqs = new Float32Array(EQ_CENTER_FREQS);
    this._curEqQs = new Float32Array([0.7, 1.0, 1.1, 1.0, 0.7]);
    this._volume = 0.82;
    this._showEqLine = true;

    // Last-frame callback & layout transform for pointer hit-testing
    this._lastActionCb = null;
    this._lastPresetId = ID_STR_D1011S;
    this._scale = 1;
    this._offX = 0;
    this._offY = 0;
    this._eqBay = { x: 0, y: 0, w: 0, h: 0 };
    this._knobCenter = { cx: 0, cy: 0, r: 1 };
    this._hoverIdx = -1;
    this._dragIdx = -1;

    // Pre-allocated hit-region pool (zero per-frame alloc)
    this._hits = Array.from({ length: 24 }, () => ({
      x: 0, y: 0, w: 0, h: 0,
      cssX: 0, cssY: 0, cssW: 0, cssH: 0,
      action: '', param: 0, label: '', presetId: '',
    }));
    this._hitCount = 0;

    // Deck 1 (STR-D1011S) pre-allocated ballistic buffers
    this._strBars = new Float32Array(STR_RTA_BANDS);
    this._strPeaks = new Float32Array(STR_RTA_BANDS);
    this._strHold = new Float32Array(STR_RTA_BANDS);
    this._strAz = new Float32Array(STR_RTA_BANDS);
    this._strEnergy = 0;
    this._strLastT = null;

    // Deck 2 (MHC-99ES) pre-allocated 42-col Constant-Q & 16-band azimuth buffers
    this._cqtRaw42 = new Float32Array(CQT_COLS);
    this._cqtBars42 = new Float32Array(CQT_COLS);
    this._cqtPeaks42 = new Float32Array(CQT_COLS);
    this._cqtHold42 = new Float32Array(CQT_COLS);
    this._az16 = new Float32Array(AZ_BANDS);
    this._sr16 = new Float32Array(AZ_BANDS);
    this._mhcEnergy = 0;
    this._mhcLastT = null;

    // Pre-allocated waterfall ring buffer + RGB palette LUT (zero GC per warm frame)
    this._wfRing = new Float32Array(CQT_COLS * WF_H);
    this._wfHead = 0;
    this._wfStepAccum = 0;
    this._wfPixels = new Uint8ClampedArray(WF_W * WF_H * 4);
    this._wfU32 = new Uint32Array(this._wfPixels.buffer);
    this._wfLutU32 = new Uint32Array(256);
    this._wfLutKey = '';
    this._wfSurf = null;
    this._wfSurfTried = false;

    // Reusable matrix theme object to avoid allocating per frame
    this._scratchTheme = {
      id: 'futaba-cyan',
      label: 'Futaba Cyan',
      primary: '#49f5e0',
      secondary: '#18c8c0',
      peak: '#ff334d',
      dim: '#123d3d',
      filament: '#ff8a4c',
      glowRgb: '73,245,224',
      glassTint: '#050e11',
      filamentGlow: 0.72,
      meshIntensity: 0.58,
      isCustom: false,
    };

    // Lightweight telemetry fields (primitive only, zero GC)
    this.lastCacheHit = false;
    this.lastCacheKey = '';
    this.lastBlitMs = 0;
    this.lastFrameMs = 0;
    this.disposed = false;
  }

  setThemeOverride(presetId, themeOverride) {
    const id = canonicalPresetId(presetId);
    if (!themeOverride) {
      this._themeOverrides.delete(id);
      return;
    }
    if (typeof themeOverride === 'string') {
      if (Object.prototype.hasOwnProperty.call(VFD_PHOSPHOR_THEMES, themeOverride)) {
        this._themeOverrides.set(id, { vfdThemeId: themeOverride });
      } else if (Object.prototype.hasOwnProperty.call(VFD_CHASSIS_FINISHES, themeOverride)) {
        this._themeOverrides.set(id, { chassisFinish: themeOverride });
      }
      return;
    }
    if (typeof themeOverride === 'object') {
      this._themeOverrides.set(id, { ...themeOverride });
    }
  }

  setMacroValues(presetId, macros) {
    const id = canonicalPresetId(presetId);
    if (!macros || typeof macros !== 'object') {
      this._macroValues.delete(id);
      return;
    }
    const prev = this._macroValues.get(id) || {};
    const next = { ...prev };
    for (const [k, v] of Object.entries(macros)) {
      const n = Number(v);
      if (Number.isFinite(n)) next[k] = n;
    }
    this._macroValues.set(id, next);
  }

  reset() {
    this._strBars.fill(0);
    this._strPeaks.fill(0);
    this._strHold.fill(0);
    this._strAz.fill(0);
    this._strEnergy = 0;
    this._strLastT = null;

    this._cqtRaw42.fill(0);
    this._cqtBars42.fill(0);
    this._cqtPeaks42.fill(0);
    this._cqtHold42.fill(0);
    this._az16.fill(0);
    this._sr16.fill(0);
    this._mhcEnergy = 0;
    this._mhcLastT = null;

    this._wfRing.fill(0);
    this._wfHead = 0;
    this._wfStepAccum = 0;
    this._wfPixels.fill(0);
    if (this._wfSurf?.u32) this._wfSurf.u32.fill(0);

    this._curSoundfield = 'off';
    this._curMasterBypass = false;
    this._curCalBypass = false;
    this._curDbfb = false;
    this._curDsee = false;
    this._curCrossfeedMode = 'off';
    this._curEqGains.fill(0);
    this._curEqFreqs.set(EQ_CENTER_FREQS);
    this._volume = 0.82;

    this._hitCount = 0;
    this._hoverIdx = -1;
    this._dragIdx = -1;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const id of this._plateIds) {
      if (this._cache && typeof this._cache.invalidate === 'function') {
        this._cache.invalidate(id);
      }
    }
    this._plateIds.clear();
    if (this._ownsCache && this._cache && typeof this._cache.clear === 'function') {
      this._cache.clear();
    }
    if (this._wfSurf && this._wfSurf.canvas) {
      try {
        this._wfSurf.canvas.width = 1;
        this._wfSurf.canvas.height = 1;
      } catch {
        // Ignore read-only mock canvas dimensions.
      }
    }
    this._wfSurf = null;
    this._wfSurfTried = false;
    this._themeOverrides.clear();
    this._macroValues.clear();
    this._lastActionCb = null;
    this.onAction = null;
    this._hitCount = 0;
    this._hoverIdx = -1;
    this._dragIdx = -1;
  }

  _addHit(x, y, w, h, action, param, label, presetId) {
    if (this._hitCount >= this._hits.length) return -1;
    const idx = this._hitCount++;
    const slot = this._hits[idx];
    const s = this._scale || 1;
    const ox = this._offX || 0;
    const oy = this._offY || 0;
    slot.x = x;
    slot.y = y;
    slot.w = w;
    slot.h = h;
    slot.cssX = ox + x * s;
    slot.cssY = oy + y * s;
    slot.cssW = w * s;
    slot.cssH = h * s;
    slot.action = action;
    slot.param = param;
    slot.label = label;
    slot.presetId = presetId;
    return idx;
  }

  getHitRegions() {
    const out = new Array(this._hitCount);
    for (let i = 0; i < this._hitCount; i++) {
      const h = this._hits[i];
      out[i] = {
        x: h.x,
        y: h.y,
        w: h.w,
        h: h.h,
        cssX: h.cssX,
        cssY: h.cssY,
        cssW: h.cssW,
        cssH: h.cssH,
        action: h.action,
        param: h.param,
        label: h.label,
        presetId: h.presetId,
      };
    }
    return out;
  }

  getHitRegionsCss() {
    return this.getHitRegions();
  }

  _findHitCss(px, py) {
    const x = fin(px, -1);
    const y = fin(py, -1);
    for (let i = this._hitCount - 1; i >= 0; i--) {
      const h = this._hits[i];
      if (x >= h.cssX && x <= h.cssX + h.cssW && y >= h.cssY && y <= h.cssY + h.cssH) {
        return i;
      }
    }
    return -1;
  }

  _emitAction(action, param) {
    const cb = this._lastActionCb || this.onAction;
    if (typeof cb === 'function') {
      cb(action, param);
    }
  }

  _applyEqBandPointer(idx, py) {
    const h = this._hits[idx];
    const band = clamp(Math.round(fin(h.param, 0)), 0, 4, 0);
    const dy = (fin(py, 0) - this._offY) / (this._scale || 1);
    const bayY = this._eqBay.h > 4 ? this._eqBay.y : h.y;
    const bayH = this._eqBay.h > 4 ? this._eqBay.h : Math.max(1, h.h);
    const norm = clamp(1 - (dy - bayY) / bayH, 0, 1, 0.5);
    const db = clamp(Math.round((norm * 24 - 12) * 2) / 2, -12, 12, 0);
    this._curEqGains[band] = db;
    this._emitAction('setEqBand', { band, db });
    return { band, db };
  }

  _applyVolumeKnobPointer(px, py) {
    const dx = (fin(px, 0) - this._offX) / (this._scale || 1) - this._knobCenter.cx;
    const dy = (fin(py, 0) - this._offY) / (this._scale || 1) - this._knobCenter.cy;
    // Map 135 deg (7:30) clockwise through 270 deg to 45 deg (4:30)
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    let rel = deg - 135;
    if (rel < 0) rel += 360;
    const clampedRel = rel > 270 ? (rel > 315 ? 0 : 270) : rel;
    const vol = clamp(Math.round((clampedRel / 270) * 100) / 100, 0, 1, this._volume);
    this._volume = vol;
    this._emitAction('setVolume', vol);
    return vol;
  }

  handleClick(x, y) {
    const idx = this._findHitCss(x, y);
    if (idx < 0) return null;
    const h = this._hits[idx];
    let paramOut = h.param;
    if (h.action === 'setSoundfield') {
      const nextSf = String(h.param || 'off');
      this._curSoundfield = nextSf;
      this._curMasterBypass = nextSf === 'off';
    } else if (h.action === 'dbfb') {
      this._curDbfb = !this._curDbfb;
      paramOut = this._curDbfb;
    } else if (h.action === 'dsee') {
      this._curDsee = !this._curDsee;
      paramOut = this._curDsee;
    } else if (h.action === 'toggleCrossfeed') {
      this._curCrossfeedMode = this._curCrossfeedMode === 'off'
        ? 'monitors-60'
        : this._curCrossfeedMode === 'monitors-60'
          ? 'nearfield-45'
          : 'off';
      paramOut = this._curCrossfeedMode;
    } else if (h.action === 'toggleMasterBypass') {
      this._curMasterBypass = !this._curMasterBypass;
      paramOut = this._curMasterBypass;
    } else if (h.action === 'toggleCalBypass') {
      this._curCalBypass = !this._curCalBypass;
      paramOut = this._curCalBypass;
    } else if (h.action === 'eqBandDrag') {
      paramOut = this._applyEqBandPointer(idx, y);
      return {
        hit: true,
        action: 'setEqBand',
        param: paramOut,
        label: h.label,
        presetId: h.presetId,
      };
    } else if (h.action === 'volKnob') {
      paramOut = this._applyVolumeKnobPointer(x, y);
      return {
        hit: true,
        action: 'setVolume',
        param: paramOut,
        label: h.label,
        presetId: h.presetId,
      };
    }
    this._emitAction(h.action, paramOut);
    return {
      hit: true,
      action: h.action,
      param: paramOut,
      label: h.label,
      presetId: h.presetId,
    };
  }

  handlePointerDown(x, y) {
    const idx = this._findHitCss(x, y);
    if (idx < 0) return false;
    const h = this._hits[idx];
    if (h.action === 'eqBandDrag' || h.action === 'volKnob') {
      this._dragIdx = idx;
    }
    return Boolean(this.handleClick(x, y));
  }

  handlePointerMove(x, y) {
    if (this._dragIdx >= 0 && this._dragIdx < this._hitCount) {
      const h = this._hits[this._dragIdx];
      if (h.action === 'eqBandDrag') {
        this._applyEqBandPointer(this._dragIdx, y);
        return true;
      }
      if (h.action === 'volKnob') {
        this._applyVolumeKnobPointer(x, y);
        return true;
      }
    }
    this._hoverIdx = this._findHitCss(x, y);
    return this._hoverIdx >= 0;
  }

  handlePointerUp() {
    this._dragIdx = -1;
  }

  _resolveEffectiveOptions(presetId, opts) {
    const defaults = DECK_DEFAULTS[presetId];
    const stored = getPresetOpticalOverrides(
      presetId,
      opts && opts.storage !== undefined ? { storage: opts.storage } : (this._storage !== undefined ? { storage: this._storage } : {})
    );
    const instOv = this._themeOverrides.get(presetId) || null;
    const callOv = (opts && (opts.overrides || opts.themeOverride || opts.opticalOverrides || opts.presetOptions)) || null;
    const instMacros = this._macroValues.get(presetId) || null;
    const callMacros = (opts && opts.macros && typeof opts.macros === 'object') ? opts.macros : null;
    const callOvMacros = (callOv && callOv.macros && typeof callOv.macros === 'object') ? callOv.macros : null;
    const instOvMacros = (instOv && instOv.macros && typeof instOv.macros === 'object') ? instOv.macros : null;

    const getMacro = (canonicalKey, fallback) => {
      const fromCall = readMacroFromObject(callMacros, canonicalKey);
      if (fromCall !== undefined) return fromCall;
      const fromCallOv = readMacroFromObject(callOvMacros, canonicalKey);
      if (fromCallOv !== undefined) return fromCallOv;
      const fromInst = readMacroFromObject(instMacros, canonicalKey);
      if (fromInst !== undefined) return fromInst;
      const fromInstOv = readMacroFromObject(instOvMacros, canonicalKey);
      if (fromInstOv !== undefined) return fromInstOv;
      const fromStored = readMacroFromObject(stored?.macros, canonicalKey);
      if (fromStored !== undefined) return fromStored;
      return fallback;
    };

    const pickStr = (keyList, fallback) => {
      const sources = [callOv, opts, instOv, stored];
      for (let s = 0; s < sources.length; s++) {
        const src = sources[s];
        if (!src || typeof src !== 'object') continue;
        for (let k = 0; k < keyList.length; k++) {
          const val = src[keyList[k]];
          if (typeof val === 'string' && val.trim()) return val.trim();
        }
      }
      return fallback;
    };

    const themeId = pickStr(['vfdThemeId', 'themeId'], defaults.vfdThemeId);
    const primaryHex = pickStr(['vfdPrimaryHex', 'primaryHex', 'primary'], null);
    const peakHex = pickStr(['vfdPeakHex', 'peakHex', 'peak'], null);

    // Resolve chassis finish: explicit string override beats macro index beats deck default
    const explicitFinish = pickStr(['chassisFinish', 'finish'], null);
    const finishMacroVal = presetId === ID_STR_D1011S
      ? clamp(Math.round(getMacro('chassis-finish', defaults.macros['chassis-finish'])), 0, 3, 0)
      : 0;
    const finishId = explicitFinish
      || (presetId === ID_STR_D1011S ? FINISH_MACRO_ORDER[finishMacroVal] : defaults.chassisFinish);
    const finish = resolveChassisFinish(finishId);

    // Resolve filament glow & anode mesh intensity (explicit > macro > stored-if-customized > deck default)
    const explicitFilament = callOv?.filamentGlow ?? opts?.filamentGlow ?? instOv?.filamentGlow;
    const explicitMesh = callOv?.meshIntensity ?? opts?.meshIntensity ?? instOv?.meshIntensity;
    const storedHasFilament = stored && Number.isFinite(stored.filamentGlow) && Math.abs(stored.filamentGlow - 0.65) > 0.001;
    const storedHasMesh = stored && Number.isFinite(stored.meshIntensity) && Math.abs(stored.meshIntensity - 0.55) > 0.001;

    const macroFilament = presetId === ID_STR_D1011S
      ? getMacro('filament-glow', defaults.filamentGlow)
      : defaults.filamentGlow;
    const macroMesh = presetId === ID_STR_D1011S
      ? getMacro('anode-mesh-depth', defaults.meshIntensity)
      : defaults.meshIntensity;

    const filamentGlow = clamp(
      explicitFilament !== undefined ? explicitFilament : (storedHasFilament ? stored.filamentGlow : macroFilament),
      0, 1, defaults.filamentGlow
    );
    const meshIntensity = clamp(
      explicitMesh !== undefined ? explicitMesh : (storedHasMesh ? stored.meshIntensity : macroMesh),
      0, 1, defaults.meshIntensity
    );

    const theme = resolveVfdTheme(themeId, {
      primaryHex,
      peakHex,
      filamentGlow,
      meshIntensity,
    });

    const isDefaultThemeUnchanged = !primaryHex && !peakHex && theme.id === defaults.vfdThemeId;
    const peakColor = (isDefaultThemeUnchanged && defaults.peakDefault) ? defaults.peakDefault : theme.peak;

    // Populate zero-alloc scratch theme object for drawPhosphorBarMatrix
    const st = this._scratchTheme;
    st.id = theme.id;
    st.label = theme.label;
    st.primary = theme.primary;
    st.secondary = theme.secondary;
    st.peak = peakColor;
    st.dim = theme.dim;
    st.filament = theme.filament;
    st.glowRgb = theme.glowRgb;
    st.glassTint = theme.glassTint;
    st.filamentGlow = filamentGlow;
    st.meshIntensity = meshIntensity;
    st.isCustom = theme.isCustom;

    return {
      theme,
      matrixTheme: st,
      finish,
      filamentGlow,
      meshIntensity,
      peakHoldSec: clamp(getMacro('spectrum-peak-hold', 0.75), 0.1, 2.0, 0.75),
      waterfallDecay: clamp(getMacro('waterfall-decay', 0.92), 0.70, 0.99, 0.92),
      vfdBrightness: clamp(getMacro('vfd-brightness', 1.0), 0.35, 1.50, 1.0),
      azimuthSpan: clamp(getMacro('azimuth-span', 1.0), 0.25, 2.0, 1.0),
      eqPresence: clamp(getMacro('eq-presence', 1.0), 0.0, 1.5, 1.0),
    };
  }

  _syncDspFromAudio(audio, opts) {
    const d = audio && typeof audio === 'object' ? audio : null;
    const dspObj = d && d.dsp && typeof d.dsp === 'object' ? d.dsp : null;

    if (typeof opts?.onAction === 'function') {
      this._lastActionCb = opts.onAction;
    } else if (d && typeof d.dsp === 'function') {
      this._lastActionCb = d.dsp;
    } else if (dspObj && typeof dspObj.onAction === 'function') {
      this._lastActionCb = dspObj.onAction;
    } else if (dspObj && typeof dspObj.dispatch === 'function') {
      this._lastActionCb = dspObj.dispatch;
    } else {
      this._lastActionCb = this.onAction;
    }

    const sfSrc = d?.soundfield ?? dspObj?.soundfield ?? opts?.soundfield;
    if (sfSrc !== undefined && sfSrc !== null) {
      const normalized = String(sfSrc).trim().toLowerCase();
      this._curSoundfield = normalized === 'plate' ? 'studio' : (SOUNDFIELD_NAMES[normalized] ? normalized : 'off');
    }
    const mbSrc = d?.masterBypass ?? dspObj?.masterBypass ?? opts?.masterBypass;
    if (mbSrc !== undefined) this._curMasterBypass = Boolean(mbSrc);

    const cbSrc = d?.calBypass ?? dspObj?.calBypass ?? d?.eqBypass ?? dspObj?.eqBypass;
    if (cbSrc !== undefined) this._curCalBypass = Boolean(cbSrc);

    const dbfbSrc = d?.dbfb ?? dspObj?.dbfb;
    if (dbfbSrc !== undefined) this._curDbfb = Boolean(dbfbSrc);

    const dseeSrc = d?.dsee ?? dspObj?.dsee;
    if (dseeSrc !== undefined) this._curDsee = Boolean(dseeSrc);

    const xfSrc = d?.crossfeedMode ?? dspObj?.crossfeedMode;
    if (xfSrc !== undefined) {
      const s = String(xfSrc).trim();
      this._curCrossfeedMode = (s === 'monitors-60' || s === 'nearfield-45') ? s : 'off';
    }

    const volSrc = opts?.volume ?? d?.volume ?? dspObj?.volume;
    if (volSrc !== undefined && volSrc !== null) {
      this._volume = clamp(volSrc, 0, 1, this._volume);
    }

    const eqSrc = opts?.eqGains ?? d?.eqGains ?? dspObj?.eqGains;
    if (isArrayLike(eqSrc)) {
      for (let i = 0; i < 5; i++) {
        this._curEqGains[i] = clamp(eqSrc[i], -12, 12, 0);
      }
    }

    const freqSrc = opts?.eqFreqs ?? d?.eqFreqs ?? dspObj?.eqFreqs;
    if (isArrayLike(freqSrc) && freqSrc.length >= 5) {
      for (let i = 0; i < 5; i++) {
        this._curEqFreqs[i] = clamp(freqSrc[i], 20, 20000, EQ_CENTER_FREQS[i]);
      }
    }

    const qSrc = opts?.eqQs ?? d?.eqQs ?? dspObj?.eqQs;
    if (isArrayLike(qSrc) && qSrc.length >= 5) {
      for (let i = 0; i < 5; i++) {
        this._curEqQs[i] = clamp(qSrc[i], 0.3, 8, 1.0);
      }
    }
  }

  _resolveDt(presetId, t, audio, opts) {
    const explicitDt = opts?.dt ?? audio?.dt;
    if (explicitDt !== undefined && explicitDt !== null && Number.isFinite(Number(explicitDt))) {
      return clamp(Number(explicitDt), 0.002, 0.1, 0.01667);
    }
    const safeT = fin(t, NaN);
    const prev = presetId === ID_MHC_99ES ? this._mhcLastT : this._strLastT;
    let dt = 0.01667;
    if (Number.isFinite(safeT)) {
      if (prev !== null && Number.isFinite(prev) && safeT > prev) {
        dt = clamp(safeT - prev, 0.002, 0.1, 0.01667);
      }
      if (presetId === ID_MHC_99ES) this._mhcLastT = safeT;
      else this._strLastT = safeT;
    }
    return dt;
  }

  _sampleFallbackSpectrum(audio, outIdx, outCount) {
    const d = audio && typeof audio === 'object' ? audio : null;
    if (!d) return 0;

    const u = outCount > 1 ? outIdx / (outCount - 1) : 0;
    const bands = isArrayLike(d.bands) && d.bands.length >= 4 ? d.bands : null;
    if (bands) {
      const fIdx = u * (bands.length - 1);
      const i0 = Math.min(bands.length - 1, fIdx | 0);
      const i1 = Math.min(bands.length - 1, i0 + 1);
      const frac = fIdx - i0;
      const v0 = unitClamp(bands[i0]);
      const v1 = unitClamp(bands[i1]);
      return v0 + (v1 - v0) * frac;
    }

    const spec = isArrayLike(d.specSmooth) && d.specSmooth.length >= 8 ? d.specSmooth : null;
    if (spec) {
      const fIdx = Math.pow(u, 1.45) * (spec.length - 1);
      const i0 = Math.min(spec.length - 1, fIdx | 0);
      const i1 = Math.min(spec.length - 1, i0 + 1);
      const frac = fIdx - i0;
      const v0 = unitClamp(spec[i0]);
      const v1 = unitClamp(spec[i1]);
      return v0 + (v1 - v0) * frac;
    }

    const freq = isArrayLike(d.freqMain) && d.freqMain.length >= 8 ? d.freqMain : null;
    if (freq) {
      const fIdx = Math.pow(u, 1.45) * (freq.length - 1);
      const i0 = Math.min(freq.length - 1, fIdx | 0);
      const i1 = Math.min(freq.length - 1, i0 + 1);
      const frac = fIdx - i0;
      const v0 = unitClamp(fin(freq[i0], 0) / 255);
      const v1 = unitClamp(fin(freq[i1], 0) / 255);
      return v0 + (v1 - v0) * frac;
    }

    // Coarse 3-band fallback when only bass/mid/high/rmsLin exist
    const bass = unitClamp(d.bass);
    const mid = unitClamp(d.mid);
    const high = unitClamp(d.high);
    const rms = unitClamp(fin(d.rmsLin, 0) * 3.0);
    if (u < 0.35) {
      const k = u / 0.35;
      return unitClamp((bass * (1 - k) + mid * k) * 0.85 + rms * 0.15);
    }
    if (u < 0.72) {
      const k = (u - 0.35) / 0.37;
      return unitClamp((mid * (1 - k) + high * k) * 0.85 + rms * 0.15);
    }
    return unitClamp(high * 0.85 + rms * 0.15);
  }

  _updateStrSignals(audio, dt, peakHoldSec) {
    const d = audio && typeof audio === 'object' ? audio : null;
    const srcNotes = (isArrayLike(d?.cqt?.notes84) && d.cqt.notes84.length >= 84)
      ? d.cqt.notes84
      : ((isArrayLike(d?.notes84) && d.notes84.length >= 84) ? d.notes84 : null);
    const srcAz = (isArrayLike(d?.cqt?.azimuth16) && d.cqt.azimuth16.length >= 16)
      ? d.cqt.azimuth16
      : ((isArrayLike(d?.azimuth16) && d.azimuth16.length >= 16) ? d.azimuth16 : null);
    const fallbackLr = bipolarClamp(d?.lrBalance);

    const rmsLin = clamp(d?.rmsLin, 0, 4, 0);
    const eTgt = rmsLin > 0.00012 ? unitClamp(rmsLin * 3.4) : unitClamp(fin(d?.bass, 0) * 0.4 + fin(d?.mid, 0) * 0.35 + fin(d?.high, 0) * 0.25);
    const eAlpha = 1 - Math.exp(-dt * (eTgt > this._strEnergy ? 28 : 14));
    this._strEnergy = unitClamp(this._strEnergy + (eTgt - this._strEnergy) * eAlpha);

    const atk = 1 - Math.exp(-dt * 30);
    const rel = 1 - Math.exp(-dt * 9.5);
    const azAlpha = 1 - Math.exp(-dt * 18);

    for (let b = 0; b < STR_RTA_BANDS; b++) {
      let target = 0;
      if (srcNotes) {
        const start = Math.floor((b * 84) / STR_RTA_BANDS);
        const end = Math.min(84, Math.max(start + 1, Math.floor(((b + 1) * 84) / STR_RTA_BANDS)));
        let maxV = 0;
        let sumV = 0;
        for (let k = start; k < end; k++) {
          const nv = unitClamp(srcNotes[k]);
          if (nv > maxV) maxV = nv;
          sumV += nv;
        }
        const avgV = sumV / Math.max(1, end - start);
        target = unitClamp(maxV * 0.72 + avgV * 0.28);
      } else {
        target = this._sampleFallbackSpectrum(d, b, STR_RTA_BANDS);
      }

      const cur = fin(this._strBars[b], 0);
      const next = cur + (target - cur) * (target > cur ? atk : rel);
      this._strBars[b] = unitClamp(next);

      if (this._strBars[b] >= this._strPeaks[b]) {
        this._strPeaks[b] = this._strBars[b];
        this._strHold[b] = peakHoldSec;
      } else {
        this._strHold[b] = Math.max(0, this._strHold[b] - dt);
        if (this._strHold[b] <= 0) {
          this._strPeaks[b] = Math.max(this._strBars[b], this._strPeaks[b] - dt * 0.44);
        }
      }

      const azTgt = srcAz ? bipolarClamp(srcAz[b]) : fallbackLr;
      this._strAz[b] = bipolarClamp(this._strAz[b] + (azTgt - this._strAz[b]) * azAlpha);
    }
  }

  _updateMhcSignals(audio, dt, waterfallDecay) {
    const d = audio && typeof audio === 'object' ? audio : null;
    const srcNotes = (isArrayLike(d?.cqt?.notes84) && d.cqt.notes84.length >= 84)
      ? d.cqt.notes84
      : ((isArrayLike(d?.notes84) && d.notes84.length >= 84) ? d.notes84 : null);
    const srcAz = (isArrayLike(d?.cqt?.azimuth16) && d.cqt.azimuth16.length >= 16)
      ? d.cqt.azimuth16
      : ((isArrayLike(d?.azimuth16) && d.azimuth16.length >= 16) ? d.azimuth16 : null);
    const srcSr = (isArrayLike(d?.cqt?.sideRatio16) && d.cqt.sideRatio16.length >= 16)
      ? d.cqt.sideRatio16
      : ((isArrayLike(d?.sideRatio16) && d.sideRatio16.length >= 16) ? d.sideRatio16 : null);

    const fallbackLr = bipolarClamp(d?.lrBalance);
    const fallbackWidth = unitClamp(d?.stereoWidth ?? d?.sideRatio ?? Math.abs(fallbackLr) * 0.5);

    const rmsLin = clamp(d?.rmsLin, 0, 4, 0);
    const eTgt = rmsLin > 0.00012 ? unitClamp(rmsLin * 3.4) : unitClamp(fin(d?.bass, 0) * 0.4 + fin(d?.mid, 0) * 0.35 + fin(d?.high, 0) * 0.25);
    const eAlpha = 1 - Math.exp(-dt * (eTgt > this._mhcEnergy ? 28 : 14));
    this._mhcEnergy = unitClamp(this._mhcEnergy + (eTgt - this._mhcEnergy) * eAlpha);

    const atk = 1 - Math.exp(-dt * 34);
    const rel = 1 - Math.exp(-dt * 10);
    const azAlpha = 1 - Math.exp(-dt * 20);

    for (let c = 0; c < CQT_COLS; c++) {
      let target = 0;
      if (srcNotes) {
        // Fold adjacent 2-semitone pair from notes84 (84 -> 42 musical columns)
        const n0 = unitClamp(srcNotes[c * 2]);
        const n1 = unitClamp(srcNotes[c * 2 + 1]);
        const peak = n0 > n1 ? n0 : n1;
        const rmsPair = Math.sqrt(0.5 * (n0 * n0 + n1 * n1));
        target = unitClamp(peak * 0.72 + rmsPair * 0.28);
      } else {
        target = this._sampleFallbackSpectrum(d, c, CQT_COLS);
      }
      this._cqtRaw42[c] = target;

      const cur = fin(this._cqtBars42[c], 0);
      const next = cur + (target - cur) * (target > cur ? atk : rel);
      this._cqtBars42[c] = unitClamp(next);

      if (this._cqtBars42[c] >= this._cqtPeaks42[c]) {
        this._cqtPeaks42[c] = this._cqtBars42[c];
        this._cqtHold42[c] = 0.65;
      } else {
        this._cqtHold42[c] = Math.max(0, this._cqtHold42[c] - dt);
        if (this._cqtHold42[c] <= 0) {
          this._cqtPeaks42[c] = Math.max(this._cqtBars42[c], this._cqtPeaks42[c] - dt * 0.38);
        }
      }
    }

    for (let b = 0; b < AZ_BANDS; b++) {
      const azTgt = srcAz ? bipolarClamp(srcAz[b]) : fallbackLr;
      this._az16[b] = bipolarClamp(this._az16[b] + (azTgt - this._az16[b]) * azAlpha);
      const srTgt = srcSr ? unitClamp(srcSr[b]) : fallbackWidth;
      this._sr16[b] = unitClamp(this._sr16[b] + (srTgt - this._sr16[b]) * azAlpha);
    }

    // Advance phosphor waterfall ring buffer (fixed-rate step, zero heap alloc)
    this._wfStepAccum += dt;
    const steps = this._wfStepAccum >= 0.025 ? Math.min(3, Math.floor(this._wfStepAccum / 0.025)) : 1;
    if (this._wfStepAccum >= 0.025) this._wfStepAccum = this._wfStepAccum % 0.025;
    for (let s = 0; s < steps; s++) {
      this._wfHead = (this._wfHead + WF_H - 1) % WF_H;
      const base = this._wfHead * CQT_COLS;
      for (let c = 0; c < CQT_COLS; c++) {
        this._wfRing[base + c] = this._cqtBars42[c];
      }
    }
    this._wfDecayLast = waterfallDecay;
  }

  _ensureWaterfallPalette(theme) {
    const key = `${theme.id}:${theme.primary}:${theme.secondary}:${theme.peak}:${theme.dim}:${theme.glassTint}`;
    if (this._wfLutKey === key) return;
    this._wfLutKey = key;

    const glass = hexToRgbTuple(theme.glassTint, [5, 11, 20]);
    const dim = hexToRgbTuple(theme.dim, [20, 47, 69]);
    const sec = hexToRgbTuple(theme.secondary, [56, 189, 248]);
    const pri = hexToRgbTuple(theme.primary, [124, 226, 255]);
    const pk = hexToRgbTuple(theme.peak, [255, 133, 82]);

    const lut = this._wfLutU32;
    lut[0] = packRGBA32(glass[0], glass[1], glass[2], 0);
    for (let i = 1; i < 256; i++) {
      const t = i / 255;
      let r, g, b, a;
      if (t < 0.25) {
        const u = t / 0.25;
        r = glass[0] + (dim[0] - glass[0]) * u;
        g = glass[1] + (dim[1] - glass[1]) * u;
        b = glass[2] + (dim[2] - glass[2]) * u;
        a = 40 + u * 150;
      } else if (t < 0.62) {
        const u = (t - 0.25) / 0.37;
        r = dim[0] + (sec[0] - dim[0]) * u;
        g = dim[1] + (sec[1] - dim[1]) * u;
        b = dim[2] + (sec[2] - dim[2]) * u;
        a = 190 + u * 55;
      } else if (t < 0.86) {
        const u = (t - 0.62) / 0.24;
        r = sec[0] + (pri[0] - sec[0]) * u;
        g = sec[1] + (pri[1] - sec[1]) * u;
        b = sec[2] + (pri[2] - sec[2]) * u;
        a = 245 + u * 10;
      } else {
        const u = (t - 0.86) / 0.14;
        r = pri[0] + (pk[0] - pri[0]) * u;
        g = pri[1] + (pk[1] - pri[1]) * u;
        b = pri[2] + (pk[2] - pri[2]) * u;
        a = 255;
      }
      lut[i] = packRGBA32(r | 0, g | 0, b | 0, a | 0);
    }
  }

  _drawWaterfall(ctx, x, y, w, h, theme, decay, brightness) {
    this._ensureWaterfallPalette(theme);
    const lut = this._wfLutU32;
    const pixels32 = this._wfU32;
    const ring = this._wfRing;
    const head = this._wfHead;
    const safeDecay = clamp(decay, 0.70, 0.99, 0.92);
    const safeBright = clamp(brightness, 0.35, 1.5, 1.0);
    const gapColor = packRGBA32(3, 6, 10, 145);

    // Update pre-allocated Uint32Array pixel buffer (zero heap allocations)
    let rowDecay = 1.0;
    for (let row = 0; row < WF_H; row++) {
      const ringRow = ((head + row) % WF_H) * CQT_COLS;
      const pyOffset = row * WF_W;
      const atten = rowDecay * safeBright;
      for (let c = 0; c < CQT_COLS; c++) {
        const v = ring[ringRow + c] * atten;
        const idx = v <= 0 ? 0 : (v >= 1 ? 255 : (v * 255) | 0);
        const col32 = lut[idx];
        const px = pyOffset + c * WF_CELL_W;
        pixels32[px] = col32;
        pixels32[px + 1] = col32;
        pixels32[px + 2] = col32;
        pixels32[px + 3] = gapColor;
      }
      rowDecay *= safeDecay;
    }

    // Lazily create offscreen canvas once when supported; fallback cleanly for minimal mocks
    if (!this._wfSurfTried) {
      this._wfSurfTried = true;
      this._wfSurf = createWaterfallSurface(WF_W, WF_H);
    }

    if (this._wfSurf && typeof ctx.drawImage === 'function') {
      this._wfSurf.u32.set(pixels32);
      this._wfSurf.ctx.putImageData(this._wfSurf.img, 0, 0);
      safeSave(ctx);
      if (typeof ctx.imageSmoothingEnabled === 'boolean') ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this._wfSurf.canvas, x, y, w, h);
      safeRestore(ctx);
      return;
    }

    // Mock-safe fallback: if ctx directly supports createImageData/putImageData, blit cleanly once
    if (typeof ctx.createImageData === 'function' && typeof ctx.putImageData === 'function') {
      try {
        const img = ctx.createImageData(WF_W, WF_H);
        if (img && img.data && img.data.length >= this._wfPixels.length) {
          img.data.set(this._wfPixels);
          ctx.putImageData(img, Math.round(x), Math.round(y));
          return;
        }
      } catch {
        // Fall through to compact rect fallback.
      }
    }

    // Ultra-minimal mock fallback: render newest 6 waterfall strata via fillRect
    if (typeof ctx.fillRect === 'function') {
      const colW = w / CQT_COLS;
      const strata = 6;
      const sh = h / strata;
      const priRgb = hexToRgbTuple(theme.primary, [124, 226, 255]);
      for (let r = 0; r < strata; r++) {
        const rr = ((head + r * 4) % WF_H) * CQT_COLS;
        const fade = Math.pow(safeDecay, r * 4);
        ctx.fillStyle = rgbaStr(priRgb, 0.35 * fade * Math.min(1, safeBright));
        for (let c = 0; c < CQT_COLS; c++) {
          const val = ring[rr + c];
          if (val > 0.04) {
            ctx.fillRect(x + c * colW, y + r * sh, Math.max(1, colW - 1.5), Math.max(1, sh - 1));
          }
        }
      }
    }
  }

  _drawStageBackdrop(ctx, w, h, finish, refW, refH, scale, ox, oy) {
    const light = isLightFinish(finish);
    if (typeof ctx.createLinearGradient === 'function') {
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      if (light) {
        bg.addColorStop(0.0, '#1e1b17');
        bg.addColorStop(0.55, '#12100d');
        bg.addColorStop(1.0, '#070605');
      } else {
        bg.addColorStop(0.0, '#14171d');
        bg.addColorStop(0.55, '#0b0d11');
        bg.addColorStop(1.0, '#040507');
      }
      ctx.fillStyle = bg;
    } else {
      ctx.fillStyle = '#0b0d11';
    }
    if (typeof ctx.fillRect === 'function') ctx.fillRect(0, 0, w, h);

    // Subtle acoustic plinth hairline under chassis
    const shelfY = Math.round(oy + (refH + 5) * scale);
    if (typeof ctx.fillRect === 'function') {
      ctx.fillStyle = 'rgba(0,0,0,0.62)';
      ctx.fillRect(Math.max(0, ox - 8), Math.max(0, oy + 6), refW * scale + 16, refH * scale + 10);
      ctx.fillStyle = light ? 'rgba(245,220,175,0.16)' : 'rgba(180,210,235,0.10)';
      ctx.fillRect(Math.max(0, ox - 36), shelfY, refW * scale + 72, 1);
    }
  }

  _drawSonyWordmark(ctx, x, y, sizePx, color) {
    drawSafeText(ctx, 'SONY', x, y, {
      font: `900 ${sizePx}px Georgia, "Times New Roman", serif`,
      color,
      align: 'left',
      baseline: 'alphabetic',
    });
  }

  _drawButtonStatic(ctx, x, y, w, h, label, finish, fontSize = 8.4) {
    const light = isLightFinish(finish);
    fillRoundedRect(ctx, x - 1.5, y - 1.5, w + 3, h + 3, 3, 'rgba(0,0,0,0.62)');
    const faceCol = light ? '#34302a' : '#1f232b';
    const topHi = light ? 'rgba(255,244,218,0.22)' : 'rgba(255,255,255,0.16)';
    if (typeof ctx.createLinearGradient === 'function') {
      const bg = ctx.createLinearGradient(x, y, x, y + h);
      bg.addColorStop(0.0, light ? '#474138' : '#2d323d');
      bg.addColorStop(0.45, faceCol);
      bg.addColorStop(1.0, '#12151a');
      fillRoundedRect(ctx, x, y, w, h, 2.5, bg);
    } else {
      fillRoundedRect(ctx, x, y, w, h, 2.5, faceCol);
    }
    if (typeof ctx.fillRect === 'function') {
      ctx.fillStyle = topHi;
      ctx.fillRect(x + 2, y + 0.5, Math.max(0, w - 4), 1);
      // Recessed unlit jewel lens
      const lw = Math.min(18, Math.max(10, w * 0.24));
      const lx = x + (w - lw) * 0.5;
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillRect(lx - 1, y + 5, lw + 2, 4);
      ctx.fillStyle = '#1b2028';
      ctx.fillRect(lx, y + 5.5, lw, 3);
    }
    drawSafeText(ctx, label, x + w * 0.5, y + h * 0.65, {
      font: `700 ${fontSize}px ${FONT_UI}`,
      color: '#cfd6e2',
      align: 'center',
      baseline: 'middle',
      maxWidth: w - 8,
    });
  }

  _drawButtonLed(ctx, x, y, w, h, lit, ledCol, label, fontSize = 8.4) {
    if (!lit) return;
    const lw = Math.min(18, Math.max(10, w * 0.24));
    const lx = x + (w - lw) * 0.5;
    const rgb = hexToRgbTuple(ledCol, [73, 245, 224]);
    if (typeof ctx.fillRect === 'function') {
      ctx.fillStyle = rgbaStr(rgb, 0.36);
      ctx.fillRect(lx - 3, y + 3, lw + 6, 8);
      ctx.fillStyle = ledCol;
      ctx.fillRect(lx, y + 5.5, lw, 3);
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      ctx.fillRect(lx + 1.5, y + 6, Math.max(2, lw - 3), 1);
    }
    drawSafeText(ctx, label, x + w * 0.5, y + h * 0.65, {
      font: `700 ${fontSize}px ${FONT_UI}`,
      color: '#f5f9ff',
      align: 'center',
      baseline: 'middle',
      maxWidth: w - 8,
    });
  }

  _blitOrDrawDirect(ctx, presetId, w, h, dpr, cacheKey, drawStaticFn, drawDynamicFn) {
    this._plateIds.add(presetId);
    const t0 = nowMs();
    const entry = (this._cache && typeof this._cache.getOrRender === 'function')
      ? this._cache.getOrRender({ presetId, w, h, dpr, variantKey: cacheKey }, (pctx) => {
        drawStaticFn(pctx);
        return true;
      })
      : null;

    if (entry && this._cache && typeof this._cache.blit === 'function') {
      this.lastCacheHit = Boolean(entry.hit);
      this.lastCacheKey = entry.key || cacheKey;
      const b0 = nowMs();
      this._cache.blit(ctx, entry, BLIT_NO_CLEAR);
      this.lastBlitMs = Math.max(0, nowMs() - b0);
    } else {
      // Canvas-less mock fallback: execute static pass directly onto target ctx
      this.lastCacheHit = false;
      this.lastCacheKey = cacheKey;
      this.lastBlitMs = 0;
      safeSave(ctx);
      if (typeof ctx.clearRect === 'function') ctx.clearRect(0, 0, w, h);
      drawStaticFn(ctx);
      safeRestore(ctx);
    }

    safeSave(ctx);
    if (typeof ctx.translate === 'function') ctx.translate(this._offX, this._offY);
    if (typeof ctx.scale === 'function') ctx.scale(this._scale, this._scale);
    drawDynamicFn(ctx);
    safeRestore(ctx);

    this.lastFrameMs = Math.max(0, nowMs() - t0);
  }

  _renderStrD1011s(ctx, w, h, dpr, t, audio, opts, eff) {
    const refW = 1100;
    const refH = 440;
    const availW = Math.max(240, w - 36);
    const availH = Math.max(160, h - 28);
    const scale = clamp(Math.min(availW / refW, availH / refH, 1.6), 0.15, 2.5, 1);
    const ox = Math.round((w - refW * scale) * 0.5);
    const oy = Math.round((h - refH * scale) * 0.49);
    this._scale = scale;
    this._offX = ox;
    this._offY = oy;

    const { theme, matrixTheme, finish, filamentGlow, meshIntensity, peakHoldSec } = eff;
    const dt = this._resolveDt(ID_STR_D1011S, t, audio, opts);
    this._updateStrSignals(audio, dt, peakHoldSec);

    const vx = 152;
    const vy = 62;
    const vw = 684;
    const vh = 236;
    const rtaX = vx + 20;
    const rtaY = vy + 62;
    const rtaW = 486;
    const rtaH = 128;
    const azY = rtaY + rtaH + 6;
    const infoX = rtaX + rtaW + 18;
    const infoW = vx + vw - infoX - 16;
    const knobCx = 968;
    const knobCy = 180;
    const knobR = 66;
    const btnY = 346;
    const btnH = 46;
    const btnStart = 34;
    const btnGap = 14;
    const btnW = (1032 - btnGap * (STR_BUTTONS.length - 1)) / STR_BUTTONS.length;

    // Populate hit regions (zero alloc)
    this._hitCount = 0;
    this._knobCenter.cx = knobCx;
    this._knobCenter.cy = knobCy;
    this._knobCenter.r = knobR;
    this._addHit(knobCx - knobR - 18, knobCy - knobR - 18, (knobR + 18) * 2, (knobR + 18) * 2, 'volKnob', 0, 'MASTER VOLUME', ID_STR_D1011S);
    for (let i = 0; i < STR_BUTTONS.length; i++) {
      const b = STR_BUTTONS[i];
      this._addHit(btnStart + i * (btnW + btnGap), btnY - 3, btnW, btnH + 6, b.action, b.param, b.label, ID_STR_D1011S);
    }

    const cacheKey = buildVfdPlateCacheKey({
      deckId: ID_STR_D1011S,
      finish: finish.id,
      theme,
      width: w,
      height: h,
      dpr,
      extra: `s${Math.round(scale * 100)}`,
    });

    const titleRaw = extractTrackTitle(audio, opts, 'SONY STR-D1011S PRO-LOGIC');
    const marqueeTitle = windowMarquee(titleRaw, 27, t);
    const sr = clamp(audio?.sampleRate, 8000, 384000, 48000);
    const srLabel = sr >= 95000 ? '96KHZ' : sr >= 88000 ? '88.2K' : sr >= 47000 ? '48KHZ' : '44.1K';
    const sfKey = this._curMasterBypass ? 'off' : this._curSoundfield;
    const sfModeLabel = this._curMasterBypass ? 'BYPASS' : (SOUNDFIELD_NAMES[sfKey] || 'DIRECT');
    const vol = clamp(this._volume, 0, 1, 0.82);
    const attnDb = vol <= 0.001 ? null : 20 * Math.log10(Math.max(0.001, vol));
    const attnText = attnDb === null ? '-INF' : `${Math.abs(attnDb) < 0.05 ? '0.0' : attnDb.toFixed(1)}DB`;
    const priRgb = hexToRgbTuple(theme.primary, [73, 245, 224]);
    const amberRgb = [255, 176, 58];
    const crimson = '#ff3038';
    const showEq = opts?.showEqLine !== undefined ? Boolean(opts.showEqLine) : this._showEqLine;

    this._blitOrDrawDirect(
      ctx,
      ID_STR_D1011S,
      w,
      h,
      dpr,
      cacheKey,
      (pctx) => {
        this._drawStageBackdrop(pctx, w, h, finish, refW, refH, scale, ox, oy);
        safeSave(pctx);
        if (typeof pctx.translate === 'function') pctx.translate(ox, oy);
        if (typeof pctx.scale === 'function') pctx.scale(scale, scale);

        // Anodized chassis faceplate (pure receiver profile, no wood cheeks)
        drawAnodizedChassisPlate(pctx, 0, 0, refW, refH, {
          finish,
          cornerRadius: 5,
          rosewoodCheeks: false,
          sheenAlpha: isLightFinish(finish) ? 0.14 : 0.08,
        });

        // Corner machined hex screws
        for (const [sx, sy] of [[14, 16], [refW - 14, 16], [14, refH - 16], [refW - 14, refH - 16]]) {
          drawSafeCircle(pctx, sx, sy, 3.4, '#101318', finish.bevelLight, 0.7);
        }

        // Header brand wordmark & receiver model typography
        this._drawSonyWordmark(pctx, 30, 36, 20, finish.textColor);
        drawSafeText(pctx, 'DOLBY PRO-LOGIC · S.F.C. · AV CONTROL RECEIVER', 112, 33, {
          font: `700 8.5px ${FONT_MONO}`,
          color: finish.accentText,
          align: 'left',
        });
        drawSafeText(pctx, 'STR-D1011S', refW - 30, 35, {
          font: `800 13px ${FONT_MONO}`,
          color: finish.textColor,
          align: 'right',
        });

        // Horizontal extruded step seam above lower console
        if (typeof pctx.fillRect === 'function') {
          pctx.fillStyle = 'rgba(0,0,0,0.58)';
          pctx.fillRect(20, 314, refW - 40, 2);
          pctx.fillStyle = finish.bevelLight;
          pctx.fillRect(20, 316, refW - 40, 1);
        }

        // Lower button bay recessed plinth
        fillRoundedRect(pctx, 22, 324, refW - 44, 86, 4, 'rgba(6,8,12,0.34)');
        strokeRoundedRect(pctx, 22.5, 324.5, refW - 45, 85, 4, finish.bevelLight, 0.7);
        drawSafeText(pctx, 'DIGITAL SOUND FIELD / PRO-LOGIC PROCESSOR', 34, 337, {
          font: `700 7.5px ${FONT_MONO}`,
          color: finish.textColor,
        });

        // Left power & source selector rail
        fillRoundedRect(pctx, 26, vy, 112, vh, 3.5, 'rgba(6,8,12,0.52)');
        strokeRoundedRect(pctx, 26.5, vy + 0.5, 111, vh - 1, 3.5, finish.bevelLight, 0.6);
        fillRoundedRect(pctx, 40, vy + 14, 84, 24, 2, '#141820');
        if (typeof pctx.fillRect === 'function') {
          pctx.fillStyle = '#38f298';
          pctx.fillRect(48, vy + 24, 6, 4);
        }
        drawSafeText(pctx, 'POWER', 61, vy + 29, {
          font: `700 8px ${FONT_UI}`,
          color: '#dce4f0',
        });
        drawSafeText(pctx, 'INPUT SELECT', 40, vy + 58, {
          font: `700 7px ${FONT_MONO}`,
          color: '#9aa7ba',
        });
        for (let i = 0; i < STR_INPUT_SOURCES.length; i++) {
          const sy = vy + 68 + i * 26;
          const active = i === 0;
          fillRoundedRect(pctx, 40, sy, 84, 19, 1.5, active ? rgbaStr(priRgb, 0.16) : 'rgba(12,15,20,0.72)');
          if (typeof pctx.fillRect === 'function') {
            pctx.fillStyle = active ? theme.primary : '#2b323e';
            pctx.fillRect(45, sy + 7.5, 5, 4);
          }
          drawSafeText(pctx, STR_INPUT_SOURCES[i], 56, sy + 12.5, {
            font: `700 7.5px ${FONT_MONO}`,
            color: active ? '#eafcff' : '#8591a4',
          });
        }

        // Recessed smoked-acrylic VFD cavity + hexagonal anode micro-mesh & tungsten filaments
        drawRecessedSmokedAcrylicWindow(pctx, vx, vy, vw, vh, {
          theme,
          cornerRadius: 4,
          bevelDepth: 5,
        });
        drawVfdAnodeMicroMeshAndFilaments(pctx, vx + 3, vy + 3, vw - 6, vh - 6, {
          theme,
          meshIntensity,
          filamentGlow,
          filamentCount: 3,
        });

        // VFD internal divider lines
        if (typeof pctx.fillRect === 'function') {
          pctx.fillStyle = rgbaStr(priRgb, 0.18);
          pctx.fillRect(vx + 14, vy + 46, vw - 28, 1);
          pctx.fillRect(infoX - 9, vy + 54, 1, vh - 68);
        }

        // Frequency axis labels beneath 16-band spectrum
        const colW = rtaW / STR_RTA_BANDS;
        for (let b = 0; b < STR_RTA_BANDS; b++) {
          drawSafeText(pctx, STR_RTA_LABELS[b], rtaX + b * colW + colW * 0.5, vy + vh - 10, {
            font: `600 6.8px ${FONT_MONO}`,
            color: rgbaStr(priRgb, 0.72),
            align: 'center',
          });
        }

        // Right VFD sub-panel frame: SURROUND L/C/R/S + MASTER ATTN
        drawSafeText(pctx, 'SURROUND CH', infoX + infoW * 0.5, vy + 62, {
          font: `700 7px ${FONT_MONO}`,
          color: rgbaStr(amberRgb, 0.85),
          align: 'center',
        });
        strokeRoundedRect(pctx, infoX + 2, vy + 142, infoW - 4, 48, 2.5, rgbaStr(priRgb, 0.24), 1);
        drawSafeText(pctx, 'MASTER ATTN', infoX + 8, vy + 154, {
          font: `700 6.8px ${FONT_MONO}`,
          color: rgbaStr(priRgb, 0.65),
        });

        // Right volume dial recessed backing shadow ring
        drawSafeCircle(pctx, knobCx, knobCy, knobR + 22, 'rgba(6,8,12,0.22)', finish.bevelLight, 0.6);

        // Static lower DSP pushbuttons
        for (let i = 0; i < STR_BUTTONS.length; i++) {
          const btn = STR_BUTTONS[i];
          const bx = btnStart + i * (btnW + btnGap);
          this._drawButtonStatic(pctx, bx, btnY, btnW, btnH, btn.label, finish, btn.label.length > 10 ? 7.6 : 8.5);
        }

        // Footer silkscreen legend
        drawSafeText(pctx, '110W + 110W · MOTORIZED ATTENUATOR · FUTABA 505NM VFD', 28, refH - 12, {
          font: `600 7px ${FONT_MONO}`,
          color: finish.textColor,
        });
        drawSafeText(pctx, 'PRO-LOGIC DSP CONTROL CENTER', refW - 28, refH - 12, {
          font: `600 7px ${FONT_MONO}`,
          color: finish.accentText,
          align: 'right',
        });

        safeRestore(pctx);
      },
      (dctx) => {
        // Clip live phosphor elements to smoked-acrylic cavity
        safeSave(dctx);
        if (typeof dctx.beginPath === 'function' && typeof dctx.rect === 'function') {
          dctx.beginPath();
          dctx.rect(vx + 2, vy + 2, vw - 4, vh - 4);
          safeClip(dctx);
        }

        // Ambient phosphor glow wash (cached sprite, zero shadowBlur)
        if (this._strEnergy > 0.04 && typeof dctx.drawImage === 'function' && this._cache?.getGlowSprite) {
          const sp = this._cache.getGlowSprite(theme.primary, 32, dpr);
          if (sp && sp.canvas) {
            safeSave(dctx);
            dctx.globalCompositeOperation = 'lighter';
            dctx.globalAlpha = clamp(0.08 + this._strEnergy * 0.16, 0, 0.28, 0.12);
            dctx.drawImage(sp.canvas, rtaX + rtaW * 0.5 - sp.half * 2, rtaY + rtaH * 0.55 - sp.half, sp.size * 2, sp.size);
            safeRestore(dctx);
          }
        }

        // 7x5 Dot-Matrix SMTC/Track readout + status indicators
        drawDotMatrix7x5Text(dctx, marqueeTitle, vx + 16, vy + 15, {
          theme,
          dotSize: 2.0,
          dotGap: 0.75,
          charGap: 2.2,
          maxChars: 27,
          glowAlpha: 0.16,
        });
        drawDotMatrix7x5Text(dctx, srLabel, vx + vw - 16, vy + 13, {
          theme,
          dotSize: 1.15,
          dotGap: 0.45,
          charGap: 1.4,
          align: 'right',
          glowAlpha: 0.12,
        });
        drawDotMatrix7x5Text(dctx, sfModeLabel.slice(0, 15), vx + vw - 16, vy + 29, {
          theme: this._curMasterBypass ? 'crimson-peak' : (sfKey === 'off' ? 'alpine-emerald' : 'es-amber'),
          dotSize: 1.15,
          dotGap: 0.45,
          charGap: 1.4,
          align: 'right',
          glowAlpha: 0.12,
        });

        // 16-band VFD spectrum analyzer + crimson peak-hold matrix (zero shadowBlur)
        drawPhosphorBarMatrix(dctx, rtaX, rtaY, rtaW, rtaH, this._strBars, this._strPeaks, {
          theme: matrixTheme,
          cols: STR_RTA_BANDS,
          rows: 16,
          gapX: 4,
          gapY: 1.8,
          hotTopRows: 3,
          unlitAlpha: 0.12,
          useGlowSprite: true,
          dpr,
        });

        // Optional subtle EQ curve overlay across spectrum
        if (showEq && typeof dctx.beginPath === 'function' && typeof dctx.moveTo === 'function' && typeof dctx.lineTo === 'function') {
          const minL = Math.log10(28);
          const spanL = Math.log10(18000) - minL;
          const eqMid = rtaY + rtaH * 0.56;
          dctx.beginPath();
          for (let i = 0; i <= 32; i++) {
            const u = i / 32;
            const hz = Math.pow(10, minL + u * spanL);
            const db = evalEqGainDb(this._curEqGains, this._curEqFreqs, this._curEqQs, this._curDbfb, this._curDsee, hz);
            const px = rtaX + u * rtaW;
            const py = eqMid - (db / 14) * 28;
            if (i === 0) dctx.moveTo(px, py);
            else dctx.lineTo(px, py);
          }
          dctx.strokeStyle = rgbaStr(amberRgb, 0.72);
          dctx.lineWidth = 1.4;
          if (typeof dctx.stroke === 'function') dctx.stroke();
        }

        // Stereo azimuth16 pan dot strip directly under each spectrum column
        const colW = rtaW / STR_RTA_BANDS;
        if (typeof dctx.fillRect === 'function') {
          dctx.fillStyle = rgbaStr(priRgb, 0.22);
          dctx.fillRect(rtaX, azY + 4, rtaW, 1);
          for (let b = 0; b < STR_RTA_BANDS; b++) {
            const cx = rtaX + b * colW + colW * 0.5;
            const pan = bipolarClamp(this._strAz[b]);
            const pipX = cx + pan * (colW * 0.36);
            dctx.fillStyle = Math.abs(pan) > 0.35 ? '#ffb03a' : theme.primary;
            dctx.fillRect(pipX - 2, azY + 1.5, 4, 6);
          }
        }

        // Warm amber Surround-Channel Frame Indicators (L, C, R, S)
        const surroundOn = !this._curMasterBypass && sfKey !== 'off';
        const bassE = unitClamp(audio?.bass ?? this._strBars[1]);
        const midE = unitClamp(audio?.mid ?? this._strBars[7]);
        const highE = unitClamp(audio?.high ?? this._strBars[13]);
        const chLevels = [
          clamp(this._strEnergy * 0.9 + Math.max(0, -this._strAz[4]) * 0.35, 0, 1, 0),
          clamp((midE * 0.8 + bassE * 0.3) * (surroundOn ? 1.0 : 0.08), 0, 1, 0),
          clamp(this._strEnergy * 0.9 + Math.max(0, this._strAz[4]) * 0.35, 0, 1, 0),
          clamp((highE * 0.55 + this._strEnergy * 0.55) * (surroundOn ? 1.0 : 0.05), 0, 1, 0),
        ];
        const cellW = (infoW - 14) * 0.5;
        const cellH = 26;
        for (let i = 0; i < 4; i++) {
          const cx = infoX + 4 + (i % 2) * (cellW + 6);
          const cy = vy + 72 + Math.floor(i / 2) * (cellH + 6);
          const lv = chLevels[i];
          const lit = i === 0 || i === 2 ? lv > 0.06 : (surroundOn && lv > 0.05);
          fillRoundedRect(dctx, cx, cy, cellW, cellH, 2.5, lit ? rgbaStr(amberRgb, 0.16 + lv * 0.24) : 'rgba(24,18,10,0.48)');
          strokeRoundedRect(dctx, cx, cy, cellW, cellH, 2.5, lit ? '#ffb03a' : 'rgba(255,176,58,0.22)', lit ? 1.4 : 0.8);
          drawSafeText(dctx, STR_SURROUND_TAGS[i], cx + cellW * 0.5, cy + cellH * 0.54, {
            font: `800 11px ${FONT_MONO}`,
            color: lit ? '#ffe09a' : 'rgba(255,176,58,0.34)',
            align: 'center',
            baseline: 'middle',
          });
        }

        // MASTER ATTN readout + DBFB indicator
        drawDotMatrix7x5Text(dctx, attnText, infoX + infoW - 8, vy + 166, {
          theme: vol >= 0.94 ? 'crimson-peak' : theme,
          dotSize: 1.5,
          dotGap: 0.6,
          charGap: 1.7,
          align: 'right',
          glowAlpha: 0.14,
        });
        fillRoundedRect(dctx, infoX + 4, vy + 198, infoW - 8, 22, 2, this._curDbfb ? rgbaStr(amberRgb, 0.22) : 'rgba(18,22,26,0.4)');
        strokeRoundedRect(dctx, infoX + 4, vy + 198, infoW - 8, 22, 2, this._curDbfb ? '#ffb03a' : 'rgba(255,176,58,0.18)', 0.9);
        drawSafeText(dctx, this._curDbfb ? 'DBFB ACTIVE' : 'DBFB STANDBY', infoX + infoW * 0.5, vy + 209.5, {
          font: `700 8px ${FONT_MONO}`,
          color: this._curDbfb ? '#ffcf70' : 'rgba(190,196,204,0.36)',
          align: 'center',
          baseline: 'middle',
        });

        safeRestore(dctx);

        // Motorized red-LED master volume knob
        drawMotorizedVolumeDial(dctx, knobCx, knobCy, knobR, vol, {
          finish,
          theme,
          label: 'MASTER VOLUME',
          activeLedColor: crimson,
        });

        // Subtle additive red-LED halation sprite on dial pip
        if (typeof dctx.drawImage === 'function' && this._cache?.getGlowSprite) {
          const ang = ((135 + vol * 270) * Math.PI) / 180;
          const ledX = knobCx + Math.cos(ang) * knobR * 0.64;
          const ledY = knobCy + Math.sin(ang) * knobR * 0.64;
          const ledSp = this._cache.getGlowSprite(crimson, 12, dpr);
          if (ledSp && ledSp.canvas) {
            safeSave(dctx);
            dctx.globalCompositeOperation = 'lighter';
            dctx.globalAlpha = 0.65;
            dctx.drawImage(ledSp.canvas, ledX - ledSp.half, ledY - ledSp.half, ledSp.size, ledSp.size);
            safeRestore(dctx);
          }
        }

        // Illuminated LED indicators for lower DSP buttons
        for (let i = 0; i < STR_BUTTONS.length; i++) {
          const btn = STR_BUTTONS[i];
          const bx = btnStart + i * (btnW + btnGap);
          let lit = false;
          if (btn.kind === 'sf') {
            if (btn.param === 'off') lit = this._curMasterBypass || this._curSoundfield === 'off';
            else lit = !this._curMasterBypass && this._curSoundfield === btn.param;
          } else if (btn.action === 'dbfb') {
            lit = this._curDbfb;
          }
          this._drawButtonLed(dctx, bx, btnY, btnW, btnH, lit, btn.ledCol, btn.label, btn.label.length > 10 ? 7.6 : 8.5);
        }
      }
    );
  }

  _renderMhc99es(ctx, w, h, dpr, t, audio, opts, eff) {
    const refW = 1120;
    const refH = 568;
    const availW = Math.max(240, w - 36);
    const availH = Math.max(180, h - 28);
    const scale = clamp(Math.min(availW / refW, availH / refH, 1.5), 0.15, 2.5, 1);
    const ox = Math.round((w - refW * scale) * 0.5);
    const oy = Math.round((h - refH * scale) * 0.49);
    this._scale = scale;
    this._offX = ox;
    this._offY = oy;

    const { theme, matrixTheme, finish, filamentGlow, meshIntensity, waterfallDecay, vfdBrightness, azimuthSpan, eqPresence } = eff;
    const dt = this._resolveDt(ID_MHC_99ES, t, audio, opts);
    this._updateMhcSignals(audio, dt, waterfallDecay);

    // Upper chassis: Constant-Q 42-col spectrum + ImageData phosphor waterfall
    const uY = 0;
    const uH = 266;
    const uvx = 46;
    const uvy = 52;
    const uvw = 1028;
    const uvh = 196;
    const specX = 68;
    const specY = 92;
    const specW = 984;
    const specH = 74;
    const wfX = 68;
    const wfY = 172;
    const wfW = 984;
    const wfH = 54;

    // Lower chassis: 16-band stereo azimuth + 5-band parametric EQ + preset row
    const lY = 278;
    const lH = 290;
    const lvx = 46;
    const lvy = 322;
    const lvw = 838;
    const lvh = 158;
    const azX = 66;
    const azY = 344;
    const azW = 406;
    const azH = 114;
    const eqX = 508;
    const eqY = 344;
    const eqW = 356;
    const eqH = 110;
    const knobCx = 990;
    const knobCy = 400;
    const knobR = 54;
    const btnY = 498;
    const btnH = 44;
    const btnGap = 10;

    // Populate hit regions (zero alloc)
    this._hitCount = 0;
    this._eqBay.x = eqX;
    this._eqBay.y = eqY;
    this._eqBay.w = eqW;
    this._eqBay.h = eqH;
    this._knobCenter.cx = knobCx;
    this._knobCenter.cy = knobCy;
    this._knobCenter.r = knobR;
    this._addHit(knobCx - knobR - 16, knobCy - knobR - 16, (knobR + 16) * 2, (knobR + 16) * 2, 'volKnob', 0, 'OUTPUT LEVEL', ID_MHC_99ES);

    const eqBandW = eqW / 5;
    for (let k = 0; k < 5; k++) {
      this._addHit(eqX + k * eqBandW, eqY - 6, eqBandW, eqH + 12, 'eqBandDrag', k, `EQ ${EQ_LABELS[k]}Hz`, ID_MHC_99ES);
    }

    let bxCursor = 46;
    for (let i = 0; i < MHC_BUTTONS.length; i++) {
      const btn = MHC_BUTTONS[i];
      this._addHit(bxCursor, btnY - 3, btn.w, btnH + 6, btn.action, btn.param, btn.label, ID_MHC_99ES);
      bxCursor += btn.w + btnGap;
    }

    const cacheKey = buildVfdPlateCacheKey({
      deckId: ID_MHC_99ES,
      finish: finish.id,
      theme,
      width: w,
      height: h,
      dpr,
      extra: `mhc|s${Math.round(scale * 100)}`,
    });

    const titleRaw = extractTrackTitle(audio, opts, 'SONY MHC-99ES CONSTANT-Q DECK');
    const marqueeTitle = windowMarquee(titleRaw, 34, t);
    const sr = clamp(audio?.sampleRate, 8000, 384000, 48000);
    const srLabel = sr >= 95000 ? '96KHZ' : sr >= 88000 ? '88.2K' : sr >= 47000 ? '48KHZ' : '44.1K';
    const sfKey = this._curMasterBypass ? 'off' : this._curSoundfield;
    const sfLabel = this._curMasterBypass ? 'BYPASS' : (SOUNDFIELD_NAMES[sfKey] || 'DIRECT');
    const vol = clamp(this._volume, 0, 1, 0.82);
    const priRgb = hexToRgbTuple(theme.primary, [124, 226, 255]);
    const peakRgb = hexToRgbTuple(theme.peak, [255, 133, 82]);
    const amberRgb = [255, 176, 58];
    const light = isLightFinish(finish);

    this._blitOrDrawDirect(
      ctx,
      ID_MHC_99ES,
      w,
      h,
      dpr,
      cacheKey,
      (pctx) => {
        this._drawStageBackdrop(pctx, w, h, finish, refW, refH, scale, ox, oy);
        safeSave(pctx);
        if (typeof pctx.translate === 'function') pctx.translate(ox, oy);
        if (typeof pctx.scale === 'function') pctx.scale(scale, scale);

        // Upper & lower bi-component ES micro-stack chassis plates with rosewood side cheeks
        drawAnodizedChassisPlate(pctx, 0, uY, refW, uH, {
          finish,
          cornerRadius: 5,
          rosewoodCheeks: true,
          sheenAlpha: light ? 0.14 : 0.08,
        });
        drawAnodizedChassisPlate(pctx, 0, lY, refW, lH, {
          finish,
          cornerRadius: 5,
          rosewoodCheeks: true,
          sheenAlpha: light ? 0.12 : 0.07,
        });

        // Shadow seam gap between bi-component modules
        if (typeof pctx.fillRect === 'function') {
          pctx.fillStyle = 'rgba(0,0,0,0.82)';
          pctx.fillRect(0, uH, refW, lY - uH);
          pctx.fillStyle = finish.bevelLight;
          pctx.fillRect(28, lY - 1, refW - 56, 1);
        }

        // Upper unit dark-obsidian bezel collar & ES typography
        fillRoundedRect(pctx, uvx - 8, uvy - 6, uvw + 16, uvh + 12, 6, '#14171d');
        strokeRoundedRect(pctx, uvx - 8, uvy - 6, uvw + 16, uvh + 12, 6, finish.bevelDark, 1);

        this._drawSonyWordmark(pctx, 48, 34, 19, finish.textColor);
        fillRoundedRect(pctx, 130, 18, 28, 17, 2, '#c89b42');
        drawSafeText(pctx, 'ES', 144, 27, {
          font: `900 10px ${FONT_UI}`,
          color: '#1b1408',
          align: 'center',
          baseline: 'middle',
        });
        drawSafeText(pctx, 'CONSTANT-Q 42-COLUMN SPECTRUM & WATERFALL ANALYZER', 172, 31, {
          font: `700 8px ${FONT_MONO}`,
          color: finish.accentText,
        });
        drawSafeText(pctx, 'MHC-99ES', refW - 48, 33, {
          font: `800 12.5px ${FONT_MONO}`,
          color: finish.textColor,
          align: 'right',
        });

        // Upper recessed smoked-acrylic VFD cavity + micro-mesh & filaments
        drawRecessedSmokedAcrylicWindow(pctx, uvx, uvy, uvw, uvh, {
          theme,
          cornerRadius: 4,
          bevelDepth: 4,
        });
        drawVfdAnodeMicroMeshAndFilaments(pctx, uvx + 3, uvy + 3, uvw - 6, uvh - 6, {
          theme,
          meshIntensity,
          filamentGlow,
          filamentCount: 3,
        });

        if (typeof pctx.fillRect === 'function') {
          pctx.fillStyle = rgbaStr(priRgb, 0.16);
          pctx.fillRect(uvx + 16, uvy + 34, uvw - 32, 1);
          pctx.fillRect(specX, wfY - 3, specW, 1);
        }

        // Pitch-class octave markers C1..C7 across 42 semitone-pair columns
        for (let oct = 0; oct < CQT_OCTAVE_LABELS.length; oct++) {
          const lx = specX + (oct * 6 + 0.5) * (specW / CQT_COLS);
          drawSafeText(pctx, CQT_OCTAVE_LABELS[oct], lx, uvy + uvh - 8, {
            font: `600 7px ${FONT_MONO}`,
            color: rgbaStr(priRgb, 0.72),
            align: 'center',
          });
        }

        // Lower unit header & obsidian trim frame
        drawSafeText(pctx, 'SPATIAL AZIMUTH PHASE · 5-BAND PARAMETRIC EQ · S.F.C. CONTROL DECK', 48, lY + 28, {
          font: `700 8px ${FONT_MONO}`,
          color: finish.accentText,
        });
        drawSafeText(pctx, 'SEQ-99ES', refW - 48, lY + 28, {
          font: `800 11px ${FONT_MONO}`,
          color: finish.textColor,
          align: 'right',
        });
        fillRoundedRect(pctx, lvx - 8, lvy - 6, lvw + 16, lvh + 12, 6, '#14171d');
        strokeRoundedRect(pctx, lvx - 8, lvy - 6, lvw + 16, lvh + 12, 6, finish.bevelDark, 1);

        // Lower recessed smoked-acrylic VFD cavity
        drawRecessedSmokedAcrylicWindow(pctx, lvx, lvy, lvw, lvh, {
          theme,
          cornerRadius: 4,
          bevelDepth: 4,
        });
        drawVfdAnodeMicroMeshAndFilaments(pctx, lvx + 3, lvy + 3, lvw - 6, lvh - 6, {
          theme,
          meshIntensity: meshIntensity * 0.85,
          filamentGlow: filamentGlow * 0.8,
          filamentCount: 2,
        });

        // Azimuth sub-bay grid & divider
        drawSafeText(pctx, '16-BAND STEREO AZIMUTH & SIDE WIDTH', azX, azY - 6, {
          font: `700 7px ${FONT_MONO}`,
          color: rgbaStr(priRgb, 0.76),
        });
        drawSafeText(pctx, 'L', azX + 2, azY + azH + 10, { font: `700 7px ${FONT_MONO}`, color: rgbaStr(priRgb, 0.65) });
        drawSafeText(pctx, 'C', azX + azW * 0.5, azY + azH + 10, { font: `700 7px ${FONT_MONO}`, color: rgbaStr(amberRgb, 0.82), align: 'center' });
        drawSafeText(pctx, 'R', azX + azW - 2, azY + azH + 10, { font: `700 7px ${FONT_MONO}`, color: rgbaStr(priRgb, 0.65), align: 'right' });
        drawSafeLine(pctx, azX + azW * 0.5, azY, azX + azW * 0.5, azY + azH, rgbaStr(amberRgb, 0.42), 1);

        if (typeof pctx.fillRect === 'function') {
          pctx.fillStyle = rgbaStr(priRgb, 0.18);
          pctx.fillRect(488, lvy + 14, 1, lvh - 28);
        }

        // Parametric 5-band EQ static graticule
        drawSafeText(pctx, '5-BAND PARAMETRIC EQ  (-12 / +12 dB)', eqX, eqY - 6, {
          font: `700 7px ${FONT_MONO}`,
          color: rgbaStr(priRgb, 0.76),
        });
        for (let g = 0; g <= 4; g++) {
          const gy = eqY + (eqH * g) / 4;
          drawSafeLine(pctx, eqX, gy, eqX + eqW, gy, g === 2 ? rgbaStr(priRgb, 0.34) : rgbaStr(priRgb, 0.12), g === 2 ? 1.1 : 0.7);
        }
        for (let k = 0; k < 5; k++) {
          const gx = eqX + (k + 0.5) * eqBandW;
          drawSafeLine(pctx, gx, eqY, gx, eqY + eqH, rgbaStr(priRgb, 0.10), 0.7);
          drawSafeText(pctx, EQ_LABELS[k], gx, eqY + eqH + 11, {
            font: `700 7.2px ${FONT_MONO}`,
            color: rgbaStr(priRgb, 0.74),
            align: 'center',
          });
        }

        // Right output dial well
        drawSafeCircle(pctx, knobCx, knobCy, knobR + 20, 'rgba(6,8,12,0.20)', finish.bevelLight, 0.6);

        // Acoustic preset button bar
        let sbx = 46;
        for (let i = 0; i < MHC_BUTTONS.length; i++) {
          const btn = MHC_BUTTONS[i];
          this._drawButtonStatic(pctx, sbx, btnY, btn.w, btnH, btn.label, finish, btn.label.length > 12 ? 7.6 : 8.3);
          sbx += btn.w + btnGap;
        }

        safeRestore(pctx);
      },
      (dctx) => {
        // Upper VFD live content
        safeSave(dctx);
        if (typeof dctx.beginPath === 'function' && typeof dctx.rect === 'function') {
          dctx.beginPath();
          dctx.rect(uvx + 2, uvy + 2, uvw - 4, uvh - 4);
          safeClip(dctx);
        }

        drawDotMatrix7x5Text(dctx, marqueeTitle, uvx + 18, uvy + 12, {
          theme,
          dotSize: 1.75,
          dotGap: 0.65,
          charGap: 1.9,
          maxChars: 34,
          glowAlpha: 0.15,
        });
        drawDotMatrix7x5Text(dctx, `CQT 42 · ${srLabel}`, uvx + uvw - 180, uvy + 14, {
          theme,
          dotSize: 1.15,
          dotGap: 0.45,
          charGap: 1.4,
          align: 'right',
          glowAlpha: 0.12,
        });
        drawDotMatrix7x5Text(dctx, sfLabel.slice(0, 14), uvx + uvw - 18, uvy + 14, {
          theme: this._curMasterBypass ? 'crimson-peak' : (sfKey === 'off' ? 'alpine-emerald' : 'es-amber'),
          dotSize: 1.15,
          dotGap: 0.45,
          charGap: 1.4,
          align: 'right',
          glowAlpha: 0.12,
        });

        // 42-column Constant-Q VFD spectrum matrix + floating peak-hold
        safeSave(dctx);
        dctx.globalAlpha = clamp(vfdBrightness, 0.35, 1.0, 1.0);
        drawPhosphorBarMatrix(dctx, specX, specY, specW, specH, this._cqtBars42, this._cqtPeaks42, {
          theme: matrixTheme,
          cols: CQT_COLS,
          rows: 14,
          gapX: 2,
          gapY: 1.4,
          hotTopRows: 3,
          unlitAlpha: 0.10,
          useGlowSprite: true,
          dpr,
        });
        safeRestore(dctx);

        // Pre-allocated ImageData phosphor waterfall matrix
        this._drawWaterfall(dctx, wfX, wfY, wfW, wfH, theme, waterfallDecay, vfdBrightness);
        safeRestore(dctx);

        // Lower VFD live content
        safeSave(dctx);
        if (typeof dctx.beginPath === 'function' && typeof dctx.rect === 'function') {
          dctx.beginPath();
          dctx.rect(lvx + 2, lvy + 2, lvw - 4, lvh - 4);
          safeClip(dctx);
        }

        // 16-band stereo spatial-azimuth phase bars + sideRatio16 shimmer
        const centerX = azX + azW * 0.5;
        const halfSpan = azW * 0.46;
        const rowStep = azH / AZ_BANDS;
        const barH = Math.max(3, rowStep - 2.2);
        if (typeof dctx.fillRect === 'function') {
          for (let b = 0; b < AZ_BANDS; b++) {
            const ry = azY + b * rowStep + 1;
            const az = bipolarClamp(this._az16[b] * azimuthSpan);
            const srW = unitClamp(this._sr16[b] * azimuthSpan);
            const shimmerHalf = srW * halfSpan * 0.55;
            const panX = centerX + az * halfSpan * 0.85;

            // Side-ratio width shimmer envelope
            if (shimmerHalf > 1) {
              dctx.fillStyle = rgbaStr(priRgb, 0.16 + srW * 0.24);
              dctx.fillRect(panX - shimmerHalf, ry, shimmerHalf * 2, barH);
            }
            // Directional azimuth displacement bar from phantom center
            const barL = Math.min(centerX, panX);
            const barLen = Math.max(2, Math.abs(panX - centerX));
            dctx.fillStyle = Math.abs(az) > 0.5 ? rgbaStr(peakRgb, 0.85) : rgbaStr(priRgb, 0.82);
            dctx.fillRect(barL, ry + 1, barLen, Math.max(1.5, barH - 2));
            // Crisp phantom marker pip
            dctx.fillStyle = '#fff5e0';
            dctx.fillRect(panX - 1.5, ry, 3, barH);
          }
        }

        // 5-band parametric EQ response curve + interactive band nodes
        if (eqPresence > 0.01) {
          const midY = eqY + eqH * 0.5;
          const pxPerDb = (eqH * 0.45) / 12;
          if (typeof dctx.beginPath === 'function' && typeof dctx.moveTo === 'function' && typeof dctx.lineTo === 'function') {
            const minL = Math.log10(28);
            const spanL = Math.log10(18000) - minL;
            dctx.beginPath();
            for (let i = 0; i <= 48; i++) {
              const u = i / 48;
              const hz = Math.pow(10, minL + u * spanL);
              const db = evalEqGainDb(this._curEqGains, this._curEqFreqs, this._curEqQs, this._curDbfb, this._curDsee, hz);
              const px = eqX + u * eqW;
              const py = clamp(midY - db * pxPerDb, eqY + 2, eqY + eqH - 2, midY);
              if (i === 0) dctx.moveTo(px, py);
              else dctx.lineTo(px, py);
            }
            dctx.strokeStyle = rgbaStr(priRgb, clamp(0.85 * eqPresence, 0, 1, 0.85));
            dctx.lineWidth = 2.0;
            if (typeof dctx.stroke === 'function') dctx.stroke();
          }

          for (let k = 0; k < 5; k++) {
            const gx = eqX + (k + 0.5) * eqBandW;
            const db = clamp(this._curEqGains[k], -12, 12, 0);
            const gy = midY - db * pxPerDb;
            drawSafeLine(dctx, gx, midY, gx, gy, rgbaStr(amberRgb, 0.55), 1.6);
            drawSafeCircle(dctx, gx, gy, 5.2, theme.primary, '#fff6df', 1.1);
            drawSafeText(dctx, `${db > 0 ? '+' : ''}${db.toFixed(0)}`, gx, gy - 8, {
              font: `700 6.8px ${FONT_MONO}`,
              color: '#eaf9ff',
              align: 'center',
            });
          }
        }
        safeRestore(dctx);

        // Motorized output volume knob
        drawMotorizedVolumeDial(dctx, knobCx, knobCy, knobR, vol, {
          finish,
          theme,
          label: 'OUTPUT LEVEL',
          activeLedColor: theme.peak,
        });

        // Illuminated LED pips for 7 acoustic preset buttons
        let lbx = 46;
        for (let i = 0; i < MHC_BUTTONS.length; i++) {
          const btn = MHC_BUTTONS[i];
          let lit = false;
          let col = btn.ledCol;
          if (btn.kind === 'sf') {
            if (btn.param === 'off') lit = this._curMasterBypass || this._curSoundfield === 'off';
            else lit = !this._curMasterBypass && this._curSoundfield === btn.param;
          } else if (btn.action === 'dbfb') {
            lit = this._curDbfb;
          } else if (btn.action === 'toggleCrossfeed') {
            lit = this._curCrossfeedMode !== 'off';
            col = this._curCrossfeedMode === 'nearfield-45' ? '#ffb03a' : '#49f5e0';
          }
          this._drawButtonLed(dctx, lbx, btnY, btn.w, btnH, lit, col, btn.label, btn.label.length > 12 ? 7.6 : 8.3);
          lbx += btn.w + btnGap;
        }
      }
    );
  }

  render(ctx, presetId, w, h, dpr = 1, t = 0, audio = null, opts = null) {
    if (!ctx || this.disposed) return;
    const id = canonicalPresetId(presetId);
    this._lastPresetId = id;

    const safeW = Math.max(4, Math.round(fin(w, 1280)));
    const safeH = Math.max(4, Math.round(fin(h, 720)));
    const safeDpr = clamp(dpr, 0.5, 4, 1);
    const safeT = fin(t, 0);

    this._syncDspFromAudio(audio, opts);
    const eff = this._resolveEffectiveOptions(id, opts);

    if (id === ID_MHC_99ES) {
      this._renderMhc99es(ctx, safeW, safeH, safeDpr, safeT, audio, opts, eff);
    } else {
      this._renderStrD1011s(ctx, safeW, safeH, safeDpr, safeT, audio, opts, eff);
    }
  }
}

// ---------------------------------------------------------------------------
// Shared SDK Hook Renderer & Idempotent Preset Registration
// ---------------------------------------------------------------------------

const _sharedSdkRenderer = new SdkHeritageVfdRenderer();

const PRESET_SPECS = [
  {
    id: ID_STR_D1011S,
    name: 'Sony STR-D1011S',
    tag: 'Dolby Pro-Logic AV Control Receiver',
    category: 'Hardware Decks',
    engine: 'canvas',
    canvasMode: ID_STR_D1011S,
    accent: '#49f5e0',
    stationaryCamera: true,
    opticalOverrides: {
      vfdThemeId: 'futaba-cyan',
      chassisFinish: 'obsidian',
      filamentGlow: 0.72,
      meshIntensity: 0.58,
    },
    macros: [
      { id: 'filament-glow', label: 'Filament Glow', min: 0, max: 1, default: 0.72, step: 0.02, unit: '' },
      { id: 'anode-mesh-depth', label: 'Anode Mesh Depth', min: 0, max: 1, default: 0.58, step: 0.02, unit: '' },
      { id: 'spectrum-peak-hold', label: 'Spectrum Peak Hold', min: 0.1, max: 2.0, default: 0.75, step: 0.05, unit: 's' },
      { id: 'chassis-finish', label: 'Chassis Finish', min: 0, max: 3, default: 0, step: 1, unit: '' },
    ],
    canvasRenderer: (ctx, w, h, dpr, t, audio, opts) => {
      _sharedSdkRenderer.render(ctx, ID_STR_D1011S, w, h, dpr, t, audio, opts);
    },
  },
  {
    id: ID_MHC_99ES,
    name: 'Sony 99ES',
    tag: 'Reference Mini-Component Constant-Q Spectrum & Parametric Deck',
    category: 'Flagship Hi-Fi Decks',
    engine: 'canvas',
    canvasMode: ID_MHC_99ES,
    accent: '#e6b86a',
    stationaryCamera: true,
    opticalOverrides: {
      vfdThemeId: 'sony-ice-blue',
      chassisFinish: 'champagne-gold',
      filamentGlow: 0.62,
      meshIntensity: 0.50,
    },
    macros: [
      { id: 'waterfall-decay', label: 'Waterfall Decay', min: 0.70, max: 0.99, default: 0.92, step: 0.01, unit: '' },
      { id: 'vfd-brightness', label: 'VFD Brightness', min: 0.35, max: 1.50, default: 1.0, step: 0.05, unit: 'x' },
      { id: 'azimuth-span', label: 'Azimuth Span', min: 0.25, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
      { id: 'eq-presence', label: 'EQ Presence', min: 0.0, max: 1.5, default: 1.0, step: 0.05, unit: 'x' },
    ],
    canvasRenderer: (ctx, w, h, dpr, t, audio, opts) => {
      _sharedSdkRenderer.render(ctx, ID_MHC_99ES, w, h, dpr, t, audio, opts);
    },
  },
];

let _registeredPresets = null;

export function registerSdkHeritageVfdPresets() {
  const registered = PRESET_SPECS.map((spec) => defineSonoraPreset(spec));
  if (!_registeredPresets) {
    _registeredPresets = Object.freeze(registered);
  }
  return _registeredPresets;
}

export const SDK_HERITAGE_VFD_PRESETS = registerSdkHeritageVfdPresets();
