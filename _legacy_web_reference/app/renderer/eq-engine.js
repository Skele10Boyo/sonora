// Sonora — Unified Single-Source-of-Truth EQ Line Engine
// Controls global EQ line routing (`off` | `preset` | custom HiDPI styles),
// Savitzky-Golay / Hann frequency smoothing, asymmetric audio-ballistics temporal damping,
// and Catmull-Rom cubic spline rendering across 1080p through 5K HiDPI canvases.

export const VALID_EQ_MODES = Object.freeze([
  'off',
  'preset',
  'silk',
  'trace',
  'horizon',
  'mirror',
  'bars',
  'multiband',
]);

export const EQ_MODE_META = Object.freeze({
  off: { label: 'Off', short: 'Off', desc: 'Hide all bottom EQ lines' },
  preset: { label: 'Preset Default', short: 'Preset', desc: 'Native preset EQ curve' },
  silk: { label: 'Silk Ribbon', short: 'Silk', desc: 'Luminous Catmull-Rom silk ribbon' },
  trace: { label: 'Analog Trace', short: 'Trace', desc: 'Precision phosphor trace line' },
  horizon: { label: 'Horizon Area', short: 'Horizon', desc: 'Minimal atmospheric horizon fill' },
  mirror: { label: 'Mirrored Bars', short: 'Mirror', desc: 'Symmetrical studio micro-bars' },
  bars: { label: 'Studio Bars', short: 'Bars', desc: 'Crisp high-DPI studio bars' },
  multiband: { label: 'Multi-Band Studio', short: '4-Band', desc: 'Sub · Mid · Presence · Air curve' },
});

export const EQ_BIN_COUNT = 80;

/**
 * Normalizes any incoming mode string (including legacy `eqLineStyle` values such as
 * `'precision'`) into a canonical `VALID_EQ_MODES` entry.
 */
export function normalizeEqMode(rawMode, legacyShowEqLine = null) {
  if (typeof rawMode === 'string') {
    const clean = rawMode.trim().toLowerCase();
    if (clean === 'precision') return 'trace';
    if (VALID_EQ_MODES.includes(clean)) {
      if (clean === 'off' && legacyShowEqLine === true) return 'preset';
      return clean;
    }
  }
  if (legacyShowEqLine === false) return 'off';
  return 'preset';
}

/**
 * Single source of truth for EQ routing across ALL engines (`cinema3d`, `webgl`, `canvas`, `am`).
 * Mathematically guarantees:
 *   - `'off'`    -> 100% suppression of both built-in preset EQ AND custom overlay.
 *   - `'preset'` -> ONLY built-in preset EQ renders; custom overlay is OFF.
 *   - custom     -> 100% suppression of built-in preset EQ; ONLY custom overlay renders.
 */
export function resolveEqRouting(mode) {
  const eqMode = normalizeEqMode(mode);
  const allowPresetBuiltInEq = eqMode === 'preset';
  const renderCustomOverlay = eqMode !== 'off' && eqMode !== 'preset';
  return {
    eqMode,
    allowPresetBuiltInEq,
    renderCustomOverlay,
    builtInSuppressed: !allowPresetBuiltInEq,
  };
}

const DEFAULT_EQ_RGB = [56, 189, 248];
const MULTIBAND_CROSSOVER_FRACS = [0.25, 0.55, 0.80];

let _sgTmpScratch = new Float32Array(EQ_BIN_COUNT);
let _eqCtrlXScratch = new Float32Array(EQ_BIN_COUNT);
let _eqCtrlYScratch = new Float32Array(EQ_BIN_COUNT);
const _eqSplineScratch = {
  xs: new Float32Array((EQ_BIN_COUNT - 1) * 4 + 1),
  ys: new Float32Array((EQ_BIN_COUNT - 1) * 4 + 1),
};
let _lastEqRgbR = -1;
let _lastEqRgbG = -1;
let _lastEqRgbB = -1;
let _eqColorCenter = '';
let _eqColorStop0 = '';
let _eqColorStop1 = '';
let _eqColorStop2Mirror = '';
let _eqColorStop2Bars = '';
let _eqColorCap = '';
let _eqColorAreaHorizon = '';
let _eqColorAreaSilk = '';
let _eqColorAreaZero = '';
let _eqColorHaloTrace = '';
let _eqColorHalo = '';
let _eqColorCore = '';
let _eqColorEcho = '';
let _eqColorBase = '';

