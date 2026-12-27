// Sonora — Spectrometers & Lab Instruments Suite (26 Distinct 4K Studio Scientific Instruments)
// Authentic physical laboratory faceplates, calibrated scientific graticules, optical/RF/quantum displays.

import { extractLogBands } from './dynamics-tuner.js';
import { deckPlateCache, resolveCanvasDpr } from './deck-plate-cache.js';

const MONO = "'JetBrains Mono', 'IBM Plex Mono', ui-monospace, monospace";
const SANS = "'Plus Jakarta Sans', 'Manrope', system-ui, sans-serif";
const LAB_CACHED_MODES = new Set(['spec-vna-smith', 'spec-rtsa-dpx', 'spec-eye-diagram', 'spec-mastering-rta64']);

const RTA64_BANDS = 64;
const RTA64_DB_MARKS = [-6, -12, -24, -36, -48, -60];
const RTA64_ISO_FREQS = [
  [20, '20'], [31.5, '31.5'], [63, '63'], [125, '125'], [250, '250'], [500, '500'],
  [1000, '1k'], [2000, '2k'], [4000, '4k'], [8000, '8k'], [16000, '16k'], [20000, '20k'],
];
const RTA64_LOG_MIN = Math.log10(20);
const RTA64_LOG_SPAN = Math.log10(20000) - RTA64_LOG_MIN;
const RTA64_BAND_HZ = Float32Array.from({ length: RTA64_BANDS }, (_, i) => 20 * Math.pow(1000, i / (RTA64_BANDS - 1)));
const DEFAULT_ACCENT = { r: 56, g: 189, b: 248, hex: '#38bdf8', qKey: '38bdf8' };

