// Sonora — Katsushika Hokusai Ukiyo-e Woodblock Print Suite
// Four museum-grade woodblock visualizers: Great Wave off Kanagawa, Red Fuji (Fine Wind, Clear Morning),
// Kirifuri Cascade Waterfall, and Snowy Pine & Dancing Cranes.
// Strictly zero per-frame typed-array/gradient allocations, no shadowBlur, and monotonic silence decay.

import { buildSonoraGrainTile } from './alien-decks.js';
import { getSurfacePattern } from './brand-emblems.js';
import { extractLogBands } from './dynamics-tuner.js';

const HOK_WAVE_PALETTES = [
  {
    name: 'PRUSSIAN ORIGINAL',
    sky0: '#e7dac2', sky1: '#d9c7a3', skyHaze: '#c4b18e', cloud: '#f2e8d4',
    fujiBody: '#344966', fujiSnow: '#f5efe2',
    prussian: '#15325b', indigo: '#0d2240', cerulean: '#2c5c8f', aqua: '#487aa1',
    foam: '#f7f1e3', foamEdge: '#182436', boatWood: '#cfa972',
    cartBg: '#e8dcc4', cartFrame: '#8c2d19', seal: '#b91c1c', sumi: '#141923', lightUi: true,
  },
  {
    name: 'TWILIGHT INDIGO',
    sky0: '#162038', sky1: '#233659', skyHaze: '#3b527a', cloud: '#94a3b8',
    fujiBody: '#1e293b', fujiSnow: '#e2e8f0',
    prussian: '#0f294a', indigo: '#08172c', cerulean: '#2b598a', aqua: '#5b8fb9',
    foam: '#eef6ff', foamEdge: '#0a111c', boatWood: '#a18868',
    cartBg: '#1e293b', cartFrame: '#60a5fa', seal: '#dc2626', sumi: '#070b14', lightUi: false,
  },
  {
    name: 'CRIMSON STORM',
    sky0: '#7f1d1d', sky1: '#c2410c', skyHaze: '#ea580c', cloud: '#fed7aa',
    fujiBody: '#271a24', fujiSnow: '#ffedd5',
    prussian: '#1c2b3e', indigo: '#111827', cerulean: '#334e68', aqua: '#627d98',
    foam: '#fef3c7', foamEdge: '#111318', boatWood: '#b45309',
    cartBg: '#271a1c', cartFrame: '#f59e0b', seal: '#ef4444', sumi: '#0d0b10', lightUi: false,
  },
];

const HOK_FUJI_PALETTES = [
  {
    name: 'FINE WIND CRIMSON',
    sky0: '#12345e', sky1: '#356999', sky2: '#c9d7e0', cloud: '#f5efe2',
    fuji0: '#d14328', fuji1: '#8c2a1a', fujiBase: '#28452c', snow: '#f7f3e8',
    pine: '#193522', mist: 'rgba(225, 232, 238, 0.42)', crane: '#fbf8f1', bolt: '#fde047',
    cartBg: '#efe4cc', cartFrame: '#991b1b', seal: '#b91c1c', sumi: '#14171c', lightUi: false,
  },
  {
    name: 'DAWN SAKURA',
    sky0: '#4a2c40', sky1: '#c07a85', sky2: '#f7e5d7', cloud: '#fff5ee',
    fuji0: '#e06d53', fuji1: '#9c3e3c', fujiBase: '#3c4d3e', snow: '#fffaf5',
    pine: '#2c4234', mist: 'rgba(255, 240, 235, 0.46)', crane: '#ffffff', bolt: '#fda4af',
    cartBg: '#fdf2eb', cartFrame: '#be123c', seal: '#e11d48', sumi: '#22181c', lightUi: true,
  },
  {
    name: 'LIGHTNING SUMMIT',
    sky0: '#0b132b', sky1: '#1c2541', sky2: '#3a506b', cloud: '#b0bac9',
    fuji0: '#64322a', fuji1: '#231926', fujiBase: '#0f1722', snow: '#e2e8f0',
    pine: '#0d1b24', mist: 'rgba(148, 163, 184, 0.30)', crane: '#f1f5f9', bolt: '#fde047',
    cartBg: '#1e293b', cartFrame: '#fbbf24', seal: '#dc2626', sumi: '#070a12', lightUi: false,
  },
];

// Organic staggered mackerel-sky cirrocumulus cloud tufts (normalized u, v, width, height, alpha, specIdx)
const HOK_FUJI_WISPS = (() => {
  const arr = [];
  for (let i = 0; i < 42; i++) {
    const u = ((i * 0.6180339887) % 1);
    const band = (i % 5);
    const v = 0.08 + band * 0.068 + Math.sin(i * 2.1) * 0.016;
    const rx = 0.022 + ((i * 7) % 11) * 0.0042;
    const ry = 0.0055 + ((i * 3) % 7) * 0.0014;
    const a = 0.28 + ((i * 5) % 9) * 0.045;
    arr.push([u, v, rx, ry, a, i % 48]);
  }
  return arr;
})();

const HOK_FALL_PALETTES = [
  {
    name: 'KIRIFURI INDIGO',
    bg0: '#e5d8bc', cliff0: '#3c362c', cliff1: '#1c201b', moss: '#3f5a36', rock: '#353831',
    waterDark: '#163c6e', waterMid: '#3a74a8', waterFoam: '#f5efe2',
    mist: '#efe6d5', maple: '#c83e2b', maple2: '#d97706', moon: '#fef3c7',
    cartBg: '#efe4cc', cartFrame: '#1e3a5f', seal: '#b91c1c', sumi: '#14181e', isNight: false,
  },
  {
    name: 'YORO JADE',
    bg0: '#d8e2d2', cliff0: '#2d3a32', cliff1: '#15201b', moss: '#2e6b4f', rock: '#28382f',
    waterDark: '#0f4c5c', waterMid: '#2a9d8f', waterFoam: '#f4f9f4',
    mist: '#e8f1eb', maple: '#e9c46a', maple2: '#f4a261', moon: '#fef9c3',
    cartBg: '#e8f0e4', cartFrame: '#0f4c5c', seal: '#b91c1c', sumi: '#0f1c18', isNight: false,
  },
  {
    name: 'MOONLIT AMIDA',
    bg0: '#0b162a', cliff0: '#1b263b', cliff1: '#0a111f', moss: '#1f4042', rock: '#182436',
    waterDark: '#1d4ed8', waterMid: '#60a5fa', waterFoam: '#f0f9ff',
    mist: '#dbeafe', maple: '#93c5fd', maple2: '#fde047', moon: '#fef9c3',
    cartBg: '#1e293b', cartFrame: '#93c5fd', seal: '#dc2626', sumi: '#040812', isNight: true,
  },
];

const HOK_CRANE_PALETTES = [
  {
    name: 'WINTER SUNRISE',
    sky0: '#ece1ca', sky1: '#d9ccb0', sun: '#dc2626', sunGlow: '#f97316',
    hill: '#8c969e', water0: '#cfd8df', water1: '#9aaab8',
    pine: '#1f4d3a', pineDark: '#123325', bark: '#2b211a', snow: '#fbfaf5',
    craneWhite: '#ffffff', craneBlack: '#18181b', crown: '#dc2626',
    cartBg: '#f5ebd6', cartFrame: '#991b1b', seal: '#b91c1c', sumi: '#16181c', darkBg: false,
  },
  {
    name: 'GOLDEN SCREEN',
    sky0: '#e3c068', sky1: '#b88a32', sun: '#b91c1c', sunGlow: '#f59e0b',
    hill: '#7c6228', water0: '#c9a44b', water1: '#8f6f24',
    pine: '#14452f', pineDark: '#0b2b1d', bark: '#24180c', snow: '#fef9e7',
    craneWhite: '#fffdf7', craneBlack: '#141210', crown: '#dc2626',
    cartBg: '#fef3c7', cartFrame: '#78350f', seal: '#b91c1c', sumi: '#1c150c', darkBg: false,
  },
  {
    name: 'MOONLIT SNOW',
    sky0: '#0c1830', sky1: '#1e3557', sun: '#fef9c3', sunGlow: '#93c5fd',
    hill: '#192a45', water0: '#0f213d', water1: '#091426',
    pine: '#174238', pineDark: '#0d2922', bark: '#141820', snow: '#eef6ff',
    craneWhite: '#f8fafc', craneBlack: '#090d14', crown: '#ef4444',
    cartBg: '#1e293b', cartFrame: '#93c5fd', seal: '#dc2626', sumi: '#050812', darkBg: true,
  },
];

