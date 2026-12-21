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

    // Sweeping volumetric spinner searchlights (feathered multi-pass cones, zero hard polygon edges)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let b = 0; b < 4; b++) {
      const bx = w * (0.14 + b * 0.24);
      const ang = Math.sin(t * (0.42 + b * 0.11) + b * 1.9) * 0.42;
      const beamLen = h * 0.92;
      const col = b % 2 === 0 ? '56, 189, 248' : '255, 95, 140';
      const baseA = b % 2 === 0 ? (0.15 + this.mid * 0.12) : (0.13 + this.bass * 0.12);
      ctx.save();
      ctx.translate(bx, horizonY);
      ctx.rotate(ang);
      for (const [wScale, aScale] of [[1.0, 0.35], [0.56, 0.52], [0.24, 0.72]]) {
        ctx.save();
        ctx.scale(w * 0.085 * wScale, beamLen);
        const sg = ctx.createRadialGradient(0, -0.05, 0.01, 0, -0.45, 0.78);
        sg.addColorStop(0, `rgba(${col}, ${(baseA * aScale).toFixed(3)})`);
        sg.addColorStop(0.55, `rgba(${col}, ${(baseA * aScale * 0.36).toFixed(3)})`);
        sg.addColorStop(1, `rgba(${col}, 0)`);
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.moveTo(-0.18, 0);
        ctx.lineTo(-1.0, -1.0);
        ctx.lineTo(1.0, -1.0);
        ctx.lineTo(0.18, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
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

    // Mirror-still glacial fjord reflecting emerald aurora curtains
    const fjord = ctx.createLinearGradient(0, horizonY, 0, h);
    fjord.addColorStop(0, '#07222c');
    fjord.addColorStop(0.5, '#03121e');
    fjord.addColorStop(1, '#010810');
    ctx.fillStyle = fjord;
    ctx.fillRect(0, horizonY, w, h - horizonY);

    // Warm shoreline Norwegian rorbuer fishing cabin windows + rippled water reflection columns
    ctx.save();
    for (let c = 0; c < 6; c++) {
      const cx = w * (0.16 + c * 0.13);
      const cy = horizonY - 4;
      // Tiny dark Nordic boathouse gable silhouette
      ctx.fillStyle = '#07101b';
      ctx.beginPath();
      ctx.moveTo(cx - 7, horizonY);
      ctx.lineTo(cx - 7, cy - 6);
      ctx.lineTo(cx + 2, cy - 11);
      ctx.lineTo(cx + 11, cy - 6);
      ctx.lineTo(cx + 11, horizonY);
      ctx.closePath();
      ctx.fill();
      // Warm lit window + soft bloom
      const wg = ctx.createRadialGradient(cx + 2, cy - 3, 0.5, cx + 2, cy - 3, 12);
      wg.addColorStop(0, 'rgba(254, 240, 138, 0.92)');
      wg.addColorStop(0.45, 'rgba(251, 191, 36, 0.25)');
      wg.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.arc(cx + 2, cy - 3, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(cx, cy - 4, 4, 3);
      // Horizontally rippled cabin shimmer in the fjord water
      for (let r = 0; r < 9; r++) {
        const u = (r + 0.5) / 9;
        const ry = horizonY + 3 + Math.pow(u, 1.35) * 42;
        const rw = (5 + u * 10) * (0.7 + 0.3 * Math.sin(t * 2.1 + r + c));
        const sway = Math.sin(t * 2.4 + r * 1.1 + c) * (1.5 + u * 4);
        ctx.fillStyle = `rgba(251, 191, 36, ${(0.34 * (1 - u * 0.85)).toFixed(3)})`;
        ctx.fillRect(cx + 2 + sway - rw * 0.5, ry, rw, 1.4);
      }
    }
    ctx.restore();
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
    // Procedural Kyoto Vermilion Myojin Torii & Misty Arashiyama Bamboo Shrine Pond
    // 4-depth cylindrical bamboo grove with lanceolate leaf sprays, carved mossy granite Toro lanterns,
    // transform-feathered candlelight, horizontally rippled pond reflections, moonlit rain & drifting sakura.
    const panX = Math.sin(t * 0.16) * w * 0.008;
    const panY = Math.cos(t * 0.13) * h * 0.004;
    const waterY = h * 0.62;
    const cxShrine = w * 0.5 + panX * 0.85;

    // 1. Misty jade-indigo nocturnal sky & soft silver-jade moonlit corridor glow
    const sky = ctx.createLinearGradient(0, 0, 0, waterY);
    sky.addColorStop(0, '#030810');
    sky.addColorStop(0.38, '#081a1f');
    sky.addColorStop(0.76, '#133233');
    sky.addColorStop(1, '#214744');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, waterY + 2);

    this._drawStars(ctx, w, waterY * 0.65, 0.26 + this.high * 0.18);

    // Diffused full-moon atmospheric aureole veiled behind mountain mist above the Torii
    const moonX = w * 0.5 + panX * 0.25;
    const moonY = waterY * 0.36;
    const moonHalo = ctx.createRadialGradient(moonX, moonY, 8, moonX, moonY, Math.min(w, h) * 0.56);
    moonHalo.addColorStop(0, 'rgba(220, 245, 242, 0.34)');
    moonHalo.addColorStop(0.20, 'rgba(153, 218, 208, 0.18)');
    moonHalo.addColorStop(0.55, 'rgba(42, 108, 102, 0.09)');
    moonHalo.addColorStop(1, 'rgba(8, 22, 24, 0)');
    ctx.fillStyle = moonHalo;
    ctx.fillRect(0, 0, w, waterY);

    // Subtle veiled moon disc
    const discR = Math.min(w, h) * 0.036;
    const discG = ctx.createRadialGradient(moonX, moonY, 1, moonX, moonY, discR * 1.6);
    discG.addColorStop(0, 'rgba(244, 252, 250, 0.62)');
    discG.addColorStop(0.55, 'rgba(204, 238, 232, 0.28)');
    discG.addColorStop(1, 'rgba(180, 226, 220, 0)');
    ctx.fillStyle = discG;
    ctx.beginPath();
    ctx.arc(moonX, moonY, discR * 1.6, 0, Math.PI * 2);
    ctx.fill();

    // Distant misty Arashiyama cedar hills beyond the shrine pond
    ctx.fillStyle = '#0c2322';
    ctx.beginPath();
    ctx.moveTo(0, waterY);
    for (let i = 0; i <= 40; i++) {
      const u = i / 40;
      const ridge = Math.sin(u * Math.PI) * 0.42 + Math.sin(u * 7.2 + 0.6) * 0.18 + Math.cos(u * 15.5) * 0.07;
      ctx.lineTo(u * w, waterY - h * (0.08 + Math.max(0, ridge) * 0.11));
    }
    ctx.lineTo(w, waterY);
    ctx.closePath();
    ctx.fill();

    // 2. Multi-plane Arashiyama Bamboo Grove (cylindrical shaded culms, crisp internodes & sharp willow-blade leaf sprays)
    const drawLeafSpray = (tx, ty, dir, scale, leafCol, rimCol) => {
      ctx.save();
      ctx.translate(tx, ty);
      // Slender twiglet stem arching outward
      ctx.strokeStyle = leafCol;
      ctx.lineWidth = Math.max(0.8, 1.3 * scale);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(dir * 16 * scale, -4 * scale, dir * 32 * scale, 10 * scale);
      ctx.stroke();

      // 5 tapered lanceolate bamboo blades fanning naturally with gravity droop
      const blades = [
        { ox: 10, oy: -2, ang: -0.52, len: 24, w: 2.3 },
        { ox: 16, oy: 0,  ang: -0.18, len: 29, w: 2.6 },
        { ox: 22, oy: 3,  ang: 0.16,  len: 31, w: 2.7 },
        { ox: 27, oy: 6,  ang: 0.48,  len: 26, w: 2.4 },
        { ox: 31, oy: 9,  ang: 0.82,  len: 20, w: 2.0 },
      ];
      for (let b = 0; b < blades.length; b++) {
        const bl = blades[b];
        const bx = dir * bl.ox * scale;
        const by = bl.oy * scale;
        const ang = dir > 0 ? bl.ang : Math.PI - bl.ang;
        const len = bl.len * scale;
        const bw = bl.w * scale;
        const ex = bx + Math.cos(ang) * len;
        const ey = by + Math.sin(ang) * len;
        const nx = -Math.sin(ang) * bw;
        const ny = Math.cos(ang) * bw;
        const mx = (bx + ex) * 0.5;
        const my = (by + ey) * 0.5;
        ctx.fillStyle = b === 1 ? rimCol : leafCol;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(mx + nx, my + ny, ex, ey);
        ctx.quadraticCurveTo(mx - nx, my - ny, bx, by);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    };

    const drawBambooLayer = (count, par, bodyDark, bodyLit, nodeCol, alpha, widthScale, seedOff) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      for (let i = 0; i < count; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const rank = (Math.floor(i / 2) + 0.5) / Math.max(1, count * 0.5);
        const spread = 0.215 + Math.pow(rank, 0.90) * 0.315;
        const bx = w * (0.5 + side * spread) + panX * par + Math.sin(t * 0.65 + i * 1.1 + seedOff) * (2.2 * widthScale);
        const lean = (Math.sin(i * 4.7 + seedOff) * 0.042) + Math.sin(t * 0.48 + i) * 0.007;
        const bw = Math.max(2.6, (5.5 + ((i * 19 + seedOff) % 8)) * widthScale);
        const segs = 8;

        // Draw curved cylindrical bamboo culm with moonlight rim lighting facing center pond
        const pxAt = (u) => bx + lean * h * u + Math.sin(u * Math.PI) * lean * h * 0.22;
        const pyAt = (u) => (waterY + 6) * (1 - u) - 16 * u;

        for (let s = 0; s < segs; s++) {
          const u0 = s / segs;
          const u1 = (s + 1) / segs;
          const x0 = pxAt(u0), y0 = pyAt(u0);
          const x1 = pxAt(u1), y1 = pyAt(u1);
          const r0 = bw * 0.5 * (1 - u0 * 0.26);
          const r1 = bw * 0.5 * (1 - u1 * 0.26);

          const culmG = ctx.createLinearGradient(x0 - r0, y0, x0 + r0, y0);
          if (side < 0) {
            culmG.addColorStop(0, bodyDark);
            culmG.addColorStop(0.66, bodyDark);
            culmG.addColorStop(0.90, bodyLit);
            culmG.addColorStop(1, bodyDark);
          } else {
            culmG.addColorStop(0, bodyDark);
            culmG.addColorStop(0.12, bodyLit);
            culmG.addColorStop(0.38, bodyDark);
            culmG.addColorStop(1, bodyDark);
          }
          ctx.fillStyle = culmG;
          ctx.beginPath();
          ctx.moveTo(x0 - r0, y0);
          ctx.lineTo(x1 - r1, y1);
          ctx.lineTo(x1 + r1, y1);
          ctx.lineTo(x0 + r0, y0);
          ctx.closePath();
          ctx.fill();

          // Articulated internode collar ridge + subtle pale nodal ring
          if (s > 0) {
            ctx.strokeStyle = 'rgba(2, 10, 9, 0.72)';
            ctx.lineWidth = Math.max(1.1, r0 * 0.34);
            ctx.beginPath();
            ctx.moveTo(x0 - r0 * 1.12, y0);
            ctx.lineTo(x0 + r0 * 1.12, y0);
            ctx.stroke();

            ctx.strokeStyle = nodeCol;
            ctx.lineWidth = Math.max(0.7, r0 * 0.18);
            ctx.beginPath();
            ctx.moveTo(x0 - r0 * 1.06, y0 - Math.max(1.0, r0 * 0.22));
            ctx.lineTo(x0 + r0 * 1.06, y0 - Math.max(1.0, r0 * 0.22));
            ctx.stroke();
          }

          // Sprout delicate lanceolate bamboo leaf sprays from upper nodes
          if (s >= 4 && ((i + s + seedOff) % 2 === 0)) {
            const dir = ((i + s) % 3 === 0) ? side : -side;
            drawLeafSpray(x0 + dir * r0 * 0.8, y0, dir, 0.55 + widthScale * 0.52, bodyDark, bodyLit);
          }
        }
      }
      ctx.restore();
    };

    // Far misty bamboo depth plane -> midground -> bold foreground framing culms
    drawBambooLayer(24, 0.18, '#0d2926', '#1e4a44', 'rgba(150, 212, 198, 0.24)', 0.52, 0.55, 3);
    // Low drifting mist veil separating far bamboo from midgrove
    ctx.save();
    for (let m = 0; m < 4; m++) {
      const mx = ((m * 0.31 + t * 0.004) % 1.25 - 0.12) * w;
      const my = waterY - h * (0.08 + (m % 2) * 0.06);
      ctx.save();
      ctx.translate(mx, my);
      ctx.scale(w * 0.24, h * 0.08);
      const mg = ctx.createRadialGradient(0, 0, 0.04, 0, 0, 1);
      mg.addColorStop(0, 'rgba(165, 224, 212, 0.12)');
      mg.addColorStop(0.55, 'rgba(90, 162, 152, 0.045)');
      mg.addColorStop(1, 'rgba(90, 162, 152, 0)');
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    drawBambooLayer(18, 0.46, '#071b18', '#153b35', 'rgba(130, 198, 182, 0.22)', 0.80, 0.88, 11);
    drawBambooLayer(12, 0.82, '#030d0c', '#0d2622', 'rgba(110, 178, 164, 0.20)', 0.96, 1.32, 23);

    // Mossy stone shrine embankment & soft fern shoreline silhouette
    const bankG = ctx.createLinearGradient(0, waterY - 26, 0, waterY + 6);
    bankG.addColorStop(0, '#0c201b');
    bankG.addColorStop(0.65, '#071411');
    bankG.addColorStop(1, '#030908');
    ctx.fillStyle = bankG;
    ctx.beginPath();
    ctx.moveTo(0, waterY + 3);
    for (let i = 0; i <= 40; i++) {
      const u = i / 40;
      const mound = Math.sin(u * Math.PI) * 9 + Math.sin(u * 13.0) * 3.8 + Math.cos(u * 29.0) * 1.8;
      ctx.lineTo(u * w, waterY - 10 - mound);
    }
    ctx.lineTo(w, waterY + 3);
    ctx.closePath();
    ctx.fill();

    // 3. Sculpted Weathered Vermilion Myojin Torii Gate + Carved Mossy Granite Toro Lanterns
    const gH = Math.min(h * 0.40, w * 0.27);
    const gW = gH * 1.20;
    const lanternOffX = Math.max(gW * 0.72, Math.min(w * 0.145, gW * 0.92));
    const lanternH = Math.min(h * 0.165, gH * 0.44);

    const drawShrineAssembly = (scaleY, alpha) => {
      const baseY = waterY + panY * 0.35;
      const pilW = Math.max(8, gW * 0.068);
      const pilX = gW * 0.30;

      ctx.save();
      ctx.translate(cxShrine, baseY);
      ctx.scale(1, scaleY);
      ctx.globalAlpha = alpha;

      // Twin carved dark basalt & moss-capped plinth footings (Kamebara) with wet waterline
      for (const s of [-1, 1]) {
        const px = s * pilX;
        const plG = ctx.createLinearGradient(px - pilW * 0.8, 0, px + pilW * 0.8, 0);
        plG.addColorStop(0, '#131b1d');
        plG.addColorStop(0.38, '#2b3939');
        plG.addColorStop(1, '#0c1213');
        ctx.fillStyle = plG;
        ctx.beginPath();
        ctx.moveTo(px - pilW * 0.86, 2);
        ctx.lineTo(px - pilW * 0.72, -gH * 0.15);
        ctx.lineTo(px + pilW * 0.72, -gH * 0.15);
        ctx.lineTo(px + pilW * 0.86, 2);
        ctx.closePath();
        ctx.fill();
        // Top bevel ring (Nemaki)
        ctx.fillStyle = '#0e1416';
        ctx.fillRect(px - pilW * 0.66, -gH * 0.18, pilW * 1.32, gH * 0.035);
      }

      // Twin inward-canted cylindrical cinnabar-vermilion lacquered pillars (Hashira)
      for (const s of [-1, 1]) {
        const px = s * pilX;
        const topPx = s * pilX * 0.935;
        const pG = ctx.createLinearGradient(px - pilW * 0.56, 0, px + pilW * 0.56, 0);
        pG.addColorStop(0, '#6b1214');
        pG.addColorStop(0.28, '#c8241e');
        pG.addColorStop(0.54, '#e03926');
        pG.addColorStop(0.84, '#8b1718');
        pG.addColorStop(1, '#4c0d10');
        ctx.fillStyle = pG;
        ctx.beginPath();
        ctx.moveTo(px - pilW * 0.55, -gH * 0.17);
        ctx.lineTo(px + pilW * 0.55, -gH * 0.17);
        ctx.lineTo(topPx + pilW * 0.45, -gH * 0.84);
        ctx.lineTo(topPx - pilW * 0.45, -gH * 0.84);
        ctx.closePath();
        ctx.fill();

        // Subtle cylindrical collar ring (Daiwa) beneath upper lintel
        ctx.fillStyle = '#151a20';
        ctx.fillRect(topPx - pilW * 0.54, -gH * 0.825, pilW * 1.08, gH * 0.032);
      }

      // Lower tie-beam (Nuki) with bevel shadow + dark mortise locking wedges (Kusabi)
      const nukiY = -gH * 0.675;
      const nukiH = pilW * 0.72;
      const nukiG = ctx.createLinearGradient(0, nukiY, 0, nukiY + nukiH);
      nukiG.addColorStop(0, '#d83222');
      nukiG.addColorStop(0.55, '#a81c19');
      nukiG.addColorStop(1, '#5d1012');
      ctx.fillStyle = nukiG;
      ctx.fillRect(-gW * 0.45, nukiY, gW * 0.90, nukiH);
      // Kusabi black iron/wood wedges flanking each pillar
      ctx.fillStyle = '#11161c';
      for (const s of [-1, 1]) {
        ctx.fillRect(s * pilX * 0.955 - pilW * 0.68, nukiY - nukiH * 0.16, pilW * 1.36, nukiH * 1.32);
      }
      // Re-draw narrow pillar face over inner wedge center for authentic joinery
      for (const s of [-1, 1]) {
        ctx.fillStyle = '#c4221d';
        ctx.fillRect(s * pilX * 0.955 - pilW * 0.44, nukiY - nukiH * 0.12, pilW * 0.88, nukiH * 1.24);
      }

      // Central carved black-lacquer shrine nameplate plaque (Gakuzuka) with gold frame & calligraphy
      const plW = pilW * 1.56;
      const plH = gH * 0.165;
      const plY = -gH * 0.82;
      ctx.fillStyle = '#0e1318';
      ctx.fillRect(-plW * 0.5, plY, plW, plH);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.76)';
      ctx.lineWidth = 1.25;
      ctx.strokeRect(-plW * 0.42, plY + plH * 0.10, plW * 0.84, plH * 0.80);
      if (scaleY > 0) {
        ctx.fillStyle = 'rgba(253, 224, 138, 0.82)';
        ctx.font = `700 ${Math.max(8, Math.round(plH * 0.34))}px "Noto Serif JP", serif`;
        ctx.textAlign = 'center';
        ctx.fillText('音', 0, plY + plH * 0.46);
        ctx.fillText('社', 0, plY + plH * 0.80);
      }

      // Curved vermilion under-lintel (Shimaki) with upturned Myojin eaves
      const shimG = ctx.createLinearGradient(0, -gH * 0.89, 0, -gH * 0.76);
      shimG.addColorStop(0, '#e03824');
      shimG.addColorStop(0.6, '#b31d1a');
      shimG.addColorStop(1, '#681113');
      ctx.fillStyle = shimG;
      ctx.beginPath();
      ctx.moveTo(-gW * 0.52, -gH * 0.815);
      ctx.quadraticCurveTo(0, -gH * 0.755, gW * 0.52, -gH * 0.815);
      ctx.lineTo(gW * 0.56, -gH * 0.885);
      ctx.quadraticCurveTo(0, -gH * 0.82, -gW * 0.56, -gH * 0.885);
      ctx.closePath();
      ctx.fill();

      // Sweeping dark slate-copper cap roof (Kasagi) with upturned wingtips & moonlight edge catchlight
      const capG = ctx.createLinearGradient(0, -gH * 0.96, 0, -gH * 0.83);
      capG.addColorStop(0, '#2a363c');
      capG.addColorStop(0.45, '#13191f');
      capG.addColorStop(1, '#080b0e');
      ctx.fillStyle = capG;
      ctx.beginPath();
      ctx.moveTo(-gW * 0.57, -gH * 0.87);
      ctx.quadraticCurveTo(0, -gH * 0.805, gW * 0.57, -gH * 0.87);
      ctx.lineTo(gW * 0.605, -gH * 0.945);
      ctx.quadraticCurveTo(0, -gH * 0.855, -gW * 0.605, -gH * 0.945);
      ctx.closePath();
      ctx.fill();

      // Crisp silver-jade moonlight rim along top ridge of Kasagi
      ctx.strokeStyle = 'rgba(204, 240, 234, 0.45)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-gW * 0.605, -gH * 0.945);
      ctx.quadraticCurveTo(0, -gH * 0.855, gW * 0.605, -gH * 0.945);
      ctx.stroke();

      // Twin sculpted mossy granite Toro shrine lanterns flanking the Torii gate
      for (const s of [-1, 1]) {
        const lx = s * lanternOffX;
        const lH = lanternH;
        const lW = lH * 0.46;

        // Weathered granite shading gradient (warm lantern glow + cool moonlight rim)
        const stG = ctx.createLinearGradient(lx - lW * 0.6, 0, lx + lW * 0.6, 0);
        stG.addColorStop(0, '#1a2423');
        stG.addColorStop(0.42, '#344441');
        stG.addColorStop(1, '#121a19');

        // Stepped stone foundation plinth (Kiso)
        ctx.fillStyle = stG;
        ctx.beginPath();
        ctx.moveTo(lx - lW * 0.62, 2);
        ctx.lineTo(lx - lW * 0.48, -lH * 0.14);
        ctx.lineTo(lx + lW * 0.48, -lH * 0.14);
        ctx.lineTo(lx + lW * 0.62, 2);
        ctx.closePath();
        ctx.fill();

        // Tapered stone shaft (Sao) with subtle emerald moss patch
        ctx.beginPath();
        ctx.moveTo(lx - lW * 0.24, -lH * 0.13);
        ctx.lineTo(lx - lW * 0.19, -lH * 0.52);
        ctx.lineTo(lx + lW * 0.19, -lH * 0.52);
        ctx.lineTo(lx + lW * 0.24, -lH * 0.13);
        ctx.closePath();
        ctx.fill();

        // Flared lotus stone firebox platform (Chudai)
        ctx.beginPath();
        ctx.moveTo(lx - lW * 0.24, -lH * 0.51);
        ctx.lineTo(lx - lW * 0.44, -lH * 0.61);
        ctx.lineTo(lx + lW * 0.44, -lH * 0.61);
        ctx.lineTo(lx + lW * 0.24, -lH * 0.51);
        ctx.closePath();
        ctx.fill();

        // Warm glowing shoji firebox chamber (Hibukuro) with inner candle gradient + wood lattice bars
        const fbX = lx - lW * 0.28;
        const fbY = -lH * 0.82;
        const fbW = lW * 0.56;
        const fbH = lH * 0.21;
        const fbG = ctx.createRadialGradient(lx, fbY + fbH * 0.55, 1, lx, fbY + fbH * 0.5, fbW * 0.85);
        fbG.addColorStop(0, '#fffbeb');
        fbG.addColorStop(0.55, '#fde68a');
        fbG.addColorStop(1, '#d97706');
        ctx.fillStyle = fbG;
        ctx.fillRect(fbX, fbY, fbW, fbH);
        // Dark carved stone corner mullions & cross-lattice
        ctx.strokeStyle = '#1b2423';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(fbX, fbY, fbW, fbH);
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(lx, fbY); ctx.lineTo(lx, fbY + fbH);
        ctx.moveTo(fbX, fbY + fbH * 0.5); ctx.lineTo(fbX + fbW, fbY + fbH * 0.5);
        ctx.stroke();

        // Swept concave hexagonal stone pagoda roof (Kasa) with upturned eaves + lotus finial (Hoju)
        ctx.fillStyle = stG;
        ctx.beginPath();
        ctx.moveTo(lx - lW * 0.72, -lH * 0.80);
        ctx.quadraticCurveTo(lx - lW * 0.34, -lH * 0.88, lx, -lH * 1.02);
        ctx.quadraticCurveTo(lx + lW * 0.34, -lH * 0.88, lx + lW * 0.72, -lH * 0.80);
        ctx.quadraticCurveTo(lx, -lH * 0.84, lx - lW * 0.72, -lH * 0.80);
        ctx.closePath();
        ctx.fill();
        // Subtle moss cap & moonlight rim on stone roof
        ctx.strokeStyle = 'rgba(134, 198, 178, 0.34)';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(lx - lW * 0.68, -lH * 0.81);
        ctx.quadraticCurveTo(lx - lW * 0.30, -lH * 0.89, lx, -lH * 1.02);
        ctx.quadraticCurveTo(lx + lW * 0.30, -lH * 0.89, lx + lW * 0.68, -lH * 0.81);
        ctx.stroke();
        // Carved lotus bud finial (Hoju)
        ctx.fillStyle = '#2d3b39';
        ctx.beginPath();
        ctx.moveTo(lx - lW * 0.11, -lH * 1.00);
        ctx.quadraticCurveTo(lx, -lH * 1.15, lx + lW * 0.11, -lH * 1.00);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    };

    // 4. Mirror Shrine Pond Surface + Inverted Torii/Lantern Reflections
    const pondG = ctx.createLinearGradient(0, waterY, 0, h);
    pondG.addColorStop(0, '#102b29');
    pondG.addColorStop(0.32, '#08191a');
    pondG.addColorStop(0.75, '#040e10');
    pondG.addColorStop(1, '#020608');
    ctx.fillStyle = pondG;
    ctx.fillRect(0, waterY, w, h - waterY);

    // Draw inverted Torii & Toro reflection clipped to pond
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, waterY, w, h - waterY);
    ctx.clip();
    drawShrineAssembly(-0.88, 0.36);

    // Subtle dark horizontal ripple scan-bands breaking up the pond reflection realistically
    const pondH = h - waterY;
    for (let r = 0; r < 24; r++) {
      const u = r / 24;
      const ry = waterY + Math.pow(u, 1.25) * pondH;
      const alpha = 0.12 + 0.08 * Math.sin(t * 2.2 + r * 0.9);
      ctx.fillStyle = `rgba(3, 12, 14, ${alpha.toFixed(3)})`;
      ctx.fillRect(0, ry, w, 1.2 + u * 2.2);
    }
    ctx.restore();

    // Draw real Torii & stone Toro lanterns standing above pond
    drawShrineAssembly(1, 0.99);

    // 5. Transform-Feathered Volumetric Candlelight + Rippled Golden Reflection Columns (ZERO hard-clipped ovals!)
    const flicker = 0.88 + 0.12 * Math.sin(t * 8.5) + this.bass * 0.36;
    const fireboxY = waterY + panY * 0.35 - lanternH * 0.72;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const s of [-1, 1]) {
      const lx = cxShrine + s * lanternOffX;
      const rad = Math.min(w, h) * (0.11 + this.bass * 0.045);

      // Soft radial lantern glow centered directly on the carved stone firebox
      const lg = ctx.createRadialGradient(lx, fireboxY, 2, lx, fireboxY, rad);
      lg.addColorStop(0, `rgba(255, 248, 212, ${(0.44 * flicker).toFixed(3)})`);
      lg.addColorStop(0.28, `rgba(251, 191, 36, ${(0.22 * flicker).toFixed(3)})`);
      lg.addColorStop(0.62, `rgba(217, 119, 6, ${(0.07 * flicker).toFixed(3)})`);
      lg.addColorStop(1, 'rgba(217, 119, 6, 0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(lx, fireboxY, rad, 0, Math.PI * 2);
      ctx.fill();

      // Horizontally rippled shimmering candle reflection column on the dark pond surface
      for (let k = 0; k < 20; k++) {
        const u = (k + 0.5) / 20;
        const ry = waterY + 5 + Math.pow(u, 1.28) * pondH * 0.88;
        const sway = Math.sin(t * 2.3 + k * 0.85 + s * 1.4) * (2.5 + u * 12);
        const rw = (14 + this.bass * 14) * (0.55 + u * 1.55) * (0.72 + 0.28 * Math.sin(k * 2.1 + t * 1.7));
        const a = (0.28 * flicker) * Math.pow(1 - u, 1.25);
        ctx.fillStyle = k < 4
          ? `rgba(255, 242, 188, ${a.toFixed(3)})`
          : `rgba(251, 191, 36, ${(a * 0.82).toFixed(3)})`;
        ctx.fillRect(lx + sway - rw * 0.5, ry, rw, Math.max(1.3, 1.2 + u * 2.4));
      }
    }

    // Soft silver-jade moonlit corridor shimmer reflecting down center of pond
    for (let k = 0; k < 16; k++) {
      const u = (k + 0.5) / 16;
      const ry = waterY + 6 + Math.pow(u, 1.32) * pondH * 0.90;
      const sway = Math.sin(t * 1.6 + k * 0.9) * (4 + u * 16);
      const rw = (28 + this.mid * 24) * (0.5 + u * 1.45);
      ctx.fillStyle = `rgba(167, 232, 220, ${((0.12 + this.mid * 0.08) * (1 - u * 0.78)).toFixed(3)})`;
      ctx.fillRect(cxShrine + sway - rw * 0.5, ry, rw, Math.max(1.2, 1.1 + u * 2.0));
    }

    // Soft silver moonlight haze breathing through the misty bamboo corridor behind the Torii gate
    const mistG = ctx.createRadialGradient(cxShrine, h * 0.44, 10, cxShrine, h * 0.44, w * 0.30);
    mistG.addColorStop(0, `rgba(186, 230, 253, ${(0.09 + this.mid * 0.09).toFixed(3)})`);
    mistG.addColorStop(0.6, `rgba(110, 231, 183, ${(0.04 + this.energy * 0.05).toFixed(3)})`);
    mistG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = mistG;
    ctx.fillRect(0, 0, w, waterY + 24);
    ctx.restore();

    // Expanding elliptical concentric raindrop rings across the dark pond surface
    ctx.save();
    for (let d = 0; d < 7; d++) {
      const ph = (t * (0.28 + (d % 3) * 0.06) + d * 0.143) % 1;
      const rxDrop = (0.10 + this.particles[d * 11] * 0.80) * w;
      const ryDrop = waterY + 12 + this.particles[d * 11 + 1] * (pondH - 22);
      const depth = (ryDrop - waterY) / Math.max(1, pondH);
      const radX = (8 + depth * 28) * ph;
      const radY = radX * (0.20 + depth * 0.14);
      ctx.strokeStyle = `rgba(186, 238, 228, ${((1 - ph) * (0.24 + this.high * 0.22)).toFixed(3)})`;
      ctx.lineWidth = 0.9 + depth * 0.6;
      ctx.beginPath();
      ctx.ellipse(rxDrop, ryDrop, radX, radY, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Gentle living water ripples & tasteful horizontal acoustic pond shimmer (replaces crude zigzag)
    this._drawWaterRipples(ctx, w, h, waterY + 4, '#fbbf24', '#6ee7b7', 22);

    if (this.showEqLine) {
      // Organic acoustic water-shimmer wave & broken horizontal ripple reflections (no blocky bar-chart columns)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath();
      ctx.moveTo(0, waterY + 2);
      for (let i = 0; i < 32; i++) {
        const x = (i / 31) * w;
        const sp = this.bands[i];
        const y = waterY + 5 + sp * pondH * 0.22 + Math.sin(t * 2.2 + i * 0.55) * 2.5;
        if (i === 0) ctx.lineTo(x, y);
        else {
          const prevX = ((i - 1) / 31) * w;
          const midX = (prevX + x) * 0.5;
          ctx.quadraticCurveTo(prevX, waterY + 5 + this.bands[i - 1] * pondH * 0.22, midX, y);
        }
      }
      ctx.lineTo(w, waterY + 2);
      ctx.closePath();
      const waveG = ctx.createLinearGradient(0, waterY + 2, 0, waterY + pondH * 0.28);
      waveG.addColorStop(0, 'rgba(110, 231, 183, 0.14)');
      waveG.addColorStop(0.5, 'rgba(251, 191, 36, 0.06)');
      waveG.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = waveG;
      ctx.fill();

      // Delicate broken horizontal shimmer strokes driven by spectrum energy
      for (let i = 0; i < 32; i++) {
        const sp = this.bands[i];
        if (sp < 0.04) continue;
        const bx = ((i + 0.5) / 32) * w;
        const ripples = Math.max(1, Math.min(4, Math.ceil(sp * 4)));
        for (let r = 0; r < ripples; r++) {
          const frac = (r + 0.4) / 4.2;
          const ry = waterY + 5 + frac * sp * pondH * 0.30;
          const rw = (w / 34) * (0.45 + sp * 0.75) * (1 - frac * 0.45);
          const sway = Math.sin(t * 2.1 + i * 0.9 + r * 1.7) * 4;
          ctx.fillStyle = r === 0
            ? `rgba(167, 243, 208, ${((0.16 + sp * 0.22) * (1 - frac * 0.5)).toFixed(3)})`
            : `rgba(251, 191, 36, ${((0.10 + sp * 0.16) * (1 - frac * 0.65)).toFixed(3)})`;
          ctx.fillRect(bx + sway - rw * 0.5, ry, rw, 1.3 + frac * 0.9);
        }
      }
      ctx.restore();
    }

    // Fine moonlit Kyoto evening drizzle threads
    ctx.save();
    ctx.strokeStyle = 'rgba(186, 230, 224, 0.13)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let i = 0; i < 48; i++) {
      const px = ((this.particles[i * 3] + t * 0.025) % 1) * w;
      const py = ((this.particles[i * 3 + 1] + t * (0.48 + this.energy * 0.18)) % 1) * h;
      ctx.moveTo(px, py);
      ctx.lineTo(px - 2.0, py + 15);
    }
    ctx.stroke();
    ctx.restore();

    // Delicate drifting notched pale-blush sakura petals catching moonlight
    ctx.save();
    for (let i = 0; i < 32; i++) {
      const px = ((this.particles[i * 3] + t * 0.032 + Math.sin(t * 0.85 + i) * 0.018) % 1) * w;
      const py = ((this.particles[i * 3 + 1] + t * 0.042) % 1) * h;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(t * 1.15 + i * 0.9);
      ctx.globalAlpha = 0.44 + this.high * 0.34;
      ctx.fillStyle = i % 3 === 0 ? '#fce7f3' : '#fbcfe8';
      ctx.beginPath();
      ctx.moveTo(-3.6, 0);
      ctx.quadraticCurveTo(0, -2.4, 3.6, -0.6);
      ctx.lineTo(2.4, 0);
      ctx.lineTo(3.6, 0.6);
      ctx.quadraticCurveTo(0, 2.4, -3.6, 0);
      ctx.closePath();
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

    // Dual volumetric submersible floodlights sweeping from upper corners (feathered cones, zero hard edges)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let s = -1; s <= 1; s += 2) {
      const sx = w * (0.5 + s * 0.36);
      const aimAng = -s * 0.28 + Math.sin(t * 0.45 + s) * 0.10;
      ctx.save();
      ctx.translate(sx, -10);
      ctx.rotate(aimAng);
      for (const [wScale, aScale] of [[1.0, 0.32], [0.55, 0.50], [0.24, 0.70]]) {
        ctx.save();
        ctx.scale(w * 0.16 * wScale, h * 0.96);
        const fg = ctx.createRadialGradient(0, 0.06, 0.01, 0, 0.42, 0.78);
        fg.addColorStop(0, `rgba(56, 189, 248, ${(0.18 * aScale).toFixed(3)})`);
        fg.addColorStop(0.55, `rgba(6, 182, 212, ${(0.07 * aScale).toFixed(3)})`);
        fg.addColorStop(1, 'rgba(6, 182, 212, 0)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(-0.12, 0);
        ctx.lineTo(-1.0, 1.0);
        ctx.lineTo(1.0, 1.0);
        ctx.lineTo(0.12, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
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

    // Translucent bioluminescent deep-sea jellyfish (pulsing gelatinous bell, glowing core & ruffled oral arms)
    ctx.save();
    for (let j = 0; j < 5; j++) {
      const pulse = Math.sin(t * 2.1 + j * 1.5);
      const jx = w * (0.14 + j * 0.18) + Math.sin(t * 0.55 + j * 1.6) * 24;
      const jy = h * (0.28 + (j % 3) * 0.14) + Math.cos(t * 0.7 + j) * 18 - pulse * 4;
      const sp = this.bands[(j * 5 + 6) % 32];
      const jr = (18 + (j % 3) * 6 + sp * 9) * (1 + pulse * 0.08);
      const jCol = j % 2 === 0 ? '34, 211, 238' : '167, 139, 250';

      // Soft ambient bioluminescent halo
      const jHalo = ctx.createRadialGradient(jx, jy - jr * 0.3, 2, jx, jy, jr * 2.1);
      jHalo.addColorStop(0, `rgba(${jCol}, ${(0.28 + sp * 0.26).toFixed(3)})`);
      jHalo.addColorStop(0.55, `rgba(${jCol}, 0.07)`);
      jHalo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = jHalo;
      ctx.beginPath();
      ctx.arc(jx, jy, jr * 2.1, 0, Math.PI * 2);
      ctx.fill();

      // Trailing sinusoidal stinging tentacles & central frilled oral arms
      for (let f = -3; f <= 3; f++) {
        const isCore = Math.abs(f) <= 1;
        ctx.strokeStyle = `rgba(${jCol}, ${isCore ? 0.58 : 0.34})`;
        ctx.lineWidth = isCore ? 2.2 : 1.0;
        ctx.beginPath();
        const tx0 = jx + f * jr * 0.24;
        ctx.moveTo(tx0, jy + 1);
        const tLen = jr * (isCore ? 2.3 : 3.0);
        const wv1 = Math.sin(t * 2.6 + j + f * 0.9) * (8 + jr * 0.2);
        const wv2 = Math.cos(t * 2.2 + j * 1.3 + f) * (10 + jr * 0.25);
        ctx.bezierCurveTo(tx0 + wv1, jy + tLen * 0.35, tx0 - wv2, jy + tLen * 0.72, tx0 + wv1 * 0.6, jy + tLen);
        ctx.stroke();
      }

      // Translucent gelatinous bell dome with scalloped margin & glowing radial core
      const bellG = ctx.createRadialGradient(jx, jy - jr * 0.45, jr * 0.1, jx, jy - jr * 0.15, jr * 1.05);
      bellG.addColorStop(0, `rgba(255, 255, 255, ${(0.42 + sp * 0.30).toFixed(3)})`);
      bellG.addColorStop(0.45, `rgba(${jCol}, 0.36)`);
      bellG.addColorStop(0.88, `rgba(${jCol}, 0.14)`);
      bellG.addColorStop(1, `rgba(${jCol}, 0.58)`);
      ctx.fillStyle = bellG;
      ctx.beginPath();
      ctx.arc(jx, jy, jr, Math.PI, 0);
      ctx.quadraticCurveTo(jx + jr * 0.45, jy + jr * 0.14, jx, jy + jr * 0.04);
      ctx.quadraticCurveTo(jx - jr * 0.45, jy + jr * 0.14, jx - jr, jy);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = `rgba(224, 242, 254, ${(0.52 + sp * 0.32).toFixed(3)})`;
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
    ctx.restore();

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

    // Subtle wispy backlit twilight cirrus clouds (local unit-circle transform-feathered, zero clipping!)
    ctx.save();
    for (let c = 0; c < 5; c++) {
      const cx = ((c * 0.24 + t * 0.003) % 1.3 - 0.15) * w;
      const cy = lakeY * (0.28 + (c % 3) * 0.16);
      const cw = w * (0.16 + (c % 2) * 0.07);
      const ch = cw * 0.16;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(cw, ch);
      const cg = ctx.createRadialGradient(0, 0, 0.02, 0, 0, 1);
      cg.addColorStop(0, 'rgba(255, 206, 178, 0.22)');
      cg.addColorStop(0.52, 'rgba(212, 118, 138, 0.08)');
      cg.addColorStop(1, 'rgba(212, 118, 138, 0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // 2. Sculpted Multi-Ridge Dolomite Limestone Massifs (Tre Cime / Seceda craggy silhouette + Enrosadira alpenglow)
    const massifs = [
      {
        // Western buttress crag
        x: 0.08, scaleW: 0.22, scaleH: 0.56,
        ridge: [[-1.0, 0.0], [-0.72, 0.34], [-0.52, 0.44], [-0.34, 0.72], [-0.18, 0.66], [0.0, 0.94], [0.14, 0.82], [0.28, 0.88], [0.46, 0.56], [0.68, 0.34], [1.0, 0.0]],
        crestIdx: 5,
      },
      {
        // Iconic Tre Cime / Seceda sweeping jagged central massif
        x: 0.44, scaleW: 0.34, scaleH: 0.78,
        ridge: [[-1.0, 0.0], [-0.82, 0.28], [-0.64, 0.52], [-0.48, 0.48], [-0.34, 0.84], [-0.22, 0.74], [-0.04, 1.00], [0.08, 0.92], [0.18, 0.96], [0.32, 0.68], [0.48, 0.75], [0.64, 0.46], [0.82, 0.26], [1.0, 0.0]],
        crestIdx: 6,
      },
      {
        // Eastern cathedral spire & shoulder ridge
        x: 0.80, scaleW: 0.28, scaleH: 0.64,
        ridge: [[-1.0, 0.0], [-0.76, 0.30], [-0.56, 0.56], [-0.38, 0.49], [-0.20, 0.88], [-0.06, 0.78], [0.10, 0.95], [0.24, 0.72], [0.44, 0.60], [0.66, 0.38], [0.86, 0.22], [1.0, 0.0]],
        crestIdx: 6,
      },
    ];

    const drawDolomiteRange = (scaleY, alpha) => {
      ctx.save();
      ctx.translate(panX * 0.5, lakeY + panY * 0.25);
      ctx.scale(1, scaleY);
      ctx.globalAlpha = alpha;

      // Far misty violet alpine range (layered atmospheric haze)
      const farG = ctx.createLinearGradient(0, -lakeY * 0.52, 0, 0);
      farG.addColorStop(0, '#462c4a');
      farG.addColorStop(0.6, '#28203c');
      farG.addColorStop(1, '#1a182e');
      ctx.fillStyle = farG;
      ctx.beginPath();
      ctx.moveTo(-40, 2);
      for (let i = 0; i <= 48; i++) {
        const u = i / 48;
        const crag = Math.sin(u * 11.2 + 0.6) * 0.09 + Math.sin(u * 27.4) * 0.038 + Math.cos(u * 43.0) * 0.018;
        const y = -lakeY * Math.max(0.14, 0.30 + crag);
        ctx.lineTo(u * (w + 80) - 40, y);
      }
      ctx.lineTo(w + 40, 2);
      ctx.closePath();
      ctx.fill();

      // Main sculpted Dolomite limestone massifs with sunlit rose-gold cliffs & cool indigo shadow faces
      for (const m of massifs) {
        const cxM = m.x * w;
        const mw = m.scaleW * w;
        const mh = m.scaleH * lakeY;
        const pts = m.ridge.map(([rx, ry]) => [cxM + rx * mw, -ry * mh]);

        // Base limestone silhouette (deep twilight shadow tone)
        const shdG = ctx.createLinearGradient(cxM - mw * 0.2, -mh, cxM + mw * 0.6, 0);
        shdG.addColorStop(0, '#4a3d60');
        shdG.addColorStop(0.38, '#282542');
        shdG.addColorStop(0.76, '#17192d');
        shdG.addColorStop(1, '#0d101d');
        ctx.fillStyle = shdG;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], 2);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.lineTo(pts[pts.length - 1][0], 2);
        ctx.closePath();
        ctx.fill();

        // Sunlit west-facing alpenglow rock facets (Enrosadira: warm coral-rose gold catching setting sun from left)
        const litG = ctx.createLinearGradient(cxM - mw * 0.55, -mh, cxM + mw * 0.12, 0);
        litG.addColorStop(0, '#ffd0b0');
        litG.addColorStop(0.24, '#f08c84');
        litG.addColorStop(0.56, '#9c5268');
        litG.addColorStop(0.84, '#3d2844');
        litG.addColorStop(1, '#1a172a');
        ctx.fillStyle = litG;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], 2);
        for (let i = 1; i <= m.crestIdx; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        // Craggy spine descending from main summit into shadowed amphitheater
        const crestPt = pts[m.crestIdx];
        ctx.lineTo(crestPt[0] + mw * 0.04, crestPt[1] * 0.74);
        ctx.lineTo(crestPt[0] - mw * 0.03, crestPt[1] * 0.52);
        ctx.lineTo(crestPt[0] + mw * 0.07, crestPt[1] * 0.30);
        ctx.lineTo(crestPt[0] + mw * 0.02, 2);
        ctx.closePath();
        ctx.fill();

        // Secondary sunlit eastern sub-peak rib so multi-pinnacle crags have real 3D relief
        for (let i = m.crestIdx + 1; i < pts.length - 2; i++) {
          if (pts[i][1] < pts[i - 1][1] && pts[i][1] < pts[i + 1][1]) {
            const pPeak = pts[i];
            const pLeft = pts[i - 1];
            const subG = ctx.createLinearGradient(pLeft[0], pPeak[1], pPeak[0] + mw * 0.06, 0);
            subG.addColorStop(0, 'rgba(255, 198, 166, 0.88)');
            subG.addColorStop(0.45, 'rgba(182, 92, 110, 0.58)');
            subG.addColorStop(1, 'rgba(34, 28, 52, 0)');
            ctx.fillStyle = subG;
            ctx.beginPath();
            ctx.moveTo(pLeft[0], pLeft[1]);
            ctx.lineTo(pPeak[0], pPeak[1]);
            ctx.lineTo(pPeak[0] + mw * 0.05, pPeak[1] * 0.45);
            ctx.lineTo(pLeft[0] - mw * 0.06, pLeft[1] * 0.20);
            ctx.closePath();
            ctx.fill();
          }
        }

        // Subtle horizontal dolomite sedimentary strata + diagonal snow couloirs
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pts[0][0], 2);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.lineTo(pts[pts.length - 1][0], 2);
        ctx.closePath();
        ctx.clip();
        ctx.strokeStyle = 'rgba(255, 224, 210, 0.22)';
        ctx.lineWidth = 1.1;
        for (let s = 1; s <= 4; s++) {
          const sy = -mh * (0.24 + s * 0.14);
          ctx.beginPath();
          ctx.moveTo(cxM - mw * 0.72, sy + 14);
          ctx.lineTo(cxM + mw * 0.58, sy - 10);
          ctx.stroke();
        }
        // Tapered snow-filled couloir gullies
        for (let g = 0; g < 3; g++) {
          const idx = Math.min(pts.length - 2, Math.max(2, m.crestIdx - 2 + g * 2));
          const gp = pts[idx];
          ctx.strokeStyle = 'rgba(255, 236, 228, 0.34)';
          ctx.lineWidth = 1.6 - g * 0.25;
          ctx.beginPath();
          ctx.moveTo(gp[0], gp[1] + 6);
          ctx.quadraticCurveTo(gp[0] - mw * 0.05, gp[1] * 0.56, gp[0] - mw * 0.11, gp[1] * 0.16);
          ctx.stroke();
        }
        // Scree talus apron gently sloping into alpine valley
        const talG = ctx.createLinearGradient(0, -mh * 0.26, 0, 2);
        talG.addColorStop(0, 'rgba(38, 30, 52, 0)');
        talG.addColorStop(0.55, 'rgba(20, 22, 38, 0.65)');
        talG.addColorStop(1, '#0c101d');
        ctx.fillStyle = talG;
        ctx.fillRect(cxM - mw, -mh * 0.28, mw * 2, mh * 0.30);
        ctx.restore();
      }

      // Organic multi-tiered Dolomite alpine spruce & larch shoreline forest (varied branching silhouettes)
      ctx.fillStyle = '#070c16';
      ctx.fillRect(-40, -10, w + 80, 14);
      const treeCount = 115;
      for (let k = 0; k <= treeCount; k++) {
        const u = k / treeCount;
        const hash = Math.sin(k * 78.233) * 43758.5453;
        const rnd = hash - Math.floor(hash);
        const tx = u * (w + 80) - 40 + (rnd - 0.5) * 9;
        // Denser taller groves framing left/right lakeside banks, opening slightly toward valley center
        const valley = 0.55 + 0.72 * Math.pow(Math.abs(u - 0.5) * 2, 1.35);
        const th = (14 + rnd * 26) * valley;
        const tw = 3.2 + rnd * 4.4;
        ctx.fillStyle = rnd > 0.55 ? '#060a13' : '#0b1220';
        ctx.beginPath();
        ctx.moveTo(tx, -th);
        ctx.lineTo(tx + tw * 0.45, -th * 0.66);
        ctx.lineTo(tx + tw * 0.25, -th * 0.64);
        ctx.lineTo(tx + tw * 0.78, -th * 0.34);
        ctx.lineTo(tx + tw * 0.52, -th * 0.32);
        ctx.lineTo(tx + tw, 2);
        ctx.lineTo(tx - tw, 2);
        ctx.lineTo(tx - tw * 0.52, -th * 0.32);
        ctx.lineTo(tx - tw * 0.78, -th * 0.34);
        ctx.lineTo(tx - tw * 0.25, -th * 0.64);
        ctx.lineTo(tx - tw * 0.45, -th * 0.66);
        ctx.closePath();
        ctx.fill();
      }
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
      // Main grand ribbed Baroque dome + scrolled stone volute buttresses + lantern cupola
      const dG = ctx.createLinearGradient(cx - domeR, -baseH - domeR * 1.3, cx + domeR, -baseH);
      dG.addColorStop(0, '#5a6882');
      dG.addColorStop(0.45, '#2b3956');
      dG.addColorStop(1, '#12192b');
      ctx.fillStyle = dG;
      ctx.beginPath();
      ctx.arc(cx, -baseH * 1.25, domeR * 0.88, Math.PI, 0);
      ctx.fill();
      // Baroque stone dome ribs catching twilight sheen
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.18)';
      ctx.lineWidth = 1.1;
      for (const ribF of [-0.55, -0.22, 0.22, 0.55]) {
        ctx.beginPath();
        ctx.moveTo(cx + domeR * ribF * 0.96, -baseH * 1.25);
        ctx.quadraticCurveTo(cx + domeR * ribF * 0.82, -baseH * 1.25 - domeR * 0.65, cx, -baseH * 1.25 - domeR * 0.88);
        ctx.stroke();
      }
      ctx.fillStyle = '#1b263d';
      ctx.fillRect(cx - domeR * 0.88, -baseH * 1.32, domeR * 1.76, baseH * 0.42);
      // Iconic Santa Maria della Salute scrolled Baroque volute buttresses flanking the octagonal drum
      ctx.fillStyle = '#25324c';
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + s * domeR * 0.86, -baseH * 1.18);
        ctx.quadraticCurveTo(cx + s * domeR * 1.28, -baseH * 1.12, cx + s * domeR * 1.32, -baseH * 0.86);
        ctx.lineTo(cx + s * domeR * 0.86, -baseH * 0.86);
        ctx.closePath();
        ctx.fill();
      }
      // Dome lantern turret & spire cross
      ctx.fillStyle = '#384664';
      ctx.fillRect(cx - domeR * 0.13, -baseH * 1.25 - domeR * 1.12, domeR * 0.26, domeR * 0.28);
      ctx.strokeStyle = 'rgba(253, 224, 150, 0.65)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx, -baseH * 1.25 - domeR * 1.12);
      ctx.lineTo(cx, -baseH * 1.25 - domeR * 1.44);
      ctx.moveTo(cx - domeR * 0.08, -baseH * 1.25 - domeR * 1.33);
      ctx.lineTo(cx + domeR * 0.08, -baseH * 1.25 - domeR * 1.33);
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
    // Gently bobbing Gondola gliding near foreground canal with authentic steel Ferro prow & bow wake
    const gx = w * (0.34 + Math.sin(t * 0.08) * 0.06) + panX * 0.95;
    const gy = canalY + h * 0.22 + Math.sin(t * 1.6) * 2.5;
    ctx.save();
    ctx.translate(gx, gy);
    ctx.rotate(Math.sin(t * 1.2) * 0.015);
    // Soft water wake ripple beneath hull
    ctx.strokeStyle = 'rgba(147, 197, 253, 0.22)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(0, 7, 74, 5.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Lacquered black hull silhouette + central velvet canopy (felze)
    ctx.fillStyle = '#050811';
    ctx.beginPath();
    ctx.moveTo(-66, -4);
    ctx.quadraticCurveTo(0, 14, 68, -6);
    ctx.quadraticCurveTo(74, -18, 63, -22);
    ctx.lineTo(59, -15);
    ctx.lineTo(54, -2);
    ctx.quadraticCurveTo(0, 6, -54, -2);
    ctx.lineTo(-62, -16);
    ctx.closePath();
    ctx.fill();
    // Curved center felze cabin
    ctx.beginPath();
    ctx.moveTo(-18, -1);
    ctx.quadraticCurveTo(0, -16, 18, -1);
    ctx.closePath();
    ctx.fill();
    // Glinting silver steel Ferro prow ornament + tiny warm bow lantern bloom
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.65)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(64, -14);
    ctx.quadraticCurveTo(72, -21, 63, -23);
    ctx.stroke();
    const glG = ctx.createRadialGradient(44, -8, 1, 44, -8, 14);
    glG.addColorStop(0, 'rgba(254, 240, 138, 0.92)');
    glG.addColorStop(0.45, 'rgba(251, 191, 36, 0.28)');
    glG.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = glG;
    ctx.beginPath(); ctx.arc(44, -8, 14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath(); ctx.arc(44, -8, 2.2, 0, Math.PI * 2); ctx.fill();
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
