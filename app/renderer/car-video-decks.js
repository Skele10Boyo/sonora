import { drawHardwareEmblem, drawSonyLogo } from './brand-emblems.js';
// Sonora — Animated Video, OEL, PICT, Flip-Out TFT & Vacuum-Tube Car Audio Suites
// 9 photorealistic 1:1 automotive head units & double-DIN multimedia receivers:
// Pioneer Premier OEL (5 video modes), Kenwood eXcelon G-Analyzer, Clarion VRX Flip-Out 7" TFT,
// Panasonic Vacuum Tube VU Double-DIN, JVC El Kameleon 256-Color PICT Aquarium/Fire/Racer,
// Clarion Dual-DIN 7-Band Cobalt Knob EQ + Scope, Eclipse Pro-DSP Time-Alignment Deck,
// Alpine IVA-W505 Imprint Double-DIN TFT, and Nakamichi CD-700II Audiophile Reference.
// Strictly zero per-frame heap/gradient allocations, zero ctx.shadowBlur, monotonic silence decay.

const CARV_FONT_UI = '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const CARV_FONT_MONO = '"JetBrains Mono", "SF Mono", "Cascadia Mono", ui-monospace, monospace';
const CARV_FONT_SERIF = 'Georgia, "Times New Roman", serif';

// Module-level constant frequency & color lookup tables (zero per-frame allocations)
const CARV_FREQ_28 = [
  32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630,
  800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000,
];
const CARV_FREQ_24 = [
  40, 55, 75, 100, 135, 180, 240, 320, 420, 560, 750, 1000,
  1300, 1700, 2200, 2900, 3800, 5000, 6500, 8400, 10800, 13000, 15000, 17500,
];
const CARV_FREQ_16 = [
  40, 63, 100, 160, 250, 400, 630, 1000, 1500, 2200, 3200, 4600, 6500, 9200, 12500, 16000,
];
const CARV_FREQ_13 = [
  50, 80, 125, 200, 315, 500, 800, 1250, 2000, 3150, 5000, 8000, 12500,
];
const CARV_FREQ_7 = [50, 125, 300, 800, 2000, 4000, 12000];

const CARV_CL9_LABELS = ['60', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
const CARV_CL9_TO_5 = [0, 0, 1, 1, 2, 3, 3, 4, 4];

const CARV_EQ7_LABELS = ['50', '125', '315', '750', '2.2k', '6k', '16k'];
const CARV_IVA7_LABELS = ['60', '150', '400', '1k', '2.5k', '6.3k', '16k'];
const CARV_JVC7_LABELS = ['60', '150', '400', '1k', '2.4k', '6k', '15k'];
const CARV_7_TO_5 = [0, 1, 1, 2, 3, 4, 4];

const CARV_DOLPHIN_MASK = [
  0b00001100000000,
  0b00011110000000,
  0b00111111100000,
  0b01111111111001,
  0b11111111111110,
  0b00001111111111,
  0b00000001110000,
  0b00000000000000,
];

const CARV_CAR_SILHOUETTE = [
  0b00001111111000,
  0b00011111111100,
  0b01111111111111,
  0b11111111111111,
  0b01100111111010,
];

const CARV_RAINBOW_COLS = [
  '#38bdf8', '#22d3ee', '#2dd4bf', '#34d399', '#4ade80', '#a3e635',
  '#facc15', '#fbbf24', '#fb923c', '#f87171', '#f472b6', '#c084fc',
];

const CARV_FIRE_COLS = [
  '#7c2d12', '#b91c1c', '#dc2626', '#ea580c', '#f97316', '#f59e0b',
  '#facc15', '#fde047', '#fef08a', '#ffffff',
];

const CARV_FISH_COLS = ['#f97316', '#38bdf8', '#facc15', '#ec4899', '#2dd4bf'];

/* ---------------- State Initialization & Reset ---------------- */
export function initCarVideoState(host) {
  host._spec28 = new Float32Array(28);
  host._peak28 = new Float32Array(28);
  host._spec24 = new Float32Array(24);
  host._peak24 = new Float32Array(24);
  host._spec13 = new Float32Array(13);
  host._peak13 = new Float32Array(13);
  host._spec9 = new Float32Array(9);
  host._peak9 = new Float32Array(9);

  // Kenwood eXcelon 3D waterfall hill history ring (6 depth rows x 16 bands)
  host._kwHills = Array.from({ length: 6 }, () => new Float32Array(16));
  host._kwHillAccum = 0;

  // Vacuum tube & analog VU damped ballistics
  host._vuL = 0;
  host._vuR = 0;
  host._vuPkL = 0;
  host._vuPkR = 0;

  // Interactive EQ arrays & rotary controls
  host._cl9Gains = new Float32Array([3.0, 2.0, -0.5, -1.5, 0.5, 1.5, 2.5, 3.5, 2.5]);
  host._clEqsGains = new Float32Array([4.5, 3.0, 0.5, -1.5, 1.0, 3.0, 2.0]);
  host._iva7Gains = new Float32Array([3.5, 2.0, -1.0, 0.0, 1.5, 3.0, 2.5]);
  host._jvc7Gains = new Float32Array([4.0, 2.5, 0.0, -1.0, 1.5, 3.5, 3.0]);

  host._tubeBass = 0.62;
  host._tubeTreble = 0.58;
  host._clSubVol = 0.68;
  host._clFader = 0.50;
  host._eclSub = 0.65;
  host._nakTone = 0.55;

  // Device interactive display states
  host.pioMovie = 0;   // 0: Dolphins, 1: F1 GP, 2: City Cruise, 3: Saturn Warp, 4: OEL EQ
  host.pioEqIdx = 0;
  host.pioLoud = true;
  host.pioHud = true;

  host.kwMode = 0;     // 0: 3D Waterfall Hills, 1: G-Force & Turbo, 2: Neon Skyline, 3: 16-Band RTA
  host.kwSysQ = 0;
  host.kwBoost = true;

  host.vrxMode = 0;    // 0: Synthwave Drift Video, 1: Liquid Plasma Scope, 2: 9-Band Touch EQ, 3: Gold VU Meters
  host.vrxTilt = 0;    // 0, 1, 2 display tilt steps
  host.vrxSelBand = 2;

  host.tubeWarmth = true;
  host.tubeSrs = true;

  host.jvcMode = 0;    // 0: Coral Reef Aquarium, 1: Tokyo Night Racer, 2: Molten Fire EQ, 3: 7-Band iEQ
  host.jvcBbe = true;
  host.jvcSelBand = 1;

  host.eqsMode = 0;    // 0: 24-Band Dot RTA, 1: Dual Stereo Scope, 2: 3D Cyber Tunnel
  host.eclMode = 0;    // 0: Cabin Time-Alignment Wavefronts, 1: Lissajous + PEQ, 2: 28-Band Pro RTA
  host.eclIlm = 0;     // 0: Amber/Emerald, 1: Cobalt Ice, 2: Competition Ruby
  host.eclHarm = true;

  host.ivaTab = 0;     // 0: Imprint Wave Video, 1: Midnight Highway, 2: 7-Band Touch EQ, 3: Twin Blue VUs
  host.ivaMx = true;
  host.ivaSub = true;
  host.ivaSelBand = 1;

  host.nakMode = 0;    // 0: L/R Peak Bargraph + 12-Band RTA, 1: Twin Analog VUs, 2: Direct Scope + Correlometer
  host.nakIlm = 0;     // 0: Warm Amber, 1: Emerald Green
  host.nakDirect = false;
}

export function resetCarVideoState(host) {
  if (!host._spec28) return;
  host._spec28.fill(0); host._peak28.fill(0);
  host._spec24.fill(0); host._peak24.fill(0);
  host._spec13.fill(0); host._peak13.fill(0);
  host._spec9.fill(0);  host._peak9.fill(0);
  for (let r = 0; r < host._kwHills.length; r++) host._kwHills[r].fill(0);
  host._kwHillAccum = 0;
  host._vuL = 0;
  host._vuR = 0;
  host._vuPkL = 0;
  host._vuPkR = 0;
}

/* ---------------- Interaction Routing ---------------- */
export function handleCarVideoDrag(host, h, dy, u, db) {
  switch (h.action) {
    case 'vrxSlider':
      host.vrxSelBand = h.param;
      host._cl9Gains[h.param] = db;
      host.onAction?.('eqBand', { band: CARV_CL9_TO_5[h.param], db });
      return true;
    case 'eqsKnob':
      host._clEqsGains[h.param] = db;
      host.onAction?.('eqBand', { band: CARV_7_TO_5[h.param], db });
      return true;
    case 'ivaSlider':
      host.ivaSelBand = h.param;
      host._iva7Gains[h.param] = db;
      host.onAction?.('eqBand', { band: CARV_7_TO_5[h.param], db });
      return true;
    case 'jvcSlider':
      host.jvcSelBand = h.param;
      host._jvc7Gains[h.param] = db;
      host.onAction?.('eqBand', { band: CARV_7_TO_5[h.param], db });
      return true;
    case 'tubeBass':
      host._tubeBass = u;
      host.onAction?.('eqBand', { band: 0, db: Math.round((u - 0.5) * 20) / 2 });
      return true;
    case 'tubeTreble':
      host._tubeTreble = u;
      host.onAction?.('eqBand', { band: 4, db: Math.round((u - 0.5) * 20) / 2 });
      return true;
    case 'clSubVol':
      host._clSubVol = u;
      host.onAction?.('eqBand', { band: 0, db: Math.round((u - 0.5) * 24) / 2 });
      return true;
    case 'clFader':
      host._clFader = u;
      return true;
    case 'eclSub':
      host._eclSub = u;
      host.onAction?.('eqBand', { band: 0, db: Math.round((u - 0.5) * 24) / 2 });
      return true;
    case 'nakTone':
      host._nakTone = u;
      host.onAction?.('eqBand', { band: 4, db: Math.round((u - 0.5) * 16) / 2 });
      return true;
    default:
      return false;
  }
}

export function handleCarVideoAction(host, h) {
  switch (h.action) {
    case 'pioMovie':
      host.pioMovie = (host.pioMovie + 1) % 5;
      host.onAction?.('toast', `Pioneer OEL Movie: ${['Dolphin Pod', 'F1 Grand Prix', 'Cyber City Cruise', 'Saturn Starfield', '13-Band Precision RTA'][host.pioMovie]}`);
      return true;
    case 'pioEq': {
      host.pioEqIdx = (host.pioEqIdx + 1) % 5;
      const eqNames = ['POWERFUL', 'NATURAL', 'VOCAL', 'CUSTOM', 'SUPER BASS'];
      const presets = ['sonyClear', 'flat', 'vocal', 'warm', 'sub'];
      host.onAction?.('eqPreset', presets[host.pioEqIdx]);
      host.onAction?.('toast', `Pioneer EQ-EX: ${eqNames[host.pioEqIdx]}`);
      return true;
    }
    case 'pioLoud':
      host.pioLoud = !host.pioLoud;
      host.onAction?.('dbfb');
      return true;
    case 'pioHud':
      host.pioHud = !host.pioHud;
      return true;

    case 'kwMode':
      host.kwMode = (host.kwMode + 1) % 4;
      host.onAction?.('toast', `eXcelon G-Analyzer: ${['3D Mountain Ridge', 'Twin G-Force & Turbo', 'Neon City Skyline', '16-Band Studio RTA'][host.kwMode]}`);
      return true;
    case 'kwSysQ': {
      host.kwSysQ = (host.kwSysQ + 1) % 4;
      const presets = ['sonyClear', 'rock', 'vocal', 'sub'];
      host.onAction?.('eqPreset', presets[host.kwSysQ] || 'sonyClear');
      host.onAction?.('toast', `Kenwood System Q-EX: ${['USER', 'ROCK', 'VOCAL', 'POPS'][host.kwSysQ]}`);
      return true;
    }
    case 'kwBoost':
      host.kwBoost = !host.kwBoost;
      host.onAction?.('dsee');
      return true;

    case 'vrxMode':
      host.vrxMode = (host.vrxMode + 1) % 4;
      host.onAction?.('toast', `Clarion 7" TFT: ${['Synthwave Midnight Drift', 'Liquid Plasma Scope', '9-Band Parametric EQ', 'Gold Analog VU Meters'][host.vrxMode]}`);
      return true;
    case 'vrxModeSet':
      host.vrxMode = h.param | 0;
      return true;
    case 'vrxTilt':
      host.vrxTilt = (host.vrxTilt + 1) % 3;
      host.onAction?.('toast', `Monitor Tilt Angle: ${['0° Flush', '+12° Cockpit', '+24° Bright View'][host.vrxTilt]}`);
      return true;

    case 'tubeWarmth':
      host.tubeWarmth = !host.tubeWarmth;
      host.onAction?.('toast', `12AX7 Tube Preamp Glow: ${host.tubeWarmth ? 'WARM BIAS ON' : 'BYPASS'}`);
      return true;
    case 'tubeSrs':
      host.tubeSrs = !host.tubeSrs;
      host.onAction?.('dsee');
      return true;

    case 'jvcMode':
      host.jvcMode = (host.jvcMode + 1) % 4;
      host.onAction?.('toast', `PICT 256-Color Movie: ${['Coral Reef Aquarium', 'Tokyo Night Racer', 'Molten Fire EQ', '7-Band JVC iEQ'][host.jvcMode]}`);
      return true;
    case 'jvcBbe':
      host.jvcBbe = !host.jvcBbe;
      host.onAction?.('dsee');
      return true;

    case 'eqsMode':
      host.eqsMode = (host.eqsMode + 1) % 3;
      host.onAction?.('toast', `Clarion Dual-DIN Screen: ${['24-Band Studio RTA', 'Dual Waveform + Peaks', '3D Cyber Tunnel'][host.eqsMode]}`);
      return true;
    case 'eqsReset':
      host._clEqsGains.fill(0);
      host.onAction?.('eqPreset', 'flat');
      host.onAction?.('toast', '7-Band EQS Flat');
      return true;

    case 'eclMode':
      host.eclMode = (host.eclMode + 1) % 3;
      host.onAction?.('toast', `Eclipse Pro DSP: ${['Time-Align Acoustic Cabin', 'Lissajous Phase + PEQ', '28-Band Pro Spectrum'][host.eclMode]}`);
      return true;
    case 'eclIlm':
      host.eclIlm = (host.eclIlm + 1) % 3;
      host.onAction?.('toast', `Eclipse Illumination: ${['Amber & Emerald', 'Ice Cobalt', 'Competition Ruby'][host.eclIlm]}`);
      return true;
    case 'eclHarm':
      host.eclHarm = !host.eclHarm;
      host.onAction?.('dsee');
      return true;

    case 'ivaTab':
      host.ivaTab = h.param !== undefined ? (h.param | 0) : ((host.ivaTab + 1) % 4);
      host.onAction?.('toast', `Alpine IVA-W505: ${['Imprint Wave Video', 'Night Highway Video', '7-Band Touch EQ', 'Blue-Glass Power Meters'][host.ivaTab]}`);
      return true;
    case 'ivaMx':
      host.ivaMx = !host.ivaMx;
      host.onAction?.('dsee');
      return true;
    case 'ivaSub':
      host.ivaSub = !host.ivaSub;
      host.onAction?.('dbfb');
      return true;

    case 'nakMode':
      host.nakMode = (host.nakMode + 1) % 3;
      host.onAction?.('toast', `Nakamichi CD-700II: ${['Peak Bargraph + 12-Band RTA', 'Warm Analog Twin VU', 'Direct Scope + Correlometer'][host.nakMode]}`);
      return true;
    case 'nakIlm':
      host.nakIlm = host.nakIlm === 0 ? 1 : 0;
      host.onAction?.('toast', `Nakamichi Illumination: ${host.nakIlm === 0 ? 'Warm Amber' : 'Classic Green'}`);
      return true;
    case 'nakDirect':
      host.nakDirect = !host.nakDirect;
      if (host.nakDirect) host.onAction?.('eqPreset', 'flat');
      host.onAction?.('toast', `Pure Direct: ${host.nakDirect ? 'ACTIVE' : 'OFF'}`);
      return true;

    default:
      return false;
  }
}

export function handleCarVideoDoubleClick(host, h) {
  if (h.action === 'vrxSlider') {
    host._cl9Gains[h.param] = 0;
    host.onAction?.('eqBand', { band: CARV_CL9_TO_5[h.param], db: 0 });
    return true;
  }
  if (h.action === 'eqsKnob') {
    host._clEqsGains[h.param] = 0;
    host.onAction?.('eqBand', { band: CARV_7_TO_5[h.param], db: 0 });
    return true;
  }
  if (h.action === 'ivaSlider') {
    host._iva7Gains[h.param] = 0;
    host.onAction?.('eqBand', { band: CARV_7_TO_5[h.param], db: 0 });
    return true;
  }
  if (h.action === 'jvcSlider') {
    host._jvc7Gains[h.param] = 0;
    host.onAction?.('eqBand', { band: CARV_7_TO_5[h.param], db: 0 });
    return true;
  }
  return false;
}

export function handleCarVideoWheel(host, h, step) {
  if (h.action === 'vrxSlider') {
    const nv = Math.max(-12, Math.min(12, host._cl9Gains[h.param] + step));
    host._cl9Gains[h.param] = nv;
    host.onAction?.('eqBand', { band: CARV_CL9_TO_5[h.param], db: nv });
    return true;
  }
  if (h.action === 'eqsKnob') {
    const nv = Math.max(-12, Math.min(12, host._clEqsGains[h.param] + step));
    host._clEqsGains[h.param] = nv;
    host.onAction?.('eqBand', { band: CARV_7_TO_5[h.param], db: nv });
    return true;
  }
  if (h.action === 'ivaSlider') {
    const nv = Math.max(-12, Math.min(12, host._iva7Gains[h.param] + step));
    host._iva7Gains[h.param] = nv;
    host.onAction?.('eqBand', { band: CARV_7_TO_5[h.param], db: nv });
    return true;
  }
  if (h.action === 'jvcSlider') {
    const nv = Math.max(-12, Math.min(12, host._jvc7Gains[h.param] + step));
    host._jvc7Gains[h.param] = nv;
    host.onAction?.('eqBand', { band: CARV_7_TO_5[h.param], db: nv });
    return true;
  }
  return false;
}

/* ---------------- Master Dispatch ---------------- */
export function renderCarVideoDeck(host, ctx, w, h, mode, data, eqGains) {
  switch (mode) {
    case 'car-pioneer-oel':     _drawPioneerOEL(host, ctx, w, h, data); break;
    case 'car-kenwood-kdc':     _drawKenwoodKDC(host, ctx, w, h, data); break;
    case 'car-clarion-vrx':     _drawClarionVRX(host, ctx, w, h, data); break;
    case 'car-panasonic-tube':  _drawPanasonicTube(host, ctx, w, h, data); break;
    case 'car-jvc-kameleon':    _drawJvcKameleon(host, ctx, w, h, data); break;
    case 'car-clarion-eqs':     _drawClarionEQS(host, ctx, w, h, data); break;
    case 'car-eclipse-dsp':     _drawEclipseDSP(host, ctx, w, h, data, eqGains); break;
    case 'car-alpine-iva':      _drawAlpineIVA(host, ctx, w, h, data); break;
    case 'car-nakamichi-cd700': _drawNakamichiCD700(host, ctx, w, h, data); break;
    default:                    _drawPioneerOEL(host, ctx, w, h, data); break;
  }
}

/* ---------------- Shared Helpers (Zero shadowBlur, Zero Per-Frame Allocations) ---------------- */
function _updateDampedVU(host, data) {
  const silent = !data || (data.rmsLin || 0) <= 0.00012;
  if (silent) {
    const decay = Math.exp(-host._dt * 28);
    host._vuL *= decay;
    host._vuR *= decay;
    host._vuPkL *= decay;
    host._vuPkR *= decay;
    if (host._vuL < 0.0015) host._vuL = 0;
    if (host._vuR < 0.0015) host._vuR = 0;
    if (host._vuPkL < 0.0015) host._vuPkL = 0;
    if (host._vuPkR < 0.0015) host._vuPkR = 0;
    return;
  }
  const lTgt = Math.min(1, Math.pow(data.rmsL ?? data.rmsLin ?? 0, 0.50) * 1.62);
  const rTgt = Math.min(1, Math.pow(data.rmsR ?? data.rmsLin ?? 0, 0.50) * 1.62);
  const att = 1 - Math.exp(-host._dt * 32);
  const rel = 1 - Math.exp(-host._dt * 14);
  host._vuL += (lTgt - host._vuL) * (lTgt > host._vuL ? att : rel);
  host._vuR += (rTgt - host._vuR) * (rTgt > host._vuR ? att : rel);
  host._vuPkL = Math.max(host._vuL, host._vuPkL - host._dt * 0.42);
  host._vuPkR = Math.max(host._vuR, host._vuPkR - host._dt * 0.42);
}

function _drawAnalogVuPod(host, ctx, cx, cy, r, val, pkVal, chLabel, opts = {}) {
  const faceBg = opts.faceBg || '#fef3c7';
  const warmGlow = opts.warmGlow || 'rgba(255, 198, 105, 0.42)';
  const scaleCol = opts.scaleCol || '#1f2937';
  const redCol = opts.redCol || '#dc2626';
  const needleCol = opts.needleCol || '#0f172a';
  const bezelCol = opts.bezelCol || '#1e293b';

  // Outer machined bezel ring
  ctx.fillStyle = bezelCol;
  ctx.beginPath(); ctx.arc(cx, cy, r + 6, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = opts.rimCol || 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(cx, cy, r + 5.5, 0, Math.PI * 2); ctx.stroke();

  // Warm backlit dial face
  ctx.fillStyle = host._rgrad(ctx, `vupod:${cx | 0}:${cy | 0}:${r | 0}:${faceBg}`, cx, cy - r * 0.35, r * 0.1, cx, cy, r, [
    0, warmGlow === 'blue' ? '#1e40af' : '#fffbeb',
    0.68, faceBg,
    1, warmGlow === 'blue' ? '#091430' : '#d99a4e',
  ]);
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();

  // Scale arc (-20 to +3 dB) concentric with needle pivot & ticks
  const a0 = Math.PI * 1.18, a1 = Math.PI * 1.82;
  const a0db = a0 + 0.72 * (a1 - a0);
  const pivY = cy + r * 0.44;
  const arcR = r * 0.96;
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = scaleCol;
  ctx.beginPath(); ctx.arc(cx, pivY, arcR * 0.84, a0, a0db); ctx.stroke();
  ctx.strokeStyle = redCol;
  ctx.beginPath(); ctx.arc(cx, pivY, arcR * 0.84, a0db, a1); ctx.stroke();

  const ticks = [-20, -10, -7, -5, -3, 0, 1, 2, 3];
  ctx.font = `700 ${Math.max(6.5, r * 0.13)}px ${CARV_FONT_MONO}`;
  ctx.textAlign = 'center';
  for (let i = 0; i < ticks.length; i++) {
    const u = i / (ticks.length - 1);
    const ang = a0 + u * (a1 - a0);
    const isRed = ticks[i] >= 0;
    ctx.strokeStyle = isRed ? redCol : scaleCol;
    ctx.lineWidth = (i === 0 || i === 5 || i === 8) ? 1.8 : 1.1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * (arcR * 0.84), pivY + Math.sin(ang) * (arcR * 0.84));
    ctx.lineTo(cx + Math.cos(ang) * (arcR * 0.95), pivY + Math.sin(ang) * (arcR * 0.95));
    ctx.stroke();
    if (i === 0 || i === 1 || i === 3 || i === 5 || i === 8) {
      ctx.fillStyle = isRed ? redCol : scaleCol;
      ctx.fillText(ticks[i] > 0 ? `+${ticks[i]}` : `${ticks[i]}`, cx + Math.cos(ang) * (arcR * 0.68), pivY + Math.sin(ang) * (arcR * 0.68) + 3);
    }
  }

  ctx.font = `800 ${Math.max(7.5, r * 0.16)}px ${CARV_FONT_UI}`;
  ctx.fillStyle = scaleCol;
  ctx.fillText('VU', cx, cy + r * 0.04);
  if (chLabel) {
    ctx.font = `700 ${Math.max(6.5, r * 0.12)}px ${CARV_FONT_MONO}`;
    ctx.fillStyle = opts.subTextCol || scaleCol;
    ctx.fillText(chLabel, cx, cy + r * 0.22);
  }

  // Peak ghost trace + damped needle
  if (pkVal > 0.015) {
    const pkAng = a0 + Math.min(1, pkVal) * (a1 - a0);
    ctx.strokeStyle = redCol;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(pkAng) * (arcR * 0.76), pivY + Math.sin(pkAng) * (arcR * 0.76));
    ctx.lineTo(cx + Math.cos(pkAng) * (arcR * 0.93), pivY + Math.sin(pkAng) * (arcR * 0.93));
    ctx.stroke();
  }

  const nAng = a0 + Math.min(1, val) * (a1 - a0);
  // Subtle needle shadow
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(cx + 2, pivY + 2);
  ctx.lineTo(cx + 2 + Math.cos(nAng) * (arcR * 0.90), pivY + 2 + Math.sin(nAng) * (arcR * 0.90));
  ctx.stroke();

  ctx.strokeStyle = needleCol;
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.moveTo(cx, pivY);
  ctx.lineTo(cx + Math.cos(nAng) * (arcR * 0.90), pivY + Math.sin(nAng) * (arcR * 0.90));
  ctx.stroke();

  // Molded lower jewel pivot cap
  ctx.fillStyle = '#111827';
  ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 0.16, Math.PI * 0.84); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 1.1;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
}

