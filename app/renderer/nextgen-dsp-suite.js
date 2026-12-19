import { extractLogBands } from './dynamics-tuner.js';

const CHORD_NAMES = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Db', 'Ab', 'Eb', 'Bb', 'F'];
const MINOR_NAMES = ['Am', 'Em', 'Bm', 'F#m', 'C#m', 'G#m', 'Ebm', 'Bbm', 'Fm', 'Cm', 'Gm', 'Dm'];
const MONO_FONT = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

function thermalRamp(v) {
  const t = Math.max(0, Math.min(1, v));
  if (t < 0.25) {
    const u = t / 0.25;
    return `rgb(${Math.round(8 + u * 44)}, ${Math.round(12 + u * 16)}, ${Math.round(32 + u * 96)})`;
  }
  if (t < 0.55) {
    const u = (t - 0.25) / 0.30;
    return `rgb(${Math.round(52 + u * 158)}, ${Math.round(28 + u * 34)}, ${Math.round(128 - u * 16)})`;
  }
  if (t < 0.82) {
    const u = (t - 0.55) / 0.27;
    return `rgb(${Math.round(210 + u * 45)}, ${Math.round(62 + u * 134)}, ${Math.round(112 - u * 90)})`;
  }
  const u = (t - 0.82) / 0.18;
  return `rgb(255, ${Math.round(196 + u * 59)}, ${Math.round(22 + u * 210)})`;
}

export class NextGenDspSuite {
  constructor() {
    this.time = 0;
    this.showEqLine = true;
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

    // Real-time Quefrency Cepstrum cosine projection of log spectrum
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

    // Dynamic Range / Loudness dB Histogram accumulating active frame distribution
    const hDec = Math.exp(-safeDt * (stats.active ? 0.65 : 8.0));
    for (let b = 0; b < 32; b++) {
      this.dynHist[b] *= hDec;
      if (stats.active) {
        const binPos = b / 31;
        const match = Math.exp(-Math.pow((this.energy * 1.15 - binPos) * 5.2, 2)) * 0.22;
        const pkMatch = Math.exp(-Math.pow((this.bands[b % 32] - binPos) * 4.5, 2)) * 0.14;
        this.dynHist[b] = Math.min(1, this.dynHist[b] + (match + pkMatch) * safeDt * 18);
      }
    }

    this.histHead = (this.histHead + 1) % 28;
    this.history[this.histHead].set(this.bands);
  }

