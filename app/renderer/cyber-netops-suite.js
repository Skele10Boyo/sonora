import { extractLogBands } from './dynamics-tuner.js';

const MONO = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

export class CyberNetopsSuite {
  constructor() {
    this.time = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;

    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.flowBuf = new Float32Array(128);
    this.flowHead = 0;

    this.variants = {
      'net-packet-matrix': 0,
      'net-bgp-topology': 0,
      'net-ids-threatmap': 0,
      'net-hex-disasm': 0,
      'net-tls-handshake': 0,
      'net-ddos-mitigation': 0,
    };
  }

  onAction(mode, idx) {
    if (mode in this.variants) this.variants[mode] = idx;
  }

  _updateAudio(binsOrData, dt) {
    const stats = extractLogBands(binsOrData, this.bands, this.peaks, dt, {
      minHz: 24, maxHz: 19000, attack: 40, release: 12, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;

    this.flowHead = (this.flowHead + 1) % 128;
    this.flowBuf[this.flowHead] = this.energy;
  }

  render(ctx, w, h, mode, binsOrData, dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.time += safeDt;
    this._updateAudio(binsOrData, safeDt);

    ctx.fillStyle = '#05080f';
    ctx.fillRect(0, 0, w, h);

    if (mode === 'net-packet-matrix') {
      const cols = 16, rows = 10, padX = w * 0.08, padY = h * 0.14;
      const cw = (w * 0.84) / cols, ch = (h * 0.66) / rows;
      for (let i = 0; i < cols; i++) {
        const litRows = Math.round(this.bands[i * 2] * rows);
        const pkRow = Math.min(rows - 1, Math.round(this.peaks[i * 2] * rows));
        for (let r = 0; r < rows; r++) {
          const on = r < litRows || (r === pkRow && this.peaks[i * 2] > 0.02);
          ctx.fillStyle = !on ? 'rgba(34,211,238,0.06)' : (r === pkRow ? '#ffffff' : i % 3 === 0 ? '#22d3ee' : i % 3 === 1 ? '#38bdf8' : '#a855f7');
          ctx.fillRect(padX + i * cw + 3, padY + (rows - 1 - r) * ch + 2, cw - 6, ch - 4);
        }
      }
      ctx.font = `700 10px ${MONO}`; ctx.fillStyle = '#22d3ee'; ctx.textAlign = 'left';
      ctx.fillText(`PACKET MATRIX  //  THROUGHPUT ${(this.energy * 100).toFixed(1)} Gbps`, padX, 28);
    } else if (mode === 'net-bgp-topology') {
      const cx = w * 0.5, cy = h * 0.5, R = Math.min(w, h) * 0.36;
      const nodes = 12;
      for (let i = 0; i < nodes; i++) {
        const a1 = (i / nodes) * Math.PI * 2, x1 = cx + Math.cos(a1) * R, y1 = cy + Math.sin(a1) * R;
        const a2 = (((i + 5) % nodes) / nodes) * Math.PI * 2, x2 = cx + Math.cos(a2) * R, y2 = cy + Math.sin(a2) * R;
        const b = this.bands[i * 2];
        ctx.strokeStyle = `rgba(56, 189, 248, ${(0.18 + b * 0.78).toFixed(3)})`;
        ctx.lineWidth = 1.5 + b * 3;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        const pktT = (this.time * (0.7 + b * 1.4) + i * 0.2) % 1;
        ctx.fillStyle = '#facc15';
        ctx.beginPath(); ctx.arc(x1 + (x2 - x1) * pktT, y1 + (y2 - y1) * pktT, 3 + b * 4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath(); ctx.arc(x1, y1, 6 + b * 10, 0, Math.PI * 2); ctx.fill();
      }
    } else if (mode === 'net-ids-threatmap') {
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.14)'; ctx.lineWidth = 1;
      for (let gx = 40; gx < w; gx += 64) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke(); }
      for (let i = 0; i < 16; i++) {
        const sx = w * (0.1 + (i / 15) * 0.35), sy = h * (0.2 + ((i * 23) % 60) / 100);
        const ex = w * (0.55 + ((i * 31) % 35) / 100), ey = h * (0.2 + ((i * 47) % 60) / 100);
        const b = this.bands[i * 2];
        ctx.strokeStyle = `rgba(244, 63, 94, ${(0.22 + b * 0.78).toFixed(3)})`;
        ctx.lineWidth = 1.4 + b * 3;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(w * 0.5, Math.min(sy, ey) - 65 * b, ex, ey); ctx.stroke();
        ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(ex, ey, 3 + b * 7, 0, Math.PI * 2); ctx.fill();
      }
    } else if (mode === 'net-hex-disasm') {
      const cols = 32, pad = 32, bw = (w - pad * 2) / cols;
      for (let i = 0; i < cols; i++) {
        const b = this.bands[i], segs = Math.round(b * 12);
        for (let r = 0; r < 12; r++) {
          ctx.fillStyle = r < segs ? (r > 9 ? '#fde047' : '#22c55e') : 'rgba(34,197,94,0.08)';
          ctx.fillRect(pad + i * bw + 2, h * 0.86 - (r + 1) * ((h * 0.62) / 12), bw - 4, ((h * 0.62) / 12) - 3);
        }
      }
      ctx.font = `700 10px ${MONO}`; ctx.fillStyle = '#4ade80'; ctx.textAlign = 'left';
      ctx.fillText(`0x${Math.floor(this.time * 16).toString(16).toUpperCase().padStart(6, '0')}  MOV RAX, [RDI+${Math.round(this.bass * 255)}]  // OPCODE ENTROPY ${(this.energy * 100).toFixed(0)}%`, pad, 34);
    } else if (mode === 'net-tls-handshake') {
      // FIXED: Live Active TLS 1.3 Cipher Exchange Constellation + Key Stream Arrows + 32-Band Encrypted Throughput FFT
      const lx = w * 0.16, rx = w * 0.84, cy = h * 0.34;
      const orbR = 36 + this.bass * 22;
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(lx, cy, orbR, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#10b981';
      ctx.beginPath(); ctx.arc(rx, cy, orbR + this.high * 12, 0, Math.PI * 2); ctx.stroke();
      ctx.font = `800 11px ${MONO}`; ctx.textAlign = 'center';
      ctx.fillStyle = '#38bdf8'; ctx.fillText('CLIENT TLS 1.3', lx, cy + 4);
      ctx.fillStyle = '#10b981'; ctx.fillText('SERVER ECDHE', rx, cy + 4);

      for (let m = 0; m < 6; m++) {
        const y = h * 0.16 + m * 36;
        const b = this.bands[m * 5];
        const dir = m % 2 === 0 ? 1 : -1;
        const t = ((this.time * (0.9 + this.energy * 1.8) + m * 0.25) % 1);
        const px = dir > 0 ? lx + (rx - lx) * t : rx - (rx - lx) * t;
        ctx.strokeStyle = `rgba(56, 189, 248, ${(0.25 + b * 0.72).toFixed(3)})`;
        ctx.lineWidth = 2 + b * 3; ctx.beginPath(); ctx.moveTo(lx + 48, y); ctx.lineTo(rx - 48, y); ctx.stroke();
        ctx.fillStyle = dir > 0 ? '#fde047' : '#22c55e';
        ctx.beginPath(); ctx.arc(px, y, 4 + b * 6, 0, Math.PI * 2); ctx.fill();
      }
      const pad = 40, bw = (w - pad * 2) / 32;
      for (let i = 0; i < 32; i++) {
        const bh = this.bands[i] * (h * 0.30);
        ctx.fillStyle = i % 2 ? '#10b981' : '#38bdf8';
        ctx.fillRect(pad + i * bw + 2, h * 0.90 - bh, bw - 4, bh);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(pad + i * bw + 2, h * 0.90 - this.peaks[i] * (h * 0.30) - 3, bw - 4, 2);
      }
    } else {
      // net-ddos-mitigation — Scrubbing Firewall Barrier Deflecting Red Flood Rays
      const barX = w * 0.48;
      ctx.strokeStyle = '#10b981'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(barX, 40); ctx.lineTo(barX, h - 40); ctx.stroke();
      for (let i = 0; i < 24; i++) {
        const y = 48 + (i / 23) * (h - 96), b = this.bands[i];
        ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 2 + b * 4;
        ctx.beginPath(); ctx.moveTo(28, y); ctx.lineTo(barX - 6, y + Math.sin(this.time * 4 + i) * 14 * b); ctx.stroke();
        ctx.strokeStyle = '#22c55e'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(barX + 8, y); ctx.lineTo(barX + 8 + (w * 0.42) * b, y); ctx.stroke();
      }
    }
  }
}
