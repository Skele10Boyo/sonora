import { ambientBackdrop } from './ambient-backdrop.js';
import { extractLogBands } from './dynamics-tuner.js';
import { drawMachinedChassis, drawOpticalGlassOverlay, computeAdaptiveDeckRect, drawChassisShadow } from './brand-emblems.js';

const MONO = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

const SEG7_MASK = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f, 0x40];

export class HorologyAutomataSuite {
  constructor() {
    this.time = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;

    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.toothVib = new Float32Array(32);
    this.harmX = new Float32Array(256);
    this.harmY = new Float32Array(256);
    this.harmHead = 0;

    this.cageAngle = 0;
    this.gearAngle = 0;
    this.cylAngle = 0;
    this.balancePhase = 0;

    this.variants = {
      'horo-tourbillon': 0,
      'horo-astrarium': 0,
      'horo-nixie-chronometer': 0,
      'horo-antikythera': 0,
      'horo-metronome-pendulum': 0,
      'horo-music-box': 0,
    };
  }

  onAction(mode, idx) {
    if (mode in this.variants) this.variants[mode] = idx;
  }

  _updateAudio(binsOrData, dt) {
    const stats = extractLogBands(binsOrData, this.bands, this.peaks, dt, {
      minHz: 24, maxHz: 19000, attack: 38, release: 11, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;

    const vibDec = Math.exp(-dt * 8.0);
    for (let i = 0; i < 32; i++) {
      this.toothVib[i] = this.bands[i] > 0.14 ? Math.max(this.toothVib[i], this.bands[i]) : this.toothVib[i] * vibDec;
    }

    this.cageAngle += dt * (0.45 + this.energy * 2.2);
    this.gearAngle += dt * (0.32 + this.bass * 1.6);
    this.cylAngle += dt * (0.65 + this.mid * 1.8);
    this.balancePhase += dt * (5.2 + this.bass * 4.5);

    this.harmHead = (this.harmHead + 1) % 256;
    const amp = 0.22 + this.energy * 0.78;
    this.harmX[this.harmHead] = Math.sin(this.time * 2.4 + this.bass * 1.5) * amp;
    this.harmY[this.harmHead] = Math.cos(this.time * 3.6 - this.high * 1.5) * amp;
  }

  _drawGear(ctx, cx, cy, r, teeth, rot, col) {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
    ctx.strokeStyle = col; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, r * 0.25, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = col;
    for (let i = 0; i < teeth; i++) {
      const a = (i / teeth) * Math.PI * 2;
      ctx.save(); ctx.rotate(a);
      ctx.fillRect(-3, -r, 6, r * 0.18);
      if (i % 4 === 0) ctx.fillRect(-2, -r * 0.85, 4, r * 0.6);
      ctx.restore();
    }
    ctx.restore();
  }

  _drawNixieTube(ctx, x, y, w, h, digitIdx, energy) {
    // Glass cylinder envelope
    ctx.fillStyle = '#0b0806';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, w * 0.35); ctx.fill();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.32)'; ctx.lineWidth = 1.6; ctx.stroke();

    // Fine hexagonal wire mesh hint
    ctx.strokeStyle = 'rgba(255, 190, 110, 0.08)'; ctx.lineWidth = 1;
    for (let my = y + 14; my < y + h - 10; my += 10) {
      ctx.beginPath(); ctx.moveTo(x + 6, my); ctx.lineTo(x + w - 6, my); ctx.stroke();
    }

    const mask = SEG7_MASK[Math.max(0, Math.min(10, digitIdx))];
    const px = x + w * 0.24, py = y + h * 0.18, pw = w * 0.52, ph = h * 0.64;
    const thick = Math.max(3.5, w * 0.085);
    const segs = [
      [px, py, pw, thick],
      [px + pw - thick, py, thick, ph * 0.5],
      [px + pw - thick, py + ph * 0.5, thick, ph * 0.5],
      [px, py + ph - thick, pw, thick],
      [px, py + ph * 0.5, thick, ph * 0.5],
      [px, py, thick, ph * 0.5],
      [px, py + ph * 0.5 - thick * 0.5, pw, thick],
    ];
    for (let s = 0; s < 7; s++) {
      const on = (mask >> s) & 1;
      const [sx, sy, sw, sh] = segs[s];
      if (on) {
        ctx.fillStyle = `rgba(255, 110, 20, ${(0.28 + energy * 0.35).toFixed(3)})`;
        ctx.fillRect(sx - 2, sy - 2, sw + 4, sh + 4);
        ctx.fillStyle = '#ff7b1c';
        ctx.fillRect(sx, sy, sw, sh);
        ctx.fillStyle = '#fff3c4';
        ctx.fillRect(sx + 1, sy + 1, Math.max(1.5, sw - 2), Math.max(1.5, sh - 2));
      } else {
        ctx.fillStyle = 'rgba(255, 120, 40, 0.07)';
        ctx.fillRect(sx, sy, sw, sh);
      }
    }
    drawOpticalGlassOverlay(ctx, x, y, w, h, w * 0.35, 0.12);
  }