function _drawBolt(ctx, x, y, r = 5) {
  ctx.fillStyle = '#0f131a';
  ctx.beginPath(); ctx.arc(x, y, r + 1.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#9ca3af';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#374151';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x - r * 0.55, y - r * 0.35);
  ctx.lineTo(x + r * 0.55, y + r * 0.35);
  ctx.stroke();
}

function _drawDotMaskSprite(ctx, maskRows, bits, x, y, px, step, topCol, bodyCol) {
  for (let r = 0; r < maskRows.length; r++) {
    const row = maskRows[r];
    ctx.fillStyle = r < 2 ? topCol : bodyCol;
    for (let c = 0; c < bits; c++) {
      if ((row >> (bits - 1 - c)) & 1) {
        ctx.fillRect(x + c * step, y + r * step, px, px);
      }
    }
  }
}

function _cleanDotTitle(str, maxLen = 14) {
  const s = String(str || 'SONORA').toUpperCase().split('·')[0].trim();
  return s.replace(/[^A-Z0-9 :/+-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen) || 'SONORA';
}

/* ========================================================================
   1. PIONEER PREMIER DEH-P8600MP — DOT-MATRIX OEL ANIMATED MOVIE DECK
   ======================================================================== */
function _drawPioneerOEL(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARV_FREQ_13, host._spec13, host._peak13, 13);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1100, 346, 'dash');
  host._drawDinBezel(ctx, rx, ry, rw, rh, 'silver', 10);

  const ac = host.accentColor;
  const oelMain = ac ? ac.hex : '#72f2ff';
  const oelDeep = '#0284c7';
  const ringCol = ac ? ac.hex : '#38bdf8';

  // Top satin trim with CD slot positioned clear of PREMIER legend
  ctx.fillStyle = '#07090d';
  ctx.fillRect(rx + 410, ry + 11, rw - 630, 6);
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(rx + 410, ry + 17, rw - 630, 1);

  const pW = drawHardwareEmblem(ctx, 'PIONEER', rx + 24, ry + 28, 12, { align: 'left', finish: 'obsidian' }) || 76;
  ctx.font = `700 9px ${CARV_FONT_MONO}`; ctx.fillStyle = '#334155'; ctx.textAlign = 'left';
  ctx.fillText('PREMIER  DEH-P8600MP // OEL ORGANIC EL', rx + 24 + Math.ceil(pW) + 12, ry + 27);
  ctx.textAlign = 'right';
  ctx.fillText('MOSFET 50Wx4', rx + rw - 24, ry + 27);

  // Left Ice-Cyan Illuminated Rotary Commander Dial + eject/src keys
  host._drawCarBtn(ctx, rx + 24, ry + 56, 48, 22, 'SRC', { fontSize: 8.5, textCol: oelMain, action: 'pioMovie' });
  host._drawCarBtn(ctx, rx + 24, ry + 258, 48, 22, 'BAND', { fontSize: 8, textCol: '#cbd5e1', action: 'eqPreset', param: 'sonyClear' });
  host._drawCarKnob(ctx, rx + 114, ry + 162, 46, host.volume, {
    haloCol: ringCol, haloGlow: ac ? ac.rgba24 : 'rgba(56,189,248,0.24)', action: 'volKnob',
  });
  ctx.font = `700 8px ${CARV_FONT_MONO}`; ctx.fillStyle = '#0f172a'; ctx.textAlign = 'center';
  ctx.fillText(`VOL ${Math.round(host.volume * 62)}`, rx + 114, ry + 230);

  // Right Diamond 4-Way Multi-Control + PLAY / DISP / ENTERTAINMENT keys
  const dCx = rx + rw - 92, dCy = ry + 150;
  ctx.fillStyle = '#141820';
  ctx.beginPath(); ctx.arc(dCx, dCy, 52, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = oelMain; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(dCx, dCy, 50, 0, Math.PI * 2); ctx.stroke();
  host._drawCarBtn(ctx, dCx - 22, dCy - 42, 44, 20, 'UP', { fontSize: 7.5, textCol: oelMain, action: 'volUp', rad: 4 });
  host._drawCarBtn(ctx, dCx - 22, dCy + 22, 44, 20, 'DN', { fontSize: 7.5, textCol: oelMain, action: 'volDown', rad: 4 });
  host._drawCarBtn(ctx, dCx - 44, dCy - 12, 24, 24, '<', { fontSize: 11, textCol: oelMain, action: 'prevPreset', rad: 4 });
  host._drawCarBtn(ctx, dCx + 20, dCy - 12, 24, 24, '>', { fontSize: 11, textCol: oelMain, action: 'nextPreset', rad: 4 });
  host._drawCarBtn(ctx, dCx - 16, dCy - 16, 32, 32, host._isPlaying ? 'II' : 'ENT', { fontSize: 8.5, textCol: '#ffffff', litBar: oelMain, action: 'playPause', rad: 16 });

  // Lower Brushed-Metal Key Strip (EQ-EX, LOUD, DISP, ENT MOVIE, 1-6)
  const bY = ry + rh - 42;
  host._drawCarBtn(ctx, rx + 216, bY, 92, 24, 'ENTERTAINMENT', { fontSize: 7.5, textCol: oelMain, litBar: oelMain, action: 'pioMovie' });
  host._drawCarBtn(ctx, rx + 318, bY, 64, 24, 'EQ-EX', { fontSize: 8, textCol: '#fde047', action: 'pioEq' });
  host._drawCarBtn(ctx, rx + 392, bY, 58, 24, host.pioLoud ? 'LOUD*' : 'LOUD', { fontSize: 8, textCol: host.pioLoud ? '#4ef288' : '#94a3b8', action: 'pioLoud' });
  host._drawCarBtn(ctx, rx + 460, bY, 54, 24, 'DISP', { fontSize: 8, textCol: '#e2e8f0', action: 'pioHud' });
  for (let p = 0; p < 6; p++) {
    host._drawCarBtn(ctx, rx + 528 + p * 60, bY, 52, 24, `${p + 1}`, {
      fontSize: 9, textCol: (p === host.pioMovie) ? '#ffffff' : oelMain,
      litBar: (p === host.pioMovie) ? oelMain : null, action: 'pioMovie',
    });
  }

  // Deep Organic EL (OEL) Smoked Glass Aperture
  const ox = rx + 214, oy = ry + 36, ow = rw - 384, oh = 248;
  host._addHit(ox, oy, ow, oh, 'pioMovie');
  host._beginCarLens(ctx, ox, oy, ow, oh, '#02070e', 10);

  // Subtle high-contrast OEL pixel matrix raster mask
  ctx.fillStyle = 'rgba(114, 242, 255, 0.045)';
  for (let gy = oy + 8; gy < oy + oh - 8; gy += 6) {
    ctx.fillRect(ox + 6, gy, ow - 12, 1.2);
  }

  const m = host.pioMovie;
  if (m === 0) {
    // OEL Mode 0: Three Animated Leaping Dolphins + Shimmering Starfield + Audio Sea Waves
    const hdr = `TRK 04   ${_cleanDotTitle(host._trackTitle, 14)}`;
    host._drawDotText(ctx, hdr, ox + 16, oy + 12, 2.3, 0.7, oelMain, 'rgba(114,242,255,0.18)');
    host._drawDotText(ctx, '02:48', ox + ow - 110, oy + 12, 2.3, 0.7, '#ffffff');

    // Crescent OEL Pixel Moon + Shimmer Star twinkles
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(ox + ow - 64, oy + 62, 16, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#02070e';
    ctx.beginPath(); ctx.arc(ox + ow - 57, oy + 58, 14, 0, Math.PI * 2); ctx.fill();

    for (let s = 0; s < 14; s++) {
      const sx = ox + 26 + ((s * 53) % (ow - 120));
      const sy = oy + 42 + ((s * 29) % 48);
      const sz = ((s + ((host._time * 3.5) | 0)) % 3 === 0) ? 4 : 2.2;
      ctx.fillStyle = sz > 3 ? '#ffffff' : oelDeep;
      ctx.fillRect(sx, sy, sz, sz);
    }
    // Pod of 3 jumping dolphins with surface splash droplets
    for (let d = 0; d < 3; d++) {
      const ph = (host._time * 0.45 + d * 0.31) % 1;
      const dx = ox + 38 + ph * (ow - 140);
      const dy = oy + 132 - Math.sin(ph * Math.PI) * (70 + host._bass * 26) - (d === 1 ? 16 : 0);
      _drawDotMaskSprite(ctx, CARV_DOLPHIN_MASK, 14, dx, dy, 4.2, 5.2, '#ffffff', oelMain);
      if (ph < 0.16 || ph > 0.84) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(dx - 8, oy + oh - 72, 4, 4);
        ctx.fillRect(dx + 64, oy + oh - 78, 4, 4);
      }
    }
    // Rolling 24-column pixel ocean waves
    const cw = (ow - 28) / 24;
    for (let i = 0; i < 24; i++) {
      const sp = host._spec13[Math.min(12, (i >> 1))];
      const wh = 10 + sp * 46 + (host._energy > 0.01 ? Math.sin(i * 0.55 + host._time * 4.5) * (4 + host._energy * 12) : 0);
      const rowsLit = Math.round(wh / 5);
      const bx = ox + 14 + i * cw;
      for (let r = 0; r < rowsLit; r++) {
        ctx.fillStyle = r >= rowsLit - 1 ? '#ffffff' : (r >= rowsLit - 3 ? oelMain : oelDeep);
        ctx.fillRect(bx, oy + oh - 36 - r * 5, cw - 3, 3.6);
      }
    }
  } else if (m === 1) {
    // OEL Mode 1: F1 Grand Prix Perspective Track + Checkered Arch + Audio RPM Arc Tachometer
    const gear = 1 + Math.min(5, Math.floor(host._bass * 6));
    host._drawDotText(ctx, `GP MONACO  GEAR ${gear}`, ox + 16, oy + 12, 2.3, 0.7, oelMain);
    const vCx = ox + ow * 0.5, vCy = oy + 78;
    const roadTurn = Math.sin(host._time * 0.9) * (35 + host._mid * 30);
    ctx.strokeStyle = oelDeep; ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(vCx + roadTurn - 14, vCy); ctx.lineTo(ox + 28, oy + oh - 34);
    ctx.moveTo(vCx + roadTurn + 14, vCy); ctx.lineTo(ox + ow - 28, oy + oh - 34);
    ctx.stroke();

    for (let k = 0; k < 7; k++) {
      const u = (k / 7 + host._time * (0.45 + host._energy * 1.4)) % 1;
      const zY = vCy + (u * u) * (oh - 116);
      const curTurn = roadTurn * (1 - u);
      const halfW = 14 + u * (ow * 0.42);
      ctx.fillStyle = u > 0.5 ? '#ffffff' : oelMain;
      ctx.fillRect(vCx + curTurn - halfW, zY, 10, 3);
      ctx.fillRect(vCx + curTurn + halfW - 10, zY, 10, 3);
      if ((k & 1) === 0) ctx.fillRect(vCx + curTurn - 3, zY, 6, 4 + u * 6);
    }
    // Checkered Overhead Pylon Banner pulsing toward viewer
    const bannerU = (host._time * (0.45 + host._energy * 1.1)) % 1;
    const bSpan = 36 + bannerU * (ow * 0.76);
    const bY = vCy - 8 - bannerU * 26;
    ctx.fillStyle = '#ffffff';
    for (let cx2 = 0; cx2 < 8; cx2 += 2) {
      ctx.fillRect(vCx - bSpan * 0.5 + cx2 * (bSpan / 8), bY, bSpan / 8, 4);
    }
    // Top-right Curved OEL Digital RPM Tachometer Arc
    const tCx = ox + ow - 64, tCy = oy + 58, tR = 30;
    ctx.strokeStyle = 'rgba(114,242,255,0.22)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(tCx, tCy, tR, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke();
    ctx.strokeStyle = oelMain;
    ctx.beginPath(); ctx.arc(tCx, tCy, tR, Math.PI * 0.75, Math.PI * (0.75 + Math.min(1, host._bass * 1.1) * 1.5)); ctx.stroke();
    ctx.font = `700 8px ${CARV_FONT_MONO}`; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
    ctx.fillText(`${Math.round(1200 + host._bass * 10800)}`, tCx, tCy + 4);
    // Lead pixel race car
    _drawDotMaskSprite(ctx, CARV_CAR_SILHOUETTE, 14, ox + ow * 0.5 - 42, oy + oh - 76, 4.8, 6.0, '#ffffff', oelMain);
  } else if (m === 2) {
    // OEL Mode 2: Cyber City Skyline driven by 13-band spectrum + Cruising Coupe
    host._drawDotText(ctx, 'CYBER CITY CRUISER', ox + 16, oy + 12, 2.3, 0.7, oelMain);
    const bW = (ow - 48) / 13;
    for (let b = 0; b < 13; b++) {
      const th = 22 + host._spec13[b] * 92 + (b % 3) * 14;
      const bx = ox + 24 + b * bW;
      const by = oy + oh - 74 - th;
      ctx.fillStyle = oelDeep;
      ctx.fillRect(bx + 2, by, bW - 6, th);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(bx + 2, by, bW - 6, 3);
      ctx.fillStyle = oelMain;
      for (let wr = by + 10; wr < oy + oh - 82; wr += 12) {
        ctx.fillRect(bx + 6, wr, 4, 4);
        ctx.fillRect(bx + bW - 14, wr, 4, 4);
      }
    }
    ctx.fillStyle = oelMain; ctx.fillRect(ox + 16, oy + oh - 72, ow - 32, 3);
    const carX = ox + 40 + ((host._time * 120) % (ow - 140));
    _drawDotMaskSprite(ctx, CARV_CAR_SILHOUETTE, 14, carX, oy + oh - 66, 3.8, 4.8, '#ffffff', oelMain);
  } else if (m === 3) {
    // OEL Mode 3: 3D Rotating Wireframe Saturn + Audio Starfield Warp
    host._drawDotText(ctx, 'OEL DEEP SPACE WARP', ox + 16, oy + 12, 2.3, 0.7, '#ffffff');
    const cX = ox + ow * 0.5, cY = oy + oh * 0.48;
    const radP = 32 + host._bass * 18;
    ctx.strokeStyle = oelMain; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(cX, cY, radP, 0, Math.PI * 2); ctx.stroke();
    ctx.save();
    ctx.translate(cX, cY);
    ctx.rotate(-0.28 + Math.sin(host._time * 0.7) * 0.14);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 0, radP * 2.15, radP * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * Math.PI * 2 + host._time * 0.4;
      const dist = ((i * 37 + host._time * (70 + host._energy * 240)) % (ow * 0.44));
      const sx = cX + Math.cos(ang) * dist;
      const sy = cY + Math.sin(ang) * dist * 0.58;
      if (sx > ox + 10 && sx < ox + ow - 10 && sy > oy + 34 && sy < oy + oh - 34) {
        ctx.fillStyle = i % 3 === 0 ? '#ffffff' : oelMain;
        ctx.fillRect(sx, sy, 3.5, 3.5);
      }
    }
  } else {
    // OEL Mode 4: Crisp 13-Band Dot-Matrix Precision OEL Analyzer + Peaks
    host._drawDotText(ctx, `RTA-13  ${host._trackTitle.slice(0, 14)}`, ox + 16, oy + 12, 2.3, 0.7, oelMain);
    const spW = ow - 44, bw = spW / 13, spH = oh - 76;
    for (let b = 0; b < 13; b++) {
      const val = host._spec13[b];
      const pk = Math.min(13, Math.round(host._peak13[b] * 14));
      const lit = Math.round(val * 14);
      const bx = ox + 22 + b * bw;
      for (let r = 0; r < 14; r++) {
        const on = r < lit || (r === pk && host._peak13[b] > 0.02);
        const py = oy + oh - 32 - (r + 1) * (spH / 14);
        ctx.fillStyle = !on ? 'rgba(114,242,255,0.08)' : (r === pk ? '#ffffff' : (r >= 9 ? '#e0f2fe' : oelMain));
        ctx.fillRect(bx + 2, py, bw - 6, (spH / 14) - 2);
      }
    }
  }

  // Optional bottom status pill inside glass
  if (host.pioHud) {
    ctx.fillStyle = 'rgba(2, 16, 30, 0.85)';
    ctx.fillRect(ox + 10, oy + oh - 26, ow - 20, 20);
    ctx.font = `700 8.5px ${CARV_FONT_MONO}`; ctx.fillStyle = oelMain; ctx.textAlign = 'left';
    ctx.fillText(`EQ-EX: ${['PWR', 'NAT', 'VOC', 'CUST', 'SBASS'][host.pioEqIdx]}`, ox + 18, oy + oh - 12);
    ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff';
    ctx.fillText(`OEL MOVIE ${m + 1}/5  [CLICK SCREEN TO CYCLE]`, ox + ow * 0.5, oy + oh - 12);
    ctx.textAlign = 'right'; ctx.fillStyle = host.pioLoud ? '#4ef288' : '#64748b';
    ctx.fillText(host.pioLoud ? 'LOUDNESS ON' : 'DIRECT', ox + ow - 18, oy + oh - 12);
  }
  host._finishCarLens(ctx, ox, oy, ow, oh, 10, 0.075);
  host._endCarStage(ctx);
}

