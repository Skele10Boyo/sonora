// Sonora — Spectrometers & Lab Instruments Suite (30 Distinct 4K Studio Scientific Instruments)
// Authentic physical laboratory faceplates, calibrated scientific graticules, optical/RF/quantum displays.

import { extractLogBands } from './dynamics-tuner.js';
import { deckPlateCache, resolveCanvasDpr } from './deck-plate-cache.js';

const MONO = "'JetBrains Mono', 'IBM Plex Mono', ui-monospace, monospace";
const SANS = "'Plus Jakarta Sans', 'Manrope', system-ui, sans-serif";
const LAB_CACHED_MODES = new Set(['spec-vna-smith', 'spec-rtsa-dpx', 'spec-eye-diagram', 'spec-tek-crt']);
const WATERFALL_LUT = Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  const hue = Math.round(225 - v * 215);
  return `hsl(${hue}, 92%, ${Math.round(6 + v * 52)}%)`;
});
// Packed RGB twin of WATERFALL_LUT so the DPX waterfall can be written as one
// 64x32 ImageData tile + a single scaled drawImage instead of 2,048 fillStyle
// string swaps per frame (which made the warm path slower than the cold plate).
const WATERFALL_RGB = (() => {
  const out = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    const h = Math.round(225 - v * 215) / 360;
    const s = 0.92;
    const l = Math.round(6 + v * 52) / 100;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const ch = (t) => {
      let tt = t;
      if (tt < 0) tt += 1;
      if (tt > 1) tt -= 1;
      if (tt < 1 / 6) return p + (q - p) * 6 * tt;
      if (tt < 1 / 2) return q;
      if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
      return p;
    };
    out[i * 3] = Math.round(ch(h + 1 / 3) * 255);
    out[i * 3 + 1] = Math.round(ch(h) * 255);
    out[i * 3 + 2] = Math.round(ch(h - 1 / 3) * 255);
  }
  return out;
})();
const WATERFALL_U32 = (() => {
  const out = new Uint32Array(256);
  const probe = new Uint8Array(new Uint32Array([0x01020304]).buffer);
  const isLE = probe[0] === 4;
  for (let i = 0; i < 256; i++) {
    const r = WATERFALL_RGB[i * 3];
    const g = WATERFALL_RGB[i * 3 + 1];
    const b = WATERFALL_RGB[i * 3 + 2];
    out[i] = isLE
      ? ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0
      : ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0;
  }
  return out;
})();
function createWaterfallTile(w, h) {
  try {
    // Prefer HTMLCanvasElement over OffscreenCanvas in browsers: Chromium's
    // Skia path avoids a much slower OffscreenCanvas putImageData+drawImage sync.
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      return c;
    }
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  } catch { /* fall through to per-cell fillRect path */ }
  return null;
}

