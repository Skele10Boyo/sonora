import { drawHardwareEmblem, drawSonyLogo } from './brand-emblems.js';
// Sonora — Legendary Competition Car Decks, Dual-DIN Stacks & Concept Cockpit Displays
// 8 1:1 photorealistic interactive automotive visualizers:
// Pioneer DEX-P99RS Reference OEL, McIntosh MPM4000+MX406 Dual-DIN, Alpine 7909J+3347 Pull-Out Stack,
// Pioneer Carrozzeria FH-P999MDR JDM 2-DIN, 1984 Turbo-Digital KITT Voice & CRT Concept Dash,
// Hypercar 12.3" Carbon Panoramic OLED HUD, Blaupunkt Bremen SQR 46 + BEA 80 Autobahn Stack,
// and Denon DCT-Z1 Copper-Chassis Reference Deck.
// Strictly zero per-frame allocations, zero ctx.shadowBlur, monotonic silence decay.

const CARL_FONT_UI = '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const CARL_FONT_MONO = '"JetBrains Mono", "SF Mono", "Cascadia Mono", ui-monospace, monospace';
const CARL_FONT_SERIF = 'Georgia, "Times New Roman", serif';

// Unique array lengths (31, 32, 13, 10, 16) avoid any collision with _binLutCache
const CARL_FREQ_31 = [
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500,
  630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000,
  10000, 12500, 16000, 19000,
];
const CARL_FREQ_32 = [
  24, 30, 38, 48, 60, 75, 95, 120, 150, 190, 240, 300, 380, 480, 600, 760,
  960, 1200, 1520, 1920, 2400, 3050, 3850, 4850, 6100, 7700, 9600, 12000,
  14200, 16000, 17800, 19200,
];
const CARL_FREQ_16 = [
  40, 63, 100, 160, 250, 400, 630, 1000, 1500, 2200, 3200, 4600, 6500, 9200, 12500, 16000,
];
const CARL_FREQ_12 = [40, 80, 160, 315, 630, 1250, 2500, 5000, 8000, 10000, 12500, 16000];
const CARL_FREQ_7 = [50, 125, 300, 800, 2000, 4000, 12000];

const CARL_P99_LABELS = ['50', '100', '200', '400', '800', '1.6k', '3.1k', '6.3k', '10k', '16k'];
const CARL_P99_TO_5 = [0, 0, 1, 1, 2, 2, 3, 4, 4, 4];

const CARL_CARR_LABELS = ['50', '80', '125', '200', '315', '500', '800', '1.2k', '2k', '3.1k', '5k', '8k', '12k'];
const CARL_CARR_TO_5 = [0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4];

const CARL_7_LABELS_ALP = ['60', '150', '400', '1k', '2.5k', '6k', '15k'];
const CARL_7_LABELS_BLAU = ['60', '160', '400', '1k', '2.5k', '6.3k', '15k'];
const CARL_7_LABELS_HUD = ['50', '125', '315', '800', '2.2k', '6k', '16k'];
const CARL_7_TO_5 = [0, 1, 1, 2, 3, 4, 4];

const CARL_KITT_COLS = [
  '#dc2626', '#ef4444', '#f87171', '#f97316', '#fbbf24',
  '#facc15', '#fbbf24', '#f97316', '#ef4444', '#dc2626',
];
const CARL_GLASS_RAINBOW = [
  '#38bdf8', '#22d3ee', '#2dd4bf', '#34d399', '#4ade80', '#a3e635',
  '#facc15', '#fbbf24', '#fb923c', '#f472b6', '#c084fc', '#818cf8',
];

/* ---------------- State Initialization & Reset ---------------- */
export function initCarLegendState(host) {
  host._spec31 = new Float32Array(31);
  host._peak31 = new Float32Array(31);
  host._spec32 = new Float32Array(32);
  host._peak32 = new Float32Array(32);
  host._spec10 = new Float32Array(10);
  host._peak10 = new Float32Array(10);
  host._kittVoice = new Float32Array(3);

  host._lVuL = 0;
  host._lVuR = 0;
  host._lVuPkL = 0;
  host._lVuPkR = 0;

  host._p99Gains = new Float32Array([2.5, 2.0, 0.5, -1.0, -0.5, 0.5, 1.5, 2.5, 3.0, 2.0]);
  host._alp7909Gains = new Float32Array([3.5, 2.0, -0.5, 0.0, 1.5, 3.0, 2.5]);
  host._carrGains = new Float32Array([3.5, 3.0, 2.0, 0.5, -1.0, -1.5, 0.0, 1.0, 2.0, 2.5, 3.5, 3.0, 2.0]);
  host._hudGains = new Float32Array([3.0, 2.0, 0.0, -0.5, 1.5, 2.5, 2.0]);
  host._blauGains = new Float32Array([4.0, 2.5, 0.5, -1.0, 1.0, 2.5, 3.0]);

  host._mxBass = 0.58;
  host._mxTreb = 0.54;
  host._denTone = 0.52;

  host.p99Mode = 0;    // 0: 31-Band Reference OEL, 1: OEL L/R Level Bars, 2: 10-Band EQ, 3: Scope/Diamond
  host.p99Xover = true;
  host.p99SelBand = 2;

  host.mxPreset = 1;
  host.mxLoud = true;

  host.alp7909Ilm = 0; // 0: Emerald Chiclet, 1: Euro Amber
  host.alp7909Preset = 1;
  host.alp7909Bbe = true;

  host.carrMode = 0;   // 0: Spinning CD/MD + VFD RTA, 1: Space Cruiser Grid, 2: Dual Scope + DSP Room, 3: 13-Band SFEQ
  host.carrRoom = 0;

  host.kittMode = 0;   // 0: AUTO (Terrain CRT), 1: PURSUIT (Oscilloscope), 2: NORMAL (Vector Radar)
  host.kittVoiceOn = true;

  host.hudMode = 0;    // 0: 3D Aurora + 32-Band Mirror, 1: 32-Band Glass Wall, 2: 7-Band Touch EQ, 3: Wave/Radar
  host.hudDrive = 1;   // 0: COMFORT, 1: SPORT, 2: TRACK

  host.blauIlm = 0;    // 0: Autobahn Amber, 1: Emerald
  host.blauDolby = true;

  host.denMode = 0;    // 0: 16-Band Studio VFD + Bargraph, 1: Champagne VUs, 2: Alpha-24 Scope
  host.denIlm = 0;     // 0: Champagne Amber, 1: Pure White, 2: Sapphire
  host.denAlpha = true;
}

export function resetCarLegendState(host) {
  if (!host._spec31) return;
  host._spec31.fill(0); host._peak31.fill(0);
  host._spec32.fill(0); host._peak32.fill(0);
  host._spec10.fill(0); host._peak10.fill(0);
  host._kittVoice.fill(0);
  host._lVuL = 0;
  host._lVuR = 0;
  host._lVuPkL = 0;
  host._lVuPkR = 0;
}

/* ---------------- Pointer, Drag, Wheel & Action Routing ---------------- */
export function handleCarLegendDrag(host, h, dy, u, db) {
  switch (h.action) {
    case 'p99Slider':
      host.p99SelBand = h.param;
      host._p99Gains[h.param] = db;
      host.onAction?.('eqBand', { band: CARL_P99_TO_5[h.param], db });
      return true;
    case 'alp7909Slider':
      host._alp7909Gains[h.param] = db;
      host.onAction?.('eqBand', { band: CARL_7_TO_5[h.param], db });
      return true;
    case 'carrSlider':
      host._carrGains[h.param] = db;
      host.onAction?.('eqBand', { band: CARL_CARR_TO_5[h.param], db });
      return true;
    case 'hudSlider':
      host._hudGains[h.param] = db;
      host.onAction?.('eqBand', { band: CARL_7_TO_5[h.param], db });
      return true;
    case 'blauSlider':
      host._blauGains[h.param] = db;
      host.onAction?.('eqBand', { band: CARL_7_TO_5[h.param], db });
      return true;
    case 'mxBass':
      host._mxBass = u;
      host.onAction?.('eqBand', { band: 0, db: Math.round((u - 0.5) * 24) / 2 });
      return true;
    case 'mxTreb':
      host._mxTreb = u;
      host.onAction?.('eqBand', { band: 4, db: Math.round((u - 0.5) * 24) / 2 });
      return true;
    case 'denTone':
      host._denTone = u;
      host.onAction?.('eqBand', { band: 4, db: Math.round((u - 0.5) * 18) / 2 });
      return true;
    default:
      return false;
  }
}

