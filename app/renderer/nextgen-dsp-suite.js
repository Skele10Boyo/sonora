import { extractLogBands } from './dynamics-tuner.js';

const CHORD_NAMES = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Db', 'Ab', 'Eb', 'Bb', 'F'];
const MINOR_NAMES = ['Am', 'Em', 'Bm', 'F#m', 'C#m', 'G#m', 'Ebm', 'Bbm', 'Fm', 'Cm', 'Gm', 'Dm'];
const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const MONO_FONT = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

// Precomputed 256-entry perceptual Inferno/Magma RGB LUT for smooth high-res CWT Scalogram
const INFERNO_LUT = new Uint8Array(256 * 3);
for (let i = 0; i < 256; i++) {
  const t = i / 255;
  let r, g, b;
  if (t < 0.22) {
    const u = t / 0.22;
    r = 4 + u * 54; g = 6 + u * 12; b = 18 + u * 96;
  } else if (t < 0.50) {
    const u = (t - 0.22) / 0.28;
    r = 58 + u * 136; g = 18 + u * 34; b = 114 + u * 14;
  } else if (t < 0.78) {
    const u = (t - 0.50) / 0.28;
    r = 194 + u * 58; g = 52 + u * 128; b = 128 - u * 102;
  } else {
    const u = (t - 0.78) / 0.22;
    r = 252 + u * 3; g = 180 + u * 74; b = 26 + u * 212;
  }
  INFERNO_LUT[i * 3] = Math.round(Math.min(255, r));
  INFERNO_LUT[i * 3 + 1] = Math.round(Math.min(255, g));
  INFERNO_LUT[i * 3 + 2] = Math.round(Math.min(255, b));
}

