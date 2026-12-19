// Sonora — Classic Detachable Visualizers (IMG_8971 Trio + Expansions) & Abstract Generative Math Visuals
// Strictly zero per-frame typed-array allocation, Δt physics, lazy persistence trail buffer shrunk to 1x1 on reset.

import { buildSonoraGrainTile } from './alien-decks.js';
import { ambientBackdrop } from './ambient-backdrop.js';

const FIRE_PALETTES = [
  { name: 'INFERNO',  low: '#6e0500', mid: '#e03e00', hi: '#ffdf38', cap: '#fff9b8', ghost: 'rgba(180, 95, 10, 0.24)' },
  { name: 'SOLAR',    low: '#4a042e', mid: '#e11d48', hi: '#fde047', cap: '#ffffff', ghost: 'rgba(225, 29, 72, 0.22)' },
  { name: 'COBALT',   low: '#041e4d', mid: '#0284c7', hi: '#a5f3fc', cap: '#ffffff', ghost: 'rgba(56, 189, 248, 0.22)' },
];

const ATTRACTOR_NAMES = ['CLIFFORD CHAOS', 'PETER DE JONG', 'BEDHEAD ATTRACTOR', 'SVENSSON FOLD'];

const CLS_FLOW_PALETTES = [
  { name: 'AURORA PLASMA', c1: '#2dd4bf', c2: '#38bdf8', c3: '#c084fc' },
  { name: 'SOLAR FLARE',   c1: '#fde047', c2: '#fb923c', c3: '#f43f5e' },
  { name: 'DEEP BIOLUM',   c1: '#64f5db', c2: '#0ea5e9', c3: '#4ade80' },
];

const CLS_SUPER_PRESETS = [
  { name: 'BOTANICAL STAR',   m: 5,  n1: 0.45, n2: 1.7,  n3: 1.7,  c1: '#fde047', c2: '#38bdf8', c3: '#c084fc' },
  { name: 'CRYSTALLINE ROSE', m: 8,  n1: 0.35, n2: 0.65, n3: 0.65, c1: '#f472b6', c2: '#22d3ee', c3: '#a855f7' },
  { name: 'RADIOLARIA SHELL', m: 12, n1: 0.85, n2: 0.45, n3: 1.35, c1: '#34d399', c2: '#38e8ff', c3: '#fde68a' },
];

export class ClassicAbstractVizEngine {
  constructor() {
    this._dt = 1 / 60;
    this._time = 0;
    this.isLight = false;
    this.showEqLine = true;
    this._grads = new Map();
    this._gradDims = '';

    this._offX = 0;
    this._offY = 0;
    this._scale = 1;
    this.showChrome = true;
    this.subPalIdx = 0;
    this.attractorIdx = 0;
    this.flowPalIdx = 0;
    this.superIdx = 0;
    this.onAction = null;

    this.hits = Array.from({ length: 24 }, () => ({
      x: 0, y: 0, w: 0, h: 0, action: '', param: 0,
    }));
    this.hitCount = 0;
    this.hoverIdx = -1;

    // Spectrum & peak state arrays (zero per-frame alloc)
    this._bars72 = new Float32Array(72);
    this._peaks72 = new Float32Array(72);
    this._peakVel72 = new Float32Array(72);
    this._ghost72 = new Float32Array(72);

    this._bars180 = new Float32Array(180);
    this._peaks180 = new Float32Array(180);

    // 70 drifting background stardust points (SOA)
    this._starX = new Float32Array(70);
    this._starY = new Float32Array(70);
    this._starSpd = new Float32Array(70);
    this._starSz = new Float32Array(70);
    for (let i = 0; i < 70; i++) {
      this._starX[i] = (i * 0.6180339) % 1;
      this._starY[i] = (i * 0.7548776 + 0.13) % 1;
      this._starSpd[i] = 0.008 + ((i * 11) % 19) * 0.0018;
      this._starSz[i] = (i % 5 === 0) ? 2.1 : 1.3;
    }

    // Strange attractor state (3,200 points) + Fourier epicycle trail ring (260 pts)
    this._attrPtsX = new Float32Array(3200);
    this._attrPtsY = new Float32Array(3200);
    this._attrSeedX = 0.1;
    this._attrSeedY = 0.1;

    this._epiTrailX = new Float32Array(260);
    this._epiTrailY = new Float32Array(260);
    this._epiHead = 0;
    this._epiCount = 0;

    // 28 Voronoi orbiting cellular sites (SOA)
    this._vCount = 28;
    this._vX = new Float32Array(28);
    this._vY = new Float32Array(28);
    this._vAng = new Float32Array(28);
    this._vRad = new Float32Array(28);
    for (let i = 0; i < 28; i++) {
      this._vAng[i] = i * 2.39996;
      this._vRad[i] = 0.14 + Math.sqrt((i + 1) / 28) * 0.34;
    }

    // 720 Curl-Noise Flow Field particles (2D Roberts R2 quasi-random SOA)
    this._flCount = 720;
    this._flX = new Float32Array(720);
    this._flY = new Float32Array(720);
    this._flAge = new Float32Array(720);
    for (let i = 0; i < 720; i++) {
      this._flX[i] = (i * 0.7548776662 + 0.07) % 1;
      this._flY[i] = (i * 0.5698402910 + 0.19) % 1;
      this._flAge[i] = (i % 96) * 0.05;
    }

    // Lazily sized persistent glow trail buffer (1x1 when dormant)
    this._trailCanvas = document.createElement('canvas');
    this._trailCanvas.width = 1;
    this._trailCanvas.height = 1;
    this._trailCtx = this._trailCanvas.getContext('2d', { alpha: true });
    this._trailMode = '';
  }

  reset() {
    this._bars72.fill(0);
    this._peaks72.fill(0);
    this._peakVel72.fill(0);
    this._ghost72.fill(0);
    this._bars180.fill(0);
    this._peaks180.fill(0);
    this._epiHead = 0;
    this._epiCount = 0;
    this.hitCount = 0;
    this.hoverIdx = -1;
    this._trailMode = '';
    for (let i = 0; i < 720; i++) {
      this._flX[i] = (i * 0.7548776662 + 0.07) % 1;
      this._flY[i] = (i * 0.5698402910 + 0.19) % 1;
      this._flAge[i] = (i % 96) * 0.05;
    }
    if (this._trailCanvas.width > 1) {
      this._trailCanvas.width = 1;
      this._trailCanvas.height = 1;
    }
  }

  releaseCaches() {
    this._grads.clear();
    this._gradDims = '';
    this.reset();
  }

  setTheme(isLight) {
    this.isLight = !!isLight;
    this._grads.clear();
  }

