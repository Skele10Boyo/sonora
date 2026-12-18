import { extractLogBands } from './dynamics-tuner.js';

const MONO = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

export class AstrophysicsSpaceSuite {
  constructor() {
    this.time = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;

    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.pulseRows = 24;
    this.pulseCols = 32;
    this.pulseData = new Float32Array(this.pulseRows * this.pulseCols);
    this.pulseHead = 0;
    this.gwBuf = new Float32Array(180);
    this.gwHead = 0;

    this.variants = {
      'astro-pulsar-timing': 0,
      'astro-gw-chirp': 0,
      'astro-hr-diagram': 0,
      'astro-exoplanet-transit': 0,
      'astro-jwst-nirspec': 0,
      'astro-magnetosphere': 0,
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

    this.pulseHead = (this.pulseHead + 1) % this.pulseRows;
    const rowOff = this.pulseHead * this.pulseCols;
    for (let c = 0; c < this.pulseCols; c++) {
      this.pulseData[rowOff + c] = this.bands[c];
    }

    this.gwHead = (this.gwHead + 1) % 180;
    const phase = (this.time * 1.4) % 1.0;
    const env = phase < 0.78 ? Math.pow(phase / 0.78, 2.2) : Math.exp(-(phase - 0.78) * 18.0);
    this.gwBuf[this.gwHead] = Math.sin(phase * (14 + phase * 58)) * env * (stats.active ? 0.25 + this.energy * 0.9 : 0.05);
  }

  render(ctx, w, h, mode, binsOrData, dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.time += safeDt;
    this._updateAudio(binsOrData, safeDt);

    ctx.fillStyle = '#03050a';
    ctx.fillRect(0, 0, w, h);
    const cx = w * 0.5, cy = h * 0.5, R = Math.min(w, h) * 0.36;

    if (mode === 'astro-pulsar-timing') {
      // CP1919 Stacked Radio Pulsar Spectral Fold Waterfall
      const pad = 44;
      for (let r = this.pulseRows - 1; r >= 0; r--) {
        const rIdx = (this.pulseHead - r + this.pulseRows) % this.pulseRows;
        const off = rIdx * this.pulseCols;
        const yBase = h * 0.88 - r * ((h * 0.68) / this.pulseRows);
        ctx.beginPath(); ctx.moveTo(pad, yBase);
        for (let c = 0; c < this.pulseCols; c++) {
          const x = pad + (c / (this.pulseCols - 1)) * (w - pad * 2);
          const bell = Math.exp(-Math.pow((c / 31 - 0.5) * 3.6, 2));
          ctx.lineTo(x, yBase - this.pulseData[off + c] * (75 + bell * 65));
        }
        ctx.lineTo(w - pad, yBase);
        ctx.fillStyle = '#03050a'; ctx.fill();
        ctx.strokeStyle = r === 0 ? '#38bdf8' : 'rgba(226,232,240,0.68)';
        ctx.lineWidth = r === 0 ? 2.2 : 1.4; ctx.stroke();
      }
    } else if (mode === 'astro-gw-chirp') {
      for (let k = 1; k <= 5; k++) {
        ctx.strokeStyle = `rgba(52, 211, 153, ${(0.12 + this.bass * 0.4).toFixed(3)})`;
        ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy * 0.72, (R * 0.22 * k) + this.bass * 20, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.strokeStyle = '#34d399'; ctx.lineWidth = 2.6; ctx.beginPath();
      for (let i = 0; i < 180; i++) {
        const idx = (this.gwHead + i) % 180, x = 36 + (i / 179) * (w - 72), y = h * 0.78 - this.gwBuf[idx] * (h * 0.16);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    } else if (mode === 'astro-hr-diagram') {
      const cols = ['#60a5fa', '#bae6fd', '#f8fafc', '#fef08a', '#fbbf24', '#fb923c', '#ef4444'];
      for (let i = 0; i < 64; i++) {
        const t = i / 63, sx = w * 0.14 + t * w * 0.72, sy = h * 0.18 + t * h * 0.64 + Math.sin(i * 2.1) * 36;
        const b = this.bands[i % 32];
        ctx.fillStyle = cols[Math.min(6, Math.floor(t * 7))];
        ctx.beginPath(); ctx.arc(sx, sy, 2.5 + b * 10, 0, Math.PI * 2); ctx.fill();
      }
      ctx.font = `700 10px ${MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'left';
      ctx.fillText('HERTZSPRUNG-RUSSELL MAIN SEQUENCE (O-B-A-F-G-K-M)', 32, 28);
    } else if (mode === 'astro-exoplanet-transit') {
      const starR = R * (0.58 + this.bass * 0.06);
      ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.arc(cx, cy * 0.85, starR, 0, Math.PI * 2); ctx.fill();
      const px = cx + Math.sin(this.time * 0.9) * starR * 1.45;
      ctx.fillStyle = '#03050a'; ctx.beginPath(); ctx.arc(px, cy * 0.85, starR * 0.24, 0, Math.PI * 2); ctx.fill();
      const bw = (w - 80) / 32;
      for (let i = 0; i < 32; i++) {
        const bh = this.bands[i] * (h * 0.22);
        ctx.fillStyle = '#38bdf8'; ctx.fillRect(40 + i * bw + 2, h * 0.90 - bh, bw - 4, bh);
      }
    } else if (mode === 'astro-jwst-nirspec') {
      // 18-Segment Golden Honeycomb Primary Mirror igniting to bands
      const hexR = Math.min(w, h) * 0.065;
      const rings = [[0,0],[1,0],[-1,0],[0.5,0.86],[-0.5,0.86],[0.5,-0.86],[-0.5,-0.86],[2,0],[-2,0],[1.5,0.86],[-1.5,0.86],[1.5,-0.86],[-1.5,-0.86],[1,1.72],[-1,1.72],[1,-1.72],[-1,-1.72],[0,1.72]];
      rings.forEach(([ox, oy], idx) => {
        const hx = cx + ox * hexR * 1.9, hy = cy * 0.82 + oy * hexR * 1.9;
        const b = this.bands[(idx * 2) % 32];
        ctx.fillStyle = `rgba(250, 204, 21, ${(0.24 + b * 0.76).toFixed(3)})`;
        ctx.strokeStyle = '#fde68a'; ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
          if (k === 0) ctx.moveTo(hx + Math.cos(a) * hexR, hy + Math.sin(a) * hexR);
          else ctx.lineTo(hx + Math.cos(a) * hexR, hy + Math.sin(a) * hexR);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
      });
    } else {
      // astro-magnetosphere — Earth Dipolar Van Allen Belts + Solar Wind Bow Shock
      for (let l = 1; l <= 5; l++) {
        const b = this.bands[l * 5];
        ctx.strokeStyle = l % 2 ? `rgba(56, 189, 248, ${(0.3 + b * 0.7).toFixed(3)})` : `rgba(168, 85, 247, ${(0.3 + b * 0.7).toFixed(3)})`;
        ctx.lineWidth = 2 + b * 3;
        ctx.beginPath(); ctx.ellipse(cx - l * 28, cy, l * 32, R * 0.65, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(cx + l * 28, cy, l * 32, R * 0.65, 0, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = '#0284c7'; ctx.beginPath(); ctx.arc(cx, cy, R * 0.22, 0, Math.PI * 2); ctx.fill();
    }
  }
}