/* ========================================================================
   2. KENWOOD EXCELON KDC-X969 — 64-COLOR G-ANALYZER WATERFALL DECK
   ======================================================================== */
function _drawKenwoodKDC(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARV_FREQ_16, host._spec16, host._peak16, 16);

  // Update 6-row 3D perspective waterfall buffer (decays monotonically on silence)
  const silent = !data || (data.rmsLin || 0) <= 0.00025;
  if (silent) {
    const dec = Math.exp(-host._dt * 28);
    for (let row = 0; row < 6; row++) {
      const rArr = host._kwHills[row];
      for (let c = 0; c < 16; c++) {
        rArr[c] *= dec;
        if (rArr[c] < 0.0015) rArr[c] = 0;
      }
    }
  } else {
    host._kwHillAccum += host._dt;
    let needsSeed = true;
    for (let c = 0; c < 16; c++) {
      if (host._kwHills[2][c] > 0.002) { needsSeed = false; break; }
    }
    if (needsSeed) {
      for (let r = 1; r < 6; r++) {
        const sc = 1 - r * 0.11;
        for (let c = 0; c < 16; c++) {
          host._kwHills[r][c] = host._spec16[c] * sc;
        }
      }
    } else if (host._kwHillAccum >= 0.04) {
      host._kwHillAccum = 0;
      for (let r = 5; r > 0; r--) {
        host._kwHills[r].set(host._kwHills[r - 1]);
      }
    }
    host._kwHills[0].set(host._spec16);
  }

  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1100, 356, 'dash');
  host._drawDinBezel(ctx, rx, ry, rw, rh, 'gunmetal', 8);

  const ac = host.accentColor;
  const kwCyan = ac ? ac.hex : '#38bdf8';
  const kwGold = '#fbbf24';
  const kwRed = '#f43f5e';

  // Sculpted left chrome/crimson eXcelon trim wing & silver lower bezel strip
  ctx.fillStyle = host._lgrad(ctx, 'kwtrim:' + (ry | 0), rx, ry + rh - 44, rx, ry + rh, [
    0, '#475569', 0.45, '#94a3b8', 1, '#334155',
  ]);
  ctx.fillRect(rx + 18, ry + rh - 44, rw - 36, 36);
  ctx.fillStyle = '#e11d48';
  ctx.fillRect(rx + 18, ry + 42, 6, 164);

  const kW = drawHardwareEmblem(ctx, 'KENWOOD', rx + 36, ry + 30, 14, { align: 'left', finish: 'chrome' }) || 92;
  ctx.font = `700 10px ${CARV_FONT_MONO}`; ctx.fillStyle = '#fda4af'; ctx.textAlign = 'left';
  ctx.fillText('eXcelon  KDC-X969', rx + 36 + Math.ceil(kW) + 12, ry + 30);
  ctx.textAlign = 'right'; ctx.fillStyle = '#93c5fd';
  ctx.fillText('24-BIT DAC  //  64-COLOR G-ANALYZER', rx + rw - 32, ry + 30);

  // Left Jog/Rotary Dial & Action Keys
  host._drawCarKnob(ctx, rx + 96, ry + 148, 44, host.volume, {
    haloCol: kwCyan, haloGlow: 'rgba(56,189,248,0.22)', action: 'volKnob',
  });
  host._drawCarBtn(ctx, rx + 42, ry + 232, 108, 26, 'SYSTEM Q-EX', { fontSize: 8.5, textCol: kwGold, action: 'kwSysQ' });

  // Lower Chrome Presets & Action Keys
  const ky = ry + rh - 38;
  host._drawCarBtn(ctx, rx + 32, ky, 92, 24, 'G-ANALYZER', { fontSize: 8, textCol: kwCyan, litBar: kwCyan, action: 'kwMode' });
  host._drawCarBtn(ctx, rx + 134, ky, 72, 24, host.kwBoost ? 'B.BOOST' : 'FLAT', { fontSize: 8, textCol: host.kwBoost ? '#f43f5e' : '#94a3b8', action: 'kwBoost' });
  host._drawCarBtn(ctx, rx + 216, ky, 68, 24, host._isPlaying ? 'PAUSE' : 'PLAY', { fontSize: 8, textCol: '#ffffff', action: 'playPause' });
  for (let i = 0; i < 6; i++) {
    host._drawCarBtn(ctx, rx + 308 + i * 74, ky, 62, 24, `MEM ${i + 1}`, {
      fontSize: 8, textCol: '#e2e8f0', litBar: i === host.kwMode ? kwGold : null, action: 'kwMode',
    });
  }
  host._drawCarBtn(ctx, rx + rw - 118, ry + 54, 86, 26, 'DISP', { fontSize: 8.5, textCol: kwCyan, action: 'kwMode' });
  host._drawCarBtn(ctx, rx + rw - 118, ry + 94, 86, 26, 'DIM', { fontSize: 8.5, textCol: '#fbbf24', action: 'dimmer' });
  host._drawCarBtn(ctx, rx + rw - 118, ry + 134, 86, 44, 'NEXT', { fontSize: 9, textCol: '#ffffff', action: 'nextPreset' });
  host._drawCarBtn(ctx, rx + rw - 118, ry + 190, 86, 44, 'PREV', { fontSize: 9, textCol: '#ffffff', action: 'prevPreset' });

  // Vivid 64-Color Wide FL Display
  const fx = rx + 174, fy = ry + 42, fw = rw - 314, fh = 246;
  host._addHit(fx, fy, fw, fh, 'kwMode');
  host._beginCarLens(ctx, fx, fy, fw, fh, '#030812', 10);

  host._drawDotText(ctx, `CD  ${_cleanDotTitle(host._trackTitle, 14)}`, fx + 18, fy + 12, 2.2, 0.7, '#ffffff', 'rgba(255,255,255,0.18)');
  ctx.font = `700 8.5px ${CARV_FONT_MONO}`; ctx.fillStyle = kwGold; ctx.textAlign = 'right';
  ctx.fillText(`Q:${['USER', 'ROCK', 'VOCAL', 'POPS'][host.kwSysQ]}  ${host.kwBoost ? 'BASS+' : 'LIN'}`, fx + fw - 16, fy + 22);

  if (host.kwMode === 0) {
    // G-Analyzer Mode 0: 3D Perspective Waterfall Mountain Ridges + Wireframe Depth Ribs
    const horY = fy + 64, baseY = fy + fh - 26;
    for (let r = 5; r >= 0; r--) {
      const row = host._kwHills[r];
      const depth = r / 5;
      const yBase = baseY - depth * (baseY - horY - 12);
      const shrink = 1 - depth * 0.28;
      const rSpan = (fw - 52) * shrink;
      const rX0 = fx + fw * 0.5 - rSpan * 0.5;
      const stepX = rSpan / 15;
      const scaleH = (1 - depth * 0.36) * 116;

      if (r > 0) {
        const nextRow = host._kwHills[r - 1];
        const nDepth = (r - 1) / 5;
        const nYBase = baseY - nDepth * (baseY - horY - 12);
        const nShrink = 1 - nDepth * 0.28;
        const nSpan = (fw - 52) * nShrink;
        const nX0 = fx + fw * 0.5 - nSpan * 0.5;
        const nStep = nSpan / 15;
        const nScale = (1 - nDepth * 0.36) * 116;
        ctx.strokeStyle = 'rgba(147, 197, 253, 0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let c = 0; c < 16; c += 2) {
          ctx.moveTo(rX0 + c * stepX, yBase - row[c] * scaleH);
          ctx.lineTo(nX0 + c * nStep, nYBase - nextRow[c] * nScale);
        }
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.moveTo(rX0, yBase);
      for (let c = 0; c < 16; c++) {
        ctx.lineTo(rX0 + c * stepX, yBase - row[c] * scaleH);
      }
      ctx.lineTo(rX0 + rSpan, yBase);
      ctx.closePath();
      ctx.fillStyle = r === 0 ? 'rgba(14, 165, 233, 0.44)' : (r < 3 ? 'rgba(16, 185, 129, 0.28)' : 'rgba(244, 63, 94, 0.20)');
      ctx.fill();
      ctx.strokeStyle = r === 0 ? kwCyan : (r === 1 ? '#4ade80' : (r === 2 ? kwGold : (r < 5 ? '#f97316' : '#f43f5e')));
      ctx.lineWidth = r === 0 ? 2.6 : 1.7;
      ctx.beginPath();
      for (let c = 0; c < 16; c++) {
        const px2 = rX0 + c * stepX;
        const py2 = yBase - row[c] * scaleH;
        if (c === 0) ctx.moveTo(px2, py2); else ctx.lineTo(px2, py2);
      }
      ctx.stroke();
    }
  } else if (host.kwMode === 1) {
    // G-Analyzer Mode 1: Twin Cornering G-Force & Turbo Boost Gauges
    const g1x = fx + fw * 0.28, g2x = fx + fw * 0.72, gy = fy + fh * 0.54, gr = 62;
    for (let g = 0; g < 2; g++) {
      const gx = g === 0 ? g1x : g2x;
      const val = g === 0 ? host._bass : host._mid;
      ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(gx, gy, gr, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke();
      if (val > 0.01) {
        ctx.strokeStyle = g === 0 ? kwCyan : kwRed; ctx.lineWidth = 8;
        ctx.beginPath(); ctx.arc(gx, gy, gr, Math.PI * 0.75, Math.PI * 0.75 + val * Math.PI * 1.5); ctx.stroke();
      }
      const nAng = Math.PI * 0.75 + val * Math.PI * 1.5;
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.8;
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + Math.cos(nAng) * (gr - 10), gy + Math.sin(nAng) * (gr - 10)); ctx.stroke();
      ctx.font = `700 9px ${CARV_FONT_MONO}`; ctx.fillStyle = g === 0 ? kwCyan : kwGold; ctx.textAlign = 'center';
      ctx.fillText(g === 0 ? `BOOST ${(val * 1.6).toFixed(2)} BAR` : `LAT ${(val * 1.2).toFixed(2)} G`, gx, gy + 44);
    }
  } else if (host.kwMode === 2) {
    // G-Analyzer Mode 2: 16-Band Neon Skyline + Water Reflection
    const midY = fy + fh * 0.62, bw = (fw - 48) / 16;
    for (let b = 0; b < 16; b++) {
      const val = host._spec16[b];
      const bh = val * 96;
      const bx = fx + 24 + b * bw;
      ctx.fillStyle = CARV_RAINBOW_COLS[b % 12];
      ctx.fillRect(bx + 2, midY - bh, bw - 5, bh);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(bx + 2, midY - bh - 3, bw - 5, 2.5);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.fillRect(bx + 2, midY + 4, bw - 5, bh * 0.42);
    }
  } else {
    // G-Analyzer Mode 3: Multicolor 16-Band Studio VFD Bars + Peak Hold
    const bw = (fw - 44) / 16, spH = fh - 68;
    for (let b = 0; b < 16; b++) {
      const lit = Math.round(host._spec16[b] * 12);
      const pk = Math.min(11, Math.round(host._peak16[b] * 12));
      const bx = fx + 22 + b * bw;
      for (let r = 0; r < 12; r++) {
        const on = r < lit || (r === pk && host._peak16[b] > 0.02);
        const py = fy + fh - 26 - (r + 1) * (spH / 12);
        ctx.fillStyle = !on ? 'rgba(255,255,255,0.06)' : (r >= 9 ? kwRed : (r >= 6 ? kwGold : kwCyan));
        ctx.fillRect(bx + 2, py, bw - 5, (spH / 12) - 2.2);
      }
    }
  }
  host._finishCarLens(ctx, fx, fy, fw, fh, 10, 0.07);
  host._endCarStage(ctx);
}

