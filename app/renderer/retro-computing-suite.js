// Sonora — Retro Computing, Chiptune Trackers & Vector Arcade Suite
// 6 Hardware-Authentic 2D Visualizers:
//   1. retro-amiga-boing  : Commodore Amiga 500 Copper-Bar & Boing Ball ProTracker
//   2. retro-c64-sid      : Commodore 64 SID 6581 Raster Interrupts & 3-Voice Scope
//   3. retro-atari-vector : 1979 Atari Tempest / Vector XY Phosphor CRT Tunnel
//   4. retro-ibm-cga      : IBM 5151 Amber / CGA Block-Char Terminal Analyzer
//   5. retro-gameboy-lsdj : Game Boy DMG-01 Olive LCD 4-Channel LSDJ Tracker
//   6. retro-sgi-irix     : 1994 Silicon Graphics Indigo² IRIX 5.3 OpenGL Mesh
// Zero ctx.shadowBlur; zero per-frame typed-array or gradient allocations; strict monotonic silence decay.

const RETRO_FONT_MONO = '"JetBrains Mono", "SF Mono", "Cascadia Mono", Consolas, monospace';
const RETRO_FONT_UI = '"Inter", "SF Pro Display", system-ui, sans-serif';

const RETRO_AMIGA_PALS = [
  { name: 'OCS WORKBENCH', bg: '#0b0e18', grid: '#9333ea', ballA: '#ef4444', ballB: '#f8fafc', copper: '#38bdf8' },
  { name: 'ECS COPPER GOLD', bg: '#100a08', grid: '#d97706', ballA: '#f97316', ballB: '#fef3c7', copper: '#fbbf24' },
  { name: 'AGA CYBER',     bg: '#060c14', grid: '#0ea5e9', ballA: '#22d3ee', ballB: '#f0f9ff', copper: '#a855f7' },
];

const RETRO_C64_PALS = [
  { name: 'VIC-II CLASSIC', border: '#6c5eb5', screen: '#352879', text: '#a599e9', hi: '#ffffff', accent: '#70a4b2' },
  { name: 'SX-64 CRT',      border: '#3e31a2', screen: '#1e1654', text: '#887ecb', hi: '#b8c76f', accent: '#bfce72' },
  { name: 'C128 80-COL',    border: '#2e4d3e', screen: '#0f2218', text: '#6ab04c', hi: '#badc58', accent: '#22d3ee' },
];

const RETRO_VEC_PALS = [
  { name: 'TEMPEST CYAN',   bg: '#02050a', web: '#22d3ee', ship: '#fde047', spike: '#f43f5e' },
  { name: 'BATTLEZONE GRN', bg: '#020804', web: '#4ade80', ship: '#bbf7d0', spike: '#22c55e' },
  { name: 'STARWARS AMBER', bg: '#090502', web: '#fbbf24', ship: '#fffbeb', spike: '#fb923c' },
];

const RETRO_IBM_PALS = [
  { name: 'IBM 5151 AMBER', bg: '#0a0602', fg: '#ffb000', hi: '#ffe082', dim: 'rgba(255, 176, 0, 0.22)' },
  { name: 'IBM 5151 GREEN', bg: '#020a04', fg: '#33ff66', hi: '#ccffdd', dim: 'rgba(51, 255, 102, 0.22)' },
  { name: 'CGA PALETTE 1',  bg: '#04040a', fg: '#55ffff', hi: '#ff55ff', dim: 'rgba(85, 255, 255, 0.22)' },
];

const RETRO_DMG_PALS = [
  { name: 'DMG-01 OLIVE',   bezel: '#64748b', lcd0: '#9bbc0f', lcd1: '#8bac0f', lcd2: '#306230', lcd3: '#0f380f' },
  { name: 'POCKET GRAY',    bezel: '#475569', lcd0: '#cbd5e1', lcd1: '#94a3b8', lcd2: '#334155', lcd3: '#0f172a' },
  { name: 'LIGHT BACKLIT',  bezel: '#334155', lcd0: '#5eead4', lcd1: '#2dd4bf', lcd2: '#0f766e', lcd3: '#042f2e' },
];

