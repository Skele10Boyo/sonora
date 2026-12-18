import { extractLogBands } from './dynamics-tuner.js';

export class QuantumCosmosSuite {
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
      minHz: 24, maxHz: 19000, attack: 38, release: 11, peakFall: 0.48,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);
    ctx.fillStyle = '#03050a';
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5, cy = h * 0.5;
    const R = Math.min(w, h) * 0.37;

    if (mode === 'qcos-gargantua') {
      // Relativistic Accretion Disk + Doppler Lensing Halo + Shadow Horizon
      for (let i = 0; i < 6; i++) {
        const rad = R * (0.38 + i * 0.14) + this.bands[i * 5] * 30;
        ctx.beginPath();
        for (let k = 0; k <= 64; k++) {
          const a = (k / 64) * Math.PI * 2 + this.time * (0.25 + i * 0.05);
          const rx = cx + Math.cos(a) * rad, ry = cy + Math.sin(a) * rad * 0.34;
          if (k === 0) ctx.moveTo(rx, ry); else ctx.lineTo(rx, ry);
        }
        ctx.closePath();
        ctx.strokeStyle = i % 2 ? 'rgba(255,159,67,0.82)' : 'rgba(255,234,167,0.72)';
        ctx.lineWidth = 2.4 + this.bass * 3.5; ctx.stroke();
      }
      ctx.strokeStyle = '#fde68a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, R * (0.30 + this.bass * 0.06), 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#000000'; ctx.beginPath(); ctx.arc(cx, cy, R * 0.27, 0, Math.PI * 2); ctx.fill();
    } else if (mode === 'qcos-cern') {
      // LHC Circular Detector Cross-Section + Calorimeter Tiles + Curving Tracks
      const segs = 32;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const val = this.bands[i];
        const rIn = R * 0.65, rOut = rIn + 14 + val * 44;
        ctx.strokeStyle = i % 2 ? '#38bdf8' : '#f43f5e';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn);
        ctx.lineTo(cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut);
        ctx.stroke();
      }
      for (let t = 0; t < 18; t++) {
        const a = (t / 18) * Math.PI * 2 + this.time * 0.9;
        const len = R * (0.42 + this.bands[t] * 0.45);
        ctx.strokeStyle = t % 3 ? '#facc15' : '#38bdf8'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(cx, cy);
        ctx.quadraticCurveTo(cx + Math.cos(a + 0.5) * len * 0.55, cy + Math.sin(a + 0.5) * len * 0.55, cx + Math.cos(a) * len, cy + Math.sin(a) * len);
        ctx.stroke();
      }
    } else if (mode === 'qcos-bloch') {
      // Quantum Bloch Sphere Meridians & Rotating State Vector + Superposition Bars
      ctx.strokeStyle = 'rgba(168, 85, 247, 0.42)'; ctx.lineWidth = 1.5;
      for (let m = 0; m < 6; m++) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, R * Math.abs(Math.cos((m / 6) * Math.PI + this.time * 0.35)) + 14, R, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath(); ctx.ellipse(cx, cy, R, R * 0.28, 0, 0, Math.PI * 2); ctx.stroke();
      const vx = cx + Math.cos(this.time * 1.6 + this.bass * 2.2) * R * (0.65 + this.energy * 0.35);
      const vy = cy + Math.sin(this.time * 1.1 + this.high * 2.0) * R * 0.78;
      ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(vx, vy); ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(vx, vy, 5 + this.energy * 6, 0, Math.PI * 2); ctx.fill();
    } else if (mode === 'qcos-crab') {
      // Crab Nebula Synchrotron Filaments + Spinning Pulsar Core
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2 + this.time * 0.35;
        const len = R * (0.45 + this.bands[i % 32] * 1.25);
        ctx.strokeStyle = i % 2 ? '#f97316bb' : '#38bdf8bb';
        ctx.lineWidth = 1.8 + this.bands[i % 32] * 3;
        ctx.beginPath(); ctx.moveTo(cx, cy);
        ctx.quadraticCurveTo(cx + Math.cos(a + 0.45) * len * 0.55, cy + Math.sin(a + 0.45) * len * 0.55, cx + Math.cos(a) * len, cy + Math.sin(a) * len);
        ctx.stroke();
      }
    } else if (mode === 'qcos-pulsar') {
      // Rotating Relativistic Lighthouse Beams + Dipole Magnetic Field Lines
      for (let l = 1; l <= 4; l++) {
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.32)'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.ellipse(cx - l * 32, cy, l * 32, R * 0.55, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(cx + l * 32, cy, l * 32, R * 0.55, 0, 0, Math.PI * 2); ctx.stroke();
      }
      for (let s of [-1, 1]) {
        const a = this.time * 1.9 + (s < 0 ? Math.PI : 0);
        const len = R * (1.2 + this.bass * 0.75);
        const jg = ctx.createLinearGradient(cx, cy, cx + Math.cos(a) * len, cy + Math.sin(a) * len);
        jg.addColorStop(0, '#e0f2fe'); jg.addColorStop(1, 'rgba(34,211,238,0)');
        ctx.fillStyle = jg; ctx.beginPath(); ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a - 0.16) * len, cy + Math.sin(a - 0.16) * len);
        ctx.lineTo(cx + Math.cos(a + 0.16) * len, cy + Math.sin(a + 0.16) * len);
        ctx.closePath(); ctx.fill();
      }
    } else if (mode === 'qcos-ligo') {
      // Laser Interferometer Orthogonal Arms + Quadrupole Metric Strain Ripples
      const ox = cx - R * 0.65, oy = cy + R * 0.55;
      ctx.strokeStyle = '#34d399'; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + R * 1.3, oy); ctx.moveTo(ox, oy); ctx.lineTo(ox, oy - R * 1.1); ctx.stroke();
      for (let ring = 0; ring < 7; ring++) {
        const rad = R * (0.24 + ring * 0.13) + this.bands[ring * 4] * 32;
        ctx.beginPath();
        for (let i = 0; i <= 48; i++) {
          const a = (i / 48) * Math.PI * 2;
          const dr = Math.sin(a * 2 + this.time * 4.5 - ring) * (12 + this.bass * 42);
          const rx = cx + Math.cos(a) * (rad + dr), ry = cy + Math.sin(a) * (rad - dr);
          if (i === 0) ctx.moveTo(rx, ry); else ctx.lineTo(rx, ry);
        }
        ctx.closePath(); ctx.strokeStyle = 'rgba(56, 189, 248, 0.68)'; ctx.lineWidth = 1.6; ctx.stroke();
      }
    } else if (mode === 'qcos-bec') {
      // Bose-Einstein Condensate — Ultra-Cold Quantized Vortex Lattice
      const grid = 8, spacing = (R * 1.8) / grid;
      for (let gx = 0; gx < grid; gx++) {
        for (let gy = 0; gy < grid; gy++) {
          const px = cx - R * 0.8 + gx * spacing + Math.sin(this.time * 1.8 + gy) * 6;
          const py = cy - R * 0.8 + gy * spacing + Math.cos(this.time * 1.6 + gx) * 6;
          const b = this.bands[(gx * grid + gy) % 32];
          ctx.fillStyle = b > 0.4 ? '#38bdf8' : '#818cf8';
          ctx.beginPath(); ctx.arc(px, py, 3 + b * 12, 0, Math.PI * 2); ctx.fill();
        }
      }
    } else if (mode === 'qcos-dyson') {
      // Concentric Rotating Dyson Hexagonal Collector Shells
      for (let ring = 0; ring < 6; ring++) {
        const rad = R * (0.26 + ring * 0.15) + this.bands[ring * 5] * 26;
        const rot = this.time * (0.25 + ring * 0.08) * (ring % 2 === 0 ? 1 : -1);
        ctx.beginPath();
        for (let k = 0; k <= 6; k++) {
          const a = rot + (k / 6) * Math.PI * 2;
          const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = ring % 2 === 0 ? '#fbbf24' : '#f97316';
        ctx.lineWidth = 2.4 + this.bands[ring * 5] * 3.2; ctx.stroke();
      }
      ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(cx, cy, R * (0.14 + this.bass * 0.06), 0, Math.PI * 2); ctx.fill();
    } else if (mode === 'qcos-cosmicweb') {
      const nodes = 30;
      for (let i = 0; i < nodes; i++) {
        const nx = (0.08 + ((i * 73) % 84) / 100) * w + Math.sin(this.time * 0.5 + i) * 18;
        const ny = (0.12 + ((i * 41) % 76) / 100) * h + Math.cos(this.time * 0.4 + i) * 14;
        const b = this.bands[i % 32];
        const nextX = (0.08 + (((i + 5) * 73) % 84) / 100) * w + Math.sin(this.time * 0.5 + i + 5) * 18;
        const nextY = (0.12 + (((i + 5) * 41) % 76) / 100) * h + Math.cos(this.time * 0.4 + i + 5) * 14;
        ctx.strokeStyle = i % 2 === 0 ? '#c084fc66' : '#60a5fa66';
        ctx.lineWidth = 1 + b * 3; ctx.beginPath(); ctx.moveTo(nx, ny); ctx.lineTo(nextX, nextY); ctx.stroke();
        ctx.fillStyle = i % 2 === 0 ? '#c084fc' : '#60a5fa';
        ctx.beginPath(); ctx.arc(nx, ny, 3 + b * 9, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      // qcos-tokamak — Toroidal Magnetic Confinement D-Plasma & Helical Flux Coils
      for (let c = 0; c < 12; c++) {
        const rad = R * (0.32 + c * 0.07);
        ctx.beginPath();
        for (let i = 0; i <= 48; i++) {
          const a = (i / 48) * Math.PI * 2;
          const b = this.bands[i % 32];
          const x = cx + Math.cos(a) * rad * (1 + 0.18 * Math.cos(a)) + Math.sin(a * 3 + this.time * 3) * b * 18;
          const y = cy + Math.sin(a) * rad * 0.85;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = c % 2 ? '#f472b6' : '#38bdf8';
        ctx.lineWidth = 1.8 + this.energy * 2; ctx.stroke();
      }
    }
  }
}
