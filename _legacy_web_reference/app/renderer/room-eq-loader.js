// Sonora — Room / Speaker Calibration EQ Loader, Nyquist-Decramped Biquads & Per-Sink Mapper
// Supports REW (.txt), Equalizer APO (Filter / Preamp / GraphicEQ), and JSON calibration curves.
// Pure ES module with zero raw localStorage literals and injectable storage adapter support.

export const MAX_ROOM_EQ_BANDS = 12;

const ROOM_ISO_FREQS_12 = Object.freeze([
  31.25, 62.5, 100, 160, 250, 500, 1000, 2000, 4000, 8000, 12000, 16000,
]);
const ROOM_GRAPHIC_Q = 1.4142135623730951;
const DEFAULT_SINK_STORAGE_KEY = 'sonora.sinkCalibrations.v1';

const ROOM_FILTER_TYPE_MAP = Object.freeze({
  PK: 'peaking',
  PEQ: 'peaking',
  MODAL: 'peaking',
  LS: 'lowshelf',
  LSC: 'lowshelf',
  LSQ: 'lowshelf',
  'LS 6DB': 'lowshelf',
  'LS 12DB': 'lowshelf',
  HS: 'highshelf',
  HSC: 'highshelf',
  HSQ: 'highshelf',
  'HS 6DB': 'highshelf',
  'HS 12DB': 'highshelf',
  LP: 'lowpass',
  LPQ: 'lowpass',
  HP: 'highpass',
  HPQ: 'highpass',
});

function clamp(val, lo, hi) {
  return val < lo ? lo : (val > hi ? hi : val);
}