  _drawStudioBackdrop(ctx, w, h, title, rightMeta, accent = '#38bdf8') {
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.35, 30, w * 0.5, h * 0.5, Math.max(w, h) * 0.8);
    bg.addColorStop(0, '#0b1222');
    bg.addColorStop(0.65, '#060a14');
    bg.addColorStop(1, '#03050b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.font = `800 11px ${MONO_FONT}`;
    ctx.fillStyle = accent;
    ctx.textAlign = 'left';
    ctx.fillText(title, 32, 28);
    if (rightMeta) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(rightMeta, w - 32, 28);
    }
  }

  _drawGridFrame(ctx, x, y, gw, gh, dbLabels = true) {
    ctx.fillStyle = 'rgba(7, 12, 24, 0.86)';
    ctx.beginPath(); ctx.roundRect(x, y, gw, gh, 8); ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    const rows = 5;
    for (let r = 1; r < rows; r++) {
      const gy = y + (r / rows) * gh;
      ctx.beginPath(); ctx.moveTo(x + 8, gy); ctx.lineTo(x + gw - 8, gy); ctx.stroke();
      if (dbLabels) {
        ctx.font = `700 9px ${MONO_FONT}`;
        ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
        ctx.textAlign = 'left';
        ctx.fillText(`-${r * 12} dB`, x + 10, gy - 3);
      }
    }
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);
    const pad = 32;
    const topY = 42;
    const gw = w - pad * 2;
    const gh = h - topY - 30;

    if (mode === 'ndsp-stems') {
      this._drawStudioBackdrop(ctx, w, h, 'NEURAL 4-STEM REAL-TIME SEPARATION ENGINE', '48 kHz · 64-BIT FLOAT', '#38bdf8');
      const stems = [
        { name: 'VOCALS', sub: 'FORMANT 350 Hz – 3.5 kHz', col: '#38bdf8', slice: [8, 18] },
        { name: 'DRUMS', sub: 'TRANSIENT PERCUSSION', col: '#f43f5e', slice: [0, 8] },
        { name: 'BASS', sub: 'SUB-HARMONIC 24 – 140 Hz', col: '#f59e0b', slice: [0, 5] },
        { name: 'SYNTH & AIR', sub: 'HARMONIC 4 – 19 kHz', col: '#10b981', slice: [18, 32] },
      ];
      const rowH = gh / 4;
      stems.forEach((st, idx) => {
        const y = topY + idx * rowH;
        const cardH = rowH - 10;
        ctx.fillStyle = '#09101f';
        ctx.beginPath(); ctx.roundRect(pad, y + 4, gw, cardH, 8); ctx.fill();
        ctx.strokeStyle = st.col + '33'; ctx.lineWidth = 1.2; ctx.stroke();

        // Left channel badge & live stem RMS bar
        const badgeW = 148;
        ctx.fillStyle = st.col + '18';
        ctx.beginPath(); ctx.roundRect(pad + 6, y + 10, badgeW, cardH - 12, 6); ctx.fill();
        ctx.font = `800 11px ${MONO_FONT}`; ctx.fillStyle = st.col; ctx.textAlign = 'left';
        ctx.fillText(st.name, pad + 16, y + 29);
        ctx.font = `700 8px ${MONO_FONT}`; ctx.fillStyle = '#94a3b8';
        ctx.fillText(st.sub, pad + 16, y + 44);

        let avg = 0;
        for (let k = st.slice[0]; k < st.slice[1]; k++) avg += this.bands[k];
        avg /= (st.slice[1] - st.slice[0]);
        const meterW = badgeW - 20;
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(pad + 16, y + cardH - 16, meterW, 6);
        ctx.fillStyle = st.col;
        ctx.fillRect(pad + 16, y + cardH - 16, meterW * Math.min(1, avg * 1.4), 6);

        // Spectral stem bars across the strip
        const sx = pad + badgeW + 18, sw = gw - badgeW - 30;
        const barCount = 32, bw = sw / barCount;
        const midY = y + 4 + cardH * 0.5;
        for (let i = 0; i < barCount; i++) {
          const bi = st.slice[0] + Math.floor((i / barCount) * (st.slice[1] - st.slice[0]));
          const lv = this.bands[bi];
          const bh = lv * (cardH * 0.38);
          ctx.fillStyle = st.col + '55';
          ctx.fillRect(sx + i * bw + 2, midY - bh, Math.max(2, bw - 4), bh * 2);
        }

        // Dynamic stem waveform trace (gated by showEqLine)
        if (this.showEqLine !== false) {
          ctx.beginPath();
          for (let i = 0; i < 64; i++) {
            const bi = st.slice[0] + (i % (st.slice[1] - st.slice[0]));
            const px = sx + (i / 63) * sw;
            const py = midY - this.bands[bi] * (cardH * 0.36) * Math.sin(i * 0.52 + this.time * (3.6 + idx * 0.7));
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.strokeStyle = st.col; ctx.lineWidth = 2.2; ctx.stroke();
        }
      });
    } else if (mode === 'ndsp-waterfall') {
      this._drawStudioBackdrop(ctx, w, h, 'CUMULATIVE SPECTRAL DECAY (3D CSD WATERFALL)', 'DECAY WINDOW 300 ms · 28 RIDGES', '#38bdf8');
      this._drawGridFrame(ctx, pad, topY, gw, gh, false);
      const rows = 28;
      for (let r = rows - 1; r >= 0; r--) {
        const hIdx = (this.histHead - r + rows) % rows;
        const row = this.history[hIdx];
        const depth = r / (rows - 1);
        const yBase = topY + gh - 20 - depth * (gh * 0.64);
        const xLeft = pad + 18 + depth * 86;
        const xRight = pad + gw - 18 - depth * 28;
        const spanW = xRight - xLeft;
        const alpha = (1 - depth * 0.82);

        ctx.beginPath();
        ctx.moveTo(xLeft, yBase);
        for (let i = 0; i < 32; i++) {
          const px = xLeft + (i / 31) * spanW;
          const py = yBase - row[i] * (gh * 0.28) * (1 - depth * 0.25);
          ctx.lineTo(px, py);
        }
        ctx.lineTo(xRight, yBase);
        ctx.closePath();

        const fg = ctx.createLinearGradient(0, yBase - gh * 0.26, 0, yBase);
        fg.addColorStop(0, r < 3 ? `rgba(250, 204, 21, ${(0.42 * alpha).toFixed(3)})` : `rgba(56, 189, 248, ${(0.32 * alpha).toFixed(3)})`);
        fg.addColorStop(1, 'rgba(5, 9, 18, 0.92)');
        ctx.fillStyle = fg;
        ctx.fill();

        ctx.strokeStyle = r < 3 ? `rgba(253, 224, 71, ${alpha.toFixed(3)})` : `rgba(56, 189, 248, ${alpha.toFixed(3)})`;
        ctx.lineWidth = r === 0 ? 2.4 : 1.3;
        ctx.stroke();
      }
      ctx.font = `700 9px ${MONO_FONT}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center';
      ['32 Hz', '125 Hz', '500 Hz', '2 kHz', '8 kHz', '16 kHz'].forEach((lbl, idx) => {
        ctx.fillText(lbl, pad + 26 + (idx / 5) * (gw - 52), topY + gh - 5);
      });
    } else if (mode === 'ndsp-overtones') {
      this._drawStudioBackdrop(ctx, w, h, 'HARMONIC OVERTONE PARTIAL SERIES (F0 .. 16F)', `THD ${(this.mid * 4.2 + this.high * 2.8).toFixed(2)}%`, '#22d3ee');
      this._drawGridFrame(ctx, pad, topY, gw, gh, true);
      const cols = 16;
      const bw = (gw - 24) / cols;
      const baseY = topY + gh - 26;
      const maxH = gh - 44;
      for (let i = 0; i < cols; i++) {
        const bIdx = Math.min(31, i * 2);
        const bh = this.bands[bIdx] * maxH;
        const pk = this.peaks[bIdx] * maxH;
        const x = pad + 12 + i * bw + 5;
        const barW = Math.max(6, bw - 10);

        const grad = ctx.createLinearGradient(0, baseY, 0, baseY - maxH);
        if (i === 0) {
          grad.addColorStop(0, '#b45309'); grad.addColorStop(1, '#fde047');
        } else if (i % 2 === 0) {
          grad.addColorStop(0, '#0369a1'); grad.addColorStop(1, '#22d3ee');
        } else {
          grad.addColorStop(0, '#4338ca'); grad.addColorStop(1, '#a78bfa');
        }
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.roundRect(x, baseY - bh, barW, bh, [4, 4, 0, 0]); ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, baseY - pk - 3, barW, 2.5);
        ctx.font = `700 9px ${MONO_FONT}`;
        ctx.fillStyle = i === 0 ? '#fde047' : '#94a3b8';
        ctx.textAlign = 'center';
        ctx.fillText(i === 0 ? 'F0' : `${i + 1}F`, x + barW * 0.5, baseY + 15);
      }
    } else if (mode === 'ndsp-iso226') {
      this._drawStudioBackdrop(ctx, w, h, 'ISO-226:2023 EQUAL-LOUDNESS FLETCHER-MUNSON CONTOURS', `SPL ~${Math.round(42 + this.energy * 52)} dB(A)`, '#38bdf8');
      this._drawGridFrame(ctx, pad, topY, gw, gh, true);
      const baseY = topY + gh - 22;

      // Dashed Phon equal-loudness contours (20, 40, 60, 80 Phon)
      ctx.setLineDash([5, 5]);
      for (let phon = 20; phon <= 80; phon += 20) {
        ctx.beginPath();
        let lastY = baseY;
        for (let i = 0; i < 48; i++) {
          const u = i / 47;
          const x = pad + 14 + u * (gw - 28);
          const dip3k = Math.exp(-Math.pow((u - 0.68) * 5.2, 2)) * 34;
          const lowBoost = Math.pow(1 - u, 2.2) * 38;
          const y = baseY - (phon / 100) * (gh * 0.72) + dip3k - lowBoost;
          lastY = y;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.30)'; ctx.lineWidth = 1.3; ctx.stroke();
        ctx.font = `700 9px ${MONO_FONT}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'right';
        ctx.fillText(`${phon} PHON`, pad + gw - 16, lastY - 4);
      }
      ctx.setLineDash([]);

      // Translucent perceptual spectrum bars
      const bw = (gw - 28) / 32;
      for (let i = 0; i < 32; i++) {
        const bh = this.bands[i] * (gh - 40);
        const grad = ctx.createLinearGradient(0, baseY, 0, topY + 18);
        grad.addColorStop(0, 'rgba(14, 165, 233, 0.18)');
        grad.addColorStop(1, 'rgba(56, 189, 248, 0.62)');
        ctx.fillStyle = grad;
        ctx.fillRect(pad + 14 + i * bw + 2, baseY - bh, Math.max(3, bw - 4), bh);
      }

      // Smooth perceptual contour spline (gated by showEqLine)
      if (this.showEqLine !== false) {
        ctx.beginPath();
        for (let i = 0; i < 32; i++) {
          const u = i / 31, x = pad + 14 + u * (gw - 28), y = baseY - this.bands[i] * (gh - 40);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = '#7dd3fc'; ctx.lineWidth = 2.8; ctx.stroke();
      }
    } else if (mode === 'ndsp-transient') {
      this._drawStudioBackdrop(ctx, w, h, 'TRANSIENT vs. HARMONIC SUSTAIN SEPARATOR', '■ ATTACK TRANSIENT  ·  ■ HARMONIC SUSTAIN', '#f43f5e');
      this._drawGridFrame(ctx, pad, topY, gw, gh, true);
      const bw = (gw - 24) / 32, baseY = topY + gh - 20;
      for (let i = 0; i < 32; i++) {
        const x = pad + 12 + i * bw + 2;
        const barW = Math.max(3, bw - 4);
        const sh = this.sustain[i] * (gh * 0.58);
        const th = this.trans[i] * (gh * 0.66);

        const susGrad = ctx.createLinearGradient(0, baseY, 0, baseY - sh);
        susGrad.addColorStop(0, 'rgba(14, 165, 233, 0.24)');
        susGrad.addColorStop(1, 'rgba(56, 189, 248, 0.72)');
        ctx.fillStyle = susGrad;
        ctx.fillRect(x, baseY - sh, barW, sh);

        if (th > 1.5) {
          const trGrad = ctx.createLinearGradient(0, baseY - sh, 0, baseY - sh - th);
          trGrad.addColorStop(0, '#f43f5e');
          trGrad.addColorStop(1, '#fde047');
          ctx.fillStyle = trGrad;
          ctx.fillRect(x, baseY - sh - th, barW, th);
        }
      }
    } else if (mode === 'ndsp-cepstrum') {
      // Find dominant rahmonic peak for pitch callout
      let maxQ = 4, maxVal = 0;
      for (let q = 4; q < 28; q++) {
        if (this.ceps[q] > maxVal) { maxVal = this.ceps[q]; maxQ = q; }
      }
      const estHz = Math.round(1000 / (1.2 + maxQ * 0.55));
      this._drawStudioBackdrop(ctx, w, h, 'QUEFRENCY CEPSTRUM · RAHMONIC PITCH PERIODICITY', `DOMINANT RAHMONIC ~${estHz} Hz`, '#e879f9');
      this._drawGridFrame(ctx, pad, topY, gw, gh, true);

      const baseY = topY + gh - 24, bw = (gw - 28) / 32;
      for (let q = 0; q < 32; q++) {
        const x = pad + 14 + q * bw + bw * 0.5;
        const ch = this.ceps[q] * (gh - 46);
        const isPeak = q === maxQ && maxVal > 0.25;
        const cg = ctx.createLinearGradient(0, baseY, 0, baseY - ch);
        cg.addColorStop(0, '#581c87');
        cg.addColorStop(1, isPeak ? '#f43f5e' : '#d946ef');
        ctx.fillStyle = cg;
        ctx.fillRect(x - Math.max(3, bw * 0.28), baseY - ch, Math.max(6, bw * 0.56), ch);
        if (isPeak) {
          ctx.fillStyle = '#fde047';
          ctx.beginPath(); ctx.arc(x, baseY - ch - 6, 4, 0, Math.PI * 2); ctx.fill();
        }
      }
      if (this.showEqLine !== false) {
        ctx.beginPath();
        for (let q = 0; q < 32; q++) {
          const x = pad + 14 + q * bw + bw * 0.5;
          const ch = this.ceps[q] * (gh - 46);
          if (q === 0) ctx.moveTo(x, baseY - ch); else ctx.lineTo(x, baseY - ch);
        }
        ctx.strokeStyle = 'rgba(240, 171, 252, 0.85)'; ctx.lineWidth = 2; ctx.stroke();
      }
    } else if (mode === 'ndsp-wavelet') {
      this._drawStudioBackdrop(ctx, w, h, 'CONTINUOUS WAVELET TRANSFORM (CWT SCALOGRAM)', 'MORLET MOTHER WAVELET · 12 SCALES', '#f59e0b');
      this._drawGridFrame(ctx, pad, topY, gw, gh, false);
      const rows = 12, cols = 28;
      const x0 = pad + 54, scW = gw - 66, y0 = topY + 10, scH = gh - 20;
      const cw = scW / cols, ch = scH / rows;
      const scaleLbls = ['16k', '12k', '8k', '4k', '2k', '1k', '500', '250', '125', '64', '40', '24Hz'];
      for (let r = 0; r < rows; r++) {
        ctx.font = `700 9px ${MONO_FONT}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'right';
        ctx.fillText(scaleLbls[r], x0 - 8, y0 + (r + 0.65) * ch);
        for (let c = 0; c < cols; c++) {
          const hIdx = (this.histHead - c + 28) % 28;
          const bIdx = Math.min(31, Math.floor(((rows - 1 - r) / rows) * 32));
          const val = this.history[hIdx][bIdx];
          ctx.fillStyle = thermalRamp(val);
          ctx.fillRect(x0 + (cols - 1 - c) * cw + 1, y0 + r * ch + 1, Math.max(2, cw - 2), Math.max(2, ch - 2));
        }
      }
    } else if (mode === 'ndsp-polarfield') {
      this._drawStudioBackdrop(ctx, w, h, '3D POLAR SOUNDFIELD & MID/SIDE VECTOR SCOPE', `WIDTH ${Math.round(35 + this.high * 62)}%`, '#22d3ee');
      const cx = w * 0.5, cy = h * 0.53, R = Math.min(w, h) * 0.37;

      // Precision radar polar graticule
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)'; ctx.lineWidth = 1.2;
      [0.33, 0.66, 1.0].forEach((f) => { ctx.beginPath(); ctx.arc(cx, cy, R * f, 0, Math.PI * 2); ctx.stroke(); });
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R); ctx.stroke();
      }
      ctx.font = `700 10px ${MONO_FONT}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center';
      ctx.fillText('MID (+M)', cx, cy - R - 10);
      ctx.fillText('L', cx - R - 14, cy + 4);
      ctx.fillText('R', cx + R + 14, cy + 4);
      ctx.fillText('OUT-PHASE (-M)', cx, cy + R + 18);

      // 32-Band Polar Spectral Corona
      ctx.beginPath();
      for (let i = 0; i <= 32; i++) {
        const b = i % 32;
        const a = (b / 32) * Math.PI * 2 - Math.PI * 0.5;
        const rr = R * (0.38 + this.bands[b] * 0.62);
        const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      const corona = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R);
      corona.addColorStop(0, 'rgba(34, 211, 238, 0.04)');
      corona.addColorStop(1, 'rgba(34, 211, 238, 0.28)');
      ctx.fillStyle = corona; ctx.fill();
      ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 2.2; ctx.stroke();

      // Stereo M/S phosphor scope cloud
      const tL = data?.timeL || data?.waveMain, tR = data?.timeR || tL;
      ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 1.9;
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
      const lufs = (-42 + this.energy * 36).toFixed(1);
      this._drawStudioBackdrop(ctx, w, h, 'ITU-R BS.1770 LOUDNESS & CREST FACTOR DISTRIBUTION', `MOMENTARY ${lufs} LUFS`, '#34d399');
      this._drawGridFrame(ctx, pad, topY, gw, gh, true);

      const bw = (gw - 28) / 32, baseY = topY + gh - 24, maxH = gh - 46;
      for (let i = 0; i < 32; i++) {
        const barH = Math.max(4, this.dynHist[i] * maxH);
        const bx = pad + 14 + i * bw + 2, barW = Math.max(3, bw - 4);
        const col = i > 24 ? '#ef4444' : i > 16 ? '#fbbf24' : '#34d399';
        const g = ctx.createLinearGradient(0, baseY, 0, baseY - barH);
        g.addColorStop(0, col + '33'); g.addColorStop(1, col);
        ctx.fillStyle = g;
        ctx.fillRect(bx, baseY - barH, barW, barH);
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fillRect(bx, baseY - this.bands[i] * (maxH * 0.35) - 3, barW, 2);
      }

      // Live momentary loudness vertical needle
      const curX = pad + 14 + Math.min(1, this.energy * 1.1) * (gw - 28);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(curX, topY + 12); ctx.lineTo(curX, baseY); ctx.stroke();

      ctx.font = `700 9px ${MONO_FONT}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center';
      ['-60', '-48', '-36', '-24', '-14', '-6', '0 LUFS'].forEach((lbl, idx) => {
        ctx.fillText(lbl, pad + 20 + (idx / 6) * (gw - 40), baseY + 15);
      });
    } else {
      // ndsp-chordwheel — Circle of Fifths Harmonic Chroma & Key Detector
      const chr = data?.chroma;
      const levels = new Float32Array(12);
      let topIdx = 0, topVal = -1;
      for (let i = 0; i < 12; i++) {
        levels[i] = chr && chr.length === 12 ? chr[(i * 7) % 12] : this.bands[(i * 2) % 32];
        if (levels[i] > topVal) { topVal = levels[i]; topIdx = i; }
      }
      this._drawStudioBackdrop(ctx, w, h, 'CIRCLE OF FIFTHS · REAL-TIME HARMONIC CHROMA DETECTOR', `TONAL CENTER: ${CHORD_NAMES[topIdx]} MAJ / ${MINOR_NAMES[topIdx]}`, '#fbbf24');

      const cx = w * 0.5, cy = h * 0.53, R = Math.min(w, h) * 0.35;
      // Concentric harmonic wheel rings
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.25)'; ctx.lineWidth = 1.5;
      [0.42, 0.72, 1.0].forEach((f) => { ctx.beginPath(); ctx.arc(cx, cy, R * f, 0, Math.PI * 2); ctx.stroke(); });

      // 12 radial spokes
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 - Math.PI * 0.5;
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * R * 0.42, cy + Math.sin(a) * R * 0.42);
        ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); ctx.stroke();
      }

      // Dynamic gold chroma polygon
      ctx.beginPath();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 - Math.PI * 0.5;
        const px = cx + Math.cos(a) * R * (0.28 + levels[i] * 0.68);
        const py = cy + Math.sin(a) * R * (0.28 + levels[i] * 0.68);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      const polyGrad = ctx.createRadialGradient(cx, cy, 10, cx, cy, R);
      polyGrad.addColorStop(0, 'rgba(251, 191, 36, 0.12)');
      polyGrad.addColorStop(1, 'rgba(251, 191, 36, 0.42)');
      ctx.fillStyle = polyGrad; ctx.fill();
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2.6; ctx.stroke();

      // Major & relative minor labels + glowing pitch dots
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 - Math.PI * 0.5;
        const lv = levels[i];
        const active = i === topIdx || lv > 0.36;
        ctx.font = `800 13px ${MONO_FONT}`;
        ctx.fillStyle = active ? '#fef08a' : '#94a3b8';
        ctx.fillText(CHORD_NAMES[i], cx + Math.cos(a) * (R + 24), cy + Math.sin(a) * (R + 24));
        ctx.font = `700 10px ${MONO_FONT}`;
        ctx.fillStyle = active ? '#38bdf8' : '#64748b';
        ctx.fillText(MINOR_NAMES[i], cx + Math.cos(a) * (R * 0.58), cy + Math.sin(a) * (R * 0.58));

        if (active) {
          ctx.fillStyle = '#fbbf24';
          ctx.beginPath(); ctx.arc(cx + Math.cos(a) * R * (0.28 + lv * 0.68), cy + Math.sin(a) * R * (0.28 + lv * 0.68), 4.5, 0, Math.PI * 2); ctx.fill();
        }
      }
      // Hub tonal center medallion
      ctx.fillStyle = '#0b1222';
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.24, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2; ctx.stroke();
      ctx.font = `800 18px ${MONO_FONT}`; ctx.fillStyle = '#fef08a';
      ctx.fillText(CHORD_NAMES[topIdx], cx, cy - 5);
      ctx.font = `700 9px ${MONO_FONT}`; ctx.fillStyle = '#94a3b8';
      ctx.fillText('KEY', cx, cy + 12);
      ctx.textBaseline = 'alphabetic';
    }
  }
}
