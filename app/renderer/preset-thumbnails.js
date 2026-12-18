// Sonora v8.2.0 — Live-Engine Offscreen Preset Thumbnail Capture Queue
// Replaces schematic placeholder icons in the preset gallery with true 1:1 miniature
// captures from SonoraCanvasEngine (2D Canvas suites), SonoraWebGLEngine (3D GLSL Worlds),
// and option-faithful AudioMotion spectrum previews, queued via IntersectionObserver.

import { GRADIENTS, BASE } from './presets.js';
import { SonoraCanvasEngine } from './canvas-engine.js';
import { SonoraWebGLEngine } from './webgl-engine.js';
import { ambientBackdrop } from './ambient-backdrop.js';

const CANVAS_STAGE_W = 880;
const CANVAS_STAGE_H = 384;
const GL_STAGE_W = 260;
const GL_STAGE_H = 114;

const THUMB_CACHE = new Map();
const MAX_CACHE_ENTRIES = 420;
const PENDING_EL_META = new WeakMap();

let offscreenCanvasEng = null;
let offscreenGlEng = null;
let synthAudioData = null;

const queue = [];
const queuedEls = new Set();
let observer = null;
let observerRoot = null;
let rafHandle = 0;
let activeGeneration = 1;
let enqueuedCountInGen = 0;

