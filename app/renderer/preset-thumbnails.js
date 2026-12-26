// Sonora — Live-Engine Offscreen Preset Thumbnail Capture Queue (16:9 True-to-Life Captures)
// Captures real 16:9 frames directly from SonoraCanvasEngine (2D suites & hardware decks),
// SonoraWebGLEngine (3D GLSL Worlds), and option-faithful AudioMotion spectrum renderers.

import { GRADIENTS, BASE } from './presets.js';
import { SonoraCanvasEngine } from './canvas-engine.js';
import { SonoraWebGLEngine } from './webgl-engine.js';
import { SonoraCinemaEngine } from './cinema-engine.js';
import { ambientBackdrop } from './ambient-backdrop.js';
import { isArchiveLoadedForPreset } from './archive-loader.js';
import {
  THUMB_CANVAS_W,
  THUMB_CANVAS_H,
  THUMB_DISPLAY_W,
  THUMB_DISPLAY_H,
  THUMB_GL_W,
  THUMB_GL_H,
  getThumbnailWarmupPolicy,
  buildShowcaseAudioFrame,
} from './thumb-policy.js';

const THUMB_CACHE = new Map();
const MAX_CACHE_ENTRIES = 480;
const PENDING_EL_META = new WeakMap();

let offscreenCanvasEng = null;
let offscreenGlEng = null;
let offscreenCinemaEng = null;
let showcasePool = null;

const queue = [];
const queuedEls = new Set();
let observer = null;
let observerRoot = null;
let scrollBoundRoot = null;
let scrollTimer = 0;
let rafHandle = 0;
let activeGeneration = 1;

function getShowcasePool() {
  if (showcasePool) return showcasePool;
  const count = 24;
  showcasePool = new Array(count);
  for (let i = 0; i < count; i++) {
    showcasePool[i] = buildShowcaseAudioFrame(i, count);
  }
  return showcasePool;
}

export function getShowcaseAudioData(step = 12, totalSteps = 24) {
  const pool = getShowcasePool();
  if (totalSteps <= 1) return pool[12];
  const idx = Math.max(0, Math.min(pool.length - 1, Math.round((step / Math.max(1, totalSteps - 1)) * (pool.length - 1))));
  return pool[idx];
}

function getCanvasThumbEngine() {
  if (offscreenCanvasEng) return offscreenCanvasEng;
  const cvs = document.createElement('canvas');
  cvs.width = THUMB_CANVAS_W;
  cvs.height = THUMB_CANVAS_H;
  const eng = new SonoraCanvasEngine(cvs);
  eng.getTrackTitle = () => 'SONORA MASTERING · 24-BIT / 96 KHZ';
  eng.getVolume = () => 0.85;
  eng.getLimiterCeiling = () => -1.0;
  eng.getIsPlaying = () => true;
  eng.showPeakCallouts = true;
  eng.showFreqZones = true;
  eng.refTargetMode = 'balanced';
  eng.resize = () => {
    eng.dpr = 1;
    eng.w = THUMB_CANVAS_W;
    eng.h = THUMB_CANVAS_H;
    if (eng.canvas.width !== THUMB_CANVAS_W || eng.canvas.height !== THUMB_CANVAS_H) {
      eng.canvas.width = THUMB_CANVAS_W;
      eng.canvas.height = THUMB_CANVAS_H;
      eng._staticKey = '';
    }
    eng.ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (eng.mode === 'spectrogram') eng._ensureSpecBuffer();
  };
  offscreenCanvasEng = eng;
  return eng;
}

function getWebGLThumbEngine() {
  if (offscreenGlEng) return offscreenGlEng;
  offscreenGlEng = new SonoraWebGLEngine(null, {
    offscreen: true,
    width: THUMB_GL_W,
    height: THUMB_GL_H,
  });
  offscreenGlEng.setShowEqLine?.(true);
  offscreenGlEng.setStageLighting?.(1.04, 1.0, 0);
  return offscreenGlEng;
}

function getCinemaThumbEngine() {
  if (offscreenCinemaEng) return offscreenCinemaEng;
  offscreenCinemaEng = new SonoraCinemaEngine(null, {
    offscreen: true,
    width: THUMB_GL_W,
    height: THUMB_GL_H,
  });
  offscreenCinemaEng.setStageLighting?.(1.04, 1.0, 0);
  return offscreenCinemaEng;
}

