import { ambientBackdrop } from './ambient-backdrop.js';
import { extractLogBands } from './dynamics-tuner.js';
import { drawHardwareEmblem, drawMachinedChassis, drawOpticalGlassOverlay, computeAdaptiveDeckRect, drawChassisShadow, getSurfacePattern } from './brand-emblems.js';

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

  _drawKnob(ctx, cx, cy, r, val, accent = '#38bdf8', label = '', style = 'dark') {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 4, 0.75 * Math.PI, 2.25 * Math.PI);
    ctx.strokeStyle = style === 'silver' ? 'rgba(15,23,42,0.22)' : 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    const v = Math.min(1, Math.max(0, val));
    const ang = 0.75 * Math.PI + v * 1.5 * Math.PI;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 4, 0.75 * Math.PI, ang);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.8;
    ctx.stroke();

    const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
    if (style === 'neve') {
      g.addColorStop(0, '#60a5fa');
      g.addColorStop(0.6, '#1d4ed8');
      g.addColorStop(1, '#0f172a');
    } else if (style === 'gold') {
      g.addColorStop(0, '#fef08a');
      g.addColorStop(0.55, '#ca8a04');
      g.addColorStop(1, '#422006');
    } else if (style === 'silver') {
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.6, '#94a3b8');
      g.addColorStop(1, '#334155');
    } else {
      g.addColorStop(0, '#475569');
      g.addColorStop(0.55, '#1e293b');
      g.addColorStop(1, '#05070b');
    }
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * r * 0.25, cy + Math.sin(ang) * r * 0.25);
    ctx.lineTo(cx + Math.cos(ang) * r * 0.86, cy + Math.sin(ang) * r * 0.86);
    ctx.strokeStyle = style === 'neve' ? '#ffffff' : accent;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.stroke();

    if (label) {
      ctx.font = `700 8.5px ${MONO_FONT}`;
      ctx.fillStyle = style === 'silver' ? '#1e293b' : '#cbd5e1';
      ctx.textAlign = 'center';
      ctx.fillText(label, cx, cy + r + 15);
    }
    ctx.restore();
  }

  _drawTube(ctx, cx, cy, r, glowCol = '#fb923c', energy = 0.5) {
    ctx.fillStyle = '#07090e';
    ctx.beginPath(); ctx.arc(cx, cy, r + 3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1.4; ctx.stroke();

    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, r);
    g.addColorStop(0, `rgba(255,235,190,${(0.42 + energy * 0.55).toFixed(3)})`);
    g.addColorStop(0.45, glowCol);
    g.addColorStop(1, 'rgba(0,0,0,0.92)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - r * 0.14, cy - r * 0.36, r * 0.28, r * 0.72);
  }

  _drawMiniVU(ctx, x, y, w, h, val, accent, label, warm = true) {
    ctx.fillStyle = warm ? '#261c0b' : '#091522';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 5); ctx.fill();
    ctx.save();
    ctx.clip();

    const fiber = getSurfacePattern(ctx, 'paper-fiber');
    if (fiber) {
      ctx.save();
      ctx.globalAlpha = warm ? 0.24 : 0.15;
      ctx.fillStyle = fiber;
      ctx.fillRect(x, y, w, h);
      ctx.restore();
    }
    if (!this._miniVuCache) this._miniVuCache = new Map();
    const mk = `${x | 0}:${y | 0}:${w | 0}:${h | 0}:${warm ? 1 : 0}`;
    let mPair = this._miniVuCache.get(mk);
    if (!mPair) {
      if (this._miniVuCache.size > 48) this._miniVuCache.clear();
      const gL = ctx.createRadialGradient(x + w * 0.28, y + h * 0.05, 1, x + w * 0.28, y + h * 0.1, Math.max(18, w * 0.36));
      gL.addColorStop(0, warm ? 'rgba(255, 232, 175, 0.28)' : 'rgba(155, 225, 255, 0.24)');
      gL.addColorStop(1, 'rgba(0, 0, 0, 0)');
      const gR = ctx.createRadialGradient(x + w * 0.72, y + h * 0.05, 1, x + w * 0.72, y + h * 0.1, Math.max(18, w * 0.36));
      gR.addColorStop(0, warm ? 'rgba(255, 232, 175, 0.28)' : 'rgba(155, 225, 255, 0.24)');
      gR.addColorStop(1, 'rgba(0, 0, 0, 0)');
      mPair = [gL, gR];
      this._miniVuCache.set(mk, mPair);
    }
    ctx.fillStyle = mPair[0]; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = mPair[1]; ctx.fillRect(x, y, w, h);
    const cx = x + w * 0.5, cy = y + h * 1.05, r = Math.min(w * 0.45, h * 0.85);
    ctx.strokeStyle = warm ? '#fef3c7' : '#bae6fd'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI * 0.78, -Math.PI * 0.32); ctx.stroke();
    ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI * 0.32, -Math.PI * 0.22); ctx.stroke();
    const na = -Math.PI * 0.78 + Math.min(1, Math.max(0, val)) * Math.PI * 0.56;
    ctx.strokeStyle = accent; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(na) * (r + 3), cy + Math.sin(na) * (r + 3)); ctx.stroke();
    ctx.font = `700 8px ${MONO_FONT}`; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
    ctx.fillText(label, cx, y + h - 8);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1.2;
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
      const bh = this.bands[i] * (wh - 18);
      const bx = wx + i * bw + 2;
      ctx.fillStyle = accent + '55';
      ctx.fillRect(bx, wy + wh - bh - 4, Math.max(2, bw - 4), bh);
      if (this.peaks[i] > 0.015) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(bx, wy + wh - this.peaks[i] * (wh - 18) - 6, Math.max(2, bw - 4), 2.4);
      }
    }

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

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016, eqGains = null, eqFreqs = null, eqQs = null) {
    this._update(data, dt);
    ambientBackdrop.render(ctx, w, h, this.energy, dt);
    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 2.75 });
    drawChassisShadow(ctx, rx, ry, rw, rh, 10);

    const configs = {
      'meq-pultec':    { finish: 'pultec',    brand: 'PULTEC EQP-1A', sub: 'VACUUM TUBE PROGRAM EQUALIZER', accent: '#ff9f43' },
      'meq-ssl4k':     { finish: 'silver',    brand: 'SSL 4000 G+',   sub: 'MASTER BUS COMP & 4-BAND PARAMETRIC', accent: '#38bdf8' },
      'meq-neve1073':  { finish: 'neve',      brand: 'NEVE 1073',     sub: 'CLASS-A MARINAIR TRANSFORMER EQ', accent: '#ef4444' },
      'meq-api5500':   { finish: 'obsidian',  brand: 'API 5500',      sub: 'DUAL MASTERING PROPORTIONAL-Q', accent: '#f59e0b' },
      'meq-manley':    { finish: 'champagne', brand: 'MANLEY',        sub: 'MASSIVE PASSIVE STEREO TUBE EQ', accent: '#fbbf24' },
      'meq-klark31':   { finish: 'silver',    brand: 'KLARK TEKNIK',  sub: 'DN360 DUAL 31-BAND GRAPHIC EQ', accent: '#10b981' },
      'meq-weiss':     { finish: 'silver',    brand: 'WEISS EQ1-MK2', sub: 'SWISS LINEAR-PHASE MASTERING DSP', accent: '#22d3ee' },
      'meq-baxandall': { finish: 'champagne', brand: 'DANGEROUS BAX', sub: 'AUDIOPHILE BAXANDALL SHELF MATRIX', accent: '#f97316' },
      'meq-midside':   { finish: 'obsidian',  brand: 'SONORA M/S',    sub: 'DYNAMIC MID-SIDE STEREO SCULPTOR', accent: '#a855f7' },
      'meq-atmos':     { finish: 'obsidian',  brand: 'ATMOS 7.1.4',   sub: 'SPATIAL OBJECT BED & HEIGHT METER', accent: '#06b6d4' },
    };
    const cfg = configs[mode] || configs['meq-pultec'];
    const isLight = cfg.finish === 'silver' || cfg.finish === 'champagne';

    drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: cfg.finish, screws: true, radius: 10 });
    drawHardwareEmblem(ctx, cfg.brand, rx + 26, ry + 34, 15, { finish: cfg.finish === 'champagne' ? 'gold' : isLight ? 'obsidian' : 'chrome' });
    ctx.font = `700 9.5px ${MONO_FONT}`;
    ctx.fillStyle = isLight ? '#1e293b' : 'rgba(203,213,225,0.82)';
    ctx.textAlign = 'right';
    ctx.fillText(cfg.sub, rx + rw - 28, ry + 32);

    const wx = rx + 26, wy = ry + 50, ww = rw - 52;
    const wh = mode === 'meq-klark31' ? rh * 0.38 : rh * 0.52;
    const lowY = wy + wh + 14;
    const lowH = rh - (lowY - ry) - 14;
    const knobY = lowY + lowH * 0.44;
    const kr = Math.min(22, Math.max(12, lowH * 0.28));

    if (mode === 'meq-pultec') {
      // Passive LC boost + attenuation curve + glowing twin 12AX7 + warm passive VU
      const scopeW = ww * 0.74;
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, scopeW, wh, cfg.accent, mode, eqGains, eqFreqs, eqQs,
        (hz) => (this.bass * 4.8) * Math.exp(-Math.pow(Math.log2(hz / 62), 2)) - (this.bass * 2.4) * Math.exp(-Math.pow(Math.log2(hz / 175), 2)));
      this._drawTube(ctx, wx + scopeW - 36, wy + 28, 17, '#ff7b1c', this.energy);
      this._drawTube(ctx, wx + scopeW - 76, wy + 28, 17, '#ff9f43', this.bass);
      this._drawMiniVU(ctx, wx + scopeW + 14, wy, ww - scopeW - 14, wh, Math.min(1, this.energy * 1.45), cfg.accent, 'TUBE OUT dB', true);
      drawOpticalGlassOverlay(ctx, wx, wy, scopeW, wh, 6, 0.08);
      const labs = ['LOW BOOST', 'LOW ATTEN', 'CPS SEL', 'BANDWIDTH', 'HIGH BOOST', 'HIGH ATTEN', 'OUT LEVEL'];
      const vals = [0.52 + this.bass * 0.4, 0.35 + this.bass * 0.25, 0.42, 0.55, 0.5 + this.high * 0.4, 0.3, 0.72];
      for (let i = 0; i < 7; i++) this._drawKnob(ctx, wx + (ww / 7) * (i + 0.5), knobY, kr, vals[i], cfg.accent, labs[i], 'dark');
    } else if (mode === 'meq-ssl4k') {
      // SSL 4000 G+ with bus compressor GR meter & colored rotary E/G knobs
      const scopeW = ww * 0.74;
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, scopeW, wh, cfg.accent, mode, eqGains, eqFreqs, eqQs);
      this._drawMiniVU(ctx, wx + scopeW + 14, wy, ww - scopeW - 14, wh, this.compGr, '#ef4444', 'G-BUS COMP GR', true);
      drawOpticalGlassOverlay(ctx, wx, wy, scopeW, wh, 6, 0.08);
      const sslCols = ['#22c55e', '#22c55e', '#38bdf8', '#38bdf8', '#ef4444', '#ef4444', '#a855f7', '#f59e0b'];
      const labs = ['LF GAIN', 'LF FREQ', 'LMF GAIN', 'LMF Q', 'HMF GAIN', 'HMF FREQ', 'HF GAIN', 'BUS COMP'];
      const vals = [0.5 + (eqGains?.[0] || 0) / 24, 0.35 + this.bass * 0.4, 0.5 + (eqGains?.[1] || 0) / 24, 0.48, 0.5 + (eqGains?.[3] || 0) / 24, 0.62, 0.5 + this.high * 0.4, this.compGr];
      for (let i = 0; i < 8; i++) this._drawKnob(ctx, wx + (ww / 8) * (i + 0.5), knobY, kr, vals[i], sslCols[i], labs[i], 'silver');
    } else if (mode === 'meq-neve1073') {
      // Neve 1073 RAF blue-grey with red Marinair transformer saturation ladder & Marconi blue knobs
      const scopeW = ww * 0.78;
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, scopeW, wh, '#60a5fa', mode, eqGains, eqFreqs, eqQs,
        (hz) => (this.bass * 3.2) * Math.exp(-Math.pow(Math.log2(hz / 110), 2)));
      drawOpticalGlassOverlay(ctx, wx, wy, scopeW, wh, 6, 0.08);
      const gx = wx + scopeW + 14, gw = ww - scopeW - 14;
      ctx.fillStyle = '#070b12'; ctx.beginPath(); ctx.roundRect(gx, wy, gw, wh, 6); ctx.fill();
      ctx.font = `700 8px ${MONO_FONT}`; ctx.fillStyle = '#fca5a5'; ctx.textAlign = 'center';
      ctx.fillText('IRON SAT', gx + gw * 0.5, wy + 16);
      const satSegs = Math.round(Math.min(1, this.energy * 1.45 + this.bass * 0.4) * 10);
      for (let s = 0; s < 10; s++) {
        ctx.fillStyle = s < satSegs ? (s >= 8 ? '#ef4444' : s >= 5 ? '#f59e0b' : '#22c55e') : 'rgba(255,255,255,0.08)';
        ctx.fillRect(gx + 16, wy + wh - 16 - (s + 1) * ((wh - 38) / 10), gw - 32, ((wh - 38) / 10) - 3);
      }
      const labs = ['INPUT dB', 'LOW SHELF', 'LOW FREQ', 'MID GAIN', 'MID FREQ', 'HI 12K', 'HPF HZ'];
      const vals = [0.6 + this.energy * 0.35, 0.55 + this.bass * 0.3, 0.38, 0.5 + this.mid * 0.3, 0.52, 0.62 + this.high * 0.3, 0.25];
      for (let i = 0; i < 7; i++) this._drawKnob(ctx, wx + (ww / 7) * (i + 0.5), knobY, kr, vals[i], '#ef4444', labs[i], 'neve');
    } else if (mode === 'meq-api5500') {
      // API 5500 dual proportional-Q LED ladder + stepped silver switches
      const scopeW = ww * 0.72;
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, scopeW, wh, cfg.accent, mode, eqGains, eqFreqs, eqQs);
      drawOpticalGlassOverlay(ctx, wx, wy, scopeW, wh, 6, 0.08);
      this._drawMiniVU(ctx, wx + scopeW + 12, wy, (ww - scopeW - 18) * 0.5, wh, Math.min(1, this.bass * 1.4 + this.energy * 0.4), '#f59e0b', 'CH-L', false);
      this._drawMiniVU(ctx, wx + scopeW + 18 + (ww - scopeW - 18) * 0.5, wy, (ww - scopeW - 18) * 0.5, wh, Math.min(1, this.high * 1.2 + this.energy * 0.5), '#f59e0b', 'CH-R', false);
      const labs = ['LF dB', 'LMF dB', 'HMF dB', 'HF dB', 'RANGE 2x', '2520 OUT'];
      const vals = [0.5 + this.bass * 0.35, 0.5 + this.mid * 0.3, 0.5 + this.mid * 0.25, 0.5 + this.high * 0.35, 0.65, 0.80];
      for (let i = 0; i < 6; i++) this._drawKnob(ctx, wx + (ww / 6) * (i + 0.5), knobY, kr, vals[i], '#f59e0b', labs[i], 'dark');
    } else if (mode === 'meq-manley') {
      // Manley Massive Passive champagne dual-tube shelf curves + big gold knobs
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, ww, wh, '#fbbf24', mode, eqGains, eqFreqs, eqQs,
        (hz) => Math.sin(Math.log2(hz / 250)) * this.energy * 3.5);
      for (let t = 0; t < 4; t++) {
        this._drawTube(ctx, wx + ww - 36 - t * 40, wy + 28, 15, '#fbbf24', t % 2 === 0 ? this.energy : this.bass);
      }
      drawOpticalGlassOverlay(ctx, wx, wy, ww, wh, 6, 0.08);
      const labs = ['L-LV', 'L-BOOST', 'L-MID', 'M-BOOST', 'H-MID', 'H-AIR', 'TRIM L', 'TRIM R'];
      for (let i = 0; i < 8; i++) this._drawKnob(ctx, wx + (ww / 8) * (i + 0.5), knobY, kr, 0.35 + this.bands[i * 4] * 0.6, '#fbbf24', labs[i], 'gold');
    } else if (mode === 'meq-klark31') {
      // Klark Teknik DN360 — 31-Band Graphic Analyzer + Physical Slotted Faders Bank
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, ww, wh, '#10b981', mode, eqGains, eqFreqs, eqQs);
      drawOpticalGlassOverlay(ctx, wx, wy, ww, wh, 6, 0.08);
      const fW = ww / 31;
      for (let i = 0; i < 31; i++) {
        const fx = wx + i * fW + fW * 0.5;
        ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(fx, lowY + 8); ctx.lineTo(fx, lowY + lowH - 8); ctx.stroke();
        const hz = 20 * Math.pow(1000, i / 30);
        const eqDb = this._evalEqDb(eqGains, eqFreqs, eqQs, hz);
        const norm = Math.max(0.05, Math.min(0.95, 0.5 - (eqDb / 28) - (this.bands[i] - 0.3) * 0.4));
        const capY = lowY + 10 + norm * (lowH - 26);
        ctx.fillStyle = i % 3 === 0 ? '#10b981' : '#0f172a';
        ctx.fillRect(fx - Math.min(6, fW * 0.36), capY - 5, Math.min(12, fW * 0.72), 10);
      }
    } else if (mode === 'meq-weiss') {
      // Weiss EQ1-MK2 — Swiss Silver Linear-Phase LCD + Group-Delay Wave + Rotary Encoder Array
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, ww, wh, '#22d3ee', mode, eqGains, eqFreqs, eqQs);
      ctx.beginPath();
      for (let i = 0; i <= 64; i++) {
        const t = i / 64;
        const py = wy + wh * 0.5 + Math.sin(t * 14 + this.time * 2.8) * (6 + this.high * 34);
        if (i === 0) ctx.moveTo(wx, py); else ctx.lineTo(wx + t * ww, py);
      }
      ctx.strokeStyle = 'rgba(244, 114, 182, 0.82)'; ctx.lineWidth = 1.8; ctx.stroke();
      ctx.font = `700 9px ${MONO_FONT}`; ctx.fillStyle = '#67e8f9'; ctx.textAlign = 'left';
      ctx.fillText(`LINEAR PHASE · 192kHz / 40-BIT FLOAT · PK ${(this.energy * 100).toFixed(0)}%`, wx + 12, wy + 18);
      drawOpticalGlassOverlay(ctx, wx, wy, ww, wh, 6, 0.08);
      const labs = ['BAND 1', 'BAND 2', 'BAND 3', 'BAND 4', 'BAND 5', 'BAND 6', 'BAND 7', 'DYN THRESH'];
      for (let i = 0; i < 8; i++) this._drawKnob(ctx, wx + (ww / 8) * (i + 0.5), knobY, kr, 0.25 + this.bands[i * 4] * 0.7, '#22d3ee', labs[i], 'silver');
    } else if (mode === 'meq-baxandall') {
      // Dangerous BAX — Smooth Low/High Baxandall Tilt Shelves + Gold Mastering Readout
      this._drawGlassSpectrumAndCurve(ctx, wx, wy, ww, wh, '#f97316', mode, eqGains, eqFreqs, eqQs,
        (_hz, t) => (t - 0.5) * (this.high - this.bass) * 16);
      ctx.font = `700 9px ${MONO_FONT}`; ctx.fillStyle = '#fed7aa'; ctx.textAlign = 'left';
      ctx.fillText(`TILT ${(this.high - this.bass >= 0 ? '+' : '') + ((this.high - this.bass) * 6).toFixed(1)} dB/OCT`, wx + 12, wy + 18);
      drawOpticalGlassOverlay(ctx, wx, wy, ww, wh, 6, 0.08);
      const labs = ['HPF 18Hz', 'LOW CUT', 'BAX BASS', 'WARMTH', 'AIR TILT', 'BAX TREB', 'LPF 70k'];
      for (let i = 0; i < 7; i++) this._drawKnob(ctx, wx + (ww / 7) * (i + 0.5), knobY, kr, 0.4 + this.bands[i * 4] * 0.55, '#f97316', labs[i], 'gold');
    } else if (mode === 'meq-midside') {
      // M/S Matrix — Dual Mid (Cyan) vs Side (Magenta) Spectrum + Phase Correlation Bar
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
      for (let i = 0; i < 6; i++) this._drawKnob(ctx, wx + (ww / 6) * (i + 0.5), knobY, kr, i % 2 === 0 ? 0.3 + this.mid * 0.65 : 0.3 + this.high * 0.65, i < 2 ? '#38bdf8' : '#ec4899', labs[i], 'dark');
    } else {
      // meq-atmos — Dolby Atmos 7.1.4 Spatial Bed + 12 Object Telemetry Bars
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
        ctx.font = `700 7.5px ${MONO_FONT}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center';
        ctx.fillText(spkNames[i], bx + (bw - 6) * 0.5, wy + wh - 8);
      }
      drawOpticalGlassOverlay(ctx, wx, wy, ww, wh, 6, 0.08);
      const labs = ['LCR BED', 'SURR BED', 'TOP FRONT', 'TOP REAR', 'LFE TRIM', 'DIVERGENCE'];
      for (let i = 0; i < 6; i++) this._drawKnob(ctx, wx + (ww / 6) * (i + 0.5), knobY, kr, 0.25 + this.bands[i * 5] * 0.7, '#06b6d4', labs[i], 'dark');
    }
  }
}
