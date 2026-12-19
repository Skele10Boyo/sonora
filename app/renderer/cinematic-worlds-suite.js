// Sonora — Cinematic Atmospheric Worlds Suite (10 Multi-Plane Scenic Environments)
// High-detail atmospheric illustration engine featuring true architectural silhouettes,
// perspective water reflections, layered mountain/dune geology, starry twilight skies,
// and audio-reactive lighting. Zero per-frame allocations in hot loops.

import { extractLogBands } from './dynamics-tuner.js';
import { getScenePlate, drawCoverPlate } from './scene-plates.js';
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
    // 4K rain-soaked Tokyo night canyon backdrop with subtle atmospheric camera drift
    const plate = getScenePlate('cine-shibuya');
    const panX = Math.sin(t * 0.24) * w * 0.008;
    const panY = Math.cos(t * 0.19) * h * 0.004;
    if (plate && plate.ready) {
      drawCoverPlate(ctx, plate, w, h, { zoom: 1.035, ox: panX, oy: panY });
      // Deep nocturnal rain-grade wash so live neon billboards & reflections pop
      const grade = ctx.createLinearGradient(0, 0, 0, h);
      grade.addColorStop(0, 'rgba(6, 8, 22, 0.34)');
      grade.addColorStop(0.55, 'rgba(12, 10, 26, 0.16)');
      grade.addColorStop(0.66, 'rgba(14, 12, 30, 0.28)');
      grade.addColorStop(1, 'rgba(4, 6, 14, 0.42)');
      ctx.fillStyle = grade;
      ctx.fillRect(0, 0, w, h);
    } else {
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#060712');
      sky.addColorStop(0.62, '#1a1230');
      sky.addColorStop(1, '#060710');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
    }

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
    // 4K National Geographic Erg Chebbi Sahara Star-Dunes Plate + Live Solar Dust Aureole & Wind-Whipped Spindrift
    const plate = getScenePlate('cine-sahara');
    const panX = Math.sin(t * 0.18) * w * 0.008;
    const panY = Math.cos(t * 0.14) * h * 0.004;
    if (plate && plate.ready) {
      drawCoverPlate(ctx, plate, w, h, { zoom: 1.035 + this.bass * 0.012, ox: panX, oy: panY });
    } else {
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#12090d');
      sky.addColorStop(0.45, '#9a3c16');
      sky.addColorStop(1, '#260d05');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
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
    // 4K Atmospheric Kyoto Vermilion Torii & Arashiyama Bamboo Shrine Pond + Live Candlelit Lanterns & Floating Sakura
    const plate = getScenePlate('cine-kyoto');
    const panX = Math.sin(t * 0.16) * w * 0.007;
    const panY = Math.cos(t * 0.13) * h * 0.004;
    if (plate && plate.ready) {
      drawCoverPlate(ctx, plate, w, h, { zoom: 1.035 + this.bass * 0.010, ox: panX, oy: panY });
    } else {
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#040e0c');
      sky.addColorStop(0.55, '#0b2520');
      sky.addColorStop(1, '#020808');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
    }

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
    // 4K National Geographic Italian Dolomites Alpenglow Plate + Live Glacial Lake Ripples & Drifting Shoreline Mist
    const plate = getScenePlate('cine-dolomites');
    const panX = Math.sin(t * 0.14) * w * 0.008;
    const panY = Math.cos(t * 0.11) * h * 0.004;
    if (plate && plate.ready) {
      drawCoverPlate(ctx, plate, w, h, { zoom: 1.035 + this.bass * 0.010, ox: panX, oy: panY });
    } else {
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#060816');
      sky.addColorStop(0.55, '#622b4f');
      sky.addColorStop(1, '#050710');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
    }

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
    // 4K Blue-Hour Venice Grand Canal & Santa Maria della Salute Plate + Live Golden Lantern Bloom & Canal Ripples
    const plate = getScenePlate('cine-venice');
    const panX = Math.sin(t * 0.15) * w * 0.007;
    const panY = Math.cos(t * 0.12) * h * 0.004;
    const canalY = h * 0.545;
    if (plate && plate.ready) {
      drawCoverPlate(ctx, plate, w, h, { zoom: 1.035 + this.bass * 0.010, ox: panX, oy: panY });
    } else {
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#040814');
      sky.addColorStop(0.55, '#0c1c38');
      sky.addColorStop(1, '#02060f');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
    }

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