export function handleCarLegendAction(host, h) {
  switch (h.action) {
    case 'p99Mode':
      host.p99Mode = h.param !== undefined && typeof h.param === 'number' && h.param < 4 && h.param >= 0 && h.param !== host.p99Mode
        ? h.param : ((host.p99Mode + 1) % 4);
      host.onAction?.('toast', `P99RS OEL: ${['31-Band Competition RTA', 'OEL Horizontal Meters', '10-Band EQ Sculptor', 'Stereo Vector Scope'][host.p99Mode]}`);
      return true;
    case 'p99ModeNext':
      host.p99Mode = (host.p99Mode + 1) % 4;
      host.onAction?.('toast', `P99RS OEL: ${['31-Band Competition RTA', 'OEL Horizontal Meters', '10-Band EQ Sculptor', 'Stereo Vector Scope'][host.p99Mode]}`);
      return true;
    case 'p99Xover':
      host.p99Xover = !host.p99Xover;
      host.onAction?.('toast', `4-Way Active X-Over Overlay: ${host.p99Xover ? 'ON' : 'OFF'}`);
      return true;

    case 'mxPreset':
      host.mxPreset = h.param | 0;
      host.onAction?.('eqPreset', ['flat', 'sonyClear', 'warm', 'vocal', 'sub', 'sonyClear'][host.mxPreset] || 'sonyClear');
      return true;
    case 'mxLoud':
      host.mxLoud = !host.mxLoud;
      host.onAction?.('dbfb');
      return true;

    case 'alp7909Ilm':
      host.alp7909Ilm = host.alp7909Ilm === 0 ? 1 : 0;
      host.onAction?.('toast', `Alpine 7909J Illumination: ${host.alp7909Ilm === 0 ? 'Classic Emerald' : 'Euro Amber'}`);
      return true;
    case 'alp7909Preset':
      host.alp7909Preset = h.param | 0;
      host.onAction?.('eqPreset', ['flat', 'sonyClear', 'warm', 'vocal', 'sub', 'sonyClear'][host.alp7909Preset] || 'sonyClear');
      return true;
    case 'alp7909Bbe':
      host.alp7909Bbe = !host.alp7909Bbe;
      host.onAction?.('dsee');
      return true;

    case 'carrMode':
      host.carrMode = (host.carrMode + 1) % 4;
      host.onAction?.('toast', `Carrozzeria VFD: ${['Dual CD/MD + RTA', 'Space Cruiser Grid', 'Dual Scope + DSP Room', '13-Band SFEQ'][host.carrMode]}`);
      return true;
    case 'carrRoom':
      host.carrRoom = (host.carrRoom + 1) % 3;
      host.onAction?.('toast', `DSP Soundfield: ${['STUDIO', 'DOME', 'CLUB'][host.carrRoom]}`);
      return true;

    case 'kittMode':
      host.kittMode = (typeof h.param === 'number' && h.param >= 0 && h.param < 3 && h.param !== host.kittMode)
        ? h.param : ((host.kittMode + 1) % 3);
      host.onAction?.('toast', `CRT Monitor: ${['AUTO (3D Vector Terrain)', 'PURSUIT (CRT Oscilloscope)', 'NORMAL (Stereo Vector)'][host.kittMode]}`);
      return true;
    case 'kittVoiceToggle':
      host.kittVoiceOn = !host.kittVoiceOn;
      return true;

    case 'hudMode':
      host.hudMode = (host.hudMode + 1) % 4;
      host.onAction?.('toast', `Hypercar OLED: ${['Aurora Mirror', '32-Band Glass Wall', '7-Band Touch EQ', 'Phase Radar'][host.hudMode]}`);
      return true;
    case 'hudDrive':
      host.hudDrive = (host.hudDrive + 1) % 3;
      host.onAction?.('toast', `Cockpit Drive Mode: ${['COMFORT', 'SPORT', 'TRACK'][host.hudDrive]}`);
      return true;

    case 'blauIlm':
      host.blauIlm = host.blauIlm === 0 ? 1 : 0;
      host.onAction?.('toast', `Blaupunkt Illumination: ${host.blauIlm === 0 ? 'Autobahn Amber' : 'Emerald Green'}`);
      return true;
    case 'blauDolby':
      host.blauDolby = !host.blauDolby;
      host.onAction?.('dsee');
      return true;

    case 'denMode':
      host.denMode = (host.denMode + 1) % 3;
      host.onAction?.('toast', `Denon DCT-Z1: ${['Studio VFD + Peak Bargraph', 'Champagne Twin VU', 'Alpha-24 Phase Scope'][host.denMode]}`);
      return true;
    case 'denIlm':
      host.denIlm = (host.denIlm + 1) % 3;
      host.onAction?.('toast', `DCT-Z1 Illumination: ${['Champagne Amber', 'Pure White', 'Sapphire'][host.denIlm]}`);
      return true;
    case 'denAlpha':
      host.denAlpha = !host.denAlpha;
      host.onAction?.('dsee');
      return true;

    default:
      return false;
  }
}

export function handleCarLegendDoubleClick(host, h) {
  if (h.action === 'p99Slider') {
    host._p99Gains[h.param] = 0;
    host.onAction?.('eqBand', { band: CARL_P99_TO_5[h.param], db: 0 });
    return true;
  }
  if (h.action === 'alp7909Slider') {
    host._alp7909Gains[h.param] = 0;
    host.onAction?.('eqBand', { band: CARL_7_TO_5[h.param], db: 0 });
    return true;
  }
  if (h.action === 'carrSlider') {
    host._carrGains[h.param] = 0;
    host.onAction?.('eqBand', { band: CARL_CARR_TO_5[h.param], db: 0 });
    return true;
  }
  if (h.action === 'hudSlider') {
    host._hudGains[h.param] = 0;
    host.onAction?.('eqBand', { band: CARL_7_TO_5[h.param], db: 0 });
    return true;
  }
  if (h.action === 'blauSlider') {
    host._blauGains[h.param] = 0;
    host.onAction?.('eqBand', { band: CARL_7_TO_5[h.param], db: 0 });
    return true;
  }
  return false;
}

export function handleCarLegendWheel(host, h, step) {
  if (h.action === 'p99Slider') {
    const nv = Math.max(-12, Math.min(12, host._p99Gains[h.param] + step));
    host._p99Gains[h.param] = nv;
    host.onAction?.('eqBand', { band: CARL_P99_TO_5[h.param], db: nv });
    return true;
  }
  if (h.action === 'alp7909Slider') {
    const nv = Math.max(-12, Math.min(12, host._alp7909Gains[h.param] + step));
    host._alp7909Gains[h.param] = nv;
    host.onAction?.('eqBand', { band: CARL_7_TO_5[h.param], db: nv });
    return true;
  }
  if (h.action === 'carrSlider') {
    const nv = Math.max(-12, Math.min(12, host._carrGains[h.param] + step));
    host._carrGains[h.param] = nv;
    host.onAction?.('eqBand', { band: CARL_CARR_TO_5[h.param], db: nv });
    return true;
  }
  if (h.action === 'hudSlider') {
    const nv = Math.max(-12, Math.min(12, host._hudGains[h.param] + step));
    host._hudGains[h.param] = nv;
    host.onAction?.('eqBand', { band: CARL_7_TO_5[h.param], db: nv });
    return true;
  }
  if (h.action === 'blauSlider') {
    const nv = Math.max(-12, Math.min(12, host._blauGains[h.param] + step));
    host._blauGains[h.param] = nv;
    host.onAction?.('eqBand', { band: CARL_7_TO_5[h.param], db: nv });
    return true;
  }
  return false;
}

/* ---------------- Master Router ---------------- */
export function renderCarLegendDeck(host, ctx, w, h, mode, data, eqGains) {
  switch (mode) {
    case 'car-pioneer-p99rs':       _carlDrawPioneerP99RS(host, ctx, w, h, data); break;
    case 'car-mcintosh-mx406':      _carlDrawMcIntoshMX406(host, ctx, w, h, data); break;
    case 'car-alpine-7909':         _carlDrawAlpine7909Stack(host, ctx, w, h, data); break;
    case 'car-pioneer-carrozzeria': _carlDrawCarrozzeria(host, ctx, w, h, data); break;
    case 'car-cyber-kitt':          _carlDrawCyberKITT(host, ctx, w, h, data); break;
    case 'car-cyber-hud':           _carlDrawHypercarHUD(host, ctx, w, h, data); break;
    case 'car-blaupunkt-bremen':    _carlDrawBlaupunktStack(host, ctx, w, h, data); break;
    case 'car-denon-dct':           _carlDrawDenonDCT(host, ctx, w, h, data); break;
    default:                        _carlDrawPioneerP99RS(host, ctx, w, h, data); break;
  }
}

