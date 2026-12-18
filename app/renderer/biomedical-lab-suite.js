import { extractLogBands } from './dynamics-tuner.js';

const MONO = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

export class BiomedicalLabSuite {
  constructor() {
    this.time = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;

    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.ecgBuf = new Float32Array(180);
    this.spo2Buf = new Float32Array(180);
    this.ecgHead = 0;
    this.eegBuf = Array.from({ length: 8 }, () => new Float32Array(140));
    this.eegHead = 0;
    this.qrsPhase = 0;

    this.variants = {
      'bio-ecg-telemetry': 0,
      'bio-eeg-brainwaves': 0,
      'bio-dna-electrophoresis': 0,
      'bio-ultrasound-doppler': 0,
      'bio-mass-spectrometer': 0,
      'bio-confocal-microscope': 0,
    };
  }

  onAction(mode, idx) {
    if (mode in this.variants) this.variants[mode] = idx;
  }

  _updateAudio(binsOrData, dt) {
    const stats = extractLogBands(binsOrData, this.bands, this.peaks, dt, {
      minHz: 24, maxHz: 18500, attack: 38, release: 12, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;

    this.qrsPhase = (this.qrsPhase + dt * (stats.active ? (1.1 + this.bass * 1.45) : 0.7)) % 1.0;
    const p = this.qrsPhase;
    let ecg = 0;
    if (p > 0.10 && p < 0.18) ecg = 0.16 * Math.sin(((p - 0.10) / 0.08) * Math.PI);
    else if (p > 0.24 && p < 0.27) ecg = -0.22;
    else if (p >= 0.27 && p < 0.31) ecg = 0.95 * (stats.active ? 0.42 + this.bass * 0.78 : 0.25);
    else if (p >= 0.31 && p < 0.35) ecg = -0.30;
    else if (p > 0.46 && p < 0.60) ecg = 0.28 * Math.sin(((p - 0.46) / 0.14) * Math.PI);

    this.ecgHead = (this.ecgHead + 1) % 180;
    this.ecgBuf[this.ecgHead] = ecg;
    this.spo2Buf[this.ecgHead] = (0.5 + 0.5 * Math.sin(p * Math.PI * 2 - 0.8)) * (0.25 + this.energy * 0.75);

    this.eegHead = (this.eegHead + 1) % 140;
    for (let ch = 0; ch < 8; ch++) {
      const b = this.bands[ch * 4];
      this.eegBuf[ch][this.eegHead] = Math.sin(this.time * (4 + ch * 3.5) + ch) * (0.12 + b * 0.88);
    }
  }

  render(ctx, w, h, mode, binsOrData, dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.time += safeDt;
    this._updateAudio(binsOrData, safeDt);

    ctx.fillStyle = '#03080e';
    ctx.fillRect(0, 0, w, h);
    const pad = 28;

    if (mode === 'bio-ecg-telemetry') {
      ctx.font = `800 13px ${MONO}`; ctx.fillStyle = '#22c55e'; ctx.textAlign = 'left';
      ctx.fillText(`ICU MONITOR  //  HR ${Math.round(62 + this.bass * 78)} BPM   ·   SpO2 99%`, pad, 30);

      // Lead II Green ECG trace
      ctx.strokeStyle = '#22c55e'; ctx.lineWidth = 2.6; ctx.beginPath();
      for (let i = 0; i < 180; i++) {
        const idx = (this.ecgHead + i) % 180, x = pad + (i / 179) * (w - pad * 2), y = h * 0.34 - this.ecgBuf[idx] * (h * 0.22);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Cyan SpO2 plethysmograph trace
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.2; ctx.beginPath();
      for (let i = 0; i < 180; i++) {
        const idx = (this.ecgHead + i) % 180, x = pad + (i / 179) * (w - pad * 2), y = h * 0.64 - this.spo2Buf[idx] * (h * 0.16);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Bottom frequency vitality spectrum
      const bw = (w - pad * 2) / 32;
      for (let i = 0; i < 32; i++) {
        const bh = this.bands[i] * (h * 0.18);
        ctx.fillStyle = 'rgba(34, 197, 94, 0.55)'; ctx.fillRect(pad + i * bw + 2, h - 24 - bh, bw - 4, bh);
      }
    } else if (mode === 'bio-eeg-brainwaves') {
      const names = ['FP1 DELTA', 'FP2 THETA', 'F3 ALPHA', 'F4 BETA', 'C3 GAMMA', 'C4 MU', 'O1 SMR', 'O2 VEP'];
      const rowH = (h - pad * 2) / 8;
      for (let ch = 0; ch < 8; ch++) {
        const cy = pad + (ch + 0.5) * rowH;
        ctx.font = `700 9px ${MONO}`; ctx.fillStyle = '#38bdf8'; ctx.textAlign = 'left';
        ctx.fillText(names[ch], pad, cy - 8);
        ctx.strokeStyle = ch % 2 ? '#a855f7' : '#38bdf8'; ctx.lineWidth = 1.8; ctx.beginPath();
        for (let i = 0; i < 140; i++) {
          const idx = (this.eegHead + i) % 140, x = pad + 90 + (i / 139) * (w - pad * 2 - 90), y = cy + this.eegBuf[ch][idx] * (rowH * 0.42);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else if (mode === 'bio-dna-electrophoresis') {
      const lanes = 16, lw = (w - pad * 2) / lanes;
      for (let l = 0; l < lanes; l++) {
        const lx = pad + l * lw + 6, b = this.bands[l * 2];
        ctx.fillStyle = 'rgba(255,255,255,0.04)'; ctx.fillRect(lx, pad, lw - 12, h - pad * 2);
        for (let band = 0; band < 7; band++) {
          const y = pad + 20 + band * ((h - pad * 2 - 40) / 7) + b * 18;
          ctx.fillStyle = `rgba(34, 211, 238, ${(0.18 + this.bands[(l * 2 + band) % 32] * 0.82).toFixed(3)})`;
          ctx.fillRect(lx + 4, y, lw - 20, 7 + b * 6);
        }
      }
    } else if (mode === 'bio-ultrasound-doppler') {
      const cx = w * 0.5, cy = h * 0.14, R = h * 0.72;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, Math.PI * 0.25, Math.PI * 0.75); ctx.closePath(); ctx.stroke();
      for (let i = 0; i < 24; i++) {
        const r = R * (0.2 + (i / 24) * 0.76), b = this.bands[i];
        ctx.strokeStyle = b > 0.45 ? '#ef4444' : `rgba(56, 189, 248, ${(0.25 + b * 0.75).toFixed(3)})`;
        ctx.lineWidth = 3 + b * 5;
        ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 0.32, Math.PI * 0.68); ctx.stroke();
      }
    } else if (mode === 'bio-mass-spectrometer') {
      const baseY = h * 0.84, bw = (w - pad * 2) / 32;
      for (let i = 0; i < 32; i++) {
        const x = pad + (i + 0.5) * bw, pkH = this.bands[i] * (h * 0.68);
        ctx.strokeStyle = i > 20 ? '#f43f5e' : '#38bdf8'; ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.moveTo(x, baseY); ctx.lineTo(x, baseY - pkH); ctx.stroke();
        ctx.fillStyle = '#fde047'; ctx.beginPath(); ctx.arc(x, baseY - pkH, 3.5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.font = `700 10px ${MONO}`; ctx.fillStyle = '#38bdf8'; ctx.textAlign = 'left';
      ctx.fillText('TOF MASS SPECTROMETER  m/z INTENSITY SPECTRUM', pad, 28);
    } else {
      // bio-confocal-microscope — DAPI Cyan / TRITC Magenta Cellular Matrix
      const cells = 28;
      for (let i = 0; i < cells; i++) {
        const cx2 = w * (0.12 + ((i * 59) % 76) / 100), cy2 = h * (0.16 + ((i * 37) % 68) / 100);
        const b = this.bands[i % 32];
        const rx = 20 + b * 36;
        ctx.fillStyle = i % 2 ? 'rgba(56, 189, 248, 0.25)' : 'rgba(244, 63, 94, 0.25)';
        ctx.beginPath(); ctx.arc(cx2, cy2, rx, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = i % 2 ? '#38bdf8' : '#f43f5e';
        ctx.beginPath(); ctx.arc(cx2, cy2, 4 + b * 8, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
}
