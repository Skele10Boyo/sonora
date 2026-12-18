// Sonora v8.1.0 — Skunk Works Aerospace & Supersonic Jet Suite
// 4 High-Detail Tactical & Propulsion Visualizers:
//   1. jet-afterburner-side : Side-View Stealth Raptor (Facing Right) + Left-Facing Audio-Warped Afterburner & Heat Haze
//   2. jet-sr71-mach3       : SR-71B Blackbird Mach 3.2 Habu Cockpit & J58 Telemetry
//   3. jet-f117-stealth-rcs : F-117A Nighthawk Faceted Stealth Airframe & Polar RCS Lobes
//   4. jet-f22-vector-hud   : F-22A Raptor 2D Thrust-Vectoring & Holographic HMCS HUD
// Zero ctx.shadowBlur; zero per-frame typed-array allocations; strict monotonic silence decay.

import { ambientBackdrop } from './ambient-backdrop.js';
import { computeAdaptiveDeckRect, drawOpticalGlassOverlay, drawChassisScrew, getSurfacePattern } from './brand-emblems.js';

const SKW_FONT_MONO = '"JetBrains Mono", "SF Mono", "Cascadia Mono", Consolas, monospace';
const SKW_FONT_UI = '"Inter", "SF Pro Display", system-ui, sans-serif';

const SKW_PLUME_PALS = [
  {
    name: 'JP-7 BLUE-CORE (SR-71)',
    sky0: '#02040a', sky1: '#071124', sky2: '#0f1f3d',
    core: '#ffffff', inner: '#fef08a', mid: '#38bdf8', outer: '#f97316',
    shock: '#e0f2fe', haze: 'rgba(56, 189, 248, 0.28)', accent: '#38bdf8',
  },
  {
    name: 'F119 AFTERBURNER (F-22)',
    sky0: '#040308', sky1: '#120a1c', sky2: '#24122b',
    core: '#ffffff', inner: '#fde047', mid: '#fb923c', outer: '#dc2626',
    shock: '#fffbeb', haze: 'rgba(251, 146, 60, 0.28)', accent: '#fb923c',
  },
  {
    name: 'AURORA PULSE-DET (XP-99)',
    sky0: '#02050c', sky1: '#071a26', sky2: '#0c2b36',
    core: '#ffffff', inner: '#a5f3fc', mid: '#22d3ee', outer: '#818cf8',
    shock: '#f0f9ff', haze: 'rgba(34, 211, 238, 0.28)', accent: '#22d3ee',
  },
];

const SKW_SR71_PALS = [
  { name: 'HABU GREEN PHOSPHOR', bg: '#07090d', bezel: '#141821', phosphor: '#4ade80', amber: '#fbbf24', warn: '#ef4444' },
  { name: 'NIGHT VISION NVG',    bg: '#040806', bezel: '#101814', phosphor: '#22d3ee', amber: '#34d399', warn: '#f43f5e' },
  { name: 'RED COCKPIT FLOOD',   bg: '#0a0406', bezel: '#1b1115', phosphor: '#fb7185', amber: '#fb923c', warn: '#fef08a' },
];

const SKW_F117_PALS = [
  { name: 'OBSIDIAN RCS',  bg0: '#050811', bg1: '#020307', grid: '#38bdf8', lobe: '#22d3ee', threat: '#f43f5e' },
  { name: 'FLIR THERMAL',  bg0: '#0b0704', bg1: '#030201', grid: '#fb923c', lobe: '#fde047', threat: '#ef4444' },
  { name: 'HAVE BLUE',     bg0: '#040b0e', bg1: '#010406', grid: '#34d399', lobe: '#6ee7b7', threat: '#fbbf24' },
];

const SKW_F22_PALS = [
  { name: 'HMCS HUD GREEN', sky0: '#030a14', sky1: '#0a2238', hud: '#4ade80', warn: '#fbbf24', hot: '#fb923c' },
  { name: 'SUPERCRUISE CYAN', sky0: '#030712', sky1: '#0f172a', hud: '#38bdf8', warn: '#f43f5e', hot: '#e879f9' },
  { name: 'DESERT DAWN',    sky0: '#120816', sky1: '#3b182c', hud: '#fde047', warn: '#fb7185', hot: '#fb923c' },
];

export class SkunkWorksSuiteEngine {
  constructor() {
    this.isLight = false;
    this.accentColor = null;
    this.onAction = null;

    this._dt = 1 / 60;
    this._time = 0;
    this._grads = new Map();
    this._gradDims = '';

    this.plumePal = 0;
    this.sr71Pal = 0;
    this.f117Pal = 0;
    this.f22Pal = 0;

    this._ptrX = -1;
    this._ptrY = -1;
    this._ptrInside = false;

    this.hits = Array.from({ length: 16 }, () => ({
      x: 0, y: 0, w: 0, h: 0, action: '', param: 0,
    }));
    this.hitCount = 0;
    this.hoverIdx = -1;

    // Zero-alloc audio & aerospace telemetry state
    this._spec64 = new Float32Array(64);
    this._peak64 = new Float32Array(64);
    this._wave96 = new Float32Array(96);
    this._energy = 0;
    this._bass = 0;
    this._prevBass = 0;
    this._onset = 0;
    this._mid = 0;
    this._high = 0;
    this._balance = 0;
    this._corr = 1;

    // Offscreen cached stratospheric sky for heat-haze slice refraction
    this._bgCanvas = document.createElement('canvas');
    this._bgCanvas.width = 1;
    this._bgCanvas.height = 1;
    this._bgCtx = this._bgCanvas.getContext('2d');
    this._bgKey = '';

    // Static starfield & high-altitude speed-streaks (SOA, zero GC)
    this._starCount = 110;
    this._sx = new Float32Array(110);
    this._sy = new Float32Array(110);
    this._ssz = new Float32Array(110);
    for (let i = 0; i < 110; i++) {
      this._sx[i] = (i * 0.6180339887 + 0.11) % 1;
      this._sy[i] = (i * 0.7548776662 + 0.05) % 1;
      this._ssz[i] = 0.8 + (i % 4) * 0.55;
    }

    // Afterburner hot ember particles (84 SOA slots, shooting leftward downstream!)
    this._emberCount = 84;
    this._ex = new Float32Array(84);
    this._ey = new Float32Array(84);
    this._evx = new Float32Array(84);
    this._evy = new Float32Array(84);
    this._esz = new Float32Array(84);
    for (let i = 0; i < 84; i++) {
      this._ex[i] = i / 84;
      this._ey[i] = ((i * 0.37) % 1) - 0.5;
      this._evx[i] = 0.45 + (i % 7) * 0.14;
      this._evy[i] = (((i * 19) % 13) - 6) * 0.015;
      this._esz[i] = 1.2 + (i % 3) * 0.9;
    }
  }

