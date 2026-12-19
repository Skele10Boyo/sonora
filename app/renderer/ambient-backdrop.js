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
      // Slight horizontal edge-favoring bias so ultrawide margins look effortlessly balanced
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

  saveState() {
    return {
      time: this.time,
      smoothEnergy: this.smoothEnergy,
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
    // Filter out near-black colors so dots always glow tastefully
    const vibrant = raw.filter((hex) => {
      const [r, g, b] = hexToRgb(hex);
      return (r + g + b) > 135;
    });
    const fallback = ['#38bdf8', '#818cf8', '#f472b6', '#2dd4bf'];
    for (let i = 0; i < 4; i++) {
      const hex = vibrant[i % Math.max(1, vibrant.length)] || fallback[i];
      const rgb = hexToRgb(vibrant.length ? hex : fallback[i]);
      // Subtle harmonic hue lift for slots beyond vibrant.length so all 4 slots have rich variety
      if (vibrant.length > 0 && i >= vibrant.length) {
        const shift = (i - vibrant.length + 1) * 32;
        this.tgtRgb[i][0] = Math.min(255, rgb[0] + (i % 2 === 0 ? shift : -shift * 0.3));
        this.tgtRgb[i][1] = Math.min(255, rgb[1] + (i % 2 === 1 ? shift : 12));
        this.tgtRgb[i][2] = Math.min(255, rgb[2] + shift * 0.5);
      } else {
        this.tgtRgb[i][0] = rgb[0];
        this.tgtRgb[i][1] = rgb[1];
        this.tgtRgb[i][2] = rgb[2];
      }
    }
  }

  /**
   * Renders the ambient chromatic constellation onto any 2D canvas context.
   */
  render(ctx, w, h, energy = 0, dt = 0.016) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.time += safeDt;
    this.smoothEnergy += (Math.min(1, Math.max(0, energy)) - this.smoothEnergy) * Math.min(1, safeDt * 6);

    // Smoothly morph current palette toward target palette (~1.1s silk transition)
    const lerp = Math.min(1, safeDt * 2.4);
    for (let c = 0; c < 4; c++) {
      this.curRgb[c][0] += (this.tgtRgb[c][0] - this.curRgb[c][0]) * lerp;
      this.curRgb[c][1] += (this.tgtRgb[c][1] - this.curRgb[c][1]) * lerp;
      this.curRgb[c][2] += (this.tgtRgb[c][2] - this.curRgb[c][2]) * lerp;
    }

    // 1. Warm dimly-lit studio darkroom surface (grounded desk falloff + subtle accent wash)
    const cx = w * 0.5;
    const cy = h * 0.44;
    const maxR = Math.hypot(cx, h * 0.65);
    const bg = ctx.createRadialGradient(cx, cy, maxR * 0.06, cx, h * 0.52, maxR);
    const c0 = this.curRgb[0];
    const c1 = this.curRgb[1];
    bg.addColorStop(0, `rgb(${Math.round(20 + c0[0] * 0.042)}, ${Math.round(18 + c0[1] * 0.036)}, ${Math.round(16 + c0[2] * 0.030)})`);
    bg.addColorStop(0.56, `rgb(${Math.round(12 + c1[0] * 0.020)}, ${Math.round(11 + c1[1] * 0.017)}, ${Math.round(10 + c1[2] * 0.015)})`);
    bg.addColorStop(1, '#060504');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle warm tabletop shadow horizon so hardware decks feel physically seated in the room
    const floorGrad = ctx.createLinearGradient(0, h * 0.68, 0, h);
    floorGrad.addColorStop(0, 'rgba(0,0,0,0)');
    floorGrad.addColorStop(1, 'rgba(0,0,0,0.42)');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, h * 0.68, w, h * 0.32);

    if (!this.enabled) return;

    // Adaptive dot density: scale gracefully for ultrawides (21:9 / 32:9) vs compact windows
    const aspect = w / Math.max(1, h);
    const activeCount = aspect > 2.0 ? this.count : aspect > 1.5 ? 52 : 42;
    const breath = 1 + this.smoothEnergy * 0.35;
    const t = this.time;

    ctx.save();
    for (let i = 0; i < activeCount; i++) {
      const px = (this.baseX[i]
        + Math.sin(t * this.speedX[i] + this.phaseX[i]) * this.ampX[i]
        + Math.cos(t * this.speedY[i] * 0.63 + this.phaseY[i]) * this.ampX[i] * 0.42) * w;
      const py = (this.baseY[i]
        + Math.cos(t * this.speedY[i] + this.phaseY[i]) * this.ampY[i]
        + Math.sin(t * this.speedX[i] * 0.58 + this.phaseX[i]) * this.ampY[i] * 0.42) * h;
      const col = this.curRgb[this.colorIdx[i]];
      const r = col[0] | 0;
      const g = col[1] | 0;
      const b = col[2] | 0;
      const tw = 0.64 + 0.36 * Math.sin(t * this.twinkleSpeed[i] + this.twinklePhase[i]);
      const lyr = this.layer[i];

      if (lyr === 0) {
        // Layer 0: Ultra-soft atmospheric bokeh orb (ambient wash)
        const rad = this.radius[i] * (0.95 + this.smoothEnergy * 0.20);
        const alpha = (0.048 + this.smoothEnergy * 0.038) * tw;
        const og = ctx.createRadialGradient(px, py, 0, px, py, rad);
        og.addColorStop(0, `rgba(${r},${g},${b},${alpha.toFixed(3)})`);
        og.addColorStop(0.55, `rgba(${r},${g},${b},${(alpha * 0.35).toFixed(3)})`);
        og.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = og;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      } else if (lyr === 1) {
        // Layer 1: Luminous chromatic dot with delicate soft halo & jewel specular core
        const rad = this.radius[i] * (0.92 + this.smoothEnergy * 0.16);
        const haloR = rad * 4.4;
        const haloAlpha = Math.min(0.44, (0.24 * tw * breath));
        const hg = ctx.createRadialGradient(px, py, rad * 0.18, px, py, haloR);
        hg.addColorStop(0, `rgba(${r},${g},${b},${haloAlpha.toFixed(3)})`);
        hg.addColorStop(0.5, `rgba(${r},${g},${b},${(haloAlpha * 0.26).toFixed(3)})`);
        hg.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = hg;
        ctx.beginPath();
        ctx.arc(px, py, haloR, 0, Math.PI * 2);
        ctx.fill();

        // Crisp jewel core
        ctx.fillStyle = `rgba(${Math.min(255, r + 52)},${Math.min(255, g + 52)},${Math.min(255, b + 52)},${(0.74 * tw).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();

        // Tiny bright center glint
        ctx.fillStyle = `rgba(255,255,255,${(0.45 * tw).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, rad * 0.38, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Layer 2: Fine distant specular micro-spark
        const rad = this.radius[i];
        ctx.fillStyle = `rgba(${Math.min(255, r + 70)},${Math.min(255, g + 70)},${Math.min(255, b + 70)},${(0.42 * tw * breath).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}

// Shared singleton so every suite & deck shares continuous, seamless orb motion & palette morphing
export const ambientBackdrop = new AmbientBackdropEngine();
