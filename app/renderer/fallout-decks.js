// Sonora — Fallout Atompunk Terminal, Pip-Boy 3000 Mk V, Lucky 38 & Red Rocket Decks
// Embossed molded Vault-Tec/RobCo/Red Rocket crests, enamel & bakelite material grain, phosphor glow spill
// with working interactive 5-band CRT parametric EQ charts and zero per-frame allocations.

import { buildSonoraGrainTile, sonoraLcg } from './alien-decks.js';

const FO_EQ_MIN_L = Math.log10(24);
const FO_EQ_MAX_L = Math.log10(20000);
const FO_EQ_SPAN_L = FO_EQ_MAX_L - FO_EQ_MIN_L;
const FO_DEF_FREQS = [60, 230, 910, 3600, 12000];
const FO_DEF_QS = [0.7, 1.0, 1.1, 1.0, 0.7];
const FO_BAND_LABELS = ['60', '230', '910', '3.6k', '12k'];
const FO_GRID_FREQS = [50, 100, 250, 500, 1000, 2500, 5000, 10000, 16000];
const FO_GRID_LABELS = ['50', '100', '250', '500', '1k', '2.5k', '5k', '10k', '16k'];

const FO_WATTZ_EQ_THEME = Object.freeze({
  grid: 'rgba(74, 222, 128, 0.14)',
  midGrid: 'rgba(74, 222, 128, 0.36)',
  dim: '#22c55e',
  specFill: 'rgba(74, 222, 128, 0.25)',
  preLine: 'rgba(200, 255, 220, 0.45)',
  curve: '#bbf7d0',
  glow: '#4ade80',
  curveFill: 'rgba(74, 222, 128, 0.14)',
  limLine: 'rgba(255, 110, 90, 0.80)',
  limText: '#fca5a5',
  nodeFill: '#0a3319',
  text: '#dcfce7',
});

const FO_ENCLAVE_EQ_THEME = Object.freeze({
  grid: 'rgba(78, 255, 184, 0.14)',
  midGrid: 'rgba(78, 255, 184, 0.36)',
  dim: '#10b981',
  specFill: 'rgba(78, 255, 184, 0.22)',
  preLine: 'rgba(220, 255, 240, 0.45)',
  curve: '#a7f3d0',
  glow: '#4effb8',
  curveFill: 'rgba(78, 255, 184, 0.13)',
  limLine: 'rgba(250, 204, 21, 0.85)',
  limText: '#fde047',
  nodeFill: '#062c22',
  text: '#ecfdf5',
});

import { ambientBackdrop } from './ambient-backdrop.js';

export class FalloutDeckRenderer {
  constructor() {
    this._dt = 1 / 60;
    this._time = 0;
    this._grads = new Map();
    this._gradDims = '';

    this._offX = 0;
    this._offY = 0;
    this._scale = 1;
    this.hoverIdx = -1;
    this.dragHitIdx = -1;

    this._curSoundfield = 'off';
    this._curPlaying = false;
    this._curVolume = 0.85;
    this._curEqGains = [0, 0, 0, 0, 0];
    this._curEqFreqs = FO_DEF_FREQS;
    this._curEqQs = FO_DEF_QS;
    this._curSpecSmooth = null;
    this._curLimCeiling = -0.3;

    // Interactive CRT EQ Chart state
    this._eqX = 0;
    this._eqY = 0;
    this._eqW = 1;
    this._eqH = 1;
    this._eqMidY = 0;
    this._eqDbScale = 1;
    this._eqLimTop = 0;
    this._eqLimSpan = 1;
    this._eqLimDrag = false;
    this._eqLimHover = false;
    this.eqDragBand = -1;
    this.eqHoverBand = -1;
    this._pipTab = 3;

    this._nodeX = new Float32Array(5);
    this._nodeY = new Float32Array(5);
    this._eqCurveY = new Float32Array(84);
    this._barSmooth = new Float32Array(32);
    this._holoRot = 0;
    this._foEnergy = 0;
    this._grainPats = Object.create(null);
    this._bdCanvas = null;
    this._bdKey = '';

    this.onAction = null;
    this.onEqDrag = null;
    this.onLimiterDrag = null;

    this.hits = Array.from({ length: 64 }, () => ({
      x: 0, y: 0, w: 0, h: 0, action: '', param: 0, minX: 0, maxX: 0, minY: 0, maxY: 0,
    }));
    this.hitCount = 0;
  }

  reset() {
    this._barSmooth.fill(0);
    this._foEnergy = 0;
    this.hitCount = 0;
    this.dragHitIdx = -1;
    this.hoverIdx = -1;
    this.eqDragBand = -1;
    this.eqHoverBand = -1;
    this._eqLimDrag = false;
    this._pipTab = 3;
  }

  releaseCaches() {
    this._grads.clear();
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

  /* ---------------- Atmosphere & Materials (cached; zero per-frame allocation) ---------------- */
  _grainPattern(ctx, kind) {
    let pat = this._grainPats[kind];
    if (!pat) {
      pat = ctx.createPattern(buildSonoraGrainTile(kind), 'repeat');
      this._grainPats[kind] = pat;
    }
    return pat;
  }

  _applyGrain(ctx, kind, x, y, w, h, r = 0, alpha = 1) {
    const pat = this._grainPattern(ctx, kind);
    if (!pat) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pat;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
    ctx.restore();
  }

  // Vault / wasteland interior stage: riveted bulkhead panels, caged work-lamp pools, concrete floor,
  // haze, baked contact shadow & vignette. Rendered once per size/tint and blitted.
  _drawVaultBackdrop(ctx, w, h, tint = 'vault') {
    const key = `${w | 0}x${h | 0}:${tint}`;
    if (this._bdKey !== key || !this._bdCanvas) {
      const dpr = Math.max(1, Math.min(3, ctx.getTransform ? ctx.getTransform().a : 1));
      const c = this._bdCanvas || document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * dpr));
      c.height = Math.max(1, Math.round(h * dpr));
      const g = c.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const T = {
        vault:   { top: '#151a14', bot: '#050604', lamp: 'rgba(255, 214, 150,', rivet: 'rgba(220, 230, 200,' },
        desert:  { top: '#1d150c', bot: '#070503', lamp: 'rgba(255, 190, 110,', rivet: 'rgba(240, 210, 170,' },
        diner:   { top: '#1a0d0e', bot: '#060304', lamp: 'rgba(255, 220, 190,', rivet: 'rgba(255, 220, 210,' },
        bunker:  { top: '#0e1316', bot: '#030405', lamp: 'rgba(190, 255, 225,', rivet: 'rgba(200, 230, 225,' },
      }[tint] || { top: '#151a14', bot: '#050604', lamp: 'rgba(255, 214, 150,', rivet: 'rgba(220, 230, 200,' };
      const bg = g.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, T.top); bg.addColorStop(1, T.bot);
      g.fillStyle = bg; g.fillRect(0, 0, w, h);

      // Bulkhead plates with rivet rows
      const floorY = h * 0.74;
      const plateW = Math.max(140, w / 7), plateH = floorY / 3;
      for (let py = 0; py < floorY; py += plateH) {
        for (let px = (Math.floor(py / plateH) % 2) * -plateW * 0.5; px < w; px += plateW) {
          g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 2;
          g.strokeRect(px + 1, py + 1, plateW - 2, plateH - 2);
          g.strokeStyle = `${T.rivet} 0.04)`; g.lineWidth = 1;
          g.beginPath(); g.moveTo(px + 3, py + 3); g.lineTo(px + plateW - 3, py + 3); g.stroke();
          g.fillStyle = `${T.rivet} 0.10)`;
          for (let k = 0; k < 6; k++) {
            const rx = px + 10 + k * ((plateW - 20) / 5);
            g.beginPath(); g.arc(rx, py + 9, 1.6, 0, Math.PI * 2); g.fill();
            g.beginPath(); g.arc(rx, py + plateH - 9, 1.6, 0, Math.PI * 2); g.fill();
          }
        }
      }
      // Concrete floor with expansion joints
      const fl = g.createLinearGradient(0, floorY, 0, h);
      fl.addColorStop(0, 'rgba(0,0,0,0.35)'); fl.addColorStop(1, 'rgba(0,0,0,0.7)');
      g.fillStyle = fl; g.fillRect(0, floorY, w, h - floorY);
      g.strokeStyle = `${T.rivet} 0.035)`; g.lineWidth = 1;
      for (let i = -10; i <= 10; i++) { g.beginPath(); g.moveTo(w * 0.5 + i * (w / 40), floorY); g.lineTo(w * 0.5 + i * (w / 6), h); g.stroke(); }
      g.beginPath(); g.moveTo(0, floorY); g.lineTo(w, floorY); g.stroke();

      // Caged work-lamp pools
      for (const fx of [0.14, 0.86]) {
        const lx = w * fx;
        const pool = g.createRadialGradient(lx, h * 0.06, 2, lx, h * 0.06, h * 0.7);
        pool.addColorStop(0, `${T.lamp} 0.30)`); pool.addColorStop(0.3, `${T.lamp} 0.08)`); pool.addColorStop(1, `${T.lamp} 0)`);
        g.fillStyle = pool; g.fillRect(lx - h * 0.7, 0, h * 1.4, h * 0.76);
        g.fillStyle = `${T.lamp} 0.9)`;
        g.beginPath(); g.arc(lx, h * 0.06, 4, 0, Math.PI * 2); g.fill();
        g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 1.2;
        g.beginPath(); g.arc(lx, h * 0.06, 8, 0, Math.PI * 2); g.stroke();
        g.beginPath(); g.moveTo(lx - 8, h * 0.06); g.lineTo(lx + 8, h * 0.06); g.moveTo(lx, h * 0.06 - 8); g.lineTo(lx, h * 0.06 + 8); g.stroke();
      }

      // Baked contact shadow under the 1040x540 hardware layout
      {
        const sc = Math.min((w - 28) / 1040, (h - 24) / 540, 1.48);
        const ox = Math.round((w - 1040 * sc) * 0.5), oy = Math.round((h - 540 * sc) * 0.5);
        g.save();
        g.shadowColor = 'rgba(0,0,0,0.85)'; g.shadowBlur = 46 * sc; g.shadowOffsetY = 22 * sc;
        g.fillStyle = '#000';
        g.beginPath(); g.roundRect(ox + 8, oy + 8, 1040 * sc - 16, 540 * sc - 16, 18 * sc); g.fill();
        g.restore();
      }

