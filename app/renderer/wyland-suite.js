// Sonora — Wyland Hawaiian Marine Life & Whaling Wall Visual Suite
// Four authentic marine ocean murals: Koholā Humpback Sanctuary, Nai'a Spinner Dolphin Split-Horizon,
// Honu & Manta Coral Cathedral, and Pacific Orca Pod & Bioluminescent Swell.
// Strictly zero per-frame typed-array/gradient allocations, no shadowBlur, and monotonic silence decay.

import { extractLogBands } from './dynamics-tuner.js';
import { getSurfacePattern } from './brand-emblems.js';

const WYL_WHALE_PALETTES = [
  {
    name: 'MAUI SUNLIT REEF',
    top: '#0891b2', mid: '#0369a1', bot: '#041d3c',
    ray: '#a5f3fc', sun: '#fef9c3', whaleTop: '#163554', whaleBelly: '#7dd3fc',
    fish1: '#fde047', fish2: '#38bdf8', reef: '#031224', ring: '#7dd3fc', wave: '#67e8f9',
  },
  {
    name: 'KONA TWILIGHT',
    top: '#1e3a8a', mid: '#1e1b4b', bot: '#04081a',
    ray: '#818cf8', sun: '#e0e7ff', whaleTop: '#0f172a', whaleBelly: '#93c5fd',
    fish1: '#c084fc', fish2: '#22d3ee', reef: '#030612', ring: '#c084fc', wave: '#818cf8',
  },
  {
    name: 'MOLOKINI LAGOON',
    top: '#0d9488', mid: '#0f766e', bot: '#042f2e',
    ray: '#99f6e4', sun: '#fefce8', whaleTop: '#114240', whaleBelly: '#a7f3d0',
    fish1: '#fde047', fish2: '#2dd4bf', reef: '#021c1a', ring: '#5eead4', wave: '#6ee7b7',
  },
];

const WYL_DOLPH_PALETTES = [
  {
    name: 'LAHAINA SUNSET',
    sky0: '#4c1d95', sky1: '#db2777', sky2: '#fb923c', sky3: '#fde047',
    sun: '#fef9c3', island: '#1e1b4b', ocean0: '#0891b2', ocean1: '#041d3c',
    coral1: '#fb7185', coral2: '#fb923c', kelp: '#0f766e', wave: '#e0f2fe', reef: '#03162b',
    dBack: '#1e293b', dSide: '#64748b', dBelly: '#f1f5f9',
  },
  {
    name: 'NORTH SHORE DAWN',
    sky0: '#312e81', sky1: '#ec4899', sky2: '#fda4af', sky3: '#fef3c7',
    sun: '#fffbeb', island: '#332940', ocean0: '#0284c7', ocean1: '#051e3e',
    coral1: '#f472b6', coral2: '#38bdf8', kelp: '#115e59', wave: '#f0f9ff', reef: '#04172e',
    dBack: '#0f172a', dSide: '#475569', dBelly: '#f8fafc',
  },
  {
    name: 'MOONLIGHT BREACH',
    sky0: '#020617', sky1: '#0f172a', sky2: '#1e3a5f', sky3: '#38bdf8',
    sun: '#f8fafc', island: '#050814', ocean0: '#0369a1', ocean1: '#020b18',
    coral1: '#22d3ee', coral2: '#818cf8', kelp: '#0c4a6e', wave: '#bae6fd', reef: '#020b16',
    dBack: '#091526', dSide: '#38bdf8', dBelly: '#e0f2fe',
  },
];

const WYL_HONU_PALETTES = [
  {
    name: 'HANAUMA BAY',
    top: '#0ea5e9', mid: '#0284c7', bot: '#062c49',
    ray: '#bae6fd', sand: '#0d3d56', turtleShell: '#92400e', turtlePlate: '#f59e0b', turtleSkin: '#3f6212',
    mantaTop: '#0f172a', mantaBelly: '#e0f2fe', coral1: '#fb7185', coral2: '#f97316', coral3: '#a855f7',
    tang: '#fde047',
  },
  {
    name: 'EMERALD COVE',
    top: '#14b8a6', mid: '#0f766e', bot: '#042f2e',
    ray: '#ccfbf1', sand: '#0f3c38', turtleShell: '#4d7c0f', turtlePlate: '#bef264', turtleSkin: '#15803d',
    mantaTop: '#042f2e', mantaBelly: '#ccfbf1', coral1: '#fbbf24', coral2: '#34d399', coral3: '#38bdf8',
    tang: '#fef08a',
  },
  {
    name: 'NIGHT MANTA DIVE',
    top: '#020617', mid: '#081b33', bot: '#010814',
    ray: '#fde047', sand: '#041224', turtleShell: '#1e3a5f', turtlePlate: '#38bdf8', turtleSkin: '#1d4ed8',
    mantaTop: '#0f172a', mantaBelly: '#bae6fd', coral1: '#c084fc', coral2: '#22d3ee', coral3: '#f472b6',
    tang: '#a5f3fc',
  },
];

const WYL_ORCA_PALETTES = [
  {
    name: 'PACIFIC AURORA',
    sky0: '#020617', sky1: '#0a192f', aur1: '#34d399', aur2: '#22d3ee', aur3: '#a855f7',
    ocean0: '#062c49', ocean1: '#020b18', wake: '#22d3ee',
    orcaBlack: '#070a10', orcaWhite: '#f8fafc', orcaSaddle: '#94a3b8',
  },
  {
    name: 'GLACIER TWILIGHT',
    sky0: '#09071a', sky1: '#1e1b4b', aur1: '#f472b6', aur2: '#c084fc', aur3: '#38bdf8',
    ocean0: '#172554', ocean1: '#030816', wake: '#f472b6',
    orcaBlack: '#060812', orcaWhite: '#f8fafc', orcaSaddle: '#cbd5e1',
  },
  {
    name: 'VOLCANIC STARLIGHT',
    sky0: '#0c0612', sky1: '#451a14', aur1: '#fb923c', aur2: '#fbbf24', aur3: '#2dd4bf',
    ocean0: '#0f1f38', ocean1: '#030812', wake: '#2dd4bf',
    orcaBlack: '#08090e', orcaWhite: '#fffbeb', orcaSaddle: '#9ca3af',
  },
];

