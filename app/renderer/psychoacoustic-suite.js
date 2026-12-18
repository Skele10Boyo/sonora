import { extractLogBands } from './dynamics-tuner.js';

const MONO = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

export class PsychoacousticSuite {
  constructor() {
    this.time = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.centroid = 0.35;

    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);

    this.grainCount = 1200;
    this.gx = new Float32Array(this.grainCount);
    this.gy = new Float32Array(this.grainCount);
    for (let i = 0; i < this.grainCount; i++) {
      this.gx[i] = ((i * 73 % 997) / 997) * 2 - 1;
      this.gy[i] = ((i * 199 % 991) / 991) * 2 - 1;
    }
    this.chladniN = 3;
    this.chladniM = 5;

    this.gonioL = new Float32Array(256);
    this.gonioR = new Float32Array(256);
    this.gonioHead = 0;
    this.correlation = 0.85;

    this.shockR = new Float32Array(16);
    this.shockA = new Float32Array(16);
    for (let i = 0; i < 16; i++) this.shockR[i] = i / 16;

    this.variants = {
      'phys-chladni-plate': 0,
      'phys-ferrofluid-magnet': 0,
      'phys-cymatics-water': 0,
      'phys-schlieren-optics': 0,
      'phys-vectorscope-goniometer': 0,
      'phys-bark-cochlea': 0,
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

    let wSum = 0, bTotal = 0;
    for (let i = 0; i < 32; i++) { wSum += this.bands[i] * (i / 31); bTotal += this.bands[i]; }
    if (bTotal > 0.01) this.centroid += ((wSum / bTotal) - this.centroid) * Math.min(1, dt * 8);

    this.chladniN = 2 + Math.floor(this.centroid * 6 + this.bass * 3);
    this.chladniM = 3 + Math.floor((1 - this.centroid) * 5 + this.high * 4);
    if (this.chladniN === this.chladniM) this.chladniM++;

    // Real timeL / timeR M/S goniometer feed (or stereo synthesis fallback)
    const tL = binsOrData?.timeL || binsOrData?.waveMain;
    const tR = binsOrData?.timeR;
    if (stats.active && tL && tL.length >= 64) {
      let lr = 0, ll = 0, rr = 0;
      for (let i = 0; i < 64; i++) {
        const idx = Math.floor((i / 64) * tL.length);
        const l = tL[idx] * 2.2, r = tR && tR.length ? tR[idx] * 2.2 : l * 0.85;
        this.gonioHead = (this.gonioHead + 1) % 256;
        this.gonioL[this.gonioHead] = l;
        this.gonioR[this.gonioHead] = r;
        lr += l * r; ll += l * l; rr += r * r;
      }
      this.correlation = (ll + rr) > 1e-6 ? lr / Math.sqrt(ll * rr + 1e-6) : 1.0;
    } else {
      for (let s = 0; s < 8; s++) {
        this.gonioHead = (this.gonioHead + 1) % 256;
        const l = Math.sin(this.time * 12 + s * 0.4) * (stats.active ? 0.25 + this.bass * 0.7 : 0);
        const r = Math.sin(this.time * 12 + s * 0.4 + 0.35 + this.high) * (stats.active ? 0.25 + this.mid * 0.7 : 0);
        this.gonioL[this.gonioHead] = l;
        this.gonioR[this.gonioHead] = r;
      }
    }

    for (let i = 0; i < 16; i++) {
      this.shockR[i] = (this.shockR[i] + dt * (0.25 + this.energy * 0.65)) % 1;
      this.shockA[i] = this.shockR[i] < 0.1 ? Math.max(0.2, this.bass) : this.shockA[i] * Math.exp(-dt * 2.5);
    }
  }