function roundTo(val, decimals = 2) {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

function bwOctToQ(bwOct) {
  const bw = Math.max(0.05, Number(bwOct) || 1.0);
  return clamp(1 / (2 * Math.sinh((Math.LN2 / 2) * bw)), 0.15, 18.0);
}

function normalizeFilterType(rawType) {
  const s = String(rawType ?? '').trim();
  const upper = s.toUpperCase();
  if (ROOM_FILTER_TYPE_MAP[upper]) return ROOM_FILTER_TYPE_MAP[upper];
  const lower = s.toLowerCase();
  if (
    lower === 'peaking' ||
    lower === 'lowshelf' ||
    lower === 'highshelf' ||
    lower === 'lowpass' ||
    lower === 'highpass' ||
    lower === 'bandpass'
  ) {
    return lower;
  }
  return 'peaking';
}

function computeStandardRbjCoeffs(type, f0, Q, db, sr) {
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
  } else if (type === 'lowpass') {
    b0 = (1 - cosw) * 0.5;
    b1 = 1 - cosw;
    b2 = (1 - cosw) * 0.5;
    a0 = 1 + alpha;
    a1 = -2 * cosw;
    a2 = 1 - alpha;
  } else if (type === 'highpass') {
    b0 = (1 + cosw) * 0.5;
    b1 = -(1 + cosw);
    b2 = (1 + cosw) * 0.5;
    a0 = 1 + alpha;
    a1 = -2 * cosw;
    a2 = 1 - alpha;
  } else if (type === 'bandpass') {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
    a0 = 1 + alpha;
    a1 = -2 * cosw;
    a2 = 1 - alpha;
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

function isStableBiquad(b0, b1, b2, a1, a2) {
  return (
    Number.isFinite(b0) &&
    Number.isFinite(b1) &&
    Number.isFinite(b2) &&
    Number.isFinite(a1) &&
    Number.isFinite(a2) &&
    Math.abs(a2) < 0.999999 &&
    Math.abs(a1) < 0.999999 + a2
  );
}

function computeDecrampedBoost(type, f0, Q, absDb, sr) {
  const G = Math.pow(10, absDb / 20);
  const A = Math.sqrt(G);
  const w0a = (2 * Math.PI * f0) / sr;
  const un = (sr * 0.5) / f0;
  const un2 = un * un;

  let g1Sq;
  let wp;
  let sigma;
  let targetAtW0Sq;

  if (type === 'peaking') {
    const oneMinusUn2 = 1 - un2;
    const sq = oneMinusUn2 * oneMinusUn2;
    const nTerm = (A * un) / Q;
    const dTerm = un / (A * Q);
    g1Sq = (sq + nTerm * nTerm) / Math.max(1e-18, sq + dTerm * dTerm);
    wp = w0a;
    sigma = wp / (2 * Q * A);
    targetAtW0Sq = G * G;
  } else {
    // highshelf analog prototype matching DC=1, Nyquist=H_a(sr/2), and f0=sqrt(G)
    const sqrtA = Math.sqrt(A);
    const numRe = 1 - A * un2;
    const denRe = A - un2;
    const midTerm = (sqrtA * un) / Q;
    const midSq = midTerm * midTerm;
    g1Sq = (A * A * (numRe * numRe + midSq)) / Math.max(1e-18, denRe * denRe + midSq);
    wp = w0a * sqrtA;
    sigma = wp / (2 * Q);
    targetAtW0Sq = G;
  }

  const wd2 = wp * wp - sigma * sigma;
  const expNegS = Math.exp(-sigma);
  const a1 = wd2 > 0
    ? -2 * expNegS * Math.cos(Math.sqrt(wd2))
    : -2 * expNegS * Math.cosh(Math.sqrt(-wd2));
  const a2 = Math.exp(-2 * sigma);

  const cosw = Math.cos(w0a);
  const phi0 = 0.5 + 0.5 * cosw;
  const phi1 = 0.5 - 0.5 * cosw;
  const phi01 = phi0 * phi1;
  if (phi01 < 1e-12) return null;

  const A0 = (1 + a1 + a2) * (1 + a1 + a2);
  const A1 = (1 - a1 + a2) * (1 - a1 + a2);
  const A2 = -16 * a2;
  const denomW0 = A0 * phi0 + A1 * phi1 + A2 * phi01;

  const B0 = A0;
  const B1 = A1 * g1Sq;
  const B2 = (targetAtW0Sq * denomW0 - B0 * phi0 - B1 * phi1) / phi01;

  const sqrtB0 = Math.sqrt(Math.max(0, B0));
  const sqrtB1 = Math.sqrt(Math.max(0, B1));
  const sSum = 0.5 * (sqrtB0 + sqrtB1);
  const b1 = 0.5 * (sqrtB0 - sqrtB1);
  const disc = sSum * sSum + B2 * 0.25;
  if (!Number.isFinite(disc) || disc < 0) return null;

  const b0 = 0.5 * (sSum + Math.sqrt(disc));
  const b2 = sSum - b0;
  if (!isStableBiquad(b0, b1, b2, a1, a2)) return null;
  return [b0, b1, b2, a1, a2];
}

/**
 * Compute Nyquist-decramped biquad coefficients [b0, b1, b2, a1, a2] using
 * Orfanidis/Vicanek-inspired analog-matched HF Q/shelf pre-warping for f0 > 0.1 * sr,
 * falling back smoothly to standard RBJ at lower frequencies or non-peaking/shelf types.
 */
export function computeDecrampedBiquadCoeffs(type, freqHz, qVal, gainDb, sampleRate = 48000) {
  const sr = clamp(Number(sampleRate) || 48000, 8000, 384000);
  const f0 = clamp(Number(freqHz) || 1000, 10, sr * 0.485);
  const Q = clamp(Number(qVal) || 0.7071, 0.15, 18.0);
  const db = Number.isFinite(Number(gainDb)) ? Number(gainDb) : 0;
  const normType = normalizeFilterType(type);

  if ((normType === 'peaking' || normType === 'lowshelf' || normType === 'highshelf') && Math.abs(db) < 1e-4) {
    return [1, 0, 0, 0, 0];
  }

  if (f0 > 0.1 * sr && (normType === 'peaking' || normType === 'highshelf')) {
    const absDb = Math.abs(db);
    const boost = computeDecrampedBoost(normType, f0, Q, absDb, sr);
    if (boost) {
      if (db < 0) {
        if (Math.abs(boost[0]) > 1e-12) {
          const inv = 1 / boost[0];
          const b0 = inv;
          const b1 = boost[3] * inv;
          const b2 = boost[4] * inv;
          const a1 = boost[1] * inv;
          const a2 = boost[2] * inv;
          if (isStableBiquad(b0, b1, b2, a1, a2)) {
            return [b0, b1, b2, a1, a2];
          }
        }
      } else {
        return boost;
      }
    }
  }

  return computeStandardRbjCoeffs(normType, f0, Q, db, sr);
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

/**
 * Evaluate decramped room-EQ biquad cascade magnitude response (in dB, including preampDb) at freqHz.
 */
export function evaluateRoomEqMagnitudeDb(profile, freqHz, sampleRate = 48000) {
  if (!profile || profile.ok === false || !Number.isFinite(Number(freqHz)) || Number(freqHz) <= 0) {
    return 0;
  }
  const f = Number(freqHz);
  const sr = clamp(Number(sampleRate) || 48000, 8000, 384000);
  let totalDb = Number.isFinite(Number(profile.preampDb)) ? Number(profile.preampDb) : 0;

  const filters = Array.isArray(profile.filters) ? profile.filters : [];
  const limit = Math.min(MAX_ROOM_EQ_BANDS, filters.length);
  for (let i = 0; i < limit; i++) {
    const band = filters[i];
    if (!band || band.enabled === false) continue;
    const type = normalizeFilterType(band.type || 'peaking');
    const gainDb = Number(band.gainDb !== undefined ? band.gainDb : band.gain);
    const isPass = type === 'lowpass' || type === 'highpass' || type === 'bandpass';
    if (!isPass && (!Number.isFinite(gainDb) || Math.abs(gainDb) < 1e-4)) continue;
    const coeffs = computeDecrampedBiquadCoeffs(type, band.freq, band.q, Number.isFinite(gainDb) ? gainDb : 0, sr);
    totalDb += evalSingleBiquadMagDb(coeffs, f, sr);
  }

  return Number.isFinite(totalDb) ? totalDb : 0;
}

function computePeakCascadeGainDb(filters, sampleRate = 48000) {
  const compiled = [];
  for (let i = 0; i < filters.length; i++) {
    const f = filters[i];
    if (!f || f.enabled === false) continue;
    const type = normalizeFilterType(f.type);
    const isPass = type === 'lowpass' || type === 'highpass' || type === 'bandpass';
    if (!isPass && Math.abs(f.gainDb) < 1e-4) continue;
    compiled.push(computeDecrampedBiquadCoeffs(type, f.freq, f.q, f.gainDb, sampleRate));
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

function interpolatePointsLog(points, targetFreqs) {
  const sorted = [...points].sort((a, b) => a.freq - b.freq);
  const out = new Array(targetFreqs.length);
  for (let i = 0; i < targetFreqs.length; i++) {
    const f = targetFreqs[i];
    if (f <= sorted[0].freq) {
      out[i] = clamp(roundTo(sorted[0].gainDb, 2), -24, 24);
      continue;
    }
    const last = sorted[sorted.length - 1];
    if (f >= last.freq) {
      out[i] = clamp(roundTo(last.gainDb, 2), -24, 24);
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
    out[i] = clamp(roundTo(p0.gainDb + (p1.gainDb - p0.gainDb) * t, 2), -24, 24);
  }
  return out;
}

function selectAndSortFilters(filters, maxBands = MAX_ROOM_EQ_BANDS) {
  if (filters.length <= maxBands) return filters;
  const ranked = filters
    .map((f, idx) => ({ f, idx, weight: (f.type === 'lowpass' || f.type === 'highpass') ? 100 : Math.abs(f.gainDb) }))
    .sort((a, b) => b.weight - a.weight || a.idx - b.idx)
    .slice(0, maxBands)
    .sort((a, b) => a.f.freq - b.f.freq || a.idx - b.idx);
  return ranked.map((entry) => entry.f);
}

function finalizeRoomEqResult({ name, format, preampDb, filters, sampleRate }) {
  const sr = clamp(Number(sampleRate) || 48000, 8000, 384000);
  const selected = selectAndSortFilters(filters, MAX_ROOM_EQ_BANDS);
  const coeffsBuf = new Float64Array(MAX_ROOM_EQ_BANDS * 5);
  for (let i = 0; i < MAX_ROOM_EQ_BANDS; i++) {
    coeffsBuf[i * 5] = 1;
  }

  const compiledFilters = selected.map((f, idx) => {
    const type = normalizeFilterType(f.type);
    const freq = clamp(Number(f.freq) || 1000, 10, sr * 0.485);
    const q = clamp(Number(f.q) || 0.7071, 0.15, 18.0);
    const gainDb = Number.isFinite(Number(f.gainDb)) ? clamp(Number(f.gainDb), -24, 24) : 0;
    const bandCoeffs = computeDecrampedBiquadCoeffs(type, freq, q, gainDb, sr);
    const offset = idx * 5;
    coeffsBuf[offset] = bandCoeffs[0];
    coeffsBuf[offset + 1] = bandCoeffs[1];
    coeffsBuf[offset + 2] = bandCoeffs[2];
    coeffsBuf[offset + 3] = bandCoeffs[3];
    coeffsBuf[offset + 4] = bandCoeffs[4];
    return {
      type,
      freq,
      gainDb,
      q,
      enabled: true,
      coeffs: bandCoeffs,
    };
  });

  const cleanName = String(name || 'Room EQ').trim() || 'Room EQ';
  const cleanPre = roundTo(clamp(preampDb, -24, 12), 2);
  const sign = cleanPre >= 0 ? '+' : '';
  const bandLabel = `${compiledFilters.length} band${compiledFilters.length === 1 ? '' : 's'}`;
  const fmtLabel = format === 'rew'
    ? 'REW'
    : (format === 'json-curve' ? 'Room Curve' : (format === 'json-filters' ? 'Room JSON' : (format === 'apo-graphiceq' ? 'GraphicEQ' : 'APO')));
  return {
    ok: true,
    name: cleanName,
    format,
    preampDb: cleanPre,
    filters: compiledFilters,
    coeffs: coeffsBuf,
    summary: `${fmtLabel} · ${bandLabel} · Preamp ${sign}${cleanPre.toFixed(1)} dB`,
  };
}

/**
 * Detect whether raw calibration text is a REW room-EQ export, an AutoEQ/headphone profile, or unknown.
 */
export function detectCalibrationTextKind(text) {
  if (typeof text !== 'string' || !text.trim()) return 'unknown';
  const trimmed = text.trim();

  // JSON room-calibration curves
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') {
        const meta = String(parsed.kind || parsed.format || parsed.source || parsed.target || '').toLowerCase();
        if (meta.includes('autoeq') || meta.includes('headphone') || meta.includes('harman') || meta.includes('iem')) {
          return 'autoeq';
        }
        if (Array.isArray(parsed.points) && parsed.points.length >= 2) {
          return 'rew-room';
        }
        if (Array.isArray(parsed.filters) && parsed.filters.length > 0) {
          return 'rew-room';
        }
      }
    } catch {
      // Fall through to text heuristics
    }
  }

  const hasRewHeader = /(?:filter\s+settings\s+file|room\s+eq\s+wizard|\bREW\b|equaliser\s*:|minidsp|generic\s*\n\s*notes\s*:)/i.test(trimmed);
  const hasModal = /\bFilter(?:\s+\d+)?\s*:\s*(?:ON|OFF)\s+Modal\b/i.test(trimmed);
  const hasRoomKeywords = /\b(?:subwoofer|room\s+mode|in-room|nearfield\s+speaker|monitor\s+correction|lfe|mains)\b/i.test(trimmed);
  const hasAutoEqHeader = /\b(?:autoeq|equalizerapo|harman\s+(?:over-ear|in-ear)|over-ear|in-ear|diffuse-field|headphone)\b/i.test(trimmed);
  const hasGraphicEq = /^\s*GraphicEQ\s*:/im.test(trimmed);
  const filterLineRe = /^\s*Filter(?:\s+\d+)?\s*:\s*(?:ON|OFF)\s+(?:PK|PEQ|Modal|LSC|LS|LSQ|HSC|HS|HSQ|LP|LPQ|HP|HPQ)(?:\s+(?:6|12)dB)?\b/gim;
  const filterMatches = trimmed.match(filterLineRe) || [];

  if (hasRewHeader || hasModal || hasRoomKeywords || filterMatches.length > 10) {
    return 'rew-room';
  }
  if (hasAutoEqHeader || hasGraphicEq || filterMatches.length > 0) {
    return 'autoeq';
  }
  return 'unknown';
}

function parseJsonRoomObject(obj, { name, sampleRate }) {
  if (!obj || typeof obj !== 'object') {
    return { ok: false, error: 'Invalid JSON room calibration object.', filters: [], preampDb: 0 };
  }
  const resolvedName = String(obj.name || name || 'Room EQ').trim() || 'Room EQ';
  const explicitPreamp = Number.isFinite(Number(obj.preampDb))
    ? clamp(Number(obj.preampDb), -24, 12)
    : (Number.isFinite(Number(obj.preamp)) ? clamp(Number(obj.preamp), -24, 12) : null);

  if (Array.isArray(obj.filters) && obj.filters.length > 0) {
    const parsed = [];
    for (let i = 0; i < obj.filters.length; i++) {
      const f = obj.filters[i];
      if (!f || f.enabled === false) continue;
      const freq = Number(f.freq !== undefined ? f.freq : f.fc);
      const type = normalizeFilterType(f.type || 'peaking');
      const gainRaw = f.gainDb !== undefined ? f.gainDb : (f.gain !== undefined ? f.gain : f.db);
      const gainDb = Number.isFinite(Number(gainRaw)) ? clamp(Number(gainRaw), -24, 24) : 0;
      const q = Number.isFinite(Number(f.q)) ? clamp(Number(f.q), 0.15, 18.0) : 0.7071;
      if (Number.isFinite(freq) && freq >= 10 && freq <= 24000) {
        parsed.push({ type, freq, gainDb, q, enabled: true });
      }
    }
    if (parsed.length > 0) {
      const autoPre = -Math.max(0, roundTo(computePeakCascadeGainDb(parsed, sampleRate), 2));
      const preampDb = explicitPreamp !== null ? explicitPreamp : clamp(autoPre, -24, 0);
      return finalizeRoomEqResult({
        name: resolvedName,
        format: 'json-filters',
        preampDb,
        filters: parsed,
        sampleRate,
      });
    }
  }

  if (Array.isArray(obj.points) && obj.points.length >= 2) {
    const pts = [];
    for (let i = 0; i < obj.points.length; i++) {
      const p = obj.points[i];
      if (!p || typeof p !== 'object') continue;
      const freq = Number(p.freq !== undefined ? p.freq : p.hz);
      const gain = Number(p.gainDb !== undefined ? p.gainDb : (p.gain !== undefined ? p.gain : p.db));
      if (Number.isFinite(freq) && freq >= 10 && freq <= 24000 && Number.isFinite(gain)) {
        pts.push({ freq, gainDb: clamp(gain, -24, 24) });
      }
    }
    if (pts.length >= 2) {
      const gains = interpolatePointsLog(pts, ROOM_ISO_FREQS_12);
      const filters = ROOM_ISO_FREQS_12.map((freq, idx) => ({
        type: 'peaking',
        freq,
        gainDb: gains[idx],
        q: ROOM_GRAPHIC_Q,
        enabled: true,
      }));
      let maxPt = 0;
      for (let i = 0; i < pts.length; i++) if (pts[i].gainDb > maxPt) maxPt = pts[i].gainDb;
      const peakCascade = computePeakCascadeGainDb(filters, sampleRate);
      const autoPre = -Math.max(0, roundTo(Math.max(maxPt, peakCascade), 2));
      const preampDb = explicitPreamp !== null ? explicitPreamp : clamp(autoPre, -24, 0);
      return finalizeRoomEqResult({
        name: resolvedName,
        format: 'json-curve',
        preampDb,
        filters,
        sampleRate,
      });
    }
  }

  return { ok: false, error: 'JSON room calibration contains no valid filters or curve points.', filters: [], preampDb: 0 };
}

/**
 * Parse REW .txt, Equalizer APO (Filter / Preamp / GraphicEQ), or JSON room-calibration curves.
 * Never throws. Returns `{ ok: true, name, format, preampDb, filters, coeffs: Float64Array(60), summary }`
 * or `{ ok: false, error, filters: [], preampDb: 0 }`.
 */
export function parseRoomEqProfile(rawInput, { name = 'Room EQ', sampleRate = 48000 } = {}) {
  const sr = clamp(Number(sampleRate) || 48000, 8000, 384000);

  if (rawInput && typeof rawInput === 'object') {
    return parseJsonRoomObject(rawInput, { name, sampleRate: sr });
  }

  if (typeof rawInput !== 'string' || !rawInput.trim()) {
    return { ok: false, error: 'Empty room EQ profile input.', filters: [], preampDb: 0 };
  }

  const trimmed = rawInput.trim();
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed);
      return parseJsonRoomObject(obj, { name, sampleRate: sr });
    } catch {
      return { ok: false, error: 'Malformed JSON room EQ profile.', filters: [], preampDb: 0 };
    }
  }

  const isRew = /(?:filter\s+settings\s+file|room\s+eq\s+wizard|\bREW\b|equaliser\s*:|\bModal\b)/i.test(trimmed);
  const lines = rawInput.split(/\r?\n/);
  let explicitPreampDb = null;
  const parsedFilters = [];
  let graphicEqPoints = null;

  const preampRe = /^\s*Preamp\s*:\s*([+-]?\d+(?:\.\d+)?)\s*dB\b/i;
  const filterRe = /^\s*Filter(?:\s+\d+)?\s*:\s*(ON|OFF)\s+(PK|PEQ|Modal|LSC|LS|LSQ|HSC|HS|HSQ|LS\s+6dB|LS\s+12dB|HS\s+6dB|HS\s+12dB|LPQ|LP|HPQ|HP)\s+Fc\s+([\d,]+(?:\.\d+)?)\s*Hz(?:\s+Gain\s+([+-]?\d+(?:\.\d+)?)\s*dB)?(?:\s+(?:Q\s+(\d+(?:\.\d+)?)|BW\s+Oct\s+(\d+(?:\.\d+)?)))?/i;
  const graphicEqRe = /^\s*GraphicEQ\s*:\s*(.+)$/i;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#') || line.startsWith('//') || line.startsWith('*')) continue;

    const pm = preampRe.exec(line);
    if (pm) {
      const val = Number(pm[1]);
      if (Number.isFinite(val)) explicitPreampDb = clamp(val, -24, 12);
      continue;
    }

    const fm = filterRe.exec(line);
    if (fm) {
      if (fm[1].toUpperCase() !== 'ON') continue;
      const type = normalizeFilterType(fm[2].replace(/\s+/g, ' '));
      const freq = Number(fm[3].replace(/,/g, ''));
      const isPass = type === 'lowpass' || type === 'highpass';
      const gainRaw = fm[4] !== undefined ? Number(fm[4]) : (isPass ? 0 : NaN);
      const rawQ = fm[5] !== undefined ? Number(fm[5]) : null;
      const rawBw = fm[6] !== undefined ? Number(fm[6]) : null;
      const q = rawQ !== null && Number.isFinite(rawQ)
        ? clamp(rawQ, 0.15, 18.0)
        : (rawBw !== null && Number.isFinite(rawBw) ? bwOctToQ(rawBw) : 0.7071);

      if (Number.isFinite(freq) && freq >= 10 && freq <= 24000 && Number.isFinite(gainRaw)) {
        parsedFilters.push({
          type,
          freq,
          gainDb: clamp(gainRaw, -24, 24),
          q,
          enabled: true,
        });
      }
      continue;
    }

    const gm = graphicEqRe.exec(line);
    if (gm) {
      const pairs = gm[1].split(';');
      const pts = [];
      for (let p = 0; p < pairs.length; p++) {
        const parts = pairs[p].trim().split(/\s+/);
        if (parts.length < 2) continue;
        const f = Number(parts[0]);
        const g = Number(parts[1]);
        if (Number.isFinite(f) && f >= 10 && f <= 24000 && Number.isFinite(g)) {
          pts.push({ freq: f, gainDb: clamp(g, -24, 24) });
        }
      }
      if (pts.length >= 2) graphicEqPoints = pts;
    }
  }

  if (parsedFilters.length > 0) {
    const autoPre = -Math.max(0, roundTo(computePeakCascadeGainDb(parsedFilters, sr), 2));
    const preampDb = explicitPreampDb !== null ? explicitPreampDb : clamp(autoPre, -24, 0);
    return finalizeRoomEqResult({
      name,
      format: isRew ? 'rew' : 'apo-parametric',
      preampDb,
      filters: parsedFilters,
      sampleRate: sr,
    });
  }

  if (graphicEqPoints && graphicEqPoints.length >= 2) {
    const gains = interpolatePointsLog(graphicEqPoints, ROOM_ISO_FREQS_12);
    const filters = ROOM_ISO_FREQS_12.map((freq, idx) => ({
      type: 'peaking',
      freq,
      gainDb: gains[idx],
      q: ROOM_GRAPHIC_Q,
      enabled: true,
    }));
    let maxPt = 0;
    for (let i = 0; i < graphicEqPoints.length; i++) if (graphicEqPoints[i].gainDb > maxPt) maxPt = graphicEqPoints[i].gainDb;
    const peakCascade = computePeakCascadeGainDb(filters, sr);
    const autoPre = -Math.max(0, roundTo(Math.max(maxPt, peakCascade), 2));
    const preampDb = explicitPreampDb !== null ? explicitPreampDb : clamp(autoPre, -24, 0);
    return finalizeRoomEqResult({
      name,
      format: 'apo-graphiceq',
      preampDb,
      filters,
      sampleRate: sr,
    });
  }

  return {
    ok: false,
    error: 'No valid REW, Equalizer APO, or JSON room EQ directives found.',
    filters: [],
    preampDb: 0,
  };
}

