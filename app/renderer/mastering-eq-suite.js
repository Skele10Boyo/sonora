// Sonora — Mastering Studio Outboards & Hardware Equalizers Suite
// Properly scaled studio hardware faceplates with authentic Davies-1900 Bakelite skirts,
// Neve RAF-blue Marconi pointers, SSL color-coded rotary caps, Manley fluted brass knobs,
// radial 0–10 silkscreen calibration scales, ruby jewel pilot lamps, and full-scale analog VU meters.

import { ambientBackdrop } from './ambient-backdrop.js';
import { extractLogBands } from './dynamics-tuner.js';
import {
  drawHardwareEmblem,
  drawMachinedChassis,
  drawOpticalGlassOverlay,
  computeAdaptiveDeckRect,
  drawChassisShadow,
  getSurfacePattern,
} from './brand-emblems.js';

const DEF_EQ_FREQS = [60, 230, 910, 3600, 12000];
const MONO_FONT = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

export class MasteringEqSuite {
  constructor() {
    this.time = 0;
    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.midBands = new Float32Array(32);
    this.sideBands = new Float32Array(32);
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.compGr = 0;
    this.showEqLine = true;
    this._miniVuCache = new Map();
  }

  _update(data, dt) {
    const safeDt = Math.min(0.05, Math.max(0.0004, dt || 0.016));
    this.time += safeDt;
    const stats = extractLogBands(data, this.bands, this.peaks, safeDt, {
      minHz: 24, maxHz: 19500, attack: 38, release: 12, peakFall: 0.52,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;

    const sMid = data?.specMid;
    const sSide = data?.specSide;
    const dec = Math.exp(-safeDt * 12);
    if (stats.active && (sMid || sSide)) {
      const nM = sMid ? sMid.length : 0;
      const nS = sSide ? sSide.length : 0;
      for (let i = 0; i < 32; i++) {
        const u = Math.pow(i / 31, 1.9);
        const vm = nM > 0 ? Math.min(1, sMid[Math.min(nM - 1, Math.floor(u * (nM * 0.72)))] * 1.4) : this.bands[i] * 0.9;
        const vs = nS > 0 ? Math.min(1, sSide[Math.min(nS - 1, Math.floor(u * (nS * 0.72)))] * 1.85) : this.bands[i] * 0.5;
        this.midBands[i] = vm > this.midBands[i] ? vm : this.midBands[i] * dec;
        this.sideBands[i] = vs > this.sideBands[i] ? vs : this.sideBands[i] * dec;
      }
    } else {
      for (let i = 0; i < 32; i++) {
        const tm = stats.active ? Math.min(1, this.bands[i] * 0.92) : 0;
        const ts = stats.active ? Math.min(1, this.bands[i] * (0.35 + (i / 31) * 0.45)) : 0;
        this.midBands[i] = tm > this.midBands[i] ? tm : this.midBands[i] * dec;
        this.sideBands[i] = ts > this.sideBands[i] ? ts : this.sideBands[i] * dec;
      }
    }
    const targetGr = stats.active ? Math.min(1, Math.max(0, (stats.bass * 0.6 + stats.energy * 0.7 - 0.14) * 1.45)) : 0;
    this.compGr += (targetGr - this.compGr) * (1 - Math.exp(-safeDt * (targetGr > this.compGr ? 28 : 8)));
  }

  _evalEqDb(eqGains, eqFreqs, eqQs, hz) {
    if (!eqGains) return 0;
    let db = 0;
    for (let k = 0; k < 5; k++) {
      const g = eqGains[k] || 0;
      if (g !== 0) {
        const f0 = (eqFreqs && eqFreqs[k]) || DEF_EQ_FREQS[k];
        const oct = Math.log2(hz / f0);
        const qMul = eqQs ? Math.max(0.35, Math.min(6, eqQs[k] || 1.1)) * 1.32 : 1.45;
        if (k === 0) db += g / (1 + Math.exp(oct * 2.1));
        else if (k === 4) db += g / (1 + Math.exp(-oct * 2.1));
        else db += g * Math.exp(-(oct * oct) * qMul);
      }
    }
    return Math.max(-14, Math.min(14, db));
  }

  _drawJewelLampAndToggle(ctx, x, y, r, isLight, active = true) {
    ctx.save();
    // Chrome toggle switch (EQ IN / BYPASS)
    const tx = x - r * 3.1;
    ctx.fillStyle = '#0c0f15';
    ctx.beginPath(); ctx.arc(tx, y, r * 0.92, 0, Math.PI * 2); ctx.fill();
    const nut = ctx.createRadialGradient(tx - r * 0.25, y - r * 0.25, 1, tx, y, r * 0.85);
    nut.addColorStop(0, '#f8fafc'); nut.addColorStop(0.6, '#94a3b8'); nut.addColorStop(1, '#334155');
    ctx.fillStyle = nut;
    ctx.beginPath(); ctx.arc(tx, y, r * 0.78, 0, Math.PI * 2); ctx.fill();
    // Bat handle angled up (IN)
    const bat = ctx.createLinearGradient(tx - 4, y - r * 1.5, tx + 4, y);
    bat.addColorStop(0, '#ffffff'); bat.addColorStop(0.5, '#cbd5e1'); bat.addColorStop(1, '#475569');
    ctx.strokeStyle = bat; ctx.lineWidth = Math.max(3.5, r * 0.42); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(tx, y); ctx.lineTo(tx, y - r * 1.25); ctx.stroke();
    ctx.font = `700 8px ${MONO_FONT}`;
    ctx.fillStyle = isLight ? '#1e293b' : '#cbd5e1';
    ctx.textAlign = 'center';
    ctx.fillText('IN', tx, y - r * 1.55);
    ctx.fillText('OUT', tx, y + r * 1.65);

    // Faceted ruby jewel pilot lamp
    ctx.fillStyle = '#1e2430';
    ctx.beginPath(); ctx.arc(x, y, r * 1.15, 0, Math.PI * 2); ctx.fill();
    const bezel = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
    bezel.addColorStop(0, '#e2e8f0'); bezel.addColorStop(0.5, '#64748b'); bezel.addColorStop(1, '#1e293b');
    ctx.strokeStyle = bezel; ctx.lineWidth = 2.2; ctx.stroke();

    const jg = ctx.createRadialGradient(x - r * 0.25, y - r * 0.25, r * 0.08, x, y, r * 0.92);
    if (active) {
      jg.addColorStop(0, '#fff1f2');
      jg.addColorStop(0.32, '#ef4444');
      jg.addColorStop(0.72, '#991b1b');
      jg.addColorStop(1, '#450a0a');
    } else {
      jg.addColorStop(0, '#7f1d1d');
      jg.addColorStop(1, '#260808');
    }
    ctx.fillStyle = jg;
    ctx.beginPath(); ctx.arc(x, y, r * 0.90, 0, Math.PI * 2); ctx.fill();
    // Subtle specular facet highlight
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.beginPath(); ctx.ellipse(x - r * 0.28, y - r * 0.28, r * 0.22, r * 0.14, -0.6, 0, Math.PI * 2); ctx.fill();
    ctx.font = `700 8px ${MONO_FONT}`;
    ctx.fillStyle = isLight ? '#1e293b' : '#cbd5e1';
    ctx.fillText('POWER', x, y + r * 1.65);
    ctx.restore();
  }

  _drawKnob(ctx, cx, cy, r, val, accent = '#ff9f43', label = '', style = 'bakelite', isLight = false) {
    ctx.save();
    const v = Math.min(1, Math.max(0, val));
    const startA = 0.75 * Math.PI;
    const spanA = 1.5 * Math.PI;
    const ang = startA + v * spanA;

    // 1. Calibrated Radial 0–10 Silkscreen Tick Ring (Authentic Studio Hardware Scale)
    const tickR0 = r + 4;
    const tickR1 = r + 10;
    const numR = r + 17;
    const tickCol = isLight ? 'rgba(15, 23, 42, 0.72)' : 'rgba(226, 232, 240, 0.74)';
    ctx.strokeStyle = tickCol;
    ctx.fillStyle = tickCol;
    ctx.font = `700 ${Math.max(7.5, Math.min(9.5, r * 0.24))}px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let t = 0; t <= 10; t++) {
      const a = startA + (t / 10) * spanA;
      const major = t % 2 === 0;
      ctx.lineWidth = major ? 1.6 : 1.0;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * tickR0, cy + Math.sin(a) * tickR0);
      ctx.lineTo(cx + Math.cos(a) * (major ? tickR1 : tickR0 + 4), cy + Math.sin(a) * (major ? tickR1 : tickR0 + 4));
      ctx.stroke();
      if (major && r >= 25) {
        ctx.fillText(String(t), cx + Math.cos(a) * numR, cy + Math.sin(a) * numR);
      }
    }
    ctx.textBaseline = 'alphabetic';

    // Subtle live arc indicator just outside knob skirt
    ctx.beginPath();
    ctx.arc(cx, cy, r + 2.4, startA, ang);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.0;
    ctx.stroke();

    // 2. Soft grounded drop shadow offset downward-right
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.beginPath();
    ctx.arc(cx + r * 0.08, cy + r * 0.14, r * 1.02, 0, Math.PI * 2);
    ctx.fill();

    // 3. Hardware-Authentic Knob Geometry by Style
    if (style === 'bakelite') {
      // Vintage Pultec Davies-1900 scalloped Bakelite skirt + fluted crown
      ctx.fillStyle = '#0c0e13';
      ctx.beginPath();
      const flutes = 12;
      for (let i = 0; i <= flutes * 4; i++) {
        const a = (i / (flutes * 4)) * Math.PI * 2 + ang;
        const rad = r * (0.94 + 0.07 * Math.cos(i * Math.PI * 0.5));
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Glossy Bakelite top dome + brushed aluminum insert cap
      const bg = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.30, r * 0.06, cx, cy, r * 0.80);
      bg.addColorStop(0, '#475569'); bg.addColorStop(0.45, '#171c26'); bg.addColorStop(1, '#05070b');
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2); ctx.fill();

      const cap = ctx.createLinearGradient(cx - r * 0.4, cy - r * 0.4, cx + r * 0.4, cy + r * 0.4);
      cap.addColorStop(0, '#e2e8f0'); cap.addColorStop(0.5, '#94a3b8'); cap.addColorStop(1, '#475569');
      ctx.fillStyle = cap;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.34, 0, Math.PI * 2); ctx.fill();
    } else if (style === 'neve') {
      // Neve 1073 RAF-Blue Tapered Marconi Pointer Knob
      const ng = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.25, r * 0.08, cx, cy, r);
      ng.addColorStop(0, '#7cb2e8'); ng.addColorStop(0.52, '#2d5c8f'); ng.addColorStop(1, '#12263f');
      ctx.fillStyle = ng;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1; ctx.stroke();

      // Tapered raised Marconi ridge pointing along angle
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      ctx.fillStyle = '#3b73ad';
      ctx.beginPath();
      ctx.moveTo(-r * 0.55, -r * 0.22);
      ctx.lineTo(r * 0.94, -r * 0.09);
      ctx.lineTo(r * 0.94, r * 0.09);
      ctx.lineTo(-r * 0.55, r * 0.22);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 1; ctx.stroke();
      // Crisp white engraved Marconi pointer line
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(r * 0.14, 0); ctx.lineTo(r * 0.88, 0); ctx.stroke();
      ctx.restore();
    } else if (style === 'ssl') {
      // SSL 4000 G+ Knurled Silver Skirt + Color-Coded Top Cap
      const sg = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.28, r * 0.08, cx, cy, r);
      sg.addColorStop(0, '#f1f5f9'); sg.addColorStop(0.65, '#64748b'); sg.addColorStop(1, '#1e293b');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      // Colored SSL cap
      ctx.fillStyle = accent;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.68, 0, Math.PI * 2); ctx.fill();
      const sheen = ctx.createLinearGradient(cx, cy - r * 0.68, cx, cy + r * 0.68);
      sheen.addColorStop(0, 'rgba(255,255,255,0.36)'); sheen.addColorStop(1, 'rgba(0,0,0,0.32)');
      ctx.fillStyle = sheen;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.68, 0, Math.PI * 2); ctx.fill();
    } else if (style === 'gold') {
      // Manley / Dangerous CNC Fluted Champagne-Brass Knob
      const gg = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.08, cx, cy, r);
      gg.addColorStop(0, '#fef9c3'); gg.addColorStop(0.45, '#d4af37'); gg.addColorStop(0.85, '#785712'); gg.addColorStop(1, '#3b2806');
      ctx.fillStyle = gg;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.30)'; ctx.lineWidth = 1.1; ctx.stroke();
      // Inner spun-brass chamfer ring
      ctx.strokeStyle = 'rgba(59, 40, 6, 0.45)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2); ctx.stroke();
    } else {
      // Machined Satin Aluminum / Obsidian Rotary Encoder
      const dg = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.28, r * 0.08, cx, cy, r);
      if (style === 'silver') {
        dg.addColorStop(0, '#ffffff'); dg.addColorStop(0.55, '#94a3b8'); dg.addColorStop(1, '#334155');
      } else {
        dg.addColorStop(0, '#525f73'); dg.addColorStop(0.55, '#1e2634'); dg.addColorStop(1, '#07090e');
      }
      ctx.fillStyle = dg;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1; ctx.stroke();
    }

    // 4. High-visibility engraved pointer line (except Neve which drew Marconi ridge)
    if (style !== 'neve') {
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r * 0.38, cy + Math.sin(ang) * r * 0.38);
      ctx.lineTo(cx + Math.cos(ang) * r * 0.90, cy + Math.sin(ang) * r * 0.90);
      ctx.strokeStyle = style === 'gold' ? '#1c1204' : '#ffffff';
      ctx.lineWidth = Math.max(2.6, r * 0.095);
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // 5. Crisp Silkscreen Control Label beneath knob
    if (label) {
      ctx.font = `700 ${Math.max(9, Math.min(11, r * 0.30))}px ${MONO_FONT}`;
      ctx.fillStyle = isLight ? '#0f172a' : '#e2e8f0';
      ctx.textAlign = 'center';
      ctx.fillText(label, cx, cy + r + 26);
    }
    ctx.restore();
  }

  _drawTube(ctx, cx, cy, r, glowCol = '#fb923c', energy = 0.5) {
    ctx.save();
    ctx.fillStyle = '#07090e';
    ctx.beginPath(); ctx.arc(cx, cy, r + 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.24)'; ctx.lineWidth = 1.4; ctx.stroke();

    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, r);
    g.addColorStop(0, `rgba(255,238,196,${(0.45 + energy * 0.55).toFixed(3)})`);
    g.addColorStop(0.45, glowCol);
    g.addColorStop(1, 'rgba(6,4,2,0.94)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();

    // Dual 12AX7 anode plates & warm filament core
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillRect(cx - r * 0.14, cy - r * 0.36, r * 0.28, r * 0.72);
    ctx.strokeStyle = 'rgba(255,200,120,0.45)'; ctx.lineWidth = 1;
    ctx.strokeRect(cx - r * 0.42, cy - r * 0.44, r * 0.84, r * 0.88);
    ctx.restore();
  }

  _drawAnalogVU(ctx, x, y, w, h, val, accent, label, warm = true) {
    ctx.save();
    // Recessed bakelite VU meter frame
    ctx.fillStyle = '#0b0e14';
    ctx.beginPath(); ctx.roundRect(x - 3, y - 3, w + 6, h + 6, 7); ctx.fill();

    // Warm parchment or cool studio meter backing
    ctx.fillStyle = warm ? '#efe3c6' : '#d8e9f5';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 5); ctx.fill();
    ctx.clip();

    const fiber = getSurfacePattern(ctx, 'paper-fiber');
    if (fiber) {
      ctx.save();
      ctx.globalAlpha = 0.26;
      ctx.fillStyle = fiber;
      ctx.fillRect(x, y, w, h);
      ctx.restore();
    }

    // Incandescent dual festoon top-edge lamps
    const mk = `${x | 0}:${y | 0}:${w | 0}:${h | 0}:${warm ? 1 : 0}`;
    let mPair = this._miniVuCache.get(mk);
    if (!mPair) {
      if (this._miniVuCache.size > 48) this._miniVuCache.clear();
      const gTop = ctx.createLinearGradient(x, y, x, y + h);
      gTop.addColorStop(0, warm ? 'rgba(255, 198, 92, 0.32)' : 'rgba(110, 200, 255, 0.24)');
      gTop.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
      gTop.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
      const gVig = ctx.createRadialGradient(x + w * 0.5, y + h * 0.45, Math.min(w, h) * 0.2, x + w * 0.5, y + h * 0.5, Math.max(w, h) * 0.72);
      gVig.addColorStop(0, 'rgba(255, 245, 220, 0.14)');
      gVig.addColorStop(1, 'rgba(18, 12, 4, 0.34)');
      mPair = [gTop, gVig];
      this._miniVuCache.set(mk, mPair);
    }
    ctx.fillStyle = mPair[0]; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = mPair[1]; ctx.fillRect(x, y, w, h);

    // Calibrated -20 .. 0 .. +3 dB Arc Scale
    const cx = x + w * 0.5;
    const cy = y + h * 1.06;
    const r = Math.min(w * 0.48, h * 0.86);
    const a0 = -Math.PI * 0.78;
    const aZero = -Math.PI * 0.34;
    const aMax = -Math.PI * 0.22;

    ctx.strokeStyle = '#1e1b16';
    ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.arc(cx, cy, r, a0, aZero); ctx.stroke();

    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 4.2;
    ctx.beginPath(); ctx.arc(cx, cy, r, aZero, aMax); ctx.stroke();

    // Scale tick marks and numeric dB markings
    const marks = [
      { t: 0.00, txt: '-20' },
      { t: 0.24, txt: '-10' },
      { t: 0.44, txt: '-5' },
      { t: 0.62, txt: '-3' },
      { t: 0.78, txt: '0' },
      { t: 1.00, txt: '+3' },
    ];
    ctx.font = `700 ${Math.max(8, Math.min(10.5, w * 0.055))}px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    for (const m of marks) {
      const a = a0 + m.t * (aMax - a0);
      const isRed = m.t >= 0.78;
      ctx.strokeStyle = isRed ? '#dc2626' : '#1e1b16';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - 5), cy + Math.sin(a) * (r - 5));
      ctx.lineTo(cx + Math.cos(a) * (r + 5), cy + Math.sin(a) * (r + 5));
      ctx.stroke();
      ctx.fillStyle = isRed ? '#b91c1c' : '#1e1b16';
      ctx.fillText(m.txt, cx + Math.cos(a) * (r - 15), cy + Math.sin(a) * (r - 15) + 3);
    }

    // Engraved "VU" insignia & label
    ctx.font = `800 ${Math.max(12, Math.min(18, h * 0.14))}px Georgia, serif`;
    ctx.fillStyle = 'rgba(30, 27, 22, 0.75)';
    ctx.fillText('VU', cx, y + h * 0.62);
    ctx.font = `700 8.5px ${MONO_FONT}`;
    ctx.fillStyle = 'rgba(30, 27, 22, 0.65)';
    ctx.fillText(label, cx, y + h - 10);

    // Weighted needle with soft shadow
    const na = a0 + Math.min(1, Math.max(0, val)) * (aMax - a0);
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(cx + 3, cy + 2);
    ctx.lineTo(cx + 3 + Math.cos(na) * (r + 5), cy + 2 + Math.sin(na) * (r + 5));
    ctx.stroke();

    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(na) * (r + 5), cy + Math.sin(na) * (r + 5));
    ctx.stroke();

