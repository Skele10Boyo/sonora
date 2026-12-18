import { extractLogBands } from './dynamics-tuner.js';

const MONO = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

export class BroadcastTelemetrySuite {
  constructor() {
    this.time = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;

    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.traceA = new Float32Array(128);
    this.traceB = new Float32Array(128);
    this.traceHead = 0;

    this.sweepAngle = 0;
    this.blipAngle = new Float32Array(16);
    this.blipDist = new Float32Array(16);
    this.blipAlpha = new Float32Array(16);
    for (let i = 0; i < 16; i++) {
      this.blipAngle[i] = (i / 16) * Math.PI * 2;
      this.blipDist[i] = 0.22 + ((i * 37) % 68) / 100;
    }

    this.wfCols = 48;
    this.wfRows = 48;
    this.wfData = new Float32Array(this.wfCols * this.wfRows);
    this.wfHead = 0;

    this.ppmL = 0;
    this.ppmR = 0;

    this.variants = {
      'tele-f1-pitwall': 0,
      'tele-bbc-pips': 0,
      'tele-apollo-capcom': 0,
      'tele-atc-radar': 0,
      'tele-weather-doppler': 0,
      'tele-sdr-waterfall': 0,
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

    const lRaw = binsOrData?.rmsL ?? (this.bass * 0.7 + this.energy * 0.6);
    const rRaw = binsOrData?.rmsR ?? (this.mid * 0.7 + this.energy * 0.6);
    const att = 1 - Math.exp(-dt * 28);
    const rel = 1 - Math.exp(-dt * 6.5);
    const lTgt = stats.active ? Math.min(1, Math.pow(lRaw, 0.6) * 1.35) : 0;
    const rTgt = stats.active ? Math.min(1, Math.pow(rRaw, 0.6) * 1.35) : 0;
    this.ppmL += (lTgt - this.ppmL) * (lTgt > this.ppmL ? att : rel);
    this.ppmR += (rTgt - this.ppmR) * (rTgt > this.ppmR ? att : rel);

    this.traceHead = (this.traceHead + 1) % 128;
    const wMain = binsOrData?.timeL || binsOrData?.waveMain;
    this.traceA[this.traceHead] = stats.active ? (wMain ? Math.min(1, Math.abs(wMain[0]) * 2.4 + this.energy * 0.5) : this.bass) : 0;
    this.traceB[this.traceHead] = stats.active ? this.high : 0;

    this.sweepAngle = (this.sweepAngle + dt * (1.2 + this.energy * 1.4)) % (Math.PI * 2);
    const decBlip = Math.exp(-dt * 1.5);
    for (let i = 0; i < 16; i++) {
      this.blipAlpha[i] = Math.max(this.bands[i * 2] * 0.9, this.blipAlpha[i] * decBlip);
    }

    this.wfHead = (this.wfHead + 1) % this.wfRows;
    const rowOff = this.wfHead * this.wfCols;
    for (let c = 0; c < this.wfCols; c++) {
      const b = Math.min(31, Math.floor((c / this.wfCols) * 32));
      this.wfData[rowOff + c] = this.bands[b];
    }
  }

  render(ctx, w, h, mode, binsOrData, dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.time += safeDt;
    this._updateAudio(binsOrData, safeDt);

    ctx.fillStyle = '#04070e';
    ctx.fillRect(0, 0, w, h);
    const pad = 28;

    if (mode === 'tele-f1-pitwall') {
      // F1 Pitwall Multi-Channel Live Telemetry Wall
      ctx.font = `800 12px ${MONO}`; ctx.fillStyle = '#ef4444'; ctx.textAlign = 'left';
      ctx.fillText(`PITWALL TELEMETRY  //  GEAR ${1 + Math.min(7, Math.floor(this.bass * 8))}  ·  ${Math.round(115 + this.energy * 218)} KM/H`, pad, 30);

      // Top scrolling throttle vs brake telemetry curves
      const gx = pad, gy = 48, gw = w - pad * 2, gh = h * 0.36;
      ctx.fillStyle = '#080e1a'; ctx.beginPath(); ctx.roundRect(gx, gy, gw, gh, 8); ctx.fill();
      ctx.strokeStyle = '#22c55e'; ctx.lineWidth = 2.4; ctx.beginPath();
      for (let i = 0; i < 128; i++) {
        const idx = (this.traceHead - i + 128) % 128;
        const px = gx + gw - (i / 127) * gw, py = gy + gh - 14 - this.traceA[idx] * (gh - 28);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 2.0; ctx.beginPath();
      for (let i = 0; i < 128; i++) {
        const idx = (this.traceHead - i + 128) % 128;
        const px = gx + gw - (i / 127) * gw, py = gy + gh - 14 - this.traceB[idx] * (gh - 28);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Lower 24-band aero/drivetrain telemetry histogram
      const by = gy + gh + 20, bhMax = h - by - 26, bw = gw / 24;
      for (let i = 0; i < 24; i++) {
        const bh = this.bands[i] * bhMax;
        ctx.fillStyle = i > 18 ? '#ef4444' : i > 10 ? '#facc15' : '#38bdf8';
        ctx.fillRect(gx + i * bw + 3, h - 24 - bh, Math.max(3, bw - 6), bh);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(gx + i * bw + 3, h - 27 - this.peaks[i] * bhMax, Math.max(3, bw - 6), 2.5);
      }
    } else if (mode === 'tele-bbc-pips') {
      // BBC Broadcasting House Synchronized Clock + Twin PPM Needles + Spectrum
      const cx = w * 0.28, cy = h * 0.48, R = Math.min(w * 0.22, h * 0.36);
      ctx.strokeStyle = 'rgba(226,232,240,0.28)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * Math.PI * 2 - Math.PI * 0.5;
        ctx.fillStyle = i % 5 === 0 ? '#f8fafc' : '#64748b';
        ctx.fillRect(cx + Math.cos(a) * R * 0.9 - 1.5, cy + Math.sin(a) * R * 0.9 - 1.5, 3, 3);
      }
      const secA = this.time * 1.4 - Math.PI * 0.5;
      ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(secA) * R * 0.84, cy + Math.sin(secA) * R * 0.84); ctx.stroke();

      // Right-hand Twin BBC PPM Broadcast Meters & 16-band Monitor
      const mx = w * 0.54, mw = w * 0.40;
      for (let c = 0; c < 2; c++) {
        const val = c === 0 ? this.ppmL : this.ppmR;
        const py = h * 0.16 + c * (h * 0.24);
        ctx.fillStyle = '#090e18'; ctx.fillRect(mx, py, mw, h * 0.16);
        const lit = Math.round(val * 24);
        for (let s = 0; s < 24; s++) {
          ctx.fillStyle = s < lit ? (s > 19 ? '#ef4444' : '#fbbf24') : 'rgba(255,255,255,0.08)';
          ctx.fillRect(mx + 10 + s * ((mw - 20) / 24), py + 14, ((mw - 20) / 24) - 3, h * 0.16 - 28);
        }
      }
      const bw = mw / 16;
      for (let i = 0; i < 16; i++) {
        const bh = this.bands[i * 2] * (h * 0.22);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(mx + i * bw + 2, h * 0.88 - bh, bw - 4, bh);
      }
    } else if (mode === 'tele-apollo-capcom') {
      // NASA MOCR Green Phosphor Trajectory + CAPCOM Flight Metrics
      ctx.fillStyle = '#020c06'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.14)'; ctx.lineWidth = 1;
      for (let gx = 40; gx < w; gx += 48) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke(); }
      for (let gy = 40; gy < h; gy += 48) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke(); }

      ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 2.6; ctx.beginPath();
      for (let i = 0; i <= 48; i++) {
        const u = i / 48, x = pad + u * (w - pad * 2);
        const y = h * 0.46 - Math.sin(u * Math.PI) * (h * 0.26) - this.bands[Math.floor(u * 31)] * 64;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();

      const bw = (w - pad * 2) / 32;
      for (let i = 0; i < 32; i++) {
        const bh = this.bands[i] * (h * 0.26);
        ctx.fillStyle = 'rgba(74, 222, 128, 0.72)';
        ctx.fillRect(pad + i * bw + 2, h * 0.88 - bh, bw - 4, bh);
      }
      ctx.font = `700 11px ${MONO}`; ctx.fillStyle = '#86efac'; ctx.textAlign = 'left';
      ctx.fillText(`APOLLO EECOM // S-BAND TELEMETRY  ${Math.round(this.energy * 100)}% SIGNAL`, pad, 28);
    } else if (mode === 'tele-atc-radar') {
      // ATC Terminal Green Phosphor PPI Radar + Targets + Glide Slope
      const cx = w * 0.5, cy = h * 0.5, R = Math.min(w, h) * 0.40;
      for (let ring = 1; ring <= 4; ring++) {
        ctx.strokeStyle = 'rgba(34, 197, 94, 0.28)'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(cx, cy, R * (ring / 4), 0, Math.PI * 2); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.85)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(this.sweepAngle) * R, cy + Math.sin(this.sweepAngle) * R); ctx.stroke();
      for (let i = 0; i < 16; i++) {
        const a = this.blipAngle[i], r = this.blipDist[i] * R * (0.85 + this.bands[i * 2] * 0.35);
        ctx.fillStyle = `rgba(134, 239, 172, ${(0.25 + this.blipAlpha[i] * 0.75).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 4 + this.bands[i * 2] * 7, 0, Math.PI * 2); ctx.fill();
      }
    } else if (mode === 'tele-weather-doppler') {
      // NEXRAD Radial Doppler Reflectivity Cells + Wind Shear Vector
      const cx = w * 0.5, cy = h * 0.5, R = Math.min(w, h) * 0.40;
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)'; ctx.lineWidth = 1.2;
      for (let r = 1; r <= 4; r++) { ctx.beginPath(); ctx.arc(cx, cy, R * (r / 4), 0, Math.PI * 2); ctx.stroke(); }
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * Math.PI * 2 + this.time * 0.3;
        const len = R * (0.25 + this.bands[i] * 0.75);
        ctx.strokeStyle = this.bands[i] > 0.6 ? '#ef4444' : this.bands[i] > 0.32 ? '#facc15' : '#22c55e';
        ctx.lineWidth = 7; ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * R * 0.14, cy + Math.sin(a) * R * 0.14);
        ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len); ctx.stroke();
      }
    } else {
      // tele-sdr-waterfall — Top Panadapter FFT + Bottom Scrolling Thermal RF Waterfall
      const splitY = h * 0.42;
      const bw = (w - pad * 2) / 32;
      ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const x = pad + (i + 0.5) * bw, y = splitY - this.bands[i] * (splitY - 40);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.6; ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const x = pad + (i + 0.5) * bw, y = splitY - this.peaks[i] * (splitY - 40);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#fde047'; ctx.lineWidth = 1.6; ctx.stroke();

      const wfH = h - splitY - 24, rowH = wfH / this.wfRows, colW = (w - pad * 2) / this.wfCols;
      for (let r = 0; r < this.wfRows; r++) {
        const rIdx = (this.wfHead - r + this.wfRows) % this.wfRows;
        const off = rIdx * this.wfCols, y = splitY + 8 + r * rowH;
        for (let c = 0; c < this.wfCols; c++) {
          const val = this.wfData[off + c];
          ctx.fillStyle = val > 0.7 ? '#f43f5e' : val > 0.4 ? '#f59e0b' : val > 0.15 ? '#38bdf8' : '#081224';
          ctx.fillRect(pad + c * colW, y, Math.max(2, colW - 1), Math.max(2, rowH - 1));
        }
      }
    }
  }
}
