// Sonora — Sonic Architecture & Studio Instruments Suite
// 6 Deeply Detailed, Studio-Useful & Creative 2D Visualizers:
//   1. arch-radial-waterfall : 360° Polar Spectrogram & Harmonic Pitch Spiral
//   2. arch-binaural-stage   : 3D Binaural Soundstage & Haas Panorameter
//   3. arch-harmonic-orbiter : Polyphonic Lissajous & Overtone Orrery
//   4. arch-vocal-formant    : Isometric Acoustic Mountain Ridge Terrain
//   5. arch-modular-patchbay : Eurorack Modular Synth & Dual-Trace XY Oscilloscope
//   6. arch-tape-reel        : Studer A800 2-Inch Reel-to-Reel Mastering Deck
// Zero ctx.shadowBlur; zero per-frame typed-array or gradient allocations; strict monotonic silence decay.

import { ambientBackdrop } from './ambient-backdrop.js';
import { getSurfacePattern } from './brand-emblems.js';

const ARCH_FONT_MONO = '"JetBrains Mono", "SF Mono", "Cascadia Mono", Consolas, monospace';
const ARCH_FONT_UI = '"Inter", "SF Pro Display", system-ui, sans-serif';
const ARCH_NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const ARCH_RADIAL_PALS = [
  { name: 'OCEANIC SONAR', bg0: '#040a14', bg1: '#010308', c0: '#0ea5e9', c1: '#22d3ee', hi: '#f0f9ff' },
  { name: 'AMBER RADAR',   bg0: '#100904', bg1: '#040201', c0: '#d97706', c1: '#fbbf24', hi: '#fffbeb' },
  { name: 'ULTRAVIOLET',   bg0: '#0b0516', bg1: '#030107', c0: '#8b5cf6', c1: '#e879f9', hi: '#fdf4ff' },
];

const ARCH_STAGE_PALS = [
  { name: 'DOLBY ATMOS',   bg0: '#050b16', bg1: '#020409', sub: '#f97316', mid: '#38bdf8', high: '#a855f7' },
  { name: 'ABBEY ROAD',    bg0: '#0c0905', bg1: '#030201', sub: '#ef4444', mid: '#fbbf24', high: '#34d399' },
  { name: 'BINAURAL MINT', bg0: '#040e0c', bg1: '#010403', sub: '#22d3ee', mid: '#34d399', high: '#f472b6' },
];

const ARCH_ORRERY_PALS = [
  { name: 'KEPLER GOLD',   bg0: '#080604', bg1: '#020203', core: '#fef08a', ring: '#f59e0b', trail: '#38bdf8' },
  { name: 'PULSAR CYAN',   bg0: '#040812', bg1: '#010205', core: '#e0f2fe', ring: '#22d3ee', trail: '#a855f7' },
  { name: 'NEBULA ROSE',   bg0: '#11040c', bg1: '#040104', core: '#ffe4e6', ring: '#fb7185', trail: '#fbbf24' },
];

const ARCH_TERRAIN_PALS = [
  { name: 'WIREFRAME ICE', bg0: '#040914', bg1: '#010308', line: '#38bdf8', peak: '#f0f9ff', fill: 'rgba(14, 165, 233, 0.16)' },
  { name: 'THERMAL RIDGE', bg0: '#100508', bg1: '#040102', line: '#fb923c', peak: '#fef08a', fill: 'rgba(249, 115, 22, 0.16)' },
  { name: 'MATRIX PHOS',   bg0: '#030d07', bg1: '#010402', line: '#4ade80', peak: '#ecfdf5', fill: 'rgba(74, 222, 128, 0.15)' },
];

const ARCH_MODULAR_PALS = [
  { name: 'BRUSHED SILVER', panel: '#cbd5e1', dark: '#1e293b', scope: '#4ade80', cable1: '#ef4444', cable2: '#38bdf8', cable3: '#f59e0b' },
  { name: 'STEALTH BLACK',  panel: '#181c24', dark: '#090b10', scope: '#22d3ee', cable1: '#f43f5e', cable2: '#a855f7', cable3: '#fbbf24' },
  { name: 'BUCHLA GOLD',    panel: '#262018', dark: '#0c0a07', scope: '#fbbf24', cable1: '#fb923c', cable2: '#34d399', cable3: '#38bdf8' },
];

const ARCH_TAPE_PALS = [
  { name: 'STUDER A800',  deck: '#1c2028', metal: '#94a3b8', tape: '#291d14', vu: '#fbbf24', led: '#ef4444' },
  { name: 'AMPEX ATR102', deck: '#141923', metal: '#cbd5e1', tape: '#1e1612', vu: '#38bdf8', led: '#22c55e' },
  { name: 'NAGRA IV-S',   deck: '#211c17', metal: '#d6d3d1', tape: '#261a10', vu: '#4ade80', led: '#f97316' },
];

export class SonicArchitectSuiteEngine {
  constructor() {
    this.isLight = false;
    this.accentColor = null;
    this.onAction = null;

    this._dt = 1 / 60;
    this._time = 0;
    this._grads = new Map();
    this._gradDims = '';

    this.radialPal = 0;
    this.stagePal = 0;
    this.orreryPal = 0;
    this.terrainPal = 0;
    this.modularPal = 0;
    this.tapePal = 0;

    this._ptrX = -1;
    this._ptrY = -1;
    this._ptrInside = false;

    this.hits = Array.from({ length: 16 }, () => ({
      x: 0, y: 0, w: 0, h: 0, action: '', param: 0,
    }));
    this.hitCount = 0;
    this.hoverIdx = -1;

    // Zero-alloc audio & instrument state
    this._spec64 = new Float32Array(64);
    this._peak64 = new Float32Array(64);
    this._wave96 = new Float32Array(96);
    this._waveR96 = new Float32Array(96);
    this._energy = 0;
    this._bass = 0;
    this._mid = 0;
    this._high = 0;
    this._balance = 0;
    this._corr = 1;
    this._reelAngle = 0;

    // 20-row x 48-band rolling waterfall terrain history (flat Float32Array, zero GC!)
    this._terRows = 20;
    this._terCols = 48;
    this._terBuf = new Float32Array(20 * 48);
    this._terHead = 0;
    this._terAccum = 0;

    // 16-ring polar waterfall history
    this._radRows = 16;
    this._radCols = 48;
    this._radBuf = new Float32Array(16 * 48);
    this._radHead = 0;
  }