/* ---------------- Shared Clean Primitives ---------------- */
function _carlCleanDot(str, maxLen = 14) {
  const s = String(str || 'SONORA').toUpperCase().split('·')[0].trim();
  return s.replace(/[^A-Z0-9 :/+-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen) || 'SONORA';
}

function _carlUpdateVU(host, data) {
  const silent = !data || (data.rmsLin || 0) <= 0.00012;
  if (silent) {
    const dec = Math.exp(-host._dt * 28);
    host._lVuL *= dec;
    host._lVuR *= dec;
    host._lVuPkL *= dec;
    host._lVuPkR *= dec;
    if (host._lVuL < 0.0015) host._lVuL = 0;
    if (host._lVuR < 0.0015) host._lVuR = 0;
    if (host._lVuPkL < 0.0015) host._lVuPkL = 0;
    if (host._lVuPkR < 0.0015) host._lVuPkR = 0;
    return;
  }
  const lTgt = Math.min(1, Math.pow(data.rmsL ?? data.rmsLin ?? 0, 0.50) * 1.62);
  const rTgt = Math.min(1, Math.pow(data.rmsR ?? data.rmsLin ?? 0, 0.50) * 1.62);
  const att = 1 - Math.exp(-host._dt * 32);
  const rel = 1 - Math.exp(-host._dt * 14);
  host._lVuL += (lTgt - host._lVuL) * (lTgt > host._lVuL ? att : rel);
  host._lVuR += (rTgt - host._lVuR) * (rTgt > host._lVuR ? att : rel);
  host._lVuPkL = Math.max(host._lVuL, host._lVuPkL - host._dt * 0.42);
  host._lVuPkR = Math.max(host._lVuR, host._lVuPkR - host._dt * 0.42);
}

/* ========================================================================
   1. PIONEER DEX-P99RS — 4-WAY ACTIVE DSP & PURE-WHITE OEL REFERENCE DECK
   ======================================================================== */
function _carlDrawPioneerP99RS(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARL_FREQ_31, host._spec31, host._peak31, 31);
  _carlUpdateVU(host, data);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1100, 350, 'dash');
  host._drawDinBezel(ctx, rx, ry, rw, rh, 'piano', 8);

  const ac = host.accentColor;
  const oelCol = ac ? ac.hex : '#e2f1ff';
  const oelSub = '#60a5fa';

  // Signature Hairline Horizontal Brushed Chrome Accent Bar & Model Wordmark
  ctx.fillStyle = host._lgrad(ctx, 'p99bar:' + (ry | 0), rx + 20, ry + 14, rx + rw - 20, ry + 14, [
    0, '#1e293b', 0.25, '#94a3b8', 0.5, '#e2e8f0', 0.75, '#94a3b8', 1, '#1e293b',
  ]);
  ctx.fillRect(rx + 20, ry + 14, rw - 40, 2);

  drawHardwareEmblem(ctx, 'PIONEER', rx + 28, ry + 34, 13, { align: 'left', finish: 'chrome' });
  ctx.font = `700 9px ${CARL_FONT_MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'right';
  ctx.fillText('DEX-P99RS  //  4-WAY DSP REFERENCE CD TUNER', rx + rw - 28, ry + 33);

  // Dual Diamond-Cut Aluminum Encoders (Left VOLUME, Right MULTI-CONTROL)
  host._drawCarKnob(ctx, rx + 92, ry + 150, 44, host.volume, { haloCol: oelCol, haloGlow: 'rgba(226,241,255,0.2)', action: 'volKnob' });
  host._drawCarBtn(ctx, rx + 42, ry + 232, 100, 26, 'DISPLAY', { fontSize: 8.5, textCol: oelCol, action: 'p99ModeNext' });

  host._drawCarKnob(ctx, rx + rw - 92, ry + 150, 44, 0.5, { haloCol: oelSub, action: 'nextPreset' });
  host._drawCarBtn(ctx, rx + rw - 142, ry + 232, 100, 26, host.p99Xover ? '4-WAY X-OVER' : 'FLAT', { fontSize: 8, textCol: host.p99Xover ? '#fde047' : '#94a3b8', action: 'p99Xover' });

  // Center Crisp Pure-White High-Resolution OEL Display
  const ox = rx + 178, oy = ry + 48, ow = rw - 356, oh = 232;
  host._addHit(ox, oy, ow, oh, 'p99ModeNext');
  host._beginCarLens(ctx, ox, oy, ow, oh, '#030508', 8);

  host._drawDotText(ctx, `MASTER  ${_carlCleanDot(host._trackTitle, 14)}`, ox + 16, oy + 12, 2.2, 0.7, oelCol, 'rgba(226,241,255,0.18)');
  ctx.font = `700 8.5px ${CARL_FONT_MONO}`; ctx.fillStyle = oelSub; ctx.textAlign = 'right';
  ctx.fillText(`24-BIT / 96kHz  VOL ${Math.round(host.volume * 62)}`, ox + ow - 16, oy + 22);

  if (host.p99Mode === 0) {
    // 31-Band Ultra-Fine Pure-White Competition OEL RTA + Live Ribbon Scope + 4-Way Crossover Slopes
    const sx = ox + 20, sw = ow - 40, spH = oh - 76, bw = sw / 31;
    for (let b = 0; b < 31; b++) {
      const lit = Math.round(host._spec31[b] * 14);
      const pk = Math.min(13, Math.round(host._peak31[b] * 14));
      for (let r = 0; r < 14; r++) {
        const on = r < lit || (r === pk && host._peak31[b] > 0.02);
        ctx.fillStyle = !on ? 'rgba(226,241,255,0.06)' : (r === pk ? '#ffffff' : oelCol);
        ctx.fillRect(sx + b * bw + 1.5, oy + oh - 22 - (r + 1) * (spH / 14), bw - 3.2, (spH / 14) - 2);
      }
    }
    const wPts = data?.waveMain;
    if (wPts && host._energy > 0.002) {
      ctx.strokeStyle = 'rgba(96, 165, 250, 0.85)'; ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < 64; i++) {
        const u = i / 63;
        const s = wPts[(u * (wPts.length - 1)) | 0];
        const wx2 = sx + u * sw, wy2 = oy + 46 + s * 16 * host._energy;
        if (i === 0) ctx.moveTo(wx2, wy2); else ctx.lineTo(wx2, wy2);
      }
      ctx.stroke();
    }
    if (host.p99Xover) {
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)'; ctx.lineWidth = 1.6;
      const splits = [0.22, 0.48, 0.76];
      for (let s = 0; s < 3; s++) {
        const cx2 = sx + splits[s] * sw;
        ctx.beginPath(); ctx.moveTo(cx2 - 30, oy + 66); ctx.lineTo(cx2, oy + 96); ctx.lineTo(cx2 + 30, oy + 66); ctx.stroke();
      }
    }
  } else if (host.p99Mode === 1) {
    // OEL Mode 1: High-Resolution Twin L/R Horizontal Competition Bargraphs
    for (let ch = 0; ch < 2; ch++) {
      const val = ch === 0 ? host._lVuL : host._lVuR;
      const pk = ch === 0 ? host._lVuPkL : host._lVuPkR;
      const by2 = oy + 78 + ch * 54;
      ctx.font = `700 10px ${CARL_FONT_MONO}`; ctx.fillStyle = oelCol; ctx.textAlign = 'left';
      ctx.fillText(ch === 0 ? 'CH-L' : 'CH-R', ox + 24, by2 + 16);
      const barW = ow - 124;
      const lit = Math.round(val * 36), pkSeg = Math.round(pk * 36);
      for (let s = 0; s < 36; s++) {
        const on = s < lit || (s === pkSeg && pk > 0.02);
        ctx.fillStyle = !on ? 'rgba(255,255,255,0.07)' : (s >= 30 ? '#f43f5e' : oelCol);
        ctx.fillRect(ox + 78 + s * (barW / 36), by2, (barW / 36) - 2.8, 22);
      }
    }
  } else if (host.p99Mode === 2) {
    // Interactive 10-Band Competition EQ Sliders over subtle Ghost RTA
    const bw = (ow - 60) / 10, tTop = oy + 48, tBot = oy + oh - 36;
    for (let b = 0; b < 10; b++) {
      const gx = ox + 30 + (b + 0.5) * bw;
      host._drawCarSlider(ctx, gx - 16, tTop - 10, 32, (tBot - tTop) + 20, (host._p99Gains[b] + 12) / 24, {
        ledCol: host.p99SelBand === b ? '#ffffff' : oelSub, action: 'p99Slider', param: b,
      });
      ctx.font = `700 8px ${CARL_FONT_MONO}`; ctx.fillStyle = oelCol; ctx.textAlign = 'center';
      ctx.fillText(CARL_P99_LABELS[b], gx, oy + oh - 10);
    }
  } else {
    // Stereo Phase Scope + Lissajous Diamond
    const wPts = data?.waveMain;
    ctx.strokeStyle = oelCol; ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i < 64; i++) {
      const u = i / 63;
      const s = (!wPts || host._energy <= 0.001) ? 0 : wPts[(u * (wPts.length - 1)) | 0];
      const wx = ox + 24 + u * (ow - 48), wy = oy + 128 + s * 58 * host._energy;
      if (i === 0) ctx.moveTo(wx, wy); else ctx.lineTo(wx, wy);
    }
    ctx.stroke();
  }
  host._finishCarLens(ctx, ox, oy, ow, oh, 8, 0.06);

  // Lower Chrome Keys
  const bLabels = ['31-BAND RTA', 'OEL METERS', '10-BAND EQ', 'SCOPE', host._isPlaying ? 'PAUSE' : 'PLAY'];
  for (let i = 0; i < 5; i++) {
    host._drawCarBtn(ctx, rx + 216 + i * 136, ry + rh - 44, 122, 26, bLabels[i], {
      fontSize: 8.5, textCol: i === host.p99Mode ? '#ffffff' : oelCol,
      litBar: i === host.p99Mode ? oelCol : null,
      action: i === 4 ? 'playPause' : 'p99Mode', param: i === 4 ? 0 : i,
    });
  }
  host._endCarStage(ctx);
}

/* ========================================================================
   2. MCINTOSH MPM4000 + MX406 — DUAL-DIN BLUE WATTMETERS & CD TUNER STACK
   ======================================================================== */
function _carlDrawMcIntoshMX406(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARL_FREQ_12, host._spec12, host._peak12, 12);
  _carlUpdateVU(host, data);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1060, 585, 'dash');

  const ac = host.accentColor;
  const mcEm = '#4ef288';

  // Upper 1-DIN: McIntosh MPM4000 Black Glass Twin Panoramic Blue Power Meter Unit
  const uH = 290;
  host._drawDinBezel(ctx, rx, ry, rw, uH, 'piano', 8);
  // Machined Silver Brushed End Caps (Signature McIntosh Automotive Bezel!)
  ctx.fillStyle = host._ensureMaterials(ctx).silver;
  ctx.fillRect(rx + 6, ry + 6, 30, uH - 12);
  ctx.fillRect(rx + rw - 36, ry + 6, 30, uH - 12);
  ctx.fillStyle = '#040608';
  ctx.fillRect(rx + 42, ry + 10, rw - 84, uH - 20);

  drawHardwareEmblem(ctx, 'MCINTOSH', rx + rw * 0.5, ry + 34, 15, { align: 'center', finish: 'emerald' });
  ctx.font = `700 8px ${CARL_FONT_MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center';
  ctx.fillText('MPM4000  //  QUAD BALANCED AUTOFORMER OUTPUT METER', rx + rw * 0.5, ry + 48);

  // Twin Luminous Cobalt-Blue Rectangular Analog Power Meters
  for (let m = 0; m < 2; m++) {
    const mx = rx + (m === 0 ? 74 : rw * 0.5 + 18);
    const my = ry + 62, mw = rw * 0.5 - 92, mh = 182;
    const val = m === 0 ? host._lVuL : host._lVuR;
    const pk = m === 0 ? host._lVuPkL : host._lVuPkR;

    ctx.save();
    ctx.beginPath(); ctx.roundRect(mx, my, mw, mh, 6); ctx.clip();
    ctx.fillStyle = host._lgrad(ctx, `mcbm:${m}:${my | 0}`, mx, my, mx, my + mh, [
      0, ac ? ac.hex : '#1d4ed8', 0.45, '#1e40af', 1, '#091a4a',
    ]);
    ctx.fillRect(mx, my, mw, mh);

    // Watt/dB Curved Scale Arc inside Meter
    const pCx = mx + mw * 0.5, pCy = my + mh + 22, arcR = mh * 0.88;
    const a0 = -Math.PI * 0.72, a1 = -Math.PI * 0.28;
    const aRed = a0 + 0.74 * (a1 - a0);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = '#ffffff'; ctx.beginPath(); ctx.arc(pCx, pCy, arcR, a0, aRed); ctx.stroke();
    ctx.strokeStyle = '#ef4444'; ctx.beginPath(); ctx.arc(pCx, pCy, arcR, aRed, a1); ctx.stroke();

    const wLabs = ['0.02', '0.2', '2.0', '20', '100', '200'];
    ctx.font = `700 8.5px ${CARL_FONT_MONO}`; ctx.textAlign = 'center';
    for (let t = 0; t < wLabs.length; t++) {
      const ang = a0 + (t / 5) * (a1 - a0);
      ctx.fillStyle = t === 5 ? '#f87171' : '#e0f2fe';
      ctx.fillText(wLabs[t], pCx + Math.cos(ang) * (arcR + 14), pCy + Math.sin(ang) * (arcR + 14));
      ctx.strokeStyle = t === 5 ? '#ef4444' : '#ffffff'; ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(pCx + Math.cos(ang) * (arcR - 4), pCy + Math.sin(ang) * (arcR - 4));
      ctx.lineTo(pCx + Math.cos(ang) * (arcR + 4), pCy + Math.sin(ang) * (arcR + 4));
      ctx.stroke();
    }
    ctx.font = `700 8px ${CARL_FONT_UI}`; ctx.fillStyle = '#bfdbfe';
    ctx.fillText(m === 0 ? 'LEFT CHANNEL WATTS' : 'RIGHT CHANNEL WATTS', mx + mw * 0.5, my + mh - 14);

    // Illuminated White Meter Needle + Red Peak Tick
    const nAng = a0 + Math.min(1, val) * (a1 - a0);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(pCx, pCy); ctx.lineTo(pCx + Math.cos(nAng) * (arcR - 2), pCy + Math.sin(nAng) * (arcR - 2)); ctx.stroke();
    if (pk > 0.02) {
      const pkAng = a0 + Math.min(1, pk) * (a1 - a0);
      ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(pCx + Math.cos(pkAng) * (arcR - 10), pCy + Math.sin(pkAng) * (arcR - 10));
      ctx.lineTo(pCx + Math.cos(pkAng) * (arcR + 4), pCy + Math.sin(pkAng) * (arcR + 4));
      ctx.stroke();
    }

    // Power Guard Ruby LED inside meter top-right
    const guardOn = val > 0.72;
    ctx.fillStyle = guardOn ? '#ef4444' : '#3b0712';
    ctx.beginPath(); ctx.arc(mx + mw - 24, my + 24, 5, 0, Math.PI * 2); ctx.fill();
    ctx.font = `700 7px ${CARL_FONT_MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'right';
    ctx.fillText('POWER GUARD', mx + mw - 34, my + 27);
    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.roundRect(mx, my, mw, mh, 6); ctx.stroke();
  }

  // Lower 1-DIN: McIntosh MX406 Reference CD Control Receiver
  const lY = ry + uH + 20, lH = rh - uH - 20;
  host._drawDinBezel(ctx, rx, lY, rw, lH, 'piano', 8);
  ctx.fillStyle = host._ensureMaterials(ctx).silver;
  ctx.fillRect(rx + 6, lY + 6, 30, lH - 12);
  ctx.fillRect(rx + rw - 36, lY + 6, 30, lH - 12);

  // Upper Disc Slot + Emerald MX406 LCD Window + 12-Band Micro-RTA
  ctx.fillStyle = '#030507'; ctx.fillRect(rx + 280, lY + 18, rw - 560, 8);
  const lx = rx + 260, ly = lY + 38, lw = rw - 520, lh = 132;
  host._beginCarLens(ctx, lx, ly, lw, lh, '#031208', 6);
  host._drawDotText(ctx, `MX406  ${_carlCleanDot(host._trackTitle, 12)}`, lx + 16, ly + 14, 2.2, 0.7, mcEm);
  const bw = (lw - 36) / 12;
  for (let b = 0; b < 12; b++) {
    const bh = host._spec12[b] * 56;
    ctx.fillStyle = mcEm;
    ctx.fillRect(lx + 18 + b * bw + 2, ly + lh - 16 - bh, bw - 5, bh);
    if (host._peak12[b] > 0.02) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(lx + 18 + b * bw + 2, ly + lh - 18 - host._peak12[b] * 56, bw - 5, 2);
    }
  }
  host._finishCarLens(ctx, lx, ly, lw, lh, 6, 0.055);

  // 3 Emerald-Halo Machined Rotary Knobs (VOLUME, BASS, TREBLE)
  host._drawCarKnob(ctx, rx + 116, lY + 116, 42, host.volume, { haloCol: mcEm, haloGlow: 'rgba(78,242,136,0.22)', action: 'volKnob' });
  host._drawCarKnob(ctx, rx + 206, lY + 116, 26, host._mxBass, { haloCol: mcEm, action: 'mxBass' });
  host._drawCarKnob(ctx, rx + rw - 116, lY + 116, 42, host._mxTreb, { haloCol: mcEm, haloGlow: 'rgba(78,242,136,0.22)', action: 'mxTreb' });
  ctx.font = `700 8px ${CARL_FONT_MONO}`; ctx.fillStyle = mcEm; ctx.textAlign = 'center';
  ctx.fillText('VOLUME', rx + 116, lY + 178);
  ctx.fillText('BASS', rx + 206, lY + 162);
  ctx.fillText('TREBLE', rx + rw - 116, lY + 178);

  // Bottom Row: Iconic Emerald Backlit Preset Keys (1..6, LOUD, PLAY/PAUSE)
  for (let p = 0; p < 6; p++) {
    host._drawCarBtn(ctx, rx + 260 + p * 64, lY + 190, 54, 28, `${p + 1}`, {
      fontSize: 9, textCol: p === host.mxPreset ? '#ffffff' : mcEm,
      litBar: p === host.mxPreset ? mcEm : null, action: 'mxPreset', param: p,
    });
  }
  host._drawCarBtn(ctx, rx + 650, lY + 190, 64, 28, host.mxLoud ? 'LOUD*' : 'LOUD', { fontSize: 8.5, textCol: mcEm, action: 'mxLoud' });
  host._drawCarBtn(ctx, rx + 724, lY + 190, 74, 28, host._isPlaying ? 'PAUSE' : 'PLAY', { fontSize: 8.5, textCol: '#ffffff', action: 'playPause' });
  host._endCarStage(ctx);
}

/* ========================================================================
   3. ALPINE 7909J + 3347 — OLD-SCHOOL EMERALD PULL-OUT RECEIVER + 7-BAND EQ
   ======================================================================== */
function _carlDrawAlpine7909Stack(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARL_FREQ_7, host._spec7, host._peak7, 7);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1060, 585, 'dash');

  const isAmber = host.alp7909Ilm === 1;
  const ac = host.accentColor;
  const ledCol = ac ? ac.hex : (isAmber ? '#ff9d2b' : '#4ef288');
  const lcdBg = isAmber ? '#180d04' : '#05180c';

  // Upper 1-DIN: Alpine 7909J Pull-Out Competition CD Tuner
  const uH = 278;
  host._drawDinBezel(ctx, rx, ry, rw, uH, 'gunmetal', 8);

  drawHardwareEmblem(ctx, 'ALPINE', rx + 26, ry + 26, 12, { align: 'left', finish: 'chrome' });
  ctx.font = `700 9.5px ${CARL_FONT_MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'right';
  ctx.fillText('7909J // OPTICAL DIGITAL CD PULL-OUT TUNER', rx + rw - 26, ry + 26);

  // Left Volume Rotary Knob + ILLUM / BBE Keys
  host._drawCarKnob(ctx, rx + 82, ry + 124, 42, host.volume, { haloCol: ledCol, action: 'volKnob' });
  host._drawCarBtn(ctx, rx + 34, ry + 198, 96, 28, 'ILLUM', { fontSize: 8.5, textCol: ledCol, action: 'alp7909Ilm' });

  // Upper Disc Slot + Classic Emerald Backlit 7909 LCD
  ctx.fillStyle = '#030406'; ctx.fillRect(rx + 170, ry + 42, rw - 340, 8);
  const lx = rx + 170, ly = ry + 64, lw = rw - 340, lh = 112;
  host._beginCarLens(ctx, lx, ly, lw, lh, lcdBg, 6);
  host._drawDotText(ctx, `CD TRK 01  ${_carlCleanDot(host._trackTitle, 14)}`, lx + 16, ly + 14, 2.3, 0.7, ledCol);
  host._drawDotText(ctx, `03:12   ${host.alp7909Bbe ? 'BBE ON' : 'DIRECT'}`, lx + 16, ly + 50, 2.0, 0.6, '#ffffff');
  // Micro 7-band RTA on right side of LCD + peak caps
  for (let b = 0; b < 7; b++) {
    const bh = host._spec7[b] * 72;
    ctx.fillStyle = ledCol;
    ctx.fillRect(lx + lw - 180 + b * 22, ly + lh - 16 - bh, 15, bh);
    if (host._peak7[b] > 0.02) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(lx + lw - 180 + b * 22, ly + lh - 18 - host._peak7[b] * 72, 15, 2.2);
    }
  }
  host._finishCarLens(ctx, lx, ly, lw, lh, 6, 0.055);

  // Right Controls (PLAY / PAUSE / BBE / NEXT)
  host._drawCarBtn(ctx, rx + rw - 134, ry + 64, 102, 34, host._isPlaying ? 'PAUSE' : 'PLAY', { fontSize: 9, textCol: '#ffffff', action: 'playPause' });
  host._drawCarBtn(ctx, rx + rw - 134, ry + 108, 102, 34, host.alp7909Bbe ? 'BBE ACTIVE' : 'FLAT', { fontSize: 8.5, textCol: ledCol, action: 'alp7909Bbe' });
  host._drawCarBtn(ctx, rx + rw - 134, ry + 152, 102, 34, 'NEXT', { fontSize: 9, textCol: '#e2e8f0', action: 'nextPreset' });

  // Signature Translucent Glowing Green/Mint Chiclet Buttons 1..6 across bottom of 7909J
  for (let p = 0; p < 6; p++) {
    host._drawCarBtn(ctx, rx + 170 + p * 124, ry + 204, 108, 40, `${p + 1}`, {
      greenBtn: !isAmber, textCol: isAmber ? '#ffdfb8' : '#09301a', litBar: isAmber ? '#ff9d2b' : null,
      fontSize: 11, action: 'alp7909Preset', param: p, rad: 4,
    });
  }

  // Lower 1-DIN: Alpine 3347 Spectrum Analyzer & 7-Band Illuminated Mechanical Slider EQ
  const lY = ry + uH + 20, lH = rh - uH - 20;
  host._drawDinBezel(ctx, rx, lY, rw, lH, 'dash', 8);
  const alpW = drawHardwareEmblem(ctx, 'ALPINE', rx + 26, lY + 27, 10.5, { finish: 'chrome', align: 'left' }) || 76;
  ctx.font = `700 9.5px ${CARL_FONT_MONO}`; ctx.fillStyle = ledCol; ctx.textAlign = 'left';
  ctx.fillText('3347  ·  DIGITAL SPECTRUM ANALYZER & 7-BAND GRAPHIC EQ', rx + 26 + Math.ceil(alpW) + 12, lY + 26);

  // Left Alpine 3347 7-Band Dual-Color Micro-LED Spectrum
  const ax = rx + 28, ay = lY + 46, aw = 340, ah = lH - 70;
  host._beginCarLens(ctx, ax, ay, aw, ah, '#040806', 6);
  const bw = (aw - 32) / 7;
  for (let b = 0; b < 7; b++) {
    const lit = Math.round(host._spec7[b] * 12);
    const pk = Math.min(11, Math.round(host._peak7[b] * 12));
    for (let r = 0; r < 12; r++) {
      const on = r < lit || (r === pk && host._peak7[b] > 0.02);
      ctx.fillStyle = !on ? 'rgba(255,255,255,0.06)' : (r >= 9 ? '#ef4444' : ledCol);
      ctx.fillRect(ax + 16 + b * bw + 3, ay + ah - 18 - (r + 1) * ((ah - 28) / 12), bw - 8, 9);
    }
  }
  host._finishCarLens(ctx, ax, ay, aw, ah, 6, 0.055);

  // Right 7 Draggable Illuminated Mechanical Sliders (60Hz .. 15kHz)
  const sX0 = rx + 408, sStep = 88, sTop = lY + 56, sH = lH - 96;
  for (let b = 0; b < 7; b++) {
    const sx = sX0 + b * sStep;
    host._drawCarSlider(ctx, sx, sTop, 48, sH, (host._alp7909Gains[b] + 12) / 24, {
      ledCol, ledGlow: isAmber ? 'rgba(255,157,43,0.35)' : 'rgba(78,242,136,0.35)',
      action: 'alp7909Slider', param: b,
    });
    ctx.font = `700 8.5px ${CARL_FONT_MONO}`; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
    ctx.fillText(CARL_7_LABELS_ALP[b], sx + 24, lY + lH - 16);
  }
  host._endCarStage(ctx);
}

/* ========================================================================
   4. PIONEER CARROZZERIA FH-P999MDR — JDM 2-DIN CYBER-VFD & MINIDISC DECK
   ======================================================================== */
function _carlDrawCarrozzeria(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARL_FREQ_16, host._spec16, host._peak16, 16);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1060, 585, 'dash');
  host._drawDinBezel(ctx, rx, ry, rw, rh, 'silver', 12);

  const ac = host.accentColor;
  const cyBlue = ac ? ac.hex : '#38bdf8';
  const mdGold = '#facc15';

  // Dual Japanese Optical Slots: Upper COMPACT DISC + Lower MDLP MINIDISC
  ctx.fillStyle = '#070a0f'; ctx.fillRect(rx + 260, ry + 16, rw - 520, 8);
  ctx.fillRect(rx + 280, ry + rh - 24, rw - 560, 8);
  ctx.fillStyle = '#22d3ee'; ctx.fillRect(rx + 280, ry + rh - 20, 32, 2);

  ctx.font = `italic 800 13px ${CARL_FONT_UI}`; ctx.fillStyle = '#0f172a'; ctx.textAlign = 'left';
  ctx.fillText('carrozzeria', rx + 30, ry + 28);
  ctx.font = `700 9px ${CARL_FONT_MONO}`; ctx.fillStyle = '#334155'; ctx.textAlign = 'right';
  ctx.fillText('FH-P999MDR  //  CD + MINIDISC 2-DIN SFEQ', rx + rw - 30, ry + 28);

  // Left Cobalt Orbital Rotary Commander + Right JDM Action Stack
  host._drawCarKnob(ctx, rx + 92, ry + 220, 48, host.volume, { haloCol: cyBlue, haloGlow: 'rgba(56,189,248,0.28)', action: 'volKnob' });
  host._drawCarBtn(ctx, rx + 38, ry + 318, 108, 34, 'DISP MODE', { fontSize: 8.5, textCol: cyBlue, litBar: cyBlue, action: 'carrMode' });
  host._drawCarBtn(ctx, rx + 38, ry + 366, 108, 34, host._isPlaying ? 'PAUSE' : 'PLAY', { fontSize: 8.5, textCol: '#ffffff', action: 'playPause' });

  host._drawCarBtn(ctx, rx + rw - 146, ry + 110, 110, 36, 'DSP ROOM', { fontSize: 8.5, textCol: mdGold, action: 'carrRoom' });
  host._drawCarBtn(ctx, rx + rw - 146, ry + 164, 110, 36, 'SFEQ +', { fontSize: 8.5, textCol: '#4ef288', action: 'eqPreset', param: 'sonyClear' });
  host._drawCarBtn(ctx, rx + rw - 146, ry + 218, 110, 44, 'TRACK +', { fontSize: 9, textCol: '#ffffff', action: 'nextPreset' });
  host._drawCarBtn(ctx, rx + rw - 146, ry + 276, 110, 44, 'TRACK -', { fontSize: 9, textCol: cyBlue, action: 'prevPreset' });

  // Huge Multi-Color Cyber-VFD Viewport
  const vx = rx + 178, vy = ry + 48, vw = rw - 356, vh = 468;
  host._addHit(vx, vy, vw, vh, 'carrMode');
  host._beginCarLens(ctx, vx, vy, vw, vh, '#020914', 12);

  host._drawDotText(ctx, `MDLP  ${_carlCleanDot(host._trackTitle, 14)}`, vx + 18, vy + 14, 2.3, 0.7, cyBlue, 'rgba(56,189,248,0.22)');
  ctx.font = `700 9px ${CARL_FONT_MONO}`; ctx.fillStyle = mdGold; ctx.textAlign = 'right';
  ctx.fillText(`SFEQ // ${['STUDIO', 'DOME', 'CLUB'][host.carrRoom]}`, vx + vw - 18, vy + 24);

  if (host.carrMode === 0) {
    // VFD Mode 0: Twin Spinning Pixel CD + MiniDisc Rings above 16-Band Multi-Color Spectrum
    for (let d = 0; d < 2; d++) {
      const dcX = vx + vw * (d === 0 ? 0.28 : 0.72), dcY = vy + 148, dcR = 66;
      const spin = host._isPlaying ? host._time * (d === 0 ? 2.4 : -3.1) : 0;
      ctx.strokeStyle = d === 0 ? cyBlue : mdGold; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(dcX, dcY, dcR, 0, Math.PI * 2); ctx.stroke();
      for (let s = 0; s < 8; s++) {
        const ang = spin + (s / 8) * Math.PI * 2;
        ctx.fillStyle = s % 2 === 0 ? '#ffffff' : (d === 0 ? cyBlue : mdGold);
        ctx.fillRect(dcX + Math.cos(ang) * (dcR - 18) - 3, dcY + Math.sin(ang) * (dcR - 18) - 3, 6, 6);
      }
      ctx.font = `800 10px ${CARL_FONT_MONO}`; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
      ctx.fillText(d === 0 ? 'CD' : 'MD', dcX, dcY + 4);
    }
    const bw = (vw - 44) / 16;
    for (let b = 0; b < 16; b++) {
      const lit = Math.round(host._spec16[b] * 12);
      for (let r = 0; r < 12; r++) {
        ctx.fillStyle = r < lit ? (r >= 9 ? '#f43f5e' : (r >= 5 ? mdGold : cyBlue)) : 'rgba(56,189,248,0.08)';
        ctx.fillRect(vx + 22 + b * bw + 2, vy + vh - 26 - (r + 1) * 14, bw - 5, 11);
      }
    }
  } else if (host.carrMode === 1) {
    // Retro Space-Cruiser Perspective Vector Terrain + Laser Pulses
    const hY = vy + vh * 0.44;
    ctx.strokeStyle = cyBlue; ctx.lineWidth = 1.8;
    for (let l = -5; l <= 5; l++) {
      ctx.beginPath(); ctx.moveTo(vx + vw * 0.5 + l * 14, hY); ctx.lineTo(vx + vw * 0.5 + l * 96, vy + vh - 12); ctx.stroke();
    }
    for (let z = 0; z < 6; z++) {
      const u = (z / 6 + host._time * (0.4 + host._energy * 1.3)) % 1;
      ctx.fillStyle = '#f43f5e';
      ctx.fillRect(vx + 20, hY + (u * u) * (vh * 0.52), vw - 40, 2.5);
    }
  } else if (host.carrMode === 2) {
    // Dual Horizon Oscilloscope Waveforms + Room Reflection Frame
    const wPts = data?.waveMain;
    ctx.strokeStyle = cyBlue; ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (let i = 0; i < 64; i++) {
      const u = i / 63;
      const s = (!wPts || host._energy <= 0.001) ? 0 : wPts[(u * (wPts.length - 1)) | 0];
      const px2 = vx + 24 + u * (vw - 48), py2 = vy + vh * 0.52 + s * 90 * host._energy;
      if (i === 0) ctx.moveTo(px2, py2); else ctx.lineTo(px2, py2);
    }
    ctx.stroke();
  } else {
    // Interactive 13-Band SFEQ Curve Sliders
    const bw = (vw - 52) / 13, tTop = vy + 64, tBot = vy + vh - 46;
    for (let b = 0; b < 13; b++) {
      const gx = vx + 26 + (b + 0.5) * bw;
      host._drawCarSlider(ctx, gx - 14, tTop - 10, 28, (tBot - tTop) + 20, (host._carrGains[b] + 12) / 24, {
        ledCol: b % 2 === 0 ? cyBlue : mdGold, action: 'carrSlider', param: b,
      });
      ctx.font = `700 7.5px ${CARL_FONT_MONO}`; ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'center';
      ctx.fillText(CARL_CARR_LABELS[b], gx, vy + vh - 12);
    }
  }
  host._finishCarLens(ctx, vx, vy, vw, vh, 12, 0.065);
  host._endCarStage(ctx);
}

