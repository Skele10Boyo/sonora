// Sonora — Cinematic Atmospheric Worlds Suite (10 Multi-Plane Scenic Environments)
// High-detail atmospheric illustration engine featuring true architectural silhouettes,
// perspective water reflections, layered mountain/dune geology, starry twilight skies,
// and audio-reactive lighting. Zero per-frame allocations in hot loops.

import { extractLogBands } from './dynamics-tuner.js';
import { getSurfacePattern } from './brand-emblems.js';
import {
  createGroundProjector,
  buildCrosswalkBars,
  computeBladeSignBox,
  fitFontToBox,
  sortEntitiesBackToFront,
} from './cinematic-layout.js';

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
    const panX = Math.sin(t * 0.14) * w * 0.008;
    const vpX = w * 0.48 + panX * 0.4;

    // 1. Industrial 2049 smog-amber to midnight-violet sky
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY + 8);
    sky.addColorStop(0, '#03040a');
    sky.addColorStop(0.32, '#0d091c');
    sky.addColorStop(0.62, '#241024');
    sky.addColorStop(0.84, '#4e1a1e');
    sky.addColorStop(0.96, '#84311b');
    sky.addColorStop(1, '#b85020');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizonY + 8);

    // Low billowing industrial smog cloud banks catching furnace skyglow
    for (let c = 0; c < 9; c++) {
      const cx = (((c * 0.17 + t * (0.004 + (c % 3) * 0.002)) % 1.3) - 0.15) * w;
      const cy = horizonY * (0.34 + (c % 4) * 0.14);
      const rx = w * (0.16 + (c % 3) * 0.07);
      const ry = h * (0.045 + (c % 2) * 0.025);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(rx, ry);
      const cg = ctx.createRadialGradient(0, 0.2, 0.05, 0, 0, 1);
      cg.addColorStop(0, c % 2 === 0 ? 'rgba(180, 72, 34, 0.22)' : 'rgba(72, 34, 68, 0.24)');
      cg.addColorStop(0.6, 'rgba(26, 12, 24, 0.12)');
      cg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 2. Sweeping volumetric off-world blimp / spinner searchlights (feathered multi-pass cones)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let b = 0; b < 5; b++) {
      const bx = w * (0.10 + b * 0.20) + panX * 0.35;
      const ang = Math.sin(t * (0.34 + b * 0.09) + b * 1.7) * 0.44;
      const beamLen = h * 0.94;
      const col = b % 3 === 0 ? '56, 189, 248' : b % 3 === 1 ? '251, 146, 60' : '244, 63, 94';
      const baseA = (b % 2 === 0 ? 0.13 : 0.11) + (b % 2 === 0 ? this.mid : this.bass) * 0.10;
      ctx.save();
      ctx.translate(bx, horizonY);
      ctx.rotate(ang);
      for (const [wScale, aScale] of [[1.0, 0.32], [0.54, 0.50], [0.22, 0.72]]) {
        ctx.save();
        ctx.scale(w * 0.072 * wScale, beamLen);
        const sg = ctx.createRadialGradient(0, -0.05, 0.01, 0, -0.46, 0.78);
        sg.addColorStop(0, `rgba(${col}, ${(baseA * aScale).toFixed(3)})`);
        sg.addColorStop(0.55, `rgba(${col}, ${(baseA * aScale * 0.34).toFixed(3)})`);
        sg.addColorStop(1, `rgba(${col}, 0)`);
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.moveTo(-0.14, 0);
        ctx.lineTo(-1.0, -1.0);
        ctx.lineTo(1.0, -1.0);
        ctx.lineTo(0.14, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
    ctx.restore();

    // 3. Distant haze-veiled industrial skyline & burning refinery flare stacks
    ctx.fillStyle = '#1b0d1b';
    for (let i = 0; i < 28; i++) {
      const seed = this.particles[(i * 7 + 3) % 300];
      const bx = (i / 28) * w + panX * 0.18;
      const bw = (w / 28) * (0.9 + seed * 0.65);
      const bh = h * (0.08 + seed * 0.22);
      ctx.fillRect(bx, horizonY - bh, bw, bh + 2);
      if (i % 7 === 2) {
        // Refinery gas-flare stack with live flickering plasma flame
        const sx = bx + bw * 0.5;
        const sy = horizonY - bh - h * 0.065;
        ctx.fillStyle = '#24101d';
        ctx.fillRect(sx - 1.5, sy, 3, h * 0.065);
        const fl = 0.75 + 0.25 * Math.sin(t * 9.5 + i * 3.1) + this.bass * 0.4;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const fg = ctx.createRadialGradient(sx, sy - 4, 1, sx, sy - 6, 20 * fl);
        fg.addColorStop(0, 'rgba(255, 248, 210, 0.95)');
        fg.addColorStop(0.28, 'rgba(251, 146, 60, 0.72)');
        fg.addColorStop(0.65, 'rgba(220, 38, 38, 0.22)');
        fg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(sx, sy - 5, 20 * fl, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = '#1b0d1b';
      }
    }

    // 4. Twin Monumental Terraced Tyrell Ziggurat Arcologies (far-left + hero center-right)
    const drawArcology = (ax, aw, ah, alphaScale, sideSign) => {
      const topY = horizonY - ah;
      const topHalf = aw * 0.14;
      const botHalf = aw * 0.50;
      const ridgeX = ax + sideSign * aw * 0.05;

      // Left sunlit/amber bevel face vs right deep-indigo shadow face
      const leftG = ctx.createLinearGradient(ax - botHalf, topY, ridgeX, horizonY);
      leftG.addColorStop(0, '#1e1022');
      leftG.addColorStop(0.55, '#130c1a');
      leftG.addColorStop(1, '#26121b');
      ctx.fillStyle = leftG;
      ctx.beginPath();
      ctx.moveTo(ax - botHalf, horizonY);
      ctx.lineTo(ax - topHalf, topY);
      ctx.lineTo(ridgeX, topY);
      ctx.lineTo(ridgeX + sideSign * aw * 0.06, horizonY);
      ctx.closePath();
      ctx.fill();

      const rightG = ctx.createLinearGradient(ridgeX, topY, ax + botHalf, horizonY);
      rightG.addColorStop(0, '#0a0914');
      rightG.addColorStop(1, '#120d1a');
      ctx.fillStyle = rightG;
      ctx.beginPath();
      ctx.moveTo(ridgeX, topY);
      ctx.lineTo(ax + topHalf, topY);
      ctx.lineTo(ax + botHalf, horizonY);
      ctx.lineTo(ridgeX + sideSign * aw * 0.06, horizonY);
      ctx.closePath();
      ctx.fill();

      // Oblique structural buttress ribs converging toward the truncated crown
      ctx.strokeStyle = `rgba(251, 146, 60, ${(0.24 * alphaScale).toFixed(3)})`;
      ctx.lineWidth = 1.25;
      for (let rib = -3; rib <= 3; rib++) {
        const u = rib / 3;
        ctx.beginPath();
        ctx.moveTo(ax + u * topHalf, topY);
        ctx.lineTo(ax + u * botHalf, horizonY);
        ctx.stroke();
      }

      // Stepped recessed terraced light galleries & micro-window ribbons
      const tiers = 11;
      for (let r = 1; r < tiers; r++) {
        const f = r / tiers;
        const ry = topY + f * ah;
        const half = topHalf + f * (botHalf - topHalf);
        // Horizontal architectural cornice shadow
        ctx.fillStyle = 'rgba(4, 5, 10, 0.72)';
        ctx.fillRect(ax - half, ry - 2, half * 2, 3.2);
        // Lit terraced gallery slots
        const segs = 9 + r * 2;
        const stepW = (half * 1.84) / segs;
        for (let s = 0; s < segs; s++) {
          const hsh = Math.sin((r * 29 + s * 17 + ax) * 12.9898) * 43758.5453;
          const v = hsh - Math.floor(hsh);
          if (v < 0.34) continue;
          const isWarm = v > 0.56;
          ctx.fillStyle = isWarm
            ? `rgba(251, 191, 36, ${((0.22 + (v - 0.34) * 0.65) * alphaScale).toFixed(3)})`
            : `rgba(56, 189, 248, ${((0.18 + (v - 0.34) * 0.55) * alphaScale).toFixed(3)})`;
          ctx.fillRect(ax - half * 0.92 + s * stepW + 1, ry + 1.2, Math.max(1.5, stepW - 2.6), 2.1);
        }
      }

      // Crown communications spire & crimson aviation strobe
      const blink = 0.35 + 0.65 * Math.max(0, Math.sin(t * 2.4 + ax * 0.02));
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(ax, topY);
      ctx.lineTo(ax, topY - ah * 0.14);
      ctx.stroke();
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const sg = ctx.createRadialGradient(ax, topY - ah * 0.14, 0.5, ax, topY - ah * 0.14, 11 * blink);
      sg.addColorStop(0, `rgba(255, 90, 90, ${blink.toFixed(3)})`);
      sg.addColorStop(1, 'rgba(239, 68, 68, 0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(ax, topY - ah * 0.14, 11 * blink, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    drawArcology(w * 0.28 + panX * 0.25, w * 0.21, h * 0.33, 0.68, -1);
    drawArcology(w * 0.64 + panX * 0.35, w * 0.32, h * 0.45, 1.0, 1);

    // 5. Sweeping 3D aerial spinner traffic lanes weaving between the megatowers
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let lane = 0; lane < 2; lane++) {
      const yBase = horizonY * (lane === 0 ? 0.68 : 0.79);
      const count = 22;
      for (let s = 0; s < count; s++) {
        const dir = lane === 0 ? 1 : -1;
        const u = (((s / count) + t * (0.045 + lane * 0.025) * dir) % 1 + 1) % 1;
        const sx = u * w;
        const curve = Math.sin(u * Math.PI * 1.4 + lane * 1.2) * h * 0.065;
        const sy = yBase + curve + ((s % 3) - 1) * 5;
        const depth = 0.45 + 0.55 * Math.sin(u * Math.PI);
        const col = dir > 0 ? '251, 191, 36' : '244, 63, 94';
        // Subtle contrail streak behind spinner
        const trailLen = (14 + depth * 22) * dir;
        const tg = ctx.createLinearGradient(sx, sy, sx - trailLen, sy);
        tg.addColorStop(0, `rgba(${col}, ${(0.62 * depth).toFixed(3)})`);
        tg.addColorStop(1, `rgba(${col}, 0)`);
        ctx.strokeStyle = tg;
        ctx.lineWidth = 1.2 + depth * 1.1;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - trailLen, sy);
        ctx.stroke();
        // Bright spinner headlamp/taillight core
        ctx.fillStyle = dir > 0 ? 'rgba(255, 250, 220, 0.92)' : 'rgba(255, 120, 140, 0.92)';
        ctx.beginPath();
        ctx.arc(sx, sy, 1.2 + depth * 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // 6. Mid-ground & foreground brutalist megatowers with skybridges, bevels, and inset facade screens
    const drawBrutalistTower = (bx, bw, bh, depthLayer, seed, neonCol) => {
      const by = horizonY - bh;
      const sideW = bw * 0.24;
      const isLeft = bx + bw * 0.5 < vpX;
      // Front face
      const fGrad = ctx.createLinearGradient(bx, by, bx, horizonY);
      fGrad.addColorStop(0, depthLayer === 2 ? '#050710' : '#0b0e1b');
      fGrad.addColorStop(1, depthLayer === 2 ? '#0e101f' : '#191426');
      ctx.fillStyle = fGrad;
      ctx.fillRect(bx, by, bw, bh + 2);

      // Perspective side wall receding toward canyon center
      const sx0 = isLeft ? bx + bw : bx - sideW;
      ctx.fillStyle = depthLayer === 2 ? '#03050a' : '#070913';
      ctx.beginPath();
      if (isLeft) {
        ctx.moveTo(bx + bw, by);
        ctx.lineTo(bx + bw + sideW, by + sideW * 0.28);
        ctx.lineTo(bx + bw + sideW, horizonY + 2);
        ctx.lineTo(bx + bw, horizonY + 2);
      } else {
        ctx.moveTo(bx, by);
        ctx.lineTo(bx - sideW, by + sideW * 0.28);
        ctx.lineTo(bx - sideW, horizonY + 2);
        ctx.lineTo(bx, horizonY + 2);
      }
      ctx.closePath();
      ctx.fill();

      // Vertical brutalist concrete buttresses
      ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
      ctx.fillRect(bx + 2, by, 2.5, bh);
      ctx.fillRect(bx + bw - 4.5, by, 2.5, bh);
      // Rim light catching cyan/crimson smog
      ctx.fillStyle = neonCol;
      ctx.globalAlpha = depthLayer === 2 ? 0.34 : 0.22;
      ctx.fillRect(isLeft ? bx + bw - 1.5 : bx, by, 1.8, bh);
      ctx.globalAlpha = 1;

      // Stepped mechanical crown & rooftop steam vent
      const crownW = bw * 0.58;
      const crownH = Math.min(28, bh * 0.12);
      ctx.fillStyle = '#070914';
      ctx.fillRect(bx + (bw - crownW) * 0.5, by - crownH, crownW, crownH + 1);

      // Dense recessed architectural window strips
      const cols = Math.max(3, Math.floor(bw / 9));
      const rows = Math.min(28, Math.floor(bh / 10));
      for (let r = 1; r < rows; r++) {
        if (r % 6 === 0) {
          // Dark mechanical floor slab band
          ctx.fillStyle = 'rgba(2, 3, 8, 0.7)';
          ctx.fillRect(bx + 2, by + r * 9.5, bw - 4, 3);
          continue;
        }
        for (let c = 0; c < cols; c++) {
          const hVal = Math.abs(Math.sin(seed * 41 + r * 19.3 + c * 7.7));
          if (hVal < 0.58) continue;
          ctx.fillStyle = hVal > 0.90 ? '#38bdf8' : hVal > 0.76 ? '#fbbf24' : '#f472b6';
          ctx.globalAlpha = (depthLayer === 2 ? 0.42 : 0.26) + (hVal - 0.58) * 0.95;
          ctx.fillRect(bx + 5 + c * ((bw - 10) / cols), by + 4 + r * 9.5, Math.max(2, (bw - 14) / cols - 2.5), 3.2);
        }
      }
      ctx.globalAlpha = 1;

      // Inset facade holographic/LED display strictly inside tower width (never spills outside!)
      if (depthLayer === 2 && bw > 56 && bh > h * 0.26) {
        const sp = this.bands[(seed * 5) % 32];
        const padX = bw * 0.13;
        const sx = bx + padX;
        const sw = bw - padX * 2;
        const sy = by + bh * 0.12;
        const sh = Math.min(bh * 0.34, sw * 1.52);
        const hcx = sx + sw * 0.5;
        const hcy = sy + sh * 0.46;

        // Soft holographic air spill around frame
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const spill = ctx.createRadialGradient(hcx, hcy, sw * 0.1, hcx, hcy, sw * 1.25);
        spill.addColorStop(0, neonCol);
        spill.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = 0.18 + sp * 0.14;
        ctx.fillStyle = spill;
        ctx.fillRect(sx - sw * 0.5, sy - sh * 0.2, sw * 2.0, sh * 1.4);
        ctx.restore();

        // Dark recessed housing
        ctx.fillStyle = 'rgba(3, 6, 14, 0.94)';
        ctx.fillRect(sx - 2, sy - 2, sw + 4, sh + 4);
        const hg = ctx.createLinearGradient(sx, sy, sx, sy + sh);
        hg.addColorStop(0, neonCol);
        hg.addColorStop(0.55, '#13162b');
        hg.addColorStop(1, '#060914');
        ctx.fillStyle = hg;
        ctx.globalAlpha = 0.34 + sp * 0.22;
        ctx.fillRect(sx, sy, sw, sh);
        ctx.globalAlpha = 1;

        // Clipped rich neo-noir hologram interior (header + orbital wireframe / iris + audio waveform + scanlines)
        ctx.save();
        ctx.beginPath();
        ctx.rect(sx, sy, sw, sh);
        ctx.clip();

        // Top broadcast label bar (measured exact fit — zero clipping!)
        ctx.fillStyle = 'rgba(4, 7, 16, 0.68)';
        ctx.fillRect(sx, sy, sw, sh * 0.16);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
        const labels = ['タイレル社', '新東京 2049', 'オフワールド', 'NEXUS-9'];
        const labelText = labels[seed % labels.length];
        fitFontToBox(ctx, labelText, sw * 0.88, sh * 0.11, '"Noto Sans JP", monospace', 800, 7);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(labelText, hcx, sy + sh * 0.082);

        // Central rotating holographic orbital / iris motif
        const rad = Math.min(sw * 0.34, sh * 0.24);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = neonCol;
        ctx.lineWidth = 1.25;
        for (let ring = 0; ring < 3; ring++) {
          ctx.globalAlpha = 0.45 + ring * 0.18;
          ctx.beginPath();
          ctx.ellipse(
            hcx, hcy,
            rad * (0.45 + ring * 0.28),
            rad * (0.28 + ring * 0.22),
            t * (0.35 + ring * 0.18) * (ring % 2 === 0 ? 1 : -1) + seed,
            0, Math.PI * 2,
          );
          ctx.stroke();
        }
        const coreG = ctx.createRadialGradient(hcx, hcy, 1, hcx, hcy, rad * 0.55);
        coreG.addColorStop(0, 'rgba(255,255,255,0.88)');
        coreG.addColorStop(0.45, neonCol);
        coreG.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = 0.55 + sp * 0.35;
        ctx.fillStyle = coreG;
        ctx.beginPath();
        ctx.arc(hcx, hcy, rad * 0.55, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Lower live audio waveform & telemetry ticks
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        const wyBase = sy + sh * 0.80;
        for (let k = 0; k <= 14; k++) {
          const ux = sx + 4 + (k / 14) * (sw - 8);
          const kv = this.bands[(seed * 3 + k * 2) % 32];
          const wy = wyBase - (kv - 0.35) * sh * 0.18;
          if (k === 0) ctx.moveTo(ux, wy); else ctx.lineTo(ux, wy);
        }
        ctx.stroke();

        // Fine CRT scanlines
        ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
        for (let ly = sy; ly < sy + sh; ly += 3.5) {
          ctx.fillRect(sx, ly, sw, 1);
        }
        ctx.restore();

        ctx.strokeStyle = 'rgba(226, 232, 240, 0.42)';
        ctx.lineWidth = 1;
        ctx.strokeRect(sx - 1.5, sy - 1.5, sw + 3, sh + 3);
      }

      // Rooftop antenna + pulsing red beacon
      if (seed % 2 === 0) {
        const ax = bx + bw * 0.5;
        const topSpire = by - crownH - 26;
        ctx.strokeStyle = '#293548';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(ax, by - crownH);
        ctx.lineTo(ax, topSpire);
        ctx.stroke();
        const blink = 0.3 + 0.7 * Math.max(0, Math.sin(t * 3.1 + seed * 1.9));
        ctx.fillStyle = `rgba(239, 68, 68, ${blink.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(ax, topSpire, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      return { bx, bw, by, sx0 };
    };

    // Mid-ground layer (10 towers + connecting skybridges)
    const midSpec = [
      [0.08, 0.075, 0.28, '#38bdf8'], [0.17, 0.082, 0.35, '#f43f5e'],
      [0.29, 0.068, 0.24, '#fbbf24'], [0.38, 0.072, 0.20, '#38bdf8'],
      [0.47, 0.068, 0.23, '#f43f5e'], [0.56, 0.070, 0.21, '#38bdf8'],
      [0.72, 0.078, 0.29, '#fbbf24'], [0.81, 0.080, 0.34, '#38bdf8'],
    ];
    for (let i = 0; i < midSpec.length; i++) {
      const [ux, uw, uh, col] = midSpec[i];
      const sp = this.bands[(i * 4) % 32];
      drawBrutalistTower(ux * w + panX * 0.45, uw * w, h * (uh + sp * 0.035), 1, i + 10, col);
    }
    // Elevated megastructure skybridges spanning between mid-ground monoliths
    ctx.fillStyle = '#070a14';
    ctx.fillRect(w * 0.14 + panX * 0.45, horizonY - h * 0.21, w * 0.16, 7);
    ctx.fillRect(w * 0.74 + panX * 0.45, horizonY - h * 0.23, w * 0.14, 7);
    ctx.fillStyle = 'rgba(251, 191, 36, 0.55)';
    for (let k = 0; k < 10; k++) {
      ctx.fillRect(w * 0.145 + panX * 0.45 + k * (w * 0.015), horizonY - h * 0.21 + 2.2, 4, 2);
      ctx.fillRect(w * 0.745 + panX * 0.45 + k * (w * 0.013), horizonY - h * 0.23 + 2.2, 4, 2);
    }

    // Foreground flanking hero monoliths with mathematically non-overlapping footprints (including receding side walls!)
    // Inner pair drawn first (further back), outer pair strictly outside their bounding intervals
    drawBrutalistTower(w * 0.152 + panX * 0.72, w * 0.086, h * 0.42, 2, 2, '#38bdf8');
    drawBrutalistTower(w * 0.762 + panX * 0.72, w * 0.086, h * 0.44, 2, 3, '#fbbf24');
    drawBrutalistTower(-w * 0.008 + panX * 0.88, w * 0.122, h * 0.56, 2, 1, '#f43f5e');
    drawBrutalistTower(w * 0.886 + panX * 0.88, w * 0.122, h * 0.58, 2, 4, '#38bdf8');

    // Warm horizon industrial steam mist separating city from wet skydeck plaza
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const mistG = ctx.createLinearGradient(0, horizonY - h * 0.09, 0, horizonY + 18);
    mistG.addColorStop(0, 'rgba(251, 146, 60, 0)');
    mistG.addColorStop(0.55, `rgba(249, 115, 22, ${(0.16 + this.bass * 0.12).toFixed(3)})`);
    mistG.addColorStop(1, 'rgba(56, 189, 248, 0.06)');
    ctx.fillStyle = mistG;
    ctx.fillRect(0, horizonY - h * 0.09, w, h * 0.09 + 18);
    ctx.restore();

    // 7. Wet obsidian rain-slick plaza / boulevard reflection plane (exact 3D pinhole ground grid)
    const road = ctx.createLinearGradient(0, horizonY, 0, h);
    road.addColorStop(0, '#1a0f1f');
    road.addColorStop(0.35, '#0b0a16');
    road.addColorStop(1, '#030409');
    ctx.fillStyle = road;
    ctx.fillRect(0, horizonY, w, h - horizonY);

    const plazaProj = createGroundProjector({ w, h, horizonY, vpX, camHeight: 4.5, zNear: 3.4, aspectStretch: 1.15 });
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.085)';
    ctx.lineWidth = 1;
    // Longitudinal perspective wet pavement joints
    for (let gx = -16; gx <= 16; gx += 3.2) {
      const pFar = plazaProj.project(gx, 60, 0);
      const pNear = plazaProj.project(gx, 3.4, 0);
      ctx.beginPath();
      ctx.moveTo(pFar.x, pFar.y);
      ctx.lineTo(pNear.x, pNear.y);
      ctx.stroke();
    }
    // Transverse depth-foreshortened plaza expansion seams
    for (let gz = 5; gz <= 36; gz *= 1.38) {
      const pL = plazaProj.project(-18, gz, 0);
      const pR = plazaProj.project(18, gz, 0);
      ctx.strokeStyle = `rgba(148, 163, 184, ${(0.09 * Math.min(1, 8 / gz)).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(pL.x, pL.y);
      ctx.lineTo(pR.x, pR.y);
      ctx.stroke();
    }

    // Soft feathered wet-plaza light puddles (ZERO hard-edged vertical stripes!)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const plazaPools = [
      { x: 0.08, rx: 0.14, ry: 0.55, rgb: '244, 63, 94', sp: this.bands[2] },
      { x: 0.22, rx: 0.16, ry: 0.45, rgb: '56, 189, 248', sp: this.bands[7] },
      { x: 0.44, rx: 0.22, ry: 0.52, rgb: '251, 146, 60', sp: this.bands[13] },
      { x: 0.64, rx: 0.24, ry: 0.62, rgb: '249, 115, 22', sp: this.bands[18] },
      { x: 0.80, rx: 0.15, ry: 0.48, rgb: '251, 191, 36', sp: this.bands[23] },
      { x: 0.92, rx: 0.16, ry: 0.58, rgb: '56, 189, 248', sp: this.bands[28] },
    ];
    for (let i = 0; i < plazaPools.length; i++) {
      const p = plazaPools[i];
      const px = p.x * w;
      const radX = w * p.rx;
      const radY = (h - horizonY) * (p.ry + p.sp * 0.28);
      ctx.save();
      ctx.translate(px, horizonY + 4);
      ctx.scale(radX, radY);
      const rg = ctx.createRadialGradient(0, 0.08, 0.02, 0, 0.15, 1);
      rg.addColorStop(0, `rgba(${p.rgb}, ${(0.24 + p.sp * 0.18).toFixed(3)})`);
      rg.addColorStop(0.45, `rgba(${p.rgb}, ${(0.09 + p.sp * 0.08).toFixed(3)})`);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0.15, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    this._drawWaterRipples(ctx, w, h, horizonY, '#38bdf8', '#fb923c', 36);

    if (this.showEqLine) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.34)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      let px0 = 0;
      let py0 = horizonY + 4 + this.bands[0] * (h - horizonY) * 0.16;
      ctx.moveTo(px0, py0);
      for (let i = 1; i < 32; i++) {
        const x = (i / 31) * w;
        const y = horizonY + 4 + this.bands[i] * (h - horizonY) * 0.16;
        const mx = (px0 + x) * 0.5;
        const my = (py0 + y) * 0.5;
        ctx.quadraticCurveTo(px0, py0, mx, my);
        px0 = x;
        py0 = y;
      }
      ctx.lineTo(px0, py0);
      ctx.stroke();
      ctx.restore();
    }

    // 8. Dual-depth slanted acid rain streaks
    ctx.save();
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.16)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (let i = 0; i < 75; i++) {
      const px = ((this.particles[i * 3] + t * 0.06) % 1) * w;
      const py = ((this.particles[i * 3 + 1] + t * (0.52 + this.energy * 0.30)) % 1) * h;
      ctx.moveTo(px, py);
      ctx.lineTo(px - 2.6, py + 13);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.32)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 75; i < 120; i++) {
      const px = ((this.particles[i * 3] + t * 0.10) % 1) * w;
      const py = ((this.particles[i * 3 + 1] + t * (0.92 + this.energy * 0.45)) % 1) * h;
      ctx.moveTo(px, py);
      ctx.lineTo(px - 5.2, py + 24);
    }
    ctx.stroke();
    ctx.restore();
  }

  _renderShibuya(ctx, w, h, horizonY, t) {
    // True 1-point perspective Tokyo Shibuya Scramble Crossing in heavy neon rain:
    // Curved QFRONT corner glass tower, receding perspective facades with physically inset trapezoidal
    // LED jumbotrons (exact shared vanishing lines), cantilevered Kanji blade signs, traffic gantry,
    // umbrella pedestrians crossing diagonal scramble crosswalks, taxis, and specular rain puddles.
    const panX = Math.sin(t * 0.18) * w * 0.008;
    const vpX = w * 0.50 + panX * 0.45;
    const vpY = horizonY - h * 0.02;

    // Bilinear projection helper inside any 4-corner perspective wall quad [tl, tr, br, bl]
    const bilerp = (q, u, v) => {
      const tx = q[0][0] + (q[1][0] - q[0][0]) * u;
      const ty = q[0][1] + (q[1][1] - q[0][1]) * u;
      const bx = q[3][0] + (q[2][0] - q[3][0]) * u;
      const by = q[3][1] + (q[2][1] - q[3][1]) * u;
      return [tx + (bx - tx) * v, ty + (by - ty) * v];
    };
    const subQuad = (q, u0, v0, u1, v1) => [
      bilerp(q, u0, v0), bilerp(q, u1, v0), bilerp(q, u1, v1), bilerp(q, u0, v1),
    ];
    const traceQuad = (q) => {
      ctx.beginPath();
      ctx.moveTo(q[0][0], q[0][1]);
      ctx.lineTo(q[1][0], q[1][1]);
      ctx.lineTo(q[2][0], q[2][1]);
      ctx.lineTo(q[3][0], q[3][1]);
      ctx.closePath();
    };

    // Draws a physically anchored LED Jumbotron strictly inset inside a parent perspective wall quad
    const drawMountedBillboard = (wallQuad, u0, v0, u1, v1, cfg) => {
      const q = subQuad(wallQuad, u0, v0, u1, v1);
      const frame = subQuad(wallQuad, u0 - 0.025, v0 - 0.015, u1 + 0.025, v1 + 0.015);
      const sp = this.bands[cfg.bOff % 32];
      const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) * 0.25;
      const cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) * 0.25;
      const span = Math.hypot(q[1][0] - q[0][0], q[2][1] - q[0][1]);

      // Ambient neon mist bloom radiating from the mounted screen
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const bl = ctx.createRadialGradient(cx, cy, span * 0.08, cx, cy, span * 0.95);
      bl.addColorStop(0, `rgba(${cfg.glowRgb}, ${(0.24 + sp * 0.20).toFixed(3)})`);
      bl.addColorStop(0.55, `rgba(${cfg.glowRgb}, ${(0.08 + sp * 0.08).toFixed(3)})`);
      bl.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = bl;
      ctx.beginPath();
      ctx.arc(cx, cy, span * 0.95, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Dark anodized steel mounting truss frame & recessed housing
      traceQuad(frame);
      ctx.fillStyle = '#070912';
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
      ctx.lineWidth = 1.25;
      ctx.stroke();

      // Clipped interior LED broadcast display drawn strictly in the exact quad's perspective coordinates
      ctx.save();
      traceQuad(q);
      ctx.clip();

      // Rich animated screen backdrop gradient
      const bg = ctx.createLinearGradient(q[0][0], q[0][1], q[2][0], q[2][1]);
      bg.addColorStop(0, cfg.colA);
      bg.addColorStop(0.55, cfg.colMid);
      bg.addColorStop(1, cfg.colB);
      ctx.fillStyle = bg;
      ctx.fillRect(
        Math.min(q[0][0], q[3][0]) - 2,
        Math.min(q[0][1], q[1][1]) - 2,
        Math.max(q[1][0], q[2][0]) - Math.min(q[0][0], q[3][0]) + 4,
        Math.max(q[2][1], q[3][1]) - Math.min(q[0][1], q[1][1]) + 4,
      );

      // Perspective top broadcast header bar inside billboard
      const hdr = subQuad(q, 0.0, 0.0, 1.0, 0.21);
      traceQuad(hdr);
      ctx.fillStyle = 'rgba(4, 7, 16, 0.56)';
      ctx.fill();

      // Animated diagonal graphic ribbon sweeping across screen
      const sweep = (t * 0.22 + cfg.bOff * 0.1) % 1;
      const rib = subQuad(q, Math.max(0, sweep - 0.25), 0.22, Math.min(1, sweep + 0.08), 0.62);
      traceQuad(rib);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.fill();

      // High-density perspective-mapped 12-band SMD LED equalizer bars
      const bars = 12;
      for (let k = 0; k < bars; k++) {
        const kv = 0.16 + this.bands[(cfg.bOff + k * 2) % 32] * 0.84;
        const bu0 = 0.05 + (k / bars) * 0.90;
        const bu1 = bu0 + (0.90 / bars) * 0.72;
        const segs = Math.max(2, Math.round(kv * 10));
        for (let g = 0; g < segs; g++) {
          const bv1 = 0.94 - (g / 10) * 0.64;
          const bv0 = bv1 - 0.048;
          const sq = subQuad(q, bu0, bv0, bu1, bv1);
          traceQuad(sq);
          ctx.fillStyle = g >= 8 ? '#fef08a' : g >= 5 ? '#ffffff' : cfg.barCol;
          ctx.globalAlpha = 0.72 + (g / 10) * 0.28;
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      // Glowing live audio waveform trace mapped inside the billboard plane
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i <= 16; i++) {
        const u = 0.04 + (i / 16) * 0.92;
        const wv = Math.sin(u * 12 + t * 4.5 + cfg.bOff) * (0.04 + sp * 0.09);
        const pt = bilerp(q, u, 0.38 + wv);
        if (i === 0) ctx.moveTo(pt[0], pt[1]); else ctx.lineTo(pt[0], pt[1]);
      }
      ctx.stroke();

      // Perspective-aligned Kanji broadcast headline & badge with measured exact fit (ZERO text overlap!)
      const pL = bilerp(q, 0.05, 0.115);
      const pR = bilerp(q, 0.95, 0.115);
      const pBotL = bilerp(q, 0.05, 0.92);
      const slopeAng = Math.atan2(pR[1] - pL[1], pR[0] - pL[0]);
      const quadH = Math.hypot(pBotL[0] - pL[0], pBotL[1] - pL[1]);
      const quadW = Math.hypot(pR[0] - pL[0], pR[1] - pL[1]);
      ctx.save();
      ctx.translate(pL[0], pL[1]);
      ctx.rotate(slopeAng);
      const badgeW = quadW * 0.27;
      const badgeX = quadW - badgeW;
      const headlineMaxW = badgeX - 6;
      const fontSize = fitFontToBox(ctx, cfg.kanji, Math.max(20, headlineMaxW), quadH * 0.135, '"Noto Sans JP", "Yu Gothic", sans-serif', 800, 8);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(cfg.kanji, 0, 0);

      // Crisp LIVE / 4K HD badge strictly positioned right of headline
      const badgeH = Math.max(10, fontSize * 0.92);
      ctx.fillStyle = '#e11d48';
      ctx.fillRect(badgeX, -badgeH * 0.5, badgeW, badgeH);
      ctx.fillStyle = '#ffffff';
      fitFontToBox(ctx, cfg.tag, badgeW * 0.84, badgeH * 0.72, 'monospace', 700, 6);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cfg.tag, badgeX + badgeW * 0.5, 0);
      ctx.restore();

      // Fine SMD LED perspective scanlines across the billboard surface
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.lineWidth = 0.85;
      for (let s = 1; s < 22; s++) {
        const vv = s / 22;
        const a = bilerp(q, 0, vv);
        const b = bilerp(q, 1, vv);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
      }

      // Diagonal glass screen specular reflection
      const sheen = subQuad(q, 0.0, 0.0, 0.42, 0.35);
      traceQuad(sheen);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.fill();
      ctx.restore();

      // Inner bright bevel hairline
      traceQuad(q);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    };

    // Helper: draw perspective architectural curtain-wall window grid strictly inside a quad
    const drawFacadeGrid = (q, cols, rows, seed, tintA, tintB, warmProb) => {
      for (let r = 0; r < rows; r++) {
        const v0 = 0.04 + (r / rows) * 0.92;
        const v1 = v0 + (0.92 / rows) * 0.62;
        for (let c = 0; c < cols; c++) {
          const u0 = 0.05 + (c / cols) * 0.90;
          const u1 = u0 + (0.90 / cols) * 0.72;
          const hsh = Math.sin((r * 37 + c * 19 + seed * 73) * 12.9898) * 43758.5453;
          const val = hsh - Math.floor(hsh);
          if (val < 0.44) continue;
          const wq = subQuad(q, u0, v0, u1, v1);
          traceQuad(wq);
          ctx.fillStyle = val > 0.86 ? tintA : val > 0.72 ? tintB : (val > warmProb ? 'rgba(255, 234, 188, 0.56)' : 'rgba(186, 230, 253, 0.28)');
          ctx.fill();
        }
      }
      // Subtle floor slab mullions in perspective
      ctx.strokeStyle = 'rgba(2, 4, 10, 0.58)';
      ctx.lineWidth = 1.0;
      for (let r = 1; r < rows; r += 2) {
        const vv = 0.04 + (r / rows) * 0.92;
        const a = bilerp(q, 0, vv);
        const b = bilerp(q, 1, vv);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
      }
    };

    // Helper: corridor-clamped vertical Tokyo neon Kanji blade sign (mathematically prevented from overlapping!)
    const drawBladeSign = (anchorX, topY, desiredW, desiredH, dir, clearanceEdgeX, maxBottomY, bgCol, glowRgb, chars) => {
      const box = computeBladeSignBox({
        anchorX, dir, topY, desiredW, desiredH, clearanceEdgeX, maxBottomY, bracketLen: 5, gapPad: 5,
      });
      if (!box.visible) return;
      const { x: sx, y: sy, w: signW, h: signH } = box;

      // Steel mounting brackets physically bolting sign to building corner
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(anchorX, sy + signH * 0.18); ctx.lineTo(dir > 0 ? sx : sx + signW, sy + signH * 0.18);
      ctx.moveTo(anchorX, sy + signH * 0.82); ctx.lineTo(dir > 0 ? sx : sx + signW, sy + signH * 0.82);
      ctx.stroke();

      // Soft neon mist halo
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const hg = ctx.createRadialGradient(sx + signW * 0.5, sy + signH * 0.5, 2, sx + signW * 0.5, sy + signH * 0.5, signH * 0.65);
      hg.addColorStop(0, `rgba(${glowRgb}, ${(0.24 + this.mid * 0.14).toFixed(3)})`);
      hg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = hg;
      ctx.fillRect(sx - signH * 0.5, sy - signH * 0.2, signW + signH, signH * 1.4);
      ctx.restore();

      // Sign cabinet + illuminated acrylic face
      ctx.fillStyle = '#090d18';
      ctx.fillRect(sx - 1.5, sy - 1.5, signW + 3, signH + 3);
      ctx.fillStyle = bgCol;
      ctx.fillRect(sx, sy, signW, signH);
      ctx.strokeStyle = `rgba(${glowRgb}, 0.92)`;
      ctx.lineWidth = 1.25;
      ctx.strokeRect(sx, sy, signW, signH);

      // Vertical Kanji glyphs fitted strictly inside cell width & height
      const step = signH / chars.length;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < chars.length; i++) {
        fitFontToBox(ctx, chars[i], signW * 0.80, step * 0.74, '"Noto Sans JP", "Yu Gothic", sans-serif', 800, 7);
        ctx.fillText(chars[i], sx + signW * 0.5, sy + step * (i + 0.52));
      }
    };

    // 1. Deep nocturnal rainy Tokyo sky + neon cloud-ceiling bounce
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY + 12);
    sky.addColorStop(0, '#040614');
    sky.addColorStop(0.42, '#11102a');
    sky.addColorStop(0.78, '#261438');
    sky.addColorStop(1, '#3c1b3e');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizonY + 12);

    // 2. Distant Tokyo / Shinjuku background skyline closing the canyon vanishing gap
    const farTowers = [
      [0.24, 0.08, 0.36, 11], [0.31, 0.075, 0.44, 12], [0.38, 0.085, 0.33, 13],
      [0.455, 0.09, 0.48, 14], [0.54, 0.08, 0.39, 15], [0.615, 0.085, 0.43, 16],
      [0.69, 0.08, 0.35, 17],
    ];
    for (let i = 0; i < farTowers.length; i++) {
      const [ux, uw, uh, sd] = farTowers[i];
      const tx = ux * w + panX * 0.25;
      const tw = uw * w;
      const th = h * uh;
      const ty = horizonY - th;
      const fq = [[tx, ty], [tx + tw, ty], [tx + tw, horizonY + 2], [tx, horizonY + 2]];
      traceQuad(fq);
      ctx.fillStyle = i % 2 === 0 ? '#0c0f22' : '#101228';
      ctx.fill();
      drawFacadeGrid(fq, 5, 14, sd, 'rgba(56,189,248,0.34)', 'rgba(244,63,94,0.30)', 0.62);
      // Aviation warning strobe on tallest central tower
      if (uh > 0.42) {
        const blink = 0.4 + 0.6 * Math.max(0, Math.sin(t * 2.6 + i * 1.4));
        ctx.fillStyle = `rgba(239, 68, 68, ${blink.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(tx + tw * 0.5, ty - 8, 2.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(148,163,184,0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(tx + tw * 0.5, ty);
        ctx.lineTo(tx + tw * 0.5, ty - 8);
        ctx.stroke();
      }
    }

    // Atmospheric rain mist glowing softly down the Shibuya canyon center
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const canyonGlow = ctx.createRadialGradient(vpX, vpY, 10, vpX, vpY, w * 0.40);
    canyonGlow.addColorStop(0, `rgba(244, 63, 94, ${(0.18 + this.bass * 0.14).toFixed(3)})`);
    canyonGlow.addColorStop(0.45, `rgba(56, 189, 248, ${(0.10 + this.mid * 0.10).toFixed(3)})`);
    canyonGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = canyonGlow;
    ctx.fillRect(0, 0, w, horizonY + 12);
    ctx.restore();

    // 3. Mid-ground perspective Shibuya commercial blocks with explicit alley gaps for cantilevered signs
    const lHeroCornerX = w * 0.242 + panX * 0.70;
    const rHeroCornerX = w * 0.758 + panX * 0.70;
    const lMidOuterX = w * 0.278 + panX * 0.55;
    const lMidCornerX = w * 0.308 + panX * 0.55;
    const lMidInnerX = w * 0.408 + panX * 0.40;
    const rMidInnerX = w * 0.592 + panX * 0.40;
    const rMidCornerX = w * 0.692 + panX * 0.55;
    const rMidOuterX = w * 0.722 + panX * 0.55;

    const lMidFront = [
      [lMidOuterX, h * 0.14],
      [lMidCornerX, h * 0.16],
      [lMidCornerX, horizonY + 2],
      [lMidOuterX, horizonY + 2],
    ];
    const lMidSide = [
      [lMidCornerX, h * 0.16],
      [lMidInnerX, h * 0.27],
      [lMidInnerX, horizonY + 2],
      [lMidCornerX, horizonY + 2],
    ];
    traceQuad(lMidFront); ctx.fillStyle = '#080b18'; ctx.fill();
    drawFacadeGrid(lMidFront, 4, 14, 21, 'rgba(244,63,94,0.48)', 'rgba(251,191,36,0.42)', 0.55);
    traceQuad(lMidSide); ctx.fillStyle = '#0a0d1d'; ctx.fill();
    drawFacadeGrid(lMidSide, 6, 12, 22, 'rgba(56,189,248,0.44)', 'rgba(236,72,153,0.42)', 0.58);

    // Inset mid-left LED jumbotron mounted cleanly INSIDE lMidSide wall!
    drawMountedBillboard(lMidSide, 0.08, 0.12, 0.90, 0.54, {
      colA: '#4c1d95', colMid: '#be185d', colB: '#0f172a',
      barCol: '#f472b6', glowRgb: '236, 72, 153', bOff: 16, kanji: '生放送', tag: 'LIVE',
    });

    const rMidFront = [
      [rMidCornerX, h * 0.12],
      [rMidOuterX, h * 0.10],
      [rMidOuterX, horizonY + 2],
      [rMidCornerX, horizonY + 2],
    ];
    const rMidSide = [
      [rMidInnerX, h * 0.25],
      [rMidCornerX, h * 0.12],
      [rMidCornerX, horizonY + 2],
      [rMidInnerX, horizonY + 2],
    ];
    traceQuad(rMidFront); ctx.fillStyle = '#080b18'; ctx.fill();
    drawFacadeGrid(rMidFront, 4, 15, 23, 'rgba(56,189,248,0.48)', 'rgba(168,85,247,0.42)', 0.55);
    traceQuad(rMidSide); ctx.fillStyle = '#0a0e20'; ctx.fill();
    drawFacadeGrid(rMidSide, 6, 12, 24, 'rgba(56,189,248,0.48)', 'rgba(251,191,36,0.40)', 0.56);

    // Inset mid-right LED jumbotron mounted cleanly INSIDE rMidSide wall!
    drawMountedBillboard(rMidSide, 0.10, 0.14, 0.92, 0.56, {
      colA: '#0c4a6e', colMid: '#0284c7', colB: '#1e1b4b',
      barCol: '#38bdf8', glowRgb: '56, 189, 248', bOff: 6, kanji: '渋谷音楽', tag: 'ON AIR',
    });

    // 4. Hero Foreground Left Building — Iconic Shibuya QFRONT / Tsutaya Corner Tower
    const lHeroFront = [
      [-10 + panX * 0.95, -8],
      [w * 0.105 + panX * 0.90, -8],
      [w * 0.105 + panX * 0.90, horizonY + 2],
      [-10 + panX * 0.95, horizonY + 2],
    ];
    const lHeroSide = [
      [w * 0.105 + panX * 0.90, -8],
      [lHeroCornerX, h * 0.10],
      [lHeroCornerX, horizonY + 2],
      [w * 0.105 + panX * 0.90, horizonY + 2],
    ];
    traceQuad(lHeroFront);
    ctx.fillStyle = '#060814';
    ctx.fill();
    drawFacadeGrid(lHeroFront, 5, 18, 31, 'rgba(251,191,36,0.48)', 'rgba(244,63,94,0.46)', 0.52);

    traceQuad(lHeroSide);
    const lSideG = ctx.createLinearGradient(w * 0.10, 0, lHeroCornerX, horizonY);
    lSideG.addColorStop(0, '#0a0e20');
    lSideG.addColorStop(1, '#11162b');
    ctx.fillStyle = lSideG;
    ctx.fill();
    drawFacadeGrid(lHeroSide, 7, 16, 32, 'rgba(56,189,248,0.42)', 'rgba(251,191,36,0.45)', 0.54);

    // Bright glass bookstore / cafe ground-floor atrium at bottom of QFRONT
    const lShop = subQuad(lHeroSide, 0.04, 0.78, 0.96, 0.97);
    traceQuad(lShop);
    const shopG1 = ctx.createLinearGradient(lShop[0][0], lShop[0][1], lShop[3][0], lShop[3][1]);
    shopG1.addColorStop(0, 'rgba(254, 240, 138, 0.75)');
    shopG1.addColorStop(1, 'rgba(249, 115, 22, 0.42)');
    ctx.fillStyle = shopG1;
    ctx.fill();
    ctx.strokeStyle = '#070912';
    ctx.lineWidth = 2;
    for (let m = 1; m <= 5; m++) {
      const topM = bilerp(lShop, m / 6, 0);
      const botM = bilerp(lShop, m / 6, 1);
      ctx.beginPath(); ctx.moveTo(topM[0], topM[1]); ctx.lineTo(botM[0], botM[1]); ctx.stroke();
    }

    // Hero Left QFRONT Giant Jumbotron — physically bolted INSIDE lHeroSide perspective plane!
    drawMountedBillboard(lHeroSide, 0.07, 0.16, 0.93, 0.56, {
      colA: '#9f1239', colMid: '#e11d48', colB: '#b45309',
      barCol: '#fb7185', glowRgb: '244, 63, 94', bOff: 0, kanji: '渋谷駅前', tag: '4K HD',
    });

    // Lower QFRONT horizontal LED ticker with exact measured text fitting (ZERO clipping!)
    const lTicker = subQuad(lHeroSide, 0.07, 0.61, 0.93, 0.71);
    traceQuad(lTicker);
    ctx.fillStyle = '#040814';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.save();
    traceQuad(lTicker);
    ctx.clip();
    const lTickGlow = subQuad(lTicker, 0.02, 0.14, 0.98, 0.86);
    traceQuad(lTickGlow);
    ctx.fillStyle = `rgba(14, 165, 233, ${(0.24 + this.mid * 0.22).toFixed(3)})`;
    ctx.fill();
    const ltL = bilerp(lTicker, 0.05, 0.53);
    const ltR = bilerp(lTicker, 0.95, 0.53);
    const ltBot = bilerp(lTicker, 0.05, 0.92);
    const ltAng = Math.atan2(ltR[1] - ltL[1], ltR[0] - ltL[0]);
    const ltW = Math.hypot(ltR[0] - ltL[0], ltR[1] - ltL[1]);
    const ltH = Math.hypot(ltBot[0] - ltL[0], ltBot[1] - ltL[1]) * 1.4;
    const ltText = '渋谷センター街 // SCRAMBLE';
    ctx.translate((ltL[0] + ltR[0]) * 0.5, (ltL[1] + ltR[1]) * 0.5);
    ctx.rotate(ltAng);
    ctx.fillStyle = '#e0f2fe';
    fitFontToBox(ctx, ltText, ltW * 0.90, ltH * 0.52, '"Noto Sans JP", monospace', 700, 7);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ltText, 0, 0);
    ctx.restore();

    // 5. Hero Foreground Right Building — Shibuya Center-Gai / 109 Commercial Tower
    const rHeroFront = [
      [w * 0.895 + panX * 0.90, -8],
      [w + 10 + panX * 0.95, -8],
      [w + 10 + panX * 0.95, horizonY + 2],
      [w * 0.895 + panX * 0.90, horizonY + 2],
    ];
    const rHeroSide = [
      [rHeroCornerX, h * 0.09],
      [w * 0.895 + panX * 0.90, -8],
      [w * 0.895 + panX * 0.90, horizonY + 2],
      [rHeroCornerX, horizonY + 2],
    ];
    traceQuad(rHeroFront);
    ctx.fillStyle = '#060814';
    ctx.fill();
    drawFacadeGrid(rHeroFront, 5, 18, 33, 'rgba(56,189,248,0.48)', 'rgba(168,85,247,0.46)', 0.54);

    traceQuad(rHeroSide);
    const rSideG = ctx.createLinearGradient(rHeroCornerX, 0, w * 0.90, horizonY);
    rSideG.addColorStop(0, '#0f142a');
    rSideG.addColorStop(1, '#080c1b');
    ctx.fillStyle = rSideG;
    ctx.fill();
    drawFacadeGrid(rHeroSide, 7, 16, 34, 'rgba(56,189,248,0.46)', 'rgba(244,63,94,0.40)', 0.55);

    // Bright ground-floor Tokyo arcade & convenience store glowing windows on right hero building
    const rShop = subQuad(rHeroSide, 0.04, 0.78, 0.96, 0.97);
    traceQuad(rShop);
    const shopG2 = ctx.createLinearGradient(rShop[0][0], rShop[0][1], rShop[3][0], rShop[3][1]);
    shopG2.addColorStop(0, 'rgba(186, 230, 253, 0.72)');
    shopG2.addColorStop(1, 'rgba(56, 189, 248, 0.36)');
    ctx.fillStyle = shopG2;
    ctx.fill();
    ctx.strokeStyle = '#070912';
    ctx.lineWidth = 2;
    for (let m = 1; m <= 5; m++) {
      const topM = bilerp(rShop, m / 6, 0);
      const botM = bilerp(rShop, m / 6, 1);
      ctx.beginPath(); ctx.moveTo(topM[0], topM[1]); ctx.lineTo(botM[0], botM[1]); ctx.stroke();
    }

    // Hero Right Giant LED Jumbotron — physically bolted INSIDE rHeroSide perspective plane!
    drawMountedBillboard(rHeroSide, 0.07, 0.14, 0.93, 0.55, {
      colA: '#1e3a8a', colMid: '#0284c7', colB: '#312e81',
      barCol: '#38bdf8', glowRgb: '56, 189, 248', bOff: 10, kanji: '東京夜景', tag: 'SHIBUYA',
    });

    // Lower right illuminated brand marquee strip with exact measured text fitting (ZERO clipping!)
    const rTicker = subQuad(rHeroSide, 0.07, 0.60, 0.93, 0.70);
    traceQuad(rTicker);
    ctx.fillStyle = '#050814';
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.78)';
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.save();
    traceQuad(rTicker);
    ctx.clip();
    const rTickGlow = subQuad(rTicker, 0.02, 0.14, 0.98, 0.86);
    traceQuad(rTickGlow);
    ctx.fillStyle = `rgba(245, 158, 11, ${(0.24 + this.bass * 0.22).toFixed(3)})`;
    ctx.fill();
    const rtL = bilerp(rTicker, 0.05, 0.53);
    const rtR = bilerp(rTicker, 0.95, 0.53);
    const rtBot = bilerp(rTicker, 0.05, 0.92);
    const rtAng = Math.atan2(rtR[1] - rtL[1], rtR[0] - rtL[0]);
    const rtW = Math.hypot(rtR[0] - rtL[0], rtR[1] - rtL[1]);
    const rtH = Math.hypot(rtBot[0] - rtL[0], rtBot[1] - rtL[1]) * 1.4;
    const rtText = 'SHIBUYA SOUND // 東京音楽';
    ctx.translate((rtL[0] + rtR[0]) * 0.5, (rtL[1] + rtR[1]) * 0.5);
    ctx.rotate(rtAng);
    ctx.fillStyle = '#fef3c7';
    fitFontToBox(ctx, rtText, rtW * 0.90, rtH * 0.52, '"Noto Sans JP", monospace', 700, 7);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(rtText, 0, 0);
    ctx.restore();

    // 6. Overhead Steel Shibuya Traffic Signal Gantry (computed first so blade signs stay strictly above it!)
    const gantryY = horizonY - h * 0.115;
    const signMaxBottomY = gantryY - 24;

    // 7. Corridor-Clamped Cantilevered Kanji Blade Signs (NEVER touch adjacent walls or gantry!)
    const sW = Math.max(16, Math.round(w * 0.017));
    drawBladeSign(lHeroCornerX, h * 0.20, sW, h * 0.24, 1, lMidOuterX, signMaxBottomY, '#9f1239', '244, 63, 94', ['渋', '谷', '音', '響']);
    drawBladeSign(rHeroCornerX, h * 0.19, sW, h * 0.25, -1, rMidOuterX, signMaxBottomY, '#0369a1', '56, 189, 248', ['東', '京', '放', '送']);
    drawBladeSign(lMidInnerX, h * 0.29, Math.max(13, sW * 0.78), h * 0.16, 1, vpX - w * 0.048, signMaxBottomY, '#b45309', '251, 191, 36', ['珈', '琲', '館']);
    drawBladeSign(rMidInnerX, h * 0.28, Math.max(13, sW * 0.78), h * 0.16, -1, vpX + w * 0.048, signMaxBottomY, '#6b21a8', '192, 132, 252', ['24', '時', '間']);

    // Render Gantry truss, sidewalk poles, centered route plaque & symmetrically spaced signal pods
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(lHeroCornerX, gantryY);
    ctx.lineTo(rHeroCornerX, gantryY);
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(lHeroCornerX + 2, gantryY - 8); ctx.lineTo(lHeroCornerX + 2, horizonY + 2);
    ctx.moveTo(rHeroCornerX - 2, gantryY - 8); ctx.lineTo(rHeroCornerX - 2, horizonY + 2);
    ctx.stroke();

    // Centered Japanese highway route plaque strictly aligned to canyon centerline vpX
    const plaqueW = Math.min(w * 0.086, (rMidInnerX - lMidInnerX) * 0.46);
    const plaqueH = 20;
    const plaqueX = vpX - plaqueW * 0.5;
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(plaqueX, gantryY - plaqueH * 0.55, plaqueW, plaqueH);
    ctx.strokeStyle = 'rgba(255,255,255,0.86)';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(plaqueX + 1.5, gantryY - plaqueH * 0.55 + 1.5, plaqueW - 3, plaqueH - 3);
    ctx.fillStyle = '#ffffff';
    fitFontToBox(ctx, '渋谷駅 246', plaqueW * 0.84, plaqueH * 0.62, '"Noto Sans JP", sans-serif', 700, 7);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('渋谷駅 246', vpX, gantryY - plaqueH * 0.05);

    // Symmetrically spaced horizontal Japanese traffic signal heads with guaranteed clearance from plaque
    const greenPhase = Math.sin(t * 0.45) > -0.2;
    const podOffset = Math.max(plaqueW * 0.5 + 34, w * 0.135);
    for (const gx of [vpX - podOffset, vpX + podOffset]) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(gx - 17, gantryY - 5.5, 34, 11);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(gx - 17, gantryY - 5.5, 34, 11);
      ctx.fillStyle = greenPhase ? '#22c55e' : '#14532d';
      ctx.beginPath(); ctx.arc(gx - 10, gantryY, 2.8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#422006';
      ctx.beginPath(); ctx.arc(gx, gantryY, 2.8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = greenPhase ? '#450a0a' : '#ef4444';
      ctx.beginPath(); ctx.arc(gx + 10, gantryY, 2.8, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const activeX = greenPhase ? gx - 10 : gx + 10;
      const tg = ctx.createRadialGradient(activeX, gantryY, 1, activeX, gantryY, 15);
      tg.addColorStop(0, greenPhase ? 'rgba(34, 197, 94, 0.76)' : 'rgba(239, 68, 68, 0.80)');
      tg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = tg;
      ctx.beginPath(); ctx.arc(activeX, gantryY, 15, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // 8. True 3D Pinhole Ground-Plane Shibuya Scramble Intersection (Curbs, Sidewalks, Asphalt, Crosswalks)
    const roadH = h - horizonY;
    const proj = createGroundProjector({ w, h, horizonY, vpX, camHeight: 4.3, zNear: 3.1, aspectStretch: 1.14 });

    // Base wet dark asphalt plane
    const roadG = ctx.createLinearGradient(0, horizonY, 0, h);
    roadG.addColorStop(0, '#101324');
    roadG.addColorStop(0.32, '#080a16');
    roadG.addColorStop(1, '#03050b');
    ctx.fillStyle = roadG;
    ctx.fillRect(0, horizonY, w, roadH);

    // Raised concrete curbs & tiled Shibuya pedestrian sidewalks framing left & right edges (gx <= -9.6m and >= +9.6m)
    const drawSidewalk = (side) => {
      const curbX = side * 9.6;
      const outerX = side * 24.0;
      const walkQuad = proj.projectQuad([
        [curbX, 55, 0.18], [outerX, 55, 0.18], [outerX, 3.0, 0.18], [curbX, 3.0, 0.18],
      ]);
      traceQuad(walkQuad);
      ctx.fillStyle = '#121626';
      ctx.fill();
      // Vertical granite curb face
      const curbFace = proj.projectQuad([
        [curbX, 55, 0.18], [curbX, 55, 0], [curbX, 3.0, 0], [curbX, 3.0, 0.18],
      ]);
      traceQuad(curbFace);
      ctx.fillStyle = '#1e2538';
      ctx.fill();
      // Subtle reflective curb top rim catching neon glow
      const pF = proj.project(curbX, 52, 0.18);
      const pN = proj.project(curbX, 3.1, 0.18);
      ctx.strokeStyle = side < 0 ? 'rgba(244, 63, 94, 0.42)' : 'rgba(56, 189, 248, 0.42)';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(pF.x, pF.y); ctx.lineTo(pN.x, pN.y); ctx.stroke();

      // Tactile yellow Japanese braille paving strip along sidewalk edge
      const brailleQuad = proj.projectQuad([
        [curbX + side * 0.45, 42, 0.19], [curbX + side * 0.85, 42, 0.19],
        [curbX + side * 0.85, 3.1, 0.19], [curbX + side * 0.45, 3.1, 0.19],
      ]);
      traceQuad(brailleQuad);
      ctx.fillStyle = 'rgba(234, 179, 8, 0.24)';
      ctx.fill();

      // Stainless-steel Shibuya pedestrian guardrails with real crosswalk curb-cut openings (open at gz 5.6..11.2 & 23.4..27.4)
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.44)';
      const drawRailSpan = (zStart, zEnd, posts) => {
        for (let p = 0; p < posts; p++) {
          const gz = zStart + (zEnd - zStart) * (p / Math.max(1, posts - 1));
          const b = proj.project(curbX + side * 0.22, gz, 0.18);
          const top = proj.project(curbX + side * 0.22, gz, 1.05);
          ctx.lineWidth = Math.max(1.0, b.scale * 0.055);
          ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(top.x, top.y); ctx.stroke();
        }
        const rFar = proj.project(curbX + side * 0.22, zEnd, 0.96);
        const rNear = proj.project(curbX + side * 0.22, zStart, 0.96);
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(rFar.x, rFar.y); ctx.lineTo(rNear.x, rNear.y); ctx.stroke();
      };
      drawRailSpan(3.3, 5.4, 2);
      drawRailSpan(11.4, 23.2, 4);
    };
    drawSidewalk(-1);
    drawSidewalk(1);

    // Subtle rain-slick lane dividers receding into distant avenue (beyond far crosswalk gz > 27m)
    for (const laneX of [-4.6, 0, 4.6]) {
      const pFar = proj.project(laneX, 58, 0);
      const pStop = proj.project(laneX, 27.5, 0);
      ctx.strokeStyle = laneX === 0 ? 'rgba(251, 191, 36, 0.26)' : 'rgba(226, 232, 240, 0.18)';
      ctx.lineWidth = laneX === 0 ? 1.6 : 1.0;
      ctx.beginPath(); ctx.moveTo(pFar.x, pFar.y); ctx.lineTo(pStop.x, pStop.y); ctx.stroke();
    }

    // Helper: draw world-space painted road zebra bars through the exact 3D projector with realistic wet fade
    const drawProjectedCrosswalk = (bars, baseAlpha) => {
      for (let i = 0; i < bars.length; i++) {
        const bar = bars[i];
        const avgZ = (bar[0][1] + bar[2][1]) * 0.5;
        const depthFade = Math.max(0.32, Math.min(1.0, 16 / avgZ));
        const q = proj.projectQuad(bar);
        traceQuad(q);
        const bg = ctx.createLinearGradient(q[0][0], q[0][1], q[3][0], q[3][1]);
        bg.addColorStop(0, `rgba(226, 232, 240, ${(baseAlpha * depthFade * 0.74).toFixed(3)})`);
        bg.addColorStop(0.5, `rgba(241, 245, 249, ${(baseAlpha * depthFade).toFixed(3)})`);
        bg.addColorStop(1, `rgba(203, 213, 225, ${(baseAlpha * depthFade * 0.80).toFixed(3)})`);
        ctx.fillStyle = bg;
        ctx.fill();
      }
    };

    // Crisp white transverse stop lines bounding the Shibuya scramble intersection box
    for (const stopZ of [11.6, 27.2]) {
      const stopQuad = proj.projectQuad([
        [-9.2, stopZ, 0], [9.2, stopZ, 0], [9.2, stopZ + 0.34, 0], [-9.2, stopZ + 0.34, 0],
      ]);
      traceQuad(stopQuad);
      ctx.fillStyle = stopZ < 15 ? 'rgba(226, 232, 240, 0.26)' : 'rgba(226, 232, 240, 0.20)';
      ctx.fill();
    }

    // 1) Near Foreground Straight Zebra Crosswalk (gz = 6.0m .. 9.6m across full avenue)
    const nearCrossing = buildCrosswalkBars({
      x0: -9.2, z0: 7.8, x1: 9.2, z1: 7.8, stripeDepth: 3.4, barWidth: 0.66, barPitch: 1.32, inset: 0.35,
    });
    drawProjectedCrosswalk(nearCrossing, 0.31 + this.energy * 0.05);

    // 2) Iconic Shibuya Diagonal Scramble Crosswalk (exact same 3D ground plane, gz = 12.6m .. 22.8m!)
    const diagCrossing = buildCrosswalkBars({
      x0: -8.0, z0: 13.0, x1: 8.0, z1: 22.2, stripeDepth: 2.75, barWidth: 0.62, barPitch: 1.24, inset: 0.45,
    });
    drawProjectedCrosswalk(diagCrossing, 0.28 + this.energy * 0.05);

    // 3) Far-side Avenue Crosswalk closing the intersection box (gz = 24.4m .. 26.6m)
    const farCrossing = buildCrosswalkBars({
      x0: -9.2, z0: 25.5, x1: 9.2, z1: 25.5, stripeDepth: 2.2, barWidth: 0.68, barPitch: 1.38, inset: 0.4,
    });
    drawProjectedCrosswalk(farCrossing, 0.22);

    // Soft feathered elliptical wet-asphalt reflection pools blending naturally over the wet road & crosswalks
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const reflPools = [
      { x: 0.17, rx: 0.19, ry: 0.60, rgb: '244, 63, 94', sp: this.bands[2] },
      { x: 0.34, rx: 0.16, ry: 0.48, rgb: '236, 72, 153', sp: this.bands[10] },
      { x: 0.50, rx: 0.20, ry: 0.44, rgb: '251, 191, 36', sp: this.bands[16] },
      { x: 0.66, rx: 0.16, ry: 0.48, rgb: '56, 189, 248', sp: this.bands[20] },
      { x: 0.83, rx: 0.19, ry: 0.60, rgb: '56, 189, 248', sp: this.bands[24] },
    ];
    for (let i = 0; i < reflPools.length; i++) {
      const rb = reflPools[i];
      const radX = w * rb.rx;
      const radY = roadH * (rb.ry + rb.sp * 0.26);
      ctx.save();
      ctx.translate(w * rb.x, horizonY + 4);
      ctx.scale(radX, radY);
      const rg = ctx.createRadialGradient(0, 0.12, 0.02, 0, 0.18, 1);
      rg.addColorStop(0, `rgba(${rb.rgb}, ${(0.22 + rb.sp * 0.16).toFixed(3)})`);
      rg.addColorStop(0.5, `rgba(${rb.rgb}, ${(0.07 + rb.sp * 0.06).toFixed(3)})`);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0.18, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // 9. World-Space Painter-Sorted Vehicles (strictly behind far stop line gz >= 29m) & Pedestrians on Crosswalks!
    const drawVehicle3D = (gx, gz, isRear, roofGlow) => {
      const p = proj.project(gx, gz, 0);
      const cw = p.scale * 1.95;
      const ch = p.scale * 1.25;
      const vx = p.x;
      const vy = p.y - ch * 0.45;

      // Wet headlamp / crimson taillight reflection streaks along asphalt
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const lightRgb = isRear ? '244, 63, 94' : '255, 246, 210';
      const streakH = Math.min(h - p.y, ch * 2.6);
      const stG = ctx.createLinearGradient(vx, p.y, vx, p.y + streakH);
      stG.addColorStop(0, `rgba(${lightRgb}, 0.50)`);
      stG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = stG;
      ctx.fillRect(vx - cw * 0.42, p.y, cw * 0.20, streakH);
      ctx.fillRect(vx + cw * 0.22, p.y, cw * 0.20, streakH);
      ctx.restore();

      // Car silhouette (lower body + glass cabin)
      ctx.fillStyle = '#060812';
      ctx.beginPath();
      ctx.moveTo(vx - cw * 0.50, p.y);
      ctx.lineTo(vx - cw * 0.46, vy - ch * 0.02);
      ctx.lineTo(vx - cw * 0.30, vy - ch * 0.52);
      ctx.lineTo(vx + cw * 0.30, vy - ch * 0.52);
      ctx.lineTo(vx + cw * 0.46, vy - ch * 0.02);
      ctx.lineTo(vx + cw * 0.50, p.y);
      ctx.closePath();
      ctx.fill();

      // Subtle rear/front windshield highlight
      ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.beginPath();
      ctx.moveTo(vx - cw * 0.26, vy - ch * 0.46);
      ctx.lineTo(vx + cw * 0.26, vy - ch * 0.46);
      ctx.lineTo(vx + cw * 0.36, vy - ch * 0.12);
      ctx.lineTo(vx - cw * 0.36, vy - ch * 0.12);
      ctx.closePath();
      ctx.fill();

      // Glowing Tokyo taxi rooftop lantern
      if (roofGlow) {
        ctx.fillStyle = '#fde047';
        ctx.fillRect(vx - cw * 0.07, vy - ch * 0.65, cw * 0.14, Math.max(2, ch * 0.14));
      }

      // Crisp twin headlights or crimson LED taillights
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const side of [-1, 1]) {
        const lx = vx + side * cw * 0.33;
        const ly = vy + ch * 0.16;
        const lr = Math.max(4, cw * 0.22) + this.bass * 3;
        const lg = ctx.createRadialGradient(lx, ly, 0.5, lx, ly, lr);
        lg.addColorStop(0, isRear ? 'rgba(255, 80, 100, 0.96)' : 'rgba(255, 252, 232, 0.96)');
        lg.addColorStop(0.42, `rgba(${lightRgb}, 0.42)`);
        lg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = lg;
        ctx.beginPath(); ctx.arc(lx, ly, lr, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    };

    const drawPedestrian3D = (ent) => {
      const pFoot = proj.project(ent.gx, ent.z, 0);
      const pTop = proj.project(ent.gx, ent.z, 1.78);
      const px = pFoot.x;
      const footY = pFoot.y;
      const ph = Math.max(14, footY - pTop.y);
      const umbR = ph * 0.43;
      const stride = Math.sin(t * 4.2 + ent.id * 2.1);
      const walkBob = Math.abs(stride) * Math.min(3.0, ph * 0.045);
      const headY = footY - ph + walkBob;
      const tilt = ent.dir * 0.13;

      // Soft tapered dark wet reflection beneath pedestrian feet
      const refG = ctx.createLinearGradient(px, footY, px, footY + ph * 0.42);
      refG.addColorStop(0, 'rgba(3, 5, 12, 0.55)');
      refG.addColorStop(1, 'rgba(3, 5, 12, 0)');
      ctx.fillStyle = refG;
      ctx.beginPath();
      ctx.ellipse(px, footY + ph * 0.16, ph * 0.14, ph * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();

      // Striding legs & tailored coat silhouette
      ctx.fillStyle = '#050710';
      ctx.strokeStyle = '#050710';
      ctx.lineWidth = Math.max(1.5, ph * 0.072);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px - ph * 0.04, footY - ph * 0.28);
      ctx.lineTo(px - ph * 0.055 - stride * ph * 0.075, footY);
      ctx.moveTo(px + ph * 0.04, footY - ph * 0.28);
      ctx.lineTo(px + ph * 0.055 + stride * ph * 0.075, footY);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(px - ph * 0.13, headY + ph * 0.30);
      ctx.quadraticCurveTo(px, headY + ph * 0.22, px + ph * 0.13, headY + ph * 0.30);
      ctx.lineTo(px + ph * 0.16, footY - ph * 0.20);
      ctx.lineTo(px - ph * 0.16, footY - ph * 0.20);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.arc(px, headY + ph * 0.21, ph * 0.076, 0, Math.PI * 2);
      ctx.fill();

      // Scalloped translucent Japanese clear vinyl / crimson / cyan umbrella canopy
      const ux = px + ent.dir * ph * 0.04;
      const uy = headY + ph * 0.12;
      ctx.save();
      ctx.translate(ux, uy);
      ctx.rotate(tilt);

      ctx.strokeStyle = 'rgba(203, 213, 225, 0.45)';
      ctx.lineWidth = Math.max(0.85, ph * 0.024);
      ctx.beginPath();
      ctx.moveTo(0, -umbR * 0.72);
      ctx.lineTo(0, ph * 0.22);
      ctx.stroke();

      const uGrad = ctx.createRadialGradient(0, -umbR * 0.32, umbR * 0.08, 0, 0, umbR);
      if (ent.id % 4 === 0 || ent.id % 4 === 2) {
        uGrad.addColorStop(0, 'rgba(241, 245, 249, 0.56)');
        uGrad.addColorStop(0.65, 'rgba(186, 230, 253, 0.34)');
        uGrad.addColorStop(1, 'rgba(148, 163, 184, 0.18)');
      } else if (ent.id % 4 === 1) {
        uGrad.addColorStop(0, 'rgba(251, 113, 133, 0.72)');
        uGrad.addColorStop(0.65, 'rgba(190, 18, 60, 0.58)');
        uGrad.addColorStop(1, 'rgba(76, 5, 25, 0.42)');
      } else {
        uGrad.addColorStop(0, 'rgba(125, 211, 252, 0.68)');
        uGrad.addColorStop(0.65, 'rgba(2, 132, 199, 0.52)');
        uGrad.addColorStop(1, 'rgba(12, 74, 110, 0.38)');
      }
      ctx.fillStyle = uGrad;
      ctx.beginPath();
      ctx.moveTo(-umbR, 0);
      ctx.quadraticCurveTo(-umbR * 0.82, -umbR * 0.62, 0, -umbR * 0.64);
      ctx.quadraticCurveTo(umbR * 0.82, -umbR * 0.62, umbR, 0);
      ctx.quadraticCurveTo(umbR * 0.72, -umbR * 0.14, umbR * 0.42, 0.5);
      ctx.quadraticCurveTo(umbR * 0.21, -umbR * 0.10, 0, 1.0);
      ctx.quadraticCurveTo(-umbR * 0.21, -umbR * 0.10, -umbR * 0.42, 0.5);
      ctx.quadraticCurveTo(-umbR * 0.72, -umbR * 0.14, -umbR, 0);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
      ctx.lineWidth = 0.75;
      for (const ribX of [-0.42, 0, 0.42]) {
        ctx.beginPath();
        ctx.moveTo(0, -umbR * 0.64);
        ctx.quadraticCurveTo(umbR * ribX * 1.1, -umbR * 0.32, umbR * ribX, 0.5);
        ctx.stroke();
      }
      ctx.strokeStyle = ent.id % 2 === 0 ? 'rgba(255, 224, 235, 0.78)' : 'rgba(186, 230, 253, 0.78)';
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(-umbR * 0.92, -umbR * 0.12);
      ctx.quadraticCurveTo(0, -umbR * 0.70, umbR * 0.92, -umbR * 0.12);
      ctx.stroke();
      ctx.restore();
    };

    // Assemble world entities & painter-sort strictly far-to-near by Z (vehicles behind stop line, pedestrians on crossings)
    const entities = [
      { kind: 'car', gx: -6.2, z: 31.0, isRear: false, roofGlow: true },
      { kind: 'car', gx: -2.2, z: 38.5, isRear: false, roofGlow: false },
      { kind: 'car', gx: 2.4, z: 33.5, isRear: true, roofGlow: true },
      { kind: 'car', gx: 6.4, z: 42.0, isRear: true, roofGlow: false },
    ];
    // 7 pedestrians walking straight across foreground zebra crossing (gz = 6.6..9.1m)
    for (let i = 0; i < 7; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      const gx = ((((i * 2.9 - 8.2) + t * 0.65 * dir + 9.2) % 18.4 + 18.4) % 18.4) - 9.2;
      const gz = 6.5 + (i % 4) * 0.85;
      entities.push({ kind: 'ped', id: i, gx, z: gz, dir });
    }
    // 6 pedestrians crossing the iconic diagonal scramble crosswalk (gz = 13.4..21.4m)
    for (let i = 0; i < 6; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      const u = (((i / 6 + 0.08 + t * 0.032 * dir) % 1) + 1) % 1;
      const gx = -7.6 + u * 15.2 + ((i % 3) - 1) * 0.55;
      const gz = 13.2 + u * 8.6;
      entities.push({ kind: 'ped', id: i + 7, gx, z: gz, dir });
    }
    const sorted = sortEntitiesBackToFront(entities);
    for (let i = 0; i < sorted.length; i++) {
      const ent = sorted[i];
      if (ent.kind === 'car') drawVehicle3D(ent.gx, ent.z, ent.isRear, ent.roofGlow);
      else drawPedestrian3D(ent);
    }

    // 10. Specular Rain-Impact Puddle Ripples on Foreground Wet Asphalt
    this._drawWaterRipples(ctx, w, h, horizonY, '#f43f5e', '#38bdf8', 30);
    ctx.save();
    for (let k = 0; k < 10; k++) {
      const ph = (t * 0.85 + k * 0.31) % 1;
      const rx = ((this.particles[(k * 11 + 5) % 300] * 0.86) + 0.07) * w;
      const ry = horizonY + roadH * (0.28 + this.particles[(k * 13 + 7) % 300] * 0.66);
      const radX = (4 + ph * 22);
      ctx.strokeStyle = `rgba(186, 230, 253, ${((1 - ph) * 0.30).toFixed(3)})`;
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.ellipse(rx, ry, radX, radX * 0.26, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    if (this.showEqLine) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      let ex0 = 0;
      let ey0 = horizonY + 2 + this.bands[0] * roadH * 0.06;
      ctx.moveTo(ex0, ey0);
      for (let i = 1; i < 32; i++) {
        const x = (i / 31) * w;
        const y = horizonY + 2 + this.bands[i] * roadH * 0.06;
        ctx.quadraticCurveTo(ex0, ey0, (ex0 + x) * 0.5, (ey0 + y) * 0.5);
        ex0 = x;
        ey0 = y;
      }
      ctx.lineTo(ex0, ey0);
      ctx.stroke();
      ctx.restore();
    }

    // 12. 3-Layer Wind-Slanted Tokyo Neon Rain (fine mist + mid neon-tinted + foreground streaks)
    ctx.save();
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.14)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let i = 0; i < 80; i++) {
      const px = ((this.particles[i * 3] + t * 0.025) % 1) * w;
      const py = ((this.particles[i * 3 + 1] + t * (0.55 + this.energy * 0.25)) % 1) * h;
      ctx.moveTo(px, py);
      ctx.lineTo(px - 2.0, py + 11);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(244, 180, 210, 0.24)';
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    for (let i = 80; i < 120; i++) {
      const px = ((this.particles[i * 3] + t * 0.045) % 1) * w;
      const py = ((this.particles[i * 3 + 1] + t * (0.82 + this.energy * 0.30)) % 1) * h;
      ctx.moveTo(px, py);
      ctx.lineTo(px - 3.4, py + 19);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(224, 242, 254, 0.36)';
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    for (let i = 0; i < 32; i++) {
      const px = ((this.particles[(i * 7 + 2) % 300] + t * 0.075) % 1) * w;
      const py = ((this.particles[(i * 7 + 3) % 300] + t * (1.18 + this.energy * 0.40)) % 1) * h;
      ctx.moveTo(px, py);
      ctx.lineTo(px - 5.2, py + 30);
    }
    ctx.stroke();
    ctx.restore();
  }

  _renderAurora(ctx, w, h, horizonY, t) {
    // 1. Deep Arctic Polar Night Sky + Faint Milky Way Band + Crisp Starfield
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY + 8);
    sky.addColorStop(0, '#01040b');
    sky.addColorStop(0.42, '#030f1e');
    sky.addColorStop(0.78, '#071f2e');
    sky.addColorStop(1, '#0d313d');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizonY + 8);

    // Subtle diagonal Arctic Milky Way dust haze
    ctx.save();
    ctx.translate(w * 0.52, horizonY * 0.38);
    ctx.rotate(-0.34);
    ctx.scale(w * 0.56, horizonY * 0.22);
    const mw = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
    mw.addColorStop(0, 'rgba(148, 197, 232, 0.085)');
    mw.addColorStop(0.55, 'rgba(99, 132, 184, 0.035)');
    mw.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = mw;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    this._drawStars(ctx, w, h, 0.94);

    // 2. Overscanned Continuous Silky Aurora Borealis Drapery (ZERO edge clipping or picket-fence gaps!)
    const drawAuroraRibbon = (layer, yBaseFrac, heightFrac, phaseOff, alphaScale, hueShift) => {
      const segs = 136;
      const dx = (w * 1.28) / segs;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      const pts = [];
      for (let i = 0; i <= segs; i++) {
        const uRaw = -0.14 + (i / segs) * 1.28; // overscan beyond viewport edges so tilted rays never clip!
        const uClamped = Math.max(0, Math.min(1, uRaw));
        const x = uRaw * w;
        const sp = this.bands[(Math.floor(uClamped * 30) + layer * 7) % 32];
        const fold = Math.sin(uRaw * 4.4 + t * (0.25 + layer * 0.06) + phaseOff) * h * 0.082
          + Math.sin(uRaw * 9.8 - t * 0.20 + phaseOff * 1.6) * h * 0.026
          + Math.cos(uRaw * 17.2 + t * 0.32 + layer) * h * 0.008;
        const baseY = horizonY * yBaseFrac + fold;
        const rayH = h * (heightFrac + sp * 0.13) * (0.72 + 0.28 * Math.sin(uClamped * Math.PI));
        const curtainFold = 0.44 + 0.56 * Math.pow(0.5 + 0.5 * Math.sin(uRaw * 13.0 + t * 0.72 + layer * 2.1 + Math.sin(uRaw * 4.5) * 1.7), 1.4);
        const tilt = (x - w * 0.5) * 0.075;
        pts.push({ x, baseY, topX: x - tilt, topY: baseY - rayH, rayH, sp, dens: curtainFold });
      }

      // Pass A: Continuous seamless luminous aurora silk veil polygon
      let minTopY = h;
      let maxBotY = 0;
      for (let i = 0; i <= segs; i++) {
        if (pts[i].topY < minTopY) minTopY = pts[i].topY;
        if (pts[i].baseY > maxBotY) maxBotY = pts[i].baseY;
      }
      const veilG = ctx.createLinearGradient(0, maxBotY + 12, 0, minTopY);
      veilG.addColorStop(0, 'rgba(16, 185, 129, 0)');
      veilG.addColorStop(0.14, `rgba(52, 245, 178, ${(0.22 * alphaScale).toFixed(3)})`);
      veilG.addColorStop(0.44, hueShift > 0
        ? `rgba(20, 212, 168, ${(0.15 * alphaScale).toFixed(3)})`
        : `rgba(56, 189, 248, ${(0.14 * alphaScale).toFixed(3)})`);
      veilG.addColorStop(0.80, `rgba(168, 85, 247, ${(0.10 * alphaScale).toFixed(3)})`);
      veilG.addColorStop(1, 'rgba(168, 85, 247, 0)');
      ctx.fillStyle = veilG;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].baseY + 8);
      for (let i = 1; i <= segs; i++) ctx.lineTo(pts[i].x, pts[i].baseY + 8);
      for (let i = segs; i >= 0; i--) ctx.lineTo(pts[i].topX, pts[i].topY);
      ctx.closePath();
      ctx.fill();

      // Pass B: Overlapping wide feathered vertical shimmer folds (width = dx * 3.6)
      for (let i = 0; i < segs; i++) {
        const p = pts[i];
        const a = p.dens * alphaScale * (0.30 + p.sp * 0.30);
        if (a < 0.015) continue;
        const g = ctx.createLinearGradient(p.x, p.baseY + 8, p.topX, p.topY);
        g.addColorStop(0, 'rgba(16, 185, 129, 0)');
        g.addColorStop(0.10, `rgba(74, 255, 184, ${Math.min(0.38, a * 0.74).toFixed(3)})`);
        g.addColorStop(0.34, `rgba(20, 232, 162, ${Math.min(0.25, a * 0.44).toFixed(3)})`);
        g.addColorStop(0.66, hueShift > 0
          ? `rgba(56, 189, 248, ${Math.min(0.16, a * 0.25).toFixed(3)})`
          : `rgba(139, 92, 246, ${Math.min(0.16, a * 0.25).toFixed(3)})`);
        g.addColorStop(0.88, `rgba(192, 68, 224, ${Math.min(0.10, a * 0.16).toFixed(3)})`);
        g.addColorStop(1, 'rgba(168, 85, 247, 0)');
        ctx.strokeStyle = g;
        ctx.lineWidth = Math.max(4.5, dx * 3.6);
        ctx.beginPath();
        ctx.moveTo(p.x, p.baseY + 6);
        ctx.lineTo(p.topX, p.topY);
        ctx.stroke();
      }

      // Pass C: Soft diffused lower 557.7nm oxygen emission glow along curtain bottom
      ctx.beginPath();
      for (let i = 0; i <= segs; i++) {
        const p = pts[i];
        if (i === 0) ctx.moveTo(p.x, p.baseY);
        else ctx.lineTo(p.x, p.baseY);
      }
      ctx.strokeStyle = `rgba(110, 255, 200, ${(0.16 * alphaScale + this.bass * 0.08).toFixed(3)})`;
      ctx.lineWidth = 8.0;
      ctx.stroke();
      ctx.restore();
    };
    drawAuroraRibbon(2, 0.35, 0.28, 2.6, 0.54, 0);
    drawAuroraRibbon(1, 0.47, 0.31, 0.8, 0.70, 1);
    drawAuroraRibbon(0, 0.58, 0.33, 4.1, 0.86, 1);

    // 3. Multi-Vertex Sculpted Jagged Lofoten Alpine Massif (Organic Snow-Capped Ridges — ZERO straight beam wedges!)
    const buildAlpineRidge = (anchors, roughness, seed) => {
      const out = [];
      for (let i = 0; i < anchors.length - 1; i++) {
        const [x0, y0] = anchors[i];
        const [x1, y1] = anchors[i + 1];
        const steps = 6;
        for (let s = 0; s < steps; s++) {
          const u = s / steps;
          const x = x0 + (x1 - x0) * u;
          const base = y0 + (y1 - y0) * u;
          const jitter = s === 0 ? 0 : (
            Math.sin((i * 17 + s * 7 + seed * 31) * 2.3) * 0.55
            + Math.cos((i * 11 + s * 13 + seed * 19) * 3.7) * 0.45
          ) * roughness * Math.sin(u * Math.PI);
          out.push([x, Math.max(0.015, base + jitter)]);
        }
      }
      out.push(anchors[anchors.length - 1]);
      return out;
    };

    const drawSculptedAlpine = (anchors, roughness, seed, topCol, botCol, snowAlpha, rimAlpha) => {
      const pts = buildAlpineRidge(anchors, roughness, seed);
      const mGrad = ctx.createLinearGradient(0, horizonY - h * 0.36, 0, horizonY + 4);
      mGrad.addColorStop(0, topCol);
      mGrad.addColorStop(1, botCol);
      ctx.fillStyle = mGrad;
      ctx.beginPath();
      ctx.moveTo(0, horizonY + 2);
      for (let i = 0; i < pts.length; i++) {
        ctx.lineTo(pts[i][0] * w, horizonY - pts[i][1] * h);
      }
      ctx.lineTo(w, horizonY + 2);
      ctx.closePath();
      ctx.fill();

      // Natural elevation-based alpine snow mantle & aurora-lit rocky faces strictly clipped to the real ridge!
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, horizonY + 2);
      for (let i = 0; i < pts.length; i++) ctx.lineTo(pts[i][0] * w, horizonY - pts[i][1] * h);
      ctx.lineTo(w, horizonY + 2);
      ctx.closePath();
      ctx.clip();

      // Soft aurora-tinted snow blanket clinging to upper slopes (follows the exact craggy contour)
      const snowLineGrad = ctx.createLinearGradient(0, horizonY - h * 0.34, 0, horizonY - h * 0.08);
      snowLineGrad.addColorStop(0, `rgba(209, 250, 229, ${(snowAlpha * 0.52).toFixed(3)})`);
      snowLineGrad.addColorStop(0.55, `rgba(110, 231, 183, ${(snowAlpha * 0.16).toFixed(3)})`);
      snowLineGrad.addColorStop(1, 'rgba(6, 20, 32, 0)');
      ctx.fillStyle = snowLineGrad;
      ctx.beginPath();
      ctx.moveTo(0, horizonY - pts[0][1] * h);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i][0] * w, horizonY - pts[i][1] * h);
      }
      for (let i = pts.length - 1; i >= 0; i--) {
        const drop = (0.045 + 0.055 * Math.abs(Math.sin(i * 0.9 + seed))) * h;
        ctx.lineTo(pts[i][0] * w, horizonY - pts[i][1] * h + drop);
      }
      ctx.closePath();
      ctx.fill();

      // Right-facing deep shadow ridge facets strictly descending from local peak vertices
      ctx.fillStyle = 'rgba(2, 6, 14, 0.42)';
      for (let i = 2; i < pts.length - 2; i++) {
        const py = pts[i][1];
        if (py > pts[i - 1][1] && py > pts[i + 1][1] && py > 0.13) {
          const px = pts[i][0] * w;
          const topY = horizonY - py * h;
          const rx = pts[Math.min(pts.length - 1, i + 5)][0] * w;
          const ry = horizonY - pts[Math.min(pts.length - 1, i + 5)][1] * h;
          ctx.beginPath();
          ctx.moveTo(px, topY);
          ctx.lineTo(rx, ry);
          ctx.lineTo(rx + w * 0.04, horizonY + 2);
          ctx.lineTo(px + w * 0.015, horizonY + 2);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.restore();

      // Crisp aurora-moonlit backlit contour tracing the EXACT craggy fractal ridge (zero floating lines!)
      ctx.strokeStyle = `rgba(167, 243, 208, ${rimAlpha.toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const sx = pts[i][0] * w;
        const sy = horizonY - pts[i][1] * h;
        if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      return pts;
    };

    // Distant misty Lofoten mountain wall
    drawSculptedAlpine(
      [[0, 0.09], [0.10, 0.21], [0.18, 0.14], [0.29, 0.26], [0.40, 0.14], [0.52, 0.25], [0.64, 0.13], [0.76, 0.23], [0.89, 0.17], [1, 0.11]],
      0.022, 1, '#0d2638', '#071724', 0.45, 0.16,
    );
    // Soft low Arctic fjord mist separating distant & foreground ranges
    const valMist = ctx.createLinearGradient(0, horizonY - h * 0.14, 0, horizonY + 4);
    valMist.addColorStop(0, 'rgba(52, 211, 153, 0)');
    valMist.addColorStop(0.75, 'rgba(45, 212, 191, 0.09)');
    valMist.addColorStop(1, 'rgba(12, 34, 46, 0.40)');
    ctx.fillStyle = valMist;
    ctx.fillRect(0, horizonY - h * 0.14, w, h * 0.14 + 4);

    // Foreground Reine / Olstinden craggy granite massif (save exact ridge points for mirror reflection!)
    const fgRidge = drawSculptedAlpine(
      [[0, 0.14], [0.06, 0.23], [0.12, 0.16], [0.21, 0.32], [0.29, 0.15], [0.38, 0.09], [0.48, 0.04], [0.59, 0.05], [0.69, 0.17], [0.78, 0.30], [0.86, 0.17], [0.94, 0.24], [1, 0.12]],
      0.024, 2, '#091b2a', '#030b14', 0.80, 0.26,
    );

    // 4. Mirror-Still Glacial Fjord Reflecting the Exact Craggy Peaks & Aurora
    const fjordH = h - horizonY;
    const fjord = ctx.createLinearGradient(0, horizonY, 0, h);
    fjord.addColorStop(0, '#061f29');
    fjord.addColorStop(0.32, '#041622');
    fjord.addColorStop(0.72, '#020c16');
    fjord.addColorStop(1, '#01050c');
    ctx.fillStyle = fjord;
    ctx.fillRect(0, horizonY, w, fjordH);

    // Smooth soft feathered aurora glow pools shimmering across the calm water
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const waterPools = [
      { x: 0.22, rx: 0.24, ry: 0.62, rgb: '34, 245, 168', sp: this.bands[5] },
      { x: 0.46, rx: 0.30, ry: 0.72, rgb: '20, 232, 162', sp: this.bands[12] },
      { x: 0.68, rx: 0.26, ry: 0.64, rgb: '56, 189, 248', sp: this.bands[20] },
      { x: 0.85, rx: 0.20, ry: 0.48, rgb: '139, 92, 246', sp: this.bands[26] },
    ];
    for (let i = 0; i < waterPools.length; i++) {
      const wp = waterPools[i];
      const radX = w * wp.rx;
      const radY = fjordH * (wp.ry + wp.sp * 0.24);
      ctx.save();
      ctx.translate(wp.x * w + Math.sin(t * 0.4 + i) * 14, horizonY + 4);
      ctx.scale(radX, radY);
      const wg = ctx.createRadialGradient(0, 0.14, 0.02, 0, 0.20, 1);
      wg.addColorStop(0, `rgba(${wp.rgb}, ${(0.22 + wp.sp * 0.14).toFixed(3)})`);
      wg.addColorStop(0.55, `rgba(${wp.rgb}, ${(0.08 + wp.sp * 0.06).toFixed(3)})`);
      wg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.arc(0, 0.20, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // True vertex-for-vertex mirrored mountain reflection derived directly from fgRidge (with subtle wave sway!)
    const reflG = ctx.createLinearGradient(0, horizonY, 0, horizonY + fjordH * 0.75);
    reflG.addColorStop(0, 'rgba(2, 9, 17, 0.66)');
    reflG.addColorStop(0.75, 'rgba(2, 9, 17, 0.32)');
    reflG.addColorStop(1, 'rgba(2, 9, 17, 0)');
    ctx.fillStyle = reflG;
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    for (let i = 0; i < fgRidge.length; i++) {
      const rx = fgRidge[i][0] * w + Math.sin(t * 1.4 + i * 0.6) * 1.5;
      const ry = horizonY + fgRidge[i][1] * h * 0.56;
      ctx.lineTo(rx, ry);
    }
    ctx.lineTo(w, horizonY);
    ctx.closePath();
    ctx.fill();

    // 5. Snowy Rocky Headland & Traditional Red-Timber Norwegian Rorbu Fishing Village on Pilings
    // Snowy shore spit jutting in from left-mid & right-mid
    ctx.fillStyle = '#06111c';
    ctx.beginPath();
    ctx.moveTo(w * 0.06, horizonY + 5);
    ctx.quadraticCurveTo(w * 0.20, horizonY - 9, w * 0.36, horizonY + 3);
    ctx.lineTo(w * 0.36, horizonY + 9);
    ctx.lineTo(w * 0.06, horizonY + 9);
    ctx.closePath();
    ctx.fill();
    // Snow blanket catching green aurora moonlight
    ctx.fillStyle = 'rgba(186, 236, 230, 0.34)';
    ctx.beginPath();
    ctx.moveTo(w * 0.08, horizonY + 2);
    ctx.quadraticCurveTo(w * 0.20, horizonY - 9, w * 0.34, horizonY + 1);
    ctx.quadraticCurveTo(w * 0.20, horizonY - 3, w * 0.08, horizonY + 2);
    ctx.fill();

    // Detailed Rorbu fishermen cabins on wooden pier pilings with pitched snow roofs & multi-pane windows
    const cabins = [
      { x: w * 0.14, cw: 30, ch: 18, roof: 11 },
      { x: w * 0.19, cw: 36, ch: 21, roof: 13 },
      { x: w * 0.245, cw: 28, ch: 17, roof: 10 },
      { x: w * 0.295, cw: 32, ch: 19, roof: 12 },
      { x: w * 0.72, cw: 34, ch: 20, roof: 12 },
      { x: w * 0.775, cw: 29, ch: 17, roof: 11 },
    ];
    for (let c = 0; c < cabins.length; c++) {
      const cb = cabins[c];
      const baseY = horizonY + 3;
      // Wooden dock pilings extending down into fjord water
      ctx.fillStyle = '#070b12';
      for (let p = 0; p < 4; p++) {
        ctx.fillRect(cb.x - cb.cw * 0.44 + p * (cb.cw * 0.29), baseY, 2.2, 8);
      }
      // Deep Nordic Falu-red timber cabin walls (muted under Arctic night)
      ctx.fillStyle = c % 2 === 0 ? '#3f1318' : '#4a181c';
      ctx.fillRect(cb.x - cb.cw * 0.5, baseY - cb.ch, cb.cw, cb.ch);
      // Crisp white timber corner & eaves trim
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(cb.x - cb.cw * 0.5, baseY - cb.ch, cb.cw, cb.ch);
      // Pitched gable roof with thick white snow cap catching aurora green
      ctx.fillStyle = '#0d1926';
      ctx.beginPath();
      ctx.moveTo(cb.x - cb.cw * 0.58, baseY - cb.ch + 1);
      ctx.lineTo(cb.x, baseY - cb.ch - cb.roof);
      ctx.lineTo(cb.x + cb.cw * 0.58, baseY - cb.ch + 1);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(210, 248, 236, 0.72)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cb.x - cb.cw * 0.56, baseY - cb.ch);
      ctx.lineTo(cb.x, baseY - cb.ch - cb.roof);
      ctx.lineTo(cb.x + cb.cw * 0.56, baseY - cb.ch);
      ctx.stroke();

      // Warm glowing multi-pane tungsten cabin windows + soft amber spill
      const winY = baseY - cb.ch * 0.64;
      for (const ox of [-cb.cw * 0.22, cb.cw * 0.16]) {
        const wx = cb.x + ox;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const wg = ctx.createRadialGradient(wx + 3, winY + 3, 0.5, wx + 3, winY + 3, 18);
        wg.addColorStop(0, 'rgba(254, 240, 138, 0.82)');
        wg.addColorStop(0.45, 'rgba(245, 158, 11, 0.26)');
        wg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = wg;
        ctx.beginPath(); ctx.arc(wx + 3, winY + 3, 18, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(wx, winY, 6, 6);
        // Tiny window muntin cross
        ctx.fillStyle = '#3f1318';
        ctx.fillRect(wx + 2.6, winY, 0.8, 6);
        ctx.fillRect(wx, winY + 2.6, 6, 0.8);
      }

      // Shimmering rippled golden window reflection column down the fjord
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let r = 0; r < 14; r++) {
        const u = (r + 0.5) / 14;
        const ry = horizonY + 9 + Math.pow(u, 1.38) * fjordH * 0.65;
        const rw = (8 + u * 16) * (0.65 + 0.35 * Math.sin(t * 2.0 + r * 1.1 + c));
        const sway = Math.sin(t * 2.2 + r * 0.9 + c * 1.7) * (1.5 + u * 5.5);
        ctx.fillStyle = `rgba(251, 191, 36, ${(0.34 * (1 - u * 0.82)).toFixed(3)})`;
        ctx.fillRect(cb.x + sway - rw * 0.5, ry, rw, 1.5);
      }
      ctx.restore();
    }

    // Small moored wooden Lofoten fishing boat with warm mast lantern drifting gently in the foreground fjord
    const boatX = w * 0.44 + Math.sin(t * 0.5) * 3;
    const boatY = horizonY + fjordH * 0.24 + Math.cos(t * 0.9) * 1.2;
    ctx.fillStyle = '#070c14';
    ctx.beginPath();
    ctx.moveTo(boatX - 24, boatY);
    ctx.lineTo(boatX - 18, boatY + 7);
    ctx.lineTo(boatX + 18, boatY + 7);
    ctx.lineTo(boatX + 26, boatY - 2);
    ctx.closePath();
    ctx.fill();
    // Cabin & mast
    ctx.fillRect(boatX - 8, boatY - 8, 12, 8);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(boatX + 6, boatY); ctx.lineTo(boatX + 6, boatY - 20); ctx.stroke();
    // Warm boat lantern
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const blg = ctx.createRadialGradient(boatX + 6, boatY - 19, 0.5, boatX + 6, boatY - 19, 14);
    blg.addColorStop(0, 'rgba(254, 240, 138, 0.95)');
    blg.addColorStop(0.5, 'rgba(251, 191, 36, 0.28)');
    blg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = blg;
    ctx.beginPath(); ctx.arc(boatX + 6, boatY - 19, 14, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // Subtle wind-rippled fjord specular lines & dark snow-dusted shore rocks in foreground corners
    this._drawWaterRipples(ctx, w, h, horizonY, '#22f5a8', '#38bdf8', 38);
    ctx.fillStyle = '#040a12';
    ctx.beginPath();
    ctx.moveTo(0, h); ctx.lineTo(0, h * 0.88); ctx.quadraticCurveTo(w * 0.08, h * 0.91, w * 0.16, h); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(w, h); ctx.lineTo(w, h * 0.87); ctx.quadraticCurveTo(w * 0.91, h * 0.92, w * 0.83, h); ctx.closePath(); ctx.fill();

    if (this.showEqLine) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(34, 245, 168, 0.30)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      let ax0 = 0;
      let ay0 = horizonY + 4 + this.bands[0] * fjordH * 0.16;
      ctx.moveTo(ax0, ay0);
      for (let i = 1; i < 32; i++) {
        const x = (i / 31) * w;
        const y = horizonY + 4 + this.bands[i] * fjordH * 0.16;
        ctx.quadraticCurveTo(ax0, ay0, (ax0 + x) * 0.5, (ay0 + y) * 0.5);
        ax0 = x;
        ay0 = y;
      }
      ctx.lineTo(ax0, ay0);
      ctx.stroke();
      ctx.restore();
    }
  }

  _renderSahara(ctx, w, h, horizonY, t) {
    // Sculpted Erg Chebbi Sahara Star-Dunes at Golden Dusk — Belt of Venus Sky, Crescent Moon,
    // True Faceted Windward/Slip-Face Dune Geometry, Tuareg Camel Caravan & Backlit Crest Spindrift
    const panX = Math.sin(t * 0.16) * w * 0.010;
    const panY = Math.cos(t * 0.12) * h * 0.004;

    // 1. Deep Saharan twilight zenith fading through rose-violet Belt of Venus to molten apricot horizon
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.56);
    sky.addColorStop(0, '#0a091b');
    sky.addColorStop(0.24, '#241536');
    sky.addColorStop(0.46, '#64263b');
    sky.addColorStop(0.70, '#c04b24');
    sky.addColorStop(0.88, '#eb8c36');
    sky.addColorStop(1, '#fbd07b');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h * 0.60);

    // Subtle twilight desert stars + crisp waxing crescent moon in upper-left dusk sky
    this._drawStars(ctx, w, h * 0.34, 0.28 + this.high * 0.18);
    const moonX = w * 0.16 - panX * 0.25;
    const moonY = h * 0.15;
    ctx.save();
    ctx.fillStyle = 'rgba(255, 247, 224, 0.88)';
    ctx.beginPath(); ctx.arc(moonX, moonY, 9.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#18102b';
    ctx.beginPath(); ctx.arc(moonX + 3.6, moonY - 2.2, 8.8, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // Low molten Saharan sun descending on right horizon with atmospheric forward scatter
    const sunX = w * 0.84 + panX * 0.45;
    const sunY = h * 0.30 + panY * 0.45;
    const sunR = Math.min(w, h) * (0.044 + this.bass * 0.005);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const sunG = ctx.createRadialGradient(sunX, sunY, sunR * 0.08, sunX, sunY, sunR * 5.2);
    sunG.addColorStop(0, '#fffef4');
    sunG.addColorStop(0.16, 'rgba(255, 232, 162, 0.92)');
    sunG.addColorStop(0.42, 'rgba(244, 136, 46, 0.36)');
    sunG.addColorStop(0.75, 'rgba(217, 84, 34, 0.10)');
    sunG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sunG;
    ctx.beginPath(); ctx.arc(sunX, sunY, sunR * 5.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // 2. Five Sculpted Erg Chebbi Star-Dune Ridges with Real Faceted Sunlit vs Shadow Slip-Faces
    // Each dune is evaluated as a smooth S-curve razor ridge; slopes facing the right-hand sun glow amber,
    // while steep left-facing slip faces drop cleanly into deep violet-sienna desert shadow!
    const evalDuneY = (dn, u, ox, oy) => {
      const k = u * Math.PI * 2 * dn.freq + dn.phase + ox * 0.0018;
      // Asymmetric sawtooth-like star-dune crest (gentler windward rise, sharper leeward crest)
      const shape = Math.sin(k) * 0.62 + Math.sin(k * 2.0 + 0.55) * 0.22 + Math.cos(k * 0.5 + dn.phase) * 0.24;
      return h * (dn.yBase + shape * dn.amp) + oy;
    };

    const dunes = [
      { yBase: 0.40, amp: 0.036, freq: 1.9, phase: 0.5, par: 0.14, litA: '#e49246', litB: '#b95b26', shadeA: '#54232c', shadeB: '#2b1019', rim: '#ffe09c' },
      { yBase: 0.48, amp: 0.048, freq: 1.65, phase: 2.1, par: 0.28, litA: '#d97a30', litB: '#9e441c', shadeA: '#421922', shadeB: '#200b14', rim: '#ffd17f' },
      { yBase: 0.58, amp: 0.062, freq: 1.4, phase: 3.8, par: 0.46, litA: '#c66022', litB: '#853214', shadeA: '#321119', shadeB: '#16070d', rim: '#ffbe62' },
      { yBase: 0.71, amp: 0.076, freq: 1.18, phase: 5.2, par: 0.68, litA: '#a84718', litB: '#66220e', shadeA: '#240b12', shadeB: '#100408', rim: '#f5a349' },
      { yBase: 0.85, amp: 0.090, freq: 1.0, phase: 1.1, par: 0.96, litA: '#853210', litB: '#491509', shadeA: '#17060b', shadeB: '#090205', rim: '#dc8535' },
    ];

    const ridgeSamples = [];
    for (let d = 0; d < dunes.length; d++) {
      const dn = dunes[d];
      const ox = panX * dn.par;
      const oy = panY * dn.par;
      const steps = 96;
      const pts = [];
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        pts.push([u * w, evalDuneY(dn, u, ox, oy)]);
      }
      ridgeSamples.push(pts);

      // Fill base dune volume with warm windward sunlit gradient
      const lg = ctx.createLinearGradient(w * 0.85, h * (dn.yBase - dn.amp), w * 0.15, h * (dn.yBase + 0.26));
      lg.addColorStop(0, dn.litA);
      lg.addColorStop(0.55, dn.litB);
      lg.addColorStop(1, dn.shadeB);
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // True S-curve Erg Chebbi slip-face shadow facets sweeping smoothly down-left from every crest summit
      for (let i = 2; i < pts.length - 2; i++) {
        if (pts[i][1] <= pts[i - 1][1] && pts[i][1] <= pts[i + 1][1]) {
          // Trace left slope down to next trough
          let tIdx = i;
          while (tIdx > 0 && pts[tIdx - 1][1] >= pts[tIdx][1]) tIdx--;
          const peakX = pts[i][0], peakY = pts[i][1];
          const trX = pts[tIdx][0], trY = pts[tIdx][1];
          const dropY = h * (dn.yBase + dn.amp * 2.35 + 0.10);
          const shG = ctx.createLinearGradient(peakX, peakY, trX, dropY);
          shG.addColorStop(0, dn.shadeA);
          shG.addColorStop(0.68, dn.shadeB);
          shG.addColorStop(1, 'rgba(12, 4, 8, 0.92)');
          ctx.fillStyle = shG;
          ctx.beginPath();
          ctx.moveTo(peakX, peakY);
          for (let k = i - 1; k >= tIdx; k--) ctx.lineTo(pts[k][0], pts[k][1]);
          ctx.lineTo(trX - w * 0.04, dropY);
          // Smooth S-curve razor dividing line descending from summit down-left
          ctx.bezierCurveTo(
            peakX - w * 0.06, dropY * 0.72 + peakY * 0.28,
            peakX + w * 0.012, peakY + (dropY - peakY) * 0.32,
            peakX, peakY,
          );
          ctx.closePath();
          ctx.fill();

          // Sharp sunlit gold razor-edge highlight running down the summit S-curve ridge!
          ctx.strokeStyle = dn.rim;
          ctx.globalAlpha = 0.48 + d * 0.07;
          ctx.lineWidth = 1.0 + d * 0.25;
          ctx.beginPath();
          ctx.moveTo(peakX, peakY);
          ctx.bezierCurveTo(
            peakX + w * 0.012, peakY + (dropY - peakY) * 0.32,
            peakX - w * 0.06, dropY * 0.72 + peakY * 0.28,
            trX - w * 0.04, dropY,
          );
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }

      // Delicate wind-carved sand micro-ripples across the sunlit windward foreground slopes
      if (d >= 2) {
        ctx.strokeStyle = `rgba(255, 214, 140, ${(0.055 + d * 0.015).toFixed(3)})`;
        ctx.lineWidth = 0.85;
        for (let r = 0; r < 8; r++) {
          const offY = 16 + r * (10 + d * 3);
          ctx.beginPath();
          for (let i = 0; i <= steps; i += 2) {
            const x = pts[i][0];
            const y = pts[i][1] + offY + Math.sin(i * 0.85 + r * 1.9 + d) * 2.4;
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }

      // Luminous golden-apricot crest rim highlight along the horizon ridge
      ctx.strokeStyle = dn.rim;
      ctx.globalAlpha = 0.46 + d * 0.06 + this.bass * 0.10;
      ctx.lineWidth = 1.0 + d * 0.32;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
        else ctx.lineTo(pts[i][0], pts[i][1]);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;

      // 3. Silhouetted Tuareg Camel Caravan cresting the 3rd golden dune ridge!
      if (d === 2) {
        const leadU = 0.36 + Math.sin(t * 0.04) * 0.015;
        const drawCamel = (uPos, scale) => {
          const idx = Math.min(steps - 1, Math.max(1, Math.round(uPos * steps)));
          const cx = pts[idx][0];
          const cy = pts[idx][1];
          const slope = Math.atan2(pts[idx + 1][1] - pts[idx - 1][1], pts[idx + 1][0] - pts[idx - 1][0]);
          const walk = Math.sin(t * 3.4 + uPos * 40) * 1.8 * scale;
          ctx.save();
          ctx.translate(cx, cy + 1);
          ctx.rotate(slope * 0.65);
          ctx.fillStyle = '#14060b';
          // Elongated twilight shadow cast down-left across the dune
          ctx.fillStyle = 'rgba(20, 6, 12, 0.38)';
          ctx.beginPath();
          ctx.ellipse(-10 * scale, 2 * scale, 13 * scale, 2.5 * scale, -0.18, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#12050a';
          // Camel torso + hump
          ctx.beginPath();
          ctx.moveTo(-8 * scale, -7 * scale);
          ctx.quadraticCurveTo(-2 * scale, -14.5 * scale, 4 * scale, -8 * scale);
          ctx.lineTo(8 * scale, -7 * scale);
          ctx.lineTo(10.5 * scale, -12.5 * scale); // neck
          ctx.lineTo(13.5 * scale, -12.8 * scale); // head/muzzle
          ctx.lineTo(12.2 * scale, -10.5 * scale);
          ctx.lineTo(9.2 * scale, -5 * scale);
          ctx.lineTo(-7.5 * scale, -4.5 * scale);
          ctx.closePath();
          ctx.fill();
          // Four slender articulated legs
          ctx.strokeStyle = '#12050a';
          ctx.lineWidth = Math.max(1.1, 1.45 * scale);
          ctx.beginPath();
          ctx.moveTo(-6 * scale, -5 * scale); ctx.lineTo(-7 * scale + walk, 0.5);
          ctx.moveTo(-3.5 * scale, -5 * scale); ctx.lineTo(-3 * scale - walk, 0.5);
          ctx.moveTo(4.5 * scale, -5 * scale); ctx.lineTo(4 * scale + walk, 0.5);
          ctx.moveTo(6.8 * scale, -5 * scale); ctx.lineTo(7.5 * scale - walk, 0.5);
          ctx.stroke();
          ctx.restore();
        };
        for (let c = 0; c < 5; c++) {
          drawCamel(leadU - c * 0.032, 0.92 - c * 0.04);
        }
        // Robed Tuareg guide walking ahead of lead camel
        const gIdx = Math.min(steps - 1, Math.max(1, Math.round((leadU + 0.026) * steps)));
        const gx = pts[gIdx][0], gy = pts[gIdx][1];
        ctx.fillStyle = '#12050a';
        ctx.beginPath();
        ctx.moveTo(gx - 2.6, gy + 1);
        ctx.lineTo(gx - 1.5, gy - 10);
        ctx.lineTo(gx + 1.5, gy - 10);
        ctx.lineTo(gx + 2.8, gy + 1);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath(); ctx.arc(gx, gy - 11.5, 2.0, 0, Math.PI * 2); ctx.fill();
      }
    }

    // 4. Backlit Golden Sand Spindrift Streaming Directly Off the Razor Dune Crests
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 88; i++) {
      const dLayer = i % 4 + 1;
      const pts = ridgeSamples[dLayer];
      const u = ((this.particles[i * 3] + t * (0.04 + dLayer * 0.018 + this.energy * 0.06)) % 1);
      const idx = Math.min(pts.length - 1, Math.floor(u * (pts.length - 1)));
      const px = pts[idx][0];
      const py = pts[idx][1] - 1.5 - (this.particles[i * 3 + 1] * 14);
      const len = 14 + (i % 6) * 7 + this.high * 22;
      const sg = ctx.createLinearGradient(px, py, px - len, py - 4);
      sg.addColorStop(0, 'rgba(255, 224, 150, 0)');
      sg.addColorStop(0.45, `rgba(255, 232, 164, ${(0.16 + this.energy * 0.22).toFixed(3)})`);
      sg.addColorStop(1, 'rgba(255, 210, 120, 0)');
      ctx.strokeStyle = sg;
      ctx.lineWidth = 1.0 + (dLayer > 2 ? 0.35 : 0);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.quadraticCurveTo(px - len * 0.5, py - 5, px - len, py - 2);
      ctx.stroke();
    }
    ctx.restore();

    if (this.showEqLine) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(254, 215, 130, 0.45)';
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const x = (i / 31) * w;
        const y = h * 0.355 - this.bands[i] * 32;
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
    // Deep Hadal Mariana Trench — Layered Basalt Canyon Walls, Active Black-Smoker Hydrothermal Chimneys,
    // Billowing Mineral Smoke Plumes, Tube-Worm Colonies, Rainbow-Cilia Comb Jellies & ROV Floodlights
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#010510');
    bg.addColorStop(0.45, '#021022');
    bg.addColorStop(0.82, '#04172b');
    bg.addColorStop(1, '#01050c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // 1. Distant hazy Mariana basalt canyon ridge silhouettes
    const drawCanyonWall = (seed, yBase, amp, fill, rimCol) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(0, h);
      const steps = 64;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const valley = Math.pow(Math.abs(u - 0.5) * 2, 1.55) * amp;
        const crag = Math.sin(u * 29 + seed) * 0.025 + Math.cos(u * 67 + seed * 1.9) * 0.012;
        const y = h * (yBase - valley - crag);
        ctx.lineTo(u * w, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
      if (rimCol) {
        ctx.strokeStyle = rimCol;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    };
    drawCanyonWall(1.2, 0.78, 0.34, '#031325', 'rgba(56, 189, 248, 0.08)');
    drawCanyonWall(3.8, 0.85, 0.28, '#020c18', 'rgba(34, 211, 238, 0.12)');

    // 2. Dual ROV Submersible Volumetric Floodlights sweeping down through the abyssal haze
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let s = -1; s <= 1; s += 2) {
      const sx = w * (0.5 + s * 0.34);
      const aimAng = -s * 0.26 + Math.sin(t * 0.38 + s) * 0.09;
      ctx.save();
      ctx.translate(sx, -12);
      ctx.rotate(aimAng);
      for (const [wScale, aScale] of [[1.0, 0.30], [0.54, 0.48], [0.22, 0.72]]) {
        ctx.save();
        ctx.scale(w * 0.15 * wScale, h * 0.98);
        const fg = ctx.createRadialGradient(0, 0.05, 0.01, 0, 0.44, 0.80);
        fg.addColorStop(0, `rgba(103, 232, 249, ${(0.17 * aScale).toFixed(3)})`);
        fg.addColorStop(0.52, `rgba(14, 165, 233, ${(0.07 * aScale).toFixed(3)})`);
        fg.addColorStop(1, 'rgba(6, 182, 212, 0)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(-0.10, 0);
        ctx.lineTo(-1.0, 1.0);
        ctx.lineTo(1.0, 1.0);
        ctx.lineTo(0.10, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
    ctx.restore();

    // 3. Expanding Bathymetric Acoustic Sonar Ring Sweep
    const cx = w * 0.5, cy = h * 0.45;
    for (let r = 0; r < 4; r++) {
      const ph = (t * 0.28 + r / 4) % 1;
      ctx.strokeStyle = `rgba(34, 211, 238, ${((1 - ph) * (0.14 + this.energy * 0.36)).toFixed(3)})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(cx, cy, ph * Math.min(w, h) * 0.54, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 4. Organic Multi-Tiered Hydrothermal Black-Smoker Sulfide Chimneys + Billowing Turbulent Smoke Plumes
    const vents = [
      { ux: 0.25, uh: 0.24, uw: 38, band: 3 },
      { ux: 0.51, uh: 0.30, uw: 48, band: 9 },
      { ux: 0.76, uh: 0.22, uw: 36, band: 15 },
    ];
    for (let v = 0; v < vents.length; v++) {
      const vt = vents[v];
      const vx = w * vt.ux;
      const topY = h * (0.94 - vt.uh);
      const sp = this.bands[vt.band % 32];

      // Billowing dark mineral-rich black-smoker plume rising & curling upward, under-lit by molten vent glow
      for (let p = 0; p < 14; p++) {
        const cyc = ((p / 14) + t * (0.09 + sp * 0.04)) % 1;
        const sway = Math.sin(cyc * 5.2 + t * 0.9 + v * 2.1 + p * 0.4) * (10 + cyc * 34);
        const px = vx + sway;
        const py = topY - cyc * h * 0.42;
        const pr = (12 + cyc * 46) * (0.85 + (p % 3) * 0.14);
        const alpha = Math.sin(cyc * Math.PI) * 0.68;
        const heat = Math.max(0, 1 - cyc * 2.6);
        const pg = ctx.createRadialGradient(px, py + pr * 0.3, pr * 0.08, px, py, pr);
        pg.addColorStop(0, `rgba(${Math.round(28 + heat * 215)}, ${Math.round(26 + heat * 85)}, ${Math.round(36 + heat * 12)}, ${(alpha * (0.5 + heat * 0.45)).toFixed(3)})`);
        pg.addColorStop(0.55, `rgba(10, 18, 28, ${(alpha * 0.72).toFixed(3)})`);
        pg.addColorStop(1, 'rgba(4, 10, 18, 0)');
        ctx.fillStyle = pg;
        ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill();
      }

      // Craggy tiered mineral sulfide spire silhouette (organic stepped shelves, zero straight trapezoids)
      const chG = ctx.createLinearGradient(vx - vt.uw, topY, vx + vt.uw, h);
      chG.addColorStop(0, '#121b28');
      chG.addColorStop(0.55, '#080e18');
      chG.addColorStop(1, '#04070e');
      ctx.fillStyle = chG;
      ctx.beginPath();
      ctx.moveTo(vx - vt.uw * 1.15, h);
      const tiers = 10;
      for (let s = 0; s <= tiers; s++) {
        const u = s / tiers;
        const y = h - u * (h - topY);
        const halfW = vt.uw * (1.1 - u * 0.76) + Math.sin(u * 21 + v * 3) * 5.5;
        ctx.lineTo(vx - halfW, y);
      }
      for (let s = tiers; s >= 0; s--) {
        const u = s / tiers;
        const y = h - u * (h - topY);
        const halfW = vt.uw * (1.1 - u * 0.76) + Math.cos(u * 19 + v * 2) * 5.5;
        ctx.lineTo(vx + halfW, y);
      }
      ctx.closePath();
      ctx.fill();

      // Glowing incandescent hydrothermal mineral fissures & superheated orifice glow
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const vg = ctx.createRadialGradient(vx, topY + 2, 1, vx, topY + 2, 28 + sp * 30);
      vg.addColorStop(0, 'rgba(255, 240, 170, 0.94)');
      vg.addColorStop(0.28, 'rgba(249, 115, 22, 0.68)');
      vg.addColorStop(0.62, 'rgba(185, 28, 28, 0.22)');
      vg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = vg;
      ctx.beginPath(); ctx.arc(vx, topY + 2, 28 + sp * 30, 0, Math.PI * 2); ctx.fill();
      // Glowing vertical crack along chimney face
      ctx.strokeStyle = `rgba(251, 146, 60, ${(0.45 + sp * 0.42).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(vx - 2, topY + 4);
      ctx.lineTo(vx + 3, topY + 26);
      ctx.lineTo(vx - 4, topY + 52);
      ctx.stroke();
      ctx.restore();

      // Clustered giant Riftia hydrothermal tube-worm colonies with crimson gill plumes on chimney flanks
      for (let tw = -3; tw <= 3; tw++) {
        if (tw === 0) continue;
        const bx = vx + tw * (vt.uw * 0.26);
        const by = h - (h - topY) * (0.28 + (Math.abs(tw) % 2) * 0.16);
        const tipX = bx + tw * 5 + Math.sin(t * 1.4 + tw + v) * 2.5;
        const tipY = by - 16 - (Math.abs(tw) % 3) * 5;
        ctx.strokeStyle = 'rgba(203, 213, 225, 0.48)';
        ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(bx + tw * 2, by - 9, tipX, tipY); ctx.stroke();
        ctx.fillStyle = 'rgba(244, 63, 94, 0.85)';
        ctx.beginPath(); ctx.arc(tipX, tipY - 1.5, 2.5, 0, Math.PI * 2); ctx.fill();
      }
    }

    // 5. Foreground Craggy Trench Basalt Seafloor
    drawCanyonWall(7.1, 0.94, 0.18, '#02060e', 'rgba(56, 189, 248, 0.15)');

    // 6. Translucent Deep-Sea Medusae & Rainbow-Cilia Comb Jellies (Ctenophores)
    ctx.save();
    for (let j = 0; j < 6; j++) {
      const pulse = Math.sin(t * 2.0 + j * 1.45);
      const jx = w * (0.12 + j * 0.152) + Math.sin(t * 0.48 + j * 1.8) * 26;
      const jy = h * (0.24 + (j % 3) * 0.15) + Math.cos(t * 0.62 + j) * 18 - pulse * 5;
      const sp = this.bands[(j * 5 + 4) % 32];
      const jr = (20 + (j % 3) * 8 + sp * 9) * (1 + pulse * 0.08);
      const isComb = j % 3 === 1;
      const jCol = j % 2 === 0 ? '34, 211, 238' : '192, 132, 252';

      // Soft bioluminescent aura
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const jHalo = ctx.createRadialGradient(jx, jy - jr * 0.25, 2, jx, jy, jr * 2.2);
      jHalo.addColorStop(0, `rgba(${jCol}, ${(0.28 + sp * 0.24).toFixed(3)})`);
      jHalo.addColorStop(0.55, `rgba(${jCol}, 0.07)`);
      jHalo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = jHalo;
      ctx.beginPath(); ctx.arc(jx, jy, jr * 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      if (isComb) {
        // Translucent iridescent Ctenophore (comb jelly) with 4 pulsing rainbow ctenes rows
        ctx.save();
        ctx.translate(jx, jy);
        ctx.rotate(Math.sin(t * 0.6 + j) * 0.22);
        const cg = ctx.createRadialGradient(0, -jr * 0.2, jr * 0.08, 0, 0, jr * 1.15);
        cg.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
        cg.addColorStop(0.55, 'rgba(56, 189, 248, 0.20)');
        cg.addColorStop(1, 'rgba(168, 85, 247, 0.42)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.ellipse(0, 0, jr * 0.68, jr * 1.05, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.48)';
        ctx.lineWidth = 1.0;
        ctx.stroke();
        // Iridescent rainbow cilia rows rippling down the oval body
        for (const rib of [-0.42, -0.15, 0.15, 0.42]) {
          for (let k = 0; k < 10; k++) {
            const u = (k + 0.5) / 10;
            const y = (u - 0.5) * jr * 1.78;
            const x = rib * jr * Math.sin(u * Math.PI);
            const hue = (t * 140 + k * 36 + j * 60) % 360;
            ctx.fillStyle = `hsla(${hue.toFixed(0)}, 95%, 68%, 0.86)`;
            ctx.fillRect(x - 1.5, y - 0.8, 3.0, 1.6);
          }
        }
        ctx.restore();
      } else {
        // Delicate deep-sea Medusa with internal radial canals, ruffled oral ribbons & fine nematocyst threads
        for (let f = -4; f <= 4; f++) {
          const isRibbon = Math.abs(f) <= 1;
          ctx.strokeStyle = isRibbon ? `rgba(${jCol}, 0.62)` : `rgba(186, 230, 253, 0.28)`;
          ctx.lineWidth = isRibbon ? 2.4 : 0.85;
          ctx.beginPath();
          const tx0 = jx + f * jr * 0.20;
          const tLen = jr * (isRibbon ? 2.6 : 3.5);
          const w1 = Math.sin(t * 2.4 + j + f * 0.8) * (7 + jr * 0.22);
          const w2 = Math.cos(t * 2.0 + j * 1.2 + f) * (10 + jr * 0.28);
          ctx.moveTo(tx0, jy + 1);
          ctx.bezierCurveTo(tx0 + w1, jy + tLen * 0.34, tx0 - w2, jy + tLen * 0.68, tx0 + w1 * 0.5, jy + tLen);
          ctx.stroke();
        }
        // Translucent scalloped gelatinous bell dome
        const bellG = ctx.createRadialGradient(jx, jy - jr * 0.46, jr * 0.08, jx, jy - jr * 0.12, jr * 1.05);
        bellG.addColorStop(0, `rgba(255, 255, 255, ${(0.48 + sp * 0.28).toFixed(3)})`);
        bellG.addColorStop(0.40, `rgba(${jCol}, 0.36)`);
        bellG.addColorStop(0.84, `rgba(${jCol}, 0.14)`);
        bellG.addColorStop(1, `rgba(${jCol}, 0.62)`);
        ctx.fillStyle = bellG;
        ctx.beginPath();
        ctx.arc(jx, jy, jr, Math.PI, 0);
        // Scalloped bell margin
        const lobes = 6;
        for (let l = lobes - 1; l >= 0; l--) {
          const x1 = jx - jr + ((l + 0.5) / lobes) * jr * 2;
          const x0 = jx - jr + (l / lobes) * jr * 2;
          ctx.quadraticCurveTo(x1, jy + jr * 0.16, x0, jy);
        }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = `rgba(224, 242, 254, ${(0.56 + sp * 0.28).toFixed(3)})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();
        // Internal bioluminescent radial canals inside bell
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.28 + sp * 0.25).toFixed(3)})`;
        ctx.lineWidth = 0.9;
        for (let r = -2; r <= 2; r++) {
          ctx.beginPath();
          ctx.moveTo(jx, jy - jr * 0.62);
          ctx.quadraticCurveTo(jx + r * jr * 0.24, jy - jr * 0.32, jx + r * jr * 0.36, jy);
          ctx.stroke();
        }
      }
    }
    ctx.restore();

    // 7. Swirling Backlit Abyssal Marine Snow
    for (let i = 0; i < 92; i++) {
      const px = ((this.particles[i * 3] + Math.sin(t * 0.35 + i) * 0.015) % 1 + 1) % 1 * w;
      const py = (((this.particles[i * 3 + 1] - t * (0.025 + (i % 4) * 0.008)) % 1) + 1) * h;
      const rad = 0.85 + (i % 3) * 0.55;
      ctx.fillStyle = i % 5 === 0 ? 'rgba(103, 232, 249, 0.68)' : 'rgba(186, 230, 253, 0.38)';
      ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2); ctx.fill();
    }
  }

  _renderCaldera(ctx, w, h, horizonY, t) {
    // Active Icelandic Basalt Caldera Eruption — Magma Fountain Jets, Ballistic Lava Bombs,
    // Branching Volcanic Plume Lightning, Stratified Basalt Cliffs & Crust-Plated Braided Lava Rivers
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY + 32);
    sky.addColorStop(0, '#040206');
    sky.addColorStop(0.40, '#17070c');
    sky.addColorStop(0.76, '#4c130d');
    sky.addColorStop(1, '#a83411');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizonY + 32);
    this._drawStars(ctx, w, h * 0.42, 0.30);

    const cx = w * 0.5;
    const ventY = horizonY - h * 0.22;

    // 1. Subterranean incandescent magma skyglow lighting the turbulent ash column from underneath
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const skyGlow = ctx.createRadialGradient(cx, ventY + 8, 12, cx, ventY - 26, w * (0.46 + this.bass * 0.14));
    skyGlow.addColorStop(0, `rgba(255, 238, 150, ${(0.68 + this.bass * 0.28).toFixed(3)})`);
    skyGlow.addColorStop(0.24, `rgba(249, 115, 22, ${(0.48 + this.bass * 0.22).toFixed(3)})`);
    skyGlow.addColorStop(0.56, 'rgba(185, 28, 28, 0.18)');
    skyGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = skyGlow;
    ctx.fillRect(0, 0, w, horizonY + 40);
    ctx.restore();

    // 2. Towering Billowing Volcanic Ash Plume (pyroclastic cauliflower puffs with molten under-lighting)
    for (let p = 0; p < 22; p++) {
      const cycle = ((p / 22) + t * 0.042) % 1;
      const spread = (Math.sin(p * 4.1) * 0.52 + (p % 2 === 0 ? 0.26 : -0.26)) * (0.22 + cycle * 1.55);
      const px = cx + spread * w * 0.18 + Math.sin(t * 0.45 + p) * 14;
      const py = ventY - cycle * h * 0.48;
      const pr = (30 + cycle * 102) * (0.85 + (p % 3) * 0.14);
      const alpha = Math.sin(cycle * Math.PI) * 0.78;
      const heat = Math.max(0, 1 - cycle * 1.65);
      const puffG = ctx.createRadialGradient(px, py + pr * 0.36, pr * 0.08, px, py, pr);
      puffG.addColorStop(0, `rgba(${Math.round(52 + heat * 203)}, ${Math.round(20 + heat * 102)}, ${Math.round(20 + heat * 20)}, ${(alpha * (0.45 + heat * 0.5)).toFixed(3)})`);
      puffG.addColorStop(0.52, `rgba(22, 12, 17, ${(alpha * 0.82).toFixed(3)})`);
      puffG.addColorStop(1, 'rgba(10, 6, 10, 0)');
      ctx.fillStyle = puffG;
      ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill();
    }

    // 3. Branching Volcanic Plume Dirty-Lightning Forks (multi-branch electric discharge inside ash cloud)
    const boltPulse = Math.max(0, this.high - 0.42) * 2.2 + (Math.sin(t * 6.5) > 0.86 ? 0.55 : 0);
    if (boltPulse > 0.12) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const drawFork = (x0, y0, depth, segs, spreadX, stepY, width) => {
        ctx.strokeStyle = `rgba(216, 236, 255, ${Math.min(0.92, boltPulse * (depth === 0 ? 0.85 : 0.45)).toFixed(3)})`;
        ctx.lineWidth = width;
        ctx.beginPath();
        let lx = x0, ly = y0;
        ctx.moveTo(lx, ly);
        for (let s = 1; s <= segs; s++) {
          lx += Math.sin(t * 37 + s * 11.3 + depth * 5) * spreadX;
          ly += stepY;
          ctx.lineTo(lx, ly);
          if (depth === 0 && (s === 2 || s === 4)) {
            drawFork(lx, ly, 1, 3, spreadX * 0.8, stepY * 0.72, width * 0.55);
          }
        }
        ctx.stroke();
      };
      drawFork(cx + Math.sin(t * 13) * 48, ventY - h * 0.34, 0, 6, 22, h * 0.036, 1.8);
      ctx.restore();
    }

    // 4. Incandescent Magma Fountain Jets & Parabolic Ballistic Lava Bombs Arcing Out of the Crater!
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const jetH = h * (0.11 + this.bass * 0.12);
    for (let j = -2; j <= 2; j++) {
      const jx = cx + j * 14;
      const hJ = jetH * (1 - Math.abs(j) * 0.20) * (0.85 + 0.15 * Math.sin(t * 11 + j * 2.3));
      const jg = ctx.createLinearGradient(jx, ventY + 12, jx + j * 10, ventY - hJ);
      jg.addColorStop(0, 'rgba(255, 252, 210, 0.96)');
      jg.addColorStop(0.45, 'rgba(249, 115, 22, 0.78)');
      jg.addColorStop(1, 'rgba(220, 38, 38, 0)');
      ctx.strokeStyle = jg;
      ctx.lineWidth = 5.5 - Math.abs(j) * 0.9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(jx, ventY + 12);
      ctx.quadraticCurveTo(jx + j * 6, ventY - hJ * 0.55, jx + j * 14, ventY - hJ);
      ctx.stroke();
    }
    // 18 parabolic ballistic lava bombs with glowing comet trails
    for (let b = 0; b < 18; b++) {
      const ph = ((t * (0.48 + (b % 4) * 0.11) + b * 0.19) % 1);
      const vx = ((b % 2 === 0 ? 1 : -1) * (28 + (b * 17) % 110));
      const vy0 = -(95 + (b * 23) % 90 + this.bass * 45);
      const grav = 260;
      const bx = cx + vx * ph;
      const by = ventY + 6 + vy0 * ph + 0.5 * grav * ph * ph;
      const prevPh = Math.max(0, ph - 0.045);
      const px = cx + vx * prevPh;
      const py = ventY + 6 + vy0 * prevPh + 0.5 * grav * prevPh * prevPh;
      const alpha = Math.sin(ph * Math.PI);
      ctx.strokeStyle = `rgba(255, 224, 130, ${(alpha * 0.88).toFixed(3)})`;
      ctx.lineWidth = 2.0;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(bx, by); ctx.stroke();
      ctx.fillStyle = `rgba(255, 250, 210, ${alpha.toFixed(3)})`;
      ctx.beginPath(); ctx.arc(bx, by, 1.8, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    // 5. Layered Stratified Basalt Stratovolcano Ridges (Far Range + Breached Hero Caldera Cone)
    const drawVolcanoRidge = (seed, heightScale, baseOffY, fillTop, fillBot, rimAlpha) => {
      const steps = 96;
      const g = ctx.createLinearGradient(0, horizonY - h * heightScale, 0, h);
      g.addColorStop(0, fillTop);
      g.addColorStop(0.55, fillBot);
      g.addColorStop(1, '#050203');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const distC = Math.abs(u - 0.5);
        const cone = Math.exp(-distC * distC * 16.0) * 1.0 - Math.exp(-distC * distC * 210.0) * 0.26;
        const shoulder = Math.exp(-Math.pow(u - 0.11, 2) * 17) * 0.54 + Math.exp(-Math.pow(u - 0.89, 2) * 17) * 0.58;
        const crag = Math.sin(u * 44 + seed) * 0.032 + Math.sin(u * 102 + seed * 2.1) * 0.014 + Math.cos(u * 181 + seed) * 0.008;
        const y = horizonY + baseOffY - (Math.max(0.08, cone + shoulder) + crag) * h * heightScale;
        ctx.lineTo(u * w, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
      if (rimAlpha > 0) {
        ctx.strokeStyle = `rgba(255, 146, 56, ${(rimAlpha + this.bass * 0.24).toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    };
    drawVolcanoRidge(1.4, 0.26, -12, '#280d0d', '#130608', 0.16);
    drawVolcanoRidge(4.2, 0.30, 8, '#180708', '#0a0305', 0.56);

    const rockGrain = getSurfacePattern(ctx, 'concrete');
    if (rockGrain) {
      ctx.save();
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = rockGrain;
      ctx.fillRect(0, horizonY - 22, w, h - horizonY + 22);
      ctx.restore();
    }

    // 6. Braided Incandescent Pahoehoe Lava Rivers with Floating Dark Cooling Basalt Crust Plates!
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let r = 0; r < 7; r++) {
      const f = (r - 3) / 3;
      const sp = this.bands[(r * 4 + 1) % 32];
      const startX = cx + f * w * 0.055;
      const startY = ventY + h * 0.04;
      const endX = cx + f * w * 0.56;
      const pts = [];
      const segs = 18;
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const y = startY + Math.pow(u, 1.16) * (h - startY + 12);
        const meander = Math.sin(u * 8.8 + r * 2.3 + t * 0.28) * (8 + u * 30) + Math.cos(u * 17 + r) * (u * 8);
        const x = startX + (endX - startX) * Math.pow(u, 1.24) + meander;
        pts.push([x, y, u]);
      }
      const traceRiver = () => {
        ctx.beginPath();
        for (let s = 0; s < pts.length; s++) {
          if (s === 0) ctx.moveTo(pts[s][0], pts[s][1]); else ctx.lineTo(pts[s][0], pts[s][1]);
        }
      };

      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(220, 38, 38, ${(0.24 + sp * 0.24).toFixed(3)})`;
      ctx.lineWidth = 12 + sp * 14;
      traceRiver(); ctx.stroke();

      ctx.strokeStyle = `rgba(249, 115, 22, ${(0.62 + sp * 0.32).toFixed(3)})`;
      ctx.lineWidth = 4.0 + sp * 4.8;
      traceRiver(); ctx.stroke();

      ctx.strokeStyle = `rgba(254, 240, 138, ${(0.58 + sp * 0.38).toFixed(3)})`;
      ctx.lineWidth = 1.3 + sp * 1.6;
      traceRiver(); ctx.stroke();

      // Cooling dark basalt crust plates drifting slowly down the molten lava channel
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#140708';
      for (let c = 0; c < 4; c++) {
        const cu = ((c * 0.25 + t * 0.035 + r * 0.13) % 0.88) + 0.10;
        const idx = Math.min(segs - 1, Math.floor(cu * segs));
        const px = pts[idx][0], py = pts[idx][1];
        const pw = 4 + cu * 12;
        const ph = 2 + cu * 4.5;
        ctx.beginPath();
        ctx.ellipse(px, py, pw, ph, Math.sin(r + c) * 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // 7. Craggy Jagged Foreground Obsidian Basalt Cliffs Framing Corners with Lava Rim Bounce
    const drawOutcrop = (isLeft) => {
      ctx.fillStyle = '#070304';
      ctx.beginPath();
      const steps = 16;
      if (isLeft) {
        ctx.moveTo(0, h);
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const x = u * w * 0.27;
          const y = h * (0.76 + u * 0.24) - Math.abs(Math.sin(u * 13.5 + 0.6)) * h * 0.038;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w * 0.28, h);
      } else {
        ctx.moveTo(w, h);
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const x = w - u * w * 0.27;
          const y = h * (0.75 + u * 0.25) - Math.abs(Math.sin(u * 14.2 + 2.1)) * h * 0.042;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w * 0.72, h);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = `rgba(249, 115, 22, ${(0.28 + this.bass * 0.22).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    };
    drawOutcrop(true);
    drawOutcrop(false);

    // 8. Ascending Incandescent Volcanic Embers with Streaking Heat Trails
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 95; i++) {
      const px = ((this.particles[i * 3] + Math.sin(t * 0.85 + i * 1.3) * 0.035) % 1 + 1) % 1 * w;
      const py = (((this.particles[i * 3 + 1] - t * (0.12 + this.energy * 0.24)) % 1) + 1) * h;
      const rad = 1.0 + (i % 3) * 0.65;
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(254, 240, 138, 0.78)' : 'rgba(249, 115, 22, 0.66)';
      ctx.lineWidth = rad;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - Math.cos(t + i) * 2.8, py + 4.5 + rad * 2.8);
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
    // Photographic Total Solar Eclipse over Calm Coastal Ocean — 360° Shadow-Cone Horizon Band,
    // 144 Hair-Thin Fibrous Magnetic Corona Filaments, Arched H-Alpha Prominence Loops, Lunar Earthshine
    // Maria, 6-Spike Baily's Bead Diamond Ring & Specular Twilight Sea Glints
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY + 4);
    sky.addColorStop(0, '#010207');
    sky.addColorStop(0.50, '#060a19');
    sky.addColorStop(0.80, '#18142b');
    sky.addColorStop(0.93, '#4f2830');
    sky.addColorStop(1, '#9e4e2a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizonY + 4);
    this._drawStars(ctx, w, h * 0.72, 0.78);

    // Visible bright totality planets (Venus upper-left, Mercury lower-right) with crisp tiny diffraction flares
    for (const [px, py, pr, col] of [
      [w * 0.26, horizonY * 0.34, 2.2, '#fffbeb'],
      [w * 0.69, horizonY * 0.64, 1.5, '#e0f2fe'],
    ]) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const pg = ctx.createRadialGradient(px, py, 0.4, px, py, pr * 6);
      pg.addColorStop(0, col);
      pg.addColorStop(0.35, 'rgba(254, 243, 199, 0.32)');
      pg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.arc(px, py, pr * 6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255, 250, 235, 0.52)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(px - pr * 4.5, py); ctx.lineTo(px + pr * 4.5, py);
      ctx.moveTo(px, py - pr * 4.5); ctx.lineTo(px, py + pr * 4.5);
      ctx.stroke();
      ctx.restore();
    }

    const cx = w * 0.5, cy = horizonY * 0.50;
    const r = Math.min(w, h) * (0.115 + this.bass * 0.010);

    // 1. Pearlescent Inner & Outer Solar Corona Veil + Asymmetric Equatorial Helmet Streamers
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Wide translucent pearlescent outer coronal glow
    const outer = ctx.createRadialGradient(cx, cy, r * 0.94, cx, cy, r * 4.8);
    outer.addColorStop(0, 'rgba(255, 254, 246, 0.96)');
    outer.addColorStop(0.08, 'rgba(224, 242, 254, 0.62)');
    outer.addColorStop(0.24, 'rgba(147, 197, 253, 0.22)');
    outer.addColorStop(0.55, 'rgba(99, 102, 241, 0.07)');
    outer.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = outer;
    ctx.beginPath(); ctx.arc(cx, cy, r * 4.8, 0, Math.PI * 2); ctx.fill();

    // Soft broad translucent equatorial helmet-streamer wings (solar minimum magnetic shape)
    for (const side of [-1, 1]) {
      for (const tilt of [-0.14, 0.08]) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(tilt);
        ctx.scale(r * (3.8 + this.mid * 0.5), r * 0.88);
        const hg = ctx.createRadialGradient(side * 0.16, 0, 0.08, side * 0.34, 0, 0.72);
        hg.addColorStop(0, 'rgba(235, 246, 255, 0.22)');
        hg.addColorStop(0.45, 'rgba(186, 230, 253, 0.085)');
        hg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = hg;
        ctx.beginPath(); ctx.arc(side * 0.34, 0, 0.72, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }

    // 144 hair-thin photographic coronal plasma filaments (delicate dipole polar brushes + sweeping equatorial arcs)
    for (let i = 0; i < 144; i++) {
      const a = (i / 144) * Math.PI * 2 + Math.sin(i * 4.7) * 0.018;
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      const eq = Math.pow(Math.abs(cosA), 1.65);
      const pole = Math.pow(Math.abs(sinA), 2.2);
      const sp = this.bands[i % 32];
      const shimmer = 0.88 + 0.12 * Math.sin(t * 1.4 + i * 0.7);
      const len = r * (1.28 + eq * 2.55 + pole * 0.42 + sp * 0.45) * shimmer;
      // Magnetic dipole curvature bending polar plumes gracefully outward toward the solar equator
      const bendSign = (cosA >= 0 ? 1 : -1) * (sinA >= 0 ? -1 : 1);
      const bendMag = (pole * 0.46 + (1 - eq) * 0.22) * r * bendSign;
      const x0 = cx + cosA * (r * 0.985);
      const y0 = cy + sinA * (r * 0.985);
      const x1 = cx + cosA * len;
      const y1 = cy + sinA * len + bendMag * 0.28;
      const ctrlX = (x0 + x1) * 0.5 - sinA * bendMag * 0.45;
      const ctrlY = (y0 + y1) * 0.5 + cosA * bendMag * 0.45;

      const fg = ctx.createLinearGradient(x0, y0, x1, y1);
      fg.addColorStop(0, `rgba(255, 253, 246, ${(0.22 + eq * 0.14 + pole * 0.08).toFixed(3)})`);
      fg.addColorStop(0.36, `rgba(196, 232, 255, ${(0.095 + eq * 0.065 + sp * 0.04).toFixed(3)})`);
      fg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.strokeStyle = fg;
      ctx.lineWidth = 0.75 + eq * 1.15;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(ctrlX, ctrlY, x1, y1);
      ctx.stroke();
    }

    // 2. Intricate Arched Crimson Hydrogen-Alpha Chromosphere Solar Prominence Loops
    const proms = [0.35, 1.85, 2.75, 4.15, 5.25];
    for (let p = 0; p < proms.length; p++) {
      const pa = proms[p];
      const sp = this.bands[(p * 6 + 3) % 32];
      const arcSpan = 0.065 + (p % 2) * 0.028;
      const lift = 10 + sp * 15 + (p % 3) * 4;
      const xA = cx + Math.cos(pa - arcSpan) * (r * 0.99);
      const yA = cy + Math.sin(pa - arcSpan) * (r * 0.99);
      const xB = cx + Math.cos(pa + arcSpan) * (r * 0.99);
      const yB = cy + Math.sin(pa + arcSpan) * (r * 0.99);
      const apexX = cx + Math.cos(pa) * (r + lift);
      const apexY = cy + Math.sin(pa) * (r + lift);

      // Soft magenta-crimson prominence glow
      const pg = ctx.createRadialGradient(apexX, apexY, 1, apexX, apexY, lift * 1.4);
      pg.addColorStop(0, 'rgba(255, 120, 160, 0.72)');
      pg.addColorStop(0.5, 'rgba(244, 63, 94, 0.24)');
      pg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.arc(apexX, apexY, lift * 1.4, 0, Math.PI * 2); ctx.fill();

      // Fine arched magnetic plasma loop filament
      ctx.strokeStyle = 'rgba(255, 150, 185, 0.92)';
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(xA, yA);
      ctx.quadraticCurveTo(apexX, apexY, xB, yB);
      ctx.stroke();
    }
    ctx.restore();

    // 3. Pitch-Dark Lunar Disc with Subtle Cool Earthshine Mare Topography
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    const moonG = ctx.createRadialGradient(cx - r * 0.22, cy - r * 0.24, r * 0.04, cx, cy, r);
    moonG.addColorStop(0, '#0e1322');
    moonG.addColorStop(0.76, '#05070e');
    moonG.addColorStop(1, '#010205');
    ctx.fillStyle = moonG;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    // Faint dark basaltic lunar maria (earthshine)
    ctx.fillStyle = 'rgba(2, 4, 9, 0.52)';
    for (const [ox, oy, rx, ry, rot] of [
      [-0.28, -0.22, 0.26, 0.19, 0.3],
      [0.18, -0.14, 0.22, 0.24, -0.4],
      [-0.10, 0.26, 0.30, 0.16, 0.2],
      [0.36, 0.18, 0.16, 0.14, 0.6],
    ]) {
      ctx.beginPath();
      ctx.ellipse(cx + ox * r, cy + oy * r, rx * r, ry * r, rot, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Razor luminous inner chromospheric ring hugging the lunar limb
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255, 250, 240, 0.68)';
    ctx.lineWidth = 1.15;
    ctx.beginPath(); ctx.arc(cx, cy, r + 0.6, 0, Math.PI * 2); ctx.stroke();

    // 4. Blazing Baily's Bead Diamond-Ring Flare on Upper-Right Limb with 6-Point Optical Diffraction Spikes
    const beadAng = -0.64;
    const dx = cx + Math.cos(beadAng) * (r + 0.5);
    const dy = cy + Math.sin(beadAng) * (r + 0.5);
    const dSize = 26 + this.high * 20 + this.bass * 12;
    const dg = ctx.createRadialGradient(dx, dy, 0.5, dx, dy, dSize * 1.45);
    dg.addColorStop(0, '#ffffff');
    dg.addColorStop(0.18, 'rgba(255, 252, 224, 0.92)');
    dg.addColorStop(0.46, 'rgba(251, 191, 36, 0.36)');
    dg.addColorStop(0.75, 'rgba(56, 189, 248, 0.12)');
    dg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = dg;
    ctx.beginPath(); ctx.arc(dx, dy, dSize * 1.45, 0, Math.PI * 2); ctx.fill();

    // 6-point telephoto lens aperture diffraction star
    for (let s = 0; s < 3; s++) {
      const ang = beadAng + (s * Math.PI) / 3;
      const spLen = dSize * (s === 0 ? 2.1 : 1.55);
      const sg = ctx.createLinearGradient(
        dx - Math.cos(ang) * spLen, dy - Math.sin(ang) * spLen,
        dx + Math.cos(ang) * spLen, dy + Math.sin(ang) * spLen,
      );
      sg.addColorStop(0, 'rgba(255, 255, 255, 0)');
      sg.addColorStop(0.5, 'rgba(255, 252, 240, 0.86)');
      sg.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.strokeStyle = sg;
      ctx.lineWidth = s === 0 ? 1.5 : 1.05;
      ctx.beginPath();
      ctx.moveTo(dx - Math.cos(ang) * spLen, dy - Math.sin(ang) * spLen);
      ctx.lineTo(dx + Math.cos(ang) * spLen, dy + Math.sin(ang) * spLen);
      ctx.stroke();
    }
    ctx.restore();

    // 5. Distant Coastal Island Headland Silhouette Along the 360° Amber Totality Horizon
    ctx.fillStyle = '#070812';
    ctx.beginPath();
    ctx.moveTo(0, horizonY + 1);
    ctx.lineTo(0, horizonY - h * 0.045);
    ctx.quadraticCurveTo(w * 0.09, horizonY - h * 0.062, w * 0.21, horizonY - h * 0.015);
    ctx.lineTo(w * 0.29, horizonY + 1);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(w * 0.72, horizonY + 1);
    ctx.quadraticCurveTo(w * 0.84, horizonY - h * 0.052, w * 0.94, horizonY - h * 0.035);
    ctx.lineTo(w, horizonY - h * 0.055);
    ctx.lineTo(w, horizonY + 1);
    ctx.closePath();
    ctx.fill();

    // 6. Calm Totality Ocean with Broken Specular Corona & Twilight Horizon Glints
    const waterH = h - horizonY;
    const sea = ctx.createLinearGradient(0, horizonY, 0, h);
    sea.addColorStop(0, '#3a222b');
    sea.addColorStop(0.18, '#161324');
    sea.addColorStop(0.56, '#070914');
    sea.addColorStop(1, '#020307');
    ctx.fillStyle = sea;
    ctx.fillRect(0, horizonY, w, waterH);

    // Fine wave-broken specular glints instead of wide flat horizontal bars
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 44; k++) {
      const u = (k + 0.5) / 44;
      const y = horizonY + 2 + Math.pow(u, 1.48) * waterH * 0.94;
      const halfSpread = (r * 0.42 + u * r * 1.45);
      const glints = 3 + (k % 3);
      for (let g = 0; g < glints; g++) {
        const gu = (g + 0.5) / glints - 0.5;
        const sway = Math.sin(t * 1.5 + k * 0.9 + g * 2.1) * (4 + u * 16);
        const gx = cx + gu * halfSpread * 1.5 + sway;
        const gw = (5 + u * 26) * (0.45 + 0.55 * Math.abs(Math.sin(t * 1.8 + k + g * 1.7)));
        const alpha = (0.28 + this.energy * 0.14) * (1 - u * 0.68) * (1 - Math.abs(gu) * 1.2);
        if (alpha <= 0.02) continue;
        ctx.fillStyle = g === 1 ? `rgba(254, 243, 199, ${alpha.toFixed(3)})` : `rgba(186, 230, 253, ${(alpha * 0.8).toFixed(3)})`;
        ctx.fillRect(gx - gw * 0.5, y, gw, 1.1 + u * 1.3);
      }
    }
    ctx.restore();
    this._drawWaterRipples(ctx, w, h, horizonY, '#fde68a', '#bae6fd', 28);
  }
}
