// Sonora — Frutiger Aero Skins, Glossy Media Consoles & Hydro-Optic Visualizers
// Zero per-frame heap allocations, continuous Δt physics, full WebAudio DSP & Transport control.

const AERO_EQ_FREQS = [60, 230, 910, 3600, 12000];
const AERO_10_BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const AERO_10_LABELS = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];

const AERO_ALCHEMY_PALETTES = [
  { name: 'AQUA GLASS',  cols: ['#7aeafe', '#0689e4', '#00e5a8', '#92d050'] },
  { name: 'ECO MEADOW',  cols: ['#b8ff7a', '#34d399', '#00b0f0', '#e0f7ff'] },
  { name: 'VISTA AURORA',cols: ['#7dd3fc', '#2dd4bf', '#38bdf8', '#fde68a'] },
  { name: 'SOLAR DROP',  cols: ['#fef08a', '#fb923c', '#38bdf8', '#7aeafe'] },
];

const AERO_POND_PALETTES = [
  {
    name: 'LOTUS DEW',
    top: '#a8f9ff', mid: '#14b8d4', bot: '#04526b',
    dTop: '#073b4c', dMid: '#052938', dBot: '#02151f',
    caustic: 'rgba(130, 240, 255,', ray: 'rgba(160, 248, 255,',
    stone: '#13404f', lily: '#22c55e', lilyEdge: '#bef264',
    petal1: '#fdf2f8', petal2: '#f472b6',
    koi1: '#ff6b35', koi2: '#fff7ed', koi3: '#f59e0b', wave: '#bef264',
  },
  {
    name: 'CORAL REEF',
    top: '#bae6fd', mid: '#0284c7', bot: '#0c2d5e',
    dTop: '#082f68', dMid: '#071d49', dBot: '#030d28',
    caustic: 'rgba(56, 224, 255,', ray: 'rgba(125, 211, 252,',
    stone: '#1e3a6e', lily: '#0ea5e9', lilyEdge: '#67e8f9',
    petal1: '#ffe4e6', petal2: '#fb7185',
    koi1: '#fb7185', koi2: '#fde047', koi3: '#38bdf8', wave: '#67e8f9',
  },
  {
    name: 'SPRING GLAZE',
    top: '#d9ffea', mid: '#10b981', bot: '#064e3b',
    dTop: '#0b3d2e', dMid: '#062b21', dBot: '#021712',
    caustic: 'rgba(190, 255, 160,', ray: 'rgba(217, 249, 157,',
    stone: '#1a4234', lily: '#84cc16', lilyEdge: '#ecfccb',
    petal1: '#fff1f2', petal2: '#fda4af',
    koi1: '#f59e0b', koi2: '#fefce8', koi3: '#fb923c', wave: '#d9f99d',
  },
];

const AERO_METRO_PALETTES = [
  { name: 'AQUA LIME',      short: 'AQUA',   bg0: '#041d36', bg1: '#074568', bg2: '#052736', r1: '#7aeafe', r2: '#a3e635', r3: '#ec4899', r4: '#fbbf24', cols: ['#7aeafe', '#a3e635', '#ec4899', '#fbbf24'] },
  { name: 'WALKMAN SUNSET', short: 'SUNSET', bg0: '#1f0b24', bg1: '#591642', bg2: '#140c1f', r1: '#fb923c', r2: '#f43f5e', r3: '#fde047', r4: '#38bdf8', cols: ['#fb923c', '#f43f5e', '#fde047', '#38bdf8'] },
  { name: 'CYAN BERRY',     short: 'BERRY',  bg0: '#041c2c', bg1: '#0c3b64', bg2: '#1d1038', r1: '#22d3ee', r2: '#e879f9', r3: '#34d399', r4: '#f8fafc', cols: ['#22d3ee', '#e879f9', '#34d399', '#f8fafc'] },
];

const AERO_BENTO_PILLS = [
  ['DBFB', 'dbfb', 0],
  ['DSEE', 'dsee', 0],
  ['HALL', 'soundfield', 'hall'],
  ['ARENA', 'soundfield', 'stadium'],
  ['CLEAR EQ', 'eqPreset', 'sonyClear'],
];

import { ambientBackdrop } from './ambient-backdrop.js';

export class AeroSuiteEngine {
  constructor() {
    this._dt = 1 / 60;
    this._time = 0;
    this.isLight = false;
    this.showEqLine = true;
    this.volume = 0.85;
    this._grads = new Map();
    this._gradDims = '';

    // Screen/deck transform mapping for interactive skins
    this._offX = 0;
    this._offY = 0;
    this._scale = 1;
    this.hoverIdx = -1;
    this.dragHitIdx = -1;
    this._curSoundfield = 'off';
    this._curPlaying = false;
    this._curSpecSmooth = null;
    this._curEqFreqs = AERO_EQ_FREQS;
    this.alchemyPaletteIdx = 0;
    this.pondPaletteIdx = 0;
    this.bentoScope = false;
    this.metroPalIdx = 0;
    this._marqueeX = 0;
    this._pillOpt = { lit: false, eco: false, action: '', param: 0, silver: false };
    this.onAction = null;

    // Pre-allocated hitbox pool (strictly zero allocation per frame)
    this.hits = Array.from({ length: 48 }, () => ({
      x: 0, y: 0, w: 0, h: 0, action: '', param: 0, minY: 0, maxY: 0, minX: 0, maxX: 0,
    }));
    this.hitCount = 0;

    // 28 WMP-style Battery/Gel bar levels & falling crystal beads
    this.barLevels = new Float32Array(28);
    this.barPeaks = new Float32Array(28);
    this.metroLevels = new Float32Array(48);
    this.fader10Levels = new Float32Array(10);
    this._vuNeedleL = 0;
    this._vuNeedleR = 0;

    // 120 Refractive Hydro Biosphere bubbles (SOA typed arrays)
    this.bubCount = 120;
    this.bubX = new Float32Array(this.bubCount);
    this.bubY = new Float32Array(this.bubCount);
    this.bubR = new Float32Array(this.bubCount);
    this.bubSpd = new Float32Array(this.bubCount);
    this.bubWob = new Float32Array(this.bubCount);
    for (let i = 0; i < this.bubCount; i++) {
      this.bubX[i] = ((i * 0.6180339887) % 1);
      this.bubY[i] = ((i * 0.7548776662 + 0.17) % 1);
      this.bubR[i] = 4 + ((i * 7) % 19);
      this.bubSpd[i] = 0.035 + ((i * 13) % 17) * 0.004;
      this.bubWob[i] = i * 0.73;
    }

    // 24 Bokeh light spheres for Aero Glass skins
    this.bokehX = new Float32Array(24);
    this.bokehY = new Float32Array(24);
    this.bokehR = new Float32Array(24);
    for (let i = 0; i < 24; i++) {
      this.bokehX[i] = ((i * 0.754877) % 1);
      this.bokehY[i] = ((i * 0.569840) % 1);
      this.bokehR[i] = 18 + ((i * 11) % 58);
    }

    // 8 Expanding Koi Pond Water Ripples & 3 Swim Paths
    this.ripX = new Float32Array([0.22, 0.74, 0.48, 0.35, 0.66, 0.18, 0.82, 0.52]);
    this.ripY = new Float32Array([0.36, 0.54, 0.68, 0.24, 0.32, 0.72, 0.28, 0.44]);
    this.ripAge = new Float32Array([0.1, 0.45, 0.8, 0.25, 0.6, 0.9, 0.35, 0.7]);
    this.ripStr = new Float32Array(8).fill(0.7);
    this._prevBass = 0;
    this._ripHead = 0;

    // Alchemy trails & Aqua EQ graph bounds
    this._eqGraphX = 0;
    this._eqGraphW = 1;
    this._eqMidY = 0;
    this._eqDbScale = 1;
    this._eqSpecX = new Float32Array(96);
    this._eqSpecY = new Float32Array(96);
    this._alchX = new Float32Array(128);
    this._alchY = new Float32Array(128);
    this._pondWaveRaw = new Float32Array(73);
    this._pondWaveSm = new Float32Array(73);
  }

  reset() {
    this.barLevels.fill(0);
    this.barPeaks.fill(0);
    this._pondWaveRaw.fill(0);
    this._pondWaveSm.fill(0);
    this.hitCount = 0;
    this.dragHitIdx = -1;
    this.hoverIdx = -1;
  }

  setTheme(isLight) {
    this.isLight = !!isLight;
    this._grads.clear();
  }

  _lgrad(ctx, key, x0, y0, x1, y1, stops) {
    let g = this._grads.get(key);
    if (!g) {
      if (this._grads.size > 160) this._grads.clear();
      g = ctx.createLinearGradient(x0, y0, x1, y1);
      for (let i = 0; i < stops.length; i += 2) g.addColorStop(stops[i], stops[i + 1]);
      this._grads.set(key, g);
    }
    return g;
  }

  _rgrad(ctx, key, x0, y0, r0, x1, y1, r1, stops) {
    let g = this._grads.get(key);
    if (!g) {
      if (this._grads.size > 160) this._grads.clear();
      g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
      for (let i = 0; i < stops.length; i += 2) g.addColorStop(stops[i], stops[i + 1]);
      this._grads.set(key, g);
    }
    return g;
  }

  _toX(px) { return (px - this._offX) / (this._scale || 1); }
  _toY(py) { return (py - this._offY) / (this._scale || 1); }

  _addHit(x, y, w, h, action, param = 0, minY = 0, maxY = 0, minX = 0, maxX = 0) {
    if (this.hitCount >= this.hits.length) return -1;
    const idx = this.hitCount++;
    const s = this.hits[idx];
    s.x = x; s.y = y; s.w = w; s.h = h;
    s.action = action; s.param = param;
    s.minY = minY; s.maxY = maxY;
    s.minX = minX; s.maxX = maxX;
    return idx;
  }

  _findHit(dx, dy) {
    for (let i = this.hitCount - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (dx >= h.x && dx <= h.x + h.w && dy >= h.y && dy <= h.y + h.h) return i;
    }
    return -1;
  }

  handlePointerMove(px, py) {
    const dx = this._toX(px);
    const dy = this._toY(py);
    if (this.dragHitIdx >= 0 && this.dragHitIdx < this.hitCount) {
      const h = this.hits[this.dragHitIdx];
      if (h.action === 'volHSlider') {
        const u = Math.max(0, Math.min(1, (dx - h.minX) / Math.max(1, h.maxX - h.minX)));
        this.onAction?.('setVolume', u);
        return true;
      }
      if (h.action === 'aquaFader') {
        const u = 1 - Math.max(0, Math.min(1, (dy - h.minY) / Math.max(1, h.maxY - h.minY)));
        const db = Math.round(((u * 24) - 12) * 2) / 2;
        this.onAction?.('eqBand', { band: h.param, db });
        return true;
      }
      if (h.action === 'aeroEqNode') {
        const uX = Math.max(0.01, Math.min(0.99, (dx - this._eqGraphX) / Math.max(1, this._eqGraphW)));
        const minL = Math.log10(24), spanL = Math.log10(20000) - minL;
        const hz = Math.round(Math.pow(10, minL + uX * spanL));
        const db = Math.round(Math.max(-12, Math.min(12, (this._eqMidY - dy) / Math.max(0.1, this._eqDbScale))) * 2) / 2;
        this.onAction?.('eqBandFull', { band: h.param, db, hz });
        return true;
      }
      if (h.action === 'volKnob') {
        const u = Math.max(0, Math.min(1, 1 - (dy - h.y) / Math.max(1, h.h)));
        this.onAction?.('setVolume', u);
        return true;
      }
    }
    this.hoverIdx = this._findHit(dx, dy);
    return this.hoverIdx >= 0;
  }

  handlePointerDown(px, py) {
    const dx = this._toX(px);
    const dy = this._toY(py);
    const idx = this._findHit(dx, dy);
    if (idx < 0) return false;
    const h = this.hits[idx];
    if (h.action === 'volHSlider' || h.action === 'aquaFader' || h.action === 'aeroEqNode' || h.action === 'volKnob') {
      this.dragHitIdx = idx;
      this.handlePointerMove(px, py);
      return true;
    }
    if (h.action === 'soundfield') {
      const target = String(h.param || 'hall');
      this.onAction?.('setSoundfield', this._curSoundfield === target ? 'off' : target);
      return true;
    }
    if (h.action === 'alchemyPalette') {
      this.alchemyPaletteIdx = Number.isInteger(h.param)
        ? h.param % AERO_ALCHEMY_PALETTES.length
        : (this.alchemyPaletteIdx + 1) % AERO_ALCHEMY_PALETTES.length;
      this.onAction?.('toast', `Alchemy Aura: ${AERO_ALCHEMY_PALETTES[this.alchemyPaletteIdx].name}`);
      return true;
    }
    if (h.action === 'pondPalette') {
      this.pondPaletteIdx = Number.isInteger(h.param)
        ? h.param % AERO_POND_PALETTES.length
        : (this.pondPaletteIdx + 1) % AERO_POND_PALETTES.length;
      this.onAction?.('toast', `Koi Pond: ${AERO_POND_PALETTES[this.pondPaletteIdx].name}`);
      return true;
    }
    if (h.action === 'toggleBentoScope') {
      this.bentoScope = !this.bentoScope;
      this.onAction?.('toast', this.bentoScope ? 'Crystal Amp: Stereo Oscilloscope' : 'Crystal Amp: 24-Band Spectrum');
      return true;
    }
    if (h.action === 'metroPalette') {
      this.metroPalIdx = Number.isInteger(h.param)
        ? h.param % AERO_METRO_PALETTES.length
        : (this.metroPalIdx + 1) % AERO_METRO_PALETTES.length;
      this.onAction?.('toast', `Frutiger Metro: ${AERO_METRO_PALETTES[this.metroPalIdx].name}`);
      return true;
    }
    if (h.action === 'pondSplash') {
      const idxR = this._ripHead;
      this._ripHead = (this._ripHead + 1) % this.ripX.length;
      this.ripX[idxR] = Math.max(0.05, Math.min(0.95, px / Math.max(1, this._lastW || 1000)));
      this.ripY[idxR] = Math.max(0.05, Math.min(0.95, py / Math.max(1, this._lastH || 600)));
      this.ripAge[idxR] = 0.01;
      this.ripStr[idxR] = 1.0;
      return true;
    }
    this.onAction?.(h.action, h.param);
    return true;
  }

  handlePointerUp() {
    this.dragHitIdx = -1;
  }

  /* ---------------- Signature Frutiger Aero Primitives ---------------- */
  _drawGlassPill(ctx, x, y, w, h, label, opts = {}) {
    const hitIdx = opts.action ? this._addHit(x, y, w, h, opts.action, opts.param) : -1;
    const hovered = hitIdx >= 0 && this.hoverIdx === hitIdx;
    const lit = !!opts.lit;
    const eco = !!opts.eco;
    const rx = opts.radius ?? h * 0.5;

    ctx.save();
    // Soft exterior glow when hovered or active
    ctx.fillStyle = lit
      ? (eco ? 'rgba(16, 210, 120, 0.32)' : 'rgba(6, 175, 255, 0.36)')
      : hovered ? 'rgba(122, 234, 254, 0.25)' : 'rgba(0, 12, 28, 0.28)';
    ctx.beginPath();
    ctx.roundRect(x - 1.5, y - 1.5, w + 3, h + 3, rx + 1.5);
    ctx.fill();

    // Base Gel gradient (cached by geometry & state — zero per-frame allocations)
    const stateTag = lit ? (eco ? 'le' : 'la') : (opts.silver ? 'sv' : 'dk');
    const g = this._lgrad(ctx, `gp:${stateTag}:${Math.round(y)}:${Math.round(h)}`, 0, y, 0, y + h,
      lit
        ? (eco
          ? [0, '#a8ff78', 0.49, '#19c972', 0.51, '#089e52', 1, '#58f2a8']
          : [0, '#9cf0ff', 0.48, '#1696f2', 0.52, '#0466c4', 1, '#43d2ff'])
        : opts.silver
          ? [0, '#ffffff', 0.49, '#dceaf7', 0.51, '#bfd4ea', 1, '#eef7ff']
          : [0, 'rgba(62, 92, 128, 0.92)', 0.49, 'rgba(26, 46, 74, 0.94)', 0.51, 'rgba(12, 26, 46, 0.96)', 1, 'rgba(26, 62, 102, 0.94)']);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, rx);
    ctx.fill();

