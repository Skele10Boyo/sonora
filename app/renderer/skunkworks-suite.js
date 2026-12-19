// Sonora — Skunk Works Aerospace & Supersonic Jet Suite
// 4 Photorealistic Aviation Visualizers (100% U.S. Imperial Standard Units: FT, KTS, °F, PSI, IN):
//   1. jet-afterburner-side : Lockheed Martin F-22A Raptor (FF / AF 06-142) Photoreal Profile & F119 Mach-Diamond Plume
//   2. jet-sr71-mach3       : Lockheed SR-71A/B Blackbird (AF 61-7972) Stratosphere Cruise & Properly Scaled Habu Cockpit
//   3. jet-f117-stealth-rcs : Lockheed F-117A Nighthawk Photoreal Planform & 360° Polar Radar Cross-Section Range
//   4. jet-f22-vector-hud   : F-22A Raptor BAE Wide-Angle Holographic HUD Combiner, ICP Glareshield & 2D Thrust-Vectoring

import {
  drawOpticalGlassOverlay,
  drawChassisScrew,
  getSurfacePattern,
  drawAeroEmblem,
} from './brand-emblems.js';
import { getKeyedSprite } from './scene-plates.js';

const SKW_FONT_MONO = '"JetBrains Mono", "SF Mono", "Cascadia Mono", Consolas, monospace';

const SKW_PLUME_PALS = [
  {
    name: 'F119 AFTERBURNER',
    sky0: '#040814', sky1: '#0c1d38', sky2: '#1f3b61',
    core: '#ffffff', inner: '#fef08a', mid: '#38bdf8', outer: '#f97316',
    shock: '#e0f2fe', accent: '#38bdf8',
  },
  {
    name: 'JP-7 BLUE-CORE',
    sky0: '#02050d', sky1: '#08152b', sky2: '#12284a',
    core: '#ffffff', inner: '#bae6fd', mid: '#60a5fa', outer: '#a855f7',
    shock: '#f0f9ff', accent: '#60a5fa',
  },
  {
    name: 'EDWARDS DUSK',
    sky0: '#0a0712', sky1: '#231730', sky2: '#5a2d3c',
    core: '#ffffff', inner: '#fde047', mid: '#fb923c', outer: '#dc2626',
    shock: '#fffbeb', accent: '#fb923c',
  },
];

const SKW_SR71_PALS = [
  { name: 'HABU PHOSPHOR', bg: '#0b0e14', phosphor: '#4ade80', amber: '#fbbf24', warn: '#ef4444' },
  { name: 'NVG CYAN',      bg: '#060c0b', phosphor: '#22d3ee', amber: '#34d399', warn: '#f43f5e' },
  { name: 'RED FLOOD',     bg: '#100709', phosphor: '#fb7185', amber: '#fb923c', warn: '#fef08a' },
];

const SKW_F117_PALS = [
  { name: 'X-BAND STEALTH', bg: '#03080d', grid: 'rgba(56, 189, 248, 0.22)', beam: '#38bdf8', lobe: '#22d3ee', warn: '#f43f5e' },
  { name: 'NVG PHOSPHOR',   bg: '#030a06', grid: 'rgba(74, 222, 128, 0.22)', beam: '#4ade80', lobe: '#86efac', warn: '#fbbf24' },
  { name: 'TONOPAH AMBER',  bg: '#0b0703', grid: 'rgba(251, 191, 36, 0.22)', beam: '#fbbf24', lobe: '#fde047', warn: '#ef4444' },
];

const SKW_F22_PALS = [
  { name: 'BAE EMERALD HUD', hud: '#34f59a', warn: '#fbbf24', danger: '#f43f5e', sky0: '#040a16', sky1: '#102442' },
  { name: 'NVG CYAN HUD',    hud: '#38e8ff', warn: '#fde047', danger: '#fb7185', sky0: '#030812', sky1: '#0c2038' },
  { name: 'DAYLIGHT AMBER',  hud: '#fbbf24', warn: '#fb923c', danger: '#ef4444', sky0: '#100b08', sky1: '#2d1c16' },
];

export class SkunkWorksSuiteEngine {
  constructor() {
    this.isLight = false;
    this.showEqLine = true;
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

    this._spec48 = new Float32Array(48);
    this._peak48 = new Float32Array(48);
    this._wave64 = new Float32Array(64);
    this._energy = 0;
    this._bass = 0;
    this._mid = 0;
    this._high = 0;
    this._balance = 0;
    this._radarAngle = -Math.PI * 0.5;
    this._streamOffset = 0;
  }