  render(ctx, w, h, mode, binsOrData, dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.time += safeDt;
    this._updateAudio(binsOrData, safeDt);

    ctx.fillStyle = '#03050a';
    ctx.fillRect(0, 0, w, h);
    const cx = w * 0.5, cy = h * 0.5, R = Math.min(w, h) * 0.39;

    if (mode === 'phys-chladni-plate') {
      const n = this.chladniN, m = this.chladniM, PI = Math.PI;
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.32)'; ctx.lineWidth = 2;
      ctx.strokeRect(cx - R, cy - R, R * 2, R * 2);
      ctx.fillStyle = '#fde68a';
      for (let i = 0; i < this.grainCount; i++) {
        let x = this.gx[i], y = this.gy[i];
        const f = Math.cos(n * PI * x) * Math.cos(m * PI * y) - Math.cos(m * PI * x) * Math.cos(n * PI * y);
        const vib = (0.015 + this.energy * 0.08) * Math.abs(f);
        x += (Math.sin(i * 1.7 + this.time * 24) * vib) - f * 0.04;
        y += (Math.cos(i * 2.3 + this.time * 22) * vib) - f * 0.04;
        if (x > 1 || x < -1) x *= -0.85;
        if (y > 1 || y < -1) y *= -0.85;
        this.gx[i] = x; this.gy[i] = y;
        ctx.fillRect(cx + x * R * 0.96, cy + y * R * 0.96, 2, 2);
      }
    } else if (mode === 'phys-ferrofluid-magnet') {
      for (let ring = 0; ring < 5; ring++) {
        ctx.beginPath();
        const baseR = R * (0.3 + ring * 0.15);
        for (let i = 0; i <= 64; i++) {
          const a = (i / 64) * Math.PI * 2, b = this.bands[i % 32];
          const spk = Math.pow(Math.max(0, Math.sin(a * 12 + this.time * 2.2)), 3) * (16 + b * 62);
          const px = cx + Math.cos(a) * (baseR + spk), py = cy + Math.sin(a) * (baseR + spk);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.strokeStyle = ring === 0 ? '#f8fafc' : '#64748b'; ctx.lineWidth = 2.4; ctx.stroke();
      }
    } else if (mode === 'phys-cymatics-water') {
      for (let r = 0; r < 12; r++) {
        const b = this.bands[(r * 2) % 32], rad = R * ((r + 1) / 12) + Math.sin(this.time * 4 + r) * b * 14;
        ctx.strokeStyle = `rgba(56, 189, 248, ${(0.22 + b * 0.72).toFixed(3)})`;
        ctx.lineWidth = 1.6 + b * 3;
        ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();
      }
    } else if (mode === 'phys-schlieren-optics') {
      for (let i = 0; i < 16; i++) {
        const rad = this.shockR[i] * R * 1.15;
        ctx.strokeStyle = `rgba(226, 232, 240, ${(0.12 + this.shockA[i] * 0.75).toFixed(3)})`;
        ctx.lineWidth = 2 + this.bands[i * 2] * 3;
        ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();
      }
    } else if (mode === 'phys-vectorscope-goniometer') {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke();
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.0; ctx.beginPath();
      for (let i = 0; i < 256; i++) {
        const idx = (this.gonioHead + i) % 256;
        const l = this.gonioL[idx], r = this.gonioR[idx];
        const px = cx + (l - r) * R * 0.55, py = cy - (l + r) * R * 0.55;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.font = `700 10px ${MONO}`; ctx.fillStyle = '#38bdf8'; ctx.textAlign = 'center';
      ctx.fillText(`PHASE CORRELATION: ${this.correlation.toFixed(2)}`, cx, h - 22);
    } else {
      // phys-bark-cochlea — Basilar Membrane Spiral with 32 Bark Critical-Band Receptors
      for (let i = 0; i < 96; i++) {
        const u = i / 95, a = u * Math.PI * 5.2 + this.time * 0.25, b = this.bands[Math.min(31, Math.floor(u * 32))];
        const rad = R * (0.14 + u * 0.85) + b * 18;
        ctx.fillStyle = i % 2 ? '#fbbf24' : '#38bdf8';
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, 2.5 + b * 8, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
}