  reset() {
    this._spec64.fill(0);
    this._peak64.fill(0);
    this._wave96.fill(0);
    this._waveR96.fill(0);
    this._terBuf.fill(0);
    this._radBuf.fill(0);
    this._energy = 0;
    this._bass = 0;
    this._mid = 0;
    this._high = 0;
    this._balance = 0;
    this._corr = 1;
    this.hitCount = 0;
    this.hoverIdx = -1;
  }

  releaseCaches() {
    this._grads.clear();
    this._gradDims = '';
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

  _addHit(x, y, w, h, action, param) {
    if (this.hitCount >= this.hits.length) return;
    const slot = this.hits[this.hitCount++];
    slot.x = x; slot.y = y; slot.w = w; slot.h = h;
    slot.action = action; slot.param = param;
  }

  handlePointerMove(px, py) {
    this._ptrX = px;
    this._ptrY = py;
    this._ptrInside = px >= 0 && py >= 0;
    this.hoverIdx = -1;
    for (let i = 0; i < this.hitCount; i++) {
      const h = this.hits[i];
      if (px >= h.x && px <= h.x + h.w && py >= h.y && py <= h.y + h.h) {
        this.hoverIdx = i;
        return true;
      }
    }
    return false;
  }

  handlePointerDown(px, py) {
    for (let i = 0; i < this.hitCount; i++) {
      const h = this.hits[i];
      if (px >= h.x && px <= h.x + h.w && py >= h.y && py <= h.y + h.h) {
        switch (h.action) {
          case 'radialPal':
            this.radialPal = h.param % ARCH_RADIAL_PALS.length;
            this.onAction?.('toast', `Polar Sonar: ${ARCH_RADIAL_PALS[this.radialPal].name}`);
            return true;
          case 'stagePal':
            this.stagePal = h.param % ARCH_STAGE_PALS.length;
            this.onAction?.('toast', `Soundstage: ${ARCH_STAGE_PALS[this.stagePal].name}`);
            return true;
          case 'orreryPal':
            this.orreryPal = h.param % ARCH_ORRERY_PALS.length;
            this.onAction?.('toast', `Orrery Palette: ${ARCH_ORRERY_PALS[this.orreryPal].name}`);
            return true;
          case 'terrainPal':
            this.terrainPal = h.param % ARCH_TERRAIN_PALS.length;
            this.onAction?.('toast', `Ridge Terrain: ${ARCH_TERRAIN_PALS[this.terrainPal].name}`);
            return true;
          case 'modularPal':
            this.modularPal = h.param % ARCH_MODULAR_PALS.length;
            this.onAction?.('toast', `Eurorack Finish: ${ARCH_MODULAR_PALS[this.modularPal].name}`);
            return true;
          case 'tapePal':
            this.tapePal = h.param % ARCH_TAPE_PALS.length;
            this.onAction?.('toast', `Tape Machine: ${ARCH_TAPE_PALS[this.tapePal].name}`);
            return true;
        }
      }
    }
    return false;
  }

  _updateAudio(data) {
    const silent = !data || (data.rmsLin || 0) <= 0.00012;
    const dec = Math.exp(-this._dt * 28);

    if (silent) {
      this._energy *= dec;
      this._bass *= dec;
      this._mid *= dec;
      this._high *= dec;
      this._balance *= dec;
      if (this._energy < 0.0015) this._energy = 0;
      if (this._bass < 0.0015) this._bass = 0;
      if (this._mid < 0.0015) this._mid = 0;
      if (this._high < 0.0015) this._high = 0;
      if (Math.abs(this._balance) < 0.0015) this._balance = 0;

      for (let i = 0; i < 64; i++) {
        let v = this._spec64[i] * dec;
        if (v < 0.0015) v = 0;
        this._spec64[i] = v;
        let pk = Math.max(v, this._peak64[i] * dec);
        if (pk < 0.0015) pk = 0;
        this._peak64[i] = pk;
      }
      for (let i = 0; i < 96; i++) {
        let wl = this._wave96[i] * dec;
        let wr = this._waveR96[i] * dec;
        this._wave96[i] = Math.abs(wl) < 0.0015 ? 0 : wl;
        this._waveR96[i] = Math.abs(wr) < 0.0015 ? 0 : wr;
      }
      for (let i = 0; i < this._terBuf.length; i++) {
        let tv = this._terBuf[i] * dec;
        this._terBuf[i] = tv < 0.0015 ? 0 : tv;
      }
      for (let i = 0; i < this._radBuf.length; i++) {
        let rv = this._radBuf[i] * dec;
        this._radBuf[i] = rv < 0.0015 ? 0 : rv;
      }
      return;
    }

    const att = 1 - Math.exp(-this._dt * 34);
    const rel = 1 - Math.exp(-this._dt * 20);
    const eTgt = Math.min(1, (data.rmsLin || 0) * 3.8);
    this._energy += (eTgt - this._energy) * (eTgt > this._energy ? att : rel);
    this._bass += ((data.bass || 0) - this._bass) * att;
    this._mid += ((data.mid || 0) - this._mid) * att;
    this._high += ((data.high || 0) - this._high) * att;
    this._balance += ((data.lrBalance || 0) - this._balance) * (1 - Math.exp(-this._dt * 10));
    this._corr += ((data.corr ?? 1) - this._corr) * (1 - Math.exp(-this._dt * 10));

    const sFloat = data.specSmooth;
    const fBytes = data.freqMain;
    const nBins = sFloat ? sFloat.length : (fBytes ? fBytes.length : 1024);
    const binHz = ((data.sampleRate || 48000) * 0.5) / Math.max(1, nBins);
    const minLog = Math.log10(26);
    const spanLog = Math.log10(17500) - minLog;
    const inv255 = 1 / 255;
    const pkFall = 0.85 * this._dt;

    for (let i = 0; i < 64; i++) {
      const f0 = Math.pow(10, minLog + (i / 64) * spanLog);
      const f1 = Math.pow(10, minLog + ((i + 1) / 64) * spanLog);
      const b0 = Math.min(nBins - 1, Math.max(1, (f0 / binHz) | 0));
      const b1 = Math.min(nBins - 1, Math.max(b0, (f1 / binHz) | 0));
      let pk = 0, sum = 0, cnt = 0;
      for (let b = b0; b <= b1; b++) {
        const val = sFloat ? sFloat[b] : (fBytes ? fBytes[b] * inv255 : 0);
        if (val > pk) pk = val;
        sum += val;
        cnt++;
      }
      const tgt = cnt ? Math.min(1, Math.pow(pk * 0.62 + (sum / cnt) * 0.38, 0.82) * (1.05 + (i / 64) * 0.38)) : 0;
      const prev = this._spec64[i];
      const next = prev + (tgt - prev) * (tgt > prev ? att : rel);
      this._spec64[i] = next < 0.0015 ? 0 : next;
      this._peak64[i] = Math.max(this._spec64[i], this._peak64[i] - pkFall);
    }

    const tL = data.timeL;
    const tR = data.timeR || tL;
    if (tL && tL.length) {
      const step = Math.max(1, (tL.length / 96) | 0);
      for (let i = 0; i < 96; i++) {
        const idx = (i * step) % tL.length;
        this._wave96[i] += ((tL[idx] || 0) - this._wave96[i]) * att;
        this._waveR96[i] += ((tR[idx] || 0) - this._waveR96[i]) * att;
      }
    }

    // Push rolling history row every frame (>= 12ms)
    this._terAccum += this._dt;
    if (this._terAccum >= 0.012) {
      this._terAccum = 0;
      this._terHead = (this._terHead + 1) % this._terRows;
      const tOff = this._terHead * this._terCols;
      for (let c = 0; c < this._terCols; c++) {
        this._terBuf[tOff + c] = this._spec64[((c / this._terCols) * 63) | 0];
      }
      this._radHead = (this._radHead + 1) % this._radRows;
      const rOff = this._radHead * this._radCols;
      for (let c = 0; c < this._radCols; c++) {
        this._radBuf[rOff + c] = this._spec64[((c / this._radCols) * 63) | 0];
      }
    }
  }

  _drawBottomPills(ctx, w, h, list, activeIdx, action, accentHex) {
    const pillW = 152;
    const pillH = 24;
    const gap = 8;
    const totalW = list.length * pillW + (list.length - 1) * gap;
    const startX = w * 0.5 - totalW * 0.5;
    const py = h - 40;
    ctx.font = `700 9.5px ${ARCH_FONT_UI}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < list.length; i++) {
      const px = startX + i * (pillW + gap);
      const lit = i === activeIdx;
      this._addHit(px, py, pillW, pillH, action, i);
      ctx.fillStyle = 'rgba(8, 12, 22, 0.82)';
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
      ctx.strokeStyle = lit ? accentHex : 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = lit ? 1.5 : 1;
      ctx.stroke();
      ctx.fillStyle = lit ? '#ffffff' : 'rgba(226, 232, 240, 0.86)';
      ctx.fillText(list[i].name, px + pillW * 0.5, py + pillH * 0.5 + 0.5);
    }
    ctx.textBaseline = 'alphabetic';
  }

  _drawCornerCaption(ctx, title, sub, accentHex) {
    ctx.font = `700 10px ${ARCH_FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = accentHex;
    ctx.fillText(title, 24, 30);
    ctx.font = `600 9.5px ${ARCH_FONT_MONO}`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.70)';
    ctx.fillText(sub, 24, 46);
  }

  render(ctx, w, h, mode, data, trackTitle, dt) {
    this._dt = Math.min(0.05, Math.max(0.001, dt || (1 / 60)));
    this._time += this._dt;
    this.hitCount = 0;

    const dims = `${w | 0}x${h | 0}:${mode}:${this.radialPal}:${this.stagePal}:${this.orreryPal}:${this.terrainPal}:${this.modularPal}:${this.tapePal}:${this.accentColor?.hex || ''}`;
    if (this._gradDims !== dims) {
      this._gradDims = dims;
      this._grads.clear();
    }

    this._updateAudio(data);

    switch (mode) {
      case 'arch-radial-waterfall': this._drawRadialWaterfall(ctx, w, h, data); break;
      case 'arch-binaural-stage':   this._drawBinauralStage(ctx, w, h, data); break;
      case 'arch-harmonic-orbiter': this._drawHarmonicOrbiter(ctx, w, h, data); break;
      case 'arch-vocal-formant':    this._drawVocalTerrain(ctx, w, h, data); break;
      case 'arch-modular-patchbay': this._drawModularPatchbay(ctx, w, h, data); break;
      case 'arch-tape-reel':        this._drawTapeReel(ctx, w, h, data, trackTitle); break;
      default:                      this._drawRadialWaterfall(ctx, w, h, data); break;
    }
  }

  /* ========================================================================
     1. 360° POLAR SPECTROGRAM WATERFALL & CHROMATIC NOTE RING
     ======================================================================== */
  _drawRadialWaterfall(ctx, w, h, data) {
    const pal = ARCH_RADIAL_PALS[this.radialPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.c1;

    ctx.fillStyle = this._rgrad(ctx, 'rw_bg', w * 0.5, h * 0.47, 20, w * 0.5, h * 0.47, Math.max(w, h) * 0.72, [
      0, pal.bg0, 1, pal.bg1,
    ]);
    ctx.fillRect(0, 0, w, h);
    if (ambientBackdrop.enabled) {
      ctx.save();
      ctx.globalAlpha = 0.48;
      ambientBackdrop.render(ctx, w, h, this._energy, this._dt);
      ctx.restore();
    }

    const cx = w * 0.5, cy = h * 0.47;
    const maxR = Math.min(w, h) * 0.38;
    const minR = maxR * 0.22;

    // Chromatic Pitch Labels Around Outer Rim
    ctx.font = `700 9.5px ${ARCH_FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let n = 0; n < 12; n++) {
      const ang = (n / 12) * Math.PI * 2 - Math.PI * 0.5;
      const lx = cx + Math.cos(ang) * (maxR + 18);
      const ly = cy + Math.sin(ang) * (maxR + 18);
      ctx.fillStyle = 'rgba(203, 213, 225, 0.55)';
      ctx.fillText(ARCH_NOTE_NAMES[n], lx, ly);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * minR, cy + Math.sin(ang) * minR);
      ctx.lineTo(cx + Math.cos(ang) * maxR, cy + Math.sin(ang) * maxR);
      ctx.stroke();
    }
    ctx.textBaseline = 'alphabetic';

    // 16 Concentric Polar Waterfall History Rings
    for (let r = 0; r < this._radRows; r++) {
      const age = r / (this._radRows - 1);
      const rowIdx = (this._radHead - r + this._radRows) % this._radRows;
      const rowOff = rowIdx * this._radCols;
      const baseR = minR + age * (maxR - minR);

      ctx.strokeStyle = r === 0 ? pal.hi : (r < 5 ? ac : pal.c0);
      ctx.globalAlpha = (1 - age * 0.72) * 0.85;
      ctx.lineWidth = r === 0 ? 2.4 : 1.35;
      ctx.beginPath();
      for (let c = 0; c <= this._radCols; c++) {
        const colIdx = c % this._radCols;
        const amp = this._radBuf[rowOff + colIdx];
        const ang = (colIdx / this._radCols) * Math.PI * 2 - Math.PI * 0.5;
        const rad = baseR + amp * (maxR * 0.22) * (1 - age * 0.3);
        const px = cx + Math.cos(ang) * rad;
        const py = cy + Math.sin(ang) * rad;
        if (c === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Live 64-Band Inner Core Starburst
    ctx.strokeStyle = pal.hi;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i <= 64; i++) {
      const idx = i % 64;
      const ang = (idx / 64) * Math.PI * 2 - Math.PI * 0.5;
      const rad = minR * 0.52 + this._spec64[idx] * minR * 0.85;
      const px = cx + Math.cos(ang) * rad;
      const py = cy + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();

    this._drawCornerCaption(ctx, '360° POLAR SPECTROGRAM WATERFALL', 'CHROMATIC OCTAVE WHEEL  ·  16-RING RADIAL HISTORY', ac);
    this._drawBottomPills(ctx, w, h, ARCH_RADIAL_PALS, this.radialPal, 'radialPal', ac);
  }

  /* ========================================================================
     2. 3D BINAURAL SOUNDSTAGE & HAAS PANORAMETER
     ======================================================================== */
  _drawBinauralStage(ctx, w, h, data) {
    const pal = ARCH_STAGE_PALS[this.stagePal];
    const ac = this.accentColor ? this.accentColor.hex : pal.mid;

    ctx.fillStyle = this._rgrad(ctx, 'bs_bg', w * 0.5, h * 0.62, 24, w * 0.5, h * 0.55, Math.max(w, h) * 0.78, [
      0, pal.bg0, 1, pal.bg1,
    ]);
    ctx.fillRect(0, 0, w, h);

    const slate = getSurfacePattern(ctx, 'optical-slate');
    if (slate) {
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = slate;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    const cx = w * 0.5;
    const cy = h * 0.69;
    const R = Math.min(w * 0.41, h * 0.52);

    // Subtle acoustic soundstage floor fill with soft radial depth lighting
    const domeG = ctx.createRadialGradient(cx, cy, R * 0.05, cx, cy, R * 1.04);
    domeG.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
    domeG.addColorStop(0.65, 'rgba(15, 23, 42, 0.24)');
    domeG.addColorStop(1, 'rgba(2, 6, 14, 0.65)');
    ctx.fillStyle = domeG;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, R, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fill();

    // Precision Soundstage Protractor: 5 range rings + fine 5° outer bezel ticks + 30° azimuth spokes
    for (let ring = 1; ring <= 5; ring++) {
      const rr = (R * ring) / 5;
      ctx.strokeStyle = ring === 5 ? 'rgba(148, 163, 184, 0.36)' : 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = ring === 5 ? 1.4 : 0.9;
      ctx.beginPath();
      ctx.arc(cx, cy, rr, Math.PI, Math.PI * 2);
      ctx.stroke();
    }

    // Outer calibrated degree tick marks (-90° .. +90°)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
    for (let deg = -90; deg <= 90; deg += 5) {
      const ang = -Math.PI * 0.5 + (deg * Math.PI) / 180;
      const major = deg % 30 === 0;
      const midT = deg % 15 === 0;
      const r0 = R;
      const r1 = R + (major ? 10 : midT ? 6 : 3);
      ctx.lineWidth = major ? 1.4 : 0.8;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
      ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.stroke();
      if (major) {
        ctx.font = `600 9px ${ARCH_FONT_MONO}`;
        ctx.fillStyle = deg === 0 ? '#e2e8f0' : 'rgba(148, 163, 184, 0.72)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const lbl = deg === 0 ? '0° C' : `${deg > 0 ? '+' : ''}${deg}°`;
        ctx.fillText(lbl, cx + Math.cos(ang) * (R + 22), cy + Math.sin(ang) * (R + 22));
      }
    }
    ctx.textBaseline = 'alphabetic';

    for (let deg = -60; deg <= 60; deg += 30) {
      const ang = -Math.PI * 0.5 + (deg * Math.PI) / 180;
      ctx.strokeStyle = deg === 0 ? 'rgba(226, 232, 240, 0.24)' : 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = deg === 0 ? 1.1 : 0.85;
      ctx.setLineDash(deg === 0 ? [4, 4] : []);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Studio Reference Monitors at ±30° ITU-R BS.775 stereo triangle + acoustic wavefront ripples
    for (const side of [-1, 1]) {
      const sAng = -Math.PI * 0.5 + side * (Math.PI / 6);
      const sx = cx + Math.cos(sAng) * (R * 0.94);
      const sy = cy + Math.sin(sAng) * (R * 0.94);
      const drive = side < 0 ? Math.max(0.05, this._spec64[8] + this._spec64[18] * 0.5) : Math.max(0.05, this._spec64[10] + this._spec64[22] * 0.5);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(sAng + Math.PI * 0.5);
      // Monitor cabinet enclosure
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.48)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(-14, -10, 28, 16, 3);
      ctx.fill();
      ctx.stroke();
      // Woofer cone highlight
      ctx.fillStyle = ac;
      ctx.globalAlpha = 0.35 + Math.min(0.65, drive * 0.8);
      ctx.fillRect(-10, 4, 20, 2.5);
      ctx.globalAlpha = 1;
      // Radiating acoustic wavefront arcs toward listener
      for (let wv = 1; wv <= 3; wv++) {
        const phase = ((this._time * 1.4 + wv * 0.33) % 1);
        ctx.strokeStyle = ac;
        ctx.globalAlpha = (1 - phase) * (0.14 + drive * 0.35);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(0, 6, 10 + phase * 48, 0.18 * Math.PI, 0.82 * Math.PI);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 64-Band Spatial Phantom-Image Density Cloud + Harmonic Vector Rays
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, R - 2, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    const spread = (1 - this._corr * 0.45) * 0.92;
    let avgAng = -Math.PI * 0.5;
    let avgDist = R * 0.45;
    let weightSum = 0.001;

    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 64; i++) {
      const v = this._spec64[i];
      if (v < 0.015) continue;
      const pan = this._balance * 0.62 + Math.sin(i * 1.37 + this._time * 1.85) * spread * 0.48;
      const ang = -Math.PI * 0.5 + Math.max(-0.94, Math.min(0.94, pan)) * (Math.PI * 0.47);
      const dist = R * (0.20 + (i / 63) * 0.72);
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist;
      avgAng += ang * v;
      avgDist += dist * v;
      weightSum += v;

      const col = i < 16 ? pal.sub : (i < 42 ? ac : pal.high);
      const rad = 8 + v * 28;
      const ng = ctx.createRadialGradient(px, py, 0.5, px, py, rad);
      ng.addColorStop(0, col);
      ng.addColorStop(0.4, col);
      ng.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.16 + v * 0.42;
      ctx.fillStyle = ng;
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();

      // Pinpoint spectral core + faint bearing line to listener
      ctx.globalAlpha = 0.10 + v * 0.22;
      ctx.strokeStyle = col;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(px, py);
      ctx.stroke();

      ctx.globalAlpha = 0.55 + v * 0.45;
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(px, py, 1.5 + v * 3.0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Active Stereo Centroid Bearing Needle
    const cAng = avgAng / weightSum;
    const cDist = Math.min(R * 0.92, avgDist / weightSum);
    ctx.strokeStyle = ac;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(cAng) * cDist, cy + Math.sin(cAng) * cDist);
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(cx + Math.cos(cAng) * cDist, cy + Math.sin(cAng) * cDist, 4.2, 0, Math.PI * 2);
    ctx.fill();

    // Base horizon rail + Sweet-Spot Top-Down Listener Head & Pinnae Diagram
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - R - 10, cy);
    ctx.lineTo(cx + R + 10, cy);
    ctx.stroke();

    // Listener shoulders + head + L/R ears
    ctx.save();
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 4, 24, 9, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Ears
    ctx.beginPath();
    ctx.ellipse(cx - 12, cy, 3.2, 6, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 12, cy, 3.2, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Head + forward nose cone
    ctx.beginPath();
    ctx.arc(cx, cy, 11.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ac;
    ctx.beginPath();
    ctx.moveTo(cx - 3.5, cy - 11);
    ctx.lineTo(cx, cy - 16.5);
    ctx.lineTo(cx + 3.5, cy - 11);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Calibrated Bottom Phase Correlation Bar (-1 .. 0 .. +1)
    const barW = Math.min(340, R * 1.18);
    const barX = cx - barW * 0.5;
    const barY = cy + 28;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, 12, 6);
    ctx.fill();
    ctx.stroke();

    const cg = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    cg.addColorStop(0, '#ef4444');
    cg.addColorStop(0.5, '#f59e0b');
    cg.addColorStop(1, '#22c55e');
    const normCorr = Math.max(0, Math.min(1, (this._corr + 1) * 0.5));
    const midX = barX + barW * 0.5;
    const curX = barX + normCorr * barW;
    ctx.fillStyle = cg;
    ctx.fillRect(Math.min(midX, curX), barY + 2.5, Math.max(3, Math.abs(curX - midX)), 7);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(curX - 1.5, barY - 1, 3, 14);

    ctx.font = `600 8.5px ${ARCH_FONT_MONO}`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left'; ctx.fillText('-1 PHASE', barX, barY + 24);
    ctx.textAlign = 'center'; ctx.fillText(`CORR ${(this._corr >= 0 ? '+' : '')}${this._corr.toFixed(2)}`, cx, barY + 24);
    ctx.textAlign = 'right'; ctx.fillText('+1 MONO', barX + barW, barY + 24);

    this._drawCornerCaption(
      ctx,
      'BINAURAL 3D SOUNDSTAGE & HAAS PANORAMETER',
      `ITU-R ±30° FIELD  ·  CORR ${(this._corr >= 0 ? '+' : '')}${this._corr.toFixed(2)}  ·  BAL ${(this._balance * 100).toFixed(0)}%`,
      ac
    );
    this._drawBottomPills(ctx, w, h, ARCH_STAGE_PALS, this.stagePal, 'stagePal', ac);
  }

  /* ========================================================================
     3. POLYPHONIC LISSAJOUS & OVERTONE ORRERY
     ======================================================================== */
  _drawHarmonicOrbiter(ctx, w, h, data) {
    const pal = ARCH_ORRERY_PALS[this.orreryPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.ring;

    ctx.fillStyle = this._rgrad(ctx, 'ho_bg', w * 0.5, h * 0.47, 16, w * 0.5, h * 0.47, Math.max(w, h) * 0.74, [
      0, pal.bg0, 1, pal.bg1,
    ]);
    ctx.fillRect(0, 0, w, h);

    const slate = getSurfacePattern(ctx, 'optical-slate');
    if (slate) {
      ctx.save();
      ctx.globalAlpha = 0.52;
      ctx.fillStyle = slate;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    const cx = w * 0.5, cy = h * 0.47;
    const maxR = Math.min(w, h) * 0.375;

    // Precision Astrolabe Outer Compass Ring (360° brass/obsidian engraved bezel)
    ctx.save();
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.22)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(cx, cy, maxR + 14, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.10)';
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(cx, cy, maxR + 22, 0, Math.PI * 2); ctx.stroke();

    for (let deg = 0; deg < 360; deg += 5) {
      const a = (deg * Math.PI) / 180;
      const major = deg % 30 === 0;
      const r0 = maxR + 14;
      const r1 = maxR + (major ? 22 : 18);
      ctx.strokeStyle = major ? 'rgba(226, 232, 240, 0.38)' : 'rgba(148, 163, 184, 0.18)';
      ctx.lineWidth = major ? 1.2 : 0.75;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }
    // Crosshair meridian axes
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.10)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(cx - maxR - 14, cy); ctx.lineTo(cx + maxR + 14, cy);
    ctx.moveTo(cx, cy - maxR - 14); ctx.lineTo(cx, cy + maxR + 14);
    ctx.stroke();

    // Central gravitational harmonic aura
    const coreHalo = ctx.createRadialGradient(cx, cy, 4, cx, cy, maxR * (0.45 + this._energy * 0.25));
    coreHalo.addColorStop(0, pal.core);
    coreHalo.addColorStop(0.22, ac);
    coreHalo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.16 + this._energy * 0.22;
    ctx.fillStyle = coreHalo;
    ctx.beginPath(); ctx.arc(cx, cy, maxR * 0.65, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;

    // 6 Keplerian Harmonic Overtone Orbits (f₀ .. 6f₀) with orbital wake arcs & conjunction chords
    const nodes = [];
    for (let k = 1; k <= 6; k++) {
      const r = (maxR * k) / 6;
      const band = this._spec64[Math.min(63, k * 9)];
      const col = k % 2 ? ac : pal.trail;

      // Subtle orbit track with audio-modulated thickness
      ctx.strokeStyle = k % 2 ? 'rgba(255, 255, 255, 0.16)' : 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 0.9 + band * 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      // Harmonic label along upper-left diagonal
      ctx.font = `600 8px ${ARCH_FONT_MONO}`;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.56)';
      ctx.textAlign = 'center';
      ctx.fillText(`${k}f₀`, cx - r * 0.707, cy - r * 0.707 - 4);

      const dir = k % 2 ? 1 : -1;
      const ang = this._time * (0.38 + k * 0.22) * dir + band * 0.5;
      const px = cx + Math.cos(ang) * r;
      const py = cy + Math.sin(ang) * r;
      nodes.push({ x: px, y: py, col, band });

      // Luminous curved orbital wake behind planetoid
      const wakeSpan = (0.45 + band * 0.95) * dir;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.6 + band * 2.8;
      ctx.globalAlpha = 0.28 + band * 0.48;
      ctx.beginPath();
      ctx.arc(cx, cy, r, ang - wakeSpan, ang, dir < 0);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Planetoid radial halo + specular sphere
      const pr = 4.5 + band * 11;
      const pg = ctx.createRadialGradient(px, py, 1, px, py, pr * 2.2);
      pg.addColorStop(0, pal.core);
      pg.addColorStop(0.35, col);
      pg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.45 + band * 0.55;
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.arc(px, py, pr * 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;

      ctx.fillStyle = pal.core;
      ctx.beginPath(); ctx.arc(px, py, 2.6 + band * 3.2, 0, Math.PI * 2); ctx.fill();
    }

    // Harmonic Conjunction Chords linking adjacent overtone bodies
    ctx.strokeStyle = ac;
    ctx.lineWidth = 0.9;
    ctx.globalAlpha = 0.16 + this._energy * 0.24;
    ctx.beginPath();
    for (let i = 0; i < nodes.length - 1; i++) {
      ctx.moveTo(nodes[i].x, nodes[i].y);
      ctx.lineTo(nodes[i + 1].x, nodes[i + 1].y);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Center Dual-Pass Phase-Locked Stereo Lissajous Overtone Curve
    ctx.globalCompositeOperation = 'lighter';
    const drawLissajous = () => {
      ctx.beginPath();
      for (let i = 0; i < 96; i++) {
        const lx = cx + this._wave96[i] * maxR * 0.78;
        const ly = cy + this._waveR96[i] * maxR * 0.78;
        if (i === 0) ctx.moveTo(lx, ly); else ctx.lineTo(lx, ly);
      }
    };
    ctx.strokeStyle = ac;
    ctx.globalAlpha = 0.28 + this._energy * 0.32;
    ctx.lineWidth = 6.5;
    ctx.lineJoin = 'round';
    drawLissajous();
    ctx.stroke();

    ctx.strokeStyle = pal.core;
    ctx.globalAlpha = 0.92;
    ctx.lineWidth = 1.75;
    drawLissajous();
    ctx.stroke();
    ctx.restore();

    this._drawCornerCaption(ctx, 'POLYPHONIC LISSAJOUS & OVERTONE ORRERY', '6-HARMONIC KEPLERIAN ORBITS  ·  STEREO PHASE ASTROLABE', ac);
    this._drawBottomPills(ctx, w, h, ARCH_ORRERY_PALS, this.orreryPal, 'orreryPal', ac);
  }

  /* ========================================================================
     4. ISOMETRIC ACOUSTIC MOUNTAIN RIDGE TERRAIN
     ======================================================================== */
  _drawVocalTerrain(ctx, w, h, data) {
    const pal = ARCH_TERRAIN_PALS[this.terrainPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.line;

    ctx.fillStyle = this._lgrad(ctx, 'vt_bg', 0, 0, 0, h, [0, pal.bg0, 1, pal.bg1]);
    ctx.fillRect(0, 0, w, h);

    const slate = getSurfacePattern(ctx, 'optical-slate');
    if (slate) {
      ctx.save();
      ctx.globalAlpha = 0.42;
      ctx.fillStyle = slate;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // Subtle atmospheric horizon luminance glow behind distant ridge crest
    const horY = h * 0.24;
    const hGlow = ctx.createRadialGradient(w * 0.5, horY, 12, w * 0.5, horY, w * 0.52);
    hGlow.addColorStop(0, ac);
    hGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.globalAlpha = 0.14 + this._energy * 0.18;
    ctx.fillStyle = hGlow;
    ctx.fillRect(0, 0, w, h * 0.55);
    ctx.restore();

    const baseW = w * 0.80;
    const startY = h * 0.24;
    const terrainH = h * 0.54;
    const rowStepY = terrainH / this._terRows;

    // Isometric formant guide rails (F1 / F2 / F3 / Brilliance)
    const guides = [
      { t: 0.16, lbl: 'F1 · 500 Hz' },
      { t: 0.42, lbl: 'F2 · 1.5 kHz' },
      { t: 0.68, lbl: 'F3 · 2.8 kHz' },
      { t: 0.90, lbl: 'AIR · 10 kHz' },
    ];
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 0.85;
    const backW = baseW * 0.56;
    for (const g of guides) {
      const bx = w * 0.5 - backW * 0.5 + g.t * backW;
      const fx = w * 0.5 - baseW * 0.5 + g.t * baseW;
      ctx.beginPath();
      ctx.moveTo(bx, startY);
      ctx.lineTo(fx, startY + terrainH);
      ctx.stroke();
      ctx.font = `600 8.5px ${ARCH_FONT_MONO}`;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.66)';
      ctx.textAlign = 'center';
      ctx.fillText(g.lbl, fx, startY + terrainH + 18);
    }
    ctx.restore();

    // Painter's-algorithm smooth quadratic-spline spectral ridges with depth-graded occlusion
    for (let r = this._terRows - 1; r >= 0; r--) {
      const rowIdx = (this._terHead - r + this._terRows) % this._terRows;
      const off = rowIdx * this._terCols;
      const depth = r / (this._terRows - 1); // 0 = front, 1 = back
      const near = 1 - depth;
      const scale = 0.56 + near * 0.44;
      const rowW = baseW * scale;
      const x0 = w * 0.5 - rowW * 0.5;
      const y0 = startY + near * terrainH;
      const ampScale = h * 0.24 * scale;

      const buildRidgeCurve = () => {
        ctx.beginPath();
        let prevX = x0;
        let prevY = y0 - this._terBuf[off] * ampScale;
        ctx.moveTo(prevX, prevY);
        for (let c = 1; c < this._terCols; c++) {
          const v = this._terBuf[off + c];
          const px = x0 + (c / (this._terCols - 1)) * rowW;
          const py = y0 - v * ampScale;
          const mx = (prevX + px) * 0.5;
          const my = (prevY + py) * 0.5;
          ctx.quadraticCurveTo(prevX, prevY, mx, my);
          prevX = px;
          prevY = py;
        }
        ctx.lineTo(prevX, prevY);
      };

      // 1. Depth-shaded ridge body occlusion fill (vertical gradient so peaks glow subtly above valley floor)
      buildRidgeCurve();
      ctx.lineTo(x0 + rowW, y0 + rowStepY * 1.45);
      ctx.lineTo(x0, y0 + rowStepY * 1.45);
      ctx.closePath();

      const fillG = ctx.createLinearGradient(0, y0 - ampScale * 0.9, 0, y0 + rowStepY);
      fillG.addColorStop(0, r < 3 ? ac : pal.bg0);
      fillG.addColorStop(0.28, pal.bg0);
      fillG.addColorStop(1, pal.bg1);
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = fillG;
      ctx.fill();

      // 2. Crisp luminous crest stroke (dual-pass glow on active front ridge)
      if (r === 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = ac;
        ctx.globalAlpha = 0.42;
        ctx.lineWidth = 6.0;
        buildRidgeCurve();
        ctx.stroke();
        ctx.restore();
      }
      ctx.strokeStyle = r === 0 ? pal.peak : ac;
      ctx.globalAlpha = 0.16 + Math.pow(near, 1.35) * 0.84;
      ctx.lineWidth = r === 0 ? 2.2 : (0.85 + near * 0.9);
      buildRidgeCurve();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    this._drawCornerCaption(ctx, 'ISOMETRIC FORMANT & HARMONIC RIDGE TERRAIN', '20-ROW SPLINE 48-BAND SPECTRAL TOPOGRAPHY', ac);
    this._drawBottomPills(ctx, w, h, ARCH_TERRAIN_PALS, this.terrainPal, 'terrainPal', ac);
  }

  /* ========================================================================
     5. EURORACK MODULAR SYNTH & DUAL-TRACE XY OSCILLOSCOPE
     ======================================================================== */
  _drawModularPatchbay(ctx, w, h, data) {
    const pal = ARCH_MODULAR_PALS[this.modularPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.scope;

    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, 0, w, h);
    if (ambientBackdrop.enabled) {
      ctx.save();
      ctx.globalAlpha = 0.52;
      ambientBackdrop.render(ctx, w, h, this._energy, this._dt);
      ctx.restore();
    }

    const rackW = Math.min(1040, w * 0.88);
    const rackH = Math.min(480, h * 0.68);
    const rx = w * 0.5 - rackW * 0.5;
    const ry = h * 0.47 - rackH * 0.5;

    // Anodized Eurorack Skiff Faceplate
    ctx.fillStyle = pal.panel;
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(rx, ry, rackW, rackH, 10);
    ctx.fill();
    ctx.stroke();

    // Left Module: Dual-Trace Phosphor Oscilloscope
    const scW = rackW * 0.42;
    const scH = rackH * 0.66;
    const scX = rx + 22;
    const scY = ry + 26;
    ctx.fillStyle = '#03080a';
    ctx.beginPath();
    ctx.roundRect(scX, scY, scW, scH, 8);
    ctx.fill();

    ctx.strokeStyle = ac;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = 0; i < 96; i++) {
      const wx = scX + 12 + (i / 95) * (scW - 24);
      const wy = scY + scH * 0.5 + this._wave96[i] * (scH * 1.05);
      if (i === 0) ctx.moveTo(wx, wy); else ctx.lineTo(wx, wy);
    }
    ctx.stroke();

    // Right Module: 16-Step Spectral Gate Sequencer + Peak Caps + CV Knobs
    const sqX = scX + scW + 24;
    const sqW = rackW - scW - 68;
    ctx.fillStyle = pal.dark;
    ctx.beginPath();
    ctx.roundRect(sqX, scY, sqW, scH, 8);
    ctx.fill();

    const stepW = (sqW - 28) / 16;
    for (let s = 0; s < 16; s++) {
      const v = Math.min(1, this._spec64[s * 4] * 1.15);
      const pk = Math.min(1, (this._peak64[s * 4] || 0) * 1.15);
      const bh = v * (scH - 44);
      const bx = sqX + 14 + s * stepW;
      const bw = Math.max(4, stepW - 4);
      ctx.fillStyle = v > 0.65 ? pal.cable1 : ac;
      ctx.fillRect(bx, scY + scH - 16 - bh, bw, bh);
      if (pk > 0.04) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(bx, scY + scH - 18 - pk * (scH - 44), bw, 2);
      }
    }

    // Eurorack Rotary Attenuator Knobs & CV Gate LEDs
    const knobY = ry + rackH - 94;
    for (let k = 0; k < 6; k++) {
      const kx = rx + 80 + k * ((rackW - 160) / 5);
      const kv = this._spec64[k * 10];
      ctx.fillStyle = '#0f172a';
      ctx.beginPath(); ctx.arc(kx, knobY, 15, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1.5; ctx.stroke();
      const kAng = -Math.PI * 0.75 + kv * Math.PI * 1.5;
      ctx.strokeStyle = ac; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(kx, knobY);
      ctx.lineTo(kx + Math.cos(kAng) * 12, knobY + Math.sin(kAng) * 12);
      ctx.stroke();
    }

    // Draped Patch Cables Across Lower Patchbay
    const jackY = ry + rackH - 42;
    const drawCable = (x0, x1, col, sag) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x0, jackY);
      ctx.quadraticCurveTo((x0 + x1) * 0.5, jackY + sag + this._bass * 38, x1, jackY);
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath(); ctx.arc(x0, jackY, 6, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x1, jackY, 6, 0, Math.PI * 2); ctx.fill();
    };
    drawCable(rx + 60, rx + rackW * 0.54, pal.cable1, 36);
    drawCable(rx + 150, rx + rackW * 0.72, pal.cable2, 46);
    drawCable(rx + 260, rx + rackW * 0.88, pal.cable3, 32);

    this._drawCornerCaption(ctx, 'EURORACK MODULAR SYNTHESIZER & CV PATCHBAY', 'DUAL-TRACE PHOSPHOR SCOPE  ·  16-BAND GATE SEQUENCER', ac);
    this._drawBottomPills(ctx, w, h, ARCH_MODULAR_PALS, this.modularPal, 'modularPal', ac);
  }

  /* ========================================================================
     6. STUDER A800 2-INCH REEL-TO-REEL MASTERING DECK
     ======================================================================== */
  _drawTapeReel(ctx, w, h, data, trackTitle) {
    const pal = ARCH_TAPE_PALS[this.tapePal];
    const ac = this.accentColor ? this.accentColor.hex : pal.vu;

    ctx.fillStyle = '#080a0f';
    ctx.fillRect(0, 0, w, h);
    if (ambientBackdrop.enabled) {
      ctx.save();
      ctx.globalAlpha = 0.52;
      ambientBackdrop.render(ctx, w, h, this._energy, this._dt);
      ctx.restore();
    }

    const deckW = Math.min(960, w * 0.86);
    const deckH = Math.min(480, h * 0.70);
    const dx = w * 0.5 - deckW * 0.5;
    const dy = h * 0.46 - deckH * 0.5;

    ctx.fillStyle = pal.deck;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(dx, dy, deckW, deckH, 12);
    ctx.fill();
    ctx.stroke();

    // Advance tape reel rotation proportionally to live audio energy
    this._reelAngle += this._dt * (0.35 + this._energy * 3.8);
    const reelR = Math.min(122, deckW * 0.175);
    const rY = dy + reelR + 28;
    const rL = dx + deckW * 0.27;
    const rR = dx + deckW * 0.73;

    // Tape Path Tension Line Across Lower Headblock
    ctx.strokeStyle = pal.tape;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(rL - reelR * 0.68, rY + reelR * 0.2);
    ctx.lineTo(dx + deckW * 0.34, dy + deckH - 96);
    ctx.lineTo(dx + deckW * 0.66, dy + deckH - 96);
    ctx.lineTo(rR + reelR * 0.68, rY + reelR * 0.2);
    ctx.stroke();

    // Draw Left & Right 10.5" NAB Aluminum Reels
    for (let side = 0; side < 2; side++) {
      const rx = side === 0 ? rL : rR;
      ctx.fillStyle = pal.tape;
      ctx.beginPath(); ctx.arc(rx, rY, reelR * 0.82, 0, Math.PI * 2); ctx.fill();

      ctx.strokeStyle = pal.metal;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(rx, rY, reelR, 0, Math.PI * 2); ctx.stroke();

      // 3 Rotating NAB Reel Spokes
      for (let s = 0; s < 3; s++) {
        const ang = this._reelAngle + (s * Math.PI * 2) / 3 + side * 0.6;
        ctx.strokeStyle = pal.metal;
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.moveTo(rx + Math.cos(ang) * 18, rY + Math.sin(ang) * 18);
        ctx.lineTo(rx + Math.cos(ang) * (reelR * 0.88), rY + Math.sin(ang) * (reelR * 0.88));
        ctx.stroke();
      }
      ctx.fillStyle = '#0f172a';
      ctx.beginPath(); ctx.arc(rx, rY, 18, 0, Math.PI * 2); ctx.fill();
    }

    // Center Headblock Bridge & Twin Warm VU Meters with Scale Arcs
    ctx.fillStyle = '#0f131b';
    ctx.beginPath();
    ctx.roundRect(w * 0.5 - 64, dy + deckH - 124, 128, 28, 6);
    ctx.fill();
    ctx.font = `700 10px ${ARCH_FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = ac;
    ctx.fillText('15 IPS · NAB', w * 0.5, dy + deckH - 106);

    const vuW = 148, vuH = 68;
    const vuY = dy + deckH - 84;
    for (let v = 0; v < 2; v++) {
      const vx = w * 0.5 + (v === 0 ? -vuW - 14 : 14);
      ctx.fillStyle = '#140f08';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect(vx, vuY, vuW, vuH, 6); ctx.fill(); ctx.stroke();

      // Calibrated VU Meter Scale Arc
      const pivX = vx + vuW * 0.5, pivY = vuY + vuH - 8;
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(pivX, pivY, 44, -Math.PI * 0.78, -Math.PI * 0.36);
      ctx.stroke();
      ctx.strokeStyle = pal.led;
      ctx.beginPath();
      ctx.arc(pivX, pivY, 44, -Math.PI * 0.36, -Math.PI * 0.22);
      ctx.stroke();

      const level = v === 0 ? Math.min(1, this._bass * 0.85 + this._energy * 0.55) : Math.min(1, this._mid * 0.85 + this._energy * 0.55);
      const pkLevel = Math.min(1, Math.max(level, (this._peak64[v === 0 ? 4 : 24] || 0) * 1.1));
      const pA = -Math.PI * 0.78 + pkLevel * Math.PI * 0.56;
      if (pkLevel > 0.04) {
        ctx.strokeStyle = pal.led;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(pivX + Math.cos(pA) * 39, pivY + Math.sin(pA) * 39);
        ctx.lineTo(pivX + Math.cos(pA) * 48, pivY + Math.sin(pA) * 48);
        ctx.stroke();
      }
      const nA = -Math.PI * 0.78 + level * Math.PI * 0.56;
      ctx.strokeStyle = ac;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pivX, pivY);
      ctx.lineTo(pivX + Math.cos(nA) * 48, pivY + Math.sin(nA) * 48);
      ctx.stroke();
    }

    this._drawCornerCaption(ctx, 'STUDER A800 2-INCH MASTERING TAPE DECK', '15 IPS NAB ALUMINUM REELS  ·  ANALOG VU BRIDGE', ac);
    this._drawBottomPills(ctx, w, h, ARCH_TAPE_PALS, this.tapePal, 'tapePal', ac);
  }
}