/* ========================================================================
   3. CLARION VRX935VD — MOTORIZED FLIP-OUT 7" TFT VIDEO & 9-BAND EQ DECK
   ======================================================================== */
function _drawClarionVRX(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARV_FREQ_24, host._spec24, host._peak24, 24);
  _updateDampedVU(host, data);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1080, 620, 'dash');

  const ac = host.accentColor;
  const tftGlow = ac ? ac.hex : '#38bdf8';

  // Dual Steel Retraction Cantilever Arms linking lower 1-DIN unit to upper 7" flip-out monitor
  ctx.fillStyle = '#475569';
  ctx.fillRect(rx + 250, ry + 392, 34, 62);
  ctx.fillRect(rx + rw - 284, ry + 392, 34, 62);
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(rx + 254, ry + 392, 8, 62);
  ctx.fillRect(rx + rw - 280, ry + 392, 8, 62);

  // Upper Flip-Out 7" Widescreen Monitor Frame (shifts vertically slightly with Tilt)
  const tiltShift = host.vrxTilt === 1 ? -5 : host.vrxTilt === 2 ? -10 : 0;
  const mx = rx + 64, my = ry + 18 + tiltShift, mw = rw - 128, mh = 392;
  host._drawDinBezel(ctx, mx, my, mw, mh, 'silver', 12);

  drawHardwareEmblem(ctx, 'CLARION', mx + 26, my + 24, 11.5, { align: 'left', finish: 'obsidian' });
  ctx.font = `700 9px ${CARV_FONT_MONO}`; ctx.fillStyle = '#334155'; ctx.textAlign = 'right';
  ctx.fillText('VRX935VD // MOTORIZED 7" WIDE TFT MONITOR', mx + mw - 26, my + 24);

  // 7" TFT Active Glass Touchscreen Viewport
  const sx = mx + 24, sy = my + 34, sw = mw - 48, sh = mh - 86;
  // Register screen mode cycle first so interactive EQ sliders placed afterwards win on hit test
  host._addHit(sx, sy, sw, sh, 'vrxMode');
  host._beginCarLens(ctx, sx, sy, sw, sh, '#040814', 8);

  if (host.vrxMode === 0) {
    // Video 0: Synthwave Midnight Drift Highway + Glowing Mountain Horizon + Side Glass EQ Towers
    ctx.fillStyle = host._lgrad(ctx, 'vrxsky:' + (sy | 0), sx, sy, sx, sy + sh * 0.56, [
      0, '#040618', 0.55, '#1e1b4b', 1, '#be185d',
    ]);
    ctx.fillRect(sx, sy, sw, sh * 0.56);

    // Stripped Synth Sun pulsing on Bass
    const sunY = sy + sh * 0.42, sunR = 46 + host._bass * 14;
    ctx.fillStyle = host._lgrad(ctx, 'vrxsun:' + (sy | 0), sx, sy + sh * 0.25, sx, sy + sh * 0.56, [
      0, '#fef08a', 0.55, '#f97316', 1, '#ec4899',
    ]);
    ctx.beginPath(); ctx.arc(sx + sw * 0.5, sunY, sunR, Math.PI, 0); ctx.fill();
    for (let sl = 0; sl < 4; sl++) {
      ctx.fillStyle = '#1e1b4b';
      ctx.fillRect(sx + sw * 0.5 - sunR - 2, sunY - 8 - sl * 9, sunR * 2 + 4, 2.5);
    }

    // Horizon Floor & Rushing Cyan Highway Grid
    const horY = sy + sh * 0.55;
    ctx.fillStyle = '#030614'; ctx.fillRect(sx, horY, sw, sh - (horY - sy));
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.6;
    for (let l = -5; l <= 5; l++) {
      ctx.beginPath();
      ctx.moveTo(sx + sw * 0.5 + l * 16, horY);
      ctx.lineTo(sx + sw * 0.5 + l * 96, sy + sh);
      ctx.stroke();
    }
    for (let z = 0; z < 6; z++) {
      const u = (z / 6 + host._time * (0.45 + host._energy * 1.4)) % 1;
      const py2 = horY + (u * u) * (sh * 0.45);
      ctx.fillStyle = '#f472b6'; ctx.fillRect(sx, py2, sw, 2.2);
    }

    // Live Horizon Skyline Oscilloscope Trace
    const wPts = data?.waveMain;
    if (wPts && host._energy > 0.002) {
      ctx.strokeStyle = '#fef08a'; ctx.lineWidth = 2.0;
      ctx.beginPath();
      for (let i = 0; i < 64; i++) {
        const u = i / 63;
        const s = wPts[(u * (wPts.length - 1)) | 0];
        const hx = sx + 120 + u * (sw - 240);
        const hy = horY + s * 28 * host._energy;
        if (i === 0) ctx.moveTo(hx, hy); else ctx.lineTo(hx, hy);
      }
      ctx.stroke();
    }

    // Flanking Translucent Left/Right 8-Band EQ Wings + Crisp White Peak Caps
    for (let side = 0; side < 2; side++) {
      for (let b = 0; b < 8; b++) {
        const idx = side === 0 ? b : (16 + b);
        const bh = host._spec24[idx] * (sh * 0.78);
        const pk = host._peak24[idx] * (sh * 0.78);
        const bx = side === 0 ? (sx + 18 + b * 14) : (sx + sw - 128 + b * 14);
        ctx.fillStyle = side === 0 ? 'rgba(56,189,248,0.88)' : 'rgba(244,114,182,0.88)';
        ctx.fillRect(bx, sy + sh - 16 - bh, 11, bh);
        if (host._peak24[idx] > 0.015) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(bx, sy + sh - 19 - pk, 11, 2.6);
        }
      }
    }
  } else if (host.vrxMode === 1) {
    // Video 1: Radial Harmonic Mandala + Neon Lissajous + 24-Band Floor Spectrum
    const cx0 = sx + sw * 0.5, cy0 = sy + sh * 0.46;
    for (let k = 0; k < 24; k++) {
      const ang = (k / 24) * Math.PI * 2 + host._time * 0.35;
      const len = 36 + host._spec24[k] * 86;
      ctx.strokeStyle = CARV_RAINBOW_COLS[k % 12];
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(cx0 + Math.cos(ang) * 32, cy0 + Math.sin(ang) * 32);
      ctx.lineTo(cx0 + Math.cos(ang) * len, cy0 + Math.sin(ang) * len);
      ctx.stroke();
    }
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
    ctx.beginPath();
    const wPts = data?.waveMain;
    for (let i = 0; i < 64; i++) {
      const u = i / 63;
      const s = (!wPts || host._energy <= 0.001) ? 0 : wPts[(u * (wPts.length - 1)) | 0];
      const wx = sx + 28 + u * (sw - 56);
      const wy = sy + sh - 34 + s * 30 * host._energy;
      if (i === 0) ctx.moveTo(wx, wy); else ctx.lineTo(wx, wy);
    }
    ctx.stroke();
  } else if (host.vrxMode === 2) {
    // Video 2: Interactive 9-Band Touch Parametric EQ overlaid on 24-Band Color RTA
    const bw = (sw - 64) / 24;
    for (let b = 0; b < 24; b++) {
      const bh = host._spec24[b] * (sh - 78);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
      ctx.fillRect(sx + 32 + b * bw + 1, sy + sh - 32 - bh, bw - 3, bh);
    }
    const bandW = (sw - 80) / 9;
    const trkTop = sy + 44, trkBot = sy + sh - 46;
    // Draw connecting EQ spline
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let b = 0; b < 9; b++) {
      const gx = sx + 40 + (b + 0.5) * bandW;
      const gy = trkBot - ((host._cl9Gains[b] + 12) / 24) * (trkBot - trkTop);
      if (b === 0) ctx.moveTo(gx, gy); else ctx.lineTo(gx, gy);
    }
    ctx.stroke();
    // Interactive Vertical Faders
    for (let b = 0; b < 9; b++) {
      const gx = sx + 40 + (b + 0.5) * bandW;
      const norm = (host._cl9Gains[b] + 12) / 24;
      host._drawCarSlider(ctx, gx - 18, trkTop - 10, 36, (trkBot - trkTop) + 20, norm, {
        ledCol: host.vrxSelBand === b ? '#facc15' : '#38bdf8',
        ledGlow: host.vrxSelBand === b ? 'rgba(250,204,21,0.45)' : 'rgba(56,189,248,0.35)',
        action: 'vrxSlider', param: b,
      });
      ctx.font = `700 8.5px ${CARV_FONT_MONO}`; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
      ctx.fillText(CARV_CL9_LABELS[b], gx, sy + sh - 12);
    }
  } else {
    // Video 3: Twin Warm Gold-Amber Analog Power VU Meters inside 7" TFT
    _drawAnalogVuPod(host, ctx, sx + sw * 0.29, sy + sh * 0.54, 112, host._vuL, host._vuPkL, 'LEFT POWER', {
      faceBg: '#fde68a', warmGlow: 'amber', needleCol: '#dc2626', bezelCol: '#1e293b',
    });
    _drawAnalogVuPod(host, ctx, sx + sw * 0.71, sy + sh * 0.54, 112, host._vuR, host._vuPkR, 'RIGHT POWER', {
      faceBg: '#fde68a', warmGlow: 'amber', needleCol: '#dc2626', bezelCol: '#1e293b',
    });
  }

  // Top TFT Overlay Header Bar
  ctx.fillStyle = 'rgba(2, 6, 20, 0.72)';
  ctx.fillRect(sx, sy, sw, 26);
  ctx.font = `700 9.5px ${CARV_FONT_MONO}`; ctx.fillStyle = tftGlow; ctx.textAlign = 'left';
  ctx.fillText(`DVD/DSP  ${host._trackTitle.slice(0, 22)}`, sx + 14, sy + 17);
  ctx.textAlign = 'right'; ctx.fillStyle = '#fde047';
  ctx.fillText(`CH ${host.vrxMode + 1}/4  TILT ${['0', '+12', '+24'][host.vrxTilt]}°`, sx + sw - 14, sy + 17);

  host._finishCarLens(ctx, sx, sy, sw, sh, 8, host.vrxTilt * 0.025 + 0.05);

  // Monitor Chin Soft-Touch Tab Keys
  const cy = my + mh - 42;
  const vrxTabs = ['DRIFT VIDEO', 'PLASMA SCOPE', '9-BAND EQ', 'GOLD VU'];
  for (let t = 0; t < 4; t++) {
    host._drawCarBtn(ctx, sx + t * 150, cy, 138, 26, vrxTabs[t], {
      fontSize: 8.5, textCol: host.vrxMode === t ? '#ffffff' : tftGlow,
      litBar: host.vrxMode === t ? tftGlow : null, action: 'vrxModeSet', param: t,
    });
  }
  host._drawCarBtn(ctx, sx + sw - 260, cy, 120, 26, 'TILT ANGLE', { fontSize: 8.5, textCol: '#e2e8f0', action: 'vrxTilt' });
  host._drawCarBtn(ctx, sx + sw - 128, cy, 128, 26, 'EQ CURVE', { fontSize: 8.5, textCol: '#fde047', action: 'eqPreset', param: 'sonyClear' });

  // Lower 1-DIN Hideaway Chassis Base (Disc Slot + Cobalt Rotary Knob + Sub-Display)
  const bx = rx + 64, by = ry + 436, bw = rw - 128, bh = 166;
  host._drawDinBezel(ctx, bx, by, bw, bh, 'gunmetal', 8);

  host._drawCarKnob(ctx, bx + 78, by + bh * 0.5, 42, host.volume, {
    haloCol: tftGlow, haloGlow: 'rgba(56,189,248,0.28)', action: 'volKnob',
  });
  ctx.fillStyle = '#03060a'; ctx.fillRect(bx + 170, by + 26, bw - 340, 10);
  ctx.fillStyle = tftGlow; ctx.fillRect(bx + 170, by + 29, 28, 4);

  // Small blue sub-LCD on lower 1-DIN unit
  host._beginCarLens(ctx, bx + 170, by + 54, bw - 340, 82, '#020916', 6);
  host._drawDotText(ctx, `VRX935VD  VOL ${Math.round(host.volume * 100)}%`, bx + 190, by + 76, 2.5, 0.8, tftGlow);
  host._drawDotText(ctx, host._isPlaying ? 'DVD AUDIO ACTIVE' : 'STANDBY MODE', bx + 190, by + 106, 2.0, 0.6, '#93c5fd');
  host._finishCarLens(ctx, bx + 170, by + 54, bw - 340, 82, 6, 0.06);

  host._drawCarBtn(ctx, bx + bw - 134, by + 34, 106, 40, host._isPlaying ? 'PAUSE' : 'PLAY', { fontSize: 9.5, textCol: '#ffffff', action: 'playPause' });
  host._drawCarBtn(ctx, bx + bw - 134, by + 90, 106, 40, 'NEXT', { fontSize: 9.5, textCol: tftGlow, action: 'nextPreset' });

  host._endCarStage(ctx);
}

