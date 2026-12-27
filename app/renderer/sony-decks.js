// Sonora — Photorealistic Studio & Hi-Fi Hardware Faceplate Engine
// Zero-allocation, scale-adaptive 60/120fps machined aluminum, figured rosewood,
// recessed smoked-glass VFD, lathe-turned conic-reflection knobs, and analog VU meters.

import { drawSonyLogo, drawSonyEsBadge, drawHardwareEmblem, drawBezelDustRim, getSurfacePattern } from './brand-emblems.js';
import { ambientBackdrop } from './ambient-backdrop.js';
import { deckPlateCache, resolveCanvasDpr, ambientVariantKey } from './deck-plate-cache.js';

const BLIT_NO_CLEAR = { clear: false };

const BANDS_7 = [63, 160, 400, 1000, 2500, 6300, 16000];
const LABELS_7 = ['63', '160', '400', '1k', '2.5k', '6.3k', '16k'];
const BANDS_9 = [40, 80, 160, 315, 630, 1250, 2500, 6300, 16000];
const LABELS_9 = ['40', '80', '160', '315', '630', '1.2k', '2.5k', '6.3k', '16k'];
const BANDS_10 = [32, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const LABELS_10 = ['32', '63', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
const BANDS_11 = [32, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 12500, 16000];
const LABELS_11 = ['32', '63', '125', '250', '500', '1k', '2k', '4k', '8k', '12.5k', '16k'];
const BANDS_13 = [40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 8000, 16000];
const LABELS_13 = ['40', '63', '100', '160', '250', '400', '630', '1k', '1.6k', '2.5k', '4k', '8k', '16k'];
const BANDS_18 = [
  25, 40, 63, 100, 160, 250, 400, 630, 1000,
  1600, 2500, 4000, 6300, 8000, 10000, 12500, 16000, 20000,
];
const E9_LABELS = ['25', '', '63', '', '160', '', '400', '', '1k', '', '2.5k', '', '6.3k', '', '10k', '', '16k', '20k'];

const EQ_PRESET_KEYS = ['flat', 'sonyClear', 'warm', 'vocal', 'sub'];
const SOURCES_ES = ['VIDEO 1', 'VIDEO 2', 'OPTICAL', 'COAX', 'TUNER', 'PHONO', 'CD', 'DAT', 'TAPE'];
const SOURCES_AV = ['VIDEO 1', 'VIDEO 2', 'CD', 'TUNER', 'PHONO', 'TAPE 1', 'TAPE 2'];
const AV850_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
const E9_SPK = ['L', 'C', 'R', 'SL', 'SR', 'LFE'];

const N77_MAJOR_MARKS = [
  [0.00, '.001', '-50'],
  [0.14, '.005', '-40'],
  [0.29, '.05',  '-30'],
  [0.45, '0.5',  '-20'],
  [0.62, '5',    '-10'],
  [0.74, '25',   '-5'],
  [0.83, '100',  '0'],
  [0.92, '200',  '+2'],
  [0.98, '270W', '+3'],
];

const TCK950_TRANS = [
  ['◀◀ REW', 'prev'], ['▶ PLAY', 'playPause'], ['■ STOP', 'playPause'],
  ['▶▶ FF', 'next'], ['PINK CAL', 'pink'], ['CONTOUR', 'dbfb'], ['DISPLAY', 'vfdMode'],
];
const MDS940_TRANS = [
  ['▶ PLAY', 'playPause'], ['‖ PAUSE', 'playPause'], ['■ STOP', 'playPause'], ['|◀◀', 'prev'],
  ['▶▶|', 'next'], ['AIR HX', 'dsee'], ['CONTOUR', 'dbfb'], ['DISPLAY', 'vfdMode'],
];
const EQ_CENTER_FREQS = [60, 230, 910, 3600, 12000];
const NIXIE_BANDS_16 = [31.5, 45, 63, 90, 125, 180, 250, 355, 500, 710, 1000, 1400, 2000, 4000, 8000, 16000];
const NIXIE_LABELS_16 = ['31', '45', '63', '90', '125', '180', '250', '355', '500', '710', '1k', '1.4k', '2k', '4k', '8k', '16k'];

// Precomputed zero-allocation log-frequency LUTs (eliminates 74 Math.pow calls per frame)
const VFD_PLOT_HZ = (() => {
  const arr = new Float32Array(46);
  const minLog = Math.log10(25), maxLog = Math.log10(18000);
  for (let c = 0; c < 46; c++) {
    arr[c] = Math.pow(10, minLog + (c / 45) * (maxLog - minLog));
  }
  return arr;
})();

const MDS_HZ_LUT = (() => {
  const arr = new Float32Array(28);
  for (let i = 0; i < 28; i++) {
    arr[i] = 32 * Math.pow(500, i / 27);
  }
  return arr;
})();

const SF_DISPLAY_NAMES = {
  off: 'DIRECT',
  hall: 'HALL',
  church: 'CHURCH',
  jazz: 'JAZZ CLUB',
  stadium: 'STADIUM',
  live: 'LIVE',
  studio: 'STUDIO',
  plate: 'STUDIO',
};

const FONT_UI = '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const FONT_MONO = '"JetBrains Mono", "SF Mono", "Cascadia Mono", ui-monospace, monospace';

export class SonyDeckRenderer {
  constructor() {
    this.dspState = null;
    this._curSoundfield = 'off';
    this._curMasterBypass = false;
    this._curEqBypass = false;
    this._curDbfb = false;
    this._curDsee = false;
    this.barsL = new Float32Array(36);
    this.barsR = new Float32Array(36);
    this.peaksL = new Float32Array(36);
    this.peaksR = new Float32Array(36);
    this.barsM = new Float32Array(36);
    this.peaksM = new Float32Array(36);
    this.trailM = new Float32Array(36);

    this._vfdLit = new Int16Array(36);
    this._vfdPk = new Int16Array(36);
    this._vfdTrail = new Int16Array(36);
    this._vfdBx = new Int16Array(36);

    this.vuHoldL = 0;
    this.vuHoldR = 0;
    this.vuPosL = 0;
    this.vuVelL = 0;
    this.vuPosR = 0;
    this.vuVelR = 0;
    this.reelAngle = 0;
    this._dt = 0.01667;
    this._energy = 0;
    this._curSpecSmooth = null;

    // Dorrough 40-A & IN-13 Nixie & IV-S Modulometer pre-allocated state (zero per-frame allocations)
    this.dorAvgL = 0;
    this.dorAvgR = 0;
    this.dorPeakL = 0;
    this.dorPeakR = 0;
    this.dorOverL = 0;
    this.dorOverR = 0;
    this.dorSumDiff = false;
    this.nagraMode = 1; // 0: TEST, 1: DIRECT STEREO, 2: MONO SUM
    this.nixieBars = new Float32Array(16);
    this.nixiePeaks = new Float32Array(16);

    this.showControls = true;
    this.vfdSubMode = 0;    // 0: Segmented + Peak, 1: Waterfall Trail, 2: Floating Peak + Contour
    this.dimmerIdx = 0;     // 0: 100%, 1: 78%, 2: 54%
    this.activeSource = 6;  // Default 'CD'
    this.activePresetSlot = 1;
    this.meterRangeLow = false;
    this.volume = 0.85;

    // Scale transform for responsive non-clipping rendering & pointer hit testing
    this._scale = 1;
    this._offX = 0;
    this._offY = 0;

    this.hits = Array.from({ length: 96 }, () => ({
      x: 0, y: 0, w: 0, h: 0, action: '', param: 0, minY: 0, maxY: 0, label: '',
    }));
    this.hitCount = 0;
    this.hoverIdx = -1;
    this.dragHitIdx = -1;

    this._grads = new Map();
    this._gradDims = '';
    this._gradW = 0;
    this._gradH = 0;
    this._hintCtx = null;
    this._hintDpr = 0;
    this._bandLutCache = new Map();
    this._patterns = null;
    this._plateIds = new Set();
    this._spriteCache = new Map();
    this._eqPlotCache = {
      canvas: null, ctx: null, w: 0, h: 0, dpr: 0,
      eqX: 0, plotY: 0, eqW: 0, plotH: 0, color: '',
      dbfb: false, dsee: false,
      gains: new Float32Array(5),
      freqs: new Float32Array(5),
      qs: new Float32Array(5),
      hasQs: false,
      valid: false,
    };
    this._mdsReadoutTp = -99999;
    this._mdsReadoutLufs = -99999;
    this._mdsReadoutPitch = null;
    this._mdsReadoutStr = '';
    this._av850FreqQ = -99999;
    this._av850FreqStr = 'FM 98.75';
    this._nixReadoutLufs = -99999;
    this._nixReadoutPitch = null;
    this._nixReadoutStr = '';
    this._nixPlasmaGrad = null;
    this._nixPlasmaCtx = null;
    this._nixPlasmaW = 0;

    this.onAction = null;
  }

  releaseCaches() {
    this._grads.clear();
    this._gradDims = '';
    this._gradW = 0;
    this._gradH = 0;
    this._stageBdCanvas = null;
    this._stageBdKey = '';
    this._spriteCache.clear();
    if (this._eqPlotCache) {
      this._eqPlotCache.valid = false;
      this._eqPlotCache.canvas = null;
      this._eqPlotCache.ctx = null;
    }
    this._nixPlasmaGrad = null;
    this._nixPlasmaCtx = null;
    this._nixPlasmaW = 0;
    for (const id of this._plateIds) deckPlateCache.invalidate(id);
    this._plateIds.clear();
  }

  reset() {
    this.barsL.fill(0); this.barsR.fill(0);
    this.peaksL.fill(0); this.peaksR.fill(0);
    this.barsM.fill(0); this.peaksM.fill(0);
    this.trailM.fill(0);
    this.nixieBars.fill(0); this.nixiePeaks.fill(0);
    this.dorAvgL = 0; this.dorAvgR = 0;
    this.dorPeakL = 0; this.dorPeakR = 0;
    this.dorOverL = 0; this.dorOverR = 0;
    this.vuHoldL = 0; this.vuHoldR = 0;
    this.hitCount = 0;
    this.hoverIdx = -1;
    this.dragHitIdx = -1;
  }

  setShowControls(on) {
    this.showControls = !!on;
    if (!this.showControls) {
      this.hitCount = 0;
      this.hoverIdx = -1;
      this.dragHitIdx = -1;
    }
  }

  /* ---------------- Procedural Brushed Metal & Figured Rosewood Materials ---------------- */
  _ensureMaterials(ctx) {
    if (this._patterns) return this._patterns;
    const makeBrushed = (baseR, baseG, baseB, variance, streakAlpha) => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 64;
      const g = c.getContext('2d');
      const img = g.createImageData(256, 64);
      const d = img.data;
      let seed = 1337;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return (seed & 0xffff) / 65535;
      };
      for (let y = 0; y < 64; y++) {
        const rowBias = (rand() - 0.5) * variance;
        let streak = 0;
        for (let x = 0; x < 256; x++) {
          streak = streak * 0.88 + (rand() - 0.5) * variance * 0.9;
          const v = rowBias + streak;
          const idx = (y * 256 + x) * 4;
          d[idx] = Math.max(0, Math.min(255, Math.round(baseR + v)));
          d[idx + 1] = Math.max(0, Math.min(255, Math.round(baseG + v)));
          d[idx + 2] = Math.max(0, Math.min(255, Math.round(baseB + v * 1.05)));
          d[idx + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
      let s = ((streakAlpha * 100000) | 0) ^ 0x5f3759df;
      const rng = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
      for (let i = 0; i < 68; i++) {
        const yy = rng() * 64;
        const xx = rng() * 256;
        const len = 36 + rng() * 148;
        const a = streakAlpha * (0.28 + rng() * 0.72);
        g.fillStyle = i % 3 === 0 ? `rgba(0,0,0,${(a * 0.48).toFixed(4)})` : `rgba(255,255,255,${a.toFixed(4)})`;
        g.fillRect(xx, yy, len, 0.4 + rng() * 0.45);
        if (xx + len > 256) g.fillRect(xx - 256, yy, len, 0.4 + rng() * 0.45);
      }
      return ctx.createPattern(c, 'repeat');
    };

    const makeRosewood = () => {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 256;
      const g = c.getContext('2d');
      const img = g.createImageData(64, 256);
      const d = img.data;
      let seed = 90210;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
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
          const r = 48 + ridge * 22 + pore;
          const gr = 19 + ridge * 9 + pore * 0.5;
          const b = 11 + ridge * 5 + pore * 0.3;
          const idx = (y * 64 + x) * 4;
          d[idx] = Math.max(10, Math.min(115, Math.round(r)));
          d[idx + 1] = Math.max(4, Math.min(48, Math.round(gr)));
          d[idx + 2] = Math.max(2, Math.min(28, Math.round(b)));
          d[idx + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
      return ctx.createPattern(c, 'repeat');
    };

    this._patterns = {
      black: makeBrushed(23, 25, 31, 7.5, 0.018),
      champagne: makeBrushed(214, 198, 168, 9.0, 0.05),
      silver: makeBrushed(202, 209, 220, 8.5, 0.05),
      rosewood: makeRosewood(),
    };
    return this._patterns;
  }

  _lgrad(ctx, key, x0, y0, x1, y1, stops) {
    let g = this._grads.get(key);
    if (!g) {
      if (this._grads.size > 160) this._grads.clear();
      g = ctx.createLinearGradient(x0, y0, x1, y1);
      for (let i = 0; i < stops.length; i += 2) {
        g.addColorStop(stops[i], stops[i + 1]);
      }
      this._grads.set(key, g);
    }
    return g;
  }

  _rgrad(ctx, key, x0, y0, r0, x1, y1, r1, stops) {
    let g = this._grads.get(key);
    if (!g) {
      if (this._grads.size > 160) this._grads.clear();
      g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
      for (let i = 0; i < stops.length; i += 2) {
        g.addColorStop(stops[i], stops[i + 1]);
      }
      this._grads.set(key, g);
    }
    return g;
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

  /* ---------------- Coordinate Transform & Zero-Allocation Hitboxes ---------------- */
  _toDeckX(px) {
    return (px - this._offX) / (this._scale || 1);
  }

  _toDeckY(py) {
    return (py - this._offY) / (this._scale || 1);
  }

  setDspState(state) {
    this.dspState = state || null;
  }

  _addHit(x, y, w, h, action, param = 0, minY = 0, maxY = 0, label = '') {
    if (!this.showControls || this.hitCount >= this.hits.length) return -1;
    const idx = this.hitCount++;
    const slot = this.hits[idx];
    slot.x = x; slot.y = y; slot.w = w; slot.h = h;
    slot.action = action; slot.param = param;
    slot.minY = minY; slot.maxY = maxY;
    slot.label = label || '';
    return idx;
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

  _findHit(dx, dy) {
    for (let i = this.hitCount - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (dx >= h.x && dx <= h.x + h.w && dy >= h.y && dy <= h.y + h.h) return i;
    }
    return -1;
  }

  handlePointerMove(px, py) {
    if (!this.showControls) return false;
    const dx = this._toDeckX(px);
    const dy = this._toDeckY(py);
    if (this.dragHitIdx >= 0 && this.dragHitIdx < this.hitCount) {
      const h = this.hits[this.dragHitIdx];
      if (h.action === 'eqSlider') {
        const u = 1 - Math.max(0, Math.min(1, (dy - h.minY) / Math.max(1, h.maxY - h.minY)));
        const db = Math.round(((u * 24) - 12) * 2) / 2;
        this.onAction?.('eqBand', { band: h.param, db });
        return true;
      }
      const u = Math.max(0, Math.min(1, 1 - (dy - h.y) / Math.max(1, h.h)));
      if (h.action === 'volKnob') {
        this.onAction?.('setVolume', u);
        return true;
      }
      if (h.action === 'sfMixKnob') {
        this.onAction?.('setSfMix', u * 0.85);
        return true;
      }
      if (h.action === 'roomKnob') {
        this.onAction?.('setRoomSize', u);
        return true;
      }
      if (h.action === 'tapeKnob') {
        this.onAction?.('setTapeDrive', u);
        return true;
      }
      if (h.action === 'echoKnob') {
        this.onAction?.('setDelayMix', u * 0.75);
        return true;
      }
      if (h.action === 'eqGainKnob') {
        const db = Math.round(((u * 24) - 12) * 2) / 2;
        this.onAction?.('eqBand', { band: h.param, db });
        return true;
      }
      if (h.action === 'sootheKnob') {
        this.onAction?.('setSootheDepth', u);
        return true;
      }
      if (h.action === 'eqGraphNode') {
        const uX = Math.max(0.01, Math.min(0.99, (dx - this._m8200GraphX) / Math.max(1, this._m8200GraphW)));
        const minL = Math.log10(24), spanL = Math.log10(20000) - minL;
        const hz = Math.round(Math.pow(10, minL + uX * spanL));
        const rawDb = (this._m8200MidY - dy) / Math.max(0.1, this._m8200DbScale);
        const db = Math.round(Math.max(-12, Math.min(12, rawDb)) * 2) / 2;
        this.onAction?.('eqBandFull', { band: h.param, db, hz });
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

    if (
      h.action === 'eqSlider' ||
      h.action === 'volKnob' ||
      h.action === 'sfMixKnob' ||
      h.action === 'roomKnob' ||
      h.action === 'tapeKnob' ||
      h.action === 'echoKnob' ||
      h.action === 'eqGainKnob' ||
      h.action === 'sootheKnob' ||
      h.action === 'eqGraphNode'
    ) {
      this.dragHitIdx = idx;
      this.handlePointerMove(px, py);
      return true;
    }

    switch (h.action) {
      case 'dimmer':
        this.dimmerIdx = (this.dimmerIdx + 1) % 3;
        this.onAction?.('toast', `VFD Dimmer: ${['100% Bright', '78% Studio', '54% Night'][this.dimmerIdx]}`);
        break;
      case 'vfdMode':
        this.vfdSubMode = (this.vfdSubMode + 1) % 3;
        this.onAction?.('toast', `Display Mode: ${['Segmented + Peak Hold', 'Peak-Drop Trail', 'Floating Contour'][this.vfdSubMode]}`);
        break;
      case 'source':
        this.activeSource = h.param;
        this.onAction?.('toast', `Input Bus: ${SOURCES_ES[h.param % SOURCES_ES.length]}`);
        break;
      case 'presetSlot':
        this.activePresetSlot = h.param;
        this.onAction?.('eqPreset', EQ_PRESET_KEYS[(h.param - 1) % EQ_PRESET_KEYS.length]);
        break;
      case 'soundfield':
      case 'setSoundfield': {
        const rawTarget = String(h.param || 'hall');
        const target = rawTarget === 'plate' ? 'studio' : rawTarget;
        const cur = this._curSoundfield === 'plate' ? 'studio' : this._curSoundfield;
        const nextMode = cur === target ? 'off' : target;
        this._curSoundfield = nextMode;
        this.onAction?.('setSoundfield', nextMode);
        break;
      }
      case 'meterRange':
        this.meterRangeLow = !this.meterRangeLow;
        this.onAction?.('toast', `Meter Sensitivity: ${this.meterRangeLow ? '×0.1 Low-Level' : '×1 Full Scale (270W)'}`);
        break;
      case 'dorroughMode':
        this.dorSumDiff = !this.dorSumDiff;
        this.onAction?.('toast', `40-A Matrix: ${this.dorSumDiff ? 'SUM (L+R) / DIFF (L−R)' : 'LEFT / RIGHT STEREO'}`);
        break;
      case 'dorOverReset':
        this.dorOverL = 0;
        this.dorOverR = 0;
        this.dorPeakL = 0;
        this.dorPeakR = 0;
        this.onAction?.('toast', '40-A Over & Peak Hold Cleared');
        break;
      case 'nagraMode':
        this.nagraMode = (this.nagraMode + 1) % 3;
        this.onAction?.('toast', `Modulometer Bus: ${['−8 dB CAL REF', 'DIRECT STEREO L/R', 'MONO PHASE SUM'][this.nagraMode]}`);
        break;
      default:
        this.onAction?.(h.action, h.param);
        break;
    }
    return true;
  }

  handlePointerUp() {
    this.dragHitIdx = -1;
  }

  /* ---------------- Precision Sampling & Acoustic Response ---------------- */
  _getBandBounds(bands, sampleRate, arrLen) {
    const key = `${bands.length}:${bands[0]}:${sampleRate}:${arrLen}`;
    let lut = this._bandLutCache.get(key);
    if (!lut) {
      lut = new Uint16Array(bands.length * 2);
      const binHz = (sampleRate * 0.5) / arrLen;
      for (let b = 0; b < bands.length; b++) {
        lut[b * 2] = Math.max(1, Math.floor((bands[b] * 0.78) / binHz));
        lut[b * 2 + 1] = Math.min(arrLen - 1, Math.ceil((bands[b] * 1.26) / binHz));
      }
      this._bandLutCache.set(key, lut);
    }
    return lut;
  }

  _sampleBand(freqArr, sampleRate, centerHz) {
    const useFloat = this._curSpecSmooth && freqArr.length === this._curSpecSmooth.length;
    const src = useFloat ? this._curSpecSmooth : freqArr;
    const binHz = (sampleRate * 0.5) / src.length;
    const lo = Math.max(1, Math.floor((centerHz * 0.78) / binHz));
    const hi = Math.min(src.length - 1, Math.ceil((centerHz * 1.26) / binHz));
    let maxV = 0;
    for (let i = lo; i <= hi; i++) {
      if (src[i] > maxV) maxV = src[i];
    }
    return useFloat ? maxV : maxV * (1 / 255);
  }

  _eqGainAtHz(eqGains, hz, dbfb, dsee) {
    let db = dbfb && hz < 120 ? 5.0 * Math.exp(-Math.pow(Math.log2(hz / 58), 2)) : 0;
    if (dsee && hz > 5500) db += 3.5 * Math.min(1, (hz - 5500) / 10500);
    const freqs = this._curEqFreqs || EQ_CENTER_FREQS;
    const qs = this._curEqQs;
    for (let k = 0; k < 5; k++) {
      const g = eqGains[k] || 0;
      if (g !== 0) {
        const oct = Math.log2(hz / (freqs[k] || EQ_CENTER_FREQS[k]));
        const qMul = qs ? Math.max(0.35, Math.min(6, qs[k] || 1.1)) * 1.32 : 1.45;
        if (k === 0) db += g / (1 + Math.exp(oct * 2.1));
        else if (k === 4) db += g / (1 + Math.exp(-oct * 2.1));
        else db += g * Math.exp(-(oct * oct) * qMul);
      }
    }
    return Math.max(-14, Math.min(14, db));
  }

  /* ---------------- Machined Chassis, Figured Rosewood & Header Fascia ---------------- */
  _beginDeckStage(ctx, w, h, refW = 1100, refH = 456, hasWood = false) {
    const totalRefW = hasWood && this.showControls ? refW + 52 : refW;
    const availW = Math.max(240, w - 40);
    const availH = Math.max(160, h - 32);
    const scale = Math.min(availW / totalRefW, availH / (refH + 16), 1.58);
    const ox = Math.round((w - refW * scale) * 0.5);
    const oy = Math.round((h - refH * scale) * 0.49);

    if (ambientBackdrop.enabled) {
      ambientBackdrop.render(ctx, w, h, this._energy || 0, this._dt);

      // Localized soft studio shelf & baked contact shadow strictly under the chassis
      const shX = ox + (hasWood && this.showControls ? -26 * scale : 0);
      const shW = (hasWood && this.showControls ? refW + 52 : refW) * scale;
      const shY = oy + refH * scale;
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      ctx.beginPath();
      ctx.roundRect(shX - 10 * scale, oy + 10 * scale, shW + 20 * scale, refH * scale + 14 * scale, 10 * scale);
      ctx.fill();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
      ctx.beginPath();
      ctx.roundRect(shX - 4 * scale, oy + 4 * scale, shW + 8 * scale, refH * scale + 6 * scale, 6 * scale);
      ctx.fill();
      // Subtle grounded plinth highlight beneath isolation feet
      const plinthG = ctx.createLinearGradient(shX - 40, shY + 6 * scale, shX + shW + 40, shY + 6 * scale);
      plinthG.addColorStop(0, 'rgba(255,255,255,0)');
      plinthG.addColorStop(0.25, 'rgba(255,255,255,0.10)');
      plinthG.addColorStop(0.75, 'rgba(255,255,255,0.10)');
      plinthG.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = plinthG;
      ctx.fillRect(shX - 40, shY + 6 * scale, shW + 80, 1.2);
      ctx.restore();
    } else {
      // Cached Hi-Fi Mastering Studio Backdrop fallback when Orbs are disabled
      const bdKey = `${w | 0}x${h | 0}:${refW}x${refH}:${hasWood && this.showControls ? 1 : 0}`;
      if (this._stageBdKey !== bdKey || !this._stageBdCanvas) {
        const dpr = Math.max(1, Math.min(3, ctx.getTransform ? ctx.getTransform().a : 1));
        const c = this._stageBdCanvas || document.createElement('canvas');
        c.width = Math.max(1, Math.round(w * dpr));
        c.height = Math.max(1, Math.round(h * dpr));
        const g = c.getContext('2d');
        g.setTransform(dpr, 0, 0, dpr, 0, 0);

        const wallG = g.createLinearGradient(0, 0, 0, h);
        wallG.addColorStop(0, '#181511');
        wallG.addColorStop(0.58, '#0e0c0a');
        wallG.addColorStop(1, '#060504');
        g.fillStyle = wallG;
        g.fillRect(0, 0, w, h);

        const shelfY = Math.round(oy + (refH + 6) * scale);
        const slatStep = 26;
        for (let x = 0; x < w; x += slatStep) {
          g.fillStyle = 'rgba(0, 0, 0, 0.36)';
          g.fillRect(x, 0, 8, shelfY);
          g.fillStyle = 'rgba(255, 224, 186, 0.025)';
          g.fillRect(x + 8, 0, 1.5, shelfY);
        }

        const spot = g.createRadialGradient(w * 0.5, 0, 12, w * 0.5, h * 0.22, Math.max(w, h) * 0.62);
        spot.addColorStop(0, 'rgba(245, 200, 146, 0.14)');
        spot.addColorStop(0.45, 'rgba(194, 152, 108, 0.045)');
        spot.addColorStop(1, 'rgba(0, 0, 0, 0)');
        g.fillStyle = spot;
        g.fillRect(0, 0, w, shelfY);

        if (shelfY < h) {
          const deskG = g.createLinearGradient(0, shelfY, 0, h);
          deskG.addColorStop(0, '#1c1713');
          deskG.addColorStop(0.08, '#120f0c');
          deskG.addColorStop(1, '#060504');
          g.fillStyle = deskG;
          g.fillRect(0, shelfY, w, h - shelfY);
          g.fillStyle = 'rgba(245, 215, 178, 0.11)';
          g.fillRect(0, shelfY, w, 1.2);
        }

        const shX = ox + (hasWood && this.showControls ? -24 * scale : 0);
        const shW = (hasWood && this.showControls ? refW + 48 : refW) * scale;
        g.save();
        g.shadowColor = 'rgba(0, 0, 0, 0.85)';
        g.shadowBlur = 36 * scale;
        g.shadowOffsetX = 0;
        g.shadowOffsetY = 16 * scale;
        g.fillStyle = '#050608';
        g.beginPath();
        g.roundRect(shX + 4, oy + 4, shW - 8, refH * scale - 6, 4 * scale);
        g.fill();
        g.restore();

        const vig = g.createRadialGradient(w * 0.5, h * 0.48, Math.min(w, h) * 0.28, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
        vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
        vig.addColorStop(1, 'rgba(0, 0, 0, 0.68)');
        g.fillStyle = vig;
        g.fillRect(0, 0, w, h);

        this._stageBdCanvas = c;
        this._stageBdKey = bdKey;
      }
      ctx.drawImage(this._stageBdCanvas, 0, 0, w, h);
    }

    this._scale = scale;
    this._offX = ox;
    this._offY = oy;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);
    return { rx: 0, ry: 0, rw: refW, rh: refH };
  }

  _endDeckStage(ctx) {
    ctx.restore();
  }

  _drawSonyStageBackdrop(g, w, h, refW, refH, { scale, ox, oy }, hasWood = false, ambOn = false) {
    if (ambOn) {
      const shX = ox + (hasWood && this.showControls ? -26 * scale : 0);
      const shW = (hasWood && this.showControls ? refW + 52 : refW) * scale;
      const shY = oy + refH * scale;
      g.save();
      g.fillStyle = 'rgba(0, 0, 0, 0.34)';
      g.beginPath();
      g.roundRect(shX - 10 * scale, oy + 10 * scale, shW + 20 * scale, refH * scale + 14 * scale, 10 * scale);
      g.fill();
      g.fillStyle = 'rgba(0, 0, 0, 0.48)';
      g.beginPath();
      g.roundRect(shX - 4 * scale, oy + 4 * scale, shW + 8 * scale, refH * scale + 6 * scale, 6 * scale);
      g.fill();
      const plinthG = g.createLinearGradient(shX - 40, shY + 6 * scale, shX + shW + 40, shY + 6 * scale);
      plinthG.addColorStop(0, 'rgba(255,255,255,0)');
      plinthG.addColorStop(0.25, 'rgba(255,255,255,0.10)');
      plinthG.addColorStop(0.75, 'rgba(255,255,255,0.10)');
      plinthG.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = plinthG;
      g.fillRect(shX - 40, shY + 6 * scale, shW + 80, 1.2);
      g.restore();
      return;
    }

    const wallG = g.createLinearGradient(0, 0, 0, h);
    wallG.addColorStop(0, '#181511');
    wallG.addColorStop(0.58, '#0e0c0a');
    wallG.addColorStop(1, '#060504');
    g.fillStyle = wallG;
    g.fillRect(0, 0, w, h);

    const shelfY = Math.round(oy + (refH + 6) * scale);
    for (let x = 0; x < w; x += 26) {
      g.fillStyle = 'rgba(0, 0, 0, 0.36)';
      g.fillRect(x, 0, 8, shelfY);
      g.fillStyle = 'rgba(255, 224, 186, 0.025)';
      g.fillRect(x + 8, 0, 1.5, shelfY);
    }

    const spot = g.createRadialGradient(w * 0.5, 0, 12, w * 0.5, h * 0.22, Math.max(w, h) * 0.62);
    spot.addColorStop(0, 'rgba(245, 200, 146, 0.14)');
    spot.addColorStop(0.45, 'rgba(194, 152, 108, 0.045)');
    spot.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = spot;
    g.fillRect(0, 0, w, shelfY);

    if (shelfY < h) {
      const deskG = g.createLinearGradient(0, shelfY, 0, h);
      deskG.addColorStop(0, '#1c1713');
      deskG.addColorStop(0.08, '#120f0c');
      deskG.addColorStop(1, '#060504');
      g.fillStyle = deskG;
      g.fillRect(0, shelfY, w, h - shelfY);
      g.fillStyle = 'rgba(245, 215, 178, 0.11)';
      g.fillRect(0, shelfY, w, 1.2);
    }

    const shX = ox + (hasWood && this.showControls ? -24 * scale : 0);
    const shW = (hasWood && this.showControls ? refW + 48 : refW) * scale;
    g.save();
    g.shadowColor = 'rgba(0, 0, 0, 0.85)';
    g.shadowBlur = 36 * scale;
    g.shadowOffsetX = 0;
    g.shadowOffsetY = 16 * scale;
    g.fillStyle = '#050608';
    g.beginPath();
    g.roundRect(shX + 4, oy + 4, shW - 8, refH * scale - 6, 4 * scale);
    g.fill();
    g.restore();

    const vig = g.createRadialGradient(w * 0.5, h * 0.48, Math.min(w, h) * 0.28, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, 'rgba(0, 0, 0, 0.68)');
    g.fillStyle = vig;
    g.fillRect(0, 0, w, h);
  }

  _resolveDpr(ctx, w, h) {
    if (this._hintCtx === ctx && this._hintDpr > 0 && ctx.canvas) {
      if (ctx.canvas.width === Math.floor(w * this._hintDpr) && ctx.canvas.height === Math.floor(h * this._hintDpr)) {
        return this._hintDpr;
      }
    }
    return resolveCanvasDpr(ctx);
  }

  _renderWithSonyPlate(ctx, w, h, presetId, refW, refH, hasWood, variantKey, drawStaticFn, drawDynamicFn) {
    if (!this._plateIds.has(presetId)) this._plateIds.add(presetId);
    const ambOn = !!ambientBackdrop.enabled;
    if (ambOn) {
      ambientBackdrop.render(ctx, w, h, this._energy || 0, this._dt);
    } else if (typeof ambientBackdrop._advanceState === 'function') {
      ambientBackdrop._advanceState(this._energy || 0, this._dt);
    }
    const dpr = this._resolveDpr(ctx, w, h);
    const fullKey = `${ambOn ? ambientVariantKey(ambientBackdrop) : 'amb0'}|ctrl:${this.showControls ? 1 : 0}|dim:${this.dimmerIdx}|vfd:${this.vfdSubMode}|${variantKey}`;
    const startHits = this.hitCount;

    const computeStage = () => {
      const totalRefW = hasWood && this.showControls ? refW + 52 : refW;
      const availW = Math.max(240, w - 40);
      const availH = Math.max(160, h - 32);
      const scale = Math.min(availW / totalRefW, availH / (refH + 16), 1.58);
      const ox = Math.round((w - refW * scale) * 0.5);
      const oy = Math.round((h - refH * scale) * 0.49);
      return { scale, ox, oy };
    };

    const entry = deckPlateCache.getOrRender({ presetId, w, h, dpr, variantKey: fullKey }, (pctx) => {
      const stage = computeStage();
      this._scale = stage.scale;
      this._offX = stage.ox;
      this._offY = stage.oy;
      this._drawSonyStageBackdrop(pctx, w, h, refW, refH, stage, hasWood, ambOn);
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
      this._drawSonyStageBackdrop(ctx, w, h, refW, refH, stage, hasWood, ambOn);
      ctx.save();
      ctx.translate(stage.ox, stage.oy);
      ctx.scale(stage.scale, stage.scale);
      const extra = drawStaticFn(ctx, 0, 0, refW, refH) || null;
      ctx.restore();
      L = { ...stage, extra, hits: null };
    }

    this._curEffDpr = Math.max(1, Math.min(4, Math.round(dpr * (L.scale || 1) * 4) / 4));
    ctx.save();
    ctx.translate(L.ox, L.oy);
    ctx.scale(L.scale, L.scale);
    drawDynamicFn(ctx, 0, 0, refW, refH, L.extra);
    if (this.showControls && this.hoverIdx >= 0 && this.hoverIdx < this.hitCount) {
      const hh = this.hits[this.hoverIdx];
      ctx.strokeStyle = 'rgba(255, 224, 150, 0.58)';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(hh.x, hh.y, hh.w, hh.h, 2.5);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawLiveLed(dctx, x, y, w, h, lit, ledColor = '#ff5738', ledInside = false) {
    const ix = Math.round(x), iy = Math.round(y), iw = Math.round(w);
    const lw = Math.min(13, Math.max(7, iw * 0.26));
    const lx = Math.round(ix + (iw - lw) * 0.5);
    const ly = ledInside ? iy + 3.5 : iy - 6;
    if (!lit) return;
    dctx.fillStyle = ledColor === '#38f298' || ledColor === '#22a858'
      ? 'rgba(56,242,152,0.34)'
      : ledColor === '#4cf2ff' || ledColor === '#58f2dc'
        ? 'rgba(88,242,220,0.34)'
        : 'rgba(255,120,56,0.36)';
    dctx.fillRect(lx - 2.5, ly - 2, lw + 5, 6.5);
    dctx.fillStyle = ledColor;
    dctx.fillRect(lx, ly, lw, 2.5);
    dctx.fillStyle = 'rgba(255,255,255,0.78)';
    dctx.fillRect(lx + 1.5, ly + 0.4, Math.max(2, lw - 3), 0.8);
  }

  _drawChassis(ctx, rx, ry, rw, rh, finish = 'black', hasWood = false) {
    const mats = this._ensureMaterials(ctx);
    const isChamp = finish === 'champagne';
    const isSilver = finish === 'silver';
    const isLightMetal = isChamp || isSilver;

    // Machined isolation feet under chassis
    if (this.showControls) {
      for (const fx of [rx + 56, rx + rw - 134]) {
        ctx.fillStyle = '#050608';
        ctx.fillRect(fx, ry + rh, 78, 6);
        ctx.fillStyle = isChamp ? '#a8946e' : isSilver ? '#9ca6b6' : '#2a2e38';
        ctx.fillRect(fx + 6, ry + rh + 4, 66, 2);
      }
    }

    // Crisp chassis base silhouette (soft contact shadow is baked in _beginDeckStage)
    ctx.fillStyle = '#07080b';
    const shadowX = hasWood && this.showControls ? rx - 24 : rx;
    const shadowW = hasWood && this.showControls ? rw + 48 : rw;
    ctx.beginPath();
    ctx.roundRect(shadowX, ry, shadowW, rh, 3);
    ctx.fill();

    // Figured Santos Rosewood Side Panels (crisp machined corners + recessed shadow seam)
    if (hasWood && this.showControls) {
      const cw = 24;
      const wy = ry - 2;
      const wh = rh + 4;
      for (let side = 0; side < 2; side++) {
        const sx = side === 0 ? rx - cw : rx + rw;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(sx, wy, cw, wh, 2);
        ctx.clip();

        ctx.fillStyle = mats.rosewood;
        ctx.fillRect(sx, wy, cw, wh);

        // Satin clearcoat cylindrical depth + edge catchlight
        const sheen = this._lgrad(ctx, `woodsheen:${sx}`, sx, wy, sx + cw, wy, side === 0
          ? [0, 'rgba(0,0,0,0.48)', 0.18, 'rgba(255,230,205,0.14)', 0.55, 'rgba(90,32,14,0.08)', 0.88, 'rgba(0,0,0,0.42)', 1, 'rgba(0,0,0,0.78)']
          : [0, 'rgba(0,0,0,0.78)', 0.12, 'rgba(0,0,0,0.42)', 0.45, 'rgba(90,32,14,0.08)', 0.82, 'rgba(255,230,205,0.14)', 1, 'rgba(0,0,0,0.48)']);
        ctx.fillStyle = sheen;
        ctx.fillRect(sx, wy, cw, wh);

        // Top end-grain chamfer highlight
        ctx.fillStyle = 'rgba(255, 220, 185, 0.22)';
        ctx.fillRect(sx, wy, cw, 1.2);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
        ctx.fillRect(sx, wy + wh - 1.5, cw, 1.5);
        ctx.restore();

        // Deep 2.5px recessed shadow reveal seam between rosewood and metal faceplate
        const seamX = side === 0 ? rx - 2.5 : rx + rw;
        ctx.fillStyle = '#030405';
        ctx.fillRect(seamX, ry, 2.5, rh);
      }
    }

    // Extruded Brushed Aluminum Faceplate
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, rh, 3);
    ctx.clip();

    ctx.fillStyle = isChamp ? mats.champagne : isSilver ? mats.silver : mats.black;
    ctx.fillRect(rx, ry, rw, rh);

    // Subtle vertical directional studio lighting over brushed texture
    const vShade = this._lgrad(ctx, `face:${finish}:${ry}:${rh}`, rx, ry, rx, ry + rh, isLightMetal
      ? [0, 'rgba(255,252,246,0.34)', 0.14, 'rgba(255,252,246,0.06)', 0.72, 'rgba(20,24,32,0.08)', 1, 'rgba(15,18,24,0.28)']
      : [0, 'rgba(255,255,255,0.065)', 0.16, 'rgba(255,255,255,0.01)', 0.75, 'rgba(0,0,0,0.18)', 1, 'rgba(0,0,0,0.42)']);
    ctx.fillStyle = vShade;
    ctx.fillRect(rx, ry, rw, rh);

    // Top 45° diamond-cut specular chamfer & bottom lip with subtle brushed corner patina
    ctx.fillStyle = isLightMetal ? 'rgba(255, 255, 255, 0.88)' : 'rgba(255, 255, 255, 0.22)';
    ctx.fillRect(rx, ry, rw, 1.4);
    ctx.fillStyle = isLightMetal ? 'rgba(40, 46, 56, 0.45)' : 'rgba(0, 0, 0, 0.72)';
    ctx.fillRect(rx, ry + rh - 2, rw, 2);

    // Subtle bare-aluminum corner anodize edge-rub (tactile studio hardware aging)
    ctx.fillStyle = isLightMetal ? 'rgba(255,255,255,0.42)' : 'rgba(218, 224, 234, 0.14)';
    ctx.fillRect(rx + 2, ry + 1, 14, 1);
    ctx.fillRect(rx + rw - 16, ry + 1, 14, 1);
    ctx.fillRect(rx + 1, ry + rh - 3, 10, 1);
    ctx.fillStyle = isLightMetal ? 'rgba(120, 112, 98, 0.08)' : 'rgba(210, 204, 192, 0.045)';
    ctx.fillRect(rx + 6, ry + rh - 3.5, rw - 12, 0.8);

    // Side vertical chamfers
    ctx.fillStyle = isLightMetal ? 'rgba(255,255,255,0.38)' : 'rgba(255,255,255,0.07)';
    ctx.fillRect(rx, ry, 1, rh);
    ctx.fillRect(rx + rw - 1, ry, 1, rh);
    ctx.restore();
  }

  _drawFasciaHeader(ctx, rx, ry, rw, badgeTxt, descTxt, modelTxt, opts = {}) {
    const gold = !!opts.gold;
    const silver = !!opts.silver;
    const lightPlate = gold || silver;
    const accentLine = opts.accentLine || (silver ? 'rgba(30,40,56,0.22)' : gold ? 'rgba(80,62,32,0.22)' : 'rgba(216,180,106,0.22)');

    const isSony = /^(TA-|STR-|SDP-|SEQ-|TC-|MDS-)/i.test(modelTxt || '');
    const isEs = /ES(D)?$/i.test(modelTxt || '');
    let bx = rx + 26;
    const by = ry + 15;
    ctx.save();

    if (isSony) {
      const sonyW = drawSonyLogo(ctx, bx, by + 13.5, 13.5, { finish: lightPlate ? 'obsidian' : 'chrome' }) || 77;
      bx += Math.ceil(sonyW) + 10;
      if (isEs) {
        const esW = drawSonyEsBadge(ctx, bx, by + 0.5, 15, { finish: lightPlate ? 'silver' : 'gold' }) || 34;
        bx += Math.ceil(esW) + 10;
      }
    } else if (/IV-S/i.test(modelTxt || '')) {
      const embW = drawHardwareEmblem(ctx, 'NAGRA', bx, by + 13, 13, { finish: 'obsidian' }) || 58;
      bx += Math.ceil(embW) + 12;
    } else if (/40-A/i.test(modelTxt || '')) {
      const embW = drawHardwareEmblem(ctx, 'DORROUGH', bx, by + 13, 12.5, { finish: 'chrome' }) || 82;
      bx += Math.ceil(embW) + 12;
    } else if (/IN-13/i.test(modelTxt || '')) {
      const embW = drawHardwareEmblem(ctx, 'NIXIE LAB', bx, by + 13, 12.5, { finish: 'copper' }) || 74;
      bx += Math.ceil(embW) + 12;
    } else if (/8200/i.test(modelTxt || '')) {
      const embW = drawHardwareEmblem(ctx, 'SONTALA 8200', bx, by + 13, 12.5, { finish: 'obsidian' }) || 100;
      bx += Math.ceil(embW) + 12;
    }

    // Engraved anodized series badge
    ctx.font = `700 8.5px ${FONT_UI}`;
    const bw = Math.ceil(ctx.measureText(badgeTxt).width) + 14;
    ctx.fillStyle = silver ? 'rgba(18, 22, 30, 0.90)' : gold ? 'rgba(36, 28, 16, 0.88)' : 'rgba(10, 12, 16, 0.78)';
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, 17, 2);
    ctx.fill();
    ctx.strokeStyle = silver ? 'rgba(50,62,80,0.5)' : gold ? 'rgba(60,46,24,0.45)' : 'rgba(226, 190, 118, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, 16);
    ctx.fillStyle = silver ? '#f1f5f9' : gold ? '#efe3c8' : '#e4c47e';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeTxt, bx + bw * 0.5, by + 9);
    const leftEdgeRight = bx + bw + 14;

    // Silk-screened model number (measured with its own 11.5px bold MONO font first!)
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'right';
    ctx.font = `700 11.5px ${FONT_MONO}`;
    ctx.fillStyle = lightPlate ? '#11161f' : '#e6ebf5';
    const modelW = ctx.measureText(modelTxt).width;
    ctx.fillText(modelTxt, rx + rw - 26, ry + 28.5);

    // Instrument description placed strictly left of model number with collision guard against left badge
    ctx.font = `600 9.5px ${FONT_UI}`;
    ctx.fillStyle = silver ? '#333b48' : gold ? '#4a3d28' : '#949eae';
    const descRight = rx + rw - 26 - modelW - 16;
    const availDescW = descRight - leftEdgeRight;
    if (availDescW > 48) {
      let dStr = descTxt;
      if (ctx.measureText(dStr).width > availDescW) {
        while (dStr.length > 4 && ctx.measureText(dStr + '…').width > availDescW) {
          dStr = dStr.slice(0, -1);
        }
        dStr += '…';
      }
      ctx.fillText(dStr, descRight, ry + 28);
    }

    // Precision laser-etched hairline divider
    ctx.fillStyle = accentLine;
    ctx.fillRect(rx + 26, ry + 41, rw - 52, 1);
    ctx.restore();
  }

  /* ---------------- 4-Sided 45° Beveled Smoked-Glass VFD Aperture ---------------- */
  _drawVFDWindow(ctx, vx, vy, vw, vh, borderCol = 'rgba(86,248,226,0.22)', bgCol = '#030608', champagneChassis = false) {
    const x = Math.round(vx), y = Math.round(vy), w = Math.round(vw), h = Math.round(vh);
    const bev = 5;

    // 4-sided 45° diamond-mitered aluminum recess
    // Top bevel (deep shadow)
    ctx.fillStyle = champagneChassis ? '#3d3322' : '#050609';
    ctx.beginPath();
    ctx.moveTo(x - bev, y - bev); ctx.lineTo(x + w + bev, y - bev);
    ctx.lineTo(x + w, y); ctx.lineTo(x, y); ctx.closePath(); ctx.fill();

    // Left bevel
    ctx.fillStyle = champagneChassis ? '#594b34' : '#0b0d12';
    ctx.beginPath();
    ctx.moveTo(x - bev, y - bev); ctx.lineTo(x, y);
    ctx.lineTo(x, y + h); ctx.lineTo(x - bev, y + h + bev); ctx.closePath(); ctx.fill();

    // Right bevel
    ctx.fillStyle = champagneChassis ? '#7a684a' : '#141820';
    ctx.beginPath();
    ctx.moveTo(x + w, y); ctx.lineTo(x + w + bev, y - bev);
    ctx.lineTo(x + w + bev, y + h + bev); ctx.lineTo(x + w, y + h); ctx.closePath(); ctx.fill();

    // Bottom bevel (upward machined catchlight)
    ctx.fillStyle = champagneChassis ? '#b5a17d' : '#2a303d';
    ctx.beginPath();
    ctx.moveTo(x, y + h); ctx.lineTo(x + w, y + h);
    ctx.lineTo(x + w + bev, y + h + bev); ctx.lineTo(x - bev, y + h + bev); ctx.closePath(); ctx.fill();

    // Smoked acrylic VFD vacuum cavity
    ctx.fillStyle = bgCol;
    ctx.fillRect(x, y, w, h);

    // Inner depth shadow from top bezel lip
    ctx.fillStyle = this._lgrad(ctx, `vfdshd:${y}`, x, y, x, y + 14, [
      0, 'rgba(0,0,0,0.72)', 1, 'rgba(0,0,0,0)',
    ]);
    ctx.fillRect(x, y, w, 14);

    // Strict clip rect so NO text or phosphor bar can EVER overflow or slice mid-glyph
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 2, y + 2, w - 4, h - 4);
    ctx.clip();

    // Authentic VFD horizontal tungsten cathode filament hairlines & warm end-post glow
    for (let fy = y + 11; fy < y + h - 6; fy += 14) {
      ctx.fillStyle = 'rgba(255, 118, 76, 0.042)';
      ctx.fillRect(x + 4, fy, w - 8, 0.8);
      ctx.fillStyle = 'rgba(255, 132, 72, 0.14)';
      ctx.fillRect(x + 3, fy - 0.5, 5, 1.8);
      ctx.fillRect(x + w - 8, fy - 0.5, 5, 1.8);
    }

    this._curVfdBorder = borderCol;
  }

  _finishVFDGlass(ctx, vx, vy, vw, vh) {
    const x = Math.round(vx), y = Math.round(vy), w = Math.round(vw), h = Math.round(vh);
    if (this.dimmerIdx > 0) {
      ctx.fillStyle = this.dimmerIdx === 1 ? 'rgba(0,0,0,0.24)' : 'rgba(0,0,0,0.48)';
      ctx.fillRect(x, y, w, h);
    }
    ctx.restore(); // End strict VFD inner clip

    // Soft organic optical smoked-glass sheen + settled micro-dust patina
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.fillStyle = this._lgrad(ctx, `vfdglare2:${x}:${y}:${h}`, x, y, x + w * 0.56, y + h * 0.85, [
      0, 'rgba(255,255,255,0.045)',
      0.26, 'rgba(255,255,255,0.016)',
      0.58, 'rgba(255,255,255,0.006)',
      1, 'rgba(255,255,255,0)',
    ]);
    ctx.fillRect(x, y, w, h);
    const dust = getSurfacePattern(ctx, 'glass-dust');
    if (dust) {
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = dust;
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1;
    }
    drawBezelDustRim(ctx, x, y, w, h, 0.26);
    ctx.fillStyle = 'rgba(255, 242, 224, 0.048)';
    ctx.fillRect(x + 2, y + h - 2, w - 4, 1.5);
    ctx.restore();

    // Crisp 1px inner glass seal
    ctx.strokeStyle = this._curVfdBorder || 'rgba(86,248,226,0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }

  /* ---------------- Sculpted Tactile Switches, Lathe-Turned Knobs & Concave Faders ---------------- */
  _drawBtn(ctx, x, y, w, h, label, opts = {}) {
    const ix = Math.round(x), iy = Math.round(y), iw = Math.round(w), ih = Math.round(h);
    const hitIdx = opts.action ? this._addHit(ix, iy - 5, iw, ih + 10, opts.action, opts.param, 0, 0, opts.label || label || '') : -1;
    const hovered = hitIdx >= 0 && this.hoverIdx === hitIdx;
    const gold = !!opts.gold;
    const silver = !!opts.silver;

    // 1.5px dark recessed chassis cutout slot
    ctx.fillStyle = gold ? '#3a2f1c' : silver ? '#48505e' : '#050608';
    ctx.beginPath();
    ctx.roundRect(ix - 1.5, iy - 1.5, iw + 3, ih + 3, 2.5);
    ctx.fill();

    // Tactile machined switch cap
    const capKey = `btn:${gold ? 'g' : silver ? 's' : 'd'}:${hovered ? 1 : 0}:${iy}:${ih}:${opts.accentCap || ''}`;
    const capStops = gold
      ? (hovered ? [0, '#f3e7cf', 0.5, '#e2d2b2', 1, '#c5b28e'] : [0, '#eadcc0', 0.5, '#d5c4a3', 1, '#b8a582'])
      : silver
        ? (hovered ? [0, '#f4f7fc', 0.5, '#dce2ec', 1, '#bcc4d2'] : [0, '#e6ebf2', 0.5, '#cdd4e0', 1, '#aeb7c6'])
        : (hovered ? [0, '#343946', 0.5, '#262a35', 1, '#1a1d24'] : (opts.accentCap
          ? [0, '#331c1c', 1, '#1d1010']
          : [0, '#272b35', 0.45, '#1c1f27', 1, '#12141a']));
    ctx.fillStyle = this._lgrad(ctx, capKey, ix, iy, ix, iy + ih, capStops);
    ctx.beginPath();
    ctx.roundRect(ix, iy, iw, ih, 1.8);
    ctx.fill();

    // Micro top chamfer highlight & bottom shadow edge
    ctx.fillStyle = gold || silver ? 'rgba(255,255,255,0.72)' : 'rgba(255,255,255,0.18)';
    ctx.fillRect(ix + 1, iy, iw - 2, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(ix + 1, iy + ih - 1, iw - 2, 1);

    // Recessed jewel LED indicator lens
    if (opts.led) {
      const lit = !!opts.lit;
      const ledCol = opts.ledColor || '#ff5738';
      const lw = Math.min(13, Math.max(7, iw * 0.26));
      const lx = Math.round(ix + (iw - lw) * 0.5);
      const ly = opts.ledInside ? iy + 3.5 : iy - 6;

      // Dark bezel around LED lens
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(lx - 1, ly - 0.5, lw + 2, 3.5);

      if (lit) {
        ctx.fillStyle = ledCol === '#38f298' || ledCol === '#22a858'
          ? 'rgba(56,242,152,0.32)'
          : ledCol === '#4cf2ff' || ledCol === '#58f2dc'
            ? 'rgba(88,242,220,0.32)'
            : 'rgba(255,95,56,0.35)';
        ctx.fillRect(lx - 2.5, ly - 2, lw + 5, 6.5);
        ctx.fillStyle = ledCol;
        ctx.fillRect(lx, ly, lw, 2.5);
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.fillRect(lx + 1.5, ly + 0.4, Math.max(2, lw - 3), 0.8);
      } else {
        // Authentic unlit dark ruby/emerald acrylic lens
        ctx.fillStyle = ledCol === '#38f298' || ledCol === '#22a858' ? '#0d2618' : '#2a110e';
        ctx.fillRect(lx, ly, lw, 2.5);
      }
    }

    if (label) {
      ctx.font = `600 ${opts.fontSize || 7.8}px ${FONT_UI}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (ih >= 17 && !opts.labelBelow) {
        ctx.fillStyle = gold ? '#221b10' : silver ? '#1a1e26' : (opts.lit ? '#f3f6fc' : '#bcc5d6');
        const yOff = opts.led && opts.ledInside ? 2.5 : 0.5;
        ctx.fillText(label, ix + iw * 0.5, iy + ih * 0.5 + yOff, iw - 4);
      } else {
        ctx.fillStyle = gold ? '#3a2f1d' : silver ? '#2c323c' : '#8e97a8';
        ctx.fillText(label, ix + iw * 0.5, iy + ih + 9, iw + 8);
      }
      ctx.textBaseline = 'alphabetic';
    }
  }

  _drawKnob(ctx, cx, cy, r, label, normVal = 0.72, opts = {}) {
    const ix = Math.round(cx), iy = Math.round(cy), ir = Math.round(r);
    const hitIdx = opts.action ? this._addHit(ix - ir - 6, iy - ir - 6, (ir + 6) * 2, (ir + 6) * 2, opts.action, opts.param) : -1;
    const hovered = hitIdx >= 0 && this.hoverIdx === hitIdx;
    const gold = !!opts.gold;
    const silver = !!opts.silver;

    // 1. Silkscreened radial attenuator tick ring (-135° .. +135°), batched into 2 paths
    const tickCount = ir >= 34 ? 21 : 13;
    const startA = -1.25 * Math.PI;
    const spanA = 1.5 * Math.PI;
    const majorStep = (tickCount - 1) >> 2;
    ctx.save();
    ctx.strokeStyle = opts.tickColor || (gold ? 'rgba(48,36,18,0.68)' : silver ? 'rgba(30,36,48,0.62)' : 'rgba(218,226,240,0.48)');
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let t = 0; t < tickCount; t += majorStep) {
      const a = startA + (t / (tickCount - 1)) * spanA;
      const ca = Math.cos(a), sa = Math.sin(a);
      ctx.moveTo(ix + ca * (ir + 3.5), iy + sa * (ir + 3.5));
      ctx.lineTo(ix + ca * (ir + 8), iy + sa * (ir + 8));
    }
    ctx.stroke();

    ctx.strokeStyle = opts.tickMinorColor || (gold ? 'rgba(48,36,18,0.34)' : silver ? 'rgba(30,36,48,0.3)' : 'rgba(218,226,240,0.2)');
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (let t = 0; t < tickCount; t++) {
      if ((t % majorStep) === 0) continue;
      const a = startA + (t / (tickCount - 1)) * spanA;
      const ca = Math.cos(a), sa = Math.sin(a);
      ctx.moveTo(ix + ca * (ir + 3.5), iy + sa * (ir + 3.5));
      ctx.lineTo(ix + ca * (ir + 5.5), iy + sa * (ir + 5.5));
    }
    ctx.stroke();

    if (ir >= 38) {
      ctx.font = `600 7px ${FONT_MONO}`;
      ctx.fillStyle = gold ? 'rgba(48,36,18,0.65)' : silver ? 'rgba(30,36,48,0.65)' : 'rgba(165,175,192,0.65)';
      ctx.textAlign = 'center';
      ctx.fillText('-∞', ix + Math.cos(startA) * (ir + 14), iy + Math.sin(startA) * (ir + 14) + 3);
      ctx.fillText('0dB', ix + Math.cos(startA + spanA) * (ir + 15), iy + Math.sin(startA + spanA) * (ir + 15) + 3);
    }

    // 2. Directional 45° cast drop shadow + recessed well
    ctx.fillStyle = 'rgba(0, 0, 0, 0.62)';
    ctx.beginPath();
    ctx.arc(ix + 2.5, iy + 4.5, ir + 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = gold ? '#4a3c24' : silver ? '#48505e' : '#050608';
    ctx.beginPath();
    ctx.arc(ix, iy, ir + 1.5, 0, Math.PI * 2);
    ctx.fill();

    // 3. Outer diamond-knurled cylinder skirt (zero-allocation 2-hemisphere batched flutes)
    ctx.fillStyle = gold ? '#967f56' : silver ? '#7d8694' : '#101217';
    ctx.beginPath();
    ctx.arc(ix, iy, ir, 0, Math.PI * 2);
    ctx.fill();

    const flutes = Math.max(24, Math.round(ir * 1.1));
    const rIn = ir - 2.8, rOut = ir - 0.3;
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = gold ? 'rgba(255,244,218,0.32)' : silver ? 'rgba(255,255,255,0.34)' : 'rgba(255,255,255,0.15)';
    ctx.beginPath();
    for (let f = 0; f < flutes; f++) {
      const fa = (f / flutes) * Math.PI * 2;
      if (Math.cos(fa + 0.8) >= 0) {
        const ca = Math.cos(fa), sa = Math.sin(fa);
        ctx.moveTo(ix + ca * rIn, iy + sa * rIn);
        ctx.lineTo(ix + ca * rOut, iy + sa * rOut);
      }
    }
    ctx.stroke();

    ctx.strokeStyle = gold ? 'rgba(255,244,218,0.11)' : silver ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.05)';
    ctx.beginPath();
    for (let f = 0; f < flutes; f++) {
      const fa = (f / flutes) * Math.PI * 2;
      if (Math.cos(fa + 0.8) < 0) {
        const ca = Math.cos(fa), sa = Math.sin(fa);
        ctx.moveTo(ix + ca * rIn, iy + sa * rIn);
        ctx.lineTo(ix + ca * rOut, iy + sa * rOut);
      }
    }
    ctx.stroke();

    // 4. Polished 45° chamfer bevel ring
    const faceR = Math.max(5, ir - 3.2);
    const chamStops = gold
      ? [0, '#fff7e2', 0.5, '#bda578', 1, '#78643e']
      : silver
        ? [0, '#ffffff', 0.5, '#aeb7c6', 1, '#68707e']
        : [0, '#5a6274', 0.45, '#252932', 1, '#0c0e12'];
    ctx.strokeStyle = this._lgrad(ctx, `cham:${gold ? 'g' : silver ? 's' : 'd'}:${ix}:${iy}:${ir}`, ix - ir, iy - ir, ix + ir, iy + ir, chamStops);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(ix, iy, faceR + 0.6, 0, Math.PI * 2);
    ctx.stroke();

    // 5. Spun-aluminum anisotropic conic face
    const kind = gold ? 'g' : silver ? 's' : 'd';
    const conicStops = gold
      ? [0, '#e8d7b6', 0.16, '#fbf0da', 0.33, '#bfab82', 0.5, '#e6d5b4', 0.66, '#f9eed8', 0.84, '#b8a37a', 1, '#e8d7b6']
      : silver
        ? [0, '#d8dfe9', 0.16, '#f7f9fc', 0.33, '#a9b2c0', 0.5, '#dce3ed', 0.66, '#f7f9fc', 0.84, '#a4adbc', 1, '#d8dfe9']
        : [0, '#262a34', 0.16, '#3b4150', 0.33, '#15181f', 0.5, '#252933', 0.66, '#393f4e', 0.84, '#14161d', 1, '#262a34'];
    const conic = this._cgrad(ctx, `kconic:${kind}:${ix}:${iy}`, ix, iy, -0.65, conicStops);
    ctx.fillStyle = conic || this._lgrad(ctx, `klin:${kind}:${ix}:${iy}:${ir}`, ix - faceR, iy - faceR, ix + faceR, iy + faceR, [
      0, conicStops[3], 0.5, conicStops[1], 1, conicStops[5],
    ]);
    ctx.beginPath();
    ctx.arc(ix, iy, faceR, 0, Math.PI * 2);
    ctx.fill();

    // Ultra-fine concentric lathe turning rings
    ctx.strokeStyle = gold || silver ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 0.75;
    for (const frac of [0.38, 0.62, 0.82]) {
      if (faceR * frac > 4) {
        ctx.beginPath();
        ctx.arc(ix, iy, faceR * frac, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    if (hovered) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(ix, iy, ir + 1.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 6. Machined index notch & micro jewel fiber-optic LED
    const ang = startA + Math.max(0, Math.min(1, normVal)) * spanA;
    const ca = Math.cos(ang), sa = Math.sin(ang);

    ctx.strokeStyle = gold || silver ? 'rgba(30,24,16,0.55)' : 'rgba(0,0,0,0.75)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(ix + ca * (faceR * 0.44), iy + sa * (faceR * 0.44));
    ctx.lineTo(ix + ca * (faceR * 0.88), iy + sa * (faceR * 0.88));
    ctx.stroke();

    if (opts.ledDot !== false) {
      const px = ix + ca * (faceR * 0.72);
      const py = iy + sa * (faceR * 0.72);
      const col = opts.ledColor || '#ff4d38';
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.beginPath(); ctx.arc(px, py, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = col === '#58f2dc' ? 'rgba(88,242,220,0.32)'
        : col === '#38bdf8' ? 'rgba(56,189,248,0.34)'
          : col === '#fbbf24' ? 'rgba(251,191,36,0.34)'
            : 'rgba(255,77,56,0.32)';
      ctx.beginPath(); ctx.arc(px, py, 4.0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(px, py, 1.75, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath(); ctx.arc(px - 0.5, py - 0.5, 0.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    if (label) {
      ctx.font = `600 8px ${FONT_UI}`;
      ctx.fillStyle = opts.labelColor || (gold ? '#3a2f1d' : silver ? '#2a303a' : '#949eae');
      ctx.textAlign = 'center';
      ctx.fillText(label, ix, iy + ir + (ir >= 38 ? 18 : 14));
    }
  }

  _drawPhonesJack(ctx, cx, cy, gold = true, darkChassis = true) {
    const ix = Math.round(cx), iy = Math.round(cy);
    // Recessed black mounting collar
    ctx.fillStyle = '#050608';
    ctx.beginPath(); ctx.arc(ix, iy, 9.5, 0, Math.PI * 2); ctx.fill();
    // Knurled brass / chrome barrel nut
    ctx.fillStyle = this._lgrad(ctx, `jack:${gold ? 'g' : 's'}:${ix}:${iy}`, ix - 8, iy - 8, ix + 8, iy + 8, gold
      ? [0, '#f7e3a8', 0.45, '#cfa654', 1, '#785a22']
      : [0, '#f4f7fc', 0.45, '#b6c0ce', 1, '#646d7c']);
    ctx.beginPath(); ctx.arc(ix, iy, 7.8, 0, Math.PI * 2); ctx.fill();
    // Inner chamfered sleeve
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(ix, iy, 5.4, 0, Math.PI * 2); ctx.stroke();
    // Deep 6.35mm bore
    ctx.fillStyle = '#030406';
    ctx.beginPath(); ctx.arc(ix, iy, 4.4, 0, Math.PI * 2); ctx.fill();

    ctx.font = `600 7.2px ${FONT_UI}`;
    ctx.fillStyle = darkChassis ? '#8e97a8' : '#3d311e';
    ctx.textAlign = 'center';
    ctx.fillText('PHONES', ix, iy + 17);
  }

  _drawSourceBank(ctx, x, y, w, h, list, gold = false) {
    const count = list.length;
    const gap = 5;
    const bw = (w - gap * (count - 1)) / count;
    for (let i = 0; i < count; i++) {
      const lit = (this.activeSource % count) === i;
      this._drawBtn(ctx, x + i * (bw + gap), y, bw, h, list[i], {
        gold,
        led: true,
        lit,
        ledColor: i >= count - 3 ? '#ff6438' : '#38f298',
        fontSize: bw < 48 ? 7.2 : 7.8,
        action: 'source',
        param: i,
      });
    }
  }

  _drawFader(ctx, x, y, w, h, dbVal, freqLabel, bandIdx, opts = {}) {
    const ix = Math.round(x), iy = Math.round(y), iw = Math.round(w), ih = Math.round(h);
    const padY = 14;
    const trackTop = iy + padY;
    const trackBot = iy + ih - padY;
    const trackH = trackBot - trackTop;
    const slotX = Math.round(ix + iw * 0.5);

    this._addHit(ix, iy, iw, ih, 'eqSlider', bandIdx, trackTop, trackBot);

    // Calibrated bilateral scale ticks (9 steps, center 0 dB wider)
    for (let t = 0; t <= 8; t++) {
      const ty = Math.round(trackTop + (t / 8) * trackH);
      const isZero = t === 4;
      const major = (t % 2) === 0;
      const tw = isZero ? 9 : major ? 6 : 3.5;
      ctx.fillStyle = opts.silver
        ? (isZero ? 'rgba(20,25,35,0.65)' : 'rgba(20,25,35,0.28)')
        : (isZero ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.16)');
      ctx.fillRect(slotX - tw - 4, ty, tw, isZero ? 1.3 : 0.9);
      ctx.fillRect(slotX + 4, ty, tw, isZero ? 1.3 : 0.9);
    }

    // Recessed dust-shielded fader slot
    ctx.fillStyle = '#030406';
    ctx.fillRect(slotX - 2.5, trackTop - 2, 5, trackH + 4);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(slotX - 2.5, trackTop - 2, 5, trackH + 4);

    // 3D Sculpted concave aluminum fader cap
    const norm = (Math.max(-12, Math.min(12, dbVal)) + 12) / 24;
    const capY = Math.round(trackBot - norm * trackH);
    const capW = Math.min(24, iw - 6);
    const capH = 15;
    const capX = Math.round(slotX - capW * 0.5);

    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(capX - 1, capY - 6, capW + 2, capH + 3);

    ctx.fillStyle = this._lgrad(ctx, `fcap:${capY}:${opts.silver ? 1 : 0}`, capX, capY - 7, capX, capY + 7, [
      0, '#464d5e', 0.2, '#2a2f3b', 0.5, '#14171f', 0.8, '#2d3340', 1, '#191c24',
    ]);
    ctx.beginPath();
    ctx.roundRect(capX, capY - 7.5, capW, capH, 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.24)';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(capX + 0.5, capY - 7, capW - 1, capH - 1);

    // Glowing recessed LED center bar
    const ledCol = opts.ledColor || '#ff453a';
    ctx.fillStyle = 'rgba(255,69,58,0.34)';
    ctx.fillRect(capX + 2, capY - 2, capW - 4, 4);
    ctx.fillStyle = ledCol;
    ctx.fillRect(capX + 3, capY - 1, capW - 6, 2);

    if (freqLabel) {
      ctx.font = `600 8px ${FONT_MONO}`;
      ctx.fillStyle = opts.silver ? '#22262e' : '#9aa3b5';
      ctx.textAlign = 'center';
      ctx.fillText(freqLabel, slotX, iy + ih + 9);
    }
  }

  /* ---------------- High-Density Split-Anode VFD Phosphor Matrix ---------------- */
  _getSprite(key, logW, logH, dpr, drawFn) {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    let entry = this._spriteCache.get(key);
    if (entry) return entry;
    if (this._spriteCache.size >= 24) {
      const oldest = this._spriteCache.keys().next().value;
      if (oldest !== undefined) this._spriteCache.delete(oldest);
    }
    const canvas = document.createElement('canvas');
    const pw = Math.max(1, Math.ceil(logW * dpr));
    const ph = Math.max(1, Math.ceil(logH * dpr));
    canvas.width = pw;
    canvas.height = ph;
    const g = canvas.getContext('2d');
    if (!g) return null;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawFn(g, logW, logH);
    entry = { canvas, logW, logH, pw, ph, dpr };
    this._spriteCache.set(key, entry);
    return entry;
  }

  _drawVFDSpectrumStatic(ctx, x, y, w, h, bands, labels, colors) {
    const count = bands.length;
    const rows = colors.rows || 22;
    const gapY = colors.gapY ?? 1.6;
    const segH = Math.max(1.8, (h - gapY * (rows - 1)) / rows);
    const sh = Math.max(1.6, Math.round(segH * 10) / 10);
    const stepY = segH + gapY;
    const botY = y + h;

    const showDbScale = colors.dbScale !== false && w > 240;
    const scaleReserve = showDbScale ? 26 : 0;
    const plotX = x + scaleReserve;
    const plotW = w - scaleReserve;

    const colW = plotW / count;
    const barW = Math.max(5, Math.round(Math.min(colors.maxBarW || 38, colW * (colors.fillRatio || 0.7))));

    if (showDbScale) {
      ctx.font = `600 7.5px ${FONT_MONO}`;
      ctx.fillStyle = colors.scaleColor || 'rgba(165, 215, 210, 0.45)';
      ctx.textAlign = 'right';
      const marks = [['0', 0.04], ['-6', 0.25], ['-12', 0.48], ['-24', 0.72], ['-40', 0.95]];
      for (const [lbl, frac] of marks) {
        const my = Math.round(y + frac * h);
        ctx.fillText(lbl, x + 20, my + 3);
        ctx.fillStyle = 'rgba(255,255,255,0.04)';
        ctx.fillRect(plotX, my, plotW, 1);
        ctx.fillStyle = colors.scaleColor || 'rgba(165, 215, 210, 0.45)';
      }
    }

    // Neutral dark ZnO unlit anode matrix baked into static plate
    ctx.fillStyle = colors.dim || 'rgba(180, 212, 208, 0.042)';
    for (let b = 0; b < count; b++) {
      const bx = Math.round(plotX + b * colW + (colW - barW) * 0.5);
      for (let r = 0; r < rows; r++) {
        ctx.fillRect(bx, botY - (r + 1) * stepY, barW, sh);
      }
    }

    if (barW >= 14) {
      ctx.fillStyle = 'rgba(3, 6, 8, 0.58)';
      for (let b = 0; b < count; b++) {
        const bx = Math.round(plotX + b * colW + (colW - barW) * 0.5);
        ctx.fillRect(Math.round(bx + barW * 0.5), y, 1, h);
      }
    }

    if (labels) {
      ctx.font = `600 8px ${FONT_MONO}`;
      ctx.fillStyle = colors.label || 'rgba(165, 240, 232, 0.72)';
      ctx.textAlign = 'center';
      const ly = Math.round(botY + 13);
      for (let b = 0; b < count; b++) {
        if (labels[b]) {
          const bx = Math.round(plotX + b * colW + (colW - barW) * 0.5);
          ctx.fillText(labels[b], bx + barW * 0.5, ly);
        }
      }
    }
  }

  _drawVFDSpectrumDynamic(ctx, x, y, w, h, bands, chArr, sr, barBuf, pkBuf, colors) {
    const count = bands.length;
    const rows = colors.rows || 22;
    const gapY = colors.gapY ?? 1.6;
    const segH = Math.max(1.8, (h - gapY * (rows - 1)) / rows);
    const sh = Math.max(1.6, Math.round(segH * 10) / 10);
    const stepY = segH + gapY;
    const botY = y + h;

    const showDbScale = colors.dbScale !== false && w > 240;
    const scaleReserve = showDbScale ? 26 : 0;
    const plotX = x + scaleReserve;
    const plotW = w - scaleReserve;

    const colW = plotW / count;
    const barW = Math.max(5, Math.round(Math.min(colors.maxBarW || 38, colW * (colors.fillRatio || 0.7))));
    const splitAnode = barW >= 14;

    const useFloat = this._curSpecSmooth && chArr.length === this._curSpecSmooth.length;
    const srcArr = useFloat ? this._curSpecSmooth : chArr;
    const bounds = this._getBandBounds(bands, sr, srcArr.length);
    const litArr = this._vfdLit, pkArr = this._vfdPk, trArr = this._vfdTrail, bxArr = this._vfdBx;
    const scaleNorm = useFloat ? 1 : (1 / 255);
    const dt = this._dt;
    const attA = 1 - Math.exp(-dt * 68);
    const relA = 1 - Math.exp(-dt * 32);
    const pkDecay = 1.05 * dt;
    const trDecay = Math.exp(-dt * 5.2);

    for (let b = 0; b < count; b++) {
      const lo = bounds[b * 2], hi = bounds[b * 2 + 1];
      let maxV = 0;
      for (let i = lo; i <= hi; i++) {
        if (srcArr[i] > maxV) maxV = srcArr[i];
      }
      const raw = maxV * scaleNorm;
      const prev = barBuf[b];
      let bar = prev + (raw - prev) * (raw > prev ? attA : relA);
      if (bar < 0.002) bar = 0;
      barBuf[b] = bar;
      let pkVal = Math.max(bar, pkBuf[b] - pkDecay);
      if (pkVal < 0.002) pkVal = 0;
      pkBuf[b] = pkVal;
      let trVal = Math.max(bar, this.trailM[b] * trDecay);
      if (trVal < 0.004) trVal = 0;
      this.trailM[b] = trVal;

      const lit = Math.round(bar * rows);
      litArr[b] = lit > rows ? rows : lit;
      pkArr[b] = pkVal > 0.045 ? Math.min(rows - 1, Math.round(pkVal * rows)) : -1;
      trArr[b] = trVal > 0.05 ? Math.min(rows - 1, Math.round(trVal * rows)) : -1;
      bxArr[b] = Math.round(plotX + b * colW + (colW - barW) * 0.5);
    }

    const bloomCol = colors.bloom || 'rgba(75, 247, 220, 0.075)';
    const hotStart = rows - 4;
    if (this.vfdSubMode === 2) {
      ctx.fillStyle = bloomCol;
      for (let b = 0; b < count; b++) {
        const lit = litArr[b];
        if (lit > 0) {
          const bh = Math.round(lit * stepY);
          ctx.fillRect(bxArr[b] - 2, Math.round(botY - bh - 1), barW + 4, bh + 2);
        }
      }
      ctx.fillStyle = colors.main;
      for (let b = 0; b < count; b++) {
        const contourR = Math.max(0, litArr[b] - 1);
        if (contourR !== pkArr[b]) {
          ctx.fillRect(bxArr[b], botY - (contourR + 1) * stepY, barW, sh);
        }
      }
      ctx.fillStyle = colors.peak;
      for (let b = 0; b < count; b++) {
        const pk = pkArr[b];
        if (pk >= 0) ctx.fillRect(bxArr[b], botY - (pk + 1) * stepY, barW, sh);
      }
    } else {
      ctx.fillStyle = bloomCol;
      ctx.beginPath();
      for (let b = 0; b < count; b++) {
        const lit = litArr[b];
        if (lit > 0) {
          const bh = Math.round(lit * stepY);
          ctx.rect(bxArr[b] - 2, Math.round(botY - bh - 1), barW + 4, bh + 2);
        }
      }
      ctx.fill();

      if (this.vfdSubMode === 1) {
        ctx.fillStyle = colors.trail || 'rgba(86,248,226,0.24)';
        ctx.beginPath();
        for (let b = 0; b < count; b++) {
          const bx = bxArr[b], lit = litArr[b], tr = trArr[b], pk = pkArr[b];
          for (let r = lit; r <= tr; r++) {
            if (r !== pk) ctx.rect(bx, botY - (r + 1) * stepY, barW, sh);
          }
        }
        ctx.fill();
      }

      // Contiguous main phosphor bar per column (1 batched path)
      ctx.fillStyle = colors.main;
      ctx.beginPath();
      for (let b = 0; b < count; b++) {
        const end = Math.min(litArr[b], hotStart);
        if (end > 0) ctx.rect(bxArr[b], botY - end * stepY, barW, end * stepY);
      }
      ctx.fill();

      // Contiguous hot phosphor bar per column (1 batched path)
      ctx.fillStyle = colors.hot;
      ctx.beginPath();
      const hotBot = botY - hotStart * stepY;
      for (let b = 0; b < count; b++) {
        const lit = litArr[b];
        if (lit > hotStart) {
          const hh = (lit - hotStart) * stepY;
          ctx.rect(bxArr[b], hotBot - hh, barW, hh);
        }
      }
      ctx.fill();

      // Crisp horizontal glass dividers cutting exact segment gaps across all columns at once
      const cutGap = Math.max(0.6, stepY - sh);
      ctx.fillStyle = colors.bg || '#040608';
      ctx.beginPath();
      for (let r = 0; r < rows; r++) {
        ctx.rect(plotX - 2, botY - r * stepY - cutGap, plotW + 4, cutGap);
      }
      ctx.fill();

      ctx.fillStyle = colors.peak;
      ctx.beginPath();
      for (let b = 0; b < count; b++) {
        const pk = pkArr[b];
        if (pk >= 0 && (this.vfdSubMode === 1 || pk >= litArr[b])) {
          ctx.rect(bxArr[b], botY - (pk + 1) * stepY, barW, sh);
        }
      }
      ctx.fill();
    }

    // Authentic hot-phosphor inner filament highlight on active top & peak caps
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    const coreH = Math.max(0.8, sh * 0.34);
    ctx.beginPath();
    for (let b = 0; b < count; b++) {
      const pk = pkArr[b];
      if (pk >= 0) {
        ctx.rect(bxArr[b] + 1, botY - (pk + 1) * stepY + 0.5, barW - 2, coreH);
      } else if (litArr[b] > 1) {
        ctx.rect(bxArr[b] + 1, botY - litArr[b] * stepY + 0.5, barW - 2, coreH);
      }
    }
    ctx.fill();

    // Center split-anode dark hairline over active lit columns (1 batched path)
    if (splitAnode) {
      ctx.fillStyle = 'rgba(3, 6, 8, 0.58)';
      ctx.beginPath();
      const halfW = barW * 0.5;
      for (let b = 0; b < count; b++) {
        const lit = litArr[b];
        if (lit > 0) {
          const lh = lit * stepY;
          ctx.rect(Math.round(bxArr[b] + halfW), botY - lh, 1, lh);
        }
      }
      ctx.fill();
    }

    if (colors.eqRowFn) {
      ctx.fillStyle = 'rgba(255, 87, 56, 0.28)';
      ctx.beginPath();
      for (let b = 0; b < count; b++) {
        const eqR = colors.eqRowFn(b, rows);
        ctx.rect(bxArr[b] - 2, botY - (eqR + 1) * stepY - 1, barW + 4, sh + 2);
      }
      ctx.fill();
      ctx.fillStyle = '#ff5738';
      ctx.beginPath();
      for (let b = 0; b < count; b++) {
        const eqR = colors.eqRowFn(b, rows);
        ctx.rect(bxArr[b], botY - (eqR + 1) * stepY, barW, sh);
      }
      ctx.fill();
    }
  }

  _drawVFDSpectrum(ctx, x, y, w, h, bands, labels, chArr, sr, barBuf, pkBuf, colors) {
    const count = bands.length;
    const rows = colors.rows || 22;
    const gapY = colors.gapY ?? 1.6;
    const segH = Math.max(1.8, (h - gapY * (rows - 1)) / rows);
    const sh = Math.max(1.6, Math.round(segH * 10) / 10);
    const stepY = segH + gapY;
    const botY = y + h;

    const showDbScale = colors.dbScale !== false && w > 240;
    const scaleReserve = showDbScale ? 26 : 0;
    const plotX = x + scaleReserve;
    const plotW = w - scaleReserve;

    const colW = plotW / count;
    const barW = Math.max(5, Math.round(Math.min(colors.maxBarW || 38, colW * (colors.fillRatio || 0.7))));
    const splitAnode = barW >= 14;

    if (showDbScale) {
      ctx.font = `600 7.5px ${FONT_MONO}`;
      ctx.fillStyle = colors.scaleColor || 'rgba(165, 215, 210, 0.45)';
      ctx.textAlign = 'right';
      const marks = [['0', 0.04], ['-6', 0.25], ['-12', 0.48], ['-24', 0.72], ['-40', 0.95]];
      for (const [lbl, frac] of marks) {
        const my = Math.round(y + frac * h);
        ctx.fillText(lbl, x + 20, my + 3);
        ctx.fillStyle = 'rgba(255,255,255,0.04)';
        ctx.fillRect(plotX, my, plotW, 1);
        ctx.fillStyle = colors.scaleColor || 'rgba(165, 215, 210, 0.45)';
      }
    }

    const useFloat = this._curSpecSmooth && chArr.length === this._curSpecSmooth.length;
    const srcArr = useFloat ? this._curSpecSmooth : chArr;
    const bounds = this._getBandBounds(bands, sr, srcArr.length);
    const litArr = this._vfdLit, pkArr = this._vfdPk, trArr = this._vfdTrail, bxArr = this._vfdBx;
    const scaleNorm = useFloat ? 1 : (1 / 255);
    const dt = this._dt;
    const attA = 1 - Math.exp(-dt * 68);
    const relA = 1 - Math.exp(-dt * 32);
    const pkDecay = 1.05 * dt;
    const trDecay = Math.exp(-dt * 5.2);

    for (let b = 0; b < count; b++) {
      const lo = bounds[b * 2], hi = bounds[b * 2 + 1];
      let maxV = 0;
      for (let i = lo; i <= hi; i++) {
        if (srcArr[i] > maxV) maxV = srcArr[i];
      }
      const raw = maxV * scaleNorm;
      const prev = barBuf[b];
      let bar = prev + (raw - prev) * (raw > prev ? attA : relA);
      if (bar < 0.002) bar = 0;
      barBuf[b] = bar;
      let pkVal = Math.max(bar, pkBuf[b] - pkDecay);
      if (pkVal < 0.002) pkVal = 0;
      pkBuf[b] = pkVal;
      let trVal = Math.max(bar, this.trailM[b] * trDecay);
      if (trVal < 0.004) trVal = 0;
      this.trailM[b] = trVal;

      litArr[b] = Math.round(bar * rows);
      pkArr[b] = pkVal > 0.045 ? Math.min(rows - 1, Math.round(pkVal * rows)) : -1;
      trArr[b] = trVal > 0.05 ? Math.min(rows - 1, Math.round(trVal * rows)) : -1;
      bxArr[b] = Math.round(plotX + b * colW + (colW - barW) * 0.5);
    }

    // Pass 1: Soft phosphor column bloom
    ctx.fillStyle = colors.bloom || 'rgba(75, 247, 220, 0.075)';
    for (let b = 0; b < count; b++) {
      const lit = litArr[b];
      if (lit > 0) {
        const bh = Math.round(lit * stepY);
        ctx.fillRect(bxArr[b] - 2, Math.round(botY - bh - 1), barW + 4, bh + 2);
      }
    }

    // Pass 2: Neutral dark ZnO unlit anode matrix (never muddy brown!)
    ctx.fillStyle = colors.dim || 'rgba(180, 212, 208, 0.042)';
    for (let b = 0; b < count; b++) {
      const bx = bxArr[b];
      const startR = this.vfdSubMode === 2 ? 0 : (this.vfdSubMode === 1 && trArr[b] >= litArr[b] ? trArr[b] + 1 : litArr[b]);
      for (let r = startR; r < rows; r++) {
        if (r !== pkArr[b]) ctx.fillRect(bx, botY - (r + 1) * stepY, barW, sh);
      }
    }

    const hotStart = rows - 4;
    if (this.vfdSubMode === 2) {
      ctx.fillStyle = colors.main;
      for (let b = 0; b < count; b++) {
        const contourR = Math.max(0, litArr[b] - 1);
        if (contourR !== pkArr[b]) {
          ctx.fillRect(bxArr[b], botY - (contourR + 1) * stepY, barW, sh);
        }
      }
      ctx.fillStyle = colors.peak;
      for (let b = 0; b < count; b++) {
        const pk = pkArr[b];
        if (pk >= 0) ctx.fillRect(bxArr[b], botY - (pk + 1) * stepY, barW, sh);
      }
    } else {
      if (this.vfdSubMode === 1) {
        ctx.fillStyle = colors.trail || 'rgba(86,248,226,0.24)';
        for (let b = 0; b < count; b++) {
          const bx = bxArr[b], lit = litArr[b], tr = trArr[b], pk = pkArr[b];
          for (let r = lit; r <= tr; r++) {
            if (r !== pk) ctx.fillRect(bx, botY - (r + 1) * stepY, barW, sh);
          }
        }
      }

      ctx.fillStyle = colors.main;
      for (let b = 0; b < count; b++) {
        const bx = bxArr[b], end = Math.min(litArr[b], hotStart), pk = pkArr[b];
        const skipCap = this.vfdSubMode === 1;
        for (let r = 0; r < end; r++) {
          if (!skipCap || r !== pk) ctx.fillRect(bx, botY - (r + 1) * stepY, barW, sh);
        }
      }

      ctx.fillStyle = colors.hot;
      for (let b = 0; b < count; b++) {
        const lit = litArr[b];
        if (lit <= hotStart) continue;
        const bx = bxArr[b], pk = pkArr[b];
        const skipCap = this.vfdSubMode === 1;
        for (let r = hotStart; r < lit; r++) {
          if (!skipCap || r !== pk) ctx.fillRect(bx, botY - (r + 1) * stepY, barW, sh);
        }
      }

      ctx.fillStyle = colors.peak;
      for (let b = 0; b < count; b++) {
        const pk = pkArr[b];
        if (pk >= 0 && (this.vfdSubMode === 1 || pk >= litArr[b])) {
          ctx.fillRect(bxArr[b], botY - (pk + 1) * stepY, barW, sh);
        }
      }
    }

    // Authentic hot-phosphor inner filament highlight on active top & peak caps
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    const coreH = Math.max(0.8, sh * 0.34);
    for (let b = 0; b < count; b++) {
      const pk = pkArr[b];
      if (pk >= 0) {
        ctx.fillRect(bxArr[b] + 1, botY - (pk + 1) * stepY + 0.5, barW - 2, coreH);
      } else if (litArr[b] > 1) {
        ctx.fillRect(bxArr[b] + 1, botY - litArr[b] * stepY + 0.5, barW - 2, coreH);
      }
    }

    // Center split-anode dark hairline (signature precision detail of real hi-fi VFD columns)
    if (splitAnode) {
      ctx.fillStyle = 'rgba(3, 6, 8, 0.58)';
      for (let b = 0; b < count; b++) {
        ctx.fillRect(Math.round(bxArr[b] + barW * 0.5), y, 1, h);
      }
    }

    if (colors.eqRowFn) {
      ctx.fillStyle = 'rgba(255, 87, 56, 0.28)';
      for (let b = 0; b < count; b++) {
        const eqR = colors.eqRowFn(b, rows);
        const sy = botY - (eqR + 1) * stepY;
        ctx.fillRect(bxArr[b] - 2, sy - 1, barW + 4, sh + 2);
      }
      ctx.fillStyle = '#ff5738';
      for (let b = 0; b < count; b++) {
        const eqR = colors.eqRowFn(b, rows);
        const sy = botY - (eqR + 1) * stepY;
        ctx.fillRect(bxArr[b], sy, barW, sh);
      }
    }

    if (labels) {
      ctx.font = `600 8px ${FONT_MONO}`;
      ctx.fillStyle = colors.label || 'rgba(165, 240, 232, 0.72)';
      ctx.textAlign = 'center';
      const ly = Math.round(botY + 13);
      for (let b = 0; b < count; b++) {
        if (labels[b]) ctx.fillText(labels[b], bxArr[b] + barW * 0.5, ly);
      }
    }
  }

  /* ---------------- Calibrated Parametric Curve Grid Inside VFD ---------------- */
  _drawVfdParametricPlotStatic(ctx, eqX, plotY, eqW, plotH, color = '#ffa238') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    for (let r = 0; r <= 4; r++) {
      ctx.fillRect(eqX + 22, Math.round(plotY + (r / 4) * plotH), eqW - 24, 1);
    }
    for (let c = 1; c < 5; c++) {
      ctx.fillRect(Math.round(eqX + 22 + (c / 5) * (eqW - 24)), plotY, 1, plotH);
    }

    ctx.font = `600 7.5px ${FONT_MONO}`;
    ctx.fillStyle = color === '#ffa238' ? 'rgba(255,168,72,0.52)' : 'rgba(82,245,223,0.52)';
    ctx.textAlign = 'right';
    const dbLbls = ['+12', '+6', '0', '-6', '-12'];
    for (let r = 0; r <= 4; r++) {
      ctx.fillText(dbLbls[r], eqX + 18, Math.round(plotY + (r / 4) * plotH) + 3);
    }
  }

  _drawVfdParametricPlotDynamic(ctx, eqX, plotY, eqW, plotH, eqGains, data, color = '#ffa238') {
    if (this.showEqLine === false) return;
    const dpr = this._curEffDpr || 2;
    const freqs = this._curEqFreqs || EQ_CENTER_FREQS;
    const qs = this._curEqQs;
    const hasQs = !!qs;
    const dbfb = !!data.dbfb;
    const dsee = !!data.dsee;
    const cc = this._eqPlotCache;

    if (typeof document !== 'undefined' && typeof document.createElement === 'function' && cc) {
      let dirty = !cc.valid || cc.eqX !== eqX || cc.plotY !== plotY || cc.eqW !== eqW || cc.plotH !== plotH
        || cc.color !== color || cc.dpr !== dpr || cc.dbfb !== dbfb || cc.dsee !== dsee || cc.hasQs !== hasQs;
      if (!dirty) {
        for (let k = 0; k < 5; k++) {
          if (cc.gains[k] !== (eqGains[k] || 0) || cc.freqs[k] !== (freqs[k] || EQ_CENTER_FREQS[k])
            || (hasQs && cc.qs[k] !== (qs[k] || 1.1))) {
            dirty = true;
            break;
          }
        }
      }
      if (dirty) {
        const logW = Math.ceil(eqW + 8);
        const logH = Math.ceil(plotH + 10);
        const pw = Math.max(1, Math.ceil(logW * dpr));
        const ph = Math.max(1, Math.ceil(logH * dpr));
        if (!cc.canvas) {
          cc.canvas = document.createElement('canvas');
          cc.ctx = cc.canvas.getContext('2d');
        }
        if (cc.ctx) {
          if (cc.canvas.width !== pw) cc.canvas.width = pw;
          if (cc.canvas.height !== ph) cc.canvas.height = ph;
          const g = cc.ctx;
          g.setTransform(1, 0, 0, 1, 0, 0);
          g.clearRect(0, 0, pw, ph);
          g.setTransform(dpr, 0, 0, dpr, 0, 0);

          const ox = eqX - 4, oy = plotY - 5;
          const px0 = eqX + 24 - ox;
          const pwPlot = eqW - 26;
          const cols = 46;
          const dw = Math.max(2.5, Math.round(pwPlot / cols - 1.8));
          const zeroY = Math.round(plotY + plotH * 0.5) - oy;
          const stemCol = color === '#ffa238' ? 'rgba(255,162,56,0.12)' : 'rgba(82,245,223,0.12)';
          const glowCol = color === '#ffa238' ? 'rgba(255,162,56,0.22)' : 'rgba(82,245,223,0.22)';
          const ys = new Float32Array(cols);
          const xs = new Int16Array(cols);
          for (let c = 0; c < cols; c++) {
            const db = this._eqGainAtHz(eqGains, VFD_PLOT_HZ[c], dbfb, dsee);
            ys[c] = (plotY - oy) + Math.round(((0.5 - db / 26) * plotH) / 3) * 3;
            xs[c] = Math.round(px0 + c * (pwPlot / cols));
          }
          g.fillStyle = stemCol;
          const stemW = Math.max(1, dw - 2);
          for (let c = 0; c < cols; c++) {
            const dy = ys[c];
            if (Math.abs(dy - zeroY) > 3) g.fillRect(xs[c] + 1, Math.min(dy, zeroY), stemW, Math.abs(dy - zeroY));
          }
          g.fillStyle = glowCol;
          for (let c = 0; c < cols; c++) g.fillRect(xs[c] - 1, ys[c] - 2.5, dw + 2, 5);
          g.fillStyle = color;
          for (let c = 0; c < cols; c++) g.fillRect(xs[c], ys[c] - 1.5, dw, 3);

          cc.eqX = eqX; cc.plotY = plotY; cc.eqW = eqW; cc.plotH = plotH;
          cc.color = color; cc.dpr = dpr; cc.w = logW; cc.h = logH;
          cc.dbfb = dbfb; cc.dsee = dsee; cc.hasQs = hasQs;
          for (let k = 0; k < 5; k++) {
            cc.gains[k] = eqGains[k] || 0;
            cc.freqs[k] = freqs[k] || EQ_CENTER_FREQS[k];
            if (hasQs) cc.qs[k] = qs[k] || 1.1;
          }
          cc.valid = true;
        }
      }
      if (cc.valid && cc.canvas) {
        ctx.drawImage(cc.canvas, eqX - 4, plotY - 5, cc.w, cc.h);
        return;
      }
    }

    const px0 = eqX + 24;
    const pw = eqW - 26;
    const cols = 46;
    const dw = Math.max(2.5, Math.round(pw / cols - 1.8));
    const zeroY = Math.round(plotY + plotH * 0.5);
    const stemCol = color === '#ffa238' ? 'rgba(255,162,56,0.12)' : 'rgba(82,245,223,0.12)';
    const glowCol = color === '#ffa238' ? 'rgba(255,162,56,0.22)' : 'rgba(82,245,223,0.22)';
    for (let c = 0; c < cols; c++) {
      const db = this._eqGainAtHz(eqGains, VFD_PLOT_HZ[c], dbfb, dsee);
      const dotY = plotY + Math.round(((0.5 - db / 26) * plotH) / 3) * 3;
      const dx = Math.round(px0 + c * (pw / cols));
      if (Math.abs(dotY - zeroY) > 3) {
        ctx.fillStyle = stemCol;
        ctx.fillRect(dx + 1, Math.min(dotY, zeroY), Math.max(1, dw - 2), Math.abs(dotY - zeroY));
      }
      ctx.fillStyle = glowCol;
      ctx.fillRect(dx - 1, dotY - 2.5, dw + 2, 5);
      ctx.fillStyle = color;
      ctx.fillRect(dx, dotY - 1.5, dw, 3);
    }
  }

  _drawVfdParametricPlot(ctx, eqX, plotY, eqW, plotH, eqGains, data, color = '#ffa238') {
    // Subtle dB & octave calibration graticule
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    for (let r = 0; r <= 4; r++) {
      ctx.fillRect(eqX + 22, Math.round(plotY + (r / 4) * plotH), eqW - 24, 1);
    }
    for (let c = 1; c < 5; c++) {
      ctx.fillRect(Math.round(eqX + 22 + (c / 5) * (eqW - 24)), plotY, 1, plotH);
    }

    ctx.font = `600 7.5px ${FONT_MONO}`;
    ctx.fillStyle = color === '#ffa238' ? 'rgba(255,168,72,0.52)' : 'rgba(82,245,223,0.52)';
    ctx.textAlign = 'right';
    const dbLbls = ['+12', '+6', '0', '-6', '-12'];
    for (let r = 0; r <= 4; r++) {
      ctx.fillText(dbLbls[r], eqX + 18, Math.round(plotY + (r / 4) * plotH) + 3);
    }

    if (this.showEqLine !== false) {
      const px0 = eqX + 24;
      const pw = eqW - 26;
      const cols = 46;
      const dw = Math.max(2.5, Math.round(pw / cols - 1.8));
      const zeroY = Math.round(plotY + plotH * 0.5);

      for (let c = 0; c < cols; c++) {
        const db = this._eqGainAtHz(eqGains, VFD_PLOT_HZ[c], data.dbfb, data.dsee);
        const dotY = plotY + Math.round(((0.5 - db / 26) * plotH) / 3) * 3;
        const dx = Math.round(px0 + c * (pw / cols));

        // Subtle vertical stem from 0dB line when EQ boost/cut is active
        if (Math.abs(dotY - zeroY) > 3) {
          ctx.fillStyle = color === '#ffa238' ? 'rgba(255,162,56,0.12)' : 'rgba(82,245,223,0.12)';
          const top = Math.min(dotY, zeroY);
          ctx.fillRect(dx + 1, top, Math.max(1, dw - 2), Math.abs(dotY - zeroY));
        }

        ctx.fillStyle = color === '#ffa238' ? 'rgba(255,162,56,0.22)' : 'rgba(82,245,223,0.22)';
        ctx.fillRect(dx - 1, dotY - 2.5, dw + 2, 5);
        ctx.fillStyle = color;
        ctx.fillRect(dx, dotY - 1.5, dw, 3);
      }
    }
  }

  /* ---------------- Master Render Router (16 Photorealistic Hardware Decks) ---------------- */
  render(ctx, w, h, mode, data, eqGains, trackTitle, volume = 0.85, dt = 0.01667, eqFreqs = null, eqQs = null) {
    const d = data || {};
    const ds = this.dspState;
    this.hitCount = 0;
    this.volume = volume;
    this._dt = dt > 0.0004 && dt < 0.1 ? dt : 0.01667;
    const eTgt = (d.rmsLin || 0) > 0.00012 ? Math.min(1, d.rmsLin * 3.5) : 0;
    this._energy = eTgt > this._energy ? this._energy + (eTgt - this._energy) * (1 - Math.exp(-this._dt * 34)) : this._energy * Math.exp(-this._dt * 18);
    this._curSpecSmooth = d.specSmooth || null;

    const rawSf = d.soundfield ?? ds?.soundfield ?? 'off';
    this._curSoundfield = rawSf === 'plate' ? 'studio' : rawSf;
    this._curMasterBypass = !!(d.masterBypass ?? ds?.masterBypass);
    this._curEqBypass = !!(d.eqBypass ?? ds?.eqBypass);
    this._curDbfb = !!(d.dbfb ?? ds?.dbfb);
    this._curDsee = !!(d.dsee ?? ds?.dsee);
    this._curSfMix = d.sfMix ?? ds?.sfMix ?? 0.36;
    this._curRoomSize = d.roomSize ?? ds?.roomSize ?? 0.5;

    this._curEqFreqs = eqFreqs || EQ_CENTER_FREQS;
    this._curEqQs = eqQs || null;
    if (this._gradW !== w || this._gradH !== h) {
      this._gradW = w;
      this._gradH = h;
      this._grads.clear();
    }

    const cleanMode = mode.charCodeAt(0) === 115 && mode.startsWith('sony-') ? 'hw-' + mode.slice(5) : mode;
    switch (cleanMode) {
      case 'hw-e2000':    this._drawTAE2000(ctx, w, h, d, eqGains, trackTitle); break;
      case 'hw-tan77':    this._drawTAN77(ctx, w, h, d, trackTitle); break;
      case 'hw-e1000':    this._drawTAE1000(ctx, w, h, d, eqGains, trackTitle); break;
      case 'hw-e9000':    this._drawTAE9000(ctx, w, h, d, eqGains, trackTitle); break;
      case 'hw-av850':    this._drawSTRAV850(ctx, w, h, d, eqGains, trackTitle); break;
      case 'hw-d2020':    this._drawSTRD2020(ctx, w, h, d, eqGains, trackTitle); break;
      case 'hw-sdp777':   this._drawSDP777(ctx, w, h, d, eqGains, trackTitle); break;
      case 'hw-seq711':   this._drawSEQ711(ctx, w, h, d, eqGains); break;
      case 'hw-seq333':   this._drawSEQ333(ctx, w, h, d, eqGains); break;
      case 'hw-seq411':   this._drawSEQ411(ctx, w, h, d, eqGains); break;
      case 'hw-tck950':   this._drawTCK950(ctx, w, h, d, trackTitle); break;
      case 'hw-minidisc': this._drawMDSJB940(ctx, w, h, d, trackTitle); break;
      case 'hw-nagra':    this._drawNagraIVS(ctx, w, h, d, trackTitle); break;
      case 'hw-dorrough': this._drawDorrough40A(ctx, w, h, d, trackTitle); break;
      case 'hw-nixie':    this._drawNixieIN13(ctx, w, h, d, trackTitle); break;
      case 'hw-8200':     this._drawModel8200(ctx, w, h, d, eqGains, trackTitle); break;
      default:            this._drawTAE2000(ctx, w, h, d, eqGains, trackTitle); break;
    }
  }

  /* ==========================================================================
     1. TA-E2000ESD — Rosewood & Brushed Black Digital Control Preamplifier
     ========================================================================== */
  _drawTAE2000(ctx, w, h, data, eqGains, trackTitle) {
    const refH = this.showControls ? 462 : 410;
    const curSf = this._curSoundfield || 'off';
    const sfLabel = this._curMasterBypass ? 'BYPASS / DRY' : (SF_DISPLAY_NAMES[curSf] || curSf.toUpperCase());
    const sr = data.sampleRate || 48000;
    const titleStr = (trackTitle || 'STUDIO MONITOR').toUpperCase();
    const variantKey = `sr:${sr}|vol:${Math.round(this.volume * 100)}|mix:${Math.round((this._curSfMix ?? 0.36) * 100)}|rm:${Math.round((this._curRoomSize ?? 0.5) * 100)}|src:${this.activeSource}|t:${titleStr}`;

    this._renderWithSonyPlate(
      ctx, w, h, 'hw-e2000', 1120, refH, true, variantKey,
      (pctx, rx, ry, rw, rh) => {
        this._drawChassis(pctx, rx, ry, rw, rh, 'black', true);
        this._drawFasciaHeader(pctx, rx, ry, rw, 'SERIES 2000 · REFERENCE', 'DIGITAL PROCESSING CONTROL AMPLIFIER', 'TA-E2000ESD');

        const vx = rx + 28, vy = ry + 54;
        const vw = this.showControls ? rw - 224 : rw - 56;
        const vh = this.showControls ? rh - 178 : rh - 76;
        this._drawVFDWindow(pctx, vx, vy, vw, vh, 'rgba(255,166,58,0.28)', '#060403');

        const splitX = Math.round(vx + vw * 0.46);
        const plotY = vy + 32, plotH = vh - 58;
        const eqX = vx + 12, eqW = splitX - vx - 24;
        const spX = splitX + 10, spW = vw - (splitX - vx) - 24, spH = plotH - 8;

        this._drawVfdParametricPlotStatic(pctx, eqX, plotY, eqW, plotH, '#ffa238');
        pctx.font = `600 8px ${FONT_MONO}`;
        pctx.fillStyle = 'rgba(255,162,56,0.68)';
        pctx.textAlign = 'left';
        pctx.fillText('5-BAND PARAMETRIC RESPONSE (±12 dB)', vx + 14, vy + vh - 9, splitX - vx - 26);

        pctx.fillStyle = 'rgba(255,162,56,0.16)';
        pctx.fillRect(splitX, plotY - 4, 1, plotH + 8);

        this._drawVFDSpectrumStatic(
          pctx, spX, plotY, spW, spH,
          BANDS_13, LABELS_13,
          { label: 'rgba(255,190,115,0.68)', rows: 22 }
        );
        pctx.font = `600 8px ${FONT_MONO}`;
        pctx.fillStyle = 'rgba(88,242,220,0.72)';
        pctx.textAlign = 'right';
        pctx.fillText(titleStr, vx + vw - 14, vy + vh - 9, vw - (splitX - vx) - 28);
        this._finishVFDGlass(pctx, vx, vy, vw, vh);

        let e2000Btns = null;
        if (this.showControls) {
          const rCx = rx + rw - 98;
          this._drawKnob(pctx, rCx, vy + vh * 0.5, 50, 'MASTER ATTENUATOR', this.volume, { action: 'volKnob' });

          const bayX = rx + 28, bayY = vy + vh + 18, bayW = rw - 56, bayH = rh - (vh + 84);
          pctx.fillStyle = '#090b0f';
          pctx.beginPath(); pctx.roundRect(bayX, bayY, bayW, bayH, 3); pctx.fill();
          pctx.strokeStyle = 'rgba(255,255,255,0.09)';
          pctx.strokeRect(bayX + 0.5, bayY + 0.5, bayW - 1, bayH - 1);

          this._drawBtn(pctx, bayX + 14, bayY + 13, 50, 23, 'POWER', { led: true, lit: true, ledColor: '#38f298', action: 'dimmer' });
          this._drawPhonesJack(pctx, bayX + 86, bayY + 25, true, true);

          e2000Btns = [
            { x: bayX + 114, y: bayY + 13, w: 54, h: 23, lbl: 'HALL', act: 'soundfield', prm: 'hall', col: '#ffa238' },
            { x: bayX + 174, y: bayY + 13, w: 60, h: 23, lbl: 'CHURCH', act: 'soundfield', prm: 'church', col: '#ffa238' },
            { x: bayX + 240, y: bayY + 13, w: 52, h: 23, lbl: 'JAZZ', act: 'soundfield', prm: 'jazz', col: '#ffa238' },
            { x: bayX + 298, y: bayY + 13, w: 64, h: 23, lbl: 'STADIUM', act: 'soundfield', prm: 'stadium', col: '#ffa238' },
            { x: bayX + 368, y: bayY + 13, w: 50, h: 23, lbl: 'LIVE', act: 'soundfield', prm: 'live', col: '#ffa238' },
            { x: bayX + 424, y: bayY + 13, w: 58, h: 23, lbl: 'STUDIO', act: 'soundfield', prm: 'studio', col: '#58f2dc' },
            { x: bayX + 488, y: bayY + 13, w: 64, h: 23, lbl: 'CONTOUR', act: 'dbfb', prm: 0, col: '#ff5738' },
            { x: bayX + 558, y: bayY + 13, w: 58, h: 23, lbl: 'AIR HX', act: 'dsee', prm: 0, col: '#58f2dc' },
            { x: bayX + 622, y: bayY + 13, w: 60, h: 23, lbl: 'BYPASS', act: 'toggleMasterBypass', prm: 0, col: '#ff5738' },
            { x: bayX + 688, y: bayY + 13, w: 58, h: 23, lbl: 'DISPLAY', act: 'vfdMode', prm: 0, col: '#ffa238' },
          ];
          for (let i = 0; i < e2000Btns.length; i++) {
            const b = e2000Btns[i];
            const hasLed = b.act !== 'vfdMode';
            this._drawBtn(pctx, b.x, b.y, b.w, b.h, b.lbl, {
              led: hasLed, lit: false, ledColor: b.col, fontSize: 7.4, action: b.act, param: b.prm,
            });
          }

          this._drawSourceBank(pctx, bayX + 114, bayY + bayH - 33, bayW - 274, 21, SOURCES_ES, false);
          this._drawKnob(pctx, bayX + bayW - 104, bayY + bayH * 0.46, 20, 'SPACE MIX', (this._curSfMix ?? 0.36) / 0.85, { ledColor: '#ffa238', action: 'sfMixKnob' });
          this._drawKnob(pctx, bayX + bayW - 40, bayY + bayH * 0.46, 20, 'ROOM SIZE', this._curRoomSize ?? 0.5, { ledColor: '#58f2dc', action: 'roomKnob' });
        }
        return { vx, vy, vw, eqX, eqW, plotY, plotH, spX, spW, spH, e2000Btns };
      },
      (dctx, _rx, _ry, _rw, _rh, extra) => {
        const { vx, vy, vw, eqX, eqW, plotY, plotH, spX, spW, spH, e2000Btns } = extra;
        // Stage 2 live VFD DSP header status (zero static plate rebuild on toggle)
        dctx.fillStyle = '#070504';
        dctx.fillRect(vx + 6, vy + 7, vw - 12, 18);
        dctx.font = `600 9px ${FONT_MONO}`;
        dctx.fillStyle = this._curMasterBypass ? '#ff7a66' : '#ffa238';
        dctx.textAlign = 'left';
        dctx.fillText(`OPTICAL 1 · ${(sr / 1000).toFixed(1)} kHz · SPACE: ${sfLabel}`, vx + 14, vy + 19, vw * 0.58);
        dctx.fillStyle = this._curEqBypass ? '#ff7a66' : '#58f2dc';
        dctx.textAlign = 'right';
        dctx.fillText(`${this._curDbfb ? 'CONTOUR ON' : 'LINEAR'} · ${this._curDsee ? 'AIR HX' : '24-BIT DSP'}`, vx + vw - 14, vy + 19, vw * 0.36);

        if (e2000Btns) {
          for (let i = 0; i < e2000Btns.length; i++) {
            const b = e2000Btns[i];
            if (b.act === 'vfdMode') continue;
            const lit = (b.act === 'soundfield' && !this._curMasterBypass && curSf === b.prm)
              || (b.act === 'dbfb' && this._curDbfb)
              || (b.act === 'dsee' && this._curDsee)
              || (b.act === 'toggleMasterBypass' && this._curMasterBypass);
            this._drawLiveLed(dctx, b.x, b.y, b.w, b.h, lit, b.col);
          }
        }

        const plotData = { ...data, dbfb: this._curDbfb, dsee: this._curDsee };
        this._drawVfdParametricPlotDynamic(dctx, eqX, plotY, eqW, plotH, eqGains, plotData, '#ffa238');
        this._drawVFDSpectrumDynamic(
          dctx, spX, plotY, spW, spH,
          BANDS_13, data.freqMain, sr, this.barsM, this.peaksM,
          { main: '#ffa238', hot: '#ff5238', peak: '#58f2dc', bloom: 'rgba(255,162,56,0.08)', rows: 22 }
        );
      }
    );
  }

  /* ==========================================================================
     2. TA-N77ES — Reference Twin Incandescent Analog Watt/dB Power Amplifier
     ========================================================================== */
  _drawTAN77(ctx, w, h, data, trackTitle) {
    const refH = this.showControls ? 468 : 426;
    const titleStr = (trackTitle || 'OPTICAL FIXED BIAS · DIRECT COUPLED').toUpperCase();
    const dimScale = this.dimmerIdx === 0 ? 1 : this.dimmerIdx === 1 ? 0.7 : 0.42;
    const variantKey = `rng:${this.meterRangeLow ? 1 : 0}|dbfb:${data.dbfb ? 1 : 0}|dsee:${data.dsee ? 1 : 0}|vol:${Math.round(this.volume * 100)}|t:${titleStr}`;

    this._renderWithSonyPlate(
      ctx, w, h, 'hw-tan77', 1100, refH, true, variantKey,
      (pctx, rx, ry, rw, rh) => {
        this._drawChassis(pctx, rx, ry, rw, rh, 'black', true);
        this._drawFasciaHeader(pctx, rx, ry, rw, 'CLASS A · TWIN DRIVE', 'STEREO REFERENCE POWER AMPLIFIER  270W + 270W', 'TA-N77ES');

        const mPadX = 32, mGap = 24;
        const mW = Math.round((rw - mPadX * 2 - mGap) * 0.5);
        const mH = this.showControls ? rh - 146 : rh - 76;
        const mY = ry + 54;
        const a0 = -Math.PI * 0.745, a1 = -Math.PI * 0.255;
        const redSplit = a0 + (a1 - a0) * 0.83;

        const drawVUStatic = (mx, chName) => {
          this._drawVFDWindow(pctx, mx, mY, mW, mH, 'rgba(255,195,110,0.34)', '#140802');

          const dialGlow = this._rgrad(
            pctx, `n77dial:${mx}:${mY}:${this.dimmerIdx}`,
            mx + mW * 0.5, mY + mH * 0.22, 18,
            mx + mW * 0.5, mY + mH * 0.58, mW * 0.72,
            [
              0, `rgba(255, 206, 118, ${0.98 * dimScale})`,
              0.38, `rgba(242, 148, 46, ${0.95 * dimScale})`,
              0.76, `rgba(182, 82, 18, ${0.94 * dimScale})`,
              1, `rgba(88, 30, 6, ${0.96 * dimScale})`,
            ]
          );
          pctx.fillStyle = dialGlow;
          pctx.fillRect(mx, mY, mW, mH);

          const fiber = getSurfacePattern(pctx, 'paper-fiber');
          if (fiber) {
            pctx.save();
            pctx.globalAlpha = 0.24;
            pctx.fillStyle = fiber;
            pctx.fillRect(mx, mY, mW, mH);
            pctx.restore();
          }
          pctx.fillStyle = this._rgrad(pctx, `n77bulbL:${mx}:${mY}:${this.dimmerIdx}`, mx + mW * 0.26, mY + mH * 0.04, 2, mx + mW * 0.26, mY + mH * 0.1, mW * 0.34, [
            0, `rgba(255, 244, 205, ${0.42 * dimScale})`,
            0.5, `rgba(255, 198, 108, ${0.14 * dimScale})`,
            1, 'rgba(255, 160, 60, 0)',
          ]);
          pctx.fillRect(mx, mY, mW, mH);
          pctx.fillStyle = this._rgrad(pctx, `n77bulbR:${mx}:${mY}:${this.dimmerIdx}`, mx + mW * 0.74, mY + mH * 0.04, 2, mx + mW * 0.74, mY + mH * 0.1, mW * 0.34, [
            0, `rgba(255, 244, 205, ${0.42 * dimScale})`,
            0.5, `rgba(255, 198, 108, ${0.14 * dimScale})`,
            1, 'rgba(255, 160, 60, 0)',
          ]);
          pctx.fillRect(mx, mY, mW, mH);

          const pivX = mx + mW * 0.5;
          const pivY = mY + mH * 1.24;
          const arcR = mH * 0.96;

          pctx.strokeStyle = `rgba(255, 240, 205, ${0.28 * dimScale})`;
          pctx.lineWidth = 5;
          pctx.beginPath(); pctx.arc(pivX, pivY, arcR - 4, a0, a1); pctx.stroke();

          pctx.lineWidth = 1.6;
          pctx.strokeStyle = '#1f0d03';
          pctx.beginPath(); pctx.arc(pivX, pivY, arcR, a0, redSplit); pctx.stroke();
          pctx.lineWidth = 2.4;
          pctx.strokeStyle = '#9e1106';
          pctx.beginPath(); pctx.arc(pivX, pivY, arcR, redSplit, a1); pctx.stroke();

          for (let s = 0; s <= 48; s++) {
            const u = s / 48;
            const a = a0 + u * (a1 - a0);
            const c = Math.cos(a), sn = Math.sin(a);
            const isFifth = (s % 4) === 0;
            pctx.strokeStyle = u >= 0.83 ? '#9e1106' : 'rgba(31,13,3,0.75)';
            pctx.lineWidth = isFifth ? 1.2 : 0.75;
            pctx.beginPath();
            pctx.moveTo(pivX + c * arcR, pivY + sn * arcR);
            pctx.lineTo(pivX + c * (arcR + (isFifth ? 6 : 3.5)), pivY + sn * (arcR + (isFifth ? 6 : 3.5)));
            pctx.stroke();
          }

          pctx.textAlign = 'center';
          for (let i = 0; i < N77_MAJOR_MARKS.length; i++) {
            const [u, wLbl, dbLbl] = N77_MAJOR_MARKS[i];
            const a = a0 + u * (a1 - a0);
            const c = Math.cos(a), sn = Math.sin(a);
            const isRed = u >= 0.83;
            pctx.strokeStyle = isRed ? '#9e1106' : '#1b0b02';
            pctx.lineWidth = 1.8;
            pctx.beginPath();
            pctx.moveTo(pivX + c * (arcR - 8), pivY + sn * (arcR - 8));
            pctx.lineTo(pivX + c * (arcR + 8.5), pivY + sn * (arcR + 8.5));
            pctx.stroke();

            pctx.font = `700 9.5px ${FONT_MONO}`;
            pctx.fillStyle = isRed ? '#8f0d04' : '#1b0b02';
            pctx.fillText(wLbl, pivX + c * (arcR + 20), pivY + sn * (arcR + 20));
            pctx.font = `600 8px ${FONT_MONO}`;
            pctx.fillText(dbLbl, pivX + c * (arcR - 18), pivY + sn * (arcR - 18));
          }

          pctx.font = `700 8.5px ${FONT_UI}`;
          pctx.fillStyle = 'rgba(31,13,3,0.78)';
          pctx.fillText('WATTS / 8Ω', mx + 46, mY + 22);
          pctx.fillText('DECIBELS', mx + mW - 46, mY + 22);
          pctx.font = `700 10px ${FONT_UI}`;
          pctx.fillText(`PEAK POWER · ${chName} CHANNEL`, pivX, mY + mH - 36);

          this._finishVFDGlass(pctx, mx, mY, mW, mH);
        };

        const mLX = rx + mPadX;
        const mRX = rx + mPadX + mW + mGap;
        drawVUStatic(mLX, 'LEFT');
        drawVUStatic(mRX, 'RIGHT');

        if (this.showControls) {
          const by = mY + mH + 22;
          this._drawBtn(pctx, rx + 32, by, 58, 26, 'POWER', { led: true, lit: true, ledColor: '#ff5238', action: 'dimmer' });
          this._drawBtn(pctx, rx + 102, by, 64, 26, 'LAMP DIM', { led: true, lit: this.dimmerIdx === 0, ledColor: '#ffa238', action: 'dimmer' });
          this._drawBtn(pctx, rx + 174, by, 76, 26, 'RANGE ×0.1', { led: true, lit: this.meterRangeLow, ledColor: '#ffa238', action: 'meterRange' });
          this._drawBtn(pctx, rx + 258, by, 64, 26, 'CONTOUR', { led: true, lit: data.dbfb, ledColor: '#38f298', action: 'dbfb' });
          this._drawBtn(pctx, rx + 330, by, 64, 26, 'AIR HX', { led: true, lit: data.dsee, ledColor: '#38f298', action: 'dsee' });

          pctx.font = `600 8.5px ${FONT_MONO}`;
          pctx.fillStyle = '#9c927e';
          pctx.textAlign = 'center';
          pctx.fillText(titleStr, rx + rw * 0.58, by + 17, 290);

          this._drawKnob(pctx, rx + rw - 128, by + 13, 21, 'ATTEN L', this.volume, { action: 'volKnob' });
          this._drawKnob(pctx, rx + rw - 58, by + 13, 21, 'ATTEN R', this.volume, { action: 'volKnob' });
        }
        return { mLX, mRX, mY, mW, mH, a0, a1 };
      },
      (dctx, _rx, _ry, _rw, _rh, extra) => {
        const boost = this.meterRangeLow ? 16 : 0;
        const tL = Math.max(0, Math.min(1.02, (data.dbL + 58 + boost) / 58));
        const tR = Math.max(0, Math.min(1.02, (data.dbR + 58 + boost) / 58));
        this.vuHoldL = Math.max(tL, this.vuHoldL - 0.52 * this._dt);
        this.vuHoldR = Math.max(tR, this.vuHoldR - 0.52 * this._dt);
        const subSteps = this._dt > 0.012 ? 2 : 1;
        const hDt = this._dt / subSteps;
        for (let s = 0; s < subSteps; s++) {
          this.vuVelL += ((tL - this.vuPosL) * 1120 - this.vuVelL * 46) * hDt;
          this.vuPosL = Math.max(0, Math.min(1.03, this.vuPosL + this.vuVelL * hDt));
          this.vuVelR += ((tR - this.vuPosR) * 1120 - this.vuVelR * 46) * hDt;
          this.vuPosR = Math.max(0, Math.min(1.03, this.vuPosR + this.vuVelR * hDt));
        }

        const { mLX, mRX, mY, mW, mH, a0, a1 } = extra;
        const drawVUDynamic = (mx, val, holdVal, peakDb) => {
          const pivX = mx + mW * 0.5;
          const pivY = mY + mH * 1.24;
          const arcR = mH * 0.96;
          const xMin = mx + 1, xMax = mx + mW - 1, yMin = mY + 1, yMax = mY + mH - 1;

          const pkLit = peakDb > -2.5;
          dctx.fillStyle = pkLit ? '#ff2a1a' : 'rgba(60,12,8,0.55)';
          dctx.beginPath(); dctx.arc(mx + mW - 22, mY + mH - 20, 3.5, 0, Math.PI * 2); dctx.fill();

          if (holdVal > 0.04) {
            const pa = a0 + holdVal * (a1 - a0);
            const pc = Math.cos(pa), ps = Math.sin(pa);
            dctx.strokeStyle = holdVal > 0.82 ? '#ff2a1a' : '#7c1d0a';
            dctx.lineWidth = 2.2;
            dctx.beginPath();
            dctx.moveTo(pivX + pc * (arcR - 9), pivY + ps * (arcR - 9));
            dctx.lineTo(pivX + pc * (arcR + 10), pivY + ps * (arcR + 10));
            dctx.stroke();
          }

          const na = a0 + val * (a1 - a0);
          const c = Math.cos(na), sn = Math.sin(na);
          const pxPerp = -sn, pyPerp = c;
          const tipR = arcR + 14;
          const rStart = Math.max(16, (yMax - pivY) / sn);
          let rEnd = tipR;
          if (c > 1e-4) rEnd = Math.min(rEnd, (xMax - pivX) / c);
          else if (c < -1e-4) rEnd = Math.min(rEnd, (xMin - pivX) / c);
          rEnd = Math.min(rEnd, (yMin - pivY) / sn);
          const rMid = Math.min(tipR * 0.82, rEnd);

          const rStartS = Math.max(16, (yMax - 4 - pivY) / sn);
          let rEndS = tipR;
          if (c > 1e-4) rEndS = Math.min(rEndS, (xMax - 3.5 - pivX) / c);
          else if (c < -1e-4) rEndS = Math.min(rEndS, (xMin - 3.5 - pivX) / c);
          rEndS = Math.min(rEndS, (yMin - 4 - pivY) / sn);

          dctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
          dctx.beginPath();
          dctx.moveTo(pivX + c * rStartS + pxPerp * 1.6 + 3.5, pivY + sn * rStartS + pyPerp * 1.6 + 4);
          dctx.lineTo(pivX + c * rEndS + 3.5, pivY + sn * rEndS + 4);
          dctx.lineTo(pivX + c * rStartS - pxPerp * 1.6 + 3.5, pivY + sn * rStartS - pyPerp * 1.6 + 4);
          dctx.closePath();
          dctx.fill();

          dctx.fillStyle = '#120702';
          dctx.beginPath();
          dctx.moveTo(pivX + c * rStart + pxPerp * 1.5, pivY + sn * rStart + pyPerp * 1.5);
          dctx.lineTo(pivX + c * rMid + pxPerp * 0.65, pivY + sn * rMid + pyPerp * 0.65);
          dctx.lineTo(pivX + c * rEnd, pivY + sn * rEnd);
          dctx.lineTo(pivX + c * rMid - pxPerp * 0.65, pivY + sn * rMid - pyPerp * 0.65);
          dctx.lineTo(pivX + c * rStart - pxPerp * 1.5, pivY + sn * rStart - pyPerp * 1.5);
          dctx.closePath();
          dctx.fill();

          const capW = 112, capH = 22;
          dctx.fillStyle = '#14161c';
          dctx.beginPath();
          dctx.roundRect(pivX - capW * 0.5, mY + mH - capH + 2, capW, capH, 4);
          dctx.fill();
          dctx.strokeStyle = 'rgba(255,255,255,0.16)';
          dctx.lineWidth = 1;
          dctx.stroke();
          dctx.fillStyle = '#525866';
          dctx.beginPath();
          dctx.arc(pivX - 42, mY + mH - 9, 2.2, 0, Math.PI * 2);
          dctx.moveTo(pivX + 44.2, mY + mH - 9);
          dctx.arc(pivX + 42, mY + mH - 9, 2.2, 0, Math.PI * 2);
          dctx.fill();
        };

        drawVUDynamic(mLX, this.vuPosL, this.vuHoldL, data.dbPeakL);
        drawVUDynamic(mRX, this.vuPosR, this.vuHoldR, data.dbPeakR);
      }
    );
  }

  /* ==========================================================================
     3. TA-E1000ESD — 3-Zone Soundfield Digital Control Preamplifier
     ========================================================================== */
  _drawTAE1000(ctx, w, h, data, eqGains, trackTitle) {
    const { rx, ry, rw, rh } = this._beginDeckStage(ctx, w, h, 1120, this.showControls ? 462 : 410, true);
    this._drawChassis(ctx, rx, ry, rw, rh, 'black', true);
    this._drawFasciaHeader(ctx, rx, ry, rw, 'SERIES 1000 · SOUNDFIELD', 'DIGITAL SOUNDFIELD PROCESSING PREAMPLIFIER', 'TA-E1000ESD');

    const vx = rx + 26, vy = ry + 54;
    const vw = this.showControls ? rw - 210 : rw - 52;
    const vh = this.showControls ? rh - 172 : rh - 76;
    this._drawVFDWindow(ctx, vx, vy, vw, vh, 'rgba(82,245,223,0.24)');

    const z1W = Math.round(vw * 0.27);
    const z2W = Math.round(vw * 0.35);
    const plotY = vy + 32, plotH = vh - 58;

    const curSf = data.soundfield || 'off';
    const roomScale = 0.6 + (data.roomSize ?? 0.5) * 0.8;
    ctx.font = `600 9px ${FONT_MONO}`;
    ctx.fillStyle = '#ff9436';
    ctx.textAlign = 'left';
    ctx.fillText(`SPACE: ${SF_DISPLAY_NAMES[curSf] || curSf.toUpperCase()}`, vx + 14, vy + 19, z1W - 20);

    const erBaseY = plotY + plotH - 6;
    ctx.fillStyle = 'rgba(82,245,223,0.22)';
    ctx.fillRect(vx + 14, erBaseY, z1W - 26, 1);
    // Correlation only shapes the room model while signal is present (noise-floor correlation is meaningless)
    const sigGate = Math.min(1, (data.rmsLin || 0) * 40);
    const pulseBase = (curSf === 'off' ? 0.25 : 0.55) + (data.rmsLin || 0) * 2.2 + Math.abs(1 - (data.corr || 0)) * 0.5 * sigGate;
    for (let r = 0; r < 16; r++) {
      const rxPos = Math.round(vx + 18 + (r / 15) * (z1W - 34));
      const decay = Math.exp(-r * (0.16 / roomScale)) * (0.38 + 0.62 * ((r * 7) % 5) / 4);
      const eh = Math.max(2, Math.round(Math.min(1, decay * pulseBase) * (plotH - 18)));
      ctx.fillStyle = r === 0 ? '#ff6438' : '#52f5df';
      ctx.fillRect(rxPos, erBaseY - eh, 2.5, eh);
    }
    ctx.font = `600 8px ${FONT_MONO}`;
    ctx.fillStyle = 'rgba(82,245,223,0.65)';
    ctx.fillText(`HAAS IMPULSE · ${Math.round(24 * roomScale)} ms`, vx + 14, vy + vh - 9, z1W - 20);

    ctx.fillStyle = 'rgba(82,245,223,0.14)';
    ctx.fillRect(vx + z1W, plotY - 4, 1, plotH + 8);

    ctx.fillStyle = '#52f5df';
    ctx.font = `600 9px ${FONT_MONO}`;
    ctx.fillText('PARAMETRIC CURVE  f1·f2·f3', vx + z1W + 14, vy + 19, z2W - 24);
    this._drawVfdParametricPlot(ctx, vx + z1W + 8, plotY, z2W - 18, plotH, eqGains, data, '#ff9436');
    ctx.font = `600 8px ${FONT_MONO}`;
    ctx.fillStyle = 'rgba(255,148,54,0.68)';
    ctx.fillText((trackTitle || 'LINEAR PCM').toUpperCase(), vx + z1W + 14, vy + vh - 9, z2W - 26);

    ctx.fillStyle = 'rgba(82,245,223,0.14)';
    ctx.fillRect(vx + z1W + z2W, plotY - 4, 1, plotH + 8);

    const spX = vx + z1W + z2W + 10, spW = vw - z1W - z2W - 22;
    ctx.font = `600 9px ${FONT_MONO}`;
    ctx.fillStyle = '#52f5df';
    ctx.textAlign = 'right';
    ctx.fillText(`fs ${(data.sampleRate / 1000).toFixed(1)} kHz`, vx + vw - 14, vy + 19);
    this._drawVFDSpectrum(
      ctx, spX, plotY, spW, plotH - 8,
      BANDS_10, LABELS_10, data.freqMain, data.sampleRate, this.barsM, this.peaksM,
      { main: '#52f5df', hot: '#ff6438', peak: '#ffa844', rows: 22, maxBarW: 20, dbScale: false }
    );
    this._finishVFDGlass(ctx, vx, vy, vw, vh);

    if (this.showControls) {
      const rCx = rx + rw - 92;
      this._drawKnob(ctx, rCx, vy + vh * 0.46, 46, 'MASTER VOLUME', this.volume, { action: 'volKnob' });
      this._drawBtn(ctx, rCx - 32, vy + vh - 18, 64, 20, 'MUTING', { led: true, lit: this.volume < 0.02, action: 'volStep', param: -0.1 });

      const r1Y = vy + vh + 20;
      this._drawBtn(ctx, rx + 26, r1Y, 50, 22, 'POWER', { led: true, lit: true, ledColor: '#38f298', action: 'dimmer' });
      this._drawBtn(ctx, rx + 82, r1Y, 52, 22, 'DIMMER', { action: 'dimmer' });
      this._drawBtn(ctx, rx + 140, r1Y, 56, 22, 'DISPLAY', { action: 'vfdMode' });
      this._drawBtn(ctx, rx + 202, r1Y, 62, 22, 'CONTOUR', { led: true, lit: data.dbfb, action: 'dbfb' });
      this._drawBtn(ctx, rx + 270, r1Y, 58, 22, 'AIR HX', { led: true, lit: data.dsee, ledColor: '#38f298', action: 'dsee' });

      const venues = [['HALL', 'hall'], ['CHURCH', 'church'], ['JAZZ', 'jazz'], ['ARENA', 'stadium'], ['PLATE', 'plate']];
      for (let p = 0; p < venues.length; p++) {
        const [vLbl, vId] = venues[p];
        this._drawBtn(ctx, rx + 338 + p * 54, r1Y, 50, 22, vLbl, {
          led: true, lit: curSf === vId, ledColor: '#ff9436', action: 'soundfield', param: vId,
        });
      }

      this._drawKnob(ctx, rx + rw - 242, r1Y + 26, 20, 'ROOM SIZE', data.roomSize ?? 0.5, { ledColor: '#ff9436', action: 'roomKnob' });
      this._drawKnob(ctx, rx + rw - 174, r1Y + 26, 20, 'SPACE MIX', (data.sfMix ?? 0.36) / 0.85, { ledColor: '#52f5df', action: 'sfMixKnob' });

      const r2Y = ry + rh - 42;
      this._drawPhonesJack(ctx, rx + 48, r2Y + 8, true, true);
      this._drawSourceBank(ctx, rx + 88, r2Y, rw - 360, 21, SOURCES_ES, false);
    }
    this._endDeckStage(ctx);
  }

  /* ==========================================================================
     4. TA-E9000ES — Satin Champagne Gold Reference Control Preamplifier
     ========================================================================== */
  _drawTAE9000(ctx, w, h, data, eqGains, trackTitle) {
    const refH = this.showControls ? 458 : 408;
    const curSf = this._curSoundfield || 'off';
    const sfLabel = this._curMasterBypass ? 'BYPASS / DRY' : (SF_DISPLAY_NAMES[curSf] || curSf.toUpperCase());
    const baseTitle = (trackTitle || 'STUDIO CINEMA · 24-BIT PCM').toUpperCase();
    const variantKey = `src:${this.activeSource}|vol:${Math.round(this.volume * 100)}|t:${baseTitle}`;

    this._renderWithSonyPlate(
      ctx, w, h, 'hw-e9000', 1120, refH, true, variantKey,
      (pctx, rx, ry, rw, rh) => {
        this._drawChassis(pctx, rx, ry, rw, rh, 'champagne', true);
        this._drawFasciaHeader(pctx, rx, ry, rw, 'SERIES 9000 · GOLD', '24-BIT / 96 kHz REFERENCE CONTROL AMPLIFIER', 'TA-E9000ES', { gold: true });

        const vx = this.showControls ? rx + 174 : rx + 28;
        const vy = ry + 54;
        const vw = this.showControls ? rw - 348 : rw - 56;
        const vh = this.showControls ? rh - 166 : rh - 76;
        this._drawVFDWindow(pctx, vx, vy, vw, vh, 'rgba(255,190,85,0.28)', '#060503', true);

        const spX = vx + 16, spY = vy + 38, spW = vw - 32, spH = vh - 62;
        this._drawVFDSpectrumStatic(
          pctx, spX, spY, spW, spH,
          BANDS_18, E9_LABELS,
          { label: 'rgba(255,205,125,0.72)', rows: 22, maxBarW: 24 }
        );
        this._finishVFDGlass(pctx, vx, vy, vw, vh);

        let e9Btns = null;
        if (this.showControls) {
          this._drawKnob(pctx, rx + 88, vy + vh * 0.5, 48, 'INPUT SELECTOR', (this.activeSource % 8) / 8, {
            gold: true, ledDot: false, action: 'source', param: (this.activeSource + 1) % 8,
          });
          this._drawKnob(pctx, rx + rw - 88, vy + vh * 0.5, 48, 'MASTER VOLUME', this.volume, {
            gold: true, ledColor: '#ff4f38', action: 'volKnob',
          });

          const doorX = rx + 174, doorY = vy + vh + 18, doorW = rw - 348, doorH = rh - vh - 86;
          pctx.fillStyle = 'rgba(120, 102, 72, 0.22)';
          pctx.strokeStyle = 'rgba(82, 66, 40, 0.42)';
          pctx.beginPath(); pctx.roundRect(doorX, doorY, doorW, doorH, 3); pctx.fill(); pctx.stroke();

          const specs = [
            ['HALL', 'soundfield', 'hall', '#22a858'],
            ['CHURCH', 'soundfield', 'church', '#22a858'],
            ['JAZZ', 'soundfield', 'jazz', '#22a858'],
            ['STADIUM', 'soundfield', 'stadium', '#22a858'],
            ['LIVE', 'soundfield', 'live', '#22a858'],
            ['STUDIO', 'soundfield', 'studio', '#22a858'],
            ['BYPASS', 'toggleMasterBypass', 0, '#ff5738'],
            ['CONTOUR', 'dbfb', 0, '#ff5738'],
            ['AIR HX', 'dsee', 0, '#22a858'],
            ['DISPLAY', 'vfdMode', 0, '#22a858'],
            ['PLAY / ‖', 'playPause', 0, '#22a858'],
          ];
          const gap = 5;
          const pad = 12;
          const bw = (doorW - pad * 2 - (specs.length - 1) * gap) / specs.length;
          const by = doorY + Math.round((doorH - 25) * 0.5);
          e9Btns = [];
          for (let i = 0; i < specs.length; i++) {
            const [lbl, act, prm, col] = specs[i];
            const bx = doorX + pad + i * (bw + gap);
            const hasLed = act !== 'vfdMode' && act !== 'playPause';
            this._drawBtn(pctx, bx, by, bw, 25, lbl, {
              gold: true, led: hasLed, lit: false, ledColor: col, fontSize: 6.9, action: act, param: prm,
            });
            e9Btns.push({ x: bx, y: by, w: bw, h: 25, act, prm, col });
          }

          this._drawBtn(pctx, rx + 34, doorY + 18, 66, 24, 'STANDBY', { gold: true, led: true, lit: true, ledColor: '#22a858', action: 'dimmer' });
          this._drawPhonesJack(pctx, rx + 128, doorY + 30, true, false);
        }
        return { vx, vy, vw, spX, spY, spW, spH, e9Btns };
      },
      (dctx, _rx, _ry, _rw, _rh, extra) => {
        const { vx, vy, vw, spX, spY, spW, spH, e9Btns } = extra;
        // Stage 2 dynamic VFD title + Soundfield + speaker indicators (zero cache rebuild)
        dctx.fillStyle = '#070604';
        dctx.fillRect(vx + 8, vy + 7, vw - 16, 24);
        dctx.font = `700 12.5px ${FONT_MONO}`;
        dctx.fillStyle = this._curMasterBypass ? '#ff7a66' : '#ffbe55';
        dctx.textAlign = 'left';
        dctx.fillText(`${baseTitle} · ${sfLabel}`, vx + 16, vy + 24, vw - 196);

        dctx.strokeStyle = 'rgba(255,190,85,0.75)';
        dctx.font = `700 8px ${FONT_MONO}`;
        dctx.textAlign = 'center';
        for (let s = 0; s < 6; s++) {
          const bx = vx + vw - 168 + s * 26;
          dctx.strokeRect(bx + 0.5, vy + 11.5, 22, 15);
          dctx.fillStyle = s === 5 && this._curDbfb ? '#ff5738' : (s >= 3 && s <= 4 && !this._curMasterBypass && curSf !== 'off') ? '#5ef7df' : '#ffe29e';
          dctx.fillText(E9_SPK[s], bx + 11, vy + 22);
        }

        if (e9Btns) {
          for (let i = 0; i < e9Btns.length; i++) {
            const b = e9Btns[i];
            if (b.act === 'vfdMode' || b.act === 'playPause') continue;
            const lit = (b.act === 'soundfield' && !this._curMasterBypass && curSf === b.prm)
              || (b.act === 'toggleMasterBypass' && this._curMasterBypass)
              || (b.act === 'dbfb' && this._curDbfb)
              || (b.act === 'dsee' && this._curDsee);
            this._drawLiveLed(dctx, b.x, b.y, b.w, b.h, lit, b.col);
          }
        }

        this._drawVFDSpectrumDynamic(
          dctx, spX, spY, spW, spH,
          BANDS_18, data.freqMain, data.sampleRate, this.barsM, this.peaksM,
          { main: '#ffb84d', hot: '#fff4d2', peak: '#5ef7df', bloom: 'rgba(255,184,77,0.09)', rows: 22, maxBarW: 24 }
        );
      }
    );
  }

  /* ==========================================================================
     5. STR-AV850 — Quartz Synthesis VFD Receiver + Direct 10-Key Pad
     ========================================================================== */
  _drawSTRAV850(ctx, w, h, data, eqGains, trackTitle) {
    const refH = this.showControls ? 458 : 408;
    const curSf = this._curSoundfield || 'off';
    const sfLabel = this._curMasterBypass ? 'BYPASS / DRY' : (SF_DISPLAY_NAMES[curSf] || curSf.toUpperCase());
    const titleStr = (trackTitle || 'STUDIO MONITOR BUS').toUpperCase();
    const variantKey = `t:${titleStr}`;

    this._renderWithSonyPlate(
      ctx, w, h, 'hw-av850', 1120, refH, false, variantKey,
      (pctx, rx, ry, rw, rh) => {
        this._drawChassis(pctx, rx, ry, rw, rh, 'black', false);
        this._drawFasciaHeader(pctx, rx, ry, rw, 'QUARTZ · LEGATO LINEAR', 'FM STEREO / DIGITAL SPECTRUM RECEIVER', 'STR-AV850', {
          accentLine: '#b92b2b',
        });

        const vx = rx + 26, vy = ry + 56;
        const vw = this.showControls ? Math.round(rw * 0.67) : rw - 52;
        const vh = this.showControls ? rh - 160 : rh - 78;
        this._drawVFDWindow(pctx, vx, vy, vw, vh, 'rgba(86,248,226,0.22)');

        const leftW = Math.round(vw * 0.43);
        const lx = vx + 16;
        const pill = (bx, bw, txt, bg, fg, on) => {
          pctx.fillStyle = on ? bg : 'rgba(255,255,255,0.035)';
          pctx.fillRect(Math.round(bx), vy + 14, bw, 15);
          pctx.font = `700 8px ${FONT_MONO}`;
          pctx.fillStyle = on ? fg : 'rgba(255,255,255,0.18)';
          pctx.textAlign = 'center';
          pctx.fillText(txt, bx + bw * 0.5, vy + 24.5);
        };
        pill(lx + 66, 52, 'STEREO', '#ff4f38', '#ffffff', true);
        pill(lx + 124, 62, 'QUARTZ', 'rgba(75,247,220,0.22)', '#4bf7dc', true);

        pctx.font = `600 10.5px ${FONT_MONO}`;
        pctx.fillStyle = '#ff9642';
        pctx.textAlign = 'left';
        pctx.fillText(titleStr, lx, vy + 98, leftW - 24);

        const volY = vy + vh - 34;
        pctx.font = `600 8px ${FONT_MONO}`;
        pctx.fillStyle = 'rgba(86,248,226,0.62)';
        pctx.fillText('ELECTRONIC ATTENUATOR  dB', lx, volY - 6);
        const segs = 24, sw = (leftW - 26) / segs;
        const stepW = Math.max(2, Math.round(sw - 2));
        pctx.fillStyle = 'rgba(180,215,210,0.05)';
        for (let i = 0; i < segs; i++) pctx.fillRect(Math.round(lx + i * sw), volY, stepW, 11);

        pctx.fillStyle = 'rgba(86,248,226,0.14)';
        pctx.fillRect(vx + leftW + 2, vy + 14, 1, vh - 28);

        const spX = vx + leftW + 12, spY = vy + 16, spW = vw - leftW - 26, spH = vh - 42;
        this._drawVFDSpectrumStatic(
          pctx, spX, spY, spW, spH,
          BANDS_7, LABELS_7,
          { rows: 22 }
        );
        this._finishVFDGlass(pctx, vx, vy, vw, vh);

        let avBtns = null;
        if (this.showControls) {
          const kx = vx + vw + 22, kw = rw - vw - 74;
          pctx.font = `600 8px ${FONT_UI}`;
          pctx.fillStyle = '#8b93a4';
          pctx.textAlign = 'left';
          pctx.fillText('DIRECT ACCESS / MEMORY PRESETS', kx, vy + 9);

          const kCols = 5, kbw = (kw - 20) / 5;
          for (let i = 0; i < 10; i++) {
            const col = i % kCols, row = (i / kCols) | 0;
            this._drawBtn(pctx, kx + col * (kbw + 5), vy + 18 + row * 28, kbw, 22, AV850_KEYS[i], {
              action: 'presetSlot', param: (i % 5) + 1,
            });
          }

          const vpy = vy + 90;
          pctx.fillStyle = '#8b93a4';
          pctx.textAlign = 'left';
          pctx.fillText('MASTER VOLUME ATTENUATOR', kx, vpy - 6);
          this._drawBtn(pctx, kx, vpy, (kw - 8) * 0.5, 32, '▼ -dB', { action: 'volStep', param: -0.07 });
          this._drawBtn(pctx, kx + (kw + 8) * 0.5, vpy, (kw - 8) * 0.5, 32, '▲ +dB', {
            led: true, lit: true, ledInside: true, ledColor: '#ff453a', action: 'volStep', param: 0.07,
          });

          const dpy = vpy + 46;
          const third = (kw - 10) / 3;
          avBtns = [
            { x: kx, y: dpy, w: third, h: 24, lbl: 'CONTOUR', act: 'dbfb', prm: 0, col: '#ff5738' },
            { x: kx + third + 5, y: dpy, w: third, h: 24, lbl: 'AIR HX', act: 'dsee', prm: 0, col: '#38f298' },
            { x: kx + (third + 5) * 2, y: dpy, w: third, h: 24, lbl: 'BYPASS', act: 'toggleMasterBypass', prm: 0, col: '#ff5738' },
            { x: kx, y: dpy + 36, w: third, h: 24, lbl: 'HALL', act: 'soundfield', prm: 'hall', col: '#ffa238' },
            { x: kx + third + 5, y: dpy + 36, w: third, h: 24, lbl: 'JAZZ', act: 'soundfield', prm: 'jazz', col: '#ffa238' },
            { x: kx + (third + 5) * 2, y: dpy + 36, w: third, h: 24, lbl: 'STADIUM', act: 'soundfield', prm: 'stadium', col: '#ffa238' },
            { x: kx, y: dpy + 68, w: third, h: 24, lbl: 'LIVE', act: 'soundfield', prm: 'live', col: '#ffa238' },
            { x: kx + third + 5, y: dpy + 68, w: third, h: 24, lbl: 'STUDIO', act: 'soundfield', prm: 'studio', col: '#58f2dc' },
            { x: kx + (third + 5) * 2, y: dpy + 68, w: third, h: 24, lbl: 'MODE', act: 'vfdMode', prm: 0, col: '#4bf7dc' },
          ];
          pctx.font = `600 7.5px ${FONT_UI}`;
          pctx.fillStyle = '#8b93a4';
          pctx.textAlign = 'left';
          pctx.fillText('DSP SOUNDFIELD MATRIX', kx, dpy + 31);
          for (let i = 0; i < avBtns.length; i++) {
            const b = avBtns[i];
            const hasLed = b.act !== 'vfdMode';
            this._drawBtn(pctx, b.x, b.y, b.w, b.h, b.lbl, {
              led: hasLed, lit: false, ledColor: b.col, fontSize: 7.3, action: b.act, param: b.prm,
            });
          }

          const by = ry + rh - 60;
          this._drawBtn(pctx, rx + 26, by, 54, 25, 'POWER', { accentCap: true, led: true, lit: true, ledColor: '#38f298', action: 'dimmer' });
          this._drawPhonesJack(pctx, rx + 106, by + 12, true, true);
          this._drawBtn(pctx, rx + 138, by, 56, 25, 'DIMMER', { action: 'dimmer' });
          this._drawBtn(pctx, rx + 200, by, 58, 25, 'PLAY/‖', { action: 'playPause' });
          this._drawSourceBank(pctx, rx + 274, by, rw - 300, 25, SOURCES_AV, false);
        }
        return { lx, vy, leftW, volY, segs, sw, stepW, spX, spY, spW, spH, avBtns };
      },
      (dctx, _rx, _ry, _rw, _rh, extra) => {
        const { lx, vy, leftW, volY, segs, sw, stepW, spX, spY, spW, spH, avBtns } = extra;
        // Live WIDE AIR pill (depends on correlation)
        const wideOn = this._curDsee || Math.abs(data.corr || 0) < 0.85;
        dctx.fillStyle = wideOn ? 'rgba(75,247,220,0.22)' : 'rgba(255,255,255,0.035)';
        dctx.fillRect(Math.round(lx), vy + 14, 60, 15);
        dctx.font = `700 8px ${FONT_MONO}`;
        dctx.fillStyle = wideOn ? '#4bf7dc' : 'rgba(255,255,255,0.18)';
        dctx.textAlign = 'center';
        dctx.fillText('WIDE AIR', lx + 30, vy + 24.5);

        // Live CONTOUR pill in Stage 2
        dctx.fillStyle = this._curDbfb ? '#ff7a22' : 'rgba(255,255,255,0.035)';
        dctx.fillRect(Math.round(lx + 192), vy + 14, 56, 15);
        dctx.fillStyle = this._curDbfb ? '#08090c' : 'rgba(255,255,255,0.18)';
        dctx.fillText('CONTOUR', lx + 220, vy + 24.5);

        // Live Soundfield / Bypass VFD badge
        dctx.fillStyle = '#070a0c';
        dctx.fillRect(lx, vy + 112, leftW - 22, 18);
        dctx.font = `700 9px ${FONT_MONO}`;
        dctx.textAlign = 'left';
        dctx.fillStyle = this._curMasterBypass ? '#ff6448' : (curSf !== 'off' ? '#4bf7dc' : 'rgba(255,255,255,0.45)');
        dctx.fillText(`DSP: ${sfLabel}`, lx, vy + 124, leftW - 24);

        if (avBtns) {
          for (let i = 0; i < avBtns.length; i++) {
            const b = avBtns[i];
            if (b.act === 'vfdMode') continue;
            const lit = (b.act === 'soundfield' && !this._curMasterBypass && curSf === b.prm)
              || (b.act === 'dbfb' && this._curDbfb)
              || (b.act === 'dsee' && this._curDsee)
              || (b.act === 'toggleMasterBypass' && this._curMasterBypass);
            this._drawLiveLed(dctx, b.x, b.y, b.w, b.h, lit, b.col);
          }
        }

        // Live frequency / pitch readout (cached when unchanged)
        dctx.font = `700 32px ${FONT_MONO}`;
        dctx.textAlign = 'left';
        const freqQ = data.pitch && data.pitch.freq > 0 ? Math.round(data.pitch.freq * 10) : -1;
        if (this._av850FreqQ !== freqQ) {
          this._av850FreqQ = freqQ;
          this._av850FreqStr = freqQ > 0 ? `${(freqQ * 0.1).toFixed(1)} Hz` : 'FM 98.75';
        }
        const freqTxt = this._av850FreqStr;
        dctx.fillStyle = 'rgba(86,248,226,0.16)';
        dctx.fillText(freqTxt, lx + 1, vy + 72, leftW - 24);
        dctx.fillStyle = '#56f8e2';
        dctx.fillText(freqTxt, lx, vy + 72, leftW - 24);

        // Lit attenuator segments (unlit already baked in Stage 1)
        const litVol = Math.min(segs, Math.round(this.volume * segs));
        if (litVol > 0) {
          dctx.fillStyle = '#4bf7dc';
          dctx.beginPath();
          for (let i = 0, end = Math.min(litVol, segs - 4); i < end; i++) {
            dctx.rect(Math.round(lx + i * sw), volY, stepW, 11);
          }
          dctx.fill();
          if (litVol > segs - 4) {
            dctx.fillStyle = '#ff5738';
            dctx.beginPath();
            for (let i = segs - 4; i < litVol; i++) {
              dctx.rect(Math.round(lx + i * sw), volY, stepW, 11);
            }
            dctx.fill();
          }
        }

        this._drawVFDSpectrumDynamic(
          dctx, spX, spY, spW, spH,
          BANDS_7, data.freqMain, data.sampleRate, this.barsM, this.peaksM,
          { main: '#4bf7dc', hot: '#ff6438', peak: '#ff9648', rows: 22 }
        );
      }
    );
  }

  /* ==========================================================================
     6. STR-D2020 — Digital Optical Reference Receiver (11-Band Wide VFD)
     ========================================================================== */
  _drawSTRD2020(ctx, w, h, data, eqGains, trackTitle) {
    const { rx, ry, rw, rh } = this._beginDeckStage(ctx, w, h, 1120, this.showControls ? 458 : 408, false);
    this._drawChassis(ctx, rx, ry, rw, rh, 'black', false);
    this._drawFasciaHeader(ctx, rx, ry, rw, 'OPTICAL · 130W+130W', 'DIGITAL OPTICAL STEREO CONTROL RECEIVER', 'STR-D2020');

    const vx = rx + 26, vy = ry + 54;
    const vw = this.showControls ? rw - 216 : rw - 52;
    const vh = this.showControls ? rh - 166 : rh - 76;
    this._drawVFDWindow(ctx, vx, vy, vw, vh, 'rgba(84,245,232,0.24)');

    const srKhz = (data.sampleRate / 1000).toFixed(1);
    ctx.font = `600 9px ${FONT_MONO}`;
    ctx.fillStyle = '#ff6838';
    ctx.textAlign = 'left';
    ctx.fillText(`OPTICAL PLL LOCK:  [32k]  [${srKhz === '44.1' ? '■ ' : ''}44.1k]  [${srKhz !== '44.1' ? '■ ' : ''}48k]`, vx + 16, vy + 19, vw * 0.54);
    ctx.fillStyle = '#54f5e8';
    ctx.textAlign = 'right';
    ctx.fillText(`LOW ${(eqGains[0] >= 0 ? '+' : '') + eqGains[0]}dB  ·  MID ${(eqGains[2] >= 0 ? '+' : '') + eqGains[2]}dB  ·  HIGH ${(eqGains[4] >= 0 ? '+' : '') + eqGains[4]}dB`, vx + vw - 16, vy + 19, vw * 0.44);

    this._drawVFDSpectrum(
      ctx, vx + 16, vy + 32, vw - 32, vh - 58,
      BANDS_11, LABELS_11, data.freqMain, data.sampleRate, this.barsM, this.peaksM,
      { main: '#54f5e8', hot: '#ff6838', peak: '#ffffff', rows: 22, maxBarW: 38 }
    );
    this._finishVFDGlass(ctx, vx, vy, vw, vh);

    if (this.showControls) {
      const rCx = rx + rw - 96;
      this._drawKnob(ctx, rCx, vy + vh * 0.48, 50, 'MASTER VOLUME', this.volume, { action: 'volKnob' });

      const r1Y = vy + vh + 20;
      this._drawBtn(ctx, rx + 26, r1Y, 54, 24, 'POWER', { led: true, lit: true, ledColor: '#38f298', action: 'dimmer' });
      this._drawPhonesJack(ctx, rx + 106, r1Y + 12, true, true);

      const bmt = [
        ['CONTOUR', 'dbfb', data.dbfb],
        ['VOCAL EQ', 'presetSlot', this.activePresetSlot === 4],
        ['AIR HX', 'dsee', data.dsee],
        ['FLAT EQ', 'eqPreset', false],
        ['DISPLAY', 'vfdMode', false],
        ['DIMMER', 'dimmer', this.dimmerIdx > 0],
      ];
      bmt.forEach(([lbl, act, lit], i) => {
        const param = act === 'presetSlot' ? 4 : act === 'eqPreset' ? 'flat' : 0;
        this._drawBtn(ctx, rx + 140 + i * 68, r1Y, 62, 24, lbl, { led: true, lit, action: act, param });
      });

      ctx.font = `600 8px ${FONT_MONO}`;
      ctx.fillStyle = '#8b95a6';
      ctx.textAlign = 'right';
      ctx.fillText((trackTitle || 'OPTICAL DIRECT').toUpperCase(), rx + rw - 32, r1Y + 16, 260);

      this._drawSourceBank(ctx, rx + 140, ry + rh - 42, rw - 294, 21, ['OPTICAL', 'CD', 'DAT', 'TUNER', 'PHONO', 'VIDEO 1', 'VIDEO 2'], false);
    }
    this._endDeckStage(ctx);
  }

  /* ==========================================================================
     7. SDP-777ES — Slimline 1.5U Rack Digital Surround & Phase Processor
     ========================================================================== */
  _drawSDP777(ctx, w, h, data, eqGains, trackTitle) {
    const { rx, ry, rw, rh } = this._beginDeckStage(ctx, w, h, 1120, this.showControls ? 336 : 296, true);
    this._drawChassis(ctx, rx, ry, rw, rh, 'black', true);
    this._drawFasciaHeader(ctx, rx, ry, rw, '1.5U RACK · SURROUND DSP', 'DIGITAL DELAY & PHASE SPECTRUM PROCESSOR', 'SDP-777ES');

    const vx = rx + 26, vy = ry + 50;
    const vw = rw - 52;
    const vh = this.showControls ? rh - 118 : rh - 68;
    this._drawVFDWindow(ctx, vx, vy, vw, vh, 'rgba(72,240,228,0.24)');

    const curSf = data.soundfield || 'off';
    const leftW = Math.round(vw * 0.38);
    ctx.font = `600 9px ${FONT_MONO}`;
    ctx.fillStyle = '#ff5238';
    ctx.textAlign = 'left';
    ctx.fillText(`SPACE: ${SF_DISPLAY_NAMES[curSf] || curSf.toUpperCase()}  ·  HAAS MATRIX`, vx + 16, vy + 20, leftW - 24);

    ctx.font = `700 30px ${FONT_MONO}`;
    ctx.fillStyle = '#48f0e4';
    const delayMs = (18 + (data.roomSize ?? 0.5) * 24 + Math.abs(1 - data.corr) * 8).toFixed(1);
    ctx.fillText(`${delayMs} ms`, vx + 16, vy + 62, leftW - 24);

    ctx.font = `600 9.5px ${FONT_MONO}`;
    ctx.fillStyle = '#ffa238';
    ctx.fillText(`PHASE ${(data.corr >= 0 ? '+' : '') + data.corr.toFixed(2)}  ·  ECHO ${Math.round((data.delayMix || 0) * 133)}%`, vx + 16, vy + 88, leftW - 24);
    ctx.fillStyle = 'rgba(72,240,228,0.68)';
    ctx.fillText((trackTitle || 'SURROUND MATRIX PROCESSOR').toUpperCase(), vx + 16, vy + vh - 12, leftW - 24);

    ctx.fillStyle = 'rgba(72,240,228,0.14)';
    ctx.fillRect(vx + leftW, vy + 12, 1, vh - 24);

    this._drawVFDSpectrum(
      ctx, vx + leftW + 12, vy + 14, vw - leftW - 26, vh - 36,
      BANDS_9, LABELS_9, data.freqMain, data.sampleRate, this.barsM, this.peaksM,
      { main: '#48f0e4', hot: '#ff5238', peak: '#ffd166', rows: 18, maxBarW: 36 }
    );
    this._finishVFDGlass(ctx, vx, vy, vw, vh);

    if (this.showControls) {
      const by = vy + vh + 18;
      const keys = [
        ['POWER', 'dimmer', 0, true],
        ['HALL', 'soundfield', 'hall', curSf === 'hall'],
        ['JAZZ', 'soundfield', 'jazz', curSf === 'jazz'],
        ['ARENA', 'soundfield', 'stadium', curSf === 'stadium'],
        ['PLATE', 'soundfield', 'plate', curSf === 'plate'],
        ['CONTOUR', 'dbfb', 0, data.dbfb],
        ['DISPLAY', 'vfdMode', 0, false],
        ['DIRECT', 'soundfield', 'off', curSf === 'off'],
      ];
      const bw = 74;
      keys.forEach(([lbl, act, param, lit], i) => {
        this._drawBtn(ctx, rx + 26 + i * (bw + 6), by, bw, 24, lbl, {
          led: true, lit, ledColor: i === 0 || i === 7 ? '#38f298' : '#ff5238', action: act, param,
        });
      });
      this._drawKnob(ctx, rx + rw - 118, by + 11, 18, 'SPACE MIX', (data.sfMix ?? 0.36) / 0.85, { ledColor: '#48f0e4', action: 'sfMixKnob' });
      this._drawKnob(ctx, rx + rw - 52, by + 11, 18, 'ECHO MIX', (data.delayMix ?? 0) / 0.75, { ledColor: '#ffa238', action: 'echoKnob' });
    }
    this._endDeckStage(ctx);
  }

  /* ==========================================================================
     8. SEQ-711 — Dual 7-Band Cyan VFD + Vermilion EQ Curve + Cursor Pad
     ========================================================================== */
  _drawSEQ711(ctx, w, h, data, eqGains) {
    const { rx, ry, rw, rh } = this._beginDeckStage(ctx, w, h, 1120, this.showControls ? 452 : 408, true);
    this._drawChassis(ctx, rx, ry, rw, rh, 'black', true);
    this._drawFasciaHeader(ctx, rx, ry, rw, 'PROGRAMMABLE RTA', 'DUAL STEREO SPECTRUM GRAPHIC EQUALIZER', 'SEQ-711');

    const vx = rx + 26, vy = ry + 54;
    const vw = this.showControls ? Math.round(rw * 0.68) : rw - 52;
    const vh = this.showControls ? rh - 124 : rh - 76;
    this._drawVFDWindow(ctx, vx, vy, vw, vh, 'rgba(76,242,255,0.22)');

    ctx.font = `600 8.5px ${FONT_MONO}`;
    ctx.fillStyle = '#ff6b4a';
    ctx.textAlign = 'left';
    ctx.fillText('DUAL CHANNEL SPECTRUM + EQ OVERLAY', vx + 16, vy + 19, vw * 0.44);

    for (let pf = 1; pf <= 5; pf++) {
      const px = Math.round(vx + vw - 196 + (pf - 1) * 36);
      const active = this.activePresetSlot === pf;
      ctx.strokeStyle = active ? '#4cf2ff' : 'rgba(76,242,255,0.22)';
      ctx.strokeRect(px + 0.5, vy + 8.5, 28, 14);
      ctx.fillStyle = active ? '#4cf2ff' : 'rgba(76,242,255,0.28)';
      ctx.textAlign = 'center';
      ctx.fillText(`M${pf}`, px + 14, vy + 18.5);
    }

    const halfW = Math.round((vw - 68) * 0.5);
    const eqRowFn = (b, rows) => {
      const eqIdx = Math.min(4, Math.floor((b / 6) * 4.99));
      return Math.max(0, Math.min(rows - 1, Math.round(((eqGains[eqIdx] + 12) / 24) * (rows - 1))));
    };

    this._drawVFDSpectrum(
      ctx, vx + 16, vy + 32, halfW, vh - 58,
      BANDS_7, LABELS_7, data.freqL, data.sampleRate, this.barsL, this.peaksL,
      { main: '#4cf2ff', hot: '#4cf2ff', peak: '#ffffff', rows: 21, eqRowFn, dbScale: false }
    );
    ctx.font = `600 7.5px ${FONT_MONO}`;
    ctx.fillStyle = 'rgba(255,130,90,0.75)';
    ctx.textAlign = 'center';
    ['+12', '+6', '0', '-6', '-12'].forEach((lbl, idx) => {
      ctx.fillText(lbl, vx + vw * 0.5, vy + 38 + idx * ((vh - 68) / 4));
    });
    this._drawVFDSpectrum(
      ctx, vx + vw - 16 - halfW, vy + 32, halfW, vh - 58,
      BANDS_7, LABELS_7, data.freqR, data.sampleRate, this.barsR, this.peaksR,
      { main: '#4cf2ff', hot: '#4cf2ff', peak: '#ffffff', rows: 21, eqRowFn, dbScale: false }
    );
    this._finishVFDGlass(ctx, vx, vy, vw, vh);

    if (this.showControls) {
      const px = vx + vw + 22, pw = rw - vw - 74;
      ctx.font = `600 8px ${FONT_UI}`;
      ctx.fillStyle = '#8e96a6';
      ctx.textAlign = 'center';
      ctx.fillText('ELECTRONIC CURSOR CONTROL', px + pw * 0.5, vy + 11);

      const cx = px + pw * 0.5, cy = vy + 76;
      this._drawBtn(ctx, cx - 28, cy - 44, 56, 24, '▲ +dB', { action: 'eqPreset', param: 'sonyClear' });
      this._drawBtn(ctx, cx - 28, cy + 20, 56, 24, '▼ -dB', { action: 'eqPreset', param: 'lateNight' });
      this._drawBtn(ctx, cx - 88, cy - 12, 54, 24, '◄ BAND', { action: 'vfdMode' });
      this._drawBtn(ctx, cx + 34, cy - 12, 54, 24, 'BAND ►', { action: 'vfdMode' });

      const pbw = (pw - 16) / 5;
      for (let p = 1; p <= 5; p++) {
        this._drawBtn(ctx, px + (p - 1) * (pbw + 4), vy + 144, pbw, 23, `M${p}`, {
          led: true, lit: this.activePresetSlot === p, ledColor: '#4cf2ff', action: 'presetSlot', param: p,
        });
      }

      const hbw = (pw - 10) / 3;
      this._drawBtn(ctx, px, vy + 184, hbw, 24, 'CONTOUR', { led: true, lit: data.dbfb, action: 'dbfb' });
      this._drawBtn(ctx, px + hbw + 5, vy + 184, hbw, 24, 'FLAT', { action: 'eqPreset', param: 'flat' });
      this._drawBtn(ctx, px + (hbw + 5) * 2, vy + 184, hbw, 24, 'DISPLAY', { action: 'vfdMode' });

      const by = ry + rh - 46;
      this._drawBtn(ctx, rx + 26, by, 54, 23, 'POWER', { led: true, lit: true, ledColor: '#38f298', action: 'dimmer' });
      this._drawBtn(ctx, rx + 88, by, 58, 23, 'EQ ON', { led: true, lit: true, ledColor: '#ff5738', action: 'dsee' });
      this._drawBtn(ctx, rx + 152, by, 58, 23, 'LINE', { action: 'source', param: 0 });
      this._drawBtn(ctx, rx + 216, by, 58, 23, 'TAPE', { action: 'source', param: 1 });
      this._drawBtn(ctx, rx + 280, by, 62, 23, 'DIMMER', { action: 'dimmer' });
    }
    this._endDeckStage(ctx);
  }

  /* ==========================================================================
     9. SEQ-333ES — Satin Champagne Gold Dual 10-Band RTA + Pink Noise Cal
     ========================================================================== */
  _drawSEQ333(ctx, w, h, data) {
    const { rx, ry, rw, rh } = this._beginDeckStage(ctx, w, h, 1120, this.showControls ? 456 : 408, true);
    this._drawChassis(ctx, rx, ry, rw, rh, 'champagne', true);
    this._drawFasciaHeader(ctx, rx, ry, rw, 'SERIES 333 · RTA', 'COMPUTER CONTROLLED 10-BAND REAL-TIME ANALYZER', 'SEQ-333ES', { gold: true });

    const vx = rx + 28, vy = ry + 54;
    const vw = rw - 56;
    const vh = this.showControls ? rh - 142 : rh - 76;
    this._drawVFDWindow(ctx, vx, vy, vw, vh, 'rgba(94,247,223,0.25)', '#040708', true);

    const halfW = Math.round((vw - 60) * 0.5);
    ctx.font = `600 9px ${FONT_MONO}`;
    ctx.fillStyle = '#ffd078';
    ctx.textAlign = 'left';
    ctx.fillText('LEFT CHANNEL · 10-BAND RTA', vx + 18, vy + 19);
    ctx.fillText('RIGHT CHANNEL · 10-BAND RTA', vx + vw - 18 - halfW, vy + 19);

    this._drawVFDSpectrum(
      ctx, vx + 18, vy + 30, halfW, vh - 56,
      BANDS_10, LABELS_10, data.freqL, data.sampleRate, this.barsL, this.peaksL,
      { main: '#5ef7df', hot: '#5ef7df', peak: '#ff9d3b', label: 'rgba(255,220,155,0.78)', rows: 22 }
    );
    this._drawVFDSpectrum(
      ctx, vx + vw - 18 - halfW, vy + 30, halfW, vh - 56,
      BANDS_10, LABELS_10, data.freqR, data.sampleRate, this.barsR, this.peaksR,
      { main: '#5ef7df', hot: '#5ef7df', peak: '#ff9d3b', label: 'rgba(255,220,155,0.78)', rows: 22 }
    );
    this._finishVFDGlass(ctx, vx, vy, vw, vh);

    if (this.showControls) {
      const by = vy + vh + 22;
      this._drawBtn(ctx, rx + 28, by, 54, 25, 'POWER', { gold: true, led: true, lit: true, ledColor: '#22a858', action: 'dimmer' });
      this._drawBtn(ctx, rx + 90, by, 84, 25, 'PINK NOISE', { gold: true, led: true, lit: false, ledColor: '#ff4f38', action: 'pink' });
      this._drawBtn(ctx, rx + 180, by, 62, 25, 'DISPLAY', { gold: true, action: 'vfdMode' });
      this._drawBtn(ctx, rx + 248, by, 54, 25, 'FLAT', { gold: true, action: 'eqPreset', param: 'flat' });
      this._drawBtn(ctx, rx + 308, by, 62, 25, 'CONTOUR', { gold: true, led: true, lit: data.dbfb, action: 'dbfb' });

      for (let m = 1; m <= 5; m++) {
        this._drawBtn(ctx, rx + 384 + (m - 1) * 42, by, 36, 25, `M${m}`, {
          gold: true, led: true, lit: this.activePresetSlot === m, ledColor: '#d94826', action: 'presetSlot', param: m,
        });
      }

      const b10Start = rx + 608, b10W = (rw - 636 - 9 * 4) / 10;
      for (let b = 0; b < 10; b++) {
        this._drawBtn(ctx, b10Start + b * (b10W + 4), by, b10W, 25, LABELS_10[b], {
          gold: true, fontSize: 7.2, action: 'vfdMode',
        });
      }
    }
    this._endDeckStage(ctx);
  }

  /* ==========================================================================
     10. SEQ-411 — 14 Concave Illuminated Graphic Faders + VFD Bridge
     ========================================================================== */
  _drawSEQ411(ctx, w, h, data, eqGains) {
    const { rx, ry, rw, rh } = this._beginDeckStage(ctx, w, h, 1120, this.showControls ? 446 : 408, false);
    this._drawChassis(ctx, rx, ry, rw, rh, 'black', false);
    this._drawFasciaHeader(ctx, rx, ry, rw, 'LINEAR GRAPHIC', '14-FADER ILLUMINATED STEREO GRAPHIC EQUALIZER', 'SEQ-411');

    if (this.showControls) {
      const sideW = Math.round(rw * 0.31);
      const midW = rw - sideW * 2 - 76;
      const midX = rx + 38 + sideW;
      const topY = ry + 64, areaH = rh - 128;

      const draw7Sliders = (sx, title) => {
        ctx.font = `600 8px ${FONT_UI}`;
        ctx.fillStyle = '#8e97a8';
        ctx.textAlign = 'center';
        ctx.fillText(title, sx + sideW * 0.5, topY - 7);
        const fw = sideW / 7;
        for (let i = 0; i < 7; i++) {
          const bandIdx = Math.min(4, Math.round((i / 6) * 4));
          this._drawFader(ctx, sx + i * fw, topY, fw, areaH, eqGains[bandIdx] || 0, LABELS_7[i], bandIdx, { ledColor: '#ff453a' });
        }
      };

      draw7Sliders(rx + 24, 'LEFT CHANNEL (±12 dB)');
      draw7Sliders(midX + midW + 14, 'RIGHT CHANNEL (±12 dB)');

      this._drawVFDWindow(ctx, midX, topY, midW, areaH, 'rgba(78,242,232,0.24)');
      this._drawVFDSpectrum(
        ctx, midX + 12, topY + 18, midW - 24, areaH - 42,
        BANDS_7, LABELS_7, data.freqMain, data.sampleRate, this.barsM, this.peaksM,
        { main: '#4ef2e8', hot: '#ff4f3b', peak: '#ffd166', rows: 21, dbScale: false }
      );
      this._finishVFDGlass(ctx, midX, topY, midW, areaH);

      const by = ry + rh - 42;
      this._drawBtn(ctx, rx + 26, by, 56, 22, 'POWER', { led: true, lit: true, ledColor: '#38f298', action: 'dimmer' });
      this._drawBtn(ctx, midX, by, 68, 22, 'EQ ON/OFF', { led: true, lit: true, action: 'eqPreset', param: 'sonyClear' });
      this._drawBtn(ctx, midX + 74, by, 58, 22, 'FLAT', { action: 'eqPreset', param: 'flat' });
      this._drawBtn(ctx, midX + 138, by, 64, 22, 'CONTOUR', { led: true, lit: data.dbfb, action: 'dbfb' });
      this._drawBtn(ctx, midX + 208, by, 66, 22, 'DISPLAY', { action: 'vfdMode' });
    } else {
      const vx = rx + 26, vy = ry + 54, vw = rw - 52, vh = rh - 76;
      this._drawVFDWindow(ctx, vx, vy, vw, vh, 'rgba(78,242,232,0.24)');
      this._drawVFDSpectrum(
        ctx, vx + 18, vy + 20, vw - 36, vh - 46,
        BANDS_11, LABELS_11, data.freqMain, data.sampleRate, this.barsM, this.peaksM,
        { main: '#4ef2e8', hot: '#ff4f3b', peak: '#ffd166', rows: 22 }
      );
      this._finishVFDGlass(ctx, vx, vy, vw, vh);
    }
    this._endDeckStage(ctx);
  }

  /* ==========================================================================
     11. TC-K950ES — 3-Head Dual Capstan Reference Tape Deck + 28-Seg Meter
     ========================================================================== */
  _drawTCK950(ctx, w, h, data, trackTitle) {
    const refH = this.showControls ? 452 : 408;
    const tapePct = Math.round((data.tapeDrive || 0) * 100);
    const titleStr = (trackTitle || 'SOURCE MONITOR').toUpperCase();
    const variantKey = `dbfb:${data.dbfb ? 1 : 0}|vol:${Math.round(this.volume * 100)}|td:${tapePct}|t:${titleStr}`;

    this._renderWithSonyPlate(
      ctx, w, h, 'hw-tck950', 1120, refH, true, variantKey,
      (pctx, rx, ry, rw, rh) => {
        this._drawChassis(pctx, rx, ry, rw, rh, 'black', true);
        this._drawFasciaHeader(pctx, rx, ry, rw, '3-HEAD · DUAL CAPSTAN', 'LASER AMORPHOUS REFERENCE CASSETTE DECK', 'TC-K950ES');

        let vx = rx + 28, vw = rw - 56;
        const vy = ry + 54;
        const vh = this.showControls ? rh - 144 : rh - 76;
        let hubY = 0, hubLX = 0, hubRX = 0;

        if (this.showControls) {
          const wellW = 248;
          this._drawVFDWindow(pctx, rx + 28, vy, wellW, vh, 'rgba(216,180,106,0.28)', '#08090c');

          const winX = rx + 48, winY = vy + 24, winW = wellW - 40, winH = vh - 54;
          pctx.fillStyle = this._lgrad(pctx, `tapewin:${winY}`, winX, winY, winX, winY + winH, [
            0, 'rgba(255, 182, 85, 0.16)', 0.5, 'rgba(255, 152, 54, 0.08)', 1, 'rgba(20, 14, 8, 0.4)',
          ]);
          pctx.fillRect(winX, winY, winW, winH);
          pctx.strokeStyle = 'rgba(229,196,122,0.28)';
          pctx.strokeRect(winX + 0.5, winY + 0.5, winW - 1, winH - 1);

          hubY = winY + winH * 0.5;
          hubLX = rx + 100;
          hubRX = rx + 204;
          for (let side = 0; side < 2; side++) {
            const hx = side === 0 ? hubLX : hubRX;
            pctx.fillStyle = 'rgba(32, 20, 14, 0.92)';
            pctx.beginPath(); pctx.arc(hx, hubY, side === 0 ? 34 : 29, 0, Math.PI * 2); pctx.fill();
          }

          pctx.fillStyle = '#171a22';
          pctx.fillRect(winX + 34, winY + winH - 16, winW - 68, 16);
          pctx.font = `600 7.5px ${FONT_MONO}`;
          pctx.fillStyle = '#e5c47a';
          pctx.textAlign = 'center';
          pctx.fillText('PC-OCC LASER AMORPHOUS · TYPE IV', rx + 28 + wellW * 0.5, vy + vh - 9);
          this._finishVFDGlass(pctx, rx + 28, vy, wellW, vh);

          vx = rx + 28 + wellW + 20;
          vw = rw - wellW - 76;
        }

        this._drawVFDWindow(pctx, vx, vy, vw, vh, 'rgba(255,160,54,0.25)');

        pctx.font = `700 24px ${FONT_MONO}`;
        pctx.fillStyle = '#56f5de';
        pctx.textAlign = 'left';
        pctx.fillText('04:28', vx + 16, vy + 36);

        pctx.font = `600 9.5px ${FONT_MONO}`;
        pctx.fillStyle = '#ffa036';
        pctx.fillText(`HX PRO  ·  TAPE SAT ${tapePct}%  ·  ${titleStr}`, vx + 108, vy + 32, vw - 126);

        const mX = vx + 36, mW = vw - 54;
        const segs = 28, sw = mW / segs, segW = Math.max(2, Math.round(sw - 2));

        pctx.font = `700 9.5px ${FONT_MONO}`;
        pctx.fillStyle = '#56f5de';
        pctx.fillText('L', mX - 18, vy + 64);
        pctx.fillText('R', mX - 18, vy + 92);

        pctx.font = `600 7.2px ${FONT_MONO}`;
        pctx.fillStyle = 'rgba(255,190,115,0.65)';
        pctx.textAlign = 'center';
        const dbStops = [['-40', 0.04], ['-20', 0.28], ['-10', 0.5], ['-3', 0.68], ['0', 0.78], ['+4', 0.89], ['+8', 0.98]];
        for (const [lbl, u] of dbStops) {
          if (u >= 0.78) pctx.fillStyle = '#ff6848';
          pctx.fillText(lbl, mX + u * mW, vy + 78.5);
        }

        // Unlit L/R 28-segment meter backdrops baked into static plate
        pctx.fillStyle = 'rgba(180,215,210,0.05)';
        for (const my of [vy + 55, vy + 83]) {
          for (let i = 0; i < segs; i++) pctx.fillRect(Math.round(mX + i * sw), my, segW, 10);
        }

        const spX = vx + 16, spY = vy + 108, spW = vw - 32, spH = vh - 132;
        this._drawVFDSpectrumStatic(
          pctx, spX, spY, spW, spH,
          BANDS_13, LABELS_13,
          { rows: 14, dbScale: false }
        );
        this._finishVFDGlass(pctx, vx, vy, vw, vh);

        if (this.showControls) {
          const by = vy + vh + 20;
          this._drawBtn(pctx, rx + 28, by, 54, 25, 'POWER', { led: true, lit: true, ledColor: '#38f298', action: 'dimmer' });
          this._drawPhonesJack(pctx, rx + 106, by + 12, true, true);
          for (let i = 0; i < TCK950_TRANS.length; i++) {
            const [lbl, act] = TCK950_TRANS[i];
            this._drawBtn(pctx, rx + 144 + i * 74, by, 68, 25, lbl, {
              led: i === 1 || (act === 'dbfb' && data.dbfb),
              lit: i === 1 || (act === 'dbfb' && data.dbfb),
              ledColor: i === 1 ? '#38f298' : '#ffa036',
              action: act,
            });
          }
          this._drawKnob(pctx, rx + rw - 120, by + 12, 20, 'REC LEVEL', this.volume, { action: 'volKnob' });
          this._drawKnob(pctx, rx + rw - 52, by + 12, 20, 'TAPE DRIVE', data.tapeDrive ?? 0, { ledColor: '#ffa036', action: 'tapeKnob' });
        }
        return { hubY, hubLX, hubRX, mX, sw, segW, segs, vy, spX, spY, spW, spH };
      },
      (dctx, _rx, _ry, _rw, _rh, extra) => {
        const { hubY, hubLX, hubRX, mX, sw, segW, segs, vy, spX, spY, spW, spH } = extra;
        if (this.showControls && hubY) {
          this.reelAngle += (0.96 + (data.rmsLin || 0) * 4.8) * this._dt;
          const effDpr = this._curEffDpr || 2;
          const hubSpr = this._getSprite(`tck950-hub:${effDpr}`, 46, 46, effDpr, (g) => {
            g.translate(23, 23);
            g.fillStyle = '#1b1e26';
            g.beginPath(); g.arc(0, 0, 20, 0, Math.PI * 2); g.fill();
            g.strokeStyle = '#e5c47a';
            g.lineWidth = 2;
            g.beginPath(); g.arc(0, 0, 20, 0, Math.PI * 2); g.stroke();
            g.beginPath();
            for (let k = 0; k < 6; k++) {
              const a = (k / 6) * Math.PI * 2;
              g.moveTo(Math.cos(a) * 7, Math.sin(a) * 7);
              g.lineTo(Math.cos(a) * 18, Math.sin(a) * 18);
            }
            g.stroke();
            g.fillStyle = '#07080b';
            g.beginPath(); g.arc(0, 0, 6, 0, Math.PI * 2); g.fill();
          });
          for (let side = 0; side < 2; side++) {
            const hx = side === 0 ? hubLX : hubRX;
            dctx.save();
            dctx.translate(hx, hubY);
            dctx.rotate(-this.reelAngle);
            if (hubSpr) {
              dctx.drawImage(hubSpr.canvas, -23, -23, 46, 46);
            } else {
              dctx.fillStyle = '#1b1e26';
              dctx.beginPath(); dctx.arc(0, 0, 20, 0, Math.PI * 2); dctx.fill();
              dctx.strokeStyle = '#e5c47a';
              dctx.lineWidth = 2;
              dctx.beginPath(); dctx.arc(0, 0, 20, 0, Math.PI * 2); dctx.stroke();
              dctx.beginPath();
              for (let k = 0; k < 6; k++) {
                const a = (k / 6) * Math.PI * 2;
                dctx.moveTo(Math.cos(a) * 7, Math.sin(a) * 7);
                dctx.lineTo(Math.cos(a) * 18, Math.sin(a) * 18);
              }
              dctx.stroke();
              dctx.fillStyle = '#07080b';
              dctx.beginPath(); dctx.arc(0, 0, 6, 0, Math.PI * 2); dctx.fill();
            }
            dctx.restore();
          }
        }

        const lN = Math.max(0, Math.min(1, (data.dbL + 52) / 54));
        const rN = Math.max(0, Math.min(1, (data.dbR + 52) / 54));
        const holdDecay = 0.30 * this._dt;
        this.vuHoldL = Math.max(lN, this.vuHoldL - holdDecay);
        this.vuHoldR = Math.max(rN, this.vuHoldR - holdDecay);
        const litL = Math.min(segs, Math.round(lN * segs));
        const pkL = this.vuHoldL > 0.05 ? Math.min(segs - 1, Math.round(this.vuHoldL * segs)) : -1;
        const litR = Math.min(segs, Math.round(rN * segs));
        const pkR = this.vuHoldR > 0.05 ? Math.min(segs - 1, Math.round(this.vuHoldR * segs)) : -1;
        const hotCut = segs - 6;
        dctx.fillStyle = '#56f5de';
        dctx.beginPath();
        for (let i = 0, end = Math.min(litL, hotCut); i < end; i++) dctx.rect(Math.round(mX + i * sw), vy + 55, segW, 10);
        if (pkL >= litL && pkL < hotCut) dctx.rect(Math.round(mX + pkL * sw), vy + 55, segW, 10);
        for (let i = 0, end = Math.min(litR, hotCut); i < end; i++) dctx.rect(Math.round(mX + i * sw), vy + 83, segW, 10);
        if (pkR >= litR && pkR < hotCut) dctx.rect(Math.round(mX + pkR * sw), vy + 83, segW, 10);
        dctx.fill();
        dctx.fillStyle = '#ff5238';
        dctx.beginPath();
        for (let i = hotCut; i < litL; i++) dctx.rect(Math.round(mX + i * sw), vy + 55, segW, 10);
        if (pkL >= litL && pkL >= hotCut) dctx.rect(Math.round(mX + pkL * sw), vy + 55, segW, 10);
        for (let i = hotCut; i < litR; i++) dctx.rect(Math.round(mX + i * sw), vy + 83, segW, 10);
        if (pkR >= litR && pkR >= hotCut) dctx.rect(Math.round(mX + pkR * sw), vy + 83, segW, 10);
        dctx.fill();

        this._drawVFDSpectrumDynamic(
          dctx, spX, spY, spW, spH,
          BANDS_13, data.freqMain, data.sampleRate, this.barsM, this.peaksM,
          { main: '#ffa036', hot: '#ff4f38', peak: '#56f5de', rows: 14, dbScale: false }
        );
      }
    );
  }

  /* ==========================================================================
     12. MDS-JB940 — Slot-Load Digital Deck + 32-Seg Ice-Blue Bargraph
     ========================================================================== */
  _drawMDSJB940(ctx, w, h, data, trackTitle) {
    const refH = this.showControls ? 426 : 390;
    const titleStr = (trackTitle || 'PCM / TYPE-R DIGITAL').toUpperCase();
    const variantKey = `t:${titleStr}`;

    this._renderWithSonyPlate(
      ctx, w, h, 'hw-minidisc', 1100, refH, false, variantKey,
      (pctx, rx, ry, rw, rh) => {
        this._drawChassis(pctx, rx, ry, rw, rh, 'black', false);
        this._drawFasciaHeader(pctx, rx, ry, rw, '24-BIT · TYPE-R DSP', 'DIGITAL OPTICAL MASTERING RECORDER', 'MDS-JB940');

        const slotW = Math.round(rw * 0.34), slotX = Math.round(rx + (rw - slotW) * 0.5);
        pctx.fillStyle = '#040507';
        pctx.beginPath(); pctx.roundRect(slotX, ry + 16, slotW, 9, 2); pctx.fill();
        pctx.strokeStyle = 'rgba(255,255,255,0.12)';
        pctx.strokeRect(slotX + 0.5, ry + 16.5, slotW - 1, 8);

        const vx = rx + 28, vy = ry + 54;
        const vw = this.showControls ? rw - 216 : rw - 56;
        const vh = this.showControls ? rh - 134 : rh - 76;
        this._drawVFDWindow(pctx, vx, vy, vw, vh, 'rgba(165,228,255,0.24)', '#03070c');

        const dcx = vx + 58, dcy = vy + 64;
        pctx.strokeStyle = 'rgba(180,235,255,0.42)';
        pctx.strokeRect(dcx - 32.5, dcy - 32.5, 65, 65);

        pctx.font = `700 18px ${FONT_MONO}`;
        pctx.fillStyle = '#d4f6ff';
        pctx.textAlign = 'left';
        pctx.fillText(titleStr, vx + 110, vy + 46, vw - 128);

        const mX = vx + 110, mW = vw - 130, segs = 32, sw = mW / segs, segW = Math.max(2, Math.round(sw - 2));
        pctx.font = `700 9px ${FONT_MONO}`;
        pctx.fillStyle = '#d4f6ff';
        pctx.fillText('L', mX - 14, vy + 94);
        pctx.fillText('R', mX - 14, vy + 112);

        pctx.fillStyle = 'rgba(184,242,255,0.06)';
        for (const my of [vy + 86, vy + 104]) {
          for (let i = 0; i < segs; i++) pctx.fillRect(Math.round(mX + i * sw), my, segW, 8.5);
        }

        const spY = vy + 128, spH = vh - 142, cols = 28, cw = (vw - 36) / cols, colBarW = Math.max(3, Math.round(cw - 3.5));
        pctx.fillStyle = 'rgba(168,235,255,0.05)';
        for (let i = 0; i < cols; i++) {
          const bx = Math.round(vx + 18 + i * cw);
          pctx.fillRect(bx, spY, colBarW, spH);
        }
        this._finishVFDGlass(pctx, vx, vy, vw, vh);

        if (this.showControls) {
          const rCx = rx + rw - 92;
          this._drawKnob(pctx, rCx, vy + vh * 0.46, 42, 'AMS / PUSH ENTER', 0.58, { ledColor: '#a8ebff', action: 'next' });
          this._drawBtn(pctx, rCx - 32, vy + vh - 14, 64, 20, '▲ EJECT', { action: 'vfdMode' });

          const by = vy + vh + 20;
          this._drawBtn(pctx, rx + 28, by, 54, 24, 'STANDBY', { led: true, lit: true, ledColor: '#38f298', action: 'dimmer' });
          this._drawPhonesJack(pctx, rx + 106, by + 12, true, true);
          for (let i = 0; i < MDS940_TRANS.length; i++) {
            this._drawBtn(pctx, rx + 144 + i * 74, by, 68, 24, MDS940_TRANS[i][0], { action: MDS940_TRANS[i][1] });
          }
        }
        return { vx, vy, vw, dcx, dcy, mX, segs, sw, segW, spY, spH, cols, cw, colBarW };
      },
      (dctx, _rx, _ry, _rw, _rh, extra) => {
        const { vx, vy, vw, dcx, dcy, mX, segs, sw, segW, spY, spH, cols, cw, colBarW } = extra;
        const effDpr = this._curEffDpr || 2;
        this.reelAngle += (1.2 + (data.rmsLin || 0) * 6.0) * this._dt;
        const discSpr = this._getSprite(`mds-disc:${effDpr}`, 50, 50, effDpr, (g) => {
          g.translate(25, 25);
          g.strokeStyle = '#a8ebff';
          g.lineWidth = 2;
          g.beginPath(); g.arc(0, 0, 22, 0, Math.PI * 1.5); g.stroke();
          g.beginPath(); g.arc(0, 0, 7, 0, Math.PI * 2); g.stroke();
        });
        dctx.save();
        dctx.translate(dcx, dcy);
        dctx.rotate(this.reelAngle);
        if (discSpr) {
          dctx.drawImage(discSpr.canvas, -25, -25, 50, 50);
        } else {
          dctx.strokeStyle = '#a8ebff';
          dctx.lineWidth = 2;
          dctx.beginPath(); dctx.arc(0, 0, 22, 0, Math.PI * 1.5); dctx.stroke();
          dctx.beginPath(); dctx.arc(0, 0, 7, 0, Math.PI * 2); dctx.stroke();
        }
        dctx.restore();

        const tpQ = data.truePeak > -80 ? Math.round(data.truePeak * 10) : -9999;
        const lufsQ = data.lufs > -68 ? Math.round(data.lufs * 10) : -9999;
        const pitchLbl = (data.pitch && data.pitch.label) ? data.pitch.label : '—';
        if (this._mdsReadoutTp !== tpQ || this._mdsReadoutLufs !== lufsQ || this._mdsReadoutPitch !== pitchLbl) {
          this._mdsReadoutTp = tpQ;
          this._mdsReadoutLufs = lufsQ;
          this._mdsReadoutPitch = pitchLbl;
          const tpStr = tpQ > -9999 ? `${(tpQ * 0.1).toFixed(1)} dBTP` : '-∞ dBTP';
          const lufsStr = lufsQ > -9999 ? (lufsQ * 0.1).toFixed(1) : '-∞';
          this._mdsReadoutStr = `TRUE PEAK ${tpStr}  ·  PITCH ${pitchLbl}  ·  LUFS ${lufsStr}`;
        }
        dctx.font = `600 9.5px ${FONT_MONO}`;
        dctx.fillStyle = '#ff9f40';
        dctx.textAlign = 'left';
        dctx.fillText(this._mdsReadoutStr, vx + 110, vy + 68, vw - 128);

        const lN = Math.max(0, Math.min(1, (data.dbL + 54) / 54));
        const rN = Math.max(0, Math.min(1, (data.dbR + 54) / 54));
        const holdDecay = 0.30 * this._dt;
        this.vuHoldL = Math.max(lN, this.vuHoldL - holdDecay);
        this.vuHoldR = Math.max(rN, this.vuHoldR - holdDecay);
        const litL = Math.min(segs, Math.round(lN * segs));
        const pkL = this.vuHoldL > 0.05 ? Math.min(segs - 1, Math.round(this.vuHoldL * segs)) : -1;
        const litR = Math.min(segs, Math.round(rN * segs));
        const pkR = this.vuHoldR > 0.05 ? Math.min(segs - 1, Math.round(this.vuHoldR * segs)) : -1;
        const hotCut = segs - 4;
        dctx.fillStyle = '#b8f2ff';
        dctx.beginPath();
        for (let i = 0, end = Math.min(litL, hotCut); i < end; i++) dctx.rect(Math.round(mX + i * sw), vy + 86, segW, 8.5);
        if (pkL >= litL && pkL < hotCut) dctx.rect(Math.round(mX + pkL * sw), vy + 86, segW, 8.5);
        for (let i = 0, end = Math.min(litR, hotCut); i < end; i++) dctx.rect(Math.round(mX + i * sw), vy + 104, segW, 8.5);
        if (pkR >= litR && pkR < hotCut) dctx.rect(Math.round(mX + pkR * sw), vy + 104, segW, 8.5);
        dctx.fill();
        dctx.fillStyle = '#ff4d4d';
        dctx.beginPath();
        for (let i = hotCut; i < litL; i++) dctx.rect(Math.round(mX + i * sw), vy + 86, segW, 8.5);
        if (pkL >= litL && pkL >= hotCut) dctx.rect(Math.round(mX + pkL * sw), vy + 86, segW, 8.5);
        for (let i = hotCut; i < litR; i++) dctx.rect(Math.round(mX + i * sw), vy + 104, segW, 8.5);
        if (pkR >= litR && pkR >= hotCut) dctx.rect(Math.round(mX + pkR * sw), vy + 104, segW, 8.5);
        dctx.fill();

        const attM = 1 - Math.exp(-this._dt * 58);
        const relM = 1 - Math.exp(-this._dt * 28);
        const pkDecay = 0.85 * this._dt;
        for (let i = 0; i < cols; i++) {
          const raw = Math.min(1, this._sampleBand(data.freqMain, data.sampleRate, MDS_HZ_LUT[i]) * 1.18);
          this.barsM[i] += (raw - this.barsM[i]) * (raw > this.barsM[i] ? attM : relM);
          this.peaksM[i] = Math.max(this.barsM[i], (this.peaksM[i] || 0) - pkDecay);
        }
        // Pass 1: all spectrum bars (1 batched path)
        dctx.fillStyle = '#8ee8ff';
        dctx.beginPath();
        for (let i = 0; i < cols; i++) {
          const bh = Math.max(1.5, Math.round(this.barsM[i] * spH));
          dctx.rect(Math.round(vx + 18 + i * cw), Math.round(spY + spH - bh), colBarW, bh);
        }
        dctx.fill();
        // Pass 2: normal peak caps (1 batched path)
        dctx.fillStyle = '#ffffff';
        dctx.beginPath();
        for (let i = 0; i < cols; i++) {
          const pk = this.peaksM[i];
          if (pk > 0.03 && pk <= 0.82) {
            const pkh = Math.round(pk * spH);
            dctx.rect(Math.round(vx + 18 + i * cw), Math.max(spY, Math.round(spY + spH - pkh - 2.5)), colBarW, 2.5);
          }
        }
        dctx.fill();
        // Pass 3: hot peak caps (1 batched path)
        dctx.fillStyle = '#ff9f40';
        dctx.beginPath();
        for (let i = 0; i < cols; i++) {
          const pk = this.peaksM[i];
          if (pk > 0.82) {
            const pkh = Math.round(pk * spH);
            dctx.rect(Math.round(vx + 18 + i * cw), Math.max(spY, Math.round(spY + spH - pkh - 2.5)), colBarW, 2.5);
          }
        }
        dctx.fill();
      }
    );
  }

  /* ==========================================================================
     13. IV-S MASTER — Swiss Brushed Silver Field Recorder & Coaxial Modulometer
     ========================================================================== */
  _drawNagraIVS(ctx, w, h, data, trackTitle) {
    const refH = this.showControls ? 462 : 420;
    const tapePct = Math.round((data.tapeDrive || 0) * 100);
    const hallOn = (data.soundfield || 'off') === 'hall';
    const titleStr = (trackTitle || 'FIELD MASTER').toUpperCase();
    const variantKey = `nm:${this.nagraMode}|dbfb:${data.dbfb ? 1 : 0}|hall:${hallOn ? 1 : 0}|vol:${Math.round(this.volume * 100)}|td:${tapePct}|t:${titleStr}`;

    this._renderWithSonyPlate(
      ctx, w, h, 'hw-nagra', 1100, refH, false, variantKey,
      (pctx, rx, ry, rw, rh) => {
        this._drawChassis(pctx, rx, ry, rw, rh, 'silver', false);
        this._drawFasciaHeader(pctx, rx, ry, rw, 'SERIES IV-S · SWISS FIELD', 'COAXIAL DUAL-NEEDLE MODULOMETER & PILOT RECORDER', 'IV-S MASTER', { silver: true });

        const modCx = rx + 216, modCy = ry + (this.showControls ? 250 : 232), modR = 152;
        pctx.fillStyle = 'rgba(0,0,0,0.45)';
        pctx.beginPath(); pctx.arc(modCx + 3, modCy + 5, modR + 10, 0, Math.PI * 2); pctx.fill();
        pctx.fillStyle = this._lgrad(pctx, `nagbez:${modCx}:${modCy}`, modCx - modR, modCy - modR, modCx + modR, modCy + modR, [
          0, '#f8fafc', 0.48, '#a6b0c0', 1, '#4c5462',
        ]);
        pctx.beginPath(); pctx.arc(modCx, modCy, modR + 9, 0, Math.PI * 2); pctx.fill();
        pctx.fillStyle = '#07090d';
        pctx.beginPath(); pctx.arc(modCx, modCy, modR, 0, Math.PI * 2); pctx.fill();

        const pivX = modCx, pivY = modCy + 88;
        const arcR = 178;
        const a0 = -Math.PI * 0.76, a1 = -Math.PI * 0.24;
        const zeroFrac = 40 / 48;

        pctx.save();
        pctx.beginPath(); pctx.arc(modCx, modCy, modR - 2, 0, Math.PI * 2); pctx.clip();

        pctx.strokeStyle = 'rgba(215, 228, 245, 0.16)';
        pctx.lineWidth = 6;
        pctx.beginPath(); pctx.arc(pivX, pivY, arcR - 12, a0, a1); pctx.stroke();

        const zeroAng = a0 + zeroFrac * (a1 - a0);
        pctx.strokeStyle = '#eef2f8';
        pctx.lineWidth = 1.6;
        pctx.beginPath(); pctx.arc(pivX, pivY, arcR, a0, zeroAng); pctx.stroke();
        pctx.strokeStyle = '#ff4d38';
        pctx.lineWidth = 2.5;
        pctx.beginPath(); pctx.arc(pivX, pivY, arcR, zeroAng, a1); pctx.stroke();

        const modMarks = [
          [-40, '1%'], [-30, '3%'], [-20, '10%'], [-14, '20%'],
          [-10, '32%'], [-6, '50%'], [-3, '70%'], [0, '100%'], [2, '125%'], [4, '158%'],
        ];
        pctx.textAlign = 'center';
        for (let i = 0; i < modMarks.length; i++) {
          const [db, pct] = modMarks[i];
          const u = (db + 44) / 48;
          const a = a0 + u * (a1 - a0);
          const ca = Math.cos(a), sa = Math.sin(a);
          const isHot = db >= 0;
          pctx.strokeStyle = isHot ? '#ff4d38' : '#eef2f8';
          pctx.lineWidth = db === 0 || db === -8 ? 2.0 : 1.3;
          pctx.beginPath();
          pctx.moveTo(pivX + ca * (arcR - 8), pivY + sa * (arcR - 8));
          pctx.lineTo(pivX + ca * (arcR + 8), pivY + sa * (arcR + 8));
          pctx.stroke();

          pctx.font = `700 9px ${FONT_MONO}`;
          pctx.fillStyle = isHot ? '#ff5c47' : '#f1f5f9';
          pctx.fillText(db > 0 ? `+${db}` : `${db}`, pivX + ca * (arcR + 20), pivY + sa * (arcR + 20) + 3);
          if (i >= 2 && (i % 2 === 1 || db === 0)) {
            pctx.font = `600 7.2px ${FONT_MONO}`;
            pctx.fillStyle = 'rgba(203,213,225,0.68)';
            pctx.fillText(pct, pivX + ca * (arcR - 22), pivY + sa * (arcR - 22) + 3);
          }
        }

        pctx.font = `700 9px ${FONT_MONO}`;
        pctx.fillStyle = '#cbd5e1';
        pctx.fillText('MODULOMETER · dB / % MOD', modCx, modCy - 18);
        pctx.font = `600 8px ${FONT_MONO}`;
        pctx.fillStyle = '#f8fafc';
        pctx.fillText('── CH 1 LEFT', modCx - 48, modCy + 4);
        pctx.fillStyle = '#ff5742';
        pctx.fillText('── CH 2 RIGHT', modCx + 48, modCy + 4);

        pctx.font = `700 7px ${FONT_MONO}`;
        pctx.fillStyle = '#94a3b8';
        pctx.fillText('PEAK', modCx + 92, modCy + 71);

        pctx.fillStyle = this._lgrad(pctx, `nagglare:${modCx}`, modCx - modR, modCy - modR, modCx + modR * 0.4, modCy + modR * 0.4, [
          0, 'rgba(255,255,255,0.08)', 0.45, 'rgba(255,255,255,0.015)', 0.46, 'rgba(255,255,255,0)', 1, 'rgba(255,255,255,0)',
        ]);
        pctx.fillRect(modCx - modR, modCy - modR, modR * 2, modR * 2);
        pctx.restore();

        const vx = rx + 408, vy = ry + 62;
        const vw = rw - 438;
        const vh = this.showControls ? 226 : rh - 92;
        this._drawVFDWindow(pctx, vx, vy, vw, vh, 'rgba(88,242,220,0.28)', '#05080b');

        pctx.font = `700 9px ${FONT_MONO}`;
        pctx.fillStyle = '#58f2dc';
        pctx.textAlign = 'left';
        const busName = ['−8 dB CAL REF', 'STEREO 15 IPS · NAB', 'MONO PHASE SUM'][this.nagraMode];
        pctx.fillText(`QUARTZ PILOT 60.00 Hz LOCK  ·  ${busName}`, vx + 16, vy + 20, vw * 0.64);
        pctx.fillStyle = '#ffa238';
        pctx.textAlign = 'right';
        pctx.fillText(`TAPE SAT ${tapePct}%  ·  ${titleStr}`, vx + vw - 16, vy + 20, vw * 0.34);

        const stCx = vx + 56, stCy = vy + vh * 0.56;
        pctx.font = `600 7.5px ${FONT_MONO}`;
        pctx.fillStyle = 'rgba(148,163,184,0.85)';
        pctx.textAlign = 'center';
        pctx.fillText('RUBY GUIDE', stCx, vy + vh - 12);

        const spX = vx + 108, spY = vy + 32, spW = vw - 124, spH = vh - 56;
        this._drawVFDSpectrumStatic(
          pctx, spX, spY, spW, spH,
          BANDS_9, LABELS_9,
          { rows: 18, maxBarW: 34 }
        );
        this._finishVFDGlass(pctx, vx, vy, vw, vh);

        if (this.showControls) {
          const cy = vy + vh + 58;
          this._drawKnob(pctx, vx + 48, cy, 28, 'BUS SELECT', this.nagraMode / 2, { silver: true, ledColor: '#ff4d38', action: 'nagraMode' });
          this._drawKnob(pctx, vx + 136, cy, 28, 'CH 1/2 GAIN', this.volume, { silver: true, ledColor: '#22a858', action: 'volKnob' });
          this._drawKnob(pctx, vx + 224, cy, 28, 'TAPE DRIVE', data.tapeDrive ?? 0, { silver: true, ledColor: '#ff4d38', action: 'tapeKnob' });

          const bx0 = vx + 286, by = cy - 15;
          this._drawBtn(pctx, bx0, by, 70, 28, 'PLAY / ‖', { silver: true, led: true, lit: true, ledColor: '#22a858', action: 'playPause' });
          this._drawBtn(pctx, bx0 + 78, by, 72, 28, 'CONTOUR', { silver: true, led: true, lit: data.dbfb, ledColor: '#ff4d38', action: 'dbfb' });
          this._drawBtn(pctx, bx0 + 158, by, 72, 28, 'PINK CAL', { silver: true, led: true, lit: false, ledColor: '#ff4d38', action: 'pink' });
          this._drawBtn(pctx, bx0 + 238, by, 70, 28, 'HALL IR', { silver: true, led: true, lit: hallOn, ledColor: '#22a858', action: 'soundfield', param: 'hall' });
          this._drawPhonesJack(pctx, vx + vw - 22, cy, false, false);
        }
        return { modCx, modCy, modR, pivX, pivY, arcR, a0, a1, stCx, stCy, spX, spY, spW, spH };
      },
      (dctx, _rx, _ry, _rw, _rh, extra) => {
        let dL = data.dbPeakL, dR = data.dbPeakR;
        if (this.nagraMode === 0) {
          dL = -8.0; dR = -8.0;
        } else if (this.nagraMode === 2) {
          const monoDb = 0.5 * (dL + dR) - Math.max(0, (1 - (data.corr || 0)) * 3.0);
          dL = monoDb; dR = monoDb;
        }
        const tL = Math.max(0, Math.min(1.03, (dL + 44) / 48));
        const tR = Math.max(0, Math.min(1.03, (dR + 44) / 48));
        const subSteps = this._dt > 0.012 ? 2 : 1;
        const hDt = this._dt / subSteps;
        for (let s = 0; s < subSteps; s++) {
          this.vuVelL += ((tL - this.vuPosL) * 1240 - this.vuVelL * 48) * hDt;
          this.vuPosL = Math.max(0, Math.min(1.04, this.vuPosL + this.vuVelL * hDt));
          this.vuVelR += ((tR - this.vuPosR) * 1240 - this.vuVelR * 48) * hDt;
          this.vuPosR = Math.max(0, Math.min(1.04, this.vuPosR + this.vuVelR * hDt));
        }

        const { modCx, modCy, pivX, pivY, arcR, a0, a1, stCx, stCy, spX, spY, spW, spH } = extra;
        const ovLit = data.dbPeakL > -1.0 || data.dbPeakR > -1.0;
        dctx.fillStyle = ovLit ? 'rgba(255,56,40,0.38)' : 'rgba(40,10,10,0.5)';
        dctx.beginPath(); dctx.arc(modCx + 92, modCy + 54, 9, 0, Math.PI * 2); dctx.fill();
        dctx.fillStyle = ovLit ? '#ff3828' : '#3a0e0e';
        dctx.beginPath(); dctx.arc(modCx + 92, modCy + 54, 5, 0, Math.PI * 2); dctx.fill();

        const drawModNeedle = (val, col) => {
          const na = a0 + val * (a1 - a0);
          const ca = Math.cos(na), sa = Math.sin(na);
          const px = -sa, py = ca;
          const tipR = arcR + 10.5;
          const tipRS = arcR + 9;
          dctx.fillStyle = 'rgba(0,0,0,0.45)';
          dctx.beginPath();
          dctx.moveTo(pivX + ca * 14 + px * 1.6 + 2.5, pivY + sa * 14 + py * 1.6 + 3);
          dctx.lineTo(pivX + ca * tipRS + 2.5, pivY + sa * tipRS + 3);
          dctx.lineTo(pivX + ca * 14 - px * 1.6 + 2.5, pivY + sa * 14 - py * 1.6 + 3);
          dctx.closePath(); dctx.fill();

          dctx.fillStyle = col;
          dctx.beginPath();
          dctx.moveTo(pivX + ca * 12 + px * 1.6, pivY + sa * 12 + py * 1.6);
          dctx.lineTo(pivX + ca * tipR, pivY + sa * tipR);
          dctx.lineTo(pivX + ca * 12 - px * 1.6, pivY + sa * 12 - py * 1.6);
          dctx.closePath(); dctx.fill();
        };
        drawModNeedle(this.vuPosR, '#ff4d38');
        drawModNeedle(this.vuPosL, '#f8fafc');

        dctx.fillStyle = '#1e2430';
        dctx.beginPath(); dctx.arc(pivX, pivY, 22, 0, Math.PI * 2); dctx.fill();
        dctx.strokeStyle = '#94a3b8';
        dctx.lineWidth = 1.4;
        dctx.beginPath(); dctx.arc(pivX, pivY, 22, 0, Math.PI * 2); dctx.stroke();
        dctx.fillStyle = '#e2e8f0';
        dctx.beginPath(); dctx.arc(pivX, pivY, 4.5, 0, Math.PI * 2); dctx.fill();

        const effDpr = this._curEffDpr || 2;
        this.reelAngle += (1.1 + (data.rmsLin || 0) * 4.5) * this._dt;
        const strobeSpr = this._getSprite(`nagra-strobe:${effDpr}`, 76, 76, effDpr, (g) => {
          g.translate(38, 38);
          g.strokeStyle = 'rgba(248,250,252,0.5)';
          g.lineWidth = 2;
          g.beginPath(); g.arc(0, 0, 34, 0, Math.PI * 2); g.stroke();
          g.strokeStyle = '#ff4d38';
          g.lineWidth = 2.4;
          g.beginPath();
          for (let k = 0; k < 12; k++) {
            const a = (k / 12) * Math.PI * 2;
            g.moveTo(Math.cos(a) * 18, Math.sin(a) * 18);
            g.lineTo(Math.cos(a) * 31, Math.sin(a) * 31);
          }
          g.stroke();
          g.fillStyle = '#e11d48';
          g.beginPath(); g.arc(0, 0, 7, 0, Math.PI * 2); g.fill();
        });
        dctx.save();
        dctx.translate(stCx, stCy);
        dctx.rotate(this.reelAngle);
        if (strobeSpr) {
          dctx.drawImage(strobeSpr.canvas, -38, -38, 76, 76);
        } else {
          dctx.strokeStyle = 'rgba(248,250,252,0.5)';
          dctx.lineWidth = 2;
          dctx.beginPath(); dctx.arc(0, 0, 34, 0, Math.PI * 2); dctx.stroke();
          dctx.strokeStyle = '#ff4d38';
          dctx.lineWidth = 2.4;
          dctx.beginPath();
          for (let k = 0; k < 12; k++) {
            const a = (k / 12) * Math.PI * 2;
            dctx.moveTo(Math.cos(a) * 18, Math.sin(a) * 18);
            dctx.lineTo(Math.cos(a) * 31, Math.sin(a) * 31);
          }
          dctx.stroke();
          dctx.fillStyle = '#e11d48';
          dctx.beginPath(); dctx.arc(0, 0, 7, 0, Math.PI * 2); dctx.fill();
        }
        dctx.restore();

        this._drawVFDSpectrumDynamic(
          dctx, spX, spY, spW, spH,
          BANDS_9, data.freqMain, data.sampleRate, this.barsM, this.peaksM,
          { main: '#58f2dc', hot: '#ff4d38', peak: '#f8fafc', rows: 18, maxBarW: 34 }
        );
      }
    );
  }

  /* ==========================================================================
     14. 40-A — Curved 40-LED Dual-Persistence Broadcast Loudness Arc Meter
     ========================================================================== */
  _drawDorrough40A(ctx, w, h, data, trackTitle) {
    const { rx, ry, rw, rh } = this._beginDeckStage(ctx, w, h, 1120, this.showControls ? 444 : 398, false);
    this._drawChassis(ctx, rx, ry, rw, rh, 'black', false);
    this._drawFasciaHeader(ctx, rx, ry, rw, 'BROADCAST · LOUDNESS MONITOR', 'DUAL-BALLISTIC PEAK & AVERAGE CREST METER', 'MODEL 40-A');

    // Compute stereo L/R or Sum/Diff channels (-40 dB .. +14 dB normalized 0..1 across 40 LEDs)
    let avgDbA = data.dbL, avgDbB = data.dbR;
    let pkDbA = data.dbPeakL, pkDbB = data.dbPeakR;
    if (this.dorSumDiff) {
      const corr = Math.max(-1, Math.min(1, data.corr));
      const sumBoost = 3.0 * corr;
      const diffCut = -12 * (0.5 + 0.5 * corr);
      avgDbA = 0.5 * (data.dbL + data.dbR) + sumBoost;
      pkDbA = Math.max(data.dbPeakL, data.dbPeakR) + sumBoost * 0.5;
      avgDbB = 0.5 * (data.dbL + data.dbR) + diffCut;
      pkDbB = Math.max(data.dbPeakL, data.dbPeakR) + diffCut;
    }

    const toNorm = (db) => Math.max(0, Math.min(1, (db + 42) / 44));
    const rawAvgA = toNorm(avgDbA), rawAvgB = toNorm(avgDbB);
    const rawPkA = toNorm(pkDbA), rawPkB = toNorm(pkDbB);

    // 600 ms average persistence integration + instant peak with crisp ballistic hold release
    const avgAlpha = 1 - Math.exp(-this._dt * 9.5);
    const pkDecay = 0.90 * this._dt;
    this.dorAvgL += (rawAvgA - this.dorAvgL) * avgAlpha;
    this.dorAvgR += (rawAvgB - this.dorAvgR) * avgAlpha;
    this.dorPeakL = rawPkA >= this.dorPeakL ? rawPkA : Math.max(this.dorAvgL, this.dorPeakL - pkDecay);
    this.dorPeakR = rawPkB >= this.dorPeakR ? rawPkB : Math.max(this.dorAvgR, this.dorPeakR - pkDecay);
    if (pkDbA > -0.4) this.dorOverL = 1;
    if (pkDbB > -0.4) this.dorOverR = 1;

    const vx = rx + 28, vy = ry + 54;
    const vw = rw - 56;
    const vh = this.showControls ? rh - 134 : rh - 76;
    this._drawVFDWindow(ctx, vx, vy, vw, vh, 'rgba(68,238,145,0.24)', '#040607');

    // Header telemetry inside smoked window
    ctx.font = `700 9.5px ${FONT_MONO}`;
    ctx.fillStyle = '#38f298';
    ctx.textAlign = 'left';
    ctx.fillText(this.dorSumDiff ? 'MATRIX: SUM (L+R) / DIFFERENCE (L−R)' : 'MATRIX: DISCRETE LEFT / RIGHT STEREO', vx + 18, vy + 21);
    ctx.fillStyle = '#ffb84d';
    ctx.textAlign = 'right';
    const crestDb = Math.max(0, Math.max(pkDbA - avgDbA, pkDbB - avgDbB)).toFixed(1);
    ctx.fillText(`SHORT-TERM ${data.lufsS > -68 ? data.lufsS.toFixed(1) : '-∞'} LUFS  ·  CREST ${crestDb} dB  ·  TP ${data.truePeak > -80 ? data.truePeak.toFixed(1) : '-∞'} dBTP`, vx + vw - 18, vy + 21, vw * 0.56);

    // Draw Twin Curved 40-LED Arcs sharing a deep geometric center below chassis
    const cx = vx + vw * 0.5;
    const pivY = vy + vh + 820;
    const spanA = 0.62; // ±17.7° gentle broadcast arc
    const aStart = -Math.PI * 0.5 - spanA * 0.5;

    const drawArc40 = (arcR, avgVal, pkVal, overLatched, chLabel, drawScale) => {
      const avgIdx = Math.round(avgVal * 39);
      const pkIdx = pkVal > 0.02 ? Math.min(39, Math.round(pkVal * 39)) : -1;

      // Channel badge on left & OVER latch on right
      const leftA = aStart - 0.032, rightA = aStart + spanA + 0.032;
      ctx.font = `700 10px ${FONT_MONO}`;
      ctx.fillStyle = '#cbd5e1';
      ctx.textAlign = 'right';
      ctx.fillText(chLabel, cx + Math.cos(leftA) * arcR - 6, pivY + Math.sin(leftA) * arcR + 4);

      const ox = cx + Math.cos(rightA) * arcR + 18, oy = pivY + Math.sin(rightA) * arcR;
      ctx.fillStyle = overLatched ? 'rgba(255,45,35,0.38)' : 'rgba(50,14,14,0.5)';
      ctx.beginPath(); ctx.arc(ox, oy, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = overLatched ? '#ff2d23' : '#3a1010';
      ctx.beginPath(); ctx.arc(ox, oy, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.font = `700 7.5px ${FONT_MONO}`;
      ctx.fillStyle = overLatched ? '#ff7066' : '#64748b';
      ctx.textAlign = 'left';
      ctx.fillText('OVER', ox + 11, oy + 3);

      for (let i = 0; i < 40; i++) {
        const u = i / 39;
        const a = aStart + u * spanA;
        const lx = cx + Math.cos(a) * arcR;
        const ly = pivY + Math.sin(a) * arcR;
        const isLitAvg = avgVal > 0.01 && i <= avgIdx;
        const isPeak = i === pkIdx || (pkIdx > 0 && i === pkIdx - 1 && pkIdx > avgIdx + 2);
        const zoneCol = i >= 34 ? '#ff3328' : i >= 26 ? '#ffaa2b' : '#2ee87a';
        const dimCol = i >= 34 ? 'rgba(90,18,16,0.38)' : i >= 26 ? 'rgba(85,56,14,0.34)' : 'rgba(18,68,38,0.34)';

        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(a + Math.PI * 0.5);
        if (isLitAvg || isPeak) {
          ctx.fillStyle = i >= 34 ? 'rgba(255,51,40,0.28)' : i >= 26 ? 'rgba(255,170,43,0.24)' : 'rgba(46,232,122,0.22)';
          ctx.fillRect(-7.5, -12, 15, 24);
          ctx.fillStyle = isPeak && !isLitAvg ? '#ffffff' : zoneCol;
          ctx.fillRect(-5.5, -9.5, 11, 19);
          if (isPeak) {
            ctx.fillStyle = zoneCol;
            ctx.fillRect(-4.5, -8.5, 9, 17);
            ctx.fillStyle = 'rgba(255,255,255,0.75)';
            ctx.fillRect(-3, -6, 6, 3);
          }
        } else {
          ctx.fillStyle = dimCol;
          ctx.fillRect(-5.5, -9.5, 11, 19);
        }
        ctx.restore();

        if (drawScale && (i % 4 === 0 || i === 29 || i === 39)) {
          const dbVal = Math.round(-40 + u * 54);
          const lbl = dbVal > 0 ? `+${dbVal}` : `${dbVal}`;
          ctx.font = `700 8px ${FONT_MONO}`;
          ctx.fillStyle = i >= 34 ? '#ff6459' : i >= 26 ? '#ffc15e' : 'rgba(203,213,225,0.78)';
          ctx.textAlign = 'center';
          ctx.fillText(lbl, cx + Math.cos(a) * (arcR - 25), pivY + Math.sin(a) * (arcR - 25) + 3);
        }
      }
    };

    drawArc40(1015, this.dorAvgL, this.dorPeakL, this.dorOverL > 0, this.dorSumDiff ? 'SUM' : 'LEFT', true);
    drawArc40(932, this.dorAvgR, this.dorPeakR, this.dorOverR > 0, this.dorSumDiff ? 'DIFF' : 'RIGHT', false);

    ctx.font = `600 8.5px ${FONT_MONO}`;
    ctx.fillStyle = 'rgba(148,163,184,0.72)';
    ctx.textAlign = 'center';
    ctx.fillText(`PERSISTENCE BAR = AVERAGE LOUDNESS  ·  FLOATING BRIGHT CAP = FAST TRANSIENT PEAK  ·  GAP = DYNAMIC MICRO-CREST  ·  ${(trackTitle || 'PROGRAM BUS').toUpperCase()}`, cx, vy + vh - 12, vw - 40);
    this._finishVFDGlass(ctx, vx, vy, vw, vh);

    if (this.showControls) {
      const by = vy + vh + 20;
      this._drawBtn(ctx, rx + 28, by, 58, 25, 'POWER', { led: true, lit: true, ledColor: '#38f298', action: 'dimmer' });
      this._drawBtn(ctx, rx + 94, by, 96, 25, 'SUM / DIFF', { led: true, lit: this.dorSumDiff, ledColor: '#ffaa2b', action: 'dorroughMode' });
      this._drawBtn(ctx, rx + 198, by, 92, 25, 'PEAK CLEAR', { led: true, lit: (this.dorOverL + this.dorOverR) > 0, ledColor: '#ff3328', action: 'dorOverReset' });
      this._drawBtn(ctx, rx + 298, by, 76, 25, 'CONTOUR', { led: true, lit: data.dbfb, ledColor: '#38f298', action: 'dbfb' });
      this._drawBtn(ctx, rx + 382, by, 72, 25, 'AIR HX', { led: true, lit: data.dsee, ledColor: '#38f298', action: 'dsee' });
      this._drawBtn(ctx, rx + 462, by, 76, 25, 'HALL IR', { led: true, lit: (data.soundfield || 'off') === 'hall', ledColor: '#ffaa2b', action: 'soundfield', param: 'hall' });
      this._drawBtn(ctx, rx + 546, by, 76, 25, 'PINK CAL', { action: 'pink' });
      this._drawBtn(ctx, rx + 630, by, 68, 25, 'DIMMER', { action: 'dimmer' });

      this._drawKnob(ctx, rx + rw - 122, by + 12, 20, 'GAIN TRIM', this.volume, { ledColor: '#38f298', action: 'volKnob' });
      this._drawKnob(ctx, rx + rw - 52, by + 12, 20, 'TAPE SAT', data.tapeDrive ?? 0, { ledColor: '#ffaa2b', action: 'tapeKnob' });
    }
    this._endDeckStage(ctx);
  }

  /* ==========================================================================
     15. IN-13 — 16-Tube Linear Neon-Argon Cold-Cathode Plasma Spectrum Deck
     ========================================================================== */
  _drawNixieIN13(ctx, w, h, data, trackTitle) {
    const refH = this.showControls ? 464 : 424;
    const curSf = data.soundfield || 'off';
    const titleStr = (trackTitle || 'ANALOG BUS').toUpperCase();
    const variantKey = `sf:${curSf}|dbfb:${data.dbfb ? 1 : 0}|dsee:${data.dsee ? 1 : 0}|vol:${Math.round(this.volume * 100)}|td:${Math.round((data.tapeDrive ?? 0) * 100)}|mix:${Math.round((data.sfMix ?? 0.36) * 100)}|t:${titleStr}`;

    this._renderWithSonyPlate(
      ctx, w, h, 'hw-nixie', 1120, refH, true, variantKey,
      (pctx, rx, ry, rw, rh) => {
        this._drawChassis(pctx, rx, ry, rw, rh, 'black', true);
        this._drawFasciaHeader(pctx, rx, ry, rw, 'COLD-CATHODE · 140V ANODE', '16-TUBE LINEAR GAS-DISCHARGE PLASMA ANALYZER', 'IN-13 LAB');

        const bayX = rx + 28, bayY = ry + 54;
        const bayW = this.showControls ? rw - 238 : rw - 56;
        const bayH = rh - 78;
        this._drawVFDWindow(pctx, bayX, bayY, bayW, bayH, 'rgba(255,132,56,0.28)', '#070403');

        const amb = this._rgrad(pctx, `nixamb:${bayX}:${bayY}`, bayX + bayW * 0.5, bayY + bayH * 0.65, 24, bayX + bayW * 0.5, bayY + bayH * 0.5, bayW * 0.62, [
          0, 'rgba(255, 94, 28, 0.12)', 0.6, 'rgba(180, 48, 12, 0.05)', 1, 'rgba(0, 0, 0, 0)',
        ]);
        pctx.fillStyle = amb;
        pctx.fillRect(bayX, bayY, bayW, bayH);

        pctx.font = `600 8.5px ${FONT_MONO}`;
        pctx.fillStyle = '#ff9a4d';
        pctx.textAlign = 'left';
        pctx.fillText(`NEON-ARGON PENNING MIXTURE  ·  ANODE BIAS 140 VDC  ·  ${titleStr}`, bayX + 16, bayY + 19, bayW * 0.68);

        const nTubes = 16;
        const plotX = bayX + 34, plotW = bayW - 52;
        const tubeTop = bayY + 34, tubeBot = bayY + bayH - 34;
        const tubeH = tubeBot - tubeTop;
        const colStep = plotW / nTubes;
        const tubeW = Math.min(24, Math.max(13, Math.round(colStep * 0.54)));
        const rDom = tubeW * 0.5;

        pctx.font = `600 7.5px ${FONT_MONO}`;
        pctx.textAlign = 'right';
        for (const [lbl, frac] of [['0', 0.06], ['-6', 0.26], ['-12', 0.48], ['-24', 0.72], ['-42', 0.94]]) {
          const gy = Math.round(tubeTop + frac * tubeH);
          pctx.fillStyle = 'rgba(255,180,120,0.45)';
          pctx.fillText(lbl, bayX + 26, gy + 3);
          pctx.fillStyle = 'rgba(255,140,70,0.07)';
          pctx.fillRect(plotX, gy, plotW, 1);
        }

        const tubeXs = new Int16Array(nTubes);
        for (let i = 0; i < nTubes; i++) {
          const tx = Math.round(plotX + i * colStep + (colStep - tubeW) * 0.5);
          tubeXs[i] = tx;

          pctx.fillStyle = 'rgba(14, 9, 8, 0.88)';
          pctx.beginPath();
          pctx.roundRect(tx, tubeTop, tubeW, tubeH, [rDom, rDom, 2, 2]);
          pctx.fill();

          pctx.fillStyle = 'rgba(255, 190, 145, 0.055)';
          for (let my = tubeTop + 10; my < tubeBot - 10; my += 6) {
            pctx.fillRect(tx + 3, my, tubeW - 6, 1);
          }
          pctx.fillStyle = 'rgba(90, 62, 50, 0.55)';
          pctx.fillRect(Math.round(tx + rDom - 1), tubeTop + 8, 2, tubeH - 16);

          pctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
          pctx.fillRect(tx + 2.5, tubeTop + 8, 1.8, tubeH - 18);
          pctx.strokeStyle = 'rgba(255, 210, 175, 0.22)';
          pctx.lineWidth = 0.9;
          pctx.beginPath();
          pctx.roundRect(tx + 0.5, tubeTop + 0.5, tubeW - 1, tubeH - 1, [rDom, rDom, 2, 2]);
          pctx.stroke();

          const collarGrad = this._lgrad(pctx, `brass:${tx}`, tx - 2, 0, tx + tubeW + 2, 0, [
            0, '#6e501f', 0.28, '#ecc978', 0.52, '#fff0be', 0.78, '#b88c3a', 1, '#573d14',
          ]);
          pctx.fillStyle = collarGrad;
          pctx.fillRect(tx - 2, tubeBot - 9, tubeW + 4, 11);
          pctx.fillStyle = 'rgba(0,0,0,0.55)';
          pctx.fillRect(tx - 2, tubeBot - 4, tubeW + 4, 1.2);

          pctx.font = `600 7.8px ${FONT_MONO}`;
          pctx.fillStyle = 'rgba(255, 206, 158, 0.82)';
          pctx.textAlign = 'center';
          pctx.fillText(NIXIE_LABELS_16[i], tx + rDom, tubeBot + 15);
        }
        this._finishVFDGlass(pctx, bayX, bayY, bayW, bayH);

        if (this.showControls) {
          const px = bayX + bayW + 20, pw = rw - bayW - 76;
          const cx = px + pw * 0.5;
          this._drawKnob(pctx, cx, bayY + 62, 36, 'CATHODE GAIN', this.volume, { gold: false, ledColor: '#ff7b29', action: 'volKnob' });
          this._drawKnob(pctx, cx - 42, bayY + 162, 22, 'TAPE WARMTH', data.tapeDrive ?? 0, { ledColor: '#ff9a4d', action: 'tapeKnob' });
          this._drawKnob(pctx, cx + 42, bayY + 162, 22, 'SPACE MIX', (data.sfMix ?? 0.36) / 0.85, { ledColor: '#ff9a4d', action: 'sfMixKnob' });

          const bw = (pw - 8) * 0.5;
          const by0 = bayY + 216;
          this._drawBtn(pctx, px, by0, bw, 25, 'HALL IR', { led: true, lit: curSf === 'hall', ledColor: '#ff7b29', action: 'soundfield', param: 'hall' });
          this._drawBtn(pctx, px + bw + 8, by0, bw, 25, 'PLATE IR', { led: true, lit: curSf === 'plate', ledColor: '#ff7b29', action: 'soundfield', param: 'plate' });
          this._drawBtn(pctx, px, by0 + 36, bw, 25, 'CONTOUR', { led: true, lit: data.dbfb, ledColor: '#ff7b29', action: 'dbfb' });
          this._drawBtn(pctx, px + bw + 8, by0 + 36, bw, 25, 'AIR HX', { led: true, lit: data.dsee, ledColor: '#ff7b29', action: 'dsee' });
          this._drawBtn(pctx, px, by0 + 72, bw, 25, 'TUBE DIM', { led: true, lit: this.dimmerIdx > 0, ledColor: '#38f298', action: 'dimmer' });
          this._drawBtn(pctx, px + bw + 8, by0 + 72, bw, 25, 'PLAY / ‖', { action: 'playPause' });

          this._drawPhonesJack(pctx, cx, bayY + bayH - 22, true, true);
        }
        return { bayX, bayY, bayW, tubeTop, tubeBot, tubeH, tubeW, tubeXs, nTubes };
      },
      (dctx, _rx, _ry, _rw, _rh, extra) => {
        const { bayX, bayY, bayW, tubeBot, tubeH, tubeW, tubeXs, nTubes } = extra;
        const lufsQ = data.lufs > -68 ? Math.round(data.lufs * 10) : -9999;
        const pitchLbl = (data.pitch && data.pitch.label) ? data.pitch.label : '—';
        if (this._nixReadoutLufs !== lufsQ || this._nixReadoutPitch !== pitchLbl) {
          this._nixReadoutLufs = lufsQ;
          this._nixReadoutPitch = pitchLbl;
          const lufsStr = lufsQ > -9999 ? (lufsQ * 0.1).toFixed(1) : '-∞';
          this._nixReadoutStr = `LUFS ${lufsStr}  ·  PITCH ${pitchLbl}`;
        }
        dctx.font = `600 8.5px ${FONT_MONO}`;
        dctx.fillStyle = '#ffd6a8';
        dctx.textAlign = 'right';
        dctx.fillText(this._nixReadoutStr, bayX + bayW - 16, bayY + 19, bayW * 0.30);

        const useFloat = this._curSpecSmooth && data.freqMain.length === this._curSpecSmooth.length;
        const srcArr = useFloat ? this._curSpecSmooth : data.freqMain;
        const scaleNorm = useFloat ? 1 : (1 / 255);
        const bounds = this._getBandBounds(NIXIE_BANDS_16, data.sampleRate, srcArr.length);

        const dt = this._dt;
        const attA = 1 - Math.exp(-dt * 64);
        const relA = 1 - Math.exp(-dt * 30);
        const pkDecay = 1.0 * dt;
        const colMaxH = tubeH - 20;

        for (let i = 0; i < nTubes; i++) {
          const lo = bounds[i * 2], hi = bounds[i * 2 + 1];
          let maxV = 0;
          for (let k = lo; k <= hi; k++) if (srcArr[k] > maxV) maxV = srcArr[k];
          const raw = maxV * scaleNorm;
          const prev = this.nixieBars[i];
          let val = prev + (raw - prev) * (raw > prev ? attA : relA);
          if (val < 0.002) val = 0;
          this.nixieBars[i] = val;
          let pk = Math.max(val, this.nixiePeaks[i] - pkDecay);
          if (pk < 0.002) pk = 0;
          this.nixiePeaks[i] = pk;
        }

        if (this._nixPlasmaCtx !== dctx || this._nixPlasmaW !== tubeW || !this._nixPlasmaGrad) {
          const g = dctx.createLinearGradient(0, 0, tubeW, 0);
          g.addColorStop(0, 'rgba(255,68,18,0.65)');
          g.addColorStop(0.28, '#ff7b29');
          g.addColorStop(0.5, '#ffc482');
          g.addColorStop(0.72, '#ff7b29');
          g.addColorStop(1, 'rgba(255,68,18,0.65)');
          this._nixPlasmaCtx = dctx;
          this._nixPlasmaW = tubeW;
          this._nixPlasmaGrad = g;
        }

        // Pass 1: Corona bloom (1 batched path)
        dctx.fillStyle = 'rgba(255, 78, 20, 0.24)';
        dctx.beginPath();
        for (let i = 0; i < nTubes; i++) {
          const plasmaH = this.nixieBars[i] * colMaxH;
          if (plasmaH >= 0.75) {
            dctx.rect(tubeXs[i] - 3, tubeBot - 10 - plasmaH - 4, tubeW + 6, plasmaH + 6);
          }
        }
        dctx.fill();

        // Pass 2: Shared horizontal neon-argon plasma gradient across all lit tubes
        dctx.save();
        dctx.fillStyle = this._nixPlasmaGrad;
        let curOff = 0;
        for (let i = 0; i < nTubes; i++) {
          const plasmaH = this.nixieBars[i] * colMaxH;
          if (plasmaH >= 0.75) {
            const tx = tubeXs[i];
            dctx.translate(tx - curOff, 0);
            curOff = tx;
            dctx.fillRect(2.5, tubeBot - 10 - plasmaH, tubeW - 5, plasmaH);
          }
        }
        dctx.restore();

        // Pass 3: Hot meniscus caps + specular glint (2 batched paths)
        dctx.fillStyle = '#fff0d6';
        dctx.beginPath();
        for (let i = 0; i < nTubes; i++) {
          const plasmaH = this.nixieBars[i] * colMaxH;
          if (plasmaH >= 0.75) {
            dctx.rect(tubeXs[i] + 2.5, tubeBot - 10 - plasmaH - 1.5, tubeW - 5, 3.5);
          }
        }
        dctx.fill();
        dctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        dctx.beginPath();
        for (let i = 0; i < nTubes; i++) {
          const plasmaH = this.nixieBars[i] * colMaxH;
          if (plasmaH >= 0.75) {
            dctx.rect(tubeXs[i] + 2.5, tubeBot - 10 - plasmaH, 1.8, plasmaH);
          }
        }
        dctx.fill();

        // Floating cathode peak-hold sparks (2 batched paths)
        dctx.fillStyle = 'rgba(255, 120, 45, 0.35)';
        dctx.beginPath();
        for (let i = 0; i < nTubes; i++) {
          const val = this.nixieBars[i], pk = this.nixiePeaks[i];
          if (pk > val + 0.025 && pk > 0.05) {
            dctx.rect(tubeXs[i] - 1, tubeBot - 10 - pk * colMaxH - 3, tubeW + 2, 6);
          }
        }
        dctx.fill();
        dctx.fillStyle = '#ffd9a8';
        dctx.beginPath();
        for (let i = 0; i < nTubes; i++) {
          const val = this.nixieBars[i], pk = this.nixiePeaks[i];
          if (pk > val + 0.025 && pk > 0.05) {
            dctx.rect(tubeXs[i] + 2.5, tubeBot - 10 - pk * colMaxH - 1, tubeW - 5, 2.4);
          }
        }
        dctx.fill();
      }
    );
  }

  /* ==========================================================================
     16. MODEL 8200 — Silver & Cobalt Mastering Parametric EQ Rack
         (Inspired by GML 8200 / Pulsar 8200: Top Live Spectrum+EQ Glass +
          Dual Peak/RMS Meters + 5 Color-Coded Draggable Mastering Knobs)
     ========================================================================== */
  _drawModel8200(ctx, w, h, data, eqGains, trackTitle) {
    const { rx, ry, rw, rh } = this._beginDeckStage(ctx, w, h, 1120, this.showControls ? 476 : 408, false);
    this._drawChassis(ctx, rx, ry, rw, rh, 'silver', false);
    this._drawFasciaHeader(ctx, rx, ry, rw, 'MASTERING SERIES · CLASS A', 'PARALLEL PARAMETRIC EQUALIZER', 'MODEL 8200', { silver: true });

    // Top Smoked-Glass Mastering Analyzer & Live EQ Curve Window
    const vx = rx + 26, vy = ry + 50;
    const vw = rw - 52;
    const vh = this.showControls ? 186 : rh - 76;
    this._drawVFDWindow(ctx, vx, vy, vw, vh, 'rgba(59,130,246,0.34)', '#07090d', false);

    // Split glass: Left 86% = Spectrum + Gold EQ Curve, Right 14% = Dual Vertical Peak/RMS Meters
    const meterW = 122;
    const gX = vx + 12, gY = vy + 12, gW = vw - meterW - 22, gH = vh - 26;
    const midY = gY + gH * 0.5;
    const dbScale = (gH * 0.42) / 12;
    this._m8200GraphX = gX;
    this._m8200GraphW = gW;
    this._m8200MidY = midY;
    this._m8200DbScale = dbScale;

    // Subtle mastering graticule + 0 dB horizon
    ctx.strokeStyle = 'rgba(148,163,184,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let db = -12; db <= 12; db += 6) {
      if (db === 0) continue;
      const y = Math.round(midY - db * dbScale) + 0.5;
      ctx.moveTo(gX, y); ctx.lineTo(gX + gW, y);
    }
    const hzGrid = [60, 100, 250, 500, 1000, 2000, 5000, 10000];
    const minL = Math.log10(24), spanL = Math.log10(20000) - minL;
    for (let i = 0; i < hzGrid.length; i++) {
      const x = Math.round(gX + ((Math.log10(hzGrid[i]) - minL) / spanL) * gW) + 0.5;
      ctx.moveTo(x, gY); ctx.lineTo(x, gY + gH);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(226,232,240,0.22)';
    ctx.beginPath();
    ctx.moveTo(gX, Math.round(midY) + 0.5);
    ctx.lineTo(gX + gW, Math.round(midY) + 0.5);
    ctx.stroke();

    // High-resolution 32-bit float live spectrum backdrop
    const spec = data.specSmooth;
    const nBins = spec ? spec.length : data.freqMain.length;
    const binHz = (data.sampleRate * 0.5) / nBins;
    ctx.beginPath();
    ctx.moveTo(gX, gY + gH);
    for (let i = 0; i <= 140; i++) {
      const u = i / 140;
      const hz = Math.pow(10, minL + u * spanL);
      const bin = Math.min(nBins - 1, Math.max(1, (hz / binHz) | 0));
      const amp = spec ? spec[bin] : data.freqMain[bin] / 255;
      ctx.lineTo(gX + u * gW, gY + gH - amp * (gH - 6));
    }
    ctx.lineTo(gX + gW, gY + gH);
    ctx.closePath();
    ctx.fillStyle = 'rgba(148,163,184,0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(203,213,225,0.42)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Translucent individual band fills + golden summed mastering EQ curve (obeys EQ-Line toggle)
    const bandFreqs = this._curEqFreqs || EQ_CENTER_FREQS;
    if (this.showEqLine !== false) {
      const bandCols = ['#ef4444', '#facc15', '#22c55e', '#e2e8f0', '#3b82f6'];
      const bandQs = this._curEqQs;
      for (let b = 0; b < 5; b++) {
        const g = eqGains[b] || 0;
        if (Math.abs(g) < 0.1) continue;
        const qMul = bandQs ? Math.max(0.35, Math.min(6, bandQs[b] || 1.1)) * 1.32 : 1.4;
        ctx.beginPath();
        ctx.moveTo(gX, midY);
        for (let i = 0; i <= 96; i++) {
          const u = i / 96;
          const hz = Math.pow(10, minL + u * spanL);
          const oct = Math.log2(hz / (bandFreqs[b] || EQ_CENTER_FREQS[b]));
          const bDb = b === 0 ? g / (1 + Math.exp(oct * 2.1))
            : b === 4 ? g / (1 + Math.exp(-oct * 2.1))
              : g * Math.exp(-(oct * oct) * qMul);
          ctx.lineTo(gX + u * gW, Math.max(gY + 4, Math.min(gY + gH - 4, midY - bDb * dbScale)));
        }
        ctx.lineTo(gX + gW, midY);
        ctx.closePath();
        ctx.fillStyle = `${bandCols[b]}24`;
        ctx.fill();
      }

      // Dynamic Soothe Resonance Suppression Curve (Cyan dip across 1.6 kHz – 9.5 kHz)
      const sootheDepth = data.sootheDepth || 0;
      const sootheCuts = data.sootheCuts;
      if (sootheDepth > 0.005 && sootheCuts) {
        const sCenters = [2200, 4400, 7800];
        ctx.beginPath();
        let started = false;
        for (let i = 0; i <= 96; i++) {
          const u = i / 96;
          const hz = Math.pow(10, minL + u * spanL);
          let cutDb = 0;
          for (let sb = 0; sb < 3; sb++) {
            const oct = Math.log2(hz / sCenters[sb]);
            cutDb += (sootheCuts[sb] || 0) * Math.exp(-(oct * oct) * 4.2);
          }
          const y = Math.min(gY + gH - 4, midY - cutDb * dbScale);
          if (!started) { ctx.moveTo(gX + u * gW, y); started = true; }
          else ctx.lineTo(gX + u * gW, y);
        }
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      // Summed bright gold curve
      ctx.beginPath();
      for (let i = 0; i <= 120; i++) {
        const u = i / 120;
        const hz = Math.pow(10, minL + u * spanL);
        const db = this._eqGainAtHz(eqGains, hz, data.dbfb, data.dsee);
        const y = Math.max(gY + 4, Math.min(gY + gH - 4, midY - db * dbScale));
        if (i === 0) ctx.moveTo(gX + u * gW, y); else ctx.lineTo(gX + u * gW, y);
      }
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      // Interactive numbered color-coded band badges (1..5) along the curve (drag 2D Freq × Gain!)
      for (let b = 0; b < 5; b++) {
        const fHz = bandFreqs[b] || EQ_CENTER_FREQS[b];
        const bx = gX + ((Math.log10(fHz) - minL) / spanL) * gW;
        const by = Math.max(gY + 10, Math.min(gY + gH - 10, midY - (eqGains[b] || 0) * dbScale));
        const hitIdx = this._addHit(bx - 11, by - 11, 22, 22, 'eqGraphNode', b);
        if (hitIdx >= 0 && (this.hoverIdx === hitIdx || this.dragHitIdx === hitIdx)) {
          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.arc(bx, by, 10.5, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.fillStyle = bandCols[b];
        ctx.beginPath(); ctx.arc(bx, by, 7.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = b === 1 || b === 3 ? '#090d14' : '#ffffff';
        ctx.font = `700 8.5px ${FONT_MONO}`;
        ctx.textAlign = 'center';
        ctx.fillText(String(b + 1), bx, by + 3);
      }
    }

    // Frequency labels at bottom of glass
    ctx.font = `600 7.5px ${FONT_MONO}`;
    ctx.fillStyle = 'rgba(148,163,184,0.72)';
    ctx.textAlign = 'center';
    for (let i = 0; i < hzGrid.length; i++) {
      const x = gX + ((Math.log10(hzGrid[i]) - minL) / spanL) * gW;
      ctx.fillText(hzGrid[i] >= 1000 ? `${hzGrid[i] / 1000}k` : `${hzGrid[i]}`, x, gY + gH + 10);
    }

    // Right Vertical Dual Peak/RMS Output Meter Bay
    const mX = gX + gW + 14;
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    ctx.fillRect(mX, gY, meterW - 14, gH);
    const segs = 26;
    const segH = (gH - 22) / segs;
    const normL = Math.max(0, Math.min(1, (data.dbL + 54) / 54));
    const normR = Math.max(0, Math.min(1, (data.dbR + 54) / 54));
    const pkL = Math.max(0, Math.min(1, (data.peakHoldL + 54) / 54));
    const pkR = Math.max(0, Math.min(1, (data.peakHoldR + 54) / 54));
    const drawVBar = (bx, val, pk) => {
      const lit = Math.round(val * segs);
      const pkIdx = Math.min(segs - 1, Math.round(pk * segs));
      for (let s = 0; s < segs; s++) {
        const sy = gY + gH - 4 - (s + 1) * segH;
        const on = s < lit || s === pkIdx;
        ctx.fillStyle = on
          ? (s >= segs - 3 ? '#ef4444' : s >= segs - 8 ? '#facc15' : '#38bdf8')
          : 'rgba(148,163,184,0.10)';
        ctx.fillRect(bx, sy, 16, Math.max(1.5, segH - 1.5));
      }
    };
    drawVBar(mX + 16, normL, pkL);
    drawVBar(mX + 70, normR, pkR);
    ctx.font = `700 8px ${FONT_MONO}`;
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'center';
    ctx.fillText(data.dbPeakL > -60 ? data.dbPeakL.toFixed(1) : '-∞', mX + 24, gY + 11);
    ctx.fillText(data.dbPeakR > -60 ? data.dbPeakR.toFixed(1) : '-∞', mX + 78, gY + 11);
    ctx.fillStyle = 'rgba(148,163,184,0.68)';
    ctx.fillText('L', mX + 24, gY + gH + 10);
    ctx.fillText('OUT', mX + 51, gY + gH + 10);
    ctx.fillText('R', mX + 78, gY + gH + 10);

    this._finishVFDGlass(ctx, vx, vy, vw, vh);

    // Bottom Interactive Mastering Control Panel (Silver Flanks + Cobalt Center Bay)
    if (this.showControls) {
      const py = vy + vh + 14;
      const ph = rh - (py - ry) - 14;
      const centerW = 248;
      const centerX = rx + (rw - centerW) * 0.5;

      // Signature Cobalt Anodized Center Master Bay
      const cobGrad = this._lgrad(ctx, `cob8200:${centerX}:${py}`, centerX, py, centerX, py + ph, [
        0, '#2759b5', 0.5, '#1d4696', 1, '#143370',
      ]);
      ctx.fillStyle = cobGrad;
      ctx.beginPath();
      ctx.roundRect(centerX, py, centerW, ph, 4);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.font = `700 10px ${FONT_MONO}`;
      ctx.fillStyle = '#e0eeff';
      ctx.textAlign = 'center';
      ctx.fillText('MODEL 8200 · MASTER', centerX + centerW * 0.5, py + 18);

      // Center Master Switches: AUTO GAIN, ADAPT Q, CONTOUR, AIR HX
      const swW = 104, swH = 24;
      this._drawBtn(ctx, centerX + 14, py + 28, swW, swH, 'AUTO GAIN', { led: true, lit: !!data.eqAutoGain, ledColor: '#38bdf8', action: 'toggleAutoGain' });
      this._drawBtn(ctx, centerX + centerW - 14 - swW, py + 28, swW, swH, 'ADAPT Q', { led: true, lit: !!data.eqAdaptiveQ, ledColor: '#38bdf8', action: 'toggleAdaptiveQ' });
      this._drawBtn(ctx, centerX + 14, py + 60, swW, swH, 'SUB CONTOUR', { led: true, lit: !!data.dbfb, ledColor: '#fbbf24', action: 'dbfb' });
      this._drawBtn(ctx, centerX + centerW - 14 - swW, py + 60, swW, swH, 'AIR SHELF', { led: true, lit: !!data.dsee, ledColor: '#fbbf24', action: 'dsee' });

      // Center Bottom Knobs: SOOTHE DE-HARSH + OUTPUT VOLUME (with light-ice ticks on Cobalt bay)
      const cobTickOpts = {
        silver: true,
        labelColor: '#e0eeff',
        tickColor: 'rgba(224,238,255,0.62)',
        tickMinorColor: 'rgba(224,238,255,0.28)',
      };
      this._drawKnob(ctx, centerX + 66, py + 136, 26, 'SOOTHE', data.sootheDepth ?? 0, { ...cobTickOpts, ledColor: '#38bdf8', action: 'sootheKnob' });
      this._drawKnob(ctx, centerX + centerW - 66, py + 136, 26, 'OUTPUT', this.volume, { ...cobTickOpts, ledColor: '#fbbf24', action: 'volKnob' });

      // Color-Coded Anodized Mastering Knobs (Bands 1–3 Left, Bands 4–5 + Flat/Reset Right)
      const fmtBandHz = (hz) => (hz >= 1000 ? `${(hz / 1000).toFixed(hz >= 10000 ? 0 : 1)}k` : `${Math.round(hz)}Hz`);
      const drawColorKnob = (cx, cy, r, bandIdx, prefix, capCol, valDb) => {
        const norm = (Math.max(-12, Math.min(12, valDb)) + 12) / 24;
        const hitIdx = this._addHit(cx - r - 6, cy - r - 6, (r + 6) * 2, (r + 6) * 2, 'eqGainKnob', bandIdx);
        // Scale ring ticks
        ctx.strokeStyle = 'rgba(20,26,38,0.42)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        for (let t = 0; t <= 12; t++) {
          const a = Math.PI * 0.75 + (t / 12) * Math.PI * 1.5;
          const ca = Math.cos(a), sa = Math.sin(a);
          ctx.moveTo(cx + ca * (r + 4), cy + sa * (r + 4));
          ctx.lineTo(cx + ca * (r + 9), cy + sa * (r + 9));
        }
        ctx.stroke();

        // Colored anodized skirt + milled silver cap
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.beginPath(); ctx.arc(cx + 2, cy + 4, r + 1, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = capCol;
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = (hitIdx >= 0 && this.hoverIdx === hitIdx) ? '#38bdf8' : 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Pointer notch
        const ang = Math.PI * 0.75 + norm * Math.PI * 1.5;
        ctx.strokeStyle = bandIdx === 1 || bandIdx === 3 ? '#0f172a' : '#ffffff';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * (r * 0.35), cy + Math.sin(ang) * (r * 0.35));
        ctx.lineTo(cx + Math.cos(ang) * (r * 0.88), cy + Math.sin(ang) * (r * 0.88));
        ctx.stroke();

        const fHz = bandFreqs[bandIdx] || EQ_CENTER_FREQS[bandIdx];
        ctx.font = `700 8.5px ${FONT_UI}`;
        ctx.fillStyle = '#1e293b';
        ctx.textAlign = 'center';
        ctx.fillText(`${prefix} · ${fmtBandHz(fHz)}`, cx, cy - r - 14);
        ctx.font = `700 8.5px ${FONT_MONO}`;
        ctx.fillStyle = '#334155';
        ctx.fillText(`${valDb > 0 ? '+' : ''}${valDb.toFixed(1)} dB`, cx, cy + r + 20);
      };

      const leftSpan = centerX - (rx + 26);
      const lx0 = rx + 26 + leftSpan * 0.18;
      const lxStep = leftSpan * 0.32;
      const ky = py + ph * 0.52;
      drawColorKnob(lx0, ky, 30, 0, 'LF', '#dc2626', eqGains[0] || 0);
      drawColorKnob(lx0 + lxStep, ky, 30, 1, 'LMF', '#eab308', eqGains[1] || 0);
      drawColorKnob(lx0 + lxStep * 2, ky, 30, 2, 'MF', '#16a34a', eqGains[2] || 0);

      const rightStart = centerX + centerW;
      const rightSpan = (rx + rw - 26) - rightStart;
      const rx0 = rightStart + rightSpan * 0.22;
      const rxStep = rightSpan * 0.30;
      drawColorKnob(rx0, ky, 30, 3, 'HMF', '#cbd5e1', eqGains[3] || 0);
      drawColorKnob(rx0 + rxStep, ky, 30, 4, 'HF', '#2563eb', eqGains[4] || 0);

      // Quick Mastering Curve Recall buttons on far right
      const qbX = rightStart + rightSpan * 0.72;
      const qbW = Math.min(92, (rx + rw - 26) - qbX);
      this._drawBtn(ctx, qbX, py + 24, qbW, 25, 'FLAT', { silver: true, action: 'eqPreset', param: 'flat' });
      this._drawBtn(ctx, qbX, py + 58, qbW, 25, 'MASTER', { silver: true, action: 'eqPreset', param: 'hifi' });
      this._drawBtn(ctx, qbX, py + 92, qbW, 25, 'WARM', { silver: true, action: 'eqPreset', param: 'warm' });
      this._drawBtn(ctx, qbX, py + 126, qbW, 25, 'VOCAL', { silver: true, action: 'eqPreset', param: 'vocal' });
    }
    this._endDeckStage(ctx);
  }
}