function drawAmSpectrumPreview(ctx, w, h, preset, isLight) {
  const opt = { ...BASE, ...(preset.options || {}) };
  let gradName = opt.gradient || 'glacier';
  if (isLight && gradName === 'obsidian') gradName = 'obsidianLight';
  const gradDef = GRADIENTS[gradName] || GRADIENTS.glacier;
  const stops = gradDef.stops || ['#ffffff', '#38bdf8', '#1d4ed8'];
  const cTop = stops[0] || '#ffffff';
  const cMid = stops[Math.floor(stops.length * 0.5)] || stops[0];
  const cLow = stops[stops.length - 1] || cMid;

  // Authentic studio darkroom / porcelain surface matching live AudioMotion stage
  const bgBase = isLight && gradName === 'obsidianLight' ? '#ebe7df' : (gradDef.bgColor || '#0c0b0a');
  ctx.fillStyle = bgBase;
  ctx.fillRect(0, 0, w, h);

  const bgGlow = ctx.createRadialGradient(w * 0.5, h * 0.62, 10, w * 0.5, h * 0.55, w * 0.66);
  bgGlow.addColorStop(0, `${cMid}2e`);
  bgGlow.addColorStop(0.65, `${cLow}14`);
  bgGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = bgGlow;
  ctx.fillRect(0, 0, w, h);

  // Subtle acoustic scale gridlines
  ctx.save();
  ctx.strokeStyle = isLight ? 'rgba(20,18,16,0.07)' : 'rgba(255,248,235,0.06)';
  ctx.lineWidth = 1;
  for (let g = 1; g <= 4; g++) {
    const gy = Math.round((h * g) / 5) + 0.5;
    ctx.beginPath();
    ctx.moveTo(14, gy);
    ctx.lineTo(w - 14, gy);
    ctx.stroke();
  }
  ctx.restore();

  const audio = getShowcaseAudioData(18, 24);

  if (opt.radial) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const minDim = Math.min(w, h);
    const baseR = minDim * Math.max(0.18, Math.min(0.40, (opt.radius || 0.28) * 1.12));
    const maxSpike = minDim * 0.34;
    const spokes = opt.mode >= 6 ? 72 : 54;
    const spin = (opt.spinSpeed || 0) * 0.16;

    ctx.save();
    ctx.strokeStyle = `${cMid}58`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
    ctx.stroke();

    const rGrad = ctx.createRadialGradient(cx, cy, baseR * 0.35, cx, cy, baseR + maxSpike);
    rGrad.addColorStop(0, cLow);
    rGrad.addColorStop(0.55, cMid);
    rGrad.addColorStop(1, cTop);

    ctx.fillStyle = rGrad;
    ctx.strokeStyle = rGrad;
    for (let i = 0; i < spokes; i++) {
      const ang = (i / spokes) * Math.PI * 2 - Math.PI * 0.5 + spin;
      const specIdx = Math.min(1023, Math.floor(Math.pow(i / spokes, 1.45) * 680) + 4);
      const val = audio.specSmooth[specIdx] || 0.22;
      const len = val * maxSpike;
      const rIn = opt.radialInvert ? Math.max(10, baseR - len * 0.72) : baseR;
      const rOut = opt.radialInvert ? baseR : baseR + len;
      ctx.lineWidth = opt.ledBars ? 3.4 : 2.8;
      ctx.globalAlpha = 0.90;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
      ctx.lineTo(cx + Math.cos(ang) * rOut, cy + Math.sin(ang) * rOut);
      ctx.stroke();
      if (opt.showPeaks) {
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = cTop;
        const rp = rOut + (opt.radialInvert ? -5 : 5);
        ctx.fillRect(cx + Math.cos(ang) * rp - 1.3, cy + Math.sin(ang) * rp - 1.3, 2.6, 2.6);
      }
    }
    ctx.restore();
    return;
  }

  const reflexRatio = Math.max(0, Math.min(0.45, opt.reflexRatio || 0));
  const floorY = Math.round(h * (1 - 0.12 - reflexRatio * 0.42));
  const maxBarH = floorY - 20;
  const padX = 20;
  const spanW = w - padX * 2;

  const isAreaLine = (opt.mode === 10 || (opt.lineWidth > 0 && opt.fillAlpha < 0.82));
  if (isAreaLine) {
    const pts = 68;
    const areaG = ctx.createLinearGradient(0, 18, 0, floorY);
    areaG.addColorStop(0, cTop);
    areaG.addColorStop(0.5, cMid);
    areaG.addColorStop(1, `${cLow}18`);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(padX, floorY);
    for (let i = 0; i < pts; i++) {
      const u = i / (pts - 1);
      const val = audio.specSmooth[Math.floor(Math.pow(u, 1.55) * 720) + 4] || 0.2;
      ctx.lineTo(padX + u * spanW, floorY - val * maxBarH);
    }
    ctx.lineTo(padX + spanW, floorY);
    ctx.closePath();
    ctx.globalAlpha = Math.max(0.28, Math.min(0.86, opt.fillAlpha || 0.48));
    ctx.fillStyle = areaG;
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i < pts; i++) {
      const u = i / (pts - 1);
      const val = audio.specSmooth[Math.floor(Math.pow(u, 1.55) * 720) + 4] || 0.2;
      const x = padX + u * spanW;
      const y = floorY - val * maxBarH;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.globalAlpha = 0.96;
    ctx.strokeStyle = cTop;
    ctx.lineWidth = Math.max(2.0, opt.lineWidth || 2.4);
    ctx.stroke();

    if (reflexRatio > 0.02) {
      ctx.globalAlpha = Math.min(0.32, (opt.reflexAlpha || 0.24) * 1.15);
      ctx.beginPath();
      for (let i = 0; i < pts; i++) {
        const u = i / (pts - 1);
        const val = audio.specSmooth[Math.floor(Math.pow(u, 1.55) * 720) + 4] || 0.2;
        const x = padX + u * spanW;
        const y = floorY + val * maxBarH * reflexRatio * 0.82;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  const barCounts = [36, 48, 42, 32, 28, 24, 20, 48, 64];
  const nBars = barCounts[opt.mode] || 42;
  const barSpace = Math.max(0.08, Math.min(0.45, opt.barSpace ?? 0.16));
  const stepW = spanW / nBars;
  const bw = Math.max(2.5, stepW * (1 - barSpace));

  const vGrad = ctx.createLinearGradient(0, 18, 0, floorY);
  vGrad.addColorStop(0, cTop);
  vGrad.addColorStop(0.5, cMid);
  vGrad.addColorStop(1, cLow);

  const isLed = Boolean(opt.ledBars || opt.trueLeds);
  const segH = 4.5;
  const segGap = 1.8;

  for (let i = 0; i < nBars; i++) {
    const u = i / Math.max(1, nBars - 1);
    const idx = Math.floor(Math.pow(u, 1.6) * 740) + 4;
    const val = audio.specSmooth[idx] || 0.25;
    const bh = Math.max(6, val * maxBarH);
    const x = padX + i * stepW + (stepW - bw) * 0.5;
    const y = floorY - bh;

    ctx.fillStyle = vGrad;
    ctx.globalAlpha = opt.alphaBars ? (0.45 + val * 0.55) : (opt.fillAlpha ?? 0.94);
    if (isLed) {
      for (let sy = floorY - segH; sy >= y; sy -= (segH + segGap)) {
        ctx.fillRect(x, sy, bw, segH);
      }
    } else if (opt.roundBars && bw >= 4) {
      ctx.beginPath();
      ctx.roundRect(x, y, bw, bh, Math.min(bw * 0.45, 4));
      ctx.fill();
    } else {
      ctx.fillRect(x, y, bw, bh);
    }

    if (opt.outlineBars) {
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = cTop;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, Math.max(1, bw - 1), Math.max(1, bh - 1));
    }

    if (opt.showPeaks) {
      const py = Math.max(12, y - 6);
      ctx.fillStyle = cTop;
      ctx.globalAlpha = 0.94;
      ctx.fillRect(x, py, bw, 2.2);
    }

    if (reflexRatio > 0.02) {
      const rH = bh * reflexRatio * 0.72;
      ctx.fillStyle = cLow;
      ctx.globalAlpha = Math.min(0.28, (opt.reflexAlpha || 0.22));
      ctx.fillRect(x, floorY + 2, bw, rH);
    }
  }
  ctx.globalAlpha = 1;

  if (opt.showScaleX !== false) {
    ctx.fillStyle = isLight ? 'rgba(20,18,16,0.22)' : 'rgba(255,248,235,0.18)';
    ctx.fillRect(padX, floorY, spanW, 1);
    ctx.font = '500 9px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = isLight ? 'rgba(20,18,16,0.42)' : 'rgba(235,228,215,0.40)';
    ctx.textAlign = 'center';
    const marks = ['60', '250', '1k', '4k', '16k'];
    for (let m = 0; m < marks.length; m++) {
      const mx = padX + (m / (marks.length - 1)) * spanW;
      ctx.fillText(marks[m], mx, floorY + 12);
    }
  }
}

function hashPresetSeed(input) {
  const str = String(input || 'sonora-archive');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function makeSeededRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseColorRgb(color, fallback) {
  if (typeof color !== 'string') return fallback;
  const s = color.trim();
  if (s[0] === '#') {
    const hex = s.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return { r, g, b };
    } else if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return { r, g, b };
    }
  }
  const m = s.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (m) {
    return {
      r: Math.max(0, Math.min(255, Math.round(Number(m[1])))),
      g: Math.max(0, Math.min(255, Math.round(Number(m[2])))),
      b: Math.max(0, Math.min(255, Math.round(Number(m[3])))),
    };
  }
  return fallback;
}