    // Brass pivot dome
    ctx.fillStyle = '#1e2430';
    ctx.beginPath(); ctx.arc(cx, cy - 2, 11, Math.PI, 0); ctx.fill();

    drawOpticalGlassOverlay(ctx, x, y, w, h, 5, 0.10);
    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,0.24)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 5); ctx.stroke();
  }

  _drawGlassSpectrumAndCurve(ctx, wx, wy, ww, wh, accent, mode, eqGains, eqFreqs, eqQs, curveOverride = null) {
    ctx.fillStyle = '#05080d';
    ctx.beginPath(); ctx.roundRect(wx, wy, ww, wh, 6); ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 6; i++) {
      const gy = wy + (wh / 6) * i;
      ctx.beginPath(); ctx.moveTo(wx, gy); ctx.lineTo(wx + ww, gy); ctx.stroke();
    }
    for (let i = 1; i < 10; i++) {
      const gx = wx + (ww / 10) * i;
      ctx.beginPath(); ctx.moveTo(gx, wy); ctx.lineTo(gx, wy + wh); ctx.stroke();
    }

    const bw = ww / 32;
    for (let i = 0; i < 32; i++) {
      const bh = this.bands[i] * (wh - 22);
      const bx = wx + i * bw + 2;
      ctx.fillStyle = accent + '5a';
      ctx.fillRect(bx, wy + wh - bh - 6, Math.max(2, bw - 4), bh);
      if (this.peaks[i] > 0.015) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(bx, wy + wh - this.peaks[i] * (wh - 22) - 8, Math.max(2, bw - 4), 2.4);
      }
    }

    if (this.showEqLine !== false) {
      ctx.beginPath();
      const zeroY = wy + wh * 0.5;
      for (let i = 0; i <= 72; i++) {
        const t = i / 72;
        const hz = 24 * Math.pow(20000 / 24, t);
        let eqDb = this._evalEqDb(eqGains, eqFreqs, eqQs, hz);
        if (curveOverride) eqDb += curveOverride(hz, t);
        const yVal = Math.max(wy + 6, Math.min(wy + wh - 6, zeroY - (eqDb / 16) * (wh * 0.42)));
        if (i === 0) ctx.moveTo(wx + t * ww, yVal);
        else ctx.lineTo(wx + t * ww, yVal);
      }
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016, eqGains = null, eqFreqs = null, eqQs = null) {
    this._update(data, dt);
    ambientBackdrop.render(ctx, w, h, this.energy, dt);
    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 2.35, maxHeightRatio: 0.80 });
    drawChassisShadow(ctx, rx, ry, rw, rh, 10);

    const configs = {
      'meq-pultec':    { finish: 'pultec',    brand: 'PULTEC EQP-1A', sub: 'VACUUM TUBE PROGRAM EQUALIZER · 19 IN RACK', accent: '#ff9f43' },
      'meq-ssl4k':     { finish: 'silver',    brand: 'SSL 4000 G+',   sub: 'MASTER BUS COMP & 4-BAND PARAMETRIC', accent: '#38bdf8' },
      'meq-neve1073':  { finish: 'neve',      brand: 'NEVE 1073',     sub: 'CLASS-A MARINAIR TRANSFORMER EQ', accent: '#ef4444' },
      'meq-api5500':   { finish: 'obsidian',  brand: 'API 5500',      sub: 'DUAL MASTERING PROPORTIONAL-Q', accent: '#f59e0b' },
      'meq-manley':    { finish: 'champagne', brand: 'MANLEY',        sub: 'MASSIVE PASSIVE STEREO TUBE EQ', accent: '#d97706' },
      'meq-klark31':   { finish: 'silver',    brand: 'KLARK TEKNIK',  sub: 'DN360 DUAL 31-BAND GRAPHIC EQ', accent: '#10b981' },
      'meq-weiss':     { finish: 'silver',    brand: 'WEISS EQ1-MK2', sub: 'SWISS LINEAR-PHASE MASTERING DSP', accent: '#0284c7' },
      'meq-baxandall': { finish: 'champagne', brand: 'DANGEROUS BAX', sub: 'AUDIOPHILE BAXANDALL SHELF MATRIX', accent: '#ea580c' },
      'meq-midside':   { finish: 'obsidian',  brand: 'SONORA M/S',    sub: 'DYNAMIC MID-SIDE STEREO SCULPTOR', accent: '#a855f7' },
      'meq-atmos':     { finish: 'obsidian',  brand: 'ATMOS 7.1.4',   sub: 'SPATIAL OBJECT BED & HEIGHT METER', accent: '#06b6d4' },
    };
    const cfg = configs[mode] || configs['meq-pultec'];
    const isLight = cfg.finish === 'silver' || cfg.finish === 'champagne';

    drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: cfg.finish, screws: true, radius: 10 });
    drawHardwareEmblem(ctx, cfg.brand, rx + 28, ry + 34, 16, {
      finish: cfg.finish === 'champagne' ? 'gold' : isLight ? 'obsidian' : 'chrome',
    });
    ctx.font = `700 9.5px ${MONO_FONT}`;
    ctx.fillStyle = isLight ? '#1e293b' : 'rgba(226,232,240,0.82)';
    ctx.textAlign = 'right';
    ctx.fillText(cfg.sub, rx + rw - 28, ry + 33);

    // Subtle silkscreen divider rule separating metering bay & control deck
    const wx = rx + 28;
    const wy = ry + 50;
    const ww = rw - 56;
    const wh = mode === 'meq-klark31' ? rh * 0.36 : rh * 0.45;
    const lowY = wy + wh + 18;
    const lowH = rh - (lowY - ry) - 14;
    const knobY = lowY + lowH * 0.44;

    ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.16)' : 'rgba(255, 255, 255, 0.10)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(wx, wy + wh + 9); ctx.lineTo(wx + ww, wy + wh + 9); ctx.stroke();

    const calcKr = (count, reserveRight = 0) => {
      const availW = ww - reserveRight;
      return Math.min(44, Math.max(24, Math.min(lowH * 0.31, (availW / count) * 0.29)));
    };

    if (mode === 'meq-pultec') {
      const scopeW = ww * 0.70;
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, scopeW, wh, cfg.accent, mode, eqGains, eqFreqs, eqQs,
        (hz) => (this.bass * 4.8) * Math.exp(-Math.pow(Math.log2(hz / 62), 2)) - (this.bass * 2.4) * Math.exp(-Math.pow(Math.log2(hz / 175), 2)));
      this._drawTube(ctx, wx + scopeW - 38, wy + 30, 18, '#ff7b1c', this.energy);
      this._drawTube(ctx, wx + scopeW - 80, wy + 30, 18, '#ff9f43', this.bass);
      this._drawAnalogVU(ctx, wx + scopeW + 16, wy, ww - scopeW - 16, wh, Math.min(1, this.energy * 1.45), cfg.accent, 'TUBE OUT dB', true);
      drawOpticalGlassOverlay(ctx, wx, wy, scopeW, wh, 6, 0.08);

      const labs = ['LOW BOOST', 'LOW ATTEN', 'CPS SEL', 'BANDWIDTH', 'HI BOOST', 'HI ATTEN', 'OUT LEVEL'];
      const vals = [0.52 + this.bass * 0.4, 0.35 + this.bass * 0.25, 0.42, 0.55, 0.5 + this.high * 0.4, 0.3, 0.72];
      const jewelReserve = Math.min(118, ww * 0.13);
      const kr = calcKr(7, jewelReserve);
      const kSpan = ww - jewelReserve;
      for (let i = 0; i < 7; i++) {
        this._drawKnob(ctx, wx + (kSpan / 7) * (i + 0.5), knobY, kr, vals[i], cfg.accent, labs[i], 'bakelite', false);
      }
      this._drawJewelLampAndToggle(ctx, wx + ww - 22, knobY, Math.min(14, lowH * 0.095), false, true);
    } else if (mode === 'meq-ssl4k') {
      const scopeW = ww * 0.70;
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, scopeW, wh, cfg.accent, mode, eqGains, eqFreqs, eqQs);
      this._drawAnalogVU(ctx, wx + scopeW + 16, wy, ww - scopeW - 16, wh, this.compGr, '#ef4444', 'G-BUS COMP GR', true);
      drawOpticalGlassOverlay(ctx, wx, wy, scopeW, wh, 6, 0.08);

      const sslCols = ['#22c55e', '#22c55e', '#38bdf8', '#38bdf8', '#ef4444', '#ef4444', '#a855f7', '#f59e0b'];
      const labs = ['LF GAIN', 'LF FREQ', 'LMF GAIN', 'LMF Q', 'HMF GAIN', 'HMF FREQ', 'HF GAIN', 'BUS COMP'];
      const vals = [0.5 + (eqGains?.[0] || 0) / 24, 0.35 + this.bass * 0.4, 0.5 + (eqGains?.[1] || 0) / 24, 0.48, 0.5 + (eqGains?.[3] || 0) / 24, 0.62, 0.5 + this.high * 0.4, this.compGr];
      const kr = calcKr(8);
      for (let i = 0; i < 8; i++) {
        this._drawKnob(ctx, wx + (ww / 8) * (i + 0.5), knobY, kr, vals[i], sslCols[i], labs[i], 'ssl', true);
      }
    } else if (mode === 'meq-neve1073') {
      const scopeW = ww * 0.75;
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, scopeW, wh, '#60a5fa', mode, eqGains, eqFreqs, eqQs,
        (hz) => (this.bass * 3.2) * Math.exp(-Math.pow(Math.log2(hz / 110), 2)));
      drawOpticalGlassOverlay(ctx, wx, wy, scopeW, wh, 6, 0.08);

      const gx = wx + scopeW + 16, gw = ww - scopeW - 16;
      ctx.fillStyle = '#070b12'; ctx.beginPath(); ctx.roundRect(gx, wy, gw, wh, 6); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.stroke();
      ctx.font = `700 8.5px ${MONO_FONT}`; ctx.fillStyle = '#fca5a5'; ctx.textAlign = 'center';
      ctx.fillText('MARINAIR IRON SAT', gx + gw * 0.5, wy + 18);
      const satSegs = Math.round(Math.min(1, this.energy * 1.45 + this.bass * 0.4) * 12);
      const segStep = (wh - 42) / 12;
      for (let s = 0; s < 12; s++) {
        ctx.fillStyle = s < satSegs ? (s >= 9 ? '#ef4444' : s >= 6 ? '#f59e0b' : '#22c55e') : 'rgba(255,255,255,0.08)';
        ctx.fillRect(gx + 18, wy + wh - 16 - (s + 1) * segStep, gw - 36, Math.max(3, segStep - 3));
      }
      const labs = ['INPUT dB', 'LOW SHELF', 'LOW FREQ', 'MID GAIN', 'MID FREQ', 'HI 12K', 'HPF HZ'];
      const vals = [0.6 + this.energy * 0.35, 0.55 + this.bass * 0.3, 0.38, 0.5 + this.mid * 0.3, 0.52, 0.62 + this.high * 0.3, 0.25];
      const kr = calcKr(7);
      for (let i = 0; i < 7; i++) {
        this._drawKnob(ctx, wx + (ww / 7) * (i + 0.5), knobY, kr, vals[i], '#ef4444', labs[i], 'neve', false);
      }
    } else if (mode === 'meq-api5500') {
      const scopeW = ww * 0.66;
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, scopeW, wh, cfg.accent, mode, eqGains, eqFreqs, eqQs);
      drawOpticalGlassOverlay(ctx, wx, wy, scopeW, wh, 6, 0.08);
      const vuW = (ww - scopeW - 24) * 0.5;
      this._drawAnalogVU(ctx, wx + scopeW + 14, wy, vuW, wh, Math.min(1, this.bass * 1.4 + this.energy * 0.4), '#f59e0b', 'CH-L', false);
      this._drawAnalogVU(ctx, wx + scopeW + 24 + vuW, wy, vuW, wh, Math.min(1, this.high * 1.2 + this.energy * 0.5), '#f59e0b', 'CH-R', false);
      const labs = ['LF dB', 'LMF dB', 'HMF dB', 'HF dB', 'RANGE 2x', '2520 OUT'];
      const vals = [0.5 + this.bass * 0.35, 0.5 + this.mid * 0.3, 0.5 + this.mid * 0.25, 0.5 + this.high * 0.35, 0.65, 0.80];
      const kr = calcKr(6);
      for (let i = 0; i < 6; i++) {
        this._drawKnob(ctx, wx + (ww / 6) * (i + 0.5), knobY, kr, vals[i], '#f59e0b', labs[i], 'bakelite', false);
      }
    } else if (mode === 'meq-manley') {
      const scopeW = ww * 0.72;
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, scopeW, wh, '#fbbf24', mode, eqGains, eqFreqs, eqQs,
        (hz) => Math.sin(Math.log2(hz / 250)) * this.energy * 3.5);
      for (let t = 0; t < 4; t++) {
        this._drawTube(ctx, wx + scopeW - 34 - t * 42, wy + 28, 15, '#fbbf24', t % 2 === 0 ? this.energy : this.bass);
      }
      drawOpticalGlassOverlay(ctx, wx, wy, scopeW, wh, 6, 0.08);
      this._drawAnalogVU(ctx, wx + scopeW + 16, wy, ww - scopeW - 16, wh, Math.min(1, this.energy * 1.35), '#d97706', 'PASSIVE VU', true);
      const labs = ['L-LV', 'L-BOOST', 'L-MID', 'M-BOOST', 'H-MID', 'H-AIR', 'TRIM L', 'TRIM R'];
      const kr = calcKr(8);
      for (let i = 0; i < 8; i++) {
        this._drawKnob(ctx, wx + (ww / 8) * (i + 0.5), knobY, kr, 0.35 + this.bands[i * 4] * 0.6, '#d97706', labs[i], 'gold', true);
      }
    } else if (mode === 'meq-klark31') {
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, ww, wh, '#10b981', mode, eqGains, eqFreqs, eqQs);
      drawOpticalGlassOverlay(ctx, wx, wy, ww, wh, 6, 0.08);
      const fW = ww / 31;
      for (let i = 0; i < 31; i++) {
        const fx = wx + i * fW + fW * 0.5;
        ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.moveTo(fx, lowY + 12); ctx.lineTo(fx, lowY + lowH - 18); ctx.stroke();
        // Center 0 dB detent tick
        ctx.strokeStyle = 'rgba(15,23,42,0.35)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(fx - 7, lowY + lowH * 0.48); ctx.lineTo(fx + 7, lowY + lowH * 0.48); ctx.stroke();
        const hz = 20 * Math.pow(1000, i / 30);
        const eqDb = this._evalEqDb(eqGains, eqFreqs, eqQs, hz);
        const norm = Math.max(0.06, Math.min(0.94, 0.5 - (eqDb / 28) - (this.bands[i] - 0.3) * 0.4));
        const capY = lowY + 14 + norm * (lowH - 38);
        const capW = Math.min(16, fW * 0.78);
        ctx.fillStyle = i % 3 === 0 ? '#059669' : '#1e293b';
        ctx.beginPath(); ctx.roundRect(fx - capW * 0.5, capY - 7, capW, 14, 2); ctx.fill();
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(fx - capW * 0.42, capY - 1, capW * 0.84, 2);
      }
    } else if (mode === 'meq-weiss') {
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, ww, wh, '#22d3ee', mode, eqGains, eqFreqs, eqQs);
      if (this.showEqLine !== false) {
        ctx.beginPath();
        for (let i = 0; i <= 64; i++) {
          const t = i / 64;
          const py = wy + wh * 0.5 + Math.sin(t * 14 + this.time * 2.8) * (6 + this.high * 34);
          if (i === 0) ctx.moveTo(wx, py); else ctx.lineTo(wx + t * ww, py);
        }
        ctx.strokeStyle = 'rgba(244, 114, 182, 0.82)'; ctx.lineWidth = 1.8; ctx.stroke();
      }
      ctx.font = `700 9px ${MONO_FONT}`; ctx.fillStyle = '#67e8f9'; ctx.textAlign = 'left';
      ctx.fillText(`LINEAR PHASE · 192kHz / 40-BIT FLOAT · PK ${(this.energy * 100).toFixed(0)}%`, wx + 12, wy + 18);
      drawOpticalGlassOverlay(ctx, wx, wy, ww, wh, 6, 0.08);
      const labs = ['BAND 1', 'BAND 2', 'BAND 3', 'BAND 4', 'BAND 5', 'BAND 6', 'BAND 7', 'DYN THRESH'];
      const kr = calcKr(8);
      for (let i = 0; i < 8; i++) {
        this._drawKnob(ctx, wx + (ww / 8) * (i + 0.5), knobY, kr, 0.25 + this.bands[i * 4] * 0.7, '#0284c7', labs[i], 'silver', true);
      }
    } else if (mode === 'meq-baxandall') {
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, ww, wh, '#f97316', mode, eqGains, eqFreqs, eqQs,
        (_hz, t) => (t - 0.5) * (this.high - this.bass) * 16);
      ctx.font = `700 9px ${MONO_FONT}`; ctx.fillStyle = '#fed7aa'; ctx.textAlign = 'left';
      ctx.fillText(`TILT ${(this.high - this.bass >= 0 ? '+' : '') + ((this.high - this.bass) * 6).toFixed(1)} dB/OCT`, wx + 12, wy + 18);
      drawOpticalGlassOverlay(ctx, wx, wy, ww, wh, 6, 0.08);
      const labs = ['HPF 18Hz', 'LOW CUT', 'BAX BASS', 'WARMTH', 'AIR TILT', 'BAX TREB', 'LPF 70k'];
      const kr = calcKr(7);
      for (let i = 0; i < 7; i++) {
        this._drawKnob(ctx, wx + (ww / 7) * (i + 0.5), knobY, kr, 0.4 + this.bands[i * 4] * 0.55, '#ea580c', labs[i], 'gold', true);
      }
    } else if (mode === 'meq-midside') {
      ctx.fillStyle = '#05080d'; ctx.beginPath(); ctx.roundRect(wx, wy, ww, wh, 6); ctx.fill();
      const midY = wy + wh * 0.5;
      ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(wx, midY); ctx.lineTo(wx + ww, midY); ctx.stroke();

      ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const px = wx + (i / 31) * ww, py = midY - this.midBands[i] * wh * 0.44;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.6; ctx.stroke();

      ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const px = wx + (i / 31) * ww, py = midY + this.sideBands[i] * wh * 0.44;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#ec4899'; ctx.lineWidth = 2.6; ctx.stroke();
      ctx.font = `700 9px ${MONO_FONT}`; ctx.fillStyle = '#38bdf8'; ctx.textAlign = 'left';
      ctx.fillText('▲ MID CHANNEL (MONO SUM)', wx + 12, wy + 18);
      ctx.fillStyle = '#ec4899';
      ctx.fillText('▼ SIDE CHANNEL (STEREO WIDTH)', wx + 12, wy + wh - 10);
      drawOpticalGlassOverlay(ctx, wx, wy, ww, wh, 6, 0.08);
      const labs = ['MID LO', 'MID HI', 'SIDE LO', 'SIDE AIR', 'ELLIPTIC', 'WIDTH %'];
      const kr = calcKr(6);
      for (let i = 0; i < 6; i++) {
        this._drawKnob(ctx, wx + (ww / 6) * (i + 0.5), knobY, kr, i % 2 === 0 ? 0.3 + this.mid * 0.65 : 0.3 + this.high * 0.65, i < 2 ? '#38bdf8' : '#ec4899', labs[i], 'dark', false);
      }
    } else {
      ctx.fillStyle = '#05080d'; ctx.beginPath(); ctx.roundRect(wx, wy, ww, wh, 6); ctx.fill();
      const cx = wx + ww * 0.25, cy = wy + wh * 0.5, rr = Math.min(ww * 0.20, wh * 0.42);
      ctx.strokeStyle = 'rgba(6,182,212,0.35)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, rr * 0.52, 0, Math.PI * 2); ctx.stroke();
      const spkAngles = [-90, -135, -45, 180, 0, 135, 45, -110, -70, 110, 70, 90];
      for (let i = 0; i < spkAngles.length; i++) {
        const a = (spkAngles[i] * Math.PI) / 180;
        const rad = i >= 7 ? rr * 0.52 : rr;
        const sx = cx + Math.cos(a) * rad, sy = cy + Math.sin(a) * rad;
        const lv = this.bands[(i * 2) % 32];
        ctx.fillStyle = `rgba(6, 182, 212, ${(0.25 + lv * 0.75).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(sx, sy, 5 + lv * 11, 0, Math.PI * 2); ctx.fill();
      }
      const spkNames = ['L', 'R', 'C', 'LFE', 'Ls', 'Rs', 'Lrs', 'Rrs', 'Ltf', 'Rtf', 'Ltr', 'Rtr'];
      const bw = (ww * 0.48) / 12;
      for (let i = 0; i < 12; i++) {
        const lv = this.bands[(i * 2) % 32];
        const bx = wx + ww * 0.48 + i * bw + 3;
        const bh = lv * (wh - 36);
        ctx.fillStyle = '#06b6d4';
        ctx.fillRect(bx, wy + wh - 22 - bh, bw - 6, bh);
        ctx.font = `700 8px ${MONO_FONT}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center';
        ctx.fillText(spkNames[i], bx + (bw - 6) * 0.5, wy + wh - 8);
      }
      drawOpticalGlassOverlay(ctx, wx, wy, ww, wh, 6, 0.08);
      const labs = ['LCR BED', 'SURR BED', 'TOP FRONT', 'TOP REAR', 'LFE TRIM', 'DIVERGENCE'];
      const kr = calcKr(6);
      for (let i = 0; i < 6; i++) {
        this._drawKnob(ctx, wx + (ww / 6) * (i + 0.5), knobY, kr, 0.25 + this.bands[i * 5] * 0.7, '#06b6d4', labs[i], 'dark', false);
      }
    }

    if (this.vfdSubMode === 1 || this.vfdSubMode === 2) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(wx, wy, ww, wh, 6);
      ctx.clip();
      ctx.globalCompositeOperation = 'lighter';
      const lg = ctx.createRadialGradient(wx + ww * 0.5, wy + wh * 0.5, 8, wx + ww * 0.5, wy + wh * 0.5, ww * 0.55);
      lg.addColorStop(0, this.vfdSubMode === 1
        ? `rgba(255, 162, 64, ${(0.12 + this.energy * 0.08).toFixed(3)})`
        : `rgba(56, 208, 255, ${(0.12 + this.energy * 0.08).toFixed(3)})`);
      lg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = lg;
      ctx.fillRect(wx, wy, ww, wh);
      ctx.restore();
    }
  }
}
