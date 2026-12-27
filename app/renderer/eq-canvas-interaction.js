// Sonora — Interactive Pro-Q Canvas Controller (#tcEqCanvas)
// Shared between inline Tuning Console (Shift+E) and Pop-Out Console (Shift+P).
// Supports seamless switching between 5-Band Interactive (eq5) and 4-Band Mastering PEQ (peq4),
// exact cascaded RBJ biquad magnitude rendering, optional AutoEQ overlay, live post-DSP log-RTA
// with peak hold, draggable brickwall limiter ceiling, HiDPI DPR scaling, and keyboard control.
// Zero per-frame heap allocations; zero raw localStorage usage.

import { evaluateAutoEqMagnitudeDb } from './autoeq-parser.js';

const MIN_FREQ_HZ = 20;
const MAX_FREQ_HZ = 20000;
const MIN_LOG_FREQ = Math.log10(MIN_FREQ_HZ);
const MAX_LOG_FREQ = Math.log10(MAX_FREQ_HZ);
const SPAN_LOG_FREQ = MAX_LOG_FREQ - MIN_LOG_FREQ;

const MAX_DB_RANGE = 12;
const NORM_Y_PAD = 0.08;
const NORM_Y_SPAN = 0.42; // [0.08 .. 0.92] maps [+12 dB .. -12 dB] symmetrically around 0.50

const MIN_Q = 0.25;
const MAX_Q = 12.0;

const CURVE_POINTS = 192;
const RTA_POINTS = 128;

const NOTE_NAMES = Object.freeze(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']);
const GRID_FREQS_HZ = Object.freeze([30, 60, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]);
const GRID_DBS = Object.freeze([-12, -6, 0, 6, 12]);

const BAND_COLORS = Object.freeze(['#fb7185', '#f59e0b', '#fbbf24', '#2dd4bf', '#38bdf8']);
const BAND_FILL_RGBA = Object.freeze([
  'rgba(251, 113, 133, 0.16)',
  'rgba(245, 158, 11, 0.16)',
  'rgba(251, 191, 36, 0.16)',
  'rgba(45, 212, 191, 0.16)',
  'rgba(56, 189, 248, 0.16)',
]);
const BAND_FILL_HOT_RGBA = Object.freeze([
  'rgba(251, 113, 133, 0.30)',
  'rgba(245, 158, 11, 0.30)',
  'rgba(251, 191, 36, 0.30)',
  'rgba(45, 212, 191, 0.30)',
  'rgba(56, 189, 248, 0.30)',
]);

export const EQ5_DEFAULTS = Object.freeze([
  Object.freeze({ id: 'sub', label: 'Sub', type: 'lowshelf', freq: 60, gainDb: 0, q: 0.7, minHz: 25, maxHz: 180 }),
  Object.freeze({ id: 'low', label: 'Low', type: 'peaking', freq: 230, gainDb: 0, q: 1.0, minHz: 90, maxHz: 650 }),
  Object.freeze({ id: 'mid', label: 'Mid', type: 'peaking', freq: 910, gainDb: 0, q: 1.1, minHz: 320, maxHz: 2800 }),
  Object.freeze({ id: 'pres', label: 'Pres', type: 'peaking', freq: 3600, gainDb: 0, q: 1.0, minHz: 1200, maxHz: 9500 }),
  Object.freeze({ id: 'air', label: 'Air', type: 'highshelf', freq: 12000, gainDb: 0, q: 0.7, minHz: 4500, maxHz: 18500 }),
]);

export const PEQ4_DEFAULTS = Object.freeze([
  Object.freeze({ id: 'lowShelf', label: 'Low Shelf', type: 'lowshelf', freq: 80, gainDb: 0, q: 0.707, minHz: 20, maxHz: 450 }),
  Object.freeze({ id: 'lowMid', label: 'Low-Mid', type: 'peaking', freq: 320, gainDb: 0, q: 1.0, minHz: 80, maxHz: 1800 }),
  Object.freeze({ id: 'highMid', label: 'High-Mid', type: 'peaking', freq: 2800, gainDb: 0, q: 1.0, minHz: 600, maxHz: 9000 }),
  Object.freeze({ id: 'highShelf', label: 'High Shelf', type: 'highshelf', freq: 10000, gainDb: 0, q: 0.707, minHz: 2500, maxHz: 18000 }),
]);

function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : (v > hi ? hi : v);
}

function ceilDbToY(db, h) {
  const safe = Number.isFinite(Number(db)) ? Number(db) : -1.5;
  return 8 + (clamp(-safe, 0, 36) / 36) * Math.max(1, h - 16);
}

function yToCeilDb(y, h) {
  const norm = clamp((y - 8) / Math.max(1, h - 16), 0, 1);
  return Math.round((-norm * 36) * 2) / 2;
}

function formatFreqLabel(hz) {
  const f = clamp(Number(hz) || 0, MIN_FREQ_HZ, MAX_FREQ_HZ);
  if (f >= 10000) return `${(f / 1000).toFixed(1)} kHz`;
  if (f >= 1000) return `${(f / 1000).toFixed(2)} kHz`;
  return `${Math.round(f)} Hz`;
}

/**
 * Logarithmic frequency [20 .. 20000 Hz] -> normalized X [0 .. 1].
 */
export function freqToNormX(freq) {
  const f = clamp(Number(freq), MIN_FREQ_HZ, MAX_FREQ_HZ);
  return clamp((Math.log10(f) - MIN_LOG_FREQ) / SPAN_LOG_FREQ, 0, 1);
}

