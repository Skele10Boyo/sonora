// Sonora — Living Art Creative Visualizers (Bioluminescent Jellyfish, Celestial Astrolabe,
// Sumi-e Kintsugi Waves, and Gothic Stained-Glass Cathedral Rose)
// Zero per-frame typed-array/gradient/string allocations, delta-time physics, and strictly monotonic silence decay.

import { buildSonoraGrainTile } from './alien-decks.js';

const ART_JELLY_PALETTES = [
  {
    name: 'ABYSSAL CYAN',
    bgTop: '#02101e', bgMid: '#032038', bgBot: '#010a14',
    ray: '#22d3ee', wave: '#67e8f9', plankton: '#a5f3fc',
    jellies: [
      ['#22d3ee', '#a5f3fc', '#0ea5e9'],
      ['#34d399', '#a7f3d0', '#06b6d4'],
      ['#38bdf8', '#bae6fd', '#6366f1'],
      ['#2dd4bf', '#99f6e4', '#0284c7'],
      ['#67e8f9', '#ecfeff', '#0891b2'],
    ],
  },
  {
    name: 'TWILIGHT VIOLET',
    bgTop: '#08071a', bgMid: '#170f38', bgBot: '#050410',
    ray: '#c084fc', wave: '#f472b6', plankton: '#e9d5ff',
    jellies: [
      ['#c084fc', '#f3e8ff', '#7c3aed'],
      ['#f472b6', '#fce7f3', '#db2777'],
      ['#818cf8', '#e0e7ff', '#4f46e5'],
      ['#e879f9', '#fae8ff', '#a21caf'],
      ['#38bdf8', '#e0f2fe', '#7c3aed'],
    ],
  },
  {
    name: 'SOLAR MEDUSA',
    bgTop: '#12080a', bgMid: '#281018', bgBot: '#080406',
    ray: '#fb923c', wave: '#fde047', plankton: '#fed7aa',
    jellies: [
      ['#fb923c', '#ffedd5', '#ea580c'],
      ['#fbbf24', '#fef3c7', '#d97706'],
      ['#fb7185', '#ffe4e6', '#e11d48'],
      ['#f59e0b', '#fef9c3', '#b45309'],
      ['#f43f5e', '#fecdd3', '#9f1239'],
    ],
  },
];

const ART_JELLY_CFG = [
  // [u0, v0, fx, fy, ph, scale, specOff]
  [0.24, 0.34, 0.23, 0.17, 0.4, 1.04, 0],
  [0.74, 0.28, 0.19, 0.22, 1.9, 0.92, 6],
  [0.50, 0.48, 0.21, 0.15, 3.3, 1.16, 12],
  [0.16, 0.62, 0.26, 0.19, 4.7, 0.72, 18],
  [0.83, 0.58, 0.18, 0.24, 5.5, 0.78, 24],
];

const ART_ASTRO_PALETTES = [
  {
    name: 'ROYAL BRASS',
    bg0: '#0a1226', bg1: '#050814', bg2: '#020308',
    metal: '#d4a34a', metalHi: '#fde68a', metalDark: '#6b4a16',
    corona: '#fbbf24', coronaCore: '#fffbeb', jewel: '#e11d48',
    planets: ['#38bdf8', '#fb923c', '#34d399', '#fbbf24', '#c084fc', '#22d3ee', '#f472b6'],
    chord: '#7dd3fc', ink: '#fde68a',
  },
  {
    name: 'OBSIDIAN SILVER',
    bg0: '#0d1522', bg1: '#060a12', bg2: '#020408',
    metal: '#94a3b8', metalHi: '#f1f5f9', metalDark: '#334155',
    corona: '#38bdf8', coronaCore: '#f0f9ff', jewel: '#06b6d4',
    planets: ['#7dd3fc', '#a5f3fc', '#818cf8', '#cbd5e1', '#2dd4bf', '#38bdf8', '#e2e8f0'],
    chord: '#67e8f9', ink: '#e2e8f0',
  },
  {
    name: 'CRIMSON ECLIPSE',
    bg0: '#1c0912', bg1: '#0c0408', bg2: '#040204',
    metal: '#e11d48', metalHi: '#fecdd3', metalDark: '#500724',
    corona: '#fb7185', coronaCore: '#fff1f2', jewel: '#fbbf24',
    planets: ['#fda4af', '#fb923c', '#f43f5e', '#fde047', '#c084fc', '#fb7185', '#fed7aa'],
    chord: '#fda4af', ink: '#ffe4e6',
  },
];

const ART_ASTRO_PLANET_BANDS = [2, 8, 16, 25, 35, 46, 56];
const ART_ASTRO_ORBIT_FRAC = [0.36, 0.45, 0.54, 0.63, 0.72, 0.81, 0.90];
const ART_ASTRO_SPEEDS = [0.62, -0.44, 0.34, -0.25, 0.19, -0.14, 0.10];

const ART_KINTSUGI_PALETTES = [
  {
    name: 'BLACK LACQUER',
    bg0: '#0b0c10', bg1: '#151820', sun: '#f59e0b', sunRim: '#fde68a',
    seal: '#dc2626', sealInk: '#fef2f2',
    ridges: ['#1d222e', '#171b24', '#11141b', '#0b0d13', '#050609'],
    crest: 'rgba(226, 232, 240, 0.42)', gold: '#eab308', goldHot: '#fef08a',
    petal: '#f97316', speck: '#fde047', text: '#e2e8f0', darkPaper: true,
  },
  {
    name: 'WASHI PARCHMENT',
    bg0: '#f4ecd8', bg1: '#e4d5b7', sun: '#dc2626', sunRim: '#fca5a5',
    seal: '#b91c1c', sealInk: '#fff7ed',
    ridges: ['#b8b2a6', '#8d887e', '#5d5a53', '#363430', '#18181b'],
    crest: 'rgba(255, 255, 255, 0.68)', gold: '#d97706', goldHot: '#fef08a',
    petal: '#e11d48', speck: '#d97706', text: '#1e293b', darkPaper: false,
  },
  {
    name: 'INDIGO UKIYO',
    bg0: '#0c1c36', bg1: '#071122', sun: '#f43f5e', sunRim: '#fda4af',
    seal: '#e11d48', sealInk: '#fff1f2',
    ridges: ['#1e3a5f', '#172e4d', '#11223b', '#0a1628', '#050c17'],
    crest: 'rgba(241, 245, 249, 0.72)', gold: '#fbbf24', goldHot: '#fef9c3',
    petal: '#fb7185', speck: '#fde047', text: '#f1f5f9', darkPaper: true,
  },
];

// 12 pre-computed organic porcelain fracture seams in normalized [0..1] screen coords (zero runtime alloc)
const ART_SEAM_PATHS = [
  [0.08, 0.14, 0.16, 0.24, 0.21, 0.36, 0.29, 0.44, 0.26, 0.56],
  [0.21, 0.36, 0.14, 0.43, 0.09, 0.52],
  [0.29, 0.44, 0.38, 0.49, 0.46, 0.45, 0.53, 0.51],
  [0.42, 0.08, 0.45, 0.20, 0.51, 0.29, 0.48, 0.39, 0.53, 0.51],
  [0.51, 0.29, 0.60, 0.25, 0.68, 0.31],
  [0.53, 0.51, 0.61, 0.58, 0.69, 0.54, 0.79, 0.61, 0.88, 0.57],
  [0.61, 0.58, 0.58, 0.70, 0.64, 0.80, 0.59, 0.90],
  [0.92, 0.16, 0.83, 0.26, 0.77, 0.38, 0.82, 0.48, 0.79, 0.61],
  [0.77, 0.38, 0.69, 0.42, 0.63, 0.49],
  [0.14, 0.86, 0.23, 0.76, 0.33, 0.72, 0.41, 0.63, 0.48, 0.56],
  [0.33, 0.72, 0.38, 0.83, 0.35, 0.92],
  [0.86, 0.88, 0.78, 0.77, 0.72, 0.70, 0.69, 0.54],
];

