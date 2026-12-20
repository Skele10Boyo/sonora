// Sonora — Cinematic Atmospheric Worlds Suite (10 Multi-Plane Scenic Environments)
// High-detail atmospheric illustration engine featuring true architectural silhouettes,
// perspective water reflections, layered mountain/dune geology, starry twilight skies,
// and audio-reactive lighting. Zero per-frame allocations in hot loops.

import { extractLogBands } from './dynamics-tuner.js';
import { getSurfacePattern } from './brand-emblems.js';

export class CinematicWorldsSuite {
  constructor() {
    this.time = 0;
    this.showEqLine = true;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.particles = new Float32Array(360);
    for (let i = 0; i < 360; i++) {
      this.particles[i] = ((i * 73 + (i * i) * 19) % 997) / 997;
    }
    this.stars = new Float32Array(210); // 70 stars * (x, y, brightness)
    for (let i = 0; i < 70; i++) {
      this.stars[i * 3] = ((i * 0.6180339887) % 1);
      this.stars[i * 3 + 1] = ((i * 0.3819660113 + (i % 7) * 0.07) % 1) * 0.56;
      this.stars[i * 3 + 2] = 0.25 + ((i * 17) % 10) * 0.075;
    }
  }

  _update(data, dt) {
    const safeDt = Math.min(0.05, Math.max(0.0004, dt || 0.016));
    this.time += safeDt;
    const stats = extractLogBands(data, this.bands, this.peaks, safeDt, {
      minHz: 24, maxHz: 18500, attack: 38, release: 12, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;
  }

  _drawStars(ctx, w, h, alpha = 0.8) {
    ctx.save();
    for (let i = 0; i < 70; i++) {
      const sx = this.stars[i * 3] * w;
      const sy = this.stars[i * 3 + 1] * h;
      const sb = this.stars[i * 3 + 2];
      const tw = 0.55 + 0.45 * Math.sin(this.time * (1.8 + (i % 5) * 0.6) + i * 2.1);
      ctx.fillStyle = i % 5 === 0 ? '#bae6fd' : i % 7 === 0 ? '#fef3c7' : '#ffffff';
      ctx.globalAlpha = sb * tw * alpha;
      const r = sb > 0.78 ? 1.55 : 0.95;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawWaterRipples(ctx, w, h, horizonY, colA, colB, count = 26) {
    const waterH = h - horizonY;
    for (let i = 0; i < count; i++) {
      const u = (i + 0.5) / count;
      const y = horizonY + Math.pow(u, 1.38) * waterH;
      const sp = this.bands[i % 32];
      const sw = w * (0.04 + sp * 0.085) * (0.4 + u * 1.1);
      const sx = ((this.particles[i * 3] * w + Math.sin(this.time * 0.9 + i * 1.7) * 18) % w + w) % w;
      ctx.fillStyle = i % 2 === 0 ? colA : colB;
      ctx.globalAlpha = (0.08 + sp * 0.24) * (1 - u * 0.35);
      ctx.fillRect(sx - sw * 0.5, y, sw, Math.max(1.2, 1.2 + u * 2.2));
    }
    ctx.globalAlpha = 1;
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);
    const t = this.time;
    const horizonY = h * 0.64;

    if (mode === 'cine-bladerunner') {
      this._renderBladeRunner(ctx, w, h, horizonY, t);
    } else if (mode === 'cine-shibuya') {
      this._renderShibuya(ctx, w, h, horizonY, t);
    } else if (mode === 'cine-aurora') {
      this._renderAurora(ctx, w, h, horizonY, t);
    } else if (mode === 'cine-sahara') {
      this._renderSahara(ctx, w, h, horizonY, t);
    } else if (mode === 'cine-kyoto') {
      this._renderKyoto(ctx, w, h, horizonY, t);
    } else if (mode === 'cine-abyss') {
      this._renderAbyss(ctx, w, h, horizonY, t);
    } else if (mode === 'cine-caldera') {
      this._renderCaldera(ctx, w, h, horizonY, t);
    } else if (mode === 'cine-dolomites') {
      this._renderDolomites(ctx, w, h, horizonY, t);
    } else if (mode === 'cine-venice') {
      this._renderVenice(ctx, w, h, horizonY, t);
    } else {
      this._renderEclipse(ctx, w, h, horizonY, t);
    }
  }

  _renderBladeRunner(ctx, w, h, horizonY, t) {
    // Smog-amber to midnight cyberpunk sky
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, '#04060e');
    sky.addColorStop(0.58, '#170d26');
    sky.addColorStop(0.86, '#3a1426');
    sky.addColorStop(1, '#5c221c');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizonY);

    // Sweeping volumetric spinner searchlights
    ctx.save();
    for (let b = 0; b < 4; b++) {
      const bx = w * (0.14 + b * 0.24);
      const ang = Math.sin(t * (0.42 + b * 0.11) + b * 1.9) * 0.42;
      const g = ctx.createLinearGradient(bx, horizonY, bx + Math.sin(ang) * h, 0);
      g.addColorStop(0, b % 2 === 0 ? `rgba(56,189,248,${(0.18 + this.mid * 0.14).toFixed(3)})` : `rgba(255,95,140,${(0.16 + this.bass * 0.14).toFixed(3)})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(bx - 12, horizonY);
      ctx.lineTo(bx + Math.sin(ang) * h - 75, 0);
      ctx.lineTo(bx + Math.sin(ang) * h + 75, 0);
      ctx.lineTo(bx + 12, horizonY);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Monumental Tyrell Pyramidal Arcology in background center-right
    const px = w * 0.66;
    const pw = w * 0.30;
    const ph = h * 0.42;
    const pyrGrad = ctx.createLinearGradient(px - pw * 0.5, horizonY - ph, px + pw * 0.5, horizonY);
    pyrGrad.addColorStop(0, '#0a0b15');
    pyrGrad.addColorStop(1, '#1d1222');
    ctx.fillStyle = pyrGrad;
    ctx.beginPath();
    ctx.moveTo(px - pw * 0.5, horizonY);
    ctx.lineTo(px - pw * 0.16, horizonY - ph);
    ctx.lineTo(px + pw * 0.16, horizonY - ph);
    ctx.lineTo(px + pw * 0.5, horizonY);
    ctx.closePath();
    ctx.fill();
    // Diagonal sunlit amber edge & recessed terraced light bands on arcology
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.34)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    for (let r = 1; r <= 7; r++) {
      const f = r / 8;
      const ry = horizonY - ph * (1 - f);
      const half = pw * (0.16 + f * 0.34) * 0.88;
      ctx.fillStyle = r % 2 === 0 ? 'rgba(251, 191, 36, 0.35)' : 'rgba(56, 189, 248, 0.25)';
      ctx.fillRect(px - half, ry, half * 2, 1.5);
    }

    // Layered foreground skyscrapers with crisp window matrices & red aviation strobes
    const count = 22;
    const colW = w / count;
    for (let i = 0; i < count; i++) {
      const seed = this.particles[i * 5];
      const bw = colW * (0.78 + (seed % 0.3));
      const bx = i * colW + (colW - bw) * 0.5;
      const bh = h * (0.14 + seed * 0.30) + this.bands[(i * 3) % 32] * h * 0.10;
      const by = horizonY - bh;

      ctx.fillStyle = i % 3 === 0 ? '#070912' : '#0b0e1c';
      ctx.fillRect(bx, by, bw, bh);
      // Rim edge catching neon city smog
      ctx.fillStyle = i % 2 === 0 ? 'rgba(0, 240, 255, 0.24)' : 'rgba(255, 42, 133, 0.24)';
      ctx.fillRect(bx, by, 1.5, bh);

      // Lit window grid
      const rows = Math.min(22, Math.floor(bh / 9));
      const cols = Math.max(2, Math.floor(bw / 8));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const hVal = ((i * 31 + r * 17 + c * 13) % 23) / 23;
          if (hVal < 0.54) continue;
          ctx.fillStyle = hVal > 0.88 ? '#38bdf8' : hVal > 0.72 ? '#fbbf24' : '#f472b6';
          ctx.globalAlpha = 0.25 + (hVal - 0.5) * 1.1;
          ctx.fillRect(bx + 3 + c * 7.5, by + 5 + r * 8.5, 4.2, 3.2);
        }
      }
      ctx.globalAlpha = 1;

      // Rooftop spire + blinking red beacon
      if (seed > 0.45) {
        const sx = bx + bw * 0.5;
        ctx.strokeStyle = '#1f2937';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(sx, by);
        ctx.lineTo(sx, by - 22);
        ctx.stroke();
        const blink = 0.35 + 0.65 * Math.max(0, Math.sin(t * 2.8 + i * 1.7));
        ctx.fillStyle = `rgba(239, 68, 68, ${blink.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, by - 22, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Wet neon-slick boulevard reflection below horizon
    const road = ctx.createLinearGradient(0, horizonY, 0, h);
    road.addColorStop(0, '#140c1e');
    road.addColorStop(0.45, '#090a14');
    road.addColorStop(1, '#04050a');
    ctx.fillStyle = road;
    ctx.fillRect(0, horizonY, w, h - horizonY);

    // Perspective wet reflections of neon towers
    for (let i = 0; i < 16; i++) {
      const rx = (i + 0.5) * (w / 16);
      const sp = this.bands[i * 2];
      const rh = (h - horizonY) * (0.28 + sp * 0.62);
      const rg = ctx.createLinearGradient(rx, horizonY, rx, horizonY + rh);
      rg.addColorStop(0, i % 2 === 0 ? 'rgba(0, 240, 255, 0.30)' : 'rgba(255, 42, 133, 0.30)');
      rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = rg;
      ctx.fillRect(rx - (w / 36), horizonY + 2, w / 18, rh);
    }
    this._drawWaterRipples(ctx, w, h, horizonY, '#38bdf8', '#ff2a85', 28);

    // Optional horizon reflection EQ trace
    if (this.showEqLine) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const x = (i / 31) * w;
        const y = horizonY + 1 + this.bands[i] * (h - horizonY) * 0.35;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Slanted neon acid rain streaks
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 85; i++) {
      const px = ((this.particles[i * 3] + t * 0.09) % 1) * w;
      const py = ((this.particles[i * 3 + 1] + t * (0.55 + this.energy * 0.45)) % 1) * h;
      ctx.moveTo(px, py);
      ctx.lineTo(px - 4.5, py + 16);
    }
    ctx.stroke();
  }

  _renderShibuya(ctx, w, h, horizonY, t) {
    // Procedural multi-depth rain-soaked Tokyo night canyon with glowing tower grids & neon mist
    const panX = Math.sin(t * 0.24) * w * 0.008;
    const panY = Math.cos(t * 0.19) * h * 0.004;
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#040614');
    sky.addColorStop(0.45, '#12102c');
    sky.addColorStop(0.66, '#261436');
    sky.addColorStop(1, '#050710');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Distant Tokyo skyline silhouettes + lit office window matrices framing vanishing canyon
    const drawTower = (tx, tw, th, fill, tintA, tintB, seed) => {
      const ty = horizonY - th;
      ctx.fillStyle = fill;
      ctx.fillRect(tx, ty, tw, th + 4);
      const cols = Math.max(3, Math.floor(tw / 12));
      const rows = Math.max(6, Math.floor(th / 14));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const hsh = Math.sin((r * 31 + c * 17 + seed * 97) * 12.9898) * 43758.5453;
          const v = hsh - Math.floor(hsh);
          if (v > 0.56) {
            ctx.fillStyle = v > 0.86 ? tintB : v > 0.72 ? tintA : 'rgba(255, 232, 180, 0.36)';
            ctx.fillRect(tx + 3 + c * (tw / cols), ty + 5 + r * (th / rows), Math.max(2, tw / cols - 4.5), 4);
          }
        }
      }
    };
    const canyonOff = panX * 0.6;
    drawTower(w * 0.30 + canyonOff * 0.4, w * 0.08, h * 0.36, '#090b1a', 'rgba(56,189,248,0.34)', 'rgba(244,63,94,0.36)', 1);
    drawTower(w * 0.40 + canyonOff * 0.3, w * 0.09, h * 0.28, '#0b0e20', 'rgba(168,85,247,0.28)', 'rgba(56,189,248,0.32)', 2);
    drawTower(w * 0.53 + canyonOff * 0.3, w * 0.10, h * 0.32, '#090c1c', 'rgba(244,63,94,0.30)', 'rgba(251,191,36,0.34)', 3);
    drawTower(w * 0.64 + canyonOff * 0.4, w * 0.08, h * 0.40, '#080b18', 'rgba(56,189,248,0.38)', 'rgba(236,72,153,0.34)', 4);
    // Flanking foreground Shibuya high-rise blocks
    drawTower(-12 + canyonOff, w * 0.26, h * 0.64, '#060814', 'rgba(244,63,94,0.44)', 'rgba(56,189,248,0.42)', 5);
    drawTower(w * 0.76 + canyonOff, w * 0.26, h * 0.66, '#060814', 'rgba(56,189,248,0.44)', 'rgba(168,85,247,0.40)', 6);
    // Wet dark asphalt street plane
    const roadG = ctx.createLinearGradient(0, horizonY, 0, h);
    roadG.addColorStop(0, '#0b0d1b');
    roadG.addColorStop(0.45, '#070914');
    roadG.addColorStop(1, '#03040a');
    ctx.fillStyle = roadG;
    ctx.fillRect(0, horizonY, w, h - horizonY);

    // Atmospheric neon city mist glowing down the canyon vanishing point
    const vpX = w * 0.5 + panX * 0.5;
    const vpY = horizonY * 0.96;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const canyonGlow = ctx.createRadialGradient(vpX, vpY, 10, vpX, vpY, w * 0.42);
    canyonGlow.addColorStop(0, `rgba(255, 62, 130, ${(0.18 + this.bass * 0.18).toFixed(3)})`);
    canyonGlow.addColorStop(0.45, `rgba(56, 189, 248, ${(0.10 + this.mid * 0.12).toFixed(3)})`);
    canyonGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = canyonGlow;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // 3 perspective-fitted illuminated LED jumbotron billboards mounted on flanking towers
    const screens = [
      { x: w * 0.055 + panX * 0.7, y: h * 0.14, sw: w * 0.19, sh: h * 0.24, skew: 0.16, colA: '#f43f5e', colB: '#f59e0b', bOff: 0, kanji: '渋谷音響' },
      { x: w * 0.755 + panX * 0.7, y: h * 0.12, sw: w * 0.19, sh: h * 0.26, skew: -0.16, colA: '#0ea5e9', colB: '#6366f1', bOff: 10, kanji: '東京夜景' },
      { x: w * 0.275 + panX * 0.5, y: h * 0.23, sw: w * 0.125, sh: h * 0.145, skew: 0.08, colA: '#ec4899', colB: '#38bdf8', bOff: 18, kanji: '生放送' },
    ];
    for (let s = 0; s < screens.length; s++) {
      const sc = screens[s];
      const sp = this.bands[(sc.bOff + 2) % 32];
      ctx.save();
      ctx.translate(sc.x + sc.sw * 0.5, sc.y + sc.sh * 0.5);
      ctx.transform(1, sc.skew, 0, 1, 0, 0);
      const x0 = -sc.sw * 0.5;
      const y0 = -sc.sh * 0.5;

      // Ambient LED bloom onto wet rain mist
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const bloom = ctx.createRadialGradient(0, 0, sc.sw * 0.1, 0, 0, sc.sw * 0.95);
      bloom.addColorStop(0, s === 1 ? `rgba(56, 189, 248, ${(0.22 + sp * 0.22).toFixed(3)})` : `rgba(244, 63, 94, ${(0.22 + sp * 0.22).toFixed(3)})`);
      bloom.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = bloom;
      ctx.fillRect(x0 - sc.sw * 0.4, y0 - sc.sh * 0.4, sc.sw * 1.8, sc.sh * 1.8);
      ctx.restore();

      // Dark anodized steel frame & recessed glass cabinet
      ctx.fillStyle = 'rgba(7, 9, 18, 0.90)';
      ctx.fillRect(x0 - 4, y0 - 4, sc.sw + 8, sc.sh + 8);
      const scrG = ctx.createLinearGradient(x0, y0, x0 + sc.sw, y0 + sc.sh);
      scrG.addColorStop(0, sc.colA);
      scrG.addColorStop(1, sc.colB);
      ctx.fillStyle = scrG;
      ctx.globalAlpha = 0.24 + sp * 0.16;
      ctx.fillRect(x0, y0, sc.sw, sc.sh);
      ctx.globalAlpha = 1;

      // High-density 10-band live SMD LED spectrum inside jumbotron
      const barCount = 10;
      const pad = 8;
      const bw = (sc.sw - pad * 2) / barCount;
      for (let k = 0; k < barCount; k++) {
        const kv = this.bands[(sc.bOff + k * 2) % 32];
        const segs = Math.max(1, Math.round(kv * 11));
        const segH = (sc.sh - 26) / 11;
        for (let g = 0; g < segs; g++) {
          const gy = y0 + sc.sh - 8 - (g + 1) * segH;
          ctx.fillStyle = g > 8 ? '#fef08a' : g > 5 ? '#ffffff' : sc.colA;
          ctx.globalAlpha = 0.65 + (g / 11) * 0.35;
          ctx.fillRect(x0 + pad + k * bw + 1.5, gy + 1, Math.max(2, bw - 3.5), Math.max(1.5, segH - 2.2));
        }
      }
      ctx.globalAlpha = 1;

      // Subtle Kanji broadcast header & fine LED pixel scanlines
      ctx.font = `700 ${Math.max(9, Math.round(sc.sh * 0.11))}px "Noto Sans JP", "Yu Gothic", sans-serif`;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
      ctx.textAlign = 'left';
      ctx.fillText(sc.kanji, x0 + pad, y0 + Math.max(13, sc.sh * 0.14));
      ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
      for (let ly = y0; ly < y0 + sc.sh; ly += 3.5) {
        ctx.fillRect(x0, ly, sc.sw, 1);
      }
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.28)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(x0 - 3, y0 - 3, sc.sw + 6, sc.sh + 6);
      ctx.restore();
    }

    // Subtle rain-slick Shibuya scramble crosswalk stripes blended onto the wet foreground asphalt
    ctx.save();
    for (let z = -4; z <= 4; z++) {
      const topX = vpX + z * (w * 0.058);
      const botX = vpX + z * (w * 0.132);
      const topW = w * 0.026;
      const botW = w * 0.064;
      const stripeG = ctx.createLinearGradient(0, horizonY + 14, 0, h);
      stripeG.addColorStop(0, `rgba(226, 232, 240, ${(0.04 + this.energy * 0.04).toFixed(3)})`);
      stripeG.addColorStop(0.55, `rgba(226, 232, 240, ${(0.11 + this.energy * 0.08).toFixed(3)})`);
      stripeG.addColorStop(1, 'rgba(203, 213, 225, 0.06)');
      ctx.fillStyle = stripeG;
      ctx.beginPath();
      ctx.moveTo(topX - topW * 0.5, horizonY + 16);
      ctx.lineTo(topX + topW * 0.5, horizonY + 16);
      ctx.lineTo(botX + botW * 0.5, h - 4);
      ctx.lineTo(botX - botW * 0.5, h - 4);
      ctx.closePath();
      ctx.fill();
    }

    // Shimmering vertical neon puddle reflections across wet foreground asphalt
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 16; i++) {
      const u = (i + 0.5) / 16;
      const rx = u * w;
      const sp = this.bands[(i * 2) % 32];
      const rh = (h - horizonY) * (0.28 + sp * 0.62);
      const col = i % 3 === 0 ? '244, 63, 94' : i % 3 === 1 ? '56, 189, 248' : '251, 191, 36';
      const rg = ctx.createLinearGradient(rx, horizonY, rx, horizonY + rh);
      rg.addColorStop(0, `rgba(${col}, ${(0.14 + sp * 0.18).toFixed(3)})`);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(rx - w * 0.024, horizonY + 2, w * 0.048, rh);
    }

    // Warm crimson/amber traffic bokeh lights drifting across distant crossing
    for (let c = 0; c < 6; c++) {
      const dir = c % 2 === 0 ? 1 : -1;
      const cx = (((this.particles[c * 9] + t * 0.06 * dir) % 1) + 1) % 1 * w;
      const cy = horizonY + 4 + (c % 3) * 8;
      const cr = 12 + (c % 3) * 6 + this.bass * 10;
      const bg = ctx.createRadialGradient(cx, cy, 1, cx, cy, cr);
      bg.addColorStop(0, c % 2 === 0 ? 'rgba(255, 80, 95, 0.72)' : 'rgba(255, 244, 214, 0.68)');
      bg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(cx, cy, cr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    this._drawWaterRipples(ctx, w, h, horizonY, '#ff3d71', '#38bdf8', 24);

    if (this.showEqLine) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.52)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const x = (i / 31) * w;
        const y = horizonY + 3 + this.bands[i] * (h - horizonY) * 0.22;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Dual-layer cinematic neon rain streaks (distant mist + crisp foreground streaks)
    ctx.save();
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.16)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (let i = 0; i < 65; i++) {
      const px = ((this.particles[i * 3] + t * 0.03) % 1) * w;
      const py = ((this.particles[i * 3 + 1] + t * (0.58 + this.energy * 0.25)) % 1) * h;
      ctx.moveTo(px, py);
      ctx.lineTo(px - 2.2, py + 12);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.30)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (let i = 65; i < 105; i++) {
      const px = ((this.particles[i * 3] + t * 0.055) % 1) * w;
      const py = ((this.particles[i * 3 + 1] + t * (0.95 + this.energy * 0.35)) % 1) * h;
      ctx.moveTo(px, py);
      ctx.lineTo(px - 4.0, py + 24);
    }
    ctx.stroke();
    ctx.restore();
  }

