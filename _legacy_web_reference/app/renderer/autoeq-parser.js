// Sonora — EqualizerAPO / AutoEQ Profile Parser & Exact RBJ Magnitude Evaluator
// Supports parametric Filter lines (PK/PEQ/LSC/LS/LSQ/HSC/HS/HSQ, Q or BW Oct) and
// GraphicEQ piecewise log-frequency curves interpolated onto the 10-band ISO grid.

const ISO_FREQS_10 = Object.freeze([31.25, 62.5, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]);
const ISO_GRAPHIC_Q = 1.41421356;

const FILTER_TYPE_MAP = Object.freeze({
  PK: 'peaking',
  PEQ: 'peaking',
  LSC: 'lowshelf',
  LS: 'lowshelf',
  LSQ: 'lowshelf',
  HSC: 'highshelf',
  HS: 'highshelf',
  HSQ: 'highshelf',
});

function clamp(val, lo, hi) {
  return val < lo ? lo : (val > hi ? hi : val);
}

function roundTo(val, decimals = 2) {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

function computeRbjBiquad(type, freqHz, qVal, gainDb, sampleRate) {
  const sr = Math.max(8000, Number(sampleRate) || 48000);
  const f0 = clamp(Number(freqHz) || 1000, 10, sr * 0.485);
  const Q = clamp(Number(qVal) || 0.7071, 0.15, 18.0);
  const db = Number.isFinite(Number(gainDb)) ? Number(gainDb) : 0;

  if (Math.abs(db) < 1e-4) {
    return [1, 0, 0, 0, 0];
  }

  const A = Math.pow(10, db / 40);
  const w0 = (2 * Math.PI * f0) / sr;
  const cosw = Math.cos(w0);
  const sinw = Math.sin(w0);
  const alpha = sinw / (2 * Q);

  let b0 = 1;
  let b1 = 0;
  let b2 = 0;
  let a0 = 1;
  let a1 = 0;
  let a2 = 0;

  if (type === 'lowshelf') {
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
    b0 = A * ((A + 1) - (A - 1) * cosw + twoSqrtAAlpha);
    b1 = 2 * A * ((A - 1) - (A + 1) * cosw);
    b2 = A * ((A + 1) - (A - 1) * cosw - twoSqrtAAlpha);
    a0 = (A + 1) + (A - 1) * cosw + twoSqrtAAlpha;
    a1 = -2 * ((A - 1) + (A + 1) * cosw);
    a2 = (A + 1) + (A - 1) * cosw - twoSqrtAAlpha;
  } else if (type === 'highshelf') {
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
    b0 = A * ((A + 1) + (A - 1) * cosw + twoSqrtAAlpha);
    b1 = -2 * A * ((A - 1) + (A + 1) * cosw);
    b2 = A * ((A + 1) + (A - 1) * cosw - twoSqrtAAlpha);
    a0 = (A + 1) - (A - 1) * cosw + twoSqrtAAlpha;
    a1 = 2 * ((A - 1) - (A + 1) * cosw);
    a2 = (A + 1) - (A - 1) * cosw - twoSqrtAAlpha;
  } else {
    b0 = 1 + alpha * A;
    b1 = -2 * cosw;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cosw;
    a2 = 1 - alpha / A;
  }

  const invA0 = 1 / a0;
  return [b0 * invA0, b1 * invA0, b2 * invA0, a1 * invA0, a2 * invA0];
}

function evalSingleBiquadMagDb(coeffs, freqHz, sampleRate) {
  const [b0, b1, b2, a1, a2] = coeffs;
  const w = (2 * Math.PI * freqHz) / sampleRate;
  const cos1 = Math.cos(w);
  const sin1 = Math.sin(w);
  const cos2 = Math.cos(2 * w);
  const sin2 = Math.sin(2 * w);
  const numR = b0 + b1 * cos1 + b2 * cos2;
  const numI = -(b1 * sin1 + b2 * sin2);
  const denR = 1 + a1 * cos1 + a2 * cos2;
  const denI = -(a1 * sin1 + a2 * sin2);
  const magSq = (numR * numR + numI * numI) / Math.max(1e-24, denR * denR + denI * denI);
  return 10 * Math.log10(Math.max(1e-24, magSq));
}

function bwOctToQ(bwOct) {
  const bw = Math.max(0.05, Number(bwOct) || 1.0);
  return clamp(1 / (2 * Math.sinh((Math.LN2 / 2) * bw)), 0.15, 18.0);
}

function computePeakCascadeGainDb(filters, sampleRate = 48000) {
  const compiled = [];
  for (let i = 0; i < filters.length; i++) {
    const f = filters[i];
    if (!f || f.enabled === false || Math.abs(f.gainDb) < 1e-4) continue;
    compiled.push(computeRbjBiquad(f.type, f.freq, f.q, f.gainDb, sampleRate));
  }
  if (compiled.length === 0) return 0;

  let peakDb = 0;
  const steps = 160;
  const logMin = Math.log10(20);
  const logMax = Math.log10(20000);
  for (let s = 0; s <= steps; s++) {
    const f = Math.pow(10, logMin + (logMax - logMin) * (s / steps));
    let db = 0;
    for (let j = 0; j < compiled.length; j++) {
      db += evalSingleBiquadMagDb(compiled[j], f, sampleRate);
    }
    if (db > peakDb) peakDb = db;
  }
  return peakDb;
}

function interpolateGraphicEqLog(points, targetFreqs) {
  const sorted = [...points].sort((a, b) => a.freq - b.freq);
  const out = new Array(targetFreqs.length);
  for (let i = 0; i < targetFreqs.length; i++) {
    const f = targetFreqs[i];
    if (f <= sorted[0].freq) {
      out[i] = clamp(roundTo(sorted[0].gainDb, 2), -12, 12);
      continue;
    }
    const last = sorted[sorted.length - 1];
    if (f >= last.freq) {
      out[i] = clamp(roundTo(last.gainDb, 2), -12, 12);
      continue;
    }
    let lo = 0;
    let hi = sorted.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid].freq <= f) lo = mid;
      else hi = mid;
    }
    const p0 = sorted[lo];
    const p1 = sorted[hi];
    const t = (Math.log(f) - Math.log(p0.freq)) / Math.max(1e-9, Math.log(p1.freq) - Math.log(p0.freq));
    const g = p0.gainDb + (p1.gainDb - p0.gainDb) * t;
    out[i] = clamp(roundTo(g, 2), -12, 12);
  }
  return out;
}

