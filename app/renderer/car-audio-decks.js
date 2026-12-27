import { drawSonyLogo, drawSonyEsBadge, drawHardwareEmblem, getSurfacePattern } from './brand-emblems.js';
import { ambientBackdrop } from './ambient-backdrop.js';
import { deckPlateCache, resolveCanvasDpr, ambientVariantKey } from './deck-plate-cache.js';

const BLIT_NO_CLEAR = { clear: false };

// Sonora — Photorealistic Automotive Car Audio & Head-Unit EQ Suite
// Interactive 1:1 vehicle graphic EQs, OEL/VFD decks & reference head units.
// Strictly zero per-frame typed-array/gradient allocations, zero ctx.shadowBlur, monotonic silence decay.

const CAR_FONT_UI = '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const CAR_FONT_MONO = '"JetBrains Mono", "SF Mono", "Cascadia Mono", ui-monospace, monospace';
const CAR_FONT_SERIF = 'Georgia, "Times New Roman", serif';

// Hoisted constants for active car-nakamichi-cd700 & car-pioneer-p99rs decks
const CAR_HOIST_FREQ_13 = [
  50, 80, 125, 200, 315, 500, 800, 1250, 2000, 3150, 5000, 8000, 12500,
];
const CAR_HOIST_FREQ_31 = [
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500,
  630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000,
  10000, 12500, 16000, 19000,
];
const CAR_HOIST_P99_LABELS = ['50', '100', '200', '400', '800', '1.6k', '3.1k', '6.3k', '10k', '16k'];
const CAR_HOIST_P99_TO_5 = [0, 0, 1, 1, 2, 2, 3, 4, 4, 4];

// Frequency tables matching the physical automotive hardware legends 1:1
const CAR_XE744_FREQS = [60, 100, 180, 300, 500, 1000, 2000, 4000, 8000, 16000];
const CAR_XE744_LABELS = ['60', '100', '180', '300', '500', '1k', '2k', '4k', '8k', '16k'];

const CAR_XE8_FREQS = [50, 125, 300, 800, 2000, 4000, 12000];
const CAR_XE8_LABELS = ['50', '125', '300', '800', '2k', '4k', '12k'];

const CAR_XE90_FREQS = [50, 100, 200, 400, 800, 1500, 3000, 6000, 12000];
const CAR_XE90_LABELS = ['50', '100', '200', '400', '800', '1.5k', '3k', '6k', '12k'];

const CAR_ALP3331_FREQS = [32, 63, 125, 190, 250, 500, 1000, 2200, 4500, 9000, 18000];
const CAR_ALP3331_LABELS = ['32', '63', '125', '190', '250', '500', '1k', '2.2k', '4.5k', '9k', '18k'];

const CAR_ALP7930_FREQS = [40, 80, 160, 315, 630, 1250, 2500, 5000, 8000, 10000, 12500, 16000];
const CAR_ALP7909_FREQS = [32, 45, 63, 90, 125, 180, 250, 355, 500, 710, 1000, 1400, 2000, 2800, 4000, 5600, 8000, 11200, 14000, 18000];

const CAR_ES14_FREQS = [50, 80, 125, 200, 315, 500, 800, 1250, 2000, 3150, 5000, 8000, 12500, 17300];
const CAR_ES14_LABELS = ['50', '80', '125', '200', '315', '500', '800', '1.25k', '2k', '3.15k', '5k', '8k', '12.5k', '17.3k'];

// Precomputed EQ band curve transfer offsets mapped onto Sonora's 5-band parametric EQ
const CAR_XE90_TO_5 = [0, 0, 1, 1, 2, 2, 3, 4, 4];
const CAR_ALP_TO_5 = [0, 0, 1, 1, 1, 2, 2, 3, 3, 4, 4];
const CAR_ES_TO_5 = [0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4];