function rgba(rgb, alpha) {
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

function drawProceduralArchivePreview(tctx, tw, th, preset, isLight) {
  const seed = hashPresetSeed(preset?.id || preset?.name || preset?.canvasMode || preset?.shaderMode || preset?.cinemaMode);
  const rand = makeSeededRng(seed);
  const rawPal = Array.isArray(preset?.palette) && preset.palette.length
    ? preset.palette
    : (GRADIENTS[preset?.options?.gradient]?.stops || []);

  const fallbackAccent = { r: 221, g: 160, b: 80 };
  const cAccent = parseColorRgb(preset?.accent || preset?.color || rawPal[1] || rawPal[0], fallbackAccent);
  const cHi = parseColorRgb(rawPal[0] || preset?.accent || preset?.color, { r: 245, g: 238, b: 224 });
  const cMid = parseColorRgb(rawPal[Math.floor(rawPal.length * 0.5)] || preset?.accent || preset?.color, cAccent);
  const cLow = parseColorRgb(rawPal[rawPal.length - 1] || preset?.color || preset?.accent, cAccent);

  const scale = Math.max(0.5, Math.min(tw / THUMB_DISPLAY_W, th / THUMB_DISPLAY_H));
  const engine = String(preset?.engine || '').trim().toLowerCase();

  tctx.save();
  tctx.globalAlpha = 1;

  // Base studio darkroom / lightroom gradient
  const bg = tctx.createLinearGradient(0, 0, tw, th);
  if (isLight) {
    bg.addColorStop(0, '#f0ebe2');
    bg.addColorStop(1, '#dfd7ca');
  } else {
    bg.addColorStop(0, '#0f0e0d');
    bg.addColorStop(1, '#080707');
  }
  tctx.fillStyle = bg;
  tctx.fillRect(0, 0, tw, th);

  // Tinted ambient studio wash positioned deterministically by preset id
  const gx = tw * (0.28 + rand() * 0.44);
  const gy = th * (0.26 + rand() * 0.36);
  const wash = tctx.createRadialGradient(gx, gy, Math.max(6, tw * 0.02), gx, gy, tw * 0.68);
  wash.addColorStop(0, rgba(cMid, isLight ? 0.24 : 0.28));
  wash.addColorStop(0.52, rgba(cLow, isLight ? 0.10 : 0.14));
  wash.addColorStop(1, 'rgba(0,0,0,0)');
  tctx.fillStyle = wash;
  tctx.fillRect(0, 0, tw, th);

  // Subtle architectural / mastering grid
  tctx.strokeStyle = isLight ? 'rgba(28, 24, 20, 0.055)' : 'rgba(255, 246, 232, 0.05)';
  tctx.lineWidth = Math.max(0.75, scale);
  const cols = 8;
  const rows = 4;
  tctx.beginPath();
  for (let i = 1; i < cols; i++) {
    const x = Math.round((tw * i) / cols) + 0.5;
    tctx.moveTo(x, 0);
    tctx.lineTo(x, th);
  }
  for (let j = 1; j < rows; j++) {
    const y = Math.round((th * j) / rows) + 0.5;
    tctx.moveTo(0, y);
    tctx.lineTo(tw, y);
  }
  tctx.stroke();

  if (engine === 'webgl' || engine === 'webgl2') {
    // WebGL silhouette: polar halo rings + layered glowing horizon sine/ridge waves
    const cx = tw * (0.42 + rand() * 0.16);
    const cy = th * (0.38 + rand() * 0.08);
    const baseR = Math.min(tw, th) * (0.20 + rand() * 0.08);

    // Inner halo bloom
    const halo = tctx.createRadialGradient(cx, cy, baseR * 0.15, cx, cy, baseR * 2.1);
    halo.addColorStop(0, rgba(cHi, isLight ? 0.26 : 0.34));
    halo.addColorStop(0.45, rgba(cAccent, isLight ? 0.16 : 0.18));
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    tctx.fillStyle = halo;
    tctx.fillRect(0, 0, tw, th);

    // Polar halo rings
    const ringCount = 3;
    for (let rIdx = 0; rIdx < ringCount; rIdx++) {
      const r = baseR * (0.76 + rIdx * 0.42);
      const startAng = rand() * Math.PI * 2;
      const sweep = Math.PI * (0.85 + rand() * 0.85);
      tctx.strokeStyle = rgba(rIdx === 0 ? cHi : rIdx === 1 ? cAccent : cMid, isLight ? (0.42 - rIdx * 0.1) : (0.54 - rIdx * 0.12));
      tctx.lineWidth = Math.max(1, (rIdx === 0 ? 1.8 : 1.15) * scale);
      tctx.beginPath();
      tctx.arc(cx, cy, r, 0, Math.PI * 2);
      tctx.globalAlpha = 0.28;
      tctx.stroke();

      tctx.globalAlpha = 0.92;
      tctx.beginPath();
      tctx.arc(cx, cy, r, startAng, startAng + sweep);
      tctx.stroke();
    }
    tctx.globalAlpha = 1;

    // Crosshair micro-ticks
    tctx.strokeStyle = isLight ? 'rgba(24,20,16,0.2)' : 'rgba(255,248,236,0.22)';
    tctx.lineWidth = Math.max(0.75, scale * 0.9);
    const tick = 8 * scale;
    tctx.beginPath();
    tctx.moveTo(cx - tick, cy);
    tctx.lineTo(cx + tick, cy);
    tctx.moveTo(cx, cy - tick);
    tctx.lineTo(cx, cy + tick);
    tctx.stroke();

    // Layered glowing horizon sine/ridge waves
    const waveCount = 4;
    const steps = 64;
    for (let wIdx = 0; wIdx < waveCount; wIdx++) {
      const depth = wIdx / (waveCount - 1);
      const baseY = th * (0.52 + depth * 0.25);
      const amp1 = th * (0.045 + (1 - depth) * 0.065) * (0.75 + rand() * 0.5);
      const amp2 = amp1 * (0.28 + rand() * 0.32);
      const freq1 = 1.6 + rand() * 2.2;
      const freq2 = freq1 * (1.8 + rand() * 1.1);
      const ph1 = rand() * Math.PI * 2;
      const ph2 = rand() * Math.PI * 2;
      const ridgeMix = 0.25 + rand() * 0.45;
      const strokeRgb = wIdx === 0 ? cHi : (wIdx % 2 === 1 ? cAccent : cMid);

      tctx.beginPath();
      tctx.moveTo(0, th);
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const env = 0.42 + 0.58 * Math.sin(u * Math.PI);
        const s1 = Math.sin(u * Math.PI * 2 * freq1 + ph1);
        const s2 = Math.cos(u * Math.PI * 2 * freq2 + ph2);
        const ridge = (1 - Math.abs(s1)) * 2 - 1;
        const y = baseY - env * ((s1 * (1 - ridgeMix) + ridge * ridgeMix) * amp1 + s2 * amp2);
        tctx.lineTo(u * tw, y);
      }
      tctx.lineTo(tw, th);
      tctx.closePath();

      const fillG = tctx.createLinearGradient(0, baseY - amp1 * 1.4, 0, th);
      fillG.addColorStop(0, rgba(strokeRgb, isLight ? (0.14 + depth * 0.14) : (0.16 + depth * 0.18)));
      fillG.addColorStop(1, rgba(cLow, isLight ? 0.08 : 0.42));
      tctx.fillStyle = fillG;
      tctx.fill();

      tctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const env = 0.42 + 0.58 * Math.sin(u * Math.PI);
        const s1 = Math.sin(u * Math.PI * 2 * freq1 + ph1);
        const s2 = Math.cos(u * Math.PI * 2 * freq2 + ph2);
        const ridge = (1 - Math.abs(s1)) * 2 - 1;
        const y = baseY - env * ((s1 * (1 - ridgeMix) + ridge * ridgeMix) * amp1 + s2 * amp2);
        if (i === 0) tctx.moveTo(u * tw, y);
        else tctx.lineTo(u * tw, y);
      }
      tctx.strokeStyle = rgba(strokeRgb, isLight ? (0.48 + depth * 0.28) : (0.52 + depth * 0.34));
      tctx.lineWidth = Math.max(1.0, (1.1 + depth * 0.65) * scale);
      tctx.stroke();
    }
  } else if (engine === 'cinema3d' || engine === 'cinema') {
    // Cinema 3D silhouette: architectural frame/horizon + volumetric spotlight cone + glowing focal orb
    const horizonY = th * (0.60 + rand() * 0.08);
    const orbX = tw * (0.44 + rand() * 0.12);
    const orbY = th * (0.41 + rand() * 0.09);
    const orbR = Math.min(tw, th) * (0.10 + rand() * 0.045);
    const apexX = tw * (0.28 + rand() * 0.44);
    const apexY = -th * 0.08;
    const beamHalfBase = tw * (0.20 + rand() * 0.12);

    // Perspective floor converging to horizon
    const floorGrad = tctx.createLinearGradient(0, horizonY, 0, th);
    floorGrad.addColorStop(0, rgba(cLow, isLight ? 0.20 : 0.32));
    floorGrad.addColorStop(1, isLight ? 'rgba(218, 210, 198, 0.72)' : 'rgba(6, 5, 5, 0.85)');
    tctx.fillStyle = floorGrad;
    tctx.fillRect(0, horizonY, tw, th - horizonY);

    tctx.strokeStyle = rgba(cAccent, isLight ? 0.22 : 0.20);
    tctx.lineWidth = Math.max(0.75, scale * 0.9);
    tctx.beginPath();
    for (let i = -4; i <= 4; i++) {
      const bx = orbX + i * (tw * 0.16);
      tctx.moveTo(orbX, horizonY);
      tctx.lineTo(bx, th);
    }
    tctx.moveTo(0, Math.round(horizonY) + 0.5);
    tctx.lineTo(tw, Math.round(horizonY) + 0.5);
    tctx.stroke();

    // Volumetric spotlight cone
    const coneG = tctx.createLinearGradient(apexX, apexY, orbX, horizonY + th * 0.14);
    coneG.addColorStop(0, rgba(cHi, isLight ? 0.30 : 0.38));
    coneG.addColorStop(0.55, rgba(cAccent, isLight ? 0.14 : 0.18));
    coneG.addColorStop(1, 'rgba(0,0,0,0)');
    tctx.fillStyle = coneG;
    tctx.beginPath();
    tctx.moveTo(apexX - tw * 0.035, apexY);
    tctx.lineTo(apexX + tw * 0.035, apexY);
    tctx.lineTo(orbX + beamHalfBase, th);
    tctx.lineTo(orbX - beamHalfBase, th);
    tctx.closePath();
    tctx.fill();

    // Crisp light-shaft edges
    tctx.strokeStyle = rgba(cHi, isLight ? 0.20 : 0.24);
    tctx.lineWidth = Math.max(0.75, scale * 0.85);
    tctx.beginPath();
    tctx.moveTo(apexX - tw * 0.035, apexY);
    tctx.lineTo(orbX - beamHalfBase * 0.86, horizonY + th * 0.22);
    tctx.moveTo(apexX + tw * 0.035, apexY);
    tctx.lineTo(orbX + beamHalfBase * 0.86, horizonY + th * 0.22);
    tctx.stroke();

    // Architectural aperture frame
    const fx = tw * 0.16;
    const fy = th * 0.13;
    const fw = tw * 0.68;
    const fh = th * 0.64;
    tctx.strokeStyle = isLight ? 'rgba(28,24,20,0.22)' : 'rgba(255,246,232,0.20)';
    tctx.lineWidth = Math.max(0.9, scale);
    tctx.strokeRect(Math.round(fx) + 0.5, Math.round(fy) + 0.5, Math.round(fw), Math.round(fh));

    // Inner corner brackets
    const bk = 11 * scale;
    tctx.strokeStyle = rgba(cAccent, isLight ? 0.68 : 0.78);
    tctx.lineWidth = Math.max(1.2, 1.5 * scale);
    tctx.beginPath();
    tctx.moveTo(fx, fy + bk); tctx.lineTo(fx, fy); tctx.lineTo(fx + bk, fy);
    tctx.moveTo(fx + fw - bk, fy); tctx.lineTo(fx + fw, fy); tctx.lineTo(fx + fw, fy + bk);
    tctx.moveTo(fx, fy + fh - bk); tctx.lineTo(fx, fy + fh); tctx.lineTo(fx + bk, fy + fh);
    tctx.moveTo(fx + fw - bk, fy + fh); tctx.lineTo(fx + fw, fy + fh); tctx.lineTo(fx + fw, fy + fh - bk);
    tctx.stroke();

    // Grounded reflection pool under orb
    const reflG = tctx.createRadialGradient(orbX, horizonY + th * 0.05, 2, orbX, horizonY + th * 0.08, beamHalfBase * 0.75);
    reflG.addColorStop(0, rgba(cAccent, isLight ? 0.24 : 0.34));
    reflG.addColorStop(1, 'rgba(0,0,0,0)');
    tctx.fillStyle = reflG;
    tctx.beginPath();
    tctx.ellipse(orbX, horizonY + th * 0.06, beamHalfBase * 0.72, th * 0.09, 0, 0, Math.PI * 2);
    tctx.fill();

    // Glowing focal orb + tilted orbital ring
    const orbHalo = tctx.createRadialGradient(orbX, orbY, orbR * 0.2, orbX, orbY, orbR * 2.8);
    orbHalo.addColorStop(0, rgba(cHi, isLight ? 0.45 : 0.56));
    orbHalo.addColorStop(0.35, rgba(cAccent, isLight ? 0.24 : 0.30));
    orbHalo.addColorStop(1, 'rgba(0,0,0,0)');
    tctx.fillStyle = orbHalo;
    tctx.fillRect(0, 0, tw, th);

    const orbTilt = (rand() - 0.5) * 0.42;
    tctx.save();
    tctx.translate(orbX, orbY);
    tctx.rotate(orbTilt);
    tctx.strokeStyle = rgba(cHi, isLight ? 0.48 : 0.58);
    tctx.lineWidth = Math.max(0.9, 1.2 * scale);
    tctx.beginPath();
    tctx.ellipse(0, 0, orbR * 1.95, orbR * 0.48, 0, 0, Math.PI * 2);
    tctx.stroke();
    tctx.restore();

    const sphereG = tctx.createRadialGradient(
      orbX - orbR * 0.32,
      orbY - orbR * 0.32,
      orbR * 0.08,
      orbX,
      orbY,
      orbR
    );
    sphereG.addColorStop(0, '#fffdf9');
    sphereG.addColorStop(0.32, rgba(cHi, 0.96));
    sphereG.addColorStop(0.76, rgba(cAccent, 0.95));
    sphereG.addColorStop(1, rgba(cLow, 0.92));
    tctx.fillStyle = sphereG;
    tctx.beginPath();
    tctx.arc(orbX, orbY, orbR, 0, Math.PI * 2);
    tctx.fill();
  } else {
    // Canvas / AM / Hardware silhouette: precision spectrum bars + VFD peak ticks + horizontal dB scale line
    const padX = Math.round(tw * 0.08);
    const topY = Math.round(th * 0.16);
    const baseY = Math.round(th * 0.74);
    const spanW = tw - padX * 2;
    const maxH = baseY - topY;

    // Subtle recessed analyzer reticle frame
    tctx.fillStyle = isLight ? 'rgba(20,18,16,0.03)' : 'rgba(255,248,235,0.025)';
    tctx.fillRect(padX, topY - 4 * scale, spanW, maxH + 4 * scale);

    // Horizontal dB scale guide ticks
    const dbLevels = [0, 0.25, 0.5, 0.75];
    tctx.strokeStyle = isLight ? 'rgba(20,18,16,0.10)' : 'rgba(255,248,235,0.09)';
    tctx.lineWidth = Math.max(0.75, scale * 0.85);
    tctx.beginPath();
    for (let i = 0; i < dbLevels.length; i++) {
      const y = Math.round(topY + dbLevels[i] * maxH) + 0.5;
      tctx.moveTo(padX, y);
      tctx.lineTo(padX + spanW, y);
    }
    tctx.stroke();

    // Precision spectrum bars with seeded harmonic envelope
    const barCount = 28 + Math.floor(rand() * 9);
    const step = spanW / barCount;
    const bw = Math.max(2 * scale, step * 0.64);
    const peakCenterA = 0.18 + rand() * 0.28;
    const peakCenterB = 0.56 + rand() * 0.28;
    const phase = rand() * Math.PI * 2;
    const segmented = rand() > 0.42;

    const barGrad = tctx.createLinearGradient(0, topY, 0, baseY);
    barGrad.addColorStop(0, rgba(cHi, isLight ? 0.92 : 0.95));
    barGrad.addColorStop(0.52, rgba(cAccent, isLight ? 0.84 : 0.90));
    barGrad.addColorStop(1, rgba(cLow, isLight ? 0.62 : 0.68));

    const segH = Math.max(2.5, 4.2 * scale);
    const segGap = Math.max(1.2, 2.0 * scale);

    for (let i = 0; i < barCount; i++) {
      const u = i / Math.max(1, barCount - 1);
      const lobeA = Math.exp(-Math.pow((u - peakCenterA) / 0.22, 2));
      const lobeB = Math.exp(-Math.pow((u - peakCenterB) / 0.20, 2)) * (0.62 + rand() * 0.25);
      const jitter = 0.14 + 0.18 * (0.5 + 0.5 * Math.sin(u * 19 + phase)) + rand() * 0.12;
      const val = Math.max(0.10, Math.min(0.95, 0.22 * (1 - u * 0.35) + lobeA * 0.56 + lobeB * 0.44 + jitter * 0.42));
      const bh = Math.max(4 * scale, val * maxH);
      const x = padX + i * step + (step - bw) * 0.5;
      const y = baseY - bh;

      tctx.fillStyle = barGrad;
      tctx.globalAlpha = 0.88;
      if (segmented) {
        for (let sy = baseY - segH; sy >= y; sy -= segH + segGap) {
          tctx.fillRect(x, sy, bw, segH);
        }
      } else {
        tctx.fillRect(x, y, bw, bh);
      }

      // Subtle VFD peak-hold tick
      const peakLift = (5 + Math.round(rand() * 8)) * scale;
      const py = Math.max(topY - 2 * scale, y - peakLift);
      tctx.globalAlpha = 0.94;
      tctx.fillStyle = rgba(cHi, isLight ? 0.85 : 0.95);
      tctx.fillRect(x, py, bw, Math.max(1.5, 2.1 * scale));

      // Subtle lower mirror echo
      tctx.globalAlpha = isLight ? 0.16 : 0.22;
      tctx.fillStyle = rgba(cAccent, 0.9);
      tctx.fillRect(x, baseY + 2 * scale, bw, bh * 0.18);
    }
    tctx.globalAlpha = 1;

    // Horizontal dB baseline + frequency scale ticks
    tctx.strokeStyle = isLight ? 'rgba(20,18,16,0.34)' : 'rgba(255,248,235,0.28)';
    tctx.lineWidth = Math.max(1, scale);
    tctx.beginPath();
    tctx.moveTo(padX, baseY + 0.5);
    tctx.lineTo(padX + spanW, baseY + 0.5);
    const marks = ['60', '250', '1k', '4k', '16k'];
    for (let m = 0; m < marks.length; m++) {
      const mx = Math.round(padX + (m / (marks.length - 1)) * spanW) + 0.5;
      tctx.moveTo(mx, baseY);
      tctx.lineTo(mx, baseY + 4 * scale);
    }
    tctx.stroke();

    tctx.font = `500 ${Math.max(7, Math.round(8.5 * scale))}px "JetBrains Mono", ui-monospace, monospace`;
    tctx.fillStyle = isLight ? 'rgba(20,18,16,0.46)' : 'rgba(235,228,215,0.44)';
    tctx.textAlign = 'center';
    for (let m = 0; m < marks.length; m++) {
      const mx = padX + (m / (marks.length - 1)) * spanW;
      tctx.fillText(marks[m], mx, baseY + 14 * scale);
    }
  }

  // Quiet studio vignette + hairline frame
  const vig = tctx.createRadialGradient(tw * 0.5, th * 0.48, tw * 0.24, tw * 0.5, th * 0.5, tw * 0.72);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, isLight ? 'rgba(46, 38, 28, 0.12)' : 'rgba(0, 0, 0, 0.46)');
  tctx.fillStyle = vig;
  tctx.fillRect(0, 0, tw, th);

  tctx.strokeStyle = isLight ? 'rgba(28, 24, 20, 0.10)' : 'rgba(255, 246, 232, 0.08)';
  tctx.lineWidth = 1;
  tctx.strokeRect(0.5, 0.5, tw - 1, th - 1);

  tctx.restore();
}

