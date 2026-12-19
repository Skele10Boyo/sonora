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

    // Subtle volumetric surface light rays
    ctx.save();
    for (let s = 0; s < 5; s++) {
      const sx = w * (0.14 + s * 0.19) + Math.sin(this.time * 0.25 + s) * 28;
      const rayG = ctx.createLinearGradient(sx, 0, sx + 80, h * 0.85);
      rayG.addColorStop(0, `rgba(125, 211, 252, ${(0.06 + this.high * 0.05).toFixed(3)})`);
      rayG.addColorStop(1, 'rgba(125, 211, 252, 0)');
      ctx.fillStyle = rayG;
      ctx.beginPath();
      ctx.moveTo(sx - 22, 0);
      ctx.lineTo(sx + 38, 0);
      ctx.lineTo(sx + 130, h * 0.9);
      ctx.lineTo(sx + 20, h * 0.9);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);
    const cx = w * 0.5;
    const cy = h * 0.5;
    const R = Math.min(w, h) * 0.39;

    if (mode === 'bio8-combjelly') {
      // Translucent Ctenophore Comb Jelly Bell + Iridescent Bioluminescent Cilia Comb Rows
      this._drawOceanBackdrop(ctx, w, h, '#02101d', '#010408');
      const bellRx = R * (0.48 + this.bass * 0.12);
      const bellRy = R * (0.68 - this.bass * 0.06);
      const bCy = cy - R * 0.06 + Math.sin(this.time * 1.1) * 10;

      // Translucent gelatinous outer bell dome
      const domeG = ctx.createRadialGradient(cx, bCy - bellRy * 0.25, bellRx * 0.12, cx, bCy, bellRy * 1.05);
      domeG.addColorStop(0, 'rgba(56, 189, 248, 0.22)');
      domeG.addColorStop(0.65, 'rgba(14, 116, 144, 0.12)');
      domeG.addColorStop(1, 'rgba(165, 243, 252, 0.32)');
      ctx.fillStyle = domeG;
      ctx.beginPath();
      ctx.ellipse(cx, bCy, bellRx, bellRy, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.36)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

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
      // Glowing Coral Polyp Reef Garden Along Textured Seafloor
      this._drawOceanBackdrop(ctx, w, h, '#041f2d', '#02080f');
      // Reef rock mound silhouette
      ctx.fillStyle = '#07131d';
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 36) {
        ctx.lineTo(x, h * 0.86 + Math.sin(x * 0.015) * 14 + Math.cos(x * 0.04) * 6);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      const nPolyp = 22;
      for (let i = 0; i < nPolyp; i++) {
        const bx = w * 0.07 + (i / (nPolyp - 1)) * w * 0.86;
        const by = h * 0.88 + Math.sin(bx * 0.015) * 10;
        const b = this.bands[Math.floor((i / nPolyp) * 32)];
        const sway = Math.sin(this.time * 1.2 + i * 0.7) * (12 + this.mid * 20);
        const hCol = h * (0.18 + b * 0.44);
        const tx = bx + sway;
        const ty = by - hCol;
        const stemCol = i % 3 === 0 ? '#fb7185' : i % 3 === 1 ? '#fbbf24' : '#c084fc';
        ctx.strokeStyle = stemCol;
        ctx.lineWidth = 4.5 + b * 4.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(bx + sway * 0.45, by - hCol * 0.52, tx, ty);
        ctx.stroke();

        // Bioluminescent polyp crown tentacles
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const pg = ctx.createRadialGradient(tx, ty, 1, tx, ty, 12 + b * 22);
        pg.addColorStop(0, '#ecfeff');
        pg.addColorStop(0.4, i % 2 ? 'rgba(45, 212, 191, 0.75)' : 'rgba(251, 113, 133, 0.72)');
        pg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(tx, ty, 12 + b * 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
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
      // Autumn Monarch Butterfly Migration Swarm with Detailed Veined Wings
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#170d06');
      bg.addColorStop(1, '#070403');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const butterflies = 26;
      for (let i = 0; i < butterflies; i++) {
        const a = (i / butterflies) * Math.PI * 2 + this.swimPhase * 0.35;
        const b = this.bands[i % 32];
        const rr = R * (0.26 + (i % 4) * 0.22) + b * 38;
        const bx = cx + Math.cos(a) * rr * 1.38;
        const by = cy + Math.sin(a) * rr * 0.78;
        const flap = 0.28 + 0.72 * Math.abs(Math.sin(this.time * 4.2 + i * 1.3));
        const sc = 0.78 + (i % 3) * 0.22 + b * 0.32;
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(a + Math.PI * 0.5);
        ctx.scale(sc, sc);
        for (const side of [-1, 1]) {
          // Forewing
          ctx.fillStyle = '#ea580c';
          ctx.strokeStyle = '#09090b';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.ellipse(side * 10 * flap, -4, 11 * flap + 2, 13, side * 0.35, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          // Hindwing
          ctx.fillStyle = '#fb923c';
          ctx.beginPath();
          ctx.ellipse(side * 7 * flap, 8, 8 * flap + 1.5, 9, side * -0.25, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          // Marginal white wingtip spots
          ctx.fillStyle = '#fef3c7';
          ctx.beginPath();
          ctx.arc(side * 15 * flap, -7, 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
        // Thorax & abdomen
        ctx.fillStyle = '#09090b';
        ctx.beginPath();
        ctx.ellipse(0, 1, 2.2, 11, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else if (mode === 'bio8-murmuration') {
      // Twilight Starling Murmuration Flock Ribbon
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#0c1628');
      sky.addColorStop(0.62, '#1f2942');
      sky.addColorStop(1, '#3b242c');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      for (let i = 0; i < 150; i++) {
        const t = i / 150;
        const b = this.bands[i % 32];
        const px = cx + Math.sin(t * 7.2 + this.swimPhase * 1.1) * (w * 0.37) + Math.cos(t * 13.5 - this.time * 0.9) * 42;
        const py = cy + Math.cos(t * 5.4 + this.swimPhase * 0.95) * (h * 0.28) - b * 36;
        const wing = Math.sin(this.time * 8 + i) * 3.5;
        const sz = 3.2 + b * 3.8;
        ctx.strokeStyle = i % 3 === 0 ? 'rgba(226, 232, 240, 0.82)' : 'rgba(15, 23, 42, 0.90)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(px - sz, py + wing);
        ctx.quadraticCurveTo(px - sz * 0.3, py - 2, px, py);
        ctx.quadraticCurveTo(px + sz * 0.3, py - 2, px + sz, py + wing);
        ctx.stroke();
      }
    } else if (mode === 'bio8-koi') {
      // Tranquil Koi Pond with Pebbles, Water Ripples, Articulated Koi Fish & Lily Pads
      this._drawOceanBackdrop(ctx, w, h, '#05161f', '#02090e');
      // Expanding acoustic rain ripples
      for (let r = 0; r < 7; r++) {
        const phase = (this.time * 0.28 + r / 7) % 1;
        ctx.strokeStyle = `rgba(125, 211, 252, ${((1 - phase) * (0.22 + this.bass * 0.45)).toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx, cy, phase * R * 1.45, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Articulated swimming koi with sinuous tail & pectoral fins
      for (let k = 0; k < 5; k++) {
        const a = this.swimPhase * (0.48 + k * 0.10) + k * 1.35;
        const orbR = R * (0.30 + k * 0.16);
        const kx = cx + Math.cos(a) * orbR * 1.22;
        const ky = cy + Math.sin(a) * orbR * 0.74;
        const tailWag = Math.sin(this.time * 5.2 + k * 2.1) * 8;
        const b = this.bands[(k * 6) % 32];
        ctx.save();
        ctx.translate(kx, ky);
        ctx.rotate(a + Math.PI * 0.5);
        // Subtle water shadow
        ctx.fillStyle = 'rgba(0,0,0,0.32)';
        ctx.beginPath();
        ctx.ellipse(6, 8, 10, 28, 0, 0, Math.PI * 2);
        ctx.fill();
        // Pectoral fins
        ctx.fillStyle = 'rgba(248, 250, 252, 0.55)';
        ctx.beginPath();
        ctx.ellipse(-12, -4, 9, 4, -0.4, 0, Math.PI * 2);
        ctx.ellipse(12, -4, 9, 4, 0.4, 0, Math.PI * 2);
        ctx.fill();
        // Tail fin
        ctx.beginPath();
        ctx.moveTo(0, 22);
        ctx.lineTo(tailWag - 9, 38);
        ctx.lineTo(tailWag + 9, 38);
        ctx.closePath();
        ctx.fill();
        // Tapered koi body + Kohaku orange markings
        ctx.fillStyle = k % 2 === 0 ? '#f8fafc' : '#f97316';
        ctx.beginPath();
        ctx.ellipse(0, 0, 9.5 + b * 4.5, 25, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = k % 2 === 0 ? '#ea580c' : '#fef3c7';
        ctx.beginPath();
        ctx.arc(0, -10, 6.2, 0, Math.PI * 2);
        ctx.arc(-2, 4, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      // Corner lotus lily pads
      for (const [lx, ly, lr] of [[w * 0.14, h * 0.22, 34], [w * 0.85, h * 0.78, 42], [w * 0.82, h * 0.20, 26]]) {
        ctx.fillStyle = '#15803d';
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.arc(lx, ly, lr, 0.25, Math.PI * 2 - 0.18);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(134, 239, 172, 0.35)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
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
      // Deep Pelagic Blue Whale Silhouette + Volumetric Acoustic Echolocation Sonar Arcs
      this._drawOceanBackdrop(ctx, w, h, '#021526', '#01050c');
      const wx = w * 0.25;
      const wy = cy + Math.sin(this.time * 0.8) * 14;
      // Expanding acoustic sonar arcs radiating rightward
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 18; i++) {
        const b = this.bands[(i * 2) % 32];
        const phase = ((i / 18) + this.time * 0.18) % 1;
        const rad = R * (0.16 + phase * 1.55) + b * 18;
        const alpha = (1 - phase) * (0.28 + b * 0.65);
        ctx.strokeStyle = i % 2 === 0
          ? `rgba(56, 189, 248, ${alpha.toFixed(3)})`
          : `rgba(103, 232, 249, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.6 + b * 3.8;
        ctx.beginPath();
        ctx.arc(wx + 32, wy, rad, -0.78, 0.78);
        ctx.stroke();
      }
      ctx.restore();

      // Detailed blue whale profile (sleek rostrum, dorsal fin, curved fluke, pectoral flipper)
      ctx.save();
      ctx.translate(wx, wy);
      const wg = ctx.createLinearGradient(0, -34, 0, 34);
      wg.addColorStop(0, '#1e4e79');
      wg.addColorStop(0.55, '#0c2d4d');
      wg.addColorStop(1, '#335f82');
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.moveTo(64, -4);
      ctx.quadraticCurveTo(22, -26, -34, -14);
      ctx.lineTo(-44, -22); // small dorsal fin
      ctx.lineTo(-50, -11);
      ctx.quadraticCurveTo(-82, -6, -112, 2 + Math.sin(this.time * 1.4) * 8);
      ctx.lineTo(-132, -16 + Math.sin(this.time * 1.4) * 10); // upper fluke
      ctx.lineTo(-124, 4 + Math.sin(this.time * 1.4) * 8);
      ctx.lineTo(-130, 22 + Math.sin(this.time * 1.4) * 10); // lower fluke
      ctx.lineTo(-108, 10 + Math.sin(this.time * 1.4) * 8);
      ctx.quadraticCurveTo(-40, 22, 16, 20);
      ctx.quadraticCurveTo(54, 16, 64, -4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (mode === 'bio8-fireflies') {
      // Nocturnal Meadow Fireflies + Layered Swaying Grass Silhouette
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#040a14');
      sky.addColorStop(0.75, '#08171c');
      sky.addColorStop(1, '#06140c');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Soft warm bioluminescent firefly bokeh orbs
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 84; i++) {
        const b = this.bands[i % 32];
        const px = (0.5 + Math.sin(this.time * (0.28 + (i % 5) * 0.06) + i * 1.37) * 0.46) * w;
        const py = (0.44 + Math.cos(this.time * (0.24 + (i % 4) * 0.07) + i * 2.13) * 0.38) * h;
        const glowR = 6 + b * 18;
        const fg = ctx.createRadialGradient(px, py, 0, px, py, glowR);
        fg.addColorStop(0, '#fef9c3');
        fg.addColorStop(0.35, i % 2 === 0 ? 'rgba(190, 242, 100, 0.78)' : 'rgba(74, 222, 128, 0.72)');
        fg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(px, py, glowR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Foreground swaying meadow grass blades
      for (let g = 0; g < 64; g++) {
        const gx = (g / 63) * w;
        const gh = h * (0.14 + (g % 5) * 0.035);
        const sway = Math.sin(this.time * 1.3 + g * 0.45) * (10 + this.mid * 14);
        ctx.strokeStyle = g % 2 === 0 ? '#0d2b18' : '#144226';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(gx, h);
        ctx.quadraticCurveTo(gx + sway * 0.5, h - gh * 0.55, gx + sway, h - gh);
        ctx.stroke();
      }
    } else {
      // bio8-nautilus — Pearlescent Chambered Nautilus Logarithmic Cross-Section
      const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(w, h) * 0.65);
      bg.addColorStop(0, '#0a1622');
      bg.addColorStop(1, '#02060a');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const nSteps = 92;
      const pts = [];
      for (let i = 0; i <= nSteps; i++) {
        const b = this.bands[i % 32];
        const a = i * 0.165 + this.time * 0.18;
        const rad = Math.exp(i * 0.0355) * (R * 0.036) * (0.92 + b * 0.22);
        pts.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad, a, rad, b });
      }
      // Outer shell logarithmic spiral wall
      ctx.strokeStyle = '#fcd34d';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      for (let i = 0; i <= nSteps; i++) {
        if (i === 0) ctx.moveTo(pts[i].x, pts[i].y); else ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.stroke();
      // Curved pearlescent septa chamber walls & siphuncle nodes
      for (let i = 10; i <= nSteps; i += 3) {
        const p = pts[i];
        const inner = pts[Math.max(0, i - 18)];
        ctx.strokeStyle = `rgba(253, 230, 138, ${(0.28 + p.b * 0.58).toFixed(3)})`;
        ctx.lineWidth = 1.4 + p.b * 2.0;
        ctx.beginPath();
        ctx.moveTo(inner.x, inner.y);
        ctx.quadraticCurveTo(
          (inner.x + p.x) * 0.5 + Math.cos(p.a - 1.1) * p.rad * 0.14,
          (inner.y + p.y) * 0.5 + Math.sin(p.a - 1.1) * p.rad * 0.14,
          p.x,
          p.y,
        );
        ctx.stroke();
        ctx.fillStyle = `rgba(56, 189, 248, ${(0.35 + p.b * 0.65).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc((inner.x + p.x) * 0.5, (inner.y + p.y) * 0.5, 2.2 + p.b * 5.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}
