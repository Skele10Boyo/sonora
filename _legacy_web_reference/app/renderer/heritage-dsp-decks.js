// Sonora — Heritage Digital DSP & Reference Transport Hardware Deck Suite
// Photorealistic brushed titanium-obsidian & satin champagne faceplates, figured rosewood cheeks,
// recessed smoked-glass VFD cavities with hexagonal anode micro-mesh & glowing tungsten filaments,
// Uint32Array ImageData live vectorscope, and clamped spinning CD-DA optical transport.

import { drawSonyLogo, drawSonyEsBadge, drawBezelDustRim, getSurfacePattern } from './brand-emblems.js';
import { ambientBackdrop } from './ambient-backdrop.js';
import { deckPlateCache, resolveCanvasDpr, ambientVariantKey } from './deck-plate-cache.js';

const FONT_UI = '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const FONT_MONO = '"JetBrains Mono", "SF Mono", "Cascadia Mono", ui-monospace, monospace';
const BLIT_NO_CLEAR = { clear: false };

const VEC_W = 240;
const VEC_H = 144;
const RTA_BANDS = 14;
const RTA_ROWS = 20;
const RTA_FREQS = [32, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000];
const RTA_LABELS = ['32', '63', '100', '160', '250', '400', '630', '1k', '1.6k', '2.5k', '4k', '6.3k', '10k', '16k'];
const EQ_CENTER_FREQS = [60, 230, 910, 3600, 12000];

const SF_PROFILES = {
  off:     { name: 'DIRECT',       rt60: 0.00, preMs: 0,  spread: 0.14, multiCh: false },
  hall:    { name: 'CONCERT HALL', rt60: 2.35, preMs: 34, spread: 0.86, multiCh: true },
  opera:   { name: 'OPERA HOUSE',  rt60: 1.72, preMs: 26, spread: 0.72, multiCh: true },
  church:  { name: 'CHURCH',       rt60: 3.40, preMs: 46, spread: 0.94, multiCh: true },
  jazz:    { name: 'JAZZ CLUB',    rt60: 0.92, preMs: 14, spread: 0.54, multiCh: true },
  stadium: { name: 'STADIUM',      rt60: 3.90, preMs: 62, spread: 1.00, multiCh: true },
  studio:  { name: 'STUDIO',       rt60: 0.64, preMs: 10, spread: 0.42, multiCh: true },
  live:    { name: 'STUDIO',       rt60: 0.88, preMs: 16, spread: 0.56, multiCh: true },
  plate:   { name: 'STUDIO',       rt60: 1.24, preMs: 18, spread: 0.62, multiCh: true },
};

const SDP_BUTTONS = [
  { label: 'HALL',    action: 'setSoundfield',      param: 'hall',    kind: 'sf',  ledCol: '#4cf2dc' },
  { label: 'OPERA',   action: 'setSoundfield',      param: 'opera',   kind: 'sf',  ledCol: '#4cf2dc' },
  { label: 'CHURCH',  action: 'setSoundfield',      param: 'church',  kind: 'sf',  ledCol: '#4cf2dc' },
  { label: 'JAZZ',    action: 'setSoundfield',      param: 'jazz',    kind: 'sf',  ledCol: '#4cf2dc' },
  { label: 'STADIUM', action: 'setSoundfield',      param: 'stadium', kind: 'sf',  ledCol: '#4cf2dc' },
  { label: 'STUDIO',  action: 'setSoundfield',      param: 'studio',  kind: 'sf',  ledCol: '#4cf2dc' },
  { label: 'DIRECT',  action: 'setSoundfield',      param: 'off',     kind: 'sf',  ledCol: '#38f298' },
  { label: 'DBFB',    action: 'dbfb',               param: 0,         kind: 'dsp', ledCol: '#ffb84d' },
  { label: 'AIR HX',  action: 'dsee',               param: 0,         kind: 'dsp', ledCol: '#4cf2dc' },
  { label: 'CAL EQ',  action: 'toggleCalBypass',    param: 0,         kind: 'cal', ledCol: '#ffb84d' },
  { label: 'A/B DRY', action: 'toggleMasterBypass', param: 0,         kind: 'ab',  ledCol: '#ff5738' },
];

const CDP_BUTTONS = [
  { label: '▶ PLAY',    action: 'playPause',          param: 0, key: 'play',  ledCol: '#38f298' },
  { label: '‖ PAUSE',   action: 'playPause',          param: 0, key: 'pause', ledCol: '#ffb84d' },
  { label: '|◀◀ PREV',  action: 'prev',               param: 0, key: 'prev',  ledCol: '#4cf2dc' },
  { label: '▶▶| NEXT',  action: 'next',               param: 0, key: 'next',  ledCol: '#4cf2dc' },
  { label: 'A/B DRY',   action: 'toggleMasterBypass', param: 0, key: 'ab',    ledCol: '#ff5738' },
  { label: 'CAL EQ',    action: 'toggleCalBypass',    param: 0, key: 'cal',   ledCol: '#ffb84d' },
];

const STR_RTA_BANDS = 16;
const STR_RTA_ROWS = 18;
const STR_RTA_FREQS = [32, 50, 80, 125, 200, 315, 500, 800, 1250, 2000, 3150, 5000, 8000, 10000, 12500, 16000];
const STR_RTA_LABELS = ['32', '50', '80', '125', '200', '315', '500', '800', '1.2k', '2k', '3.1k', '5k', '8k', '10k', '12.5k', '16k'];
const STR_INPUT_SOURCES = ['CD', 'DAT', 'TUNER', 'PHONO', 'VIDEO 1', 'TAPE'];

const STR_BUTTONS = [
  { label: 'HALL',     action: 'setSoundfield', param: 'hall',    kind: 'sf',  ledCol: '#5ce1ff' },
  { label: 'JAZZ',     action: 'setSoundfield', param: 'jazz',    kind: 'sf',  ledCol: '#5ce1ff' },
  { label: 'STADIUM',  action: 'setSoundfield', param: 'stadium', kind: 'sf',  ledCol: '#5ce1ff' },
  { label: 'SURROUND', action: 'setSoundfield', param: 'opera',   kind: 'sf',  ledCol: '#5ce1ff' },
  { label: 'DBFB',     action: 'dbfb',          param: 0,         kind: 'dsp', ledCol: '#ffb84d' },
  { label: 'BYPASS',   action: 'setSoundfield', param: 'off',     kind: 'sf',  ledCol: '#38f298' },
];

const STR_UTIL_BUTTONS = [
  { label: 'AIR HX',  action: 'dsee',               param: 0, ledCol: '#5ce1ff' },
  { label: 'CAL EQ',  action: 'toggleCalBypass',    param: 0, ledCol: '#ffb84d' },
  { label: 'A/B DRY', action: 'toggleMasterBypass', param: 0, ledCol: '#ff453a' },
];

const S909_EQ_LABELS = ['60', '230', '910', '3.6k', '12k'];

const S909_BUTTONS = [
  { label: 'HALL',                   action: 'setSoundfield',   param: 'hall',    kind: 'sf',  w: 102, ledCol: '#5ce1ff' },
  { label: 'OPERA',                  action: 'setSoundfield',   param: 'opera',   kind: 'sf',  w: 102, ledCol: '#5ce1ff' },
  { label: 'CHURCH',                 action: 'setSoundfield',   param: 'church',  kind: 'sf',  w: 106, ledCol: '#5ce1ff' },
  { label: 'JAZZ',                   action: 'setSoundfield',   param: 'jazz',    kind: 'sf',  w: 98,  ledCol: '#5ce1ff' },
  { label: 'STADIUM',                action: 'setSoundfield',   param: 'stadium', kind: 'sf',  w: 112, ledCol: '#5ce1ff' },
  { label: 'DBFB',                   action: 'dbfb',            param: 0,         kind: 'dsp', w: 98,  ledCol: '#ffb84d' },
  { label: 'CROSSFEED',              action: 'toggleCrossfeed', param: 0,         kind: 'xf',  w: 126, ledCol: '#4cf2dc' },
  { label: 'SOURCE DIRECT / BYPASS', action: 'setSoundfield',   param: 'off',     kind: 'sf',  w: 200, ledCol: '#38f298' },
];