      const vg = g.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.25, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.8)');
      g.fillStyle = vg; g.fillRect(0, 0, w, h);
      const gp = this._grainPattern(g, 'hammered');
      if (gp) { g.globalAlpha = 0.55; g.fillStyle = gp; g.fillRect(0, 0, w, h); g.globalAlpha = 1; }

      this._bdCanvas = c;
      this._bdKey = key;
      this._bdLamp = T.lamp;
    }
    ctx.drawImage(this._bdCanvas, 0, 0, w, h);
    if (ambientBackdrop.enabled) {
      ctx.save();
      ctx.globalAlpha = 0.36;
      ambientBackdrop.render(ctx, w, h, this._foEnergy || 0, this._dt);
      ctx.restore();
    }

    // Floating dust in the lamp light (pre-allocated)
    if (!this._dustX) {
      const rnd = sonoraLcg(2077);
      this._dustX = new Float32Array(22); this._dustY = new Float32Array(22); this._dustS = new Float32Array(22);
      for (let i = 0; i < 22; i++) { this._dustX[i] = rnd(); this._dustY[i] = rnd(); this._dustS[i] = 0.3 + rnd() * 0.7; }
    }
    ctx.fillStyle = `${this._bdLamp} 0.24)`;
    for (let i = 0; i < 22; i++) {
      this._dustY[i] = (this._dustY[i] + this._dt * 0.005 * this._dustS[i]) % 1;
      const side = i % 2 === 0 ? 0.14 : 0.86;
      const mx = (side + (this._dustX[i] - 0.5) * 0.22 + Math.sin(this._time * 0.18 + i) * 0.01) * w;
      const my = this._dustY[i] * h * 0.74;
      const sz = 0.8 + this._dustS[i] * 1.2;
      ctx.fillRect(mx, my, sz, sz);
    }
  }

  // Horizontal louvered vent slots stamped into the chassis
  _drawLouvers(ctx, x, y, w, h, n = 4) {
    const gap = h / n;
    for (let i = 0; i < n; i++) {
      const sy = y + i * gap;
      ctx.fillStyle = 'rgba(0,0,0,0.62)';
      ctx.beginPath(); ctx.roundRect(x, sy, w, gap * 0.48, gap * 0.24); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.13)';
      ctx.fillRect(x + 2, sy + gap * 0.48, w - 4, 1);
    }
  }

  // 1950s faceted jewel pilot lamp; brightness from real decaying signal energy (dark in silence)
  _drawJewelLamp(ctx, cx, cy, r, rgb, level, label) {
    ctx.fillStyle = '#2a2a26';
    ctx.beginPath(); ctx.arc(cx, cy, r + 4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, r + 3.5, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    const on = Math.max(0, Math.min(1, level));
    if (on > 0.01) {
      ctx.globalAlpha = on * 0.5;
      ctx.fillStyle = `${rgb} 1)`;
      ctx.beginPath(); ctx.arc(cx, cy, r * 2.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 0.3 + on * 0.7;
    ctx.fillStyle = `${rgb} 1)`;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    // facet glints
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy); ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.beginPath(); ctx.arc(cx - r * 0.35, cy - r * 0.38, r * 0.22, 0, Math.PI * 2); ctx.fill();
    if (label) {
      ctx.font = '700 7.5px "SF Mono", ui-monospace, monospace';
      ctx.fillStyle = 'rgba(230, 225, 205, 0.7)';
      ctx.textAlign = 'center';
      ctx.fillText(label, cx, cy + r + 13);
    }
  }

  _toX(px) { return (px - this._offX) / (this._scale || 1); }
  _toY(py) { return (py - this._offY) / (this._scale || 1); }

  _addHit(x, y, w, h, action, param = 0, minX = 0, maxX = 0, minY = 0, maxY = 0) {
    if (this.hitCount >= this.hits.length) return -1;
    const idx = this.hitCount++;
    const s = this.hits[idx];
    s.x = x; s.y = y; s.w = w; s.h = h;
    s.action = action; s.param = param;
    s.minX = minX; s.maxX = maxX;
    s.minY = minY; s.maxY = maxY;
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
    let best = -1;
    let bestD2 = 19 * 19;
    for (let b = 0; b < 5; b++) {
      const ex = dx - this._nodeX[b];
      const ey = dy - this._nodeY[b];
      const d2 = ex * ex + ey * ey;
      if (d2 < bestD2) { bestD2 = d2; best = b; }
    }
    return best;
  }

  findEqBandAt(px, py) {
    return this._findEqBand(this._toX(px), this._toY(py));
  }

  _inEqPlot(dx, dy) {
    return dx >= this._eqX && dx <= this._eqX + this._eqW && dy >= this._eqY && dy <= this._eqY + this._eqH;
  }

  handlePointerMove(px, py) {
    const dx = this._toX(px);
    const dy = this._toY(py);

    if (this._eqLimDrag) {
      const u = (dy - this._eqLimTop) / Math.max(1, this._eqLimSpan);
      const nextDb = Math.max(-12, Math.min(-0.1, -u * 12));
      this.onLimiterDrag?.(Math.round(nextDb * 10) / 10);
      return true;
    }

    if (this.eqDragBand >= 0) {
      const uX = Math.max(0.01, Math.min(0.99, (dx - this._eqX) / Math.max(1, this._eqW)));
      const hz = Math.round(Math.pow(10, FO_EQ_MIN_L + uX * FO_EQ_SPAN_L));
      const db = Math.round(Math.max(-12, Math.min(12, (this._eqMidY - dy) / Math.max(0.1, this._eqDbScale))) * 2) / 2;
      this.onEqDrag?.(this.eqDragBand, db, hz);
      return true;
    }

    if (this.dragHitIdx >= 0 && this.dragHitIdx < this.hitCount) {
      const h = this.hits[this.dragHitIdx];
      if (h.action === 'volH') {
        const u = Math.max(0, Math.min(1, (dx - h.minX) / Math.max(1, h.maxX - h.minX)));
        this.onAction?.('setVolume', u);
        return true;
      }
      if (h.action === 'tapeH') {
        const u = Math.max(0, Math.min(1, (dx - h.minX) / Math.max(1, h.maxX - h.minX)));
        this.onAction?.('setTapeDrive', u);
        return true;
      }
    }

    this.eqHoverBand = this._findEqBand(dx, dy);
    const limY = this._eqLimTop + ((-this._curLimCeiling) / 12) * this._eqLimSpan;
    this._eqLimHover = this.eqHoverBand < 0 && this._inEqPlot(dx, dy) && Math.abs(dy - limY) < 7;
    this.hoverIdx = this._findHit(dx, dy);
    return this.eqHoverBand >= 0 || this._eqLimHover || this.hoverIdx >= 0;
  }

  handlePointerDown(px, py, shiftKey = false) {
    const dx = this._toX(px);
    const dy = this._toY(py);

    const bHit = this._findEqBand(dx, dy);
    if (bHit >= 0) {
      this.eqDragBand = bHit;
      this.handlePointerMove(px, py);
      return true;
    }

    const limY = this._eqLimTop + ((-this._curLimCeiling) / 12) * this._eqLimSpan;
    if (this._inEqPlot(dx, dy) && Math.abs(dy - limY) < 8) {
      this._eqLimDrag = true;
      this.handlePointerMove(px, py);
      return true;
    }

    if (shiftKey && this._inEqPlot(dx, dy)) {
      const uX = Math.max(0.01, Math.min(0.99, (dx - this._eqX) / Math.max(1, this._eqW)));
      const hz = Math.round(Math.pow(10, FO_EQ_MIN_L + uX * FO_EQ_SPAN_L));
      const db = Math.round(Math.max(-12, Math.min(12, (this._eqMidY - dy) / Math.max(0.1, this._eqDbScale))) * 2) / 2;
      let nearB = 0, nearD = 9e9;
      for (let i = 0; i < 5; i++) {
        const d = Math.abs(Math.log10(Math.max(20, this._curEqFreqs[i] || FO_DEF_FREQS[i])) - Math.log10(hz));
        if (d < nearD) { nearD = d; nearB = i; }
      }
      this.eqDragBand = nearB;
      this.onEqDrag?.(nearB, db, hz);
      return true;
    }

    const idx = this._findHit(dx, dy);
    if (idx < 0) return false;
    const h = this.hits[idx];
    if (h.action === 'volH' || h.action === 'tapeH') {
      this.dragHitIdx = idx;
      this.handlePointerMove(px, py);
      return true;
    }
    if (h.action === 'pipTab') {
      this._pipTab = Number(h.param) || 0;
      return true;
    }
    if (h.action === 'eqPreset' && typeof h.param === 'string' && h.param.includes('|')) {
      const [pName, idxStr] = h.param.split('|');
      this._lastRadioIdx = Number(idxStr) || 0;
      this.onAction?.('eqPreset', pName);
      return true;
    }
    if (h.action === 'soundfield') {
      const t = String(h.param || 'hall');
      this.onAction?.('setSoundfield', this._curSoundfield === t ? 'off' : t);
      return true;
    }
    this.onAction?.(h.action, h.param);
    return true;
  }

  handlePointerUp() {
    this.dragHitIdx = -1;
    this.eqDragBand = -1;
    this._eqLimDrag = false;
  }

  handleDoubleClick(px, py) {
    const dx = this._toX(px);
    const dy = this._toY(py);
    const bHit = this._findEqBand(dx, dy);
    if (bHit >= 0) {
      this.onEqDrag?.(bHit, 0, FO_DEF_FREQS[bHit], FO_DEF_QS[bHit]);
      return true;
    }
    return false;
  }

  handleWheel(px, py, deltaY) {
    const dx = this._toX(px);
    const dy = this._toY(py);
    const bHit = this._findEqBand(dx, dy);
    if (bHit < 0) return false;
    const curQ = this._curEqQs[bHit] || FO_DEF_QS[bHit];
    const nextQ = Math.round(Math.max(0.25, Math.min(8.0, curQ + (deltaY < 0 ? 0.15 : -0.15))) * 100) / 100;
    this.onEqDrag?.(bHit, null, null, nextQ);
    return true;
  }

  /* ---------------- Shared Fallout Hardware & Emboss Helpers ---------------- */
  _drawScrew(ctx, cx, cy, r = 5.5, angle = 0.4, brass = false) {
    ctx.save();
    ctx.fillStyle = brass ? '#7c5d22' : '#424741';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = brass ? '#241a08' : '#1b1d1b';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = brass ? '#d8b45c' : '#7c8277';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(angle) * r * 0.55, cy - Math.sin(angle) * r * 0.55);
    ctx.lineTo(cx + Math.cos(angle) * r * 0.55, cy + Math.sin(angle) * r * 0.55);
    ctx.stroke();
    ctx.restore();
  }

  // Embossed Molded Vault-Tec Cog-Ring & RobCo Atom Logos inside Plastic/Cast Metal Bezel
  _drawEmbossedVaultTec(ctx, cx, cy, scale = 1, light = true) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.fillStyle = light ? 'rgba(255,255,255,0.22)' : 'rgba(255,220,120,0.28)';
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1.4;
    // Outer cog teeth + wingbars
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillRect(-19, -2, 8, 4);
    ctx.fillRect(11, -2, 8, 4);
    ctx.font = '800 10px "Impact", "Arial Narrow", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = light ? 'rgba(255,255,255,0.20)' : '#d9ad38';
    ctx.fillText('VAULT-TEC', 25, 1);
    ctx.restore();
  }

  _drawEmbossedRobCo(ctx, x, y, darkBg = false) {
    ctx.save();
    // Stylized 3-fin atom arc + carved ROBCO lettering
    ctx.strokeStyle = darkBg ? 'rgba(255,220,140,0.38)' : 'rgba(24,26,22,0.52)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(x, y, 7, -Math.PI * 0.65, Math.PI * 0.65); ctx.stroke();
    ctx.fillStyle = darkBg ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.28)';
    ctx.font = '800 13px "Arial Narrow", "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('ROBCO  INDUSTRIES (TM)', x + 14, y + 1);
    ctx.fillStyle = darkBg ? 'rgba(0,0,0,0.65)' : 'rgba(42,46,38,0.68)';
    ctx.fillText('ROBCO  INDUSTRIES (TM)', x + 13, y);
    ctx.restore();
  }

  _drawEmbossedRedRocket(ctx, cx, cy) {
    ctx.save();
    ctx.translate(cx, cy);
    // Chrome Winged Rocket Silhouette
    ctx.fillStyle = this._lgrad(ctx, 'rrLogoChrome', 0, -14, 0, 14, [
      0, '#ffffff', 0.5, '#cbd5e1', 1, '#475569',
    ]);
    ctx.beginPath();
    ctx.moveTo(-42, 0);
    ctx.lineTo(18, -7);
    ctx.lineTo(42, 0);
    ctx.lineTo(18, 7);
    ctx.closePath();
    ctx.fill();
    // Tail fins
    ctx.beginPath();
    ctx.moveTo(-26, -4); ctx.lineTo(-42, -13); ctx.lineTo(-32, 0);
    ctx.moveTo(-26, 4); ctx.lineTo(-42, 13); ctx.lineTo(-32, 0);
    ctx.fill();
    ctx.font = '800 13px "Georgia", serif';
    ctx.fillStyle = '#fff5e4';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('RED ROCKET', 52, 0);
    ctx.restore();
  }

  _drawEmbossedWattz(ctx, x, y) {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(10, -8); ctx.lineTo(14, 4); ctx.lineTo(24, -4);
    ctx.stroke();
    ctx.font = '800 13px "Georgia", serif';
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('WATTZ ELECTRONICS', 34, 0);
    ctx.restore();
  }

  _drawEmbossedEnclave(ctx, cx, cy) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.stroke();
    for (let s = 0; s < 13; s++) {
      const a = (s / 13) * Math.PI * 2 - Math.PI * 0.5;
      ctx.fillStyle = '#facc15';
      ctx.fillRect(Math.cos(a) * 11 - 1, Math.sin(a) * 11 - 1, 2, 2);
    }
    ctx.font = '900 12px "Georgia", serif';
    ctx.fillStyle = '#fef08a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('E', 0, 1);
    ctx.font = '800 11px "Arial Narrow", "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('ENCLAVE // MODUS MAINFRAME', 22, 0);
    ctx.restore();
  }

  _drawCrtFrameAndScanlines(ctx, x, y, w, h, phosCol, bgHex, glowHex) {
    // Phosphor light spilling onto the chassis: faint idle glow of a powered tube + decaying music energy
    {
      const cx = x + w * 0.5, cy = y + h * 0.5;
      const sp = this._rgrad(ctx, `foSpill:${x}:${y}:${w}:${phosCol}`, cx, cy, Math.min(w, h) * 0.42, cx, cy, Math.max(w, h) * 0.66, [
        0, phosCol, 0.45, phosCol + '40', 1, phosCol + '00',
      ]);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.05 + this._foEnergy * 0.16;
      ctx.fillStyle = sp;
      ctx.fillRect(x - 60, y - 50, w + 120, h + 100);
      ctx.restore();
      const lip = this._lgrad(ctx, `foLip:${x}:${y}:${h}`, 0, y - 7, 0, y + h + 7, [
        0, 'rgba(0,0,0,0.72)', 0.5, 'rgba(0,0,0,0.40)', 1, 'rgba(255,255,255,0.18)',
      ]);
      ctx.strokeStyle = lip;
      ctx.lineWidth = 7;
      ctx.beginPath(); ctx.roundRect(x - 3.5, y - 3.5, w + 7, h + 7, 13); ctx.stroke();
    }
    const cg = this._lgrad(ctx, `foCrt:${x}:${y}:${bgHex}`, x, y, x, y + h, [
      0, '#010402', 0.5, bgHex, 1, '#010302',
    ]);
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.fill();

    // Phosphor inner vignette
    const vg = this._rgrad(ctx, `foCrtV:${x}:${y}:${glowHex}`, x + w * 0.5, y + h * 0.5, w * 0.15, x + w * 0.5, y + h * 0.5, w * 0.72, [
      0, glowHex, 1, 'rgba(0,0,0,0.48)',
    ]);
    ctx.fillStyle = vg;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.065)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(x + 4, y + 4, w - 8, h - 8, 8); ctx.stroke();

    ctx.strokeStyle = 'rgba(0,0,0,0.88)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.stroke();

    // Crisp horizontal phosphor scanlines + top curved glass highlight
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let sy = y + 6; sy < y + h - 4; sy += 3) {
      ctx.fillRect(x + 4, sy, w - 8, 1);
    }
    const gl = this._lgrad(ctx, `foCrtGl:${x}`, x, y + 2, x, y + h * 0.28, [
      0, 'rgba(255,255,255,0.10)', 1, 'rgba(255,255,255,0)',
    ]);
    ctx.fillStyle = gl;
    ctx.beginPath(); ctx.roundRect(x + 5, y + 3, w - 10, h * 0.24, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 9;
    ctx.beginPath(); ctx.roundRect(x + 9, y + 8, w - 18, h - 16, 16); ctx.stroke();
  }

  /* ---------------- Interactive Live CRT Parametric EQ Engine ---------------- */
  _evalBandDb(bandIdx, hz) {
    const fc = Math.max(20, Math.min(20000, this._curEqFreqs[bandIdx] || FO_DEF_FREQS[bandIdx]));
    const gain = this._curEqGains[bandIdx] || 0;
    const Q = Math.max(0.25, this._curEqQs[bandIdx] || FO_DEF_QS[bandIdx]);
    if (Math.abs(gain) < 0.01) return 0;
    const lr = Math.log2(Math.max(10, hz) / fc);
    if (bandIdx === 0) return gain / (1 + Math.exp(lr * 2.8));
    if (bandIdx === 4) return gain / (1 + Math.exp(-lr * 2.8));
    return gain * Math.exp(-0.5 * Math.pow(lr * Q * 2.0, 2));
  }

  _drawInteractiveEqChart(ctx, x, y, w, h, data, theme) {
    this._eqX = x; this._eqY = y; this._eqW = w; this._eqH = h;
    const midY = y + h * 0.5;
    const dbScale = (h * 0.44) / 12;
    this._eqMidY = midY;
    this._eqDbScale = dbScale;
    this._eqLimTop = y + 8;
    this._eqLimSpan = Math.max(40, h * 0.44);

    // Log-frequency Phosphor Grid Lines & dB markers
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1;
    ctx.font = '700 9px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = theme.dim;
    ctx.textAlign = 'center';

    for (let i = 0; i < FO_GRID_FREQS.length; i++) {
      const f = FO_GRID_FREQS[i];
      const gx = x + ((Math.log10(f) - FO_EQ_MIN_L) / FO_EQ_SPAN_L) * w;
      ctx.beginPath(); ctx.moveTo(gx, y + 4); ctx.lineTo(gx, y + h - 16); ctx.stroke();
      ctx.fillText(FO_GRID_LABELS[i], gx, y + h - 4);
    }

    ctx.textAlign = 'left';
    for (const db of [-6, 0, 6]) {
      const gy = midY - db * dbScale;
      ctx.strokeStyle = db === 0 ? theme.midGrid : theme.grid;
      ctx.beginPath(); ctx.moveTo(x + 2, gy); ctx.lineTo(x + w - 4, gy); ctx.stroke();
      ctx.fillText(db === 0 ? '0dB' : `${db > 0 ? '+' : ''}${db}`, x + 4, gy - 3);
    }

    // Live Post-EQ CRT Spectrum Fill
    const spec = data.specSmooth;
    const fArr = data.freqMain;
    const nBins = spec ? spec.length : fArr.length;
    const binHz = ((data.sampleRate || 48000) * 0.5) / nBins;
    const baseBot = y + h - 16;
    const specMax = h - 24;

    ctx.beginPath();
    ctx.moveTo(x, baseBot);
    for (let i = 0; i <= 83; i++) {
      const u = i / 83;
      const hz = Math.pow(10, FO_EQ_MIN_L + u * FO_EQ_SPAN_L);
      const bin = Math.min(nBins - 1, Math.max(1, (hz / binHz) | 0));
      const amp = spec ? spec[bin] : fArr[bin] / 255;
      ctx.lineTo(x + u * w, baseBot - amp * specMax);
    }
    ctx.lineTo(x + w, baseBot);
    ctx.closePath();
    ctx.fillStyle = theme.specFill;
    ctx.fill();

    // Pre-EQ dashed hairline if available
    if (data.specPre) {
      const sPre = data.specPre;
      const preLen = sPre.length;
      const preBinHz = ((data.sampleRate || 48000) * 0.5) / preLen;
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = theme.preLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) {
        const u = i / 60;
        const hz = Math.pow(10, FO_EQ_MIN_L + u * FO_EQ_SPAN_L);
        const bin = Math.min(preLen - 1, Math.max(1, (hz / preBinHz) | 0));
        const px = x + u * w, py = baseBot - sPre[bin] * specMax;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Combined 5-Band EQ Parametric Transfer Curve, Limiter & 5 Draggable Nodes (obeys EQ-Line toggle)
    if (this.showEqLine !== false) {
      ctx.beginPath();
      for (let i = 0; i <= 83; i++) {
        const u = i / 83;
        const hz = Math.pow(10, FO_EQ_MIN_L + u * FO_EQ_SPAN_L);
        let sumDb = 0;
        for (let b = 0; b < 5; b++) sumDb += this._evalBandDb(b, hz);
        const cy = Math.max(y + 6, Math.min(baseBot - 2, midY - sumDb * dbScale));
        this._eqCurveY[i] = cy;
        if (i === 0) ctx.moveTo(x + u * w, cy); else ctx.lineTo(x + u * w, cy);
      }
      ctx.save();
      ctx.strokeStyle = theme.glow;
      ctx.lineWidth = 6.0;
      ctx.globalAlpha = 0.24;
      ctx.stroke();
      ctx.strokeStyle = theme.curve;
      ctx.lineWidth = 2.4;
      ctx.globalAlpha = 1.0;
      ctx.stroke();
      ctx.restore();

      // Area between 0dB line and EQ curve
      ctx.lineTo(x + w, midY);
      ctx.lineTo(x, midY);
      ctx.closePath();
      ctx.fillStyle = theme.curveFill;
      ctx.fill();

      // Limiter Ceiling Draggable Dashed Line
      const limY = this._eqLimTop + ((-this._curLimCeiling) / 12) * this._eqLimSpan;
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = this._eqLimHover || this._eqLimDrag ? '#ff4f4f' : theme.limLine;
      ctx.lineWidth = this._eqLimHover || this._eqLimDrag ? 2 : 1.2;
      ctx.beginPath(); ctx.moveTo(x + 2, limY); ctx.lineTo(x + w - 4, limY); ctx.stroke();
      ctx.restore();
      ctx.font = '700 8.5px "SF Mono", ui-monospace, monospace';
      ctx.fillStyle = theme.limText;
      ctx.textAlign = 'right';
      ctx.fillText(`LIM ${this._curLimCeiling.toFixed(1)} dB`, x + w - 6, limY - 3);

      // 5 Draggable Interactive Parametric EQ Nodes
      for (let b = 0; b < 5; b++) {
        const freq = Math.max(24, Math.min(20000, this._curEqFreqs[b] || FO_DEF_FREQS[b]));
        const db = Math.max(-12, Math.min(12, this._curEqGains[b] || 0));
        const nx = x + ((Math.log10(freq) - FO_EQ_MIN_L) / FO_EQ_SPAN_L) * w;
        const ny = midY - db * dbScale;
        this._nodeX[b] = nx;
        this._nodeY[b] = ny;

        const hot = this.eqHoverBand === b || this.eqDragBand === b;
        ctx.fillStyle = hot ? '#ffffff' : theme.nodeFill;
        ctx.beginPath(); ctx.arc(nx, ny, hot ? 7 : 5.5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = theme.curve;
        ctx.lineWidth = hot ? 2.4 : 1.6;
        ctx.stroke();

        ctx.font = '700 9px "SF Mono", ui-monospace, monospace';
        ctx.fillStyle = theme.text;
        ctx.textAlign = 'center';
        ctx.fillText(`${FO_BAND_LABELS[b]} ${db > 0 ? '+' : ''}${db.toFixed(1)}`, nx, ny - 10);
      }
    }
  }

  _drawBakeliteButton(ctx, x, y, w, h, label, active, action, param, colMain = '#1e221e', colAct = '#1cff68', textCol = '#d8dfd3') {
    const idx = action ? this._addHit(x, y, w, h, action, param) : -1;
    const hovered = idx >= 0 && this.hoverIdx === idx;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath(); ctx.roundRect(x + 1, y + 2, w, h, 4); ctx.fill();

    ctx.fillStyle = this._lgrad(ctx, `bk:${x}:${y}:${h}:${hovered ? '#4a5047' : colMain}`, x, y, x, y + h, [
      0, hovered ? '#4a5047' : colMain, 1, '#111411',
    ]);
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 4); ctx.fill();
    ctx.strokeStyle = active ? colAct : (hovered ? '#cbd5e1' : '#575b53');
    ctx.lineWidth = active ? 1.5 : 1;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath(); ctx.roundRect(x + 2, y + 1.5, w - 4, h * 0.4, 3); ctx.fill();

    // Small status pilot LED
    ctx.fillStyle = active ? colAct : '#2c312c';
    ctx.beginPath(); ctx.arc(x + 8, y + h * 0.5, 2.5, 0, Math.PI * 2); ctx.fill();

    ctx.font = '700 9.5px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = active ? colAct : textCol;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w * 0.5 + 3, y + h * 0.5);
    ctx.restore();
  }

  render(ctx, w, h, mode, data, eqGains, eqFreqs, eqQs, trackTitle, volume = 0.85, dt = 0.01667, isPlaying = false) {
    this.hitCount = 0;
    this._dt = dt > 0.0005 && dt < 0.1 ? dt : 0.01667;
    this._time += this._dt;
    this._curSoundfield = data.soundfield || 'off';
    this._curPlaying = !!isPlaying;
    this._curVolume = volume;
    this._curEqGains = eqGains || [0, 0, 0, 0, 0];
    this._curEqFreqs = eqFreqs || FO_DEF_FREQS;
    this._curEqQs = eqQs || FO_DEF_QS;
    this._curSpecSmooth = data.specSmooth || null;
    this._curLimCeiling = Number.isFinite(data.limiterCeiling) ? data.limiterCeiling : -0.3;
    {
      const target = Math.min(1, (data.rmsLin || 0) * 4);
      const k = target > this._foEnergy ? 1 - Math.exp(-this._dt * 30) : 1 - Math.exp(-this._dt * 9);
      let e = this._foEnergy + (target - this._foEnergy) * k;
      if (e < 0.003) e = 0;
      this._foEnergy = e;
    }

    const dims = `${w}x${h}:${mode}`;
    if (this._gradDims !== dims) {
      this._gradDims = dims;
      this._grads.clear();
    }

    switch (mode) {
      case 'fallout-robco':      this._drawRobcoTerminal(ctx, w, h, data, trackTitle); break;
      case 'fallout-pipboy3000': this._drawPipBoyMkV(ctx, w, h, data, trackTitle); break;
      case 'fallout-amber-vegas':this._drawMojaveVegas(ctx, w, h, data, trackTitle); break;
      case 'fallout-redrocket':  this._drawRedRocket(ctx, w, h, data, trackTitle); break;
      case 'fallout-holotape':   this._drawWattzHolotape(ctx, w, h, data, trackTitle); break;
      case 'fallout-enclave':    this._drawEnclaveModus(ctx, w, h, data, trackTitle); break;
      default:                   this._drawRobcoTerminal(ctx, w, h, data, trackTitle); break;
    }
  }

  /* ========================================================================
     1. ROBCO UOS TERMINAL (Classic Olive/Beige Chassis + Vault-Tec/Poseidon/Nuka Decals)
     ======================================================================== */
  _drawRobcoTerminal(ctx, w, h, data, trackTitle) {
    this._drawVaultBackdrop(ctx, w, h, 'vault');

    const refW = 1040, refH = 540;
    const scale = Math.min((w - 28) / refW, (h - 24) / refH, 1.48);
    const ox = Math.round((w - refW * scale) * 0.5);
    const oy = Math.round((h - refH * scale) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = scale;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);

    // Heavy Olive-Drab Cast Steel RobCo Bezel Shell
    const shellG = this._lgrad(ctx, 'rcoShell', 0, 0, 0, refH, [
      0, '#6e7262', 0.12, '#53574a', 0.85, '#3b3f35', 1, '#292c24',
    ]);
    ctx.fillStyle = shellG;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 16); ctx.fill();
    this._applyGrain(ctx, 'hammered', 0, 0, refW, refH, 16);
    ctx.strokeStyle = '#8b917d'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 16); ctx.stroke();
    this._drawLouvers(ctx, 740, 12, 260, 22, 3);

    // Recessed inner frame
    ctx.fillStyle = '#252922';
    ctx.beginPath(); ctx.roundRect(20, 44, refW - 40, refH - 118, 12); ctx.fill();

    // Top Vent Slats + Embossed ROBCO Logo
    for (let v = 0; v < 18; v++) {
      ctx.fillStyle = '#181b15';
      ctx.fillRect(30 + v * 12, 16, 7, 14);
    }
    this._drawEmbossedRobCo(ctx, 275, 22, false);
    this._drawScrew(ctx, 14, 14); this._drawScrew(ctx, refW - 14, 14);
    this._drawScrew(ctx, 14, refH - 14); this._drawScrew(ctx, refW - 14, refH - 14);

    // P1 Phosphor Green CRT Monitor Screen + Right Status Pane
    this._drawCrtFrameAndScanlines(ctx, 32, 54, refW - 64, refH - 138, '#1cff68', '#021508', 'rgba(28, 255, 104, 0.16)');

    // Header inside CRT
    ctx.font = '700 11.5px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = '#22ff74';
    ctx.textAlign = 'left';
    ctx.fillText('ROBCO INDUSTRIES UNIFIED OPERATING SYSTEM  //  AUDIO SPECTROGRAPH v4.2', 50, 78);
    ctx.textAlign = 'right';
    ctx.fillText(`TRACK: ${(trackTitle || 'WASTELAND RADIO').slice(0, 28)}  |  LUFS ${data.lufs.toFixed(1)}`, refW - 52, 78);
    ctx.fillStyle = '#19b851';
    ctx.fillRect(48, 84, refW - 96, 2);

    // Left/Center Live Interactive Parametric EQ Chart (710 x 296)
    this._drawInteractiveEqChart(ctx, 48, 96, 680, 294, data, {
      grid: 'rgba(28, 255, 104, 0.14)',
      midGrid: 'rgba(28, 255, 104, 0.36)',
      dim: '#199844',
      specFill: 'rgba(28, 255, 104, 0.24)',
      preLine: 'rgba(130, 255, 165, 0.45)',
      curve: '#4dff88',
      glow: '#1cff68',
      curveFill: 'rgba(28, 255, 104, 0.14)',
      limLine: 'rgba(255, 160, 48, 0.72)',
      limText: '#ffae42',
      nodeFill: '#0b441f',
      text: '#7affaa',
    });

    // Right Termlink Telemetry & Radiation/Gain-Reduction Sub-Pane
    const px = 744, py = 96, pw = refW - 792, ph = 294;
    ctx.strokeStyle = '#179b44';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(px, py, pw, ph);

    const energy = Math.min(1, (data.rmsLin || 0) * 4);
    const cpm = Math.round(14 + energy * 185 + data.high * 90);
    ctx.font = '700 10.5px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = '#2cff78';
    ctx.textAlign = 'left';
    ctx.fillText('>> TERMLINK DIAGNOSTICS', px + 10, py + 20);
    ctx.fillText(`RAD/GEIGER: ${cpm} CPM`, px + 10, py + 44);
    ctx.fillText(`PEAK dBFS : ${data.truePeak.toFixed(1)} dB`, px + 10, py + 62);
    ctx.fillText(`PHASE CORR: ${(data.corr >= 0 ? '+' : '') + data.corr.toFixed(2)}`, px + 10, py + 80);
    ctx.fillText(`SOUNDFIELD: ${String(data.soundfield || 'off').toUpperCase()}`, px + 10, py + 98);
    ctx.fillText(`BASS/MID/HI: ${Math.round(data.bass * 100)}/${Math.round(data.mid * 100)}/${Math.round(data.high * 100)}`, px + 10, py + 116);

    // Mini Terminal Waveform Scope
    ctx.strokeRect(px + 10, py + 132, pw - 20, 74);
    const tL = data.timeL;
    ctx.strokeStyle = '#4dff88';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const sx = px + 12 + (i / 48) * (pw - 24);
      const sy = py + 169 - (tL[((i / 48) * 511) | 0] || 0) * 28;
      if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    ctx.fillStyle = '#199844';
    ctx.font = '700 9.5px "SF Mono", ui-monospace, monospace';
    ctx.fillText('DRAG NODES: GAIN & FREQ', px + 10, py + 226);
    ctx.fillText('WHEEL: Q  |  SHIFT+CLK: GRAB', px + 10, py + 242);
    ctx.fillText('DBL-CLK NODE: RESET BAND', px + 10, py + 258);
    ctx.fillText('[MEM OK // 64KB ROBCO]', px + 10, py + 278);

    // Lower Chassis Tactile Bakelite Keys, Output Slider
    const by = refH - 56;
    this._drawBakeliteButton(ctx, 32, by, 86, 32, this._curPlaying ? 'PAUSE' : 'PLAY', this._curPlaying, 'playPause');
    this._drawBakeliteButton(ctx, 126, by, 76, 32, 'DBFB', data.dbfb, 'dbfb');
    this._drawBakeliteButton(ctx, 210, by, 76, 32, 'DSEE', data.dsee, 'dsee');
    this._drawBakeliteButton(ctx, 294, by, 82, 32, 'HALL', data.soundfield === 'hall', 'soundfield', 'hall');
    this._drawBakeliteButton(ctx, 384, by, 82, 32, 'ARENA', data.soundfield === 'stadium', 'soundfield', 'stadium');
    this._drawBakeliteButton(ctx, 474, by, 82, 32, 'PINK', false, 'pink');
    this._drawBakeliteButton(ctx, 564, by, 84, 32, 'FLAT EQ', false, 'eqPreset', 'flat');

    // Interactive Volume Slider
    const vx = 668, vw = 190;
    this._addHit(vx - 6, by - 4, vw + 12, 40, 'volH', 0, vx, vx + vw);
    ctx.fillStyle = '#151814';
    ctx.fillRect(vx, by + 13, vw, 7);
    ctx.fillStyle = '#22ff74';
    ctx.fillRect(vx, by + 13, vw * this._curVolume, 7);
    ctx.fillStyle = '#d1d5db';
    ctx.fillRect(vx + vw * this._curVolume - 5, by + 6, 10, 21);
    ctx.font = '700 9px "SF Mono", monospace';
    ctx.fillStyle = '#cbd5c0';
    ctx.textAlign = 'left';
    ctx.fillText(`OUT VOL ${Math.round(this._curVolume * 100)}%`, vx, by + 5);

    this._drawJewelLamp(ctx, 912, by + 14, 8, 'rgba(60, 255, 120,', this._foEnergy * 1.4, 'SIGNAL');
    this._drawJewelLamp(ctx, 970, by + 14, 8, 'rgba(255, 170, 50,', this._curPlaying ? 1 : 0, 'POWER');

    ctx.restore();
  }

  /* ========================================================================
     2. PIP-BOY 3000 MK V — VAULT 33 EDITION (TV Show / Fallout 4 Wrist Deck)
     ======================================================================== */
  _drawPipBoyMkV(ctx, w, h, data, trackTitle) {
    this._drawVaultBackdrop(ctx, w, h, 'vault');

    const refW = 1040, refH = 540;
    const scale = Math.min((w - 28) / refW, (h - 24) / refH, 1.48);
    const ox = Math.round((w - refW * scale) * 0.5);
    const oy = Math.round((h - refH * scale) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = scale;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);

    // Padded Tan Leather Cuff Straps peeking top & bottom/left
    ctx.fillStyle = '#4e3522';
    ctx.beginPath(); ctx.roundRect(14, 70, 32, refH - 140, 10); ctx.fill();
    ctx.beginPath(); ctx.roundRect(refW - 46, 70, 32, refH - 140, 10); ctx.fill();

    // Die-Cast Hammered Olive/Charcoal Pip-Boy Housing
    const pBg = this._lgrad(ctx, 'pbShell', 0, 0, 0, refH, [
      0, '#515a4b', 0.14, '#3d4539', 0.86, '#282d25', 1, '#1b1f19',
    ]);
    ctx.fillStyle = pBg;
    ctx.beginPath(); ctx.roundRect(38, 12, refW - 76, refH - 24, 32); ctx.fill();
    this._applyGrain(ctx, 'hammered', 38, 12, refW - 76, refH - 24, 32);
    ctx.strokeStyle = '#75806f'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.roundRect(38, 12, refW - 76, refH - 24, 32); ctx.stroke();
    // Stitched leather cuff texture
    this._applyGrain(ctx, 'polymer', 14, 70, 32, refH - 140, 10);
    this._applyGrain(ctx, 'polymer', refW - 46, 70, 32, refH - 140, 10);

    // Upper Recessed Rotary Knobs + Vacuum Filament Bulbs reactive to Bass
    const energy = Math.min(1, (data.rmsLin || 0) * 4);
    for (let t = 0; t < 2; t++) {
      const bx = 94 + t * 56, by = 52;
      ctx.fillStyle = '#1b1d1a';
      ctx.beginPath(); ctx.roundRect(bx - 12, by - 16, 24, 34, 8); ctx.fill();
      ctx.fillStyle = t === 0 ? `rgba(255, 165, 50, ${0.45 + data.bass * 0.55})` : `rgba(56, 255, 128, ${0.45 + energy * 0.55})`;
      ctx.beginPath(); ctx.arc(bx, by, 7, 0, Math.PI * 2); ctx.fill();
    }

    // Embossed Cast PIP-BOY 3000 MK V & Vault-Tec Cog Logo
    this._drawEmbossedVaultTec(ctx, 415, 42, 0.9, true);
    ctx.font = '800 15px "Impact", "Arial Narrow", sans-serif';
    ctx.fillStyle = '#d1d5c8';
    ctx.textAlign = 'right';
    ctx.fillText('PIP-BOY 3000 MK V', refW - 92, 46);

    // Inner Beveled Screen Surround + Ribbed Speaker Grille on Left
    ctx.fillStyle = '#181a17';
    for (let g = 0; g < 9; g++) {
      ctx.fillRect(68, 160 + g * 18, 72, 9);
    }

    // Vault-Green Phosphor Screen (680 x 344)
    const sx = 178, sy = 76, sw = 684, sh = 356;
    this._drawCrtFrameAndScanlines(ctx, sx, sy, sw, sh, '#16ff6c', '#031c0a', 'rgba(22, 255, 108, 0.18)');

    // Signature Clickable Pip-Boy Tab Navigation Strip (STAT | INV | DATA | EQ-SPEC | RADIO)
    const tabs = ['STAT', 'INV', 'DATA', 'EQ-SPEC', 'RADIO'];
    ctx.font = '800 12px "SF Mono", ui-monospace, monospace';
    for (let i = 0; i < tabs.length; i++) {
      const tx = sx + 58 + i * 134;
      const isAct = i === this._pipTab;
      this._addHit(tx - 52, sy + 11, 104, 24, 'pipTab', i);
      if (isAct) {
        ctx.fillStyle = 'rgba(22, 255, 108, 0.24)';
        ctx.fillRect(tx - 44, sy + 13, 88, 21);
        ctx.strokeStyle = '#4dff8c'; ctx.lineWidth = 1.4;
        ctx.strokeRect(tx - 44, sy + 13, 88, 21);
      }
      ctx.fillStyle = isAct ? '#98ffc0' : '#1db954';
      ctx.textAlign = 'center';
      ctx.fillText(tabs[i], tx, sy + 28);
    }
    ctx.fillStyle = '#19b851';
    ctx.fillRect(sx + 16, sy + 40, sw - 32, 1.5);

    const cx = sx + 18, cy = sy + 50, cw = sw - 36, ch = sh - 96;
    if (this._pipTab === 3) {
      // Tab 3: Interactive CRT Parametric EQ Chart Inside Pip-Boy Display
      this._drawInteractiveEqChart(ctx, cx, cy, cw, ch, data, {
        grid: 'rgba(22, 255, 108, 0.14)',
        midGrid: 'rgba(22, 255, 108, 0.36)',
        dim: '#199844',
        specFill: 'rgba(22, 255, 108, 0.24)',
        preLine: 'rgba(130, 255, 165, 0.48)',
        curve: '#64ff9d',
        glow: '#16ff6c',
        curveFill: 'rgba(22, 255, 108, 0.14)',
        limLine: 'rgba(255, 190, 58, 0.72)',
        limText: '#ffd166',
        nodeFill: '#0b441f',
        text: '#92ffbb',
      });
    } else {
      // Non-EQ screen active: disable hidden EQ chart hit targets deterministically
      this._eqX = 0; this._eqY = 0; this._eqW = 0; this._eqH = 0;
      this._nodeX.fill(-9999); this._nodeY.fill(-9999);

      if (this._pipTab === 0) {
        // Tab 0: STAT — Vault-Tec Biometrics + Live Mastering S.P.E.C.I.A.L. Telemetry
        const vx0 = cx + 10, vy0 = cy + 6, vw0 = 204, vh0 = ch - 14;
        ctx.fillStyle = 'rgba(22, 255, 108, 0.08)';
        ctx.fillRect(vx0, vy0, vw0, vh0);
        ctx.strokeStyle = 'rgba(44, 255, 126, 0.35)';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(vx0, vy0, vw0, vh0);

        // Vault-Boy Stylized Phosphor Emblem + Animated Pulse ECG
        const bx = vx0 + vw0 * 0.5, by0 = vy0 + 58;
        const bob = Math.sin((performance.now() * 0.004)) * 2 + (data.bass || 0) * 5;
        ctx.strokeStyle = '#64ff9d'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.arc(bx, by0 - bob, 20, 0, Math.PI * 2); ctx.stroke(); // Head
        ctx.beginPath();
        ctx.arc(bx, by0 - bob + 3, 11, 0.2, Math.PI - 0.2); // Smile
        ctx.stroke();
        ctx.fillStyle = '#64ff9d';
        ctx.fillRect(bx - 7, by0 - bob - 7, 4, 4);
        ctx.fillRect(bx + 3, by0 - bob - 7, 4, 4);
        // Vault Suit Shoulders & Raised Thumbs-Up Silhouette
        ctx.beginPath();
        ctx.moveTo(bx - 30, by0 + 62 - bob);
        ctx.lineTo(bx - 24, by0 + 24 - bob);
        ctx.lineTo(bx + 24, by0 + 24 - bob);
        ctx.lineTo(bx + 34, by0 + 58 - bob);
        ctx.lineTo(bx + 48, by0 + 36 - bob);
        ctx.stroke();

        // Live Audio ECG Waveform at bottom of biometric frame
        const tL = data.timeL;
        ctx.strokeStyle = '#2cff7e'; ctx.lineWidth = 1.8;
        ctx.beginPath();
        for (let i = 0; i <= 48; i++) {
          const px = vx0 + 10 + (i / 48) * (vw0 - 20);
          const s = tL ? tL[((i / 48) * 511) | 0] : 0;
          const py = vy0 + vh0 - 38 - s * 22;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.font = '700 9.5px "SF Mono", monospace';
        ctx.fillStyle = '#4dff8c'; ctx.textAlign = 'center';
        ctx.fillText('RESIDENT ACOUSTIC VITALS', bx, vy0 + vh0 - 12);

        // Right Column: 7 Live S.P.E.C.I.A.L. Audio Meters
        const lufsN = Math.max(0, Math.min(1, ((Number.isFinite(data.lufs) ? data.lufs : -48) + 52) / 48));
        const peakN = Math.max(0, Math.min(1, ((Number.isFinite(data.truePeak) ? data.truePeak : -60) + 48) / 48));
        const dynDb = Math.max(0, (Number.isFinite(data.truePeak) && Number.isFinite(data.lufs)) ? (data.truePeak - data.lufs) : 8);
        const dynN = Math.max(0, Math.min(1, dynDb / 22));
        const corrN = Math.max(0, Math.min(1, Number.isFinite(data.corr) ? (data.corr + 1) * 0.5 : 0.85));
        const meters = [
          ['S // SUB WEIGHT', Math.min(1, (data.bass || 0) * 1.4), `${Math.round((data.bass || 0) * 100)}%`],
          ['P // PRESENCE AIR', Math.min(1, (data.high || 0) * 1.6), `${Math.round((data.high || 0) * 100)}%`],
          ['E // ENERGY RMS', Math.min(1, (data.rmsLin || 0) * 4.5), `${Math.round((data.rmsLin || 0) * 400)}%`],
          ['C // CREST DYNAMICS', dynN, `${dynDb.toFixed(1)} dB`],
          ['I // INTEGRATED LUFS', lufsN, `${(Number.isFinite(data.lufs) ? data.lufs : -60).toFixed(1)} LU`],
          ['A // ANTI-CLIP PEAK', peakN, `${(Number.isFinite(data.truePeak) ? data.truePeak : -60).toFixed(1)} dB`],
          ['L // PHASE CORREL', corrN, `${(Number.isFinite(data.corr) ? data.corr : 1).toFixed(2)}`],
        ];
        const mx = vx0 + vw0 + 18, mw = cw - vw0 - 36;
        for (let m = 0; m < meters.length; m++) {
          const my = cy + 12 + m * 35;
          const [lbl, norm, valStr] = meters[m];
          ctx.font = '700 10.5px "SF Mono", monospace';
          ctx.fillStyle = '#7cffaf'; ctx.textAlign = 'left';
          ctx.fillText(lbl, mx, my);
          ctx.textAlign = 'right'; ctx.fillStyle = '#a7ffcb';
          ctx.fillText(valStr, mx + mw, my);
          ctx.fillStyle = 'rgba(22, 255, 108, 0.14)';
          ctx.fillRect(mx, my + 6, mw, 11);
          const segs = 22, lit = Math.round(norm * segs);
          for (let s = 0; s < lit; s++) {
            ctx.fillStyle = s > 18 ? '#ffd166' : '#2cff7e';
            ctx.fillRect(mx + 2 + s * ((mw - 4) / segs), my + 8, (mw - 4) / segs - 2, 7);
          }
        }
      } else if (this._pipTab === 1) {
        // Tab 1: INV — Interactive DSP Module Inventory (Click rows to toggle/engage!)
        const items = [
          ['[+] DBFB SUBHARMONIC COIL', data.dbfb ? 'ENGAGED (+4.5dB)' : 'BYPASS', !!data.dbfb, 'dbfb', 0],
          ['[+] DSEE-HX HARMONIC EXCITER', data.dsee ? 'ACTIVE (96kHz)' : 'BYPASS', !!data.dsee, 'dsee', 0],
          ['[+] ACOUSTIC SPACE CONVOLVER', String(data.soundfield || 'off').toUpperCase(), data.soundfield !== 'off', 'soundfield', data.soundfield === 'hall' ? 'off' : 'hall'],
          ['[+] PARAMETRIC CRT EQ CURVE', '5-BAND ACTIVE', true, 'pipTab', 3],
          ['[+] TAPE HYSTERESIS COIL', `${Math.round((data.tapeDrive || 0) * 100)}% DRIVE`, (data.tapeDrive || 0) > 0.05, 'pipTab', 4],
          ['[+] PINK NOISE CAL GENERATOR', '20Hz-20kHz REF', false, 'pink', 0],
        ];
        const lw = cw * 0.62;
        for (let r = 0; r < items.length; r++) {
          const [name, stat, act, actId, param] = items[r];
          const ry = cy + 10 + r * 40;
          this._addHit(cx + 8, ry, lw - 12, 34, actId, param);
          ctx.fillStyle = act ? 'rgba(22, 255, 108, 0.18)' : 'rgba(22, 255, 108, 0.05)';
          ctx.fillRect(cx + 8, ry, lw - 12, 34);
          if (act) {
            ctx.strokeStyle = 'rgba(44, 255, 126, 0.48)'; ctx.lineWidth = 1;
            ctx.strokeRect(cx + 8, ry, lw - 12, 34);
          }
          ctx.font = '700 11px "SF Mono", monospace';
          ctx.textAlign = 'left'; ctx.fillStyle = act ? '#98ffc0' : '#25b858';
          ctx.fillText(name, cx + 18, ry + 21);
          ctx.textAlign = 'right'; ctx.fillStyle = act ? '#ffd166' : '#1b8a42';
          ctx.fillText(stat, cx + lw - 14, ry + 21);
        }
        // Right Hardware Schematic Box
        const rx0 = cx + lw + 10, rw0 = cw - lw - 18;
        ctx.fillStyle = 'rgba(22, 255, 108, 0.07)';
        ctx.fillRect(rx0, cy + 10, rw0, ch - 20);
        ctx.strokeStyle = 'rgba(44, 255, 126, 0.35)';
        ctx.strokeRect(rx0, cy + 10, rw0, ch - 20);
        ctx.font = '800 11px "SF Mono", monospace';
        ctx.fillStyle = '#7cffaf'; ctx.textAlign = 'center';
        ctx.fillText('ROBCO AUDIO-BUS MK V', rx0 + rw0 * 0.5, cy + 32);
        ctx.font = '700 10px "SF Mono", monospace';
        ctx.fillStyle = '#3de078'; ctx.textAlign = 'left';
        ctx.fillText('CLICK ROW TO TOGGLE', rx0 + 14, cy + 56);
        ctx.fillText(`OUT GAIN : ${Math.round(this._curVolume * 100)}%`, rx0 + 14, cy + 88);
        ctx.fillText(`SPACE    : ${String(data.soundfield || 'off').toUpperCase()}`, rx0 + 14, cy + 112);
        ctx.fillText(`TRUE PK  : ${(Number.isFinite(data.truePeak) ? data.truePeak : -60).toFixed(1)} dBTP`, rx0 + 14, cy + 136);
        ctx.fillText(`PITCH    : ${data.pitch?.label || 'ANALYZING'}`, rx0 + 14, cy + 160);
        ctx.fillText(`VAULT ID : 33-LOS_ANG`, rx0 + 14, cy + 196);
        ctx.fillText(`STATUS   : NOMINAL`, rx0 + 14, cy + 220);
      } else if (this._pipTab === 2) {
        // Tab 2: DATA — High-Density 32-Band Phosphor Spectrum + Harmonic Readout
        const spec = data.specSmooth;
        const fArr = data.freqMain;
        const nBins = spec ? spec.length : (fArr ? fArr.length : 128);
        const bw = (cw - 24) / 32;
        const attA = 1 - Math.exp(-this._dt * 32);
        const relA = 1 - Math.exp(-this._dt * 26);
        ctx.fillStyle = 'rgba(22, 255, 108, 0.06)';
        ctx.fillRect(cx + 8, cy + 8, cw - 16, 152);
        for (let i = 0; i < 32; i++) {
          const bin = Math.min(nBins - 1, Math.max(1, ((i / 32) * (nBins * 0.45)) | 0));
          const raw = spec ? spec[bin] : (fArr ? fArr[bin] / 255 : 0);
          let lvl = this._barSmooth[i] + (raw - this._barSmooth[i]) * (raw > this._barSmooth[i] ? attA : relA);
          if (lvl < 0.002) lvl = 0;
          this._barSmooth[i] = lvl;
          const bh = lvl * 136;
          if (bh < 0.75) continue;
          ctx.fillStyle = lvl > 0.78 ? '#ffd166' : '#2cff7e';
          ctx.fillRect(cx + 14 + i * bw, cy + 154 - bh, bw - 3, bh);
        }
        ctx.font = '700 11px "SF Mono", monospace';
        ctx.fillStyle = '#7cffaf'; ctx.textAlign = 'left';
        ctx.fillText(`HARMONIC FUNDAMENTAL : ${data.pitch?.label || '---'}`, cx + 12, cy + 184);
        ctx.fillText(`SPECTRAL BALANCE     : BASS ${Math.round((data.bass || 0) * 100)}%  |  MID ${Math.round((data.mid || 0) * 100)}%  |  HIGH ${Math.round((data.high || 0) * 100)}%`, cx + 12, cy + 208);
        ctx.fillStyle = '#3de078';
        ctx.fillText(`ACTIVE SOURCE LOG    : ${(trackTitle || 'VAULT AUDIO TAPE').slice(0, 44).toUpperCase()}`, cx + 12, cy + 232);
        ctx.fillText(`MASTER TELEMETRY     : ${data.lufs.toFixed(1)} LUFS  //  PEAK ${data.truePeak.toFixed(1)} dBTP  //  DBFB ${data.dbfb ? 'ON' : 'OFF'}`, cx + 12, cy + 252);
      } else {
        // Tab 4: RADIO — Interactive Wasteland FM Dial & Station EQ Presets
        const stations = [
          { freq: '98.3 MHz', name: 'DIAMOND CITY RADIO', desc: 'HI-FI CLEAR PRESENCE', preset: 'sonyClear', norm: 0.51 },
          { freq: '101.5 MHz', name: 'RADIO NEW VEGAS', desc: 'WARM VINTAGE LOUNGE', preset: 'warm', norm: 0.68 },
          { freq: '94.7 MHz', name: 'GALAXY NEWS RADIO', desc: 'CRISP BROADCAST VOCAL', preset: 'vocal', norm: 0.34 },
          { freq: '103.1 MHz', name: 'ENCLAVE CLASSICAL', desc: 'REFERENCE FLAT SIGNAL', preset: 'flat', norm: 0.76 },
          { freq: '89.5 MHz', name: 'RAIDER BASSLAND FM', desc: 'HEAVY SUBHARMONICS', preset: 'sub', norm: 0.08 },
          { freq: '106.9 MHz', name: 'VAULT-TEC LULLABY', desc: 'GENTLE NIGHT CURVE', preset: 'lateNight', norm: 0.94 },
        ];
        // Live Phosphor Radio Frequency Dial Ruler (Top Bar)
        const dx0 = cx + 10, dy0 = cy + 6, dw0 = cw - 20, dh0 = 54;
        ctx.fillStyle = 'rgba(22, 255, 108, 0.09)';
        ctx.fillRect(dx0, dy0, dw0, dh0);
        ctx.strokeStyle = '#2cff7e'; ctx.lineWidth = 1;
        ctx.strokeRect(dx0, dy0, dw0, dh0);
        for (let k = 0; k <= 20; k++) {
          const tx = dx0 + 18 + (k / 20) * (dw0 - 36);
          ctx.fillStyle = k % 5 === 0 ? '#7cffaf' : '#1db954';
          ctx.fillRect(tx, dy0 + dh0 - (k % 5 === 0 ? 16 : 9), 1.5, k % 5 === 0 ? 14 : 7);
        }
        const curIdx = this._lastRadioIdx ?? 0;
        const needleX = dx0 + 18 + (stations[curIdx]?.norm ?? 0.5) * (dw0 - 36);
        ctx.fillStyle = '#ffd166';
        ctx.fillRect(needleX - 1.5, dy0 + 4, 3, dh0 - 8);
        ctx.font = '800 10.5px "SF Mono", monospace';
        ctx.fillStyle = '#98ffc0'; ctx.textAlign = 'left';
        ctx.fillText(`TUNER: ${stations[curIdx]?.freq || '98.3 MHz'} — ${stations[curIdx]?.name || 'SIGNAL LOCKED'}`, dx0 + 14, dy0 + 21);

        // Live Broadcast Carrier Scope on Right side + Clickable Stations on Left
        const lw = cw * 0.68;
        for (let s = 0; s < stations.length; s++) {
          const st = stations[s];
          const ry = cy + 68 + s * 32;
          const isCur = s === curIdx;
          this._addHit(cx + 10, ry, lw - 12, 28, 'eqPreset', `${st.preset}|${s}`);
          ctx.fillStyle = isCur ? 'rgba(22, 255, 108, 0.24)' : 'rgba(22, 255, 108, 0.06)';
          ctx.fillRect(cx + 10, ry, lw - 12, 28);
          if (isCur) { ctx.strokeStyle = '#4dff8c'; ctx.strokeRect(cx + 10, ry, lw - 12, 28); }
          ctx.font = '700 10.5px "SF Mono", monospace';
          ctx.textAlign = 'left';
          ctx.fillStyle = isCur ? '#ffd166' : '#2cff7e';
          ctx.fillText(`${isCur ? '▶' : ' '} ${st.freq}`, cx + 18, ry + 18);
          ctx.fillStyle = isCur ? '#b7ffd4' : '#64ff9d';
          ctx.fillText(st.name, cx + 104, ry + 18);
          ctx.textAlign = 'right'; ctx.fillStyle = '#25b858';
          ctx.fillText(st.desc, cx + lw - 12, ry + 18);
        }

        // Right Carrier Oscilloscope Box
        const sx0 = cx + lw + 10, sw0 = cw - lw - 20;
        ctx.fillStyle = 'rgba(22, 255, 108, 0.08)';
        ctx.fillRect(sx0, cy + 68, sw0, 188);
        ctx.strokeStyle = 'rgba(44, 255, 126, 0.35)';
        ctx.strokeRect(sx0, cy + 68, sw0, 188);
        const tL = data.timeL;
        ctx.strokeStyle = '#4dff8c'; ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i <= 40; i++) {
          const px = sx0 + 10 + (i / 40) * (sw0 - 20);
          const py = cy + 162 - (tL ? tL[((i / 40) * 511) | 0] : 0) * 58;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.font = '700 9.5px "SF Mono", monospace';
        ctx.fillStyle = '#7cffaf'; ctx.textAlign = 'center';
        ctx.fillText('FM CARRIER SCOPE', sx0 + sw0 * 0.5, cy + 88);
        ctx.fillStyle = '#ffd166';
        ctx.fillText('CLICK STATION TO EQ', sx0 + sw0 * 0.5, cy + 244);
      }
    }

    // Signature Pip-Boy Lower Status Bar (HP / RAD / SIGNAL)
    ctx.fillStyle = 'rgba(22, 255, 108, 0.16)';
    ctx.fillRect(sx + 18, sy + sh - 36, 175, 22);
    ctx.fillRect(sx + 205, sy + sh - 36, 260, 22);
    ctx.fillRect(sx + 477, sy + sh - 36, 189, 22);
    ctx.font = '700 10px "SF Mono", monospace';
    ctx.fillStyle = '#4dff8c';
    ctx.textAlign = 'left';
    ctx.fillText(`V33 HP ${(98 - data.bass * 6).toFixed(0)}/100`, sx + 26, sy + sh - 21);
    ctx.fillText(`RADIO: ${(trackTitle || 'DIAMOND CITY').slice(0, 18)}`, sx + 214, sy + sh - 21);
    ctx.fillText(`RAD/PK ${data.truePeak.toFixed(1)}dB`, sx + 486, sy + sh - 21);

    // Right Thumb-Wheel Dial Column + Bottom Hardware Switches
    const rx = 886;
    ctx.fillStyle = '#1b1f19';
    ctx.beginPath(); ctx.roundRect(rx + 18, 92, 54, 210, 10); ctx.fill();
    for (let r = 0; r < 14; r++) {
      ctx.fillStyle = r % 2 ? '#51584d' : '#2a2e28';
      ctx.fillRect(rx + 22, 102 + r * 14, 46, 8);
    }
    this._drawBakeliteButton(ctx, rx, 322, 92, 32, 'PREV TRK', false, 'prev');
    this._drawBakeliteButton(ctx, rx, 362, 92, 32, 'NEXT TRK', false, 'next');
    this._drawBakeliteButton(ctx, rx, 402, 92, 32, this._curPlaying ? 'PAUSE' : 'PLAY', this._curPlaying, 'playPause');

    const by = refH - 64;
    this._drawBakeliteButton(ctx, 178, by, 76, 30, 'DBFB', data.dbfb, 'dbfb');
    this._drawBakeliteButton(ctx, 262, by, 76, 30, 'DSEE', data.dsee, 'dsee');
    this._drawBakeliteButton(ctx, 346, by, 80, 30, 'HALL', data.soundfield === 'hall', 'soundfield', 'hall');
    this._drawBakeliteButton(ctx, 434, by, 80, 30, 'JAZZ', data.soundfield === 'jazz', 'soundfield', 'jazz');
    this._drawBakeliteButton(ctx, 522, by, 82, 30, 'PINK CAL', false, 'pink');

    const vx = 626, vw = 236;
    this._addHit(vx - 6, by - 4, vw + 12, 38, 'volH', 0, vx, vx + vw);
    ctx.fillStyle = '#141813';
    ctx.fillRect(vx, by + 12, vw, 7);
    ctx.fillStyle = '#2cff7e';
    ctx.fillRect(vx, by + 12, vw * this._curVolume, 7);
    ctx.fillStyle = '#cbd5c0';
    ctx.fillRect(vx + vw * this._curVolume - 5, by + 5, 10, 21);
    ctx.font = '700 9px "SF Mono", monospace';
    ctx.fillStyle = '#d1d5c8';
    ctx.fillText(`PIP-AUDIO ${Math.round(this._curVolume * 100)}%`, vx, by + 5);

    this._drawScrew(ctx, 64, 34); this._drawScrew(ctx, refW - 64, 34);
    this._drawScrew(ctx, 64, refH - 34); this._drawScrew(ctx, refW - 64, refH - 34);
    ctx.restore();
  }

  /* ========================================================================
     3. MOJAVE LUCKY 38 — AMBER P3 TERMINAL (Fallout: New Vegas Brass Deco)
     ======================================================================== */
  _drawMojaveVegas(ctx, w, h, data, trackTitle) {
    this._drawVaultBackdrop(ctx, w, h, 'desert');

    const refW = 1040, refH = 540;
    const scale = Math.min((w - 28) / refW, (h - 24) / refH, 1.48);
    const ox = Math.round((w - refW * scale) * 0.5);
    const oy = Math.round((h - refH * scale) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = scale;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);

    // Art-Deco Brushed Bronze & Gunmetal Frame
    const frameG = this._lgrad(ctx, 'nvFrame', 0, 0, 0, refH, [
      0, '#3e352a', 0.14, '#241f18', 0.85, '#191510', 1, '#2b241c',
    ]);
    ctx.fillStyle = frameG;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 14); ctx.fill();
    this._applyGrain(ctx, 'brushed', 0, 0, refW, refH, 14);
    ctx.strokeStyle = '#c49a45'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 14); ctx.stroke();
    this._drawLouvers(ctx, 744, 12, 252, 22, 3);

    // Etched Gold Lucky 38 Nameplate + Embossed RobCo Crest
    ctx.fillStyle = '#18140e';
    ctx.fillRect(32, 12, 340, 26);
    ctx.strokeStyle = '#d4a644'; ctx.lineWidth = 1;
    ctx.strokeRect(32, 12, 340, 26);
    ctx.font = '800 11.5px "Georgia", serif';
    ctx.fillStyle = '#f3cb6b';
    ctx.textAlign = 'left';
    ctx.fillText('LUCKY 38  //  SECURITRON OS v1.4', 44, 29);

    this._drawEmbossedRobCo(ctx, 410, 25, true);

    // Warm Amber P3 CRT Display (976 x 358)
    this._drawCrtFrameAndScanlines(ctx, 32, 52, refW - 64, refH - 134, '#ffb224', '#180d02', 'rgba(255, 178, 36, 0.18)');

    ctx.font = '700 11.5px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = '#ffc145';
    ctx.textAlign = 'left';
    ctx.fillText('NEW VEGAS PENTHOUSE MAINFRAME  ·  MOJAVE TERMLINK EQ', 50, 76);
    ctx.textAlign = 'right';
    ctx.fillText(`${(trackTitle || 'RADIO NEW VEGAS').slice(0, 30)}  |  ${data.lufs.toFixed(1)} LUFS`, refW - 52, 76);
    ctx.fillStyle = '#c88212';
    ctx.fillRect(48, 82, refW - 96, 2);

    this._drawInteractiveEqChart(ctx, 48, 94, 672, 296, data, {
      grid: 'rgba(255, 178, 36, 0.15)',
      midGrid: 'rgba(255, 178, 36, 0.38)',
      dim: '#b87616',
      specFill: 'rgba(255, 178, 36, 0.24)',
      preLine: 'rgba(255, 224, 150, 0.45)',
      curve: '#ffce54',
      glow: '#ff9e1c',
      curveFill: 'rgba(255, 178, 36, 0.14)',
      limLine: 'rgba(255, 92, 68, 0.78)',
      limText: '#ff826c',
      nodeFill: '#4a2604',
      text: '#ffe099',
    });

    // Right Securitron MK II Audio Monitor Oscilloscope Faceplate inside CRT
    const sx = 736, sy = 94, sw = refW - 784, sh = 296;
    ctx.strokeStyle = '#c88212'; ctx.lineWidth = 1.4;
    ctx.strokeRect(sx, sy, sw, sh);
    ctx.font = '700 10.5px "SF Mono", monospace';
    ctx.fillStyle = '#ffc145';
    ctx.textAlign = 'center';
    ctx.fillText('SECURITRON MK-II BUS', sx + sw * 0.5, sy + 20);

    // Expressive Securitron Waveform Scope + Eyes pulsing to mid/high
    const cx = sx + sw * 0.5, cy = sy + 122;
    const eyeGlow = 0.55 + Math.min(0.45, data.high * 0.9);
    ctx.fillStyle = `rgba(255, 206, 84, ${eyeGlow})`;
    ctx.fillRect(cx - 56, cy - 36, 36, 18);
    ctx.fillRect(cx + 20, cy - 36, 36, 18);

    const tL = data.timeL;
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 56; i++) {
      const lx = sx + 20 + (i / 56) * (sw - 40);
      const ly = cy + 28 - (tL[((i / 56) * 511) | 0] || 0) * 32;
      if (i === 0) ctx.moveTo(lx, ly); else ctx.lineTo(lx, ly);
    }
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.font = '700 10px "SF Mono", monospace';
    ctx.fillStyle = '#e5a43b';
    ctx.fillText(`TAPE WARMTH: ${Math.round((data.tapeDrive || 0) * 100)}%`, sx + 14, sy + 210);
    ctx.fillText(`SOUNDFIELD : ${String(data.soundfield || 'off').toUpperCase()}`, sx + 14, sy + 230);
    ctx.fillText(`PITCH LOCK : ${data.pitch.label}`, sx + 14, sy + 250);
    ctx.fillText(`CHIPS VALID: YES (PLATINUM)`, sx + 14, sy + 272);

    // Brass Lower Controls + Interactive Tape Warmth & Master Sliders
    const by = refH - 58;
    this._drawBakeliteButton(ctx, 32, by, 82, 32, this._curPlaying ? 'PAUSE' : 'PLAY', this._curPlaying, 'playPause', 0, '#2a2216', '#ffc145');
    this._drawBakeliteButton(ctx, 122, by, 78, 32, 'DBFB', data.dbfb, 'dbfb', 0, '#2a2216', '#ffc145');
    this._drawBakeliteButton(ctx, 208, by, 78, 32, 'DSEE', data.dsee, 'dsee', 0, '#2a2216', '#ffc145');
    this._drawBakeliteButton(ctx, 294, by, 82, 32, 'PLATE', data.soundfield === 'plate', 'soundfield', 'plate', '#2a2216', '#ffc145');
    this._drawBakeliteButton(ctx, 384, by, 82, 32, 'HALL', data.soundfield === 'hall', 'soundfield', 'hall', '#2a2216', '#ffc145');
    this._drawBakeliteButton(ctx, 474, by, 82, 32, 'WARM EQ', false, 'eqPreset', 'warm', '#2a2216', '#ffc145');

    // Interactive Tape Drive Slider
    const tx = 582, tw = 165;
    this._addHit(tx - 6, by - 4, tw + 12, 40, 'tapeH', 0, tx, tx + tw);
    ctx.fillStyle = '#15120d';
    ctx.fillRect(tx, by + 14, tw, 6);
    ctx.fillStyle = '#ff9e1c';
    ctx.fillRect(tx, by + 14, tw * (data.tapeDrive || 0), 6);
    ctx.fillStyle = '#e5be64';
    ctx.fillRect(tx + tw * (data.tapeDrive || 0) - 4, by + 7, 8, 20);
    ctx.font = '700 9px "SF Mono", monospace';
    ctx.fillStyle = '#f3cb6b';
    ctx.fillText(`TUBE DRIVE ${Math.round((data.tapeDrive || 0) * 100)}%`, tx, by + 5);

    // Interactive Volume Slider
    const vx = 774, vw = 230;
    this._addHit(vx - 6, by - 4, vw + 12, 40, 'volH', 0, vx, vx + vw);
    ctx.fillStyle = '#15120d';
    ctx.fillRect(vx, by + 14, vw, 6);
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(vx, by + 14, vw * this._curVolume, 6);
    ctx.fillStyle = '#f8e6b8';
    ctx.fillRect(vx + vw * this._curVolume - 5, by + 7, 10, 20);
    ctx.fillText(`LUCKY MASTER ${Math.round(this._curVolume * 100)}%`, vx, by + 5);

    this._drawScrew(ctx, 16, 16, 5.5, 0.6, true); this._drawScrew(ctx, refW - 16, 16, 5.5, 0.2, true);
    this._drawScrew(ctx, 16, refH - 16, 5.5, 0.9, true); this._drawScrew(ctx, refW - 16, refH - 16, 5.5, 1.4, true);
    ctx.restore();
  }

  /* ========================================================================
     4. RED ROCKET / POSEIDON SERVICE DECK (Enamel Crimson Chrome + Quantum Blue CRT)
     ======================================================================== */
  _drawRedRocket(ctx, w, h, data, trackTitle) {
    this._drawVaultBackdrop(ctx, w, h, 'diner');

    const refW = 1040, refH = 540;
    const scale = Math.min((w - 28) / refW, (h - 24) / refH, 1.48);
    const ox = Math.round((w - refW * scale) * 0.5);
    const oy = Math.round((h - refH * scale) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = scale;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);

    // Classic 1950s Cherry-Red Baked Enamel Hood & Streamlined Cream Trim
    const enamelG = this._lgrad(ctx, 'rrShell', 0, 0, 0, refH, [
      0, '#cf242b', 0.14, '#a6141b', 0.84, '#7a0d13', 1, '#4c070a',
    ]);
    ctx.fillStyle = enamelG;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 22); ctx.fill();
    this._applyGrain(ctx, 'hammered', 0, 0, refW, refH, 22, 0.7);
    // Baked-enamel clearcoat reflection
    ctx.fillStyle = this._lgrad(ctx, 'rrClear', 0, 0, 0, 60, [0, 'rgba(255,255,255,0.22)', 1, 'rgba(255,255,255,0)']);
    ctx.beginPath(); ctx.roundRect(8, 4, refW - 16, 40, [18, 18, 6, 6]); ctx.fill();
    this._drawLouvers(ctx, 30, 12, 120, 22, 3);
    this._drawLouvers(ctx, 850, 12, 160, 22, 3);

    // Cream Center Pin-stripe Panel + Chrome Ribs
    ctx.fillStyle = '#efe4cc';
    ctx.beginPath(); ctx.roundRect(22, 46, refW - 44, refH - 116, 14); ctx.fill();
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 3; ctx.stroke();

    // Chrome Winged RED ROCKET Embossed Emblem Centered Top Hood
    this._drawEmbossedRedRocket(ctx, 435, 24);

    // Icy Nuka-Quantum Cyan Phosphor CRT Screen
    this._drawCrtFrameAndScanlines(ctx, 36, 58, refW - 72, refH - 140, '#38e8ff', '#021622', 'rgba(56, 232, 255, 0.18)');

    ctx.font = '700 11.5px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = '#7ef3ff';
    ctx.textAlign = 'left';
    ctx.fillText('POSEIDON COOLANT & AUDIO SERVICE TERMINAL  //  QUANTUM BUS', 54, 82);
    ctx.textAlign = 'right';
    ctx.fillText(`${(trackTitle || 'RED ROCKET FM').slice(0, 28)}  ·  LUFS ${data.lufs.toFixed(1)}`, refW - 56, 82);
    ctx.fillStyle = '#129ec4';
    ctx.fillRect(52, 88, refW - 104, 2);

    this._drawInteractiveEqChart(ctx, 52, 100, 686, 290, data, {
      grid: 'rgba(56, 232, 255, 0.14)',
      midGrid: 'rgba(56, 232, 255, 0.36)',
      dim: '#199dc2',
      specFill: 'rgba(56, 232, 255, 0.25)',
      preLine: 'rgba(200, 250, 255, 0.45)',
      curve: '#7ef3ff',
      glow: '#38e8ff',
      curveFill: 'rgba(56, 232, 255, 0.14)',
      limLine: 'rgba(255, 95, 110, 0.80)',
      limText: '#ff8a95',
      nodeFill: '#083a54',
      text: '#c2f9ff',
    });

    // Right Service Gauge Dial (Coolant Core / Audio Pressure) + Live 16-Band Rocket Bars
    const px = 756, py = 100, pw = refW - 810, ph = 290;
    ctx.strokeStyle = '#149dc4'; ctx.lineWidth = 1.2;
    ctx.strokeRect(px, py, pw, ph);

    const cx = px + pw * 0.5, cy = py + 86, rad = 58;
    ctx.strokeStyle = '#1583a3'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(cx, cy, rad, Math.PI * 0.8, Math.PI * 2.2); ctx.stroke();
    ctx.strokeStyle = '#ff5a5f';
    ctx.beginPath(); ctx.arc(cx, cy, rad, Math.PI * 1.88, Math.PI * 2.2); ctx.stroke();

    const pwr = Math.min(1, (data.rmsLin || 0) * 4.2);
    const ang = Math.PI * 0.8 + pwr * Math.PI * 1.4;
    ctx.strokeStyle = '#9cf6ff'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * (rad - 6), cy + Math.sin(ang) * (rad - 6)); ctx.stroke();
    ctx.fillStyle = '#e0fbff'; ctx.beginPath(); ctx.arc(cx, cy, 5.5, 0, Math.PI * 2); ctx.fill();

    ctx.font = '700 9.5px "SF Mono", monospace';
    ctx.fillStyle = '#7ef3ff'; ctx.textAlign = 'center';
    ctx.fillText('FUSION OUTPUT PSI', cx, py + 158);

    const spec = data.specSmooth;
    const fArr = data.freqMain;
    const nBins = spec ? spec.length : fArr.length;
    const attA = 1 - Math.exp(-this._dt * 34);
    const relA = 1 - Math.exp(-this._dt * 26);
    for (let i = 0; i < 16; i++) {
      const bin = Math.min(nBins - 1, Math.max(1, ((i / 16) * (nBins * 0.45)) | 0));
      const raw = spec ? spec[bin] : fArr[bin] / 255;
      let lvl = this._barSmooth[i] + (raw - this._barSmooth[i]) * (raw > this._barSmooth[i] ? attA : relA);
      if (lvl < 0.002) lvl = 0;
      this._barSmooth[i] = lvl;
      const bx = px + 16 + i * ((pw - 32) / 16);
      const bh = lvl * 88;
      if (bh < 0.75) continue;
      ctx.fillStyle = lvl > 0.78 ? '#ff7b8a' : '#38e8ff';
      ctx.fillRect(bx, py + 266 - bh, (pw - 32) / 16 - 3, bh);
    }

    // Streamlined Chrome & Enamel Push-Buttons
    const by = refH - 56;
    this._drawBakeliteButton(ctx, 36, by, 86, 32, this._curPlaying ? 'PAUSE' : 'PLAY', this._curPlaying, 'playPause', 0, '#1e2832', '#38e8ff');
    this._drawBakeliteButton(ctx, 130, by, 78, 32, 'DBFB', data.dbfb, 'dbfb', 0, '#1e2832', '#38e8ff');
    this._drawBakeliteButton(ctx, 216, by, 78, 32, 'DSEE', data.dsee, 'dsee', 0, '#1e2832', '#38e8ff');
    this._drawBakeliteButton(ctx, 302, by, 82, 32, 'JAZZ', data.soundfield === 'jazz', 'soundfield', 'jazz', '#1e2832', '#38e8ff');
    this._drawBakeliteButton(ctx, 392, by, 82, 32, 'ARENA', data.soundfield === 'stadium', 'soundfield', 'stadium', '#1e2832', '#38e8ff');
    this._drawBakeliteButton(ctx, 482, by, 82, 32, 'CLEAR EQ', false, 'eqPreset', 'sonyClear', '#1e2832', '#38e8ff');

    const vx = 590, vw = 250;
    this._addHit(vx - 6, by - 4, vw + 12, 40, 'volH', 0, vx, vx + vw);
    ctx.fillStyle = '#310a0d';
    ctx.fillRect(vx, by + 13, vw, 7);
    ctx.fillStyle = '#38e8ff';
    ctx.fillRect(vx, by + 13, vw * this._curVolume, 7);
    ctx.fillStyle = '#efe4cc';
    ctx.fillRect(vx + vw * this._curVolume - 5, by + 6, 10, 21);
    ctx.font = '700 9px "SF Mono", monospace';
    ctx.fillStyle = '#fef3c7';
    ctx.textAlign = 'left';
    ctx.fillText(`SERVICE GAIN ${Math.round(this._curVolume * 100)}%`, vx, by + 5);

    ctx.restore();
  }

  /* ========================================================================
     5. WATTZ HOLOTAPE HI-FI 2000 (Wattz Consumer Electronics & Radiation King)
     ======================================================================== */
  _drawWattzHolotape(ctx, w, h, data, trackTitle) {
    this._drawVaultBackdrop(ctx, w, h, 'vault');

    const refW = 1040, refH = 540;
    const scale = Math.min((w - 28) / refW, (h - 24) / refH, 1.48);
    const ox = Math.round((w - refW * scale) * 0.5);
    const oy = Math.round((h - refH * scale) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = scale;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);

    // Sage-Olive Steel & Bakelite Mid-Century Fascia
    const hullG = this._lgrad(ctx, 'watHull', 0, 0, 0, refH, [
      0, '#5a6354', 0.16, '#434b3f', 0.85, '#2b3028', 1, '#1c1f1a',
    ]);
    ctx.fillStyle = hullG;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 16); ctx.fill();
    this._applyGrain(ctx, 'bakelite', 0, 0, refW, refH, 16);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.22)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 16); ctx.stroke();
    this._drawLouvers(ctx, 292, 12, 380, 22, 3);

    this._drawEmbossedWattz(ctx, 38, 26);
    ctx.font = '700 10px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = '#bbf7d0'; ctx.textAlign = 'right';
    ctx.fillText(`HOLOTAPE BUS // ${(trackTitle || 'DIAMOND CITY RADIO').slice(0, 24).toUpperCase()}`, refW - 36, 30);

    // Main CRT Cavity
    this._drawCrtFrameAndScanlines(ctx, 36, 52, refW - 72, refH - 134, '#4ade80', '#03190a', 'rgba(74, 222, 128, 0.16)');
    ctx.font = '700 11px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = '#86efac'; ctx.textAlign = 'left';
    ctx.fillText(`WATTZ HOLOTAPE TRANSPORT  //  MEM-REEL 10/23/77  ·  LUFS ${data.lufs.toFixed(1)}`, 52, 76);

    // Interactive 5-Band EQ & Limiter CRT Left
    this._drawInteractiveEqChart(ctx, 52, 92, 648, 298, data, FO_WATTZ_EQ_THEME);

    // Right Mechanical Bay: Spinning Dual Holotape Spools + 3 Glowing 12AX7 Vacuum Tubes
    const bx = 716, by = 92, bw = refW - 770, bh = 298;
    ctx.fillStyle = '#07140c';
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.32)'; ctx.lineWidth = 1.4;
    ctx.fillRect(bx, by, bw, bh); ctx.strokeRect(bx, by, bw, bh);

    // Holotape Cassette Shell Window
    ctx.fillStyle = '#292e29';
    ctx.beginPath(); ctx.roundRect(bx + 14, by + 16, bw - 28, 120, 6); ctx.fill();
    ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1.4; ctx.stroke();

    this._holoRot += (0.8 + (data.rmsLin || 0) * 6.0) * this._dt;
    const drawSpool = (scx, scy) => {
      ctx.save();
      ctx.translate(scx, scy);
      ctx.fillStyle = '#0f172a';
      ctx.beginPath(); ctx.arc(0, 0, 28, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.rotate(this._holoRot);
      ctx.fillStyle = '#d4af37';
      for (let t = 0; t < 4; t++) {
        ctx.save();
        ctx.rotate((t / 4) * Math.PI * 2);
        ctx.fillRect(-3, -22, 6, 12);
        ctx.restore();
      }
      ctx.restore();
    };
    drawSpool(bx + bw * 0.32, by + 76);
    drawSpool(bx + bw * 0.68, by + 76);

    ctx.font = '700 8.5px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = '#86efac'; ctx.textAlign = 'center';
    ctx.fillText('HOLOTAPE REEL ACTIVE', bx + bw * 0.5, by + 150);

    // 3 Glowing Glass 12AX7 Vacuum Tubes (driven by tapeDrive & bass)
    const heat = Math.min(1, 0.32 + (data.tapeDrive || 0) * 0.75 + data.bass * 0.42);
    for (let t = 0; t < 3; t++) {
      const tx0 = bx + 40 + t * ((bw - 80) / 2);
      const ty0 = by + 184;
      const gHalo = this._rgrad(ctx, `tubeH:${t}:${Math.round(heat * 10)}`, tx0, ty0 + 36, 2, tx0, ty0 + 36, 32, [
        0, `rgba(255, 165, 50, ${(0.55 * heat).toFixed(2)})`, 1, 'rgba(0,0,0,0)',
      ]);
      ctx.fillStyle = gHalo;
      ctx.beginPath(); ctx.arc(tx0, ty0 + 36, 32, 0, Math.PI * 2); ctx.fill();

      ctx.fillStyle = 'rgba(200, 235, 255, 0.14)';
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.roundRect(tx0 - 14, ty0, 28, 68, 12); ctx.fill(); ctx.stroke();
      // Glowing filament
      ctx.fillStyle = heat > 0.6 ? '#fffbeb' : '#fb923c';
      ctx.fillRect(tx0 - 2.5, ty0 + 22, 5, 28);
      ctx.fillStyle = '#475569';
      ctx.fillRect(tx0 - 15, ty0 + 62, 30, 12);
    }
    ctx.fillStyle = '#fdba74';
    ctx.fillText(`12AX7 CATHODE ${(heat * 100).toFixed(0)}%`, bx + bw * 0.5, by + bh - 14);

    // Bottom Bakelite Switches + Tube Drive & Master Gain Sliders
    const byBot = refH - 58;
    this._drawBakeliteButton(ctx, 36, byBot, 84, 34, this._curPlaying ? 'PAUSE' : 'PLAY', this._curPlaying, 'playPause', 0, '#2b3028', '#4ade80');
    this._drawBakeliteButton(ctx, 128, byBot, 74, 34, 'DBFB', data.dbfb, 'dbfb', 0, '#2b3028', '#4ade80');
    this._drawBakeliteButton(ctx, 210, byBot, 74, 34, 'DSEE', data.dsee, 'dsee', 0, '#2b3028', '#4ade80');
    this._drawBakeliteButton(ctx, 292, byBot, 84, 34, 'CHAMBER', data.soundfield === 'hall', 'soundfield', 'hall', '#2b3028', '#4ade80');
    this._drawBakeliteButton(ctx, 384, byBot, 84, 34, 'WARM EQ', false, 'eqPreset', 'warm', '#2b3028', '#4ade80');
    this._drawBakeliteButton(ctx, 476, byBot, 84, 34, 'PINK CAL', false, 'pink', 0, '#2b3028', '#fb923c');

    const tx = 582, tw = 165;
    this._addHit(tx - 6, byBot - 4, tw + 12, 40, 'tapeH', 0, tx, tx + tw);
    ctx.fillStyle = '#151812'; ctx.fillRect(tx, byBot + 14, tw, 6);
    ctx.fillStyle = '#fb923c'; ctx.fillRect(tx, byBot + 14, tw * (data.tapeDrive || 0), 6);
    ctx.fillStyle = '#fef08a'; ctx.fillRect(tx + tw * (data.tapeDrive || 0) - 4, byBot + 7, 8, 20);
    ctx.font = '700 9px "SF Mono", monospace'; ctx.fillStyle = '#fed7aa'; ctx.textAlign = 'left';
    ctx.fillText(`12AX7 DRIVE ${Math.round((data.tapeDrive || 0) * 100)}%`, tx, byBot + 5);

    const vx = 774, vw = 230;
    this._addHit(vx - 6, byBot - 4, vw + 12, 40, 'volH', 0, vx, vx + vw);
    ctx.fillStyle = '#151812'; ctx.fillRect(vx, byBot + 14, vw, 6);
    ctx.fillStyle = '#4ade80'; ctx.fillRect(vx, byBot + 14, vw * this._curVolume, 6);
    ctx.fillStyle = '#f8fafc'; ctx.fillRect(vx + vw * this._curVolume - 5, byBot + 7, 10, 20);
    ctx.fillStyle = '#dcfce7';
    ctx.fillText(`WATTZ GAIN ${Math.round(this._curVolume * 100)}%`, vx, byBot + 5);

    this._drawScrew(ctx, 16, 16, 5, 0.4, false); this._drawScrew(ctx, refW - 16, 16, 5, 1.1, false);
    this._drawScrew(ctx, 16, refH - 16, 5, 0.8, false); this._drawScrew(ctx, refW - 16, refH - 16, 5, 0.2, false);
    ctx.restore();
  }

  /* ========================================================================
     6. ENCLAVE MODUS MAINFRAME (Obsidian Armor + 13-Star Seal + Mint CRT)
     ======================================================================== */
  _drawEnclaveModus(ctx, w, h, data, trackTitle) {
    this._drawVaultBackdrop(ctx, w, h, 'bunker');

    const refW = 1040, refH = 540;
    const scale = Math.min((w - 28) / refW, (h - 24) / refH, 1.48);
    const ox = Math.round((w - refW * scale) * 0.5);
    const oy = Math.round((h - refH * scale) * 0.5);
    this._offX = ox; this._offY = oy; this._scale = scale;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);

    // Armored Matte Obsidian Titanium Chassis
    const armG = this._lgrad(ctx, 'encShell', 0, 0, 0, refH, [
      0, '#272c33', 0.14, '#1a1e24', 0.85, '#111418', 1, '#090b0e',
    ]);
    ctx.fillStyle = armG;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 14); ctx.fill();
    this._applyGrain(ctx, 'brushed', 0, 0, refW, refH, 14);
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(0, 0, refW, refH, 14); ctx.stroke();
    this._drawLouvers(ctx, 318, 12, 398, 22, 3);

    this._drawEmbossedEnclave(ctx, 46, 26);
    ctx.font = '700 10px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = '#4effb8'; ctx.textAlign = 'right';
    ctx.fillText(`MODUS_NET // ${(trackTitle || 'WHITE SPRINGS BUNKER').slice(0, 24).toUpperCase()}`, refW - 36, 29);

    // Military Mint Phosphor CRT Frame
    this._drawCrtFrameAndScanlines(ctx, 36, 52, refW - 72, refH - 134, '#4effb8', '#031610', 'rgba(78, 255, 184, 0.14)');
    ctx.font = '700 11px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = '#a7f3d0'; ctx.textAlign = 'left';
    ctx.fillText(`GREETINGS, MEMBER  //  SIGNAL TELEMETRY LUFS ${data.lufs.toFixed(1)} · dBTP ${data.truePeak.toFixed(1)}`, 52, 76);

    // Interactive 5-Band CRT EQ Left
    this._drawInteractiveEqChart(ctx, 52, 92, 654, 298, data, FO_ENCLAVE_EQ_THEME);

    // Right MODUS Orbital Telemetry & Military Ladder Array
    const px = 722, py = 92, pw = refW - 776, ph = 298;
    ctx.fillStyle = '#03120d';
    ctx.strokeStyle = 'rgba(78, 255, 184, 0.32)'; ctx.lineWidth = 1.4;
    ctx.fillRect(px, py, pw, ph); ctx.strokeRect(px, py, pw, ph);

    const cx = px + pw * 0.5, cy = py + 84, rad = 56;
    ctx.strokeStyle = 'rgba(78, 255, 184, 0.25)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.arc(cx, cy, rad * 0.55, 0, Math.PI * 2); ctx.stroke();

    const sweep = this._time * 1.9;
    ctx.strokeStyle = '#fde047'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(sweep) * rad, cy + Math.sin(sweep) * rad); ctx.stroke();

    ctx.strokeStyle = '#4effb8'; ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const rr = rad * (0.45 + 0.32 * (data.bass || 0) * Math.sin(a * 3 + this._time * 3));
      const rx0 = cx + Math.cos(a) * rr, ry0 = cy + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(rx0, ry0); else ctx.lineTo(rx0, ry0);
    }
    ctx.closePath(); ctx.stroke();

    ctx.font = '700 9px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = '#d4af37'; ctx.textAlign = 'center';
    ctx.fillText(`0SC-527 // ${data.pitch?.label || 'MODUS'}`, cx, py + 158);

    const spec = data.specSmooth;
    const fArr = data.freqMain;
    const nBins = spec ? spec.length : fArr.length;
    const attA = 1 - Math.exp(-this._dt * 34), relA = 1 - Math.exp(-this._dt * 26);
    for (let i = 0; i < 16; i++) {
      const u = i / 15;
      const bin = Math.min(nBins - 1, Math.max(1, (Math.pow(u, 1.75) * nBins * 0.52) | 0));
      const raw = Math.pow(Math.min(1, (spec ? spec[bin] : fArr[bin] / 255) * (1.25 + u * 2.3)), 0.76);
      let lvl = this._barSmooth[i] + (raw - this._barSmooth[i]) * (raw > this._barSmooth[i] ? attA : relA);
      if (lvl < 0.002) lvl = 0;
      this._barSmooth[i] = lvl;
      const bx0 = px + 14 + i * ((pw - 28) / 16);
      const bh0 = lvl * 94;
      if (bh0 < 0.75) continue;
      ctx.fillStyle = lvl > 0.78 ? '#facc15' : '#4effb8';
      ctx.fillRect(bx0, py + ph - 22 - bh0, (pw - 28) / 16 - 3, bh0);
    }

    // Bottom Enclave Tactical Controls
    const byBot = refH - 58;
    this._drawBakeliteButton(ctx, 36, byBot, 84, 34, this._curPlaying ? 'HALT' : 'TRANSMIT', this._curPlaying, 'playPause', 0, '#14171c', '#4effb8');
    this._drawBakeliteButton(ctx, 128, byBot, 74, 34, 'DBFB', data.dbfb, 'dbfb', 0, '#14171c', '#4effb8');
    this._drawBakeliteButton(ctx, 210, byBot, 74, 34, 'DSEE', data.dsee, 'dsee', 0, '#14171c', '#4effb8');
    this._drawBakeliteButton(ctx, 292, byBot, 84, 34, 'ARENA', data.soundfield === 'stadium', 'soundfield', 'stadium', '#14171c', '#facc15');
    this._drawBakeliteButton(ctx, 384, byBot, 84, 34, 'CLEAR EQ', false, 'eqPreset', 'sonyClear', '#14171c', '#4effb8');
    this._drawBakeliteButton(ctx, 476, byBot, 84, 34, 'PINK CAL', false, 'pink', 0, '#14171c', '#facc15');

    const tx = 582, tw = 165;
    this._addHit(tx - 6, byBot - 4, tw + 12, 40, 'tapeH', 0, tx, tx + tw);
    ctx.fillStyle = '#090b0d'; ctx.fillRect(tx, byBot + 14, tw, 6);
    ctx.fillStyle = '#facc15'; ctx.fillRect(tx, byBot + 14, tw * (data.tapeDrive || 0), 6);
    ctx.fillStyle = '#fef08a'; ctx.fillRect(tx + tw * (data.tapeDrive || 0) - 4, byBot + 7, 8, 20);
    ctx.font = '700 9px "SF Mono", monospace'; ctx.fillStyle = '#fde047'; ctx.textAlign = 'left';
    ctx.fillText(`CARRIER DRIVE ${Math.round((data.tapeDrive || 0) * 100)}%`, tx, byBot + 5);

    const vx = 774, vw = 230;
    this._addHit(vx - 6, byBot - 4, vw + 12, 40, 'volH', 0, vx, vx + vw);
    ctx.fillStyle = '#090b0d'; ctx.fillRect(vx, byBot + 14, vw, 6);
    ctx.fillStyle = '#4effb8'; ctx.fillRect(vx, byBot + 14, vw * this._curVolume, 6);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(vx + vw * this._curVolume - 5, byBot + 7, 10, 20);
    ctx.fillStyle = '#a7f3d0';
    ctx.fillText(`ENCLAVE GAIN ${Math.round(this._curVolume * 100)}%`, vx, byBot + 5);

    this._drawScrew(ctx, 16, 16, 5, 0.3, true); this._drawScrew(ctx, refW - 16, 16, 5, 0.9, true);
    this._drawScrew(ctx, 16, refH - 16, 5, 1.2, true); this._drawScrew(ctx, refW - 16, refH - 16, 5, 0.5, true);
    ctx.restore();
  }
}
