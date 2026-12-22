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

    // Deterministic subterranean mycorrhizal network, gnarled tree roots & pebbles (zero per-frame alloc)
    this._mycNodes = [];
    this._mycEdges = [];
    this._mycSpores = [];
    this._mycRoots = [];
    this._mycPebbles = [];
    this._initMyceliumNetwork();
  }

  _initMyceliumNetwork() {
    const hash = (n) => {
      const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
      return x - Math.floor(x);
    };
    // 44 organic subterranean mycorrhizal junctions concentrated beneath 3 tree root systems
    const rootCenters = [0.21, 0.52, 0.80];
    for (let i = 0; i < 44; i++) {
      const cluster = rootCenters[i % 3];
      const spread = i < 18 ? 0.17 : 0.34;
      const x = Math.max(0.04, Math.min(0.96, cluster + (hash(i * 19.3 + 2.1) - 0.5) * spread * 2));
      const y = 0.29 + Math.pow(hash(i * 37.7 + 5.3), 0.85) * 0.65;
      const z = 0.38 + hash(i * 53.1 + 1.7) * 0.62;
      this._mycNodes.push({
        x, y, z,
        isHub: i < 12,
        band: i % 32,
        phase: hash(i * 71.9) * Math.PI * 2,
        warm: i % 4 === 0,
      });
    }
    this._mycNodes.sort((a, b) => a.z - b.z);
    const seen = new Set();
    for (let i = 0; i < this._mycNodes.length; i++) {
      const a = this._mycNodes[i];
      const dists = [];
      for (let j = 0; j < this._mycNodes.length; j++) {
        if (i === j) continue;
        const b = this._mycNodes[j];
        const d = Math.hypot(a.x - b.x, (a.y - b.y) * 1.15);
        if (d < 0.25) dists.push({ j, d });
      }
      dists.sort((u, v) => u.d - v.d);
      const deg = a.isHub ? 4 : 3;
      for (let k = 0; k < Math.min(deg, dists.length); k++) {
        const j = dists[k].j;
        const lo = Math.min(i, j);
        const hi = Math.max(i, j);
        const key = `${lo}-${hi}`;
        if (seen.has(key)) continue;
        seen.add(key);
        this._mycEdges.push({
          i: lo,
          j: hi,
          bend: (hash(lo * 43 + hi * 17) - 0.5) * 0.08,
          thick: (this._mycNodes[lo].isHub && this._mycNodes[hi].isHub) ? 2.4 : 1.1,
          phase: hash(lo * 67 + hi * 29) * Math.PI * 2,
          warm: (lo + hi) % 3 === 0,
        });
      }
    }
    for (let s = 0; s < 48; s++) {
      this._mycSpores.push({
        x: hash(s * 13.7 + 4.1),
        y: hash(s * 29.1 + 8.3) * 0.26,
        r: 0.9 + hash(s * 41.3) * 1.8,
        ph: hash(s * 59.7) * Math.PI * 2,
      });
    }

    // Deterministic gnarled recursive branching tree roots descending from the 3 main trunks
    let rSeed = 101;
    const growRoot = (x0, y0, ang, len, thick, depth) => {
      if (depth <= 0 || len < 0.025) return;
      rSeed++;
      const wobble = (hash(rSeed * 19.3) - 0.5) * 0.52;
      const a1 = ang + wobble;
      const x1 = x0 + Math.cos(a1) * len;
      const y1 = y0 + Math.sin(a1) * len * 1.25;
      const cx = (x0 + x1) * 0.5 + (hash(rSeed * 37.1) - 0.5) * len * 0.45;
      const cy = (y0 + y1) * 0.5 + (hash(rSeed * 53.7) - 0.5) * len * 0.25;
      this._mycRoots.push({ x0, y0, cx, cy, x1, y1, thick, depth });

      const children = depth >= 3 ? 2 : (hash(rSeed * 71.3) > 0.35 ? 2 : 1);
      for (let c = 0; c < children; c++) {
        rSeed++;
        const spread = (c === 0 ? -1 : 1) * (0.28 + hash(rSeed * 29.7) * 0.42);
        const biasDown = Math.PI * 0.5;
        const nextAng = a1 * 0.65 + biasDown * 0.35 + spread;
        growRoot(x1, y1, nextAng, len * (0.64 + hash(rSeed * 41.9) * 0.22), thick * 0.62, depth - 1);
      }
    };

    const trunkSpecs = [
      { x: 0.21, baseW: 11.5, len: 0.135 },
      { x: 0.52, baseW: 14.0, len: 0.155 },
      { x: 0.80, baseW: 11.5, len: 0.132 },
    ];
    for (let t = 0; t < trunkSpecs.length; t++) {
      const tr = trunkSpecs[t];
      const baseAngles = [Math.PI * 0.24, Math.PI * 0.42, Math.PI * 0.54, Math.PI * 0.72];
      for (let b = 0; b < baseAngles.length; b++) {
        const offX = (b - 1.5) * 0.012;
        growRoot(tr.x + offX, 0.252, baseAngles[b], tr.len * (b === 1 || b === 2 ? 1.05 : 0.85), tr.baseW * (b === 1 || b === 2 ? 0.95 : 0.72), 4);
      }
    }

    // Buried geological river stones & mineral pebbles in the dark soil strata
    for (let p = 0; p < 58; p++) {
      this._mycPebbles.push({
        x: hash(p * 17.3 + 2.7),
        y: 0.28 + hash(p * 31.9 + 5.1) * 0.69,
        rx: 2.2 + hash(p * 47.7) * 7.5,
        ry: 1.4 + hash(p * 61.3) * 4.2,
        rot: hash(p * 79.1) * Math.PI,
        shade: 18 + Math.floor(hash(p * 97.3) * 24),
      });
    }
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
      // Subterranean Forest Floor Cross-Section — Bioluminescent Mycena Mushrooms,
      // Ancient Tree Taproots, Stratified Loam & Multi-Scale Branching Mycorrhizal Wood-Wide Web
      const horizonY = h * 0.25;

      // 1. Misty Midnight Forest Air Above Horizon
      const airG = ctx.createLinearGradient(0, 0, 0, horizonY + 18);
      airG.addColorStop(0, '#02070c');
      airG.addColorStop(0.58, '#061519');
      airG.addColorStop(1, '#0b221e');
      ctx.fillStyle = airG;
      ctx.fillRect(0, 0, w, horizonY + 20);

      // Subtle distant forest tree trunks in the night mist
      ctx.save();
      for (const tx of [0.11, 0.21, 0.37, 0.52, 0.67, 0.80, 0.91]) {
        const isMain = tx === 0.21 || tx === 0.52 || tx === 0.80;
        const tw = isMain ? w * 0.036 : w * 0.018;
        const trunkG = ctx.createLinearGradient(w * tx - tw, 0, w * tx + tw, 0);
        trunkG.addColorStop(0, isMain ? '#040a0c' : 'rgba(5, 16, 18, 0.55)');
        trunkG.addColorStop(0.65, isMain ? '#0d1c1b' : 'rgba(10, 26, 25, 0.45)');
        trunkG.addColorStop(1, '#03080a');
        ctx.fillStyle = trunkG;
        ctx.fillRect(w * tx - tw * 0.5, 0, tw, horizonY + 14);
      }
      ctx.restore();

      // 2. Stratified Subterranean Soil Cross-Section Below Moss Horizon
      const soilPath = () => {
        ctx.beginPath();
        ctx.moveTo(0, h);
        ctx.lineTo(0, horizonY);
        for (let x = 0; x <= w; x += Math.max(24, w / 28)) {
          const u = x / w;
          const hill = Math.sin(u * Math.PI * 3.2 + 0.4) * 11 + Math.cos(u * Math.PI * 7.5) * 4;
          ctx.lineTo(x, horizonY + hill);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
      };

      const soilG = ctx.createLinearGradient(0, horizonY, 0, h);
      soilG.addColorStop(0.00, '#162018');
      soilG.addColorStop(0.12, '#131612');
      soilG.addColorStop(0.38, '#100e0c');
      soilG.addColorStop(0.72, '#0a0909');
      soilG.addColorStop(1.00, '#040506');
      soilPath();
      ctx.fillStyle = soilG;
      ctx.fill();

      // Subtle layered subterranean soil horizon strata & buried matte river pebbles
      ctx.save();
      soilPath();
      ctx.clip();
      const strata = [
        { yFrac: 0.34, col: 'rgba(42, 33, 24, 0.24)', amp: 14 },
        { yFrac: 0.52, col: 'rgba(30, 26, 22, 0.26)', amp: 18 },
        { yFrac: 0.72, col: 'rgba(20, 22, 24, 0.28)', amp: 15 },
      ];
      for (let st = 0; st < strata.length; st++) {
        const s = strata[st];
        ctx.fillStyle = s.col;
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += Math.max(28, w / 24)) {
          const u = x / w;
          const sy = h * s.yFrac + Math.sin(u * Math.PI * 2.4 + st * 1.7) * s.amp + Math.cos(u * Math.PI * 6.1 + st) * 5;
          ctx.lineTo(x, sy);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();
      }
      for (const pb of this._mycPebbles) {
        ctx.save();
        ctx.translate(pb.x * w, pb.y * h);
        ctx.rotate(pb.rot);
        ctx.fillStyle = `rgba(${pb.shade + 8}, ${pb.shade + 4}, ${pb.shade}, 0.52)`;
        ctx.beginPath();
        ctx.ellipse(0, 0, pb.rx, pb.ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(110, 231, 183, 0.06)';
        ctx.lineWidth = 0.7;
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      // Velvet moss crest rim along the forest floor contour
      ctx.save();
      ctx.beginPath();
      for (let x = 0; x <= w; x += Math.max(18, w / 36)) {
        const u = x / w;
        const hill = Math.sin(u * Math.PI * 3.2 + 0.4) * 11 + Math.cos(u * Math.PI * 7.5) * 4;
        if (x === 0) ctx.moveTo(x, horizonY + hill); else ctx.lineTo(x, horizonY + hill);
      }
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.36)';
      ctx.lineWidth = 4.2;
      ctx.stroke();
      ctx.restore();

      // 3. Gnarled Organic Recursive Branching Ancient Tree Roots Intertwining into the Mycelium
      ctx.save();
      ctx.lineCap = 'round';
      // Flared tree trunk root collars grounding trunks into the mossy soil horizon
      for (const txFrac of [0.21, 0.52, 0.80]) {
        const tx = w * txFrac;
        const ty = horizonY + Math.sin(txFrac * Math.PI * 3.2 + 0.4) * 11;
        const flareG = ctx.createLinearGradient(tx - 38, ty, tx + 38, ty);
        flareG.addColorStop(0, '#120d09');
        flareG.addColorStop(0.5, '#2b2016');
        flareG.addColorStop(1, '#120d09');
        ctx.fillStyle = flareG;
        ctx.beginPath();
        ctx.moveTo(tx - w * 0.018, ty - 14);
        ctx.quadraticCurveTo(tx - w * 0.024, ty + 4, tx - w * 0.042, ty + 14);
        ctx.lineTo(tx + w * 0.042, ty + 14);
        ctx.quadraticCurveTo(tx + w * 0.024, ty + 4, tx + w * 0.018, ty - 14);
        ctx.closePath();
        ctx.fill();
      }

      // Draw recursive crooked root segments from deepest fine rootlets up to gnarled primary roots
      for (let r = 0; r < this._mycRoots.length; r++) {
        const seg = this._mycRoots[r];
        const x0 = seg.x0 * w, y0 = seg.y0 * h;
        const cxR = seg.cx * w, cyR = seg.cy * h;
        const x1 = seg.x1 * w, y1 = seg.y1 * h;

        // Dark bark silhouette shadow
        ctx.strokeStyle = 'rgba(10, 8, 6, 0.88)';
        ctx.lineWidth = seg.thick + 2.2;
        ctx.beginPath();
        ctx.moveTo(x0, y0 + 1.5);
        ctx.quadraticCurveTo(cxR, cyR + 1.5, x1, y1 + 1.5);
        ctx.stroke();

        // Warm textured dark-walnut bark body
        ctx.strokeStyle = seg.depth >= 3 ? 'rgba(54, 40, 28, 0.94)' : 'rgba(44, 33, 24, 0.85)';
        ctx.lineWidth = seg.thick;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(cxR, cyR, x1, y1);
        ctx.stroke();

        // Subtle emerald bioluminescent bounce catchlight on underside of gnarled roots
        ctx.strokeStyle = `rgba(52, 211, 153, ${(0.08 + (4 - seg.depth) * 0.03 + this.energy * 0.12).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.7, seg.thick * 0.18);
        ctx.beginPath();
        ctx.moveTo(x0 + 1, y0 + seg.thick * 0.25);
        ctx.quadraticCurveTo(cxR + 1, cyR + seg.thick * 0.25, x1 + 1, y1 + seg.thick * 0.22);
        ctx.stroke();
      }
      ctx.restore();

      // 4. Sprouting Bioluminescent Mycena Mushroom Fruiting Clusters on the Moss Horizon
      const mushroomClusters = [
        { u: 0.16, count: 3, scale: 0.95 },
        { u: 0.33, count: 4, scale: 1.15 },
        { u: 0.49, count: 3, scale: 0.90 },
        { u: 0.65, count: 4, scale: 1.10 },
        { u: 0.84, count: 3, scale: 0.92 },
      ];
      for (let mc = 0; mc < mushroomClusters.length; mc++) {
        const cl = mushroomClusters[mc];
        const bx = w * cl.u;
        const by = horizonY + Math.sin(cl.u * Math.PI * 3.2 + 0.4) * 11 + Math.cos(cl.u * Math.PI * 7.5) * 4;
        const bVal = this.bands[(mc * 6) % 32];

        // Soft emerald canopy glow pool on the forest floor beneath the cluster
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const mGlow = ctx.createRadialGradient(bx, by - 16, 2, bx, by - 14, (46 + bVal * 32) * cl.scale);
        mGlow.addColorStop(0, `rgba(110, 231, 183, ${(0.28 + bVal * 0.26).toFixed(3)})`);
        mGlow.addColorStop(0.45, `rgba(16, 185, 129, ${(0.12 + bVal * 0.14).toFixed(3)})`);
        mGlow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = mGlow;
        ctx.beginPath();
        ctx.arc(bx, by - 14, (46 + bVal * 32) * cl.scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        for (let m = 0; m < cl.count; m++) {
          const off = (m - (cl.count - 1) * 0.5) * 16 * cl.scale;
          const heightVar = (m === 1 ? 1.25 : m === 2 ? 0.78 : 1.0);
          const sh = (22 * heightVar + (m % 2) * 11 + bVal * 7) * cl.scale;
          const sway = Math.sin(this.time * 1.1 + mc * 2 + m) * 2.5;
          const capX = bx + off * 1.18 + sway;
          const capY = by - sh;
          const capRx = (10 + (m % 2) * 5) * cl.scale;
          const capRy = (7.0 + (m % 2) * 3) * cl.scale;

          // Translucent curved glowing stem
          ctx.strokeStyle = 'rgba(167, 243, 208, 0.78)';
          ctx.lineWidth = 2.0 * cl.scale;
          ctx.beginPath();
          ctx.moveTo(bx + off * 0.65, by + 2);
          ctx.quadraticCurveTo(bx + off * 0.92, by - sh * 0.52, capX, capY + 2);
          ctx.stroke();

          // Luminous translucent parasol mushroom cap with striated gill underside
          const capG = ctx.createRadialGradient(capX, capY - capRy * 0.25, 1, capX, capY, capRx * 1.15);
          capG.addColorStop(0, '#ecfdf5');
          capG.addColorStop(0.52, '#34d399');
          capG.addColorStop(1, '#047857');
          ctx.fillStyle = capG;
          ctx.beginPath();
          ctx.ellipse(capX, capY + 2, capRx, capRy, 0, Math.PI, Math.PI * 2);
          ctx.quadraticCurveTo(capX, capY + capRy * 0.45, capX - capRx, capY + 2);
          ctx.fill();

          // Delicate glowing underside gill striations
          ctx.strokeStyle = 'rgba(236, 253, 245, 0.45)';
          ctx.lineWidth = 0.75;
          for (let g = -2; g <= 2; g++) {
            ctx.beginPath();
            ctx.moveTo(capX, capY + 2);
            ctx.lineTo(capX + g * capRx * 0.34, capY + 2.5);
            ctx.stroke();
          }
          ctx.strokeStyle = 'rgba(209, 250, 229, 0.68)';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.ellipse(capX, capY + 2, capRx, capRy, 0, Math.PI, Math.PI * 2);
          ctx.stroke();
        }
      }

      // 5. Subterranean Multi-Scale Mycorrhizal Hyphae Network & Bidirectional ATP Signals
      const live = new Array(this._mycNodes.length);
      for (let i = 0; i < this._mycNodes.length; i++) {
        const n = this._mycNodes[i];
        live[i] = {
          x: n.x * w + Math.sin(this.time * 0.34 + n.phase) * 5 * n.z,
          y: n.y * h + Math.cos(this.time * 0.28 + n.phase * 1.2) * 4 * n.z,
          z: n.z,
          b: this.bands[n.band],
          isHub: n.isHub,
          warm: n.warm,
          phase: n.phase,
        };
      }

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Delicate hyphae strands & secondary branching capillaries
      for (let e = 0; e < this._mycEdges.length; e++) {
        const edge = this._mycEdges[e];
        const a = live[edge.i];
        const b = live[edge.j];
        const bv = (a.b + b.b) * 0.5;
        const depth = (a.z + b.z) * 0.5;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const bend = edge.bend * Math.min(w, h) + Math.sin(this.time * 0.5 + edge.phase) * 5;
        const mx = (a.x + b.x) * 0.5 + nx * bend;
        const my = (a.y + b.y) * 0.5 + ny * bend;

        // Soft outer bioluminescent sheath
        ctx.strokeStyle = edge.warm
          ? `rgba(251, 191, 36, ${(0.06 * depth + bv * 0.14).toFixed(3)})`
          : `rgba(16, 185, 129, ${(0.08 * depth + bv * 0.18).toFixed(3)})`;
        ctx.lineWidth = (edge.thick * 3.2 + bv * 4.2) * depth;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(mx, my, b.x, b.y);
        ctx.stroke();

        // Crisp primary rhizomorph cord + secondary fine braided capillary
        for (const s of [-1, 1]) {
          const smx = mx + nx * s * 4.5 * depth;
          const smy = my + ny * s * 4.5 * depth;
          ctx.strokeStyle = s < 0
            ? `rgba(110, 231, 183, ${(0.18 * depth + bv * 0.48).toFixed(3)})`
            : `rgba(56, 189, 248, ${(0.12 * depth + bv * 0.36).toFixed(3)})`;
          ctx.lineWidth = (s < 0 ? edge.thick : 0.7) * depth;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.quadraticCurveTo(smx, smy, b.x, b.y);
          ctx.stroke();
        }

        // Bidirectional traveling ATP / carbon-sugar bioluminescent signal packets
        for (let p = 0; p < 2; p++) {
          let u = (this.time * (0.20 + bv * 0.24) + edge.phase + p * 0.5) % 1;
          if (p === 1) u = 1 - u;
          const inv = 1 - u;
          const px = inv * inv * a.x + 2 * inv * u * mx + u * u * b.x;
          const py = inv * inv * a.y + 2 * inv * u * my + u * u * b.y;
          const pr = (2.0 + bv * 3.8) * depth;
          const pg = ctx.createRadialGradient(px, py, 0, px, py, pr * 2.4);
          pg.addColorStop(0, '#ffffff');
          pg.addColorStop(0.35, p === 0 ? 'rgba(56, 189, 248, 0.85)' : 'rgba(251, 191, 36, 0.82)');
          pg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = pg;
          ctx.beginPath();
          ctx.arc(px, py, pr * 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Glowing symbiotic mycorrhizal root-tip junctions + delicate radiating capillary fans
      for (let i = 0; i < live.length; i++) {
        const n = live[i];
        const r = ((n.isHub ? 11 : 6) + n.b * 16) * n.z;
        const ng = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, r * 1.8);
        ng.addColorStop(0, '#ecfdf5');
        ng.addColorStop(0.32, n.warm ? 'rgba(251, 191, 36, 0.72)' : 'rgba(52, 211, 153, 0.78)');
        ng.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = ng;
        ctx.beginPath();
        ctx.arc(n.x, n.y, r * 1.8, 0, Math.PI * 2);
        ctx.fill();

        // Fine root-hair hyphal whiskers radiating outward from hubs
        if (n.isHub) {
          ctx.strokeStyle = `rgba(110, 231, 183, ${(0.18 + n.b * 0.25).toFixed(3)})`;
          ctx.lineWidth = 0.85;
          for (let wIdx = 0; wIdx < 6; wIdx++) {
            const wa = (wIdx / 6) * Math.PI * 2 + n.phase;
            const wl = (14 + n.b * 18) * n.z;
            ctx.beginPath();
            ctx.moveTo(n.x, n.y);
            ctx.quadraticCurveTo(
              n.x + Math.cos(wa + 0.35) * wl * 0.6,
              n.y + Math.sin(wa + 0.35) * wl * 0.6,
              n.x + Math.cos(wa) * wl,
              n.y + Math.sin(wa) * wl,
            );
            ctx.stroke();
          }
        }
      }

      // Drifting bioluminescent spores rising gently through the midnight forest air
      for (const sp of this._mycSpores) {
        const sx = (sp.x * w + Math.sin(this.time * 0.6 + sp.ph) * 18 + w) % w;
        const sy = ((sp.y * h - this.time * 9) % (horizonY + 10) + (horizonY + 10)) % (horizonY + 10);
        const tw = 0.35 + 0.65 * Math.abs(Math.sin(this.time * 1.8 + sp.ph));
        ctx.fillStyle = `rgba(167, 243, 208, ${(tw * (0.42 + this.high * 0.4)).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, sp.r, 0, Math.PI * 2);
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
      // Macro Botanical Phyllotaxis 137.5° Lotus Rosette — Layered Veined Translucent Petals,
      // 13 & 21 Fibonacci Parastichy Nectar Spirals, 360 Sculpted 3D Florets & Golden Pollen
      const bg = ctx.createRadialGradient(cx, cy, R * 0.08, cx, cy, Math.max(w, h) * 0.78);
      bg.addColorStop(0, '#0f2419');
      bg.addColorStop(0.48, '#06110c');
      bg.addColorStop(1, '#020504');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const spin = this.time * 0.095;
      const golden = Math.PI * (3 - Math.sqrt(5)); // 137.507764° Golden Angle

      // Soft backlit botanical macro studio aura behind the rosette
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const auraG = ctx.createRadialGradient(cx, cy, R * 0.15, cx, cy, R * 1.38);
      auraG.addColorStop(0, `rgba(251, 191, 36, ${(0.16 + this.bass * 0.14).toFixed(3)})`);
      auraG.addColorStop(0.45, `rgba(16, 185, 129, ${(0.14 + this.energy * 0.14).toFixed(3)})`);
      auraG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = auraG;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 1. Three Staggered Whorls of Sculpted Botanical Outer Petals with Midrib Venation
      const whorls = [
        { count: 13, r0: R * 0.62, len: R * 0.68, wHalf: R * 0.22, rot: spin * 0.55, cBase: '#052e16', cMid: '#065f46', cTip: '#34d399', rim: 'rgba(110, 231, 183, 0.42)' },
        { count: 13, r0: R * 0.52, len: R * 0.56, wHalf: R * 0.18, rot: spin * 0.55 + Math.PI / 13, cBase: '#064e3b', cMid: '#0d9488', cTip: '#67e8f9', rim: 'rgba(165, 243, 252, 0.46)' },
        { count: 21, r0: R * 0.42, len: R * 0.40, wHalf: R * 0.11, rot: -spin * 0.35, cBase: '#14532d', cMid: '#10b981', cTip: '#fde68a', rim: 'rgba(254, 240, 138, 0.48)' },
      ];
      for (let wi = 0; wi < whorls.length; wi++) {
        const wh = whorls[wi];
        for (let k = 0; k < wh.count; k++) {
          const a = (k / wh.count) * Math.PI * 2 + wh.rot;
          const b = this.bands[(k * 2 + wi * 7) % 32];
          const pLen = wh.len * (0.94 + b * 0.18);
          const pW = wh.wHalf * (0.94 + b * 0.08);

          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(a);

          // Cast soft shadow underneath each overlapping botanical petal for 3D depth
          ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
          ctx.beginPath();
          ctx.moveTo(wh.r0, 4);
          ctx.bezierCurveTo(wh.r0 + pLen * 0.35, -pW + 4, wh.r0 + pLen * 0.78, -pW * 0.52 + 4, wh.r0 + pLen + 3, 4);
          ctx.bezierCurveTo(wh.r0 + pLen * 0.78, pW * 0.52 + 4, wh.r0 + pLen * 0.35, pW + 4, wh.r0, 4);
          ctx.closePath();
          ctx.fill();

          // Pointed curved botanical petal body with subsurface translucent gradient
          const pg = ctx.createLinearGradient(wh.r0, 0, wh.r0 + pLen, 0);
          pg.addColorStop(0, wh.cBase);
          pg.addColorStop(0.55, wh.cMid);
          pg.addColorStop(1, wh.cTip);
          ctx.fillStyle = pg;
          ctx.beginPath();
          ctx.moveTo(wh.r0, 0);
          ctx.bezierCurveTo(wh.r0 + pLen * 0.35, -pW, wh.r0 + pLen * 0.78, -pW * 0.50, wh.r0 + pLen, 0);
          ctx.bezierCurveTo(wh.r0 + pLen * 0.78, pW * 0.50, wh.r0 + pLen * 0.35, pW, wh.r0, 0);
          ctx.closePath();
          ctx.fill();

          // Backlit translucent rim & delicate central midrib + lateral leaf veins
          ctx.strokeStyle = wh.rim;
          ctx.lineWidth = 1.1;
          ctx.stroke();

          ctx.strokeStyle = 'rgba(236, 253, 245, 0.24)';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(wh.r0 + 4, 0);
          ctx.lineTo(wh.r0 + pLen * 0.90, 0);
          for (const vFrac of [0.32, 0.54, 0.72]) {
            const vx = wh.r0 + pLen * vFrac;
            const vy = pW * (1 - vFrac * 0.75) * 0.65;
            ctx.moveTo(vx, 0);
            ctx.lineTo(vx + pLen * 0.14, -vy);
            ctx.moveTo(vx, 0);
            ctx.lineTo(vx + pLen * 0.14, vy);
          }
          ctx.stroke();
          ctx.restore();
        }
      }

      // 2. Precompute 340 Golden-Angle Phyllotaxis Floret Coordinates
      const total = 340;
      const fx = new Float32Array(total);
      const fy = new Float32Array(total);
      const fa = new Float32Array(total);
      const fb = new Float32Array(total);
      for (let i = 0; i < total; i++) {
        const u = (i + 0.5) / total;
        const b = this.bands[i % 32];
        const rad = Math.sqrt(u) * R * (0.86 + b * 0.08 + this.bass * 0.03);
        const a = i * golden + spin;
        fx[i] = cx + Math.cos(a) * rad;
        fy[i] = cy + Math.sin(a) * rad;
        fa[i] = a;
        fb[i] = b;
      }

      // 3. Illuminated 13- & 21-Spiral Fibonacci Parastichy Nectar Vein Lattice
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const step of [13, 21]) {
        ctx.strokeStyle = step === 13
          ? `rgba(251, 191, 36, ${(0.11 + this.mid * 0.16).toFixed(3)})`
          : `rgba(52, 211, 153, ${(0.10 + this.high * 0.15).toFixed(3)})`;
        ctx.lineWidth = step === 13 ? 1.15 : 0.9;
        ctx.beginPath();
        for (let i = 0; i < total - step; i++) {
          ctx.moveTo(fx[i], fy[i]);
          ctx.lineTo(fx[i + step], fy[i + step]);
        }
        ctx.stroke();
      }
      ctx.restore();

      // 4. Render 340 Sculpted 3D Botanical Phyllotaxis Florets (Outer-to-Inner Overlap!)
      for (let i = total - 1; i >= 0; i--) {
        const u = (i + 0.5) / total;
        const b = fb[i];
        const px = fx[i];
        const py = fy[i];
        const a = fa[i];
        const len = (4.2 + Math.pow(u, 0.72) * 14.5) * (0.92 + b * 0.34);
        const wid = len * (0.56 - u * 0.12);

        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(a);

        // Grounding contact shadow beneath each botanical bract/floret
        ctx.fillStyle = 'rgba(2, 10, 6, 0.55)';
        ctx.beginPath();
        ctx.ellipse(-1.5, 2.2, len * 0.65, wid * 0.62, 0, 0, Math.PI * 2);
        ctx.fill();

        // Pointed almond-shaped botanical seed/floret with 3-stop organic depth shading
        const fg = ctx.createLinearGradient(-len * 0.6, -wid * 0.4, len * 0.8, wid * 0.4);
        if (u < 0.18) {
          // Inner blazing golden-amber pollen anthers
          fg.addColorStop(0, '#92400e');
          fg.addColorStop(0.55, '#fbbf24');
          fg.addColorStop(1, '#fffbeb');
        } else if (u < 0.52) {
          // Mid-zone sunlit chartreuse-gold nectar florets
          fg.addColorStop(0, '#065f46');
          fg.addColorStop(0.52, '#34d399');
          fg.addColorStop(1, '#fef08a');
        } else {
          // Outer lush jade-teal & cyan-tipped succulent bracts
          fg.addColorStop(0, '#042f2e');
          fg.addColorStop(0.52, '#0d9488');
          fg.addColorStop(1, '#67e8f9');
        }
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(-len * 0.55, 0);
        ctx.quadraticCurveTo(0, -wid, len * 0.78, 0);
        ctx.quadraticCurveTo(0, wid, -len * 0.55, 0);
        ctx.closePath();
        ctx.fill();

        // Crisp translucent rim highlight + specular morning dewdrop fleck on energized seeds
        ctx.strokeStyle = u < 0.25 ? 'rgba(255, 251, 235, 0.48)' : 'rgba(167, 243, 208, 0.34)';
        ctx.lineWidth = 0.75;
        ctx.stroke();

        if (b > 0.28 || i % 7 === 0) {
          ctx.fillStyle = `rgba(255, 255, 255, ${(0.35 + b * 0.55).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(len * 0.22, -wid * 0.16, Math.max(1.0, wid * 0.20), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 5. Incandescent Golden Pollen Center Core & Drifting Botanical Spores
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const coreG = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * (0.24 + this.bass * 0.08));
      coreG.addColorStop(0, '#fffbeb');
      coreG.addColorStop(0.35, `rgba(251, 191, 36, ${(0.65 + this.bass * 0.3).toFixed(3)})`);
      coreG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = coreG;
      ctx.beginPath();
      ctx.arc(cx, cy, R * (0.24 + this.bass * 0.08), 0, Math.PI * 2);
      ctx.fill();

      for (let s = 0; s < 32; s++) {
        const sa = s * golden + this.time * 0.18;
        const sr = R * (0.75 + ((s * 0.17 + this.time * 0.06) % 0.65));
        const sx = cx + Math.cos(sa) * sr;
        const sy = cy + Math.sin(sa) * sr;
        const alpha = Math.sin(((sr / R - 0.75) / 0.65) * Math.PI) * (0.35 + this.high * 0.45);
        ctx.fillStyle = s % 2 === 0 ? `rgba(254, 240, 138, ${Math.max(0, alpha).toFixed(3)})` : `rgba(110, 231, 183, ${Math.max(0, alpha).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, 1.4 + (s % 3) * 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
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
