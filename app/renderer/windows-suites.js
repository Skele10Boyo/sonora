// Sonora — Windows Vista Aero Glass & Windows 8 Metro UI Visualizer Suites
// Zero per-frame heap allocations, continuous Δt physics, clickable hardware & tile DSP control.

const WIN_EQ_FREQS = [60, 230, 910, 3600, 12000];
const WIN_EQ_DEF = [0, 0, 0, 0, 0];
const WIN_EQ_MIN_L = Math.log10(24);
const WIN_EQ_SPAN_L = Math.log10(20000) - WIN_EQ_MIN_L;

const METRO_THEMES = [
  { name: 'TEAL', accent: '#00ABA9', tileA: '#00ABA9', tileB: '#1BA1E2', tileC: '#60A917', tileD: '#D80073', tileE: '#FA6800', tileF: '#AA00FF' },
  { name: 'COBALT', accent: '#1BA1E2', tileA: '#1BA1E2', tileB: '#0050EF', tileC: '#00ABA9', tileD: '#A20025', tileE: '#F0A30A', tileF: '#6A00FF' },
  { name: 'MAGENTA', accent: '#D80073', tileA: '#D80073', tileB: '#AA00FF', tileC: '#FA6800', tileD: '#1BA1E2', tileE: '#60A917', tileF: '#00ABA9' },
  { name: 'EMERALD', accent: '#107C10', tileA: '#107C10', tileB: '#60A917', tileC: '#00ABA9', tileD: '#1BA1E2', tileE: '#E3C800', tileF: '#D80073' },
];

const BATTERY_PALETTES = [
  { name: 'BLAZE',  c1: '#fff3a1', c2: '#ff9500', c3: '#ff2640', bg: '#0b0408' },
  { name: 'AZURE',  c1: '#e0f7ff', c2: '#38bdf8', c3: '#0284c7', bg: '#040d1c' },
  { name: 'PLASMA', c1: '#fbcfe8', c2: '#c084fc', c3: '#38bdf8', bg: '#0c051a' },
  { name: 'AURORA', c1: '#d9f99d', c2: '#2dd4bf', c3: '#0ea5e9', bg: '#031214' },
];

import { ambientBackdrop } from './ambient-backdrop.js';

export class WindowsSuitesEngine {
  constructor() {
    this._dt = 1 / 60;
    this._time = 0;
    this.isLight = false;
    this.volume = 0.85;
    this._grads = new Map();
    this._gradDims = '';

    this._offX = 0;
    this._offY = 0;
    this._scale = 1;
    this.hoverIdx = -1;
    this.dragHitIdx = -1;
    this.eqDragSlider = -1;
    this._curPlaying = false;
    this._curSoundfield = 'off';
    this._curEqGains = WIN_EQ_DEF;
    this._curEqFreqs = WIN_EQ_FREQS;
    this._curEqQs = [0.7, 1.0, 1.1, 1.0, 0.7];
    this.onAction = null;
    this.onEqDrag = null;

    // Interactive sub-states
    this.wmpVizSub = 0;       // 0: Firestorm, 1: Ocean Mist, 2: Scope
    this.batteryPalIdx = 1;
    this.batteryMorphIdx = 0; // 0: Rings, 1: Starburst, 2: Nebula
    this.alchemyPalIdx = 0;
    this.metroThemeIdx = 0;
    this.xboxSym = 6;

    // Zero-alloc DSP & visual buffers
    this.hits = Array.from({ length: 48 }, () => ({
      x: 0, y: 0, w: 0, h: 0, action: '', param: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, band: -1,
    }));
    this.hitCount = 0;

    this._bars32 = new Float32Array(32);
    this._peaks32 = new Float32Array(32);
    this._bars64 = new Float32Array(64);
    this._peaks64 = new Float32Array(64);
    this._tilePulse = new Float32Array(12);
    this._xboxEcho = new Float32Array(8 * 6); // 6 depth rings
    this._alchPtsX = new Float32Array(96);
    this._alchPtsY = new Float32Array(96);
    this._dropletX = new Float32Array(28);
    this._dropletY = new Float32Array(28);
    this._dropletR = new Float32Array(28);
    for (let i = 0; i < 28; i++) {
      this._dropletX[i] = (i * 0.6180339) % 1;
      this._dropletY[i] = (i * 0.381966) % 1;
      this._dropletR[i] = 3 + ((i * 5) % 13);
    }
    this._zuneWords = [
      'SONORA MASTER BUS', 'LOSSLESS SPECTRUM', 'PURE DIGITAL STREAM',
      'ZUNE HD AUDIO', '32-BIT FLOAT PATH', 'HIGH CLARITY',
    ];
    this._zuneX = new Float32Array([0.1, 0.55, 0.25, 0.72, 0.05, 0.42]);
    this._sliderBoxes = Array.from({ length: 5 }, () => ({ x: 0, y: 0, w: 0, h: 0 }));
  }

  reset() {
    this._bars32.fill(0);
    this._peaks32.fill(0);
    this._bars64.fill(0);
    this._peaks64.fill(0);
    this._tilePulse.fill(0);
    this.hitCount = 0;
    this.dragHitIdx = -1;
    this.hoverIdx = -1;
    this.eqDragSlider = -1;
  }

  releaseCaches() {
    this._grads.clear();
    this._gradDims = '';
  }