// Precomputed PAM4 eye-diagram tables eliminate 3,888 Math.exp and 1,944 Math.sin calls per frame
const EYE_STEPS = 48;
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
const EYE_U = Float32Array.from({ length: EYE_STEPS + 1 }, (_, i) => i / EYE_STEPS);
const EYE_SIN_U = Float32Array.from({ length: EYE_STEPS + 1 }, (_, i) => Math.sin((i / EYE_STEPS) * 20));
const EYE_COS_U = Float32Array.from({ length: EYE_STEPS + 1 }, (_, i) => Math.cos((i / EYE_STEPS) * 20));
const EYE_LEVELS = [-0.75, -0.25, 0.25, 0.75];
const EYE_TRACES = Array.from({ length: 24 }, (_, tr) => {
  const lA = EYE_LEVELS[tr % 4];
  const lB = EYE_LEVELS[(tr * 3 + 1) % 4];
  const lC = EYE_LEVELS[(tr * 5 + 2) % 4];
  return { tr, lA, dAB: lB - lA, dBC: lC - lB, bandIdx: tr * 2, isGold: tr % 3 === 0 };
});
const EYE_TRACES_GREEN = EYE_TRACES.filter((t) => !t.isGold);
const EYE_TRACES_GOLD = EYE_TRACES.filter((t) => t.isGold);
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
  'spec-tdr-cable':        { brand: 'TEKTRONIX DSA8300',     model: 'TIME-DOMAIN REFLECTOMETER',     bezel: '#222832', trim: '#10141a', accent: '#38bdf8', darkBezel: true,  units: 'Ω · ns' },
  'spec-phase-noise':      { brand: 'ROHDE & SCHWARZ FSWP',  model: 'PHASE NOISE & VCO ANALYZER',    bezel: '#1f2634', trim: '#0f131b', accent: '#facc15', darkBezel: true,  units: 'dBc/Hz' },
  'spec-emi-receiver':     { brand: 'R&S ESW44 EMI',         model: 'CISPR EMC COMPLIANCE RECEIVER', bezel: '#262b35', trim: '#13161c', accent: '#f43f5e', darkBezel: true,  units: 'dBμV · QP' },
  'spec-tek-crt':          { brand: 'TEKTRONIX 2465B',       model: '400 MHz ANALOG CRT OSCILLOSCOPE',bezel: '#3b4b5c', trim: '#1d2630', accent: '#4ade80', darkBezel: true,  units: 'P31 PHOSPHOR' },
  'spec-mso-mixed':        { brand: 'TELEDYNE LECROY HDO',   model: '12-BIT MIXED-SIGNAL MSO',       bezel: '#20242c', trim: '#0f1116', accent: '#38bdf8', darkBezel: true,  units: '4CH + 12 DIG' },
  'spec-curve-tracer':     { brand: 'TEKTRONIX 576',         model: 'SEMICONDUCTOR CURVE TRACER',    bezel: '#34414e', trim: '#1a222a', accent: '#34d399', darkBezel: true,  units: 'Ic / Vce' },
  'spec-bode-fra':         { brand: 'AUDIO PRECISION APx555',model: 'BODE & THD+N ANALYZER',         bezel: '#22262e', trim: '#111419', accent: '#60a5fa', darkBezel: true,  units: 'dBr / DEG' },
  'spec-logic-state':      { brand: 'HEWLETT-PACKARD 16500C',model: 'MODULAR LOGIC & TIMING SYSTEM', bezel: '#cfc9bc', trim: '#292d34', accent: '#22d3ee', darkBezel: false, units: '1.25 GHz STATE' },
  'spec-lockin-amp':       { brand: 'STANFORD RESEARCH SR865A',model: 'DSP LOCK-IN AMPLIFIER',       bezel: '#1b1e24', trim: '#0c0e12', accent: '#2dd4bf', darkBezel: true,  units: 'nV · R/θ' },
  'spec-impedance-lcr':    { brand: 'KEYSIGHT E4990A',       model: 'IMPEDANCE / NYQUIST ANALYZER',  bezel: '#252830', trim: '#12141a', accent: '#c084fc', darkBezel: true,  units: "Z' vs -Z''" },
  'spec-sem-microscope':   { brand: 'JEOL JSM-IT800',        model: 'FIELD-EMISSION SEM MICROSCOPE', bezel: '#1c1f24', trim: '#0d0f12', accent: '#e2e8f0', darkBezel: true,  units: '15.0 kV · ×4500' },
  'spec-afm-topo':         { brand: 'BRUKER DIMENSION ICON', model: 'ATOMIC FORCE MICROSCOPE (AFM)', bezel: '#232022', trim: '#121011', accent: '#fb923c', darkBezel: true,  units: 'nm · pN' },
  'spec-interferometer':   { brand: 'ZYGO VERIFIRE HDX',     model: '632.8nm FIZEAU INTERFEROMETER', bezel: '#1b1d26', trim: '#0c0e14', accent: '#f43f5e', darkBezel: true,  units: 'λ/100 PV' },
  'spec-cern-calorimeter': { brand: 'CERN CMS / ATLAS',      model: 'COLLIDER CALORIMETER DISPLAY',  bezel: '#141821', trim: '#080b10', accent: '#38bdf8', darkBezel: true,  units: '13.6 TeV · r-φ' },
  'spec-cryo-qubit':       { brand: 'ZURICH INSTRUMENTS SHFQC',model: '15 mK QUBIT READOUT CONSOLE', bezel: '#141b26', trim: '#090d14', accent: '#818cf8', darkBezel: true,  units: 'BLOCH · RABI' },
  'spec-chromatograph-gc': { brand: 'AGILENT 8890 GC-FID',   model: 'GAS CHROMATOGRAPH INTEGRATOR',  bezel: '#d2d7de', trim: '#1e2631', accent: '#10b981', darkBezel: false, units: 'pA · MIN' },
};

export class LabSpectrometerSuite {
  constructor() {
    this.time = 0;
    this.showEqLine = true;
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
    this._dpxGradKey = '';
    this._dpxGradCtx = null;
    this._dpxGrad = null;
    this._wfTile = null;
    this._wfTileCtx = null;
    this._wfImage = null;
    this._wfU32 = null;
    this._wfLastHistRow = -1;
    this._tekY = new Float32Array(128);
  }