  reset() {
    this._spec64.fill(0);
    this._peak64.fill(0);
    this._wave96.fill(0);
    this._energy = 0;
    this._bass = 0;
    this._prevBass = 0;
    this._onset = 0;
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
    this._bgKey = '';
    this._bgCanvas.width = 1;
    this._bgCanvas.height = 1;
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
        if (h.action === 'plumePal') {
          this.plumePal = h.param % SKW_PLUME_PALS.length;
          this.onAction?.('toast', `Propulsion Mode: ${SKW_PLUME_PALS[this.plumePal].name}`);
          return true;
        }
        if (h.action === 'sr71Pal') {
          this.sr71Pal = h.param % SKW_SR71_PALS.length;
          this.onAction?.('toast', `Cockpit Lighting: ${SKW_SR71_PALS[this.sr71Pal].name}`);
          return true;
        }
        if (h.action === 'f117Pal') {
          this.f117Pal = h.param % SKW_F117_PALS.length;
          this.onAction?.('toast', `RCS Sensor Band: ${SKW_F117_PALS[this.f117Pal].name}`);
          return true;
        }
        if (h.action === 'f22Pal') {
          this.f22Pal = h.param % SKW_F22_PALS.length;
          this.onAction?.('toast', `HMCS Visor: ${SKW_F22_PALS[this.f22Pal].name}`);
          return true;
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
      this._prevBass *= dec;
      this._onset *= dec;
      this._mid *= dec;
      this._high *= dec;
      this._balance *= dec;
      if (this._energy < 0.0012) this._energy = 0;
      if (this._bass < 0.0012) this._bass = 0;
      if (this._onset < 0.0012) this._onset = 0;
      if (this._mid < 0.0012) this._mid = 0;
      if (this._high < 0.0012) this._high = 0;
      if (Math.abs(this._balance) < 0.0012) this._balance = 0;

      for (let i = 0; i < 64; i++) {
        let v = this._spec64[i] * dec;
        if (v < 0.0012) v = 0;
        this._spec64[i] = v;
        let pk = Math.max(v, this._peak64[i] * dec);
        if (pk < 0.0012) pk = 0;
        this._peak64[i] = pk;
      }
      for (let i = 0; i < 96; i++) {
        let w = this._wave96[i] * dec;
        if (Math.abs(w) < 0.0012) w = 0;
        this._wave96[i] = w;
      }
      return;
    }

    const att = 1 - Math.exp(-this._dt * 38);
    const rel = 1 - Math.exp(-this._dt * 16);
    const eTgt = Math.min(1, Math.pow((data.rmsLin || 0) * 3.8, 0.82));
    this._energy += (eTgt - this._energy) * (eTgt > this._energy ? att : rel);

    const rawBass = Math.min(1, (data.bass || 0) * 1.15);
    const flux = Math.max(0, rawBass - this._prevBass);
    this._prevBass = rawBass;
    this._onset = Math.min(1, Math.max(this._onset * Math.exp(-this._dt * 12), flux * 3.2));

    this._bass += (rawBass - this._bass) * (rawBass > this._bass ? att : rel);
    const mTgt = Math.min(1, (data.mid || 0) * 1.15);
    const hTgt = Math.min(1, (data.high || 0) * 1.25);
    this._mid += (mTgt - this._mid) * (mTgt > this._mid ? att : rel);
    this._high += (hTgt - this._high) * (hTgt > this._high ? att : rel);
    this._balance += ((data.lrBalance || 0) - this._balance) * (1 - Math.exp(-this._dt * 12));
    this._corr += ((data.corr ?? 1) - this._corr) * (1 - Math.exp(-this._dt * 10));

    const sFloat = data.specSmooth || data.binsFloat;
    const fBytes = data.freqMain || data.bins;
    const nBins = sFloat ? sFloat.length : (fBytes ? fBytes.length : 1024);
    const binHz = ((data.sampleRate || 48000) * 0.5) / Math.max(1, nBins);
    const minLog = Math.log10(26);
    const spanLog = Math.log10(17500) - minLog;
    const inv255 = 1 / 255;
    const pkFall = 0.65 * this._dt;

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
      const tgt = cnt ? Math.min(1, Math.pow((pk * 0.68 + (sum / cnt) * 0.32) * (1.06 + (i / 64) * 0.42), 0.78)) : 0;
      const prev = this._spec64[i];
      const next = prev + (tgt - prev) * (tgt > prev ? att : rel);
      this._spec64[i] = next < 0.0012 ? 0 : next;
      this._peak64[i] = Math.max(this._spec64[i], this._peak64[i] - pkFall);
    }