function _syncEqPaletteStrings(r, g, b) {
  if (r === _lastEqRgbR && g === _lastEqRgbG && b === _lastEqRgbB) return;
  _lastEqRgbR = r;
  _lastEqRgbG = g;
  _lastEqRgbB = b;
  const rHi = Math.min(255, r + 72);
  const gHi = Math.min(255, g + 72);
  const bHi = Math.min(255, b + 72);
  _eqColorCenter = `rgba(${r},${g},${b},0.22)`;
  _eqColorStop0 = `rgba(${rHi},${gHi},${bHi},0.92)`;
  _eqColorStop1 = `rgba(${r},${g},${b},0.68)`;
  _eqColorStop2Mirror = `rgba(${r},${g},${b},0.22)`;
  _eqColorStop2Bars = `rgba(${r},${g},${b},0.08)`;
  _eqColorCap = `rgba(${rHi},${gHi},${bHi},0.94)`;
  _eqColorAreaHorizon = `rgba(${r},${g},${b},0.34)`;
  _eqColorAreaSilk = `rgba(${r},${g},${b},0.28)`;
  _eqColorAreaZero = `rgba(${r},${g},${b},0.0)`;
  _eqColorHaloTrace = `rgba(${r},${g},${b},0.36)`;
  _eqColorHalo = `rgba(${r},${g},${b},0.38)`;
  _eqColorCore = `rgba(${rHi},${gHi},${bHi},0.94)`;
  _eqColorEcho = `rgba(${r},${g},${b},0.34)`;
  _eqColorBase = `rgba(${r},${g},${b},0.24)`;
}

function _sampleCatmullRomInto(xs, ys, n, segs, outX, outY) {
  const total = (n - 1) * segs + 1;
  let idx = 0;
  for (let i = 0; i < n - 1; i++) {
    const i0 = Math.max(0, i - 1);
    const i1 = i;
    const i2 = i + 1;
    const i3 = Math.min(n - 1, i + 2);
    const x0 = xs[i0], x1 = xs[i1], x2 = xs[i2], x3 = xs[i3];
    const y0 = ys[i0], y1 = ys[i1], y2 = ys[i2], y3 = ys[i3];
    for (let s = 0; s < segs; s++) {
      const t = s / segs;
      const t2 = t * t;
      const t3 = t2 * t;
      outX[idx] = 0.5 * (
        (2 * x1)
        + (-x0 + x2) * t
        + (2 * x0 - 5 * x1 + 4 * x2 - x3) * t2
        + (-x0 + 3 * x1 - 3 * x2 + x3) * t3
      );
      outY[idx] = 0.5 * (
        (2 * y1)
        + (-y0 + y2) * t
        + (2 * y0 - 5 * y1 + 4 * y2 - y3) * t2
        + (-y0 + 3 * y1 - 3 * y2 + y3) * t3
      );
      idx++;
    }
  }
  outX[total - 1] = xs[n - 1];
  outY[total - 1] = ys[n - 1];
  return total;
}

function _traceSpline(ctx, xs, ys, total, baseY, scaleY) {
  ctx.beginPath();
  ctx.moveTo(xs[0], baseY + (ys[0] - baseY) * scaleY);
  for (let i = 1; i < total; i++) {
    ctx.lineTo(xs[i], baseY + (ys[i] - baseY) * scaleY);
  }
}

/**
 * 5-tap cubic Savitzky-Golay frequency smoothing (`[-3, 12, 17, 12, -3] / 35`)
 * followed by gentle 3-tap Hann polish to eliminate raw FFT bin stair-stepping
 * while preserving genuine harmonic peaks.
 */
export function smoothSpectrumSavitzkyGolay(input, output = new Float32Array(input.length)) {
  const n = input.length;
  if (n === 0) return output;
  if (_sgTmpScratch.length < n) {
    _sgTmpScratch = new Float32Array(n);
  }
  const tmp = _sgTmpScratch;
  for (let i = 0; i < n; i++) {
    const xM2 = input[Math.max(0, i - 2)];
    const xM1 = input[Math.max(0, i - 1)];
    const x0 = input[i];
    const xP1 = input[Math.min(n - 1, i + 1)];
    const xP2 = input[Math.min(n - 1, i + 2)];
    const sg = (-3 * xM2 + 12 * xM1 + 17 * x0 + 12 * xP1 - 3 * xP2) / 35;
    tmp[i] = sg > 0 ? (sg < 1.25 ? sg : 1.25) : 0;
  }
  for (let i = 0; i < n; i++) {
    const a = tmp[Math.max(0, i - 1)];
    const b = tmp[i];
    const c = tmp[Math.min(n - 1, i + 1)];
    output[i] = 0.22 * a + 0.56 * b + 0.22 * c;
  }
  return output;
}

