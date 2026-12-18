import { extractLogBands } from './dynamics-tuner.js';

const MONO = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

export class GeophysicsWeatherSuite {
  constructor() {
    this.time = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;

    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.seisBuf = new Float32Array(180);
    this.seisHead = 0;

    this.variants = {
      'geo-seismograph-drum': 0,
      'geo-isobar-synoptic': 0,
      'geo-lightning-strike': 0,
      'geo-ocean-buoy': 0,
      'geo-volcano-tremor': 0,
      'geo-aurora-magnetometer': 0,
    };
  }

  onAction(mode, idx) {
    if (mode in this.variants) this.variants[mode] = idx;
  }

  _updateAudio(binsOrData, dt) {
    const stats = extractLogBands(binsOrData, this.bands, this.peaks, dt, {
      minHz: 22, maxHz: 18500, attack: 40, release: 12, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;

    this.seisHead = (this.seisHead + 1) % 180;
    const wPts = binsOrData?.timeL || binsOrData?.waveMain;
    const raw = (stats.active && wPts && wPts.length) ? wPts[0] * 1.8 : Math.sin(this.time * 26) * (this.bass * 0.75 + this.mid * 0.35);
    this.seisBuf[this.seisHead] = Math.max(-1, Math.min(1, raw));
  }

  render(ctx, w, h, mode, binsOrData, dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.time += safeDt;
    this._updateAudio(binsOrData, safeDt);

    if (mode === 'geo-seismograph-drum') {
      ctx.fillStyle = '#0a0907'; ctx.fillRect(0, 0, w, h);
      const padX = w * 0.08, sw = w * 0.84;
      for (let line = -3; line <= 3; line++) {
        const y0 = h * 0.45 + line * 36;
        ctx.strokeStyle = line === 0 ? '#f59e0b' : 'rgba(245, 158, 11, 0.24)';
        ctx.lineWidth = line === 0 ? 2.4 : 1.1;
        ctx.beginPath();
        for (let i = 0; i < 180; i++) {
          const idx = (this.seisHead + i + 1 - line * 16 + 360) % 180;
          const px = padX + (i / 179) * sw, py = y0 - this.seisBuf[idx] * (line === 0 ? h * 0.20 : h * 0.08);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      ctx.font = `700 10px ${MONO}`; ctx.fillStyle = '#fbbf24'; ctx.textAlign = 'left';
      ctx.fillText(`HELICORDER M${(1.5 + this.bass * 6.5).toFixed(1)} · P/S-WAVE TREMOR`, padX, 28);
    } else if (mode === 'geo-isobar-synoptic') {
      ctx.fillStyle = '#040a14'; ctx.fillRect(0, 0, w, h);
      const cx = w * 0.5, cy = h * 0.5, R = Math.min(w, h) * 0.40;
      for (let ring = 1; ring <= 8; ring++) {
        ctx.beginPath();
        for (let i = 0; i <= 48; i++) {
          const a = (i / 48) * Math.PI * 2, b = this.bands[(i + ring * 2) % 32];
          const rad = R * (ring / 8) + Math.sin(a * 3 + this.time * 0.8 + ring) * (8 + b * 34);
          const x = cx + Math.cos(a) * rad * 1.25, y = cy + Math.sin(a) * rad * 0.82;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = ring < 4 ? '#f43f5e' : '#38bdf8'; ctx.lineWidth = 1.8; ctx.stroke();
      }
      ctx.font = `800 12px ${MONO}`; ctx.fillStyle = '#f43f5e'; ctx.textAlign = 'center';
      ctx.fillText(`L ${Math.round(1013 - this.bass * 48)} hPa`, cx, cy);
    } else if (mode === 'geo-lightning-strike') {
      ctx.fillStyle = this.bass > 0.62 ? '#121828' : '#05070e'; ctx.fillRect(0, 0, w, h);
      const bolts = 6;
      for (let bIdx = 0; bIdx < bolts; bIdx++) {
        const amp = this.bands[bIdx * 5];
        const bx = w * (0.14 + (bIdx / (bolts - 1)) * 0.72);
        ctx.strokeStyle = amp > 0.35 ? '#e0f2fe' : 'rgba(56, 189, 248, 0.25)';
        ctx.lineWidth = 1.5 + amp * 4;
        ctx.beginPath(); ctx.moveTo(bx, 20);
        for (let seg = 1; seg <= 10; seg++) {
          const y = 20 + (seg / 10) * (h - 50);
          const jit = Math.sin(seg * 4.7 + this.time * 18 + bIdx * 3) * (12 + amp * 55);
          ctx.lineTo(bx + jit, y);
        }
        ctx.stroke();
      }
    } else if (mode === 'geo-ocean-buoy') {
      ctx.fillStyle = '#020b16'; ctx.fillRect(0, 0, w, h);
      for (let l = 0; l < 4; l++) {
        ctx.beginPath();
        for (let i = 0; i <= 48; i++) {
          const u = i / 48, x = u * w, b = this.bands[(i + l * 4) % 32];
          const y = h * (0.48 + l * 0.1) + Math.sin(u * 10 + this.time * (2.2 + l * 0.4)) * (14 + b * 48);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = l === 0 ? '#38bdf8' : 'rgba(14, 165, 233, 0.45)'; ctx.lineWidth = 2.6; ctx.stroke();
      }
      const buoyY = h * 0.48 + Math.sin(this.time * 2.2) * (14 + this.bass * 36);
      ctx.fillStyle = '#f97316'; ctx.beginPath(); ctx.arc(w * 0.5, buoyY - 12, 12, 0, Math.PI * 2); ctx.fill();
    } else if (mode === 'geo-volcano-tremor') {
      ctx.fillStyle = '#0d0404'; ctx.fillRect(0, 0, w, h);
      const cx = w * 0.5, hy = h * 0.72;
      ctx.fillStyle = '#1c0a08';
      ctx.beginPath(); ctx.moveTo(w * 0.15, hy); ctx.lineTo(cx - 48, h * 0.42); ctx.lineTo(cx + 48, h * 0.42); ctx.lineTo(w * 0.85, hy); ctx.closePath(); ctx.fill();
      const bw = (w * 0.84) / 32;
      for (let i = 0; i < 32; i++) {
        const bh = this.bands[i] * (h * 0.36);
        ctx.fillStyle = i % 2 ? '#f97316' : '#ef4444';
        ctx.fillRect(w * 0.08 + i * bw + 2, hy - bh, bw - 4, bh);
      }
    } else {
      // geo-aurora-magnetometer — 3-Axis Fluxgate X/Y/Z Traces + KP index
      ctx.fillStyle = '#020912'; ctx.fillRect(0, 0, w, h);
      const cols = ['#34d399', '#38bdf8', '#c084fc'], axes = ['Bx NORTH', 'By EAST', 'Bz VERT'];
      for (let a = 0; a < 3; a++) {
        const cy = h * (0.24 + a * 0.26);
        ctx.font = `700 9.5px ${MONO}`; ctx.fillStyle = cols[a]; ctx.textAlign = 'left'; ctx.fillText(axes[a], 28, cy - 18);
        ctx.strokeStyle = cols[a]; ctx.lineWidth = 2.2; ctx.beginPath();
        for (let i = 0; i < 48; i++) {
          const x = 110 + (i / 47) * (w - 140), b = this.bands[(i + a * 6) % 32];
          const y = cy + Math.sin(i * 0.45 + this.time * 3.2 + a) * (10 + b * 46);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
  }
}