    const tL = data.timeL;
    if (tL && tL.length) {
      const step = Math.max(1, (tL.length / 96) | 0);
      for (let i = 0; i < 96; i++) {
        const smp = tL[(i * step) % tL.length] || 0;
        this._wave96[i] += (smp - this._wave96[i]) * att;
      }
    }
  }

  _drawBottomPills(ctx, w, h, list, activeIdx, action, accentHex) {
    const pillW = 166;
    const pillH = 24;
    const gap = 8;
    const totalW = list.length * pillW + (list.length - 1) * gap;
    const startX = w * 0.5 - totalW * 0.5;
    const py = h - 38;
    ctx.font = `700 9.5px ${SKW_FONT_UI}`;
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
      ctx.strokeStyle = lit ? accentHex : 'rgba(255, 255, 255, 0.24)';
      ctx.lineWidth = lit ? 1.5 : 1;
      ctx.stroke();
      ctx.fillStyle = lit ? '#ffffff' : 'rgba(226, 232, 240, 0.88)';
      ctx.fillText(list[i].name, px + pillW * 0.5, py + pillH * 0.5 + 0.5);
    }
    ctx.textBaseline = 'alphabetic';
  }

  _drawCornerCaption(ctx, title, sub, accentHex) {
    ctx.font = `700 10px ${SKW_FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = accentHex;
    ctx.fillText(title, 24, 30);
    ctx.font = `600 9.5px ${SKW_FONT_MONO}`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
    ctx.fillText(sub, 24, 46);
  }

  _ensureSkyCache(w, h, pal) {
    const key = `${w | 0}x${h | 0}:${this.plumePal}`;
    if (this._bgKey === key && this._bgCanvas.width === (w | 0)) return;
    this._bgKey = key;
    this._bgCanvas.width = Math.max(2, w | 0);
    this._bgCanvas.height = Math.max(2, h | 0);
    const g = this._bgCtx;
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, pal.sky0);
    sky.addColorStop(0.55, pal.sky1);
    sky.addColorStop(1, pal.sky2);
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);

    // Distant twilight cloud strata along bottom horizon
    for (let layer = 0; layer < 3; layer++) {
      g.fillStyle = layer === 0 ? 'rgba(30, 58, 108, 0.22)' : layer === 1 ? 'rgba(56, 189, 248, 0.08)' : 'rgba(15, 23, 42, 0.35)';
      g.beginPath();
      const baseY = h * (0.70 + layer * 0.08);
      g.moveTo(0, h);
      g.lineTo(0, baseY);
      for (let x = 0; x <= w; x += Math.max(24, (w / 48) | 0)) {
        const yOff = Math.sin(x * 0.004 + layer * 1.9) * 18 + Math.cos(x * 0.011 - layer) * 9;
        g.lineTo(x, baseY + yOff);
      }
      g.lineTo(w, h);
      g.closePath();
      g.fill();
    }
  }

  render(ctx, w, h, mode, data, trackTitle, dt) {
    this._dt = Math.min(0.05, Math.max(0.001, dt || (1 / 60)));
    this._time += this._dt;
    this.hitCount = 0;

    const dims = `${w | 0}x${h | 0}:${mode}:${this.plumePal}:${this.sr71Pal}:${this.f117Pal}:${this.f22Pal}:${this.accentColor?.hex || ''}`;
    if (this._gradDims !== dims) {
      this._gradDims = dims;
      this._grads.clear();
    }

    this._updateAudio(data);

    switch (mode) {
      case 'jet-afterburner-side': this._drawAfterburnerSide(ctx, w, h, data); break;
      case 'jet-sr71-mach3':       this._drawSR71Cockpit(ctx, w, h, data); break;
      case 'jet-f117-stealth-rcs': this._drawF117Stealth(ctx, w, h, data); break;
      case 'jet-f22-vector-hud':   this._drawF22Hud(ctx, w, h, data); break;
      default:                     this._drawAfterburnerSide(ctx, w, h, data); break;
    }
  }

  /* ========================================================================
     1. SIDE-VIEW STEALTH RAPTOR (FACING RIGHT) & LEFT-FACING AFTERBURNER PLUME
     ======================================================================== */
  _drawAfterburnerSide(ctx, w, h, data) {
    const pal = SKW_PLUME_PALS[this.plumePal];
    const ac = this.accentColor ? this.accentColor.hex : pal.accent;

    this._ensureSkyCache(w, h, pal);
    ctx.drawImage(this._bgCanvas, 0, 0, w, h);

    const thrust = this._energy;
    const thrustVis = thrust > 0.002 ? Math.min(1, Math.pow(thrust, 0.48) * 1.45) : 0;

    // Airframe geometry positioned on RIGHT half pointing RIGHT; nozzle exhaust shoots LEFT!
    const jetScale = Math.min(h * 0.62, w * 0.36);
    const noseX = Math.min(w - 28, w * 0.90);
    const nozX = Math.max(w * 0.48, noseX - jetScale * 2.15);
    const fuseLen = noseX - nozX;
    const nozR = Math.min(w, h) * (0.048 + this._bass * 0.015 + this._onset * 0.010);
    const shakeX = (Math.sin(this._time * 62) * this._onset * 3.5);
    const shakeY = (Math.cos(this._time * 47) * (this._onset * 4.5 + this._bass * 1.8));
    const cy = h * 0.46 + shakeY;
    const jNozX = nozX + shakeX;
    const jNoseX = noseX + shakeX;

    // Supersonic High-Altitude Slipstream & Stars moving RIGHT -> LEFT (aircraft flying right!)
    const speedMult = 0.35 + thrust * 3.6 + this._bass * 1.2;
    for (let i = 0; i < this._starCount; i++) {
      const sx = ((this._sx[i] * w - this._time * (28 + (i % 6) * 22) * speedMult) % w + w) % w;
      const sy = this._sy[i] * h * 0.84;
      ctx.fillStyle = i % 5 === 0 ? 'rgba(186, 230, 253, 0.78)' : 'rgba(248, 250, 252, 0.50)';
      const streakW = i % 4 === 0 ? (8 + this._energy * 36) : this._ssz[i];
      ctx.fillRect(sx, sy, streakW, 1.3);
    }

    const plumeLen = (jNozX - 18) * (0.14 + thrustVis * 0.84);

    // Thermal Heat-Haze Refraction Behind Left-Shooting Exhaust Wake (sampled from cached sky canvas)
    if (thrustVis > 0.04 && plumeLen > 40) {
      const strips = 24;
      const startX = Math.max(0, jNozX - plumeLen * 1.02);
      const sliceW = (jNozX - startX) / strips;
      const bandTop = Math.max(0, Math.floor(cy - nozR * 3.2));
      const bandH = Math.min(h - bandTop, Math.ceil(nozR * 6.4));
      if (bandH > 8 && sliceW >= 2) {
        for (let s = 0; s < strips; s++) {
          const sx = Math.floor(startX + s * sliceW);
          const sw = Math.max(1, Math.ceil(sliceW));
          const hazeOff = Math.sin(s * 0.85 + this._time * 28) * (1.8 + thrustVis * 7.5 + this._bass * 4.0);
          ctx.drawImage(this._bgCanvas, sx, bandTop, sw, bandH, sx, bandTop + hazeOff, sw, bandH);
        }
      }
    }

    // Volumetric Atmospheric Afterburner Glow (Left of Nozzle + Reflecting Off Jet Tail)
    if (thrust > 0.002) {
      const bloomX = jNozX - plumeLen * 0.34;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = this._rgrad(ctx, 'ab_bloom', bloomX, cy, 10, bloomX, cy, Math.max(w * 0.32, plumeLen * 0.9), [
        0, pal.haze, 0.50, 'rgba(251, 146, 60, 0.09)', 1, 'rgba(0,0,0,0)',
      ]);
      ctx.globalAlpha = Math.min(1, 0.25 + thrustVis * 0.95);
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // ------------------------------------------------------------------
    // LEFT-FACING AUDIO-WARPED SUPERSONIC AFTERBURNER PLUME (jNozX -> Left)
    // ------------------------------------------------------------------
    if (thrust > 0.002) {
      const N = 64;
      const dx = plumeLen / N;

      // 1. Acoustic Shear-Layer Mach Shock Cones opening diagonally LEFTWARD
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.28)';
      ctx.lineWidth = 1.3;
      for (let m = 0; m < 10; m++) {
        const band = this._spec64[m * 6];
        if (band < 0.04) continue;
        const wx = jNozX - (m / 10) * plumeLen * 0.85;
        const len = 42 + band * h * 0.24;
        ctx.globalAlpha = Math.min(0.8, band * 0.65);
        ctx.beginPath();
        ctx.moveTo(wx, cy - nozR * 1.15);
        ctx.lineTo(wx - len * 1.12, cy - nozR * 1.15 - len * 0.72);
        ctx.moveTo(wx, cy + nozR * 1.15);
        ctx.lineTo(wx - len * 1.12, cy + nozR * 1.15 + len * 0.72);
        ctx.stroke();
      }

      // 2. Outer Turbulent Plasma Sheath (Dynamically warped left by waveform + 64-band FFT)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = this._lgrad(ctx, 'ab_outer', jNozX, cy, Math.max(10, jNozX - plumeLen), cy, [
        0, pal.mid, 0.22, pal.outer, 0.76, 'rgba(180, 40, 20, 0.30)', 1, 'rgba(0,0,0,0)',
      ]);
      ctx.globalAlpha = Math.min(0.95, 0.30 + thrustVis * 0.70);
      ctx.beginPath();
      ctx.moveTo(jNozX, cy - nozR * 0.96);
      for (let i = 1; i <= N; i++) {
        const u = i / N;
        const spec = this._spec64[i - 1];
        const wav = this._wave96[((i * 1.4) | 0) % 96];
        const warpY = wav * nozR * (0.85 + u * 2.5) * (0.45 + thrustVis);
        const swell = Math.sin(u * Math.PI * 10 - this._time * 24) * nozR * 0.20 * (1 - u * 0.35);
        const rad = nozR * (1.06 - u * 0.72) * (0.78 + spec * 1.25 + this._bass * 0.28) + swell;
        ctx.lineTo(jNozX - i * dx, cy + warpY - Math.max(2, rad));
      }
      for (let i = N; i >= 1; i--) {
        const u = i / N;
        const spec = this._spec64[i - 1];
        const wav = this._wave96[((i * 1.4) | 0) % 96];
        const warpY = wav * nozR * (0.85 + u * 2.5) * (0.45 + thrustVis);
        const swell = Math.cos(u * Math.PI * 10 - this._time * 24) * nozR * 0.20 * (1 - u * 0.35);
        const rad = nozR * (1.06 - u * 0.72) * (0.78 + spec * 1.25 + this._bass * 0.28) + swell;
        ctx.lineTo(jNozX - i * dx, cy + warpY + Math.max(2, rad));
      }
      ctx.lineTo(jNozX, cy + nozR * 0.96);
      ctx.closePath();
      ctx.fill();

      // 3. Standing Mach Shock Diamonds (Trailing Leftward along the Audio-Warped Spine)
      const nDiamonds = 9;
      const cellW = plumeLen / nDiamonds;
      for (let d = 0; d < nDiamonds; d++) {
        const u = (d + 0.5) / nDiamonds;
        const sIdx = Math.min(63, (u * 63) | 0);
        const band = this._spec64[sIdx];
        const wav = this._wave96[((u * 95) | 0) % 96];
        const dCy = cy + wav * nozR * (0.85 + u * 2.5) * (0.45 + thrustVis);
        const x0 = jNozX - d * cellW;
        const xm = x0 - cellW * 0.5;
        const x1 = x0 - cellW;
        const hCell = nozR * (0.88 - u * 0.54) * (0.72 + band * 0.75 + this._bass * 0.3);

        ctx.globalAlpha = (1 - u * 0.72) * Math.min(1, 0.35 + thrustVis * 0.9);
        ctx.fillStyle = d < 3 ? pal.shock : pal.inner;
        ctx.beginPath();
        ctx.moveTo(x0 - 2, dCy);
        ctx.lineTo(xm, dCy - hCell * 0.74);
        ctx.lineTo(x1 + 2, dCy);
        ctx.lineTo(xm, dCy + hCell * 0.74);
        ctx.closePath();
        ctx.fill();

        // Crisp oblique Prandtl-Meyer shock X-lines
        ctx.strokeStyle = pal.core;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x0, dCy - hCell * 0.88);
        ctx.lineTo(x1, dCy + hCell * 0.88);
        ctx.moveTo(x0, dCy + hCell * 0.88);
        ctx.lineTo(x1, dCy - hCell * 0.88);
        ctx.stroke();
      }

      // 4. Incandescent White-Hot Inner Flame Core (Blue-Violet Root at Nozzle -> Golden-White Leftward)
      ctx.fillStyle = this._lgrad(ctx, 'ab_core', jNozX, cy, Math.max(10, jNozX - plumeLen * 0.78), cy, [
        0, pal.core, 0.16, pal.mid, 0.45, pal.inner, 1, 'rgba(255,255,255,0)',
      ]);
      ctx.globalAlpha = Math.min(1, 0.45 + thrustVis * 0.78);
      ctx.beginPath();
      ctx.moveTo(jNozX, cy - nozR * 0.56);
      for (let i = 1; i <= N; i++) {
        const u = i / N;
        const spec = this._spec64[i - 1];
        const wav = this._wave96[((i * 1.4) | 0) % 96];
        const warpY = wav * nozR * (0.85 + u * 2.5) * (0.45 + thrustVis);
        const rad = nozR * (0.60 * (1 - u * 0.86)) * (0.72 + spec * 0.85);
        ctx.lineTo(jNozX - i * dx * 0.88, cy + warpY - Math.max(1, rad));
      }
      for (let i = N; i >= 1; i--) {
        const u = i / N;
        const spec = this._spec64[i - 1];
        const wav = this._wave96[((i * 1.4) | 0) % 96];
        const warpY = wav * nozR * (0.85 + u * 2.5) * (0.45 + thrustVis);
        const rad = nozR * (0.60 * (1 - u * 0.86)) * (0.72 + spec * 0.85);
        ctx.lineTo(jNozX - i * dx * 0.88, cy + warpY + Math.max(1, rad));
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // 5. High-Velocity Plasma Embers Streaming Leftward Downstream
      for (let i = 0; i < this._emberCount; i++) {
        this._ex[i] = (this._ex[i] + this._evx[i] * this._dt * (0.75 + thrustVis * 2.8)) % 1;
        const u = this._ex[i];
        const wav = this._wave96[((u * 95) | 0) % 96];
        const px = jNozX - u * plumeLen * 1.06;
        const py = cy + wav * nozR * (0.85 + u * 2.5) + this._ey[i] * nozR * (1.5 + u * 2.4);
        ctx.globalAlpha = (1 - u) * Math.min(1, 0.25 + thrustVis * 1.15);
        ctx.fillStyle = i % 3 === 0 ? pal.core : pal.inner;
        ctx.fillRect(px - (4 + thrustVis * 11), py, 4 + thrustVis * 11, this._esz[i]);
      }
      ctx.globalAlpha = 1;
    }

    // ------------------------------------------------------------------
    // PHOTOREAL SIDE-VIEW SKUNK WORKS F-22 RAPTOR (FACING RIGHT)
    // ------------------------------------------------------------------
    const uX = (frac) => jNozX + fuseLen * frac; // frac 0 = nozzle lip, 1 = nose tip
    const fuseTop = cy - nozR * 1.38;
    const fuseBot = cy + nozR * 1.18;

    // Far Canted Vertical Stabilizer (darker stealth silhouette in background)
    ctx.fillStyle = '#090e16';
    ctx.beginPath();
    ctx.moveTo(uX(0.32), fuseTop + 4);
    ctx.lineTo(uX(0.16), fuseTop - nozR * 2.65);
    ctx.lineTo(uX(0.03), fuseTop - nozR * 2.65);
    ctx.lineTo(uX(0.07), fuseTop + 4);
    ctx.closePath();
    ctx.fill();

    // Main RAM-Coated Titanium-Obsidian Fuselage Body (Nozzle Collar -> Chined Stealth Nose Tip!)
    const traceFuselage = () => {
      ctx.beginPath();
      ctx.moveTo(jNozX + nozR * 0.65, fuseTop + nozR * 0.16);
      ctx.lineTo(uX(0.35), fuseTop - nozR * 0.08);
      ctx.lineTo(uX(0.54), cy - nozR * 1.88);
      ctx.lineTo(uX(0.76), cy - nozR * 1.46);
      ctx.lineTo(uX(0.95), cy - nozR * 0.24);
      ctx.lineTo(jNoseX, cy + nozR * 0.04);
      ctx.lineTo(uX(0.92), cy + nozR * 0.34);
      ctx.lineTo(uX(0.68), cy + nozR * 0.92);
      ctx.lineTo(uX(0.34), fuseBot + nozR * 0.22);
      ctx.lineTo(jNozX + nozR * 0.65, fuseBot - nozR * 0.10);
      ctx.closePath();
    };
    ctx.fillStyle = this._lgrad(ctx, 'ab_fuse', jNozX, cy - nozR * 2.2, jNozX, fuseBot + 10, [
      0, '#3a4556', 0.24, '#1e2736', 0.56, '#101620', 0.88, '#253042', 1, '#090d13',
    ]);
    traceFuselage();
    ctx.fill();

    // Clipped Have Glass V RAM spray-coat mottling, stealth putty tape hatches, airflow grime & carbon soot
    ctx.save();
    traceFuselage();
    ctx.clip();

    const ramPat = getSurfacePattern(ctx, 'ram-stealth');
    if (ramPat) {
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = ramPat;
      ctx.fillRect(jNozX, fuseTop - nozR * 2.5, fuseLen + 40, nozR * 5.2);
      ctx.globalAlpha = 1;
    }

    // Contrasting Have Glass V maintenance RAM panel patches & lighter sealant putty tape borders
    const patchDefs = [
      [0.39, -0.95, 0.12, 1.35, 'rgba(72, 85, 106, 0.34)'],
      [0.14, -0.78, 0.16, 1.25, 'rgba(18, 25, 36, 0.42)'],
      [0.52, -0.58, 0.11, 0.88, 'rgba(62, 74, 94, 0.30)'],
      [0.29, 0.20, 0.15, 0.72, 'rgba(54, 65, 84, 0.32)'],
    ];
    for (const [pfX, pfY, pfW, pfH, pfCol] of patchDefs) {
      const px = uX(pfX), py = cy + nozR * pfY, pw = fuseLen * pfW, ph = nozR * pfH;
      ctx.fillStyle = pfCol;
      ctx.fillRect(px, py, pw, ph);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
      ctx.lineWidth = 1.1;
      ctx.strokeRect(px, py, pw, ph);
    }

    // Aftward horizontal directional airflow oil/dirt grime streaks trailing from panel seams & latches
    ctx.fillStyle = 'rgba(4, 7, 12, 0.38)';
    for (let g = 0; g < 11; g++) {
      const gx = uX(0.16 + ((g * 0.068) % 0.68));
      const gy = cy + (-0.95 + ((g * 0.37) % 1.85)) * nozR;
      const gLen = 24 + (g % 4) * 18;
      ctx.fillRect(gx - gLen, gy, gLen, 1.4);
    }

    // Heat-blued titanium aft engine shroud & carbon soot ahead of nozzle
    const heatG = this._lgrad(ctx, 'ab_heatshroud', jNozX, cy, uX(0.18), cy, [
      0, 'rgba(18, 14, 16, 0.82)', 0.45, 'rgba(78, 56, 48, 0.42)', 0.78, 'rgba(46, 62, 92, 0.28)', 1, 'rgba(0, 0, 0, 0)',
    ]);
    ctx.fillStyle = heatG;
    ctx.fillRect(jNozX, cy - nozR * 1.5, fuseLen * 0.22, nozR * 3.0);

    // Low-Vis Tactical USAF Star-and-Bars Roundel (mid-upper fuselage flank ahead of wing root)
    const rCx = uX(0.42), rCy = cy - nozR * 0.44, rSz = Math.max(7, nozR * 0.44);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.46)';
    ctx.fillRect(rCx - rSz * 1.9, rCy - rSz * 0.24, rSz * 3.8, rSz * 0.48);
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.42)';
    ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.arc(rCx, rCy, rSz * 0.82, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(203, 213, 225, 0.50)';
    ctx.beginPath();
    for (let s = 0; s < 10; s++) {
      const ang = -Math.PI * 0.5 + (s * Math.PI) / 5;
      const rr = s % 2 === 0 ? rSz * 0.76 : rSz * 0.30;
      const sx = rCx + Math.cos(ang) * rr, sy = rCy + Math.sin(ang) * rr;
      if (s === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fill();

    // Tactical Low-Vis Stencils: DANGER INTAKE + RESCUE arrow
    const stenPx = Math.max(7, (nozR * 0.34) | 0);
    ctx.font = `700 ${stenPx}px ${SKW_FONT_MONO}`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.52)';
    ctx.textAlign = 'left';
    ctx.fillText('◂DANGER INTAKE', uX(0.73), cy + nozR * 0.36);
    ctx.fillText('RESCUE▸', uX(0.74), cy - nozR * 0.86);
    ctx.restore();

    // Top Fuselage Catchlight & Leading-Edge Micro-Chipping Specular Highlights
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.38)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(uX(0.54), cy - nozR * 1.88);
    ctx.lineTo(uX(0.76), cy - nozR * 1.46);
    ctx.lineTo(uX(0.95), cy - nozR * 0.24);
    ctx.lineTo(jNoseX, cy + nozR * 0.04);
    ctx.stroke();

    // Nose Pitot / Radar Radome Cone Seam (darker weathered graphite radome paint)
    ctx.fillStyle = '#2c3748';
    ctx.beginPath();
    ctx.moveTo(uX(0.94), cy - nozR * 0.20);
    ctx.lineTo(jNoseX, cy + nozR * 0.04);
    ctx.lineTo(uX(0.94), cy + nozR * 0.26);
    ctx.closePath();
    ctx.fill();

    // Caret Air Intake Mouth, Bleed Boundary Splitter & Recessed S-Duct
    ctx.fillStyle = '#04060a';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(uX(0.72), cy + nozR * 0.14);
    ctx.lineTo(uX(0.64), cy + nozR * 0.18);
    ctx.lineTo(uX(0.60), cy + nozR * 0.86);
    ctx.lineTo(uX(0.68), cy + nozR * 0.90);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Gold-Indium Radar-Absorbent Bubble Canopy + Pilot HGU-55/P Helmet + ACES II Seat + HUD Combiner
    const canG = this._lgrad(ctx, 'ab_canopy', uX(0.56), cy - nozR * 2.35, uX(0.77), cy - nozR * 1.35, [
      0, '#451a03', 0.35, '#d97706', 0.58, '#fde047', 0.82, '#78350f', 1, '#0f172a',
    ]);
    ctx.fillStyle = canG;
    ctx.beginPath();
    ctx.moveTo(uX(0.53), cy - nozR * 1.72);
    ctx.quadraticCurveTo(uX(0.66), cy - nozR * 2.56, uX(0.77), cy - nozR * 1.38);
    ctx.lineTo(uX(0.55), cy - nozR * 1.48);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Pilot Ejection Seat Headrest + Helmet + Visor + HUD Combiner Glass inside canopy
    ctx.fillStyle = 'rgba(12, 16, 22, 0.82)';
    ctx.fillRect(uX(0.615), cy - nozR * 1.98, nozR * 0.38, nozR * 0.44);
    ctx.beginPath(); ctx.arc(uX(0.648), cy - nozR * 1.84, nozR * 0.25, 0, Math.PI * 2); ctx.fill();
    // Angled HUD Glass Combiner + subtle green phosphor glint
    ctx.strokeStyle = `rgba(74, 222, 128, ${(0.50 + thrust * 0.45).toFixed(2)})`;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(uX(0.715), cy - nozR * 1.48);
    ctx.lineTo(uX(0.70), cy - nozR * 1.78);
    ctx.stroke();

    // Canopy Specular Reflection Ribbon
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.46)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(uX(0.59), cy - nozR * 1.92);
    ctx.quadraticCurveTo(uX(0.66), cy - nozR * 2.24, uX(0.72), cy - nozR * 1.80);
    ctx.stroke();

    // Titanium Fuselage Panel Seams, Chine Line & Fastener Rivet Rows
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(jNoseX - 8, cy + nozR * 0.04);
    ctx.lineTo(uX(0.66), cy + nozR * 0.14);
    ctx.lineTo(jNozX + nozR * 0.72, cy + nozR * 0.06);
    ctx.moveTo(uX(0.42), fuseTop + 4); ctx.lineTo(uX(0.42), fuseBot);
    ctx.moveTo(uX(0.24), fuseTop + 4); ctx.lineTo(uX(0.24), fuseBot - 2);
    ctx.moveTo(uX(0.56), fuseTop + 8); ctx.lineTo(uX(0.56), fuseBot);
    ctx.stroke();

    ctx.fillStyle = 'rgba(203, 213, 225, 0.35)';
    for (let rv = 0; rv < 14; rv++) {
      ctx.fillRect(uX(0.16 + rv * 0.052), cy - nozR * 0.56, 1.3, 1.3);
      ctx.fillRect(uX(0.20 + rv * 0.048), cy + nozR * 0.62, 1.3, 1.3);
    }

    // Sawtooth RAM Radar-Absorbent Serrations
    ctx.fillStyle = '#1e293b';
    for (let s = 0; s < 4; s++) {
      const sx = uX(0.36 + s * 0.04);
      ctx.beginPath();
      ctx.moveTo(sx, cy - nozR * 0.25);
      ctx.lineTo(sx + nozR * 0.25, cy);
      ctx.lineTo(sx, cy + nozR * 0.25);
      ctx.closePath();
      ctx.fill();
    }

    // Near Vertical Stabilizer Tail Fin (Swept Back-Upward to Left) with Tail Code FF + Serial AF 06-142
    const traceNearTail = () => {
      ctx.beginPath();
      ctx.moveTo(uX(0.30), fuseTop + 6);
      ctx.lineTo(uX(0.14), fuseTop - nozR * 2.86);
      ctx.lineTo(uX(0.01), fuseTop - nozR * 2.86);
      ctx.lineTo(uX(0.05), fuseTop + 6);
      ctx.closePath();
    };
    ctx.fillStyle = this._lgrad(ctx, 'ab_tail', uX(0.26), fuseTop - nozR * 2.9, uX(0.02), fuseTop, [
      0, '#2d394d', 0.48, '#161f2e', 1, '#090d14',
    ]);
    traceNearTail();
    ctx.fill();

    ctx.save();
    traceNearTail();
    ctx.clip();
    if (ramPat) {
      ctx.globalAlpha = 0.65;
      ctx.fillStyle = ramPat;
      ctx.fillRect(uX(-0.02), fuseTop - nozR * 2.95, fuseLen * 0.36, nozR * 3.1);
      ctx.globalAlpha = 1;
    }
    // Langley 1st Fighter Wing Low-Vis Fin Band
    ctx.fillStyle = ac;
    ctx.fillRect(uX(0.0), fuseTop - nozR * 2.52, fuseLen * 0.24, nozR * 0.24);
    ctx.fillStyle = 'rgba(203, 213, 225, 0.36)';
    ctx.fillRect(uX(0.0), fuseTop - nozR * 2.55, fuseLen * 0.24, 1.5);
    ctx.fillRect(uX(0.0), fuseTop - nozR * 2.27, fuseLen * 0.24, 1.5);

    // Authentic Military Stencil Tail Code ('FF') & Serial Number ('AF 06-142')
    const tailCenterX = uX(0.13);
    const codePx = Math.max(11, (nozR * 0.72) | 0);
    const serPx = Math.max(8, (nozR * 0.38) | 0);
    ctx.textAlign = 'center';
    ctx.font = `800 ${codePx}px ${SKW_FONT_MONO}`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.68)';
    ctx.fillText('FF', tailCenterX, fuseTop - nozR * 1.48);
    ctx.font = `700 ${serPx}px ${SKW_FONT_MONO}`;
    ctx.fillStyle = 'rgba(186, 200, 218, 0.64)';
    ctx.fillText('AF 06-142', tailCenterX + uX(0.01) - uX(0.0), fuseTop - nozR * 0.92);

    // Leading-edge erosion glint along swept front fin spar
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.36)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(uX(0.30), fuseTop + 6);
    ctx.lineTo(uX(0.14), fuseTop - nozR * 2.86);
    ctx.stroke();
    ctx.restore();

    traceNearTail();
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.30)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    if (this._onset > 0.08) {
      ctx.fillStyle = pal.outer;
      ctx.beginPath(); ctx.arc(uX(0.06), fuseTop - nozR * 2.88, 3.5 + this._onset * 5, 0, Math.PI * 2); ctx.fill();
    }

    // Foreground Delta Wing & Horizontal Stabilator Profile (with weathered putty seam + NO STEP stencil)
    ctx.fillStyle = '#243044';
    ctx.beginPath();
    ctx.moveTo(uX(0.56), cy + nozR * 0.22);
    ctx.lineTo(uX(0.22), cy + nozR * 0.42);
    ctx.lineTo(uX(0.20), cy + nozR * 0.24);
    ctx.lineTo(uX(0.52), cy + nozR * 0.06);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.35)';
    ctx.stroke();
    ctx.font = `700 ${Math.max(6, (nozR * 0.24) | 0)}px ${SKW_FONT_MONO}`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.48)';
    ctx.textAlign = 'center';
    ctx.fillText('NO STEP', uX(0.35), cy + nozR * 0.27);

    // Articulated Heat-Tempered 2D Thrust-Vectoring Nozzle Petals at jNozX (Open wide on Bass/Thrust!)
    const petalExpand = 0.80 + this._bass * 0.30 + this._onset * 0.14;
    ctx.fillStyle = this._lgrad(ctx, 'ab_noz', jNozX, cy - nozR, jNozX + nozR * 0.85, cy + nozR, [
      0, '#121014', 0.35, '#46414b', 0.65, '#68594c', 0.85, '#3b4a62', 1, '#181c24',
    ]);
    ctx.beginPath();
    ctx.moveTo(jNozX + nozR * 0.78, cy - nozR * 1.12);
    ctx.lineTo(jNozX, cy - nozR * petalExpand);
    ctx.lineTo(jNozX, cy + nozR * petalExpand);
    ctx.lineTo(jNozX + nozR * 0.78, cy + nozR * 1.06);
    ctx.closePath();
    ctx.fill();

    // Metallic Nozzle Serrations & Internal Flameholder Ring Glow + carbon soot shading
    ctx.strokeStyle = 'rgba(10, 14, 22, 0.90)';
    ctx.lineWidth = 1.5;
    for (let p = -3; p <= 3; p++) {
      const py0 = cy + (p / 3.5) * nozR * 1.02;
      const py1 = cy + (p / 3.5) * nozR * petalExpand * 0.94;
      ctx.beginPath();
      ctx.moveTo(jNozX + nozR * 0.72, py0);
      ctx.lineTo(jNozX, py1);
      ctx.stroke();
    }
    if (thrust > 0.004) {
      ctx.strokeStyle = pal.core;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(jNozX + 1, cy - nozR * petalExpand * 0.88);
      ctx.lineTo(jNozX + 1, cy + nozR * petalExpand * 0.88);
      ctx.stroke();
    }

    // Bottom Mach Telemetry Acoustic Spectrum Bar with Peak Diamonds (above pills)
    const specW = Math.min(w * 0.74, 820);
    const specX = w * 0.5 - specW * 0.5;
    const specY = h - 76;
    const bw = specW / 64;
    for (let i = 0; i < 64; i++) {
      const v = this._spec64[i];
      const pk = this._peak64[i];
      const bh = v * 52;
      const bx = specX + i * bw + 1;
      ctx.fillStyle = i < 16 ? pal.mid : i < 42 ? pal.inner : pal.outer;
      ctx.globalAlpha = 0.25 + v * 0.75;
      if (bh > 1) ctx.fillRect(bx, specY - bh, Math.max(2, bw - 2), bh);
      if (pk > 0.03) {
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(bx, specY - pk * 52 - 2, Math.max(2, bw - 2), 2);
      }
    }
    ctx.globalAlpha = 1;

    const mach = thrust > 0.002 ? (1.18 + thrust * 2.12).toFixed(2) : '0.00';
    this._drawCornerCaption(
      ctx,
      'SKUNK WORKS F-22A RAPTOR · LEFT-VECTORED AFTERBURNER ACOUSTIC PLUME',
      `TURKEY-FEATHER 2D NOZZLE  ·  HEAT-HAZE REFRACTION  ·  AUDIO-WARPED MACH DIAMONDS  ·  MACH ${mach}`,
      ac
    );
    this._drawBottomPills(ctx, w, h, SKW_PLUME_PALS, this.plumePal, 'plumePal', ac);
  }

  /* ========================================================================
     2. SR-71B BLACKBIRD MACH 3.2 HABU COCKPIT & J58 TELEMETRY
     ======================================================================== */
  _drawSR71Cockpit(ctx, w, h, data) {
    const pal = SKW_SR71_PALS[this.sr71Pal];
    const ac = this.accentColor ? this.accentColor.hex : pal.phosphor;

    if (ambientBackdrop.enabled) {
      ambientBackdrop.render(ctx, w, h, this._energy, this._dt);
      ctx.fillStyle = 'rgba(3, 6, 12, 0.52)';
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.fillStyle = pal.bg;
      ctx.fillRect(0, 0, w, h);
    }

    // Center high-contrast cockpit console on ultrawide screens
    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 2.35, minPad: Math.max(20, Math.min(w, h) * 0.04) });

    // Stratospheric Canopy Frame Above
    const cowlY = ry + rh * 0.27;
    ctx.save();
    ctx.beginPath(); ctx.roundRect(rx, ry, rw, rh, 14); ctx.clip();

    ctx.fillStyle = this._lgrad(ctx, 'sr_sky', rx, ry, rx, cowlY, [
      0, '#010206', 0.62, '#07142b', 1, '#1e3a8a',
    ]);
    ctx.fillRect(rx, ry, rw, cowlY - ry);
    // Earth limb curvature glow
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(rx + rw * 0.5, cowlY + rh * 2.1, rh * 2.12, Math.PI * 1.4, Math.PI * 1.6);
    ctx.stroke();

    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = 'rgba(248, 250, 252, 0.78)';
      ctx.fillRect(rx + this._sx[i] * rw, ry + this._sy[i] * (cowlY - ry) * 0.75, 1.5, 1.5);
    }

    // Brushed Titanium Instrument Panel
    ctx.fillStyle = pal.bezel;
    ctx.fillRect(rx, cowlY, rw, ry + rh - cowlY);
    ctx.fillStyle = '#090b10';
    ctx.fillRect(rx, cowlY, rw, 5);

    // Corner Torx Screws
    drawChassisScrew(ctx, rx + 18, cowlY + 20, 5, 'dark');
    drawChassisScrew(ctx, rx + rw - 18, cowlY + 20, 5, 'dark');
    drawChassisScrew(ctx, rx + 18, ry + rh - 18, 5, 'dark');
    drawChassisScrew(ctx, rx + rw - 18, ry + rh - 18, 5, 'dark');

    // Center Tactical MFD (64-Band J58 Acoustic Spectrum + Peak Hold + Waveform)
    const mfdW = Math.min(540, rw * 0.44);
    const mfdH = Math.min(280, (ry + rh - cowlY) * 0.72);
    const mfdX = rx + rw * 0.5 - mfdW * 0.5;
    const mfdY = cowlY + (ry + rh - cowlY - mfdH) * 0.36;

    ctx.fillStyle = '#03060a';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(mfdX, mfdY, mfdW, mfdH, 8);
    ctx.fill();
    ctx.stroke();

    // MFD Grid
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.14)';
    ctx.lineWidth = 1;
    for (let g = 1; g < 4; g++) {
      const gy = mfdY + (mfdH * g) / 4;
      ctx.beginPath(); ctx.moveTo(mfdX + 8, gy); ctx.lineTo(mfdX + mfdW - 8, gy); ctx.stroke();
    }

    const barW = (mfdW - 28) / 64;
    for (let i = 0; i < 64; i++) {
      const v = this._spec64[i];
      const pk = this._peak64[i];
      const bh = v * (mfdH - 48);
      const bx = mfdX + 14 + i * barW;
      ctx.fillStyle = v > 0.78 ? pal.warn : (v > 0.50 ? pal.amber : ac);
      if (bh > 1) ctx.fillRect(bx, mfdY + mfdH - 14 - bh, Math.max(2, barW - 1.5), bh);
      if (pk > 0.02) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(bx, mfdY + mfdH - 14 - pk * (mfdH - 48) - 2, Math.max(2, barW - 1.5), 2);
      }
    }

    // MFD Upper Waveform
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 96; i++) {
      const wx = mfdX + 14 + (i / 95) * (mfdW - 28);
      const wy = mfdY + 34 + this._wave96[i] * 24;
      if (i === 0) ctx.moveTo(wx, wy); else ctx.lineTo(wx, wy);
    }
    ctx.stroke();
    drawOpticalGlassOverlay(ctx, mfdX, mfdY, mfdW, mfdH, 8, 0.08);

    // Left & Right Analog Mach / KEAS / J58 EGT Dials
    const dialR = Math.min(82, rw * 0.095, (ry + rh - cowlY) * 0.24);
    const leftX = rx + (mfdX - rx) * 0.50;
    const rightX = rx + rw - (mfdX - rx) * 0.50;
    const dialY1 = cowlY + (ry + rh - cowlY) * 0.30;
    const dialY2 = cowlY + (ry + rh - cowlY) * 0.73;

    this._drawAvionicsDial(ctx, leftX, dialY1, dialR, 'MACH', (1.1 + this._energy * 2.3).toFixed(2), this._energy, ac, pal.warn);
    this._drawAvionicsDial(ctx, leftX, dialY2, dialR * 0.86, 'J58 L', `${(620 + this._bass * 390) | 0}°C`, this._bass, pal.amber, pal.warn);
    this._drawAvionicsDial(ctx, rightX, dialY1, dialR, 'KEAS', `${(340 + this._mid * 520) | 0}`, this._mid, ac, pal.warn);
    this._drawAvionicsDial(ctx, rightX, dialY2, dialR * 0.86, 'J58 R', `${(620 + this._high * 390) | 0}°C`, this._high, pal.amber, pal.warn);

    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.roundRect(rx, ry, rw, rh, 14); ctx.stroke();

    this._drawCornerCaption(
      ctx,
      'LOCKHEED SR-71B BLACKBIRD · MACH 3.2 ASTRO-INERTIAL COCKPIT',
      'ALT 85,000 FT  ·  INLET SPIKE AUTO  ·  J58 AFTERBURNER TELEMETRY',
      ac
    );
    this._drawBottomPills(ctx, w, h, SKW_SR71_PALS, this.sr71Pal, 'sr71Pal', ac);
  }

  _drawAvionicsDial(ctx, cx, cy, r, label, read, val, col, warnCol) {
    ctx.fillStyle = '#05070c';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    for (let t = 0; t <= 16; t++) {
      const a = Math.PI * 0.75 + (t / 16) * Math.PI * 1.5;
      ctx.strokeStyle = t >= 13 ? warnCol : 'rgba(226, 232, 240, 0.58)';
      ctx.lineWidth = t % 4 === 0 ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r * 0.72), cy + Math.sin(a) * (r * 0.72));
      ctx.lineTo(cx + Math.cos(a) * (r * 0.90), cy + Math.sin(a) * (r * 0.90));
      ctx.stroke();
    }

    const nA = Math.PI * 0.75 + Math.min(1, val) * Math.PI * 1.5;
    ctx.strokeStyle = val > 0.78 ? warnCol : col;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(nA) * (r * 0.78), cy + Math.sin(nA) * (r * 0.78));
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.11, 0, Math.PI * 2); ctx.fill();

    ctx.font = `700 ${Math.max(9, (r * 0.19) | 0)}px ${SKW_FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(203, 213, 225, 0.75)';
    ctx.fillText(label, cx, cy - r * 0.25);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(read, cx, cy + r * 0.48);

    const dialDust = getSurfacePattern(ctx, 'glass-dust');
    if (dialDust) {
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, r - 2, 0, Math.PI * 2); ctx.clip();
      ctx.globalAlpha = 0.35; ctx.fillStyle = dialDust; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
      ctx.restore();
    }
  }

  /* ========================================================================
     3. F-117A NIGHTHAWK FACETED STEALTH AIRFRAME & POLAR RCS RANGE
     ======================================================================== */
  _drawF117Stealth(ctx, w, h, data) {
    const pal = SKW_F117_PALS[this.f117Pal];
    const ac = this.accentColor ? this.accentColor.hex : pal.lobe;

    ctx.fillStyle = this._rgrad(ctx, 'f117_bg', w * 0.5, h * 0.46, 20, w * 0.5, h * 0.46, Math.max(w, h) * 0.72, [
      0, pal.bg0, 1, pal.bg1,
    ]);
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5, cy = h * 0.46;
    const R = Math.min(w, h) * 0.37;

    // Polar Radar Cross-Section (RCS) dBsm Rings
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
    ctx.lineWidth = 1;
    for (let r = 1; r <= 4; r++) {
      ctx.beginPath();
      ctx.arc(cx, cy, (R * r) / 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R);
      ctx.stroke();
    }

    // Phosphor Sweep Trail Wedge
    const swAng = this._time * 1.45;
    for (let k = 0; k < 8; k++) {
      const a0 = swAng - k * 0.08;
      const a1 = swAng - (k + 1) * 0.08;
      ctx.fillStyle = ac;
      ctx.globalAlpha = (1 - k / 8) * (0.12 + this._energy * 0.14);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, R, a1, a0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 64-Band Polar RCS Scatter Lobe + Peak Envelope
    ctx.strokeStyle = ac;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    for (let i = 0; i <= 64; i++) {
      const idx = i % 64;
      const ang = (idx / 64) * Math.PI * 2 - Math.PI * 0.5;
      const spec = this._spec64[idx];
      const rad = R * (0.26 + spec * 0.72);
      const px = cx + Math.cos(ang) * rad;
      const py = cy + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.save();
    ctx.globalAlpha = 0.18 + this._energy * 0.14;
    ctx.fillStyle = ac;
    ctx.fill();
    ctx.restore();

    // Central Faceted F-117A Nighthawk Planform (Top-Down Stealth Geometry + RAM Weathering + HO 84-0812)
    const s = R * (0.50 + this._bass * 0.05);
    const traceF117 = () => {
      ctx.beginPath();
      ctx.moveTo(cx, cy - s * 1.15);
      ctx.lineTo(cx + s * 1.18, cy + s * 0.52);
      ctx.lineTo(cx + s * 0.62, cy + s * 0.85);
      ctx.lineTo(cx + s * 0.34, cy + s * 0.62);
      ctx.lineTo(cx, cy + s * 0.82);
      ctx.lineTo(cx - s * 0.34, cy + s * 0.62);
      ctx.lineTo(cx - s * 0.62, cy + s * 0.85);
      ctx.lineTo(cx - s * 1.18, cy + s * 0.52);
      ctx.closePath();
    };
    ctx.fillStyle = '#0c111b';
    traceF117();
    ctx.fill();
    ctx.save();
    traceF117();
    ctx.clip();
    const f117Ram = getSurfacePattern(ctx, 'ram-stealth');
    if (f117Ram) {
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = f117Ram;
      ctx.fillRect(cx - s * 1.25, cy - s * 1.25, s * 2.5, s * 2.2);
      ctx.globalAlpha = 1;
    }
    ctx.font = `700 ${Math.max(8, (s * 0.11) | 0)}px ${SKW_FONT_MONO}`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.52)';
    ctx.textAlign = 'center';
    ctx.fillText('HO 84-0812', cx, cy + s * 0.38);
    ctx.restore();

    traceF117();
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Facet Ridge Lines
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.38)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, cy - s * 1.15); ctx.lineTo(cx, cy + s * 0.82);
    ctx.moveTo(cx, cy - s * 0.45); ctx.lineTo(cx + s * 0.62, cy + s * 0.85);
    ctx.moveTo(cx, cy - s * 0.45); ctx.lineTo(cx - s * 0.62, cy + s * 0.85);
    ctx.moveTo(cx - s * 0.32, cy - s * 0.18); ctx.lineTo(cx + s * 0.32, cy - s * 0.18);
    ctx.stroke();

    // Sweeping Radar Vector Line
    ctx.strokeStyle = pal.threat;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(swAng) * R, cy + Math.sin(swAng) * R);
    ctx.stroke();

    // Flanking Ultrawide RCS Return Spectral Columns (Left & Right MFDs when wide enough)
    if (w > cx + R + 120) {
      const mW = Math.min(180, w - (cx + R) - 56);
      const mH = R * 1.45;
      const mY = cy - mH * 0.5;
      const bH = mH / 32;
      for (const sideX of [28, w - 28 - mW]) {
        ctx.fillStyle = 'rgba(4, 8, 16, 0.65)';
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
        ctx.beginPath(); ctx.roundRect(sideX, mY, mW, mH, 6); ctx.fill(); ctx.stroke();
        for (let i = 0; i < 32; i++) {
          const v = this._spec64[i * 2];
          const bw = v * (mW - 16);
          ctx.fillStyle = v > 0.72 ? pal.threat : ac;
          ctx.fillRect(sideX + 8, mY + mH - (i + 1) * bH + 1, bw, Math.max(2, bH - 2));
        }
      }
    }

    this._drawCornerCaption(
      ctx,
      'SKUNK WORKS F-117A NIGHTHAWK · FACETED RCS RANGE',
      'HOPELESS DIAMOND POLAR RETURN  ·  STEALTH -40 dBsm',
      ac
    );
    this._drawBottomPills(ctx, w, h, SKW_F117_PALS, this.f117Pal, 'f117Pal', ac);
  }

  /* ========================================================================
     4. F-22A RAPTOR 2D THRUST-VECTORING & HOLOGRAPHIC HMCS HUD
     ======================================================================== */
  _drawF22Hud(ctx, w, h, data) {
    const pal = SKW_F22_PALS[this.f22Pal];
    const ac = this.accentColor ? this.accentColor.hex : pal.hud;

    ctx.fillStyle = this._lgrad(ctx, 'f22_sky', 0, 0, 0, h, [
      0, pal.sky0, 1, pal.sky1,
    ]);
    ctx.fillRect(0, 0, w, h);

    // Wide Synth-FLIR Horizon Terrain Line driven by 64-band Spectrum
    const cy = h * 0.46;
    ctx.strokeStyle = ac;
    ctx.globalAlpha = 0.28 + this._energy * 0.35;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 64; i++) {
      const px = (i / 63) * w;
      const py = h * 0.72 - this._spec64[i] * (h * 0.16);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;

    const roll = this._balance * 0.38;
    const pitchOff = (this._bass - this._high) * 44;

    // Collimated Pitch Ladder
    ctx.save();
    ctx.translate(w * 0.5, cy + pitchOff);
    ctx.rotate(roll);
    ctx.strokeStyle = ac;
    ctx.lineWidth = 1.6;
    ctx.font = `700 10px ${SKW_FONT_MONO}`;
    ctx.fillStyle = ac;
    for (let deg = -20; deg <= 20; deg += 10) {
      const y = -deg * 4.6;
      const gap = 46;
      const bar = deg === 0 ? 150 : 78;
      ctx.beginPath();
      ctx.moveTo(-bar, y); ctx.lineTo(-gap, y);
      ctx.moveTo(gap, y); ctx.lineTo(bar, y);
      ctx.stroke();
      if (deg !== 0) {
        ctx.textAlign = 'right'; ctx.fillText(`${deg}`, -bar - 8, y + 3);
        ctx.textAlign = 'left';  ctx.fillText(`${deg}`, bar + 8, y + 3);
      }
    }
    ctx.restore();

    // Central F-22 APG-77 AESA Spectrum Bore-Sight Ring with Peak Pips
    const cx = w * 0.5;
    const hudR = Math.min(w, h) * 0.21;
    ctx.strokeStyle = ac;
    ctx.lineWidth = 1.8;
    for (let i = 0; i < 64; i++) {
      const ang = (i / 64) * Math.PI * 2 - Math.PI * 0.5;
      const v = this._spec64[i];
      const pk = this._peak64[i];
      const r0 = hudR;
      const r1 = hudR + v * (hudR * 0.62);
      const rPk = hudR + pk * (hudR * 0.62);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
      ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.stroke();
      if (pk > 0.04) {
        ctx.fillStyle = pal.hot;
        ctx.fillRect(cx + Math.cos(ang) * rPk - 1.5, cy + Math.sin(ang) * rPk - 1.5, 3, 3);
      }
    }

    // Left Speed & Right Altitude Vertical HUD Tapes
    const tapeW = 48, tapeH = Math.min(280, h * 0.44);
    const tY = cy - tapeH * 0.5;
    for (const [tx, val, lbl] of [[Math.max(36, cx - hudR * 2.1), this._energy, 'MACH'], [Math.min(w - 84, cx + hudR * 2.1 - tapeW), this._bass, 'G-LD']]) {
      ctx.strokeStyle = ac; ctx.lineWidth = 1.2;
      ctx.strokeRect(tx, tY, tapeW, tapeH);
      const fillH = Math.min(1, val * 1.15) * (tapeH - 8);
      ctx.fillStyle = val > 0.78 ? pal.warn : ac;
      ctx.fillRect(tx + 6, tY + tapeH - 4 - fillH, tapeW - 12, fillH);
      ctx.font = `700 9px ${SKW_FONT_MONO}`;
      ctx.fillStyle = ac; ctx.textAlign = 'center';
      ctx.fillText(lbl, tx + tapeW * 0.5, tY - 8);
    }

    // Bottom-Left & Bottom-Right 2D Thrust-Vectoring Paddle Indicators
    const vecDeg = (this._balance * 20).toFixed(1);
    ctx.font = `700 11px ${SKW_FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = pal.hot;
    ctx.fillText(`TV PITCH: ${vecDeg}°`, 28, h - 84);
    ctx.fillText(`MACH ${(1.5 + this._energy * 0.9).toFixed(2)} SUPERCRUISE`, 28, h - 66);

    ctx.textAlign = 'right';
    ctx.fillStyle = ac;
    ctx.fillText(`AOA ${(4 + this._bass * 24).toFixed(1)}°`, w - 28, h - 84);
    ctx.fillText(`G-LOAD ${(1.0 + this._energy * 7.8).toFixed(1)}G`, w - 28, h - 66);

    this._drawCornerCaption(
      ctx,
      'LOCKHEED MARTIN F-22A RAPTOR · HMCS & 2D THRUST-VECTORING HUD',
      'AN/APG-77 AESA SPECTRAL RADAR  ·  20° VECTORING PADDLES',
      ac
    );
    this._drawBottomPills(ctx, w, h, SKW_F22_PALS, this.f22Pal, 'f22Pal', ac);
  }
}
