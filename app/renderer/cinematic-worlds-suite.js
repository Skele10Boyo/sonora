import { extractLogBands } from './dynamics-tuner.js';

export class CinematicWorldsSuite {
  constructor() {
    this.time = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.particles = new Float32Array(240);
    for (let i = 0; i < 240; i++) this.particles[i] = ((i * 73) % 997) / 997;
  }

  _update(data, dt) {
    const safeDt = Math.min(0.05, Math.max(0.0004, dt || 0.016));
    this.time += safeDt;
    const stats = extractLogBands(data, this.bands, this.peaks, safeDt, {
      minHz: 24, maxHz: 18500, attack: 38, release: 12, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);
    const palettes = {
      'cine-bladerunner': ['#040712', '#1a0b2e', '#ff2a85', '#00f0ff'],
      'cine-shibuya':     ['#060510', '#161030', '#ff3d71', '#38bdf8'],
      'cine-aurora':      ['#020810', '#06202a', '#22f5a8', '#38bdf8'],
      'cine-sahara':      ['#140a04', '#4a210a', '#f59e0b', '#fde68a'],
      'cine-kyoto':       ['#040d09', '#0b261a', '#34d399', '#f472b6'],
      'cine-abyss':       ['#01050c', '#03162b', '#06b6d4', '#818cf8'],
      'cine-caldera':     ['#0d0404', '#2e0b08', '#f97316', '#ef4444'],
      'cine-dolomites':   ['#090814', '#2b1938', '#f472b6', '#fbbf24'],
      'cine-venice':      ['#040814', '#0e1e3a', '#fbbf24', '#60a5fa'],
      'cine-eclipse':     ['#020205', '#100c1e', '#f59e0b', '#e0f2fe'],
    };
    const [bgTop, bgBot, c1, c2] = palettes[mode] || palettes['cine-bladerunner'];

    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, bgTop); sky.addColorStop(0.62, bgBot); sky.addColorStop(1, '#030408');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);

    const horizonY = h * 0.62;
    const colW = w / 32;

