import { extractLogBands } from './dynamics-tuner.js';

export class OrganicBioSuite {
  constructor() {
    this.time = 0;
    this.swimPhase = 0;
    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
  }

  _update(data, dt) {
    const safeDt = Math.min(0.05, Math.max(0.0004, dt || 0.016));
    this.time += safeDt;
    const stats = extractLogBands(data, this.bands, this.peaks, safeDt, {
      minHz: 24, maxHz: 18000, attack: 38, release: 10, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;
    this.swimPhase += safeDt * (0.65 + this.energy * 0.95);
  }

  _drawOceanBackdrop(ctx, w, h, topCol = '#031524', botCol = '#01060b') {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, topCol);
    g.addColorStop(1, botCol);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Soft feathered volumetric surface light shafts (zero hard polygon side edges)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let s = 0; s < 5; s++) {
      const sx = w * (0.14 + s * 0.19) + Math.sin(this.time * 0.25 + s) * 28;
      const baseA = 0.065 + this.high * 0.05;
      ctx.save();
      ctx.translate(sx, -12);
      ctx.rotate(-0.14 + (s - 2) * 0.025);
      for (const [wScale, aScale] of [[1.0, 0.36], [0.55, 0.56], [0.24, 0.78]]) {
        ctx.save();
        ctx.scale(w * 0.075 * wScale, h * 0.94);
        const rayG = ctx.createRadialGradient(0, 0.04, 0.01, 0, 0.38, 0.80);
        rayG.addColorStop(0, `rgba(125, 211, 252, ${(baseA * aScale).toFixed(3)})`);
        rayG.addColorStop(0.55, `rgba(56, 189, 248, ${(baseA * aScale * 0.35).toFixed(3)})`);
        rayG.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = rayG;
        ctx.beginPath();
        ctx.moveTo(-0.22, 0);
        ctx.lineTo(-1.0, 1.0);
        ctx.lineTo(1.0, 1.0);
        ctx.lineTo(0.22, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);
    const cx = w * 0.5;
    const cy = h * 0.5;
    const R = Math.min(w, h) * 0.39;

    if (mode === 'bio8-combjelly') {
      // Translucent Ctenophore Comb Jelly Bell + Iridescent Bioluminescent Cilia Comb Rows & Trailing Tentilla
      this._drawOceanBackdrop(ctx, w, h, '#02101d', '#010408');
      const bellRx = R * (0.48 + this.bass * 0.10);
      const bellRy = R * (0.68 - this.bass * 0.05);
      const bCy = cy - R * 0.06 + Math.sin(this.time * 1.1) * 10;

      // Delicate twin trailing bioluminescent tentilla filaments beneath the oral lobes
      ctx.save();
      for (const side of [-1, 1]) {
        const tx0 = cx + side * bellRx * 0.28;
        const ty0 = bCy + bellRy * 0.82;
        ctx.strokeStyle = 'rgba(165, 243, 252, 0.28)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(tx0, ty0);
        const w1 = Math.sin(this.time * 1.6 + side) * 28;
        const w2 = Math.cos(this.time * 1.3 - side) * 34;
        ctx.bezierCurveTo(tx0 + w1, ty0 + R * 0.28, tx0 - w2, ty0 + R * 0.56, tx0 + side * 14 + w1 * 0.5, ty0 + R * 0.85);
        ctx.stroke();
      }
      ctx.restore();

      // Transform-feathered translucent gelatinous outer bell dome (zero radial clipping!)
      ctx.save();
      ctx.translate(cx, bCy);
      ctx.scale(bellRx, bellRy);
      const domeG = ctx.createRadialGradient(0, -0.22, 0.08, 0, 0, 1.0);
      domeG.addColorStop(0, 'rgba(56, 189, 248, 0.24)');
      domeG.addColorStop(0.55, 'rgba(14, 116, 144, 0.14)');
      domeG.addColorStop(0.86, 'rgba(103, 232, 249, 0.26)');
      domeG.addColorStop(1, 'rgba(186, 230, 253, 0.44)');
      ctx.fillStyle = domeG;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = 'rgba(186, 230, 253, 0.36)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(cx, bCy, bellRx, bellRy, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Internal glowing stomodeum core
      const coreG = ctx.createRadialGradient(cx, bCy - bellRy * 0.12, 2, cx, bCy, bellRx * 0.52);
      coreG.addColorStop(0, `rgba(224, 242, 254, ${(0.34 + this.mid * 0.24).toFixed(3)})`);
      coreG.addColorStop(0.55, 'rgba(56, 189, 248, 0.10)');
      coreG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = coreG;
      ctx.beginPath();
      ctx.arc(cx, bCy, bellRx * 0.52, 0, Math.PI * 2);
      ctx.fill();

      // 8 iridescent bioluminescent comb-plate cilia rows
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let row = 0; row < 8; row++) {
        const frac = (row - 3.5) / 3.5;
        const xScale = frac * bellRx * 0.90;
        for (let i = 0; i <= 26; i++) {
          const u = (i / 26) * 2 - 1;
          const b = this.bands[(row * 4 + i) % 32];
          const px = cx + xScale * Math.sqrt(Math.max(0.05, 1 - u * u * 0.82)) + Math.sin(u * 4.5 + this.time * 3.2 + row) * (2 + b * 6);
          const py = bCy + u * bellRy * 0.92;
          const hue = (180 + u * 110 + this.time * 45 + row * 22) % 360;
          ctx.fillStyle = `hsla(${hue}, 95%, 68%, ${(0.35 + b * 0.65).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(px, py, 3.2 + b * 5.2, 1.8 + b * 2.4, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    } else if (mode === 'bio8-coral') {
      // Layered Bioluminescent Coral Reef Garden with Sand Caustics, Brain Corals, Sea Fans & Staghorn Antlers
      this._drawOceanBackdrop(ctx, w, h, '#042233', '#01070d');

      // Shimmering sandy seafloor caustics (transform-feathered unit-circle, zero clipping!)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 9; i++) {
        const cxR = w * (0.08 + i * 0.11) + Math.sin(this.time * 0.7 + i * 1.4) * 26;
        ctx.save();
        ctx.translate(cxR, h * 0.90);
        ctx.scale(w * 0.10, h * 0.045);
        const cg = ctx.createRadialGradient(0, 0, 0.04, 0, 0, 1);
        cg.addColorStop(0, `rgba(56, 189, 248, ${(0.08 + this.high * 0.08).toFixed(3)})`);
        cg.addColorStop(0.55, `rgba(56, 189, 248, ${(0.03 + this.high * 0.03).toFixed(3)})`);
        cg.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(0, 0, 1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      // Background reef silhouette ridge
      ctx.fillStyle = '#05101a';
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 32) {
        ctx.lineTo(x, h * 0.80 + Math.sin(x * 0.011 + 1.2) * 22 + Math.cos(x * 0.028) * 9);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // 3-level bifurcating staghorn coral antlers anchored along reef ridge
      const drawStaghorn = (x, y, len, ang, depth, col, tipCol, sw) => {
        if (depth <= 0 || len < 5) return;
        const sway = Math.sin(this.time * 1.05 + x * 0.015) * (0.04 + this.mid * 0.06) * (4 - depth);
        const a = ang + sway;
        const ex = x + Math.cos(a) * len;
        const ey = y + Math.sin(a) * len;
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(1.5, sw);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo((x + ex) * 0.5 + Math.sin(a) * len * 0.08, (y + ey) * 0.5, ex, ey);
        ctx.stroke();
        if (depth === 1) {
          ctx.fillStyle = tipCol;
          ctx.beginPath();
          ctx.arc(ex, ey, Math.max(1.8, sw * 0.92), 0, Math.PI * 2);
          ctx.fill();
        } else {
          drawStaghorn(ex, ey, len * 0.72, a - 0.44, depth - 1, col, tipCol, sw * 0.68);
          drawStaghorn(ex, ey, len * 0.68, a + 0.40, depth - 1, col, tipCol, sw * 0.68);
        }
      };

      const stagSites = [0.11, 0.27, 0.44, 0.63, 0.78, 0.91];
      for (let s = 0; s < stagSites.length; s++) {
        const sx = w * stagSites[s];
        const sy = h * 0.85 + Math.sin(sx * 0.013) * 10;
        const b = this.bands[(s * 5 + 2) % 32];
        const baseLen = Math.min(w, h) * (0.095 + b * 0.048);
        const pal = s % 3 === 0 ? ['#be123c', '#fda4af'] : s % 3 === 1 ? ['#0e7490', '#a5f3fc'] : ['#9a3412', '#fde68a'];
        drawStaghorn(sx, sy, baseLen, -Math.PI * 0.5 + (s % 2 ? 0.14 : -0.14), 3, pal[0], pal[1], 6.5 + b * 2.5);
      }

      // Lacy branching gorgonian sea fans in midground
      for (const [fxFrac, hue] of [[0.20, 320], [0.54, 275], [0.85, 345]]) {
        const fx = w * fxFrac;
        const fy = h * 0.88;
        const b = this.bands[Math.floor(fxFrac * 30)];
        const fH = Math.min(w, h) * (0.17 + b * 0.05);
        ctx.save();
        ctx.strokeStyle = `hsla(${hue}, 78%, 62%, 0.42)`;
        ctx.lineWidth = 1.4;
        for (let r = -5; r <= 5; r++) {
          const ang = -Math.PI * 0.5 + r * 0.14 + Math.sin(this.time * 0.9 + fxFrac * 10) * 0.06;
          const ex = fx + Math.cos(ang) * fH;
          const ey = fy + Math.sin(ang) * fH;
          ctx.beginPath();
          ctx.moveTo(fx, fy);
          ctx.quadraticCurveTo(fx + Math.cos(ang) * fH * 0.55, fy + Math.sin(ang) * fH * 0.48, ex, ey);
          ctx.stroke();
        }
        for (let ring = 0.3; ring <= 0.88; ring += 0.22) {
          ctx.beginPath();
          ctx.arc(fx, fy, fH * ring, -Math.PI * 0.5 - 0.72, -Math.PI * 0.5 + 0.72);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Foreground volcanic reef rock mound
      ctx.fillStyle = '#071420';
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 28) {
        ctx.lineTo(x, h * 0.88 + Math.sin(x * 0.015) * 14 + Math.cos(x * 0.04) * 6);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // 3 grooved hemispherical brain-coral domes along the reef floor
      for (const [bxFrac, br, cA, cB] of [[0.18, 0.068, '#115e59', '#5eead4'], [0.49, 0.078, '#713f12', '#fde047'], [0.74, 0.062, '#6b21a8', '#e9d5ff']]) {
        const bx = w * bxFrac;
        const by = h * 0.90 + Math.sin(bx * 0.015) * 8;
        const rad = Math.min(w, h) * br;
        const bg = ctx.createRadialGradient(bx - rad * 0.25, by - rad * 0.45, 2, bx, by, rad);
        bg.addColorStop(0, cB);
        bg.addColorStop(0.55, cA);
        bg.addColorStop(1, '#04101a');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(bx, by, rad, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(2, 6, 23, 0.55)';
        ctx.lineWidth = 1.6;
        for (let g = 1; g <= 4; g++) {
          ctx.beginPath();
          for (let t = 0; t <= 12; t++) {
            const a = Math.PI + (t / 12) * Math.PI;
            const gr = rad * (0.22 + g * 0.17) + Math.sin(t * 2.1 + g) * 2.6;
            const gx = bx + Math.cos(a) * gr;
            const gy = by + Math.sin(a) * gr * 0.92;
            if (t === 0) ctx.moveTo(gx, gy); else ctx.lineTo(gx, gy);
          }
          ctx.stroke();
        }
      }

      // Swaying sea-anemone polyp crowns with 12 radiating tentacles each
      const nPolyp = 10;
      for (let i = 0; i < nPolyp; i++) {
        const bx = w * 0.06 + (i / (nPolyp - 1)) * w * 0.88;
        const by = h * 0.89 + Math.sin(bx * 0.015) * 9;
        const b = this.bands[(i * 3) % 32];
        const sway = Math.sin(this.time * 1.3 + i * 0.9) * (10 + this.mid * 18);
        const hCol = Math.min(w, h) * (0.10 + b * 0.16);
        const tx = bx + sway;
        const ty = by - hCol;
        const stemCol = i % 3 === 0 ? '#9f1239' : i % 3 === 1 ? '#0f766e' : '#6d28d9';
        const tipCol = i % 3 === 0 ? '#fda4af' : i % 3 === 1 ? '#5eead4' : '#e9d5ff';
        ctx.strokeStyle = stemCol;
        ctx.lineWidth = 7 + b * 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(bx + sway * 0.4, by - hCol * 0.52, tx, ty);
        ctx.stroke();

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const nTent = 12;
        for (let k = 0; k < nTent; k++) {
          const ta = -Math.PI + (k / (nTent - 1)) * Math.PI + Math.sin(this.time * 2.4 + k * 0.8 + i) * 0.2;
          const tLen = 14 + b * 24 + (k % 2) * 5;
          const tex = tx + Math.cos(ta) * tLen;
          const tey = ty + Math.sin(ta) * tLen * 0.82 - 4;
          ctx.strokeStyle = tipCol;
          ctx.globalAlpha = 0.55 + b * 0.4;
          ctx.lineWidth = 1.6 + b * 1.4;
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.quadraticCurveTo((tx + tex) * 0.5 + sway * 0.2, (ty + tey) * 0.5 - 6, tex, tey);
          ctx.stroke();
          ctx.fillStyle = '#ecfeff';
          ctx.beginPath();
          ctx.arc(tex, tey, 1.8 + b * 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Rising bioluminescent plankton motes
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let m = 0; m < 44; m++) {
        const px = ((m * 0.173 + Math.sin(this.time * 0.35 + m) * 0.04) % 1) * w;
        const py = (1 - (((m * 0.29 + this.time * (0.018 + (m % 5) * 0.005)) % 1))) * h * 0.88;
        const a = 0.25 + 0.5 * Math.abs(Math.sin(this.time * 2.0 + m * 1.7));
        ctx.fillStyle = m % 2 === 0 ? `rgba(103, 232, 249, ${a.toFixed(3)})` : `rgba(253, 230, 138, ${(a * 0.75).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, 1.1 + (m % 3) * 0.7 + this.high * 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (mode === 'bio8-mycelium') {
      // Subterranean Forest Mycelium Hyphae Network Firing Bioluminescent ATP Signals
      const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(w, h) * 0.7);
      bg.addColorStop(0, '#071412');
      bg.addColorStop(1, '#020506');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const nodes = 30;
      const pts = [];
      for (let i = 0; i < nodes; i++) {
        const a = (i / nodes) * Math.PI * 2 + 0.35;
        const rr = R * (0.24 + ((i * 37) % 100) / 108);
        pts.push({
          x: cx + Math.cos(a) * rr * 1.32 + Math.sin(this.time * 0.4 + i) * 8,
          y: cy + Math.sin(a) * rr * 0.86 + Math.cos(this.time * 0.35 + i) * 6,
          b: this.bands[i % 32],
        });
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < nodes; i++) {
        for (let step of [1, 3, 7]) {
          const j = (i + step) % nodes;
          const b = (pts[i].b + pts[j].b) * 0.5;
          const mx = (pts[i].x + pts[j].x) * 0.5 + Math.sin(i * 2.1) * 18;
          const my = (pts[i].y + pts[j].y) * 0.5 + Math.cos(j * 1.7) * 18;
          ctx.strokeStyle = `rgba(110, 231, 183, ${(0.12 + b * 0.46).toFixed(3)})`;
          ctx.lineWidth = 1.0 + b * 2.2;
          ctx.beginPath();
          ctx.moveTo(pts[i].x, pts[i].y);
          ctx.quadraticCurveTo(mx, my, pts[j].x, pts[j].y);
          ctx.stroke();

          // Traveling ATP bioluminescent pulse bead
          const u = (this.time * (0.28 + (i % 4) * 0.08) + i * 0.19) % 1;
          const px = (1 - u) * (1 - u) * pts[i].x + 2 * (1 - u) * u * mx + u * u * pts[j].x;
          const py = (1 - u) * (1 - u) * pts[i].y + 2 * (1 - u) * u * my + u * u * pts[j].y;
          ctx.fillStyle = `rgba(56, 189, 248, ${(0.35 + b * 0.65).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, 1.8 + b * 3.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      for (let i = 0; i < nodes; i++) {
        const p = pts[i];
        const ng = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 9 + p.b * 18);
        ng.addColorStop(0, '#ecfdf5');
        ng.addColorStop(0.4, 'rgba(52, 211, 153, 0.72)');
        ng.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = ng;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 9 + p.b * 18, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (mode === 'bio8-monarch') {
      // Autumn Monarch Butterfly Migration Swarm with Anatomical Bezier Veined Wings & Forest Sunbeams
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#2a1608');
      bg.addColorStop(0.55, '#190d05');
      bg.addColorStop(1, '#070403');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Soft feathered golden-hour canopy sunbeams & warm amber bokeh (zero hard trapezoid edges)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let r = 0; r < 5; r++) {
        const rx = w * (0.12 + r * 0.19) + Math.sin(this.time * 0.22 + r) * 24;
        const baseA = 0.095 + this.high * 0.05;
        ctx.save();
        ctx.translate(rx, -14);
        ctx.rotate(-0.16);
        for (const [wScale, aScale] of [[1.0, 0.34], [0.52, 0.56], [0.22, 0.78]]) {
          ctx.save();
          ctx.scale(w * 0.085 * wScale, h * 1.06);
          const rg = ctx.createRadialGradient(0, 0.04, 0.01, 0, 0.42, 0.80);
          rg.addColorStop(0, `rgba(251, 191, 36, ${(baseA * aScale).toFixed(3)})`);
          rg.addColorStop(0.55, `rgba(251, 146, 60, ${(baseA * aScale * 0.36).toFixed(3)})`);
          rg.addColorStop(1, 'rgba(251, 146, 60, 0)');
          ctx.fillStyle = rg;
          ctx.beginPath();
          ctx.moveTo(-0.22, 0);
          ctx.lineTo(-1.0, 1.0);
          ctx.lineTo(1.0, 1.0);
          ctx.lineTo(0.22, 0);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();
      }
      for (let bIdx = 0; bIdx < 24; bIdx++) {
        const bx = ((bIdx * 0.31 + Math.sin(this.time * 0.14 + bIdx) * 0.05) % 1) * w;
        const by = ((bIdx * 0.47 + Math.cos(this.time * 0.12 + bIdx) * 0.04) % 1) * h;
        const br = 12 + (bIdx % 4) * 14 + this.bass * 12;
        const bk = ctx.createRadialGradient(bx, by, 1, bx, by, br);
        bk.addColorStop(0, 'rgba(253, 224, 71, 0.09)');
        bk.addColorStop(1, 'rgba(234, 88, 12, 0)');
        ctx.fillStyle = bk;
        ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();

      const butterflies = 24;
      for (let i = 0; i < butterflies; i++) {
        const a = (i / butterflies) * Math.PI * 2 + this.swimPhase * 0.32;
        const b = this.bands[i % 32];
        const rr = R * (0.24 + (i % 4) * 0.22) + b * 36;
        const bx = cx + Math.cos(a) * rr * 1.38;
        const by = cy + Math.sin(a) * rr * 0.78;
        const flap = 0.26 + 0.74 * Math.abs(Math.sin(this.time * 4.4 + i * 1.3));
        const sc = 0.74 + (i % 3) * 0.24 + b * 0.30;
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(a + Math.PI * 0.5);
        ctx.scale(sc, sc);
        for (const side of [-1, 1]) {
          ctx.save();
          ctx.scale(side * flap, 1);

          // Swept anatomical triangular Monarch forewing
          const fwG = ctx.createLinearGradient(0, -18, 28, 2);
          fwG.addColorStop(0, '#f59e0b');
          fwG.addColorStop(0.55, '#ea580c');
          fwG.addColorStop(1, '#b91c1c');
          ctx.fillStyle = fwG;
          ctx.strokeStyle = '#09090b';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(1, -2);
          ctx.bezierCurveTo(10, -21, 28, -22, 31, -13);
          ctx.bezierCurveTo(32, -5, 21, 2, 1, 2);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          // Rounded scalloped Monarch hindwing
          const hwG = ctx.createLinearGradient(0, 2, 18, 19);
          hwG.addColorStop(0, '#fb923c');
          hwG.addColorStop(0.7, '#ea580c');
          hwG.addColorStop(1, '#9a3412');
          ctx.fillStyle = hwG;
          ctx.beginPath();
          ctx.moveTo(1, 2);
          ctx.bezierCurveTo(18, 1, 22, 12, 16, 17);
          ctx.bezierCurveTo(10, 21, 3, 18, 1, 10);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          // Crisp black chitin venation ribs across stained-glass orange cells
          ctx.strokeStyle = '#09090b';
          ctx.lineWidth = 1.05;
          for (const [vx, vy] of [[25, -15], [27, -10], [23, -4], [15, -1]]) {
            ctx.beginPath(); ctx.moveTo(2, -1); ctx.quadraticCurveTo(vx * 0.55, vy * 0.85, vx, vy); ctx.stroke();
          }
          for (const [vx, vy] of [[18, 8], [16, 13], [11, 16], [6, 15]]) {
            ctx.beginPath(); ctx.moveTo(2, 4); ctx.quadraticCurveTo(vx * 0.6, vy * 0.72, vx, vy); ctx.stroke();
          }

          // Double row of ivory marginal spots on velvet-black borders
          ctx.fillStyle = '#fef3c7';
          for (const [sx, sy, sr] of [[28, -14, 1.1], [29, -10, 1.0], [27, -6, 0.9], [23, -2, 0.8], [17, 11, 0.9], [14, 15, 0.9], [9, 17, 0.8]]) {
            ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
          }
          ctx.restore();
        }
        // Segmented thorax, abdomen & curved antennae
        ctx.fillStyle = '#09090b';
        ctx.beginPath(); ctx.ellipse(0, -1, 2.3, 4.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(0, 7.5, 1.9, 6.8, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fef3c7';
        ctx.beginPath(); ctx.arc(-0.9, -2.5, 0.6, 0, Math.PI * 2); ctx.arc(0.9, -2.5, 0.6, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#09090b';
        ctx.lineWidth = 0.9;
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(s * 0.8, -5);
          ctx.quadraticCurveTo(s * 3.8, -11, s * 5.6, -13);
          ctx.stroke();
        }
        ctx.restore();
      }
    } else if (mode === 'bio8-murmuration') {
      // Twilight Starling Murmuration Flock Ribbon over Dusk Pastoral Horizon
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#070f20');
      sky.addColorStop(0.45, '#192440');
      sky.addColorStop(0.76, '#4f2c3b');
      sky.addColorStop(0.92, '#994b3c');
      sky.addColorStop(1, '#26141a');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Soft warm afterglow sun bloom sitting just below the horizon
      const duskG = ctx.createRadialGradient(w * 0.5, h * 0.90, 10, w * 0.5, h * 0.90, w * 0.52);
      duskG.addColorStop(0, `rgba(251, 168, 102, ${(0.28 + this.bass * 0.14).toFixed(3)})`);
      duskG.addColorStop(0.5, 'rgba(180, 83, 89, 0.10)');
      duskG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = duskG;
      ctx.fillRect(0, h * 0.40, w, h * 0.60);

      // Depth-layered starling murmuration flock with atmospheric perspective
      for (let i = 0; i < 180; i++) {
        const t = i / 180;
        const depth = 0.45 + ((i * 37) % 100) / 140; // 0.45 far -> 1.16 near
        const b = this.bands[i % 32];
        const px = cx + Math.sin(t * 7.2 + this.swimPhase * 1.1) * (w * 0.37) + Math.cos(t * 13.5 - this.time * 0.9) * (32 + depth * 18);
        const py = cy * 0.92 + Math.cos(t * 5.4 + this.swimPhase * 0.95) * (h * 0.27) - b * 32;
        const wing = Math.sin(this.time * (7.5 + (i % 4)) + i) * 3.8 * depth;
        const sz = (2.6 + b * 3.4) * depth;
        ctx.strokeStyle = depth > 0.92
          ? 'rgba(10, 14, 24, 0.94)'
          : `rgba(28, 34, 52, ${(0.42 + depth * 0.42).toFixed(2)})`;
        ctx.lineWidth = Math.max(0.9, 1.55 * depth);
        ctx.beginPath();
        ctx.moveTo(px - sz, py + wing);
        ctx.quadraticCurveTo(px - sz * 0.3, py - 2.2 * depth, px, py);
        ctx.quadraticCurveTo(px + sz * 0.3, py - 2.2 * depth, px + sz, py + wing);
        ctx.stroke();
      }

      // Distant rolling countryside ridge & dark hedgerow tree silhouettes anchoring the twilight frame
      ctx.fillStyle = '#070910';
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i <= 48; i++) {
        const u = i / 48;
        const hill = Math.sin(u * Math.PI * 1.8 + 0.4) * 14 + Math.sin(u * 14.0) * 5;
        const treeBump = ((i * 19) % 7 === 0) ? (10 + (i % 4) * 5) : 0;
        ctx.lineTo(u * w, h * 0.89 - hill - treeBump);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    } else if (mode === 'bio8-koi') {
      // Tranquil Koi Pond with River-Pebble Mosaic, Caustics, 10-Segment Sinuous Koi & Blooming Lotus Flowers
      this._drawOceanBackdrop(ctx, w, h, '#051922', '#020a10');

      // Subtle submerged river-pebble mosaic along pond bed
      for (let p = 0; p < 48; p++) {
        const px = ((p * 0.217 + 0.05) % 1) * w;
        const py = ((p * 0.373 + 0.08) % 1) * h;
        const prx = 12 + (p % 5) * 6.5;
        const pry = prx * (0.65 + (p % 3) * 0.14);
        ctx.fillStyle = p % 3 === 0 ? 'rgba(30, 58, 72, 0.24)' : p % 3 === 1 ? 'rgba(15, 42, 54, 0.28)' : 'rgba(51, 65, 85, 0.20)';
        ctx.beginPath();
        ctx.ellipse(px, py, prx, pry, (p * 0.8) % Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }

      // Shimmering turquoise surface caustics
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let c = 0; c < 6; c++) {
        const rx = w * (0.14 + c * 0.15) + Math.sin(this.time * 0.5 + c * 1.3) * 32;
        const ry = h * (0.28 + (c % 2) * 0.42) + Math.cos(this.time * 0.45 + c) * 24;
        const cg = ctx.createRadialGradient(rx, ry, 4, rx, ry, R * 0.42);
        cg.addColorStop(0, `rgba(45, 212, 191, ${(0.06 + this.high * 0.05).toFixed(3)})`);
        cg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = cg;
        ctx.beginPath(); ctx.arc(rx, ry, R * 0.42, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();

      // Expanding acoustic rain ripples
      for (let r = 0; r < 7; r++) {
        const phase = (this.time * 0.28 + r / 7) % 1;
        ctx.strokeStyle = `rgba(125, 211, 252, ${((1 - phase) * (0.22 + this.bass * 0.42)).toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx, cy, phase * R * 1.45, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 5 Articulated 10-segment sinuous swimming Koi (Kohaku, Sanke & Yamabuki Ogon)
      const koiVarieties = [
        { base: '#f8fafc', patch: '#ea580c', ink: null },        // Kohaku
        { base: '#f8fafc', patch: '#dc2626', ink: '#0f172a' },   // Sanke
        { base: '#facc15', patch: '#eab308', ink: null },        // Yamabuki Ogon
        { base: '#f8fafc', patch: '#f97316', ink: '#1e293b' },   // Sanke
        { base: '#fbbf24', patch: '#f8fafc', ink: null },        // Yamabuki cream
      ];
      for (let k = 0; k < 5; k++) {
        const varDef = koiVarieties[k];
        const a = this.swimPhase * (0.44 + k * 0.08) + k * 1.35;
        const orbR = R * (0.28 + k * 0.16);
        const kx = cx + Math.cos(a) * orbR * 1.22;
        const ky = cy + Math.sin(a) * orbR * 0.74;
        const b = this.bands[(k * 6) % 32];
        const koiScale = Math.max(0.85, Math.min(1.45, R / 290)) * (1 + b * 0.12);

        ctx.save();
        ctx.translate(kx, ky);
        ctx.rotate(a + Math.PI * 0.5);
        ctx.scale(koiScale, koiScale);

        // Compute 10-segment sinuous swimming spine
        const segs = 10;
        const widths = [6.5, 11.5, 13.5, 13.0, 11.2, 8.8, 6.4, 4.4, 2.8, 1.5];
        const sp = [];
        for (let i = 0; i < segs; i++) {
          const y = -28 + i * 6.4;
          const amp = (i / (segs - 1)) * 7.8;
          const x = Math.sin(i * 0.55 - this.time * 5.2 + k * 2.1) * amp;
          sp.push({ x, y, w: widths[i] });
        }

        // Offset riverbed shadow
        ctx.save();
        ctx.translate(8, 10);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
        ctx.beginPath();
        ctx.moveTo(sp[0].x, sp[0].y - 3);
        for (let i = 0; i < segs; i++) ctx.lineTo(sp[i].x + sp[i].w, sp[i].y);
        for (let i = segs - 1; i >= 0; i--) ctx.lineTo(sp[i].x - sp[i].w, sp[i].y);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // Fanned translucent rayed pectoral & pelvic fins
        for (const side of [-1, 1]) {
          const finX = sp[2].x + side * sp[2].w * 0.85;
          const finY = sp[2].y;
          ctx.fillStyle = 'rgba(248, 250, 252, 0.44)';
          ctx.beginPath();
          ctx.moveTo(finX, finY - 2);
          ctx.quadraticCurveTo(finX + side * 16, finY + 2, finX + side * 13, finY + 14);
          ctx.quadraticCurveTo(finX + side * 4, finY + 12, finX, finY + 5);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
          ctx.lineWidth = 0.7;
          for (let ray = 0; ray < 3; ray++) {
            ctx.beginPath();
            ctx.moveTo(finX, finY + 1);
            ctx.lineTo(finX + side * (11 + ray * 1.5), finY + 4 + ray * 4);
            ctx.stroke();
          }
        }

        // Deeply forked flowing veil caudal tail fin
        const tail = sp[segs - 1];
        const prev = sp[segs - 2];
        const tAng = Math.atan2(tail.y - prev.y, tail.x - prev.x) - Math.PI * 0.5;
        ctx.save();
        ctx.translate(tail.x, tail.y);
        ctx.rotate(tAng);
        ctx.fillStyle = 'rgba(248, 250, 252, 0.58)';
        ctx.beginPath();
        ctx.moveTo(0, -1);
        ctx.quadraticCurveTo(-13, 12, -11, 22);
        ctx.quadraticCurveTo(-3, 15, 0, 12);
        ctx.quadraticCurveTo(3, 15, 11, 22);
        ctx.quadraticCurveTo(13, 12, 0, -1);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // Smooth tapered koi hull body
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(sp[0].x, sp[0].y - 5);
        for (let i = 0; i < segs; i++) ctx.lineTo(sp[i].x + sp[i].w, sp[i].y);
        for (let i = segs - 1; i >= 0; i--) ctx.lineTo(sp[i].x - sp[i].w, sp[i].y);
        ctx.closePath();
        ctx.fillStyle = varDef.base;
        ctx.fill();
        ctx.clip();

        // Traditional Kohaku / Sanke / Yamabuki pigment patches
        ctx.fillStyle = varDef.patch;
        ctx.beginPath(); ctx.ellipse(sp[1].x + 1, sp[1].y, 9.5, 8.5, 0.2, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(sp[4].x - 2, sp[4].y, 8.2, 10.5, -0.25, 0, Math.PI * 2); ctx.fill();
        if (varDef.ink) {
          ctx.fillStyle = varDef.ink;
          ctx.beginPath(); ctx.ellipse(sp[3].x + 4, sp[3].y, 3.8, 5.2, 0.3, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(sp[6].x - 2, sp[6].y, 2.8, 0, Math.PI * 2); ctx.fill();
        }
        // Cylindrical dorsal water-sheen highlight
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        for (let i = 0; i < segs - 1; i++) {
          if (i === 0) ctx.moveTo(sp[i].x - 1.8, sp[i].y); else ctx.lineTo(sp[i].x - 1.8, sp[i].y);
        }
        ctx.stroke();
        ctx.restore();

        // Eyes & delicate rostral barbels
        ctx.fillStyle = '#09090b';
        ctx.beginPath();
        ctx.arc(sp[0].x - 4.8, sp[0].y + 1, 1.5, 0, Math.PI * 2);
        ctx.arc(sp[0].x + 4.8, sp[0].y + 1, 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(253, 230, 138, 0.72)';
        ctx.lineWidth = 0.9;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(sp[0].x + side * 3.5, sp[0].y - 3);
          ctx.quadraticCurveTo(sp[0].x + side * 8, sp[0].y - 9, sp[0].x + side * 11, sp[0].y - 6);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Corner lotus lily pads with radial veins & 2 blooming multi-petal pink/ivory lotus flowers
      const pads = [
        [w * 0.14, h * 0.22, 38, true],
        [w * 0.85, h * 0.78, 46, true],
        [w * 0.82, h * 0.20, 30, false],
        [w * 0.18, h * 0.80, 34, false],
      ];
      for (const [lx, ly, lr, hasLotus] of pads) {
        const pg = ctx.createRadialGradient(lx - lr * 0.25, ly - lr * 0.25, 2, lx, ly, lr);
        pg.addColorStop(0, '#22c55e');
        pg.addColorStop(0.65, '#15803d');
        pg.addColorStop(1, '#052e16');
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.arc(lx, ly, lr, 0.25, Math.PI * 2 - 0.18);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(134, 239, 172, 0.36)';
        ctx.lineWidth = 1.0;
        for (let v = 0; v < 9; v++) {
          const va = 0.45 + (v / 9) * (Math.PI * 2 - 0.85);
          ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + Math.cos(va) * lr * 0.90, ly + Math.sin(va) * lr * 0.90); ctx.stroke();
        }
        if (hasLotus) {
          const fx = lx + lr * 0.18;
          const fy = ly - lr * 0.12;
          for (let p = 0; p < 10; p++) {
            const pa = (p / 10) * Math.PI * 2 + this.time * 0.05;
            ctx.save();
            ctx.translate(fx, fy);
            ctx.rotate(pa);
            ctx.fillStyle = p % 2 === 0 ? '#fce7f3' : '#f472b6';
            ctx.beginPath();
            ctx.ellipse(0, -10, 4.8, 10.5, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
          ctx.fillStyle = '#facc15';
          ctx.beginPath(); ctx.arc(fx, fy, 4.8, 0, Math.PI * 2); ctx.fill();
        }
      }
    } else if (mode === 'bio8-fibonacci') {
      // Golden Angle Phyllotaxis 137.5° Botanical Seed Rosette
      const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(w, h) * 0.65);
      bg.addColorStop(0, '#101812');
      bg.addColorStop(1, '#030605');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const golden = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < 260; i++) {
        const u = i / 260;
        const b = this.bands[i % 32];
        const rad = Math.sqrt(u) * R * (0.94 + b * 0.32);
        const a = i * golden + this.time * 0.18;
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad;
        const sz = (2.6 + u * 4.5 + b * 6.5);
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(a);
        ctx.fillStyle = u < 0.35 ? '#fbbf24' : u < 0.7 ? '#34d399' : '#0ea5e9';
        ctx.beginPath();
        ctx.ellipse(0, 0, sz * 1.25, sz * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else if (mode === 'bio8-whale') {
      // Deep Pelagic Humpback/Blue Whale Mother & Calf + Volumetric Acoustic Echolocation Sonar Arcs
      this._drawOceanBackdrop(ctx, w, h, '#021a30', '#01050c');
      const whaleScale = Math.max(0.85, Math.min(2.15, (Math.min(w, h) / 720) * 1.38));
      const wx = w * 0.28;
      const wy = cy + Math.sin(this.time * 0.78) * 14;

      // Rising pelagic breath & fin bubble curtains
      ctx.save();
      for (let bIdx = 0; bIdx < 34; bIdx++) {
        const bx = wx + ((bIdx * 19) % 180) - 110 + Math.sin(this.time * 1.6 + bIdx) * 10;
        const by = (h - (((bIdx * 47 + this.time * (38 + (bIdx % 4) * 10)) % (h + 40)))) - 10;
        const br = 1.4 + (bIdx % 4) * 1.1;
        ctx.strokeStyle = `rgba(186, 230, 253, ${(0.22 + (bIdx % 3) * 0.12).toFixed(2)})`;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();

      // Expanding acoustic sonar arcs radiating rightward
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 18; i++) {
        const b = this.bands[(i * 2) % 32];
        const phase = ((i / 18) + this.time * 0.18) % 1;
        const rad = R * (0.18 + phase * 1.55) + b * 18;
        const alpha = (1 - phase) * (0.28 + b * 0.65);
        ctx.strokeStyle = i % 2 === 0
          ? `rgba(56, 189, 248, ${alpha.toFixed(3)})`
          : `rgba(103, 232, 249, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.6 + b * 3.8;
        ctx.beginPath();
        ctx.arc(wx + 56 * whaleScale, wy - 4 * whaleScale, rad, -0.78, 0.78);
        ctx.stroke();
      }
      ctx.restore();

      const drawWhaleBody = (ox, oy, sc, alpha, isCalf) => {
        const tailSway = Math.sin(this.time * (isCalf ? 2.1 : 1.35) + (isCalf ? 1.2 : 0)) * 9;
        ctx.save();
        ctx.translate(ox, oy);
        ctx.scale(sc, sc);
        ctx.globalAlpha = alpha;

        // Far pectoral flipper silhouette
        ctx.fillStyle = '#071b30';
        ctx.beginPath();
        ctx.moveTo(14, 14);
        ctx.quadraticCurveTo(0, 38, -22, 48);
        ctx.quadraticCurveTo(-14, 30, 0, 14);
        ctx.closePath();
        ctx.fill();

        // Main countershaded whale hull
        const wg = ctx.createLinearGradient(0, -32, 0, 30);
        wg.addColorStop(0, '#2c6da0');
        wg.addColorStop(0.28, '#15446d');
        wg.addColorStop(0.64, '#0c2947');
        wg.addColorStop(0.84, '#6492b5');
        wg.addColorStop(1, '#94bcd9');
        ctx.fillStyle = wg;
        ctx.beginPath();
        ctx.moveTo(74, -4);
        ctx.quadraticCurveTo(32, -26, -34, -14);
        ctx.quadraticCurveTo(-40, -23, -46, -24); // subtle dorsal ridge fin
        ctx.lineTo(-52, -12);
        ctx.quadraticCurveTo(-84, -6, -116, 2 + tailSway);
        ctx.lineTo(-140, -18 + tailSway * 1.25); // upper fluke
        ctx.quadraticCurveTo(-132, 0 + tailSway, -128, 4 + tailSway);
        ctx.lineTo(-138, 25 + tailSway * 1.25); // lower fluke
        ctx.quadraticCurveTo(-120, 12 + tailSway, -108, 11 + tailSway);
        ctx.quadraticCurveTo(-42, 24, 16, 24);
        ctx.quadraticCurveTo(56, 21, 74, -4);
        ctx.closePath();
        ctx.fill();

        // 10 curved longitudinal rorqual ventral throat pleats
        ctx.save();
        ctx.clip();
        ctx.strokeStyle = 'rgba(7, 24, 42, 0.45)';
        ctx.lineWidth = 1.05;
        for (let p = 0; p < 10; p++) {
          const py = 5 + p * 2.1;
          ctx.beginPath();
          ctx.moveTo(70, py - 5);
          ctx.quadraticCurveTo(28, py + 6, -14, py + 3);
          ctx.stroke();
        }
        // Dorsal sunlit caustic dapples along back spine
        ctx.fillStyle = `rgba(186, 230, 253, ${(0.20 + this.high * 0.16).toFixed(2)})`;
        for (let d = 0; d < 7; d++) {
          const dx = -30 + d * 15 + Math.sin(this.time * 1.4 + d) * 3;
          ctx.beginPath();
          ctx.ellipse(dx, -13 + Math.abs(d - 3) * 1.1, 7.5, 2.2, -0.1, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Near long scalloped knuckled pectoral flipper
        const flipG = ctx.createLinearGradient(18, 12, -28, 46);
        flipG.addColorStop(0, '#1e507a');
        flipG.addColorStop(0.7, '#0f2d49');
        flipG.addColorStop(1, '#7ea8c7');
        ctx.fillStyle = flipG;
        ctx.beginPath();
        ctx.moveTo(22, 12);
        ctx.quadraticCurveTo(6, 30, -10, 42);
        ctx.quadraticCurveTo(-22, 49, -28, 44);
        ctx.quadraticCurveTo(-12, 24, 6, 12);
        ctx.closePath();
        ctx.fill();

        // Subtle rostrum barnacle/tubercle nodes & eye
        ctx.fillStyle = '#040a14';
        ctx.beginPath(); ctx.arc(46, 1, 1.8, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      };

      // Smaller companion calf swimming gracefully above & behind mother
      drawWhaleBody(wx - 48 * whaleScale, wy - 56 * whaleScale, whaleScale * 0.44, 0.72, true);
      // Hero mother whale
      drawWhaleBody(wx, wy, whaleScale, 1.0, false);
    } else if (mode === 'bio8-fireflies') {
      // Nocturnal Summer Meadow Fireflies + Starry Sky, Distant Treeline & Multi-Plane Botanical Reeds
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#02060e');
      sky.addColorStop(0.55, '#07141c');
      sky.addColorStop(0.84, '#0c201b');
      sky.addColorStop(1, '#040e08');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Subtle summer twilight stars
      for (let s = 0; s < 54; s++) {
        const sx = ((s * 0.6180339) % 1) * w;
        const sy = ((s * 0.381966 + (s % 5) * 0.08) % 1) * h * 0.58;
        const tw = 0.4 + 0.6 * Math.abs(Math.sin(this.time * (1.2 + (s % 4) * 0.5) + s));
        ctx.fillStyle = `rgba(226, 242, 255, ${(tw * 0.55).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, s % 6 === 0 ? 1.3 : 0.85, 0, Math.PI * 2);
        ctx.fill();
      }

      // Distant misty meadow hill & dark forest treeline silhouette
      ctx.fillStyle = '#071512';
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i <= 48; i++) {
        const u = i / 48;
        const hill = Math.sin(u * Math.PI * 1.4 + 0.5) * 18 + Math.sin(u * 19.0) * 6;
        ctx.lineTo(u * w, h * 0.78 - hill);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Soft warm bioluminescent firefly bokeh orbs (depth-layered pulsing lantern glow)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 84; i++) {
        const b = this.bands[i % 32];
        const px = (0.5 + Math.sin(this.time * (0.26 + (i % 5) * 0.055) + i * 1.37) * 0.47) * w;
        const py = (0.46 + Math.cos(this.time * (0.22 + (i % 4) * 0.065) + i * 2.13) * 0.40) * h;
        const blink = 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(this.time * (1.8 + (i % 5) * 0.4) + i * 2.3), 1.6);
        const glowR = (7 + b * 18) * (0.65 + (i % 3) * 0.25);
        const fg = ctx.createRadialGradient(px, py, 0, px, py, glowR);
        fg.addColorStop(0, `rgba(254, 249, 195, ${(0.92 * blink).toFixed(3)})`);
        fg.addColorStop(0.32, i % 2 === 0 ? `rgba(190, 242, 100, ${(0.70 * blink).toFixed(3)})` : `rgba(74, 222, 128, ${(0.64 * blink).toFixed(3)})`);
        fg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(px, py, glowR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Midground & foreground organic tapered grass blades + tall feathery meadow seed-plumes
      for (let layer = 0; layer < 2; layer++) {
        const count = layer === 0 ? 58 : 76;
        const colA = layer === 0 ? '#091f14' : '#05120b';
        const colB = layer === 0 ? '#0f2f1e' : '#081b11';
        for (let g = 0; g < count; g++) {
          const jitter = Math.sin(g * 19.7 + layer * 7) * 0.008;
          const gx = ((g + 0.5) / count + jitter) * w;
          const gh = h * ((layer === 0 ? 0.18 : 0.13) + ((g * 29 + layer * 13) % 11) * 0.014);
          const sway = Math.sin(this.time * (1.1 + layer * 0.25) + g * 0.42 + layer) * (10 + this.mid * 16);
          const baseW = layer === 0 ? 2.6 : 4.0;
          const tipX = gx + sway;
          const tipY = h - gh;
          const ctrlX = gx + sway * 0.42;
          const ctrlY = h - gh * 0.55;

          // Tapered organic grass blade polygon
          ctx.fillStyle = g % 2 === 0 ? colA : colB;
          ctx.beginPath();
          ctx.moveTo(gx - baseW * 0.5, h + 2);
          ctx.quadraticCurveTo(ctrlX - baseW * 0.22, ctrlY, tipX, tipY);
          ctx.quadraticCurveTo(ctrlX + baseW * 0.22, ctrlY, gx + baseW * 0.5, h + 2);
          ctx.closePath();
          ctx.fill();

          // Occasional wildflower / foxtail grass seed plumes catching faint firefly bounce light
          if ((g * 7 + layer) % 9 === 0) {
            ctx.fillStyle = layer === 0 ? 'rgba(134, 239, 172, 0.20)' : 'rgba(190, 242, 100, 0.14)';
            for (let p = 0; p < 5; p++) {
              const u = 0.72 + p * 0.065;
              const px = (1 - u) * (1 - u) * gx + 2 * (1 - u) * u * ctrlX + u * u * tipX;
              const py = (1 - u) * (1 - u) * h + 2 * (1 - u) * u * ctrlY + u * u * tipY;
              ctx.beginPath();
              ctx.arc(px + (p % 2 === 0 ? -3 : 3), py, 2.2 - p * 0.2, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }
    } else {
      // bio8-nautilus — Iridescent Chambered Nautilus pompilius Cross-Section with Nacre, Septa & Siphuncle
      const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(w, h) * 0.65);
      bg.addColorStop(0, '#0f2030');
      bg.addColorStop(0.55, '#071019');
      bg.addColorStop(1, '#020509');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const nSteps = 92;
      const pts = [];
      for (let i = 0; i <= nSteps; i++) {
        const b = this.bands[i % 32];
        const a = i * 0.165 + this.time * 0.14;
        const rad = Math.exp(i * 0.0355) * (R * 0.036) * (0.94 + b * 0.16);
        pts.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad, a, rad, b });
      }

      // Filled iridescent nacreous pearl chambers between outer whorl and inner whorl
      const siphPts = [];
      for (let i = 21; i <= nSteps; i += 3) {
        const p0 = pts[i - 3];
        const p1 = pts[i];
        const q0 = pts[Math.max(0, i - 21)];
        const q1 = pts[Math.max(0, i - 18)];
        const mx = (p1.x + q1.x) * 0.5;
        const my = (p1.y + q1.y) * 0.5;
        siphPts.push({ x: mx, y: my, b: p1.b });

        const chG = ctx.createLinearGradient(q1.x, q1.y, p1.x, p1.y);
        const mod = (i / 3) % 3;
        const aBase = 0.52 + p1.b * 0.32;
        if (mod === 0) {
          chG.addColorStop(0, `rgba(254, 243, 199, ${aBase.toFixed(2)})`);
          chG.addColorStop(0.55, `rgba(226, 232, 240, ${(aBase * 0.72).toFixed(2)})`);
          chG.addColorStop(1, `rgba(125, 211, 252, ${(aBase * 0.58).toFixed(2)})`);
        } else if (mod === 1) {
          chG.addColorStop(0, `rgba(251, 207, 232, ${(aBase * 0.85).toFixed(2)})`);
          chG.addColorStop(0.55, `rgba(241, 245, 249, ${(aBase * 0.74).toFixed(2)})`);
          chG.addColorStop(1, `rgba(165, 243, 252, ${(aBase * 0.62).toFixed(2)})`);
        } else {
          chG.addColorStop(0, `rgba(165, 243, 252, ${(aBase * 0.82).toFixed(2)})`);
          chG.addColorStop(0.55, `rgba(254, 249, 195, ${(aBase * 0.70).toFixed(2)})`);
          chG.addColorStop(1, `rgba(244, 114, 182, ${(aBase * 0.48).toFixed(2)})`);
        }

        ctx.fillStyle = chG;
        ctx.beginPath();
        ctx.moveTo(q0.x, q0.y);
        ctx.lineTo(q1.x, q1.y);
        ctx.quadraticCurveTo(
          (q1.x + p1.x) * 0.5 + Math.cos(p1.a - 1.15) * p1.rad * 0.14,
          (q1.y + p1.y) * 0.5 + Math.sin(p1.a - 1.15) * p1.rad * 0.14,
          p1.x, p1.y,
        );
        ctx.lineTo(p0.x, p0.y);
        ctx.quadraticCurveTo(
          (q0.x + p0.x) * 0.5 + Math.cos(p0.a - 1.15) * p0.rad * 0.14,
          (q0.y + p0.y) * 0.5 + Math.sin(p0.a - 1.15) * p0.rad * 0.14,
          q0.x, q0.y,
        );
        ctx.closePath();
        ctx.fill();
      }

      // Continuous central siphuncle tube connecting chamber centers
      ctx.strokeStyle = `rgba(253, 224, 138, ${(0.55 + this.mid * 0.35).toFixed(2)})`;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      for (let s = 0; s < siphPts.length; s++) {
        if (s === 0) ctx.moveTo(siphPts[s].x, siphPts[s].y); else ctx.lineTo(siphPts[s].x, siphPts[s].y);
      }
      ctx.stroke();

      // Concave pearlescent septa walls & soft inner glow beads
      for (let i = 18; i <= nSteps; i += 3) {
        const p = pts[i];
        const inner = pts[Math.max(0, i - 18)];
        ctx.strokeStyle = `rgba(255, 251, 235, ${(0.48 + p.b * 0.45).toFixed(3)})`;
        ctx.lineWidth = 1.6 + p.b * 1.6;
        ctx.beginPath();
        ctx.moveTo(inner.x, inner.y);
        ctx.quadraticCurveTo(
          (inner.x + p.x) * 0.5 + Math.cos(p.a - 1.15) * p.rad * 0.14,
          (inner.y + p.y) * 0.5 + Math.sin(p.a - 1.15) * p.rad * 0.14,
          p.x, p.y,
        );
        ctx.stroke();
      }
      for (let s = 0; s < siphPts.length; s++) {
        const sp = siphPts[s];
        ctx.fillStyle = `rgba(56, 189, 248, ${(0.45 + sp.b * 0.55).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(sp.x, sp.y, 1.8 + sp.b * 3.8, 0, Math.PI * 2); ctx.fill();
      }

      // Thick calcium-ivory outer shell rim + chestnut/flame tiger-stripe markings
      ctx.lineWidth = 6.5;
      ctx.strokeStyle = '#f5e6c8';
      ctx.beginPath();
      for (let i = 0; i <= nSteps; i++) {
        if (i === 0) ctx.moveTo(pts[i].x, pts[i].y); else ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.stroke();

      ctx.strokeStyle = '#9a3412';
      ctx.lineWidth = 3.2;
      for (let i = 42; i < nSteps - 1; i += 4) {
        ctx.beginPath();
        ctx.moveTo(pts[i].x, pts[i].y);
        ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
        ctx.stroke();
      }

      // Deep pearl umbilicus center eye
      const umbG = ctx.createRadialGradient(cx, cy, 1, cx, cy, R * 0.08);
      umbG.addColorStop(0, '#fef3c7');
      umbG.addColorStop(0.6, '#7c2d12');
      umbG.addColorStop(1, '#1c1917');
      ctx.fillStyle = umbG;
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.055, 0, Math.PI * 2); ctx.fill();
    }
  }
}