  /** Gravity-driven peak cap: holds at new maxima, accelerates downward, snaps to 0 (never rises in silence). */
  _stepPeak(peaks, vel, i, cur, gravity) {
    if (cur >= peaks[i]) { peaks[i] = cur; vel[i] = 0; return; }
    vel[i] += this._dt * gravity;
    let p = Math.max(cur, peaks[i] - vel[i] * this._dt);
    if (p < 0.002) p = 0;
    peaks[i] = p;
  }

  _lgrad(ctx, key, x0, y0, x1, y1, stops) {
    let g = this._grads.get(key);
    if (!g) {
      g = ctx.createLinearGradient(x0, y0, x1, y1);
      for (let i = 0; i < stops.length; i += 2) g.addColorStop(stops[i], stops[i + 1]);
      this._grads.set(key, g);
    }
    return g;
  }

  _rgrad(ctx, key, x0, y0, r0, x1, y1, r1, stops) {
    let g = this._grads.get(key);
    if (!g) {
      g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
      for (let i = 0; i < stops.length; i += 2) g.addColorStop(stops[i], stops[i + 1]);
      this._grads.set(key, g);
    }
    return g;
  }

  _ensureTrail(w, h, mode) {
    const tw = Math.max(2, w | 0);
    const th = Math.max(2, h | 0);
    if (this._trailCanvas.width !== tw || this._trailCanvas.height !== th || this._trailMode !== mode) {
      this._trailCanvas.width = tw;
      this._trailCanvas.height = th;
      this._trailCtx.fillStyle = '#03050a';
      this._trailCtx.fillRect(0, 0, tw, th);
      this._trailMode = mode;
    }
    return this._trailCtx;
  }

  _addHit(x, y, w, h, action, param = 0) {
    if (this.hitCount >= this.hits.length) return;
    const o = this.hits[this.hitCount++];
    o.x = x; o.y = y; o.w = w; o.h = h;
    o.action = action; o.param = param;
  }

  _toX(px) { return (px - this._offX) / (this._scale || 1); }
  _toY(py) { return (py - this._offY) / (this._scale || 1); }

  _findHit(dx, dy) {
    for (let i = this.hitCount - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (dx >= h.x && dx <= h.x + h.w && dy >= h.y && dy <= h.y + h.h) return i;
    }
    return -1;
  }

  handlePointerMove(px, py) {
    this.hoverIdx = this._findHit(this._toX(px), this._toY(py));
    return this.hoverIdx >= 0;
  }

  handlePointerDown(px, py) {
    const idx = this._findHit(this._toX(px), this._toY(py));
    if (idx < 0) return false;
    const h = this.hits[idx];
    if (h.action === 'toggleChrome') {
      this.showChrome = !this.showChrome;
      this.onAction?.('toast', this.showChrome ? 'Attached Classic Visualizer Bezel' : 'Detached Borderless Full-Bleed View');
      return true;
    }
    if (h.action === 'cycleStyle') {
      this.subPalIdx = (this.subPalIdx + 1) % 3;
      this.onAction?.('toast', `Visual Style #${this.subPalIdx + 1}`);
      return true;
    }
    if (h.action === 'cycleAttractor') {
      this.attractorIdx = (this.attractorIdx + 1) % ATTRACTOR_NAMES.length;
      if (this._trailCanvas.width > 1) {
        this._trailCtx.fillStyle = '#03050a';
        this._trailCtx.fillRect(0, 0, this._trailCanvas.width, this._trailCanvas.height);
      }
      this.onAction?.('toast', ATTRACTOR_NAMES[this.attractorIdx]);
      return true;
    }
    if (h.action === 'cycleFlowPal') {
      this.flowPalIdx = (this.flowPalIdx + 1) % CLS_FLOW_PALETTES.length;
      if (this._trailCanvas.width > 1) {
        this._trailCtx.fillStyle = '#03050a';
        this._trailCtx.fillRect(0, 0, this._trailCanvas.width, this._trailCanvas.height);
      }
      this.onAction?.('toast', `Flow Field: ${CLS_FLOW_PALETTES[this.flowPalIdx].name}`);
      return true;
    }
    if (h.action === 'cycleSuper') {
      this.superIdx = (this.superIdx + 1) % CLS_SUPER_PRESETS.length;
      this.onAction?.('toast', `Superformula: ${CLS_SUPER_PRESETS[this.superIdx].name}`);
      return true;
    }
    this.onAction?.(h.action, h.param);
    return true;
  }

  /* ---------------- Shared Classic Detachable Chrome (IMG_8971) ---------------- */
  _drawClassicFrame(ctx, w, h, title, drawInner) {
    if (!this.showChrome) {
      this._offX = 0; this._offY = 0; this._scale = 1;
      drawInner(0, 0, w, h);
      // Small unobtrusive reattach pill top-right
      this._addHit(w - 134, 12, 120, 26, 'toggleChrome');
      ctx.fillStyle = 'rgba(20, 24, 30, 0.72)';
      ctx.beginPath(); ctx.roundRect(w - 134, 12, 120, 26, 5); ctx.fill();
      ctx.strokeStyle = 'rgba(200, 212, 224, 0.35)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.font = '700 10px "Segoe UI", sans-serif'; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
      ctx.fillText('Attach Window', w - 74, 29);
      return;
    }

    // Studio spotlight backdrop + soft vignette
    const bgG = this._rgrad(ctx, `clsBg:${w}:${h}`, w * 0.5, h * 0.36, 30, w * 0.5, h * 0.5, Math.max(w, h) * 0.72, [
      0, '#181c24', 0.55, '#0c0e13', 1, '#050608',
    ]);
    ctx.fillStyle = bgG;
    ctx.fillRect(0, 0, w, h);
    if (ambientBackdrop.enabled) {
      ctx.save();
      ctx.globalAlpha = 0.55;
      ambientBackdrop.render(ctx, w, h, this._clsEnergy || 0, this._dt || 0.01667);
      ctx.restore();
    }

    const refW = 980, refH = 540;
    const sc = Math.min((w - 28) / refW, (h - 24) / refH, 1.48);
    const ox = Math.round((w - refW * sc) * 0.5);
    const oy = Math.round((h - refH * sc) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = sc;

    ctx.save(); ctx.translate(ox, oy); ctx.scale(sc, sc);

    // Soft grounded shadow halo beneath the brushed-steel deck (zero shadowBlur!)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.beginPath(); ctx.roundRect(-6, 12, refW + 12, refH + 10, 14); ctx.fill();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.30)';
    ctx.beginPath(); ctx.roundRect(-14, 18, refW + 28, refH + 18, 20); ctx.fill();

    // Outer Machined Brushed-Chrome Frame
    const frameG = this._lgrad(ctx, 'clsFrm', 0, 0, 0, refH, [
      0, '#7c838c', 0.05, '#525861', 0.5, '#353940', 0.94, '#5c636c', 1, '#24272c',
    ]);
    ctx.fillStyle = frameG;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 8); ctx.fill();

    // Cached directional brushed-aluminum micro-grain across the metallic bezel
    if (!this._brushedPat) {
      this._brushedPat = ctx.createPattern(buildSonoraGrainTile('brushed'), 'repeat');
    }
    if (this._brushedPat) {
      ctx.save();
      ctx.fillStyle = this._brushedPat;
      ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 8); ctx.fill();
      ctx.restore();
    }