/* ========================================================================
   4. PANASONIC CQ-TX5500W — EXPOSED 12AX7 VACUUM TUBE & TWIN ANALOG VU DECK
   ======================================================================== */
function _drawPanasonicTube(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARV_FREQ_7, host._spec7, host._peak7, 7);
  _updateDampedVU(host, data);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1040, 540, 'dash');
  host._drawDinBezel(ctx, rx, ry, rw, rh, 'silver', 12);

  // 4 Machined Corner Hex Bolts
  _drawBolt(ctx, rx + 22, ry + 22, 6);
  _drawBolt(ctx, rx + rw - 22, ry + 22, 6);
  _drawBolt(ctx, rx + 22, ry + rh - 22, 6);
  _drawBolt(ctx, rx + rw - 22, ry + rh - 22, 6);

  // Brushed champagne/silver warm metal overlay sheen
  ctx.fillStyle = 'rgba(254, 240, 199, 0.10)';
  ctx.fillRect(rx + 6, ry + 6, rw - 12, rh - 12);

  // Upper Disc Slot + Panasonic Vacuum Tube Deck Silkscreen
  ctx.fillStyle = '#090b0f'; ctx.fillRect(rx + 195, ry + 18, rw - 545, 8);
  ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.fillRect(rx + 195, ry + 26, rw - 545, 1.2);
  drawHardwareEmblem(ctx, 'PANASONIC', rx + 58, ry + 27, 13, { align: 'left', finish: 'obsidian' });
  ctx.font = `700 9px ${CARV_FONT_MONO}`; ctx.fillStyle = '#475569'; ctx.textAlign = 'right';
  ctx.fillText('CQ-TX5500W // VACUUM TUBE HYBRID 2-DIN', rx + rw - 58, ry + 27);

  // Exposed Centered Beveled Glass 12AX7 Vacuum Tube Porthole
  const tCx = rx + rw * 0.5, tCy = ry + 150, tR = 82;
  host._addHit(tCx - tR, tCy - tR, tR * 2, tR * 2, 'tubeWarmth');
  ctx.fillStyle = '#1e293b';
  ctx.beginPath(); ctx.arc(tCx, tCy, tR + 9, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#090705';
  ctx.beginPath(); ctx.arc(tCx, tCy, tR, 0, Math.PI * 2); ctx.fill();

  const warm = host.tubeWarmth ? (0.45 + host._energy * 0.55) : 0.08;
  ctx.fillStyle = host._rgrad(ctx, 'tubeglow:' + (tCx | 0) + ':' + (tCy | 0), tCx, tCy + 10, 6, tCx, tCy, tR, [
    0, 'rgba(255, 165, 50, 0.42)', 0.55, 'rgba(180, 72, 12, 0.22)', 1, 'rgba(0,0,0,0)',
  ]);
  ctx.save(); ctx.globalAlpha = warm;
  ctx.beginPath(); ctx.arc(tCx, tCy, tR - 2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  // Internal 12AX7 Triode Glass Bottle Structure: Envelope, Chrome Getter Dome, Twin Micas, Ribbed Plates, Pins
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.34)'; ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(tCx - 30, tCy + 42);
  ctx.lineTo(tCx - 30, tCy - 22);
  ctx.arc(tCx, tCy - 22, 30, Math.PI, 0);
  ctx.lineTo(tCx + 30, tCy + 42);
  ctx.closePath();
  ctx.stroke();

  // Silver chrome barium getter dome inside top crown
  ctx.fillStyle = host._lgrad(ctx, 'tubeget:' + (tCx | 0), tCx - 28, tCy - 52, tCx + 28, tCy - 20, [
    0, '#cbd5e1', 0.45, '#64748b', 1, '#334155',
  ]);
  ctx.beginPath(); ctx.arc(tCx, tCy - 24, 27, Math.PI, 0); ctx.fill();

  // Upper & lower mica insulator discs
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(tCx - 27, tCy - 25, 54, 4);
  ctx.fillRect(tCx - 27, tCy + 28, 54, 4);

  // Ribbed grey anode plates + dark interior windows + grid wires
  ctx.fillStyle = '#334155'; ctx.fillRect(tCx - 22, tCy - 21, 44, 49);
  ctx.fillStyle = '#0f172a'; ctx.fillRect(tCx - 16, tCy - 16, 12, 39);
  ctx.fillRect(tCx + 4, tCy - 16, 12, 39);
  ctx.fillStyle = '#64748b';
  for (let r = -12; r <= 18; r += 7) {
    ctx.fillRect(tCx - 24, tCy + r, 48, 1.5);
  }

  // Twin glowing tungsten-orange heater cathodes
  ctx.fillStyle = host.tubeWarmth ? '#fb923c' : '#475569';
  ctx.fillRect(tCx - 12, tCy - 14, 5, 34);
  ctx.fillRect(tCx + 7, tCy - 14, 5, 34);
  ctx.fillStyle = host.tubeWarmth ? '#fff7ed' : '#64748b';
  ctx.fillRect(tCx - 10.5, tCy - 11, 2, 28);
  ctx.fillRect(tCx + 8.5, tCy - 11, 2, 28);

  // Lower ceramic stem & brass socket pins
  ctx.fillStyle = '#475569'; ctx.fillRect(tCx - 26, tCy + 34, 52, 8);
  ctx.fillStyle = '#d97706';
  for (let p = -18; p <= 18; p += 9) ctx.fillRect(tCx + p - 1.5, tCy + 42, 3, 12);

  // Porthole glass bezel specular glint
  ctx.strokeStyle = 'rgba(255,255,255,0.42)'; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.arc(tCx, tCy, tR - 2, -Math.PI * 0.80, -Math.PI * 0.16); ctx.stroke();

  // Twin Large Warm-Ivory Illuminated Circular Analog VU Meters
  _drawAnalogVuPod(host, ctx, rx + 188, ry + 162, 102, host._vuL, host._vuPkL, 'L-CH');
  _drawAnalogVuPod(host, ctx, rx + rw - 188, ry + 162, 102, host._vuR, host._vuPkR, 'R-CH');

  // Lower VFD Readout & 7-Band Amber/Cyan Spectrum Bar
  const vx = rx + 300, vy = ry + 266, vw = rw - 600, vh = 128;
  host._beginCarLens(ctx, vx, vy, vw, vh, '#06080b', 8);
  const ac = host.accentColor;
  const vfdCol = ac ? ac.hex : '#fbbf24';
  host._drawDotText(ctx, `TUBE  ${_cleanDotTitle(host._trackTitle, 11)}`, vx + 16, vy + 14, 2.2, 0.7, vfdCol, 'rgba(251,191,36,0.18)');
  const sbw = (vw - 36) / 7;
  for (let b = 0; b < 7; b++) {
    const lit = Math.round(host._spec7[b] * 8);
    const bx = vx + 18 + b * sbw;
    for (let r = 0; r < 8; r++) {
      ctx.fillStyle = r < lit ? (r >= 6 ? '#f97316' : vfdCol) : 'rgba(251,191,36,0.10)';
      ctx.fillRect(bx + 3, vy + vh - 18 - (r + 1) * 7.5, sbw - 8, 5.5);
    }
  }
  host._finishCarLens(ctx, vx, vy, vw, vh, 8, 0.06);

  // 3 Machined Aluminum Rotary Knobs (VOLUME, BASS, TREBLE) & Tactile Buttons
  host._drawCarKnob(ctx, rx + 126, ry + 422, 42, host.volume, { haloCol: vfdCol, action: 'volKnob' });
  host._drawCarKnob(ctx, rx + 236, ry + 422, 28, host._tubeBass, { action: 'tubeBass' });
  host._drawCarKnob(ctx, rx + rw - 236, ry + 422, 28, host._tubeTreble, { action: 'tubeTreble' });
  host._drawCarKnob(ctx, rx + rw - 126, ry + 422, 42, host._tubeTreble, { haloCol: '#38bdf8', action: 'tubeTreble' });

  ctx.font = `700 8.5px ${CARV_FONT_MONO}`; ctx.fillStyle = '#0f172a'; ctx.textAlign = 'center';
  ctx.fillText('VOLUME', rx + 126, ry + 482);
  ctx.fillText('BASS', rx + 236, ry + 468);
  ctx.fillText('TREBLE', rx + rw - 236, ry + 468);
  ctx.fillText('TUNE / SEL', rx + rw - 126, ry + 482);

  host._drawCarBtn(ctx, rx + 308, ry + 424, 96, 30, host.tubeWarmth ? 'TUBE WARMTH' : 'BYPASS', { fontSize: 8, textCol: '#fbbf24', litBar: host.tubeWarmth ? '#fbbf24' : null, action: 'tubeWarmth' });
  host._drawCarBtn(ctx, rx + 418, ry + 424, 96, 30, host.tubeSrs ? 'SRS WOW*' : 'SRS OFF', { fontSize: 8, textCol: '#38bdf8', action: 'tubeSrs' });
  host._drawCarBtn(ctx, rx + 528, ry + 424, 96, 30, host._isPlaying ? 'PAUSE' : 'PLAY', { fontSize: 8.5, textCol: '#ffffff', action: 'playPause' });
  host._drawCarBtn(ctx, rx + 638, ry + 424, 96, 30, 'EQ CURVE', { fontSize: 8, textCol: '#4ef288', action: 'eqPreset', param: 'warm' });

  host._endCarStage(ctx);
}

