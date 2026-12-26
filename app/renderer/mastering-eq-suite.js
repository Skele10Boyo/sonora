// Sonora — Mastering Studio Outboards & Hardware Equalizers Suite
// Properly scaled studio hardware faceplates with authentic Davies-1900 Bakelite skirts,
// Neve RAF-blue Marconi pointers, SSL color-coded rotary caps, Manley fluted brass knobs,
// radial 0–10 silkscreen calibration scales, ruby jewel pilot lamps, and full-scale analog VU meters.

import { ambientBackdrop } from './ambient-backdrop.js';
import { extractLogBands } from './dynamics-tuner.js';
import {
  drawHardwareEmblem,
  drawMachinedChassis,
  drawOpticalGlassOverlay,
  computeAdaptiveDeckRect,
  drawChassisShadow,
  getSurfacePattern,
} from './brand-emblems.js';
import { deckPlateCache, resolveCanvasDpr, ambientVariantKey } from './deck-plate-cache.js';

const DEF_EQ_FREQS = [60, 230, 910, 3600, 12000];
const MONO_FONT = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';
const MEQ_CONFIGS = {
  'meq-pultec':    { finish: 'pultec',    brand: 'PULTEC EQP-1A', sub: 'VACUUM TUBE PROGRAM EQUALIZER · 19 IN RACK', accent: '#ff9f43' },
  'meq-ssl4k':     { finish: 'silver',    brand: 'SSL 4000 G+',   sub: 'MASTER BUS COMP & 4-BAND PARAMETRIC', accent: '#38bdf8' },
  'meq-neve1073':  { finish: 'neve',      brand: 'NEVE 1073',     sub: 'CLASS-A MARINAIR TRANSFORMER EQ', accent: '#ef4444' },
  'meq-api5500':   { finish: 'obsidian',  brand: 'API 5500',      sub: 'DUAL MASTERING PROPORTIONAL-Q', accent: '#f59e0b' },
  'meq-manley':    { finish: 'champagne', brand: 'MANLEY',        sub: 'MASSIVE PASSIVE STEREO TUBE EQ', accent: '#d97706' },
  'meq-klark31':   { finish: 'silver',    brand: 'KLARK TEKNIK',  sub: 'DN360 DUAL 31-BAND GRAPHIC EQ', accent: '#10b981' },
  'meq-weiss':     { finish: 'silver',    brand: 'WEISS EQ1-MK2', sub: 'SWISS LINEAR-PHASE MASTERING DSP', accent: '#0284c7' },
  'meq-baxandall': { finish: 'champagne', brand: 'DANGEROUS BAX', sub: 'AUDIOPHILE BAXANDALL SHELF MATRIX', accent: '#ea580c' },
  'meq-midside':   { finish: 'obsidian',  brand: 'SONORA M/S',    sub: 'DYNAMIC MID-SIDE STEREO SCULPTOR', accent: '#a855f7' },
  'meq-atmos':     { finish: 'obsidian',  brand: 'ATMOS 7.1.4',   sub: 'SPATIAL OBJECT BED & HEIGHT METER', accent: '#06b6d4' },
};
const MEQ_CACHED_RACK_MODES = new Set([
  'meq-pultec',
  'meq-ssl4k',
  'meq-neve1073',
  'meq-api5500',
  'meq-manley',
]);

const MEQ_EQ_STEPS = 72;
const MEQ_EQ_HZ = Float32Array.from({ length: MEQ_EQ_STEPS + 1 }, (_, i) => 24 * Math.pow(20000 / 24, i / MEQ_EQ_STEPS));
const MEQ_EQ_T = Float32Array.from({ length: MEQ_EQ_STEPS + 1 }, (_, i) => i / MEQ_EQ_STEPS);
const MEQ_PULTEC_W = Float32Array.from(MEQ_EQ_HZ, (hz) => {
  const l1 = Math.log2(hz / 62);
  const l2 = Math.log2(hz / 175);
  return 4.8 * Math.exp(-(l1 * l1)) - 2.4 * Math.exp(-(l2 * l2));
});
const MEQ_NEVE_W = Float32Array.from(MEQ_EQ_HZ, (hz) => {
  const l = Math.log2(hz / 110);
  return 3.2 * Math.exp(-(l * l));
});
const MEQ_MANLEY_W = Float32Array.from(MEQ_EQ_HZ, (hz) => 3.5 * Math.sin(Math.log2(hz / 250)));
const MEQ_BAR_FILL = Object.fromEntries(Object.entries(MEQ_CONFIGS).map(([k, v]) => [k, v.accent + '5a']));

const MS_FFT_BINS = 112;
const MS_LOG_MIN = Math.log10(20);
const MS_LOG_SPAN = Math.log10(20000) - MS_LOG_MIN;
const MS_FFT_U = Float32Array.from({ length: MS_FFT_BINS }, (_, i) => i / (MS_FFT_BINS - 1));
const MS_FFT_POW = Float32Array.from({ length: MS_FFT_BINS }, (_, i) => Math.pow(i / (MS_FFT_BINS - 1), 1.85));
const MS_CURVE_HZ = Float32Array.from({ length: MS_FFT_BINS + 1 }, (_, i) => Math.pow(10, MS_LOG_MIN + (i / MS_FFT_BINS) * MS_LOG_SPAN));
const MS_MID_BELL_W = Float32Array.from(MS_CURVE_HZ, (hz) => {
  const oct = Math.log2(hz / 175);
  return Math.exp(-(oct * oct) * 1.05);
});
const MS_MID_SHELF_W = Float32Array.from(MS_CURVE_HZ, (hz) => 1 / (1 + Math.exp(-Math.log2(hz / 4800) * 2.3)));
const MS_SIDE_LO_W = Float32Array.from(MS_CURVE_HZ, (hz) => 1 / (1 + Math.exp(Math.log2(hz / 42) * 2.4)));
const MS_SIDE_DIP_W = Float32Array.from(MS_CURVE_HZ, (hz) => {
  const oct = Math.log2(hz / 2750);
  return Math.exp(-(oct * oct) * 1.45);
});
const MS_NODE_U_2750 = (Math.log10(2750) - MS_LOG_MIN) / MS_LOG_SPAN;
const MS_NODE_U_175 = (Math.log10(175) - MS_LOG_MIN) / MS_LOG_SPAN;
const MS_NODE_U_5800 = (Math.log10(5800) - MS_LOG_MIN) / MS_LOG_SPAN;

function createOffscreenSprite(w, h) {
  try {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      return c;
    }
  } catch { /* headless Node fallback */ }
  return null;
}

export class MasteringEqSuite {
  constructor() {
    this.time = 0;
    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.midBands = new Float32Array(32);
    this.sideBands = new Float32Array(32);
    this.midPeaks = new Float32Array(32);
    this.sidePeaks = new Float32Array(32);
    this.midRms = 0;
    this.sideRms = 0;
    this.stereoCorr = 0.85;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.compGr = 0;
    this.showEqLine = true;
    this._miniVuCache = new Map();
    this._plateIds = new Set();
    this._dynGradCache = new Map();
    this._dynGradCtx = null;
    this._tubeSprites = new Map();
    this._eqCurveKey = '';
    this._eqCurveVals = new Float32Array(MEQ_EQ_STEPS + 1);
    this._msEqKey = '';
    this._msEqVals = new Float32Array(MS_FFT_BINS + 1);
    this._msMidY = new Float32Array(MS_FFT_BINS + 1);
    this._msSideY = new Float32Array(MS_FFT_BINS + 1);
    this._msFftSpecLen = 0;
    this._msFftIdx = new Uint16Array(MS_FFT_BINS);
  }

  releaseCaches() {
    for (const id of this._plateIds) deckPlateCache.invalidate(id);
    this._plateIds.clear();
    this._miniVuCache.clear();
    this._dynGradCache.clear();
    this._dynGradCtx = null;
    this._tubeSprites.clear();
    this._eqCurveKey = '';
    this._msEqKey = '';
    this._msFftSpecLen = 0;
  }

  _getDynGrad(ctx, key, factory) {
    if (this._dynGradCtx !== ctx) {
      this._dynGradCache.clear();
      this._dynGradCtx = ctx;
    }
    let g = this._dynGradCache.get(key);
    if (!g) {
      if (this._dynGradCache.size > 48) this._dynGradCache.clear();
      g = factory();
      this._dynGradCache.set(key, g);
    }
    return g;
  }

