import { extractLogBands } from './dynamics-tuner.js';

export class KineticSculptureSuite {
  constructor() {
    this.time = 0;
    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
  }

  _update(data, dt) {
    const safeDt = Math.min(0.05, Math.max(0.0004, dt || 0.016));
    this.time += safeDt;
    const stats = extractLogBands(data, this.bands, this.peaks, safeDt, {
      minHz: 24, maxHz: 19000, attack: 38, release: 11, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);
    ctx.fillStyle = '#07080c';
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5, cy = h * 0.5;
    const R = Math.min(w, h) * 0.39;

    if (mode === 'kin8-calder') {
      // Alexander Calder Hierarchical Kinetic Mobile
      ctx.strokeStyle = 'rgba(226,232,240,0.5)'; ctx.lineWidth = 2;
      const a0 = Math.sin(this.time * 0.75) * (0.2 + this.bass * 0.42);
      const ax1 = cx + Math.cos(a0) * R * 0.85, ay1 = h * 0.25 + Math.sin(a0) * 38;
      const ax2 = cx - Math.cos(a0) * R * 0.65, ay2 = h * 0.25 - Math.sin(a0) * 38;
      ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, h * 0.25); ctx.moveTo(ax2, ay2); ctx.lineTo(ax1, ay1); ctx.stroke();
      ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(ax2, ay2 + 52, 24 + this.bass * 24, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(ax2, ay2); ctx.lineTo(ax2, ay2 + 52); ctx.stroke();
      const a1 = Math.cos(this.time * 1.15) * (0.28 + this.high * 0.45);
      const bx1 = ax1 + Math.cos(a1) * R * 0.45, by1 = ay1 + 65 + Math.sin(a1) * 30;
      const bx2 = ax1 - Math.cos(a1) * R * 0.45, by2 = ay1 + 65 - Math.sin(a1) * 30;
      ctx.beginPath(); ctx.moveTo(ax1, ay1); ctx.lineTo(ax1, ay1 + 65); ctx.moveTo(bx2, by2); ctx.lineTo(bx1, by1); ctx.stroke();
      ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.arc(bx1, by1 + 38, 16 + this.energy * 18, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#38bdf8'; ctx.beginPath(); ctx.arc(bx2, by2 + 38, 14 + this.high * 18, 0, Math.PI * 2); ctx.fill();
    } else if (mode === 'kin8-strandbeest') {
      // Theo Jansen Articulated Multi-Linkage Coastal Walker
      const hy = h * 0.78;
      ctx.strokeStyle = 'rgba(226,232,240,0.22)'; ctx.beginPath(); ctx.moveTo(0, hy); ctx.lineTo(w, hy); ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const bx = w * 0.16 + (i / 7) * w * 0.68;
        const ph = this.time * (2.6 + this.energy * 3.4) + i * 0.9;
        const kneeX = bx + Math.cos(ph) * 44, kneeY = cy - 20 + Math.sin(ph) * 28;
        const footX = bx + Math.cos(ph + 0.8) * 58, footY = hy - Math.max(0, Math.sin(ph + 0.8) * (40 + this.bands[i * 4] * 54));
        ctx.strokeStyle = i % 2 === 0 ? '#e2e8f0' : '#fbbf24'; ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(bx, cy - 64); ctx.lineTo(kneeX, kneeY); ctx.lineTo(footX, footY); ctx.stroke();
        ctx.fillStyle = '#38bdf8'; ctx.beginPath(); ctx.arc(kneeX, kneeY, 4.5, 0, Math.PI * 2); ctx.fill();
      }
    } else if (mode === 'kin8-ferrocrown') {
      // Glossy Dark Ferrofluid Crown with Sharp Specular Magnetic Spikes
      for (let ring = 0; ring < 5; ring++) {
        ctx.beginPath();
        const baseR = R * (0.34 + ring * 0.15);
        for (let i = 0; i <= 64; i++) {
          const a = (i / 64) * Math.PI * 2, b = this.bands[i % 32];
          const spike = Math.pow(Math.max(0, Math.sin(a * 12 + this.time * 2.2)), 3) * (18 + b * 64);
          const rx = cx + Math.cos(a) * (baseR + spike), ry = cy + Math.sin(a) * (baseR + spike);
          if (i === 0) ctx.moveTo(rx, ry); else ctx.lineTo(rx, ry);
        }
        ctx.closePath(); ctx.strokeStyle = ring === 0 ? '#f8fafc' : '#64748b'; ctx.lineWidth = 2.4; ctx.stroke();
      }
    } else if (mode === 'kin8-mercury') {
      // Liquid Chrome Mercury Wavefront Pool + Levitating Specular Drops
      for (let i = 0; i < 40; i++) {
        const x = (i / 39) * w, b = this.bands[i % 32];
        const y = cy + Math.sin(i * 0.35 + this.time * 4) * (16 + b * 75);
        ctx.fillStyle = '#e2e8f0'; ctx.beginPath(); ctx.arc(x, y, 5 + b * 12, 0, Math.PI * 2); ctx.fill();
      }
    } else if (mode === 'kin8-origami') {
      // Miura-Ori Tessellated Folding Acoustic Facets
      const cols = 12, rows = 6, cw = (w * 0.8) / cols, ch = (h * 0.7) / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const b = this.bands[(r * 4 + c * 2) % 32];
          const sx = w * 0.1 + c * cw, sy = h * 0.15 + r * ch;
          const fold = (b - 0.3) * 18;
          ctx.fillStyle = `rgba(148, 163, 184, ${(0.12 + b * 0.55).toFixed(3)})`;
          ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(sx + fold, sy); ctx.lineTo(sx + cw + fold, sy + fold * 0.5);
          ctx.lineTo(sx + cw - fold, sy + ch); ctx.lineTo(sx - fold, sy + ch - fold * 0.5);
          ctx.closePath(); ctx.fill(); ctx.stroke();
        }
      }
    } else if (mode === 'kin8-prism') {
      // Optical Crown-Glass Prism Splitting White Light into 7 Rainbow Rays
      const pr = R * 0.52;
      ctx.strokeStyle = 'rgba(255,255,255,0.88)'; ctx.lineWidth = 4 + this.bass * 7;
      ctx.beginPath(); ctx.moveTo(0, cy + 28); ctx.lineTo(cx - pr * 0.44, cy); ctx.stroke();
      const cols = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#38bdf8', '#6366f1', '#a855f7'];
      for (let i = 0; i < 7; i++) {
        const b = this.bands[i * 4];
        const yEnd = cy - 90 + i * 38 + Math.sin(this.time * 2.2 + i) * b * 28;
        ctx.strokeStyle = cols[i]; ctx.lineWidth = 3 + b * 11;
        ctx.beginPath(); ctx.moveTo(cx + pr * 0.35, cy - 8 + i * 3); ctx.lineTo(w, yEnd); ctx.stroke();
      }
      ctx.beginPath(); ctx.moveTo(cx, cy - pr * 0.85); ctx.lineTo(cx + pr * 0.9, cy + pr * 0.72); ctx.lineTo(cx - pr * 0.9, cy + pr * 0.72); ctx.closePath();
      ctx.fillStyle = 'rgba(186, 230, 253, 0.16)'; ctx.fill();
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.8)'; ctx.lineWidth = 2.6; ctx.stroke();
    } else if (mode === 'kin8-orrery') {
      // Clockwork Brass Planetary Orrery + Moons
      for (let p = 1; p <= 6; p++) {
        const orbR = R * (0.2 + p * 0.14);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.28)'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(cx, cy, orbR, 0, Math.PI * 2); ctx.stroke();
        const a = this.time * (1.2 / Math.sqrt(p)) + p * 1.1;
        const b = this.bands[(p * 4) % 32];
        ctx.fillStyle = p % 2 ? '#fbbf24' : '#38bdf8';
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * orbR, cy + Math.sin(a) * orbR, 6 + b * 12, 0, Math.PI * 2); ctx.fill();
      }
    } else if (mode === 'kin8-maglev') {
      // Superconducting Meissner Levitating Rings + Cryogenic Vapor
      for (let i = 0; i < 8; i++) {
        const y = cy + (i - 3.5) * 26 - this.bands[i * 4] * 38;
        const rx2 = R * (0.75 - i * 0.05);
        ctx.strokeStyle = i % 2 ? '#818cf8' : '#38bdf8'; ctx.lineWidth = 3 + this.bands[i * 4] * 3;
        ctx.beginPath(); ctx.ellipse(cx, y, rx2, rx2 * 0.25, 0, 0, Math.PI * 2); ctx.stroke();
      }
    } else if (mode === 'kin8-harmonograph') {
      // Dual-Pendulum Mechanical Harmonograph Ink Curve + Swinging Brass Pendulums
      const p1x = cx + Math.sin(this.time * 1.4) * (R * 0.85), p1y = h * 0.14;
      const p2x = w * 0.18, p2y = cy + Math.cos(this.time * 1.9) * (R * 0.55);
      ctx.strokeStyle = 'rgba(251,191,36,0.45)'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(p1x, p1y); ctx.lineTo(cx, cy); ctx.moveTo(p2x, p2y); ctx.lineTo(cx, cy); ctx.stroke();
      ctx.beginPath();
      const f1 = 2 + Math.round(this.bass * 3), f2 = 3 + Math.round(this.high * 2);
      for (let i = 0; i <= 220; i++) {
        const t = (i / 220) * Math.PI * 2, damp = Math.exp(-t * 0.12);
        const b = this.bands[i % 32];
        const rx = cx + Math.sin(t * f1 + this.time * 1.1) * R * (0.72 + b * 0.28) * damp;
        const ry = cy + Math.cos(t * f2 - this.time * 0.8) * R * (0.72 + b * 0.28) * damp;
        if (i === 0) ctx.moveTo(rx, ry); else ctx.lineTo(rx, ry);
      }
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.2; ctx.stroke();
    } else {
      // kin8-polyrhythm — 16 Concentric Euclidean Polyrhythm Pendulums
      for (let i = 0; i < 16; i++) {
        const rad = R * (0.2 + (i / 15) * 0.9), b = this.bands[i * 2];
        const ang = Math.sin(this.time * (0.9 + i * 0.14)) * 1.15 - Math.PI * 0.5;
        ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(cx, h * 0.78, rad, -Math.PI * 0.88, -Math.PI * 0.12); ctx.stroke();
        const nx = cx + Math.cos(ang) * rad, ny = h * 0.78 + Math.sin(ang) * rad;
        ctx.fillStyle = i % 2 === 0 ? '#34d399' : '#38bdf8';
        ctx.beginPath(); ctx.arc(nx, ny, 4 + b * 8, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
}