  _renderAurora(ctx, w, h, horizonY, t) {
    // Deep Arctic night sky & crisp starfield
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, '#01050c');
    sky.addColorStop(0.55, '#041422');
    sky.addColorStop(1, '#092434');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizonY);
    this._drawStars(ctx, w, h, 0.92);

    // Multi-curtain continuous silk-folded Aurora Borealis (smooth overlapping plumes, zero blocky vertical bar gaps)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let layer = 0; layer < 3; layer++) {
      const cols = 64;
      const colW = w / cols;
      for (let i = 0; i <= cols; i++) {
        const u = i / cols;
        const x = u * w;
        const sp = this.bands[(Math.floor(u * 30) + layer * 5) % 32];
        const wave = Math.sin(u * 5.2 + t * (0.42 + layer * 0.11) + layer * 1.4) * 34
          + Math.cos(u * 11.4 - t * 0.28 + layer) * 14;
        const baseY = h * (0.39 - layer * 0.065) + wave;
        const rayH = h * (0.20 + sp * 0.25 + (layer === 0 ? 0.06 : 0));
        const g = ctx.createLinearGradient(x, baseY, x + wave * 0.18, baseY - rayH);
        g.addColorStop(0, 'rgba(16, 185, 129, 0)');
        g.addColorStop(0.12, `rgba(34, 245, 168, ${(0.18 + sp * 0.28).toFixed(3)})`);
        g.addColorStop(0.48, `rgba(56, 189, 248, ${(0.10 + sp * 0.18).toFixed(3)})`);
        g.addColorStop(0.82, `rgba(168, 85, 247, ${(0.06 + sp * 0.12).toFixed(3)})`);
        g.addColorStop(1, 'rgba(168, 85, 247, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(x, baseY - rayH * 0.45, colW * 1.55, rayH * 0.56, wave * 0.0025, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // Jagged snow-dusted Lofoten Arctic fjord peaks
    const drawPeaks = (seedOff, scaleH, fillCol, snowAlpha) => {
      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.moveTo(0, horizonY);
      const pts = 36;
      for (let i = 0; i <= pts; i++) {
        const u = i / pts;
        const ridge = Math.abs(Math.sin(u * 9.5 + seedOff)) * 0.6 + Math.abs(Math.sin(u * 21.0 + seedOff * 1.7)) * 0.4;
        const py = horizonY - ridge * scaleH;
        ctx.lineTo(u * w, py);
      }
      ctx.lineTo(w, horizonY);
      ctx.closePath();
      ctx.fill();
      if (snowAlpha > 0) {
        ctx.strokeStyle = `rgba(219, 244, 255, ${snowAlpha})`;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    };
    drawPeaks(0.7, h * 0.24, '#081726', 0.26);
    drawPeaks(2.3, h * 0.16, '#040c16', 0.16);

    // Warm shoreline Norwegian rorbuer fishing cabin window lights
    for (let c = 0; c < 6; c++) {
      const cx = w * (0.16 + c * 0.13);
      const cy = horizonY - 4;
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(cx, cy - 3, 4, 3);
      ctx.fillStyle = 'rgba(251, 191, 36, 0.24)';
      ctx.fillRect(cx - 2, horizonY + 3, 8, 22);
    }

    // Mirror-still glacial fjord reflecting emerald aurora curtains
    const fjord = ctx.createLinearGradient(0, horizonY, 0, h);
    fjord.addColorStop(0, '#07222c');
    fjord.addColorStop(0.5, '#03121e');
    fjord.addColorStop(1, '#010810');
    ctx.fillStyle = fjord;
    ctx.fillRect(0, horizonY, w, h - horizonY);
    this._drawWaterRipples(ctx, w, h, horizonY, '#22f5a8', '#38bdf8', 36);

    if (this.showEqLine) {
      ctx.strokeStyle = 'rgba(34, 245, 168, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const x = (i / 31) * w;
        const y = horizonY + 2 + this.bands[i] * (h - horizonY) * 0.42;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  _renderSahara(ctx, w, h, horizonY, t) {
    // Procedural Erg Chebbi Sahara Star-Dunes + Live Solar Dust Aureole & Wind-Whipped Spindrift
    const panX = Math.sin(t * 0.18) * w * 0.012;
    const panY = Math.cos(t * 0.14) * h * 0.005;

    // 1. Deep apricot-to-indigo Saharan dusk zenith sky
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.54);
    sky.addColorStop(0, '#0f0c20');
    sky.addColorStop(0.28, '#3d1c36');
    sky.addColorStop(0.56, '#9c3a1f');
    sky.addColorStop(0.82, '#e27d2d');
    sky.addColorStop(1, '#f8be68');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h * 0.60);

    // Subtle twilight stars fading toward the solar horizon
    this._drawStars(ctx, w, h * 0.34, 0.24 + this.high * 0.20);

    // Low molten Saharan sun disc with soft atmospheric flattening
    const sunX = w * 0.86 + panX * 0.5;
    const sunY = h * 0.29 + panY * 0.5;
    const sunR = Math.min(w, h) * (0.048 + this.bass * 0.006);
    const sunG = ctx.createRadialGradient(sunX, sunY, sunR * 0.1, sunX, sunY, sunR * 3.8);
    sunG.addColorStop(0, '#fffdf0');
    sunG.addColorStop(0.22, 'rgba(255, 228, 152, 0.92)');
    sunG.addColorStop(0.52, 'rgba(244, 130, 44, 0.36)');
    sunG.addColorStop(1, 'rgba(244, 130, 44, 0)');
    ctx.fillStyle = sunG;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR * 3.8, 0, Math.PI * 2);
    ctx.fill();

    // 2. Five sculpted wind-carved Erg Chebbi star-dune layers with razor crests (lit vs violet-sienna shadow faces)
    const dunes = [
      { yBase: 0.39, amp: 0.042, freq: 2.1, phase: 0.4,  par: 0.16, lit: '#d47c38', shade: '#4e1f22', ridge: '#ffd68a' },
      { yBase: 0.47, amp: 0.056, freq: 1.8, phase: 2.0,  par: 0.30, lit: '#cc6828', shade: '#3c161b', ridge: '#ffc772' },
      { yBase: 0.57, amp: 0.072, freq: 1.5, phase: 3.7,  par: 0.48, lit: '#bc521e', shade: '#2d0f16', ridge: '#ffb45c' },
      { yBase: 0.70, amp: 0.088, freq: 1.3, phase: 5.1,  par: 0.70, lit: '#9f3d16', shade: '#210a10', ridge: '#f79c44' },
      { yBase: 0.85, amp: 0.105, freq: 1.15, phase: 1.2, par: 1.00, lit: '#7c2b10', shade: '#14060a', ridge: '#df8132' },
    ];
    for (let d = 0; d < dunes.length; d++) {
      const dn = dunes[d];
      const ox = panX * dn.par + t * (1.2 + d * 1.4);
      const oy = panY * dn.par;
      const steps = 64;
      const crestPts = [];
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const x = u * w;
        const k = u * Math.PI * 2 * dn.freq + dn.phase + ox * 0.0022;
        const ridgeShape = Math.sin(k) * 0.65 + Math.abs(Math.cos(k * 0.5 + d)) * 0.35 - 0.18;
        const sub = Math.sin(k * 2.3 + d * 1.7) * 0.14;
        const y = h * (dn.yBase + (ridgeShape + sub) * dn.amp) + oy;
        crestPts.push([x, y]);
      }

      // Main windward sunlit slope gradient
      const lg = ctx.createLinearGradient(w * 0.9, h * dn.yBase - 40, w * 0.1, h * (dn.yBase + 0.22));
      lg.addColorStop(0, dn.lit);
      lg.addColorStop(0.55, dn.shade);
      lg.addColorStop(1, '#120508');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i < crestPts.length; i++) ctx.lineTo(crestPts[i][0], crestPts[i][1]);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Sharp slip-face shadow polygons falling down-left from dune peaks (Erg Chebbi signature geometry)
      ctx.fillStyle = dn.shade;
      ctx.globalAlpha = 0.58;
      ctx.beginPath();
      for (let i = 1; i < crestPts.length - 1; i++) {
        const prev = crestPts[i - 1][1];
        const curr = crestPts[i][1];
        const next = crestPts[i + 1][1];
        if (curr <= prev && curr <= next) {
          const px = crestPts[i][0];
          const py = curr;
          const drop = h * (dn.amp * 2.6 + 0.09);
          ctx.moveTo(px, py);
          ctx.quadraticCurveTo(px - w * 0.05, py + drop * 0.45, px - w * 0.14, py + drop);
          ctx.lineTo(px + w * 0.015, py + drop);
          ctx.quadraticCurveTo(px - w * 0.005, py + drop * 0.35, px, py);
        }
      }
      ctx.fill();
      ctx.globalAlpha = 1;

      // Subtle glowing sunlit crest rim edge
      ctx.strokeStyle = dn.ridge;
      ctx.globalAlpha = 0.42 + d * 0.06 + this.bass * 0.12;
      ctx.lineWidth = 1.0 + d * 0.35;
      ctx.beginPath();
      for (let i = 0; i < crestPts.length; i++) {
        if (i === 0) ctx.moveTo(crestPts[i][0], crestPts[i][1]);
        else ctx.lineTo(crestPts[i][0], crestPts[i][1]);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Delicate wind-rippled sand micro-striations on nearer dunes
      if (d >= 2) {
        ctx.strokeStyle = `rgba(255, 206, 128, ${(0.045 + d * 0.012).toFixed(3)})`;
        ctx.lineWidth = 0.9;
        for (let r = 0; r < 6; r++) {
          const ryBase = h * (dn.yBase + 0.035 + r * 0.028) + oy;
          ctx.beginPath();
          for (let i = 0; i <= 24; i++) {
            const u = i / 24;
            const x = u * w;
            const y = ryBase + Math.sin(u * 16 + r * 1.4 + d + ox * 0.01) * 3.5;
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }
    }

    // Audio-reactive warm golden forward-scattered desert dust halo breathing around the low right sun
    const sx = w * 0.89 + panX * 0.6;
    const sy = h * 0.29 + panY * 0.6;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const halo = ctx.createRadialGradient(sx, sy, 8, sx, sy, w * (0.42 + this.bass * 0.12));
    halo.addColorStop(0, `rgba(255, 246, 210, ${(0.28 + this.bass * 0.28).toFixed(3)})`);
    halo.addColorStop(0.24, `rgba(255, 196, 102, ${(0.18 + this.mid * 0.18).toFixed(3)})`);
    halo.addColorStop(0.58, `rgba(234, 118, 34, ${(0.08 + this.energy * 0.10).toFixed(3)})`);
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);

    // Subtle sunlit warm crest shimmer & drifting golden desert haze bands (transform-feathered so zero hard edges!)
    for (let b = 0; b < 4; b++) {
      const bx = ((b * 0.29 + t * 0.014) % 1.25 - 0.12) * w;
      const by = h * (0.38 + b * 0.11);
      const bw = w * (0.20 + (b % 2) * 0.08);
      const bh = 24 + b * 7;
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(-0.06);
      ctx.scale(bw, bh);
      const dg = ctx.createRadialGradient(0, 0, 0.02, 0, 0, 1);
      dg.addColorStop(0, `rgba(255, 210, 128, ${(0.07 + this.mid * 0.07).toFixed(3)})`);
      dg.addColorStop(0.55, `rgba(255, 198, 108, ${(0.025 + this.mid * 0.03).toFixed(3)})`);
      dg.addColorStop(1, 'rgba(255, 190, 90, 0)');
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Wind-whipped backlit golden sand spindrift ribbons streaming across the sculpted Erg Chebbi crests
    for (let i = 0; i < 68; i++) {
      const speed = 0.085 + (i % 5) * 0.028 + this.energy * 0.16;
      const px = ((this.particles[i * 3] + t * speed) % 1) * w;
      const py = h * 0.34 + this.particles[i * 3 + 1] * (h * 0.62);
      const len = 12 + (i % 6) * 6 + this.high * 22;
      const sg = ctx.createLinearGradient(px, py, px + len, py - 3);
      sg.addColorStop(0, 'rgba(255, 215, 130, 0)');
      sg.addColorStop(0.5, `rgba(255, 226, 152, ${(0.12 + this.energy * 0.20).toFixed(3)})`);
      sg.addColorStop(1, 'rgba(255, 215, 130, 0)');
      ctx.strokeStyle = sg;
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + len, py - 3.0);
      ctx.stroke();
    }
    ctx.restore();

    if (this.showEqLine) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(254, 215, 130, 0.42)';
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const x = (i / 31) * w;
        const y = h * 0.365 - this.bands[i] * 34;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  _renderKyoto(ctx, w, h, horizonY, t) {
    // Procedural Kyoto Vermilion Torii & Arashiyama Bamboo Shrine Pond + Live Candlelit Lanterns & Floating Sakura
    const panX = Math.sin(t * 0.16) * w * 0.008;
    const panY = Math.cos(t * 0.13) * h * 0.004;
    const waterY = h * 0.62;

    // 1. Misty jade-indigo twilight sky & silver moonlit corridor haze
    const sky = ctx.createLinearGradient(0, 0, 0, waterY);
    sky.addColorStop(0, '#040a12');
    sky.addColorStop(0.45, '#0b2224');
    sky.addColorStop(0.82, '#173836');
    sky.addColorStop(1, '#264d47');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, waterY + 2);

    // Subtle moonlit mist glow centered behind the Torii archway
    const moonG = ctx.createRadialGradient(w * 0.5 + panX * 0.3, h * 0.34, 14, w * 0.5, h * 0.38, w * 0.42);
    moonG.addColorStop(0, 'rgba(186, 230, 224, 0.28)');
    moonG.addColorStop(0.45, 'rgba(56, 134, 122, 0.14)');
    moonG.addColorStop(1, 'rgba(10, 28, 28, 0)');
    ctx.fillStyle = moonG;
    ctx.fillRect(0, 0, w, waterY);

    // 2. Receding layered Arashiyama jointed bamboo forest framing left & right of shrine pond
    const drawBambooLayer = (count, par, color, alpha, widthScale, seedOff) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      for (let i = 0; i < count; i++) {
        const frac = i / Math.max(1, count - 1);
        // Frame the central Torii pond opening cleanly
        const side = i % 2 === 0 ? -1 : 1;
        const spread = 0.20 + Math.pow((Math.floor(i / 2) + 0.5) / (count * 0.5), 0.92) * 0.33;
        const bx = w * (0.5 + side * spread) + panX * par + Math.sin(t * 0.7 + i + seedOff) * (2.5 * widthScale);
        const lean = (Math.sin(i * 4.7 + seedOff) * 0.045) + Math.sin(t * 0.55 + i) * 0.008;
        const topX = bx + lean * h;
        const bw = Math.max(2, (5 + ((i * 19 + seedOff) % 9)) * widthScale);
        ctx.strokeStyle = color;
        ctx.lineWidth = bw;
        ctx.beginPath();
        ctx.moveTo(bx, waterY + 6);
        ctx.quadraticCurveTo(bx + lean * h * 0.4, waterY * 0.5, topX, -10);
        ctx.stroke();

        // Subtle bamboo stalk node rings
        ctx.strokeStyle = 'rgba(148, 212, 186, 0.18)';
        ctx.lineWidth = Math.max(0.8, bw * 0.18);
        for (let n = 1; n <= 7; n++) {
          const nt = n / 7.5;
          const nx = bx + lean * h * nt;
          const ny = waterY * (1 - nt);
          ctx.beginPath();
          ctx.moveTo(nx - bw * 0.55, ny);
          ctx.lineTo(nx + bw * 0.55, ny);
          ctx.stroke();
        }
        // Soft overhead bamboo canopy leaf strokes
        ctx.fillStyle = color;
        for (let l = 0; l < 4; l++) {
          const ly = h * (0.04 + ((i * 13 + l * 29 + seedOff) % 34) * 0.011);
          const lx = bx + lean * (waterY - ly);
          const dir = ((i + l) % 2 === 0 ? 1 : -1);
          ctx.beginPath();
          ctx.ellipse(lx + dir * bw * 2.8, ly, bw * 3.4, Math.max(2, bw * 0.65), dir * 0.32, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    };
    drawBambooLayer(24, 0.22, '#0d2623', 0.55, 0.55, 3);
    drawBambooLayer(18, 0.48, '#081b18', 0.78, 0.85, 11);
    drawBambooLayer(12, 0.82, '#040e0d', 0.94, 1.30, 23);

    // Distant moss embankment across the pond
    const bankG = ctx.createLinearGradient(0, waterY - 26, 0, waterY + 6);
    bankG.addColorStop(0, '#0a1c19');
    bankG.addColorStop(1, '#040b0a');
    ctx.fillStyle = bankG;
    ctx.beginPath();
    ctx.moveTo(0, waterY + 2);
    for (let i = 0; i <= 32; i++) {
      const u = i / 32;
      const y = waterY - 12 - Math.sin(u * Math.PI) * 10 - Math.sin(u * 14) * 4;
      ctx.lineTo(u * w, y);
    }
    ctx.lineTo(w, waterY + 2);
    ctx.closePath();
    ctx.fill();

    // 3. Helper to render the iconic vermilion Myojin Torii gate & twin mossy stone Toro lanterns (both real & pond reflection)
    const drawShrineAssembly = (scaleY, alpha) => {
      const cx = w * 0.5 + panX * 0.85;
      const baseY = waterY + panY * 0.4;
      const gH = Math.min(h * 0.39, w * 0.26);
      const gW = gH * 1.18;
      const pilW = Math.max(7, gW * 0.068);
      const pilX = gW * 0.30;

      ctx.save();
      ctx.translate(cx, baseY);
      ctx.scale(1, scaleY);
      ctx.globalAlpha = alpha;

      // Twin stone base plinths (Kamebara)
      ctx.fillStyle = '#1c2426';
      for (const s of [-1, 1]) {
        ctx.fillRect(s * pilX - pilW * 0.72, -gH * 0.14, pilW * 1.44, gH * 0.16);
      }
      // Twin slightly inward-canted vermilion pillars (Hashira)
      const pilG = ctx.createLinearGradient(-pilX, 0, pilX, 0);
      pilG.addColorStop(0, '#9b1c1c');
      pilG.addColorStop(0.5, '#dc2626');
      pilG.addColorStop(1, '#7f1d1d');
      ctx.fillStyle = pilG;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * pilX - pilW * 0.54, -gH * 0.12);
        ctx.lineTo(s * pilX + pilW * 0.54, -gH * 0.12);
        ctx.lineTo(s * pilX * 0.94 + pilW * 0.46, -gH * 0.84);
        ctx.lineTo(s * pilX * 0.94 - pilW * 0.46, -gH * 0.84);
        ctx.closePath();
        ctx.fill();
      }
      // Lower crossbeam (Nuki)
      ctx.fillStyle = '#b91c1c';
      ctx.fillRect(-gW * 0.44, -gH * 0.67, gW * 0.88, pilW * 0.72);
      // Black stone strut caps (Gakuzuka) & shrine tablet plaque
      ctx.fillStyle = '#111827';
      ctx.fillRect(-pilW * 0.75, -gH * 0.81, pilW * 1.5, gH * 0.15);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
      ctx.lineWidth = 1.1;
      ctx.strokeRect(-pilW * 0.62, -gH * 0.79, pilW * 1.24, gH * 0.11);
      // Upper red lintel (Shimaki)
      ctx.fillStyle = '#c81e1e';
      ctx.beginPath();
      ctx.moveTo(-gW * 0.50, -gH * 0.80);
      ctx.quadraticCurveTo(0, -gH * 0.75, gW * 0.50, -gH * 0.80);
      ctx.lineTo(gW * 0.54, -gH * 0.87);
      ctx.quadraticCurveTo(0, -gH * 0.81, -gW * 0.54, -gH * 0.87);
      ctx.closePath();
      ctx.fill();
      // Swept charcoal cap roof (Kasagi) with subtle silver moonlight rim
      ctx.fillStyle = '#11161c';
      ctx.beginPath();
      ctx.moveTo(-gW * 0.56, -gH * 0.86);
      ctx.quadraticCurveTo(0, -gH * 0.80, gW * 0.56, -gH * 0.86);
      ctx.lineTo(gW * 0.58, -gH * 0.92);
      ctx.quadraticCurveTo(0, -gH * 0.85, -gW * 0.58, -gH * 0.92);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(186, 230, 224, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-gW * 0.58, -gH * 0.92);
      ctx.quadraticCurveTo(0, -gH * 0.85, gW * 0.58, -gH * 0.92);
      ctx.stroke();

      // Flanking stone Toro shrine lanterns aligned with existing candle glow at uX = 0.371 / 0.629
      for (const uX of [0.371, 0.629]) {
        const lx = w * uX - w * 0.5;
        const lH = h * 0.145;
        const lW = lH * 0.38;
        ctx.fillStyle = '#253130';
        // Base & pillar
        ctx.fillRect(lx - lW * 0.55, -lH * 0.14, lW * 1.1, lH * 0.16);
        ctx.fillRect(lx - lW * 0.24, -lH * 0.62, lW * 0.48, lH * 0.50);
        // Glowing warm paper firebox
        ctx.fillStyle = '#fef3c7';
        ctx.fillRect(lx - lW * 0.28, -lH * 0.84, lW * 0.56, lH * 0.22);
        // Stone lattice frame + swept stone pagoda roof
        ctx.strokeStyle = '#1c2625';
        ctx.lineWidth = 1.8;
        ctx.strokeRect(lx - lW * 0.28, -lH * 0.84, lW * 0.56, lH * 0.22);
        ctx.fillStyle = '#1f2b2a';
        ctx.beginPath();
        ctx.moveTo(lx - lW * 0.72, -lH * 0.82);
        ctx.lineTo(lx, -lH * 1.06);
        ctx.lineTo(lx + lW * 0.72, -lH * 0.82);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    };

    // Dark mirror shrine pond backdrop & reflected sky/bamboo gradient
    const pondG = ctx.createLinearGradient(0, waterY, 0, h);
    pondG.addColorStop(0, '#0f2826');
    pondG.addColorStop(0.45, '#071415');
    pondG.addColorStop(1, '#020708');
    ctx.fillStyle = pondG;
    ctx.fillRect(0, waterY, w, h - waterY);

    // Draw inverted Torii & Toro reflection clipped to pond
    ctx.save();
    ctx.beginPath(); ctx.rect(0, waterY, w, h - waterY); ctx.clip();
    drawShrineAssembly(-0.88, 0.34);
    ctx.restore();

    // Draw real Torii & stone Toro lanterns standing above pond
    drawShrineAssembly(1, 0.98);

    // Live flickering warm candle-amber firelight inside BOTH real mossy stone Toro lanterns + mirror pond reflections
    const flicker = 0.88 + 0.12 * Math.sin(t * 8.5) + this.bass * 0.42;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const uX of [0.371, 0.629]) {
      const lx = w * uX + panX * 0.9;
      const ly = h * 0.502 + panY * 0.9;
      const rad = Math.min(w, h) * (0.095 + this.bass * 0.045);
      const lg = ctx.createRadialGradient(lx, ly, 2, lx, ly, rad);
      lg.addColorStop(0, `rgba(255, 244, 198, ${(0.42 * flicker).toFixed(3)})`);
      lg.addColorStop(0.32, `rgba(245, 158, 11, ${(0.22 * flicker).toFixed(3)})`);
      lg.addColorStop(1, 'rgba(245, 158, 11, 0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(lx, ly, rad, 0, Math.PI * 2);
      ctx.fill();

      // Shimmering pond reflection directly below each lantern
      const ry = h * 0.742 + panY * 0.9;
      const rg = ctx.createRadialGradient(lx, ry, 2, lx, ry, rad * 0.95);
      rg.addColorStop(0, `rgba(251, 191, 36, ${(0.26 * flicker).toFixed(3)})`);
      rg.addColorStop(1, 'rgba(245, 158, 11, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.ellipse(lx, ry, rad * 0.55, rad * 0.90, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft silver moonlight haze breathing through the misty bamboo corridor behind the Torii gate
    const mistG = ctx.createRadialGradient(w * 0.5 + panX * 0.4, h * 0.44, 10, w * 0.5, h * 0.44, w * 0.30);
    mistG.addColorStop(0, `rgba(186, 230, 253, ${(0.09 + this.mid * 0.10).toFixed(3)})`);
    mistG.addColorStop(0.6, `rgba(110, 231, 183, ${(0.04 + this.energy * 0.05).toFixed(3)})`);
    mistG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = mistG;
    ctx.fillRect(0, 0, w, horizonY + 30);
    ctx.restore();

    // Gentle living water ripples across the dark shrine reflection pond
    this._drawWaterRipples(ctx, w, h, horizonY + h * 0.01, '#fbbf24', '#6ee7b7', 24);

    if (this.showEqLine) {
      ctx.save();
      ctx.strokeStyle = 'rgba(110, 231, 183, 0.38)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const x = (i / 31) * w;
        const y = horizonY + 4 + this.bands[i] * (h - horizonY) * 0.22;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Delicate drifting pale-blush sakura petals catching moonlight
    ctx.save();
    ctx.fillStyle = '#fbcfe8';
    for (let i = 0; i < 36; i++) {
      const px = ((this.particles[i * 3] + t * 0.036 + Math.sin(t * 0.9 + i) * 0.018) % 1) * w;
      const py = ((this.particles[i * 3 + 1] + t * 0.048) % 1) * h;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(t * 1.2 + i);
      ctx.globalAlpha = 0.42 + this.high * 0.34;
      ctx.beginPath();
      ctx.ellipse(0, 0, 3.2, 1.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  _renderAbyss(ctx, w, h, horizonY, t) {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#010714');
    bg.addColorStop(0.55, '#021226');
    bg.addColorStop(1, '#01050c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Dual volumetric submersible floodlights sweeping from upper corners
    ctx.save();
    for (let s = -1; s <= 1; s += 2) {
      const sx = w * (0.5 + s * 0.36);
      const sway = Math.sin(t * 0.45 + s) * w * 0.08;
      const fg = ctx.createLinearGradient(sx, 0, w * 0.5 + sway, h * 0.85);
      fg.addColorStop(0, 'rgba(56, 189, 248, 0.22)');
      fg.addColorStop(0.7, 'rgba(6, 182, 212, 0.06)');
      fg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.moveTo(sx - 18, 0);
      ctx.lineTo(sx + 18, 0);
      ctx.lineTo(w * 0.5 + sway + 140, h * 0.9);
      ctx.lineTo(w * 0.5 + sway - 140, h * 0.9);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Expanding crisp acoustic sonar pings
    const cx = w * 0.5, cy = h * 0.44;
    for (let r = 0; r < 5; r++) {
      const ph = (t * 0.34 + r / 5) % 1;
      ctx.strokeStyle = `rgba(34, 211, 238, ${((1 - ph) * (0.18 + this.energy * 0.55)).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, ph * Math.min(w, h) * 0.48, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Trench floor & volcanic black-smoker hydrothermal chimneys
    ctx.fillStyle = '#040914';
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, h * 0.72);
    ctx.lineTo(w * 0.16, h * 0.78);
    ctx.lineTo(w * 0.36, h * 0.84);
    ctx.lineTo(w * 0.64, h * 0.83);
    ctx.lineTo(w * 0.84, h * 0.76);
    ctx.lineTo(w, h * 0.70);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // Glowing hydrothermal vents + mineral plumes
    const vents = [0.28, 0.52, 0.74];
    for (let v = 0; v < vents.length; v++) {
      const vx = w * vents[v];
      const vy = h * (0.82 - (v === 1 ? 0.04 : 0));
      const sp = this.bands[v * 6 + 2];
      // Chimney silhouette
      ctx.fillStyle = '#09101c';
      ctx.beginPath();
      ctx.moveTo(vx - 26, h);
      ctx.lineTo(vx - 11, vy);
      ctx.lineTo(vx + 11, vy);
      ctx.lineTo(vx + 28, h);
      ctx.closePath();
      ctx.fill();
      // Superheated orange vent glow
      const vg = ctx.createRadialGradient(vx, vy, 2, vx, vy, 26 + sp * 28);
      vg.addColorStop(0, 'rgba(251, 146, 60, 0.92)');
      vg.addColorStop(0.45, 'rgba(234, 88, 12, 0.32)');
      vg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = vg;
      ctx.beginPath();
      ctx.arc(vx, vy, 26 + sp * 28, 0, Math.PI * 2);
      ctx.fill();
    }

    // Translucent bioluminescent deep-sea jellies
    for (let j = 0; j < 5; j++) {
      const jx = w * (0.14 + j * 0.18) + Math.sin(t * 0.55 + j * 1.6) * 24;
      const jy = h * (0.28 + (j % 3) * 0.14) + Math.cos(t * 0.7 + j) * 18;
      const sp = this.bands[(j * 5 + 6) % 32];
      const jr = 16 + (j % 3) * 5 + sp * 8;
      const jCol = j % 2 === 0 ? '34, 211, 238' : '129, 140, 248';
      ctx.strokeStyle = `rgba(${jCol}, 0.75)`;
      ctx.fillStyle = `rgba(${jCol}, 0.22)`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(jx, jy, jr, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      for (let f = -2; f <= 2; f++) {
        ctx.strokeStyle = `rgba(${jCol}, 0.42)`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(jx + f * jr * 0.28, jy);
        ctx.quadraticCurveTo(jx + f * jr * 0.28 + Math.sin(t * 2.4 + j + f) * 8, jy + jr * 1.1, jx + f * jr * 0.34, jy + jr * 2.3);
        ctx.stroke();
      }
    }

    // Rising deep marine snow
    ctx.fillStyle = 'rgba(165, 243, 252, 0.45)';
    for (let i = 0; i < 64; i++) {
      const px = this.particles[i * 3] * w;
      const py = (((this.particles[i * 3 + 1] - t * 0.04) % 1) + 1) * h;
      ctx.beginPath();
      ctx.arc(px, py, 1.0 + (i % 3) * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _renderCaldera(ctx, w, h, horizonY, t) {
    // Brooding nocturnal Icelandic volcanic sky
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY + 30);
    sky.addColorStop(0, '#050306');
    sky.addColorStop(0.45, '#19080b');
    sky.addColorStop(0.82, '#4a120d');
    sky.addColorStop(1, '#9c2d10');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizonY + 30);
    this._drawStars(ctx, w, h, 0.32);

    const cx = w * 0.5;
    const ventY = horizonY - h * 0.23;

    // Intense subterranean magma skyglow illuminating the underside of the ash column
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const skyGlow = ctx.createRadialGradient(cx, ventY + 12, 14, cx, ventY - 24, w * (0.44 + this.bass * 0.14));
    skyGlow.addColorStop(0, `rgba(255, 232, 130, ${(0.62 + this.bass * 0.32).toFixed(3)})`);
    skyGlow.addColorStop(0.24, `rgba(249, 115, 22, ${(0.46 + this.bass * 0.22).toFixed(3)})`);
    skyGlow.addColorStop(0.58, 'rgba(185, 28, 28, 0.18)');
    skyGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = skyGlow;
    ctx.fillRect(0, 0, w, horizonY + 40);
    ctx.restore();

    // Volumetric billowing volcanic ash cloud column (under-lit magma glow + dark basalt cloud tops)
    for (let p = 0; p < 16; p++) {
      const cycle = ((p / 16) + t * 0.045) % 1;
      const spread = (Math.sin(p * 3.7) * 0.55 + (p % 2 === 0 ? 0.25 : -0.25)) * (0.25 + cycle * 1.45);
      const px = cx + spread * w * 0.18 + Math.sin(t * 0.4 + p) * 14;
      const py = ventY - cycle * h * 0.44;
      const pr = (34 + cycle * 95) * (0.88 + (p % 3) * 0.14);
      const alpha = Math.sin(cycle * Math.PI) * 0.72;
      const puffG = ctx.createRadialGradient(px, py + pr * 0.35, pr * 0.08, px, py, pr);
      const heat = Math.max(0, 1 - cycle * 1.55);
      puffG.addColorStop(0, `rgba(${Math.round(60 + heat * 195)}, ${Math.round(24 + heat * 96)}, ${Math.round(22 + heat * 18)}, ${(alpha * (0.42 + heat * 0.5)).toFixed(3)})`);
      puffG.addColorStop(0.52, `rgba(24, 14, 18, ${(alpha * 0.78).toFixed(3)})`);
      puffG.addColorStop(1, 'rgba(12, 8, 12, 0)');
      ctx.fillStyle = puffG;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Volcanic plume static lightning arc on high-frequency transients
    if (this.high > 0.52) {
      ctx.save();
      ctx.strokeStyle = `rgba(224, 242, 254, ${Math.min(0.85, (this.high - 0.45) * 1.8).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      let lx = cx + Math.sin(t * 17) * 44;
      let ly = ventY - h * 0.28;
      ctx.moveTo(lx, ly);
      for (let s = 1; s <= 5; s++) {
        lx += Math.sin(t * 43 + s * 9.1) * 22;
        ly += h * 0.042;
        ctx.lineTo(lx, ly);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Layered geological basalt stratovolcano ridges (far hazy range + hero eroded caldera cone)
    const drawVolcanoRidge = (seed, heightScale, baseOffY, fillTop, fillBot, rimAlpha) => {
      const steps = 84;
      const g = ctx.createLinearGradient(0, horizonY - h * heightScale, 0, h);
      g.addColorStop(0, fillTop);
      g.addColorStop(0.55, fillBot);
      g.addColorStop(1, '#060203');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const distC = Math.abs(u - 0.5);
        // Natural stratovolcano flank profile with central breached crater saddle
        const cone = Math.exp(-distC * distC * 16.5) * 1.0 - Math.exp(-distC * distC * 220.0) * 0.24;
        const shoulder = Math.exp(-Math.pow(u - 0.12, 2) * 18) * 0.52 + Math.exp(-Math.pow(u - 0.88, 2) * 18) * 0.56;
        const crag = Math.sin(u * 42 + seed) * 0.032 + Math.sin(u * 97 + seed * 2.1) * 0.014 + Math.cos(u * 173 + seed) * 0.007;
        const y = horizonY + baseOffY - (Math.max(0.08, cone + shoulder) + crag) * h * heightScale;
        ctx.lineTo(u * w, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      if (rimAlpha > 0) {
        ctx.strokeStyle = `rgba(255, 138, 52, ${(rimAlpha + this.bass * 0.25).toFixed(3)})`;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    };
    drawVolcanoRidge(1.4, 0.26, -12, '#240c0c', '#120607', 0.14);
    drawVolcanoRidge(4.2, 0.30, 8, '#160707', '#0b0405', 0.52);

    // Dark fractured basalt lava plain with crusted braided molten fissures
    const rockGrain = getSurfacePattern(ctx, 'concrete');
    if (rockGrain) {
      ctx.save();
      ctx.globalAlpha = 0.13;
      ctx.fillStyle = rockGrain;
      ctx.fillRect(0, horizonY - 20, w, h - horizonY + 20);
      ctx.restore();
    }

    // 7 meandering braided pahoehoe lava channels (3-pass incandescent bloom: crimson halo -> molten orange -> white-gold core)
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let r = 0; r < 7; r++) {
      const f = (r - 3) / 3;
      const sp = this.bands[(r * 4 + 1) % 32];
      const startX = cx + f * w * 0.065;
      const startY = ventY + h * 0.04;
      const endX = cx + f * w * 0.58;

      const buildChannel = () => {
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        const segs = 14;
        for (let s = 1; s <= segs; s++) {
          const u = s / segs;
          const y = startY + Math.pow(u, 1.18) * (h - startY + 10);
          const meander = Math.sin(u * 9.5 + r * 2.1 + t * 0.35) * (10 + u * 28);
          const x = startX + (endX - startX) * Math.pow(u, 1.25) + meander;
          ctx.lineTo(x, y);
        }
      };

      // Pass 1: Wide glowing red-orange heat bloom
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(220, 38, 38, ${(0.22 + sp * 0.24).toFixed(3)})`;
      ctx.lineWidth = 10 + sp * 14;
      buildChannel();
      ctx.stroke();

      // Pass 2: Molten tangerine magma body
      ctx.strokeStyle = `rgba(249, 115, 22, ${(0.58 + sp * 0.35).toFixed(3)})`;
      ctx.lineWidth = 3.2 + sp * 4.8;
      buildChannel();
      ctx.stroke();

      // Pass 3: White-hot flowing central fissure thread
      ctx.strokeStyle = `rgba(254, 240, 138, ${(0.55 + sp * 0.42).toFixed(3)})`;
      ctx.lineWidth = 1.1 + sp * 1.6;
      buildChannel();
      ctx.stroke();
    }
    ctx.restore();

    // Foreground dark jagged obsidian basalt outcrops framing lower corners
    ctx.fillStyle = '#070304';
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, h * 0.80);
    ctx.lineTo(w * 0.09, h * 0.86);
    ctx.lineTo(w * 0.18, h * 0.94);
    ctx.lineTo(w * 0.28, h);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(w, h);
    ctx.lineTo(w, h * 0.78);
    ctx.lineTo(w * 0.90, h * 0.85);
    ctx.lineTo(w * 0.81, h * 0.93);
    ctx.lineTo(w * 0.71, h);
    ctx.closePath();
    ctx.fill();

    // Ascending incandescent volcanic embers with faint motion trails
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 82; i++) {
      const px = ((this.particles[i * 3] + Math.sin(t * 0.85 + i * 1.3) * 0.035) % 1 + 1) % 1 * w;
      const py = (((this.particles[i * 3 + 1] - t * (0.12 + this.energy * 0.26)) % 1) + 1) * h;
      const rad = 1.1 + (i % 3) * 0.65;
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(254, 240, 138, 0.72)' : 'rgba(249, 115, 22, 0.62)';
      ctx.lineWidth = rad;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - Math.cos(t + i) * 2.5, py + 4 + rad * 2.5);
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderDolomites(ctx, w, h, horizonY, t) {
    // Procedural Italian Dolomites Alpenglow Spires + Glacial Lake Mirror Reflection & Drifting Shoreline Mist
    const panX = Math.sin(t * 0.14) * w * 0.010;
    const panY = Math.cos(t * 0.11) * h * 0.004;
    const lakeY = horizonY;

    // 1. High-altitude indigo-to-rose twilight sky
    const sky = ctx.createLinearGradient(0, 0, 0, lakeY);
    sky.addColorStop(0, '#050716');
    sky.addColorStop(0.32, '#1a1b3a');
    sky.addColorStop(0.62, '#5a2d4e');
    sky.addColorStop(0.84, '#b85360');
    sky.addColorStop(1, '#f3a17c');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, lakeY + 2);

    // Subtle wispy backlit twilight cirrus clouds
    ctx.save();
    for (let c = 0; c < 5; c++) {
      const cx = ((c * 0.24 + t * 0.003) % 1.3 - 0.15) * w;
      const cy = lakeY * (0.28 + (c % 3) * 0.16);
      const cw = w * (0.16 + (c % 2) * 0.07);
      const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, cw);
      cg.addColorStop(0, 'rgba(255, 198, 172, 0.20)');
      cg.addColorStop(0.55, 'rgba(212, 118, 138, 0.08)');
      cg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1.0, 0.18);
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(0, 0, cw, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // 2. Jagged vertical Dolomite limestone spire peaks (lit warm coral/rose-gold left vs cool slate right)
    const spires = [
      { x: 0.02, h: 0.30, w: 0.16, peak: 0.44 },
      { x: 0.18, h: 0.44, w: 0.15, peak: 0.48 },
      { x: 0.34, h: 0.54, w: 0.16, peak: 0.36 },
      { x: 0.48, h: 0.62, w: 0.18, peak: 0.42 }, // iconic soaring central spire
      { x: 0.65, h: 0.48, w: 0.16, peak: 0.55 },
      { x: 0.80, h: 0.38, w: 0.17, peak: 0.46 },
      { x: 0.96, h: 0.32, w: 0.16, peak: 0.52 },
    ];
    const drawDolomiteRange = (scaleY, alpha) => {
      ctx.save();
      ctx.translate(panX * 0.5, lakeY + panY * 0.25);
      ctx.scale(1, scaleY);
      ctx.globalAlpha = alpha;

      // Distant pale violet foothills ridge
      ctx.fillStyle = '#28203a';
      ctx.beginPath();
      ctx.moveTo(-40, 2);
      for (let i = 0; i <= 30; i++) {
        const u = i / 30;
        const y = -lakeY * (0.20 + Math.abs(Math.sin(u * 9.5 + 0.4)) * 0.18);
        ctx.lineTo(u * (w + 80) - 40, y);
      }
      ctx.lineTo(w + 40, 2);
      ctx.closePath();
      ctx.fill();

      // Main limestone spires with faceted alpenglow rock lighting
      for (const sp of spires) {
        const px = sp.x * w;
        const ph = sp.h * lakeY * 1.12;
        const hw = sp.w * w * 0.62;
        const lx = px - hw;
        const rx = px + hw;
        const sh = sp.peak;

        // Left warm rose-gold sunlit cliff face (Enrosadira!)
        const litG = ctx.createLinearGradient(px - hw * 0.3, -ph, px, 0);
        litG.addColorStop(0, '#ffbd9e');
        litG.addColorStop(0.28, '#e87e7e');
        litG.addColorStop(0.68, '#7a455d');
        litG.addColorStop(1, '#261e34');
        ctx.fillStyle = litG;
        ctx.beginPath();
        ctx.moveTo(lx, 2);
        ctx.lineTo(px - hw * 0.58, -ph * 0.38);
        ctx.lineTo(px - hw * 0.26, -ph * 0.72);
        ctx.lineTo(px - hw * 0.08, -ph * 0.90);
        ctx.lineTo(px, -ph);
        ctx.lineTo(px + hw * (sh - 0.45), -ph * 0.52);
        ctx.lineTo(px + hw * 0.08, 2);
        ctx.closePath();
        ctx.fill();

        // Right cool slate shadowed vertical rock face
        const shdG = ctx.createLinearGradient(px, -ph, rx, 0);
        shdG.addColorStop(0, '#3a3456');
        shdG.addColorStop(0.55, '#1e2138');
        shdG.addColorStop(1, '#111524');
        ctx.fillStyle = shdG;
        ctx.beginPath();
        ctx.moveTo(px, -ph);
        ctx.lineTo(px + hw * 0.16, -ph * 0.84);
        ctx.lineTo(px + hw * 0.36, -ph * 0.60);
        ctx.lineTo(px + hw * 0.66, -ph * 0.30);
        ctx.lineTo(rx, 2);
        ctx.lineTo(px + hw * 0.04, 2);
        ctx.lineTo(px + hw * (sh - 0.45), -ph * 0.52);
        ctx.closePath();
        ctx.fill();

        // Crisp vertical Dolomite couloir snow gullies catching rose light
        ctx.strokeStyle = 'rgba(255, 224, 214, 0.32)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(px - hw * 0.10, -ph * 0.88);
        ctx.lineTo(px - hw * 0.26, -ph * 0.32);
        ctx.moveTo(px + hw * 0.12, -ph * 0.78);
        ctx.lineTo(px + hw * 0.28, -ph * 0.26);
        ctx.stroke();
      }

      // Dark alpine spruce tree line hugging the glacial shoreline
      ctx.fillStyle = '#090e18';
      ctx.beginPath();
      ctx.moveTo(-40, 2);
      const trees = 72;
      for (let k = 0; k <= trees; k++) {
        const u = k / trees;
        const tx = u * (w + 80) - 40;
        const valley = 0.65 + 0.55 * Math.pow(Math.abs(u - 0.5) * 2, 1.4);
        const th = (12 + ((k * 37) % 18)) * valley;
        ctx.lineTo(tx - 4, -th * 0.22);
        ctx.lineTo(tx, -th);
        ctx.lineTo(tx + 4, -th * 0.22);
      }
      ctx.lineTo(w + 40, 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    // Inverted glacial lake sky & mirror reflection
    const lakeG = ctx.createLinearGradient(0, lakeY, 0, h);
    lakeG.addColorStop(0, '#5a3650');
    lakeG.addColorStop(0.26, '#281d36');
    lakeG.addColorStop(0.62, '#101428');
    lakeG.addColorStop(1, '#050712');
    ctx.fillStyle = lakeG;
    ctx.fillRect(0, lakeY, w, h - lakeY);

    ctx.save();
    ctx.beginPath(); ctx.rect(0, lakeY, w, h - lakeY); ctx.clip();
    drawDolomiteRange(-0.92, 0.44);
    ctx.restore();

    // Actual limestone spires above shoreline
    drawDolomiteRange(1, 1);

    // Subtle twinkling high-altitude twilight stars in upper zenith
    this._drawStars(ctx, w, h * 0.52, 0.35 + this.high * 0.25);

    // Audio-reactive rose-gold alpenglow luminescence breathing over the jagged limestone spires
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(w * 0.48 + panX * 0.5, h * 0.36, 20, w * 0.48, h * 0.36, w * 0.48);
    glow.addColorStop(0, `rgba(255, 172, 128, ${(0.14 + this.bass * 0.18).toFixed(3)})`);
    glow.addColorStop(0.45, `rgba(244, 114, 152, ${(0.07 + this.mid * 0.11).toFixed(3)})`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, horizonY + 40);
    ctx.restore();

    // Organic drifting alpine valley mist puffs hugging the spruce shoreline (transform-feathered for zero hard edges!)
    ctx.save();
    for (let m = 0; m < 6; m++) {
      const mx = ((m * 0.21 + t * 0.0045) % 1.24 - 0.12) * w;
      const my = horizonY - 2 + Math.sin(m * 2.3) * 8;
      const rad = w * (0.14 + (m % 3) * 0.045);
      const ry = 26 + (m % 3) * 9;
      ctx.save();
      ctx.translate(mx, my);
      ctx.scale(rad, ry);
      const mg = ctx.createRadialGradient(0, 0, 0.02, 0, 0, 1);
      mg.addColorStop(0, `rgba(254, 220, 232, ${(0.10 + this.mid * 0.06).toFixed(3)})`);
      mg.addColorStop(0.55, 'rgba(220, 178, 210, 0.032)');
      mg.addColorStop(1, 'rgba(220, 178, 210, 0)');
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // Shimmering glacial mirror lake ripples below shoreline
    const waterH = h - horizonY;
    this._drawWaterRipples(ctx, w, h, horizonY + 4, '#f472b6', '#fbbf24', 32);

    if (this.showEqLine) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(251, 191, 128, 0.48)';
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const x = (i / 31) * w;
        const y = horizonY + 4 + this.bands[i] * waterH * 0.24;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  _renderVenice(ctx, w, h, horizonY, t) {
    // Procedural Blue-Hour Venice Grand Canal & Santa Maria della Salute + Live Golden Lantern Bloom & Canal Ripples
    const panX = Math.sin(t * 0.15) * w * 0.008;
    const panY = Math.cos(t * 0.12) * h * 0.004;
    const canalY = h * 0.545;

    // 1. Deep sapphire Venetian blue-hour sky with warm residual twilight horizon glow
    const sky = ctx.createLinearGradient(0, 0, 0, canalY);
    sky.addColorStop(0, '#04091a');
    sky.addColorStop(0.45, '#0b1e42');
    sky.addColorStop(0.80, '#1e3a66');
    sky.addColorStop(1, '#5d4a58');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, canalY + 2);

    this._drawStars(ctx, w, canalY * 0.65, 0.30 + this.high * 0.16);

    // Subtle twilight amber horizon band behind the domes
    const hzG = ctx.createRadialGradient(w * 0.50 + panX * 0.3, canalY, 20, w * 0.50, canalY, w * 0.56);
    hzG.addColorStop(0, 'rgba(251, 191, 114, 0.24)');
    hzG.addColorStop(0.55, 'rgba(99, 102, 168, 0.10)');
    hzG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = hzG;
    ctx.fillRect(0, 0, w, canalY);

    // 2. Architectural skyline helper (used both above canal and inverted into canal mirror water)
    const drawVeniceSkyline = (scaleY, alpha) => {
      ctx.save();
      ctx.translate(panX * 0.55, canalY + panY * 0.25);
      ctx.scale(1, scaleY);
      ctx.globalAlpha = alpha;

      // Centerpiece: Santa Maria della Salute Baroque domed basilica & twin bell-towers (campanili)
      const cx = w * 0.50;
      const domeR = Math.min(w * 0.088, h * 0.155);
      const baseH = domeR * 0.85;
      // Stone quay embankment beneath basilica
      ctx.fillStyle = '#0e1626';
      ctx.fillRect(cx - domeR * 2.1, -baseH * 0.18, domeR * 4.2, baseH * 0.22);
      // Octagonal drum & Baroque portico
      ctx.fillStyle = '#192238';
      ctx.fillRect(cx - domeR * 1.45, -baseH, domeR * 2.9, baseH);
      // Twin slender flanking campanili bell-towers
      for (const s of [-1, 1]) {
        const tx = cx + s * domeR * 1.18;
        ctx.fillStyle = '#141d31';
        ctx.fillRect(tx - domeR * 0.14, -baseH * 2.15, domeR * 0.28, baseH * 2.15);
        ctx.beginPath();
        ctx.moveTo(tx - domeR * 0.17, -baseH * 2.15);
        ctx.lineTo(tx, -baseH * 2.65);
        ctx.lineTo(tx + domeR * 0.17, -baseH * 2.15);
        ctx.closePath();
        ctx.fill();
      }
      // Secondary rear minor dome
      ctx.fillStyle = '#202b44';
      ctx.beginPath();
      ctx.arc(cx + domeR * 0.72, -baseH * 1.15, domeR * 0.44, Math.PI, 0);
      ctx.fill();
      // Main grand ribbed Baroque dome + lantern cupola
      const dG = ctx.createLinearGradient(cx - domeR, -baseH - domeR * 1.3, cx + domeR, -baseH);
      dG.addColorStop(0, '#46536e');
      dG.addColorStop(0.55, '#25314b');
      dG.addColorStop(1, '#12192b');
      ctx.fillStyle = dG;
      ctx.beginPath();
      ctx.arc(cx, -baseH * 1.25, domeR * 0.88, Math.PI, 0);
      ctx.fill();
      ctx.fillRect(cx - domeR * 0.88, -baseH * 1.32, domeR * 1.76, baseH * 0.42);
      // Dome lantern turret & spire cross
      ctx.fillStyle = '#33415c';
      ctx.fillRect(cx - domeR * 0.13, -baseH * 1.25 - domeR * 1.12, domeR * 0.26, domeR * 0.28);
      ctx.strokeStyle = 'rgba(253, 224, 150, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx, -baseH * 1.25 - domeR * 1.12);
      ctx.lineTo(cx, -baseH * 1.25 - domeR * 1.42);
      ctx.stroke();
      // Warm arched basilica portal & drum clerestory windows
      ctx.fillStyle = 'rgba(253, 212, 128, 0.78)';
      for (let i = -3; i <= 3; i++) {
        ctx.beginPath();
        ctx.roundRect(cx + i * domeR * 0.28 - domeR * 0.06, -baseH * 1.12, domeR * 0.12, domeR * 0.24, [6, 6, 0, 0]);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.roundRect(cx - domeR * 0.18, -baseH * 0.52, domeR * 0.36, baseH * 0.50, [14, 14, 0, 0]);
      ctx.fill();

      // Flanking Venetian Gothic Palazzi facades framing left & right banks of Grand Canal
      const palazzi = [
        { x: 0.00, w: 0.12, h: 0.30, c: '#0c1324' },
        { x: 0.11, w: 0.11, h: 0.24, c: '#111a2e' },
        { x: 0.21, w: 0.10, h: 0.19, c: '#152036' },
        { x: 0.30, w: 0.08, h: 0.13, c: '#121b2f' },
        { x: 0.62, w: 0.09, h: 0.14, c: '#121c30' },
        { x: 0.70, w: 0.11, h: 0.22, c: '#151f35' },
        { x: 0.80, w: 0.11, h: 0.28, c: '#10192b' },
        { x: 0.90, w: 0.12, h: 0.34, c: '#0b1120' },
      ];
      for (let p = 0; p < palazzi.length; p++) {
        const pl = palazzi[p];
        const px = pl.x * w;
        const pw = pl.w * w;
        const ph = pl.h * h;
        ctx.fillStyle = pl.c;
        ctx.fillRect(px, -ph, pw + 2, ph + 2);
        // Classic Venetian cornice roofline & chimney pots
        ctx.fillStyle = 'rgba(203, 213, 225, 0.12)';
        ctx.fillRect(px, -ph, pw, 2.5);
        ctx.fillStyle = pl.c;
        ctx.fillRect(px + pw * 0.25, -ph - 12, 6, 12);
        ctx.fillRect(px + pw * 0.22, -ph - 16, 12, 5);
        // Warm illuminated arched Gothic windows (polifora arcade)
        const rows = Math.max(2, Math.floor(ph / 42));
        const cols = 4;
        for (let r = 0; r < rows; r++) {
          const wy = -ph + 14 + r * ((ph - 22) / rows);
          for (let c = 0; c < cols; c++) {
            const lit = ((p * 11 + r * 7 + c * 5) % 3) !== 0;
            if (!lit) continue;
            const wx = px + (c + 0.5) * (pw / cols);
            ctx.fillStyle = (c + r + p) % 4 === 0 ? 'rgba(255, 232, 166, 0.86)' : 'rgba(245, 180, 92, 0.62)';
            ctx.beginPath();
            ctx.roundRect(wx - 4, wy, 8, 13, [4, 4, 0, 0]);
            ctx.fill();
          }
        }
      }
      ctx.restore();
    };

    // Grand Canal twilight mirror surface
    const waterG = ctx.createLinearGradient(0, canalY, 0, h);
    waterG.addColorStop(0, '#16284a');
    waterG.addColorStop(0.38, '#0b1830');
    waterG.addColorStop(1, '#020612');
    ctx.fillStyle = waterG;
    ctx.fillRect(0, canalY, w, h - canalY);

    ctx.save();
    ctx.beginPath(); ctx.rect(0, canalY, w, h - canalY); ctx.clip();
    drawVeniceSkyline(-0.85, 0.32);
    ctx.restore();

    drawVeniceSkyline(1, 0.98);

    // 3. Striped wooden Venetian mooring poles (pali da casada) & gently bobbing silhouette gondola
    for (const pole of [{ x: 0.14, h: 0.16 }, { x: 0.165, h: 0.13 }, { x: 0.83, h: 0.17 }, { x: 0.865, h: 0.19 }]) {
      const px = w * pole.x + panX * 0.9;
      const py = canalY + h * 0.08;
      const ph = h * pole.h;
      ctx.fillStyle = '#181012';
      ctx.fillRect(px - 3.5, py - ph, 7, ph);
      ctx.fillStyle = 'rgba(220, 38, 38, 0.42)';
      for (let st = 0; st < 4; st++) {
        ctx.fillRect(px - 3.5, py - ph * (0.2 + st * 0.18), 7, 5);
      }
      ctx.fillStyle = 'rgba(253, 224, 150, 0.40)';
      ctx.beginPath(); ctx.arc(px, py - ph, 4, 0, Math.PI * 2); ctx.fill();
    }
    // Gently bobbing Gondola gliding near foreground canal
    const gx = w * (0.34 + Math.sin(t * 0.08) * 0.06) + panX * 0.95;
    const gy = canalY + h * 0.22 + Math.sin(t * 1.6) * 2.5;
    ctx.save();
    ctx.translate(gx, gy);
    ctx.rotate(Math.sin(t * 1.2) * 0.015);
    ctx.fillStyle = '#060912';
    ctx.beginPath();
    ctx.moveTo(-64, -4);
    ctx.quadraticCurveTo(0, 14, 68, -6);
    ctx.quadraticCurveTo(72, -16, 62, -18);
    ctx.lineTo(54, -2);
    ctx.quadraticCurveTo(0, 6, -54, -2);
    ctx.lineTo(-60, -14);
    ctx.closePath();
    ctx.fill();
    // Tiny warm bow gondola lantern
    ctx.fillStyle = '#fde68a';
    ctx.beginPath(); ctx.arc(44, -8, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // Live audio-reactive warm amber glow on the real waterfront gas lanterns & illuminated Salute Basilica
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const lamps = [
      { u: 0.868, v: 0.562, r: 0.075, bIdx: 2 },
      { u: 0.770, v: 0.548, r: 0.048, bIdx: 8 },
      { u: 0.505, v: 0.430, r: 0.145, bIdx: 14 },
      { u: 0.152, v: 0.558, r: 0.055, bIdx: 20 },
    ];
    for (const lp of lamps) {
      const lx = w * lp.u + panX * 0.85;
      const ly = h * lp.v + panY * 0.85;
      const sp = this.bands[lp.bIdx];
      const rad = Math.min(w, h) * (lp.r + sp * 0.032);
      const lg = ctx.createRadialGradient(lx, ly, 2, lx, ly, rad);
      lg.addColorStop(0, `rgba(255, 242, 198, ${(0.24 + sp * 0.28).toFixed(3)})`);
      lg.addColorStop(0.42, `rgba(251, 191, 36, ${(0.12 + sp * 0.16).toFixed(3)})`);
      lg.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(lx, ly, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // Animated golden shimmer columns rippling vertically across the dark Grand Canal water
    const waterH = h - canalY;
    const reflCols = [
      { u: 0.16, col: '251, 191, 36', w0: 14, bIdx: 3 },
      { u: 0.31, col: '253, 224, 150', w0: 12, bIdx: 9 },
      { u: 0.50, col: '254, 240, 192', w0: 26, bIdx: 15 },
      { u: 0.74, col: '251, 191, 36', w0: 16, bIdx: 22 },
    ];
    for (let s = 0; s < reflCols.length; s++) {
      const rc = reflCols[s];
      const rx = w * rc.u + panX * 0.7;
      const sp = this.bands[rc.bIdx];
      for (let k = 0; k < 18; k++) {
        const u = (k + 0.5) / 18;
        const y = canalY + Math.pow(u, 1.32) * waterH * 0.94;
        const sway = Math.sin(t * 2.1 + k * 0.95 + s * 1.6) * (3 + u * 14);
        const rw = (rc.w0 + sp * 14) * (0.45 + u * 1.55) * (0.7 + 0.3 * Math.sin(k * 2.2 + t * 1.5));
        ctx.fillStyle = `rgba(${rc.col}, ${((0.18 + sp * 0.20) * (1 - u * 0.68)).toFixed(3)})`;
        ctx.fillRect(rx + sway - rw * 0.5, y, rw, Math.max(1.4, 1.3 + u * 2.6));
      }
    }
    ctx.restore();

    this._drawWaterRipples(ctx, w, h, canalY, '#fbbf24', '#93c5fd', 24);

    if (this.showEqLine) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.42)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const x = (i / 31) * w;
        const y = canalY + 4 + this.bands[i] * waterH * 0.20;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  _renderEclipse(ctx, w, h, horizonY, t) {
    // Deep totality indigo zenith fading to 360-degree amber horizon twilight
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, '#020308');
    sky.addColorStop(0.65, '#090c1c');
    sky.addColorStop(0.92, '#2a1c30');
    sky.addColorStop(1, '#783c24');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizonY);
    this._drawStars(ctx, w, h, 0.85);

    const cx = w * 0.5, cy = horizonY * 0.54;
    const r = Math.min(w, h) * (0.125 + this.bass * 0.014);

    // Pearlescent outer solar corona & curved magnetic dipole helmet streamers (zero rigid wheel spokes!)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const outer = ctx.createRadialGradient(cx, cy, r * 0.9, cx, cy, r * 4.0);
    outer.addColorStop(0, 'rgba(255, 252, 240, 0.90)');
    outer.addColorStop(0.16, 'rgba(186, 230, 253, 0.36)');
    outer.addColorStop(0.50, 'rgba(99, 102, 241, 0.11)');
    outer.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = outer;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 4.0, 0, Math.PI * 2);
    ctx.fill();

    // Sweeping organic tapered coronal helmet plumes arching gently toward the solar equator
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2 + Math.sin(i * 2.3) * 0.05;
      const eqBias = Math.pow(Math.abs(Math.cos(a)), 1.35);
      const sp = this.bands[i % 32];
      const len = r * (1.35 + eqBias * 1.95 + sp * 0.72);
      const bend = Math.sin(a) * Math.cos(a) * r * 0.42;
      const x0 = cx + Math.cos(a) * (r * 0.96);
      const y0 = cy + Math.sin(a) * (r * 0.96);
      const x1 = cx + Math.cos(a) * len;
      const y1 = cy + Math.sin(a) * len - bend * 0.35;
      const midX = (x0 + x1) * 0.5;
      const midY = (y0 + y1) * 0.5 - bend;
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, `rgba(255, 250, 238, ${(0.28 + eqBias * 0.16).toFixed(3)})`);
      g.addColorStop(0.45, `rgba(186, 230, 253, ${(0.12 + sp * 0.09).toFixed(3)})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 4.5 + eqBias * 7.0;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(midX, midY, x1, y1);
      ctx.stroke();
    }

    // Crimson hydrogen-alpha chromosphere solar prominences around lunar limb
    for (let p = 0; p < 5; p++) {
      const pa = p * 1.25 + 0.4;
      const px = cx + Math.cos(pa) * (r + 1.5);
      const py = cy + Math.sin(pa) * (r + 1.5);
      const pr = 8 + this.bands[p * 5] * 14;
      const pg = ctx.createRadialGradient(px, py, 1, px, py, pr);
      pg.addColorStop(0, 'rgba(255, 110, 140, 0.92)');
      pg.addColorStop(0.5, 'rgba(244, 63, 94, 0.35)');
      pg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Pitch-black lunar disk occluding the Sun (with faint cool earthshine detail)
    const moonG = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.25, r * 0.05, cx, cy, r);
    moonG.addColorStop(0, '#0a0d16');
    moonG.addColorStop(0.85, '#030408');
    moonG.addColorStop(1, '#010104');
    ctx.fillStyle = moonG;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Crisp Baily's Bead Diamond-Ring Flare on upper-right limb
    const dx = cx + Math.cos(-0.62) * r;
    const dy = cy + Math.sin(-0.62) * r;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const dSize = 24 + this.high * 22 + this.bass * 12;
    const dg = ctx.createRadialGradient(dx, dy, 1, dx, dy, dSize);
    dg.addColorStop(0, '#ffffff');
    dg.addColorStop(0.3, 'rgba(254, 240, 138, 0.72)');
    dg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.arc(dx, dy, dSize, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 252, 240, 0.78)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(dx - dSize * 1.4, dy); ctx.lineTo(dx + dSize * 1.4, dy);
    ctx.moveTo(dx, dy - dSize * 1.4); ctx.lineTo(dx, dy + dSize * 1.4);
    ctx.stroke();
    ctx.restore();

    // Dark calm ocean reflection below totality horizon + vertical pearlescent corona shimmer column
    const waterH = h - horizonY;
    const sea = ctx.createLinearGradient(0, horizonY, 0, h);
    sea.addColorStop(0, '#221828');
    sea.addColorStop(0.48, '#080912');
    sea.addColorStop(1, '#020306');
    ctx.fillStyle = sea;
    ctx.fillRect(0, horizonY, w, waterH);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 20; k++) {
      const u = (k + 0.5) / 20;
      const y = horizonY + Math.pow(u, 1.35) * waterH * 0.92;
      const rw = (r * 0.65 + this.bass * 32) * (0.45 + u * 1.6);
      const sway = Math.sin(t * 1.8 + k * 0.85) * (4 + u * 14);
      ctx.fillStyle = `rgba(226, 232, 255, ${((0.24 + this.energy * 0.16) * (1 - u * 0.72)).toFixed(3)})`;
      ctx.fillRect(cx + sway - rw * 0.5, y, rw, Math.max(1.4, 1.4 + u * 2.5));
    }
    ctx.restore();
    this._drawWaterRipples(ctx, w, h, horizonY, '#fde68a', '#bae6fd', 24);
  }
}