// Precomputed branching Fuji summit storm bolt paths (normalized x/y)
const HOK_BOLT_PATHS = [
  [0.68, 0.30, 0.61, 0.39, 0.65, 0.45, 0.56, 0.56, 0.60, 0.63],
  [0.65, 0.45, 0.72, 0.53, 0.69, 0.61],
  [0.68, 0.30, 0.77, 0.41, 0.74, 0.49, 0.83, 0.60],
  [0.74, 0.49, 0.68, 0.57],
];

// Helpers for cubic Bezier point & tangent evaluation
function HOK_CUBIC(u, a, b, c, d) {
  const m = 1 - u;
  return m * m * m * a + 3 * m * m * u * b + 3 * m * u * u * c + u * u * u * d;
}

export class HokusaiSuiteEngine {
  constructor() {
    this._dt = 1 / 60;
    this._time = 0;
    this.isLight = false;
    this.accentColor = null;
    this._grads = new Map();
    this._gradDims = '';
    this._washiPat = null;

    this._offX = 0;
    this._offY = 0;
    this._scale = 1;
    this.onAction = null;

    this.wavePalIdx = 0;
    this.fujiPalIdx = 0;
    this.fallPalIdx = 0;
    this.cranePalIdx = 0;

    this.hits = Array.from({ length: 16 }, () => ({
      x: 0, y: 0, w: 0, h: 0, action: '', param: 0,
    }));
    this.hitCount = 0;
    this.hoverIdx = -1;

    // Monotonic smoothed frequency buffers + peak-hold pearls
    this._waveSpec = new Float32Array(64);
    this._wavePeak = new Float32Array(64);
    this._fujiSpec = new Float32Array(48);
    this._fujiPeak = new Float32Array(48);
    this._fallSpec = new Float32Array(32);
    this._fallPeak = new Float32Array(32);
    this._craneSpec = new Float32Array(48);
    this._cranePeak = new Float32Array(48);

    this._waveSurge = 0;
    this._boltGlow = 0;
    this._mistLift = 0;
    this._sunGlow = 0;
    this._prevBass = 0;
    this._onset = 0;
    this._high = 0;
    this._energy = 0;

    // Great Wave spray pearls (56 SOA)
    this._sprayCount = 56;
    this._sprayU = new Float32Array(56);
    this._sprayV = new Float32Array(56);
    this._sprayPh = new Float32Array(56);
    this._spraySz = new Float32Array(56);
    for (let i = 0; i < 56; i++) {
      this._sprayU[i] = 0.24 + ((i * 0.6180339) % 1) * 0.52;
      this._sprayV[i] = 0.16 + ((i * 0.7548776) % 1) * 0.34;
      this._sprayPh[i] = i * 0.87;
      this._spraySz[i] = 1.6 + (i % 4) * 0.85;
    }

    // Waterfall cascading maple leaves (28 SOA)
    this._leafCount = 28;
    this._leafX = new Float32Array(28);
    this._leafY = new Float32Array(28);
    this._leafSpd = new Float32Array(28);
    this._leafPh = new Float32Array(28);
    for (let i = 0; i < 28; i++) {
      this._leafX[i] = (i * 0.4137 + 0.08) % 1;
      this._leafY[i] = (i * 0.6713 + 0.05) % 1;
      this._leafSpd[i] = 0.024 + (i % 6) * 0.004;
      this._leafPh[i] = i * 0.91;
    }

    // Winter Cranes snowflakes (44 SOA)
    this._snowCount = 44;
    this._snowX = new Float32Array(44);
    this._snowY = new Float32Array(44);
    this._snowSpd = new Float32Array(44);
    this._snowSz = new Float32Array(44);
    for (let i = 0; i < 44; i++) {
      this._snowX[i] = (i * 0.754877 + 0.05) % 1;
      this._snowY[i] = (i * 0.569840 + 0.11) % 1;
      this._snowSpd[i] = 0.018 + (i % 7) * 0.003;
      this._snowSz[i] = 1.4 + (i % 4) * 0.65;
    }
  }

  reset() {
    this._waveSpec.fill(0);
    this._wavePeak.fill(0);
    this._fujiSpec.fill(0);
    this._fujiPeak.fill(0);
    this._fallSpec.fill(0);
    this._fallPeak.fill(0);
    this._craneSpec.fill(0);
    this._cranePeak.fill(0);
    this._waveSurge = 0;
    this._boltGlow = 0;
    this._mistLift = 0;
    this._sunGlow = 0;
    this._prevBass = 0;
    this._onset = 0;
    this._high = 0;
    this._energy = 0;
    this.hitCount = 0;
    this.hoverIdx = -1;
  }

  releaseCaches() {
    this._grads.clear();
    this._gradDims = '';
    this._washiPat = null;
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
    if (h.action === 'wavePal') {
      this.wavePalIdx = h.param % HOK_WAVE_PALETTES.length;
      this.onAction?.('toast', `Great Wave: ${HOK_WAVE_PALETTES[this.wavePalIdx].name}`);
      return true;
    }
    if (h.action === 'fujiPal') {
      this.fujiPalIdx = h.param % HOK_FUJI_PALETTES.length;
      this.onAction?.('toast', `Red Fuji: ${HOK_FUJI_PALETTES[this.fujiPalIdx].name}`);
      return true;
    }
    if (h.action === 'fallPal') {
      this.fallPalIdx = h.param % HOK_FALL_PALETTES.length;
      this.onAction?.('toast', `Waterfall: ${HOK_FALL_PALETTES[this.fallPalIdx].name}`);
      return true;
    }
    if (h.action === 'cranePal') {
      this.cranePalIdx = h.param % HOK_CRANE_PALETTES.length;
      this.onAction?.('toast', `Snowy Pine & Cranes: ${HOK_CRANE_PALETTES[this.cranePalIdx].name}`);
      return true;
    }
    this.onAction?.(h.action, h.param);
    return true;
  }

  _updateSpec(arr, data, minHz, maxHz, attRate = 34, relRate = 14, peakArr = null) {
    const st = extractLogBands(data, arr, peakArr, this._dt, {
      minHz, maxHz, attack: Math.max(28, attRate), release: Math.min(18, relRate), peakFall: 0.58,
    });
    const flux = st.active ? Math.max(0, st.bass - this._prevBass) : 0;
    this._prevBass = st.bass;
    this._onset = st.active
      ? Math.min(1, Math.max(this._onset * Math.exp(-this._dt * 10), flux * 3.6))
      : this._onset * Math.exp(-this._dt * 18);
    if (this._onset < 0.0015) this._onset = 0;
    this._high = st.high;
    this._energy = st.energy;
    return st;
  }

