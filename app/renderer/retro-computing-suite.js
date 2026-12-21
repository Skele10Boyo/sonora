// Sonora — Sony Retro Computing & Broadcast Workstation Suite
// 6 Museum-Grade 1:1 Sony Hardware Visualizers (preserving existing preset IDs):
//   1. retro-amiga-boing  : Sony VAIO PCG-505 & PCV-MX3 (1998) — Magnesium-Violet Laptop & SonicStage Analyzer
//   2. retro-c64-sid      : Sony MSX2 HitBit HB-F1XD (1986) — Trinitron Monitor & YM2413 FM / PSG Tracker
//   3. retro-atari-vector : Sony PVM-20M4U Trinitron (1995) — Broadcast CRT Aperture Grille & Vector XY Scope
//   4. retro-ibm-cga      : Sony NEWS NWS-3860 (1989) — MIPS RISC UNIX Workstation & NEWS-OS FFT Terminal
//   5. retro-gameboy-lsdj : Sony PlayStation SCPH-1001 (1994) — CD-DA SoundScope & 24-Voice SPU Console
//   6. retro-sgi-irix     : Sony Qualia & Hi-MD MZ-RH1 (2004) — Titanium OLED Mastering Deck & Acoustic Torus

import { ambientBackdrop } from './ambient-backdrop.js';
import {
  computeAdaptiveDeckRect,
  drawChassisShadow,
  drawMachinedChassis,
  drawOpticalGlassOverlay,
  drawPlayStationLogo,
  drawSonyLogo,
  getSurfacePattern,
} from './brand-emblems.js';

const RETRO_FONT_MONO = '"JetBrains Mono", "SF Mono", "Cascadia Mono", Consolas, monospace';
const RETRO_FONT_UI = '"Inter", "SF Pro Display", system-ui, sans-serif';

const SONY_VAIO_PALS = [
  { name: 'PCG-505 VIOLET', shellA: '#6c6882', shellB: '#48455c', accent: '#9d8df1', lcdBg: '#0b1020', barA: '#38bdf8', barB: '#a78bfa' },
  { name: 'PCV-MX3 SILVER', shellA: '#c4c9d4', shellB: '#8e95a3', accent: '#38bdf8', lcdBg: '#07121c', barA: '#22d3ee', barB: '#60a5fa' },
  { name: 'VAIO U1 TITANIUM', shellA: '#7a7e86', shellB: '#4e525b', accent: '#f59e0b', lcdBg: '#0d0c14', barA: '#fbbf24', barB: '#f97316' },
];

const SONY_MSX_PALS = [
  { name: 'HB-F1XD HITBIT', crtBg: '#10184a', border: '#1d2b6c', text: '#f1f5f9', cyan: '#38e8ff', red: '#ef4444', gold: '#fbbf24' },
  { name: 'HB-G900P PRO', crtBg: '#0d1e1c', border: '#173832', text: '#d1fae5', cyan: '#34d399', red: '#f97316', gold: '#fde047' },
  { name: 'HB-F900 AMBER', crtBg: '#1a1106', border: '#35220b', text: '#fef3c7', cyan: '#fbbf24', red: '#fb923c', gold: '#fde68a' },
];

const SONY_PVM_PALS = [
  { name: 'SMPTE PHOSPHOR', bg: '#05080d', trace: '#38e8ff', grid: 'rgba(148,163,184,0.22)', tally: '#ef4444', bar: '#4ade80' },
  { name: 'P31 GREEN CRT', bg: '#030a05', trace: '#4ade80', grid: 'rgba(74,222,128,0.20)', tally: '#22c55e', bar: '#86efac' },
  { name: 'D65 AMBER CAL', bg: '#0a0703', trace: '#fbbf24', grid: 'rgba(251,191,36,0.20)', tally: '#f97316', bar: '#fde047' },
];

const SONY_NEWS_PALS = [
  { name: 'NEWS-OS 4.2R', desk: '#1e2c3a', winBg: '#d8dee6', title: '#1a365d', termBg: '#081018', fg: '#5eead4', hi: '#fbbf24' },
  { name: 'NWS-3860 AMBER', desk: '#211c18', winBg: '#d4cdc2', title: '#4a2c10', termBg: '#0d0904', fg: '#ffb000', hi: '#fef08a' },
  { name: 'X11 MONOCHROME', desk: '#262b30', winBg: '#cbd5e1', title: '#1e293b', termBg: '#090b0f', fg: '#e2e8f0', hi: '#38bdf8' },
];

const SONY_PS1_PALS = [
  { name: 'SCPH-1001 GRAY', bg: '#050611', ringA: '#38bdf8', ringB: '#c084fc', ringC: '#facc15', accent: '#38bdf8' },
  { name: 'NET YAROZE BLK', bg: '#06070a', ringA: '#22d3ee', ringB: '#34d399', ringC: '#f43f5e', accent: '#22d3ee' },
  { name: 'SCPH-5501 NEON', bg: '#090512', ringA: '#f472b6', ringB: '#818cf8', ringC: '#38bdf8', accent: '#f472b6' },
];

const SONY_QUALIA_PALS = [
  { name: 'MZ-RH1 OLED', bodyA: '#24272e', bodyB: '#121418', oled: '#60d6ff', accent: '#38bdf8', gold: '#d4af37' },
  { name: 'QUALIA 017 AG', bodyA: '#c9cdd6', bodyB: '#8c929f', oled: '#22d3ee', accent: '#0ea5e9', gold: '#b8942a' },
  { name: 'ES CHAMPAGNE', bodyA: '#cfc3ab', bodyB: '#91846b', oled: '#fbbf24', accent: '#f59e0b', gold: '#eab308' },
];

function drawVaioEmblem(ctx, x, y, h, color = '#e2e8f0') {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.5, h * 0.14);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Signature VAIO analog sine-wave "VA" + binary "10"
  const w = h * 3.1;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.16);
  ctx.bezierCurveTo(w * 0.12, h * 0.16, w * 0.14, h * 0.90, w * 0.25, h * 0.90);
  ctx.bezierCurveTo(w * 0.36, h * 0.90, w * 0.38, h * 0.16, w * 0.49, h * 0.16);
  ctx.bezierCurveTo(w * 0.60, h * 0.16, w * 0.62, h * 0.90, w * 0.71, h * 0.90);
  ctx.stroke();
  // Binary "I"
  ctx.beginPath();
  ctx.moveTo(w * 0.80, h * 0.28);
  ctx.lineTo(w * 0.80, h * 0.88);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(w * 0.80, h * 0.12, h * 0.08, 0, Math.PI * 2);
  ctx.fill();
  // Binary "O"
  ctx.beginPath();
  ctx.ellipse(w * 0.98, h * 0.56, h * 0.28, h * 0.34, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}


export class RetroComputingSuiteEngine {
  constructor() {
    this.isLight = false;
    this.accentColor = null;
    this.onAction = null;
    this.showEqLine = true;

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
    this._waveR96 = new Float32Array(96);
    this._energy = 0;
    this._bass = 0;
    this._mid = 0;
    this._high = 0;
    this._balance = 0;
    this._corr = 1;
    this._discAngle = 0;
  }