/**
 * Normalized X [0 .. 1] -> logarithmic frequency [20 .. 20000 Hz].
 */
export function normXToFreq(x) {
  const nx = clamp(Number(x), 0, 1);
  return Math.pow(10, MIN_LOG_FREQ + nx * SPAN_LOG_FREQ);
}

/**
 * Gain in dB [+maxDb .. -maxDb] -> normalized canvas Y [0.08 .. 0.92] (0 dB -> 0.50).
 */
export function dbToNormY(db, maxDb = MAX_DB_RANGE) {
  const span = Math.max(1, Number.isFinite(Number(maxDb)) ? Number(maxDb) : MAX_DB_RANGE);
  const g = clamp(Number(db) || 0, -span, span);
  return 0.5 - (g / span) * NORM_Y_SPAN;
}

/**
 * Normalized canvas Y [0.08 .. 0.92] -> gain in dB [-maxDb .. +maxDb].
 */
export function normYToDb(y, maxDb = MAX_DB_RANGE) {
  const span = Math.max(1, Number.isFinite(Number(maxDb)) ? Number(maxDb) : MAX_DB_RANGE);
  const ny = clamp(Number(y), 0, 1);
  return clamp(((0.5 - ny) / NORM_Y_SPAN) * span, -span, span);
}

/**
 * Equal-temperament pitch name for frequency Hz (A4 = 440 Hz).
 */
