import { extractLogBands } from './dynamics-tuner.js';

const MONO_FONT = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

export class ArchitecturalLightSuite {
  constructor() {
    this.time = 0;
    this.bands = new Float32Array(40);
    this.peaks = new Float32Array(40);
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.sparks = new Float32Array(120);
    for (let i = 0; i < 120; i++) this.sparks[i] = ((i * 89 + 17) % 997) / 997;
  }

  _update(data, dt) {
    const safeDt = Math.min(0.05, Math.max(0.0004, dt || 0.016));
    this.time += safeDt;
    const stats = extractLogBands(data, this.bands, this.peaks, safeDt, {
      minHz: 24, maxHz: 19500, attack: 40, release: 11, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);
    ctx.fillStyle = '#030408';
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5, cy = h * 0.5;

    if (mode === 'lit8-arena') {
      // Stadium Moving-Head Concert Truss + Volumetric Crossing Beams + Floor Pyrotechnics
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#040612'); bg.addColorStop(0.75, '#0b0e1e'); bg.addColorStop(1, '#190814');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = '#334155'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(0, h * 0.09); ctx.lineTo(w, h * 0.09); ctx.stroke();
      const heads = 12;
      for (let i = 0; i < heads; i++) {
        const sx = (w / (heads + 1)) * (i + 1), sy = h * 0.09;
        const b = this.bands[Math.min(39, i * 3)];
        const sway = Math.sin(this.time * (1.2 + this.bass * 1.4) + i * 0.7) * (w * 0.16);
        const ex = sx + sway;
        const beamW = 28 + b * 90;
        const g = ctx.createLinearGradient(sx, sy, ex, h);
        const rgb = i % 3 === 0 ? '56, 189, 248' : i % 3 === 1 ? '244, 63, 94' : '168, 85, 247';
        g.addColorStop(0, `rgba(${rgb}, ${(0.28 + b * 0.65).toFixed(3)})`);
        g.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(sx - 5, sy); ctx.lineTo(sx + 5, sy); ctx.lineTo(ex + beamW, h); ctx.lineTo(ex - beamW, h); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(sx, sy, 4 + b * 5, 0, Math.PI * 2); ctx.fill();
      }
      // Crowd stage floor LED array
      const bw = w / 32;
      for (let i = 0; i < 32; i++) {
        const bh = this.bands[i] * (h * 0.22);
        ctx.fillStyle = i % 2 ? 'rgba(56,189,248,0.45)' : 'rgba(244,63,94,0.45)';
        ctx.fillRect(i * bw + 3, h - bh, Math.max(2, bw - 6), bh);
      }
    } else if (mode === 'lit8-rosewindow') {
      // Gothic Cathedral Radial Stained-Glass Rose Window + Drifting Sunbeams
      const R = Math.min(w, h) * 0.44;
      for (let layer = 0; layer < 2; layer++) {
        const slices = layer === 0 ? 32 : 16;
        const maxR = layer === 0 ? R : R * 0.56;
        for (let i = 0; i < slices; i++) {
          const a = (i / slices) * Math.PI * 2 + this.time * (layer === 0 ? 0.06 : -0.1);
          const b = this.bands[(i * (layer + 1)) % 40];
          ctx.beginPath(); ctx.moveTo(cx, cy);
          ctx.arc(cx, cy, maxR * (0.58 + b * 0.42), a, a + (Math.PI * 2) / slices);
          ctx.closePath();
          ctx.fillStyle = i % 3 === 0 ? `rgba(56,189,248,${(0.32 + b * 0.55).toFixed(3)})`
            : i % 3 === 1 ? `rgba(244,63,94,${(0.32 + b * 0.55).toFixed(3)})`
            : `rgba(251,191,36,${(0.32 + b * 0.55).toFixed(3)})`;
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 1.4; ctx.stroke();
        }
      }
      ctx.fillStyle = '#030408'; ctx.beginPath(); ctx.arc(cx, cy, R * 0.16, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fde68a'; ctx.lineWidth = 3; ctx.stroke();
    } else if (mode === 'lit8-organpipes') {
      // Gilded Brass Cathedral Pipe Organ — 40 Harmonic Pipes Lighting Up From Mouths
      const nPipes = 40;
      const pw = (w * 0.88) / nPipes;
      const sx = w * 0.06, baseY = h * 0.86;
      for (let i = 0; i < nPipes; i++) {
        const distFromEdge = Math.abs(i - 19.5) / 19.5;
        const pipeH = h * (0.28 + distFromEdge * 0.48);
        const b = this.bands[i];
        const px = sx + i * pw + 2;
        const g = ctx.createLinearGradient(px, 0, px + pw - 4, 0);
        g.addColorStop(0, '#475569'); g.addColorStop(0.45, '#fde68a'); g.addColorStop(1, '#334155');
        ctx.fillStyle = g;
        ctx.fillRect(px, baseY - pipeH, Math.max(3, pw - 4), pipeH);
        const flame = b * (h * 0.24);
        ctx.fillStyle = `rgba(251, 191, 36, ${(0.22 + b * 0.78).toFixed(3)})`;
        ctx.fillRect(px, baseY - pipeH - flame, Math.max(3, pw - 4), flame);
        if (this.peaks[i] > 0.02) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(px, baseY - pipeH - this.peaks[i] * (h * 0.24) - 3, Math.max(3, pw - 4), 2.5);
        }
      }
    } else if (mode === 'lit8-brutalist') {
      // Tadao Ando Concrete Gallery with Razor Architectural Skylight Slits
      ctx.fillStyle = '#0c0e12'; ctx.fillRect(0, 0, w, h);
      const slits = 10, sw = w * 0.78 / slits;
      for (let i = 0; i < slits; i++) {
        const sx = w * 0.11 + i * sw;
        const b = this.bands[i * 4];
        const intensity = 0.16 + b * 0.84;
        const g = ctx.createLinearGradient(sx, 0, sx + 90 * this.energy, h);
        g.addColorStop(0, `rgba(241, 245, 249, ${intensity.toFixed(3)})`);
        g.addColorStop(0.7, `rgba(203, 213, 225, ${(intensity * 0.35).toFixed(3)})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(sx, 0); ctx.lineTo(sx + sw * (0.18 + b * 0.32), 0);
        ctx.lineTo(sx + sw * 0.85 + 70, h); ctx.lineTo(sx - 20, h);
        ctx.closePath(); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 1;
      for (let y = h * 0.25; y < h; y += h * 0.25) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    } else if (mode === 'lit8-infinity') {
      // Yayoi Kusama Infinite Mirror Chamber with 18 Receding Neon Frames & Floor Dots
      for (let d = 18; d >= 1; d--) {
        const sc = 0.08 + (d / 18) * 0.86;
        const rw = w * sc, rh = h * sc;
        const rx = (w - rw) * 0.5 + Math.sin(this.time * 0.8 + d * 0.2) * (12 * this.energy);
        const ry = (h - rh) * 0.5;
        const b = this.bands[(d * 2) % 40];
        ctx.strokeStyle = d % 2 === 0
          ? `rgba(168, 85, 247, ${(0.20 + b * 0.78).toFixed(3)})`
          : `rgba(56, 189, 248, ${(0.20 + b * 0.78).toFixed(3)})`;
        ctx.lineWidth = 2 + b * 5;
        ctx.strokeRect(rx, ry, rw, rh);
      }
      for (let i = 0; i < 40; i++) {
        const px = this.sparks[i * 3] * w, py = this.sparks[i * 3 + 1] * h;
        const b = this.bands[i];
        ctx.fillStyle = i % 2 ? '#38bdf8' : '#e879f9';
        ctx.beginPath(); ctx.arc(px, py, 2 + b * 8, 0, Math.PI * 2); ctx.fill();
      }
    } else if (mode === 'lit8-neontubes') {
      // Dan Flavin Architectural Neon Tubes + Wall Color Wash
      const tubes = 20;
      const dx = (w * 0.82) / tubes;
      for (let i = 0; i < tubes; i++) {
        const x = w * 0.09 + i * dx + dx * 0.5;
        const b = this.bands[i * 2];
        const tubeH = h * (0.28 + b * 0.62);
        const y0 = cy - tubeH * 0.5;
        const col = i % 3 === 0 ? '#ff2a85' : i % 3 === 1 ? '#00f0ff' : '#fde047';
        ctx.fillStyle = col + '28';
        ctx.fillRect(x - 14, y0 - 10, 28, tubeH + 20);
        ctx.fillStyle = col;
        ctx.fillRect(x - 4, y0, 8, tubeH);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x - 1.5, y0 + 2, 3, tubeH - 4);
      }
    } else if (mode === 'lit8-fogmatrix') {
      // Volumetric Laser-Fog Matrix Slicing Turbulent Cloud Veil with 3D Laser Sheets
      const lines = 28;
      for (let i = 0; i < lines; i++) {
        const u = i / (lines - 1);
        const yBase = h * 0.14 + u * h * 0.72;
        const b = this.bands[Math.min(39, i)];
        ctx.strokeStyle = i % 2 === 0
          ? `rgba(16, 185, 129, ${(0.25 + b * 0.72).toFixed(3)})`
          : `rgba(56, 189, 248, ${(0.25 + b * 0.72).toFixed(3)})`;
        ctx.lineWidth = 1.6 + b * 3.5;
        ctx.beginPath();
        for (let k = 0; k <= 40; k++) {
          const t = k / 40;
          const x = t * w;
          const n = Math.sin(t * 7 + this.time * 2.2 + i * 0.4) * (10 + b * 45);
          if (k === 0) ctx.moveTo(x, yBase + n); else ctx.lineTo(x, yBase + n);
        }
        ctx.stroke();
      }
    } else if (mode === 'lit8-holostage') {
      // Holographic Concert Stage with Rotating Volumetric Ribbon Sculpture & Floor Tiles
      const rx = w * 0.34, ry = h * 0.24;
      for (let r = 0; r < 8; r++) {
        const phase = this.time * (0.9 + r * 0.08);
        ctx.beginPath();
        for (let i = 0; i <= 48; i++) {
          const a = (i / 48) * Math.PI * 2;
          const b = this.bands[(i + r * 4) % 40];
          const px = cx + Math.cos(a + phase) * (rx * (0.45 + b * 0.55));
          const py = cy * 0.92 + Math.sin(a * 2 + phase * 0.7) * (ry * (0.35 + b * 0.65));
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = r % 2 ? '#22d3ee' : '#e879f9';
        ctx.lineWidth = 2.2; ctx.stroke();
      }
      const bw = (w * 0.8) / 24;
      for (let i = 0; i < 24; i++) {
        const b = this.bands[i];
        ctx.fillStyle = `rgba(34, 211, 238, ${(0.2 + b * 0.7).toFixed(3)})`;
        ctx.fillRect(w * 0.1 + i * bw + 3, h * 0.88 - b * 24, bw - 6, 8);
      }
    } else if (mode === 'lit8-chandelier') {
      // Grand Crystal Chandelier — 40 Suspended Prismatic Drops
      const cols = 40;
      for (let i = 0; i < cols; i++) {
        const px = w * 0.06 + (i / (cols - 1)) * w * 0.88;
        const b = this.bands[i];
        const arch = Math.sin((i / (cols - 1)) * Math.PI);
        const len = h * (0.18 + arch * 0.28 + b * 0.36);
        ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, len); ctx.stroke();
        ctx.fillStyle = i % 3 === 0 ? '#fde68a' : i % 3 === 1 ? '#e0f2fe' : '#f9a8d4';
        ctx.beginPath();
        ctx.moveTo(px, len - (6 + b * 10));
        ctx.lineTo(px + (4 + b * 6), len);
        ctx.lineTo(px, len + (8 + b * 12));
        ctx.lineTo(px - (4 + b * 6), len);
        ctx.closePath(); ctx.fill();
      }
    } else {
      // lit8-anamorphic — Cinema Anamorphic Gold/Blue Streaks & Hexagonal Bokeh
      for (let i = 0; i < 18; i++) {
        const b = this.bands[i * 2];
        const py = h * 0.10 + (i / 17) * h * 0.80;
        const sw = w * (0.24 + b * 0.76);
        const g = ctx.createLinearGradient(cx - sw * 0.5, py, cx + sw * 0.5, py);
        g.addColorStop(0, 'rgba(56,189,248,0)');
        g.addColorStop(0.5, i % 3 === 0 ? `rgba(251,191,36,${(0.35 + b * 0.65).toFixed(3)})` : `rgba(56,189,248,${(0.35 + b * 0.65).toFixed(3)})`);
        g.addColorStop(1, 'rgba(56,189,248,0)');
        ctx.fillStyle = g;
        ctx.fillRect(cx - sw * 0.5, py - (1.5 + b * 5), sw, 3 + b * 10);
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(cx, cy, 8 + this.bass * 32, 0, Math.PI * 2); ctx.fill();
    }
  }
}