const ART_ROSE_PALETTES = [
  {
    name: 'NOTRE-DAME JEWEL',
    stone0: '#16141b', stone1: '#08070b', beam: '#fde68a',
    glass: ['#ef4444', '#3b82f6', '#fbbf24', '#10b981', '#a855f7', '#06b6d4'],
    core: '#fde047', lead: '#08090d', stoneRim: '#3f3b47',
  },
  {
    name: 'TIFFANY AURORA',
    stone0: '#0e1720', stone1: '#05090e', beam: '#a5f3fc',
    glass: ['#2dd4bf', '#38bdf8', '#a7f3d0', '#818cf8', '#f472b6', '#67e8f9'],
    core: '#67e8f9', lead: '#060a10', stoneRim: '#334155',
  },
  {
    name: 'AMBER SANCTUARY',
    stone0: '#1a120c', stone1: '#090604', beam: '#fed7aa',
    glass: ['#f59e0b', '#fb923c', '#ef4444', '#fde047', '#ec4899', '#fbbf24'],
    core: '#fef08a', lead: '#0b0705', stoneRim: '#44362b',
  },
];

export class CreativeVizEngine {
  constructor() {
    this._dt = 1 / 60;
    this._time = 0;
    this.isLight = false;
    this.showEqLine = true;
    this.accentColor = null;
    this._grads = new Map();
    this._gradDims = '';
    this._paperPat = null;
    this._paperDark = null;

    this._offX = 0;
    this._offY = 0;
    this._scale = 1;
    this.onAction = null;

    this.jellyPalIdx = 0;
    this.astroPalIdx = 0;
    this.kintsugiPalIdx = 0;
    this.rosePalIdx = 0;

    this.hits = Array.from({ length: 16 }, () => ({
      x: 0, y: 0, w: 0, h: 0, action: '', param: 0,
    }));
    this.hitCount = 0;
    this.hoverIdx = -1;

    // Normalized spectrum buffers with strictly monotonic silence decay
    this._jellySpec = new Float32Array(32);
    this._jellyPeaks = new Float32Array(32);
    this._astroSpec = new Float32Array(64);
    this._inkSpec = new Float32Array(64);
    this._kintsugiGlow = new Float32Array(12);
    this._roseSpec = new Float32Array(60);

    // Jellyfish swimmers smoothed motion scalars
    this._jPulse = 0;
    this._jSwimPhase = 0;
    this._astroCore = 0;
    this._astroBal = 0;
    this._sunPulse = 0;
    this._beamGlow = 0;

    // Jellyfish plankton (85 SOA) & bubbles (28 SOA)
    this._plankCount = 85;
    this._plankX = new Float32Array(85);
    this._plankY = new Float32Array(85);
    this._plankSpd = new Float32Array(85);
    this._plankSz = new Float32Array(85);
    for (let i = 0; i < 85; i++) {
      this._plankX[i] = (i * 0.6180339) % 1;
      this._plankY[i] = (i * 0.7548776 + 0.11) % 1;
      this._plankSpd[i] = 0.008 + ((i * 7) % 13) * 0.0014;
      this._plankSz[i] = 1.0 + (i % 4) * 0.55;
    }

    this._bubCount = 28;
    this._bubX = new Float32Array(28);
    this._bubY = new Float32Array(28);
    this._bubSpd = new Float32Array(28);
    this._bubSz = new Float32Array(28);
    for (let i = 0; i < 28; i++) {
      this._bubX[i] = (i * 0.3712 + 0.09) % 1;
      this._bubY[i] = (i * 0.5319 + 0.17) % 1;
      this._bubSpd[i] = 0.025 + ((i * 5) % 9) * 0.004;
      this._bubSz[i] = 2.4 + (i % 5) * 1.1;
    }

    // Astrolabe stars (110 SOA) & rotating planet phases
    this._starCount = 110;
    this._starX = new Float32Array(110);
    this._starY = new Float32Array(110);
    this._starSz = new Float32Array(110);
    this._starPh = new Float32Array(110);
    for (let i = 0; i < 110; i++) {
      this._starX[i] = (i * 0.75487766 + 0.07) % 1;
      this._starY[i] = (i * 0.56984029 + 0.23) % 1;
      this._starSz[i] = (i % 9 === 0) ? 2.2 : (i % 3 === 0 ? 1.5 : 0.95);
      this._starPh[i] = i * 1.37;
    }
    this._planetAngles = new Float32Array(7);
    for (let i = 0; i < 7; i++) this._planetAngles[i] = i * 0.93;
    this._planetX = new Float32Array(7);
    this._planetY = new Float32Array(7);

    // Kintsugi drifting petals & gold-leaf specks (32 SOA)
    this._leafCount = 32;
    this._leafX = new Float32Array(32);
    this._leafY = new Float32Array(32);
    this._leafSpd = new Float32Array(32);
    this._leafPh = new Float32Array(32);
    for (let i = 0; i < 32; i++) {
      this._leafX[i] = (i * 0.4317 + 0.05) % 1;
      this._leafY[i] = (i * 0.6913 + 0.08) % 1;
      this._leafSpd[i] = 0.015 + (i % 7) * 0.003;
      this._leafPh[i] = i * 0.85;
    }

    // Cathedral floating golden dust motes (56 SOA)
    this._moteCount = 56;
    this._moteX = new Float32Array(56);
    this._moteY = new Float32Array(56);
    this._motePh = new Float32Array(56);
    for (let i = 0; i < 56; i++) {
      this._moteX[i] = (i * 0.6180339 + 0.04) % 1;
      this._moteY[i] = (i * 0.381966 + 0.12) % 1;
      this._motePh[i] = i * 0.71;
    }
  }

  reset() {
    this._jellySpec.fill(0);
    this._astroSpec.fill(0);
    this._inkSpec.fill(0);
    this._kintsugiGlow.fill(0);
    this._roseSpec.fill(0);
    this._jPulse = 0;
    this._astroCore = 0;
    this._astroBal = 0;
    this._sunPulse = 0;
    this._beamGlow = 0;
    this.hitCount = 0;
    this.hoverIdx = -1;
  }

  releaseCaches() {
    this._grads.clear();
    this._gradDims = '';
    this._paperPat = null;
    this._paperDark = null;
    this.reset();
  }

  setTheme(isLight) {
    this.isLight = !!isLight;
    this._grads.clear();
  }

  setAccentColor(ac) {
    this.accentColor = ac || null;
    this._grads.clear();
  }

  _lgrad(ctx, key, x0, y0, x1, y1, stops) {
    let g = this._grads.get(key);
    if (!g) {
      g = ctx.createLinearGradient(x0, y0, x1, y1);
      for (let i = 0; i < stops.length; i += 2) g.addColorStop(stops[i], stops[i + 1]);
      this._grads.set(key, g);
    }
    return g;
  }

  _rgrad(ctx, key, x0, y0, r0, x1, y1, r1, stops) {
    let g = this._grads.get(key);
    if (!g) {
      g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
      for (let i = 0; i < stops.length; i += 2) g.addColorStop(stops[i], stops[i + 1]);
      this._grads.set(key, g);
    }
    return g;
  }

  _addHit(x, y, w, h, action, param = 0) {
    if (this.hitCount >= this.hits.length) return;
    const o = this.hits[this.hitCount++];
    o.x = x; o.y = y; o.w = w; o.h = h;
    o.action = action; o.param = param;
  }

  _toX(px) { return (px - this._offX) / (this._scale || 1); }
  _toY(py) { return (py - this._offY) / (this._scale || 1); }

  _findHit(dx, dy) {
    for (let i = this.hitCount - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (dx >= h.x && dx <= h.x + h.w && dy >= h.y && dy <= h.y + h.h) return i;
    }
    return -1;
  }

  handlePointerMove(px, py) {
    this.hoverIdx = this._findHit(this._toX(px), this._toY(py));
    return this.hoverIdx >= 0;
  }

  handlePointerDown(px, py) {
    const idx = this._findHit(this._toX(px), this._toY(py));
    if (idx < 0) return false;
    const h = this.hits[idx];
    if (h.action === 'jellyPal') {
      this.jellyPalIdx = h.param % ART_JELLY_PALETTES.length;
      this.onAction?.('toast', `Abyssal Biome: ${ART_JELLY_PALETTES[this.jellyPalIdx].name}`);
      return true;
    }
    if (h.action === 'astroPal') {
      this.astroPalIdx = h.param % ART_ASTRO_PALETTES.length;
      this.onAction?.('toast', `Astrolabe Finish: ${ART_ASTRO_PALETTES[this.astroPalIdx].name}`);
      return true;
    }
    if (h.action === 'kintsugiPal') {
      this.kintsugiPalIdx = h.param % ART_KINTSUGI_PALETTES.length;
      this.onAction?.('toast', `Kintsugi Edition: ${ART_KINTSUGI_PALETTES[this.kintsugiPalIdx].name}`);
      return true;
    }
    if (h.action === 'rosePal') {
      this.rosePalIdx = h.param % ART_ROSE_PALETTES.length;
      this.onAction?.('toast', `Rose Glass: ${ART_ROSE_PALETTES[this.rosePalIdx].name}`);
      return true;
    }
    this.onAction?.(h.action, h.param);
    return true;
  }

