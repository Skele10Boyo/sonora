// Sonora — Broadcast Loudness Radar & Dual-Channel Transfer/Coherence Lab Suite
// Stage 1 caches machined dark-slate bezels & calibrated graticules via deckPlateCache;
// Stage 2 renders crisp Uint32Array ImageData LUT rasters and zero-NaN vector traces.

import { deckPlateCache, resolveCanvasDpr } from './deck-plate-cache.js';
import { evaluateAutoEqMagnitudeDb } from './autoeq-parser.js';

const MONO = "'JetBrains Mono', 'IBM Plex Mono', ui-monospace, monospace";
const SANS = "'Plus Jakarta Sans', 'Manrope', system-ui, sans-serif";

const TF_BANDS = 120;
const TF_FFT_N = 2048;
const TF_FFT_BINS = 1024;
const TF_TWELFTH_LO = Math.pow(2, -1 / 24);
const TF_TWELFTH_HI = Math.pow(2, 1 / 24);
const TF_TICKS = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
const TF_TICK_LBLS = ['20', '50', '100', '200', '500', '1k', '2k', '5k', '10k', '20k'];
const EQ_CENTER_FREQS = [60, 230, 910, 3600, 12000];
const EQ_DEFAULT_QS = [0.7, 1.0, 1.1, 1.0, 0.7];
const EQ_DEFAULT_TYPES = ['lowshelf', 'peaking', 'peaking', 'peaking', 'highshelf'];
const ISO_FREQS_10 = [31.25, 62.5, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

const RADAR_RES = 384;
const RADAR_SECTORS = 120;
const GONI_RES = 256;

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x01020304]).buffer)[0] === 4;
function packRGBA32(r, g, b, a = 255) {
  return IS_LITTLE_ENDIAN
    ? (((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0
    : (((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | (a & 255)) >>> 0;
}

function buildLut(stops, transparentZero = true) {
  const out = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    if (transparentZero && i === 0) { out[0] = 0; continue; }
    const t = i / 255;
    let s0 = stops[0];
    let s1 = stops[stops.length - 1];
    for (let k = 0; k < stops.length - 1; k++) {
      if (t >= stops[k][0] && t <= stops[k + 1][0]) {
        s0 = stops[k];
        s1 = stops[k + 1];
        break;
      }
    }
    const u = s1[0] > s0[0] ? (t - s0[0]) / (s1[0] - s0[0]) : 0;
    const r = Math.round(s0[1] + (s1[1] - s0[1]) * u);
    const g = Math.round(s0[2] + (s1[2] - s0[2]) * u);
    const b = Math.round(s0[3] + (s1[3] - s0[3]) * u);
    const a = Math.round(s0[4] + (s1[4] - s0[4]) * u);
    out[i] = packRGBA32(r, g, b, a);
  }
  return out;
}

// BS.1770-4 / EBU R128 loudness LUT (-48 LUFS -> -4 LUFS: cobalt -> teal -> emerald -> amber -> crimson)
const RADAR_LUT = buildLut([
  [0.00, 12,  34,  92,  0],
  [0.08, 22,  68,  168, 175],
  [0.42, 20,  156, 210, 215],
  [0.64, 34,  204, 118, 232],
  [0.78, 245, 178, 32,  245],
  [0.92, 239, 68,  68,  252],
  [1.00, 255, 226, 220, 255],
], true);

// Cyan/emerald phosphor Lissajous goniometer LUT
const GONI_LUT = buildLut([
  [0.00, 0,   0,   0,   0],
  [0.06, 10,  96,  112, 138],
  [0.28, 34,  214, 198, 218],
  [0.62, 56,  246, 162, 244],
  [0.88, 196, 255, 226, 252],
  [1.00, 255, 255, 244, 255],
], true);

function fin(v, fb = 0) {
  return Number.isFinite(v) ? v : fb;
}

function clamp(v, lo, hi) {
  const n = Number.isFinite(v) ? v : lo;
  return n < lo ? lo : n > hi ? hi : n;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
  }
}

function createPixelSurface(w, h) {
  try {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      const img = ctx && typeof ctx.createImageData === 'function' ? ctx.createImageData(w, h) : null;
      const u32 = img ? new Uint32Array(img.data.buffer) : null;
      return { canvas: c, ctx, img, u32 };
    }
    if (typeof OffscreenCanvas !== 'undefined') {
      const c = new OffscreenCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx && typeof ctx.createImageData === 'function' ? ctx.createImageData(w, h) : null;
      const u32 = img ? new Uint32Array(img.data.buffer) : null;
      return { canvas: c, ctx, img, u32 };
    }
  } catch { /* headless fallback */ }
  return null;
}

function plotPersistenceLine(buf, w, h, x0, y0, x1, y1, val) {
  if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(x1) || !Number.isFinite(y1)) return;
  const ix0 = Math.round(x0);
  const iy0 = Math.round(y0);
  const ix1 = Math.round(x1);
  const iy1 = Math.round(y1);
  const dx = ix1 - ix0;
  const dy = iy1 - iy0;
  const steps = Math.min(256, Math.max(Math.abs(dx), Math.abs(dy)));
  if (steps === 0) {
    if (ix0 >= 0 && ix0 < w && iy0 >= 0 && iy0 < h) {
      const idx = iy0 * w + ix0;
      const nv = buf[idx] + val;
      buf[idx] = nv > 1 ? 1 : nv;
    }
    return;
  }
  const inv = 1 / steps;
  let fx = ix0;
  let fy = iy0;
  const sx = dx * inv;
  const sy = dy * inv;
  for (let s = 0; s <= steps; s++) {
    const px = fx | 0;
    const py = fy | 0;
    if (px >= 0 && px < w && py >= 0 && py < h) {
      const idx = py * w + px;
      const nv = buf[idx] + val;
      buf[idx] = nv > 1 ? 1 : nv;
    }
    fx += sx;
    fy += sy;
  }
}

function writeRbjCoeffs(out, offset, type, freqHz, qVal, gainDb, sampleRate) {
  const sr = Math.max(8000, sampleRate || 48000);
  const f0 = clamp(Number(freqHz) || 1000, 10, sr * 0.485);
  const Q = clamp(Number(qVal) || 0.7071, 0.15, 18.0);
  const db = Number.isFinite(Number(gainDb)) ? Number(gainDb) : 0;
  if (Math.abs(db) <= 1e-4) {
    out[offset] = 1;
    out[offset + 1] = 0;
    out[offset + 2] = 0;
    out[offset + 3] = 0;
    out[offset + 4] = 0;
    return false;
  }
  const A = Math.pow(10, db / 40);
  const w0 = (2 * Math.PI * f0) / sr;
  const cosw = Math.cos(w0);
  const sinw = Math.sin(w0);
  const alpha = sinw / (2 * Q);

  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
  if (type === 'lowshelf') {
    const t = 2 * Math.sqrt(A) * alpha;
    b0 = A * ((A + 1) - (A - 1) * cosw + t);
    b1 = 2 * A * ((A - 1) - (A + 1) * cosw);
    b2 = A * ((A + 1) - (A - 1) * cosw - t);
    a0 = (A + 1) + (A - 1) * cosw + t;
    a1 = -2 * ((A - 1) + (A + 1) * cosw);
    a2 = (A + 1) + (A - 1) * cosw - t;
  } else if (type === 'highshelf') {
    const t = 2 * Math.sqrt(A) * alpha;
    b0 = A * ((A + 1) + (A - 1) * cosw + t);
    b1 = -2 * A * ((A - 1) + (A + 1) * cosw);
    b2 = A * ((A + 1) + (A - 1) * cosw - t);
    a0 = (A + 1) - (A - 1) * cosw + t;
    a1 = 2 * ((A - 1) - (A + 1) * cosw);
    a2 = (A + 1) - (A - 1) * cosw - t;
  } else {
    b0 = 1 + alpha * A;
    b1 = -2 * cosw;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cosw;
    a2 = 1 - alpha / A;
  }
  const invA0 = 1 / a0;
  out[offset] = b0 * invA0;
  out[offset + 1] = b1 * invA0;
  out[offset + 2] = b2 * invA0;
  out[offset + 3] = a1 * invA0;
  out[offset + 4] = a2 * invA0;
  return true;
}

export class LabR128Suite {
  constructor() {
    this.dspState = null;
    this.showEqLine = true;
    this.isLight = false;
    this.themeId = 'dark';
    this._time = 0;
    this._dt = 0.01667;
    this._hintCtx = null;
    this._hintDpr = 0;
    this._plateIds = new Set();

    // 120 pre-allocated log-spaced 1/12-octave centers (20 Hz .. 20 kHz)
    this._tfFreqs = new Float32Array(TF_BANDS);
    this._tfU = new Float32Array(TF_BANDS);
    const minL = Math.log10(20);
    const maxL = Math.log10(20000);
    for (let i = 0; i < TF_BANDS; i++) {
      const u = i / (TF_BANDS - 1);
      this._tfU[i] = u;
      this._tfFreqs[i] = Math.pow(10, minL + u * (maxL - minL));
    }
    this._tfMagDb = new Float32Array(TF_BANDS);
    this._tfAnaDb = new Float32Array(TF_BANDS);
    this._tfPhaseDeg = new Float32Array(TF_BANDS);
    this._tfCoh = new Float32Array(TF_BANDS);
    this._tfVar = new Float32Array(TF_BANDS);
    this._tfCoh.fill(0.96);

    // Pre-allocated zero-GC 2048-point Hann-windowed radix-2 FFT + Welch cross-spectrum buffers
    this._fftRev = new Uint32Array(TF_FFT_N);
    for (let i = 0; i < TF_FFT_N; i++) {
      let x = i;
      let r = 0;
      for (let b = 0; b < 11; b++) {
        r = (r << 1) | (x & 1);
        x >>>= 1;
      }
      this._fftRev[i] = r;
    }
    this._fftCos = new Float64Array(TF_FFT_BINS);
    this._fftSin = new Float64Array(TF_FFT_BINS);
    for (let i = 0; i < TF_FFT_BINS; i++) {
      const ang = (-2 * Math.PI * i) / TF_FFT_N;
      this._fftCos[i] = Math.cos(ang);
      this._fftSin[i] = Math.sin(ang);
    }
    this._hannWin = new Float32Array(TF_FFT_N);
    this._hannLen = 0;
    this._fftReX = new Float64Array(TF_FFT_N);
    this._fftImX = new Float64Array(TF_FFT_N);
    this._fftReY = new Float64Array(TF_FFT_N);
    this._fftImY = new Float64Array(TF_FFT_N);
    this._welchGxx = new Float64Array(TF_FFT_BINS);
    this._welchGyy = new Float64Array(TF_FFT_BINS);
    this._welchGxyRe = new Float64Array(TF_FFT_BINS);
    this._welchGxyIm = new Float64Array(TF_FFT_BINS);
    this._welchFrames = 0;
    this._lastMasterBypass = false;
    this._lastLookahead = -1;
    this._anaCoeffs = new Float64Array(32 * 5);

    // R128 Radar (384x384 Uint32Array ImageData + precomputed polar lookup tables)
    this._radarRing = new Float32Array(RADAR_SECTORS);
    this._radarRing.fill(-60);
    this._radarCursor = 0;
    this._radarAcc = 0;
    this._sweepAngle = 0;
    this._radarSurf = null;
    this._radarSectorLut = null;
    this._radarRadLut = null;

    // Lissajous Goniometer (256x256 Uint32Array ImageData)
    this._goniHist = new Float32Array(GONI_RES * GONI_RES);
    this._goniSurf = null;

    // Correlation dip hold & smoothed telemetry
    this._corrSmooth = 1;
    this._corrDip = 1;
    this._corrDipHold = 0;
    this._lufsMSmooth = -60;
    this._lufsSSmooth = -60;
    this._lufsISmooth = -60;
    this._lraSmooth = 0;
    this._tpSmooth = -60;
    this._crestSmooth = 0;
  }

  setDspState(state) {
    this.dspState = state || null;
  }

  setTheme(isLight, themeId = '') {
    this.isLight = !!isLight;
    this.themeId = themeId || (this.isLight ? 'light' : 'dark');
  }

  setShowControls() {
    // Instrument suites keep controls fixed on the bezel plate
  }

  reset() {
    this._tfMagDb.fill(0);
    this._tfAnaDb.fill(0);
    this._tfPhaseDeg.fill(0);
    this._tfCoh.fill(0.96);
    this._tfVar.fill(0);
    this._welchGxx.fill(0);
    this._welchGyy.fill(0);
    this._welchGxyRe.fill(0);
    this._welchGxyIm.fill(0);
    this._welchFrames = 0;
    this._lastMasterBypass = false;
    this._lastLookahead = -1;
    this._radarRing.fill(-60);
    this._radarCursor = 0;
    this._radarAcc = 0;
    this._sweepAngle = 0;
    this._goniHist.fill(0);
    this._corrSmooth = 1;
    this._corrDip = 1;
    this._corrDipHold = 0;
  }

  releaseCaches() {
    for (const id of this._plateIds) deckPlateCache.invalidate(id);
    this._plateIds.clear();
    this._radarSurf = null;
    this._goniSurf = null;
  }

  _resolveDpr(ctx, w, h) {
    if (this._hintCtx === ctx && this._hintDpr > 0 && ctx.canvas) {
      if (ctx.canvas.width === Math.floor(w * this._hintDpr) && ctx.canvas.height === Math.floor(h * this._hintDpr)) {
        return this._hintDpr;
      }
    }
    return resolveCanvasDpr(ctx);
  }

  _ensureRadarLuts() {
    if (this._radarSectorLut && this._radarRadLut) return;
    const total = RADAR_RES * RADAR_RES;
    const sec = new Int16Array(total);
    const rad = new Float32Array(total);
    const half = (RADAR_RES - 1) * 0.5;
    const invHalf = 1 / half;
    for (let y = 0; y < RADAR_RES; y++) {
      const ny = (y - half) * invHalf;
      for (let x = 0; x < RADAR_RES; x++) {
        const nx = (x - half) * invHalf;
        const r = Math.hypot(nx, ny);
        const idx = y * RADAR_RES + x;
        if (r > 0.995) {
          sec[idx] = -1;
          rad[idx] = 1.5;
        } else {
          // 0 rad at 12 o'clock, advancing clockwise
          let ang = Math.atan2(nx, -ny);
          if (ang < 0) ang += Math.PI * 2;
          sec[idx] = Math.min(RADAR_SECTORS - 1, Math.floor((ang / (Math.PI * 2)) * RADAR_SECTORS));
          rad[idx] = r;
        }
      }
    }
    this._radarSectorLut = sec;
    this._radarRadLut = rad;
  }

  _drawInstrumentShell(ctx, w, h, brand, model, rightTag, accent = '#38bdf8') {
    if (typeof ctx.createRadialGradient === 'function') {
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * 0.1, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
      bg.addColorStop(0, '#121720');
      bg.addColorStop(1, '#05070b');
      ctx.fillStyle = bg;
    } else {
      ctx.fillStyle = '#070a10';
    }
    ctx.fillRect(0, 0, w, h);

    const padX = Math.max(16, Math.min(64, w * 0.025));
    const padY = Math.max(14, Math.min(48, h * 0.032));
    const fw = Math.max(200, w - padX * 2);
    const fh = Math.max(160, h - padY * 2);
    const radius = clamp(Math.min(fw, fh) * 0.012, 10, 20);

    ctx.fillStyle = 'rgba(0,0,0,0.62)';
    drawRoundedRect(ctx, padX - 4, padY + 8, fw + 8, fh + 4, radius + 2);
    ctx.fill();

    if (typeof ctx.createLinearGradient === 'function') {
      const cg = ctx.createLinearGradient(padX, padY, padX, padY + fh);
      cg.addColorStop(0, '#222833');
      cg.addColorStop(1, '#10141c');
      ctx.fillStyle = cg;
    } else {
      ctx.fillStyle = '#181c24';
    }
    drawRoundedRect(ctx, padX, padY, fw, fh, radius);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = clamp(Math.min(fw, fh) * 0.0014, 1.2, 2.6);
    drawRoundedRect(ctx, padX + 1, padY + 1, fw - 2, fh - 2, Math.max(6, radius - 1));
    ctx.stroke();

    // Corner hex rack screws
    const screwOff = clamp(Math.min(fw, fh) * 0.014, 14, 24);
    const screwR = clamp(Math.min(fw, fh) * 0.0045, 4.0, 8.0);
    for (const [bx, by] of [[padX + screwOff, padY + screwOff], [padX + fw - screwOff, padY + screwOff], [padX + screwOff, padY + fh - screwOff], [padX + fw - screwOff, padY + fh - screwOff]]) {
      ctx.fillStyle = '#090b10';
      ctx.beginPath(); ctx.arc(bx, by, screwR, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = clamp(screwR * 0.18, 0.8, 1.6);
      ctx.stroke();
    }

    const topH = clamp(fh * 0.068, 36, 86);
    const headerY = padY + topH * 0.64;
    const brandPx = clamp(Math.min(fw * 0.0115, topH * 0.44), 12, 30);
    const subPx = clamp(Math.min(fw * 0.0086, topH * 0.34), 9.5, 22);
    const headPad = clamp(fw * 0.016, 30, 56);
    ctx.font = `700 ${brandPx}px ${SANS}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e6edf8';
    ctx.fillText(brand, padX + headPad, headerY);
    const brandW = typeof ctx.measureText === 'function' ? ctx.measureText(brand).width : brand.length * brandPx * 0.62;

    ctx.font = `600 ${subPx}px ${MONO}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = accent;
    ctx.fillText(rightTag, padX + fw - headPad, headerY);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#9aaac2';
    ctx.fillText(`·  ${model}`, padX + headPad + brandW + clamp(brandPx * 0.7, 10, 20), headerY);

    const sx = padX + clamp(fw * 0.011, 18, 34);
    const sy = padY + topH + clamp(fh * 0.008, 6, 12);
    const sw = fw - clamp(fw * 0.022, 36, 68);
    const sh = fh - topH - clamp(fh * 0.028, 22, 42);

    ctx.fillStyle = '#05080d';
    drawRoundedRect(ctx, sx - 3, sy - 3, sw + 6, sh + 6, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = clamp(Math.min(fw, fh) * 0.0012, 1.2, 2.2);
    ctx.stroke();

    return { sx, sy, sw, sh, padX, padY, fw, fh };
  }

  _drawGraticule(ctx, x, y, w, h, cols, rows, col = 'rgba(148,163,184,0.14)') {
    ctx.strokeStyle = col;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < cols; i++) {
      const gx = x + (i / cols) * w;
      ctx.moveTo(gx, y); ctx.lineTo(gx, y + h);
    }
    for (let j = 1; j < rows; j++) {
      const gy = y + (j / rows) * h;
      ctx.moveTo(x, gy); ctx.lineTo(x + w, gy);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(148,163,184,0.28)';
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }

  _ensureHannWindow(len) {
    const n = clamp(Math.round(len), 2, TF_FFT_N);
    if (this._hannLen === n) return this._hannWin;
    const win = this._hannWin;
    const scale = (2 * Math.PI) / (n - 1);
    for (let i = 0; i < n; i++) {
      win[i] = 0.5 * (1 - Math.cos(scale * i));
    }
    this._hannLen = n;
    return win;
  }

  _fftForward2048(re, im) {
    const rev = this._fftRev;
    const cos = this._fftCos;
    const sin = this._fftSin;
    for (let i = 0; i < TF_FFT_N; i++) {
      const j = rev[i];
      if (j > i) {
        let tmp = re[i]; re[i] = re[j]; re[j] = tmp;
        tmp = im[i]; im[i] = im[j]; im[j] = tmp;
      }
    }
    for (let size = 2; size <= TF_FFT_N; size <<= 1) {
      const half = size >> 1;
      const step = TF_FFT_N / size;
      for (let start = 0; start < TF_FFT_N; start += size) {
        for (let i = 0, k = 0; i < half; i++, k += step) {
          const wr = cos[k];
          const wi = sin[k];
          const even = start + i;
          const odd = even + half;
          const ro = re[odd];
          const io = im[odd];
          const tr = wr * ro - wi * io;
          const ti = wr * io + wi * ro;
          re[odd] = re[even] - tr;
          im[odd] = im[even] - ti;
          re[even] += tr;
          im[even] += ti;
        }
      }
    }
  }

  _integrateLinearPower(dbArr, len, hz, nyq) {
    const fLo = hz * TF_TWELFTH_LO;
    const fHi = hz * TF_TWELFTH_HI;
    const binLo = (fLo / nyq) * len;
    const binHi = (fHi / nyq) * len;
    const loInt = Math.max(1, Math.ceil(binLo));
    const hiInt = Math.min(len - 1, Math.floor(binHi));
    if (hz >= 400 && hiInt > loInt) {
      let sumPow = 0;
      let cnt = 0;
      for (let k = loInt; k <= hiInt; k++) {
        const db = dbArr[k];
        if (Number.isFinite(db)) {
          sumPow += Math.pow(10, clamp(db, -140, 24) * 0.1);
          cnt++;
        }
      }
      return cnt > 0 ? sumPow / cnt : 0;
    }
    const fBin = clamp((hz / nyq) * len, 1, len - 1.0001);
    const b0 = Math.max(1, Math.min(len - 2, Math.floor(fBin)));
    const b1 = b0 + 1;
    const f0 = Math.max(1, (b0 * nyq) / len);
    const f1 = Math.max(f0 + 1e-6, (b1 * nyq) / len);
    const t = clamp((Math.log(Math.max(1, hz)) - Math.log(f0)) / (Math.log(f1) - Math.log(f0)), 0, 1);
    const d0 = Number.isFinite(dbArr[b0]) ? clamp(dbArr[b0], -140, 24) : -140;
    const d1 = Number.isFinite(dbArr[b1]) ? clamp(dbArr[b1], -140, 24) : d0;
    const p0 = Math.pow(10, d0 * 0.1);
    const p1 = Math.pow(10, d1 * 0.1);
    return p0 + (p1 - p0) * t;
  }

  _integrateLinearSpec(linArr, len, hz, nyq) {
    const fLo = hz * TF_TWELFTH_LO;
    const fHi = hz * TF_TWELFTH_HI;
    const binLo = (fLo / nyq) * len;
    const binHi = (fHi / nyq) * len;
    const loInt = Math.max(1, Math.ceil(binLo));
    const hiInt = Math.min(len - 1, Math.floor(binHi));
    if (hz >= 400 && hiInt > loInt) {
      let sum = 0;
      let cnt = 0;
      for (let k = loInt; k <= hiInt; k++) {
        const v = Math.max(1e-5, fin(linArr[k], 0));
        sum += v * v;
        cnt++;
      }
      return cnt > 0 ? sum / cnt : 0;
    }
    const fBin = clamp((hz / nyq) * len, 1, len - 1.0001);
    const b0 = Math.max(1, Math.min(len - 2, Math.floor(fBin)));
    const b1 = b0 + 1;
    const f0 = Math.max(1, (b0 * nyq) / len);
    const f1 = Math.max(f0 + 1e-6, (b1 * nyq) / len);
    const t = clamp((Math.log(Math.max(1, hz)) - Math.log(f0)) / (Math.log(f1) - Math.log(f0)), 0, 1);
    const v0 = Math.max(1e-5, fin(linArr[b0], 0));
    const v1 = Math.max(1e-5, fin(linArr[b1], 0));
    return v0 * v0 + (v1 * v1 - v0 * v0) * t;
  }

  _compileAnalyticalCoeffs(eqGains, eqFreqs, eqQs, ds, sr) {
    const eqOff = !!(ds?.eqBypass);
    const dbfb = !!(ds?.dbfb);
    const dsee = !!(ds?.dsee);
    const coeffs = this._anaCoeffs;
    let count = 0;

    if (!eqOff) {
      if (Array.isArray(eqGains) || ArrayBuffer.isView(eqGains)) {
        const freqs = eqFreqs || EQ_CENTER_FREQS;
        const qs = eqQs || EQ_DEFAULT_QS;
        for (let k = 0; k < Math.min(5, eqGains.length); k++) {
          const g = fin(eqGains[k], 0);
          if (Math.abs(g) <= 1e-4) continue;
          if (writeRbjCoeffs(coeffs, count * 5, EQ_DEFAULT_TYPES[k], fin(freqs[k], EQ_CENTER_FREQS[k]), fin(qs[k], EQ_DEFAULT_QS[k]), g, sr)) {
            count++;
          }
        }
      }
      const geq10 = ds?.graphicEq10;
      if (Array.isArray(geq10) || ArrayBuffer.isView(geq10)) {
        for (let k = 0; k < Math.min(10, geq10.length); k++) {
          const g = fin(geq10[k], 0);
          if (Math.abs(g) <= 1e-4) continue;
          if (writeRbjCoeffs(coeffs, count * 5, 'peaking', ISO_FREQS_10[k], 1.41421356, g, sr)) {
            count++;
          }
        }
      }
      const peq4 = ds?.parametricEq4;
      if (Array.isArray(peq4)) {
        for (let k = 0; k < Math.min(4, peq4.length); k++) {
          const bd = peq4[k];
          if (!bd) continue;
          const g = fin(bd.gainDb !== undefined ? bd.gainDb : bd.gain, 0);
          if (Math.abs(g) <= 1e-4) continue;
          if (writeRbjCoeffs(coeffs, count * 5, bd.type || 'peaking', fin(bd.freq, 1000), fin(bd.q, 1.0), g, sr)) {
            count++;
          }
        }
      }
    }

    if (dbfb) {
      const dbfbFreq = clamp(fin(ds?.dbfbFreq, 58), 35, 180);
      if (writeRbjCoeffs(coeffs, count * 5, 'peaking', dbfbFreq, 1.15, 5.5, sr)) {
        count++;
      }
    }
    if (dsee) {
      if (writeRbjCoeffs(coeffs, count * 5, 'highshelf', 10500, 0.707, 3.8, sr)) {
        count++;
      }
    }
    return count;
  }

  _evalAnalyticalDbFromCompiled(hz, coeffCount, calProfile, calOff, sr) {
    const f = clamp(hz, 20, Math.min(20000, sr * 0.49));
    const w = (2 * Math.PI * f) / sr;
    const cos1 = Math.cos(w);
    const sin1 = Math.sin(w);
    const cos2 = Math.cos(2 * w);
    const sin2 = Math.sin(2 * w);
    const coeffs = this._anaCoeffs;
    let db = 0;
    for (let c = 0; c < coeffCount; c++) {
      const off = c * 5;
      const b0 = coeffs[off];
      const b1 = coeffs[off + 1];
      const b2 = coeffs[off + 2];
      const a1 = coeffs[off + 3];
      const a2 = coeffs[off + 4];
      const numR = b0 + b1 * cos1 + b2 * cos2;
      const numI = -(b1 * sin1 + b2 * sin2);
      const denR = 1 + a1 * cos1 + a2 * cos2;
      const denI = -(a1 * sin1 + a2 * sin2);
      const magSq = (numR * numR + numI * numI) / Math.max(1e-24, denR * denR + denI * denI);
      db += 10 * Math.log10(Math.max(1e-24, magSq));
    }
    if (!calOff && calProfile && calProfile.ok !== false && Array.isArray(calProfile.filters) && calProfile.filters.length > 0) {
      db += evaluateAutoEqMagnitudeDb(calProfile, f, sr);
    }
    return clamp(db, -18, 18);
  }

  _computeAnalyticalDb(hz, eqGains, eqFreqs, eqQs, ds) {
    if (ds?.masterBypass || ds?.abDry) return 0;
    const sr = clamp(fin(ds?.transferSampleRate ?? ds?.sampleRate, 48000), 8000, 384000);
    const coeffCount = this._compileAnalyticalCoeffs(eqGains, eqFreqs, eqQs, ds, sr);
    const calProfile = ds?.calEqProfile ?? ds?.calProfile ?? ds?.calibrationProfile ?? null;
    const calOff = !!(ds?.calBypass);
    return this._evalAnalyticalDbFromCompiled(hz, coeffCount, calProfile, calOff, sr);
  }

  /* ==========================================================================
     INSTRUMENT 1: Sonora APx Dual-Channel 1/12-Octave Transfer & Coherence
     ========================================================================== */
  _updateTransferData(data, eqGains, eqFreqs, eqQs) {
    const ds = this.dspState || data;
    const mergedDs = ds === data ? ds : {
      ...ds,
      sampleRate: data?.transferSampleRate ?? data?.sampleRate ?? ds?.sampleRate,
      transferSampleRate: data?.transferSampleRate ?? ds?.transferSampleRate,
      masterBypass: data?.masterBypass !== undefined ? data.masterBypass : ds?.masterBypass,
      eqBypass: data?.eqBypass !== undefined ? data.eqBypass : ds?.eqBypass,
      calBypass: data?.calBypass !== undefined ? data.calBypass : ds?.calBypass,
      dbfb: data?.dbfb !== undefined ? data.dbfb : ds?.dbfb,
      dbfbFreq: data?.dbfbFreq !== undefined ? data.dbfbFreq : ds?.dbfbFreq,
      dsee: data?.dsee !== undefined ? data.dsee : ds?.dsee,
      graphicEq10: data?.graphicEq10 || ds?.graphicEq10,
      parametricEq4: data?.parametricEq4 || ds?.parametricEq4,
      calEqProfile: data?.calEqProfile ?? data?.calProfile ?? data?.calibrationProfile ?? ds?.calEqProfile ?? ds?.calProfile ?? ds?.calibrationProfile,
    };
    const masterBypass = Boolean(data?.masterBypass ?? ds?.masterBypass ?? ds?.abDry);
    const sf = masterBypass ? 'off' : String(data?.soundfield ?? ds?.soundfield ?? 'off');
    const sfWet = sf === 'off' || masterBypass
      ? 0
      : clamp(fin(data?.sfMix ?? ds?.sfMix ?? ds?.soundfieldMix, 0.35), 0, 1);
    const sr = clamp(fin(data?.transferSampleRate ?? data?.sampleRate ?? ds?.sampleRate, 48000), 8000, 384000);
    const nyq = sr * 0.5;
    const rawLookahead = data?.transferLookaheadSamples !== undefined
      ? data.transferLookaheadSamples
      : ((data?.masteringWorkletActive ?? ds?.masteringWorkletActive) ? Math.round(sr * 0.0015) : 0);
    const lookaheadSamples = Math.max(0, Math.round(fin(rawLookahead, 0)));

    const preDb = data?.floatDbPre;
    const postDb = data?.floatDbPost ?? data?.floatDbMain;
    const preLin = data?.specPre;
    const postLin = data?.specSmooth;
    const timePre = data?.timePre;
    const timePost = data?.timePost;

    let useLive = false;
    let useDbPairs = false;
    if (preDb && postDb && preDb.length >= 64 && postDb.length >= 64) {
      const checkLen = Math.min(preDb.length, postDb.length);
      const stride = Math.max(1, Math.floor((checkLen - 1) / 64));
      let validCnt = 0;
      for (let i = 1; i < checkLen; i += stride) {
        const a = preDb[i];
        const b = postDb[i];
        if (Number.isFinite(a) && Number.isFinite(b) && a > -85 && b > -85) {
          validCnt++;
          if (validCnt >= 8) break;
        }
      }
      if (validCnt >= 8) {
        useLive = true;
        useDbPairs = true;
      }
    } else if (preLin && postLin && preLin.length >= 64 && postLin.length >= 64) {
      const checkLen = Math.min(preLin.length, postLin.length);
      const stride = Math.max(1, Math.floor((checkLen - 1) / 64));
      let activeCnt = 0;
      for (let i = 1; i < checkLen; i += stride) {
        const a = preLin[i];
        const b = postLin[i];
        if (Number.isFinite(a) && Number.isFinite(b) && a > 0.002 && b > 0.002) {
          activeCnt++;
          if (activeCnt >= 8) break;
        }
      }
      if (activeCnt >= 8) useLive = true;
    }

    // Time-aligned 2048-point Hann-windowed Welch cross-spectrum when pre/post waveforms are present
    let useWelch = false;
    let effectiveShift = 0;
    if (timePre && timePost && timePre.length >= 256 && timePost.length >= 256) {
      const minLen = Math.min(timePre.length, timePost.length);
      effectiveShift = clamp(lookaheadSamples, 0, Math.min(512, minLen - 256));
      const validLen = Math.min(TF_FFT_N, minLen - effectiveShift);
      if (validLen >= 256) {
        let sumX = 0;
        let sumY = 0;
        for (let i = 0; i < validLen; i += 4) {
          const vx = timePre[i];
          const vy = timePost[i + effectiveShift];
          if (Number.isFinite(vx)) sumX += vx * vx;
          if (Number.isFinite(vy)) sumY += vy * vy;
        }
        const checkN = Math.max(1, Math.ceil(validLen / 4));
        if (Math.sqrt(sumX / checkN) > 1e-5 && Math.sqrt(sumY / checkN) > 1e-5) {
          useWelch = true;
          useLive = true;
          if (masterBypass !== this._lastMasterBypass || effectiveShift !== this._lastLookahead) {
            this._welchFrames = 0;
          }
          const win = this._ensureHannWindow(validLen);
          const reX = this._fftReX;
          const imX = this._fftImX;
          const reY = this._fftReY;
          const imY = this._fftImY;
          for (let i = 0; i < validLen; i++) {
            const wv = win[i];
            const xv = Number.isFinite(timePre[i]) ? timePre[i] : 0;
            const yv = Number.isFinite(timePost[i + effectiveShift]) ? timePost[i + effectiveShift] : 0;
            reX[i] = xv * wv;
            imX[i] = 0;
            reY[i] = yv * wv;
            imY[i] = 0;
          }
          for (let i = validLen; i < TF_FFT_N; i++) {
            reX[i] = 0; imX[i] = 0;
            reY[i] = 0; imY[i] = 0;
          }
          this._fftForward2048(reX, imX);
          this._fftForward2048(reY, imY);

          const wNew = this._welchFrames === 0 ? 1.0 : clamp(1 - Math.exp(-this._dt * 6), 0.12, 0.55);
          const wOld = 1 - wNew;
          const gxx = this._welchGxx;
          const gyy = this._welchGyy;
          const gxyR = this._welchGxyRe;
          const gxyI = this._welchGxyIm;
          for (let k = 1; k < TF_FFT_BINS; k++) {
            const xr = reX[k];
            const xi = imX[k];
            const yr = reY[k];
            const yi = imY[k];
            const pxx = xr * xr + xi * xi;
            const pyy = yr * yr + yi * yi;
            // Cross-spectrum G_xy = conj(X) * Y
            const cxyR = xr * yr + xi * yi;
            const cxyI = xr * yi - xi * yr;
            gxx[k] = wOld * gxx[k] + wNew * pxx;
            gyy[k] = wOld * gyy[k] + wNew * pyy;
            gxyR[k] = wOld * gxyR[k] + wNew * cxyR;
            gxyI[k] = wOld * gxyI[k] + wNew * cxyI;
          }
          this._welchFrames++;
        }
      }
    }

    const bypassChanged = masterBypass !== this._lastMasterBypass;
    this._lastMasterBypass = masterBypass;
    this._lastLookahead = effectiveShift;

    const snap = this._time < 0.25 || bypassChanged;
    const alpha = snap ? 1.0 : (1 - Math.exp(-this._dt * 12));
    const anaCoeffCount = masterBypass ? 0 : this._compileAnalyticalCoeffs(eqGains, eqFreqs, eqQs, mergedDs, sr);
    const calProfile = mergedDs?.calEqProfile ?? null;
    const calOff = !!(mergedDs?.calBypass);
    const powFloor = 1e-9; // ~ -90 dBFS
    const radToDeg = 180 / Math.PI;

    let maxAbsDb = 0;
    let sumCoh = 0;
    const gxx = this._welchGxx;
    const gyy = this._welchGyy;
    const gxyR = this._welchGxyRe;
    const gxyI = this._welchGxyIm;

    for (let i = 0; i < TF_BANDS; i++) {
      const hz = this._tfFreqs[i];
      const ana = masterBypass ? 0 : this._evalAnalyticalDbFromCompiled(hz, anaCoeffCount, calProfile, calOff, sr);
      this._tfAnaDb[i] = ana;

      let targetDb = ana;
      if (useDbPairs) {
        const prePow = this._integrateLinearPower(preDb, preDb.length, hz, nyq);
        const postPow = this._integrateLinearPower(postDb, postDb.length, hz, nyq);
        if (prePow > powFloor && postPow > powFloor) {
          targetDb = clamp(10 * Math.log10(postPow / prePow), -18, 18);
        } else if (masterBypass) {
          targetDb = 0;
        }
      } else if (useLive && preLin && postLin && preLin.length >= 64 && postLin.length >= 64) {
        const prePow = this._integrateLinearSpec(preLin, preLin.length, hz, nyq);
        const postPow = this._integrateLinearSpec(postLin, postLin.length, hz, nyq);
        if (prePow > 1e-6 && postPow > 1e-6) {
          targetDb = clamp(10 * Math.log10(postPow / prePow), -18, 18);
        }
      }

      const prev = this._tfMagDb[i];
      const next = snap ? targetDb : prev + (targetDb - prev) * alpha;
      this._tfMagDb[i] = clamp(fin(next, 0), -18, 18);
      const absM = Math.abs(this._tfMagDb[i]);
      if (absM > maxAbsDb) maxAbsDb = absM;

      let cTarget = 1.0;
      if (useWelch) {
        const fLo = hz * TF_TWELFTH_LO;
        const fHi = hz * TF_TWELFTH_HI;
        const binLo = (fLo / nyq) * TF_FFT_BINS;
        const binHi = (fHi / nyq) * TF_FFT_BINS;
        const loInt = Math.max(1, Math.ceil(binLo));
        const hiInt = Math.min(TF_FFT_BINS - 1, Math.floor(binHi));
        let sxx = 0;
        let syy = 0;
        let srxy = 0;
        let sixy = 0;
        if (hz >= 400 && hiInt > loInt) {
          for (let k = loInt; k <= hiInt; k++) {
            sxx += gxx[k];
            syy += gyy[k];
            srxy += gxyR[k];
            sixy += gxyI[k];
          }
        } else {
          const fBin = clamp((hz / nyq) * TF_FFT_BINS, 1, TF_FFT_BINS - 1.0001);
          const b0 = Math.max(1, Math.min(TF_FFT_BINS - 2, Math.floor(fBin)));
          const b1 = b0 + 1;
          const f0 = Math.max(1, (b0 * nyq) / TF_FFT_BINS);
          const f1 = Math.max(f0 + 1e-6, (b1 * nyq) / TF_FFT_BINS);
          const t = clamp((Math.log(Math.max(1, hz)) - Math.log(f0)) / (Math.log(f1) - Math.log(f0)), 0, 1);
          sxx = gxx[b0] + (gxx[b1] - gxx[b0]) * t;
          syy = gyy[b0] + (gyy[b1] - gyy[b0]) * t;
          srxy = gxyR[b0] + (gxyR[b1] - gxyR[b0]) * t;
          sixy = gxyI[b0] + (gxyI[b1] - gxyI[b0]) * t;
        }
        const denom = sxx * syy;
        if (denom > 1e-20) {
          cTarget = clamp((srxy * srxy + sixy * sixy) / denom, 0, 1);
          let ph = Math.atan2(sixy, srxy) * radToDeg;
          ph = ((ph + 180) % 360 + 360) % 360 - 180;
          this._tfPhaseDeg[i] = clamp(fin(ph, 0), -180, 180);
        } else {
          cTarget = masterBypass ? 1.0 : 0.99;
          this._tfPhaseDeg[i] = 0;
        }
      } else if (masterBypass) {
        cTarget = 1.0;
        this._tfPhaseDeg[i] = 0;
      } else if (useLive) {
        const delta = Math.abs(targetDb - prev);
        this._tfVar[i] = this._tfVar[i] * 0.88 + delta * 0.12;
        cTarget = clamp(1 - this._tfVar[i] * 0.045, 0.12, 1.0);
      } else {
        const comb = sfWet * (0.28 + 0.18 * Math.sin(hz * 0.011 + this._time * 1.4));
        cTarget = clamp(0.99 - comb * 0.58 - (Math.abs(ana) > 0.2 ? 0.02 : 0), 0.25, 1.0);
      }

      const nextCoh = snap ? cTarget : (this._tfCoh[i] + (cTarget - this._tfCoh[i]) * alpha);
      this._tfCoh[i] = clamp(fin(nextCoh, 1), 0, 1);
      sumCoh += this._tfCoh[i];
    }

    // Group delay & fallback minimum-phase estimate when not using live Welch cross-spectrum
    let maxSlope = 0;
    let maxGdMs = 0;
    for (let i = 0; i < TF_BANDS; i++) {
      if (!useWelch) {
        if (masterBypass) {
          this._tfPhaseDeg[i] = 0;
        } else {
          const m0 = this._tfMagDb[Math.max(0, i - 1)];
          const m1 = this._tfMagDb[Math.min(TF_BANDS - 1, i + 1)];
          const slope = (m1 - m0) * 14.5;
          if (Math.abs(slope) > maxSlope) maxSlope = Math.abs(slope);
          const sfDisp = sfWet * 52 * Math.sin(this._tfU[i] * Math.PI * 5 + this._time * 0.8);
          const ph = slope + sfDisp;
          const wrapped = ((ph + 180) % 360 + 360) % 360 - 180;
          this._tfPhaseDeg[i] = clamp(fin(wrapped, 0), -180, 180);
        }
      } else if (i > 0) {
        let dpDeg = this._tfPhaseDeg[i] - this._tfPhaseDeg[i - 1];
        dpDeg = ((dpDeg + 180) % 360 + 360) % 360 - 180;
        const dw = 2 * Math.PI * Math.max(1, this._tfFreqs[i] - this._tfFreqs[i - 1]);
        const gd = Math.abs(((-dpDeg * Math.PI) / 180) / dw) * 1000;
        if (Number.isFinite(gd) && gd > maxGdMs) maxGdMs = gd;
      }
    }

    const groupDelayMs = useWelch
      ? clamp(maxGdMs, 0, 80)
      : (masterBypass ? 0 : clamp(0.18 + maxSlope * 0.095 + sfWet * 14.5, 0, 80));

    return {
      useLive,
      useWelch,
      masterBypass,
      lookaheadSamples: effectiveShift,
      sf,
      sfWet,
      maxAbsDb: clamp(fin(maxAbsDb, 0), 0, 18),
      meanCoh: clamp(fin(sumCoh / TF_BANDS, 1), 0, 1),
      groupDelayMs: fin(groupDelayMs, 0),
      calBypass: !!(data?.calBypass ?? ds?.calBypass ?? data?.eqBypass ?? ds?.eqBypass),
    };
  }

  _renderTransferCoherence(ctx, w, h, data, eqGains, eqFreqs, eqQs) {
    this._plateIds.add('lab-transfer-coherence');
    const dpr = this._resolveDpr(ctx, w, h);
    const stats = this._updateTransferData(data, eqGains, eqFreqs, eqQs);

    const drawStatic = (pctx) => {
      const frame = this._drawInstrumentShell(
        pctx, w, h,
        'SONORA APx-96',
        'DUAL-CHANNEL 1/12-OCT TRANSFER & COHERENCE',
        'CABLE PRE/POST · 20 Hz–20 kHz',
        '#38bdf8'
      );
      const { sx, sy, sw, sh } = frame;
      const rightW = clamp(sw * 0.165, 148, 420);
      const leftPad = clamp(sw * 0.032, 54, 112);
      const gapX = clamp(sw * 0.012, 16, 36);
      const gx = sx + leftPad;
      const gw = Math.max(160, sw - rightW - leftPad - gapX * 1.6);
      const topGap = clamp(sh * 0.056, 34, 68);
      const botGap = clamp(sh * 0.048, 30, 58);
      const paneGap = clamp(sh * 0.022, 14, 28);
      const availH = Math.max(140, sh - topGap - botGap - paneGap * 2);

      const axisPx = clamp(Math.min(sw * 0.0068, sh * 0.017), 9.5, 22);
      const titlePx = clamp(Math.min(sw * 0.0074, sh * 0.0185), 10, 24);
      const tickPx = clamp(Math.min(sw * 0.0068, sh * 0.0175), 9.5, 22);

      const p1Y = sy + topGap;
      const p1H = Math.round(availH * 0.24);
      const p2Y = p1Y + p1H + paneGap;
      const p2H = Math.round(availH * 0.48);
      const p3Y = p2Y + p2H + paneGap;
      const p3H = Math.max(40, availH - p1H - p2H);

      // Pane backgrounds
      pctx.fillStyle = '#070c14';
      pctx.fillRect(gx, p1Y, gw, p1H);
      pctx.fillRect(gx, p2Y, gw, p2H);
      pctx.fillRect(gx, p3Y, gw, p3H);

      // Low coherence warning zone (< 0.5)
      pctx.fillStyle = 'rgba(239, 68, 68, 0.06)';
      pctx.fillRect(gx, p1Y + p1H * 0.5, gw, p1H * 0.5);

      // Graticules
      this._drawGraticule(pctx, gx, p1Y, gw, p1H, 9, 4, 'rgba(52,211,153,0.16)');
      this._drawGraticule(pctx, gx, p2Y, gw, p2H, 9, 6, 'rgba(56,189,248,0.16)');
      this._drawGraticule(pctx, gx, p3Y, gw, p3H, 9, 4, 'rgba(192,132,252,0.16)');

      // Center 0 dB & 0 deg bold lines
      pctx.strokeStyle = 'rgba(148,163,184,0.44)';
      pctx.lineWidth = clamp(sh * 0.0014, 1.2, 2.4);
      pctx.beginPath();
      pctx.moveTo(gx, p2Y + p2H * 0.5); pctx.lineTo(gx + gw, p2Y + p2H * 0.5);
      pctx.moveTo(gx, p3Y + p3H * 0.5); pctx.lineTo(gx + gw, p3Y + p3H * 0.5);
      pctx.stroke();

      // Axis labels
      pctx.font = `600 ${axisPx}px ${MONO}`;
      pctx.fillStyle = '#9aaac2';
      pctx.textAlign = 'right';
      const axOff = clamp(axisPx * 0.65, 6, 14);
      pctx.fillText('1.0', gx - axOff, p1Y + axisPx * 0.9);
      pctx.fillText('0.5', gx - axOff, p1Y + p1H * 0.5 + axisPx * 0.35);
      pctx.fillText('0.0', gx - axOff, p1Y + p1H);

      for (const db of [18, 12, 6, 0, -6, -12, -18]) {
        const py = p2Y + ((18 - db) / 36) * p2H;
        pctx.fillText(`${db > 0 ? '+' : ''}${db}`, gx - axOff, py + axisPx * 0.35);
      }
      pctx.fillText('+180°', gx - axOff, p3Y + axisPx * 0.9);
      pctx.fillText('0°', gx - axOff, p3Y + p3H * 0.5 + axisPx * 0.35);
      pctx.fillText('-180°', gx - axOff, p3Y + p3H);

      // Pane titles
      pctx.textAlign = 'left';
      pctx.font = `700 ${titlePx}px ${MONO}`;
      const tPadX = clamp(titlePx * 0.85, 8, 18);
      const tPadY = clamp(titlePx * 1.25, 13, 30);
      pctx.fillStyle = '#34d399';
      pctx.fillText('COHERENCE γ²(f)', gx + tPadX, p1Y + tPadY);
      pctx.fillStyle = '#38bdf8';
      pctx.fillText('MAGNITUDE Δ|H(f)| (±18 dB)', gx + tPadX, p2Y + tPadY);
      pctx.fillStyle = '#c084fc';
      pctx.fillText('PHASE ∠H(f) (±180°)', gx + tPadX, p3Y + tPadY);

      // Shared log frequency X ticks
      const minL = Math.log10(20);
      const spanL = Math.log10(20000) - minL;
      pctx.textAlign = 'center';
      pctx.fillStyle = '#9aaac2';
      pctx.font = `600 ${tickPx}px ${MONO}`;
      for (let t = 0; t < TF_TICKS.length; t++) {
        const u = (Math.log10(TF_TICKS[t]) - minL) / spanL;
        pctx.fillText(TF_TICK_LBLS[t], gx + u * gw, p3Y + p3H + tickPx * 1.35);
      }

      // Right telemetry tile frame shells spanning cleanly down beside the 3 panes
      const rx = gx + gw + gapX;
      const rw = Math.max(120, rightW - gapX * 0.5);
      const tileGap = clamp(sh * 0.018, 10, 24);
      const tileH = clamp((p3Y + p3H - p1Y - tileGap * 3) / 4, 58, 260);
      const tileLblPx = clamp(Math.min(rw * 0.056, tileH * 0.16), 9, 22);
      const titles = ['MAX ΔdB', 'MEAN γ²', 'GROUP DELAY', 'SOUNDFIELD / CAL'];
      for (let k = 0; k < 4; k++) {
        const ty = p1Y + k * (tileH + tileGap);
        pctx.fillStyle = '#0c121c';
        drawRoundedRect(pctx, rx, ty, rw, tileH, clamp(tileH * 0.08, 6, 14));
        pctx.fill();
        pctx.strokeStyle = 'rgba(148,163,184,0.24)';
        pctx.lineWidth = clamp(sh * 0.0012, 1, 2);
        pctx.stroke();
        pctx.font = `600 ${tileLblPx}px ${MONO}`;
        pctx.fillStyle = '#7f91aa';
        pctx.textAlign = 'left';
        pctx.fillText(titles[k], rx + clamp(rw * 0.075, 10, 24), ty + tileH * 0.28);
      }

      const statusPx = clamp(Math.min(sw * 0.007, sh * 0.018), 9.5, 22);
      return { sx, sy, sw, sh, gx, gw, p1Y, p1H, p2Y, p2H, p3Y, p3H, rx, rw, tileH, tileGap, statusPx };
    };

    const entry = deckPlateCache.getOrRender({ presetId: 'lab-transfer-coherence', w, h, dpr, variantKey: 'v2' }, drawStatic);
    let L;
    if (entry) {
      deckPlateCache.blit(ctx, entry, { clear: false });
      L = entry.meta;
    } else {
      L = drawStatic(ctx);
    }

    const { gx, gw, p1Y, p1H, p2Y, p2H, p3Y, p3H, rx, rw, tileH, tileGap, statusPx } = L;
    const strokeScale = clamp(Math.min(w, h) / 760, 1.0, 2.2);

    // Source status strip
    ctx.font = `600 ${statusPx}px ${MONO}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = stats.masterBypass ? '#94a3b8' : (stats.useLive ? '#34d399' : '#f59e0b');
    const sourceLabel = stats.useLive
      ? (stats.useWelch
        ? (stats.masterBypass
          ? `SOURCE: LIVE DUAL-FFT A/B DRY (${stats.lookaheadSamples} smp ALIGNED)`
          : `SOURCE: LIVE DUAL-FFT WELCH γ² (${stats.lookaheadSamples} smp ALIGNED)`)
        : (stats.masterBypass
          ? 'SOURCE: LIVE PRE/POST A/B DRY (UNITY)'
          : 'SOURCE: LIVE CABLE PRE-DSP vs. POST-DSP DIFFERENTIAL'))
      : (stats.masterBypass
        ? 'SOURCE: A/B DRY BYPASS (UNITY 0.0 dB · γ² 1.00)'
        : 'SOURCE: MODEL DSP RESPONSE (EQ · GEQ10 · PEQ4 · AUTOEQ · DBFB · AIR HX)');
    ctx.fillText(sourceLabel, gx, p1Y - clamp(statusPx * 0.58, 8, 16));

    // 1. Coherence trace γ²(f)
    ctx.beginPath();
    ctx.moveTo(gx, p1Y + p1H);
    for (let i = 0; i < TF_BANDS; i++) {
      const px = gx + this._tfU[i] * gw;
      const py = p1Y + (1 - this._tfCoh[i]) * p1H;
      ctx.lineTo(px, py);
    }
    ctx.lineTo(gx + gw, p1Y + p1H);
    ctx.closePath();
    ctx.fillStyle = 'rgba(52, 211, 153, 0.14)';
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i < TF_BANDS; i++) {
      const px = gx + this._tfU[i] * gw;
      const py = p1Y + (1 - this._tfCoh[i]) * p1H;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = stats.meanCoh >= 0.7 ? '#34d399' : '#f59e0b';
    ctx.lineWidth = 2.0 * strokeScale;
    ctx.stroke();

    // 2. Magnitude Δ|H(f)| dual trace + optional EQ line overlay
    let peakIdx = 0;
    let peakAbs = 0;
    ctx.beginPath();
    for (let i = 0; i < TF_BANDS; i++) {
      const v = this._tfMagDb[i];
      if (Math.abs(v) > peakAbs) { peakAbs = Math.abs(v); peakIdx = i; }
      const px = gx + this._tfU[i] * gw;
      const py = p2Y + ((18 - v) / 36) * p2H;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.4 * strokeScale;
    ctx.stroke();

    // Strictly respect showEqLine === false for analytical EQ reference curve
    if (this.showEqLine) {
      ctx.save();
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([4 * strokeScale, 4 * strokeScale]);
      ctx.beginPath();
      for (let i = 0; i < TF_BANDS; i++) {
        const px = gx + this._tfU[i] * gw;
        const py = p2Y + ((18 - this._tfAnaDb[i]) / 36) * p2H;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.78)';
      ctx.lineWidth = 1.45 * strokeScale;
      ctx.stroke();
      ctx.restore();
    }

    // Glow marker at peak ΔdB
    const pkX = gx + this._tfU[peakIdx] * gw;
    const pkY = p2Y + ((18 - this._tfMagDb[peakIdx]) / 36) * p2H;
    const pkGlow = deckPlateCache.getGlowSprite('#38bdf8', Math.round(14 * strokeScale), dpr);
    if (pkGlow) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.7;
      ctx.drawImage(pkGlow.canvas, pkX - pkGlow.half, pkY - pkGlow.half, pkGlow.size, pkGlow.size);
      ctx.restore();
    }

    // 3. Phase ∠H(f) trace (break stroke on wrap discontinuities > 180 deg)
    ctx.beginPath();
    let prevPh = this._tfPhaseDeg[0];
    for (let i = 0; i < TF_BANDS; i++) {
      const ph = this._tfPhaseDeg[i];
      const px = gx + this._tfU[i] * gw;
      const py = p3Y + ((180 - ph) / 360) * p3H;
      if (i === 0 || Math.abs(ph - prevPh) > 180) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
      prevPh = ph;
    }
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 2.0 * strokeScale;
    ctx.stroke();

    // Right Telemetry Badges
    const vals = [
      { txt: `${stats.maxAbsDb.toFixed(1)} dB`, col: '#38bdf8' },
      { txt: `${stats.meanCoh.toFixed(2)}`, col: stats.meanCoh >= 0.7 ? '#34d399' : '#f59e0b' },
      { txt: `${stats.groupDelayMs.toFixed(2)} ms`, col: '#c084fc' },
      { txt: `${stats.sf.toUpperCase()} / ${stats.calBypass ? 'BYP' : 'ON'}`, col: stats.calBypass ? '#fb7185' : '#fbbf24' },
    ];
    const tilePadX = clamp(rw * 0.075, 10, 24);
    for (let k = 0; k < 4; k++) {
      const ty = p1Y + k * (tileH + tileGap);
      const valPx = k === 3
        ? clamp(Math.min(rw * 0.095, tileH * 0.25), 12.5, 36)
        : clamp(Math.min(rw * 0.145, tileH * 0.34), 17, 54);
      ctx.font = `700 ${valPx}px ${MONO}`;
      ctx.textAlign = 'left';
      ctx.fillStyle = vals[k].col;
      ctx.fillText(vals[k].txt, rx + tilePadX, ty + tileH * 0.72, rw - tilePadX * 1.8);
    }
  }

  /* ==========================================================================
     INSTRUMENT 2: Sonora BS.1770-4 / EBU R128 Circular Radar & Goniometer
     ========================================================================== */
  _updateRadarAndGoni(data) {
    const r = data?.r128;
    const lufsM = clamp(fin(r?.lufsM ?? data?.lufsM ?? data?.lufs, -60), -72, 6);
    const lufsS = clamp(fin(r?.lufsS ?? data?.lufsS ?? data?.lufs, -60), -72, 6);
    const lufsI = clamp(fin(r?.lufsI ?? data?.lufsI ?? lufsS, -60), -72, 6);
    const lra = clamp(fin(r?.lra ?? data?.lra, 0), 0, 40);
    const tp = clamp(fin(r?.truePeakDb ?? data?.truePeak ?? data?.dbPeakL, -60), -96, 12);
    const crest = clamp(fin(r?.crestDb ?? data?.crest, 0), 0, 40);
    const corrRaw = clamp(fin(r?.correlation ?? data?.corr, 1), -1, 1);

    const snap = this._time < 0.25 || (Math.abs(lufsI - this._lufsISmooth) > 25 && this._lufsISmooth <= -55);
    const sm = snap ? 1.0 : (1 - Math.exp(-this._dt * 10));
    this._lufsMSmooth += (lufsM - this._lufsMSmooth) * sm;
    this._lufsSSmooth += (lufsS - this._lufsSSmooth) * sm;
    this._lufsISmooth += (lufsI - this._lufsISmooth) * sm;
    this._lraSmooth += (lra - this._lraSmooth) * sm;
    this._tpSmooth += (tp - this._tpSmooth) * sm;
    this._crestSmooth += (crest - this._crestSmooth) * sm;
    this._corrSmooth += (corrRaw - this._corrSmooth) * sm;

    if (snap || this._corrSmooth <= this._corrDip) {
      this._corrDip = this._corrSmooth;
      this._corrDipHold = 1.6;
    } else {
      this._corrDipHold = Math.max(0, this._corrDipHold - this._dt);
      if (this._corrDipHold <= 0) {
        this._corrDip = Math.min(this._corrSmooth, this._corrDip + this._dt * 0.45);
      }
    }

    // Populate 120 angular sectors: prefer data.r128.radarRing, else data.lufsHistory, else internal ring
    const extRing = r?.radarRing;
    const hist = data?.lufsHistory;
    if (extRing && extRing.length >= RADAR_SECTORS) {
      for (let i = 0; i < RADAR_SECTORS; i++) {
        this._radarRing[i] = clamp(fin(extRing[i], -60), -60, 0);
      }
      this._sweepAngle = (this._sweepAngle + this._dt * 0.52) % (Math.PI * 2);
    } else if (hist && hist.length >= 60 && fin(data?.lufsHistLen, 0) > 4) {
      const hLen = hist.length;
      const head = Math.max(0, Math.floor(fin(data?.lufsHistHead, 0))) % hLen;
      for (let i = 0; i < RADAR_SECTORS; i++) {
        const srcIdx = (head - 1 - Math.floor((i / RADAR_SECTORS) * Math.min(hLen, 120)) + hLen * 2) % hLen;
        this._radarRing[(RADAR_SECTORS - 1 - i) % RADAR_SECTORS] = clamp(fin(hist[srcIdx], -60), -60, 0);
      }
      this._sweepAngle = ((head / hLen) * Math.PI * 2) % (Math.PI * 2);
    } else {
      this._radarAcc += this._dt;
      if (this._radarAcc >= 0.08) {
        this._radarAcc -= 0.08;
        this._radarRing[this._radarCursor] = clamp(lufsS, -60, 0);
        this._radarCursor = (this._radarCursor + 1) % RADAR_SECTORS;
      }
      this._sweepAngle = (this._radarCursor / RADAR_SECTORS) * Math.PI * 2;
    }

    // Update 256x256 Lissajous phosphor goniometer buffer (0.86 decay)
    const gLen = GONI_RES * GONI_RES;
    const gHist = this._goniHist;
    for (let i = 0; i < gLen; i++) {
      const v = gHist[i] * 0.86;
      gHist[i] = v < 0.005 ? 0 : v;
    }
    const timeL = data?.timeL;
    const timeR = data?.timeR || timeL;
    if (timeL && timeL.length >= 16) {
      const count = Math.min(256, timeL.length);
      const step = Math.max(1, Math.floor(timeL.length / count));
      const half = (GONI_RES - 1) * 0.5;
      const rad = half * 0.88;
      let px0 = half;
      let py0 = half;
      const gain = snap ? 0.62 : 0.44;
      for (let i = 0; i < count; i++) {
        const idx = Math.min(timeL.length - 1, i * step);
        const l = clamp(fin(timeL[idx], 0), -1, 1);
        const rCh = clamp(fin(timeR ? timeR[idx] : l, l), -1, 1);
        const side = (l - rCh) * 0.7071;
        const mid = (l + rCh) * 0.7071;
        const px1 = half + side * rad;
        const py1 = half - mid * rad;
        if (i > 0) {
          plotPersistenceLine(gHist, GONI_RES, GONI_RES, px0, py0, px1, py1, gain);
          plotPersistenceLine(gHist, GONI_RES, GONI_RES, px0 + 1, py0, px1 + 1, py1, gain * 0.42);
        }
        px0 = px1;
        py0 = py1;
      }
    }
  }

  _renderR128Radar(ctx, w, h, data) {
    this._plateIds.add('lab-r128-radar');
    const dpr = this._resolveDpr(ctx, w, h);
    this._updateRadarAndGoni(data);

    const drawStatic = (pctx) => {
      const frame = this._drawInstrumentShell(
        pctx, w, h,
        'SONORA LM-1770',
        'BS.1770-4 / EBU R128 LOUDNESS RADAR & GONIOMETER',
        'LUFS · LRA · dBTP · M/S',
        '#22c55e'
      );
      const { sx, sy, sw, sh } = frame;
      const tileH = clamp(sh * 0.145, 62, 168);
      const botPad = clamp(sh * 0.018, 12, 26);
      const mainH = Math.max(160, sh - tileH - botPad - 12);

      // Left Circular Radar region scaled proportionally for 4K/5K
      const arcPad = clamp(Math.min(sw, mainH) * 0.025, 14, 34);
      const radR = clamp(Math.min(sw * 0.23, mainH * 0.39) - arcPad * 0.45, 72, 460);
      const radCx = sx + sw * 0.27;
      const radCy = sy + mainH * 0.525;
      const arcR = radR + arcPad;
      const arcW = clamp(radR * 0.042, 7, 18);

      const titlePx = clamp(Math.min(sw * 0.0074, mainH * 0.026), 10.5, 26);
      const labelPx = clamp(Math.min(sw * 0.0062, mainH * 0.021), 8.5, 20);
      const ringLblPx = clamp(radR * 0.055, 8, 20);

      // Outer momentary arc ring backdrop
      pctx.strokeStyle = 'rgba(148,163,184,0.20)';
      pctx.lineWidth = arcW;
      pctx.beginPath(); pctx.arc(radCx, radCy, arcR, -Math.PI * 0.78, Math.PI * 0.78); pctx.stroke();

      // -23 EBU & -14 Streaming marker ticks on outer momentary arc
      const drawArcTick = (lufs, lbl, col) => {
        const u = clamp((lufs + 48) / 44, 0, 1);
        const a = -Math.PI * 0.78 + u * Math.PI * 1.56;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        pctx.strokeStyle = col;
        pctx.lineWidth = clamp(arcW * 0.28, 2, 4.5);
        pctx.beginPath();
        pctx.moveTo(radCx + ca * (arcR - arcW * 0.85), radCy + sa * (arcR - arcW * 0.85));
        pctx.lineTo(radCx + ca * (arcR + arcW * 0.95), radCy + sa * (arcR + arcW * 0.95));
        pctx.stroke();
        pctx.font = `700 ${ringLblPx}px ${MONO}`;
        pctx.fillStyle = col;
        pctx.textAlign = 'center';
        pctx.fillText(lbl, radCx + ca * (arcR + arcW * 1.9 + ringLblPx * 0.6), radCy + sa * (arcR + arcW * 1.9 + ringLblPx * 0.6) + ringLblPx * 0.35);
      };
      drawArcTick(-23, '-23', '#38bdf8');
      drawArcTick(-14, '-14', '#22c55e');

      // Concentric LUFS radar graticule rings (-36, -24, -18, -14, -9 LUFS)
      pctx.fillStyle = '#070b12';
      pctx.beginPath(); pctx.arc(radCx, radCy, radR, 0, Math.PI * 2); pctx.fill();
      for (const lv of [-36, -24, -18, -14, -9]) {
        const rr = radR * clamp((lv + 48) / 44, 0.12, 0.96);
        pctx.strokeStyle = lv === -14 ? 'rgba(34,197,94,0.38)' : lv === -9 ? 'rgba(239,68,68,0.34)' : 'rgba(148,163,184,0.20)';
        pctx.lineWidth = lv === -14 ? clamp(radR * 0.008, 1.4, 2.8) : clamp(radR * 0.005, 1, 1.8);
        pctx.beginPath(); pctx.arc(radCx, radCy, rr, 0, Math.PI * 2); pctx.stroke();
        pctx.font = `600 ${ringLblPx}px ${MONO}`;
        pctx.fillStyle = 'rgba(218,228,240,0.72)';
        pctx.textAlign = 'center';
        pctx.fillText(`${lv}`, radCx, radCy - rr + ringLblPx * 1.15);
      }

      // Radial spokes
      pctx.strokeStyle = 'rgba(148,163,184,0.12)';
      pctx.lineWidth = 1;
      pctx.beginPath();
      for (let s = 0; s < 12; s++) {
        const a = (s / 12) * Math.PI * 2;
        pctx.moveTo(radCx, radCy);
        pctx.lineTo(radCx + Math.cos(a) * radR, radCy + Math.sin(a) * radR);
      }
      pctx.stroke();

      pctx.font = `700 ${titlePx}px ${MONO}`;
      pctx.fillStyle = '#9aaac2';
      pctx.textAlign = 'center';
      pctx.fillText('BS.1770-4 LOUDNESS RADAR (120 SECTORS)', radCx, sy + titlePx * 1.45);

      // Divider
      const divX = sx + sw * 0.54;
      pctx.fillStyle = 'rgba(148,163,184,0.16)';
      pctx.fillRect(divX, sy + 14, clamp(sw * 0.0006, 1, 2), mainH - 22);

      // Right Phosphor Goniometer centered vertically in right pane
      const corrGap = clamp(mainH * 0.065, 34, 72);
      const corrH = clamp(mainH * 0.024, 14, 28);
      const goniSize = clamp(Math.min((sx + sw - divX) * 0.72, (mainH - corrGap - corrH - titlePx * 3.0) * 0.94), 120, 560);
      const goniCx = divX + (sx + sw - divX) * 0.5;
      const goniR = goniSize * 0.48;
      const goniCy = sy + titlePx * 2.1 + (mainH - titlePx * 2.1 - corrGap - corrH - labelPx * 1.8) * 0.5;

      pctx.font = `700 ${titlePx}px ${MONO}`;
      pctx.fillStyle = '#9aaac2';
      pctx.textAlign = 'center';
      pctx.fillText('M/S LISSAJOUS GONIOMETER & PHASE', goniCx, sy + titlePx * 1.45);

      pctx.fillStyle = '#070b12';
      pctx.beginPath(); pctx.arc(goniCx, goniCy, goniR, 0, Math.PI * 2); pctx.fill();
      pctx.strokeStyle = 'rgba(56,189,248,0.34)';
      pctx.lineWidth = clamp(goniR * 0.009, 1.3, 2.8);
      pctx.beginPath(); pctx.arc(goniCx, goniCy, goniR, 0, Math.PI * 2); pctx.stroke();
      pctx.strokeStyle = 'rgba(148,163,184,0.18)';
      pctx.lineWidth = clamp(goniR * 0.005, 1, 1.8);
      const d = goniR * 0.7071;
      pctx.beginPath();
      pctx.moveTo(goniCx, goniCy - goniR); pctx.lineTo(goniCx, goniCy + goniR);
      pctx.moveTo(goniCx - goniR, goniCy); pctx.lineTo(goniCx + goniR, goniCy);
      pctx.moveTo(goniCx - d, goniCy - d); pctx.lineTo(goniCx + d, goniCy + d);
      pctx.moveTo(goniCx - d, goniCy + d); pctx.lineTo(goniCx + d, goniCy - d);
      pctx.stroke();

      pctx.font = `700 ${labelPx}px ${MONO}`;
      pctx.fillStyle = '#38bdf8';
      pctx.textAlign = 'center';
      const lblOff = clamp(labelPx * 0.7, 8, 18);
      pctx.fillText('M', goniCx, goniCy - goniR - lblOff * 0.7);
      pctx.fillText('S', goniCx + goniR + lblOff * 1.15, goniCy + labelPx * 0.35);
      pctx.fillText('+L', goniCx - d - lblOff * 1.25, goniCy - d - lblOff * 0.4);
      pctx.fillText('+R', goniCx + d + lblOff * 1.25, goniCy - d - lblOff * 0.4);

      // Stereo phase correlation bar scale (-1 .. 0 .. +1)
      const corrW = clamp((sx + sw - divX) * 0.68, 180, 760);
      const corrX = goniCx - corrW * 0.5;
      const corrY = goniCy + goniR + corrGap;
      pctx.fillStyle = '#0c121c';
      drawRoundedRect(pctx, corrX, corrY, corrW, corrH, clamp(corrH * 0.25, 3, 7));
      pctx.fill();
      pctx.strokeStyle = 'rgba(148,163,184,0.30)';
      pctx.lineWidth = clamp(corrH * 0.06, 1, 2);
      pctx.stroke();
      pctx.fillStyle = 'rgba(239,68,68,0.28)';
      pctx.fillRect(corrX + 1, corrY + 1, corrW * 0.5 - 1, corrH - 2);
      pctx.fillStyle = 'rgba(34,197,94,0.22)';
      pctx.fillRect(corrX + corrW * 0.5, corrY + 1, corrW * 0.5 - 1, corrH - 2);
      pctx.font = `600 ${labelPx}px ${MONO}`;
      pctx.fillStyle = '#9aaac2';
      pctx.textAlign = 'left'; pctx.fillText('-1', corrX, corrY + corrH + labelPx * 1.2);
      pctx.textAlign = 'center'; pctx.fillText('0', corrX + corrW * 0.5, corrY + corrH + labelPx * 1.2);
      pctx.textAlign = 'right'; pctx.fillText('+1', corrX + corrW, corrY + corrH + labelPx * 1.2);

      // Bottom 6 Telemetry Tiles
      const tileY = sy + mainH + 10;
      const gap = clamp(sw * 0.008, 10, 22);
      const sidePad = clamp(sw * 0.01, 12, 26);
      const tileW = (sw - sidePad * 2 - gap * 5) / 6;
      const tileLblPx = clamp(tileH * 0.16, 9, 24);
      const tileLbls = ['LUFS-I', 'LUFS-S', 'LUFS-M', 'LRA (LU)', 'TRUE PEAK (dBTP)', 'CREST (dB)'];
      for (let i = 0; i < 6; i++) {
        const tx = sx + sidePad + i * (tileW + gap);
        pctx.fillStyle = '#0b1018';
        drawRoundedRect(pctx, tx, tileY, tileW, tileH, clamp(tileH * 0.09, 6, 14));
        pctx.fill();
        pctx.strokeStyle = 'rgba(148,163,184,0.24)';
        pctx.lineWidth = clamp(tileH * 0.014, 1, 2);
        pctx.stroke();
        pctx.font = `600 ${tileLblPx}px ${MONO}`;
        pctx.fillStyle = '#7f91aa';
        pctx.textAlign = 'left';
        pctx.fillText(tileLbls[i], tx + clamp(tileW * 0.06, 10, 26), tileY + tileH * 0.30);
      }

      return { sx, sy, sw, sh, sidePad, radCx, radCy, radR, arcR, arcW, goniCx, goniCy, goniR, goniSize, corrX, corrY, corrW, corrH, labelPx, tileY, tileW, tileH, gap };
    };

    const entry = deckPlateCache.getOrRender({ presetId: 'lab-r128-radar', w, h, dpr, variantKey: 'v2' }, drawStatic);
    let L;
    if (entry) {
      deckPlateCache.blit(ctx, entry, { clear: false });
      L = entry.meta;
    } else {
      L = drawStatic(ctx);
    }

    const { sx, sidePad, radCx, radCy, radR, arcR, arcW, goniCx, goniCy, goniR, corrX, corrY, corrW, corrH, labelPx, tileY, tileW, tileH, gap } = L;

    // 1. Update & blit 384x384 Uint32Array Circular Loudness Radar
    this._ensureRadarLuts();
    if (!this._radarSurf) this._radarSurf = createPixelSurface(RADAR_RES, RADAR_RES);
    if (this._radarSurf && this._radarSurf.u32 && this._radarSurf.ctx && this._radarSurf.img) {
      const u32 = this._radarSurf.u32;
      const secLut = this._radarSectorLut;
      const radLut = this._radarRadLut;
      const ring = this._radarRing;
      const total = RADAR_RES * RADAR_RES;
      for (let i = 0; i < total; i++) {
        const s = secLut[i];
        if (s < 0) { u32[i] = 0; continue; }
        const valNorm = clamp((ring[s] + 48) / 44, 0, 1);
        const r = radLut[i];
        if (r > valNorm || valNorm <= 0.01) {
          u32[i] = 0;
        } else {
          const lum = clamp(Math.round((0.18 + (r / Math.max(0.05, valNorm)) * 0.82) * valNorm * 255), 1, 255);
          u32[i] = RADAR_LUT[lum];
        }
      }
      this._radarSurf.ctx.putImageData(this._radarSurf.img, 0, 0);
      ctx.drawImage(this._radarSurf.canvas, radCx - radR, radCy - radR, radR * 2, radR * 2);
    }

    // Outer live Momentary arc
    const mNorm = clamp((this._lufsMSmooth + 48) / 44, 0, 1);
    const mEndA = -Math.PI * 0.78 + mNorm * Math.PI * 1.56;
    ctx.strokeStyle = this._lufsMSmooth > -9 ? '#ef4444' : this._lufsMSmooth > -14 ? '#f59e0b' : '#22c55e';
    ctx.lineWidth = arcW;
    ctx.beginPath();
    ctx.arc(radCx, radCy, arcR, -Math.PI * 0.78, mEndA);
    ctx.stroke();

    // Rotating sweep hand + glow tip
    const swA = this._sweepAngle - Math.PI * 0.5;
    const swX = radCx + Math.cos(swA) * radR;
    const swY = radCy + Math.sin(swA) * radR;
    ctx.strokeStyle = 'rgba(226, 255, 240, 0.78)';
    ctx.lineWidth = clamp(radR * 0.008, 1.6, 3.4);
    ctx.beginPath(); ctx.moveTo(radCx, radCy); ctx.lineTo(swX, swY); ctx.stroke();
    const tipGlow = deckPlateCache.getGlowSprite('#22c55e', clamp(Math.round(radR * 0.08), 14, 34), dpr);
    if (tipGlow) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.78;
      ctx.drawImage(tipGlow.canvas, swX - tipGlow.half, swY - tipGlow.half, tipGlow.size, tipGlow.size);
      ctx.restore();
    }

    // Center LUFS-S hub pill scaled to radar radius
    const hubR = clamp(radR * 0.21, 34, 88);
    ctx.fillStyle = '#070b12';
    ctx.beginPath(); ctx.arc(radCx, radCy, hubR, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(148,163,184,0.38)';
    ctx.lineWidth = clamp(hubR * 0.036, 1.2, 2.8);
    ctx.stroke();
    const hubValPx = clamp(hubR * 0.44, 15, 42);
    const hubLblPx = clamp(hubR * 0.21, 8, 19);
    ctx.font = `700 ${hubValPx}px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e6fff2';
    ctx.fillText(this._lufsSSmooth <= -68 ? '-∞' : this._lufsSSmooth.toFixed(1), radCx, radCy + hubValPx * 0.22);
    ctx.font = `600 ${hubLblPx}px ${MONO}`;
    ctx.fillStyle = '#7f91aa';
    ctx.fillText('LUFS-S', radCx, radCy + hubR * 0.56);

    // 2. Blit 256x256 Uint32Array Phosphor Lissajous Goniometer
    if (!this._goniSurf) this._goniSurf = createPixelSurface(GONI_RES, GONI_RES);
    if (this._goniSurf && this._goniSurf.u32 && this._goniSurf.ctx && this._goniSurf.img) {
      const u32 = this._goniSurf.u32;
      const gHist = this._goniHist;
      const gLen = GONI_RES * GONI_RES;
      for (let i = 0; i < gLen; i++) {
        const v = gHist[i];
        u32[i] = v <= 0 ? 0 : GONI_LUT[v >= 1 ? 255 : ((v * 255 + 0.5) | 0)];
      }
      this._goniSurf.ctx.putImageData(this._goniSurf.img, 0, 0);
      ctx.drawImage(this._goniSurf.canvas, goniCx - goniR, goniCy - goniR, goniR * 2, goniR * 2);
    }

    // 3. Stereo Phase Correlation Bar (-1 .. +1) with dip-hold marker
    const cNorm = clamp((this._corrSmooth + 1) * 0.5, 0, 1);
    const dNorm = clamp((this._corrDip + 1) * 0.5, 0, 1);
    const cx = corrX + cNorm * corrW;
    const dx = corrX + dNorm * corrW;
    ctx.fillStyle = this._corrSmooth >= 0.2 ? '#22c55e' : this._corrSmooth >= 0 ? '#f59e0b' : '#ef4444';
    const midX = corrX + corrW * 0.5;
    ctx.fillRect(Math.min(midX, cx), corrY + 2, Math.abs(cx - midX), Math.max(4, corrH - 4));
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(dx - 1.5, corrY - 1, 3, corrH + 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(cx - clamp(corrH * 0.16, 2, 4), corrY - 3, clamp(corrH * 0.32, 4, 8), corrH + 6);

    ctx.font = `700 ${labelPx * 1.1}px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(`PHASE CORR ${this._corrSmooth >= 0 ? '+' : ''}${this._corrSmooth.toFixed(2)}`, goniCx, corrY - labelPx * 0.7);

    // 4. 6 Broadcast Telemetry Tiles
    const tiles = [
      { txt: this._lufsISmooth <= -68 ? '-∞' : this._lufsISmooth.toFixed(1), col: '#38bdf8' },
      { txt: this._lufsSSmooth <= -68 ? '-∞' : this._lufsSSmooth.toFixed(1), col: '#22c55e' },
      { txt: this._lufsMSmooth <= -68 ? '-∞' : this._lufsMSmooth.toFixed(1), col: '#34d399' },
      { txt: `${this._lraSmooth.toFixed(1)}`, col: '#fbbf24' },
      { txt: this._tpSmooth <= -88 ? '-∞' : `${this._tpSmooth >= 0 ? '+' : ''}${this._tpSmooth.toFixed(1)}`, col: this._tpSmooth > -0.1 ? '#ef4444' : '#fbbf24' },
      { txt: `${this._crestSmooth.toFixed(1)}`, col: '#c084fc' },
    ];
    const tPadX = clamp(tileW * 0.06, 10, 26);
    for (let i = 0; i < 6; i++) {
      const tx = sx + sidePad + i * (tileW + gap);
      ctx.font = `700 ${clamp(tileH * 0.40, 18, 62)}px ${MONO}`;
      ctx.textAlign = 'left';
      ctx.fillStyle = tiles[i].col;
      ctx.fillText(tiles[i].txt, tx + tPadX, tileY + tileH * 0.78, tileW - tPadX * 1.6);
    }
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.01667, eqGains = null, eqFreqs = null, eqQs = null) {
    if (!ctx) return;
    const safeW = Math.max(4, fin(w, 1280));
    const safeH = Math.max(4, fin(h, 720));
    this._dt = clamp(fin(dt, 0.01667), 0.0004, 0.1);
    this._time += this._dt;

    const d = data || {};
    if (String(mode || '') === 'lab-r128-radar') {
      this._renderR128Radar(ctx, safeW, safeH, d);
    } else {
      this._renderTransferCoherence(ctx, safeW, safeH, d, eqGains, eqFreqs, eqQs);
    }
  }
}