  _drawWashiOverlay(ctx, w, h, alpha = 0.16) {
    const kozo = getSurfacePattern(ctx, 'paper-fiber');
    if (kozo) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.45, alpha * 1.45);
      ctx.fillStyle = kozo;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    if (!this._barenPat && typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 128;
      const g = c.getContext('2d');
      if (g) {
        let s = 0x91827364;
        const rng = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
        for (let i = 0; i < 42; i++) {
          const y = rng() * 128;
          g.fillStyle = i % 2 === 0 ? `rgba(110, 82, 46, ${(0.015 + rng() * 0.025).toFixed(4)})` : `rgba(255, 248, 232, ${(0.014 + rng() * 0.022).toFixed(4)})`;
          g.fillRect(0, y, 256, 0.7 + rng() * 1.1);
        }
        for (let f = 0; f < 36; f++) {
          g.strokeStyle = `rgba(92, 68, 38, ${(0.02 + rng() * 0.03).toFixed(4)})`;
          g.lineWidth = 0.6;
          const x = rng() * 256, y = rng() * 128;
          g.beginPath(); g.moveTo(x, y); g.lineTo(x + 10 + rng() * 24, y + (rng() - 0.5) * 4); g.stroke();
        }
        this._barenPat = ctx.createPattern(c, 'repeat');
      }
    }
    if (this._barenPat) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, alpha * 2.2);
      ctx.fillStyle = this._barenPat;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    } else if (!kozo) {
      if (!this._washiPat) this._washiPat = ctx.createPattern(buildSonoraGrainTile('brushed'), 'repeat');
      if (this._washiPat) {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = this._washiPat;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
    }
    // Subtle aged washi deckle vignette along outer paper edges
    ctx.save();
    ctx.fillStyle = this._rgrad(ctx, `washiVig:${w}x${h}`, w * 0.5, h * 0.5, Math.min(w, h) * 0.34, w * 0.5, h * 0.5, Math.max(w, h) * 0.72, [
      0, 'rgba(130, 96, 52, 0)',
      0.72, 'rgba(120, 86, 44, 0.035)',
      1, 'rgba(84, 54, 24, 0.14)',
    ]);
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  _drawCartouche(ctx, titleChars, bg, frame, sumi, sealCol) {
    ctx.save();
    ctx.fillStyle = bg;
    ctx.strokeStyle = frame;
    ctx.lineWidth = 1.6;
    ctx.fillRect(22, 22, 26, 94);
    ctx.strokeRect(22, 22, 26, 94);
    ctx.strokeStyle = sumi;
    ctx.lineWidth = 0.8;
    ctx.strokeRect(24.5, 24.5, 21, 89);

    ctx.font = '700 12px "Noto Serif JP", "Yu Mincho", serif';
    ctx.fillStyle = sumi;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const step = 78 / Math.max(1, titleChars.length);
    for (let i = 0; i < titleChars.length; i++) {
      ctx.fillText(titleChars[i], 35, 34 + i * step);
    }

    ctx.fillStyle = sealCol;
    ctx.fillRect(24, 122, 22, 22);
    ctx.strokeStyle = '#fff7ed';
    ctx.lineWidth = 1;
    ctx.strokeRect(26.5, 124.5, 17, 17);
    ctx.font = '700 11px "Noto Serif JP", "Yu Mincho", serif';
    ctx.fillStyle = '#fff7ed';
    ctx.fillText('北斎', 35, 133.5);
    ctx.restore();
  }

  _drawBottomPills(ctx, w, h, list, activeIdx, action, accentHex, lightBg) {
    const pillW = 144;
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
      ctx.fillStyle = lightBg ? 'rgba(244, 236, 218, 0.86)' : 'rgba(8, 14, 26, 0.80)';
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
      ctx.strokeStyle = lit ? accentHex : (lightBg ? 'rgba(20, 25, 35, 0.24)' : 'rgba(255, 255, 255, 0.22)');
      ctx.lineWidth = lit ? 1.5 : 1;
      ctx.stroke();
      ctx.fillStyle = lit ? (lightBg ? '#111827' : '#ffffff') : (lightBg ? '#334155' : 'rgba(220, 234, 250, 0.88)');
      ctx.fillText(list[i].name, px + pillW * 0.5, py + pillH * 0.5 + 0.5);
    }
    ctx.textBaseline = 'alphabetic';
  }

  _drawMapleLeaf(ctx, x, y, r, rot, col) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = col;
    ctx.beginPath();
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI * 0.5 + (k - 2) * 0.52;
      const tipX = Math.cos(a) * r;
      const tipY = Math.sin(a) * r;
      const nX = Math.cos(a + 0.26) * r * 0.36;
      const nY = Math.sin(a + 0.26) * r * 0.36;
      if (k === 0) ctx.moveTo(0, r * 0.28);
      ctx.lineTo(tipX, tipY);
      if (k < 4) ctx.lineTo(nX, nY);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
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

    if (mode === 'ukiyo-great-wave') this._drawGreatWave(ctx, w, h, data);
    else if (mode === 'ukiyo-red-fuji') this._drawRedFuji(ctx, w, h, data);
    else if (mode === 'ukiyo-waterfall') this._drawWaterfall(ctx, w, h, data);
    else if (mode === 'ukiyo-cranes-pine') this._drawCranesPine(ctx, w, h, data);
  }

  /* ========================================================================
     1. GREAT WAVE OFF KANAGAWA (Exact Bezier Foam Crest + Claw Talons)
     ======================================================================== */
  _drawGreatWave(ctx, w, h, data) {
    const pal = HOK_WAVE_PALETTES[this.wavePalIdx];
    const ac = this.accentColor;
    const t = this._time;
    const st = this._updateSpec(this._waveSpec, data, 30, 14000, 34, 14, this._wavePeak);
    const active = st.active;

    const surgeTgt = active ? Math.min(1, st.bass * 1.15 + st.energy * 0.9 + this._onset * 0.55) : 0;
    this._waveSurge += (surgeTgt - this._waveSurge) * (1 - Math.exp(-this._dt * (surgeTgt > this._waveSurge ? 28 : 14)));
    if (this._waveSurge < 0.002) this._waveSurge = 0;

    // 1. Edo Woodblock Bokashi Sky Gradation & Multi-Lobed Suyari-Gasumi Mist Clouds
    const skyG = this._lgrad(ctx, `gwsky:${this.wavePalIdx}:${w}x${h}`, 0, 0, 0, h * 0.72, [
      0, pal.sky0, 0.58, pal.sky1, 1, pal.skyHaze,
    ]);
    ctx.fillStyle = skyG;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = pal.cloud;
    ctx.globalAlpha = 0.44 + this._waveSurge * 0.16;
    for (let c = 0; c < 3; c++) {
      const cy = h * (0.18 + c * 0.14) - this._waveSpec[c * 14] * 14;
      const cx0 = w * (0.48 + c * 0.07) + Math.sin(t * 0.14 + c) * 12;
      const cw = w * (0.20 - c * 0.03);
      ctx.beginPath();
      ctx.roundRect(cx0 - cw, cy - 8, cw * 2, 16, 8);
      ctx.roundRect(cx0 - cw * 0.4, cy - 17, cw * 1.1, 14, 7);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 2. Low Distant Mount Fuji Framed Under the Wave Arch
    const fx = w * 0.63, fy = h * 0.72;
    const fw = w * 0.24, fh = h * 0.175 * (1 + this._waveSurge * 0.08);
    ctx.fillStyle = ac ? ac.dark : pal.fujiBody;
    ctx.beginPath();
    ctx.moveTo(fx - fw, fy);
    ctx.quadraticCurveTo(fx - fw * 0.32, fy - fh * 0.42, fx - fw * 0.08, fy - fh);
    ctx.lineTo(fx + fw * 0.08, fy - fh);
    ctx.quadraticCurveTo(fx + fw * 0.34, fy - fh * 0.40, fx + fw, fy);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = pal.fujiSnow;
    ctx.beginPath();
    ctx.moveTo(fx - fw * 0.08, fy - fh);
    ctx.lineTo(fx + fw * 0.08, fy - fh);
    ctx.lineTo(fx + fw * 0.34, fy - fh * 0.56);
    ctx.lineTo(fx + fw * 0.18, fy - fh * 0.48);
    ctx.lineTo(fx + fw * 0.08, fy - fh * 0.62);
    ctx.lineTo(fx, fy - fh * 0.45);
    ctx.lineTo(fx - fw * 0.10, fy - fh * 0.60);
    ctx.lineTo(fx - fw * 0.24, fy - fh * 0.49);
    ctx.lineTo(fx - fw * 0.33, fy - fh * 0.58);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = pal.sumi;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(fx - fw, fy);
    ctx.quadraticCurveTo(fx - fw * 0.32, fy - fh * 0.42, fx - fw * 0.08, fy - fh);
    ctx.lineTo(fx + fw * 0.08, fy - fh);
    ctx.quadraticCurveTo(fx + fw * 0.34, fy - fh * 0.40, fx + fw, fy);
    ctx.stroke();

    // 3. Background Sweeping Ocean Swell Band
    const cPru = ac ? ac.hex : pal.prussian;
    const cInd = ac ? ac.dark : pal.indigo;
    const cCer = ac ? ac.core : pal.cerulean;
    ctx.fillStyle = cCer;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i <= 48; i++) {
      const u = i / 48;
      const sp = this._waveSpec[i & 63];
      const y = h * 0.67 + Math.sin(u * 6.5 - t * 0.8) * 14 - sp * h * 0.11;
      ctx.lineTo(u * w, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = pal.sumi;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 4. Three Curved Edo Fishing Skiffs (Oshiokuri-bune)
    const boats = [
      [0.34, 0.68, -0.24, 0.96],
      [0.54, 0.72, -0.15, 0.84],
      [0.78, 0.75, 0.18, 0.90],
    ];
    for (let b = 0; b < boats.length; b++) {
      const [bu, bv, bAng, bSc] = boats[b];
      const bSpec = this._waveSpec[(b * 16 + 8) & 63];
      const bx = bu * w + Math.sin(t * 0.9 + b) * 6;
      const by = bv * h - bSpec * h * 0.085 + Math.cos(t * 1.3 + b) * 4;
      const pitch = bAng + Math.sin(t * 1.4 + b * 2) * 0.08 - bSpec * 0.24;
      const bLen = w * 0.085 * bSc;
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(pitch);
      ctx.fillStyle = pal.boatWood;
      ctx.strokeStyle = pal.sumi;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-bLen, 4);
      ctx.quadraticCurveTo(0, 14, bLen * 1.05, -10);
      ctx.lineTo(bLen * 0.85, -12);
      ctx.quadraticCurveTo(0, 5, -bLen * 0.82, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pal.sumi;
      for (let r = -2; r <= 2; r++) {
        ctx.beginPath();
        ctx.arc(r * bLen * 0.22, -1 + Math.abs(r) * 0.4, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 5. Hero Great Wave Breaking Arch (Exact Bezier Control Coordinates Saved for Foam Crest!)
    const crestLift = this._waveSurge * h * 0.16 + this._waveSpec[12] * h * 0.075;
    const p0x = -10,        p0y = h * 0.46;
    const p1x = w * 0.14,   p1y = h * 0.28 - crestLift * 0.5;
    const p2x = w * 0.28,   p2y = h * 0.21 - crestLift;
    const p3x = w * 0.42,   p3y = h * 0.21 - crestLift;
    const p4x = w * 0.50,   p4y = p3y;
    const p5x = w * 0.55,   p5y = (h * 0.30 - crestLift * 0.7) * 0.92;
    const p6x = w * 0.56,   p6y = h * 0.30 - crestLift * 0.7;

    const waveG = this._lgrad(ctx, `gwave:${this.wavePalIdx}:${ac ? ac.hex : ''}:${w}x${h}`, 0, h * 0.20, w * 0.55, h * 0.92, [
      0, cCer, 0.45, cPru, 1, cInd,
    ]);
    ctx.fillStyle = waveG;
    ctx.beginPath();
    ctx.moveTo(-10, h);
    ctx.lineTo(p0x, p0y);
    ctx.bezierCurveTo(p1x, p1y, p2x, p2y, p3x, p3y);
    ctx.bezierCurveTo(p4x, p4y, p5x, p5y, p6x, p6y);
    ctx.bezierCurveTo(w * 0.42, h * 0.42, w * 0.36, h * 0.62, w * 0.54, h * 0.82);
    ctx.lineTo(w * 0.68, h);
    ctx.closePath();
    ctx.fill();

    // Parallel Carved Prussian-Indigo Woodblock Interior Flow Lines inside Wave
    ctx.save();
    ctx.clip();
    for (let rib = 1; rib <= 6; rib++) {
      const f = rib * 0.045;
      ctx.strokeStyle = rib % 2 === 0 ? cInd : cCer;
      ctx.lineWidth = 2.6 - rib * 0.2;
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.moveTo(p0x, h * (0.48 + f * 0.9));
      ctx.bezierCurveTo(p1x, p1y + rib * 15, p2x, p2y + rib * 15, p3x, p3y + rib * 16);
      ctx.bezierCurveTo(w * 0.38, h * (0.42 + f * 0.55), w * 0.32, h * (0.64 + f * 0.35), w * 0.48, h * 0.86);
      ctx.stroke();
    }
    ctx.restore();

    // Bold Sumi Keyblock Outline on Hero Arch
    ctx.strokeStyle = pal.sumi;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(p0x, p0y);
    ctx.bezierCurveTo(p1x, p1y, p2x, p2y, p3x, p3y);
    ctx.bezierCurveTo(p4x, p4y, p5x, p5y, p6x, p6y);
    ctx.stroke();

    // 6. Exact-Curve Continuous Ivory Foam Collar + Curving Hokusai Crest Talons
    ctx.fillStyle = pal.foam;
    ctx.strokeStyle = pal.foamEdge;
    ctx.lineWidth = 1.35;
    for (let k = 0; k <= 20; k++) {
      const s = k / 20;
      let bx, by;
      if (s < 0.58) {
        const u = 0.42 + (s / 0.58) * 0.58;
        bx = HOK_CUBIC(u, p0x, p1x, p2x, p3x);
        by = HOK_CUBIC(u, p0y, p1y, p2y, p3y);
      } else {
        const u = (s - 0.58) / 0.42;
        bx = HOK_CUBIC(u, p3x, p4x, p5x, p6x);
        by = HOK_CUBIC(u, p3y, p4y, p5y, p6y);
      }
      const sp = this._waveSpec[(k * 3) & 63];
      const clawLen = (15 + (k % 3) * 8 + (s > 0.5 ? 10 : 0)) * (0.72 + sp * 1.15);
      ctx.beginPath();
      ctx.moveTo(bx - 12, by + 2);
      ctx.quadraticCurveTo(bx + 2, by - 12, bx + 13 + sp * 10, by + clawLen * 0.65);
      ctx.bezierCurveTo(bx + 15 + sp * 12, by + clawLen, bx + 6 + sp * 5, by + clawLen * 1.15, bx + 2, by + clawLen * 0.82);
      ctx.quadraticCurveTo(bx - 4, by + clawLen * 0.35, bx - 12, by + 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // 7. Airborne Ivory Sea-Spray Pearls (Surge on Bass/Onset)
    ctx.fillStyle = pal.foam;
    for (let i = 0; i < this._sprayCount; i++) {
      const sp = this._waveSpec[i & 63];
      const sx = this._sprayU[i] * w + Math.sin(t * 1.4 + this._sprayPh[i]) * 10;
      const sy = this._sprayV[i] * h - crestLift * 0.65 + Math.cos(t * 1.8 + this._sprayPh[i]) * 8;
      const rad = this._spraySz[i] * (0.75 + sp * 1.15);
      ctx.globalAlpha = 0.48 + sp * 0.48;
      ctx.beginPath();
      ctx.arc(sx, sy, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 7b. Secondary Foreground Plunging Woodblock Wave Crest & Talons (Lower-Left)
    {
      const sLift = this._waveSpec[32] * h * 0.065 + this._waveSurge * h * 0.045;
      ctx.fillStyle = cInd;
      ctx.strokeStyle = pal.sumi;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-8, h);
      ctx.lineTo(-8, h * 0.72);
      ctx.quadraticCurveTo(w * 0.14, h * 0.62 - sLift, w * 0.25, h * 0.70 - sLift);
      ctx.quadraticCurveTo(w * 0.16, h * 0.76, w * 0.22, h);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pal.foam;
      ctx.strokeStyle = pal.foamEdge;
      ctx.lineWidth = 1.2;
      for (let f = 0; f < 5; f++) {
        const fu = 0.5 + f * 0.12;
        const fx2 = w * (0.14 + f * 0.024), fy2 = h * (0.685 + f * 0.005) - sLift * (1 - fu * 0.3);
        ctx.beginPath();
        ctx.ellipse(fx2, fy2, 7, 11, -0.45, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
      }
    }

    // 8. Foreground Woodblock Swell Ribbons with Scalloped Foam Crests + Peak-Hold Sea Pearls
    const N = this._waveSpec.length;
    const invNm1 = 1 / (N - 1);
    for (let row = 0; row < 2; row++) {
      const yBase = h * (0.78 + row * 0.085);
      const amp = h * (0.125 - row * 0.025);
      ctx.fillStyle = row === 0 ? cPru : cInd;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i < N; i++) {
        const u = i * invNm1;
        const swell = Math.sin(u * 9.0 + t * (1.2 + row * 0.35) + row * 1.4) * 10;
        const y = yBase + swell - this._waveSpec[(i + row * 14) & 63] * amp;
        ctx.lineTo(u * w, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = row === 0 ? pal.foam : pal.sumi;
      ctx.lineWidth = row === 0 ? 3.2 : 2.0;
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const u = i * invNm1;
        const swell = Math.sin(u * 9.0 + t * (1.2 + row * 0.35) + row * 1.4) * 10;
        const y = yBase + swell - this._waveSpec[(i + row * 14) & 63] * amp;
        if (i === 0) ctx.moveTo(u * w, y);
        else ctx.lineTo(u * w, y);
      }
      ctx.stroke();

      if (row === 0) {
        ctx.fillStyle = pal.foam;
        for (let i = 0; i < N; i += 2) {
          const pk = this._wavePeak[i];
          if (pk < 0.04) continue;
          const u = i * invNm1;
          const swell = Math.sin(u * 9.0 + t * 1.2) * 10;
          const py = yBase + swell - pk * amp - 5;
          ctx.globalAlpha = Math.min(0.95, 0.3 + pk * 0.7);
          ctx.beginPath(); ctx.arc(u * w, py, 2.5, 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    }

    this._drawWashiOverlay(ctx, w, h, 0.14);
    this._drawCartouche(ctx, ['富', '嶽', '神', '奈', '川'], pal.cartBg, pal.cartFrame, pal.sumi, pal.seal);
    this._drawBottomPills(ctx, w, h, HOK_WAVE_PALETTES, this.wavePalIdx, 'wavePal', ac ? ac.hex : cCer, pal.lightUi);
  }

  /* ========================================================================
     2. FINE WIND, CLEAR MORNING (RED FUJI — Radiant Alpenglow + Pine Spectrum)
     ======================================================================== */
  _drawRedFuji(ctx, w, h, data) {
    const pal = HOK_FUJI_PALETTES[this.fujiPalIdx];
    const ac = this.accentColor;
    const t = this._time;
    const st = this._updateSpec(this._fujiSpec, data, 32, 15000, 34, 14, this._fujiPeak);
    const active = st.active;

    const bTgt = active && this.fujiPalIdx === 2 && st.bass > 0.18 ? Math.min(1, (st.bass - 0.12) * 1.9 + this._onset * 0.6) : (active ? st.bass * 0.75 + this._onset * 0.45 : 0);
    const bAlpha = 1 - Math.exp(-this._dt * (bTgt > this._boltGlow ? 28 : 14));
    let bNext = this._boltGlow + (bTgt - this._boltGlow) * bAlpha;
    if (!active && bNext > this._boltGlow) bNext = this._boltGlow;
    if (bNext < 0.002) bNext = 0;
    this._boltGlow = bNext;

    // 1. Prussian Blue to Cerulean Bokashi Sky
    const skyG = this._lgrad(ctx, `rfsky:${this.fujiPalIdx}:${w}x${h}`, 0, 0, 0, h * 0.85, [
      0, pal.sky0, 0.45, pal.sky1, 1, pal.sky2,
    ]);
    ctx.fillStyle = skyG;
    ctx.fillRect(0, 0, w, h);

    // Subtle Edo Sunrise Halo behind Fuji Summit
    const fx = w * 0.66, topY = h * 0.15, baseY = h * 0.90;
    if (this._boltGlow > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.14 + this._boltGlow * 0.28;
      ctx.fillStyle = this._rgrad(ctx, `rfsun:${this.fujiPalIdx}:${w}x${h}`, fx, topY + 20, 8, fx, topY + 20, Math.min(w, h) * 0.48, [
        0, pal.fuji0, 0.45, pal.fuji1, 1, 'rgba(0,0,0,0)',
      ]);
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // 2. Organic Feathery Staggered Cirrocumulus Cloud Wisps (Uroko-gumo)
    ctx.fillStyle = pal.cloud;
    for (let i = 0; i < HOK_FUJI_WISPS.length; i++) {
      const [wu, wv, wrx, wry, wa, sIdx] = HOK_FUJI_WISPS[i];
      const sp = this._fujiSpec[sIdx % this._fujiSpec.length];
      const cx = ((wu + t * 0.008 + (sIdx % 3) * 0.01) % 1.06 - 0.03) * w;
      const cy = wv * h - sp * 34;
      const rx = wrx * w * (1 + sp * 0.62);
      const ry = wry * h * (1 + sp * 0.72);
      ctx.globalAlpha = Math.min(0.95, wa + sp * 0.42);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, -0.05, 0, Math.PI * 2);
      ctx.ellipse(cx + rx * 0.55, cy + ry * 0.2, rx * 0.62, ry * 0.72, 0.04, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 3. Monumental Concave Mount Fuji (Sunlit Vermilion/Terracotta Gradient + Flank Striations)
    const halfW = w * 0.54;
    const fGrad = this._lgrad(ctx, `rffuji:${this.fujiPalIdx}:${ac ? ac.hex : ''}:${w}x${h}`, fx - halfW * 0.3, topY, fx + halfW * 0.3, baseY, [
      0, ac ? ac.core : pal.fuji0, 0.55, ac ? ac.hex : pal.fuji1, 1, pal.fujiBase,
    ]);
    ctx.fillStyle = fGrad;
    ctx.beginPath();
    ctx.moveTo(fx - halfW, baseY);
    ctx.bezierCurveTo(fx - halfW * 0.48, baseY - (baseY - topY) * 0.24, fx - w * 0.14, topY + h * 0.14, fx - w * 0.045, topY);
    ctx.lineTo(fx + w * 0.045, topY);
    ctx.bezierCurveTo(fx + w * 0.14, topY + h * 0.15, fx + halfW * 0.46, baseY - (baseY - topY) * 0.24, fx + halfW * 0.92, baseY);
    ctx.closePath();
    ctx.fill();

    // Alpenglow Harmonic Rim Shimmer
    if (this._boltGlow > 0.04) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = this._boltGlow * 0.32;
      ctx.fillStyle = pal.fuji0;
      ctx.fill();
      ctx.restore();
    }

    // Subtle woodblock volcanic ridge striations along Fuji flanks
    ctx.strokeStyle = 'rgba(20, 12, 10, 0.24)';
    ctx.lineWidth = 1.3;
    for (let stIdx = -3; stIdx <= 3; stIdx++) {
      if (stIdx === 0) continue;
      ctx.beginPath();
      ctx.moveTo(fx + stIdx * w * 0.012, topY + h * 0.14);
      ctx.quadraticCurveTo(fx + stIdx * w * 0.06, topY + h * 0.42, fx + stIdx * w * 0.14, baseY * 0.94);
      ctx.stroke();
    }

    // Snow Gullies Radiating Down Summit Ridge
    ctx.fillStyle = pal.snow;
    ctx.beginPath();
    ctx.moveTo(fx - w * 0.045, topY);
    ctx.lineTo(fx + w * 0.045, topY);
    ctx.lineTo(fx + w * 0.13, topY + h * 0.12);
    ctx.lineTo(fx + w * 0.07, topY + h * 0.10);
    ctx.lineTo(fx + w * 0.03, topY + h * 0.18);
    ctx.lineTo(fx, topY + h * 0.11);
    ctx.lineTo(fx - w * 0.045, topY + h * 0.20);
    ctx.lineTo(fx - w * 0.075, topY + h * 0.11);
    ctx.lineTo(fx - w * 0.12, topY + h * 0.15);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = pal.sumi;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(fx - halfW, baseY);
    ctx.bezierCurveTo(fx - halfW * 0.48, baseY - (baseY - topY) * 0.24, fx - w * 0.14, topY + h * 0.14, fx - w * 0.045, topY);
    ctx.lineTo(fx + w * 0.045, topY);
    ctx.bezierCurveTo(fx + w * 0.14, topY + h * 0.15, fx + halfW * 0.46, baseY - (baseY - topY) * 0.24, fx + halfW * 0.92, baseY);
    ctx.stroke();

    if (this.fujiPalIdx === 2) {
      const boltC = ac ? ac.core : pal.bolt;
      const glowAlpha = 0.25 + this._boltGlow * 0.75;
      for (let b = 0; b < HOK_BOLT_PATHS.length; b++) {
        const pts = HOK_BOLT_PATHS[b];
        ctx.beginPath();
        ctx.moveTo(pts[0] * w, pts[1] * h);
        for (let k = 2; k < pts.length; k += 2) ctx.lineTo(pts[k] * w, pts[k + 1] * h);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = boltC;
        ctx.lineWidth = 2.6 + this._boltGlow * 4.2;
        ctx.globalAlpha = glowAlpha * 0.55;
        ctx.stroke();
        ctx.restore();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2 + this._boltGlow * 1.2;
        ctx.globalAlpha = glowAlpha;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // Soft valley horizon mist separating Fuji flank from foreground forest
    ctx.fillStyle = pal.mist;
    ctx.fillRect(0, h * 0.78, w, h * 0.09);

    // 5. Misty Aokigahara Jagged Pine Canopy & 48-Band Spectrum Horizon + Peak Tips
    const N = this._fujiSpec.length;
    ctx.fillStyle = pal.pine;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      const sp = this._fujiSpec[i];
      const spire = ((i % 2 === 0) ? 16 : 5) + Math.abs(Math.sin(u * 38)) * 12;
      const y = h * 0.84 - spire - sp * h * 0.16;
      ctx.lineTo(u * w, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // Glowing Peak-Hold Pine Canopy Highlight Pearls
    ctx.fillStyle = ac ? ac.core : pal.fuji0;
    for (let i = 0; i < N; i++) {
      const pk = this._fujiPeak[i];
      if (pk < 0.03) continue;
      const u = i / (N - 1);
      const spire = ((i % 2 === 0) ? 16 : 5) + Math.abs(Math.sin(u * 38)) * 12;
      const py = h * 0.84 - spire - pk * h * 0.16 - 4;
      ctx.globalAlpha = Math.min(0.92, 0.25 + pk * 0.75);
      ctx.beginPath(); ctx.arc(u * w, py, 2.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 6. Seven Gliding White Cranes in Upper-Left Sky
    for (let c = 0; c < 7; c++) {
      const sp = this._fujiSpec[(c * 6 + 3) % 48];
      const cx = ((0.14 + c * 0.055 + t * 0.015) % 0.88) * w;
      const cy = h * (0.24 + (c % 3) * 0.075) + Math.sin(t * 1.4 + c) * 8 - sp * 38;
      const flap = Math.sin(t * 4.8 + c * 1.2) * (6 + sp * 14);
      const sc = 0.85 + (c % 3) * 0.18;
      ctx.strokeStyle = pal.crane;
      ctx.lineWidth = 2.4 * sc;
      ctx.beginPath();
      ctx.moveTo(cx - 14 * sc, cy - flap * sc);
      ctx.quadraticCurveTo(cx - 5 * sc, cy - 3 * sc, cx, cy);
      ctx.quadraticCurveTo(cx + 5 * sc, cy - 3 * sc, cx + 14 * sc, cy - flap * sc);
      ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + 8 * sc, cy - 2 * sc); ctx.stroke();
    }

    this._drawWashiOverlay(ctx, w, h, 0.15);
    this._drawCartouche(ctx, ['凱', '風', '快', '晴'], pal.cartBg, pal.cartFrame, pal.sumi, pal.seal);
    this._drawBottomPills(ctx, w, h, HOK_FUJI_PALETTES, this.fujiPalIdx, 'fujiPal', ac ? ac.hex : pal.fuji0, pal.lightUi);
  }

  /* ========================================================================
     3. KIRIFURI CASCADE WATERFALL (Sinuous Braids + Jagged Crags + Cloud Mist + Maples)
     ======================================================================== */
  _drawWaterfall(ctx, w, h, data) {
    const pal = HOK_FALL_PALETTES[this.fallPalIdx];
    const ac = this.accentColor;
    const t = this._time;
    const st = this._updateSpec(this._fallSpec, data, 32, 15000, 34, 14, this._fallPeak);
    const active = st.active;

    const mTgt = active ? Math.min(1, st.bass * 1.15 + st.energy * 1.0 + this._onset * 0.55) : 0;
    this._mistLift += (mTgt - this._mistLift) * (1 - Math.exp(-this._dt * (mTgt > this._mistLift ? 28 : 14)));
    if (this._mistLift < 0.002) this._mistLift = 0;

    // 1. Gorge Sky Backdrop
    const bgG = this._lgrad(ctx, `wfbg:${this.fallPalIdx}:${w}x${h}`, 0, 0, 0, h, [
      0, pal.bg0, 1, pal.cliff0,
    ]);
    ctx.fillStyle = bgG;
    ctx.fillRect(0, 0, w, h);

    if (pal.isNight) {
      ctx.fillStyle = pal.moon;
      ctx.globalAlpha = 0.85 + this._mistLift * 0.15;
      ctx.beginPath(); ctx.arc(w * 0.78, h * 0.22, Math.min(w, h) * (0.082 + this._mistLift * 0.016), 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }

    // 2. Sculpted Multi-Stepped Gorge Cliffs with Craggy Silhouettes
    const cliffG = this._lgrad(ctx, `wfclf:${this.fallPalIdx}:${w}x${h}`, 0, 0, 0, h, [
      0, pal.cliff0, 1, pal.cliff1,
    ]);
    ctx.fillStyle = cliffG;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(w * 0.39, 0);
    ctx.lineTo(w * 0.36, h * 0.22); ctx.lineTo(w * 0.31, h * 0.38); ctx.lineTo(w * 0.28, h * 0.56); ctx.lineTo(w * 0.20, h * 0.76);
    ctx.lineTo(0, h * 0.85);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(w, 0);
    ctx.lineTo(w * 0.61, 0);
    ctx.lineTo(w * 0.64, h * 0.24); ctx.lineTo(w * 0.69, h * 0.42); ctx.lineTo(w * 0.74, h * 0.58); ctx.lineTo(w * 0.81, h * 0.76);
    ctx.lineTo(w, h * 0.85);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = pal.sumi;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(w * 0.39, 0); ctx.lineTo(w * 0.36, h * 0.22); ctx.lineTo(w * 0.31, h * 0.38); ctx.lineTo(w * 0.28, h * 0.56); ctx.lineTo(w * 0.20, h * 0.76);
    ctx.moveTo(w * 0.61, 0); ctx.lineTo(w * 0.64, h * 0.24); ctx.lineTo(w * 0.69, h * 0.42); ctx.lineTo(w * 0.74, h * 0.58); ctx.lineTo(w * 0.81, h * 0.76);
    ctx.stroke();

    // 3. 32 Sinuous Branching Woodblock Water Torrents (Wide Surge with Music!)
    const cDark = ac ? ac.dark : pal.waterDark;
    const cMid = ac ? ac.hex : pal.waterMid;
    const cFoam = ac ? ac.core : pal.waterFoam;
    const N = this._fallSpec.length;
    const topY = h * 0.05;
    const botY = h * 0.77;

    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      const sp = this._fallSpec[i];
      const topX = w * (0.41 + u * 0.18);
      const mid1X = w * (0.37 + u * 0.26) + Math.sin(u * 11 + t * 1.4) * (10 + sp * 24);
      const mid2X = w * (0.31 + u * 0.38) - Math.cos(u * 9 + t * 1.8) * (12 + sp * 28);
      const botX = w * (0.24 + u * 0.52);

      ctx.strokeStyle = i % 3 === 0 ? cDark : i % 3 === 1 ? cMid : cFoam;
      ctx.lineWidth = 5.5 + sp * 14.0;
      ctx.globalAlpha = i % 3 === 2 ? (0.68 + sp * 0.32) : (0.82 + sp * 0.18);
      ctx.beginPath();
      ctx.moveTo(topX, topY);
      ctx.bezierCurveTo(mid1X, h * 0.30, mid2X, h * 0.54, botX, botY + sp * 26);
      ctx.stroke();

      // Animated droplet streaks along curve
      const ds = (t * (0.48 + sp * 0.78) + i * 0.19) % 1;
      const sx2 = HOK_CUBIC(ds, topX, mid1X, mid2X, botX);
      const sy2 = HOK_CUBIC(ds, topY, h * 0.30, h * 0.54, botY);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.0 + sp * 1.6;
      ctx.globalAlpha = 0.42 + sp * 0.55;
      ctx.beginPath();
      ctx.moveTo(sx2, sy2);
      ctx.lineTo(sx2 + (botX - topX) * 0.04, Math.min(botY, sy2 + 24 + sp * 34));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 4. Faceted Angular Cascade Crag Boulders with Foaming Splash Collars
    const crags = [
      [w * 0.46, h * 0.26, 36, 18],
      [w * 0.56, h * 0.41, 32, 16],
      [w * 0.39, h * 0.55, 28, 15],
    ];
    for (let c = 0; c < crags.length; c++) {
      const [rx, ry, rw, rh] = crags[c];
      const sp = this._fallSpec[c * 9];
      ctx.fillStyle = cFoam;
      ctx.beginPath();
      ctx.ellipse(rx, ry - rh * (0.45 + sp * 0.25), rw * (0.95 + sp * 0.2), rh * (0.65 + sp * 0.3), 0, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = pal.rock;
      ctx.strokeStyle = pal.sumi;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(rx - rw, ry + rh * 0.3);
      ctx.lineTo(rx - rw * 0.7, ry - rh * 0.6);
      ctx.lineTo(rx - rw * 0.1, ry - rh * 0.9);
      ctx.lineTo(rx + rw * 0.65, ry - rh * 0.5);
      ctx.lineTo(rx + rw, ry + rh * 0.4);
      ctx.lineTo(rx + rw * 0.2, ry + rh * 0.85);
      ctx.lineTo(rx - rw * 0.5, ry + rh * 0.75);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pal.mist;
      ctx.globalAlpha = 0.24;
      ctx.beginPath();
      ctx.moveTo(rx - rw * 0.7, ry - rh * 0.6);
      ctx.lineTo(rx - rw * 0.1, ry - rh * 0.9);
      ctx.lineTo(rx + rw * 0.65, ry - rh * 0.5);
      ctx.lineTo(rx, ry - rh * 0.25);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // 5. Swirling Plunge Pool, Spectrum Mist Rim & Peak Pearls
    const poolG = this._lgrad(ctx, `wfpool:${this.fallPalIdx}:${ac ? ac.hex : ''}:${w}x${h}`, 0, h * 0.72, 0, h, [
      0, cMid, 1, cDark,
    ]);
    ctx.fillStyle = poolG;
    ctx.fillRect(0, h * 0.74, w, h * 0.26);

    const mistGrad = this._rgrad(ctx, `wfmist:${this.fallPalIdx}`, 0, 0, 0.05, 0, 0, 1, [
      0, pal.waterFoam, 0.45, pal.mist, 1, 'rgba(0,0,0,0)',
    ]);
    ctx.fillStyle = mistGrad;
    for (let m = 0; m < 18; m++) {
      const sp = this._fallSpec[(m * 2) & 31];
      const mx = w * (0.14 + ((m * 0.618) % 1) * 0.72) + Math.sin(t * 0.9 + m) * 10;
      const my = h * (0.71 + (m % 3) * 0.032) - sp * 42;
      const mr = (32 + (m % 5) * 11) * (1 + this._mistLift * 0.65 + sp * 0.35);
      ctx.globalAlpha = 0.44 + (m % 3) * 0.12 + sp * 0.22;
      ctx.save();
      ctx.translate(mx, my);
      ctx.scale(mr * 1.25, mr * 0.78);
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    // 32-Band Plunge Pool Foam Crest & Floating Spray Peak Pearls
    ctx.strokeStyle = cFoam;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      const px = w * (0.12 + u * 0.76);
      const py = h * 0.80 - this._fallSpec[i] * h * 0.075;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    ctx.fillStyle = pal.waterFoam;
    for (let i = 0; i < N; i++) {
      const pk = this._fallPeak[i];
      if (pk < 0.04) continue;
      const u = i / (N - 1);
      const px = w * (0.12 + u * 0.76);
      const py = h * 0.80 - pk * h * 0.075 - 5;
      ctx.globalAlpha = Math.min(0.95, 0.35 + pk * 0.65);
      ctx.beginPath(); ctx.arc(px, py, 2.3, 0, Math.PI * 2); ctx.fill();
    }

    ctx.strokeStyle = cFoam;
    ctx.lineWidth = 1.6;
    for (let r = 0; r < 4; r++) {
      ctx.globalAlpha = Math.max(0.08, 0.36 + this._mistLift * 0.55 - r * 0.07);
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.88, w * (0.14 + r * 0.08 + this._mistLift * 0.06), h * (0.024 + r * 0.012), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 6. Gnarled Autumn Maple (Momiji) Boughs & Star-Shaped Maple Leaf Clusters
    ctx.strokeStyle = pal.sumi;
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(w, h * 0.07); ctx.bezierCurveTo(w * 0.86, h * 0.16, w * 0.78, h * 0.08, w * 0.68, h * 0.15);
    ctx.moveTo(0, h * 0.17); ctx.bezierCurveTo(w * 0.12, h * 0.24, w * 0.20, h * 0.15, w * 0.30, h * 0.22);
    ctx.stroke();

    for (let c = 0; c < 18; c++) {
      const rightSide = c < 9;
      const idx = c % 9;
      const cx = rightSide ? w * (0.69 + idx * 0.034) : w * (0.04 + idx * 0.030);
      const cy = (rightSide ? h * 0.12 : h * 0.19) + Math.sin(idx * 1.9) * 16;
      this._drawMapleLeaf(ctx, cx, cy, 13 + (c % 3) * 3, c * 0.55, c % 2 === 0 ? pal.maple : pal.maple2);
      this._drawMapleLeaf(ctx, cx + 10, cy + 7, 10, c * 0.9 + 0.6, c % 2 === 0 ? pal.maple2 : pal.maple);
    }

    for (let i = 0; i < this._leafCount; i++) {
      this._leafY[i] = (this._leafY[i] + this._leafSpd[i] * (1 + this._mistLift * 2.2) * this._dt) % 1;
      const lx = this._leafX[i] * w + Math.sin(t * 1.6 + this._leafPh[i]) * 16;
      const ly = this._leafY[i] * h;
      this._drawMapleLeaf(ctx, lx, ly, 5.2, t * 1.2 + this._leafPh[i], i % 2 === 0 ? pal.maple : pal.maple2);
    }
    ctx.globalAlpha = 1;

    this._drawWashiOverlay(ctx, w, h, 0.14);
    this._drawCartouche(ctx, ['諸', '國', '瀧', '廻', 'り'], pal.cartBg, pal.cartFrame, pal.sumi, pal.seal);
    this._drawBottomPills(ctx, w, h, HOK_FALL_PALETTES, this.fallPalIdx, 'fallPal', ac ? ac.hex : cMid, !pal.isNight);
  }

  /* ========================================================================
     4. SNOWY PINE & DANCING CRANES (KACHŌ-GA — Radial Needle Fans)
     ======================================================================== */
  _drawCranesPine(ctx, w, h, data) {
    const pal = HOK_CRANE_PALETTES[this.cranePalIdx];
    const ac = this.accentColor;
    const t = this._time;
    const st = this._updateSpec(this._craneSpec, data, 32, 14000, 34, 14, this._cranePeak);
    const active = st.active;

    const sunTgt = active ? Math.min(1, st.bass * 1.15 + st.energy * 0.9 + this._onset * 0.5) : 0;
    this._sunGlow += (sunTgt - this._sunGlow) * (1 - Math.exp(-this._dt * (sunTgt > this._sunGlow ? 26 : 14)));
    if (this._sunGlow < 0.002) this._sunGlow = 0;

    // 1. Parchment / Gold Screen / Night Sky
    const skyG = this._lgrad(ctx, `cpsky:${this.cranePalIdx}:${w}x${h}`, 0, 0, 0, h * 0.72, [
      0, pal.sky0, 1, pal.sky1,
    ]);
    ctx.fillStyle = skyG;
    ctx.fillRect(0, 0, w, h);

    // 2. Rising Sun / Moon Disc + Expanding Acoustic Corona
    const sx = w * 0.68, sy = h * 0.34;
    const baseR = Math.min(w, h) * 0.15;
    const sunG = this._rgrad(ctx, `cpsun:${this.cranePalIdx}:${ac ? ac.hex : ''}`, 0, 0, baseR * 0.3, 0, 0, baseR * 2.2, [
      0, ac ? ac.core : pal.sunGlow, 0.5, ac ? ac.hex : pal.sun, 1, 'rgba(0,0,0,0)',
    ]);
    const sc = 1 + this._sunGlow * 0.24;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(sc, sc);
    ctx.globalAlpha = 0.24 + this._sunGlow * 0.44;
    ctx.fillStyle = sunG;
    ctx.beginPath(); ctx.arc(0, 0, baseR * 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    ctx.fillStyle = ac ? ac.hex : pal.sun;
    ctx.beginPath();
    ctx.arc(sx, sy, baseR * (0.85 + this._sunGlow * 0.10), 0, Math.PI * 2);
    ctx.fill();

    // 3. Distant Ink Hills & Mist Band
    ctx.fillStyle = pal.hill;
    ctx.globalAlpha = 0.65;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.70);
    ctx.quadraticCurveTo(w * 0.28, h * 0.54, w * 0.56, h * 0.64);
    ctx.quadraticCurveTo(w * 0.80, h * 0.50, w, h * 0.66);
    ctx.lineTo(w, h * 0.72);
    ctx.lineTo(0, h * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;

    // 4. Serene Winter Pond + Harmonic Mirror Reflection + Peak Ripples
    const pondG = this._lgrad(ctx, `cppond:${this.cranePalIdx}:${w}x${h}`, 0, h * 0.68, 0, h, [
      0, pal.water0, 1, pal.water1,
    ]);
    ctx.fillStyle = pondG;
    ctx.fillRect(0, h * 0.68, w, h * 0.32);

    const N = this._craneSpec.length;
    const xPad = w * 0.08, spanW = w * 0.84;
    const midY = h * 0.80;
    const maxA = h * 0.145;
    ctx.strokeStyle = ac ? ac.core : pal.snow;
    ctx.lineWidth = 2.4;
    ctx.globalAlpha = 0.88;
    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      const px = xPad + (i / (N - 1)) * spanW;
      const py = midY - this._craneSpec[i] * maxA;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    ctx.globalAlpha = 0.38;
    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      const px = xPad + (i / (N - 1)) * spanW;
      const py = midY + this._craneSpec[i] * maxA * 0.65;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Floating Ice-Ripple Peak Pearls
    ctx.fillStyle = ac ? ac.core : pal.snow;
    for (let i = 0; i < N; i++) {
      const pk = this._cranePeak[i];
      if (pk < 0.04) continue;
      const px = xPad + (i / (N - 1)) * spanW;
      const py = midY - pk * maxA - 4;
      ctx.globalAlpha = Math.min(0.95, 0.35 + pk * 0.65);
      ctx.beginPath(); ctx.arc(px, py, 2.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 5. Gnarled Snowy Edo Pine Trunk & Radial Japanese Pine-Needle Fans
    ctx.strokeStyle = pal.bark;
    ctx.lineWidth = 18;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-10, h * 0.45);
    ctx.bezierCurveTo(w * 0.14, h * 0.34, w * 0.24, h * 0.20, w * 0.44, h * 0.18);
    ctx.stroke();
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(w * 0.18, h * 0.29);
    ctx.quadraticCurveTo(w * 0.26, h * 0.14, w * 0.36, h * 0.09);
    ctx.moveTo(w * 0.28, h * 0.21);
    ctx.quadraticCurveTo(w * 0.38, h * 0.28, w * 0.50, h * 0.24);
    ctx.stroke();
    ctx.strokeStyle = pal.snow;
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.moveTo(w * 0.04, h * 0.38); ctx.quadraticCurveTo(w * 0.14, h * 0.32, w * 0.28, h * 0.21);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineCap = 'butt';

    const clusters = [
      [0.14, 0.30, 42], [0.22, 0.22, 46], [0.33, 0.12, 40], [0.43, 0.18, 44],
      [0.50, 0.24, 38], [0.27, 0.13, 35], [0.10, 0.36, 34],
    ];
    for (let c = 0; c < clusters.length; c++) {
      const [cu, cv, cr] = clusters[c];
      const sp = this._craneSpec[(c * 6) % 48];
      const cx = cu * w, cy = cv * h + sp * 14;
      for (let nd = 0; nd < 13; nd++) {
        const na = Math.PI * 1.10 + (nd / 12) * Math.PI * 0.80;
        ctx.strokeStyle = nd % 2 === 0 ? pal.pineDark : pal.pine;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(cx, cy + 4);
        ctx.lineTo(cx + Math.cos(na) * cr * 0.95, cy + Math.sin(na) * cr * 0.55);
        ctx.stroke();
      }
      ctx.fillStyle = pal.pine;
      ctx.beginPath(); ctx.ellipse(cx, cy - 2, cr * 0.72, cr * 0.28, 0, Math.PI, 0); ctx.fill();
      ctx.fillStyle = pal.snow;
      ctx.beginPath();
      ctx.moveTo(cx - cr * 0.76, cy - 4);
      ctx.bezierCurveTo(cx - cr * 0.45, cy - cr * 0.46, cx + cr * 0.45, cy - cr * 0.46, cx + cr * 0.76, cy - 4);
      ctx.quadraticCurveTo(cx, cy - 8, cx - cr * 0.76, cy - 4);
      ctx.fill();
    }

    // 6. Articulated Red-Crowned Cranes (1.28x prominence, strong wingbeat modulation)
    const flyingCranes = [
      [0.52, 0.36, 1.28, 0],
      [0.74, 0.50, 1.06, 1.8],
    ];
    for (let i = 0; i < flyingCranes.length; i++) {
      const [fu, fv, fSc, fPh] = flyingCranes[i];
      const sp = this._craneSpec[(i * 12 + 4) % 48];
      const cx = fu * w + Math.sin(t * 0.65 + fPh) * 18;
      const cy = fv * h + Math.cos(t * 0.8 + fPh) * 10 - sp * 38;
      const flap = Math.sin(t * 3.8 + fPh) * (12 + sp * 24);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(fSc, fSc);
      ctx.fillStyle = pal.craneBlack;
      ctx.beginPath();
      ctx.moveTo(-6, 0);
      ctx.quadraticCurveTo(-24, -18 - flap, -42, -10 - flap * 1.15);
      ctx.lineTo(-22, 4 - flap * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = pal.craneWhite;
      ctx.strokeStyle = pal.sumi;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(0, 0, 18, 7, -0.1, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-4, -2);
      ctx.quadraticCurveTo(-20, -16 - flap * 0.85, -36, -9 - flap * 0.9);
      ctx.lineTo(-14, 3 - flap * 0.3);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.strokeStyle = pal.craneWhite;
      ctx.lineWidth = 4.2;
      ctx.beginPath(); ctx.moveTo(14, -2); ctx.quadraticCurveTo(24, -10, 32, -8); ctx.stroke();
      ctx.strokeStyle = pal.craneBlack;
      ctx.lineWidth = 3.0;
      ctx.beginPath(); ctx.moveTo(18, -5); ctx.lineTo(25, -8); ctx.stroke();
      ctx.fillStyle = pal.crown;
      ctx.beginPath(); ctx.arc(32, -10, 2.6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(34, -8); ctx.lineTo(43, -7); ctx.stroke();
      ctx.strokeStyle = pal.craneBlack;
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(-16, 2); ctx.lineTo(-34, 8); ctx.stroke();
      ctx.restore();
    }

    const scx = w * 0.24, scy = h * 0.72 - this._craneSpec[6] * 14;
    ctx.save();
    ctx.translate(scx, scy);
    ctx.scale(1.24, 1.24);
    ctx.strokeStyle = pal.craneBlack;
    ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.moveTo(-3, 6); ctx.lineTo(-5, 34); ctx.moveTo(4, 6); ctx.lineTo(6, 34); ctx.stroke();
    ctx.fillStyle = pal.craneWhite;
    ctx.strokeStyle = pal.sumi;
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(0, 0, 19, 10, -0.15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = pal.craneBlack;
    ctx.beginPath(); ctx.ellipse(-12, 3, 9, 5, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = pal.craneWhite;
    ctx.lineWidth = 4.5;
    ctx.beginPath(); ctx.moveTo(14, -3); ctx.bezierCurveTo(20, -18, 12, -30, 22, -34); ctx.stroke();
    ctx.fillStyle = pal.crown;
    ctx.beginPath(); ctx.arc(22, -36, 2.8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(24, -34); ctx.lineTo(34, -31); ctx.stroke();
    ctx.restore();

    // Softly drifting snow
    ctx.fillStyle = pal.snow;
    for (let i = 0; i < this._snowCount; i++) {
      this._snowY[i] = (this._snowY[i] + this._snowSpd[i] * (1 + this._sunGlow * 0.9) * this._dt) % 1;
      const sx2 = (this._snowX[i] * w + Math.sin(t * 0.9 + i) * 14 + w) % w;
      const sy2 = this._snowY[i] * h;
      ctx.globalAlpha = 0.45 + (i % 3) * 0.2;
      ctx.beginPath(); ctx.arc(sx2, sy2, this._snowSz[i], 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    this._drawWashiOverlay(ctx, w, h, 0.15);
    this._drawCartouche(ctx, ['雪', '松', '双', '鶴'], pal.cartBg, pal.cartFrame, pal.sumi, pal.seal);
    this._drawBottomPills(ctx, w, h, HOK_CRANE_PALETTES, this.cranePalIdx, 'cranePal', ac ? ac.hex : pal.sun, !pal.darkBg);
  }
}