export function freqToMusicalNote(freq) {
  const f = Number(freq);
  if (!Number.isFinite(f) || f <= 0) return '--';
  const midi = Math.round(69 + 12 * Math.log2(f / 440));
  const noteIdx = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[noteIdx]}${octave}`;
}

/**
 * Exact RBJ Audio EQ Cookbook single-biquad magnitude response in dB.
 * Zero-GC scalar computation matching autoeq-parser.js.
 */
export function evaluateRbjBandDb(band, freqHz, sampleRate = 48000) {
  if (!band || band.enabled === false) return 0;
  const f = Number(freqHz);
  if (!Number.isFinite(f) || f <= 0) return 0;

  const sr = Math.max(8000, Number(sampleRate) || 48000);
  const f0 = clamp(Number(band.freq) || 1000, 10, sr * 0.485);
  const Q = clamp(Number(band.q) || 0.7071, 0.15, 18.0);
  const type = band.type || 'peaking';
  const rawGain = band.gainDb !== undefined ? band.gainDb : band.gain;
  const db = Number.isFinite(Number(rawGain)) ? Number(rawGain) : 0;

  if ((type === 'peaking' || type === 'lowshelf' || type === 'highshelf') && Math.abs(db) < 1e-4) {
    return 0;
  }

  const w0 = (2 * Math.PI * f0) / sr;
  const cosw = Math.cos(w0);
  const sinw = Math.sin(w0);
  const alpha = sinw / (2 * Q);

  let b0 = 1;
  let b1 = 0;
  let b2 = 0;
  let a0 = 1;
  let a1 = 0;
  let a2 = 0;

  if (type === 'lowshelf') {
    const A = Math.pow(10, db / 40);
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
    b0 = A * ((A + 1) - (A - 1) * cosw + twoSqrtAAlpha);
    b1 = 2 * A * ((A - 1) - (A + 1) * cosw);
    b2 = A * ((A + 1) - (A - 1) * cosw - twoSqrtAAlpha);
    a0 = (A + 1) + (A - 1) * cosw + twoSqrtAAlpha;
    a1 = -2 * ((A - 1) + (A + 1) * cosw);
    a2 = (A + 1) + (A - 1) * cosw - twoSqrtAAlpha;
  } else if (type === 'highshelf') {
    const A = Math.pow(10, db / 40);
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
    b0 = A * ((A + 1) + (A - 1) * cosw + twoSqrtAAlpha);
    b1 = -2 * A * ((A - 1) + (A + 1) * cosw);
    b2 = A * ((A + 1) + (A - 1) * cosw - twoSqrtAAlpha);
    a0 = (A + 1) - (A - 1) * cosw + twoSqrtAAlpha;
    a1 = 2 * ((A - 1) - (A + 1) * cosw);
    a2 = (A + 1) - (A - 1) * cosw - twoSqrtAAlpha;
  } else if (type === 'lowpass') {
    b0 = (1 - cosw) * 0.5;
    b1 = 1 - cosw;
    b2 = (1 - cosw) * 0.5;
    a0 = 1 + alpha;
    a1 = -2 * cosw;
    a2 = 1 - alpha;
  } else if (type === 'highpass') {
    b0 = (1 + cosw) * 0.5;
    b1 = -(1 + cosw);
    b2 = (1 + cosw) * 0.5;
    a0 = 1 + alpha;
    a1 = -2 * cosw;
    a2 = 1 - alpha;
  } else {
    // peaking
    const A = Math.pow(10, db / 40);
    b0 = 1 + alpha * A;
    b1 = -2 * cosw;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cosw;
    a2 = 1 - alpha / A;
  }

  const invA0 = 1 / (Math.abs(a0) > 1e-12 ? a0 : 1);
  const nb0 = b0 * invA0;
  const nb1 = b1 * invA0;
  const nb2 = b2 * invA0;
  const na1 = a1 * invA0;
  const na2 = a2 * invA0;

  const w = (2 * Math.PI * f) / sr;
  const cos1 = Math.cos(w);
  const sin1 = Math.sin(w);
  const cos2 = Math.cos(2 * w);
  const sin2 = Math.sin(2 * w);
  const numR = nb0 + nb1 * cos1 + nb2 * cos2;
  const numI = -(nb1 * sin1 + nb2 * sin2);
  const denR = 1 + na1 * cos1 + na2 * cos2;
  const denI = -(na1 * sin1 + na2 * sin2);
  const magSq = (numR * numR + numI * numI) / Math.max(1e-24, denR * denR + denI * denI);
  const out = 10 * Math.log10(Math.max(1e-24, magSq));
  return Number.isFinite(out) ? out : 0;
}

/**
 * Exact cascaded RBJ biquad composite magnitude response in dB across all active bands.
 */
export function evaluateCompositeEqCurveDb(bands, freqHz, sampleRate = 48000) {
  if (!Array.isArray(bands) || bands.length === 0) return 0;
  let total = 0;
  for (let i = 0; i < bands.length; i++) {
    total += evaluateRbjBandDb(bands[i], freqHz, sampleRate);
  }
  return Number.isFinite(total) ? total : 0;
}

/**
 * Hit-test interactive EQ nodes in pixel coordinates.
 * Returns nearest node index within radiusPx, or -1.
 */
export function hitTestEqNodes(nodes, px, py, w, h, radiusPx = 16) {
  if (!Array.isArray(nodes) || nodes.length === 0) return -1;
  const safeW = Math.max(1, Number(w) || 1);
  const safeH = Math.max(1, Number(h) || 1);
  const x = Number(px);
  const y = Number(py);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return -1;
  let best = -1;
  let bestDist = Math.max(4, Number(radiusPx) || 16);
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n) continue;
    const rawGain = n.gainDb !== undefined ? n.gainDb : n.gain;
    const nx = freqToNormX(n.freq) * safeW;
    const ny = clamp(dbToNormY(rawGain) * safeH, 8, Math.max(8, safeH - 8));
    const d = Math.hypot(x - nx, y - ny);
    if (d <= bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export class EqCanvasInteractionController {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas || null;
    this.ctx = this.canvas ? this.canvas.getContext?.('2d') || null : null;
    this.callbacks = callbacks || {};
    this.mode = callbacks.mode === 'peq4' ? 'peq4' : 'eq5';

    this.cssWidth = 460;
    this.cssHeight = 124;
    this.dpr = 1;

    this.hoverBand = -1;
    this.dragBand = -1;
    this.selectedBand = 0;
    this.hoverLimiter = false;
    this.dragLimiter = false;
    this.shiftQActive = false;
    this.focused = false;
    this._activePointerId = null;
    this._shiftDragStartY = 0;
    this._shiftDragStartQ = 1.0;

    // Pre-allocated zero-GC curve and RTA buffers
    this._curveFreqs = new Float32Array(CURVE_POINTS);
    for (let i = 0; i < CURVE_POINTS; i++) {
      this._curveFreqs[i] = normXToFreq(i / (CURVE_POINTS - 1));
    }
    this._curveTotalDb = new Float32Array(CURVE_POINTS);
    this._curveBandDb = new Float32Array(CURVE_POINTS);
    this._curveAutoEqDb = new Float32Array(CURVE_POINTS);

    this._rtaFreqs = new Float32Array(RTA_POINTS);
    for (let i = 0; i < RTA_POINTS; i++) {
      this._rtaFreqs[i] = normXToFreq(i / (RTA_POINTS - 1));
    }
    this._rtaAmp = new Float32Array(RTA_POINTS);
    this._rtaPeak = new Float32Array(RTA_POINTS);

    // Pre-allocated reusable band array for zero-GC evaluation
    this._workBands5 = EQ5_DEFAULTS.map((d) => ({ ...d }));
    this._workBands4 = PEQ4_DEFAULTS.map((d) => ({ ...d }));
    this._lastState = null;

    this._resizeObserver = null;
    this._listeners = [];
    this._mounted = false;

    if (this.canvas) {
      this._bind();
    }
  }

  _getDefaults() {
    return this.mode === 'peq4' ? PEQ4_DEFAULTS : EQ5_DEFAULTS;
  }

  _getWorkBands(state) {
    const defs = this._getDefaults();
    const out = this.mode === 'peq4' ? this._workBands4 : this._workBands5;
    if (this.mode === 'peq4') {
      const src = Array.isArray(state?.parametricEq4) ? state.parametricEq4 : null;
      for (let i = 0; i < 4; i++) {
        const b = src && src[i] ? src[i] : defs[i];
        out[i].id = defs[i].id;
        out[i].label = defs[i].label;
        out[i].type = b.type || defs[i].type;
        out[i].freq = clamp(Number(b.freq) || defs[i].freq, defs[i].minHz, defs[i].maxHz);
        out[i].gainDb = clamp(Number(b.gainDb !== undefined ? b.gainDb : b.gain) || 0, -MAX_DB_RANGE, MAX_DB_RANGE);
        out[i].q = clamp(Number(b.q) || defs[i].q, MIN_Q, MAX_Q);
        out[i].enabled = b.enabled !== false;
        out[i].minHz = defs[i].minHz;
        out[i].maxHz = defs[i].maxHz;
      }
      return out;
    }

    const eqFreqs = Array.isArray(state?.eqFreqs) ? state.eqFreqs : null;
    const eqGains = Array.isArray(state?.eqGains) ? state.eqGains : null;
    const eqQs = Array.isArray(state?.eqQs) ? state.eqQs : null;
    for (let i = 0; i < 5; i++) {
      out[i].id = defs[i].id;
      out[i].label = defs[i].label;
      out[i].type = defs[i].type;
      out[i].freq = clamp(Number(eqFreqs?.[i]) || defs[i].freq, defs[i].minHz, defs[i].maxHz);
      out[i].gainDb = clamp(Number(eqGains?.[i]) || 0, -MAX_DB_RANGE, MAX_DB_RANGE);
      out[i].q = clamp(Number(eqQs?.[i]) || defs[i].q, MIN_Q, MAX_Q);
      out[i].enabled = true;
      out[i].minHz = defs[i].minHz;
      out[i].maxHz = defs[i].maxHz;
    }
    return out;
  }

  setMode(mode) {
    const next = mode === 'peq4' ? 'peq4' : 'eq5';
    if (next === this.mode) return this.mode;
    this.mode = next;
    this.hoverBand = -1;
    this.dragBand = -1;
    this.shiftQActive = false;
    this.selectedBand = clamp(this.selectedBand, 0, this._getDefaults().length - 1);
    this.callbacks.onModeChange?.(this.mode);
    return this.mode;
  }

  resize() {
    if (!this.canvas) return;
    const rect = typeof this.canvas.getBoundingClientRect === 'function'
      ? this.canvas.getBoundingClientRect()
      : { width: this.canvas.width || 460, height: this.canvas.height || 124 };
    const cssW = Math.max(120, Math.round(rect.width || this.canvas.clientWidth || 460));
    const cssH = Math.max(72, Math.round(rect.height || this.canvas.clientHeight || 124));
    const dprRaw = (typeof window !== 'undefined' && Number(window.devicePixelRatio)) || 1;
    const dpr = clamp(dprRaw, 1, 3);
    const backingW = Math.max(1, Math.round(cssW * dpr));
    const backingH = Math.max(1, Math.round(cssH * dpr));
    this.cssWidth = cssW;
    this.cssHeight = cssH;
    this.dpr = dpr;
    if (this.canvas.width !== backingW || this.canvas.height !== backingH) {
      this.canvas.width = backingW;
      this.canvas.height = backingH;
    }
  }

  _eventCoords(e) {
    const rect = typeof this.canvas.getBoundingClientRect === 'function'
      ? this.canvas.getBoundingClientRect()
      : { left: 0, top: 0, width: this.cssWidth, height: this.cssHeight };
    const rw = Math.max(1, rect.width || this.cssWidth);
    const rh = Math.max(1, rect.height || this.cssHeight);
    return {
      x: ((e.clientX - rect.left) / rw) * this.cssWidth,
      y: ((e.clientY - rect.top) / rh) * this.cssHeight,
    };
  }

  _emitReadout(text) {
    this.callbacks.onReadout?.(text);
  }

  _formatBandReadout(idx, band, prefix = '') {
    const note = freqToMusicalNote(band.freq);
    const gStr = `${band.gainDb > 0 ? '+' : ''}${band.gainDb.toFixed(1)} dB`;
    const lead = prefix ? `${prefix} ` : '';
    return `${lead}B${idx + 1} · ${formatFreqLabel(band.freq)} (${note}) · ${gStr} · Q ${band.q.toFixed(2)}`;
  }

  _getCurrentState() {
    if (typeof this.callbacks.getState === 'function') {
      const s = this.callbacks.getState();
      if (s) this._lastState = s;
    }
    return this._lastState || {};
  }

  _onListener(type, fn, opts) {
    if (!this.canvas || typeof this.canvas.addEventListener !== 'function') return;
    this.canvas.addEventListener(type, fn, opts);
    this._listeners.push({ type, fn, opts });
  }

  _bind() {
    if (this._mounted || !this.canvas) return;
    this._mounted = true;
    if (this.canvas.style) {
      this.canvas.style.touchAction = 'none';
    }
    if (typeof this.canvas.setAttribute === 'function') {
      if (!this.canvas.hasAttribute?.('tabindex')) this.canvas.setAttribute('tabindex', '0');
      this.canvas.setAttribute('role', 'application');
      this.canvas.setAttribute('aria-label', 'Interactive Parametric EQ Canvas');
    }

    this.resize();
    if (typeof ResizeObserver === 'function') {
      try {
        this._resizeObserver = new ResizeObserver(() => this.resize());
        this._resizeObserver.observe(this.canvas);
      } catch {}
    }

    this._onListener('focus', () => { this.focused = true; });
    this._onListener('blur', () => { this.focused = false; });

    this._onListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      const st = this._getCurrentState();
      const bands = this._getWorkBands(st);
      const p = this._eventCoords(e);
      const hit = hitTestEqNodes(bands, p.x, p.y, this.cssWidth, this.cssHeight, 16);
      const limY = ceilDbToY(st.limiterCeiling ?? -1.5, this.cssHeight);
      const nearLim = hit < 0 && Math.abs(p.y - limY) <= 7;

      if (hit >= 0 && typeof this.callbacks.onMidiLearnCheck === 'function' && this.callbacks.onMidiLearnCheck(hit)) {
        return;
      }

      if (hit >= 0) {
        this.dragBand = hit;
        this.selectedBand = hit;
        this.dragLimiter = false;
        this.shiftQActive = Boolean(e.shiftKey);
        this._shiftDragStartY = p.y;
        this._shiftDragStartQ = bands[hit].q;
        this._activePointerId = e.pointerId;
        this.canvas.setPointerCapture?.(e.pointerId);
        this.canvas.focus?.();
        if (this.shiftQActive) {
          this._emitReadout(this._formatBandReadout(hit, bands[hit], 'Q'));
        } else {
          this._applyBandDrag(hit, p.x, p.y, bands);
        }
        if (this.canvas.style) this.canvas.style.cursor = this.shiftQActive ? 'ns-resize' : 'grabbing';
      } else if (nearLim) {
        this.dragLimiter = true;
        this.dragBand = -1;
        this._activePointerId = e.pointerId;
        this.canvas.setPointerCapture?.(e.pointerId);
        const ceilDb = yToCeilDb(p.y, this.cssHeight);
        this.callbacks.onLimiterChange?.(ceilDb);
        this._emitReadout(`Brickwall Limiter Ceiling: ${ceilDb.toFixed(1)} dB`);
        if (this.canvas.style) this.canvas.style.cursor = 'ns-resize';
      }
    });

    this._onListener('pointermove', (e) => {
      const st = this._getCurrentState();
      const bands = this._getWorkBands(st);
      const p = this._eventCoords(e);

      if (this.dragLimiter) {
        const ceilDb = yToCeilDb(p.y, this.cssHeight);
        this.callbacks.onLimiterChange?.(ceilDb);
        this._emitReadout(`Brickwall Limiter Ceiling: ${ceilDb.toFixed(1)} dB`);
        if (this.canvas.style) this.canvas.style.cursor = 'ns-resize';
        return;
      }

      if (this.dragBand >= 0) {
        const idx = this.dragBand;
        if (e.shiftKey || this.shiftQActive) {
          if (!this.shiftQActive) {
            this.shiftQActive = true;
            this._shiftDragStartY = p.y;
            this._shiftDragStartQ = bands[idx].q;
          }
          const deltaY = this._shiftDragStartY - p.y;
          const nextQ = clamp(Math.round(this._shiftDragStartQ * Math.pow(1.018, deltaY) * 100) / 100, MIN_Q, MAX_Q);
          bands[idx].q = nextQ;
          this.callbacks.onBandChange?.({
            mode: this.mode,
            index: idx,
            freq: bands[idx].freq,
            gainDb: bands[idx].gainDb,
            q: nextQ,
          });
          this._emitReadout(this._formatBandReadout(idx, bands[idx], 'Q'));
          if (this.canvas.style) this.canvas.style.cursor = 'ns-resize';
        } else {
          this._applyBandDrag(idx, p.x, p.y, bands);
          if (this.canvas.style) this.canvas.style.cursor = 'grabbing';
        }
        return;
      }

      this.hoverBand = hitTestEqNodes(bands, p.x, p.y, this.cssWidth, this.cssHeight, 16);
      const limY = ceilDbToY(st.limiterCeiling ?? -1.5, this.cssHeight);
      this.hoverLimiter = this.hoverBand < 0 && Math.abs(p.y - limY) <= 7;
      if (this.canvas.style) {
        this.canvas.style.cursor = this.hoverBand >= 0 ? 'grab' : (this.hoverLimiter ? 'ns-resize' : 'crosshair');
      }
      if (this.hoverBand >= 0) {
        this._emitReadout(this._formatBandReadout(this.hoverBand, bands[this.hoverBand]));
      } else if (this.hoverLimiter) {
        this._emitReadout(`Limiter Ceiling: ${(st.limiterCeiling ?? -1.5).toFixed(1)} dB · Drag or double-click to reset`);
      }
    });

    const endDrag = () => {
      if (this._activePointerId !== null) {
        try { this.canvas.releasePointerCapture?.(this._activePointerId); } catch {}
        this._activePointerId = null;
      }
      this.dragBand = -1;
      this.dragLimiter = false;
      this.shiftQActive = false;
      if (this.canvas.style) {
        this.canvas.style.cursor = this.hoverBand >= 0 ? 'grab' : (this.hoverLimiter ? 'ns-resize' : 'crosshair');
      }
    };
    this._onListener('pointerup', endDrag);
    this._onListener('pointercancel', endDrag);

    this._onListener('pointerleave', () => {
      if (this.dragBand < 0 && !this.dragLimiter) {
        this.hoverBand = -1;
        this.hoverLimiter = false;
        if (this.canvas.style) this.canvas.style.cursor = 'crosshair';
      }
    });

    this._onListener('dblclick', (e) => {
      const st = this._getCurrentState();
      const bands = this._getWorkBands(st);
      const defs = this._getDefaults();
      const p = this._eventCoords(e);
      const hit = hitTestEqNodes(bands, p.x, p.y, this.cssWidth, this.cssHeight, 16);
      if (hit >= 0) {
        const def = defs[hit];
        this.callbacks.onBandReset?.({
          mode: this.mode,
          index: hit,
          freq: def.freq,
          gainDb: 0,
          q: def.q,
        });
        this._emitReadout(`Reset B${hit + 1} · ${formatFreqLabel(def.freq)} (${freqToMusicalNote(def.freq)}) · 0.0 dB · Q ${def.q.toFixed(2)}`);
      } else {
        const limY = ceilDbToY(st.limiterCeiling ?? -1.5, this.cssHeight);
        if (Math.abs(p.y - limY) <= 8) {
          this.callbacks.onLimiterReset?.(-1.5);
          this._emitReadout('Limiter Ceiling reset to -1.5 dB');
        }
      }
    });

    this._onListener('wheel', (e) => {
      const st = this._getCurrentState();
      const bands = this._getWorkBands(st);
      const p = this._eventCoords(e);
      const b = this.dragBand >= 0 ? this.dragBand : hitTestEqNodes(bands, p.x, p.y, this.cssWidth, this.cssHeight, 18);
      if (b < 0) return;
      e.preventDefault();
      const nextQ = clamp(Math.round(bands[b].q * (e.deltaY < 0 ? 1.14 : 0.88) * 100) / 100, MIN_Q, MAX_Q);
      bands[b].q = nextQ;
      this.callbacks.onBandChange?.({
        mode: this.mode,
        index: b,
        freq: bands[b].freq,
        gainDb: bands[b].gainDb,
        q: nextQ,
      });
      this._emitReadout(this._formatBandReadout(b, bands[b], 'Q'));
    }, { passive: false });

    this._onListener('keydown', (e) => {
      const st = this._getCurrentState();
      const bands = this._getWorkBands(st);
      const defs = this._getDefaults();
      const n = defs.length;
      if (n === 0) return;

      if (e.key === 'Tab') {
        if (e.shiftKey && this.selectedBand > 0) {
          e.preventDefault();
          this.selectedBand -= 1;
          this._emitReadout(this._formatBandReadout(this.selectedBand, bands[this.selectedBand]));
        } else if (!e.shiftKey && this.selectedBand < n - 1) {
          e.preventDefault();
          this.selectedBand += 1;
          this._emitReadout(this._formatBandReadout(this.selectedBand, bands[this.selectedBand]));
        }
        return;
      }
      if (e.key === '[' || e.key === ']') {
        e.preventDefault();
        this.selectedBand = (this.selectedBand + (e.key === ']' ? 1 : -1) + n) % n;
        this._emitReadout(this._formatBandReadout(this.selectedBand, bands[this.selectedBand]));
        return;
      }

      const idx = clamp(this.selectedBand, 0, n - 1);
      const def = defs[idx];
      const b = bands[idx];
      let changed = false;
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const step = e.shiftKey ? 2.0 : 0.5;
        b.gainDb = clamp(Math.round((b.gainDb + (e.key === 'ArrowUp' ? step : -step)) * 2) / 2, -MAX_DB_RANGE, MAX_DB_RANGE);
        changed = true;
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const ratio = e.shiftKey ? 1.15 : 1.04;
        b.freq = Math.round(clamp(b.freq * (e.key === 'ArrowRight' ? ratio : 1 / ratio), def.minHz, def.maxHz));
        changed = true;
      } else if (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_') {
        e.preventDefault();
        b.q = clamp(Math.round(b.q * (e.key === '+' || e.key === '=' ? 1.12 : 0.89) * 100) / 100, MIN_Q, MAX_Q);
        changed = true;
      } else if (e.key === '0' || e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        this.callbacks.onBandReset?.({
          mode: this.mode,
          index: idx,
          freq: def.freq,
          gainDb: 0,
          q: def.q,
        });
        this._emitReadout(`Reset B${idx + 1} · ${formatFreqLabel(def.freq)} (${freqToMusicalNote(def.freq)}) · 0.0 dB · Q ${def.q.toFixed(2)}`);
        return;
      }

      if (changed) {
        this.callbacks.onBandChange?.({
          mode: this.mode,
          index: idx,
          freq: b.freq,
          gainDb: b.gainDb,
          q: b.q,
        });
        this._emitReadout(this._formatBandReadout(idx, b));
      }
    });
  }

  _applyBandDrag(idx, px, py, bands) {
    const def = this._getDefaults()[idx];
    if (!def) return;
    const rawHz = normXToFreq(px / Math.max(1, this.cssWidth));
    const freq = Math.round(clamp(rawHz, def.minHz, def.maxHz));
    const gainDb = clamp(Math.round(normYToDb(py / Math.max(1, this.cssHeight)) * 2) / 2, -MAX_DB_RANGE, MAX_DB_RANGE);
    bands[idx].freq = freq;
    bands[idx].gainDb = gainDb;
    this.callbacks.onBandChange?.({
      mode: this.mode,
      index: idx,
      freq,
      gainDb,
      q: bands[idx].q,
    });
    this._emitReadout(this._formatBandReadout(idx, bands[idx]));
  }

  _sampleRta(data, dtSec) {
    const spec = data?.specSmooth;
    const freqArr = data?.freqMain;
    const sr = Math.max(8000, Number(data?.sampleRate) || 48000);
    const hasSpec = spec && spec.length > 0;
    const hasByte = freqArr && freqArr.length > 0;
    const len = hasSpec ? spec.length : (hasByte ? freqArr.length : 0);
    const binHz = len > 0 ? (sr * 0.5) / len : 1;
    const peakDecay = Math.exp(-Math.max(0.004, Math.min(0.1, dtSec)) * 2.1);

    for (let i = 0; i < RTA_POINTS; i++) {
      let amp = 0;
      if (len > 0) {
        const fBin = this._rtaFreqs[i] / binHz;
        const i0 = Math.min(len - 1, Math.max(1, fBin | 0));
        const i1 = Math.min(len - 1, i0 + 1);
        const frac = clamp(fBin - i0, 0, 1);
        if (hasSpec) {
          const v0 = Number.isFinite(spec[i0]) ? spec[i0] : 0;
          const v1 = Number.isFinite(spec[i1]) ? spec[i1] : 0;
          amp = v0 + (v1 - v0) * frac;
        } else {
          const v0 = (freqArr[i0] || 0) / 255;
          const v1 = (freqArr[i1] || 0) / 255;
          amp = v0 + (v1 - v0) * frac;
        }
      }
      amp = clamp(amp, 0, 1.0);
      this._rtaAmp[i] = amp;
      const decayed = this._rtaPeak[i] * peakDecay;
      this._rtaPeak[i] = amp > decayed ? amp : decayed;
    }
    return len > 0;
  }

  _drawReadoutPill(ctx, w, h, text, anchorX, anchorY, isLight) {
    if (!text) return;
    ctx.save();
    ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    const textW = Math.ceil(ctx.measureText(text).width);
    const padX = 7;
    const pillW = textW + padX * 2;
    const pillH = 18;
    const x = clamp(anchorX - pillW * 0.5, 4, Math.max(4, w - pillW - 4));
    const preferAbove = anchorY - pillH - 12;
    const y = preferAbove >= 4 ? preferAbove : clamp(anchorY + 14, 4, Math.max(4, h - pillH - 4));

    drawRoundedRectPath(ctx, x, y, pillW, pillH, 4);
    ctx.fillStyle = isLight ? 'rgba(255, 255, 255, 0.94)' : 'rgba(9, 13, 20, 0.92)';
    ctx.fill();
    ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.22)' : 'rgba(148, 163, 184, 0.36)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = isLight ? '#0f172a' : '#f1f5f9';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + padX, y + pillH * 0.5 + 0.5);
    ctx.restore();
  }

  render(state, audioData = null, opts = {}) {
    if (!this.canvas || !this.ctx) return;
    this._lastState = state || this._lastState || {};
    const st = this._lastState;
    const ctx = this.ctx;
    const w = this.cssWidth;
    const h = this.cssHeight;
    const dpr = this.dpr;
    const isLight = Boolean(opts.isLight);
    const dtSec = Number.isFinite(opts.dtSec) ? opts.dtSec : 0.01667;
    const sr = Math.max(8000, Number(audioData?.sampleRate) || 48000);
    const bypass = Boolean(st.eqBypass || st.masterBypass);

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // 1. Studio frequency & dB graticule
    const midY = h * 0.5;
    ctx.strokeStyle = isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < GRID_DBS.length; i++) {
      const gy = dbToNormY(GRID_DBS[i]) * h;
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
    }
    for (let i = 0; i < GRID_FREQS_HZ.length; i++) {
      const gx = freqToNormX(GRID_FREQS_HZ[i]) * w;
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
    }
    ctx.stroke();

    // Emphasized 0 dB center line
    ctx.strokeStyle = isLight ? 'rgba(15,23,42,0.18)' : 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.stroke();

    // Subtle frequency labels along bottom
    ctx.fillStyle = isLight ? 'rgba(15,23,42,0.42)' : 'rgba(148,163,184,0.46)';
    ctx.font = '500 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    for (let i = 0; i < GRID_FREQS_HZ.length; i++) {
      const hz = GRID_FREQS_HZ[i];
      const gx = freqToNormX(hz) * w;
      if (gx < 14 || gx > w - 14) continue;
      ctx.fillText(hz >= 1000 ? `${hz / 1000}k` : String(hz), gx, h - 2);
    }

    // 2. Live post-DSP log-RTA spectrum fill + peak-hold trace
    if (this._sampleRta(audioData, dtSec)) {
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i < RTA_POINTS; i++) {
        const x = (i / (RTA_POINTS - 1)) * w;
        const y = h - this._rtaAmp[i] * (h - 10);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = isLight ? 'rgba(2,132,199,0.14)' : 'rgba(56,189,248,0.14)';
      ctx.fill();

      // Peak-hold trace
      ctx.beginPath();
      for (let i = 0; i < RTA_POINTS; i++) {
        const x = (i / (RTA_POINTS - 1)) * w;
        const y = h - this._rtaPeak[i] * (h - 10);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = isLight ? 'rgba(2,132,199,0.34)' : 'rgba(125,211,252,0.34)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // 3. Evaluate exact cascaded RBJ biquad transfer curves (zero-GC)
    const bands = this._getWorkBands(st);
    const hotIdx = this.dragBand >= 0 ? this.dragBand : this.hoverBand;
    this._curveTotalDb.fill(0);

    const dbfbOn = Boolean((audioData?.dbfb ?? st.dbfb) && !st.masterBypass);
    const dbfbAmt = Number.isFinite(Number(st.dbfbAmount)) ? clamp(Number(st.dbfbAmount), 0, 1) : 0.75;
    const dbfbLog2 = Math.log2(clamp(Number(st.dbfbFreq) || 58, 30, 140));
    const dseeOn = Boolean((audioData?.dsee ?? st.dsee) && !st.masterBypass);
    const log2_10500 = Math.log2(10500);

    for (let i = 0; i < CURVE_POINTS; i++) {
      const f = this._curveFreqs[i];
      if (dbfbOn) {
        const dOff = Math.log2(f) - dbfbLog2;
        this._curveTotalDb[i] += 5.5 * dbfbAmt * Math.exp(-(dOff * dOff) * 1.3);
      }
      if (dseeOn && f > 5000) {
        this._curveTotalDb[i] += 3.8 / (1 + Math.exp(-(Math.log2(f) - log2_10500) * 2.4));
      }
    }

    // Per-band translucent colored bell/shelf fills
    for (let b = 0; b < bands.length; b++) {
      const band = bands[b];
      const isHot = b === hotIdx;
      const gAbs = Math.abs(band.gainDb);
      if (!bypass && (gAbs > 0.05 || isHot)) {
        ctx.beginPath();
        ctx.moveTo(0, midY);
        for (let i = 0; i < CURVE_POINTS; i++) {
          const db = evaluateRbjBandDb(band, this._curveFreqs[i], sr);
          this._curveBandDb[i] = db;
          this._curveTotalDb[i] += db;
          const x = (i / (CURVE_POINTS - 1)) * w;
          const y = clamp(dbToNormY(db) * h, 4, h - 4);
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, midY);
        ctx.closePath();
        ctx.fillStyle = isHot ? BAND_FILL_HOT_RGBA[b] : BAND_FILL_RGBA[b];
        ctx.fill();

        if (isHot) {
          ctx.beginPath();
          for (let i = 0; i < CURVE_POINTS; i++) {
            const x = (i / (CURVE_POINTS - 1)) * w;
            const y = clamp(dbToNormY(this._curveBandDb[i]) * h, 4, h - 4);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = BAND_COLORS[b];
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      } else if (!bypass) {
        for (let i = 0; i < CURVE_POINTS; i++) {
          this._curveTotalDb[i] += evaluateRbjBandDb(band, this._curveFreqs[i], sr);
        }
      }
    }

    // 4. Optional AutoEQ dashed overlay via evaluateAutoEqMagnitudeDb
    const calProfile = st.calEqProfile && typeof st.calEqProfile === 'object' && !st.calEqBypass
      ? st.calEqProfile
      : null;
    if (calProfile && Array.isArray(calProfile.filters) && calProfile.filters.length > 0) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      for (let i = 0; i < CURVE_POINTS; i++) {
        const db = evaluateAutoEqMagnitudeDb(calProfile, this._curveFreqs[i], sr);
        this._curveAutoEqDb[i] = db;
        const x = (i / (CURVE_POINTS - 1)) * w;
        const y = clamp(dbToNormY(db) * h, 4, h - 4);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = isLight ? 'rgba(139, 92, 246, 0.72)' : 'rgba(196, 181, 253, 0.78)';
      ctx.lineWidth = 1.35;
      ctx.stroke();
      ctx.restore();
    }

    // 5. Composite master EQ transfer curve
    ctx.beginPath();
    for (let i = 0; i < CURVE_POINTS; i++) {
      const x = (i / (CURVE_POINTS - 1)) * w;
      const y = clamp(dbToNormY(this._curveTotalDb[i]) * h, 5, h - 5);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = bypass ? 'rgba(148,163,184,0.60)' : (isLight ? '#b45309' : '#f8fafc');
    ctx.lineWidth = 2.0;
    ctx.stroke();

    // 6. Draggable brickwall Limiter ceiling line
    const ceilDb = Number.isFinite(Number(st.limiterCeiling)) ? Number(st.limiterCeiling) : -1.5;
    const limY = ceilDbToY(ceilDb, h);
    const limHot = this.dragLimiter || this.hoverLimiter;
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = limHot ? '#fb7185' : 'rgba(244,63,94,0.68)';
    ctx.lineWidth = limHot ? 1.8 : 1.25;
    ctx.beginPath();
    ctx.moveTo(0, limY);
    ctx.lineTo(w, limY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = limHot ? '#f43f5e' : 'rgba(15,23,42,0.82)';
    ctx.fillRect(w - 76, Math.max(2, limY - 8), 72, 15);
    ctx.fillStyle = limHot ? '#ffffff' : '#fda4af';
    ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`LIM ${ceilDb.toFixed(1)}dB`, w - 7, Math.max(9.5, limY));
    ctx.restore();

    // 7. Interactive band nodes
    for (let b = 0; b < bands.length; b++) {
      const band = bands[b];
      const nx = freqToNormX(band.freq) * w;
      const ny = clamp(dbToNormY(band.gainDb) * h, 8, h - 8);
      const isHot = b === hotIdx;
      const isFocus = this.focused && b === this.selectedBand;
      const col = BAND_COLORS[b] || '#38bdf8';

      if (isHot || isFocus) {
        ctx.beginPath();
        ctx.arc(nx, ny, isHot ? 11 : 10, 0, Math.PI * 2);
        ctx.strokeStyle = isFocus && !isHot ? 'rgba(248,250,252,0.75)' : col;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(nx, ny, isHot ? 6.8 : 5.6, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.strokeStyle = isLight ? '#ffffff' : '#0b0f17';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.fillStyle = '#090d14';
      ctx.font = '700 8px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(b + 1), nx, ny + 0.5);
    }

    // 8. Hover / Drag Frequency · Musical Note · dB · Q Readout Pill
    if (hotIdx >= 0 && hotIdx < bands.length) {
      const band = bands[hotIdx];
      const nx = freqToNormX(band.freq) * w;
      const ny = clamp(dbToNormY(band.gainDb) * h, 8, h - 8);
      const pill = `B${hotIdx + 1} · ${formatFreqLabel(band.freq)} · ${freqToMusicalNote(band.freq)} · ${band.gainDb > 0 ? '+' : ''}${band.gainDb.toFixed(1)} dB · Q ${band.q.toFixed(2)}`;
      this._drawReadoutPill(ctx, w, h, pill, nx, ny, isLight);
    } else if (limHot) {
      this._drawReadoutPill(ctx, w, h, `LIM ${ceilDb.toFixed(1)} dB`, w * 0.5, limY, isLight);
    }

    ctx.restore();
  }

  destroy() {
    if (this._resizeObserver) {
      try { this._resizeObserver.disconnect(); } catch {}
      this._resizeObserver = null;
    }
    if (this.canvas && typeof this.canvas.removeEventListener === 'function') {
      for (let i = 0; i < this._listeners.length; i++) {
        const l = this._listeners[i];
        try { this.canvas.removeEventListener(l.type, l.fn, l.opts); } catch {}
      }
    }
    this._listeners.length = 0;
    this._mounted = false;
  }

  dispose() {
    this.destroy();
  }
}

export function createEqCanvasController(canvas, callbacks = {}) {
  return new EqCanvasInteractionController(canvas, callbacks);
}