function renderPresetToTargetCanvas(targetCanvas, preset, isLight) {
  const tw = targetCanvas.width || THUMB_DISPLAY_W;
  const th = targetCanvas.height || THUMB_DISPLAY_H;
  const tctx = targetCanvas.getContext('2d');
  if (!tctx) return null;

  if (preset.tier === 'archive' && !isArchiveLoadedForPreset(preset)) {
    drawProceduralArchivePreview(tctx, tw, th, preset, Boolean(isLight));
    let dataUrl = targetCanvas.toDataURL('image/webp', 0.90);
    if (!dataUrl || dataUrl.length < 40) {
      dataUrl = targetCanvas.toDataURL('image/png');
    }
    return dataUrl;
  }

  if (preset.engine === 'canvas') {
    const eng = getCanvasThumbEngine();
    const canSaveBd = typeof ambientBackdrop.saveState === 'function';
    const canSnapBd = typeof ambientBackdrop.snapPalette === 'function';
    const canRestoreBd = typeof ambientBackdrop.restoreState === 'function';
    const snap = canSaveBd ? ambientBackdrop.saveState() : null;

    if (eng.canvas.width !== THUMB_CANVAS_W || eng.canvas.height !== THUMB_CANVAS_H) {
      eng.canvas.width = THUMB_CANVAS_W;
      eng.canvas.height = THUMB_CANVAS_H;
      eng._staticKey = '';
    }
    eng.ctx.setTransform(1, 0, 0, 1, 0, 0);
    eng.ctx.clearRect(0, 0, THUMB_CANVAS_W, THUMB_CANVAS_H);
    eng.ctx.save();
    try {
      if (canSnapBd) {
        ambientBackdrop.snapPalette({
          palette: preset.palette || GRADIENTS[preset.options?.gradient]?.stops,
          accent: preset.accent || preset.color,
        }, 0.42, 4.2);
      }
      eng.setTheme(Boolean(isLight));
      eng.setAccentColor(preset.accent || preset.color || null);
      const mode = preset.canvasMode || 'silk';
      eng.resume(mode);
      eng.clear();

      const policy = getThumbnailWarmupPolicy(mode);
      if (policy.seedScrollBuffer && typeof eng.seedHistoryForThumbnail === 'function') {
        eng.seedHistoryForThumbnail((s, total) => getShowcaseAudioData(s, total));
      }

      for (let f = 0; f < policy.warmFrames; f++) {
        const frame = getShowcaseAudioData(f, policy.warmFrames);
        eng.render(frame, 1800 + f * Math.round(policy.dt * 1000), policy.dt);
      }

      tctx.fillStyle = isLight ? '#ece7de' : '#0c0b0a';
      tctx.fillRect(0, 0, tw, th);
      tctx.drawImage(eng.canvas, 0, 0, THUMB_CANVAS_W, THUMB_CANVAS_H, 0, 0, tw, th);
    } catch (err) {
      eng.canvas.width = THUMB_CANVAS_W;
      eng.canvas.height = THUMB_CANVAS_H;
      eng._staticKey = '';
      eng.ctx.setTransform(1, 0, 0, 1, 0, 0);
      throw err;
    } finally {
      eng.ctx.restore();
      if (canRestoreBd && snap) ambientBackdrop.restoreState(snap);
    }
  } else if (preset.engine === 'webgl') {
    const glEng = getWebGLThumbEngine();
    glEng.setTheme(Boolean(isLight));
    glEng.setStageLighting?.(1.04, 1.0, 0);
    const audio = getShowcaseAudioData(18, 24);
    const captured = glEng.renderThumbnail(preset.shaderMode || 'gaia', audio, 4.2);
    tctx.fillStyle = '#0c0b0a';
    tctx.fillRect(0, 0, tw, th);
    if (captured) {
      tctx.drawImage(captured, 0, 0, captured.width, captured.height, 0, 0, tw, th);
    } else {
      const fb = tctx.createLinearGradient(0, 0, tw, th);
      fb.addColorStop(0, preset.palette?.[0] || '#171411');
      fb.addColorStop(1, preset.accent || '#dda050');
      tctx.fillStyle = fb;
      tctx.fillRect(0, 0, tw, th);
    }
  } else if (preset.engine === 'cinema3d') {
    const cEng = getCinemaThumbEngine();
    cEng.setTheme(Boolean(isLight));
    cEng.setStageLighting?.(1.04, 1.0, 0);
    const audio = getShowcaseAudioData(18, 24);
    const thumbTime = preset.id === 'cin3d-metro-monorail'
      ? 0.25
      : preset.id === 'cin3d-kinetic-curl-accelerator'
        ? 2.4
        : preset.id === 'cin3d-cymatic-ferrofluid-plate'
          ? 2.6
          : preset.id === 'cin3d-deepweb-laser-matrix'
            ? 2.2
            : preset.id === 'cin3d-ikeda-acoustic-pyro'
              ? 2.8
              : preset.id === 'cin3d-vector-highway'
                ? 2.4
                : preset.id === 'cin3d-wellenwanne-caustics'
                  ? 2.4
                  : preset.id === 'cin3d-xy-vector-oscilloscope'
                    ? 2.6
                    : preset.id === 'cin3d-protrude-flow-ferro'
                      ? 2.5
                      : preset.id === 'cin3d-synchromy-light-organ'
                        ? 2.2
                        : 3.6;
    const captured = cEng.renderThumbnail(preset.cinemaMode || 'caldera-infrasound', audio, thumbTime);
    tctx.fillStyle = '#070606';
    tctx.fillRect(0, 0, tw, th);
    if (captured) {
      tctx.drawImage(captured, 0, 0, captured.width, captured.height, 0, 0, tw, th);
    } else {
      const fb = tctx.createLinearGradient(0, 0, tw, th);
      fb.addColorStop(0, preset.palette?.[0] || '#171411');
      fb.addColorStop(1, preset.accent || '#ff6a2b');
      tctx.fillStyle = fb;
      tctx.fillRect(0, 0, tw, th);
    }
  } else {
    drawAmSpectrumPreview(tctx, tw, th, preset, Boolean(isLight));
  }

  let dataUrl = targetCanvas.toDataURL('image/webp', 0.90);
  if (!dataUrl || dataUrl.length < 40) {
    dataUrl = targetCanvas.toDataURL('image/png');
  }
  return dataUrl;
}