function _parseAccentColor(input) {
  let rawHex = '';
  if (typeof input === 'string') {
    rawHex = input.trim();
  } else if (input && typeof input === 'object') {
    if (typeof input.hex === 'string') rawHex = input.hex.trim();
    else if (Number.isFinite(input.r) && Number.isFinite(input.g) && Number.isFinite(input.b)) {
      const r = Math.max(0, Math.min(255, Math.round(input.r)));
      const g = Math.max(0, Math.min(255, Math.round(input.g)));
      const b = Math.max(0, Math.min(255, Math.round(input.b)));
      const hex = `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
      const qKey = `${(r >> 2).toString(16)}${(g >> 2).toString(16)}${(b >> 2).toString(16)}`;
      return { r, g, b, hex, qKey };
    }
  }
  const m6 = rawHex.match(/^#?([0-9a-fA-F]{6})$/);
  if (m6) {
    const h = m6[1].toLowerCase();
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    const qKey = `${(r >> 2).toString(16)}${(g >> 2).toString(16)}${(b >> 2).toString(16)}`;
    return { r, g, b, hex: `#${h}`, qKey };
  }
  const m3 = rawHex.match(/^#?([0-9a-fA-F]{3})$/);
  if (m3) {
    const s = m3[1].toLowerCase();
    const r = parseInt(s[0] + s[0], 16);
    const g = parseInt(s[1] + s[1], 16);
    const b = parseInt(s[2] + s[2], 16);
    const hex = `#${s[0]}${s[0]}${s[1]}${s[1]}${s[2]}${s[2]}`;
    const qKey = `${(r >> 2).toString(16)}${(g >> 2).toString(16)}${(b >> 2).toString(16)}`;
    return { r, g, b, hex, qKey };
  }
  return { ...DEFAULT_ACCENT };
}

const DPX_W = 512;
const DPX_H = 256;
const WF_W = 512;
const WF_H = 180;
const SMITH_RES = 512;
const EYE_W = 512;
const EYE_H = 256;

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x01020304]).buffer)[0] === 4;
function packRGBA32(r, g, b, a = 255) {
  return IS_LITTLE_ENDIAN
    ? (((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0
    : (((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | (a & 255)) >>> 0;
}

function lerpStopsLut(stops, transparentZero = false) {
  const out = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    if (transparentZero && i === 0) { out[0] = 0; continue; }
    const t = i / 255;
    let s0 = stops[0], s1 = stops[stops.length - 1];
    for (let k = 0; k < stops.length - 1; k++) {
      if (t >= stops[k][0] && t <= stops[k + 1][0]) {
        s0 = stops[k]; s1 = stops[k + 1]; break;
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

// Tektronix RSA5126B thermal/rainbow DPX Digital Phosphor density LUT (transparent at 0 so graticule shows sharply)
const DPX_U32 = lerpStopsLut([
  [0.00, 4,   12,  32,  0],
  [0.04, 8,   38,  112, 165],
  [0.18, 12,  140, 215, 225],
  [0.36, 26,  218, 120, 240],
  [0.58, 245, 218, 32,  250],
  [0.78, 255, 118, 22,  255],
  [0.92, 255, 36,  64,  255],
  [1.00, 255, 244, 240, 255],
], true);

// 512x180 High-Res Scrolling Spectrogram Waterfall LUT (opaque thermal spectrum)
const WATERFALL_U32 = lerpStopsLut([
  [0.00, 4,   8,   18,  255],
  [0.14, 12,  38,  112, 255],
  [0.32, 10,  145, 212, 255],
  [0.54, 34,  204, 106, 255],
  [0.76, 250, 206, 28,  255],
  [0.92, 246, 72,  48,  255],
  [1.00, 255, 238, 226, 255],
], false);

// Keysight PNA-X Smith Chart S11 golden-phosphor persistence LUT
const SMITH_U32 = lerpStopsLut([
  [0.00, 0,   0,   0,   0],
  [0.08, 120, 74,  10,  90],
  [0.35, 232, 168, 20,  210],
  [0.72, 252, 212, 56,  245],
  [1.00, 255, 252, 210, 255],
], true);

// Keysight Infiniium UXR PAM4 Digital Phosphor Eye persistence LUT
const EYE_U32 = lerpStopsLut([
  [0.00, 0,   0,   0,   0],
  [0.06, 12,  92,  64,  150],
  [0.24, 34,  205, 118, 225],
  [0.52, 185, 236, 48,  245],
  [0.78, 252, 186, 28,  255],
  [0.93, 252, 72,  62,  255],
  [1.00, 255, 250, 235, 255],
], true);

function createPixelSurface(w, h) {
  try {
    // Prefer HTMLCanvasElement over OffscreenCanvas in browsers: Chromium's
    // Skia path avoids a much slower OffscreenCanvas putImageData+drawImage sync.
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      const img = ctx ? ctx.createImageData(w, h) : null;
      const u32 = img ? new Uint32Array(img.data.buffer) : null;
      return { canvas: c, ctx, img, u32 };
    }
    if (typeof OffscreenCanvas !== 'undefined') {
      const c = new OffscreenCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx ? ctx.createImageData(w, h) : null;
      const u32 = img ? new Uint32Array(img.data.buffer) : null;
      return { canvas: c, ctx, img, u32 };
    }
  } catch { /* fall through */ }
  return null;
}

// Precomputed PAM4 eye-diagram tables eliminate Math.exp and Math.sin calls per pixel
const EYE_SIG_SPAN = 8;
const EYE_SIG_SIZE = 512;
const EYE_SIG_SCALE = EYE_SIG_SIZE / (EYE_SIG_SPAN * 2);
const EYE_SIGMOID_LUT = (() => {
  const lut = new Float32Array(EYE_SIG_SIZE + 1);
  for (let i = 0; i <= EYE_SIG_SIZE; i++) {
    const x = -EYE_SIG_SPAN + (i / EYE_SIG_SIZE) * (EYE_SIG_SPAN * 2);
    lut[i] = 1 / (1 + Math.exp(-x));
  }
  return lut;
})();
const EYE_U_512 = Float32Array.from({ length: EYE_W }, (_, i) => i / (EYE_W - 1));
const EYE_SIN_512 = Float32Array.from({ length: EYE_W }, (_, i) => Math.sin((i / (EYE_W - 1)) * 20));
const EYE_COS_512 = Float32Array.from({ length: EYE_W }, (_, i) => Math.cos((i / (EYE_W - 1)) * 20));
const EYE_LEVELS = [-0.75, -0.25, 0.25, 0.75];
const EYE_TRACES = Array.from({ length: 24 }, (_, tr) => {
  const lA = EYE_LEVELS[tr % 4];
  const lB = EYE_LEVELS[(tr * 3 + 1) % 4];
  const lC = EYE_LEVELS[(tr * 5 + 2) % 4];
  return { tr, lA, dAB: lB - lA, dBC: lC - lB, bandIdx: tr * 2 };
});
const SMITH_BASE_COS = Float32Array.from({ length: 64 }, (_, i) => Math.cos((i / 63) * Math.PI * 3.4));
const SMITH_BASE_SIN = Float32Array.from({ length: 64 }, (_, i) => Math.sin((i / 63) * Math.PI * 3.4));

const LAB_SPECS = {
  'spec-ftir':             { brand: 'BRUKER VERTEX 80v',     model: 'FT-IR VACUUM SPECTROMETER',     bezel: '#d8d4c8', trim: '#232830', accent: '#38bdf8', darkBezel: false, units: 'cm⁻¹ / %T' },
  'spec-uvvis':            { brand: 'AGILENT CARY 7000',     model: 'UV-VIS-NIR SPECTROPHOTOMETER',  bezel: '#cfd6de', trim: '#1d2939', accent: '#22d3ee', darkBezel: false, units: 'nm / AU' },
  'spec-raman':            { brand: 'RENISHAW inVia Qontor', model: '532nm CONFOCAL RAMAN',          bezel: '#1b1f26', trim: '#0d1015', accent: '#34d399', darkBezel: true,  units: 'cm⁻¹ SHIFT' },
  'spec-mass-tof':         { brand: 'THERMO ORBITRAP IQ-X',  model: 'HIGH-RES MASS SPECTROMETER',    bezel: '#191d24', trim: '#0c0f14', accent: '#fbbf24', darkBezel: true,  units: 'm/z · R=240k' },
  'spec-nmr':              { brand: 'BRUKER AVANCE NEO',     model: '800 MHz ¹H NMR SPECTROMETER',   bezel: '#1b2434', trim: '#0d131d', accent: '#60a5fa', darkBezel: true,  units: 'ppm · 18.8 T' },
  'spec-icp-oes':          { brand: 'PERKINELMER AVIO 550',  model: 'ICP-OES PLASMA EMISSION',       bezel: '#22262e', trim: '#111419', accent: '#c084fc', darkBezel: true,  units: 'Ar 10,000 K' },
  'spec-xrd':              { brand: 'RIGAKU SMARTLAB SE',    model: 'X-RAY DIFFRACTOMETER (Cu Kα)',  bezel: '#2b303a', trim: '#14181e', accent: '#f59e0b', darkBezel: true,  units: '2θ DEG' },
  'spec-fluorescence':     { brand: 'HORIBA FLUOROMAX+',     model: '3D EEM FLUORESCENCE MATRIX',    bezel: '#1c1e29', trim: '#0e1017', accent: '#a855f7', darkBezel: true,  units: 'Ex/Em nm' },
  'spec-gamma-mca':        { brand: 'CANBERRA LYNX II',      model: 'GAMMA-RAY MCA · NaI(Tl)',       bezel: '#25221e', trim: '#110f0d', accent: '#fb923c', darkBezel: true,  units: 'keV · CPS' },
  'spec-echelle-astro':    { brand: 'ESO HARPS-N',           model: 'ECHELLE SPECTROGRAPH',          bezel: '#141720', trim: '#090b10', accent: '#38bdf8', darkBezel: true,  units: 'ORDER 42–55' },
  'spec-vna-smith':        { brand: 'KEYSIGHT PNA-X N5247B', model: '67 GHz VECTOR NETWORK ANALYZER',bezel: '#272b33', trim: '#13161b', accent: '#facc15', darkBezel: true,  units: 'S11 / SMITH' },
  'spec-rtsa-dpx':         { brand: 'TEKTRONIX RSA5126B',    model: 'REAL-TIME DPX RF ANALYZER',     bezel: '#232a34', trim: '#11161d', accent: '#22d3ee', darkBezel: true,  units: '2.44 GHz · DPX' },
  'spec-rf-constellation': { brand: 'ROHDE & SCHWARZ FSW85', model: 'VECTOR SIGNAL & QAM ANALYZER',  bezel: '#1e2533', trim: '#0f131c', accent: '#38bdf8', darkBezel: true,  units: '64-QAM · EVM' },
  'spec-eye-diagram':      { brand: 'KEYSIGHT INFINIIUM UXR',model: '110 GHz PAM4 EYE ANALYZER',     bezel: '#252930', trim: '#12151a', accent: '#4ade80', darkBezel: true,  units: '224 Gbps PAM4' },
  'spec-phase-noise':      { brand: 'ROHDE & SCHWARZ FSWP',  model: 'PHASE NOISE & VCO ANALYZER',    bezel: '#1f2634', trim: '#0f131b', accent: '#facc15', darkBezel: true,  units: 'dBc/Hz' },
  'spec-emi-receiver':     { brand: 'R&S ESW44 EMI',         model: 'CISPR EMC COMPLIANCE RECEIVER', bezel: '#262b35', trim: '#13161c', accent: '#f43f5e', darkBezel: true,  units: 'dBμV · QP' },
  'spec-mso-mixed':        { brand: 'TELEDYNE LECROY HDO',   model: '12-BIT MIXED-SIGNAL MSO',       bezel: '#20242c', trim: '#0f1116', accent: '#38bdf8', darkBezel: true,  units: '4CH + 12 DIG' },
  'spec-bode-fra':         { brand: 'AUDIO PRECISION APx555',model: 'BODE & THD+N ANALYZER',         bezel: '#22262e', trim: '#111419', accent: '#60a5fa', darkBezel: true,  units: 'dBr / DEG' },
  'spec-logic-state':      { brand: 'HEWLETT-PACKARD 16500C',model: 'MODULAR LOGIC & TIMING SYSTEM', bezel: '#cfc9bc', trim: '#292d34', accent: '#22d3ee', darkBezel: false, units: '1.25 GHz STATE' },
  'spec-lockin-amp':       { brand: 'STANFORD RESEARCH SR865A',model: 'DSP LOCK-IN AMPLIFIER',       bezel: '#1b1e24', trim: '#0c0e12', accent: '#2dd4bf', darkBezel: true,  units: 'nV · R/θ' },
  'spec-impedance-lcr':    { brand: 'KEYSIGHT E4990A',       model: 'IMPEDANCE / NYQUIST ANALYZER',  bezel: '#252830', trim: '#12141a', accent: '#c084fc', darkBezel: true,  units: "Z' vs -Z''" },
  'spec-sem-microscope':   { brand: 'JEOL JSM-IT800',        model: 'FIELD-EMISSION SEM MICROSCOPE', bezel: '#1c1f24', trim: '#0d0f12', accent: '#e2e8f0', darkBezel: true,  units: '15.0 kV · ×4500' },
  'spec-afm-topo':         { brand: 'BRUKER DIMENSION ICON', model: 'ATOMIC FORCE MICROSCOPE (AFM)', bezel: '#232022', trim: '#121011', accent: '#fb923c', darkBezel: true,  units: 'nm · pN' },
  'spec-interferometer':   { brand: 'ZYGO VERIFIRE HDX',     model: '632.8nm FIZEAU INTERFEROMETER', bezel: '#1b1d26', trim: '#0c0e14', accent: '#f43f5e', darkBezel: true,  units: 'λ/100 PV' },
  'spec-cryo-qubit':       { brand: 'ZURICH INSTRUMENTS SHFQC',model: '15 mK QUBIT READOUT CONSOLE', bezel: '#141b26', trim: '#090d14', accent: '#818cf8', darkBezel: true,  units: 'BLOCH · RABI' },
  'spec-chromatograph-gc': { brand: 'AGILENT 8890 GC-FID',   model: 'GAS CHROMATOGRAPH INTEGRATOR',  bezel: '#d2d7de', trim: '#1e2631', accent: '#10b981', darkBezel: false, units: 'pA · MIN' },
  'spec-mastering-rta64':  { brand: 'SONORA RTA-64',         model: 'FRAMELESS 64-BAND ISO ANALYZER', bezel: '#06080d', trim: '#06080d', accent: '#38bdf8', darkBezel: true,  units: 'dBFS · 1/6 OCT' },
};

function _plotPersistenceLine(hist, w, h, x0, y0, x1, y1, val) {
  if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(x1) || !Number.isFinite(y1)) return;
  let ix0 = Math.round(x0), iy0 = Math.round(y0);
  const ix1 = Math.round(x1), iy1 = Math.round(y1);
  const dx = ix1 - ix0, dy = iy1 - iy0;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  if (steps === 0) {
    if (ix0 >= 0 && ix0 < w && iy0 >= 0 && iy0 < h) {
      const idx = iy0 * w + ix0;
      const nv = hist[idx] + val;
      hist[idx] = nv > 1 ? 1 : nv;
    }
    return;
  }
  const inv = 1 / steps;
  const sx = dx * inv, sy = dy * inv;
  let fx = ix0, fy = iy0;
  for (let s = 0; s <= steps; s++) {
    const px = fx | 0, py = fy | 0;
    if (px >= 0 && px < w && py >= 0 && py < h) {
      const idx = py * w + px;
      const nv = hist[idx] + val;
      hist[idx] = nv > 1 ? 1 : nv;
    }
    fx += sx; fy += sy;
  }
}

export class LabSpectrometerSuite {
  constructor() {
    this.time = 0;
    this.showEqLine = true;
    this.isLight = false;
    this.themeId = 'dark';
    this._accent = { ...DEFAULT_ACCENT };
    this.bands = new Float32Array(64);
    this.peaks = new Float32Array(64);
    this.wave = new Float32Array(128);
    this.waveR = new Float32Array(128);
    this.history = new Float32Array(48 * 64);
    this.histRow = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.energy = 0;
    this._plateIds = new Set();
    // Flagship 512x256 DPX + 512x180 Waterfall (TEKTRONIX RSA5126B) zero-GC buffers
    this._dpxHist = null;
    this._dpxSpec512 = null;
    this._dpxAvg512 = null;
    this._dpxMax512 = null;
    this._dpxSurf = null;
    this._wfRing512 = null;
    this._wfRingRow = 0;
    this._wfSurf = null;
    this._dpxFrame = 0;
    // 512x512 Smith Chart persistence buffer
    this._smithHist = null;
    this._smithSurf = null;
    // 512x256 PAM4 Eye Diagram persistence buffer
    this._eyeHist = null;
    this._eyeSurf = null;
    // Frameless 64-band ISO Mastering RTA zero-GC state & pre-baked sprite strips
    this._rta64Levels = new Float32Array(RTA64_BANDS);
    this._rta64Peaks = new Float32Array(RTA64_BANDS);
    this._rta64PeakVel = new Float32Array(RTA64_BANDS);
    this._rta64PeakHold = new Float32Array(RTA64_BANDS);
    this._rta64Trans = new Float32Array(RTA64_BANDS);
    this._rta64BarSprite = null;
    this._rta64ReflSprite = null;
    this._rta64SpriteKey = '';
    this._lastData = null;
  }

  setAccentColor(hex) {
    this._accent = _parseAccentColor(hex);
  }

  setTheme(isLight, themeId = '') {
    this.isLight = !!isLight;
    this.themeId = String(themeId || (this.isLight ? 'light' : 'dark'));
  }

  releaseCaches() {
    for (const id of this._plateIds) deckPlateCache.invalidate(id);
    this._plateIds.clear();
    this._dpxHist = null;
    this._dpxSpec512 = null;
    this._dpxAvg512 = null;
    this._dpxMax512 = null;
    this._dpxSurf = null;
    this._wfRing512 = null;
    this._wfRingRow = 0;
    this._wfSurf = null;
    this._smithHist = null;
    this._smithSurf = null;
    this._eyeHist = null;
    this._eyeSurf = null;
    this._rta64BarSprite = null;
    this._rta64ReflSprite = null;
    this._rta64SpriteKey = '';
    this._lastData = null;
  }

  _updateAudio(data, dt) {
    this._lastData = data;
    const rawDt = Number.isFinite(dt) ? dt : 0.0167;
    const safeDt = Math.min(0.05, Math.max(0.001, rawDt));
    this.time += safeDt;

    const stats = extractLogBands(data, this.bands, this.peaks, safeDt, {
      minHz: 24, maxHz: 18500, attack: 32, release: 10, peakFall: 0.42,
    });
    this.bass = Number.isFinite(stats.bass) ? Math.max(0, Math.min(1, stats.bass)) : 0;
    this.mid = Number.isFinite(stats.mid) ? Math.max(0, Math.min(1, stats.mid)) : 0;
    this.high = Number.isFinite(stats.high) ? Math.max(0, Math.min(1, stats.high)) : 0;
    this.energy = Number.isFinite(stats.energy) ? Math.max(0, Math.min(1, stats.energy)) : 0;

    // Sanitize bands/peaks against NaN/Inf chaos audio fuzzing
    for (let i = 0; i < 64; i++) {
      const b = this.bands[i];
      this.bands[i] = Number.isFinite(b) ? Math.max(0, Math.min(1, b)) : 0;
      const p = this.peaks[i];
      this.peaks[i] = Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : 0;
    }

    // Gentle calibrated thermal noise floor when idle so scientific instruments stay alive on benchtop
    if (!stats.active) {
      for (let i = 0; i < 64; i++) {
        const floor = 0.04 + 0.03 * Math.sin(this.time * 1.9 + i * 0.41) + 0.02 * Math.cos(this.time * 1.2 - i * 0.23);
        if (this.bands[i] < floor) this.bands[i] = floor;
        if (this.peaks[i] < this.bands[i]) this.peaks[i] = this.bands[i];
      }
    }

    const timeL = data?.timeL;
    const timeR = data?.timeR || timeL;
    if (timeL && timeL.length >= 128 && stats.active) {
      const step = Math.max(1, Math.floor(timeL.length / 128));
      for (let i = 0; i < 128; i++) {
        const idx = Math.min(timeL.length - 1, i * step);
        const wl = timeL[idx];
        const wr = timeR ? timeR[idx] : wl;
        this.wave[i] = Number.isFinite(wl) ? Math.max(-1, Math.min(1, wl)) : 0;
        this.waveR[i] = Number.isFinite(wr) ? Math.max(-1, Math.min(1, wr)) : this.wave[i];
      }
    } else {
      for (let i = 0; i < 128; i++) {
        const u = i / 127;
        const amp = stats.active ? 0.45 : 0.14;
        this.wave[i] = Math.sin(u * Math.PI * 6 + this.time * 4.5) * amp;
        this.waveR[i] = Math.cos(u * Math.PI * 6 + this.time * 4.2) * amp;
      }
    }

    // Push rolling history row for EEM/lock-in strip charts
    const rowOff = this.histRow * 64;
    for (let i = 0; i < 64; i++) this.history[rowOff + i] = this.bands[i];
    this.histRow = (this.histRow + 1) % 48;
  }

  _drawInstrumentFrame(ctx, w, h, spec, skipPointer = false) {
    // Dark laboratory benchtop background vignette
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * 0.1, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    bg.addColorStop(0, '#131720');
    bg.addColorStop(1, '#05070a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const padX = Math.max(18, Math.min(48, w * 0.032));
    const padY = Math.max(16, Math.min(36, h * 0.04));
    const fw = w - padX * 2;
    const fh = h - padY * 2;

    // Outer instrument machined faceplate chassis
    const chGrad = ctx.createLinearGradient(padX, padY, padX, padY + fh);
    if (spec.darkBezel) {
      chGrad.addColorStop(0, spec.bezel);
      chGrad.addColorStop(1, spec.trim);
    } else {
      chGrad.addColorStop(0, spec.bezel);
      chGrad.addColorStop(1, '#b6b2a6');
    }
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.68)';
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 12;
    ctx.fillStyle = chGrad;
    ctx.beginPath();
    ctx.roundRect(padX, padY, fw, fh, 12);
    ctx.fill();
    ctx.restore();

    // Machined chamfer highlight + outer hairline border
    ctx.strokeStyle = spec.darkBezel ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(padX + 1, padY + 1, fw - 2, fh - 2, 11);
    ctx.stroke();

    // Corner hex rack-mount bolts
    for (const [bx, by] of [[padX + 14, padY + 14], [padX + fw - 14, padY + 14], [padX + 14, padY + fh - 14], [padX + fw - 14, padY + fh - 14]]) {
      ctx.fillStyle = spec.darkBezel ? '#0a0c10' : '#646b75';
      ctx.beginPath(); ctx.arc(bx, by, 4.2, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = spec.darkBezel ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // Instrument nameplate header bar
    const topH = Math.max(36, Math.min(46, fh * 0.08));
    const textMain = spec.darkBezel ? '#e2e8f0' : '#181c22';
    const textSub = spec.darkBezel ? '#94a3b8' : '#475569';
    ctx.fillStyle = textMain;
    ctx.font = `700 ${Math.max(12, Math.min(15, fw * 0.012))}px ${SANS}`;
    ctx.textAlign = 'left';
    const brandX = padX + 30;
    const headerY = padY + topH * 0.62;
    ctx.fillText(spec.brand, brandX, headerY);
    const brandW = ctx.measureText(spec.brand).width;

    // Live acquisition status LED & unit readout on right
    const monoFont = `600 ${Math.max(10, Math.min(12, fw * 0.0095))}px ${MONO}`;
    ctx.font = monoFont;
    const unitsW = ctx.measureText(spec.units).width;
    ctx.textAlign = 'right';
    ctx.fillStyle = spec.darkBezel ? spec.accent : '#0f172a';
    ctx.fillText(spec.units, padX + fw - 30, headerY);

    ctx.textAlign = 'left';
    ctx.fillStyle = textSub;
    const modelX = brandX + brandW + 10;
    const maxModelW = Math.max(40, (padX + fw - 30 - unitsW - 18) - modelX);
    let modelStr = `·  ${spec.model}`;
    if (ctx.measureText(modelStr).width > maxModelW) {
      while (modelStr.length > 4 && ctx.measureText(modelStr + '…').width > maxModelW) {
        modelStr = modelStr.slice(0, -1);
      }
      modelStr += '…';
    }
    if (maxModelW > 48) {
      ctx.fillText(modelStr, modelX, headerY);
    }

    // Right hardware control column (knobs, softkeys, BNC jacks)
    const ctrlW = Math.max(110, Math.min(168, fw * 0.145));
    const sx = padX + 22;
    const sy = padY + topH + 6;
    const sw = fw - ctrlW - 44;
    const sh = fh - topH - 28;

    // Recessed anti-reflective display bezel
    ctx.fillStyle = '#05070b';
    ctx.beginPath();
    ctx.roundRect(sx - 4, sy - 4, sw + 8, sh + 8, 8);
    ctx.fill();
    ctx.strokeStyle = spec.darkBezel ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Right physical control deck (softkeys, machined encoder knob, BNC inputs)
    const cx = sx + sw + 18;
    const cy = sy;
    const softLabels = ['AUTO', 'PEAK', 'SPAN', 'AVG', 'CAL'];
    for (let i = 0; i < softLabels.length; i++) {
      const ky = cy + 6 + i * Math.min(34, (sh * 0.42) / 5);
      const kh = Math.min(26, (sh * 0.42) / 5 - 6);
      ctx.fillStyle = spec.darkBezel ? '#12161e' : '#334155';
      ctx.beginPath(); ctx.roundRect(cx, ky, ctrlW - 12, kh, 4); ctx.fill();
      ctx.strokeStyle = i === 1 ? spec.accent : 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = i === 1 ? spec.accent : '#cbd5e1';
      ctx.font = `600 10px ${MONO}`;
      ctx.textAlign = 'center';
      ctx.fillText(softLabels[i], cx + (ctrlW - 12) * 0.5, ky + kh * 0.66);
    }

    // Machined rotary vernier encoder knob
    const knobR = Math.min(28, ctrlW * 0.25);
    const kx = cx + (ctrlW - 12) * 0.5;
    const ky = cy + sh * 0.63;
    const kGrad = ctx.createRadialGradient(kx - knobR * 0.3, ky - knobR * 0.3, 2, kx, ky, knobR);
    kGrad.addColorStop(0, '#64748b');
    kGrad.addColorStop(0.7, '#1e293b');
    kGrad.addColorStop(1, '#090d14');
    ctx.fillStyle = kGrad;
    ctx.beginPath(); ctx.arc(kx, ky, knobR, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    if (!skipPointer) {
      const kAng = -Math.PI * 0.6 + this.bass * 1.6 + Math.sin(this.time * 0.6) * 0.25;
      ctx.strokeStyle = spec.accent;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(kx + Math.cos(kAng) * knobR * 0.28, ky + Math.sin(kAng) * knobR * 0.28);
      ctx.lineTo(kx + Math.cos(kAng) * knobR * 0.82, ky + Math.sin(kAng) * knobR * 0.82);
      ctx.stroke();
    }

    // Twin metallic BNC coaxial input jacks at bottom-right
    const bncY = cy + sh - 24;
    for (let j = 0; j < 2; j++) {
      const bx = cx + (ctrlW - 12) * (j === 0 ? 0.28 : 0.72);
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath(); ctx.arc(bx, bncY, 11, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#334155';
      ctx.beginPath(); ctx.arc(bx, bncY, 7.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#facc15';
      ctx.beginPath(); ctx.arc(bx, bncY, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = textSub;
      ctx.font = `600 8.5px ${MONO}`;
      ctx.textAlign = 'center';
      ctx.fillText(j === 0 ? 'IN A' : 'TRIG', bx, bncY - 15);
    }

    return { sx, sy, sw, sh, kx, ky, knobR };
  }

  _drawGraticule(ctx, x, y, w, h, cols = 10, rows = 8, color = 'rgba(148, 163, 184, 0.14)') {
    ctx.strokeStyle = color;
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
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.26)';
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }

  _drawScreenGlass(ctx, sx, sy, sw, sh) {
    // Subtle anti-reflective lab glass diagonal specular sheen
    const glare = ctx.createLinearGradient(sx, sy, sx + sw * 0.6, sy + sh * 0.5);
    glare.addColorStop(0, 'rgba(255, 255, 255, 0.055)');
    glare.addColorStop(0.35, 'rgba(255, 255, 255, 0.012)');
    glare.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = glare;
    ctx.fillRect(sx, sy, sw, sh);
  }

  _ensureDpxBuffers() {
    if (!this._dpxHist) {
      this._dpxHist = new Float32Array(DPX_W * DPX_H);
      this._dpxSpec512 = new Float32Array(DPX_W);
      this._dpxAvg512 = new Float32Array(DPX_W);
      this._dpxMax512 = new Float32Array(DPX_W);
      this._dpxSurf = createPixelSurface(DPX_W, DPX_H);
      this._wfRing512 = new Float32Array(WF_W * WF_H);
      this._wfRingRow = 0;
      this._wfSurf = createPixelSurface(WF_W, WF_H);
      this._dpxFrame = 0;
    }
  }

  _sampleSpectrum512(out) {
    const freqMain = this._lastData?.freqMain;
    const hasFft = freqMain && freqMain.length >= 64;
    const sr = Number.isFinite(this._lastData?.sampleRate) && this._lastData.sampleRate > 0 ? this._lastData.sampleRate : 48000;
    const nyq = sr * 0.5;
    const logMin = Math.log(28);
    const logSpan = Math.log(Math.min(20000, nyq * 0.94)) - logMin;
    const fftLen = hasFft ? freqMain.length : 0;

    for (let x = 0; x < DPX_W; x++) {
      const u = x / (DPX_W - 1);
      const bi = u * 63;
      const b0 = bi | 0;
      const b1 = b0 < 63 ? b0 + 1 : 63;
      const frac = bi - b0;
      let val = this.bands[b0] + (this.bands[b1] - this.bands[b0]) * frac;
      if (hasFft && fftLen > 2) {
        const hz = Math.exp(logMin + u * logSpan);
        const fIdx = (hz / nyq) * (fftLen - 1);
        const i0 = Math.max(0, Math.min(fftLen - 1, fIdx | 0));
        const db = freqMain[i0];
        if (Number.isFinite(db)) {
          const lin = Math.max(0, Math.min(1, (db + 96) / 90));
          // Blend high-res FFT detail onto calibrated log-band envelope for authentic RBW skirts
          val = val * 0.55 + lin * 0.45;
        }
      }
      out[x] = Number.isFinite(val) ? (val < 0 ? 0 : val > 1 ? 1 : val) : 0;
    }
  }

  _renderCachedLabDeck(ctx, w, h, mode, spec) {
    this._plateIds.add(mode);
    const dpr = resolveCanvasDpr(ctx);

    const drawStaticPlate = (pctx) => {
      const frame = this._drawInstrumentFrame(pctx, w, h, spec, true);
      const { sx, sy, sw, sh } = frame;
      const gx = sx + 48;
      const gy = sy + 28;
      const gw = sw - 68;
      const gh = sh - 60;

      pctx.save();
      pctx.beginPath();
      pctx.roundRect(sx, sy, sw, sh, 6);
      pctx.clip();

      pctx.fillStyle = '#060a11';
      pctx.fillRect(sx, sy, sw, sh);

      let extra = null;
      if (mode === 'spec-vna-smith') {
        const smithR = Math.min(gh * 0.45, gw * 0.24);
        const scx = gx + smithR + 12;
        const scy = gy + gh * 0.5;
        pctx.strokeStyle = 'rgba(250, 204, 21, 0.42)';
        pctx.lineWidth = 1.4;
        pctx.beginPath(); pctx.arc(scx, scy, smithR, 0, Math.PI * 2); pctx.stroke();
        pctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
        pctx.lineWidth = 1;
        for (const rVal of [0.25, 0.5, 0.75]) {
          pctx.beginPath(); pctx.arc(scx + smithR * (1 - rVal), scy, smithR * rVal, 0, Math.PI * 2); pctx.stroke();
        }
        pctx.beginPath();
        pctx.moveTo(scx - smithR, scy); pctx.lineTo(scx + smithR, scy);
        pctx.moveTo(scx, scy - smithR); pctx.lineTo(scx, scy + smithR);
        pctx.stroke();

        const rx = scx + smithR + 28;
        const rw = gw - (smithR * 2 + 40);
        this._drawGraticule(pctx, rx, gy, rw, gh, 8, 6, 'rgba(148, 163, 184, 0.14)');
        pctx.fillStyle = '#facc15';
        pctx.font = `600 10px ${MONO}`;
        pctx.textAlign = 'left';
        pctx.fillText('CH1 S11 SMITH (50Ω · 512² PERSIST)', gx, gy + 12);
        pctx.fillStyle = '#38bdf8';
        pctx.fillText('CH2 S21 LOG MAG 10 dB/div', rx + 8, gy + 14);
        const s21X = Float32Array.from({ length: 64 }, (_, i) => rx + (i / 63) * rw);
        extra = { smithR, scx, scy, rx, rw, s21X, s21BaseY: gy + 24, s21AmpY: gh - 48 };
      } else if (mode === 'spec-rtsa-dpx') {
        const topH2 = Math.round(gh * 0.56);
        const botY = gy + topH2 + 16;
        const botH = gh - topH2 - 16;
        // Precision 10x10 calibrated DPX graticule
        this._drawGraticule(pctx, gx, gy, gw, topH2, 10, 10, 'rgba(34, 211, 238, 0.16)');
        pctx.strokeStyle = 'rgba(34, 211, 238, 0.28)';
        pctx.lineWidth = 1;
        pctx.strokeRect(gx + 0.5, botY + 0.5, gw - 1, botH - 1);

        // Static dBm & frequency axis scales
        pctx.fillStyle = '#94a3b8';
        pctx.font = `500 9px ${MONO}`;
        pctx.textAlign = 'right';
        for (let r = 0; r <= 5; r++) {
          const dbLbl = `${-r * 20}`;
          pctx.fillText(dbLbl, gx - 6, gy + (r / 5) * topH2 + 3);
        }
        pctx.fillStyle = '#64748b';
        pctx.fillText('0s', gx - 6, botY + 8);
        pctx.fillText('-9s', gx - 6, botY + botH * 0.5 + 3);
        pctx.fillText('-18s', gx - 6, botY + botH - 2);

        pctx.textAlign = 'center';
        pctx.fillStyle = '#94a3b8';
        const freqLbls = ['2.420', '2.430', '2.440', '2.450', '2.460 GHz'];
        for (let i = 0; i < freqLbls.length; i++) {
          pctx.fillText(freqLbls[i], gx + (i / (freqLbls.length - 1)) * gw, botY + botH + 13);
        }
        // Top RSA5126B static RF parameter strip
        pctx.textAlign = 'left';
        pctx.fillStyle = '#22d3ee';
        pctx.font = `600 9.5px ${MONO}`;
        pctx.fillText('CF 2.440 GHz  SPAN 40.0 MHz  RBW 100 kHz  VBW 30 kHz  REF 0.0 dBm', gx, gy - 9);
        pctx.textAlign = 'right';
        pctx.fillStyle = '#facc15';
        pctx.fillText('DPX 292,000 wfms/s · 512×256', gx + gw, gy - 9);
        extra = { topH2, botY, botH, wfDrawW: gw, wfDrawH: botH };
      } else if (mode === 'spec-eye-diagram') {
        this._drawGraticule(pctx, gx, gy, gw, gh, 10, 8, 'rgba(74, 222, 128, 0.16)');
        pctx.fillStyle = '#86efac';
        pctx.font = `600 9.5px ${MONO}`;
        pctx.textAlign = 'left';
        pctx.fillText('PAM4 224 Gbps · 512×256 DIGITAL PHOSPHOR PERSISTENCE · BER < 1e-12', gx, gy - 9);
        extra = { eyeMidY: gy + gh * 0.5, eyeAmpY: gh * 0.44 };
      }

      this._drawScreenGlass(pctx, sx, sy, sw, sh);
      pctx.restore();
      const eqX = Float32Array.from({ length: 64 }, (_, i) => sx + 12 + (i / 63) * (sw - 24));
      return { ...frame, gx, gy, gw, gh, eqX, eqBaseY: sy + sh - 6, extra };
    };

    const entry = deckPlateCache.getOrRender({ presetId: mode, w, h, dpr, variantKey: 'v2' }, drawStaticPlate);
    let L;
    if (entry) {
      deckPlateCache.blit(ctx, entry, { clear: false });
      L = entry.meta;
    } else {
      L = drawStaticPlate(ctx);
    }

    // Stage 2: Dynamic encoder knob pointer
    const kAng = -Math.PI * 0.6 + this.bass * 1.6 + Math.sin(this.time * 0.6) * 0.25;
    const kca = Math.cos(kAng), ksa = Math.sin(kAng);
    ctx.strokeStyle = spec.accent;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(L.kx + kca * L.knobR * 0.28, L.ky + ksa * L.knobR * 0.28);
    ctx.lineTo(L.kx + kca * L.knobR * 0.82, L.ky + ksa * L.knobR * 0.82);
    ctx.stroke();

    const { gx, gy, gw, gh, eqX, eqBaseY, extra } = L;

    if (mode === 'spec-vna-smith') {
      const { smithR, scx, scy, s21X, s21BaseY, s21AmpY } = extra;
      if (!this._smithHist) {
        this._smithHist = new Float32Array(SMITH_RES * SMITH_RES);
        this._smithSurf = createPixelSurface(SMITH_RES, SMITH_RES);
      }
      const sHist = this._smithHist;
      const sLen = SMITH_RES * SMITH_RES;
      for (let i = 0; i < sLen; i++) {
        const v = sHist[i] * 0.89;
        sHist[i] = v < 0.004 ? 0 : v;
      }

      const half = (SMITH_RES - 1) * 0.5;
      for (let swp = 0; swp < 3; swp++) {
        const tAng = -this.time * 1.4 - swp * 0.06;
        const ct = Math.cos(tAng), st = Math.sin(tAng);
        const wgt = swp === 0 ? 0.52 : 0.22;
        let px0 = 0, py0 = 0;
        for (let i = 0; i < 64; i++) {
          const b = this.bands[i];
          const f = 0.18 + b * 0.72 + (swp - 1) * 0.012;
          const rNorm = f < 0.94 ? (f < 0.02 ? 0.02 : f) : 0.94;
          const bc = SMITH_BASE_COS[i], bs = SMITH_BASE_SIN[i];
          const px1 = half + (bc * ct - bs * st) * half * rNorm;
          const py1 = half + (bs * ct + bc * st) * half * rNorm;
          if (i > 0) _plotPersistenceLine(sHist, SMITH_RES, SMITH_RES, px0, py0, px1, py1, wgt);
          px0 = px1; py0 = py1;
        }
      }

      const sSurf = this._smithSurf;
      if (sSurf && sSurf.u32 && sSurf.ctx && sSurf.img) {
        const u32 = sSurf.u32;
        for (let i = 0; i < sLen; i++) {
          const v = sHist[i];
          u32[i] = v <= 0 ? 0 : SMITH_U32[v >= 1 ? 255 : ((v * 255 + 0.5) | 0)];
        }
        sSurf.ctx.putImageData(sSurf.img, 0, 0);
        const prevSmooth = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(sSurf.canvas, scx - smithR, scy - smithR, smithR * 2, smithR * 2);
        ctx.imageSmoothingEnabled = prevSmooth;
      }

      // Live crisp S11 vector trace on top
      const tAng = -this.time * 1.4;
      const ct = Math.cos(tAng), st = Math.sin(tAng);
      ctx.beginPath();
      let mx = scx, my = scy;
      for (let i = 0; i < 64; i++) {
        const b = this.bands[i];
        const f = 0.18 + b * 0.72;
        const rad = smithR * (f < 0.94 ? f : 0.94);
        const bc = SMITH_BASE_COS[i], bs = SMITH_BASE_SIN[i];
        const px = scx + (bc * ct - bs * st) * rad;
        const py = scy + (bs * ct + bc * st) * rad;
        if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        if (i === 32) { mx = px; my = py; }
      }
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      const sGlow = deckPlateCache.getGlowSprite('#facc15', 14, dpr);
      if (sGlow && Number.isFinite(mx) && Number.isFinite(my)) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.65;
        ctx.drawImage(sGlow.canvas, mx - sGlow.half, my - sGlow.half, sGlow.size, sGlow.size);
        ctx.restore();
      }

      // Right S21 log-mag trace
      ctx.beginPath();
      for (let i = 0; i < 64; i++) {
        const px = s21X[i];
        const py = s21BaseY + this.bands[i] * s21AmpY;
        if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.0;
      ctx.stroke();
    } else if (mode === 'spec-rtsa-dpx') {
      const { topH2, botY, wfDrawW, wfDrawH } = extra;
      this._ensureDpxBuffers();
      const dHist = this._dpxHist;
      const spec512 = this._dpxSpec512;
      const avg512 = this._dpxAvg512;
      const max512 = this._dpxMax512;
      const wfRing = this._wfRing512;
      this._sampleSpectrum512(spec512);

      // Update exponential Average & Max-Hold traces across 512 bins
      let peakBin = 0, peakVal = 0;
      for (let x = 0; x < DPX_W; x++) {
        const s = spec512[x];
        if (this._dpxFrame === 0) {
          avg512[x] = s;
          max512[x] = s;
        } else {
          avg512[x] += (s - avg512[x]) * 0.14;
          const m = max512[x] - 0.0035;
          max512[x] = s > m ? s : (m < 0 ? 0 : m);
        }
        if (s > peakVal) { peakVal = s; peakBin = x; }
      }
      this._dpxFrame++;

      // Decay 512x256 DPX persistence matrix
      const dLen = DPX_W * DPX_H;
      for (let i = 0; i < dLen; i++) {
        const v = dHist[i] * 0.895;
        dHist[i] = v < 0.004 ? 0 : v;
      }

      // Accumulate 6 interpolated multi-trace RF sweeps for authentic DPX probability density cloud
      const wave = this.wave;
      const waveR = this.waveR;
      const hAmp = 0.012 + this.high * 0.025;
      const phaseBase = this.time * 9.0;
      const maxY = DPX_H - 1;
      for (let tr = 0; tr < 6; tr++) {
        const trSpread = (tr - 2.5) * hAmp;
        const trWgt = tr === 2 || tr === 3 ? 0.34 : 0.19;
        let prevY = 0;
        for (let x = 0; x < DPX_W; x++) {
          const wIdx = (x >> 2) & 127;
          const micro = (tr & 1) === 0 ? wave[wIdx] : waveR[wIdx];
          const mod = trSpread + micro * 0.018 * (0.4 + this.energy) + Math.sin(x * 0.17 + phaseBase + tr * 1.9) * 0.008;
          let v = spec512[x] + mod;
          if (v < 0) v = 0; else if (v > 1) v = 1;
          const iy = ((1 - v) * maxY + 0.5) | 0;
          if (x === 0) {
            const idx = iy * DPX_W + x;
            const nv = dHist[idx] + trWgt;
            dHist[idx] = nv > 1 ? 1 : nv;
          } else {
            const yMin = iy < prevY ? iy : prevY;
            const yMax = iy > prevY ? iy : prevY;
            for (let y = yMin; y <= yMax; y++) {
              const idx = y * DPX_W + x;
              const nv = dHist[idx] + trWgt;
              dHist[idx] = nv > 1 ? 1 : nv;
            }
          }
          prevY = iy;
        }
      }

      // Blit 512x256 DPX Digital Phosphor ImageData surface 1:1 into spectrum window
      const dSurf = this._dpxSurf;
      if (dSurf && dSurf.u32 && dSurf.ctx && dSurf.img) {
        const u32 = dSurf.u32;
        for (let i = 0; i < dLen; i++) {
          const v = dHist[i];
          u32[i] = v <= 0 ? 0 : DPX_U32[v >= 1 ? 255 : ((v * 255 + 0.5) | 0)];
        }
        dSurf.ctx.putImageData(dSurf.img, 0, 0);
        const prevSmooth = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(dSurf.canvas, gx, gy, gw, topH2);
        ctx.imageSmoothingEnabled = prevSmooth;
      }

      // Crisp Average trace (#38bdf8) & Max-Hold trace (#f8fafc)
      ctx.lineWidth = 1.35;
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.88)';
      ctx.beginPath();
      for (let x = 0; x < DPX_W; x += 2) {
        const px = gx + (x / (DPX_W - 1)) * gw;
        const py = gy + (1 - avg512[x]) * (topH2 - 4) + 2;
        if (x === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.92)';
      ctx.beginPath();
      for (let x = 0; x < DPX_W; x += 2) {
        const px = gx + (x / (DPX_W - 1)) * gw;
        const py = gy + (1 - max512[x]) * (topH2 - 4) + 2;
        if (x === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Live RF Peak Marker M1 diamond + phosphor glow sprite
      const m1x = gx + (peakBin / (DPX_W - 1)) * gw;
      const m1y = gy + (1 - peakVal) * (topH2 - 4) + 2;
      if (Number.isFinite(m1x) && Number.isFinite(m1y)) {
        const dpxGlow = deckPlateCache.getGlowSprite('#22d3ee', 14, dpr);
        if (dpxGlow) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.65;
          ctx.drawImage(dpxGlow.canvas, m1x - dpxGlow.half, m1y - dpxGlow.half, dpxGlow.size, dpxGlow.size);
          ctx.restore();
        }
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.moveTo(m1x, m1y - 5);
        ctx.lineTo(m1x + 4, m1y);
        ctx.lineTo(m1x, m1y + 5);
        ctx.lineTo(m1x - 4, m1y);
        ctx.closePath();
        ctx.fill();
        const m1Freq = (2.42 + (peakBin / (DPX_W - 1)) * 0.04).toFixed(4);
        const m1Dbm = (-100 + peakVal * 100).toFixed(1);
        ctx.font = `600 9.5px ${MONO}`;
        ctx.textAlign = 'left';
        ctx.fillStyle = '#facc15';
        ctx.fillText(`M1 ${m1Freq} GHz  ${m1Dbm} dBm`, gx + 8, gy + 14);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#f8fafc';
        ctx.fillText('MAX HOLD', gx + gw - 8, gy + 14);
        ctx.fillStyle = '#38bdf8';
        ctx.fillText('AVG', gx + gw - 74, gy + 14);
      }

      // 512x180 High-Resolution Scrolling Spectrogram Waterfall (zero-GC circular ring + Uint32Array shift)
      const ringOff = this._wfRingRow * WF_W;
      wfRing.set(spec512, ringOff);
      this._wfRingRow = (this._wfRingRow + 1) % WF_H;

      const wSurf = this._wfSurf;
      if (wSurf && wSurf.u32 && wSurf.ctx && wSurf.img) {
        const wu32 = wSurf.u32;
        wu32.copyWithin(WF_W, 0, (WF_H - 1) * WF_W);
        for (let c = 0; c < WF_W; c++) {
          const v = spec512[c];
          wu32[c] = WATERFALL_U32[v <= 0 ? 0 : v >= 1 ? 255 : ((v * 255 + 0.5) | 0)];
        }
        wSurf.ctx.putImageData(wSurf.img, 0, 0);
        const prevSmooth = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(wSurf.canvas, gx, botY, wfDrawW, wfDrawH);
        ctx.imageSmoothingEnabled = prevSmooth;
      }
    } else if (mode === 'spec-eye-diagram') {
      const { eyeMidY, eyeAmpY } = extra;
      if (!this._eyeHist) {
        this._eyeHist = new Float32Array(EYE_W * EYE_H);
        this._eyeSurf = createPixelSurface(EYE_W, EYE_H);
      }
      const eHist = this._eyeHist;
      const eLen = EYE_W * EYE_H;
      for (let i = 0; i < eLen; i++) {
        const v = eHist[i] * 0.86;
        eHist[i] = v < 0.004 ? 0 : v;
      }

      const tPhase = this.time * 4;
      const highAmp = 0.03 * this.high;
      const midRow = (EYE_H - 1) * 0.5;
      const ampRow = EYE_H * 0.44;
      for (let ti = 0; ti < EYE_TRACES.length; ti++) {
        const trObj = EYE_TRACES[ti];
        const lA = trObj.lA, dAB = trObj.dAB, dBC = trObj.dBC;
        const bVal = this.bands[trObj.bandIdx] || 0;
        const jitter = (bVal - 0.3) * 0.08;
        const c1 = 0.25 + jitter;
        const c2 = 0.75 - jitter;
        const ph = tPhase + trObj.tr;
        const cosP = Math.cos(ph) * highAmp;
        const sinP = Math.sin(ph) * highAmp;
        let prevY = 0;
        for (let x = 0; x < EYE_W; x++) {
          const u = EYE_U_512[x];
          const x1 = (u - c1) * 26;
          const x2 = (u - c2) * 26;
          const s1 = x1 <= -EYE_SIG_SPAN ? 0 : x1 >= EYE_SIG_SPAN ? 1 : EYE_SIGMOID_LUT[((x1 + EYE_SIG_SPAN) * EYE_SIG_SCALE + 0.5) | 0];
          const s2 = x2 <= -EYE_SIG_SPAN ? 0 : x2 >= EYE_SIG_SPAN ? 1 : EYE_SIGMOID_LUT[((x2 + EYE_SIG_SPAN) * EYE_SIG_SCALE + 0.5) | 0];
          const v = lA + dAB * s1 + dBC * s2 + (EYE_SIN_512[x] * cosP + EYE_COS_512[x] * sinP);
          let iy = Math.round(midRow - v * ampRow);
          if (iy < 0) iy = 0; else if (iy >= EYE_H) iy = EYE_H - 1;
          if (x === 0) {
            const idx = iy * EYE_W + x;
            const nv = eHist[idx] + 0.24;
            eHist[idx] = nv > 1 ? 1 : nv;
          } else {
            const yMin = iy < prevY ? iy : prevY;
            const yMax = iy > prevY ? iy : prevY;
            for (let y = yMin; y <= yMax; y++) {
              const idx = y * EYE_W + x;
              const nv = eHist[idx] + 0.22;
              eHist[idx] = nv > 1 ? 1 : nv;
            }
          }
          prevY = iy;
        }
      }

      const eSurf = this._eyeSurf;
      if (eSurf && eSurf.u32 && eSurf.ctx && eSurf.img) {
        const eu32 = eSurf.u32;
        for (let i = 0; i < eLen; i++) {
          const v = eHist[i];
          eu32[i] = v <= 0 ? 0 : EYE_U32[v >= 1 ? 255 : ((v * 255 + 0.5) | 0)];
        }
        eSurf.ctx.putImageData(eSurf.img, 0, 0);
        const prevSmooth = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(eSurf.canvas, gx, gy, gw, gh);
        ctx.imageSmoothingEnabled = prevSmooth;
      }

      // Red compliance eye-mask diamonds drawn crisply over phosphor persistence
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.90)';
      ctx.lineWidth = 1.6;
      const mx = gx + gw * 0.5;
      for (const ey of [-0.50, 0.0, 0.50]) {
        const my = eyeMidY - ey * eyeAmpY;
        ctx.beginPath();
        ctx.moveTo(mx - 42, my); ctx.lineTo(mx, my - 12); ctx.lineTo(mx + 42, my); ctx.lineTo(mx, my + 12);
        ctx.closePath(); ctx.stroke();
      }
    }

    if (this.showEqLine) {
      ctx.beginPath();
      ctx.moveTo(eqX[0], eqBaseY - this.bands[0] * 14);
      for (let i = 1; i < 64; i++) ctx.lineTo(eqX[i], eqBaseY - this.bands[i] * 14);
      ctx.strokeStyle = spec.accent;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  _updateRta64Audio(data, dt) {
    const rawDt = Number.isFinite(dt) ? dt : 0.0167;
    const safeDt = Math.min(0.05, Math.max(0.001, rawDt));
    this.time += safeDt;
    const d = data || {};

    const b64 = d.bands64 && d.bands64.length >= 64 ? d.bands64 : null;
    const tr64 = d.transients64 && d.transients64.length >= 64 ? d.transients64 : null;
    const freqRaw = (d.freq && d.freq.length >= 32) ? d.freq
      : (d.freqMain && d.freqMain.length >= 32) ? d.freqMain : null;
    const specRaw = (d.specSmooth && d.specSmooth.length >= 32) ? d.specSmooth : null;
    const rawSr = d.sampleRate;
    const sr = Number.isFinite(rawSr) && rawSr >= 8000 && rawSr <= 384000 ? rawSr : 48000;
    const nyq = sr * 0.5;
    const isByteFreq = freqRaw instanceof Uint8Array;
    const atk = 1 - Math.exp(-safeDt * 42);
    const rel = 1 - Math.exp(-safeDt * 12);
    const trDec = Math.exp(-safeDt * 14);
    const gravity = 2.65;
    const holdDur = 0.42;

    const rawRms = d.rmsLin;
    const safeRms = Number.isFinite(rawRms) && rawRms > 0 ? rawRms : 0;
    const explicitSilent = rawRms !== undefined && Number.isFinite(rawRms) && safeRms <= 0.00012 && !b64 && !tr64 && !freqRaw && !specRaw;

    for (let i = 0; i < RTA64_BANDS; i++) {
      let target = 0;
      if (!explicitSilent) {
        if (b64) {
          const v = b64[i];
          target = Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0;
        }
        if (freqRaw || specRaw) {
          const hz = RTA64_BAND_HZ[i];
          const src = specRaw || freqRaw;
          const len = src.length;
          const loHz = hz * 0.90;
          const hiHz = hz * 1.11;
          const i0 = Math.max(0, Math.min(len - 1, Math.floor((loHz / nyq) * len)));
          const i1 = Math.max(i0, Math.min(len - 1, Math.ceil((hiHz / nyq) * len)));
          let maxV = 0;
          for (let k = i0; k <= i1; k++) {
            const rv = src[k];
            if (!Number.isFinite(rv)) continue;
            let nv;
            if (specRaw) {
              nv = rv;
            } else if (isByteFreq) {
              nv = rv * (1 / 255);
            } else if (rv < 0) {
              nv = (rv + 66) * (1 / 66);
            } else if (rv > 1.05) {
              nv = rv * (1 / 255);
            } else {
              nv = rv;
            }
            if (nv > maxV) maxV = nv;
          }
          const fNorm = maxV < 0 ? 0 : maxV > 1 ? 1 : maxV;
          target = b64 ? (target * 0.6 + fNorm * 0.4) : fNorm;
        }
      }
      if (!Number.isFinite(target)) target = 0;
      else if (target < 0) target = 0;
      else if (target > 1) target = 1;

      const curRaw = this._rta64Levels[i];
      const cur = Number.isFinite(curRaw) ? curRaw : 0;
      let next = target > cur ? cur + (target - cur) * atk : cur + (target - cur) * rel;
      if (!Number.isFinite(next) || next < 0.0008) next = 0;
      else if (next > 1) next = 1;
      this._rta64Levels[i] = next;

      // Gravity-ballistic peak-hold caps (hold timer + downward acceleration)
      let pk = Number.isFinite(this._rta64Peaks[i]) ? this._rta64Peaks[i] : 0;
      let vel = Number.isFinite(this._rta64PeakVel[i]) ? this._rta64PeakVel[i] : 0;
      let hold = Number.isFinite(this._rta64PeakHold[i]) ? this._rta64PeakHold[i] : 0;
      if (next >= pk) {
        pk = next;
        vel = 0;
        hold = holdDur;
      } else if (hold > 0) {
        hold = Math.max(0, hold - safeDt);
      } else {
        vel = Math.min(2.4, vel + gravity * safeDt);
        pk -= vel * safeDt;
        if (pk <= next) {
          pk = next;
          vel = 0;
        }
      }
      this._rta64Peaks[i] = pk < 0.0008 ? 0 : (pk > 1 ? 1 : pk);
      this._rta64PeakVel[i] = vel;
      this._rta64PeakHold[i] = hold;

      // Sub-frame transient crest ticks
      const tIn = tr64 ? tr64[i] : 0;
      const tSafe = Number.isFinite(tIn) ? (tIn < 0 ? 0 : tIn > 1 ? 1 : tIn) : 0;
      const tPrev = Number.isFinite(this._rta64Trans[i]) ? this._rta64Trans[i] : 0;
      const tNext = tSafe > tPrev ? tSafe : tPrev * trDec;
      this._rta64Trans[i] = tNext < 0.015 ? 0 : tNext;
    }
  }

  _ensureRta64Sprites(colW, plotH, reflH, dpr) {
    const safeDpr = Math.max(1, Math.min(4, dpr));
    const pw = Math.max(2, Math.round(colW * safeDpr));
    const ph = Math.max(8, Math.round(plotH * safeDpr));
    const rph = Math.max(4, Math.round(reflH * safeDpr));
    const key = `${this._accent.qKey}|${this.isLight ? 1 : 0}|${pw}|${ph}|${rph}`;
    if (this._rta64SpriteKey === key && this._rta64BarSprite && this._rta64ReflSprite) {
      return true;
    }
    const barSurf = createPixelSurface(pw, ph);
    const reflSurf = createPixelSurface(pw, rph);
    if (!barSurf || !barSurf.ctx || !reflSurf || !reflSurf.ctx) {
      this._rta64BarSprite = null;
      this._rta64ReflSprite = null;
      this._rta64SpriteKey = '';
      return false;
    }
    const { r, g, b } = this._accent;
    const isLight = this.isLight;
    const bctx = barSurf.ctx;
    bctx.clearRect(0, 0, pw, ph);

    const lr = Math.min(255, Math.round(r + (255 - r) * 0.58));
    const lg = Math.min(255, Math.round(g + (255 - g) * 0.58));
    const lb = Math.min(255, Math.round(b + (255 - b) * 0.58));
    const dr = Math.round(r * (isLight ? 0.65 : 0.28));
    const dg = Math.round(g * (isLight ? 0.65 : 0.28));
    const db = Math.round(b * (isLight ? 0.65 : 0.28));

    if (typeof bctx.createLinearGradient === 'function') {
      const grad = bctx.createLinearGradient(0, ph, 0, 0);
      grad.addColorStop(0.00, `rgba(${dr},${dg},${db},${isLight ? 0.72 : 0.62})`);
      grad.addColorStop(0.50, `rgba(${r},${g},${b},${isLight ? 0.88 : 0.92})`);
      grad.addColorStop(0.84, `rgba(${lr},${lg},${lb},0.96)`);
      grad.addColorStop(0.92, isLight ? '#d97706' : '#fbbf24');
      grad.addColorStop(1.00, isLight ? '#dc2626' : '#fb7185');
      bctx.fillStyle = grad;
    } else {
      bctx.fillStyle = this._accent.hex;
    }
    bctx.fillRect(0, 0, pw, ph);

    // Subtle multi-segment LED micro-slits (cut dark 1px physical gaps every 4px)
    const pitch = Math.max(3, Math.round(3.5 * safeDpr));
    const gap = Math.max(1, Math.round(0.85 * safeDpr));
    bctx.globalCompositeOperation = 'destination-out';
    bctx.fillStyle = '#000';
    for (let y = ph - pitch; y > 0; y -= pitch) {
      bctx.fillRect(0, y, pw, gap);
    }
    bctx.globalCompositeOperation = 'source-over';

    // Wet-obsidian mirrored bottom reflection sprite
    const rctx = reflSurf.ctx;
    rctx.clearRect(0, 0, pw, rph);
    if (typeof rctx.createLinearGradient === 'function') {
      const rgrad = rctx.createLinearGradient(0, 0, 0, rph);
      rgrad.addColorStop(0.00, `rgba(${r},${g},${b},${isLight ? 0.24 : 0.34})`);
      rgrad.addColorStop(0.38, `rgba(${r},${g},${b},${isLight ? 0.08 : 0.12})`);
      rgrad.addColorStop(1.00, `rgba(${r},${g},${b},0)`);
      rctx.fillStyle = rgrad;
    } else {
      rctx.fillStyle = `rgba(${r},${g},${b},0.16)`;
    }
    rctx.fillRect(0, 0, pw, rph);
    rctx.globalCompositeOperation = 'destination-out';
    rctx.fillStyle = '#000';
    for (let y = 0; y < rph; y += pitch) {
      rctx.fillRect(0, y, pw, gap);
    }
    rctx.globalCompositeOperation = 'source-over';

    this._rta64BarSprite = barSurf.canvas;
    this._rta64ReflSprite = reflSurf.canvas;
    this._rta64SpriteKey = key;
    return true;
  }

  _renderMasteringRta64(ctx, w, h, data, dt) {
    this._updateRta64Audio(data, dt);
    const safeW = Math.max(64, Number.isFinite(w) ? w : 1280);
    const safeH = Math.max(64, Number.isFinite(h) ? h : 720);
    const dpr = resolveCanvasDpr(ctx);
    const ac = this._accent || DEFAULT_ACCENT;
    const isLight = this.isLight;
    const presetId = 'spec-mastering-rta64';
    this._plateIds.add(presetId);

    const padL = Math.max(12, Math.round(safeW * 0.016));
    const padR = 48;
    const padT = Math.max(18, Math.round(safeH * 0.032));
    const plotW = Math.max(64, safeW - padL - padR);
    const baselineY = Math.round(safeH * 0.785);
    const plotH = Math.max(32, baselineY - padT);
    const reflH = Math.max(16, safeH - baselineY - 12);
    const colStep = plotW / RTA64_BANDS;
    const colGap = Math.max(1, Math.min(3, colStep * 0.18));
    const colW = Math.max(1.5, colStep - colGap);

    const variantKey = `rta64|t:${isLight ? 'L' : 'D'}|${this.themeId}|a:${ac.qKey}`;

    const drawStatic = (pctx) => {
      // Pure borderless full-viewport studio obsidian field (or clean studio light field)
      if (typeof pctx.createLinearGradient === 'function') {
        const bg = pctx.createLinearGradient(0, 0, 0, safeH);
        if (isLight) {
          bg.addColorStop(0, '#f4f6fa');
          bg.addColorStop(0.76, '#eef2f7');
          bg.addColorStop(0.79, '#e5eaf2');
          bg.addColorStop(1, '#dce3ee');
        } else {
          bg.addColorStop(0, '#05070b');
          bg.addColorStop(0.75, '#06080d');
          bg.addColorStop(0.79, '#04060a');
          bg.addColorStop(1, '#020306');
        }
        pctx.fillStyle = bg;
      } else {
        pctx.fillStyle = isLight ? '#f4f6fa' : '#06080d';
      }
      pctx.fillRect(0, 0, safeW, safeH);

      // Subtle accent atmospheric glow along the wet-obsidian mirror horizon
      if (typeof pctx.createRadialGradient === 'function') {
        const hor = pctx.createRadialGradient(
          safeW * 0.5, baselineY, 10,
          safeW * 0.5, baselineY, Math.max(safeW * 0.55, 220),
        );
        hor.addColorStop(0, `rgba(${ac.r},${ac.g},${ac.b},${isLight ? 0.08 : 0.085})`);
        hor.addColorStop(0.5, `rgba(${ac.r},${ac.g},${ac.b},${isLight ? 0.025 : 0.028})`);
        hor.addColorStop(1, 'rgba(0,0,0,0)');
        pctx.fillStyle = hor;
        pctx.fillRect(0, Math.max(0, baselineY - plotH * 0.45), safeW, safeH - Math.max(0, baselineY - plotH * 0.45));
      }

      const px1 = 1 / Math.max(1, dpr);
      const snap = (v) => (Math.round(v * dpr) + 0.5) / dpr;

      // Crisp 1px physical-pixel horizontal dBFS reference hairlines + right-edge micro-labels
      pctx.lineWidth = px1;
      pctx.font = `500 9.5px ${MONO}`;
      pctx.textAlign = 'left';
      pctx.textBaseline = 'middle';
      pctx.strokeStyle = isLight ? 'rgba(15,23,42,0.11)' : 'rgba(148,163,184,0.11)';
      pctx.beginPath();
      for (let i = 0; i < RTA64_DB_MARKS.length; i++) {
        const db = RTA64_DB_MARKS[i];
        const y = snap(padT + (Math.abs(db) / 66) * plotH);
        pctx.moveTo(padL, y);
        pctx.lineTo(padL + plotW, y);
      }
      pctx.stroke();

      pctx.fillStyle = isLight ? 'rgba(30,41,59,0.62)' : 'rgba(148,163,184,0.58)';
      for (let i = 0; i < RTA64_DB_MARKS.length; i++) {
        const db = RTA64_DB_MARKS[i];
        const y = padT + (Math.abs(db) / 66) * plotH;
        pctx.fillText(`${db} dB`, padL + plotW + 6, y);
      }

      // Logarithmic ISO frequency hairlines (20 Hz .. 20 kHz)
      pctx.strokeStyle = isLight ? 'rgba(15,23,42,0.08)' : 'rgba(148,163,184,0.085)';
      pctx.beginPath();
      for (let i = 0; i < RTA64_ISO_FREQS.length; i++) {
        const f = RTA64_ISO_FREQS[i][0];
        const u = (Math.log10(f) - RTA64_LOG_MIN) / RTA64_LOG_SPAN;
        const x = snap(padL + u * plotW);
        pctx.moveTo(x, padT);
        pctx.lineTo(x, baselineY);
      }
      pctx.stroke();

      // Razor-crisp wet-obsidian horizon baseline tinted by active accent color
      const baseSnap = snap(baselineY);
      pctx.strokeStyle = `rgba(${ac.r},${ac.g},${ac.b},${isLight ? 0.42 : 0.36})`;
      pctx.lineWidth = px1;
      pctx.beginPath();
      pctx.moveTo(padL, baseSnap);
      pctx.lineTo(padL + plotW, baseSnap);
      pctx.stroke();

      // ISO frequency micro-labels tucked cleanly beneath baseline
      pctx.font = `500 9px ${MONO}`;
      pctx.textAlign = 'center';
      pctx.textBaseline = 'top';
      pctx.fillStyle = isLight ? 'rgba(30,41,59,0.56)' : 'rgba(148,163,184,0.54)';
      for (let i = 0; i < RTA64_ISO_FREQS.length; i++) {
        const [f, lbl] = RTA64_ISO_FREQS[i];
        const u = (Math.log10(f) - RTA64_LOG_MIN) / RTA64_LOG_SPAN;
        const x = padL + u * plotW;
        pctx.fillText(lbl, Math.max(padL + 10, Math.min(padL + plotW - 10, x)), baselineY + 4);
      }

      // Subtle borderless top-left mode watermark (no chassis, no pill box)
      pctx.textAlign = 'left';
      pctx.textBaseline = 'alphabetic';
      pctx.font = `600 9px ${MONO}`;
      pctx.fillStyle = isLight ? 'rgba(15,23,42,0.40)' : `rgba(${ac.r},${ac.g},${ac.b},0.48)`;
      pctx.fillText('RTA-64  ·  ISO 1/6 OCT  ·  20 Hz – 20 kHz  ·  dBFS', padL, Math.max(12, padT - 6));

      return { padL, padT, plotW, plotH, baselineY, reflH, colStep, colW };
    };

    const entry = deckPlateCache.getOrRender({ presetId, w: safeW, h: safeH, dpr, variantKey }, drawStatic);
    let L;
    if (entry) {
      deckPlateCache.blit(ctx, entry, { clear: false });
      L = entry.meta;
    } else {
      L = drawStatic(ctx);
    }

    const useSprites = this._ensureRta64Sprites(L.colW, L.plotH, L.reflH, dpr);
    const barSprite = this._rta64BarSprite;
    const reflSprite = this._rta64ReflSprite;
    const levels = this._rta64Levels;
    const peaks = this._rta64Peaks;
    const trans = this._rta64Trans;
    const spW = barSprite ? barSprite.width : 0;
    const spH = barSprite ? barSprite.height : 0;
    const rspH = reflSprite ? reflSprite.height : 0;
    const reflScale = Math.min(0.62, L.reflH / Math.max(1, L.plotH));

    // Fast 64-column blit loop (pre-baked multi-segment LED sprite + mirrored wet-obsidian reflection)
    if (useSprites && spW > 0 && spH > 0) {
      for (let i = 0; i < RTA64_BANDS; i++) {
        const lv = levels[i];
        if (lv <= 0.002) continue;
        const barH = lv * L.plotH;
        const x = L.padL + i * L.colStep;
        const y = L.baselineY - barH;
        const shSrc = Math.max(1, Math.round(lv * spH));
        const sySrc = spH - shSrc;
        ctx.drawImage(barSprite, 0, sySrc, spW, shSrc, x, y, L.colW, barH);

        const rBarH = Math.min(L.reflH, barH * reflScale);
        if (rBarH > 0.8 && rspH > 0) {
          const rshSrc = Math.max(1, Math.round((rBarH / L.reflH) * rspH));
          ctx.drawImage(reflSprite, 0, 0, spW, rshSrc, x, L.baselineY + 1, L.colW, rBarH);
        }
      }
    } else {
      ctx.fillStyle = ac.hex;
      ctx.beginPath();
      for (let i = 0; i < RTA64_BANDS; i++) {
        const lv = levels[i];
        if (lv <= 0.002) continue;
        const barH = lv * L.plotH;
        ctx.rect(L.padL + i * L.colStep, L.baselineY - barH, L.colW, barH);
      }
      ctx.fill();

      ctx.fillStyle = `rgba(${ac.r},${ac.g},${ac.b},${isLight ? 0.16 : 0.22})`;
      ctx.beginPath();
      for (let i = 0; i < RTA64_BANDS; i++) {
        const lv = levels[i];
        if (lv <= 0.002) continue;
        const rBarH = Math.min(L.reflH, lv * L.plotH * reflScale);
        ctx.rect(L.padL + i * L.colStep, L.baselineY + 1, L.colW, rBarH);
      }
      ctx.fill();
    }

    // Batched gravity-ballistic floating peak-hold caps (normal + >-6dBFS clip highlight)
    ctx.fillStyle = isLight ? '#0f172a' : '#f1f5f9';
    ctx.beginPath();
    for (let i = 0; i < RTA64_BANDS; i++) {
      const pk = peaks[i];
      if (pk <= 0.006 || pk >= 0.909) continue;
      const py = L.baselineY - pk * L.plotH - 2;
      ctx.rect(L.padL + i * L.colStep, py, L.colW, 2);
    }
    ctx.fill();

    ctx.fillStyle = isLight ? '#dc2626' : '#fb7185';
    ctx.beginPath();
    for (let i = 0; i < RTA64_BANDS; i++) {
      const pk = peaks[i];
      if (pk < 0.909) continue;
      const py = L.baselineY - pk * L.plotH - 2.5;
      ctx.rect(L.padL + i * L.colStep, py, L.colW, 2.5);
    }
    ctx.fill();

    // Crisp sub-frame transients64 crest ticks floating above transient spikes
    ctx.fillStyle = `rgba(${ac.r},${ac.g},${ac.b},0.92)`;
    ctx.beginPath();
    for (let i = 0; i < RTA64_BANDS; i++) {
      const tr = trans[i];
      if (tr <= 0.04) continue;
      const base = Math.max(levels[i], peaks[i]);
      const ty = Math.max(L.padT, L.baselineY - base * L.plotH - 4 - tr * 10);
      ctx.rect(L.padL + i * L.colStep, ty, L.colW, 1.5);
    }
    ctx.fill();
  }

  render(ctx, w, h, mode, data, trackTitle = '', dt = 0.0167) {
    if (mode === 'spec-mastering-rta64') {
      this._renderMasteringRta64(ctx, w, h, data, dt);
      return;
    }
    this._updateAudio(data, dt);
    const spec = LAB_SPECS[mode] || LAB_SPECS['spec-ftir'];
    if (LAB_CACHED_MODES.has(mode)) {
      this._renderCachedLabDeck(ctx, w, h, mode, spec);
      return;
    }
    const { sx, sy, sw, sh } = this._drawInstrumentFrame(ctx, w, h, spec);

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(sx, sy, sw, sh, 6);
    ctx.clip();

    // Base dark OLED display well
    ctx.fillStyle = '#060a11';
    ctx.fillRect(sx, sy, sw, sh);

    const gx = sx + 48;
    const gy = sy + 28;
    const gw = sw - 68;
    const gh = sh - 60;

    if (mode === 'spec-ftir') {
      // 1. FT-IR Inverted %Transmittance Infrared Absorption Spectrometer (4000 -> 400 cm-1)
      this._drawGraticule(ctx, gx, gy, gw, gh, 9, 5, 'rgba(56, 189, 248, 0.14)');
      ctx.fillStyle = '#94a3b8';
      ctx.font = `500 10px ${MONO}`;
      ctx.textAlign = 'center';
      const wn = ['4000', '3500', '3000', '2500', '2000', '1600', '1200', '800', '400'];
      for (let i = 0; i < wn.length; i++) ctx.fillText(wn[i], gx + (i / (wn.length - 1)) * gw, gy + gh + 16);
      ctx.textAlign = 'right';
      for (let j = 0; j <= 5; j++) ctx.fillText(`${100 - j * 20}%`, gx - 8, gy + (j / 5) * gh + 4);

      // Inverted absorption transmittance curve hanging downward from 100% baseline
      const pts = 180;
      ctx.beginPath();
      ctx.moveTo(gx, gy + 8);
      for (let i = 0; i <= pts; i++) {
        const u = i / pts;
        const bIdx = Math.min(63, Math.floor(u * 60));
        const sharp = Math.pow(this.bands[bIdx], 1.35);
        // Classic molecular IR absorption wells (O-H stretch, C-H, C=O sharp dip, fingerprint region)
        const oh = Math.exp(-Math.pow((u - 0.16) * 14, 2)) * (0.28 + this.bass * 0.42);
        const co = Math.exp(-Math.pow((u - 0.54) * 32, 2)) * (0.35 + this.mid * 0.55);
        const fp = u > 0.62 ? sharp * 0.72 : sharp * 0.34;
        const depth = Math.min(0.92, oh + co + fp);
        ctx.lineTo(gx + u * gw, gy + 10 + depth * (gh - 18));
      }
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.0;
      ctx.stroke();
      ctx.lineTo(gx + gw, gy + 8);
      ctx.closePath();
      const fillG = ctx.createLinearGradient(0, gy, 0, gy + gh);
      fillG.addColorStop(0, 'rgba(56, 189, 248, 0.04)');
      fillG.addColorStop(1, 'rgba(56, 189, 248, 0.32)');
      ctx.fillStyle = fillG;
      ctx.fill();

      // Molecular bond assignment callout flags
      const labels = [[0.16, 'O-H 3340'], [0.32, 'C-H 2920'], [0.54, 'C=O 1715'], [0.74, 'C-O 1180']];
      ctx.font = `600 10px ${MONO}`;
      ctx.textAlign = 'center';
      for (const [lu, txt] of labels) {
        const lx = gx + lu * gw;
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(lx, gy + 10); ctx.lineTo(lx, gy + gh - 14); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#fbbf24';
        ctx.fillText(txt, lx, gy + gh - 4);
      }
    } else if (mode === 'spec-uvvis') {
      // 2. UV-Vis-NIR Spectrophotometer with continuous visible rainbow optical band underneath absorbance peaks
      this._drawGraticule(ctx, gx, gy, gw, gh, 9, 6, 'rgba(148, 163, 184, 0.14)');
      // Continuous optical visible spectrum ribbon (380nm - 750nm) mapped onto x axis (200nm - 1100nm)
      const visStart = gx + ((380 - 200) / 900) * gw;
      const visW = ((750 - 380) / 900) * gw;
      const rain = ctx.createLinearGradient(visStart, 0, visStart + visW, 0);
      rain.addColorStop(0, 'rgba(124, 58, 237, 0.32)');
      rain.addColorStop(0.22, 'rgba(37, 99, 235, 0.34)');
      rain.addColorStop(0.42, 'rgba(16, 185, 129, 0.34)');
      rain.addColorStop(0.62, 'rgba(234, 179, 8, 0.34)');
      rain.addColorStop(0.80, 'rgba(249, 115, 22, 0.34)');
      rain.addColorStop(1, 'rgba(220, 38, 38, 0.30)');
      ctx.fillStyle = rain;
      ctx.fillRect(visStart, gy, visW, gh);

      // Smooth dual-beam Beer-Lambert absorbance curve
      ctx.beginPath();
      for (let i = 0; i <= 140; i++) {
        const u = i / 140;
        const b = this.bands[Math.min(63, Math.floor(u * 58))];
        const peak1 = Math.exp(-Math.pow((u - 0.28) * 10, 2)) * (0.45 + this.bass * 0.45);
        const peak2 = Math.exp(-Math.pow((u - 0.56) * 8, 2)) * (0.38 + this.mid * 0.48);
        const val = Math.min(0.95, peak1 + peak2 + b * 0.36);
        const px = gx + u * gw, py = gy + gh - val * (gh - 16);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      ctx.fillStyle = '#94a3b8';
      ctx.font = `500 10px ${MONO}`;
      ctx.textAlign = 'center';
      for (let nm = 200; nm <= 1100; nm += 100) {
        ctx.fillText(`${nm}nm`, gx + ((nm - 200) / 900) * gw, gy + gh + 16);
      }
      ctx.textAlign = 'right';
      for (let au = 0; au <= 3; au++) ctx.fillText(`${au}.0 AU`, gx - 8, gy + gh - (au / 3) * gh + 4);
    } else if (mode === 'spec-raman') {
      // 3. Confocal 532nm Raman Micro-Spectrometer — Sharp Lorentzian Raman Stokes peaks & laser status
      this._drawGraticule(ctx, gx, gy, gw, gh, 10, 6, 'rgba(52, 211, 153, 0.12)');
      // Glowing emerald 532nm Rayleigh laser line on left
      const rGlow = ctx.createLinearGradient(gx, 0, gx + 48, 0);
      rGlow.addColorStop(0, 'rgba(52, 211, 153, 0.48)');
      rGlow.addColorStop(1, 'rgba(52, 211, 153, 0)');
      ctx.fillStyle = rGlow;
      ctx.fillRect(gx, gy, 48, gh);

      // Sharp crystalline Lorentzian Raman shift peaks
      const peaks = [0.09, 0.17, 0.26, 0.34, 0.45, 0.52, 0.63, 0.72, 0.84, 0.91];
      ctx.beginPath();
      for (let i = 0; i <= 240; i++) {
        const u = i / 240;
        let yVal = 0.03 + this.bands[Math.floor(u * 55)] * 0.14;
        for (let p = 0; p < peaks.length; p++) {
          const d = (u - peaks[p]) * 85;
          const amp = 0.25 + this.bands[(p * 5 + 3) % 64] * 0.72;
          yVal += amp / (1 + d * d);
        }
        const px = gx + u * gw, py = gy + gh - Math.min(0.95, yVal) * (gh - 18);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2.0;
      ctx.stroke();

      ctx.fillStyle = '#6ee7b7';
      ctx.font = `600 10px ${MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText(`LASER 532 nm · ${(12 + this.bass * 38).toFixed(1)} mW · GRATING 1800 l/mm`, gx + 10, gy + 18);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#94a3b8';
      for (let k = 0; k <= 8; k++) ctx.fillText(`${k * 400}`, gx + (k / 8) * gw, gy + gh + 16);
    } else if (mode === 'spec-mass-tof') {
      // 4. Orbitrap HR-MS Mass Spectrometer — Ultra-sharp m/z centroid sticks + isotopic zoom inset
      this._drawGraticule(ctx, gx, gy, gw, gh, 10, 5, 'rgba(251, 191, 36, 0.10)');
      for (let i = 0; i < 64; i++) {
        const u = (i + 0.5) / 64;
        const v = Math.pow(this.bands[i], 1.15);
        const bx = gx + u * gw;
        const bh = v * (gh - 22);
        const col = v > 0.62 ? '#fbbf24' : v > 0.32 ? '#38bdf8' : '#64748b';
        ctx.strokeStyle = col;
        ctx.lineWidth = v > 0.55 ? 2.4 : 1.4;
        ctx.beginPath(); ctx.moveTo(bx, gy + gh); ctx.lineTo(bx, gy + gh - bh); ctx.stroke();
        if (v > 0.56 && i % 4 === 0) {
          ctx.fillStyle = '#fef3c7';
          ctx.font = `600 9.5px ${MONO}`;
          ctx.textAlign = 'center';
          ctx.fillText(`${(118.08 + i * 14.32).toFixed(2)}`, bx, gy + gh - bh - 6);
        }
      }
      // Top-right isotopic fine-structure zoom box
      const zx = gx + gw - 178, zy = gy + 12, zw = 166, zh = 78;
      ctx.fillStyle = 'rgba(10, 15, 24, 0.90)';
      ctx.fillRect(zx, zy, zw, zh);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
      ctx.strokeRect(zx, zy, zw, zh);
      ctx.fillStyle = '#fbbf24';
      ctx.font = `600 9px ${MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText('ISOTOPE ZOOM · Δm 1.003 Da', zx + 8, zy + 14);
      const isoAmps = [1.0, 0.54, 0.18, 0.05];
      for (let k = 0; k < 4; k++) {
        const ix = zx + 26 + k * 34;
        const ih = isoAmps[k] * (38 + this.bass * 18);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(ix, zy + zh - 8); ctx.lineTo(ix, zy + zh - 8 - ih); ctx.stroke();
      }
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'center';
      for (let m = 0; m <= 10; m++) ctx.fillText(`${100 + m * 100}`, gx + (m / 10) * gw, gy + gh + 16);
    } else if (mode === 'spec-nmr') {
      // 5. Bruker 800 MHz 1H NMR — Sharp multiplet splitting + integral step curve + FID decay inset
      this._drawGraticule(ctx, gx, gy, gw, gh, 12, 5, 'rgba(96, 165, 250, 0.12)');
      const shifts = [[0.14, 1], [0.28, 3], [0.46, 2], [0.64, 4], [0.78, 3], [0.90, 1]];
      ctx.beginPath();
      let integral = 0;
      const intPts = [];
      for (let i = 0; i <= 260; i++) {
        const u = i / 260;
        let val = 0;
        for (let s = 0; s < shifts.length; s++) {
          const [pos, mult] = shifts[s];
          const b = 0.25 + this.bands[(s * 9 + 4) % 64] * 0.72;
          for (let m = 0; m < mult; m++) {
            const off = (m - (mult - 1) * 0.5) * 0.008;
            const d = (u - (pos + off)) * 220;
            const wgt = 1 - Math.abs(m - (mult - 1) * 0.5) * 0.28;
            val += (b * wgt) / (1 + d * d);
          }
        }
        integral += val * 0.015;
        intPts.push(integral);
        const px = gx + u * gw, py = gy + gh - 10 - Math.min(0.92, val) * (gh - 24);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#93c5fd';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Golden integral step curve overlaid
      const maxI = Math.max(0.01, integral);
      ctx.beginPath();
      for (let i = 0; i < intPts.length; i++) {
        const px = gx + (i / 260) * gw;
        const py = gy + gh - 16 - (intPts[i] / maxI) * (gh * 0.52);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.78)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Top-left Free Induction Decay (FID) time-domain inset
      const fx = gx + 12, fy = gy + 10, fw2 = 168, fh2 = 62;
      ctx.fillStyle = 'rgba(8, 13, 24, 0.88)';
      ctx.fillRect(fx, fy, fw2, fh2);
      ctx.strokeStyle = 'rgba(96, 165, 250, 0.45)';
      ctx.strokeRect(fx, fy, fw2, fh2);
      ctx.beginPath();
      for (let k = 0; k < 96; k++) {
        const u = k / 95;
        const env = Math.exp(-u * 3.4);
        const yv = Math.sin(u * 48 + this.time * 5) * env * (0.45 + this.bass * 0.5) * (fh2 * 0.42);
        const px = fx + 4 + u * (fw2 - 8), py = fy + fh2 * 0.5 + yv;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      ctx.fillStyle = '#94a3b8';
      ctx.font = `500 10px ${MONO}`;
      ctx.textAlign = 'center';
      for (let ppm = 12; ppm >= 0; ppm -= 2) ctx.fillText(`${ppm} ppm`, gx + ((12 - ppm) / 12) * gw, gy + gh + 16);
    } else if (mode === 'spec-icp-oes') {
      // 6. ICP-OES Plasma Torch & Atomic Emission Spectral Lines
      const torchW = gw * 0.26;
      const specX = gx + torchW + 18;
      const specW = gw - torchW - 18;
      // Left chamber: Glowing 10,000K Inductively Coupled Argon Plasma Torch
      ctx.fillStyle = '#04060d';
      ctx.fillRect(gx, gy, torchW, gh);
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.35)';
      ctx.strokeRect(gx, gy, torchW, gh);
      const tcx = gx + torchW * 0.5, tcy = gy + gh * 0.56;
      const pGlow = ctx.createRadialGradient(tcx, tcy, 4, tcx, tcy - 20, torchW * 0.58);
      pGlow.addColorStop(0, '#ffffff');
      pGlow.addColorStop(0.28, `rgba(192, 132, 252, ${(0.82 + this.bass * 0.18).toFixed(3)})`);
      pGlow.addColorStop(0.65, 'rgba(56, 189, 248, 0.38)');
      pGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = pGlow;
      ctx.fillRect(gx + 2, gy + 2, torchW - 4, gh - 4);
      // Copper RF induction load coils around quartz torch tube
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 3.2;
      for (let c = 0; c < 4; c++) {
        ctx.beginPath();
        ctx.ellipse(tcx, tcy + 14 + c * 14, torchW * 0.24, 5, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#e9d5ff';
      ctx.font = `600 10px ${MONO}`;
      ctx.textAlign = 'center';
      ctx.fillText('Ar ICP TORCH 10k K', tcx, gy + 18);

      // Right: Luminous atomic emission spectral lines plate (Na, Ca, Fe, Cu, H-alpha, Ba)
      this._drawGraticule(ctx, specX, gy, specW, gh, 8, 5, 'rgba(192, 132, 252, 0.12)');
      const elements = [
        [0.08, '#818cf8', 'Fe 259'], [0.19, '#38bdf8', 'Cu 324'], [0.30, '#60a5fa', 'Ca 393'],
        [0.44, '#22d3ee', 'Hβ 486'], [0.56, '#4ade80', 'Mg 518'], [0.68, '#facc15', 'Na 589'],
        [0.80, '#fb923c', 'Li 610'], [0.91, '#f43f5e', 'Hα 656'],
      ];
      for (let i = 0; i < 64; i++) {
        const u = i / 63;
        const v = this.bands[i];
        const hue = 270 - u * 270;
        ctx.fillStyle = `hsla(${hue}, 92%, 62%, ${(0.18 + v * 0.78).toFixed(3)})`;
        ctx.fillRect(specX + u * specW, gy + gh - v * (gh * 0.84), Math.max(2, specW / 64 - 1), v * (gh * 0.84));
      }
      for (const [eu, ecol, elab] of elements) {
        const ex = specX + eu * specW;
        ctx.strokeStyle = ecol;
        ctx.lineWidth = 2.0;
        ctx.beginPath(); ctx.moveTo(ex, gy + 16); ctx.lineTo(ex, gy + gh); ctx.stroke();
        ctx.fillStyle = ecol;
        ctx.font = `600 9.5px ${MONO}`;
        ctx.textAlign = 'center';
        ctx.fillText(elab, ex, gy + 12);
      }
    } else if (mode === 'spec-xrd') {
      // 7. X-Ray Diffractometer (XRD) — Sharp Bragg 2-theta crystalline peaks + 2D Debye-Scherrer ring detector
      const ringS = Math.min(gh * 0.9, gw * 0.34);
      const plotW = gw - ringS - 20;
      this._drawGraticule(ctx, gx, gy, plotW, gh, 8, 5, 'rgba(245, 158, 11, 0.14)');
      const bragg = [[0.18, '(111)'], [0.32, '(200)'], [0.52, '(220)'], [0.68, '(311)'], [0.76, '(222)'], [0.90, '(400)']];
      ctx.beginPath();
      for (let i = 0; i <= 220; i++) {
        const u = i / 220;
        let v = 0.04 + this.bands[Math.floor(u * 55)] * 0.12;
        for (let b = 0; b < bragg.length; b++) {
          const d = (u - bragg[b][0]) * 110;
          v += (0.28 + this.bands[(b * 9 + 2) % 64] * 0.68) / (1 + d * d);
        }
        const px = gx + u * plotW, py = gy + gh - Math.min(0.95, v) * (gh - 18);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.0;
      ctx.stroke();
      ctx.fillStyle = '#fde68a';
      ctx.font = `600 9.5px ${MONO}`;
      ctx.textAlign = 'center';
      for (const [bu, hkl] of bragg) ctx.fillText(hkl, gx + bu * plotW, gy + 16);

      // Right 2D Debye-Scherrer X-Ray Area Detector Ring Pattern
      const rcx = gx + plotW + 20 + ringS * 0.5;
      const rcy = gy + gh * 0.5;
      ctx.fillStyle = '#04060a';
      ctx.beginPath(); ctx.arc(rcx, rcy, ringS * 0.48, 0, Math.PI * 2); ctx.fill();
      for (let b = 0; b < bragg.length; b++) {
        const rad = ringS * (0.11 + b * 0.064);
        const amp = this.bands[(b * 9 + 2) % 64];
        ctx.strokeStyle = `rgba(251, 191, 36, ${(0.28 + amp * 0.72).toFixed(3)})`;
        ctx.lineWidth = 1.6 + amp * 2.4;
        ctx.beginPath(); ctx.arc(rcx, rcy, rad, 0, Math.PI * 2); ctx.stroke();
      }
      // Beamstop shadow at center
      ctx.fillStyle = '#1e293b';
      ctx.beginPath(); ctx.arc(rcx, rcy, 8, 0, Math.PI * 2); ctx.fill();
    } else if (mode === 'spec-fluorescence') {
      // 8. 3D EEM Fluorescence Excitation-Emission Matrix Contour Heatmap
      const cols = 32, rows = 24;
      const cw = gw / cols, ch = gh / rows;
      for (let r = 0; r < rows; r++) {
        const em = 1 - r / (rows - 1);
        for (let c = 0; c < cols; c++) {
          const ex = c / (cols - 1);
          const p1 = Math.exp(-((ex - 0.34) ** 2 + (em - 0.62) ** 2) * 18) * (0.65 + this.bass * 0.65);
          const p2 = Math.exp(-((ex - 0.62) ** 2 + (em - 0.38) ** 2) * 22) * (0.55 + this.mid * 0.75);
          const rayleigh = Math.exp(-Math.pow((em - ex) * 14, 2)) * 0.35;
          const v = Math.min(1, p1 + p2 + rayleigh + this.bands[(c + r) % 64] * 0.16);
          const hue = 265 - v * 220;
          ctx.fillStyle = `hsl(${hue}, 88%, ${Math.round(8 + v * 54)}%)`;
          ctx.fillRect(gx + c * cw, gy + r * ch, cw + 0.8, ch + 0.8);
        }
      }
      this._drawGraticule(ctx, gx, gy, gw, gh, 8, 6, 'rgba(255, 255, 255, 0.16)');
      ctx.fillStyle = '#e2e8f0';
      ctx.font = `600 10px ${MONO}`;
      ctx.textAlign = 'center';
      ctx.fillText('EXCITATION WAVELENGTH (240 – 600 nm)', gx + gw * 0.5, gy + gh + 18);
    } else if (mode === 'spec-gamma-mca') {
      // 9. Nuclear Gamma-Ray Multi-Channel Analyzer (Log keV photopeaks: Cs-137 662keV, Co-60 1173/1332keV)
      this._drawGraticule(ctx, gx, gy, gw, gh, 10, 5, 'rgba(251, 146, 60, 0.12)');
      for (let i = 0; i < 64; i++) {
        const u = i / 63;
        const compton = Math.max(0, 0.42 - u * 0.48);
        const cs137 = Math.exp(-Math.pow((u - 0.36) * 22, 2)) * (0.52 + this.bass * 0.45);
        const co1 = Math.exp(-Math.pow((u - 0.64) * 26, 2)) * (0.44 + this.mid * 0.48);
        const co2 = Math.exp(-Math.pow((u - 0.74) * 26, 2)) * (0.40 + this.high * 0.48);
        const hVal = Math.min(0.95, compton * 0.55 + cs137 + co1 + co2 + this.bands[i] * 0.24);
        const bx = gx + u * gw, bw2 = Math.max(2, gw / 64 - 1.5), bh = hVal * (gh - 18);
        ctx.fillStyle = u > 0.32 && u < 0.40 ? '#fb923c' : (u > 0.60 && u < 0.78 ? '#facc15' : 'rgba(251, 146, 60, 0.55)');
        ctx.fillRect(bx, gy + gh - bh, bw2, bh);
      }
      ctx.fillStyle = '#fed7aa';
      ctx.font = `600 10px ${MONO}`;
      ctx.textAlign = 'center';
      ctx.fillText('Cs-137 · 662 keV', gx + gw * 0.36, gy + 18);
      ctx.fillText('Co-60 · 1173 / 1332 keV', gx + gw * 0.69, gy + 18);
      ctx.textAlign = 'left';
      ctx.fillText(`LIVE: ${Math.round(1420 + this.energy * 4800)} CPS · DT 1.4%`, gx + 8, gy + gh + 18);
    } else if (mode === 'spec-echelle-astro') {
      // 10. HARPS Astronomical Echelle Spectrograph — 14 stacked rainbow diffraction orders with Fraunhofer absorption lines
      const orders = 14;
      const rowH = (gh - 12) / orders;
      for (let o = 0; o < orders; o++) {
        const ry = gy + 6 + o * rowH;
        const hue = 255 - (o / (orders - 1)) * 255;
        const barH = Math.max(5, rowH * 0.62);
        const gGrad = ctx.createLinearGradient(gx, ry, gx + gw, ry);
        gGrad.addColorStop(0, `hsla(${hue + 14}, 92%, 52%, 0.85)`);
        gGrad.addColorStop(0.5, `hsla(${hue}, 96%, 62%, 0.95)`);
        gGrad.addColorStop(1, `hsla(${Math.max(0, hue - 14)}, 92%, 52%, 0.85)`);
        ctx.fillStyle = gGrad;
        ctx.fillRect(gx, ry, gw, barH);
        // Dark Fraunhofer absorption notches & audio-reactive stellar emission pulses
        for (let k = 0; k < 24; k++) {
          const notchU = ((o * 0.17 + k * 0.041 + Math.sin(o + k) * 0.01) % 0.96) + 0.02;
          const b = this.bands[(o * 4 + k) % 64];
          ctx.fillStyle = `rgba(3, 5, 10, ${(0.88 - b * 0.55).toFixed(3)})`;
          ctx.fillRect(gx + notchU * gw, ry, 2 + (k % 3), barH);
        }
        ctx.fillStyle = '#94a3b8';
        ctx.font = `500 9px ${MONO}`;
        ctx.textAlign = 'right';
        ctx.fillText(`m=${42 + o}`, gx - 6, ry + barH * 0.82);
      }
    } else if (mode === 'spec-rf-constellation') {
      // 13. R&S FSW Vector Signal Analyzer — 64-QAM I/Q Constellation Scatter + EVM Bar Chart
      const boxS = Math.min(gh * 0.92, gw * 0.44);
      this._drawGraticule(ctx, gx, gy, boxS, boxS, 8, 8, 'rgba(56, 189, 248, 0.18)');
      // 8x8 64-QAM constellation target symbols with audio-modulated phase jitter cloud
      const evm = 0.04 + this.high * 0.22;
      for (let iy = 0; iy < 8; iy++) {
        for (let ix = 0; ix < 8; ix++) {
          const tx = gx + ((ix + 0.5) / 8) * boxS;
          const ty = gy + ((iy + 0.5) / 8) * boxS;
          const b = this.bands[(iy * 8 + ix) % 64];
          const jx = Math.sin(this.time * 12 + ix * 3.1 + iy) * evm * (boxS * 0.14);
          const jy = Math.cos(this.time * 11 + iy * 2.7 + ix) * evm * (boxS * 0.14);
          ctx.fillStyle = b > 0.48 ? '#facc15' : '#38bdf8';
          ctx.beginPath(); ctx.arc(tx + jx, ty + jy, 2.5 + b * 2.2, 0, Math.PI * 2); ctx.fill();
        }
      }
      // Right: RF Channel Power Spectrum & EVM Telemetry
      const rx = gx + boxS + 24, rw = gw - boxS - 24;
      this._drawGraticule(ctx, rx, gy, rw, gh, 8, 5, 'rgba(148, 163, 184, 0.14)');
      ctx.beginPath();
      for (let i = 0; i < 64; i++) {
        const px = rx + (i / 63) * rw;
        const py = gy + gh - (0.08 + this.bands[i] * 0.84) * gh;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.0;
      ctx.stroke();
      ctx.fillStyle = '#e2e8f0';
      ctx.font = `600 11px ${MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText(`64-QAM · EVM ${(1.2 + this.high * 6.8).toFixed(2)}% RMS · MER ${(36 - this.high * 12).toFixed(1)} dB`, rx + 10, gy + 18);
    } else if (mode === 'spec-phase-noise') {
      // 16. R&S FSWP Phase Noise Analyzer (Log-decade offset 10Hz -> 100MHz vs -60..-180 dBc/Hz)
      this._drawGraticule(ctx, gx, gy, gw, gh, 7, 6, 'rgba(250, 204, 21, 0.12)');
      ctx.beginPath();
      for (let i = 0; i <= 180; i++) {
        const u = i / 180;
        const floor = 0.78 * Math.exp(-u * 2.8) + 0.10;
        const spur = this.bands[Math.min(63, Math.floor(u * 63))] * 0.38;
        const px = gx + u * gw;
        const py = gy + gh - Math.min(0.96, floor + spur) * (gh - 12);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.0;
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = `500 10px ${MONO}`;
      ctx.textAlign = 'center';
      const decs = ['10 Hz', '100 Hz', '1 kHz', '10 kHz', '100 kHz', '1 MHz', '10 MHz', '100 MHz'];
      for (let d = 0; d < decs.length; d++) ctx.fillText(decs[d], gx + (d / 7) * gw, gy + gh + 16);
      ctx.textAlign = 'right';
      for (let db = 0; db <= 6; db++) ctx.fillText(`${-60 - db * 20}`, gx - 8, gy + (db / 6) * gh + 4);
    } else if (mode === 'spec-emi-receiver') {
      // 17. CISPR EMI/EMC Compliance Receiver — Red Limit Line + Quasi-Peak & Average Traces + Fail Markers
      this._drawGraticule(ctx, gx, gy, gw, gh, 10, 6, 'rgba(244, 63, 94, 0.12)');
      // Stepped CISPR 32 Class B red limit line
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(gx, gy + gh * 0.32);
      ctx.lineTo(gx + gw * 0.42, gy + gh * 0.32);
      ctx.lineTo(gx + gw * 0.42, gy + gh * 0.24);
      ctx.lineTo(gx + gw, gy + gh * 0.24);
      ctx.stroke();
      // Quasi-Peak trace (cyan) & Average trace (emerald)
      for (const [col, scale, off] of [['#38bdf8', 0.92, 0.08], ['#4ade80', 0.62, 0.04]]) {
        ctx.beginPath();
        for (let i = 0; i < 64; i++) {
          const u = i / 63;
          const v = Math.min(0.95, off + this.bands[i] * scale);
          const px = gx + u * gw, py = gy + gh - v * (gh - 12);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          if (col === '#38bdf8' && v > 0.68) {
            ctx.fillStyle = '#f43f5e';
            ctx.fillRect(px - 3, py - 3, 6, 6);
          }
        }
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
      ctx.fillStyle = '#fda4af';
      ctx.font = `600 10px ${MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText('CISPR 32 CLASS B LIMIT · 30 MHz – 1 GHz · QUASI-PEAK / AVG', gx + 8, gy + 16);
    } else if (mode === 'spec-mso-mixed') {
      // 19. LeCroy 12-Bit Mixed-Signal MSO — 4 Analog Traces + 12 Synchronized Digital Logic Channels
      const anaH = gh * 0.55;
      this._drawGraticule(ctx, gx, gy, gw, anaH, 10, 4, 'rgba(148, 163, 184, 0.14)');
      const chCols = ['#facc15', '#38bdf8', '#f472b6', '#4ade80'];
      for (let c = 0; c < 4; c++) {
        ctx.beginPath();
        for (let i = 0; i < 128; i++) {
          const px = gx + (i / 127) * gw;
          const v = (c % 2 === 0 ? this.wave[i] : this.waveR[i]) * (0.65 + (c === 0 ? 0.35 : 0));
          const py = gy + ((c + 0.5) / 4) * anaH - v * (anaH * 0.18);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = chCols[c];
        ctx.lineWidth = 1.7;
        ctx.stroke();
      }
      // 10 Digital Logic Bus Channels D0..D9 below
      const digY = gy + anaH + 10;
      const digH = gh - anaH - 10;
      const laneH = digH / 10;
      for (let d = 0; d < 10; d++) {
        const ly = digY + d * laneH + laneH * 0.5;
        ctx.fillStyle = '#94a3b8';
        ctx.font = `600 9px ${MONO}`;
        ctx.textAlign = 'right';
        ctx.fillText(`D${d}`, gx - 8, ly + 3);
        ctx.strokeStyle = d % 2 === 0 ? '#38bdf8' : '#2dd4bf';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        const segs = 24;
        for (let s = 0; s <= segs; s++) {
          const sx2 = gx + (s / segs) * gw;
          const bit = ((Math.floor(this.bands[(d * 6 + s) % 64] * 10) + s + d) & 1) === 0 ? -1 : 1;
          const py = ly + bit * (laneH * 0.30);
          if (s === 0) ctx.moveTo(sx2, py);
          else { ctx.lineTo(sx2, py); }
        }
        ctx.stroke();
      }
    } else if (mode === 'spec-bode-fra') {
      // 21. Audio Precision APx555 Dual Bode Magnitude & Phase Analyzer
      const halfH = (gh - 14) * 0.5;
      this._drawGraticule(ctx, gx, gy, gw, halfH, 10, 4, 'rgba(96, 165, 250, 0.14)');
      this._drawGraticule(ctx, gx, gy + halfH + 14, gw, halfH, 10, 4, 'rgba(251, 191, 36, 0.14)');
      // Magnitude curve
      ctx.beginPath();
      for (let i = 0; i < 64; i++) {
        const px = gx + (i / 63) * gw;
        const py = gy + halfH - (0.12 + this.bands[i] * 0.80) * halfH;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#60a5fa'; ctx.lineWidth = 2.4; ctx.stroke();
      // Phase curve
      ctx.beginPath();
      for (let i = 0; i < 64; i++) {
        const px = gx + (i / 63) * gw;
        const ph = Math.sin(i * 0.22 + this.time * 1.8) * 0.35 + (this.wave[i * 2] || 0) * 0.45;
        const py = gy + halfH + 14 + halfH * 0.5 - ph * (halfH * 0.42);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2.0; ctx.stroke();
      ctx.fillStyle = '#93c5fd'; ctx.font = `600 10px ${MONO}`; ctx.textAlign = 'left';
      ctx.fillText(`MAGNITUDE (dBr) · THD+N ${(0.00018 + this.high * 0.0012).toFixed(5)}%`, gx + 8, gy + 14);
      ctx.fillStyle = '#fde68a';
      ctx.fillText('PHASE RESPONSE (-180° to +180°)', gx + 8, gy + halfH + 28);
    } else if (mode === 'spec-logic-state') {
      // 22. HP 16500C Modular Logic & Bus State Analyzer
      const splitX = gx + gw * 0.62;
      const lanes = 8;
      const lh = gh / lanes;
      for (let l = 0; l < lanes; l++) {
        const ly = gy + l * lh + lh * 0.5;
        ctx.fillStyle = '#facc15';
        ctx.font = `600 10px ${MONO}`;
        ctx.textAlign = 'right';
        ctx.fillText(`BUS[${l}]`, gx - 8, ly + 4);
        ctx.strokeStyle = l % 2 === 0 ? '#22d3ee' : '#facc15';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        const wBus = splitX - gx - 12;
        for (let s = 0; s <= 16; s++) {
          const x2 = gx + (s / 16) * wBus;
          const hi = ((Math.floor(this.bands[(l * 7 + s) % 64] * 12) + s) & 1) ? -1 : 1;
          const py = ly + hi * (lh * 0.28);
          if (s === 0) ctx.moveTo(x2, py); else { ctx.lineTo(x2, py); }
        }
        ctx.stroke();
      }
      // Right: Live Hex Bus State Table
      ctx.fillStyle = 'rgba(10, 16, 28, 0.92)';
      ctx.fillRect(splitX, gy, gw - (splitX - gx), gh);
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.35)';
      ctx.strokeRect(splitX, gy, gw - (splitX - gx), gh);
      ctx.font = `500 10px ${MONO}`;
      ctx.textAlign = 'left';
      for (let r = 0; r < 14; r++) {
        const valHex = Math.floor(this.bands[(r * 4) % 64] * 65535).toString(16).toUpperCase().padStart(4, '0');
        const addr = (0x8000 + ((Math.floor(this.time * 14) + r) % 256) * 4).toString(16).toUpperCase();
        ctx.fillStyle = r === 0 ? '#facc15' : '#94a3b8';
        ctx.fillText(`${addr}  0x${valHex}  ACK`, splitX + 10, gy + 18 + r * ((gh - 24) / 14));
      }
    } else if (mode === 'spec-lockin-amp') {
      // 23. Stanford Research SR865A DSP Lock-In Amplifier — R/θ Polar Phasor Dial + Dual Strip Chart
      const dialR = Math.min(gh * 0.44, gw * 0.23);
      const dcx = gx + dialR + 12, dcy = gy + gh * 0.5;
      ctx.strokeStyle = 'rgba(45, 212, 191, 0.35)';
      ctx.lineWidth = 1.4;
      for (const f of [0.33, 0.66, 1.0]) { ctx.beginPath(); ctx.arc(dcx, dcy, dialR * f, 0, Math.PI * 2); ctx.stroke(); }
      const phAng = this.time * 1.2 + this.mid * 3.1;
      const rMag = dialR * (0.25 + this.energy * 0.72);
      ctx.strokeStyle = '#2dd4bf';
      ctx.lineWidth = 3.0;
      ctx.beginPath(); ctx.moveTo(dcx, dcy); ctx.lineTo(dcx + Math.cos(phAng) * rMag, dcy + Math.sin(phAng) * rMag); ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath(); ctx.arc(dcx + Math.cos(phAng) * rMag, dcy + Math.sin(phAng) * rMag, 4.5, 0, Math.PI * 2); ctx.fill();

      const rx = dcx + dialR + 28, rw = gw - (dialR * 2 + 40);
      this._drawGraticule(ctx, rx, gy, rw, gh, 8, 6, 'rgba(45, 212, 191, 0.12)');
      ctx.beginPath();
      for (let i = 0; i < 48; i++) {
        const idx = (this.histRow - 48 + i + 48) % 48;
        const px = rx + (i / 47) * rw;
        const py = gy + gh - (0.12 + this.history[idx * 64 + 6] * 0.80) * gh;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#2dd4bf'; ctx.lineWidth = 2.2; ctx.stroke();
      ctx.fillStyle = '#99f6e4'; ctx.font = `600 11px ${MONO}`; ctx.textAlign = 'left';
      ctx.fillText(`R = ${(14.2 + this.energy * 185).toFixed(2)} nV   θ = ${((phAng * 57.3) % 360).toFixed(1)}°`, rx + 10, gy + 18);
    } else if (mode === 'spec-impedance-lcr') {
      // 24. Keysight E4990A Impedance / Electrochemical Nyquist Cole-Cole Semicircle Plot
      this._drawGraticule(ctx, gx, gy, gw, gh, 10, 6, 'rgba(192, 132, 252, 0.14)');
      const arcCols = ['#c084fc', '#38bdf8', '#f472b6'];
      for (let a = 0; a < 3; a++) {
        const rad = Math.min(gh * 0.72, gw * 0.28) * (0.55 + a * 0.22 + this.bands[a * 12 + 4] * 0.28);
        const cx2 = gx + gw * (0.28 + a * 0.18);
        const cy2 = gy + gh - 16;
        ctx.strokeStyle = arcCols[a];
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(cx2, cy2, rad, Math.PI, 0);
        ctx.stroke();
        // Warburg 45-degree diffusion tail
        ctx.beginPath();
        ctx.moveTo(cx2 + rad, cy2);
        ctx.lineTo(cx2 + rad + 55, cy2 - 55);
        ctx.stroke();
      }
      ctx.fillStyle = '#e9d5ff'; ctx.font = `600 10px ${MONO}`; ctx.textAlign = 'left';
      ctx.fillText("NYQUIST COLE-COLE · -Z'' (Ω) vs Z' (Ω) · 20 Hz – 120 MHz", gx + 10, gy + 18);
    } else if (mode === 'spec-sem-microscope') {
      // 25. JEOL Field-Emission SEM Electron Microscope — Secondary-Electron Microstructure Raster + EDX Inset
      const cellsX = 48, cellsY = 28;
      const cw = gw / cellsX, ch = gh / cellsY;
      for (let r = 0; r < cellsY; r++) {
        for (let c = 0; c < cellsX; c++) {
          const u = c / cellsX, v = r / cellsY;
          const b = this.bands[(c + r) % 64];
          const crystal = Math.sin(u * 14 + Math.cos(v * 11 + this.time * 0.5)) * Math.cos(v * 13 - u * 7);
          const lum = Math.max(12, Math.min(245, Math.round((0.42 + crystal * 0.32 + b * 0.36) * 235)));
          ctx.fillStyle = `rgb(${lum},${lum},${lum + 6})`;
          ctx.fillRect(gx + c * cw, gy + r * ch, cw + 0.8, ch + 0.8);
        }
      }
      // Sweeping electron beam raster bar
      const scanY = gy + ((this.time * 0.45) % 1) * gh;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
      ctx.fillRect(gx, scanY, gw, 3);
      // Authentic SEM bottom micron scale bar & voltage metadata banner
      ctx.fillStyle = 'rgba(5, 7, 11, 0.84)';
      ctx.fillRect(gx, gy + gh - 26, gw, 26);
      ctx.fillStyle = '#f8fafc';
      ctx.font = `600 10px ${MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText('SEI  15.0kV  WD 8.4mm  ×4,500', gx + 10, gy + gh - 9);
      ctx.fillRect(gx + gw - 110, gy + gh - 12, 84, 3);
      ctx.textAlign = 'right';
      ctx.fillText('10 μm', gx + gw - 118, gy + gh - 9);
    } else if (mode === 'spec-afm-topo') {
      // 26. Bruker Atomic Force Microscope (AFM) — Isometric 3D Nanoscale Copper-Gold Surface Mesh + Cantilever Target
      const rows = 26, cols = 38;
      const plotW = gw * 0.72;
      for (let r = 0; r < rows; r++) {
        const v = r / (rows - 1);
        ctx.beginPath();
        for (let c = 0; c < cols; c++) {
          const u = c / (cols - 1);
          const atom = Math.sin(u * 18 + this.time * 1.4) * Math.cos(v * 14 - this.time * 0.8) * 0.45;
          const z = (atom + this.bands[(c + r) % 64] * 0.85) * 34;
          const px = gx + 20 + u * (plotW - 40) + (v - 0.5) * 56;
          const py = gy + 36 + v * (gh - 66) - z;
          if (c === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        const hue = 18 + v * 26;
        ctx.strokeStyle = `hsla(${hue}, 94%, ${52 + v * 26}%, 0.88)`;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      // Right: 4-Quadrant Laser Photodiode Cantilever Deflection Target
      const qR = Math.min(gh * 0.34, gw * 0.12);
      const qx = gx + plotW + (gw - plotW) * 0.5, qy = gy + gh * 0.5;
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.55)';
      ctx.beginPath(); ctx.arc(qx, qy, qR, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(qx - qR, qy); ctx.lineTo(qx + qR, qy); ctx.moveTo(qx, qy - qR); ctx.lineTo(qx, qy + qR); ctx.stroke();
      const lx = qx + this.wave[16] * qR * 0.72;
      const ly = qy + this.waveR[16] * qR * 0.72;
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath(); ctx.arc(lx, ly, 5 + this.bass * 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fed7aa'; ctx.font = `600 9.5px ${MONO}`; ctx.textAlign = 'center';
      ctx.fillText('LASER PSD', qx, qy + qR + 18);
    } else if (mode === 'spec-interferometer') {
      // 27. Zygo 632.8nm Fizeau Laser Interferometer — Circular Optical Flat Newton Fringes & Wavefront Map
      const rad = Math.min(gw, gh) * 0.45;
      const cx2 = gx + gw * 0.5, cy2 = gy + gh * 0.5;
      ctx.save();
      ctx.beginPath(); ctx.arc(cx2, cy2, rad, 0, Math.PI * 2); ctx.clip();
      const res = 44;
      const step = (rad * 2) / res;
      for (let iy = 0; iy < res; iy++) {
        for (let ix = 0; ix < res; ix++) {
          const nx = (ix / (res - 1)) * 2 - 1;
          const ny = (iy / (res - 1)) * 2 - 1;
          const r2 = nx * nx + ny * ny;
          const zernike = r2 * (4.5 + this.bass * 4.5) + (nx * nx - ny * ny) * (1.8 + this.mid * 3.0) + Math.sin(this.time * 1.4) * nx * 2.2;
          const fringe = 0.5 + 0.5 * Math.cos(zernike * Math.PI * 2);
          const hue = (zernike * 95 + 340) % 360;
          ctx.fillStyle = `hsl(${hue}, 82%, ${Math.round(14 + fringe * 58)}%)`;
          ctx.fillRect(cx2 - rad + ix * step, cy2 - rad + iy * step, step + 1, step + 1);
        }
      }
      ctx.restore();
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx2, cy2, rad, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#fecdd3'; ctx.font = `600 10px ${MONO}`; ctx.textAlign = 'left';
      ctx.fillText(`λ = 632.8 nm · PV ${(0.04 + this.energy * 0.28).toFixed(3)} λ · RMS 0.012 λ`, gx + 8, gy + 16);
    } else if (mode === 'spec-cryo-qubit') {
      // 29. Quantum Qubit Readout Console — 3D Precessing Bloch Sphere + Rabi Oscillation Trace
      const bR = Math.min(gh * 0.42, gw * 0.22);
      const bcx = gx + bR + 16, bcy = gy + gh * 0.5;
      ctx.strokeStyle = 'rgba(129, 140, 248, 0.45)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(bcx, bcy, bR, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(bcx, bcy, bR, bR * 0.32, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(bcx, bcy, bR * 0.32, bR, 0, 0, Math.PI * 2); ctx.stroke();
      // State vector |ψ> precessing on Bloch sphere
      const theta = 0.6 + this.bass * 1.8;
      const phi = this.time * 1.8;
      const vx = bcx + Math.sin(theta) * Math.cos(phi) * bR;
      const vy = bcy - Math.cos(theta) * bR;
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.8;
      ctx.beginPath(); ctx.moveTo(bcx, bcy); ctx.lineTo(vx, vy); ctx.stroke();
      ctx.fillStyle = '#f8fafc'; ctx.beginPath(); ctx.arc(vx, vy, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#c7d2fe'; ctx.font = `600 10px ${MONO}`; ctx.textAlign = 'center';
      ctx.fillText('|0⟩', bcx, bcy - bR - 8); ctx.fillText('|1⟩', bcx, bcy + bR + 14);

      // Right: Rabi Oscillation & Dispersive Resonator Readout
      const rx = bcx + bR + 28, rw = gw - (bR * 2 + 44);
      this._drawGraticule(ctx, rx, gy, rw, gh, 8, 5, 'rgba(129, 140, 248, 0.14)');
      ctx.beginPath();
      for (let i = 0; i <= 140; i++) {
        const u = i / 140;
        const rabi = Math.cos(u * (14 + this.mid * 10) - this.time * 3.2) * Math.exp(-u * 1.4);
        const px = rx + u * rw;
        const py = gy + gh * 0.5 - rabi * (gh * 0.38) - this.wave[Math.floor(u * 127)] * 16;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#818cf8'; ctx.lineWidth = 2.4; ctx.stroke();
      ctx.fillStyle = '#a5b4fc'; ctx.textAlign = 'left';
      ctx.fillText(`T = 14.8 mK · T1 284 μs · F_1Q 99.94%`, rx + 10, gy + 18);
    } else {
      // 30. spec-chromatograph-gc — Agilent Gas Chromatography (GC-FID) Elution Peak Integrator
      this._drawGraticule(ctx, gx, gy, gw, gh, 12, 5, 'rgba(16, 185, 129, 0.14)');
      const compounds = [
        [0.10, 'MeOH 2.4m'], [0.22, 'EtOH 5.2m'], [0.34, 'ACET 8.1m'], [0.47, 'BENZ 11.3m'],
        [0.60, 'TOL 14.4m'], [0.73, 'XYL 17.5m'], [0.87, 'DEC 20.9m'],
      ];
      ctx.beginPath();
      ctx.moveTo(gx, gy + gh - 8);
      for (let i = 0; i <= 240; i++) {
        const u = i / 240;
        let v = 0.02 + u * 0.04;
        for (let k = 0; k < compounds.length; k++) {
          const d = (u - compounds[k][0]) * 52;
          v += (0.18 + this.bands[(k * 8 + 3) % 64] * 0.78) * Math.exp(-d * d);
        }
        ctx.lineTo(gx + u * gw, gy + gh - 8 - Math.min(0.94, v) * (gh - 24));
      }
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.lineTo(gx + gw, gy + gh - 8);
      ctx.closePath();
      ctx.fillStyle = 'rgba(16, 185, 129, 0.18)';
      ctx.fill();

      ctx.fillStyle = '#6ee7b7';
      ctx.font = `600 9.5px ${MONO}`;
      ctx.textAlign = 'center';
      for (const [cu, clab] of compounds) ctx.fillText(clab, gx + cu * gw, gy + 16);
      ctx.fillStyle = '#94a3b8';
      for (let m = 0; m <= 24; m += 4) ctx.fillText(`${m} min`, gx + (m / 24) * gw, gy + gh + 16);
    }

    // Subtle live audio EQ baseline indicator inside screen when enabled
    if (this.showEqLine) {
      ctx.beginPath();
      for (let i = 0; i < 64; i++) {
        const px = sx + 12 + (i / 63) * (sw - 24);
        const py = sy + sh - 6 - this.bands[i] * 14;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = spec.accent;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    this._drawScreenGlass(ctx, sx, sy, sw, sh);
    ctx.restore();
  }
}