/* ========================================================================
   5. 1984 TURBO-DIGITAL CONCEPT DASH & VOICE-BOX EQ ("KITT")
   ======================================================================== */
function _carlDrawCyberKITT(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARL_FREQ_16, host._spec16, host._peak16, 16);
  const silent = !data || (data.rmsLin || 0) <= 0.00025;
  if (silent) {
    const dec = Math.exp(-host._dt * 28);
    for (let c = 0; c < 3; c++) {
      host._kittVoice[c] *= dec;
      if (host._kittVoice[c] < 0.0015) host._kittVoice[c] = 0;
    }
  } else {
    const a = 1 - Math.exp(-host._dt * 34);
    host._kittVoice[0] += (Math.min(1, host._bass * 1.45 + host._energy * 0.45) - host._kittVoice[0]) * a;
    host._kittVoice[1] += (Math.min(1, host._energy * 1.65 + host._bass * 0.5) - host._kittVoice[1]) * a;
    host._kittVoice[2] += (Math.min(1, host._high * 1.45 + host._mid * 0.5) - host._kittVoice[2]) * a;
  }

  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1100, 460, 'dash');
  host._drawDinBezel(ctx, rx, ry, rw, rh, 'dash', 14);

  // Top 8-Lens Sweeping Red Scanner Bar
  const scX = rx + 260, scW = rw - 520, cellW = scW / 8;
  const pos = (Math.sin(host._time * (1.8 + host._energy * 2.2)) * 0.5 + 0.5) * 7;
  ctx.fillStyle = '#050507'; ctx.fillRect(scX - 6, ry + 16, scW + 12, 22);
  for (let i = 0; i < 8; i++) {
    const d = Math.abs(i - pos);
    const bright = host._energy > 0.01 ? Math.max(0.08, 1 - d * 0.42) : (d < 0.8 ? 0.35 : 0.06);
    ctx.fillStyle = bright > 0.72 ? '#ef4444' : (bright > 0.3 ? '#991b1b' : '#2a0606');
    ctx.fillRect(scX + i * cellW + 2, ry + 19, cellW - 4, 16);
  }

  // Far-Left Sweeping Multi-Color 1980s Bargraph Tachometer & Oil/Boost
  const gx0 = rx + 42, gy0 = ry + 64, gw0 = 158, gh0 = 330;
  host._beginCarLens(ctx, gx0, gy0, gw0, gh0, '#040608', 8);
  const segCount = 20;
  for (let colIdx = 0; colIdx < 2; colIdx++) {
    const val = colIdx === 0 ? Math.min(1, host._bass * 1.15) : Math.min(1, host._mid * 1.15);
    const lit = Math.round(val * segCount);
    const bx = gx0 + 22 + colIdx * 66;
    for (let s = 0; s < segCount; s++) {
      const sy2 = gy0 + gh0 - 44 - (s + 1) * 12;
      const col = s >= 15 ? '#ef4444' : (s >= 10 ? '#facc15' : '#22c55e');
      ctx.fillStyle = s < lit ? col : 'rgba(255,255,255,0.06)';
      ctx.fillRect(bx, sy2, 46, 8);
    }
    ctx.font = `700 8.5px ${CARL_FONT_MONO}`; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
    ctx.fillText(colIdx === 0 ? 'RPM' : 'BOOST', bx + 23, gy0 + gh0 - 16);
  }
  host._finishCarLens(ctx, gx0, gy0, gw0, gh0, 8, 0.055);

  // Iconic Center-Left 3-Column Red LED Voice Modulator + AUTO / NORMAL / PURSUIT Pods
  const vx = rx + 224, vy = ry + 64, vw = 194, vh = 330;
  host._addHit(vx, vy, vw, vh, 'kittVoiceToggle');
  host._beginCarLens(ctx, vx, vy, vw, vh, '#040507', 8);
  const midY = vy + 126;
  const colOffs = [-44, 0, 44];
  for (let c = 0; c < 3; c++) {
    const halfSegs = host.kittVoiceOn ? Math.round(host._kittVoice[c] * 6) : 0;
    const cxCol = vx + vw * 0.5 + colOffs[c] - 14;
    // Center row always dimly lit when active audio > 0
    for (let r = -5; r <= 5; r++) {
      const dist = Math.abs(r);
      const on = dist <= halfSegs && (dist === 0 ? host._energy > 0.01 : true);
      ctx.fillStyle = on ? (c === 1 && dist <= 1 ? '#fca5a5' : '#ef4444') : 'rgba(239,68,68,0.08)';
      ctx.fillRect(cxCol, midY + r * 14 - 5, 28, 10);
    }
  }
  const kBtns = [['AUTO', '#eab308', 2], ['NORMAL', '#22c55e', 0], ['PURSUIT', '#ef4444', 1]];
  for (let b = 0; b < 3; b++) {
    const active = (b === 0 && host.kittMode === 0) || (b === 1 && host.kittMode === 2) || (b === 2 && host.kittMode === 1);
    host._drawCarBtn(ctx, vx + 16, vy + 226 + b * 32, vw - 32, 26, kBtns[b][0], {
      fontSize: 8.5, textCol: active ? '#ffffff' : kBtns[b][1], litBar: active ? kBtns[b][1] : null,
      action: 'kittMode', param: kBtns[b][2],
    });
  }
  host._finishCarLens(ctx, vx, vy, vw, vh, 8, 0.055);

  // Wide Center Green Vector CRT Monitor + Glowing Red 7-Seg MPH Telemetry on Right
  const mx = rx + 442, my = ry + 64, mw = 414, mh = 330;
  host._addHit(mx, my, mw, mh, 'kittMode');
  host._beginCarLens(ctx, mx, my, mw, mh, '#021208', 10);

  // Subtle CRT scanlines
  ctx.fillStyle = 'rgba(74, 222, 128, 0.045)';
  for (let y2 = my + 8; y2 < my + mh - 8; y2 += 6) ctx.fillRect(mx + 6, y2, mw - 12, 1.2);
  ctx.font = `700 9px ${CARL_FONT_MONO}`; ctx.fillStyle = '#4ade80'; ctx.textAlign = 'left';
  ctx.fillText(`SCAN // ${_carlCleanDot(host._trackTitle, 16)}`, mx + 16, my + 24);

  if (host.kittMode === 0) {
    // 3D Scrolling Wireframe Mountain Valley Driven by Audio
    for (let r = 4; r >= 0; r--) {
      const yBase = my + mh - 36 - r * 36;
      const sc = 1 - r * 0.14;
      const span = (mw - 48) * sc;
      const xStart = mx + mw * 0.5 - span * 0.5;
      ctx.strokeStyle = r === 0 ? '#4ade80' : '#16a34a'; ctx.lineWidth = r === 0 ? 2.4 : 1.5;
      ctx.beginPath();
      for (let c = 0; c < 16; c++) {
        const px2 = xStart + (c / 15) * span;
        const py2 = yBase - host._spec16[(c + r * 2) % 16] * (120 * sc);
        if (c === 0) ctx.moveTo(px2, py2); else ctx.lineTo(px2, py2);
      }
      ctx.stroke();
    }
    const sbw = (mw - 56) / 16;
    for (let b = 0; b < 16; b++) {
      const sp = host._spec16[b] * 48;
      ctx.fillStyle = 'rgba(74, 222, 128, 0.36)';
      ctx.fillRect(mx + 28 + b * sbw, my + mh - 14 - sp, sbw - 4, sp);
    }
  } else if (host.kittMode === 1) {
    // Green CRT Oscilloscope Trace
    const wPts = data?.waveMain;
    ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (let i = 0; i < 64; i++) {
      const u = i / 63;
      const s = (!wPts || host._energy <= 0.001) ? 0 : wPts[(u * (wPts.length - 1)) | 0];
      const wx = mx + 22 + u * (mw - 44), wy = my + mh * 0.54 + s * 76 * host._energy;
      if (i === 0) ctx.moveTo(wx, wy); else ctx.lineTo(wx, wy);
    }
    ctx.stroke();
  } else {
    // Vector Polar Radar Grid
    const rCx = mx + mw * 0.5, rCy = my + mh * 0.54;
    ctx.strokeStyle = '#16a34a'; ctx.lineWidth = 1.4;
    for (let r = 34; r <= 102; r += 34) {
      ctx.beginPath(); ctx.arc(rCx, rCy, r, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let b = 0; b <= 16; b++) {
      const ang = (b / 16) * Math.PI * 2;
      const rr = 28 + host._spec16[b % 16] * 78;
      if (b === 0) ctx.moveTo(rCx + Math.cos(ang) * rr, rCy + Math.sin(ang) * rr);
      else ctx.lineTo(rCx + Math.cos(ang) * rr, rCy + Math.sin(ang) * rr);
    }
    ctx.stroke();
  }
  host._finishCarLens(ctx, mx, my, mw, mh, 10, 0.06);

  // Far-Right Digital Red 7-Segment MPH & SPL Telemetry Pod
  const rxP = rx + 880, ryP = ry + 64, rwP = rw - 922, rhP = 330;
  host._beginCarLens(ctx, rxP, ryP, rwP, rhP, '#050507', 8);
  const mph = Math.round(55 + host._bass * 95);
  const mStr = String(mph).padStart(3, ' ');
  for (let d = 0; d < 3; d++) {
    host._draw7Seg(ctx, mStr[d], rxP + 18 + d * 46, ryP + 36, 36, 62, '#ef4444', 'rgba(239,68,68,0.08)');
  }
  ctx.font = `700 9px ${CARL_FONT_MONO}`; ctx.fillStyle = '#f87171'; ctx.textAlign = 'center';
  ctx.fillText('MPH SPEED', rxP + rwP * 0.5, ryP + 118);
  // Right 10-seg Crimson dB Bar
  const splLit = Math.round(host._energy * 10);
  for (let r = 0; r < 10; r++) {
    ctx.fillStyle = r < splLit ? CARL_KITT_COLS[r] : 'rgba(255,255,255,0.06)';
    ctx.fillRect(rxP + 32, ryP + rhP - 44 - (r + 1) * 16, rwP - 64, 11);
  }
  ctx.font = `700 8.5px ${CARL_FONT_MONO}`; ctx.fillStyle = '#e2e8f0';
  ctx.fillText('dB SPL', rxP + rwP * 0.5, ryP + rhP - 16);
  host._finishCarLens(ctx, rxP, ryP, rwP, rhP, 8, 0.055);
  host._endCarStage(ctx);
}