function drawCachedUrl(targetCanvas, url) {
  const ctx = targetCanvas.getContext('2d');
  if (!ctx || !url) return;
  const img = new Image();
  img.onload = () => {
    if (!targetCanvas.isConnected) return;
    ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);
    ctx.drawImage(img, 0, 0, targetCanvas.width, targetCanvas.height);
  };
  img.src = url;
}

function cacheKeyFor(preset, isLight) {
  const ver = preset.id === 'cin3d-metro-monorail'
    ? 'v26'
    : 'v24';
  return `${ver}:${isLight ? 'L' : 'D'}:${preset.id}:${preset.engine}:${preset.canvasMode || preset.shaderMode || preset.cinemaMode || ''}:${preset.accent || preset.color || ''}:${preset.options?.gradient || ''}`;
}

function bindScrollListener(rootEl) {
  if (!rootEl || scrollBoundRoot === rootEl) return;
  scrollBoundRoot = rootEl;
  rootEl.addEventListener('scroll', () => {
    if (scrollTimer) return;
    scrollTimer = window.setTimeout(() => {
      scrollTimer = 0;
      prioritizeVisibleThumbnails(rootEl);
    }, 60);
  }, { passive: true });
}

function ensureObserver() {
  let rootEl = null;
  if (typeof document !== 'undefined') {
    const grid = document.getElementById('galleryGrid');
    const modesStage = document.getElementById('atlasModesStage');
    const modesVisible = modesStage && !modesStage.classList.contains('hidden');
    if (grid && !modesVisible && grid.offsetParent !== null) {
      rootEl = grid;
    }
  }
  if (rootEl) bindScrollListener(rootEl);
  if (observer && observerRoot !== rootEl) {
    observer.disconnect();
    observer = null;
  }
  if (observer || typeof IntersectionObserver === 'undefined') return;
  observerRoot = rootEl;
  observer = new IntersectionObserver((entries) => {
    const batch = [];
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const el = entry.target;
      observer?.unobserve(el);
      const meta = PENDING_EL_META.get(el);
      if (!meta || meta.gen !== activeGeneration) continue;
      if (!queuedEls.has(el)) {
        queuedEls.add(el);
        batch.push(el);
      }
    }
    if (batch.length) {
      queue.unshift(...batch);
      if (!rafHandle) schedulePump();
    }
  }, { root: rootEl, rootMargin: '260px 260px', threshold: 0.01 });
}

