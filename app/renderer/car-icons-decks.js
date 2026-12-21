// Sonora — Legendary Automotive Receivers, Competition EQs & Digital Clusters
// 8 1:1 photorealistic interactive vehicle dashboards & analyzers:
// Sony CDX-M8800 Motion Blade FL, Alpine CDA-9887 Biolite IMPRINT, Pioneer DEH-P9400MP OEL,
// Kenwood KVT-819DVD Flip-Out 7" TFT, Clarion DRZ9255 Copper 4-Way DSP,
// Sony Mobile ES XR-C900 + XDP-4000X Stack, JDM S2000 F1 Tach & Audio Console,
// and AudioControl SA-3055 + The Epicenter Competition Rack.
// Zero per-frame allocations, zero shadow Blur calls, strict monotonic silence decay.

import { drawSonyLogo, drawHardwareEmblem } from './brand-emblems.js';

const CARI_FONT_UI = '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const CARI_FONT_MONO = '"JetBrains Mono", "SF Mono", "Cascadia Mono", ui-monospace, monospace';
const CARI_FONT_SERIF = 'Georgia, "Times New Roman", serif';

// Unique array lengths (30, 20) + exact shared LUT lengths (24, 16, 13, 12) matching host cache
const CARI_FREQ_30 = [
  25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630,
  800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000,
];
const CARI_FREQ_24 = [
  40, 55, 75, 100, 135, 180, 240, 320, 420, 560, 750, 1000,
  1300, 1700, 2200, 2900, 3800, 5000, 6500, 8400, 10800, 13000, 15000, 17500,
];
const CARI_FREQ_20 = [
  32, 45, 63, 90, 125, 180, 250, 355, 500, 710,
  1000, 1400, 2000, 2800, 4000, 5600, 8000, 10500, 13500, 17000,
];
const CARI_FREQ_16 = [
  40, 63, 100, 160, 250, 400, 630, 1000, 1500, 2200, 3200, 4600, 6500, 9200, 12500, 16000,
];
const CARI_FREQ_13 = [
  50, 80, 125, 200, 315, 500, 800, 1250, 2000, 3150, 5000, 8000, 12500,
];
const CARI_FREQ_12 = [40, 80, 160, 315, 630, 1250, 2500, 5000, 8000, 10000, 12500, 16000];

const CARI_M88_LABELS = ['62', '157', '396', '1k', '2.5k', '6.3k', '16k'];
const CARI_A9887_LABELS = ['63', '160', '400', '1k', '2.5k', '6.3k', '16k'];
const CARI_P94_LABELS = ['50', '80', '125', '200', '315', '500', '800', '1.2k', '2k', '3.1k', '5k', '8k', '12k'];
const CARI_KVT_LABELS = ['60', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
const CARI_DRZ_LABELS = ['63', '250', '1k', '4k', '12.5k'];
const CARI_XRC_LABELS = ['60', '120', '250', '500', '1k', '2k', '4k', '8k', '12k', '16k'];
const CARI_AC_LABELS = ['31.5', '125', '500', '2k', '8k', '16k'];
const CARI_AC30_LABS = ['25', '', '40', '', '63', '', '100', '', '160', '', '250', '', '400', '', '630', '', '1k', '', '1.6k', '', '2.5k', '', '4k', '', '6.3k', '', '10k', '', '16k', ''];

const CARI_7_TO_5 = [0, 1, 1, 2, 3, 4, 4];
const CARI_9_TO_5 = [0, 0, 1, 1, 2, 2, 3, 4, 4];
const CARI_10_TO_5 = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4];
const CARI_13_TO_5 = [0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4];
const CARI_6_TO_5 = [0, 1, 2, 3, 4, 4];
const CARI_5_TO_5 = [0, 1, 2, 3, 4];

const CARI_A9887_COLS = ['#38bdf8', '#4ef288', '#ff8c1a', '#f43f5e'];
const CARI_KVT_RAINBOW = [
  '#22d3ee', '#38bdf8', '#60a5fa', '#818cf8', '#a78bfa', '#c084fc',
  '#e879f9', '#f472b6', '#fb7185', '#fb923c', '#fbbf24', '#fde047',
];

/* ---------------- State Initialization & Reset ---------------- */
export function initCarIconState(host) {
  host._spec30 = new Float32Array(30);
  host._peak30 = new Float32Array(30);
  host._spec24 = new Float32Array(24);
  host._peak24 = new Float32Array(24);
  host._spec20i = new Float32Array(20);
  host._peak20i = new Float32Array(20);
  host._spec13 = new Float32Array(13);
  host._peak13 = new Float32Array(13);

  host._iVuL = 0;
  host._iVuR = 0;
  host._iVuPkL = 0;
  host._iVuPkR = 0;
  host._iRpmSmooth = 0;
  host._iBoostSmooth = 0;

  host._m88Gains = new Float32Array([3.0, 1.5, -0.5, 0.5, 2.0, 3.0, 2.5]);
  host._a9887Gains = new Float32Array([2.5, 1.0, -0.5, 0.0, 1.5, 2.5, 2.0]);
  host._p94Gains = new Float32Array([3.0, 2.5, 1.5, 0.5, -1.0, -1.0, 0.0, 1.0, 2.0, 2.5, 3.0, 2.5, 1.5]);
  host._kvtGains = new Float32Array([3.5, 2.0, 0.5, -1.0, 0.0, 1.0, 2.0, 3.0, 2.5]);
  host._drzGains = new Float32Array([2.5, 0.5, -0.5, 1.5, 2.0]);
  host._xrcGains = new Float32Array([3.0, 2.5, 1.0, -0.5, 0.0, 1.0, 2.0, 2.5, 3.0, 2.0]);
  host._acGains = new Float32Array([4.0, 2.0, 0.0, 1.0, 2.5, 2.0]);

  host.m88Mode = 0;       // 0: Starfighter Trench, 1: Twin Turbines, 2: Night City Skyline, 3: EQ7 Sliders
  host.m88Dso = true;

  host.a9887Mode = 0;     // 0: 24-Band Biolite + Cabin Diagram, 1: IMPRINT Room Curve, 2: 7-Band EQ
  host.a9887Ilm = 0;      // 0..3 -> CARI_A9887_COLS
  host.a9887Mx = true;

  host.p94Mode = 0;       // 0: Vinyl Turntable OEL, 1: Space Shuttle Orbit, 2: Submarine Sonar, 3: 13-Band Auto-EQ
  host.p94AutoEq = true;

  host.kvtMode = 0;       // 0: Cyber Drift G-Force, 1: Aurora Plasma, 2: 9-Band Touch EQ, 3: Twin Analog VU
  host.kvtTilt = 0;

  host.drzMode = 0;       // 0: 4-Way Active X-Over + 20-Band RTA, 1: Studio Peak-Hold Meters, 2: 5-Band Parametric
  host.drzXover = true;

  host.xrcMode = 0;       // 0: 10-Band Mobile ES RTA, 1: Soundstage Cabin Radar, 2: Dual Peak Meters
  host.xrcIlm = 0;        // 0: Mobile ES Amber, 1: Emerald Green

  host.s2kScale = 0;      // 0: AP1 9K, 1: AP2 8K, 2: SPOON 11K
  host.s2kKmh = false;
  host.s2kDeckMode = 0;   // 0: 16-Band RTA, 1: Wave Scope, 2: Twin Stereo Bar

  host.acDecay = 0;       // 0: FAST, 1: SLOW, 2: HOLD
  host.acEpicenter = true;
  host.acSweep = 0.56;
  host.acWide = 0.64;
}

export function resetCarIconState(host) {
  if (!host._spec30) return;
  host._spec30.fill(0); host._peak30.fill(0);
  host._spec24.fill(0); host._peak24.fill(0);
  host._spec20i.fill(0); host._peak20i.fill(0);
  host._spec13.fill(0); host._peak13.fill(0);
  host._iVuL = 0;
  host._iVuR = 0;
  host._iVuPkL = 0;
  host._iVuPkR = 0;
  host._iRpmSmooth = 0;
  host._iBoostSmooth = 0;
}

/* ---------------- Pointer, Drag, Action, DoubleClick & Wheel Routing ---------------- */
export function handleCarIconDrag(host, h, dy, u, db) {
  switch (h.action) {
    case 'm88Slider':
      host._m88Gains[h.param] = db;
      host.onAction?.('eqBand', { band: CARI_7_TO_5[h.param], db });
      return true;
    case 'a9887Slider':
      host._a9887Gains[h.param] = db;
      host.onAction?.('eqBand', { band: CARI_7_TO_5[h.param], db });
      return true;
    case 'p94Slider':
      host._p94Gains[h.param] = db;
      host.onAction?.('eqBand', { band: CARI_13_TO_5[h.param], db });
      return true;
    case 'kvtSlider':
      host._kvtGains[h.param] = db;
      host.onAction?.('eqBand', { band: CARI_9_TO_5[h.param], db });
      return true;
    case 'drzSlider':
      host._drzGains[h.param] = db;
      host.onAction?.('eqBand', { band: CARI_5_TO_5[h.param], db });
      return true;
    case 'xrcSlider':
      host._xrcGains[h.param] = db;
      host.onAction?.('eqBand', { band: CARI_10_TO_5[h.param], db });
      return true;
    case 'acSlider':
      host._acGains[h.param] = db;
      host.onAction?.('eqBand', { band: CARI_6_TO_5[h.param], db });
      return true;
    case 'acSweepKnob':
      host.acSweep = u;
      host.onAction?.('eqBand', { band: 0, db: Math.round((u - 0.5) * 16) / 2 });
      return true;
    case 'acWideKnob':
      host.acWide = u;
      host.onAction?.('dbfb');
      return true;
    default:
      return false;
  }
}