export class WylandSuiteEngine {
  constructor() {
    this._dt = 1 / 60;
    this._time = 0;
    this.isLight = false;
    this.showEqLine = true;
    this.accentColor = null;
    this._grads = new Map();
    this._gradDims = '';

    this._offX = 0;
    this._offY = 0;
    this._scale = 1;
    this.onAction = null;

    this.whalePalIdx = 0;
    this.dolphPalIdx = 0;
    this.honuPalIdx = 0;
    this.orcaPalIdx = 0;

    this.hits = Array.from({ length: 16 }, () => ({
      x: 0, y: 0, w: 0, h: 0, action: '', param: 0,
    }));
    this.hitCount = 0;
    this.hoverIdx = -1;

    this._whaleSpec = new Float32Array(48);
    this._whalePeak = new Float32Array(48);
    this._dolphSpec = new Float32Array(64);
    this._dolphPeak = new Float32Array(64);
    this._honuSpec = new Float32Array(48);
    this._honuPeak = new Float32Array(48);
    this._orcaSpec = new Float32Array(64);
    this._orcaPeak = new Float32Array(64);

    this._rayGlow = 0;
    this._songPulse = 0;
    this._wakeGlow = 0;
    this._prevBass = 0;
    this._onset = 0;

    // Bubble-net column particles (48 SOA)
    this._bubCount = 48;
    this._bubX = new Float32Array(48);
    this._bubY = new Float32Array(48);
    this._bubSpd = new Float32Array(48);
    this._bubSz = new Float32Array(48);
    for (let i = 0; i < 48; i++) {
      this._bubX[i] = 0.08 + ((i * 0.6180339) % 1) * 0.84;
      this._bubY[i] = (i * 0.56984 + 0.08) % 1;
      this._bubSpd[i] = 0.032 + (i % 7) * 0.005;
      this._bubSz[i] = 1.8 + (i % 4) * 1.1;
    }

    // Starfield (90 SOA)
    this._starCount = 90;
    this._starX = new Float32Array(90);
    this._starY = new Float32Array(90);
    this._starSz = new Float32Array(90);
    for (let i = 0; i < 90; i++) {
      this._starX[i] = (i * 0.754877 + 0.04) % 1;
      this._starY[i] = ((i * 0.569840 + 0.03) % 1) * 0.40;
      this._starSz[i] = i % 7 === 0 ? 2.0 : 1.15;
    }
  }

