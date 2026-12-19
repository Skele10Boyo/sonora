import { extractLogBands } from './dynamics-tuner.js';

export class KineticSculptureSuite {
  constructor() {
    this.time = 0;
    this.walkPhase = 0;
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
      minHz: 24, maxHz: 19000, attack: 38, release: 11, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;
    this.walkPhase += safeDt * (1.8 + this.energy * 2.2);
  }

  _drawGalleryBackdrop(ctx, w, h, top = '#11141c', bot = '#05060a') {
    const g = ctx.createRadialGradient(w * 0.5, h * 0.32, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    g.addColorStop(0, top);
    g.addColorStop(1, bot);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);
    const cx = w * 0.5;
    const cy = h * 0.5;
    const R = Math.min(w, h) * 0.39;

    if (mode === 'kin8-calder') {
      // Alexander Calder Gallery Kinetic Mobile — sculptural sheet-metal biomorphic fins & gallery shadows
      this._drawGalleryBackdrop(ctx, w, h, '#1b1d22', '#0b0c10');
      const a0 = Math.sin(this.time * 0.65) * (0.16 + this.bass * 0.32);
      const topY = h * 0.22;
      const ax1 = cx + Math.cos(a0) * R * 0.90;
      const ay1 = topY + Math.sin(a0) * 38;
      const ax2 = cx - Math.cos(a0) * R * 0.72;
      const ay2 = topY - Math.sin(a0) * 38;

      const a1 = Math.cos(this.time * 0.95) * (0.22 + this.high * 0.36);
      const bx1 = ax1 + Math.cos(a1) * R * 0.48;
      const by1 = ay1 + 74 + Math.sin(a1) * 28;
      const bx2 = ax1 - Math.cos(a1) * R * 0.46;
      const by2 = ay1 + 74 - Math.sin(a1) * 28;

      // Soft cast wall shadow offset behind the mobile
      ctx.save();
      ctx.translate(18, 22);
      ctx.strokeStyle = 'rgba(0,0,0,0.28)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx, 0); ctx.lineTo(cx, topY);
      ctx.moveTo(ax2, ay2); ctx.lineTo(ax1, ay1);
      ctx.moveTo(ax1, ay1); ctx.lineTo(ax1, ay1 + 74);
      ctx.moveTo(bx2, by2); ctx.lineTo(bx1, by1);
      ctx.stroke();
      ctx.restore();

      // Matte-black steel wire armatures
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx, 0); ctx.lineTo(cx, topY);
      ctx.moveTo(ax2, ay2); ctx.lineTo(ax1, ay1);
      ctx.moveTo(ax2, ay2); ctx.lineTo(ax2, ay2 + 64);
      ctx.moveTo(ax1, ay1); ctx.lineTo(ax1, ay1 + 74);
      ctx.moveTo(bx2, by2); ctx.lineTo(bx1, by1);
      ctx.moveTo(bx1, by1); ctx.lineTo(bx1, by1 + 48);
      ctx.moveTo(bx2, by2); ctx.lineTo(bx2, by2 + 52);
      ctx.stroke();

      // Sculptural painted sheet-metal biomorphic fins (vermilion, cadmium yellow, cobalt, bone)
      const drawFin = (x, y, rx, ry, rot, col) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(-rx, 0);
        ctx.bezierCurveTo(-rx * 0.5, -ry * 1.1, rx * 0.8, -ry * 0.9, rx, 0);
        ctx.bezierCurveTo(rx * 0.7, ry * 0.85, -rx * 0.6, ry * 0.75, -rx, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };
      drawFin(ax2, ay2 + 78, 34 + this.bass * 26, 22 + this.bass * 14, -0.25 + a0, '#dc2626');
      drawFin(bx1, by1 + 60, 24 + this.energy * 20, 16 + this.mid * 12, 0.35 + a1, '#eab308');
      drawFin(bx2, by2 + 64, 22 + this.high * 18, 15 + this.high * 10, -0.4 - a1, '#2563eb');
      drawFin(cx, topY + 28, 18 + this.mid * 14, 12, a0 * 0.5, '#f1f5f9');
    } else if (mode === 'kin8-strandbeest') {
      // Theo Jansen PVC-Tube Articulated Coastal Strandbeest Walker (smooth walkPhase!)
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#0c1624');
      sky.addColorStop(0.72, '#1d2738');
      sky.addColorStop(0.75, '#2b251c');
      sky.addColorStop(1, '#12100d');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      const hy = h * 0.76;
      const spineY = cy - R * 0.18;
      // Central bamboo/PVC spine truss + wind sails
      ctx.strokeStyle = '#d6c69c';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(w * 0.14, spineY);
      ctx.lineTo(w * 0.86, spineY);
      ctx.stroke();

      for (let i = 0; i < 8; i++) {
        const bx = w * 0.16 + (i / 7) * w * 0.68;
        const b = this.bands[i * 4];
        const ph = this.walkPhase + i * 0.85;
        const crankX = bx + Math.cos(ph) * 26;
        const crankY = spineY + Math.sin(ph) * 20;
        const kneeX = bx + Math.cos(ph - 0.7) * 48;
        const kneeY = spineY + 62 + Math.sin(ph - 0.7) * 24;
        const footX = bx + Math.cos(ph + 0.6) * 56;
        const footY = hy - Math.max(0, Math.sin(ph + 0.6) * (36 + b * 48));

        // Translucent billowing ripstop nylon wind-sail above spine
        const sailH = 44 + b * 54;
        ctx.fillStyle = 'rgba(248, 250, 252, 0.14)';
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.36)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(bx - 16, spineY);
        ctx.quadraticCurveTo(bx + Math.sin(ph) * 14, spineY - sailH, bx + 16, spineY);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Jansen triangular tube linkage legs
        ctx.strokeStyle = i % 2 === 0 ? '#e7dec5' : '#eab308';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(bx, spineY);
        ctx.lineTo(crankX, crankY);
        ctx.lineTo(kneeX, kneeY);
        ctx.lineTo(bx, spineY);
        ctx.moveTo(kneeX, kneeY);
        ctx.lineTo(footX, footY);
        ctx.lineTo(crankX, crankY);
        ctx.stroke();

        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(crankX, crankY, 3.8, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (mode === 'kin8-ferrocrown') {
      // Glossy Obsidian Ferrofluid Rosensweig Magnetic Crown with Metallic Specular Rim
      this._drawGalleryBackdrop(ctx, w, h, '#141923', '#040508');
      for (let ring = 4; ring >= 0; ring--) {
        const baseR = R * (0.28 + ring * 0.14);
        ctx.beginPath();
        for (let i = 0; i <= 96; i++) {
          const a = (i / 96) * Math.PI * 2;
          const b = this.bands[i % 32];
          const spike = Math.pow(Math.max(0, Math.sin(a * 12 + this.time * 1.8 + ring * 0.4)), 3) * (18 + b * 66);
          const rx = cx + Math.cos(a) * (baseR + spike);
          const ry = cy + Math.sin(a) * (baseR + spike);
          if (i === 0) ctx.moveTo(rx, ry); else ctx.lineTo(rx, ry);
        }
        ctx.closePath();
        const fg = ctx.createRadialGradient(cx - baseR * 0.25, cy - baseR * 0.3, 4, cx, cy, baseR * 1.3);
        fg.addColorStop(0, ring === 0 ? '#334155' : '#1e293b');
        fg.addColorStop(0.55, '#090d14');
        fg.addColorStop(1, '#020408');
        ctx.fillStyle = fg;
        ctx.fill();
        ctx.strokeStyle = ring === 0 ? 'rgba(241, 245, 249, 0.85)' : 'rgba(148, 163, 184, 0.45)';
        ctx.lineWidth = ring === 0 ? 2.4 : 1.4;
        ctx.stroke();
      }
    } else if (mode === 'kin8-mercury') {
      // Liquid Chrome Mercury Standing Wavefront + Specular Metallic Beads
      this._drawGalleryBackdrop(ctx, w, h, '#171c26', '#05070c');
      // Continuous reflective chrome wave surface
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i <= 64; i++) {
        const x = (i / 64) * w;
        const b = this.bands[i % 32];
        const y = cy + Math.sin(i * 0.28 + this.time * 3.0) * (18 + b * 64);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      const mg = ctx.createLinearGradient(0, cy - 80, 0, h);
      mg.addColorStop(0, '#f8fafc');
      mg.addColorStop(0.18, '#64748b');
      mg.addColorStop(0.55, '#1e293b');
      mg.addColorStop(1, '#090c12');
      ctx.fillStyle = mg;
      ctx.fill();

      // Levitating chrome specular droplets
      for (let i = 0; i < 36; i++) {
        const x = ((i + 0.5) / 36) * w;
        const b = this.bands[i % 32];
        const y = cy - 20 + Math.sin(i * 0.42 + this.time * 3.2) * (16 + b * 74) - b * 45;
        const dr = 4.5 + b * 11;
        const dg = ctx.createRadialGradient(x - dr * 0.32, y - dr * 0.32, 0.5, x, y, dr);
        dg.addColorStop(0, '#ffffff');
        dg.addColorStop(0.45, '#94a3b8');
        dg.addColorStop(1, '#1e293b');
        ctx.fillStyle = dg;
        ctx.beginPath();
        ctx.arc(x, y, dr, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (mode === 'kin8-origami') {
      // Miura-Ori Architectural Folding Acoustic Facets with Directional Light Shading
      this._drawGalleryBackdrop(ctx, w, h, '#101622', '#05070c');
      const cols = 12, rows = 6;
      const cw = (w * 0.84) / cols, ch = (h * 0.72) / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const b = this.bands[(r * 4 + c * 2) % 32];
          const sx = w * 0.08 + c * cw;
          const sy = h * 0.14 + r * ch;
          const dir = (r + c) % 2 === 0 ? 1 : -1;
          const fold = dir * (6 + b * 20);
          const lum = dir > 0 ? Math.round(42 + b * 95) : Math.round(24 + b * 55);
          ctx.fillStyle = `rgb(${lum}, ${lum + 14}, ${lum + 32})`;
          ctx.strokeStyle = `rgba(125, 211, 252, ${(0.25 + b * 0.55).toFixed(3)})`;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(sx + fold, sy);
          ctx.lineTo(sx + cw + fold, sy + fold * 0.45);
          ctx.lineTo(sx + cw - fold, sy + ch);
          ctx.lineTo(sx - fold, sy + ch - fold * 0.45);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }
    } else if (mode === 'kin8-prism') {
      // Live Optical Crown-Glass Prism on M6 Optical Breadboard Splitting Collimated Laser into 14 Dispersed Spectral Rays
      this._drawGalleryBackdrop(ctx, w, h, '#101522', '#03050a');

      // Subtle perspective M6 anodized optical breadboard floor grid
      const benchY = cy + R * 0.56;
      const benchG = ctx.createLinearGradient(0, benchY, 0, h);
      benchG.addColorStop(0, '#0d121d');
      benchG.addColorStop(1, '#04060b');
      ctx.fillStyle = benchG;
      ctx.fillRect(0, benchY, w, h - benchY);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      for (let gx = -8; gx <= 8; gx++) {
        ctx.beginPath();
        ctx.moveTo(cx + gx * (w * 0.055), benchY);
        ctx.lineTo(cx + gx * (w * 0.13), h);
        ctx.stroke();
      }
      for (let gy = 0; gy < 5; gy++) {
        const yL = benchY + Math.pow(gy / 4, 1.5) * (h - benchY);
        ctx.beginPath();
        ctx.moveTo(0, yL);
        ctx.lineTo(w, yL);
        ctx.stroke();
      }

      const pr = R * 0.58;
      const tilt = Math.sin(this.time * 0.45) * 0.08;
      const topX = cx + Math.sin(tilt) * pr * 0.18;
      const topY = cy - pr * 0.88;
      const rightX = cx + pr * 0.92;
      const rightY = cy + pr * 0.68;
      const leftX = cx - pr * 0.92;
      const leftY = cy + pr * 0.68;
      const entryX = cx - pr * 0.44;
      const entryY = cy - pr * 0.02;
      const exitX = cx + pr * 0.44;
      const exitY = cy - pr * 0.04;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      // Incoming collimated white coherent laser beam + atmospheric glow
      const inGlow = ctx.createLinearGradient(0, cy + 44, entryX, entryY);
      inGlow.addColorStop(0, 'rgba(226, 232, 240, 0.25)');
      inGlow.addColorStop(1, `rgba(255, 255, 255, ${(0.85 + this.bass * 0.15).toFixed(3)})`);
      ctx.strokeStyle = inGlow;
      ctx.lineWidth = 12 + this.bass * 12;
      ctx.beginPath();
      ctx.moveTo(0, cy + 44);
      ctx.lineTo(entryX, entryY);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.6 + this.bass * 2.8;
      ctx.beginPath();
      ctx.moveTo(0, cy + 44);
      ctx.lineTo(entryX, entryY);
      ctx.stroke();

      // 14 physically dispersed CIE spectral rays undulating dynamically with live FFT bands
      const specColors = [
        '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e', '#10b981',
        '#14b8a6', '#06b6d4', '#0ea5e9', '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7',
      ];
      for (let i = 0; i < specColors.length; i++) {
        const u = i / (specColors.length - 1);
        const b = this.bands[Math.floor(u * 28)];
        const cauchy = Math.pow(u, 1.24);
        const exY = exitY - 12 + u * 26;
        const endY = cy - R * 0.56 + cauchy * R * 1.52 + Math.sin(this.time * 1.9 + i * 0.6) * (4 + b * 22);
        // Internal refracted bridge through crystal
        ctx.strokeStyle = specColors[i] + '55';
        ctx.lineWidth = 2.2 + b * 3.5;
        ctx.beginPath();
        ctx.moveTo(entryX, entryY);
        ctx.lineTo(exitX, exY);
        ctx.stroke();
        // Emerging dispersed beam
        const rg = ctx.createLinearGradient(exitX, exY, w, endY);
        rg.addColorStop(0, specColors[i] + 'ee');
        rg.addColorStop(0.6, specColors[i] + '88');
        rg.addColorStop(1, specColors[i] + '14');
        ctx.strokeStyle = rg;
        ctx.lineWidth = 3.2 + b * 12;
        ctx.beginPath();
        ctx.moveTo(exitX, exY);
        ctx.lineTo(w, endY);
        ctx.stroke();
      }
      ctx.restore();

      // Sculpted 3D Beveled Flint-Glass Equilateral Prism Body with Fresnel Rim & Internal Caustic Spine
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(topX, topY);
      ctx.lineTo(rightX, rightY);
      ctx.lineTo(leftX, leftY);
      ctx.closePath();
      const glassG = ctx.createLinearGradient(leftX, topY, rightX, rightY);
      glassG.addColorStop(0, 'rgba(224, 242, 254, 0.24)');
      glassG.addColorStop(0.45, 'rgba(56, 189, 248, 0.08)');
      glassG.addColorStop(0.55, 'rgba(248, 250, 252, 0.16)');
      glassG.addColorStop(1, 'rgba(14, 165, 233, 0.22)');
      ctx.fillStyle = glassG;
      ctx.fill();
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.88)';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      // 3D vertical inner bevel spine & specular contact flare
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(topX, topY);
      ctx.lineTo(cx + Math.sin(tilt) * 14, rightY);
      ctx.stroke();
      ctx.restore();
    } else if (mode === 'kin8-orrery') {
      // Clockwork Brass Heliocentric Mechanical Orrery + Engraved Ecliptic Ring
      this._drawGalleryBackdrop(ctx, w, h, '#17120c', '#050403');
      // Outer engraved brass zodiac dial ring
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.42)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.06, 0, Math.PI * 2);
      ctx.stroke();
      for (let t = 0; t < 72; t++) {
        const a = (t / 72) * Math.PI * 2;
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)';
        ctx.lineWidth = t % 6 === 0 ? 1.8 : 0.8;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * R * 1.01, cy + Math.sin(a) * R * 1.01);
        ctx.lineTo(cx + Math.cos(a) * R * 1.09, cy + Math.sin(a) * R * 1.09);
        ctx.stroke();
      }
      // Central glowing brass sun sphere
      const sunG = ctx.createRadialGradient(cx - 5, cy - 5, 2, cx, cy, 24 + this.bass * 12);
      sunG.addColorStop(0, '#fffbeb');
      sunG.addColorStop(0.5, '#f59e0b');
      sunG.addColorStop(1, '#78350f');
      ctx.fillStyle = sunG;
      ctx.beginPath();
      ctx.arc(cx, cy, 22 + this.bass * 10, 0, Math.PI * 2);
      ctx.fill();