export function handleCarIconAction(host, h) {
  switch (h.action) {
    case 'm88Mode':
      host.m88Mode = typeof h.param === 'number' && h.param >= 0 && h.param < 4 && h.param !== host.m88Mode
        ? h.param : ((host.m88Mode + 1) % 4);
      host.onAction?.('toast', `CDX-M8800 FL: ${['Starfighter Trench', 'Twin Turbo Turbines', 'City Skyline Reflection', '7-Band EQ7'][host.m88Mode]}`);
      return true;
    case 'm88ModeNext':
      host.m88Mode = (host.m88Mode + 1) % 4;
      host.onAction?.('toast', `CDX-M8800 FL: ${['Starfighter Trench', 'Twin Turbo Turbines', 'City Skyline Reflection', '7-Band EQ7'][host.m88Mode]}`);
      return true;
    case 'm88Dso':
      host.m88Dso = !host.m88Dso;
      host.onAction?.('dsee');
      return true;

    case 'a9887Mode':
      host.a9887Mode = (host.a9887Mode + 1) % 3;
      host.onAction?.('toast', `CDA-9887 Biolite: ${['24-Band RTA + Time Alignment', 'IMPRINT MultEQ Curve', '7-Band Biolite EQ'][host.a9887Mode]}`);
      return true;
    case 'a9887Ilm':
      host.a9887Ilm = (host.a9887Ilm + 1) % 4;
      host.onAction?.('toast', `Alpine QuickSearch Glow: ${['Sapphire Blue', 'Classic Emerald', 'Euro Amber', 'Ruby Crimson'][host.a9887Ilm]}`);
      return true;
    case 'a9887Mx':
      host.a9887Mx = !host.a9887Mx;
      host.onAction?.('dbfb');
      return true;

    case 'p94Mode':
      host.p94Mode = typeof h.param === 'number' && h.param >= 0 && h.param < 4 && h.param !== host.p94Mode
        ? h.param : ((host.p94Mode + 1) % 4);
      host.onAction?.('toast', `DEH-P9400MP OEL: ${['Vinyl Turntable', 'Space Shuttle Orbit', 'Submarine Sonar', '13-Band Auto-EQ'][host.p94Mode]}`);
      return true;
    case 'p94ModeNext':
      host.p94Mode = (host.p94Mode + 1) % 4;
      host.onAction?.('toast', `DEH-P9400MP OEL: ${['Vinyl Turntable', 'Space Shuttle Orbit', 'Submarine Sonar', '13-Band Auto-EQ'][host.p94Mode]}`);
      return true;
    case 'p94AutoEq':
      host.p94AutoEq = !host.p94AutoEq;
      host.onAction?.('dsee');
      return true;

    case 'kvtMode':
      host.kvtMode = typeof h.param === 'number' && h.param >= 0 && h.param < 4 && h.param !== host.kvtMode
        ? h.param : ((host.kvtMode + 1) % 4);
      host.onAction?.('toast', `KVT-819DVD TFT: ${['Cyber Drift Telemetry', 'Aurora Plasma Mirror', '9-Band Sys Q-EX', 'Twin Studio VU'][host.kvtMode]}`);
      return true;
    case 'kvtModeNext':
      host.kvtMode = (host.kvtMode + 1) % 4;
      host.onAction?.('toast', `KVT-819DVD TFT: ${['Cyber Drift Telemetry', 'Aurora Plasma Mirror', '9-Band Sys Q-EX', 'Twin Studio VU'][host.kvtMode]}`);
      return true;

    case 'drzMode':
      host.drzMode = (host.drzMode + 1) % 3;
      host.onAction?.('toast', `Clarion DRZ9255: ${['4-Way Active X-Over', 'Studio Dual-Mono dB', '5-Band Parametric EQ'][host.drzMode]}`);
      return true;
    case 'drzXover':
      host.drzXover = !host.drzXover;
      host.onAction?.('toast', `DRZ9255 4-Way Butterworth X-Over: ${host.drzXover ? 'ON' : 'BYPASS'}`);
      return true;

    case 'xrcMode':
      host.xrcMode = (host.xrcMode + 1) % 3;
      host.onAction?.('toast', `Mobile ES DSP: ${['10-Band FL RTA', 'Cabin Soundstage Radar', 'Dual Peak Bargraph'][host.xrcMode]}`);
      return true;
    case 'xrcIlm':
      host.xrcIlm = host.xrcIlm === 0 ? 1 : 0;
      host.onAction?.('toast', `Mobile ES Illumination: ${host.xrcIlm === 0 ? 'Sony Copper Amber' : 'Competition Emerald'}`);
      return true;

    case 's2kScale':
      host.s2kScale = (host.s2kScale + 1) % 3;
      host.onAction?.('toast', `S2000 F1 Tach Scale: ${['AP1 (9,000 RPM)', 'AP2 (8,000 RPM)', 'SPOON SPORTS (11,000 RPM)'][host.s2kScale]}`);
      return true;
    case 's2kKmh':
      host.s2kKmh = !host.s2kKmh;
      host.onAction?.('toast', `S2000 Cluster Units: ${host.s2kKmh ? 'KM/H' : 'MPH'}`);
      return true;
    case 's2kDeckMode':
      host.s2kDeckMode = (host.s2kDeckMode + 1) % 3;
      host.onAction?.('toast', `Center Tunnel Deck: ${['16-Band Amber RTA', 'Waveform Scope', 'Twin Stereo Bars'][host.s2kDeckMode]}`);
      return true;

    case 'acDecay':
      host.acDecay = (host.acDecay + 1) % 3;
      host.onAction?.('toast', `SA-3055 RTA Decay: ${['FAST', 'SLOW', 'PEAK HOLD'][host.acDecay]}`);
      return true;
    case 'acEpicenter':
      host.acEpicenter = !host.acEpicenter;
      host.onAction?.('dbfb');
      return true;

    default:
      return false;
  }
}

export function handleCarIconDoubleClick(host, h) {
  if (h.action === 'm88Slider') {
    host._m88Gains[h.param] = 0;
    host.onAction?.('eqBand', { band: CARI_7_TO_5[h.param], db: 0 });
    return true;
  }
  if (h.action === 'a9887Slider') {
    host._a9887Gains[h.param] = 0;
    host.onAction?.('eqBand', { band: CARI_7_TO_5[h.param], db: 0 });
    return true;
  }
  if (h.action === 'p94Slider') {
    host._p94Gains[h.param] = 0;
    host.onAction?.('eqBand', { band: CARI_13_TO_5[h.param], db: 0 });
    return true;
  }
  if (h.action === 'kvtSlider') {
    host._kvtGains[h.param] = 0;
    host.onAction?.('eqBand', { band: CARI_9_TO_5[h.param], db: 0 });
    return true;
  }
  if (h.action === 'drzSlider') {
    host._drzGains[h.param] = 0;
    host.onAction?.('eqBand', { band: CARI_5_TO_5[h.param], db: 0 });
    return true;
  }
  if (h.action === 'xrcSlider') {
    host._xrcGains[h.param] = 0;
    host.onAction?.('eqBand', { band: CARI_10_TO_5[h.param], db: 0 });
    return true;
  }
  if (h.action === 'acSlider') {
    host._acGains[h.param] = 0;
    host.onAction?.('eqBand', { band: CARI_6_TO_5[h.param], db: 0 });
    return true;
  }
  return false;
}

export function handleCarIconWheel(host, h, step) {
  if (h.action === 'm88Slider') {
    const nv = Math.max(-12, Math.min(12, host._m88Gains[h.param] + step));
    host._m88Gains[h.param] = nv;
    host.onAction?.('eqBand', { band: CARI_7_TO_5[h.param], db: nv });
    return true;
  }
  if (h.action === 'a9887Slider') {
    const nv = Math.max(-12, Math.min(12, host._a9887Gains[h.param] + step));
    host._a9887Gains[h.param] = nv;
    host.onAction?.('eqBand', { band: CARI_7_TO_5[h.param], db: nv });
    return true;
  }
  if (h.action === 'p94Slider') {
    const nv = Math.max(-12, Math.min(12, host._p94Gains[h.param] + step));
    host._p94Gains[h.param] = nv;
    host.onAction?.('eqBand', { band: CARI_13_TO_5[h.param], db: nv });
    return true;
  }
  if (h.action === 'kvtSlider') {
    const nv = Math.max(-12, Math.min(12, host._kvtGains[h.param] + step));
    host._kvtGains[h.param] = nv;
    host.onAction?.('eqBand', { band: CARI_9_TO_5[h.param], db: nv });
    return true;
  }
  if (h.action === 'drzSlider') {
    const nv = Math.max(-12, Math.min(12, host._drzGains[h.param] + step));
    host._drzGains[h.param] = nv;
    host.onAction?.('eqBand', { band: CARI_5_TO_5[h.param], db: nv });
    return true;
  }
  if (h.action === 'xrcSlider') {
    const nv = Math.max(-12, Math.min(12, host._xrcGains[h.param] + step));
    host._xrcGains[h.param] = nv;
    host.onAction?.('eqBand', { band: CARI_10_TO_5[h.param], db: nv });
    return true;
  }
  if (h.action === 'acSlider') {
    const nv = Math.max(-12, Math.min(12, host._acGains[h.param] + step));
    host._acGains[h.param] = nv;
    host.onAction?.('eqBand', { band: CARI_6_TO_5[h.param], db: nv });
    return true;
  }
  return false;
}

/* ---------------- Master Router ---------------- */
export function renderCarIconDeck(host, ctx, w, h, mode, data, eqGains) {
  switch (mode) {
    case 'car-sony-cdx-m8800':    _cariDrawSonyM8800(host, ctx, w, h, data); break;
    case 'car-alpine-cda9887':    _cariDrawAlpine9887(host, ctx, w, h, data); break;
    case 'car-pioneer-deh-p9400mp': _cariDrawPioneerP9400(host, ctx, w, h, data); break;
    case 'car-kenwood-kvt819':    _cariDrawKenwoodKVT819(host, ctx, w, h, data); break;
    case 'car-clarion-drz9255':   _cariDrawClarionDRZ9255(host, ctx, w, h, data); break;
    case 'car-sony-xr-c900':      _cariDrawSonyXRC900(host, ctx, w, h, data); break;
    case 'car-jdm-s2000-cluster': _cariDrawS2000Cluster(host, ctx, w, h, data); break;
    case 'car-audiocontrol-eqs':  _cariDrawAudioControlEQS(host, ctx, w, h, data); break;
    default:                      _cariDrawSonyM8800(host, ctx, w, h, data); break;
  }
}