/**
 * Immediately moves all pending thumbnail canvases currently visible inside `gridEl`
 * (plus a 1-viewport buffer) to the front of the render queue so zero blank cards appear.
 */
export function prioritizeVisibleThumbnails(gridEl) {
  const rootEl = gridEl || (typeof document !== 'undefined' ? document.getElementById('galleryGrid') : null);
  if (!rootEl) return;
  const r = rootEl.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return;

  const topCut = r.top - 240;
  const botCut = r.bottom + 280;
  const leftCut = r.left - 320;
  const rightCut = r.right + 320;
  const canvases = rootEl.querySelectorAll('canvas');
  const urgentHigh = [];
  const urgentNormal = [];
  for (let i = 0; i < canvases.length; i++) {
    const cvs = canvases[i];
    const meta = PENDING_EL_META.get(cvs);
    if (!meta || meta.gen !== activeGeneration || meta.done) continue;
    const cr = cvs.getBoundingClientRect();
    if (cr.width > 0 && cr.height > 0 && cr.bottom >= topCut && cr.top <= botCut && cr.right >= leftCut && cr.left <= rightCut) {
      observer?.unobserve(cvs);
      if (queuedEls.has(cvs)) {
        const idx = queue.indexOf(cvs);
        if (idx >= 0) queue.splice(idx, 1);
      } else {
        queuedEls.add(cvs);
      }
      if (cvs.dataset.thumbPriority === 'high') {
        urgentHigh.push(cvs);
      } else {
        urgentNormal.push(cvs);
      }
    }
  }
  const urgent = urgentHigh.length ? urgentHigh.concat(urgentNormal) : urgentNormal;
  if (urgent.length) {
    queue.unshift(...urgent);
    schedulePump();
  }
}