    if (mode === 'cine-bladerunner') {
      // Searchlight beams + amber smog skyline + diagonal acid rain + wet neon floor
      for (let b = 0; b < 3; b++) {
        const bx = w * (0.2 + b * 0.3), ang = Math.sin(this.time * 0.7 + b) * 0.35;
        ctx.fillStyle = b === 1 ? 'rgba(0,240,255,0.14)' : 'rgba(255,42,133,0.14)';
        ctx.beginPath(); ctx.moveTo(bx, horizonY); ctx.lineTo(bx + Math.sin(ang) * h - 50, 0); ctx.lineTo(bx + Math.sin(ang) * h + 50, 0); ctx.closePath(); ctx.fill();
      }
      for (let i = 0; i < 32; i++) {
        const bh = 40 + ((i * 53) % 140) + this.bands[i] * h * 0.38;
        ctx.fillStyle = 'rgba(5,7,15,0.94)'; ctx.fillRect(i * colW + 2, horizonY - bh, colW - 4, bh);
        ctx.fillStyle = i % 2 ? c2 : c1; ctx.fillRect(i * colW + 2, horizonY - bh, colW - 4, 2.5);
      }
    } else if (mode === 'cine-shibuya') {
      // Shibuya Crossing — Vertical Katakana/Kanji LED Towers + Zebra Crosswalk Reflections
      for (let i = 0; i < 16; i++) {
        const bw2 = (w / 16) - 8, x = i * (w / 16) + 4;
        const bh = 60 + this.bands[i * 2] * h * 0.44;
        ctx.fillStyle = '#090918'; ctx.fillRect(x, horizonY - bh, bw2, bh);
        ctx.fillStyle = i % 2 ? '#ff3d71' : '#38bdf8';
        ctx.fillRect(x + 4, horizonY - bh + 8, bw2 - 8, 8);
        ctx.fillRect(x + 4, horizonY - bh * 0.55, bw2 - 8, Math.max(6, this.bands[i * 2] * 36));
      }
      for (let z = 0; z < 10; z++) {
        ctx.fillStyle = `rgba(255,255,255,${(0.12 + this.energy * 0.25).toFixed(3)})`;
        ctx.fillRect(w * 0.1 + z * (w * 0.085), horizonY + 26, w * 0.055, h * 0.24);
      }
    } else if (mode === 'cine-aurora') {
      for (let layer = 0; layer < 4; layer++) {
        ctx.beginPath();
        for (let i = 0; i <= 48; i++) {
          const x = (i / 48) * w, b = this.bands[(i + layer * 4) % 32];
          const y = h * (0.16 + layer * 0.08) + Math.sin(i * 0.22 + this.time * (0.7 + layer * 0.2)) * (24 + b * 95);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = layer % 2 === 0 ? c1 + 'aa' : c2 + '88';
        ctx.lineWidth = 14 - layer * 2.5; ctx.stroke();
      }
    } else if (mode === 'cine-sahara') {
      const cx = w * 0.5, cy = horizonY * 0.62, r = Math.min(w, h) * (0.15 + this.bass * 0.05);
      const corona = ctx.createRadialGradient(cx, cy, r * 0.4, cx, cy, r * 2.8);
      corona.addColorStop(0, '#fde68a'); corona.addColorStop(0.5, '#f59e0b66'); corona.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = corona; ctx.beginPath(); ctx.arc(cx, cy, r * 2.8, 0, Math.PI * 2); ctx.fill();
      for (let l = 0; l < 3; l++) {
        ctx.beginPath(); ctx.moveTo(0, horizonY);
        for (let i = 0; i < 32; i++) {
          ctx.lineTo((i / 31) * w, horizonY - 30 - Math.sin(i * 0.26 + l * 1.4 + this.time * 0.4) * 32 - this.bands[i] * h * 0.22);
        }
        ctx.lineTo(w, horizonY); ctx.closePath();
        ctx.fillStyle = l === 2 ? '#291003' : '#4a210a88'; ctx.fill();
      }
    } else if (mode === 'cine-kyoto') {
      // Swaying Bamboo + Crimson Torii Gate Silhouette
      for (let i = 0; i < 18; i++) {
        const bx = (w / 19) * (i + 1), bend = Math.sin(this.time * 0.8 + i) * (10 + this.bands[i % 32] * 35);
        ctx.strokeStyle = i % 2 === 0 ? '#10b98166' : '#05966955'; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.moveTo(bx, h); ctx.quadraticCurveTo(bx + bend * 0.5, h * 0.5, bx + bend, 0); ctx.stroke();
      }
      ctx.fillStyle = '#991b1b';
      ctx.fillRect(w * 0.34, horizonY - 125, 16, 125); ctx.fillRect(w * 0.66 - 16, horizonY - 125, 16, 125);
      ctx.fillRect(w * 0.29, horizonY - 125, w * 0.42, 16);
    } else if (mode === 'cine-abyss') {
      // Hydrothermal vents & sonar sweep rings in Mariana Trench
      const cx = w * 0.5, cy = h * 0.46;
      for (let r = 0; r < 5; r++) {
        const phase = (this.time * 0.45 + r / 5) % 1;
        ctx.strokeStyle = `rgba(6, 182, 212, ${((1 - phase) * (0.2 + this.energy * 0.7)).toFixed(3)})`;
        ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, phase * Math.min(w, h) * 0.45, 0, Math.PI * 2); ctx.stroke();
      }
    } else if (mode === 'cine-caldera') {
      // Volcanic Magma Caldera + Glowing Lava Rivers
      ctx.beginPath(); ctx.moveTo(0, h);
      for (let i = 0; i < 32; i++) {
        const bh = (i < 8 || i > 23) ? 80 : 30;
        ctx.lineTo((i / 31) * w, horizonY - bh - this.bands[i] * h * 0.30);
      }
      ctx.lineTo(w, h); ctx.closePath();
      ctx.fillStyle = '#180604'; ctx.fill();
      ctx.strokeStyle = '#f97316'; ctx.lineWidth = 3; ctx.stroke();
    } else if (mode === 'cine-dolomites') {
      // Sharp Alpine Spires with Pink Alpenglow Rim
      for (let l = 0; l < 2; l++) {
        ctx.beginPath(); ctx.moveTo(0, horizonY);
        for (let i = 0; i < 32; i++) {
          ctx.lineTo((i / 31) * w, horizonY - Math.abs(Math.sin(i * 0.62 + l * 1.1)) * 125 - this.bands[i] * h * 0.26);
        }
        ctx.lineTo(w, horizonY); ctx.closePath();
        ctx.fillStyle = l === 0 ? 'rgba(22,15,36,0.75)' : 'rgba(6,7,14,0.94)'; ctx.fill();
        ctx.strokeStyle = l === 0 ? '#f472b6' : '#fbbf24'; ctx.lineWidth = 2.2; ctx.stroke();
      }
    } else if (mode === 'cine-venice') {
      // Moonlit Venetian Lantern Bridges + Warm Palazzo Windows
      for (let i = 0; i < 5; i++) {
        const lx = (w / 6) * (i + 1), ly = horizonY - 36 - this.bands[i * 5] * 38;
        const lg = ctx.createRadialGradient(lx, ly, 2, lx, ly, 36 + this.energy * 32);
        lg.addColorStop(0, '#fde68a'); lg.addColorStop(1, 'rgba(251,191,36,0)');
        ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(lx, ly, 36 + this.energy * 32, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      // cine-eclipse — Total Solar Eclipse Diamond-Ring & Radial Prominences
      const cx = w * 0.5, cy = horizonY * 0.56, r = Math.min(w, h) * (0.14 + this.bass * 0.045);
      const corona = ctx.createRadialGradient(cx, cy, r * 0.85, cx, cy, r * 3.2);
      corona.addColorStop(0, '#f59e0b'); corona.addColorStop(0.4, 'rgba(224,242,254,0.38)'); corona.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = corona; ctx.beginPath(); ctx.arc(cx, cy, r * 3.2, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * Math.PI * 2 + this.time * 0.25, pLen = r * (1.1 + this.bands[i] * 1.15);
        ctx.strokeStyle = '#fde68a'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); ctx.lineTo(cx + Math.cos(a) * pLen, cy + Math.sin(a) * pLen); ctx.stroke();
      }
      ctx.fillStyle = '#020204'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    }

    // Reflective Water / Floor Spectrum Below Horizon
    for (let i = 0; i < 32; i++) {
      const rh = this.bands[i] * (h - horizonY) * 0.88;
      ctx.fillStyle = (i % 2 === 0 ? c1 : c2) + '99';
      ctx.fillRect(i * colW + 2, horizonY + 2, Math.max(2, colW - 4), rh);
      if (this.peaks[i] > 0.04) {
        ctx.fillStyle = 'rgba(255,255,255,0.68)';
        ctx.fillRect(i * colW + 3, horizonY - this.peaks[i] * h * 0.34, Math.max(2, colW - 6), 2);
      }
    }

    ctx.fillStyle = c2 + 'aa';
    const isUp = mode === 'cine-caldera' || mode === 'cine-abyss';
    for (let i = 0; i < 80; i++) {
      const px = ((this.particles[i * 3] + this.time * 0.03) % 1) * w;
      const rawY = this.particles[i * 3 + 1] + (isUp ? -1 : 1) * this.time * (0.18 + this.energy * 0.42);
      const py = (((rawY % 1) + 1) % 1) * h;
      const streak = mode === 'cine-bladerunner' || mode === 'cine-kyoto' || mode === 'cine-shibuya';
      ctx.fillRect(px, py, streak ? 1.3 : 2.5, streak ? 12 : 2.5);
    }
  }
}