/**
 * Evaluate exact RBJ biquad cascade magnitude response (in dB, including preampDb) at freqHz.
 */
export function evaluateAutoEqMagnitudeDb(profile, freqHz, sampleRate = 48000) {
  if (!profile || !Number.isFinite(Number(freqHz)) || Number(freqHz) <= 0) {
    return 0;
  }
  const f = Number(freqHz);
  const sr = Math.max(8000, Number(sampleRate) || 48000);
  let totalDb = Number.isFinite(Number(profile.preampDb)) ? Number(profile.preampDb) : 0;

  const filters = Array.isArray(profile.filters) ? profile.filters : [];
  for (let i = 0; i < filters.length; i++) {
    const band = filters[i];
    if (!band || band.enabled === false) continue;
    const gainDb = Number(band.gainDb);
    if (!Number.isFinite(gainDb) || Math.abs(gainDb) < 1e-4) continue;
    const coeffs = computeRbjBiquad(band.type || 'peaking', band.freq, band.q, gainDb, sr);
    totalDb += evalSingleBiquadMagDb(coeffs, f, sr);
  }

  return Number.isFinite(totalDb) ? totalDb : 0;
}

/**
 * Parse EqualizerAPO / AutoEQ parametric or GraphicEQ profile text.
 * Never throws; returns `{ ok: false, error, filters: [], graphicEq10: [...zeros], preampDb: 0 }` on invalid input.
 */