// Authentic 5x7 dot-matrix pixel bitmap glyph table for FL & OEL automotive panels
const CAR_DOT_FONT = {
  '0': [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  '1': [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  '2': [0x0e, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1f],
  '3': [0x0e, 0x11, 0x01, 0x06, 0x01, 0x11, 0x0e],
  '4': [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  '5': [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  '6': [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  '7': [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  '8': [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  '9': [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  'A': [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  'B': [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  'C': [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  'D': [0x1c, 0x12, 0x11, 0x11, 0x11, 0x12, 0x1c],
  'E': [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  'F': [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  'G': [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  'H': [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  'I': [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  'J': [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  'K': [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  'L': [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  'M': [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  'N': [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  'O': [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  'P': [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  'Q': [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d],
  'R': [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  'S': [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  'T': [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  'U': [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  'V': [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  'W': [0x11, 0x11, 0x11, 0x15, 0x15, 0x1b, 0x11],
  'X': [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  'Y': [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04],
  'Z': [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
  ':': [0x00, 0x04, 0x04, 0x00, 0x04, 0x04, 0x00],
  '.': [0x00, 0x00, 0x00, 0x00, 0x00, 0x0c, 0x0c],
  '-': [0x00, 0x00, 0x00, 0x1f, 0x00, 0x00, 0x00],
  '/': [0x01, 0x02, 0x02, 0x04, 0x08, 0x08, 0x10],
  '+': [0x00, 0x04, 0x04, 0x1f, 0x04, 0x04, 0x00],
  ' ': [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
};

// Classic 7-segment display bitmask: a=1(top), b=2(tr), c=4(br), d=8(bot), e=16(bl), f=32(tl), g=64(mid)
const CAR_SEG7 = {
  '0': 63, '1': 6, '2': 91, '3': 79, '4': 102, '5': 109, '6': 125, '7': 7, '8': 127, '9': 111,
  'A': 119, 'B': 124, 'C': 57, 'D': 94, 'E': 121, 'F': 113, 'H': 118, 'L': 56, 'O': 63,
  'P': 115, 'R': 80, 'S': 109, 'U': 62, '-': 64, ' ': 0,
};

// OEL Jumping Dolphin 14x8 pixel art mask (rows are 14-bit bitmasks)
const CAR_OEL_DOLPHIN = [
  0b00001100000000,
  0b00011110000000,
  0b00111111100000,
  0b01111111111001,
  0b11111111111110,
  0b00001111111111,
  0b00000001110000,
  0b00000000000000,
];

const CAR_XE744_CURVES = {
  pops:    [2, 3, 2, 0, -1, 1, 3, 4, 3, 2],
  rock:    [4, 3, 1, -2, -2, 0, 2, 3, 4, 4],
  jazz:    [2, 1, 2, 3, 1, 0, 1, 2, 3, 2],
  classic: [1, 1, 0, 0, 1, 2, 2, 1, 2, 3],
  bgm:     [3, 2, 0, -2, -3, -2, 0, 1, 2, 2],
};

export class CarAudioDeckRenderer {
  constructor() {
    this._dt = 1 / 60;
    this._time = 0;
    this.isLight = false;
    this.accentColor = null;
    this.volume = 0.85;
    this.dspState = null;
    this._curSoundfield = 'off';
    this._curMasterBypass = false;
    this._curEqBypass = false;
    this._curDbfb = false;
    this._curDsee = false;
    this._isPlaying = false;
    this._trackTitle = 'NO DISC';
    this.onAction = null;

    this._offX = 0;
    this._offY = 0;
    this._scale = 1;

    this._grads = new Map();
    this._gradDims = '';
    this._gradW = 0;
    this._gradH = 0;
    this._gradMode = '';
    this._hintCtx = null;
    this._hintDpr = 0;
    this._curEffDpr = 2;
    this._patterns = null;
    this._stageBdCanvas = null;
    this._stageBdKey = '';
    this._rawTrackTitle = null;
    this._dotTitleKey = null;
    this._dotTitleMax = 0;
    this._dotTitleVal = 'SONORA';
    this._esGainsSnap = new Float32Array(14).fill(999);
    this._esGainsKey = '';
    this._p99GainsSnap = new Float32Array(10).fill(999);
    this._p99GainsKey = '';

    // Zero-allocation pre-allocated spectrum & peak buffers
    this._spec20 = new Float32Array(20);
    this._peak20 = new Float32Array(20);
    this._spec16 = new Float32Array(16);
    this._peak16 = new Float32Array(16);
    this._spec14 = new Float32Array(14);
    this._peak14 = new Float32Array(14);
    this._spec12 = new Float32Array(12);
    this._peak12 = new Float32Array(12);
    this._spec7 = new Float32Array(7);
    this._peak7 = new Float32Array(7);

    this._binLutCache = new Map();
    this._energy = 0;
    this._bass = 0;
    this._mid = 0;
    this._high = 0;

    // Interactive EQ slider states (dB in [-12, +12])
    this._xe90Sliders = new Float32Array([2.5, -1.0, -2.5, -1.5, 2.0, 2.5, 2.0, 3.0, 1.5]);
    this._alp3331Sliders = new Float32Array([3.0, 2.5, 1.5, 0.5, -0.5, 0.0, 1.0, 2.0, 2.5, 3.0, 2.0]);
    this._es14Gains = new Float32Array([9.0, 8.0, 5.5, 2.0, 2.0, 0.0, -1.0, -1.0, 1.0, 2.0, 2.0, 4.0, 2.0, 3.0]);

    // Tactile device states
    this.dimmerIdx = 0;
    this.xe744Ilm = 0;      // 0 = Classic Amber+Cobalt (image_3/4/9), 1 = Emerald-Lime+Blue (image_2), 2 = Ice Cyan
    this.xe744Dspl = 0;     // 0 = Standard Bars + Peaks, 1 = Dual-Slope Contrast, 2 = Peak Trail
    this.xe744SubHz = 70;   // 70Hz or 120Hz
    this.xe744Preset = 8;   // 0..4 = P/R/J/C/B, 5..9 = 1..5
    this.xe744SubLevel = 0.68;

    this.xe8DispMode = 0;  // 0=A (Full Peaks), 1=B (Solid Bars)
    this.xe8PresetIdx = 4; // 0..3 = 1..4, 4=POPS, 5=ROCK, 6=BGM
    this.xe8BassSens = 0.65;

    this.xe90EqOn = true;
    this.xe90SubOn = true;
    this.xe90FreqHz = 80;
    this.xe90SubLevel = 0.62;
    this.xe90FadePos = 0.52;
    this.xe90ListPos = 0.50;

    this.alp3331Defeat = false;
    this.alp3331Sub = true;
    this.alp3331Xover = 0.45;
    this.alp3331SubGain = 4.5;
    this.alp3331Fader = 0.50;


    this.bpDso = true;
    this.bpEq = true;
    this.bpShuf = true;
    this.bpRep = false;
    this.bpSource = 0;     // CD3 / CD1 / TUNER

    this.xplodAnim = 0;    // 0: Dual Wings FL, 1: OEL Boost Gauge, 2: Jumping Dolphins, 3: Horizon Wave

    this.esSelectedBand = 2; // 125 Hz default (highlighted exactly like ref image_8)
    this.esShowRta = true;
    this.esShowCurve = true;

    this.jdmOelMode = 0;   // 0: Jumping Dolphins, 1: Midnight Highway, 2: Twin Boost Gauges, 3: 3D Pillars
    this.jdmClockMin = 734; // 12:14

    // Hitbox pool
    this.hits = Array.from({ length: 128 }, () => ({
      x: 0, y: 0, w: 0, h: 0, action: '', param: 0, minY: 0, maxY: 0, label: '',
    }));
    this.hitCount = 0;
    this.hoverIdx = -1;
    this.dragHitIdx = -1;
    // Hoisted state for active car-nakamichi-cd700 & car-pioneer-p99rs
    this._spec13 = new Float32Array(13);
    this._peak13 = new Float32Array(13);
    this._spec31 = new Float32Array(31);
    this._peak31 = new Float32Array(31);
    this._vuL = 0;
    this._vuR = 0;
    this._vuPkL = 0;
    this._vuPkR = 0;
    this._lVuL = 0;
    this._lVuR = 0;
    this._lVuPkL = 0;
    this._lVuPkR = 0;
    this._nakTone = 0.55;
    this.nakMode = 0;
    this.nakIlm = 0;
    this.nakDirect = false;
    this._p99Gains = new Float32Array([2.5, 2.0, 0.5, -1.0, -0.5, 0.5, 1.5, 2.5, 3.0, 2.0]);
    this.p99Mode = 0;
    this.p99Xover = true;
    this.p99SelBand = 2;
    this.alp7909Preset = 0;
    this._alp7909Spec = new Float32Array(20);
    this._alp7909Peak = new Float32Array(20);
    this._plateIds = new Set();
  }

  releaseCaches() {
    this._grads.clear();
    this._gradDims = '';
    this._gradW = 0;
    this._gradH = 0;
    this._gradMode = '';
    this._stageBdCanvas = null;
    this._stageBdKey = '';
    for (const id of this._plateIds) deckPlateCache.invalidate(id);
    this._plateIds.clear();
  }

  reset() {
    this._spec20.fill(0); this._peak20.fill(0);
    this._spec16.fill(0); this._peak16.fill(0);
    this._spec14.fill(0); this._peak14.fill(0);
    this._spec12.fill(0); this._peak12.fill(0);
    this._spec7.fill(0);  this._peak7.fill(0);
    this._spec13.fill(0); this._peak13.fill(0);
    this._spec31.fill(0); this._peak31.fill(0);
    this._alp7909Spec.fill(0); this._alp7909Peak.fill(0);
    this._vuL = 0; this._vuR = 0; this._vuPkL = 0; this._vuPkR = 0;
    this._lVuL = 0; this._lVuR = 0; this._lVuPkL = 0; this._lVuPkR = 0;
    this._energy = 0;
    this._bass = 0;
    this._mid = 0;
    this._high = 0;
    this.hitCount = 0;
    this.hoverIdx = -1;
    this.dragHitIdx = -1;
  }

  setAccentColor(ac) {
    this.accentColor = ac || null;
  }

  setTheme(isLight) {
    this.isLight = !!isLight;
  }

  setDspState(state) {
    this.dspState = state || null;
  }

  _toDeckX(px) { return (px - this._offX) / (this._scale || 1); }
  _toDeckY(py) { return (py - this._offY) / (this._scale || 1); }

  _addHit(x, y, w, h, action, param = 0, minY = 0, maxY = 0, label = '') {
    if (this.hitCount >= this.hits.length) return -1;
    const idx = this.hitCount++;
    const s = this.hits[idx];
    s.x = x; s.y = y; s.w = w; s.h = h;
    s.action = action; s.param = param;
    s.minY = minY; s.maxY = maxY;
    s.label = label || '';
    return idx;
  }

  getHitRegionsCss() {
    const out = [];
    const sc = this._scale || 1;
    const ox = this._offX || 0;
    const oy = this._offY || 0;
    for (let i = 0; i < this.hitCount; i++) {
      const h = this.hits[i];
      if (!h.action) continue;
      out.push({
        action: h.action,
        param: h.param,
        label: h.label || '',
        cssX: ox + h.x * sc,
        cssY: oy + h.y * sc,
        cssW: h.w * sc,
        cssH: h.h * sc,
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
    if (!Number.isFinite(px) || !Number.isFinite(py)) return false;
    const dx = this._toDeckX(px);
    const dy = this._toDeckY(py);
    if (this.dragHitIdx >= 0 && this.dragHitIdx < this.hitCount) {
      const h = this.hits[this.dragHitIdx];
      const u = Math.max(0, Math.min(1, 1 - (dy - h.minY) / Math.max(1, h.maxY - h.minY)));
      const db = Math.round(((u * 24) - 12) * 2) / 2;
      if (h.action === 'xe90Slider') {
        this._xe90Sliders[h.param] = db;
        this.onAction?.('eqBand', { band: CAR_XE90_TO_5[h.param], db });
        return true;
      }
      if (h.action === 'alpSlider') {
        this._alp3331Sliders[h.param] = db;
        this.onAction?.('eqBand', { band: CAR_ALP_TO_5[h.param], db });
        return true;
      }
      if (h.action === 'esSlider') {
        this.esSelectedBand = h.param;
        this._es14Gains[h.param] = db;
        this.onAction?.('eqBand', { band: CAR_ES_TO_5[h.param], db });
        return true;
      }
      if (h.action === 'alp3331SubGain') {
        this.alp3331SubGain = Math.round(((u * 30) - 15) * 2) / 2;
        this.onAction?.('eqBand', { band: 0, db: Math.max(-12, Math.min(12, this.alp3331SubGain)) });
        return true;
      }
      if (h.action === 'alp3331Fader') {
        this.alp3331Fader = u;
        return true;
      }
      if (h.action === 'alp3331Xover') {
        const kv = Math.max(0, Math.min(1, 1 - (dy - h.y) / Math.max(1, h.h)));
        this.alp3331Xover = kv;
        return true;
      }
      if (h.action === 'xe90Sub') { this.xe90SubLevel = u; return true; }
      if (h.action === 'xe90Fade') { this.xe90FadePos = u; return true; }
      if (h.action === 'xe90List') { this.xe90ListPos = u; return true; }
      if (h.action === 'nakTone') { this._nakTone = u; return true; }
      if (h.action === 'p99Slider') {
        this.p99SelBand = h.param;
        this._p99Gains[h.param] = db;
        this.onAction?.('eqBand', { band: CAR_HOIST_P99_TO_5[h.param], db });
        return true;
      }
      if (h.action === 'volKnob') {
        const kv = Math.max(0, Math.min(1, 1 - (dy - h.y) / Math.max(1, h.h)));
        this.volume = kv;
        this.onAction?.('setVolume', kv);
        return true;
      }
    }
    this.hoverIdx = this._findHit(dx, dy);
    return this.hoverIdx >= 0;
  }

  handlePointerDown(px, py) {
    if (!Number.isFinite(px) || !Number.isFinite(py)) return false;
    const dx = this._toDeckX(px);
    const dy = this._toDeckY(py);
    const idx = this._findHit(dx, dy);
    if (idx < 0) return false;
    const h = this.hits[idx];
    this.hoverIdx = idx;

    if (h.action === 'xe90Slider' || h.action === 'alpSlider' || h.action === 'esSlider'
        || h.action === 'alp3331SubGain' || h.action === 'alp3331Fader' || h.action === 'alp3331Xover'
        || h.action === 'xe90Sub' || h.action === 'xe90Fade' || h.action === 'xe90List' || h.action === 'volKnob'
        || h.action === 'vrxSlider' || h.action === 'eqsKnob' || h.action === 'ivaSlider' || h.action === 'jvcSlider'
        || h.action === 'tubeBass' || h.action === 'tubeTreble' || h.action === 'clSubVol'
        || h.action === 'clFader' || h.action === 'eclSub' || h.action === 'nakTone'
        || h.action === 'p99Slider' || h.action === 'alp7909Slider' || h.action === 'carrSlider'
        || h.action === 'hudSlider' || h.action === 'blauSlider' || h.action === 'mxBass'
        || h.action === 'mxTreb' || h.action === 'denTone'
        || h.action === 'm88Slider' || h.action === 'a9887Slider' || h.action === 'p94Slider'
        || h.action === 'kvtSlider' || h.action === 'drzSlider' || h.action === 'xrcSlider'
        || h.action === 'acSlider' || h.action === 'acSweepKnob' || h.action === 'acWideKnob') {
      this.dragHitIdx = idx;
      this.handlePointerMove(px, py);
      return true;
    }

    switch (h.action) {
      case 'xe744Ilm':
        this.xe744Ilm = (this.xe744Ilm + 1) % 3;
        this.onAction?.('toast', `XE-744 Illumination: ${['Amber / Cobalt', 'Emerald Lime / Aqua', 'Sapphire Ice'][this.xe744Ilm]}`);
        return true;
      case 'xe744Dspl':
        this.xe744Dspl = (this.xe744Dspl + 1) % 3;
        this.onAction?.('toast', `XE-744 Display: ${['Classic Bars + Peaks', 'Contrast Split', 'Peak Hold Matrix'][this.xe744Dspl]}`);
        return true;
      case 'soundfield':
      case 'setSoundfield': {
        const rawTarget = String(h.param || 'hall');
        const target = rawTarget === 'plate' ? 'studio' : rawTarget;
        const cur = this._curSoundfield === 'plate' ? 'studio' : this._curSoundfield;
        const nextMode = cur === target ? 'off' : target;
        this._curSoundfield = nextMode;
        this.onAction?.('setSoundfield', nextMode);
        return true;
      }
      case 'xe744SubHz':
        this.xe744SubHz = this.xe744SubHz === 70 ? 120 : 70;
        this.onAction?.('setDbfbFreq', this.xe744SubHz);
        this.onAction?.('toast', `XE-744 Subwoofer LPF: ${this.xe744SubHz} Hz`);
        return true;
      case 'xe744Preset': {
        this.xe744Preset = h.param;
        const curveNames = ['pops', 'rock', 'jazz', 'classic', 'bgm'];
        const curve = CAR_XE744_CURVES[curveNames[h.param]];
        if (curve) {
          // Apply 10-band XE-744 acoustic curve onto Sonora's 5-band parametric EQ
          const mapIdx = [[0, 1], [2, 3], [4, 5], [6, 7], [8, 9]];
          for (let b = 0; b < 5; b++) {
            const db = Math.round(((curve[mapIdx[b][0]] + curve[mapIdx[b][1]]) * 0.5) * 2) / 2;
            this.onAction?.('eqBand', { band: b, db });
          }
        } else {
          const mapped = ['sonyClear', 'sub', 'warm', 'vocal', 'sub', 'flat', 'sonyClear', 'warm', 'vocal', 'sub'][h.param] || 'sonyClear';
          this.onAction?.('eqPreset', mapped);
        }
        this.onAction?.('toast', `XE-744 Preset ${h.param < 5 ? ['POPS', 'ROCK', 'JAZZ', 'CLASSIC', 'BGM'][h.param] : 'USER ' + (h.param - 4)}`);
        return true;
      }
      case 'xe8Disp':
        this.xe8DispMode = this.xe8DispMode === 0 ? 1 : 0;
        this.onAction?.('toast', `XE-8MkII Display Mode ${this.xe8DispMode === 0 ? 'A (Peak)' : 'B (Contrast)'}`);
        return true;
      case 'xe8Preset':
        this.xe8PresetIdx = h.param;
        this.onAction?.('eqPreset', ['flat', 'sonyClear', 'warm', 'vocal', 'sonyClear', 'sub', 'warm'][h.param] || 'sonyClear');
        return true;
      case 'xe90Eq':
        this.xe90EqOn = !this.xe90EqOn;
        this.onAction?.('toggleEqBypass');
        this.onAction?.('toast', `XE-90MkII Equalizer: ${this.xe90EqOn ? 'ON' : 'BYPASS'}`);
        return true;
      case 'xe90SubBtn':
        this.xe90SubOn = !this.xe90SubOn;
        this.onAction?.('dbfb');
        return true;
      case 'xe90Freq':
        this.xe90FreqHz = this.xe90FreqHz === 80 ? 120 : 80;
        this.onAction?.('setDbfbFreq', this.xe90FreqHz);
        this.onAction?.('toast', `XE-90MkII Sub LPF: ${this.xe90FreqHz} Hz`);
        return true;
      case 'alpDefeat':
        this.alp3331Defeat = !this.alp3331Defeat;
        this.onAction?.('toggleEqBypass');
        this.onAction?.('toast', `Alpine 3331 EQ: ${this.alp3331Defeat ? 'DEFEAT' : 'ACTIVE'}`);
        return true;
      case 'alpSub':
        this.alp3331Sub = !this.alp3331Sub;
        this.onAction?.('dbfb');
        return true;
      case 'bpDso':
        this.bpDso = !this.bpDso;
        this.onAction?.('dsee');
        return true;
      case 'bpEq':
        this.bpEq = !this.bpEq;
        this.onAction?.('toggleEqBypass');
        return true;
      case 'xplodAnim':
        this.xplodAnim = (this.xplodAnim + 1) % 4;
        this.onAction?.('toast', `Sony FL Visual: ${['Dual-Wing FL', 'OEL Boost Gauges', 'Jumping Dolphins', 'Horizon Matrix'][this.xplodAnim]}`);
        return true;
      case 'esNudgeUp':
      case 'esNudgeDown': {
        const delta = h.action === 'esNudgeUp' ? 1.0 : -1.0;
        const b = this.esSelectedBand;
        const nv = Math.max(-12, Math.min(12, this._es14Gains[b] + delta));
        this._es14Gains[b] = nv;
        this.onAction?.('eqBand', { band: CAR_ES_TO_5[b], db: nv });
        return true;
      }
      case 'esSave':
        this.onAction?.('toast', 'Mobile ES Custom EQ Curve Stored');
        return true;
      case 'esRta':
        this.esShowRta = !this.esShowRta;
        return true;
      case 'jdmOel':
        this.jdmOelMode = (this.jdmOelMode + 1) % 4;
        this.onAction?.('toast', `OEL Graphic: ${['Jumping Dolphins', 'Midnight Highway', 'Twin Gauge Cluster', '3D Jump Blocks'][this.jdmOelMode]}`);
        return true;
      case 'nakMode':
        this.nakMode = (this.nakMode + 1) % 3;
        this.onAction?.('toast', `Nakamichi CD-700II: ${['Peak Bargraph + 12-Band RTA', 'Warm Analog Twin VU', 'Direct Scope + Correlometer'][this.nakMode]}`);
        return true;
      case 'nakIlm':
        this.nakIlm = this.nakIlm === 0 ? 1 : 0;
        this.onAction?.('toast', `Nakamichi Illumination: ${this.nakIlm === 0 ? 'Warm Amber' : 'Classic Green'}`);
        return true;
      case 'nakDirect':
        this.nakDirect = !this.nakDirect;
        this.onAction?.('toggleEqBypass');
        this.onAction?.('toast', `Pure Direct: ${this.nakDirect ? 'ACTIVE' : 'OFF'}`);
        return true;
      case 'p99Mode':
        this.p99Mode = h.param !== undefined && typeof h.param === 'number' && h.param < 4 && h.param >= 0 && h.param !== this.p99Mode
          ? h.param : ((this.p99Mode + 1) % 4);
        this.onAction?.('toast', `P99RS OEL: ${['31-Band Competition RTA', 'OEL Horizontal Meters', '10-Band EQ Sculptor', 'Stereo Vector Scope'][this.p99Mode]}`);
        return true;
      case 'p99ModeNext':
        this.p99Mode = (this.p99Mode + 1) % 4;
        this.onAction?.('toast', `P99RS OEL: ${['31-Band Competition RTA', 'OEL Horizontal Meters', '10-Band EQ Sculptor', 'Stereo Vector Scope'][this.p99Mode]}`);
        return true;
      case 'p99Xover':
        this.p99Xover = !this.p99Xover;
        this.onAction?.('toggleEqBypass');
        this.onAction?.('toast', `4-Way Active X-Over: ${this.p99Xover ? 'ON' : 'EQ BYPASS'}`);
        return true;
      case 'dimmer':
        this.dimmerIdx = (this.dimmerIdx + 1) % 3;
        return true;
      case 'volUp':
        this.onAction?.('volStep', 0.08);
        return true;
      case 'volDown':
        this.onAction?.('volStep', -0.08);
        return true;
      case 'recallStudioScene': {
        const raw = Number(h.param);
        const slot = Number.isFinite(raw) ? Math.max(0, Math.min(5, Math.round(raw))) : 0;
        this.alp7909Preset = slot;
        this.onAction?.('recallStudioScene', slot);
        return true;
      }
      default:
        this.onAction?.(h.action, h.param);
        return true;
    }
  }

  handlePointerUp() {
    this.dragHitIdx = -1;
  }

  handleDoubleClick(px, py) {
    const dx = this._toDeckX(px);
    const dy = this._toDeckY(py);
    const idx = this._findHit(dx, dy);
    if (idx < 0) return false;
    const h = this.hits[idx];
    if (h.action === 'xe90Slider') {
      this._xe90Sliders[h.param] = 0;
      this.onAction?.('eqBand', { band: CAR_XE90_TO_5[h.param], db: 0 });
      return true;
    }
    if (h.action === 'alpSlider') {
      this._alp3331Sliders[h.param] = 0;
      this.onAction?.('eqBand', { band: CAR_ALP_TO_5[h.param], db: 0 });
      return true;
    }
    if (h.action === 'esSlider') {
      this._es14Gains[h.param] = 0;
      this.onAction?.('eqBand', { band: CAR_ES_TO_5[h.param], db: 0 });
      return true;
    }
    if (h.action === 'p99Slider') {
      this._p99Gains[h.param] = 0;
      this.onAction?.('eqBand', { band: CAR_HOIST_P99_TO_5[h.param], db: 0 });
      return true;
    }
    return false;
  }

  handleWheel(px, py, deltaY) {
    const dx = this._toDeckX(px);
    const dy = this._toDeckY(py);
    const idx = this._findHit(dx, dy);
    if (idx < 0) return false;
    const h = this.hits[idx];
    const step = deltaY < 0 ? 1.0 : -1.0;
    if (h.action === 'xe90Slider') {
      const nv = Math.max(-12, Math.min(12, this._xe90Sliders[h.param] + step));
      this._xe90Sliders[h.param] = nv;
      this.onAction?.('eqBand', { band: CAR_XE90_TO_5[h.param], db: nv });
      return true;
    }
    if (h.action === 'alpSlider') {
      const nv = Math.max(-12, Math.min(12, this._alp3331Sliders[h.param] + step));
      this._alp3331Sliders[h.param] = nv;
      this.onAction?.('eqBand', { band: CAR_ALP_TO_5[h.param], db: nv });
      return true;
    }
    if (h.action === 'esSlider') {
      this.esSelectedBand = h.param;
      const nv = Math.max(-12, Math.min(12, this._es14Gains[h.param] + step));
      this._es14Gains[h.param] = nv;
      this.onAction?.('eqBand', { band: CAR_ES_TO_5[h.param], db: nv });
      return true;
    }
    if (h.action === 'p99Slider') {
      const nv = Math.max(-12, Math.min(12, this._p99Gains[h.param] + step));
      this._p99Gains[h.param] = nv;
      this.onAction?.('eqBand', { band: CAR_HOIST_P99_TO_5[h.param], db: nv });
      return true;
    }
    return false;
  }

  /* ---------------- Cached Automotive Material Patterns ---------------- */
  _ensureMaterials(ctx) {
    if (this._patterns) return this._patterns;
    const makeDash = () => {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const g = c.getContext('2d');
      const img = g.createImageData(128, 128);
      const d = img.data;
      let s = 424242;
      const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return (s & 0xffff) / 65535; };
      for (let y = 0; y < 128; y++) {
        for (let x = 0; x < 128; x++) {
          const pebble = Math.sin(x * 0.45 + Math.cos(y * 0.35) * 1.4) * Math.cos(y * 0.48) * 3.5;
          const n = (rnd() - 0.5) * 7.5 + pebble;
          const idx = (y * 128 + x) * 4;
          d[idx] = Math.max(12, Math.min(54, (27 + n) | 0));
          d[idx + 1] = Math.max(13, Math.min(56, (29 + n) | 0));
          d[idx + 2] = Math.max(16, Math.min(62, (34 + n * 1.05) | 0));
          d[idx + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
      return ctx.createPattern(c, 'repeat');
    };

    const makeBrushed = (r0, g0, b0, amp, lineA) => {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 64;
      const g = c.getContext('2d');
      const img = g.createImageData(256, 64);
      const d = img.data;
      let s = 918273;
      const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return (s & 0xffff) / 65535; };
      for (let y = 0; y < 64; y++) {
        const rb = (rnd() - 0.5) * amp;
        let st = 0;
        for (let x = 0; x < 256; x++) {
          st = st * 0.9 + (rnd() - 0.5) * amp;
          const v = rb + st;
          const idx = (y * 256 + x) * 4;
          d[idx] = Math.max(0, Math.min(255, (r0 + v) | 0));
          d[idx + 1] = Math.max(0, Math.min(255, (g0 + v) | 0));
          d[idx + 2] = Math.max(0, Math.min(255, (b0 + v * 1.05) | 0));
          d[idx + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
      let sb = ((lineA * 100000) | 0) ^ 0x6d2b79f5;
      const rngB = () => { sb = (Math.imul(sb, 1664525) + 1013904223) >>> 0; return sb / 4294967296; };
      for (let i = 0; i < 64; i++) {
        const yy = rngB() * 64;
        const xx = rngB() * 256;
        const len = 30 + rngB() * 140;
        const a = lineA * (0.25 + rngB() * 0.75);
        g.fillStyle = i % 3 === 0 ? `rgba(0,0,0,${(a * 0.46).toFixed(4)})` : `rgba(255,255,255,${a.toFixed(4)})`;
        g.fillRect(xx, yy, len, 0.4 + rngB() * 0.45);
        if (xx + len > 256) g.fillRect(xx - 256, yy, len, 0.4 + rngB() * 0.45);
      }
      g.strokeStyle = `rgba(255,255,255,${(lineA * 0.26).toFixed(4)})`;
      g.lineWidth = 0.5;
      g.beginPath(); g.moveTo(42, 18); g.lineTo(74, 24); g.moveTo(182, 46); g.lineTo(208, 41); g.stroke();
      return ctx.createPattern(c, 'repeat');
    };

    const makeTan = () => {
      const c = document.createElement('canvas');
      c.width = 64; c.height = 64;
      const g = c.getContext('2d');
      const img = g.createImageData(64, 64);
      const d = img.data;
      let s = 777111;
      const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return (s & 0xffff) / 65535; };
      for (let y = 0; y < 64; y++) {
        for (let x = 0; x < 64; x++) {
          const grain = (rnd() - 0.5) * 8 + Math.sin(x * 0.35 + y * 0.25) * 3;
          const idx = (y * 64 + x) * 4;
          d[idx] = Math.max(120, Math.min(230, (194 + grain) | 0));
          d[idx + 1] = Math.max(100, Math.min(210, (169 + grain) | 0));
          d[idx + 2] = Math.max(80, Math.min(180, (134 + grain) | 0));
          d[idx + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
      return ctx.createPattern(c, 'repeat');
    };

    this._patterns = {
      dash: makeDash(),
      gunmetal: makeBrushed(44, 48, 56, 8, 0.025),
      silver: makeBrushed(186, 193, 204, 8, 0.045),
      black: makeBrushed(18, 20, 26, 5.5, 0.015),
      tan: makeTan(),
    };
    return this._patterns;
  }

  _lgrad(ctx, key, x0, y0, x1, y1, stops) {
    let g = this._grads.get(key);
    if (!g) {
      if (this._grads.size > 200) this._grads.clear();
      g = ctx.createLinearGradient(x0, y0, x1, y1);
      for (let i = 0; i < stops.length; i += 2) g.addColorStop(stops[i], stops[i + 1]);
      this._grads.set(key, g);
    }
    return g;
  }

  _rgrad(ctx, key, x0, y0, r0, x1, y1, r1, stops) {
    let g = this._grads.get(key);
    if (!g) {
      if (this._grads.size > 200) this._grads.clear();
      g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
      for (let i = 0; i < stops.length; i += 2) g.addColorStop(stops[i], stops[i + 1]);
      this._grads.set(key, g);
    }
    return g;
  }

  _cgrad(ctx, key, cx, cy, startAng, stops) {
    if (typeof ctx.createConicGradient !== 'function') return null;
    let g = this._grads.get(key);
    if (!g) {
      if (this._grads.size > 200) this._grads.clear();
      g = ctx.createConicGradient(startAng, cx, cy);
      for (let i = 0; i < stops.length; i += 2) g.addColorStop(stops[i], stops[i + 1]);
      this._grads.set(key, g);
    }
    return g;
  }

  /* ---------------- Audio Spectrum Sampling & Strict Monotonic Silence Decay ---------------- */
  _getBinLut(freqs, nBins, sr) {
    const key = `${freqs.length}:${nBins}:${sr}`;
    let lut = this._binLutCache.get(key);
    if (!lut) {
      const nyq = (sr || 48000) * 0.5;
      lut = new Uint16Array(freqs.length);
      for (let i = 0; i < freqs.length; i++) {
        lut[i] = Math.min(nBins - 1, Math.max(1, Math.round((freqs[i] / nyq) * nBins)));
      }
      this._binLutCache.set(key, lut);
    }
    return lut;
  }

  _updateSpectrumBands(data, freqs, barBuf, pkBuf, outCount = freqs.length) {
    const rawRms = data?.rmsLin;
    const safeRms = Number.isFinite(rawRms) && rawRms > 0 ? rawRms : 0;
    const silent = !data || safeRms <= 0.00012;
    const spec = data?.specSmooth;
    const fArr = data?.freqMain;
    const nBins = spec ? spec.length : (fArr ? fArr.length : 1024);
    const rawSr = data?.sampleRate;
    const sr = Number.isFinite(rawSr) && rawSr > 0 ? rawSr : 48000;
    const lut = this._getBinLut(freqs, Math.max(2, nBins), sr);

    const attA = 1 - Math.exp(-this._dt * 70);
    const relA = 1 - Math.exp(-this._dt * 34);
    const pkFall = 1.12 * this._dt;
    const inv255 = 1 / 255;

    for (let i = 0; i < outCount; i++) {
      let target = 0;
      if (!silent) {
        const fi = freqs.length === outCount ? i : (i >> 1);
        const b = lut[fi];
        let peak = 0;
        const lo = Math.max(1, b - 1), hi = Math.min(nBins - 1, b + 1);
        for (let k = lo; k <= hi; k++) {
          const raw = spec ? spec[k] : (fArr ? fArr[k] * inv255 : 0);
          const v = Number.isFinite(raw) ? (raw < 0 ? 0 : raw > 1 ? 1 : raw) : 0;
          if (v > peak) peak = v;
        }
        // Subtle stereo L/R offset for dual-column displays when outCount == 2 * freqs.length
        const ch = (freqs.length !== outCount) ? ((i & 1) === 0 ? data.freqL : data.freqR) : null;
        if (ch && ch.length > b) {
          const rawCh = ch[b] * inv255;
          const vCh = Number.isFinite(rawCh) ? (rawCh < 0 ? 0 : rawCh > 1 ? 1 : rawCh) : 0;
          peak = peak * 0.45 + vCh * 0.55;
        }
        const scaled = Math.max(0, Math.min(1, peak * (1.24 + (fi / Math.max(1, freqs.length - 1)) * 0.72)));
        target = Math.pow(scaled, 0.70);
      }
      const prevRaw = barBuf[i];
      const prev = Number.isFinite(prevRaw) ? (prevRaw < 0 ? 0 : prevRaw > 1 ? 1 : prevRaw) : 0;
      let val = silent
        ? prev * Math.exp(-this._dt * 28)
        : prev + (target - prev) * (target > prev ? attA : relA);
      if (!Number.isFinite(val) || val < 0.0015) val = 0;
      else if (val > 1) val = 1;
      barBuf[i] = val;

      const pkRaw = pkBuf[i];
      const pkPrev = Number.isFinite(pkRaw) ? (pkRaw < 0 ? 0 : pkRaw > 1 ? 1 : pkRaw) : 0;
      let pk = silent
        ? Math.max(val, pkPrev * Math.exp(-this._dt * 26))
        : Math.max(val, pkPrev - pkFall);
      if (!Number.isFinite(pk) || pk < 0.0015) pk = 0;
      else if (pk > 1) pk = 1;
      pkBuf[i] = pk;
    }
  }

  /* ---------------- Night Dashboard Stage Backdrop (Ultrawide Ambient Orbs + Localized DIN Shadow) ---------------- */
  _beginCarStage(ctx, w, h, refW = 1100, refH = 350, style = 'dash') {
    const mats = this._ensureMaterials(ctx);
    const availW = Math.max(240, w - 34);
    const availH = Math.max(140, h - 28);
    const scale = Math.min(availW / refW, availH / refH, 1.56);
    const ox = Math.round((w - refW * scale) * 0.5);
    const oy = Math.round((h - refH * scale) * 0.5);

    if (ambientBackdrop.enabled) {
      ambientBackdrop.render(ctx, w, h, this._energy || 0, this._dt);

      // Localized soft automotive console seam & drop shadow directly under DIN sleeve
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
      ctx.beginPath();
      ctx.roundRect(ox - 12 * scale, oy + 8 * scale, (refW + 24) * scale, (refH + 14) * scale, 14 * scale);
      ctx.fill();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
      ctx.beginPath();
      ctx.roundRect(ox - 6 * scale, oy + 3 * scale, (refW + 12) * scale, (refH + 6) * scale, 10 * scale);
      ctx.fill();
      ctx.restore();
    } else {
      const bdKey = `${w | 0}x${h | 0}:${refW}x${refH}:${style}`;
      if (this._stageBdKey !== bdKey || !this._stageBdCanvas) {
        const dpr = Math.max(1, Math.min(3, ctx.getTransform ? ctx.getTransform().a : 1));
        const c = this._stageBdCanvas || document.createElement('canvas');
        c.width = Math.max(1, Math.round(w * dpr));
        c.height = Math.max(1, Math.round(h * dpr));
        const g = c.getContext('2d');
        g.setTransform(dpr, 0, 0, dpr, 0, 0);

        const bg = g.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#0a0d12');
        bg.addColorStop(0.5, '#07090d');
        bg.addColorStop(1, '#030406');
        g.fillStyle = bg;
        g.fillRect(0, 0, w, h);

        g.save();
        g.globalAlpha = style === 'jdm' ? 0.52 : 0.36;
        g.fillStyle = mats.dash;
        g.fillRect(0, 0, w, h);
        g.restore();

        const spot = g.createRadialGradient(w * 0.5, h * 0.14, 18, w * 0.5, h * 0.38, Math.max(w, h) * 0.65);
        spot.addColorStop(0, style === 'es' ? 'rgba(185, 224, 245, 0.14)' : 'rgba(255, 208, 160, 0.10)');
        spot.addColorStop(0.55, 'rgba(60, 88, 120, 0.04)');
        spot.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = spot;
        g.fillRect(0, 0, w, h);

        g.fillStyle = 'rgba(255,255,255,0.03)';
        g.fillRect(0, oy - 14 * scale, w, 1.2);
        g.fillRect(0, oy + (refH + 14) * scale, w, 1.2);

        g.save();
        g.shadowColor = 'rgba(0, 0, 0, 0.90)';
        g.shadowBlur = 38 * scale;
        g.shadowOffsetX = 0;
        g.shadowOffsetY = 16 * scale;
        g.fillStyle = '#040507';
        g.beginPath();
        g.roundRect(ox - 6 * scale, oy - 2 * scale, (refW + 12) * scale, (refH + 6) * scale, 10 * scale);
        g.fill();
        g.restore();

        const vig = g.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.25, w * 0.5, h * 0.5, Math.max(w, h) * 0.8);
        vig.addColorStop(0, 'rgba(0,0,0,0)');
        vig.addColorStop(1, 'rgba(0,0,0,0.72)');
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

  _endCarStage(ctx) {
    ctx.restore();
  }

  _drawCarStageBackdrop(g, w, h, refW, refH, { scale, ox, oy }, style = 'dash', ambOn = false) {
    const mats = this._ensureMaterials(g);
    if (ambOn) {
      g.save();
      g.fillStyle = 'rgba(0, 0, 0, 0.36)';
      g.beginPath();
      g.roundRect(ox - 12 * scale, oy + 8 * scale, (refW + 24) * scale, (refH + 14) * scale, 14 * scale);
      g.fill();
      g.fillStyle = 'rgba(0, 0, 0, 0.52)';
      g.beginPath();
      g.roundRect(ox - 6 * scale, oy + 3 * scale, (refW + 12) * scale, (refH + 6) * scale, 10 * scale);
      g.fill();
      g.restore();
      return;
    }
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0a0d12');
    bg.addColorStop(0.5, '#07090d');
    bg.addColorStop(1, '#030406');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);

    g.save();
    g.globalAlpha = style === 'jdm' ? 0.52 : 0.36;
    g.fillStyle = mats.dash;
    g.fillRect(0, 0, w, h);
    g.restore();

    const spot = g.createRadialGradient(w * 0.5, h * 0.14, 18, w * 0.5, h * 0.38, Math.max(w, h) * 0.65);
    spot.addColorStop(0, style === 'es' ? 'rgba(185, 224, 245, 0.14)' : 'rgba(255, 208, 160, 0.10)');
    spot.addColorStop(0.55, 'rgba(60, 88, 120, 0.04)');
    spot.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = spot;
    g.fillRect(0, 0, w, h);

    g.fillStyle = 'rgba(255,255,255,0.03)';
    g.fillRect(0, oy - 14 * scale, w, 1.2);
    g.fillRect(0, oy + (refH + 14) * scale, w, 1.2);

    g.save();
    g.shadowColor = 'rgba(0, 0, 0, 0.90)';
    g.shadowBlur = 38 * scale;
    g.shadowOffsetX = 0;
    g.shadowOffsetY = 16 * scale;
    g.fillStyle = '#040507';
    g.beginPath();
    g.roundRect(ox - 6 * scale, oy - 2 * scale, (refW + 12) * scale, (refH + 6) * scale, 10 * scale);
    g.fill();
    g.restore();

    const vig = g.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.25, w * 0.5, h * 0.5, Math.max(w, h) * 0.8);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.72)');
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

  _renderWithCarPlate(ctx, w, h, presetId, refW, refH, style, variantKey, drawStaticFn, drawDynamicFn) {
    if (!this._plateIds.has(presetId)) this._plateIds.add(presetId);
    const ambOn = !!ambientBackdrop.enabled;
    if (ambOn) {
      ambientBackdrop.render(ctx, w, h, this._energy || 0, this._dt);
    } else if (typeof ambientBackdrop._advanceState === 'function') {
      ambientBackdrop._advanceState(this._energy || 0, this._dt);
    }
    const dpr = this._resolveDpr(ctx, w, h);
    const acHex = this.accentColor?.hex || '';
    const fullKey = `${ambOn ? ambientVariantKey(ambientBackdrop) : 'amb0'}|dim:${this.dimmerIdx}|ac:${acHex}|${variantKey}`;
    const startHits = this.hitCount;

    const computeStage = () => {
      const availW = Math.max(240, w - 34);
      const availH = Math.max(140, h - 28);
      const scale = Math.min(availW / refW, availH / refH, 1.56);
      const ox = Math.round((w - refW * scale) * 0.5);
      const oy = Math.round((h - refH * scale) * 0.5);
      return { scale, ox, oy };
    };

    const entry = deckPlateCache.getOrRender({ presetId, w, h, dpr, variantKey: fullKey }, (pctx) => {
      const stage = computeStage();
      this._scale = stage.scale;
      this._offX = stage.ox;
      this._offY = stage.oy;
      this._drawCarStageBackdrop(pctx, w, h, refW, refH, stage, style, ambOn);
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
      this._drawCarStageBackdrop(ctx, w, h, refW, refH, stage, style, ambOn);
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
    if (this.hoverIdx >= 0 && this.hoverIdx < this.hitCount) {
      const hh = this.hits[this.hoverIdx];
      ctx.strokeStyle = 'rgba(255, 224, 150, 0.56)';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(hh.x, hh.y, hh.w, hh.h, 3);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------------- DIN Sleeve, Beveled Faceplate & Curved Acrylic Lens ---------------- */
  _drawDinBezel(ctx, x, y, w, h, finish = 'dash', rad = 8) {
    const mats = this._ensureMaterials(ctx);
    // Outer molded DIN mounting sleeve trim collar
    ctx.fillStyle = '#06070a';
    ctx.beginPath();
    ctx.roundRect(x - 10, y - 8, w + 20, h + 16, rad + 4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Inner molded ABS or brushed chassis face
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, rad);
    ctx.clip();

    ctx.fillStyle = finish === 'gunmetal' ? mats.gunmetal
      : finish === 'silver' ? mats.silver
      : finish === 'piano' ? mats.black
      : mats.dash;
    ctx.fillRect(x, y, w, h);

    const shade = this._lgrad(ctx, `dinshd:${finish}:${y}:${h}`, x, y, x, y + h, finish === 'piano'
      ? [0, 'rgba(255,255,255,0.12)', 0.14, 'rgba(255,255,255,0.02)', 0.55, 'rgba(0,0,0,0.22)', 1, 'rgba(0,0,0,0.58)']
      : [0, 'rgba(255,255,255,0.09)', 0.18, 'rgba(255,255,255,0.015)', 0.80, 'rgba(0,0,0,0.22)', 1, 'rgba(0,0,0,0.52)']);
    ctx.fillStyle = shade;
    ctx.fillRect(x, y, w, h);

    // Top 45-degree diamond specular highlight + bottom lip
    ctx.fillStyle = finish === 'piano' ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.16)';
    ctx.fillRect(x + 2, y, w - 4, 1.4);
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(x + 2, y + h - 2, w - 4, 2);
    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, rad);
    ctx.stroke();
  }

  _getHexMeshPattern(ctx) {
    if (this._hexMeshPattern && this._hexMeshCtx === ctx) return this._hexMeshPattern;
    this._hexMeshCtx = ctx;
    try {
      if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
        const c = document.createElement('canvas');
        c.width = 12; c.height = 10;
        const g = c.getContext('2d');
        if (g) {
          g.strokeStyle = 'rgba(205, 225, 240, 0.085)';
          g.lineWidth = 0.7;
          g.beginPath();
          // Repeating hexagonal VFD anode micro-grid cell
          g.moveTo(0, 5); g.lineTo(2, 1.5); g.lineTo(6, 1.5); g.lineTo(8, 5);
          g.lineTo(6, 8.5); g.lineTo(2, 8.5); g.lineTo(0, 5);
          g.moveTo(8, 5); g.lineTo(12, 5);
          g.stroke();
          this._hexMeshPattern = ctx.createPattern(c, 'repeat');
          return this._hexMeshPattern;
        }
      }
    } catch { /* headless fallback */ }
    this._hexMeshPattern = null;
    return null;
  }

  _beginCarLens(ctx, vx, vy, vw, vh, bgCol = '#040608', rad = 6) {
    const x = Math.round(vx), y = Math.round(vy), w = Math.round(vw), h = Math.round(vh);
    // Deep molded bevel lip around the smoked acrylic display lens
    ctx.fillStyle = '#040507';
    ctx.beginPath();
    ctx.roundRect(x - 4, y - 4, w + 8, h + 8, rad + 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, rad);
    ctx.clip();

    ctx.fillStyle = bgCol;
    ctx.fillRect(x, y, w, h);

    // 4-sided recessed smoked-acrylic inner bevel shadows
    ctx.fillStyle = this._lgrad(ctx, `clensshd:${y}`, x, y, x, y + 16, [
      0, 'rgba(0,0,0,0.82)', 1, 'rgba(0,0,0,0)',
    ]);
    ctx.fillRect(x, y, w, 16);
    ctx.fillStyle = this._lgrad(ctx, `clensshdL:${x}`, x, y, x + 10, y, [
      0, 'rgba(0,0,0,0.52)', 1, 'rgba(0,0,0,0)',
    ]);
    ctx.fillRect(x, y, 10, h);
    ctx.fillStyle = this._lgrad(ctx, `clensshdR:${x}:${w}`, x + w, y, x + w - 10, y, [
      0, 'rgba(0,0,0,0.52)', 1, 'rgba(0,0,0,0)',
    ]);
    ctx.fillRect(x + w - 10, y, 10, h);

    // Cached Sony VFD hexagonal anode micro-mesh overlay across recessed glass cavity
    const hexPat = this._getHexMeshPattern(ctx);
    if (hexPat) {
      ctx.fillStyle = hexPat;
      ctx.fillRect(x, y, w, h);
    }

    // Faint glowing horizontal warm-orange tungsten cathode filament strands & anode end-posts
    for (let fy = y + 13; fy < y + h - 8; fy += 16) {
      ctx.fillStyle = 'rgba(255, 118, 56, 0.068)';
      ctx.fillRect(x + 4, fy, w - 8, 0.9);
      ctx.fillStyle = 'rgba(255, 148, 72, 0.22)';
      ctx.fillRect(x + 3, fy - 0.6, 5, 2.0);
      ctx.fillRect(x + w - 8, fy - 0.6, 5, 2.0);
    }
  }

  _finishCarLens(ctx, vx, vy, vw, vh, rad = 6, glareAlpha = 0.065) {
    const x = Math.round(vx), y = Math.round(vy), w = Math.round(vw), h = Math.round(vh);
    if (this.dimmerIdx > 0) {
      ctx.fillStyle = this.dimmerIdx === 1 ? 'rgba(0,0,0,0.22)' : 'rgba(0,0,0,0.46)';
      ctx.fillRect(x, y, w, h);
    }

    // Soft optical acrylic windshield reflection sheen + settled dashboard dust/micro-scuffs
    ctx.fillStyle = this._lgrad(ctx, `clensglr2:${x}:${y}:${w}`, x, y, x + w * 0.56, y + h * 0.85, [
      0, `rgba(255,255,255,${(glareAlpha * 0.78).toFixed(4)})`,
      0.32, `rgba(255,255,255,${(glareAlpha * 0.24).toFixed(4)})`,
      0.66, `rgba(255,255,255,${(glareAlpha * 0.06).toFixed(4)})`,
      1, 'rgba(255,255,255,0)',
    ]);
    ctx.fillRect(x, y, w, h);
    const dust = getSurfacePattern(ctx, 'glass-dust');
    if (dust) {
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = dust;
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, rad);
    ctx.stroke();
  }

  /* ---------------- Era Optical Display Primitives (5x7 Dot-Matrix & 7-Segment) ---------------- */
  _drawDotText(ctx, str, x, y, px = 2.6, gap = 0.8, col = '#ffffff', glowCol = null, ghostCol = 'rgba(255,255,255,0.04)') {
    const step = px + gap;
    const charW = step * 5 + px * 0.9;
    const upper = String(str).toUpperCase();
    for (let ci = 0; ci < upper.length; ci++) {
      const ch = upper[ci];
      const rows = CAR_DOT_FONT[ch] || CAR_DOT_FONT[' '];
      const cx0 = x + ci * charW;
      if (ghostCol) {
        ctx.fillStyle = ghostCol;
        for (let r = 0; r < 7; r++) {
          for (let c = 0; c < 5; c++) {
            ctx.fillRect(cx0 + c * step, y + r * step, px, px);
          }
        }
      }
      if (glowCol) {
        ctx.fillStyle = glowCol;
        for (let r = 0; r < 7; r++) {
          const bits = rows[r];
          for (let c = 0; c < 5; c++) {
            if ((bits >> (4 - c)) & 1) {
              ctx.fillRect(cx0 + c * step - 0.8, y + r * step - 0.8, px + 1.6, px + 1.6);
            }
          }
        }
      }
      ctx.fillStyle = col;
      for (let r = 0; r < 7; r++) {
        const bits = rows[r];
        for (let c = 0; c < 5; c++) {
          if ((bits >> (4 - c)) & 1) {
            ctx.fillRect(cx0 + c * step, y + r * step, px, px);
          }
        }
      }
    }
  }

  _draw7Seg(ctx, ch, x, y, w, h, col = '#fef08a', ghost = 'rgba(255,255,255,0.05)', glowCol = null, skew = -0.11) {
    const mask = CAR_SEG7[String(ch).toUpperCase()] ?? 0;
    const t = Math.max(2.2, Math.min(w, h) * 0.19);
    const ht = h * 0.5;
    const drawSeg = (on, idx) => {
      ctx.fillStyle = on ? col : ghost;
      if (idx === 0) ctx.fillRect(t * 0.6, 0, w - t * 1.2, t);
      else if (idx === 1) ctx.fillRect(w - t, t * 0.6, t, ht - t * 0.9);
      else if (idx === 2) ctx.fillRect(w - t, ht + t * 0.3, t, ht - t * 0.9);
      else if (idx === 3) ctx.fillRect(t * 0.6, h - t, w - t * 1.2, t);
      else if (idx === 4) ctx.fillRect(0, ht + t * 0.3, t, ht - t * 0.9);
      else if (idx === 5) ctx.fillRect(0, t * 0.6, t, ht - t * 0.9);
      else if (idx === 6) ctx.fillRect(t * 0.7, ht - t * 0.5, w - t * 1.4, t);
    };
    ctx.save();
    ctx.translate(x, y);
    if (skew !== 0) ctx.transform(1, 0, skew, 1, 0, 0);
    if (glowCol) {
      for (let s = 0; s < 7; s++) {
        if ((mask >> s) & 1) {
          ctx.fillStyle = glowCol;
          if (s === 0) ctx.fillRect(t * 0.2, -1.5, w - t * 0.4, t + 3);
          else if (s === 1) ctx.fillRect(w - t - 1.5, t * 0.4, t + 3, ht - t * 0.5);
          else if (s === 2) ctx.fillRect(w - t - 1.5, ht, t + 3, ht - t * 0.5);
          else if (s === 3) ctx.fillRect(t * 0.2, h - t - 1.5, w - t * 0.4, t + 3);
          else if (s === 4) ctx.fillRect(-1.5, ht, t + 3, ht - t * 0.5);
          else if (s === 5) ctx.fillRect(-1.5, t * 0.4, t + 3, ht - t * 0.5);
          else if (s === 6) ctx.fillRect(t * 0.3, ht - t * 0.5 - 1.5, w - t * 0.6, t + 3);
        }
      }
    }
    for (let s = 0; s < 7; s++) drawSeg(((mask >> s) & 1) !== 0, s);
    ctx.restore();
  }

  /* ---------------- Backlit Automotive Tactile Keys, Sliders & Rotary Encoders ---------------- */
  _drawCarBtn(ctx, x, y, w, h, label, opts = {}) {
    const ix = Math.round(x), iy = Math.round(y), iw = Math.round(w), ih = Math.round(h);
    const hitIdx = opts.action ? this._addHit(ix - 2, iy - 2, iw + 4, ih + 4, opts.action, opts.param, 0, 0, opts.label || label || '') : -1;
    const hovered = hitIdx >= 0 && this.hoverIdx === hitIdx;
    const rad = opts.rad ?? 3;

    // Deep molded button recess well
    ctx.fillStyle = '#050608';
    ctx.beginPath();
    ctx.roundRect(ix - 1.5, iy - 1.5, iw + 3, ih + 3, rad + 1);
    ctx.fill();

    // Soft-touch satin rubberized ABS keycap gradient
    ctx.fillStyle = this._lgrad(ctx, `cbtn:${opts.greenBtn ? 'grn' : hovered ? 'h' : 'n'}:${iy}:${ih}`, ix, iy, ix, iy + ih, opts.greenBtn
      ? (hovered ? [0, '#b9fad0', 0.45, '#68e39b', 1, '#31a862'] : [0, '#96f2ba', 0.5, '#58d489', 1, '#269454'])
      : (hovered ? [0, '#3e4452', 0.45, '#2b303a', 1, '#1a1d24'] : [0, '#2e323c', 0.45, '#20232b', 1, '#12141a']));
    ctx.beginPath();
    ctx.roundRect(ix, iy, iw, ih, rad);
    ctx.fill();

    // Edge bevel highlight & bottom lip shadow
    ctx.fillStyle = opts.greenBtn ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.18)';
    ctx.fillRect(ix + 1, iy, iw - 2, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(ix + 1, iy + ih - 1, iw - 2, 1);

    if (opts.litBar) {
      ctx.fillStyle = opts.litBar;
      ctx.fillRect(ix + 4, iy + ih - 4.5, iw - 8, 2);
    }

    if (label) {
      const txtCol = opts.greenBtn ? '#09301a' : (opts.textCol || '#f5a96b');
      if (opts.glowText) {
        ctx.fillStyle = opts.glowText;
        ctx.fillRect(ix + 3, iy + 3, iw - 6, ih - 6);
      }
      ctx.font = `700 ${opts.fontSize || 8.5}px ${CAR_FONT_UI}`;
      ctx.fillStyle = txtCol;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, ix + iw * 0.5, iy + ih * 0.5 + 0.5, iw - 6);
      ctx.textBaseline = 'alphabetic';
    }
  }

  _drawCarSlider(ctx, x, y, w, h, valNorm, opts = {}) {
    const ix = Math.round(x), iy = Math.round(y), iw = Math.round(w), ih = Math.round(h);
    const padY = 12;
    const tTop = iy + padY, tBot = iy + ih - padY;
    const tH = tBot - tTop;
    const cx = Math.round(ix + iw * 0.5);

    const hitIdx = opts.action ? this._addHit(ix - 2, iy, iw + 4, ih, opts.action, opts.param, tTop, tBot) : -1;
    const hovered = hitIdx >= 0 && (this.hoverIdx === hitIdx || this.dragHitIdx === hitIdx);

    // Silkscreened lateral scale ticks
    if (opts.ticks !== false) {
      ctx.fillStyle = 'rgba(220,228,240,0.34)';
      for (let t = 0; t <= 8; t++) {
        const ty = Math.round(tTop + (t / 8) * tH);
        const tw = t === 4 ? 7 : (t % 2 === 0 ? 4.5 : 2.5);
        ctx.fillRect(cx - tw - 4.5, ty, tw, t === 4 ? 1.4 : 0.9);
        ctx.fillRect(cx + 4.5, ty, tw, t === 4 ? 1.4 : 0.9);
      }
    }

    // Recessed dust-shielded felt track channel
    ctx.fillStyle = '#030406';
    ctx.fillRect(cx - 3.5, tTop - 2, 7, tH + 4);
    ctx.strokeStyle = hovered ? 'rgba(255,190,110,0.45)' : 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(cx - 3.5, tTop - 2, 7, tH + 4);

    // Optional live translucent RTA aura inside the mechanical slider slot
    if (opts.slotGlow > 0.01) {
      const gh = Math.min(tH, opts.slotGlow * tH);
      ctx.fillStyle = opts.slotGlowCol || 'rgba(255, 118, 28, 0.34)';
      ctx.fillRect(cx - 2.5, tBot - gh, 5, gh);
    }

    // Molded concave black slider cap with fiercely glowing internal LED bar
    const cy = Math.round(tBot - Math.max(0, Math.min(1, valNorm)) * tH);
    const kw = Math.min(20, iw - 2);
    const kh = 16;
    const kx = Math.round(cx - kw * 0.5);

    ctx.fillStyle = 'rgba(0,0,0,0.68)';
    ctx.fillRect(kx - 1, cy - 6, kw + 2, kh + 3);

    ctx.fillStyle = this._lgrad(ctx, `cslid:${cy}:${hovered ? 1 : 0}`, kx, cy - 8, kx, cy + 8, [
      0, '#3a404d', 0.22, '#22262f', 0.52, '#0d0f14', 0.82, '#252a35', 1, '#12151c',
    ]);
    ctx.beginPath();
    ctx.roundRect(kx, cy - 8, kw, kh, 2);
    ctx.fill();
    ctx.strokeStyle = hovered ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(kx + 0.5, cy - 7.5, kw - 1, kh - 1);

    // Hot glowing internal LED light-pipe
    const ledCol = opts.ledCol || '#ff7315';
    const glowCol = opts.ledGlow || 'rgba(255, 115, 21, 0.42)';
    ctx.fillStyle = glowCol;
    ctx.fillRect(kx + 1, cy - 3.5, kw - 2, 7);
    ctx.fillStyle = ledCol;
    ctx.fillRect(kx + 2.5, cy - 1.5, kw - 5, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.fillRect(kx + 4, cy - 0.7, kw - 8, 1.3);
  }

  _drawCarKnob(ctx, cx, cy, r, normVal = 0.5, opts = {}) {
    const ix = Math.round(cx), iy = Math.round(cy), ir = Math.round(r);
    const hitIdx = opts.action ? this._addHit(ix - ir - 6, iy - ir - 6, (ir + 6) * 2, (ir + 6) * 2, opts.action, opts.param, iy - ir * 2, iy + ir * 2) : -1;
    const hovered = hitIdx >= 0 && (this.hoverIdx === hitIdx || this.dragHitIdx === hitIdx);

    // Optional glowing halo ring
    if (opts.haloCol) {
      ctx.fillStyle = opts.haloGlow || 'rgba(72, 240, 148, 0.25)';
      ctx.beginPath(); ctx.arc(ix, iy, ir + 7.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = opts.haloCol;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(ix, iy, ir + 4.5, opts.haloStart ?? -Math.PI * 0.85, opts.haloEnd ?? Math.PI * 0.85);
      ctx.stroke();
    }

    // Cast shadow + recessed collar
    ctx.fillStyle = 'rgba(0,0,0,0.68)';
    ctx.beginPath(); ctx.arc(ix + 2, iy + 3.5, ir + 2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#050608';
    ctx.beginPath(); ctx.arc(ix, iy, ir + 1.5, 0, Math.PI * 2); ctx.fill();

    // Knurled rubberized/machined outer rim with directional serrations
    ctx.fillStyle = '#14171e';
    ctx.beginPath(); ctx.arc(ix, iy, ir, 0, Math.PI * 2); ctx.fill();
    const teeth = Math.max(20, Math.round(ir * 1.15));
    const knIn = ir - 3.0, knOut = ir - 0.3;
    ctx.lineWidth = 1.0;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.beginPath();
    for (let f = 0; f < teeth; f++) {
      const fa = (f / teeth) * Math.PI * 2;
      if (Math.cos(fa + 0.8) >= 0) {
        ctx.moveTo(ix + Math.cos(fa) * knIn, iy + Math.sin(fa) * knIn);
        ctx.lineTo(ix + Math.cos(fa) * knOut, iy + Math.sin(fa) * knOut);
      }
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.48)';
    ctx.beginPath();
    for (let f = 0; f < teeth; f++) {
      const fa = (f / teeth) * Math.PI * 2;
      if (Math.cos(fa + 0.8) < 0) {
        ctx.moveTo(ix + Math.cos(fa) * knIn, iy + Math.sin(fa) * knIn);
        ctx.lineTo(ix + Math.cos(fa) * knOut, iy + Math.sin(fa) * knOut);
      }
    }
    ctx.stroke();

    const conic = this._cgrad(ctx, `cknob:${ix}:${iy}`, ix, iy, -0.7, [
      0, '#2a2f3a', 0.2, '#434a59', 0.4, '#151820', 0.6, '#272c36', 0.8, '#3d4352', 1, '#2a2f3a',
    ]);
    ctx.fillStyle = conic || '#252933';
    ctx.beginPath(); ctx.arc(ix, iy, Math.max(4, ir - 3.0), 0, Math.PI * 2); ctx.fill();

    // 45° chamfered specular ring
    ctx.strokeStyle = hovered ? '#4cf2ff' : 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.25;
    ctx.beginPath(); ctx.arc(ix, iy, Math.max(4, ir - 3.0), 0, Math.PI * 2); ctx.stroke();

    // Pointer index notch
    const safeNorm = Number.isFinite(normVal) ? Math.max(0, Math.min(1, normVal)) : 0.5;
    const ang = Math.PI * 0.75 + safeNorm * Math.PI * 1.5;
    ctx.strokeStyle = opts.notchCol || '#f8fafc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ix + Math.cos(ang) * (ir * 0.42), iy + Math.sin(ang) * (ir * 0.42));
    ctx.lineTo(ix + Math.cos(ang) * (ir * 0.86), iy + Math.sin(ang) * (ir * 0.86));
    ctx.stroke();
  }

  /* ---------------- Master Router ---------------- */
  render(ctx, w, h, mode, data, eqGains, eqFreqs, eqQs, trackTitle, volume = 0.85, dt = 0.01667, isPlaying = false) {
    const d = data || {};
    const ds = this.dspState;
    this.hitCount = 0;
    this.volume = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : (Number.isFinite(this.volume) ? this.volume : 0.85);
    this._dt = Number.isFinite(dt) && dt > 0.0005 && dt < 0.1 ? dt : 0.01667;
    this._time += this._dt;
    this._isPlaying = !!isPlaying;
    if (this._rawTrackTitle !== trackTitle) {
      this._rawTrackTitle = trackTitle;
      this._trackTitle = (trackTitle || 'SONORA HI-FI AUDIO').toUpperCase();
    }

    const rawSf = d.soundfield ?? ds?.soundfield ?? 'off';
    this._curSoundfield = rawSf === 'plate' ? 'studio' : rawSf;
    this._curMasterBypass = !!(d.masterBypass ?? ds?.masterBypass);
    this._curEqBypass = !!(d.eqBypass ?? ds?.eqBypass);
    this._curDbfb = !!(d.dbfb ?? ds?.dbfb);
    this._curDsee = !!(d.dsee ?? ds?.dsee);

    // Bi-directionally sync 14-band Mobile ES & 10-band P99RS sliders with incoming 5-band eqGains when not dragging
    if (this.dragHitIdx < 0 && Array.isArray(eqGains) && eqGains.length >= 5) {
      for (let i = 0; i < 14; i++) {
        const v = Number(eqGains[CAR_ES_TO_5[i]]);
        if (Number.isFinite(v)) this._es14Gains[i] = Math.max(-12, Math.min(12, v));
      }
      for (let i = 0; i < 10; i++) {
        const v = Number(eqGains[CAR_HOIST_P99_TO_5[i]]);
        if (Number.isFinite(v)) this._p99Gains[i] = Math.max(-12, Math.min(12, v));
      }
    }

    if (this._gradW !== w || this._gradH !== h || this._gradMode !== mode) {
      this._gradW = w;
      this._gradH = h;
      this._gradMode = mode;
      this._grads.clear();
    }

    const safeRms = Number.isFinite(d.rmsLin) && d.rmsLin > 0 ? Math.min(4, d.rmsLin) : 0;
    const safeBass = Number.isFinite(d.bass) ? Math.max(0, Math.min(1, d.bass)) : 0;
    const safeMid = Number.isFinite(d.mid) ? Math.max(0, Math.min(1, d.mid)) : 0;
    const safeHigh = Number.isFinite(d.high) ? Math.max(0, Math.min(1, d.high)) : 0;
    const silent = safeRms <= 0.00012;
    if (silent) {
      const dec = Math.exp(-this._dt * 32);
      this._energy = (Number.isFinite(this._energy) ? this._energy : 0) * dec;
      this._bass = (Number.isFinite(this._bass) ? this._bass : 0) * dec;
      this._mid = (Number.isFinite(this._mid) ? this._mid : 0) * dec;
      this._high = (Number.isFinite(this._high) ? this._high : 0) * dec;
      if (this._energy < 0.0015) this._energy = 0;
      if (this._bass < 0.0015) this._bass = 0;
      if (this._mid < 0.0015) this._mid = 0;
      if (this._high < 0.0015) this._high = 0;
    } else {
      const eTgt = Math.min(1, safeRms * 4.4);
      const a = 1 - Math.exp(-this._dt * 58);
      this._energy = Math.max(0, Math.min(1, (Number.isFinite(this._energy) ? this._energy : 0) + (eTgt - (Number.isFinite(this._energy) ? this._energy : 0)) * a));
      this._bass = Math.max(0, Math.min(1, (Number.isFinite(this._bass) ? this._bass : 0) + (safeBass - (Number.isFinite(this._bass) ? this._bass : 0)) * a));
      this._mid = Math.max(0, Math.min(1, (Number.isFinite(this._mid) ? this._mid : 0) + (safeMid - (Number.isFinite(this._mid) ? this._mid : 0)) * a));
      this._high = Math.max(0, Math.min(1, (Number.isFinite(this._high) ? this._high : 0) + (safeHigh - (Number.isFinite(this._high) ? this._high : 0)) * a));
    }

    switch (mode) {
      case 'car-sony-xe744':     this._drawSonyXE744(ctx, w, h, d); break;
      case 'car-sony-xe8mk2':    this._drawSonyXE8Mk2(ctx, w, h, d); break;
      case 'car-sony-xe90mk2':   this._drawSonyXE90Mk2(ctx, w, h, d); break;
      case 'car-alpine-3331':    this._drawAlpine3331(ctx, w, h, d); break;
      case 'car-alpine-7909':
      case 'car-alpine-7909-jubilee':
        this._drawAlpine7909Jubilee(ctx, w, h, d);
        break;
      case 'car-sony-blackpanel':this._drawSonyBlackPanel(ctx, w, h, d); break;
      case 'car-sony-xplod-m630':this._drawSonyXplodM630(ctx, w, h, d); break;
      case 'car-sony-mobile-es': this._drawSonyMobileES(ctx, w, h, d, eqGains); break;
      case 'car-jdm-tower':      this._drawJdmTower(ctx, w, h, d); break;
      case 'car-nakamichi-cd700':
        this._drawNakamichiCD700(ctx, w, h, d);
        break;
      case 'car-pioneer-p99rs':
        this._drawPioneerP99RS(ctx, w, h, d);
        break;
      default:                   this._drawSonyXE744(ctx, w, h, d); break;
    }
  }

  /* ========================================================================
     1. SONY XE-744 SYNTHESIZED GRAPHIC EQUALIZER (Ref: image_2, image_3, image_4)
     ======================================================================== */
  _drawSonyXE744(ctx, w, h, data) {
    this._updateSpectrumBands(data, CAR_XE744_FREQS, this._spec20, this._peak20, 20);
    const ac = this.accentColor;
    const upperCol = ac ? ac.hex : (this.xe744Ilm === 1 ? '#b8ef42' : this.xe744Ilm === 2 ? '#58f2dc' : '#ffa72b');
    const upperGlow = ac ? ac.rgba28 : (this.xe744Ilm === 1 ? 'rgba(184,239,66,0.22)' : this.xe744Ilm === 2 ? 'rgba(88,242,220,0.24)' : 'rgba(255,167,43,0.25)');
    const lowerCol = this.xe744Ilm === 1 ? '#38bdf8' : this.xe744Ilm === 2 ? '#0284c7' : '#3b82f6';
    const eqEqCol = this.xe744Ilm === 1 ? '#ffffff' : '#fef08a';
    const btnGlowTxt = this.xe744Ilm === 1 ? '#d8e8a8' : '#ffb868';
    const variantKey = `ilm:${this.xe744Ilm}|sub:${this.xe744SubHz}|pre:${this.xe744Preset}|dspl:${this.xe744Dspl}`;

    this._renderWithCarPlate(ctx, w, h, 'car-sony-xe744', 1100, 368, 'dash', variantKey, (pctx, rx, ry, rw, rh) => {
      this._drawDinBezel(pctx, rx, ry, rw, rh, 'dash', 10);
      drawSonyLogo(pctx, rx + 36, ry + 34, 13, { finish: 'chrome' });
      pctx.font = `600 10.5px ${CAR_FONT_UI}`;
      pctx.fillStyle = '#cbd5e1';
      pctx.textAlign = 'right';
      pctx.fillText('SYNTHESIZED GRAPHIC EQUALIZER  XE-744', rx + rw - 118, ry + 30);

      // DSP soundfield hit-pills along top header strip
      const sfPills = [
        ['HALL', 'hall'], ['OPERA', 'opera'], ['CHURCH', 'church'],
        ['JAZZ', 'jazz'], ['STADIUM', 'stadium'], ['STUDIO', 'studio'],
      ];
      const xeSfBtns = [];
      const pillX0 = rx + 132;
      const pillGap = 5;
      const pillW = 60;
      for (let i = 0; i < sfPills.length; i++) {
        const [lbl, modeId] = sfPills[i];
        const px = pillX0 + i * (pillW + pillGap);
        this._drawCarBtn(pctx, px, ry + 14, pillW, 20, lbl, {
          textCol: btnGlowTxt, fontSize: 7.1, action: 'soundfield', param: modeId, rad: 4,
        });
        xeSfBtns.push({ x: px, y: ry + 14, w: pillW, h: 20, modeId });
      }
      // Compact BYPASS toggle right next to Soundfield bank
      this._drawCarBtn(pctx, pillX0 + sfPills.length * (pillW + pillGap), ry + 14, 58, 20, 'BYPASS', {
        textCol: '#ff7a66', fontSize: 6.9, action: 'toggleMasterBypass', param: 0, rad: 4,
      });

      this._drawCarBtn(pctx, rx + 18, ry + 54, 72, 26, 'SUBW', { textCol: btnGlowTxt, action: 'dbfb', rad: 5 });
      this._drawCarBtn(pctx, rx + 18, ry + 96, 72, 26, 'FAD', { textCol: btnGlowTxt, action: 'xe744SubHz', rad: 5 });
      this._drawCarBtn(pctx, rx + 18, ry + 150, 72, 66, '+', { textCol: btnGlowTxt, fontSize: 18, action: 'volUp', rad: 7 });
      this._drawCarBtn(pctx, rx + 18, ry + 220, 72, 66, '-', { textCol: btnGlowTxt, fontSize: 20, action: 'volDown', rad: 7 });
      this._drawCarBtn(pctx, rx + rw - 90, ry + 54, 72, 26, 'DIM', { textCol: btnGlowTxt, action: 'dimmer', rad: 5 });
      this._drawCarBtn(pctx, rx + rw - 90, ry + 96, 72, 26, 'ILM', { textCol: btnGlowTxt, action: 'xe744Ilm', rad: 5 });
      this._drawCarBtn(pctx, rx + rw - 90, ry + 150, 72, 66, 'EQ', { textCol: btnGlowTxt, fontSize: 12, action: 'toggleEqBypass', rad: 7 });
      this._drawCarBtn(pctx, rx + rw - 90, ry + 220, 72, 66, 'DSPL', { textCol: btnGlowTxt, fontSize: 11, action: 'xe744Dspl', rad: 7 });

      const vx = rx + 114, vy = ry + 48, vw = rw - 228, vh = 228;
      this._beginCarLens(pctx, vx, vy, vw, vh, '#06080b', 10);

      const specX = vx + 118, specW = vw - 224, specY = vy + 18, specH = vh - 56;
      pctx.font = `600 9.5px ${CAR_FONT_MONO}`;
      pctx.fillStyle = '#cbd5e1';
      pctx.textAlign = 'center';
      const bandW = specW / 10;
      for (let b = 0; b < 10; b++) {
        pctx.fillText(CAR_XE744_LABELS[b], specX + (b + 0.5) * bandW, vy + vh - 14);
      }
      pctx.textAlign = 'left';
      pctx.fillText('Hz', specX + specW + 8, vy + vh - 14);

      pctx.font = `700 10.5px ${CAR_FONT_UI}`;
      pctx.fillStyle = this.xe744Ilm === 1 ? '#d9f99d' : '#fde047';
      pctx.fillText('SUB W', vx + 16, vy + 32);
      pctx.fillStyle = 'rgba(255,255,255,0.68)';
      pctx.fillText('FADER', vx + 16, vy + 52);
      pctx.fillText('SENS', vx + 16, vy + 72);

      pctx.fillStyle = this.xe744Ilm === 1 ? '#a3e635' : '#fbbf24';
      pctx.beginPath(); pctx.roundRect(vx + 15, vy + 82, 48, 22, 3); pctx.fill();
      this._addHit(vx + 15, vy + 82, 48, 22, 'xe744SubHz', 0, 0, 0, 'SUB HZ');
      pctx.fillStyle = '#071206';
      pctx.font = `800 11px ${CAR_FONT_MONO}`;
      pctx.textAlign = 'center';
      pctx.fillText(`${this.xe744SubHz}Hz`, vx + 39, vy + 97);

      // Unlit sub ladder (4) & sens ladder (17)
      pctx.fillStyle = 'rgba(255,255,255,0.08)';
      for (let row = 0; row < 4; row++) pctx.fillRect(vx + 16, vy + 162 - row * 12, 46, 8);
      const sensSegs = 17, sensStep = specH / sensSegs, sensH = Math.max(2.5, sensStep - 2.2);
      pctx.fillStyle = 'rgba(255,255,255,0.07)';
      for (let s = 0; s < sensSegs; s++) {
        pctx.fillRect(vx + 72, specY + specH - (s + 1) * sensStep, 26, sensH);
      }

      // All 340 (20 x 17) unlit phosphor matrix segments baked into Stage 1
      const rows = 17, rowStep = specH / rows, segH = Math.max(2.6, rowStep - 2.3);
      const colW = specW / 20, barW = Math.max(8, colW - 6), zeroRow = 7;
      pctx.fillStyle = 'rgba(180,210,255,0.055)';
      for (let c = 0; c < 20; c++) {
        const bx = specX + c * colW + (colW - barW) * 0.5;
        for (let r = 0; r < rows; r++) {
          pctx.fillRect(bx, specY + specH - (r + 1) * rowStep, barW, segH);
        }
      }

      const scaleX = specX + specW + 8;
      for (let r = 0; r < rows; r++) {
        const sy = specY + specH - (r + 0.5) * rowStep;
        pctx.fillStyle = r === zeroRow ? '#ffffff' : 'rgba(203,213,225,0.45)';
        pctx.fillRect(scaleX, sy - 1.2, 2.5, 2.4);
      }
      pctx.font = `700 8.5px ${CAR_FONT_MONO}`;
      pctx.fillStyle = '#e2e8f0'; pctx.textAlign = 'left';
      pctx.fillText('+12', scaleX + 6, specY + 10);
      pctx.fillText('0', scaleX + 10, specY + specH - zeroRow * rowStep - 2);
      pctx.fillText('-12', scaleX + 6, specY + specH - 2);

      const rzX = vx + vw - 92;
      pctx.fillStyle = '#38bdf8';
      pctx.beginPath(); pctx.roundRect(rzX, vy + 18, 72, 24, 3); pctx.fill();
      pctx.fillStyle = '#041222'; pctx.font = `800 10.5px ${CAR_FONT_UI}`; pctx.textAlign = 'center';
      pctx.fillText('FRONT', rzX + 36, vy + 34);
      pctx.fillStyle = '#38bdf8';
      pctx.beginPath(); pctx.roundRect(rzX, vy + 46, 72, 42, 3); pctx.fill();
      pctx.fillStyle = '#041222'; pctx.font = `800 10px ${CAR_FONT_UI}`;
      pctx.fillText('REAR &', rzX + 36, vy + 62);
      pctx.fillText('SUB W', rzX + 36, vy + 78);
      pctx.fillStyle = '#f8fafc'; pctx.font = `800 10.5px ${CAR_FONT_UI}`;
      pctx.fillText('MODE', rzX + 36, vy + 108);

      const modeChar = this.xe744Preset < 5 ? ['P', 'R', 'J', 'C', 'B'][this.xe744Preset] : String(this.xe744Preset - 4);
      this._draw7Seg(pctx, modeChar, rzX + 20, vy + 118, 30, 56, this.xe744Ilm === 1 ? '#fef08a' : '#ffcf5c', 'rgba(255,255,255,0.06)', 'rgba(255,200,80,0.18)');
      this._finishCarLens(pctx, vx, vy, vw, vh, 10, 0.06);

      const botY = ry + 308;
      const keys = [
        ['', 'SENS', 'dbfb', 0], ['POPS', 'P', 'xe744Preset', 0], ['ROCK', 'R', 'xe744Preset', 1],
        ['JAZZ', 'J', 'xe744Preset', 2], ['CLASSIC', 'C', 'xe744Preset', 3], ['BGM', 'B', 'xe744Preset', 4],
        ['', '1', 'xe744Preset', 5], ['', '2', 'xe744Preset', 6], ['', '3', 'xe744Preset', 7],
        ['', '4', 'xe744Preset', 8], ['', '5', 'xe744Preset', 9], ['', 'MEM', 'eqPreset', 'sonyClear'],
      ];
      const kx0 = rx + 126, kwSpan = rw - 252, kStep = kwSpan / 12;
      pctx.font = `600 8px ${CAR_FONT_UI}`; pctx.fillStyle = '#94a3b8'; pctx.textAlign = 'center';
      const uX0 = kx0 + 6 * kStep + 4, uX1 = kx0 + 11 * kStep - 4;
      pctx.fillRect(uX0, botY - 12, 34, 1);
      pctx.fillRect(uX1 - 34, botY - 12, 34, 1);
      pctx.fillText('USER PRESET', (uX0 + uX1) * 0.5, botY - 9);
      for (let i = 0; i < keys.length; i++) {
        const [topLbl, capLbl, act, prm] = keys[i];
        const kx = kx0 + i * kStep + (kStep - 42) * 0.5;
        if (topLbl) { pctx.fillStyle = '#cbd5e1'; pctx.fillText(topLbl, kx + 21, botY - 9); }
        const activeKey = (act === 'xe744Preset' && this.xe744Preset === prm);
        this._drawCarBtn(pctx, kx, botY, 42, 22, capLbl, {
          textCol: activeKey ? '#ffffff' : btnGlowTxt,
          litBar: activeKey ? upperCol : null,
          fontSize: 8.5, action: act, param: prm, rad: 4,
        });
      }

      return { vx, vy, specX, specY, specW, specH, rows, rowStep, segH, colW, barW, zeroRow, sensSegs, sensStep, sensH, xeSfBtns };
    }, (dctx, rx, ry, rw, _rh, L) => {
      const { vx, vy, specX, specY, specW, specH, rows, rowStep, segH, colW, barW, zeroRow, sensSegs, sensStep, sensH, xeSfBtns } = L;
      // Dynamic active bars on XE-744 DSP soundfield pills & EQ bypass / DBFB buttons
      if (xeSfBtns) {
        for (let i = 0; i < xeSfBtns.length; i++) {
          const b = xeSfBtns[i];
          if (!this._curMasterBypass && this._curSoundfield === b.modeId) {
            dctx.fillStyle = upperCol;
            dctx.fillRect(b.x + 6, b.y + b.h - 3.5, b.w - 12, 2);
          }
        }
        if (this._curMasterBypass) {
          const byX = rx + 132 + 6 * 65;
          dctx.fillStyle = '#ef4444';
          dctx.fillRect(byX + 6, ry + 14 + 20 - 3.5, 46, 2);
        }
      }
      if (this._curDbfb) {
        dctx.fillStyle = '#fbbf24';
        dctx.fillRect(rx + 24, ry + 76, 60, 2.2);
      }
      dctx.fillStyle = this._curEqBypass ? '#ef4444' : upperCol;
      dctx.fillRect(rx + rw - 84, ry + 210, 60, 2.5);
      const subLvl = 0.25 + this._bass * 0.75;
      if (this._bass > 0.01) {
        dctx.fillStyle = upperCol;
        dctx.beginPath();
        for (let row = 0; row < 4; row++) {
          if ((row / 4) < subLvl) dctx.rect(vx + 16, vy + 162 - row * 12, 46, 8);
        }
        dctx.fill();
      }
      const effDpr = this._hintDpr || resolveCanvasDpr(dctx);
      const glowSp = deckPlateCache.getGlowSprite(upperCol, 22, effDpr);
      if (glowSp) {
        dctx.save();
        dctx.globalCompositeOperation = 'lighter';
        for (let c = 0; c < 20; c++) {
          const pkV = this._peak20[c];
          if (pkV > 0.14 && Number.isFinite(pkV)) {
            const px = specX + c * colW + colW * 0.5;
            const py = specY + specH - Math.min(rows - 1, Math.round(pkV * rows)) * rowStep - segH * 0.5;
            dctx.globalAlpha = Math.min(0.45, pkV * 0.42);
            dctx.drawImage(glowSp.canvas, px - glowSp.half, py - glowSp.half, glowSp.size, glowSp.size);
          }
        }
        dctx.restore();
      }
      const botY = specY + specH;
      const sensLit = Math.min(sensSegs, Math.round(this._energy * sensSegs));
      const xStepOff = (colW - barW) * 0.5;
      const gap = Math.max(0.5, rowStep - segH);

      if (sensLit > 0) {
        dctx.fillStyle = '#e2e8f0';
        dctx.beginPath();
        for (let s = 0; s < sensLit; s++) dctx.rect(vx + 72, botY - (s + 1) * sensStep, 26, sensH);
        dctx.fill();
      }

      // Pass 1: Phosphor column bloom (1 batched path)
      dctx.fillStyle = upperGlow;
      dctx.beginPath();
      for (let c = 0; c < 20; c++) {
        const val = this._spec20[c];
        if (val <= 0.02) continue;
        const gh = Math.min(rows, Math.round(val * rows)) * rowStep;
        dctx.rect(specX + c * colW + xStepOff - 1.5, botY - gh, barW + 3, gh);
      }
      dctx.fill();

      // Pass 2: Lower cobalt tier (contiguous bar per column)
      dctx.fillStyle = lowerCol;
      dctx.beginPath();
      for (let c = 0; c < 20; c++) {
        const val = this._spec20[c];
        if (val <= 0.02) continue;
        const top = Math.min(zeroRow, Math.round(val * rows));
        if (top > 0) dctx.rect(specX + c * colW + xStepOff, botY - top * rowStep, barW, top * rowStep);
      }
      dctx.fill();

      // Pass 3: Zero-dB reference row (1 batched path)
      dctx.fillStyle = eqEqCol;
      dctx.beginPath();
      const zy = botY - (zeroRow + 1) * rowStep;
      const showIdleZero = this._energy > 0.02;
      for (let c = 0; c < 20; c++) {
        if (showIdleZero || Math.round(this._spec20[c] * rows) > zeroRow) {
          dctx.rect(specX + c * colW + xStepOff, zy, barW, segH);
        }
      }
      dctx.fill();

      // Pass 4: Upper amber/lime tier (contiguous bar per column)
      dctx.fillStyle = upperCol;
      dctx.beginPath();
      const upperBot = botY - (zeroRow + 1) * rowStep;
      for (let c = 0; c < 20; c++) {
        const lit = Math.min(rows, Math.round(this._spec20[c] * rows));
        if (lit > zeroRow + 1) {
          const uh = (lit - (zeroRow + 1)) * rowStep;
          dctx.rect(specX + c * colW + xStepOff, upperBot - uh, barW, uh);
        }
        const pkVal = this._peak20[c];
        if (pkVal > 0.025) {
          const pk = Math.min(rows - 1, Math.round(pkVal * rows));
          if (pk >= lit) dctx.rect(specX + c * colW + xStepOff, botY - (pk + 1) * rowStep, barW, segH);
        }
      }
      dctx.fill();

      // Pass 5: Crisp horizontal glass dividers cutting exact segment gaps across all 20 columns at once
      dctx.fillStyle = '#06080b';
      dctx.beginPath();
      for (let r = 0; r < rows; r++) {
        dctx.rect(specX, botY - r * rowStep - gap, specW, gap);
      }
      dctx.fill();
    });
  }

  /* ========================================================================
     2. SONY XE-8MkII STEREO GRAPHIC EQUALIZER (Ref: image.png top & image_6.png)
     ======================================================================== */
  _drawSonyXE8Mk2(ctx, w, h, data) {
    this._updateSpectrumBands(data, CAR_XE8_FREQS, this._spec7, this._peak7, 7);
    const ac = this.accentColor;
    const warmTxt = '#f4b072';
    const upperCol = ac ? ac.hex : '#ef5324';
    const midCol = '#f8fafc';
    const lowerCol = '#2c6cf0';
    const variantKey = `disp:${this.xe8DispMode}|pre:${this.xe8PresetIdx}`;

    this._renderWithCarPlate(ctx, w, h, 'car-sony-xe8mk2', 1100, 310, 'dash', variantKey, (pctx, rx, ry, rw, rh) => {
      this._drawDinBezel(pctx, rx, ry, rw, rh, 'gunmetal', 6);
      pctx.fillStyle = 'rgba(0,0,0,0.45)';
      pctx.fillRect(rx + 6, ry + 20, rw - 12, 1.5);
      pctx.fillRect(rx + 6, ry + rh - 22, rw - 12, 1.5);

      this._drawCarBtn(pctx, rx + 18, ry + 34, 146, 98, '', { action: 'dbfb', rad: 4 });
      drawSonyLogo(pctx, rx + 91, ry + 76, 12, { finish: 'titanium', align: 'center' });
      pctx.font = `600 13px ${CAR_FONT_UI}`; pctx.fillStyle = warmTxt; pctx.textAlign = 'center';
      pctx.fillText('BASS SENS', rx + 91, ry + 114);

      this._drawCarBtn(pctx, rx + 18, ry + 144, 146, 130, '', { action: 'xe8Disp', rad: 4 });
      pctx.fillStyle = warmTxt;
      pctx.fillText('FADER', rx + 91, ry + 182);
      pctx.fillText('R                 F', rx + 91, ry + 246);

      this._drawCarBtn(pctx, rx + rw - 164, ry + 34, 146, 98, '', { action: 'xe8Disp', rad: 4 });
      pctx.fillStyle = warmTxt;
      pctx.fillText('DISPLAY', rx + rw - 91, ry + 74);
      pctx.fillText('A                 B', rx + rw - 91, ry + 114);

      this._drawCarBtn(pctx, rx + rw - 164, ry + 144, 146, 130, '', { action: 'volUp', rad: 4 });
      pctx.fillStyle = warmTxt;
      pctx.fillText('LEVEL', rx + rw - 91, ry + 182);
      pctx.fillText('-                 +', rx + rw - 91, ry + 246);

      const vx = rx + 182, vy = ry + 34, vw = rw - 364, vh = 202;
      this._beginCarLens(pctx, vx, vy, vw, vh, '#06090e', 6);

      pctx.font = `700 9.5px ${CAR_FONT_UI}`; pctx.fillStyle = '#cbd5e1'; pctx.textAlign = 'right';
      pctx.fillText('STEREO GRAPHIC EQUALIZER  XE-8MkII', vx + vw - 14, vy + 18);
      pctx.textAlign = 'left'; pctx.fillText('BASS  FADER', vx + 14, vy + 18);

      const specX = vx + 98, specW = vw - 196, specY = vy + 46, specH = vh - 76;
      const colW = specW / 7;
      pctx.font = `700 10px ${CAR_FONT_MONO}`; pctx.fillStyle = '#e2e8f0'; pctx.textAlign = 'center';
      for (let i = 0; i < 7; i++) pctx.fillText(CAR_XE8_LABELS[i], specX + (i + 0.5) * colW, vy + 36);

      pctx.fillStyle = '#ff6d28'; pctx.fillRect(vx + 38, specY + 6, 26, 22);
      pctx.fillStyle = '#07090e'; pctx.font = `800 9.5px ${CAR_FONT_MONO}`; pctx.fillText('120', vx + 51, specY + 21);

      // Unlit bass fader bars
      pctx.fillStyle = 'rgba(255,140,60,0.12)';
      for (let r = 0; r < 9; r++) {
        const sy = specY + 34 + (8 - r) * 10;
        pctx.fillRect(vx + 36, sy, 14, 7);
        pctx.fillRect(vx + 53, sy, 14, 7);
      }
      pctx.font = `700 9px ${CAR_FONT_MONO}`; pctx.fillStyle = '#f87171';
      pctx.fillText('F', vx + 26, specY + 42);
      pctx.fillText('R', vx + 26, specY + specH - 4);

      const segRows = 12, stepY = specH / segRows, segH = Math.max(4, stepY - 3.2);
      const barW = Math.max(26, colW * 0.64), zeroIdx = 5;
      pctx.fillStyle = 'rgba(200,220,255,0.06)';
      for (let b = 0; b < 7; b++) {
        const bx = specX + b * colW + (colW - barW) * 0.5;
        for (let s = 0; s < segRows; s++) pctx.fillRect(bx, specY + specH - (s + 1) * stepY, barW, segH);
      }

      const rxCol = specX + specW + 18;
      const rxLabels = ['POPS', 'ROCK', 'BGM', '1234'];
      pctx.font = `800 11.5px ${CAR_FONT_MONO}`; pctx.textAlign = 'left';
      for (let i = 0; i < rxLabels.length; i++) {
        const ly = specY + 18 + i * 26;
        const on = (i === 0 && this.xe8PresetIdx === 4) || (i === 1 && this.xe8PresetIdx === 5) || (i === 2 && this.xe8PresetIdx === 6) || (i === 3 && this.xe8PresetIdx < 4);
        if (on) { pctx.fillStyle = i === 3 ? '#ff5432' : '#fbbf24'; pctx.fillRect(rxCol - 12, ly - 9, 7, 7); }
        pctx.fillStyle = on ? (i === 3 ? '#ff6438' : '#fef08a') : 'rgba(255,215,120,0.38)';
        pctx.fillText(rxLabels[i], rxCol, ly);
      }
      this._finishCarLens(pctx, vx, vy, vw, vh, 6, 0.07);

      const kLabels = ['EQ', '1', '2', '3', '4', 'POPS', 'ROCK', 'BGM', 'MEMORY'];
      const kTop = vy + vh + 8, kw = (vw - 8 * 4) / 9;
      for (let i = 0; i < kLabels.length; i++) {
        const kx = vx + i * (kw + 4);
        const isAct = (i >= 1 && i <= 7) && ((i - 1) === this.xe8PresetIdx);
        pctx.fillStyle = isAct ? '#ffe4c8' : '#e6bda0';
        pctx.beginPath(); pctx.roundRect(kx, kTop, kw, 16, 2); pctx.fill();
        pctx.fillStyle = 'rgba(255,255,255,0.45)'; pctx.fillRect(kx + 2, kTop + 1, kw - 4, 3);
        this._addHit(kx, kTop - 4, kw, 28, i === 0 || i === 8 ? 'eqPreset' : 'xe8Preset', i === 0 || i === 8 ? 'sonyClear' : i - 1);
        pctx.font = `700 8px ${CAR_FONT_UI}`; pctx.fillStyle = '#cbd5e1'; pctx.textAlign = 'center';
        pctx.fillText(kLabels[i], kx + kw * 0.5, kTop + 28);
      }

      return { vx, specX, specY, specH, colW, segRows, stepY, segH, barW, zeroIdx };
    }, (dctx, _rx, _ry, _rw, _rh, L) => {
      const { vx, specX, specY, specH, colW, segRows, stepY, segH, barW, zeroIdx } = L;
      const bassBars = Math.min(9, Math.round(this._bass * 9));
      if (bassBars > 0) {
        dctx.fillStyle = '#ffb838';
        dctx.beginPath();
        for (let r = 0, end = Math.min(bassBars, 6); r < end; r++) {
          const sy = specY + 34 + (8 - r) * 10;
          dctx.rect(vx + 36, sy, 14, 7);
          dctx.rect(vx + 53, sy, 14, 7);
        }
        dctx.fill();
        if (bassBars > 6) {
          dctx.fillStyle = '#ff4d28';
          dctx.beginPath();
          for (let r = 6; r < bassBars; r++) {
            const sy = specY + 34 + (8 - r) * 10;
            dctx.rect(vx + 36, sy, 14, 7);
            dctx.rect(vx + 53, sy, 14, 7);
          }
          dctx.fill();
        }
      }

      const botY = specY + specH;
      const xStepOff = (colW - barW) * 0.5;
      const gap = Math.max(0.5, stepY - segH);
      const specW = colW * 7;

      dctx.fillStyle = lowerCol;
      dctx.beginPath();
      for (let b = 0; b < 7; b++) {
        const sVal = Number.isFinite(this._spec7[b]) ? Math.max(0, Math.min(1, this._spec7[b])) : 0;
        const top = Math.min(zeroIdx, Math.round(sVal * segRows));
        if (top > 0) dctx.rect(specX + b * colW + xStepOff, botY - top * stepY, barW, top * stepY);
      }
      dctx.fill();

      dctx.fillStyle = midCol;
      dctx.beginPath();
      const zy = botY - (zeroIdx + 1) * stepY;
      for (let b = 0; b < 7; b++) {
        const sVal = Number.isFinite(this._spec7[b]) ? Math.max(0, Math.min(1, this._spec7[b])) : 0;
        if (Math.round(sVal * segRows) > zeroIdx) {
          dctx.rect(specX + b * colW + xStepOff, zy, barW, segH);
        }
      }
      dctx.fill();

      dctx.fillStyle = upperCol;
      dctx.beginPath();
      const upperBot = botY - (zeroIdx + 1) * stepY;
      for (let b = 0; b < 7; b++) {
        const sVal = Number.isFinite(this._spec7[b]) ? Math.max(0, Math.min(1, this._spec7[b])) : 0;
        const lit = Math.min(segRows, Math.round(sVal * segRows));
        if (lit > zeroIdx + 1) {
          const uh = (lit - (zeroIdx + 1)) * stepY;
          dctx.rect(specX + b * colW + xStepOff, upperBot - uh, barW, uh);
        }
      }
      dctx.fill();

      const effDpr = this._curEffDpr || 2;
      const glowHi = deckPlateCache.getGlowSprite(upperCol, 22, effDpr);
      const glowLo = deckPlateCache.getGlowSprite(lowerCol, 20, effDpr);
      if (glowHi || glowLo) {
        dctx.save();
        dctx.globalCompositeOperation = 'lighter';
        for (let b = 0; b < 7; b++) {
          const pVal = Number.isFinite(this._peak7[b]) ? Math.max(0, Math.min(1, this._peak7[b])) : 0;
          if (pVal <= 0.14) continue;
          const pk = Math.min(segRows - 1, Math.round(pVal * segRows));
          const spr = pk > zeroIdx ? glowHi : glowLo;
          if (!spr) continue;
          const gx = specX + b * colW + colW * 0.5;
          const gy = botY - (pk + 0.5) * stepY;
          dctx.globalAlpha = Math.min(0.42, 0.14 + pVal * 0.30);
          dctx.drawImage(spr.canvas, gx - spr.half, gy - spr.half, spr.size, spr.size);
        }
        dctx.restore();
      }

      if (this.xe8DispMode === 0) {
        let prevCol = '';
        for (let b = 0; b < 7; b++) {
          const pVal = Number.isFinite(this._peak7[b]) ? Math.max(0, Math.min(1, this._peak7[b])) : 0;
          const sVal = Number.isFinite(this._spec7[b]) ? Math.max(0, Math.min(1, this._spec7[b])) : 0;
          if (pVal <= 0.025) continue;
          const lit = Math.round(sVal * segRows);
          const pk = Math.min(segRows - 1, Math.round(pVal * segRows));
          if (pk >= lit) {
            const col = pk < zeroIdx ? lowerCol : (pk === zeroIdx ? midCol : '#ff9838');
            if (col !== prevCol) { dctx.fillStyle = col; prevCol = col; }
            dctx.fillRect(specX + b * colW + xStepOff, botY - (pk + 1) * stepY, barW, segH);
          }
        }
      }

      dctx.fillStyle = '#06090e';
      dctx.beginPath();
      for (let s = 0; s < segRows; s++) {
        dctx.rect(specX, botY - s * stepY - gap, specW, gap);
      }
      dctx.fill();
    });
  }

  /* ========================================================================
     3. SONY XE-90MkII 9-BAND ILLUMINATED SLIDER EQ (Ref: image.png #2 & image_7)
     ======================================================================== */
  _drawSonyXE90Mk2(ctx, w, h, data) {
    this._updateSpectrumBands(data, CAR_XE90_FREQS, this._spec12, this._peak12, 9);
    const { rx, ry, rw, rh } = this._beginCarStage(ctx, w, h, 1100, 310, 'dash');
    this._drawDinBezel(ctx, rx, ry, rw, rh, 'black', 6);

    const warmOrange = '#f48c42';
    // Left tactile switch column: SONY serif button + EQUALIZER OFF / ON
    this._drawCarBtn(ctx, rx + 18, ry + 32, 138, 94, '', { rad: 4 });
    ctx.font = `700 26px ${CAR_FONT_SERIF}`;
    ctx.fillStyle = '#e5ebf4'; ctx.textAlign = 'center';
    drawSonyLogo(ctx, rx + 87, ry + 86, 12, { finish: 'titanium', align: 'center' });

    this._drawCarBtn(ctx, rx + 18, ry + 138, 138, 136, '', { action: 'xe90Eq', rad: 4 });
    ctx.font = `700 12px ${CAR_FONT_UI}`;
    ctx.fillStyle = warmOrange; ctx.textAlign = 'center';
    ctx.fillText('EQUALIZER', rx + 87, ry + 182);
    ctx.font = `700 13px ${CAR_FONT_UI}`;
    ctx.fillStyle = !this.xe90EqOn ? '#ffe4c4' : 'rgba(244,140,66,0.45)';
    ctx.fillText('OFF', rx + 50, ry + 240);
    ctx.fillStyle = this.xe90EqOn ? '#ffe4c4' : 'rgba(244,140,66,0.45)';
    ctx.fillText('ON', rx + 124, ry + 240);

    // Right tactile switch column: SUB WOOFER OFF / ON + FREQUENCY 80 / 120
    this._drawCarBtn(ctx, rx + rw - 156, ry + 32, 138, 94, '', { action: 'xe90SubBtn', rad: 4 });
    ctx.font = `700 11.5px ${CAR_FONT_UI}`;
    ctx.fillStyle = warmOrange; ctx.textAlign = 'center';
    ctx.fillText('SUB WOOFER', rx + rw - 87, ry + 64);
    ctx.font = `700 13px ${CAR_FONT_UI}`;
    ctx.fillStyle = !this.xe90SubOn ? '#ffe4c4' : 'rgba(244,140,66,0.45)';
    ctx.fillText('OFF', rx + rw - 122, ry + 104);
    ctx.fillStyle = this.xe90SubOn ? '#ffe4c4' : 'rgba(244,140,66,0.45)';
    ctx.fillText('ON', rx + rw - 52, ry + 104);

    this._drawCarBtn(ctx, rx + rw - 156, ry + 138, 138, 136, '', { action: 'xe90Freq', rad: 4 });
    ctx.font = `700 12px ${CAR_FONT_UI}`;
    ctx.fillStyle = warmOrange; ctx.textAlign = 'center';
    ctx.fillText('FREQUENCY', rx + rw - 87, ry + 182);
    ctx.font = `700 13px ${CAR_FONT_UI}`;
    ctx.fillStyle = this.xe90FreqHz === 80 ? '#ffe4c4' : 'rgba(244,140,66,0.45)';
    ctx.fillText('80', rx + rw - 122, ry + 240);
    ctx.fillStyle = this.xe90FreqHz === 120 ? '#ffe4c4' : 'rgba(244,140,66,0.45)';
    ctx.fillText('120', rx + rw - 52, ry + 240);

    // Center Dark Recessed Satin Mechanical Slider Bay
    const bx = rx + 172, by = ry + 28, bw = rw - 344, bh = 250;
    ctx.fillStyle = '#07090d';
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 5); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1; ctx.stroke();

    ctx.font = `600 9.5px ${CAR_FONT_UI}`;
    ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'right';
    ctx.fillText('STEREO GRAPHIC EQUALIZER  XE-90MkII', bx + bw - 14, by + 16);

    // Far-left FREQ 80Hz / 120Hz status indicator stack
    ctx.font = `800 11px ${CAR_FONT_UI}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f97316';
    ctx.fillText('FREQ', bx + 16, by + 44);
    ctx.fillStyle = this.xe90FreqHz === 80 ? '#d9f99d' : 'rgba(217,249,157,0.32)';
    ctx.fillText('80Hz', bx + 16, by + 106);
    ctx.fillStyle = this.xe90FreqHz === 120 ? '#d9f99d' : 'rgba(217,249,157,0.32)';
    ctx.fillText('120Hz', bx + 16, by + 174);

    // Left 2 Emerald-Green Mechanical Sliders (EQ & SUB WOOFER)
    const slTop = by + 32, slH = 186;
    this._drawCarSlider(ctx, bx + 68, slTop, 36, slH, 0.50, {
      ledCol: '#58f242', ledGlow: 'rgba(88,242,66,0.35)', action: 'xe90Eq', ticks: false,
    });
    this._drawCarSlider(ctx, bx + 112, slTop, 36, slH, this.xe90SubLevel, {
      ledCol: '#58f242', ledGlow: 'rgba(88,242,66,0.35)', action: 'xe90Sub', slotGlow: this._bass * 0.7, slotGlowCol: 'rgba(88,242,66,0.22)',
    });
    ctx.font = `700 8.5px ${CAR_FONT_MONO}`;
    ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'center';
    ctx.fillText('EQ', bx + 86, by + bh - 12);
    ctx.fillText('SUB WOOFER', bx + 130, by + bh - 12);

    // 9 Central Illuminated Orange-Amber Mechanical Graphic EQ Sliders
    const midStart = bx + 164;
    const midSpan = bw - 284;
    const colW = midSpan / 9;
    for (let i = 0; i < 9; i++) {
      const sx = midStart + i * colW;
      const db = this._xe90Sliders[i];
      const norm = (db + 12) / 24;
      this._drawCarSlider(ctx, sx, slTop, colW, slH, norm, {
        ledCol: '#ff7d1c',
        ledGlow: 'rgba(255,125,28,0.45)',
        action: 'xe90Slider',
        param: i,
        slotGlow: this._spec12[i],
        slotGlowCol: 'rgba(255, 130, 32, 0.36)',
      });
      ctx.font = `700 9px ${CAR_FONT_MONO}`;
      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = 'center';
      ctx.fillText(CAR_XE90_LABELS[i], sx + colW * 0.5, by + bh - 12);
    }

    // Right 2 Emerald-Green Mechanical Sliders (FAD & LISTENING P)
    this._drawCarSlider(ctx, bx + bw - 102, slTop, 38, slH, this.xe90FadePos, {
      ledCol: '#58f242', ledGlow: 'rgba(88,242,66,0.35)', action: 'xe90Fade',
    });
    this._drawCarSlider(ctx, bx + bw - 56, slTop, 38, slH, this.xe90ListPos, {
      ledCol: '#58f242', ledGlow: 'rgba(88,242,66,0.35)', action: 'xe90List',
    });
    ctx.font = `700 8px ${CAR_FONT_MONO}`;
    ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'center';
    ctx.fillText('FAD', bx + bw - 83, by + bh - 12);
    ctx.fillText('LISTENING P', bx + bw - 37, by + bh - 12);

    this._endCarStage(ctx);
  }

  /* ========================================================================
     4. ALPINE 3331 11-BAND GRAPHIC EQ + CROSSOVER (Ref: image.png #3)
     ======================================================================== */
  _drawAlpine3331(ctx, w, h, data) {
    this._updateSpectrumBands(data, CAR_ALP3331_FREQS, this._spec12, this._peak12, 11);
    const { rx, ry, rw, rh } = this._beginCarStage(ctx, w, h, 1100, 308, 'dash');
    this._drawDinBezel(ctx, rx, ry, rw, rh, 'gunmetal', 6);

    const mintLed = '#4ef288';
    const mintGlow = 'rgba(78, 242, 136, 0.38)';

    // Far-left Alpine Crossover section: knurled rotary knob (80Hz) + model 3331 + twin glowing mint square buttons
    ctx.font = `700 9px ${CAR_FONT_UI}`;
    ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'center';
    ctx.fillText('CROSSOVER', rx + 76, ry + 32);
    ctx.font = `700 9px ${CAR_FONT_MONO}`;
    ctx.fillText(`${Math.round(50 + this.alp3331Xover * 90)}Hz`, rx + 76, ry + 56);

    this._drawCarKnob(ctx, rx + 76, ry + 132, 42, this.alp3331Xover, { action: 'alp3331Xover' });

    ctx.font = `700 10px ${CAR_FONT_MONO}`;
    ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'left';
    ctx.fillText('3331', rx + 72, ry + 266);

    // Twin signature glowing translucent mint-green Alpine square pushbuttons
    this._drawCarBtn(ctx, rx + 144, ry + 80, 34, 34, '', { greenBtn: true, action: 'alpDefeat', rad: 3 });
    ctx.font = `700 7.5px ${CAR_FONT_UI}`;
    ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
    ctx.fillText('DEFEAT', rx + 161, ry + 128);
    ctx.fillText('EQ', rx + 161, ry + 138);

    this._drawCarBtn(ctx, rx + 144, ry + 188, 34, 34, '', { greenBtn: true, action: 'alpSub', rad: 3 });
    ctx.font = `700 7.5px ${CAR_FONT_UI}`;
    ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
    ctx.fillText(this.alp3331Sub ? 'SUB ON' : 'SUB OFF', rx + 161, ry + 238);

    // SUBWOOFER Fader
    const slY = ry + 48, slH = 196;
    ctx.font = `700 8.5px ${CAR_FONT_UI}`;
    ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'center';
    ctx.fillText('SUBWOOFER', rx + 218, ry + 30);
    this._drawCarSlider(ctx, rx + 194, slY, 48, slH, (this.alp3331SubGain + 15) / 30, {
      ledCol: mintLed, ledGlow: mintGlow, action: 'alp3331SubGain',
      slotGlow: this._bass * 0.72, slotGlowCol: 'rgba(78, 242, 136, 0.25)',
    });

    // 11 Central Precision Mechanical Graphic EQ Faders (32 .. 18k)
    const eqStart = rx + 258, eqEnd = rw - 110;
    const eqW = (eqEnd - eqStart) / 11;
    for (let b = 0; b < 11; b++) {
      const fx = eqStart + b * eqW;
      ctx.font = `700 9px ${CAR_FONT_MONO}`;
      ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
      ctx.fillText(CAR_ALP3331_LABELS[b], fx + eqW * 0.5, ry + 30);

      const db = this._alp3331Sliders[b];
      this._drawCarSlider(ctx, fx, slY, eqW, slH, (db + 12) / 24, {
        ledCol: mintLed,
        ledGlow: mintGlow,
        action: 'alpSlider',
        param: b,
        slotGlow: this._spec12[b],
        slotGlowCol: 'rgba(78, 242, 136, 0.28)',
      });
    }

    // Far-right FADER slider
    ctx.font = `700 8.5px ${CAR_FONT_UI}`;
    ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'center';
    ctx.fillText('FADER', rx + rw - 54, ry + 30);
    this._drawCarSlider(ctx, rx + rw - 78, slY, 48, slH, this.alp3331Fader, {
      ledCol: mintLed, ledGlow: mintGlow, action: 'alp3331Fader',
    });

    this._endCarStage(ctx);
  }

  /* ========================================================================
     6. SONY CDX-M600/M650 ACTIVE BLACK PANEL FL (Ref: image_10 & image_11)
     ======================================================================== */
  _drawSonyBlackPanel(ctx, w, h, data) {
    this._updateSpectrumBands(data, CAR_ES14_FREQS, this._spec14, this._peak14, 14);
    const { rx, ry, rw, rh } = this._beginCarStage(ctx, w, h, 1100, 340, 'dash');
    this._drawDinBezel(ctx, rx, ry, rw, rh, 'piano', 14);

    // Signature glossy obsidian motorized stealth frame + thin right vertical ruby LED slit
    ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(rx + 28, ry + 26, rw - 56, rh - 52, 16); ctx.stroke();

    ctx.font = `700 22px ${CAR_FONT_SERIF}`;
    ctx.fillStyle = '#f8fafc'; ctx.textAlign = 'left';
    drawSonyLogo(ctx, rx + 58, ry + 114, 12, { finish: 'chrome', align: 'center' });

    // Right vertical glowing crimson standby LED slit
    ctx.fillStyle = 'rgba(239,68,68,0.42)';
    ctx.fillRect(rx + rw - 52, ry + 64, 10, 44);
    ctx.fillStyle = '#ff3b30';
    ctx.fillRect(rx + rw - 49, ry + 68, 4, 36);

    // Wide High-Contrast FL Phosphor Cavity
    const vx = rx + 184, vy = ry + 68, vw = rw - 270, vh = 186;
    this._beginCarLens(ctx, vx, vy, vw, vh, '#020408', 6);

    const ac = this.accentColor;
    const iceBlue = ac ? ac.hex : '#7dd3fc';

    // Left Zone: Chunky 5x7 dot-matrix "CD3" + spinning pixelated CD disc
    this._drawDotText(ctx, 'CD3', vx + 16, vy + 18, 4.0, 1.0, '#e0f2fe', 'rgba(125,211,252,0.28)');

    const dCx = vx + 64, dCy = vy + 112;
    const spinA = this._isPlaying ? this._time * 2.8 : 0.4;
    for (let gy = -5; gy <= 5; gy++) {
      for (let gx = -7; gx <= 7; gx++) {
        const dist = Math.hypot(gx * 0.72, gy);
        if (dist <= 5.2 && dist >= 1.6) {
          const ang = Math.atan2(gy, gx) + spinA;
          const glint = Math.abs(Math.sin(ang * 2)) > 0.72;
          ctx.fillStyle = glint ? '#ffffff' : iceBlue;
          ctx.fillRect(dCx + gx * 6.2 - 2.4, dCy + gy * 6.2 - 2.4, 4.8, 4.8);
        }
      }
    }

    // Center Frame Brackets `(` ... `)` surrounding readouts & 14-band spectrum
    const cX = vx + 136, cW = vw - 294;
    ctx.strokeStyle = 'rgba(186,230,253,0.45)'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cX + 24, vy + vh * 0.5, vh * 0.44, Math.PI * 0.65, Math.PI * 1.35);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cX + cW - 24, vy + vh * 0.5, vh * 0.44, -Math.PI * 0.35, Math.PI * 0.35);
    ctx.stroke();

    ctx.font = `700 8.5px ${CAR_FONT_UI}`;
    ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'left';
    ctx.fillText('DISC', cX + 44, vy + 20);
    ctx.fillText('TRACK', cX + 148, vy + 20);
    ctx.fillStyle = '#fbbf24';
    ctx.fillText('AF TA TP ST', cX + 244, vy + 20);

    // Big Crisp 5x7 White Dot-Matrix Track & Clock Numerals ("6   3   8.35")
    this._drawDotText(ctx, '6', cX + 42, vy + 34, 4.4, 1.0, '#ffffff', 'rgba(255,255,255,0.18)');
    this._drawDotText(ctx, '3', cX + 146, vy + 34, 4.4, 1.0, '#ffffff', 'rgba(255,255,255,0.18)');
    this._drawDotText(ctx, '8.35', cX + 240, vy + 34, 4.4, 1.0, '#ffffff', 'rgba(255,255,255,0.18)');

    // 14-Band Multi-Color Horizontal-Segmented FL Bar Graph (Ice-Blue -> White -> Gold -> Crimson!)
    const spY = vy + 104, spH = 54, spX = cX + 14, spW = cW - 28;
    const colW = spW / 14;
    const rows = 8;
    for (let b = 0; b < 14; b++) {
      const val = this._spec14[b];
      const lit = Math.round(val * rows);
      const pk = Math.min(rows - 1, Math.round(this._peak14[b] * rows));
      const bx = spX + b * colW + 2;
      const bw2 = colW - 4.5;
      for (let r = 0; r < rows; r++) {
        const sy = spY + spH - (r + 1) * (spH / rows);
        const on = r < lit || (r === pk && this._peak14[b] > 0.025);
        ctx.fillStyle = !on ? 'rgba(186,230,253,0.08)'
          : (r >= 7 ? '#ff453a' : r >= 6 ? '#fbbf24' : r >= 4 ? '#f8fafc' : iceBlue);
        ctx.fillRect(bx, sy, bw2, spH / rows - 2);
      }
    }

    // Bottom status legends + coral-red DSO & EQ badges
    ctx.font = `700 8.5px ${CAR_FONT_UI}`;
    ctx.fillStyle = '#fde047'; ctx.textAlign = 'left';
    ctx.fillText('SHUF    ALL     REP', spX + 10, vy + vh - 10);

    const pillY = vy + vh - 21;
    ctx.fillStyle = this.bpDso ? '#ef4444' : '#3f1d1d';
    ctx.fillRect(cX + cW - 146, pillY, 46, 14);
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
    ctx.fillText('DSO', cX + cW - 123, pillY + 10.5);
    this._addHit(cX + cW - 146, pillY, 46, 18, 'bpDso');

    ctx.fillStyle = this.bpEq ? '#ef4444' : '#3f1d1d';
    ctx.fillRect(cX + cW - 92, pillY, 46, 14);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('EQ', cX + cW - 69, pillY + 10.5);
    this._addHit(cX + cW - 92, pillY, 46, 18, 'bpEq');

    // Right 3D Perspective Curved Pixel-Matrix Wing Analyzer (Ref: image_10 & image_11!)
    const wx = vx + vw - 148, wy = vy + 18, ww = 136, wh = vh - 34;
    const wCols = 14, wRows = 12;
    for (let c = 0; c < wCols; c++) {
      const u = c / (wCols - 1);
      const val = this._spec14[Math.min(13, c)];
      const lit = Math.round(val * wRows);
      const pkRow = Math.min(wRows - 1, Math.round(this._peak14[Math.min(13, c)] * wRows));
      const px = wx + u * (ww - 9);
      // Perspective sweep curving outward slightly upward toward the right wing
      const colH = wh * (0.48 + u * 0.50);
      const colY0 = wy + wh - colH * 0.85;
      const cellH = colH / wRows;
      for (let r = 0; r < wRows; r++) {
        const sy = colY0 + colH - (r + 1) * cellH;
        const on = r < lit || (r === pkRow && this._peak14[Math.min(13, c)] > 0.02);
        ctx.fillStyle = !on ? 'rgba(147,197,253,0.12)' : (r === pkRow || r >= lit - 2 ? '#ffffff' : iceBlue);
        ctx.fillRect(px, sy, 6.2, Math.max(2.5, cellH - 2));
      }
    }

    this._finishCarLens(ctx, vx, vy, vw, vh, 6, 0.085);

    // Subtle Piano-Black Tactile Controls Bar along bottom rim
    const btY = ry + rh - 42;
    this._drawCarBtn(ctx, rx + 240, btY, 96, 22, this._isPlaying ? '❚❚ PAUSE' : '▶ PLAY', { textCol: '#e2e8f0', action: 'playPause', fontSize: 8.5 });
    this._drawCarBtn(ctx, rx + 350, btY, 96, 22, 'DSO ENHANCE', { textCol: '#fca5a5', litBar: this.bpDso ? '#ef4444' : null, action: 'bpDso', fontSize: 8.5 });
    this._drawCarBtn(ctx, rx + 460, btY, 96, 22, 'EQ7 PRESET', { textCol: '#fde047', litBar: this.bpEq ? '#ef4444' : null, action: 'bpEq', fontSize: 8.5 });
    this._drawCarBtn(ctx, rx + 570, btY, 96, 22, 'DIMMER', { textCol: '#93c5fd', action: 'dimmer', fontSize: 8.5 });

    this._endCarStage(ctx);
  }

  /* ========================================================================
     7. SONY XPLOD CDX-M630 DUAL-WING FL PANEL (Ref: image_12)
     ======================================================================== */
  _drawSonyXplodM630(ctx, w, h, data) {
    this._updateSpectrumBands(data, CAR_ALP3331_FREQS, this._spec16, this._peak16, 16);
    const { rx, ry, rw, rh } = this._beginCarStage(ctx, w, h, 1100, 340, 'dash');
    this._drawDinBezel(ctx, rx, ry, rw, rh, 'piano', 14);

    // Glowing Crimson Top-Left Horizontal Standby Bar
    ctx.fillStyle = 'rgba(239,68,68,0.45)';
    ctx.fillRect(rx + 60, ry + 34, 48, 8);
    ctx.fillStyle = '#ff3b30';
    ctx.fillRect(rx + 63, ry + 36, 42, 4);

    ctx.font = `700 22px ${CAR_FONT_SERIF}`;
    ctx.fillStyle = '#f8fafc'; ctx.textAlign = 'left';
    drawSonyLogo(ctx, rx + 58, ry + 114, 12, { finish: 'chrome', align: 'center' });

    const vx = rx + 184, vy = ry + 64, vw = rw - 246, vh = 192;
    this._beginCarLens(ctx, vx, vy, vw, vh, '#02050c', 8);

    const ac = this.accentColor;
    const blueWing = ac ? ac.hex : '#93c5fd';

    // Left Curved Pixel-Matrix Wing + 1:22 Timer
    this._drawDotText(ctx, '1:22', vx + 16, vy + 20, 4.0, 1.0, '#e0f2fe', 'rgba(147,197,253,0.22)');
    for (let c = 0; c < 11; c++) {
      const u = c / 10;
      const idx = 10 - c;
      const val = this._spec16[idx];
      const lit = Math.round(val * 10);
      const pkRow = Math.min(9, Math.round(this._peak16[idx] * 10));
      const colH = 66 + (1 - u) * 32;
      const px = vx + 16 + c * 9;
      for (let r = 0; r < 10; r++) {
        const sy = vy + vh - 16 - (r + 1) * (colH / 10);
        const on = r < lit || (r === pkRow && this._peak16[idx] > 0.02);
        ctx.fillStyle = !on ? 'rgba(147,197,253,0.12)' : (r === pkRow || r >= lit - 2 ? '#ffffff' : blueWing);
        ctx.fillRect(px, sy, 6.2, (colH / 10) - 2);
      }
    }

    // Right Curved Pixel-Matrix Wing + Spinning Pixel Orb / CD Emblem
    const oCx = vx + vw - 76, oCy = vy + 52;
    const orbSpin = this._isPlaying ? this._time * 3.0 : 0.3;
    for (let gy = -4; gy <= 4; gy++) {
      for (let gx = -5; gx <= 5; gx++) {
        const d = Math.hypot(gx * 0.8, gy);
        if (d <= 4.3 && d >= 1.3) {
          const gl = Math.sin(Math.atan2(gy, gx) + orbSpin) > 0.35;
          ctx.fillStyle = gl ? '#ffffff' : '#bfdbfe';
          ctx.fillRect(oCx + gx * 6.4 - 2.4, oCy + gy * 6.4 - 2.4, 4.8, 4.8);
        }
      }
    }
    for (let c = 0; c < 11; c++) {
      const u = c / 10;
      const idx = Math.min(15, c + 4);
      const val = this._spec16[idx];
      const lit = Math.round(val * 10);
      const pkRow = Math.min(9, Math.round(this._peak16[idx] * 10));
      const colH = 66 + u * 32;
      const px = vx + vw - 118 + c * 9;
      for (let r = 0; r < 10; r++) {
        const sy = vy + vh - 16 - (r + 1) * (colH / 10);
        const on = r < lit || (r === pkRow && this._peak16[idx] > 0.02);
        ctx.fillStyle = !on ? 'rgba(147,197,253,0.12)' : (r === pkRow || r >= lit - 2 ? '#ffffff' : blueWing);
        ctx.fillRect(px, sy, 6.2, (colH / 10) - 2);
      }
    }

    // Center Crimson Parentheses Frame `(` ... `)`
    const mX = vx + 132, mW = vw - 264;
    ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.arc(mX + 20, vy + vh * 0.5, vh * 0.44, Math.PI * 0.65, Math.PI * 1.35); ctx.stroke();
    ctx.beginPath(); ctx.arc(mX + mW - 20, vy + vh * 0.5, vh * 0.44, -Math.PI * 0.35, Math.PI * 0.35); ctx.stroke();

    if (this.xplodAnim === 1) {
      // Twin FL Boost & Tachometer Arcs pulsing smoothly to bass & mid
      this._drawDotText(ctx, 'BOOST   RPM', mX + 68, vy + 18, 2.8, 0.8, '#fde047', 'rgba(253,224,71,0.22)');
      for (let g = 0; g < 2; g++) {
        const gCx = mX + mW * (g === 0 ? 0.30 : 0.70), gCy = vy + 124, gR = 46;
        const val = g === 0 ? this._bass : this._mid;
        ctx.strokeStyle = 'rgba(147,197,253,0.18)'; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.arc(gCx, gCy, gR, Math.PI * 0.80, Math.PI * 2.20); ctx.stroke();
        if (val > 0.01) {
          ctx.strokeStyle = g === 0 ? '#ef4444' : blueWing; ctx.lineWidth = 7;
          ctx.beginPath(); ctx.arc(gCx, gCy, gR, Math.PI * 0.80, Math.PI * 0.80 + val * Math.PI * 1.40); ctx.stroke();
        }
        const nAng = Math.PI * 0.80 + val * Math.PI * 1.40;
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(gCx, gCy); ctx.lineTo(gCx + Math.cos(nAng) * (gR - 6), gCy + Math.sin(nAng) * (gR - 6)); ctx.stroke();
      }
    } else if (this.xplodAnim === 2) {
      // OEL Jumping Dolphins Mode inside center FL matrix (wave height decays to 0 on silence)
      const msg = 'SONY XPLOD // OEL DOLPHIN';
      this._drawDotText(ctx, msg.slice(0, 14), mX + 42, vy + 18, 2.8, 0.8, '#93c5fd', 'rgba(147,197,253,0.2)');
      const jumpPhase = (this._time * 0.75) % 1;
      const dx = mX + 52 + jumpPhase * (mW - 140);
      const dy = vy + 108 - Math.sin(jumpPhase * Math.PI) * 52 - this._bass * 20;
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 14; c++) {
          if ((CAR_OEL_DOLPHIN[r] >> (13 - c)) & 1) {
            ctx.fillStyle = '#e0f2fe';
            ctx.fillRect(dx + c * 4.5, dy + r * 4.5, 3.6, 3.6);
          }
        }
      }
      ctx.fillStyle = '#38bdf8';
      for (let i = 0; i < 36; i++) {
        const wy = vy + 150 + Math.sin(i * 0.45 + this._time * 4) * (2 + this._energy * 22);
        ctx.fillRect(mX + 36 + i * ((mW - 72) / 36), wy, 5, 4);
      }
    } else if (this.xplodAnim === 3) {
      // Cyber Horizon Symmetrical Pixel Wave Matrix
      this._drawDotText(ctx, 'CYBER MATRIX', mX + 62, vy + 18, 2.8, 0.8, '#7dd3fc', 'rgba(125,211,252,0.2)');
      const spX = mX + 32, spW = mW - 64, midY = vy + 124;
      const bw = spW / 16;
      for (let b = 0; b < 16; b++) {
        const halfLit = Math.round(this._spec16[b] * 5);
        const bx = spX + b * bw + 1.5;
        ctx.fillStyle = 'rgba(147,197,253,0.16)';
        ctx.fillRect(bx, midY - 2, bw - 3.5, 4);
        for (let r = 0; r < halfLit; r++) {
          ctx.fillStyle = r >= 3 ? '#ffffff' : '#ef4444';
          ctx.fillRect(bx, midY - (r + 1) * 7, bw - 3.5, 5);
          ctx.fillRect(bx, midY + r * 7 + 2, bw - 3.5, 5);
        }
      }
    } else {
      // Iconic Center Marquee + Red EQ7/LOUD/DSO + 16-Band Sapphire-to-White FL Spectrum
      const marquee = 'SONY XPLOD';
      const mqW = marquee.length * 6 * (2.8 + 0.8) - 3.6;
      this._drawDotText(ctx, marquee, mX + (mW - mqW) * 0.5, vy + 22, 2.8, 0.8, '#e0f2fe', 'rgba(191,219,254,0.22)');

      ctx.fillStyle = '#ef4444'; ctx.fillRect(mX + 38, vy + 74, 34, 13);
      ctx.fillRect(mX + 94, vy + 74, 34, 13);
      ctx.fillRect(mX + mW - 74, vy + 74, 34, 13);
      ctx.font = `800 8px ${CAR_FONT_UI}`; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
      ctx.fillText('EQ7', mX + 55, vy + 83.5);
      ctx.fillText('LOUD', mX + 111, vy + 83.5);
      ctx.fillText('DSO', mX + mW - 57, vy + 83.5);

      const spX = mX + 32, spW = mW - 64, spY = vy + 98, spH = 74;
      const bw = spW / 16;
      for (let b = 0; b < 16; b++) {
        const lit = Math.round(this._spec16[b] * 9);
        const pk = Math.min(8, Math.round(this._peak16[b] * 9));
        const bx = spX + b * bw + 1.5;
        for (let r = 0; r < 9; r++) {
          const sy = spY + spH - (r + 1) * (spH / 9);
          const on = r < lit || (r === pk && this._peak16[b] > 0.02);
          ctx.fillStyle = !on ? 'rgba(147,197,253,0.10)' : (r === pk ? '#ffffff' : (r >= 6 ? '#f87171' : blueWing));
          ctx.fillRect(bx, sy, bw - 3.5, spH / 9 - 2);
        }
      }
    }

    this._finishCarLens(ctx, vx, vy, vw, vh, 8, 0.085);

    const btY = ry + rh - 42;
    this._drawCarBtn(ctx, rx + 230, btY, 120, 22, `ANIM: ${['DUAL WINGS', 'BOOST', 'DOLPHINS', 'WAVE'][this.xplodAnim]}`, { textCol: '#bfdbfe', action: 'xplodAnim', fontSize: 8 });
    this._drawCarBtn(ctx, rx + 366, btY, 96, 22, this._isPlaying ? '❚❚ PAUSE' : '▶ PLAY', { textCol: '#ffffff', action: 'playPause', fontSize: 8 });
    this._drawCarBtn(ctx, rx + 478, btY, 96, 22, 'EQ7 CURVE', { textCol: '#fca5a5', action: 'eqPreset', param: 'sub', fontSize: 8 });
    this._drawCarBtn(ctx, rx + 590, btY, 96, 22, 'XPLOD BASS', { textCol: '#fde047', action: 'dbfb', fontSize: 8 });

    this._endCarStage(ctx);
  }

  /* ========================================================================
     8. SONY XAV-9500ES MOBILE ES FLOATING 10.1" FLAGSHIP EQ (Ref: image_8)
     ======================================================================== */
  _drawSonyMobileES(ctx, w, h, data, _eqGains) {
    this._updateSpectrumBands(data, CAR_ES14_FREQS, this._spec14, this._peak14, 14);
    const ac = this.accentColor;
    const pillGold = ac ? ac.hex : '#f4ca46';
    const selBand = this.esSelectedBand;
    let esDirty = !this._esGainsKey;
    for (let i = 0; i < 14; i++) {
      const q = Math.round((this._es14Gains[i] || 0) * 10);
      if (this._esGainsSnap[i] !== q) { this._esGainsSnap[i] = q; esDirty = true; }
    }
    if (esDirty) {
      let k = '';
      for (let i = 0; i < 14; i++) k += (i ? ',' : '') + this._esGainsSnap[i];
      this._esGainsKey = k;
    }
    const variantKey = `rta:${this.esShowRta ? 1 : 0}|eq:${this.showEqLine !== false ? 1 : 0}|sel:${selBand}|g:${this._esGainsKey}`;

    this._renderWithCarPlate(ctx, w, h, 'car-sony-mobile-es', 1080, 560, 'es', variantKey, (pctx, rx, ry, rw, rh) => {
      this._drawCarBtn(pctx, rx + 64, ry - 4, 86, 14, '', { action: 'prev', rad: 2, label: 'HOME' });
      this._drawCarBtn(pctx, rx + 190, ry - 4, 72, 14, '', { action: 'volStep', param: -0.07, rad: 2, label: 'VOL -' });
      this._drawCarBtn(pctx, rx + 268, ry - 4, 72, 14, '', { action: 'volStep', param: 0.07, rad: 2, label: 'VOL +' });
      this._drawCarBtn(pctx, rx + rw - 340, ry - 4, 150, 14, '', { action: 'next', rad: 2, label: 'TRACK' });
      this._drawCarBtn(pctx, rx + rw - 150, ry - 4, 86, 14, '', { action: 'playPause', rad: 2, label: 'PLAY' });

      this._drawDinBezel(pctx, rx, ry + 6, rw, rh - 10, 'piano', 18);

      pctx.font = `600 8.5px ${CAR_FONT_UI}`; pctx.fillStyle = '#94a3b8'; pctx.textAlign = 'center';
      pctx.fillText('HOME', rx + 107, ry + 26);
      pctx.fillText('-       VOL       +', rx + 265, ry + 26);
      pctx.fillText('|◀◀            ▶▶|', rx + rw - 265, ry + 26);
      pctx.fillText('VOICE', rx + rw - 107, ry + 26);

      const sx = rx + 26, sy = ry + 36, sw = rw - 52, sh = rh - 104;
      this._beginCarLens(pctx, sx, sy, sw, sh, '#07090d', 6);

      pctx.fillStyle = 'rgba(255,255,255,0.12)';
      pctx.beginPath(); pctx.arc(sx + 48, sy + 40, 22, 0, Math.PI * 2); pctx.fill();
      this._addHit(sx + 24, sy + 16, 48, 48, 'prevPreset', 0, 0, 0, 'BACK');
      pctx.strokeStyle = '#ffffff'; pctx.lineWidth = 2.4;
      pctx.beginPath();
      pctx.arc(sx + 49, sy + 42, 7.5, -Math.PI * 0.5, Math.PI * 0.65);
      pctx.moveTo(sx + 42, sy + 35); pctx.lineTo(sx + 49, sy + 30);
      pctx.moveTo(sx + 42, sy + 35); pctx.lineTo(sx + 49, sy + 40);
      pctx.stroke();

      pctx.font = `500 20px ${CAR_FONT_UI}`; pctx.fillStyle = '#f8fafc'; pctx.textAlign = 'left';
      pctx.fillText('Custom EQ', sx + 86, sy + 47);

      // DSP touch pills along top header between title & RTA/Save
      const esSpecs = [
        ['HALL', 'soundfield', 'hall'],
        ['OPERA', 'soundfield', 'opera'],
        ['CHURCH', 'soundfield', 'church'],
        ['JAZZ', 'soundfield', 'jazz'],
        ['STADIUM', 'soundfield', 'stadium'],
        ['STUDIO', 'soundfield', 'studio'],
        ['DBFB', 'dbfb', 0],
        ['BYPASS', 'toggleMasterBypass', 0],
      ];
      const esBtns = [];
      const esX0 = sx + 224;
      const esAvail = (sx + sw - 352) - esX0;
      const esGap = 5;
      const esW = (esAvail - esGap * (esSpecs.length - 1)) / esSpecs.length;
      for (let i = 0; i < esSpecs.length; i++) {
        const [lbl, act, prm] = esSpecs[i];
        const bx = esX0 + i * (esW + esGap);
        this._drawCarBtn(pctx, bx, sy + 24, esW, 32, lbl, {
          textCol: '#e2e8f0', action: act, param: prm, fontSize: 7.4, rad: 16,
        });
        esBtns.push({ x: bx, y: sy + 24, w: esW, h: 32, act, prm });
      }

      this._drawCarBtn(pctx, sx + sw - 340, sy + 20, 118, 40, this.esShowRta ? 'RTA: LIVE' : 'RTA: OFF', {
        textCol: this.esShowRta ? '#38bdf8' : '#94a3b8', action: 'esRta', fontSize: 10.5, rad: 20,
      });
      pctx.fillStyle = 'rgba(255,255,255,0.14)';
      pctx.beginPath(); pctx.roundRect(sx + sw - 208, sy + 20, 174, 40, 20); pctx.fill();
      this._addHit(sx + sw - 208, sy + 20, 174, 40, 'esSave', 0, 0, 0, 'SAVE');
      pctx.font = `600 15px ${CAR_FONT_UI}`; pctx.fillStyle = '#f8fafc'; pctx.textAlign = 'center';
      pctx.fillText('Save', sx + sw - 121, sy + 45);
      pctx.fillStyle = 'rgba(255,255,255,0.22)'; pctx.fillRect(sx + 20, sy + 78, sw - 40, 1);

      const eqX = sx + 104, eqW = sw - 160, eqY = sy + 114, eqH = 196;
      const midY = eqY + eqH * 0.5, colW = eqW / 14;
      pctx.font = `500 15px ${CAR_FONT_UI}`; pctx.fillStyle = '#e2e8f0'; pctx.textAlign = 'right';
      pctx.fillText('12', eqX - 24, eqY + 6);
      pctx.fillText('0', eqX - 24, midY + 5);
      pctx.fillText('-12', eqX - 24, eqY + eqH + 6);

      if (this.showEqLine !== false) {
        pctx.beginPath();
        for (let i = 0; i < 14; i++) {
          const fx = eqX + (i + 0.5) * colW;
          const fy = midY - (this._es14Gains[i] / 12) * (eqH * 0.5);
          if (i === 0) pctx.moveTo(fx, fy); else pctx.lineTo(fx, fy);
        }
        pctx.strokeStyle = 'rgba(244, 202, 70, 0.38)'; pctx.lineWidth = 2; pctx.stroke();
      }

      for (let i = 0; i < 14; i++) {
        const cx = eqX + (i + 0.5) * colW;
        const isSel = i === selBand;
        const dashW = colW * 0.68;
        for (let s = 0; s <= 8; s++) {
          const ly = Math.round(eqY + (s / 8) * eqH);
          const major = s === 0 || s === 4 || s === 8;
          pctx.fillStyle = isSel
            ? (major ? 'rgba(244, 202, 70, 0.85)' : 'rgba(244, 202, 70, 0.42)')
            : (major ? 'rgba(226, 232, 240, 0.52)' : 'rgba(148, 163, 184, 0.34)');
          pctx.fillRect(cx - dashW * 0.5, ly, dashW, major ? 1.6 : 1.1);
        }
        const py = midY - (this._es14Gains[i] / 12) * (eqH * 0.5);
        const pw = colW * 0.68, ph = 18;
        this._addHit(cx - colW * 0.45, eqY - 10, colW * 0.9, eqH + 20, 'esSlider', i, eqY, eqY + eqH, CAR_ES14_LABELS[i]);
        pctx.fillStyle = 'rgba(0,0,0,0.45)';
        pctx.beginPath(); pctx.roundRect(cx - pw * 0.5, py - ph * 0.5 + 2, pw, ph, 3); pctx.fill();
        pctx.fillStyle = pillGold;
        pctx.beginPath(); pctx.roundRect(cx - pw * 0.5, py - ph * 0.5, pw, ph, 3); pctx.fill();
        pctx.fillStyle = 'rgba(255,255,255,0.75)';
        pctx.fillRect(cx - pw * 0.46, py - 0.8, pw * 0.92, 1.6);

        pctx.font = `${isSel ? 700 : 500} 14.5px ${CAR_FONT_UI}`;
        pctx.fillStyle = isSel ? '#ffffff' : '#cbd5e1'; pctx.textAlign = 'center';
        pctx.fillText(CAR_ES14_LABELS[i], cx, eqY + eqH + 34);
      }

      const selX = eqX + (selBand + 0.5) * colW;
      const drawNudge = (ny, isUp, act) => {
        const hitIdx = this._addHit(selX - 24, ny - 24, 48, 48, act, 0, 0, 0, isUp ? 'EQ UP' : 'EQ DOWN');
        pctx.fillStyle = hitIdx >= 0 && this.hoverIdx === hitIdx ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.08)';
        pctx.beginPath(); pctx.arc(selX, ny, 22, 0, Math.PI * 2); pctx.fill();
        pctx.strokeStyle = '#f8fafc'; pctx.lineWidth = 2.4; pctx.beginPath();
        if (isUp) { pctx.moveTo(selX - 8, ny + 4); pctx.lineTo(selX, ny - 5); pctx.lineTo(selX + 8, ny + 4); }
        else { pctx.moveTo(selX - 8, ny - 4); pctx.lineTo(selX, ny + 5); pctx.lineTo(selX + 8, ny - 4); }
        pctx.stroke();
      };
      drawNudge(eqY + eqH + 74, true, 'esNudgeUp');
      drawNudge(eqY + eqH + 128, false, 'esNudgeDown');
      this._finishCarLens(pctx, sx, sy, sw, sh, 6, 0.055);

      const chinY = sy + sh + 26;
      pctx.fillStyle = 'rgba(255,255,255,0.78)';
      pctx.fillRect(rx + 66, chinY - 2, 108, 2.2);
      pctx.fillRect(rx + rw - 246, chinY - 2, 108, 2.2);
      drawSonyLogo(pctx, rx + rw * 0.5, chinY + 7, 11, { finish: 'chrome', align: 'center' });
      const esX = rx + rw - 72, esY = chinY - 7;
      pctx.fillStyle = 'rgba(232, 206, 134, 0.88)'; pctx.font = `700 6.5px ${CAR_FONT_UI}`; pctx.textAlign = 'center';
      pctx.fillText('MOBILE', esX + 18, esY - 3);
      drawSonyEsBadge(pctx, esX, esY, 17, { finish: 'gold' });

      return { eqX, eqY, eqW, eqH, colW, esBtns };
    }, (dctx, _rx, _ry, _rw, _rh, L) => {
      if (L.esBtns) {
        const effDpr = this._curEffDpr || 2;
        for (let i = 0; i < L.esBtns.length; i++) {
          const b = L.esBtns[i];
          const isLit = (b.act === 'soundfield' && !this._curMasterBypass && this._curSoundfield === b.prm)
            || (b.act === 'dbfb' && this._curDbfb)
            || (b.act === 'toggleMasterBypass' && this._curMasterBypass);
          if (isLit) {
            const col = b.act === 'toggleMasterBypass' ? '#ef4444' : (b.act === 'dbfb' ? '#38bdf8' : pillGold);
            const gSpr = deckPlateCache.getGlowSprite(col, 16, effDpr);
            if (gSpr) {
              dctx.save();
              dctx.globalCompositeOperation = 'lighter';
              dctx.globalAlpha = 0.28;
              dctx.drawImage(gSpr.canvas, b.x + b.w * 0.5 - gSpr.half, b.y + b.h * 0.5 - gSpr.half, gSpr.size, gSpr.size);
              dctx.restore();
            }
            dctx.strokeStyle = col;
            dctx.lineWidth = 1.6;
            dctx.beginPath();
            dctx.roundRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2, 15);
            dctx.stroke();
          }
        }
      }
      if (!this.esShowRta || !Number.isFinite(this._energy) || this._energy <= 0.002) return;
      const { eqX, eqY, eqW, eqH, colW } = L;
      dctx.beginPath();
      dctx.moveTo(eqX, eqY + eqH);
      for (let i = 0; i < 14; i++) {
        const sv = Number.isFinite(this._spec14[i]) ? Math.max(0, Math.min(1, this._spec14[i])) : 0;
        dctx.lineTo(eqX + (i + 0.5) * colW, eqY + eqH - sv * eqH);
      }
      dctx.lineTo(eqX + eqW, eqY + eqH);
      dctx.closePath();
      dctx.fillStyle = 'rgba(244, 202, 70, 0.14)';
      dctx.fill();
      dctx.strokeStyle = 'rgba(244, 202, 70, 0.55)';
      dctx.lineWidth = 1.6;
      dctx.stroke();
      const rtaGlow = deckPlateCache.getGlowSprite(pillGold, 18, this._curEffDpr || 2);
      if (rtaGlow) {
        dctx.save();
        dctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 14; i++) {
          const sv = Number.isFinite(this._spec14[i]) ? Math.max(0, Math.min(1, this._spec14[i])) : 0;
          if (sv <= 0.25) continue;
          const gx = eqX + (i + 0.5) * colW;
          const gy = eqY + eqH - sv * eqH;
          dctx.globalAlpha = Math.min(0.32, sv * 0.30);
          dctx.drawImage(rtaGlow.canvas, gx - rtaGlow.half, gy - rtaGlow.half, rtaGlow.size, rtaGlow.size);
        }
        dctx.restore();
      }
    });
  }

  /* ========================================================================
     9. 1992 JDM DREAM CENTER CONSOLE (Ref: image_9 + OEL Dolphin Deck)
     ======================================================================== */
  _drawJdmTower(ctx, w, h, data) {
    this._updateSpectrumBands(data, CAR_XE744_FREQS, this._spec20, this._peak20, 20);
    this._updateSpectrumBands(data, CAR_ALP7930_FREQS, this._spec12, this._peak12, 12);
    const { rx, ry, rw, rh } = this._beginCarStage(ctx, w, h, 980, 610, 'jdm');

    const mats = this._ensureMaterials(ctx);
    // Warm 90s Coupe Tan/Beige Outer Dashboard Leatherette Console Bolsters
    ctx.save();
    ctx.beginPath(); ctx.roundRect(rx, ry, rw, rh, 22); ctx.clip();
    ctx.fillStyle = mats.tan; ctx.fillRect(rx, ry, rw, rh);
    ctx.fillStyle = this._lgrad(ctx, 'jdmtan', rx, ry, rx + rw, ry, [
      0, 'rgba(0,0,0,0.28)', 0.16, 'rgba(255,255,255,0.06)', 0.5, 'rgba(0,0,0,0)', 0.84, 'rgba(255,255,255,0.06)', 1, 'rgba(0,0,0,0.34)',
    ]);
    ctx.fillRect(rx, ry, rw, rh);
    ctx.restore();

    // Inner Sculpted Dark Charcoal Center Console Bezel Frame
    const cx = rx + 64, cy = ry + 18, cw = rw - 128, ch = rh - 36;
    ctx.fillStyle = '#181a1f';
    ctx.beginPath(); ctx.roundRect(cx, cy, cw, ch, 26); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1.6; ctx.stroke();

    // Top Strip: Hazard Red Triangle Button | Recessed Green 12:14 Clock | OEM Blank Plug
    this._drawCarBtn(ctx, cx + 44, cy + 28, 174, 52, '', { action: 'pink', rad: 6 });
    ctx.fillStyle = '#dc2626';
    ctx.beginPath(); ctx.roundRect(cx + 88, cy + 37, 86, 34, 4); ctx.fill();
    ctx.strokeStyle = '#fecaca'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx + 131, cy + 44); ctx.lineTo(cx + 143, cy + 64); ctx.lineTo(cx + 119, cy + 64); ctx.closePath(); ctx.stroke();

    // Recessed Green 4-Digit VFD Automotive Dash Clock (`12:14` or live time!)
    this._beginCarLens(ctx, cx + 294, cy + 16, 260, 82, '#03120e', 6);
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const cCol = '#58f2dc';
    this._draw7Seg(ctx, hh[0], cx + 332, cy + 32, 22, 42, cCol, 'rgba(88,242,220,0.07)', 'rgba(88,242,220,0.16)');
    this._draw7Seg(ctx, hh[1], cx + 370, cy + 32, 22, 42, cCol, 'rgba(88,242,220,0.07)');
    ctx.fillStyle = ((this._time | 0) % 2 === 0) ? cCol : 'rgba(88,242,220,0.22)';
    ctx.fillRect(cx + 412, cy + 44, 5, 5);
    ctx.fillRect(cx + 410, cy + 60, 5, 5);
    this._draw7Seg(ctx, mm[0], cx + 432, cy + 32, 22, 42, cCol, 'rgba(88,242,220,0.07)');
    this._draw7Seg(ctx, mm[1], cx + 470, cy + 32, 22, 42, cCol, 'rgba(88,242,220,0.07)');
    this._finishCarLens(ctx, cx + 294, cy + 16, 260, 82, 6, 0.08);

    this._drawCarBtn(ctx, cx + cw - 218, cy + 28, 174, 52, '', { rad: 6 });

    // Double-DIN Metallic Cage
    const dx = cx + 48, dw = cw - 96;

    // Upper DIN: Compact Sony XE-744 Graphic Equalizer
    const uY = cy + 124, uH = 196;
    this._drawDinBezel(ctx, dx, uY, dw, uH, 'dash', 6);
    ctx.font = `700 14px ${CAR_FONT_SERIF}`; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'left';
    drawSonyLogo(ctx, dx + 22, uY + 24, 12, { finish: 'copper', plate: true });
    ctx.font = `600 9px ${CAR_FONT_UI}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'right';
    ctx.fillText('SYNTHESIZED GRAPHIC EQUALIZER XE-744', dx + dw - 62, uY + 22);

    this._drawCarBtn(ctx, dx + 14, uY + 34, 46, 20, 'SUBW', { fontSize: 7.5, textCol: '#f5b078', action: 'dbfb' });
    this._drawCarBtn(ctx, dx + 14, uY + 62, 46, 20, 'FAD', { fontSize: 7.5, textCol: '#f5b078', action: 'xe744Ilm' });
    this._drawCarBtn(ctx, dx + 14, uY + 92, 46, 36, '+', { fontSize: 13, textCol: '#f5b078', action: 'volUp' });
    this._drawCarBtn(ctx, dx + 14, uY + 132, 46, 36, '-', { fontSize: 15, textCol: '#f5b078', action: 'volDown' });

    this._drawCarBtn(ctx, dx + dw - 60, uY + 34, 46, 20, 'DIM', { fontSize: 7.5, textCol: '#f5b078', action: 'dimmer' });
    this._drawCarBtn(ctx, dx + dw - 60, uY + 62, 46, 20, 'ILM', { fontSize: 7.5, textCol: '#f5b078', action: 'xe744Ilm' });
    this._drawCarBtn(ctx, dx + dw - 60, uY + 92, 46, 36, 'EQ', { fontSize: 9, textCol: '#f5b078', action: 'eqPreset', param: 'sonyClear' });
    this._drawCarBtn(ctx, dx + dw - 60, uY + 132, 46, 36, 'DSPL', { fontSize: 8.5, textCol: '#f5b078', action: 'jdmOel' });

    this._beginCarLens(ctx, dx + 74, uY + 32, dw - 148, 134, '#05080d', 6);
    const sx = dx + 130, sw = dw - 294, sy = uY + 42, sh = 104;
    const scW = sw / 20;
    const uCol = this.xe744Ilm === 1 ? '#b8ef42' : '#ffa72b';
    for (let c = 0; c < 20; c++) {
      const lit = Math.round(this._spec20[c] * 12);
      const bx = sx + c * scW + 2;
      for (let r = 0; r < 12; r++) {
        const py2 = sy + sh - (r + 1) * (sh / 12);
        const on = r < lit;
        ctx.fillStyle = !on ? 'rgba(200,220,255,0.06)' : (r < 5 ? '#3b82f6' : (r === 5 ? '#fef08a' : uCol));
        ctx.fillRect(bx, py2, scW - 4, (sh / 12) - 1.6);
      }
    }
    ctx.font = `800 10px ${CAR_FONT_UI}`; ctx.fillStyle = '#38bdf8'; ctx.textAlign = 'center';
    ctx.fillRect(dx + dw - 140, uY + 44, 50, 32);
    ctx.fillStyle = '#041222'; ctx.fillText('FRONT', dx + dw - 115, uY + 64);
    this._draw7Seg(ctx, '5', dx + dw - 126, uY + 92, 22, 42, '#fde047', 'rgba(255,255,255,0.06)');
    this._finishCarLens(ctx, dx + 74, uY + 32, dw - 148, 134, 6, 0.065);

    // Lower DIN: Late-90s Organic EL (OEL) Jumping Dolphin Animated Head Unit
    const lY = uY + uH + 14, lH = 212;
    this._drawDinBezel(ctx, dx, lY, dw, lH, 'gunmetal', 6);

    // Left OEL Rotary Knob + Right Tactile Backlit Action Buttons
    this._drawCarKnob(ctx, dx + 56, lY + lH * 0.5, 32, this.volume, {
      haloCol: '#38bdf8', haloGlow: 'rgba(56,189,248,0.28)', action: 'volKnob',
    });
    this._drawCarBtn(ctx, dx + dw - 96, lY + 26, 78, 36, 'ANIM', { textCol: '#7dd3fc', litBar: '#38bdf8', action: 'jdmOel', fontSize: 9.5 });
    this._drawCarBtn(ctx, dx + dw - 96, lY + 72, 78, 36, this._isPlaying ? 'PAUSE' : 'PLAY', { textCol: '#7dd3fc', action: 'playPause', fontSize: 9 });
    this._drawCarBtn(ctx, dx + dw - 96, lY + 118, 78, 36, 'EQ CURVE', { textCol: '#fde047', action: 'eqPreset', param: 'sub', fontSize: 8.5 });
    this._drawCarBtn(ctx, dx + dw - 96, lY + 164, 78, 32, 'BASS', { textCol: '#7dd3fc', action: 'dbfb', fontSize: 8.5 });

    // Wide High-Contrast Icy-Cyan OEL Pixel Matrix Screen
    const ox = dx + 112, oy = lY + 26, ow = dw - 224, oh = lH - 52;
    this._beginCarLens(ctx, ox, oy, ow, oh, '#020b14', 8);

    const ac = this.accentColor;
    const oelPx = ac ? ac.hex : '#92e5ff';
    const oelSub = '#0ea5e9';
    const pxS = 5.5;

    // Fine 2px dot-matrix OEL background pixel raster grid texture
    ctx.fillStyle = 'rgba(56, 189, 248, 0.05)';
    for (let gx = ox + 8; gx < ox + ow - 8; gx += pxS) {
      for (let gy = oy + 8; gy < oy + oh - 8; gy += pxS) {
        ctx.fillRect(gx, gy, pxS - 1.5, pxS - 1.5);
      }
    }

    if (this.jdmOelMode === 0) {
      // Iconic Animated Jumping OEL Dolphins arcing over sparkling pixel ocean waves!
      this._drawDotText(ctx, 'FM1 A2   97.1MHz', ox + 16, oy + 12, 2.2, 0.7, oelPx, 'rgba(146,229,255,0.2)');
      // Starlight twinkles
      for (let st = 0; st < 8; st++) {
        const sx2 = ox + 28 + st * (ow * 0.11);
        const sy2 = oy + 32 + (st % 3) * 14;
        ctx.fillStyle = ((this._time * 3 + st) | 0) % 2 ? '#ffffff' : oelSub;
        ctx.fillRect(sx2, sy2, 4, 4);
      }
      // Twin animated leaping dolphins
      for (let d = 0; d < 2; d++) {
        const ph = (this._time * 0.52 + d * 0.44) % 1;
        const dpx = ox + 40 + ph * (ow - 140);
        const dpy = oy + 96 - Math.sin(ph * Math.PI) * (54 + this._bass * 20);
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 14; c++) {
            if ((CAR_OEL_DOLPHIN[r] >> (13 - c)) & 1) {
              ctx.fillStyle = r < 3 ? '#ffffff' : oelPx;
              ctx.fillRect(dpx + c * 5, dpy + r * 5, 3.8, 3.8);
            }
          }
        }
      }
      // Pixel wave crest driven by audio spectrum
      for (let i = 0; i < 42; i++) {
        const barH = 12 + this._spec12[i % 12] * 34 + Math.sin(i * 0.4 + this._time * 4) * 6;
        const wx2 = ox + 12 + i * ((ow - 24) / 42);
        const cols = Math.round(barH / 5);
        for (let r = 0; r < cols; r++) {
          ctx.fillStyle = r === cols - 1 ? '#ffffff' : oelSub;
          ctx.fillRect(wx2, oy + oh - 12 - r * 5, 7, 3.5);
        }
      }
    } else if (this.jdmOelMode === 1) {
      // Midnight Highway Perspective Grid rushing toward viewer
      const hY = oy + oh * 0.42;
      ctx.strokeStyle = oelPx; ctx.lineWidth = 2;
      for (let l = -4; l <= 4; l++) {
        ctx.beginPath();
        ctx.moveTo(ox + ow * 0.5 + l * 10, hY);
        ctx.lineTo(ox + ow * 0.5 + l * 65, oy + oh - 4);
        ctx.stroke();
      }
      for (let z = 0; z < 5; z++) {
        const u = ((z / 5) + this._time * (0.4 + this._energy * 1.1)) % 1;
        const py2 = hY + (u * u) * (oh * 0.56);
        ctx.fillStyle = oelPx; ctx.fillRect(ox + 16, py2, ow - 32, 2.5);
      }
      this._drawDotText(ctx, `TOUGE HIGHWAY  ${this._trackTitle.slice(0, 12)}`, ox + 16, oy + 14, 2.5, 0.7, '#ffffff');
    } else if (this.jdmOelMode === 2) {
      // Twin OEL Analog Speedo / Boost Gauges
      for (let g = 0; g < 2; g++) {
        const gx = ox + (g === 0 ? 110 : ow - 110), gy = oy + oh * 0.56, gr = 48;
        ctx.strokeStyle = oelSub; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(gx, gy, gr, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke();
        const val = g === 0 ? this._bass : this._high;
        const ang = Math.PI * 0.75 + val * Math.PI * 1.5;
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + Math.cos(ang) * (gr - 8), gy + Math.sin(ang) * (gr - 8)); ctx.stroke();
      }
      this._drawDotText(ctx, 'BOOST   RPM', ox + ow * 0.5 - 64, oy + 16, 2.4, 0.7, oelPx);
    } else {
      // 3D Isometric Pixel Columns
      const bw = (ow - 48) / 12;
      for (let b = 0; b < 12; b++) {
        const val = this._spec12[b];
        const colH = val * (oh - 44);
        const bx = ox + 24 + b * bw;
        const by = oy + oh - 16 - colH;
        ctx.fillStyle = oelSub; ctx.fillRect(bx, by, bw - 8, colH);
        ctx.fillStyle = '#ffffff'; ctx.fillRect(bx, by, bw - 8, 5);
      }
      this._drawDotText(ctx, 'OEL 3D MATRIX', ox + 18, oy + 12, 2.4, 0.7, oelPx);
    }

    this._finishCarLens(ctx, ox, oy, ow, oh, 8, 0.085);
    this._endCarStage(ctx);
  }

  _cleanDotTitle(str, maxLen = 14) {
    if (this._dotTitleKey === str && this._dotTitleMax === maxLen) return this._dotTitleVal;
    const s = String(str || 'SONORA').toUpperCase().split('·')[0].trim();
    const out = s.replace(/[^A-Z0-9 :/+-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen) || 'SONORA';
    this._dotTitleKey = str;
    this._dotTitleMax = maxLen;
    this._dotTitleVal = out;
    return out;
  }

  _updateDampedVU(data) {
    const rawRms = data?.rmsLin;
    const safeRms = Number.isFinite(rawRms) && rawRms > 0 ? Math.min(4, rawRms) : 0;
    const silent = !data || safeRms <= 0.00012;
    if (silent) {
      const decay = Math.exp(-this._dt * 28);
      this._vuL = (Number.isFinite(this._vuL) ? this._vuL : 0) * decay;
      this._vuR = (Number.isFinite(this._vuR) ? this._vuR : 0) * decay;
      this._vuPkL = (Number.isFinite(this._vuPkL) ? this._vuPkL : 0) * decay;
      this._vuPkR = (Number.isFinite(this._vuPkR) ? this._vuPkR : 0) * decay;
      if (this._vuL < 0.0015) this._vuL = 0;
      if (this._vuR < 0.0015) this._vuR = 0;
      if (this._vuPkL < 0.0015) this._vuPkL = 0;
      if (this._vuPkR < 0.0015) this._vuPkR = 0;
      return;
    }
    const rawL = data.rmsL ?? safeRms;
    const rawR = data.rmsR ?? safeRms;
    const safeL = Number.isFinite(rawL) && rawL > 0 ? Math.min(4, rawL) : 0;
    const safeR = Number.isFinite(rawR) && rawR > 0 ? Math.min(4, rawR) : 0;
    const lTgt = Math.min(1, Math.pow(safeL, 0.50) * 1.62);
    const rTgt = Math.min(1, Math.pow(safeR, 0.50) * 1.62);
    const att = 1 - Math.exp(-this._dt * 32);
    const rel = 1 - Math.exp(-this._dt * 14);
    const curL = Number.isFinite(this._vuL) ? this._vuL : 0;
    const curR = Number.isFinite(this._vuR) ? this._vuR : 0;
    this._vuL = Math.max(0, Math.min(1, curL + (lTgt - curL) * (lTgt > curL ? att : rel)));
    this._vuR = Math.max(0, Math.min(1, curR + (rTgt - curR) * (rTgt > curR ? att : rel)));
    const pkl = Number.isFinite(this._vuPkL) ? this._vuPkL : 0;
    const pkr = Number.isFinite(this._vuPkR) ? this._vuPkR : 0;
    this._vuPkL = Math.max(this._vuL, Math.min(1, pkl - this._dt * 0.42));
    this._vuPkR = Math.max(this._vuR, Math.min(1, pkr - this._dt * 0.42));
  }

  _updateLegendVU(data) {
    const silent = !data || (data.rmsLin || 0) <= 0.00012;
    if (silent) {
      const dec = Math.exp(-this._dt * 28);
      this._lVuL *= dec;
      this._lVuR *= dec;
      this._lVuPkL *= dec;
      this._lVuPkR *= dec;
      if (this._lVuL < 0.0015) this._lVuL = 0;
      if (this._lVuR < 0.0015) this._lVuR = 0;
      if (this._lVuPkL < 0.0015) this._lVuPkL = 0;
      if (this._lVuPkR < 0.0015) this._lVuPkR = 0;
      return;
    }
    const lTgt = Math.min(1, Math.pow(data.rmsL ?? data.rmsLin ?? 0, 0.50) * 1.62);
    const rTgt = Math.min(1, Math.pow(data.rmsR ?? data.rmsLin ?? 0, 0.50) * 1.62);
    const att = 1 - Math.exp(-this._dt * 32);
    const rel = 1 - Math.exp(-this._dt * 14);
    this._lVuL += (lTgt - this._lVuL) * (lTgt > this._lVuL ? att : rel);
    this._lVuR += (rTgt - this._lVuR) * (rTgt > this._lVuR ? att : rel);
    this._lVuPkL = Math.max(this._lVuL, this._lVuPkL - this._dt * 0.42);
    this._lVuPkR = Math.max(this._lVuR, this._lVuPkR - this._dt * 0.42);
  }

  _drawAnalogVuPod(ctx, cx, cy, r, val, pkVal, chLabel, opts = {}) {
    const faceBg = opts.faceBg || '#fef3c7';
    const warmGlow = opts.warmGlow || 'rgba(255, 198, 105, 0.42)';
    const scaleCol = opts.scaleCol || '#1f2937';
    const redCol = opts.redCol || '#dc2626';
    const needleCol = opts.needleCol || '#0f172a';
    const bezelCol = opts.bezelCol || '#1e293b';

    ctx.fillStyle = bezelCol;
    ctx.beginPath(); ctx.arc(cx, cy, r + 6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = opts.rimCol || 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy, r + 5.5, 0, Math.PI * 2); ctx.stroke();

    ctx.fillStyle = this._rgrad(ctx, `vupod:${cx | 0}:${cy | 0}:${r | 0}:${faceBg}`, cx, cy - r * 0.35, r * 0.1, cx, cy, r, [
      0, warmGlow === 'blue' ? '#1e40af' : '#fffbeb',
      0.68, faceBg,
      1, warmGlow === 'blue' ? '#091430' : '#d99a4e',
    ]);
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();

    const a0 = Math.PI * 1.18, a1 = Math.PI * 1.82;
    const a0db = a0 + 0.72 * (a1 - a0);
    const pivY = cy + r * 0.44;
    const arcR = r * 0.96;
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = scaleCol;
    ctx.beginPath(); ctx.arc(cx, pivY, arcR * 0.84, a0, a0db); ctx.stroke();
    ctx.strokeStyle = redCol;
    ctx.beginPath(); ctx.arc(cx, pivY, arcR * 0.84, a0db, a1); ctx.stroke();

    const ticks = [-20, -10, -7, -5, -3, 0, 1, 2, 3];
    ctx.font = `700 ${Math.max(6.5, r * 0.13)}px ${CAR_FONT_MONO}`;
    ctx.textAlign = 'center';
    for (let i = 0; i < ticks.length; i++) {
      const u = i / (ticks.length - 1);
      const ang = a0 + u * (a1 - a0);
      const isRed = ticks[i] >= 0;
      ctx.strokeStyle = isRed ? redCol : scaleCol;
      ctx.lineWidth = (i === 0 || i === 5 || i === 8) ? 1.8 : 1.1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * (arcR * 0.84), pivY + Math.sin(ang) * (arcR * 0.84));
      ctx.lineTo(cx + Math.cos(ang) * (arcR * 0.95), pivY + Math.sin(ang) * (arcR * 0.95));
      ctx.stroke();
      if (i === 0 || i === 1 || i === 3 || i === 5 || i === 8) {
        ctx.fillStyle = isRed ? redCol : scaleCol;
        ctx.fillText(ticks[i] > 0 ? `+${ticks[i]}` : `${ticks[i]}`, cx + Math.cos(ang) * (arcR * 0.68), pivY + Math.sin(ang) * (arcR * 0.68) + 3);
      }
    }

    ctx.font = `800 ${Math.max(7.5, r * 0.16)}px ${CAR_FONT_UI}`;
    ctx.fillStyle = scaleCol;
    ctx.fillText('VU', cx, cy + r * 0.04);
    if (chLabel) {
      ctx.font = `700 ${Math.max(6.5, r * 0.12)}px ${CAR_FONT_MONO}`;
      ctx.fillStyle = opts.subTextCol || scaleCol;
      ctx.fillText(chLabel, cx, cy + r * 0.22);
    }

    if (pkVal > 0.015) {
      const pkAng = a0 + Math.min(1, pkVal) * (a1 - a0);
      ctx.strokeStyle = redCol;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(pkAng) * (arcR * 0.76), pivY + Math.sin(pkAng) * (arcR * 0.76));
      ctx.lineTo(cx + Math.cos(pkAng) * (arcR * 0.93), pivY + Math.sin(pkAng) * (arcR * 0.93));
      ctx.stroke();
    }

    const nAng = a0 + Math.min(1, val) * (a1 - a0);
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx + 2, pivY + 2);
    ctx.lineTo(cx + 2 + Math.cos(nAng) * (arcR * 0.90), pivY + 2 + Math.sin(nAng) * (arcR * 0.90));
    ctx.stroke();

    ctx.strokeStyle = needleCol;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(cx, pivY);
    ctx.lineTo(cx + Math.cos(nAng) * (arcR * 0.90), pivY + Math.sin(nAng) * (arcR * 0.90));
    ctx.stroke();

    ctx.fillStyle = '#111827';
    ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 0.16, Math.PI * 0.84); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  }

  _drawAnalogVuPodStatic(ctx, cx, cy, r, chLabel, opts = {}) {
    const faceBg = opts.faceBg || '#fef3c7';
    const warmGlow = opts.warmGlow || 'rgba(255, 198, 105, 0.42)';
    const scaleCol = opts.scaleCol || '#1f2937';
    const redCol = opts.redCol || '#dc2626';
    const bezelCol = opts.bezelCol || '#1e293b';

    ctx.fillStyle = bezelCol;
    ctx.beginPath(); ctx.arc(cx, cy, r + 6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = opts.rimCol || 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy, r + 5.5, 0, Math.PI * 2); ctx.stroke();

    ctx.fillStyle = this._rgrad(ctx, `vupod:${cx | 0}:${cy | 0}:${r | 0}:${faceBg}`, cx, cy - r * 0.35, r * 0.1, cx, cy, r, [
      0, warmGlow === 'blue' ? '#1e40af' : '#fffbeb',
      0.68, faceBg,
      1, warmGlow === 'blue' ? '#091430' : '#d99a4e',
    ]);
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();

    const a0 = Math.PI * 1.18, a1 = Math.PI * 1.82;
    const a0db = a0 + 0.72 * (a1 - a0);
    const pivY = cy + r * 0.44;
    const arcR = r * 0.96;
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = scaleCol;
    ctx.beginPath(); ctx.arc(cx, pivY, arcR * 0.84, a0, a0db); ctx.stroke();
    ctx.strokeStyle = redCol;
    ctx.beginPath(); ctx.arc(cx, pivY, arcR * 0.84, a0db, a1); ctx.stroke();

    const ticks = [-20, -10, -7, -5, -3, 0, 1, 2, 3];
    ctx.font = `700 ${Math.max(6.5, r * 0.13)}px ${CAR_FONT_MONO}`;
    ctx.textAlign = 'center';
    for (let i = 0; i < ticks.length; i++) {
      const ang = a0 + (i / (ticks.length - 1)) * (a1 - a0);
      const isRed = ticks[i] >= 0;
      ctx.strokeStyle = isRed ? redCol : scaleCol;
      ctx.lineWidth = (i === 0 || i === 5 || i === 8) ? 1.8 : 1.1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * (arcR * 0.84), pivY + Math.sin(ang) * (arcR * 0.84));
      ctx.lineTo(cx + Math.cos(ang) * (arcR * 0.95), pivY + Math.sin(ang) * (arcR * 0.95));
      ctx.stroke();
      if (i === 0 || i === 1 || i === 3 || i === 5 || i === 8) {
        ctx.fillStyle = isRed ? redCol : scaleCol;
        ctx.fillText(ticks[i] > 0 ? `+${ticks[i]}` : `${ticks[i]}`, cx + Math.cos(ang) * (arcR * 0.68), pivY + Math.sin(ang) * (arcR * 0.68) + 3);
      }
    }
    ctx.font = `800 ${Math.max(7.5, r * 0.16)}px ${CAR_FONT_UI}`;
    ctx.fillStyle = scaleCol;
    ctx.fillText('VU', cx, cy + r * 0.04);
    if (chLabel) {
      ctx.font = `700 ${Math.max(6.5, r * 0.12)}px ${CAR_FONT_MONO}`;
      ctx.fillStyle = opts.subTextCol || scaleCol;
      ctx.fillText(chLabel, cx, cy + r * 0.22);
    }
  }

  _drawAnalogVuPodDynamic(ctx, cx, cy, r, val, pkVal, opts = {}) {
    const redCol = opts.redCol || '#dc2626';
    const needleCol = opts.needleCol || '#0f172a';
    const a0 = Math.PI * 1.18, a1 = Math.PI * 1.82;
    const pivY = cy + r * 0.44;
    const arcR = r * 0.96;

    if (pkVal > 0.015) {
      const pkAng = a0 + Math.min(1, pkVal) * (a1 - a0);
      ctx.strokeStyle = redCol; ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(pkAng) * (arcR * 0.76), pivY + Math.sin(pkAng) * (arcR * 0.76));
      ctx.lineTo(cx + Math.cos(pkAng) * (arcR * 0.93), pivY + Math.sin(pkAng) * (arcR * 0.93));
      ctx.stroke();
    }
    const nAng = a0 + Math.min(1, val) * (a1 - a0);
    const ca = Math.cos(nAng), sa = Math.sin(nAng);
    ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(cx + 2, pivY + 2); ctx.lineTo(cx + 2 + ca * (arcR * 0.90), pivY + 2 + sa * (arcR * 0.90)); ctx.stroke();
    ctx.strokeStyle = needleCol; ctx.lineWidth = 2.1;
    ctx.beginPath(); ctx.moveTo(cx, pivY); ctx.lineTo(cx + ca * (arcR * 0.90), pivY + sa * (arcR * 0.90)); ctx.stroke();

    ctx.fillStyle = '#111827';
    ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 0.16, Math.PI * 0.84); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  }

  _drawNakamichiCD700(ctx, w, h, data) {
    this._updateSpectrumBands(data, CAR_HOIST_FREQ_13, this._spec13, this._peak13, 13);
    this._updateDampedVU(data);
    const ac = this.accentColor;
    const nakCol = ac ? ac.hex : (this.nakIlm === 0 ? '#ffa828' : '#4ef288');
    const nakGlow = this.nakIlm === 0 ? 'rgba(255,168,40,0.22)' : 'rgba(78,242,136,0.22)';
    const titleShort = this._cleanDotTitle(this._trackTitle, 14);
    const variantKey = `m:${this.nakMode}|ilm:${this.nakIlm}|dir:${this.nakDirect ? 1 : 0}|play:${this._isPlaying ? 1 : 0}|vol:${Math.round(this.volume * 100)}|tone:${Math.round(this._nakTone * 100)}|t:${titleShort}`;

    this._renderWithCarPlate(ctx, w, h, 'car-nakamichi-cd700', 1100, 376, 'dash', variantKey, (pctx, rx, ry, rw, rh) => {
      this._drawDinBezel(pctx, rx, ry, rw, rh, 'piano', 8);
      pctx.fillStyle = '#040507'; pctx.fillRect(rx + 260, ry + 18, rw - 520, 8);
      drawHardwareEmblem(pctx, 'NAKAMICHI', rx + 34, ry + 34, 15, { align: 'left', finish: 'chrome' });
      pctx.font = `600 9.5px ${CAR_FONT_MONO}`; pctx.fillStyle = '#94a3b8'; pctx.textAlign = 'right';
      pctx.fillText('CD-700II // 24-BIT AUDIOPHILE REFERENCE CD TUNER', rx + rw - 34, ry + 32);

      this._drawCarKnob(pctx, rx + 92, ry + 150, 44, this.volume, { haloCol: nakCol, haloGlow: nakGlow, action: 'volKnob' });
      this._drawCarKnob(pctx, rx + rw - 92, ry + 150, 44, this._nakTone, { haloCol: nakCol, haloGlow: nakGlow, action: 'nakTone' });
      pctx.font = `700 8.5px ${CAR_FONT_MONO}`; pctx.fillStyle = '#cbd5e1'; pctx.textAlign = 'center';
      pctx.fillText('VOLUME', rx + 92, ry + 220);
      pctx.fillText('TONE / BAL', rx + rw - 92, ry + 220);

      const nx = rx + 178, ny = ry + 48, nw = rw - 356, nh = 240;
      this._addHit(nx, ny, nw, nh, 'nakMode');
      this._beginCarLens(pctx, nx, ny, nw, nh, '#040507', 8);
      this._drawDotText(pctx, `CD  24B  ${titleShort}`, nx + 18, ny + 14, 2.3, 0.7, nakCol, nakGlow);
      pctx.font = `700 8.5px ${CAR_FONT_MONO}`; pctx.fillStyle = nakCol; pctx.textAlign = 'right';
      pctx.fillText(`${this.nakDirect ? 'DIRECT PATH' : 'PREAMP'}  ${this.nakIlm === 0 ? 'AMBER' : 'GREEN'}`, nx + nw - 16, ny + 24);

      if (this.nakMode === 0) {
        const barW = nw - 96;
        const step = barW / 32;
        const segW = step - 2.5;
        for (let ch = 0; ch < 2; ch++) {
          const by2 = ny + 54 + ch * 26;
          pctx.font = `700 8.5px ${CAR_FONT_MONO}`; pctx.fillStyle = '#94a3b8'; pctx.textAlign = 'left';
          pctx.fillText(ch === 0 ? 'L' : 'R', nx + 18, by2 + 12);
          pctx.fillStyle = 'rgba(255,255,255,0.06)';
          for (let s = 0; s < 32; s++) pctx.fillRect(nx + 42 + s * step, by2 + 3, segW, 12);
        }
      } else if (this.nakMode === 1) {
        this._drawAnalogVuPodStatic(pctx, nx + nw * 0.28, ny + nh * 0.58, 76, 'LEFT', { faceBg: '#fef08a', warmGlow: 'amber', bezelCol: '#111827' });
        this._drawAnalogVuPodStatic(pctx, nx + nw * 0.72, ny + nh * 0.58, 76, 'RIGHT', { faceBg: '#fef08a', warmGlow: 'amber', bezelCol: '#111827' });
      } else {
        pctx.fillStyle = '#1e293b'; pctx.fillRect(nx + 64, ny + nh - 34, nw - 128, 12);
      }
      this._finishCarLens(pctx, nx, ny, nw, nh, 8, 0.055);

      // Flanking compact Soundfield & DSP control pills
      const nakDspBtns = [
        { x: rx + 26, y: ry + rh - 48, w: 56, h: 28, lbl: 'DBFB', act: 'dbfb', prm: 0 },
        { x: rx + 87, y: ry + rh - 48, w: 56, h: 28, lbl: 'HALL', act: 'soundfield', prm: 'hall' },
        { x: rx + 148, y: ry + rh - 48, w: 56, h: 28, lbl: 'OPERA', act: 'soundfield', prm: 'opera' },
        { x: rx + rw - 206, y: ry + rh - 48, w: 56, h: 28, lbl: 'JAZZ', act: 'soundfield', prm: 'jazz' },
        { x: rx + rw - 145, y: ry + rh - 48, w: 58, h: 28, lbl: 'STUDIO', act: 'soundfield', prm: 'studio' },
        { x: rx + rw - 82, y: ry + rh - 48, w: 56, h: 28, lbl: 'BYPASS', act: 'toggleMasterBypass', prm: 0 },
      ];
      for (let i = 0; i < nakDspBtns.length; i++) {
        const b = nakDspBtns[i];
        this._drawCarBtn(pctx, b.x, b.y, b.w, b.h, b.lbl, {
          fontSize: 7.4, textCol: nakCol, action: b.act, param: b.prm,
        });
      }

      const nBtns = [
        ['ILLUM', 'nakIlm', 0], ['DIRECT', 'nakDirect', 0], ['DISPLAY', 'nakMode', 0],
        [this._isPlaying ? 'PAUSE' : 'PLAY', 'playPause', 0], ['TRACK +', 'nextPreset', 0],
      ];
      for (let i = 0; i < nBtns.length; i++) {
        this._drawCarBtn(pctx, rx + 216 + i * 136, ry + rh - 48, 122, 28, nBtns[i][0], {
          fontSize: 8.5, textCol: i === 0 ? nakCol : '#e2e8f0', litBar: i === 2 ? nakCol : null,
          action: nBtns[i][1], param: nBtns[i][2],
        });
      }
      return { nx, ny, nw, nh, nakDspBtns };
    }, (dctx, _rx, _ry, _rw, _rh, L) => {
      const { nx, ny, nw, nh, nakDspBtns } = L;
      const effDpr = this._curEffDpr || 2;
      if (nakDspBtns) {
        for (let i = 0; i < nakDspBtns.length; i++) {
          const b = nakDspBtns[i];
          const lit = (b.act === 'dbfb' && this._curDbfb)
            || (b.act === 'soundfield' && !this._curMasterBypass && this._curSoundfield === b.prm)
            || (b.act === 'toggleMasterBypass' && this._curMasterBypass);
          if (lit) {
            dctx.fillStyle = b.act === 'toggleMasterBypass' ? '#ef4444' : (b.act === 'dbfb' ? '#fde047' : nakCol);
            dctx.fillRect(b.x + 6, b.y + b.h - 4.5, b.w - 12, 2.2);
          }
        }
      }
      if (this.nakMode === 0) {
        const barW = nw - 96, step = barW / 32, segW = step - 2.5;
        const vuL = Number.isFinite(this._vuL) ? Math.max(0, Math.min(1, this._vuL)) : 0;
        const vuR = Number.isFinite(this._vuR) ? Math.max(0, Math.min(1, this._vuR)) : 0;
        const pkL = Number.isFinite(this._vuPkL) ? Math.max(0, Math.min(1, this._vuPkL)) : 0;
        const pkR = Number.isFinite(this._vuPkR) ? Math.max(0, Math.min(1, this._vuPkR)) : 0;
        dctx.fillStyle = nakCol;
        dctx.beginPath();
        for (let ch = 0; ch < 2; ch++) {
          const val = ch === 0 ? vuL : vuR;
          const pk = ch === 0 ? pkL : pkR;
          const by2 = ny + 54 + ch * 26 + 3;
          const lit = Math.min(32, Math.round(val * 32)), pkSeg = Math.round(pk * 32);
          for (let s = 0, end = Math.min(lit, 26); s < end; s++) dctx.rect(nx + 42 + s * step, by2, segW, 12);
          if (pk > 0.02 && pkSeg >= lit && pkSeg < 26) dctx.rect(nx + 42 + pkSeg * step, by2, segW, 12);
        }
        dctx.fill();
        dctx.fillStyle = '#f43f5e';
        dctx.beginPath();
        for (let ch = 0; ch < 2; ch++) {
          const val = ch === 0 ? vuL : vuR;
          const pk = ch === 0 ? pkL : pkR;
          const by2 = ny + 54 + ch * 26 + 3;
          const lit = Math.min(32, Math.round(val * 32)), pkSeg = Math.round(pk * 32);
          for (let s = 26; s < lit; s++) dctx.rect(nx + 42 + s * step, by2, segW, 12);
          if (pk > 0.02 && pkSeg >= lit && pkSeg >= 26 && pkSeg < 32) dctx.rect(nx + 42 + pkSeg * step, by2, segW, 12);
        }
        dctx.fill();
        const sw = (nw - 52) / 13;
        dctx.fillStyle = nakCol;
        dctx.beginPath();
        for (let b = 0; b < 13; b++) {
          const sv = Number.isFinite(this._spec13[b]) ? Math.max(0, Math.min(1, this._spec13[b])) : 0;
          const bh = sv * 92;
          if (bh > 0.5) dctx.rect(nx + 26 + b * sw + 2, ny + nh - 24 - bh, sw - 5, bh);
        }
        dctx.fill();
        const nakGlowSp = deckPlateCache.getGlowSprite(nakCol, 20, effDpr);
        if (nakGlowSp) {
          dctx.save();
          dctx.globalCompositeOperation = 'lighter';
          for (let b = 0; b < 13; b++) {
            const sv = Number.isFinite(this._spec13[b]) ? Math.max(0, Math.min(1, this._spec13[b])) : 0;
            if (sv <= 0.16) continue;
            const gx = nx + 26 + (b + 0.5) * sw;
            const gy = ny + nh - 24 - sv * 92;
            dctx.globalAlpha = Math.min(0.40, 0.12 + sv * 0.28);
            dctx.drawImage(nakGlowSp.canvas, gx - nakGlowSp.half, gy - nakGlowSp.half, nakGlowSp.size, nakGlowSp.size);
          }
          dctx.restore();
        }
        dctx.fillStyle = '#ffffff';
        dctx.beginPath();
        for (let b = 0; b < 13; b++) {
          const sv = Number.isFinite(this._spec13[b]) ? Math.max(0, Math.min(1, this._spec13[b])) : 0;
          const bh = sv * 92;
          dctx.rect(nx + 26 + b * sw + 2, ny + nh - 27 - bh, sw - 5, 2.5);
        }
        dctx.fill();
      } else if (this.nakMode === 1) {
        this._drawAnalogVuPodDynamic(dctx, nx + nw * 0.28, ny + nh * 0.58, 76, this._vuL, this._vuPkL, { needleCol: '#b91c1c' });
        this._drawAnalogVuPodDynamic(dctx, nx + nw * 0.72, ny + nh * 0.58, 76, this._vuR, this._vuPkR, { needleCol: '#b91c1c' });
      } else {
        const wPts = data?.timeL;
        const energy = Number.isFinite(this._energy) ? this._energy : 0;
        const hasWave = wPts && wPts.length > 0 && energy > 0.001;
        dctx.strokeStyle = nakCol; dctx.lineWidth = 2.4;
        dctx.beginPath();
        for (let i = 0; i < 64; i++) {
          const u = i / 63;
          const raw = hasWave ? wPts[(u * (wPts.length - 1)) | 0] : 0;
          const s = Number.isFinite(raw) ? Math.max(-1.5, Math.min(1.5, raw)) : 0;
          const wx = nx + 24 + u * (nw - 48), wy = ny + 124 + s * 46 * energy;
          if (i === 0) dctx.moveTo(wx, wy); else dctx.lineTo(wx, wy);
        }
        dctx.stroke();
        const rawCorr = Number.isFinite(data?.corr) ? data.corr : 0.85;
        const corr = energy > 0.001 ? Math.max(-1, Math.min(1, rawCorr)) : 0;
        dctx.fillStyle = nakCol;
        dctx.fillRect(nx + nw * 0.5 + corr * (nw * 0.5 - 70) - 8, ny + nh - 36, 16, 16);
      }
    });
  }

  _drawPioneerP99RS(ctx, w, h, data) {
    this._updateSpectrumBands(data, CAR_HOIST_FREQ_31, this._spec31, this._peak31, 31);
    this._updateLegendVU(data);
    const ac = this.accentColor;
    const oelCol = ac ? ac.hex : '#e2f1ff';
    const oelSub = '#60a5fa';
    const titleShort = this._cleanDotTitle(this._trackTitle, 14);
    const volStep = Math.round(this.volume * 62);
    let gainsKey = '';
    if (this.p99Mode === 2) {
      let dirty = !this._p99GainsKey;
      for (let i = 0; i < 10; i++) {
        const q = Math.round((this._p99Gains[i] || 0) * 10);
        if (this._p99GainsSnap[i] !== q) { this._p99GainsSnap[i] = q; dirty = true; }
      }
      if (dirty) {
        let k = '';
        for (let i = 0; i < 10; i++) k += (i ? ',' : '') + this._p99GainsSnap[i];
        this._p99GainsKey = k;
      }
      gainsKey = this._p99GainsKey;
    }
    const variantKey = `m:${this.p99Mode}|xo:${this.p99Xover ? 1 : 0}|sel:${this.p99SelBand}|play:${this._isPlaying ? 1 : 0}|vol:${volStep}|t:${titleShort}|g:${gainsKey}`;

    this._renderWithCarPlate(ctx, w, h, 'car-pioneer-p99rs', 1100, 350, 'dash', variantKey, (pctx, rx, ry, rw, rh) => {
      this._drawDinBezel(pctx, rx, ry, rw, rh, 'piano', 8);
      pctx.fillStyle = this._lgrad(pctx, 'p99bar:' + (ry | 0), rx + 20, ry + 14, rx + rw - 20, ry + 14, [
        0, '#1e293b', 0.25, '#94a3b8', 0.5, '#e2e8f0', 0.75, '#94a3b8', 1, '#1e293b',
      ]);
      pctx.fillRect(rx + 20, ry + 14, rw - 40, 2);

      drawHardwareEmblem(pctx, 'PIONEER', rx + 28, ry + 34, 13, { align: 'left', finish: 'chrome' });
      pctx.font = `700 9px ${CAR_FONT_MONO}`; pctx.fillStyle = '#94a3b8'; pctx.textAlign = 'right';
      pctx.fillText('DEX-P99RS  //  4-WAY DSP REFERENCE CD TUNER', rx + rw - 28, ry + 33);

      this._drawCarKnob(pctx, rx + 92, ry + 150, 44, this.volume, { haloCol: oelCol, haloGlow: 'rgba(226,241,255,0.2)', action: 'volKnob' });
      this._drawCarBtn(pctx, rx + 42, ry + 232, 100, 26, 'DISPLAY', { fontSize: 8.5, textCol: oelCol, action: 'p99ModeNext' });
      this._drawCarKnob(pctx, rx + rw - 92, ry + 150, 44, 0.5, { haloCol: oelSub, action: 'nextPreset' });
      this._drawCarBtn(pctx, rx + rw - 142, ry + 232, 100, 26, this.p99Xover ? '4-WAY X-OVER' : 'FLAT', { fontSize: 8, textCol: this.p99Xover ? '#fde047' : '#94a3b8', action: 'p99Xover' });

      const ox = rx + 178, oy = ry + 48, ow = rw - 356, oh = 232;
      this._addHit(ox, oy, ow, oh, 'p99ModeNext', 0, 0, 0, 'DISPLAY');
      this._beginCarLens(pctx, ox, oy, ow, oh, '#030508', 8);

      this._drawDotText(pctx, `MASTER  ${titleShort}`, ox + 16, oy + 12, 2.2, 0.7, oelCol, 'rgba(226,241,255,0.18)');
      pctx.font = `700 8.5px ${CAR_FONT_MONO}`; pctx.fillStyle = oelSub; pctx.textAlign = 'right';
      pctx.fillText(`24-BIT / 96kHz  VOL ${volStep}`, ox + ow - 16, oy + 22);

      if (this.p99Mode === 0) {
        // Bake ALL 434 (31 x 14) unlit OEL cells + crossover guides into Stage 1
        const sx = ox + 20, sw = ow - 40, spH = oh - 76, bw = sw / 31;
        const step = spH / 14, cellW = bw - 3.2, cellH = step - 2;
        pctx.fillStyle = 'rgba(226,241,255,0.06)';
        for (let b = 0; b < 31; b++) {
          const bx = sx + b * bw + 1.5;
          for (let r = 0; r < 14; r++) pctx.fillRect(bx, oy + oh - 22 - (r + 1) * step, cellW, cellH);
        }
        if (this.p99Xover) {
          pctx.strokeStyle = 'rgba(250, 204, 21, 0.72)'; pctx.lineWidth = 1.6;
          const splits = [0.22, 0.48, 0.76];
          for (let s = 0; s < 3; s++) {
            const cx2 = sx + splits[s] * sw;
            pctx.beginPath(); pctx.moveTo(cx2 - 30, oy + 66); pctx.lineTo(cx2, oy + 96); pctx.lineTo(cx2 + 30, oy + 66); pctx.stroke();
          }
        }
      } else if (this.p99Mode === 1) {
        const barW = ow - 124, step = barW / 36, segW = step - 2.8;
        for (let ch = 0; ch < 2; ch++) {
          const by2 = oy + 78 + ch * 54;
          pctx.font = `700 10px ${CAR_FONT_MONO}`; pctx.fillStyle = oelCol; pctx.textAlign = 'left';
          pctx.fillText(ch === 0 ? 'CH-L' : 'CH-R', ox + 24, by2 + 16);
          pctx.fillStyle = 'rgba(255,255,255,0.07)';
          for (let s = 0; s < 36; s++) pctx.fillRect(ox + 78 + s * step, by2, segW, 22);
        }
      } else if (this.p99Mode === 2) {
        const bw = (ow - 60) / 10, tTop = oy + 48, tBot = oy + oh - 36;
        for (let b = 0; b < 10; b++) {
          const gx = ox + 30 + (b + 0.5) * bw;
          this._drawCarSlider(pctx, gx - 16, tTop - 10, 32, (tBot - tTop) + 20, (this._p99Gains[b] + 12) / 24, {
            ledCol: this.p99SelBand === b ? '#ffffff' : oelSub, action: 'p99Slider', param: b,
          });
          pctx.font = `700 8px ${CAR_FONT_MONO}`; pctx.fillStyle = oelCol; pctx.textAlign = 'center';
          pctx.fillText(CAR_HOIST_P99_LABELS[b], gx, oy + oh - 10);
        }
      }
      this._finishCarLens(pctx, ox, oy, ow, oh, 8, 0.06);

      // Left & right flanking DSP pills (DBFB, HALL, OPERA | JAZZ, STUDIO, BYPASS)
      const p99DspBtns = [
        { x: rx + 26, y: ry + rh - 44, w: 56, h: 26, lbl: 'DBFB', act: 'dbfb', prm: 0 },
        { x: rx + 86, y: ry + rh - 44, w: 56, h: 26, lbl: 'HALL', act: 'soundfield', prm: 'hall' },
        { x: rx + 146, y: ry + rh - 44, w: 56, h: 26, lbl: 'OPERA', act: 'soundfield', prm: 'opera' },
        { x: rx + rw - 206, y: ry + rh - 44, w: 56, h: 26, lbl: 'JAZZ', act: 'soundfield', prm: 'jazz' },
        { x: rx + rw - 146, y: ry + rh - 44, w: 58, h: 26, lbl: 'STUDIO', act: 'soundfield', prm: 'studio' },
        { x: rx + rw - 84, y: ry + rh - 44, w: 58, h: 26, lbl: 'BYPASS', act: 'toggleMasterBypass', prm: 0 },
      ];
      for (let i = 0; i < p99DspBtns.length; i++) {
        const b = p99DspBtns[i];
        this._drawCarBtn(pctx, b.x, b.y, b.w, b.h, b.lbl, {
          fontSize: 7.4, textCol: oelCol, action: b.act, param: b.prm,
        });
      }

      const bLabels = ['31-BAND RTA', 'OEL METERS', '10-BAND EQ', 'SCOPE', this._isPlaying ? 'PAUSE' : 'PLAY'];
      for (let i = 0; i < 5; i++) {
        this._drawCarBtn(pctx, rx + 216 + i * 136, ry + rh - 44, 122, 26, bLabels[i], {
          fontSize: 8.5, textCol: i === this.p99Mode ? '#ffffff' : oelCol,
          litBar: i === this.p99Mode ? oelCol : null,
          action: i === 4 ? 'playPause' : 'p99Mode', param: i === 4 ? 0 : i,
        });
      }
      return { ox, oy, ow, oh, p99DspBtns };
    }, (dctx, rx, ry, rw, _rh, L) => {
      const { ox, oy, ow, oh, p99DspBtns } = L;
      const effDpr = this._curEffDpr || 2;
      // Dynamic active bars on P99RS DSP pills & EQ Bypass/4-Way X-Over button
      if (p99DspBtns) {
        for (let i = 0; i < p99DspBtns.length; i++) {
          const b = p99DspBtns[i];
          const lit = (b.act === 'dbfb' && this._curDbfb)
            || (b.act === 'soundfield' && !this._curMasterBypass && this._curSoundfield === b.prm)
            || (b.act === 'toggleMasterBypass' && this._curMasterBypass);
          if (lit) {
            dctx.fillStyle = b.act === 'toggleMasterBypass' ? '#ef4444' : (b.act === 'dbfb' ? '#fde047' : '#38bdf8');
            dctx.fillRect(b.x + 6, b.y + b.h - 4.5, b.w - 12, 2.2);
          }
        }
      }
      dctx.fillStyle = this._curEqBypass ? '#ef4444' : '#fde047';
      dctx.fillRect(rx + rw - 134, ry + 253, 84, 2);

      if (this.p99Mode === 0) {
        const sx = ox + 20, sw = ow - 40, spH = oh - 76, bw = sw / 31;
        const step = spH / 14, cellW = bw - 3.2, cellH = step - 2;
        const botY = oy + oh - 22;
        // 1 path for all 31 contiguous bars
        dctx.fillStyle = oelCol;
        dctx.beginPath();
        for (let b = 0; b < 31; b++) {
          const sv = Number.isFinite(this._spec31[b]) ? Math.max(0, Math.min(1, this._spec31[b])) : 0;
          const lit = Math.min(14, Math.round(sv * 14));
          if (lit > 0) dctx.rect(sx + b * bw + 1.5, botY - lit * step, cellW, lit * step);
        }
        dctx.fill();
        const oelGlow = deckPlateCache.getGlowSprite(oelCol, 16, effDpr);
        if (oelGlow) {
          dctx.save();
          dctx.globalCompositeOperation = 'lighter';
          for (let b = 0; b < 31; b++) {
            const pv = Number.isFinite(this._peak31[b]) ? Math.max(0, Math.min(1, this._peak31[b])) : 0;
            if (pv <= 0.22) continue;
            const pk = Math.min(13, Math.round(pv * 14));
            const gx = sx + (b + 0.5) * bw;
            const gy = botY - (pk + 0.5) * step;
            dctx.globalAlpha = Math.min(0.28, pv * 0.26);
            dctx.drawImage(oelGlow.canvas, gx - oelGlow.half, gy - oelGlow.half, oelGlow.size, oelGlow.size);
          }
          dctx.restore();
        }
        // 1 path for all 31 peak caps
        dctx.fillStyle = '#ffffff';
        dctx.beginPath();
        for (let b = 0; b < 31; b++) {
          const pv = Number.isFinite(this._peak31[b]) ? Math.max(0, Math.min(1, this._peak31[b])) : 0;
          if (pv > 0.02) {
            const pk = Math.min(13, Math.round(pv * 14));
            dctx.rect(sx + b * bw + 1.5, botY - (pk + 1) * step, cellW, cellH);
          }
        }
        dctx.fill();
        // 1 path cutting exact 2px horizontal cell gaps across all 31 columns simultaneously
        dctx.fillStyle = '#030508';
        dctx.beginPath();
        for (let r = 0; r < 14; r++) {
          dctx.rect(sx, botY - r * step - 2, sw, 2);
        }
        dctx.fill();
        const wPts = data?.timeL;
        const energy = Number.isFinite(this._energy) ? this._energy : 0;
        if (wPts && wPts.length > 0 && energy > 0.002) {
          dctx.strokeStyle = 'rgba(96, 165, 250, 0.85)'; dctx.lineWidth = 1.6;
          dctx.beginPath();
          for (let i = 0; i < 64; i++) {
            const u = i / 63;
            const raw = wPts[(u * (wPts.length - 1)) | 0];
            const s = Number.isFinite(raw) ? Math.max(-1.5, Math.min(1.5, raw)) : 0;
            const wx2 = sx + u * sw, wy2 = oy + 46 + s * 16 * energy;
            if (i === 0) dctx.moveTo(wx2, wy2); else dctx.lineTo(wx2, wy2);
          }
          dctx.stroke();
        }
      } else if (this.p99Mode === 1) {
        const barW = ow - 124, step = barW / 36, segW = step - 2.8;
        const lVuL = Number.isFinite(this._lVuL) ? Math.max(0, Math.min(1, this._lVuL)) : 0;
        const lVuR = Number.isFinite(this._lVuR) ? Math.max(0, Math.min(1, this._lVuR)) : 0;
        const lPkL = Number.isFinite(this._lVuPkL) ? Math.max(0, Math.min(1, this._lVuPkL)) : 0;
        const lPkR = Number.isFinite(this._lVuPkR) ? Math.max(0, Math.min(1, this._lVuPkR)) : 0;
        dctx.fillStyle = oelCol;
        dctx.beginPath();
        for (let ch = 0; ch < 2; ch++) {
          const val = ch === 0 ? lVuL : lVuR;
          const pk = ch === 0 ? lPkL : lPkR;
          const by2 = oy + 78 + ch * 54;
          const lit = Math.min(36, Math.round(val * 36)), pkSeg = Math.round(pk * 36);
          for (let s = 0, end = Math.min(lit, 30); s < end; s++) dctx.rect(ox + 78 + s * step, by2, segW, 22);
          if (pk > 0.02 && pkSeg >= lit && pkSeg < 30) dctx.rect(ox + 78 + pkSeg * step, by2, segW, 22);
        }
        dctx.fill();
        dctx.fillStyle = '#f43f5e';
        dctx.beginPath();
        for (let ch = 0; ch < 2; ch++) {
          const val = ch === 0 ? lVuL : lVuR;
          const pk = ch === 0 ? lPkL : lPkR;
          const by2 = oy + 78 + ch * 54;
          const lit = Math.min(36, Math.round(val * 36)), pkSeg = Math.round(pk * 36);
          for (let s = 30; s < lit; s++) dctx.rect(ox + 78 + s * step, by2, segW, 22);
          if (pk > 0.02 && pkSeg >= lit && pkSeg >= 30 && pkSeg < 36) dctx.rect(ox + 78 + pkSeg * step, by2, segW, 22);
        }
        dctx.fill();
      } else if (this.p99Mode === 3) {
        const wPts = data?.timeL;
        const energy = Number.isFinite(this._energy) ? this._energy : 0;
        const hasWave = wPts && wPts.length > 0 && energy > 0.001;
        dctx.strokeStyle = oelCol; dctx.lineWidth = 2.4;
        dctx.beginPath();
        for (let i = 0; i < 64; i++) {
          const u = i / 63;
          const raw = hasWave ? wPts[(u * (wPts.length - 1)) | 0] : 0;
          const s = Number.isFinite(raw) ? Math.max(-1.5, Math.min(1.5, raw)) : 0;
          const wx = ox + 24 + u * (ow - 48), wy = oy + 128 + s * 58 * energy;
          if (i === 0) dctx.moveTo(wx, wy); else dctx.lineTo(wx, wy);
        }
        dctx.stroke();
      }
    });
  }

  _drawAlpine7909Chicklet(ctx, x, y, w, h, idx, active, effDpr = 2) {
    const ix = Math.round(x), iy = Math.round(y), iw = Math.round(w), ih = Math.round(h);
    const label = String(idx + 1);
    const corner = 4;

    if (active) {
      const glowSp = deckPlateCache.getGlowSprite('#2ef2d6', 24, effDpr);
      if (glowSp) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.48;
        ctx.drawImage(glowSp.canvas, ix + iw * 0.5 - glowSp.half, iy + ih * 0.5 - glowSp.half, glowSp.size, glowSp.size);
        ctx.restore();
      }
      ctx.fillStyle = this._lgrad(ctx, `a7909ckon:${iy}:${ih}`, ix, iy, ix, iy + ih, [
        0.00, '#5efce4', 0.24, '#24cfb9', 0.68, '#109c8d', 1.00, '#0a6f67',
      ]);
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(ix + 1, iy + 1, iw - 2, ih - 2, corner - 1);
      else ctx.rect(ix + 1, iy + 1, iw - 2, ih - 2);
      ctx.fill();

      // Luminous internal jewel prism bevels
      ctx.strokeStyle = 'rgba(230, 255, 252, 0.92)';
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
      ctx.fillRect(ix + 5, iy + 3, iw - 10, 4);
      ctx.fillStyle = 'rgba(6, 56, 52, 0.28)';
      ctx.fillRect(ix + 5, iy + ih - 5, iw - 10, 2.5);

      ctx.font = `800 18px ${CAR_FONT_MONO}`;
      ctx.fillStyle = '#03201d';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, ix + iw * 0.5, iy + ih * 0.45);
      ctx.font = `700 6.8px ${CAR_FONT_MONO}`;
      ctx.fillStyle = '#073530';
      ctx.fillText(`SCENE ${label}`, ix + iw * 0.5, iy + ih * 0.78);
      ctx.textBaseline = 'alphabetic';
      return;
    }

    // Static un-highlighted translucent turquoise-emerald Chicklet jewel cap
    ctx.fillStyle = '#030507';
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(ix - 2, iy - 2, iw + 4, ih + 4, corner + 1);
    else ctx.rect(ix - 2, iy - 2, iw + 4, ih + 4);
    ctx.fill();

    ctx.fillStyle = this._lgrad(ctx, `a7909ckoff:${iy}:${ih}`, ix, iy, ix, iy + ih, [
      0.00, '#1c6d66', 0.20, '#12534d', 0.65, '#0b3835', 1.00, '#072422',
    ]);
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(ix, iy, iw, ih, corner);
    else ctx.rect(ix, iy, iw, ih);
    ctx.fill();

    // Internal optical jewel facets & chamfered frosted edge
    ctx.fillStyle = 'rgba(94, 245, 224, 0.22)';
    ctx.fillRect(ix + 4, iy + 2, iw - 8, 2.6);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.moveTo(ix + 3, iy + ih - 3);
    ctx.lineTo(ix + iw * 0.42, iy + 3);
    ctx.lineTo(ix + iw * 0.54, iy + 3);
    ctx.lineTo(ix + iw * 0.16, iy + ih - 3);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(72, 232, 210, 0.44)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(ix + 0.5, iy + 0.5, iw - 1, ih - 1, corner);
    else ctx.rect(ix + 0.5, iy + 0.5, iw - 1, ih - 1);
    ctx.stroke();

    ctx.font = `700 17px ${CAR_FONT_MONO}`;
    ctx.fillStyle = '#c8fff7';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, ix + iw * 0.5, iy + ih * 0.45);
    ctx.font = `600 6.5px ${CAR_FONT_MONO}`;
    ctx.fillStyle = 'rgba(138, 242, 228, 0.72)';
    ctx.fillText(`SCENE ${label}`, ix + iw * 0.5, iy + ih * 0.78);
    ctx.textBaseline = 'alphabetic';
  }

  _drawAlpine7909Jubilee(ctx, w, h, data) {
    this._updateSpectrumBands(data, CAR_ALP7909_FREQS, this._alp7909Spec, this._alp7909Peak, 20);
    this._updateDampedVU(data);

    const safeVol = Number.isFinite(this.volume) ? Math.max(0, Math.min(1, this.volume)) : 0.85;
    const rawSr = data?.sampleRate;
    const srKhz = (Number.isFinite(rawSr) && rawSr >= 8000 && rawSr <= 384000 ? rawSr : 48000) / 1000;
    const srLabel = `${srKhz.toFixed(1)} kHz`;
    const activeSlot = Math.max(0, Math.min(5, this.alp7909Preset | 0));
    const emCol = '#34f5da';
    const emSoft = '#c6fff6';
    const variantKey = `a7909v1|play:${this._isPlaying ? 1 : 0}`;

    this._renderWithCarPlate(ctx, w, h, 'car-alpine-7909-jubilee', 1100, 342, 'dash', variantKey, (pctx, rx, ry, rw, rh) => {
      // Single-DIN dark brushed gunmetal chassis & chamfered machined bezel
      this._drawDinBezel(pctx, rx, ry, rw, rh, 'gunmetal', 6);
      pctx.strokeStyle = 'rgba(186, 204, 218, 0.24)';
      pctx.lineWidth = 1.2;
      pctx.beginPath();
      if (typeof pctx.roundRect === 'function') pctx.roundRect(rx + 6, ry + 6, rw - 12, rh - 12, 4);
      else pctx.rect(rx + 6, ry + 6, rw - 12, rh - 12);
      pctx.stroke();

      // Subtle machined corner hex release sockets on outer DIN frame
      for (const [fx, fy] of [[rx + 18, ry + 20], [rx + rw - 18, ry + 20], [rx + 18, ry + rh - 20], [rx + rw - 18, ry + rh - 20]]) {
        pctx.fillStyle = '#07090d';
        pctx.beginPath(); pctx.arc(fx, fy, 3.6, 0, Math.PI * 2); pctx.fill();
        pctx.strokeStyle = 'rgba(255,255,255,0.18)';
        pctx.lineWidth = 0.8;
        pctx.stroke();
      }

      // Recessed Pull-Out Theft-Deterrent Handle (iconic left-hand Alpine 7909 bail)
      const hx = rx + 26, hy = ry + 38, hw = 44, hh = rh - 76;
      pctx.fillStyle = '#06080b';
      pctx.beginPath();
      if (typeof pctx.roundRect === 'function') pctx.roundRect(hx, hy, hw, hh, 4);
      else pctx.rect(hx, hy, hw, hh);
      pctx.fill();
      pctx.strokeStyle = 'rgba(255,255,255,0.12)';
      pctx.lineWidth = 1;
      pctx.stroke();
      // Upper & lower pivot lugs
      for (const ly of [hy + 10, hy + hh - 34]) {
        pctx.fillStyle = '#20252f';
        pctx.fillRect(hx + 6, ly, hw - 12, 24);
        pctx.fillStyle = 'rgba(255,255,255,0.16)';
        pctx.fillRect(hx + 6, ly, hw - 12, 1);
      }
      // Anodized pull-out grip bar with textured ridges
      pctx.fillStyle = this._lgrad(pctx, 'a7909hnd', hx + 11, hy + 20, hx + 33, hy + 20, [
        0, '#12161c', 0.28, '#4a5363', 0.52, '#2d333e', 0.82, '#101319', 1, '#080a0e',
      ]);
      pctx.beginPath();
      if (typeof pctx.roundRect === 'function') pctx.roundRect(hx + 11, hy + 18, 22, hh - 36, 3);
      else pctx.rect(hx + 11, hy + 18, 22, hh - 36);
      pctx.fill();
      pctx.fillStyle = 'rgba(255,255,255,0.16)';
      for (let ryTick = hy + 68; ryTick < hy + hh - 68; ryTick += 10) {
        pctx.fillRect(hx + 15, ryTick, 14, 1.8);
      }
      pctx.font = `700 6.5px ${CAR_FONT_MONO}`;
      pctx.fillStyle = 'rgba(196, 212, 226, 0.55)';
      pctx.textAlign = 'center';
      pctx.fillText('PULL', hx + hw * 0.5, hy + hh + 12);

      // Authentic /////ALPINE wordmark + 30th Anniversary 7909 Jubilee gold plaque
      drawHardwareEmblem(pctx, 'ALPINE', rx + 88, ry + 36, 13.5, { align: 'left', finish: 'chrome' });
      pctx.fillStyle = 'rgba(26, 20, 10, 0.72)';
      pctx.fillRect(rx + rw - 246, ry + 18, 212, 20);
      pctx.strokeStyle = 'rgba(230, 194, 118, 0.58)';
      pctx.lineWidth = 1;
      pctx.strokeRect(rx + rw - 245.5, ry + 18.5, 211, 19);
      pctx.font = `700 8px ${CAR_FONT_MONO}`;
      pctx.fillStyle = '#ebd08c';
      pctx.textAlign = 'center';
      pctx.fillText('7909 · 30TH ANNIVERSARY JUBILEE', rx + rw - 140, ry + 31);

      // Precision optical CD slot with soft edge bevel
      const cdX = rx + 258, cdY = ry + 24, cdW = 550, cdH = 12;
      pctx.fillStyle = '#1b2029';
      pctx.beginPath();
      if (typeof pctx.roundRect === 'function') pctx.roundRect(cdX - 6, cdY - 5, cdW + 12, cdH + 10, 4);
      else pctx.rect(cdX - 6, cdY - 5, cdW + 12, cdH + 10);
      pctx.fill();
      pctx.fillStyle = '#030406';
      pctx.fillRect(cdX, cdY, cdW, cdH);
      pctx.fillStyle = 'rgba(255,255,255,0.18)';
      pctx.fillRect(cdX, cdY + cdH, cdW, 1.2);
      pctx.fillStyle = 'rgba(0,0,0,0.85)';
      pctx.fillRect(cdX, cdY - 1, cdW, 1.5);
      pctx.font = `600 6.8px ${CAR_FONT_MONO}`;
      pctx.fillStyle = 'rgba(182, 204, 218, 0.62)';
      pctx.textAlign = 'center';
      pctx.fillText('COMPACT DISC DIGITAL AUDIO  ·  REFERENCE 1-BIT D/A  ·  ANTI-SHOCK PULL-OUT CHASSIS', cdX + cdW * 0.5, cdY + cdH + 13);

      // Left-hand rotary knurled volume/balance shaft with concentric anodized rings
      const kx = rx + 158, ky = ry + 162, kr = 46;
      this._addHit(kx - kr - 14, ky - kr - 14, (kr + 14) * 2, (kr + 14) * 2, 'volKnob', 0, ky - kr * 2, ky + kr * 2, 'VOLUME');

      // Concentric outer anodized balance ring
      pctx.fillStyle = '#05070a';
      pctx.beginPath(); pctx.arc(kx, ky, kr + 18, 0, Math.PI * 2); pctx.fill();
      pctx.strokeStyle = 'rgba(46, 242, 214, 0.34)';
      pctx.lineWidth = 1.6;
      pctx.beginPath(); pctx.arc(kx, ky, kr + 14, Math.PI * 0.75, Math.PI * 2.25); pctx.stroke();

      pctx.fillStyle = this._lgrad(pctx, 'a7909ring', kx - kr - 10, ky - kr - 10, kx + kr + 10, ky + kr + 10, [
        0, '#465060', 0.5, '#202630', 1, '#0d1016',
      ]);
      pctx.beginPath(); pctx.arc(kx, ky, kr + 9, 0, Math.PI * 2); pctx.fill();
      pctx.strokeStyle = 'rgba(255,255,255,0.22)';
      pctx.lineWidth = 1;
      pctx.stroke();

      // Inner knurled volume drum (static chassis rings + cap; dynamic notch drawn in Stage 2)
      this._drawCarKnob(pctx, kx, ky, kr - 3, safeVol, { notchCol: 'rgba(0,0,0,0)' });
      pctx.strokeStyle = 'rgba(72, 232, 210, 0.24)';
      pctx.lineWidth = 0.9;
      pctx.beginPath(); pctx.arc(kx, ky, kr - 12, 0, Math.PI * 2); pctx.stroke();
      pctx.beginPath(); pctx.arc(kx, ky, kr - 22, 0, Math.PI * 2); pctx.stroke();

      pctx.font = `700 8px ${CAR_FONT_MONO}`;
      pctx.fillStyle = '#c8fff7';
      pctx.textAlign = 'center';
      pctx.fillText('VOLUME', kx, ky + kr + 36);
      pctx.font = `600 6.5px ${CAR_FONT_MONO}`;
      pctx.fillStyle = 'rgba(148, 224, 214, 0.62)';
      pctx.fillText('PUSH · BAL / FAD', kx, ky + kr + 47);

      // Central recessed backlit turquoise-emerald smoked-acrylic LCD/VFD cavity
      const vx = rx + 256, vy = ry + 62, vw = 554, vh = 152;
      this._beginCarLens(pctx, vx, vy, vw, vh, '#041614', 6);
      pctx.strokeStyle = 'rgba(52, 245, 218, 0.14)';
      pctx.lineWidth = 1;
      pctx.fillStyle = 'rgba(52, 245, 218, 0.14)';
      pctx.fillRect(vx + 14, vy + 46, vw - 28, 1);

      // Unlit 20-band spectrum cavities
      const spX = vx + 18, spY = vy + 62, spW = 336, spH = 74;
      const bw = spW / 20;
      const rows = 12;
      const stepY = spH / rows;
      pctx.fillStyle = 'rgba(52, 245, 218, 0.06)';
      pctx.beginPath();
      for (let b = 0; b < 20; b++) {
        const bx = Math.round(spX + b * bw + 1.5);
        for (let r = 0; r < rows; r++) {
          pctx.rect(bx, spY + spH - (r + 1) * stepY, Math.max(4, bw - 4), Math.max(2, stepY - 1.8));
        }
      }
      pctx.fill();

      // Right-side dual-channel L/R peak bar cavities
      const vuX = spX + spW + 20, vuW = vx + vw - vuX - 18;
      for (let ch = 0; ch < 2; ch++) {
        const by2 = spY + 14 + ch * 32;
        pctx.font = `700 8.5px ${CAR_FONT_MONO}`;
        pctx.fillStyle = 'rgba(138, 242, 228, 0.78)';
        pctx.textAlign = 'left';
        pctx.fillText(ch === 0 ? 'L' : 'R', vuX, by2 + 12);
        const segStep = (vuW - 18) / 20;
        pctx.fillStyle = 'rgba(52, 245, 218, 0.07)';
        for (let s = 0; s < 20; s++) {
          pctx.fillRect(vuX + 14 + s * segStep, by2 + 2, Math.max(2, segStep - 1.8), 14);
        }
      }
      pctx.font = `600 6.8px ${CAR_FONT_MONO}`;
      pctx.fillStyle = 'rgba(138, 242, 228, 0.56)';
      pctx.textAlign = 'left';
      pctx.fillText('PEAK SPECTRUM', spX, spY - 5);
      pctx.fillText('DUAL-CH PEAK dBFS', vuX, spY - 5);
      this._finishCarLens(pctx, vx, vy, vw, vh, 6, 0.075);

      // 6 translucent turquoise-emerald backlit Chicklet preset buttons (1–6) -> recallStudioScene 0..5
      const ckY = ry + 232, ckH = 52, ckGap = 10;
      const ckW = (vw - ckGap * 5) / 6;
      for (let i = 0; i < 6; i++) {
        const cx = vx + i * (ckW + ckGap);
        this._addHit(cx - 2, ckY - 2, ckW + 4, ckH + 4, 'recallStudioScene', i, 0, 0, String(i + 1));
        this._drawAlpine7909Chicklet(pctx, cx, ckY, ckW, ckH, i, false, 2);
      }

      // Micro legend underneath Chicklet preset bay
      pctx.font = `600 6.8px ${CAR_FONT_MONO}`;
      pctx.fillStyle = 'rgba(154, 224, 216, 0.58)';
      pctx.textAlign = 'center';
      pctx.fillText('PRESET MEMORY · STUDIO SCENES 1–6', vx + vw * 0.5, ckY + ckH + 17);

      // Right-hand precision control cluster: HALL, JAZZ, PLAY, DIM + B.BOOST + BYPASS/DIRECT
      const rColX = rx + 834, rColW = 106, rGap = 10;
      const rBtnH = 34;
      this._drawCarBtn(pctx, rColX, ry + 66, rColW, rBtnH, 'HALL', {
        fontSize: 8.5, textCol: emSoft, action: 'setSoundfield', param: 'hall', label: 'HALL', rad: 4,
      });
      this._drawCarBtn(pctx, rColX + rColW + rGap, ry + 66, rColW, rBtnH, 'JAZZ', {
        fontSize: 8.5, textCol: emSoft, action: 'setSoundfield', param: 'jazz', label: 'JAZZ', rad: 4,
      });
      this._drawCarBtn(pctx, rColX, ry + 112, rColW, rBtnH, this._isPlaying ? 'PAUSE' : 'PLAY', {
        fontSize: 8.5, textCol: '#e2fffb', action: 'playPause', param: 0, label: 'PLAY', rad: 4,
      });
      this._drawCarBtn(pctx, rColX + rColW + rGap, ry + 112, rColW, rBtnH, 'DIM', {
        fontSize: 8.5, textCol: '#99f6e4', action: 'dimmer', param: 0, label: 'DIM', rad: 4,
      });
      this._drawCarBtn(pctx, rColX, ry + 168, rColW * 2 + rGap, 44, 'B.BOOST', {
        fontSize: 9.5, textCol: '#fef08a', action: 'dbfb', param: 0, label: 'B.BOOST', rad: 4,
      });
      this._drawCarBtn(pctx, rColX, ry + 232, rColW * 2 + rGap, 52, 'BYPASS / DIRECT', {
        fontSize: 9.2, textCol: '#6ee7b7', action: 'setSoundfield', param: 'off', label: 'BYPASS/DIRECT', rad: 4,
      });

      return { kx, ky, kr, vx, vy, vw, vh, spX, spY, spW, spH, vuX, vuW, ckY, ckH, ckW, ckGap, rColX, rColW, rGap };
    }, (dctx, _rx, _ry, _rw, _rh, L) => {
      const { kx, ky, kr, vx, vy, vw, vh, spX, spY, spW, spH, vuX, vuW, ckY, ckH, ckW, ckGap, rColX, rColW, rGap } = L;
      const effDpr = this._curEffDpr || 2;

      // Active Chicklet translucent emerald jewel glow (slot 0..5)
      this._drawAlpine7909Chicklet(dctx, vx + activeSlot * (ckW + ckGap), ckY, ckW, ckH, activeSlot, true, effDpr);

      // Right-hand tactile button status LED bars
      const sfBypass = this._curMasterBypass || this._curSoundfield === 'off';
      if (!this._curMasterBypass && this._curSoundfield === 'hall') {
        dctx.fillStyle = emCol;
        dctx.fillRect(rColX + 8, 94, rColW - 16, 2.5);
      }
      if (!this._curMasterBypass && this._curSoundfield === 'jazz') {
        dctx.fillStyle = emCol;
        dctx.fillRect(rColX + rColW + rGap + 8, 94, rColW - 16, 2.5);
      }
      if (this._curDbfb) {
        dctx.fillStyle = '#fde047';
        dctx.fillRect(rColX + 12, 205, rColW * 2 + rGap - 24, 3);
      }
      if (sfBypass) {
        dctx.fillStyle = '#34d399';
        dctx.fillRect(rColX + 12, 276, rColW * 2 + rGap - 24, 3);
      }

      // Dynamic rotary volume knob turquoise arc & luminous index dot
      const ang0 = Math.PI * 0.75;
      const ang = ang0 + safeVol * Math.PI * 1.5;
      dctx.strokeStyle = emCol;
      dctx.lineWidth = 2.6;
      dctx.beginPath();
      dctx.arc(kx, ky, kr + 14, ang0, ang);
      dctx.stroke();

      const pr = kr - 18;
      const px = kx + Math.cos(ang) * pr;
      const py = ky + Math.sin(ang) * pr;
      const kGlow = deckPlateCache.getGlowSprite(emCol, 10, effDpr);
      if (kGlow) {
        dctx.save();
        dctx.globalCompositeOperation = 'lighter';
        dctx.globalAlpha = 0.72;
        dctx.drawImage(kGlow.canvas, px - kGlow.half, py - kGlow.half, kGlow.size, kGlow.size);
        dctx.restore();
      }
      dctx.strokeStyle = '#e6fffb';
      dctx.lineWidth = 2.2;
      dctx.beginPath();
      dctx.moveTo(kx + Math.cos(ang) * (kr - 30), ky + Math.sin(ang) * (kr - 30));
      dctx.lineTo(kx + Math.cos(ang) * (kr - 7), ky + Math.sin(ang) * (kr - 7));
      dctx.stroke();

      // Dynamic backlit turquoise-emerald LCD/VFD readout & meters
      dctx.save();
      dctx.beginPath();
      dctx.rect(vx + 2, vy + 2, vw - 4, vh - 4);
      dctx.clip();

      // Dot-matrix status chip + frequency/format readout
      this._drawDotText(dctx, `DISC 01`, vx + 16, vy + 12, 1.8, 0.55, emCol, 'rgba(52,245,218,0.22)');
      dctx.font = `700 10px ${CAR_FONT_MONO}`;
      dctx.fillStyle = emSoft;
      dctx.textAlign = 'right';
      const volDb = safeVol <= 0.001 ? '-∞ dB' : `${(20 * Math.log10(Math.max(0.001, safeVol))).toFixed(1)} dB`;
      dctx.fillText(`DISC 01 · ${srLabel} · VOL ${volDb}`, vx + vw - 16, vy + 20);

      // Crisp SMTC / Track title in ice-white backlit LCD monospace
      const titleStr = String(this._trackTitle || 'ALPINE 7909 REFERENCE').trim();
      const maxChars = 34;
      const shownTitle = titleStr.length > maxChars ? `${titleStr.slice(0, maxChars - 1)}…` : titleStr;
      dctx.font = `700 13.5px ${CAR_FONT_MONO}`;
      dctx.textAlign = 'left';
      dctx.fillStyle = '#eafffc';
      dctx.fillText(shownTitle, vx + 16, vy + 40);

      dctx.font = `700 8.5px ${CAR_FONT_MONO}`;
      dctx.textAlign = 'right';
      dctx.fillStyle = this._curDbfb ? '#fde047' : (sfBypass ? '#34d399' : emCol);
      const badge = this._curDbfb ? 'B.BOOST ON' : (sfBypass ? 'DIRECT PATH' : String(this._curSoundfield || 'DIRECT').toUpperCase());
      dctx.fillText(`P${activeSlot + 1} · ${badge}`, vx + vw - 16, vy + 40);

      // 20-band turquoise-emerald peak spectrum meter (batched contiguous paths + dark segment cuts)
      const bw = spW / 20;
      const rows = 12;
      const stepY = spH / rows;
      const barW = Math.max(4, bw - 4);
      const hotRow = 9;

      dctx.fillStyle = emCol;
      dctx.beginPath();
      for (let b = 0; b < 20; b++) {
        const sv = Number.isFinite(this._alp7909Spec[b]) ? Math.max(0, Math.min(1, this._alp7909Spec[b])) : 0;
        const lit = Math.min(hotRow, Math.round(sv * rows));
        if (lit > 0) dctx.rect(Math.round(spX + b * bw + 1.5), spY + spH - lit * stepY, barW, lit * stepY - 1);
      }
      dctx.fill();

      dctx.fillStyle = '#e6fffb';
      dctx.beginPath();
      for (let b = 0; b < 20; b++) {
        const sv = Number.isFinite(this._alp7909Spec[b]) ? Math.max(0, Math.min(1, this._alp7909Spec[b])) : 0;
        const lit = Math.min(rows, Math.round(sv * rows));
        if (lit > hotRow) dctx.rect(Math.round(spX + b * bw + 1.5), spY + spH - lit * stepY, barW, (lit - hotRow) * stepY - 1);
      }
      dctx.fill();

      // Floating peak caps
      dctx.fillStyle = '#a7fff0';
      dctx.beginPath();
      for (let b = 0; b < 20; b++) {
        const pv = Number.isFinite(this._alp7909Peak[b]) ? Math.max(0, Math.min(1, this._alp7909Peak[b])) : 0;
        if (pv > 0.02) {
          const pk = Math.min(rows - 1, Math.max(0, Math.round(pv * rows) - 1));
          dctx.rect(Math.round(spX + b * bw + 1.5), spY + spH - (pk + 1) * stepY, barW, Math.max(2, stepY - 1.8));
        }
      }
      dctx.fill();

      // Segment dividers
      dctx.fillStyle = '#041614';
      dctx.beginPath();
      for (let r = 0; r < rows; r++) {
        dctx.rect(spX, spY + spH - r * stepY - 1.8, spW, 1.8);
      }
      dctx.fill();

      // Dual-channel L/R peak bargraphs
      const vuL = Number.isFinite(this._vuL) ? Math.max(0, Math.min(1, this._vuL)) : 0;
      const vuR = Number.isFinite(this._vuR) ? Math.max(0, Math.min(1, this._vuR)) : 0;
      const pkL = Number.isFinite(this._vuPkL) ? Math.max(0, Math.min(1, this._vuPkL)) : 0;
      const pkR = Number.isFinite(this._vuPkR) ? Math.max(0, Math.min(1, this._vuPkR)) : 0;
      const segStep = (vuW - 18) / 20;
      const segW = Math.max(2, segStep - 1.8);
      for (let ch = 0; ch < 2; ch++) {
        const val = ch === 0 ? vuL : vuR;
        const pk = ch === 0 ? pkL : pkR;
        const by2 = spY + 16 + ch * 32;
        const lit = Math.min(20, Math.round(val * 20));
        const pkSeg = Math.min(19, Math.max(0, Math.round(pk * 20) - 1));
        dctx.fillStyle = emCol;
        dctx.beginPath();
        for (let s = 0, end = Math.min(lit, 16); s < end; s++) dctx.rect(vuX + 14 + s * segStep, by2, segW, 14);
        dctx.fill();
        if (lit > 16) {
          dctx.fillStyle = '#fbbf24';
          dctx.beginPath();
          for (let s = 16; s < Math.min(lit, 19); s++) dctx.rect(vuX + 14 + s * segStep, by2, segW, 14);
          dctx.fill();
        }
        if (lit >= 20) {
          dctx.fillStyle = '#ff453a';
          dctx.fillRect(vuX + 14 + 19 * segStep, by2, segW, 14);
        }
        if (pk > 0.02) {
          dctx.fillStyle = pkSeg >= 19 ? '#ff453a' : '#e6fffb';
          dctx.fillRect(vuX + 14 + pkSeg * segStep, by2, segW, 14);
        }
      }

      if (this.dimmerIdx > 0) {
        dctx.fillStyle = this.dimmerIdx === 1 ? 'rgba(0,0,0,0.22)' : 'rgba(0,0,0,0.44)';
        dctx.fillRect(vx, vy, vw, vh);
      }
      dctx.restore();
    });
  }
}