function normalizeCrossfeed(mode) {
  const key = String(mode ?? '').trim().toLowerCase();
  if (key === 'monitors-60' || key === 'monitors60' || key === '60' || key === 'monitors' || key === 'studio') {
    return 'monitors-60';
  }
  if (key === 'nearfield-45' || key === 'nearfield45' || key === '45' || key === 'nearfield' || key === 'subtle') {
    return 'nearfield-45';
  }
  return 'off';
}

function cloneProfile(profile, { stripTypedArrays = false } = {}) {
  if (!profile || typeof profile !== 'object') return null;
  const out = {};
  for (const key of Object.keys(profile)) {
    const val = profile[key];
    if (val instanceof Float64Array || val instanceof Float32Array) {
      if (!stripTypedArrays) out[key] = new val.constructor(val);
    } else if (Array.isArray(val)) {
      out[key] = val.map((item) => {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          return cloneProfile(item, { stripTypedArrays });
        }
        if (Array.isArray(item)) return item.slice();
        return item;
      });
    } else if (val && typeof val === 'object') {
      out[key] = cloneProfile(val, { stripTypedArrays });
    } else {
      out[key] = val;
    }
  }
  return out;
}

function normalizeBinding(binding, existing = null) {
  const src = binding && typeof binding === 'object' ? binding : {};
  const base = existing && typeof existing === 'object' ? existing : {};
  const autoEqId = src.autoEqId !== undefined
    ? (src.autoEqId ? String(src.autoEqId) : null)
    : (base.autoEqId ? String(base.autoEqId) : null);
  const autoEqProfile = src.autoEqProfile !== undefined
    ? cloneProfile(src.autoEqProfile)
    : cloneProfile(base.autoEqProfile);
  let roomEqProfile = src.roomEqProfile !== undefined
    ? cloneProfile(src.roomEqProfile)
    : cloneProfile(base.roomEqProfile);
  if (roomEqProfile && roomEqProfile.ok !== false && Array.isArray(roomEqProfile.filters) && !(roomEqProfile.coeffs instanceof Float64Array)) {
    const rebuilt = parseRoomEqProfile(roomEqProfile, { name: roomEqProfile.name || 'Room EQ' });
    if (rebuilt.ok) roomEqProfile = rebuilt;
  }
  const crossfeedMode = src.crossfeedMode !== undefined
    ? normalizeCrossfeed(src.crossfeedMode)
    : normalizeCrossfeed(base.crossfeedMode);
  const dynEqState = src.dynEqState !== undefined
    ? cloneProfile(src.dynEqState)
    : cloneProfile(base.dynEqState);
  const label = src.label !== undefined
    ? String(src.label ?? '').trim()
    : String(base.label ?? '').trim();
  const updatedAt = Number.isFinite(Number(src.updatedAt)) ? Number(src.updatedAt) : Date.now();

  return {
    autoEqId,
    autoEqProfile,
    roomEqProfile,
    crossfeedMode,
    dynEqState,
    label,
    updatedAt,
  };
}