export function parseAutoEqText(text, { name = 'AutoEQ Profile' } = {}) {
  const emptyGraphic = Array(10).fill(0);
  if (typeof text !== 'string' || !text.trim()) {
    return {
      ok: false,
      error: 'Empty AutoEQ profile text.',
      filters: [],
      graphicEq10: emptyGraphic,
      preampDb: 0,
    };
  }

  const lines = text.split(/\r?\n/);
  let explicitPreampDb = null;
  const parametricFilters = [];
  let graphicEqPoints = null;

  const preampRe = /^\s*Preamp\s*:\s*([+-]?\d+(?:\.\d+)?)\s*dB\b/i;
  const filterRe = /^\s*Filter\s+\d+\s*:\s*(ON|OFF)\s+(PK|PEQ|LSC|LS|LSQ|HSC|HS|HSQ)\s+Fc\s+(\d+(?:\.\d+)?)\s*Hz\s+Gain\s+([+-]?\d+(?:\.\d+)?)\s*dB(?:\s+(?:Q\s+(\d+(?:\.\d+)?)|BW\s+Oct\s+(\d+(?:\.\d+)?)))?/i;
  const graphicEqRe = /^\s*GraphicEQ\s*:\s*(.+)$/i;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine || rawLine.startsWith('#') || rawLine.startsWith('//')) continue;

    const pm = preampRe.exec(rawLine);
    if (pm) {
      const val = Number(pm[1]);
      if (Number.isFinite(val)) explicitPreampDb = clamp(val, -24, 12);
      continue;
    }

    const fm = filterRe.exec(rawLine);
    if (fm) {
      const isOn = fm[1].toUpperCase() === 'ON';
      if (!isOn) continue;
      const type = FILTER_TYPE_MAP[fm[2].toUpperCase()] || 'peaking';
      const freq = Number(fm[3]);
      const gainDb = Number(fm[4]);
      const rawQ = fm[5] !== undefined ? Number(fm[5]) : null;
      const rawBw = fm[6] !== undefined ? Number(fm[6]) : null;
      const q = rawQ !== null && Number.isFinite(rawQ)
        ? clamp(rawQ, 0.15, 18.0)
        : (rawBw !== null && Number.isFinite(rawBw) ? bwOctToQ(rawBw) : 0.7071);

      if (Number.isFinite(freq) && freq >= 10 && freq <= 24000 && Number.isFinite(gainDb)) {
        parametricFilters.push({
          type,
          freq,
          gainDb: clamp(gainDb, -24, 24),
          q,
          enabled: true,
        });
      }
      continue;
    }

    const gm = graphicEqRe.exec(rawLine);
    if (gm) {
      const pairs = gm[1].split(';');
      const parsedPts = [];
      for (let p = 0; p < pairs.length; p++) {
        const parts = pairs[p].trim().split(/\s+/);
        if (parts.length < 2) continue;
        const f = Number(parts[0]);
        const g = Number(parts[1]);
        if (Number.isFinite(f) && f >= 10 && f <= 24000 && Number.isFinite(g)) {
          parsedPts.push({ freq: f, gainDb: clamp(g, -24, 24) });
        }
      }
      if (parsedPts.length >= 2) {
        graphicEqPoints = parsedPts;
      }
    }
  }

  const profileName = String(name || 'AutoEQ Profile').trim() || 'AutoEQ Profile';

  if (parametricFilters.length > 0) {
    const baseProfile = { preampDb: 0, filters: parametricFilters };
    const graphicEq10 = ISO_FREQS_10.map((hz) => clamp(roundTo(evaluateAutoEqMagnitudeDb(baseProfile, hz, 48000), 2), -12, 12));
    const autoPreamp = -Math.max(0, roundTo(computePeakCascadeGainDb(parametricFilters, 48000), 2));
    const preampDb = explicitPreampDb !== null ? roundTo(explicitPreampDb, 2) : clamp(autoPreamp, -24, 0);
    return {
      ok: true,
      name: profileName,
      format: 'parametric',
      preampDb,
      filters: parametricFilters,
      graphicEq10,
      summary: `Parametric · ${parametricFilters.length} band${parametricFilters.length === 1 ? '' : 's'} · Preamp ${preampDb >= 0 ? '+' : ''}${preampDb.toFixed(1)} dB`,
    };
  }

  if (graphicEqPoints && graphicEqPoints.length >= 2) {
    const graphicEq10 = interpolateGraphicEqLog(graphicEqPoints, ISO_FREQS_10);
    const filters = ISO_FREQS_10.map((freq, idx) => ({
      type: 'peaking',
      freq,
      gainDb: graphicEq10[idx],
      q: ISO_GRAPHIC_Q,
      enabled: true,
    }));
    let maxPtGain = 0;
    for (let i = 0; i < graphicEqPoints.length; i++) {
      if (graphicEqPoints[i].gainDb > maxPtGain) maxPtGain = graphicEqPoints[i].gainDb;
    }
    const peakCascade = computePeakCascadeGainDb(filters, 48000);
    const autoPreamp = -Math.max(0, roundTo(Math.max(maxPtGain, peakCascade), 2));
    const preampDb = explicitPreampDb !== null ? roundTo(explicitPreampDb, 2) : clamp(autoPreamp, -24, 0);
    return {
      ok: true,
      name: profileName,
      format: 'graphic',
      preampDb,
      filters,
      graphicEq10,
      summary: `GraphicEQ · 10-band ISO · Preamp ${preampDb >= 0 ? '+' : ''}${preampDb.toFixed(1)} dB`,
    };
  }

  return {
    ok: false,
    error: 'No valid EqualizerAPO Filter or GraphicEQ directives found.',
    filters: [],
    graphicEq10: emptyGraphic,
    preampDb: 0,
  };
}