/**
 * Asymmetric audio-ballistics temporal damping (fast musical transient attack,
 * velvety release — zero erratic frame-to-frame flicker).
 */
export function applyBallisticEqDamping(targetBins, stateBins, dtSec = 0.01667, opts = null) {
  const deterministic = Boolean(opts && opts.deterministic);
  const safeDt = dtSec > 0.0002 && dtSec < 0.15 ? dtSec : 0.01667;
  const attack = deterministic ? 1.0 : (1 - Math.exp(-safeDt * 11.5));
  const release = deterministic ? 1.0 : (1 - Math.exp(-safeDt * 4.8));
  const n = Math.min(targetBins.length, stateBins.length);
  for (let i = 0; i < n; i++) {
    const raw = Number.isFinite(targetBins[i]) ? Math.max(0, targetBins[i]) : 0;
    const prev = Number.isFinite(stateBins[i]) ? stateBins[i] : 0;
    const k = raw > prev ? attack : release;
    stateBins[i] = prev + (raw - prev) * k;
  }
  return stateBins;
}

/**
 * Pure centripetal-safe Catmull-Rom cubic spline evaluator returning smoothly
 * interpolated `(x, y)` coordinates along a polyline with zero sharp corners.
 * Pass optional reusable `out = { xs, ys }` buffers to guarantee zero allocations.
 */
export function sampleCatmullRomCurve(xs, ys, segmentsPerSpan = 4, out = null) {
  const n = Math.min(xs.length, ys.length);
  if (n <= 1) {
    if (out && out.xs && out.ys && out.xs.length >= n && out.ys.length >= n) {
      for (let i = 0; i < n; i++) {
        out.xs[i] = xs[i];
        out.ys[i] = ys[i];
      }
      return out;
    }
    return { xs: Float32Array.from(xs), ys: Float32Array.from(ys) };
  }
  const segs = Math.max(1, segmentsPerSpan | 0);
  const total = (n - 1) * segs + 1;
  if (out && out.xs && out.ys && out.xs.length >= total && out.ys.length >= total) {
    _sampleCatmullRomInto(xs, ys, n, segs, out.xs, out.ys);
    return out;
  }
  const outX = new Float32Array(total);
  const outY = new Float32Array(total);
  _sampleCatmullRomInto(xs, ys, n, segs, outX, outY);
  return { xs: outX, ys: outY };
}

/**
 * Extracts log-spaced audio spectrum bins from engine telemetry (`specSmooth` or `freqMain`)
 * into a fixed-length Float32Array, applying Savitzky-Golay spatial smoothing.
 * Pass optional `outSmooth` buffer for zero allocations per warm frame.
 */
export function extractLogSpectrumBins(data, outRaw = new Float32Array(EQ_BIN_COUNT), outSmooth = null) {
  const n = outRaw.length;
  const spec = data?.specSmooth;
  const freq = data?.freqMain;
  const len = spec ? spec.length : (freq ? freq.length : 0);

  for (let i = 0; i < n; i++) {
    const u = i / Math.max(1, n - 1);
    let val = 0;
    if (len > 4) {
      const fPos = Math.pow(u, 1.52) * (len * 0.70);
      const i0 = Math.min(len - 1, Math.floor(fPos));
      const i1 = Math.min(len - 1, i0 + 1);
      const frac = fPos - i0;
      const s0 = spec ? (spec[i0] || 0) : ((freq[i0] || 0) / 255);
      const s1 = spec ? (spec[i1] || 0) : ((freq[i1] || 0) / 255);
      val = s0 + (s1 - s0) * frac;
    }
    outRaw[i] = Math.max(0, Math.min(1.2, val));
  }
  return outSmooth ? smoothSpectrumSavitzkyGolay(outRaw, outSmooth) : smoothSpectrumSavitzkyGolay(outRaw);
}

/**
 * High-DPI / 5K renderer for all 6 custom EQ Line overlay styles:
 *   `'silk'`, `'trace'`, `'horizon'`, `'mirror'`, `'bars'`, `'multiband'`.
 */