/**
 * Per-output-sink calibration profile mapper with injectable storage adapter and in-memory fallback.
 * Never references raw global localStorage literals.
 */
export class SinkCalibrationMapper {
  constructor({ initialMap = null, storage = null, storageKey = DEFAULT_SINK_STORAGE_KEY } = {}) {
    this._storage = storage && typeof storage.getItem === 'function' && typeof storage.setItem === 'function'
      ? storage
      : null;
    this._storageKey = typeof storageKey === 'string' && storageKey.trim()
      ? storageKey.trim()
      : DEFAULT_SINK_STORAGE_KEY;
    this._map = new Map();

    if (initialMap) {
      this._hydrate(initialMap);
    } else if (this._storage) {
      try {
        const saved = this._storage.getItem(this._storageKey);
        if (saved) this.importJson(saved, { persist: false });
      } catch {
        // Ignore unreadable storage entries
      }
    }
  }

  _hydrate(source) {
    if (source instanceof Map) {
      for (const [k, v] of source.entries()) {
        const id = String(k ?? '').trim();
        if (id && v && typeof v === 'object') {
          this._map.set(id, normalizeBinding(v));
        }
      }
    } else if (source && typeof source === 'object') {
      this.importJson(source, { persist: false });
    }
  }

  _persist() {
    if (!this._storage) return;
    try {
      this._storage.setItem(this._storageKey, this.exportJson());
    } catch {
      // Ignore quota or sandboxed storage errors
    }
  }