const RETRO_SGI_PALS = [
  { name: 'IRIX 5.3 TEAL',  desk: '#2d5a68', win: '#cbd5e1', title: '#1e3a5f', mesh: '#38bdf8', hi: '#fbbf24' },
  { name: 'INDIGO PURPLE',  desk: '#3b2d5e', win: '#d1d5db', title: '#4c1d95', mesh: '#e879f9', hi: '#34d399' },
  { name: 'ONYX2 GRAPHITE', desk: '#1e293b', win: '#94a3b8', title: '#0f172a', mesh: '#22d3ee', hi: '#f97316' },
];

import { ambientBackdrop } from './ambient-backdrop.js';
import { computeAdaptiveDeckRect, drawChassisShadow, getSurfacePattern } from './brand-emblems.js';

export class RetroComputingSuiteEngine {
  constructor() {
    this.isLight = false;
    this.accentColor = null;
    this.onAction = null;

    this._dt = 1 / 60;
    this._time = 0;
    this._grads = new Map();
    this._gradDims = '';

    this.amigaPal = 0;
    this.c64Pal = 0;
    this.vecPal = 0;
    this.ibmPal = 0;
    this.dmgPal = 0;
    this.sgiPal = 0;

    this._ptrX = -1;
    this._ptrY = -1;
    this._ptrInside = false;

    this.hits = Array.from({ length: 16 }, () => ({
      x: 0, y: 0, w: 0, h: 0, action: '', param: 0,
    }));
    this.hitCount = 0;
    this.hoverIdx = -1;

    this._spec64 = new Float32Array(64);
    this._peak64 = new Float32Array(64);
    this._wave96 = new Float32Array(96);
    this._energy = 0;
    this._bass = 0;
    this._mid = 0;
    this._high = 0;
    this._balance = 0;
    this._corr = 1;
  }