export function getShowcaseAudioData() {
  if (synthAudioData) return synthAudioData;
  const nSpec = 1024;
  const specSmooth = new Float32Array(nSpec);
  const specFloat = new Float32Array(nSpec);
  const specPeaks = new Float32Array(nSpec);
  const specPreSmooth = new Float32Array(nSpec);
  const specMid = new Float32Array(nSpec);
  const specSide = new Float32Array(nSpec);
  const freqMain = new Uint8Array(nSpec);
  const freqL = new Uint8Array(nSpec);
  const freqR = new Uint8Array(nSpec);
  const freqPre = new Uint8Array(nSpec);
  const freqMid = new Uint8Array(nSpec);
  const freqSide = new Uint8Array(nSpec);
  const dbRaw = new Float32Array(nSpec);
  const floatDbMid = new Float32Array(nSpec);
  const floatDbSide = new Float32Array(nSpec);
  const frozenFreq = new Uint8Array(nSpec);
  const frozenFloat = new Float32Array(nSpec);
  const lufsHistory = new Float32Array(240);

  for (let i = 0; i < 240; i++) {
    lufsHistory[i] = -14 + 3.5 * Math.sin(i * 0.08);
  }

  for (let i = 0; i < nSpec; i++) {
    const u = i / (nSpec - 1);
    const kick = Math.exp(-Math.pow((u - 0.035) / 0.032, 2)) * 0.88;
    const warm = Math.exp(-Math.pow((u - 0.14) / 0.09, 2)) * 0.68;
    const presence = Math.exp(-Math.pow((u - 0.36) / 0.14, 2)) * 0.58;
    const sparkle = Math.exp(-Math.pow((u - 0.68) / 0.16, 2)) * 0.44;
    const ripple = 0.06 * Math.sin(i * 0.37) + 0.04 * Math.cos(i * 0.91);
    const v = Math.max(0.02, Math.min(0.96, 0.12 * (1 - u * 0.7) + kick + warm + presence + sparkle + ripple));
    const pk = Math.min(1.0, v + 0.08 + 0.04 * Math.sin(i * 0.5));
    const midV = v * 0.92;
    const side = v * (0.28 + 0.34 * Math.sin(u * Math.PI * 1.4));
    specSmooth[i] = v;
    specFloat[i] = Math.min(1, v * 1.04);
    specPeaks[i] = pk;
    specPreSmooth[i] = v * 0.86;
    specMid[i] = midV;
    specSide[i] = side;
    freqMain[i] = Math.min(255, (v * 255) | 0);
    freqL[i] = Math.min(255, (v * (0.94 + 0.06 * Math.sin(i * 0.2)) * 255) | 0);
    freqR[i] = Math.min(255, (v * (0.90 + 0.08 * Math.cos(i * 0.25)) * 255) | 0);
    freqPre[i] = Math.min(255, (v * 0.86 * 255) | 0);
    freqMid[i] = Math.min(255, (midV * 255) | 0);
    freqSide[i] = Math.min(255, (side * 255) | 0);
    dbRaw[i] = -78 + v * 72;
    floatDbMid[i] = -74 + midV * 62;
    floatDbSide[i] = -78 + side * 58;
    frozenFreq[i] = freqMain[i];
    frozenFloat[i] = v;
  }

  const timeL = new Float32Array(2048);
  const timeR = new Float32Array(2048);
  for (let i = 0; i < 2048; i++) {
    const a = (i / 2048) * Math.PI * 2 * 5;
    timeL[i] = Math.max(-1, Math.min(1, 0.56 * Math.sin(a) + 0.28 * Math.sin(a * 2.5 + 0.4) + 0.12 * Math.cos(a * 6.0)));
    timeR[i] = Math.max(-1, Math.min(1, 0.52 * Math.sin(a + 0.78) + 0.26 * Math.cos(a * 2.5 - 0.3) + 0.14 * Math.sin(a * 5.0)));
  }

  const sootheFreqs = new Float32Array([320, 2400, 6800]);
  const sootheReduction = new Float32Array([-1.2, -2.4, -1.6]);

  synthAudioData = {
    _isTuned: true,
    specSmooth,
    specFloat,
    specPeaks,
    specPre: specPreSmooth,
    specPreSmooth,
    specMid,
    specSide,
    freqMain,
    freqL,
    freqR,
    freqPre,
    freqMid,
    freqSide,
    dbRaw,
    floatDbMid,
    floatDbSide,
    frozenFreq,
    frozenFloat,
    timeL,
    timeR,
    rmsL: 0.36,
    rmsR: 0.32,
    rmsLin: 0.34,
    dbL: -5.8,
    dbR: -6.4,
    dbPeakL: -1.4,
    dbPeakR: -1.9,
    peakHoldL: -1.1,
    peakHoldR: -1.5,
    truePeak: -0.8,
    lufs: -11.4,
    lufsM: -10.8,
    lufsS: -12.1,
    lufsI: -12.6,
    lra: 6.4,
    plr: 9.8,
    psr: 8.2,
    crest: 10.6,
    corr: 0.74,
    lrBalance: 0.03,
    bass: 0.72,
    mid: 0.58,
    high: 0.46,
    bpm: 124,
    pitch: { freq: 440, name: 'A', octave: '4', cents: -4, midi: 69, label: 'A4' },
    peakBin: { freq: 440, name: 'A', octave: '4', cents: -4, midi: 69, label: 'A4', bin: 19, val: 0.88 },
    msActive: true,
    preActive: true,
    frozenActive: false,
    lufsHistory,
    lufsHistHead: 180,
    lufsHistLen: 180,
    dbfb: true,
    dsee: true,
    soundfield: 'concert-hall',
    sfMix: 0.38,
    roomSize: 0.62,
    tapeDrive: 0.24,
    delayMix: 0.16,
    limiterCeiling: -1.0,
    gainReduction: -1.8,
    sootheDepth: 0.32,
    sootheFreqs,
    sootheReduction,
    eqSoloBand: -1,
    eqAutoGain: true,
    eqAdaptiveQ: false,
    surfPitch: false,
    workletActive: false,
    sampleRate: 48000,
    pitchHz: 440,
    pitchCents: -4,
    pitchMidi: 69,
    pitchNote: 'A4',
    pitchActive: true,
  };
  return synthAudioData;
}