export function renderUnifiedEqOverlay(ctx, width, height, dpr, eqMode, bins, opts = null) {
  const mode = normalizeEqMode(eqMode);
  if (mode === 'off' || mode === 'preset') return false;
  const n = bins.length;
  if (n < 4) return false;

  const rgb = (opts && opts.rgb) ? opts.rgb : DEFAULT_EQ_RGB;
  const r = rgb[0];
  const g = rgb[1];
  const b = rgb[2];
  _syncEqPaletteStrings(r, g, b);

  const padX = width * 0.045;
  const drawW = width - padX * 2;
  const baseY = mode === 'horizon'
    ? height * 0.885
    : (mode === 'mirror' ? height * 0.84 : height * 0.855);
  const maxAmp = height * (
    mode === 'horizon' ? 0.105
      : mode === 'trace' ? 0.125
        : mode === 'mirror' ? 0.095
          : 0.145
  );

  // Build smoothed control points with gentle Hann window edge feather (zero allocations)
  if (_eqCtrlXScratch.length < n) {
    _eqCtrlXScratch = new Float32Array(n);
    _eqCtrlYScratch = new Float32Array(n);
  }
  const ctrlX = _eqCtrlXScratch;
  const ctrlY = _eqCtrlYScratch;
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const edgeWindow = 0.16 + 0.84 * Math.sin(u * Math.PI);
    const mag = Math.pow(Math.max(0, bins[i]), 0.90) * edgeWindow;
    ctrlX[i] = padX + u * drawW;
    ctrlY[i] = baseY - mag * maxAmp;
  }

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (mode === 'mirror' || mode === 'bars') {
    // High-DPI precision studio micro-bars (symmetrically mirrored for 'mirror', upward for 'bars')
    const barCount = Math.min(64, Math.max(36, Math.round(drawW / (14 * dpr))));
    const step = drawW / barCount;
    const barW = Math.max(2 * dpr, step * 0.56);
    const radius = Math.min(barW * 0.45, 3 * dpr);

    // Subtle centerline rule
    ctx.beginPath();
    ctx.moveTo(padX, baseY);
    ctx.lineTo(padX + drawW, baseY);
    ctx.strokeStyle = _eqColorCenter;
    ctx.lineWidth = 1.0 * dpr;
    ctx.stroke();

    const isMirror = mode === 'mirror';
    const stop2 = isMirror ? _eqColorStop2Mirror : _eqColorStop2Bars;
    const ampMul = isMirror ? 1.0 : 1.15;
    for (let i = 0; i < barCount; i++) {
      const u = (i + 0.5) / barCount;
      const bi = Math.min(n - 1, Math.floor(u * (n - 1)));
      const edgeWindow = 0.20 + 0.80 * Math.sin(u * Math.PI);
      const amp = Math.pow(Math.max(0, bins[bi]), 0.88) * edgeWindow;
      const hUp = Math.max(1.5 * dpr, amp * maxAmp * ampMul);
      const x = padX + i * step + (step - barW) * 0.5;

      const grad = ctx.createLinearGradient(0, baseY - hUp, 0, baseY + (isMirror ? hUp * 0.62 : 0));
      grad.addColorStop(0, _eqColorStop0);
      grad.addColorStop(0.55, _eqColorStop1);
      grad.addColorStop(1, stop2);
      ctx.fillStyle = grad;

      const yTop = baseY - hUp;
      const totalH = isMirror ? hUp * 1.60 : hUp;
      ctx.beginPath();
      ctx.roundRect(x, yTop, barW, totalH, radius);
      ctx.fill();

      // Luminous peak cap glint
      ctx.fillStyle = _eqColorCap;
      ctx.fillRect(x, yTop - 2.2 * dpr, barW, 1.5 * dpr);
    }
    ctx.restore();
    return true;
  }

  // Catmull-Rom cubic spline curve for 'silk', 'trace', 'horizon', 'multiband' (zero allocations)
  const segs = 4;
  const total = (n - 1) * segs + 1;
  if (_eqSplineScratch.xs.length < total) {
    _eqSplineScratch.xs = new Float32Array(total);
    _eqSplineScratch.ys = new Float32Array(total);
  }
  const spX = _eqSplineScratch.xs;
  const spY = _eqSplineScratch.ys;
  _sampleCatmullRomInto(ctrlX, ctrlY, n, segs, spX, spY);

  if (mode === 'multiband') {
    // 4-band studio gradient (Sub Amber -> Low-Mid Cyan -> Presence Violet -> Air Pearl)
    const bandGrad = ctx.createLinearGradient(padX, 0, padX + drawW, 0);
    bandGrad.addColorStop(0.00, 'rgba(245, 158, 11, 0.94)');
    bandGrad.addColorStop(0.28, 'rgba(56, 189, 248, 0.94)');
    bandGrad.addColorStop(0.64, 'rgba(139, 92, 246, 0.94)');
    bandGrad.addColorStop(1.00, 'rgba(244, 114, 182, 0.94)');

    const fillGrad = ctx.createLinearGradient(padX, 0, padX + drawW, 0);
    fillGrad.addColorStop(0.00, 'rgba(245, 158, 11, 0.22)');
    fillGrad.addColorStop(0.28, 'rgba(56, 189, 248, 0.22)');
    fillGrad.addColorStop(0.64, 'rgba(139, 92, 246, 0.22)');
    fillGrad.addColorStop(1.00, 'rgba(244, 114, 182, 0.20)');

    _traceSpline(ctx, spX, spY, total, baseY, 1.0);
    ctx.lineTo(spX[total - 1], baseY);
    ctx.lineTo(spX[0], baseY);
    ctx.closePath();
    ctx.fillStyle = fillGrad;
    ctx.fill();

    // Subtle crossover guide ticks (120Hz, 1kHz, 6kHz)
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1.0 * dpr;
    for (let i = 0; i < MULTIBAND_CROSSOVER_FRACS.length; i++) {
      const gx = padX + drawW * MULTIBAND_CROSSOVER_FRACS[i];
      ctx.beginPath();
      ctx.moveTo(gx, baseY - maxAmp * 0.88);
      ctx.lineTo(gx, baseY + 4 * dpr);
      ctx.stroke();
    }

    // Outer optical bloom + crisp studio core
    _traceSpline(ctx, spX, spY, total, baseY, 1.0);
    ctx.strokeStyle = bandGrad;
    ctx.globalAlpha = 0.34;
    ctx.lineWidth = 6.0 * dpr;
    ctx.stroke();

    ctx.globalAlpha = 0.96;
    _traceSpline(ctx, spX, spY, total, baseY, 1.0);
    ctx.strokeStyle = bandGrad;
    ctx.lineWidth = 2.0 * dpr;
    ctx.stroke();

    // Subtle baseline
    ctx.beginPath();
    ctx.moveTo(padX, baseY);
    ctx.lineTo(padX + drawW, baseY);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1.0 * dpr;
    ctx.stroke();

    ctx.restore();
    return true;
  }

  if (mode === 'silk' || mode === 'horizon') {
    _traceSpline(ctx, spX, spY, total, baseY, 1.0);
    ctx.lineTo(spX[total - 1], baseY);
    ctx.lineTo(spX[0], baseY);
    ctx.closePath();
    const areaGrad = ctx.createLinearGradient(0, baseY - maxAmp, 0, baseY);
    areaGrad.addColorStop(0, mode === 'horizon' ? _eqColorAreaHorizon : _eqColorAreaSilk);
    areaGrad.addColorStop(1, _eqColorAreaZero);
    ctx.fillStyle = areaGrad;
    ctx.fill();
  }

  // Soft wide optical halo
  _traceSpline(ctx, spX, spY, total, baseY, 1.0);
  ctx.strokeStyle = mode === 'trace' ? _eqColorHaloTrace : _eqColorHalo;
  ctx.lineWidth = (mode === 'trace' ? 4.2 : 6.2) * dpr;
  ctx.stroke();

  // Crisp HiDPI luminous core stroke
  _traceSpline(ctx, spX, spY, total, baseY, 1.0);
  ctx.strokeStyle = _eqColorCore;
  ctx.lineWidth = (mode === 'trace' ? 1.55 : mode === 'horizon' ? 1.75 : 2.15) * dpr;
  ctx.stroke();

  // Subtle translucent silk under-echo for 'silk', crisp calibrated baseline for 'trace'/'horizon'
  if (mode === 'silk') {
    _traceSpline(ctx, spX, spY, total, baseY, 0.56);
    ctx.strokeStyle = _eqColorEcho;
    ctx.lineWidth = 1.2 * dpr;
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(padX, baseY);
    ctx.lineTo(padX + drawW, baseY);
    ctx.strokeStyle = _eqColorBase;
    ctx.lineWidth = 1.0 * dpr;
    ctx.stroke();
  }

  ctx.restore();
  return true;
}