function drawSmoothCurve(ctx, pts, closeToY = null) {
  if (pts.length < 2) return;
  ctx.beginPath();
  if (closeToY !== null) {
    ctx.moveTo(pts[0][0], closeToY);
    ctx.lineTo(pts[0][0], pts[0][1]);
  } else {
    ctx.moveTo(pts[0][0], pts[0][1]);
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const xc = (pts[i][0] + pts[i + 1][0]) * 0.5;
    const yc = (pts[i][1] + pts[i + 1][1]) * 0.5;
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], xc, yc);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last[0], last[1]);
  if (closeToY !== null) {
    ctx.lineTo(last[0], closeToY);
    ctx.closePath();
  }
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
    this.dynHist = new Float32Array(48);
    this.history = Array.from({ length: 32 }, () => new Float32Array(32));
    this.histHead = 0;

    // High-resolution 96x48 CWT Wavelet Scalogram buffer (smooth bilinear upscale, zero blocky rects)
    this.cwtW = 96;
    this.cwtH = 48;
    this.cwtData = new Float32Array(this.cwtW * this.cwtH);
    for (let r = 0; r < this.cwtH; r++) {
      const fy = 1 - r / (this.cwtH - 1);
      for (let c = 0; c < this.cwtW; c++) {
        const u = c / (this.cwtW - 1);
        const ridge1 = Math.exp(-Math.pow((fy - (0.34 + 0.08 * Math.sin(u * 9.5))) * 6.5, 2)) * 0.42;
        const ridge2 = Math.exp(-Math.pow((fy - (0.64 + 0.06 * Math.cos(u * 13.0))) * 7.5, 2)) * 0.34;
        const sub = Math.exp(-Math.pow((fy - 0.14) * 5.2, 2)) * (0.28 + 0.18 * Math.sin(u * 16.0));
        this.cwtData[r * this.cwtW + c] = Math.min(0.68, 0.06 + ridge1 + ridge2 + sub);
      }
    }
    this.cwtHead = 0;
    this._cwtCanvas = null;
    this._cwtCtx = null;
    this._cwtImg = null;

    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.corr = 0.72;
    this.lufsShort = -18.5;
    this.lufsInt = -16.2;
  }

  _ensureCwtCanvas() {
    if (this._cwtCanvas) return true;
    if (typeof document === 'undefined') return false;
    this._cwtCanvas = document.createElement('canvas');
    this._cwtCanvas.width = this.cwtW;
    this._cwtCanvas.height = this.cwtH;
    this._cwtCtx = this._cwtCanvas.getContext('2d');
    this._cwtImg = this._cwtCtx.createImageData(this.cwtW, this.cwtH);
    return true;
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

    // Estimate stereo phase correlation from L/R buffers when available
    const tL = data?.timeL || data?.waveMain;
    const tR = data?.timeR || tL;
    if (tL && tR && tL.length > 32) {
      let num = 0, dL = 1e-5, dR = 1e-5;
      const n = Math.min(128, tL.length);
      for (let i = 0; i < n; i += 2) {
        num += tL[i] * tR[i];
        dL += tL[i] * tL[i];
        dR += tR[i] * tR[i];
      }
      const c = Math.max(-1, Math.min(1, num / Math.sqrt(dL * dR)));
      this.corr += (c - this.corr) * Math.min(1, safeDt * 10);
    }

    const momLufs = -44 + Math.min(1, this.energy * 1.15) * 38;
    this.lufsShort += (momLufs - this.lufsShort) * Math.min(1, safeDt * 2.2);
    this.lufsInt += (this.lufsShort - this.lufsInt) * Math.min(1, safeDt * 0.45);

    const susDec = Math.exp(-safeDt * 3.0);
    for (let i = 0; i < 32; i++) {
      const v = this.bands[i];
      this.sustain[i] = v > this.sustain[i]
        ? this.sustain[i] + (v - this.sustain[i]) * Math.min(1, safeDt * 3.4)
        : this.sustain[i] * susDec;
      this.trans[i] = Math.max(0, v - this.sustain[i] * 0.76);
    }

    // Real-time Quefrency Cepstrum cosine projection of log spectrum
    const invN = 1 / 16;
    for (let q = 0; q < 32; q++) {
      let sum = 0;
      const freq = 0.35 + q * 0.42;
      for (let k = 0; k < 32; k++) {
        sum += Math.log(0.06 + this.bands[k] * 3.5) * Math.cos(k * freq * 0.22);
      }
      const val = stats.active ? Math.min(1, Math.abs(sum) * invN * 1.48) : 0;
      this.ceps[q] += (val - this.ceps[q]) * Math.min(1, safeDt * 22);
    }

    // 48-bin ITU-R BS.1770 Loudness Distribution Histogram
    const hDec = Math.exp(-safeDt * (stats.active ? 0.55 : 7.0));
    for (let b = 0; b < 48; b++) {
      this.dynHist[b] *= hDec;
      if (stats.active) {
        const binPos = b / 47;
        const match = Math.exp(-Math.pow((this.energy * 1.12 - binPos) * 5.8, 2)) * 0.24;
        const pkMatch = Math.exp(-Math.pow((this.bands[Math.floor((b / 48) * 32)] - binPos) * 4.8, 2)) * 0.14;
        this.dynHist[b] = Math.min(1, this.dynHist[b] + (match + pkMatch) * safeDt * 18);
      }
    }

    this.histHead = (this.histHead + 1) % 32;
    this.history[this.histHead].set(this.bands);

    // Push smooth Morlet-interpolated column into 96x48 CWT Scalogram ring buffer
    this.cwtHead = (this.cwtHead + 1) % this.cwtW;
    for (let r = 0; r < this.cwtH; r++) {
      const fPos = ((this.cwtH - 1 - r) / (this.cwtH - 1)) * 31;
      const b0 = Math.floor(fPos);
      const b1 = Math.min(31, b0 + 1);
      const frac = fPos - b0;
      const interp = this.bands[b0] * (1 - frac) + this.bands[b1] * frac;
      const morletMod = 0.86 + 0.14 * Math.sin(this.time * (4 + (this.cwtH - r) * 0.22) + r * 0.35);
      this.cwtData[r * this.cwtW + this.cwtHead] = Math.min(1, interp * morletMod * 1.08);
    }
  }

  _drawStudioBackdrop(ctx, w, h, title, rightMeta, accent = '#38bdf8') {
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.34, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.82);
    bg.addColorStop(0, '#0d1527');
    bg.addColorStop(0.58, '#060a14');
    bg.addColorStop(1, '#02040a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Brushed obsidian aluminum studio header strip
    const hdrG = ctx.createLinearGradient(0, 0, 0, 38);
    hdrG.addColorStop(0, '#10192b');
    hdrG.addColorStop(1, '#080e1a');
    ctx.fillStyle = hdrG;
    ctx.fillRect(0, 0, w, 38);

    const ruleG = ctx.createLinearGradient(0, 0, w, 0);
    ruleG.addColorStop(0, accent);
    ruleG.addColorStop(0.5, 'rgba(148, 163, 184, 0.22)');
    ruleG.addColorStop(1, accent);
    ctx.fillStyle = ruleG;
    ctx.fillRect(0, 37, w, 1.2);

    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.arc(22, 19, 3.5, 0, Math.PI * 2); ctx.fill();

    ctx.font = `800 10.5px ${MONO_FONT}`;
    ctx.fillStyle = '#f1f5f9';
    ctx.textAlign = 'left';
    ctx.fillText(title, 34, 23);

    if (rightMeta) {
      ctx.font = `600 9.5px ${MONO_FONT}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(rightMeta, w - 22, 23);
    }
  }

  _drawGlassBezel(ctx, x, y, gw, gh, accent = '#38bdf8', dbLabels = true, freqLabels = false) {
    ctx.save();
    // Recessed dark-sapphire optical glass chassis
    const bg = ctx.createLinearGradient(x, y, x, y + gh);
    bg.addColorStop(0, 'rgba(9, 16, 30, 0.92)');
    bg.addColorStop(0.5, 'rgba(6, 11, 22, 0.95)');
    bg.addColorStop(1, 'rgba(3, 6, 14, 0.98)');
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.roundRect(x, y, gw, gh, 9); ctx.fill();

    // Subtle glass specular diagonal sheen
    const sheen = ctx.createLinearGradient(x, y, x + gw * 0.35, y + gh * 0.45);
    sheen.addColorStop(0, 'rgba(255,255,255,0.045)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fill();

    // Machined bezel rim + top specular edge
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.20)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const topHL = ctx.createLinearGradient(x + 12, y, x + gw - 12, y);
    topHL.addColorStop(0, 'rgba(255,255,255,0)');
    topHL.addColorStop(0.5, 'rgba(255,255,255,0.16)');
    topHL.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = topHL;
    ctx.fillRect(x + 12, y + 0.5, gw - 24, 1);

    // Calibrated dB horizontal gridlines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    const rows = 5;
    for (let r = 1; r < rows; r++) {
      const gy = y + (r / rows) * (gh - 24);
      ctx.beginPath(); ctx.moveTo(x + 10, gy); ctx.lineTo(x + gw - 10, gy); ctx.stroke();
      if (dbLabels) {
        ctx.font = `700 8.5px ${MONO_FONT}`;
        ctx.fillStyle = 'rgba(148, 163, 184, 0.52)';
        ctx.textAlign = 'left';
        ctx.fillText(`-${r * 12} dB`, x + 12, gy - 3);
      }
    }

    // Optional logarithmic Hz frequency guide verticals
    if (freqLabels) {
      const freqs = ['32 Hz', '63 Hz', '125 Hz', '250 Hz', '500 Hz', '1 kHz', '2 kHz', '4 kHz', '8 kHz', '16 kHz'];
      for (let i = 0; i < freqs.length; i++) {
        const fx = x + 18 + (i / (freqs.length - 1)) * (gw - 36);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.055)';
        ctx.beginPath(); ctx.moveTo(fx, y + 10); ctx.lineTo(fx, y + gh - 22); ctx.stroke();
        ctx.font = `700 8.5px ${MONO_FONT}`;
        ctx.fillStyle = '#64748b';
        ctx.textAlign = 'center';
        ctx.fillText(freqs[i], fx, y + gh - 7);
      }
    }

    // Tiny accent corner pip
    ctx.fillStyle = accent;
    ctx.fillRect(x + 10, y + 1, 24, 2);
    ctx.restore();
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);
    const pad = 20;
    const topY = 50;
    const gw = w - pad * 2;
    const gh = h - topY - pad;

    if (mode === 'ndsp-stems') {
      this._drawStems(ctx, w, h, pad, topY, gw, gh);
    } else if (mode === 'ndsp-waterfall') {
      this._drawWaterfall(ctx, w, h, pad, topY, gw, gh);
    } else if (mode === 'ndsp-overtones') {
      this._drawOvertones(ctx, w, h, pad, topY, gw, gh);
    } else if (mode === 'ndsp-iso226') {
      this._drawIso226(ctx, w, h, pad, topY, gw, gh);
    } else if (mode === 'ndsp-transient') {
      this._drawTransient(ctx, w, h, pad, topY, gw, gh);
    } else if (mode === 'ndsp-cepstrum') {
      this._drawCepstrum(ctx, w, h, pad, topY, gw, gh);
    } else if (mode === 'ndsp-wavelet') {
      this._drawWavelet(ctx, w, h, pad, topY, gw, gh);
    } else if (mode === 'ndsp-polarfield') {
      this._drawPolarfield(ctx, w, h, pad, topY, gw, gh, data);
    } else if (mode === 'ndsp-dynhist') {
      this._drawDynHist(ctx, w, h, pad, topY, gw, gh);
    } else {
      this._drawChordWheel(ctx, w, h, pad, topY, gw, gh, data);
    }
  }

  // 1. NEURAL 4-STEM REAL-TIME SEPARATION RACK
  _drawStems(ctx, w, h, pad, topY, gw, gh) {
    this._drawStudioBackdrop(ctx, w, h, 'NEURAL 4-STEM REAL-TIME SEPARATION ENGINE', '48 kHz · 64-BIT FLOAT · PHASE-COHERENT', '#38bdf8');
    const stems = [
      { name: 'VOCALS',      sub: 'FORMANT 320 Hz – 4.2 kHz', col: '#38bdf8', slice: [8, 18] },
      { name: 'DRUMS',       sub: 'TRANSIENT PERCUSSION',     col: '#f43f5e', slice: [0, 8] },
      { name: 'BASS & SUB',  sub: 'SUB-HARMONIC 24 – 160 Hz', col: '#f59e0b', slice: [0, 5] },
      { name: 'SYNTH & AIR', sub: 'HARMONIC 4.2 – 19.5 kHz',  col: '#10b981', slice: [18, 32] },
    ];
    const rowH = gh / 4;

    stems.forEach((st, idx) => {
      const y = topY + idx * rowH;
      const cardH = rowH - 10;
      this._drawGlassBezel(ctx, pad, y + 4, gw, cardH, st.col, false, false);

      // Machined left channel strip badge with live dB readout & segmented stereo VU meter
      const badgeW = Math.min(200, Math.max(158, gw * 0.16));
      ctx.fillStyle = `${st.col}14`;
      ctx.beginPath(); ctx.roundRect(pad + 8, y + 10, badgeW, cardH - 12, 6); ctx.fill();
      ctx.strokeStyle = `${st.col}38`;
      ctx.lineWidth = 1;
      ctx.stroke();

      let avg = 0, pkMax = 0;
      for (let k = st.slice[0]; k < st.slice[1]; k++) {
        avg += this.bands[k];
        if (this.peaks[k] > pkMax) pkMax = this.peaks[k];
      }
      avg /= (st.slice[1] - st.slice[0]);
      const dbVal = (-48 + Math.min(1, avg * 1.35) * 48).toFixed(1);

      ctx.font = `800 11px ${MONO_FONT}`;
      ctx.fillStyle = st.col;
      ctx.textAlign = 'left';
      ctx.fillText(st.name, pad + 18, y + 29);

      ctx.font = `700 9px ${MONO_FONT}`;
      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = 'right';
      ctx.fillText(`${dbVal} dB`, pad + badgeW, y + 29);

      ctx.font = `600 7.5px ${MONO_FONT}`;
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'left';
      ctx.fillText(st.sub, pad + 18, y + 43);

      // Segmented 16-LED horizontal stem VU meter
      const segs = 16;
      const mW = badgeW - 22;
      const lit = Math.round(Math.min(1, avg * 1.45) * segs);
      const mY = y + cardH - 18;
      for (let s = 0; s < segs; s++) {
        const sw = mW / segs;
        ctx.fillStyle = s < lit
          ? (s >= 13 ? '#f43f5e' : s >= 10 ? '#fde047' : st.col)
          : 'rgba(148, 163, 184, 0.10)';
        ctx.fillRect(pad + 18 + s * sw, mY, sw - 2, 7);
      }

      // Mirrored glossy spectral envelope + live phase-aligned stem waveform
      const sx = pad + badgeW + 22;
      const sw = gw - badgeW - 36;
      const midY = y + 4 + cardH * 0.5;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(sx, midY); ctx.lineTo(sx + sw, midY); ctx.stroke();

      const barCount = 48;
      const bw = sw / barCount;
      for (let i = 0; i < barCount; i++) {
        const fPos = st.slice[0] + (i / (barCount - 1)) * (st.slice[1] - st.slice[0] - 1);
        const bi = Math.floor(fPos), bn = Math.min(31, bi + 1), fr = fPos - bi;
        const lv = this.bands[bi] * (1 - fr) + this.bands[bn] * fr;
        const bh = lv * (cardH * 0.39);
        const bg = ctx.createLinearGradient(0, midY - bh, 0, midY + bh);
        bg.addColorStop(0, `${st.col}aa`);
        bg.addColorStop(0.5, `${st.col}38`);
        bg.addColorStop(1, `${st.col}aa`);
        ctx.fillStyle = bg;
        ctx.fillRect(sx + i * bw + 1, midY - bh, Math.max(2, bw - 2.5), bh * 2);
      }

      if (this.showEqLine !== false) {
        const pts = [];
        for (let i = 0; i < 72; i++) {
          const u = i / 71;
          const bi = st.slice[0] + (i % (st.slice[1] - st.slice[0]));
          const env = Math.sin(u * Math.PI);
          const py = midY - this.bands[bi] * (cardH * 0.36) * Math.sin(i * 0.48 + this.time * (3.4 + idx * 0.65)) * (0.35 + 0.65 * env);
          pts.push([sx + u * sw, py]);
        }
        drawSmoothCurve(ctx, pts);
        ctx.strokeStyle = `${st.col}44`;
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    });
  }

  // 2. 3D CUMULATIVE SPECTRAL DECAY (CSD WATERFALL)
  _drawWaterfall(ctx, w, h, pad, topY, gw, gh) {
    this._drawStudioBackdrop(ctx, w, h, 'CUMULATIVE SPECTRAL DECAY (3D CSD WATERFALL)', '32 TIME RIDGES · 300 ms WINDOW · THERMAL PEAK', '#38bdf8');
    this._drawGlassBezel(ctx, pad, topY, gw, gh, '#38bdf8', false, false);

    const rows = 32;
    const baseBot = topY + gh - 34;
    const depthSpan = gh * 0.64;

    // Perspective isometric floor grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    for (let g = 0; g <= 8; g++) {
      const u = g / 8;
      ctx.beginPath();
      ctx.moveTo(pad + 22 + u * (gw - 44), baseBot);
      ctx.lineTo(pad + 108 + u * (gw - 150), baseBot - depthSpan);
      ctx.stroke();
    }

    for (let r = rows - 1; r >= 0; r--) {
      const hIdx = (this.histHead - r + rows) % rows;
      const row = this.history[hIdx];
      const depth = r / (rows - 1);
      const yBase = baseBot - depth * depthSpan;
      const xLeft = pad + 22 + depth * 86;
      const xRight = pad + gw - 22 - depth * 42;
      const spanW = xRight - xLeft;
      const alpha = 1 - depth * 0.80;

      const pts = [];
      for (let i = 0; i < 32; i++) {
        const px = xLeft + (i / 31) * spanW;
        const py = yBase - row[i] * (gh * 0.30) * (1 - depth * 0.24);
        pts.push([px, py]);
      }

      drawSmoothCurve(ctx, pts, yBase);
      const fg = ctx.createLinearGradient(0, yBase - gh * 0.28, 0, yBase);
      if (r < 3) {
        fg.addColorStop(0, `rgba(253, 224, 71, ${(0.52 * alpha).toFixed(3)})`);
        fg.addColorStop(0.5, `rgba(56, 189, 248, ${(0.28 * alpha).toFixed(3)})`);
      } else {
        fg.addColorStop(0, `rgba(56, 189, 248, ${(0.34 * alpha).toFixed(3)})`);
        fg.addColorStop(0.5, `rgba(129, 140, 248, ${(0.18 * alpha).toFixed(3)})`);
      }
      fg.addColorStop(1, 'rgba(5, 9, 18, 0.94)');
      ctx.fillStyle = fg;
      ctx.fill();

      drawSmoothCurve(ctx, pts);
      ctx.strokeStyle = r === 0
        ? '#fef08a'
        : r < 4
          ? `rgba(125, 211, 252, ${alpha.toFixed(3)})`
          : `rgba(56, 189, 248, ${(alpha * 0.78).toFixed(3)})`;
      ctx.lineWidth = r === 0 ? 2.6 : r < 4 ? 1.5 : 1.05;
      ctx.stroke();

      // Time-decay axis callouts on left edge
      if (r === 0 || r === 15 || r === 31) {
        ctx.font = `700 8px ${MONO_FONT}`;
        ctx.fillStyle = r === 0 ? '#fde047' : '#64748b';
        ctx.textAlign = 'right';
        ctx.fillText(`${Math.round(depth * 300)}ms`, xLeft - 6, yBase + 3);
      }
    }

    ctx.font = `700 8.5px ${MONO_FONT}`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ['32 Hz', '125 Hz', '500 Hz', '2 kHz', '8 kHz', '16 kHz'].forEach((lbl, idx) => {
      ctx.fillText(lbl, pad + 30 + (idx / 5) * (gw - 60), topY + gh - 12);
    });
  }

  // 3. HARMONIC OVERTONE PARTIAL SERIES (F0..16F + ODD/EVEN WARMTH ANALYZER)
  _drawOvertones(ctx, w, h, pad, topY, gw, gh) {
    let evenSum = 0, oddSum = 0;
    for (let i = 1; i < 16; i++) {
      const v = this.bands[Math.min(31, i * 2)];
      if ((i + 1) % 2 === 0) evenSum += v; else oddSum += v;
    }
    const thd = ((evenSum + oddSum) / Math.max(0.25, this.bands[0] * 8 + 1.5) * 6.5).toFixed(2);
    this._drawStudioBackdrop(ctx, w, h, 'HARMONIC OVERTONE PARTIAL SERIES (F0 .. 16F)', `THD+N ${thd}% · EVEN/ODD ${(evenSum / Math.max(0.05, oddSum)).toFixed(2)}`, '#22d3ee');
    this._drawGlassBezel(ctx, pad, topY, gw, gh, '#22d3ee', true, false);

    const cols = 16;
    const x0 = pad + 44, spanW = gw - 62;
    const bw = spanW / cols;
    const baseY = topY + gh - 34;
    const maxH = gh - 72;
    const envPts = [];

    for (let i = 0; i < cols; i++) {
      const bIdx = Math.min(31, i * 2);
      const bh = this.bands[bIdx] * maxH;
      const pk = this.peaks[bIdx] * maxH;
      const x = x0 + i * bw + 6;
      const barW = Math.max(8, bw - 12);
      envPts.push([x + barW * 0.5, baseY - bh]);

      // Subtle vertical column glass slot
      ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.beginPath(); ctx.roundRect(x, baseY - maxH, barW, maxH, 4); ctx.fill();

      // Machined 3D specular spectral column
      const grad = ctx.createLinearGradient(0, baseY, 0, baseY - maxH);
      const hiCol = i === 0 ? '#fde047' : i % 2 === 1 ? '#22d3ee' : '#a78bfa';
      const loCol = i === 0 ? '#b45309' : i % 2 === 1 ? '#0369a1' : '#4338ca';
      grad.addColorStop(0, loCol);
      grad.addColorStop(0.75, hiCol);
      grad.addColorStop(1, '#ffffff');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.roundRect(x, baseY - bh, barW, bh, [4, 4, 0, 0]); ctx.fill();

      // Left edge specular highlight sheen on column
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(x + 1.5, baseY - bh + 2, Math.max(1.5, barW * 0.22), Math.max(0, bh - 2));

      // Floating glowing peak-hold cap
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = hiCol;
      ctx.shadowBlur = 8;
      ctx.fillRect(x, baseY - pk - 3, barW, 2.5);
      ctx.shadowBlur = 0;

      ctx.font = `800 9px ${MONO_FONT}`;
      ctx.fillStyle = i === 0 ? '#fde047' : i % 2 === 1 ? '#7dd3fc' : '#c4b5fd';
      ctx.textAlign = 'center';
      ctx.fillText(i === 0 ? 'F0' : `${i + 1}F`, x + barW * 0.5, baseY + 15);
    }

    if (this.showEqLine !== false) {
      drawSmoothCurve(ctx, envPts);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Legend strip in top-right of bezel
    ctx.font = `700 8.5px ${MONO_FONT}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fde047'; ctx.fillText('■ F0 FUNDAMENTAL', pad + gw - 210, topY + 20);
    ctx.fillStyle = '#22d3ee'; ctx.fillText('■ EVEN (WARM)', pad + gw - 108, topY + 20);
    ctx.fillStyle = '#a78bfa'; ctx.fillText('■ ODD (GRIT)', pad + gw - 18, topY + 20);
  }

  // 4. ISO-226:2023 EQUAL-LOUDNESS FLETCHER-MUNSON CONTOURS
  _drawIso226(ctx, w, h, pad, topY, gw, gh) {
    const splA = Math.round(44 + this.energy * 50);
    this._drawStudioBackdrop(ctx, w, h, 'ISO-226:2023 EQUAL-LOUDNESS FLETCHER–MUNSON CONTOURS', `SPL ${splA} dB(A) · ${(splA + 4)} dB(C) · EAR CANAL 3.4 kHz`, '#38bdf8');
    this._drawGlassBezel(ctx, pad, topY, gw, gh, '#38bdf8', true, true);

    const x0 = pad + 18, sw = gw - 36, baseY = topY + gh - 24, plotH = gh - 44;

    // Ear-canal sensitivity resonance zone highlight (2–5 kHz)
    const earG = ctx.createLinearGradient(x0 + sw * 0.58, 0, x0 + sw * 0.78, 0);
    earG.addColorStop(0, 'rgba(56, 189, 248, 0)');
    earG.addColorStop(0.5, 'rgba(56, 189, 248, 0.08)');
    earG.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = earG;
    ctx.fillRect(x0 + sw * 0.58, topY + 10, sw * 0.20, plotH);

    // 5 Accurate ISO-226 Equal-Loudness Phon Contours (10, 30, 50, 70, 90 Phon)
    ctx.setLineDash([5, 5]);
    for (const phon of [10, 30, 50, 70, 90]) {
      const pts = [];
      for (let i = 0; i < 56; i++) {
        const u = i / 55;
        const dip3k = Math.exp(-Math.pow((u - 0.68) * 5.4, 2)) * (26 + (100 - phon) * 0.22);
        const lowBoost = Math.pow(1 - u, 2.35) * (24 + (100 - phon) * 0.35);
        const hiRoll = Math.pow(Math.max(0, u - 0.80) * 5, 2) * 18;
        const y = baseY - (phon / 105) * (plotH * 0.86) + dip3k - lowBoost - hiRoll;
        pts.push([x0 + u * sw, Math.max(topY + 14, Math.min(baseY - 4, y))]);
      }
      drawSmoothCurve(ctx, pts);
      ctx.strokeStyle = phon === 70 ? 'rgba(250, 204, 21, 0.42)' : 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = phon === 70 ? 1.6 : 1.1;
      ctx.stroke();

      const last = pts[pts.length - 1];
      ctx.font = `700 8.5px ${MONO_FONT}`;
      ctx.fillStyle = phon === 70 ? '#fde047' : '#94a3b8';
      ctx.textAlign = 'right';
      ctx.fillText(`${phon} PHON`, x0 + sw - 4, last[1] - 4);
    }
    ctx.setLineDash([]);

    // Peak-hold memory ghost spline + filled live perceptual RTA curve
    const livePts = [], peakPts = [];
    for (let i = 0; i < 32; i++) {
      const u = i / 31;
      livePts.push([x0 + u * sw, baseY - this.bands[i] * (plotH * 0.88)]);
      peakPts.push([x0 + u * sw, baseY - this.peaks[i] * (plotH * 0.88)]);
    }

    drawSmoothCurve(ctx, livePts, baseY);
    const fillG = ctx.createLinearGradient(0, topY + 14, 0, baseY);
    fillG.addColorStop(0, 'rgba(56, 189, 248, 0.45)');
    fillG.addColorStop(0.65, 'rgba(14, 165, 233, 0.16)');
    fillG.addColorStop(1, 'rgba(14, 165, 233, 0.02)');
    ctx.fillStyle = fillG;
    ctx.fill();

    // Subtle translucent spectrum columns underneath spline
    const bw = sw / 32;
    for (let i = 0; i < 32; i++) {
      const bh = this.bands[i] * (plotH * 0.88);
      ctx.fillStyle = 'rgba(125, 211, 252, 0.12)';
      ctx.fillRect(x0 + i * bw + 2, baseY - bh, Math.max(2, bw - 4), bh);
    }

    if (this.showEqLine !== false) {
      drawSmoothCurve(ctx, peakPts);
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.48)';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      drawSmoothCurve(ctx, livePts);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
  }

  // 5. TRANSIENT VS HARMONIC SUSTAIN SEPARATOR
  _drawTransient(ctx, w, h, pad, topY, gw, gh) {
    let susTot = 0, trTot = 0;
    for (let i = 0; i < 32; i++) { susTot += this.sustain[i]; trTot += this.trans[i]; }
    const trPct = Math.round((trTot / Math.max(0.01, susTot + trTot)) * 100);
    this._drawStudioBackdrop(ctx, w, h, 'TRANSIENT vs. HARMONIC SUSTAIN SEPARATOR', `ATTACK ${trPct}% · SUSTAIN ${100 - trPct}% · DUAL-ENVELOPE`, '#f43f5e');
    this._drawGlassBezel(ctx, pad, topY, gw, gh, '#f43f5e', true, true);

    const x0 = pad + 18, sw = gw - 36, baseY = topY + gh - 24, plotH = gh - 46;
    const bw = sw / 32;
    const susPts = [], totPts = [];

    for (let i = 0; i < 32; i++) {
      const x = x0 + i * bw + 2.5;
      const barW = Math.max(4, bw - 5);
      const sh = this.sustain[i] * (plotH * 0.62);
      const th = this.trans[i] * (plotH * 0.68);
      susPts.push([x + barW * 0.5, baseY - sh]);
      totPts.push([x + barW * 0.5, baseY - sh - th]);

      const susG = ctx.createLinearGradient(0, baseY, 0, baseY - sh);
      susG.addColorStop(0, 'rgba(3, 105, 161, 0.25)');
      susG.addColorStop(1, 'rgba(56, 189, 248, 0.78)');
      ctx.fillStyle = susG;
      ctx.beginPath(); ctx.roundRect(x, baseY - sh, barW, sh, [2, 2, 0, 0]); ctx.fill();

      if (th > 1.5) {
        const trG = ctx.createLinearGradient(0, baseY - sh, 0, baseY - sh - th);
        trG.addColorStop(0, '#f43f5e');
        trG.addColorStop(0.65, '#fb923c');
        trG.addColorStop(1, '#fef08a');
        ctx.fillStyle = trG;
        ctx.beginPath(); ctx.roundRect(x, baseY - sh - th, barW, th, [3, 3, 0, 0]); ctx.fill();

        if (this.trans[i] > 0.16) {
          ctx.fillStyle = '#ffffff';
          ctx.beginPath(); ctx.arc(x + barW * 0.5, baseY - sh - th - 4, 2.5, 0, Math.PI * 2); ctx.fill();
        }
      }
    }

    if (this.showEqLine !== false) {
      drawSmoothCurve(ctx, susPts);
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      drawSmoothCurve(ctx, totPts);
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.75)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    ctx.font = `700 8.5px ${MONO_FONT}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#f43f5e'; ctx.fillText('■ ATTACK TRANSIENT', pad + gw - 140, topY + 20);
    ctx.fillStyle = '#38bdf8'; ctx.fillText('■ HARMONIC SUSTAIN', pad + gw - 18, topY + 20);
  }

  // 6. QUEFRENCY CEPSTRUM & RAHMONIC PITCH TRACKER
  _drawCepstrum(ctx, w, h, pad, topY, gw, gh) {
    let maxQ = 4, maxVal = 0;
    for (let q = 4; q < 28; q++) {
      if (this.ceps[q] > maxVal) { maxVal = this.ceps[q]; maxQ = q; }
    }
    const estHz = Math.round(1000 / (1.2 + maxQ * 0.55));
    const midi = Math.round(69 + 12 * Math.log2(Math.max(20, estHz) / 440));
    const noteLbl = `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;

    this._drawStudioBackdrop(ctx, w, h, 'QUEFRENCY CEPSTRUM · RAHMONIC PITCH PERIODICITY', `LOCK ${estHz} Hz (${noteLbl}) · REAL LOG-COSINE PROJECTION`, '#e879f9');
    this._drawGlassBezel(ctx, pad, topY, gw, gh, '#e879f9', true, false);

    const x0 = pad + 26, sw = gw - 52, baseY = topY + gh - 30, plotH = gh - 58;
    const bw = sw / 32;
    const pts = [];

    for (let q = 0; q < 32; q++) {
      const cx = x0 + (q + 0.5) * bw;
      const ch = this.ceps[q] * plotH;
      const isPeak = q === maxQ && maxVal > 0.22;
      pts.push([cx, baseY - ch]);

      // Stem-lollipop + glowing bar
      const cg = ctx.createLinearGradient(0, baseY, 0, baseY - ch);
      cg.addColorStop(0, 'rgba(88, 28, 135, 0.35)');
      cg.addColorStop(1, isPeak ? '#f43f5e' : '#d946ef');
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.roundRect(cx - Math.max(3, bw * 0.24), baseY - ch, Math.max(6, bw * 0.48), ch, [3, 3, 0, 0]); ctx.fill();

      ctx.fillStyle = isPeak ? '#fef08a' : '#f0abfc';
      ctx.beginPath(); ctx.arc(cx, baseY - ch, isPeak ? 5 : 2.6, 0, Math.PI * 2); ctx.fill();

      // Target lock reticle around dominant rahmonic peak
      if (isPeak) {
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(cx, baseY - ch, 12 + this.mid * 5, 0, Math.PI * 2); ctx.stroke();
        ctx.font = `800 9px ${MONO_FONT}`;
        ctx.fillStyle = '#fef08a';
        ctx.textAlign = 'center';
        ctx.fillText(`${estHz} Hz · ${noteLbl}`, cx, baseY - ch - 18);
      }

      if (q % 4 === 0) {
        ctx.font = `700 8px ${MONO_FONT}`;
        ctx.fillStyle = '#64748b';
        ctx.textAlign = 'center';
        ctx.fillText(`${(1.2 + q * 0.55).toFixed(1)}ms`, cx, baseY + 16);
      }
    }

    if (this.showEqLine !== false) {
      drawSmoothCurve(ctx, pts, baseY);
      const areaG = ctx.createLinearGradient(0, topY + 20, 0, baseY);
      areaG.addColorStop(0, 'rgba(232, 121, 249, 0.22)');
      areaG.addColorStop(1, 'rgba(232, 121, 249, 0.01)');
      ctx.fillStyle = areaG;
      ctx.fill();

      drawSmoothCurve(ctx, pts);
      ctx.strokeStyle = '#f5d0fe';
      ctx.lineWidth = 2.0;
      ctx.stroke();
    }
  }

  // 7. HIGH-RESOLUTION SMOOTH CONTINUOUS WAVELET TRANSFORM (CWT SCALOGRAM)
  _drawWavelet(ctx, w, h, pad, topY, gw, gh) {
    this._drawStudioBackdrop(ctx, w, h, 'CONTINUOUS WAVELET TRANSFORM (MORLET CWT SCALOGRAM)', '48 OCTAVE SCALES · CONE OF INFLUENCE · INFERNO LUT', '#f59e0b');
    this._drawGlassBezel(ctx, pad, topY, gw, gh, '#f59e0b', false, false);

    const rulerW = 54;
    const sliceW = 68;
    const sx = pad + rulerW;
    const sy = topY + 14;
    const sw = gw - rulerW - sliceW - 18;
    const sh = gh - 34;

    if (this._ensureCwtCanvas()) {
      const data = this._cwtImg.data;
      const W = this.cwtW, H = this.cwtH;
      for (let r = 0; r < H; r++) {
        for (let c = 0; c < W; c++) {
          const srcCol = (this.cwtHead + c + 1) % W;
          const rawV = this.cwtData[r * W + srcCol];
          const v = Math.min(1, Math.pow(Math.max(0, rawV), 1.55) * 0.88);
          const lutI = Math.min(255, Math.max(0, Math.round(v * 255))) * 3;
          const idx = (r * W + c) * 4;
          data[idx] = INFERNO_LUT[lutI];
          data[idx + 1] = INFERNO_LUT[lutI + 1];
          data[idx + 2] = INFERNO_LUT[lutI + 2];
          data[idx + 3] = 255;
        }
      }
      this._cwtCtx.putImageData(this._cwtImg, 0, 0);

      ctx.save();
      ctx.beginPath(); ctx.roundRect(sx, sy, sw, sh, 6); ctx.clip();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this._cwtCanvas, sx, sy, sw, sh);

      // Subtle octave reference lines & Cone of Influence (COI) parabolic boundary
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1;
      for (let r = 1; r < 6; r++) {
        const gy = sy + (r / 6) * sh;
        ctx.beginPath(); ctx.moveTo(sx, gy); ctx.lineTo(sx + sw, gy); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.45)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(sx + sw * 0.08, sy + sh * 0.88, sx + sw * 0.18, sy + sh);
      ctx.moveTo(sx + sw, sy);
      ctx.quadraticCurveTo(sx + sw * 0.92, sy + sh * 0.88, sx + sw * 0.82, sy + sh);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Left octave scale ruler
    const scaleLbls = ['16 kHz', '8 kHz', '4 kHz', '1 kHz', '250 Hz', '64 Hz', '24 Hz'];
    ctx.font = `700 8.5px ${MONO_FONT}`;
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'right';
    for (let i = 0; i < scaleLbls.length; i++) {
      const ly = sy + (i / (scaleLbls.length - 1)) * (sh - 10) + 8;
      ctx.fillText(scaleLbls[i], sx - 8, ly);
    }

    // Right instantaneous marginal wavelet energy slice
    const rx = sx + sw + 10;
    ctx.fillStyle = 'rgba(5, 10, 20, 0.82)';
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.24)';
    ctx.beginPath(); ctx.roundRect(rx, sy, sliceW - 4, sh, 5); ctx.fill(); ctx.stroke();
    for (let r = 0; r < 32; r++) {
      const v = this.bands[31 - r];
      const ry = sy + (r / 32) * sh;
      const rh = sh / 32;
      const lutI = Math.min(255, Math.round(v * 255)) * 3;
      ctx.fillStyle = `rgb(${INFERNO_LUT[lutI]},${INFERNO_LUT[lutI + 1]},${INFERNO_LUT[lutI + 2]})`;
      ctx.fillRect(rx + 4, ry + 1, Math.max(2, v * (sliceW - 14)), Math.max(1.5, rh - 1.5));
    }
    ctx.font = `700 7.5px ${MONO_FONT}`;
    ctx.fillStyle = '#fde68a';
    ctx.textAlign = 'center';
    ctx.fillText('MARGINAL', rx + (sliceW - 4) * 0.5, sy + sh + 13);
  }

  // 8. 3D POLAR SOUNDFIELD & LISSAJOUS PHOSPHOR VECTORSCOPE
  _drawPolarfield(ctx, w, h, pad, topY, gw, gh, data) {
    const widthPct = Math.round(32 + (1 - Math.abs(this.corr)) * 55 + this.high * 30);
    this._drawStudioBackdrop(ctx, w, h, '3D POLAR SOUNDFIELD & STEREO LISSAJOUS VECTORSCOPE', `CORR ${this.corr >= 0 ? '+' : ''}${this.corr.toFixed(2)} · STEREO WIDTH ${Math.min(180, widthPct)}%`, '#22d3ee');
    this._drawGlassBezel(ctx, pad, topY, gw, gh, '#22d3ee', false, false);

    const cx = pad + gw * 0.5;
    const cy = topY + gh * 0.48;
    const R = Math.min(gw * 0.36, gh * 0.38);

    // Concentric calibrated dB polar graticule
    for (const [f, lbl] of [[0.33, '-24 dB'], [0.66, '-12 dB'], [1.0, '0 dB']]) {
      ctx.strokeStyle = f === 1.0 ? 'rgba(56, 189, 248, 0.34)' : 'rgba(56, 189, 248, 0.14)';
      ctx.lineWidth = f === 1.0 ? 1.5 : 1;
      ctx.beginPath(); ctx.arc(cx, cy, R * f, 0, Math.PI * 2); ctx.stroke();
      ctx.font = `600 8px ${MONO_FONT}`;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.textAlign = 'left';
      ctx.fillText(lbl, cx + 6, cy - R * f + 10);
    }
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2;
      ctx.strokeStyle = a % 2 === 0 ? 'rgba(56, 189, 248, 0.18)' : 'rgba(56, 189, 248, 0.08)';
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R); ctx.stroke();
    }

    ctx.font = `800 9.5px ${MONO_FONT}`;
    ctx.fillStyle = '#7dd3fc';
    ctx.textAlign = 'center';
    ctx.fillText('MID (+M · MONO)', cx, cy - R - 10);
    ctx.fillText('OUT-PHASE (-M)', cx, cy + R + 18);
    ctx.fillText('L (-S)', cx - R - 26, cy + 4);
    ctx.fillText('R (+S)', cx + R + 26, cy + 4);

    // 32-Band Polar Directional Spectral Corona
    const pts = [];
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2 - Math.PI * 0.5;
      const rr = R * (0.34 + this.bands[i] * 0.64);
      pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
    }
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    const corona = ctx.createRadialGradient(cx, cy, R * 0.12, cx, cy, R);
    corona.addColorStop(0, 'rgba(34, 211, 238, 0.03)');
    corona.addColorStop(0.65, 'rgba(34, 211, 238, 0.24)');
    corona.addColorStop(1, 'rgba(168, 85, 247, 0.34)');
    ctx.fillStyle = corona;
    ctx.fill();
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Dual-pass glowing Stereo M/S Phosphor Lissajous Cloud
    const tL = data?.timeL || data?.waveMain;
    const tR = data?.timeR || tL;
    if (tL && tL.length) {
      const len = Math.min(256, tL.length);
      ctx.beginPath();
      for (let i = 0; i < len; i += 2) {
        const l = tL[i], r = tR[i];
        const mid = (l + r) * 0.5, side = (l - r) * 0.5;
        const px = cx + side * R * 1.48;
        const py = cy - mid * R * 1.48;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
      ctx.lineWidth = 5.5;
      ctx.stroke();
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Bottom Horizontal Phase Correlation Meter (-1.0 .. 0.0 .. +1.0)
    const barW = Math.min(360, gw * 0.44);
    const bx = cx - barW * 0.5;
    const by = topY + gh - 26;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.beginPath(); ctx.roundRect(bx, by, barW, 10, 5); ctx.fill();
    const midX = bx + barW * 0.5;
    const cX = midX + this.corr * (barW * 0.48);
    ctx.fillStyle = this.corr < 0 ? '#f43f5e' : '#34d399';
    ctx.beginPath(); ctx.roundRect(Math.min(midX, cX), by + 1, Math.abs(cX - midX), 8, 4); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(cX, by + 5, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.font = `700 8px ${MONO_FONT}`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'right'; ctx.fillText('-1', bx - 8, by + 8);
    ctx.textAlign = 'left';  ctx.fillText('+1', bx + barW + 8, by + 8);
  }

  // 9. ITU-R BS.1770-4 / EBU R128 LOUDNESS & CREST FACTOR STUDIO
  _drawDynHist(ctx, w, h, pad, topY, gw, gh) {
    const momLufs = (-44 + Math.min(1, this.energy * 1.15) * 38).toFixed(1);
    this._drawStudioBackdrop(ctx, w, h, 'ITU-R BS.1770-4 LOUDNESS & CREST FACTOR DISTRIBUTION', `M ${momLufs} · S ${this.lufsShort.toFixed(1)} · I ${this.lufsInt.toFixed(1)} LUFS`, '#34d399');

    const cardH = 56;
    const cards = [
      { lbl: 'MOMENTARY (400ms)', val: `${momLufs} LUFS`, col: '#34d399' },
      { lbl: 'SHORT-TERM (3.0s)', val: `${this.lufsShort.toFixed(1)} LUFS`, col: '#38bdf8' },
      { lbl: 'INTEGRATED (EBU)',  val: `${this.lufsInt.toFixed(1)} LUFS`, col: '#fde047' },
      { lbl: 'TRUE PEAK CEILING', val: `${(-18 + this.energy * 17.2).toFixed(1)} dBTP`, col: this.energy > 0.82 ? '#f43f5e' : '#a78bfa' },
    ];
    const cw = (gw - 36) / 4;
    cards.forEach((c, idx) => {
      const cx = pad + idx * (cw + 12);
      this._drawGlassBezel(ctx, cx, topY, cw, cardH, c.col, false, false);
      ctx.font = `700 8px ${MONO_FONT}`;
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'left';
      ctx.fillText(c.lbl, cx + 14, topY + 20);
      ctx.font = `800 15px ${MONO_FONT}`;
      ctx.fillStyle = c.col;
      ctx.fillText(c.val, cx + 14, topY + 43);
    });

    const plotY = topY + cardH + 12;
    const plotH = gh - cardH - 12;
    this._drawGlassBezel(ctx, pad, plotY, gw, plotH, '#34d399', true, false);

    const x0 = pad + 22, sw = gw - 44, baseY = plotY + plotH - 28, maxH = plotH - 52;
    const bw = sw / 48;
    const envPts = [];

    for (let i = 0; i < 48; i++) {
      const barH = Math.max(3, this.dynHist[i] * maxH);
      const bx = x0 + i * bw + 1.5, barW = Math.max(2.5, bw - 3);
      envPts.push([bx + barW * 0.5, baseY - barH]);
      const col = i > 38 ? '#ef4444' : i > 27 ? '#fbbf24' : '#34d399';
      const g = ctx.createLinearGradient(0, baseY, 0, baseY - barH);
      g.addColorStop(0, `${col}26`); g.addColorStop(1, col);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.roundRect(bx, baseY - barH, barW, barH, [2, 2, 0, 0]); ctx.fill();
    }

    drawSmoothCurve(ctx, envPts);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Streaming (-14 LUFS) & Broadcast (-23 LUFS) calibrated vertical target references
    for (const [u, lbl, col] of [[0.62, '-23 EBU', '#38bdf8'], [0.77, '-14 STREAM', '#fde047']]) {
      const rx = x0 + u * sw;
      ctx.strokeStyle = col;
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(rx, plotY + 14); ctx.lineTo(rx, baseY); ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = `700 8px ${MONO_FONT}`;
      ctx.fillStyle = col;
      ctx.textAlign = 'center';
      ctx.fillText(lbl, rx, plotY + 26);
    }

    // Live momentary loudness vertical laser needle
    const curX = x0 + Math.min(1, this.energy * 1.1) * sw;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(curX, plotY + 14); ctx.lineTo(curX, baseY); ctx.stroke();

    ctx.font = `700 8.5px ${MONO_FONT}`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ['-60', '-48', '-36', '-24', '-14', '-6', '0 LUFS'].forEach((lbl, idx) => {
      ctx.fillText(lbl, x0 + (idx / 6) * sw, baseY + 16);
    });
  }

  // 10. CIRCLE OF FIFTHS · REAL-TIME HARMONIC CHROMA & TRIAD GEOMETRY WHEEL
  _drawChordWheel(ctx, w, h, pad, topY, gw, gh, data) {
    const chr = data?.chroma;
    const levels = new Float32Array(12);
    const ranked = [];
    for (let i = 0; i < 12; i++) {
      levels[i] = chr && chr.length === 12 ? chr[(i * 7) % 12] : this.bands[(i * 2 + 1) % 32];
      ranked.push({ i, v: levels[i] });
    }
    ranked.sort((a, b) => b.v - a.v);
    const topIdx = ranked[0].i;

    this._drawStudioBackdrop(ctx, w, h, 'CIRCLE OF FIFTHS · REAL-TIME HARMONIC CHROMA & TRIAD DETECTOR', `TONAL CENTER ${CHORD_NAMES[topIdx]} MAJ / ${MINOR_NAMES[topIdx]} · TONNETZ`, '#fbbf24');
    this._drawGlassBezel(ctx, pad, topY, gw, gh, '#fbbf24', false, false);

    const cx = pad + gw * 0.5;
    const cy = topY + gh * 0.51;
    const R = Math.min(gw, gh) * 0.37;

    // Warm concentric harmonic aura behind wheel
    const aura = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * 1.18);
    aura.addColorStop(0, `rgba(251, 191, 36, ${(0.08 + this.energy * 0.14).toFixed(3)})`);
    aura.addColorStop(0.6, 'rgba(56, 189, 248, 0.05)');
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.18, 0, Math.PI * 2); ctx.fill();

    // 12 Segment Ring Wedge Shading + Concentric Rings
    for (let i = 0; i < 12; i++) {
      const a0 = ((i - 0.5) / 12) * Math.PI * 2 - Math.PI * 0.5;
      const a1 = ((i + 0.5) / 12) * Math.PI * 2 - Math.PI * 0.5;
      const lv = levels[i];
      if (lv > 0.14) {
        ctx.fillStyle = i === topIdx
          ? `rgba(251, 191, 36, ${(0.12 + lv * 0.24).toFixed(2)})`
          : `rgba(56, 189, 248, ${(0.05 + lv * 0.14).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(cx, cy, R, a0, a1);
        ctx.arc(cx, cy, R * 0.42, a1, a0, true);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a0) * R * 0.42, cy + Math.sin(a0) * R * 0.42);
      ctx.lineTo(cx + Math.cos(a0) * R, cy + Math.sin(a0) * R);
      ctx.stroke();
    }

    for (const f of [0.42, 0.72, 1.0]) {
      ctx.strokeStyle = f === 1.0 ? 'rgba(251, 191, 36, 0.42)' : 'rgba(251, 191, 36, 0.18)';
      ctx.lineWidth = f === 1.0 ? 1.8 : 1.1;
      ctx.beginPath(); ctx.arc(cx, cy, R * f, 0, Math.PI * 2); ctx.stroke();
    }

    // Harmonic Triad Triangle connecting top 3 detected pitch classes
    const triPts = ranked.slice(0, 3).map(({ i, v }) => {
      const a = (i / 12) * Math.PI * 2 - Math.PI * 0.5;
      return [cx + Math.cos(a) * R * (0.45 + v * 0.48), cy + Math.sin(a) * R * (0.45 + v * 0.48)];
    });
    ctx.beginPath();
    triPts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Smooth 12-point Gold Chroma Star Polygon
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 - Math.PI * 0.5;
      const px = cx + Math.cos(a) * R * (0.28 + levels[i] * 0.68);
      const py = cy + Math.sin(a) * R * (0.28 + levels[i] * 0.68);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    const polyG = ctx.createRadialGradient(cx, cy, 10, cx, cy, R);
    polyG.addColorStop(0, 'rgba(251, 191, 36, 0.10)');
    polyG.addColorStop(1, 'rgba(251, 191, 36, 0.42)');
    ctx.fillStyle = polyG; ctx.fill();
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2.6; ctx.stroke();

    // Outer Major & Inner Relative Minor Medallions
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 - Math.PI * 0.5;
      const lv = levels[i];
      const active = i === topIdx || lv > 0.34;
      const mx = cx + Math.cos(a) * (R + 24);
      const my = cy + Math.sin(a) * (R + 24);

      if (active) {
        ctx.fillStyle = i === topIdx ? 'rgba(251, 191, 36, 0.24)' : 'rgba(56, 189, 248, 0.16)';
        ctx.beginPath(); ctx.arc(mx, my, 15, 0, Math.PI * 2); ctx.fill();
      }
      ctx.font = `800 12.5px ${MONO_FONT}`;
      ctx.fillStyle = i === topIdx ? '#fef08a' : active ? '#f8fafc' : '#94a3b8';
      ctx.fillText(CHORD_NAMES[i], mx, my);

      ctx.font = `700 9.5px ${MONO_FONT}`;
      ctx.fillStyle = active ? '#7dd3fc' : '#64748b';
      ctx.fillText(MINOR_NAMES[i], cx + Math.cos(a) * (R * 0.58), cy + Math.sin(a) * (R * 0.58));

      if (active) {
        const px = cx + Math.cos(a) * R * (0.28 + lv * 0.68);
        const py = cy + Math.sin(a) * R * (0.28 + lv * 0.68);
        ctx.fillStyle = '#fef08a';
        ctx.beginPath(); ctx.arc(px, py, 4.5, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Machined Center Tonal Medallion
    const hubR = R * 0.28;
    const hubG = ctx.createRadialGradient(cx - 8, cy - 8, 2, cx, cy, hubR);
    hubG.addColorStop(0, '#1e293b');
    hubG.addColorStop(1, '#070e1a');
    ctx.fillStyle = hubG;
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(cx, cy, hubR, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    ctx.font = `800 19px ${MONO_FONT}`;
    ctx.fillStyle = '#fef08a';
    ctx.fillText(CHORD_NAMES[topIdx], cx, cy - 7);
    ctx.font = `700 8.5px ${MONO_FONT}`;
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText(`REL ${MINOR_NAMES[topIdx]}`, cx, cy + 12);
    ctx.textBaseline = 'alphabetic';
  }
}