      for (let p = 1; p <= 6; p++) {
        const orbR = R * (0.20 + p * 0.135);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.25)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(cx, cy, orbR, 0, Math.PI * 2);
        ctx.stroke();
        const a = this.walkPhase * (0.45 / Math.sqrt(p)) + p * 1.15;
        const b = this.bands[(p * 4) % 32];
        const px = cx + Math.cos(a) * orbR;
        const py = cy + Math.sin(a) * orbR;
        // Brass cantilever arm from center hub
        ctx.strokeStyle = 'rgba(180, 120, 42, 0.42)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(px, py);
        ctx.stroke();
        const pr2 = 6 + b * 11;
        const pg = ctx.createRadialGradient(px - pr2 * 0.3, py - pr2 * 0.3, 1, px, py, pr2);
        pg.addColorStop(0, '#fef3c7');
        pg.addColorStop(0.55, p % 2 ? '#d97706' : '#0284c7');
        pg.addColorStop(1, '#0f172a');
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(px, py, pr2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (mode === 'kin8-maglev') {
      // Superconducting YBCO Meissner Levitation Cryostat, Liquid-Nitrogen Plumes & Flux-Pinned Toroid Rings
      this._drawGalleryBackdrop(ctx, w, h, '#0b1526', '#02050b');

      // Machined titanium & brushed-copper cryogenic pedestal resting on dark optical table
      const pedY = cy + R * 0.60;
      const pedRx = R * 0.88;
      const tableG = ctx.createLinearGradient(0, pedY, 0, h);
      tableG.addColorStop(0, '#0c1322');
      tableG.addColorStop(1, '#03050a');
      ctx.fillStyle = tableG;
      ctx.fillRect(0, pedY, w, h - pedY);

      // Brushed metallic cryostat base cylinder
      const cylG = ctx.createLinearGradient(cx - pedRx, pedY, cx + pedRx, pedY);
      cylG.addColorStop(0, '#0f172a');
      cylG.addColorStop(0.28, '#475569');
      cylG.addColorStop(0.5, '#cbd5e1');
      cylG.addColorStop(0.75, '#334155');
      cylG.addColorStop(1, '#090d16');
      ctx.fillStyle = cylG;
      ctx.beginPath();
      ctx.ellipse(cx, pedY + 26, pedRx, pedRx * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(cx - pedRx, pedY - 6, pedRx * 2, 32);
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.ellipse(cx, pedY - 6, pedRx, pedRx * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Swirling cryogenic liquid-nitrogen vapor mist pouring off the pedestal
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let m = 0; m < 10; m++) {
        const ang = (m / 10) * Math.PI * 2 + this.time * 0.45;
        const mx = cx + Math.cos(ang) * pedRx * 0.65;
        const my = pedY - 6 + Math.sin(ang) * pedRx * 0.14;
        const mr = R * (0.28 + (m % 3) * 0.08 + this.bass * 0.12);
        const mistG = ctx.createRadialGradient(mx, my, 2, mx, my, mr);
        mistG.addColorStop(0, `rgba(186, 230, 253, ${(0.12 + this.bass * 0.12).toFixed(3)})`);
        mistG.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = mistG;
        ctx.beginPath();
        ctx.ellipse(mx, my, mr, mr * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Vertical Meissner magnetic flux field lines arching between cryostat & levitating rings
      for (let f = -4; f <= 4; f++) {
        const fx = cx + f * (R * 0.18);
        const curve = f * (R * 0.22);
        ctx.strokeStyle = `rgba(56, 189, 248, ${(0.14 + this.energy * 0.22).toFixed(3)})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(fx, pedY - 8);
        ctx.quadraticCurveTo(fx + curve, cy - R * 0.1, cx + f * (R * 0.08), cy - R * 0.72);
        ctx.stroke();
      }
      ctx.restore();

      // 9 3D Beveled Metallic Superconducting Levitating Toroid Rings + Orbiting Flux Nodes
      for (let i = 8; i >= 0; i--) {
        const b = this.bands[Math.min(31, i * 3 + 2)];
        const hover = Math.sin(this.time * 1.9 + i * 0.55) * 7;
        const y = pedY - 38 - i * (R * 0.125) - b * 34 + hover;
        const rx2 = R * (0.78 - i * 0.052) + b * 12;
        const ry2 = rx2 * 0.24;

        // Soft plasma Meissner halo
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = i % 2 ? `rgba(129, 140, 248, ${(0.28 + b * 0.52).toFixed(3)})` : `rgba(56, 189, 248, ${(0.28 + b * 0.52).toFixed(3)})`;
        ctx.lineWidth = 7 + b * 6;
        ctx.beginPath();
        ctx.ellipse(cx, y, rx2, ry2, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        // Brushed titanium metallic ring body + specular rim
        const ringG = ctx.createLinearGradient(cx - rx2, y, cx + rx2, y);
        ringG.addColorStop(0, '#38bdf8');
        ringG.addColorStop(0.35, '#f8fafc');
        ringG.addColorStop(0.65, i % 2 ? '#818cf8' : '#0284c7');
        ringG.addColorStop(1, '#e0f2fe');
        ctx.strokeStyle = ringG;
        ctx.lineWidth = 3.2 + b * 2.2;
        ctx.beginPath();
        ctx.ellipse(cx, y, rx2, ry2, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Flux-pinned luminous quantum node orbiting on each ring
        const na = this.walkPhase * (0.8 + i * 0.12) * (i % 2 ? -1 : 1) + i;
        const nx = cx + Math.cos(na) * rx2;
        const ny = y + Math.sin(na) * ry2;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(nx, ny, 2.5 + b * 3.5, 0, Math.PI * 2); ctx.fill();
      }
    } else if (mode === 'kin8-harmonograph') {
      // Victorian Brass Dual-Pendulum Mechanical Harmonograph on Dark-Walnut Plinth & Engraved Drafting Disc
      this._drawGalleryBackdrop(ctx, w, h, '#19140e', '#060504');

      // Turned mahogany bezel & recessed charcoal-parchment drafting platen
      const discR = R * 1.02;
      const woodG = ctx.createRadialGradient(cx, cy, discR * 0.94, cx, cy, discR * 1.12);
      woodG.addColorStop(0, '#452412');
      woodG.addColorStop(0.55, '#2b150a');
      woodG.addColorStop(1, '#120804');
      ctx.fillStyle = woodG;
      ctx.beginPath(); ctx.arc(cx, cy, discR * 1.12, 0, Math.PI * 2); ctx.fill();

      const paperG = ctx.createRadialGradient(cx, cy, 10, cx, cy, discR);
      paperG.addColorStop(0, '#13161e');
      paperG.addColorStop(0.75, '#0b0e14');
      paperG.addColorStop(1, '#07090d');
      ctx.fillStyle = paperG;
      ctx.beginPath(); ctx.arc(cx, cy, discR, 0, Math.PI * 2); ctx.fill();

      // Engraved brass azimuth degree ring ticks around the drafting table
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.36)';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(cx, cy, discR * 1.03, 0, Math.PI * 2); ctx.stroke();
      for (let d = 0; d < 72; d++) {
        const a = (d / 72) * Math.PI * 2;
        const rIn = discR * (d % 6 === 0 ? 0.96 : 0.99);
        ctx.strokeStyle = d % 6 === 0 ? 'rgba(251, 191, 36, 0.45)' : 'rgba(251, 191, 36, 0.18)';
        ctx.lineWidth = d % 6 === 0 ? 1.5 : 0.8;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn);
        ctx.lineTo(cx + Math.cos(a) * discR * 1.03, cy + Math.sin(a) * discR * 1.03);
        ctx.stroke();
      }

      // Multi-pass luminous archival cyan & gold damped Lissajous ink tracery
      const f1 = 2 + Math.round(this.bass * 2);
      const f2 = 3 + Math.round(this.high * 2);
      const ph1 = this.time * 0.78;
      const ph2 = -this.time * 0.62;
      let penX = cx, penY = cy;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let pass = 0; pass < 2; pass++) {
        ctx.beginPath();
        const phaseShift = pass * 0.42;
        for (let i = 0; i <= 380; i++) {
          const u = i / 380;
          const tt = u * Math.PI * 2 * 4.5;
          const damp = Math.exp(-tt * 0.042);
          const b = this.bands[i % 32];
          const amp = discR * (0.82 + b * 0.12) * damp;
          const rx = cx + Math.sin(tt * f1 + ph1 + phaseShift) * amp + Math.cos(tt * (f2 - 1) - ph2) * amp * 0.16;
          const ry = cy + Math.cos(tt * f2 + ph2 - phaseShift) * amp + Math.sin(tt * f1 + ph1) * amp * 0.16;
          if (i === 0) {
            ctx.moveTo(rx, ry);
            if (pass === 0) { penX = rx; penY = ry; }
          } else {
            ctx.lineTo(rx, ry);
          }
        }
        ctx.strokeStyle = pass === 0 ? 'rgba(56, 189, 248, 0.78)' : 'rgba(251, 191, 36, 0.48)';
        ctx.lineWidth = pass === 0 ? 1.8 : 1.2;
        ctx.stroke();
      }
      ctx.restore();

      // Articulated machined brass gimbal arms & precision stylus pen nib tracking live drawing tip
      const p1x = cx + Math.sin(this.time * 1.1) * (R * 0.45), p1y = Math.max(18, cy - discR * 1.14);
      const p2x = Math.max(24, cx - discR * 1.18), p2y = cy + Math.cos(this.time * 1.35) * (R * 0.36);
      const brassStroke = ctx.createLinearGradient(p2x, p1y, penX, penY);
      brassStroke.addColorStop(0, '#92400e');
      brassStroke.addColorStop(0.5, '#fde68a');
      brassStroke.addColorStop(1, '#d97706');
      ctx.strokeStyle = brassStroke;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(p1x, p1y); ctx.lineTo(penX, penY);
      ctx.moveTo(p2x, p2y); ctx.lineTo(penX, penY);
      ctx.stroke();

      // Brass gimbal pivot bearings & glowing ink nib tip
      for (const [gx, gy] of [[p1x, p1y], [p2x, p2y]]) {
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath(); ctx.arc(gx, gy, 7.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1c1917';
        ctx.beginPath(); ctx.arc(gx, gy, 3, 0, Math.PI * 2); ctx.fill();
      }
      const nibG = ctx.createRadialGradient(penX, penY, 1, penX, penY, 14 + this.energy * 14);
      nibG.addColorStop(0, '#ffffff');
      nibG.addColorStop(0.35, 'rgba(56, 189, 248, 0.9)');
      nibG.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = nibG;
      ctx.beginPath(); ctx.arc(penX, penY, 14 + this.energy * 14, 0, Math.PI * 2); ctx.fill();
    } else {
      // kin8-polyrhythm — 16 Concentric Euclidean Brass Polyrhythm Pendulums
      this._drawGalleryBackdrop(ctx, w, h, '#10151e', '#04060a');
      const pivY = h * 0.80;
      for (let i = 0; i < 16; i++) {
        const rad = R * (0.20 + (i / 15) * 0.92);
        const b = this.bands[i * 2];
        const ang = Math.sin(this.time * (0.85 + i * 0.12)) * 1.12 - Math.PI * 0.5;
        ctx.strokeStyle = 'rgba(255,255,255,0.10)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(cx, pivY, rad, -Math.PI * 0.88, -Math.PI * 0.12);
        ctx.stroke();
        const nx = cx + Math.cos(ang) * rad;
        const ny = pivY + Math.sin(ang) * rad;
        const br = 4.5 + b * 8.5;
        const bg = ctx.createRadialGradient(nx - br * 0.3, ny - br * 0.3, 1, nx, ny, br);
        bg.addColorStop(0, '#ffffff');
        bg.addColorStop(0.45, i % 2 === 0 ? '#34d399' : '#38bdf8');
        bg.addColorStop(1, '#0f172a');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(nx, ny, br, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}