  // Strictly monotonic attack/release spectrum tracker gated on rmsLin
  _updateSpec(arr, data, minHz, maxHz, attRate = 22, relRate = 16) {
    const N = arr.length;
    const active = (data.rmsLin || 0) > 0.00012;
    const attA = 1 - Math.exp(-this._dt * attRate);
    const relA = 1 - Math.exp(-this._dt * relRate);
    const sFloat = active ? data.specSmooth : null;
    const f = active ? data.freqMain : null;
    const nBins = sFloat ? sFloat.length : (f ? f.length : 1024);
    const binHz = ((data.sampleRate || 48000) * 0.5) / Math.max(1, nBins);
    const minLog = Math.log10(minHz);
    const spanLog = Math.log10(maxHz) - minLog;
    const inv255 = 1 / 255;

    for (let i = 0; i < N; i++) {
      let tgt = 0;
      if (active) {
        const f0 = Math.pow(10, minLog + (i / N) * spanLog);
        const f1 = Math.pow(10, minLog + ((i + 1) / N) * spanLog);
        const b0 = Math.min(nBins - 1, Math.max(1, (f0 / binHz) | 0));
        const b1 = Math.min(nBins - 1, Math.max(b0, (f1 / binHz) | 0));
        let pk = 0, sum = 0, cnt = 0;
        for (let b = b0; b <= b1; b++) {
          const v = sFloat ? sFloat[b] : f[b] * inv255;
          if (v > pk) pk = v;
          sum += v;
          cnt++;
        }
        const tilt = 1.0 + (i / N) * 0.35;
        let rawT = cnt ? (pk * 0.68 + (sum / cnt) * 0.32) * tilt : 0;
        if (rawT > 0.82) rawT = 0.82 + 0.18 * Math.tanh((rawT - 0.82) * 2.5);
        tgt = rawT;
      }
      const prev = arr[i];
      let next = prev + (tgt - prev) * (tgt > prev ? attA : relA);
      if (!active && next > prev) next = prev;
      if (next < 0.002) next = 0;
      arr[i] = next;
    }
  }

  _drawBottomPills(ctx, w, h, list, activeIdx, action, accentHex, lightMode) {
    const pillW = 134;
    const pillH = 24;
    const gap = 8;
    const totalW = list.length * pillW + (list.length - 1) * gap;
    const startX = w * 0.5 - totalW * 0.5;
    const py = h - 42;
    ctx.font = '700 9.5px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < list.length; i++) {
      const px = startX + i * (pillW + gap);
      const lit = i === activeIdx;
      this._addHit(px, py, pillW, pillH, action, i);
      ctx.fillStyle = lightMode ? 'rgba(241, 245, 249, 0.84)' : 'rgba(8, 13, 24, 0.78)';
      ctx.beginPath();
      ctx.roundRect(px, py, pillW, pillH, 12);
      ctx.fill();
      if (lit) {
        ctx.save();
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = accentHex;
        ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = lit ? accentHex : (lightMode ? 'rgba(15, 23, 42, 0.20)' : 'rgba(255, 255, 255, 0.22)');
      ctx.lineWidth = lit ? 1.5 : 1;
      ctx.stroke();
      ctx.fillStyle = lit ? (lightMode ? '#0f172a' : '#ffffff') : (lightMode ? '#334155' : 'rgba(218, 232, 248, 0.86)');
      ctx.fillText(list[i].name, px + pillW * 0.5, py + pillH * 0.5 + 0.5);
    }
    ctx.textBaseline = 'alphabetic';
  }

  render(ctx, w, h, mode, data, trackTitle, dt) {
    this._dt = Math.min(0.05, Math.max(0.001, dt || (1 / 60)));
    this._time += this._dt;
    this.hitCount = 0;
    this._offX = 0;
    this._offY = 0;
    this._scale = 1;
    const dk = `${w}x${h}`;
    if (this._gradDims !== dk) { this._gradDims = dk; this._grads.clear(); }

    if (mode === 'art-jellyfish') this._drawJellyfish(ctx, w, h, data);
    else if (mode === 'art-astrolabe') this._drawAstrolabe(ctx, w, h, data);
    else if (mode === 'art-kintsugi') this._drawKintsugi(ctx, w, h, data);
    else if (mode === 'art-cathedral') this._drawCathedral(ctx, w, h, data);
  }