function schedulePump() {
  if (rafHandle) return;
  rafHandle = requestAnimationFrame(pumpQueue);
}

function pumpQueue() {
  rafHandle = 0;
  const startMs = performance.now();
  let glCount = 0;

  while (queue.length > 0) {
    const el = queue.shift();
    queuedEls.delete(el);
    if (!el.isConnected) continue;
    const meta = PENDING_EL_META.get(el);
    if (!meta || meta.gen !== activeGeneration || meta.done) continue;

    const { preset, isLight, key } = meta;
    const isUnloadedArchive = preset.tier === 'archive' && !isArchiveLoadedForPreset(preset);
    const effectiveKey = isUnloadedArchive ? `proc:${key}` : key;
    const isGpu = !isUnloadedArchive && (preset.engine === 'webgl' || preset.engine === 'cinema3d');
    if (isGpu && glCount >= 1) {
      queue.unshift(el);
      queuedEls.add(el);
      break;
    }

    if (THUMB_CACHE.has(effectiveKey)) {
      drawCachedUrl(el, THUMB_CACHE.get(effectiveKey));
      meta.done = true;
    } else {
      try {
        const url = renderPresetToTargetCanvas(el, preset, isLight);
        if (url) {
          if (THUMB_CACHE.size >= MAX_CACHE_ENTRIES) {
            const firstKey = THUMB_CACHE.keys().next().value;
            if (firstKey !== undefined) THUMB_CACHE.delete(firstKey);
          }
          THUMB_CACHE.set(effectiveKey, url);
        }
        meta.done = true;
        if (isGpu) glCount++;
      } catch (err) {
        console.warn('[SonoraThumb]', preset.id, err?.message || err);
      }
    }

    if ((performance.now() - startMs) >= 24) break;
  }

  if (queue.length > 0) schedulePump();
}