function getCanvasThumbEngine() {
  if (offscreenCanvasEng) return offscreenCanvasEng;
  const cvs = document.createElement('canvas');
  cvs.width = CANVAS_STAGE_W;
  cvs.height = CANVAS_STAGE_H;
  const eng = new SonoraCanvasEngine(cvs);
  eng.getTrackTitle = () => 'SONORA STUDIO MASTERING';
  eng.getVolume = () => 0.85;
  eng.getLimiterCeiling = () => -1.0;
  eng.getIsPlaying = () => true;
  eng.showPeakCallouts = true;
  eng.showFreqZones = true;
  eng.refTargetMode = 'balanced';
  eng.resize = () => {
    eng.dpr = 1;
    eng.w = CANVAS_STAGE_W;
    eng.h = CANVAS_STAGE_H;
    if (eng.canvas.width !== CANVAS_STAGE_W || eng.canvas.height !== CANVAS_STAGE_H) {
      eng.canvas.width = CANVAS_STAGE_W;
      eng.canvas.height = CANVAS_STAGE_H;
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
    width: GL_STAGE_W,
    height: GL_STAGE_H,
  });
  return offscreenGlEng;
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

  ctx.fillStyle = isLight && gradName === 'obsidianLight' ? '#eef2f7' : (gradDef.bgColor || '#07090d');
  ctx.fillRect(0, 0, w, h);

  const bgGlow = ctx.createRadialGradient(w * 0.5, h * 0.55, 6, w * 0.5, h * 0.55, w * 0.62);
  bgGlow.addColorStop(0, `${cMid}28`);
  bgGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = bgGlow;
  ctx.fillRect(0, 0, w, h);

  const audio = getShowcaseAudioData();

  if (opt.radial) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const minDim = Math.min(w, h);
    const baseR = minDim * Math.max(0.16, Math.min(0.42, (opt.radius || 0.28) * 1.15));
    const maxSpike = minDim * 0.34;
    const spokes = opt.mode >= 6 ? 64 : 48;
    const spin = (opt.spinSpeed || 0) * 0.14;

    ctx.save();
    ctx.strokeStyle = `${cMid}55`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
    ctx.stroke();

    const rGrad = ctx.createRadialGradient(cx, cy, baseR * 0.4, cx, cy, baseR + maxSpike);
    rGrad.addColorStop(0, cLow);
    rGrad.addColorStop(0.55, cMid);
    rGrad.addColorStop(1, cTop);

    ctx.fillStyle = rGrad;
    ctx.strokeStyle = cTop;
    for (let i = 0; i < spokes; i++) {
      const ang = (i / spokes) * Math.PI * 2 - Math.PI * 0.5 + spin;
      const specIdx = Math.min(1023, Math.floor(Math.pow(i / spokes, 1.45) * 680) + 4);
      const val = audio.specSmooth[specIdx] || 0.2;
      const len = val * maxSpike;
      const rIn = opt.radialInvert ? Math.max(8, baseR - len * 0.72) : baseR;
      const rOut = opt.radialInvert ? baseR : baseR + len;
      ctx.lineWidth = opt.ledBars ? 3.2 : 2.6;
      ctx.globalAlpha = 0.88;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
      ctx.lineTo(cx + Math.cos(ang) * rOut, cy + Math.sin(ang) * rOut);
      ctx.stroke();
      if (opt.showPeaks) {
        ctx.globalAlpha = 0.95;
        const rp = rOut + (opt.radialInvert ? -4 : 4);
        ctx.fillRect(cx + Math.cos(ang) * rp - 1.2, cy + Math.sin(ang) * rp - 1.2, 2.4, 2.4);
      }
    }
    ctx.restore();
    return;
  }

  const reflexRatio = Math.max(0, Math.min(0.45, opt.reflexRatio || 0));
  const floorY = Math.round(h * (1 - 0.10 - reflexRatio * 0.46));
  const maxBarH = floorY - 16;
  const padX = 18;
  const spanW = w - padX * 2;

  const isAreaLine = (opt.mode === 10 || (opt.lineWidth > 0 && opt.fillAlpha < 0.82));
  if (isAreaLine) {
    const pts = 56;
    const areaG = ctx.createLinearGradient(0, 16, 0, floorY);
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
    ctx.globalAlpha = Math.max(0.24, Math.min(0.85, opt.fillAlpha || 0.45));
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
    ctx.lineWidth = Math.max(1.8, opt.lineWidth || 2.2);
    ctx.stroke();

    if (reflexRatio > 0.02) {
      ctx.globalAlpha = Math.min(0.32, (opt.reflexAlpha || 0.24) * 1.1);
      ctx.beginPath();
      for (let i = 0; i < pts; i++) {
        const u = i / (pts - 1);
        const val = audio.specSmooth[Math.floor(Math.pow(u, 1.55) * 720) + 4] || 0.2;
        const x = padX + u * spanW;
        const y = floorY + val * maxBarH * reflexRatio * 0.85;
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
  const bw = Math.max(2, stepW * (1 - barSpace));

  const vGrad = ctx.createLinearGradient(0, 16, 0, floorY);
  vGrad.addColorStop(0, cTop);
  vGrad.addColorStop(0.5, cMid);
  vGrad.addColorStop(1, cLow);

  const isLed = Boolean(opt.ledBars || opt.trueLeds);
  const segH = 4;
  const segGap = 1.6;

  for (let i = 0; i < nBars; i++) {
    const u = i / Math.max(1, nBars - 1);
    const idx = Math.floor(Math.pow(u, 1.6) * 740) + 4;
    const val = audio.specSmooth[idx] || 0.25;
    const bh = Math.max(4, val * maxBarH);
    const x = padX + i * stepW + (stepW - bw) * 0.5;
    const y = floorY - bh;

    ctx.fillStyle = vGrad;
    ctx.globalAlpha = opt.alphaBars ? (0.45 + val * 0.55) : (opt.fillAlpha ?? 0.92);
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
      const py = Math.max(12, y - 5);
      ctx.fillStyle = cTop;
      ctx.globalAlpha = 0.92;
      ctx.fillRect(x, py, bw, 2);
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
    ctx.fillStyle = isLight ? 'rgba(15,23,42,0.22)' : 'rgba(255,255,255,0.20)';
    ctx.fillRect(padX, floorY, spanW, 1);
  }
}

function renderPresetToTargetCanvas(targetCanvas, preset, isLight) {
  const tw = targetCanvas.width || 440;
  const th = targetCanvas.height || 192;
  const tctx = targetCanvas.getContext('2d');
  if (!tctx) return null;

  const audio = getShowcaseAudioData();

  if (preset.engine === 'canvas') {
    const eng = getCanvasThumbEngine();
    const canSaveBd = typeof ambientBackdrop.saveState === 'function';
    const canSnapBd = typeof ambientBackdrop.snapPalette === 'function';
    const canRestoreBd = typeof ambientBackdrop.restoreState === 'function';
    const snap = canSaveBd ? ambientBackdrop.saveState() : null;

    if (eng.canvas.width !== CANVAS_STAGE_W || eng.canvas.height !== CANVAS_STAGE_H) {
      eng.canvas.width = CANVAS_STAGE_W;
      eng.canvas.height = CANVAS_STAGE_H;
      eng._staticKey = '';
    }
    eng.ctx.setTransform(1, 0, 0, 1, 0, 0);
    eng.ctx.clearRect(0, 0, CANVAS_STAGE_W, CANVAS_STAGE_H);
    eng.ctx.save();
    try {
      if (canSnapBd) {
        ambientBackdrop.snapPalette({
          palette: preset.palette || GRADIENTS[preset.options?.gradient]?.stops,
          accent: preset.accent || preset.color,
        }, 0.48, 4.2);
      }
      eng.setTheme(Boolean(isLight));
      eng.setAccentColor(preset.accent || preset.color || null);
      const mode = preset.canvasMode || 'silk';
      eng.resume(mode);
      eng.clear();
      const historyModes = mode === 'spectrogram' || mode === 'wave' || mode === 'waveform' || mode === 'ridge' || mode === 'crt' || mode === 'lufs' || mode === 'minimeters';
      const warmFrames = historyModes ? 10 : 3;
      for (let f = 0; f < warmFrames; f++) {
        eng.render(audio, 1200 + f * 33, 0.033);
      }
      tctx.fillStyle = isLight ? '#eef2f7' : '#07090d';
      tctx.fillRect(0, 0, tw, th);
      tctx.drawImage(eng.canvas, 0, 0, CANVAS_STAGE_W, CANVAS_STAGE_H, 0, 0, tw, th);
    } catch (err) {
      eng.canvas.width = CANVAS_STAGE_W;
      eng.canvas.height = CANVAS_STAGE_H;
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
    const captured = glEng.renderThumbnail(preset.shaderMode || 'gaia', audio, 4.2);
    tctx.fillStyle = '#060812';
    tctx.fillRect(0, 0, tw, th);
    if (captured) {
      tctx.drawImage(captured, 0, 0, captured.width, captured.height, 0, 0, tw, th);
    } else {
      const fb = tctx.createLinearGradient(0, 0, tw, th);
      fb.addColorStop(0, preset.palette?.[0] || '#0f172a');
      fb.addColorStop(1, preset.accent || '#38bdf8');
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
  return `${isLight ? 'L' : 'D'}:${preset.id}:${preset.engine}:${preset.canvasMode || preset.shaderMode || ''}:${preset.accent || preset.color || ''}:${preset.options?.gradient || ''}`;
}

function ensureObserver() {
  const rootEl = typeof document !== 'undefined' ? (document.getElementById('galleryGrid') || null) : null;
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
  }, { root: rootEl, rootMargin: '180px 0px', threshold: 0.01 });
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
    if (!meta || meta.gen !== activeGeneration) continue;

    const { preset, isLight, key } = meta;
    if (preset.engine === 'webgl' && glCount >= 1) {
      queue.unshift(el);
      queuedEls.add(el);
      break;
    }

    if (THUMB_CACHE.has(key)) {
      drawCachedUrl(el, THUMB_CACHE.get(key));
    } else {
      try {
        const url = renderPresetToTargetCanvas(el, preset, isLight);
        if (url) {
          if (THUMB_CACHE.size >= MAX_CACHE_ENTRIES) {
            const firstKey = THUMB_CACHE.keys().next().value;
            if (firstKey !== undefined) THUMB_CACHE.delete(firstKey);
          }
          THUMB_CACHE.set(key, url);
        }
        if (preset.engine === 'webgl') glCount++;
      } catch (err) {
        console.warn('[SonoraThumb]', preset.id, err?.message || err);
      }
    }

    if ((performance.now() - startMs) >= 16) break;
  }

  if (queue.length > 0) schedulePump();
}

export function enqueuePresetThumbnail(canvas, preset, isLight = false) {
  if (!canvas || !preset) return;
  const key = cacheKeyFor(preset, Boolean(isLight));

  if (THUMB_CACHE.has(key)) {
    drawCachedUrl(canvas, THUMB_CACHE.get(key));
    return;
  }

  // Paint instant unobtrusive card placeholder tone before live capture settles
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = isLight ? '#e2e8f0' : '#090d16';
    ctx.fillRect(0, 0, canvas.width || 440, canvas.height || 192);
  }

  PENDING_EL_META.set(canvas, { preset, isLight: Boolean(isLight), key, gen: activeGeneration });

  if (enqueuedCountInGen < 12) {
    enqueuedCountInGen++;
    if (!queuedEls.has(canvas)) {
      queuedEls.add(canvas);
      queue.push(canvas);
      schedulePump();
    }
    return;
  }

  if (typeof IntersectionObserver !== 'undefined') {
    ensureObserver();
    observer.observe(canvas);
  } else if (!queuedEls.has(canvas)) {
    queuedEls.add(canvas);
    queue.push(canvas);
    schedulePump();
  }
}

export function resetGalleryThumbnails() {
  activeGeneration++;
  enqueuedCountInGen = 0;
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