const SPK_TAGS = ['L', 'C', 'R', 'SL', 'SR', 'LFE'];

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x01020304]).buffer)[0] === 4;
function packRGBA32(r, g, b, a = 255) {
  return IS_LITTLE_ENDIAN
    ? (((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0
    : (((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | (a & 255)) >>> 0;
}

function buildLut(stops) {
  const out = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    if (i === 0) { out[0] = 0; continue; }
    const t = i / 255;
    let s0 = stops[0];
    let s1 = stops[stops.length - 1];
    for (let k = 0; k < stops.length - 1; k++) {
      if (t >= stops[k][0] && t <= stops[k + 1][0]) {
        s0 = stops[k];
        s1 = stops[k + 1];
        break;
      }
    }
    const u = s1[0] > s0[0] ? (t - s0[0]) / (s1[0] - s0[0]) : 0;
    const r = Math.round(s0[1] + (s1[1] - s0[1]) * u);
    const g = Math.round(s0[2] + (s1[2] - s0[2]) * u);
    const b = Math.round(s0[3] + (s1[3] - s0[3]) * u);
    const a = Math.round(s0[4] + (s1[4] - s0[4]) * u);
    out[i] = packRGBA32(r, g, b, a);
  }
  return out;
}

const VEC_LUT = buildLut([
  [0.00, 0,   0,   0,   0],
  [0.06, 12,  92,  112, 130],
  [0.24, 34,  212, 206, 215],
  [0.56, 98,  250, 224, 240],
  [0.80, 255, 198, 92,  250],
  [1.00, 255, 246, 215, 255],
]);

function fin(v, fb = 0) {
  return Number.isFinite(v) ? v : fb;
}

function clamp(v, lo, hi) {
  const n = Number.isFinite(v) ? v : lo;
  return n < lo ? lo : n > hi ? hi : n;
}

function createPixelSurface(w, h) {
  try {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      const img = ctx && typeof ctx.createImageData === 'function' ? ctx.createImageData(w, h) : null;
      const u32 = img ? new Uint32Array(img.data.buffer) : null;
      return { canvas: c, ctx, img, u32 };
    }
    if (typeof OffscreenCanvas !== 'undefined') {
      const c = new OffscreenCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx && typeof ctx.createImageData === 'function' ? ctx.createImageData(w, h) : null;
      const u32 = img ? new Uint32Array(img.data.buffer) : null;
      return { canvas: c, ctx, img, u32 };
    }
  } catch { /* headless fallback */ }
  return null;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
  }
}

function plotVecLine(buf, w, h, x0, y0, x1, y1, val) {
  if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(x1) || !Number.isFinite(y1)) return;
  const ix0 = Math.round(x0);
  const iy0 = Math.round(y0);
  const ix1 = Math.round(x1);
  const iy1 = Math.round(y1);
  const dx = ix1 - ix0;
  const dy = iy1 - iy0;
  const steps = Math.min(240, Math.max(Math.abs(dx), Math.abs(dy)));
  if (steps === 0) {
    if (ix0 >= 0 && ix0 < w && iy0 >= 0 && iy0 < h) {
      const idx = iy0 * w + ix0;
      const nv = buf[idx] + val;
      buf[idx] = nv > 1 ? 1 : nv;
    }
    return;
  }
  const inv = 1 / steps;
  let fx = ix0;
  let fy = iy0;
  const sx = dx * inv;
  const sy = dy * inv;
  for (let s = 0; s <= steps; s++) {
    const px = fx | 0;
    const py = fy | 0;
    if (px >= 0 && px < w && py >= 0 && py < h) {
      const idx = py * w + px;
      const nv = buf[idx] + val;
      buf[idx] = nv > 1 ? 1 : nv;
    }
    fx += sx;
    fy += sy;
  }
}

function truncateText(ctx, str, maxW) {
  if (!str || maxW <= 8) return '';
  if (typeof ctx.measureText !== 'function') return str.slice(0, 36);
  if (ctx.measureText(str).width <= maxW) return str;
  let s = str;
  while (s.length > 3 && ctx.measureText(s + '…').width > maxW) {
    s = s.slice(0, -1);
  }
  return s + '…';
}

function formatTimecode(sec) {
  const s = Math.max(0, Math.floor(fin(sec, 0)));
  const mm = Math.floor(s / 60) % 100;
  const ss = s % 60;
  return `${mm < 10 ? '0' : ''}${mm}:${ss < 10 ? '0' : ''}${ss}`;
}

export class HeritageDspDecks {
  constructor() {
    this.dspState = null;
    this.smtcMeta = null;
    this.showControls = true;
    this.showEqLine = true;
    this.onAction = null;
    this.vfdSubMode = 0;
    this.dimmerIdx = 0;
    this.volume = 0.85;
    this.isLight = false;
    this.themeId = 'dark';

    this._curSoundfield = 'off';
    this._curMasterBypass = false;
    this._curCalBypass = false;
    this._curDbfb = false;
    this._curDsee = false;
    this._curCrossfeedMode = 'off';
    this._curEqGains = [0, 0, 0, 0, 0];
    this._eqDragBay = { x: 0, y: 0, w: 0, h: 0 };
    this._curSfMix = 0.36;
    this._curRoomSize = 0.5;
    this._curEqFreqs = EQ_CENTER_FREQS;
    this._curEqQs = null;
    this._curSpecSmooth = null;

    this._dt = 0.01667;
    this._time = 0;
    this._energy = 0;
    this._discAngle = 0;
    this._playClock = 0;

    // 14-band RTA state
    this._rtaBars = new Float32Array(RTA_BANDS);
    this._rtaPeaks = new Float32Array(RTA_BANDS);
    this._rtaHold = new Float32Array(RTA_BANDS);
    this._rtaLit = new Int16Array(RTA_BANDS);
    this._rtaPk = new Int16Array(RTA_BANDS);

    // STR-D2020 16-band ice-blue VFD spectrum state
    this._strBars = new Float32Array(STR_RTA_BANDS);
    this._strPeaks = new Float32Array(STR_RTA_BANDS);
    this._strHold = new Float32Array(STR_RTA_BANDS);
    this._strLit = new Int16Array(STR_RTA_BANDS);
    this._strPk = new Int16Array(STR_RTA_BANDS);

    // Sony 909ES / SEQ-333ES dual-channel 14-band spectrum state (zero GC per frame)
    this._s909BarsL = new Float32Array(RTA_BANDS);
    this._s909BarsR = new Float32Array(RTA_BANDS);
    this._s909PeaksL = new Float32Array(RTA_BANDS);
    this._s909PeaksR = new Float32Array(RTA_BANDS);
    this._s909HoldL = new Float32Array(RTA_BANDS);
    this._s909HoldR = new Float32Array(RTA_BANDS);
    this._s909LitL = new Int16Array(RTA_BANDS);
    this._s909LitR = new Int16Array(RTA_BANDS);
    this._s909PkL = new Int16Array(RTA_BANDS);
    this._s909PkR = new Int16Array(RTA_BANDS);
    this._s909LvL = 0;
    this._s909LvR = 0;
    this._s909PeakDbL = 0;
    this._s909PeakDbR = 0;

    // CDP-R10 Dual-Mono 40-segment bargraph state
    this._cdpLevelL = 0;
    this._cdpLevelR = 0;
    this._cdpPeakL = 0;
    this._cdpPeakR = 0;
    this._cdpOverL = 0;
    this._cdpOverR = 0;

    // Vectorscope persistence pixel surface (240x144 Uint32Array ImageData)
    this._vecHist = new Float32Array(VEC_W * VEC_H);
    this._vecSurf = null;

    // Coordinate transform & pre-allocated hit regions
    this._scale = 1;
    this._offX = 0;
    this._offY = 0;
    this.hits = Array.from({ length: 32 }, () => ({
      x: 0, y: 0, w: 0, h: 0, action: '', param: 0, label: '',
    }));
    this.hitCount = 0;
    this.hoverIdx = -1;
    this.dragHitIdx = -1;

    this._hintCtx = null;
    this._hintDpr = 0;
    this._plateIds = new Set();
    this._patterns = null;
    this._hexMeshPattern = null;
    this._hexMeshCtx = null;
    this._grads = new Map();
    this._gradW = 0;
    this._gradH = 0;
    this._curVfdBorder = 'rgba(76,242,220,0.28)';
  }

  supportsMode(mode) {
    const m = String(mode || '');
    return (
      m === 'hw-sdp-ep9es' ||
      m === 'hw-sony-sdp-ep9es' ||
      m === 'hw-cdp-r10' ||
      m === 'hw-sony-cdp-r10' ||
      m === 'sony-cdp-r10' ||
      m === 'hw-str-d2020' ||
      m === 'hw-sony-str-d2020' ||
      m === 'sony-str-d2020' ||
      m === 'hw-sony-909es-stack' ||
      m === 'hw-909es-stack' ||
      m === 'sony-909es-stack'
    );
  }

  setDspState(state) {
    this.dspState = state || null;
  }

  setSmtcMeta(meta) {
    this.smtcMeta = meta || null;
  }

  setTheme(isLight, themeId = '') {
    this.isLight = !!isLight;
    this.themeId = themeId || (this.isLight ? 'light' : 'dark');
  }

  setShowControls(on) {
    this.showControls = !!on;
    if (!this.showControls) {
      this.hitCount = 0;
      this.hoverIdx = -1;
      this.dragHitIdx = -1;
    }
  }

  reset() {
    this._rtaBars.fill(0);
    this._rtaPeaks.fill(0);
    this._rtaHold.fill(0);
    this._strBars.fill(0);
    this._strPeaks.fill(0);
    this._strHold.fill(0);
    this._s909BarsL.fill(0);
    this._s909BarsR.fill(0);
    this._s909PeaksL.fill(0);
    this._s909PeaksR.fill(0);
    this._s909HoldL.fill(0);
    this._s909HoldR.fill(0);
    this._s909LitL.fill(0);
    this._s909LitR.fill(0);
    this._s909PkL.fill(0);
    this._s909PkR.fill(0);
    this._s909LvL = 0;
    this._s909LvR = 0;
    this._s909PeakDbL = 0;
    this._s909PeakDbR = 0;
    this._curCrossfeedMode = 'off';
    this._curEqGains.fill(0);
    this._cdpLevelL = 0;
    this._cdpLevelR = 0;
    this._cdpPeakL = 0;
    this._cdpPeakR = 0;
    this._cdpOverL = 0;
    this._cdpOverR = 0;
    this._vecHist.fill(0);
    this._discAngle = 0;
    this._playClock = 0;
    this.hitCount = 0;
    this.hoverIdx = -1;
    this.dragHitIdx = -1;
  }

  releaseCaches() {
    for (const id of this._plateIds) deckPlateCache.invalidate(id);
    this._plateIds.clear();
    this._grads.clear();
    this._gradW = 0;
    this._gradH = 0;
    this._patterns = null;
    this._hexMeshPattern = null;
    this._hexMeshCtx = null;
    this._vecSurf = null;
  }

  /* ---------------- Coordinate Transform & Pointer Hit-Testing ---------------- */
  _toDeckX(px) {
    return (fin(px, 0) - this._offX) / (this._scale || 1);
  }

  _toDeckY(py) {
    return (fin(py, 0) - this._offY) / (this._scale || 1);
  }

  _addHit(x, y, w, h, action, param = 0, label = '') {
    if (!this.showControls || this.hitCount >= this.hits.length) return -1;
    const idx = this.hitCount++;
    const slot = this.hits[idx];
    slot.x = x;
    slot.y = y;
    slot.w = w;
    slot.h = h;
    slot.action = action || '';
    slot.param = param;
    slot.label = label || '';
    return idx;
  }

  _findHit(dx, dy) {
    for (let i = this.hitCount - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (dx >= h.x && dx <= h.x + h.w && dy >= h.y && dy <= h.y + h.h) return i;
    }
    return -1;
  }

  getHitRegionsCss() {
    const out = [];
    const s = this._scale || 1;
    const ox = this._offX || 0;
    const oy = this._offY || 0;
    for (let i = 0; i < this.hitCount; i++) {
      const h = this.hits[i];
      if (!h.action) continue;
      out.push({
        action: h.action,
        param: h.param,
        label: h.label || '',
        cssX: ox + h.x * s,
        cssY: oy + h.y * s,
        cssW: h.w * s,
        cssH: h.h * s,
      });
    }
    return out;
  }

  handlePointerMove(px, py) {
    if (!this.showControls) return false;
    const dx = this._toDeckX(px);
    const dy = this._toDeckY(py);
    if (this.dragHitIdx >= 0 && this.dragHitIdx < this.hitCount) {
      const h = this.hits[this.dragHitIdx];
      if (h.action === 'eqBandDrag') {
        const bay = this._eqDragBay;
        const bayY = bay && bay.h > 4 ? bay.y : h.y;
        const bayH = bay && bay.h > 4 ? bay.h : Math.max(1, h.h);
        const norm = clamp(1 - (dy - bayY) / bayH, 0, 1);
        const db = clamp(Math.round((norm * 24 - 12) * 10) / 10, -12, 12);
        const bandIdx = clamp(Math.round(fin(h.param, 0)), 0, 4);
        this._curEqGains[bandIdx] = db;
        this.onAction?.('setEqBand', { band: bandIdx, db });
        return true;
      }
      const u = clamp(1 - (dy - h.y) / Math.max(1, h.h), 0, 1);
      if (h.action === 'volKnob') {
        this.volume = u;
        this.onAction?.('setVolume', u);
        return true;
      }
      if (h.action === 'sfMixKnob') {
        this._curSfMix = u * 0.85;
        this.onAction?.('setSfMix', u * 0.85);
        return true;
      }
    }
    this.hoverIdx = this._findHit(dx, dy);
    return this.hoverIdx >= 0;
  }

  handlePointerDown(px, py) {
    if (!this.showControls) return false;
    const dx = this._toDeckX(px);
    const dy = this._toDeckY(py);
    const idx = this._findHit(dx, dy);
    if (idx < 0) return false;
    const h = this.hits[idx];
    if (h.action === 'volKnob' || h.action === 'sfMixKnob' || h.action === 'eqBandDrag') {
      this.dragHitIdx = idx;
      this.handlePointerMove(px, py);
      return true;
    }
    if (h.action === 'setSoundfield') {
      this._curSoundfield = String(h.param || 'off');
    } else if (h.action === 'dbfb') {
      this._curDbfb = !this._curDbfb;
    } else if (h.action === 'dsee') {
      this._curDsee = !this._curDsee;
    } else if (h.action === 'toggleCalBypass') {
      this._curCalBypass = !this._curCalBypass;
    } else if (h.action === 'toggleMasterBypass') {
      this._curMasterBypass = !this._curMasterBypass;
    } else if (h.action === 'toggleCrossfeed') {
      this._curCrossfeedMode = this._curCrossfeedMode === 'off'
        ? 'monitors-60'
        : this._curCrossfeedMode === 'monitors-60'
          ? 'nearfield-45'
          : 'off';
    }
    this.onAction?.(h.action, h.param);
    return true;
  }

  handlePointerUp() {
    this.dragHitIdx = -1;
  }

  /* ---------------- Procedural Materials & Gradients ---------------- */
  _lgrad(ctx, key, x0, y0, x1, y1, stops) {
    let g = this._grads.get(key);
    if (!g && typeof ctx.createLinearGradient === 'function') {
      if (this._grads.size > 160) this._grads.clear();
      g = ctx.createLinearGradient(x0, y0, x1, y1);
      for (let i = 0; i < stops.length; i += 2) {
        g.addColorStop(stops[i], stops[i + 1]);
      }
      this._grads.set(key, g);
    }
    return g || stops[1];
  }

  _cgrad(ctx, key, cx, cy, startAng, stops) {
    if (typeof ctx.createConicGradient !== 'function') return null;
    let g = this._grads.get(key);
    if (!g) {
      if (this._grads.size > 160) this._grads.clear();
      g = ctx.createConicGradient(startAng, cx, cy);
      for (let i = 0; i < stops.length; i += 2) {
        g.addColorStop(stops[i], stops[i + 1]);
      }
      this._grads.set(key, g);
    }
    return g;
  }

  _ensureMaterials(ctx) {
    if (this._patterns) return this._patterns;
    const makeBrushed = (baseR, baseG, baseB, variance, streakAlpha) => {
      if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
      try {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 64;
        const g = c.getContext('2d');
        if (!g || typeof g.createImageData !== 'function') return null;
        const img = g.createImageData(256, 64);
        const d = img.data;
        let seed = 4271 + baseR * 17;
        const rand = () => {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return (seed & 0xffff) / 65535;
        };
        for (let y = 0; y < 64; y++) {
          const rowBias = (rand() - 0.5) * variance;
          let streak = 0;
          for (let x = 0; x < 256; x++) {
            streak = streak * 0.87 + (rand() - 0.5) * variance * 0.85;
            const v = rowBias + streak;
            const idx = (y * 256 + x) * 4;
            d[idx] = clamp(Math.round(baseR + v), 0, 255);
            d[idx + 1] = clamp(Math.round(baseG + v), 0, 255);
            d[idx + 2] = clamp(Math.round(baseB + v * 1.06), 0, 255);
            d[idx + 3] = 255;
          }
        }
        g.putImageData(img, 0, 0);
        for (let i = 0; i < 64; i++) {
          const yy = rand() * 64;
          const xx = rand() * 256;
          const len = 34 + rand() * 140;
          const a = streakAlpha * (0.28 + rand() * 0.72);
          g.fillStyle = i % 3 === 0 ? `rgba(0,0,0,${(a * 0.48).toFixed(4)})` : `rgba(255,255,255,${a.toFixed(4)})`;
          g.fillRect(xx, yy, len, 0.45 + rand() * 0.45);
          if (xx + len > 256) g.fillRect(xx - 256, yy, len, 0.45 + rand() * 0.45);
        }
        return typeof ctx.createPattern === 'function' ? ctx.createPattern(c, 'repeat') : null;
      } catch {
        return null;
      }
    };

    const makeRosewood = () => {
      if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
      try {
        const c = document.createElement('canvas');
        c.width = 64;
        c.height = 256;
        const g = c.getContext('2d');
        if (!g || typeof g.createImageData !== 'function') return null;
        const img = g.createImageData(64, 256);
        const d = img.data;
        let seed = 88412;
        const rand = () => {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return (seed & 0xffff) / 65535;
        };
        for (let y = 0; y < 256; y++) {
          for (let x = 0; x < 64; x++) {
            const u = x / 64;
            const v = y / 256;
            const cathedral = Math.sin((u * 3.4 + Math.sin(v * Math.PI * 2) * 0.28) * Math.PI * 2);
            const fine = Math.sin((u * 13.0 + v * 3.0) * Math.PI * 2);
            const pore = rand() > 0.94 ? -14 : (rand() - 0.5) * 4;
            const ridge = cathedral * 0.6 + fine * 0.4;
            const idx = (y * 64 + x) * 4;
            d[idx] = clamp(Math.round(52 + ridge * 24 + pore), 12, 118);
            d[idx + 1] = clamp(Math.round(22 + ridge * 10 + pore * 0.5), 5, 52);
            d[idx + 2] = clamp(Math.round(13 + ridge * 6 + pore * 0.3), 3, 30);
            d[idx + 3] = 255;
          }
        }
        g.putImageData(img, 0, 0);
        return typeof ctx.createPattern === 'function' ? ctx.createPattern(c, 'repeat') : null;
      } catch {
        return null;
      }
    };

    this._patterns = {
      titanium: makeBrushed(29, 32, 39, 7.5, 0.022),
      obsidian: makeBrushed(21, 23, 29, 6.8, 0.019),
      champagne: makeBrushed(208, 192, 162, 8.8, 0.052),
      rosewood: makeRosewood(),
    };
    return this._patterns;
  }

  _getHexMeshPattern(ctx) {
    if (this._hexMeshPattern && this._hexMeshCtx === ctx) return this._hexMeshPattern;
    this._hexMeshCtx = ctx;
    try {
      if (typeof document !== 'undefined' && typeof document.createElement === 'function' && typeof ctx.createPattern === 'function') {
        const c = document.createElement('canvas');
        c.width = 12;
        c.height = 10;
        const g = c.getContext('2d');
        if (g) {
          g.strokeStyle = 'rgba(198, 224, 240, 0.105)';
          g.lineWidth = 0.72;
          g.beginPath();
          g.moveTo(0, 5);
          g.lineTo(2, 1.5);
          g.lineTo(6, 1.5);
          g.lineTo(8, 5);
          g.lineTo(6, 8.5);
          g.lineTo(2, 8.5);
          g.lineTo(0, 5);
          g.moveTo(8, 5);
          g.lineTo(12, 5);
          g.stroke();
          this._hexMeshPattern = ctx.createPattern(c, 'repeat');
          return this._hexMeshPattern;
        }
      }
    } catch { /* headless fallback */ }
    this._hexMeshPattern = null;
    return null;
  }

  _resolveDpr(ctx, w, h) {
    if (this._hintCtx === ctx && this._hintDpr > 0 && ctx.canvas) {
      if (ctx.canvas.width === Math.floor(w * this._hintDpr) && ctx.canvas.height === Math.floor(h * this._hintDpr)) {
        return this._hintDpr;
      }
    }
    return resolveCanvasDpr(ctx);
  }

  _drawStageBackdrop(g, w, h, refW, refH, stage, hasWood, ambOn) {
    const { scale, ox, oy } = stage;
    if (ambOn) {
      const shX = ox + (hasWood && this.showControls ? -26 * scale : 0);
      const shW = (hasWood && this.showControls ? refW + 52 : refW) * scale;
      const shY = oy + refH * scale;
      g.save();
      g.fillStyle = 'rgba(0, 0, 0, 0.34)';
      drawRoundedRect(g, shX - 10 * scale, oy + 10 * scale, shW + 20 * scale, refH * scale + 14 * scale, 10 * scale);
      g.fill();
      g.fillStyle = 'rgba(0, 0, 0, 0.50)';
      drawRoundedRect(g, shX - 4 * scale, oy + 4 * scale, shW + 8 * scale, refH * scale + 6 * scale, 6 * scale);
      g.fill();
      if (typeof g.createLinearGradient === 'function') {
        const plinthG = g.createLinearGradient(shX - 40, shY + 6 * scale, shX + shW + 40, shY + 6 * scale);
        plinthG.addColorStop(0, 'rgba(255,255,255,0)');
        plinthG.addColorStop(0.25, 'rgba(255,255,255,0.11)');
        plinthG.addColorStop(0.75, 'rgba(255,255,255,0.11)');
        plinthG.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = plinthG;
        g.fillRect(shX - 40, shY + 6 * scale, shW + 80, 1.2);
      }
      g.restore();
      return;
    }

    if (typeof g.createLinearGradient === 'function') {
      const wallG = g.createLinearGradient(0, 0, 0, h);
      wallG.addColorStop(0, '#171411');
      wallG.addColorStop(0.58, '#0d0b09');
      wallG.addColorStop(1, '#060504');
      g.fillStyle = wallG;
    } else {
      g.fillStyle = '#0d0b09';
    }
    g.fillRect(0, 0, w, h);

    const shelfY = Math.round(oy + (refH + 6) * scale);
    for (let x = 0; x < w; x += 28) {
      g.fillStyle = 'rgba(0, 0, 0, 0.34)';
      g.fillRect(x, 0, 8, shelfY);
      g.fillStyle = 'rgba(255, 224, 186, 0.022)';
      g.fillRect(x + 8, 0, 1.4, shelfY);
    }

    if (typeof g.createRadialGradient === 'function') {
      const spot = g.createRadialGradient(w * 0.5, 0, 12, w * 0.5, h * 0.22, Math.max(w, h) * 0.62);
      spot.addColorStop(0, 'rgba(245, 204, 152, 0.14)');
      spot.addColorStop(0.45, 'rgba(186, 148, 108, 0.045)');
      spot.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = spot;
      g.fillRect(0, 0, w, shelfY);
    }

    if (shelfY < h) {
      if (typeof g.createLinearGradient === 'function') {
        const deskG = g.createLinearGradient(0, shelfY, 0, h);
        deskG.addColorStop(0, '#1c1713');
        deskG.addColorStop(0.08, '#110e0b');
        deskG.addColorStop(1, '#050403');
        g.fillStyle = deskG;
      } else {
        g.fillStyle = '#110e0b';
      }
      g.fillRect(0, shelfY, w, h - shelfY);
      g.fillStyle = 'rgba(245, 215, 178, 0.12)';
      g.fillRect(0, shelfY, w, 1.2);
    }

    const shX = ox + (hasWood && this.showControls ? -24 * scale : 0);
    const shW = (hasWood && this.showControls ? refW + 48 : refW) * scale;
    g.fillStyle = 'rgba(0, 0, 0, 0.68)';
    drawRoundedRect(g, shX - 6 * scale, oy + 8 * scale, shW + 12 * scale, refH * scale + 10 * scale, 8 * scale);
    g.fill();
  }

  _renderWithPlate(ctx, w, h, presetId, refW, refH, hasWood, variantKey, drawStaticFn, drawDynamicFn) {
    if (!this._plateIds.has(presetId)) this._plateIds.add(presetId);
    const ambOn = !!ambientBackdrop?.enabled;
    if (ambOn && typeof ambientBackdrop.render === 'function') {
      ambientBackdrop.render(ctx, w, h, this._energy || 0, this._dt);
    } else if (typeof ambientBackdrop?._advanceState === 'function') {
      ambientBackdrop._advanceState(this._energy || 0, this._dt);
    }
    const dpr = this._resolveDpr(ctx, w, h);
    const fullKey = `${ambOn ? ambientVariantKey(ambientBackdrop) : 'amb0'}|ctrl:${this.showControls ? 1 : 0}|dim:${this.dimmerIdx}|eq:${this.showEqLine ? 1 : 0}|${variantKey}`;
    const startHits = this.hitCount;

    const computeStage = () => {
      const totalRefW = hasWood && this.showControls ? refW + 52 : refW;
      const availW = Math.max(240, w - 40);
      const availH = Math.max(160, h - 32);
      const scale = clamp(Math.min(availW / totalRefW, availH / (refH + 16), 1.58), 0.15, 2.5);
      const ox = Math.round((w - refW * scale) * 0.5);
      const oy = Math.round((h - refH * scale) * 0.49);
      return { scale, ox, oy };
    };

    const entry = deckPlateCache.getOrRender({ presetId, w, h, dpr, variantKey: fullKey }, (pctx) => {
      const stage = computeStage();
      this._scale = stage.scale;
      this._offX = stage.ox;
      this._offY = stage.oy;
      this._drawStageBackdrop(pctx, w, h, refW, refH, stage, hasWood, ambOn);
      pctx.save();
      pctx.translate(stage.ox, stage.oy);
      pctx.scale(stage.scale, stage.scale);
      const extra = drawStaticFn(pctx, 0, 0, refW, refH) || null;
      pctx.restore();
      const hits = [];
      for (let i = startHits; i < this.hitCount; i++) {
        hits.push({ ...this.hits[i] });
      }
      return { ...stage, extra, hits };
    });

    let L;
    if (entry) {
      L = entry.meta;
      this._scale = L.scale;
      this._offX = L.ox;
      this._offY = L.oy;
      if (entry.hit && L.hits) {
        for (let i = 0; i < L.hits.length && this.hitCount < this.hits.length; i++) {
          Object.assign(this.hits[this.hitCount++], L.hits[i]);
        }
      }
      deckPlateCache.blit(ctx, entry, BLIT_NO_CLEAR);
    } else {
      const stage = computeStage();
      this._scale = stage.scale;
      this._offX = stage.ox;
      this._offY = stage.oy;
      this._drawStageBackdrop(ctx, w, h, refW, refH, stage, hasWood, ambOn);
      ctx.save();
      ctx.translate(stage.ox, stage.oy);
      ctx.scale(stage.scale, stage.scale);
      const extra = drawStaticFn(ctx, 0, 0, refW, refH) || null;
      ctx.restore();
      L = { ...stage, extra, hits: null };
    }

    const effDpr = clamp(Math.round(dpr * (L.scale || 1) * 4) / 4, 1, 4);
    ctx.save();
    ctx.translate(L.ox, L.oy);
    ctx.scale(L.scale, L.scale);
    drawDynamicFn(ctx, 0, 0, refW, refH, L.extra, effDpr);

    // Subtle dimmer filter on VFD luminance without obscuring anodized metal
    if (this.showControls && this.hoverIdx >= 0 && this.hoverIdx < this.hitCount) {
      const hh = this.hits[this.hoverIdx];
      ctx.strokeStyle = 'rgba(255, 224, 150, 0.62)';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.lineWidth = 1.2;
      drawRoundedRect(ctx, hh.x, hh.y, hh.w, hh.h, 2.5);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawChassisWithCheeks(ctx, rx, ry, rw, rh, finish = 'titanium', hasWood = true) {
    const mats = this._ensureMaterials(ctx);
    // Isolation feet
    if (this.showControls) {
      for (const fx of [rx + 58, rx + rw - 136]) {
        ctx.fillStyle = '#050608';
        ctx.fillRect(fx, ry + rh, 78, 6);
        ctx.fillStyle = finish === 'champagne' ? '#a8946e' : '#323744';
        ctx.fillRect(fx + 6, ry + rh + 4, 66, 2);
      }
    }

    ctx.fillStyle = '#06070a';
    const shX = hasWood && this.showControls ? rx - 24 : rx;
    const shW = hasWood && this.showControls ? rw + 48 : rw;
    drawRoundedRect(ctx, shX, ry, shW, rh, 3);
    ctx.fill();

    // Figured rosewood/walnut ES side cheeks
    if (hasWood && this.showControls) {
      const cw = 24;
      const wy = ry - 2;
      const wh = rh + 4;
      for (let side = 0; side < 2; side++) {
        const sx = side === 0 ? rx - cw : rx + rw;
        ctx.save();
        drawRoundedRect(ctx, sx, wy, cw, wh, 2);
        ctx.clip();
        ctx.fillStyle = mats.rosewood || '#3a1a0f';
        ctx.fillRect(sx, wy, cw, wh);
        const sheenStops = side === 0
          ? [0, 'rgba(0,0,0,0.48)', 0.18, 'rgba(255,230,205,0.16)', 0.55, 'rgba(90,32,14,0.08)', 0.88, 'rgba(0,0,0,0.44)', 1, 'rgba(0,0,0,0.80)']
          : [0, 'rgba(0,0,0,0.80)', 0.12, 'rgba(0,0,0,0.44)', 0.45, 'rgba(90,32,14,0.08)', 0.82, 'rgba(255,230,205,0.16)', 1, 'rgba(0,0,0,0.48)'];
        ctx.fillStyle = this._lgrad(ctx, `hwood:${side}:${sx}`, sx, wy, sx + cw, wy, sheenStops);
        ctx.fillRect(sx, wy, cw, wh);
        ctx.fillStyle = 'rgba(255, 224, 190, 0.22)';
        ctx.fillRect(sx, wy, cw, 1.2);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
        ctx.fillRect(sx, wy + wh - 1.5, cw, 1.5);
        ctx.restore();

        const seamX = side === 0 ? rx - 2.5 : rx + rw;
        ctx.fillStyle = '#030405';
        ctx.fillRect(seamX, ry, 2.5, rh);
      }
    }

    // Extruded brushed metal faceplate
    ctx.save();
    drawRoundedRect(ctx, rx, ry, rw, rh, 3);
    ctx.clip();
    const baseFill = finish === 'champagne' ? (mats.champagne || '#cbbfa4') : finish === 'obsidian' ? (mats.obsidian || '#15171d') : (mats.titanium || '#1e2128');
    ctx.fillStyle = baseFill;
    ctx.fillRect(rx, ry, rw, rh);

    const vShade = this._lgrad(ctx, `hface:${finish}:${ry}:${rh}`, rx, ry, rx, ry + rh, [
      0, 'rgba(255,255,255,0.075)', 0.15, 'rgba(255,255,255,0.015)', 0.72, 'rgba(0,0,0,0.18)', 1, 'rgba(0,0,0,0.44)',
    ]);
    ctx.fillStyle = vShade;
    ctx.fillRect(rx, ry, rw, rh);

    // Top diamond-cut champagne-titanium highlight lip
    ctx.fillStyle = 'rgba(240, 222, 186, 0.28)';
    ctx.fillRect(rx, ry, rw, 1.4);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
    ctx.fillRect(rx, ry + rh - 2, rw, 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(rx, ry, 1, rh);
    ctx.fillRect(rx + rw - 1, ry, 1, rh);
    ctx.restore();
  }

  _drawHeader(ctx, rx, ry, rw, badgeTxt, descTxt, modelTxt, lightBridge = false) {
    let bx = rx + 26;
    const by = ry + 15;
    ctx.save();
    const sonyW = drawSonyLogo(ctx, bx, by + 13.5, 13.5, { finish: lightBridge ? 'obsidian' : 'chrome' }) || 77;
    bx += Math.ceil(sonyW) + 10;
    const esW = drawSonyEsBadge(ctx, bx, by + 0.5, 15, { finish: lightBridge ? 'silver' : 'gold' }) || 34;
    bx += Math.ceil(esW) + 10;

    ctx.font = `700 8.5px ${FONT_UI}`;
    const bw = Math.ceil((typeof ctx.measureText === 'function' ? ctx.measureText(badgeTxt).width : badgeTxt.length * 5.6)) + 16;
    ctx.fillStyle = 'rgba(10, 12, 16, 0.80)';
    drawRoundedRect(ctx, bx, by, bw, 17, 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(226, 190, 118, 0.48)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, 16);
    ctx.fillStyle = '#e6c884';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeTxt, bx + bw * 0.5, by + 9);

    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'right';
    ctx.font = `700 12px ${FONT_MONO}`;
    ctx.fillStyle = '#e8edf6';
    ctx.fillText(modelTxt, rx + rw - 26, ry + 28.5);

    const modelW = typeof ctx.measureText === 'function' ? ctx.measureText(modelTxt).width : modelTxt.length * 8;
    ctx.font = `600 9.5px ${FONT_UI}`;
    ctx.fillStyle = '#a0a9b8';
    const descRight = rx + rw - 26 - modelW - 18;
    const availW = descRight - (bx + bw + 14);
    if (availW > 52) {
      ctx.fillText(truncateText(ctx, descTxt, availW), descRight, ry + 28);
    }

    ctx.fillStyle = 'rgba(220, 186, 116, 0.28)';
    ctx.fillRect(rx + 26, ry + 41, rw - 52, 1);
    ctx.restore();
  }

  _drawVFDWindowStatic(ctx, vx, vy, vw, vh, borderCol = 'rgba(76,242,220,0.28)', bgCol = '#030608') {
    const x = Math.round(vx);
    const y = Math.round(vy);
    const w = Math.round(vw);
    const h = Math.round(vh);
    const bev = 5;

    ctx.fillStyle = '#050609';
    ctx.beginPath();
    ctx.moveTo(x - bev, y - bev); ctx.lineTo(x + w + bev, y - bev);
    ctx.lineTo(x + w, y); ctx.lineTo(x, y); ctx.closePath(); ctx.fill();

    ctx.fillStyle = '#0b0d12';
    ctx.beginPath();
    ctx.moveTo(x - bev, y - bev); ctx.lineTo(x, y);
    ctx.lineTo(x, y + h); ctx.lineTo(x - bev, y + h + bev); ctx.closePath(); ctx.fill();

    ctx.fillStyle = '#151a22';
    ctx.beginPath();
    ctx.moveTo(x + w, y); ctx.lineTo(x + w + bev, y - bev);
    ctx.lineTo(x + w + bev, y + h + bev); ctx.lineTo(x + w, y + h); ctx.closePath(); ctx.fill();

    ctx.fillStyle = '#2d3342';
    ctx.beginPath();
    ctx.moveTo(x, y + h); ctx.lineTo(x + w, y + h);
    ctx.lineTo(x + w + bev, y + h + bev); ctx.lineTo(x - bev, y + h + bev); ctx.closePath(); ctx.fill();

    // Recessed smoked-glass cavity
    ctx.fillStyle = bgCol;
    ctx.fillRect(x, y, w, h);

    // Depth shadows from top & side bevels
    ctx.fillStyle = this._lgrad(ctx, `hvfdT:${y}`, x, y, x, y + 16, [0, 'rgba(0,0,0,0.84)', 1, 'rgba(0,0,0,0)']);
    ctx.fillRect(x, y, w, 16);
    ctx.fillStyle = this._lgrad(ctx, `hvfdL:${x}`, x, y, x + 10, y, [0, 'rgba(0,0,0,0.50)', 1, 'rgba(0,0,0,0)']);
    ctx.fillRect(x, y, 10, h);
    ctx.fillStyle = this._lgrad(ctx, `hvfdR:${x}:${w}`, x + w, y, x + w - 10, y, [0, 'rgba(0,0,0,0.50)', 1, 'rgba(0,0,0,0)']);
    ctx.fillRect(x + w - 10, y, 10, h);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 2, y + 2, w - 4, h - 4);
    ctx.clip();

    // Stage 1 baked hexagonal anode micro-mesh
    const hexPat = this._getHexMeshPattern(ctx);
    if (hexPat) {
      ctx.fillStyle = hexPat;
      ctx.fillRect(x, y, w, h);
    }

    // Authentic horizontal glowing orange-red tungsten cathode filament wires + end posts
    for (let fy = y + 14; fy < y + h - 8; fy += 18) {
      ctx.fillStyle = 'rgba(255, 92, 38, 0.22)';
      ctx.fillRect(x + 4, fy, w - 8, 0.85);
      ctx.fillStyle = 'rgba(255, 92, 38, 0.32)';
      ctx.fillRect(x + 3, fy - 0.7, 5, 2.2);
      ctx.fillRect(x + w - 8, fy - 0.7, 5, 2.2);
    }
    this._curVfdBorder = borderCol;
  }

  _finishVFDGlass(ctx, vx, vy, vw, vh) {
    const x = Math.round(vx);
    const y = Math.round(vy);
    const w = Math.round(vw);
    const h = Math.round(vh);
    ctx.restore(); // end inner cavity clip

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.fillStyle = this._lgrad(ctx, `hglare:${x}:${y}:${h}`, x, y, x + w * 0.56, y + h * 0.84, [
      0, 'rgba(255,255,255,0.055)',
      0.26, 'rgba(255,255,255,0.018)',
      0.62, 'rgba(255,255,255,0.005)',
      1, 'rgba(255,255,255,0)',
    ]);
    ctx.fillRect(x, y, w, h);
    const dust = getSurfacePattern(ctx, 'glass-dust');
    if (dust) {
      ctx.globalAlpha = 0.24;
      ctx.fillStyle = dust;
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1;
    }
    drawBezelDustRim(ctx, x, y, w, h, 0.24);
    ctx.fillStyle = 'rgba(255, 240, 220, 0.05)';
    ctx.fillRect(x + 2, y + h - 2, w - 4, 1.5);
    ctx.restore();

    ctx.strokeStyle = this._curVfdBorder || 'rgba(76,242,220,0.28)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }

  _drawKnobStatic(ctx, cx, cy, r, label, action, param = 0) {
    const ix = Math.round(cx);
    const iy = Math.round(cy);
    const ir = Math.round(r);
    if (action) {
      this._addHit(ix - ir - 8, iy - ir - 8, (ir + 8) * 2, (ir + 8) * 2, action, param, label);
    }
    const tickCount = 17;
    const startA = -1.25 * Math.PI;
    const spanA = 1.5 * Math.PI;
    ctx.save();
    ctx.strokeStyle = 'rgba(222, 228, 240, 0.50)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let t = 0; t < tickCount; t += 4) {
      const a = startA + (t / (tickCount - 1)) * spanA;
      ctx.moveTo(ix + Math.cos(a) * (ir + 4), iy + Math.sin(a) * (ir + 4));
      ctx.lineTo(ix + Math.cos(a) * (ir + 8.5), iy + Math.sin(a) * (ir + 8.5));
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(222, 228, 240, 0.22)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (let t = 0; t < tickCount; t++) {
      if ((t & 3) === 0) continue;
      const a = startA + (t / (tickCount - 1)) * spanA;
      ctx.moveTo(ix + Math.cos(a) * (ir + 4), iy + Math.sin(a) * (ir + 4));
      ctx.lineTo(ix + Math.cos(a) * (ir + 6.2), iy + Math.sin(a) * (ir + 6.2));
    }
    ctx.stroke();

    // Drop shadow & recessed ring
    ctx.fillStyle = 'rgba(0,0,0,0.62)';
    ctx.beginPath(); ctx.arc(ix + 2.5, iy + 4.5, ir + 2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#06070a';
    ctx.beginPath(); ctx.arc(ix, iy, ir + 1.5, 0, Math.PI * 2); ctx.fill();

    // Knurled skirt
    ctx.fillStyle = '#12151c';
    ctx.beginPath(); ctx.arc(ix, iy, ir, 0, Math.PI * 2); ctx.fill();
    const flutes = Math.max(24, Math.round(ir * 1.1));
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let f = 0; f < flutes; f++) {
      const fa = (f / flutes) * Math.PI * 2;
      if (Math.cos(fa + 0.8) >= 0) {
        ctx.moveTo(ix + Math.cos(fa) * (ir - 2.6), iy + Math.sin(fa) * (ir - 2.6));
        ctx.lineTo(ix + Math.cos(fa) * (ir - 0.3), iy + Math.sin(fa) * (ir - 0.3));
      }
    }
    ctx.stroke();

    // Spun-metal lathe face
    const faceR = Math.max(6, ir - 3.2);
    const conic = this._cgrad(ctx, `hkcon:${ix}:${iy}`, ix, iy, -0.65, [
      0, '#2a2f3a', 0.16, '#444b5c', 0.33, '#171b22', 0.5, '#292e39',
      0.66, '#42495a', 0.84, '#161920', 1, '#2a2f3a',
    ]);
    ctx.fillStyle = conic || this._lgrad(ctx, `hklin:${ix}:${iy}:${ir}`, ix - faceR, iy - faceR, ix + faceR, iy + faceR, [
      0, '#444b5c', 0.5, '#262b35', 1, '#12151b',
    ]);
    ctx.beginPath(); ctx.arc(ix, iy, faceR, 0, Math.PI * 2); ctx.fill();

    // Lathe rings
    ctx.strokeStyle = 'rgba(255,255,255,0.065)';
    ctx.lineWidth = 0.7;
    for (const frac of [0.40, 0.65, 0.84]) {
      ctx.beginPath(); ctx.arc(ix, iy, faceR * frac, 0, Math.PI * 2); ctx.stroke();
    }

    // Gold ES chamfer trim ring
    ctx.strokeStyle = 'rgba(222, 186, 114, 0.36)';
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.arc(ix, iy, faceR + 0.4, 0, Math.PI * 2); ctx.stroke();

    ctx.font = `700 8px ${FONT_UI}`;
    ctx.fillStyle = '#aeb6c6';
    ctx.textAlign = 'center';
    ctx.fillText(label, ix, iy + ir + 20);
    ctx.restore();
  }

  _drawKnobIndicator(ctx, cx, cy, r, normVal, accent = '#ffb84d') {
    const u = clamp(normVal, 0, 1);
    const a = -1.25 * Math.PI + u * 1.5 * Math.PI;
    const faceR = Math.max(6, Math.round(r) - 3.2);
    const px = Math.round(cx) + Math.cos(a) * (faceR * 0.68);
    const py = Math.round(cy) + Math.sin(a) * (faceR * 0.68);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(Math.round(cx) + Math.cos(a) * (faceR * 0.30), Math.round(cy) + Math.sin(a) * (faceR * 0.30));
    ctx.lineTo(px, py);
    ctx.stroke();
    ctx.fillStyle = '#fff3d6';
    ctx.beginPath();
    ctx.arc(px, py, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawButtonStatic(ctx, x, y, w, h, label, action, param, fontSize = 8) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    const iw = Math.round(w);
    const ih = Math.round(h);
    this._addHit(ix, iy - 4, iw, ih + 8, action, param, label);

    ctx.fillStyle = '#050608';
    drawRoundedRect(ctx, ix - 1.5, iy - 1.5, iw + 3, ih + 3, 2.5);
    ctx.fill();

    ctx.fillStyle = this._lgrad(ctx, `hbtn:${iy}:${ih}`, ix, iy, ix, iy + ih, [
      0, '#2a2f3a', 0.45, '#1d2028', 1, '#12151b',
    ]);
    drawRoundedRect(ctx, ix, iy, iw, ih, 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(ix + 1, iy, iw - 2, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(ix + 1, iy + ih - 1, iw - 2, 1);

    // Recessed unlit jewel lens housing
    const lw = Math.min(14, Math.max(8, iw * 0.28));
    const lx = Math.round(ix + (iw - lw) * 0.5);
    const ly = iy + 3.5;
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.fillRect(lx - 1, ly - 0.5, lw + 2, 3.5);
    ctx.fillStyle = '#181c24';
    ctx.fillRect(lx, ly, lw, 2.5);

    ctx.font = `700 ${fontSize}px ${FONT_UI}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#b9c2d2';
    ctx.fillText(label, ix + iw * 0.5, iy + ih * 0.62, iw - 6);
    ctx.textBaseline = 'alphabetic';
  }

  _drawButtonLed(ctx, x, y, w, h, lit, color, label, fontSize = 8) {
    if (!lit) return;
    const ix = Math.round(x);
    const iy = Math.round(y);
    const iw = Math.round(w);
    const ih = Math.round(h);
    const lw = Math.min(14, Math.max(8, iw * 0.28));
    const lx = Math.round(ix + (iw - lw) * 0.5);
    const ly = iy + 3.5;
    ctx.fillStyle = color === '#ff5738'
      ? 'rgba(255, 87, 56, 0.36)'
      : color === '#ffb84d'
        ? 'rgba(255, 184, 77, 0.36)'
        : color === '#38f298'
          ? 'rgba(56, 242, 152, 0.34)'
          : 'rgba(76, 242, 220, 0.34)';
    ctx.fillRect(lx - 3, ly - 2, lw + 6, 6.5);
    ctx.fillStyle = color;
    ctx.fillRect(lx, ly, lw, 2.5);
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.fillRect(lx + 1.5, ly + 0.5, Math.max(2, lw - 3), 0.9);
    // Brightened cap legend when lit
    ctx.font = `700 ${fontSize}px ${FONT_UI}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f5f8ff';
    ctx.fillText(label, ix + iw * 0.5, iy + ih * 0.62, iw - 6);
    ctx.textBaseline = 'alphabetic';
  }

  _eqGainAtHz(eqGains, hz) {
    const f = clamp(hz, 20, 20000);
    let db = this._curDbfb && f < 130 ? 5.0 * Math.exp(-Math.pow(Math.log2(f / 58), 2)) : 0;
    if (this._curDsee && f > 5500) db += 3.5 * Math.min(1, (f - 5500) / 10500);
    const freqs = this._curEqFreqs || EQ_CENTER_FREQS;
    const qs = this._curEqQs;
    const gains = Array.isArray(eqGains) || ArrayBuffer.isView(eqGains) ? eqGains : null;
    if (gains) {
      for (let k = 0; k < 5; k++) {
        const g = fin(gains[k], 0);
        if (g === 0) continue;
        const cf = Math.max(20, fin(freqs[k], EQ_CENTER_FREQS[k]));
        const oct = Math.log2(f / cf);
        const qMul = qs ? clamp(fin(qs[k], 1.1), 0.35, 6) * 1.32 : 1.45;
        if (k === 0) db += g / (1 + Math.exp(oct * 2.1));
        else if (k === 4) db += g / (1 + Math.exp(-oct * 2.1));
        else db += g * Math.exp(-(oct * oct) * qMul);
      }
    }
    return clamp(db, -14, 14);
  }

  _sampleRta(data) {
    const spec = data?.specSmooth;
    const freq = data?.freqMain;
    const sr = clamp(fin(data?.sampleRate, 48000), 8000, 384000);
    const useFloat = spec && spec.length >= 64;
    const src = useFloat ? spec : (freq && freq.length >= 64 ? freq : null);
    const dt = this._dt;
    const atk = 1 - Math.exp(-dt * 30);
    const rel = 1 - Math.exp(-dt * 9.5);
    for (let b = 0; b < RTA_BANDS; b++) {
      let target = 0;
      if (src) {
        const len = src.length;
        const nyq = sr * 0.5;
        const lo = clamp(Math.floor((RTA_FREQS[b] * 0.78 / nyq) * len), 1, len - 1);
        const hi = clamp(Math.ceil((RTA_FREQS[b] * 1.26 / nyq) * len), lo, len - 1);
        let maxV = 0;
        for (let i = lo; i <= hi; i++) {
          const v = fin(src[i], 0);
          if (v > maxV) maxV = v;
        }
        target = useFloat ? maxV : maxV * (1 / 255);
      }
      target = clamp(target, 0, 1);
      const cur = fin(this._rtaBars[b], 0);
      const next = target > cur ? cur + (target - cur) * atk : cur + (target - cur) * rel;
      this._rtaBars[b] = clamp(next, 0, 1);

      if (this._rtaBars[b] >= this._rtaPeaks[b]) {
        this._rtaPeaks[b] = this._rtaBars[b];
        this._rtaHold[b] = 0.55;
      } else {
        this._rtaHold[b] = Math.max(0, this._rtaHold[b] - dt);
        if (this._rtaHold[b] <= 0) {
          this._rtaPeaks[b] = Math.max(this._rtaBars[b], this._rtaPeaks[b] - dt * 0.42);
        }
      }
    }
  }

  _getDisplayTitle(data, trackTitle) {
    const smtc = this.smtcMeta?.active ? this.smtcMeta : (data?.smtcMeta?.active ? data.smtcMeta : null);
    if (smtc) {
      const a = String(smtc.artist || '').trim();
      const t = String(smtc.title || '').trim();
      if (a && t) return `${a} — ${t}`.toUpperCase();
      if (t) return t.toUpperCase();
      if (a) return a.toUpperCase();
    }
    return String(trackTitle || 'DIGITAL CINEMA MONITOR').trim().toUpperCase() || 'DIGITAL CINEMA MONITOR';
  }

  /* ==========================================================================
     DECK 1: Sony SDP-EP9ES Digital Surround Processor
     ========================================================================== */
  _renderSdpEp9es(ctx, w, h, data, eqGains, trackTitle) {
    const refW = 1120;
    const refH = this.showControls ? 468 : 412;
    const variantKey = `v1|sf:${this.showControls ? 1 : 0}`;
    this._sampleRta(data);

    const vx = 28;
    const vy = 56;
    const vw = this.showControls ? refW - 246 : refW - 56;
    const vh = this.showControls ? 298 : 326;
    const vecBoxX = vx + 18;
    const vecBoxY = vy + 46;
    const vecBoxW = Math.round(vw * 0.36);
    const vecBoxH = vh - 102;
    const rtaX = vecBoxX + vecBoxW + 28;
    const rtaY = vy + 48;
    const rtaW = vx + vw - rtaX - 20;
    const rtaH = vh - 86;

    this._renderWithPlate(
      ctx, w, h, 'hw-sdp-ep9es', refW, refH, true, variantKey,
      (pctx, rx, ry, rw, rh) => {
        this._drawChassisWithCheeks(pctx, rx, ry, rw, rh, 'titanium', true);
        this._drawHeader(pctx, rx, ry, rw, 'DIGITAL CINEMA SOUND · 24-BIT DSP', 'PRO-LOGIC & DIGITAL SURROUND PROCESSOR', 'SDP-EP9ES');

        this._drawVFDWindowStatic(pctx, vx, vy, vw, vh, 'rgba(76,242,220,0.28)', '#030709');

        // Vectorscope graticule & polar rings (baked in Stage 1)
        const vcx = vecBoxX + vecBoxW * 0.5;
        const vcy = vecBoxY + vecBoxH * 0.5;
        const vrad = Math.min(vecBoxW, vecBoxH) * 0.44;
        pctx.strokeStyle = 'rgba(76, 242, 220, 0.22)';
        pctx.lineWidth = 1;
        pctx.beginPath();
        pctx.arc(vcx, vcy, vrad, 0, Math.PI * 2);
        pctx.stroke();
        pctx.strokeStyle = 'rgba(76, 242, 220, 0.11)';
        pctx.beginPath();
        pctx.arc(vcx, vcy, vrad * 0.62, 0, Math.PI * 2);
        pctx.moveTo(vcx - vrad, vcy); pctx.lineTo(vcx + vrad, vcy);
        pctx.moveTo(vcx, vcy - vrad); pctx.lineTo(vcx, vcy + vrad);
        pctx.stroke();
        pctx.font = `600 8px ${FONT_MONO}`;
        pctx.fillStyle = 'rgba(76, 242, 220, 0.56)';
        pctx.textAlign = 'center';
        pctx.fillText('M (+)', vcx, vcy - vrad - 5);
        pctx.fillText('S (L-R)', vcx, vcy + vrad + 11);
        pctx.fillText('L', vcx - vrad - 8, vcy + 3);
        pctx.fillText('R', vcx + vrad + 8, vcy + 3);

        // Speaker icon wells beneath vectorscope
        const spkY = vecBoxY + vecBoxH + 14;
        const spkStep = vecBoxW / 6;
        for (let s = 0; s < 6; s++) {
          const sx = Math.round(vecBoxX + s * spkStep + 3);
          const sw = Math.round(spkStep - 6);
          pctx.strokeStyle = 'rgba(76, 242, 220, 0.20)';
          pctx.fillStyle = 'rgba(10, 26, 30, 0.45)';
          drawRoundedRect(pctx, sx, spkY, sw, 18, 2);
          pctx.fill();
          pctx.stroke();
          pctx.font = `700 7.5px ${FONT_MONO}`;
          pctx.fillStyle = 'rgba(76, 242, 220, 0.34)';
          pctx.textAlign = 'center';
          pctx.fillText(SPK_TAGS[s], sx + sw * 0.5, spkY + 11.5);
        }

        // Divider between Vectorscope and 14-Band RTA
        pctx.fillStyle = 'rgba(76, 242, 220, 0.16)';
        pctx.fillRect(rtaX - 14, vy + 36, 1, vh - 52);

        // Unlit 14-band segmented phosphor backdrop (batched single path)
        const colW = rtaW / RTA_BANDS;
        const barW = Math.max(8, Math.floor(colW - 6));
        const stepY = rtaH / RTA_ROWS;
        const segH = Math.max(2, stepY - 2.4);
        pctx.fillStyle = 'rgba(76, 242, 220, 0.055)';
        pctx.beginPath();
        for (let b = 0; b < RTA_BANDS; b++) {
          const bx = Math.round(rtaX + b * colW + (colW - barW) * 0.5);
          for (let r = 0; r < RTA_ROWS; r++) {
            const sy = rtaY + rtaH - (r + 1) * stepY;
            pctx.rect(bx, sy, barW, segH);
          }
        }
        pctx.fill();

        // Frequency axis labels
        pctx.font = `600 7.5px ${FONT_MONO}`;
        pctx.fillStyle = 'rgba(164, 218, 222, 0.62)';
        pctx.textAlign = 'center';
        for (let b = 0; b < RTA_BANDS; b++) {
          pctx.fillText(RTA_LABELS[b], rtaX + b * colW + colW * 0.5, rtaY + rtaH + 14);
        }

        // Subtle horizontal top rule inside VFD
        pctx.fillStyle = 'rgba(76, 242, 220, 0.16)';
        pctx.fillRect(vx + 14, vy + 30, vw - 28, 1);

        this._finishVFDGlass(pctx, vx, vy, vw, vh);

        // Right rotary control bay
        let inputKnob = null;
        let paramKnob = null;
        if (this.showControls) {
          const kx = vx + vw + 109;
          inputKnob = { cx: kx, cy: vy + 78, r: 42 };
          paramKnob = { cx: kx, cy: vy + 216, r: 36 };
          this._drawKnobStatic(pctx, inputKnob.cx, inputKnob.cy, inputKnob.r, 'INPUT', 'volKnob', 0);
          this._drawKnobStatic(pctx, paramKnob.cx, paramKnob.cy, paramKnob.r, 'PARAMETER', 'sfMixKnob', 0);

          // Bottom pushbutton bay (11 tactile illuminated buttons)
          const btnY = vy + vh + 24;
          const btnH = 44;
          const totalBW = rw - 56;
          const gap = 8;
          const bw = (totalBW - gap * (SDP_BUTTONS.length - 1)) / SDP_BUTTONS.length;
          for (let i = 0; i < SDP_BUTTONS.length; i++) {
            const btn = SDP_BUTTONS[i];
            const bx = 28 + i * (bw + gap);
            this._drawButtonStatic(pctx, bx, btnY, bw, btnH, btn.label, btn.action, btn.param, 8);
          }

          // Subtle silkscreen lower legend
          pctx.font = `600 7.5px ${FONT_MONO}`;
          pctx.fillStyle = 'rgba(182, 192, 210, 0.44)';
          pctx.textAlign = 'left';
          pctx.fillText('DSP ENGINE: CXD8637Q · 24-BIT / 48 kHz · SURROUND MATRIX', 28, rh - 16);
          pctx.textAlign = 'right';
          pctx.fillText('DIGITAL CINEMA SOUND · ES', rw - 28, rh - 16);
        }

        return { vcx, vcy, vrad, spkY, spkStep, colW, barW, stepY, segH, inputKnob, paramKnob };
      },
      (dctx, rx, ry, rw, rh, extra, effDpr) => {
        const { vcx, vcy, vrad, spkY, spkStep, colW, barW, stepY, segH, inputKnob, paramKnob } = extra;
        const sfKey = this._curMasterBypass ? 'off' : (SF_PROFILES[this._curSoundfield] ? this._curSoundfield : 'off');
        const prof = SF_PROFILES[sfKey] || SF_PROFILES.off;
        const wetMix = clamp(this._curSfMix, 0, 1);
        const roomSz = clamp(this._curRoomSize, 0.1, 1);
        const rt60 = sfKey === 'off' ? 0 : prof.rt60 * (0.55 + roomSz * 0.75);
        const preMs = sfKey === 'off' ? 0 : Math.round(prof.preMs * (0.6 + roomSz * 0.65));

        // Update & draw 240x144 Uint32Array Vectorscope surface
        if (!this._vecSurf) this._vecSurf = createPixelSurface(VEC_W, VEC_H);
        const hist = this._vecHist;
        const vLen = VEC_W * VEC_H;
        for (let i = 0; i < vLen; i++) {
          const v = hist[i] * 0.84;
          hist[i] = v < 0.005 ? 0 : v;
        }
        const timeL = data?.timeL;
        const timeR = data?.timeR || timeL;
        if (timeL && timeL.length >= 16) {
          const samples = Math.min(256, timeL.length);
          const step = Math.max(1, Math.floor(timeL.length / samples));
          const midX = (VEC_W - 1) * 0.5;
          const midY = (VEC_H - 1) * 0.5;
          const radX = VEC_H * 0.44;
          const radY = VEC_H * 0.44;
          const wGain = 1 + wetMix * prof.spread * 0.35;
          let px0 = midX;
          let py0 = midY;
          for (let i = 0; i < samples; i++) {
            const idx = Math.min(timeL.length - 1, i * step);
            const l = clamp(fin(timeL[idx], 0), -1, 1);
            const r = clamp(fin(timeR ? timeR[idx] : l, l), -1, 1);
            const side = (l - r) * 0.7071 * wGain;
            const mid = (l + r) * 0.7071;
            const px1 = midX + clamp(side, -1, 1) * radX;
            const py1 = midY - clamp(mid, -1, 1) * radY;
            if (i > 0) plotVecLine(hist, VEC_W, VEC_H, px0, py0, px1, py1, 0.36);
            px0 = px1;
            py0 = py1;
          }
        }

        // Clip Stage 2 dynamically inside VFD window
        dctx.save();
        dctx.beginPath();
        dctx.rect(vx + 2, vy + 2, vw - 4, vh - 4);
        dctx.clip();

        // Top VFD dot-matrix header: mode, RT60/Pre-Delay, SMTC/trackTitle
        dctx.font = `700 10.5px ${FONT_MONO}`;
        dctx.textAlign = 'left';
        dctx.fillStyle = this._curMasterBypass ? '#ff6b4a' : '#4cf2dc';
        const modeText = this._curMasterBypass ? 'A/B DRY BYPASS' : prof.name;
        dctx.fillText(modeText, vx + 16, vy + 20);

        dctx.font = `600 9px ${FONT_MONO}`;
        dctx.fillStyle = '#ffb84d';
        const acoustics = sfKey === 'off'
          ? 'RT60 —  PRE-DLY 0ms'
          : `RT60 ${rt60.toFixed(2)}s  PRE ${preMs}ms  WET ${Math.round(wetMix * 100)}%`;
        dctx.fillText(acoustics, vx + 150, vy + 20);

        const titleStr = this._getDisplayTitle(data, trackTitle);
        dctx.textAlign = 'right';
        dctx.fillStyle = '#d2faf5';
        const titleMaxW = Math.max(90, vw - 390);
        dctx.fillText(truncateText(dctx, titleStr, titleMaxW), vx + vw - 16, vy + 20);

        // Ambience room reflection envelope expanding with active Soundfield wetMix/RT60
        const envR = vrad * clamp(0.32 + prof.spread * (0.28 + wetMix * 0.42) + this._energy * 0.08, 0.25, 0.98);
        dctx.strokeStyle = sfKey === 'off' ? 'rgba(76,242,220,0.22)' : 'rgba(255,184,77,0.44)';
        dctx.lineWidth = 1.25;
        dctx.beginPath();
        for (let k = 0; k <= 36; k++) {
          const ang = (k / 36) * Math.PI * 2;
          const lobe = sfKey === 'off' ? 1 : (0.86 + 0.14 * Math.cos(ang * 2) + 0.06 * Math.sin(ang * 6 + this._time * 2.2));
          const px = vcx + Math.cos(ang) * envR * lobe;
          const py = vcy + Math.sin(ang) * envR * lobe;
          if (k === 0) dctx.moveTo(px, py); else dctx.lineTo(px, py);
        }
        dctx.closePath();
        dctx.stroke();

        // Blit 240x144 Uint32Array vectorscope surface
        if (this._vecSurf && this._vecSurf.u32 && this._vecSurf.ctx && this._vecSurf.img) {
          const u32 = this._vecSurf.u32;
          for (let i = 0; i < vLen; i++) {
            const v = hist[i];
            u32[i] = v <= 0 ? 0 : VEC_LUT[v >= 1 ? 255 : ((v * 255 + 0.5) | 0)];
          }
          this._vecSurf.ctx.putImageData(this._vecSurf.img, 0, 0);
          dctx.drawImage(this._vecSurf.canvas, vecBoxX, vecBoxY, vecBoxW, vecBoxH);
        }

        // Glow sprite halation at vectorscope center when active
        if (this._energy > 0.05) {
          const glow = deckPlateCache.getGlowSprite('#4cf2dc', 28, effDpr);
          if (glow) {
            dctx.save();
            dctx.globalCompositeOperation = 'lighter';
            dctx.globalAlpha = clamp(0.16 + this._energy * 0.28, 0, 0.45);
            dctx.drawImage(glow.canvas, vcx - glow.half, vcy - glow.half, glow.size, glow.size);
            dctx.restore();
          }
        }

        // Dynamic Speaker Channel Indicators (L/C/R/SL/SR/LFE)
        for (let s = 0; s < 6; s++) {
          const active = s === 0 || s === 2 || (prof.multiCh && !this._curMasterBypass);
          const sx = Math.round(vecBoxX + s * spkStep + 3);
          const sw = Math.round(spkStep - 6);
          if (!active) continue;
          const hotCol = s === 5 ? '#ffb84d' : '#4cf2dc';
          dctx.fillStyle = s === 5 ? 'rgba(255,184,77,0.16)' : 'rgba(76,242,220,0.16)';
          dctx.strokeStyle = hotCol;
          dctx.lineWidth = 1;
          drawRoundedRect(dctx, sx, spkY, sw, 18, 2);
          dctx.fill();
          dctx.stroke();
          dctx.font = `700 7.5px ${FONT_MONO}`;
          dctx.fillStyle = '#ebfffa';
          dctx.textAlign = 'center';
          dctx.fillText(SPK_TAGS[s], sx + sw * 0.5, spkY + 11.5);
        }

        // 14-Band Segmented Cyan/Amber VFD RTA (batched contiguous paths, NO per-cell loops!)
        const hotStart = Math.floor(RTA_ROWS * 0.78);
        for (let b = 0; b < RTA_BANDS; b++) {
          this._rtaLit[b] = clamp(Math.round(this._rtaBars[b] * RTA_ROWS), 0, RTA_ROWS);
          this._rtaPk[b] = clamp(Math.round(this._rtaPeaks[b] * RTA_ROWS) - 1, -1, RTA_ROWS - 1);
        }

        // Main cyan contiguous rectangles
        dctx.fillStyle = '#46f2dc';
        dctx.beginPath();
        for (let b = 0; b < RTA_BANDS; b++) {
          const lit = Math.min(this._rtaLit[b], hotStart);
          if (lit > 0) {
            const bx = Math.round(rtaX + b * colW + (colW - barW) * 0.5);
            dctx.rect(bx, rtaY + rtaH - lit * stepY, barW, lit * stepY - 1.5);
          }
        }
        dctx.fill();

        // Hot amber/orange upper segments
        dctx.fillStyle = '#ffb84d';
        dctx.beginPath();
        for (let b = 0; b < RTA_BANDS; b++) {
          const lit = this._rtaLit[b];
          if (lit > hotStart) {
            const bx = Math.round(rtaX + b * colW + (colW - barW) * 0.5);
            const hTop = (lit - hotStart) * stepY;
            dctx.rect(bx, rtaY + rtaH - hotStart * stepY - hTop, barW, Math.max(1, hTop - 1.5));
          }
        }
        dctx.fill();

        // Peak-hold caps
        dctx.fillStyle = '#ffe59c';
        dctx.beginPath();
        for (let b = 0; b < RTA_BANDS; b++) {
          const pk = this._rtaPk[b];
          if (pk >= 0) {
            const bx = Math.round(rtaX + b * colW + (colW - barW) * 0.5);
            dctx.rect(bx, rtaY + rtaH - (pk + 1) * stepY, barW, segH);
          }
        }
        dctx.fill();

        // Carve crisp dark horizontal gaps across contiguous bars for segmented VFD grid look
        dctx.fillStyle = '#030709';
        dctx.beginPath();
        for (let r = 0; r < RTA_ROWS; r++) {
          const gapY = rtaY + rtaH - (r + 1) * stepY + segH;
          dctx.rect(rtaX, gapY, rtaW, Math.max(1.2, stepY - segH));
        }
        dctx.fill();

        // Optional bottom EQ response overlay (strictly suppressed when showEqLine === false!)
        if (this.showEqLine) {
          const eqTop = rtaY + rtaH - 54;
          const eqMid = eqTop + 26;
          dctx.strokeStyle = 'rgba(255, 198, 92, 0.85)';
          dctx.lineWidth = 1.6;
          dctx.beginPath();
          const minL = Math.log10(28);
          const spanL = Math.log10(18000) - minL;
          for (let i = 0; i <= 48; i++) {
            const u = i / 48;
            const hz = Math.pow(10, minL + u * spanL);
            const db = this._eqGainAtHz(eqGains, hz);
            const px = rtaX + u * rtaW;
            const py = eqMid - (db / 14) * 20;
            if (i === 0) dctx.moveTo(px, py); else dctx.lineTo(px, py);
          }
          dctx.stroke();
        }

        // Bottom VFD DSP flags
        const flagY = vy + vh - 9;
        dctx.font = `700 8px ${FONT_MONO}`;
        dctx.textAlign = 'left';
        dctx.fillStyle = this._curDbfb ? '#ffb84d' : 'rgba(130,152,162,0.34)';
        dctx.fillText('DBFB', vx + 16, flagY);
        dctx.fillStyle = this._curDsee ? '#4cf2dc' : 'rgba(130,152,162,0.34)';
        dctx.fillText('AIR HX', vx + 58, flagY);
        dctx.fillStyle = this._curCalBypass ? '#ff6b4a' : '#38f298';
        dctx.fillText(this._curCalBypass ? 'CAL BYP' : 'CAL ON', vx + 112, flagY);

        // Apply VFD dimmer overlay inside glass if dimmed
        if (this.dimmerIdx > 0) {
          dctx.fillStyle = this.dimmerIdx === 1 ? 'rgba(0,0,0,0.24)' : 'rgba(0,0,0,0.48)';
          dctx.fillRect(vx, vy, vw, vh);
        }
        dctx.restore();

        // Rotary knob indicators & illuminated pushbutton LEDs
        if (this.showControls && inputKnob && paramKnob) {
          this._drawKnobIndicator(dctx, inputKnob.cx, inputKnob.cy, inputKnob.r, this.volume, '#4cf2dc');
          this._drawKnobIndicator(dctx, paramKnob.cx, paramKnob.cy, paramKnob.r, clamp(wetMix / 0.85, 0, 1), '#ffb84d');

          const btnY = vy + vh + 24;
          const btnH = 44;
          const totalBW = rw - 56;
          const gap = 8;
          const bw = (totalBW - gap * (SDP_BUTTONS.length - 1)) / SDP_BUTTONS.length;
          for (let i = 0; i < SDP_BUTTONS.length; i++) {
            const btn = SDP_BUTTONS[i];
            const bx = 28 + i * (bw + gap);
            let lit = false;
            if (btn.kind === 'sf') lit = (this._curSoundfield === btn.param) && !this._curMasterBypass;
            else if (btn.action === 'dbfb') lit = this._curDbfb;
            else if (btn.action === 'dsee') lit = this._curDsee;
            else if (btn.action === 'toggleCalBypass') lit = this._curCalBypass;
            else if (btn.action === 'toggleMasterBypass') lit = this._curMasterBypass;
            this._drawButtonLed(dctx, bx, btnY, bw, btnH, lit, btn.ledCol, btn.label, 8);
          }
        }
      }
    );
  }

  /* ==========================================================================
     DECK 2: Sony CDP-R10 Reference CD Transport & Dual-Mono DAC
     ========================================================================== */
  _renderCdpR10(ctx, w, h, data, eqGains, trackTitle) {
    const refW = 1120;
    const refH = this.showControls ? 468 : 412;
    const variantKey = `v1|ctrl:${this.showControls ? 1 : 0}`;

    // Update dual-mono 40-seg dBFS ballistics cleanly against hostile inputs
    const dbL = clamp(fin(data?.dbL, -96), -96, 6);
    const dbR = clamp(fin(data?.dbR, -96), -96, 6);
    const pkL = clamp(fin(data?.peakHoldL ?? data?.dbPeakL, dbL), -96, 6);
    const pkR = clamp(fin(data?.peakHoldR ?? data?.dbPeakR, dbR), -96, 6);
    const normL = clamp((dbL + 60) / 60, 0, 1);
    const normR = clamp((dbR + 60) / 60, 0, 1);
    const pNormL = clamp((pkL + 60) / 60, 0, 1);
    const pNormR = clamp((pkR + 60) / 60, 0, 1);
    const atk = 1 - Math.exp(-this._dt * 34);
    const rel = 1 - Math.exp(-this._dt * 12);
    this._cdpLevelL += (normL - this._cdpLevelL) * (normL > this._cdpLevelL ? atk : rel);
    this._cdpLevelR += (normR - this._cdpLevelR) * (normR > this._cdpLevelR ? atk : rel);
    this._cdpPeakL = Math.max(pNormL, this._cdpPeakL - this._dt * 0.25);
    this._cdpPeakR = Math.max(pNormR, this._cdpPeakR - this._dt * 0.25);
    const tp = clamp(fin(data?.truePeak, Math.max(pkL, pkR)), -96, 12);
    if (pkL >= -0.1 || tp >= -0.1) this._cdpOverL = 1.6;
    else this._cdpOverL = Math.max(0, this._cdpOverL - this._dt);
    if (pkR >= -0.1 || tp >= -0.1) this._cdpOverR = 1.6;
    else this._cdpOverR = Math.max(0, this._cdpOverR - this._dt);

    const smtcPlaying = this.smtcMeta?.playbackStatus === 'Playing';
    const isPlaying = data?.isPlaying === true || smtcPlaying || this._energy > 0.015;
    if (isPlaying) {
      this._discAngle = (this._discAngle + this._dt * 3.85) % (Math.PI * 2);
      this._playClock += this._dt;
    }

    const leftVx = 28;
    const vTop = 58;
    const wingW = 398;
    const vH = this.showControls ? 276 : 316;
    const bridgeX = 446;
    const bridgeW = 228;
    const rightVx = 694;
    const discCx = bridgeX + bridgeW * 0.5;
    const discCy = vTop + vH * 0.48;
    const discR = 78;

    this._renderWithPlate(
      ctx, w, h, 'hw-cdp-r10', refW, refH, true, variantKey,
      (pctx, rx, ry, rw, rh) => {
        this._drawChassisWithCheeks(pctx, rx, ry, rw, rh, 'obsidian', true);

        // Satin champagne center bridge plate (split-chassis R10 signature)
        const mats = this._ensureMaterials(pctx);
        pctx.save();
        drawRoundedRect(pctx, bridgeX - 6, ry + 48, bridgeW + 12, rh - 60, 4);
        pctx.clip();
        pctx.fillStyle = mats.champagne || '#c9b896';
        pctx.fillRect(bridgeX - 6, ry + 48, bridgeW + 12, rh - 60);
        pctx.fillStyle = this._lgrad(pctx, 'hbridge', bridgeX - 6, ry + 48, bridgeX + bridgeW + 6, ry + 48, [
          0, 'rgba(0,0,0,0.28)', 0.14, 'rgba(255,250,236,0.28)', 0.5, 'rgba(255,255,255,0.06)',
          0.86, 'rgba(255,250,236,0.22)', 1, 'rgba(0,0,0,0.34)',
        ]);
        pctx.fillRect(bridgeX - 6, ry + 48, bridgeW + 12, rh - 60);
        pctx.restore();
        pctx.strokeStyle = 'rgba(0,0,0,0.72)';
        pctx.lineWidth = 1.5;
        drawRoundedRect(pctx, bridgeX - 6, ry + 48, bridgeW + 12, rh - 60, 4);
        pctx.stroke();

        this._drawHeader(pctx, rx, ry, rw, 'REFERENCE CD TRANSPORT', 'DUAL-MONO R-2R D/A CONVERTER SYSTEM', 'CDP-R10');

        // Left VFD window: Dual-Mono 40-seg dBFS bargraphs
        this._drawVFDWindowStatic(pctx, leftVx, vTop, wingW, vH, 'rgba(76,242,220,0.28)', '#030709');
        pctx.font = `700 8.5px ${FONT_MONO}`;
        pctx.fillStyle = 'rgba(76,242,220,0.72)';
        pctx.textAlign = 'left';
        pctx.fillText('DUAL-MONO PEAK / dBFS', leftVx + 16, vTop + 20);
        pctx.textAlign = 'right';
        pctx.fillStyle = 'rgba(255,184,77,0.78)';
        pctx.fillText('dBTP OVER', leftVx + wingW - 16, vTop + 20);

        const barX = leftVx + 42;
        const barW = wingW - 64;
        const barY_L = vTop + 56;
        const barY_R = vTop + 132;
        const barH = 38;
        const segs = 40;
        const segStep = barW / segs;
        const segW = Math.max(2, segStep - 1.8);

        // Unlit 40-seg cavities
        pctx.fillStyle = 'rgba(76,242,220,0.06)';
        pctx.beginPath();
        for (let s = 0; s < segs; s++) {
          const sx = barX + s * segStep;
          pctx.rect(sx, barY_L, segW, barH);
          pctx.rect(sx, barY_R, segW, barH);
        }
        pctx.fill();

        // Channel labels & dBFS ticks
        pctx.font = `700 12px ${FONT_MONO}`;
        pctx.fillStyle = '#4cf2dc';
        pctx.textAlign = 'left';
        pctx.fillText('L', leftVx + 16, barY_L + 24);
        pctx.fillText('R', leftVx + 16, barY_R + 24);

        const ticks = [['-60', 0], ['-40', 0.333], ['-24', 0.6], ['-12', 0.8], ['0', 1.0]];
        pctx.font = `600 7.5px ${FONT_MONO}`;
        pctx.fillStyle = 'rgba(180,210,220,0.58)';
        pctx.textAlign = 'center';
        for (const [lbl, frac] of ticks) {
          pctx.fillText(lbl, barX + frac * barW, barY_L - 8);
          pctx.fillText(lbl, barX + frac * barW, barY_R + barH + 13);
        }
        this._finishVFDGlass(pctx, leftVx, vTop, wingW, vH);

        // Central sapphire optical disc transport window
        pctx.fillStyle = '#0d1016';
        pctx.beginPath(); pctx.arc(discCx, discCy, discR + 14, 0, Math.PI * 2); pctx.fill();
        pctx.strokeStyle = 'rgba(245, 228, 194, 0.55)';
        pctx.lineWidth = 2;
        pctx.beginPath(); pctx.arc(discCx, discCy, discR + 11, 0, Math.PI * 2); pctx.stroke();

        // Recessed optical chamber backing
        pctx.fillStyle = '#05080e';
        pctx.beginPath(); pctx.arc(discCx, discCy, discR + 4, 0, Math.PI * 2); pctx.fill();

        // Bridge lower engraved badge
        pctx.font = `700 8px ${FONT_MONO}`;
        pctx.fillStyle = '#261e12';
        pctx.textAlign = 'center';
        pctx.fillText('SAPPHIRE OPTICAL BAY', discCx, discCy + discR + 30);
        pctx.fillText('FIXED PICKUP MECHANISM', discCx, discCy + discR + 43);

        // Right VFD window: lock status, BPM/KEY, SMTC, timecode
        this._drawVFDWindowStatic(pctx, rightVx, vTop, wingW, vH, 'rgba(76,242,220,0.28)', '#030709');
        pctx.fillStyle = 'rgba(76,242,220,0.16)';
        pctx.fillRect(rightVx + 16, vTop + 34, wingW - 32, 1);
        pctx.fillRect(rightVx + 16, vTop + 126, wingW - 32, 1);
        this._finishVFDGlass(pctx, rightVx, vTop, wingW, vH);

        // Transport pad row + output knob
        let outKnob = null;
        if (this.showControls) {
          const btnY = vTop + vH + 34;
          const btnH = 44;
          const btnStart = 28;
          const availW = 900;
          const gap = 10;
          const bw = (availW - gap * (CDP_BUTTONS.length - 1)) / CDP_BUTTONS.length;
          for (let i = 0; i < CDP_BUTTONS.length; i++) {
            const btn = CDP_BUTTONS[i];
            this._drawButtonStatic(pctx, btnStart + i * (bw + gap), btnY, bw, btnH, btn.label, btn.action, btn.param, 8.5);
          }
          outKnob = { cx: rw - 82, cy: btnY + 14, r: 30 };
          this._drawKnobStatic(pctx, outKnob.cx, outKnob.cy, outKnob.r, 'PHONES / OUT', 'volKnob', 0);
        }

        return { barX, barW, barY_L, barY_R, barH, segs, segStep, segW, outKnob };
      },
      (dctx, rx, ry, rw, rh, extra, effDpr) => {
        const { barX, barW, barY_L, barY_R, barH, segs, segStep, segW, outKnob } = extra;

        // 1. Left VFD dynamic 40-seg Dual-Mono bargraphs (batched contiguous rects!)
        dctx.save();
        dctx.beginPath();
        dctx.rect(leftVx + 2, vTop + 2, wingW - 4, vH - 4);
        dctx.clip();

        const drawSegMeter = (y0, normVal, pkNorm, overTimer) => {
          const lit = clamp(Math.round(normVal * segs), 0, segs);
          const pkIdx = clamp(Math.round(pkNorm * segs) - 1, -1, segs - 1);
          const cyanEnd = Math.min(lit, 30);
          const ambEnd = Math.min(lit, 37);

          if (cyanEnd > 0) {
            dctx.fillStyle = '#46f2dc';
            dctx.fillRect(barX, y0, cyanEnd * segStep - 1.5, barH);
          }
          if (lit > 30) {
            dctx.fillStyle = '#ffc84d';
            dctx.fillRect(barX + 30 * segStep, y0, (ambEnd - 30) * segStep - 1.5, barH);
          }
          if (lit > 37) {
            dctx.fillStyle = '#ff453a';
            dctx.fillRect(barX + 37 * segStep, y0, (lit - 37) * segStep - 1.5, barH);
          }
          if (pkIdx >= 0) {
            dctx.fillStyle = pkIdx >= 37 ? '#ff453a' : pkIdx >= 30 ? '#ffe082' : '#d6fff9';
            dctx.fillRect(barX + pkIdx * segStep, y0, segW, barH);
          }
          // Carve crisp dark vertical segment dividers in 1 batched path
          dctx.fillStyle = '#030709';
          dctx.beginPath();
          for (let s = 1; s < segs; s++) {
            dctx.rect(barX + s * segStep - 1.8, y0, 1.8, barH);
          }
          dctx.fill();

          // Latched OVER indicator cell
          if (overTimer > 0) {
            dctx.fillStyle = '#ff453a';
            dctx.fillRect(barX + barW + 4, y0 + 8, 12, barH - 16);
          }
        };

        drawSegMeter(barY_L, this._cdpLevelL, this._cdpPeakL, this._cdpOverL);
        drawSegMeter(barY_R, this._cdpLevelR, this._cdpPeakR, this._cdpOverR);

        // Numeric dBFS + Peak readout inside left VFD footer
        dctx.font = `700 10.5px ${FONT_MONO}`;
        dctx.textAlign = 'left';
        dctx.fillStyle = '#a6fff4';
        dctx.fillText(`L ${dbL <= -90 ? '-∞' : dbL.toFixed(1)} dB`, leftVx + 18, vTop + vH - 36);
        dctx.fillText(`R ${dbR <= -90 ? '-∞' : dbR.toFixed(1)} dB`, leftVx + 148, vTop + vH - 36);
        dctx.textAlign = 'right';
        dctx.fillStyle = tp >= -0.1 ? '#ff453a' : '#ffb84d';
        dctx.fillText(`TP ${tp <= -90 ? '-∞' : (tp >= 0 ? '+' : '') + tp.toFixed(1)} dBTP`, leftVx + wingW - 18, vTop + vH - 36);

        if (this.dimmerIdx > 0) {
          dctx.fillStyle = this.dimmerIdx === 1 ? 'rgba(0,0,0,0.24)' : 'rgba(0,0,0,0.48)';
          dctx.fillRect(leftVx, vTop, wingW, vH);
        }
        dctx.restore();

        // 2. Spinning clamped CD-DA polycarbonate disc inside central sapphire bay
        dctx.save();
        dctx.translate(discCx, discCy);
        dctx.rotate(this._discAngle);

        const discConic = this._cgrad(dctx, 'hcddisc', 0, 0, 0, [
          0.00, '#3e4a5c', 0.08, '#8ec5fc', 0.16, '#c2e9fb', 0.24, '#f6d365',
          0.32, '#84fab0', 0.40, '#3a4658', 0.50, '#2a3342', 0.62, '#a18cd1',
          0.70, '#8fd3f4', 0.78, '#fbc2eb', 0.86, '#3e4a5c', 1.00, '#3e4a5c',
        ]);
        dctx.fillStyle = discConic || '#6a7a92';
        dctx.beginPath(); dctx.arc(0, 0, discR, 0, Math.PI * 2); dctx.fill();

        // Concentric laser-pit groove rings
        dctx.strokeStyle = 'rgba(255,255,255,0.16)';
        dctx.lineWidth = 0.7;
        for (let rr = 34; rr < discR - 3; rr += 7) {
          dctx.beginPath(); dctx.arc(0, 0, rr, 0, Math.PI * 2); dctx.stroke();
        }
        // Subtle twin anodized stabilizer ticks
        dctx.fillStyle = '#0e1116';
        dctx.beginPath(); dctx.arc(0, 0, 26, 0, Math.PI * 2); dctx.fill();
        dctx.strokeStyle = 'rgba(224,192,126,0.72)';
        dctx.lineWidth = 1.4;
        dctx.beginPath(); dctx.arc(0, 0, 23, 0, Math.PI * 2); dctx.stroke();
        dctx.fillStyle = '#e6c884';
        for (let t = 0; t < 4; t++) {
          const a = t * Math.PI * 0.5;
          dctx.fillRect(Math.cos(a) * 14 - 1.5, Math.sin(a) * 14 - 1.5, 3, 3);
        }
        dctx.restore();

        // Subtle sapphire glass sheen over optical window
        const sGlow = deckPlateCache.getGlowSprite('#8fd3f4', 24, effDpr);
        if (sGlow && isPlaying) {
          dctx.save();
          dctx.globalCompositeOperation = 'lighter';
          dctx.globalAlpha = 0.16;
          dctx.drawImage(sGlow.canvas, discCx - 26 - sGlow.half, discCy - 26 - sGlow.half, sGlow.size, sGlow.size);
          dctx.restore();
        }
        dctx.strokeStyle = 'rgba(148, 210, 255, 0.24)';
        dctx.lineWidth = 1.4;
        dctx.beginPath(); dctx.arc(discCx, discCy, discR + 4, 0, Math.PI * 2); dctx.stroke();

        // 3. Right VFD: LOCK kHz · DUAL D/A · BPM/KEY · SMTC · Timecode
        dctx.save();
        dctx.beginPath();
        dctx.rect(rightVx + 2, vTop + 2, wingW - 4, vH - 4);
        dctx.clip();

        const sr = clamp(fin(data?.sampleRate, 48000), 8000, 384000);
        const srStr = sr >= 95000 ? '96 kHz' : sr >= 88000 ? '88.2 kHz' : sr >= 47000 ? '48 kHz' : '44.1 kHz';
        dctx.font = `700 9.5px ${FONT_MONO}`;
        dctx.textAlign = 'left';
        dctx.fillStyle = '#38f298';
        dctx.fillText(`LOCK ${srStr}`, rightVx + 18, vTop + 22);
        dctx.fillStyle = '#4cf2dc';
        dctx.fillText('DUAL D/A', rightVx + 124, vTop + 22);
        dctx.textAlign = 'right';
        dctx.fillStyle = this._curMasterBypass ? '#ff5738' : '#ffb84d';
        dctx.fillText(this._curMasterBypass ? 'A/B DRY' : '24-BIT MASTER', rightVx + wingW - 18, vTop + 22);

        // Large timecode readout
        const tcSec = fin(data?.currentTime ?? data?.trackTime, this._playClock);
        dctx.font = `700 44px ${FONT_MONO}`;
        dctx.textAlign = 'left';
        dctx.fillStyle = '#d8fff9';
        dctx.fillText(formatTimecode(tcSec), rightVx + 20, vTop + 94);

        // Play / Pause icon badge
        dctx.font = `700 12px ${FONT_MONO}`;
        dctx.textAlign = 'right';
        dctx.fillStyle = isPlaying ? '#38f298' : '#ffb84d';
        dctx.fillText(isPlaying ? '▶ DISC LOCK' : '‖ PAUSED', rightVx + wingW - 20, vTop + 72);

        const bpmVal = fin(data?.bpm, 0);
        const keyStr = String(data?.keyName || data?.pitch?.label || '—').toUpperCase();
        dctx.font = `700 11px ${FONT_MONO}`;
        dctx.fillStyle = '#ffb84d';
        dctx.fillText(`${bpmVal > 0 ? Math.round(bpmVal) : '—'} BPM  ·  KEY ${keyStr}`, rightVx + wingW - 20, vTop + 100);

        // SMTC dot-matrix track title
        const titleStr = this._getDisplayTitle(data, trackTitle);
        dctx.textAlign = 'left';
        dctx.font = `700 11.5px ${FONT_MONO}`;
        dctx.fillStyle = '#4cf2dc';
        dctx.fillText('TRACK / SMTC', rightVx + 20, vTop + 150);
        dctx.font = `700 13px ${FONT_MONO}`;
        dctx.fillStyle = '#ecfffc';
        dctx.fillText(truncateText(dctx, titleStr, wingW - 40), rightVx + 20, vTop + 174);

        // Telemetry mini-strip
        const lufsS = clamp(fin(data?.lufsS ?? data?.lufs, -60), -96, 6);
        const corr = clamp(fin(data?.corr, 0), -1, 1);
        dctx.font = `600 9.5px ${FONT_MONO}`;
        dctx.fillStyle = 'rgba(182, 232, 228, 0.80)';
        dctx.fillText(`LUFS-S ${lufsS <= -70 ? '-∞' : lufsS.toFixed(1)}`, rightVx + 20, vTop + 208);
        dctx.fillText(`CORR ${corr >= 0 ? '+' : ''}${corr.toFixed(2)}`, rightVx + 156, vTop + 208);
        dctx.textAlign = 'right';
        dctx.fillStyle = this._curCalBypass ? '#ff6b4a' : '#38f298';
        dctx.fillText(this._curCalBypass ? 'CAL OFF' : 'CAL ON', rightVx + wingW - 20, vTop + 208);

        // Strictly respect showEqLine === false (compact EQ preview curve only when enabled)
        if (this.showEqLine) {
          const ex = rightVx + 20;
          const ey = vTop + vH - 36;
          const ew = wingW - 40;
          dctx.strokeStyle = 'rgba(76,242,220,0.22)';
          dctx.lineWidth = 1;
          dctx.beginPath(); dctx.moveTo(ex, ey); dctx.lineTo(ex + ew, ey); dctx.stroke();
          dctx.strokeStyle = '#ffb84d';
          dctx.lineWidth = 1.5;
          dctx.beginPath();
          const minL = Math.log10(28);
          const spanL = Math.log10(18000) - minL;
          for (let i = 0; i <= 40; i++) {
            const u = i / 40;
            const db = this._eqGainAtHz(eqGains, Math.pow(10, minL + u * spanL));
            const px = ex + u * ew;
            const py = ey - (db / 14) * 18;
            if (i === 0) dctx.moveTo(px, py); else dctx.lineTo(px, py);
          }
          dctx.stroke();
        }

        if (this.dimmerIdx > 0) {
          dctx.fillStyle = this.dimmerIdx === 1 ? 'rgba(0,0,0,0.24)' : 'rgba(0,0,0,0.48)';
          dctx.fillRect(rightVx, vTop, wingW, vH);
        }
        dctx.restore();

        // 4. Transport pad LEDs & output knob indicator
        if (this.showControls && outKnob) {
          const btnY = vTop + vH + 34;
          const btnH = 44;
          const btnStart = 28;
          const availW = 900;
          const gap = 10;
          const bw = (availW - gap * (CDP_BUTTONS.length - 1)) / CDP_BUTTONS.length;
          for (let i = 0; i < CDP_BUTTONS.length; i++) {
            const btn = CDP_BUTTONS[i];
            const bx = btnStart + i * (bw + gap);
            let lit = false;
            if (btn.key === 'play') lit = isPlaying;
            else if (btn.key === 'pause') lit = !isPlaying;
            else if (btn.key === 'ab') lit = this._curMasterBypass;
            else if (btn.key === 'cal') lit = this._curCalBypass;
            this._drawButtonLed(dctx, bx, btnY, bw, btnH, lit, btn.ledCol, btn.label, 8.5);
          }
          this._drawKnobIndicator(dctx, outKnob.cx, outKnob.cy, outKnob.r, this.volume, '#4cf2dc');
        }
      }
    );
  }

  /* ==========================================================================
     DECK 3: Sony STR-D2020 Digital Audio/Video Control Center
     ========================================================================== */
  _sampleStrRta(data) {
    const b64 = data?.bands64 && data.bands64.length >= 64 ? data.bands64 : null;
    const spec = data?.specSmooth && data.specSmooth.length >= 64 ? data.specSmooth : null;
    const freq = data?.freqMain && data.freqMain.length >= 64 ? data.freqMain : null;
    const sr = clamp(fin(data?.sampleRate, 48000), 8000, 384000);
    const useFloat = !!spec;
    const src = spec || freq;
    const dt = this._dt;
    const atk = 1 - Math.exp(-dt * 34);
    const rel = 1 - Math.exp(-dt * 10.5);
    const silent = fin(data?.rmsLin, 0) <= 0.00012 && !b64 && !src;
    for (let b = 0; b < STR_RTA_BANDS; b++) {
      let target = 0;
      if (!silent) {
        if (src) {
          const len = src.length;
          const nyq = sr * 0.5;
          const lo = clamp(Math.floor((STR_RTA_FREQS[b] * 0.78 / nyq) * len), 1, len - 1);
          const hi = clamp(Math.ceil((STR_RTA_FREQS[b] * 1.28 / nyq) * len), lo, len - 1);
          let maxV = 0;
          for (let i = lo; i <= hi; i++) {
            const raw = fin(src[i], 0);
            const v = useFloat ? raw : raw * (1 / 255);
            if (v > maxV) maxV = v;
          }
          target = maxV;
        }
        if (b64) {
          const bi0 = b * 4;
          let maxB = 0;
          for (let k = 0; k < 4; k++) {
            const bv = fin(b64[bi0 + k], 0);
            if (bv > maxB) maxB = bv;
          }
          target = src ? (target * 0.55 + clamp(maxB, 0, 1) * 0.45) : maxB;
        }
      }
      target = clamp(target, 0, 1);
      const cur = fin(this._strBars[b], 0);
      const next = target > cur ? cur + (target - cur) * atk : cur + (target - cur) * rel;
      this._strBars[b] = next < 0.0012 ? 0 : clamp(next, 0, 1);

      const pkCur = fin(this._strPeaks[b], 0);
      if (this._strBars[b] >= pkCur) {
        this._strPeaks[b] = this._strBars[b];
        this._strHold[b] = 0.58;
      } else {
        this._strHold[b] = Math.max(0, fin(this._strHold[b], 0) - dt);
        if (this._strHold[b] <= 0) {
          const decayed = Math.max(this._strBars[b], pkCur - dt * 0.46);
          this._strPeaks[b] = decayed < 0.0012 ? 0 : clamp(decayed, 0, 1);
        }
      }
    }
  }

  _drawMotorizedKnobStatic(ctx, cx, cy, r) {
    const ix = Math.round(cx);
    const iy = Math.round(cy);
    const ir = Math.round(r);
    this._addHit(ix - ir - 12, iy - ir - 12, (ir + 12) * 2, (ir + 12) * 2, 'volKnob', 0, 'MASTER VOLUME');

    // Outer recessed circular housing bay
    ctx.save();
    ctx.fillStyle = '#07090d';
    ctx.beginPath(); ctx.arc(ix, iy, ir + 18, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(ix, iy, ir + 15, Math.PI * 0.9, Math.PI * 2.1); ctx.stroke();

    // Radial dB attenuation scale ticks & silkscreen legends
    const startA = -1.25 * Math.PI;
    const spanA = 1.5 * Math.PI;
    const scaleLabels = [
      [0.00, '∞'], [0.18, '-30'], [0.36, '-20'], [0.54, '-12'],
      [0.72, '-6'], [0.86, '-3'], [1.00, '0dB'],
    ];
    ctx.strokeStyle = 'rgba(216, 226, 242, 0.46)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let t = 0; t <= 20; t++) {
      const a = startA + (t / 20) * spanA;
      const major = (t % 5) === 0;
      const r0 = ir + 7;
      const r1 = ir + (major ? 13 : 10);
      ctx.moveTo(ix + Math.cos(a) * r0, iy + Math.sin(a) * r0);
      ctx.lineTo(ix + Math.cos(a) * r1, iy + Math.sin(a) * r1);
    }
    ctx.stroke();

    ctx.font = `700 7.2px ${FONT_MONO}`;
    ctx.fillStyle = '#9aa6b8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < scaleLabels.length; i++) {
      const [u, txt] = scaleLabels[i];
      const a = startA + u * spanA;
      ctx.fillText(txt, ix + Math.cos(a) * (ir + 27), iy + Math.sin(a) * (ir + 27));
    }
    ctx.textBaseline = 'alphabetic';

    // Cast shadow & chamfered aluminum bezel collar
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.beginPath(); ctx.arc(ix + 3, iy + 6, ir + 2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#101319';
    ctx.beginPath(); ctx.arc(ix, iy, ir + 2.5, 0, Math.PI * 2); ctx.fill();

    // Knurled brushed charcoal outer barrel
    const flutes = 48;
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let f = 0; f < flutes; f++) {
      const fa = (f / flutes) * Math.PI * 2;
      if (Math.cos(fa + 0.75) >= 0) {
        ctx.moveTo(ix + Math.cos(fa) * (ir - 3.5), iy + Math.sin(fa) * (ir - 3.5));
        ctx.lineTo(ix + Math.cos(fa) * (ir + 0.5), iy + Math.sin(fa) * (ir + 0.5));
      }
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.52)';
    ctx.beginPath();
    for (let f = 0; f < flutes; f++) {
      const fa = (f / flutes) * Math.PI * 2;
      if (Math.cos(fa + 0.75) < 0) {
        ctx.moveTo(ix + Math.cos(fa) * (ir - 3.5), iy + Math.sin(fa) * (ir - 3.5));
        ctx.lineTo(ix + Math.cos(fa) * (ir + 0.5), iy + Math.sin(fa) * (ir + 0.5));
      }
    }
    ctx.stroke();

    // Spun charcoal-anodized lathe face
    const faceR = ir - 5;
    const conic = this._cgrad(ctx, `hstrvol:${ix}:${iy}`, ix, iy, -0.7, [
      0.00, '#272c36', 0.16, '#485061', 0.34, '#14171e', 0.50, '#242933',
      0.68, '#414858', 0.84, '#12151b', 1.00, '#272c36',
    ]);
    ctx.fillStyle = conic || this._lgrad(ctx, `hstrvoll:${ix}:${iy}:${ir}`, ix - faceR, iy - faceR, ix + faceR, iy + faceR, [
      0, '#464e5f', 0.5, '#20242d', 1, '#0e1116',
    ]);
    ctx.beginPath(); ctx.arc(ix, iy, faceR, 0, Math.PI * 2); ctx.fill();

    // Micro concentric diamond-turned grooves
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 0.7;
    for (const frac of [0.28, 0.48, 0.68, 0.84]) {
      ctx.beginPath(); ctx.arc(ix, iy, faceR * frac, 0, Math.PI * 2); ctx.stroke();
    }
    // Diamond-cut silver-champagne edge chamfer
    ctx.strokeStyle = 'rgba(218, 224, 236, 0.34)';
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.arc(ix, iy, faceR + 0.4, 0, Math.PI * 2); ctx.stroke();

    ctx.font = `700 8.5px ${FONT_UI}`;
    ctx.fillStyle = '#c4ccda';
    ctx.textAlign = 'center';
    ctx.fillText('MASTER VOLUME', ix, iy + ir + 42);
    ctx.font = `600 6.8px ${FONT_MONO}`;
    ctx.fillStyle = 'rgba(176, 188, 206, 0.56)';
    ctx.fillText('MOTORIZED CONTROL', ix, iy + ir + 53);
    ctx.restore();
  }

  _renderStrD2020(ctx, w, h, data, eqGains, trackTitle) {
    const refW = 1120;
    const refH = this.showControls ? 468 : 412;
    const variantKey = `str1|ctrl:${this.showControls ? 1 : 0}`;
    this._sampleStrRta(data);

    const vx = this.showControls ? 152 : 36;
    const vy = 58;
    const vw = this.showControls ? 694 : refW - 72;
    const vh = this.showControls ? 236 : 316;

    const rtaX = vx + 22;
    const rtaY = vy + 66;
    const rtaW = vw - 178;
    const rtaH = vh - 102;
    const infoX = rtaX + rtaW + 20;
    const infoW = vx + vw - infoX - 18;
    const knobCx = 986;
    const knobCy = 178;
    const knobR = 68;

    this._renderWithPlate(
      ctx, w, h, 'hw-sony-str-d2020', refW, refH, false, variantKey,
      (pctx, rx, ry, rw, rh) => {
        // Early-1990s Sony charcoal-anodized brushed aluminum Hi-Fi receiver faceplate
        this._drawChassisWithCheeks(pctx, rx, ry, rw, rh, 'titanium', false);
        const mats = this._ensureMaterials(pctx);
        pctx.save();
        drawRoundedRect(pctx, rx + 2, ry + 2, rw - 4, rh - 4, 2);
        pctx.clip();
        if (mats.obsidian) {
          pctx.globalAlpha = 0.28;
          pctx.fillStyle = mats.obsidian;
          pctx.fillRect(rx, ry, rw, rh);
          pctx.globalAlpha = 1;
        }
        // Horizontal extruded step seam separating upper VFD bay & lower control console
        if (this.showControls) {
          pctx.fillStyle = 'rgba(0,0,0,0.68)';
          pctx.fillRect(rx + 18, 314, rw - 36, 2);
          pctx.fillStyle = 'rgba(255,255,255,0.10)';
          pctx.fillRect(rx + 18, 316, rw - 36, 1);
          // Lower satin-charcoal recessed button console
          pctx.fillStyle = 'rgba(8,10,14,0.34)';
          pctx.fillRect(rx + 22, 326, rw - 44, 96);
          pctx.strokeStyle = 'rgba(255,255,255,0.08)';
          pctx.lineWidth = 1;
          pctx.strokeRect(rx + 22.5, 326.5, rw - 45, 95);
        }
        pctx.restore();

        // Corner dark anodized rack fascia accent pins
        for (const [px, py] of [[rx + 10, ry + 14], [rx + rw - 10, ry + 14], [rx + 10, ry + rh - 14], [rx + rw - 10, ry + rh - 14]]) {
          pctx.fillStyle = '#090b0f';
          pctx.beginPath(); pctx.arc(px, py, 3.2, 0, Math.PI * 2); pctx.fill();
          pctx.strokeStyle = 'rgba(255,255,255,0.16)';
          pctx.lineWidth = 0.7;
          pctx.stroke();
        }

        this._drawHeader(pctx, rx, ry, rw, 'S.F.C. · PRO-LOGIC · DBFB', 'DIGITAL AUDIO/VIDEO CONTROL CENTER', 'STR-D2020');

        // Left power & source indicator rail
        if (this.showControls) {
          pctx.fillStyle = 'rgba(8,10,14,0.52)';
          drawRoundedRect(pctx, 28, vy, 108, vh, 3);
          pctx.fill();
          pctx.strokeStyle = 'rgba(255,255,255,0.09)';
          pctx.lineWidth = 1;
          pctx.strokeRect(28.5, vy + 0.5, 107, vh - 1);

          // Power rocker pill & standby dot
          pctx.fillStyle = '#14171f';
          drawRoundedRect(pctx, 42, vy + 14, 80, 26, 2);
          pctx.fill();
          pctx.fillStyle = 'rgba(255,255,255,0.14)';
          pctx.fillRect(43, vy + 14, 78, 1);
          pctx.fillStyle = '#38f298';
          pctx.fillRect(50, vy + 25, 6, 4);
          pctx.font = `700 8px ${FONT_UI}`;
          pctx.fillStyle = '#c8d2e2';
          pctx.textAlign = 'left';
          pctx.fillText('POWER ON', 62, vy + 30);

          pctx.font = `700 7px ${FONT_MONO}`;
          pctx.fillStyle = 'rgba(182, 194, 214, 0.58)';
          pctx.fillText('FUNCTION', 42, vy + 62);
          pctx.fillStyle = 'rgba(255,255,255,0.10)';
          pctx.fillRect(42, vy + 67, 80, 1);

          for (let i = 0; i < STR_INPUT_SOURCES.length; i++) {
            const sy = vy + 78 + i * 24;
            const active = i === 0;
            pctx.fillStyle = active ? 'rgba(92, 225, 255, 0.16)' : 'rgba(14,17,22,0.72)';
            drawRoundedRect(pctx, 42, sy, 80, 18, 1.5);
            pctx.fill();
            pctx.fillStyle = active ? '#5ce1ff' : '#242a36';
            pctx.fillRect(47, sy + 7, 5, 4);
            pctx.font = `700 7.5px ${FONT_MONO}`;
            pctx.fillStyle = active ? '#e4f8ff' : '#8591a4';
            pctx.fillText(STR_INPUT_SOURCES[i], 58, sy + 11.5);
          }
        }

        // Recessed central smoked-acrylic VFD cavity (hexagonal anode micro-mesh + warm-orange tungsten filaments)
        this._drawVFDWindowStatic(pctx, vx, vy, vw, vh, 'rgba(92,225,255,0.32)', '#03080d');

        // Internal VFD phosphor divider rules
        pctx.fillStyle = 'rgba(92, 225, 255, 0.16)';
        pctx.fillRect(vx + 16, vy + 46, vw - 32, 1);
        pctx.fillRect(infoX - 10, vy + 54, 1, vh - 82);

        // Unlit 16-band x 18-row ice-blue VFD spectrum matrix backdrop (single batched path)
        const colW = rtaW / STR_RTA_BANDS;
        const barW = Math.max(8, Math.floor(colW - 6));
        const stepY = rtaH / STR_RTA_ROWS;
        const segH = Math.max(2, stepY - 2.2);
        pctx.fillStyle = 'rgba(92, 225, 255, 0.055)';
        pctx.beginPath();
        for (let b = 0; b < STR_RTA_BANDS; b++) {
          const bx = Math.round(rtaX + b * colW + (colW - barW) * 0.5);
          for (let r = 0; r < STR_RTA_ROWS; r++) {
            const sy = rtaY + rtaH - (r + 1) * stepY;
            pctx.rect(bx, sy, barW, segH);
          }
        }
        pctx.fill();

        // Frequency axis labels
        pctx.font = `600 7px ${FONT_MONO}`;
        pctx.fillStyle = 'rgba(176, 228, 246, 0.62)';
        pctx.textAlign = 'center';
        for (let b = 0; b < STR_RTA_BANDS; b++) {
          pctx.fillText(STR_RTA_LABELS[b], rtaX + b * colW + colW * 0.5, rtaY + rtaH + 12);
        }

        // Static right-side VFD attenuation & soundfield box frame
        pctx.strokeStyle = 'rgba(92, 225, 255, 0.18)';
        pctx.lineWidth = 1;
        pctx.strokeRect(infoX + 0.5, vy + 62.5, infoW - 1, 66);
        pctx.font = `700 7px ${FONT_MONO}`;
        pctx.fillStyle = 'rgba(92, 225, 255, 0.56)';
        pctx.textAlign = 'left';
        pctx.fillText('MASTER ATTN', infoX + 8, vy + 74);
        pctx.fillText('SOUND FIELD', infoX + 8, vy + 146);

        this._finishVFDGlass(pctx, vx, vy, vw, vh);

        // Large right-hand motorized master volume knob housing
        if (this.showControls) {
          this._drawMotorizedKnobStatic(pctx, knobCx, knobCy, knobR);

          // Lower sculpted DSP pushbuttons + utility keys
          pctx.font = `700 7.2px ${FONT_MONO}`;
          pctx.fillStyle = 'rgba(196, 206, 222, 0.56)';
          pctx.textAlign = 'left';
          pctx.fillText('SOUND FIELD / DIGITAL PROCESSING', 36, 342);
          pctx.textAlign = 'right';
          pctx.fillText('MONITOR / BYPASS', rw - 36, 342);

          const btnY = 352;
          const btnH = 44;
          const dspStart = 36;
          const dspTotalW = 736;
          const dspGap = 10;
          const dspW = (dspTotalW - dspGap * (STR_BUTTONS.length - 1)) / STR_BUTTONS.length;
          for (let i = 0; i < STR_BUTTONS.length; i++) {
            const btn = STR_BUTTONS[i];
            const bx = dspStart + i * (dspW + dspGap);
            this._drawButtonStatic(pctx, bx, btnY, dspW, btnH, btn.label, btn.action, btn.param, 8.2);
          }

          const utilStart = 804;
          const utilTotalW = rw - 36 - utilStart;
          const utilGap = 8;
          const utilW = (utilTotalW - utilGap * (STR_UTIL_BUTTONS.length - 1)) / STR_UTIL_BUTTONS.length;
          for (let i = 0; i < STR_UTIL_BUTTONS.length; i++) {
            const btn = STR_UTIL_BUTTONS[i];
            const bx = utilStart + i * (utilW + utilGap);
            this._drawButtonStatic(pctx, bx, btnY, utilW, btnH, btn.label, btn.action, btn.param, 7.6);
          }

          // Bottom silkscreen technical legend
          pctx.font = `600 7.2px ${FONT_MONO}`;
          pctx.fillStyle = 'rgba(182, 194, 212, 0.44)';
          pctx.textAlign = 'left';
          pctx.fillText('DOLBY PRO-LOGIC SURROUND · 110W + 110W · DIGITAL DELAY', 28, rh - 18);
          pctx.textAlign = 'right';
          pctx.fillText('SONY AUDIO/VIDEO CONTROL CENTER · STR-D2020', rw - 28, rh - 18);
        }

        return { colW, barW, stepY, segH, infoX, infoW };
      },
      (dctx, rx, ry, rw, _rh, extra, effDpr) => {
        const { colW, barW, stepY, segH, infoX, infoW } = extra;
        const sfKey = this._curMasterBypass ? 'off' : (SF_PROFILES[this._curSoundfield] ? this._curSoundfield : 'off');
        const sfLabel = this._curMasterBypass
          ? 'BYPASS'
          : sfKey === 'off'
            ? 'DIRECT'
            : sfKey === 'opera'
              ? 'SURROUND'
              : (SF_PROFILES[sfKey]?.name || 'DIRECT');
        const safeVol = clamp(fin(this.volume, 0.85), 0, 1);
        const attnDb = safeVol <= 0.001 ? null : (20 * Math.log10(Math.max(0.001, safeVol)));
        const attnStr = attnDb === null ? '-∞ dB' : `${Math.abs(attnDb) < 0.05 ? '0.0' : attnDb.toFixed(1)} dB`;

        dctx.save();
        dctx.beginPath();
        dctx.rect(vx + 2, vy + 2, vw - 4, vh - 4);
        dctx.clip();

        // Top VFD dot-matrix alphanumeric SMTC/Track title + status pills
        const titleStr = this._getDisplayTitle(data, trackTitle);
        dctx.font = `700 16px ${FONT_MONO}`;
        dctx.textAlign = 'left';
        dctx.fillStyle = '#d8f6ff';
        dctx.fillText(truncateText(dctx, titleStr, vw - 196), vx + 18, vy + 30);

        const sr = clamp(fin(data?.sampleRate, 48000), 8000, 384000);
        const srStr = sr >= 95000 ? '96 kHz' : sr >= 88000 ? '88.2 kHz' : sr >= 47000 ? '48 kHz' : '44.1 kHz';
        dctx.font = `700 9.5px ${FONT_MONO}`;
        dctx.textAlign = 'right';
        dctx.fillStyle = '#5ce1ff';
        dctx.fillText(`CD · ${srStr}`, vx + vw - 18, vy + 22);
        dctx.fillStyle = this._curMasterBypass ? '#ff453a' : (sfKey === 'off' ? '#38f298' : '#ffb84d');
        dctx.fillText(sfLabel, vx + vw - 18, vy + 38);

        // Soft ice-blue phosphor ambient glow inside VFD when playing
        if (this._energy > 0.04) {
          const vfdGlow = deckPlateCache.getGlowSprite('#5ce1ff', 36, effDpr);
          if (vfdGlow) {
            dctx.save();
            dctx.globalCompositeOperation = 'lighter';
            dctx.globalAlpha = clamp(0.10 + this._energy * 0.22, 0, 0.34);
            dctx.drawImage(vfdGlow.canvas, rtaX + rtaW * 0.5 - vfdGlow.half, rtaY + rtaH * 0.6 - vfdGlow.half, vfdGlow.size * 2.2, vfdGlow.size);
            dctx.restore();
          }
        }

        // 16-Band ice-blue VFD spectrum bars + crimson floating peak-hold segments (batched paths!)
        const hotTipRow = Math.floor(STR_RTA_ROWS * 0.78);
        for (let b = 0; b < STR_RTA_BANDS; b++) {
          this._strLit[b] = clamp(Math.round(fin(this._strBars[b], 0) * STR_RTA_ROWS), 0, STR_RTA_ROWS);
          this._strPk[b] = clamp(Math.round(fin(this._strPeaks[b], 0) * STR_RTA_ROWS) - 1, -1, STR_RTA_ROWS - 1);
        }

        // Ice-blue main spectrum body
        dctx.fillStyle = '#5ce1ff';
        dctx.beginPath();
        for (let b = 0; b < STR_RTA_BANDS; b++) {
          const lit = Math.min(this._strLit[b], hotTipRow);
          if (lit > 0) {
            const bx = Math.round(rtaX + b * colW + (colW - barW) * 0.5);
            dctx.rect(bx, rtaY + rtaH - lit * stepY, barW, lit * stepY - 1.2);
          }
        }
        dctx.fill();

        // Luminous pale-ice upper peak rows
        dctx.fillStyle = '#c4f7ff';
        dctx.beginPath();
        for (let b = 0; b < STR_RTA_BANDS; b++) {
          const lit = this._strLit[b];
          if (lit > hotTipRow) {
            const bx = Math.round(rtaX + b * colW + (colW - barW) * 0.5);
            const hTop = (lit - hotTipRow) * stepY;
            dctx.rect(bx, rtaY + rtaH - lit * stepY, barW, Math.max(1, hTop - 1.2));
          }
        }
        dctx.fill();

        // Crimson floating peak-hold segments
        dctx.fillStyle = '#ff385c';
        dctx.beginPath();
        for (let b = 0; b < STR_RTA_BANDS; b++) {
          const pk = this._strPk[b];
          if (pk >= 0) {
            const bx = Math.round(rtaX + b * colW + (colW - barW) * 0.5);
            dctx.rect(bx, rtaY + rtaH - (pk + 1) * stepY, barW, segH);
          }
        }
        dctx.fill();

        // Crisp dark horizontal VFD anode segment cuts in 1 batched path
        dctx.fillStyle = '#03080d';
        dctx.beginPath();
        for (let r = 0; r < STR_RTA_ROWS; r++) {
          const gapY = rtaY + rtaH - (r + 1) * stepY + segH;
          dctx.rect(rtaX, gapY, rtaW, Math.max(1.1, stepY - segH));
        }
        dctx.fill();

        // Optional compact EQ response line (suppressed when showEqLine === false)
        if (this.showEqLine) {
          const eqMid = rtaY + rtaH - 26;
          dctx.strokeStyle = 'rgba(255, 198, 92, 0.82)';
          dctx.lineWidth = 1.4;
          dctx.beginPath();
          const minL = Math.log10(28);
          const spanL = Math.log10(18000) - minL;
          for (let i = 0; i <= 48; i++) {
            const u = i / 48;
            const db = this._eqGainAtHz(eqGains, Math.pow(10, minL + u * spanL));
            const px = rtaX + u * rtaW;
            const py = eqMid - (db / 14) * 18;
            if (i === 0) dctx.moveTo(px, py); else dctx.lineTo(px, py);
          }
          dctx.stroke();
        }

        // Right-side VFD attenuation readout & active soundfield panel
        dctx.font = `700 22px ${FONT_MONO}`;
        dctx.textAlign = 'right';
        dctx.fillStyle = safeVol >= 0.94 ? '#ff556c' : '#d8f6ff';
        dctx.fillText(attnStr, infoX + infoW - 8, vy + 106);

        dctx.font = `700 10.5px ${FONT_MONO}`;
        dctx.textAlign = 'left';
        dctx.fillStyle = this._curMasterBypass ? '#ff453a' : '#5ce1ff';
        dctx.fillText(sfLabel, infoX + 8, vy + 166);

        dctx.font = `700 7.8px ${FONT_MONO}`;
        dctx.fillStyle = this._curDbfb ? '#ffb84d' : 'rgba(130, 158, 174, 0.30)';
        dctx.fillText('DBFB', infoX + 8, vy + 190);
        dctx.fillStyle = this._curDsee ? '#5ce1ff' : 'rgba(130, 158, 174, 0.30)';
        dctx.fillText('AIR HX', infoX + 48, vy + 190);
        dctx.fillStyle = this._curCalBypass ? '#ff556c' : '#38f298';
        dctx.fillText(this._curCalBypass ? 'CAL BYP' : 'CAL ON', infoX + 8, vy + 206);

        // Dimmer overlay inside glass
        if (this.dimmerIdx > 0) {
          dctx.fillStyle = this.dimmerIdx === 1 ? 'rgba(0,0,0,0.24)' : 'rgba(0,0,0,0.48)';
          dctx.fillRect(vx, vy, vw, vh);
        }
        dctx.restore();

        // Motorized master volume red-LED indicator dot + illuminated pushbutton LEDs
        if (this.showControls) {
          const ang = -1.25 * Math.PI + safeVol * 1.5 * Math.PI;
          const dotR = (knobR - 5) * 0.72;
          const dx = knobCx + Math.cos(ang) * dotR;
          const dy = knobCy + Math.sin(ang) * dotR;
          const ledGlow = deckPlateCache.getGlowSprite('#ff3b30', 12, effDpr);
          if (ledGlow) {
            dctx.save();
            dctx.globalCompositeOperation = 'lighter';
            dctx.globalAlpha = 0.78;
            dctx.drawImage(ledGlow.canvas, dx - ledGlow.half, dy - ledGlow.half, ledGlow.size, ledGlow.size);
            dctx.restore();
          }
          dctx.fillStyle = '#ff2e2e';
          dctx.beginPath(); dctx.arc(dx, dy, 3.6, 0, Math.PI * 2); dctx.fill();
          dctx.fillStyle = '#ffd6d6';
          dctx.beginPath(); dctx.arc(dx - 0.8, dy - 0.8, 1.2, 0, Math.PI * 2); dctx.fill();

          const btnY = 352;
          const btnH = 44;
          const dspStart = 36;
          const dspTotalW = 736;
          const dspGap = 10;
          const dspW = (dspTotalW - dspGap * (STR_BUTTONS.length - 1)) / STR_BUTTONS.length;
          for (let i = 0; i < STR_BUTTONS.length; i++) {
            const btn = STR_BUTTONS[i];
            const bx = dspStart + i * (dspW + dspGap);
            let lit = false;
            if (btn.param === 'off') lit = this._curMasterBypass || this._curSoundfield === 'off';
            else if (btn.kind === 'sf') lit = !this._curMasterBypass && this._curSoundfield === btn.param;
            else if (btn.action === 'dbfb') lit = this._curDbfb;
            this._drawButtonLed(dctx, bx, btnY, dspW, btnH, lit, btn.ledCol, btn.label, 8.2);
          }

          const utilStart = 804;
          const utilTotalW = rw - 36 - utilStart;
          const utilGap = 8;
          const utilW = (utilTotalW - utilGap * (STR_UTIL_BUTTONS.length - 1)) / STR_UTIL_BUTTONS.length;
          for (let i = 0; i < STR_UTIL_BUTTONS.length; i++) {
            const btn = STR_UTIL_BUTTONS[i];
            const bx = utilStart + i * (utilW + utilGap);
            let lit = false;
            if (btn.action === 'dsee') lit = this._curDsee;
            else if (btn.action === 'toggleCalBypass') lit = this._curCalBypass;
            else if (btn.action === 'toggleMasterBypass') lit = this._curMasterBypass;
            this._drawButtonLed(dctx, bx, btnY, utilW, btnH, lit, btn.ledCol, btn.label, 7.6);
          }
        }
      }
    );
  }

  /* ==========================================================================
     DECK 4: Sony 909ES / SEQ-333ES Dual-Chassis Bi-Component VFD Stack
     ========================================================================== */
  _sampleS909Rta(data) {
    const b64 = data?.bands64 && data.bands64.length >= 64 ? data.bands64 : null;
    const spec = data?.specSmooth && data.specSmooth.length >= 64 ? data.specSmooth : null;
    const freqL = data?.freqL && data.freqL.length >= 64 ? data.freqL : null;
    const freqR = data?.freqR && data.freqR.length >= 64 ? data.freqR : null;
    const freq = data?.freqMain && data.freqMain.length >= 64 ? data.freqMain : null;
    const sr = clamp(fin(data?.sampleRate, 48000), 8000, 384000);
    const dt = this._dt;
    const atk = 1 - Math.exp(-dt * 34);
    const rel = 1 - Math.exp(-dt * 10.5);
    const silent = fin(data?.rmsLin, 0) <= 0.00012 && !b64 && !spec && !freq && !freqL && !freqR;

    // Gentle stereo balance skew derived strictly from live L/R dB meters when per-channel FFT is absent
    const dbL = clamp(fin(data?.dbL, -60), -96, 6);
    const dbR = clamp(fin(data?.dbR, -60), -96, 6);
    const balDelta = clamp((dbR - dbL) * 0.03, -0.22, 0.22);
    const gainL = clamp(1 - balDelta, 0.65, 1.25);
    const gainR = clamp(1 + balDelta, 0.65, 1.25);

    const sampleSrc = (src, isFloat, b) => {
      const len = src.length;
      const nyq = sr * 0.5;
      const lo = clamp(Math.floor((RTA_FREQS[b] * 0.78 / nyq) * len), 1, len - 1);
      const hi = clamp(Math.ceil((RTA_FREQS[b] * 1.26 / nyq) * len), lo, len - 1);
      let maxV = 0;
      for (let i = lo; i <= hi; i++) {
        const raw = fin(src[i], 0);
        const v = isFloat ? raw : raw * (1 / 255);
        if (v > maxV) maxV = v;
      }
      return maxV;
    };

    for (let b = 0; b < RTA_BANDS; b++) {
      let tgtL = 0;
      let tgtR = 0;
      if (!silent) {
        if (freqL && freqR) {
          tgtL = sampleSrc(freqL, false, b);
          tgtR = sampleSrc(freqR, false, b);
        } else {
          let base = 0;
          if (spec) base = sampleSrc(spec, true, b);
          else if (freq) base = sampleSrc(freq, false, b);
          if (b64) {
            const b0 = Math.min(63, Math.floor((b / RTA_BANDS) * 64));
            const b1 = Math.min(63, Math.max(b0, Math.floor(((b + 1) / RTA_BANDS) * 64) - 1));
            let maxB = 0;
            for (let k = b0; k <= b1; k++) {
              const bv = fin(b64[k], 0);
              if (bv > maxB) maxB = bv;
            }
            base = (spec || freq) ? (base * 0.58 + clamp(maxB, 0, 1) * 0.42) : maxB;
          }
          const tilt = ((b & 1) === 0 ? -0.025 : 0.025) * clamp(this._energy * 1.4, 0, 1);
          tgtL = base * clamp(gainL - tilt, 0.5, 1.3);
          tgtR = base * clamp(gainR + tilt, 0.5, 1.3);
        }
      }
      tgtL = clamp(tgtL, 0, 1);
      tgtR = clamp(tgtR, 0, 1);

      const curL = fin(this._s909BarsL[b], 0);
      const curR = fin(this._s909BarsR[b], 0);
      const nextL = tgtL > curL ? curL + (tgtL - curL) * atk : curL + (tgtL - curL) * rel;
      const nextR = tgtR > curR ? curR + (tgtR - curR) * atk : curR + (tgtR - curR) * rel;
      this._s909BarsL[b] = nextL < 0.0012 ? 0 : clamp(nextL, 0, 1);
      this._s909BarsR[b] = nextR < 0.0012 ? 0 : clamp(nextR, 0, 1);

      const pkCurL = fin(this._s909PeaksL[b], 0);
      if (this._s909BarsL[b] >= pkCurL) {
        this._s909PeaksL[b] = this._s909BarsL[b];
        this._s909HoldL[b] = 0.56;
      } else {
        this._s909HoldL[b] = Math.max(0, fin(this._s909HoldL[b], 0) - dt);
        if (this._s909HoldL[b] <= 0) {
          const decL = Math.max(this._s909BarsL[b], pkCurL - dt * 0.44);
          this._s909PeaksL[b] = decL < 0.0012 ? 0 : clamp(decL, 0, 1);
        }
      }

      const pkCurR = fin(this._s909PeaksR[b], 0);
      if (this._s909BarsR[b] >= pkCurR) {
        this._s909PeaksR[b] = this._s909BarsR[b];
        this._s909HoldR[b] = 0.56;
      } else {
        this._s909HoldR[b] = Math.max(0, fin(this._s909HoldR[b], 0) - dt);
        if (this._s909HoldR[b] <= 0) {
          const decR = Math.max(this._s909BarsR[b], pkCurR - dt * 0.44);
          this._s909PeaksR[b] = decR < 0.0012 ? 0 : clamp(decR, 0, 1);
        }
      }
    }

    // Lower chassis L/R dB peak bargraph ballistics
    const rawLvL = clamp((dbL + 60) / 60, 0, 1);
    const rawLvR = clamp((dbR + 60) / 60, 0, 1);
    const pkRawL = clamp((clamp(fin(data?.peakHoldL ?? data?.dbPeakL, dbL), -96, 6) + 60) / 60, 0, 1);
    const pkRawR = clamp((clamp(fin(data?.peakHoldR ?? data?.dbPeakR, dbR), -96, 6) + 60) / 60, 0, 1);
    this._s909LvL = clamp(this._s909LvL + (rawLvL - this._s909LvL) * (rawLvL > this._s909LvL ? atk : rel), 0, 1);
    this._s909LvR = clamp(this._s909LvR + (rawLvR - this._s909LvR) * (rawLvR > this._s909LvR ? atk : rel), 0, 1);
    this._s909PeakDbL = clamp(Math.max(pkRawL, fin(this._s909PeakDbL, 0) - dt * 0.28), 0, 1);
    this._s909PeakDbR = clamp(Math.max(pkRawR, fin(this._s909PeakDbR, 0) - dt * 0.28), 0, 1);
  }

  _drawBrassFoot(ctx, x, y, w, h) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    const iw = Math.round(w);
    const ih = Math.round(h);
    ctx.fillStyle = 'rgba(0,0,0,0.68)';
    ctx.fillRect(ix - 2, iy + ih - 2, iw + 4, 4);
    ctx.fillStyle = this._lgrad(ctx, `hbrass:${ix}:${iy}:${iw}`, ix, iy, ix + iw, iy, [
      0.00, '#4f3b1a',
      0.18, '#a68242',
      0.34, '#e5c678',
      0.55, '#b68d43',
      0.82, '#6d5121',
      1.00, '#3d2c11',
    ]);
    drawRoundedRect(ctx, ix, iy, iw, ih, 1.5);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 240, 198, 0.34)';
    ctx.fillRect(ix + 2, iy + 1, Math.max(2, iw - 4), 1);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.fillRect(ix, iy + ih - 2, iw, 2);
  }

  _drawS909ChassisPlate(ctx, rx, ry, rw, rh, mats, obsPat, keyTag) {
    // Outer gunmetal trim frame + mahogany ES side cheeks contained strictly inside [rx, rx + rw]
    const cheekW = this.showControls ? 22 : 12;
    const bodyX = rx + cheekW;
    const bodyW = rw - cheekW * 2;

    ctx.fillStyle = '#050608';
    drawRoundedRect(ctx, rx, ry, rw, rh, 3);
    ctx.fill();

    for (let side = 0; side < 2; side++) {
      const sx = side === 0 ? rx : rx + rw - cheekW;
      ctx.save();
      drawRoundedRect(ctx, sx, ry + 1, cheekW, rh - 2, 2);
      ctx.clip();
      ctx.fillStyle = mats.rosewood || '#3a1a0f';
      ctx.fillRect(sx, ry + 1, cheekW, rh - 2);
      ctx.fillStyle = this._lgrad(ctx, `hs909wood:${keyTag}:${side}:${sx}`, sx, ry, sx + cheekW, ry, side === 0
        ? [0, 'rgba(0,0,0,0.52)', 0.22, 'rgba(255,222,188,0.18)', 0.62, 'rgba(72,28,12,0.08)', 1, 'rgba(0,0,0,0.74)']
        : [0, 'rgba(0,0,0,0.74)', 0.38, 'rgba(72,28,12,0.08)', 0.78, 'rgba(255,222,188,0.18)', 1, 'rgba(0,0,0,0.52)']);
      ctx.fillRect(sx, ry + 1, cheekW, rh - 2);
      // Gunmetal outer edge trim pinstripe
      ctx.fillStyle = 'rgba(130, 140, 158, 0.28)';
      ctx.fillRect(side === 0 ? sx : sx + cheekW - 2, ry + 1, 2, rh - 2);
      ctx.fillStyle = 'rgba(255, 224, 186, 0.22)';
      ctx.fillRect(sx, ry + 1, cheekW, 1.2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.68)';
      ctx.fillRect(sx, ry + rh - 2.5, cheekW, 1.5);
      ctx.restore();

      const seamX = side === 0 ? bodyX - 2 : bodyX + bodyW;
      ctx.fillStyle = '#030406';
      ctx.fillRect(seamX, ry, 2, rh);
    }

    // Brushed obsidian-aluminum extruded main faceplate
    ctx.save();
    drawRoundedRect(ctx, bodyX, ry, bodyW, rh, 2.5);
    ctx.clip();
    ctx.fillStyle = mats.obsidian || '#151820';
    ctx.fillRect(bodyX, ry, bodyW, rh);
    if (obsPat) {
      ctx.globalAlpha = 0.24;
      ctx.fillStyle = obsPat;
      ctx.fillRect(bodyX, ry, bodyW, rh);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = this._lgrad(ctx, `hs909face:${keyTag}:${ry}:${rh}`, bodyX, ry, bodyX, ry + rh, [
      0, 'rgba(255,255,255,0.08)', 0.14, 'rgba(255,255,255,0.015)', 0.72, 'rgba(0,0,0,0.22)', 1, 'rgba(0,0,0,0.48)',
    ]);
    ctx.fillRect(bodyX, ry, bodyW, rh);

    // Champagne-gold chamfered top highlight & dark lower bevel
    ctx.fillStyle = 'rgba(232, 202, 138, 0.34)';
    ctx.fillRect(bodyX, ry, bodyW, 1.4);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.76)';
    ctx.fillRect(bodyX, ry + rh - 2, bodyW, 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(bodyX, ry, 1, rh);
    ctx.fillRect(bodyX + bodyW - 1, ry, 1, rh);
    ctx.restore();

    // Recessed corner anodized rack fascia pins
    for (const [px, py] of [
      [bodyX + 10, ry + 13], [bodyX + bodyW - 10, ry + 13],
      [bodyX + 10, ry + rh - 13], [bodyX + bodyW - 10, ry + rh - 13],
    ]) {
      ctx.fillStyle = '#07090d';
      ctx.beginPath(); ctx.arc(px, py, 2.8, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(230, 200, 132, 0.24)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
    return { bodyX, bodyW };
  }

  _drawS909KnobStatic(ctx, cx, cy, r) {
    const ix = Math.round(cx);
    const iy = Math.round(cy);
    const ir = Math.round(r);
    this._addHit(ix - ir - 12, iy - ir - 12, (ir + 12) * 2, (ir + 12) * 2, 'volKnob', 0, 'MASTER VOLUME');

    ctx.save();
    ctx.fillStyle = '#06080c';
    ctx.beginPath(); ctx.arc(ix, iy, ir + 15, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    const startA = -1.25 * Math.PI;
    const spanA = 1.5 * Math.PI;
    const ticks = [[0, '∞'], [0.35, '-20'], [0.62, '-10'], [0.85, '-3'], [1, '0dB']];
    ctx.strokeStyle = 'rgba(216, 226, 242, 0.44)';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    for (let t = 0; t <= 16; t++) {
      const a = startA + (t / 16) * spanA;
      const major = (t & 3) === 0;
      const r0 = ir + 5.5;
      const r1 = ir + (major ? 11.5 : 8.5);
      ctx.moveTo(ix + Math.cos(a) * r0, iy + Math.sin(a) * r0);
      ctx.lineTo(ix + Math.cos(a) * r1, iy + Math.sin(a) * r1);
    }
    ctx.stroke();

    ctx.font = `700 6.8px ${FONT_MONO}`;
    ctx.fillStyle = '#9aa6b8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < ticks.length; i++) {
      const [u, txt] = ticks[i];
      const a = startA + u * spanA;
      ctx.fillText(txt, ix + Math.cos(a) * (ir + 21.5), iy + Math.sin(a) * (ir + 21.5));
    }
    ctx.textBaseline = 'alphabetic';

    // Cast shadow + knurled anodized barrel
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.beginPath(); ctx.arc(ix + 2.5, iy + 5, ir + 2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#10131a';
    ctx.beginPath(); ctx.arc(ix, iy, ir + 2, 0, Math.PI * 2); ctx.fill();

    const flutes = 40;
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (let f = 0; f < flutes; f++) {
      const fa = (f / flutes) * Math.PI * 2;
      if (Math.cos(fa + 0.75) >= 0) {
        ctx.moveTo(ix + Math.cos(fa) * (ir - 3.2), iy + Math.sin(fa) * (ir - 3.2));
        ctx.lineTo(ix + Math.cos(fa) * (ir + 0.5), iy + Math.sin(fa) * (ir + 0.5));
      }
    }
    ctx.stroke();

    const faceR = Math.max(8, ir - 4.2);
    const conic = this._cgrad(ctx, `hs909vol:${ix}:${iy}`, ix, iy, -0.7, [
      0.00, '#272c36', 0.16, '#485061', 0.34, '#14171e', 0.50, '#242933',
      0.68, '#414858', 0.84, '#12151b', 1.00, '#272c36',
    ]);
    ctx.fillStyle = conic || this._lgrad(ctx, `hs909voll:${ix}:${iy}:${ir}`, ix - faceR, iy - faceR, ix + faceR, iy + faceR, [
      0, '#464e5f', 0.5, '#20242d', 1, '#0e1116',
    ]);
    ctx.beginPath(); ctx.arc(ix, iy, faceR, 0, Math.PI * 2); ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 0.65;
    for (const frac of [0.34, 0.58, 0.80]) {
      ctx.beginPath(); ctx.arc(ix, iy, faceR * frac, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(226, 194, 122, 0.42)';
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.arc(ix, iy, faceR + 0.4, 0, Math.PI * 2); ctx.stroke();

    ctx.font = `700 7.4px ${FONT_UI}`;
    ctx.fillStyle = '#c4ccda';
    ctx.textAlign = 'center';
    ctx.fillText('MASTER VOLUME', ix, iy + ir + 30);
    ctx.restore();
  }

  _renderSony909EsStack(ctx, w, h, data, eqGains, trackTitle) {
    const refW = 1120;
    const refH = this.showControls ? 584 : 504;
    const variantKey = `s909v1|ctrl:${this.showControls ? 1 : 0}`;
    this._sampleS909Rta(data);

    const cheekW = this.showControls ? 22 : 12;
    const bodyX = cheekW;
    const bodyW = refW - cheekW * 2;

    // Upper Chassis: SEQ-333ES Digital Spectrum Equalizer
    const uY = 0;
    const uH = this.showControls ? 256 : 244;
    const uvx = bodyX + 26;
    const uvy = uY + 50;
    const uvw = bodyW - 52;
    const uvh = uH - 68;

    const specX = uvx + 20;
    const specY = uvy + 34;
    const specW = Math.round(uvw * 0.58);
    const specH = uvh - 56;

    const eqSepX = specX + specW + 18;
    const eqX = eqSepX + 18;
    const eqW = uvx + uvw - eqX - 20;
    const eqY = uvy + 38;
    const eqH = uvh - 66;

    // Keep drag bay exact across warm deckPlateCache hits
    this._eqDragBay.x = eqX;
    this._eqDragBay.y = eqY;
    this._eqDragBay.w = eqW;
    this._eqDragBay.h = eqH;

    // Inter-chassis shadow recess
    const gapY = uY + uH;
    const gapH = 14;

    // Lower Chassis: TA-F / SDP 909ES Integrated DSP Amplifier
    const lY = gapY + gapH;
    const lH = refH - lY - 12;
    const lvx = bodyX + 26;
    const lvy = lY + 50;
    const lvw = this.showControls ? bodyW - 252 : bodyW - 52;
    const lvh = this.showControls ? 140 : lH - 68;
    const knobCx = bodyX + bodyW - 114;
    const knobCy = lvy + 62;
    const knobR = 44;

    const sRows = 18;

    this._renderWithPlate(
      ctx, w, h, 'hw-sony-909es-stack', refW, refH, false, variantKey,
      (pctx, rx, ry, rw, rh) => {
        const mats = this._ensureMaterials(pctx);
        const obsPat = getSurfacePattern(pctx, 'brushed-obsidian');

        // Inter-chassis recessed shadow bridge + machined brass isolation feet between components
        pctx.fillStyle = '#030406';
        pctx.fillRect(bodyX + 10, gapY, bodyW - 20, gapH);
        this._drawBrassFoot(pctx, bodyX + 54, gapY + 1, 66, gapH - 2);
        this._drawBrassFoot(pctx, bodyX + 220, gapY + 1, 52, gapH - 2);
        this._drawBrassFoot(pctx, bodyX + bodyW - 272, gapY + 1, 52, gapH - 2);
        this._drawBrassFoot(pctx, bodyX + bodyW - 120, gapY + 1, 66, gapH - 2);

        // Lower chassis reference machined brass isolation feet
        const footY = lY + lH;
        this._drawBrassFoot(pctx, bodyX + 52, footY, 82, 10);
        this._drawBrassFoot(pctx, bodyX + 230, footY, 64, 10);
        this._drawBrassFoot(pctx, bodyX + bodyW - 294, footY, 64, 10);
        this._drawBrassFoot(pctx, bodyX + bodyW - 134, footY, 82, 10);

        // ---- Upper Chassis Plate: SEQ-333ES ----
        this._drawS909ChassisPlate(pctx, rx, uY, rw, uH, mats, obsPat, 'up');
        this._drawHeader(pctx, bodyX, uY, bodyW, 'DIGITAL SPECTRUM · GRAPHIC EQ', 'DUAL-CHANNEL 14-BAND VFD ANALYZER', 'SEQ-333ES');

        // Recessed smoked-acrylic dual-display VFD cavity (hex anode mesh + tungsten filaments)
        this._drawVFDWindowStatic(pctx, uvx, uvy, uvw, uvh, 'rgba(92,225,255,0.32)', '#03070b');

        pctx.fillStyle = 'rgba(92, 225, 255, 0.16)';
        pctx.fillRect(uvx + 14, uvy + 24, uvw - 28, 1);
        pctx.fillRect(eqSepX, uvy + 28, 1, uvh - 38);

        // Left bay: unlit 14-band dual-channel (L/R) VFD segment matrices in 1 batched path
        const colW = specW / RTA_BANDS;
        const barW = Math.max(5, Math.floor((colW - 8) * 0.5));
        const pairGap = 2;
        const stepY = specH / sRows;
        const segH = Math.max(2, stepY - 2.0);
        pctx.fillStyle = 'rgba(92, 225, 255, 0.055)';
        pctx.beginPath();
        for (let b = 0; b < RTA_BANDS; b++) {
          const lx = Math.round(specX + b * colW + (colW - (barW * 2 + pairGap)) * 0.5);
          const rxBar = lx + barW + pairGap;
          for (let r = 0; r < sRows; r++) {
            const sy = specY + specH - (r + 1) * stepY;
            pctx.rect(lx, sy, barW, segH);
            pctx.rect(rxBar, sy, barW, segH);
          }
        }
        pctx.fill();

        // Frequency axis labels under dual-channel spectrum
        pctx.font = `600 7px ${FONT_MONO}`;
        pctx.fillStyle = 'rgba(176, 228, 246, 0.62)';
        pctx.textAlign = 'center';
        for (let b = 0; b < RTA_BANDS; b++) {
          pctx.fillText(RTA_LABELS[b], specX + b * colW + colW * 0.5, specY + specH + 12);
        }

        // Right bay: baked 5-band interactive Graphic EQ graticule (+12 / 0 / -12 dB)
        const dbTicks = [12, 6, 0, -6, -12];
        for (let i = 0; i < dbTicks.length; i++) {
          const dbv = dbTicks[i];
          const gy = eqY + ((12 - dbv) / 24) * eqH;
          pctx.fillStyle = dbv === 0 ? 'rgba(255, 200, 92, 0.34)' : 'rgba(92, 225, 255, 0.12)';
          pctx.fillRect(eqX, Math.round(gy), eqW, dbv === 0 ? 1 : 0.8);
          pctx.font = `600 6.5px ${FONT_MONO}`;
          pctx.fillStyle = dbv === 0 ? 'rgba(255, 212, 128, 0.72)' : 'rgba(148, 202, 218, 0.50)';
          pctx.textAlign = 'right';
          pctx.fillText(dbv > 0 ? `+${dbv}` : String(dbv), eqX - 3, gy + 2.5);
        }

        const eqColW = eqW / 5;
        for (let b = 0; b < 5; b++) {
          const bx = eqX + (b + 0.5) * eqColW;
          pctx.fillStyle = 'rgba(92, 225, 255, 0.10)';
          pctx.fillRect(Math.round(bx), eqY, 1, eqH);
          pctx.font = `700 7.2px ${FONT_MONO}`;
          pctx.fillStyle = 'rgba(182, 230, 246, 0.72)';
          pctx.textAlign = 'center';
          pctx.fillText(S909_EQ_LABELS[b], bx, eqY + eqH + 14);
          // Register interactive vertical drag lane hit region per EQ band
          this._addHit(eqX + b * eqColW, eqY - 8, eqColW, eqH + 16, 'eqBandDrag', b, `EQ ${S909_EQ_LABELS[b]} Hz`);
        }

        pctx.font = `700 7.2px ${FONT_MONO}`;
        pctx.fillStyle = 'rgba(92, 225, 255, 0.66)';
        pctx.textAlign = 'left';
        pctx.fillText('DUAL-CHANNEL RTA · L (CYAN) / R (TEAL) · PEAK HOLD', specX, uvy + 16);
        pctx.fillStyle = 'rgba(255, 200, 92, 0.78)';
        pctx.fillText('5-BAND GRAPHIC EQ · DRAG NODES (±12 dB)', eqX, uvy + 16);

        this._finishVFDGlass(pctx, uvx, uvy, uvw, uvh);

        // ---- Lower Chassis Plate: TA-F / SDP 909ES ----
        this._drawS909ChassisPlate(pctx, rx, lY, rw, lH, mats, obsPat, 'lo');
        this._drawHeader(pctx, bodyX, lY, bodyW, 'INTEGRATED DSP AMPLIFIER · ES', 'BI-COMPONENT REFERENCE STACK', 'TA-F / SDP 909ES');

        // Lower VFD cavity
        this._drawVFDWindowStatic(pctx, lvx, lvy, lvw, lvh, 'rgba(92,225,255,0.32)', '#03080d');
        pctx.fillStyle = 'rgba(92, 225, 255, 0.16)';
        pctx.fillRect(lvx + 16, lvy + 34, lvw - 32, 1);
        pctx.fillRect(lvx + 16, lvy + 74, lvw - 32, 1);

        // Unlit 36-segment L/R peak bargraph backdrop inside lower VFD
        const mBarX = lvx + 46;
        const mBarW = lvw - 178;
        const mSegs = 36;
        const mSegStep = mBarW / mSegs;
        const mSegW = Math.max(2, mSegStep - 1.6);
        const mBarYL = lvy + 88;
        const mBarYR = lvy + 111;
        const mBarH = 14;
        pctx.fillStyle = 'rgba(92, 225, 255, 0.06)';
        pctx.beginPath();
        for (let s = 0; s < mSegs; s++) {
          const sx = mBarX + s * mSegStep;
          pctx.rect(sx, mBarYL, mSegW, mBarH);
          pctx.rect(sx, mBarYR, mSegW, mBarH);
        }
        pctx.fill();

        pctx.font = `700 9.5px ${FONT_MONO}`;
        pctx.fillStyle = '#5ce1ff';
        pctx.textAlign = 'left';
        pctx.fillText('L', lvx + 20, mBarYL + 11);
        pctx.fillText('R', lvx + 20, mBarYR + 11);

        this._finishVFDGlass(pctx, lvx, lvy, lvw, lvh);

        // Lower chassis controls: motorized master volume dial + 8 tactile actuators
        if (this.showControls) {
          this._drawS909KnobStatic(pctx, knobCx, knobCy, knobR);

          const bayX = bodyX + 26;
          const bayY = lY + 206;
          const bayW = bodyW - 52;
          const bayH = 74;
          pctx.fillStyle = 'rgba(8, 10, 14, 0.42)';
          pctx.fillRect(bayX, bayY, bayW, bayH);
          pctx.strokeStyle = 'rgba(255,255,255,0.08)';
          pctx.lineWidth = 1;
          pctx.strokeRect(bayX + 0.5, bayY + 0.5, bayW - 1, bayH - 1);

          pctx.font = `700 7px ${FONT_MONO}`;
          pctx.fillStyle = 'rgba(196, 206, 222, 0.56)';
          pctx.textAlign = 'left';
          pctx.fillText('ACOUSTIC SOUND FIELD / DIGITAL PROCESSING', bayX + 12, bayY + 13);
          pctx.textAlign = 'right';
          pctx.fillText('BINAURAL CROSSFEED & DIRECT MONITOR', bayX + bayW - 12, bayY + 13);

          const btnY = bayY + 21;
          const btnH = 44;
          let bx = bayX + 12;
          const btnGap = 8;
          for (let i = 0; i < S909_BUTTONS.length; i++) {
            const btn = S909_BUTTONS[i];
            const fsz = btn.label.length > 12 ? 7.3 : 8.0;
            this._drawButtonStatic(pctx, bx, btnY, btn.w, btnH, btn.label, btn.action, btn.param, fsz);
            bx += btn.w + btnGap;
          }

          pctx.font = `600 7px ${FONT_MONO}`;
          pctx.fillStyle = 'rgba(182, 194, 212, 0.44)';
          pctx.textAlign = 'left';
          pctx.fillText('BI-COMPONENT ES REFERENCE · SEQ-333ES + TA-F / SDP 909ES · 24-BIT / 48 kHz', bodyX + 28, lY + lH - 10);
          pctx.textAlign = 'right';
          pctx.fillText('MACHINED BRASS ISOLATION · MAHOGANY SIDE CHEEKS', bodyX + bodyW - 28, lY + lH - 10);
        }

        return { colW, barW, pairGap, stepY, segH, eqColW, mBarX, mBarW, mSegs, mSegStep, mSegW, mBarYL, mBarYR, mBarH };
      },
      (dctx, _rx, _ry, _rw, _rh, extra, effDpr) => {
        const { colW, barW, pairGap, stepY, segH, eqColW, mBarX, mBarW, mSegs, mSegStep, mSegW, mBarYL, mBarYR, mBarH } = extra;
        const sfKey = this._curMasterBypass ? 'off' : (SF_PROFILES[this._curSoundfield] ? this._curSoundfield : 'off');
        const sfLabel = this._curMasterBypass ? 'A/B DRY BYPASS' : (SF_PROFILES[sfKey]?.name || 'DIRECT');
        const cfMode = this._curCrossfeedMode === 'monitors-60'
          ? 'monitors-60'
          : this._curCrossfeedMode === 'nearfield-45'
            ? 'nearfield-45'
            : 'off';
        const cfBadge = cfMode === 'monitors-60' ? 'X-FEED 60°' : cfMode === 'nearfield-45' ? 'X-FEED 45°' : 'X-FEED OFF';
        const safeVol = clamp(fin(this.volume, 0.85), 0, 1);
        const attnDb = safeVol <= 0.001 ? null : (20 * Math.log10(Math.max(0.001, safeVol)));
        const attnStr = attnDb === null ? '-∞ dB' : `${Math.abs(attnDb) < 0.05 ? '0.0' : attnDb.toFixed(1)} dB`;
        const dbL = clamp(fin(data?.dbL, -96), -96, 6);
        const dbR = clamp(fin(data?.dbR, -96), -96, 6);
        const sr = clamp(fin(data?.sampleRate, 48000), 8000, 384000);
        const srStr = sr >= 95000 ? '96 kHz' : sr >= 88000 ? '88.2 kHz' : sr >= 47000 ? '48 kHz' : '44.1 kHz';

        // ---- Upper VFD Stage 2 Dynamic Draw (SEQ-333ES) ----
        dctx.save();
        dctx.beginPath();
        dctx.rect(uvx + 2, uvy + 2, uvw - 4, uvh - 4);
        dctx.clip();

        if (this._energy > 0.04) {
          const glow = deckPlateCache.getGlowSprite('#5ce1ff', 32, effDpr);
          if (glow) {
            dctx.save();
            dctx.globalCompositeOperation = 'lighter';
            dctx.globalAlpha = clamp(0.10 + this._energy * 0.20, 0, 0.30);
            dctx.drawImage(glow.canvas, specX + specW * 0.5 - glow.half, specY + specH * 0.62 - glow.half, glow.size * 2.1, glow.size);
            dctx.restore();
          }
        }

        const hotRow = Math.floor(sRows * 0.78);
        for (let b = 0; b < RTA_BANDS; b++) {
          this._s909LitL[b] = clamp(Math.round(fin(this._s909BarsL[b], 0) * sRows), 0, sRows);
          this._s909LitR[b] = clamp(Math.round(fin(this._s909BarsR[b], 0) * sRows), 0, sRows);
          this._s909PkL[b] = clamp(Math.round(fin(this._s909PeaksL[b], 0) * sRows) - 1, -1, sRows - 1);
          this._s909PkR[b] = clamp(Math.round(fin(this._s909PeaksR[b], 0) * sRows) - 1, -1, sRows - 1);
        }

        // Left channel ice-cyan bars
        dctx.fillStyle = '#5ce1ff';
        dctx.beginPath();
        for (let b = 0; b < RTA_BANDS; b++) {
          const lit = Math.min(this._s909LitL[b], hotRow);
          if (lit > 0) {
            const lx = Math.round(specX + b * colW + (colW - (barW * 2 + pairGap)) * 0.5);
            dctx.rect(lx, specY + specH - lit * stepY, barW, lit * stepY - 1.0);
          }
        }
        dctx.fill();

        // Right channel aqua-teal bars
        dctx.fillStyle = '#38f2b8';
        dctx.beginPath();
        for (let b = 0; b < RTA_BANDS; b++) {
          const lit = Math.min(this._s909LitR[b], hotRow);
          if (lit > 0) {
            const rxBar = Math.round(specX + b * colW + (colW - (barW * 2 + pairGap)) * 0.5) + barW + pairGap;
            dctx.rect(rxBar, specY + specH - lit * stepY, barW, lit * stepY - 1.0);
          }
        }
        dctx.fill();

        // Warm amber upper phosphor rows (both channels batched)
        dctx.fillStyle = '#ffb84d';
        dctx.beginPath();
        for (let b = 0; b < RTA_BANDS; b++) {
          const baseX = Math.round(specX + b * colW + (colW - (barW * 2 + pairGap)) * 0.5);
          if (this._s909LitL[b] > hotRow) {
            const hTop = (this._s909LitL[b] - hotRow) * stepY;
            dctx.rect(baseX, specY + specH - this._s909LitL[b] * stepY, barW, Math.max(1, hTop - 1.0));
          }
          if (this._s909LitR[b] > hotRow) {
            const hTop = (this._s909LitR[b] - hotRow) * stepY;
            dctx.rect(baseX + barW + pairGap, specY + specH - this._s909LitR[b] * stepY, barW, Math.max(1, hTop - 1.0));
          }
        }
        dctx.fill();

        // Crimson floating peak-hold ticks
        dctx.fillStyle = '#ff385c';
        dctx.beginPath();
        for (let b = 0; b < RTA_BANDS; b++) {
          const baseX = Math.round(specX + b * colW + (colW - (barW * 2 + pairGap)) * 0.5);
          if (this._s909PkL[b] >= 0) dctx.rect(baseX, specY + specH - (this._s909PkL[b] + 1) * stepY, barW, segH);
          if (this._s909PkR[b] >= 0) dctx.rect(baseX + barW + pairGap, specY + specH - (this._s909PkR[b] + 1) * stepY, barW, segH);
        }
        dctx.fill();

        // Horizontal anode gap cut mask
        dctx.fillStyle = '#03070b';
        dctx.beginPath();
        for (let r = 0; r < sRows; r++) {
          const gapR = specY + specH - (r + 1) * stepY + segH;
          dctx.rect(specX, gapR, specW, Math.max(1.0, stepY - segH));
        }
        dctx.fill();

        // Interactive 5-Band Graphic EQ curve & draggable nodes
        const eqMidY = eqY + eqH * 0.5;
        const eqMinL = Math.log10(28);
        const eqSpanL = Math.log10(18000) - eqMinL;
        dctx.beginPath();
        dctx.moveTo(eqX, eqMidY);
        for (let i = 0; i <= 48; i++) {
          const u = i / 48;
          const hz = Math.pow(10, eqMinL + u * eqSpanL);
          const db = clamp(this._eqGainAtHz(this._curEqGains, hz), -12, 12);
          dctx.lineTo(eqX + u * eqW, eqMidY - (db / 12) * (eqH * 0.5));
        }
        dctx.lineTo(eqX + eqW, eqMidY);
        dctx.closePath();
        dctx.fillStyle = 'rgba(255, 200, 92, 0.14)';
        dctx.fill();

        dctx.strokeStyle = '#ffc85c';
        dctx.lineWidth = 2.0;
        dctx.beginPath();
        for (let i = 0; i <= 48; i++) {
          const u = i / 48;
          const hz = Math.pow(10, eqMinL + u * eqSpanL);
          const db = clamp(this._eqGainAtHz(this._curEqGains, hz), -12, 12);
          const px = eqX + u * eqW;
          const py = eqMidY - (db / 12) * (eqH * 0.5);
          if (i === 0) dctx.moveTo(px, py); else dctx.lineTo(px, py);
        }
        dctx.stroke();

        // 5 Draggable EQ Nodes
        for (let b = 0; b < 5; b++) {
          const db = clamp(fin(this._curEqGains[b], 0), -12, 12);
          const nx = eqX + (b + 0.5) * eqColW;
          const ny = eqMidY - (db / 12) * (eqH * 0.5);
          const activeDrag = this.dragHitIdx >= 0 && this.hits[this.dragHitIdx]?.action === 'eqBandDrag' && this.hits[this.dragHitIdx]?.param === b;
          const activeHover = this.hoverIdx >= 0 && this.hits[this.hoverIdx]?.action === 'eqBandDrag' && this.hits[this.hoverIdx]?.param === b;

          dctx.fillStyle = activeDrag || activeHover ? 'rgba(255, 210, 110, 0.36)' : 'rgba(92, 225, 255, 0.20)';
          dctx.beginPath(); dctx.arc(nx, ny, activeDrag ? 9.5 : 7.5, 0, Math.PI * 2); dctx.fill();
          dctx.fillStyle = '#07111a';
          dctx.beginPath(); dctx.arc(nx, ny, 4.8, 0, Math.PI * 2); dctx.fill();
          dctx.strokeStyle = activeDrag || activeHover ? '#fff1c2' : '#ffc85c';
          dctx.lineWidth = 1.6;
          dctx.beginPath(); dctx.arc(nx, ny, 4.8, 0, Math.PI * 2); dctx.stroke();
          dctx.fillStyle = activeDrag ? '#ffffff' : '#ffe3a0';
          dctx.beginPath(); dctx.arc(nx, ny, 1.8, 0, Math.PI * 2); dctx.fill();

          if (Math.abs(db) >= 0.1 || activeDrag || activeHover) {
            dctx.font = `700 6.8px ${FONT_MONO}`;
            dctx.fillStyle = '#ffe9b8';
            dctx.textAlign = 'center';
            const ty = db >= 0 ? Math.max(eqY + 9, ny - 10) : Math.min(eqY + eqH - 4, ny + 15);
            dctx.fillText(`${db >= 0 ? '+' : ''}${db.toFixed(1)}`, nx, ty);
          }
        }

        if (this.dimmerIdx > 0) {
          dctx.fillStyle = this.dimmerIdx === 1 ? 'rgba(0,0,0,0.24)' : 'rgba(0,0,0,0.48)';
          dctx.fillRect(uvx, uvy, uvw, uvh);
        }
        dctx.restore();

        // ---- Lower VFD Stage 2 Dynamic Draw (TA-F / SDP 909ES) ----
        dctx.save();
        dctx.beginPath();
        dctx.rect(lvx + 2, lvy + 2, lvw - 4, lvh - 4);
        dctx.clip();

        const titleStr = this._getDisplayTitle(data, trackTitle);
        dctx.font = `700 14.5px ${FONT_MONO}`;
        dctx.textAlign = 'left';
        dctx.fillStyle = '#d8f6ff';
        dctx.fillText(truncateText(dctx, titleStr, lvw - 154), lvx + 18, lvy + 23);

        dctx.font = `700 9px ${FONT_MONO}`;
        dctx.textAlign = 'right';
        dctx.fillStyle = this._curMasterBypass ? '#ff5738' : '#5ce1ff';
        dctx.fillText(this._curMasterBypass ? 'A/B DRY' : `PCM · ${srStr}`, lvx + lvw - 18, lvy + 22);

        // Middle status bar: Soundfield profile, Crossfeed badge, DBFB, AIR HX, CAL, Master Vol dB
        dctx.textAlign = 'left';
        dctx.font = `700 11px ${FONT_MONO}`;
        dctx.fillStyle = this._curMasterBypass ? '#ff5738' : (sfKey === 'off' ? '#38f298' : '#5ce1ff');
        dctx.fillText(sfLabel, lvx + 18, lvy + 58);

        // Binaural Crossfeed VFD pill badge
        const cfX = lvx + 186;
        const cfCol = cfMode === 'monitors-60' ? '#4cf2dc' : cfMode === 'nearfield-45' ? '#ffb84d' : 'rgba(130, 158, 174, 0.36)';
        dctx.fillStyle = cfMode === 'off' ? 'rgba(14, 24, 30, 0.45)' : (cfMode === 'monitors-60' ? 'rgba(76, 242, 220, 0.14)' : 'rgba(255, 184, 77, 0.16)');
        drawRoundedRect(dctx, cfX, lvy + 45, 92, 19, 2);
        dctx.fill();
        dctx.strokeStyle = cfCol;
        dctx.lineWidth = 1;
        dctx.strokeRect(cfX + 0.5, lvy + 45.5, 91, 18);
        dctx.font = `700 8.5px ${FONT_MONO}`;
        dctx.textAlign = 'center';
        dctx.fillStyle = cfCol;
        dctx.fillText(cfBadge, cfX + 46, lvy + 57.5);

        dctx.textAlign = 'left';
        dctx.font = `700 8.8px ${FONT_MONO}`;
        dctx.fillStyle = this._curDbfb ? '#ffb84d' : 'rgba(130, 158, 174, 0.32)';
        dctx.fillText('DBFB', cfX + 108, lvy + 58);
        dctx.fillStyle = this._curDsee ? '#5ce1ff' : 'rgba(130, 158, 174, 0.32)';
        dctx.fillText('AIR HX', cfX + 152, lvy + 58);
        dctx.fillStyle = this._curCalBypass ? '#ff5738' : '#38f298';
        dctx.fillText(this._curCalBypass ? 'CAL BYP' : 'CAL ON', cfX + 206, lvy + 58);

        dctx.textAlign = 'right';
        dctx.font = `700 18.5px ${FONT_MONO}`;
        dctx.fillStyle = safeVol >= 0.94 ? '#ff556c' : '#d8f6ff';
        dctx.fillText(attnStr, lvx + lvw - 18, lvy + 60);

        // Live segmented L/R dB peak bargraphs
        const drawLowerBar = (y0, lv, pk) => {
          const lit = clamp(Math.round(fin(lv, 0) * mSegs), 0, mSegs);
          const pkIdx = clamp(Math.round(fin(pk, 0) * mSegs) - 1, -1, mSegs - 1);
          const cyanEnd = Math.min(lit, 27);
          const ambEnd = Math.min(lit, 33);
          if (cyanEnd > 0) {
            dctx.fillStyle = '#5ce1ff';
            dctx.fillRect(mBarX, y0, Math.max(1, cyanEnd * mSegStep - 1.4), mBarH);
          }
          if (lit > 27) {
            dctx.fillStyle = '#ffb84d';
            dctx.fillRect(mBarX + 27 * mSegStep, y0, Math.max(1, (ambEnd - 27) * mSegStep - 1.4), mBarH);
          }
          if (lit > 33) {
            dctx.fillStyle = '#ff385c';
            dctx.fillRect(mBarX + 33 * mSegStep, y0, Math.max(1, (lit - 33) * mSegStep - 1.4), mBarH);
          }
          if (pkIdx >= 0) {
            dctx.fillStyle = pkIdx >= 33 ? '#ff385c' : pkIdx >= 27 ? '#ffe082' : '#d6fff9';
            dctx.fillRect(mBarX + pkIdx * mSegStep, y0, mSegW, mBarH);
          }
          dctx.fillStyle = '#03080d';
          dctx.beginPath();
          for (let s = 1; s < mSegs; s++) {
            dctx.rect(mBarX + s * mSegStep - 1.6, y0, 1.6, mBarH);
          }
          dctx.fill();
        };

        drawLowerBar(mBarYL, this._s909LvL, this._s909PeakDbL);
        drawLowerBar(mBarYR, this._s909LvR, this._s909PeakDbR);

        dctx.font = `700 8.8px ${FONT_MONO}`;
        dctx.textAlign = 'right';
        dctx.fillStyle = '#a8f0ff';
        dctx.fillText(`L ${dbL <= -90 ? '-∞' : dbL.toFixed(1)} dB`, lvx + lvw - 18, mBarYL + 11);
        dctx.fillText(`R ${dbR <= -90 ? '-∞' : dbR.toFixed(1)} dB`, lvx + lvw - 18, mBarYR + 11);

        if (this.dimmerIdx > 0) {
          dctx.fillStyle = this.dimmerIdx === 1 ? 'rgba(0,0,0,0.24)' : 'rgba(0,0,0,0.48)';
          dctx.fillRect(lvx, lvy, lvw, lvh);
        }
        dctx.restore();

        // Motorized master volume LED pointer & illuminated tactile actuator LEDs
        if (this.showControls) {
          const ang = -1.25 * Math.PI + safeVol * 1.5 * Math.PI;
          const dotR = (knobR - 4.2) * 0.70;
          const kx = knobCx + Math.cos(ang) * dotR;
          const ky = knobCy + Math.sin(ang) * dotR;
          const ledGlow = deckPlateCache.getGlowSprite('#ff3b30', 11, effDpr);
          if (ledGlow) {
            dctx.save();
            dctx.globalCompositeOperation = 'lighter';
            dctx.globalAlpha = 0.78;
            dctx.drawImage(ledGlow.canvas, kx - ledGlow.half, ky - ledGlow.half, ledGlow.size, ledGlow.size);
            dctx.restore();
          }
          dctx.fillStyle = '#ff2e2e';
          dctx.beginPath(); dctx.arc(kx, ky, 3.2, 0, Math.PI * 2); dctx.fill();
          dctx.fillStyle = '#ffd8d8';
          dctx.beginPath(); dctx.arc(kx - 0.7, ky - 0.7, 1.1, 0, Math.PI * 2); dctx.fill();

          const bayX = bodyX + 26;
          const btnY = lY + 227;
          const btnH = 44;
          let bx = bayX + 12;
          const btnGap = 8;
          for (let i = 0; i < S909_BUTTONS.length; i++) {
            const btn = S909_BUTTONS[i];
            let lit = false;
            let ledCol = btn.ledCol;
            if (btn.kind === 'sf') {
              if (btn.param === 'off') lit = this._curMasterBypass || this._curSoundfield === 'off';
              else lit = !this._curMasterBypass && this._curSoundfield === btn.param;
            } else if (btn.action === 'dbfb') {
              lit = this._curDbfb;
            } else if (btn.action === 'toggleCrossfeed') {
              lit = cfMode !== 'off';
              ledCol = cfMode === 'nearfield-45' ? '#ffb84d' : '#4cf2dc';
            }
            const fsz = btn.label.length > 12 ? 7.3 : 8.0;
            this._drawButtonLed(dctx, bx, btnY, btn.w, btnH, lit, ledCol, btn.label, fsz);
            bx += btn.w + btnGap;
          }
        }
      }
    );
  }

  /* ---------------- Public Master Render Entry ---------------- */
  render(ctx, w, h, mode, data, eqGains, trackTitle, volume = 0.85, dt = 0.01667, eqFreqs = null, eqQs = null) {
    if (!ctx) return;
    const safeW = Math.max(4, fin(w, 1280));
    const safeH = Math.max(4, fin(h, 720));
    const d = data || {};
    const ds = this.dspState;

    this.hitCount = 0;
    this.volume = clamp(fin(volume, this.volume), 0, 1);
    this._dt = clamp(fin(dt, 0.01667), 0.0004, 0.1);
    this._time += this._dt;

    const rmsLin = clamp(fin(d.rmsLin, 0), 0, 4);
    const eTgt = rmsLin > 0.00012 ? clamp(rmsLin * 3.5, 0, 1) : 0;
    const eRate = eTgt > this._energy ? 34 : 18;
    this._energy = clamp(this._energy + (eTgt - this._energy) * (1 - Math.exp(-this._dt * eRate)), 0, 1);

    this._curSpecSmooth = d.specSmooth || null;
    const rawSf = d.soundfield ?? ds?.soundfield ?? 'off';
    this._curSoundfield = rawSf === 'plate' ? 'studio' : String(rawSf || 'off');
    this._curMasterBypass = !!(d.masterBypass ?? ds?.masterBypass);
    this._curCalBypass = !!(d.calBypass ?? ds?.calBypass ?? d.eqBypass ?? ds?.eqBypass);
    this._curDbfb = !!(d.dbfb ?? ds?.dbfb);
    this._curDsee = !!(d.dsee ?? ds?.dsee);
    const rawCf = String(d.crossfeedMode ?? ds?.crossfeedMode ?? 'off');
    this._curCrossfeedMode = (rawCf === 'monitors-60' || rawCf === 'nearfield-45') ? rawCf : 'off';
    if (eqGains && (Array.isArray(eqGains) || ArrayBuffer.isView(eqGains))) {
      for (let i = 0; i < 5; i++) {
        this._curEqGains[i] = clamp(fin(eqGains[i], 0), -12, 12);
      }
    }
    this._curSfMix = clamp(fin(d.sfMix ?? ds?.sfMix, 0.36), 0, 1);
    this._curRoomSize = clamp(fin(d.roomSize ?? ds?.roomSize, 0.5), 0.1, 1);
    this._curEqFreqs = eqFreqs || EQ_CENTER_FREQS;
    this._curEqQs = eqQs || null;

    if (this._gradW !== safeW || this._gradH !== safeH) {
      this._gradW = safeW;
      this._gradH = safeH;
      this._grads.clear();
    }

    const m = String(mode || '');
    if (m === 'hw-cdp-r10' || m === 'hw-sony-cdp-r10' || m === 'sony-cdp-r10') {
      this._renderCdpR10(ctx, safeW, safeH, d, eqGains, trackTitle);
    } else if (m === 'hw-str-d2020' || m === 'hw-sony-str-d2020' || m === 'sony-str-d2020') {
      this._renderStrD2020(ctx, safeW, safeH, d, eqGains, trackTitle);
    } else if (m === 'hw-sony-909es-stack' || m === 'hw-909es-stack' || m === 'sony-909es-stack') {
      this._renderSony909EsStack(ctx, safeW, safeH, d, eqGains, trackTitle);
    } else {
      this._renderSdpEp9es(ctx, safeW, safeH, d, eqGains, trackTitle);
    }
  }
}
