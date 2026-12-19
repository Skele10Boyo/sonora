// Sonora — Alien: Isolation Cassette-Futurism CRT Terminal & Corporate Hardware Engine
// Zero-allocation HiDPI Canvas 2D terminals with embossed Seegson / Weyland-Yutani / Lorenz SysTech bezels,
// molded corporate emboss, phosphor CRT EQ charts with real glow spill, and genuine live WebAudio DSP controls.

const ALIEN_EQ_FREQS = [60, 230, 910, 3600, 12000];
const ALIEN_DEFAULT_QS = [0.7, 1.0, 1.1, 1.0, 0.7];
const ALIEN_MIN_LOG = Math.log10(24);
const ALIEN_SPAN_LOG = Math.log10(20000) - ALIEN_MIN_LOG;
const ALIEN_GRID_HZ = [30, 60, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const ALIEN_GRID_LBL = ['30', '60', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
const EQ_PRESET_CYCLE = ['flat', 'sonyClear', 'warm', 'vocal', 'sub'];
const SF_DISPLAY = {
  off: 'DIRECT',
  hall: 'CHAMBER',
  church: 'CORE CATHEDRAL',
  jazz: 'LOUNGE IR',
  stadium: 'DOCKING BAY',
  plate: 'BULKHEAD PLATE',
};

const FONT_CRT = '"JetBrains Mono", "SF Mono", "Cascadia Mono", "Consolas", ui-monospace, monospace';
const ALIEN_LAMP_LABELS = ['SIGNAL', 'BASS', 'AIR', 'LIMIT', 'RUN'];
const ALIEN_LAMP_COLS = ['#34ff8a', '#2dd4bf', '#7dd3fc', '#ff5a36', '#fbbf24'];
const FONT_STAMP = '"Inter", "Segoe UI", system-ui, sans-serif';

// Deterministic LCG so every generated texture is identical across sessions.
export function sonoraLcg(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

// Shared procedural material grain tile (192px, seamless-enough at low alpha). Generated once per
// material and cached as a pattern by each renderer — never touched per frame.
//   putty    — textured aged ABS with casting pits      polymer — mottled cast field shell
//   brushed  — directional brushed steel                hammered — hammered enamel / die-cast dimpling
//   bakelite — dense fine phenolic speckle
export function buildSonoraGrainTile(kind) {
  const S = 192;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d');
  const img = g.createImageData(S, S);
  const d = img.data;
  const seeds = { putty: 1979, brushed: 2122, polymer: 2137, hammered: 2077, bakelite: 1955 };
  const rnd = sonoraLcg(seeds[kind] || 2137);
  const row = new Float32Array(S);
  for (let y = 0; y < S; y++) row[y] = rnd();
  const L = kind === 'hammered' ? 20 : 4;
  const lat = new Float32Array((L + 1) * (L + 1));
  for (let i = 0; i < lat.length; i++) lat[i] = rnd();
  for (let i = 0; i <= L; i++) { lat[i * (L + 1) + L] = lat[i * (L + 1)]; lat[L * (L + 1) + i] = lat[i]; } // wrap edges
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const fx = (x / S) * L, fy = (y / S) * L;
      const ix = fx | 0, iy = fy | 0;
      let tx = fx - ix, ty = fy - iy;
      tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      const a = lat[iy * (L + 1) + ix], b = lat[iy * (L + 1) + ix + 1];
      const cc = lat[(iy + 1) * (L + 1) + ix], dd = lat[(iy + 1) * (L + 1) + ix + 1];
      const mott = (a * (1 - tx) + b * tx) * (1 - ty) + (cc * (1 - tx) + dd * tx) * ty;
      let v, maxA;
      if (kind === 'brushed') { v = row[y] * 0.62 + rnd() * 0.38; maxA = 0.10; }
      else if (kind === 'polymer') { v = mott * 0.45 + rnd() * 0.55; maxA = 0.13; }
      else if (kind === 'hammered') { v = 0.5 + (mott - 0.5) * 0.9 + (rnd() - 0.5) * 0.45; maxA = 0.055; }
      else if (kind === 'bakelite') { v = mott * 0.2 + rnd() * 0.8; maxA = 0.08; }
      else {
        v = mott * 0.30 + rnd() * 0.70; maxA = 0.11;
        if (rnd() > 0.9965) { v = 0; maxA = 0.42; }
      }
      v = v < 0 ? 0 : v > 1 ? 1 : v;
      const o = (y * S + x) * 4;
      const lum = v > 0.5 ? 255 : 0;
      d[o] = lum; d[o + 1] = lum; d[o + 2] = lum;
      d[o + 3] = Math.min(255, Math.abs(v - 0.5) * 2 * maxA * 255) | 0;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

import { ambientBackdrop } from './ambient-backdrop.js';

export class AlienDeckRenderer {
  constructor() {
    this._dt = 1 / 60;
    this._time = 0;
    this._offX = 0;
    this._offY = 0;
    this._scale = 1;
    this.isLight = false;
    this.hoverIdx = -1;
    this.dragHitIdx = -1;
    this.dragEqBand = -1;
    this.hoverEqBand = -1;
    this.dragLimiter = false;
    this.hoverLimiter = false;
    this.onAction = null;
    this.onEqDrag = null;
    this.onLimiterDrag = null;

    this.crtAmber = false;
    this.scanlineOffset = 0;
    this.eqPresetIdx = 0;
    this.volume = 0.85;
    this.limiterCeiling = -1.5;
    this._curEqGains = [0, 0, 0, 0, 0];
    this._curEqFreqs = ALIEN_EQ_FREQS;
    this._curEqQs = ALIEN_DEFAULT_QS;
    this._curSoundfield = 'off';
    this._curTape = 0;
    this._curSoothe = 0;
    this._eqRect = { x: 0, y: 0, w: 1, h: 1, zeroY: 0, dbScale: 1, limTop: 0, limSpan: 1 };

    // Pre-allocated hitboxes & phosphor smoothing buffers (strictly zero allocations per frame)
    this.hits = Array.from({ length: 64 }, () => ({
      x: 0, y: 0, w: 0, h: 0, action: '', param: 0, minX: 0, maxX: 0, minY: 0, maxY: 0,
    }));
    this.hitCount = 0;

    this.crtBins = new Float32Array(128);
    this.crtPeaks = new Float32Array(128);
    this.crtHz = new Float32Array(128);
    for (let i = 0; i < 128; i++) {
      this.crtHz[i] = Math.pow(10, ALIEN_MIN_LOG + (i / 127) * ALIEN_SPAN_LOG);
    }
    this.trackerSweep = 0;
    this.trackerBlips = new Float32Array(16); // [angle, radius, life, bandIdx] x 4
    this.tunerLockPhase = 0;
    this.reelRot = 0;
    this.ecgRing = new Float32Array(120);
    this.ecgIdx = 0;
    this._grads = new Map();
    this._gradDims = '';

    // Precomputed scanline pattern canvas (4px tall, tiled cheaply)
    this._scanPat = null;
    this._crtEnergy = 0;
    this._lamps = new Float32Array(5);
  }

  reset() {
    this.crtBins.fill(0);
    this.crtPeaks.fill(0);
    this.trackerBlips.fill(0);
    this.ecgRing.fill(0);
    this.ecgIdx = 0;
    this._crtEnergy = 0;
    this._lamps.fill(0);
    this.hitCount = 0;
    this.dragHitIdx = -1;
    this.hoverIdx = -1;
    this.dragEqBand = -1;
    this.hoverEqBand = -1;
    this.dragLimiter = false;
    this.hoverLimiter = false;
  }

  releaseCaches() {
    this._grads.clear();
    this._gradDims = '';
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

  _getScanPattern(ctx) {
    if (!this._scanPat) {
      const c = document.createElement('canvas');
      c.width = 4;
      c.height = 4;
      const sctx = c.getContext('2d');
      sctx.fillStyle = 'rgba(0,0,0,0)';
      sctx.fillRect(0, 0, 4, 4);
      sctx.fillStyle = 'rgba(0,0,0,0.34)';
      sctx.fillRect(0, 0, 4, 2);
      this._scanPat = ctx.createPattern(c, 'repeat');
    }
    return this._scanPat;
  }

  /* ---------------- Ambience, Material & Atmosphere (all cached; zero per-frame allocation) ---------------- */

  // Procedural surface grain tile (shared generator; one cached pattern per material).
  _grainPattern(ctx, kind) {
    if (!this._grainPats) this._grainPats = Object.create(null);
    let pat = this._grainPats[kind];
    if (!pat) {
      pat = ctx.createPattern(buildSonoraGrainTile(kind), 'repeat');
      this._grainPats[kind] = pat;
    }
    return pat;
  }

  _applyGrain(ctx, kind, x, y, w, h, r = 0) {
    const pat = this._grainPattern(ctx, kind);
    if (!pat) return;
    ctx.save();
    ctx.fillStyle = pat;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
    ctx.restore();
  }

  // Station corridor stage behind the hardware: wall panels, ribs, ceiling strip lights,
  // deck grating in perspective, volumetric haze & vignette — rendered once per size/tint.
  _drawStationBackdrop(ctx, w, h, tint = 'teal') {
    const key = `${w | 0}x${h | 0}:${tint}`;
    if (this._bdKey !== key || !this._bdCanvas) {
      const dpr = Math.max(1, Math.min(3, ctx.getTransform ? ctx.getTransform().a : 1));
      const c = this._bdCanvas || document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * dpr));
      c.height = Math.max(1, Math.round(h * dpr));
      const g = c.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const T = tint === 'amber'
        ? { top: '#1a120a', mid: '#0d0905', bot: '#050302', light: 'rgba(255, 196, 120,', haze: 'rgba(255, 170, 80,', rib: 'rgba(255, 210, 160,' }
        : tint === 'ivory'
          ? { top: '#16171a', mid: '#0b0c0e', bot: '#040405', light: 'rgba(236, 240, 255,', haze: 'rgba(210, 220, 240,', rib: 'rgba(230, 236, 255,' }
          : { top: '#0b1714', mid: '#060d0b', bot: '#020504', light: 'rgba(200, 255, 236,', haze: 'rgba(120, 220, 190,', rib: 'rgba(190, 255, 230,' };
      const bg = g.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, T.top); bg.addColorStop(0.55, T.mid); bg.addColorStop(1, T.bot);
      g.fillStyle = bg; g.fillRect(0, 0, w, h);

      // Wall panel seams & structural ribs
      const horizon = h * 0.70;
      g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 2;
      for (let y = h * 0.16; y < horizon; y += h * 0.135) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      g.strokeStyle = `${T.rib} 0.035)`; g.lineWidth = 1;
      for (let y = h * 0.16 + 2; y < horizon; y += h * 0.135) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      const ribStep = Math.max(120, w / 9);
      for (let x = ribStep * 0.5; x < w; x += ribStep) {
        const rg = g.createLinearGradient(x - 14, 0, x + 14, 0);
        rg.addColorStop(0, 'rgba(0,0,0,0)'); rg.addColorStop(0.35, 'rgba(0,0,0,0.42)');
        rg.addColorStop(0.55, `${T.rib} 0.05)`); rg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = rg; g.fillRect(x - 14, 0, 28, horizon);
      }

      // Deck grating in one-point perspective
      const vpX = w * 0.5;
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, horizon, w, h - horizon);
      g.strokeStyle = `${T.rib} 0.045)`; g.lineWidth = 1;
      for (let i = -14; i <= 14; i++) {
        g.beginPath(); g.moveTo(vpX + i * (w / 60), horizon); g.lineTo(vpX + i * (w / 7), h); g.stroke();
      }
      for (let k = 1; k <= 9; k++) {
        const y = horizon + (h - horizon) * Math.pow(k / 9, 1.9);
        g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
      }

      // Ceiling strip-light pools + volumetric falloff
      for (const fx of [0.18, 0.5, 0.82]) {
        const lx = w * fx;
        const pool = g.createRadialGradient(lx, 0, 4, lx, 0, h * 0.62);
        pool.addColorStop(0, `${T.light} 0.20)`); pool.addColorStop(0.35, `${T.haze} 0.06)`); pool.addColorStop(1, `${T.haze} 0)`);
        g.fillStyle = pool; g.fillRect(lx - h * 0.62, 0, h * 1.24, h * 0.62);
        g.fillStyle = `${T.light} 0.55)`;
        g.fillRect(lx - 46, 0, 92, 3);
      }
      const haze = g.createLinearGradient(0, horizon - h * 0.12, 0, horizon + h * 0.08);
      haze.addColorStop(0, `${T.haze} 0)`); haze.addColorStop(0.5, `${T.haze} 0.05)`); haze.addColorStop(1, `${T.haze} 0)`);
      g.fillStyle = haze; g.fillRect(0, horizon - h * 0.12, w, h * 0.2);

      // Vignette + grain
      const vg = g.createRadialGradient(w * 0.5, h * 0.48, Math.min(w, h) * 0.25, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.78)');
      g.fillStyle = vg; g.fillRect(0, 0, w, h);
      // Baked contact shadow beneath the hardware (decks share the 1080x560 reference layout)
      {
        const sc = Math.min((w - 28) / 1080, (h - 20) / 560, 1.48);
        const ox = Math.round((w - 1080 * sc) * 0.5), oy = Math.round((h - 560 * sc) * 0.5);
        g.save();
        g.shadowColor = 'rgba(0,0,0,0.82)'; g.shadowBlur = 44 * sc; g.shadowOffsetY = 20 * sc;
        g.fillStyle = '#000';
        g.beginPath(); g.roundRect(ox + 6, oy + 6, 1080 * sc - 12, 560 * sc - 12, 16 * sc); g.fill();
        g.restore();
      }
      const gp = this._grainPattern(g, 'polymer');
      if (gp) { g.globalAlpha = 0.6; g.fillStyle = gp; g.fillRect(0, 0, w, h); g.globalAlpha = 1; }

      this._bdCanvas = c;
      this._bdKey = key;
      this._bdLight = T.light;
    }
    ctx.drawImage(this._bdCanvas, 0, 0, w, h);
    if (ambientBackdrop.enabled) {
      ctx.save();
      ctx.globalAlpha = 0.36;
      ambientBackdrop.render(ctx, w, h, this._energy || 0, this._dt);
      ctx.restore();
    }

    // Drifting dust motes caught in the strip-light shafts (pre-allocated state)
    if (!this._moteX) {
      const rnd = sonoraLcg(426);
      this._moteX = new Float32Array(26); this._moteY = new Float32Array(26); this._moteS = new Float32Array(26);
      for (let i = 0; i < 26; i++) { this._moteX[i] = rnd(); this._moteY[i] = rnd(); this._moteS[i] = 0.3 + rnd() * 0.7; }
    }
    ctx.fillStyle = `${this._bdLight} 0.22)`;
    for (let i = 0; i < 26; i++) {
      this._moteY[i] = (this._moteY[i] + this._dt * 0.006 * this._moteS[i]) % 1;
      const mx = (this._moteX[i] + Math.sin(this._time * 0.21 + i * 1.7) * 0.012) * w;
      const my = this._moteY[i] * h * 0.72;
      const sz = 0.8 + this._moteS[i] * 1.3;
      ctx.fillRect(mx, my, sz, sz);
    }

    // Faulty ceiling tube: slow, irregular, purely ambient flicker (never audio-driven)
    const t = this._time;
    const flick = Math.sin(t * 0.37) > 0.93 ? (Math.sin(t * 47.0) > 0.2 ? 0.0 : 0.11) : 0.11;
    const fx = w * 0.82;
    const fl = this._rgrad(ctx, `bdFlick:${w | 0}:${h | 0}`, fx, 0, 2, fx, 0, h * 0.4, [
      0, `${this._bdLight} 1)`, 1, `${this._bdLight} 0)`,
    ]);
    ctx.globalAlpha = flick;
    ctx.fillStyle = fl;
    ctx.fillRect(fx - h * 0.4, 0, h * 0.8, h * 0.4);
    ctx.globalAlpha = 1;
  }

  // Cast perforated speaker / vent grille (hole pattern generated once).
  _drawSpeakerGrille(ctx, x, y, w, h, dark = false) {
    if (!this._holePat) {
      const c = document.createElement('canvas');
      c.width = 7; c.height = 7;
      const g = c.getContext('2d');
      g.fillStyle = 'rgba(0,0,0,0.78)';
      g.beginPath(); g.arc(3.5, 3.5, 1.55, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.fillRect(2.4, 5.1, 2.2, 0.8);
      this._holePat = ctx.createPattern(c, 'repeat');
    }
    ctx.save();
    ctx.fillStyle = dark ? 'rgba(0,0,0,0.38)' : 'rgba(40,36,28,0.22)';
    ctx.beginPath(); ctx.roundRect(x - 3, y - 3, w + 6, h + 6, 5); ctx.fill();
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(x - 2.5, y - 2.5, w + 5, h + 5, 5); ctx.stroke();
    ctx.translate(x, y);
    ctx.fillStyle = this._holePat;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // Row of tungsten indicator lamps driven by REAL engine state (go dark in silence).
  _drawLampRow(ctx, x, y, labels, states, colors, dark = true) {
    ctx.save();
    ctx.font = `700 6.8px ${FONT_CRT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < labels.length; i++) {
      const cx = x + i * 46;
      const on = states[i];
      const col = colors[i % colors.length];
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.beginPath(); ctx.arc(cx, y, 6.4, 0, Math.PI * 2); ctx.fill();
      if (on > 0.01) {
        ctx.globalAlpha = Math.min(1, on) * 0.35;
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(cx, y, 12, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 0.35 + Math.min(1, on) * 0.65;
      } else {
        ctx.globalAlpha = 0.22;
      }
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(cx, y, 4.6, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = on > 0.01 ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.12)';
      ctx.beginPath(); ctx.arc(cx - 1.4, y - 1.6, 1.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = dark ? 'rgba(220, 228, 220, 0.62)' : 'rgba(40, 36, 28, 0.78)';
      ctx.fillText(labels[i], cx, y + 14);
    }
    ctx.restore();
  }

  _updateLamps(data) {
    const L = this._lamps;
    L[0] = this._crtEnergy > 0.004 ? Math.min(1, 0.35 + this._crtEnergy * 2) : 0;
    L[1] = data.dbfb ? 1 : 0;
    L[2] = data.dsee ? 1 : 0;
    L[3] = (data.gainReduction || 0) < -0.25 ? 1 : 0;
    L[4] = this._isPlaying ? 1 : 0;
    return L;
  }

  _toX(px) { return (px - this._offX) / (this._scale || 1); }
  _toY(py) { return (py - this._offY) / (this._scale || 1); }

  _addHit(x, y, w, h, action, param = 0, minX = 0, maxX = 0, minY = 0, maxY = 0) {
    if (this.hitCount >= this.hits.length) return -1;
    const idx = this.hitCount++;
    const s = this.hits[idx];
    s.x = x; s.y = y; s.w = w; s.h = h;
    s.action = action; s.param = param;
    s.minX = minX; s.maxX = maxX; s.minY = minY; s.maxY = maxY;
    return idx;
  }

  _findHit(dx, dy) {
    for (let i = this.hitCount - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (dx >= h.x && dx <= h.x + h.w && dy >= h.y && dy <= h.y + h.h) return i;
    }
    return -1;
  }

  _findEqBand(dx, dy) {
    if (this.showEqLine === false) return -1;
    const r = this._eqRect;
    if (dx < r.x - 16 || dx > r.x + r.w + 16 || dy < r.y - 16 || dy > r.y + r.h + 16) return -1;
    let best = -1, bestD2 = 20 * 20;
    for (let i = 0; i < 5; i++) {
      const f0 = this._curEqFreqs[i] || ALIEN_EQ_FREQS[i];
      const g = this._curEqGains[i] || 0;
      const nx = r.x + ((Math.log10(f0) - ALIEN_MIN_LOG) / ALIEN_SPAN_LOG) * r.w;
      const ny = r.zeroY - g * r.dbScale;
      const d2 = (dx - nx) * (dx - nx) + (dy - ny) * (dy - ny);
      if (d2 < bestD2) { bestD2 = d2; best = i; }
    }
    return best;
  }

  findEqBandAt(px, py) {
    return this._findEqBand(this._toX(px), this._toY(py));
  }

  _limiterY() {
    const r = this._eqRect;
    const ceil = Math.max(-36, Math.min(0, this.limiterCeiling));
    return r.limTop + (-ceil / 36) * r.limSpan;
  }

  _updateEqDrag(dx, dy) {
    if (this.dragEqBand < 0) return;
    const r = this._eqRect;
    const uX = Math.max(0.01, Math.min(0.99, (dx - r.x) / Math.max(1, r.w)));
    const hz = Math.round(Math.pow(10, ALIEN_MIN_LOG + uX * ALIEN_SPAN_LOG));
    const db = Math.round(Math.max(-12, Math.min(12, (r.zeroY - dy) / Math.max(0.1, r.dbScale))) * 2) / 2;
    this.onEqDrag?.(this.dragEqBand, db, hz, null);
  }

  _updateLimDrag(dy) {
    const r = this._eqRect;
    const u = Math.max(0, Math.min(1, (dy - r.limTop) / Math.max(1, r.limSpan)));
    const db = Math.round((-u * 36) * 2) / 2;
    this.onLimiterDrag?.(db);
  }

  handlePointerMove(px, py) {
    const dx = this._toX(px);
    const dy = this._toY(py);
    if (this.dragLimiter) {
      this._updateLimDrag(dy);
      return true;
    }
    if (this.dragEqBand >= 0) {
      this._updateEqDrag(dx, dy);
      return true;
    }
    if (this.dragHitIdx >= 0 && this.dragHitIdx < this.hitCount) {
      const h = this.hits[this.dragHitIdx];
      if (h.action === 'volSlider') {
        const u = Math.max(0, Math.min(1, (dx - h.minX) / Math.max(1, h.maxX - h.minX)));
        this.onAction?.('setVolume', u);
        return true;
      }
      if (h.action === 'tapeSlider') {
        const u = Math.max(0, Math.min(0.85, ((dx - h.minX) / Math.max(1, h.maxX - h.minX)) * 0.85));
        this.onAction?.('setTapeDrive', u);
        return true;
      }
    }
    this.hoverEqBand = this._findEqBand(dx, dy);
    if (this.hoverEqBand >= 0) {
      this.hoverIdx = -1;
      this.hoverLimiter = false;
      return true;
    }
    const r = this._eqRect;
    const ly = this._limiterY();
    this.hoverLimiter = dx >= r.x && dx <= r.x + r.w && Math.abs(dy - ly) <= 8;
    if (this.hoverLimiter) {
      this.hoverIdx = -1;
      return true;
    }
    this.hoverIdx = this._findHit(dx, dy);
    return this.hoverIdx >= 0;
  }

  handlePointerDown(px, py, shiftKey = false) {
    const dx = this._toX(px);
    const dy = this._toY(py);
    const eqHit = this._findEqBand(dx, dy);
    if (eqHit >= 0) {
      this.dragEqBand = eqHit;
      this._updateEqDrag(dx, dy);
      return true;
    }
    const r = this._eqRect;
    const ly = this._limiterY();
    if (!shiftKey && dx >= r.x && dx <= r.x + r.w && Math.abs(dy - ly) <= 9) {
      this.dragLimiter = true;
      this._updateLimDrag(dy);
      return true;
    }
    if (shiftKey && dx >= r.x && dx <= r.x + r.w && dy >= r.y && dy <= r.y + r.h) {
      const uX = Math.max(0.01, Math.min(0.99, (dx - r.x) / Math.max(1, r.w)));
      const targetHz = Math.pow(10, ALIEN_MIN_LOG + uX * ALIEN_SPAN_LOG);
      let nearest = 0, bestOct = 99;
      for (let i = 0; i < 5; i++) {
        const oct = Math.abs(Math.log2(targetHz / (this._curEqFreqs[i] || ALIEN_EQ_FREQS[i])));
        if (oct < bestOct) { bestOct = oct; nearest = i; }
      }
      this.dragEqBand = nearest;
      this._updateEqDrag(dx, dy);
      return true;
    }

    const idx = this._findHit(dx, dy);
    if (idx < 0) return false;
    const h = this.hits[idx];
    if (h.action === 'volSlider' || h.action === 'tapeSlider') {
      this.dragHitIdx = idx;
      this.handlePointerMove(px, py);
      return true;
    }
    if (h.action === 'togglePhosphor') {
      this.crtAmber = !this.crtAmber;
      this.onAction?.('toast', this.crtAmber ? 'CRT Phosphor: P3 Amber Maintenance' : 'CRT Phosphor: P31 Emerald CRT');
      return true;
    }
    if (h.action === 'cycleEqPreset') {
      this.eqPresetIdx = (this.eqPresetIdx + 1) % EQ_PRESET_CYCLE.length;
      this.onAction?.('eqPreset', EQ_PRESET_CYCLE[this.eqPresetIdx]);
      return true;
    }
    if (h.action === 'cycleSpace') {
      const list = ['off', 'hall', 'church', 'plate', 'jazz'];
      const nxt = list[(list.indexOf(this._curSoundfield) + 1) % list.length];
      this.onAction?.('setSoundfield', nxt);
      return true;
    }
    if (h.action === 'toggleSoothe') {
      const next = this._curSoothe > 0.05 ? 0 : 0.55;
      this.onAction?.('setSootheDepth', next);
      this.onAction?.('toast', next > 0 ? 'De-Harsh Suppressor: ACTIVE' : 'De-Harsh Suppressor: BYPASS');
      return true;
    }
    this.onAction?.(h.action, h.param);
    return true;
  }

  handlePointerUp() {
    this.dragHitIdx = -1;
    this.dragEqBand = -1;
    this.dragLimiter = false;
  }

  handleDoubleClick(px, py) {
    const dx = this._toX(px);
    const dy = this._toY(py);
    const eqHit = this._findEqBand(dx, dy);
    if (eqHit >= 0) {
      this.onEqDrag?.(eqHit, 0, ALIEN_EQ_FREQS[eqHit], ALIEN_DEFAULT_QS[eqHit]);
      return true;
    }
    return false;
  }

  handleWheel(px, py, deltaY) {
    const dx = this._toX(px);
    const dy = this._toY(py);
    const eqHit = this.dragEqBand >= 0 ? this.dragEqBand : this._findEqBand(dx, dy);
    if (eqHit < 0) return false;
    const curQ = this._curEqQs[eqHit] || 1.0;
    const nextQ = Math.max(0.3, Math.min(10.0, Math.round((curQ * (deltaY < 0 ? 1.14 : 0.88)) * 100) / 100));
    this.onEqDrag?.(eqHit, null, null, nextQ);
    return true;
  }

  /* ---------------- Signature Corporate Branding & Emboss Primitives ---------------- */
  _drawVentSlots(ctx, x, y, w, count, gap = 8) {
    for (let i = 0; i < count; i++) {
      const sy = y + i * gap;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
      ctx.beginPath(); ctx.roundRect(x, sy, w, 3.2, 1.6); ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.fillRect(x + 1, sy + 3.2, w - 2, 1);
    }
  }

  _drawScrew(ctx, x, y, r = 4.2) {
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath(); ctx.arc(x, y, r + 1.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = this._lgrad(ctx, `scr:${x}:${y}:${r}`, x - r, y - r, x + r, y + r, [0, '#9ba3ad', 1, '#394149']);
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#1b1f24'; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(x - r * 0.55, y - r * 0.3); ctx.lineTo(x + r * 0.55, y + r * 0.3); ctx.stroke();
  }

  // Molded into plastic bezel — Seegson double-ring crest + wide-tracked engraved logo
  _drawEmbossedSeegson(ctx, x, y, darkPlastic = false) {
    ctx.save();
    const hi = darkPlastic ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.58)';
    const lo = darkPlastic ? 'rgba(0,0,0,0.85)' : 'rgba(42,38,30,0.58)';
    const fill = darkPlastic ? '#3b4248' : '#857f71';

    // Twin interlocking crescent mark
    for (const [ox, oy, c] of [[-0.6, -0.6, lo], [0.6, 0.6, hi], [0, 0, fill]]) {
      ctx.strokeStyle = c;
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.arc(x + ox, y + oy, 10, 0.4, Math.PI * 2 - 0.4); ctx.stroke();
      ctx.beginPath(); ctx.arc(x + ox + 5, y + oy, 5, Math.PI * 0.65, Math.PI * 2.35); ctx.stroke();
    }

    ctx.font = `800 13px ${FONT_STAMP}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = lo;
    ctx.fillText('SEEGSON', x + 19 - 0.7, y - 0.7);
    ctx.fillStyle = hi;
    ctx.fillText('SEEGSON', x + 19 + 0.7, y + 0.7);
    ctx.fillStyle = fill;
    ctx.fillText('SEEGSON', x + 19, y);
    ctx.restore();
  }

  // Etched brushed-brass & slate Weyland-Yutani Corp wing emblem ("Building Better Worlds")
  _drawWeylandYutaniPlaque(ctx, cx, y) {
    ctx.save();
    ctx.fillStyle = '#0c0e11';
    ctx.beginPath(); ctx.roundRect(cx - 122, y - 14, 244, 28, 3); ctx.fill();
    ctx.strokeStyle = '#c89b3c';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - 120.5, y - 12.5, 241, 25);

    // Stylized twin-wing corporate W-Y emblem
    const wx = cx - 94, wy = y;
    ctx.fillStyle = '#e5c158';
    ctx.beginPath();
    ctx.moveTo(wx - 16, wy - 7); ctx.lineTo(wx - 4, wy - 7); ctx.lineTo(wx - 1, wy); ctx.lineTo(wx - 6, wy + 7); ctx.lineTo(wx - 12, wy + 7);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(wx + 16, wy - 7); ctx.lineTo(wx + 4, wy - 7); ctx.lineTo(wx + 1, wy); ctx.lineTo(wx + 6, wy + 7); ctx.lineTo(wx + 12, wy + 7);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(wx, wy - 8); ctx.lineTo(wx + 4.2, wy + 1); ctx.lineTo(wx, wy + 8); ctx.lineTo(wx - 4.2, wy + 1); ctx.closePath(); ctx.fill();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f8e6b4';
    ctx.font = `800 9.5px ${FONT_STAMP}`;
    ctx.fillText('WEYLAND-YUTANI CORP', cx - 72, y - 4);
    ctx.fillStyle = '#9aa4b0';
    ctx.font = `600 7.2px ${FONT_CRT}`;
    ctx.fillText('BUILDING BETTER WORLDS', cx - 72, y + 5.5);
    ctx.restore();
  }

  // Stylized Lorenz SysTech architectural spire logo
  _drawLorenzBadge(ctx, x, y) {
    ctx.save();
    ctx.fillStyle = '#1b201d';
    ctx.strokeStyle = '#6c796e';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(x, y, 168, 26, 3); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#d9b44a';
    ctx.beginPath(); ctx.moveTo(x + 14, y + 20); ctx.lineTo(x + 21, y + 6); ctx.lineTo(x + 28, y + 20); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#262f28';
    ctx.beginPath(); ctx.moveTo(x + 18, y + 20); ctx.lineTo(x + 21, y + 12); ctx.lineTo(x + 24, y + 20); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#dce4dc';
    ctx.font = `800 9.2px ${FONT_STAMP}`;
    ctx.textAlign = 'left';
    ctx.fillText('LORENZ SYSTECH', x + 36, y + 11.5);
    ctx.fillStyle = '#8fa493';
    ctx.font = `600 7px ${FONT_CRT}`;
    ctx.fillText('SEVASTOPOL DEV // KG-348', x + 36, y + 20.5);
    ctx.restore();
  }

  _drawChicletKey(ctx, x, y, w, h, label, opts = {}) {
    const idx = opts.action ? this._addHit(x, y, w, h, opts.action, opts.param || 0) : -1;
    const hovered = idx >= 0 && this.hoverIdx === idx;
    const lit = !!opts.lit;
    const palette = opts.palette || 'olive'; // 'olive' | 'orange' | 'teal' | 'cream'

    ctx.save();
    // Recessed key well
    ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
    ctx.beginPath(); ctx.roundRect(x - 1.5, y - 1.5, w + 3, h + 4, 5); ctx.fill();

    let topC = '#5d6359', botC = '#3f443c', txtC = '#e6ebd9';
    if (palette === 'orange') { topC = '#ea7b2f'; botC = '#b84c0e'; txtC = '#fff7ed'; }
    else if (palette === 'teal') { topC = '#119970'; botC = '#0a5e44'; txtC = '#ecfdf5'; }
    else if (palette === 'cream') { topC = '#d8d2c3'; botC = '#a7a091'; txtC = '#21241f'; }
    else if (palette === 'amber') { topC = '#d98f2b'; botC = '#965c12'; txtC = '#fffbeb'; }

    ctx.fillStyle = this._lgrad(ctx, `ck:${palette}:${x}:${y}:${h}`, x, y, x, y + h, [0, topC, 1, botC]);
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 4); ctx.fill();
    // Molded keycap top sheen
    ctx.fillStyle = 'rgba(255,255,255,0.13)';
    ctx.beginPath(); ctx.roundRect(x + 2, y + 1.5, w - 4, h * 0.38, 3); ctx.fill();

    ctx.strokeStyle = lit ? '#4ade80' : hovered ? '#fbbf24' : 'rgba(255,255,255,0.28)';
    ctx.lineWidth = lit ? 1.5 : 1;
    ctx.stroke();

    // Inset top LED indicator dot
    const ledCol = lit ? (opts.led || '#22ff88') : 'rgba(0,0,0,0.45)';
    ctx.fillStyle = ledCol;
    ctx.beginPath(); ctx.arc(x + 8, y + 7.5, 2.5, 0, Math.PI * 2); ctx.fill();
    if (lit) {
      ctx.fillStyle = 'rgba(34, 255, 136, 0.30)';
      ctx.beginPath(); ctx.arc(x + 8, y + 7.5, 6, 0, Math.PI * 2); ctx.fill();
    }

    ctx.font = `700 ${opts.fontSize || 8.5}px ${FONT_CRT}`;
    ctx.fillStyle = txtC;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w * 0.5 + 3, y + h * 0.56, w - 12);
    ctx.restore();
  }

  /* ========================================================================
     SHARED LIVE CRT PHOSPHOR 5-BAND PARAMETRIC EQ + RTA + LIMITER DISPLAY
     ======================================================================== */
  _drawPhosphorEqCrt(ctx, rx, ry, rw, rh, data, theme) {
    // theme: 'green' | 'amber' | 'seegson' | 'wutani'
    const isAmb = theme === 'amber';
    const isSeeg = theme === 'seegson';
    const priCol = isAmb ? '#ffaa22' : isSeeg ? '#10f58c' : '#32ff6a';
    const secCol = isAmb ? '#ffd878' : isSeeg ? '#7affc4' : '#9effb8';
    const warnCol = '#ff4d2e';
    const bgDark = isAmb ? '#0d0701' : '#020c05';
    const gridCol = isAmb ? 'rgba(255, 170, 34, 0.14)' : 'rgba(40, 255, 120, 0.14)';

    // Phosphor light spilling onto the surrounding chassis. A powered CRT always emits a faint idle
    // glow; the music-driven part uses last frame's monotonic-decaying bin energy, so it can only fade in silence.
    {
      const spillRGB = isAmb ? 'rgba(255, 150, 30,' : 'rgba(30, 255, 130,';
      const cx = rx + rw * 0.5, cy = ry + rh * 0.5;
      const sp = this._rgrad(ctx, `crtSpill:${theme}:${rx}:${ry}:${rw}x${rh}`, cx, cy, Math.min(rw, rh) * 0.42, cx, cy, Math.max(rw, rh) * 0.66, [
        0, `${spillRGB} 0.55)`, 0.45, `${spillRGB} 0.16)`, 1, `${spillRGB} 0)`,
      ]);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.07 + Math.min(1, this._crtEnergy || 0) * 0.20;
      ctx.fillStyle = sp;
      ctx.fillRect(rx - 70, ry - 60, rw + 140, rh + 120);
      ctx.restore();

      // Recessed glass bezel: shadowed upper lip, light-catching lower lip
      const lip = this._lgrad(ctx, `crtLip:${rx}:${ry}:${rh}`, 0, ry - 7, 0, ry + rh + 7, [
        0, 'rgba(0,0,0,0.70)', 0.5, 'rgba(0,0,0,0.38)', 1, 'rgba(255,255,255,0.20)',
      ]);
      ctx.strokeStyle = lip;
      ctx.lineWidth = 7;
      ctx.beginPath(); ctx.roundRect(rx - 3.5, ry - 3.5, rw + 7, rh + 7, 15); ctx.stroke();
    }

    // Curved CRT cavity shadow + slight barrel bezel
    ctx.save();
    ctx.fillStyle = bgDark;
    ctx.beginPath(); ctx.roundRect(rx, ry, rw, rh, 12); ctx.fill();
    ctx.beginPath(); ctx.roundRect(rx + 2, ry + 2, rw - 4, rh - 4, 10); ctx.clip();

    const crtGlow = this._rgrad(ctx, `crtG:${theme}:${rw}x${rh}`, rx + rw * 0.5, ry + rh * 0.5, 12, rx + rw * 0.5, ry + rh * 0.5, rw * 0.72, [
      0, isAmb ? 'rgba(255, 150, 20, 0.14)' : 'rgba(16, 210, 100, 0.13)',
      0.7, 'rgba(0,0,0,0)',
      1, 'rgba(0,0,0,0.52)',
    ]);
    ctx.fillStyle = crtGlow;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(rx + 4, ry + 4, rw - 8, rh - 8, 9); ctx.stroke();

    const pL = rx + 36, pR = rx + rw - 34, pT = ry + 26, pB = ry + rh - 24;
    const pW = pR - pL, pH = pB - pT;
    const zeroY = pT + pH * 0.50;
    const dbScale = (pH * 0.40) / 12;
    const limTop = pT + 6;
    const limSpan = Math.max(40, pH - 12);

    this._eqRect.x = pL;
    this._eqRect.y = pT;
    this._eqRect.w = pW;
    this._eqRect.h = pH;
    this._eqRect.zeroY = zeroY;
    this._eqRect.dbScale = dbScale;
    this._eqRect.limTop = limTop;
    this._eqRect.limSpan = limSpan;

    // Phosphor Graticule Grid
    ctx.strokeStyle = gridCol;
    ctx.lineWidth = 1;
    ctx.font = `600 8px ${FONT_CRT}`;
    ctx.fillStyle = priCol;
    ctx.textAlign = 'center';
    ctx.beginPath();
    for (let i = 0; i < ALIEN_GRID_HZ.length; i++) {
      const gx = pL + ((Math.log10(ALIEN_GRID_HZ[i]) - ALIEN_MIN_LOG) / ALIEN_SPAN_LOG) * pW;
      ctx.moveTo(gx, pT); ctx.lineTo(gx, pB);
      ctx.fillText(ALIEN_GRID_LBL[i], gx, pB + 11);
    }
    for (const db of [12, 6, 0, -6, -12]) {
      const gy = zeroY - db * dbScale;
      ctx.moveTo(pL, gy); ctx.lineTo(pR, gy);
    }
    ctx.stroke();

    // Right dB labels & Left dBFS ticks
    ctx.textAlign = 'left';
    for (const db of [12, 0, -12]) {
      ctx.fillText(`${db > 0 ? '+' : ''}${db}`, pR + 5, zeroY - db * dbScale + 3);
    }
    ctx.textAlign = 'right';
    ctx.fillText('dB', pR + 24, pT - 6);

    // Highlight 0 dB center crosshair
    ctx.strokeStyle = isAmb ? 'rgba(255, 200, 90, 0.35)' : 'rgba(100, 255, 160, 0.32)';
    ctx.beginPath(); ctx.moveTo(pL, zeroY); ctx.lineTo(pR, zeroY); ctx.stroke();

    // Live 128-bin FFT Spectrum Bars & Vector Envelope inside CRT
    const sFloat = data.specSmooth;
    const f = data.freqMain;
    const nBins = sFloat ? sFloat.length : f.length;
    const binHz = ((data.sampleRate || 48000) * 0.5) / nBins;
    const attA = 1 - Math.exp(-this._dt * 34);
    const relA = 1 - Math.exp(-this._dt * 26);
    const pkDecay = 0.95 * this._dt;
    const plotH = pH - 6;

    let energy = 0, anyPeak = false, anyBin = false;
    for (let i = 0; i < 128; i++) {
      const bin = Math.min(nBins - 1, Math.max(1, (this.crtHz[i] / binHz) | 0));
      const raw = sFloat ? sFloat[bin] : f[bin] / 255;
      let sm = this.crtBins[i] + (raw - this.crtBins[i]) * (raw > this.crtBins[i] ? attA : relA);
      if (sm < 0.002) sm = 0;
      this.crtBins[i] = sm;
      let pk = Math.max(sm, this.crtPeaks[i] - pkDecay);
      if (pk < 0.002) pk = 0;
      this.crtPeaks[i] = pk;
      energy += sm;
      if (sm > 0) anyBin = true;
      if (pk > 0.004) anyPeak = true;
    }
    this._crtEnergy = Math.min(1, (energy / 128) * 2.6);

    if (anyBin) {
      ctx.fillStyle = isAmb ? 'rgba(255, 165, 32, 0.22)' : 'rgba(24, 240, 120, 0.20)';
      ctx.beginPath();
      ctx.moveTo(pL, pB);
      for (let i = 0; i < 128; i++) {
        ctx.lineTo(pL + (i / 127) * pW, pB - Math.min(0.95, this.crtBins[i] * 1.05) * plotH);
      }
      ctx.lineTo(pR, pB);
      ctx.closePath();
      ctx.fill();

      // Phosphor bloom: wide soft pass + crisp beam pass along the spectrum envelope
      ctx.beginPath();
      for (let i = 0; i < 128; i++) {
        const sx = pL + (i / 127) * pW;
        const sy = pB - Math.min(0.95, this.crtBins[i] * 1.05) * plotH;
        if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      }
      ctx.strokeStyle = isAmb ? 'rgba(255, 170, 40, 0.16)' : 'rgba(40, 255, 130, 0.15)';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = priCol;
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }

    // Crisp phosphor peak-hold trace (hidden once every peak has fallen to zero)
    if (anyPeak) {
      ctx.beginPath();
      for (let i = 0; i < 128; i++) {
        const sx = pL + (i / 127) * pW;
        const sy = pB - Math.min(0.96, this.crtPeaks[i] * 1.05) * plotH;
        if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      }
      ctx.strokeStyle = isAmb ? 'rgba(255, 210, 110, 0.45)' : 'rgba(130, 255, 175, 0.42)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }

    // Live 5-Band Parametric EQ Curve, Limiter Ceiling & 5 Draggable CRT Nodes (obeys EQ-Line toggle)
    if (this.showEqLine !== false) {
      ctx.beginPath();
      for (let i = 0; i < 128; i++) {
        const hz = this.crtHz[i];
        let totalDb = 0;
        if (data.dbfb) totalDb += 5.5 * Math.exp(-Math.pow(Math.log2(hz / 58), 2) * 1.3);
        if (data.dsee && hz > 5000) totalDb += 3.8 / (1 + Math.exp(-Math.log2(hz / 10500) * 2.4));
        for (let b = 0; b < 5; b++) {
          const g = this._curEqGains[b] || 0;
          if (Math.abs(g) < 0.05) continue;
          const f0 = this._curEqFreqs[b] || ALIEN_EQ_FREQS[b];
          const qBase = this._curEqQs[b] || 1.0;
          const oct = Math.log2(hz / f0);
          if (b === 0) totalDb += g / (1 + Math.exp(oct * (1.8 + qBase * 0.6)));
          else if (b === 4) totalDb += g / (1 + Math.exp(-oct * (1.8 + qBase * 0.6)));
          else totalDb += g * Math.exp(-(oct * oct) * (1.25 * qBase * qBase));
        }
        const x = pL + (i / 127) * pW;
        const y = Math.max(pT + 4, Math.min(pB - 4, zeroY - totalDb * dbScale));
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = secCol;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      // Dynamic Soothe attenuation curve overlay
      if (this._curSoothe > 0.01 && data.sootheReduction && data.sootheFreqs) {
        ctx.beginPath();
        ctx.moveTo(pL, zeroY);
        for (let i = 0; i < 128; i += 2) {
          const hz = this.crtHz[i];
          let dip = 0;
          for (let b = 0; b < 3; b++) {
            if (data.sootheReduction[b] < -0.04) {
              const oct = Math.log2(hz / data.sootheFreqs[b]);
              dip += data.sootheReduction[b] * Math.exp(-(oct * oct) * 11.5);
            }
          }
          ctx.lineTo(pL + (i / 127) * pW, zeroY - dip * dbScale);
        }
        ctx.strokeStyle = warnCol;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      // Draggable Horizontal Brickwall Limiter Ceiling Line
      const limY = this._limiterY();
      const gr = data.gainReduction || 0;
      const limHot = this.dragLimiter || this.hoverLimiter || gr < -0.25;
      ctx.strokeStyle = gr < -0.35 ? warnCol : limHot ? '#ff9944' : 'rgba(240, 120, 38, 0.62)';
      ctx.lineWidth = limHot ? 1.8 : 1.1;
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(pL, limY); ctx.lineTo(pR, limY); ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = `700 8px ${FONT_CRT}`;
      ctx.fillStyle = gr < -0.25 ? warnCol : '#f07826';
      ctx.textAlign = 'right';
      ctx.fillText(
        gr < -0.15 ? `LIM ${this.limiterCeiling.toFixed(1)}dB GR:${gr.toFixed(1)}` : `LIMIT ${this.limiterCeiling.toFixed(1)}dB ↕`,
        pR - 4,
        Math.max(pT + 10, limY - 5)
      );

      // 5 Draggable CRT Phosphor Parametric Nodes
      const hotB = this.dragEqBand >= 0 ? this.dragEqBand : this.hoverEqBand;
      for (let b = 0; b < 5; b++) {
        const f0 = this._curEqFreqs[b] || ALIEN_EQ_FREQS[b];
        const g = this._curEqGains[b] || 0;
        const nx = pL + ((Math.log10(f0) - ALIEN_MIN_LOG) / ALIEN_SPAN_LOG) * pW;
        const ny = Math.max(pT + 6, Math.min(pB - 6, zeroY - g * dbScale));
        const hot = b === hotB;
        if (hot) {
          ctx.strokeStyle = warnCol;
          ctx.lineWidth = 1.3;
          ctx.strokeRect(nx - 9, ny - 9, 18, 18);
        }
        ctx.fillStyle = hot ? '#ffffff' : priCol;
        ctx.fillRect(nx - 4.5, ny - 4.5, 9, 9);
        ctx.strokeStyle = bgDark;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(nx - 4.5, ny - 4.5, 9, 9);
        ctx.font = `700 7.5px ${FONT_CRT}`;
        ctx.fillStyle = secCol;
        ctx.textAlign = 'center';
        ctx.fillText(String(b + 1), nx, ny - 9);
      }

      if (hotB >= 0) {
        const f0 = this._curEqFreqs[hotB] || ALIEN_EQ_FREQS[hotB];
        const g = this._curEqGains[hotB] || 0;
        const qVal = this._curEqQs[hotB] || 1.0;
        const fStr = f0 >= 1000 ? `${(f0 / 1000).toFixed(2)}k` : `${Math.round(f0)}Hz`;
        ctx.fillStyle = bgDark;
        ctx.fillRect(pL + 4, pT + 3, 210, 15);
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 8.5px ${FONT_CRT}`;
        ctx.textAlign = 'left';
        ctx.fillText(`BAND ${hotB + 1} [${fStr}] ${g > 0 ? '+' : ''}${g.toFixed(1)}dB Q:${qVal.toFixed(2)}`, pL + 8, pT + 13.5);
      }
    }

    // Subtle CRT Scanlines & Corner Glass Glare
    const pat = this._getScanPattern(ctx);
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(rx, ry, rw, rh);
    }
    const glare = this._lgrad(ctx, `crtGlare:${rw}`, rx, ry, rx + rw * 0.45, ry + rh * 0.45, [
      0, 'rgba(255,255,255,0.08)', 0.55, 'rgba(255,255,255,0.01)', 1, 'rgba(255,255,255,0)',
    ]);
    ctx.fillStyle = glare;
    ctx.fillRect(rx, ry, rw, rh);
    // Convex glass: soft edge reflection hugging the tube curvature
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 9;
    ctx.beginPath(); ctx.roundRect(rx + 9, ry + 8, rw - 18, rh - 16, 18); ctx.stroke();
    ctx.restore();

    // Recessed CRT plastic bezel lip
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.roundRect(rx, ry, rw, rh, 12); ctx.stroke();
  }

  /* ---------------- Master Render Router ---------------- */
  render(ctx, w, h, mode, data, eqGains, eqFreqs, eqQs, trackTitle, volume = 0.85, dt = 0.01667, isPlaying = false) {
    this.hitCount = 0;
    this.volume = volume;
    this.limiterCeiling = data.limiterCeiling ?? -1.5;
    this._dt = dt > 0.0005 && dt < 0.1 ? dt : 0.01667;
    this._time += this._dt;
    this._energy = Math.min(1, (data && data.rmsLin ? data.rmsLin : 0) * 4);
    this._curEqGains = eqGains || [0, 0, 0, 0, 0];
    this._curEqFreqs = eqFreqs || ALIEN_EQ_FREQS;
    this._curEqQs = eqQs || ALIEN_DEFAULT_QS;
    this._curSoundfield = data.soundfield || 'off';
    this._curTape = data.tapeDrive || 0;
    this._curSoothe = data.sootheDepth || 0;
    this._isPlaying = !!isPlaying;

    const dims = `${w}x${h}:${mode}`;
    if (this._gradDims !== dims) {
      this._gradDims = dims;
      this._grads.clear();
    }

    switch (mode) {
      case 'alien-sevastolink': this._drawSevastolink(ctx, w, h, data, trackTitle); break;
      case 'alien-apollo':      this._drawApollo(ctx, w, h, data, trackTitle); break;
      case 'alien-muthur':      this._drawMuthur(ctx, w, h, data, trackTitle); break;
      case 'alien-tracker':     this._drawTracker(ctx, w, h, data, trackTitle); break;
      case 'alien-tuner':       this._drawSecurityTuner(ctx, w, h, data, trackTitle); break;
      case 'alien-nostromo':    this._drawNostromoBioMed(ctx, w, h, data, trackTitle); break;
      default:                  this._drawSevastolink(ctx, w, h, data, trackTitle); break;
    }
  }

  /* ========================================================================
     1. SEEGSON SEVASTOLINK CRT TERMINAL (Cream Putty ABS + Live EQ)
     ======================================================================== */
  _drawSevastolink(ctx, w, h, data, trackTitle) {
    this._drawStationBackdrop(ctx, w, h, this.crtAmber ? 'amber' : 'teal');

    const refW = 1080, refH = 560;
    const sc = Math.min((w - 28) / refW, (h - 20) / refH, 1.48);
    const ox = Math.round((w - refW * sc) * 0.5);
    const oy = Math.round((h - refH * sc) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = sc;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(sc, sc);

    // Molded 1970s Aged Cream/Putty High-Impact Polystyrene Terminal Case
    const bodyG = this._lgrad(ctx, 'sgBody', 0, 0, 0, refH, [
      0, '#dbd6c6', 0.14, '#c9c2b0', 0.85, '#aca592', 1, '#857f70',
    ]);
    ctx.fillStyle = bodyG;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 16); ctx.fill();
    this._applyGrain(ctx, 'putty', 0, 0, refW, refH, 16);
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 16); ctx.stroke();

    // Inner recessed bezel lip + ventilation louvers + screws
    ctx.fillStyle = '#8b8473';
    ctx.beginPath(); ctx.roundRect(22, 18, refW - 44, refH - 134, 12); ctx.fill();
    ctx.fillStyle = '#252a25';
    ctx.beginPath(); ctx.roundRect(28, 24, refW - 56, refH - 146, 10); ctx.fill();

    this._drawVentSlots(ctx, 42, 36, 46, 8, 8);
    this._drawVentSlots(ctx, refW - 88, 36, 46, 8, 8);
    this._drawScrew(ctx, 16, 16); this._drawScrew(ctx, refW - 16, 16);
    this._drawScrew(ctx, 16, refH - 16); this._drawScrew(ctx, refW - 16, refH - 16);

    // Molded Embossed SEEGSON Logo embedded right into bottom cream monitor frame
    this._drawEmbossedSeegson(ctx, 46, refH - 96, false);

    // Engraved anodized aluminum station identification plate
    ctx.fillStyle = '#1f2320';
    ctx.fillRect(refW - 338, refH - 108, 304, 24);
    ctx.strokeStyle = '#6c6659'; ctx.strokeRect(refW - 338, refH - 108, 304, 24);
    ctx.fillStyle = '#d6d1c0';
    ctx.font = `700 8.5px ${FONT_CRT}`;
    ctx.textAlign = 'center';
    ctx.fillText('SEVASTOPOL LINK // LORENZ SYSTECH SPIRE  2137', refW - 186, refH - 92.5);

    // Molded perforated speaker grille across the lower monitor housing
    this._drawSpeakerGrille(ctx, 190, refH - 108, refW - 552, 22, false);


    // Inside CRT Screen: Left Main Interactive EQ Chart + Right ASCII Diagnostics Column
    const theme = this.crtAmber ? 'amber' : 'seegson';
    const priCol = this.crtAmber ? '#ffaa22' : '#10f58c';
    const secCol = this.crtAmber ? '#ffd878' : '#7affc4';

    this._drawPhosphorEqCrt(ctx, 40, 34, refW - 304, refH - 166, data, theme);

    // Right ASCII Telemetry Terminal Column (Sevastolink UI window)
    const tx = refW - 250, ty = 34, tw = 210, th = refH - 166;
    ctx.fillStyle = this.crtAmber ? '#0d0701' : '#020c05';
    ctx.beginPath(); ctx.roundRect(tx, ty, tw, th, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 2; ctx.stroke();

    ctx.fillStyle = priCol;
    ctx.fillRect(tx + 10, ty + 10, tw - 20, 18);
    ctx.fillStyle = '#020a04';
    ctx.font = `800 9px ${FONT_CRT}`;
    ctx.textAlign = 'left';
    ctx.fillText('SEVASTOLINK  v2.41', tx + 16, ty + 22);

    ctx.fillStyle = secCol;
    ctx.font = `600 9px ${FONT_CRT}`;
    const lines = [
      `NODE: LORENZ-SPIRE-04`,
      `FEED: ${(trackTitle || 'SYNTH').slice(0, 15).toUpperCase()}`,
      `------------------------`,
      `LUFS: ${data.lufs > -68 ? data.lufs.toFixed(1) + ' LU' : 'SILENT'}`,
      `PEAK: ${data.truePeak > -80 ? data.truePeak.toFixed(1) + ' dBTP' : '-∞'}`,
      `CORR: ${(data.corr >= 0 ? '+' : '') + (data.corr || 0).toFixed(2)}`,
      `NOTE: ${data.pitch?.label || '—'}  BPM: ${data.bpm || '—'}`,
      `------------------------`,
      `DSP STATUS MATRIX:`,
      `  DBFB BASS : ${data.dbfb ? '[ACTIVE]' : '[ OFF ]'}`,
      `  DSEE AIR  : ${data.dsee ? '[ACTIVE]' : '[ OFF ]'}`,
      `  ACOUSTIC  : ${(SF_DISPLAY[this._curSoundfield] || 'DIRECT').slice(0, 9)}`,
      `  DE-HARSH  : ${Math.round(this._curSoothe * 100)}%`,
      `  LIMIT GR  : ${(data.gainReduction || 0).toFixed(1)} dB`,
      `------------------------`,
      `DRAG NODES  -> EQ`,
      `WHEEL NODE  -> Q WIDTH`,
      `SHIFT+CLICK -> GRAB HZ`,
    ];
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], tx + 14, ty + 46 + i * 18.5);
    }

    // Scanline pass on right telemetry CRT
    const pat = this._getScanPattern(ctx);
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(tx + 2, ty + 2, tw - 4, th - 4);
    }

    // Bottom Mechanical Cassette-Futurist Chiclet Keyboard Deck
    const ky = refH - 70;
    ctx.fillStyle = '#313631';
    ctx.beginPath(); ctx.roundRect(22, ky - 8, refW - 44, 66, 8); ctx.fill();

    this._drawChicletKey(ctx, 36, ky + 6, 86, 38, 'BASS +5dB', { lit: !!data.dbfb, palette: 'teal', action: 'dbfb' });
    this._drawChicletKey(ctx, 130, ky + 6, 86, 38, 'AIR +4dB', { lit: !!data.dsee, palette: 'teal', action: 'dsee' });
    this._drawChicletKey(ctx, 224, ky + 6, 98, 38, 'CHAMBER IR', { lit: this._curSoundfield !== 'off', palette: 'orange', action: 'cycleSpace' });
    this._drawChicletKey(ctx, 330, ky + 6, 88, 38, 'DE-HARSH', { lit: this._curSoothe > 0.05, palette: 'amber', action: 'toggleSoothe' });
    this._drawChicletKey(ctx, 426, ky + 6, 88, 38, 'EQ CURVE', { lit: false, palette: 'cream', action: 'cycleEqPreset' });
    this._drawChicletKey(ctx, 522, ky + 6, 88, 38, 'CRT AMBER', { lit: this.crtAmber, palette: 'orange', action: 'togglePhosphor' });
    this._drawChicletKey(ctx, 618, ky + 6, 94, 38, this._isPlaying ? '■ HOLD' : '▶ RUN', { lit: this._isPlaying, palette: 'teal', action: 'playPause' });

    // Chunky backlit Master Gain fader track on right side of console
    const vx = 736, vw = 290, vy = ky + 25;
    this._addHit(vx - 8, vy - 18, vw + 16, 36, 'volSlider', 0, vx, vx + vw);
    ctx.fillStyle = '#121512';
    ctx.beginPath(); ctx.roundRect(vx, vy - 5, vw, 10, 4); ctx.fill();
    ctx.fillStyle = priCol;
    ctx.beginPath(); ctx.roundRect(vx + 2, vy - 3, Math.max(6, this.volume * (vw - 4)), 6, 3); ctx.fill();

    const capX = vx + this.volume * vw;
    ctx.fillStyle = '#ded8c6';
    ctx.beginPath(); ctx.roundRect(capX - 9, vy - 13, 18, 26, 3); ctx.fill();
    ctx.fillStyle = '#f07826';
    ctx.fillRect(capX - 1.5, vy - 10, 3, 20);
    ctx.font = `700 8px ${FONT_CRT}`;
    ctx.fillStyle = '#cfd6ce';
    ctx.textAlign = 'center';
    ctx.fillText(`OUTPUT GAIN ${Math.round(this.volume * 100)}%`, vx + vw * 0.5, vy - 18);

    ctx.restore();
  }

  /* ========================================================================
     2. SEEGSON APOLLO AI MAINFRAME TERMINAL (Dark Bulkhead + Hazard + Amber/Green EQ)
     ======================================================================== */
  _drawApollo(ctx, w, h, data, trackTitle) {
    this._drawStationBackdrop(ctx, w, h, 'teal');

    const refW = 1080, refH = 560;
    const sc = Math.min((w - 28) / refW, (h - 20) / refH, 1.48);
    const ox = Math.round((w - refW * sc) * 0.5);
    const oy = Math.round((h - refH * sc) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = sc;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(sc, sc);

    // Charcoal & Cast-Steel APOLLO Core Rack Bulkhead Frame
    const rackG = this._lgrad(ctx, 'apRack', 0, 0, 0, refH, [
      0, '#2a3034', 0.25, '#1d2226', 0.85, '#15191c', 1, '#0e1113',
    ]);
    ctx.fillStyle = rackG;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 14); ctx.fill();
    this._applyGrain(ctx, 'brushed', 0, 0, refW, refH, 14);
    ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 14); ctx.stroke();

    // Illuminated White-Cyan Hexagon Side Light Strips (APOLLO Mainframe signature!)
    const energy = Math.min(1, (data.rmsLin || 0) * 4);
    for (const sx of [14, refW - 24]) {
      ctx.fillStyle = `rgba(220, 245, 255, ${(0.25 + energy * 0.55).toFixed(2)})`;
      ctx.beginPath(); ctx.roundRect(sx, 36, 10, refH - 130, 5); ctx.fill();
    }

    // Header Brushed Steel Plate + Embossed SEEGSON + Hazard Striping
    this._drawEmbossedSeegson(ctx, 42, 34, true);

    ctx.fillStyle = '#111518';
    ctx.beginPath(); ctx.roundRect(refW * 0.5 - 165, 16, 330, 34, 4); ctx.fill();
    ctx.strokeStyle = '#05b669'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.fillStyle = '#05b669';
    ctx.font = `800 12px ${FONT_CRT}`;
    ctx.textAlign = 'center';
    ctx.fillText('A P O L L O  //  CORE INTERFACE', refW * 0.5, 37);
    this._drawSpeakerGrille(ctx, refW - 232, 22, 176, 24, true);

    // Hazard-striped service rail + live status lamps under the CRT
    ctx.save();
    ctx.beginPath(); ctx.rect(300, refH - 116, 380, 10); ctx.clip();
    ctx.fillStyle = '#1a1405'; ctx.fillRect(300, refH - 116, 380, 10);
    ctx.fillStyle = 'rgba(234, 179, 8, 0.78)';
    for (let hx = 292; hx < 690; hx += 18) {
      ctx.beginPath(); ctx.moveTo(hx, refH - 106); ctx.lineTo(hx + 9, refH - 116); ctx.lineTo(hx + 18, refH - 116); ctx.lineTo(hx + 9, refH - 106); ctx.closePath(); ctx.fill();
    }
    ctx.restore();



    // Center Main Phosphor Amber/Emerald CRT EQ Screen
    this._drawPhosphorEqCrt(ctx, 40, 66, refW - 80, refH - 198, data, this.crtAmber ? 'seegson' : 'amber');
    this._drawLampRow(ctx, 62, refH - 112, ALIEN_LAMP_LABELS, this._updateLamps(data), ALIEN_LAMP_COLS, true);

    // APOLLO Rotating Correlometer Beacon (inset upper-left corner inside panel bezel)
    {
      const bx = refW - 82, by = refH - 96;
      ctx.fillStyle = '#0c0f12';
      ctx.beginPath(); ctx.arc(bx, by, 22, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 1.5; ctx.stroke();
      const ang = this._time * 2.2;
      ctx.strokeStyle = (data.sootheDepth || 0) > 0.05 ? '#ef4444' : '#34d399';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(ang) * 16, by + Math.sin(ang) * 16); ctx.stroke();
      ctx.font = `700 7px ${FONT_CRT}`;
      ctx.fillStyle = '#d97706';
      ctx.textAlign = 'center';
      ctx.fillText(trackTitle ? trackTitle.slice(0, 10).toUpperCase() : 'AI CORE', bx, by + 31);
    }

    // Bottom Tactile Bulkhead Controls
    const ky = refH - 72;
    this._drawChicletKey(ctx, 40, ky + 8, 102, 40, 'OVERRIDE 939', { lit: this._curSoothe > 0.05, palette: 'orange', action: 'toggleSoothe' });
    this._drawChicletKey(ctx, 152, ky + 8, 94, 40, 'SUB CONTOUR', { lit: !!data.dbfb, palette: 'teal', action: 'dbfb' });
    this._drawChicletKey(ctx, 256, ky + 8, 94, 40, 'AIR HARMONIC', { lit: !!data.dsee, palette: 'teal', action: 'dsee' });
    this._drawChicletKey(ctx, 360, ky + 8, 106, 40, SF_DISPLAY[this._curSoundfield] || 'DIRECT', { lit: this._curSoundfield !== 'off', palette: 'amber', action: 'cycleSpace' });
    this._drawChicletKey(ctx, 476, ky + 8, 94, 40, 'CYCLE EQ', { lit: false, palette: 'olive', action: 'cycleEqPreset' });
    this._drawChicletKey(ctx, 580, ky + 8, 94, 40, 'GREEN / AMB', { lit: this.crtAmber, palette: 'amber', action: 'togglePhosphor' });
    this._drawChicletKey(ctx, 684, ky + 8, 94, 40, this._isPlaying ? '■ PAUSE' : '▶ ENGAGE', { lit: this._isPlaying, palette: 'teal', action: 'playPause' });

    const vx = 798, vw = 236, vy = ky + 28;
    this._addHit(vx - 8, vy - 18, vw + 16, 36, 'volSlider', 0, vx, vx + vw);
    ctx.fillStyle = '#090c0b';
    ctx.beginPath(); ctx.roundRect(vx, vy - 5, vw, 10, 4); ctx.fill();
    ctx.fillStyle = '#ff9f1c';
    ctx.beginPath(); ctx.roundRect(vx + 2, vy - 3, Math.max(6, this.volume * (vw - 4)), 6, 3); ctx.fill();
    const cxKnob = vx + this.volume * vw;
    ctx.fillStyle = '#d4d8dd';
    ctx.beginPath(); ctx.roundRect(cxKnob - 8, vy - 12, 16, 24, 3); ctx.fill();
    ctx.fillStyle = '#ff6b35';
    ctx.fillRect(cxKnob - 1.5, vy - 9, 3, 18);
    ctx.font = `700 8px ${FONT_CRT}`;
    ctx.fillStyle = '#fbbf24';
    ctx.textAlign = 'center';
    ctx.fillText(`APOLLO OUTPUT ${Math.round(this.volume * 100)}%`, vx + vw * 0.5, vy - 17);

    ctx.restore();
  }

  /* ========================================================================
     3. WEYLAND-YUTANI MU/TH/UR 6000 INTERFACE (Nostromo Ivory Matrix + EQ CRT)
     ======================================================================== */
  _drawMuthur(ctx, w, h, data, trackTitle) {
    this._drawStationBackdrop(ctx, w, h, 'ivory');

    const refW = 1080, refH = 560;
    const sc = Math.min((w - 28) / refW, (h - 20) / refH, 1.48);
    const ox = Math.round((w - refW * sc) * 0.5);
    const oy = Math.round((h - refH * sc) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = sc;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(sc, sc);

    // Obsidian Stepped Padded Switchroom Bulkhead Frame
    const fG = this._lgrad(ctx, 'wyFrame', 0, 0, 0, refH, [
      0, '#232830', 0.45, '#181c22', 1, '#0e1116',
    ]);
    ctx.fillStyle = fG;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 14); ctx.fill();
    this._applyGrain(ctx, 'polymer', 0, 0, refW, refH, 14);
    ctx.strokeStyle = 'rgba(229, 193, 88, 0.25)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 14); ctx.stroke();

    this._drawScrew(ctx, 18, 18); this._drawScrew(ctx, refW - 18, 18);
    this._drawScrew(ctx, 18, refH - 18); this._drawScrew(ctx, refW - 18, refH - 18);

    // Iconic Weyland-Yutani Wing Plaque centered top
    this._drawWeylandYutaniPlaque(ctx, refW * 0.5, 28);

    // Mother 6000 Wall Matrix Illuminated Backlit Panels (3D translucent acrylic diffuser lenses + tungsten glow)
    const matX = 34, matY = 58, matW = 112, matH = refH - 156;
    ctx.fillStyle = '#090b0f';
    ctx.beginPath(); ctx.roundRect(matX, matY, matW, matH, 8); ctx.fill();
    ctx.strokeStyle = 'rgba(205, 198, 174, 0.24)'; ctx.lineWidth = 1.4; ctx.stroke();
    const spec = data.specSmooth;
    const pulseOn = Math.min(1, (data.rmsLin || 0) * 5);
    for (let r = 0; r < 14; r++) {
      for (let c = 0; c < 4; c++) {
        const bx = matX + 10 + c * 24;
        const by = matY + 12 + r * 26;
        const binAmp = spec ? spec[4 + (r * 4 + c) * 6] : 0;
        const hot = binAmp > 0.28 || ((r + c) % 7 === 0 && pulseOn > 0.2);
        const isAmber = c === 3 || (r === 6 && c === 1);
        if (hot) {
          ctx.fillStyle = isAmber ? 'rgba(251, 191, 36, 0.22)' : 'rgba(241, 245, 249, 0.16)';
          ctx.beginPath(); ctx.roundRect(bx - 2, by - 2, 22, 23, 4); ctx.fill();
        }
        ctx.fillStyle = hot ? (isAmber ? '#f59e0b' : '#e2e8f0') : '#1c2128';
        ctx.beginPath(); ctx.roundRect(bx, by, 18, 19, 2.5); ctx.fill();
        if (hot) {
          ctx.fillStyle = isAmber ? 'rgba(254, 243, 199, 0.86)' : 'rgba(255, 255, 255, 0.88)';
          ctx.beginPath(); ctx.roundRect(bx + 2, by + 2, 14, 7, 1.5); ctx.fill();
        }
        ctx.strokeStyle = hot ? 'rgba(255, 255, 255, 0.35)' : 'rgba(148, 163, 184, 0.14)';
        ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.roundRect(bx + 0.5, by + 0.5, 17, 18, 2.2); ctx.stroke();
      }
    }

    // Center Monochrome Green/Ivory MU/TH/UR 6000 CRT Screen
    this._drawPhosphorEqCrt(ctx, 162, 58, refW - 198, refH - 178, data, this.crtAmber ? 'amber' : 'green');
    this._drawLampRow(ctx, 188, refH - 106, ALIEN_LAMP_LABELS, this._updateLamps(data), ALIEN_LAMP_COLS, true);
    this._drawSpeakerGrille(ctx, 430, refH - 112, refW - 466, 18, true);


    // Bottom Row Interactive MU/TH/UR Deck Keys & Tape Saturation Slider
    const ky = refH - 68;
    this._drawChicletKey(ctx, 34, ky + 6, 84, 38, 'BASS', { lit: !!data.dbfb, palette: 'teal', action: 'dbfb' });
    this._drawChicletKey(ctx, 126, ky + 6, 84, 38, 'AIR HX', { lit: !!data.dsee, palette: 'teal', action: 'dsee' });
    this._drawChicletKey(ctx, 218, ky + 6, 102, 38, SF_DISPLAY[this._curSoundfield] || 'DIRECT', { lit: this._curSoundfield !== 'off', palette: 'amber', action: 'cycleSpace' });
    this._drawChicletKey(ctx, 328, ky + 6, 84, 38, 'SOOTHE', { lit: this._curSoothe > 0.05, palette: 'orange', action: 'toggleSoothe' });
    this._drawChicletKey(ctx, 420, ky + 6, 84, 38, 'EQ PRESET', { lit: false, palette: 'cream', action: 'cycleEqPreset' });
    this._drawChicletKey(ctx, 512, ky + 6, 84, 38, 'CRT MODE', { lit: this.crtAmber, palette: 'amber', action: 'togglePhosphor' });
    this._drawChicletKey(ctx, 604, ky + 6, 94, 38, this._isPlaying ? '■ HALT' : '▶ QUERY', { lit: this._isPlaying, palette: 'teal', action: 'playPause' });

    // Dual Sliders: Analog Tape Saturation + Master Volume
    const tx = 720, tw = 148, ty = ky + 25;
    this._addHit(tx - 6, ty - 16, tw + 12, 32, 'tapeSlider', 0, tx, tx + tw);
    ctx.fillStyle = '#0c0f12'; ctx.fillRect(tx, ty - 4, tw, 8);
    ctx.fillStyle = '#e5c158'; ctx.fillRect(tx + 1, ty - 3, Math.max(4, (this._curTape / 0.85) * (tw - 2)), 6);
    ctx.font = `700 8px ${FONT_CRT}`; ctx.fillStyle = '#e5c158'; ctx.textAlign = 'center';
    ctx.fillText(`TAPE DRIVE ${Math.round((this._curTape / 0.85) * 100)}%`, tx + tw * 0.5, ty - 14);

    const vx = 890, vw = 152, vy = ky + 25;
    this._addHit(vx - 6, vy - 16, vw + 12, 32, 'volSlider', 0, vx, vx + vw);
    ctx.fillStyle = '#0c0f12'; ctx.fillRect(vx, vy - 4, vw, 8);
    ctx.fillStyle = '#34d399'; ctx.fillRect(vx + 1, vy - 3, Math.max(4, this.volume * (vw - 2)), 6);
    ctx.fillStyle = '#9ef7c4';
    ctx.fillText(`MASTER ${Math.round(this.volume * 100)}%`, vx + vw * 0.5, vy - 14);

    ctx.restore();
  }

  /* ========================================================================
     4. LORENZ SYSTECH M314 MOTION TRACKER & ACOUSTIC DECK (Olive Field Case)
     ======================================================================== */
  _drawTracker(ctx, w, h, data, trackTitle) {
    this._drawStationBackdrop(ctx, w, h, this.crtAmber ? 'amber' : 'teal');

    const refW = 1080, refH = 560;
    const sc = Math.min((w - 28) / refW, (h - 20) / refH, 1.48);
    const ox = Math.round((w - refW * sc) * 0.5);
    const oy = Math.round((h - refH * sc) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = sc;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(sc, sc);

    // Cast Olive-Drab Polymer & Matte Gunmetal Ruggedized M314 Shell
    const caseG = this._lgrad(ctx, 'trkBody', 0, 0, 0, refH, [
      0, '#444d42', 0.25, '#333b32', 0.85, '#252b24', 1, '#181c17',
    ]);
    ctx.fillStyle = caseG;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 18); ctx.fill();
    this._applyGrain(ctx, 'polymer', 0, 0, refW, refH, 18);
    ctx.strokeStyle = 'rgba(186, 210, 178, 0.22)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 18); ctx.stroke();

    // Knurled Brass Side Bumper Rivets + Hazard Stencil Top Bar
    this._drawScrew(ctx, 20, 20, 5); this._drawScrew(ctx, refW - 20, 20, 5);
    this._drawScrew(ctx, 20, refH - 20, 5); this._drawScrew(ctx, refW - 20, refH - 20, 5);

    this._drawLorenzBadge(ctx, 36, 16);

    ctx.fillStyle = '#181e18';
    ctx.fillRect(220, 18, 280, 24);
    ctx.fillStyle = '#9fe8b5';
    ctx.font = `700 10px ${FONT_CRT}`;
    ctx.textAlign = 'center';
    ctx.fillText(`M314-A MOTION & SPECTRUM DECK`, 360, 34);
    this._drawSpeakerGrille(ctx, 520, 20, refW - 560, 22, true);


    // Left Side: Polar Acoustic Motion Tracker Radar CRT (Stereo Balance & Bass Pings!)
    const trX = 36, trY = 60, trW = 310, trH = refH - 180;
    ctx.fillStyle = '#031209';
    ctx.beginPath(); ctx.roundRect(trX, trY, trW, trH, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = 2.5; ctx.stroke();

    const rCx = trX + trW * 0.5, rCy = trY + trH * 0.62, maxR = trW * 0.42;
    const trCol = this.crtAmber ? '#ffaa22' : '#32ff7e';
    ctx.save();
    ctx.beginPath(); ctx.roundRect(trX + 2, trY + 2, trW - 4, trH - 4, 10); ctx.clip();

    // Motion tracker semi-concentric arcs
    ctx.strokeStyle = this.crtAmber ? 'rgba(255,170,34,0.28)' : 'rgba(50,255,126,0.28)';
    ctx.lineWidth = 1.2;
    for (const frac of [0.33, 0.66, 1.0]) {
      ctx.beginPath(); ctx.arc(rCx, rCy, maxR * frac, -Math.PI * 0.92, -Math.PI * 0.08); ctx.stroke();
    }
    for (const aDeg of [-135, -90, -45]) {
      const a = (aDeg * Math.PI) / 180;
      ctx.beginPath(); ctx.moveTo(rCx, rCy); ctx.lineTo(rCx + Math.cos(a) * maxR, rCy + Math.sin(a) * maxR); ctx.stroke();
    }

    // Audio-reactive ping sweep & transient stereo target blip
    this.trackerSweep = (this.trackerSweep + this._dt * 1.65) % (Math.PI * 2);
    const sweepPos = -Math.PI * 0.5 + Math.sin(this.trackerSweep) * 0.68;
    const bal = Math.max(-1, Math.min(1, data.lrBalance || 0));
    const energy = Math.min(1, (data.rmsLin || 0) * 4);
    const contactA = -Math.PI * 0.5 + bal * 0.62;
    const contactR = maxR * Math.max(0.18, 1.0 - Math.min(0.82, energy * 0.85));

    ctx.strokeStyle = trCol;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(rCx, rCy); ctx.lineTo(rCx + Math.cos(sweepPos) * maxR, rCy + Math.sin(sweepPos) * maxR); ctx.stroke();

    // Contact pulse ring based on bass transient
    const blipSize = 6 + data.bass * 11;
    const bx = rCx + Math.cos(contactA) * contactR;
    const by = rCy + Math.sin(contactA) * contactR;
    ctx.fillStyle = trCol;
    ctx.beginPath(); ctx.arc(bx, by, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = trCol;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(bx, by, blipSize, 0, Math.PI * 2); ctx.stroke();

    ctx.font = `800 22px ${FONT_CRT}`;
    ctx.fillStyle = trCol;
    ctx.textAlign = 'center';
    const proxM = (12.0 - energy * 11.4).toFixed(2);
    ctx.fillText(`${proxM} m`, rCx, trY + trH - 22);
    ctx.font = `700 8.5px ${FONT_CRT}`;
    ctx.fillText(`TRACKING: ${(trackTitle || 'SIGNAL').slice(0, 22).toUpperCase()}`, rCx, trY + 22);

    const pat = this._getScanPattern(ctx);
    if (pat) { ctx.fillStyle = pat; ctx.fillRect(trX, trY, trW, trH); }
    ctx.restore();

    // Right Main Panel: Wide Interactive 5-Band Phosphor EQ & Spectrum CRT
    this._drawPhosphorEqCrt(ctx, 362, 60, refW - 398, refH - 180, data, this.crtAmber ? 'amber' : 'green');
    this._drawLampRow(ctx, 60, refH - 102, ALIEN_LAMP_LABELS, this._updateLamps(data), ALIEN_LAMP_COLS, true);

    // Bottom Ruggedized Field Switch Strip + Calibration Pink Noise + Gain Slider
    const ky = refH - 72;
    this._drawChicletKey(ctx, 36, ky + 6, 92, 40, 'PINK CAL', { lit: false, palette: 'orange', action: 'pink' });
    this._drawChicletKey(ctx, 138, ky + 6, 86, 40, 'BASS +', { lit: !!data.dbfb, palette: 'teal', action: 'dbfb' });
    this._drawChicletKey(ctx, 234, ky + 6, 86, 40, 'AIR +', { lit: !!data.dsee, palette: 'teal', action: 'dsee' });
    this._drawChicletKey(ctx, 330, ky + 6, 102, 40, SF_DISPLAY[this._curSoundfield] || 'DIRECT', { lit: this._curSoundfield !== 'off', palette: 'amber', action: 'cycleSpace' });
    this._drawChicletKey(ctx, 442, ky + 6, 90, 40, 'DE-HARSH', { lit: this._curSoothe > 0.05, palette: 'orange', action: 'toggleSoothe' });
    this._drawChicletKey(ctx, 542, ky + 6, 90, 40, 'EQ MODE', { lit: false, palette: 'cream', action: 'cycleEqPreset' });
    this._drawChicletKey(ctx, 642, ky + 6, 90, 40, 'PHOSPHOR', { lit: this.crtAmber, palette: 'amber', action: 'togglePhosphor' });
    this._drawChicletKey(ctx, 742, ky + 6, 92, 40, this._isPlaying ? '■ MUTE' : '▶ PING', { lit: this._isPlaying, palette: 'teal', action: 'playPause' });

    const vx = 852, vw = 192, vy = ky + 26;
    this._addHit(vx - 6, vy - 16, vw + 12, 32, 'volSlider', 0, vx, vx + vw);
    ctx.fillStyle = '#121712'; ctx.fillRect(vx, vy - 5, vw, 10);
    ctx.fillStyle = trCol; ctx.fillRect(vx + 2, vy - 3, Math.max(6, this.volume * (vw - 4)), 6);
    const gx = vx + this.volume * vw;
    ctx.fillStyle = '#d4af37'; ctx.fillRect(gx - 6, vy - 12, 12, 24);
    ctx.font = `700 8px ${FONT_CRT}`; ctx.fillStyle = '#cce8d4'; ctx.textAlign = 'center';
    ctx.fillText(`FIELD GAIN ${Math.round(this.volume * 100)}%`, vx + vw * 0.5, vy - 17);

    ctx.restore();
  }

  /* ========================================================================
     5. SEEGSON SECURITY ACCESS TUNER (Handheld Cryptographic Signal Lock + EQ)
     ======================================================================== */
  _drawSecurityTuner(ctx, w, h, data, trackTitle) {
    this._drawStationBackdrop(ctx, w, h, this.crtAmber ? 'amber' : 'teal');

    const refW = 1080, refH = 560;
    const sc = Math.min((w - 28) / refW, (h - 20) / refH, 1.48);
    const ox = Math.round((w - refW * sc) * 0.5);
    const oy = Math.round((h - refH * sc) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = sc;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(sc, sc);

    // Molded Dark-Teal & Gunmetal Polymer Seegson Field Housing
    const caseG = this._lgrad(ctx, 'tunShell', 0, 0, 0, refH, [
      0, '#2a3c38', 0.18, '#1e2c29', 0.84, '#131d1b', 1, '#0b1211',
    ]);
    ctx.fillStyle = caseG;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 18); ctx.fill();
    this._applyGrain(ctx, 'polymer', 0, 0, refW, refH, 18);
    ctx.strokeStyle = 'rgba(130, 220, 195, 0.22)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 18); ctx.stroke();

    this._drawScrew(ctx, 18, 18, 4.5); this._drawScrew(ctx, refW - 18, 18, 4.5);
    this._drawScrew(ctx, 18, refH - 18, 4.5); this._drawScrew(ctx, refW - 18, refH - 18, 4.5);

    this._drawEmbossedSeegson(ctx, 42, 28, true);
    this._drawSpeakerGrille(ctx, 200, 18, 520, 22, true);


    ctx.font = `700 10px ${FONT_CRT}`;
    ctx.fillStyle = '#5eead4';
    ctx.textAlign = 'right';
    ctx.fillText(`${(trackTitle || 'CIPHER STREAM').slice(0, 14).toUpperCase()} · LUFS ${data.lufs.toFixed(1)}`, refW - 36, 32);

    // Left Recessed Carrier-vs-Signal Lock CRT + Hex Access Code Cells
    const lx = 36, ly = 60, lw = 304, lh = 380;
    ctx.fillStyle = '#03120c';
    ctx.beginPath(); ctx.roundRect(lx, ly, lw, lh, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = 2.5; ctx.stroke();

    const phCol = this.crtAmber ? '#ffaa22' : '#10f58c';
    ctx.font = `700 10px ${FONT_CRT}`;
    ctx.fillStyle = phCol;
    ctx.textAlign = 'left';
    ctx.fillText('SIGNAL CIPHER LOCK // FREQ MATCH', lx + 16, ly + 24);

    // Carrier Waveform Overlay
    const wx = lx + 16, wy = ly + 40, ww = lw - 32, wh = 124;
    ctx.fillStyle = 'rgba(0,0,0,0.48)';
    ctx.fillRect(wx, wy, ww, wh);
    ctx.strokeStyle = this.crtAmber ? 'rgba(255,170,34,0.22)' : 'rgba(16,245,140,0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(wx, wy, ww, wh);
    this.tunerLockPhase += this._dt * (2.6 + data.mid * 3.5);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.beginPath();
    for (let i = 0; i <= 80; i++) {
      const u = i / 80;
      const y = wy + wh * 0.5 + Math.sin(u * 14 + this.tunerLockPhase) * (wh * 0.28);
      if (i === 0) ctx.moveTo(wx + u * ww, y); else ctx.lineTo(wx + u * ww, y);
    }
    ctx.stroke();

    const tL = data.timeL;
    ctx.strokeStyle = phCol;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 80; i++) {
      const u = i / 80;
      const idx = ((u * 511) | 0);
      const val = tL ? tL[idx] : 0;
      const y = wy + wh * 0.5 + val * (wh * 0.42);
      if (i === 0) ctx.moveTo(wx + u * ww, y); else ctx.lineTo(wx + u * ww, y);
    }
    ctx.stroke();

    // 3 Glowing Hexadecimal Lock Cells
    const hexCodes = ['4F', '8A', 'C2'];
    const bandE = [data.bass, data.mid, data.high];
    for (let c = 0; c < 3; c++) {
      const cx0 = lx + 22 + c * 92;
      const cy0 = ly + 184;
      const lit = bandE[c] > 0.18;
      ctx.fillStyle = lit ? 'rgba(16, 245, 140, 0.16)' : '#051a11';
      ctx.strokeStyle = lit ? phCol : 'rgba(16, 245, 140, 0.32)';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.roundRect(cx0, cy0, 76, 56, 6); ctx.fill(); ctx.stroke();
      ctx.font = `800 22px ${FONT_CRT}`;
      ctx.fillStyle = lit ? phCol : '#2b6b4c';
      ctx.textAlign = 'center';
      ctx.fillText(hexCodes[c], cx0 + 38, cy0 + 36);
    }

    // Machined Brass Tuning Wheel + Pitch Frequency Lock Readout
    const twCx = lx + lw * 0.5, twCy = ly + 312, twR = 42;
    ctx.fillStyle = '#8b6f28';
    ctx.beginPath(); ctx.arc(twCx, twCy, twR, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#19221f';
    ctx.beginPath(); ctx.arc(twCx, twCy, twR - 7, 0, Math.PI * 2); ctx.fill();
    const lockA = (data.mid * 3.2 + this._time * 0.8);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(twCx, twCy);
    ctx.lineTo(twCx + Math.cos(lockA) * (twR - 11), twCy + Math.sin(lockA) * (twR - 11));
    ctx.stroke();

    ctx.font = `700 10px ${FONT_CRT}`;
    ctx.fillStyle = phCol;
    ctx.textAlign = 'center';
    ctx.fillText(`PITCH: ${data.pitch?.label || '—'} · PEAK ${data.truePeak.toFixed(1)} dB`, twCx, ly + lh - 12);

    const pat = this._getScanPattern(ctx);
    if (pat) { ctx.fillStyle = pat; ctx.fillRect(lx, ly, lw, lh); }

    // Right Wide Interactive 5-Band Phosphor EQ CRT
    this._drawPhosphorEqCrt(ctx, 356, 60, 688, 380, data, this.crtAmber ? 'amber' : 'seegson');
    this._drawLampRow(ctx, 60, refH - 102, ALIEN_LAMP_LABELS, this._updateLamps(data), ALIEN_LAMP_COLS, true);

    // Bottom Chiclet Strip + Volume Bar
    const ky = refH - 72;
    this._drawChicletKey(ctx, 36, ky + 6, 86, 40, 'PINK CAL', { lit: false, palette: 'orange', action: 'pink' });
    this._drawChicletKey(ctx, 130, ky + 6, 82, 40, 'BASS +', { lit: !!data.dbfb, palette: 'teal', action: 'dbfb' });
    this._drawChicletKey(ctx, 220, ky + 6, 82, 40, 'AIR +', { lit: !!data.dsee, palette: 'teal', action: 'dsee' });
    this._drawChicletKey(ctx, 310, ky + 6, 102, 40, SF_DISPLAY[this._curSoundfield] || 'DIRECT', { lit: this._curSoundfield !== 'off', palette: 'amber', action: 'cycleSpace' });
    this._drawChicletKey(ctx, 420, ky + 6, 88, 40, 'SOOTHE', { lit: this._curSoothe > 0.05, palette: 'orange', action: 'toggleSoothe' });
    this._drawChicletKey(ctx, 516, ky + 6, 88, 40, 'EQ MODE', { lit: false, palette: 'cream', action: 'cycleEqPreset' });
    this._drawChicletKey(ctx, 612, ky + 6, 88, 40, 'CRT MODE', { lit: this.crtAmber, palette: 'amber', action: 'togglePhosphor' });
    this._drawChicletKey(ctx, 708, ky + 6, 98, 40, this._isPlaying ? '■ UNLOCK' : '▶ LOCK', { lit: this._isPlaying, palette: 'teal', action: 'playPause' });

    const vx2 = 824, vw2 = 220, vy2 = ky + 26;
    this._addHit(vx2 - 6, vy2 - 16, vw2 + 12, 32, 'volSlider', 0, vx2, vx2 + vw2);
    ctx.fillStyle = '#0d1614'; ctx.fillRect(vx2, vy2 - 5, vw2, 10);
    ctx.fillStyle = phCol; ctx.fillRect(vx2 + 2, vy2 - 3, Math.max(6, this.volume * (vw2 - 4)), 6);
    ctx.fillStyle = '#e5c158'; ctx.fillRect(vx2 + this.volume * vw2 - 5, vy2 - 11, 10, 22);
    ctx.font = `700 8px ${FONT_CRT}`; ctx.fillStyle = '#a7f3d0'; ctx.textAlign = 'center';
    ctx.fillText(`TUNER GAIN ${Math.round(this.volume * 100)}%`, vx2 + vw2 * 0.5, vy2 - 16);

    ctx.restore();
  }

  /* ========================================================================
     6. USCSS NOSTROMO BIO-MED CONSOLE (Weyland-Yutani & San Cristobal Mainframe)
     ======================================================================== */
  _drawNostromoBioMed(ctx, w, h, data, trackTitle) {
    this._drawStationBackdrop(ctx, w, h, 'ivory');

    const refW = 1080, refH = 560;
    const sc = Math.min((w - 28) / refW, (h - 20) / refH, 1.48);
    const ox = Math.round((w - refW * sc) * 0.5);
    const oy = Math.round((h - refH * sc) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = sc;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(sc, sc);

    // Warm Cream-Ivory Nostromo Bulkhead ABS Outer Shell + Charcoal Instrument Frame
    const puttyG = this._lgrad(ctx, 'nosShell', 0, 0, 0, refH, [
      0, '#dad4c3', 0.2, '#c8c0ac', 0.85, '#9d9581', 1, '#716a5a',
    ]);
    ctx.fillStyle = puttyG;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 16); ctx.fill();
    this._applyGrain(ctx, 'putty', 0, 0, refW, refH, 16);
    this._drawSpeakerGrille(ctx, 36, 14, refW * 0.5 - 172, 22, false);
    this._drawSpeakerGrille(ctx, refW * 0.5 + 136, 14, refW * 0.5 - 172, 22, false);

    ctx.fillStyle = '#1b2022';
    ctx.beginPath(); ctx.roundRect(22, 48, refW - 44, refH - 122, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 2; ctx.stroke();

    // Etched Weyland-Yutani Corp Center Plaque
    this._drawWeylandYutaniPlaque(ctx, refW * 0.5, 24);

    // Left Instrumentation Bay: Counter-Rotating Magnetic Tape Reels + Bio-ECG Transient CRT
    const bx = 36, by = 60, bw = 304, bh = 380;
    ctx.fillStyle = '#05120b';
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 10); ctx.fill();
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 2; ctx.stroke();

    // Tape transport only turns while the deck is actually running
    this.reelRot += ((this._isPlaying ? 0.7 : 0) + (data.rmsLin || 0) * 6.5) * this._dt;
    const drawReel = (rcx, rcy, dir) => {
      ctx.save();
      ctx.translate(rcx, rcy);
      ctx.fillStyle = '#0f172a';
      ctx.beginPath(); ctx.arc(0, 0, 52, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 2; ctx.stroke();
      ctx.rotate(this.reelRot * dir);
      ctx.fillStyle = '#94a3b8';
      for (let s = 0; s < 3; s++) {
        ctx.save();
        ctx.rotate((s / 3) * Math.PI * 2);
        ctx.fillRect(-5, -42, 10, 26);
        ctx.restore();
      }
      ctx.fillStyle = '#e5c158';
      ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    };
    drawReel(bx + 86, by + 84, 1);
    drawReel(bx + 218, by + 84, -1);

    // Bio-ECG Acoustic Transient Plot
    const ecgX = bx + 16, ecgY = by + 162, ecgW = bw - 32, ecgH = 148;
    ctx.fillStyle = '#020b06';
    ctx.fillRect(ecgX, ecgY, ecgW, ecgH);
    ctx.strokeStyle = 'rgba(77, 255, 154, 0.25)'; ctx.lineWidth = 1;
    ctx.strokeRect(ecgX, ecgY, ecgW, ecgH);

    this.ecgRing[this.ecgIdx] = Math.min(1, (data.rmsLin || 0) * 4.5 + data.bass * 0.45);
    this.ecgIdx = (this.ecgIdx + 1) % this.ecgRing.length;
    const phCol = this.crtAmber ? '#ffaa22' : '#4dff9a';
    ctx.strokeStyle = phCol;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const nEcg = this.ecgRing.length;
    for (let i = 0; i < nEcg; i++) {
      const idx = (this.ecgIdx + i) % nEcg;
      const v = this.ecgRing[idx];
      const px = ecgX + (i / (nEcg - 1)) * ecgW;
      const spike = (i % 9 === 0) ? v * 0.85 : -v * 0.25;
      const py = ecgY + ecgH * 0.58 - spike * (ecgH * 0.48);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    ctx.font = `700 9.5px ${FONT_CRT}`;
    ctx.fillStyle = phCol;
    ctx.textAlign = 'left';
    ctx.fillText(`BIO-ECG // ${trackTitle ? trackTitle.slice(0, 18).toUpperCase() : 'NOSTROMO BUS'}`, ecgX + 8, ecgY + 18);
    ctx.fillText(`LUFS ${data.lufs.toFixed(1)} · CREST ${data.crest.toFixed(1)} dB`, ecgX + 8, by + bh - 24);

    // Right Wide Interactive 5-Band Phosphor EQ CRT
    this._drawPhosphorEqCrt(ctx, 356, 60, 688, 380, data, this.crtAmber ? 'amber' : 'green');
    this._drawLampRow(ctx, 60, refH - 100, ALIEN_LAMP_LABELS, this._updateLamps(data), ALIEN_LAMP_COLS, true);

    // Bottom Tactile Strip + Tape Saturation + Master Volume
    const ky = refH - 72;
    this._drawChicletKey(ctx, 36, ky + 6, 86, 40, 'BASS +', { lit: !!data.dbfb, palette: 'teal', action: 'dbfb' });
    this._drawChicletKey(ctx, 130, ky + 6, 86, 40, 'AIR +', { lit: !!data.dsee, palette: 'teal', action: 'dsee' });
    this._drawChicletKey(ctx, 224, ky + 6, 102, 40, SF_DISPLAY[this._curSoundfield] || 'DIRECT', { lit: this._curSoundfield !== 'off', palette: 'amber', action: 'cycleSpace' });
    this._drawChicletKey(ctx, 334, ky + 6, 84, 40, 'SOOTHE', { lit: this._curSoothe > 0.05, palette: 'orange', action: 'toggleSoothe' });
    this._drawChicletKey(ctx, 426, ky + 6, 84, 40, 'EQ PRESET', { lit: false, palette: 'cream', action: 'cycleEqPreset' });
    this._drawChicletKey(ctx, 518, ky + 6, 84, 40, 'CRT MODE', { lit: this.crtAmber, palette: 'amber', action: 'togglePhosphor' });
    this._drawChicletKey(ctx, 610, ky + 6, 94, 40, this._isPlaying ? '■ HALT' : '▶ SCAN', { lit: this._isPlaying, palette: 'teal', action: 'playPause' });

    const tx = 720, tw = 148, ty = ky + 25;
    this._addHit(tx - 6, ty - 16, tw + 12, 32, 'tapeSlider', 0, tx, tx + tw);
    ctx.fillStyle = '#0c0f12'; ctx.fillRect(tx, ty - 4, tw, 8);
    ctx.fillStyle = '#e5c158'; ctx.fillRect(tx + 1, ty - 3, Math.max(4, (this._curTape / 0.85) * (tw - 2)), 6);
    ctx.font = `700 8px ${FONT_CRT}`; ctx.fillStyle = '#292524'; ctx.textAlign = 'center';
    ctx.fillText(`TAPE DRIVE ${Math.round((this._curTape / 0.85) * 100)}%`, tx + tw * 0.5, ty - 14);

    const vx3 = 890, vw3 = 152, vy3 = ky + 25;
    this._addHit(vx3 - 6, vy3 - 16, vw3 + 12, 32, 'volSlider', 0, vx3, vx3 + vw3);
    ctx.fillStyle = '#0c0f12'; ctx.fillRect(vx3, vy3 - 4, vw3, 8);
    ctx.fillStyle = '#34d399'; ctx.fillRect(vx3 + 1, vy3 - 3, Math.max(4, this.volume * (vw3 - 2)), 6);
    ctx.fillStyle = '#292524';
    ctx.fillText(`MASTER ${Math.round(this.volume * 100)}%`, vx3 + vw3 * 0.5, vy3 - 14);

    ctx.restore();
  }
}