/* ========================================================================
   6. HYPERCAR 12.3" PANORAMIC CARBON OLED COCKPIT
   ======================================================================== */
function _carlDrawHypercarHUD(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARL_FREQ_32, host._spec32, host._peak32, 32);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1120, 465, 'dash');
  host._drawDinBezel(ctx, rx, ry, rw, rh, 'piano', 16);

  const ac = host.accentColor;
  const drvCol = host.hudDrive === 2 ? '#f43f5e' : (host.hudDrive === 0 ? '#4ef288' : '#38bdf8');
  const hudPri = ac ? ac.hex : drvCol;

  // Full 12.3" Frameless Widescreen Panoramic OLED Glass
  const ox = rx + 24, oy = ry + 24, ow = rw - 48, oh = rh - 86;
  host._addHit(ox, oy, ow, oh, 'hudMode');
  host._beginCarLens(ctx, ox, oy, ow, oh, '#020612', 14);

  // Left Ring Gauge (RPM & Peak Power) + Right Ring Gauge (Spatial Stage)
  const gCxL = ox + 128, gCxR = ox + ow - 128, gCy = oy + oh * 0.52, gR = 88;
  for (let side = 0; side < 2; side++) {
    const gx = side === 0 ? gCxL : gCxR;
    const val = side === 0 ? Math.min(1, host._bass * 1.15) : Math.min(1, host._mid * 1.15);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.arc(gx, gCy, gR, Math.PI * 0.72, Math.PI * 2.28); ctx.stroke();
    ctx.strokeStyle = hudPri; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.arc(gx, gCy, gR, Math.PI * 0.72, Math.PI * (0.72 + Math.min(1, val * 1.15) * 1.56)); ctx.stroke();
    const nAng = Math.PI * (0.72 + Math.min(1, val * 1.15) * 1.56);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(gx + Math.cos(nAng) * (gR - 18), gCy + Math.sin(nAng) * (gR - 18));
    ctx.lineTo(gx + Math.cos(nAng) * (gR + 6), gCy + Math.sin(nAng) * (gR + 6));
    ctx.stroke();
    ctx.font = `800 22px ${CARL_FONT_MONO}`; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
    ctx.fillText(side === 0 ? `${Math.round(1200 + host._bass * 7400)}` : `${Math.round(host.volume * 100)}%`, gx, gCy + 6);
    ctx.font = `700 9px ${CARL_FONT_MONO}`; ctx.fillStyle = hudPri;
    ctx.fillText(side === 0 ? 'RPM x100' : 'STAGE GAIN', gx, gCy + 30);
  }

  // Center Panoramic OLED Display Canvas
  const cx0 = ox + 252, cw0 = ow - 504, cy0 = oy + 40, ch0 = oh - 60;
  ctx.font = `700 10px ${CARL_FONT_MONO}`; ctx.fillStyle = hudPri; ctx.textAlign = 'left';
  ctx.fillText(`SPATIAL OLED // ${_carlCleanDot(host._trackTitle, 18)}`, cx0, oy + 26);
  ctx.textAlign = 'right'; ctx.fillStyle = '#ffffff';
  ctx.fillText(['COMFORT', 'SPORT', 'TRACK'][host.hudDrive], cx0 + cw0, oy + 26);

  if (host.hudMode === 0) {
    // Mode 0: 3 Layered Aurora Flowing Wave Ribbons + Mirrored 32-Band Glass Floor + Peak Caps
    for (let lyr = 0; lyr < 3; lyr++) {
      ctx.strokeStyle = lyr === 0 ? '#ffffff' : (lyr === 1 ? hudPri : '#818cf8');
      ctx.lineWidth = lyr === 0 ? 3 : 2;
      ctx.beginPath();
      for (let i = 0; i <= 48; i++) {
        const u = i / 48;
        const amp = (12 + host._energy * 76) * (1 - lyr * 0.2);
        const yOff = host._energy > 0.002 ? Math.sin(u * 8 + host._time * (3.0 - lyr * 0.45) + lyr) * amp : 0;
        const px2 = cx0 + u * cw0, py2 = cy0 + ch0 * 0.42 + yOff;
        if (i === 0) ctx.moveTo(px2, py2); else ctx.lineTo(px2, py2);
      }
      ctx.stroke();
    }
    const bw = cw0 / 32;
    for (let b = 0; b < 32; b++) {
      const sp = host._spec32[b] * 108;
      ctx.fillStyle = _carlHudCol(hudPri, b);
      ctx.fillRect(cx0 + b * bw + 1.5, cy0 + ch0 - sp, bw - 3.5, sp);
      if (host._peak32[b] > 0.015) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(cx0 + b * bw + 1.5, cy0 + ch0 - host._peak32[b] * 108 - 2.5, bw - 3.5, 2.2);
      }
    }
  } else if (host.hudMode === 1) {
    // Mode 1: Full-Height 32-Band Liquid Glass Spectrum Wall
    const bw = cw0 / 32;
    for (let b = 0; b < 32; b++) {
      const sp = host._spec32[b] * (ch0 - 24);
      ctx.fillStyle = ac ? ac.hex : CARL_GLASS_RAINBOW[b % 12];
      ctx.fillRect(cx0 + b * bw + 1.5, cy0 + ch0 - sp, bw - 3.5, sp);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(cx0 + b * bw + 1.5, cy0 + ch0 - sp - 3, bw - 3.5, 2.5);
    }
  } else if (host.hudMode === 2) {
    // Mode 2: Interactive 7-Band Spatial Atmos Touch EQ
    const bw = cw0 / 7, tTop = cy0 + 24, tBot = cy0 + ch0 - 30;
    for (let b = 0; b < 7; b++) {
      const gx = cx0 + (b + 0.5) * bw;
      host._drawCarSlider(ctx, gx - 18, tTop - 10, 36, (tBot - tTop) + 20, (host._hudGains[b] + 12) / 24, {
        ledCol: hudPri, action: 'hudSlider', param: b,
      });
      ctx.font = `700 8.5px ${CARL_FONT_MONO}`; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
      ctx.fillText(CARL_7_LABELS_HUD[b], gx, cy0 + ch0 - 4);
    }
  } else {
    // Mode 3: Concentric Phase Radar + Wave
    const rCx = cx0 + cw0 * 0.5, rCy = cy0 + ch0 * 0.5;
    ctx.strokeStyle = hudPri; ctx.lineWidth = 2;
    for (let ring = 32; ring <= 96; ring += 32) {
      ctx.beginPath(); ctx.arc(rCx, rCy, ring, 0, Math.PI * 2); ctx.stroke();
    }
    const wPts = data?.waveMain;
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i < 64; i++) {
      const u = i / 63;
      const s = (!wPts || host._energy <= 0.001) ? 0 : wPts[(u * (wPts.length - 1)) | 0];
      const px2 = cx0 + u * cw0, py2 = rCy + s * 64 * host._energy;
      if (i === 0) ctx.moveTo(px2, py2); else ctx.lineTo(px2, py2);
    }
    ctx.stroke();
  }
  host._finishCarLens(ctx, ox, oy, ow, oh, 14, 0.055);

  const hudBtns = ['OLED VIEW', 'DRIVE MODE', host._isPlaying ? 'PAUSE' : 'PLAY', 'BASS+', 'TRACK +'];
  const hudActs = [['hudMode', 0], ['hudDrive', 0], ['playPause', 0], ['dbfb', 0], ['nextPreset', 0]];
  for (let i = 0; i < 5; i++) {
    host._drawCarBtn(ctx, rx + 180 + i * 156, ry + rh - 46, 140, 28, hudBtns[i], {
      fontSize: 8.5, textCol: i <= 1 ? hudPri : '#e2e8f0', litBar: i === 1 ? hudPri : null,
      action: hudActs[i][0], param: hudActs[i][1],
    });
  }
  host._endCarStage(ctx);
}

