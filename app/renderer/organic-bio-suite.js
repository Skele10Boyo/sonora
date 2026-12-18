import { extractLogBands } from './dynamics-tuner.js';

export class OrganicBioSuite {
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
      minHz: 24, maxHz: 18000, attack: 38, release: 10, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);
    ctx.fillStyle = mode === 'bio8-koi' ? '#040b10' : mode === 'bio8-monarch' ? '#0f0804' : '#02090c';
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5, cy = h * 0.5;
    const R = Math.min(w, h) * 0.39;

    if (mode === 'bio8-combjelly') {
      // Ctenophore Comb Jelly Bell + 8 Rippling Spectral Cilia Rows
      const bellRx = R * (0.45 + this.bass * 0.14), bellRy = R * (0.62 - this.bass * 0.08);
      for (let row = 0; row < 8; row++) {
        const xOff = ((row - 3.5) / 3.5) * bellRx * 0.86;
        ctx.beginPath();
        for (let i = 0; i <= 24; i++) {
          const u = (i / 24) * 2 - 1;
          const b = this.bands[(row * 4 + i) % 32];
          const px = cx + xOff * (1 - u * u * 0.25) + Math.sin(u * 4 + this.time * 4 + row) * (4 + b * 14);
          const py = cy - R * 0.1 + u * bellRy * 0.92;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = row % 2 === 0 ? '#00f5d4' : '#f15bb5';
        ctx.lineWidth = 2.4 + this.energy * 3; ctx.stroke();
      }
    } else if (mode === 'bio8-coral') {
      // Glowing Coral Polyp Reef Garden Along Ocean Floor
      const nPolyp = 20;
      for (let i = 0; i < nPolyp; i++) {
        const bx = w * 0.08 + (i / (nPolyp - 1)) * w * 0.84;
        const b = this.bands[Math.floor((i / nPolyp) * 32)];
        const sway = Math.sin(this.time * 1.4 + i) * (14 + this.mid * 24);
        const hCol = h * (0.22 + b * 0.45);
        ctx.strokeStyle = i % 2 ? '#ff6b6b' : '#ffd166';
        ctx.lineWidth = 4 + b * 4;
        ctx.beginPath(); ctx.moveTo(bx, h * 0.9); ctx.quadraticCurveTo(bx + sway * 0.5, h * 0.9 - hCol * 0.5, bx + sway, h * 0.9 - hCol); ctx.stroke();
        ctx.fillStyle = '#00f5d4'; ctx.beginPath(); ctx.arc(bx + sway, h * 0.9 - hCol, 4 + b * 8, 0, Math.PI * 2); ctx.fill();
      }
    } else if (mode === 'bio8-mycelium') {
      // Subterranean Hyphae Network Firing Bioluminescent ATP Pulses
      const nodes = 26;
      for (let i = 0; i < nodes; i++) {
        const a = (i / nodes) * Math.PI * 2 + 0.3, r = R * (0.25 + ((i * 37) % 100) / 115);
        const nx = cx + Math.cos(a) * r * 1.25, ny = cy + Math.sin(a) * r * 0.85;
        const nextA = ((i + 3) / nodes) * Math.PI * 2 + 0.3, nextR = R * (0.25 + (((i + 3) * 37) % 100) / 115);
        const nx2 = cx + Math.cos(nextA) * nextR * 1.25, ny2 = cy + Math.sin(nextA) * nextR * 0.85;
        const b = this.bands[i % 32];
        ctx.strokeStyle = `rgba(167, 243, 208, ${(0.22 + b * 0.72).toFixed(3)})`;
        ctx.lineWidth = 1.4 + b * 3;
        ctx.beginPath(); ctx.moveTo(nx, ny); ctx.quadraticCurveTo(cx, cy, nx2, ny2); ctx.stroke();
        ctx.fillStyle = '#38bdf8'; ctx.beginPath(); ctx.arc(nx, ny, 3 + b * 7, 0, Math.PI * 2); ctx.fill();
      }
    } else if (mode === 'bio8-monarch') {
      // Kaleidoscopic Monarch Butterfly Swarm Flapping to Energy
      const butterflies = 24;
      for (let i = 0; i < butterflies; i++) {
        const a = (i / butterflies) * Math.PI * 2 + this.time * 0.25;
        const b = this.bands[i % 32];
        const rr = R * (0.28 + (i % 4) * 0.22) + b * 45;
        const bx = cx + Math.cos(a) * rr * 1.35, by = cy + Math.sin(a) * rr * 0.78;
        const flap = Math.abs(Math.sin(this.time * (4.5 + b * 5) + i));
        ctx.save(); ctx.translate(bx, by); ctx.rotate(a + Math.PI * 0.5);
        ctx.fillStyle = i % 3 === 0 ? '#fde047' : '#fb923c';
        ctx.beginPath(); ctx.ellipse(-7 * flap, 0, 9 * flap + 2, 13, -0.3, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(7 * flap, 0, 9 * flap + 2, 13, 0.3, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    } else if (mode === 'bio8-murmuration') {
      // Coherent Starling Murmuration Ribbon Wave
      for (let i = 0; i < 130; i++) {
        const t = i / 130;
        const b = this.bands[i % 32];
        const px = cx + Math.sin(t * 7 + this.time * 1.4) * (w * 0.38) + Math.cos(t * 13 - this.time) * 45;
        const py = cy + Math.cos(t * 5 + this.time * 1.1) * (h * 0.32) - b * 40;
        ctx.fillStyle = i % 2 === 0 ? '#e2e8f0' : '#38bdf8';
        ctx.beginPath(); ctx.arc(px, py, 2 + b * 3.5, 0, Math.PI * 2); ctx.fill();
      }
    } else if (mode === 'bio8-koi') {
      for (let r = 0; r < 7; r++) {
        const phase = (this.time * 0.35 + r / 7) % 1;
        ctx.strokeStyle = `rgba(103, 232, 249, ${((1 - phase) * (0.28 + this.bass * 0.55)).toFixed(3)})`;
        ctx.lineWidth = 1.8; ctx.beginPath(); ctx.arc(cx, cy, phase * R * 1.4, 0, Math.PI * 2); ctx.stroke();
      }
      for (let k = 0; k < 4; k++) {
        const a = this.time * (0.55 + k * 0.14) + k * 1.6;
        const orbR = R * (0.34 + k * 0.18), kx = cx + Math.cos(a) * orbR * 1.15, ky = cy + Math.sin(a) * orbR * 0.72;
        ctx.save(); ctx.translate(kx, ky); ctx.rotate(a + Math.PI * 0.5);
        ctx.fillStyle = k % 2 === 0 ? '#f97316' : '#f8fafc';
        ctx.beginPath(); ctx.ellipse(0, 0, 10 + this.bands[k * 7] * 7, 28, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    } else if (mode === 'bio8-fibonacci') {
      // Golden Angle Phyllotaxis 137.5° Spiral
      const golden = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < 220; i++) {
        const b = this.bands[i % 32];
        const rad = Math.sqrt(i / 220) * R * (0.88 + b * 0.44);
        const a = i * golden + this.time * 0.25;
        ctx.fillStyle = i % 2 === 0 ? '#fbbf24' : '#34d399';
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, 2.2 + b * 7, 0, Math.PI * 2); ctx.fill();
      }
    } else if (mode === 'bio8-whale') {
      // Deep Ocean Blue Whale + Expanding Echolocation Sonar Arcs
      for (let i = 0; i < 16; i++) {
        const b = this.bands[(i * 2) % 32];
        const rad = R * (0.14 + (i / 16) * 1.15) + b * 28;
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(14,165,233,0.75)' : 'rgba(103,232,249,0.72)';
        ctx.lineWidth = 1.6 + b * 3.5;
        ctx.beginPath(); ctx.arc(w * 0.28, cy, rad, -0.82, 0.82); ctx.stroke();
      }
      ctx.fillStyle = '#0369a1';
      ctx.beginPath(); ctx.ellipse(w * 0.22, cy, 48, 22, -0.1, 0, Math.PI * 2); ctx.fill();
    } else if (mode === 'bio8-fireflies') {
      // Kuramoto-Coupled Bioluminescent Meadow Fireflies + Swaying Grass
      ctx.strokeStyle = '#14532d'; ctx.lineWidth = 2;
      for (let g = 0; g < 36; g++) {
        const gx = (g / 35) * w, sway = Math.sin(this.time * 1.5 + g) * 12;
        ctx.beginPath(); ctx.moveTo(gx, h); ctx.quadraticCurveTo(gx + sway, h * 0.85, gx + sway * 1.4, h * 0.74); ctx.stroke();
      }
      for (let i = 0; i < 96; i++) {
        const b = this.bands[i % 32];
        const px = (0.5 + Math.sin(this.time * (0.4 + (i % 5) * 0.08) + i * 1.3) * 0.44) * w;
        const py = (0.45 + Math.cos(this.time * (0.35 + (i % 4) * 0.09) + i * 2.1) * 0.38) * h;
        ctx.fillStyle = i % 2 === 0 ? '#bef264' : '#22c55e';
        ctx.globalAlpha = 0.25 + b * 0.75;
        ctx.beginPath(); ctx.arc(px, py, 2.2 + b * 9, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else {
      // bio8-nautilus — Logarithmic Chambered Nautilus Septa Cross-Section
      for (let i = 0; i < 96; i++) {
        const b = this.bands[i % 32];
        const a = i * 0.22 + this.time * 0.25;
        const rad = Math.exp(i * 0.036) * (R * 0.032) * (0.9 + b * 0.34);
        ctx.fillStyle = i % 2 === 0 ? '#fcd34d' : '#38bdf8';
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, 3 + b * 8, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
}