export const BUILTIN_AUTOEQ_PROFILES = Object.freeze([
  Object.freeze({
    id: 'harman-hd650',
    name: 'Sennheiser HD 650 (Harman Over-Ear)',
    text: [
      'Preamp: -6.4 dB',
      'Filter 1: ON LSC Fc 105 Hz Gain 6.0 dB Q 0.70',
      'Filter 2: ON PK Fc 220 Hz Gain -1.8 dB Q 1.10',
      'Filter 3: ON PK Fc 1180 Hz Gain -1.1 dB Q 1.60',
      'Filter 4: ON PK Fc 2450 Hz Gain 2.3 dB Q 1.80',
      'Filter 5: ON PK Fc 3650 Hz Gain -1.5 dB Q 2.60',
      'Filter 6: ON PK Fc 5150 Hz Gain 3.4 dB Q 2.20',
      'Filter 7: ON PK Fc 7400 Hz Gain -1.2 dB Q 3.50',
      'Filter 8: ON HSC Fc 10000 Hz Gain 2.5 dB Q 0.70',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'harman-dt1990',
    name: 'Beyerdynamic DT 1990 Pro (Harman Over-Ear)',
    text: [
      'Preamp: -5.8 dB',
      'Filter 1: ON LSC Fc 105 Hz Gain 5.4 dB Q 0.70',
      'Filter 2: ON PK Fc 190 Hz Gain -2.2 dB Q 1.40',
      'Filter 3: ON PK Fc 1350 Hz Gain -1.4 dB Q 2.00',
      'Filter 4: ON PK Fc 2750 Hz Gain 2.6 dB Q 1.70',
      'Filter 5: ON PK Fc 4200 Hz Gain -2.8 dB Q 3.20',
      'Filter 6: ON PK Fc 6100 Hz Gain 1.8 dB Q 2.40',
      'Filter 7: ON PK Fc 8300 Hz Gain -6.1 dB Q 4.50',
      'Filter 8: ON HSC Fc 10000 Hz Gain -2.0 dB Q 0.70',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'harman-lcdx',
    name: 'Audeze LCD-X (Harman Over-Ear)',
    text: [
      'Preamp: -7.2 dB',
      'Filter 1: ON LSC Fc 105 Hz Gain 5.8 dB Q 0.70',
      'Filter 2: ON PK Fc 280 Hz Gain -1.5 dB Q 1.20',
      'Filter 3: ON PK Fc 980 Hz Gain -2.4 dB Q 1.70',
      'Filter 4: ON PK Fc 2150 Hz Gain 3.8 dB Q 1.50',
      'Filter 5: ON PK Fc 3950 Hz Gain 6.2 dB Q 1.80',
      'Filter 6: ON PK Fc 5850 Hz Gain -2.9 dB Q 3.10',
      'Filter 7: ON PK Fc 8800 Hz Gain -1.8 dB Q 3.80',
      'Filter 8: ON HSC Fc 10000 Hz Gain 1.5 dB Q 0.70',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'harman-hd600',
    name: 'Sennheiser HD 600 (Harman Over-Ear)',
    text: [
      'Preamp: -6.8 dB',
      'Filter 1: ON LSC Fc 105 Hz Gain 6.5 dB Q 0.70',
      'Filter 2: ON PK Fc 210 Hz Gain -1.3 dB Q 1.20',
      'Filter 3: ON PK Fc 1150 Hz Gain -0.9 dB Q 1.80',
      'Filter 4: ON PK Fc 3200 Hz Gain -1.6 dB Q 2.20',
      'Filter 5: ON PK Fc 5450 Hz Gain 2.1 dB Q 2.60',
      'Filter 6: ON PK Fc 7200 Hz Gain -1.4 dB Q 3.40',
      'Filter 7: ON HSC Fc 10000 Hz Gain 2.2 dB Q 0.70',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'harman-hd800s',
    name: 'Sennheiser HD 800 S (Harman Over-Ear)',
    text: [
      'Preamp: -6.2 dB',
      'Filter 1: ON LSC Fc 105 Hz Gain 5.8 dB Q 0.70',
      'Filter 2: ON PK Fc 195 Hz Gain -1.6 dB Q 1.40',
      'Filter 3: ON PK Fc 1250 Hz Gain -1.2 dB Q 1.80',
      'Filter 4: ON PK Fc 2150 Hz Gain 3.1 dB Q 1.60',
      'Filter 5: ON PK Fc 4100 Hz Gain 1.8 dB Q 2.40',
      'Filter 6: ON PK Fc 6050 Hz Gain -4.6 dB Q 3.50',
      'Filter 7: ON PK Fc 8600 Hz Gain -1.5 dB Q 4.00',
      'Filter 8: ON HSC Fc 10000 Hz Gain -1.4 dB Q 0.70',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'harman-meze-109-pro',
    name: 'Meze 109 Pro (Harman Over-Ear)',
    text: [
      'Preamp: -4.8 dB',
      'Filter 1: ON LSC Fc 105 Hz Gain 1.6 dB Q 0.70',
      'Filter 2: ON PK Fc 135 Hz Gain -2.9 dB Q 1.15',
      'Filter 3: ON PK Fc 520 Hz Gain 1.2 dB Q 1.80',
      'Filter 4: ON PK Fc 1650 Hz Gain 2.6 dB Q 1.50',
      'Filter 5: ON PK Fc 3800 Hz Gain 2.4 dB Q 2.10',
      'Filter 6: ON PK Fc 7200 Hz Gain -4.2 dB Q 3.20',
      'Filter 7: ON PK Fc 10500 Hz Gain -2.0 dB Q 2.80',
      'Filter 8: ON HSC Fc 10000 Hz Gain -2.1 dB Q 0.70',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'harman-meze-empyrean',
    name: 'Meze Empyrean (Harman Over-Ear)',
    text: [
      'Preamp: -5.5 dB',
      'Filter 1: ON LSC Fc 105 Hz Gain 3.8 dB Q 0.70',
      'Filter 2: ON PK Fc 215 Hz Gain -3.4 dB Q 1.10',
      'Filter 3: ON PK Fc 1080 Hz Gain -1.6 dB Q 1.70',
      'Filter 4: ON PK Fc 2950 Hz Gain 3.7 dB Q 1.45',
      'Filter 5: ON PK Fc 4400 Hz Gain 2.5 dB Q 2.20',
      'Filter 6: ON PK Fc 6850 Hz Gain -2.6 dB Q 3.10',
      'Filter 7: ON PK Fc 8400 Hz Gain -1.2 dB Q 3.80',
      'Filter 8: ON HSC Fc 10000 Hz Gain 2.3 dB Q 0.70',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'harman-sony-mdr-z1r',
    name: 'Sony MDR-Z1R (Harman Over-Ear)',
    text: [
      'Preamp: -6.0 dB',
      'Filter 1: ON LSC Fc 105 Hz Gain 2.2 dB Q 0.70',
      'Filter 2: ON PK Fc 175 Hz Gain -4.8 dB Q 1.05',
      'Filter 3: ON PK Fc 320 Hz Gain -1.6 dB Q 1.80',
      'Filter 4: ON PK Fc 1150 Hz Gain -1.1 dB Q 1.70',
      'Filter 5: ON PK Fc 3050 Hz Gain 4.9 dB Q 1.40',
      'Filter 6: ON PK Fc 6000 Hz Gain -3.6 dB Q 3.00',
      'Filter 7: ON PK Fc 9200 Hz Gain -3.2 dB Q 4.00',
      'Filter 8: ON HSC Fc 10000 Hz Gain -1.2 dB Q 0.70',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'harman-sony-mdr-7506',
    name: 'Sony MDR-7506 (Harman Over-Ear)',
    text: [
      'Preamp: -5.2 dB',
      'Filter 1: ON LSC Fc 105 Hz Gain 4.6 dB Q 0.70',
      'Filter 2: ON PK Fc 220 Hz Gain -2.2 dB Q 1.30',
      'Filter 3: ON PK Fc 1180 Hz Gain -2.0 dB Q 1.90',
      'Filter 4: ON PK Fc 3300 Hz Gain -3.6 dB Q 2.40',
      'Filter 5: ON PK Fc 5150 Hz Gain -2.4 dB Q 2.80',
      'Filter 6: ON PK Fc 8800 Hz Gain -4.5 dB Q 3.50',
      'Filter 7: ON HSC Fc 10000 Hz Gain -1.5 dB Q 0.70',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'harman-arya-stealth',
    name: 'Hifiman Arya Stealth (Harman Over-Ear)',
    text: [
      'Preamp: -5.8 dB',
      'Filter 1: ON LSC Fc 105 Hz Gain 5.3 dB Q 0.70',
      'Filter 2: ON PK Fc 240 Hz Gain -0.8 dB Q 1.40',
      'Filter 3: ON PK Fc 1750 Hz Gain 3.6 dB Q 1.60',
      'Filter 4: ON PK Fc 3150 Hz Gain -1.4 dB Q 2.60',
      'Filter 5: ON PK Fc 4850 Hz Gain -2.2 dB Q 3.00',
      'Filter 6: ON PK Fc 6600 Hz Gain -2.1 dB Q 3.40',
      'Filter 7: ON PK Fc 8900 Hz Gain -1.2 dB Q 4.20',
      'Filter 8: ON HSC Fc 10000 Hz Gain -2.2 dB Q 0.70',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'studio-flat-diffuse',
    name: 'Studio Flat (Diffuse-Field)',
    text: [
      'Preamp: -3.2 dB',
      'Filter 1: ON LSC Fc 95 Hz Gain 1.8 dB Q 0.71',
      'Filter 2: ON PK Fc 250 Hz Gain -1.2 dB Q 1.41',
      'Filter 3: ON PK Fc 1000 Hz Gain 0.6 dB Q 1.41',
      'Filter 4: ON PK Fc 3000 Hz Gain 2.4 dB Q 1.60',
      'Filter 5: ON PK Fc 6500 Hz Gain -1.8 dB Q 2.80',
      'Filter 6: ON HSC Fc 10000 Hz Gain -0.8 dB Q 0.71',
    ].join('\n'),
  }),
]);