  _update(data, dt) {
    const safeDt = Math.min(0.05, Math.max(0.0004, dt || 0.016));
    this.time += safeDt;
    const stats = extractLogBands(data, this.bands, this.peaks, safeDt, {
      minHz: 24, maxHz: 19500, attack: 68, release: 24, peakFall: 0.82,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;

    const sMid = data?.specMid;
    const sSide = data?.specSide;
    const hasMs = !!(data?.msActive && sMid && sSide && sMid.length > 16 && sSide.length > 16);
    const att = 1 - Math.exp(-safeDt * 62);
    const rel = Math.exp(-safeDt * 22);
    const pkFall = safeDt * 0.72;

    // Verify if M/S buffers contain actual non-zero spectral energy
    let msSum = 0;
    if (hasMs && stats.active) {
      const step = Math.max(1, (sMid.length / 48) | 0);
      for (let k = 0; k < sMid.length; k += step) {
        const vm = sMid[k];
        const vs = sSide[k];
        if (Number.isFinite(vm)) msSum += vm;
        if (Number.isFinite(vs)) msSum += vs;
      }
    }

    let mAccum = 0;
    let sAccum = 0;
    if (hasMs && stats.active && msSum > 0.0005) {
      const nM = sMid.length;
      const nS = sSide.length;
      const sr = data?.sampleRate || 48000;
      const nyq = sr * 0.5;
      const logMin = Math.log(24);
      const logSpan = Math.log(19500 / 24);
      for (let i = 0; i < 32; i++) {
        const fLo = Math.exp(logMin + (i / 32) * logSpan);
        const fHi = Math.exp(logMin + ((i + 1) / 32) * logSpan);
        const bLoM = Math.max(1, Math.min(nM - 1, Math.floor((fLo / nyq) * (nM - 1))));
        const bHiM = Math.max(bLoM, Math.min(nM - 1, Math.ceil((fHi / nyq) * (nM - 1))));
        let peakM = 0, peakS = 0;
        for (let b = bLoM; b <= bHiM; b++) {
          const valM = sMid[b];
          if (Number.isFinite(valM) && valM > peakM) peakM = valM;
          const bs = Math.min(nS - 1, b);
          const valS = sSide[bs];
          if (Number.isFinite(valS) && valS > peakS) peakS = valS;
        }
        const vm = Math.min(1, peakM * 1.18);
        const vs = Math.min(1, peakS * 1.48);
        this.midBands[i] = vm > this.midBands[i] ? this.midBands[i] + (vm - this.midBands[i]) * att : this.midBands[i] * rel;
        this.sideBands[i] = vs > this.sideBands[i] ? this.sideBands[i] + (vs - this.sideBands[i]) * att : this.sideBands[i] * rel;
        this.midPeaks[i] = Math.max(this.midBands[i], this.midPeaks[i] - pkFall);
        this.sidePeaks[i] = Math.max(this.sideBands[i], this.sidePeaks[i] - pkFall);
        mAccum += this.midBands[i];
        sAccum += this.sideBands[i];
      }
    } else {
      for (let i = 0; i < 32; i++) {
        const u = i / 31;
        const tm = stats.active ? Math.min(1, this.bands[i] * (0.96 - u * 0.14)) : 0;
        const ts = stats.active ? Math.min(1, this.bands[i] * (0.28 + Math.sin(u * Math.PI * 0.85) * 0.56)) : 0;
        this.midBands[i] = tm > this.midBands[i] ? this.midBands[i] + (tm - this.midBands[i]) * att : this.midBands[i] * rel;
        this.sideBands[i] = ts > this.sideBands[i] ? this.sideBands[i] + (ts - this.sideBands[i]) * att : this.sideBands[i] * rel;
        this.midPeaks[i] = Math.max(this.midBands[i], this.midPeaks[i] - pkFall);
        this.sidePeaks[i] = Math.max(this.sideBands[i], this.sidePeaks[i] - pkFall);
        mAccum += this.midBands[i];
        sAccum += this.sideBands[i];
      }
    }
    this.midRms = mAccum / 32;
    this.sideRms = sAccum / 32;

    // Live stereo L/R phase correlation (-1 to +1)
    const tL = data?.timeL;
    const tR = data?.timeR;
    if (stats.active && tL && tR && tL.length >= 64 && tR.length >= 64) {
      let dot = 0, eL = 0, eR = 0;
      const len = Math.min(256, tL.length, tR.length);
      for (let i = 0; i < len; i += 2) {
        const l = Number.isFinite(tL[i]) ? tL[i] : 0;
        const r = Number.isFinite(tR[i]) ? tR[i] : 0;
        dot += l * r;
        eL += l * l;
        eR += r * r;
      }
      const denom = Math.sqrt(eL * eR);
      const corr = denom > 1e-6 ? Math.max(-1, Math.min(1, dot / denom)) : 0.85;
      this.stereoCorr += (corr - this.stereoCorr) * (1 - Math.exp(-safeDt * 12));
    } else if (stats.active) {
      const est = Math.max(-1, Math.min(1, (this.midRms - this.sideRms * 0.45) / (this.midRms + this.sideRms + 0.05)));
      this.stereoCorr += (est - this.stereoCorr) * (1 - Math.exp(-safeDt * 8));
    }

    const targetGr = stats.active ? Math.min(1, Math.max(0, (stats.bass * 0.6 + stats.energy * 0.7 - 0.14) * 1.45)) : 0;
    this.compGr += (targetGr - this.compGr) * (1 - Math.exp(-safeDt * (targetGr > this.compGr ? 48 : 18)));
  }

  _evalEqDb(eqGains, eqFreqs, eqQs, hz) {
    if (!eqGains) return 0;
    let db = 0;
    for (let k = 0; k < 5; k++) {
      const g = eqGains[k] || 0;
      if (g !== 0) {
        const f0 = (eqFreqs && eqFreqs[k]) || DEF_EQ_FREQS[k];
        const oct = Math.log2(hz / f0);
        const qMul = eqQs ? Math.max(0.35, Math.min(6, eqQs[k] || 1.1)) * 1.32 : 1.45;
        if (k === 0) db += g / (1 + Math.exp(oct * 2.1));
        else if (k === 4) db += g / (1 + Math.exp(-oct * 2.1));
        else db += g * Math.exp(-(oct * oct) * qMul);
      }
    }
    return Math.max(-14, Math.min(14, db));
  }

  _drawJewelLampAndToggle(ctx, x, y, r, isLight, active = true) {
    ctx.save();
    // Chrome toggle switch (EQ IN / BYPASS)
    const tx = x - r * 3.1;
    ctx.fillStyle = '#0c0f15';
    ctx.beginPath(); ctx.arc(tx, y, r * 0.92, 0, Math.PI * 2); ctx.fill();
    const nut = ctx.createRadialGradient(tx - r * 0.25, y - r * 0.25, 1, tx, y, r * 0.85);
    nut.addColorStop(0, '#f8fafc'); nut.addColorStop(0.6, '#94a3b8'); nut.addColorStop(1, '#334155');
    ctx.fillStyle = nut;
    ctx.beginPath(); ctx.arc(tx, y, r * 0.78, 0, Math.PI * 2); ctx.fill();
    // Bat handle angled up (IN)
    const bat = ctx.createLinearGradient(tx - 4, y - r * 1.5, tx + 4, y);
    bat.addColorStop(0, '#ffffff'); bat.addColorStop(0.5, '#cbd5e1'); bat.addColorStop(1, '#475569');
    ctx.strokeStyle = bat; ctx.lineWidth = Math.max(3.5, r * 0.42); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(tx, y); ctx.lineTo(tx, y - r * 1.25); ctx.stroke();
    ctx.font = `700 8px ${MONO_FONT}`;
    ctx.fillStyle = isLight ? '#1e293b' : '#cbd5e1';
    ctx.textAlign = 'center';
    ctx.fillText('IN', tx, y - r * 1.55);
    ctx.fillText('OUT', tx, y + r * 1.65);

    // Faceted ruby jewel pilot lamp
    ctx.fillStyle = '#1e2430';
    ctx.beginPath(); ctx.arc(x, y, r * 1.15, 0, Math.PI * 2); ctx.fill();
    const bezel = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
    bezel.addColorStop(0, '#e2e8f0'); bezel.addColorStop(0.5, '#64748b'); bezel.addColorStop(1, '#1e293b');
    ctx.strokeStyle = bezel; ctx.lineWidth = 2.2; ctx.stroke();

    const jg = ctx.createRadialGradient(x - r * 0.25, y - r * 0.25, r * 0.08, x, y, r * 0.92);
    if (active) {
      jg.addColorStop(0, '#fff1f2');
      jg.addColorStop(0.32, '#ef4444');
      jg.addColorStop(0.72, '#991b1b');
      jg.addColorStop(1, '#450a0a');
    } else {
      jg.addColorStop(0, '#7f1d1d');
      jg.addColorStop(1, '#260808');
    }
    ctx.fillStyle = jg;
    ctx.beginPath(); ctx.arc(x, y, r * 0.90, 0, Math.PI * 2); ctx.fill();
    // Subtle specular facet highlight
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.beginPath(); ctx.ellipse(x - r * 0.28, y - r * 0.28, r * 0.22, r * 0.14, -0.6, 0, Math.PI * 2); ctx.fill();
    ctx.font = `700 8px ${MONO_FONT}`;
    ctx.fillStyle = isLight ? '#1e293b' : '#cbd5e1';
    ctx.fillText('POWER', x, y + r * 1.65);
    ctx.restore();
  }

  _drawKnob(ctx, cx, cy, r, val, accent = '#ff9f43', label = '', style = 'bakelite', isLight = false) {
    ctx.save();
    const v = Math.min(1, Math.max(0, val));
    const startA = 0.75 * Math.PI;
    const spanA = 1.5 * Math.PI;
    const ang = startA + v * spanA;

    // 1. Calibrated Radial 0–10 Silkscreen Tick Ring (Authentic Studio Hardware Scale)
    const tickR0 = r + 4;
    const tickR1 = r + 10;
    const numR = r + 17;
    const tickCol = isLight ? 'rgba(15, 23, 42, 0.72)' : 'rgba(226, 232, 240, 0.74)';
    ctx.strokeStyle = tickCol;
    ctx.fillStyle = tickCol;
    ctx.font = `700 ${Math.max(7.5, Math.min(9.5, r * 0.24))}px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let t = 0; t <= 10; t++) {
      const a = startA + (t / 10) * spanA;
      const major = t % 2 === 0;
      ctx.lineWidth = major ? 1.6 : 1.0;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * tickR0, cy + Math.sin(a) * tickR0);
      ctx.lineTo(cx + Math.cos(a) * (major ? tickR1 : tickR0 + 4), cy + Math.sin(a) * (major ? tickR1 : tickR0 + 4));
      ctx.stroke();
      if (major && r >= 25) {
        ctx.fillText(String(t), cx + Math.cos(a) * numR, cy + Math.sin(a) * numR);
      }
    }
    ctx.textBaseline = 'alphabetic';

    // Subtle live arc indicator just outside knob skirt
    ctx.beginPath();
    ctx.arc(cx, cy, r + 2.4, startA, ang);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.0;
    ctx.stroke();

    // 2. Soft grounded drop shadow offset downward-right
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.beginPath();
    ctx.arc(cx + r * 0.08, cy + r * 0.14, r * 1.02, 0, Math.PI * 2);
    ctx.fill();

    // 3. Hardware-Authentic Knob Geometry by Style
    if (style === 'bakelite') {
      // Vintage Pultec Davies-1900 scalloped Bakelite skirt + fluted crown
      ctx.fillStyle = '#0c0e13';
      ctx.beginPath();
      const flutes = 12;
      for (let i = 0; i <= flutes * 4; i++) {
        const a = (i / (flutes * 4)) * Math.PI * 2 + ang;
        const rad = r * (0.94 + 0.07 * Math.cos(i * Math.PI * 0.5));
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Glossy Bakelite top dome + brushed aluminum insert cap
      const bg = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.30, r * 0.06, cx, cy, r * 0.80);
      bg.addColorStop(0, '#475569'); bg.addColorStop(0.45, '#171c26'); bg.addColorStop(1, '#05070b');
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2); ctx.fill();

      const cap = ctx.createLinearGradient(cx - r * 0.4, cy - r * 0.4, cx + r * 0.4, cy + r * 0.4);
      cap.addColorStop(0, '#e2e8f0'); cap.addColorStop(0.5, '#94a3b8'); cap.addColorStop(1, '#475569');
      ctx.fillStyle = cap;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.34, 0, Math.PI * 2); ctx.fill();
    } else if (style === 'neve') {
      // Neve 1073 RAF-Blue Tapered Marconi Pointer Knob
      const ng = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.25, r * 0.08, cx, cy, r);
      ng.addColorStop(0, '#7cb2e8'); ng.addColorStop(0.52, '#2d5c8f'); ng.addColorStop(1, '#12263f');
      ctx.fillStyle = ng;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1; ctx.stroke();

      // Tapered raised Marconi ridge pointing along angle
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      ctx.fillStyle = '#3b73ad';
      ctx.beginPath();
      ctx.moveTo(-r * 0.55, -r * 0.22);
      ctx.lineTo(r * 0.94, -r * 0.09);
      ctx.lineTo(r * 0.94, r * 0.09);
      ctx.lineTo(-r * 0.55, r * 0.22);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 1; ctx.stroke();
      // Crisp white engraved Marconi pointer line
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(r * 0.14, 0); ctx.lineTo(r * 0.88, 0); ctx.stroke();
      ctx.restore();
    } else if (style === 'ssl') {
      // SSL 4000 G+ Knurled Silver Skirt + Color-Coded Top Cap
      const sg = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.28, r * 0.08, cx, cy, r);
      sg.addColorStop(0, '#f1f5f9'); sg.addColorStop(0.65, '#64748b'); sg.addColorStop(1, '#1e293b');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      // Colored SSL cap
      ctx.fillStyle = accent;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.68, 0, Math.PI * 2); ctx.fill();
      const sheen = ctx.createLinearGradient(cx, cy - r * 0.68, cx, cy + r * 0.68);
      sheen.addColorStop(0, 'rgba(255,255,255,0.36)'); sheen.addColorStop(1, 'rgba(0,0,0,0.32)');
      ctx.fillStyle = sheen;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.68, 0, Math.PI * 2); ctx.fill();
    } else if (style === 'gold') {
      // Manley / Dangerous CNC Fluted Champagne-Brass Knob
      const gg = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.08, cx, cy, r);
      gg.addColorStop(0, '#fef9c3'); gg.addColorStop(0.45, '#d4af37'); gg.addColorStop(0.85, '#785712'); gg.addColorStop(1, '#3b2806');
      ctx.fillStyle = gg;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.30)'; ctx.lineWidth = 1.1; ctx.stroke();
      // Inner spun-brass chamfer ring
      ctx.strokeStyle = 'rgba(59, 40, 6, 0.45)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2); ctx.stroke();
    } else {
      // Machined Satin Aluminum / Obsidian Rotary Encoder
      const dg = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.28, r * 0.08, cx, cy, r);
      if (style === 'silver') {
        dg.addColorStop(0, '#ffffff'); dg.addColorStop(0.55, '#94a3b8'); dg.addColorStop(1, '#334155');
      } else {
        dg.addColorStop(0, '#525f73'); dg.addColorStop(0.55, '#1e2634'); dg.addColorStop(1, '#07090e');
      }
      ctx.fillStyle = dg;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1; ctx.stroke();
    }

    // 4. High-visibility engraved pointer line (except Neve which drew Marconi ridge)
    if (style !== 'neve') {
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r * 0.38, cy + Math.sin(ang) * r * 0.38);
      ctx.lineTo(cx + Math.cos(ang) * r * 0.90, cy + Math.sin(ang) * r * 0.90);
      ctx.strokeStyle = style === 'gold' ? '#1c1204' : '#ffffff';
      ctx.lineWidth = Math.max(2.6, r * 0.095);
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // 5. Crisp Silkscreen Control Label beneath knob
    if (label) {
      ctx.font = `700 ${Math.max(9, Math.min(11, r * 0.30))}px ${MONO_FONT}`;
      ctx.fillStyle = isLight ? '#0f172a' : '#e2e8f0';
      ctx.textAlign = 'center';
      ctx.fillText(label, cx, cy + r + 26);
    }
    ctx.restore();
  }

  _drawTube(ctx, cx, cy, r, glowCol = '#fb923c', energy = 0.5) {
    ctx.save();
    ctx.fillStyle = '#07090e';
    ctx.beginPath(); ctx.arc(cx, cy, r + 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.24)'; ctx.lineWidth = 1.4; ctx.stroke();

    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, r);
    g.addColorStop(0, `rgba(255,238,196,${(0.45 + energy * 0.55).toFixed(3)})`);
    g.addColorStop(0.45, glowCol);
    g.addColorStop(1, 'rgba(6,4,2,0.94)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();

    // Dual 12AX7 anode plates & warm filament core
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillRect(cx - r * 0.14, cy - r * 0.36, r * 0.28, r * 0.72);
    ctx.strokeStyle = 'rgba(255,200,120,0.45)'; ctx.lineWidth = 1;
    ctx.strokeRect(cx - r * 0.42, cy - r * 0.44, r * 0.84, r * 0.88);
    ctx.restore();
  }

  _drawAnalogVU(ctx, x, y, w, h, val, accent, label, warm = true) {
    ctx.save();
    // Recessed bakelite VU meter frame
    ctx.fillStyle = '#0b0e14';
    ctx.beginPath(); ctx.roundRect(x - 3, y - 3, w + 6, h + 6, 7); ctx.fill();

    // Warm parchment or cool studio meter backing
    ctx.fillStyle = warm ? '#efe3c6' : '#d8e9f5';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 5); ctx.fill();
    ctx.clip();

    const fiber = getSurfacePattern(ctx, 'paper-fiber');
    if (fiber) {
      ctx.save();
      ctx.globalAlpha = 0.26;
      ctx.fillStyle = fiber;
      ctx.fillRect(x, y, w, h);
      ctx.restore();
    }

    // Incandescent dual festoon top-edge lamps
    const mk = `${x | 0}:${y | 0}:${w | 0}:${h | 0}:${warm ? 1 : 0}`;
    let mPair = this._miniVuCache.get(mk);
    if (!mPair) {
      if (this._miniVuCache.size > 48) this._miniVuCache.clear();
      const gTop = ctx.createLinearGradient(x, y, x, y + h);
      gTop.addColorStop(0, warm ? 'rgba(255, 198, 92, 0.32)' : 'rgba(110, 200, 255, 0.24)');
      gTop.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
      gTop.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
      const gVig = ctx.createRadialGradient(x + w * 0.5, y + h * 0.45, Math.min(w, h) * 0.2, x + w * 0.5, y + h * 0.5, Math.max(w, h) * 0.72);
      gVig.addColorStop(0, 'rgba(255, 245, 220, 0.14)');
      gVig.addColorStop(1, 'rgba(18, 12, 4, 0.34)');
      mPair = [gTop, gVig];
      this._miniVuCache.set(mk, mPair);
    }
    ctx.fillStyle = mPair[0]; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = mPair[1]; ctx.fillRect(x, y, w, h);

    // Calibrated -20 .. 0 .. +3 dB Arc Scale
    const cx = x + w * 0.5;
    const cy = y + h * 1.06;
    const r = Math.min(w * 0.48, h * 0.86);
    const a0 = -Math.PI * 0.78;
    const aZero = -Math.PI * 0.34;
    const aMax = -Math.PI * 0.22;

    ctx.strokeStyle = '#1e1b16';
    ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.arc(cx, cy, r, a0, aZero); ctx.stroke();

    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 4.2;
    ctx.beginPath(); ctx.arc(cx, cy, r, aZero, aMax); ctx.stroke();

    // Scale tick marks and numeric dB markings
    const marks = [
      { t: 0.00, txt: '-20' },
      { t: 0.24, txt: '-10' },
      { t: 0.44, txt: '-5' },
      { t: 0.62, txt: '-3' },
      { t: 0.78, txt: '0' },
      { t: 1.00, txt: '+3' },
    ];
    ctx.font = `700 ${Math.max(8, Math.min(10.5, w * 0.055))}px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    for (const m of marks) {
      const a = a0 + m.t * (aMax - a0);
      const isRed = m.t >= 0.78;
      ctx.strokeStyle = isRed ? '#dc2626' : '#1e1b16';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - 5), cy + Math.sin(a) * (r - 5));
      ctx.lineTo(cx + Math.cos(a) * (r + 5), cy + Math.sin(a) * (r + 5));
      ctx.stroke();
      ctx.fillStyle = isRed ? '#b91c1c' : '#1e1b16';
      ctx.fillText(m.txt, cx + Math.cos(a) * (r - 15), cy + Math.sin(a) * (r - 15) + 3);
    }

    // Engraved "VU" insignia & label
    ctx.font = `800 ${Math.max(12, Math.min(18, h * 0.14))}px Georgia, serif`;
    ctx.fillStyle = 'rgba(30, 27, 22, 0.75)';
    ctx.fillText('VU', cx, y + h * 0.62);
    ctx.font = `700 8.5px ${MONO_FONT}`;
    ctx.fillStyle = 'rgba(30, 27, 22, 0.65)';
    ctx.fillText(label, cx, y + h - 10);

    // Weighted needle with soft shadow
    const na = a0 + Math.min(1, Math.max(0, val)) * (aMax - a0);
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(cx + 3, cy + 2);
    ctx.lineTo(cx + 3 + Math.cos(na) * (r + 5), cy + 2 + Math.sin(na) * (r + 5));
    ctx.stroke();

    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(na) * (r + 5), cy + Math.sin(na) * (r + 5));
    ctx.stroke();

    // Brass pivot dome
    ctx.fillStyle = '#1e2430';
    ctx.beginPath(); ctx.arc(cx, cy - 2, 11, Math.PI, 0); ctx.fill();