function _carlHudCol(hudPri, b) {
  return b % 3 === 0 ? '#ffffff' : hudPri;
}

/* ========================================================================
   7. BLAUPUNKT BREMEN SQR 46 + BEA 80 — 1980s EURO AUTOBAHN STACK
   ======================================================================== */
function _carlDrawBlaupunktStack(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARL_FREQ_7, host._spec7, host._peak7, 7);
  _carlUpdateVU(host, data);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1040, 540, 'dash');

  const isGreen = host.blauIlm === 1;
  const ac = host.accentColor;
  const ambCol = ac ? ac.hex : (isGreen ? '#4ef288' : '#ff8c1a');

  // Upper 1-DIN: Blaupunkt Bremen SQR 46 Auto-Reverse Cassette Receiver
  const uH = 262;
  host._drawDinBezel(ctx, rx, ry, rw, uH, 'dash', 8);

  // Iconic Blaupunkt "Blue Dot" Emblem + Bremen SQR 46 Print
  drawHardwareEmblem(ctx, 'BLAUPUNKT', rx + 28, ry + 30, 12.5, { align: 'left', finish: 'chrome' });
  ctx.font = `700 9px ${CARL_FONT_MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'right';
  ctx.fillText('BREMEN SQR 46  //  HIGH-POWER AUTOBAHN', rx + rw - 28, ry + 29);

  // Left Autobahn Tactile Volume Knob + Illumination Switch
  host._drawCarKnob(ctx, rx + 82, ry + 124, 38, host.volume, { haloCol: ambCol, action: 'volKnob' });
  host._drawCarBtn(ctx, rx + 36, ry + 194, 92, 26, 'ILLUM', { fontSize: 8.5, textCol: ambCol, action: 'blauIlm' });

  // Illuminated Cassette Bay with Spinning Backlit Tape Reels
  const cx = rx + 168, cy = ry + 62, cw = 268, ch = 122;
  host._beginCarLens(ctx, cx, cy, cw, ch, '#0a0704', 6);
  ctx.fillStyle = '#1f1912'; ctx.fillRect(cx + 20, cy + 20, cw - 40, ch - 40);
  const spin = host._isPlaying ? host._time * (3.2 + host._energy * 2.4) : 0;
  for (let r = 0; r < 2; r++) {
    const rCx = cx + (r === 0 ? 78 : cw - 78), rCy = cy + ch * 0.5;
    ctx.strokeStyle = ambCol; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(rCx, rCy, 24, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = ambCol;
    for (let t = 0; t < 4; t++) {
      const ang = spin + (t / 4) * Math.PI * 2;
      ctx.fillRect(rCx + Math.cos(ang) * 12 - 3, rCy + Math.sin(ang) * 12 - 3, 6, 6);
    }
  }
  ctx.fillStyle = '#030303'; ctx.fillRect(cx + 104, cy + 44, 60, 34);
  host._finishCarLens(ctx, cx, cy, cw, ch, 6, 0.055);

  // Right Backlit Euro Amber LCD Readout + Live 7-Band Autobahn Dot-Matrix RTA
  const dx = rx + 462, dy = ry + 62, dw = rw - 500, dh = 122;
  host._beginCarLens(ctx, dx, dy, dw, dh, isGreen ? '#061a0e' : '#1a0c02', 6);
  host._drawDotText(ctx, `TAPE  ${_carlCleanDot(host._trackTitle, 11)}`, dx + 16, dy + 16, 2.2, 0.7, ambCol);
  host._drawDotText(ctx, `FM 104.3  ${host.blauDolby ? 'DOLBY C' : 'METAL'}`, dx + 16, dy + 54, 2.0, 0.7, '#ffffff');
  const blSpX = dx + dw - 188, blSpW = 172;
  const blBw = blSpW / 7;
  for (let b = 0; b < 7; b++) {
    const lit = Math.round(host._spec7[b] * 8);
    const pk = Math.min(7, Math.round(host._peak7[b] * 8));
    for (let r = 0; r < 8; r++) {
      const on = r < lit || (r === pk && host._peak7[b] > 0.02);
      ctx.fillStyle = !on ? 'rgba(255,255,255,0.08)' : (r === pk ? '#ffffff' : ambCol);
      ctx.fillRect(blSpX + b * blBw + 2, dy + dh - 14 - (r + 1) * 11, blBw - 5, 8);
    }
  }
  host._finishCarLens(ctx, dx, dy, dw, dh, 6, 0.05);

  const blBtns = ['PLAY / PAUSE', host.blauDolby ? 'DOLBY C*' : 'DOLBY OFF', 'VF / ARI', 'CPS SCAN', 'LOUD'];
  const blActs = [['playPause', 0], ['blauDolby', 0], ['nextPreset', 0], ['prevPreset', 0], ['dbfb', 0]];
  for (let i = 0; i < 5; i++) {
    host._drawCarBtn(ctx, rx + 168 + i * 164, ry + 206, 148, 28, blBtns[i], {
      fontSize: 8.5, textCol: i === 0 ? '#ffffff' : ambCol, litBar: i <= 1 ? ambCol : null,
      action: blActs[i][0], param: blActs[i][1],
    });
  }

  // Lower 1-DIN: Blaupunkt BEA 80 Equalizer Booster (7 Draggable Amber Sliders + Twin 10-LED L/R Output)
  const lY = ry + uH + 20, lH = rh - uH - 20;
  host._drawDinBezel(ctx, rx, lY, rw, lH, 'dash', 8);
  ctx.font = `700 9.5px ${CARL_FONT_MONO}`; ctx.fillStyle = ambCol; ctx.textAlign = 'left';
  ctx.fillText('BLAUPUNKT BEA 80  //  80W 7-BAND EQUALIZER BOOSTER', rx + 26, lY + 26);

  const sX0 = rx + 42, sStep = 98, sTop = lY + 52, sH = lH - 86;
  for (let b = 0; b < 7; b++) {
    const sx = sX0 + b * sStep;
    host._drawCarSlider(ctx, sx, sTop, 50, sH, (host._blauGains[b] + 12) / 24, {
      ledCol: ambCol, ledGlow: isGreen ? 'rgba(78,242,136,0.35)' : 'rgba(255,140,26,0.35)',
      action: 'blauSlider', param: b,
    });
    ctx.font = `700 8.5px ${CARL_FONT_MONO}`; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
    ctx.fillText(CARL_7_LABELS_BLAU[b], sx + 25, lY + lH - 14);
  }

  // Right Twin 10-LED Output Watt Bargraphs inside BEA 80
  const wx = rx + 760, wy = lY + 46, ww = rw - 790, wh = lH - 68;
  host._beginCarLens(ctx, wx, wy, ww, wh, '#050403', 6);
  for (let ch = 0; ch < 2; ch++) {
    const val = ch === 0 ? host._lVuL : host._lVuR;
    const pk = ch === 0 ? host._lVuPkL : host._lVuPkR;
    const lit = Math.round(val * 10);
    const pkSeg = Math.min(9, Math.round(pk * 10));
    const bx = wx + 54 + ch * 96;
    for (let s = 0; s < 10; s++) {
      const on = s < lit || (s === pkSeg && pk > 0.02);
      ctx.fillStyle = on ? (s === pkSeg && s >= lit ? '#ffffff' : (s >= 8 ? '#ef4444' : ambCol)) : 'rgba(255,255,255,0.06)';
      ctx.fillRect(bx, wy + wh - 24 - (s + 1) * 14, 46, 10);
    }
    ctx.font = `700 8px ${CARL_FONT_MONO}`; ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'center';
    ctx.fillText(ch === 0 ? 'L OUT' : 'R OUT', bx + 23, wy + wh - 8);
  }
  host._finishCarLens(ctx, wx, wy, ww, wh, 6, 0.05);
  host._endCarStage(ctx);
}

/* ========================================================================
   8. DENON DCT-Z1 — COPPER-CHASSIS AUDIOPHILE REFERENCE CD TUNER
   ======================================================================== */
function _carlDrawDenonDCT(host, ctx, w, h, data) {
  host._updateSpectrumBands(data, CARL_FREQ_16, host._spec16, host._peak16, 16);
  _carlUpdateVU(host, data);
  const { rx, ry, rw, rh } = host._beginCarStage(ctx, w, h, 1100, 376, 'dash');
  host._drawDinBezel(ctx, rx, ry, rw, rh, 'silver', 8);

  const ac = host.accentColor;
  const denCol = ac ? ac.hex : (host.denIlm === 1 ? '#ffffff' : (host.denIlm === 2 ? '#38bdf8' : '#ffb84d'));

  // Warm Brushed Copper Signature Inlay Strip (Signature DCT-Z1 Copper-Plated Chassis Detail!)
  ctx.fillStyle = host._lgrad(ctx, 'dencop:' + (ry | 0), rx + 18, ry + 14, rx + rw - 18, ry + 14, [
    0, '#78350f', 0.28, '#d97706', 0.5, '#f59e0b', 0.72, '#d97706', 1, '#78350f',
  ]);
  ctx.fillRect(rx + 18, ry + 14, rw - 36, 4);

  drawHardwareEmblem(ctx, 'DENON', rx + 30, ry + 36, 15, { align: 'left', finish: 'obsidian' });
  ctx.font = `700 9px ${CARL_FONT_MONO}`; ctx.fillStyle = '#475569'; ctx.textAlign = 'right';
  ctx.fillText('DCT-Z1  //  ALPHA 24-BIT COPPER REFERENCE', rx + rw - 30, ry + 34);

  // Dual Champagne Machined Knobs
  host._drawCarKnob(ctx, rx + 92, ry + 150, 44, host.volume, { haloCol: denCol, action: 'volKnob' });
  host._drawCarKnob(ctx, rx + rw - 92, ry + 150, 44, host._denTone, { haloCol: denCol, action: 'denTone' });
  ctx.font = `700 8.5px ${CARL_FONT_MONO}`; ctx.fillStyle = '#1e293b'; ctx.textAlign = 'center';
  ctx.fillText('VOLUME', rx + 92, ry + 220);
  ctx.fillText('TUNING / BAL', rx + rw - 92, ry + 220);

  // Crisp Low-Glare Audiophile VFD Display Window
  const dx = rx + 178, dy = ry + 48, dw = rw - 356, dh = 240;
  host._addHit(dx, dy, dw, dh, 'denMode');
  host._beginCarLens(ctx, dx, dy, dw, dh, '#050608', 8);

  host._drawDotText(ctx, `ALPHA24  ${_carlCleanDot(host._trackTitle, 14)}`, dx + 18, dy + 14, 2.3, 0.7, denCol);
  ctx.font = `700 8.5px ${CARL_FONT_MONO}`; ctx.fillStyle = denCol; ctx.textAlign = 'right';
  ctx.fillText(`${host.denAlpha ? 'ALPHA-24 ON' : 'BYPASS'}`, dx + dw - 18, dy + 24);

  if (host.denMode === 0) {
    // 16-Band Fine Studio VFD Bars + Peak Caps + Twin Horizontal Peak Bars
    const bw = (dw - 48) / 16;
    for (let b = 0; b < 16; b++) {
      const bh = host._spec16[b] * 116;
      ctx.fillStyle = denCol;
      ctx.fillRect(dx + 24 + b * bw + 2, dy + dh - 24 - bh, bw - 5, bh);
      if (host._peak16[b] > 0.02) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(dx + 24 + b * bw + 2, dy + dh - 27 - host._peak16[b] * 116, bw - 5, 2.8);
      }
    }
    for (let ch = 0; ch < 2; ch++) {
      const val = ch === 0 ? host._lVuL : host._lVuR;
      const barW = dw - 96;
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(dx + 64, dy + 48 + ch * 16, barW, 8);
      ctx.fillStyle = denCol;
      ctx.fillRect(dx + 64, dy + 48 + ch * 16, val * barW, 8);
      ctx.font = `700 8px ${CARL_FONT_MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'left';
      ctx.fillText(ch === 0 ? 'L' : 'R', dx + 26, dy + 55 + ch * 16);
    }
  } else if (host.denMode === 1) {
    // Twin Champagne VU Bars Inside Display
    const cw = dw * 0.42;
    for (let s = 0; s < 2; s++) {
      const cx2 = dx + dw * (s === 0 ? 0.28 : 0.72), cy2 = dy + dh * 0.62, r = 68;
      ctx.fillStyle = '#fef3c7'; ctx.beginPath(); ctx.arc(cx2, cy2, r, 0, Math.PI * 2); ctx.fill();
      const val = s === 0 ? host._lVuL : host._lVuR;
      const ang = Math.PI * 1.18 + Math.min(1, val) * (Math.PI * 0.64);
      ctx.strokeStyle = '#b91c1c'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(cx2, cy2 + r * 0.36); ctx.lineTo(cx2 + Math.cos(ang) * (r * 0.86), cy2 + r * 0.36 + Math.sin(ang) * (r * 0.86)); ctx.stroke();
      ctx.font = `700 9px ${CARL_FONT_MONO}`; ctx.fillStyle = '#1e293b'; ctx.textAlign = 'center';
      ctx.fillText(s === 0 ? 'LEFT VU' : 'RIGHT VU', cx2, cy2 + 8);
    }
  } else {
    // Pure Alpha-24 Oscilloscope Trace
    const wPts = data?.waveMain;
    ctx.strokeStyle = denCol; ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let i = 0; i < 64; i++) {
      const u = i / 63;
      const s = (!wPts || host._energy <= 0.001) ? 0 : wPts[(u * (wPts.length - 1)) | 0];
      const wx = dx + 24 + u * (dw - 48), wy = dy + 134 + s * 54 * host._energy;
      if (i === 0) ctx.moveTo(wx, wy); else ctx.lineTo(wx, wy);
    }
    ctx.stroke();
  }
  host._finishCarLens(ctx, dx, dy, dw, dh, 8, 0.055);

  const dBtns = [['ILLUM', 'denIlm'], ['ALPHA 24', 'denAlpha'], ['DISP', 'denMode'], [host._isPlaying ? 'PAUSE' : 'PLAY', 'playPause'], ['TRACK +', 'nextPreset']];
  for (let i = 0; i < 5; i++) {
    host._drawCarBtn(ctx, rx + 216 + i * 136, ry + rh - 48, 122, 28, dBtns[i][0], {
      fontSize: 8.5, textCol: i === 0 ? denCol : '#f8fafc', litBar: i === 2 ? denCol : null,
      action: dBtns[i][1], param: 0,
    });
  }
  host._endCarStage(ctx);
}