/* ========================================================================
   5. JVC KD-SHX700 EL KAMELEON — 256-COLOR PICT REEF / RACER / FIRE DECK
   ======================================================================== */
function _drawJvcKameleon(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARV_FREQ_16, host._spec16, host._peak16, 16);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1100, 356, 'dash');
  host._drawDinBezel(ctx, rx, ry, rw, rh, 'piano', 10);

  const ac = host.accentColor;
  const rimCol = ac ? ac.hex : '#38bdf8';

  // Sleek Chrome Highlight Strip Along Upper Edge + El Kameleon Logo
  ctx.fillStyle = '#94a3b8'; ctx.fillRect(rx + 28, ry + 18, rw - 56, 2);
  const jW = drawHardwareEmblem(ctx, 'JVC', rx + 34, ry + 40, 13, { align: 'left', finish: 'chrome' }) || 36;
  ctx.font = `700 9px ${CARV_FONT_MONO}`; ctx.fillStyle = '#93c5fd'; ctx.textAlign = 'left';
  ctx.fillText('EL KAMELEON  KD-SHX700  //  256-COLOR PICT OLED', rx + 34 + Math.ceil(jW) + 12, ry + 39);

  // Left Touch Keys & Right Glowing Blue Jewel Rotary Knob
  host._drawCarBtn(ctx, rx + 32, ry + 72, 92, 34, 'PICT MOVIE', { fontSize: 8.5, textCol: rimCol, litBar: rimCol, action: 'jvcMode' });
  host._drawCarBtn(ctx, rx + 32, ry + 118, 92, 34, host.jvcBbe ? 'BBE DIGITAL' : 'FLAT', { fontSize: 8.5, textCol: host.jvcBbe ? '#4ef288' : '#94a3b8', action: 'jvcBbe' });
  host._drawCarBtn(ctx, rx + 32, ry + 164, 92, 34, host._isPlaying ? 'PAUSE' : 'PLAY', { fontSize: 8.5, textCol: '#ffffff', action: 'playPause' });
  host._drawCarBtn(ctx, rx + 32, ry + 210, 92, 34, 'PRESET EQ', { fontSize: 8.5, textCol: '#fbbf24', action: 'eqPreset', param: 'sonyClear' });
  host._drawCarBtn(ctx, rx + 32, ry + 256, 92, 34, 'DIMMER', { fontSize: 8.5, textCol: '#cbd5e1', action: 'dimmer' });

  host._drawCarKnob(ctx, rx + rw - 84, ry + 150, 44, host.volume, {
    haloCol: rimCol, haloGlow: 'rgba(56,189,248,0.28)', action: 'volKnob',
  });
  host._drawCarBtn(ctx, rx + rw - 130, ry + 238, 92, 28, 'DISP SEL', { fontSize: 8.5, textCol: rimCol, action: 'jvcMode' });

  // Vibrant 256-Color Full-Spectrum PICT OLED Screen
  const px = rx + 154, py = ry + 54, pw = rw - 310, ph = 256;
  host._addHit(px, py, pw, ph, 'jvcMode');
  host._beginCarLens(ctx, px, py, pw, ph, '#021226', 10);

  if (host.jvcMode === 0) {
    // PICT Mode 0: 256-Color Coral Reef Aquarium + Caustic Arcs + Kelp + Striped Reef Fish
    ctx.fillStyle = host._lgrad(ctx, 'jvcaq:' + (py | 0), px, py, px, py + ph, [
      0, '#0284c7', 0.45, '#0369a1', 0.85, '#0c4a6e', 1, '#082f49',
    ]);
    ctx.fillRect(px, py, pw, ph);

    // Surface Caustic Arcs & Shimmering Water Rays
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.24)'; ctx.lineWidth = 2;
    for (let c = 0; c < 5; c++) {
      ctx.beginPath();
      ctx.arc(px + 80 + c * 150, py + 24, 52, 0.2, Math.PI - 0.2);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(186, 230, 253, 0.12)';
    for (let r = 0; r < 4; r++) {
      const rx0 = px + 60 + r * 145 + Math.sin(host._time * 0.6 + r) * 14;
      ctx.beginPath();
      ctx.moveTo(rx0, py); ctx.lineTo(rx0 + 48, py);
      ctx.lineTo(rx0 - 20, py + ph); ctx.lineTo(rx0 - 70, py + ph);
      ctx.closePath(); ctx.fill();
    }
    // Swaying Emerald Kelp Fronds anchored in lower seabed
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.55)'; ctx.lineWidth = 5;
    for (let k = 0; k < 6; k++) {
      const kx = px + 44 + k * ((pw - 88) / 5);
      const sway = Math.sin(host._time * 1.4 + k) * 10;
      ctx.beginPath();
      ctx.moveTo(kx, py + ph - 48);
      ctx.quadraticCurveTo(kx + sway, py + ph - 98, kx - sway * 0.6, py + ph - 142);
      ctx.stroke();
    }
    // Silhouetted Branching Staghorn Coral Clusters along seabed
    const reefCols = ['#f97316', '#ec4899', '#8b5cf6', '#fb7185', '#f59e0b'];
    for (let rc = 0; rc < 5; rc++) {
      const rx2 = px + 68 + rc * ((pw - 136) / 4), ry2 = py + ph - 46;
      ctx.strokeStyle = reefCols[rc]; ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(rx2, ry2); ctx.lineTo(rx2, ry2 - 28);
      ctx.moveTo(rx2, ry2 - 14); ctx.lineTo(rx2 - 12, ry2 - 26);
      ctx.moveTo(rx2, ry2 - 18); ctx.lineTo(rx2 + 12, ry2 - 30);
      ctx.stroke();
    }
    // Detailed Striped Tropical Fish with Dorsal/Tail Fins & Audio-Driven Rising Bubbles
    for (let f = 0; f < 5; f++) {
      const speed = 42 + f * 11;
      const fx2 = px + (((host._time * speed + f * 120) % (pw + 60)) - 30);
      const fy2 = py + 52 + f * 28 + Math.sin(host._time * 2.4 + f) * 7;
      ctx.fillStyle = CARV_FISH_COLS[f];
      ctx.beginPath(); ctx.ellipse(fx2, fy2, 18, 9.5, 0, 0, Math.PI * 2); ctx.fill();
      // Forked tail + dorsal fin
      ctx.beginPath();
      ctx.moveTo(fx2 - 16, fy2); ctx.lineTo(fx2 - 27, fy2 - 9); ctx.lineTo(fx2 - 22, fy2); ctx.lineTo(fx2 - 27, fy2 + 9);
      ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(fx2 - 4, fy2 - 8); ctx.lineTo(fx2 + 4, fy2 - 14); ctx.lineTo(fx2 + 7, fy2 - 7); ctx.closePath(); ctx.fill();
      // Vertical stripe accent & eye
      ctx.fillStyle = '#ffffff'; ctx.fillRect(fx2 - 2, fy2 - 7, 3, 14);
      ctx.fillStyle = '#0f172a'; ctx.fillRect(fx2 + 9, fy2 - 2.5, 3, 3);
      if (host._energy > 0.02) {
        const bY = fy2 - 12 - ((host._time * 55 + f * 19) % 36);
        ctx.fillStyle = '#e0f2fe'; ctx.fillRect(fx2 + 14, bY, 3.5, 3.5);
        ctx.fillStyle = '#bae6fd'; ctx.fillRect(fx2 + 10, bY + 11, 2.5, 2.5);
      }
    }
    // Sandy Seabed & 16-Band Glowing Segmented Turquoise Aquarium Spectrum
    ctx.fillStyle = '#0c4a6e'; ctx.fillRect(px, py + ph - 52, pw, 52);
    const bw = (pw - 32) / 16;
    for (let b = 0; b < 16; b++) {
      const lit = Math.round(host._spec16[b] * 7);
      for (let r = 0; r < 7; r++) {
        const on = r < lit;
        ctx.fillStyle = !on ? 'rgba(94,234,212,0.10)' : (r >= 5 ? '#ffffff' : '#5eead4');
        ctx.fillRect(px + 16 + b * bw + 2, py + ph - 8 - (r + 1) * 7, bw - 5, 5);
      }
    }
  } else if (host.jvcMode === 1) {
    // PICT Mode 1: Tokyo Night Highway Racing Graphics + Neon Bridge Pylons
    ctx.fillStyle = '#09071a'; ctx.fillRect(px, py, pw, ph);
    const hY = py + 114;
    ctx.fillStyle = '#f43f5e';
    for (let t = 0; t < 16; t++) {
      const th = 14 + host._spec16[t] * 76;
      ctx.fillRect(px + 20 + t * ((pw - 40) / 16), hY - th, ((pw - 40) / 16) - 4, th);
    }
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2;
    for (let l = -4; l <= 4; l++) {
      ctx.beginPath(); ctx.moveTo(px + pw * 0.5 + l * 10, hY); ctx.lineTo(px + pw * 0.5 + l * 82, py + ph); ctx.stroke();
    }
    for (let z = 0; z < 5; z++) {
      const u = (z / 5 + host._time * (0.45 + host._energy * 1.3)) % 1;
      ctx.fillStyle = '#facc15';
      ctx.fillRect(px + 20, hY + (u * u) * (ph - 118), pw - 40, 2.5);
    }
  } else if (host.jvcMode === 2) {
    // PICT Mode 2: Molten Fire & Flame Spectrum Video (sparks strictly gated to audio)
    ctx.fillStyle = '#120403'; ctx.fillRect(px, py, pw, ph);
    const bw = (pw - 40) / 16;
    for (let b = 0; b < 16; b++) {
      const lit = Math.round(host._spec16[b] * 10);
      const bx = px + 20 + b * bw;
      for (let r = 0; r < lit; r++) {
        ctx.fillStyle = CARV_FIRE_COLS[Math.min(9, r)];
        ctx.fillRect(bx + 2, py + ph - 18 - (r + 1) * 16, bw - 5, 13);
      }
      if (host._energy > 0.025 && lit > 2) {
        const sparkY = py + ph - 26 - lit * 16 - ((host._time * 65 + b * 17) % 28);
        ctx.fillStyle = '#fef08a'; ctx.fillRect(bx + bw * 0.35, sparkY, 4, 4);
      }
    }
  } else {
    // PICT Mode 3: Interactive 7-Band JVC iEQ Sliders + Rainbow RTA
    const bandW = (pw - 64) / 7;
    const tTop = py + 52, tBot = py + ph - 36;
    for (let b = 0; b < 7; b++) {
      const gx = px + 32 + (b + 0.5) * bandW;
      const norm = (host._jvc7Gains[b] + 12) / 24;
      host._drawCarSlider(ctx, gx - 18, tTop - 10, 36, (tBot - tTop) + 20, norm, {
        ledCol: CARV_RAINBOW_COLS[(b * 2) % 12],
        action: 'jvcSlider', param: b,
      });
      ctx.font = `700 8px ${CARV_FONT_MONO}`; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
      ctx.fillText(CARV_JVC7_LABELS[b], gx, py + ph - 12);
    }
  }

  // Track Readout Bar across top of PICT display
  ctx.fillStyle = 'rgba(2, 6, 20, 0.72)';
  ctx.fillRect(px, py, pw, 28);
  host._drawDotText(ctx, `KAMELEON  ${_cleanDotTitle(host._trackTitle, 14)}`, px + 14, py + 7, 2.0, 0.6, '#ffffff');
  ctx.font = `700 8.5px ${CARV_FONT_MONO}`; ctx.fillStyle = '#facc15'; ctx.textAlign = 'right';
  ctx.fillText(`MODE ${host.jvcMode + 1}/4`, px + pw - 14, py + 18);

  host._finishCarLens(ctx, px, py, pw, ph, 10, 0.065);
  host._endCarStage(ctx);
}

/* ========================================================================
   6. CLARION DUAL-DIN SPECTRUM + 7-BAND COBALT HALO KNOB EQ TOWER
   ======================================================================== */