  reset() {
    this._spec48.fill(0);
    this._peak48.fill(0);
    this._wave64.fill(0);
    this._energy = 0;
    this._bass = 0;
    this._mid = 0;
    this._high = 0;
    this._balance = 0;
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
          this.onAction?.('toast', `HUD Optics: ${SKW_F22_PALS[this.f22Pal].name}`);
          return true;
        }
      }
    }
    return false;
  }

  _updateAudio(data) {
    const silent = !data || (data.rmsLin || 0) <= 0.00012;
    const dec = Math.exp(-this._dt * 22);
    this._radarAngle += this._dt * (1.05 + this._energy * 0.9);
    // Calm, stately airflow cruise velocity (NOT frantic streaking!)
    this._streamOffset += this._dt * (95 + this._energy * 140);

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
      for (let i = 0; i < 48; i++) {
        let v = this._spec48[i] * dec;
        if (v < 0.0015) v = 0;
        this._spec48[i] = v;
        let pk = Math.max(v, this._peak48[i] * dec);
        if (pk < 0.0015) pk = 0;
        this._peak48[i] = pk;
      }
      for (let i = 0; i < 64; i++) {
        const w = this._wave64[i] * dec;
        this._wave64[i] = Math.abs(w) < 0.0015 ? 0 : w;
      }
      return;
    }

    const att = 1 - Math.exp(-this._dt * 30);
    const rel = 1 - Math.exp(-this._dt * 16);
    const eTgt = Math.min(1, (data.rmsLin || 0) * 3.8);
    this._energy += (eTgt - this._energy) * (eTgt > this._energy ? att : rel);
    this._bass += ((data.bass || 0) - this._bass) * att;
    this._mid += ((data.mid || 0) - this._mid) * att;
    this._high += ((data.high || 0) - this._high) * att;
    this._balance += ((data.lrBalance || 0) - this._balance) * (1 - Math.exp(-this._dt * 8));

    const sFloat = data.specSmooth;
    const fBytes = data.freqMain;
    const nBins = sFloat ? sFloat.length : (fBytes ? fBytes.length : 1024);
    const binHz = ((data.sampleRate || 48000) * 0.5) / Math.max(1, nBins);
    const minLog = Math.log10(28);
    const spanLog = Math.log10(17000) - minLog;
    const pkFall = 0.72 * this._dt;

    for (let i = 0; i < 48; i++) {
      const f0 = Math.pow(10, minLog + (i / 48) * spanLog);
      const f1 = Math.pow(10, minLog + ((i + 1) / 48) * spanLog);
      const b0 = Math.min(nBins - 1, Math.max(1, (f0 / binHz) | 0));
      const b1 = Math.min(nBins - 1, Math.max(b0, (f1 / binHz) | 0));
      let pk = 0, sum = 0, cnt = 0;
      for (let b = b0; b <= b1; b++) {
        const val = sFloat ? sFloat[b] : (fBytes ? fBytes[b] / 255 : 0);
        if (val > pk) pk = val;
        sum += val;
        cnt++;
      }
      const tgt = cnt ? Math.min(1, Math.pow(pk * 0.6 + (sum / cnt) * 0.4, 0.84) * (1.02 + (i / 48) * 0.34)) : 0;
      const prev = this._spec48[i];
      const next = prev + (tgt - prev) * (tgt > prev ? att : rel);
      this._spec48[i] = next < 0.0015 ? 0 : next;
      this._peak48[i] = Math.max(this._spec48[i], this._peak48[i] - pkFall);
    }

    const tL = data.timeL;
    if (tL && tL.length) {
      const step = Math.max(1, (tL.length / 64) | 0);
      for (let i = 0; i < 64; i++) {
        this._wave64[i] += ((tL[(i * step) % tL.length] || 0) - this._wave64[i]) * att;
      }
    }
  }

  _drawStars(ctx, w, maxY, count = 70) {
    ctx.fillStyle = 'rgba(226, 238, 255, 0.75)';
    for (let i = 0; i < count; i++) {
      const h1 = Math.sin(i * 127.1 + 311.7) * 43758.5453;
      const h2 = Math.sin(i * 269.5 + 183.3) * 43758.5453;
      const sx = (h1 - Math.floor(h1)) * w;
      const sy = (h2 - Math.floor(h2)) * maxY;
      const r = (i % 7 === 0) ? 1.5 : 0.9;
      ctx.globalAlpha = 0.25 + ((i * 37) % 100) * 0.006;
      ctx.fillRect(sx, sy, r, r);
    }
    ctx.globalAlpha = 1;
  }

  _drawMachPlume(ctx, nozX, nozY, maxLen, nozH, pal, intensity) {
    const len = maxLen * (0.28 + intensity * 0.72);
    if (len < 12) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Outer ionized plasma envelope
    const outerG = ctx.createLinearGradient(nozX, nozY, nozX - len, nozY);
    outerG.addColorStop(0, pal.inner);
    outerG.addColorStop(0.24, pal.mid);
    outerG.addColorStop(0.62, pal.outer);
    outerG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = outerG;
    ctx.globalAlpha = 0.42 + intensity * 0.46;
    ctx.beginPath();
    ctx.moveTo(nozX + 4, nozY - nozH * 0.52);
    ctx.quadraticCurveTo(nozX - len * 0.35, nozY - nozH * 0.70, nozX - len, nozY);
    ctx.quadraticCurveTo(nozX - len * 0.35, nozY + nozH * 0.70, nozX + 4, nozY + nozH * 0.52);
    ctx.closePath();
    ctx.fill();

    // Hot supersonic inner core
    const coreLen = len * 0.78;
    const coreG = ctx.createLinearGradient(nozX, nozY, nozX - coreLen, nozY);
    coreG.addColorStop(0, '#ffffff');
    coreG.addColorStop(0.45, pal.inner);
    coreG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = coreG;
    ctx.globalAlpha = 0.62 + intensity * 0.35;
    ctx.beginPath();
    ctx.moveTo(nozX + 2, nozY - nozH * 0.30);
    ctx.lineTo(nozX - coreLen, nozY);
    ctx.lineTo(nozX + 2, nozY + nozH * 0.30);
    ctx.closePath();
    ctx.fill();

    // Authentic standing Mach shock diamonds modulated by frequency bands
    const diamonds = 7;
    for (let d = 0; d < diamonds; d++) {
      const frac = (d + 0.55) / (diamonds + 0.6);
      const dx = nozX - frac * len * 0.88;
      const bandBoost = this._spec48[d * 5] || 0;
      const rx = (len / (diamonds * 2.5)) * (1 - frac * 0.42) * (0.85 + bandBoost * 0.35);
      const ry = nozH * 0.42 * (1 - frac * 0.58) * (0.82 + bandBoost * 0.38);
      const dg = ctx.createRadialGradient(dx, nozY, 1, dx, nozY, Math.max(rx, ry));
      dg.addColorStop(0, '#ffffff');
      dg.addColorStop(0.45, pal.shock);
      dg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = dg;
      ctx.globalAlpha = (1 - frac * 0.72) * (0.48 + intensity * 0.48);
      ctx.beginPath();
      ctx.ellipse(dx, nozY, Math.max(4, rx), Math.max(2, ry), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawAircraftDial(ctx, cx, cy, r, opts) {
    const { value, min, max, label, unit, redStart = 0.82, needleCol = '#f8fafc', accent = '#4ade80', subReadout = '' } = opts;
    ctx.save();

    // Recessed machined aircraft bezel ring
    ctx.fillStyle = '#080b10';
    ctx.beginPath(); ctx.arc(cx, cy, r + 4, 0, Math.PI * 2); ctx.fill();
    const bezG = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    bezG.addColorStop(0, '#475569'); bezG.addColorStop(0.5, '#1e2633'); bezG.addColorStop(1, '#090d14');
    ctx.strokeStyle = bezG; ctx.lineWidth = Math.max(3, r * 0.065);
    ctx.beginPath(); ctx.arc(cx, cy, r + 1.5, 0, Math.PI * 2); ctx.stroke();

    // Anti-reflective matte-black Mil-Spec instrument dial face
    const faceG = ctx.createRadialGradient(cx, cy - r * 0.25, r * 0.08, cx, cy, r);
    faceG.addColorStop(0, '#181e28'); faceG.addColorStop(1, '#080b10');
    ctx.fillStyle = faceG;
    ctx.beginPath(); ctx.arc(cx, cy, r - 1.5, 0, Math.PI * 2); ctx.fill();

    // Calibrated 270° instrument sweep (135° to 405°)
    const a0 = Math.PI * 0.75;
    const span = Math.PI * 1.5;
    const majorTicks = 10;
    const minorTicks = 40;

    for (let i = 0; i <= minorTicks; i++) {
      const t = i / minorTicks;
      const a = a0 + t * span;
      const isMajor = i % 4 === 0;
      const isRed = t >= redStart;
      const rOut = r * 0.88;
      const rIn = r * (isMajor ? 0.72 : 0.80);
      ctx.strokeStyle = isRed ? '#ef4444' : (isMajor ? '#f1f5f9' : 'rgba(203, 213, 225, 0.45)');
      ctx.lineWidth = isMajor ? Math.max(1.8, r * 0.028) : Math.max(1.0, r * 0.015);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn);
      ctx.lineTo(cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut);
      ctx.stroke();
    }

    // Crisp numeric scale markings around dial perimeter
    const numFont = Math.max(8.5, Math.round(r * 0.126));
    ctx.font = `700 ${numFont}px ${SKW_FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= majorTicks; i += 2) {
      const t = i / majorTicks;
      const a = a0 + t * span;
      const valNum = min + t * (max - min);
      const txt = max <= 5 ? valNum.toFixed(1) : Math.round(valNum).toString();
      ctx.fillStyle = t >= redStart ? '#fca5a5' : '#cbd5e1';
      ctx.fillText(txt, cx + Math.cos(a) * (r * 0.59), cy + Math.sin(a) * (r * 0.59));
    }
    ctx.textBaseline = 'alphabetic';

    // Upper instrument title
    ctx.font = `700 ${Math.max(9, Math.round(r * 0.135))}px ${SKW_FONT_MONO}`;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.84)';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, cy - r * 0.22);

    // Lower digital drum readout inside open bottom cavity (narrowed for clean clearance from outer scale numerals)
    const drumW = r * 0.64;
    const drumH = Math.max(16, r * 0.23);
    const drumY = cy + r * 0.30;
    ctx.fillStyle = '#05070b';
    ctx.beginPath(); ctx.roundRect(cx - drumW * 0.5, drumY, drumW, drumH, 3); ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.font = `800 ${Math.max(10, Math.round(r * 0.155))}px ${SKW_FONT_MONO}`;
    ctx.fillStyle = accent;
    ctx.textAlign = 'center';
    ctx.fillText(subReadout || `${max <= 5 ? value.toFixed(2) : Math.round(value)}`, cx, drumY + drumH * 0.74);

    if (unit) {
      ctx.font = `700 ${Math.max(7.5, Math.round(r * 0.11))}px ${SKW_FONT_MONO}`;
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(unit, cx, cy + r * 0.74);
    }

    // Precision tapered aircraft needle + counterweight
    const norm = Math.max(0, Math.min(1, (value - min) / Math.max(0.0001, max - min)));
    const na = a0 + norm * span;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(na);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.moveTo(-r * 0.18, 2); ctx.lineTo(r * 0.80, 2); ctx.lineTo(-r * 0.18, 6);
    ctx.closePath(); ctx.fill();

    ctx.fillStyle = needleCol;
    ctx.beginPath();
    ctx.moveTo(-r * 0.22, -r * 0.045);
    ctx.lineTo(r * 0.82, -r * 0.012);
    ctx.lineTo(r * 0.82, r * 0.012);
    ctx.lineTo(-r * 0.22, r * 0.045);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Brushed titanium center cap
    const capG = ctx.createRadialGradient(cx - r * 0.04, cy - r * 0.04, 1, cx, cy, r * 0.12);
    capG.addColorStop(0, '#94a3b8'); capG.addColorStop(1, '#1e293b');
    ctx.fillStyle = capG;
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.11, 0, Math.PI * 2); ctx.fill();

    // Subtle curved instrument glass sheen
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.beginPath(); ctx.ellipse(cx - r * 0.2, cy - r * 0.35, r * 0.52, r * 0.24, -0.35, 0, Math.PI * 2); ctx.fill();

    ctx.restore();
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
      case 'jet-afterburner-side': this._drawF22SideView(ctx, w, h, trackTitle); break;
      case 'jet-sr71-mach3':       this._drawSr71Cockpit(ctx, w, h, trackTitle); break;
      case 'jet-f117-stealth-rcs': this._drawF117StealthRcs(ctx, w, h, trackTitle); break;
      case 'jet-f22-vector-hud':   this._drawF22VectorHud(ctx, w, h, trackTitle); break;
      default:                     this._drawF22SideView(ctx, w, h, trackTitle); break;
    }
  }

  /* 1. LOCKHEED MARTIN F-22A RAPTOR (FF / AF 06-142) — Photoreal Side Profile & F119 Plume */
  _drawF22SideView(ctx, w, h, trackTitle) {
    const pal = SKW_PLUME_PALS[this.plumePal];
    const ac = this.accentColor ? this.accentColor.hex : pal.accent;

    // Deep high-altitude dusk sky gradient
    const skyG = this._lgrad(ctx, 'f22_sky', 0, 0, 0, h, [0, pal.sky0, 0.56, pal.sky1, 0.88, pal.sky2, 1, '#09111f']);
    ctx.fillStyle = skyG;
    ctx.fillRect(0, 0, w, h);

    this._drawStars(ctx, w, h * 0.42, 65);

    // Subtle atmospheric high-altitude cirrus cloud deck near horizon
    const horY = h * 0.80;
    const hazeG = this._lgrad(ctx, 'f22_haze', 0, horY - h * 0.14, 0, h, [0, 'rgba(56,189,248,0)', 0.55, 'rgba(148,197,255,0.12)', 1, 'rgba(7,12,24,0.85)']);
    ctx.fillStyle = hazeG;
    ctx.fillRect(0, horY - h * 0.14, w, h - (horY - h * 0.14));

    // Calm, stately laminar aerodynamic streamlines (gentle drift, never hyper-speed!)
    ctx.save();
    for (let i = 0; i < 14; i++) {
      const sy = h * (0.14 + (i / 13) * 0.62);
      const lineLen = 90 + (i % 4) * 55;
      const sx = w - ((this._streamOffset * (0.55 + (i % 3) * 0.22) + i * 213) % (w + lineLen));
      const lg = ctx.createLinearGradient(sx, sy, sx + lineLen, sy);
      lg.addColorStop(0, 'rgba(186, 230, 253, 0)');
      lg.addColorStop(0.5, `rgba(186, 230, 253, ${(0.04 + this._energy * 0.09).toFixed(3)})`);
      lg.addColorStop(1, 'rgba(186, 230, 253, 0)');
      ctx.strokeStyle = lg;
      ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + lineLen, sy); ctx.stroke();
    }
    ctx.restore();

    // Scale F-22A proportionally to viewport (works on 16:9 AND 21:9/32:9 ultrawides!)
    const spr = getKeyedSprite('sprite-f22', { threshold: 18, maxDim: 1500 });
    const hudH = Math.max(66, Math.min(92, h * 0.11));
    const skyUsableH = h - hudH - 20;
    const targetW = Math.min(w * 0.58, skyUsableH * 1.95);
    const aspect = spr ? spr.aspect : 2.85;
    const drawW = targetW;
    const drawH = drawW / aspect;
    const bobY = Math.sin(this._time * 1.35) * (3 + this._bass * 6);
    const jetX = w * 0.58 - drawW * 0.5;
    const jetY = skyUsableH * 0.50 - drawH * 0.5 + bobY;

    // F119-PW-100 Mach-diamond afterburner plume anchored cleanly at left rear exhaust nozzle
    const nozX = jetX + drawW * 0.13;
    const nozY = jetY + drawH * 0.65;
    const maxPlumeLen = Math.max(160, jetX + drawW * 0.08);
    this._drawMachPlume(ctx, nozX, nozY, maxPlumeLen, Math.max(18, drawH * 0.16), pal, Math.min(1, 0.22 + this._bass * 0.65 + this._energy * 0.45));

    // Composite photorealistic Have Glass V F-22A Raptor
    if (spr && spr.ready) {
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(spr.canvas, jetX, jetY, drawW, drawH);
      // Warm orange-amber afterburner bounce glow on rear horizontal tailplane
      if (this._energy > 0.05) {
        const bounce = ctx.createRadialGradient(nozX, nozY, 4, nozX + drawW * 0.06, nozY, Math.max(8, drawH * 0.42));
        bounce.addColorStop(0, `rgba(251, 146, 60, ${(0.18 + this._energy * 0.25).toFixed(3)})`);
        bounce.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalCompositeOperation = 'screen';
        ctx.fillStyle = bounce;
        ctx.fillRect(nozX - 20, nozY - drawH * 0.45, drawW * 0.28, drawH * 0.85);
      }
      ctx.restore();
    }

    // Subtle audio-reactive acoustic shockwave spectrum ribbon along horizon (honors showEqLine!)
    if (this.showEqLine !== false) {
      const waveBaseY = skyUsableH - 18;
      ctx.beginPath();
      for (let i = 0; i < 48; i++) {
        const px = (i / 47) * w;
        const py = waveBaseY - this._spec48[i] * Math.min(68, skyUsableH * 0.14);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = ac;
      ctx.globalAlpha = 0.62;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Bottom USAF Flight-Test Telemetry Strip (100% U.S. Imperial Units)
    const barY = h - hudH;
    ctx.fillStyle = 'rgba(7, 11, 19, 0.90)';
    ctx.fillRect(0, barY, w, hudH);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, barY); ctx.lineTo(w, barY); ctx.stroke();

    const mach = (1.42 + this._energy * 0.83).toFixed(2);
    const altFt = Math.round(42000 + this._mid * 13000).toLocaleString('en-US');
    const iasKts = Math.round(640 + this._energy * 210);
    const egtF = Math.round(1180 + this._bass * 890);
    const thrustLb = Math.round(24000 + this._energy * 46000).toLocaleString('en-US');

    drawAeroEmblem(ctx, 'usaf-roundel', 44, barY + hudH * 0.5, 16);
    ctx.font = `700 ${Math.max(10, Math.min(13, w * 0.009))}px ${SKW_FONT_MONO}`;
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'left';
    ctx.fillText('F-22A RAPTOR · FF / AF 06-142 · 1ST FW LANGLEY', 76, barY + hudH * 0.40);
    ctx.fillStyle = ac;
    ctx.font = `700 ${Math.max(10, Math.min(12.5, w * 0.0086))}px ${SKW_FONT_MONO}`;
    ctx.fillText(`MACH ${mach}   ·   ALT ${altFt} FT   ·   IAS ${iasKts} KTS   ·   EGT ${egtF} °F   ·   THRUST ${thrustLb} LBF`, 76, barY + hudH * 0.72);

    // Compact propulsion palette buttons on right side of telemetry bar
    const btnW = 122;
    const btnH = 22;
    for (let i = 0; i < SKW_PLUME_PALS.length; i++) {
      const bx = w - 20 - (SKW_PLUME_PALS.length - i) * (btnW + 6);
      const by = barY + hudH * 0.5 - btnH * 0.5;
      const lit = i === this.plumePal;
      this._addHit(bx, by, btnW, btnH, 'plumePal', i);
      ctx.fillStyle = lit ? 'rgba(56, 189, 248, 0.20)' : 'rgba(15, 23, 42, 0.72)';
      ctx.beginPath(); ctx.roundRect(bx, by, btnW, btnH, 4); ctx.fill();
      ctx.strokeStyle = lit ? ac : 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = lit ? 1.4 : 1; ctx.stroke();
      ctx.font = `700 8px ${SKW_FONT_MONO}`;
      ctx.fillStyle = lit ? '#ffffff' : '#94a3b8';
      ctx.textAlign = 'center';
      ctx.fillText(SKW_PLUME_PALS[i].name, bx + btnW * 0.5, by + 14);
    }
  }

  /* 2. LOCKHEED SR-71A/B BLACKBIRD (AF 61-7972) — Photoreal Stratosphere Cruise & Properly Scaled Cockpit */
  _drawSr71Cockpit(ctx, w, h, trackTitle) {
    const pal = SKW_SR71_PALS[this.sr71Pal];
    const ac = this.accentColor ? this.accentColor.hex : pal.phosphor;

    // Upper 38%: Edge-of-space 85,000 FT Stratosphere viewport
    const skyH = Math.round(h * 0.38);
    const skyG = this._lgrad(ctx, 'sr71_sky', 0, 0, 0, skyH, [0, '#010308', 0.52, '#061128', 0.86, '#143778', 1, '#3b82f6']);
    ctx.fillStyle = skyG;
    ctx.fillRect(0, 0, w, skyH);
    this._drawStars(ctx, w, skyH * 0.68, 85);

    // Subtle glowing curved Earth limb along stratosphere base
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, w, skyH); ctx.clip();
    const earthR = Math.max(40, w * 2.4);
    const limbG = ctx.createRadialGradient(w * 0.5, skyH + earthR - 22, Math.max(1, earthR - 18), w * 0.5, skyH + earthR - 22, earthR + 28);
    limbG.addColorStop(0, 'rgba(56, 189, 248, 0.36)');
    limbG.addColorStop(0.5, 'rgba(96, 165, 250, 0.14)');
    limbG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = limbG;
    ctx.fillRect(0, skyH - 54, w, 54);
    ctx.restore();

    // Photorealistic SR-71A Blackbird (17972) scaled proportionally across stratosphere
    const spr = getKeyedSprite('sprite-sr71', { threshold: 18, maxDim: 1500 });
    const aspect = spr ? spr.aspect : 3.45;
    const drawH = Math.min(skyH * 0.72, (w * 0.62) / aspect);
    const drawW = drawH * aspect;
    const bobY = Math.sin(this._time * 1.1) * (2.5 + this._bass * 4);
    const jetX = w * 0.57 - drawW * 0.5;
    const jetY = skyH * 0.52 - drawH * 0.5 + bobY;

    // Twin J58 JP-7 Mach-diamond afterburner shock cones anchored at left rear exhaust nozzle
    const nozX = jetX + drawW * 0.08;
    const nozY = jetY + drawH * 0.73;
    this._drawMachPlume(ctx, nozX, nozY, Math.max(180, jetX + drawW * 0.06), Math.max(16, drawH * 0.20),
      { inner: '#e0f2fe', mid: '#38bdf8', outer: '#f97316', shock: '#ffffff' },
      Math.min(1, 0.35 + this._energy * 0.65));

    if (spr && spr.ready) {
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(spr.canvas, jetX, jetY, drawW, drawH);
      ctx.restore();
    }

    // Lower 62%: Commanding, Ultrawide-Scaled Matte Wrinkle-Coat SR-71B Instrument Panel
    const panY = skyH;
    const panH = h - skyH;
    ctx.fillStyle = '#11151d';
    ctx.fillRect(0, panY, w, panH);
    const wrinkle = getSurfacePattern(ctx, 'wrinkle-coat');
    if (wrinkle) {
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = wrinkle;
      ctx.fillRect(0, panY, w, panH);
      ctx.restore();
    }
    // Heavy machined glare-shield sill separating canopy glass & cockpit deck
    const sillG = this._lgrad(ctx, 'sr71_sill', 0, panY, 0, panY + 10, [0, '#04060a', 0.5, '#2b3444', 1, '#0b0e14']);
    ctx.fillStyle = sillG;
    ctx.fillRect(0, panY, w, 10);

    // Centered proportional cockpit module so dials & center scope NEVER scatter across ultrawides!
    const deckW = Math.min(w - 32, Math.max(Math.min(w - 32, 920), panH * 2.55));
    const deckX = (w - deckW) * 0.5;
    const deckTop = panY + 14;
    const deckH = panH - 22;

    // Header badge bar: Skunk Works ADP diamond + SR-71A AF 61-7972 + NASA Dryden emblem
    const hdrY = deckTop + 16;
    drawAeroEmblem(ctx, 'skunkworks-adp', deckX + deckW * 0.5 - 178, hdrY, 13);
    ctx.fillStyle = '#080b11';
    ctx.beginPath(); ctx.roundRect(deckX + deckW * 0.5 - 148, hdrY - 11, 296, 22, 3); ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.font = `700 10px ${SKW_FONT_MONO}`;
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'center';
    ctx.fillText('SR-71A · AF 61-7972 · DET 2 HABU · MACH 3.2', deckX + deckW * 0.5, hdrY + 3.5);
    drawAeroEmblem(ctx, 'nasa-meatball', deckX + deckW * 0.5 + 174, hdrY, 13);

    // 4 Corner Mil-Spec Panel Screws
    for (const sx of [deckX + 12, deckX + deckW - 12]) {
      for (const sy of [deckTop + 12, deckTop + deckH - 12]) {
        drawChassisScrew(ctx, sx, sy, 5);
      }
    }

    // Proportional 3-Column Instrument Layout:
    // Left Column (25%): MACH + J58 L EGT °F
    // Center Column (50%): Commanding J58 Harmonic Telemetry Analyzer + Inlet Spike Readout
    // Right Column (25%): KEAS KTS + J58 R EGT °F
    const bodyY = hdrY + 22;
    const bodyH = deckTop + deckH - bodyY - 28;
    const sideColW = deckW * 0.245;
    const midColW = deckW * 0.47;
    const midX = deckX + sideColW + deckW * 0.02;

    // GENEROUS, PROPORTIONAL DIAL RADIUS (scales cleanly on 16:9, 21:9, and 32:9!)
    const dialR = Math.max(44, Math.min(sideColW * 0.43, bodyH * 0.235));
    const leftCx = deckX + sideColW * 0.5;
    const rightCx = deckX + deckW - sideColW * 0.5;
    const topCy = bodyY + bodyH * 0.26;
    const botCy = bodyY + bodyH * 0.76;

    const machVal = 2.60 + this._energy * 0.72;
    const keasVal = 420 + this._energy * 230;
    const egtL = 1120 + this._bass * 860;
    const egtR = 1100 + this._mid * 820;

    this._drawAircraftDial(ctx, leftCx, topCy, dialR, {
      value: machVal, min: 0.5, max: 3.5, label: 'MACH', unit: 'CRUISE 3.2',
      redStart: 0.85, needleCol: '#ef4444', accent: '#f8fafc', subReadout: machVal.toFixed(2),
    });
    this._drawAircraftDial(ctx, leftCx, botCy, dialR, {
      value: egtL, min: 600, max: 2200, label: 'J58 L EGT', unit: 'DEG °F',
      redStart: 0.78, needleCol: '#fb923c', accent: '#fbbf24', subReadout: `${Math.round(egtL)}°F`,
    });
    this._drawAircraftDial(ctx, rightCx, topCy, dialR, {
      value: keasVal, min: 150, max: 750, label: 'KEAS', unit: 'KNOTS',
      redStart: 0.82, needleCol: ac, accent: '#f8fafc', subReadout: `${Math.round(keasVal)} KTS`,
    });
    this._drawAircraftDial(ctx, rightCx, botCy, dialR, {
      value: egtR, min: 600, max: 2200, label: 'J58 R EGT', unit: 'DEG °F',
      redStart: 0.78, needleCol: '#fbbf24', accent: '#fbbf24', subReadout: `${Math.round(egtR)}°F`,
    });

    // Center Commanding Harmonic Acoustic Telemetry CRT
    ctx.fillStyle = '#05080e';
    ctx.beginPath(); ctx.roundRect(midX, bodyY, midColW, bodyH, 8); ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.30)'; ctx.lineWidth = 1.6; ctx.stroke();

    // Subtle phosphor graticule
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.09)'; ctx.lineWidth = 1;
    for (let g = 1; g < 5; g++) {
      const gy = bodyY + (bodyH / 5) * g;
      ctx.beginPath(); ctx.moveTo(midX + 8, gy); ctx.lineTo(midX + midColW - 8, gy); ctx.stroke();
    }

    // 40-bar high-resolution J58 acoustic shock spectrum
    const bars = 40;
    const padX = 14;
    const barAreaW = midColW - padX * 2;
    const barAreaH = bodyH - 46;
    const bStep = barAreaW / bars;
    for (let i = 0; i < bars; i++) {
      const v = this._spec48[i];
      const pk = this._peak48[i];
      const bh = v * barAreaH;
      const bx = midX + padX + i * bStep + 1;
      const bw = Math.max(2.5, bStep - 2.5);
      const col = v > 0.76 ? pal.warn : v > 0.48 ? pal.amber : ac;
      ctx.fillStyle = col;
      ctx.fillRect(bx, bodyY + bodyH - 26 - bh, bw, bh);
      if (pk > 0.02) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(bx, bodyY + bodyH - 26 - pk * barAreaH - 2, bw, 2);
      }
    }

    if (this.showEqLine !== false) {
      ctx.beginPath();
      const midY = bodyY + bodyH * 0.44;
      for (let i = 0; i < 64; i++) {
        const px = midX + padX + (i / 63) * barAreaW;
        const py = midY - this._wave64[i] * barAreaH * 0.28;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Bottom CRT Imperial flight status line
    const spikeIn = (14.2 + this._energy * 11.8).toFixed(1);
    const skinF = Math.round(520 + this._energy * 115);
    ctx.font = `700 ${Math.max(9.5, Math.min(11.5, midColW * 0.022))}px ${SKW_FONT_MONO}`;
    ctx.fillStyle = ac;
    ctx.textAlign = 'center';
    ctx.fillText(`INLET SPIKE ${spikeIn} IN  ·  ALT 85,000 FT  ·  TITANIUM SKIN ${skinF}°F`, midX + midColW * 0.5, bodyY + bodyH - 9);

    drawOpticalGlassOverlay(ctx, midX, bodyY, midColW, bodyH, 8, 0.08);

    // Compact cockpit lighting switches along bottom edge
    const swW = 114;
    const swH = 20;
    const swY = deckTop + deckH - 22;
    for (let i = 0; i < SKW_SR71_PALS.length; i++) {
      const bx = deckX + deckW * 0.5 - ((SKW_SR71_PALS.length * (swW + 8) - 8) * 0.5) + i * (swW + 8);
      const lit = i === this.sr71Pal;
      this._addHit(bx, swY, swW, swH, 'sr71Pal', i);
      ctx.fillStyle = lit ? 'rgba(74, 222, 128, 0.16)' : 'rgba(8, 12, 20, 0.85)';
      ctx.beginPath(); ctx.roundRect(bx, swY, swW, swH, 3); ctx.fill();
      ctx.strokeStyle = lit ? ac : 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 1; ctx.stroke();
      ctx.font = `700 8px ${SKW_FONT_MONO}`;
      ctx.fillStyle = lit ? '#ffffff' : '#94a3b8';
      ctx.textAlign = 'center';
      ctx.fillText(SKW_SR71_PALS[i].name, bx + swW * 0.5, swY + 13);
    }
  }

  /* 3. LOCKHEED F-117A NIGHTHAWK — Photoreal Faceted Planform & Polar RCS Sweep */
  _drawF117StealthRcs(ctx, w, h, trackTitle) {
    const pal = SKW_F117_PALS[this.f117Pal];
    const ac = this.accentColor ? this.accentColor.hex : pal.beam;
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.49;
    const rMax = Math.min(w * 0.42, h * 0.41);

    // Calibrated Anechoic Polar dBsm Range Rings & Azimuth Radials
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    for (let r = 1; r <= 4; r++) {
      ctx.beginPath(); ctx.arc(cx, cy, (rMax / 4) * r, 0, Math.PI * 2); ctx.stroke();
    }
    for (let deg = 0; deg < 360; deg += 30) {
      const a = (deg * Math.PI) / 180;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * rMax, cy + Math.sin(a) * rMax);
      ctx.stroke();
    }

    // dBsm Ring Labels
    ctx.font = `700 ${Math.max(9, rMax * 0.032)}px ${SKW_FONT_MONO}`;
    ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
    ctx.textAlign = 'left';
    const dbsm = ['-40 dBsm', '-30 dBsm', '-20 dBsm', '-10 dBsm'];
    for (let r = 1; r <= 4; r++) {
      ctx.fillText(dbsm[r - 1], cx + 6, cy - (rMax / 4) * r + 12);
    }

    // Audio-Reactive Polar Stealth RCS Lobes (facets deflect radar into narrow specular spikes!)
    ctx.save();
    ctx.beginPath();
    const pts = 96;
    for (let i = 0; i <= pts; i++) {
      const a = (i / pts) * Math.PI * 2 - Math.PI * 0.5;
      const deg = ((i / pts) * 360) % 360;
      // Realistic F-117A bowtie specular deflection spikes perpendicular to 67.5° swept leading edges
      const facetPeak = Math.exp(-Math.pow((deg - 67.5) / 10, 2))
        + Math.exp(-Math.pow((deg - 292.5) / 10, 2))
        + Math.exp(-Math.pow((deg - 155) / 14, 2)) * 0.65
        + Math.exp(-Math.pow((deg - 205) / 14, 2)) * 0.65;
      const bandVal = this._spec48[i % 48];
      const rad = rMax * (0.22 + facetPeak * 0.42 + bandVal * (0.34 + facetPeak * 0.25));
      const px = cx + Math.cos(a) * Math.min(rMax * 0.98, rad);
      const py = cy + Math.sin(a) * Math.min(rMax * 0.98, rad);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = ac + '28';
    ctx.fill();
    ctx.strokeStyle = pal.lobe;
    ctx.lineWidth = 2.0;
    ctx.stroke();
    ctx.restore();

    // Rotating X-Band Radar Sweep Beam
    ctx.save();
    const swG = ctx.createConicGradient ? null : null;
    ctx.strokeStyle = pal.warn;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(this._radarAngle) * rMax, cy + Math.sin(this._radarAngle) * rMax);
    ctx.stroke();
    ctx.restore();

    // Composite Photorealistic Top-Down Diamond-Faceted F-117A Nighthawk
    const spr = getKeyedSprite('sprite-f117', { threshold: 18, maxDim: 1120 });
    if (spr && spr.ready) {
      const craftH = rMax * 1.18;
      const craftW = craftH * spr.aspect;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(spr.canvas, cx - craftW * 0.5, cy - craftH * 0.5, craftW, craftH);
      ctx.restore();
    }

    // Corner USAF & Skunk Works Insignia + U.S. Imperial Telemetry
    drawAeroEmblem(ctx, 'usaf-roundel', 52, 42, 18);
    drawAeroEmblem(ctx, 'skunkworks-adp', w - 52, 42, 18);
    ctx.font = `700 ${Math.max(10, Math.min(12.5, w * 0.009))}px ${SKW_FONT_MONO}`;
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'left';
    ctx.fillText('F-117A NIGHTHAWK · AF 82-803 · 49TH FW', 86, 38);
    ctx.fillStyle = ac;
    const rcsSqIn = (0.14 + this._energy * 0.32).toFixed(2);
    const altFt = Math.round(28500 + this._mid * 6500).toLocaleString('en-US');
    const iasKts = Math.round(485 + this._energy * 95);
    ctx.fillText(`RCS ${rcsSqIn} SQ IN · ALT ${altFt} FT · IAS ${iasKts} KTS · X-BAND 9.5 GHz`, 86, 56);

    // Compact bottom sensor band selector
    const swW = 128, swH = 22, swY = h - 34;
    for (let i = 0; i < SKW_F117_PALS.length; i++) {
      const bx = w * 0.5 - ((SKW_F117_PALS.length * (swW + 8) - 8) * 0.5) + i * (swW + 8);
      const lit = i === this.f117Pal;
      this._addHit(bx, swY, swW, swH, 'f117Pal', i);
      ctx.fillStyle = lit ? 'rgba(56, 189, 248, 0.18)' : 'rgba(6, 12, 20, 0.85)';
      ctx.beginPath(); ctx.roundRect(bx, swY, swW, swH, 4); ctx.fill();
      ctx.strokeStyle = lit ? ac : 'rgba(148, 163, 184, 0.25)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.font = `700 8px ${SKW_FONT_MONO}`;
      ctx.fillStyle = lit ? '#ffffff' : '#94a3b8';
      ctx.textAlign = 'center';
      ctx.fillText(SKW_F117_PALS[i].name, bx + swW * 0.5, swY + 14);
    }
  }

  /* 4. F-22A RAPTOR BAE WIDE-ANGLE HOLOGRAPHIC HUD & ICP GLARESHIELD */
  _drawF22VectorHud(ctx, w, h, trackTitle) {
    const pal = SKW_F22_PALS[this.f22Pal];
    const hc = this.accentColor ? this.accentColor.hex : pal.hud;

    // Night flight horizon backdrop
    const bgG = this._lgrad(ctx, 'f22_hud_bg', 0, 0, 0, h, [0, pal.sky0, 0.58, pal.sky1, 0.62, '#080c12', 1, '#04060a']);
    ctx.fillStyle = bgG;
    ctx.fillRect(0, 0, w, h);
    this._drawStars(ctx, w, h * 0.52, 60);

    // Proportionally scaled BAE Wide-Angle Holographic Combiner Glass
    const hudH = Math.min(h * 0.68, w * 0.52);
    const hudW = Math.min(w * 0.72, hudH * 1.48);
    const hx = (w - hudW) * 0.5;
    const hy = h * 0.07;

    // Curved combiner glass perimeter frame
    ctx.save();
    ctx.fillStyle = 'rgba(16, 48, 36, 0.14)';
    ctx.beginPath();
    ctx.moveTo(hx + hudW * 0.08, hy);
    ctx.lineTo(hx + hudW * 0.92, hy);
    ctx.lineTo(hx + hudW, hy + hudH * 0.82);
    ctx.lineTo(hx + hudW * 0.88, hy + hudH);
    ctx.lineTo(hx + hudW * 0.12, hy + hudH);
    ctx.lineTo(hx, hy + hudH * 0.82);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.clip();

    const cx = hx + hudW * 0.5;
    const cy = hy + hudH * 0.50;
    const roll = this._balance * 0.24;
    const pitchPx = (this._bass - this._high) * (hudH * 0.14);

    // Collimated Pitch Ladder & Artificial Horizon
    ctx.save();
    ctx.translate(cx, cy + pitchPx);
    ctx.rotate(roll);
    ctx.strokeStyle = hc;
    ctx.fillStyle = hc;
    ctx.lineWidth = 1.8;
    ctx.font = `700 ${Math.max(10, hudH * 0.025)}px ${SKW_FONT_MONO}`;
    for (let deg = -15; deg <= 15; deg += 5) {
      const ly = -deg * (hudH * 0.026);
      const halfSpan = deg === 0 ? hudW * 0.28 : hudW * 0.13;
      const gap = hudW * 0.045;
      if (deg < 0) ctx.setLineDash([6, 4]); else ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(-halfSpan, ly); ctx.lineTo(-gap, ly);
      ctx.moveTo(gap, ly); ctx.lineTo(halfSpan, ly);
      ctx.stroke();
      if (deg !== 0) {
        ctx.textAlign = 'right'; ctx.fillText(`${Math.abs(deg)}`, -halfSpan - 6, ly + 4);
        ctx.textAlign = 'left'; ctx.fillText(`${Math.abs(deg)}`, halfSpan + 6, ly + 4);
      }
    }
    ctx.setLineDash([]);
    ctx.restore();

    // Flight Path Marker (Velocity Vector)
    ctx.strokeStyle = hc;
    ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 24, cy); ctx.lineTo(cx - 10, cy);
    ctx.moveTo(cx + 10, cy); ctx.lineTo(cx + 24, cy);
    ctx.moveTo(cx, cy - 10); ctx.lineTo(cx, cy - 20);
    ctx.stroke();

    // Left Airspeed Tape (KTS) & Right Altitude Tape (FT)
    const iasKts = Math.round(520 + this._energy * 320);
    const altFt = Math.round(34500 + this._mid * 14500);
    const mach = (1.15 + this._energy * 0.95).toFixed(2);
    const gLoad = (1.0 + this._bass * 6.8).toFixed(1);

    ctx.font = `700 ${Math.max(12, hudH * 0.032)}px ${SKW_FONT_MONO}`;
    ctx.fillStyle = hc;
    ctx.strokeStyle = hc;
    ctx.lineWidth = 1.6;
    // Left KTS Box
    ctx.strokeRect(hx + 22, cy - 16, 84, 32);
    ctx.textAlign = 'center';
    ctx.fillText(`${iasKts} KT`, hx + 64, cy + 5);
    // Right ALT FT Box
    ctx.strokeRect(hx + hudW - 118, cy - 16, 96, 32);
    ctx.fillText(`${altFt.toLocaleString('en-US')}`, hx + hudW - 70, cy + 5);
    ctx.font = `700 ${Math.max(9, hudH * 0.022)}px ${SKW_FONT_MONO}`;
    ctx.fillText('ALT FT', hx + hudW - 70, cy - 22);
    ctx.fillText(`M ${mach} · ${gLoad}G`, hx + 64, cy + 34);

    // 2D Thrust-Vectoring Acoustic Spectrum Bars inside lower HUD glass
    const specW = hudW * 0.64;
    const specX = cx - specW * 0.5;
    const specBaseY = hy + hudH - 18;
    const bStep = specW / 32;
    for (let i = 0; i < 32; i++) {
      const bh = this._spec48[i] * (hudH * 0.22);
      ctx.fillStyle = i > 26 ? pal.warn : hc;
      ctx.globalAlpha = 0.72;
      ctx.fillRect(specX + i * bStep + 1, specBaseY - bh, Math.max(2, bStep - 2.5), bh);
    }
    ctx.globalAlpha = 1;

    // Optional acoustic waveform reticle (honors showEqLine!)
    if (this.showEqLine !== false) {
      ctx.beginPath();
      for (let i = 0; i < 64; i++) {
        const wx = specX + (i / 63) * specW;
        const wy = hy + hudH * 0.74 - this._wave64[i] * (hudH * 0.09);
        if (i === 0) ctx.moveTo(wx, wy); else ctx.lineTo(wx, wy);
      }
      ctx.strokeStyle = hc;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.restore();

    // Lower F-22A ICP Glareshield Console (proportionally scaled across bottom)
    const icpY = hy + hudH + 10;
    const icpH = h - icpY;
    ctx.fillStyle = '#0e1219';
    ctx.fillRect(0, icpY, w, icpH);
    const wrinkle = getSurfacePattern(ctx, 'wrinkle-coat');
    if (wrinkle) {
      ctx.save(); ctx.globalAlpha = 0.45; ctx.fillStyle = wrinkle; ctx.fillRect(0, icpY, w, icpH); ctx.restore();
    }
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, icpY); ctx.lineTo(w, icpY); ctx.stroke();

    // Center ICP Upfront Display + Thrust Vectoring Pitch Bar
    const icpW = Math.min(w - 40, Math.max(460, hudW * 0.92));
    const icpX = (w - icpW) * 0.5;
    const egtF = Math.round(1240 + this._bass * 820);
    ctx.font = `700 ${Math.max(10.5, Math.min(13, icpW * 0.017))}px ${SKW_FONT_MONO}`;
    ctx.fillStyle = hc;
    ctx.textAlign = 'center';
    ctx.fillText(`F-22A ICP · 2D TVC NOZZLE ${(this._bass * 20 - 6).toFixed(1)}° · F119 EGT ${egtF}°F · ALT ${altFt.toLocaleString('en-US')} FT`, w * 0.5, icpY + Math.min(34, icpH * 0.34));

    const swW = 132, swH = 22, swY = h - 32;
    for (let i = 0; i < SKW_F22_PALS.length; i++) {
      const bx = w * 0.5 - ((SKW_F22_PALS.length * (swW + 8) - 8) * 0.5) + i * (swW + 8);
      const lit = i === this.f22Pal;
      this._addHit(bx, swY, swW, swH, 'f22Pal', i);
      ctx.fillStyle = lit ? 'rgba(52, 245, 154, 0.16)' : 'rgba(8, 12, 20, 0.85)';
      ctx.beginPath(); ctx.roundRect(bx, swY, swW, swH, 4); ctx.fill();
      ctx.strokeStyle = lit ? hc : 'rgba(148, 163, 184, 0.22)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.font = `700 8px ${SKW_FONT_MONO}`;
      ctx.fillStyle = lit ? '#ffffff' : '#94a3b8';
      ctx.textAlign = 'center';
      ctx.fillText(SKW_F22_PALS[i].name, bx + swW * 0.5, swY + 14);
    }
  }
}