  reset() {
    this._spec64.fill(0);
    this._peak64.fill(0);
    this._wave96.fill(0);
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
          case 'amigaPal': this.amigaPal = h.param % RETRO_AMIGA_PALS.length; this.onAction?.('toast', `Amiga: ${RETRO_AMIGA_PALS[this.amigaPal].name}`); return true;
          case 'c64Pal':   this.c64Pal = h.param % RETRO_C64_PALS.length; this.onAction?.('toast', `Commodore: ${RETRO_C64_PALS[this.c64Pal].name}`); return true;
          case 'vecPal':   this.vecPal = h.param % RETRO_VEC_PALS.length; this.onAction?.('toast', `Vector CRT: ${RETRO_VEC_PALS[this.vecPal].name}`); return true;
          case 'ibmPal':   this.ibmPal = h.param % RETRO_IBM_PALS.length; this.onAction?.('toast', `Monitor: ${RETRO_IBM_PALS[this.ibmPal].name}`); return true;
          case 'dmgPal':   this.dmgPal = h.param % RETRO_DMG_PALS.length; this.onAction?.('toast', `Game Boy LCD: ${RETRO_DMG_PALS[this.dmgPal].name}`); return true;
          case 'sgiPal':   this.sgiPal = h.param % RETRO_SGI_PALS.length; this.onAction?.('toast', `SGI IRIX: ${RETRO_SGI_PALS[this.sgiPal].name}`); return true;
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
        let w = this._wave96[i] * dec;
        this._wave96[i] = Math.abs(w) < 0.0015 ? 0 : w;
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
    if (tL && tL.length) {
      const step = Math.max(1, (tL.length / 96) | 0);
      for (let i = 0; i < 96; i++) {
        this._wave96[i] += ((tL[(i * step) % tL.length] || 0) - this._wave96[i]) * att;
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
    ctx.font = `700 9.5px ${RETRO_FONT_UI}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < list.length; i++) {
      const px = startX + i * (pillW + gap);
      const lit = i === activeIdx;
      this._addHit(px, py, pillW, pillH, action, i);
      ctx.fillStyle = 'rgba(8, 12, 22, 0.84)';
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
    ctx.font = `700 10px ${RETRO_FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = accentHex;
    ctx.fillText(title, 24, 30);
    ctx.font = `600 9.5px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.70)';
    ctx.fillText(sub, 24, 46);
  }

  render(ctx, w, h, mode, data, trackTitle, dt) {
    this._dt = Math.min(0.05, Math.max(0.001, dt || (1 / 60)));
    this._time += this._dt;
    this.hitCount = 0;

    const dims = `${w | 0}x${h | 0}:${mode}:${this.amigaPal}:${this.c64Pal}:${this.vecPal}:${this.ibmPal}:${this.dmgPal}:${this.sgiPal}:${this.accentColor?.hex || ''}`;
    if (this._gradDims !== dims) {
      this._gradDims = dims;
      this._grads.clear();
    }

    this._updateAudio(data);

    switch (mode) {
      case 'retro-amiga-boing':  this._drawAmigaBoing(ctx, w, h); break;
      case 'retro-c64-sid':      this._drawC64Sid(ctx, w, h); break;
      case 'retro-atari-vector': this._drawAtariVector(ctx, w, h); break;
      case 'retro-ibm-cga':      this._drawIbmTerminal(ctx, w, h); break;
      case 'retro-gameboy-lsdj': this._drawGameBoyLcd(ctx, w, h); break;
      case 'retro-sgi-irix':     this._drawSgiIrix(ctx, w, h); break;
      default:                   this._drawAmigaBoing(ctx, w, h); break;
    }
  }

  /* 1. COMMODORE AMIGA 500 BOING BALL & PROTRACKER */
  _drawAmigaBoing(ctx, w, h) {
    const pal = RETRO_AMIGA_PALS[this.amigaPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.copper;
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    // Amiga Perspective Grid Floor & Back Wall
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1.2;
    const gx0 = w * 0.14, gx1 = w * 0.86, gy0 = h * 0.12, gy1 = h * 0.68;
    for (let i = 0; i <= 10; i++) {
      const x = gx0 + (i / 10) * (gx1 - gx0);
      ctx.beginPath(); ctx.moveTo(x, gy0); ctx.lineTo(x, gy1); ctx.stroke();
      const y = gy0 + (i / 10) * (gy1 - gy0);
      ctx.beginPath(); ctx.moveTo(gx0, y); ctx.lineTo(gx1, y); ctx.stroke();
    }

    // Bouncing Checkered Boing Ball
    const R = Math.min(w, h) * (0.14 + this._bass * 0.025);
    const bx = w * 0.5 + Math.sin(this._time * 1.4) * (w * 0.22);
    const by = gy1 - R - Math.abs(Math.sin(this._time * 3.2)) * (h * 0.28 + this._bass * 42);

    ctx.save();
    ctx.beginPath();
    ctx.arc(bx, by, R, 0, Math.PI * 2);
    ctx.clip();
    const spin = this._time * 2.2;
    for (let row = -4; row <= 4; row++) {
      for (let col = -4; col <= 4; col++) {
        const checker = (row + col + 100) % 2 === 0;
        ctx.fillStyle = checker ? pal.ballA : pal.ballB;
        ctx.fillRect(bx + (col * R * 0.34 + ((spin * 26) % (R * 0.68))) - R * 0.34, by + row * R * 0.32, R * 0.34, R * 0.32);
      }
    }
    ctx.restore();

    // 4-Channel ProTracker Spectrum & Copper Bar
    const barW = (gx1 - gx0) / 32;
    for (let i = 0; i < 32; i++) {
      const v = this._spec64[i * 2];
      const bh = v * (h * 0.16);
      ctx.fillStyle = i % 2 === 0 ? ac : pal.ballA;
      ctx.fillRect(gx0 + i * barW, h - 66 - bh, Math.max(4, barW - 3), bh);
    }

    this._drawCornerCaption(ctx, 'COMMODORE AMIGA 500 · BOING BALL & PROTRACKER', '4-CHANNEL PAULA DMA  ·  COPPER RASTER GRID', ac);
    this._drawBottomPills(ctx, w, h, RETRO_AMIGA_PALS, this.amigaPal, 'amigaPal', ac);
  }

  /* 2. COMMODORE 64 SID 6581 RASTER BAR SPECTRUM */
  _drawC64Sid(ctx, w, h) {
    const pal = RETRO_C64_PALS[this.c64Pal];
    const ac = this.accentColor ? this.accentColor.hex : pal.hi;
    ctx.fillStyle = pal.border;
    ctx.fillRect(0, 0, w, h);

    const pad = Math.min(w, h) * 0.09;
    ctx.fillStyle = pal.screen;
    ctx.fillRect(pad, pad, w - pad * 2, h - pad * 2);

    ctx.font = `700 13px ${RETRO_FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = pal.text;
    ctx.fillText('**** COMMODORE 64 BASIC V2 ****', w * 0.5, pad + 34);
    ctx.fillText('64K RAM SYSTEM  38911 BASIC BYTES FREE', w * 0.5, pad + 56);

    // Horizontal VIC-II Raster Interrupt Bars
    const nBars = 16;
    const areaY = pad + 84;
    const areaH = h - pad * 2 - 140;
    const barH = areaH / nBars;
    for (let i = 0; i < nBars; i++) {
      const v = this._spec64[i * 4];
      const rw = (w - pad * 2 - 48) * (0.08 + v * 0.92);
      ctx.fillStyle = i % 3 === 0 ? ac : (i % 3 === 1 ? pal.accent : pal.text);
      ctx.fillRect(w * 0.5 - rw * 0.5, areaY + i * barH + 2, rw, Math.max(4, barH - 5));
    }

    this._drawCornerCaption(ctx, 'COMMODORE 64 · MOS 6581 SID RASTER SYNTH', '3-VOICE FILTERED WAVETABLE  ·  VIC-II RASTER BARS', ac);
    this._drawBottomPills(ctx, w, h, RETRO_C64_PALS, this.c64Pal, 'c64Pal', ac);
  }

  /* 3. 1979 ATARI TEMPEST / VECTOR XY PHOSPHOR CRT */
  _drawAtariVector(ctx, w, h) {
    const pal = RETRO_VEC_PALS[this.vecPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.web;
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5, cy = h * 0.47;
    const R = Math.min(w, h) * 0.39;
    const spokes = 16;

    // Perspective Vector Web Rings
    for (let ring = 0; ring < 6; ring++) {
      const z = ((ring / 6) + (this._time * 0.25)) % 1;
      const rr = R * (0.14 + z * 0.86);
      ctx.strokeStyle = ac;
      ctx.globalAlpha = 0.25 + z * 0.75;
      ctx.lineWidth = 1.2 + z * 1.2;
      ctx.beginPath();
      for (let s = 0; s <= spokes; s++) {
        const ang = (s / spokes) * Math.PI * 2;
        const rad = rr + this._spec64[(s * 4) % 64] * 26 * z;
        const px = cx + Math.cos(ang) * rad;
        const py = cy + Math.sin(ang) * rad;
        if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Radial Vector Spokes
    ctx.strokeStyle = pal.spike;
    ctx.lineWidth = 1.3;
    for (let s = 0; s < spokes; s++) {
      const ang = (s / spokes) * Math.PI * 2;
      const rOut = R + this._spec64[s * 4] * 32;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * (R * 0.14), cy + Math.sin(ang) * (R * 0.14));
      ctx.lineTo(cx + Math.cos(ang) * rOut, cy + Math.sin(ang) * rOut);
      ctx.stroke();
    }

    this._drawCornerCaption(ctx, 'ATARI VECTOR XY PHOSPHOR MONITOR (1979)', '16-LANE TEMPEST TUNNEL  ·  HIGH-VOLTAGE BEAM DEFLECTION', ac);
    this._drawBottomPills(ctx, w, h, RETRO_VEC_PALS, this.vecPal, 'vecPal', ac);
  }

  /* 4. IBM 5151 AMBER / CGA TERMINAL ANALYZER */
  _drawIbmTerminal(ctx, w, h) {
    const pal = RETRO_IBM_PALS[this.ibmPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.fg;
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    const x0 = 42, y0 = 76, aw = w - 84, ah = h - 148;
    ctx.strokeStyle = ac;
    ctx.lineWidth = 2;
    ctx.strokeRect(x0, y0, aw, ah);

    const cols = 32;
    const rows = 16;
    const cw = (aw - 24) / cols;
    const ch = (ah - 24) / rows;
    for (let c = 0; c < cols; c++) {
      const v = this._spec64[c * 2];
      const litRows = Math.round(v * rows);
      for (let r = 0; r < rows; r++) {
        const ry = y0 + ah - 12 - (r + 1) * ch;
        ctx.fillStyle = r < litRows ? (r > rows - 4 ? pal.hi : ac) : pal.dim;
        ctx.fillRect(x0 + 12 + c * cw, ry, Math.max(4, cw - 4), Math.max(3, ch - 4));
      }
    }

    this._drawCornerCaption(ctx, 'IBM PC 5151 PHOSPHOR TERMINAL · DOS FFT', 'CP437 BLOCK MATRIX  ·  32-BAND REAL-TIME SPECTRUM', ac);
    this._drawBottomPills(ctx, w, h, RETRO_IBM_PALS, this.ibmPal, 'ibmPal', ac);
  }

  /* 5. GAME BOY DMG-01 OLIVE LCD 4-CHANNEL LSDJ TRACKER */
  _drawGameBoyLcd(ctx, w, h) {
    const pal = RETRO_DMG_PALS[this.dmgPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.lcd0;
    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, 0, w, h);
    if (ambientBackdrop.enabled) {
      ctx.save();
      ctx.globalAlpha = 0.58;
      ambientBackdrop.render(ctx, w, h, this._energy, this._dt);
      ctx.restore();
    }

    const refW = 820, refH = 470;
    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 1.85, minPad: Math.max(46, Math.min(w, h) * 0.085) });
    const scale = Math.min(rw / refW, rh / refH);
    const ox = Math.round(rx + (rw - refW * scale) * 0.5);
    const oy = Math.round(ry + (rh - refH * scale) * 0.5);
    drawChassisShadow(ctx, ox, oy, refW * scale, refH * scale, 24 * scale);

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);

    // Sculpted DMG-01 Polymer Shell & Recessed Charcoal Display Lens (aged ABS grain)
    ctx.fillStyle = pal.bezel;
    ctx.beginPath();
    ctx.roundRect(0, 0, refW, refH, [18, 18, 52, 18]);
    ctx.fill();
    const absGrain = getSurfacePattern(ctx, 'paper-fiber');
    if (absGrain) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(0, 0, refW, refH, [18, 18, 52, 18]);
      ctx.clip();
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = absGrain;
      ctx.fillRect(0, 0, refW, refH);
      ctx.restore();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(0, 0, refW, refH, [18, 18, 52, 18]);
    ctx.stroke();

    ctx.fillStyle = '#3f424a';
    ctx.beginPath();
    ctx.roundRect(22, 18, refW - 44, refH - 36, [12, 12, 40, 12]);
    ctx.fill();
    const lensDust = getSurfacePattern(ctx, 'glass-dust');
    if (lensDust) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(22, 18, refW - 44, refH - 36, [12, 12, 40, 12]);
      ctx.clip();
      ctx.globalAlpha = 0.24;
      ctx.fillStyle = lensDust;
      ctx.fillRect(22, 18, refW - 44, refH - 36);
      ctx.restore();
    }

    // Signature Dual Magenta & Navy Lens Stripes + Stereo Text
    ctx.fillStyle = '#8b1d5c';
    ctx.fillRect(42, 30, refW - 180, 3);
    ctx.fillStyle = '#25265c';
    ctx.fillRect(42, 36, refW - 180, 3);
    ctx.fillStyle = '#c5c7d0';
    ctx.font = `700 10px ${RETRO_FONT_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText('DOT MATRIX WITH STEREO SOUND', refW - 44, 38);

    // Dynamic Red Battery LED (no shadowBlur)
    const ledGlow = 0.45 + Math.min(0.55, this._energy * 0.7);
    ctx.fillStyle = `rgba(239, 68, 68, ${ledGlow * 0.35})`;
    ctx.beginPath(); ctx.arc(46, 200, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath(); ctx.arc(46, 200, 5.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fca5a5';
    ctx.beginPath(); ctx.arc(44.5, 198.5, 2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#9ca3af';
    ctx.font = `700 8px ${RETRO_FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText('BATTERY', 46, 222);

    // 160x144 Olive Dot-Matrix LCD Display
    const sx = 76, sy = 50, sw = refW - 116, sh = refH - 86;
    ctx.fillStyle = pal.lcd0;
    ctx.fillRect(sx, sy, sw, sh);
    if (lensDust) {
      ctx.save();
      ctx.globalAlpha = 0.12;
      ctx.fillStyle = lensDust;
      ctx.fillRect(sx, sy, sw, sh);
      ctx.restore();
    }
    // Subtle LCD sub-matrix grid & inner polarizer vignette
    ctx.fillStyle = 'rgba(15, 56, 15, 0.045)';
    for (let gx = sx + 8; gx < sx + sw; gx += 12) ctx.fillRect(gx, sy, 1, sh);
    for (let gy = sy + 8; gy < sy + sh; gy += 12) ctx.fillRect(sx, gy, sw, 1);
    ctx.strokeStyle = 'rgba(12, 32, 12, 0.22)';
    ctx.lineWidth = 4;
    ctx.strokeRect(sx + 2, sy + 2, sw - 4, sh - 4);
    ctx.strokeStyle = pal.lcd3;
    ctx.lineWidth = 2;
    ctx.strokeRect(sx, sy, sw, sh);

    // Top LSDJ Song/Step Header
    const step = ((this._time * 8) | 0) % 16;
    const hexStep = step.toString(16).toUpperCase().padStart(2, '0');
    ctx.fillStyle = pal.lcd3;
    ctx.fillRect(sx + 6, sy + 6, sw - 12, 22);
    ctx.fillStyle = pal.lcd0;
    ctx.font = `700 12px ${RETRO_FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(`LSDJ v8.9  BPM 132  STEP ${hexStep}/0F`, sx + 14, sy + 21);
    ctx.textAlign = 'right';
    const act1 = this._bass > 0.2 ? '■' : '□';
    const act2 = this._mid > 0.18 ? '■' : '□';
    const act3 = this._energy > 0.16 ? '■' : '□';
    const act4 = this._high > 0.16 ? '■' : '□';
    ctx.fillText(`PU1:${act1} PU2:${act2} WAV:${act3} NOI:${act4}`, sx + sw - 14, sy + 21);

    // Upper Half: 4 APU Live Pixel Oscilloscopes
    const chNames = ['PU1 SQ50', 'PU2 SQ25', 'WAV 4BIT', 'NOI LFSR'];
    const chVals = [this._bass, this._mid, this._energy, this._high];
    const scopeW = (sw - 36) / 4;
    const scopeY = sy + 36;
    const scopeH = 128;
    for (let c = 0; c < 4; c++) {
      const cx = sx + 12 + c * (scopeW + 4);
      ctx.fillStyle = pal.lcd1;
      ctx.fillRect(cx, scopeY, scopeW, scopeH);
      ctx.strokeStyle = pal.lcd2;
      ctx.lineWidth = 1;
      ctx.strokeRect(cx, scopeY, scopeW, scopeH);

      // Quantized stepped LCD waveform from _wave96 (with 2px DMG-01 TN LCD depth shadow)
      const midY = scopeY + scopeH * 0.48;
      const ampMax = scopeH * 0.34 * (0.45 + Math.min(1, chVals[c] * 1.4) * 0.75);
      const cols = 20;
      const segW = Math.floor((scopeW - 8) / cols);
      ctx.fillStyle = pal.lcd2;
      for (let k = 0; k < cols; k++) {
        const wIdx = (c * 24 + Math.floor((k / cols) * 24)) % 96;
        const sample = this._wave96[wIdx] || 0;
        const qy = Math.round((midY - sample * ampMax) / 3) * 3;
        const clampedY = Math.max(scopeY + 18, Math.min(scopeY + scopeH - 26, qy));
        ctx.fillRect(cx + 6 + k * segW, clampedY + 2, Math.max(2, segW - 1), 4);
      }
      ctx.fillStyle = pal.lcd3;
      for (let k = 0; k < cols; k++) {
        const wIdx = (c * 24 + Math.floor((k / cols) * 24)) % 96;
        const sample = this._wave96[wIdx] || 0;
        const qy = Math.round((midY - sample * ampMax) / 3) * 3;
        const clampedY = Math.max(scopeY + 18, Math.min(scopeY + scopeH - 26, qy));
        ctx.fillRect(cx + 4 + k * segW, clampedY, Math.max(2, segW - 1), 4);
      }

      // Channel Meter Bar & Label
      const meterFill = Math.min(1, chVals[c] * 1.25);
      ctx.fillStyle = pal.lcd2;
      ctx.fillRect(cx + 6, scopeY + scopeH - 18, scopeW - 12, 6);
      ctx.fillStyle = pal.lcd3;
      ctx.fillRect(cx + 6, scopeY + scopeH - 18, (scopeW - 12) * meterFill, 6);
      ctx.font = `700 10px ${RETRO_FONT_MONO}`;
      ctx.textAlign = 'center';
      ctx.fillText(chNames[c], cx + scopeW * 0.5, scopeY + 13);
    }

    // Lower Half: 16-Band Dot-Matrix Stacked LCD RTA + Falling Peak Caps
    const specY = sy + 174;
    const specH = sh - 184;
    const bands = 16;
    const bGap = 5;
    const bW = (sw - 24 - (bands - 1) * bGap) / bands;
    const cells = 12;
    const cellH = (specH - 20) / cells;
    for (let i = 0; i < bands; i++) {
      const idx = i * 4;
      const val = Math.min(1, (this._spec64[idx] || 0) * 1.15);
      const pk = Math.min(1, (this._peak64[idx] || 0) * 1.15);
      const bx0 = sx + 12 + i * (bW + bGap);
      const lit = Math.round(val * cells);
      const pkCell = Math.min(cells - 1, Math.max(0, Math.round(pk * cells) - 1));
      for (let r = 0; r < cells; r++) {
        const cy = specY + specH - 16 - (r + 1) * cellH;
        const isLit = r < lit || (r === pkCell && pk > 0.04);
        if (isLit) {
          ctx.fillStyle = 'rgba(15, 56, 15, 0.22)';
          ctx.fillRect(bx0 + 2, cy + 3, bW, Math.max(2, cellH - 2));
        }
        if (r < lit) {
          ctx.fillStyle = r > 8 ? pal.lcd3 : pal.lcd2;
        } else if (r === pkCell && pk > 0.04) {
          ctx.fillStyle = pal.lcd3;
        } else {
          ctx.fillStyle = pal.lcd1;
        }
        ctx.fillRect(bx0, cy + 1, bW, Math.max(2, cellH - 2));
      }
    }

    ctx.restore();

    this._drawCornerCaption(ctx, 'NINTENDO GAME BOY DMG-01 · LSDJ TRACKER', '4-CHANNEL CHIPTUNE APU  ·  DOT-MATRIX LCD', ac);
    this._drawBottomPills(ctx, w, h, RETRO_DMG_PALS, this.dmgPal, 'dmgPal', ac);
  }

  /* 6. SILICON GRAPHICS INDIGO² IRIX 5.3 OPENGL MESH */
  _drawSgiIrix(ctx, w, h) {
    const pal = RETRO_SGI_PALS[this.sgiPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.mesh;
    ctx.fillStyle = pal.desk;
    ctx.fillRect(0, 0, w, h);
    if (ambientBackdrop.enabled) {
      ctx.save();
      ctx.globalAlpha = 0.55;
      ambientBackdrop.render(ctx, w, h, this._energy, this._dt);
      ctx.restore();
    }

    const winW = Math.min(780, w * 0.82);
    const winH = Math.min(420, h * 0.66);
    const wx = w * 0.5 - winW * 0.5;
    const wy = h * 0.46 - winH * 0.5;

    ctx.fillStyle = pal.win;
    ctx.fillRect(wx, wy, winW, winH);
    ctx.fillStyle = pal.title;
    ctx.fillRect(wx + 4, wy + 4, winW - 8, 26);
    ctx.font = `700 11px ${RETRO_FONT_UI}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('IRIS Audio Showcase — OpenGL 1.0', wx + 14, wy + 21);

    // Viewport Canvas Inside Motif Window
    const vx = wx + 12, vy = wy + 38, vw = winW - 24, vh = winH - 50;
    ctx.fillStyle = '#060912';
    ctx.fillRect(vx, vy, vw, vh);

    // 3D-Projected Rotating Torus Wireframe Mesh
    const cx = vx + vw * 0.5, cy = vy + vh * 0.5;
    const R = Math.min(vw, vh) * 0.28;
    const r = R * (0.36 + this._bass * 0.22);
    ctx.strokeStyle = ac;
    ctx.lineWidth = 1.3;
    for (let u = 0; u < 18; u++) {
      const phi = (u / 18) * Math.PI * 2 + this._time * 0.5;
      ctx.beginPath();
      for (let v = 0; v <= 16; v++) {
        const th = (v / 16) * Math.PI * 2;
        const amp = 1 + this._spec64[(u * 3) % 64] * 0.35;
        const x3 = (R + r * amp * Math.cos(th)) * Math.cos(phi);
        const y3 = (R + r * amp * Math.cos(th)) * Math.sin(phi) * 0.62 + r * amp * Math.sin(th) * 0.72;
        if (v === 0) ctx.moveTo(cx + x3, cy + y3); else ctx.lineTo(cx + x3, cy + y3);
      }
      ctx.stroke();
    }

    this._drawCornerCaption(ctx, 'SILICON GRAPHICS INDIGO² · IRIX 5.3 OPENGL', '4DWM MOTIF WORKSTATION  ·  3D TORUS SPECTRAL MESH', ac);
    this._drawBottomPills(ctx, w, h, RETRO_SGI_PALS, this.sgiPal, 'sgiPal', ac);
  }
}