function _drawClarionEQS(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARV_FREQ_24, host._spec24, host._peak24, 24);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1040, 580, 'dash');

  const ac = host.accentColor;
  const colBlue = ac ? ac.hex : '#38bdf8';
  const colGlow = ac ? ac.rgba28 : 'rgba(56, 189, 248, 0.28)';

  // Upper 1-DIN Digital Receiver & Live Dot-Matrix Screen
  const uH = 276;
  host._drawDinBezel(ctx, rx, ry, rw, uH, 'gunmetal', 10);
  drawHardwareEmblem(ctx, 'CLARION', rx + 26, ry + 26, 13, { align: 'left', finish: 'chrome' });
  ctx.font = `700 9px ${CARV_FONT_MONO}`; ctx.fillStyle = colBlue; ctx.textAlign = 'right';
  ctx.fillText('DXZ945MC // DUAL-DIN DIGITAL STUDIO TOWER', rx + rw - 26, ry + 26);

  // Upper Left & Right Tactile Controls
  host._drawCarBtn(ctx, rx + 24, ry + 48, 84, 34, 'VIEW', { fontSize: 9, textCol: colBlue, litBar: colBlue, action: 'eqsMode' });
  host._drawCarBtn(ctx, rx + 24, ry + 94, 84, 34, host._isPlaying ? 'PAUSE' : 'PLAY', { fontSize: 9, textCol: '#ffffff', action: 'playPause' });
  host._drawCarBtn(ctx, rx + 24, ry + 140, 84, 34, 'FLAT EQ', { fontSize: 8.5, textCol: '#fbbf24', action: 'eqsReset' });
  host._drawCarBtn(ctx, rx + 24, ry + 186, 84, 34, 'DIM', { fontSize: 8.5, textCol: '#cbd5e1', action: 'dimmer' });

  const ux = rx + 128, uy = ry + 42, uw = rw - 256, uh = 206;
  host._addHit(ux, uy, uw, uh, 'eqsMode');
  host._beginCarLens(ctx, ux, uy, uw, uh, '#020814', 8);

  host._drawDotText(ctx, `SOURCE CD   ${_cleanDotTitle(host._trackTitle, 14)}`, ux + 16, uy + 12, 2.2, 0.7, colBlue);
  if (host.eqsMode === 0) {
    // 24-Band Micro-Segmented Cobalt Analyzer + Upper Knob EQ Curve Overlay
    const bw = (uw - 48) / 24, spH = uh - 68;
    for (let b = 0; b < 24; b++) {
      const lit = Math.round(host._spec24[b] * 12);
      const pk = Math.min(11, Math.round(host._peak24[b] * 12));
      const bx = ux + 24 + b * bw;
      for (let r = 0; r < 12; r++) {
        const on = r < lit || (r === pk && host._peak24[b] > 0.02);
        const py2 = uy + uh - 16 - (r + 1) * (spH / 12);
        ctx.fillStyle = !on ? 'rgba(56,189,248,0.08)' : (r >= 9 ? '#ffffff' : colBlue);
        ctx.fillRect(bx + 1.5, py2, bw - 4, (spH / 12) - 2);
      }
    }
    // Overlay golden EQ response line driven by the 7 lower rotary knobs
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let k = 0; k < 7; k++) {
      const kx = ux + 44 + (k / 6) * (uw - 88);
      const ky = uy + 104 - (host._clEqsGains[k] / 12) * 38;
      if (k === 0) ctx.moveTo(kx, ky); else ctx.lineTo(kx, ky);
    }
    ctx.stroke();
  } else if (host.eqsMode === 1) {
    // Twin L/R High-Contrast Waveforms
    const wPts = data?.waveMain;
    for (let ch = 0; ch < 2; ch++) {
      const midY = uy + (ch === 0 ? 86 : 152);
      ctx.strokeStyle = ch === 0 ? colBlue : '#fde047';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let i = 0; i < 64; i++) {
        const u = i / 63;
        const s = (!wPts || host._energy <= 0.001) ? 0 : wPts[(u * (wPts.length - 1)) | 0];
        const wy = midY + s * 28 * host._energy * (ch === 0 ? 1 : -1);
        if (i === 0) ctx.moveTo(ux + 20 + u * (uw - 40), wy); else ctx.lineTo(ux + 20 + u * (uw - 40), wy);
      }
      ctx.stroke();
    }
  } else {
    // 3D Cyber Wireframe Tunnel rushing toward viewer
    const cX = ux + uw * 0.5, cY = uy + uh * 0.56;
    for (let r = 0; r < 6; r++) {
      const sc = ((r / 6 + host._time * (0.35 + host._energy * 0.9)) % 1);
      const ww = 30 + sc * (uw * 0.85), wh = 18 + sc * (uh * 0.65);
      ctx.strokeStyle = sc > 0.7 ? '#ffffff' : colBlue;
      ctx.lineWidth = 1.6;
      ctx.strokeRect(cX - ww * 0.5, cY - wh * 0.5, ww, wh);
    }
  }
  host._finishCarLens(ctx, ux, uy, uw, uh, 8, 0.065);

  host._drawCarBtn(ctx, rx + rw - 108, ry + 48, 84, 52, 'NEXT', { fontSize: 9.5, textCol: '#ffffff', action: 'nextPreset' });
  host._drawCarBtn(ctx, rx + rw - 108, ry + 114, 84, 52, 'PREV', { fontSize: 9.5, textCol: colBlue, action: 'prevPreset' });
  host._drawCarBtn(ctx, rx + rw - 108, ry + 180, 84, 40, 'BASS+', { fontSize: 8.5, textCol: '#fde047', action: 'dbfb' });

  // Lower 1-DIN Clarion EQS755 9-Knob Illuminated Graphic Equalizer Chassis
  const lY = ry + uH + 20, lH = rh - uH - 20;
  host._drawDinBezel(ctx, rx, lY, rw, lH, 'dash', 10);
  ctx.font = `700 9.5px ${CARV_FONT_MONO}`; ctx.fillStyle = colBlue; ctx.textAlign = 'left';
  ctx.fillText('clarion EQS755  //  7-BAND GRAPHIC EQUALIZER & SUBWOOFER X-OVER', rx + 28, lY + 26);

  // 2 Master/Sub Knobs + 7 Live Cobalt-Halo Rotary EQ Knobs!
  const cyKnobs = lY + 148;
  host._drawCarKnob(ctx, rx + 76, cyKnobs, 34, host.volume, { haloCol: colBlue, haloGlow: colGlow, action: 'volKnob' });
  host._drawCarKnob(ctx, rx + 178, cyKnobs, 30, host._clSubVol, { haloCol: '#fbbf24', haloGlow: 'rgba(251,191,36,0.24)', action: 'clSubVol' });
  ctx.font = `700 8.5px ${CARV_FONT_MONO}`; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
  ctx.fillText('MAIN VOL', rx + 76, lY + 216);
  ctx.fillText('SUB LEVEL', rx + 178, lY + 216);

  const kStart = rx + 296, kStep = 102;
  for (let b = 0; b < 7; b++) {
    const kx = kStart + b * kStep;
    const norm = (host._clEqsGains[b] + 12) / 24;
    host._drawCarKnob(ctx, kx, cyKnobs, 29, norm, {
      haloCol: colBlue, haloGlow: colGlow, action: 'eqsKnob', param: b,
    });
    ctx.font = `700 9px ${CARV_FONT_MONO}`; ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'center';
    ctx.fillText(`${CARV_EQ7_LABELS[b]}Hz`, kx, lY + 216);
    const db = host._clEqsGains[b];
    ctx.fillStyle = db > 0.2 ? '#4ef288' : (db < -0.2 ? '#f43f5e' : '#94a3b8');
    ctx.fillText(`${db > 0 ? '+' : ''}${db.toFixed(1)}`, kx, lY + 86);
  }
  host._endCarStage(ctx);
}

/* ========================================================================
   7. ECLIPSE CD8455 — TIME-ALIGNMENT PRO-DSP STUDIO RECEIVER
   ======================================================================== */