  reset() {
    this._whaleSpec.fill(0);
    this._whalePeak.fill(0);
    this._dolphSpec.fill(0);
    this._dolphPeak.fill(0);
    this._honuSpec.fill(0);
    this._honuPeak.fill(0);
    this._orcaSpec.fill(0);
    this._orcaPeak.fill(0);
    this._rayGlow = 0;
    this._songPulse = 0;
    this._wakeGlow = 0;
    this._prevBass = 0;
    this._onset = 0;
    this.hitCount = 0;
    this.hoverIdx = -1;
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

  setAccentColor(ac) {
    this.accentColor = ac || null;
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
    if (h.action === 'whalePal') {
      this.whalePalIdx = h.param % WYL_WHALE_PALETTES.length;
      this.onAction?.('toast', `Whale Sanctuary: ${WYL_WHALE_PALETTES[this.whalePalIdx].name}`);
      return true;
    }
    if (h.action === 'dolphPal') {
      this.dolphPalIdx = h.param % WYL_DOLPH_PALETTES.length;
      this.onAction?.('toast', `Spinner Bay: ${WYL_DOLPH_PALETTES[this.dolphPalIdx].name}`);
      return true;
    }
    if (h.action === 'honuPal') {
      this.honuPalIdx = h.param % WYL_HONU_PALETTES.length;
      this.onAction?.('toast', `Coral Cathedral: ${WYL_HONU_PALETTES[this.honuPalIdx].name}`);
      return true;
    }
    if (h.action === 'orcaPal') {
      this.orcaPalIdx = h.param % WYL_ORCA_PALETTES.length;
      this.onAction?.('toast', `Pacific Aurora: ${WYL_ORCA_PALETTES[this.orcaPalIdx].name}`);
      return true;
    }
    this.onAction?.(h.action, h.param);
    return true;
  }

  _updateSpec(arr, data, minHz, maxHz, attRate = 34, relRate = 14, peakArr = null) {
    const st = extractLogBands(data, arr, peakArr, this._dt, {
      minHz, maxHz, attack: Math.max(28, attRate), release: Math.min(18, relRate), peakFall: 0.62,
    });
    const flux = st.active ? Math.max(0, st.bass - this._prevBass) : 0;
    this._prevBass = st.bass;
    this._onset = st.active
      ? Math.min(1, Math.max(this._onset * Math.exp(-this._dt * 10), flux * 3.6))
      : this._onset * Math.exp(-this._dt * 18);
    if (this._onset < 0.0015) this._onset = 0;
    return st;
  }

  _drawBottomPills(ctx, w, h, list, activeIdx, action, accentHex) {
    const pillW = 148;
    const pillH = 24;
    const gap = 8;
    const totalW = list.length * pillW + (list.length - 1) * gap;
    const startX = w * 0.5 - totalW * 0.5;
    const py = h - 42;
    ctx.font = '700 9.5px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < list.length; i++) {
      const px = startX + i * (pillW + gap);
      const lit = i === activeIdx;
      this._addHit(px, py, pillW, pillH, action, i);
      ctx.fillStyle = 'rgba(6, 15, 30, 0.78)';
      ctx.beginPath();
      ctx.roundRect(px, py, pillW, pillH, 12);
      ctx.fill();
      if (lit) {
        ctx.save();
        ctx.globalAlpha = 0.30;
        ctx.fillStyle = accentHex;
        ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = lit ? accentHex : 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = lit ? 1.5 : 1;
      ctx.stroke();
      ctx.fillStyle = lit ? '#ffffff' : 'rgba(220, 238, 252, 0.88)';
      ctx.fillText(list[i].name, px + pillW * 0.5, py + pillH * 0.5 + 0.5);
    }
    ctx.textBaseline = 'alphabetic';
  }

  _drawGodRays(ctx, w, h, rayCol, boost) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 8; i++) {
      const rx = w * (0.06 + i * 0.125) + Math.sin(this._time * 0.32 + i * 1.1) * 18;
      const rw = w * (0.04 + (i % 3) * 0.02);
      ctx.globalAlpha = (0.036 + boost * 0.048) * (0.7 + 0.3 * Math.sin(this._time * 0.6 + i));
      ctx.fillStyle = rayCol;
      ctx.beginPath();
      ctx.moveTo(rx - rw * 0.4, 0);
      ctx.lineTo(rx + rw * 0.4, 0);
      ctx.lineTo(rx + rw * 2.3, h);
      ctx.lineTo(rx - rw * 0.1, h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Organic Hawaiian coral cluster helper (tapered coral branches & sea fans)
  _drawCoralCluster(ctx, cx, by, col1, col2, sway, scale = 1) {
    ctx.save();
    ctx.translate(cx, by);
    ctx.scale(scale, scale);
    ctx.strokeStyle = col1;
    ctx.lineCap = 'round';
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(sway * 0.3, -24, sway * 0.6 - 6, -48);
    ctx.moveTo(-2, -18);
    ctx.quadraticCurveTo(-16 + sway * 0.4, -36, -24 + sway * 0.8, -56);
    ctx.moveTo(2, -22);
    ctx.quadraticCurveTo(18 + sway * 0.4, -38, 25 + sway * 0.7, -54);
    ctx.stroke();

    ctx.strokeStyle = col2;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-14 + sway * 0.5, -40); ctx.lineTo(-10 + sway * 0.7, -64);
    ctx.moveTo(14 + sway * 0.5, -42); ctx.lineTo(12 + sway * 0.6, -66);
    ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.restore();
  }

  render(ctx, w, h, mode, data, trackTitle, dt) {
    this._dt = Math.min(0.05, Math.max(0.001, dt || (1 / 60)));
    this._time += this._dt;
    this.hitCount = 0;
    this._offX = 0;
    this._offY = 0;
    this._scale = 1;
    const dk = `${w}x${h}`;
    if (this._gradDims !== dk) { this._gradDims = dk; this._grads.clear(); }

    if (mode === 'wyland-humpbacks') this._drawHumpbacks(ctx, w, h, data);
    else if (mode === 'wyland-dolphins') this._drawDolphins(ctx, w, h, data);
    else if (mode === 'wyland-honu-reef') this._drawHonuReef(ctx, w, h, data);
    else if (mode === 'wyland-orca-aurora') this._drawOrcaAurora(ctx, w, h, data);
  }

  /* ========================================================================
     1. KOHOLĀ: HUMPBACK WHALE SANCTUARY (Seamless Snell Window + Reef Fans)
     ======================================================================== */
  _drawHumpbacks(ctx, w, h, data) {
    const pal = WYL_WHALE_PALETTES[this.whalePalIdx];
    const ac = this.accentColor;
    const t = this._time;
    const st = this._updateSpec(this._whaleSpec, data, 30, 14000, 34, 14, this._whalePeak);
    const active = st.active;

    const gTgt = active ? Math.min(1, st.bass * 1.15 + st.energy * 1.1 + this._onset * 0.5) : 0;
    this._rayGlow += (gTgt - this._rayGlow) * (1 - Math.exp(-this._dt * (gTgt > this._rayGlow ? 28 : 14)));
    if (this._rayGlow < 0.002) this._rayGlow = 0;

    // 1. Hawaiian Sunlit Pacific Water Column & Seamless Full-Stage Snell's Window Glow
    const bg = this._lgrad(ctx, `wbg:${this.whalePalIdx}:${w}x${h}`, 0, 0, 0, h, [
      0, pal.top, 0.42, pal.mid, 1, pal.bot,
    ]);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const snell = this._rgrad(ctx, `wsnell:${this.whalePalIdx}:${ac ? ac.hex : ''}:${w}x${h}`, w * 0.5, 0, 12, w * 0.5, 0, h * 0.68, [
      0, pal.sun, 0.35, ac ? ac.core : pal.ray, 0.72, ac ? ac.rgba28 : 'rgba(56,189,248,0.18)', 1, 'rgba(0,0,0,0)',
    ]);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.34 + this._rayGlow * 0.36;
    ctx.fillStyle = snell;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    this._drawGodRays(ctx, w, h, ac ? ac.core : pal.ray, this._rayGlow * 1.45);

    // 2. Whale-Song Expanding Harmonic Rings & Bubble Columns
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const ringCol = ac ? ac.core : pal.ring;
    for (let r = 0; r < 4; r++) {
      const cyc = (t * (0.24 + this._rayGlow * 0.14) + r * 0.25) % 1;
      const rad = cyc * Math.min(w, h) * (0.48 + this._rayGlow * 0.14);
      ctx.strokeStyle = ringCol;
      ctx.lineWidth = 1.6 + this._rayGlow * 1.4;
      ctx.globalAlpha = (1 - cyc) * (0.16 + this._rayGlow * 0.56);
      ctx.beginPath();
      ctx.ellipse(w * 0.48, h * 0.43, rad, rad * 0.56, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    for (let i = 0; i < this._bubCount; i++) {
      this._bubY[i] = (this._bubY[i] - this._bubSpd[i] * (1 + this._rayGlow * 2.2) * this._dt + 1) % 1;
      const bx = this._bubX[i] * w + Math.sin(t * 1.4 + i) * (7 + st.high * 10);
      const by = this._bubY[i] * h;
      ctx.strokeStyle = 'rgba(224, 248, 255, 0.45)';
      ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.arc(bx, by, this._bubSz[i] * (1 + this._rayGlow * 0.45), 0, Math.PI * 2); ctx.stroke();
    }

    // 3. Three-Strata Staggered School of 48 Tropical Reef Fish + Peak Bubble Pearls
    const N = this._whaleSpec.length;
    for (let i = 0; i < N; i++) {
      const sp = this._whaleSpec[i];
      const pk = this._whalePeak[i];
      const u = i / (N - 1);
      const yShift = ((i % 3) - 1) * 18 + Math.sin(i * 1.9 + t) * 7;
      const fx = w * (0.08 + u * 0.84) + Math.sin(t * 0.6 + i * 0.35) * 10;
      const fy = h * 0.72 + Math.sin(u * 8.5 + t * 1.6) * 14 + yShift - sp * h * 0.22;
      ctx.save();
      ctx.translate(fx, fy);
      ctx.fillStyle = i % 3 === 0 ? (ac ? ac.core : pal.fish1) : (ac ? ac.hex : pal.fish2);
      ctx.beginPath();
      ctx.ellipse(0, 0, 6.2 + sp * 4.5, 2.7 + sp * 1.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath(); ctx.moveTo(-5.5, 0); ctx.lineTo(-10.5, -3.5); ctx.lineTo(-10.5, 3.5); ctx.closePath(); ctx.fill();
      ctx.restore();
      if (pk > 0.04) {
        const py = h * 0.72 + Math.sin(u * 8.5 + t * 1.6) * 14 + yShift - pk * h * 0.22 - 8;
        ctx.strokeStyle = ac ? ac.core : pal.ray;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(fx, py, 2.4, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // 4. Articulated Mother & Calf Humpback Whales (Backlit + Shimmering Ventral Wings)
    const drawHumpback = (wx, wy, scale, dir, phase, bandVal) => {
      const wag = Math.sin(t * 2.2 + phase) * (9 + bandVal * 18);
      const tilt = Math.sin(t * 0.65 + phase) * 0.08 * dir - bandVal * 0.10;
      ctx.save();
      ctx.translate(wx, wy);
      ctx.scale(dir * scale, scale);
      ctx.rotate(tilt);

      const bodyG = this._lgrad(ctx, `whbody:${this.whalePalIdx}:${ac ? ac.hex : ''}`, 0, -34, 0, 34, [
        0, ac ? ac.dark : pal.whaleTop, 0.58, pal.whaleTop, 1, ac ? ac.core : pal.whaleBelly,
      ]);
      ctx.fillStyle = bodyG;
      ctx.beginPath();
      ctx.moveTo(118, 2);
      ctx.bezierCurveTo(96, -24, 34, -34, -22, -19);
      ctx.lineTo(-34, -26); ctx.lineTo(-42, -16);
      ctx.quadraticCurveTo(-76, -12, -118, wag * 0.45);
      ctx.lineTo(-118, wag * 0.45 + 7);
      ctx.quadraticCurveTo(-74, 14, -18, 26);
      ctx.bezierCurveTo(36, 36, 98, 20, 118, 2);
      ctx.closePath();
      ctx.fill();

      // Organic cetacean skin mottling + dappled underwater sunlight caustics across dorsal flank
      ctx.save();
      ctx.clip();
      const skinGrain = getSurfacePattern(ctx, 'paper-fiber');
      if (skinGrain) {
        ctx.globalAlpha = 0.14;
        ctx.fillStyle = skinGrain;
        ctx.fillRect(-130, -40, 260, 82);
      }
      ctx.globalAlpha = 0.18 + bandVal * 0.14;
      ctx.fillStyle = ac ? ac.core : pal.ray;
      for (let dc = 0; dc < 5; dc++) {
        const cxD = 78 - dc * 32 + Math.sin(t * 1.4 + dc + phase) * 5;
        ctx.beginPath();
        ctx.ellipse(cxD, -14 + Math.cos(dc * 1.7) * 5, 14, 4.2, -0.18, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 0.34;
      ctx.fillStyle = pal.whaleBelly;
      ctx.beginPath(); ctx.ellipse(22, 16, 26, 7.5, -0.12, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(-28, 12, 18, 5, 0.1, 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      // White rostrum sensory tubercles & encrusted barnacle clusters
      ctx.fillStyle = '#e2e8f0';
      ctx.globalAlpha = 0.85;
      for (let tb = 0; tb < 6; tb++) {
        const tx = 112 - tb * 7.5;
        const ty = -2 - tb * 2.6;
        ctx.beginPath(); ctx.arc(tx, ty, tb % 2 === 0 ? 2.2 : 1.5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#f1f5f9';
      ctx.beginPath(); ctx.arc(105, 8, 2.3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(96, 13, 1.9, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(88, 15, 2.1, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;

      ctx.strokeStyle = ac ? ac.core : pal.ray;
      ctx.lineWidth = 1.6 + bandVal * 1.2;
      ctx.globalAlpha = 0.52 + bandVal * 0.35;
      ctx.beginPath();
      ctx.moveTo(114, 0); ctx.bezierCurveTo(92, -23, 34, -33, -22, -19);
      ctx.stroke();
      ctx.lineWidth = 1.0;
      ctx.globalAlpha = 0.34;
      ctx.beginPath();
      ctx.moveTo(82, -10); ctx.quadraticCurveTo(44, -22, 6, -15);
      ctx.moveTo(58, -4); ctx.quadraticCurveTo(22, -14, -14, -9);
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.fillStyle = pal.whaleTop;
      ctx.beginPath();
      ctx.moveTo(-116, wag * 0.45 + 2);
      ctx.quadraticCurveTo(-144, wag * 0.8 - 22, -158, wag - 26);
      ctx.quadraticCurveTo(-136, wag * 0.65 - 2, -142, wag * 0.5 + 3);
      ctx.quadraticCurveTo(-136, wag * 0.65 + 8, -156, wag + 30);
      ctx.quadraticCurveTo(-142, wag * 0.8 + 22, -116, wag * 0.45 + 5);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = pal.whaleBelly;
      ctx.lineWidth = 1.1;
      ctx.globalAlpha = 0.58;
      for (let g = 0; g < 6; g++) {
        ctx.beginPath();
        ctx.moveTo(96 - g * 4, 8 + g * 2.5);
        ctx.quadraticCurveTo(54, 21 + g * 2.2, 16, 22 + g * 1.4);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      ctx.fillStyle = pal.whaleBelly;
      ctx.beginPath();
      ctx.moveTo(36, 14);
      ctx.bezierCurveTo(18, 42, -12, 64, -36, 72 + wag * 0.25);
      ctx.quadraticCurveTo(-20, 44, 14, 18);
      ctx.closePath();
      ctx.fill();

      // Pectoral leading-edge white tubercles & encrusted barnacles
      ctx.fillStyle = '#f8fafc';
      ctx.globalAlpha = 0.88;
      for (let pt = 0; pt < 5; pt++) {
        const u = (pt + 0.6) / 5.6;
        const inv = 1 - u;
        const px = inv * inv * inv * 36 + 3 * inv * inv * u * 18 + 3 * inv * u * u * (-12) + u * u * u * (-36);
        const py = inv * inv * inv * 14 + 3 * inv * inv * u * 42 + 3 * inv * u * u * 64 + u * u * u * (72 + wag * 0.25);
        ctx.beginPath();
        ctx.arc(px, py, pt % 2 === 0 ? 2.2 : 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      ctx.beginPath(); ctx.arc(92, -1, 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    };

    drawHumpback(w * 0.48 + Math.sin(t * 0.35) * w * 0.05, h * 0.39 + Math.cos(t * 0.5) * 14 - this._whaleSpec[4] * 26, Math.min(w, h) / 680 * 1.18, 1, 0, this._whaleSpec[4]);
    drawHumpback(w * 0.34 + Math.sin(t * 0.35 - 0.3) * w * 0.05, h * 0.54 + Math.cos(t * 0.5 - 0.4) * 12 - this._whaleSpec[14] * 20, Math.min(w, h) / 680 * 0.64, 1, 0.8, this._whaleSpec[14]);

    // 5. Volcanic Reef Ridge & Sunlit Caustic Shimmer Web + Coral Fans
    ctx.fillStyle = pal.reef;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i <= 32; i++) {
      const u = i / 32;
      const ry = h * 0.88 + Math.sin(u * 12 + 0.5) * 14 + Math.cos(u * 27) * 7;
      ctx.lineTo(u * w, ry);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // Animated seabed caustic filaments driven by highs
    if (this.showEqLine) {
      ctx.strokeStyle = ac ? ac.core : pal.ray;
      ctx.lineWidth = 1.4;
      ctx.globalAlpha = 0.16 + st.high * 0.42;
      ctx.beginPath();
      for (let i = 0; i <= 32; i++) {
        const u = i / 32;
        const rx = u * w;
        const ry = h * 0.90 + Math.sin(u * 20 + t * 2.5) * (6 + st.high * 12);
        if (i === 0) ctx.moveTo(rx, ry); else ctx.lineTo(rx, ry);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    for (let f = 0; f < 6; f++) {
      this._drawCoralCluster(ctx, w * (0.09 + f * 0.165), h * 0.92, pal.reef, '#0a2540', Math.sin(t * 1.2 + f) * (8 + this._whaleSpec[f * 6] * 12), 0.95);
    }

    // 6. Drifting Pelagic Marine Snow & Suspended Suspended Plankton Particulates
    ctx.save();
    ctx.fillStyle = ac ? ac.core : pal.ray;
    for (let ms = 0; ms < 28; ms++) {
      const mx = (((ms * 0.6180339 + t * (0.006 + (ms % 3) * 0.0025)) % 1) + Math.sin(t * 0.6 + ms) * 0.012) * w;
      const my = (((ms * 0.381966 + t * (0.011 + (ms % 4) * 0.003)) % 1)) * h * 0.88;
      ctx.globalAlpha = 0.14 + 0.18 * (0.5 + 0.5 * Math.sin(t * 1.5 + ms * 2.1));
      ctx.beginPath();
      ctx.arc(mx, my, 0.8 + (ms % 3) * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    this._drawBottomPills(ctx, w, h, WYL_WHALE_PALETTES, this.whalePalIdx, 'whalePal', ac ? ac.hex : pal.wave);
  }

  /* ========================================================================
     2. NAI'A: SPINNER DOLPHIN SPLIT-HORIZON (Lush Reef Garden + Bezier Curl)
     ======================================================================== */
  _drawDolphins(ctx, w, h, data) {
    const pal = WYL_DOLPH_PALETTES[this.dolphPalIdx];
    const ac = this.accentColor;
    const t = this._time;
    const st = this._updateSpec(this._dolphSpec, data, 32, 16000, 34, 14, this._dolphPeak);
    const active = st.active;

    const horizonY = h * 0.36;

    const skyG = this._lgrad(ctx, `dsky:${this.dolphPalIdx}:${w}x${h}`, 0, 0, 0, horizonY, [
      0, pal.sky0, 0.42, pal.sky1, 0.78, pal.sky2, 1, pal.sky3,
    ]);
    ctx.fillStyle = skyG;
    ctx.fillRect(0, 0, w, horizonY + 8);

    const sx = w * 0.66, sy = horizonY - h * 0.09;
    ctx.fillStyle = pal.sun;
    ctx.beginPath(); ctx.arc(sx, sy, Math.min(w, h) * (0.068 + st.bass * 0.015), 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = pal.island;
    ctx.beginPath();
    ctx.moveTo(0, horizonY + 4);
    ctx.quadraticCurveTo(w * 0.14, horizonY - h * 0.11, w * 0.34, horizonY + 2);
    ctx.quadraticCurveTo(w * 0.56, horizonY - h * 0.03, w * 0.80, horizonY + 2);
    ctx.quadraticCurveTo(w * 0.92, horizonY - h * 0.06, w, horizonY + 4);
    ctx.closePath();
    ctx.fill();

    const seaG = this._lgrad(ctx, `dsea:${this.dolphPalIdx}:${ac ? ac.hex : ''}:${w}x${h}`, 0, horizonY, 0, h, [
      0, ac ? ac.hex : pal.ocean0, 1, pal.ocean1,
    ]);
    ctx.fillStyle = seaG;
    ctx.fillRect(0, horizonY, w, h - horizonY);

    ctx.save();
    ctx.beginPath(); ctx.rect(0, horizonY, w, h - horizonY); ctx.clip();
    this._drawGodRays(ctx, w, h, ac ? ac.core : pal.wave, active ? st.bass * 1.25 + this._onset * 0.45 : 0);
    ctx.restore();

    if (this.showEqLine) {
      const N = this._dolphSpec.length;
      const waveFillCol = ac ? ac.core : pal.wave;
      ctx.fillStyle = waveFillCol;
      ctx.globalAlpha = 0.28 + st.energy * 0.18;
      ctx.beginPath();
      ctx.moveTo(0, horizonY + 14);
      ctx.lineTo(0, horizonY - this._dolphSpec[0] * h * 0.12);
      for (let i = 1; i < N; i++) {
        const pu = (i - 1) / (N - 1), nu = i / (N - 1);
        const py = horizonY + Math.sin(pu * 10 + t * 2.2) * 5 - this._dolphSpec[i - 1] * h * 0.12;
        const ny = horizonY + Math.sin(nu * 10 + t * 2.2) * 5 - this._dolphSpec[i] * h * 0.12;
        ctx.quadraticCurveTo(pu * w, py, ((pu + nu) * 0.5) * w, (py + ny) * 0.5);
      }
      ctx.lineTo(w, horizonY + 18);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = pal.sky2;
      ctx.globalAlpha = 0.22;
      ctx.fillRect(0, horizonY + 2, w, 14);

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.6;
      ctx.globalAlpha = 0.92;
      ctx.beginPath();
      ctx.moveTo(0, horizonY - this._dolphSpec[0] * h * 0.12);
      for (let i = 1; i < N; i++) {
        const pu = (i - 1) / (N - 1), nu = i / (N - 1);
        const py = horizonY + Math.sin(pu * 10 + t * 2.2) * 5 - this._dolphSpec[i - 1] * h * 0.12;
        const ny = horizonY + Math.sin(nu * 10 + t * 2.2) * 5 - this._dolphSpec[i] * h * 0.12;
        ctx.quadraticCurveTo(pu * w, py, ((pu + nu) * 0.5) * w, (py + ny) * 0.5);
      }
      ctx.stroke();

      // Horizon Spray Peak Pearls
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < N; i += 2) {
        const pk = this._dolphPeak[i];
        if (pk < 0.04) continue;
        const u = i / (N - 1);
        const py = horizonY + Math.sin(u * 10 + t * 2.2) * 5 - pk * h * 0.12 - 5;
        ctx.globalAlpha = Math.min(0.95, 0.35 + pk * 0.65);
        ctx.beginPath(); ctx.arc(u * w, py, 2.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    ctx.fillStyle = pal.reef;
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.quadraticCurveTo(w * 0.22, h * 0.88, w * 0.52, h * 0.92);
    ctx.quadraticCurveTo(w * 0.80, h * 0.87, w, h * 0.93);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = pal.kelp;
    for (let k = 0; k < 12; k++) {
      const kx = w * (0.04 + k * 0.085);
      const kh = h * (0.14 + (k % 3) * 0.05);
      const sw = Math.sin(t * 1.4 + k) * (16 + this._dolphSpec[(k * 5) & 63] * 22);
      ctx.beginPath();
      ctx.moveTo(kx - 4, h);
      ctx.quadraticCurveTo(kx + sw * 0.4, h - kh * 0.5, kx + sw, h - kh);
      ctx.quadraticCurveTo(kx + 8, h - kh * 0.5, kx + 4, h);
      ctx.fill();
    }
    for (let c = 0; c < 6; c++) {
      this._drawCoralCluster(ctx, w * (0.11 + c * 0.16), h * 0.96, c % 2 === 0 ? pal.coral1 : pal.coral2, pal.wave, Math.sin(t + c) * 6, 1.05);
    }

    const drawDolphin = (dx, dy, scale, dir, pitch, wag) => {
      ctx.save();
      ctx.translate(dx, dy);
      ctx.scale(dir * scale, scale);
      ctx.rotate(pitch);

      ctx.fillStyle = pal.dBack;
      ctx.beginPath();
      ctx.moveTo(64, 1);
      ctx.lineTo(48, -2);
      ctx.quadraticCurveTo(36, -15, 0, -18);
      ctx.lineTo(-10, -34); ctx.quadraticCurveTo(-18, -22, -16, -15);
      ctx.quadraticCurveTo(-50, -8, -74, wag * 0.5);
      ctx.lineTo(-92, wag - 16); ctx.lineTo(-82, wag * 0.6); ctx.lineTo(-90, wag + 16);
      ctx.lineTo(-74, wag * 0.5 + 4);
      ctx.quadraticCurveTo(-36, 12, 8, 14);
      ctx.quadraticCurveTo(38, 11, 50, 4);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = pal.dSide;
      ctx.beginPath(); ctx.ellipse(6, 3, 36, 7.5, -0.05, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = pal.dBelly;
      ctx.beginPath(); ctx.moveTo(46, 3); ctx.quadraticCurveTo(16, 14, -28, 9); ctx.quadraticCurveTo(10, 6, 46, 3); ctx.fill();

      ctx.fillStyle = pal.dSide;
      ctx.beginPath(); ctx.moveTo(14, 7); ctx.lineTo(-4, 24); ctx.lineTo(2, 9); ctx.closePath(); ctx.fill();

      ctx.fillStyle = 'rgba(240, 249, 255, 0.58)';
      for (let b = 0; b < 5; b++) {
        ctx.beginPath(); ctx.arc(-96 - b * 11, wag * 0.5 + Math.sin(b * 1.4) * 5, 2.4 - b * 0.3, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    };

    const dCfg = [
      [0.28, 0.56, 1.0, 0, 1],
      [0.52, 0.48, 0.92, 1.5, 1],
      [0.72, 0.64, 0.85, 3.0, -1],
      [0.42, 0.72, 0.78, 4.4, 1],
    ];
    for (let i = 0; i < dCfg.length; i++) {
      const [du, dv, sc, ph, dir] = dCfg[i];
      const sp = this._dolphSpec[(i * 12 + 4) & 63];
      const x = du * w + Math.sin(t * 0.7 + ph) * w * 0.08 * dir;
      const y = dv * h + Math.sin(t * 1.8 + ph) * 18 - sp * 48;
      const pitch = Math.cos(t * 1.8 + ph) * 0.20 - sp * 0.15;
      const wag = Math.sin(t * 4.5 + ph) * (5 + sp * 11);
      drawDolphin(x, y, Math.min(w, h) / 720 * 1.25 * sc, dir, pitch, wag);
    }

    this._drawBottomPills(ctx, w, h, WYL_DOLPH_PALETTES, this.dolphPalIdx, 'dolphPal', ac ? ac.hex : pal.wave);
  }

  /* ========================================================================
     3. HONU & MANTA CORAL CATHEDRAL (Textured Brain Corals + Curved Manta Wings)
     ======================================================================== */
  _drawHonuReef(ctx, w, h, data) {
    const pal = WYL_HONU_PALETTES[this.honuPalIdx];
    const ac = this.accentColor;
    const t = this._time;
    const st = this._updateSpec(this._honuSpec, data, 32, 14000, 34, 14, this._honuPeak);
    const active = st.active;

    const bg = this._lgrad(ctx, `hbg:${this.honuPalIdx}:${w}x${h}`, 0, 0, 0, h, [
      0, pal.top, 0.52, pal.mid, 1, pal.bot,
    ]);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    this._drawGodRays(ctx, w, h, ac ? ac.core : pal.ray, active ? st.energy * 1.8 + this._onset * 0.4 : 0);

    ctx.fillStyle = pal.sand;
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.quadraticCurveTo(w * 0.25, h * 0.79, w * 0.5, h * 0.85);
    ctx.quadraticCurveTo(w * 0.78, h * 0.77, w, h * 0.86);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    const corals = [
      [0.10, 0.87, 46, pal.coral1], [0.24, 0.90, 38, pal.coral3], [0.48, 0.91, 52, pal.coral2],
      [0.73, 0.87, 44, pal.coral1], [0.89, 0.90, 48, pal.coral3],
    ];
    for (let i = 0; i < corals.length; i++) {
      const [cu, cv, cr, col] = corals[i];
      const sp = this._honuSpec[(i * 9) % 48];
      const rx = cu * w, ry = cv * h, rad = cr * (1 + sp * 0.26);
      this._drawCoralCluster(ctx, rx - rad * 0.55, ry, col, pal.tang, Math.sin(t + i) * 5, 0.85);
      ctx.fillStyle = ac ? ac.hex : col;
      ctx.beginPath();
      ctx.ellipse(rx, ry, rad, rad * 0.68, 0, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = pal.sand;
      ctx.lineWidth = 2.0;
      ctx.globalAlpha = 0.55;
      for (let g = 1; g <= 3; g++) {
        ctx.beginPath();
        ctx.arc(rx, ry, rad * (1 - g * 0.22), Math.PI * 1.08, Math.PI * 1.92);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // Hawaiian Yellow Tang Spectrum Wave + Peak Bubbles
    for (let i = 0; i < 48; i++) {
      const sp = this._honuSpec[i];
      const pk = this._honuPeak[i];
      const u = i / 47;
      const yOff = ((i % 3) - 1) * 14 + Math.cos(i * 2.1 + t) * 5;
      const tx = w * (0.08 + u * 0.84) + Math.cos(t * 0.8 + i) * 7;
      const ty = h * 0.68 + Math.sin(u * 10 + t * 1.8) * 12 + yOff - sp * h * 0.22;
      ctx.fillStyle = ac ? ac.core : pal.tang;
      ctx.beginPath();
      ctx.ellipse(tx, ty, 7 + sp * 4, 4.5 + sp * 2.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath(); ctx.moveTo(tx - 6, ty); ctx.lineTo(tx - 11, ty - 4); ctx.lineTo(tx - 11, ty + 4); ctx.closePath(); ctx.fill();
      if (pk > 0.04) {
        const py = h * 0.68 + Math.sin(u * 10 + t * 1.8) * 12 + yOff - pk * h * 0.22 - 9;
        ctx.strokeStyle = ac ? ac.core : pal.ray;
        ctx.lineWidth = 1.0;
        ctx.beginPath(); ctx.arc(tx, py, 2.2, 0, Math.PI * 2); ctx.stroke();
      }
    }

    const mantas = [[0.32, 0.30, 1.15, 0, 1], [0.70, 0.44, 0.90, 2.2, -1]];
    for (let m = 0; m < mantas.length; m++) {
      const [mu, mv, mSc, ph, dir] = mantas[m];
      const sp = this._honuSpec[(m * 14 + 5) % 48];
      const mx = mu * w + Math.sin(t * 0.5 + ph) * 32 * dir;
      const my = mv * h + Math.cos(t * 0.7 + ph) * 18 - sp * 34;
      const flex = Math.sin(t * 2.4 + ph) * (16 + sp * 22);
      ctx.save();
      ctx.translate(mx, my);
      ctx.scale(dir * mSc, mSc);
      ctx.strokeStyle = pal.mantaTop;
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(-24, 0); ctx.quadraticCurveTo(-56, flex * 0.3, -84, flex * 0.2); ctx.stroke();

      ctx.fillStyle = pal.mantaBelly;
      ctx.beginPath();
      ctx.moveTo(32, -3);
      ctx.bezierCurveTo(18, -14, -4, -38 - flex, -18, -54 - flex * 1.1);
      ctx.quadraticCurveTo(-18, -22, -28, 0);
      ctx.quadraticCurveTo(-16, 22, -14, 52 + flex * 0.9);
      ctx.bezierCurveTo(0, 36 + flex, 18, 12, 32, 3);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = pal.mantaTop;
      ctx.beginPath();
      ctx.moveTo(30, -3);
      ctx.bezierCurveTo(16, -12, -2, -35 - flex, -16, -50 - flex * 1.1);
      ctx.quadraticCurveTo(-14, -20, -24, -2);
      ctx.quadraticCurveTo(2, -10, 30, -3);
      ctx.fill();

      ctx.strokeStyle = pal.mantaBelly;
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(30, -5); ctx.lineTo(42, -9); ctx.moveTo(30, 5); ctx.lineTo(42, 9); ctx.stroke();
      ctx.restore();
    }

    const honus = [[0.22, 0.52, 1.38, 0, 1], [0.54, 0.38, 1.18, 1.7, -1], [0.76, 0.58, 1.24, 3.1, -1]];
    for (let i = 0; i < honus.length; i++) {
      const [hu, hv, sc, ph, dir] = honus[i];
      const sp = this._honuSpec[(i * 12 + 2) % 48];
      const hx = hu * w + Math.sin(t * 0.45 + ph) * 24 * dir;
      const hy = hv * h + Math.cos(t * 0.6 + ph) * 14 - sp * 24;
      const flap = Math.sin(t * 2.8 + ph) * (10 + sp * 18);
      ctx.save();
      ctx.translate(hx, hy);
      ctx.scale(dir * sc, sc);
      ctx.rotate(-0.12);
      ctx.fillStyle = pal.turtleSkin;
      ctx.beginPath();
      ctx.moveTo(12, 4); ctx.quadraticCurveTo(4, 29 + flap, -16, 31 + flap); ctx.quadraticCurveTo(-4, 16, 4, 6); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(10, -6); ctx.quadraticCurveTo(-2, -26 - flap * 0.7, -16, -24 - flap * 0.7); ctx.lineTo(0, -8); ctx.fill();
      ctx.beginPath(); ctx.ellipse(-28, 6, 11, 5, 0.25, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(30, -2, 10, 6.5, -0.1, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0f172a'; ctx.beginPath(); ctx.arc(34, -4, 1.4, 0, Math.PI * 2); ctx.fill();

      ctx.fillStyle = pal.turtleShell;
      ctx.beginPath(); ctx.ellipse(0, 0, 27, 16, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = pal.turtlePlate;
      ctx.lineWidth = 1.6;
      ctx.globalAlpha = 0.72;
      ctx.stroke();
      ctx.fillStyle = pal.turtlePlate;
      for (let p = -1; p <= 1; p++) {
        ctx.beginPath(); ctx.ellipse(p * 11.5, -2.5, 5.2, 4.4, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(p * 9.5, 6.2, 4.2, 2.8, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = pal.ray;
      ctx.lineWidth = 1.1;
      ctx.globalAlpha = 0.35;
      ctx.beginPath(); ctx.arc(2, -4, 15, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    this._drawBottomPills(ctx, w, h, WYL_HONU_PALETTES, this.honuPalIdx, 'honuPal', ac ? ac.hex : pal.tang);
  }

  /* ========================================================================
     4. PACIFIC ORCA POD & BIOLUMINESCENT SWELL (Smooth Quadratic Aurora + Tapered Wakes)
     ======================================================================== */
  _drawOrcaAurora(ctx, w, h, data) {
    const pal = WYL_ORCA_PALETTES[this.orcaPalIdx];
    const ac = this.accentColor;
    const t = this._time;
    const st = this._updateSpec(this._orcaSpec, data, 32, 16000, 34, 14, this._orcaPeak);
    const active = st.active;

    const wTgt = active ? Math.min(1, st.bass * 1.2 + st.energy * 1.1 + this._onset * 0.5) : 0;
    this._wakeGlow += (wTgt - this._wakeGlow) * (1 - Math.exp(-this._dt * (wTgt > this._wakeGlow ? 28 : 14)));
    if (this._wakeGlow < 0.002) this._wakeGlow = 0;

    const splitY = h * 0.40;

    const skyG = this._lgrad(ctx, `osky:${this.orcaPalIdx}:${w}x${h}`, 0, 0, 0, splitY, [
      0, pal.sky0, 1, pal.sky1,
    ]);
    ctx.fillStyle = skyG;
    ctx.fillRect(0, 0, w, splitY + 4);

    ctx.fillStyle = '#f8fafc';
    for (let i = 0; i < this._starCount; i++) {
      ctx.globalAlpha = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(t * 1.8 + i));
      ctx.beginPath(); ctx.arc(this._starX[i] * w, this._starY[i] * h, this._starSz[i], 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const N = this._orcaSpec.length;
    const aurCols = [ac ? ac.hex : pal.aur1, ac ? ac.core : pal.aur2, pal.aur3];
    for (let cur = 0; cur < 3; cur++) {
      const aG = this._lgrad(ctx, `aurg:${this.orcaPalIdx}:${cur}:${ac ? ac.hex : ''}:${w}x${h}`, 0, 24, 0, splitY, [
        0, 'rgba(0,0,0,0)', 0.55, aurCols[cur], 1, aurCols[cur],
      ]);
      ctx.fillStyle = aG;
      ctx.globalAlpha = (0.20 + this._wakeGlow * 0.28) * (1 - cur * 0.14);
      ctx.beginPath();
      ctx.moveTo(0, splitY);
      const y0 = splitY * (0.68 - cur * 0.14) - this._orcaSpec[0] * splitY * 0.58;
      ctx.lineTo(0, y0);
      for (let i = 1; i < N; i++) {
        const pu = (i - 1) / (N - 1), nu = i / (N - 1);
        const sp0 = this._orcaSpec[(i - 1 + cur * 10) & 63];
        const sp1 = this._orcaSpec[(i + cur * 10) & 63];
        const py = Math.max(10, splitY * (0.68 - cur * 0.14) - Math.sin(pu * 5 + t * 0.6 + cur) * 16 - sp0 * splitY * 0.58);
        const ny = Math.max(10, splitY * (0.68 - cur * 0.14) - Math.sin(nu * 5 + t * 0.6 + cur) * 16 - sp1 * splitY * 0.58);
        ctx.quadraticCurveTo(pu * w, py, ((pu + nu) * 0.5) * w, (py + ny) * 0.5);
      }
      ctx.lineTo(w, splitY);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    const seaG = this._lgrad(ctx, `osea:${this.orcaPalIdx}:${w}x${h}`, 0, splitY, 0, h, [
      0, pal.ocean0, 1, pal.ocean1,
    ]);
    ctx.fillStyle = seaG;
    ctx.fillRect(0, splitY, w, h - splitY);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = ac ? ac.hex : pal.aur1;
    for (let s = 0; s < 14; s++) {
      const su = (s + 0.5) / 14;
      const sx = su * w + Math.sin(t * 1.4 + s) * 10;
      const sh = 18 + this._orcaSpec[(s * 4) & 63] * 84;
      ctx.globalAlpha = 0.08 + this._wakeGlow * 0.18;
      ctx.fillRect(sx - 6, splitY + 6 + (s % 3) * 14, 12, sh);
    }
    ctx.restore();

    if (this.showEqLine) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = ac ? ac.core : pal.wake;
      ctx.lineWidth = 2.6;
      ctx.globalAlpha = 0.58 + this._wakeGlow * 0.38;
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const u = i / (N - 1);
        const sp = this._orcaSpec[i];
        const wy = splitY + Math.sin(u * 9 + t * 1.9) * 4 - sp * h * 0.075;
        if (i === 0) ctx.moveTo(u * w, wy); else ctx.lineTo(u * w, wy);
      }
      ctx.stroke();

      // Horizon Peak Bioluminescent Pearls
      ctx.fillStyle = ac ? ac.core : pal.wake;
      for (let i = 0; i < N; i += 2) {
        const pk = this._orcaPeak[i];
        if (pk < 0.04) continue;
        const u = i / (N - 1);
        const py = splitY + Math.sin(u * 9 + t * 1.9) * 4 - pk * h * 0.075 - 5;
        ctx.globalAlpha = Math.min(0.95, 0.3 + pk * 0.68);
        ctx.beginPath(); ctx.arc(u * w, py, 2.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    const orcas = [
      [0.44, 0.58, 1.12, 1, 0],
      [0.68, 0.72, 0.86, -1, 1.8],
      [0.24, 0.74, 0.76, 1, 3.2],
    ];
    for (let k = 0; k < orcas.length; k++) {
      const [ou, ov, sc, dir, ph] = orcas[k];
      const sp = this._orcaSpec[(k * 16 + 4) & 63];
      const ox = ou * w + Math.sin(t * 0.45 + ph) * 28 * dir;
      const oy = ov * h + Math.cos(t * 0.7 + ph) * 14 - sp * 32;
      const wag = Math.sin(t * 2.6 + ph) * (8 + sp * 14);

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = ac ? ac.core : pal.wake;
      ctx.globalAlpha = 0.24 + this._wakeGlow * 0.54;
      ctx.beginPath();
      ctx.moveTo(ox - dir * 106 * sc, oy + (wag - 4) * sc);
      ctx.quadraticCurveTo(ox - dir * 170 * sc, oy + 8, ox - dir * 255 * sc, oy - 4);
      ctx.quadraticCurveTo(ox - dir * 170 * sc, oy + 14, ox - dir * 106 * sc, oy + (wag + 5) * sc);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(ox, oy);
      ctx.scale(dir * sc, sc);
      ctx.fillStyle = pal.orcaBlack;
      ctx.beginPath();
      ctx.moveTo(94, 0);
      ctx.bezierCurveTo(72, -22, 24, -28, -10, -20);
      ctx.lineTo(-22, -62); ctx.quadraticCurveTo(-30, -34, -26, -16);
      ctx.quadraticCurveTo(-60, -10, -96, wag * 0.4);
      ctx.lineTo(-116, wag - 22); ctx.lineTo(-104, wag * 0.6); ctx.lineTo(-114, wag + 22);
      ctx.lineTo(-96, wag * 0.4 + 4);
      ctx.bezierCurveTo(-48, 18, 28, 24, 94, 0);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = pal.orcaWhite;
      ctx.beginPath();
      ctx.moveTo(74, 4);
      ctx.quadraticCurveTo(28, 20, -18, 12);
      ctx.quadraticCurveTo(-36, 4, -48, 0);
      ctx.quadraticCurveTo(-18, 10, 26, 8);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath(); ctx.ellipse(58, -5, 11, 4.5, -0.15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = pal.orcaSaddle;
      ctx.globalAlpha = 0.65;
      ctx.beginPath(); ctx.ellipse(-34, -12, 11, 5, 0.4, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = pal.orcaBlack;
      ctx.beginPath(); ctx.ellipse(24, 15, 16, 9, 0.45, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    this._drawBottomPills(ctx, w, h, WYL_ORCA_PALETTES, this.orcaPalIdx, 'orcaPal', ac ? ac.hex : pal.wake);
  }
}