  bind(sinkId, binding) {
    const id = String(sinkId ?? '').trim();
    if (!id) return null;
    const prev = this._map.get(id) || null;
    const next = normalizeBinding(binding, prev);
    this._map.set(id, next);
    this._persist();
    return normalizeBinding(next);
  }

  get(sinkId, sinkLabel = '') {
    const id = String(sinkId ?? '').trim();
    if (id && this._map.has(id)) {
      return normalizeBinding(this._map.get(id));
    }
    const labelKey = String(sinkLabel ?? '').trim().toLowerCase();
    if (labelKey) {
      for (const entry of this._map.values()) {
        if (entry.label && entry.label.toLowerCase() === labelKey) {
          return normalizeBinding(entry);
        }
      }
    }
    return null;
  }

  unbind(sinkId) {
    const id = String(sinkId ?? '').trim();
    if (!id) return false;
    const removed = this._map.delete(id);
    if (removed) this._persist();
    return removed;
  }

  list() {
    const out = [];
    for (const [sinkId, entry] of this._map.entries()) {
      out.push({ sinkId, ...normalizeBinding(entry) });
    }
    out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return out;
  }

  exportJson() {
    const sinks = {};
    for (const [sinkId, entry] of this._map.entries()) {
      sinks[sinkId] = {
        autoEqId: entry.autoEqId,
        autoEqProfile: cloneProfile(entry.autoEqProfile, { stripTypedArrays: true }),
        roomEqProfile: cloneProfile(entry.roomEqProfile, { stripTypedArrays: true }),
        crossfeedMode: entry.crossfeedMode,
        dynEqState: cloneProfile(entry.dynEqState, { stripTypedArrays: true }),
        label: entry.label,
        updatedAt: entry.updatedAt,
      };
    }
    return JSON.stringify({ version: 1, sinks });
  }