/* ---------------- Shared Primitives ---------------- */
function _cariCleanDot(str, maxLen = 14) {
  const s = String(str || 'SONORA').toUpperCase().split('·')[0].trim();
  return s.replace(/[^A-Z0-9 :/+-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen) || 'SONORA';
}

function _cariUpdateDynamics(host, data) {
  const silent = !data || (data.rmsLin || 0) <= 0.00012;
  if (silent) {
    const dec = Math.exp(-host._dt * 28);
    host._iVuL *= dec;
    host._iVuR *= dec;
    host._iVuPkL *= dec;
    host._iVuPkR *= dec;
    host._iRpmSmooth *= dec;
    host._iBoostSmooth *= dec;
    if (host._iVuL < 0.0015) host._iVuL = 0;
    if (host._iVuR < 0.0015) host._iVuR = 0;
    if (host._iVuPkL < 0.0015) host._iVuPkL = 0;
    if (host._iVuPkR < 0.0015) host._iVuPkR = 0;
    if (host._iRpmSmooth < 0.0015) host._iRpmSmooth = 0;
    if (host._iBoostSmooth < 0.0015) host._iBoostSmooth = 0;
    return;
  }
  const lTgt = Math.min(1, Math.pow(data.rmsL ?? data.rmsLin ?? 0, 0.50) * 1.64);
  const rTgt = Math.min(1, Math.pow(data.rmsR ?? data.rmsLin ?? 0, 0.50) * 1.64);
  const att = 1 - Math.exp(-host._dt * 32);
  const rel = 1 - Math.exp(-host._dt * 14);
  host._iVuL += (lTgt - host._iVuL) * (lTgt > host._iVuL ? att : rel);
  host._iVuR += (rTgt - host._iVuR) * (rTgt > host._iVuR ? att : rel);
  host._iVuPkL = Math.max(host._iVuL, host._iVuPkL - host._dt * 0.42);
  host._iVuPkR = Math.max(host._iVuR, host._iVuPkR - host._dt * 0.42);

  const rpmTgt = Math.min(1, 0.22 + host._bass * 0.72 + host._energy * 0.90);
  const bstTgt = Math.min(1, 0.14 + host._mid * 0.68 + host._energy * 0.85);
  const dynA = 1 - Math.exp(-host._dt * 20);
  host._iRpmSmooth += (rpmTgt - host._iRpmSmooth) * dynA;
  host._iBoostSmooth += (bstTgt - host._iBoostSmooth) * dynA;
}

/* ========================================================================
   1. SONY CDX-M8800 MOTION BLADE — 8-SHADE FL CINEMA BLACK PANEL
   ======================================================================== */
function _cariDrawSonyM8800(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARI_FREQ_16, host._spec16, host._peak16, 16);
  _cariUpdateDynamics(host, data);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1100, 356, 'dash');
  host._drawDinBezel(ctx, rx, ry, rw, rh, 'piano', 10);

  const ac = host.accentColor;
  const flCol = ac ? ac.hex : '#38bdf8';
  const flIce = '#e0f2fe';

  // Sleek Hairline Brushed Chrome Upper & Lower Blade Accent Strips
  ctx.fillStyle = host._lgrad(ctx, 'm88rim:' + (ry | 0), rx + 26, ry + 14, rx + rw - 26, ry + 14, [
    0, '#0f172a', 0.25, '#94a3b8', 0.5, '#f8fafc', 0.75, '#94a3b8', 1, '#0f172a',
  ]);
  ctx.fillRect(rx + 26, ry + 14, rw - 52, 2);
  ctx.fillRect(rx + 46, ry + rh - 16, rw - 92, 1.5);

  drawSonyLogo(ctx, rx + 34, ry + 34, 13, { finish: 'chrome' });
  ctx.font = `700 9px ${CARI_FONT_MONO}`; ctx.fillStyle = '#7dd3fc'; ctx.textAlign = 'right';
  ctx.fillText('CDX-M8800  //  MOTION BLADE 8-SHADE FL', rx + rw - 34, ry + 33);

  // Flush Right Rotary Level Dial
  host._drawCarKnob(ctx, rx + rw - 64, ry + 150, 34, host.volume, {
    haloCol: flCol, haloGlow: 'rgba(56,189,248,0.22)', action: 'volKnob',
  });
  ctx.font = `700 7.5px ${CARI_FONT_MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center';
  ctx.fillText(`VOL ${Math.round(host.volume * 50)}`, rx + rw - 64, ry + 206);

  // Massive Edge-to-Edge 8-Shade FL Display Window
  const fx = rx + 34, fy = ry + 44, fw = rw - 156, fh = 228;
  host._addHit(fx, fy, fw, fh, 'm88ModeNext');
  host._beginCarLens(ctx, fx, fy, fw, fh, '#020714', 8);

  if (host.m88Mode === 0) {
    // Mode 0: Perspective Starfighter Trench Wireframe + Pulsing Reticle + 16-Band FL Floor
    const vx = fx + fw * 0.5, vy = fy + 106;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.34)'; ctx.lineWidth = 1.4;
    for (let k = -4; k <= 4; k++) {
      ctx.beginPath(); ctx.moveTo(vx + k * 14, vy); ctx.lineTo(vx + k * 92, fy + fh); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(vx + k * 14, vy); ctx.lineTo(vx + k * 92, fy + 44); ctx.stroke();
    }
    for (let r = 0; r < 5; r++) {
      const u = (r / 5 + host._time * (0.55 + host._energy * 1.4)) % 1;
      const rw2 = 42 + (u * u) * (fw * 0.45);
      const rh2 = 12 + (u * u) * 58;
      ctx.strokeStyle = r % 2 ? flCol : 'rgba(224,242,254,0.6)';
      ctx.strokeRect(vx - rw2, vy - rh2, rw2 * 2, rh2 * 2);
    }
    // Pulsing Target Reticle + Banking Wing Craft
    const rad = 18 + host._bass * 16;
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(vx, vy, rad, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(vx - rad - 10, vy); ctx.lineTo(vx + rad + 10, vy); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(vx, vy - rad - 10); ctx.lineTo(vx, vy + rad + 10); ctx.stroke();

    // 16-Band Mirror Cyan-to-White FL Spectrum Floor
    const bw = (fw - 44) / 16;
    for (let b = 0; b < 16; b++) {
      const val = host._spec16[b];
      const segs = Math.round(val * 9);
      for (let s = 0; s < segs; s++) {
        ctx.fillStyle = s >= 7 ? '#ffffff' : (s >= 4 ? '#7dd3fc' : flCol);
        ctx.fillRect(fx + 22 + b * bw + 2, fy + fh - 12 - (s + 1) * 7, bw - 5, 5);
      }
    }
  } else if (host.m88Mode === 1) {
    // Mode 1: Twin Dot-Matrix Turbo Turbines + Center 12-Band Peak Matrix
    const spin = host._time * (1.2 + host._energy * 5.8);
    for (let t = 0; t < 2; t++) {
      const cx = fx + (t === 0 ? 140 : fw - 140), cy = fy + 128, cr = 74;
      ctx.strokeStyle = flCol; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.arc(cx, cy, cr, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, cr * 0.34, 0, Math.PI * 2); ctx.stroke();
      for (let bl = 0; bl < 8; bl++) {
        const ang = spin * (t === 0 ? 1 : -1) + (bl * Math.PI) / 4;
        ctx.strokeStyle = bl % 2 ? '#ffffff' : '#7dd3fc'; ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * (cr * 0.34), cy + Math.sin(ang) * (cr * 0.34));
        ctx.lineTo(cx + Math.cos(ang + 0.25) * (cr - 5), cy + Math.sin(ang + 0.25) * (cr - 5));
        ctx.stroke();
      }
    }
    const cx0 = fx + 245, cw = fw - 490, bw = cw / 12;
    for (let b = 0; b < 12; b++) {
      const bh = host._spec16[b] * 130;
      ctx.fillStyle = flCol;
      ctx.fillRect(cx0 + b * bw + 2, fy + fh - 22 - bh, bw - 4, bh);
      const py2 = fy + fh - 24 - host._peak16[b] * 130;
      ctx.fillStyle = '#ffffff'; ctx.fillRect(cx0 + b * bw + 2, py2, bw - 4, 3);
    }
  } else if (host.m88Mode === 2) {
    // Mode 2: Night City Skyline Reflection
    const hor = fy + 146;
    const bw = (fw - 48) / 16;
    for (let b = 0; b < 16; b++) {
      const val = host._spec16[b];
      const bh = 18 + val * 88;
      const bx = fx + 24 + b * bw;
      ctx.fillStyle = b % 2 ? '#0ea5e9' : '#0284c7';
      ctx.fillRect(bx + 2, hor - bh, bw - 6, bh);
      // Lit skyscraper pixel windows
      ctx.fillStyle = '#e0f2fe';
      for (let r = 8; r < bh - 6; r += 11) {
        ctx.fillRect(bx + 6, hor - r, 4, 5);
        ctx.fillRect(bx + bw - 14, hor - r, 4, 5);
      }
      // Shimmering reflection in harbor water
      ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.fillRect(bx + 2, hor + 4, bw - 6, bh * 0.65);
    }
    ctx.fillStyle = '#ffffff'; ctx.fillRect(fx + 18, hor, fw - 36, 1.5);
  } else {
    // Mode 3: Interactive 7-Band Sony EQ7 Sliders
    const sw = (fw - 96) / 7;
    for (let b = 0; b < 7; b++) {
      const gx = fx + 48 + (b + 0.5) * sw;
      const norm = (host._m88Gains[b] + 12) / 24;
      host._drawCarSlider(ctx, gx - 18, fy + 44, 36, fh - 84, norm, {
        ledCol: flCol, action: 'm88Slider', param: b,
      });
      ctx.font = `700 8px ${CARI_FONT_MONO}`; ctx.fillStyle = flIce; ctx.textAlign = 'center';
      ctx.fillText(CARI_M88_LABELS[b], gx, fy + fh - 14);
    }
  }

  // Upper OLED Telemetry Readout inside FL Glass
  host._drawDotText(ctx, `CDX  ${_cariCleanDot(host._trackTitle, 14)}`, fx + 18, fy + 14, 2.2, 0.7, '#ffffff');
  ctx.font = `700 8.5px ${CARI_FONT_MONO}`; ctx.fillStyle = '#7dd3fc'; ctx.textAlign = 'right';
  ctx.fillText(`${host.m88Dso ? 'DSO II  ' : ''}EQ7  VOL ${Math.round(host.volume * 50)}`, fx + fw - 18, fy + 23);

  host._finishCarLens(ctx, fx, fy, fw, fh, 8, 0.06);

  // Subtle Sapphire Blade Softkeys Along Lower Edge
  const btns = [
    ['FL MOVIE', 'm88ModeNext', 0],
    ['DSO STAGE', 'm88Dso', 0],
    ['EQ7 SLIDERS', 'm88Mode', 3],
    [host._isPlaying ? 'PAUSE' : 'PLAY', 'playPause', 0],
    ['NEXT TRK', 'nextPreset', 0],
  ];
  const kw = 148, kg = 14, bx0 = fx + (fw - (btns.length * kw + (btns.length - 1) * kg)) * 0.5;
  for (let i = 0; i < btns.length; i++) {
    const active = (i === 0) || (i === 1 && host.m88Dso) || (i === 2 && host.m88Mode === 3);
    host._drawCarBtn(ctx, bx0 + i * (kw + kg), ry + 290, kw, 30, btns[i][0], {
      fontSize: 8.5,
      textCol: active ? '#ffffff' : '#94a3b8',
      litBar: active ? flCol : null,
      action: btns[i][1], param: btns[i][2],
    });
  }

  host._endCarStage(ctx);
}

/* ========================================================================
   2. ALPINE CDA-9887 BIOLITE — IMPRINT MultEQ & 4-SEAT TIME CORRECTION
   ======================================================================== */
function _cariDrawAlpine9887(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARI_FREQ_24, host._spec24, host._peak24, 24);
  _cariUpdateDynamics(host, data);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1100, 356, 'dash');
  host._drawDinBezel(ctx, rx, ry, rw, rh, 'gunmetal', 8);

  const glowCol = host.accentColor ? host.accentColor.hex : CARI_A9887_COLS[host.a9887Ilm];

  drawHardwareEmblem(ctx, 'ALPINE', rx + 30, ry + 32, 13, { finish: 'chrome' });
  ctx.font = `700 9px ${CARI_FONT_MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'right';
  ctx.fillText('CDA-9887  //  BIOLITE OLED · IMPRINT MultEQ', rx + rw - 30, ry + 31);

  // Left Satin-Silver Pop-Out Knob + 2x2 Illuminated QuickSearch Quad
  host._drawCarKnob(ctx, rx + 88, ry + 114, 42, host.volume, {
    haloCol: glowCol, haloGlow: 'rgba(56,189,248,0.22)', action: 'volKnob',
  });
  const qBtns = [
    ['SOURCE', 'a9887Mode', 0],
    ['BAND', 'eqPreset', 'sonyClear'],
    ['IMPRINT', 'a9887Mode', 0],
    ['ILLUM', 'a9887Ilm', 0],
  ];
  for (let i = 0; i < 4; i++) {
    const col = i % 2, row = (i / 2) | 0;
    host._drawCarBtn(ctx, rx + 26 + col * 64, ry + 186 + row * 48, 58, 40, qBtns[i][0], {
      fontSize: 7.8, textCol: '#ffffff', litBar: glowCol,
      action: qBtns[i][1], param: qBtns[i][2],
    });
  }

  // Right Tactile Vertical Strip
  const rKeys = [
    ['VIEW', 'a9887Mode', 0],
    [host.a9887Mx ? 'MX PRO*' : 'MX OFF', 'a9887Mx', 0],
    [host._isPlaying ? 'PAUSE' : 'PLAY', 'playPause', 0],
    ['NEXT', 'nextPreset', 0],
  ];
  for (let i = 0; i < rKeys.length; i++) {
    host._drawCarBtn(ctx, rx + rw - 134, ry + 54 + i * 62, 102, 48, rKeys[i][0], {
      fontSize: 8.5,
      textCol: (i === 1 && host.a9887Mx) ? glowCol : '#e2e8f0',
      litBar: i === 0 ? glowCol : null,
      action: rKeys[i][1], param: rKeys[i][2],
    });
  }

  // Center Negative Biolite Crisp White-on-Black OLED
  const ox = rx + 178, oy = ry + 48, ow = rw - 344, oh = 248;
  host._addHit(ox, oy, ow, oh, 'a9887Mode');
  host._beginCarLens(ctx, ox, oy, ow, oh, '#020408', 8);

  host._drawDotText(ctx, `CD  ${_cariCleanDot(host._trackTitle, 13)}`, ox + 16, oy + 14, 2.3, 0.7, '#ffffff');
  ctx.font = `700 8.5px ${CARI_FONT_MONO}`; ctx.fillStyle = glowCol; ctx.textAlign = 'right';
  ctx.fillText(`TCR  6CH   ${host.a9887Mx ? 'MX ON' : 'BYP'}`, ox + ow - 16, oy + 23);

  if (host.a9887Mode === 0) {
    // Mode 0: Biolite 24-Band Pure White RTA (Left) + 4-Seat Cabin Time Correction Waves (Right)
    const rtaW = ow * 0.56, bw = (rtaW - 24) / 24;
    for (let b = 0; b < 24; b++) {
      const segs = Math.round(host._spec24[b] * 12);
      for (let s = 0; s < segs; s++) {
        ctx.fillStyle = s >= 10 ? glowCol : '#ffffff';
        ctx.fillRect(ox + 16 + b * bw + 1, oy + oh - 16 - (s + 1) * 10, bw - 3, 7);
      }
    }
    // Top-Down Car Cabin Outline & Active Wavefront Rings
    const cx = ox + ow * 0.78, cy = oy + oh * 0.56, cw = 112, ch = 152;
    ctx.strokeStyle = 'rgba(255,255,255,0.42)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.roundRect(cx - cw * 0.5, cy - ch * 0.5, cw, ch, 24); ctx.stroke();
    // Windshield arc + seats
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath(); ctx.roundRect(cx - 38, cy - 42, 30, 32, 4); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(cx + 8, cy - 42, 30, 32, 4); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(cx - 38, cy + 10, 30, 28, 4); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(cx + 8, cy + 10, 30, 28, 4); ctx.stroke();
    // 4 Corner Speakers + Trunk Sub radiating audio wavefronts
    const spks = [
      [cx - cw * 0.44, cy - 48, host._mid],
      [cx + cw * 0.44, cy - 48, host._mid],
      [cx - cw * 0.44, cy + 36, host._high],
      [cx + cw * 0.44, cy + 36, host._high],
      [cx, cy + ch * 0.42, host._bass],
    ];
    for (let i = 0; i < spks.length; i++) {
      const [sx, sy, lvl] = spks[i];
      ctx.fillStyle = i === 4 ? glowCol : '#ffffff';
      ctx.beginPath(); ctx.arc(sx, sy, 4, 0, Math.PI * 2); ctx.fill();
      if (lvl > 0.02) {
        const wr = 8 + ((host._time * 28 + i * 7) % 24);
        ctx.strokeStyle = i === 4 ? glowCol : 'rgba(255,255,255,0.55)';
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(sx, sy, wr, 0, Math.PI * 2); ctx.stroke();
      }
    }
  } else if (host.a9887Mode === 1) {
    // Mode 1: IMPRINT MultEQ Room Response vs Dashed Studio Target Curve
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(ox + 24, oy + oh * 0.56); ctx.lineTo(ox + ow - 24, oy + oh * 0.62);
    ctx.stroke();

    ctx.strokeStyle = glowCol; ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (let b = 0; b < 24; b++) {
      const px2 = ox + 24 + (b / 23) * (ow - 48);
      const py2 = oy + oh - 34 - host._spec24[b] * (oh - 96);
      if (b === 0) ctx.moveTo(px2, py2); else ctx.lineTo(px2, py2);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.lineTo(ox + ow - 24, oy + oh - 24); ctx.lineTo(ox + 24, oy + oh - 24); ctx.closePath(); ctx.fill();
  } else {
    // Mode 2: Interactive 7-Band Biolite Graphic EQ
    const sw = (ow - 72) / 7;
    for (let b = 0; b < 7; b++) {
      const gx = ox + 36 + (b + 0.5) * sw;
      const norm = (host._a9887Gains[b] + 12) / 24;
      host._drawCarSlider(ctx, gx - 16, oy + 48, 32, oh - 84, norm, {
        ledCol: '#ffffff', action: 'a9887Slider', param: b,
      });
      ctx.font = `700 8px ${CARI_FONT_MONO}`; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
      ctx.fillText(CARI_A9887_LABELS[b], gx, oy + oh - 12);
    }
  }

  host._finishCarLens(ctx, ox, oy, ow, oh, 8, 0.055);
  host._endCarStage(ctx);
}

/* ========================================================================
   3. PIONEER DEH-P9400MP — OEL VINYL TURNTABLE / SHUTTLE / 13-BAND AUTO-EQ
   ======================================================================== */
function _cariDrawPioneerP9400(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARI_FREQ_16, host._spec16, host._peak16, 16);
  _cariUpdateDynamics(host, data);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1100, 360, 'dash');
  host._drawDinBezel(ctx, rx, ry, rw, rh, 'silver', 9);

  const ac = host.accentColor;
  const oel = ac ? ac.hex : '#67e8f9';

  ctx.fillStyle = '#070a10'; ctx.fillRect(rx + 250, ry + 16, rw - 500, 7);
  drawHardwareEmblem(ctx, 'Pioneer', rx + 30, ry + 32, 13, { finish: 'obsidian' });
  ctx.font = `700 8.5px ${CARI_FONT_MONO}`; ctx.fillStyle = '#334155'; ctx.textAlign = 'right';
  ctx.fillText('DEH-P9400MP  //  MULTI-COLOR OEL · 13-BAND AUTO-EQ', rx + rw - 30, ry + 31);

  // Left Blue-Halo Pop-Out Rotary Encoder + Right 4-Way Joystick
  host._drawCarKnob(ctx, rx + 92, ry + 148, 42, host.volume, {
    haloCol: '#38bdf8', haloGlow: 'rgba(56,189,248,0.24)', action: 'volKnob',
  });
  host._drawCarBtn(ctx, rx + 46, ry + 224, 92, 28, 'SOURCE', { fontSize: 8.5, textCol: '#e0f2fe', litBar: oel, action: 'p94ModeNext' });

  const jx = rx + rw - 92, jy = ry + 132;
  ctx.fillStyle = '#0f172a'; ctx.beginPath(); ctx.arc(jx, jy, 44, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = oel; ctx.lineWidth = 1.6; ctx.stroke();
  host._drawCarBtn(ctx, jx - 20, jy - 38, 40, 22, 'UP', { fontSize: 7.5, textCol: '#e0f2fe', action: 'volUp' });
  host._drawCarBtn(ctx, jx - 20, jy + 16, 40, 22, 'DN', { fontSize: 7.5, textCol: '#e0f2fe', action: 'volDown' });
  host._drawCarBtn(ctx, jx - 42, jy - 12, 24, 24, '<', { fontSize: 8, textCol: '#e0f2fe', action: 'prevPreset' });
  host._drawCarBtn(ctx, jx + 18, jy - 12, 24, 24, '>', { fontSize: 8, textCol: '#e0f2fe', action: 'nextPreset' });
  host._drawCarBtn(ctx, rx + rw - 138, ry + 224, 92, 28, host.p94AutoEq ? 'AUTO-EQ*' : 'FLAT', {
    fontSize: 8.5, textCol: host.p94AutoEq ? '#4ef288' : '#cbd5e1', action: 'p94AutoEq',
  });

  // Wide Pure-Ice OEL Organic EL Display
  const ox = rx + 182, oy = ry + 48, ow = rw - 364, oh = 224;
  host._addHit(ox, oy, ow, oh, 'p94ModeNext');
  host._beginCarLens(ctx, ox, oy, ow, oh, '#020914', 8);

  if (host.p94Mode === 0) {
    // Mode 0: Spinning OEL Vinyl Turntable + Dancing Tonearm + 16-Band OEL Floor Spectrum
    const px = ox + 132, py = oy + 124, pr = 74;
    const rot = host._time * (2.4 + host._energy * 2.2);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = oel; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(px, py, pr * 0.68, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(px, py, pr * 0.42, 0, Math.PI * 2); ctx.stroke();
    for (let d = 0; d < 12; d++) {
      const a = rot + (d * Math.PI) / 6;
      ctx.fillStyle = d % 3 === 0 ? '#ffffff' : oel;
      ctx.fillRect(px + Math.cos(a) * (pr - 8) - 2, py + Math.sin(a) * (pr - 8) - 2, 4, 4);
    }
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(px, py, 7, 0, Math.PI * 2); ctx.fill();
    // Dancing Tonearm Pivot
    const tx = ox + 228, ty = oy + 58;
    const armAng = Math.PI * 0.68 - host._bass * 0.14;
    ctx.fillStyle = '#94a3b8'; ctx.beginPath(); ctx.arc(tx, ty, 10, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#e0f2fe'; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx + Math.cos(armAng) * 86, ty + Math.sin(armAng) * 86); ctx.stroke();

    // Right 16-Band High-Contrast Ice-White OEL Bars
    const bx0 = ox + 266, bw = (ow - 288) / 16;
    for (let b = 0; b < 16; b++) {
      const segs = Math.round(host._spec16[b] * 14);
      for (let s = 0; s < segs; s++) {
        ctx.fillStyle = s >= 11 ? '#ffffff' : oel;
        ctx.fillRect(bx0 + b * bw + 2, oy + oh - 18 - (s + 1) * 9, bw - 5, 6);
      }
    }
  } else if (host.p94Mode === 1) {
    // Mode 1: Space Shuttle Orbit over Earth Perspective Horizon Grid
    ctx.strokeStyle = 'rgba(103, 232, 249, 0.35)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(ox + ow * 0.5, oy + oh + 210, 360, -Math.PI * 0.72, -Math.PI * 0.28); ctx.stroke();
    ctx.beginPath(); ctx.arc(ox + ow * 0.5, oy + oh + 240, 360, -Math.PI * 0.72, -Math.PI * 0.28); ctx.stroke();
    const sx = ox + ow * 0.5 + Math.sin(host._time * 0.9) * 140;
    const sy = oy + 98 + Math.cos(host._time * 1.4) * 16 - host._bass * 14;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(sx + 38, sy); ctx.lineTo(sx - 28, sy - 22); ctx.lineTo(sx - 18, sy); ctx.lineTo(sx - 28, sy + 22); ctx.closePath(); ctx.fill();
    ctx.fillStyle = oel;
    ctx.fillRect(sx - 44 - host._energy * 26, sy - 4, 18 + host._energy * 26, 8);
    const bw = (ow - 60) / 16;
    for (let b = 0; b < 16; b++) {
      const bh = host._spec16[b] * 56;
      ctx.fillStyle = oel; ctx.fillRect(ox + 30 + b * bw + 2, oy + oh - 14 - bh, bw - 5, bh);
    }
  } else if (host.p94Mode === 2) {
    // Mode 2: Submarine Sonar Sweep
    const cx = ox + ow * 0.5, cy = oy + 124, sr = 82;
    ctx.strokeStyle = 'rgba(103, 232, 249, 0.28)'; ctx.lineWidth = 1.4;
    for (let r = 1; r <= 3; r++) { ctx.beginPath(); ctx.arc(cx, cy, (sr * r) / 3, 0, Math.PI * 2); ctx.stroke(); }
    const ang = host._time * 2.2;
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * sr, cy + Math.sin(ang) * sr); ctx.stroke();
    for (let b = 0; b < 16; b++) {
      const ba = (b / 16) * Math.PI * 2;
      const br = 22 + host._spec16[b] * (sr - 26);
      ctx.fillStyle = b % 2 ? '#ffffff' : oel;
      ctx.fillRect(cx + Math.cos(ba) * br - 3, cy + Math.sin(ba) * br - 3, 6, 6);
    }
  } else {
    // Mode 3: 13-Band Interactive Auto-EQ Sliders
    const sw = (ow - 64) / 13;
    for (let b = 0; b < 13; b++) {
      const gx = ox + 32 + (b + 0.5) * sw;
      const norm = (host._p94Gains[b] + 12) / 24;
      host._drawCarSlider(ctx, gx - 14, oy + 44, 28, oh - 76, norm, {
        ledCol: oel, action: 'p94Slider', param: b,
      });
      ctx.font = `700 7px ${CARI_FONT_MONO}`; ctx.fillStyle = '#e0f2fe'; ctx.textAlign = 'center';
      ctx.fillText(CARI_P94_LABELS[b], gx, oy + oh - 12);
    }
  }

  host._drawDotText(ctx, `OEL  ${_cariCleanDot(host._trackTitle, 14)}`, ox + 16, oy + 12, 2.2, 0.7, '#ffffff');
  ctx.font = `700 8.5px ${CARI_FONT_MONO}`; ctx.fillStyle = oel; ctx.textAlign = 'right';
  ctx.fillText(`MP3 // AUTO-EQ  ${['VINYL', 'ORBIT', 'SONAR', '13-EQ'][host.p94Mode]}`, ox + ow - 16, oy + 22);

  host._finishCarLens(ctx, ox, oy, ow, oh, 8, 0.065);

  const bLabs = [
    ['ENTERTAINMENT', 'p94ModeNext', 0], ['LOUDNESS', 'dbfb', 0],
    ['1', 'eqPreset', 'flat'], ['2', 'eqPreset', 'sonyClear'],
    ['3', 'eqPreset', 'warm'], ['4', 'eqPreset', 'vocal'],
    ['5', 'eqPreset', 'sub'], ['6', 'p94Mode', 3],
  ];
  let cx2 = ox + 14;
  for (let i = 0; i < bLabs.length; i++) {
    const bw = i < 2 ? 116 : 66;
    host._drawCarBtn(ctx, cx2, ry + 292, bw, 28, bLabs[i][0], {
      fontSize: 8, textCol: i === 0 ? '#ffffff' : oel,
      litBar: i === 0 ? oel : null, action: bLabs[i][1], param: bLabs[i][2],
    });
    cx2 += bw + 10;
  }

  host._endCarStage(ctx);
}

/* ========================================================================
   4. KENWOOD KVT-819DVD — 7" MOTORIZED FLIP-OUT TFT + 1-DIN HIDEAWAY BASE
   ======================================================================== */
function _cariDrawKenwoodKVT819(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARI_FREQ_24, host._spec24, host._peak24, 24);
  _cariUpdateDynamics(host, data);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1060, 590, 'dash');

  const ac = host.accentColor;
  const kCol = ac ? ac.hex : '#38bdf8';

  // Upper 7" 16:9 Widescreen Motorized Monitor Frame
  const mH = 420;
  host._drawDinBezel(ctx, rx, ry, rw, mH, 'piano', 12);
  drawHardwareEmblem(ctx, 'KENWOOD', rx + 32, ry + 24, 12, { finish: 'chrome' });
  ctx.font = `700 8.5px ${CARI_FONT_MONO}`; ctx.fillStyle = kCol; ctx.textAlign = 'right';
  ctx.fillText('KVT-819DVD  //  7" MOTORIZED TOUCHSCREEN · SYSTEM Q-EX', rx + rw - 32, ry + 23);

  const sx = rx + 42, sy = ry + 34, sw = rw - 84, sh = 332;
  host._addHit(sx, sy, sw, sh, 'kvtModeNext');
  host._beginCarLens(ctx, sx, sy, sw, sh, '#040812', 10);

  if (host.kvtMode === 0) {
    // Mode 0: Cyber Drift Telemetry Video (Horizon Highway + Twin Gauge Sweeps + G-Force Crosshair + 24-Band Gradient)
    const hor = sy + 148;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)'; ctx.lineWidth = 1.4;
    for (let l = -5; l <= 5; l++) {
      ctx.beginPath(); ctx.moveTo(sx + sw * 0.5 + l * 16, hor); ctx.lineTo(sx + sw * 0.5 + l * 95, sy + sh); ctx.stroke();
    }
    for (let z = 0; z < 5; z++) {
      const u = (z / 5 + host._time * (0.4 + host._energy * 1.2)) % 1;
      ctx.fillStyle = 'rgba(244, 63, 94, 0.35)';
      ctx.fillRect(sx + 40, hor + u * u * (sh - 150), sw - 80, 2);
    }

    // Left RPM Arc Gauge & Right Boost/Speed Gauge
    for (let g = 0; g < 2; g++) {
      const gx = sx + (g === 0 ? 128 : sw - 128), gy = sy + 128, gr = 68;
      const v = g === 0 ? host._iRpmSmooth : host._iBoostSmooth;
      ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(gx, gy, gr, Math.PI * 0.75, Math.PI * 2.25); ctx.stroke();
      ctx.strokeStyle = g === 0 ? kCol : '#f43f5e'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(gx, gy, gr, Math.PI * 0.75, Math.PI * 0.75 + v * Math.PI * 1.5); ctx.stroke();
      ctx.font = `800 18px ${CARI_FONT_MONO}`; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
      ctx.fillText(g === 0 ? `${Math.round(v * 9000)}` : `${(v * 20.3).toFixed(1)}`, gx, gy + 6);
      ctx.font = `700 8px ${CARI_FONT_MONO}`; ctx.fillStyle = '#94a3b8';
      ctx.fillText(g === 0 ? 'RPM' : 'PSI BOOST', gx, gy + 24);
    }

    // Center G-Force Bullseye Crosshair
    const gx0 = sx + sw * 0.5, gy0 = sy + 114, grad = 52 + host._bass * 12;
    ctx.strokeStyle = 'rgba(255,255,255,0.26)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(gx0, gy0, grad, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(gx0, gy0, grad * 0.5, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(gx0 - grad, gy0); ctx.lineTo(gx0 + grad, gy0); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(gx0, gy0 - grad); ctx.lineTo(gx0, gy0 + grad); ctx.stroke();
    const pxOff = Math.sin(host._time * 2.4) * host._energy * 36;
    const pyOff = -host._bass * 28 + Math.cos(host._time * 1.9) * host._mid * 20;
    ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.arc(gx0 + pxOff, gy0 + pyOff, 6.5, 0, Math.PI * 2); ctx.fill();

    // 24-Band Rainbow TFT Spectrum Floor
    const bw = (sw - 48) / 24;
    for (let b = 0; b < 24; b++) {
      const bh = host._spec24[b] * 118;
      ctx.fillStyle = CARI_KVT_RAINBOW[b % 12];
      ctx.fillRect(sx + 24 + b * bw + 2, sy + sh - 14 - bh, bw - 5, bh);
      if (host._peak24[b] > 0.015) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(sx + 24 + b * bw + 2, sy + sh - 16 - host._peak24[b] * 118, bw - 5, 2.8);
      }
    }
  } else if (host.kvtMode === 1) {
    // Mode 1: Aurora Plasma Ribbons & Glossy Floor Reflection
    const midY = sy + sh * 0.48;
    const cols = ['#22d3ee', '#c084fc', '#fb923c'];
    for (let l = 0; l < 3; l++) {
      ctx.strokeStyle = cols[l]; ctx.lineWidth = 3;
      ctx.beginPath();
      for (let x = 0; x <= 32; x++) {
        const u = x / 32;
        const vy = midY + Math.sin(u * 8 + host._time * (2.2 + l * 0.5)) * (16 + host._energy * 64);
        if (x === 0) ctx.moveTo(sx + 20 + u * (sw - 40), vy);
        else ctx.lineTo(sx + 20 + u * (sw - 40), vy);
      }
      ctx.stroke();
    }
    const bw = (sw - 64) / 24;
    for (let b = 0; b < 24; b++) {
      const bh = host._spec24[b] * 96;
      ctx.fillStyle = kCol; ctx.fillRect(sx + 32 + b * bw + 2, sy + sh - 32 - bh, bw - 5, bh);
      ctx.fillStyle = 'rgba(56,189,248,0.22)'; ctx.fillRect(sx + 32 + b * bw + 2, sy + sh - 30, bw - 5, bh * 0.24);
    }
  } else if (host.kvtMode === 2) {
    // Mode 2: 9-Band Kenwood System Q-EX Touchscreen EQ
    const sw2 = (sw - 84) / 9;
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2.4; ctx.beginPath();
    for (let b = 0; b < 9; b++) {
      const gx = sx + 42 + (b + 0.5) * sw2;
      const norm = (host._kvtGains[b] + 12) / 24;
      const gy = sy + 266 - norm * 176;
      if (b === 0) ctx.moveTo(gx, gy); else ctx.lineTo(gx, gy);
    }
    ctx.stroke();
    for (let b = 0; b < 9; b++) {
      const gx = sx + 42 + (b + 0.5) * sw2;
      const norm = (host._kvtGains[b] + 12) / 24;
      host._drawCarSlider(ctx, gx - 18, sy + 56, 36, 228, norm, {
        ledCol: kCol, action: 'kvtSlider', param: b,
      });
      ctx.font = `700 8.5px ${CARI_FONT_MONO}`; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
      ctx.fillText(CARI_KVT_LABELS[b], gx, sy + sh - 16);
    }
  } else {
    // Mode 3: Twin Clipped Studio Illuminated Analog VU Meters inside 7" TFT
    for (let m = 0; m < 2; m++) {
      const mx = sx + (m === 0 ? 48 : sw * 0.5 + 16), my = sy + 64, mw = sw * 0.5 - 64, mh = 224;
      const val = m === 0 ? host._iVuL : host._iVuR;
      const pk = m === 0 ? host._iVuPkL : host._iVuPkR;
      ctx.save();
      ctx.beginPath(); ctx.roundRect(mx, my, mw, mh, 10); ctx.clip();
      ctx.fillStyle = host._rgrad(ctx, `kvtvm:${m}:${my | 0}`, mx + mw * 0.5, my + mh * 0.45, 20, mx + mw * 0.5, my + mh * 0.45, mw * 0.72, [
        0, '#fef3c7', 0.65, '#f59e0b', 1, '#92400e',
      ]);
      ctx.fillRect(mx, my, mw, mh);
      const pCx = mx + mw * 0.5, pCy = my + mh + 26, arcR = mh * 0.9;
      const a0 = -Math.PI * 0.72, a1 = -Math.PI * 0.28, aRed = a0 + 0.74 * (a1 - a0);
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#1e293b'; ctx.beginPath(); ctx.arc(pCx, pCy, arcR, a0, aRed); ctx.stroke();
      ctx.strokeStyle = '#dc2626'; ctx.beginPath(); ctx.arc(pCx, pCy, arcR, aRed, a1); ctx.stroke();
      const nAng = a0 + Math.min(1, val) * (a1 - a0);
      ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(pCx, pCy); ctx.lineTo(pCx + Math.cos(nAng) * (arcR - 2), pCy + Math.sin(nAng) * (arcR - 2)); ctx.stroke();
      if (pk > 0.02) {
        const pAng = a0 + Math.min(1, pk) * (a1 - a0);
        ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(pCx + Math.cos(pAng) * (arcR - 12), pCy + Math.sin(pAng) * (arcR - 12)); ctx.lineTo(pCx + Math.cos(pAng) * (arcR + 4), pCy + Math.sin(pAng) * (arcR + 4)); ctx.stroke();
      }
      ctx.font = `800 12px ${CARI_FONT_UI}`; ctx.fillStyle = '#1e293b'; ctx.textAlign = 'center';
      ctx.fillText(m === 0 ? 'LEFT dB' : 'RIGHT dB', mx + mw * 0.5, my + mh - 18);
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.roundRect(mx, my, mw, mh, 10); ctx.stroke();
    }
  }

  ctx.fillStyle = 'rgba(2, 6, 18, 0.78)'; ctx.fillRect(sx, sy, sw, 30);
  ctx.font = `700 9.5px ${CARI_FONT_MONO}`; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left';
  ctx.fillText(`DVD VIDEO  //  ${host._trackTitle.slice(0, 26)}`, sx + 16, sy + 20);
  ctx.textAlign = 'right'; ctx.fillStyle = kCol;
  ctx.fillText(`SYSTEM Q-EX   DISP ${host.kvtMode + 1}/4`, sx + sw - 16, sy + 20);
  host._finishCarLens(ctx, sx, sy, sw, sh, 10, 0.06);

  // Softkeys Along Bottom of 7" TFT Bezel
  const sKeys = [
    ['VIDEO MODE', 'kvtModeNext', 0],
    ['SYS Q-EX EQ', 'kvtMode', 2],
    [host._isPlaying ? 'PAUSE' : 'PLAY', 'playPause', 0],
    ['VOL -', 'volDown', 0],
    ['VOL +', 'volUp', 0],
    ['BASS+', 'dbfb', 0],
  ];
  const kbW = (sw - 50) / 6;
  for (let i = 0; i < 6; i++) {
    host._drawCarBtn(ctx, sx + i * (kbW + 10), ry + 378, kbW, 28, sKeys[i][0], {
      fontSize: 8.5, textCol: i < 2 ? kCol : '#e2e8f0',
      litBar: (i === 0 || (i === 1 && host.kvtMode === 2)) ? kCol : null,
      action: sKeys[i][1], param: sKeys[i][2],
    });
  }

  // Lower 1-DIN Hideaway Console Base
  const bY = ry + 436, bH = rh - 436;
  host._drawDinBezel(ctx, rx, bY, rw, bH, 'gunmetal', 8);
  host._drawCarKnob(ctx, rx + 76, bY + bH * 0.5, 34, host.volume, { haloCol: '#f43f5e', action: 'volKnob' });
  ctx.fillStyle = '#04060a'; ctx.fillRect(rx + 180, bY + 28, rw - 420, 10);
  ctx.fillStyle = '#f43f5e'; ctx.fillRect(rx + 184, bY + 32, rw - 428, 2);
  ctx.font = `700 10px ${CARI_FONT_MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center';
  ctx.fillText('MOTORIZED FLIP-OUT IN-DASH MONITOR  //  KVT-819DVD', rx + rw * 0.5 - 30, bY + 96);
  host._drawCarBtn(ctx, rx + rw - 200, bY + 46, 80, 44, 'PREV', { fontSize: 8.5, textCol: '#cbd5e1', action: 'prevPreset' });
  host._drawCarBtn(ctx, rx + rw - 110, bY + 46, 80, 44, 'NEXT', { fontSize: 8.5, textCol: '#cbd5e1', action: 'nextPreset' });

  host._endCarStage(ctx);
}

/* ========================================================================
   5. CLARION DRZ9255 — COPPER CHASSIS TITANIUM & 4-WAY ACTIVE X-OVER DSP
   ======================================================================== */
function _cariDrawClarionDRZ9255(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARI_FREQ_20, host._spec20i, host._peak20i, 20);
  _cariUpdateDynamics(host, data);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1100, 352, 'dash');
  host._drawDinBezel(ctx, rx, ry, rw, rh, 'silver', 9);

  const ac = host.accentColor;
  const whiteOel = ac ? ac.hex : '#f8fafc';

  // Signature Copper Chassis Inlay Trim Lines
  ctx.fillStyle = host._lgrad(ctx, 'drzcop:' + (ry | 0), rx + 24, ry + 12, rx + rw - 24, ry + 12, [
    0, '#78350f', 0.25, '#f59e0b', 0.5, '#fde68a', 0.75, '#f59e0b', 1, '#78350f',
  ]);
  ctx.fillRect(rx + 24, ry + 12, rw - 48, 3);
  ctx.fillRect(rx + 24, ry + rh - 15, rw - 48, 3);

  drawHardwareEmblem(ctx, 'Clarion', rx + 32, ry + 34, 13, { finish: 'obsidian' });
  ctx.font = `700 9px ${CARI_FONT_MONO}`; ctx.fillStyle = '#475569'; ctx.textAlign = 'right';
  ctx.fillText('DRZ9255  //  HX-D2 COPPER 4-WAY DSP REFERENCE', rx + rw - 32, ry + 33);

  // Large Left Knurled Brushed-Silver Dial
  host._drawCarKnob(ctx, rx + 96, ry + 166, 50, host.volume, {
    haloCol: '#f59e0b', haloGlow: 'rgba(245,158,11,0.22)', action: 'volKnob',
  });
  ctx.font = `700 8px ${CARI_FONT_MONO}`; ctx.fillStyle = '#1e293b'; ctx.textAlign = 'center';
  ctx.fillText('MASTER GAIN', rx + 96, ry + 242);

  // Right Pure-White Micro-Keys & Clip LED
  host._drawCarBtn(ctx, rx + rw - 156, ry + 54, 124, 34, 'DISP MODE', { fontSize: 8.5, textCol: '#ffffff', litBar: '#f59e0b', action: 'drzMode' });
  host._drawCarBtn(ctx, rx + rw - 156, ry + 98, 124, 34, host.drzXover ? '4-WAY ACTIVE' : 'DIRECT PASS', { fontSize: 8, textCol: host.drzXover ? '#fde047' : '#cbd5e1', action: 'drzXover' });
  host._drawCarBtn(ctx, rx + rw - 156, ry + 142, 124, 34, host._isPlaying ? 'PAUSE' : 'PLAY', { fontSize: 8.5, textCol: '#ffffff', action: 'playPause' });
  host._drawCarBtn(ctx, rx + rw - 156, ry + 186, 124, 34, 'BASS+', { fontSize: 8.5, textCol: '#fbbf24', action: 'dbfb' });
  host._drawCarBtn(ctx, rx + rw - 156, ry + 230, 124, 34, 'NEXT', { fontSize: 8.5, textCol: '#cbd5e1', action: 'nextPreset' });

  // Center High-Contrast Pure White VFD
  const ox = rx + 186, oy = ry + 48, ow = rw - 376, oh = 248;
  host._addHit(ox, oy, ow, oh, 'drzMode');
  host._beginCarLens(ctx, ox, oy, ow, oh, '#05070b', 8);

  host._drawDotText(ctx, `96KHZ  ${_cariCleanDot(host._trackTitle, 13)}`, ox + 16, oy + 14, 2.2, 0.7, whiteOel);
  ctx.font = `700 8.5px ${CARI_FONT_MONO}`; ctx.fillStyle = '#fbbf24'; ctx.textAlign = 'right';
  ctx.fillText(`24-BIT BURR-BROWN  ${host.drzXover ? 'X-OVER 4W' : 'FLAT'}`, ox + ow - 16, oy + 23);

  if (host.drzMode === 0) {
    // Mode 0: 4-Way Butterworth Crossover Curves + 20-Band White RTA
    const bw = (ow - 40) / 20;
    for (let b = 0; b < 20; b++) {
      const segs = Math.round(host._spec20i[b] * 12);
      for (let s = 0; s < segs; s++) {
        ctx.fillStyle = s >= 10 ? '#fbbf24' : whiteOel;
        ctx.fillRect(ox + 20 + b * bw + 2, oy + oh - 16 - (s + 1) * 11, bw - 5, 8);
      }
    }
    if (host.drzXover) {
      const curves = [
        ['SUB', '#f43f5e', 0.0, 0.25],
        ['LOW', '#fb923c', 0.16, 0.50],
        ['MID', '#4ef288', 0.42, 0.78],
        ['HIGH', '#38bdf8', 0.70, 1.0],
      ];
      for (let c = 0; c < curves.length; c++) {
        const [lbl, col, u0, u1] = curves[c];
        const mid = (u0 + u1) * 0.5;
        ctx.strokeStyle = col; ctx.lineWidth = 2.2;
        ctx.beginPath();
        for (let k = 0; k <= 16; k++) {
          const u = u0 + (k / 16) * (u1 - u0);
          const arch = Math.sin(((u - u0) / (u1 - u0)) * Math.PI);
          const x = ox + 24 + u * (ow - 48);
          const y = oy + 136 - arch * 82;
          if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.font = `700 8px ${CARI_FONT_MONO}`; ctx.fillStyle = col; ctx.textAlign = 'center';
        ctx.fillText(lbl, ox + 24 + mid * (ow - 48), oy + 46);
      }
    }
  } else if (host.drzMode === 1) {
    // Mode 1: Dual-Mono Precision Peak-Hold dB Bargraphs
    for (let ch = 0; ch < 2; ch++) {
      const y = oy + 84 + ch * 64;
      const val = ch === 0 ? host._iVuL : host._iVuR;
      const pk = ch === 0 ? host._iVuPkL : host._iVuPkR;
      ctx.font = `800 10px ${CARI_FONT_MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'left';
      ctx.fillText(ch === 0 ? 'L-CH' : 'R-CH', ox + 24, y + 18);
      const bx0 = ox + 74, tw = ow - 104, segs = 28, sw = tw / segs;
      const lit = Math.round(val * segs), pkIdx = Math.round(pk * segs);
      for (let s = 0; s < segs; s++) {
        const on = s < lit || s === pkIdx;
        ctx.fillStyle = !on ? 'rgba(255,255,255,0.08)' : (s >= 23 ? '#ef4444' : (s >= 18 ? '#fbbf24' : '#ffffff'));
        ctx.fillRect(bx0 + s * sw + 1, y, sw - 3, 24);
      }
    }
    ctx.font = `700 8px ${CARI_FONT_MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center';
    ctx.fillText('-60 dB        -30 dB        -12 dB        0 dB        +3 dB', ox + ow * 0.5 + 24, oy + 206);
  } else {
    // Mode 2: 5-Band Parametric EQ Sliders
    const sw = (ow - 96) / 5;
    for (let b = 0; b < 5; b++) {
      const gx = ox + 48 + (b + 0.5) * sw;
      const norm = (host._drzGains[b] + 12) / 24;
      host._drawCarSlider(ctx, gx - 20, oy + 46, 40, oh - 82, norm, {
        ledCol: '#fbbf24', action: 'drzSlider', param: b,
      });
      ctx.font = `700 8.5px ${CARI_FONT_MONO}`; ctx.fillStyle = whiteOel; ctx.textAlign = 'center';
      ctx.fillText(CARI_DRZ_LABELS[b], gx, oy + oh - 12);
    }
  }

  host._finishCarLens(ctx, ox, oy, ow, oh, 8, 0.055);
  host._endCarStage(ctx);
}

/* ========================================================================
   6. SONY MOBILE ES XR-C900 + XDP-4000X — COPPER CHASSIS DUAL-DIN DSP STACK
   ======================================================================== */
function _cariDrawSonyXRC900(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARI_FREQ_16, host._spec16, host._peak16, 16);
  _cariUpdateDynamics(host, data);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1060, 588, 'dash');

  const esCol = host.accentColor ? host.accentColor.hex : (host.xrcIlm === 0 ? '#ff9d2e' : '#4ef288');
  const esSec = '#38bdf8';

  // Upper 1-DIN: Sony XR-C900 Copper Reference Receiver
  const uH = 266;
  host._drawDinBezel(ctx, rx, ry, rw, uH, 'gunmetal', 8);
  ctx.fillStyle = '#b45309'; ctx.fillRect(rx + 26, ry + 14, rw - 52, 2);
  const sonyW = drawSonyLogo(ctx, rx + 32, ry + 36, 13, { finish: 'copper' }) || 74;
  ctx.font = `italic 700 12px ${CARI_FONT_SERIF}`; ctx.fillStyle = '#fbbf24'; ctx.textAlign = 'left';
  ctx.fillText('Mobile ES', rx + 32 + Math.ceil(sonyW) + 10, ry + 36);
  ctx.font = `700 8.5px ${CARI_FONT_MONO}`; ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'right';
  ctx.fillText('XR-C900  //  COPPER CHASSIS D-TAPE REFERENCE DECK', rx + rw - 32, ry + 35);

  host._drawCarKnob(ctx, rx + 88, ry + 142, 42, host.volume, { haloCol: esCol, action: 'volKnob' });

  // Cassette/CD Window + Track Display
  const tx = rx + 178, ty = ry + 54, tw = rw - 386, th = 166;
  host._beginCarLens(ctx, tx, ty, tw, th, '#080503', 8);
  for (let r = 0; r < 2; r++) {
    const cx = tx + 64 + r * 92, cy = ty + th * 0.54, rr = 24;
    ctx.strokeStyle = esCol; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke();
    const spin = host._time * (host._isPlaying ? 3.2 : 0.4);
    for (let t = 0; t < 4; t++) {
      const a = spin + (t * Math.PI) / 2;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(cx + Math.cos(a) * 14 - 2, cy + Math.sin(a) * 14 - 2, 4, 4);
    }
  }
  host._drawDotText(ctx, `ES  ${_cariCleanDot(host._trackTitle, 11)}`, tx + 220, ty + 48, 2.3, 0.7, esCol);
  ctx.font = `700 9.5px ${CARI_FONT_MONO}`; ctx.fillStyle = esSec; ctx.textAlign = 'left';
  ctx.fillText('OPTICAL DIGITAL  //  DOLBY S  //  44.1kHz', tx + 220, ty + 96);
  ctx.fillStyle = '#fde68a';
  ctx.fillText(`VOLUME ${Math.round(host.volume * 50)}   DSP XDP-4000X LINKED`, tx + 220, ty + 122);
  host._finishCarLens(ctx, tx, ty, tw, th, 8, 0.06);

  host._drawCarBtn(ctx, rx + rw - 178, ry + 56, 146, 36, 'ILLUM (AMB/GRN)', { fontSize: 8.5, textCol: esCol, litBar: esCol, action: 'xrcIlm' });
  host._drawCarBtn(ctx, rx + rw - 178, ry + 102, 146, 36, 'DSP DISPLAY', { fontSize: 8.5, textCol: esSec, action: 'xrcMode' });
  host._drawCarBtn(ctx, rx + rw - 178, ry + 148, 146, 36, host._isPlaying ? 'PAUSE' : 'PLAY', { fontSize: 8.5, textCol: '#ffffff', action: 'playPause' });
  host._drawCarBtn(ctx, rx + rw - 178, ry + 194, 146, 36, 'NEXT', { fontSize: 8.5, textCol: '#cbd5e1', action: 'nextPreset' });

  // Lower 1-DIN: Sony XDP-4000X Competition DSP + 10 Draggable Sliders
  const lY = ry + uH + 18, lH = rh - uH - 18;
  host._drawDinBezel(ctx, rx, lY, rw, lH, 'gunmetal', 8);
  ctx.fillStyle = '#b45309'; ctx.fillRect(rx + 26, lY + 12, rw - 52, 2);

  // Left Dual-Color Amber + Cyan FL Lens
  const fx = rx + 28, fy = lY + 26, fw = rw - 500, fh = lH - 48;
  host._addHit(fx, fy, fw, fh, 'xrcMode');
  host._beginCarLens(ctx, fx, fy, fw, fh, '#060504', 8);
  host._drawDotText(ctx, `XDP-4000X  ${['RTA', 'STAGE', 'PEAK'][host.xrcMode]}`, fx + 14, fy + 12, 2.0, 0.6, esCol);

  if (host.xrcMode === 0) {
    const bw = (fw - 32) / 16;
    for (let b = 0; b < 16; b++) {
      const segs = Math.round(host._spec16[b] * 12);
      for (let s = 0; s < segs; s++) {
        ctx.fillStyle = s >= 9 ? esCol : esSec;
        ctx.fillRect(fx + 16 + b * bw + 2, fy + fh - 16 - (s + 1) * 14, bw - 5, 10);
      }
    }
  } else if (host.xrcMode === 1) {
    const cx = fx + fw * 0.5, cy = fy + fh * 0.56, r = 84;
    ctx.strokeStyle = 'rgba(56,189,248,0.28)'; ctx.lineWidth = 1.4;
    for (let k = 1; k <= 3; k++) { ctx.beginPath(); ctx.arc(cx, cy, (r * k) / 3, 0, Math.PI * 2); ctx.stroke(); }
    ctx.strokeStyle = esCol; ctx.lineWidth = 2.4; ctx.beginPath();
    for (let b = 0; b < 16; b++) {
      const a = (b / 16) * Math.PI * 2 - Math.PI * 0.5;
      const rad = 18 + host._spec16[b] * (r - 18);
      if (b === 0) ctx.moveTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
      else ctx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
    }
    ctx.closePath(); ctx.stroke();
  } else {
    for (let ch = 0; ch < 2; ch++) {
      const by = fy + 80 + ch * 72;
      const val = ch === 0 ? host._iVuL : host._iVuR;
      const pk = ch === 0 ? host._iVuPkL : host._iVuPkR;
      ctx.font = `700 9px ${CARI_FONT_MONO}`; ctx.fillStyle = esSec; ctx.textAlign = 'left';
      ctx.fillText(ch === 0 ? 'L-OUT' : 'R-OUT', fx + 18, by + 20);
      const sx0 = fx + 72, tw = fw - 96, segs = 22, sw = tw / segs;
      const lit = Math.round(val * segs), pkIdx = Math.round(pk * segs);
      for (let s = 0; s < segs; s++) {
        ctx.fillStyle = (s < lit || s === pkIdx) ? (s >= 17 ? '#ef4444' : esCol) : 'rgba(255,255,255,0.08)';
        ctx.fillRect(sx0 + s * sw + 1, by, sw - 3, 28);
      }
    }
  }
  host._finishCarLens(ctx, fx, fy, fw, fh, 8, 0.06);

  // Right 10-Band Directly Draggable Mobile ES Sliders
  const sx0 = rx + rw - 454, sTot = 428, sw = sTot / 10;
  for (let b = 0; b < 10; b++) {
    const gx = sx0 + (b + 0.5) * sw;
    const norm = (host._xrcGains[b] + 12) / 24;
    host._drawCarSlider(ctx, gx - 16, lY + 28, 32, lH - 64, norm, {
      ledCol: esCol, action: 'xrcSlider', param: b,
    });
    ctx.font = `700 7px ${CARI_FONT_MONO}`; ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'center';
    ctx.fillText(CARI_XRC_LABELS[b], gx, lY + lH - 12);
  }

  host._endCarStage(ctx);
}

/* ========================================================================
   7. JDM HONDA S2000 AP1 DIGITAL CLUSTER & CENTER TUNNEL CONSOLE
   ======================================================================== */
function _cariDrawS2000Cluster(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARI_FREQ_16, host._spec16, host._peak16, 16);
  _cariUpdateDynamics(host, data);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1080, 596, 'jdm');

  const amb = host.accentColor ? host.accentColor.hex : '#ff7b1c';
  const red = '#ef4444';

  // Upper Curved Sculpted Instrument Binnacle (S2000 AP1 F1 Ribbon Tach)
  const uH = 304;
  ctx.fillStyle = '#07090d';
  ctx.beginPath(); ctx.roundRect(rx, ry, rw, uH, 32); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 2; ctx.stroke();

  const bx = rx + 26, by = ry + 20, bw = rw - 52, bh = uH - 40;
  host._beginCarLens(ctx, bx, by, bw, bh, '#030406', 22);

  // Formula-1 Sweeping LED Tachometer Ribbon Across Arch
  const segCount = 48;
  const maxK = host.s2kScale === 0 ? 9 : (host.s2kScale === 1 ? 8 : 11);
  const litSegs = Math.round(host._iRpmSmooth * segCount);
  const redStart = Math.round(segCount * (host.s2kScale === 2 ? 0.82 : 0.80));
  for (let i = 0; i < segCount; i++) {
    const u = i / (segCount - 1);
    const sx = bx + 86 + u * (bw - 172);
    // Arch sweeps up sharply then plateaus into redline
    const sy = by + 132 - Math.sin(Math.min(1, u * 1.18) * Math.PI * 0.5) * 86;
    const on = i < litSegs;
    const isRed = i >= redStart;
    ctx.fillStyle = !on ? (isRed ? 'rgba(239,68,68,0.14)' : 'rgba(255,123,28,0.10)') : (isRed ? red : amb);
    ctx.fillRect(sx - 5, sy, 10, isRed ? 24 : 18);
  }
  ctx.font = `800 10px ${CARI_FONT_MONO}`; ctx.textAlign = 'center';
  for (let k = 0; k <= maxK; k++) {
    const u = k / maxK;
    const lx = bx + 86 + u * (bw - 172);
    const ly = by + 166 - Math.sin(Math.min(1, u * 1.18) * Math.PI * 0.5) * 86;
    ctx.fillStyle = k >= maxK - 1 ? '#f87171' : '#e2e8f0';
    ctx.fillText(String(k), lx, ly + 8);
  }
  ctx.font = `700 8px ${CARI_FONT_MONO}`; ctx.fillStyle = '#94a3b8';
  ctx.fillText(`x1000 r/min  //  ${['AP1 9K', 'AP2 8K', 'SPOON 11K'][host.s2kScale]}`, bx + bw * 0.5, by + 26);

  // VTEC Shift Engagement Lamp
  const vtecOn = host._iRpmSmooth > 0.56;
  ctx.fillStyle = vtecOn ? '#dc2626' : '#1f080a';
  ctx.beginPath(); ctx.roundRect(bx + bw * 0.5 - 38, by + 98, 76, 22, 4); ctx.fill();
  ctx.font = `800 11px ${CARI_FONT_MONO}`; ctx.fillStyle = vtecOn ? '#ffffff' : '#57191f'; ctx.textAlign = 'center';
  ctx.fillText('VTEC', bx + bw * 0.5, by + 113);

  // Massive Glowing Digital Speedometer Readout
  const speed = host._iRpmSmooth < 0.002 ? 0 : Math.round(host._iRpmSmooth * (host.s2kKmh ? 246 : 152));
  const spStr = String(speed).padStart(3, ' ');
  for (let d = 0; d < 3; d++) {
    host._draw7Seg(ctx, spStr[d], bx + bw * 0.5 - 78 + d * 54, by + 134, 42, 74, amb, 'rgba(255,123,28,0.06)');
  }
  ctx.font = `700 11px ${CARI_FONT_MONO}`; ctx.fillStyle = '#fde68a';
  ctx.fillText(host.s2kKmh ? 'KM/H' : 'MPH', bx + bw * 0.5 + 114, by + 202);

  // Left TEMP & Right FUEL Vertical Segmented Gauges
  for (let side = 0; side < 2; side++) {
    const gx = side === 0 ? bx + 24 : bx + bw - 54;
    ctx.font = `700 8px ${CARI_FONT_MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center';
    ctx.fillText(side === 0 ? 'TEMP' : 'FUEL', gx + 15, by + 56);
    const bars = side === 0 ? 7 : 9;
    for (let r = 0; r < 10; r++) {
      ctx.fillStyle = r < bars ? (side === 0 && r >= 8 ? red : amb) : 'rgba(255,255,255,0.08)';
      ctx.fillRect(gx, by + bh - 34 - r * 14, 30, 10);
    }
  }
  host._finishCarLens(ctx, bx, by, bw, bh, 22, 0.055);

  // Lower Integrated JDM Double-DIN Audio Head Unit
  const lY = ry + uH + 18, lH = rh - uH - 18;
  host._drawDinBezel(ctx, rx, lY, rw, lH, 'gunmetal', 10);
  host._drawCarKnob(ctx, rx + 82, lY + lH * 0.5, 42, host.volume, { haloCol: amb, haloGlow: 'rgba(255,123,28,0.22)', action: 'volKnob' });

  const ox = rx + 168, oy = lY + 26, ow = rw - 380, oh = lH - 52;
  host._addHit(ox, oy, ow, oh, 's2kDeckMode');
  host._beginCarLens(ctx, ox, oy, ow, oh, '#060403', 8);
  host._drawDotText(ctx, `S2K  ${_cariCleanDot(host._trackTitle, 14)}`, ox + 16, oy + 14, 2.2, 0.7, amb);

  if (host.s2kDeckMode === 0) {
    const bbw = (ow - 36) / 16;
    for (let b = 0; b < 16; b++) {
      const segs = Math.round(host._spec16[b] * 11);
      for (let s = 0; s < segs; s++) {
        ctx.fillStyle = s >= 9 ? red : (s >= 6 ? '#fde047' : amb);
        ctx.fillRect(ox + 18 + b * bbw + 2, oy + oh - 16 - (s + 1) * 12, bbw - 5, 8);
      }
    }
  } else if (host.s2kDeckMode === 1) {
    const tL = data?.timeL;
    ctx.strokeStyle = amb; ctx.lineWidth = 2.4; ctx.beginPath();
    for (let i = 0; i < 96; i++) {
      const u = i / 95;
      const sample = (tL && host._energy > 0.002) ? tL[(u * (tL.length - 1)) | 0] : 0;
      const y = oy + oh * 0.56 - sample * 64;
      if (i === 0) ctx.moveTo(ox + 18 + u * (ow - 36), y); else ctx.lineTo(ox + 18 + u * (ow - 36), y);
    }
    ctx.stroke();
  } else {
    for (let ch = 0; ch < 2; ch++) {
      const val = ch === 0 ? host._iVuL : host._iVuR;
      const y = oy + 82 + ch * 54;
      const segs = 24, lit = Math.round(val * segs), sw = (ow - 64) / segs;
      for (let s = 0; s < segs; s++) {
        ctx.fillStyle = s < lit ? (s >= 19 ? red : amb) : 'rgba(255,255,255,0.07)';
        ctx.fillRect(ox + 32 + s * sw + 1, y, sw - 3, 24);
      }
    }
  }
  host._finishCarLens(ctx, ox, oy, ow, oh, 8, 0.06);

  const dBtns = [
    ['TACH SCALE', 's2kScale', 0],
    [host.s2kKmh ? 'KM/H' : 'MPH', 's2kKmh', 0],
    ['DECK VIEW', 's2kDeckMode', 0],
    ['BASS+', 'dbfb', 0],
    [host._isPlaying ? 'PAUSE' : 'PLAY', 'playPause', 0],
  ];
  for (let i = 0; i < dBtns.length; i++) {
    host._drawCarBtn(ctx, rx + rw - 178, lY + 26 + i * 44, 146, 36, dBtns[i][0], {
      fontSize: 8.5, textCol: i === 0 ? amb : '#e2e8f0', litBar: i === 2 ? amb : null,
      action: dBtns[i][1], param: dBtns[i][2],
    });
  }

  host._endCarStage(ctx);
}

/* ========================================================================
   8. AUDIOCONTROL SA-3055 + THE EPICENTER — 30-BAND 1/3-OCTAVE RTA RACK
   ======================================================================== */
function _cariDrawAudioControlEQS(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARI_FREQ_30, host._spec30, host._peak30, 30);
  _cariUpdateDynamics(host, data);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1060, 592, 'dash');

  const acCol = host.accentColor ? host.accentColor.hex : '#38bdf8';

  // Upper Rack: AudioControl SA-3055 30-Band 1/3-Octave Competition Real-Time Analyzer
  const uH = 282;
  host._drawDinBezel(ctx, rx, ry, rw, uH, 'gunmetal', 8);
  // Iconic Electric-Blue Silkscreen Horizontal Rule
  ctx.fillStyle = acCol; ctx.fillRect(rx + 26, ry + 38, rw - 52, 2);
  drawHardwareEmblem(ctx, 'AudioControl', rx + 28, ry + 28, 15, { finish: 'chrome' });
  ctx.font = `700 9px ${CARI_FONT_MONO}`; ctx.fillStyle = acCol; ctx.textAlign = 'right';
  ctx.fillText('SA-3055  //  1/3-OCTAVE REAL-TIME COMPETITION ANALYZER', rx + rw - 28, ry + 27);

  // Full 30-Band Tri-Color Green / Amber / Red LED Matrix Screen
  const sx = rx + 28, sy = ry + 48, sw = rw - 178, sh = uH - 70;
  host._beginCarLens(ctx, sx, sy, sw, sh, '#030508', 6);
  const bw = (sw - 42) / 30;
  const rows = 14;
  for (let b = 0; b < 30; b++) {
    const val = host._spec30[b];
    const pk = host._peak30[b];
    const lit = Math.round(val * rows);
    const pkSeg = Math.min(rows - 1, Math.round(pk * rows));
    const bx = sx + 28 + b * bw;
    for (let r = 0; r < rows; r++) {
      const on = r < lit || (r === pkSeg && pk > 0.015);
      ctx.fillStyle = !on ? 'rgba(255,255,255,0.06)'
        : (r === pkSeg && r >= lit ? '#ffffff' : (r >= 11 ? '#ef4444' : (r >= 7 ? '#facc15' : '#4ef288')));
      ctx.fillRect(bx + 1, sy + sh - 24 - (r + 1) * 12.2, bw - 3, 9.2);
    }
    if (CARI_AC30_LABS[b]) {
      ctx.font = `700 7px ${CARI_FONT_MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center';
      ctx.fillText(CARI_AC30_LABS[b], bx + bw * 0.45, sy + sh - 8);
    }
  }
  // Left dB Axis Markers
  ctx.font = `700 7px ${CARI_FONT_MONO}`; ctx.fillStyle = acCol; ctx.textAlign = 'left';
  ctx.fillText('+6', sx + 6, sy + 26);
  ctx.fillText('0', sx + 8, sy + 72);
  ctx.fillText('-12', sx + 4, sy + 148);
  host._finishCarLens(ctx, sx, sy, sw, sh, 6, 0.05);

  const decays = ['FAST', 'SLOW', 'PEAK HOLD'];
  for (let i = 0; i < 3; i++) {
    host._drawCarBtn(ctx, rx + rw - 134, ry + 56 + i * 68, 106, 52, decays[i], {
      fontSize: 8.5,
      textCol: host.acDecay === i ? '#ffffff' : '#94a3b8',
      litBar: host.acDecay === i ? acCol : null,
      action: 'acDecay',
    });
  }

  // Lower Rack: AudioControl The Epicenter + 6-Band Concert EQ
  const lY = ry + uH + 18, lH = rh - uH - 18;
  host._drawDinBezel(ctx, rx, lY, rw, lH, 'gunmetal', 8);
  ctx.fillStyle = acCol; ctx.fillRect(rx + 26, lY + 38, rw - 52, 2);
  ctx.font = `800 13px ${CARI_FONT_UI}`; ctx.fillStyle = acCol; ctx.textAlign = 'left';
  ctx.fillText('THE EPICENTER  //  SUB-HARMONIC BASS RESTORATION + CONCERT EQ', rx + 28, lY + 28);
  host._drawCarBtn(ctx, rx + rw - 178, lY + 8, 150, 26, host.acEpicenter ? 'EPICENTER: ON' : 'BYPASS', {
    fontSize: 8, textCol: host.acEpicenter ? '#4ef288' : '#94a3b8', litBar: host.acEpicenter ? acCol : null, action: 'acEpicenter',
  });

  // Left: Dual Large Machined Silver WIDE & SWEEP Knobs
  host._drawCarKnob(ctx, rx + 88, lY + 124, 42, host.acWide, { haloCol: acCol, action: 'acWideKnob' });
  ctx.font = `700 8.5px ${CARI_FONT_MONO}`; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
  ctx.fillText('WIDE', rx + 88, lY + 188);

  host._drawCarKnob(ctx, rx + 206, lY + 124, 42, host.acSweep, { haloCol: '#fbbf24', action: 'acSweepKnob' });
  ctx.font = `700 8.5px ${CARI_FONT_MONO}`; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
  ctx.fillText(`SWEEP ${Math.round(27 + host.acSweep * 36)}Hz`, rx + 206, lY + 188);

  // Center-Left Live Sub-Harmonic Wave Scope Window
  const wx = rx + 278, wy = lY + 56, ww = 286, wh = lH - 82;
  host._beginCarLens(ctx, wx, wy, ww, wh, '#030812', 6);
  const tL = data?.timeL || data?.waveMain;
  ctx.strokeStyle = acCol; ctx.lineWidth = 2.6; ctx.beginPath();
  const wScale = (host.acEpicenter ? 520 : 280) * (0.4 + host._bass * 0.9);
  for (let i = 0; i < 84; i++) {
    const u = i / 83;
    const raw = (tL && host._energy > 0.001) ? tL[(u * (tL.length - 1)) | 0] : 0;
    const y = Math.max(wy + 24, Math.min(wy + wh - 10, wy + wh * 0.54 - raw * wScale));
    if (i === 0) ctx.moveTo(wx + 10 + u * (ww - 20), y); else ctx.lineTo(wx + 10 + u * (ww - 20), y);
  }
  ctx.stroke();
  ctx.font = `700 8px ${CARI_FONT_MONO}`; ctx.fillStyle = acCol; ctx.textAlign = 'left';
  ctx.fillText('SUB-BASS RESTORATION WAVE', wx + 12, wy + 18);
  host._finishCarLens(ctx, wx, wy, ww, wh, 6, 0.05);

  // Right: 6 Draggable AudioControl Concert EQ Sliders
  const eqX = rx + 592, eqW = rw - 620, bsw = eqW / 6;
  for (let b = 0; b < 6; b++) {
    const gx = eqX + (b + 0.5) * bsw;
    const norm = (host._acGains[b] + 12) / 24;
    host._drawCarSlider(ctx, gx - 20, lY + 52, 40, lH - 90, norm, {
      ledCol: acCol, action: 'acSlider', param: b,
    });
    ctx.font = `700 8px ${CARI_FONT_MONO}`; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
    ctx.fillText(CARI_AC_LABELS[b], gx, lY + lH - 14);
  }

  host._endCarStage(ctx);
}