    // Crisp specular top chamfer + outer metallic rim
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.48)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.roundRect(0.5, 0.5, refW - 1, refH - 1, 8); ctx.stroke();

    // Top Chrome Titlebar: [Scope Icon] --- VISUALIZER --- [ X ]
    const tbG = this._lgrad(ctx, 'clsTb', 0, 3, 0, 30, [0, '#858d97', 0.45, '#555b63', 0.55, '#363a40', 1, '#4c515a']);
    ctx.fillStyle = tbG;
    ctx.beginPath(); ctx.roundRect(4, 3, refW - 8, 27, 4); ctx.fill();

    // Left waveform badge icon
    ctx.fillStyle = '#181c21'; ctx.fillRect(10, 7, 22, 18);
    ctx.strokeStyle = '#d1d5db'; ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(13, 16); ctx.lineTo(17, 11); ctx.lineTo(21, 21); ctx.lineTo(25, 13); ctx.lineTo(29, 16);
    ctx.stroke();

    ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#f3f4f6'; ctx.textAlign = 'center';
    ctx.fillText(title, refW * 0.5, 21);

    // Close/Toggle chrome X button
    this._addHit(refW - 28, 7, 20, 18, 'toggleChrome');
    ctx.fillStyle = '#25292e'; ctx.fillRect(refW - 28, 7, 20, 18);
    ctx.strokeStyle = '#e5e7eb'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(refW - 22, 12); ctx.lineTo(refW - 14, 20);
    ctx.moveTo(refW - 14, 12); ctx.lineTo(refW - 22, 20);
    ctx.stroke();

    // Inner Recessed Viewport Box with machined bevel lip
    const ix = 14, iy = 34, iw = refW - 28, ih = refH - 86;
    ctx.fillStyle = '#030406';
    ctx.fillRect(ix, iy, iw, ih);
    ctx.save();
    ctx.beginPath(); ctx.rect(ix, iy, iw, ih); ctx.clip();
    drawInner(ix, iy, iw, ih);
    // Subtle diagonal glass viewport sheen
    const glassG = this._lgrad(ctx, 'clsGlass', ix, iy, ix + iw * 0.42, iy + ih * 0.48, [
      0, 'rgba(255,255,255,0.065)', 0.5, 'rgba(255,255,255,0.012)', 1, 'rgba(255,255,255,0)',
    ]);
    ctx.fillStyle = glassG;
    ctx.fillRect(ix, iy, iw, ih);
    ctx.restore();
    ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = 2.2;
    ctx.strokeRect(ix, iy, iw, ih);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(ix, iy + ih + 1.5); ctx.lineTo(ix + iw, iy + ih + 1.5); ctx.stroke();

    // Bottom Textured Metallic Control Bar
    const by = refH - 44;
    const drawChromePill = (px, pw, lbl, act, iconDraw = null) => {
      const hIdx = this._addHit(px, by + 6, pw, 28, act);
      const hov = hIdx >= 0 && this.hoverIdx === hIdx;
      const pg = this._lgrad(ctx, `cp:${pw}:${hov ? 1 : 0}`, px, by + 6, px, by + 34, hov
        ? [0, '#ffffff', 0.45, '#e2e8f0', 0.55, '#cbd5e1', 1, '#f8fafc']
        : [0, '#f3f4f6', 0.45, '#d1d5db', 0.55, '#9ca3af', 1, '#e5e7eb']);
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.roundRect(px, by + 6, pw, 28, 12); ctx.fill();
      ctx.strokeStyle = hov ? '#38bdf8' : '#1f2937'; ctx.lineWidth = hov ? 1.5 : 1.2; ctx.stroke();
      ctx.font = '700 11.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#111827'; ctx.textAlign = 'center';
      ctx.fillText(lbl, px + pw * 0.5 + (iconDraw ? 6 : 0), by + 24);
      if (iconDraw) iconDraw(px + 12, by + 20);
    };

    drawChromePill(16, 36, '✛', 'toggleChrome');
    drawChromePill(60, 82, '◀◀ Prev', 'prevPreset');
    drawChromePill(148, 82, 'Next ▶▶', 'nextPreset');
    drawChromePill(238, 96, 'Random', 'randViz');
    drawChromePill(342, 84, 'Style ▾', 'cycleStyle');
    drawChromePill(refW - 196, 180, 'Reattach Visualizer', 'toggleChrome');

    ctx.restore();
  }

  render(ctx, w, h, mode, data, trackTitle, dt) {
    this._dt = dt > 0.0005 && dt < 0.1 ? dt : 0.01667;
    this._time += this._dt;
    this._clsEnergy = Math.min(1, ((data && data.rmsLin) || 0) * 4);
    this.hitCount = 0;

    const dimKey = `${w}x${h}:${mode}:${this.showChrome}:${this.subPalIdx}`;
    if (this._gradDims !== dimKey) {
      this._grads.clear();
      this._gradDims = dimKey;
    }

    switch (mode) {
      case 'viz-fire-peaks':        this._drawFirePeaks(ctx, w, h, data); break;
      case 'viz-chrome-bars':       this._drawChromeBars(ctx, w, h, data); break;
      case 'viz-aurora-mirror':     this._drawAuroraMirror(ctx, w, h, data, false); break;
      case 'viz-arctic-mirror':     this._drawAuroraMirror(ctx, w, h, data, true); break;
      case 'viz-cyber-ember':       this._drawCyberEmber(ctx, w, h, data); break;
      case 'viz-ocean-mist':        this._drawOceanMist(ctx, w, h, data); break;
      case 'abs-clifford-attractor':this._drawCliffordAttractor(ctx, w, h, data, trackTitle); break;
      case 'abs-fourier-epicycles': this._drawFourierEpicycles(ctx, w, h, data, trackTitle); break;
      case 'abs-voronoi-caustics':  this._drawVoronoiCaustics(ctx, w, h, data, trackTitle); break;
      case 'abs-harmonograph':      this._drawHarmonograph(ctx, w, h, data, trackTitle); break;
      case 'abs-flow-field':        this._drawCurlFlowField(ctx, w, h, data); break;
      case 'abs-superformula':      this._drawSuperformula(ctx, w, h, data); break;
      default:                      this._drawFirePeaks(ctx, w, h, data); break;
    }
  }

  /* ========================================================================
     1. PICTURED #1: INFERNO FIRE COLUMNS + DRIFTING STARFIELD & PEAK CAPS
     ======================================================================== */
  _drawFirePeaks(ctx, w, h, data) {
    const pal = FIRE_PALETTES[this.subPalIdx % FIRE_PALETTES.length];
    this._drawClassicFrame(ctx, w, h, 'VISUALIZER', (vx, vy, vw, vh) => {
      ctx.fillStyle = '#030304'; ctx.fillRect(vx, vy, vw, vh);

      // Slow drifting obsidian starfield specks (exact match to top panel of IMG_8971)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      for (let i = 0; i < 65; i++) {
        this._starY[i] = (this._starY[i] - this._starSpd[i] * this._dt + 1) % 1;
        const sx = vx + this._starX[i] * vw;
        const sy = vy + this._starY[i] * vh;
        ctx.fillRect(sx, sy, this._starSz[i], 1.5);
      }

      const spec = data.specSmooth;
      const fArr = data.freqMain;
      const nBins = spec ? spec.length : fArr.length;
      const count = 68;
      const colW = (vw - 8) / count;
      const barW = Math.max(2, colW - 2.6);
      const baseY = vy + vh - 2;
      const maxH = vh - 10;

      const barG = this._lgrad(ctx, `fp:${this.subPalIdx}:${Math.round(vh)}`, 0, vy + 6, 0, baseY, [
        0, '#ffffff', 0.14, pal.hi, 0.52, pal.mid, 1, pal.low,
      ]);
      const attA = 1 - Math.exp(-this._dt * 38);
      const relA = 1 - Math.exp(-this._dt * 26);
      const ghostA = 1 - Math.exp(-this._dt * 5.5);

      for (let i = 0; i < count; i++) {
        const u = i / Math.max(1, count - 1);
        const bin = Math.min(nBins - 1, Math.max(1, ((Math.pow(u, 1.85)) * (nBins * 0.56)) | 0));
        const rawSig = spec ? spec[bin] : fArr[bin] / 255;
        const raw = Math.pow(Math.min(1, rawSig * (1.25 + u * 2.55)), 0.72);
        let cur = this._bars72[i] + (raw - this._bars72[i]) * (raw > this._bars72[i] ? attA : relA);
        if (cur < 0.002) cur = 0;
        this._bars72[i] = cur;
        let gv = cur > this._ghost72[i] ? cur : (this._ghost72[i] + (cur - this._ghost72[i]) * ghostA);
        if (gv < 0.004) gv = 0;
        this._ghost72[i] = gv;
        this._stepPeak(this._peaks72, this._peakVel72, i, cur, 2.4);

        const x = vx + 4 + i * colW;
        const gh = gv * maxH;
        if (gh > 2) {
          ctx.fillStyle = pal.ghost;
          ctx.fillRect(x, baseY - gh, barW, gh);
        }

        const bh = cur * maxH;
        if (bh > 0.75) {
          ctx.fillStyle = barG;
          ctx.fillRect(x, baseY - bh, barW, bh);
        }

        const pk = this._peaks72[i];
        if (pk > 0.006) {
          ctx.fillStyle = pal.cap;
          ctx.fillRect(x, baseY - pk * maxH - 3, barW, 2);
        }
      }
    });
  }

  /* ========================================================================
     2. PICTURED #2: CHROME GRILLE BARS + LOUVER CHANNELS & GOLD PEAK SPARKS
     ======================================================================== */
  _drawChromeBars(ctx, w, h, data) {
    this._drawClassicFrame(ctx, w, h, 'VISUALIZER', (vx, vy, vw, vh) => {
      ctx.fillStyle = '#0f1114'; ctx.fillRect(vx, vy, vw, vh);

      const count = 64;
      const colW = (vw - 8) / count;
      const barW = Math.max(2, colW - 2.6);
      const baseY = vy + vh - 2;
      const maxH = vh - 10;

      // Exact dark vertical louver track channels seen in IMG_8971 middle panel
      ctx.fillStyle = '#1b1e23';
      for (let i = 0; i < count; i++) {
        ctx.fillRect(vx + 4 + i * colW, vy + 2, barW, maxH + 4);
      }

      const spec = data.specSmooth;
      const fArr = data.freqMain;
      const nBins = spec ? spec.length : fArr.length;
      const barG = this._lgrad(ctx, `chrm:${this.subPalIdx}:${Math.round(vh)}`, 0, vy + 6, 0, baseY, [
        0, '#ffffff', 0.25, '#dce1e8', 0.65, '#8a929e', 1, '#3f454e',
      ]);
      const attA = 1 - Math.exp(-this._dt * 38);
      const relA = 1 - Math.exp(-this._dt * 26);

      for (let i = 0; i < count; i++) {
        const u = i / Math.max(1, count - 1);
        const bin = Math.min(nBins - 1, Math.max(1, ((Math.pow(u, 1.85)) * (nBins * 0.56)) | 0));
        const rawSig = spec ? spec[bin] : fArr[bin] / 255;
        const raw = Math.pow(Math.min(1, rawSig * (1.25 + u * 2.55)), 0.72);
        let cur = this._bars72[i] + (raw - this._bars72[i]) * (raw > this._bars72[i] ? attA : relA);
        if (cur < 0.002) cur = 0;
        this._bars72[i] = cur;
        this._stepPeak(this._peaks72, this._peakVel72, i, cur, 2.2);

        const x = vx + 4 + i * colW;
        const bh = cur * maxH;
        if (bh > 0.75) {
          ctx.fillStyle = barG;
          ctx.fillRect(x, baseY - bh, barW, bh);
          // Brushed-chrome left specular chamfer + right shadow bevel on each bar
          const bevW = Math.max(1, barW * 0.22);
          ctx.fillStyle = 'rgba(255,255,255,0.32)';
          ctx.fillRect(x, baseY - bh, bevW, bh);
          ctx.fillStyle = 'rgba(0,0,0,0.35)';
          ctx.fillRect(x + barW - bevW, baseY - bh, bevW, bh);
        }

        // Signature golden-amber peak sparks inside charcoal louver groove
        const pk = this._peaks72[i];
        if (pk > 0.006) {
          ctx.fillStyle = this.subPalIdx === 1 ? '#38bdf8' : '#f59e0b';
          ctx.fillRect(x, baseY - pk * maxH - 3, barW, 2.2);
        }
      }
    });
  }

  /* ========================================================================
     3. PICTURED #3 (& ARCTIC VARIANT): AURORA HORIZON MIRROR SKYLINE
     ======================================================================== */
  _drawAuroraMirror(ctx, w, h, data, arctic) {
    this._drawClassicFrame(ctx, w, h, 'VISUALIZER', (vx, vy, vw, vh) => {
      const skyG = this._lgrad(ctx, `aurSky:${arctic}:${Math.round(vh)}`, 0, vy, 0, vy + vh, arctic
        ? [0, '#07152e', 0.58, '#102a52', 0.59, '#041226', 1, '#081b36']
        : [0, '#1e1738', 0.58, '#382a68', 0.59, '#191432', 1, '#261f47']);
      ctx.fillStyle = skyG; ctx.fillRect(vx, vy, vw, vh);

      // Twilight stardust & atmospheric shimmer
      ctx.fillStyle = arctic ? 'rgba(205, 242, 255, 0.7)' : 'rgba(232, 224, 255, 0.6)';
      for (let i = 0; i < 65; i++) {
        this._starX[i] = (this._starX[i] + this._starSpd[i] * 0.35 * this._dt) % 1;
        ctx.fillRect(vx + this._starX[i] * vw, vy + this._starY[i] * vh, 1.4, 1.4);
      }

      const midY = vy + vh * 0.62;
      const topSpan = vh * 0.54;
      const botSpan = vh * 0.34;
      const count = 180;
      const stepW = (vw - 8) / count;
      const colW = stepW + 0.35;

      const topG = this._lgrad(ctx, `aurT:${arctic}:${Math.round(vh)}`, 0, midY - topSpan, 0, midY, arctic
        ? [0, '#ffffff', 0.25, '#99f6e4', 0.65, '#38bdf8', 1, '#0284c7']
        : [0, '#ff4d8d', 0.30, '#44f5a8', 0.68, '#38d2ff', 1, '#4f86ff']);
      const refG = this._lgrad(ctx, `aurB:${arctic}:${Math.round(vh)}`, 0, midY, 0, midY + botSpan, arctic
        ? [0, 'rgba(56, 189, 248, 0.52)', 1, 'rgba(7, 21, 46, 0.04)']
        : [0, 'rgba(68, 245, 168, 0.48)', 0.5, 'rgba(56, 189, 248, 0.25)', 1, 'rgba(30, 23, 56, 0.04)']);

      const spec = data.specSmooth;
      const fArr = data.freqMain;
      const nBins = spec ? spec.length : fArr.length;
      const attA = 1 - Math.exp(-this._dt * 34);
      const relA = 1 - Math.exp(-this._dt * 26);

      for (let i = 0; i < count; i++) {
        // Seamless starry twilight skyline profile across full width (IMG_8971 bottom horizon)
        const u = i / (count - 1);
        const distCtr = Math.abs(u * 2 - 1);
        const bin = Math.min(nBins - 1, Math.max(1, (Math.pow(u, 1.72) * (nBins * 0.56)) | 0));
        const rawSig = spec ? spec[bin] : fArr[bin] / 255;
        const arch = 0.72 + 0.38 * (1 - distCtr * 0.55);
        const raw = Math.pow(Math.min(1, rawSig * (1.28 + u * 2.5) * arch), 0.72);
        let cur = this._bars180[i] + (raw - this._bars180[i]) * (raw > this._bars180[i] ? attA : relA);
        if (cur < 0.002) cur = 0;
        this._bars180[i] = cur;

        const x = vx + 4 + i * stepW;
        const bh = cur * topSpan;
        if (bh < 0.75) continue;
        ctx.fillStyle = topG;
        ctx.fillRect(x, midY - bh, colW, bh);

        ctx.fillStyle = refG;
        ctx.fillRect(x, midY + 1, colW, cur * botSpan);
      }

      // Faint glass horizon seam line
      if (this.showEqLine) {
        ctx.fillStyle = 'rgba(200, 240, 255, 0.28)';
        ctx.fillRect(vx, midY, vw, 1);
      }
    });
  }

  /* ========================================================================
     4. CYBER CRIMSON LOUVER GRILLE — Similar Variant to Pictured #1 & #2
     ======================================================================== */
  _drawCyberEmber(ctx, w, h, data) {
    this._drawClassicFrame(ctx, w, h, 'CYBER GRILLE ANALYZER', (vx, vy, vw, vh) => {
      ctx.fillStyle = '#0e0a0e'; ctx.fillRect(vx, vy, vw, vh);
      const count = 64;
      const colW = (vw - 8) / count;
      const barW = Math.max(2, colW - 2.6);
      const baseY = vy + vh - 2;
      const maxH = vh - 10;

      ctx.fillStyle = '#1c121a';
      for (let i = 0; i < count; i++) ctx.fillRect(vx + 4 + i * colW, vy + 2, barW, maxH + 4);

      const spec = data.specSmooth;
      const fArr = data.freqMain;
      const nBins = spec ? spec.length : fArr.length;
      const barG = this._lgrad(ctx, `cyb:${Math.round(vh)}`, 0, vy + 6, 0, baseY, [
        0, '#fff1f2', 0.28, '#fb7185', 0.65, '#e11d48', 1, '#4c0519',
      ]);
      const attA = 1 - Math.exp(-this._dt * 38), relA = 1 - Math.exp(-this._dt * 26);

      for (let i = 0; i < count; i++) {
        const u = i / Math.max(1, count - 1);
        const bin = Math.min(nBins - 1, Math.max(1, ((Math.pow(u, 1.85)) * (nBins * 0.56)) | 0));
        const rawSig = spec ? spec[bin] : fArr[bin] / 255;
        const raw = Math.pow(Math.min(1, rawSig * (1.25 + u * 2.55)), 0.72);
        let cur = this._bars72[i] + (raw - this._bars72[i]) * (raw > this._bars72[i] ? attA : relA);
        if (cur < 0.002) cur = 0;
        this._bars72[i] = cur;
        this._stepPeak(this._peaks72, this._peakVel72, i, cur, 2.2);

        const x = vx + 4 + i * colW;
        const bh = cur * maxH;
        if (bh > 0.75) {
          ctx.fillStyle = barG;
          ctx.fillRect(x, baseY - bh, barW, bh);
        }
        const pk = this._peaks72[i];
        if (pk > 0.006) {
          ctx.fillStyle = '#38e8ff';
          ctx.fillRect(x, baseY - pk * maxH - 3, barW, 2.2);
        }
      }
    });
  }

  /* ========================================================================
     5. OCEAN MIST 180-BAR FLUID CURTAIN — WMP Classic Bars & Waves Tribute
     ======================================================================== */
  _drawOceanMist(ctx, w, h, data) {
    this._drawClassicFrame(ctx, w, h, 'OCEAN MIST — BARS & WAVES', (vx, vy, vw, vh) => {
      const bg = this._lgrad(ctx, `ocmBg:${Math.round(vh)}`, 0, vy, 0, vy + vh, [0, '#010a18', 1, '#042240']);
      ctx.fillStyle = bg; ctx.fillRect(vx, vy, vw, vh);

      const count = 160;
      const stepW = (vw - 8) / count;
      const baseY = vy + vh - 4;
      const maxH = vh - 16;
      const spec = data.specSmooth;
      const fArr = data.freqMain;
      const nBins = spec ? spec.length : fArr.length;
      const colG = this._lgrad(ctx, `ocmC:${Math.round(vh)}`, 0, vy + 10, 0, baseY, [
        0, '#ecfeff', 0.25, '#38bdf8', 0.65, '#0284c7', 1, '#082f49',
      ]);

      const attA = 1 - Math.exp(-this._dt * 30), relA = 1 - Math.exp(-this._dt * 22);
      for (let i = 0; i < count; i++) {
        const u = i / Math.max(1, count - 1);
        const bin = Math.min(nBins - 1, Math.max(1, ((Math.pow(u, 1.82)) * (nBins * 0.56)) | 0));
        const rawSig = spec ? spec[bin] : fArr[bin] / 255;
        const raw = Math.pow(Math.min(1, rawSig * (1.25 + u * 2.55)), 0.72);
        let cur = this._bars180[i] + (raw - this._bars180[i]) * (raw > this._bars180[i] ? attA : relA);
        if (cur < 0.002) cur = 0;
        this._bars180[i] = cur;
        let pk = cur > this._peaks180[i] ? cur : Math.max(cur, this._peaks180[i] - this._dt * 0.85);
        if (pk < 0.002) pk = 0;
        this._peaks180[i] = pk;

        const x = vx + 4 + i * stepW;
        const bh = cur * maxH;
        if (bh > 0.75) {
          ctx.fillStyle = colG;
          ctx.fillRect(x, baseY - bh, Math.max(1, stepW - 0.8), bh);
        }
        if (pk > 0.006) {
          ctx.fillStyle = '#cffafe';
          ctx.fillRect(x, baseY - pk * maxH - 2, Math.max(1, stepW - 0.8), 1.6);
        }
      }
    });
  }

  /* ========================================================================
     6. ABSTRACT FORUM CONCEPT #1: STRANGE ATTRACTOR PHASE ORBIT (Clifford/De Jong)
     ======================================================================== */
  _drawCliffordAttractor(ctx, w, h, data, trackTitle) {
    this._offX = 0; this._offY = 0; this._scale = 1;
    const tCtx = this._ensureTrail(w, h, 'clifford');
    tCtx.fillStyle = 'rgba(3, 5, 11, 0.16)';
    tCtx.fillRect(0, 0, w, h);

    // Morph attractor parameters within lush convergent chaos manifolds
    const t = this._time * 0.22;
    const fam = this.attractorIdx % 4;
    let a, b, c, d;
    if (fam === 0) {
      a = -1.4 + Math.sin(t) * 0.22 + data.bass * 0.18;
      b = 1.6 + Math.cos(t * 0.8) * 0.18 + data.mid * 0.15;
      c = 1.0 + Math.sin(t * 1.1) * 0.20 + data.high * 0.12;
      d = 0.7 + Math.cos(t * 0.6) * 0.22;
    } else if (fam === 1) {
      a = -2.24 + Math.sin(t) * 0.2 + data.bass * 0.15;
      b = 0.43 + Math.cos(t * 0.9) * 0.18;
      c = -0.65 - data.mid * 0.2;
      d = -2.43 + Math.sin(t * 0.7) * 0.2;
    } else if (fam === 2) {
      a = -0.81 + Math.sin(t) * 0.15;
      b = -0.92 + data.bass * 0.16;
      c = 1.0 + data.mid * 0.1;
      d = 0.4;
    } else {
      a = 1.4 + data.bass * 0.25;
      b = -2.3 + Math.sin(t) * 0.15;
      c = 2.4 + data.mid * 0.2;
      d = -2.1 + data.high * 0.15;
    }

    let x = this._attrSeedX, y = this._attrSeedY;
    const scX = w * 0.20, scY = h * 0.21;
    const cx = w * 0.5, cy = h * 0.5;

    tCtx.save();
    tCtx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3200; i++) {
      let nx, ny;
      if (fam === 0) {
        nx = Math.sin(a * y) + c * Math.cos(a * x);
        ny = Math.sin(b * x) + d * Math.cos(b * y);
      } else if (fam === 1) {
        nx = Math.sin(a * y) - Math.cos(b * x);
        ny = Math.sin(c * x) - Math.cos(d * y);
      } else if (fam === 2) {
        nx = Math.sin((x * y) / (b || 1)) * y + Math.cos(a * x - y);
        ny = x + Math.sin(y) / (b || 1);
        if (!Number.isFinite(nx) || Math.abs(nx) > 10) { nx = 0.1; ny = 0.1; }
      } else {
        nx = d * Math.sin(a * x) - Math.sin(b * y);
        ny = c * Math.cos(a * x) + Math.cos(b * y);
      }
      x = nx; y = ny;
      const px = cx + x * scX;
      const py = cy + y * scY;
      if (i > 20) {
        tCtx.fillStyle = (i & 3) === 0 ? 'rgba(56, 224, 255, 0.22)' : (i & 3) === 1 ? 'rgba(16, 185, 129, 0.18)' : 'rgba(255, 172, 68, 0.16)';
        tCtx.fillRect(px, py, 1.5, 1.5);
      }
    }
    this._attrSeedX = (Math.sin(t * 2) * 0.25);
    this._attrSeedY = (Math.cos(t * 2) * 0.25);
    tCtx.restore();

    ctx.drawImage(this._trailCanvas, 0, 0, w, h);

    // Subtle clickable overlay pill to morph Chaos map
    this._addHit(18, 18, 220, 32, 'cycleAttractor');
    ctx.fillStyle = 'rgba(8, 14, 26, 0.72)';
    ctx.beginPath(); ctx.roundRect(18, 18, 220, 32, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(56, 224, 255, 0.45)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.font = '700 11px "SF Mono", monospace'; ctx.fillStyle = '#7dd3fc'; ctx.textAlign = 'left';
    ctx.fillText(`◈ ${ATTRACTOR_NAMES[fam]} (CLICK)`, 28, 38);
  }

  /* ========================================================================
     7. ABSTRACT FORUM CONCEPT #2: FOURIER HARMONIC EPICYCLES
     ======================================================================== */
  _drawFourierEpicycles(ctx, w, h, data) {
    this._offX = 0; this._offY = 0; this._scale = 1;
    ctx.fillStyle = '#04060d'; ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5, cy = h * 0.5;
    const minDim = Math.min(w, h);
    const spec = data.specSmooth;
    const fArr = data.freqMain;
    const nBins = spec ? spec.length : fArr.length;

    let x = cx, y = cy;
    const harmonics = 14;
    const subCount = 4;
    const stepDt = this._dt / subCount;
    for (let sub = subCount - 1; sub >= 0; sub--) {
      const tSub = (this._time - sub * stepDt) * 2.2;
      let sx = cx, sy = cy;
      for (let k = 0; k < harmonics; k++) {
        const bin = Math.min(nBins - 1, 2 + k * 9);
        const amp = spec ? spec[bin] : fArr[bin] / 255;
        const rad = (minDim * 0.14) / Math.pow(k + 1, 0.72) + amp * (minDim * 0.085);
        const freqMult = (k + 1) * (k % 2 === 0 ? 1 : -1.5);
        const ang = tSub * freqMult * (0.9 + data.mid * 0.8) + k * 0.7;
        sx += Math.cos(ang) * rad;
        sy += Math.sin(ang) * rad;
      }
      this._epiTrailX[this._epiHead] = sx;
      this._epiTrailY[this._epiHead] = sy;
      this._epiHead = (this._epiHead + 1) % 260;
      if (this._epiCount < 260) this._epiCount++;
    }

    ctx.save();
    for (let k = 0; k < harmonics; k++) {
      const bin = Math.min(nBins - 1, 2 + k * 9);
      const amp = spec ? spec[bin] : fArr[bin] / 255;
      const rad = (minDim * 0.14) / Math.pow(k + 1, 0.72) + amp * (minDim * 0.085);
      const freqMult = (k + 1) * (k % 2 === 0 ? 1 : -1.5);
      const ang = this._time * 2.2 * freqMult * (0.9 + data.mid * 0.8) + k * 0.7;

      // Subtle phasor circle
      ctx.strokeStyle = 'rgba(120, 210, 255, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.stroke();

      const nx = x + Math.cos(ang) * rad;
      const ny = y + Math.sin(ang) * rad;
      ctx.strokeStyle = k % 2 === 0 ? 'rgba(56, 189, 248, 0.55)' : 'rgba(255, 190, 92, 0.48)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(nx, ny); ctx.stroke();

      x = nx; y = ny;
    }

    ctx.globalCompositeOperation = 'lighter';
    ctx.lineWidth = 2.2;
    for (let i = 1; i < this._epiCount; i++) {
      const idx0 = (this._epiHead - i - 1 + 260) % 260;
      const idx1 = (this._epiHead - i + 260) % 260;
      const a = 1 - i / this._epiCount;
      ctx.strokeStyle = i < 65 ? `rgba(255, 215, 120, ${a.toFixed(2)})` : `rgba(56, 224, 255, ${(a * 0.85).toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(this._epiTrailX[idx0], this._epiTrailY[idx0]);
      ctx.lineTo(this._epiTrailX[idx1], this._epiTrailY[idx1]);
      ctx.stroke();
    }

    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(x, y, 4.5 + data.bass * 3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  /* ========================================================================
     8. ABSTRACT FORUM CONCEPT #3: VORONOI CRYSTAL CELLULAR LATTICE
     ======================================================================== */
  _drawVoronoiCaustics(ctx, w, h, data) {
    this._offX = 0; this._offY = 0; this._scale = 1;
    const bg = this._lgrad(ctx, 'vorBg', 0, 0, w, h, [0, '#040814', 1, '#091124']);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5, cy = h * 0.5;
    const scaleR = Math.min(w, h);
    const spec = data.specSmooth;
    const fArr = data.freqMain;
    const nBins = spec ? spec.length : fArr.length;

    for (let i = 0; i < this._vCount; i++) {
      const bin = ((i / this._vCount) * nBins * 0.45) | 0;
      const amp = spec ? spec[bin] : fArr[bin] / 255;
      this._vAng[i] += this._dt * (0.28 + (i % 4) * 0.08 + data.mid * 0.45) * (i % 2 === 0 ? 1 : -1);
      const r = (this._vRad[i] * (0.85 + amp * 0.48)) * scaleR;
      this._vX[i] = cx + Math.cos(this._vAng[i]) * r * (w / Math.max(1, scaleR) * 0.72);
      this._vY[i] = cy + Math.sin(this._vAng[i]) * r * 0.85;
    }

    // Draw crystal web struts connecting close cells (Delaunay/proximity triangulation effect)
    const maxDist2 = (scaleR * 0.34) * (scaleR * 0.34);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this._vCount; i++) {
      const x0 = this._vX[i], y0 = this._vY[i];
      for (let j = i + 1; j < this._vCount; j++) {
        const dx = this._vX[j] - x0, dy = this._vY[j] - y0;
        const d2 = dx * dx + dy * dy;
        if (d2 < maxDist2) {
          const alpha = (1 - d2 / maxDist2) * (0.45 + data.high * 0.55);
          ctx.strokeStyle = (i + j) % 3 === 0
            ? `rgba(56, 224, 255, ${alpha.toFixed(3)})`
            : (i + j) % 3 === 1
              ? `rgba(192, 132, 252, ${alpha.toFixed(3)})`
              : `rgba(52, 211, 153, ${alpha.toFixed(3)})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(this._vX[j], this._vY[j]); ctx.stroke();
        }
      }
    }

    // Glowing cellular nuclei
    for (let i = 0; i < this._vCount; i++) {
      const bin = ((i / this._vCount) * nBins * 0.45) | 0;
      const amp = spec ? spec[bin] : fArr[bin] / 255;
      const nr = 4 + amp * 16;
      const nx = this._vX[i], ny = this._vY[i];
      const ng = this._rgrad(ctx, `vorN:${i % 4}`, 0, 0, 1, 0, 0, 18, [
        0, '#ffffff', 0.4, i % 2 === 0 ? '#38bdf8' : '#c084fc', 1, 'rgba(0,0,0,0)',
      ]);
      ctx.save(); ctx.translate(nx, ny);
      ctx.fillStyle = ng;
      ctx.beginPath(); ctx.arc(0, 0, nr, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  /* ========================================================================
     9. ABSTRACT FORUM CONCEPT #4: 3-AXIS COMPOUND PENDULUM HARMONOGRAPH
     ======================================================================== */
  _drawHarmonograph(ctx, w, h, data) {
    this._offX = 0; this._offY = 0; this._scale = 1;
    ctx.fillStyle = '#05070d'; ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5, cy = h * 0.5;
    const rx = w * 0.36, ry = h * 0.38;
    const tL = data.timeL;
    const tR = data.timeR || tL;
    const ratioA = 2.0 + Math.round(data.bass * 3) * 0.5;
    const ratioB = 3.0 + Math.round(data.mid * 2) * 0.5;
    const phase = this._time * 0.55;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let rib = 0; rib < 3; rib++) {
      ctx.strokeStyle = rib === 0 ? 'rgba(56, 224, 255, 0.72)' : rib === 1 ? 'rgba(255, 190, 84, 0.56)' : 'rgba(244, 114, 182, 0.48)';
      ctx.lineWidth = 2.2 - rib * 0.4;
      ctx.beginPath();
      const steps = 380;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const theta = u * Math.PI * 6;
        const damp = Math.exp(-u * 0.55);
        const wModL = tL ? tL[((u * 511) | 0)] : 0;
        const wModR = tR ? tR[((u * 511) | 0)] : 0;
        const px = cx + damp * rx * (Math.sin(theta * ratioA + phase + rib * 0.25) * 0.7 + wModL * 0.42);
        const py = cy + damp * ry * (Math.sin(theta * ratioB + phase * 0.8 - rib * 0.22) * 0.7 + wModR * 0.42);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  /* ========================================================================
     10. ABSTRACT FORUM CONCEPT #5: CURL-NOISE STREAMLINE FLOW FIELD (720 SOA)
     ======================================================================== */
  _drawCurlFlowField(ctx, w, h, data) {
    this._offX = 0; this._offY = 0; this._scale = 1;
    const tCtx = this._ensureTrail(w, h, 'flow');
    const pal = CLS_FLOW_PALETTES[this.flowPalIdx % CLS_FLOW_PALETTES.length];

    // Gentle persistent ink trail decay
    tCtx.fillStyle = this.isLight ? 'rgba(241, 245, 249, 0.11)' : 'rgba(3, 5, 10, 0.08)';
    tCtx.fillRect(0, 0, w, h);

    const spec = data.specSmooth;
    const fArr = data.freqMain;
    const nBins = spec ? spec.length : fArr.length;
    const tShift = this._time * 0.42;
    const speed = (0.16 + data.bass * 0.34 + data.mid * 0.18) * this._dt;
    const f1 = 4.2 + data.bass * 2.4;
    const f2 = 7.6 + data.high * 3.1;

    tCtx.save();
    tCtx.globalCompositeOperation = this.isLight ? 'source-over' : 'lighter';
    for (let i = 0; i < this._flCount; i++) {
      let x = this._flX[i];
      let y = this._flY[i];
      this._flAge[i] += this._dt;

      // Analytical divergence-free 2D curl: (dPsi/dy, -dPsi/dx)
      const ox = x, oy = y;
      const vx = -f1 * Math.sin(f1 * x + tShift) * Math.sin(f1 * y - tShift * 0.8)
               + 0.55 * f2 * Math.sin(f2 * x - tShift) * Math.cos(f2 * y + tShift * 0.7);
      const vy = -f1 * Math.cos(f1 * x + tShift) * Math.cos(f1 * y - tShift * 0.8)
               - 0.55 * f2 * Math.cos(f2 * x - tShift) * Math.sin(f2 * y + tShift * 0.7);

      const mag = Math.hypot(vx, vy) + 1e-4;
      x += (vx / mag) * speed;
      y += (vy / mag) * speed * (w / Math.max(1, h));

      const bin = ((i / this._flCount) * (nBins * 0.42)) | 0;
      const amp = spec ? spec[bin] : fArr[bin] / 255;

      if (x < 0.01 || x > 0.99 || y < 0.01 || y > 0.99 || this._flAge[i] > 4.8) {
        this._flX[i] = ((i * 0.7548776662 + this._time * 0.137) % 0.92) + 0.04;
        this._flY[i] = ((i * 0.5698402910 + this._time * 0.089) % 0.92) + 0.04;
        this._flAge[i] = 0;
        continue;
      }

      tCtx.strokeStyle = i % 3 === 0 ? pal.c1 : i % 3 === 1 ? pal.c2 : pal.c3;
      tCtx.lineWidth = 1.1 + amp * 2.2;
      tCtx.globalAlpha = Math.min(0.9, 0.25 + amp * 0.65);
      tCtx.beginPath();
      tCtx.moveTo(ox * w, oy * h);
      tCtx.lineTo(x * w, y * h);
      tCtx.stroke();

      this._flX[i] = x;
      this._flY[i] = y;
    }
    tCtx.restore();

    ctx.drawImage(this._trailCanvas, 0, 0, w, h);

    // Top-left interactive palette pill
    this._addHit(18, 16, 198, 28, 'cycleFlowPal', 0);
    ctx.fillStyle = 'rgba(8, 12, 22, 0.78)';
    ctx.beginPath(); ctx.roundRect(18, 16, 198, 28, 14); ctx.fill();
    ctx.strokeStyle = pal.c1; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.font = '700 10px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
    ctx.fillText(`FLOW: ${pal.name} ▾`, 117, 34);
  }

  /* ========================================================================
     11. ABSTRACT FORUM CONCEPT #6: GIELIS SUPERFORMULA CYMATICS
     ======================================================================== */
  _drawSuperformula(ctx, w, h, data) {
    this._offX = 0; this._offY = 0; this._scale = 1;
    const pr = CLS_SUPER_PRESETS[this.superIdx % CLS_SUPER_PRESETS.length];
    ctx.fillStyle = this.isLight ? '#f1f5f9' : '#04060d';
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5, cy = h * 0.52;
    const baseR = Math.min(w, h) * 0.36;
    const spec = data.specSmooth;
    const fArr = data.freqMain;
    const nBins = spec ? spec.length : fArr.length;
    const tL = data.timeL;

    ctx.save();
    ctx.globalCompositeOperation = this.isLight ? 'source-over' : 'lighter';
    for (let s = 0; s < 8; s++) {
      const m = pr.m + (s % 2 === 0 ? 0 : 2) + Math.round(data.bass * 2);
      const n1 = pr.n1 + s * 0.12 + data.mid * 0.45;
      const n2 = pr.n2 + data.high * 0.4;
      const n3 = pr.n3 + s * 0.08;
      const rot = this._time * (s % 2 === 0 ? 0.35 : -0.28) + s * 0.25;
      const shellR = baseR * (0.28 + (s / 7) * 0.74) * (0.88 + data.bass * 0.24);

      ctx.strokeStyle = s % 3 === 0 ? pr.c1 : s % 3 === 1 ? pr.c2 : pr.c3;
      ctx.lineWidth = 2.0 - s * 0.12;
      ctx.globalAlpha = 0.85 - s * 0.07;
      ctx.beginPath();
      const steps = 220;
      for (let i = 0; i <= steps; i++) {
        const phi = (i / steps) * Math.PI * 2;
        const bin = Math.min(nBins - 1, Math.max(1, ((i / steps) * (nBins * 0.42)) | 0));
        const sp = spec ? spec[bin] : fArr[bin] / 255;
        const wv = tL ? tL[(i * 2) & 511] : 0;
        const t1 = Math.pow(Math.abs(Math.cos(m * phi * 0.25)), n2);
        const t2 = Math.pow(Math.abs(Math.sin(m * phi * 0.25)), n3);
        const sf = Math.pow(Math.max(1e-4, t1 + t2), -1 / Math.max(0.25, n1));
        const rr = shellR * Math.min(1.5, sf * 0.72) * (1 + sp * 0.26 + wv * 0.08);
        const px = cx + Math.cos(phi + rot) * rr;
        const py = cy + Math.sin(phi + rot) * rr;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();

    // Top-left interactive Superformula form switcher pill
    this._addHit(18, 16, 212, 28, 'cycleSuper', 0);
    ctx.fillStyle = 'rgba(8, 12, 22, 0.78)';
    ctx.beginPath(); ctx.roundRect(18, 16, 212, 28, 14); ctx.fill();
    ctx.strokeStyle = pr.c1; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.font = '700 10px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = '#f8fafc'; ctx.textAlign = 'center';
    ctx.fillText(`FORM: ${pr.name} ▾`, 124, 34);
  }
}