  /* ========================================================================
     1. BIOLUMINESCENT JELLYFISH DRIFT
     ======================================================================== */
  _drawJellyfish(ctx, w, h, data) {
    const pal = ART_JELLY_PALETTES[this.jellyPalIdx];
    const ac = this.accentColor;
    const t = this._time;
    const active = (data.rmsLin || 0) > 0.00012;
    this._updateSpec(this._jellySpec, data, 32, 14000, 24, 15);

    const pkDecay = Math.exp(-this._dt * 2.2);
    for (let i = 0; i < this._jellySpec.length; i++) {
      const sv = this._jellySpec[i];
      this._jellyPeaks[i] = sv > this._jellyPeaks[i] ? sv : Math.max(sv, this._jellyPeaks[i] * pkDecay);
    }

    const pTgt = active ? Math.min(1, data.bass * 1.35 + (data.rmsLin || 0) * 0.85) : 0;
    this._jPulse += (pTgt - this._jPulse) * (1 - Math.exp(-this._dt * (pTgt > this._jPulse ? 18 : 14)));
    if (this._jPulse < 0.002) this._jPulse = 0;
    this._jSwimPhase += this._dt * (0.9 + this._jPulse * 1.95);
    const swimT = this._jSwimPhase;

    // 1. Deep Abyssal Pelagic Gradient
    const bg = this._lgrad(ctx, `jbg:${this.jellyPalIdx}:${w}x${h}`, 0, 0, 0, h, [
      0, pal.bgTop, 0.45, pal.bgMid, 1, pal.bgBot,
    ]);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // 2. Diagonal Volumetric Ocean Light Shafts
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const rayCol = ac ? ac.hex : pal.ray;
    for (let i = 0; i < 6; i++) {
      const rx = w * (0.08 + i * 0.17) + Math.sin(t * 0.35 + i * 1.3) * w * 0.04;
      const rw = w * (0.055 + (i % 3) * 0.028);
      ctx.globalAlpha = (0.036 + this._jPulse * 0.055) * (0.75 + 0.25 * Math.sin(t * 0.55 + i));
      ctx.fillStyle = rayCol;
      ctx.beginPath();
      ctx.moveTo(rx - rw * 0.4, 0);
      ctx.lineTo(rx + rw * 0.4, 0);
      ctx.lineTo(rx + rw * 1.85, h);
      ctx.lineTo(rx - rw * 0.1, h);
      ctx.closePath();
      ctx.fill();
    }

    // 3. Bioluminescent Plankton Dust & Bubbles
    ctx.fillStyle = ac ? ac.core : pal.plankton;
    const plankBoost = 1 + this._jPulse * 2.8;
    for (let i = 0; i < this._plankCount; i++) {
      this._plankX[i] = (this._plankX[i] + this._plankSpd[i] * 0.42 * this._dt) % 1;
      this._plankY[i] = (this._plankY[i] - this._plankSpd[i] * plankBoost * this._dt + 1) % 1;
      const tw = 0.28 + 0.58 * (0.5 + 0.5 * Math.sin(t * 2.1 + i * 0.8));
      ctx.globalAlpha = tw * (0.38 + (active ? Math.min(0.6, data.high * 0.6) : 0));
      ctx.beginPath();
      ctx.arc(this._plankX[i] * w, this._plankY[i] * h, this._plankSz[i] * (1 + this._jPulse * 0.45), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    for (let i = 0; i < this._bubCount; i++) {
      this._bubY[i] = (this._bubY[i] - this._bubSpd[i] * (1 + this._jPulse * 1.1) * this._dt + 1) % 1;
      const bx = this._bubX[i] * w + Math.sin(t * 1.2 + i * 1.7) * (8 + this._jPulse * 6);
      const by = this._bubY[i] * h;
      const br = this._bubSz[i];
      ctx.strokeStyle = 'rgba(210, 245, 255, 0.30)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.60)';
      ctx.beginPath();
      ctx.arc(bx - br * 0.35, by - br * 0.35, br * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Five Articulated Bioluminescent Jellyfish (Expressive Propulsion & Bell Surge)
    const minDim = Math.min(w, h);
    const bellBase = Math.max(28, minDim * 0.068);
    for (let j = 0; j < ART_JELLY_CFG.length; j++) {
      const cfg = ART_JELLY_CFG[j];
      const u0 = cfg[0], v0 = cfg[1], fx = cfg[2], fy = cfg[3], ph = cfg[4], sc = cfg[5], sOff = cfg[6];
      const bSpec = this._jellySpec[(sOff + 1) & 31];
      const hSpec = this._jellySpec[(sOff + 6) & 31];
      const vx = Math.cos(swimT * fx + ph) * fx * 0.095;
      const vy = Math.cos(swimT * fy + ph * 1.3) * fy * 0.085;
      const jx = (u0 + Math.sin(swimT * fx + ph) * 0.095) * w;
      const jy = (v0 + Math.sin(swimT * fy + ph * 1.3) * 0.085 - bSpec * 0.055) * h;
      const bank = Math.atan2(vx, 0.085 - vy * 0.35) * 0.65;
      const pulse = 0.5 + 0.5 * Math.sin(swimT * 1.7 + ph);
      const R = bellBase * sc * (0.86 + pulse * 0.16 + bSpec * 0.34);
      const domeH = R * (0.84 - pulse * 0.12 + bSpec * 0.22);
      const jPal = pal.jellies[j];
      const cMain = ac ? ac.hex : jPal[0];
      const cCore = ac ? ac.core : jPal[1];
      const cRim = ac ? ac.dark : jPal[2];

      ctx.save();
      ctx.translate(jx, jy);
      ctx.rotate(bank);

      // Soft abyssal halo around bell
      const haloR = bellBase * sc * (1.95 + bSpec * 0.65);
      const haloY = -bellBase * sc * 0.22;
      const halo = this._rgrad(ctx, `jh:${this.jellyPalIdx}:${j}:${ac ? ac.hex : ''}`, 0, haloY, 2, 0, haloY, haloR, [
        0, cCore, 0.35, cMain, 1, 'rgba(0,0,0,0)',
      ]);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.26 + bSpec * 0.45 + hSpec * 0.22;
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, -domeH * 0.25, haloR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Trailing Bioluminescent Tentacles (7 sleek undulating ribbons)
      for (let ti = 0; ti < 7; ti++) {
        const uT = (ti - 3) / 3;
        const tx0 = uT * R * 0.78;
        const ty0 = 2;
        const tLen = R * (2.65 + (ti % 3) * 0.68 + bSpec * 0.45);
        const band = this._jellySpec[(sOff + ti) & 31];
        ctx.strokeStyle = ti % 2 === 0 ? cMain : cCore;
        ctx.lineWidth = ti === 3 ? 2.2 : 1.4;
        ctx.globalAlpha = 0.46 + band * 0.52;
        ctx.beginPath();
        ctx.moveTo(tx0, ty0);
        for (let seg = 1; seg <= 14; seg++) {
          const fSeg = seg / 14;
          const sway = Math.sin(swimT * 2.8 - fSeg * 4.4 + ph + ti * 0.7) * (8 + band * 28) * fSeg;
          const px = tx0 * (1 - fSeg * 0.22) + sway + Math.sin(bank) * fSeg * 12;
          const py = ty0 + fSeg * tLen;
          ctx.lineTo(px, py);
        }
        ctx.stroke();
      }

      // 3 Central Frilly Oral Arms (lacy ribbon core)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let oa = -1; oa <= 1; oa++) {
        const band = this._jellySpec[(sOff + 4 + oa + 1) & 31];
        ctx.strokeStyle = cCore;
        ctx.lineWidth = 2.6 + band * 2.1;
        ctx.globalAlpha = 0.42 + band * 0.52;
        ctx.beginPath();
        ctx.moveTo(oa * R * 0.18, 0);
        for (let s = 1; s <= 12; s++) {
          const fs = s / 12;
          const ox = oa * R * 0.18 + Math.sin(swimT * 3.4 - fs * 5.2 + oa + ph) * (6 + band * 16) * fs;
          ctx.lineTo(ox, fs * R * (1.95 + band * 0.35));
        }
        ctx.stroke();
      }
      ctx.restore();

      // Translucent Scalloped Bell Dome
      ctx.globalAlpha = 0.80;
      ctx.fillStyle = cRim;
      ctx.beginPath();
      ctx.moveTo(-R, 0);
      ctx.bezierCurveTo(-R * 1.02, -domeH * 1.32, R * 1.02, -domeH * 1.32, R, 0);
      for (let scI = 7; scI >= 0; scI--) {
        const aX = -R + ((scI + 0.5) / 8) * (R * 2);
        const eX = -R + (scI / 8) * (R * 2);
        ctx.quadraticCurveTo(aX, 5.5 + pulse * 3.5 + bSpec * 3, eX, 0);
      }
      ctx.closePath();
      ctx.fill();

      // Organic Mesoglea Pigment Mottling & Fine Radial Bell Striations
      ctx.save();
      ctx.clip();
      ctx.fillStyle = cCore;
      for (let sp = 0; sp < 5; sp++) {
        const bx = (sp - 2) * R * 0.32 + Math.sin(sp * 2.1 + ph) * R * 0.08;
        const by = -domeH * (0.34 + (sp % 3) * 0.16);
        ctx.globalAlpha = 0.14 + bSpec * 0.18;
        ctx.beginPath();
        ctx.ellipse(bx, by, R * 0.14, domeH * 0.09, sp * 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = cMain;
      ctx.lineWidth = 0.7;
      ctx.globalAlpha = 0.24 + bSpec * 0.2;
      for (let rs = -6; rs <= 6; rs++) {
        const fu = rs / 6.5;
        ctx.beginPath();
        ctx.moveTo(0, -domeH * 0.94);
        ctx.quadraticCurveTo(fu * R * 0.7, -domeH * 0.45, fu * R * 0.96, 1);
        ctx.stroke();
      }
      ctx.restore();

      // Luminous Dome Top Membrane & Inner Radial Ribs
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.48 + bSpec * 0.42;
      ctx.fillStyle = cMain;
      ctx.beginPath();
      ctx.moveTo(-R * 0.84, -2);
      ctx.bezierCurveTo(-R * 0.84, -domeH * 1.15, R * 0.84, -domeH * 1.15, R * 0.84, -2);
      ctx.quadraticCurveTo(0, 3, -R * 0.84, -2);
      ctx.fill();

      // 8 Comb-Row Cilia Meridian Sparkles
      ctx.strokeStyle = cCore;
      for (let m = -3; m <= 3; m++) {
        const fm = m / 3.5;
        const mBand = this._jellySpec[(sOff + Math.abs(m) * 2) & 31];
        ctx.lineWidth = 1.1 + mBand * 1.6;
        ctx.globalAlpha = 0.32 + mBand * 0.68;
        ctx.beginPath();
        ctx.moveTo(0, -domeH * 0.88);
        ctx.quadraticCurveTo(fm * R * 0.72, -domeH * 0.48, fm * R * 0.92, -1);
        ctx.stroke();
      }

      // Inner Glowing Gonad Horseshoe Nucleus
      ctx.globalAlpha = 0.74 + bSpec * 0.26;
      ctx.fillStyle = cCore;
      for (let gIdx = -1; gIdx <= 1; gIdx += 2) {
        ctx.beginPath();
        ctx.ellipse(gIdx * R * 0.24, -domeH * 0.42, R * 0.14, domeH * 0.11, gIdx * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Crisp Glowing Rim Outline
      ctx.globalAlpha = 0.90;
      ctx.strokeStyle = cCore;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-R, 0);
      ctx.bezierCurveTo(-R * 1.02, -domeH * 1.32, R * 1.02, -domeH * 1.32, R, 0);
      ctx.stroke();

      ctx.restore();
    }

    // 4b. Abyssal Marine Snow & Suspended Deep-Sea Detritus
    ctx.save();
    ctx.fillStyle = pal.plankton;
    for (let ms = 0; ms < 34; ms++) {
      const mx = (((ms * 0.6180339 + t * (0.008 + (ms % 4) * 0.003)) % 1) + Math.sin(t * 0.7 + ms) * 0.015) * w;
      const my = (((ms * 0.381966 + t * (0.014 + (ms % 5) * 0.004)) % 1)) * h * 0.86;
      const mRad = 0.75 + (ms % 3) * 0.55;
      ctx.globalAlpha = 0.14 + 0.18 * (0.5 + 0.5 * Math.sin(t * 1.6 + ms * 1.9));
      ctx.beginPath();
      ctx.arc(mx, my, mRad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 5. Benthic Abyssal Spectrum EQ (Expressive 34% Height + Curtain Fill + Peak Pearls + Reflection)
    if (this.showEqLine) {
    const wY = h * 0.89;
    const xPad = w * 0.06;
    const spanW = w - xPad * 2;
    const maxA = h * 0.34;
    const N = this._jellySpec.length;
    const wCol = ac ? ac.core : pal.wave;
    const wMain = ac ? ac.hex : pal.ray;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Bioluminescent abyssal reflection curve below wY
    ctx.strokeStyle = wCol;
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = 0.26;
    ctx.beginPath();
    ctx.moveTo(xPad, wY);
    for (let i = 1; i < N; i++) {
      const px = xPad + ((i - 1) / (N - 1)) * spanW;
      const nx = xPad + (i / (N - 1)) * spanW;
      const py = wY + this._jellySpec[i - 1] * maxA * 0.28;
      const ny = wY + this._jellySpec[i] * maxA * 0.28;
      ctx.quadraticCurveTo(px, py, (px + nx) * 0.5, (py + ny) * 0.5);
    }
    ctx.lineTo(xPad + spanW, wY + this._jellySpec[N - 1] * maxA * 0.28);
    ctx.stroke();

    // Translucent bioluminescent curtain under the upper EQ curve
    const eqGrad = this._lgrad(ctx, `jeq:${this.jellyPalIdx}:${ac ? ac.hex : ''}:${h}`, 0, wY - maxA, 0, wY, [
      0, wCol, 0.45, wMain, 1, 'rgba(0,0,0,0)',
    ]);
    ctx.globalAlpha = 0.28 + this._jPulse * 0.14;
    ctx.fillStyle = eqGrad;
    ctx.beginPath();
    ctx.moveTo(xPad, wY);
    ctx.lineTo(xPad, wY - this._jellySpec[0] * maxA);
    for (let i = 1; i < N; i++) {
      const px = xPad + ((i - 1) / (N - 1)) * spanW;
      const nx = xPad + (i / (N - 1)) * spanW;
      const py = wY - this._jellySpec[i - 1] * maxA;
      const ny = wY - this._jellySpec[i] * maxA;
      ctx.quadraticCurveTo(px, py, (px + nx) * 0.5, (py + ny) * 0.5);
    }
    ctx.lineTo(xPad + spanW, wY - this._jellySpec[N - 1] * maxA);
    ctx.lineTo(xPad + spanW, wY);
    ctx.closePath();
    ctx.fill();

    // Crisp luminous EQ crest spline
    ctx.strokeStyle = wCol;
    ctx.lineWidth = 2.8;
    ctx.globalAlpha = 0.90;
    ctx.beginPath();
    ctx.moveTo(xPad, wY - this._jellySpec[0] * maxA);
    for (let i = 1; i < N; i++) {
      const px = xPad + ((i - 1) / (N - 1)) * spanW;
      const nx = xPad + (i / (N - 1)) * spanW;
      const py = wY - this._jellySpec[i - 1] * maxA;
      const ny = wY - this._jellySpec[i] * maxA;
      ctx.quadraticCurveTo(px, py, (px + nx) * 0.5, (py + ny) * 0.5);
    }
    ctx.lineTo(xPad + spanW, wY - this._jellySpec[N - 1] * maxA);
    ctx.stroke();

    // Bioluminescent Peak-Hold Pearls + Vertical Energy Stems
    for (let i = 0; i < N; i++) {
      const bx = xPad + (i / (N - 1)) * spanW;
      const curY = wY - this._jellySpec[i] * maxA;
      const pkY = wY - this._jellyPeaks[i] * maxA;
      ctx.globalAlpha = 0.25 + this._jellySpec[i] * 0.45;
      ctx.strokeStyle = wMain;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(bx, wY);
      ctx.lineTo(bx, curY);
      ctx.stroke();

      if (this._jellyPeaks[i] > 0.015) {
        ctx.globalAlpha = 0.72 + this._jellyPeaks[i] * 0.28;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(bx, pkY - 3, 2.1 + this._jellyPeaks[i] * 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    } // end showEqLine

    // 6. Floating Biome Pills
    this._drawBottomPills(ctx, w, h, ART_JELLY_PALETTES, this.jellyPalIdx, 'jellyPal', ac ? ac.hex : pal.wave, this.isLight);
  }

  /* ========================================================================
     2. CELESTIAL ASTROLABE & ORRERY
     ======================================================================== */
  _drawAstrolabe(ctx, w, h, data) {
    const pal = ART_ASTRO_PALETTES[this.astroPalIdx];
    const ac = this.accentColor;
    const t = this._time;
    const active = (data.rmsLin || 0) > 0.00012;
    this._updateSpec(this._astroSpec, data, 32, 16000, 20, 20);

    const coreTgt = active ? Math.min(1, data.bass * 0.95 + (data.rmsLin || 0) * 1.4) : 0;
    this._astroCore += (coreTgt - this._astroCore) * (1 - Math.exp(-this._dt * 16));
    if (this._astroCore < 0.002) this._astroCore = 0;

    const balTgt = active ? (data.lrBalance || 0) * 1.25 : 0;
    this._astroBal += (balTgt - this._astroBal) * (1 - Math.exp(-this._dt * 9));

    const cx = w * 0.5, cy = h * 0.49;
    const minDim = Math.min(w, h);
    const R = minDim * 0.405;

    // 1. Observatory Dome Backdrop
    const bg = this._rgrad(ctx, `abg:${this.astroPalIdx}:${this.isLight ? 1 : 0}:${w}x${h}`, cx, cy, R * 0.1, cx, cy, Math.max(w, h) * 0.72, [
      0, pal.bg0, 0.48, pal.bg1, 1, pal.bg2,
    ]);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // 2. Twinkling Celestial Starfield & Constellation Rays
    ctx.fillStyle = '#f8fafc';
    for (let i = 0; i < this._starCount; i++) {
      const sx = this._starX[i] * w;
      const sy = this._starY[i] * h;
      const dx = sx - cx, dy = sy - cy;
      if (dx * dx + dy * dy < R * R * 0.92) continue;
      const tw = 0.25 + 0.65 * (0.5 + 0.5 * Math.sin(t * 1.6 + this._starPh[i]));
      ctx.globalAlpha = tw;
      ctx.beginPath();
      ctx.arc(sx, sy, this._starSz[i], 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 3. Faint Astronomical Declination Rings & 12 Zodiac Spokes
    const colMetal = ac ? ac.hex : pal.metal;
    const colHi = ac ? ac.core : pal.metalHi;
    const colDark = ac ? ac.dark : pal.metalDark;

    ctx.strokeStyle = colMetal;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 1;
    for (let s = 0; s < 12; s++) {
      const ang = (s / 12) * Math.PI * 2 + t * 0.025;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * R * 0.16, cy + Math.sin(ang) * R * 0.16);
      ctx.lineTo(cx + Math.cos(ang) * R * 0.94, cy + Math.sin(ang) * R * 0.94);
      ctx.stroke();
    }
    for (let rIdx = 0; rIdx < ART_ASTRO_ORBIT_FRAC.length; rIdx++) {
      ctx.beginPath();
      ctx.arc(cx, cy, R * ART_ASTRO_ORBIT_FRAC[rIdx], 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 4. Outer Graduated Brass Meridian Bezel
    ctx.strokeStyle = colDark;
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = colMetal;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy, R + 5.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, R - 5.5, 0, Math.PI * 2);
    ctx.stroke();

    // 72 Precision Degree Ticks
    const bezelRot = t * 0.04;
    for (let k = 0; k < 72; k++) {
      const a = (k / 72) * Math.PI * 2 + bezelRot;
      const major = (k % 6 === 0);
      const rIn = R - (major ? 14 : 9);
      const rOut = R - 5.5;
      ctx.strokeStyle = major ? colHi : colMetal;
      ctx.lineWidth = major ? 1.8 : 1.0;
      ctx.globalAlpha = major ? 0.9 : 0.55;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn);
      ctx.lineTo(cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Cardinal Jewels at N, E, S, W on outer bezel
    for (let cIdx = 0; cIdx < 4; cIdx++) {
      const ca = cIdx * Math.PI * 0.5 - Math.PI * 0.5;
      const jx = cx + Math.cos(ca) * (R + 6);
      const jy = cy + Math.sin(ca) * (R + 6);
      ctx.fillStyle = colHi;
      ctx.beginPath();
      ctx.moveTo(jx, jy - 5); ctx.lineTo(jx + 5, jy); ctx.lineTo(jx, jy + 5); ctx.lineTo(jx - 5, jy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = pal.jewel;
      ctx.beginPath();
      ctx.arc(jx, jy, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. Rotating Eccentric Medieval Rete Ring & Star Pointers
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-t * 0.09);
    const reteX = R * 0.085, reteY = -R * 0.055, reteR = R * 0.58;
    ctx.strokeStyle = colMetal;
    ctx.lineWidth = 3.2;
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    ctx.arc(reteX, reteY, reteR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = colHi;
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.arc(reteX, reteY, reteR - 4, 0, Math.PI * 2);
    ctx.stroke();

    // 6 Curved Brass Star Pointers along Rete circumference
    for (let sp = 0; sp < 6; sp++) {
      const sa = (sp / 6) * Math.PI * 2;
      const bx = reteX + Math.cos(sa) * reteR;
      const by = reteY + Math.sin(sa) * reteR;
      const tipX = reteX + Math.cos(sa + 0.14) * (reteR + R * 0.13);
      const tipY = reteY + Math.sin(sa + 0.14) * (reteR + R * 0.13);
      ctx.fillStyle = colHi;
      ctx.beginPath();
      ctx.moveTo(bx - Math.sin(sa) * 3, by + Math.cos(sa) * 3);
      ctx.quadraticCurveTo(reteX + Math.cos(sa + 0.05) * (reteR + R * 0.08), reteY + Math.sin(sa + 0.05) * (reteR + R * 0.08), tipX, tipY);
      ctx.quadraticCurveTo(reteX + Math.cos(sa + 0.18) * (reteR + R * 0.04), reteY + Math.sin(sa + 0.18) * (reteR + R * 0.04), bx + Math.sin(sa) * 3, by - Math.cos(sa) * 3);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 6. Dual-Tapered Alidade Stereo Sight Needle
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this._astroBal - Math.PI * 0.5);
    ctx.strokeStyle = colHi;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-R * 0.92, 0);
    ctx.lineTo(-R * 0.20, 0);
    ctx.moveTo(R * 0.20, 0);
    ctx.lineTo(R * 0.92, 0);
    ctx.stroke();
    ctx.fillStyle = colHi;
    ctx.beginPath();
    ctx.moveTo(R * 0.92, 0); ctx.lineTo(R * 0.85, -3.5); ctx.lineTo(R * 0.85, 3.5); ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 7. Central Solar Corona (64 FFT rays blooming outward)
    const coreR = R * (0.145 + this._astroCore * 0.045);
    const baseCoreR = R * 0.16;
    const solGrad = this._rgrad(ctx, `asol:${this.astroPalIdx}:${ac ? ac.hex : ''}`, cx, cy, baseCoreR * 0.15, cx, cy, baseCoreR * 2.5, [
      0, pal.coronaCore, 0.32, ac ? ac.hex : pal.corona, 1, 'rgba(0,0,0,0)',
    ]);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.45 + this._astroCore * 0.42;
    ctx.fillStyle = solGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, baseCoreR * 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = ac ? ac.core : pal.coronaCore;
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 64; i++) {
      const sp = this._astroSpec[i];
      if (sp < 0.008) continue;
      const a = (i / 64) * Math.PI * 2 - Math.PI * 0.5 + t * 0.06;
      const r0 = coreR * 0.88;
      const r1 = coreR + sp * R * 0.28;
      ctx.globalAlpha = 0.25 + sp * 0.72;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }

    // Crisp sun core disc
    ctx.globalAlpha = 0.96;
    ctx.fillStyle = pal.coronaCore;
    ctx.beginPath();
    ctx.arc(cx, cy, coreR * 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 8. Seven Orbiting Harmonic Planets + Resonance Chords
    for (let pIdx = 0; pIdx < 7; pIdx++) {
      const bandE = this._astroSpec[ART_ASTRO_PLANET_BANDS[pIdx]];
      const spd = ART_ASTRO_SPEEDS[pIdx] * (1 + bandE * 0.75);
      this._planetAngles[pIdx] += spd * this._dt;
      const a = this._planetAngles[pIdx];
      const oR = R * ART_ASTRO_ORBIT_FRAC[pIdx];
      this._planetX[pIdx] = cx + Math.cos(a) * oR;
      this._planetY[pIdx] = cy + Math.sin(a) * oR;
    }

    // Resonance Chords linking active planet pairs
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const chordCol = ac ? ac.hex : pal.chord;
    for (let i = 0; i < 6; i++) {
      const e0 = this._astroSpec[ART_ASTRO_PLANET_BANDS[i]];
      const e1 = this._astroSpec[ART_ASTRO_PLANET_BANDS[(i + 2) % 7]];
      const bond = Math.min(e0, e1);
      if (bond > 0.14) {
        const j = (i + 2) % 7;
        ctx.strokeStyle = chordCol;
        ctx.lineWidth = 0.9 + bond * 1.8;
        ctx.globalAlpha = Math.min(0.62, bond * 0.75);
        ctx.beginPath();
        ctx.moveTo(this._planetX[i], this._planetY[i]);
        ctx.quadraticCurveTo(cx, cy, this._planetX[j], this._planetY[j]);
        ctx.stroke();
      }
    }
    ctx.restore();

    // Render planets & orbit wakes
    for (let pIdx = 0; pIdx < 7; pIdx++) {
      const bandE = this._astroSpec[ART_ASTRO_PLANET_BANDS[pIdx]];
      const a = this._planetAngles[pIdx];
      const oR = R * ART_ASTRO_ORBIT_FRAC[pIdx];
      const px = this._planetX[pIdx], py = this._planetY[pIdx];
      const pCol = ac ? (pIdx % 2 === 0 ? ac.core : ac.hex) : pal.planets[pIdx];
      const pRad = (4.5 + (pIdx % 3) * 1.8) * (1 + bandE * 0.55);

      // Orbital trailing arc
      const arcDir = ART_ASTRO_SPEEDS[pIdx] >= 0 ? -1 : 1;
      ctx.strokeStyle = pCol;
      ctx.globalAlpha = 0.34 + bandE * 0.45;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, oR, a, a + arcDir * (0.28 + bandE * 0.25), arcDir < 0);
      ctx.stroke();

      // Tilted planetary ring on planets 3 & 5
      if (pIdx === 3 || pIdx === 5) {
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(a + 0.55);
        ctx.globalAlpha = 0.65;
        ctx.strokeStyle = colHi;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.ellipse(0, 0, pRad * 2.1, pRad * 0.62, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Planet sphere + illuminated crescent toward central star
      ctx.globalAlpha = 1;
      ctx.fillStyle = pCol;
      ctx.beginPath();
      ctx.arc(px, py, pRad, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = 0.55 + bandE * 0.35;
      ctx.beginPath();
      ctx.arc(px - Math.cos(a) * pRad * 0.28, py - Math.sin(a) * pRad * 0.28, pRad * 0.44, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 9. Astronomical Pitch Engraving below South Bezel
    if (active && data.pitch && data.pitch.freq > 0) {
      ctx.font = '600 10px "SF Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = colHi;
      ctx.globalAlpha = 0.85;
      ctx.fillText(`HARMONIC LOCK  ${data.pitch.freq.toFixed(1)} Hz  ·  ${data.pitch.label}`, cx, Math.min(h - 54, cy + R + 24));
      ctx.globalAlpha = 1;
    }

    this._drawBottomPills(ctx, w, h, ART_ASTRO_PALETTES, this.astroPalIdx, 'astroPal', ac ? ac.hex : pal.metal, this.isLight);
  }

  /* ========================================================================
     3. SUMI-E INK & KINTSUGI WAVES
     ======================================================================== */
  _drawKintsugi(ctx, w, h, data) {
    const pal = ART_KINTSUGI_PALETTES[this.kintsugiPalIdx];
    const ac = this.accentColor;
    const t = this._time;
    const active = (data.rmsLin || 0) > 0.00012;
    this._updateSpec(this._inkSpec, data, 32, 14000, 18, 20);

    const sunTgt = active ? Math.min(1, data.bass * 1.1 + (data.rmsLin || 0) * 1.2) : 0;
    this._sunPulse += (sunTgt - this._sunPulse) * (1 - Math.exp(-this._dt * 15));
    if (this._sunPulse < 0.002) this._sunPulse = 0;

    // Update molten gold seam flash array (strictly monotonic release to 0)
    const kAtt = 1 - Math.exp(-this._dt * 20);
    const kRel = 1 - Math.exp(-this._dt * 20);
    for (let s = 0; s < 12; s++) {
      let tgt = 0;
      if (active) {
        const off = (s * 5) % 60;
        const e = (this._inkSpec[off] + this._inkSpec[off + 1] + this._inkSpec[off + 2]) * 0.3333;
        tgt = e > 0.08 ? Math.min(1, e * 1.35) : 0;
      }
      const prev = this._kintsugiGlow[s];
      let next = prev + (tgt - prev) * (tgt > prev ? kAtt : kRel);
      if (!active && next > prev) next = prev;
      if (next < 0.002) next = 0;
      this._kintsugiGlow[s] = next;
    }

    // 1. Lacquer / Washi Textured Backdrop
    const bg = this._lgrad(ctx, `kbg:${this.kintsugiPalIdx}:${w}x${h}`, 0, 0, 0, h, [
      0, pal.bg0, 1, pal.bg1,
    ]);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    if (!this._paperPat) {
      this._paperPat = ctx.createPattern(buildSonoraGrainTile('hammered'), 'repeat');
    }
    if (this._paperPat) {
      ctx.save();
      ctx.globalAlpha = pal.darkPaper ? 0.25 : 0.42;
      ctx.fillStyle = this._paperPat;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // 2. Ink-Wash Rising Sun / Moon Disc + Brushwork Aureole
    const sx = w * 0.72, sy = h * 0.30;
    const baseSr = Math.min(w, h) * 0.135;
    const scS = 1 + this._sunPulse * 0.14;
    const sr = baseSr * scS;
    const sunCol = ac ? ac.hex : pal.sun;
    const sunRim = ac ? ac.core : pal.sunRim;

    const sunHalo = this._rgrad(ctx, `ksun:${this.kintsugiPalIdx}:${ac ? ac.hex : ''}`, 0, 0, baseSr * 0.4, 0, 0, baseSr * 2.2, [
      0, sunRim, 0.45, sunCol, 1, 'rgba(0,0,0,0)',
    ]);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(scS, scS);
    ctx.globalAlpha = 0.22 + this._sunPulse * 0.30;
    ctx.fillStyle = sunHalo;
    ctx.beginPath();
    ctx.arc(0, 0, baseSr * 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = sunCol;
    ctx.globalAlpha = 0.90;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = sunRim;
    ctx.lineWidth = 2.0;
    ctx.globalAlpha = 0.35 + this._sunPulse * 0.45;
    ctx.beginPath();
    ctx.arc(sx, sy, sr * 1.12, -0.4, Math.PI * 1.45);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // 3. Vermilion Hanko Chop Seal (upper-left studio margin)
    ctx.save();
    ctx.fillStyle = pal.seal;
    ctx.beginPath();
    ctx.roundRect(26, 24, 28, 28, 4);
    ctx.fill();
    ctx.strokeStyle = pal.sealInk;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(29.5, 27.5, 21, 21);
    ctx.font = '700 15px "Noto Serif JP", "Yu Mincho", serif';
    ctx.fillStyle = pal.sealInk;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('音', 40, 38.5);
    ctx.restore();

    // 4. Five Layered Sumi-e Mountain & Hokusai Wave Silhouettes
    const N = 64;
    const invNm1 = 1 / (N - 1);
    for (let layer = 0; layer < 5; layer++) {
      const baseY = h * (0.44 + layer * 0.092);
      const waveAmp = h * (0.14 - layer * 0.012);
      const specShift = layer * 10;
      const ridgeCol = pal.ridges[layer];

      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i < N; i++) {
        const u = i * invNm1;
        const x = u * w;
        const mtn = Math.sin(u * 5.2 + layer * 1.3 + t * (0.12 + layer * 0.04)) * (14 + layer * 4)
                  + Math.cos(u * 11.4 - layer * 0.8) * (7 + layer * 2);
        const sVal = this._inkSpec[(i + specShift) % N];
        const y = baseY - mtn - sVal * waveAmp;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = ridgeCol;
      ctx.globalAlpha = 0.94;
      ctx.fill();

      // Ivory Sumi-e Brush Crest Highlight on Foreground Waves (layers 2..4)
      if (layer >= 2) {
        ctx.beginPath();
        for (let i = 0; i < N; i++) {
          const u = i * invNm1;
          const x = u * w;
          const mtn = Math.sin(u * 5.2 + layer * 1.3 + t * (0.12 + layer * 0.04)) * (14 + layer * 4)
                    + Math.cos(u * 11.4 - layer * 0.8) * (7 + layer * 2);
          const sVal = this._inkSpec[(i + specShift) % N];
          const y = baseY - mtn - sVal * waveAmp;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = pal.crest;
        ctx.lineWidth = layer === 4 ? 2.2 : 1.35;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // 5. Twelve Branching Kintsugi 24k Gold Fracture Veins
    const goldBase = ac ? ac.hex : pal.gold;
    const goldHot = ac ? ac.core : pal.goldHot;
    for (let s = 0; s < ART_SEAM_PATHS.length; s++) {
      const pts = ART_SEAM_PATHS[s];
      const gl = this._kintsugiGlow[s];
      ctx.beginPath();
      ctx.moveTo(pts[0] * w, pts[1] * h);
      for (let k = 2; k < pts.length; k += 2) {
        ctx.lineTo(pts[k] * w, pts[k + 1] * h);
      }
      // Subtle outer molten bloom when active
      if (gl > 0.02) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = goldBase;
        ctx.lineWidth = 2.8 + gl * 3.8;
        ctx.globalAlpha = gl * 0.42;
        ctx.stroke();
        ctx.restore();
      }
      // Crisp 24k gold seam line (always visible, brightens on energy)
      ctx.strokeStyle = gl > 0.25 ? goldHot : goldBase;
      ctx.lineWidth = 1.0 + gl * 1.25;
      ctx.globalAlpha = 0.45 + gl * 0.55;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 6. Drifting Maple Petals & Gold-Leaf Flecks
    const breeze = active ? 1 + data.mid * 2.2 : 0.7;
    for (let i = 0; i < this._leafCount; i++) {
      this._leafX[i] = (this._leafX[i] + this._leafSpd[i] * breeze * 1.4 * this._dt) % 1;
      this._leafY[i] = (this._leafY[i] + this._leafSpd[i] * 0.55 * this._dt) % 1;
      const lx = this._leafX[i] * w;
      const ly = this._leafY[i] * h + Math.sin(t * 2.2 + this._leafPh[i]) * 10;
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(t * 1.1 + this._leafPh[i]);
      ctx.fillStyle = (i % 3 === 0) ? (ac ? ac.core : pal.speck) : pal.petal;
      ctx.globalAlpha = 0.78;
      ctx.beginPath();
      ctx.ellipse(0, 0, i % 3 === 0 ? 2.4 : 4.2, i % 3 === 0 ? 1.5 : 2.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    this._drawBottomPills(ctx, w, h, ART_KINTSUGI_PALETTES, this.kintsugiPalIdx, 'kintsugiPal', ac ? ac.hex : pal.gold, !pal.darkPaper);
  }

  /* ========================================================================
     4. STAINED GLASS CATHEDRAL ROSE
     ======================================================================== */
  _drawCathedral(ctx, w, h, data) {
    const pal = ART_ROSE_PALETTES[this.rosePalIdx];
    const ac = this.accentColor;
    const t = this._time;
    const active = (data.rmsLin || 0) > 0.00012;
    this._updateSpec(this._roseSpec, data, 32, 16000, 22, 20);

    const beamTgt = active ? Math.min(1, (data.rmsLin || 0) * 3.5 + data.bass * 0.45) : 0;
    this._beamGlow += (beamTgt - this._beamGlow) * (1 - Math.exp(-this._dt * 12));
    if (this._beamGlow < 0.002) this._beamGlow = 0;

    const cx = w * 0.5, cy = h * 0.49;
    const minDim = Math.min(w, h);
    const R = minDim * 0.405;

    // 1. Vaulted Cathedral Dark Stone Surround
    const stoneBg = this._rgrad(ctx, `cbg:${this.rosePalIdx}:${w}x${h}`, cx, cy, R * 0.25, cx, cy, Math.max(w, h) * 0.7, [
      0, pal.stone0, 0.65, pal.stone1, 1, '#030305',
    ]);
    ctx.fillStyle = stoneBg;
    ctx.fillRect(0, 0, w, h);

    // Subtle Gothic Lancet Stone Frame Arch around Rose Window
    ctx.strokeStyle = pal.stoneRim;
    ctx.lineWidth = 2.0;
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.075, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.115, Math.PI * 0.88, Math.PI * 2.12);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // 2. Dark Exterior Stone Wheel Disc
    ctx.fillStyle = pal.lead;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.03, 0, Math.PI * 2);
    ctx.fill();

    const rCore = R * 0.16;
    const rMid = R * 0.44;
    const rOut = R * 0.73;
    const rRim = R * 0.965;
    const baseRot = t * 0.015;

    // Helper for colored pane tint (respects custom accent or jewel palette)
    const gLen = pal.glass.length;

    // 3. Outer 24 Rose Crown Medallions & Interstitial Glass Bays (bins 36..59)
    for (let i = 0; i < 24; i++) {
      const a0 = baseRot + (i / 24) * Math.PI * 2;
      const a1 = baseRot + ((i + 1) / 24) * Math.PI * 2;
      const aM = (a0 + a1) * 0.5;
      const sp = this._roseSpec[36 + i];
      const paneCol = ac ? (i % 2 === 0 ? ac.hex : ac.core) : pal.glass[i % gLen];
      const glow = 0.16 + sp * 0.84;

      // Outer fan sector background glass
      ctx.fillStyle = paneCol;
      ctx.globalAlpha = glow * 0.62;
      ctx.beginPath();
      ctx.arc(cx, cy, rRim, a0, a1);
      ctx.arc(cx, cy, rOut, a1, a0, true);
      ctx.closePath();
      ctx.fill();

      // Jewel medallion circle inside each outer crown bay
      const mx = cx + Math.cos(aM) * ((rOut + rRim) * 0.5);
      const my = cy + Math.sin(aM) * ((rOut + rRim) * 0.5);
      const mRad = (rRim - rOut) * 0.36;
      ctx.globalAlpha = Math.min(1, 0.24 + sp * 0.88);
      ctx.fillStyle = sp > 0.35 && !ac ? '#ffffff' : paneCol;
      ctx.beginPath();
      ctx.arc(mx, my, mRad * (0.94 + sp * 0.10), 0, Math.PI * 2);
      ctx.fill();
      if (sp > 0.35 && !ac) {
        ctx.fillStyle = paneCol;
        ctx.globalAlpha = 0.65;
        ctx.fill();
      }
      ctx.strokeStyle = pal.lead;
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    // 4. Middle 24 Pointed Gothic Lancet Bays (bins 12..35)
    for (let i = 0; i < 24; i++) {
      const a0 = baseRot + (i / 24) * Math.PI * 2;
      const a1 = baseRot + ((i + 1) / 24) * Math.PI * 2;
      const aM = (a0 + a1) * 0.5;
      const sp = this._roseSpec[12 + i];
      const paneCol = ac ? (i % 2 === 0 ? ac.core : ac.hex) : pal.glass[(i + 2) % gLen];

      ctx.fillStyle = paneCol;
      ctx.globalAlpha = Math.min(1, 0.18 + sp * 0.86);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a0) * rMid, cy + Math.sin(a0) * rMid);
      ctx.lineTo(cx + Math.cos(a0) * (rOut * 0.90), cy + Math.sin(a0) * (rOut * 0.90));
      ctx.quadraticCurveTo(cx + Math.cos(aM) * (rOut * 1.04), cy + Math.sin(aM) * (rOut * 1.04), cx + Math.cos(a1) * (rOut * 0.90), cy + Math.sin(a1) * (rOut * 0.90));
      ctx.lineTo(cx + Math.cos(a1) * rMid, cy + Math.sin(a1) * rMid);
      ctx.closePath();
      ctx.fill();

      // Subtle glass bevel glint inside active panes
      if (sp > 0.18) {
        ctx.globalAlpha = sp * 0.42;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(cx + Math.cos(aM) * ((rMid + rOut) * 0.52), cy + Math.sin(aM) * ((rMid + rOut) * 0.52), (rOut - rMid) * 0.14, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 5. Inner 12 Ogive Petal Windows (bins 0..11)
    for (let i = 0; i < 12; i++) {
      const a0 = baseRot + (i / 12) * Math.PI * 2;
      const a1 = baseRot + ((i + 1) / 12) * Math.PI * 2;
      const aM = (a0 + a1) * 0.5;
      const sp = this._roseSpec[i];
      const paneCol = ac ? (i % 2 === 0 ? ac.hex : ac.core) : pal.glass[(i + 4) % gLen];

      ctx.fillStyle = paneCol;
      ctx.globalAlpha = Math.min(1, 0.22 + sp * 0.84);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a0) * rCore, cy + Math.sin(a0) * rCore);
      ctx.quadraticCurveTo(cx + Math.cos(a0) * rMid * 0.88, cy + Math.sin(a0) * rMid * 0.88, cx + Math.cos(aM) * rMid, cy + Math.sin(aM) * rMid);
      ctx.quadraticCurveTo(cx + Math.cos(a1) * rMid * 0.88, cy + Math.sin(a1) * rMid * 0.88, cx + Math.cos(a1) * rCore, cy + Math.sin(a1) * rCore);
      ctx.closePath();
      ctx.fill();
      if (sp > 0.16) {
        ctx.globalAlpha = sp * 0.36;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(cx + Math.cos(aM) * ((rCore + rMid) * 0.56), cy + Math.sin(aM) * ((rCore + rMid) * 0.56), (rMid - rCore) * 0.12, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 6. Central Ocular Sun-Cross Hub
    const coreSp = (this._roseSpec[0] + this._roseSpec[1] + this._roseSpec[2]) * 0.3333;
    ctx.globalAlpha = Math.min(1, 0.34 + coreSp * 0.72);
    ctx.fillStyle = ac ? ac.core : pal.core;
    ctx.beginPath();
    ctx.arc(cx, cy, rCore, 0, Math.PI * 2);
    ctx.fill();

    // 7. Crisp Gothic Lead Cames & Carved Stone Spokes ON TOP of Lit Glass
    ctx.globalAlpha = 1;
    ctx.strokeStyle = pal.lead;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.arc(cx, cy, rCore, 0, Math.PI * 2);
    ctx.moveTo(cx + rMid, cy); ctx.arc(cx, cy, rMid, 0, Math.PI * 2);
    ctx.moveTo(cx + rOut, cy); ctx.arc(cx, cy, rOut, 0, Math.PI * 2);
    ctx.moveTo(cx + rRim, cy); ctx.arc(cx, cy, rRim, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (let i = 0; i < 24; i++) {
      const a = baseRot + (i / 24) * Math.PI * 2;
      const rStart = (i % 2 === 0) ? rCore * 0.45 : rMid;
      ctx.moveTo(cx + Math.cos(a) * rStart, cy + Math.sin(a) * rStart);
      ctx.lineTo(cx + Math.cos(a) * rRim, cy + Math.sin(a) * rRim);
    }
    ctx.stroke();

    // Subtle stone highlight rim along outer tracery
    ctx.strokeStyle = pal.stoneRim;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(cx, cy, rRim + 3, 0, Math.PI * 2);
    ctx.stroke();

    // 8. Volumetric Cathedral Sunbeams & Golden Dust Motes
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const beamCol = ac ? ac.core : pal.beam;
    for (let b = 0; b < 5; b++) {
      const bx = cx + (b - 2) * R * 0.32 + Math.sin(t * 0.25 + b) * 14;
      const bw = R * (0.13 + (b % 2) * 0.05);
      ctx.globalAlpha = 0.025 + this._beamGlow * 0.075;
      ctx.fillStyle = beamCol;
      ctx.beginPath();
      ctx.moveTo(bx - bw * 0.3, cy - R * 0.7);
      ctx.lineTo(bx + bw * 0.3, cy - R * 0.7);
      ctx.lineTo(bx + bw * 2.1, h);
      ctx.lineTo(bx - bw * 0.4, h);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = beamCol;
    for (let i = 0; i < this._moteCount; i++) {
      this._moteY[i] = (this._moteY[i] - (0.009 + (i % 5) * 0.002) * this._dt + 1) % 1;
      const mx = this._moteX[i] * w + Math.sin(t * 0.9 + this._motePh[i]) * 12;
      const my = this._moteY[i] * h;
      ctx.globalAlpha = (0.22 + this._beamGlow * 0.55) * (0.5 + 0.5 * Math.sin(t * 2.1 + i));
      ctx.beginPath();
      ctx.arc(mx, my, 1.1 + (i % 3) * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    this._drawBottomPills(ctx, w, h, ART_ROSE_PALETTES, this.rosePalIdx, 'rosePal', ac ? ac.hex : pal.core, this.isLight);
  }
}