    drawOpticalGlassOverlay(ctx, x, y, w, h, 5, 0.10);
    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,0.24)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 5); ctx.stroke();
  }

  _drawGlassSpectrumAndCurve(ctx, wx, wy, ww, wh, accent, mode, eqGains, eqFreqs, eqQs, curveOverride = null) {
    ctx.fillStyle = '#05080d';
    ctx.beginPath(); ctx.roundRect(wx, wy, ww, wh, 6); ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 6; i++) {
      const gy = wy + (wh / 6) * i;
      ctx.beginPath(); ctx.moveTo(wx, gy); ctx.lineTo(wx + ww, gy); ctx.stroke();
    }
    for (let i = 1; i < 10; i++) {
      const gx = wx + (ww / 10) * i;
      ctx.beginPath(); ctx.moveTo(gx, wy); ctx.lineTo(gx, wy + wh); ctx.stroke();
    }

    const bw = ww / 32;
    for (let i = 0; i < 32; i++) {
      const bh = this.bands[i] * (wh - 22);
      const bx = wx + i * bw + 2;
      ctx.fillStyle = accent + '5a';
      ctx.fillRect(bx, wy + wh - bh - 6, Math.max(2, bw - 4), bh);
      if (this.peaks[i] > 0.015) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(bx, wy + wh - this.peaks[i] * (wh - 22) - 8, Math.max(2, bw - 4), 2.4);
      }
    }

    if (this.showEqLine !== false) {
      ctx.beginPath();
      const zeroY = wy + wh * 0.5;
      for (let i = 0; i <= 72; i++) {
        const t = i / 72;
        const hz = 24 * Math.pow(20000 / 24, t);
        let eqDb = this._evalEqDb(eqGains, eqFreqs, eqQs, hz);
        if (curveOverride) eqDb += curveOverride(hz, t);
        const yVal = Math.max(wy + 6, Math.min(wy + wh - 6, zeroY - (eqDb / 16) * (wh * 0.42)));
        if (i === 0) ctx.moveTo(wx + t * ww, yVal);
        else ctx.lineTo(wx + t * ww, yVal);
      }
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }
  }

  _drawKnobStatic(ctx, cx, cy, r, accent = '#ff9f43', label = '', style = 'bakelite', isLight = false) {
    ctx.save();
    const startA = 0.75 * Math.PI;
    const spanA = 1.5 * Math.PI;
    const tickR0 = r + 4;
    const tickR1 = r + 10;
    const numR = r + 17;
    const tickCol = isLight ? 'rgba(15, 23, 42, 0.72)' : 'rgba(226, 232, 240, 0.74)';
    ctx.strokeStyle = tickCol;
    ctx.fillStyle = tickCol;
    ctx.font = `700 ${Math.max(7.5, Math.min(9.5, r * 0.24))}px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let t = 0; t <= 10; t++) {
      const a = startA + (t / 10) * spanA;
      const major = t % 2 === 0;
      ctx.lineWidth = major ? 1.6 : 1.0;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * tickR0, cy + Math.sin(a) * tickR0);
      ctx.lineTo(cx + Math.cos(a) * (major ? tickR1 : tickR0 + 4), cy + Math.sin(a) * (major ? tickR1 : tickR0 + 4));
      ctx.stroke();
      if (major && r >= 25) {
        ctx.fillText(String(t), cx + Math.cos(a) * numR, cy + Math.sin(a) * numR);
      }
    }
    ctx.textBaseline = 'alphabetic';

    // Grounded drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.beginPath();
    ctx.arc(cx + r * 0.08, cy + r * 0.14, r * 1.02, 0, Math.PI * 2);
    ctx.fill();

    if (style === 'bakelite') {
      ctx.fillStyle = '#0c0e13';
      ctx.beginPath();
      const flutes = 12;
      for (let i = 0; i <= flutes * 4; i++) {
        const a = (i / (flutes * 4)) * Math.PI * 2;
        const rad = r * (0.94 + 0.07 * Math.cos(i * Math.PI * 0.5));
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1;
      ctx.stroke();

      const bg = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.30, r * 0.06, cx, cy, r * 0.80);
      bg.addColorStop(0, '#475569'); bg.addColorStop(0.45, '#171c26'); bg.addColorStop(1, '#05070b');
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2); ctx.fill();

      const cap = ctx.createLinearGradient(cx - r * 0.4, cy - r * 0.4, cx + r * 0.4, cy + r * 0.4);
      cap.addColorStop(0, '#e2e8f0'); cap.addColorStop(0.5, '#94a3b8'); cap.addColorStop(1, '#475569');
      ctx.fillStyle = cap;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.34, 0, Math.PI * 2); ctx.fill();
    } else if (style === 'neve') {
      const ng = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.25, r * 0.08, cx, cy, r);
      ng.addColorStop(0, '#7cb2e8'); ng.addColorStop(0.52, '#2d5c8f'); ng.addColorStop(1, '#12263f');
      ctx.fillStyle = ng;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1; ctx.stroke();
    } else if (style === 'ssl') {
      const sg = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.28, r * 0.08, cx, cy, r);
      sg.addColorStop(0, '#f1f5f9'); sg.addColorStop(0.65, '#64748b'); sg.addColorStop(1, '#1e293b');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = accent;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.68, 0, Math.PI * 2); ctx.fill();
      const sheen = ctx.createLinearGradient(cx, cy - r * 0.68, cx, cy + r * 0.68);
      sheen.addColorStop(0, 'rgba(255,255,255,0.36)'); sheen.addColorStop(1, 'rgba(0,0,0,0.32)');
      ctx.fillStyle = sheen;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.68, 0, Math.PI * 2); ctx.fill();
    } else if (style === 'gold') {
      const gg = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.08, cx, cy, r);
      gg.addColorStop(0, '#fef9c3'); gg.addColorStop(0.45, '#d4af37'); gg.addColorStop(0.85, '#785712'); gg.addColorStop(1, '#3b2806');
      ctx.fillStyle = gg;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.30)'; ctx.lineWidth = 1.1; ctx.stroke();
      ctx.strokeStyle = 'rgba(59, 40, 6, 0.45)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2); ctx.stroke();
    }

    if (label) {
      ctx.font = `700 ${Math.max(9, Math.min(11, r * 0.30))}px ${MONO_FONT}`;
      ctx.fillStyle = isLight ? '#0f172a' : '#e2e8f0';
      ctx.textAlign = 'center';
      ctx.fillText(label, cx, cy + r + 26);
    }
    ctx.restore();
  }

  _getTubeSprite(r, glowCol, dpr) {
    const key = `${r | 0}:${glowCol}:${Math.round(dpr * 100)}`;
    let sp = this._tubeSprites.get(key);
    if (sp) return sp;
    const size = Math.ceil((r + 2) * 2);
    const canvas = createOffscreenSprite(Math.max(1, Math.round(size * dpr)), Math.max(1, Math.round(size * dpr)));
    if (!canvas) return null;
    const sctx = canvas.getContext('2d');
    if (!sctx) return null;
    if (typeof sctx.setTransform === 'function') sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const half = size * 0.5;
    const rg = sctx.createRadialGradient(half, half, 2, half, half, r);
    rg.addColorStop(0, 'rgba(255,238,196,0.95)');
    rg.addColorStop(0.45, glowCol);
    rg.addColorStop(1, 'rgba(6,4,2,0.94)');
    sctx.fillStyle = rg;
    sctx.beginPath(); sctx.arc(half, half, r, 0, Math.PI * 2); sctx.fill();
    sp = { canvas, size, half };
    if (this._tubeSprites.size > 32) this._tubeSprites.clear();
    this._tubeSprites.set(key, sp);
    return sp;
  }

  _drawKnobDynamic(ctx, cx, cy, r, val, accent = '#ff9f43', style = 'bakelite') {
    const v = Math.min(1, Math.max(0, val));
    const startA = 0.75 * Math.PI;
    const ang = startA + v * 1.5 * Math.PI;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 2.4, startA, ang);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.0;
    ctx.stroke();

    if (style === 'neve') {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const rx0 = -r * 0.55, ry0 = r * 0.22;
      const rx1 = r * 0.94, ry1 = r * 0.09;
      ctx.fillStyle = '#3b73ad';
      ctx.beginPath();
      ctx.moveTo(cx + rx0 * ca + ry0 * sa, cy + rx0 * sa - ry0 * ca);
      ctx.lineTo(cx + rx1 * ca + ry1 * sa, cy + rx1 * sa - ry1 * ca);
      ctx.lineTo(cx + rx1 * ca - ry1 * sa, cy + rx1 * sa + ry1 * ca);
      ctx.lineTo(cx + rx0 * ca - ry0 * sa, cy + rx0 * sa + ry0 * ca);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.8; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx + r * 0.14 * ca, cy + r * 0.14 * sa);
      ctx.lineTo(cx + r * 0.88 * ca, cy + r * 0.88 * sa);
      ctx.stroke();
      ctx.lineCap = 'butt';
    } else {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      ctx.beginPath();
      ctx.moveTo(cx + ca * r * 0.38, cy + sa * r * 0.38);
      ctx.lineTo(cx + ca * r * 0.90, cy + sa * r * 0.90);
      ctx.strokeStyle = style === 'gold' ? '#1c1204' : '#ffffff';
      ctx.lineWidth = Math.max(2.6, r * 0.095);
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.lineCap = 'butt';
    }
  }

  _drawKnobRowDynamic(ctx, wx, span, count, knobY, kr, vals, accent, style, colors = null) {
    const startA = 0.75 * Math.PI;
    const spanA = 1.5 * Math.PI;
    const step = span / count;
    const arcR = kr + 2.4;
    if (colors) {
      ctx.lineWidth = 2.0;
      for (let i = 0; i < count; i++) {
        const cx = wx + step * (i + 0.5);
        const v = Math.min(1, Math.max(0, vals[i]));
        ctx.strokeStyle = colors[i];
        ctx.beginPath();
        ctx.arc(cx, knobY, arcR, startA, startA + v * spanA);
        ctx.stroke();
      }
    } else {
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      const sx0 = Math.cos(startA) * arcR;
      const sy0 = Math.sin(startA) * arcR;
      for (let i = 0; i < count; i++) {
        const cx = wx + step * (i + 0.5);
        const v = Math.min(1, Math.max(0, vals[i]));
        ctx.moveTo(cx + sx0, knobY + sy0);
        ctx.arc(cx, knobY, arcR, startA, startA + v * spanA);
      }
      ctx.stroke();
    }

    if (style === 'neve') {
      const rx0 = -kr * 0.55, ry0 = kr * 0.22;
      const rx1 = kr * 0.94, ry1 = kr * 0.09;
      ctx.fillStyle = '#3b73ad';
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const cx = wx + step * (i + 0.5);
        const v = Math.min(1, Math.max(0, vals[i]));
        const ang = startA + v * spanA;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        ctx.moveTo(cx + rx0 * ca + ry0 * sa, knobY + rx0 * sa - ry0 * ca);
        ctx.lineTo(cx + rx1 * ca + ry1 * sa, knobY + rx1 * sa - ry1 * ca);
        ctx.lineTo(cx + rx1 * ca - ry1 * sa, knobY + rx1 * sa + ry1 * ca);
        ctx.lineTo(cx + rx0 * ca - ry0 * sa, knobY + rx0 * sa + ry0 * ca);
        ctx.closePath();
      }
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const cx = wx + step * (i + 0.5);
        const v = Math.min(1, Math.max(0, vals[i]));
        const ang = startA + v * spanA;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        ctx.moveTo(cx + kr * 0.14 * ca, knobY + kr * 0.14 * sa);
        ctx.lineTo(cx + kr * 0.88 * ca, knobY + kr * 0.88 * sa);
      }
      ctx.stroke();
      ctx.lineCap = 'butt';
    } else {
      ctx.strokeStyle = style === 'gold' ? '#1c1204' : '#ffffff';
      ctx.lineWidth = Math.max(2.6, kr * 0.095);
      ctx.lineCap = 'round';
      ctx.beginPath();
      const rIn = kr * 0.38, rOut = kr * 0.90;
      for (let i = 0; i < count; i++) {
        const cx = wx + step * (i + 0.5);
        const v = Math.min(1, Math.max(0, vals[i]));
        const ang = startA + v * spanA;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        ctx.moveTo(cx + ca * rIn, knobY + sa * rIn);
        ctx.lineTo(cx + ca * rOut, knobY + sa * rOut);
      }
      ctx.stroke();
      ctx.lineCap = 'butt';
    }
  }

  _drawTubeStatic(ctx, cx, cy, r) {
    ctx.fillStyle = '#07090e';
    ctx.beginPath(); ctx.arc(cx, cy, r + 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.24)'; ctx.lineWidth = 1.4; ctx.stroke();
  }

  _drawTubeDynamic(ctx, cx, cy, r, glowCol = '#fb923c', energy = 0.5, dpr = 1) {
    const sp = this._getTubeSprite(r, glowCol, dpr);
    ctx.globalAlpha = 0.55 + Math.min(1, Math.max(0, energy)) * 0.45;
    if (sp) {
      ctx.drawImage(sp.canvas, cx - sp.half, cy - sp.half, sp.size, sp.size);
    } else {
      const g = this._getDynGrad(ctx, `tb:${cx | 0}:${cy | 0}:${r | 0}:${glowCol}`, () => {
        const rg = ctx.createRadialGradient(cx, cy, 2, cx, cy, r);
        rg.addColorStop(0, 'rgba(255,238,196,0.95)');
        rg.addColorStop(0.45, glowCol);
        rg.addColorStop(1, 'rgba(6,4,2,0.94)');
        return rg;
      });
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillRect(cx - r * 0.14, cy - r * 0.36, r * 0.28, r * 0.72);
    ctx.strokeStyle = 'rgba(255,200,120,0.45)'; ctx.lineWidth = 1;
    ctx.strokeRect(cx - r * 0.42, cy - r * 0.44, r * 0.84, r * 0.88);
    ctx.globalAlpha = 1;
  }

  _drawAnalogVUStatic(ctx, x, y, w, h, label, warm = true) {
    ctx.save();
    ctx.fillStyle = '#0b0e14';
    ctx.beginPath(); ctx.roundRect(x - 3, y - 3, w + 6, h + 6, 7); ctx.fill();

    ctx.fillStyle = warm ? '#efe3c6' : '#d8e9f5';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 5); ctx.fill();
    ctx.clip();

    const fiber = getSurfacePattern(ctx, 'paper-fiber');
    if (fiber) {
      ctx.save();
      ctx.globalAlpha = 0.26;
      ctx.fillStyle = fiber;
      ctx.fillRect(x, y, w, h);
      ctx.restore();
    }

    const gTop = ctx.createLinearGradient(x, y, x, y + h);
    gTop.addColorStop(0, warm ? 'rgba(255, 198, 92, 0.32)' : 'rgba(110, 200, 255, 0.24)');
    gTop.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
    gTop.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
    const gVig = ctx.createRadialGradient(x + w * 0.5, y + h * 0.45, Math.min(w, h) * 0.2, x + w * 0.5, y + h * 0.5, Math.max(w, h) * 0.72);
    gVig.addColorStop(0, 'rgba(255, 245, 220, 0.14)');
    gVig.addColorStop(1, 'rgba(18, 12, 4, 0.34)');
    ctx.fillStyle = gTop; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = gVig; ctx.fillRect(x, y, w, h);

    const cx = x + w * 0.5;
    const cy = y + h * 1.06;
    const r = Math.min(w * 0.48, h * 0.86);
    const a0 = -Math.PI * 0.78;
    const aZero = -Math.PI * 0.34;
    const aMax = -Math.PI * 0.22;

    ctx.strokeStyle = '#1e1b16';
    ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.arc(cx, cy, r, a0, aZero); ctx.stroke();
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 4.2;
    ctx.beginPath(); ctx.arc(cx, cy, r, aZero, aMax); ctx.stroke();

    const marks = [
      { t: 0.00, txt: '-20' }, { t: 0.24, txt: '-10' }, { t: 0.44, txt: '-5' },
      { t: 0.62, txt: '-3' }, { t: 0.78, txt: '0' }, { t: 1.00, txt: '+3' },
    ];
    ctx.font = `700 ${Math.max(8, Math.min(10.5, w * 0.055))}px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    for (const m of marks) {
      const a = a0 + m.t * (aMax - a0);
      const isRed = m.t >= 0.78;
      ctx.strokeStyle = isRed ? '#dc2626' : '#1e1b16';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - 5), cy + Math.sin(a) * (r - 5));
      ctx.lineTo(cx + Math.cos(a) * (r + 5), cy + Math.sin(a) * (r + 5));
      ctx.stroke();
      ctx.fillStyle = isRed ? '#b91c1c' : '#1e1b16';
      ctx.fillText(m.txt, cx + Math.cos(a) * (r - 15), cy + Math.sin(a) * (r - 15) + 3);
    }

    ctx.font = `800 ${Math.max(12, Math.min(18, h * 0.14))}px Georgia, serif`;
    ctx.fillStyle = 'rgba(30, 27, 22, 0.75)';
    ctx.fillText('VU', cx, y + h * 0.62);
    ctx.font = `700 8.5px ${MONO_FONT}`;
    ctx.fillStyle = 'rgba(30, 27, 22, 0.65)';
    ctx.fillText(label, cx, y + h - 10);
    drawOpticalGlassOverlay(ctx, x, y, w, h, 5, 0.10);
    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,0.24)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 5); ctx.stroke();
  }

  _drawAnalogVUDynamic(ctx, x, y, w, h, val) {
    // Analytically clip the needle ray and pivot dome to the bottom edge (y + h)
    // to avoid per-frame roundRect clip masks and save/restore overhead.
    const bottomY = y + h;
    const cx = x + w * 0.5;
    const cy = y + h * 1.06;
    const r = Math.min(w * 0.48, h * 0.86);
    const a0 = -Math.PI * 0.78;
    const aMax = -Math.PI * 0.22;
    const na = a0 + Math.min(1, Math.max(0, val)) * (aMax - a0);
    const ca = Math.cos(na), sa = Math.sin(na);
    const tipR = r + 5;
    const t0 = (bottomY - cy) / sa;
    const t0s = (bottomY - (cy + 2)) / sa;

    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(cx + 3 + ca * t0s, bottomY);
    ctx.lineTo(cx + 3 + ca * tipR, cy + 2 + sa * tipR);
    ctx.stroke();

    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx + ca * t0, bottomY);
    ctx.lineTo(cx + ca * tipR, cy + sa * tipR);
    ctx.stroke();

    const domeCy = cy - 2;
    const domeR = 11;
    const dy = domeCy - bottomY;
    ctx.fillStyle = '#1e2430';
    ctx.beginPath();
    if (dy > 0 && dy < domeR) {
      const half = Math.acos(dy / domeR);
      ctx.arc(cx, domeCy, domeR, -Math.PI * 0.5 - half, -Math.PI * 0.5 + half);
      ctx.closePath();
      ctx.fill();
    } else if (dy <= 0) {
      ctx.arc(cx, bottomY, domeR, Math.PI, 0);
      ctx.fill();
    }
  }

  _drawGlassSpectrumStatic(ctx, wx, wy, ww, wh) {
    ctx.fillStyle = '#05080d';
    ctx.beginPath(); ctx.roundRect(wx, wy, ww, wh, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < 6; i++) {
      const gy = wy + (wh / 6) * i;
      ctx.moveTo(wx, gy); ctx.lineTo(wx + ww, gy);
    }
    for (let i = 1; i < 10; i++) {
      const gx = wx + (ww / 10) * i;
      ctx.moveTo(gx, wy); ctx.lineTo(gx, wy + wh);
    }
    ctx.stroke();
    drawOpticalGlassOverlay(ctx, wx, wy, ww, wh, 6, 0.08);
  }

  _getCachedEqCurve(eqGains, eqFreqs, eqQs) {
    if (!eqGains) return null;
    const key = `${eqGains[0] || 0},${eqGains[1] || 0},${eqGains[2] || 0},${eqGains[3] || 0},${eqGains[4] || 0}|${eqFreqs ? eqFreqs.join(',') : ''}|${eqQs ? eqQs.join(',') : ''}`;
    if (key !== this._eqCurveKey) {
      this._eqCurveKey = key;
      for (let i = 0; i <= MEQ_EQ_STEPS; i++) {
        this._eqCurveVals[i] = this._evalEqDb(eqGains, eqFreqs, eqQs, MEQ_EQ_HZ[i]);
      }
    }
    return this._eqCurveVals;
  }

  _drawGlassSpectrumDynamic(ctx, wx, wy, ww, wh, accent, eqGains, eqFreqs, eqQs, overrideWeights = null, overrideScale = 0, barFill = null) {
    const bw = ww / 32;
    const barW = Math.max(2, bw - 4);
    const maxH = wh - 22;
    const baseBottom = wy + wh - 6;
    ctx.fillStyle = barFill || (accent + '5a');
    let bx = wx + 2;
    for (let i = 0; i < 32; i++) {
      const bh = this.bands[i] * maxH;
      if (bh > 0.5) ctx.fillRect(bx, baseBottom - bh, barW, bh);
      bx += bw;
    }
    ctx.fillStyle = '#ffffff';
    bx = wx + 2;
    for (let i = 0; i < 32; i++) {
      if (this.peaks[i] > 0.015) {
        ctx.fillRect(bx, wy + wh - this.peaks[i] * maxH - 8, barW, 2.4);
      }
      bx += bw;
    }
    if (this.showEqLine !== false) {
      const baseEq = this._getCachedEqCurve(eqGains, eqFreqs, eqQs);
      const zeroY = wy + wh * 0.5;
      const yMin = wy + 6;
      const yMax = wy + wh - 6;
      const dbScale = (wh * 0.42) / 16;
      ctx.beginPath();
      for (let i = 0; i <= MEQ_EQ_STEPS; i++) {
        let eqDb = baseEq ? baseEq[i] : 0;
        if (overrideWeights) eqDb += overrideWeights[i] * overrideScale;
        const yVal = Math.max(yMin, Math.min(yMax, zeroY - eqDb * dbScale));
        const px = wx + MEQ_EQ_T[i] * ww;
        if (i === 0) ctx.moveTo(px, yVal);
        else ctx.lineTo(px, yVal);
      }
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }
  }

  _renderCachedRackDeck(ctx, w, h, mode, cfg, eqGains, eqFreqs, eqQs, dt) {
    this._plateIds.add(mode);
    const ambOn = !!ambientBackdrop.enabled;
    if (ambOn) {
      ambientBackdrop.render(ctx, w, h, this.energy, dt);
    } else if (typeof ambientBackdrop._advanceState === 'function') {
      ambientBackdrop._advanceState(this.energy, dt);
    }
    const dpr = resolveCanvasDpr(ctx);
    const variantKey = ambientVariantKey(ambientBackdrop);
    const isLight = cfg.finish === 'silver' || cfg.finish === 'champagne';

    const drawStaticPlate = (pctx) => {
      if (!ambOn) {
        ambientBackdrop.render(pctx, w, h, this.energy, 0);
      }
      const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 2.35, maxHeightRatio: 0.80 });
      drawChassisShadow(pctx, rx, ry, rw, rh, 10);
      drawMachinedChassis(pctx, rx, ry, rw, rh, { finish: cfg.finish, screws: true, radius: 10 });
      drawHardwareEmblem(pctx, cfg.brand, rx + 28, ry + 34, 16, {
        finish: cfg.finish === 'champagne' ? 'gold' : isLight ? 'obsidian' : 'chrome',
      });
      pctx.font = `700 9.5px ${MONO_FONT}`;
      pctx.fillStyle = isLight ? '#1e293b' : 'rgba(226,232,240,0.82)';
      pctx.textAlign = 'right';
      pctx.fillText(cfg.sub, rx + rw - 28, ry + 33);

      const wx = rx + 28;
      const wy = ry + 50;
      const ww = rw - 56;
      const wh = rh * 0.45;
      const lowY = wy + wh + 18;
      const lowH = rh - (lowY - ry) - 14;
      const knobY = lowY + lowH * 0.44;
      pctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.16)' : 'rgba(255, 255, 255, 0.10)';
      pctx.lineWidth = 1;
      pctx.beginPath(); pctx.moveTo(wx, wy + wh + 9); pctx.lineTo(wx + ww, wy + wh + 9); pctx.stroke();

      const calcKr = (count, reserveRight = 0) => {
        const availW = ww - reserveRight;
        return Math.min(44, Math.max(24, Math.min(lowH * 0.31, (availW / count) * 0.29)));
      };

      if (mode === 'meq-pultec') {
        const scopeW = ww * 0.70;
        this._drawGlassSpectrumStatic(pctx, wx, wy, scopeW, wh);
        this._drawTubeStatic(pctx, wx + scopeW - 38, wy + 30, 18);
        this._drawTubeStatic(pctx, wx + scopeW - 80, wy + 30, 18);
        this._drawAnalogVUStatic(pctx, wx + scopeW + 16, wy, ww - scopeW - 16, wh, 'TUBE OUT dB', true);
        const labs = ['LOW BOOST', 'LOW ATTEN', 'CPS SEL', 'BANDWIDTH', 'HI BOOST', 'HI ATTEN', 'OUT LEVEL'];
        const jewelReserve = Math.min(118, ww * 0.13);
        const kr = calcKr(7, jewelReserve);
        const kSpan = ww - jewelReserve;
        for (let i = 0; i < 7; i++) {
          this._drawKnobStatic(pctx, wx + (kSpan / 7) * (i + 0.5), knobY, kr, cfg.accent, labs[i], 'bakelite', false);
        }
        this._drawJewelLampAndToggle(pctx, wx + ww - 22, knobY, Math.min(14, lowH * 0.095), false, true);
        return { wx, wy, ww, wh, knobY, scopeW, kr, kSpan };
      }
      if (mode === 'meq-ssl4k') {
        const scopeW = ww * 0.70;
        this._drawGlassSpectrumStatic(pctx, wx, wy, scopeW, wh);
        this._drawAnalogVUStatic(pctx, wx + scopeW + 16, wy, ww - scopeW - 16, wh, 'G-BUS COMP GR', true);
        const sslCols = ['#22c55e', '#22c55e', '#38bdf8', '#38bdf8', '#ef4444', '#ef4444', '#a855f7', '#f59e0b'];
        const labs = ['LF GAIN', 'LF FREQ', 'LMF GAIN', 'LMF Q', 'HMF GAIN', 'HMF FREQ', 'HF GAIN', 'BUS COMP'];
        const kr = calcKr(8);
        for (let i = 0; i < 8; i++) {
          this._drawKnobStatic(pctx, wx + (ww / 8) * (i + 0.5), knobY, kr, sslCols[i], labs[i], 'ssl', true);
        }
        return { wx, wy, ww, wh, knobY, scopeW, kr, sslCols };
      }
      if (mode === 'meq-neve1073') {
        const scopeW = ww * 0.75;
        this._drawGlassSpectrumStatic(pctx, wx, wy, scopeW, wh);
        const gx = wx + scopeW + 16, gw = ww - scopeW - 16;
        pctx.fillStyle = '#070b12'; pctx.beginPath(); pctx.roundRect(gx, wy, gw, wh, 6); pctx.fill();
        pctx.strokeStyle = 'rgba(255,255,255,0.16)'; pctx.stroke();
        pctx.font = `700 8.5px ${MONO_FONT}`; pctx.fillStyle = '#fca5a5'; pctx.textAlign = 'center';
        pctx.fillText('MARINAIR IRON SAT', gx + gw * 0.5, wy + 18);
        const segStep = (wh - 42) / 12;
        pctx.fillStyle = 'rgba(255,255,255,0.08)';
        for (let s = 0; s < 12; s++) {
          pctx.fillRect(gx + 18, wy + wh - 16 - (s + 1) * segStep, gw - 36, Math.max(3, segStep - 3));
        }
        const labs = ['INPUT dB', 'LOW SHELF', 'LOW FREQ', 'MID GAIN', 'MID FREQ', 'HI 12K', 'HPF HZ'];
        const kr = calcKr(7);
        for (let i = 0; i < 7; i++) {
          this._drawKnobStatic(pctx, wx + (ww / 7) * (i + 0.5), knobY, kr, '#ef4444', labs[i], 'neve', false);
        }
        return { wx, wy, ww, wh, knobY, scopeW, kr, gx, gw, segStep };
      }
      if (mode === 'meq-api5500') {
        const scopeW = ww * 0.66;
        this._drawGlassSpectrumStatic(pctx, wx, wy, scopeW, wh);
        const vuW = (ww - scopeW - 24) * 0.5;
        this._drawAnalogVUStatic(pctx, wx + scopeW + 14, wy, vuW, wh, 'CH-L', false);
        this._drawAnalogVUStatic(pctx, wx + scopeW + 24 + vuW, wy, vuW, wh, 'CH-R', false);
        const labs = ['LF dB', 'LMF dB', 'HMF dB', 'HF dB', 'RANGE 2x', '2520 OUT'];
        const kr = calcKr(6);
        for (let i = 0; i < 6; i++) {
          this._drawKnobStatic(pctx, wx + (ww / 6) * (i + 0.5), knobY, kr, '#f59e0b', labs[i], 'bakelite', false);
        }
        return { wx, wy, ww, wh, knobY, scopeW, kr, vuW };
      }
      // meq-manley
      const scopeW = ww * 0.72;
      this._drawGlassSpectrumStatic(pctx, wx, wy, scopeW, wh);
      for (let t = 0; t < 4; t++) {
        this._drawTubeStatic(pctx, wx + scopeW - 34 - t * 42, wy + 28, 15);
      }
      this._drawAnalogVUStatic(pctx, wx + scopeW + 16, wy, ww - scopeW - 16, wh, 'PASSIVE VU', true);
      const labs = ['L-LV', 'L-BOOST', 'L-MID', 'M-BOOST', 'H-MID', 'H-AIR', 'TRIM L', 'TRIM R'];
      const kr = calcKr(8);
      for (let i = 0; i < 8; i++) {
        this._drawKnobStatic(pctx, wx + (ww / 8) * (i + 0.5), knobY, kr, '#d97706', labs[i], 'gold', true);
      }
      return { wx, wy, ww, wh, knobY, scopeW, kr };
    };

    const entry = deckPlateCache.getOrRender({ presetId: mode, w, h, dpr, variantKey }, drawStaticPlate);
    let L;
    if (entry) {
      deckPlateCache.blit(ctx, entry, { clear: !ambOn });
      L = entry.meta;
    } else {
      L = drawStaticPlate(ctx);
    }

    // Stage 2: Dynamic spectrum bars, cached EQ curve, tube sprites, analytical-clip VU needles & batched knob pointers
    const { wx, wy, ww, wh, knobY, scopeW, kr } = L;
    if (mode === 'meq-pultec') {
      this._drawGlassSpectrumDynamic(ctx, wx, wy, scopeW, wh, cfg.accent, eqGains, eqFreqs, eqQs,
        MEQ_PULTEC_W, this.bass, MEQ_BAR_FILL[mode]);
      this._drawTubeDynamic(ctx, wx + scopeW - 38, wy + 30, 18, '#ff7b1c', this.energy, dpr);
      this._drawTubeDynamic(ctx, wx + scopeW - 80, wy + 30, 18, '#ff9f43', this.bass, dpr);
      this._drawAnalogVUDynamic(ctx, wx + scopeW + 16, wy, ww - scopeW - 16, wh, Math.min(1, this.energy * 1.45));
      const vals = [0.52 + this.bass * 0.4, 0.35 + this.bass * 0.25, 0.42, 0.55, 0.5 + this.high * 0.4, 0.3, 0.72];
      this._drawKnobRowDynamic(ctx, wx, L.kSpan, 7, knobY, kr, vals, cfg.accent, 'bakelite');
    } else if (mode === 'meq-ssl4k') {
      this._drawGlassSpectrumDynamic(ctx, wx, wy, scopeW, wh, cfg.accent, eqGains, eqFreqs, eqQs, null, 0, MEQ_BAR_FILL[mode]);
      this._drawAnalogVUDynamic(ctx, wx + scopeW + 16, wy, ww - scopeW - 16, wh, this.compGr);
      const vals = [0.5 + (eqGains?.[0] || 0) / 24, 0.35 + this.bass * 0.4, 0.5 + (eqGains?.[1] || 0) / 24, 0.48, 0.5 + (eqGains?.[3] || 0) / 24, 0.62, 0.5 + this.high * 0.4, this.compGr];
      this._drawKnobRowDynamic(ctx, wx, ww, 8, knobY, kr, vals, cfg.accent, 'ssl', L.sslCols);
    } else if (mode === 'meq-neve1073') {
      this._drawGlassSpectrumDynamic(ctx, wx, wy, scopeW, wh, '#60a5fa', eqGains, eqFreqs, eqQs,
        MEQ_NEVE_W, this.bass, '#60a5fa5a');
      const satSegs = Math.round(Math.min(1, this.energy * 1.45 + this.bass * 0.4) * 12);
      const segH = Math.max(3, L.segStep - 3);
      const sx0 = L.gx + 18, sw0 = L.gw - 36, baseSatY = wy + wh - 16;
      if (satSegs > 0) {
        ctx.fillStyle = '#22c55e';
        for (let s = 0, lim = Math.min(6, satSegs); s < lim; s++) ctx.fillRect(sx0, baseSatY - (s + 1) * L.segStep, sw0, segH);
      }
      if (satSegs > 6) {
        ctx.fillStyle = '#f59e0b';
        for (let s = 6, lim = Math.min(9, satSegs); s < lim; s++) ctx.fillRect(sx0, baseSatY - (s + 1) * L.segStep, sw0, segH);
      }
      if (satSegs > 9) {
        ctx.fillStyle = '#ef4444';
        for (let s = 9; s < satSegs; s++) ctx.fillRect(sx0, baseSatY - (s + 1) * L.segStep, sw0, segH);
      }
      const vals = [0.6 + this.energy * 0.35, 0.55 + this.bass * 0.3, 0.38, 0.5 + this.mid * 0.3, 0.52, 0.62 + this.high * 0.3, 0.25];
      this._drawKnobRowDynamic(ctx, wx, ww, 7, knobY, kr, vals, '#ef4444', 'neve');
    } else if (mode === 'meq-api5500') {
      this._drawGlassSpectrumDynamic(ctx, wx, wy, scopeW, wh, cfg.accent, eqGains, eqFreqs, eqQs, null, 0, MEQ_BAR_FILL[mode]);
      this._drawAnalogVUDynamic(ctx, wx + scopeW + 14, wy, L.vuW, wh, Math.min(1, this.bass * 1.4 + this.energy * 0.4));
      this._drawAnalogVUDynamic(ctx, wx + scopeW + 24 + L.vuW, wy, L.vuW, wh, Math.min(1, this.high * 1.2 + this.energy * 0.5));
      const vals = [0.5 + this.bass * 0.35, 0.5 + this.mid * 0.3, 0.5 + this.mid * 0.25, 0.5 + this.high * 0.35, 0.65, 0.80];
      this._drawKnobRowDynamic(ctx, wx, ww, 6, knobY, kr, vals, '#f59e0b', 'bakelite');
    } else {
      this._drawGlassSpectrumDynamic(ctx, wx, wy, scopeW, wh, '#fbbf24', eqGains, eqFreqs, eqQs,
        MEQ_MANLEY_W, this.energy, '#fbbf245a');
      const sp = this._getTubeSprite(15, '#fbbf24', dpr);
      const aEven = 0.55 + Math.min(1, Math.max(0, this.energy)) * 0.45;
      const aOdd = 0.55 + Math.min(1, Math.max(0, this.bass)) * 0.45;
      const ty = wy + 28;
      if (sp) {
        ctx.globalAlpha = aEven;
        ctx.drawImage(sp.canvas, wx + scopeW - 34 - sp.half, ty - sp.half, sp.size, sp.size);
        ctx.drawImage(sp.canvas, wx + scopeW - 34 - 84 - sp.half, ty - sp.half, sp.size, sp.size);
        ctx.globalAlpha = aOdd;
        ctx.drawImage(sp.canvas, wx + scopeW - 34 - 42 - sp.half, ty - sp.half, sp.size, sp.size);
        ctx.drawImage(sp.canvas, wx + scopeW - 34 - 126 - sp.half, ty - sp.half, sp.size, sp.size);
        ctx.globalAlpha = 0.92;
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        for (let t = 0; t < 4; t++) ctx.fillRect(wx + scopeW - 34 - t * 42 - 2.1, ty - 5.4, 4.2, 10.8);
        ctx.strokeStyle = 'rgba(255,200,120,0.45)'; ctx.lineWidth = 1;
        for (let t = 0; t < 4; t++) ctx.strokeRect(wx + scopeW - 34 - t * 42 - 6.3, ty - 6.6, 12.6, 13.2);
        ctx.globalAlpha = 1;
      } else {
        for (let t = 0; t < 4; t++) {
          this._drawTubeDynamic(ctx, wx + scopeW - 34 - t * 42, ty, 15, '#fbbf24', t % 2 === 0 ? this.energy : this.bass, dpr);
        }
      }
      this._drawAnalogVUDynamic(ctx, wx + scopeW + 16, wy, ww - scopeW - 16, wh, Math.min(1, this.energy * 1.35));
      const vals = [
        0.35 + this.bands[0] * 0.6, 0.35 + this.bands[4] * 0.6,
        0.35 + this.bands[8] * 0.6, 0.35 + this.bands[12] * 0.6,
        0.35 + this.bands[16] * 0.6, 0.35 + this.bands[20] * 0.6,
        0.35 + this.bands[24] * 0.6, 0.35 + this.bands[28] * 0.6,
      ];
      this._drawKnobRowDynamic(ctx, wx, ww, 8, knobY, kr, vals, '#d97706', 'gold');
    }
  }

  _renderSonoraDynamicMS(ctx, w, h, data, eqGains, eqFreqs, eqQs) {
    const presetId = 'meq-midside';
    this._plateIds.add(presetId);
    const dpr = resolveCanvasDpr(ctx);
    const SANS = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const freqs = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
    const freqLabels = ['20', '50', '100', '200', '500', '1k', '2k', '5k', '10k', '20kHz'];
    const logMin = Math.log10(20);
    const logSpan = Math.log10(20000) - logMin;

    const drawStaticPlate = (pctx) => {
      pctx.fillStyle = '#090a0d';
      pctx.fillRect(0, 0, w, h);

      const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 1.68, maxHeightRatio: 0.86, padX: 0.05, padY: 0.06 });
      drawChassisShadow(pctx, rx, ry, rw, rh, 12);

      const frameG = pctx.createLinearGradient(rx, ry, rx, ry + rh);
      frameG.addColorStop(0.00, '#22252c');
      frameG.addColorStop(0.06, '#15171c');
      frameG.addColorStop(1.00, '#0e1014');
      pctx.fillStyle = frameG;
      pctx.beginPath(); pctx.roundRect(rx, ry, rw, rh, 11); pctx.fill();
      pctx.strokeStyle = 'rgba(255, 255, 255, 0.13)'; pctx.lineWidth = 1.2; pctx.stroke();

      const tbH = Math.max(24, rh * 0.072);
      pctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
      pctx.beginPath(); pctx.roundRect(rx + 1, ry + 1, rw - 2, tbH, [10, 10, 0, 0]); pctx.fill();
      pctx.strokeStyle = 'rgba(255, 255, 255, 0.07)'; pctx.lineWidth = 1;
      pctx.beginPath(); pctx.moveTo(rx, ry + tbH); pctx.lineTo(rx + rw, ry + tbH); pctx.stroke();

      pctx.font = `600 ${Math.max(10, Math.round(tbH * 0.44))}px ${SANS}`;
      pctx.fillStyle = '#e5e7eb'; pctx.textAlign = 'center'; pctx.textBaseline = 'middle';
      pctx.fillText('Sonora Dynamic M/S', rx + rw * 0.5, ry + tbH * 0.52);

      pctx.fillStyle = 'rgba(200, 206, 218, 0.45)';
      pctx.font = `600 ${Math.max(9, Math.round(tbH * 0.4))}px ${MONO_FONT}`;
      pctx.textAlign = 'left'; pctx.fillText('≡', rx + 12, ry + tbH * 0.52);
      pctx.textAlign = 'right'; pctx.fillText('⚙  ✕', rx + rw - 12, ry + tbH * 0.52);
      pctx.textBaseline = 'alphabetic';

      const leftPad = Math.max(42, rw * 0.068);
      const rightBayW = Math.max(66, rw * 0.11);
      const footH = Math.max(82, rh * 0.25);
      const gx = rx + leftPad;
      const gy = ry + tbH + 14;
      const gw = rw - leftPad - rightBayW - 14;
      const gh = rh - tbH - footH - 28;
      const zeroY = gy + gh * 0.52;
      const freqToX = (hz) => gx + ((Math.log10(Math.max(20, hz)) - logMin) / logSpan) * gw;
      const dbToY = (db) => zeroY - (db / 12) * (gh * 0.44);

      pctx.fillStyle = '#0a0c10';
      pctx.beginPath(); pctx.roundRect(gx, gy, gw, gh, 6); pctx.fill();
      pctx.strokeStyle = 'rgba(255, 255, 255, 0.10)'; pctx.lineWidth = 1; pctx.stroke();

      pctx.save();
      pctx.beginPath(); pctx.roundRect(gx, gy, gw, gh, 6); pctx.clip();
      const minorFreqs = [30, 40, 60, 70, 80, 90, 300, 400, 600, 700, 800, 900, 3000, 4000, 6000, 7000, 8000, 9000];
      pctx.strokeStyle = 'rgba(255, 255, 255, 0.035)'; pctx.lineWidth = 1;
      pctx.beginPath();
      for (const f of minorFreqs) { const fx = freqToX(f); pctx.moveTo(fx, gy); pctx.lineTo(fx, gy + gh); }
      pctx.stroke();
      pctx.strokeStyle = 'rgba(255, 255, 255, 0.075)';
      pctx.beginPath();
      for (const f of freqs) { const fx = freqToX(f); pctx.moveTo(fx, gy); pctx.lineTo(fx, gy + gh); }
      pctx.stroke();
      const dbStops = [12, 8, 4, 0, -4, -8, -12];
      for (const d of dbStops) {
        const fy = dbToY(d);
        pctx.strokeStyle = d === 0 ? 'rgba(255, 255, 255, 0.16)' : 'rgba(255, 255, 255, 0.06)';
        pctx.beginPath(); pctx.moveTo(gx, fy); pctx.lineTo(gx + gw, fy); pctx.stroke();
      }
      pctx.restore();

      pctx.font = `500 8.5px ${MONO_FONT}`;
      pctx.fillStyle = 'rgba(205, 212, 224, 0.56)';
      pctx.textAlign = 'right';
      pctx.fillText('dB', gx - 7, gy + 6);
      for (const d of dbStops) pctx.fillText(String(d), gx - 7, dbToY(d) + 3);
      pctx.textAlign = 'center';
      for (let i = 0; i < freqs.length; i++) pctx.fillText(freqLabels[i], freqToX(freqs[i]), gy + gh + 13);

      const rScaleX = gx + gw + 26;
      const meterX = gx + gw + 36;
      const meterW = Math.max(12, rightBayW - 44);
      const rightLabels = ['+12', '+6', '0', '-6', '-12', '-24', '-48'];
      pctx.textAlign = 'right';
      for (let i = 0; i < rightLabels.length; i++) {
        pctx.fillText(rightLabels[i], rScaleX, gy + (i / (rightLabels.length - 1)) * gh + 3);
      }
      pctx.fillStyle = '#07090d';
      pctx.beginPath(); pctx.roundRect(meterX, gy, meterW, gh, 4); pctx.fill();
      pctx.strokeStyle = 'rgba(255, 255, 255, 0.09)'; pctx.stroke();

      const footTop = gy + gh + 22;
      const footMidY = footTop + footH * 0.52;
      const btnW = Math.max(46, gw * 0.115);
      const btnH = Math.max(18, footH * 0.23);
      const leftColX = gx + 4;
      pctx.font = `600 8.5px ${SANS}`;
      pctx.fillStyle = 'rgba(205, 212, 224, 0.65)';
      pctx.textAlign = 'left';
      pctx.fillText('Frequency', leftColX, footTop + 10);
      pctx.fillText('Gain', leftColX + btnW + 8, footTop + 10);

      const drawToggle = (x, y, bw, bh, lbl, activeCol) => {
        pctx.fillStyle = activeCol ? `${activeCol}22` : 'rgba(255, 255, 255, 0.04)';
        pctx.beginPath(); pctx.roundRect(x, y, bw, bh, 4); pctx.fill();
        pctx.strokeStyle = activeCol ? `${activeCol}88` : 'rgba(255, 255, 255, 0.14)';
        pctx.lineWidth = 1; pctx.stroke();
        pctx.font = `600 8.5px ${SANS}`;
        pctx.fillStyle = activeCol || 'rgba(215, 220, 230, 0.72)';
        pctx.textAlign = 'center'; pctx.textBaseline = 'middle';
        pctx.fillText(lbl, x + bw * 0.5, y + bh * 0.52);
        pctx.textBaseline = 'alphabetic';
      };
      drawToggle(leftColX, footTop + 18, btnW, btnH, 'Dynamic', '#38e2ff');
      drawToggle(leftColX + btnW + 6, footTop + 18, btnW * 0.72, btnH, 'M/S', '#38e2ff');
      drawToggle(leftColX, footTop + 24 + btnH, btnW, btnH, 'Stereo', '#f44bb6');
      drawToggle(leftColX + btnW + 6, footTop + 24 + btnH, btnW * 0.72, btnH, 'DV', null);

      const encStart = leftColX + btnW * 1.82 + 22;
      const encSpan = Math.max(160, gw * 0.54);
      const kr = Math.max(13, Math.min(22, footH * 0.25));
      const encMeta = [
        { top: 'Filter 1', sub: 'Gain', col: 'rgba(180,190,206,0.55)' },
        { top: 'Band 2', sub: '+4.2 dB', col: '#38e2ff' },
        { top: 'Band 3', sub: '-2.4 dB', col: '#f44bb6' },
        { top: 'Filter 4', sub: '+5.0 dB', col: 'rgba(180,190,206,0.55)' },
      ];
      for (let i = 0; i < encMeta.length; i++) {
        const e = encMeta[i];
        const ecx = encStart + ((i + 0.5) / encMeta.length) * encSpan;
        const ecy = footMidY + 2;
        pctx.font = `600 8.5px ${SANS}`;
        pctx.fillStyle = 'rgba(210, 218, 228, 0.76)';
        pctx.textAlign = 'center';
        pctx.fillText(e.top, ecx, ecy - kr - 8);

        pctx.strokeStyle = 'rgba(255,255,255,0.12)';
        pctx.lineWidth = 2.4;
        pctx.beginPath(); pctx.arc(ecx, ecy, kr + 3.5, 0.75 * Math.PI, 2.25 * Math.PI); pctx.stroke();

        const kg = pctx.createRadialGradient(ecx - kr * 0.26, ecy - kr * 0.26, 1, ecx, ecy, kr);
        kg.addColorStop(0, '#464d59'); kg.addColorStop(0.62, '#1d2027'); kg.addColorStop(1, '#0b0c10');
        pctx.fillStyle = kg;
        pctx.beginPath(); pctx.arc(ecx, ecy, kr, 0, Math.PI * 2); pctx.fill();
        pctx.strokeStyle = 'rgba(255,255,255,0.18)'; pctx.lineWidth = 1; pctx.stroke();

        pctx.font = `500 8px ${MONO_FONT}`;
        pctx.fillStyle = 'rgba(182, 192, 206, 0.62)';
        pctx.fillText(e.sub, ecx, ecy + kr + 15);
      }

      const rightCtrlX = encStart + encSpan + 14;
      const dropW = Math.max(66, rx + rw - rightCtrlX - rightBayW * 0.72);
      if (dropW > 46) {
        pctx.font = `600 8.5px ${SANS}`;
        pctx.fillStyle = 'rgba(205, 212, 224, 0.68)';
        pctx.textAlign = 'left';
        pctx.fillText('Active Bands', rightCtrlX, footTop + 14);
        drawToggle(rightCtrlX, footMidY - btnH * 0.45, dropW, btnH + 2, 'Dynamic ▾', null);
      }
      const pwrX = meterX + meterW * 0.5;
      pctx.font = `600 8.5px ${SANS}`;
      pctx.fillStyle = 'rgba(205, 212, 224, 0.68)';
      pctx.textAlign = 'center';
      pctx.fillText('Gain', pwrX, footTop + 14);
      pctx.fillStyle = 'rgba(56, 226, 255, 0.14)';
      pctx.beginPath(); pctx.arc(pwrX, footMidY + 2, 11, 0, Math.PI * 2); pctx.fill();
      pctx.strokeStyle = 'rgba(56, 226, 255, 0.55)'; pctx.lineWidth = 1.2; pctx.stroke();
      pctx.font = `700 10px ${SANS}`; pctx.fillStyle = '#8ef4ff';
      pctx.fillText('⏻', pwrX, footMidY + 5.5);

      const msCurveX = Float32Array.from({ length: MS_FFT_BINS + 1 }, (_, i) => gx + (i / MS_FFT_BINS) * gw);
      const msFftX = Float32Array.from({ length: MS_FFT_BINS }, (_, i) => gx + MS_FFT_U[i] * gw);
      const kBase = `${gy | 0}:${gh | 0}`;
      return {
        gx, gy, gw, gh, zeroY, meterX, meterW, encStart, encSpan, footMidY, kr,
        msCurveX, msFftX,
        fftGradKey: `msfft:${kBase}`,
        sideGradKey: `mss:${kBase}`,
        midGradKey: `msm:${kBase}`,
        mtrGradKey: `msmtr:${kBase}`,
        node2750X: gx + MS_NODE_U_2750 * gw,
        node175X: gx + MS_NODE_U_175 * gw,
        node5800X: gx + MS_NODE_U_5800 * gw,
      };
    };

    const entry = deckPlateCache.getOrRender({ presetId, w, h, dpr, variantKey: 'v1' }, drawStaticPlate);
    let L;
    if (entry) {
      deckPlateCache.blit(ctx, entry, { clear: false });
      L = entry.meta;
    } else {
      L = drawStaticPlate(ctx);
    }

    // Stage 2: Dynamic FFT fill, Mid/Side transfer curves, vertical meter, dB text & encoder arcs/pointers
    const { gx, gy, gw, gh, zeroY, meterX, meterW, encStart, encSpan, footMidY, kr, msCurveX, msFftX } = L;
    const dbScale = (gh * 0.44) / 12;

    const spec = data?.specSmooth || data?.spec;
    const nBins = MS_FFT_BINS;
    if (!this._msFftY || this._msFftY.length !== nBins) {
      this._msFftY = new Float32Array(nBins);
    }
    const useSpec = spec && spec.length > 32;
    if (useSpec && this._msFftSpecLen !== spec.length) {
      this._msFftSpecLen = spec.length;
      const maxIdx = spec.length - 1;
      const span = spec.length * 0.72;
      for (let i = 0; i < nBins; i++) {
        this._msFftIdx[i] = Math.min(maxIdx, Math.max(1, (MS_FFT_POW[i] * span) | 0));
      }
    }
    const baseBot = gy + gh;
    const fftH = gh * 0.72;
    const tPh = this.time * 4.5;
    ctx.beginPath();
    ctx.moveTo(gx, baseBot);
    for (let i = 0; i < nBins; i++) {
      let v;
      if (useSpec) {
        const rawS = spec[this._msFftIdx[i]];
        const s = Number.isFinite(rawS) ? rawS * 1.15 : 0;
        v = s > 1 ? 1 : s < 0 ? 0 : s;
      } else {
        const b = Math.min(31, (MS_FFT_U[i] * 31) | 0);
        v = this.bands[b] * (0.75 + 0.25 * Math.sin(i * 2.7 + tPh));
      }
      const py = baseBot - v * fftH;
      this._msFftY[i] = py;
      ctx.lineTo(msFftX[i], py);
    }
    ctx.lineTo(gx + gw, baseBot);
    ctx.closePath();
    ctx.fillStyle = this._getDynGrad(ctx, L.fftGradKey, () => {
      const fg = ctx.createLinearGradient(0, gy + gh * 0.22, 0, gy + gh);
      fg.addColorStop(0, 'rgba(206, 214, 226, 0.22)');
      fg.addColorStop(1, 'rgba(64, 72, 86, 0.03)');
      return fg;
    });
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(msFftX[0], this._msFftY[0]);
    for (let i = 1; i < nBins; i++) ctx.lineTo(msFftX[i], this._msFftY[i]);
    ctx.strokeStyle = 'rgba(218, 226, 238, 0.56)';
    ctx.lineWidth = 1.05;
    ctx.stroke();

    if (this.showEqLine !== false) {
      const midBellGain = 3.8 + this.bass * 3.2;
      const midAirGain = 4.6 + this.high * 3.0;
      const sideCut = -10.8 + this.sideRms * 2.2;
      const sideDip = -2.4 - this.midRms * 2.6;

      let userEqArr = null;
      if (eqGains) {
        const msKey = `${eqGains[0] || 0},${eqGains[1] || 0},${eqGains[2] || 0},${eqGains[3] || 0},${eqGains[4] || 0}|${eqFreqs ? eqFreqs.join(',') : ''}|${eqQs ? eqQs.join(',') : ''}`;
        if (msKey !== this._msEqKey) {
          this._msEqKey = msKey;
          for (let i = 0; i <= MS_FFT_BINS; i++) {
            this._msEqVals[i] = this._evalEqDb(eqGains, eqFreqs, eqQs, MS_CURVE_HZ[i]) * 0.45;
          }
        }
        userEqArr = this._msEqVals;
      }

      const sideY = this._msSideY;
      const midY = this._msMidY;
      for (let i = 0; i <= MS_FFT_BINS; i++) {
        let sdb = sideCut * MS_SIDE_LO_W[i] + sideDip * MS_SIDE_DIP_W[i];
        if (sdb > 12) sdb = 12; else if (sdb < -12) sdb = -12;
        sideY[i] = zeroY - sdb * dbScale;

        let mdb = midBellGain * MS_MID_BELL_W[i] + midAirGain * MS_MID_SHELF_W[i] + (userEqArr ? userEqArr[i] : 0);
        if (mdb > 12) mdb = 12; else if (mdb < -12) mdb = -12;
        midY[i] = zeroY - mdb * dbScale;
      }

      const renderCachedCurve = (yArr, strokeHex, glowRgba, gradKey, fillStrong, fillSoft, nodePairs) => {
        ctx.beginPath();
        ctx.moveTo(gx, zeroY);
        for (let i = 0; i <= MS_FFT_BINS; i++) ctx.lineTo(msCurveX[i], yArr[i]);
        ctx.lineTo(gx + gw, zeroY);
        ctx.closePath();
        ctx.fillStyle = this._getDynGrad(ctx, gradKey, () => {
          const fg = ctx.createLinearGradient(0, gy, 0, gy + gh);
          fg.addColorStop(0.0, fillStrong);
          fg.addColorStop(0.5, fillSoft);
          fg.addColorStop(1.0, fillStrong);
          return fg;
        });
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(msCurveX[0], yArr[0]);
        for (let i = 1; i <= MS_FFT_BINS; i++) ctx.lineTo(msCurveX[i], yArr[i]);
        ctx.strokeStyle = glowRgba; ctx.lineWidth = 6.5; ctx.stroke();
        ctx.strokeStyle = strokeHex; ctx.lineWidth = 2.2; ctx.stroke();

        ctx.fillStyle = '#0b1018';
        ctx.strokeStyle = strokeHex;
        ctx.lineWidth = 2.4;
        for (let k = 0; k < nodePairs.length; k++) {
          const nx = nodePairs[k][0];
          const ny = nodePairs[k][1];
          ctx.beginPath(); ctx.arc(nx, ny, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
      };

      const s2750 = Math.max(-12, Math.min(12, sideCut / (1 + Math.exp(Math.log2(2750 / 42) * 2.4)) + sideDip));
      const m175 = Math.max(-12, Math.min(12, midBellGain + midAirGain / (1 + Math.exp(-Math.log2(175 / 4800) * 2.3)) + (eqGains ? this._evalEqDb(eqGains, eqFreqs, eqQs, 175) * 0.45 : 0)));
      const o58 = Math.log2(5800 / 175);
      const m5800 = Math.max(-12, Math.min(12, midBellGain * Math.exp(-(o58 * o58) * 1.05) + midAirGain / (1 + Math.exp(-Math.log2(5800 / 4800) * 2.3)) + (eqGains ? this._evalEqDb(eqGains, eqFreqs, eqQs, 5800) * 0.45 : 0)));

      renderCachedCurve(sideY, '#f44bb6', 'rgba(244, 75, 182, 0.28)', L.sideGradKey, 'rgba(232, 62, 168, 0.44)', 'rgba(232, 62, 168, 0.05)',
        [[L.node2750X, zeroY - s2750 * dbScale]]);
      renderCachedCurve(midY, '#42e8ff', 'rgba(66, 232, 255, 0.30)', L.midGradKey, 'rgba(54, 224, 248, 0.38)', 'rgba(54, 224, 248, 0.05)',
        [[L.node175X, zeroY - m175 * dbScale], [L.node5800X, zeroY - m5800 * dbScale]]);
    }

    // Right stereo output meter
    const outLv = Math.min(0.95, Math.max(0.16, this.energy * 0.92 + this.midRms * 0.28));
    const fillH = outLv * (gh - 8);
    ctx.fillStyle = this._getDynGrad(ctx, L.mtrGradKey, () => {
      const g = ctx.createLinearGradient(0, gy, 0, gy + gh);
      g.addColorStop(0, '#67f2ff'); g.addColorStop(0.55, '#22b8e8'); g.addColorStop(1, '#104b82');
      return g;
    });
    ctx.fillRect(meterX + 2.5, gy + gh - 4 - fillH, meterW - 5, fillH);
    ctx.fillStyle = '#e0faff';
    ctx.fillRect(meterX + 2.5, gy + gh - 6 - Math.min(gh - 10, fillH + 8), meterW - 5, 2);

    ctx.font = `500 8.5px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(210, 220, 232, 0.72)';
    ctx.fillText(`${(outLv * 24 - 24).toFixed(1)} dB`, meterX + meterW * 0.5, gy + gh + 13);

    // 4 dynamic encoder arcs & pointer lines
    const encVals = [
      [0.48 + this.bass * 0.26, 'rgba(180,190,206,0.55)'],
      [0.56 + this.midRms * 0.34, '#38e2ff'],
      [0.38 + this.sideRms * 0.36, '#f44bb6'],
      [0.62 + this.high * 0.28, 'rgba(180,190,206,0.55)'],
    ];
    ctx.lineCap = 'round';
    ctx.lineWidth = 2.6;
    for (let i = 0; i < 4; i++) {
      const ecx = encStart + ((i + 0.5) / 4) * encSpan;
      const ecy = footMidY + 2;
      const ang = 0.75 * Math.PI + Math.min(1, Math.max(0, encVals[i][0])) * 1.5 * Math.PI;
      ctx.strokeStyle = encVals[i][1];
      ctx.beginPath(); ctx.arc(ecx, ecy, kr + 3.5, 0.75 * Math.PI, ang); ctx.stroke();
    }
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const ecx = encStart + ((i + 0.5) / 4) * encSpan;
      const ecy = footMidY + 2;
      const ang = 0.75 * Math.PI + Math.min(1, Math.max(0, encVals[i][0])) * 1.5 * Math.PI;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      ctx.moveTo(ecx + ca * kr * 0.35, ecy + sa * kr * 0.35);
      ctx.lineTo(ecx + ca * kr * 0.86, ecy + sa * kr * 0.86);
    }
    ctx.stroke();
    ctx.lineCap = 'butt';
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016, eqGains = null, eqFreqs = null, eqQs = null) {
    this._update(data, dt);
    if (mode === 'meq-midside') {
      this._renderSonoraDynamicMS(ctx, w, h, data, eqGains, eqFreqs, eqQs);
      return;
    }
    const cfg = MEQ_CONFIGS[mode] || MEQ_CONFIGS['meq-pultec'];
    if (MEQ_CACHED_RACK_MODES.has(mode)) {
      this._renderCachedRackDeck(ctx, w, h, mode, cfg, eqGains, eqFreqs, eqQs, dt);
      return;
    }
    ambientBackdrop.render(ctx, w, h, this.energy, dt);
    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 2.35, maxHeightRatio: 0.80 });
    drawChassisShadow(ctx, rx, ry, rw, rh, 10);
    const isLight = cfg.finish === 'silver' || cfg.finish === 'champagne';

    drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: cfg.finish, screws: true, radius: 10 });
    drawHardwareEmblem(ctx, cfg.brand, rx + 28, ry + 34, 16, {
      finish: cfg.finish === 'champagne' ? 'gold' : isLight ? 'obsidian' : 'chrome',
    });
    ctx.font = `700 9.5px ${MONO_FONT}`;
    ctx.fillStyle = isLight ? '#1e293b' : 'rgba(226,232,240,0.82)';
    ctx.textAlign = 'right';
    ctx.fillText(cfg.sub, rx + rw - 28, ry + 33);

    // Subtle silkscreen divider rule separating metering bay & control deck
    const wx = rx + 28;
    const wy = ry + 50;
    const ww = rw - 56;
    const wh = mode === 'meq-klark31' ? rh * 0.36 : rh * 0.45;
    const lowY = wy + wh + 18;
    const lowH = rh - (lowY - ry) - 14;
    const knobY = lowY + lowH * 0.44;

    ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.16)' : 'rgba(255, 255, 255, 0.10)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(wx, wy + wh + 9); ctx.lineTo(wx + ww, wy + wh + 9); ctx.stroke();

    const calcKr = (count, reserveRight = 0) => {
      const availW = ww - reserveRight;
      return Math.min(44, Math.max(24, Math.min(lowH * 0.31, (availW / count) * 0.29)));
    };

    if (mode === 'meq-pultec') {
      const scopeW = ww * 0.70;
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, scopeW, wh, cfg.accent, mode, eqGains, eqFreqs, eqQs,
        (hz) => (this.bass * 4.8) * Math.exp(-Math.pow(Math.log2(hz / 62), 2)) - (this.bass * 2.4) * Math.exp(-Math.pow(Math.log2(hz / 175), 2)));
      this._drawTube(ctx, wx + scopeW - 38, wy + 30, 18, '#ff7b1c', this.energy);
      this._drawTube(ctx, wx + scopeW - 80, wy + 30, 18, '#ff9f43', this.bass);
      this._drawAnalogVU(ctx, wx + scopeW + 16, wy, ww - scopeW - 16, wh, Math.min(1, this.energy * 1.45), cfg.accent, 'TUBE OUT dB', true);
      drawOpticalGlassOverlay(ctx, wx, wy, scopeW, wh, 6, 0.08);

      const labs = ['LOW BOOST', 'LOW ATTEN', 'CPS SEL', 'BANDWIDTH', 'HI BOOST', 'HI ATTEN', 'OUT LEVEL'];
      const vals = [0.52 + this.bass * 0.4, 0.35 + this.bass * 0.25, 0.42, 0.55, 0.5 + this.high * 0.4, 0.3, 0.72];
      const jewelReserve = Math.min(118, ww * 0.13);
      const kr = calcKr(7, jewelReserve);
      const kSpan = ww - jewelReserve;
      for (let i = 0; i < 7; i++) {
        this._drawKnob(ctx, wx + (kSpan / 7) * (i + 0.5), knobY, kr, vals[i], cfg.accent, labs[i], 'bakelite', false);
      }
      this._drawJewelLampAndToggle(ctx, wx + ww - 22, knobY, Math.min(14, lowH * 0.095), false, true);
    } else if (mode === 'meq-ssl4k') {
      const scopeW = ww * 0.70;
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, scopeW, wh, cfg.accent, mode, eqGains, eqFreqs, eqQs);
      this._drawAnalogVU(ctx, wx + scopeW + 16, wy, ww - scopeW - 16, wh, this.compGr, '#ef4444', 'G-BUS COMP GR', true);
      drawOpticalGlassOverlay(ctx, wx, wy, scopeW, wh, 6, 0.08);

      const sslCols = ['#22c55e', '#22c55e', '#38bdf8', '#38bdf8', '#ef4444', '#ef4444', '#a855f7', '#f59e0b'];
      const labs = ['LF GAIN', 'LF FREQ', 'LMF GAIN', 'LMF Q', 'HMF GAIN', 'HMF FREQ', 'HF GAIN', 'BUS COMP'];
      const vals = [0.5 + (eqGains?.[0] || 0) / 24, 0.35 + this.bass * 0.4, 0.5 + (eqGains?.[1] || 0) / 24, 0.48, 0.5 + (eqGains?.[3] || 0) / 24, 0.62, 0.5 + this.high * 0.4, this.compGr];
      const kr = calcKr(8);
      for (let i = 0; i < 8; i++) {
        this._drawKnob(ctx, wx + (ww / 8) * (i + 0.5), knobY, kr, vals[i], sslCols[i], labs[i], 'ssl', true);
      }
    } else if (mode === 'meq-neve1073') {
      const scopeW = ww * 0.75;
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, scopeW, wh, '#60a5fa', mode, eqGains, eqFreqs, eqQs,
        (hz) => (this.bass * 3.2) * Math.exp(-Math.pow(Math.log2(hz / 110), 2)));
      drawOpticalGlassOverlay(ctx, wx, wy, scopeW, wh, 6, 0.08);

      const gx = wx + scopeW + 16, gw = ww - scopeW - 16;
      ctx.fillStyle = '#070b12'; ctx.beginPath(); ctx.roundRect(gx, wy, gw, wh, 6); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.stroke();
      ctx.font = `700 8.5px ${MONO_FONT}`; ctx.fillStyle = '#fca5a5'; ctx.textAlign = 'center';
      ctx.fillText('MARINAIR IRON SAT', gx + gw * 0.5, wy + 18);
      const satSegs = Math.round(Math.min(1, this.energy * 1.45 + this.bass * 0.4) * 12);
      const segStep = (wh - 42) / 12;
      for (let s = 0; s < 12; s++) {
        ctx.fillStyle = s < satSegs ? (s >= 9 ? '#ef4444' : s >= 6 ? '#f59e0b' : '#22c55e') : 'rgba(255,255,255,0.08)';
        ctx.fillRect(gx + 18, wy + wh - 16 - (s + 1) * segStep, gw - 36, Math.max(3, segStep - 3));
      }
      const labs = ['INPUT dB', 'LOW SHELF', 'LOW FREQ', 'MID GAIN', 'MID FREQ', 'HI 12K', 'HPF HZ'];
      const vals = [0.6 + this.energy * 0.35, 0.55 + this.bass * 0.3, 0.38, 0.5 + this.mid * 0.3, 0.52, 0.62 + this.high * 0.3, 0.25];
      const kr = calcKr(7);
      for (let i = 0; i < 7; i++) {
        this._drawKnob(ctx, wx + (ww / 7) * (i + 0.5), knobY, kr, vals[i], '#ef4444', labs[i], 'neve', false);
      }
    } else if (mode === 'meq-api5500') {
      const scopeW = ww * 0.66;
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, scopeW, wh, cfg.accent, mode, eqGains, eqFreqs, eqQs);
      drawOpticalGlassOverlay(ctx, wx, wy, scopeW, wh, 6, 0.08);
      const vuW = (ww - scopeW - 24) * 0.5;
      this._drawAnalogVU(ctx, wx + scopeW + 14, wy, vuW, wh, Math.min(1, this.bass * 1.4 + this.energy * 0.4), '#f59e0b', 'CH-L', false);
      this._drawAnalogVU(ctx, wx + scopeW + 24 + vuW, wy, vuW, wh, Math.min(1, this.high * 1.2 + this.energy * 0.5), '#f59e0b', 'CH-R', false);
      const labs = ['LF dB', 'LMF dB', 'HMF dB', 'HF dB', 'RANGE 2x', '2520 OUT'];
      const vals = [0.5 + this.bass * 0.35, 0.5 + this.mid * 0.3, 0.5 + this.mid * 0.25, 0.5 + this.high * 0.35, 0.65, 0.80];
      const kr = calcKr(6);
      for (let i = 0; i < 6; i++) {
        this._drawKnob(ctx, wx + (ww / 6) * (i + 0.5), knobY, kr, vals[i], '#f59e0b', labs[i], 'bakelite', false);
      }
    } else if (mode === 'meq-manley') {
      const scopeW = ww * 0.72;
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, scopeW, wh, '#fbbf24', mode, eqGains, eqFreqs, eqQs,
        (hz) => Math.sin(Math.log2(hz / 250)) * this.energy * 3.5);
      for (let t = 0; t < 4; t++) {
        this._drawTube(ctx, wx + scopeW - 34 - t * 42, wy + 28, 15, '#fbbf24', t % 2 === 0 ? this.energy : this.bass);
      }
      drawOpticalGlassOverlay(ctx, wx, wy, scopeW, wh, 6, 0.08);
      this._drawAnalogVU(ctx, wx + scopeW + 16, wy, ww - scopeW - 16, wh, Math.min(1, this.energy * 1.35), '#d97706', 'PASSIVE VU', true);
      const labs = ['L-LV', 'L-BOOST', 'L-MID', 'M-BOOST', 'H-MID', 'H-AIR', 'TRIM L', 'TRIM R'];
      const kr = calcKr(8);
      for (let i = 0; i < 8; i++) {
        this._drawKnob(ctx, wx + (ww / 8) * (i + 0.5), knobY, kr, 0.35 + this.bands[i * 4] * 0.6, '#d97706', labs[i], 'gold', true);
      }
    } else if (mode === 'meq-klark31') {
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, ww, wh, '#10b981', mode, eqGains, eqFreqs, eqQs);
      drawOpticalGlassOverlay(ctx, wx, wy, ww, wh, 6, 0.08);
      const fW = ww / 31;
      for (let i = 0; i < 31; i++) {
        const fx = wx + i * fW + fW * 0.5;
        ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.moveTo(fx, lowY + 12); ctx.lineTo(fx, lowY + lowH - 18); ctx.stroke();
        // Center 0 dB detent tick
        ctx.strokeStyle = 'rgba(15,23,42,0.35)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(fx - 7, lowY + lowH * 0.48); ctx.lineTo(fx + 7, lowY + lowH * 0.48); ctx.stroke();
        const hz = 20 * Math.pow(1000, i / 30);
        const eqDb = this._evalEqDb(eqGains, eqFreqs, eqQs, hz);
        const norm = Math.max(0.06, Math.min(0.94, 0.5 - (eqDb / 28) - (this.bands[i] - 0.3) * 0.4));
        const capY = lowY + 14 + norm * (lowH - 38);
        const capW = Math.min(16, fW * 0.78);
        ctx.fillStyle = i % 3 === 0 ? '#059669' : '#1e293b';
        ctx.beginPath(); ctx.roundRect(fx - capW * 0.5, capY - 7, capW, 14, 2); ctx.fill();
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(fx - capW * 0.42, capY - 1, capW * 0.84, 2);
      }
    } else if (mode === 'meq-weiss') {
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, ww, wh, '#22d3ee', mode, eqGains, eqFreqs, eqQs);
      if (this.showEqLine !== false) {
        ctx.beginPath();
        for (let i = 0; i <= 64; i++) {
          const t = i / 64;
          const py = wy + wh * 0.5 + Math.sin(t * 14 + this.time * 2.8) * (6 + this.high * 34);
          if (i === 0) ctx.moveTo(wx, py); else ctx.lineTo(wx + t * ww, py);
        }
        ctx.strokeStyle = 'rgba(244, 114, 182, 0.82)'; ctx.lineWidth = 1.8; ctx.stroke();
      }
      ctx.font = `700 9px ${MONO_FONT}`; ctx.fillStyle = '#67e8f9'; ctx.textAlign = 'left';
      ctx.fillText(`LINEAR PHASE · 192kHz / 40-BIT FLOAT · PK ${(this.energy * 100).toFixed(0)}%`, wx + 12, wy + 18);
      drawOpticalGlassOverlay(ctx, wx, wy, ww, wh, 6, 0.08);
      const labs = ['BAND 1', 'BAND 2', 'BAND 3', 'BAND 4', 'BAND 5', 'BAND 6', 'BAND 7', 'DYN THRESH'];
      const kr = calcKr(8);
      for (let i = 0; i < 8; i++) {
        this._drawKnob(ctx, wx + (ww / 8) * (i + 0.5), knobY, kr, 0.25 + this.bands[i * 4] * 0.7, '#0284c7', labs[i], 'silver', true);
      }
    } else if (mode === 'meq-baxandall') {
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, ww, wh, '#f97316', mode, eqGains, eqFreqs, eqQs,
        (_hz, t) => (t - 0.5) * (this.high - this.bass) * 16);
      ctx.font = `700 9px ${MONO_FONT}`; ctx.fillStyle = '#fed7aa'; ctx.textAlign = 'left';
      ctx.fillText(`TILT ${(this.high - this.bass >= 0 ? '+' : '') + ((this.high - this.bass) * 6).toFixed(1)} dB/OCT`, wx + 12, wy + 18);
      drawOpticalGlassOverlay(ctx, wx, wy, ww, wh, 6, 0.08);
      const labs = ['HPF 18Hz', 'LOW CUT', 'BAX BASS', 'WARMTH', 'AIR TILT', 'BAX TREB', 'LPF 70k'];
      const kr = calcKr(7);
      for (let i = 0; i < 7; i++) {
        this._drawKnob(ctx, wx + (ww / 7) * (i + 0.5), knobY, kr, 0.4 + this.bands[i * 4] * 0.55, '#ea580c', labs[i], 'gold', true);
      }
    } else if (mode === 'meq-midside') {
      // Recessed OLED Dual Mid/Side Mastering Analyzer + Right-Side Width & Phase Correlation Meter
      const meterW = Math.min(182, ww * 0.22);
      const specW = ww - meterW - 14;
      const midY = wy + wh * 0.50;
      const halfH = wh * 0.44;

      // 1. Main Mid/Side Dual-Mirrored Optical Spectrum Bay
      ctx.save();
      ctx.fillStyle = '#04070d';
      ctx.beginPath(); ctx.roundRect(wx, wy, specW, wh, 6); ctx.fill();
      ctx.clip();

      // Subtle dB horizontal gridlines + log frequency vertical gridlines
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      for (const fFrac of [0.25, 0.50, 0.75]) {
        const gyTop = midY - halfH * fFrac;
        const gyBot = midY + halfH * fFrac;
        ctx.beginPath(); ctx.moveTo(wx, gyTop); ctx.lineTo(wx + specW, gyTop); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(wx, gyBot); ctx.lineTo(wx + specW, gyBot); ctx.stroke();
      }
      const freqTicks = [
        { hz: 40, lbl: '40' }, { hz: 100, lbl: '100' }, { hz: 300, lbl: '300' },
        { hz: 1000, lbl: '1k' }, { hz: 3000, lbl: '3k' }, { hz: 10000, lbl: '10k' }, { hz: 18000, lbl: '18k' },
      ];
      ctx.font = `600 8px ${MONO_FONT}`;
      ctx.textAlign = 'center';
      for (const ft of freqTicks) {
        const u = Math.log(ft.hz / 24) / Math.log(19500 / 24);
        const gx = wx + u * specW;
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.09)';
        ctx.beginPath(); ctx.moveTo(gx, wy + 22); ctx.lineTo(gx, wy + wh - 20); ctx.stroke();
        ctx.fillStyle = 'rgba(148, 163, 184, 0.52)';
        ctx.fillText(ft.lbl, gx, midY + 3);
      }

      // 32-band subtle translucent precision bar backing (Mid up, Side down)
      const bw = specW / 32;
      for (let i = 0; i < 32; i++) {
        const bx = wx + i * bw + 1.5;
        const barW = Math.max(2, bw - 3);
        const mh = this.midBands[i] * halfH;
        const sh = this.sideBands[i] * halfH;
        if (mh > 0.5) {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
          ctx.fillRect(bx, midY - mh, barW, mh);
        }
        if (sh > 0.5) {
          ctx.fillStyle = 'rgba(236, 72, 153, 0.16)';
          ctx.fillRect(bx, midY, barW, sh);
        }
      }

      // Smooth quadratic spline path helper
      const traceSmoothRibbon = (arr, dir) => {
        const pts = [];
        for (let i = 0; i < 32; i++) {
          pts.push([wx + (i / 31) * specW, midY + dir * arr[i] * halfH]);
        }
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 0; i < pts.length - 1; i++) {
          const mx = (pts[i][0] + pts[i + 1][0]) * 0.5;
          const my = (pts[i][1] + pts[i + 1][1]) * 0.5;
          ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
        }
        ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
        return pts;
      };

      // MID CHANNEL (Upper Half — Electric Cyan Fill + Phosphor Spine + Peak Hold)
      traceSmoothRibbon(this.midBands, -1);
      ctx.lineTo(wx + specW, midY);
      ctx.lineTo(wx, midY);
      ctx.closePath();
      const midGrad = ctx.createLinearGradient(0, wy + 8, 0, midY);
      midGrad.addColorStop(0, 'rgba(125, 211, 252, 0.52)');
      midGrad.addColorStop(0.55, 'rgba(56, 189, 248, 0.24)');
      midGrad.addColorStop(1, 'rgba(14, 165, 233, 0.03)');
      ctx.fillStyle = midGrad;
      ctx.fill();

      // Glowing Mid spline trace
      traceSmoothRibbon(this.midBands, -1);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.34)';
      ctx.lineWidth = 5.5;
      ctx.stroke();
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 2.0;
      ctx.stroke();

      // Mid peak-hold filament
      traceSmoothRibbon(this.midPeaks, -1);
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.52)';
      ctx.lineWidth = 1.0;
      ctx.stroke();

      // SIDE CHANNEL (Lower Half — Magenta/Violet Fill + Phosphor Spine + Peak Hold)
      traceSmoothRibbon(this.sideBands, 1);
      ctx.lineTo(wx + specW, midY);
      ctx.lineTo(wx, midY);
      ctx.closePath();
      const sideGrad = ctx.createLinearGradient(0, midY, 0, wy + wh - 8);
      sideGrad.addColorStop(0, 'rgba(168, 85, 247, 0.04)');
      sideGrad.addColorStop(0.45, 'rgba(236, 72, 153, 0.28)');
      sideGrad.addColorStop(1, 'rgba(244, 114, 182, 0.56)');
      ctx.fillStyle = sideGrad;
      ctx.fill();

      // Glowing Side spline trace
      traceSmoothRibbon(this.sideBands, 1);
      ctx.strokeStyle = 'rgba(236, 72, 153, 0.34)';
      ctx.lineWidth = 5.5;
      ctx.stroke();
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 2.0;
      ctx.stroke();

      // Side peak-hold filament
      traceSmoothRibbon(this.sidePeaks, 1);
      ctx.strokeStyle = 'rgba(252, 231, 243, 0.48)';
      ctx.lineWidth = 1.0;
      ctx.stroke();

      // Optional Dynamic M/S Sculpting EQ Transfer Curve (including Elliptic Low-Cut on Side)
      if (this.showEqLine !== false) {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        for (let i = 0; i <= 48; i++) {
          const u = i / 48;
          const hz = 24 * Math.pow(19500 / 24, u);
          const eqDb = this._evalEqDb(eqGains, eqFreqs, eqQs, hz);
          const y = midY - halfH * 0.55 - (eqDb / 18) * halfH * 0.36;
          if (i === 0) ctx.moveTo(wx + u * specW, y); else ctx.lineTo(wx + u * specW, y);
        }
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.48)';
        ctx.lineWidth = 1.25;
        ctx.stroke();

        ctx.beginPath();
        for (let i = 0; i <= 48; i++) {
          const u = i / 48;
          const hz = 24 * Math.pow(19500 / 24, u);
          const eqDb = this._evalEqDb(eqGains, eqFreqs, eqQs, hz);
          const ellipticAtten = hz < 140 ? -Math.pow((140 - hz) / 116, 1.8) * 12 : 0;
          const y = midY + halfH * 0.55 + ((eqDb + ellipticAtten) / 18) * halfH * 0.36;
          if (i === 0) ctx.moveTo(wx + u * specW, y); else ctx.lineTo(wx + u * specW, y);
        }
        ctx.strokeStyle = 'rgba(244, 114, 182, 0.48)';
        ctx.lineWidth = 1.25;
        ctx.stroke();
        ctx.restore();
      }

      // Crisp Center Zero-Axis Hairline
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(wx, midY); ctx.lineTo(wx + specW, midY); ctx.stroke();

      // Clean Top/Bottom Channel Labels (with non-overlapping dB telemetry on right)
      const midDb = this.midRms > 0.002 ? (20 * Math.log10(this.midRms)).toFixed(1) : '-∞';
      const sideDb = this.sideRms > 0.002 ? (20 * Math.log10(this.sideRms)).toFixed(1) : '-∞';
      ctx.font = `700 9px ${MONO_FONT}`;
      ctx.fillStyle = '#38bdf8';
      ctx.textAlign = 'left';
      ctx.fillText('▲ MID CHANNEL (L+R MONO SUM)', wx + 12, wy + 17);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#bae6fd';
      ctx.fillText(`MID ${midDb} dB`, wx + specW - 12, wy + 17);

      ctx.fillStyle = '#f472b6';
      ctx.textAlign = 'left';
      ctx.fillText('▼ SIDE CHANNEL (L−R STEREO WIDTH)', wx + 12, wy + wh - 9);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#fbcfe8';
      ctx.fillText(`SIDE ${sideDb} dB`, wx + specW - 12, wy + wh - 9);
      ctx.restore();
      drawOpticalGlassOverlay(ctx, wx, wy, specW, wh, 6, 0.08);

      // 2. Right-Side Stereo Width & Phase Correlation Telemetry Bay
      const mx = wx + specW + 14;
      ctx.fillStyle = '#05080f';
      ctx.beginPath(); ctx.roundRect(mx, wy, meterW, wh, 6); ctx.fill();
      ctx.strokeStyle = 'rgba(168, 85, 247, 0.26)';
      ctx.lineWidth = 1;
      ctx.stroke();

      const widthPct = Math.round(Math.min(200, Math.max(0, (this.sideRms / (this.midRms + 0.08)) * 145)));
      ctx.font = `700 8.5px ${MONO_FONT}`;
      ctx.fillStyle = '#c084fc';
      ctx.textAlign = 'center';
      ctx.fillText('M/S STEREO FIELD', mx + meterW * 0.5, wy + 18);

      // Large crisp Width % numeric readout
      ctx.font = `800 22px ${MONO_FONT}`;
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(`${widthPct}%`, mx + meterW * 0.5, wy + 46);
      ctx.font = `700 8px ${MONO_FONT}`;
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('STEREO WIDTH', mx + meterW * 0.5, wy + 59);

      // Dual Vertical M vs S RMS Bar Meters
      const barTop = wy + 72;
      const barH = Math.max(36, wh - 128);
      const barW2 = 18;
      const mBarX = mx + meterW * 0.34 - barW2 * 0.5;
      const sBarX = mx + meterW * 0.66 - barW2 * 0.5;
      for (const [bx, val, col, lbl] of [
        [mBarX, Math.min(1, this.midRms * 1.45), '#38bdf8', 'M'],
        [sBarX, Math.min(1, this.sideRms * 1.75), '#ec4899', 'S'],
      ]) {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.10)';
        ctx.beginPath(); ctx.roundRect(bx, barTop, barW2, barH, 3); ctx.fill();
        const segs = 12;
        const lit = Math.round(val * segs);
        const segStep = (barH - 4) / segs;
        for (let s = 0; s < segs; s++) {
          const sy = barTop + barH - 2 - (s + 1) * segStep;
          ctx.fillStyle = s < lit ? (s >= 10 ? '#fde047' : col) : 'rgba(255,255,255,0.06)';
          ctx.fillRect(bx + 2, sy + 1, barW2 - 4, Math.max(2, segStep - 2));
        }
        ctx.font = `700 8.5px ${MONO_FONT}`;
        ctx.fillStyle = col;
        ctx.fillText(lbl, bx + barW2 * 0.5, barTop + barH + 12);
      }

      // Bottom Calibrated Stereo Phase Correlation Meter (-1 .. 0 .. +1)
      const cX = mx + 14, cW = meterW - 28, cY = wy + wh - 24;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.beginPath(); ctx.roundRect(cX, cY, cW, 8, 4); ctx.fill();
      const corrU = (this.stereoCorr + 1) * 0.5;
      const corrCol = this.stereoCorr > 0.25 ? '#22c55e' : this.stereoCorr > -0.1 ? '#f59e0b' : '#ef4444';
      const midCX = cX + cW * 0.5;
      const indX = cX + corrU * cW;
      ctx.fillStyle = `${corrCol}66`;
      ctx.fillRect(Math.min(midCX, indX), cY + 1, Math.abs(indX - midCX), 6);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(indX, cY + 4, 4, 0, Math.PI * 2); ctx.fill();
      ctx.font = `700 7.5px ${MONO_FONT}`;
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'left'; ctx.fillText('-1', cX, cY - 4);
      ctx.textAlign = 'center'; ctx.fillStyle = corrCol;
      ctx.fillText(`Φ ${this.stereoCorr >= 0 ? '+' : ''}${this.stereoCorr.toFixed(2)}`, midCX, cY - 4);
      ctx.textAlign = 'right'; ctx.fillStyle = '#94a3b8'; ctx.fillText('+1', cX + cW, cY - 4);
      drawOpticalGlassOverlay(ctx, mx, wy, meterW, wh, 6, 0.08);

      // 6 Machined Obsidian Rotary Encoders driven by live Mid/Side levels
      const labs = ['MID LO', 'MID HI', 'SIDE LO', 'SIDE AIR', 'ELLIPTIC', 'WIDTH %'];
      const kVals = [
        0.42 + this.bass * 0.45,
        0.44 + this.midRms * 0.48,
        0.38 + this.sideRms * 0.50,
        0.46 + this.high * 0.44,
        0.34 + this.bass * 0.25,
        Math.min(0.95, 0.28 + (widthPct / 200) * 0.65),
      ];
      const kr = calcKr(6);
      for (let i = 0; i < 6; i++) {
        this._drawKnob(ctx, wx + (ww / 6) * (i + 0.5), knobY, kr, kVals[i], i < 2 ? '#38bdf8' : '#ec4899', labs[i], 'dark', false);
      }
    } else {
      // ATMOS 7.1.4 SPATIAL OBJECT BED & HEIGHT METER
      ctx.save();
      ctx.fillStyle = '#04070e';
      ctx.beginPath(); ctx.roundRect(wx, wy, ww, wh, 6); ctx.fill();
      ctx.clip();

      const cx = wx + ww * 0.24, cy = wy + wh * 0.51, rr = Math.min(ww * 0.19, wh * 0.40);
      // Spatial dome grid rings & listener crosshairs
      ctx.strokeStyle = 'rgba(6, 182, 212, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx - rr * 1.15, cy); ctx.lineTo(cx + rr * 1.15, cy); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx, cy - rr * 1.15); ctx.lineTo(cx, cy + rr * 1.15); ctx.stroke();
      ctx.strokeStyle = 'rgba(6, 182, 212, 0.34)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.arc(cx, cy, rr * 0.54, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);

      // Orbiting 3D Atmos audio object beds
      for (let o = 0; o < 3; o++) {
        const oa = this.time * (0.85 + o * 0.32) + o * 2.1;
        const orad = rr * (0.35 + 0.42 * Math.sin(this.time * 0.6 + o));
        const ox = cx + Math.cos(oa) * orad;
        const oy = cy + Math.sin(oa) * orad;
        const oLv = this.bands[(o * 9 + 2) % 32];
        const og = ctx.createRadialGradient(ox, oy, 1, ox, oy, 12 + oLv * 14);
        og.addColorStop(0, '#ffffff');
        og.addColorStop(0.35, o === 0 ? '#22d3ee' : o === 1 ? '#a855f7' : '#34d399');
        og.addColorStop(1, 'rgba(6,182,212,0)');
        ctx.fillStyle = og;
        ctx.beginPath(); ctx.arc(ox, oy, 12 + oLv * 14, 0, Math.PI * 2); ctx.fill();
      }

      const spkNames = ['L', 'R', 'C', 'LFE', 'Ls', 'Rs', 'Lrs', 'Rrs', 'Ltf', 'Rtf', 'Ltr', 'Rtr'];
      const spkAngles = [-135, -45, -90, -72, 180, 0, 135, 45, -125, -55, 125, 55];
      for (let i = 0; i < spkAngles.length; i++) {
        const a = (spkAngles[i] * Math.PI) / 180;
        const rad = i >= 8 ? rr * 0.54 : i === 3 ? rr * 0.25 : rr;
        const sx = cx + Math.cos(a) * rad, sy = cy + Math.sin(a) * rad;
        const lv = this.bands[(i * 2 + 1) % 32];
        const sg = ctx.createRadialGradient(sx, sy, 1, sx, sy, 6 + lv * 14);
        sg.addColorStop(0, '#ecfeff');
        sg.addColorStop(0.45, i >= 8 ? '#a855f7' : '#06b6d4');
        sg.addColorStop(1, 'rgba(6, 182, 212, 0)');
        ctx.fillStyle = sg;
        ctx.beginPath(); ctx.arc(sx, sy, 6 + lv * 14, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath(); ctx.arc(sx, sy, 2.5, 0, Math.PI * 2); ctx.fill();
      }

      // 12-Channel Segmented LED Peak-Hold Bed & Height Meters
      const meterX = wx + ww * 0.46;
      const meterW2 = ww * 0.51;
      const bw = meterW2 / 12;
      const segs = 14;
      const mTop = wy + 24;
      const mH = wh - 48;
      const segStep = mH / segs;

      ctx.font = `700 8.5px ${MONO_FONT}`;
      ctx.fillStyle = '#67e8f9';
      ctx.textAlign = 'left';
      ctx.fillText('7.1.4 BED & HEIGHT OBJECT METERS (dBFS)', meterX + 2, wy + 15);

      for (let i = 0; i < 12; i++) {
        const lv = this.bands[(i * 2 + 1) % 32];
        const pk = this.peaks[(i * 2 + 1) % 32];
        const bx = meterX + i * bw + 3;
        const colW = Math.max(4, bw - 6);
        const lit = Math.round(lv * segs);
        const pkSeg = Math.min(segs - 1, Math.round(pk * segs));
        for (let s = 0; s < segs; s++) {
          const sy = mTop + mH - (s + 1) * segStep;
          const isPk = s === pkSeg && pk > 0.04;
          if (isPk) {
            ctx.fillStyle = '#ffffff';
          } else if (s < lit) {
            ctx.fillStyle = s >= segs - 2 ? '#f43f5e' : s >= segs - 4 ? '#facc15' : i >= 8 ? '#a855f7' : '#06b6d4';
          } else {
            ctx.fillStyle = 'rgba(148, 163, 184, 0.09)';
          }
          ctx.fillRect(bx, sy + 1, colW, Math.max(2, segStep - 2.5));
        }
        ctx.font = `700 8px ${MONO_FONT}`;
        ctx.fillStyle = i >= 8 ? '#c084fc' : '#94a3b8';
        ctx.textAlign = 'center';
        ctx.fillText(spkNames[i], bx + colW * 0.5, wy + wh - 8);
      }
      ctx.restore();
      drawOpticalGlassOverlay(ctx, wx, wy, ww, wh, 6, 0.08);
      const labs = ['LCR BED', 'SURR BED', 'TOP FRONT', 'TOP REAR', 'LFE TRIM', 'DIVERGENCE'];
      const kr = calcKr(6);
      for (let i = 0; i < 6; i++) {
        this._drawKnob(ctx, wx + (ww / 6) * (i + 0.5), knobY, kr, 0.25 + this.bands[i * 5] * 0.7, '#06b6d4', labs[i], 'dark', false);
      }
    }

    if (this.vfdSubMode === 1 || this.vfdSubMode === 2) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(wx, wy, ww, wh, 6);
      ctx.clip();
      ctx.globalCompositeOperation = 'lighter';
      const lg = ctx.createRadialGradient(wx + ww * 0.5, wy + wh * 0.5, 8, wx + ww * 0.5, wy + wh * 0.5, ww * 0.55);
      lg.addColorStop(0, this.vfdSubMode === 1
        ? `rgba(255, 162, 64, ${(0.12 + this.energy * 0.08).toFixed(3)})`
        : `rgba(56, 208, 255, ${(0.12 + this.energy * 0.08).toFixed(3)})`);
      lg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = lg;
      ctx.fillRect(wx, wy, ww, wh);
      ctx.restore();
    }
  }
}
