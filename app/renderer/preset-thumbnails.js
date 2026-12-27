// Sonora — Live-Engine Offscreen Preset Thumbnail Capture Queue (16:9 True-to-Life Captures)
// Captures real 16:9 frames directly from SonoraCanvasEngine (2D suites & hardware decks),
// SonoraWebGLEngine (3D GLSL Worlds), and option-faithful AudioMotion spectrum renderers.

import { GRADIENTS, BASE } from './presets.js';
import { SonoraCanvasEngine } from './canvas-engine.js';
import { SonoraWebGLEngine } from './webgl-engine.js';
import { SonoraCinemaEngine } from './cinema-engine.js';
import { ambientBackdrop } from './ambient-backdrop.js';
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

function renderPresetToTargetCanvas(targetCanvas, preset, isLight) {
  const tw = targetCanvas.width || THUMB_DISPLAY_W;
  const th = targetCanvas.height || THUMB_DISPLAY_H;
  const tctx = targetCanvas.getContext('2d');
  if (!tctx) return null;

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
    glEng.setPresetId?.(preset.id);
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
    const thumbTime = preset.id === 'cin3d-kinetic-curl-accelerator'
      ? 2.4
      : preset.id === 'cin3d-cymatic-ferrofluid-plate'
        ? 2.6
        : preset.id === 'cin3d-deepweb-laser-matrix'
          ? 2.2
          : preset.id === 'cin3d-ikeda-acoustic-pyro'
            ? 2.8
            : preset.id === 'cin3d-vector-highway'
              ? 2.8
              : preset.id === 'cin3d-sony-turntable'
                ? 3.0
                : preset.id === 'cin3d-ferrofluid-crown'
                  ? 3.2
                  : preset.id === 'cin3d-wellenwanne-caustics'
                    ? 2.4
                    : preset.id === 'cin3d-xy-vector-oscilloscope'
                      ? 2.6
                      : preset.id === 'cin3d-synchromy-light-organ'
                        ? 2.2
                        : preset.id === 'cin3d-chromesthesia-glass-harp'
                          ? 2.6
                          : preset.id === 'cin3d-hokusai-woodblock-crest'
                            ? 3.2
                            : preset.id === 'cin3d-wyland-abyssal-caustics'
                              ? 3.4
                              : preset.id === 'cin3d-kurokawa-unfold-nebula'
                                ? 3.6
                                : preset.id === 'cin3d-biophony-spectral-tapestry'
                                  ? 3.8
                                  : preset.id === 'cin3d-skunkworks-mach-plume'
                                    ? 2.8
                                    : preset.id === 'cin3d-lozano-voice-array'
                                      ? 2.7
                                      : preset.id === 'cin3d-ikeda-test-pattern'
                                        ? 2.5
                                        : preset.id === 'cin3d-henke-equation-manifold'
                                          ? 3.1
                                          : preset.id === 'cin3d-vogel-sonic-sculpture'
                                            ? 2.9
                                            : preset.id === 'cin3d-cqt-harmonic-orrery'
                                              ? 3.0
                                              : preset.id === 'cin3d-anisotropic-caustic-prism'
                                                ? 2.8
                                                : preset.id === 'hw-sony-str-d1011s' || preset.id === 'hw-sony-mhc-99es'
                                                  ? 2.4
                                                  : 3.6;
    const captured = cEng.renderThumbnail(preset.cinemaMode || 'kinetic-curl-accelerator', audio, thumbTime);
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
  const ver = 'v32';
  return `${ver}:${isLight ? 'L' : 'D'}:${preset.id}:${preset.engine}:${preset.canvasMode || preset.shaderMode || preset.cinemaMode || ''}:${preset.accent || preset.color || ''}:${preset.options?.gradient || ''}:${preset.isUserVariant ? (preset.updatedAt || 'u') : ''}`;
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
    const effectiveKey = key;
    const isGpu = preset.engine === 'webgl' || preset.engine === 'cinema3d';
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
  const effectiveKey = key;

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
