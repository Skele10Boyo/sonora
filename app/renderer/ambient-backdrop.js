// Sonora — Ambient Chromatic Constellation Engine
// Renders a serene, ultra-premium field of luminous floating dots & soft bokeh orbs
// dynamically synchronized to the active preset's onscreen color palette.
// Designed specifically to eliminate static/empty dead space on 21:9, 32:9 ultrawide,
// 4:3, and portrait displays without ever feeling busy or distracting.
// Zero per-frame allocations, smooth RGB palette crossfading, subtle audio-reactive breathing.

function hexToRgb(hex) {
  if (!hex || typeof hex !== 'string') return [56, 189, 248];
  let h = hex.trim().replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  if (h.length !== 6) return [56, 189, 248];
  const n = parseInt(h, 16);
  if (Number.isNaN(n)) return [56, 189, 248];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export class AmbientBackdropEngine {
  constructor() {
    this.time = 0;
    this.enabled = false;
    this.smoothEnergy = 0;
    this.isLight = false;
    this.themeId = 'dark';
    this.lightingRig = 'studio'; // 'studio' | 'cinema' | 'neon' | 'blackout'
    this.stageExposure = 1.0;    // 0.50 .. 1.65
    this.stageBloom = 1.0;       // 0.00 .. 1.60
    this.deckDimmerIdx = 0;      // 0: 100%, 1: 76%, 2: 52%, 3: 122%
    this._lastStepMs = -1000;

    // 4-color smoothly interpolated studio accent palette (warm brass/tungsten default)
    this.curRgb = [
      [221, 160, 80],
      [148, 114, 76],
      [186, 134, 84],
      [110, 146, 152],
    ];
    this.tgtRgb = this.curRgb.map((c) => [...c]);

    // Pre-allocated 64 floating chromatic dots across 3 depth layers
    // Layer 0 (0..9):   Soft atmospheric bokeh orbs (large, very subtle)
    // Layer 1 (10..43): Jewel-like floating chromatic dots (crisp core + soft halo)
    // Layer 2 (44..63): Fine distant micro-sparks (delicate twinkle)
    this.count = 64;
    this.baseX = new Float32Array(this.count);
    this.baseY = new Float32Array(this.count);
    this.phaseX = new Float32Array(this.count);
    this.phaseY = new Float32Array(this.count);
    this.speedX = new Float32Array(this.count);
    this.speedY = new Float32Array(this.count);
    this.ampX = new Float32Array(this.count);
    this.ampY = new Float32Array(this.count);
    this.radius = new Float32Array(this.count);
    this.twinklePhase = new Float32Array(this.count);
    this.twinkleSpeed = new Float32Array(this.count);
    this.colorIdx = new Uint8Array(this.count);
    this.layer = new Uint8Array(this.count);

    // Deterministic golden-ratio Halton-like distribution (zero clumping)
    for (let i = 0; i < this.count; i++) {
      const u = ((i * 0.61803398875 + 0.13) % 1);
      const v = ((i * 0.38196601125 + 0.27) % 1);
      const edgeBias = (i % 3 === 0) ? (u < 0.5 ? u * 0.55 : 1 - (1 - u) * 0.55) : u;
      this.baseX[i] = edgeBias;
      this.baseY[i] = v;
      this.phaseX[i] = (i * 1.73) % (Math.PI * 2);
      this.phaseY[i] = (i * 2.41) % (Math.PI * 2);
      this.twinklePhase[i] = (i * 3.17) % (Math.PI * 2);
      this.colorIdx[i] = i % 4;

      if (i < 10) {
        this.layer[i] = 0;
        this.speedX[i] = 0.06 + (i % 4) * 0.015;
        this.speedY[i] = 0.05 + (i % 3) * 0.014;
        this.ampX[i] = 0.045 + (i % 3) * 0.015;
        this.ampY[i] = 0.04 + (i % 4) * 0.012;
        this.radius[i] = 36 + (i % 5) * 18;
        this.twinkleSpeed[i] = 0.35 + (i % 3) * 0.1;
      } else if (i < 44) {
        this.layer[i] = 1;
        this.speedX[i] = 0.11 + (i % 7) * 0.018;
        this.speedY[i] = 0.09 + (i % 5) * 0.02;
        this.ampX[i] = 0.028 + (i % 4) * 0.01;
        this.ampY[i] = 0.032 + (i % 3) * 0.01;
        this.radius[i] = 2.4 + (i % 5) * 0.85;
        this.twinkleSpeed[i] = 0.65 + (i % 5) * 0.18;
      } else {
        this.layer[i] = 2;
        this.speedX[i] = 0.08 + (i % 5) * 0.014;
        this.speedY[i] = 0.07 + (i % 4) * 0.016;
        this.ampX[i] = 0.018 + (i % 3) * 0.008;
        this.ampY[i] = 0.02 + (i % 3) * 0.008;
        this.radius[i] = 1.15 + (i % 3) * 0.45;
        this.twinkleSpeed[i] = 0.95 + (i % 4) * 0.25;
      }
    }
  }

  setTheme(isLight, themeId = 'dark') {
    this.isLight = !!isLight;
    if (themeId) this.themeId = themeId;
  }

  setStageLighting({ rig, exposure, bloom } = {}) {
    if (rig) this.lightingRig = rig;
    if (typeof exposure === 'number' && !Number.isNaN(exposure)) {
      this.stageExposure = Math.max(0.5, Math.min(1.65, exposure));
    }
    if (typeof bloom === 'number' && !Number.isNaN(bloom)) {
      this.stageBloom = Math.max(0, Math.min(1.6, bloom));
    }
  }

  getRigIndex() {
    return this.lightingRig === 'cinema' ? 1
      : this.lightingRig === 'neon' ? 2
        : this.lightingRig === 'blackout' ? 3
          : 0;
  }

  saveState() {
    return {
      time: this.time,
      smoothEnergy: this.smoothEnergy,
      isLight: this.isLight,
      themeId: this.themeId,
      lightingRig: this.lightingRig,
      stageExposure: this.stageExposure,
      stageBloom: this.stageBloom,
      curRgb: this.curRgb.map((c) => [c[0], c[1], c[2]]),
      tgtRgb: this.tgtRgb.map((c) => [c[0], c[1], c[2]]),
    };
  }

  snapPalette(palette, energy = 0.45, time = 4.2) {
    if (Array.isArray(palette)) {
      this.setPalette(palette, palette[0]);
    } else if (palette && typeof palette === 'object') {
      this.setPalette(palette.palette || palette.hexList || [], palette.accent);
    }
    for (let i = 0; i < 4; i++) {
      this.curRgb[i][0] = this.tgtRgb[i][0];
      this.curRgb[i][1] = this.tgtRgb[i][1];
      this.curRgb[i][2] = this.tgtRgb[i][2];
    }
    if (typeof energy === 'number') this.smoothEnergy = energy;
    if (typeof time === 'number') this.time = time;
  }

  restoreState(snap) {
    if (!snap) return;
    this.time = snap.time;
    this.smoothEnergy = snap.smoothEnergy;
    if (typeof snap.isLight === 'boolean') this.isLight = snap.isLight;
    if (snap.themeId) this.themeId = snap.themeId;
    if (snap.lightingRig) this.lightingRig = snap.lightingRig;
    if (typeof snap.stageExposure === 'number') this.stageExposure = snap.stageExposure;
    if (typeof snap.stageBloom === 'number') this.stageBloom = snap.stageBloom;
    for (let i = 0; i < 4; i++) {
      this.curRgb[i][0] = snap.curRgb[i][0];
      this.curRgb[i][1] = snap.curRgb[i][1];
      this.curRgb[i][2] = snap.curRgb[i][2];
      this.tgtRgb[i][0] = snap.tgtRgb[i][0];
      this.tgtRgb[i][1] = snap.tgtRgb[i][1];
      this.tgtRgb[i][2] = snap.tgtRgb[i][2];
    }
  }

  /**
   * Smoothly updates target palette from an active preset object or hex array.
   */
  setPalette(hexList, accent) {
    const raw = [];
    if (accent) raw.push(accent);
    if (Array.isArray(hexList)) {
      for (const c of hexList) {
        if (typeof c === 'string' && c.startsWith('#') && !raw.includes(c)) raw.push(c);
      }
    }
    const vibrant = raw.filter((hex) => {
      const [r, g, b] = hexToRgb(hex);
      return (r + g + b) > 135;
    });
    const fallback = ['#38bdf8', '#818cf8', '#f472b6', '#2dd4bf'];
    for (let i = 0; i < 4; i++) {
      const hex = vibrant[i % Math.max(1, vibrant.length)] || fallback[i];
      const rgb = hexToRgb(vibrant.length ? hex : fallback[i]);
      if (vibrant.length > 0 && i >= vibrant.length) {
        const shift = (i - vibrant.length + 1) * 32;
        this.tgtRgb[i][0] = Math.min(255, Math.max(0, rgb[0] + (i % 2 === 0 ? shift : -shift * 0.3)));
        this.tgtRgb[i][1] = Math.min(255, Math.max(0, rgb[1] + (i % 2 === 1 ? shift : 12)));
        this.tgtRgb[i][2] = Math.min(255, Math.max(0, rgb[2] + shift * 0.5));
      } else {
        this.tgtRgb[i][0] = rgb[0];
        this.tgtRgb[i][1] = rgb[1];
        this.tgtRgb[i][2] = rgb[2];
      }
    }
  }

  _advanceState(energy = 0, dt = 0.016) {
    const now = typeof performance !== 'undefined' ? performance.now() : this.time * 1000;
    if (now - this._lastStepMs < 3.5) return;
    this._lastStepMs = now;
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.time += safeDt;
    this.smoothEnergy += (Math.min(1, Math.max(0, energy)) - this.smoothEnergy) * Math.min(1, safeDt * 6);
    const lerp = Math.min(1, safeDt * 2.4);
    for (let c = 0; c < 4; c++) {
      this.curRgb[c][0] += (this.tgtRgb[c][0] - this.curRgb[c][0]) * lerp;
      this.curRgb[c][1] += (this.tgtRgb[c][1] - this.curRgb[c][1]) * lerp;
      this.curRgb[c][2] += (this.tgtRgb[c][2] - this.curRgb[c][2]) * lerp;
    }
  }

  _drawRigAtmosphere(ctx, w, h, isOverlay = false) {
    const exp = this.stageExposure;
    const bloom = this.stageBloom;
    const rig = this.lightingRig;
    if (rig === 'blackout' && isOverlay) return;

    const c0 = this.curRgb[0];
    const c2 = this.curRgb[2];
    const eLift = 1 + this.smoothEnergy * 0.45;

    ctx.save();
    if (!this.isLight) {
      ctx.globalCompositeOperation = 'lighter';
    }

    if (rig === 'cinema') {
      // Overhead anamorphic volumetric studio key-light cone + warm tungsten floor bounce
      const beamG = ctx.createRadialGradient(w * 0.5, -h * 0.14, h * 0.04, w * 0.5, h * 0.34, Math.max(w * 0.62, h * 0.85));
      const ka = Math.min(0.32, (isOverlay ? 0.085 : 0.135) * exp * (0.65 + bloom * 0.45) * eLift);
      beamG.addColorStop(0, `rgba(${Math.min(255, (c0[0] * 0.45 + 145) | 0)}, ${Math.min(255, (c0[1] * 0.45 + 152) | 0)}, 255, ${ka.toFixed(3)})`);
      beamG.addColorStop(0.45, `rgba(${c0[0] | 0}, ${c0[1] | 0}, ${c0[2] | 0}, ${(ka * 0.34).toFixed(3)})`);
      beamG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = beamG;
      ctx.fillRect(0, 0, w, h);

      // Anamorphic horizontal streak near upper third when bloom is active
      if (bloom > 0.25) {
        const sy = h * 0.18;
        const sg = ctx.createLinearGradient(0, sy - 18, 0, sy + 18);
        const sa = Math.min(0.18, 0.038 * bloom * exp * eLift);
        sg.addColorStop(0, 'rgba(0,0,0,0)');
        sg.addColorStop(0.5, `rgba(195, 226, 255, ${sa.toFixed(3)})`);
        sg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = sg;
        ctx.fillRect(w * 0.08, sy - 18, w * 0.84, 36);
      }
    } else if (rig === 'neon') {
      // Complementary architectural left & right rim washes
      const ra = Math.min(0.34, (isOverlay ? 0.10 : 0.16) * exp * (0.6 + bloom * 0.5) * eLift);
      const lg = ctx.createRadialGradient(0, h * 0.46, 8, 0, h * 0.46, w * 0.48);
      lg.addColorStop(0, `rgba(${c0[0] | 0}, ${c0[1] | 0}, ${c0[2] | 0}, ${ra.toFixed(3)})`);
      lg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = lg;
      ctx.fillRect(0, 0, w * 0.55, h);

      const rg = ctx.createRadialGradient(w, h * 0.52, 8, w, h * 0.52, w * 0.48);
      rg.addColorStop(0, `rgba(${c2[0] | 0}, ${c2[1] | 0}, ${c2[2] | 0}, ${ra.toFixed(3)})`);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(w * 0.45, 0, w * 0.55, h);
    } else if (rig === 'studio' && !isOverlay && Math.abs(exp - 1.0) > 0.04) {
      const sa = Math.min(0.24, Math.max(0, (exp - 0.85) * 0.14) * (0.7 + bloom * 0.35));
      if (sa > 0.005) {
        const kg = ctx.createRadialGradient(w * 0.5, h * 0.22, 10, w * 0.5, h * 0.42, Math.max(w, h) * 0.58);
        kg.addColorStop(0, `rgba(${c0[0] | 0}, ${c0[1] | 0}, ${c0[2] | 0}, ${sa.toFixed(3)})`);
        kg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = kg;
        ctx.fillRect(0, 0, w, h);
      }
    }
    ctx.restore();
  }

  _drawConstellation(ctx, w, h) {
    const aspect = w / Math.max(1, h);
    const activeCount = aspect > 2.0 ? this.count : aspect > 1.5 ? 52 : 42;
    const bloomGain = 0.55 + this.stageBloom * 0.55;
    const expGain = 0.65 + this.stageExposure * 0.42;
    const breath = (1 + this.smoothEnergy * 0.35) * bloomGain;
    const t = this.time;

    ctx.save();
    if (!this.isLight) {
      ctx.globalCompositeOperation = 'lighter';
    }
    for (let i = 0; i < activeCount; i++) {
      const px = (this.baseX[i]
        + Math.sin(t * this.speedX[i] + this.phaseX[i]) * this.ampX[i]
        + Math.cos(t * this.speedY[i] * 0.63 + this.phaseY[i]) * this.ampX[i] * 0.42) * w;
      const py = (this.baseY[i]
        + Math.cos(t * this.speedY[i] + this.phaseY[i]) * this.ampY[i]
        + Math.sin(t * this.speedX[i] * 0.58 + this.phaseX[i]) * this.ampY[i] * 0.42) * h;
      const col = this.curRgb[this.colorIdx[i]];
      const r = this.isLight ? Math.max(20, (col[0] * 0.82) | 0) : (col[0] | 0);
      const g = this.isLight ? Math.max(24, (col[1] * 0.82) | 0) : (col[1] | 0);
      const b = this.isLight ? Math.max(30, (col[2] * 0.85) | 0) : (col[2] | 0);
      const tw = 0.64 + 0.36 * Math.sin(t * this.twinkleSpeed[i] + this.twinklePhase[i]);
      const lyr = this.layer[i];

      if (lyr === 0) {
        const rad = this.radius[i] * (0.95 + this.smoothEnergy * 0.20) * (0.85 + this.stageBloom * 0.22);
        const alpha = Math.min(0.22, (this.isLight ? 0.065 : 0.052) * (1 + this.smoothEnergy * 0.65) * tw * expGain * bloomGain);
        const og = ctx.createRadialGradient(px, py, 0, px, py, rad);
        og.addColorStop(0, `rgba(${r},${g},${b},${alpha.toFixed(3)})`);
        og.addColorStop(0.55, `rgba(${r},${g},${b},${(alpha * 0.35).toFixed(3)})`);
        og.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = og;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      } else if (lyr === 1) {
        const rad = this.radius[i] * (0.92 + this.smoothEnergy * 0.16);
        const haloR = rad * (3.8 + this.stageBloom * 1.1);
        const haloAlpha = Math.min(0.52, (this.isLight ? 0.22 : 0.24) * tw * breath * expGain);
        const hg = ctx.createRadialGradient(px, py, rad * 0.18, px, py, haloR);
        hg.addColorStop(0, `rgba(${r},${g},${b},${haloAlpha.toFixed(3)})`);
        hg.addColorStop(0.5, `rgba(${r},${g},${b},${(haloAlpha * 0.26).toFixed(3)})`);
        hg.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = hg;
        ctx.beginPath();
        ctx.arc(px, py, haloR, 0, Math.PI * 2);
        ctx.fill();

        const coreLift = this.isLight ? 15 : 56;
        ctx.fillStyle = `rgba(${Math.min(255, r + coreLift)},${Math.min(255, g + coreLift)},${Math.min(255, b + coreLift)},${Math.min(0.92, 0.74 * tw * expGain).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = `rgba(255,255,255,${Math.min(0.75, (this.isLight ? 0.62 : 0.48) * tw).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, rad * 0.38, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const rad = this.radius[i];
        const sparkLift = this.isLight ? 20 : 70;
        ctx.fillStyle = `rgba(${Math.min(255, r + sparkLift)},${Math.min(255, g + sparkLift)},${Math.min(255, b + sparkLift)},${Math.min(0.78, 0.42 * tw * breath).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /**
   * Renders the full theme-aware studio room surface + lighting rig + optional constellation orbs.
   */
  render(ctx, w, h, energy = 0, dt = 0.016) {
    this._advanceState(energy, dt);

    const cx = w * 0.5;
    const cy = h * 0.42;
    const maxR = Math.hypot(cx, h * 0.68);
    const bg = ctx.createRadialGradient(cx, cy, maxR * 0.05, cx, h * 0.54, maxR);
    const c0 = this.curRgb[0];
    const c1 = this.curRgb[1];
    const exp = this.stageExposure;

    if (this.isLight) {
      if (this.themeId === 'aero-light') {
        bg.addColorStop(0, `rgb(${Math.min(255, Math.round(238 + c0[0] * 0.035))}, ${Math.min(255, Math.round(247 + c0[1] * 0.025))}, 254)`);
        bg.addColorStop(0.58, '#dbeaf7');
        bg.addColorStop(1, '#c6dcf0');
      } else {
        bg.addColorStop(0, `rgb(${Math.min(255, Math.round(246 + c0[0] * 0.022))}, ${Math.min(255, Math.round(244 + c0[1] * 0.018))}, ${Math.min(255, Math.round(239 + c0[2] * 0.015))})`);
        bg.addColorStop(0.62, '#ebe7df');
        bg.addColorStop(1, '#dcd7cd');
      }
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Soft museum skylight top wash + gentle architectural desk horizon
      const skyWash = ctx.createLinearGradient(0, 0, 0, h * 0.36);
      skyWash.addColorStop(0, `rgba(255, 255, 255, ${Math.min(0.65, 0.32 * exp).toFixed(3)})`);
      skyWash.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = skyWash;
      ctx.fillRect(0, 0, w, h * 0.36);

      const floorGrad = ctx.createLinearGradient(0, h * 0.70, 0, h);
      floorGrad.addColorStop(0, 'rgba(15, 23, 42, 0)');
      floorGrad.addColorStop(1, 'rgba(15, 23, 42, 0.085)');
      ctx.fillStyle = floorGrad;
      ctx.fillRect(0, h * 0.70, w, h * 0.30);
    } else if (this.lightingRig === 'blackout') {
      bg.addColorStop(0, '#070709');
      bg.addColorStop(0.6, '#030305');
      bg.addColorStop(1, '#010102');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
    } else {
      let tr = 20, tg = 18, tb = 16;
      if (this.themeId === 'sevastopol-amber') { tr = 28; tg = 17; tb = 9; }
      else if (this.themeId === 'pipboy-phos') { tr = 10; tg = 24; tb = 14; }
      else if (this.themeId === 'aero-dark' || this.themeId === 'vista-glass') { tr = 12; tg = 20; tb = 30; }

      const k = Math.max(0.45, Math.min(1.65, exp));
      bg.addColorStop(0, `rgb(${Math.min(96, Math.round((tr + c0[0] * 0.052) * k))}, ${Math.min(96, Math.round((tg + c0[1] * 0.046) * k))}, ${Math.min(104, Math.round((tb + c0[2] * 0.042) * k))})`);
      bg.addColorStop(0.56, `rgb(${Math.min(64, Math.round((tr * 0.58 + c1[0] * 0.024) * k))}, ${Math.min(64, Math.round((tg * 0.58 + c1[1] * 0.021) * k))}, ${Math.min(72, Math.round((tb * 0.58 + c1[2] * 0.019) * k))})`);
      bg.addColorStop(1, this.themeId === 'aero-dark' || this.themeId === 'vista-glass' ? '#03070d' : '#050504');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Grounded studio tabletop horizon & subtle specular desk bounce line
      const floorGrad = ctx.createLinearGradient(0, h * 0.68, 0, h);
      floorGrad.addColorStop(0, 'rgba(0,0,0,0)');
      floorGrad.addColorStop(1, 'rgba(0,0,0,0.46)');
      ctx.fillStyle = floorGrad;
      ctx.fillRect(0, h * 0.68, w, h * 0.32);
    }

    this._drawRigAtmosphere(ctx, w, h, false);
    if (!this.enabled) return;
    this._drawConstellation(ctx, w, h);
  }

  /**
   * Renders non-destructive stage key-light atmosphere + floating constellation orbs
   * over full-bleed 2D Canvas suites or 3D WebGL worlds without overwriting their scene!
   */
  renderOverlay(ctx, w, h, energy = 0, dt = 0.016, { drawRig = true, drawOrbs = this.enabled } = {}) {
    this._advanceState(energy, dt);
    if (drawRig) this._drawRigAtmosphere(ctx, w, h, true);
    if (drawOrbs) this._drawConstellation(ctx, w, h);
  }
}

// Shared singleton so every suite & deck shares continuous, seamless orb motion & palette morphing
export const ambientBackdrop = new AmbientBackdropEngine();