  importJson(raw, { persist = true } = {}) {
    let data = raw;
    if (typeof raw === 'string') {
      if (!raw.trim()) return { ok: false, error: 'Empty sink calibration payload.', count: 0 };
      try {
        data = JSON.parse(raw);
      } catch {
        return { ok: false, error: 'Malformed JSON sink calibration payload.', count: 0 };
      }
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { ok: false, error: 'Invalid sink calibration payload object.', count: 0 };
    }
    const table = (data.sinks && typeof data.sinks === 'object' && !Array.isArray(data.sinks))
      ? data.sinks
      : data;

    let count = 0;
    for (const [sinkId, binding] of Object.entries(table)) {
      const id = String(sinkId ?? '').trim();
      if (!id || id === 'version' || !binding || typeof binding !== 'object' || Array.isArray(binding)) continue;
      this._map.set(id, normalizeBinding(binding));
      count++;
    }
    if (persist && count > 0) this._persist();
    return { ok: true, count };
  }

  clear() {
    this._map.clear();
    if (this._storage && typeof this._storage.removeItem === 'function') {
      try {
        this._storage.removeItem(this._storageKey);
      } catch {
        // Ignore storage errors
      }
    }
  }
}

const defaultSinkMapper = new SinkCalibrationMapper();

export function bindCalibrationToSink(sinkId, binding) {
  return defaultSinkMapper.bind(sinkId, binding);
}

export function getCalibrationForSink(sinkId, sinkLabel = '') {
  return defaultSinkMapper.get(sinkId, sinkLabel);
}

export function unbindCalibrationFromSink(sinkId) {
  return defaultSinkMapper.unbind(sinkId);
}

export function listSinkCalibrations() {
  return defaultSinkMapper.list();
}

export function exportSinkCalibrations() {
  return defaultSinkMapper.exportJson();
}

export function importSinkCalibrations(raw) {
  return defaultSinkMapper.importJson(raw);
}