function _drawEclipseDSP(host, ctx, w, h, data, eqGains) {
  host._updateSpectrumBands(data, CARV_FREQ_28, host._spec28, host._peak28, 28);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1100, 364, 'dash');
  host._drawDinBezel(ctx, rx, ry, rw, rh, 'gunmetal', 10);

  const ac = host.accentColor;
  const eclPri = ac ? ac.hex : (host.eclIlm === 1 ? '#38bdf8' : (host.eclIlm === 2 ? '#f43f5e' : '#4ef288'));
  const eclSec = host.eclIlm === 1 ? '#93c5fd' : (host.eclIlm === 2 ? '#fda4af' : '#fbbf24');

  const eW = drawHardwareEmblem(ctx, 'ECLIPSE', rx + 32, ry + 30, 14, { align: 'left', finish: 'chrome' }) || 82;
  ctx.font = `700 9.5px ${CARV_FONT_MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'left';
  ctx.fillText('CD8455 // 8V PREOUT STUDIO DSP & TIME ALIGNMENT', rx + 32 + Math.ceil(eW) + 12, ry + 30);

  // Symmetrical Twin Machined Rotary Encoders (Left VOLUME, Right DSP/SUB)
  host._drawCarKnob(ctx, rx + 82, ry + 150, 44, host.volume, { haloCol: eclPri, action: 'volKnob' });
  host._drawCarBtn(ctx, rx + 34, ry + 240, 96, 26, 'ILLUM', { fontSize: 8.5, textCol: eclSec, action: 'eclIlm' });

  host._drawCarKnob(ctx, rx + rw - 82, ry + 150, 44, host._eclSub, { haloCol: eclSec, action: 'eclSub' });
  host._drawCarBtn(ctx, rx + rw - 130, ry + 240, 96, 26, host.eclHarm ? 'HARMONIC*' : 'DIRECT', { fontSize: 8.5, textCol: eclPri, action: 'eclHarm' });

  // Center Competition Dot-Matrix DSP Screen
  const dx = rx + 162, dy = ry + 46, dw = rw - 324, dh = 246;
  host._addHit(dx, dy, dw, dh, 'eclMode');
  host._beginCarLens(ctx, dx, dy, dw, dh, '#04070b', 8);

  host._drawDotText(ctx, `E-iSERV  ${_cleanDotTitle(host._trackTitle, 14)}`, dx + 16, dy + 12, 2.2, 0.7, eclPri);
  ctx.font = `700 8.5px ${CARV_FONT_MONO}`; ctx.fillStyle = eclSec; ctx.textAlign = 'right';
  ctx.fillText(`24-BIT / 192kHz  T.ALIGN ${host.eclMode + 1}/3`, dx + dw - 16, dy + 22);

  if (host.eclMode === 0) {
    // DSP Mode 0: Left Wireframe Car Cabin Acoustic Wavefronts + Right 14-Band RTA
    const cCx = dx + 148, cCy = dy + 130;
    ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(cCx - 64, cCy - 76, 128, 152, 28); ctx.stroke();
    // Driver & passenger seat outlines
    ctx.strokeStyle = eclSec; ctx.lineWidth = 1.4;
    ctx.strokeRect(cCx - 40, cCy - 20, 32, 38);
    ctx.strokeRect(cCx + 8, cCy - 20, 32, 38);

    // Expanding sound rings from FL/FR/Sub corners converging cleanly
    const pulse = (host._time * 2.2) % 1;
    const radPulse = host._energy > 0.01 ? (10 + pulse * 44) : 14;
    ctx.strokeStyle = eclPri; ctx.lineWidth = 1.8;
    const spkPts = [[cCx - 48, cCy - 58], [cCx + 48, cCy - 58], [cCx, cCy + 58]];
    for (let s = 0; s < 3; s++) {
      ctx.beginPath(); ctx.arc(spkPts[s][0], spkPts[s][1], radPulse * (s === 2 ? 0.85 + host._bass * 0.35 : 0.72), 0, Math.PI * 2); ctx.stroke();
    }
    ctx.font = `700 8px ${CARV_FONT_MONO}`; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
    ctx.fillText('L +1.4ms  R +0.0ms', cCx, dy + dh - 14);

    // Right 14-band studio analyzer inside same lens
    const rx0 = dx + 266, rw0 = dw - 288, bw = rw0 / 14;
    for (let b = 0; b < 14; b++) {
      const val = host._spec28[b * 2];
      const lit = Math.round(val * 12);
      for (let r = 0; r < 12; r++) {
        ctx.fillStyle = r < lit ? (r >= 9 ? eclSec : eclPri) : 'rgba(255,255,255,0.06)';
        ctx.fillRect(rx0 + b * bw + 2, dy + dh - 28 - (r + 1) * 14, bw - 5, 11);
      }
    }
  } else if (host.eclMode === 1) {
    // DSP Mode 1: Stereo Phase Lissajous Circle + Parametric EQ Curve
    const lCx = dx + 130, lCy = dy + 140, lR = 72;
    ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(lCx, lCy, lR, 0, Math.PI * 2); ctx.stroke();
    const wL = data?.waveL || data?.waveMain;
    const wR = data?.waveR || data?.waveMain;
    if (wL && host._energy > 0.002) {
      ctx.strokeStyle = eclPri; ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 96; i++) {
        const idx = (i * 5) % wL.length;
        const lv = wL[idx] * host._energy * 2.2;
        const rv = (wR ? wR[idx] : wL[idx]) * host._energy * 2.2;
        const px2 = lCx + (lv - rv) * lR * 0.65;
        const py2 = lCy - (lv + rv) * lR * 0.65;
        if (i === 0) ctx.moveTo(px2, py2); else ctx.lineTo(px2, py2);
      }
      ctx.stroke();
    }
    const g = eqGains || [0, 0, 0, 0, 0];
    ctx.strokeStyle = eclSec; ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const gx = dx + 260 + (i / 4) * (dw - 290);
      const gy = dy + 140 - (g[i] / 12) * 56;
      if (i === 0) ctx.moveTo(gx, gy); else ctx.lineTo(gx, gy);
    }
    ctx.stroke();
  } else {
    // DSP Mode 2: Full-Width 28-Band Pro Studio VFD Analyzer
    const bw = (dw - 40) / 28;
    for (let b = 0; b < 28; b++) {
      const lit = Math.round(host._spec28[b] * 13);
      const pk = Math.min(12, Math.round(host._peak28[b] * 13));
      for (let r = 0; r < 13; r++) {
        const on = r < lit || (r === pk && host._peak28[b] > 0.02);
        ctx.fillStyle = !on ? 'rgba(255,255,255,0.05)' : (r === pk ? '#ffffff' : (r >= 9 ? eclSec : eclPri));
        ctx.fillRect(dx + 20 + b * bw + 1.5, dy + dh - 22 - (r + 1) * 14, bw - 3.5, 11);
      }
    }
  }
  host._finishCarLens(ctx, dx, dy, dw, dh, 8, 0.065);

  const eclBtns = ['DSP VIEW', 'PEQ CURVE', 'TIME ALIGN', 'PLAY / PAUSE', 'BASS+'];
  const eclActs = [['eclMode', 0], ['eqPreset', 'sonyClear'], ['eclIlm', 0], ['playPause', 0], ['dbfb', 0]];
  for (let i = 0; i < 5; i++) {
    host._drawCarBtn(ctx, rx + 210 + i * 140, ry + rh - 44, 124, 26, eclBtns[i], {
      fontSize: 8.5, textCol: i === 0 ? eclPri : '#e2e8f0', action: eclActs[i][0], param: eclActs[i][1],
    });
  }
  host._endCarStage(ctx);
}

/* ========================================================================
   8. ALPINE IVA-W505 — IMPRINT 6.5" WVGA SAPPHIRE DOUBLE-DIN VIDEO & EQ
   ======================================================================== */
function _drawAlpineIVA(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARV_FREQ_24, host._spec24, host._peak24, 24);
  _updateDampedVU(host, data);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1040, 585, 'dash');
  host._drawDinBezel(ctx, rx, ry, rw, rh, 'gunmetal', 10);

  const ac = host.accentColor;
  const alpBlue = ac ? ac.hex : '#38bdf8';

  drawHardwareEmblem(ctx, 'ALPINE', rx + 28, ry + 26, 12.5, { align: 'left', finish: 'chrome' });
  ctx.font = `700 9px ${CARV_FONT_MONO}`; ctx.fillStyle = '#93c5fd'; ctx.textAlign = 'right';
  ctx.fillText('IVA-W505 // IMPRINT PULSETOUCH STATION', rx + rw - 28, ry + 26);

  // 6.5" WVGA Touch Screen Frame
  const sx = rx + 28, sy = ry + 38, sw = rw - 56, sh = rh - 108;
  host._addHit(sx, sy, sw, sh, 'ivaTab', (host.ivaTab + 1) % 4);
  host._beginCarLens(ctx, sx, sy, sw, sh, '#030b1a', 10);

  // Left Touch Navigation Sidebar inside Screen
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.fillRect(sx, sy, 148, sh);
  const sideTabs = ['IMPRINT WAVE', 'HIGHWAY CAM', '7-BAND EQ', 'POWER VU'];
  for (let t = 0; t < 4; t++) {
    const active = host.ivaTab === t;
    host._drawCarBtn(ctx, sx + 12, sy + 56 + t * 94, 124, 72, sideTabs[t], {
      fontSize: 9, textCol: active ? '#ffffff' : alpBlue, litBar: active ? alpBlue : null, action: 'ivaTab', param: t, rad: 6,
    });
  }

  // Main Screen Right Content Canvas
  const vx = sx + 158, vy = sy + 44, vw = sw - 172, vh = sh - 58;
  if (host.ivaTab === 0) {
    // Imprint Multi-Layer Wave Ribbon + Translucent Sapphire Curtain + True 20-Band Spectrum & Peak Caps
    for (let layer = 0; layer < 3; layer++) {
      ctx.strokeStyle = layer === 0 ? '#ffffff' : (layer === 1 ? alpBlue : '#0284c7');
      ctx.lineWidth = layer === 0 ? 3.0 : 2.0;
      ctx.beginPath();
      for (let i = 0; i <= 48; i++) {
        const u = i / 48;
        const amp = (14 + host._energy * 98) * (1 - layer * 0.22);
        const yOff = host._energy > 0.002 ? Math.sin(u * 9 + host._time * (3.2 - layer * 0.5) + layer) * amp : 0;
        const px2 = vx + u * vw, py2 = vy + vh * 0.40 + yOff;
        if (i === 0) ctx.moveTo(px2, py2); else ctx.lineTo(px2, py2);
      }
      ctx.stroke();
      if (layer === 1) {
        ctx.lineTo(vx + vw, vy + vh - 32);
        ctx.lineTo(vx, vy + vh - 32);
        ctx.closePath();
        ctx.fillStyle = host._lgrad(ctx, 'ivacurt:' + (vy | 0), vx, vy + vh * 0.25, vx, vy + vh - 32, [
          0, 'rgba(56, 189, 248, 0.20)', 1, 'rgba(56, 189, 248, 0.0)',
        ]);
        ctx.fill();
      }
    }
    const wPts = data?.waveMain;
    if (wPts && host._energy > 0.002) {
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.72)'; ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < 64; i++) {
        const u = i / 63;
        const s = wPts[(u * (wPts.length - 1)) | 0];
        const wx2 = vx + 12 + u * (vw - 24), wy2 = vy + vh * 0.22 + s * 28 * host._energy;
        if (i === 0) ctx.moveTo(wx2, wy2); else ctx.lineTo(wx2, wy2);
      }
      ctx.stroke();
    }
    const bw = (vw - 24) / 20;
    for (let b = 0; b < 20; b++) {
      const idx = Math.min(23, Math.round((b / 19) * 23));
      const sp = host._spec24[idx] * 124;
      const pk = host._peak24[idx] * 124;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.56)';
      ctx.fillRect(vx + 12 + b * bw, vy + vh - 30 - sp, bw - 4, sp);
      if (host._peak24[idx] > 0.015) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(vx + 12 + b * bw, vy + vh - 33 - pk, bw - 4, 2.6);
      }
      // Soft sapphire floor reflection
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.fillRect(vx + 12 + b * bw, vy + vh - 27, bw - 4, Math.min(18, sp * 0.24));
    }
    ctx.font = `700 7.5px ${CARV_FONT_MONO}`; ctx.fillStyle = 'rgba(148,163,184,0.8)'; ctx.textAlign = 'center';
    for (let b = 0; b < 7; b++) {
      ctx.fillText(CARV_IVA7_LABELS[b], vx + 24 + (b + 0.5) * ((vw - 48) / 7), vy + vh - 6);
    }
  } else if (host.ivaTab === 1) {
    // Midnight Highway Video Horizon + Glowing Digital RPM & Speed Telemetry
    const hY = vy + vh * 0.48;
    ctx.strokeStyle = alpBlue; ctx.lineWidth = 2;
    for (let l = -4; l <= 4; l++) {
      ctx.beginPath(); ctx.moveTo(vx + vw * 0.5 + l * 14, hY); ctx.lineTo(vx + vw * 0.5 + l * 100, vy + vh); ctx.stroke();
    }
    for (let z = 0; z < 6; z++) {
      const u = (z / 6 + host._time * (0.45 + host._energy * 1.25)) % 1;
      ctx.fillStyle = '#ffffff'; ctx.fillRect(vx + 16, hY + (u * u) * (vh * 0.52), vw - 32, 2.5);
    }
    const rpm = Math.round(900 + host._bass * 6200);
    host._drawDotText(ctx, `RPM ${rpm}   BASS ${(host._bass * 100) | 0}%`, vx + 26, vy + 24, 2.8, 0.8, alpBlue);
  } else if (host.ivaTab === 2) {
    // Interactive 7-Band Sapphire Touch EQ
    const bw = (vw - 48) / 7, tTop = vy + 36, tBot = vy + vh - 46;
    for (let b = 0; b < 7; b++) {
      const gx = vx + 24 + (b + 0.5) * bw;
      const norm = (host._iva7Gains[b] + 12) / 24;
      host._drawCarSlider(ctx, gx - 20, tTop - 10, 40, (tBot - tTop) + 20, norm, {
        ledCol: host.ivaSelBand === b ? '#ffffff' : alpBlue, action: 'ivaSlider', param: b,
      });
      ctx.font = `700 9px ${CARV_FONT_MONO}`; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
      ctx.fillText(CARV_IVA7_LABELS[b], gx, vy + vh - 12);
    }
  } else {
    // Twin Alpine Blue-Glass Illuminated Analog Power Meters
    _drawAnalogVuPod(host, ctx, vx + vw * 0.28, vy + vh * 0.52, 118, host._vuL, host._vuPkL, 'FRONT POWER', {
      faceBg: '#1d4ed8', warmGlow: 'blue', scaleCol: '#e0f2fe', redCol: '#f43f5e', needleCol: '#ffffff', subTextCol: '#93c5fd',
    });
    _drawAnalogVuPod(host, ctx, vx + vw * 0.72, vy + vh * 0.52, 118, host._vuR, host._vuPkR, 'SUBWOOFER', {
      faceBg: '#1d4ed8', warmGlow: 'blue', scaleCol: '#e0f2fe', redCol: '#f43f5e', needleCol: '#ffffff', subTextCol: '#93c5fd',
    });
  }

  // Top Touch Header Bar
  ctx.fillStyle = 'rgba(2, 12, 28, 0.9)'; ctx.fillRect(sx, sy, sw, 36);
  ctx.font = `700 10px ${CARV_FONT_MONO}`; ctx.fillStyle = alpBlue; ctx.textAlign = 'left';
  ctx.fillText(`IMPRINT AUDIO  |  ${host._trackTitle.slice(0, 22)}`, sx + 16, sy + 22);
  ctx.textAlign = 'right'; ctx.fillStyle = '#ffffff';
  ctx.fillText(`${host.ivaMx ? 'MX ENGINE' : 'DIRECT'}  ${host.ivaSub ? 'SUB ON' : 'SUB OFF'}  VOL ${Math.round(host.volume * 35)}`, sx + sw - 16, sy + 22);

  host._finishCarLens(ctx, sx, sy, sw, sh, 10, 0.06);

  // Signature Square Luminous Sapphire Hard Keys Along Bottom Chassis Bezel
  const bY = ry + rh - 52;
  const hardKeys = [
    ['SOURCE', 'ivaTab', (host.ivaTab + 1) % 4],
    ['MENU', 'ivaTab', 2],
    ['BAND', 'eqPreset', 'sonyClear'],
    [host._isPlaying ? 'PAUSE' : 'PLAY', 'playPause', 0],
    ['VOL -', 'volDown', 0],
    ['VOL +', 'volUp', 0],
    ['MX / BASS', 'ivaMx', 0],
    ['SUB', 'ivaSub', 0],
  ];
  for (let i = 0; i < hardKeys.length; i++) {
    host._drawCarBtn(ctx, rx + 39 + i * 122, bY, 108, 32, hardKeys[i][0], {
      fontSize: 9, textCol: '#e0f2fe', litBar: alpBlue, action: hardKeys[i][1], param: hardKeys[i][2], rad: 4,
    });
  }
  host._endCarStage(ctx);
}

/* ========================================================================
   9. NAKAMICHI CD-700II — AUDIOPHILE OBSIDIAN REFERENCE DECK
   ======================================================================== */
function _drawNakamichiCD700(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARV_FREQ_13, host._spec13, host._peak13, 13);
  _updateDampedVU(host, data);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1100, 376, 'dash');
  host._drawDinBezel(ctx, rx, ry, rw, rh, 'piano', 8);

  const ac = host.accentColor;
  const nakCol = ac ? ac.hex : (host.nakIlm === 0 ? '#ffa828' : '#4ef288');
  const nakGlow = host.nakIlm === 0 ? 'rgba(255,168,40,0.22)' : 'rgba(78,242,136,0.22)';

  // Minimalist Satin Obsidian Upper Disc Lip + Classic Serif Nakamichi Wordmark
  ctx.fillStyle = '#040507'; ctx.fillRect(rx + 260, ry + 18, rw - 520, 8);
  drawHardwareEmblem(ctx, 'NAKAMICHI', rx + 34, ry + 34, 15, { align: 'left', finish: 'chrome' });
  ctx.font = `600 9.5px ${CARV_FONT_MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'right';
  ctx.fillText('CD-700II // 24-BIT AUDIOPHILE REFERENCE CD TUNER', rx + rw - 34, ry + 32);

  // Dual Concentric Machined Knobs (Left VOL, Right TONE/SEL)
  host._drawCarKnob(ctx, rx + 92, ry + 150, 44, host.volume, { haloCol: nakCol, haloGlow: nakGlow, action: 'volKnob' });
  host._drawCarKnob(ctx, rx + rw - 92, ry + 150, 44, host._nakTone, { haloCol: nakCol, haloGlow: nakGlow, action: 'nakTone' });

  ctx.font = `700 8.5px ${CARV_FONT_MONO}`; ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'center';
  ctx.fillText('VOLUME', rx + 92, ry + 220);
  ctx.fillText('TONE / BAL', rx + rw - 92, ry + 220);

  // Recessed Matte Display Glass Aperture
  const nx = rx + 178, ny = ry + 48, nw = rw - 356, nh = 240;
  host._addHit(nx, ny, nw, nh, 'nakMode');
  host._beginCarLens(ctx, nx, ny, nw, nh, '#040507', 8);

  host._drawDotText(ctx, `CD  24B  ${_cleanDotTitle(host._trackTitle, 14)}`, nx + 18, ny + 14, 2.3, 0.7, nakCol, nakGlow);
  ctx.font = `700 8.5px ${CARV_FONT_MONO}`; ctx.fillStyle = nakCol; ctx.textAlign = 'right';
  ctx.fillText(`${host.nakDirect ? 'DIRECT PATH' : 'PREAMP'}  ${host.nakIlm === 0 ? 'AMBER' : 'GREEN'}`, nx + nw - 16, ny + 24);

  if (host.nakMode === 0) {
    // Audiophile Mode 0: Twin Precision Horizontal L/R Peak Bargraphs + 12-Band Fine Spectrum
    const barW = nw - 96;
    for (let ch = 0; ch < 2; ch++) {
      const val = ch === 0 ? host._vuL : host._vuR;
      const pk = ch === 0 ? host._vuPkL : host._vuPkR;
      const by2 = ny + 54 + ch * 26;
      ctx.font = `700 8.5px ${CARV_FONT_MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'left';
      ctx.fillText(ch === 0 ? 'L' : 'R', nx + 18, by2 + 12);
      const lit = Math.round(val * 32);
      const pkSeg = Math.round(pk * 32);
      for (let s = 0; s < 32; s++) {
        const on = s < lit || (s === pkSeg && pk > 0.02);
        const isClip = s >= 26;
        ctx.fillStyle = !on ? 'rgba(255,255,255,0.06)' : (isClip ? '#f43f5e' : nakCol);
        ctx.fillRect(nx + 42 + s * (barW / 32), by2 + 3, (barW / 32) - 2.5, 12);
      }
    }
    const sw = (nw - 52) / 13;
    for (let b = 0; b < 13; b++) {
      const bh = host._spec13[b] * 92;
      ctx.fillStyle = nakCol;
      ctx.fillRect(nx + 26 + b * sw + 2, ny + nh - 24 - bh, sw - 5, bh);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(nx + 26 + b * sw + 2, ny + nh - 27 - bh, sw - 5, 2.5);
    }
  } else if (host.nakMode === 1) {
    // Audiophile Mode 1: Twin Classic Warm Backlit Reference VU Meters
    _drawAnalogVuPod(host, ctx, nx + nw * 0.28, ny + nh * 0.58, 76, host._vuL, host._vuPkL, 'LEFT', {
      faceBg: '#fef08a', warmGlow: 'amber', needleCol: '#b91c1c', bezelCol: '#111827',
    });
    _drawAnalogVuPod(host, ctx, nx + nw * 0.72, ny + nh * 0.58, 76, host._vuR, host._vuPkR, 'RIGHT', {
      faceBg: '#fef08a', warmGlow: 'amber', needleCol: '#b91c1c', bezelCol: '#111827',
    });
  } else {
    // Audiophile Mode 2: Direct Oscilloscope + Stereo Phase Correlation Meter
    const wPts = data?.waveMain;
    ctx.strokeStyle = nakCol; ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i < 64; i++) {
      const u = i / 63;
      const s = (!wPts || host._energy <= 0.001) ? 0 : wPts[(u * (wPts.length - 1)) | 0];
      const wx = nx + 24 + u * (nw - 48), wy = ny + 124 + s * 46 * host._energy;
      if (i === 0) ctx.moveTo(wx, wy); else ctx.lineTo(wx, wy);
    }
    ctx.stroke();
    ctx.fillStyle = '#1e293b'; ctx.fillRect(nx + 64, ny + nh - 34, nw - 128, 12);
    const corr = host._energy > 0.001 ? Math.max(-1, Math.min(1, data?.corr ?? 0.85)) : 0;
    const cxPos = nx + nw * 0.5 + corr * (nw * 0.5 - 70);
    ctx.fillStyle = nakCol; ctx.fillRect(cxPos - 8, ny + nh - 36, 16, 16);
  }
  host._finishCarLens(ctx, nx, ny, nw, nh, 8, 0.055);

  // Tactile Bottom Reference Buttons
  const nBtns = [
    ['ILLUM', 'nakIlm', 0],
    ['DIRECT', 'nakDirect', 0],
    ['DISPLAY', 'nakMode', 0],
    [host._isPlaying ? 'PAUSE' : 'PLAY', 'playPause', 0],
    ['TRACK +', 'nextPreset', 0],
  ];
  for (let i = 0; i < nBtns.length; i++) {
    host._drawCarBtn(ctx, rx + 216 + i * 136, ry + rh - 48, 122, 28, nBtns[i][0], {
      fontSize: 8.5, textCol: i === 0 ? nakCol : '#e2e8f0', litBar: i === 2 ? nakCol : null,
      action: nBtns[i][1], param: nBtns[i][2],
    });
  }
  host._endCarStage(ctx);
}