  releaseCaches() {
    for (const id of this._plateIds) deckPlateCache.invalidate(id);
    this._plateIds.clear();
    this._dpxGradKey = '';
    this._dpxGradCtx = null;
    this._dpxGrad = null;
    this._wfTile = null;
    this._wfTileCtx = null;
    this._wfImage = null;
    this._wfU32 = null;
    this._wfLastHistRow = -1;
  }

  _updateAudio(data, dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.0167));
    this.time += safeDt;

    const stats = extractLogBands(data, this.bands, this.peaks, safeDt, {
      minHz: 24, maxHz: 18500, attack: 32, release: 10, peakFall: 0.42,
    });
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;
    this.energy = stats.energy;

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
        this.wave[i] = Math.max(-1, Math.min(1, timeL[idx] || 0));
        this.waveR[i] = Math.max(-1, Math.min(1, (timeR && timeR[idx]) || this.wave[i]));
      }
    } else {
      for (let i = 0; i < 128; i++) {
        const u = i / 127;
        const amp = stats.active ? 0.45 : 0.14;
        this.wave[i] = Math.sin(u * Math.PI * 6 + this.time * 4.5) * amp;
        this.waveR[i] = Math.cos(u * Math.PI * 6 + this.time * 4.2) * amp;
      }
    }

    // Push rolling history row for DPX/EEM waterfalls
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

      pctx.fillStyle = mode === 'spec-tek-crt' ? '#04120c' : '#060a11';
      pctx.fillRect(sx, sy, sw, sh);

      let extra = null;
      if (mode === 'spec-vna-smith') {
        const smithR = Math.min(gh * 0.45, gw * 0.24);
        const scx = gx + smithR + 12;
        const scy = gy + gh * 0.5;
        pctx.strokeStyle = 'rgba(250, 204, 21, 0.38)';
        pctx.lineWidth = 1.4;
        pctx.beginPath(); pctx.arc(scx, scy, smithR, 0, Math.PI * 2); pctx.stroke();
        pctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
        pctx.lineWidth = 1;
        for (const rVal of [0.25, 0.5, 0.75]) {
          pctx.beginPath(); pctx.arc(scx + smithR * (1 - rVal), scy, smithR * rVal, 0, Math.PI * 2); pctx.stroke();
        }
        pctx.beginPath(); pctx.moveTo(scx - smithR, scy); pctx.lineTo(scx + smithR, scy); pctx.stroke();

        const rx = scx + smithR + 28;
        const rw = gw - (smithR * 2 + 40);
        this._drawGraticule(pctx, rx, gy, rw, gh, 8, 6, 'rgba(148, 163, 184, 0.14)');
        pctx.fillStyle = '#facc15';
        pctx.font = `600 10px ${MONO}`;
        pctx.textAlign = 'left';
        pctx.fillText('CH1 S11 SMITH (50Ω)', gx, gy + 12);
        pctx.fillStyle = '#38bdf8';
        pctx.fillText('CH2 S21 LOG MAG 10 dB/div', rx + 8, gy + 14);
        const s21X = Float32Array.from({ length: 64 }, (_, i) => rx + (i / 63) * rw);
        extra = { smithR, scx, scy, rx, rw, s21X, s21BaseY: gy + 24, s21AmpY: gh - 48 };
      } else if (mode === 'spec-rtsa-dpx') {
        const topH2 = gh * 0.52;
        const botY = gy + topH2 + 12;
        const botH = gh - topH2 - 12;
        this._drawGraticule(pctx, gx, gy, gw, topH2, 10, 5, 'rgba(34, 211, 238, 0.14)');
        const bw2 = Math.max(3, gw / 64);
        const barW = bw2 * 0.85;
        const barOff = bw2 * 0.4;
        const barX = Float32Array.from({ length: 64 }, (_, i) => gx + (i / 63) * gw - barOff);
        extra = { topH2, botY, botH, barW, barX, baseTop: gy + topH2, maxH: topH2 - 12, wfDrawW: gw, wfDrawH: botH };
      } else if (mode === 'spec-eye-diagram') {
        this._drawGraticule(pctx, gx, gy, gw, gh, 10, 8, 'rgba(74, 222, 128, 0.14)');
        pctx.strokeStyle = 'rgba(244, 63, 94, 0.75)';
        pctx.lineWidth = 1.4;
        for (const ey of [-0.50, 0.0, 0.50]) {
          const my = gy + gh * 0.5 - ey * (gh * 0.44);
          const mx = gx + gw * 0.5;
          pctx.beginPath();
          pctx.moveTo(mx - 42, my); pctx.lineTo(mx, my - 12); pctx.lineTo(mx + 42, my); pctx.lineTo(mx, my + 12);
          pctx.closePath(); pctx.stroke();
        }
        const eyeX = Float32Array.from({ length: EYE_STEPS + 1 }, (_, i) => gx + EYE_U[i] * gw);
        extra = { eyeX, eyeMidY: gy + gh * 0.5, eyeAmpY: gh * 0.44 };
      } else if (mode === 'spec-tek-crt') {
        this._drawGraticule(pctx, gx, gy, gw, gh, 10, 8, 'rgba(74, 222, 128, 0.24)');
        pctx.strokeStyle = 'rgba(74, 222, 128, 0.42)';
        pctx.beginPath();
        pctx.moveTo(gx, gy + gh * 0.5); pctx.lineTo(gx + gw, gy + gh * 0.5);
        pctx.moveTo(gx + gw * 0.5, gy); pctx.lineTo(gx + gw * 0.5, gy + gh);
        pctx.stroke();
        pctx.fillStyle = '#86efac';
        pctx.font = `600 11px ${MONO}`;
        pctx.textAlign = 'left';
        pctx.fillText('CH1 200mV  CH2 200mV   A 500μs   TRIG AUTO', gx + 10, gy + gh + 18);
        const waveX = Float32Array.from({ length: 128 }, (_, i) => gx + (i / 127) * gw);
        extra = { waveX, baseL: gy + gh * 0.32, baseR: gy + gh * 0.68, ampY: gh * 0.30 };
      }

      this._drawScreenGlass(pctx, sx, sy, sw, sh);
      pctx.restore();
      const eqX = Float32Array.from({ length: 64 }, (_, i) => sx + 12 + (i / 63) * (sw - 24));
      return { ...frame, gx, gy, gw, gh, eqX, eqBaseY: sy + sh - 6, extra };
    };

    const entry = deckPlateCache.getOrRender({ presetId: mode, w, h, dpr, variantKey: 'v1' }, drawStaticPlate);
    let L;
    if (entry) {
      deckPlateCache.blit(ctx, entry, { clear: false });
      L = entry.meta;
    } else {
      L = drawStaticPlate(ctx);
    }

    // Stage 2: Dynamic encoder knob pointer (all active lab traces stay strictly inside display bounds, no roundRect clip needed)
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
      const tAng = -this.time * 1.4;
      const ct = Math.cos(tAng), st = Math.sin(tAng);
      ctx.beginPath();
      for (let i = 0; i < 64; i++) {
        const b = this.bands[i];
        const f = 0.18 + b * 0.72;
        const rad = smithR * (f < 0.94 ? f : 0.94);
        const bc = SMITH_BASE_COS[i], bs = SMITH_BASE_SIN[i];
        const px = scx + (bc * ct - bs * st) * rad;
        const py = scy + (bs * ct + bc * st) * rad;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      ctx.beginPath();
      for (let i = 0; i < 64; i++) {
        const px = s21X[i];
        const py = s21BaseY + this.bands[i] * s21AmpY;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.0;
      ctx.stroke();
    } else if (mode === 'spec-rtsa-dpx') {
      const { topH2, botY, botH, barW, barX, baseTop, maxH, wfDrawW, wfDrawH } = extra;
      const dKey = `${gy | 0}:${topH2 | 0}`;
      if (this._dpxGradKey !== dKey || this._dpxGradCtx !== ctx || !this._dpxGrad) {
        this._dpxGradKey = dKey;
        this._dpxGradCtx = ctx;
        const g = ctx.createLinearGradient(0, baseTop, 0, gy);
        g.addColorStop(0, 'rgba(14, 165, 233, 0.25)');
        g.addColorStop(0.55, 'rgba(34, 197, 94, 0.72)');
        g.addColorStop(0.85, 'rgba(250, 204, 21, 0.92)');
        g.addColorStop(1, 'rgba(244, 63, 94, 1.0)');
        this._dpxGrad = g;
      }
      ctx.fillStyle = this._dpxGrad;
      for (let i = 0; i < 64; i++) {
        const hVal = this.bands[i] * maxH;
        if (hVal > 0.25) ctx.fillRect(barX[i], baseTop - hVal, barW, hVal);
      }
      ctx.fillStyle = '#f8fafc';
      for (let i = 0; i < 64; i++) {
        ctx.fillRect(barX[i], baseTop - this.peaks[i] * maxH - 2, barW, 2);
      }

      if (!this._wfTile) {
        this._wfTile = createWaterfallTile(64, 32);
        this._wfTileCtx = this._wfTile ? this._wfTile.getContext('2d') : null;
        this._wfImage = this._wfTileCtx ? this._wfTileCtx.createImageData(64, 32) : null;
        this._wfU32 = this._wfImage ? new Uint32Array(this._wfImage.data.buffer) : null;
        this._wfLastHistRow = -1;
      }
      if (this._wfU32) {
        const u32 = this._wfU32;
        const step = (this.histRow - this._wfLastHistRow + 48) % 48;
        if (this._wfLastHistRow >= 0 && step === 1) {
          // Incremental scroll: shift 31 rows down in memory and populate only the newest top row (64 px)
          u32.copyWithin(64, 0, 31 * 64);
          const rowOff = ((this.histRow - 1 + 48) % 48) * 64;
          for (let c = 0; c < 64; c++) {
            const v = this.history[rowOff + c];
            const idx = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0;
            u32[c] = WATERFALL_U32[idx];
          }
        } else if (step !== 0 || this._wfLastHistRow < 0) {
          for (let r = 0; r < 32; r++) {
            const rowOff = ((this.histRow - 1 - r + 48) % 48) * 64;
            const dst = r * 64;
            for (let c = 0; c < 64; c++) {
              const v = this.history[rowOff + c];
              const idx = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0;
              u32[dst + c] = WATERFALL_U32[idx];
            }
          }
        }
        this._wfLastHistRow = this.histRow;
        this._wfTileCtx.putImageData(this._wfImage, 0, 0);
        const prevSmooth = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(this._wfTile, gx, botY, wfDrawW, wfDrawH);
        ctx.imageSmoothingEnabled = prevSmooth;
      } else {
        const rH = botH / 32;
        const cW = gw / 64;
        const cWf = cW + 0.8;
        const rHf = rH + 0.8;
        for (let r = 0; r < 32; r++) {
          const rowOff = ((this.histRow - 1 - r + 48) % 48) * 64;
          const ry = botY + r * rH;
          for (let c = 0; c < 64; c++) {
            const idx = Math.max(0, Math.min(255, Math.round(this.history[rowOff + c] * 255)));
            ctx.fillStyle = WATERFALL_LUT[idx];
            ctx.fillRect(gx + c * cW, ry, cWf, rHf);
          }
        }
      }
    } else if (mode === 'spec-eye-diagram') {
      const { eyeX, eyeMidY, eyeAmpY } = extra;
      const tPhase = this.time * 4;
      const highAmp = 0.03 * this.high;
      const traceBatch = (traces, strokeStyle) => {
        ctx.beginPath();
        for (let ti = 0; ti < traces.length; ti++) {
          const trObj = traces[ti];
          const lA = trObj.lA, dAB = trObj.dAB, dBC = trObj.dBC;
          const jitter = (this.bands[trObj.bandIdx] - 0.3) * 0.08;
          const c1 = 0.25 + jitter;
          const c2 = 0.75 - jitter;
          const ph = tPhase + trObj.tr;
          const cosP = Math.cos(ph) * highAmp;
          const sinP = Math.sin(ph) * highAmp;
          for (let i = 0; i <= EYE_STEPS; i++) {
            const u = EYE_U[i];
            const x1 = (u - c1) * 26;
            const x2 = (u - c2) * 26;
            const s1 = x1 <= -EYE_SIG_SPAN ? 0 : x1 >= EYE_SIG_SPAN ? 1 : EYE_SIGMOID_LUT[((x1 + EYE_SIG_SPAN) * EYE_SIG_SCALE + 0.5) | 0];
            const s2 = x2 <= -EYE_SIG_SPAN ? 0 : x2 >= EYE_SIG_SPAN ? 1 : EYE_SIGMOID_LUT[((x2 + EYE_SIG_SPAN) * EYE_SIG_SCALE + 0.5) | 0];
            const v = lA + dAB * s1 + dBC * s2 + (EYE_SIN_U[i] * cosP + EYE_COS_U[i] * sinP);
            const py = eyeMidY - v * eyeAmpY;
            if (i === 0) ctx.moveTo(eyeX[0], py); else ctx.lineTo(eyeX[i], py);
          }
        }
        ctx.strokeStyle = strokeStyle;
        ctx.stroke();
      };
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineWidth = 1.8;
      traceBatch(EYE_TRACES_GREEN, 'rgba(74, 222, 128, 0.52)');
      traceBatch(EYE_TRACES_GOLD, 'rgba(250, 204, 21, 0.48)');
      ctx.globalCompositeOperation = 'source-over';
    } else if (mode === 'spec-tek-crt') {
      const { waveX, baseL, baseR, ampY } = extra;
      const yBuf = this._tekY;
      const traces = [[this.wave, baseL], [this.waveR, baseR]];
      const passes = [[7, 'rgba(34, 197, 94, 0.22)'], [3, 'rgba(74, 222, 128, 0.72)'], [1.2, '#ecfdf5']];
      ctx.globalCompositeOperation = 'lighter';
      for (let t = 0; t < 2; t++) {
        const arr = traces[t][0];
        const baseY = traces[t][1];
        for (let i = 0; i < 128; i++) yBuf[i] = baseY - arr[i] * ampY;
        ctx.beginPath();
        ctx.moveTo(waveX[0], yBuf[0]);
        for (let i = 1; i < 128; i++) ctx.lineTo(waveX[i], yBuf[i]);
        for (let p = 0; p < 3; p++) {
          ctx.lineWidth = passes[p][0];
          ctx.strokeStyle = passes[p][1];
          ctx.stroke();
        }
      }
      ctx.globalCompositeOperation = 'source-over';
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

  render(ctx, w, h, mode, data, trackTitle = '', dt = 0.0167) {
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

    // Base dark OLED/CRT display well
    ctx.fillStyle = mode === 'spec-tek-crt' || mode === 'spec-curve-tracer' ? '#04120c' : '#060a11';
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
    } else if (mode === 'spec-vna-smith') {
      // 11. Keysight PNA-X VNA — Calibrated Circular Smith Impedance Chart + S11/S21 Return Loss
      const smithR = Math.min(gh * 0.45, gw * 0.24);
      const scx = gx + smithR + 12;
      const scy = gy + gh * 0.5;
      // Outer |Γ|=1 unity circle + constant-resistance circles + constant-reactance arcs
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.38)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(scx, scy, smithR, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 1;
      for (const rVal of [0.25, 0.5, 0.75]) {
        ctx.beginPath(); ctx.arc(scx + smithR * (1 - rVal), scy, smithR * rVal, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.beginPath(); ctx.moveTo(scx - smithR, scy); ctx.lineTo(scx + smithR, scy); ctx.stroke();
      // Live complex impedance locus spiral driven by FFT & stereo phase
      ctx.beginPath();
      for (let i = 0; i < 64; i++) {
        const u = i / 63;
        const rad = smithR * Math.min(0.94, 0.18 + this.bands[i] * 0.72);
        const ang = u * Math.PI * 3.4 - this.time * 1.4;
        const px = scx + Math.cos(ang) * rad;
        const py = scy + Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Right S11 Return Loss & S21 Insertion Loss Log-Mag plot
      const rx = scx + smithR + 28, rw = gw - (smithR * 2 + 40);
      this._drawGraticule(ctx, rx, gy, rw, gh, 8, 6, 'rgba(148, 163, 184, 0.14)');
      ctx.beginPath();
      for (let i = 0; i < 64; i++) {
        const px = rx + (i / 63) * rw;
        const py = gy + 24 + this.bands[i] * (gh - 48);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.0;
      ctx.stroke();
      ctx.fillStyle = '#facc15';
      ctx.font = `600 10px ${MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText('CH1 S11 SMITH (50Ω)', gx, gy + 12);
      ctx.fillStyle = '#38bdf8';
      ctx.fillText('CH2 S21 LOG MAG 10 dB/div', rx + 8, gy + 14);
    } else if (mode === 'spec-rtsa-dpx') {
      // 12. Tektronix RSA Real-Time DPX Spectrum Heatmap + Waterfall Spectrogram
      const topH2 = gh * 0.52;
      const botY = gy + topH2 + 12;
      const botH = gh - topH2 - 12;
      this._drawGraticule(ctx, gx, gy, gw, topH2, 10, 5, 'rgba(34, 211, 238, 0.14)');
      // DPX persistence density cloud (thermal cyan -> emerald -> yellow -> crimson)
      for (let i = 0; i < 64; i++) {
        const bx = gx + (i / 63) * gw;
        const bw2 = Math.max(3, gw / 64);
        const hVal = this.bands[i] * (topH2 - 12);
        const pk = this.peaks[i] * (topH2 - 12);
        const grad = ctx.createLinearGradient(0, gy + topH2, 0, gy + topH2 - hVal);
        grad.addColorStop(0, 'rgba(14, 165, 233, 0.25)');
        grad.addColorStop(0.55, 'rgba(34, 197, 94, 0.72)');
        grad.addColorStop(0.85, 'rgba(250, 204, 21, 0.92)');
        grad.addColorStop(1, 'rgba(244, 63, 94, 1.0)');
        ctx.fillStyle = grad;
        ctx.fillRect(bx - bw2 * 0.4, gy + topH2 - hVal, bw2 * 0.85, hVal);
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(bx - bw2 * 0.4, gy + topH2 - pk - 2, bw2 * 0.85, 2);
      }
      // Scrolling RF Waterfall Spectrogram below
      const rH = botH / 32;
      for (let r = 0; r < 32; r++) {
        const idxRow = (this.histRow - 1 - r + 48) % 48;
        for (let c = 0; c < 64; c++) {
          const v = this.history[idxRow * 64 + c];
          const hue = 225 - v * 215;
          ctx.fillStyle = `hsl(${hue}, 92%, ${Math.round(6 + v * 52)}%)`;
          ctx.fillRect(gx + (c / 64) * gw, botY + r * rH, gw / 64 + 0.8, rH + 0.8);
        }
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
    } else if (mode === 'spec-eye-diagram') {
      // 14. Keysight Infiniium 110 GHz PAM4 Persistence Eye Diagram
      this._drawGraticule(ctx, gx, gy, gw, gh, 10, 8, 'rgba(74, 222, 128, 0.14)');
      const levels = [-0.75, -0.25, 0.25, 0.75];
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let tr = 0; tr < 24; tr++) {
        const lA = levels[tr % 4];
        const lB = levels[(tr * 3 + 1) % 4];
        const lC = levels[(tr * 5 + 2) % 4];
        const jitter = (this.bands[tr * 2] - 0.3) * 0.08;
        ctx.beginPath();
        for (let i = 0; i <= 80; i++) {
          const u = i / 80;
          const s1 = 1 / (1 + Math.exp(-(u - 0.25 - jitter) * 26));
          const s2 = 1 / (1 + Math.exp(-(u - 0.75 + jitter) * 26));
          const v = lA + (lB - lA) * s1 + (lC - lB) * s2 + Math.sin(u * 20 + this.time * 4 + tr) * 0.03 * this.high;
          const px = gx + u * gw, py = gy + gh * 0.5 - v * (gh * 0.44);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = tr % 3 === 0 ? 'rgba(250, 204, 21, 0.36)' : 'rgba(74, 222, 128, 0.38)';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
      ctx.restore();
      // Red compliance eye-mask diamonds inside each PAM4 eye opening
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.75)';
      ctx.lineWidth = 1.4;
      for (const ey of [-0.50, 0.0, 0.50]) {
        const my = gy + gh * 0.5 - ey * (gh * 0.44);
        const mx = gx + gw * 0.5;
        ctx.beginPath();
        ctx.moveTo(mx - 42, my); ctx.lineTo(mx, my - 12); ctx.lineTo(mx + 42, my); ctx.lineTo(mx, my + 12);
        ctx.closePath(); ctx.stroke();
      }
    } else if (mode === 'spec-tdr-cable') {
      // 15. Tektronix TDR Time-Domain Reflectometer — 50-ohm Impedance Profile vs Cable Distance
      this._drawGraticule(ctx, gx, gy, gw, gh, 10, 6, 'rgba(56, 189, 248, 0.14)');
      const midY = gy + gh * 0.52;
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(gx, midY); ctx.lineTo(gx + gw, midY); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      for (let i = 0; i <= 160; i++) {
        const u = i / 160;
        const stepJump = u > 0.78 ? 0.38 : 0;
        const dip = -Math.exp(-Math.pow((u - 0.36) * 28, 2)) * (0.22 + this.bass * 0.25);
        const bump = Math.exp(-Math.pow((u - 0.58) * 24, 2)) * (0.18 + this.mid * 0.24);
        const ripple = this.wave[Math.floor(u * 127)] * 0.14;
        const px = gx + u * gw, py = midY - (stepJump + dip + bump + ripple) * (gh * 0.85);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.fillStyle = '#bae6fd';
      ctx.font = `600 10px ${MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText(`Z0 = ${(50.0 + (this.bass - 0.3) * 4.2).toFixed(2)} Ω · OPEN @ 14.82 m`, gx + 10, gy + 18);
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
    } else if (mode === 'spec-tek-crt') {
      // 18. Tektronix 2465B 400 MHz Analog P31 Phosphor CRT Oscilloscope
      this._drawGraticule(ctx, gx, gy, gw, gh, 10, 8, 'rgba(74, 222, 128, 0.24)');
      // Center illuminated graticule cross-axis ticks
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.42)';
      ctx.beginPath();
      ctx.moveTo(gx, gy + gh * 0.5); ctx.lineTo(gx + gw, gy + gh * 0.5);
      ctx.moveTo(gx + gw * 0.5, gy); ctx.lineTo(gx + gw * 0.5, gy + gh);
      ctx.stroke();
      // Multi-pass blooming P31 phosphor dual-channel electron beam traces
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const [arr, yOff] of [[this.wave, -0.18], [this.waveR, 0.18]]) {
        for (const [lw, col] of [[7, 'rgba(34, 197, 94, 0.22)'], [3, 'rgba(74, 222, 128, 0.72)'], [1.2, '#ecfdf5']]) {
          ctx.beginPath();
          for (let i = 0; i < 128; i++) {
            const px = gx + (i / 127) * gw;
            const py = gy + gh * (0.5 + yOff) - arr[i] * (gh * 0.30);
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.strokeStyle = col;
          ctx.lineWidth = lw;
          ctx.stroke();
        }
      }
      ctx.restore();
      ctx.fillStyle = '#86efac';
      ctx.font = `600 11px ${MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText('CH1 200mV  CH2 200mV   A 500μs   TRIG AUTO', gx + 10, gy + gh + 18);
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
    } else if (mode === 'spec-curve-tracer') {
      // 20. Tektronix 576 Semiconductor Curve Tracer — Transistor Ic vs Vce Characteristic Family
      this._drawGraticule(ctx, gx, gy, gw, gh, 10, 8, 'rgba(52, 211, 153, 0.18)');
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let step = 1; step <= 10; step++) {
        const ib = step / 10;
        const beta = 0.65 + this.bands[step * 5] * 0.55;
        ctx.beginPath();
        for (let i = 0; i <= 120; i++) {
          const vce = i / 120;
          const ic = (1 - Math.exp(-vce * (10 + step * 1.4))) * ib * beta * (1 + vce * 0.14);
          const px = gx + vce * gw;
          const py = gy + gh - Math.min(0.96, ic) * (gh - 12);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = step === 10 ? '#a7f3d0' : 'rgba(52, 211, 153, 0.72)';
        ctx.lineWidth = step === 10 ? 2.4 : 1.7;
        ctx.stroke();
      }
      ctx.restore();
      ctx.fillStyle = '#6ee7b7';
      ctx.font = `600 10px ${MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText(`NPN 2N3055 · β(hFE) = ${Math.round(85 + this.bass * 110)} · STEP 200 μA/DIV`, gx + 10, gy + 18);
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
    } else if (mode === 'spec-cern-calorimeter') {
      // 28. CERN LHC Transverse Barrel Particle Detector — Curving Charged Tracks & ECAL/HCAL Energy Towers
      const maxR = Math.min(gw, gh) * 0.45;
      const cx2 = gx + gw * 0.5, cy2 = gy + gh * 0.5;
      // Concentric silicon tracker, ECAL, HCAL, and muon chamber rings
      for (const [f, col] of [[0.24, 'rgba(56,189,248,0.28)'], [0.54, 'rgba(74,222,128,0.34)'], [0.76, 'rgba(250,204,21,0.34)'], [0.98, 'rgba(148,163,184,0.26)']]) {
        ctx.strokeStyle = col; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(cx2, cy2, maxR * f, 0, Math.PI * 2); ctx.stroke();
      }
      // Radial calorimeter energy deposit bars around perimeter (64 azimuthal towers)
      for (let i = 0; i < 64; i++) {
        const ang = (i / 64) * Math.PI * 2;
        const e = this.bands[i];
        const r0 = maxR * 0.55;
        const r1 = r0 + e * maxR * 0.42;
        ctx.strokeStyle = e > 0.55 ? '#facc15' : '#4ade80';
        ctx.lineWidth = Math.max(2, (maxR * 0.08));
        ctx.beginPath();
        ctx.moveTo(cx2 + Math.cos(ang) * r0, cy2 + Math.sin(ang) * r0);
        ctx.lineTo(cx2 + Math.cos(ang) * r1, cy2 + Math.sin(ang) * r1);
        ctx.stroke();
      }
      // Curving charged-particle Lorentz trajectories inside 3.8T magnetic field
      for (let p = 0; p < 18; p++) {
        const ang0 = (p / 18) * Math.PI * 2 + this.time * 0.35;
        const curv = (p % 2 === 0 ? 1 : -1) * (0.45 + this.bands[p * 3] * 1.1);
        ctx.strokeStyle = p % 3 === 0 ? '#38bdf8' : p % 3 === 1 ? '#f472b6' : '#fef08a';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cx2, cy2);
        for (let s = 1; s <= 18; s++) {
          const u = s / 18;
          const r = u * maxR * 0.85;
          const a = ang0 + u * u * curv;
          ctx.lineTo(cx2 + Math.cos(a) * r, cy2 + Math.sin(a) * r);
        }
        ctx.stroke();
      }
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