    // Top 50% crisp specular glass glare cap (cached)
    const gloss = this._lgrad(ctx, `gg:${lit ? 1 : 0}:${Math.round(y)}:${Math.round(h)}`, 0, y + 1, 0, y + h * 0.5, [
      0, lit ? 'rgba(255,255,255,0.78)' : 'rgba(255,255,255,0.52)',
      1, 'rgba(255,255,255,0.06)',
    ]);
    ctx.fillStyle = gloss;
    ctx.beginPath();
    ctx.roundRect(x + 2, y + 1.5, w - 4, Math.max(4, h * 0.44), Math.max(2, rx - 2));
    ctx.fill();

    ctx.strokeStyle = lit ? '#bff5ff' : hovered ? '#7aeafe' : (opts.silver ? 'rgba(255,255,255,0.92)' : 'rgba(170,222,255,0.42)');
    ctx.lineWidth = hovered ? 1.4 : 1;
    ctx.beginPath();
    ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, rx);
    ctx.stroke();

    if (label) {
      ctx.font = `700 ${opts.fontSize || 9.5}px "Segoe UI", "Inter", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = (lit || !opts.silver) ? '#ffffff' : '#0b2545';
      ctx.fillText(label, x + w * 0.5, y + h * 0.52, w - 8);
    }
    ctx.restore();
  }

  _drawAquaOrb(ctx, cx, cy, r, iconType, lit = false, action = null, param = 0) {
    const hitIdx = action ? this._addHit(cx - r - 4, cy - r - 4, (r + 4) * 2, (r + 4) * 2, action, param) : -1;
    const hovered = hitIdx >= 0 && this.hoverIdx === hitIdx;
    ctx.save();
    const ok = `${Math.round(cx)}:${Math.round(cy)}:${Math.round(r)}`;

    // Halo drop aura (cached)
    const halo = this._rgrad(ctx, `oh:${ok}:${lit ? 2 : hovered ? 1 : 0}`, cx, cy, r * 0.4, cx, cy, r * 1.48, [
      0, lit ? 'rgba(56, 214, 255, 0.55)' : hovered ? 'rgba(122, 234, 254, 0.45)' : 'rgba(0, 112, 192, 0.28)',
      1, 'rgba(0, 112, 192, 0)',
    ]);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.48, 0, Math.PI * 2);
    ctx.fill();

    // Outer chrome ring (cached)
    const ring = this._lgrad(ctx, `or:${ok}`, cx, cy - r, cx, cy + r, [
      0, '#ffffff', 0.5, '#9cb4cc', 1, '#39526c',
    ]);
    ctx.fillStyle = ring;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 2.5, 0, Math.PI * 2);
    ctx.fill();

    // Glowing aqua sapphire sphere body (cached)
    const sph = this._rgrad(ctx, `os:${ok}:${lit ? 1 : 0}`, cx, cy + r * 0.25, r * 0.1, cx, cy, r,
      lit
        ? [0, '#92f8ff', 0.52, '#068be8', 1, '#023878']
        : [0, '#58c8f8', 0.55, '#0762ad', 1, '#051e3e']);
    ctx.fillStyle = sph;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Signature Aqua oval specular dome reflection at top (cached)
    const dome = this._lgrad(ctx, `od:${ok}`, cx, cy - r + 2, cx, cy, [
      0, 'rgba(255,255,255,0.88)', 1, 'rgba(255,255,255,0.05)',
    ]);
    ctx.fillStyle = dome;
    ctx.beginPath();
    ctx.ellipse(cx, cy - r * 0.42, r * 0.68, r * 0.40, 0, 0, Math.PI * 2);
    ctx.fill();

    // Inner transport glyph
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(0,40,90,0.45)';
    ctx.lineWidth = 1;
    if (iconType === 'play') {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.24, cy - r * 0.34);
      ctx.lineTo(cx + r * 0.38, cy);
      ctx.lineTo(cx - r * 0.24, cy + r * 0.34);
      ctx.closePath();
      ctx.fill();
    } else if (iconType === 'pause') {
      ctx.fillRect(cx - r * 0.28, cy - r * 0.32, r * 0.20, r * 0.64);
      ctx.fillRect(cx + r * 0.08, cy - r * 0.32, r * 0.20, r * 0.64);
    } else if (iconType === 'prev') {
      ctx.fillRect(cx - r * 0.36, cy - r * 0.28, r * 0.14, r * 0.56);
      ctx.beginPath();
      ctx.moveTo(cx + r * 0.34, cy - r * 0.28);
      ctx.lineTo(cx - r * 0.14, cy);
      ctx.lineTo(cx + r * 0.34, cy + r * 0.28);
      ctx.closePath(); ctx.fill();
    } else if (iconType === 'next') {
      ctx.fillRect(cx + r * 0.22, cy - r * 0.28, r * 0.14, r * 0.56);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.34, cy - r * 0.28);
      ctx.lineTo(cx + r * 0.14, cy);
      ctx.lineTo(cx - r * 0.34, cy + r * 0.28);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  _drawAeroBackdrop(ctx, w, h, data, variant = 'aqua') {
    const light = this.isLight;
    const key = `aerobg:${variant}:${w}:${h}:${light ? 1 : 0}`;
    let bg = this._grads.get(key);
    if (!bg) {
      bg = ctx.createLinearGradient(0, 0, w, h);
      if (variant === 'eco') {
        if (light) {
          bg.addColorStop(0, '#c8f0ff');
          bg.addColorStop(0.52, '#dcfce7');
          bg.addColorStop(1, '#bae6fd');
        } else {
          bg.addColorStop(0, '#041a2b');
          bg.addColorStop(0.5, '#072a36');
          bg.addColorStop(1, '#041c1a');
        }
      } else {
        if (light) {
          bg.addColorStop(0, '#bce8ff');
          bg.addColorStop(0.55, '#e8f7ff');
          bg.addColorStop(1, '#c5f2e8');
        } else {
          bg.addColorStop(0, '#031224');
          bg.addColorStop(0.48, '#062445');
          bg.addColorStop(1, '#041a28');
        }
      }
      this._grads.set(key, bg);
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Drifting ambient Frutiger aurora/bokeh orbs
    const energy = Math.min(1, (data.rmsLin || 0) * 4);
    if (ambientBackdrop.enabled && !light) {
      ctx.save();
      ctx.globalAlpha = 0.65;
      ambientBackdrop.render(ctx, w, h, energy, this._dt);
      ctx.restore();
    }
    const pulse = 0.75 + energy * 0.45;
    for (let i = 0; i < 14; i++) {
      const x = ((this.bokehX[i] + this._time * (0.008 + (i % 4) * 0.003)) % 1.2 - 0.1) * w;
      const y = (this.bokehY[i] + Math.sin(this._time * 0.45 + i) * 0.04) * h;
      const r = this.bokehR[i] * (0.85 + data.bass * 0.35);
      const col = i % 3 === 0 ? 'rgba(122, 234, 254,' : i % 3 === 1 ? 'rgba(146, 208, 80,' : 'rgba(255, 255, 255,';
      ctx.fillStyle = `${col} ${(light ? 0.22 : 0.09) * pulse})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /* ---------------- Master Render Router ---------------- */
  render(ctx, w, h, mode, data, eqGains, eqFreqs, eqQs, trackTitle, volume = 0.85, dt = 0.01667, isPlaying = false) {
    this.hitCount = 0;
    this.volume = volume;
    this._lastW = w;
    this._lastH = h;
    this._dt = dt > 0.0005 && dt < 0.1 ? dt : 0.01667;
    this._time += this._dt;
    this._curSpecSmooth = data.specSmooth || null;
    this._curSoundfield = data.soundfield || 'off';
    this._curPlaying = !!isPlaying;
    this._curEqFreqs = eqFreqs || AERO_EQ_FREQS;
    this._curEqQs = eqQs || null;

    const dims = `${w}x${h}:${this.isLight ? 1 : 0}`;
    if (this._gradDims !== dims) {
      this._gradDims = dims;
      this._grads.clear();
    }

    switch (mode) {
      case 'aero-wmp11':          this._drawWmp11Aero(ctx, w, h, data, eqGains, trackTitle); break;
      case 'aero-aqua-eq':        this._drawAquaEq(ctx, w, h, data, eqGains, trackTitle); break;
      case 'aero-alchemy':        this._drawAlchemy(ctx, w, h, data); break;
      case 'aero-biosphere':      this._drawBiosphere(ctx, w, h, data); break;
      case 'aero-vista-orb':      this._drawVistaOrb(ctx, w, h, data, eqGains, trackTitle); break;
      case 'aero-eco-pond':       this._drawEcoPond(ctx, w, h, data); break;
      case 'aero-winamp-modern':  this._drawWinampModern(ctx, w, h, data, eqGains, trackTitle); break;
      case 'aero-frutiger-metro': this._drawFrutigerMetro(ctx, w, h, data, trackTitle); break;
      default:                    this._drawWmp11Aero(ctx, w, h, data, eqGains, trackTitle); break;
    }
  }

  /* ========================================================================
     1. AERO MEDIA GLASS 11 (Vista / WMP 11 Interactive Aero Media Skin)
     ======================================================================== */
  _drawWmp11Aero(ctx, w, h, data, _eqGains, trackTitle) {
    this._drawAeroBackdrop(ctx, w, h, data, 'aqua');

    const refW = 1040, refH = 540;
    const scale = Math.min((w - 36) / refW, (h - 28) / refH, 1.48);
    const ox = Math.round((w - refW * scale) * 0.5);
    const oy = Math.round((h - refH * scale) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = scale;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);

    // Outer Aero frosted glass window frame + multi-stop chrome border (zero-blur layered halo)
    ctx.fillStyle = 'rgba(0, 14, 34, 0.36)';
    ctx.beginPath(); ctx.roundRect(-8, 10, refW + 16, refH + 12, 22); ctx.fill();
    ctx.fillStyle = 'rgba(0, 18, 42, 0.20)';
    ctx.beginPath(); ctx.roundRect(-16, 16, refW + 32, refH + 22, 28); ctx.fill();
    const frameGrad = this._lgrad(ctx, 'wmpFrame', 0, 0, 0, refH, [
      0, this.isLight ? 'rgba(244,251,255,0.88)' : 'rgba(26, 48, 76, 0.84)',
      0.09, this.isLight ? 'rgba(218,240,255,0.82)' : 'rgba(12, 24, 42, 0.90)',
      0.86, this.isLight ? 'rgba(196,230,252,0.88)' : 'rgba(8, 16, 28, 0.94)',
      1, this.isLight ? 'rgba(232,248,255,0.92)' : 'rgba(22, 46, 72, 0.90)',
    ]);
    ctx.fillStyle = frameGrad;
    ctx.beginPath();
    ctx.roundRect(0, 0, refW, refH, 16);
    ctx.fill();

    // Inner bright acrylic rim + top titlebar diagonal glass sheen
    ctx.strokeStyle = 'rgba(255,255,255,0.68)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(1, 1, refW - 2, refH - 2, 15.5); ctx.stroke();

    const titleSheen = this._lgrad(ctx, 'wmpSheen', 0, 0, 0, 42, [
      0, 'rgba(255,255,255,0.52)', 0.5, 'rgba(255,255,255,0.16)', 1, 'rgba(255,255,255,0)',
    ]);
    ctx.fillStyle = titleSheen;
    ctx.beginPath();
    ctx.roundRect(2, 2, refW - 4, 42, [14, 14, 4, 4]);
    ctx.fill();

    // Titlebar Header + Live Track & Pitch Status Pill
    ctx.font = '700 12px "Segoe UI", "Inter", system-ui, sans-serif';
    ctx.fillStyle = this.isLight ? '#092442' : '#eef8ff';
    ctx.textAlign = 'left';
    ctx.fillText('SONORA AERO  ·  MEDIA GLASS 11', 22, 27);

    const statusTxt = `${(trackTitle || 'STUDIO SYNTH').toUpperCase()}   ·   ${data.pitch.label || '—'}   ·   ${data.lufs > -68 ? data.lufs.toFixed(1) + ' LUFS' : '-∞'}`;
    ctx.font = '600 10px "JetBrains Mono", "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = this.isLight ? 'rgba(9,36,66,0.72)' : 'rgba(176,226,255,0.85)';
    ctx.textAlign = 'right';
    ctx.fillText(statusTxt, refW - 22, 27);

    // Central Recessed Glossy Aero Visualizer Viewport
    const vx = 22, vy = 48, vw = refW - 44, vh = 376;
    const screenGrad = this._lgrad(ctx, 'wmpScreen', vx, vy, vx, vy + vh, [
      0, '#021529', 0.45, '#04274a', 0.78, '#021121', 1, '#01070f',
    ]);
    ctx.fillStyle = screenGrad;
    ctx.beginPath();
    ctx.roundRect(vx, vy, vw, vh, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(122,234,254,0.42)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Clip to visualizer glass
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(vx + 2, vy + 2, vw - 4, vh - 4, 9);
    ctx.clip();

    // Ambient turquoise aurora haze behind bars
    const aurora = this._rgrad(ctx, 'wmpAurora', vx + vw * 0.5, vy + vh * 0.46, 20, vx + vw * 0.5, vy + vh * 0.46, vw * 0.52, [
      0, 'rgba(6, 178, 255, 0.28)', 0.55, 'rgba(16, 185, 129, 0.14)', 1, 'rgba(2, 16, 36, 0)',
    ]);
    ctx.fillStyle = aurora;
    ctx.fillRect(vx, vy, vw, vh);

    // 28 Glossy Liquid-Gel Battery/Aero Columns + Water Floor Reflection
    const bands = 28;
    const baseLine = vy + vh * 0.72;
    const maxColH = vh * 0.56;
    const colSpan = (vw - 64) / bands;
    const colW = colSpan * 0.72;
    const sr = data.sampleRate || 48000;
    const spec = data.specSmooth;
    const nBins = spec ? spec.length : data.freqMain.length;
    const binHz = (sr * 0.5) / nBins;
    const attA = 1 - Math.exp(-this._dt * 42);
    const relA = 1 - Math.exp(-this._dt * 26);
    const minL = Math.log10(32), spanL = Math.log10(16000) - minL;

    // Glossy water floor reflection horizon
    ctx.strokeStyle = 'rgba(122, 234, 254, 0.24)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(vx + 20, baseLine);
    ctx.lineTo(vx + vw - 20, baseLine);
    ctx.stroke();

    for (let i = 0; i < bands; i++) {
      const u = i / (bands - 1);
      const hz = Math.pow(10, minL + u * spanL);
      const bin = Math.min(nBins - 1, Math.max(1, (hz / binHz) | 0));
      const raw = spec ? spec[bin] : data.freqMain[bin] / 255;
      let lvl = this.barLevels[i] + (raw - this.barLevels[i]) * (raw > this.barLevels[i] ? attA : relA);
      if (lvl < 0.002) lvl = 0;
      this.barLevels[i] = lvl;
      let pk = Math.max(lvl, this.barPeaks[i] - 0.95 * this._dt);
      if (pk < 0.002) pk = 0;
      this.barPeaks[i] = pk;

      const x = vx + 32 + i * colSpan + (colSpan - colW) * 0.5;
      const bh = lvl * maxColH;
      if (bh > 1.2) {
        const barTop = baseLine - bh;
        const bgCol = this._lgrad(ctx, 'wmpBarShared', 0, baseLine - maxColH, 0, baseLine, [
          0, '#b8ff7a', 0.25, '#34f2b8', 0.65, '#12a8f6', 1, '#0354a6',
        ]);
        ctx.fillStyle = bgCol;
        ctx.beginPath();
        ctx.roundRect(x, barTop, colW, bh, 4);
        ctx.fill();

        // Inner vertical white glass highlight stripe (signature Frutiger Aero bead!)
        ctx.fillStyle = 'rgba(255,255,255,0.44)';
        ctx.fillRect(x + 2.5, barTop + 2, Math.max(2, colW * 0.28), Math.max(1, bh - 4));

        // Mirror reflection below horizon
        const refH = bh * 0.36;
        ctx.fillStyle = 'rgba(56, 200, 255, 0.16)';
        ctx.beginPath();
        ctx.roundRect(x, baseLine + 2, colW, refH, 3);
        ctx.fill();
      }

      // Floating glowing glass peak pearl (hidden when silent)
      if (pk > 0.006) {
        const pkY = baseLine - pk * maxColH - 6;
        ctx.fillStyle = '#e0fbff';
        ctx.beginPath();
        ctx.roundRect(x + 1, pkY, colW - 2, 3.5, 2);
        ctx.fill();
      }
    }

    // Subtle floating waveform ribbon gliding above the bars
    if (this.showEqLine) {
      const tL = data.timeL;
      ctx.beginPath();
      for (let i = 0; i <= 96; i++) {
        const u = i / 96;
        const sx = vx + 26 + u * (vw - 52);
        const sy = vy + vh * 0.22 - (tL[((u * 512) | 0)] || 0) * 34;
        if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      }
      ctx.strokeStyle = 'rgba(186, 244, 255, 0.58)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Diagonal curved Aero Glass Screen Reflection
    const glassArc = this._lgrad(ctx, 'wmpGlassArc', vx, vy, vx + vw * 0.4, vy + vh * 0.55, [
      0, 'rgba(255,255,255,0.16)', 0.5, 'rgba(255,255,255,0.03)', 0.52, 'rgba(255,255,255,0)',
    ]);
    ctx.fillStyle = glassArc;
    ctx.fillRect(vx, vy, vw, vh);
    ctx.restore();

    // Bottom Floating Sapphire Chrome Transport & DSP Pod
    const podY = vy + vh + 14;
    const podH = refH - podY - 12;
    const podGrad = this._lgrad(ctx, 'wmpPod', 22, podY, 22, podY + podH, [
      0, this.isLight ? 'rgba(255,255,255,0.82)' : 'rgba(28, 52, 82, 0.78)',
      0.5, this.isLight ? 'rgba(205,234,255,0.86)' : 'rgba(10, 22, 38, 0.88)',
      1, this.isLight ? 'rgba(182,222,250,0.92)' : 'rgba(16, 36, 62, 0.92)',
    ]);
    ctx.fillStyle = podGrad;
    ctx.beginPath();
    ctx.roundRect(22, podY, vw, podH, podH * 0.5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.58)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Left: Audio DSP Aero Pills (Bass+, Air+, Hall IR)
    this._drawGlassPill(ctx, 46, podY + 28, 86, 34, 'BASS +', { lit: !!data.dbfb, eco: true, action: 'dbfb' });
    this._drawGlassPill(ctx, 142, podY + 28, 86, 34, 'AIR +', { lit: !!data.dsee, action: 'dsee' });
    this._drawGlassPill(ctx, 238, podY + 28, 96, 34, 'HALL IR', { lit: data.soundfield === 'hall', action: 'soundfield', param: 'hall' });

    // Center: Iconic Glowing Chrome + Sapphire Sphere Play/Pause + Prev/Next Orbs
    const cxPod = refW * 0.5;
    this._drawAquaOrb(ctx, cxPod - 64, podY + podH * 0.5, 19, 'prev', false, 'prevPreset');
    this._drawAquaOrb(ctx, cxPod, podY + podH * 0.5, 29, this._curPlaying ? 'pause' : 'play', this._curPlaying, 'playPause');
    this._drawAquaOrb(ctx, cxPod + 64, podY + podH * 0.5, 19, 'next', false, 'nextPreset');

    // Right: Glowing Blue Gel Volume Slider + App Aero Theme Switcher
    const slX = refW - 355, slW = 165, slY = podY + podH * 0.5;
    this._addHit(slX - 8, slY - 16, slW + 16, 32, 'volHSlider', 0, 0, 0, slX, slX + slW);
    ctx.fillStyle = 'rgba(2, 12, 26, 0.72)';
    ctx.beginPath(); ctx.roundRect(slX, slY - 5, slW, 10, 5); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1; ctx.stroke();

    const vFillW = Math.max(8, this.volume * slW);
    const vGrad = this._lgrad(ctx, 'wmpVol', slX, slY - 5, slX + slW, slY + 5, [
      0, '#0070c0', 0.55, '#38bdf8', 1, '#92f8ff',
    ]);
    ctx.fillStyle = vGrad;
    ctx.beginPath(); ctx.roundRect(slX + 1, slY - 4, vFillW - 2, 8, 4); ctx.fill();

    // Volume thumb pearl orb
    const thumbX = slX + this.volume * slW;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(thumbX, slY, 8.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#068be8';
    ctx.beginPath(); ctx.arc(thumbX, slY, 4.5, 0, Math.PI * 2); ctx.fill();

    ctx.font = '700 8.5px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = this.isLight ? '#0b2545' : '#bce8ff';
    ctx.textAlign = 'center';
    ctx.fillText(`VOLUME  ${Math.round(this.volume * 100)}%`, slX + slW * 0.5, slY + 24);

    // Quick Aero Chrome UI Skin Toggle Button
    this._drawGlassPill(ctx, refW - 164, podY + 28, 122, 34, 'AERO UI SKIN', { lit: false, silver: this.isLight, action: 'cycleAeroTheme' });

    ctx.restore();
  }

  /* ========================================================================
     2. AQUA GLOSS 10-BAND EQ RACK (OS X Aqua + Hydro Liquid Faders)
     ======================================================================== */
  _drawAquaEq(ctx, w, h, data, eqGains, trackTitle) {
    this._drawAeroBackdrop(ctx, w, h, data, 'eco');

    const refW = 1080, refH = 520;
    const scale = Math.min((w - 36) / refW, (h - 28) / refH, 1.48);
    const ox = Math.round((w - refW * scale) * 0.5);
    const oy = Math.round((h - refH * scale) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = scale;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);

    // Pearl-Brushed Aqua Acrylic Console Housing (zero-blur layered halo)
    ctx.fillStyle = 'rgba(0, 20, 44, 0.30)';
    ctx.beginPath(); ctx.roundRect(-8, 10, refW + 16, refH + 12, 20); ctx.fill();
    ctx.fillStyle = 'rgba(0, 24, 52, 0.16)';
    ctx.beginPath(); ctx.roundRect(-16, 16, refW + 32, refH + 20, 26); ctx.fill();
    const bodyGrad = this._lgrad(ctx, 'aqBody', 0, 0, 0, refH, [
      0, '#f4fbff', 0.08, '#dff0fb', 0.88, '#c5e2f5', 1, '#e6f5ff',
    ]);
    ctx.fillStyle = bodyGrad;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 14); ctx.fill();

    // Subtle OS X Aqua Pinstripe Texture in header bar
    ctx.save();
    ctx.beginPath(); ctx.roundRect(0, 0, refW, 44, [14, 14, 0, 0]); ctx.clip();
    for (let y = 0; y < 44; y += 3) {
      ctx.fillStyle = 'rgba(255,255,255,0.42)';
      ctx.fillRect(0, y, refW, 1.5);
    }
    ctx.restore();

    // Aqua Traffic-Light Jewel Orbs & Title
    for (const [bx, col] of [[24, '#38bdf8'], [42, '#34d399'], [60, '#fbbf24']]) {
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(bx, 22, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath(); ctx.ellipse(bx - 1.5, 19.5, 3, 1.8, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.font = '700 12px "Segoe UI", "Inter", system-ui, sans-serif';
    ctx.fillStyle = '#092b4c';
    ctx.textAlign = 'left';
    ctx.fillText('AQUA GLOSS  ·  10-BAND PARAMETRIC LIQUID EQUALIZER', 82, 26);

    ctx.font = '600 10px "JetBrains Mono", "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = '#0f4c75';
    ctx.textAlign = 'right';
    ctx.fillText(`${(trackTitle || 'STUDIO SYNTH').toUpperCase()}   ·   ${data.sootheDepth > 0.01 ? 'SOOTHE ' + Math.round(data.sootheDepth * 100) + '%' : 'LINEAR'}`, refW - 22, 26);

    // Upper Hydro Pool Spectrum & Interactive Curve Glass Window
    const gx = 24, gy = 52, gw = refW - 48, gh = 176;
    const glassBg = this._lgrad(ctx, 'aqWin', gx, gy, gx, gy + gh, [
      0, '#02223d', 0.55, '#04385c', 1, '#031d32',
    ]);
    ctx.fillStyle = glassBg;
    ctx.beginPath(); ctx.roundRect(gx, gy, gw, gh, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const pX = gx + 14, pW = gw - 28, pY = gy + 12, pH = gh - 24;
    const midY = pY + pH * 0.5;
    const dbScale = (pH * 0.42) / 12;
    this._eqGraphX = pX;
    this._eqGraphW = pW;
    this._eqMidY = midY;
    this._eqDbScale = dbScale;

    // Horizon line & grid
    ctx.strokeStyle = 'rgba(122, 234, 254, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (this.showEqLine !== false) {
      ctx.moveTo(pX, midY); ctx.lineTo(pX + pW, midY);
    }
    for (const hz of [60, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]) {
      const fx = pX + ((Math.log10(hz) - Math.log10(24)) / (Math.log10(20000) - Math.log10(24))) * pW;
      ctx.moveTo(fx, pY); ctx.lineTo(fx, pY + pH);
    }
    ctx.stroke();

    // Live Hydro Pool Spectrum Fill
    const spec = data.specSmooth;
    const nBins = spec ? spec.length : data.freqMain.length;
    const binHz = (data.sampleRate * 0.5) / nBins;
    const minL = Math.log10(24), spanL = Math.log10(20000) - minL;
    ctx.beginPath();
    ctx.moveTo(pX, pY + pH);
    for (let i = 0; i < 96; i++) {
      const u = i / 95;
      const hz = Math.pow(10, minL + u * spanL);
      const bin = Math.min(nBins - 1, Math.max(1, (hz / binHz) | 0));
      const amp = spec ? spec[bin] : data.freqMain[bin] / 255;
      const sx = pX + u * pW;
      const sy = pY + pH - amp * (pH - 8);
      this._eqSpecX[i] = sx;
      this._eqSpecY[i] = sy;
      ctx.lineTo(sx, sy);
    }
    ctx.lineTo(pX + pW, pY + pH);
    ctx.closePath();
    const specFill = this._lgrad(ctx, 'aqSpec', pX, pY, pX, pY + pH, [
      0, 'rgba(122, 234, 254, 0.52)', 0.5, 'rgba(52, 211, 153, 0.32)', 1, 'rgba(6, 137, 228, 0.14)',
    ]);
    ctx.fillStyle = specFill;
    ctx.fill();
    ctx.strokeStyle = '#7aeafe';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(this._eqSpecX[0], this._eqSpecY[0]);
    for (let i = 1; i < 96; i++) ctx.lineTo(this._eqSpecX[i], this._eqSpecY[i]);
    ctx.stroke();

    // Live Aqua/Lime Summed Parametric EQ Curve + 5 Draggable Glass Beads (obeys EQ-Line toggle)
    if (this.showEqLine !== false) {
      const freqs = this._curEqFreqs || AERO_EQ_FREQS;
      ctx.beginPath();
      for (let i = 0; i <= 96; i++) {
        const u = i / 96;
        const hz = Math.pow(10, minL + u * spanL);
        let db = data.dbfb && hz < 120 ? 5.0 * Math.exp(-Math.pow(Math.log2(hz / 58), 2)) : 0;
        if (data.dsee && hz > 5500) db += 3.5 * Math.min(1, (hz - 5500) / 10500);
        for (let b = 0; b < 5; b++) {
          const g = eqGains[b] || 0;
          if (Math.abs(g) < 0.05) continue;
          const oct = Math.log2(hz / (freqs[b] || AERO_EQ_FREQS[b]));
          const qVal = this._curEqQs ? (this._curEqQs[b] || 1.0) : 1.0;
          if (b === 0) db += g / (1 + Math.exp(oct * 2.1));
          else if (b === 4) db += g / (1 + Math.exp(-oct * 2.1));
          else db += g * Math.exp(-(oct * oct) * (1.3 * qVal));
        }
        const cy = Math.max(pY + 4, Math.min(pY + pH - 4, midY - db * dbScale));
        if (i === 0) ctx.moveTo(pX + u * pW, cy); else ctx.lineTo(pX + u * pW, cy);
      }
      ctx.strokeStyle = '#a8ff78';
      ctx.lineWidth = 2.6;
      ctx.stroke();

      const beadCols = ['#38bdf8', '#2dd4bf', '#a3e635', '#7aeafe', '#0689e4'];
      for (let b = 0; b < 5; b++) {
        const fHz = freqs[b] || AERO_EQ_FREQS[b];
        const bx = pX + ((Math.log10(fHz) - minL) / spanL) * pW;
        const by = Math.max(pY + 10, Math.min(pY + pH - 10, midY - (eqGains[b] || 0) * dbScale));
        this._addHit(bx - 12, by - 12, 24, 24, 'aeroEqNode', b);
        ctx.fillStyle = beadCols[b];
        ctx.beginPath(); ctx.arc(bx, by, 7.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.82)';
        ctx.beginPath(); ctx.ellipse(bx - 1.5, by - 2.5, 3.5, 2, 0, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Bottom Section: 10 Translucent Liquid-Gel Faders (mapped smoothly across 5 EQ bands!)
    const fTop = gy + gh + 22, fBot = refH - 78, fH = fBot - fTop;
    const slotW = (refW - 280) / 10;
    const fStartX = 32;
    const fZeroY = fTop + fH * 0.5;

    for (let b = 0; b < 10; b++) {
      const paramBand = Math.min(4, Math.floor(b / 2));
      const gDb = eqGains[paramBand] || 0;
      const fx = fStartX + b * slotW + slotW * 0.5;
      const norm = (Math.max(-12, Math.min(12, gDb)) + 12) / 24;
      const knobY = fBot - norm * fH;

      this._addHit(fx - 18, fTop - 6, 36, fH + 12, 'aquaFader', paramBand, fTop, fBot);

      // Recessed liquid groove
      ctx.fillStyle = 'rgba(9, 43, 76, 0.16)';
      ctx.beginPath(); ctx.roundRect(fx - 5, fTop, 10, fH, 5); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1; ctx.stroke();

      // Liquid gel fill bar from center 0dB line
      const barTop = Math.min(knobY, fZeroY);
      const barH = Math.abs(knobY - fZeroY);
      if (barH > 2) {
        const fg = this._lgrad(ctx, `aqFad:${b}:${gDb >= 0 ? 'p' : 'n'}`, fx - 4, barTop, fx + 4, barTop + barH, [
          0, b % 2 === 0 ? '#7aeafe' : '#a8ff78',
          1, b % 2 === 0 ? '#0689e4' : '#10b981',
        ]);
        ctx.fillStyle = fg;
        ctx.beginPath(); ctx.roundRect(fx - 3.5, barTop, 7, barH, 3.5); ctx.fill();
      }

      // Glossy Liquid Gel Cap Thumb
      ctx.fillStyle = 'rgba(0, 28, 56, 0.24)';
      ctx.beginPath(); ctx.roundRect(fx - 13, knobY - 6, 28, 16, 8); ctx.fill();

      ctx.save();
      ctx.translate(fx, knobY);
      ctx.fillStyle = this._lgrad(ctx, 'aqCapThumb', 0, -8, 0, 8, [
        0, '#ffffff', 0.5, '#cfe8fb', 1, '#ffffff',
      ]);
      ctx.beginPath(); ctx.roundRect(-14, -8, 28, 16, 8); ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();

      // Inner blue jewel bar
      ctx.fillStyle = b % 2 === 0 ? '#0689e4' : '#10b981';
      ctx.beginPath(); ctx.roundRect(fx - 8, knobY - 1.5, 16, 3, 1.5); ctx.fill();

      ctx.font = '700 8.5px "SF Mono", ui-monospace, monospace';
      ctx.fillStyle = '#0f3d66';
      ctx.textAlign = 'center';
      ctx.fillText(AERO_10_LABELS[b], fx, fBot + 16);
    }

    // Right Utility Bay (Aqua Gel Controls + Play Orb)
    const rX = refW - 224;
    this._drawGlassPill(ctx, rX, fTop + 2, 92, 32, 'CONTOUR', { lit: !!data.dbfb, eco: true, action: 'dbfb' });
    this._drawGlassPill(ctx, rX + 102, fTop + 2, 92, 32, 'AIR HX', { lit: !!data.dsee, action: 'dsee' });
    this._drawGlassPill(ctx, rX, fTop + 44, 92, 32, 'HALL IR', { lit: data.soundfield === 'hall', action: 'soundfield', param: 'hall' });
    this._drawGlassPill(ctx, rX + 102, fTop + 44, 92, 32, 'FLAT EQ', { lit: false, silver: true, action: 'eqPreset', param: 'flat' });

    this._drawGlassPill(ctx, rX, fTop + 88, 92, 32, 'SOOTHE', { lit: (data.sootheDepth || 0) > 0.05, eco: true, action: 'setSootheDepth', param: (data.sootheDepth || 0) > 0.05 ? 0 : 0.65 });
    this._drawGlassPill(ctx, rX + 102, fTop + 88, 92, 32, 'MASTER', { lit: false, silver: true, action: 'eqPreset', param: 'sonyClear' });

    this._drawAquaOrb(ctx, rX + 46, fTop + 158, 22, this._curPlaying ? 'pause' : 'play', this._curPlaying, 'playPause');
    this._drawGlassPill(ctx, rX + 86, fTop + 141, 108, 34, 'AERO THEME', { lit: false, silver: true, action: 'cycleAeroTheme' });

    // Bottom status pill strip
    this._drawGlassPill(ctx, 32, refH - 44, 152, 26, `CORR ${(data.corr >= 0 ? '+' : '') + data.corr.toFixed(2)}  ·  ${data.bpm || '—'} BPM`, { silver: true });
    this._drawGlassPill(ctx, 196, refH - 44, 168, 26, `DRAG 10 GEL FADERS OR NODES`, { silver: true });

    ctx.restore();
  }

  /* ========================================================================
     3. ALCHEMY LIQUID AURA (240 FPS WMP Alchemy + Glossy Bokeh Ribbon Spirograph)
     ======================================================================== */
  _drawAlchemy(ctx, w, h, data) {
    this._offX = 0; this._offY = 0; this._scale = 1;
    const pal = AERO_ALCHEMY_PALETTES[this.alchemyPaletteIdx % AERO_ALCHEMY_PALETTES.length];
    const [c0, c1, c2, c3] = pal.cols;

    // Gentle persistence fade instead of hard clear for liquid silk trails
    const fadeA = Math.min(0.32, Math.max(0.06, 1 - Math.exp(-this._dt * 9)));
    ctx.fillStyle = this.isLight
      ? `rgba(232, 246, 255, ${fadeA.toFixed(2)})`
      : `rgba(2, 11, 24, ${fadeA.toFixed(2)})`;
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5, cy = h * 0.48;
    const baseR = Math.min(w, h) * 0.34;
    const t = this._time;
    const bassBoost = 1 + data.bass * 0.58;
    if (ambientBackdrop.enabled && !this.isLight) {
      ctx.save();
      ctx.globalAlpha = 0.22;
      ambientBackdrop.render(ctx, w, h, Math.min(1, (data.rmsLin || 0) * 4), this._dt);
      ctx.restore();
    }

    // Radiant Aero Aqua/Lime center glow orb
    const gOrb = this._rgrad(ctx, `alchCenter:${this.alchemyPaletteIdx}`, cx, cy, 4, cx, cy, baseR * 1.45, [
      0, this.isLight ? 'rgba(6, 137, 228, 0.16)' : 'rgba(122, 234, 254, 0.22)',
      0.5, 'rgba(16, 185, 129, 0.08)',
      1, 'rgba(0,0,0,0)',
    ]);
    ctx.fillStyle = gOrb;
    ctx.beginPath(); ctx.arc(cx, cy, baseR * 1.45, 0, Math.PI * 2); ctx.fill();

    // 4 Flowing Harmonic Lissajous / Rose Ribbons (driven directly by float FFT + time waveform)
    const spec = data.specSmooth;
    const f = data.freqMain;
    const tL = data.timeL;
    const strokeCols = [c0, c1, c2, c3];
    const pts = 128;

    for (let layer = 0; layer < 4; layer++) {
      const fA = 2 + layer;
      const fB = 3 + ((layer * 2) % 5);
      const ph = t * (0.42 + layer * 0.14) + data.mid * 0.72;
      const rad = baseR * (0.58 + layer * 0.14) * bassBoost;

      for (let i = 0; i < pts; i++) {
        const u = i / (pts - 1);
        const theta = u * Math.PI * 2;
        const bin = 2 + ((Math.pow(u, 1.85) * 410) | 0);
        const specMag = spec ? spec[Math.min(spec.length - 1, bin)] : (f[Math.min(f.length - 1, bin)] / 255);
        const wSample = tL[(i * 4) % tL.length] || 0;
        const rMod = rad * (0.64 + specMag * 0.68 + wSample * 0.24);
        this._alchX[i] = cx + Math.cos(theta * fA + ph) * rMod * 0.85 + Math.sin(theta + ph * 0.7) * (rad * 0.34);
        this._alchY[i] = cy + Math.sin(theta * fB - ph * 0.85) * rMod * 0.72 + Math.cos(theta * 2 - ph) * (rad * 0.24);
      }

      ctx.beginPath();
      ctx.moveTo(this._alchX[0], this._alchY[0]);
      for (let i = 1; i < pts; i++) {
        const xc = (this._alchX[i - 1] + this._alchX[i]) * 0.5;
        const yc = (this._alchY[i - 1] + this._alchY[i]) * 0.5;
        ctx.quadraticCurveTo(this._alchX[i - 1], this._alchY[i - 1], xc, yc);
      }
      ctx.closePath();
      ctx.strokeStyle = strokeCols[layer];
      ctx.globalAlpha = layer === 0 ? 0.88 : 0.56;
      ctx.lineWidth = layer === 0 ? 2.8 : 1.9;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Specular Bokeh Soap Beads along orbital rings
    for (let i = 0; i < 12; i++) {
      const a = t * (0.28 + (i % 3) * 0.11) + (i / 12) * Math.PI * 2;
      const dist = baseR * (0.35 + (i % 4) * 0.24) * bassBoost;
      const bx = cx + Math.cos(a) * dist * 1.18;
      const by = cy + Math.sin(a * 1.3) * dist * 0.78;
      const br = 5 + data.high * 18 + (i % 3) * 3;
      ctx.strokeStyle = c0;
      ctx.globalAlpha = 0.58;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.beginPath(); ctx.arc(bx - br * 0.32, by - br * 0.32, br * 0.24, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Clean Aero Glass Pill Bar at Bottom to Morph/Switch Alchemy Palette
    this._drawGlassPill(ctx, cx - 108, h - 48, 216, 30, `ALCHEMY · ${pal.name} ↻`, { lit: false, silver: this.isLight, action: 'alchemyPalette', param: (this.alchemyPaletteIdx + 1) % AERO_ALCHEMY_PALETTES.length });
  }

  /* ========================================================================
     4. HYDRO BIOSPHERE (Sunlit Caustic Water, Refractive Bubbles & Eco Spectrum)
     ======================================================================== */
  _drawBiosphere(ctx, w, h, data) {
    this._offX = 0; this._offY = 0; this._scale = 1;
    const light = this.isLight;

    // Deep sunlit lagoon gradient
    const waterG = this._lgrad(ctx, `bioWater:${light}`, 0, 0, 0, h, [
      0, light ? '#a5f3fc' : '#063963',
      0.32, light ? '#bae6fd' : '#05294a',
      0.75, light ? '#99f6e4' : '#031d2e',
      1, light ? '#6ee7b7' : '#021218',
    ]);
    ctx.fillStyle = waterG;
    ctx.fillRect(0, 0, w, h);

    const energy = Math.min(1, (data.rmsLin || 0) * 4);

    // Volumetric underwater crepuscular sunbeams slicing from top
    ctx.save();
    for (let r = 0; r < 6; r++) {
      const rx0 = w * (0.12 + r * 0.15) + Math.sin(this._time * 0.35 + r) * 38;
      const rwTop = 36 + (r % 2) * 28;
      const rwBot = 120 + energy * 90;
      const rayGrad = this._lgrad(ctx, `bioRay:${r}:${light}`, rx0, 0, rx0 + 80, h * 0.85, [
        0, light ? 'rgba(255,255,255,0.44)' : 'rgba(122, 234, 254, 0.14)',
        1, 'rgba(122, 234, 254, 0)',
      ]);
      ctx.fillStyle = rayGrad;
      ctx.beginPath();
      ctx.moveTo(rx0, 0);
      ctx.lineTo(rx0 + rwTop, 0);
      ctx.lineTo(rx0 + rwBot + 70, h * 0.9);
      ctx.lineTo(rx0 - 30, h * 0.9);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Shimmering Live Water Surface Ceiling (modulated by audio waveform + bass swell)
    const surfY = Math.max(46, h * 0.14);
    const tL = data.timeL;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(w, 0);
    for (let i = 64; i >= 0; i--) {
      const u = i / 64;
      const wx = u * w;
      const waveOff = Math.sin(u * 9 + this._time * 2.2) * (6 + data.bass * 12)
        + (tL[((u * 512) | 0)] || 0) * 18;
      ctx.lineTo(wx, surfY + waveOff);
    }
    ctx.closePath();
    ctx.fillStyle = light ? 'rgba(255,255,255,0.52)' : 'rgba(122, 234, 254, 0.20)';
    ctx.fill();

    // Update & Draw 120 Translucent Refractive Soap/Water Bubbles (Zero Allocation)
    const riseMul = this._dt * (1 + energy * 2.6 + data.bass * 1.4);
    for (let i = 0; i < this.bubCount; i++) {
      this.bubY[i] -= this.bubSpd[i] * riseMul;
      if (!Number.isFinite(this.bubY[i]) || this.bubY[i] < 0.08) {
        this.bubY[i] = 1.06;
        this.bubX[i] = ((i * 0.6180339887 + this._time * 0.07) % 1);
      }
      const bx = this.bubX[i] * w + Math.sin(this._time * 1.8 + this.bubWob[i]) * (8 + data.mid * 16);
      const by = this.bubY[i] * h;
      const br = this.bubR[i] * (0.9 + (i % 3 === 0 ? data.high * 0.35 : 0));

      ctx.strokeStyle = light
        ? (i % 2 === 0 ? 'rgba(255,255,255,0.92)' : 'rgba(6, 137, 228, 0.56)')
        : (i % 2 === 0 ? 'rgba(186, 244, 255, 0.65)' : 'rgba(146, 208, 80, 0.48)');
      ctx.lineWidth = 1.3;
      ctx.fillStyle = light ? 'rgba(255,255,255,0.22)' : 'rgba(122, 234, 254, 0.11)';
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Glossy top-left bubble crescent shine
      ctx.fillStyle = 'rgba(255,255,255,0.82)';
      ctx.beginPath();
      ctx.ellipse(bx - br * 0.34, by - br * 0.34, Math.max(1.5, br * 0.28), Math.max(1, br * 0.16), -0.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Foreground Liquid Glass Spectrum Horizon (Emerald -> Aqua Curve + Peak Orbs)
    const spec = data.specSmooth;
    const f = data.freqMain;
    const nBins = spec ? spec.length : f.length;
    const binHz = ((data.sampleRate || 48000) * 0.5) / nBins;
    const floorY = h - 26;
    const maxH = h * 0.46;
    const minL = Math.log10(28), spanL = Math.log10(16000) - minL;

    ctx.beginPath();
    ctx.moveTo(0, floorY);
    for (let i = 0; i <= 95; i++) {
      const u = i / 95;
      const hz = Math.pow(10, minL + u * spanL);
      const bin = Math.min(nBins - 1, Math.max(1, (hz / binHz) | 0));
      const amp = spec ? spec[bin] : f[bin] / 255;
      ctx.lineTo(u * w, floorY - amp * maxH);
    }
    ctx.lineTo(w, floorY);
    ctx.closePath();

    const hydroG = this._lgrad(ctx, `bioSpec:${light}`, 0, floorY - maxH, 0, floorY, [
      0, light ? 'rgba(6, 137, 228, 0.48)' : 'rgba(122, 234, 254, 0.48)',
      0.55, light ? 'rgba(16, 185, 129, 0.32)' : 'rgba(52, 211, 153, 0.28)',
      1, 'rgba(16, 185, 129, 0.04)',
    ]);
    ctx.fillStyle = hydroG;
    ctx.fill();

    ctx.strokeStyle = light ? '#0284c7' : '#a8ff78';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = 0; i <= 95; i++) {
      const u = i / 95;
      const hz = Math.pow(10, minL + u * spanL);
      const bin = Math.min(nBins - 1, Math.max(1, (hz / binHz) | 0));
      const amp = spec ? spec[bin] : f[bin] / 255;
      const y = floorY - amp * maxH;
      if (i === 0) ctx.moveTo(u * w, y); else ctx.lineTo(u * w, y);
    }
    ctx.stroke();

    // Subtle ecological readout
    ctx.font = '600 10px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = light ? 'rgba(9, 43, 76, 0.65)' : 'rgba(186, 244, 255, 0.65)';
    ctx.textAlign = 'center';
    ctx.fillText(`HYDRO BIOSPHERE  ·  ${data.pitch.label !== '—' ? data.pitch.label + ' (' + data.pitch.freq.toFixed(1) + ' Hz)' : 'AQUA ECO'}  ·  CORR ${(data.corr >= 0 ? '+' : '') + data.corr.toFixed(2)}`, w * 0.5, h - 10);
  }

  /* ========================================================================
     5. VISTA AERO GADGET & ORB (Analog Glass VU Meters + Pearl Orb + DSP Pills)
     ======================================================================== */
  _drawVistaOrb(ctx, w, h, data, _eqGains, trackTitle) {
    this._drawAeroBackdrop(ctx, w, h, data, 'emerald');
    const light = this.isLight;

    const refW = 1020, refH = 540;
    const scale = Math.min((w - 36) / refW, (h - 28) / refH, 1.48);
    const ox = Math.round((w - refW * scale) * 0.5);
    const oy = Math.round((h - refH * scale) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = scale;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);

    // Outer frosted acrylic Aero glass frame (zero-blur layered halo)
    ctx.fillStyle = 'rgba(0, 16, 36, 0.36)';
    ctx.beginPath(); ctx.roundRect(-8, 10, refW + 16, refH + 10, 24); ctx.fill();
    ctx.fillStyle = 'rgba(0, 20, 44, 0.18)';
    ctx.beginPath(); ctx.roundRect(-16, 15, refW + 32, refH + 18, 30); ctx.fill();
    const winG = this._lgrad(ctx, `vistaFrame:${light}`, 0, 0, 0, refH, [
      0, light ? 'rgba(244, 252, 255, 0.88)' : 'rgba(28, 56, 86, 0.86)',
      0.16, light ? 'rgba(218, 244, 255, 0.84)' : 'rgba(12, 30, 52, 0.90)',
      0.85, light ? 'rgba(202, 236, 250, 0.90)' : 'rgba(6, 18, 34, 0.94)',
      1, light ? 'rgba(232, 250, 255, 0.92)' : 'rgba(20, 50, 78, 0.92)',
    ]);
    ctx.fillStyle = winG;
    ctx.beginPath();
    ctx.roundRect(0, 0, refW, refH, 18);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.72)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.roundRect(1, 1, refW - 2, refH - 2, 17); ctx.stroke();

    // Diagonal glass title glare
    const sheen = this._lgrad(ctx, 'vistaSheen', 0, 0, refW * 0.45, 70, [
      0, 'rgba(255,255,255,0.44)', 0.5, 'rgba(255,255,255,0.14)', 1, 'rgba(255,255,255,0)',
    ]);
    ctx.fillStyle = sheen;
    ctx.beginPath(); ctx.roundRect(2, 2, refW - 4, 44, [16, 16, 4, 4]); ctx.fill();

    // Title & Theme switcher
    ctx.font = '700 12px "Segoe UI", "Inter", system-ui, sans-serif';
    ctx.fillStyle = light ? '#092442' : '#e0f7ff';
    ctx.textAlign = 'left';
    ctx.fillText('SONORA VISTA GADGET  ·  AERO GLASS METER & DSP ORB', 22, 28);
    ctx.font = '600 11px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = light ? '#0468c8' : '#7aeafe';
    ctx.textAlign = 'right';
    ctx.fillText(`${(trackTitle || 'No Audio').slice(0, 34)}  ·  LUFS ${data.lufs.toFixed(1)}`, refW - 150, 28);
    this._drawGlassPill(ctx, refW - 134, 10, 114, 24, light ? '☀ AERO DAY' : '☾ AERO GLASS', { silver: light, lit: !light, action: 'cycleAeroTheme' });

    // Dual Domed Analog Glass VU Gadget Pods (Left & Right Channels, logarithmic -56..-4 dB broadcast scale)
    const lufsFloor = Number.isFinite(data.lufs) ? data.lufs - 2.5 : -60;
    const kickLift = (data.rmsLin || 0) * 14;
    const dbL = (Number.isFinite(data.dbL) ? Math.max(data.dbL, lufsFloor) : lufsFloor) + kickLift;
    const dbR = (Number.isFinite(data.dbR) ? Math.max(data.dbR, lufsFloor) : lufsFloor) + kickLift;
    const tgtL = Math.max(0.06, Math.min(1, (dbL + 56) / 52));
    const tgtR = Math.max(0.06, Math.min(1, (dbR + 56) / 52));
    const vuLerp = 1 - Math.exp(-this._dt * 18);
    this._vuNeedleL += (tgtL - this._vuNeedleL) * vuLerp;
    this._vuNeedleR += (tgtR - this._vuNeedleR) * vuLerp;
    const pkDecay = Math.exp(-this._dt * 1.45);
    if (this._vuPeakL === undefined) { this._vuPeakL = tgtL; this._vuPeakR = tgtR; }
    this._vuPeakL = tgtL > this._vuPeakL ? tgtL : Math.max(this._vuNeedleL, this._vuPeakL * pkDecay);
    this._vuPeakR = tgtR > this._vuPeakR ? tgtR : Math.max(this._vuNeedleR, this._vuPeakR * pkDecay);

    const drawVuPod = (vx, vy, vw, vh, label, val, pkVal) => {
      const podG = this._lgrad(ctx, `vuPod:${vx}:${light}`, vx, vy, vx, vy + vh, [
        0, '#07223d', 0.55, '#0b355e', 1, '#041426',
      ]);
      ctx.fillStyle = podG;
      ctx.beginPath(); ctx.roundRect(vx, vy, vw, vh, 14); ctx.fill();
      ctx.strokeStyle = 'rgba(148, 226, 255, 0.56)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Domed Warm-Backlit Scale Arc
      const mx = vx + vw * 0.5, my = vy + vh * 0.88, mr = vw * 0.39;
      ctx.strokeStyle = 'rgba(122, 234, 254, 0.32)';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(mx, my, mr, -Math.PI * 0.82, -Math.PI * 0.32); ctx.stroke();
      ctx.strokeStyle = '#ff6b52';
      ctx.beginPath(); ctx.arc(mx, my, mr, -Math.PI * 0.32, -Math.PI * 0.18); ctx.stroke();

      for (let t = 0; t <= 8; t++) {
        const a = -Math.PI * 0.82 + (t / 8) * (Math.PI * 0.64);
        ctx.strokeStyle = t >= 7 ? '#ff8e72' : '#d8f6ff';
        ctx.lineWidth = t % 2 === 0 ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(mx + Math.cos(a) * (mr - 9), my + Math.sin(a) * (mr - 9));
        ctx.lineTo(mx + Math.cos(a) * (mr + 4), my + Math.sin(a) * (mr + 4));
        ctx.stroke();
      }

      // Floating Peak Hold Marker Tick along Scale Perimeter
      const pa = -Math.PI * 0.82 + pkVal * (Math.PI * 0.64);
      ctx.strokeStyle = pkVal > 0.78 ? '#fbbf24' : '#38ef7d';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(mx + Math.cos(pa) * (mr - 12), my + Math.sin(pa) * (mr - 12));
      ctx.lineTo(mx + Math.cos(pa) * (mr + 6), my + Math.sin(pa) * (mr + 6));
      ctx.stroke();

      // Luminous Pearl VU Needle (dual-pass bloom, zero shadowBlur)
      const na = -Math.PI * 0.82 + val * (Math.PI * 0.64);
      const nx = mx + Math.cos(na) * (mr - 3), ny = my + Math.sin(na) * (mr - 3);
      ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(nx, ny);
      ctx.strokeStyle = 'rgba(122, 234, 254, 0.30)'; ctx.lineWidth = 7; ctx.stroke();
      ctx.strokeStyle = '#a8ff78'; ctx.lineWidth = 2.6; ctx.stroke();

      ctx.fillStyle = '#d4f3ff';
      ctx.beginPath(); ctx.arc(mx, my, 7, 0, Math.PI * 2); ctx.fill();

      ctx.font = '700 10px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#9be8ff';
      ctx.textAlign = 'left';
      ctx.fillText(label, vx + 14, vy + 22);
      ctx.textAlign = 'right';
      ctx.fillText(`${(val * 100).toFixed(0)}%`, vx + vw - 14, vy + 22);

      // Top Convex Glass Glint
      const gl = this._lgrad(ctx, `vuGl:${vx}`, vx, vy + 2, vx, vy + vh * 0.42, [
        0, 'rgba(255,255,255,0.28)', 1, 'rgba(255,255,255,0)',
      ]);
      ctx.fillStyle = gl;
      ctx.beginPath(); ctx.roundRect(vx + 4, vy + 3, vw - 8, vh * 0.38, 10); ctx.fill();
    };

    drawVuPod(26, 62, 316, 178, 'CH-L ANALOG VU', this._vuNeedleL, this._vuPeakL);
    drawVuPod(refW - 342, 62, 316, 178, 'CH-R ANALOG VU', this._vuNeedleR, this._vuPeakR);

    // Center Vista Glass Telemetry Ring + Iconic Glowing Pearl Start/Play Orb
    const cx = refW * 0.5, cy = 152, orbR = 54 + data.bass * 6;
    const spec = data.specSmooth;
    const nBins = spec ? spec.length : data.freqMain.length;
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2 - Math.PI * 0.5;
      const bin = Math.min(nBins - 1, Math.max(1, ((i / 36) * (nBins * 0.42)) | 0));
      const amp = spec ? spec[bin] : data.freqMain[bin] / 255;
      const rIn = orbR + 10, rOut = rIn + 6 + amp * 34;
      ctx.strokeStyle = i % 2 === 0 ? '#7aeafe' : '#a8ff78';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn);
      ctx.lineTo(cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut);
      ctx.stroke();
    }
    this._drawAquaOrb(ctx, cx, cy, orbR, this._curPlaying ? 'pause' : 'play', true, 'playPause', 0);

    // Translucent Liquid Spectrum Dock Widget (Center Middle)
    const sx = 26, sy = 258, sw = refW - 52, sh = 148;
    const specBg = this._lgrad(ctx, `vistaSpec:${light}`, sx, sy, sx, sy + sh, [
      0, '#031930', 1, '#020e1c',
    ]);
    ctx.fillStyle = specBg;
    ctx.beginPath(); ctx.roundRect(sx, sy, sw, sh, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(122, 234, 254, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const cols = 32;
    const barSpan = (sw - 40) / cols;
    const attA = 1 - Math.exp(-this._dt * 36);
    const relA = 1 - Math.exp(-this._dt * 26);
    const sr = data.sampleRate || 48000;
    const binHz = (sr * 0.5) / nBins;
    const minL = Math.log10(32), spanL = Math.log10(16000) - minL;
    // One fixed-span gradient for every bar (the old per-bar/per-height cache key grew without bound).
    const barBase = sy + sh - 12;
    const vbG = this._lgrad(ctx, `vbBar:${Math.round(sy)}:${Math.round(sh)}`, 0, sy + 16, 0, barBase, [
      0, '#bef264', 0.4, '#38bdf8', 1, '#0369a1',
    ]);
    for (let i = 0; i < cols; i++) {
      const idxB = i < 28 ? i : 27;
      const u = i / (cols - 1);
      const hz = Math.pow(10, minL + u * spanL);
      const bin = Math.min(nBins - 1, Math.max(1, (hz / binHz) | 0));
      const raw = spec ? spec[bin] : data.freqMain[bin] / 255;
      let lvl = i < 28
        ? (this.barLevels[idxB] + (raw - this.barLevels[idxB]) * (raw > this.barLevels[idxB] ? attA : relA))
        : raw;
      if (lvl < 0.002) lvl = 0;
      if (i < 28) this.barLevels[idxB] = lvl;

      const bh = lvl * (sh - 28);
      if (bh < 0.75) continue;
      const bx = sx + 20 + i * barSpan;
      const by = barBase - bh;
      ctx.fillStyle = vbG;
      ctx.beginPath(); ctx.roundRect(bx + 2, by, barSpan - 6, bh, Math.min(3, bh * 0.5)); ctx.fill();
      if (bh > 3) {
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.fillRect(bx + 4, by + 1, Math.max(2, (barSpan - 6) * 0.3), bh - 2);
      }
    }

    // Bottom Row: EQ Curve Quick Gel Pills + Soundfield Selector + Interactive Master Volume Bar
    ctx.font = '700 10px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = light ? '#09345c' : '#9be8ff';
    ctx.textAlign = 'left';
    ctx.fillText('AERO EQ CURVES:', 28, 434);
    const eqKeys = [
      ['flat', 'FLAT'],
      ['sonyClear', 'CLEAR'],
      ['warm', 'WARM'],
      ['sub', 'BASS GEL'],
    ];
    for (let i = 0; i < eqKeys.length; i++) {
      this._drawGlassPill(ctx, 28 + i * 84, 444, 78, 30, eqKeys[i][1], { silver: light, action: 'eqPreset', param: eqKeys[i][0] });
    }

    ctx.fillStyle = light ? '#09345c' : '#9be8ff';
    ctx.fillText('ACOUSTIC CHAMBER:', 386, 434);
    const sfKeys = [
      ['hall', 'HALL'],
      ['plate', 'PLATE'],
      ['stadium', 'ARENA'],
    ];
    for (let i = 0; i < sfKeys.length; i++) {
      const lit = data.soundfield === sfKeys[i][0];
      this._drawGlassPill(ctx, 386 + i * 84, 444, 78, 30, sfKeys[i][1], { lit, eco: lit, silver: light && !lit, action: 'soundfield', param: sfKeys[i][0] });
    }

    // Interactive Transport + Volume Gel Slider
    this._drawAquaOrb(ctx, 682, 464, 18, 'prev', false, 'prev', 0);
    this._drawAquaOrb(ctx, 730, 464, 18, 'next', false, 'next', 0);

    const vxBar = 772, vyBar = 456, vwBar = 216, vhBar = 16;
    this._addHit(vxBar - 6, vyBar - 12, vwBar + 12, vhBar + 24, 'volHSlider', 0, 0, 0, vxBar, vxBar + vwBar);
    ctx.fillStyle = light ? 'rgba(9, 43, 76, 0.22)' : 'rgba(255,255,255,0.12)';
    ctx.beginPath(); ctx.roundRect(vxBar, vyBar, vwBar, vhBar, 8); ctx.fill();
    const fillW = Math.max(10, vwBar * Math.max(0, Math.min(1, this.volume)));
    const vg = this._lgrad(ctx, 'vistaVol', vxBar, vyBar, vxBar + vwBar, vyBar, [
      0, '#0284c7', 0.6, '#38bdf8', 1, '#a8ff78',
    ]);
    ctx.fillStyle = vg;
    ctx.beginPath(); ctx.roundRect(vxBar, vyBar, fillW, vhBar, 8); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(vxBar + fillW, vyBar + vhBar * 0.5, 9, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#0284c7'; ctx.lineWidth = 2; ctx.stroke();

    ctx.font = '600 10px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = light ? '#09345c' : '#bfefff';
    ctx.textAlign = 'right';
    ctx.fillText(`MASTER GEL ${Math.round(this.volume * 100)}%`, vxBar + vwBar, 444);

    ctx.restore();
  }

  /* ========================================================================
     6. KOI POND & WATERLENS (Living Zen Sanctuary · Articulated Koi · 3 Distinct Worlds)
     ======================================================================== */
  _drawEcoPond(ctx, w, h, data) {
    this._offX = 0; this._offY = 0; this._scale = 1;
    const pIdx = this.pondPaletteIdx % AERO_POND_PALETTES.length;
    const pal = AERO_POND_PALETTES[pIdx];
    const light = this.isLight;
    const t = this._time;

    // 1. Deep Atmospheric Water Gradient (distinct per Lotus Dew / Coral Reef / Spring Glaze in BOTH dark & light!)
    const bg = this._lgrad(ctx, `pondBg:${pal.name}:${light}`, 0, 0, 0, h, [
      0, light ? pal.top : pal.dTop,
      0.48, light ? pal.mid : pal.dMid,
      1, light ? pal.bot : pal.dBot,
    ]);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Full-screen pond click hit FIRST so bottom palette pills sit above it
    this._addHit(0, 0, w, h, 'pondSplash', 0);

    // 2. Submerged Riverbed Pebbles & Soft Depth Stones (gives pond real depth & ground!)
    const minDim = Math.min(w, h);
    ctx.save();
    for (let s = 0; s < 16; s++) {
      const sx = ((s * 0.6180339 + 0.08) % 0.92 + 0.04) * w;
      const sy = ((s * 0.3819660 + 0.14) % 0.84 + 0.08) * h;
      const srX = (18 + (s * 13) % 34) * (minDim / 640);
      const srY = srX * (0.64 + (s % 3) * 0.12);
      ctx.fillStyle = pal.stone;
      ctx.globalAlpha = light ? 0.22 : 0.42;
      ctx.beginPath();
      ctx.ellipse(sx, sy, srX, srY, (s * 0.7) % Math.PI, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `${pal.caustic} ${light ? 0.14 : 0.08})`;
      ctx.beginPath();
      ctx.ellipse(sx - srX * 0.2, sy - srY * 0.2, srX * 0.55, srY * 0.45, (s * 0.7) % Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 3. Biome-Authentic Underwater Flora & Drifting Blossoms
    ctx.save();
    for (let fl = 0; fl < 6; fl++) {
      const fx = w * (0.08 + fl * 0.168);
      const fy = fl % 2 === 0 ? h * 0.96 : h * 0.04;
      const dirY = fl % 2 === 0 ? -1 : 1;
      const sway = Math.sin(t * 0.62 + fl * 1.4) * 20;
      const stalkH = 112 * (minDim / 640);
      const midX = fx + sway * 0.55;
      const midY = fy + dirY * stalkH * 0.52;
      const tipX = fx + sway;
      const tipY = fy + dirY * stalkH;

      if (pIdx === 1) {
        // CORAL REEF: multi-tiered branching staghorn / fan coral + glowing polyp tips
        const colMain = fl % 2 === 0 ? 'rgba(251, 113, 133, 0.34)' : 'rgba(56, 189, 248, 0.30)';
        const colTip = fl % 2 === 0 ? 'rgba(254, 205, 211, 0.72)' : 'rgba(186, 230, 253, 0.72)';
        ctx.strokeStyle = colMain;
        ctx.lineCap = 'round';
        ctx.lineWidth = 6.5;
        ctx.beginPath(); ctx.moveTo(fx, fy); ctx.quadraticCurveTo(midX, midY, tipX, tipY); ctx.stroke();

        const forks = [
          [0.36, -24, dirY * stalkH * 0.34],
          [0.54, 26, dirY * stalkH * 0.36],
          [0.72, -18, dirY * stalkH * 0.28],
        ];
        ctx.fillStyle = colTip;
        for (let b = 0; b < forks.length; b++) {
          const [uF, dxB, dyB] = forks[b];
          const bx0 = fx + sway * uF;
          const by0 = fy + dirY * stalkH * uF;
          const bx1 = bx0 + dxB + sway * 0.25;
          const by1 = by0 + dyB;
          ctx.lineWidth = 4.2 - b * 0.5;
          ctx.beginPath(); ctx.moveTo(bx0, by0); ctx.quadraticCurveTo(bx0 + dxB * 0.55, by0 + dyB * 0.4, bx1, by1); ctx.stroke();
          ctx.beginPath(); ctx.arc(bx1, by1, 2.8, 0, Math.PI * 2); ctx.fill();
        }
        ctx.beginPath(); ctx.arc(tipX, tipY, 3.2, 0, Math.PI * 2); ctx.fill();
      } else if (pIdx === 2) {
        // SPRING GLAZE: graceful swaying emerald water-willow ribbons
        ctx.strokeStyle = fl % 2 === 0 ? 'rgba(132, 204, 22, 0.30)' : 'rgba(52, 211, 153, 0.28)';
        ctx.lineCap = 'round';
        ctx.lineWidth = 3.2;
        ctx.beginPath(); ctx.moveTo(fx, fy); ctx.quadraticCurveTo(midX, midY, tipX, tipY); ctx.stroke();
        ctx.lineWidth = 2.0;
        ctx.beginPath(); ctx.moveTo(fx + 10, fy); ctx.quadraticCurveTo(midX + 16, midY * 0.96, tipX + 20, tipY - dirY * 14); ctx.stroke();
        ctx.fillStyle = light ? 'rgba(163, 230, 53, 0.36)' : 'rgba(190, 242, 100, 0.28)';
        for (let l = 1; l <= 4; l++) {
          const lu = l / 4.5;
          const lx = fx + sway * lu + (l % 2 === 0 ? 7 : -7);
          const ly = fy + dirY * stalkH * lu;
          ctx.beginPath();
          ctx.ellipse(lx, ly, 10, 3.4, dirY * 0.6 + (l % 2 === 0 ? 0.5 : -0.5), 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // LOTUS DEW: gently swaying pondweed stalks with paired tapered leaf blades
        ctx.strokeStyle = light ? 'rgba(16, 185, 129, 0.34)' : 'rgba(52, 211, 153, 0.26)';
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(fx, fy); ctx.quadraticCurveTo(midX, midY, tipX, tipY); ctx.stroke();
        ctx.fillStyle = light ? 'rgba(34, 197, 94, 0.36)' : 'rgba(45, 212, 191, 0.24)';
        for (let b = 0; b < 5; b++) {
          const bu = 0.22 + b * 0.16;
          const ax = fx + sway * bu;
          const ay = fy + dirY * stalkH * bu;
          const tang = Math.atan2(dirY * stalkH, sway || 0.01);
          for (const side of [-1, 1]) {
            const ang = tang + side * 0.72;
            const lx = ax + Math.cos(ang) * 9;
            const ly = ay + Math.sin(ang) * 9;
            ctx.beginPath();
            ctx.ellipse(lx, ly, 11.5, 4.0, ang, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
    if (pIdx === 2) {
      // SPRING GLAZE: 14 softly drifting translucent cherry-blossom petals on the surface
      for (let pt = 0; pt < 14; pt++) {
        const px = ((pt * 0.6180339 + t * (0.012 + (pt % 3) * 0.003)) % 1.06 - 0.03) * w;
        const py = ((pt * 0.3819660 + Math.sin(t * 0.35 + pt * 1.1) * 0.025 + t * 0.006) % 1.06 - 0.03) * h;
        const ang = t * (0.4 + (pt % 4) * 0.1) + pt;
        ctx.fillStyle = pt % 2 === 0 ? pal.petal1 : pal.petal2;
        ctx.globalAlpha = light ? 0.74 : 0.62;
        ctx.beginPath();
        ctx.ellipse(px, py, 5.2, 2.8, ang, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // 4. Shimmering Refracted Caustic Glow Pools & Sunlit Shafts
    const energy = Math.min(1, (data.rmsLin || 0) * 4);
    ctx.save();
    for (let i = 0; i < 5; i++) {
      const cx = w * (0.12 + i * 0.19) + Math.sin(t * 0.32 + i * 1.3) * 28;
      const g = this._lgrad(ctx, `pondRay:${i}:${pal.name}:${light}`, cx, 0, cx + 95, h, [
        0, `${pal.ray} ${light ? 0.26 : 0.11})`,
        0.7, `${pal.ray} ${light ? 0.08 : 0.03})`,
        1, 'rgba(255,255,255,0)',
      ]);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(cx, 0); ctx.lineTo(cx + 48, 0);
      ctx.lineTo(cx + 175, h); ctx.lineTo(cx + 22, h);
      ctx.closePath();
      ctx.fill();
    }
    // Overlapping soft refracted caustic light pools + subtle crescent arcs
    ctx.globalCompositeOperation = 'lighter';
    for (let c = 0; c < 8; c++) {
      const cx = ((c * 0.29 + Math.sin(t * 0.22 + c) * 0.06) % 0.88 + 0.06) * w;
      const cy = ((c * 0.41 + Math.cos(t * 0.19 + c * 1.3) * 0.06) % 0.78 + 0.11) * h;
      const rx = 44 + Math.sin(t * 0.7 + c) * 14;
      const ry = 26 + Math.cos(t * 0.6 + c) * 9;
      const rot = t * 0.08 + c;
      ctx.fillStyle = `${pal.caustic} ${((light ? 0.09 : 0.065) + energy * 0.035).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `${pal.caustic} ${((light ? 0.16 : 0.11) + energy * 0.05).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * 0.74, ry * 0.70, rot, 0.2, 2.25);
      ctx.stroke();
    }
    ctx.restore();

    // 5. 5 Graceful Articulated Swimming Koi (Natural smooth steering + tail-only undulation + floor shadows!)
    const koiCount = 5;
    for (let k = 0; k < koiCount; k++) {
      // Smooth continuous Lissajous/figure-8 pond path — never jerks or twitches
      const spd = 0.14 + k * 0.022;
      const ph = t * spd + k * 1.28;
      const rxP = 0.26 + (k % 3) * 0.075;
      const ryP = 0.21 + ((k + 1) % 3) * 0.065;
      const fX = k % 2 === 0 ? 1.0 : 0.85;
      const fY = k % 2 === 0 ? 1.35 : 1.15;

      const kx = w * (0.5 + Math.cos(ph * fX) * rxP);
      const ky = h * (0.49 + Math.sin(ph * fY) * ryP);
      // Exact analytical tangent vector so the koi always faces its true swim direction
      const vx = -Math.sin(ph * fX) * fX * rxP * w;
      const vy = Math.cos(ph * fY) * fY * ryP * h;
      const heading = Math.atan2(vy, vx);
      const koiLen = (24 - (k % 3) * 2.5) * (minDim / 640);
      // Calm, organic tail-only undulation (gentle 2.4 Hz cruise, subtle boost on music)
      const tailPhase = t * (2.4 + energy * 1.2) + k * 1.9;
      const primaryCol = k % 3 === 0 ? pal.koi1 : k % 3 === 1 ? pal.koi2 : pal.koi3;
      const spotCol = k % 3 === 0 ? pal.koi2 : pal.koi1;

      // Pass A: Soft cast shadow on the pond floor beneath the koi
      ctx.save();
      ctx.translate(kx + 10, ky + 16);
      ctx.rotate(heading);
      ctx.fillStyle = 'rgba(0, 10, 18, 0.26)';
      ctx.beginPath();
      ctx.ellipse(0, 0, koiLen * 1.15, koiLen * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Pass B: Articulated 5-segment Koi body, pectoral fins, dorsal fin ridge, barbels & wake ripples
      ctx.save();
      ctx.translate(kx, ky);
      ctx.rotate(heading);

      // Subtle trailing V-wake ripple arcs behind caudal fin
      ctx.strokeStyle = 'rgba(224, 251, 255, 0.16)';
      ctx.lineWidth = 1.0;
      for (let wk = 0; wk < 2; wk++) {
        const wOff = -koiLen * (1.72 + wk * 0.52);
        const wSpread = koiLen * (0.36 + wk * 0.22);
        ctx.beginPath();
        ctx.moveTo(wOff + koiLen * 0.26, -wSpread * 0.3);
        ctx.quadraticCurveTo(wOff, 0, wOff + koiLen * 0.26, wSpread * 0.3);
        ctx.stroke();
      }

      // Flowing translucent pectoral fins (gentle rowing motion)
      const finSweep = Math.sin(tailPhase * 0.65) * 0.18;
      ctx.fillStyle = primaryCol;
      ctx.globalAlpha = 0.48;
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(koiLen * 0.16, side * koiLen * 0.22);
        ctx.rotate(side * (0.58 + finSweep));
        ctx.beginPath();
        ctx.ellipse(-koiLen * 0.14, side * koiLen * 0.16, koiLen * 0.34, koiLen * 0.15, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Delicate swept snout barbels (whiskers)
      ctx.strokeStyle = primaryCol;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 1.05;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(koiLen * 0.80, side * koiLen * 0.11);
        ctx.quadraticCurveTo(koiLen * 0.96, side * koiLen * 0.24, koiLen * 0.88, side * koiLen * 0.36);
        ctx.stroke();
      }

      // Articulated spine segments (head stays steady; tail sways gracefully)
      ctx.globalAlpha = 0.94;
      const segRadii = [0.32, 0.30, 0.24, 0.16, 0.09];
      const segOffX = [0.55, 0.15, -0.25, -0.62, -0.95];
      for (let s = 0; s < 5; s++) {
        const swayAmp = s * s * 0.022 * koiLen;
        const sy = Math.sin(tailPhase - s * 0.55) * swayAmp;
        ctx.fillStyle = primaryCol;
        ctx.beginPath();
        ctx.ellipse(segOffX[s] * koiLen, sy, koiLen * (0.42 - s * 0.04), koiLen * segRadii[s], 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Flowing forked caudal tail fin
      const tailY = Math.sin(tailPhase - 2.4) * (0.42 * koiLen);
      ctx.fillStyle = primaryCol;
      ctx.globalAlpha = 0.68;
      ctx.beginPath();
      ctx.moveTo(-koiLen * 0.92, tailY * 0.55);
      ctx.quadraticCurveTo(-koiLen * 1.25, tailY - koiLen * 0.36, -koiLen * 1.52, tailY - koiLen * 0.28);
      ctx.quadraticCurveTo(-koiLen * 1.28, tailY, -koiLen * 1.52, tailY + koiLen * 0.28);
      ctx.quadraticCurveTo(-koiLen * 1.25, tailY + koiLen * 0.36, -koiLen * 0.92, tailY * 0.55);
      ctx.closePath();
      ctx.fill();

      // Kohaku / Calico dorsal markings, dorsal fin ridge + specular highlight & tiny eyes
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = spotCol;
      ctx.beginPath();
      ctx.ellipse(koiLen * 0.34, 0, koiLen * 0.22, koiLen * 0.16, 0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(-koiLen * 0.22, Math.sin(tailPhase - 1.1) * koiLen * 0.08, koiLen * 0.18, koiLen * 0.11, -0.2, 0, Math.PI * 2);
      ctx.fill();

      // Translucent dorsal fin ridge + sunlit white-gold dorsal glint
      const dorsalSway = Math.sin(tailPhase - 0.9) * koiLen * 0.07;
      ctx.fillStyle = 'rgba(255, 250, 232, 0.50)';
      ctx.beginPath();
      ctx.moveTo(koiLen * 0.22, 0);
      ctx.quadraticCurveTo(-koiLen * 0.06, dorsalSway - koiLen * 0.07, -koiLen * 0.42, dorsalSway * 1.4);
      ctx.quadraticCurveTo(-koiLen * 0.06, dorsalSway + koiLen * 0.05, koiLen * 0.22, 0);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 252, 235, 0.42)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(koiLen * 0.42, -koiLen * 0.03);
      ctx.quadraticCurveTo(-koiLen * 0.02, dorsalSway * 0.6 - koiLen * 0.02, -koiLen * 0.46, dorsalSway * 1.2);
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(koiLen * 0.68, -koiLen * 0.16, 1.6, 0, Math.PI * 2);
      ctx.arc(koiLen * 0.68, koiLen * 0.16, 1.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 6. Expanding Concentric Water Ripples (triggered by bass beats or user clicks)
    if (data.bass > 0.38 && data.bass - this._prevBass > 0.07) {
      const rIdx = this._ripHead;
      this._ripHead = (this._ripHead + 1) % this.ripX.length;
      this.ripX[rIdx] = 0.16 + ((Math.sin(t * 7.3) * 0.5 + 0.5) * 0.68);
      this.ripY[rIdx] = 0.22 + ((Math.cos(t * 5.9) * 0.5 + 0.5) * 0.54);
      this.ripAge[rIdx] = 0.01;
      this.ripStr[rIdx] = Math.min(1, 0.55 + data.bass * 0.55);
    }
    this._prevBass = data.bass;

    for (let i = 0; i < this.ripX.length; i++) {
      this.ripAge[i] += this._dt * 0.34;
      if (this.ripAge[i] > 1.25) {
        this.ripAge[i] = 0.02;
        this.ripX[i] = ((i * 0.37 + Math.sin(t * 0.5 + i) * 0.15 + 1) % 0.78 + 0.11);
        this.ripY[i] = ((i * 0.53 + Math.cos(t * 0.4 + i) * 0.15 + 1) % 0.68 + 0.16);
        this.ripStr[i] = 0.42;
      }
      const rx = this.ripX[i] * w, ry = this.ripY[i] * h;
      const baseR = this.ripAge[i] * minDim * 0.26;
      const alpha = Math.max(0, 1 - this.ripAge[i] / 1.2) * this.ripStr[i] * (light ? 0.52 : 0.42);
      for (let k = 0; k < 2; k++) {
        const rad = Math.max(4, baseR - k * 14);
        ctx.strokeStyle = `rgba(224, 251, 255, ${(alpha * (k === 0 ? 1 : 0.5)).toFixed(3)})`;
        ctx.lineWidth = k === 0 ? 1.6 : 1.0;
        ctx.beginPath(); ctx.ellipse(rx, ry, rad, rad * 0.68, 0, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // 7. Veined Floating Lilypads, Dewdrop Pearls & Multi-Layered Lotus Blossoms
    const pads = [[0.13, 0.22, 42, 0.55], [0.86, 0.26, 46, -0.5], [0.19, 0.76, 44, 1.1], [0.82, 0.74, 38, -1.2]];
    for (let i = 0; i < pads.length; i++) {
      const [pu, pv, pr, pa] = pads[i];
      const px = pu * w + Math.sin(t * 0.55 + i) * 5;
      const py = pv * h + Math.cos(t * 0.48 + i) * 3.5;
      ctx.save();
      ctx.translate(px, py);
      // Soft water shadow under pad
      ctx.fillStyle = 'rgba(0, 12, 20, 0.32)';
      ctx.beginPath(); ctx.arc(4, 6, pr, 0, Math.PI * 2); ctx.fill();

      const padG = this._rgrad(ctx, `pad:${pIdx}:${pr}:${light ? 1 : 0}`, -pr * 0.2, -pr * 0.2, 2, 0, 0, pr, [
        0, pal.lilyEdge, 0.62, pal.lily, 1, '#0f5132',
      ]);
      ctx.fillStyle = padG;
      ctx.globalAlpha = light ? 0.92 : 0.84;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, pr, pa + 0.32, pa + Math.PI * 2 - 0.14);
      ctx.closePath();
      ctx.fill();
      // Subtle radial leaf veins
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1;
      for (let v = 0; v < 6; v++) {
        const va = pa + 0.6 + v * 0.92;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(va) * pr * 0.85, Math.sin(va) * pr * 0.85); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.52)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // 2-3 glistening water dewdrops on each lilypad
      ctx.globalAlpha = 0.92;
      for (let d = 0; d < (i % 2 === 0 ? 3 : 2); d++) {
        const da = pa + 1.15 + d * 1.45;
        const dr = pr * (0.46 + (d % 2) * 0.2);
        const dx = Math.cos(da) * dr;
        const dy = Math.sin(da) * dr;
        const dRad = 2.6 + (d % 2) * 0.8;
        ctx.fillStyle = 'rgba(6, 30, 20, 0.36)';
        ctx.beginPath(); ctx.arc(dx + 0.8, dy + 1.1, dRad, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(210, 250, 255, 0.48)';
        ctx.beginPath(); ctx.arc(dx, dy, dRad, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
        ctx.beginPath(); ctx.arc(dx - dRad * 0.3, dy - dRad * 0.32, dRad * 0.38, 0, Math.PI * 2); ctx.fill();
      }

      // Blooming lotus blossom on pads 0 and 3
      if (i === 0 || i === 3) {
        ctx.globalAlpha = 0.95;
        for (let pIdx2 = 0; pIdx2 < 8; pIdx2++) {
          ctx.save();
          ctx.rotate((pIdx2 / 8) * Math.PI * 2 + t * 0.08);
          ctx.fillStyle = pIdx2 % 2 === 0 ? pal.petal1 : pal.petal2;
          ctx.beginPath();
          ctx.ellipse(0, -pr * 0.28, pr * 0.13, pr * 0.28, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = '#fde047';
        ctx.beginPath(); ctx.arc(0, 0, pr * 0.14, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    // 8. Smooth Crystalline Waterlens Spectrum Ribbon (spatial 3-tap + temporal smoothing, Bézier spline)
    if (this.showEqLine) {
    const spec = data.specSmooth;
    const f = data.freqMain;
    const nBins = spec ? spec.length : f.length;
    const binHz = ((data.sampleRate || 48000) * 0.5) / nBins;
    const minL = Math.log10(32), spanL = Math.log10(16000) - minL;
    const midY = h * 0.54;
    const maxA = h * 0.24;
    const N = 73;
    const wRaw = this._pondWaveRaw;
    const wSm = this._pondWaveSm;
    const attA = 1 - Math.exp(-this._dt * 36);
    const relA = 1 - Math.exp(-this._dt * 26);

    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      const hz = Math.pow(10, minL + u * spanL);
      const bin = Math.min(nBins - 1, Math.max(1, (hz / binHz) | 0));
      wRaw[i] = spec ? spec[bin] : f[bin] / 255;
    }

    let maxSm = 0;
    for (let i = 0; i < N; i++) {
      const p = i > 0 ? wRaw[i - 1] : wRaw[0];
      const q = wRaw[i];
      const r = i < N - 1 ? wRaw[i + 1] : wRaw[N - 1];
      const target = 0.22 * p + 0.56 * q + 0.22 * r;
      let val = wSm[i] + (target - wSm[i]) * (target > wSm[i] ? attA : relA);
      if (val < 0.002) val = 0;
      wSm[i] = val;
      if (val > maxSm) maxSm = val;
    }

    const x0 = w * 0.1, xSpan = w * 0.8, invNm1 = 1 / (N - 1);
    if (maxSm < 0.002) {
      // Flat whisper-subtle shimmering horizon glint in true silence (zero bounce or jitter)
      ctx.strokeStyle = pal.wave;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x0, midY); ctx.lineTo(x0 + xSpan, midY); ctx.stroke();
      ctx.globalAlpha = 1;
    } else {
      // Mirrored soft underwater reflection beneath horizon
      ctx.beginPath();
      ctx.moveTo(x0, midY);
      ctx.lineTo(x0, midY + wSm[0] * maxA * 0.38);
      for (let i = 1; i < N; i++) {
        const px = x0 + (i - 1) * invNm1 * xSpan;
        const py = midY + wSm[i - 1] * maxA * 0.38;
        const nx = x0 + i * invNm1 * xSpan;
        const ny = midY + wSm[i] * maxA * 0.38;
        ctx.quadraticCurveTo(px, py, (px + nx) * 0.5, (py + ny) * 0.5);
      }
      ctx.lineTo(x0 + xSpan, midY + wSm[N - 1] * maxA * 0.38);
      ctx.lineTo(x0 + xSpan, midY);
      ctx.closePath();
      ctx.fillStyle = pal.wave;
      ctx.globalAlpha = light ? 0.12 : 0.09;
      ctx.fill();
      ctx.globalAlpha = 1;

      // Upper translucent waterlens glass fill (cached gradient)
      const lensG = this._lgrad(ctx, `pondLens:${pIdx}:${Math.round(midY)}:${Math.round(maxA)}`, 0, midY - maxA, 0, midY, [
        0, pal.wave, 1, 'rgba(255,255,255,0)',
      ]);
      ctx.beginPath();
      ctx.moveTo(x0, midY);
      ctx.lineTo(x0, midY - wSm[0] * maxA);
      for (let i = 1; i < N; i++) {
        const px = x0 + (i - 1) * invNm1 * xSpan;
        const py = midY - wSm[i - 1] * maxA;
        const nx = x0 + i * invNm1 * xSpan;
        const ny = midY - wSm[i] * maxA;
        ctx.quadraticCurveTo(px, py, (px + nx) * 0.5, (py + ny) * 0.5);
      }
      ctx.lineTo(x0 + xSpan, midY - wSm[N - 1] * maxA);
      ctx.lineTo(x0 + xSpan, midY);
      ctx.closePath();
      ctx.globalAlpha = light ? 0.34 : 0.24;
      ctx.fillStyle = lensG;
      ctx.fill();
      ctx.globalAlpha = 1;

      // Crisp luminous waterlens crest spline
      ctx.beginPath();
      ctx.moveTo(x0, midY - wSm[0] * maxA);
      for (let i = 1; i < N; i++) {
        const px = x0 + (i - 1) * invNm1 * xSpan;
        const py = midY - wSm[i - 1] * maxA;
        const nx = x0 + i * invNm1 * xSpan;
        const ny = midY - wSm[i] * maxA;
        ctx.quadraticCurveTo(px, py, (px + nx) * 0.5, (py + ny) * 0.5);
      }
      ctx.lineTo(x0 + xSpan, midY - wSm[N - 1] * maxA);
      ctx.strokeStyle = pal.wave;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      // Sparkling water-droplet beads along local spectral peaks
      for (let i = 2; i < N - 2; i++) {
        const v = wSm[i];
        if (v > 0.03 && v >= wSm[i - 1] && v >= wSm[i + 1]) {
          const dx = x0 + i * invNm1 * xSpan;
          const dy = midY - v * maxA;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.90)';
          ctx.beginPath(); ctx.arc(dx, dy, 2.2 + v * 3.2, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
    } // end showEqLine

    // 9. Bottom Interactive Palette Gel Pills (Lotus Dew · Coral Reef · Spring Glaze)
    for (let i = 0; i < AERO_POND_PALETTES.length; i++) {
      const pItem = AERO_POND_PALETTES[i];
      const bx = w * 0.5 - (AERO_POND_PALETTES.length * 116) * 0.5 + i * 116 + 4;
      this._drawGlassPill(ctx, bx, h - 46, 108, 28, pItem.name, {
        lit: i === this.pondPaletteIdx,
        eco: i === 2,
        silver: light && i !== this.pondPaletteIdx,
        action: 'pondPalette',
        param: i,
      });
    }
  }

  /* ========================================================================
     7. CRYSTAL AMP BENTO (Winamp 5 Modern Polycarbonate Sapphire Wing Skin)
     ======================================================================== */
  _drawWinampModern(ctx, w, h, data, eqGains, trackTitle) {
    this._drawAeroBackdrop(ctx, w, h, data, 'aqua');

    const refW = 1040, refH = 540;
    const sc = Math.min((w - 28) / refW, (h - 24) / refH, 1.48);
    const ox = Math.round((w - refW * sc) * 0.5);
    const oy = Math.round((h - refH * sc) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = sc;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(sc, sc);

    // Sculpted Dual-Wing Polycarbonate Shell (zero-blur layered halo)
    ctx.fillStyle = 'rgba(0, 14, 34, 0.38)';
    ctx.beginPath(); ctx.roundRect(6, 24, refW - 12, refH - 18, 34); ctx.fill();
    ctx.fillStyle = 'rgba(0, 18, 42, 0.20)';
    ctx.beginPath(); ctx.roundRect(-2, 30, refW + 4, refH - 10, 40); ctx.fill();
    const shellG = this._lgrad(ctx, 'bentoShell', 0, 0, 0, refH, [
      0, '#eef7ff', 0.14, '#bfd9f2', 0.48, '#79a8d6', 0.52, '#3d6ea3', 1, '#122c4c',
    ]);
    ctx.fillStyle = shellG;
    ctx.beginPath();
    ctx.roundRect(14, 14, refW - 28, refH - 28, 28);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.72)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.roundRect(14, 14, refW - 28, refH - 28, 28); ctx.stroke();

    // Recessed Deep Charcoal Graphite Inner Faceplate
    ctx.fillStyle = '#0c1624';
    ctx.beginPath(); ctx.roundRect(30, 56, refW - 60, refH - 86, 18); ctx.fill();
    ctx.strokeStyle = 'rgba(122, 234, 254, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Top Signature Sapphire Title Strip + Glowing Lightning Crest Orb
    ctx.font = '800 12px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#092d54';
    ctx.textAlign = 'left';
    ctx.fillText('CRYSTAL AMP // MODERN BENTO DECK', 58, 39);
    ctx.textAlign = 'right';
    ctx.fillText('48 kHz · 32-BIT FLOAT · SIMD128', refW - 58, 39);

    // Beat-reactive Lightning Crest Circle on Left Wing
    const crestCx = 78, crestCy = 128;
    const crestGlow = this._rgrad(ctx, 'bentoCrest', crestCx, crestCy, 4, crestCx, crestCy, 44, [
      0, '#ffffff', 0.3, '#38bdf8', 0.7, 'rgba(6, 135, 219, 0.45)', 1, 'rgba(0,0,0,0)',
    ]);
    ctx.fillStyle = crestGlow;
    ctx.beginPath(); ctx.arc(crestCx, crestCy, 38 + data.bass * 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#06203c';
    ctx.beginPath(); ctx.arc(crestCx, crestCy, 26, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#7aeafe'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#e0faff';
    ctx.beginPath();
    ctx.moveTo(crestCx + 4, crestCy - 14);
    ctx.lineTo(crestCx - 8, crestCy + 2);
    ctx.lineTo(crestCx + 1, crestCy + 2);
    ctx.lineTo(crestCx - 5, crestCy + 14);
    ctx.lineTo(crestCx + 9, crestCy - 2);
    ctx.lineTo(crestCx, crestCy - 2);
    ctx.closePath();
    ctx.fill();

    // Top-Left OLED/LCD Track Marquee & Bitrate Telemetry Window
    const lcdX = 122, lcdY = 74, lcdW = 450, lcdH = 290;
    const lcdG = this._lgrad(ctx, 'bentoLcd', lcdX, lcdY, lcdX, lcdY + lcdH, [
      0, '#021222', 0.5, '#041c33', 1, '#020d1a',
    ]);
    ctx.fillStyle = lcdG;
    ctx.beginPath(); ctx.roundRect(lcdX, lcdY, lcdW, lcdH, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Marquee track banner
    this._marqueeX = (this._marqueeX + this._dt * 36) % 420;
    ctx.save();
    ctx.beginPath(); ctx.roundRect(lcdX + 12, lcdY + 12, lcdW - 24, 34, 6); ctx.clip();
    ctx.fillStyle = 'rgba(2, 34, 62, 0.85)';
    ctx.fillRect(lcdX + 12, lcdY + 12, lcdW - 24, 34);
    ctx.font = '700 13px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = '#7aeafe';
    ctx.textAlign = 'left';
    const marqStr = `SONORA STUDIO  //  ${(trackTitle || 'CRYSTAL AMP LIVE STREAM').toUpperCase()}  ·  LUFS ${data.lufs.toFixed(1)}  ·  PEAK ${data.truePeak.toFixed(1)} dBTP`;
    ctx.fillText(marqStr, lcdX + 20, lcdY + 34, lcdW - 44);
    ctx.restore();

    // LCD Header metrics + Scope/Spectrum Mode Pill
    ctx.font = '700 10px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = '#a8ff78';
    ctx.textAlign = 'left';
    ctx.fillText(`MODE: ${this.bentoScope ? 'STEREO WAVE' : '24-BAND RTA'}`, lcdX + 16, lcdY + 66);
    this._drawGlassPill(ctx, lcdX + lcdW - 122, lcdY + 50, 108, 24, this.bentoScope ? 'VIEW: SPEC' : 'VIEW: SCOPE', {
      lit: this.bentoScope,
      action: 'toggleBentoScope',
    });

    // Spectrum or Oscilloscope inside LCD Visor
    const vx = lcdX + 16, vy = lcdY + 84, vw = lcdW - 32, vh = lcdH - 102;
    ctx.fillStyle = 'rgba(1, 10, 20, 0.82)';
    ctx.beginPath(); ctx.roundRect(vx, vy, vw, vh, 8); ctx.fill();

    const spec = data.specSmooth;
    const fArr = data.freqMain;
    const nBins = spec ? spec.length : fArr.length;
    if (this.bentoScope) {
      const tL = data.timeL;
      const tR = data.timeR || tL;
      const drawChWave = (arr, col, cyOff) => {
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i <= 140; i++) {
          const u = i / 140;
          const idx = ((u * 511) | 0);
          const amp = arr ? arr[idx] : 0;
          const px = vx + 8 + u * (vw - 16);
          const py = vy + cyOff + amp * (vh * 0.24);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
      };
      drawChWave(tL, '#7aeafe', vh * 0.34);
      drawChWave(tR, '#a3e635', vh * 0.68);
    } else {
      const cols = 24;
      const stepW = (vw - 16) / cols;
      const barW = Math.max(4, stepW - 4);
      const attA = 1 - Math.exp(-this._dt * 34);
      const relA = 1 - Math.exp(-this._dt * 26);
      const colG = this._lgrad(ctx, 'bentoBar', 0, vy + 8, 0, vy + vh - 6, [
        0, '#bef264', 0.35, '#7aeafe', 1, '#0369a1',
      ]);
      for (let i = 0; i < cols; i++) {
        const u = i / (cols - 1);
        const bin = Math.min(nBins - 1, Math.max(1, (Math.pow(u, 1.78) * nBins * 0.52) | 0));
        const rawSig = spec ? spec[bin] : fArr[bin] / 255;
        const raw = Math.pow(Math.min(1, rawSig * (1.2 + u * 2.1)), 0.76);
        let cur = this.barLevels[i] + (raw - this.barLevels[i]) * (raw > this.barLevels[i] ? attA : relA);
        if (cur < 0.002) cur = 0;
        this.barLevels[i] = cur;
        let pk = cur > this.barPeaks[i] ? cur : Math.max(cur, this.barPeaks[i] - this._dt * 0.95);
        if (pk < 0.002) pk = 0;
        this.barPeaks[i] = pk;

        const bh = cur * (vh - 18);
        const bx = vx + 8 + i * stepW;
        if (bh > 0.75) {
          const by = vy + vh - 6 - bh;
          ctx.fillStyle = colG;
          ctx.beginPath(); ctx.roundRect(bx, by, barW, bh, Math.min(3, bh * 0.5)); ctx.fill();
        }
        if (pk > 0.006) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(bx, vy + vh - 6 - pk * (vh - 18) - 3, barW, 2.5);
        }
      }
    }

    // Right Wing: 5 Vertical Aqua Illuminated EQ Faders (`aquaFader`)
    const eqX = 592, eqY = 74, eqW = refW - 628, eqH = 290;
    ctx.fillStyle = 'rgba(4, 24, 46, 0.72)';
    ctx.beginPath(); ctx.roundRect(eqX, eqY, eqW, eqH, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(122, 234, 254, 0.28)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.font = '700 10.5px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#9ce6ff';
    ctx.textAlign = 'left';
    ctx.fillText('5-BAND LIQUID PARAMETRIC EQ', eqX + 16, eqY + 24);

    const trackTop = eqY + 48, trackH = eqH - 86;
    const eqLabels = ['60', '230', '910', '3.6k', '12k'];
    for (let b = 0; b < 5; b++) {
      const fx = eqX + 44 + b * ((eqW - 88) / 4);
      const gain = (eqGains && eqGains[b]) || 0;
      const norm = 1 - (gain + 12) / 24;
      const ky = trackTop + norm * trackH;

      this._addHit(fx - 22, trackTop - 10, 44, trackH + 20, 'aquaFader', b, 0, 0, trackTop, trackTop + trackH);
      ctx.fillStyle = '#031120';
      ctx.beginPath(); ctx.roundRect(fx - 4, trackTop, 8, trackH, 4); ctx.fill();
      const midY = trackTop + trackH * 0.5;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath(); ctx.roundRect(fx - 4, Math.min(midY, ky), 8, Math.abs(ky - midY), 4); ctx.fill();

      // Pearl capsule thumb
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.roundRect(fx - 15, ky - 8, 30, 16, 8); ctx.fill();
      ctx.fillStyle = '#0ea5e9';
      ctx.fillRect(fx - 9, ky - 1.5, 18, 3);

      ctx.font = '700 9px "SF Mono", ui-monospace, monospace';
      ctx.fillStyle = '#e0f7ff';
      ctx.textAlign = 'center';
      ctx.fillText(`${gain > 0 ? '+' : ''}${gain.toFixed(1)}`, fx, trackTop - 10);
      ctx.fillStyle = '#7dd3fc';
      ctx.fillText(eqLabels[b], fx, trackTop + trackH + 20);
    }

    // Bottom Dock Deck: Transport Aqua Orbs + Acoustic DSP Pills + Gel Volume Bar
    const dockY = 398;
    this._drawAquaOrb(ctx, 84, dockY + 24, 18, 'prev', false, 'prev', 0);
    this._drawAquaOrb(ctx, 138, dockY + 24, 26, this._curPlaying ? 'pause' : 'play', true, 'playPause', 0);
    this._drawAquaOrb(ctx, 192, dockY + 24, 18, 'next', false, 'next', 0);

    const sfId = this._curSoundfield;
    for (let i = 0; i < AERO_BENTO_PILLS.length; i++) {
      const [lbl, act, par] = AERO_BENTO_PILLS[i];
      const lit = act === 'dbfb' ? !!data.dbfb : act === 'dsee' ? !!data.dsee : act === 'soundfield' ? sfId === par : false;
      const opt = this._pillOpt;
      opt.lit = lit;
      opt.eco = lit && i >= 2;
      opt.action = act;
      opt.param = par;
      opt.silver = false;
      this._drawGlassPill(ctx, 236 + i * 94, dockY + 8, 86, 32, lbl, opt);
    }

    // Volume Gel Slider
    const vxBar = 724, vyBar = dockY + 18, vwBar = refW - 766, vhBar = 14;
    this._addHit(vxBar - 6, vyBar - 12, vwBar + 12, 38, 'volHSlider', 0, 0, 0, vxBar, vxBar + vwBar);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath(); ctx.roundRect(vxBar, vyBar, vwBar, vhBar, 7); ctx.fill();
    const fillW = Math.max(10, vwBar * Math.max(0, Math.min(1, this.volume)));
    const vG = this._lgrad(ctx, 'bentoVol', vxBar, vyBar, vxBar + vwBar, vyBar, [0, '#0284c7', 0.6, '#38bdf8', 1, '#a3e635']);
    ctx.fillStyle = vG;
    ctx.beginPath(); ctx.roundRect(vxBar, vyBar, fillW, vhBar, 7); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(vxBar + fillW, vyBar + vhBar * 0.5, 9, 0, Math.PI * 2); ctx.fill();
    ctx.font = '700 9.5px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = '#bfefff';
    ctx.textAlign = 'right';
    ctx.fillText(`AMP GAIN ${Math.round(this.volume * 100)}%`, vxBar + vwBar, vyBar - 8);

    ctx.restore();
  }

  /* ========================================================================
     8. FRUTIGER METRO VECTOR (Glossy Vectorheart & Sony Ericsson Walkman Bloom)
     ======================================================================== */
  _drawFrutigerMetro(ctx, w, h, data, trackTitle) {
    this._offX = 0; this._offY = 0; this._scale = 1;
    const pal = AERO_METRO_PALETTES[this.metroPalIdx % AERO_METRO_PALETTES.length];
    const light = this.isLight;

    const bg = this._lgrad(ctx, `fmBg:${pal.name}:${light}:${w}x${h}`, 0, 0, w, h, [
      0, light ? '#f0faff' : pal.bg0,
      0.55, light ? '#dcf6ff' : pal.bg1,
      1, light ? '#e0f2fe' : pal.bg2,
    ]);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Concentric Vectorheart Halftone Sunburst Circles
    const sunX = w * 0.24, sunY = h * 0.34;
    const sunR = Math.min(w, h) * 0.34 * (1 + data.bass * 0.14);
    for (let ring = 4; ring >= 1; ring--) {
      const rr = sunR * (ring * 0.24);
      ctx.strokeStyle = ring % 2 === 0 ? pal.r1 : pal.r2;
      ctx.globalAlpha = light ? 0.26 : 0.18;
      ctx.lineWidth = ring === 2 ? 4 : 2;
      ctx.beginPath(); ctx.arc(sunX, sunY, rr, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Sweeping Glossy Vector Ribbons driven by audio bass/mid/high
    for (let r = 0; r < 4; r++) {
      ctx.beginPath();
      const baseY = h * (0.28 + r * 0.08);
      for (let x = 0; x <= w; x += 24) {
        const u = x / w;
        const amp = (24 + data.bass * 48 + data.mid * 28) * Math.sin(u * Math.PI * 1.15);
        const py = baseY + Math.sin(u * 4.8 + this._time * (0.9 + r * 0.22) + r * 1.1) * amp;
        if (x === 0) ctx.moveTo(x, py); else ctx.lineTo(x, py);
      }
      ctx.strokeStyle = pal.cols[r];
      ctx.lineWidth = 6 - r;
      ctx.globalAlpha = 0.36;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Crisp 48-Band Skyline Spectrum + Water Reflection
    const midY = h * 0.64;
    const cols = 48;
    const spanW = Math.min(w - 80, 1080);
    const x0 = (w - spanW) * 0.5;
    const stepW = spanW / cols;
    const barW = Math.max(4, stepW - 3.5);
    const maxBH = h * 0.34;
    const spec = data.specSmooth;
    const fArr = data.freqMain;
    const nBins = spec ? spec.length : fArr.length;
    const attA = 1 - Math.exp(-this._dt * 38);
    const relA = 1 - Math.exp(-this._dt * 26);
    const levels = this.metroLevels;

    const specG = this._lgrad(ctx, `fmBar:${pal.name}:${Math.round(h)}`, 0, midY - maxBH, 0, midY, [
      0, '#ffffff', 0.25, pal.r2, 0.72, pal.r1, 1, pal.r3,
    ]);
    for (let i = 0; i < cols; i++) {
      const u = i / (cols - 1);
      const bin = Math.min(nBins - 1, Math.max(1, (Math.pow(u, 1.8) * nBins * 0.54) | 0));
      const rawSig = spec ? spec[bin] : fArr[bin] / 255;
      const raw = Math.pow(Math.min(1, rawSig * (1.25 + u * 2.4)), 0.72);
      let val = levels[i] + (raw - levels[i]) * (raw > levels[i] ? attA : relA);
      if (val < 0.002) val = 0;
      levels[i] = val;
      const bh = val * maxBH;
      if (bh < 0.75) continue;
      const bx = x0 + i * stepW;
      ctx.fillStyle = specG;
      ctx.beginPath(); ctx.roundRect(bx, midY - bh, barW, bh, Math.min(3, bh * 0.5)); ctx.fill();
      ctx.globalAlpha = 0.24;
      ctx.fillRect(bx, midY + 2, barW, bh * 0.42);
      ctx.globalAlpha = 1;
    }

    // Header Vector Badge
    ctx.font = '800 13px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = light ? '#063d66' : '#ffffff';
    ctx.textAlign = 'left';
    ctx.fillText(`FRUTIGER METRO // ${(trackTitle || 'VECTOR BLOOM').slice(0, 34).toUpperCase()}`, 32, 34);
    ctx.font = '700 10.5px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = pal.r1;
    ctx.textAlign = 'right';
    ctx.fillText(`${pal.name}   ·   LUFS ${data.lufs.toFixed(1)}`, w - 32, 34);

    // Bottom Frosted Transport + Palette Switcher Dock
    const barW2 = Math.min(w - 40, 720);
    const bx0 = (w - barW2) * 0.5;
    const by0 = h - 60;
    ctx.fillStyle = light ? 'rgba(255,255,255,0.68)' : 'rgba(4, 20, 38, 0.72)';
    ctx.beginPath(); ctx.roundRect(bx0, by0, barW2, 44, 22); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 1.2; ctx.stroke();

    const opt = this._pillOpt;
    this._drawAquaOrb(ctx, bx0 + 28, by0 + 22, 16, this._curPlaying ? 'pause' : 'play', true, 'playPause', 0);
    opt.lit = !!data.dbfb; opt.eco = false; opt.action = 'dbfb'; opt.param = 0; opt.silver = light && !data.dbfb;
    this._drawGlassPill(ctx, bx0 + 58, by0 + 8, 72, 28, 'DBFB', opt);
    opt.lit = !!data.dsee; opt.eco = false; opt.action = 'dsee'; opt.param = 0; opt.silver = light && !data.dsee;
    this._drawGlassPill(ctx, bx0 + 138, by0 + 8, 72, 28, 'DSEE', opt);
    opt.lit = this._curSoundfield !== 'off'; opt.eco = true; opt.action = 'soundfield'; opt.param = this._curSoundfield === 'off' ? 'hall' : this._curSoundfield; opt.silver = light && this._curSoundfield === 'off';
    this._drawGlassPill(ctx, bx0 + 218, by0 + 8, 86, 28, 'SPACE', opt);
    opt.lit = true; opt.eco = false; opt.action = 'metroPalette'; opt.param = 0; opt.silver = false;
    this._drawGlassPill(ctx, bx0 + 312, by0 + 8, 134, 28, `PAL: ${pal.short}`, opt);

    const vkx = bx0 + 462, vkw = barW2 - 482, vky = by0 + 16;
    this._addHit(vkx - 6, vky - 10, vkw + 12, 30, 'volHSlider', 0, 0, 0, vkx, vkx + vkw);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath(); ctx.roundRect(vkx, vky, vkw, 12, 6); ctx.fill();
    ctx.fillStyle = pal.r2;
    ctx.beginPath(); ctx.roundRect(vkx, vky, Math.max(8, vkw * this.volume), 12, 6); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(vkx + vkw * this.volume, vky + 6, 7.5, 0, Math.PI * 2); ctx.fill();
  }
}
