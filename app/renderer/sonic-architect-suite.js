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

    ctx.fillStyle = this._rgrad(ctx, 'bs_bg', w * 0.5, h * 0.56, 20, w * 0.5, h * 0.52, Math.max(w, h) * 0.72, [
      0, pal.bg0, 1, pal.bg1,
    ]);
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5, cy = h * 0.64;
    const R = Math.min(w * 0.42, h * 0.48);

    // Soundstage Semi-Circular Azimuth Grid (-90° L -> 0° Center -> +90° R)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
    ctx.lineWidth = 1;
    for (let ring = 1; ring <= 4; ring++) {
      ctx.beginPath();
      ctx.arc(cx, cy, (R * ring) / 4, Math.PI, Math.PI * 2);
      ctx.stroke();
    }
    for (let deg = -90; deg <= 90; deg += 30) {
      const ang = -Math.PI * 0.5 + (deg * Math.PI) / 180;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R);
      ctx.stroke();
    }

    // 64-Band Frequency-Colored Phantom Image Arc
    for (let i = 0; i < 64; i++) {
      const v = this._spec64[i];
      if (v < 0.01) continue;
      const spread = (1 - this._corr * 0.5) * 0.85;
      const panOffset = this._balance * 0.55 + Math.sin(i * 1.7 + this._time * 2.2) * spread * 0.45;
      const ang = -Math.PI * 0.5 + panOffset * (Math.PI * 0.45);
      const dist = R * (0.24 + (i / 64) * 0.68);
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist;
      ctx.fillStyle = i < 16 ? pal.sub : (i < 42 ? ac : pal.high);
      ctx.globalAlpha = 0.28 + v * 0.72;
      ctx.beginPath();
      ctx.arc(px, py, 3 + v * 12, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Sweet-Spot Listener Icon & Correlation Bar
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.fill();

    this._drawCornerCaption(
      ctx,
      'BINAURAL 3D SOUNDSTAGE & HAAS PANORAMETER',
      `CORRELATION ${(this._corr >= 0 ? '+' : '')}${this._corr.toFixed(2)}  ·  L/R BALANCE ${(this._balance * 100).toFixed(0)}%`,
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

    ctx.fillStyle = this._rgrad(ctx, 'ho_bg', w * 0.5, h * 0.46, 20, w * 0.5, h * 0.46, Math.max(w, h) * 0.72, [
      0, pal.bg0, 1, pal.bg1,
    ]);
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5, cy = h * 0.46;
    const maxR = Math.min(w, h) * 0.36;

    // 6 Harmonic Overtone Orbits (f0 .. 6f0)
    for (let k = 1; k <= 6; k++) {
      const r = (maxR * k) / 6;
      const band = this._spec64[k * 9];
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      const ang = this._time * (0.45 + k * 0.28) * (k % 2 ? 1 : -1);
      const px = cx + Math.cos(ang) * r;
      const py = cy + Math.sin(ang) * r;
      ctx.fillStyle = k % 2 ? ac : pal.trail;
      ctx.beginPath();
      ctx.arc(px, py, 4 + band * 12, 0, Math.PI * 2);
      ctx.fill();
    }

    // Center Phase-Locked Lissajous Overtone Curve
    ctx.strokeStyle = pal.core;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 96; i++) {
      const lx = cx + this._wave96[i] * maxR * 0.72;
      const ly = cy + this._waveR96[i] * maxR * 0.72;
      if (i === 0) ctx.moveTo(lx, ly); else ctx.lineTo(lx, ly);
    }
    ctx.stroke();

    this._drawCornerCaption(ctx, 'POLYPHONIC LISSAJOUS & OVERTONE ORRERY', '6-HARMONIC KEPLERIAN ORBITS  ·  STEREO PHASE CURVE', ac);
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

    const baseW = w * 0.78;
    const startY = h * 0.22;
    const rowStepY = (h * 0.56) / this._terRows;

    for (let r = this._terRows - 1; r >= 0; r--) {
      const rowIdx = (this._terHead - r + this._terRows) % this._terRows;
      const off = rowIdx * this._terCols;
      const depth = r / (this._terRows - 1);
      const scale = 0.58 + (1 - depth) * 0.42;
      const rowW = baseW * scale;
      const x0 = w * 0.5 - rowW * 0.5;
      const y0 = startY + (1 - depth) * (h * 0.52);

      ctx.beginPath();
      for (let c = 0; c < this._terCols; c++) {
        const v = this._terBuf[off + c];
        const px = x0 + (c / (this._terCols - 1)) * rowW;
        const py = y0 - v * (h * 0.22) * scale;
        if (c === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = r === 0 ? pal.peak : ac;
      ctx.globalAlpha = 0.28 + (1 - depth) * 0.72;
      ctx.lineWidth = r === 0 ? 2.2 : 1.3;
      ctx.stroke();

      ctx.lineTo(x0 + rowW, y0 + rowStepY);
      ctx.lineTo(x0, y0 + rowStepY);
      ctx.closePath();
      ctx.fillStyle = pal.bg1;
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    this._drawCornerCaption(ctx, 'ISOMETRIC FORMANT & HARMONIC RIDGE TERRAIN', '20-ROW ROLLING 48-BAND SPECTRAL TOPOGRAPHY', ac);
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