export function enqueuePresetThumbnail(canvas, preset, isLight = false) {
  if (!canvas || !preset) return;
  const key = cacheKeyFor(preset, Boolean(isLight));
  const isUnloadedArchive = preset.tier === 'archive' && !isArchiveLoadedForPreset(preset);
  const effectiveKey = isUnloadedArchive ? `proc:${key}` : key;

  if (THUMB_CACHE.has(effectiveKey)) {
    drawCachedUrl(canvas, THUMB_CACHE.get(effectiveKey));
    return;
  }

  // Paint quiet warm darkroom placeholder before live capture settles
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = isLight ? '#e8e2d8' : '#12100e';
    ctx.fillRect(0, 0, canvas.width || THUMB_DISPLAY_W, canvas.height || THUMB_DISPLAY_H);
  }

  PENDING_EL_META.set(canvas, { preset, isLight: Boolean(isLight), key, gen: activeGeneration, done: false });

  if (typeof IntersectionObserver !== 'undefined') {
    ensureObserver();
    observer.observe(canvas);
  } else if (!queuedEls.has(canvas)) {
    queuedEls.add(canvas);
    queue.push(canvas);
    schedulePump();
  }
}

export function clearThumbnailCache() {
  THUMB_CACHE.clear();
}

export function resetGalleryThumbnails() {
  activeGeneration++;
  queue.length = 0;
  queuedEls.clear();
  if (observer) observer.disconnect();
  if (rafHandle) {
    cancelAnimationFrame(rafHandle);
    rafHandle = 0;
  }
}

export function pauseGalleryThumbnails() {
  resetGalleryThumbnails();
  if (offscreenCanvasEng && !offscreenCanvasEng.suspended) {
    offscreenCanvasEng.suspend();
  }
}