  render(ctx, w, h, mode, binsOrData, dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.time += safeDt;
    this._updateAudio(binsOrData, safeDt);

    if (mode === 'horo-nixie-chronometer') {
      // FIXED: Photorealistic IN-18 6-Tube Brushed Walnut & Brass Nixie Audio Chronometer
      ambientBackdrop.render(ctx, w, h, this.energy, safeDt);
      const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 2.65 });
      drawChassisShadow(ctx, rx, ry, rw, rh, 14);
      drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: 'pultec', screws: true, radius: 14 });
      ctx.font = `800 11px ${MONO}`; ctx.fillStyle = '#f59e0b'; ctx.textAlign = 'left';
      ctx.fillText('SONORA IN-18 NIXIE CHRONOMETER · REAL-TIME PEAK & dB', rx + 28, ry + 30);

      const tubeAreaW = rw - 72, tubeW = Math.min(88, (tubeAreaW - 80) / 6), tubeH = rh * 0.50;
      const startX = rx + (rw - (tubeW * 6 + 66)) * 0.5, tubeY = ry + 48;
      const dbVal = Math.round(Math.max(0, Math.min(99, this.energy * 98)));
      const hzBand = Math.round(20 + this.bass * 79);
      const secVal = Math.floor(this.time) % 60;
      const digits = [Math.floor(dbVal / 10), dbVal % 10, Math.floor(hzBand / 10), hzBand % 10, Math.floor(secVal / 10), secVal % 10];
      for (let i = 0; i < 6; i++) {
        const tx = startX + i * (tubeW + 12) + (i >= 2 ? 8 : 0) + (i >= 4 ? 8 : 0);
        this._drawNixieTube(ctx, tx, tubeY, tubeW, tubeH, digits[i], this.bands[i * 5]);
      }
      // Glowing 24-band warm plasma bargraph underneath Nixie bank
      const bx = rx + 28, by = tubeY + tubeH + 18, bw = rw - 56, bh = rh - (tubeY + tubeH - ry) - 34;
      ctx.fillStyle = '#080504'; ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 6); ctx.fill();
      const cw = bw / 24;
      for (let i = 0; i < 24; i++) {
        const b = this.bands[i], barH = b * (bh - 14);
        ctx.fillStyle = b > 0.72 ? '#fff3c4' : '#ff7b1c';
        ctx.fillRect(bx + i * cw + 3, by + bh - 7 - barH, Math.max(3, cw - 6), barH);
      }
      return;
    }

    ctx.fillStyle = '#070604'; ctx.fillRect(0, 0, w, h);
    const cx = w * 0.5, cy = h * 0.5, R = Math.min(w, h) * 0.39;

    if (mode === 'horo-tourbillon') {
      this._drawGear(ctx, cx, cy, R * 0.92, 24, this.gearAngle, 'rgba(217, 119, 6, 0.45)');
      this._drawGear(ctx, cx, cy, R * 0.52, 16, -this.cageAngle, '#f59e0b');
      const esc = Math.sin(this.balancePhase) * (0.65 + this.bass * 0.6);
      this._drawGear(ctx, cx, cy, R * 0.28, 12, esc, '#fde68a');
      ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2); ctx.fill();
    } else if (mode === 'horo-astrarium') {
      ctx.strokeStyle = '#d97706'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2, b = this.bands[i * 2];
        const px = cx + Math.cos(a) * R * 0.78, py = cy + Math.sin(a) * R * 0.78;
        ctx.fillStyle = b > 0.3 ? '#fde68a' : '#78350f';
        ctx.beginPath(); ctx.arc(px, py, 5 + b * 10, 0, Math.PI * 2); ctx.fill();
      }
      const sunA = this.cageAngle;
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(sunA) * R * 0.85, cy + Math.sin(sunA) * R * 0.85); ctx.stroke();
    } else if (mode === 'horo-antikythera') {
      this._drawGear(ctx, cx - R * 0.38, cy, R * 0.52, 20, this.gearAngle, '#10b981');
      this._drawGear(ctx, cx + R * 0.36, cy, R * 0.46, 18, -this.gearAngle * 1.12, '#d97706');
      this._drawGear(ctx, cx, cy - R * 0.34, R * 0.28, 12, this.cageAngle * 1.5, '#fde68a');
    } else if (mode === 'horo-metronome-pendulum') {
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.38)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx - R * 0.55, h * 0.86); ctx.lineTo(cx, h * 0.14); ctx.lineTo(cx + R * 0.55, h * 0.86); ctx.closePath(); ctx.stroke();
      const sw = Math.sin(this.balancePhase * 0.55) * (0.45 + this.bass * 0.55);
      const px = cx + Math.sin(sw) * R * 0.9, py = h * 0.82 - Math.cos(sw) * R * 0.9;
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(cx, h * 0.82); ctx.lineTo(px, py); ctx.stroke();
      ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(px, py, 12 + this.bass * 8, 0, Math.PI * 2); ctx.fill();
    } else {
      // horo-music-box — 32 Plucking Steel Comb Tines Over Rotating Pinned Brass Cylinder
      const bw = (w * 0.82) / 32, sx = w * 0.09, baseY = h * 0.72;
      ctx.fillStyle = '#92400e'; ctx.fillRect(sx - 10, h * 0.24, w * 0.82 + 20, h * 0.22);
      for (let i = 0; i < 32; i++) {
        const vib = Math.sin(this.time * 42 + i) * this.toothVib[i] * 8;
        const th = h * (0.28 + (i / 31) * 0.18);
        ctx.fillStyle = this.toothVib[i] > 0.25 ? '#fde68a' : '#94a3b8';
        ctx.fillRect(sx + i * bw + 3 + vib, baseY - th, bw - 6, th);
      }
    }
  }
}
