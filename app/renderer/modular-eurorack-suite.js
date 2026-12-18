import { extractLogBands } from './dynamics-tuner.js';

const MONO = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

export class ModularEurorackSuite {
  constructor() {
    this.time = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;

    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.stepIdx = 0;
    this.stepTimer = 0;

    this.cmiRows = 20;
    this.cmiData = new Float32Array(this.cmiRows * 32);
    this.cmiHead = 0;

    this.xyX = new Float32Array(128);
    this.xyY = new Float32Array(128);
    this.xyHead = 0;

    this.variants = {
      'mod-buchla-200e': 0,
      'mod-moog-system55': 0,
      'mod-tb303-acid': 0,
      'mod-eurorack-clouds': 0,
      'mod-fairlight-cmi': 0,
      'mod-tektronix-xy': 0,
    };
  }

  onAction(mode, idx) {
    if (mode in this.variants) this.variants[mode] = idx;
  }

  _updateAudio(binsOrData, dt) {
    const stats = extractLogBands(binsOrData, this.bands, this.peaks, dt, {
      minHz: 24, maxHz: 19000, attack: 38, release: 12, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;

    this.stepTimer += dt * (stats.active ? (4.5 + this.energy * 7.0) : 2.0);
    if (this.stepTimer >= 1) {
      this.stepTimer = 0;
      this.stepIdx = (this.stepIdx + 1) % 16;
    }

    this.cmiHead = (this.cmiHead + 1) % this.cmiRows;
    const off = this.cmiHead * 32;
    for (let i = 0; i < 32; i++) this.cmiData[off + i] = this.bands[i];

    this.xyHead = (this.xyHead + 1) % 128;
    const tL = binsOrData?.timeL || binsOrData?.waveMain;
    const tR = binsOrData?.timeR;
    if (stats.active && tL && tL.length) {
      this.xyX[this.xyHead] = tL[0] * 1.65;
      this.xyY[this.xyHead] = tR && tR.length ? tR[0] * 1.65 : tL[Math.min(tL.length - 1, 8)] * 1.65;
    } else {
      this.xyX[this.xyHead] = Math.sin(this.time * 6.0) * (0.1 + this.bass * 0.9);
      this.xyY[this.xyHead] = Math.cos(this.time * 9.0 + this.mid * 2.0) * (0.1 + this.high * 0.9);
    }
  }

  render(ctx, w, h, mode, binsOrData, dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.time += safeDt;
    this._updateAudio(binsOrData, safeDt);

    if (mode === 'mod-buchla-200e') {
      ctx.fillStyle = '#0d1118'; ctx.fillRect(0, 0, w, h);
      const tL = binsOrData?.timeL || binsOrData?.waveMain;
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2.6; ctx.beginPath();
      for (let i = 0; i < 64; i++) {
        const u = i / 63, raw = (tL && tL.length) ? tL[Math.floor(u * (tL.length - 1))] : Math.sin(u * 10 + this.time * 5) * this.energy;
        const y = h * 0.34 + Math.sin(raw * (3 + this.bass * 5)) * (h * 0.18);
        if (i === 0) ctx.moveTo(40 + u * (w - 80), y); else ctx.lineTo(40 + u * (w - 80), y);
      }
      ctx.stroke();
      const bw = (w - 80) / 16;
      for (let i = 0; i < 16; i++) {
        const bh = this.bands[i * 2] * (h * 0.34);
        ctx.fillStyle = i % 2 ? '#ef4444' : '#38bdf8';
        ctx.fillRect(40 + i * bw + 4, h * 0.88 - bh, bw - 8, bh);
      }
      ctx.font = `700 10px ${MONO}`; ctx.fillStyle = '#f8fafc'; ctx.textAlign = 'left';
      ctx.fillText('BUCHLA 200e WEST-COAST COMPLEX WAVEFOLDER & LPG', 40, 28);
    } else if (mode === 'mod-moog-system55') {
      ctx.fillStyle = '#120d08'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2.8; ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const x = 40 + (i / 31) * (w - 80), cutoff = 8 + this.bass * 20;
        const res = Math.exp(-Math.pow(i - cutoff, 2) * 0.15) * (this.energy * 95);
        const y = h * 0.72 - this.bands[i] * (h * 0.45) - res;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.font = `700 10px ${MONO}`; ctx.fillStyle = '#fde68a'; ctx.textAlign = 'left';
      ctx.fillText('MOOG SYSTEM 55 · 904A LOWPASS LADDER FILTER', 40, 28);
    } else if (mode === 'mod-tb303-acid') {
      ctx.fillStyle = '#090e12'; ctx.fillRect(0, 0, w, h);
      const stepW = (w - 80) / 16;
      for (let i = 0; i < 16; i++) {
        const on = i === this.stepIdx;
        ctx.fillStyle = on ? '#ef4444' : 'rgba(255,255,255,0.08)';
        ctx.fillRect(40 + i * stepW + 4, 52, stepW - 8, 22);
      }
      const bw = (w - 80) / 32;
      for (let i = 0; i < 32; i++) {
        const bh = this.bands[i] * (h * 0.54);
        ctx.fillStyle = '#4ade80'; ctx.fillRect(40 + i * bw + 2, h * 0.88 - bh, bw - 4, bh);
      }
      ctx.font = `800 11px ${MONO}`; ctx.fillStyle = '#4ade80'; ctx.textAlign = 'left';
      ctx.fillText(`TB-303 ACID LINE // STEP ${String(this.stepIdx + 1).padStart(2, '0')} · RESO ${(this.bass * 100).toFixed(0)}%`, 40, 32);
    } else if (mode === 'mod-eurorack-clouds') {
      ctx.fillStyle = '#040914'; ctx.fillRect(0, 0, w, h);
      const cx = w * 0.5, cy = h * 0.5;
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * Math.PI * 2 + this.time * 0.4, b = this.bands[i % 32];
        const rr = Math.min(w, h) * (0.14 + (i % 5) * 0.06) + b * 65;
        ctx.fillStyle = i % 2 ? 'rgba(56, 189, 248, 0.72)' : 'rgba(168, 85, 247, 0.72)';
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * rr * 1.3, cy + Math.sin(a) * rr * 0.85, 3 + b * 10, 0, Math.PI * 2); ctx.fill();
      }
    } else if (mode === 'mod-fairlight-cmi') {
      ctx.fillStyle = '#020b05'; ctx.fillRect(0, 0, w, h);
      const pad = 40;
      for (let r = this.cmiRows - 1; r >= 0; r--) {
        const hIdx = (this.cmiHead - r + this.cmiRows) % this.cmiRows, off = hIdx * 32;
        const yBase = h * 0.88 - r * ((h * 0.66) / this.cmiRows);
        ctx.beginPath(); ctx.moveTo(pad, yBase);
        for (let i = 0; i < 32; i++) ctx.lineTo(pad + (i / 31) * (w - pad * 2), yBase - this.cmiData[off + i] * 84);
        ctx.lineTo(w - pad, yBase);
        ctx.fillStyle = '#020b05'; ctx.fill();
        ctx.strokeStyle = r === 0 ? '#86efac' : '#22c55e88'; ctx.lineWidth = 1.8; ctx.stroke();
      }
    } else {
      // mod-tektronix-xy — Tektronix 465B P31 Phosphor X/Y Vector Oscilloscope
      ctx.fillStyle = '#010a04'; ctx.fillRect(0, 0, w, h);
      const cx = w * 0.5, cy = h * 0.5, R = Math.min(w, h) * 0.39;
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.16)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke();
      ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 2.4; ctx.beginPath();
      for (let i = 0; i < 128; i++) {
        const idx = (this.xyHead + i) % 128;
        const px = cx + this.xyX[idx] * R, py = cy - this.xyY[idx] * R;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  }
}
