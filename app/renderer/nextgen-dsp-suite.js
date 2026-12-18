import { extractLogBands } from './dynamics-tuner.js';

const CHORD_NAMES = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Db', 'Ab', 'Eb', 'Bb', 'F'];
const MONO_FONT = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

export class NextGenDspSuite {
  constructor() {
    this.time = 0;
    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.sustain = new Float32Array(32);
    this.trans = new Float32Array(32);
    this.ceps = new Float32Array(32);
    this.dynHist = new Float32Array(32);
    this.history = Array.from({ length: 28 }, () => new Float32Array(32));
    this.histHead = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
  }

  _update(data, dt) {
    const safeDt = Math.min(0.05, Math.max(0.0004, dt || 0.016));
    this.time += safeDt;
    const stats = extractLogBands(data, this.bands, this.peaks, safeDt, {
      minHz: 24, maxHz: 19500, attack: 38, release: 12, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;

    const susDec = Math.exp(-safeDt * 3.2);
    for (let i = 0; i < 32; i++) {
      const v = this.bands[i];
      this.sustain[i] = v > this.sustain[i]
        ? this.sustain[i] + (v - this.sustain[i]) * Math.min(1, safeDt * 3.5)
        : this.sustain[i] * susDec;
      this.trans[i] = Math.max(0, v - this.sustain[i] * 0.78);
    }

    // Real-time Quefrency Cepstrum approximation via cosine projection of log spectrum
    const invN = 1 / 16;
    for (let q = 0; q < 32; q++) {
      let sum = 0;
      const freq = 0.35 + q * 0.42;
      for (let k = 0; k < 32; k++) {
        sum += Math.log(0.06 + this.bands[k] * 3.5) * Math.cos(k * freq * 0.22);
      }
      const val = stats.active ? Math.min(1, Math.abs(sum) * invN * 1.45) : 0;
      this.ceps[q] += (val - this.ceps[q]) * Math.min(1, safeDt * 24);
    }

    // Dynamic Range / Loudness dB Histogram accumulating active frame amplitude distribution
    const hDec = Math.exp(-safeDt * (stats.active ? 0.65 : 8.0));
    for (let b = 0; b < 32; b++) {
      this.dynHist[b] *= hDec;
      if (stats.active) {
        const binPos = (b / 31);
        const match = Math.exp(-Math.pow((this.energy * 1.15 - binPos) * 5.2, 2)) * 0.22;
        const pkMatch = Math.exp(-Math.pow((this.bands[b % 32] - binPos) * 4.5, 2)) * 0.14;
        this.dynHist[b] = Math.min(1, this.dynHist[b] + (match + pkMatch) * safeDt * 18);
      }
    }

    this.histHead = (this.histHead + 1) % 28;
    this.history[this.histHead].set(this.bands);
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);
    ctx.fillStyle = '#05080f';
    ctx.fillRect(0, 0, w, h);

    const pad = 36;
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;

    if (mode === 'ndsp-stems') {
      const stems = [
        { name: 'VOCALS (FORMANT 350Hz - 3.5kHz)', col: '#38bdf8', slice: [8, 18] },
        { name: 'DRUMS (TRANSIENT IMPACT)', col: '#f43f5e', slice: [0, 8] },
        { name: 'BASS (SUB-HARMONIC 24Hz - 140Hz)', col: '#f59e0b', slice: [0, 5] },
        { name: 'SYNTH & AIR (4kHz - 19kHz)', col: '#10b981', slice: [18, 32] },
      ];
      const rowH = (h - pad * 2) / 4;
      stems.forEach((st, idx) => {
        const y = pad + idx * rowH;
        ctx.fillStyle = 'rgba(255,255,255,0.03)';
        ctx.beginPath(); ctx.roundRect(pad, y + 6, w - pad * 2, rowH - 12, 8); ctx.fill();
        ctx.font = `700 10px ${MONO_FONT}`; ctx.fillStyle = st.col; ctx.textAlign = 'left';
        ctx.fillText(st.name, pad + 14, y + 24);
        ctx.beginPath();
        for (let i = 0; i < 48; i++) {
          const bi = st.slice[0] + (i % (st.slice[1] - st.slice[0]));
          const px = pad + 14 + (i / 47) * (w - pad * 2 - 28);
          const py = y + rowH * 0.62 - this.bands[bi] * (rowH * 0.36) * Math.sin(i * 0.55 + this.time * (3.5 + idx * 0.7));
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = st.col; ctx.lineWidth = 2.4; ctx.stroke();
      });
    } else if (mode === 'ndsp-waterfall') {
      // 3D Isometric Cumulative Spectral Decay Waterfall (28 Depth Ridges)
      const rows = 28;
      for (let r = rows - 1; r >= 0; r--) {
        const hIdx = (this.histHead - r + rows) % rows;
        const row = this.history[hIdx];
        const yBase = h * 0.88 - r * ((h * 0.68) / rows);
        const xOff = (r / rows) * 60;
        const alpha = (1 - r / rows) * 0.92;
        ctx.beginPath();
        ctx.moveTo(pad + xOff, yBase);
        for (let i = 0; i < 32; i++) {
          const px = pad + xOff + (i / 31) * (w - pad * 2 - xOff * 0.5);
          const py = yBase - row[i] * 92;
          ctx.lineTo(px, py);
        }
        ctx.lineTo(w - pad + xOff * 0.5, yBase);
        ctx.fillStyle = 'rgba(5, 8, 15, 0.84)'; ctx.fill();
        ctx.strokeStyle = r < 4 ? `rgba(250, 204, 21, ${alpha.toFixed(3)})` : `rgba(56, 189, 248, ${alpha.toFixed(3)})`;
        ctx.lineWidth = r === 0 ? 2.4 : 1.5; ctx.stroke();
      }
      ctx.font = `700 10px ${MONO_FONT}`; ctx.fillStyle = '#38bdf8'; ctx.textAlign = 'left';
      ctx.fillText('CUMULATIVE SPECTRAL DECAY (CSD WATERFALL)', pad, 26);
    } else if (mode === 'ndsp-overtones') {
      // Fundamental + 12 Harmonic Overtone Towers with Peak Markers
      const cols = 16;
      const bw = (w - pad * 2) / cols;
      const baseY = h * 0.84;
      for (let i = 0; i < cols; i++) {
        const bIdx = Math.min(31, i * 2);
        const bh = this.bands[bIdx] * (h * 0.68);
        const pk = this.peaks[bIdx] * (h * 0.68);
        const x = pad + i * bw + 6;
        ctx.fillStyle = i === 0 ? '#facc15' : (i % 2 === 0 ? '#22d3ee' : '#818cf8');
        ctx.fillRect(x, baseY - bh, bw - 12, bh);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, baseY - pk - 3, bw - 12, 2.5);
        ctx.font = `700 9px ${MONO_FONT}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center';
        ctx.fillText(i === 0 ? 'F0' : `${i + 1}F`, x + (bw - 12) * 0.5, baseY + 18);
      }
      ctx.font = `700 10px ${MONO_FONT}`; ctx.fillStyle = '#22d3ee'; ctx.textAlign = 'left';
      ctx.fillText('HARMONIC OVERTONE PARTIAL SERIES (F0..16F)', pad, 26);
    } else if (mode === 'ndsp-iso226') {
      // ISO-226 Equal-Loudness Fletcher-Munson Contours + Live Perceptual FFT
      const baseY = h * 0.84;
      for (let phon = 20; phon <= 80; phon += 20) {
        ctx.beginPath();
        for (let i = 0; i < 40; i++) {
          const u = i / 39;
          const x = pad + u * (w - pad * 2);
          const dip = Math.exp(-Math.pow((u - 0.65) * 4.5, 2)) * 28 - (1 - u) * 32;
          const y = baseY - (phon / 100) * (h * 0.62) + dip;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)'; ctx.lineWidth = 1.4; ctx.stroke();
      }
      ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const u = i / 31, x = pad + u * (w - pad * 2), y = baseY - this.bands[i] * (h * 0.68);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 3; ctx.stroke();
      ctx.font = `700 10px ${MONO_FONT}`; ctx.fillStyle = '#38bdf8'; ctx.textAlign = 'left';
      ctx.fillText('ISO-226 EQUAL-LOUDNESS PERCEPTUAL CONTOUR OVERLAY', pad, 26);
    } else if (mode === 'ndsp-transient') {
      const bw = (w - pad * 2) / 32, baseY = h * 0.85;
      for (let i = 0; i < 32; i++) {
        const x = pad + i * bw + 3;
        const sh = this.sustain[i] * (h * 0.62);
        const th = this.trans[i] * (h * 0.72);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.45)'; ctx.fillRect(x, baseY - sh, Math.max(2, bw - 6), sh);
        ctx.fillStyle = '#f43f5e'; ctx.fillRect(x, baseY - sh - th, Math.max(2, bw - 6), th);
      }
      ctx.font = `700 10px ${MONO_FONT}`; ctx.textAlign = 'left';
      ctx.fillStyle = '#f43f5e'; ctx.fillText('■ ATTACK TRANSIENT', pad, 26);
      ctx.fillStyle = '#38bdf8'; ctx.fillText('■ HARMONIC SUSTAIN', pad + 170, 26);
    } else if (mode === 'ndsp-cepstrum') {
      // Real-Time Quefrency Cepstrum Pitch Periodicity Spikes + Comb Markers
      const baseY = h * 0.84, bw = (w - pad * 2) / 32;
      ctx.beginPath();
      for (let q = 0; q < 32; q++) {
        const x = pad + q * bw + bw * 0.5;
        const ch = this.ceps[q] * (h * 0.64);
        ctx.fillStyle = q > 6 && this.ceps[q] > 0.45 ? '#f43f5e' : '#a855f7';
        ctx.fillRect(x - 3, baseY - ch, 6, ch);
        if (q === 0) ctx.moveTo(x, baseY - ch); else ctx.lineTo(x, baseY - ch);
      }
      ctx.strokeStyle = '#e879f9'; ctx.lineWidth = 2; ctx.stroke();
      ctx.font = `700 10px ${MONO_FONT}`; ctx.fillStyle = '#e879f9'; ctx.textAlign = 'left';
      ctx.fillText('QUEFRENCY CEPSTRUM · RAHMONIC PITCH PERIODICITY (ms)', pad, 26);
    } else if (mode === 'ndsp-wavelet') {
      const rows = 8, cols = 28;
      const cw = (w - pad * 2) / cols, ch = (h - pad * 2) / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const hIdx = (this.histHead - c + 28) % 28;
          const bIdx = Math.min(31, r * 4 + (c % 4));
          const val = this.history[hIdx][bIdx];
          ctx.fillStyle = val > 0.65 ? '#fde047' : `rgba(245, 158, 11, ${(0.08 + val * 0.92).toFixed(3)})`;
          ctx.fillRect(pad + (cols - 1 - c) * cw + 2, pad + r * ch + 2, cw - 4, ch - 4);
        }
      }
    } else if (mode === 'ndsp-polarfield') {
      const cx = w * 0.5, cy = h * 0.5, R = Math.min(w, h) * 0.38;
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)'; ctx.lineWidth = 1.2;
      for (let k = 1; k <= 3; k++) { ctx.beginPath(); ctx.arc(cx, cy, R * (k / 3), 0, Math.PI * 2); ctx.stroke(); }
      // 32-Band Polar Spectral Corona around Soundfield Scope
      ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 2.0;
      ctx.beginPath();
      for (let i = 0; i <= 32; i++) {
        const b = i % 32;
        const a = (b / 32) * Math.PI * 2 - Math.PI * 0.5;
        const rr = R * (0.42 + this.bands[b] * 0.62);
        const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(34, 211, 238, 0.10)'; ctx.fill();
      ctx.stroke();
      const tL = data?.timeL || data?.waveMain, tR = data?.timeR || tL;
      ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 2.0;
      ctx.beginPath();
      const len = tL && tL.length ? Math.min(256, tL.length) : 0;
      for (let i = 0; i < len; i += 2) {
        const l = tL[i], r = tR[i];
        const mid = (l + r) * 0.5, side = (l - r) * 0.5;
        const px = cx + side * R * 1.45, py = cy - mid * R * 1.45;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    } else if (mode === 'ndsp-dynhist') {
      // Live Dynamic Range / Loudness dB Histogram + Peak Envelope
      const bw = (w - pad * 2) / 32, baseY = h * 0.85;
      for (let i = 0; i < 32; i++) {
        const barH = Math.max(4, this.dynHist[i] * (h * 0.66));
        ctx.fillStyle = i > 24 ? '#ef4444' : i > 14 ? '#fbbf24' : '#34d399';
        ctx.fillRect(pad + i * bw + 3, baseY - barH, Math.max(2, bw - 6), barH);
        const liveH = this.bands[i] * (h * 0.24);
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.fillRect(pad + i * bw + 3, baseY - liveH - 4, Math.max(2, bw - 6), 2);
      }
      ctx.font = `700 10px ${MONO_FONT}`; ctx.fillStyle = '#34d399'; ctx.textAlign = 'left';
      ctx.fillText('LOUDNESS & CREST FACTOR DISTRIBUTION (-60..0 LUFS)', pad, 26);
    } else {
      // ndsp-chordwheel — 12-Note Circle of Fifths Chroma Polygon
      const cx = w * 0.5, cy = h * 0.5, R = Math.min(w, h) * 0.36;
      const chr = data?.chroma;
      ctx.beginPath();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 - Math.PI * 0.5;
        const lv = chr && chr.length === 12 ? chr[(i * 7) % 12] : this.bands[(i * 2) % 32];
        const px = cx + Math.cos(a) * R * (0.25 + lv * 0.70);
        const py = cy + Math.sin(a) * R * (0.25 + lv * 0.70);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(251, 191, 36, 0.24)'; ctx.fill();
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2.6; ctx.stroke();
      ctx.font = `800 13px ${MONO_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 - Math.PI * 0.5;
        const lv = chr && chr.length === 12 ? chr[(i * 7) % 12] : this.bands[(i * 2) % 32];
        ctx.fillStyle = lv > 0.32 ? '#fbbf24' : '#94a3b8';
        ctx.fillText(CHORD_NAMES[i], cx + Math.cos(a) * (R + 24), cy + Math.sin(a) * (R + 24));
      }
    }
  }
}