  reset() {
    this._spec64.fill(0);
    this._peak64.fill(0);
    this._wave96.fill(0);
    this._waveR96.fill(0);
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
          case 'amigaPal': this.amigaPal = h.param % SONY_VAIO_PALS.length; this.onAction?.('toast', `Sony VAIO: ${SONY_VAIO_PALS[this.amigaPal].name}`); return true;
          case 'c64Pal':   this.c64Pal = h.param % SONY_MSX_PALS.length; this.onAction?.('toast', `Sony MSX2: ${SONY_MSX_PALS[this.c64Pal].name}`); return true;
          case 'vecPal':   this.vecPal = h.param % SONY_PVM_PALS.length; this.onAction?.('toast', `Sony PVM-20M4U: ${SONY_PVM_PALS[this.vecPal].name}`); return true;
          case 'ibmPal':   this.ibmPal = h.param % SONY_NEWS_PALS.length; this.onAction?.('toast', `Sony NEWS: ${SONY_NEWS_PALS[this.ibmPal].name}`); return true;
          case 'dmgPal':   this.dmgPal = h.param % SONY_PS1_PALS.length; this.onAction?.('toast', `Sony PlayStation: ${SONY_PS1_PALS[this.dmgPal].name}`); return true;
          case 'sgiPal':   this.sgiPal = h.param % SONY_QUALIA_PALS.length; this.onAction?.('toast', `Sony Qualia: ${SONY_QUALIA_PALS[this.sgiPal].name}`); return true;
        }
      }
    }
    return false;
  }

  _updateAudio(data) {
    const silent = !data || (data.rmsLin || 0) <= 0.00012;
    const dec = Math.exp(-this._dt * 26);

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
        const wL = this._wave96[i] * dec;
        const wR = this._waveR96[i] * dec;
        this._wave96[i] = Math.abs(wL) < 0.0015 ? 0 : wL;
        this._waveR96[i] = Math.abs(wR) < 0.0015 ? 0 : wR;
      }
      return;
    }

    const att = 1 - Math.exp(-this._dt * 34);
    const rel = 1 - Math.exp(-this._dt * 18);
    const eTgt = Math.min(1, (data.rmsLin || 0) * 3.8);
    this._energy += (eTgt - this._energy) * (eTgt > this._energy ? att : rel);
    this._bass += ((data.bass || 0) - this._bass) * att;
    this._mid += ((data.mid || 0) - this._mid) * att;
    this._high += ((data.high || 0) - this._high) * att;
    this._balance += ((data.lrBalance || 0) - this._balance) * (1 - Math.exp(-this._dt * 10));
    this._corr += ((data.corr ?? 1) - this._corr) * (1 - Math.exp(-this._dt * 10));
    this._discAngle += this._dt * (2.6 + this._energy * 3.8);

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
  }

  _drawModeSelectorKeys(ctx, cx, y, list, activeIdx, action, accentHex) {
    const keyW = 132;
    const keyH = 22;
    const gap = 8;
    const totalW = list.length * keyW + (list.length - 1) * gap;
    const startX = cx - totalW * 0.5;
    ctx.font = `700 8.5px ${RETRO_FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < list.length; i++) {
      const px = startX + i * (keyW + gap);
      const lit = i === activeIdx;
      this._addHit(px, y, keyW, keyH, action, i);
      ctx.fillStyle = lit ? 'rgba(20, 26, 38, 0.96)' : 'rgba(10, 14, 22, 0.82)';
      ctx.beginPath();
      ctx.roundRect(px, y, keyW, keyH, 4);
      ctx.fill();
      ctx.strokeStyle = lit ? accentHex : 'rgba(148, 163, 184, 0.24)';
      ctx.lineWidth = lit ? 1.4 : 1;
      ctx.stroke();
      // Tiny Sony status LED dot
      ctx.fillStyle = lit ? accentHex : 'rgba(148, 163, 184, 0.28)';
      ctx.beginPath();
      ctx.arc(px + 10, y + keyH * 0.5, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = lit ? '#f8fafc' : 'rgba(203, 213, 225, 0.78)';
      ctx.fillText(list[i].name, px + keyW * 0.5 + 5, y + keyH * 0.5 + 0.5);
    }
    ctx.textBaseline = 'alphabetic';
  }

  _drawApertureGrille(ctx, x, y, w, h, alpha = 0.08) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    // Vertical Sony Trinitron aperture grille phosphor stripes
    ctx.fillStyle = `rgba(0, 0, 0, ${alpha.toFixed(3)})`;
    for (let gx = x; gx < x + w; gx += 3) {
      ctx.fillRect(gx, y, 1, h);
    }
    // Authentic horizontal scanlines
    ctx.fillStyle = `rgba(0, 0, 0, ${(alpha * 1.15).toFixed(3)})`;
    for (let gy = y; gy < y + h; gy += 4) {
      ctx.fillRect(x, gy, w, 1);
    }
    // Signature Trinitron dual horizontal tungsten damper wires at 1/3 and 2/3 height
    ctx.fillStyle = 'rgba(0, 0, 0, 0.26)';
    ctx.fillRect(x, Math.round(y + h * 0.333), w, 1);
    ctx.fillRect(x, Math.round(y + h * 0.666), w, 1);
    ctx.restore();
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
      case 'retro-amiga-boing':  this._drawSonyVaio(ctx, w, h, trackTitle); break;
      case 'retro-c64-sid':      this._drawSonyMsx2(ctx, w, h, trackTitle); break;
      case 'retro-atari-vector': this._drawSonyPvmTrinitron(ctx, w, h, trackTitle); break;
      case 'retro-ibm-cga':      this._drawSonyNewsUnix(ctx, w, h, trackTitle); break;
      case 'retro-gameboy-lsdj': this._drawSonyPlayStation(ctx, w, h, trackTitle); break;
      case 'retro-sgi-irix':     this._drawSonyQualiaHiMD(ctx, w, h, trackTitle); break;
      default:                   this._drawSonyVaio(ctx, w, h, trackTitle); break;
    }
  }

  /* 1. SONY VAIO PCG-505 & PCV-MX3 (1998) — Magnesium-Violet Laptop & SonicStage Analyzer */
  _drawSonyVaio(ctx, w, h, trackTitle) {
    const pal = SONY_VAIO_PALS[this.amigaPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.accent;
    ambientBackdrop.render(ctx, w, h, this._energy, this._dt);

    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 1.92, maxHeightRatio: 0.80 });
    const lidH = rh * 0.72;
    const baseH = rh * 0.25;
    const baseY = ry + lidH + rh * 0.03;

    // Cast shadow beneath magnesium laptop shell
    drawChassisShadow(ctx, rx, ry, rw, lidH, 12);

    // Magnesium-alloy display lid (signature VAIO violet-silver anodized finish)
    const lidGrad = this._lgrad(ctx, 'vaio_lid', rx, ry, rx, ry + lidH, [0, pal.shellA, 0.55, pal.shellB, 1, '#2c293a']);
    ctx.fillStyle = lidGrad;
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, lidH, 12);
    ctx.fill();
    const brushed = getSurfacePattern(ctx, 'brushed-silver');
    if (brushed) {
      ctx.save();
      ctx.beginPath(); ctx.roundRect(rx, ry, rw, lidH, 12); ctx.clip();
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = brushed;
      ctx.fillRect(rx, ry, rw, lidH);
      ctx.restore();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.24)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect(rx + 0.5, ry + 0.5, rw - 1, lidH - 1, 12); ctx.stroke();

    // Rubber bumper pads on bezel corners
    ctx.fillStyle = '#181822';
    for (const bx of [rx + 18, rx + rw - 18]) {
      for (const by of [ry + 14, ry + lidH - 14]) {
        ctx.beginPath(); ctx.roundRect(bx - 5, by - 2.5, 10, 5, 2); ctx.fill();
      }
    }

    // Inner dark bezel + 10.4" TFT Active Matrix LCD
    const sx = rx + rw * 0.055;
    const sy = ry + lidH * 0.095;
    const sw = rw * 0.89;
    const sh = lidH * 0.78;
    ctx.fillStyle = '#090b12';
    ctx.beginPath(); ctx.roundRect(sx - 5, sy - 5, sw + 10, sh + 10, 5); ctx.fill();
    ctx.fillStyle = pal.lcdBg;
    ctx.fillRect(sx, sy, sw, sh);

    // Windows 98 / SonicStage 1.5 titlebar inside TFT LCD
    const tbH = Math.max(20, sh * 0.095);
    const tbGrad = this._lgrad(ctx, 'vaio_tb', sx, sy, sx + sw, sy, [0, '#1e2b58', 0.65, '#4b3b7c', 1, '#7c62b8']);
    ctx.fillStyle = tbGrad;
    ctx.fillRect(sx, sy, sw, tbH);
    ctx.font = `700 ${Math.max(9.5, tbH * 0.46)}px ${RETRO_FONT_UI}`;
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'left';
    ctx.fillText('SONY SonicStage DSP · OpenMG ATRAC3 292 kbps', sx + 10, sy + tbH * 0.68);
    ctx.font = `600 ${Math.max(8.5, tbH * 0.4)}px ${RETRO_FONT_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(`PCG-505G · 44.1 kHz · ${(trackTitle || 'LIVE INPUT').slice(0, 26).toUpperCase()}`, sx + sw - 10, sy + tbH * 0.68);

    // Split TFT workspace: Left 32-band segmented SonicStage analyzer, Right JogDial & ATRAC telemetry
    const bodyY = sy + tbH + 10;
    const bodyH = sh - tbH - 20;
    const specW = sw * 0.68;
    const rightX = sx + specW + 14;
    const rightW = sw - specW - 24;

    // Analyzer well
    ctx.fillStyle = '#050811';
    ctx.beginPath(); ctx.roundRect(sx + 10, bodyY, specW - 6, bodyH, 4); ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Subtle dB grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    for (let g = 1; g < 5; g++) {
      const gy = bodyY + (bodyH / 5) * g;
      ctx.beginPath(); ctx.moveTo(sx + 12, gy); ctx.lineTo(sx + specW + 2, gy); ctx.stroke();
    }

    // 32 segmented crystal-blue/violet VAIO bars
    const bars = 32;
    const bAreaX = sx + 18;
    const bAreaW = specW - 22;
    const bStep = bAreaW / bars;
    const segCount = 16;
    const segGap = 2;
    const segH = (bodyH - 28) / segCount;
    for (let i = 0; i < bars; i++) {
      const v = this._spec64[i * 2];
      const pk = this._peak64[i * 2];
      const litSegs = Math.round(v * segCount);
      const bx = bAreaX + i * bStep + 1;
      const bw = Math.max(3, bStep - 3);
      for (let s = 0; s < segCount; s++) {
        const sySeg = bodyY + bodyH - 18 - (s + 1) * segH;
        if (s < litSegs) {
          ctx.fillStyle = s > 12 ? '#f472b6' : (s > 8 ? pal.barB : pal.barA);
        } else {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.06)';
        }
        ctx.fillRect(bx, sySeg, bw, Math.max(2, segH - segGap));
      }
      if (pk > 0.02) {
        const py = bodyY + bodyH - 18 - pk * (bodyH - 28);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(bx, py, bw, 2);
      }
    }

    // Optional oscilloscope waveform overlay (honors showEqLine!)
    if (this.showEqLine !== false) {
      ctx.beginPath();
      const midY = bodyY + bodyH * 0.45;
      for (let i = 0; i < 96; i++) {
        const wx = bAreaX + (i / 95) * bAreaW;
        const wy = midY - this._wave96[i] * bodyH * 0.28;
        if (i === 0) ctx.moveTo(wx, wy); else ctx.lineTo(wx, wy);
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Frequency scale along bottom of analyzer
    ctx.font = `600 8px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = 'rgba(148,163,184,0.75)';
    ctx.textAlign = 'center';
    const freqs = ['32', '64', '125', '250', '500', '1K', '2K', '4K', '8K', '16K'];
    for (let i = 0; i < freqs.length; i++) {
      ctx.fillText(freqs[i], bAreaX + ((i + 0.5) / freqs.length) * bAreaW, bodyY + bodyH - 5);
    }

    // Right panel: SonicStage Jog Dial Ring + Stereo VU + MiniDisc Transfer readout
    ctx.fillStyle = '#070b15';
    ctx.beginPath(); ctx.roundRect(rightX, bodyY, rightW, bodyH, 4); ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
    ctx.stroke();

    const jCx = rightX + rightW * 0.5;
    const jCy = bodyY + bodyH * 0.38;
    const jR = Math.min(rightW * 0.34, bodyH * 0.28);
    // Metallic rotary Jog Dial disc
    const jGrad = ctx.createRadialGradient(jCx - jR * 0.3, jCy - jR * 0.3, jR * 0.1, jCx, jCy, jR);
    jGrad.addColorStop(0, '#e2e8f0');
    jGrad.addColorStop(0.55, '#64748b');
    jGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = jGrad;
    ctx.beginPath(); ctx.arc(jCx, jCy, jR, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = ac;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(jCx, jCy, jR + 5, -Math.PI * 0.5, -Math.PI * 0.5 + this._energy * Math.PI * 2);
    ctx.stroke();
    ctx.font = `700 8.5px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.fillText('JOG DIAL', jCx, jCy + 3);

    // Stereo L/R peak bars below Jog Dial
    const vuY = bodyY + bodyH * 0.72;
    const vuW = rightW - 24;
    const lLvl = Math.min(1, this._energy * (1 - Math.max(0, this._balance) * 0.5) * 1.25);
    const rLvl = Math.min(1, this._energy * (1 - Math.max(0, -this._balance) * 0.5) * 1.25);
    for (let ch = 0; ch < 2; ch++) {
      const cy = vuY + ch * 16;
      const lv = ch === 0 ? lLvl : rLvl;
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(rightX + 18, cy, vuW - 8, 8);
      ctx.fillStyle = ch === 0 ? pal.barA : pal.barB;
      ctx.fillRect(rightX + 18, cy, (vuW - 8) * lv, 8);
      ctx.font = `700 8px ${RETRO_FONT_MONO}`;
      ctx.fillStyle = '#cbd5e1';
      ctx.textAlign = 'left';
      ctx.fillText(ch === 0 ? 'L' : 'R', rightX + 8, cy + 7.5);
    }

    ctx.font = `600 8px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.fillText(`i.LINK IEEE-1394 · 10.4 IN TFT`, jCx, bodyY + bodyH - 8);

    // Anti-glare LCD overlay
    drawOpticalGlassOverlay(ctx, sx, sy, sw, sh, 2, 0.06);

    // Authentic SONY & VAIO emblems centered on lower lid bezel
    drawSonyLogo(ctx, rx + rw * 0.5 - 14, ry + lidH - 11, 11.5, { finish: 'white', align: 'right' });
    drawVaioEmblem(ctx, rx + rw * 0.5 + 10, ry + lidH - 22, 13.5, '#e2e8f0');

    // Cylindrical barrel hinge + ultra-thin magnesium keyboard deck
    ctx.fillStyle = '#282636';
    ctx.beginPath(); ctx.roundRect(rx + rw * 0.08, ry + lidH - 2, rw * 0.84, 12, 6); ctx.fill();
    // Green power / amber HDD status LEDs on hinge
    ctx.fillStyle = '#22c55e';
    ctx.beginPath(); ctx.arc(rx + rw * 0.14, ry + lidH + 4, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = this._energy > 0.18 ? '#f59e0b' : '#422006';
    ctx.beginPath(); ctx.arc(rx + rw * 0.17, ry + lidH + 4, 2.5, 0, Math.PI * 2); ctx.fill();

    // Magnesium keyboard palmrest base
    const baseGrad = this._lgrad(ctx, 'vaio_base', rx, baseY, rx, baseY + baseH, [0, pal.shellA, 0.5, pal.shellB, 1, '#2b2838']);
    ctx.fillStyle = baseGrad;
    ctx.beginPath(); ctx.roundRect(rx - rw * 0.015, baseY, rw * 1.03, baseH, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Recessed matte-black VAIO chiclet keyboard rows
    const kbX = rx + rw * 0.05;
    const kbY = baseY + baseH * 0.12;
    const kbW = rw * 0.90;
    const kbH = baseH * 0.44;
    ctx.fillStyle = '#15161e';
    ctx.beginPath(); ctx.roundRect(kbX, kbY, kbW, kbH, 4); ctx.fill();
    const rows = 4, cols = 15;
    const kw = (kbW - 14) / cols;
    const kh = (kbH - 10) / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const activeKey = this._spec64[(c * 4 + r) % 64] > 0.55;
        ctx.fillStyle = activeKey ? ac : '#282b38';
        ctx.fillRect(kbX + 7 + c * kw + 1, kbY + 5 + r * kh + 1, kw - 2.5, kh - 2.5);
      }
    }

    // Signature recessed VAIO touchpad & purple mouse buttons
    const tpW = rw * 0.18;
    const tpH = baseH * 0.30;
    const tpX = rx + rw * 0.5 - tpW * 0.5;
    const tpY = baseY + baseH * 0.62;
    ctx.fillStyle = '#2d2b3b';
    ctx.beginPath(); ctx.roundRect(tpX, tpY, tpW, tpH, 4); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.stroke();
    // Engraved VAIO stamp on palmrest right
    ctx.font = `700 8.5px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = 'rgba(241,245,249,0.58)';
    ctx.textAlign = 'right';
    ctx.fillText('PCG-505 SUPERSLIM · 0.94 IN PROFILE', rx + rw * 0.94, baseY + baseH * 0.80);

    this._drawModeSelectorKeys(ctx, w * 0.5, Math.min(h - 32, baseY + baseH + 16), SONY_VAIO_PALS, this.amigaPal, 'amigaPal', ac);
  }

  /* 2. SONY MSX2 HITBIT HB-F1XD (1986) — Trinitron Display + YM2413 OPLL FM & PSG Tracker */
  _drawSonyMsx2(ctx, w, h, trackTitle) {
    const pal = SONY_MSX_PALS[this.c64Pal];
    const ac = this.accentColor ? this.accentColor.hex : pal.cyan;
    ambientBackdrop.render(ctx, w, h, this._energy, this._dt);

    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 1.88, maxHeightRatio: 0.80 });
    drawChassisShadow(ctx, rx, ry, rw, rh, 10);

    // Classic 1986 Sony graphite-black ABS console housing with crimson HitBit pinstripe
    drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: 'obsidian', screws: false, radius: 10 });
    ctx.fillStyle = pal.red;
    ctx.fillRect(rx + 18, ry + 42, rw - 36, 2.5);

    // Header badge: SONY serif + MSX2 HitBit HB-F1XD
    const sW = drawSonyLogo(ctx, rx + 24, ry + 27, 14.5, { finish: 'white', align: 'left' }) || 83;
    const msxX = rx + 24 + Math.ceil(sW) + 12;
    ctx.font = `800 13px ${RETRO_FONT_UI}`;
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'left';
    ctx.fillText('MSX2', msxX, ry + 28);
    const msxW = ctx.measureText('MSX2').width;
    ctx.font = `700 10px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = pal.red;
    ctx.fillText('HitBit HB-F1XD', msxX + Math.ceil(msxW) + 10, ry + 28);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('V9938 VDP · YM2413 FM + AY-3-8910 PSG', rx + rw - 24, ry + 28);

    // Left 72%: Recessed Sony KV-14CP1 Trinitron CRT Monitor Screen
    const crtX = rx + 22;
    const crtY = ry + 56;
    const crtW = rw * 0.69;
    const crtH = rh - 82;
    ctx.fillStyle = '#090b10';
    ctx.beginPath(); ctx.roundRect(crtX - 4, crtY - 4, crtW + 8, crtH + 8, 8); ctx.fill();
    ctx.fillStyle = pal.border;
    ctx.beginPath(); ctx.roundRect(crtX, crtY, crtW, crtH, 6); ctx.fill();

    const innerX = crtX + 14;
    const innerY = crtY + 14;
    const innerW = crtW - 28;
    const innerH = crtH - 28;
    ctx.fillStyle = pal.crtBg;
    ctx.fillRect(innerX, innerY, innerW, innerH);

    // MSX-BASIC 2.0 header block
    ctx.font = `700 ${Math.max(10, innerH * 0.036)}px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = pal.text;
    ctx.textAlign = 'left';
    ctx.fillText('MSX BASIC version 2.0 — SONY CORPORATION 1986', innerX + 12, innerY + 22);
    ctx.fillStyle = ac;
    ctx.fillText(`MUSIC MODULE: OPLL 9-CH FM · ${(trackTitle || 'LIVE AUDIO').slice(0, 22).toUpperCase()}`, innerX + 12, innerY + 40);

    // 16-column crisp MSX V9938 VRAM spectrum blocks
    const specTop = innerY + 56;
    const specH = innerH * 0.50;
    const cols = 16;
    const cw = (innerW - 24) / cols;
    for (let i = 0; i < cols; i++) {
      const v = this._spec64[i * 4];
      const blocks = Math.round(v * 12);
      const bx = innerX + 12 + i * cw + 3;
      const bw = Math.max(4, cw - 6);
      const bh = (specH - 12) / 12;
      for (let b = 0; b < 12; b++) {
        const by = specTop + specH - (b + 1) * bh;
        ctx.fillStyle = b < blocks ? (b >= 10 ? pal.red : b >= 7 ? pal.gold : ac) : 'rgba(255,255,255,0.06)';
        ctx.fillRect(bx, by, bw, Math.max(2, bh - 2));
      }
    }

    // 3-Channel PSG (A / B / C) oscilloscope strips below bars
    const chTop = specTop + specH + 14;
    const chH = (innerY + innerH - chTop - 10) / 3;
    const chLabels = ['PSG-A BASS', 'PSG-B MID ', 'FM-OPLL HI'];
    const chCols = [pal.cyan, pal.gold, pal.red];
    const chAmps = [this._bass, this._mid, this._high];
    for (let c = 0; c < 3; c++) {
      const cy = chTop + c * chH;
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.fillRect(innerX + 10, cy, innerW - 20, chH - 5);
      ctx.font = `700 9px ${RETRO_FONT_MONO}`;
      ctx.fillStyle = chCols[c];
      ctx.textAlign = 'left';
      ctx.fillText(chLabels[c], innerX + 16, cy + (chH - 5) * 0.62);
      if (this.showEqLine !== false) {
        ctx.beginPath();
        const wx0 = innerX + 94;
        const wxW = innerW - 114;
        const midY = cy + (chH - 5) * 0.5;
        for (let i = 0; i < 64; i++) {
          const x = wx0 + (i / 63) * wxW;
          const sample = c === 0
            ? Math.sin(i * 0.25 + this._time * 9) * chAmps[c]
            : this._wave96[(i + c * 11) % 96] * (0.65 + chAmps[c] * 1.1);
          const y = midY - Math.max(-1, Math.min(1, sample)) * (chH * 0.36);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = chCols[c];
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }

    this._drawApertureGrille(ctx, crtX, crtY, crtW, crtH, 0.11);
    drawOpticalGlassOverlay(ctx, crtX, crtY, crtW, crtH, 6, 0.08);

    // Right 27%: Physical Sony HB-F1XD Cartridge Slots + 3.5" Micro Floppy Drive + Red Cursors
    const pX = crtX + crtW + 18;
    const pW = rx + rw - pX - 22;
    ctx.fillStyle = '#141720';
    ctx.beginPath(); ctx.roundRect(pX, crtY, pW, crtH, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.stroke();

    // Dual ROM Cartridge Slots
    for (let s = 0; s < 2; s++) {
      const sy = crtY + 18 + s * 44;
      ctx.fillStyle = '#090b10';
      ctx.beginPath(); ctx.roundRect(pX + 14, sy, pW - 28, 22, 3); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.stroke();
      ctx.font = `700 8px ${RETRO_FONT_MONO}`;
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'left';
      ctx.fillText(s === 0 ? 'SLOT 1 · FM-PAC ROM' : 'SLOT 2 · SCC SOUND', pX + 16, sy - 4);
      // Active cartridge LED
      ctx.fillStyle = this._energy > 0.08 ? pal.red : '#3f1215';
      ctx.beginPath(); ctx.arc(pX + pW - 22, sy - 7, 3, 0, Math.PI * 2); ctx.fill();
    }

    // Iconic Sony 3.5-inch Micro Floppy Drive Bay (invented by Sony!)
    const fdY = crtY + 120;
    const fdH = 66;
    ctx.fillStyle = '#0d1017';
    ctx.beginPath(); ctx.roundRect(pX + 14, fdY, pW - 28, fdH, 4); ctx.fill();
    ctx.fillStyle = '#030406';
    ctx.fillRect(pX + 24, fdY + 24, pW - 48, 8);
    ctx.fillStyle = '#1e2433';
    ctx.fillRect(pX + pW - 50, fdY + 42, 24, 11); // Eject button
    ctx.fillStyle = this._bass > 0.35 ? '#22c55e' : '#143321';
    ctx.fillRect(pX + 26, fdY + 45, 14, 5); // Drive access LED
    ctx.font = `700 8px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'left';
    ctx.fillText('SONY 3.5 IN FDD · 720 KB', pX + 24, fdY + 15);

    // Signature HitBit Red Directional Pad & System Status
    const padCx = pX + pW * 0.5;
    const padCy = crtY + crtH - 68;
    const padR = Math.min(34, pW * 0.24);
    ctx.fillStyle = '#0b0e14';
    ctx.beginPath(); ctx.arc(padCx, padCy, padR + 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = pal.red;
    ctx.beginPath(); ctx.roundRect(padCx - padR * 0.32, padCy - padR, padR * 0.64, padR * 2, 4); ctx.fill();
    ctx.beginPath(); ctx.roundRect(padCx - padR, padCy - padR * 0.32, padR * 2, padR * 0.64, 4); ctx.fill();
    ctx.fillStyle = '#111827';
    ctx.beginPath(); ctx.arc(padCx, padCy, padR * 0.22, 0, Math.PI * 2); ctx.fill();

    ctx.font = `700 8px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.fillText('Z80A · 3.58 MHz · 64K VRAM', padCx, crtY + crtH - 12);

    this._drawModeSelectorKeys(ctx, w * 0.5, Math.min(h - 32, ry + rh + 14), SONY_MSX_PALS, this.c64Pal, 'c64Pal', ac);
  }

  /* 3. SONY PVM-20M4U TRINITRON (1995) — Broadcast CRT Monitor, Aperture Grille & XY Vectorscope */
  _drawSonyPvmTrinitron(ctx, w, h, trackTitle) {
    const pal = SONY_PVM_PALS[this.vecPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.trace;
    ambientBackdrop.render(ctx, w, h, this._energy, this._dt);

    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 1.56, maxHeightRatio: 0.82 });
    drawChassisShadow(ctx, rx, ry, rw, rh, 10);

    // Steel-grey broadcast rack bezel (authentic Sony PVM-20M4U industrial charcoal)
    drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: 'pvm', screws: true, radius: 8 });

    // Top bezel header: SONY serif + TRINITRON + Tally lamp + 800 TVL badge
    const sW = drawSonyLogo(ctx, rx + 26, ry + 24, 13.5, { finish: 'white', align: 'left' }) || 77;
    ctx.font = `italic 700 12px ${RETRO_FONT_UI}`;
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'left';
    ctx.fillText('TRINITRON', rx + 26 + Math.ceil(sW) + 12, ry + 24);
    ctx.font = `700 9px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'right';
    ctx.fillText('PVM-20M4U · 20 IN HR CRT · 800 TVL', rx + rw - 62, ry + 23);
    // Broadcast Tally indicator lamp (illuminates red on active signal)
    ctx.fillStyle = this._energy > 0.05 ? pal.tally : '#3b1010';
    ctx.beginPath(); ctx.roundRect(rx + rw - 48, ry + 14, 22, 11, 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 0.8; ctx.stroke();

    // Recessed curved CRT tube frame
    const ctrlH = Math.max(72, rh * 0.17);
    const tubeX = rx + 24;
    const tubeY = ry + 38;
    const tubeW = rw - 48;
    const tubeH = rh - ctrlH - 52;

    ctx.fillStyle = '#07090e';
    ctx.beginPath(); ctx.roundRect(tubeX - 6, tubeY - 6, tubeW + 12, tubeH + 12, 16); ctx.fill();
    ctx.fillStyle = pal.bg;
    ctx.beginPath(); ctx.roundRect(tubeX, tubeY, tubeW, tubeH, 14); ctx.fill();

    ctx.save();
    ctx.beginPath(); ctx.roundRect(tubeX, tubeY, tubeW, tubeH, 14); ctx.clip();

    // Broadcast graticule split: Left Lissajous XY Vectorscope, Right Dual Waveform / FFT Monitor
    const vCx = tubeX + tubeW * 0.30;
    const vCy = tubeY + tubeH * 0.50;
    const vR = Math.min(tubeW * 0.25, tubeH * 0.41);

    // Vectorscope graticule rings & SMPTE targets (R, Mg, B, Cy, G, Yl)
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    for (const mul of [0.35, 0.70, 1.0]) {
      ctx.beginPath(); ctx.arc(vCx, vCy, vR * mul, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(vCx - vR, vCy); ctx.lineTo(vCx + vR, vCy);
    ctx.moveTo(vCx, vCy - vR); ctx.lineTo(vCx, vCy + vR);
    ctx.stroke();

    const targets = [
      { a: -1.35, t: 'R' }, { a: -0.55, t: 'MG' }, { a: 0.48, t: 'B' },
      { a: 1.78, t: 'CY' }, { a: 2.55, t: 'G' }, { a: -2.62, t: 'YL' },
    ];
    ctx.font = `700 8px ${RETRO_FONT_MONO}`;
    ctx.textAlign = 'center';
    for (const tg of targets) {
      const tx = vCx + Math.cos(tg.a) * vR * 0.80;
      const ty = vCy + Math.sin(tg.a) * vR * 0.80;
      ctx.strokeStyle = 'rgba(203,213,225,0.45)';
      ctx.strokeRect(tx - 5, ty - 5, 10, 10);
      ctx.fillStyle = 'rgba(203,213,225,0.7)';
      ctx.fillText(tg.t, tx, ty - 8);
    }

    // Phosphor XY audio vector Lissajous trace
    ctx.beginPath();
    for (let i = 0; i < 96; i++) {
      const L = this._wave96[i];
      const R = this._waveR96[(i + 6) % 96];
      const x = vCx + (L - R) * 0.65 * vR * (1.2 + this._energy * 0.9);
      const y = vCy - (L + R) * 0.65 * vR * (1.2 + this._energy * 0.9);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = ac;
    ctx.lineWidth = 2.1;
    ctx.stroke();

    // Right side of CRT: Broadcast RGB Parade / Spectrum + WFM trace
    const rX = tubeX + tubeW * 0.56;
    const rW = tubeW * 0.40;
    const rY = tubeY + tubeH * 0.12;
    const rH = tubeH * 0.76;
    ctx.strokeStyle = pal.grid;
    ctx.strokeRect(rX, rY, rW, rH);
    for (let i = 1; i < 5; i++) {
      const gy = rY + (rH / 5) * i;
      ctx.beginPath(); ctx.moveTo(rX, gy); ctx.lineTo(rX + rW, gy); ctx.stroke();
    }

    // 32 phosphor spectrum columns
    const bw = (rW - 12) / 32;
    for (let i = 0; i < 32; i++) {
      const v = this._spec64[i * 2];
      const bh = v * (rH - 22);
      ctx.fillStyle = i > 24 ? '#ef4444' : pal.bar;
      ctx.fillRect(rX + 6 + i * bw, rY + rH - 8 - bh, Math.max(2, bw - 2), bh);
    }

    if (this.showEqLine !== false) {
      ctx.beginPath();
      const midY = rY + rH * 0.35;
      for (let i = 0; i < 96; i++) {
        const px = rX + 6 + (i / 95) * (rW - 12);
        const py = midY - this._wave96[i] * rH * 0.28;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = ac;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Broadcast OSD readout
    ctx.font = `700 9px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'left';
    ctx.fillText('LINE A · RGB/SYNC · 15.73 kHz', tubeX + 16, tubeY + 22);
    ctx.textAlign = 'right';
    ctx.fillStyle = ac;
    ctx.fillText(`PHASE ${(this._corr >= 0 ? '+' : '') + this._corr.toFixed(2)} · 6500K D65`, tubeX + tubeW - 16, tubeY + 22);

    this._drawApertureGrille(ctx, tubeX, tubeY, tubeW, tubeH, 0.13);
    drawOpticalGlassOverlay(ctx, tubeX, tubeY, tubeW, tubeH, 14, 0.10);
    ctx.restore();

    // Lower PVM-20M4U Control Panel Strip (pushbuttons + 6 rotary calibration pots)
    const cY = tubeY + tubeH + 14;
    ctx.fillStyle = '#1b1f28';
    ctx.beginPath(); ctx.roundRect(rx + 24, cY, rw - 48, ctrlH - 12, 4); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.stroke();

    // Square Sony broadcast buttons (LINE A, RGB, UNDERSCAN, H/V DELAY, BLUE ONLY, DEGAUSS)
    const btnLabels = ['LINE A', 'RGB', 'UNDER', 'H/V', 'BLUE', 'DEGAUSS'];
    const btnW = Math.min(54, (rw * 0.44) / btnLabels.length);
    for (let i = 0; i < btnLabels.length; i++) {
      const bx = rx + 36 + i * (btnW + 6);
      const by = cY + 14;
      const lit = i === 0 || i === 1 || (i === 2 && this._bass > 0.5);
      ctx.fillStyle = '#2d3340';
      ctx.beginPath(); ctx.roundRect(bx, by, btnW, 20, 2); ctx.fill();
      ctx.fillStyle = lit ? '#22c55e' : '#0f172a';
      ctx.fillRect(bx + 4, by + 3, 10, 3);
      ctx.font = `700 7px ${RETRO_FONT_MONO}`;
      ctx.fillStyle = '#cbd5e1';
      ctx.textAlign = 'center';
      ctx.fillText(btnLabels[i], bx + btnW * 0.5, by + 31);
    }

    // 5 Rotary Picture Knobs (APERTURE, PHASE, CHROMA, BRIGHT, CONTRAST)
    const potLabels = ['APERTURE', 'PHASE', 'CHROMA', 'BRIGHT', 'CONTRAST'];
    const potVals = [0.55, 0.5 + this._balance * 0.4, 0.5 + this._mid * 0.4, 0.52, 0.65 + this._energy * 0.3];
    const potStart = rx + rw * 0.54;
    const potStep = (rw * 0.41) / potLabels.length;
    for (let i = 0; i < potLabels.length; i++) {
      const px = potStart + (i + 0.5) * potStep;
      const py = cY + 22;
      const pr = Math.min(13, ctrlH * 0.20);
      ctx.fillStyle = '#0c0f15';
      ctx.beginPath(); ctx.arc(px, py, pr + 2, 0, Math.PI * 2); ctx.fill();
      const pg = ctx.createRadialGradient(px - pr * 0.3, py - pr * 0.3, 1, px, py, pr);
      pg.addColorStop(0, '#64748b'); pg.addColorStop(1, '#1e2430');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill();
      const ang = 0.75 * Math.PI + potVals[i] * 1.5 * Math.PI;
      ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(ang) * pr * 0.85, py + Math.sin(ang) * pr * 0.85); ctx.stroke();
      ctx.font = `700 7px ${RETRO_FONT_MONO}`;
      ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center';
      ctx.fillText(potLabels[i], px, py + pr + 11);
    }

    this._drawModeSelectorKeys(ctx, w * 0.5, Math.min(h - 32, ry + rh + 14), SONY_PVM_PALS, this.vecPal, 'vecPal', ac);
  }

  /* 4. SONY NEWS NWS-3860 RISC UNIX WORKSTATION (1989) — NEWS-OS 4.2R X11 Audio FFT */
  _drawSonyNewsUnix(ctx, w, h, trackTitle) {
    const pal = SONY_NEWS_PALS[this.ibmPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.fg;
    ambientBackdrop.render(ctx, w, h, this._energy, this._dt);

    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 1.72, maxHeightRatio: 0.80 });
    drawChassisShadow(ctx, rx, ry, rw, rh, 10);

    // Sony NWP-519 19-inch Workstation Monitor Bezel (warm industrial platinum-grey)
    drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: 'silver', screws: false, radius: 10 });

    const sx = rx + 26;
    const sy = ry + 26;
    const sw = rw - 52;
    const sh = rh - 66;
    ctx.fillStyle = '#0f141c';
    ctx.beginPath(); ctx.roundRect(sx - 4, sy - 4, sw + 8, sh + 8, 6); ctx.fill();
    ctx.fillStyle = pal.desk;
    ctx.fillRect(sx, sy, sw, sh);

    // NEWS-OS 4.2R X11/Motif Window Chrome
    const wx = sx + 14;
    const wy = sy + 14;
    const ww = sw - 28;
    const wh = sh - 28;
    ctx.fillStyle = pal.winBg;
    ctx.fillRect(wx, wy, ww, wh);
    // Crisp 3D Motif bevel border
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(wx, wy + wh); ctx.lineTo(wx, wy); ctx.lineTo(wx + ww, wy); ctx.stroke();
    ctx.strokeStyle = '#475569';
    ctx.beginPath(); ctx.moveTo(wx + ww, wy); ctx.lineTo(wx + ww, wy + wh); ctx.lineTo(wx, wy + wh); ctx.stroke();

    // Window Titlebar
    ctx.fillStyle = pal.title;
    ctx.fillRect(wx + 5, wy + 5, ww - 10, 24);
    ctx.font = `700 10.5px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'left';
    ctx.fillText('NEWS-OS 4.2R — /usr/sony/bin/dsp_fft  (MIPS R3000 25MHz)', wx + 14, wy + 21);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(`NWS-3860 · TTY0`, wx + ww - 14, wy + 21);

    // Terminal Viewport
    const tx = wx + 8;
    const ty = wy + 34;
    const tw = ww - 16;
    const th = wh - 42;
    ctx.fillStyle = pal.termBg;
    ctx.fillRect(tx, ty, tw, th);

    // Top UNIX telemetry lines
    ctx.font = `600 9.5px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = ac;
    ctx.textAlign = 'left';
    const cpuPct = Math.min(99, Math.round(14 + this._energy * 78));
    const tempF = (98.4 + this._energy * 16.2).toFixed(1);
    ctx.fillText(`sony-news# ./fft_monitor --rate 48000 --src "${(trackTitle || 'PCM0').slice(0, 24)}"`, tx + 12, ty + 20);
    ctx.fillStyle = pal.hi;
    ctx.fillText(`R3000 LOAD: ${cpuPct}%   CHASSIS: ${tempF} °F   RMS: ${(this._energy * 100).toFixed(1)}%   CORR: ${this._corr.toFixed(2)}`, tx + 12, ty + 36);

    // Crisp ANSI/Block-character 40-column spectrum matrix
    const matY = ty + 48;
    const matH = th - 76;
    const cols = 40;
    const rows = 14;
    const cw = (tw - 24) / cols;
    const ch = matH / rows;
    for (let c = 0; c < cols; c++) {
      const idx = Math.min(63, Math.floor((c / cols) * 60));
      const lv = Math.round(this._spec64[idx] * rows);
      const pkRow = Math.min(rows - 1, Math.floor(this._peak64[idx] * rows));
      for (let r = 0; r < rows; r++) {
        const yPos = matY + (rows - 1 - r) * ch;
        if (r < lv) {
          ctx.fillStyle = r >= rows - 3 ? pal.hi : ac;
          ctx.fillRect(tx + 12 + c * cw + 1, yPos + 1, Math.max(2, cw - 3), Math.max(2, ch - 3));
        } else if (r === pkRow && this._peak64[idx] > 0.04) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(tx + 12 + c * cw + 1, yPos + ch * 0.4, Math.max(2, cw - 3), 2);
        }
      }
    }

    // Optional UNIX waveform trace line (honors showEqLine)
    if (this.showEqLine !== false) {
      ctx.beginPath();
      const wMid = matY + matH * 0.45;
      for (let i = 0; i < 96; i++) {
        const px = tx + 12 + (i / 95) * (tw - 24);
        const py = wMid - this._wave96[i] * matH * 0.30;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = pal.hi;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Bottom frequency ticks
    ctx.font = `600 8.5px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = 'rgba(203,213,225,0.75)';
    ctx.textAlign = 'left';
    ctx.fillText('26Hz       100Hz       350Hz       1kHz       3.5kHz       10kHz       18kHz', tx + 12, ty + th - 10);

    this._drawApertureGrille(ctx, sx, sy, sw, sh, 0.08);
    drawOpticalGlassOverlay(ctx, sx, sy, sw, sh, 4, 0.07);

    // Lower workstation bezel branding: SONY serif + NEWS badge
    drawSonyLogo(ctx, rx + rw * 0.5 - 38, ry + rh - 16, 12.5, { finish: 'obsidian', align: 'right' });
    ctx.font = `800 11px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = '#1e293b';
    ctx.textAlign = 'left';
    ctx.fillText('NEWS · NWS-3860 WORKSTATION', rx + rw * 0.5 - 24, ry + rh - 16);

    this._drawModeSelectorKeys(ctx, w * 0.5, Math.min(h - 32, ry + rh + 14), SONY_NEWS_PALS, this.ibmPal, 'ibmPal', ac);
  }

  /* 5. SONY PLAYSTATION SCPH-1001 (1994) — 4K Sculpted Console Deck & Trinitron CD-DA SoundScope */
  _drawSonyPlayStation(ctx, w, h, trackTitle) {
    const pal = SONY_PS1_PALS[this.dmgPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.accent;
    ambientBackdrop.render(ctx, w, h, this._energy, this._dt);

    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 2.04, maxHeightRatio: 0.80 });
    drawChassisShadow(ctx, rx, ry, rw, rh, 14);

    // Split layout: Left 37% = Authentic SCPH-1001 Sculpted Console Deck; Right 63% = Trinitron SoundScope CRT
    const conW = rw * 0.37;
    const gap = 16;
    const crtX = rx + conW + gap;
    const crtW = rw - conW - gap;
    const isBlack = this.dmgPal === 1;

    // --- LEFT: Authentic 1994 Sony PlayStation SCPH-1001 Sculpted ABS Chassis ---
    ctx.save();
    const shellGrad = ctx.createLinearGradient(rx, ry, rx + conW, ry + rh);
    if (isBlack) {
      shellGrad.addColorStop(0, '#272c37');
      shellGrad.addColorStop(0.5, '#1d212b');
      shellGrad.addColorStop(1, '#14171f');
    } else {
      shellGrad.addColorStop(0, '#d5d9df');
      shellGrad.addColorStop(0.5, '#c1c6ce');
      shellGrad.addColorStop(1, '#a9b0ba');
    }
    ctx.fillStyle = shellGrad;
    ctx.beginPath();
    ctx.roundRect(rx, ry, conW, rh, 12);
    ctx.fill();

    // Machined outer highlight rim & lower bezel bevel
    ctx.strokeStyle = isBlack ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.68)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.strokeStyle = isBlack ? 'rgba(0,0,0,0.65)' : 'rgba(30,41,59,0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(rx + 1.5, ry + 1.5, conW - 3, rh - 3, 10.5);
    ctx.stroke();

    // Recessed horizontal panel-line molding flanking the circular CD bay (signature SCPH-1001 silhouette!)
    const lidCx = rx + conW * 0.5;
    const lidCy = ry + rh * 0.43;
    const lidR = Math.min(conW * 0.365, rh * 0.305);

    const seamY1 = lidCy - lidR * 0.44;
    const seamY2 = lidCy + lidR * 0.44;
    for (const syLine of [seamY1, seamY2]) {
      ctx.strokeStyle = isBlack ? 'rgba(0,0,0,0.68)' : 'rgba(30,41,59,0.24)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(rx + 8, syLine);
      ctx.lineTo(rx + conW - 8, syLine);
      ctx.stroke();
      ctx.strokeStyle = isBlack ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.52)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(rx + 8, syLine + 1.4);
      ctx.lineTo(rx + conW - 8, syLine + 1.4);
      ctx.stroke();
    }

    // Precision recessed cooling louvers along left & right top shoulders (with cast recess + highlight lip)
    const ventW = conW * 0.165;
    const ventTop = ry + 18;
    const ventStep = Math.max(6.5, rh * 0.017);
    for (let i = 0; i < 6; i++) {
      const vy = ventTop + i * ventStep;
      for (const vx of [rx + 14, rx + conW - 14 - ventW]) {
        ctx.fillStyle = isBlack ? '#0b0d12' : 'rgba(30,41,59,0.34)';
        ctx.beginPath();
        ctx.roundRect(vx, vy, ventW, 3.2, 1.5);
        ctx.fill();
        ctx.fillStyle = isBlack ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.58)';
        ctx.fillRect(vx + 1, vy + 3.2, ventW - 2, 0.9);
      }
    }

    // Subtle top-center "SONY" silkscreen on rear deck above CD lid
    drawSonyLogo(ctx, lidCx, ry + 32, Math.max(10.5, conW * 0.035), { finish: isBlack ? 'chrome' : 'obsidian', align: 'center' });

    // --- Center Contoured Circular CD-ROM Lid Assembly ---
    // Deep recessed outer bezel trench
    ctx.fillStyle = isBlack ? '#090b10' : '#7b8494';
    ctx.beginPath();
    ctx.arc(lidCx, lidCy, lidR + 5.5, 0, Math.PI * 2);
    ctx.fill();

    // Inner chamfer ring
    const trenchGrad = ctx.createLinearGradient(lidCx - lidR, lidCy - lidR, lidCx + lidR, lidCy + lidR);
    trenchGrad.addColorStop(0, isBlack ? '#0d1017' : '#8a93a2');
    trenchGrad.addColorStop(1, isBlack ? '#2b3242' : '#eef1f6');
    ctx.strokeStyle = trenchGrad;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(lidCx, lidCy, lidR + 4.2, 0, Math.PI * 2);
    ctx.stroke();

    // Spinning optical CD-DA seam glow inside the lid perimeter
    ctx.save();
    ctx.strokeStyle = ac;
    ctx.shadowColor = ac;
    ctx.shadowBlur = 10;
    ctx.globalAlpha = 0.28 + this._energy * 0.65;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(lidCx, lidCy, lidR + 1.5, this._discAngle, this._discAngle + Math.PI * 0.72);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(lidCx, lidCy, lidR + 1.5, this._discAngle + Math.PI, this._discAngle + Math.PI * 1.42);
    ctx.stroke();
    ctx.restore();

    // Convex molded CD lid dome with realistic studio directional shading
    const lidGrad = ctx.createRadialGradient(
      lidCx - lidR * 0.28, lidCy - lidR * 0.30, lidR * 0.08,
      lidCx, lidCy, lidR * 1.05
    );
    if (isBlack) {
      lidGrad.addColorStop(0, '#303645');
      lidGrad.addColorStop(0.55, '#1d222d');
      lidGrad.addColorStop(1, '#11141c');
    } else {
      lidGrad.addColorStop(0, '#e3e7ed');
      lidGrad.addColorStop(0.55, '#c7ccd5');
      lidGrad.addColorStop(1, '#9ea6b4');
    }
    ctx.fillStyle = lidGrad;
    ctx.beginPath();
    ctx.arc(lidCx, lidCy, lidR, 0, Math.PI * 2);
    ctx.fill();

    // Concentric fine molded lid contour ring + crisp specular top-left rim
    ctx.strokeStyle = isBlack ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(lidCx, lidCy, lidR - 1.5, Math.PI * 0.9, Math.PI * 1.85);
    ctx.stroke();
    ctx.strokeStyle = isBlack ? 'rgba(0,0,0,0.45)' : 'rgba(30,41,59,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(lidCx, lidCy, lidR * 0.88, 0, Math.PI * 2);
    ctx.stroke();

    // Authentic 1994 4-Color PlayStation Official SVG Emblem centered cleanly on lid
    drawPlayStationLogo(ctx, lidCx, lidCy - lidR * 0.06, lidR * 0.96, { color: true });

    // Crisp "PlayStation" wordmark beneath the emblem
    ctx.font = `700 ${Math.max(9.5, Math.round(lidR * 0.145))}px "Inter", system-ui, sans-serif`;
    ctx.fillStyle = isBlack ? 'rgba(226,232,240,0.86)' : 'rgba(30,41,59,0.82)';
    ctx.textAlign = 'center';
    ctx.fillText('PlayStation', lidCx, lidCy + lidR * 0.62);

    // --- Sculpted Tactile Physical Buttons: POWER (left), RESET (mid-left), OPEN (right) ---
    const btnY = ry + rh - Math.max(70, rh * 0.185);
    const bigR = Math.min(25, Math.max(17, conW * 0.088));
    const smR = bigR * 0.56;
    const pwrX = rx + conW * 0.21;
    const rstX = rx + conW * 0.39;
    const opnX = rx + conW * 0.79;

    const drawTactilePs1Button = (bx, by, r, label, glyph) => {
      // Dark recessed circular button well
      ctx.fillStyle = isBlack ? '#07090d' : '#6f7887';
      ctx.beginPath();
      ctx.arc(bx, by, r + 3.2, 0, Math.PI * 2);
      ctx.fill();

      // Drop shadow cast downward inside well
      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      ctx.beginPath();
      ctx.arc(bx + 1, by + 2.2, r + 0.4, 0, Math.PI * 2);
      ctx.fill();

      // 3D sculpted convex ABS button cap gradient
      const bg = ctx.createRadialGradient(bx - r * 0.32, by - r * 0.34, r * 0.1, bx, by, r * 1.1);
      if (isBlack) {
        bg.addColorStop(0, '#3b4355');
        bg.addColorStop(0.55, '#242936');
        bg.addColorStop(1, '#141720');
      } else {
        bg.addColorStop(0, '#eef1f6');
        bg.addColorStop(0.58, '#c5cbd4');
        bg.addColorStop(1, '#98a1b0');
      }
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fill();

      // Crisp specular top-left rim + subtle inner tactile dished bevel
      ctx.strokeStyle = isBlack ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(bx, by, r - 0.8, Math.PI * 0.85, Math.PI * 1.9);
      ctx.stroke();

      ctx.strokeStyle = isBlack ? 'rgba(0,0,0,0.45)' : 'rgba(30,41,59,0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(bx, by, r * 0.74, 0, Math.PI * 2);
      ctx.stroke();

      // Embossed vector symbol on button face
      ctx.save();
      ctx.strokeStyle = isBlack ? 'rgba(226,232,240,0.72)' : 'rgba(30,41,59,0.68)';
      ctx.fillStyle = isBlack ? 'rgba(226,232,240,0.72)' : 'rgba(30,41,59,0.68)';
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      if (glyph === 'power') {
        ctx.beginPath();
        ctx.arc(bx, by + 0.5, r * 0.34, -Math.PI * 0.28, Math.PI * 1.28);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(bx, by - r * 0.42);
        ctx.lineTo(bx, by - r * 0.04);
        ctx.stroke();
      } else if (glyph === 'open') {
        const ts = r * 0.32;
        ctx.beginPath();
        ctx.moveTo(bx, by - ts * 0.95);
        ctx.lineTo(bx + ts, by + ts * 0.35);
        ctx.lineTo(bx - ts, by + ts * 0.35);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(bx - ts, by + ts * 0.65, ts * 2, 2.2);
      } else {
        ctx.beginPath();
        ctx.arc(bx, by, r * 0.28, 0.3, Math.PI * 1.72);
        ctx.stroke();
      }
      ctx.restore();

      // Silkscreen label directly below well
      ctx.font = `700 8.5px ${RETRO_FONT_MONO}`;
      ctx.fillStyle = isBlack ? '#cbd5e1' : '#334155';
      ctx.textAlign = 'center';
      ctx.fillText(label, bx, by + r + 15);
    };

    drawTactilePs1Button(pwrX, btnY, bigR, 'POWER', 'power');
    drawTactilePs1Button(rstX, btnY + bigR * 0.16, smR, 'RESET', 'reset');
    drawTactilePs1Button(opnX, btnY, bigR, 'OPEN', 'open');

    // Iconic glowing emerald-green Power LED diffuser window above POWER button
    ctx.save();
    ctx.fillStyle = '#064e3b';
    ctx.beginPath();
    ctx.roundRect(pwrX - 9, btnY - bigR - 14, 18, 5.5, 2.5);
    ctx.fill();
    ctx.shadowColor = '#22c55e';
    ctx.shadowBlur = 10 + this._bass * 6;
    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    ctx.roundRect(pwrX - 7.5, btnY - bigR - 13, 15, 3.5, 1.8);
    ctx.fill();
    ctx.restore();

    // Front Apron: Dual Memory Card 1/2 & Controller Port 1/2 Molded Recesses
    const apronY = ry + rh - 29;
    const slotW = conW * 0.34;
    for (let p = 0; p < 2; p++) {
      const sxSlot = p === 0 ? rx + conW * 0.11 : rx + conW * 0.55;
      ctx.fillStyle = isBlack ? '#0b0e14' : 'rgba(30,41,59,0.28)';
      ctx.beginPath();
      ctx.roundRect(sxSlot, apronY, slotW, 6.5, 2);
      ctx.fill();
      ctx.fillStyle = isBlack ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.55)';
      ctx.fillRect(sxSlot + 1, apronY + 6.5, slotW - 2, 0.9);
      ctx.font = `700 6.5px ${RETRO_FONT_MONO}`;
      ctx.fillStyle = isBlack ? '#64748b' : '#475569';
      ctx.textAlign = 'center';
      ctx.fillText(`PORT ${p + 1}`, sxSlot + slotW * 0.5, apronY - 3);
    }

    ctx.font = `700 7.8px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = isBlack ? '#94a3b8' : '#334155';
    ctx.textAlign = 'center';
    ctx.fillText('SCPH-1001 · AKM AK4309 AUDIOPHILE DAC', lidCx, ry + rh - 9);
    ctx.restore();

    // --- RIGHT: Sony Trinitron PVM · PlayStation CD-DA SoundScope BIOS CRT ---
    drawMachinedChassis(ctx, crtX, ry, crtW, rh, { finish: 'obsidian', screws: false, radius: 12 });
    const sx = crtX + 16;
    const sy = ry + 16;
    const sw = crtW - 32;
    const sh = rh - 44;

    // Deep CRT inner bezel recess
    ctx.fillStyle = '#04060b';
    ctx.beginPath();
    ctx.roundRect(sx - 2.5, sy - 2.5, sw + 5, sh + 5, 10);
    ctx.fill();

    // Rich PlayStation BIOS cosmic twilight gradient inside CRT tube
    const crtBg = ctx.createRadialGradient(
      sx + sw * 0.5, sy + sh * 0.44, sh * 0.04,
      sx + sw * 0.5, sy + sh * 0.48, Math.max(sw, sh) * 0.75
    );
    crtBg.addColorStop(0, '#131d47');
    crtBg.addColorStop(0.45, pal.bg);
    crtBg.addColorStop(1, '#02040b');
    ctx.fillStyle = crtBg;
    ctx.beginPath();
    ctx.roundRect(sx, sy, sw, sh, 8);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(sx, sy, sw, sh, 8);
    ctx.clip();

    // Subtle BIOS depth perspective grid / cosmic starfield
    const cx = sx + sw * 0.5;
    const cy = sy + sh * 0.44;
    const maxR = Math.min(sw * 0.42, sh * 0.36);

    ctx.strokeStyle = 'rgba(99, 102, 241, 0.10)';
    ctx.lineWidth = 1;
    for (let r = 1; r <= 4; r++) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, maxR * (r * 0.28), maxR * (r * 0.28) * 0.74, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // PlayStation SoundScope Multi-Layer Gouraud Harmonic Ribbons with Additive Phosphor Bloom
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const rings = [
      { col: pal.ringC, rad: maxR * 1.00, speed: 0.42, bandOff: 32, lobes: 5, alpha: 0.85 },
      { col: pal.ringB, rad: maxR * 0.76, speed: -0.62, bandOff: 16, lobes: 4, alpha: 0.92 },
      { col: pal.ringA, rad: maxR * 0.52, speed: 0.88, bandOff: 0, lobes: 3, alpha: 1.0 },
    ];
    for (const rg of rings) {
      // Echo ghost trail + main luminous ribbon
      for (let echo = 1; echo >= 0; echo--) {
        const phaseLag = echo * 0.28;
        ctx.beginPath();
        const pts = 72;
        for (let i = 0; i <= pts; i++) {
          const frac = i / pts;
          const a = frac * Math.PI * 2 + (this._time - phaseLag) * rg.speed;
          const bi = i % 24;
          const sym = bi < 12 ? bi : 23 - bi;
          const amp = this._spec64[(rg.bandOff + sym * 2) % 64];
          const ripple = Math.sin(a * rg.lobes + this._time * 2.4) * (5 + this._bass * 14);
          const rad = rg.rad * (0.80 + amp * 0.44) + ripple * (echo ? 1.12 : 1.0);
          const px = cx + Math.cos(a) * rad;
          const py = cy + Math.sin(a) * rad * 0.74;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        if (echo === 0) {
          ctx.fillStyle = `${rg.col}16`;
          ctx.fill();
          ctx.strokeStyle = rg.col;
          ctx.shadowColor = rg.col;
          ctx.shadowBlur = 12;
          ctx.lineWidth = 2.6;
          ctx.globalAlpha = rg.alpha;
          ctx.stroke();
          // White-hot inner core filament
          ctx.shadowBlur = 0;
          ctx.strokeStyle = 'rgba(255,255,255,0.58)';
          ctx.lineWidth = 1.0;
          ctx.stroke();
        } else {
          ctx.strokeStyle = rg.col;
          ctx.shadowBlur = 0;
          ctx.lineWidth = 1.4;
          ctx.globalAlpha = 0.26;
          ctx.stroke();
        }
      }
    }

    // Center Stereo Lissajous Core Ornament (iconic SoundScope "Kaleidoscope" mode)
    ctx.beginPath();
    const lPts = 96;
    const lScale = maxR * (0.28 + this._energy * 0.16);
    for (let i = 0; i <= lPts; i++) {
      const idx = i % 96;
      const wL = this._wave96[idx];
      const wR = this._wave96[(idx + 24) % 96];
      const ang = (i / lPts) * Math.PI * 2 + this._time * 0.7;
      const lx = cx + (Math.sin(ang * 2) * 0.55 + wL * 1.15) * lScale;
      const ly = cy + (Math.cos(ang * 3) * 0.45 + wR * 0.95) * lScale * 0.76;
      if (i === 0) ctx.moveTo(lx, ly); else ctx.lineTo(lx, ly);
    }
    ctx.strokeStyle = '#ffffff';
    ctx.shadowColor = ac;
    ctx.shadowBlur = 10;
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = 0.85;
    ctx.stroke();
    ctx.restore();

    // Optional live horizontal Stereo Oscilloscope Ribbon
    if (this.showEqLine !== false) {
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < 96; i++) {
        const px = sx + 18 + (i / 95) * (sw - 36);
        const py = cy - this._wave96[i] * sh * 0.18;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.82)';
      ctx.shadowColor = ac;
      ctx.shadowBlur = 8;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    // Lower 24-Channel SPU Segmented Spectrum Analyzer with Floating Peak Caps
    const spuBaseY = sy + sh - 16;
    const spuMaxH = sh * 0.22;
    const spuW = sw - 36;
    const barStep = spuW / 24;
    const segCount = 10;
    const segH = Math.max(2.2, (spuMaxH / segCount) - 1.6);
    for (let i = 0; i < 24; i++) {
      const v = Math.min(1, this._spec64[i * 2] * 1.08);
      const litSegs = Math.round(v * segCount);
      const bx = sx + 18 + i * barStep + 1.5;
      const bw = Math.max(3, barStep - 3.5);
      const col = i < 8 ? pal.ringA : i < 16 ? pal.ringB : pal.ringC;
      for (let s = 0; s < segCount; s++) {
        const segY = spuBaseY - (s + 1) * (segH + 1.6);
        if (s < litSegs) {
          ctx.fillStyle = s >= segCount - 2 ? '#ffffff' : col;
          ctx.globalAlpha = 0.72 + (s / segCount) * 0.28;
          ctx.fillRect(bx, segY, bw, segH);
        } else {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.08)';
          ctx.globalAlpha = 1;
          ctx.fillRect(bx, segY, bw, segH);
        }
      }
      // Floating crisp peak-hold pip
      if (litSegs > 0) {
        const capY = spuBaseY - Math.min(segCount, litSegs + 1) * (segH + 1.6) + 1;
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = 0.92;
        ctx.fillRect(bx, capY, bw, 2);
      }
    }
    ctx.globalAlpha = 1;

    // Authentic PS1 BIOS SoundScope OSD Header Bar
    ctx.fillStyle = 'rgba(2, 6, 23, 0.56)';
    ctx.fillRect(sx, sy, sw, 30);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.beginPath();
    ctx.moveTo(sx, sy + 30);
    ctx.lineTo(sx + sw, sy + 30);
    ctx.stroke();

    // Spinning mini CD-DA icon in HUD
    const iconX = sx + 18;
    const iconY = sy + 15;
    ctx.strokeStyle = ac;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(iconX, iconY, 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(iconX, iconY, 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(iconX, iconY, 4.2, this._discAngle, this._discAngle + 1.3);
    ctx.stroke();

    ctx.font = `700 10px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'left';
    ctx.fillText('SOUNDSCOPE · 24-CH SPU · 44.1 kHz', sx + 30, sy + 18.5);
    ctx.textAlign = 'right';
    ctx.fillStyle = ac;
    ctx.fillText((trackTitle || 'CD-DA TRACK 01').slice(0, 24).toUpperCase(), sx + sw - 14, sy + 18.5);

    this._drawApertureGrille(ctx, sx, sy, sw, sh, 0.075);
    drawOpticalGlassOverlay(ctx, sx, sy, sw, sh, 8, 0.085);
    ctx.restore();

    // Trinitron bottom chassis branding + status LED
    drawSonyLogo(ctx, crtX + crtW * 0.5, ry + rh - 9, 10.5, { finish: 'chrome', align: 'center' });
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(crtX + crtW - 22, ry + rh - 13, 2.5, 0, Math.PI * 2);
    ctx.fill();

    this._drawModeSelectorKeys(ctx, w * 0.5, Math.min(h - 32, ry + rh + 14), SONY_PS1_PALS, this.dmgPal, 'dmgPal', ac);
  }

  /* 6. SONY QUALIA & HI-MD MZ-RH1 WORKSTATION (2004) — Titanium OLED Deck & 3D Acoustic Torus */
  _drawSonyQualiaHiMD(ctx, w, h, trackTitle) {
    const pal = SONY_QUALIA_PALS[this.sgiPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.oled;
    ambientBackdrop.render(ctx, w, h, this._energy, this._dt);

    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 2.08, maxHeightRatio: 0.78 });
    drawChassisShadow(ctx, rx, ry, rw, rh, 12);

    // CNC-milled titanium/champagne Qualia precision faceplate
    const finish = this.sgiPal === 0 ? 'obsidian' : this.sgiPal === 1 ? 'silver' : 'champagne';
    const isLight = finish !== 'obsidian';
    drawMachinedChassis(ctx, rx, ry, rw, rh, { finish, screws: true, radius: 10 });

    // Top engraving: SONY serif + QUALIA / HI-MD MZ-RH1
    const sW = drawSonyLogo(ctx, rx + 28, ry + 30, 14.5, { finish: isLight ? 'obsidian' : 'white', align: 'left' }) || 83;
    ctx.font = `700 10px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = pal.gold;
    ctx.textAlign = 'left';
    ctx.fillText('QUALIA · HI-MD MZ-RH1 MASTERING DECK', rx + 28 + Math.ceil(sW) + 12, ry + 30);
    ctx.textAlign = 'right';
    ctx.fillStyle = isLight ? '#334155' : '#94a3b8';
    ctx.fillText('LINEAR PCM 16-BIT · ATRAC3plus · HD DIGITAL AMP', rx + rw - 28, ry + 30);

    // Split Recessed OLED Glass Bay: Left 58% = 3D Acoustic Torus Mesh; Right 38% = Hi-MD OLED Level & Disc Bay
    const gx = rx + 26;
    const gy = ry + 46;
    const gw = rw - 52;
    const gh = rh - 78;
    const leftW = gw * 0.59;
    const rightX = gx + leftW + 14;
    const rightW = gw - leftW - 14;

    // Left high-contrast self-emissive OLED viewport
    ctx.fillStyle = '#03060c';
    ctx.beginPath(); ctx.roundRect(gx, gy, leftW, gh, 7); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.roundRect(gx, gy, leftW, gh, 7); ctx.clip();

    const cx = gx + leftW * 0.5;
    const cy = gy + gh * 0.5;
    const R = Math.min(leftW, gh) * 0.28;
    const r = R * (0.36 + this._bass * 0.22);

    // 3D Shaded + Wireframe Acoustic Torus (24x20 high-res)
    const rotY = this._time * 0.55;
    const rotX = 0.62 + Math.sin(this._time * 0.35) * 0.16;
    const cY = Math.cos(rotY), sY = Math.sin(rotY);
    const cX = Math.cos(rotX), sX = Math.sin(rotX);

    ctx.strokeStyle = ac;
    ctx.lineWidth = 1.25;
    for (let u = 0; u < 24; u++) {
      const phi = (u / 24) * Math.PI * 2;
      const bandAmp = 1 + this._spec64[(u * 2) % 64] * 0.42;
      ctx.beginPath();
      for (let v = 0; v <= 18; v++) {
        const th = (v / 18) * Math.PI * 2;
        const x0 = (R + r * bandAmp * Math.cos(th)) * Math.cos(phi);
        const y0 = r * bandAmp * Math.sin(th);
        const z0 = (R + r * bandAmp * Math.cos(th)) * Math.sin(phi);
        const x1 = x0 * cY + z0 * sY;
        const z1 = -x0 * sY + z0 * cY;
        const y2 = y0 * cX - z1 * sX;
        const z2 = y0 * sX + z1 * cX;
        const persp = 420 / (420 + z2);
        const sx2 = cx + x1 * persp;
        const sy2 = cy + y2 * persp;
        if (v === 0) ctx.moveTo(sx2, sy2); else ctx.lineTo(sx2, sy2);
      }
      ctx.globalAlpha = 0.35 + (u % 3 === 0 ? 0.55 : 0.25);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    ctx.font = `700 8.5px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = ac;
    ctx.textAlign = 'left';
    ctx.fillText('SPATIAL HARMONIC TORUS · 1GB HI-MD PCM', gx + 12, gy + 18);
    drawOpticalGlassOverlay(ctx, gx, gy, leftW, gh, 7, 0.08);
    ctx.restore();

    // Right: Signature MZ-RH1 Slim Self-Emissive Blue OLED Strip + Jog Lever + Hi-MD Slot
    ctx.fillStyle = '#04070d';
    ctx.beginPath(); ctx.roundRect(rightX, gy, rightW, gh * 0.56, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.stroke();

    const oH = gh * 0.56;
    ctx.font = `700 10px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = ac;
    ctx.textAlign = 'left';
    ctx.fillText('HI-MD', rightX + 12, gy + 20);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText('PCM 44.1k', rightX + rightW - 12, gy + 20);
    ctx.textAlign = 'left';
    ctx.font = `600 9px ${RETRO_FONT_UI}`;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText((trackTitle || 'SONORA MASTER').slice(0, 22), rightX + 12, gy + 38);

    // Dual-channel peak-hold OLED level bars
    const meterW = rightW - 28;
    const chL = Math.min(1, this._energy * (1.2 - Math.max(0, this._balance) * 0.4));
    const chR = Math.min(1, this._energy * (1.2 - Math.max(0, -this._balance) * 0.4));
    for (let ch = 0; ch < 2; ch++) {
      const my = gy + 54 + ch * 22;
      const segs = 24;
      const lit = Math.round((ch === 0 ? chL : chR) * segs);
      const sw2 = meterW / segs;
      for (let s = 0; s < segs; s++) {
        ctx.fillStyle = s < lit ? (s >= 20 ? '#ef4444' : ac) : 'rgba(96,214,255,0.10)';
        ctx.fillRect(rightX + 16 + s * sw2, my, Math.max(2, sw2 - 2), 11);
      }
      ctx.font = `700 8px ${RETRO_FONT_MONO}`;
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(ch === 0 ? 'L' : 'R', rightX + 6, my + 9);
    }

    // Mini 16-band OLED spectrum below level bars
    const spY = gy + oH - 12;
    const spH = Math.max(22, oH - 114);
    for (let i = 0; i < 16; i++) {
      const bh = this._spec64[i * 4] * spH;
      const bx = rightX + 12 + i * ((rightW - 24) / 16);
      ctx.fillStyle = ac;
      ctx.fillRect(bx, spY - bh, Math.max(2, (rightW - 24) / 16 - 3), bh);
    }
    drawOpticalGlassOverlay(ctx, rightX, gy, rightW, oH, 7, 0.08);

    // Lower-Right Machined Aluminum Hi-MD Slot & Precision Shuttle Wheel
    const loY = gy + oH + 14;
    const loH = gh - oH - 14;
    ctx.fillStyle = isLight ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.05)';
    ctx.beginPath(); ctx.roundRect(rightX, loY, rightW, loH, 6); ctx.fill();
    // Slot-load Hi-MD 2.5 IN disc lip
    ctx.fillStyle = '#07090e';
    ctx.beginPath(); ctx.roundRect(rightX + 16, loY + loH * 0.25, rightW - 32, 8, 4); ctx.fill();
    ctx.font = `700 8px ${RETRO_FONT_MONO}`;
    ctx.fillStyle = isLight ? '#1e293b' : '#cbd5e1';
    ctx.textAlign = 'center';
    ctx.fillText('HI-MD 2.5 IN MAGNETO-OPTICAL SLOT', rightX + rightW * 0.5, loY + loH * 0.72);

    this._drawModeSelectorKeys(ctx, w * 0.5, Math.min(h - 32, ry + rh + 14), SONY_QUALIA_PALS, this.sgiPal, 'sgiPal', ac);
  }
}
