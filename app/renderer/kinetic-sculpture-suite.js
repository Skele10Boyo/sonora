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
      // Alexander Calder Monumental Museum Atrium Mobile — Sunlit Architectural Plaster Wall,
      // 4-Tier Hierarchical Blackened-Steel & Forged-Brass Balance Armatures, Dynamic Cast Wall Shadows
      // & 3D-Foreshortened Matte-Enamel Biomorphic Sheet-Metal Fins
      const wallG = ctx.createLinearGradient(0, 0, w, h);
      wallG.addColorStop(0, '#272930');
      wallG.addColorStop(0.45, '#1d1f26');
      wallG.addColorStop(1, '#0e1016');
      ctx.fillStyle = wallG;
      ctx.fillRect(0, 0, w, h);

      // Soft angled overhead museum skylight wash illuminating the gallery wall from upper-left
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const spot = ctx.createRadialGradient(w * 0.34, h * 0.16, 10, w * 0.48, h * 0.42, Math.max(w, h) * 0.72);
      spot.addColorStop(0, 'rgba(255, 248, 232, 0.13)');
      spot.addColorStop(0.5, 'rgba(218, 226, 238, 0.05)');
      spot.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = spot;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();

      // Subtle architectural museum wall panel seams & gallery floor plinth line
      const floorY = h * 0.89;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.038)';
      ctx.lineWidth = 1;
      for (let i = 1; i <= 4; i++) {
        ctx.beginPath(); ctx.moveTo((w / 5) * i, 0); ctx.lineTo((w / 5) * i, floorY); ctx.stroke();
      }
      ctx.fillStyle = '#090b0f';
      ctx.fillRect(0, floorY, w, h - floorY);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.beginPath(); ctx.moveTo(0, floorY); ctx.lineTo(w, floorY); ctx.stroke();

      // Hierarchical 4-tier Calder mobile kinematics (driven smoothly by time + sub-band audio energy)
      const t = this.time;
      const topX = cx, topY = h * 0.16;
      const a0 = Math.sin(t * 0.52) * (0.14 + this.bass * 0.20);
      const a1 = Math.cos(t * 0.78 + 0.6) * (0.18 + this.mid * 0.24);
      const a2 = Math.sin(t * 1.05 + 1.4) * (0.22 + this.high * 0.26);
      const a3 = Math.cos(t * 0.92 + 2.3) * (0.20 + this.energy * 0.24);

      // Tier 1 primary main boom
      const p1L = [topX - Math.cos(a0) * R * 1.02, topY - Math.sin(a0) * R * 0.22 + 12];
      const p1R = [topX + Math.cos(a0) * R * 0.88, topY + Math.sin(a0) * R * 0.22 + 12];
      // Tier 2 left sub-boom hanging from p1L
      const dropL = [p1L[0], p1L[1] + R * 0.34];
      const p2LL = [dropL[0] - Math.cos(a1) * R * 0.46, dropL[1] - Math.sin(a1) * R * 0.16];
      const p2LR = [dropL[0] + Math.cos(a1) * R * 0.38, dropL[1] + Math.sin(a1) * R * 0.16];
      // Tier 2 right sub-boom hanging from p1R
      const dropR = [p1R[0], p1R[1] + R * 0.30];
      const p2RL = [dropR[0] - Math.cos(a2) * R * 0.44, dropR[1] - Math.sin(a2) * R * 0.16];
      const p2RR = [dropR[0] + Math.cos(a2) * R * 0.52, dropR[1] + Math.sin(a2) * R * 0.16];
      // Tier 3 delicate lower boom hanging from p2RL
      const drop3 = [p2RL[0], p2RL[1] + R * 0.28];
      const p3L = [drop3[0] - Math.cos(a3) * R * 0.34, drop3[1] - Math.sin(a3) * R * 0.14];
      const p3R = [drop3[0] + Math.cos(a3) * R * 0.30, drop3[1] + Math.sin(a3) * R * 0.14];

      // Biomorphic sheet-metal fin specification (with 3D yaw foreshortening + enameled colors)
      const fins = [
        { x: p2LL[0], y: p2LL[1] + R * 0.18, rx: R * (0.27 + this.bass * 0.08), ry: R * 0.17, rot: -0.18 + a1, yaw: t * 0.65, colA: '#ef4444', colB: '#991b1b', shape: 'teardrop', dropFrom: p2LL },
        { x: p2LR[0], y: p2LR[1] + R * 0.20, rx: R * (0.17 + this.mid * 0.05), ry: R * 0.11, rot: 0.26 - a1, yaw: t * 0.9 + 1.2, colA: '#f8fafc', colB: '#94a3b8', shape: 'petal', dropFrom: p2LR },
        { x: p2RR[0], y: p2RR[1] + R * 0.22, rx: R * (0.24 + this.energy * 0.07), ry: R * 0.15, rot: 0.22 + a2, yaw: t * 0.72 + 2.4, colA: '#facc15', colB: '#a16207', shape: 'crescent', dropFrom: p2RR },
        { x: p3L[0], y: p3L[1] + R * 0.17, rx: R * (0.20 + this.high * 0.06), ry: R * 0.13, rot: -0.30 + a3, yaw: t * 1.05 + 0.5, colA: '#3b82f6', colB: '#1e3a8a', shape: 'teardrop', dropFrom: p3L },
        { x: p3R[0], y: p3R[1] + R * 0.18, rx: R * (0.15 + this.mid * 0.05), ry: R * 0.10, rot: 0.35 - a3, yaw: t * 1.2 + 3.1, colA: '#1e293b', colB: '#020617', shape: 'petal', dropFrom: p3R },
        { x: topX + Math.sin(a0) * 14, y: topY + R * 0.14, rx: R * (0.13 + this.mid * 0.04), ry: R * 0.085, rot: a0 * 0.8, yaw: t * 0.55 + 1.7, colA: '#f97316', colB: '#9a3412', shape: 'petal', dropFrom: [topX, topY] },
      ];

      const traceFinShape = (rx, ry, shape) => {
        ctx.beginPath();
        if (shape === 'crescent') {
          ctx.moveTo(-rx, 0);
          ctx.bezierCurveTo(-rx * 0.4, -ry * 1.25, rx * 0.85, -ry * 0.95, rx, -ry * 0.1);
          ctx.bezierCurveTo(rx * 0.45, ry * 0.35, -rx * 0.35, ry * 0.95, -rx, 0);
        } else if (shape === 'teardrop') {
          ctx.moveTo(-rx, -ry * 0.15);
          ctx.bezierCurveTo(-rx * 0.3, -ry * 1.15, rx * 0.75, -ry * 0.85, rx, 0);
          ctx.bezierCurveTo(rx * 0.72, ry * 0.92, -rx * 0.45, ry * 0.88, -rx, -ry * 0.15);
        } else {
          ctx.moveTo(-rx, 0);
          ctx.bezierCurveTo(-rx * 0.5, -ry * 1.05, rx * 0.65, -ry * 0.95, rx, 0);
          ctx.bezierCurveTo(rx * 0.65, ry * 0.95, -rx * 0.5, ry * 1.05, -rx, 0);
        }
        ctx.closePath();
      };

      const drawArmaturePath = () => {
        ctx.beginPath();
        // Ceiling suspension wire
        ctx.moveTo(topX, 0); ctx.lineTo(topX, topY);
        // Tier 1 subtly arched steel boom
        ctx.moveTo(p1L[0], p1L[1]); ctx.quadraticCurveTo(topX, topY - 12, p1R[0], p1R[1]);
        // Tier 2 drops & curved booms
        ctx.moveTo(p1L[0], p1L[1]); ctx.lineTo(dropL[0], dropL[1]);
        ctx.moveTo(p2LL[0], p2LL[1]); ctx.quadraticCurveTo(dropL[0], dropL[1] - 8, p2LR[0], p2LR[1]);
        ctx.moveTo(p1R[0], p1R[1]); ctx.lineTo(dropR[0], dropR[1]);
        ctx.moveTo(p2RL[0], p2RL[1]); ctx.quadraticCurveTo(dropR[0], dropR[1] - 8, p2RR[0], p2RR[1]);
        // Tier 3 drop & curved boom
        ctx.moveTo(p2RL[0], p2RL[1]); ctx.lineTo(drop3[0], drop3[1]);
        ctx.moveTo(p3L[0], p3L[1]); ctx.quadraticCurveTo(drop3[0], drop3[1] - 6, p3R[0], p3R[1]);
        // Vertical fin hanger wires
        for (let i = 0; i < fins.length; i++) {
          ctx.moveTo(fins[i].dropFrom[0], fins[i].dropFrom[1]);
          ctx.lineTo(fins[i].x, fins[i].y);
        }
      };

      // 1. Soft Cast Gallery Wall Shadows projected down-right behind the sculpture
      ctx.save();
      ctx.translate(w * 0.032, h * 0.038);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.26)';
      ctx.lineWidth = 3.2;
      drawArmaturePath();
      ctx.stroke();
      for (let i = 0; i < fins.length; i++) {
        const f = fins[i];
        const foreshorten = 0.34 + 0.66 * Math.abs(Math.cos(f.yaw));
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.rot);
        ctx.scale(foreshorten, 1);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
        traceFinShape(f.rx * 1.04, f.ry * 1.04, f.shape);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      // 2. Forged Blackened-Steel Wire Armatures with Metallic Specular Rim & Brass Pivot Eyelets
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.8;
      drawArmaturePath();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.42)';
      ctx.lineWidth = 1.0;
      drawArmaturePath();
      ctx.stroke();

      // Forged brass eyelet pivot loops at each balance fulcrum
      for (const [jx, jy] of [[topX, topY], p1L, p1R, dropL, dropR, p2RL, drop3]) {
        ctx.fillStyle = '#0b0d14';
        ctx.strokeStyle = '#d4a853';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(jx, jy, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }

      // 3. 3D-Foreshortened Matte-Enamel Biomorphic Sheet-Metal Fins with Directional Studio Shading
      for (let i = 0; i < fins.length; i++) {
        const f = fins[i];
        const cosYaw = Math.cos(f.yaw);
        const foreshorten = 0.28 + 0.72 * Math.abs(cosYaw);
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.rot);
        ctx.scale(foreshorten, 1);

        // Directional matte-enamel paint gradient catching upper-left museum skylight
        const fg = ctx.createLinearGradient(-f.rx, -f.ry, f.rx, f.ry);
        fg.addColorStop(0, f.colA);
        fg.addColorStop(0.72, f.colB);
        fg.addColorStop(1, '#090b10');
        ctx.fillStyle = fg;
        traceFinShape(f.rx, f.ry, f.shape);
        ctx.fill();

        // Crisp sheet-metal bevel highlight rim
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
        ctx.lineWidth = 1.1;
        ctx.stroke();

        // Tiny brass wire rivet eyelet where hanger attaches to sheet metal
        ctx.fillStyle = '#d4a853';
        ctx.beginPath(); ctx.arc(0, -f.ry * 0.45, 2.2 / foreshorten, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    } else if (mode === 'kin8-strandbeest') {
      // Theo Jansen Strandbeest on Noordwijk Low-Tide Wet Sand Beach with Mirror Reflections
      const hy = h * 0.74;
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#0b1626');
      sky.addColorStop(0.55, '#1d2d44');
      sky.addColorStop(0.73, '#414f63');
      sky.addColorStop(0.74, '#242933');
      sky.addColorStop(0.84, '#1c1d22');
      sky.addColorStop(1, '#09090d');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Distant North Sea surf foam ribbon at low-tide horizon
      const foamA = 0.25 + this.high * 0.2;
      ctx.strokeStyle = `rgba(226, 232, 240, ${foamA.toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 24) {
        const fy = hy + Math.sin(x * 0.018 + this.time * 0.8) * 2.5;
        if (x === 0) ctx.moveTo(x, fy); else ctx.lineTo(x, fy);
      }
      ctx.stroke();

      const spineY = cy - R * 0.18;
      // Double-tube golden-ivory PVC spine truss
      ctx.strokeStyle = '#9c8a62';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(w * 0.14, spineY - 8);
      ctx.lineTo(w * 0.86, spineY - 8);
      ctx.stroke();
      ctx.strokeStyle = '#efe5c8';
      ctx.lineWidth = 3.8;
      ctx.beginPath();
      ctx.moveTo(w * 0.14, spineY);
      ctx.lineTo(w * 0.86, spineY);
      ctx.stroke();

      const bays = 8;
      for (let i = 0; i < bays; i++) {
        const bx = w * 0.16 + (i / (bays - 1)) * w * 0.68;
        const b = this.bands[i * 4];
        const ph = this.walkPhase + i * 0.85;
        const crankX = bx + Math.cos(ph) * 24;
        const crankY = spineY + Math.sin(ph) * 18;
        const hipX = bx - 12;
        const hipY = spineY + 12;
        const kneeX = bx + Math.cos(ph - 0.72) * 46;
        const kneeY = spineY + 58 + Math.sin(ph - 0.72) * 22;
        const ankleX = bx - Math.sin(ph + 0.3) * 34;
        const ankleY = spineY + 86 + Math.cos(ph + 0.3) * 16;
        const lift = Math.max(0, Math.sin(ph + 0.6));
        const footX = bx + Math.cos(ph + 0.6) * 52;
        const footY = hy - lift * (34 + b * 44);

        // Inverted wet-sand mirror reflection beneath horizon
        ctx.save();
        ctx.globalAlpha = 0.22;
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2.0;
        const ref = (y) => hy + (hy - y) * 0.48;
        ctx.beginPath();
        ctx.moveTo(kneeX, ref(kneeY)); ctx.lineTo(footX, ref(footY));
        ctx.moveTo(ankleX, ref(ankleY)); ctx.lineTo(footX, ref(footY));
        ctx.stroke();
        ctx.restore();

        // Depressed wet-sand footprint shadow under planted foot
        if (lift < 0.24) {
          ctx.fillStyle = `rgba(4, 6, 12, ${(0.58 * (1 - lift / 0.24)).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(footX, hy + 2, 16, 3.8, 0, 0, Math.PI * 2);
          ctx.fill();
        }

        // Translucent ribbed ripstop nylon wind-sail billowing above spine
        const sailH = 48 + b * 54;
        ctx.fillStyle = 'rgba(248, 250, 252, 0.16)';
        ctx.strokeStyle = 'rgba(241, 245, 249, 0.42)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(bx - 16, spineY - 8);
        ctx.quadraticCurveTo(bx + Math.sin(ph) * 16, spineY - sailH, bx + 16, spineY - 8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.24)';
        ctx.beginPath();
        ctx.moveTo(bx, spineY - 8);
        ctx.quadraticCurveTo(bx + Math.sin(ph) * 8, spineY - sailH * 0.55, bx + Math.sin(ph) * 6, spineY - sailH * 0.85);
        ctx.stroke();

        // Central circular crankshaft ring
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(bx, spineY, 16, 0, Math.PI * 2); ctx.stroke();

        // Multi-bar Jansen PVC linkage tubes (shadow base + ivory highlight stroke)
        const strokeLinkage = (col, lw) => {
          ctx.strokeStyle = col;
          ctx.lineWidth = lw;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(bx, spineY); ctx.lineTo(crankX, crankY);
          ctx.lineTo(kneeX, kneeY); ctx.lineTo(hipX, hipY); ctx.lineTo(bx, spineY);
          ctx.moveTo(hipX, hipY); ctx.lineTo(ankleX, ankleY); ctx.lineTo(crankX, crankY);
          ctx.moveTo(kneeX, kneeY); ctx.lineTo(footX, footY); ctx.lineTo(ankleX, ankleY);
          ctx.stroke();
        };
        strokeLinkage('#5c4f32', 4.4);
        strokeLinkage(i % 2 === 0 ? '#f3ebd0' : '#facc15', 2.2);

        // Zip-tie joint nodes
        ctx.fillStyle = '#0f172a';
        for (const [jx, jy] of [[hipX, hipY], [kneeX, kneeY], [ankleX, ankleY]]) {
          ctx.beginPath(); ctx.arc(jx, jy, 2.8, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath(); ctx.arc(crankX, crankY, 3.6, 0, Math.PI * 2); ctx.fill();
      }
    } else if (mode === 'kin8-ferrocrown') {
      // Glossy Obsidian Ferrofluid Rosensweig Crown in Machined Anodized Electromagnet Dish
      this._drawGalleryBackdrop(ctx, w, h, '#141923', '#040508');

      // Outer brushed-titanium bezel & anodized magnet basin
      const dishR = R * 1.04;
      const bezG = ctx.createLinearGradient(cx - dishR, cy - dishR, cx + dishR, cy + dishR);
      bezG.addColorStop(0, '#64748b');
      bezG.addColorStop(0.28, '#1e293b');
      bezG.addColorStop(0.56, '#94a3b8');
      bezG.addColorStop(0.84, '#0f172a');
      bezG.addColorStop(1, '#334155');
      ctx.fillStyle = bezG;
      ctx.beginPath(); ctx.arc(cx, cy, dishR, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#04070d';
      ctx.beginPath(); ctx.arc(cx, cy, dishR * 0.94, 0, Math.PI * 2); ctx.fill();

      // Engraved gauss calibration ticks around outer bezel
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.34)';
      ctx.lineWidth = 1;
      for (let tIdx = 0; tIdx < 48; tIdx++) {
        const a = (tIdx / 48) * Math.PI * 2;
        const inner = dishR * (tIdx % 4 === 0 ? 0.945 : 0.96);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
        ctx.lineTo(cx + Math.cos(a) * (dishR * 0.985), cy + Math.sin(a) * (dishR * 0.985));
        ctx.stroke();
      }

      for (let ring = 4; ring >= 0; ring--) {
        const baseR = R * (0.26 + ring * 0.13);
        ctx.beginPath();
        for (let i = 0; i <= 96; i++) {
          const a = (i / 96) * Math.PI * 2;
          const b = this.bands[i % 32];
          const spike = Math.pow(Math.max(0, Math.sin(a * 12 + this.time * 1.8 + ring * 0.4)), 3) * (16 + b * 56);
          const rx = cx + Math.cos(a) * Math.min(dishR * 0.90, baseR + spike);
          const ry = cy + Math.sin(a) * Math.min(dishR * 0.90, baseR + spike);
          if (i === 0) ctx.moveTo(rx, ry); else ctx.lineTo(rx, ry);
        }
        ctx.closePath();
        const fg = ctx.createRadialGradient(cx - baseR * 0.25, cy - baseR * 0.3, 4, cx, cy, baseR * 1.35);
        fg.addColorStop(0, ring === 0 ? '#475569' : '#1e293b');
        fg.addColorStop(0.45, '#090d14');
        fg.addColorStop(1, '#010205');
        ctx.fillStyle = fg;
        ctx.fill();
        ctx.strokeStyle = ring === 0 ? 'rgba(248, 250, 252, 0.88)' : 'rgba(56, 189, 248, 0.35)';
        ctx.lineWidth = ring === 0 ? 2.2 : 1.3;
        ctx.stroke();
      }

      // Dual studio softbox chrome specular arc highlights on central obsidian pool
      ctx.save();
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)';
      ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.19, -2.55, -1.65); ctx.stroke();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.48)';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.21, 0.42, 1.32); ctx.stroke();
      ctx.restore();
    } else if (mode === 'kin8-mercury') {
      // Liquid Chrome Mercury Standing Wave inside 3D Perspective Cymatic Transducer Dish
      this._drawGalleryBackdrop(ctx, w, h, '#171c26', '#05070c');
      const dishCx = cx;
      const dishCy = cy + R * 0.12;
      const rx = Math.min(w * 0.44, R * 1.48);
      const ry = Math.min(h * 0.30, rx * 0.42);

      // Outer brushed-steel transducer pedestal shadow & rim
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.beginPath(); ctx.ellipse(dishCx, dishCy + ry * 0.28, rx * 1.04, ry * 0.96, 0, 0, Math.PI * 2); ctx.fill();

      const rimG = ctx.createLinearGradient(dishCx - rx, dishCy, dishCx + rx, dishCy);
      rimG.addColorStop(0, '#1e293b');
      rimG.addColorStop(0.24, '#94a3b8');
      rimG.addColorStop(0.5, '#f8fafc');
      rimG.addColorStop(0.76, '#475569');
      rimG.addColorStop(1, '#0f172a');
      ctx.fillStyle = rimG;
      ctx.beginPath(); ctx.ellipse(dishCx, dishCy + 10, rx * 1.03, ry * 1.04, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0c1119';
      ctx.beginPath(); ctx.ellipse(dishCx, dishCy, rx * 0.97, ry * 0.94, 0, 0, Math.PI * 2); ctx.fill();

      // Clipped mercury pool inside basin with concentric Faraday/Chladni standing ripples
      ctx.save();
      ctx.beginPath(); ctx.ellipse(dishCx, dishCy, rx * 0.95, ry * 0.90, 0, 0, Math.PI * 2); ctx.clip();
      const poolG = ctx.createRadialGradient(dishCx - rx * 0.22, dishCy - ry * 0.35, 6, dishCx, dishCy, rx);
      poolG.addColorStop(0, '#f8fafc');
      poolG.addColorStop(0.22, '#64748b');
      poolG.addColorStop(0.60, '#1e293b');
      poolG.addColorStop(1, '#070a10');
      ctx.fillStyle = poolG;
      ctx.fillRect(dishCx - rx, dishCy - ry, rx * 2, ry * 2);

      // Concentric standing-wave chrome ripples
      for (let ring = 1; ring <= 8; ring++) {
        const u = ring / 8;
        const b = this.bands[(ring * 4) % 32];
        const waveMod = Math.sin(u * 12 - this.time * 4.2) * (0.04 + b * 0.08);
        const erx = Math.max(1.5, rx * Math.max(0.04, u * 0.9 + waveMod));
        const ery = Math.max(1.5, ry * Math.max(0.04, u * 0.86 + waveMod));
        ctx.strokeStyle = ring % 2 === 0
          ? `rgba(248, 250, 252, ${(0.28 + b * 0.55).toFixed(3)})`
          : `rgba(148, 163, 184, ${(0.22 + b * 0.40).toFixed(3)})`;
        ctx.lineWidth = 1.6 + b * 2.4;
        ctx.beginPath();
        ctx.ellipse(dishCx, dishCy, erx, ery, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Crossing liquid chrome standing crest ribbon
      ctx.beginPath();
      ctx.moveTo(dishCx - rx, dishCy + ry);
      for (let i = 0; i <= 56; i++) {
        const u = i / 56;
        const x = dishCx - rx + u * rx * 2;
        const b = this.bands[i % 32];
        const env = Math.sin(u * Math.PI);
        const y = dishCy + Math.sin(i * 0.34 + this.time * 3.4) * (10 + b * 42) * env;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(dishCx + rx, dishCy + ry);
      ctx.closePath();
      const mg = ctx.createLinearGradient(0, dishCy - 50, 0, dishCy + ry);
      mg.addColorStop(0, '#ffffff');
      mg.addColorStop(0.24, '#94a3b8');
      mg.addColorStop(0.58, '#1e293b');
      mg.addColorStop(1, '#05080f');
      ctx.fillStyle = mg;
      ctx.fill();
      ctx.restore();

      // Levitating studio-lit chrome mercury droplets rising over the dish
      for (let i = 0; i < 28; i++) {
        const u = (i + 0.5) / 28;
        const x = dishCx - rx * 0.82 + u * rx * 1.64;
        const b = this.bands[i % 32];
        const env = Math.sin(u * Math.PI);
        const y = dishCy - 18 - env * (20 + b * 76) + Math.sin(i * 0.6 + this.time * 3.2) * 14;
        const dr = 3.8 + b * 9.5;
        const dg = ctx.createRadialGradient(x - dr * 0.34, y - dr * 0.34, 0.5, x, y, dr);
        dg.addColorStop(0, '#ffffff');
        dg.addColorStop(0.38, '#cbd5e1');
        dg.addColorStop(0.75, '#334155');
        dg.addColorStop(1, '#090d14');
        ctx.fillStyle = dg;
        ctx.beginPath();
        ctx.arc(x, y, dr, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (mode === 'kin8-origami') {
      // 3D Perspective Miura-Ori Kinetic Architectural Pavilion — Connected Folded Tessellation Mesh
      // with True Computed 3D Surface Normals, Studio Warm Key + Cool Rim Lighting & Recessed Crease AO
      this._drawGalleryBackdrop(ctx, w, h, '#121826', '#04060c');

      const cols = 14, rows = 8;
      const t = this.time;
      const focal = Math.min(w, h) * 1.25;
      const tiltX = 0.36 + Math.sin(t * 0.25) * 0.06;
      const tiltY = Math.sin(t * 0.20) * 0.16;
      const cosX = Math.cos(tiltX), sinX = Math.sin(tiltX);
      const cosY = Math.cos(tiltY), sinY = Math.sin(tiltY);

      // Build interconnected 3D Miura-Ori folded vertex lattice (exact shared mountain/valley hinges!)
      const grid = [];
      for (let r = 0; r <= rows; r++) {
        const row = [];
        for (let c = 0; c <= cols; c++) {
          const u = (c / cols) - 0.5;
          const v = (r / rows) - 0.5;
          const band = this.bands[(c * 2 + r * 3) % 32];
          // Breathing kinematic folding angle modulated by traveling acoustic wave
          const wave = Math.sin(u * 4.5 + v * 2.8 - t * 1.45) * 0.38 + 0.62;
          const foldAmp = (0.55 + band * 0.72) * wave;
          // Zigzag Miura-Ori herringbone displacement along rows + mountain/valley Z-creases along columns
          const zigX = (r % 2 === 0 ? 1 : -1) * 0.022 * foldAmp;
          const zigY = (c % 2 === 0 ? 1 : -1) * 0.018 * foldAmp;
          const x3 = (u * 1.24 + zigX) * w * 0.72;
          const y3 = (v * 0.92 + zigY) * h * 0.74;
          const creaseZ = ((c % 2 === 0 ? 1 : -1) * 28 + Math.sin(u * 5.0 - t * 1.2) * 20) * foldAmp;

          // Rotate in 3D space (Y yaw then X pitch) and perspective project
          const rx1 = x3 * cosY + creaseZ * sinY;
          const rz1 = -x3 * sinY + creaseZ * cosY;
          const ry2 = y3 * cosX - rz1 * sinX;
          const rz2 = y3 * sinX + rz1 * cosX;
          const zCam = focal + 280 + rz2;
          const sc = focal / Math.max(120, zCam);
          row.push({
            x: rx1, y: ry2, z: rz2,
            sx: cx + rx1 * sc,
            sy: cy + ry2 * sc * 0.96,
            band,
          });
        }
        grid.push(row);
      }

      // Soft warm architectural ambient halo glowing behind the kinetic titanium canopy
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const backGlow = ctx.createRadialGradient(cx, cy, 10, cx, cy, R * 1.65);
      backGlow.addColorStop(0, `rgba(56, 189, 248, ${(0.12 + this.mid * 0.12).toFixed(3)})`);
      backGlow.addColorStop(0.55, `rgba(251, 191, 36, ${(0.06 + this.bass * 0.08).toFixed(3)})`);
      backGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = backGlow;
      ctx.beginPath(); ctx.arc(cx, cy, R * 1.65, 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      // Collect & painter-sort all Miura-Ori facets back-to-front by average Z
      const facets = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const p00 = grid[r][c];
          const p10 = grid[r][c + 1];
          const p11 = grid[r + 1][c + 1];
          const p01 = grid[r + 1][c];
          // Compute true 3D surface normal via cross product
          const ax = p10.x - p00.x, ay = p10.y - p00.y, az = p10.z - p00.z;
          const bx = p01.x - p00.x, by = p01.y - p00.y, bz = p01.z - p00.z;
          let nx = ay * bz - az * by;
          let ny = az * bx - ax * bz;
          let nz = ax * by - ay * bx;
          const nLen = Math.hypot(nx, ny, nz) || 1;
          nx /= nLen; ny /= nLen; nz /= nLen;
          if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
          const avgZ = (p00.z + p10.z + p11.z + p01.z) * 0.25;
          facets.push({ p00, p10, p11, p01, nx, ny, nz, avgZ, band: (p00.band + p11.band) * 0.5 });
        }
      }
      facets.sort((a, b) => b.avgZ - a.avgZ);

      // Normalized warm studio key light (upper-left) & cool cyan architectural rim light (right)
      const keyL = [-0.52, -0.56, 0.64];
      const rimL = [0.68, -0.22, 0.70];
      const halfK = [-0.28, -0.30, 0.91];

      for (let i = 0; i < facets.length; i++) {
        const f = facets[i];
        const diffKey = Math.max(0, f.nx * keyL[0] + f.ny * keyL[1] + f.nz * keyL[2]);
        const diffRim = Math.max(0, f.nx * rimL[0] + f.ny * rimL[1] + f.nz * rimL[2]);
        const spec = Math.pow(Math.max(0, f.nx * halfK[0] + f.ny * halfK[1] + f.nz * halfK[2]), 14);
        const ao = 0.62 + 0.38 * f.nz;

        // Brushed champagne-titanium + cool slate anodized architectural metal shading
        const rr = Math.min(255, Math.round((20 + diffKey * 128 + diffRim * 34 + spec * 115 + f.band * 24) * ao));
        const gg = Math.min(255, Math.round((28 + diffKey * 118 + diffRim * 76 + spec * 122 + f.band * 32) * ao));
        const bb = Math.min(255, Math.round((44 + diffKey * 96 + diffRim * 118 + spec * 135 + f.band * 42) * ao));

        ctx.beginPath();
        ctx.moveTo(f.p00.sx, f.p00.sy);
        ctx.lineTo(f.p10.sx, f.p10.sy);
        ctx.lineTo(f.p11.sx, f.p11.sy);
        ctx.lineTo(f.p01.sx, f.p01.sy);
        ctx.closePath();
        ctx.fillStyle = `rgb(${rr}, ${gg}, ${bb})`;
        ctx.fill();

        // Crisp metallic fold crease edge catching specular studio light
        const edgeAlpha = (0.14 + spec * 0.45 + f.band * 0.22).toFixed(3);
        ctx.strokeStyle = spec > 0.22
          ? `rgba(254, 243, 199, ${edgeAlpha})`
          : `rgba(148, 197, 232, ${edgeAlpha})`;
        ctx.lineWidth = 0.85;
        ctx.stroke();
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
      // Museum-Grade 3D Inclined Clockwork Brass Heliocentric Orrery — Walnut Plinth,
      // Cabriole Scroll Legs, Meshing Toothed Spur Gears, Ringed Saturn & Solar Lantern
      this._drawGalleryBackdrop(ctx, w, h, '#1c150d', '#050403');
      const tilt = 0.43;
      const ocy = cy - R * 0.06;
      const ringRx = R * 1.18;
      const ringRy = ringRx * tilt;
      const baseY = ocy + R * 0.68;

      // 1. Museum Walnut Display Pedestal & Cast Shadow
      const tableG = ctx.createLinearGradient(0, baseY - 12, 0, h);
      tableG.addColorStop(0, '#140e09');
      tableG.addColorStop(1, '#050302');
      ctx.fillStyle = tableG;
      ctx.fillRect(0, baseY - 12, w, h - (baseY - 12));

      ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
      ctx.beginPath();
      ctx.ellipse(cx, baseY + 18, ringRx * 0.72, ringRx * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();

      // Turned mahogany/walnut stepped drum base plinth
      const plinthRx = ringRx * 0.56;
      const plinthG = ctx.createLinearGradient(cx - plinthRx, baseY, cx + plinthRx, baseY);
      plinthG.addColorStop(0, '#1f0f08');
      plinthG.addColorStop(0.28, '#522915');
      plinthG.addColorStop(0.55, '#6b361c');
      plinthG.addColorStop(0.82, '#3a1b0d');
      plinthG.addColorStop(1, '#180a05');
      ctx.fillStyle = plinthG;
      ctx.beginPath();
      ctx.ellipse(cx, baseY + 12, plinthRx, plinthRx * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(cx - plinthRx, baseY - 14, plinthRx * 2, 26);
      ctx.fillStyle = '#2d160b';
      ctx.beginPath();
      ctx.ellipse(cx, baseY - 14, plinthRx, plinthRx * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.45)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // 4 Curved Brass Cabriole Scroll Legs Supporting the Engraved Zodiac Horizon Ring
      for (const legA of [Math.PI * 0.2, Math.PI * 0.8, Math.PI * 1.2, Math.PI * 1.8]) {
        const topX = cx + Math.cos(legA) * ringRx * 0.96;
        const topY = ocy + Math.sin(legA) * ringRy * 0.96;
        const botX = cx + Math.cos(legA) * plinthRx * 0.86;
        const botY = baseY - 12 + Math.sin(legA) * plinthRx * 0.17;
        const legG = ctx.createLinearGradient(topX, topY, botX, botY);
        legG.addColorStop(0, '#fde68a');
        legG.addColorStop(0.5, '#b45309');
        legG.addColorStop(1, '#78350f');
        ctx.strokeStyle = legG;
        ctx.lineWidth = Math.sin(legA) > 0 ? 5.2 : 3.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(topX, topY);
        ctx.bezierCurveTo(topX * 0.9 + cx * 0.1, (topY + botY) * 0.5, botX * 1.08 - cx * 0.08, (topY + botY) * 0.55, botX, botY);
        ctx.stroke();
      }

      // 2. Interlocking Meshing Clockwork Brass Spur Gears in Tilted 3D Perspective
      const drawClockworkGear = (gx, gy, rOuter, teeth, rot, depthScale = 1) => {
        ctx.save();
        ctx.translate(gx, gy);
        ctx.scale(1, tilt);
        ctx.rotate(rot);
        const rRoot = rOuter * 0.85;
        ctx.beginPath();
        for (let i = 0; i < teeth; i++) {
          const a0 = (i / teeth) * Math.PI * 2;
          const a1 = ((i + 0.25) / teeth) * Math.PI * 2;
          const a2 = ((i + 0.55) / teeth) * Math.PI * 2;
          const a3 = ((i + 0.80) / teeth) * Math.PI * 2;
          if (i === 0) ctx.moveTo(Math.cos(a0) * rRoot, Math.sin(a0) * rRoot);
          else ctx.lineTo(Math.cos(a0) * rRoot, Math.sin(a0) * rRoot);
          ctx.lineTo(Math.cos(a1) * rOuter, Math.sin(a1) * rOuter);
          ctx.lineTo(Math.cos(a2) * rOuter, Math.sin(a2) * rOuter);
          ctx.lineTo(Math.cos(a3) * rRoot, Math.sin(a3) * rRoot);
        }
        ctx.closePath();
        const gg = ctx.createRadialGradient(-rOuter * 0.25, -rOuter * 0.25, rOuter * 0.1, 0, 0, rOuter);
        gg.addColorStop(0, '#fde68a');
        gg.addColorStop(0.55, '#b45309');
        gg.addColorStop(1, '#5c2808');
        ctx.fillStyle = gg;
        ctx.fill();
        ctx.strokeStyle = 'rgba(254, 243, 199, 0.52)';
        ctx.lineWidth = 1.4 / tilt;
        ctx.stroke();

        // Recessed gear cutouts & radial brass spokes
        ctx.fillStyle = 'rgba(18, 12, 7, 0.78)';
        for (let sp = 0; sp < 5; sp++) {
          const sa0 = (sp / 5) * Math.PI * 2 + 0.18;
          const sa1 = ((sp + 1) / 5) * Math.PI * 2 - 0.18;
          ctx.beginPath();
          ctx.arc(0, 0, rOuter * 0.66, sa0, sa1);
          ctx.arc(0, 0, rOuter * 0.28, sa1, sa0, true);
          ctx.closePath();
          ctx.fill();
        }
        // Center axle collar
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(0, 0, rOuter * 0.15 * depthScale, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      };

      const gearY = ocy + R * 0.34;
      drawClockworkGear(cx - R * 0.34, gearY + 6, R * 0.26, 16, -this.walkPhase * 0.85);
      drawClockworkGear(cx + R * 0.36, gearY + 4, R * 0.22, 14, -this.walkPhase * 1.05);
      drawClockworkGear(cx, gearY, R * 0.42, 24, this.walkPhase * 0.55);
      drawClockworkGear(cx, gearY - 14, R * 0.28, 18, -this.walkPhase * 0.78);

      // 3. Back Half of Engraved Double-Beveled Brass Zodiac Horizon Ring
      const drawZodiacRingHalf = (frontHalf) => {
        const sA = frontHalf ? 0 : Math.PI;
        const eA = frontHalf ? Math.PI : Math.PI * 2;
        const rg = ctx.createLinearGradient(cx - ringRx, ocy, cx + ringRx, ocy);
        rg.addColorStop(0, '#78350f');
        rg.addColorStop(0.26, '#f59e0b');
        rg.addColorStop(0.5, '#fef3c7');
        rg.addColorStop(0.76, '#b45309');
        rg.addColorStop(1, '#451a03');
        ctx.strokeStyle = rg;
        ctx.lineWidth = frontHalf ? 12 : 9;
        ctx.beginPath();
        ctx.ellipse(cx, ocy, ringRx, ringRy, 0, sA, eA);
        ctx.stroke();

        // Crisp radial zodiac degree ticks
        for (let t = 0; t < 72; t++) {
          const a = (t / 72) * Math.PI * 2;
          const isFront = Math.sin(a) >= 0;
          if (isFront !== frontHalf) continue;
          const major = t % 6 === 0;
          const r0 = major ? 0.94 : 0.965;
          const r1 = major ? 1.045 : 1.02;
          ctx.strokeStyle = major ? 'rgba(255, 251, 235, 0.72)' : 'rgba(251, 191, 36, 0.34)';
          ctx.lineWidth = major ? 1.7 : 0.9;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * ringRx * r0, ocy + Math.sin(a) * ringRy * r0);
          ctx.lineTo(cx + Math.cos(a) * ringRx * r1, ocy + Math.sin(a) * ringRy * r1);
          ctx.stroke();
        }
      };
      drawZodiacRingHalf(false);

      // Delicate engraved brass orbital track ellipses on the ecliptic plane
      const planetSpecs = [
        { name: 'Mercury', orb: 0.23, speed: 1.55, r: 5.5, c0: '#f5d0a9', c1: '#a87c5a', c2: '#3f2a1d', phase: 0.6 },
        { name: 'Venus',   orb: 0.34, speed: 1.12, r: 8.2, c0: '#fffbeb', c1: '#f59e0b', c2: '#78350f', phase: 2.2 },
        { name: 'Earth',   orb: 0.47, speed: 0.84, r: 9.8, c0: '#e0f2fe', c1: '#0284c7', c2: '#0f172a', phase: 4.1, moon: true },
        { name: 'Mars',    orb: 0.60, speed: 0.66, r: 7.4, c0: '#fed7aa', c1: '#dc2626', c2: '#450a0a', phase: 5.4 },
        { name: 'Jupiter', orb: 0.76, speed: 0.44, r: 15.5, c0: '#fef3c7', c1: '#d97706', c2: '#451a03', phase: 1.4, banded: true },
        { name: 'Saturn',  orb: 0.92, speed: 0.31, r: 13.0, c0: '#fef9c3', c1: '#ca8a04', c2: '#422006', phase: 3.3, ringed: true },
      ];
      for (const ps of planetSpecs) {
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.22)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.ellipse(cx, ocy, ringRx * ps.orb, ringRy * ps.orb, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 4. Depth-Sorted 3D Bodies (6 Planets + Central Solar Lantern + Brass Cantilever Arms)
      const bodies = [];
      bodies.push({ kind: 'sun', z: 0 });
      for (let i = 0; i < planetSpecs.length; i++) {
        const ps = planetSpecs[i];
        const a = this.walkPhase * ps.speed + ps.phase;
        const b = this.bands[(i * 5 + 2) % 32];
        const px = cx + Math.cos(a) * ringRx * ps.orb;
        const py = ocy + Math.sin(a) * ringRy * ps.orb;
        const z = Math.sin(a) * ps.orb;
        bodies.push({ kind: 'planet', ps, i, a, b, px, py, z });
      }
      bodies.sort((u, v) => u.z - v.z);

      // Central vertical brass drive spindle shaft rising from gears to solar lantern
      const shaftG = ctx.createLinearGradient(cx - 7, ocy, cx + 7, ocy);
      shaftG.addColorStop(0, '#78350f');
      shaftG.addColorStop(0.45, '#fde68a');
      shaftG.addColorStop(1, '#451a03');
      ctx.fillStyle = shaftG;
      ctx.fillRect(cx - 5.5, ocy - 8, 11, gearY - ocy + 8);

      for (const item of bodies) {
        if (item.kind === 'sun') {
          // Incandescent Glass-Enclosed Solar Lantern Core
          const sunR = 26 + this.bass * 11;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const halo = ctx.createRadialGradient(cx, ocy - 18, sunR * 0.4, cx, ocy - 18, sunR * 3.1);
          halo.addColorStop(0, `rgba(255, 245, 190, ${(0.45 + this.bass * 0.28).toFixed(3)})`);
          halo.addColorStop(0.4, `rgba(245, 158, 11, ${(0.22 + this.energy * 0.16).toFixed(3)})`);
          halo.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(cx, ocy - 18, sunR * 3.1, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          const sunG = ctx.createRadialGradient(cx - sunR * 0.28, ocy - 18 - sunR * 0.28, 2, cx, ocy - 18, sunR);
          sunG.addColorStop(0, '#ffffff');
          sunG.addColorStop(0.32, '#fef08a');
          sunG.addColorStop(0.72, '#f59e0b');
          sunG.addColorStop(1, '#92400e');
          ctx.fillStyle = sunG;
          ctx.beginPath();
          ctx.arc(cx, ocy - 18, sunR, 0, Math.PI * 2);
          ctx.fill();
          // Brass meridian gimbal cradle around the sun sphere
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.arc(cx, ocy - 18, sunR + 4, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          const { ps, i, a, b, px, py, z } = item;
          const depthScale = 0.82 + (z + 1) * 0.16;
          const collarY = ocy + 8 + i * 7.5;
          const planetY = py - 18 * depthScale;
          const pr = (ps.r + b * 4.5) * depthScale;

          // Stepped brass cantilever arm + knurled collar + vertical planet stem
          ctx.strokeStyle = 'rgba(217, 119, 6, 0.65)';
          ctx.lineWidth = 2.4 * depthScale;
          ctx.beginPath();
          ctx.moveTo(cx, collarY);
          ctx.lineTo(px, py + 12);
          ctx.lineTo(px, planetY);
          ctx.stroke();

          // Knurled brass elbow collar
          ctx.fillStyle = '#fbbf24';
          ctx.beginPath();
          ctx.arc(px, py + 12, 3.2 * depthScale, 0, Math.PI * 2);
          ctx.fill();

          // Back half of Saturn's planetary rings (behind planet sphere)
          if (ps.ringed) {
            ctx.save();
            ctx.translate(px, planetY);
            ctx.rotate(-0.26);
            ctx.strokeStyle = 'rgba(254, 240, 138, 0.52)';
            ctx.lineWidth = 3.2 * depthScale;
            ctx.beginPath();
            ctx.ellipse(0, 0, pr * 2.15, pr * 0.56, 0, Math.PI, Math.PI * 2);
            ctx.stroke();
            ctx.strokeStyle = 'rgba(217, 119, 6, 0.38)';
            ctx.lineWidth = 1.8 * depthScale;
            ctx.beginPath();
            ctx.ellipse(0, 0, pr * 1.72, pr * 0.44, 0, Math.PI, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          // Sun-lit 3D shaded planet sphere (highlight faces the central solar lantern!)
          const toSunX = cx - px;
          const toSunY = (ocy - 18) - planetY;
          const dSun = Math.hypot(toSunX, toSunY) || 1;
          const hlX = px + (toSunX / dSun) * pr * 0.42;
          const hlY = planetY + (toSunY / dSun) * pr * 0.42;
          const pg = ctx.createRadialGradient(hlX, hlY, pr * 0.08, px, planetY, pr);
          pg.addColorStop(0, ps.c0);
          pg.addColorStop(0.52, ps.c1);
          pg.addColorStop(1, ps.c2);
          ctx.fillStyle = pg;
          ctx.beginPath();
          ctx.arc(px, planetY, pr, 0, Math.PI * 2);
          ctx.fill();

          // Subtle atmospheric storm bands on Jupiter
          if (ps.banded) {
            ctx.save();
            ctx.beginPath();
            ctx.arc(px, planetY, pr, 0, Math.PI * 2);
            ctx.clip();
            ctx.strokeStyle = 'rgba(120, 53, 15, 0.36)';
            ctx.lineWidth = 2.2;
            for (const by of [-0.42, 0.05, 0.44]) {
              ctx.beginPath();
              ctx.ellipse(px, planetY + by * pr, pr * 1.05, pr * 0.22, -0.15, 0, Math.PI * 2);
              ctx.stroke();
            }
            ctx.restore();
          }

          // Front half of Saturn's planetary rings (wrapping cleanly in FRONT of sphere)
          if (ps.ringed) {
            ctx.save();
            ctx.translate(px, planetY);
            ctx.rotate(-0.26);
            ctx.strokeStyle = 'rgba(254, 240, 138, 0.78)';
            ctx.lineWidth = 3.4 * depthScale;
            ctx.beginPath();
            ctx.ellipse(0, 0, pr * 2.15, pr * 0.56, 0, 0, Math.PI);
            ctx.stroke();
            ctx.strokeStyle = 'rgba(217, 119, 6, 0.52)';
            ctx.lineWidth = 1.8 * depthScale;
            ctx.beginPath();
            ctx.ellipse(0, 0, pr * 1.72, pr * 0.44, 0, 0, Math.PI);
            ctx.stroke();
            ctx.restore();
          }

          // Miniature silver Moon orbiting Earth on a fine brass fork
          if (ps.moon) {
            const ma = this.walkPhase * 4.4;
            const mx = px + Math.cos(ma) * pr * 2.1;
            const my = planetY + Math.sin(ma) * pr * 0.9;
            ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.moveTo(px, planetY + pr * 0.4);
            ctx.lineTo(mx, my);
            ctx.stroke();
            ctx.fillStyle = '#e2e8f0';
            ctx.beginPath();
            ctx.arc(mx, my, 2.8 * depthScale, 0, Math.PI * 2);
            ctx.fill();
          }
          if (a < -999) ctx.stroke();
        }
      }

      // 5. Front Half of Engraved Brass Zodiac Horizon Ring (cleanly foregrounding the orrery!)
      drawZodiacRingHalf(true);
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
        ctx.save();
        ctx.translate(mx, my);
        ctx.scale(mr, mr * 0.42);
        const mistG = ctx.createRadialGradient(0, 0, 0.04, 0, 0, 1);
        mistG.addColorStop(0, `rgba(186, 230, 253, ${(0.12 + this.bass * 0.12).toFixed(3)})`);
        mistG.addColorStop(0.55, `rgba(186, 230, 253, ${(0.04 + this.bass * 0.04).toFixed(3)})`);
        mistG.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = mistG;
        ctx.beginPath();
        ctx.arc(0, 0, 1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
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
      // kin8-polyrhythm — Monumental 3D Architectural Pendulum Wave Sculpture
      // Receding Brass & Walnut Gantry, 16 Graduated Harmonic Pendulums, Phase Ribbon & Slate Reflection
      this._drawGalleryBackdrop(ctx, w, h, '#101826', '#04070d');
      const floorY = h * 0.815;

      // Subtle architectural fluted gallery wall pilasters & baseboard molding
      ctx.save();
      for (let col = 0; col < 9; col++) {
        const px = (col + 0.5) * (w / 9);
        const pilG = ctx.createLinearGradient(px - 22, 0, px + 22, 0);
        pilG.addColorStop(0, 'rgba(255, 255, 255, 0)');
        pilG.addColorStop(0.45, 'rgba(148, 163, 184, 0.032)');
        pilG.addColorStop(0.55, 'rgba(2, 6, 14, 0.08)');
        pilG.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = pilG;
        ctx.fillRect(px - 22, 0, 44, floorY);
      }
      ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.fillRect(0, floorY - 12, w, 12);
      ctx.restore();

      // 1. Dark Polished Black-Slate Museum Floor & Overhead Gallery Spotlight Cone
      const floorG = ctx.createLinearGradient(0, floorY, 0, h);
      floorG.addColorStop(0, '#0d1422');
      floorG.addColorStop(0.35, '#070b14');
      floorG.addColorStop(1, '#020408');
      ctx.fillStyle = floorG;
      ctx.fillRect(0, floorY, w, h - floorY);

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.20)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, floorY);
      ctx.lineTo(w, floorY);
      ctx.stroke();

      // Subtle architectural overhead gallery track light wash
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const spotG = ctx.createRadialGradient(cx, h * 0.08, 10, cx, h * 0.44, R * 1.45);
      spotG.addColorStop(0, `rgba(186, 230, 253, ${(0.12 + this.energy * 0.08).toFixed(3)})`);
      spotG.addColorStop(0.55, 'rgba(56, 189, 248, 0.04)');
      spotG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = spotG;
      ctx.fillRect(0, 0, w, floorY);
      ctx.restore();

      // 2. 3D Perspective Gantry Projection (cleanly framed inside viewport with ~10% headroom!)
      const projGantry = (tDepth, lateral, heightFromFloor) => {
        const z = 0.08 + tDepth * 1.48;
        const persp = 1.06 / (1.0 + z * 0.64);
        // Three-quarter architectural viewing angle showcasing all 16 pendulums along a diagonal receding spine
        const spineX = cx + (tDepth - 0.46) * w * 0.44;
        const sx = spineX + lateral * R * 0.96 * persp;
        const sy = floorY - heightFromFloor * h * 0.58 * persp - tDepth * h * 0.075;
        return { x: sx, y: sy, s: persp };
      };

      const drawAFrame = (tDepth, isFront) => {
        const top = projGantry(tDepth, 0, 1.04);
        const legL = projGantry(tDepth, -0.58, 0);
        const legR = projGantry(tDepth, 0.58, 0);
        const barL = projGantry(tDepth, -0.49, 0.16);
        const barR = projGantry(tDepth, 0.49, 0.16);

        // Floor contact shadow under A-frame feet
        ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
        ctx.beginPath();
        ctx.ellipse(legL.x, legL.y + 3, 20 * legL.s, 4.5 * legL.s, 0, 0, Math.PI * 2);
        ctx.ellipse(legR.x, legR.y + 3, 20 * legR.s, 4.5 * legR.s, 0, 0, Math.PI * 2);
        ctx.fill();

        // Sculpted dark-walnut & blackened-steel A-frame stanchions
        const stG = ctx.createLinearGradient(top.x, top.y, legL.x, legL.y);
        stG.addColorStop(0, isFront ? '#92400e' : '#522106');
        stG.addColorStop(0.5, isFront ? '#451a03' : '#271105');
        stG.addColorStop(1, '#1c1917');
        ctx.strokeStyle = stG;
        ctx.lineWidth = (isFront ? 9.5 : 6.2) * top.s;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(legL.x, legL.y);
        ctx.lineTo(top.x, top.y);
        ctx.lineTo(legR.x, legR.y);
        ctx.stroke();

        // Lower solid walnut & brass tie-rod cross-brace supporting the chime rail
        ctx.strokeStyle = isFront ? 'rgba(251, 191, 36, 0.62)' : 'rgba(217, 119, 6, 0.34)';
        ctx.lineWidth = (isFront ? 3.2 : 2.0) * top.s;
        ctx.beginPath();
        ctx.moveTo(barL.x, barL.y);
        ctx.lineTo(barR.x, barR.y);
        ctx.stroke();

        // Machined brass apex crown cap
        const capG = ctx.createRadialGradient(top.x - 2, top.y - 2, 1, top.x, top.y, 8 * top.s);
        capG.addColorStop(0, '#fef3c7');
        capG.addColorStop(0.55, '#d97706');
        capG.addColorStop(1, '#78350f');
        ctx.fillStyle = capG;
        ctx.beginPath();
        ctx.arc(top.x, top.y, 7.2 * top.s, 0, Math.PI * 2);
        ctx.fill();
      };

      // Rear A-frame stanchion (drawn behind pendulums)
      drawAFrame(1.04, false);

      // Receding brushed-brass overhead pivot rail spanning cleanly from front crown to rear crown
      const railFront = projGantry(0.0, 0, 1.04);
      const railBack = projGantry(1.04, 0, 1.04);
      const railG = ctx.createLinearGradient(railFront.x, railFront.y, railBack.x, railBack.y);
      railG.addColorStop(0, '#fde68a');
      railG.addColorStop(0.5, '#d97706');
      railG.addColorStop(1, '#78350f');
      ctx.strokeStyle = railG;
      ctx.lineWidth = 6.2;
      ctx.beginPath();
      ctx.moveTo(railFront.x, railFront.y);
      ctx.lineTo(railBack.x, railBack.y);
      ctx.stroke();

      // Lower illuminated acoustic chime resonator spine anchored cleanly into front & rear A-frame cross-braces
      const chF = projGantry(0.0, 0, 0.16);
      const chB = projGantry(1.04, 0, 0.16);
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.55)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(chF.x, chF.y);
      ctx.lineTo(chB.x, chB.y);
      ctx.stroke();

      // 3. Precompute all 16 Graduated Harmonic Pendulums (Rich 3D Sinusoidal / Double-Helix Wave Braid!)
      const N = 16;
      const pends = new Array(N);
      const waveT = this.time + 8.6; // starts immediately inside a rich multi-crested 3D helical wave pattern!
      for (let i = 0; i < N; i++) {
        const u = 0.05 + (i / (N - 1)) * 0.92; // spans cleanly between front (0.0) and rear (1.04) A-frames
        const b = this.bands[Math.min(31, i * 2)];
        // Authentic Mach's pendulum wave frequency ladder with unmistakable 3D sinusoidal twist
        const omega = 1.18 + i * 0.21;
        const maxSwing = 0.64 + this.energy * 0.14;
        const swingA = Math.sin(waveT * omega) * maxSwing;
        const rodLen = 0.78 - (i / (N - 1)) * 0.10; // graduated physical length
        const pivot = projGantry(u, 0, 1.04);
        const lat = Math.sin(swingA) * rodLen * 0.88;
        const bobH = 1.04 - Math.cos(swingA) * rodLen;
        const bob = projGantry(u, lat, bobH);
        const strike = projGantry(u, 0, 0.16);
        const crossing = Math.max(0, 1 - Math.abs(swingA) / 0.18);
        const trail = [];
        for (let k = 1; k <= 4; k++) {
          const ta = Math.sin((waveT - k * 0.042) * omega) * maxSwing;
          trail.push(projGantry(u, Math.sin(ta) * rodLen * 0.88, 1.04 - Math.cos(ta) * rodLen));
        }
        pends[i] = { i, u, b, pivot, bob, strike, crossing, trail };
      }

      // 4. Mirrored Reflection of the Glowing Pendulum Wave on the Polished Black-Slate Floor
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const p = pends[i];
        const reflY = floorY + (floorY - p.bob.y) * 0.28;
        if (i === 0) ctx.moveTo(p.bob.x, reflY); else ctx.lineTo(p.bob.x, reflY);
      }
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.lineWidth = 3.0;
      ctx.stroke();

      for (let i = N - 1; i >= 0; i--) {
        const p = pends[i];
        const reflY = floorY + (floorY - p.bob.y) * 0.28;
        if (reflY > h + 20) continue;
        const col = i % 3 === 0 ? '52, 211, 153' : i % 3 === 1 ? '56, 189, 248' : '251, 191, 36';
        const rr = (10 + p.b * 9) * p.bob.s;
        const rg = ctx.createRadialGradient(p.bob.x, reflY, 0, p.bob.x, reflY, rr * 1.4);
        rg.addColorStop(0, `rgba(${col}, ${(0.24 + p.b * 0.16).toFixed(3)})`);
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.ellipse(p.bob.x, reflY, rr * 1.35, rr * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 5. Luminous Persistence-of-Motion Harmonic Phase Wave Spine Connecting All 16 Bobs
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const waveG = ctx.createLinearGradient(pends[0].bob.x, pends[0].bob.y, pends[N - 1].bob.x, pends[N - 1].bob.y);
      waveG.addColorStop(0, 'rgba(52, 211, 153, 0.78)');
      waveG.addColorStop(0.5, 'rgba(56, 189, 248, 0.72)');
      waveG.addColorStop(1, 'rgba(251, 191, 36, 0.65)');
      ctx.strokeStyle = waveG;
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const p = pends[i];
        if (i === 0) ctx.moveTo(p.bob.x, p.bob.y);
        else {
          const prev = pends[i - 1];
          const mx = (prev.bob.x + p.bob.x) * 0.5;
          const my = (prev.bob.y + p.bob.y) * 0.5;
          ctx.quadraticCurveTo(prev.bob.x, prev.bob.y, mx, my);
        }
      }
      ctx.lineTo(pends[N - 1].bob.x, pends[N - 1].bob.y);
      ctx.stroke();
      ctx.restore();

      // 6. Draw All 16 Pendulums Back-to-Front (Proper 3D Depth Occlusion!)
      for (let i = N - 1; i >= 0; i--) {
        const p = pends[i];
        const col = i % 3 === 0 ? '#34d399' : i % 3 === 1 ? '#38bdf8' : '#fbbf24';
        const rgb = i % 3 === 0 ? '52, 211, 153' : i % 3 === 1 ? '56, 189, 248' : '251, 191, 36';

        // Brass chime resonator node mounted on the lower strike rail
        ctx.fillStyle = '#b45309';
        ctx.beginPath();
        ctx.ellipse(p.strike.x, p.strike.y, 4.5 * p.strike.s, 2.2 * p.strike.s, 0, 0, Math.PI * 2);
        ctx.fill();

        // Acoustic resonance chime flash when pendulum crosses center
        if (p.crossing > 0.05) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const cg = ctx.createRadialGradient(p.strike.x, p.strike.y, 0, p.strike.x, p.strike.y, 16 * p.strike.s);
          cg.addColorStop(0, `rgba(255, 255, 255, ${(p.crossing * 0.85).toFixed(3)})`);
          cg.addColorStop(0.45, `rgba(${rgb}, ${(p.crossing * 0.55).toFixed(3)})`);
          cg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = cg;
          ctx.beginPath();
          ctx.arc(p.strike.x, p.strike.y, 16 * p.strike.s, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Machined brass knife-edge pivot bearing collar on overhead rail
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(p.pivot.x, p.pivot.y, 3.8 * p.pivot.s, 0, Math.PI * 2);
        ctx.fill();

        // Taut gleaming steel suspension rod
        ctx.strokeStyle = `rgba(203, 213, 225, ${(0.30 + (1 - p.u) * 0.42).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.9, 1.8 * p.bob.s);
        ctx.beginPath();
        ctx.moveTo(p.pivot.x, p.pivot.y);
        ctx.lineTo(p.bob.x, p.bob.y);
        ctx.stroke();

        // Soft motion-trail arc behind moving bob
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = `rgba(${rgb}, ${(0.28 + p.b * 0.34).toFixed(3)})`;
        ctx.lineWidth = (2.8 + p.b * 2.4) * p.bob.s;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.bob.x, p.bob.y);
        for (const tp of p.trail) ctx.lineTo(tp.x, tp.y);
        ctx.stroke();

        // Illuminated blown-glass aura around the brass pendulum bob
        const bobR = (9.5 + p.b * 7.2) * p.bob.s;
        const auraG = ctx.createRadialGradient(p.bob.x, p.bob.y, bobR * 0.2, p.bob.x, p.bob.y, bobR * 2.3);
        auraG.addColorStop(0, `rgba(${rgb}, ${(0.40 + p.b * 0.36).toFixed(3)})`);
        auraG.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = auraG;
        ctx.beginPath();
        ctx.arc(p.bob.x, p.bob.y, bobR * 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Shaded 3D Machined Brass & Illuminated Glass Bob Sphere + Brass Finial Collar
        const bg = ctx.createRadialGradient(p.bob.x - bobR * 0.32, p.bob.y - bobR * 0.32, 1, p.bob.x, p.bob.y, bobR);
        bg.addColorStop(0, '#ffffff');
        bg.addColorStop(0.38, col);
        bg.addColorStop(0.82, '#1e293b');
        bg.addColorStop(1, '#090d16');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(p.bob.x, p.bob.y, bobR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(254, 243, 199, 0.58)';
        ctx.lineWidth = 1.2 * p.bob.s;
        ctx.stroke();
      }

      // Foreground A-frame stanchion (cleanly framed with top margin!)
      drawAFrame(0.0, true);
    }
  }
}
