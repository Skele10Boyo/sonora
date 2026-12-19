// Sonora — Architectural & Stage Light Installations Suite (10 Physical Materiality Scenes)
// True Gothic stone rose windows, fluted pewter & brass cathedral pipe organs, Tadao Ando
// board-formed concrete with tie-rod cones, Dan Flavin gallery ballasts, and Swarovski crystal drops.

import { extractLogBands } from './dynamics-tuner.js';

export class ArchitecturalLightSuite {
  constructor() {
    this.time = 0;
    this.showEqLine = true;
    this.bands = new Float32Array(40);
    this.peaks = new Float32Array(40);
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.sparks = new Float32Array(180);
    for (let i = 0; i < 180; i++) this.sparks[i] = ((i * 89 + 17 + i * i * 7) % 997) / 997;
  }

  _update(data, dt) {
    const safeDt = Math.min(0.05, Math.max(0.0004, dt || 0.016));
    this.time += safeDt;
    const stats = extractLogBands(data, this.bands, this.peaks, safeDt, {
      minHz: 24, maxHz: 19500, attack: 40, release: 11, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);
    const cx = w * 0.5, cy = h * 0.5;
    const t = this.time;

    if (mode === 'lit8-arena') {
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#03050c');
      bg.addColorStop(0.68, '#090e1c');
      bg.addColorStop(1, '#120816');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Aluminum box-truss lighting rig with realistic triangular diagonal cross-bracing
      const trussY = h * 0.075, trussH = 22;
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(0, trussY); ctx.lineTo(w, trussY);
      ctx.moveTo(0, trussY + trussH); ctx.lineTo(w, trussY + trussH);
      ctx.stroke();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let x = 0; x < w; x += 28) {
        ctx.moveTo(x, trussY); ctx.lineTo(x + 14, trussY + trussH);
        ctx.lineTo(x + 28, trussY);
      }
      ctx.stroke();

      // Volumetric crossing moving-head concert beams + fixture yoke housings
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const heads = 10;
      for (let i = 0; i < heads; i++) {
        const sx = (w / (heads + 1)) * (i + 1);
        const sy = trussY + trussH + 8;
        const b = this.bands[Math.min(39, i * 4)];
        const sway = Math.sin(t * (0.85 + this.bass * 0.9) + i * 0.72) * (w * 0.19);
        const ex = sx + sway;
        const beamW = 36 + b * 95;
        const rgb = i % 3 === 0 ? '56, 189, 248' : i % 3 === 1 ? '244, 63, 94' : '168, 85, 247';
        const g = ctx.createLinearGradient(sx, sy, ex, h);
        g.addColorStop(0, `rgba(${rgb}, ${(0.32 + b * 0.56).toFixed(3)})`);
        g.addColorStop(0.65, `rgba(${rgb}, ${(0.08 + b * 0.18).toFixed(3)})`);
        g.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(sx - 6, sy); ctx.lineTo(sx + 6, sy);
        ctx.lineTo(ex + beamW, h); ctx.lineTo(ex - beamW, h);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Fixture housings & blazing lenses
      for (let i = 0; i < 10; i++) {
        const sx = (w / 11) * (i + 1);
        const sy = trussY + trussH + 6;
        const b = this.bands[Math.min(39, i * 4)];
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(sx - 8, trussY + trussH - 2, 16, 10);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(sx, sy + 2, 3.5 + b * 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Stage deck + glowing LED riser bars
      const deckY = h * 0.84;
      ctx.fillStyle = '#05070e';
      ctx.fillRect(0, deckY, w, h - deckY);
      const bw = (w * 0.86) / 32;
      for (let i = 0; i < 32; i++) {
        const bh = 6 + this.bands[i] * (h * 0.16);
        const col = i % 2 === 0 ? '#38bdf8' : '#f43f5e';
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.25 + this.bands[i] * 0.65;
        ctx.fillRect(w * 0.07 + i * bw + 2, deckY - bh, Math.max(2, bw - 5), bh);
      }
      ctx.globalAlpha = 1;
    } else if (mode === 'lit8-rosewindow') {
      // Gothic Cathedral Carved Limestone Arch & Multi-Tier Leaded Stained-Glass Rose Window
      const bg = ctx.createRadialGradient(cx, cy, 20, cx, cy, Math.max(w, h) * 0.72);
      bg.addColorStop(0, '#141118');
      bg.addColorStop(0.55, '#09090d');
      bg.addColorStop(1, '#040407');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const R = Math.min(w, h) * 0.43;

      // Dramatic volumetric stained-glass light shafts streaming down into dark cathedral nave
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let r = 0; r < 8; r++) {
        const a = 0.28 + (r - 3.5) * 0.21;
        const reach = Math.max(w, h) * 0.78;
        const g = ctx.createLinearGradient(cx, cy, cx + Math.cos(a) * reach, cy + Math.sin(a) * reach);
        const col = r % 3 === 0 ? '37, 99, 235' : r % 3 === 1 ? '220, 38, 38' : '245, 158, 11';
        g.addColorStop(0, `rgba(${col}, ${(0.11 + this.energy * 0.14).toFixed(3)})`);
        g.addColorStop(0.55, `rgba(${col}, ${(0.03 + this.energy * 0.05).toFixed(3)})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, reach, a - 0.055, a + 0.055);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Subtle Gothic limestone ashlar wall joints around the recessed rose arch
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 138, 128, 0.07)';
      ctx.lineWidth = 1;
      for (let y = 32; y < h; y += 36) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }
      ctx.restore();

      // Deep beveled limestone arch surround framing the rose window
      const stoneG = ctx.createRadialGradient(cx, cy, R * 0.94, cx, cy, R * 1.15);
      stoneG.addColorStop(0, '#07060a');
      stoneG.addColorStop(0.45, '#1d1a22');
      stoneG.addColorStop(0.75, '#110f15');
      stoneG.addColorStop(1, 'rgba(8,7,11,0)');
      ctx.fillStyle = stoneG;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.15, 0, Math.PI * 2);
      ctx.fill();

      // Luminous stained-glass outer ambient halo behind the rose
      const haloG = ctx.createRadialGradient(cx, cy, R * 0.12, cx, cy, R * 1.02);
      haloG.addColorStop(0, `rgba(251, 191, 36, ${(0.22 + this.bass * 0.20).toFixed(3)})`);
      haloG.addColorStop(0.55, `rgba(185, 28, 28, ${(0.18 + this.mid * 0.14).toFixed(3)})`);
      haloG.addColorStop(1, 'rgba(29, 78, 216, 0.14)');
      ctx.fillStyle = haloG;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.98, 0, Math.PI * 2);
      ctx.fill();

      // Outer 24-petal Gothic lancet stained-glass ring with backlit jewel luminance
      const outerN = 24;
      const jewelColors = [
        ['#93c5fd', '#1d4ed8', '#0c1c4e'],
        ['#fca5a5', '#b91c1c', '#450a0a'],
        ['#fde68a', '#d97706', '#451a03'],
        ['#6ee7b7', '#047857', '#022c22'],
      ];
      for (let i = 0; i < outerN; i++) {
        const a0 = (i / outerN) * Math.PI * 2 + t * 0.01;
        const a1 = ((i + 1) / outerN) * Math.PI * 2 + t * 0.01;
        const aMid = (a0 + a1) * 0.5;
        const b = this.bands[(i * 2) % 40];
        const jc = jewelColors[i % 4];
        const gx = cx + Math.cos(aMid) * R * 0.77;
        const gy = cy + Math.sin(aMid) * R * 0.77;
        const pg = ctx.createRadialGradient(gx, gy, R * 0.015, gx, gy, R * 0.24);
        pg.addColorStop(0, jc[0]);
        pg.addColorStop(0.45, jc[1]);
        pg.addColorStop(1, jc[2]);
        ctx.save();
        ctx.globalAlpha = 0.52 + b * 0.48;
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.96, a0, a1);
        ctx.arc(cx, cy, R * 0.58, a1, a0, true);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // Dark forged-lead cames & carved Gothic lancet ribs
        ctx.strokeStyle = '#070609';
        ctx.lineWidth = Math.max(2.6, R * 0.012);
        ctx.stroke();

        // Pointed Gothic trefoil quatrefoil medallion with inner lead ring
        const mx = cx + Math.cos(aMid) * R * 0.81;
        const my = cy + Math.sin(aMid) * R * 0.81;
        const mr = R * 0.064;
        const mg = ctx.createRadialGradient(mx, my, 1, mx, my, mr);
        mg.addColorStop(0, '#fffbeb');
        mg.addColorStop(0.5, i % 2 === 0 ? '#f59e0b' : '#38bdf8');
        mg.addColorStop(1, i % 2 === 0 ? '#78350f' : '#1e3a8a');
        ctx.save();
        ctx.globalAlpha = 0.58 + b * 0.42;
        ctx.fillStyle = mg;
        ctx.beginPath();
        ctx.arc(mx, my, mr, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = '#070609';
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }

      // Middle 12-petal radial stone tracery with Gothic trefoil lancet arches
      const midN = 12;
      for (let i = 0; i < midN; i++) {
        const a0 = (i / midN) * Math.PI * 2 - t * 0.008;
        const a1 = ((i + 1) / midN) * Math.PI * 2 - t * 0.008;
        const aMid = (a0 + a1) * 0.5;
        const b = this.bands[(i * 3 + 2) % 40];
        const lx = cx + Math.cos(aMid) * R * 0.40;
        const ly = cy + Math.sin(aMid) * R * 0.40;
        const lg = ctx.createRadialGradient(lx, ly, R * 0.015, lx, ly, R * 0.24);
        if (i % 2 === 0) {
          lg.addColorStop(0, '#fecaca');
          lg.addColorStop(0.45, '#dc2626');
          lg.addColorStop(1, '#3b0810');
        } else {
          lg.addColorStop(0, '#bae6fd');
          lg.addColorStop(0.45, '#0284c7');
          lg.addColorStop(1, '#082040');
        }
        ctx.save();
        ctx.globalAlpha = 0.54 + b * 0.46;
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.56, a0, a1);
        ctx.arc(cx, cy, R * 0.21, a1, a0, true);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = '#070609';
        ctx.lineWidth = Math.max(3.6, R * 0.016);
        ctx.stroke();

        // Gothic pointed stone cusp arch at outer edge of each lancet
        const cuspX = cx + Math.cos(aMid) * R * 0.50;
        const cuspY = cy + Math.sin(aMid) * R * 0.50;
        ctx.fillStyle = '#070609';
        ctx.beginPath();
        ctx.arc(cuspX, cuspY, R * 0.018, 0, Math.PI * 2);
        ctx.fill();
      }

      // Carved stone concentric ring mullions & leaded central golden rose oculus
      ctx.strokeStyle = '#15121b';
      ctx.lineWidth = Math.max(5.5, R * 0.026);
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.58, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.96, 0, Math.PI * 2); ctx.stroke();
      const coreG = ctx.createRadialGradient(cx, cy, 3, cx, cy, R * 0.205);
      coreG.addColorStop(0, '#fffdf5');
      coreG.addColorStop(0.38, '#fbbf24');
      coreG.addColorStop(0.75, '#b45309');
      coreG.addColorStop(1, '#450a0a');
      ctx.fillStyle = coreG;
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.205, 0, Math.PI * 2); ctx.fill();
      // 8 delicate lead petals inside the golden oculus so it reads as stained glass rather than a flat orb
      ctx.strokeStyle = 'rgba(12, 8, 10, 0.78)';
      ctx.lineWidth = 2.0;
      for (let k = 0; k < 8; k++) {
        const ka = (k / 8) * Math.PI * 2 + t * 0.012;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ka) * R * 0.05, cy + Math.sin(ka) * R * 0.05);
        ctx.lineTo(cx + Math.cos(ka) * R * 0.205, cy + Math.sin(ka) * R * 0.205);
        ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.065, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#070609'; ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.205, 0, Math.PI * 2); ctx.stroke();
    } else if (mode === 'lit8-organpipes') {
      // Grand Cathedral Pipe Organ — Dark Oak Gothic Case, Conical Pipe Feet, Labium Mouths & Brushed Pewter/Brass Flues
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#0a0706');
      bg.addColorStop(0.55, '#17100c');
      bg.addColorStop(1, '#090605');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Carved dark-oak lower windchest & gothic facade rail
      const chestY = h * 0.78;
      const oakG = ctx.createLinearGradient(0, chestY, 0, h);
      oakG.addColorStop(0, '#3a2214');
      oakG.addColorStop(0.3, '#24140b');
      oakG.addColorStop(1, '#120905');
      ctx.fillStyle = oakG;
      ctx.fillRect(w * 0.04, chestY, w * 0.92, h - chestY);
      ctx.strokeStyle = '#784824';
      ctx.lineWidth = 2;
      ctx.strokeRect(w * 0.04, chestY, w * 0.92, h - chestY);

      const nPipes = 37;
      const spanW = w * 0.88;
      const pw = spanW / nPipes;
      const sx = w * 0.06;
      for (let i = 0; i < nPipes; i++) {
        // Authentic 5-tower cathedral organ V-arch crown profile (center tower + flanking flats + outer towers)
        const u = i / (nPipes - 1);
        const cDist = Math.abs(u - 0.5) * 2;
        const arch = cDist < 0.28
          ? 0.92 - (cDist / 0.28) * 0.34
          : cDist < 0.72
            ? 0.44 + Math.abs(cDist - 0.50) * 0.65
            : 0.62 + ((cDist - 0.72) / 0.28) * 0.32;
        const pipeH = h * (0.24 + arch * 0.44);
        const footH = Math.min(36, pipeH * 0.16);
        const b = this.bands[Math.min(39, i)];
        const px = sx + i * pw + 1.5;
        const wPipe = Math.max(4, pw - 3);
        const isBrass = (i % 6 === 0 || Math.abs(i - 18) <= 2);

        // Warm acoustic backlighting behind resonating pipes
        if (b > 0.08) {
          const glowG = ctx.createLinearGradient(px, chestY - pipeH - 36, px, chestY);
          glowG.addColorStop(0, 'rgba(251, 191, 36, 0)');
          glowG.addColorStop(0.5, `rgba(251, 191, 36, ${(b * 0.42).toFixed(3)})`);
          glowG.addColorStop(1, 'rgba(251, 191, 36, 0)');
          ctx.fillStyle = glowG;
          ctx.fillRect(px - 3, chestY - pipeH - 36, wPipe + 6, pipeH + 36);
        }

        // Cylindrical metallic flue pipe body (3D brushed pewter or gilded brass shading)
        const cyl = ctx.createLinearGradient(px, 0, px + wPipe, 0);
        if (isBrass) {
          cyl.addColorStop(0, '#5a3e16');
          cyl.addColorStop(0.32, '#f5d27a');
          cyl.addColorStop(0.55, '#fff4cf');
          cyl.addColorStop(0.82, '#8b6423');
          cyl.addColorStop(1, '#3b260c');
        } else {
          cyl.addColorStop(0, '#333a44');
          cyl.addColorStop(0.34, '#cbd5e1');
          cyl.addColorStop(0.54, '#f8fafc');
          cyl.addColorStop(0.84, '#64748b');
          cyl.addColorStop(1, '#1e242d');
        }
        ctx.fillStyle = cyl;
        ctx.fillRect(px, chestY - pipeH, wPipe, pipeH - footH);

        // Conical pipe foot resting on windchest toeboard
        ctx.beginPath();
        ctx.moveTo(px, chestY - footH);
        ctx.lineTo(px + wPipe, chestY - footH);
        ctx.lineTo(px + wPipe * 0.62, chestY);
        ctx.lineTo(px + wPipe * 0.38, chestY);
        ctx.closePath();
        ctx.fill();

        // Gothic triangular labium mouth cutout glowing softly when pipe speaks
        const mouthY = chestY - footH;
        ctx.fillStyle = b > 0.14 ? `rgba(253, 224, 120, ${(0.35 + b * 0.65).toFixed(3)})` : '#120e0c';
        ctx.beginPath();
        ctx.moveTo(px + wPipe * 0.14, mouthY);
        ctx.lineTo(px + wPipe * 0.5, mouthY - Math.min(18, wPipe * 1.1));
        ctx.lineTo(px + wPipe * 0.86, mouthY);
        ctx.closePath();
        ctx.fill();
      }
      // Carved oak upper crown crossbar
      ctx.fillStyle = '#24140b';
      ctx.fillRect(w * 0.04, chestY - 6, w * 0.92, 8);
    } else if (mode === 'lit8-brutalist') {
      // Tadao Ando Board-Formed Concrete Gallery with Tie-Rod Cones & Volumetric Sun Shafts
      const wall = ctx.createLinearGradient(0, 0, 0, h);
      wall.addColorStop(0, '#16191f');
      wall.addColorStop(0.74, '#242830');
      wall.addColorStop(1, '#12151a');
      ctx.fillStyle = wall;
      ctx.fillRect(0, 0, w, h);

      const floorY = h * 0.76;
      // Architectural formwork panel seams & signature Ando circular tie-rod p-cones
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.32)';
      ctx.lineWidth = 1.2;
      const rows = 4, cols = 6;
      const panelW = w / cols, panelH = floorY / rows;
      for (let r = 0; r < rows; r++) {
        const y = r * panelH;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
        for (let c = 0; c < cols; c++) {
          const x = c * panelW;
          if (r === 0) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, floorY); ctx.stroke(); }
          // 6 tie-rod p-cone recesses per board-formed panel
          ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
          for (let rx = 0; rx < 3; rx++) {
            for (let ry = 0; ry < 2; ry++) {
              ctx.beginPath();
              ctx.arc(x + panelW * (0.2 + rx * 0.3), y + panelH * (0.3 + ry * 0.4), 2.8, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }

      // Smooth polished concrete gallery floor
      const flG = ctx.createLinearGradient(0, floorY, 0, h);
      flG.addColorStop(0, '#15181e');
      flG.addColorStop(1, '#0b0d11');
      ctx.fillStyle = flG;
      ctx.fillRect(0, floorY, w, h - floorY);

      // Diagonal daylight skylight slits carving across raw concrete & floor light pools
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const slits = 8, sw = (w * 0.76) / slits;
      for (let i = 0; i < slits; i++) {
        const sx = w * 0.12 + i * sw;
        const b = this.bands[Math.min(39, i * 5)];
        const alpha = 0.14 + b * 0.48;
        const slant = 95 + this.energy * 35;
        const g = ctx.createLinearGradient(sx, 0, sx + slant, floorY);
        g.addColorStop(0, `rgba(255, 251, 240, ${(alpha * 1.15).toFixed(3)})`);
        g.addColorStop(0.68, `rgba(226, 232, 240, ${(alpha * 0.36).toFixed(3)})`);
        g.addColorStop(1, 'rgba(226, 232, 240, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx + sw * (0.20 + b * 0.22), 0);
        ctx.lineTo(sx + sw * (0.28 + b * 0.25) + slant, floorY);
        ctx.lineTo(sx + slant - 18, floorY);
        ctx.closePath();
        ctx.fill();

        // Crisp illuminated trapezoid light pool cast onto gallery floor
        ctx.fillStyle = `rgba(255, 250, 236, ${(0.08 + b * 0.28).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(sx + slant - 18, floorY);
        ctx.lineTo(sx + sw * (0.28 + b * 0.25) + slant, floorY);
        ctx.lineTo(sx + sw * 0.45 + slant + 48, h);
        ctx.lineTo(sx + slant + 16, h);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Sunlit gallery dust motes drifting through beams
      ctx.fillStyle = 'rgba(255, 252, 242, 0.55)';
      for (let i = 0; i < 40; i++) {
        const mx = ((this.sparks[i * 3] + t * 0.008) % 1) * w;
        const my = ((this.sparks[i * 3 + 1] + Math.sin(t * 0.5 + i) * 0.02) % 1) * floorY;
        ctx.beginPath();
        ctx.arc(mx, my, 1.1 + (i % 2) * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (mode === 'lit8-infinity') {
      // Yayoi Kusama Infinite Mirror Chamber with Obsidian Floor Reflections & Hanging Glass Light Orbs
      ctx.fillStyle = '#030308';
      ctx.fillRect(0, 0, w, h);
      for (let d = 18; d >= 1; d--) {
        const u = d / 18;
        const sc = 0.08 + u * 0.88;
        const rw = w * sc, rh = h * sc;
        const rx = (w - rw) * 0.5 + Math.sin(t * 0.6 + d * 0.22) * (10 * this.energy);
        const ry = (h - rh) * 0.5;
        const b = this.bands[(d * 2) % 40];
        const col = d % 2 === 0 ? `rgba(168, 85, 247, ${(0.18 + b * 0.65).toFixed(3)})` : `rgba(56, 189, 248, ${(0.18 + b * 0.65).toFixed(3)})`;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.4 + u * 2.4 + b * 2.5;
        ctx.strokeRect(rx, ry, rw, rh);
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 48; i++) {
        const px = this.sparks[i * 3] * w;
        const py = this.sparks[i * 3 + 1] * h;
        const b = this.bands[i % 40];
        const rad = 6 + (i % 4) * 3 + b * 14;
        const col = i % 3 === 0 ? '56, 189, 248' : i % 3 === 1 ? '232, 121, 249' : '251, 191, 36';
        const g = ctx.createRadialGradient(px, py, 1, px, py, rad);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.28, `rgba(${col}, 0.85)`);
        g.addColorStop(1, `rgba(${col}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (mode === 'lit8-neontubes') {
      // Dan Flavin Gallery Installation — Matte Architectural Wall, Anodized Tube Ballasts & Polished Floor Reflections
      const wallY = h * 0.80;
      ctx.fillStyle = '#0e1015';
      ctx.fillRect(0, 0, w, wallY);
      ctx.fillStyle = '#07080c';
      ctx.fillRect(0, wallY, w, h - wallY);

      const tubes = 16;
      const dx = (w * 0.82) / tubes;
      for (let i = 0; i < tubes; i++) {
        const x = w * 0.09 + i * dx + dx * 0.5;
        const b = this.bands[Math.min(39, i * 2)];
        const tubeH = h * (0.34 + b * 0.36);
        const y0 = wallY - 18 - tubeH;
        const rgb = i % 3 === 0 ? '255, 42, 133' : i % 3 === 1 ? '0, 240, 255' : '253, 224, 71';

        // Soft diffused wall wash behind glass fluorescent tube
        const wash = ctx.createRadialGradient(x, y0 + tubeH * 0.5, 4, x, y0 + tubeH * 0.5, dx * 1.45);
        wash.addColorStop(0, `rgba(${rgb}, ${(0.28 + b * 0.36).toFixed(3)})`);
        wash.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = wash;
        ctx.fillRect(x - dx * 1.4, y0 - 20, dx * 2.8, tubeH + 40);

        // Floor specular reflection
        const refl = ctx.createLinearGradient(x, wallY, x, h);
        refl.addColorStop(0, `rgba(${rgb}, ${(0.24 + b * 0.32).toFixed(3)})`);
        refl.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = refl;
        ctx.fillRect(x - 10, wallY, 20, h - wallY);

        // Anodized aluminum top/bottom fluorescent sockets
        ctx.fillStyle = '#334155';
        ctx.fillRect(x - 5.5, y0 - 6, 11, 7);
        ctx.fillRect(x - 5.5, y0 + tubeH - 1, 11, 7);

        // Glass tube outer glow + incandescent white phosphor core
        ctx.fillStyle = `rgb(${rgb})`;
        ctx.fillRect(x - 4, y0, 8, tubeH);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x - 1.6, y0 + 1, 3.2, tubeH - 2);
      }
    } else if (mode === 'lit8-fogmatrix') {
      // Volumetric Laser-Fog Matrix Chamber — Overhead Emitter Bar, Drifting Stage Haze, Crossing Laser Sheets & Wet Floor
      const floorY = h * 0.80;
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#02060a');
      bg.addColorStop(0.75, '#06131c');
      bg.addColorStop(1, '#020508');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Matte architectural laser-projector rail across ceiling
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(w * 0.06, 0, w * 0.88, 16);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(w * 0.06, 0, w * 0.88, 16);

      // Swirling drifting theatrical haze clouds catching emerald/cyan laser light
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let f = 0; f < 10; f++) {
        const fx = ((this.sparks[f * 5] + t * (0.015 + (f % 3) * 0.006)) % 1.2 - 0.1) * w;
        const fy = h * (0.28 + (f % 4) * 0.14);
        const fr = w * (0.14 + (f % 3) * 0.06);
        const fogG = ctx.createRadialGradient(fx, fy, 4, fx, fy, fr);
        const rgb = f % 2 === 0 ? '16, 185, 129' : '56, 189, 248';
        fogG.addColorStop(0, `rgba(${rgb}, ${(0.07 + this.energy * 0.08).toFixed(3)})`);
        fogG.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = fogG;
        ctx.beginPath(); ctx.ellipse(fx, fy, fr, fr * 0.45, 0, 0, Math.PI * 2); ctx.fill();
      }

      // 14 Crisp Volumetric Crossing Laser Beams fanning from ceiling apertures down to polished concrete floor
      const beams = 14;
      for (let i = 0; i < beams; i++) {
        const u = i / (beams - 1);
        const sx = w * 0.10 + u * w * 0.80;
        const b = this.bands[Math.min(39, i * 2 + 2)];
        const sweep = Math.sin(t * (0.9 + (i % 3) * 0.25) + i * 0.65) * (w * 0.16);
        const ex = sx + sweep;
        const rgb = i % 2 === 0 ? '16, 185, 129' : '56, 189, 248';
        const fanW = 14 + b * 44;

        const lg = ctx.createLinearGradient(sx, 16, ex, floorY);
        lg.addColorStop(0, `rgba(${rgb}, ${(0.36 + b * 0.48).toFixed(3)})`);
        lg.addColorStop(0.75, `rgba(${rgb}, ${(0.12 + b * 0.22).toFixed(3)})`);
        lg.addColorStop(1, `rgba(${rgb}, 0.02)`);
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.moveTo(sx - 2, 16); ctx.lineTo(sx + 2, 16);
        ctx.lineTo(ex + fanW, floorY); ctx.lineTo(ex - fanW, floorY);
        ctx.closePath();
        ctx.fill();

        // Razor-sharp core laser ray
        ctx.strokeStyle = `rgba(220, 255, 248, ${(0.28 + b * 0.62).toFixed(3)})`;
        ctx.lineWidth = 1.2 + b * 1.4;
        ctx.beginPath(); ctx.moveTo(sx, 16); ctx.lineTo(ex, floorY); ctx.stroke();

        // Floor specular reflection pool
        const poolG = ctx.createRadialGradient(ex, floorY + 12, 2, ex, floorY + 12, fanW * 1.2);
        poolG.addColorStop(0, `rgba(${rgb}, ${(0.28 + b * 0.42).toFixed(3)})`);
        poolG.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = poolG;
        ctx.beginPath(); ctx.ellipse(ex, floorY + 12, fanW * 1.2, 18, 0, 0, Math.PI * 2); ctx.fill();
      }

      // Horizontal undulating laser fog-sheet wave cutting across the mid-chamber
      for (let layer = 0; layer < 5; layer++) {
        const yBase = h * (0.34 + layer * 0.09);
        const b = this.bands[layer * 6];
        ctx.strokeStyle = layer % 2 === 0
          ? `rgba(16, 185, 129, ${(0.35 + b * 0.55).toFixed(3)})`
          : `rgba(56, 189, 248, ${(0.35 + b * 0.55).toFixed(3)})`;
        ctx.lineWidth = 1.6 + b * 2.4;
        ctx.beginPath();
        for (let k = 0; k <= 52; k++) {
          const s = k / 52;
          const x = s * w;
          const y = yBase + Math.sin(s * 8.0 + t * 2.2 + layer) * (8 + b * 36);
          if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();

      // Ceiling emitter diode dots
      for (let i = 0; i < beams; i++) {
        const sx = w * 0.10 + (i / (beams - 1)) * w * 0.80;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(sx, 15, 2.2, 0, Math.PI * 2); ctx.fill();
      }
    } else if (mode === 'lit8-holostage') {
      // Holographic Arena Projection Stage — Brushed-Steel Octagonal Emitter Plinth, Volumetric Cone & 3D Wireframe Polyhedron
      const bg = ctx.createRadialGradient(cx, cy * 0.8, 12, cx, cy, Math.max(w, h) * 0.74);
      bg.addColorStop(0, '#091426');
      bg.addColorStop(0.58, '#040712');
      bg.addColorStop(1, '#020308');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const stageY = h * 0.80;
      const plinthRx = Math.min(w * 0.34, 300);
      const plinthRy = plinthRx * 0.24;

      // Brushed-steel recessed projection plinth at bottom of arena
      const deckG = ctx.createLinearGradient(0, stageY, 0, h);
      deckG.addColorStop(0, '#0a101d');
      deckG.addColorStop(1, '#03050a');
      ctx.fillStyle = deckG;
      ctx.fillRect(0, stageY, w, h - stageY);

      const plinthG = ctx.createLinearGradient(cx - plinthRx, stageY, cx + plinthRx, stageY);
      plinthG.addColorStop(0, '#0f172a');
      plinthG.addColorStop(0.32, '#334155');
      plinthG.addColorStop(0.52, '#64748b');
      plinthG.addColorStop(0.8, '#1e293b');
      plinthG.addColorStop(1, '#090d16');
      ctx.fillStyle = plinthG;
      ctx.beginPath();
      ctx.ellipse(cx, stageY + 12, plinthRx, plinthRy, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Glowing concentric Fresnel emitter lenses embedded in the plinth
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let r = 1; r <= 3; r++) {
        ctx.strokeStyle = `rgba(34, 211, 238, ${(0.22 + r * 0.16 + this.bass * 0.25).toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(cx, stageY + 10, plinthRx * (r * 0.25), plinthRy * (r * 0.25), 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Upward volumetric holographic projection cone
      const coneG = ctx.createLinearGradient(cx, stageY, cx, h * 0.08);
      coneG.addColorStop(0, `rgba(34, 211, 238, ${(0.24 + this.bass * 0.22).toFixed(3)})`);
      coneG.addColorStop(0.55, `rgba(168, 85, 247, ${(0.12 + this.mid * 0.16).toFixed(3)})`);
      coneG.addColorStop(1, 'rgba(34, 211, 238, 0)');
      ctx.fillStyle = coneG;
      ctx.beginPath();
      ctx.moveTo(cx - plinthRx * 0.52, stageY + 6);
      ctx.lineTo(cx + plinthRx * 0.52, stageY + 6);
      ctx.lineTo(cx + plinthRx * 1.18, h * 0.10);
      ctx.lineTo(cx - plinthRx * 1.18, h * 0.10);
      ctx.closePath();
      ctx.fill();

      // 3D Projected Rotating Holographic Toroidal/Geodesic Audio Sculpture floating above the plinth
      const holoCy = h * 0.44;
      const holoR = Math.min(w, h) * (0.24 + this.bass * 0.045);
      const yaw = t * 0.72;
      const pitch = 0.42 + Math.sin(t * 0.55) * 0.18;
      const rings = 10, segs = 28;
      for (let r = 0; r < rings; r++) {
        const phi = ((r / (rings - 1)) - 0.5) * Math.PI * 0.85;
        const b = this.bands[(r * 3) % 40];
        ctx.beginPath();
        for (let s = 0; s <= segs; s++) {
          const theta = (s / segs) * Math.PI * 2 + yaw * (r % 2 ? 1 : -0.7);
          const radMod = holoR * (0.86 + Math.sin(theta * 3 + t * 2.0) * (0.08 + b * 0.24));
          const x0 = Math.cos(phi) * Math.cos(theta) * radMod;
          const y0 = Math.sin(phi) * radMod;
          const z0 = Math.cos(phi) * Math.sin(theta) * radMod;
          const y1 = y0 * Math.cos(pitch) - z0 * Math.sin(pitch);
          const z1 = y0 * Math.sin(pitch) + z0 * Math.cos(pitch);
          const sc = 1.65 / (2.4 - z1 / (holoR * 1.5));
          const px = cx + x0 * sc;
          const py = holoCy + y1 * sc;
          if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = r % 2 === 0
          ? `rgba(34, 211, 238, ${(0.38 + b * 0.55).toFixed(3)})`
          : `rgba(232, 121, 249, ${(0.34 + b * 0.55).toFixed(3)})`;
        ctx.lineWidth = 1.4 + b * 2.2;
        ctx.stroke();
      }

      // Holographic horizontal scanlines across the projected sculpture
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.14)';
      ctx.lineWidth = 1;
      for (let sy = holoCy - holoR * 1.1; sy < holoCy + holoR * 1.1; sy += 8) {
        ctx.beginPath();
        ctx.moveTo(cx - holoR * 1.25, sy);
        ctx.lineTo(cx + holoR * 1.25, sy);
        ctx.stroke();
      }
      ctx.restore();

      // Perimeter radial LED spectrum emitters around the plinth rim
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2 + t * 0.2;
        const b = this.bands[i];
        const ex = cx + Math.cos(a) * plinthRx * 0.94;
        const ey = stageY + 12 + Math.sin(a) * plinthRy * 0.94;
        ctx.fillStyle = i % 2 === 0 ? `rgba(34, 211, 238, ${(0.35 + b * 0.65).toFixed(3)})` : `rgba(232, 121, 249, ${(0.35 + b * 0.65).toFixed(3)})`;
        ctx.fillRect(ex - 3, ey - 4 - b * 26, 6, 4 + b * 26);
      }
    } else if (mode === 'lit8-chandelier') {
      // Grand Baroque Crystal Chandelier — Gilded Brass Canopy, Bead Chains & Faceted Prismatic Crystal Drops
      const bg = ctx.createRadialGradient(cx, h * 0.22, 12, cx, h * 0.45, Math.max(w, h) * 0.72);
      bg.addColorStop(0, '#1e160d');
      bg.addColorStop(0.5, '#0c0907');
      bg.addColorStop(1, '#040304');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Ornate gilded-brass ceiling canopy ring
      const canopyG = ctx.createLinearGradient(w * 0.08, 0, w * 0.92, 0);
      canopyG.addColorStop(0, '#5a3d14');
      canopyG.addColorStop(0.5, '#f5d27a');
      canopyG.addColorStop(1, '#5a3d14');
      ctx.fillStyle = canopyG;
      ctx.fillRect(w * 0.08, 0, w * 0.84, 14);

      const cols = 36;
      for (let i = 0; i < cols; i++) {
        const u = i / (cols - 1);
        const px = w * 0.09 + u * w * 0.82;
        const b = this.bands[i];
        const arch = Math.sin(u * Math.PI);
        const len = h * (0.20 + arch * 0.34 + b * 0.26);

        // Beaded crystal suspension chain
        ctx.strokeStyle = 'rgba(255, 248, 230, 0.24)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(px, 14); ctx.lineTo(px, len); ctx.stroke();
        ctx.fillStyle = 'rgba(255, 250, 238, 0.45)';
        for (let y = 26; y < len - 14; y += 16) {
          ctx.beginPath(); ctx.arc(px, y, 1.5, 0, Math.PI * 2); ctx.fill();
        }

        // Warm refraction halo + faceted teardrop Swarovski prism
        const dropW = 5 + b * 5.5;
        const dropH = 12 + b * 12;
        const tint = i % 3 === 0 ? '253, 224, 138' : i % 3 === 1 ? '186, 230, 253' : '251, 207, 232';
        const hg = ctx.createRadialGradient(px, len, 1, px, len, dropH * 2.2);
        hg.addColorStop(0, `rgba(${tint}, ${(0.45 + b * 0.5).toFixed(3)})`);
        hg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = hg;
        ctx.beginPath(); ctx.arc(px, len, dropH * 2.2, 0, Math.PI * 2); ctx.fill();

        // Faceted diamond crystal with left/right specular planes
        ctx.fillStyle = `rgba(${tint}, 0.86)`;
        ctx.beginPath();
        ctx.moveTo(px, len - dropH * 0.7);
        ctx.lineTo(px + dropW, len);
        ctx.lineTo(px, len + dropH);
        ctx.lineTo(px - dropW, len);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
        ctx.beginPath();
        ctx.moveTo(px, len - dropH * 0.7);
        ctx.lineTo(px + dropW * 0.45, len);
        ctx.lineTo(px, len + dropH * 0.4);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      // lit8-anamorphic — Cinema Anamorphic Optical Flare Bench & Hexagonal Aperture Bokeh
      ctx.fillStyle = '#03050a';
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 16; i++) {
        const b = this.bands[i * 2];
        const py = h * 0.12 + (i / 15) * h * 0.76;
        const sw = w * (0.28 + b * 0.72);
        const g = ctx.createLinearGradient(cx - sw * 0.5, py, cx + sw * 0.5, py);
        const rgb = i % 3 === 0 ? '251, 191, 36' : '56, 189, 248';
        g.addColorStop(0, `rgba(${rgb}, 0)`);
        g.addColorStop(0.5, `rgba(${rgb}, ${(0.28 + b * 0.58).toFixed(3)})`);
        g.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = g;
        ctx.fillRect(cx - sw * 0.5, py - (1.2 + b * 3.8), sw, 2.4 + b * 7.6);
      }
      // Hexagonal cinema iris ghost rings
      for (let hIdx = 0; hIdx < 6; hIdx++) {
        const hx = cx + (hIdx - 2.5) * w * 0.11 + Math.sin(t * 0.6 + hIdx) * 18;
        const hy = cy + Math.cos(t * 0.5 + hIdx) * 14;
        const hr = 18 + (hIdx % 3) * 14 + this.mid * 16;
        ctx.strokeStyle = hIdx % 2 === 0 ? 'rgba(56, 189, 248, 0.28)' : 'rgba(251, 191, 36, 0.25)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          const x = hx + Math.cos(a) * hr, y = hy + Math.sin(a) * hr;
          if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();
      }
      const core = ctx.createRadialGradient(cx, cy, 2, cx, cy, 34 + this.bass * 45);
      core.addColorStop(0, '#ffffff');
      core.addColorStop(0.3, 'rgba(186, 230, 253, 0.7)');
      core.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = core;
      ctx.beginPath(); ctx.arc(cx, cy, 34 + this.bass * 45, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
}