  setTheme(isLight) {
    this.isLight = !!isLight;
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

  _addHit(x, y, w, h, action, param = 0, minX = 0, maxX = 0, minY = 0, maxY = 0, band = -1) {
    if (this.hitCount >= this.hits.length) return;
    const o = this.hits[this.hitCount++];
    o.x = x; o.y = y; o.w = w; o.h = h;
    o.action = action; o.param = param;
    o.minX = minX; o.maxX = maxX;
    o.minY = minY; o.maxY = maxY;
    o.band = band;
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
    const dx = this._toX(px);
    const dy = this._toY(py);
    if (this.eqDragSlider >= 0) {
      const box = this._sliderBoxes[this.eqDragSlider];
      if (box && box.h > 4) {
        const u = Math.max(0, Math.min(1, (dy - box.y) / box.h));
        const db = Math.round((12 - u * 24) * 2) / 2;
        this.onEqDrag?.(this.eqDragSlider, db, null, null);
      }
      return true;
    }
    if (this.dragHitIdx >= 0 && this.dragHitIdx < this.hitCount) {
      const h = this.hits[this.dragHitIdx];
      if (h.action === 'volH') {
        const u = Math.max(0, Math.min(1, (dx - h.minX) / Math.max(1, h.maxX - h.minX)));
        this.onAction?.('setVolume', u);
        return true;
      }
      if (h.action === 'eqBarV') {
        const u = Math.max(0, Math.min(1, (dy - h.minY) / Math.max(1, h.maxY - h.minY)));
        const db = Math.round((12 - u * 24) * 2) / 2;
        this.onEqDrag?.(h.band, db, null, null);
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
    if (h.action === 'volH') {
      this.dragHitIdx = idx;
      this.handlePointerMove(px, py);
      return true;
    }
    if (h.action === 'eqBarV') {
      this.dragHitIdx = idx;
      this.eqDragSlider = h.band;
      this.handlePointerMove(px, py);
      return true;
    }
    if (h.action === 'setWmpSub') {
      this.wmpVizSub = Number(h.param) || 0;
      this.onAction?.('toast', `WMP11 Mode: ${['Firestorm Bars', 'Ocean Mist', 'Phosphor Scope'][this.wmpVizSub]}`);
      return true;
    }
    if (h.action === 'setBatPal') {
      this.batteryPalIdx = Number(h.param) || 0;
      this.onAction?.('toast', `Battery Palette: ${BATTERY_PALETTES[this.batteryPalIdx].name}`);
      return true;
    }
    if (h.action === 'cycleBatMorph') {
      this.batteryMorphIdx = (this.batteryMorphIdx + 1) % 3;
      this.onAction?.('toast', `Battery Core: ${['Harmonic Rings', 'Starburst Coil', 'Plasma Helix'][this.batteryMorphIdx]}`);
      return true;
    }
    if (h.action === 'cycleAlchPal') {
      this.alchemyPalIdx = (this.alchemyPalIdx + 1) % BATTERY_PALETTES.length;
      this.onAction?.('toast', `Alchemy Tint: ${BATTERY_PALETTES[this.alchemyPalIdx].name}`);
      return true;
    }
    if (h.action === 'randAlch') {
      this.alchemyPalIdx = (this.alchemyPalIdx + 1 + ((Math.random() * 2) | 0)) % BATTERY_PALETTES.length;
      return true;
    }
    if (h.action === 'cycleMetroTheme') {
      this.metroThemeIdx = (this.metroThemeIdx + 1) % METRO_THEMES.length;
      this.onAction?.('toast', `Metro Accent: ${METRO_THEMES[this.metroThemeIdx].name}`);
      return true;
    }
    if (h.action === 'cycleXboxSym') {
      const syms = [4, 6, 8, 12];
      this.xboxSym = syms[(syms.indexOf(this.xboxSym) + 1) % syms.length];
      this.onAction?.('toast', `Neon Symmetry: ${this.xboxSym}-Fold`);
      return true;
    }
    if (h.action === 'cycleSpace') {
      const spaces = ['off', 'hall', 'plate', 'jazz', 'stadium'];
      const nxt = spaces[(spaces.indexOf(this._curSoundfield || 'off') + 1) % spaces.length];
      this.onAction?.('setSoundfield', nxt);
      return true;
    }
    if (h.action === 'soundfield') {
      const t = String(h.param || 'hall');
      this.onAction?.('setSoundfield', this._curSoundfield === t ? 'off' : t);
      return true;
    }
    this.onAction?.(h.action, h.param);
    return true;
  }

  handlePointerUp() {
    this.dragHitIdx = -1;
    this.eqDragSlider = -1;
  }

  handleDoubleClick(px, py) {
    const dx = this._toX(px);
    const dy = this._toY(py);
    const idx = this._findHit(dx, dy);
    if (idx >= 0 && this.hits[idx].action === 'eqBarV') {
      this.onEqDrag?.(this.hits[idx].band, 0, null, null);
      return true;
    }
    return false;
  }

  handleWheel(px, py, deltaY) {
    const dx = this._toX(px);
    const dy = this._toY(py);
    const idx = this._findHit(dx, dy);
    if (idx >= 0 && this.hits[idx].action === 'eqBarV') {
      const b = this.hits[idx].band;
      const curQ = this._curEqQs[b] || 1.0;
      const nextQ = Math.round(Math.max(0.3, Math.min(8.0, curQ + (deltaY < 0 ? 0.15 : -0.15))) * 100) / 100;
      this.onEqDrag?.(b, null, null, nextQ);
      return true;
    }
    return false;
  }

  /* ---------------- Shared Drawing Primitives ---------------- */
  _drawAeroGlassPill(ctx, x, y, w, h, label, lit, action, param = 0, accent = '#38bdf8') {
    this._addHit(x, y, w, h, action, param);
    const r = h * 0.45;
    ctx.save();
    const bg = this._lgrad(ctx, `vpill:${lit}:${accent}:${Math.round(y)}`, x, y, x, y + h, lit
      ? [0, '#5ad2ff', 0.48, accent, 0.52, '#0262a6', 1, '#128ce0']
      : [0, 'rgba(255,255,255,0.22)', 0.48, 'rgba(130,175,215,0.14)', 0.52, 'rgba(20,45,78,0.45)', 1, 'rgba(40,85,135,0.38)']);
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
    ctx.strokeStyle = lit ? 'rgba(220, 248, 255, 0.85)' : 'rgba(200, 230, 255, 0.36)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath(); ctx.roundRect(x + 2, y + 1.5, w - 4, h * 0.40, r * 0.7); ctx.fill();

    ctx.font = '700 10px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = lit ? '#ffffff' : '#d8f0ff';
    ctx.textAlign = 'center';
    ctx.fillText(label, x + w * 0.5, y + h * 0.64);
    ctx.restore();
  }

  _drawMetroTile(ctx, x, y, w, h, color, title, sub, active, pulse, action, param = 0) {
    this._addHit(x, y, w, h, action, param);
    const inset = pulse * 1.5;
    const rx = x + inset, ry = y + inset, rw = w - inset * 2, rh = h - inset * 2;
    ctx.fillStyle = color;
    ctx.fillRect(rx, ry, rw, rh);
    if (active) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(rx + 1.5, ry + 1.5, rw - 3, rh - 3);
    }
    // Crisp flat 0px highlight corner sheen & top lip highlight
    ctx.fillStyle = `rgba(255, 255, 255, ${(0.07 + pulse * 0.14).toFixed(3)})`;
    ctx.fillRect(rx, ry, rw, rh * 0.42);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fillRect(rx, ry, rw, 1.2);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    const titleSz = rw < 105 ? 14 : rw < 135 ? 15.5 : 18;
    ctx.font = `${rw < 135 ? 400 : 300} ${titleSz}px "Segoe UI Light", "Segoe UI", system-ui, sans-serif`;
    ctx.fillText(title, rx + 12, sub ? ry + 28 : ry + Math.round(rh * 0.5 + titleSz * 0.34));
    if (sub) {
      ctx.font = '600 10.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.fillText(sub, rx + 12, ry + rh - 12);
    }
  }

  render(ctx, w, h, mode, data, eqGains, eqFreqs, eqQs, trackTitle, volume, dt, isPlaying) {
    this._dt = dt > 0.0005 && dt < 0.1 ? dt : 0.01667;
    this._time += this._dt;
    this.volume = volume;
    this._curPlaying = !!isPlaying;
    this._curSoundfield = data.soundfield || 'off';
    this._curEqGains = eqGains || WIN_EQ_DEF;
    this._curEqFreqs = eqFreqs || WIN_EQ_FREQS;
    this._curEqQs = eqQs || this._curEqQs;
    this.hitCount = 0;

    const dimKey = `${w}x${h}:${mode}:${this.isLight}:${this.metroThemeIdx}:${this.batteryPalIdx}`;
    if (this._gradDims !== dimKey) {
      this._grads.clear();
      this._gradDims = dimKey;
    }

    switch (mode) {
      case 'vista-aero-player':  this._drawVistaAeroPlayer(ctx, w, h, data, trackTitle); break;
      case 'vista-media-center': this._drawVistaMediaCenter(ctx, w, h, data, trackTitle); break;
      case 'vista-battery-orb':  this._drawVistaBatteryOrb(ctx, w, h, data, trackTitle); break;
      case 'vista-alchemy':      this._drawVistaAlchemy(ctx, w, h, data, trackTitle); break;
      case 'win8-start-tiles':   this._drawWin8StartTiles(ctx, w, h, data, trackTitle); break;
      case 'win8-zune-twist':    this._drawWin8ZuneTwist(ctx, w, h, data, trackTitle); break;
      case 'win8-xbox-neon':     this._drawWin8XboxNeon(ctx, w, h, data, trackTitle); break;
      case 'win8-groove-eq':     this._drawWin8GrooveEq(ctx, w, h, data, trackTitle); break;
      default:                   this._drawVistaAeroPlayer(ctx, w, h, data, trackTitle); break;
    }
  }

  /* ========================================================================
     1. WINDOWS VISTA AERO PLAYER 11 — Smoked Sapphire Glass + WMP Bars/Waves/Scope
     ======================================================================== */
  _drawVistaAeroPlayer(ctx, w, h, data, trackTitle) {
    const bgG = this._lgrad(ctx, 'vpBg', 0, 0, 0, h, [0, '#071b33', 0.55, '#0b2c52', 1, '#030d1a']);
    ctx.fillStyle = bgG;
    ctx.fillRect(0, 0, w, h);

    // Living Vista Aurora silk ribbons & atmospheric emerald-cyan sky haze
    const aur = this._rgrad(ctx, 'vpAur', w * 0.25, h * 0.2, 10, w * 0.25, h * 0.2, w * 0.55, [
      0, 'rgba(34, 211, 238, 0.22)', 0.5, 'rgba(16, 185, 129, 0.10)', 1, 'rgba(0,0,0,0)',
    ]);
    ctx.fillStyle = aur; ctx.fillRect(0, 0, w, h);
    const aur2 = this._rgrad(ctx, 'vpAur2', w * 0.78, h * 0.72, 10, w * 0.78, h * 0.72, w * 0.45, [
      0, 'rgba(56, 189, 248, 0.16)', 0.55, 'rgba(16, 185, 129, 0.06)', 1, 'rgba(0,0,0,0)',
    ]);
    ctx.fillStyle = aur2; ctx.fillRect(0, 0, w, h);
    ctx.save();
    for (let r = 0; r < 2; r++) {
      ctx.beginPath();
      const yBase = h * (0.28 + r * 0.26);
      ctx.moveTo(0, yBase);
      for (let x = 0; x <= w; x += Math.max(40, w / 16)) {
        const y = yBase + Math.sin(x * 0.003 + this._time * (0.28 + r * 0.12) + r * 2.1) * (34 + r * 14);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, yBase + 130); ctx.lineTo(0, yBase + 130); ctx.closePath();
      ctx.fillStyle = r === 0 ? 'rgba(56, 214, 255, 0.055)' : 'rgba(52, 211, 153, 0.045)';
      ctx.fill();
    }
    ctx.restore();

    const refW = 1040, refH = 540;
    const sc = Math.min((w - 28) / refW, (h - 24) / refH, 1.48);
    const ox = Math.round((w - refW * sc) * 0.5);
    const oy = Math.round((h - refH * sc) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = sc;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(sc, sc);

    // Layered soft Aero glass window drop-shadow halo (zero shadowBlur!)
    ctx.fillStyle = 'rgba(0, 8, 20, 0.45)';
    ctx.beginPath(); ctx.roundRect(-8, 10, refW + 16, refH + 12, 18); ctx.fill();
    ctx.fillStyle = 'rgba(0, 12, 28, 0.24)';
    ctx.beginPath(); ctx.roundRect(-16, 16, refW + 32, refH + 20, 24); ctx.fill();

    // Aero Window Outer Glow & Smoked Glass Frame
    const winG = this._lgrad(ctx, 'vpWin', 0, 0, 0, refH, [
      0, 'rgba(42, 72, 108, 0.92)', 0.14, 'rgba(18, 34, 58, 0.94)', 0.86, 'rgba(10, 20, 38, 0.96)', 1, 'rgba(22, 42, 70, 0.94)',
    ]);
    ctx.fillStyle = winG;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(180, 232, 255, 0.55)'; ctx.lineWidth = 1.8; ctx.stroke();

    // Double-line DWM Aero Frosted Glass Refraction Bezel
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(2.5, 2.5, refW - 5, refH - 5, 10); ctx.stroke();

    // Diagonal Vista Glass Titlebar Specular Reflection Sweep
    ctx.save();
    ctx.beginPath(); ctx.roundRect(1, 1, refW - 2, refH - 2, 11); ctx.clip();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(refW * 0.65, 0); ctx.lineTo(refW * 0.35, 110); ctx.lineTo(0, 110);
    ctx.closePath(); ctx.fill();
    ctx.restore();

    // Classic Vista Caption Bar & [ - ] [ [] ] [ X ] Glowing Glass Window Cluster
    ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#e0f4ff'; ctx.textAlign = 'left';
    ctx.fillText(`Windows Media Player 11  —  ${(trackTitle || 'No Audio Source').slice(0, 40)}`, 18, 25);

    const subNames = ['FIRESTORM', 'OCEAN MIST', 'SCOPE'];
    for (let s = 0; s < 3; s++) {
      this._drawAeroGlassPill(ctx, 560 + s * 96, 8, 88, 24, subNames[s], this.wmpVizSub === s, 'setWmpSub', s);
    }

    // Vista Minimize & Maximize Glass Capsules + Crimson Close Capsule top-right
    for (let wb = 0; wb < 2; wb++) {
      const bx = refW - 116 + wb * 28;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.beginPath(); ctx.roundRect(bx, 4, 26, 20, 3); ctx.fill();
      ctx.strokeStyle = 'rgba(200, 238, 255, 0.45)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.32)'; ctx.fillRect(bx + 1, 5, 24, 8);
    }
    ctx.fillStyle = '#e2e8f0'; ctx.fillRect(refW - 108, 16, 10, 2);
    ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 1.4; ctx.strokeRect(refW - 79, 9, 8, 8);

    ctx.fillStyle = '#d1382e';
    ctx.beginPath(); ctx.roundRect(refW - 56, 4, 46, 20, 4); ctx.fill();
    ctx.strokeStyle = 'rgba(255, 190, 185, 0.55)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.48)'; ctx.fillRect(refW - 55, 5, 44, 8);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(refW - 37, 10); ctx.lineTo(refW - 29, 18);
    ctx.moveTo(refW - 29, 10); ctx.lineTo(refW - 37, 18);
    ctx.stroke();

    // Inner Recessed Dark Glass Viewport
    const vx = 18, vy = 42, vw = refW - 36, vh = refH - 134;
    ctx.fillStyle = '#030812';
    ctx.beginPath(); ctx.roundRect(vx, vy, vw, vh, 8); ctx.fill();
    ctx.strokeStyle = 'rgba(130, 210, 255, 0.34)'; ctx.lineWidth = 1.5; ctx.stroke();

    const spec = data.specSmooth;
    const fArr = data.freqMain;
    const nBins = spec ? spec.length : fArr.length;
    const attA = 1 - Math.exp(-this._dt * 34);
    const relA = 1 - Math.exp(-this._dt * 26);

    if (this.wmpVizSub === 2) {
      // Classic Vista Scope Mode
      const midY = vy + vh * 0.5;
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(vx + 10, midY); ctx.lineTo(vx + vw - 10, midY); ctx.stroke();
      const tL = data.timeL;
      ctx.strokeStyle = '#7aeafe'; ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let i = 0; i <= 140; i++) {
        const x = vx + 16 + (i / 140) * (vw - 32);
        const s = tL ? tL[((i / 140) * 511) | 0] : 0;
        const y = midY - s * (vh * 0.40);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    } else {
      // WMP11 Firestorm (0) or Ocean Mist (1) 64-Band Columns with Floating Peak Caps & Floor Reflection
      const count = 64;
      const bw = (vw - 32) / count;
      const baseY = vy + vh * 0.78;
      const maxH = vh * 0.66;
      for (let i = 0; i < count; i++) {
        const u = i / Math.max(1, count - 1);
        const bin = Math.min(nBins - 1, Math.max(1, ((Math.pow(u, 1.78)) * (nBins * 0.52)) | 0));
        const rawSig = spec ? spec[bin] : fArr[bin] / 255;
        const raw = Math.pow(Math.min(1, rawSig * (1.2 + u * 2.15)), 0.76);
        let cur = this._bars64[i] + (raw - this._bars64[i]) * (raw > this._bars64[i] ? attA : relA);
        if (cur < 0.002) cur = 0;
        this._bars64[i] = cur;
        let pk = cur > this._peaks64[i] ? cur : Math.max(cur, this._peaks64[i] - this._dt * 0.95);
        if (pk < 0.002) pk = 0;
        this._peaks64[i] = pk;

        const bh = cur * maxH;
        const bx = vx + 16 + i * bw;
        if (bh > 0.75) {
          const barG = this.wmpVizSub === 0
            ? this._lgrad(ctx, 'vpFire', 0, baseY - maxH, 0, baseY, [0, '#fff7a8', 0.35, '#ff8c00', 1, '#9e0b0f'])
            : this._lgrad(ctx, 'vpOc', 0, baseY - maxH, 0, baseY, [0, '#d9f9ff', 0.4, '#38bdf8', 1, '#044880']);
          ctx.fillStyle = barG;
          ctx.fillRect(bx, baseY - bh, bw - 3, bh);
          ctx.globalAlpha = 0.24;
          ctx.fillRect(bx, baseY + 2, bw - 3, bh * 0.28);
          ctx.globalAlpha = 1;
        }
        if (pk > 0.006) {
          const pkY = baseY - pk * maxH - 4;
          ctx.fillStyle = this.wmpVizSub === 0 ? '#ffe878' : '#a5f3fc';
          ctx.fillRect(bx, pkY, bw - 3, 2.5);
        }
      }
    }

    // Bottom Iconic WMP11 Control Transport Dock + Center Glowing Glass Play Orb
    const dockY = refH - 78;
    const dockG = this._lgrad(ctx, 'vpDock', 0, dockY, 0, refH - 8, [0, '#182b46', 0.5, '#0b182a', 1, '#060d18']);
    ctx.fillStyle = dockG;
    ctx.beginPath(); ctx.roundRect(14, dockY, refW - 28, 66, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(130, 210, 255, 0.35)'; ctx.stroke();

    // Left DSP Toggle Pills
    this._drawAeroGlassPill(ctx, 28, dockY + 20, 68, 26, 'DBFB', data.dbfb, 'dbfb');
    this._drawAeroGlassPill(ctx, 104, dockY + 20, 68, 26, 'DSEE', data.dsee, 'dsee');
    this._drawAeroGlassPill(ctx, 180, dockY + 20, 74, 26, 'HALL', data.soundfield === 'hall', 'soundfield', 'hall');
    this._drawAeroGlassPill(ctx, 262, dockY + 20, 74, 26, 'JAZZ', data.soundfield === 'jazz', 'soundfield', 'jazz');

    // Center Turquoise Vista Play/Pause Orb flanked by Prev / Next Chrome Buttons
    const cx = refW * 0.5, cy = dockY + 33;
    this._drawAeroGlassPill(ctx, cx - 108, cy - 13, 62, 26, '⏮ PREV', false, 'prev');
    this._drawAeroGlassPill(ctx, cx + 46, cy - 13, 62, 26, 'NEXT ⏭', false, 'next');

    this._addHit(cx - 26, cy - 26, 52, 52, 'playPause');
    const orbG = this._rgrad(ctx, `vpOrb:${this._curPlaying}`, cx, cy - 10, 4, cx, cy, 26, [
      0, '#d8f8ff', 0.45, '#19b5fe', 0.82, '#0263b0', 1, '#013463',
    ]);
    ctx.fillStyle = orbG;
    ctx.beginPath(); ctx.arc(cx, cy, 25, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#bceeff'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#ffffff';
    if (this._curPlaying) {
      ctx.fillRect(cx - 7, cy - 9, 5, 18);
      ctx.fillRect(cx + 2, cy - 9, 5, 18);
    } else {
      ctx.beginPath();
      ctx.moveTo(cx - 6, cy - 10); ctx.lineTo(cx + 10, cy); ctx.lineTo(cx - 6, cy + 10);
      ctx.closePath(); ctx.fill();
    }

    // Right Master Gel Volume Slider + Pink Reference
    this._drawAeroGlassPill(ctx, refW - 350, dockY + 20, 82, 26, 'PINK CAL', false, 'pink');
    const slx = refW - 246, slw = 212, sly = dockY + 30;
    this._addHit(slx - 8, sly - 14, slw + 16, 30, 'volH', 0, slx, slx + slw);
    ctx.fillStyle = '#071426';
    ctx.beginPath(); ctx.roundRect(slx, sly, slw, 8, 4); ctx.fill();
    ctx.fillStyle = '#22d3ee';
    ctx.beginPath(); ctx.roundRect(slx, sly, slw * this.volume, 8, 4); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(slx + slw * this.volume, sly + 4, 8, 0, Math.PI * 2); ctx.fill();
    ctx.font = '700 9.5px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#9ce6ff'; ctx.textAlign = 'center';
    ctx.fillText(`VOLUME ${Math.round(this.volume * 100)}%`, slx + slw * 0.5, sly - 8);

    ctx.restore();
  }

  /* ========================================================================
     2. WINDOWS MEDIA CENTER AURORA LOUNGE — 10-Foot Cobalt Panorama & Glass Start Ring
     ======================================================================== */
  _drawVistaMediaCenter(ctx, w, h, data, trackTitle) {
    const bg = this._lgrad(ctx, 'wmcBg', 0, 0, 0, h, [0, '#021636', 0.45, '#083a75', 0.85, '#05224d', 1, '#020b1a']);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);

    // Sweeping Vista Media Center Silk Aurora Curtains across top panorama
    for (let c = 0; c < 3; c++) {
      ctx.beginPath();
      const base = h * (0.14 + c * 0.08);
      ctx.moveTo(0, 0);
      for (let x = 0; x <= w; x += 24) {
        const u = x / w;
        const y = base + Math.sin(u * 4.5 + this._time * (0.6 + c * 0.25) + c) * (34 + data.bass * 38);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, 0); ctx.closePath();
      ctx.fillStyle = c === 0 ? 'rgba(56, 189, 248, 0.14)' : c === 1 ? 'rgba(16, 185, 129, 0.11)' : 'rgba(122, 234, 254, 0.08)';
      ctx.fill();
    }

    const refW = 1040, refH = 540;
    const sc = Math.min((w - 24) / refW, (h - 20) / refH, 1.48);
    const ox = Math.round((w - refW * sc) * 0.5);
    const oy = Math.round((h - refH * sc) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = sc;

    ctx.save(); ctx.translate(ox, oy); ctx.scale(sc, sc);

    // Classic WMC Panorama Strip Typography
    ctx.font = '300 28px "Segoe UI Light", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(180, 224, 255, 0.42)';
    ctx.textAlign = 'left';
    ctx.fillText('pictures + video     music', 38, 56);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('now playing', 445, 56);
    ctx.fillStyle = 'rgba(180, 224, 255, 0.42)';
    ctx.fillText('spectrum + eq', 635, 56);

    ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#92e5ff';
    ctx.fillText(`{( ${(trackTitle || 'SONORA MEDIA CENTER').slice(0, 44).toUpperCase()} )}   ·   ${data.lufs.toFixed(1)} LUFS   ·   PEAK ${data.truePeak.toFixed(1)} dB`, 38, 84);

    // WMC 32-Band Glowing Sapphire & Aurora Spectrum Lounge Floor
    const sx = 38, sy = 106, sw = refW - 76, sh = 290;
    ctx.fillStyle = 'rgba(2, 16, 40, 0.56)';
    ctx.beginPath(); ctx.roundRect(sx, sy, sw, sh, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(122, 234, 254, 0.34)'; ctx.lineWidth = 1.5; ctx.stroke();

    const spec = data.specSmooth;
    const nBins = spec ? spec.length : data.freqMain.length;
    const bw = (sw - 40) / 32;
    const attA = 1 - Math.exp(-this._dt * 30), relA = 1 - Math.exp(-this._dt * 26);
    const floorY = sy + sh - 46;
    for (let i = 0; i < 32; i++) {
      const u = i / 31;
      const bin = Math.min(nBins - 1, Math.max(1, ((Math.pow(u, 1.78)) * (nBins * 0.52)) | 0));
      const rawSig = spec ? spec[bin] : data.freqMain[bin] / 255;
      const raw = Math.pow(Math.min(1, rawSig * (1.2 + u * 2.25)), 0.76);
      let cur = this._bars32[i] + (raw - this._bars32[i]) * (raw > this._bars32[i] ? attA : relA);
      if (cur < 0.002) cur = 0;
      this._bars32[i] = cur;
      let pk = cur > this._peaks32[i] ? cur : Math.max(cur, this._peaks32[i] - this._dt * 0.95);
      if (pk < 0.002) pk = 0;
      this._peaks32[i] = pk;

      const bh = cur * 212;
      const bx = sx + 20 + i * bw;
      if (bh > 0.75) {
        const bgCol = this._lgrad(ctx, 'wmcBar', 0, sy + 20, 0, floorY, [0, '#b9ffd8', 0.45, '#38bdf8', 1, '#065aa8']);
        ctx.fillStyle = bgCol;
        ctx.beginPath(); ctx.roundRect(bx, floorY - bh, bw - 5, bh, Math.min(3, bh * 0.5)); ctx.fill();
        ctx.globalAlpha = 0.22;
        ctx.fillRect(bx, floorY + 4, bw - 5, bh * 0.16);
        ctx.globalAlpha = 1;
      }
      if (pk > 0.006) {
        ctx.fillStyle = '#ecfeff';
        ctx.fillRect(bx, floorY - pk * 212 - 5, bw - 5, 3);
      }
    }

    // Iconic WMC Illuminated Green Start Ring & Interactive Glass Transport Medallions
    const rowY = 446;
    const med = [
      ['PREV', 'prev', 0, false],
      ['PLAY/PAUSE', 'playPause', 0, this._curPlaying],
      ['NEXT', 'next', 0, false],
      ['DBFB', 'dbfb', 0, data.dbfb],
      ['DSEE', 'dsee', 0, data.dsee],
      ['SPACE', 'cycleSpace', 0, this._curSoundfield !== 'off'],
      ['WARM EQ', 'eqPreset', 'warm', false],
    ];
    for (let i = 0; i < med.length; i++) {
      const [lbl, act, par, lit] = med[i];
      this._drawAeroGlassPill(ctx, 38 + i * 114, rowY, 104, 42, lbl, lit, act, par, i === 1 ? '#10b981' : '#0ea5e9');
    }

    // Green WMC Signature Jewel Badge right corner
    const gx = refW - 92, gy = rowY + 21;
    const gOrb = this._rgrad(ctx, 'wmcJewel', gx, gy - 6, 3, gx, gy, 24, [0, '#d1fae5', 0.45, '#10b981', 1, '#064e3b']);
    ctx.fillStyle = gOrb;
    ctx.beginPath(); ctx.arc(gx, gy, 24, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.font = '800 9px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('MEDIA', gx, gy - 1); ctx.fillText('CENTER', gx, gy + 10);

    ctx.restore();
  }

  /* ========================================================================
     3. VISTA BATTERY ORB & DESKTOP SIDEBAR GADGETS
     ======================================================================== */
  _drawVistaBatteryOrb(ctx, w, h, data, trackTitle) {
    const pal = BATTERY_PALETTES[this.batteryPalIdx];
    ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, w, h);
    if (ambientBackdrop.enabled) {
      ctx.save();
      ctx.globalAlpha = 0.6;
      ambientBackdrop.render(ctx, w, h, Math.min(1, (data.rmsLin || 0) * 4), this._dt);
      ctx.restore();
    }

    const refW = 1060, refH = 540;
    const sc = Math.min((w - 24) / refW, (h - 20) / refH, 1.48);
    const ox = Math.round((w - refW * sc) * 0.5);
    const oy = Math.round((h - refH * sc) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = sc;

    ctx.save(); ctx.translate(ox, oy); ctx.scale(sc, sc);

    // Left Radial WMP Battery Core Canvas Stage
    const bx = 26, by = 24, bw = 656, bh = refH - 48;
    ctx.fillStyle = 'rgba(8, 16, 32, 0.85)';
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 14); ctx.fill();
    ctx.strokeStyle = 'rgba(148, 226, 255, 0.35)'; ctx.lineWidth = 1.6; ctx.stroke();

    const cx = bx + bw * 0.5, cy = by + bh * 0.5;
    const spec = data.specSmooth;
    const nBins = spec ? spec.length : data.freqMain.length;
    this._addHit(cx - 120, cy - 120, 240, 240, 'cycleBatMorph');

    // Outer Halo Plasma Rings
    for (let ring = 0; ring < 3; ring++) {
      const rr = (64 + ring * 54) * (1 + data.bass * 0.16);
      ctx.strokeStyle = ring === 0 ? pal.c1 : ring === 1 ? pal.c2 : pal.c3;
      ctx.globalAlpha = 0.72 - ring * 0.18;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i <= 72; i++) {
        const a = (i / 72) * Math.PI * 2 + this._time * (ring % 2 === 0 ? 0.55 : -0.45);
        const bin = Math.min(nBins - 1, ((Math.pow(i / 72, 1.8) * (nBins * 0.65)) | 0));
        const raw = (spec ? spec[bin] : data.freqMain[bin] / 255);
        const amp = Math.min(1.25, raw * 1.45);
        const mod = this.batteryMorphIdx === 1
          ? Math.sin(a * 6) * 24 * (0.45 + data.mid)
          : this.batteryMorphIdx === 2
            ? Math.cos(a * 3 + this._time * 2) * 32 * data.high
            : 0;
        const r = rr + amp * (58 + ring * 24) + mod;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Inner Glowing Battery Nucleus + Click Morph Hint
    const coreG = this._rgrad(ctx, `batCore:${this.batteryPalIdx}`, cx, cy, 4, cx, cy, 56, [
      0, '#ffffff', 0.4, pal.c1, 0.8, pal.c2, 1, 'rgba(0,0,0,0)',
    ]);
    ctx.fillStyle = coreG;
    ctx.beginPath(); ctx.arc(cx, cy, 56 + data.bass * 26, 0, Math.PI * 2); ctx.fill();
    ctx.font = '700 10px "Segoe UI", sans-serif'; ctx.fillStyle = pal.c1; ctx.textAlign = 'center';
    ctx.fillText('WMP BATTERY CORE · CLICK TO MORPH', cx, by + bh - 16);

    // Palette Pills bottom-left
    for (let i = 0; i < BATTERY_PALETTES.length; i++) {
      this._drawAeroGlassPill(ctx, bx + 18 + i * 94, by + 16, 86, 26, BATTERY_PALETTES[i].name, this.batteryPalIdx === i, 'setBatPal', i);
    }

    // Right Column: Windows Vista Desktop Sidebar Glass Dock + Interactive EQ Gadgets
    const sx = 700, sw = refW - 724;
    const sG = this._lgrad(ctx, 'batSide', sx, 24, sx + sw, 24, [0, 'rgba(20, 42, 72, 0.82)', 1, 'rgba(8, 18, 34, 0.90)']);
    ctx.fillStyle = sG;
    ctx.beginPath(); ctx.roundRect(sx, 24, sw, refH - 48, 14); ctx.fill();
    ctx.strokeStyle = 'rgba(180, 232, 255, 0.42)'; ctx.stroke();

    ctx.font = '700 11px "Segoe UI", sans-serif'; ctx.fillStyle = '#bae6fd'; ctx.textAlign = 'center';
    ctx.fillText('VISTA SIDEBAR GADGETS', sx + sw * 0.5, 48);

    // Top Gadget: Domed Clock-Style Output Meter
    const gx = sx + sw * 0.5, gy = 114, gr = 48;
    ctx.fillStyle = '#071a30';
    ctx.beginPath(); ctx.arc(gx, gy, gr, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(122, 234, 254, 0.65)'; ctx.lineWidth = 2; ctx.stroke();
    const vuAng = -Math.PI * 0.8 + Math.min(1, Math.max(0.05, (data.lufs + 52) / 48)) * Math.PI * 1.6;
    ctx.strokeStyle = '#7aeafe'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + Math.cos(vuAng) * 38, gy + Math.sin(vuAng) * 38); ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(gx, gy, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.font = '700 10px "SF Mono", monospace'; ctx.fillStyle = '#9ce6ff';
    ctx.fillText(`${data.lufs.toFixed(1)} LUFS`, gx, gy + 28);

    // Mid Gadget: Interactive 5-Band Vertical Glass EQ Sliders
    ctx.font = '700 10px "Segoe UI", sans-serif'; ctx.fillStyle = '#d8f4ff';
    ctx.fillText('5-BAND GLASS EQ (DRAG / DBL-CLK)', sx + sw * 0.5, 192);
    const eqTop = 208, eqH = 148, colW = sw / 5;
    for (let b = 0; b < 5; b++) {
      const fx = sx + 16 + b * ((sw - 32) / 5) + ((sw - 32) / 10);
      this._sliderBoxes[b].x = fx - 16; this._sliderBoxes[b].y = eqTop;
      this._sliderBoxes[b].w = 32; this._sliderBoxes[b].h = eqH;
      this._addHit(fx - 16, eqTop, 32, eqH, 'eqBarV', b, 0, 0, eqTop, eqTop + eqH, b);
      ctx.fillStyle = 'rgba(4, 16, 32, 0.85)';
      ctx.beginPath(); ctx.roundRect(fx - 4, eqTop, 8, eqH, 4); ctx.fill();
      const gVal = this._curEqGains[b] || 0;
      const knobY = eqTop + ((12 - gVal) / 24) * eqH;
      ctx.fillStyle = '#38bdf8';
      const midY = eqTop + eqH * 0.5;
      ctx.fillRect(fx - 2.5, Math.min(midY, knobY), 5, Math.abs(knobY - midY));
      ctx.fillStyle = '#e0f7ff';
      ctx.beginPath(); ctx.arc(fx, knobY, 7.5, 0, Math.PI * 2); ctx.fill();
      ctx.font = '700 9px "Segoe UI", sans-serif'; ctx.fillStyle = '#9be8ff';
      const fHz = this._curEqFreqs[b] || WIN_EQ_FREQS[b];
      ctx.fillText(fHz >= 1000 ? `${(fHz / 1000).toFixed(1)}k` : `${fHz}`, fx, eqTop + eqH + 16);
    }

    // Bottom Gadget Switches
    this._drawAeroGlassPill(ctx, sx + 22, refH - 124, 144, 30, this._curPlaying ? 'PAUSE AUDIO' : 'PLAY SYNTH', this._curPlaying, 'playPause');
    this._drawAeroGlassPill(ctx, sx + 174, refH - 124, 140, 30, 'SPACE', this._curSoundfield !== 'off', 'cycleSpace');
    this._drawAeroGlassPill(ctx, sx + 22, refH - 82, 144, 30, 'DBFB BASS', data.dbfb, 'dbfb');
    this._drawAeroGlassPill(ctx, sx + 174, refH - 82, 140, 30, 'DSEE AIR', data.dsee, 'dsee');

    ctx.restore();
  }

  /* ========================================================================
     4. WMP ALCHEMY LIQUID BLISS — Flowing Harmonic Silk & Frosted Glass Dock
     ======================================================================== */
  _drawVistaAlchemy(ctx, w, h, data, trackTitle) {
    const pal = BATTERY_PALETTES[this.alchemyPalIdx];
    const bg = this._lgrad(ctx, `alch:${this.alchemyPalIdx}`, 0, 0, 0, h, [0, pal.bg, 1, '#02060f']);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);

    const refW = 1040, refH = 540;
    const sc = Math.min(w / refW, h / refH);
    const ox = Math.round((w - refW * sc) * 0.5);
    const oy = Math.round((h - refH * sc) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = sc;

    ctx.save(); ctx.translate(ox, oy); ctx.scale(sc, sc);

    // Floating Frosted Light Bokeh Droplets
    for (let i = 0; i < 28; i++) {
      const dx = ((this._dropletX[i] + Math.sin(this._time * 0.35 + i) * 0.04)) * refW;
      const dy = ((this._dropletY[i] + Math.cos(this._time * 0.28 + i * 1.3) * 0.05)) * refH;
      const dr = this._dropletR[i] * (1 + data.bass * 0.5);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(122, 234, 254, 0.16)' : 'rgba(255, 255, 255, 0.14)';
      ctx.beginPath(); ctx.arc(dx, dy, dr, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.34)'; ctx.lineWidth = 1; ctx.stroke();
    }

    // Morphing Alchemy Triple Spline Harmonic Waves
    const spec = data.specSmooth;
    const nBins = spec ? spec.length : data.freqMain.length;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let layer = 0; layer < 4; layer++) {
      ctx.strokeStyle = layer === 0 ? pal.c1 : layer === 1 ? pal.c2 : pal.c3;
      ctx.lineWidth = 2.4 - layer * 0.35;
      ctx.beginPath();
      for (let i = 0; i <= 95; i++) {
        const u = i / 95;
        const bin = Math.min(nBins - 1, Math.max(1, (u * nBins * 0.45) | 0));
        const amp = spec ? spec[bin] : data.freqMain[bin] / 255;
        const px = 40 + u * (refW - 80) + Math.sin(u * 8 + this._time * (1.2 + layer * 0.3)) * 22 * (0.4 + data.mid);
        const py = refH * 0.46
          + Math.sin(u * Math.PI * (2 + layer) + this._time * (1.5 + layer * 0.4)) * (56 + data.bass * 75)
          - amp * 135 * Math.sin(u * Math.PI);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();

    // Floating Aero Translucent Control Dock (IMG_8971 / Vista WMP style controls)
    const dw = 540, dh = 46, dx = (refW - dw) * 0.5, dy = refH - 64;
    ctx.fillStyle = 'rgba(10, 26, 48, 0.72)';
    ctx.beginPath(); ctx.roundRect(dx, dy, dw, dh, 23); ctx.fill();
    ctx.strokeStyle = 'rgba(180, 232, 255, 0.48)'; ctx.lineWidth = 1.4; ctx.stroke();

    this._drawAeroGlassPill(ctx, dx + 14, dy + 10, 74, 26, '⏮ PREV', false, 'prev');
    this._drawAeroGlassPill(ctx, dx + 94, dy + 10, 74, 26, 'NEXT ⏭', false, 'next');
    this._drawAeroGlassPill(ctx, dx + 174, dy + 10, 86, 26, this._curPlaying ? 'PAUSE' : 'PLAY', this._curPlaying, 'playPause');
    this._drawAeroGlassPill(ctx, dx + 266, dy + 10, 92, 26, 'PALETTE', false, 'cycleAlchPal');
    this._drawAeroGlassPill(ctx, dx + 364, dy + 10, 80, 26, 'DBFB', data.dbfb, 'dbfb');
    this._drawAeroGlassPill(ctx, dx + 450, dy + 10, 76, 26, 'DSEE', data.dsee, 'dsee');

    ctx.font = '600 11px "Segoe UI", sans-serif'; ctx.fillStyle = pal.c1; ctx.textAlign = 'center';
    ctx.fillText(`WINDOWS VISTA ALCHEMY · ${pal.name} · ${(trackTitle || 'READY').slice(0, 32).toUpperCase()}`, refW * 0.5, 32);

    ctx.restore();
  }

  /* ========================================================================
     5. WINDOWS 8 METRO START LIVE TILES — Sharp 0px Panoramas + Reactive Tiles
     ======================================================================== */
  _drawWin8StartTiles(ctx, w, h, data, trackTitle) {
    const th = METRO_THEMES[this.metroThemeIdx];
    ctx.fillStyle = '#0f0f12'; ctx.fillRect(0, 0, w, h);
    if (ambientBackdrop.enabled) {
      ctx.save();
      ctx.globalAlpha = 0.58;
      ambientBackdrop.render(ctx, w, h, Math.min(1, (data.rmsLin || 0) * 4), this._dt);
      ctx.restore();
    }

    // Signature subtle Windows 8 geometric Start wallpaper ribbon accent lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.lineWidth = 1.5;
    for (let d = -2; d < 8; d++) {
      ctx.beginPath(); ctx.moveTo(d * 220, 0); ctx.lineTo(d * 220 + 260, h); ctx.stroke();
    }

    const refW = 1040, refH = 540;
    const sc = Math.min((w - 24) / refW, (h - 20) / refH, 1.48);
    const ox = Math.round((w - refW * sc) * 0.5);
    const oy = Math.round((h - refH * sc) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = sc;

    ctx.save(); ctx.translate(ox, oy); ctx.scale(sc, sc);

    // Classic Segoe UI Light Top Panorama Header + Right Accent Color Tile
    ctx.font = '300 34px "Segoe UI Light", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left';
    ctx.fillText('Start', 34, 54);
    ctx.font = '400 13px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.68)';
    ctx.fillText(`MUSIC + SPECTRUM   //   ${(trackTitle || 'SONORA METRIC').slice(0, 34).toUpperCase()}`, 124, 50);

    this._drawMetroTile(ctx, refW - 190, 22, 156, 40, th.accent, `COLOR: ${th.name}`, null, false, 0, 'cycleMetroTheme');

    // Compute smooth pulses for Live Tiles
    const pBass = Math.min(1, data.bass * 1.4);
    const pMid = Math.min(1, data.mid * 1.4);
    const pHigh = Math.min(1, data.high * 1.6);

    // Hero Wide Left Live Tile (Spectrum & Waveform Panorama)
    const hx = 34, hy = 86, hw = 456, hh = 210;
    ctx.fillStyle = th.tileB;
    ctx.fillRect(hx, hy, hw, hh);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.fillRect(hx + 12, hy + 42, hw - 24, hh - 74);

    const spec = data.specSmooth;
    const nBins = spec ? spec.length : data.freqMain.length;
    const attA = 1 - Math.exp(-this._dt * 32), relA = 1 - Math.exp(-this._dt * 26);
    const bw = (hw - 36) / 32;
    for (let i = 0; i < 32; i++) {
      const u = i / 31;
      const bin = Math.min(nBins - 1, Math.max(1, ((Math.pow(u, 1.78)) * (nBins * 0.50)) | 0));
      const rawSig = spec ? spec[bin] : data.freqMain[bin] / 255;
      const raw = Math.pow(Math.min(1, rawSig * (1.2 + u * 2.2)), 0.76);
      let cur = this._bars32[i] + (raw - this._bars32[i]) * (raw > this._bars32[i] ? attA : relA);
      if (cur < 0.002) cur = 0;
      this._bars32[i] = cur;
      const bh = cur * (hh - 88);
      if (bh < 0.75) continue;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(hx + 18 + i * bw, hy + hh - 38 - bh, bw - 3, bh);
    }
    ctx.font = '300 20px "Segoe UI Light", sans-serif'; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left';
    ctx.fillText('Music Spectrum Live', hx + 14, hy + 28);
    ctx.font = '600 10px "Segoe UI", sans-serif';
    ctx.fillText(`NOW PLAYING · ${data.lufs.toFixed(1)} LUFS · ${data.truePeak.toFixed(1)} dBTP`, hx + 14, hy + hh - 10);

    // Reactive Metro Live Tile Grid (0px sharp geometry!)
    this._drawMetroTile(ctx, 504, 86, 240, 100, th.tileA, this._curPlaying ? 'Pause' : 'Play', 'TRANSPORT CONTROL', this._curPlaying, pBass * 0.4, 'playPause');
    this._drawMetroTile(ctx, 756, 86, 120, 100, '#1d1d22', 'Prev', 'TRACK -', false, 0, 'prev');
    this._drawMetroTile(ctx, 886, 86, 120, 100, '#1d1d22', 'Next', 'TRACK +', false, 0, 'next');

    this._drawMetroTile(ctx, 504, 196, 160, 100, data.dbfb ? th.tileC : '#22232a', 'DBFB', data.dbfb ? 'ACTIVE +5dB' : 'OFF', data.dbfb, data.dbfb ? pBass * 0.5 : 0, 'dbfb');
    this._drawMetroTile(ctx, 674, 196, 160, 100, data.dsee ? th.tileD : '#22232a', 'DSEE Air', data.dsee ? '96kHz ON' : 'OFF', data.dsee, data.dsee ? pHigh * 0.5 : 0, 'dsee');
    this._drawMetroTile(ctx, 844, 196, 162, 100, th.tileF, 'Space', String(this._curSoundfield || 'off').toUpperCase(), this._curSoundfield !== 'off', pMid * 0.35, 'cycleSpace');

    // Lower Panoramic Live Tiles Row
    this._drawMetroTile(ctx, 34, 308, 222, 136, th.tileD, `${data.lufs.toFixed(1)} LUFS`, `PEAK ${data.truePeak.toFixed(1)} dB`, false, pBass * 0.35, 'eqPreset', 'sonyClear');
    this._drawMetroTile(ctx, 268, 308, 222, 136, th.tileE, data.pitch?.label || 'NO PITCH', `CREST ${data.crest.toFixed(1)} dB`, false, pMid * 0.35, 'eqPreset', 'warm');
    this._drawMetroTile(ctx, 504, 308, 240, 136, th.tileC, 'Pink Noise', 'CALIBRATION SIGNAL', false, 0, 'pink');

    // Right Wide Tile: Master Gain Interactive Horizontal Strip
    const vx = 756, vy = 308, vw = 250, vh = 136;
    ctx.fillStyle = '#1b1b20'; ctx.fillRect(vx, vy, vw, vh);
    ctx.font = '300 20px "Segoe UI Light", sans-serif'; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left';
    ctx.fillText(`Gain ${Math.round(this.volume * 100)}%`, vx + 14, vy + 32);
    this._addHit(vx + 14, vy + 64, vw - 28, 36, 'volH', 0, vx + 14, vx + vw - 14);
    ctx.fillStyle = '#33333a'; ctx.fillRect(vx + 14, vy + 76, vw - 28, 10);
    ctx.fillStyle = th.accent; ctx.fillRect(vx + 14, vy + 76, (vw - 28) * this.volume, 10);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(vx + 14 + (vw - 28) * this.volume - 4, vy + 68, 8, 26);

    // Bottom Metro Edge Hint Bar
    ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.font = '400 11px "Segoe UI", sans-serif';
    ctx.fillText('CLICK ANY LIVE TILE TO ENGAGE AUDIO DSP · FLAT GEOMETRY · SEAMLESS TOUCH METERING', 34, refH - 36);

    ctx.restore();
  }

  /* ========================================================================
     6. ZUNE HD KINETIC NOW PLAYING — Iconic Dark Editorial + Magenta/Orange Streaks
     ======================================================================== */
  _drawWin8ZuneTwist(ctx, w, h, data, trackTitle) {
    ctx.fillStyle = '#09090b'; ctx.fillRect(0, 0, w, h);

    const refW = 1040, refH = 540;
    const sc = Math.min((w - 24) / refW, (h - 20) / refH, 1.48);
    const ox = Math.round((w - refW * sc) * 0.5);
    const oy = Math.round((h - refH * sc) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = sc;

    ctx.save(); ctx.translate(ox, oy); ctx.scale(sc, sc);

    // Giant Background Watermark Kinetic Pitch Note / Telemetry (signature Zune Software style!)
    ctx.font = '800 148px "Segoe UI", sans-serif';
    ctx.fillStyle = 'rgba(255, 46, 147, 0.09)';
    ctx.textAlign = 'right';
    ctx.fillText((data.pitch?.note || 'ZN').toUpperCase(), refW - 24, 158);

    // Drifting Horizontal Zune Twist Editorial Phrases (4 cleanly separated non-overlapping lanes)
    ctx.save();
    ctx.beginPath();
    ctx.rect(40, 196, refW - 80, 180);
    ctx.clip();
    const laneCount = 4;
    const laneSpan = refW + 420;
    for (let lane = 0; lane < laneCount; lane++) {
      const spd = (0.016 + (lane % 3) * 0.009) * (1 + data.bass * 1.15);
      this._zuneX[lane] = ((this._zuneX[lane] || (lane * 0.27)) + spd * this._dt) % 1.0;
      const wy = 224 + lane * 42;
      const wIdx = lane % this._zuneWords.length;
      const wIdx2 = (lane + laneCount) % this._zuneWords.length;
      ctx.font = lane % 2 === 0 ? '300 24px "Segoe UI Light", sans-serif' : '700 17px "Segoe UI", sans-serif';
      ctx.fillStyle = lane % 3 === 0 ? 'rgba(255, 46, 147, 0.11)' : lane % 3 === 1 ? 'rgba(255, 119, 0, 0.10)' : 'rgba(255, 255, 255, 0.07)';
      ctx.textAlign = 'left';
      const x1 = ((this._zuneX[lane] * laneSpan) % laneSpan) - 210;
      const x2 = (((this._zuneX[lane] + 0.52) * laneSpan) % laneSpan) - 210;
      ctx.fillText(this._zuneWords[wIdx], x1, wy);
      if (wIdx2 !== wIdx) {
        const w1 = ctx.measureText(this._zuneWords[wIdx]).width;
        if (Math.abs(x2 - x1) > w1 + 48) {
          ctx.fillText(this._zuneWords[wIdx2], x2, wy);
        }
      }
    }
    ctx.restore();

    // Foreground Zune Track Typography
    ctx.font = '300 40px "Segoe UI Light", "Segoe UI", sans-serif';
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left';
    ctx.fillText((trackTitle || 'ZUNE NOW PLAYING').slice(0, 26), 44, 140);
    ctx.font = '700 12px "Segoe UI", sans-serif';
    ctx.fillStyle = '#ff2e93';
    ctx.fillText(`SONORA ZUNE HD CONSOLE   ·   LUFS ${data.lufs.toFixed(1)}   ·   PEAK ${data.truePeak.toFixed(1)} dBTP`, 46, 168);

    // Signature Zune Pink-Orange Dual Gradient Hairline Spectrum & Waveform
    const spec = data.specSmooth;
    const nBins = spec ? spec.length : data.freqMain.length;
    const attA = 1 - Math.exp(-this._dt * 30), relA = 1 - Math.exp(-this._dt * 26);
    const barY = 365;
    const zg = this._lgrad(ctx, 'zuneBar', 44, barY - 165, 44, barY, [0, '#ff2e93', 0.55, '#ff7700', 1, '#581c87']);
    const bw = (refW - 88) / 64;
    for (let i = 0; i < 64; i++) {
      const u = i / 63;
      const bin = Math.min(nBins - 1, Math.max(1, ((Math.pow(u, 1.78)) * (nBins * 0.52)) | 0));
      const rawSig = spec ? spec[bin] : data.freqMain[bin] / 255;
      const raw = Math.pow(Math.min(1, rawSig * (1.2 + u * 2.2)), 0.76);
      let cur = this._bars64[i] + (raw - this._bars64[i]) * (raw > this._bars64[i] ? attA : relA);
      if (cur < 0.002) cur = 0;
      this._bars64[i] = cur;
      const bh = cur * 165;
      if (bh < 0.75) continue;
      ctx.fillStyle = zg;
      ctx.fillRect(44 + i * bw, barY - bh, bw - 3, bh);
    }

    // Outlined Minimalist Zune Circular Transport & Rectangular DSP Strips at bottom
    const ty = 432;
    const drawCircleBtn = (cx, cy, r, lbl, lit, act) => {
      this._addHit(cx - r, cy - r, r * 2, r * 2, act);
      ctx.strokeStyle = lit ? '#ff2e93' : '#9ca3af'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      ctx.font = '700 11px "Segoe UI", sans-serif'; ctx.fillStyle = lit ? '#ff2e93' : '#f3f4f6';
      ctx.textAlign = 'center'; ctx.fillText(lbl, cx, cy + 4);
    };
    drawCircleBtn(68, ty, 22, '⏮', false, 'prev');
    drawCircleBtn(122, ty, 26, this._curPlaying ? '❚❚' : '▶', this._curPlaying, 'playPause');
    drawCircleBtn(176, ty, 22, '⏭', false, 'next');

    this._drawMetroTile(ctx, 226, ty - 18, 92, 36, data.dbfb ? '#ff2e93' : '#18181b', 'DBFB', null, data.dbfb, 0, 'dbfb');
    this._drawMetroTile(ctx, 326, ty - 18, 92, 36, data.dsee ? '#ff7700' : '#18181b', 'DSEE', null, data.dsee, 0, 'dsee');
    this._drawMetroTile(ctx, 426, ty - 18, 108, 36, this._curSoundfield !== 'off' ? '#ff2e93' : '#18181b', 'SPACE', null, this._curSoundfield !== 'off', 0, 'cycleSpace');
    this._drawMetroTile(ctx, 542, ty - 18, 102, 36, '#18181b', 'WARM', null, false, 0, 'eqPreset', 'warm');

    // Bottom Neon Pink Volume Hairline
    const vx = 678, vw = refW - 722;
    this._addHit(vx, ty - 16, vw, 32, 'volH', 0, vx, vx + vw);
    ctx.fillStyle = '#27272a'; ctx.fillRect(vx, ty - 2, vw, 4);
    ctx.fillStyle = '#ff2e93'; ctx.fillRect(vx, ty - 2, vw * this.volume, 4);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(vx + vw * this.volume - 4, ty - 10, 8, 20);
    ctx.font = '700 10px "Segoe UI", sans-serif'; ctx.fillStyle = '#ff2e93'; ctx.textAlign = 'left';
    ctx.fillText(`ZUNE GAIN ${Math.round(this.volume * 100)}%`, vx, ty - 14);

    ctx.restore();
  }

  /* ========================================================================
     7. XBOX METRO LIGHT SYNTH (JEFF MINTER NEON TRIBUTE)
     ======================================================================== */
  _drawWin8XboxNeon(ctx, w, h, data, trackTitle) {
    ctx.fillStyle = '#040905'; ctx.fillRect(0, 0, w, h);
    if (ambientBackdrop.enabled) {
      ctx.save();
      ctx.globalAlpha = 0.58;
      ambientBackdrop.render(ctx, w, h, Math.min(1, (data.rmsLin || 0) * 4), this._dt);
      ctx.restore();
    }

    const refW = 1040, refH = 540;
    const sc = Math.min(w / refW, h / refH);
    const ox = Math.round((w - refW * sc) * 0.5);
    const oy = Math.round((h - refH * sc) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = sc;

    ctx.save(); ctx.translate(ox, oy); ctx.scale(sc, sc);

    // Subtle Xbox 360 Neon Green Ambient Halo
    const xg = this._rgrad(ctx, 'xbBg', refW * 0.5, refH * 0.45, 20, refW * 0.5, refH * 0.45, 420, [
      0, 'rgba(155, 240, 11, 0.14)', 0.55, 'rgba(0, 188, 242, 0.06)', 1, 'rgba(0,0,0,0)',
    ]);
    ctx.fillStyle = xg; ctx.fillRect(0, 0, refW, refH);

    // Telescoping Polygons & Symmetrical Wave Blades (Llamasoft Neon style!)
    const cx = refW * 0.5, cy = refH * 0.45;
    const sides = this.xboxSym;
    const tL = data.timeL;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // Radial Llamasoft Neon perspective Z-beams
    const beamRad = 270 * (1 + data.bass * 0.42);
    const beamRot = this._time * 0.32 + data.mid * 0.45;
    for (let s = 0; s < sides * 2; s++) {
      const a = (s / (sides * 2)) * Math.PI * 2 + beamRot;
      const wv = tL ? tL[((s * 17) & 255)] : 0;
      const rEnd = beamRad + Math.abs(wv) * 65;
      ctx.strokeStyle = s % 2 === 0 ? 'rgba(155, 240, 11, 0.24)' : 'rgba(0, 188, 242, 0.20)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 18, cy + Math.sin(a) * 18);
      ctx.lineTo(cx + Math.cos(a) * rEnd, cy + Math.sin(a) * rEnd);
      ctx.stroke();
    }
    const spec = data.specSmooth;
    const fArr = data.freqMain;
    for (let ring = 0; ring < 7; ring++) {
      const zFrac = (ring / 7 + (this._time * 0.25)) % 1;
      const rad = 28 + zFrac * 240 * (1 + data.bass * 0.42);
      const rot = this._time * (ring % 2 === 0 ? 0.65 : -0.45) + ring * 0.35 + data.mid * 0.9;
      ctx.strokeStyle = ring % 3 === 0 ? '#9bf00b' : ring % 3 === 1 ? '#00bcf2' : '#d80073';
      ctx.globalAlpha = Math.max(0.08, (1 - zFrac) * 0.88);
      ctx.lineWidth = 2.6 - zFrac * 1.4;
      ctx.beginPath();
      for (let s = 0; s <= sides * 3; s++) {
        const u = s / (sides * 3);
        const a = u * Math.PI * 2 + rot;
        const wv = tL ? tL[((u * 256) | 0) & 255] : 0;
        const bin = ((Math.pow((s % (sides * 3)) / (sides * 3), 1.6) * 220) | 0);
        const fMag = spec ? (spec[bin] || 0) : ((fArr[bin] || 0) / 255);
        const rMod = rad + wv * 58 * (0.45 + data.high + data.bass) + fMag * 28;
        const px = cx + Math.cos(a) * rMod;
        const py = cy + Math.sin(a) * rMod;
        if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.stroke();
    }
    ctx.restore();

    // Top Xbox Metro Header
    ctx.font = '700 12px "Segoe UI", sans-serif'; ctx.fillStyle = '#9bf00b'; ctx.textAlign = 'left';
    ctx.fillText(`XBOX LIGHTSYNTH // ${sides}-FOLD SYMMETRY`, 30, 32);
    ctx.fillStyle = '#00bcf2'; ctx.textAlign = 'right';
    ctx.fillText(`${(trackTitle || 'READY').slice(0, 32).toUpperCase()} · ${data.lufs.toFixed(1)} LUFS`, refW - 30, 32);

    // Bottom Xbox Metro Controller Action Bar ([A] PLAY  [X] DBFB  [B] SPACE  [Y] SYMMETRY)
    const bx = 30, by = refH - 64;
    const drawXbPill = (x, keyChar, kCol, lbl, lit, act) => {
      this._addHit(x, by, 148, 38, act);
      ctx.fillStyle = lit ? 'rgba(155, 240, 11, 0.22)' : 'rgba(20, 26, 20, 0.85)';
      ctx.fillRect(x, by, 148, 38);
      ctx.strokeStyle = lit ? '#9bf00b' : 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1.5; ctx.strokeRect(x, by, 148, 38);
      ctx.fillStyle = kCol; ctx.beginPath(); ctx.arc(x + 22, by + 19, 10, 0, Math.PI * 2); ctx.fill();
      ctx.font = '800 11px "Segoe UI", sans-serif'; ctx.fillStyle = '#000000'; ctx.textAlign = 'center';
      ctx.fillText(keyChar, x + 22, by + 23);
      ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left';
      ctx.fillText(lbl, x + 42, by + 23);
    };
    drawXbPill(bx, 'A', '#60a917', this._curPlaying ? 'PAUSE' : 'PLAY', this._curPlaying, 'playPause');
    drawXbPill(bx + 158, 'X', '#00bcf2', 'DBFB BASS', data.dbfb, 'dbfb');
    drawXbPill(bx + 316, 'B', '#e51400', 'SPACE DSP', this._curSoundfield !== 'off', 'cycleSpace');
    drawXbPill(bx + 474, 'Y', '#f0a30a', 'SYMMETRY', true, 'cycleXboxSym');
    this._drawMetroTile(ctx, bx + 634, by, 112, 38, '#107c10', 'NEXT TRK', null, false, 0, 'next');
    this._drawMetroTile(ctx, bx + 754, by, 112, 38, '#1d1d22', 'CLEAR EQ', null, false, 0, 'eqPreset', 'sonyClear');
    this._drawMetroTile(ctx, bx + 874, by, 106, 38, '#1d1d22', 'PINK CAL', null, false, 0, 'pink');

    ctx.restore();
  }

  /* ========================================================================
     8. WINDOWS 8 MODERN MUSIC & CHARMS BAR — Flat Parametric Sliders & Charms
     ======================================================================== */
  _drawWin8GrooveEq(ctx, w, h, data, trackTitle) {
    const th = METRO_THEMES[this.metroThemeIdx];
    ctx.fillStyle = '#121215'; ctx.fillRect(0, 0, w, h);
    if (ambientBackdrop.enabled) {
      ctx.save();
      ctx.globalAlpha = 0.58;
      ambientBackdrop.render(ctx, w, h, Math.min(1, (data.rmsLin || 0) * 4), this._dt);
      ctx.restore();
    }

    const refW = 1040, refH = 540;
    const sc = Math.min((w - 24) / refW, (h - 20) / refH, 1.48);
    const ox = Math.round((w - refW * sc) * 0.5);
    const oy = Math.round((h - refH * sc) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = sc;

    ctx.save(); ctx.translate(ox, oy); ctx.scale(sc, sc);

    // Panoramic Modern Title + LUFS Metrics
    ctx.font = '300 32px "Segoe UI Light", system-ui, sans-serif';
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left';
    ctx.fillText('xbox music', 36, 52);
    ctx.font = '400 13px "Segoe UI", sans-serif'; ctx.fillStyle = th.accent;
    ctx.fillText(`NOW STREAMING // ${(trackTitle || 'MODERN BUS').slice(0, 36).toUpperCase()}`, 242, 48);

    // Main Work Surface (Left: Spectrum + 5 Flat Rectangular Parametric EQ Sliders; Right: Charms Strip)
    const sx = 36, sy = 76, sw = refW - 180, sh = refH - 112;
    ctx.fillStyle = '#1a1a20'; ctx.fillRect(sx, sy, sw, sh);

    // Backdrop Continuous Neon FFT Trace
    const spec = data.specSmooth;
    const nBins = spec ? spec.length : data.freqMain.length;
    ctx.strokeStyle = th.accent; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 96; i++) {
      const u = i / 96;
      const bin = Math.min(nBins - 1, Math.max(1, (Math.pow(u, 1.78) * nBins * 0.54) | 0));
      const rawSig = spec ? spec[bin] : data.freqMain[bin] / 255;
      const amp = Math.pow(Math.min(1, rawSig * (1.2 + u * 2.1)), 0.78);
      const px = sx + 16 + u * (sw - 32);
      const py = sy + sh - 26 - amp * (sh - 60);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // 5 Flat Crisp Windows 8 Metro EQ Sliders + Band Frequencies
    const eqTop = sy + 44, eqH = sh - 108;
    for (let b = 0; b < 5; b++) {
      const bx = sx + 78 + b * ((sw - 156) / 4);
      this._sliderBoxes[b].x = bx - 24; this._sliderBoxes[b].y = eqTop;
      this._sliderBoxes[b].w = 48; this._sliderBoxes[b].h = eqH;
      this._addHit(bx - 24, eqTop, 48, eqH, 'eqBarV', b, 0, 0, eqTop, eqTop + eqH, b);

      ctx.fillStyle = '#292930'; ctx.fillRect(bx - 3, eqTop, 6, eqH);
      const gVal = this._curEqGains[b] || 0;
      const ky = eqTop + ((12 - gVal) / 24) * eqH;
      const midY = eqTop + eqH * 0.5;
      ctx.fillStyle = th.accent;
      ctx.fillRect(bx - 3, Math.min(midY, ky), 6, Math.abs(ky - midY));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(bx - 16, ky - 7, 32, 14);
      ctx.fillStyle = th.accent;
      ctx.fillRect(bx - 12, ky - 1.5, 24, 3);

      ctx.font = '700 10.5px "Segoe UI", sans-serif'; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
      ctx.fillText(`${gVal > 0 ? '+' : ''}${gVal.toFixed(1)} dB`, bx, eqTop - 12);
      const hz = this._curEqFreqs[b] || WIN_EQ_FREQS[b];
      ctx.fillStyle = '#a1a1aa';
      ctx.fillText(hz >= 1000 ? `${(hz / 1000).toFixed(1)} kHz` : `${hz} Hz`, bx, eqTop + eqH + 22);
    }

    // Right-Edge Windows 8 Charms Bar Vertical Strip
    const cx = refW - 128, cw = 114;
    ctx.fillStyle = '#09090b'; ctx.fillRect(cx, 0, cw, refH);
    ctx.strokeStyle = th.accent; ctx.lineWidth = 2; ctx.strokeRect(cx, 0, cw, refH);
    ctx.font = '300 16px "Segoe UI Light", sans-serif'; ctx.fillStyle = th.accent; ctx.textAlign = 'center';
    ctx.fillText('charms', cx + cw * 0.5, 36);

    const charms = [
      [this._curPlaying ? 'Pause' : 'Play', 'playPause', 0, this._curPlaying, th.accent],
      ['DBFB', 'dbfb', 0, data.dbfb, th.tileC],
      ['DSEE', 'dsee', 0, data.dsee, th.tileB],
      ['Space', 'cycleSpace', 0, this._curSoundfield !== 'off', th.tileF],
      ['Clear EQ', 'eqPreset', 'sonyClear', false, '#27272f'],
      ['Warm EQ', 'eqPreset', 'warm', false, '#27272f'],
      ['Color', 'cycleMetroTheme', 0, false, th.tileD],
      ['Pink Ref', 'pink', 0, false, '#27272f'],
    ];
    for (let i = 0; i < charms.length; i++) {
      const [lbl, act, par, lit, col] = charms[i];
      this._drawMetroTile(ctx, cx + 10, 56 + i * 58, cw - 20, 48, col, lbl, null, lit, 0, act, par);
    }

    ctx.restore();
  }
}
