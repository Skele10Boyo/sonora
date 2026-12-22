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
      // 3D 1-Point Perspective Stadium Concert Arena — Receding Box-Truss Catwalks,
      // Curved Backstage LED Wall, Volumetric Moving-Head Beams, Stage Reflections & Rim-Lit Crowd
      const vpX = cx;
      const vpY = h * 0.54;
      const stageBackY = h * 0.62;
      const stageFrontY = h * 0.79;

      // 1. Deep Vaulted Arena Atmosphere Backdrop
      const bg = ctx.createRadialGradient(vpX, vpY * 0.9, 20, vpX, vpY, Math.max(w, h) * 0.85);
      bg.addColorStop(0, '#13162b');
      bg.addColorStop(0.42, '#070a16');
      bg.addColorStop(0.78, '#04060d');
      bg.addColorStop(1, '#020307');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Subtle receding arena ceiling structural rafters & upper bowl seating tiers
      ctx.save();
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.22)';
      ctx.lineWidth = 1.4;
      for (const sx of [0.02, 0.14, 0.28, 0.72, 0.86, 0.98]) {
        ctx.beginPath();
        ctx.moveTo(w * sx, 0);
        ctx.lineTo(vpX + (w * sx - vpX) * 0.36, stageBackY * 0.44);
        ctx.stroke();
      }
      // Distant stadium upper-tier amber/cyan exit & walkway pinpoints
      for (let side of [-1, 1]) {
        for (let row = 0; row < 3; row++) {
          const ry = h * (0.34 + row * 0.075);
          const rx0 = cx + side * (w * (0.29 + row * 0.04));
          const rx1 = cx + side * (w * 0.49);
          ctx.strokeStyle = 'rgba(71, 85, 105, 0.18)';
          ctx.lineWidth = 1.0;
          ctx.beginPath();
          ctx.moveTo(rx0, ry);
          ctx.lineTo(rx1, ry + h * 0.05);
          ctx.stroke();
          for (let p = 0; p < 6; p++) {
            const u = (p + 0.5) / 6;
            const px = rx0 + (rx1 - rx0) * u;
            const py = ry + h * 0.05 * u;
            ctx.fillStyle = p % 2 === 0 ? 'rgba(56, 189, 248, 0.22)' : 'rgba(251, 191, 36, 0.18)';
            ctx.fillRect(px, py - 1, 2.2, 2.2);
          }
        }
      }
      ctx.restore();

      // 2. Curved Panoramic Backstage High-Resolution LED Visual Monolith Wall
      const wallL = cx - w * 0.29;
      const wallR = cx + w * 0.29;
      const wallW = wallR - wallL;
      const wallT = h * 0.24;
      const wallB = stageBackY;
      const wallH = wallB - wallT;

      ctx.save();
      // Backlight halo spilling behind the LED wall
      ctx.globalCompositeOperation = 'lighter';
      const wallGlow = ctx.createRadialGradient(cx, (wallT + wallB) * 0.5, wallW * 0.08, cx, (wallT + wallB) * 0.5, wallW * 0.72);
      wallGlow.addColorStop(0, `rgba(56, 189, 248, ${(0.18 + this.energy * 0.22).toFixed(3)})`);
      wallGlow.addColorStop(0.5, `rgba(244, 63, 94, ${(0.12 + this.bass * 0.18).toFixed(3)})`);
      wallGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = wallGlow;
      ctx.fillRect(wallL - 120, wallT - 80, wallW + 240, wallH + 160);
      ctx.restore();

      // Framed LED screen surface (slight concave perspective arch)
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(wallL, wallT);
      ctx.quadraticCurveTo(cx, wallT + 14, wallR, wallT);
      ctx.lineTo(wallR, wallB);
      ctx.quadraticCurveTo(cx, wallB - 8, wallL, wallB);
      ctx.closePath();
      ctx.fillStyle = '#050814';
      ctx.fill();
      ctx.clip();

      // Live touring concert LED backdrop production: luminous nebula horizon + concentric architectural light-portal + fine harmonic shimmer
      const ledBg = ctx.createRadialGradient(cx, (wallT + wallB) * 0.48, 8, cx, (wallT + wallB) * 0.52, wallW * 0.62);
      ledBg.addColorStop(0.00, `rgba(224, 242, 254, ${(0.35 + this.bass * 0.28).toFixed(3)})`);
      ledBg.addColorStop(0.28, `rgba(56, 189, 248, ${(0.28 + this.energy * 0.24).toFixed(3)})`);
      ledBg.addColorStop(0.62, `rgba(190, 24, 93, ${(0.22 + this.mid * 0.20).toFixed(3)})`);
      ledBg.addColorStop(1.00, '#040610');
      ctx.fillStyle = ledBg;
      ctx.fillRect(wallL, wallT, wallW, wallH);

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      // Receding luminous geometric light-tunnel arches pulsing on the LED monolith
      const portalCy = wallT + wallH * 0.52;
      for (let p = 0; p < 7; p++) {
        const phase = ((p / 7) + t * 0.22) % 1;
        const sc = 0.14 + Math.pow(phase, 1.45) * 0.92;
        const pw = wallW * 0.48 * sc;
        const ph = wallH * 0.48 * sc;
        const b = this.bands[(p * 5) % 32];
        const fade = Math.sin(phase * Math.PI);
        ctx.strokeStyle = p % 2 === 0
          ? `rgba(125, 211, 252, ${(fade * (0.28 + b * 0.48)).toFixed(3)})`
          : `rgba(244, 114, 182, ${(fade * (0.24 + b * 0.44)).toFixed(3)})`;
        ctx.lineWidth = 1.4 + sc * 2.8 + b * 2.0;
        ctx.beginPath();
        ctx.ellipse(cx, portalCy, pw, ph, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Sweeping holographic harmonic horizon ribbon across center of LED screen
      for (let wv = 0; wv < 3; wv++) {
        ctx.beginPath();
        const steps = 64;
        for (let s = 0; s <= steps; s++) {
          const u = s / steps;
          const sym = Math.abs(u - 0.5) * 2;
          const b = this.bands[Math.min(39, Math.floor(sym * 30))];
          const sx = wallL + u * wallW;
          const env = Math.sin(u * Math.PI);
          const sy = portalCy + Math.sin(u * Math.PI * (4 + wv * 2) - t * (2.6 + wv)) * wallH * (0.08 + b * 0.22) * env;
          if (s === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
        }
        ctx.strokeStyle = wv === 0
          ? 'rgba(248, 250, 252, 0.72)'
          : wv === 1
            ? 'rgba(56, 189, 248, 0.55)'
            : 'rgba(244, 63, 94, 0.48)';
        ctx.lineWidth = wv === 0 ? 2.4 : 4.2;
        ctx.stroke();
      }

      // Radiant glowing solar horizon disc in dead center of LED wall
      const sunR = wallH * (0.16 + this.bass * 0.12);
      const sunG = ctx.createRadialGradient(cx, portalCy, 2, cx, portalCy, sunR * 1.9);
      sunG.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
      sunG.addColorStop(0.32, 'rgba(125, 211, 252, 0.55)');
      sunG.addColorStop(0.68, 'rgba(244, 63, 94, 0.24)');
      sunG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sunG;
      ctx.beginPath();
      ctx.arc(cx, portalCy, sunR * 1.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Ultra-subtle LED cabinet micro-grid mullions (delicate, never blocky)
      ctx.strokeStyle = 'rgba(2, 6, 18, 0.26)';
      ctx.lineWidth = 0.85;
      for (let r = 1; r < 6; r++) {
        const y = wallT + (r / 6) * wallH;
        ctx.beginPath();
        ctx.moveTo(wallL, y);
        ctx.lineTo(wallR, y);
        ctx.stroke();
      }
      ctx.restore();

      // Structural dark-aluminum bezel framing the curved LED wall
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(wallL, wallT);
      ctx.quadraticCurveTo(cx, wallT + 14, wallR, wallT);
      ctx.lineTo(wallR, wallB);
      ctx.quadraticCurveTo(cx, wallB - 8, wallL, wallB);
      ctx.closePath();
      ctx.stroke();

      // 3. Multi-Tier Specular Perspective Concert Stage Deck & Smooth Diffused LED Reflection Wash
      const deckBackL = cx - w * 0.33;
      const deckBackR = cx + w * 0.33;
      const deckFrontL = cx - w * 0.46;
      const deckFrontR = cx + w * 0.46;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(deckBackL, stageBackY);
      ctx.lineTo(deckBackR, stageBackY);
      ctx.lineTo(deckFrontR, stageFrontY);
      ctx.lineTo(deckFrontL, stageFrontY);
      ctx.closePath();
      const deckG = ctx.createLinearGradient(0, stageBackY, 0, stageFrontY);
      deckG.addColorStop(0, '#0d1424');
      deckG.addColorStop(0.42, '#070b16');
      deckG.addColorStop(1, '#03050b');
      ctx.fillStyle = deckG;
      ctx.fill();
      ctx.clip();

      // Smooth diffused glossy reflection of the LED portal & horizon colors across dark obsidian stage deck
      ctx.globalCompositeOperation = 'lighter';
      const reflCenter = ctx.createRadialGradient(cx, stageBackY + 4, 8, cx, stageBackY + (stageFrontY - stageBackY) * 0.38, wallW * 0.56);
      reflCenter.addColorStop(0.00, `rgba(224, 242, 254, ${(0.22 + this.bass * 0.16).toFixed(3)})`);
      reflCenter.addColorStop(0.32, `rgba(56, 189, 248, ${(0.16 + this.energy * 0.14).toFixed(3)})`);
      reflCenter.addColorStop(0.68, `rgba(244, 63, 94, ${(0.09 + this.mid * 0.08).toFixed(3)})`);
      reflCenter.addColorStop(1.00, 'rgba(0,0,0,0)');
      ctx.fillStyle = reflCenter;
      ctx.fillRect(deckFrontL, stageBackY, deckFrontR - deckFrontL, stageFrontY - stageBackY);

      // Subtle receding stage-deck panel seams (realistic matte-lacquer deck planks)
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1.0;
      for (let s = 1; s < 12; s++) {
        const u = s / 12;
        ctx.beginPath();
        ctx.moveTo(deckBackL + u * (deckBackR - deckBackL), stageBackY);
        ctx.lineTo(deckFrontL + u * (deckFrontR - deckFrontL), stageFrontY);
        ctx.stroke();
      }
      ctx.restore();

      // Stage deck edge trim, LED lip strip & sub-bass riser face
      ctx.fillStyle = '#070a12';
      ctx.fillRect(deckFrontL, stageFrontY, deckFrontR - deckFrontL, h * 0.07);
      const lipG = ctx.createLinearGradient(deckFrontL, stageFrontY, deckFrontR, stageFrontY);
      lipG.addColorStop(0, 'rgba(56, 189, 248, 0.2)');
      lipG.addColorStop(0.3, `rgba(56, 189, 248, ${(0.55 + this.bass * 0.4).toFixed(3)})`);
      lipG.addColorStop(0.5, '#f8fafc');
      lipG.addColorStop(0.7, `rgba(244, 63, 94, ${(0.55 + this.bass * 0.4).toFixed(3)})`);
      lipG.addColorStop(1, 'rgba(244, 63, 94, 0.2)');
      ctx.strokeStyle = lipG;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(deckFrontL, stageFrontY);
      ctx.lineTo(deckFrontR, stageFrontY);
      ctx.stroke();

      // Stage monitor wedges along the downstage lip
      for (let m = 0; m < 6; m++) {
        const mx = deckFrontL + ((m + 0.85) / 6.7) * (deckFrontR - deckFrontL);
        ctx.fillStyle = '#111827';
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.42)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(mx - 18, stageFrontY - 2);
        ctx.lineTo(mx - 12, stageFrontY - 12);
        ctx.lineTo(mx + 12, stageFrontY - 12);
        ctx.lineTo(mx + 18, stageFrontY - 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // 4. Perspective Overhead Aluminum Box-Truss Catwalks + Hanging J-Curve Line-Array PA Stacks
      const drawTrussSpan = (y, xL, xR, th, alpha) => {
        ctx.save();
        ctx.strokeStyle = `rgba(148, 163, 184, ${(alpha * 0.72).toFixed(3)})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(xL, y); ctx.lineTo(xR, y);
        ctx.moveTo(xL, y + th); ctx.lineTo(xR, y + th);
        ctx.stroke();
        ctx.strokeStyle = `rgba(71, 85, 105, ${(alpha * 0.85).toFixed(3)})`;
        ctx.lineWidth = 1.25;
        const step = Math.max(14, th * 1.15);
        ctx.beginPath();
        for (let x = xL; x < xR - step * 0.5; x += step) {
          ctx.moveTo(x, y);
          ctx.lineTo(x + step * 0.5, y + th);
          ctx.lineTo(Math.min(xR, x + step), y);
        }
        ctx.stroke();
        // Vertical steel chain hoists into dark ceiling rafters
        ctx.strokeStyle = `rgba(100, 116, 139, ${(alpha * 0.4).toFixed(3)})`;
        ctx.lineWidth = 1.2;
        for (const u of [0.12, 0.38, 0.62, 0.88]) {
          const hx = xL + (xR - xL) * u;
          ctx.beginPath();
          ctx.moveTo(hx, 0);
          ctx.lineTo(hx, y);
          ctx.stroke();
        }
        ctx.restore();
      };

      const backTrussY = h * 0.21;
      const midTrussY = h * 0.135;
      const frontTrussY = h * 0.055;
      drawTrussSpan(backTrussY, cx - w * 0.30, cx + w * 0.30, 12, 0.55);
      drawTrussSpan(midTrussY, cx - w * 0.39, cx + w * 0.39, 16, 0.75);
      drawTrussSpan(frontTrussY, w * 0.02, w * 0.98, 21, 0.95);

      // Receding perspective left & right side box-truss rails connecting the 3 horizontal spans
      for (const side of [-1, 1]) {
        const fx = cx + side * w * 0.44;
        const bx = cx + side * w * 0.28;
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.58)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(fx, frontTrussY); ctx.lineTo(bx, backTrussY);
        ctx.moveTo(fx, frontTrussY + 21); ctx.lineTo(bx, backTrussY + 12);
        ctx.stroke();

        // Hanging J-curve Line-Array PA Speaker Stack
        const paX = cx + side * w * 0.345;
        for (let box = 0; box < 7; box++) {
          const curve = box * box * 0.65 * side;
          const by = midTrussY + 24 + box * 15;
          const bw = 28 - box * 0.8;
          ctx.fillStyle = '#0f172a';
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.36)';
          ctx.lineWidth = 1.0;
          ctx.fillRect(paX - bw * 0.5 + curve, by, bw, 12);
          ctx.strokeRect(paX - bw * 0.5 + curve, by, bw, 12);
        }
      }

      // 5. Choreographed Volumetric Moving-Head Beams + Stage Floor Gobo Light Pools
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Upstage floor uplight beams crossing upward behind the performers
      for (let u = 0; u < 6; u++) {
        const fx = deckBackL + ((u + 0.5) / 6) * (deckBackR - deckBackL);
        const fy = stageBackY + 4;
        const b = this.bands[Math.min(39, u * 6 + 2)];
        const fan = (u - 2.5) * 0.14 + Math.sin(t * 1.15 + u * 0.5) * 0.22;
        const ex = fx + Math.sin(fan) * w * 0.28;
        const ey = h * 0.04;
        const rgb = u % 2 === 0 ? '244, 63, 94' : '56, 189, 248';
        const ug = ctx.createLinearGradient(fx, fy, ex, ey);
        ug.addColorStop(0, `rgba(${rgb}, ${(0.22 + b * 0.32).toFixed(3)})`);
        ug.addColorStop(0.55, `rgba(${rgb}, ${(0.07 + b * 0.12).toFixed(3)})`);
        ug.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = ug;
        ctx.beginPath();
        ctx.moveTo(fx - 4, fy);
        ctx.lineTo(fx + 4, fy);
        ctx.lineTo(ex + 38 + b * 36, ey);
        ctx.lineTo(ex - 38 - b * 36, ey);
        ctx.closePath();
        ctx.fill();
      }

      // 10 Overhead Front-Truss Articulated Moving-Head Beams with Symmetrical Sweep & Floor Light Pools
      const heads = 10;
      for (let i = 0; i < heads; i++) {
        const norm = (i + 0.5) / heads;
        const sx = w * 0.06 + norm * w * 0.88;
        const sy = frontTrussY + 28;
        const sym = Math.abs(i - 4.5);
        const b = this.bands[Math.min(39, Math.floor(sym * 7))];
        const sideSign = i < 5 ? -1 : 1;
        const sweep = Math.sin(t * (0.78 + this.bass * 0.45) + sym * 0.55) * (w * 0.18) * sideSign;
        const tx = cx + (norm - 0.5) * w * 0.62 + sweep;
        const ty = stageBackY + (stageFrontY - stageBackY) * (0.32 + 0.48 * Math.abs(Math.cos(t * 0.6 + i * 0.4)));
        const beamW = 28 + b * 54;
        const rgb = i % 3 === 0 ? '56, 189, 248' : i % 3 === 1 ? '244, 63, 94' : '168, 85, 247';

        const layers = [
          { topW: 8.5, botMul: 1.55, a0: 0.08 + b * 0.13, a1: 0.02 + b * 0.05 },
          { topW: 4.8, botMul: 0.92, a0: 0.18 + b * 0.28, a1: 0.05 + b * 0.10 },
          { topW: 2.0, botMul: 0.36, a0: 0.32 + b * 0.44, a1: 0.08 + b * 0.14 },
        ];
        for (const ly of layers) {
          const g = ctx.createLinearGradient(sx, sy, tx, ty + 35);
          g.addColorStop(0, `rgba(${rgb}, ${ly.a0.toFixed(3)})`);
          g.addColorStop(0.68, `rgba(${rgb}, ${ly.a1.toFixed(3)})`);
          g.addColorStop(1, `rgba(${rgb}, 0)`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(sx - ly.topW, sy);
          ctx.lineTo(sx + ly.topW, sy);
          ctx.lineTo(tx + beamW * ly.botMul, ty + 30);
          ctx.lineTo(tx - beamW * ly.botMul, ty + 30);
          ctx.closePath();
          ctx.fill();
        }

        // Elliptical gobo light pool on the glossy stage floor where the beam lands!
        const poolG = ctx.createRadialGradient(tx, ty, 2, tx, ty, beamW * 1.1);
        poolG.addColorStop(0, `rgba(255, 255, 255, ${(0.18 + b * 0.25).toFixed(3)})`);
        poolG.addColorStop(0.42, `rgba(${rgb}, ${(0.18 + b * 0.24).toFixed(3)})`);
        poolG.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = poolG;
        ctx.beginPath();
        ctx.ellipse(tx, ty, beamW * 1.05, beamW * 0.26, 0, 0, Math.PI * 2);
        ctx.fill();

        // Blazing optical fixture lens flare
        const lensG = ctx.createRadialGradient(sx, sy, 1, sx, sy, 20 + b * 22);
        lensG.addColorStop(0, `rgba(255, 255, 255, ${(0.55 + b * 0.40).toFixed(3)})`);
        lensG.addColorStop(0.35, `rgba(${rgb}, ${(0.30 + b * 0.30).toFixed(3)})`);
        lensG.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = lensG;
        ctx.beginPath();
        ctx.arc(sx, sy, 20 + b * 22, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Articulated moving-head yoke housings bolted under front truss
      for (let i = 0; i < heads; i++) {
        const sx = w * 0.06 + ((i + 0.5) / heads) * w * 0.88;
        const sy = frontTrussY + 21;
        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 1.2;
        ctx.fillRect(sx - 9, sy, 18, 8);
        ctx.strokeRect(sx - 9, sy, 18, 8);
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.arc(sx, sy + 7, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }

      // 6. Grounded Foreground Silhouetted Concert Crowd Pit with Colored Rim-Lighting & Pit Wristbands
      ctx.save();
      const crowdTop = h * 0.855;
      // Atmospheric stage-haze spill behind the audience silhouettes
      const hazeG = ctx.createLinearGradient(0, stageFrontY, 0, h);
      hazeG.addColorStop(0, `rgba(56, 189, 248, ${(0.07 + this.energy * 0.10).toFixed(3)})`);
      hazeG.addColorStop(0.38, `rgba(244, 63, 94, ${(0.05 + this.bass * 0.08).toFixed(3)})`);
      hazeG.addColorStop(1, 'rgba(2, 3, 7, 0.98)');
      ctx.fillStyle = hazeG;
      ctx.fillRect(0, stageFrontY, w, h - stageFrontY);

      // 2 depth rows of grounded audience head & shoulder silhouettes extending solidly to y = h + 16
      for (let row = 0; row < 2; row++) {
        const count = row === 0 ? 52 : 36;
        const baseY = row === 0 ? crowdTop + 6 : crowdTop + 38;
        const headR = row === 0 ? 8.5 : 13.0;
        const silCol = row === 0 ? '#060913' : '#020307';
        const rimCol = row === 0
          ? `rgba(125, 211, 252, ${(0.18 + this.energy * 0.24).toFixed(3)})`
          : `rgba(244, 114, 182, ${(0.15 + this.bass * 0.22).toFixed(3)})`;

        // Continuous grounded torso mass at bottom of each row so zero empty strip ever shows!
        ctx.fillStyle = silCol;
        ctx.fillRect(0, baseY + headR * 2.0, w, h - (baseY + headR * 2.0) + 12);

        for (let p = 0; p < count; p++) {
          const seed = this.sparks[(p * 3 + row * 71) % 180];
          const px = ((p + 0.15 + seed * 0.7) / count) * w;
          const bounce = Math.abs(Math.sin(t * 4.2 + p * 1.7 + row)) * (2.5 + this.bass * 8);
          const py = baseY + (seed - 0.5) * 10 - bounce;

          // Grounded shoulders & torso extending seamlessly down to viewport bottom
          ctx.fillStyle = silCol;
          ctx.beginPath();
          ctx.arc(px, py + headR * 2.05, headR * 2.25, Math.PI, Math.PI * 2);
          ctx.lineTo(px + headR * 2.25, h + 12);
          ctx.lineTo(px - headR * 2.25, h + 12);
          ctx.closePath();
          ctx.fill();

          // Head silhouette + subtle stage rim light along crown
          ctx.beginPath();
          ctx.arc(px, py, headR, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = rimCol;
          ctx.lineWidth = 1.15;
          ctx.beginPath();
          ctx.arc(px, py, headR, Math.PI * 1.12, Math.PI * 1.88);
          ctx.stroke();

          // Occasional raised cheering arm silhouette
          if (seed > 0.72) {
            const side = p % 2 === 0 ? -1 : 1;
            const hx = px + side * headR * 1.25;
            const hy = py - headR * (1.75 + this.bass * 1.0);
            ctx.strokeStyle = silCol;
            ctx.lineWidth = headR * 0.42;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(px + side * headR * 0.9, py + headR * 0.9);
            ctx.lineTo(hx, hy);
            ctx.stroke();

            // Subtle twinkling LED wristband / concert phone glow in the pit
            if (seed > 0.86) {
              ctx.save();
              ctx.globalCompositeOperation = 'lighter';
              const wg = ctx.createRadialGradient(hx, hy, 0, hx, hy, 7);
              wg.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
              wg.addColorStop(0.45, p % 3 === 0 ? 'rgba(56, 189, 248, 0.55)' : 'rgba(253, 224, 71, 0.50)');
              wg.addColorStop(1, 'rgba(0,0,0,0)');
              ctx.fillStyle = wg;
              ctx.beginPath();
              ctx.arc(hx, hy, 7, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            }
          }
        }
      }
      ctx.restore();
    } else if (mode === 'lit8-rosewindow') {
      // Gothic Cathedral Carved Limestone Arch & Multi-Tier Leaded Stained-Glass Rose Window
      const bg = ctx.createRadialGradient(cx, cy, 20, cx, cy, Math.max(w, h) * 0.72);
      bg.addColorStop(0, '#141118');
      bg.addColorStop(0.55, '#09090d');
      bg.addColorStop(1, '#040407');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const R = Math.min(w, h) * 0.43;

      // Dramatic feathered volumetric stained-glass light shafts streaming down into dark cathedral nave
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let r = 0; r < 8; r++) {
        const a = 0.28 + (r - 3.5) * 0.21;
        const reach = Math.max(w, h) * 0.78;
        const col = r % 3 === 0 ? '37, 99, 235' : r % 3 === 1 ? '220, 38, 38' : '245, 158, 11';
        for (const [spread, mul] of [[0.095, 0.34], [0.056, 0.56], [0.024, 0.80]]) {
          const g = ctx.createLinearGradient(cx, cy, cx + Math.cos(a) * reach, cy + Math.sin(a) * reach);
          g.addColorStop(0, `rgba(${col}, ${((0.085 + this.energy * 0.11) * mul).toFixed(3)})`);
          g.addColorStop(0.55, `rgba(${col}, ${((0.025 + this.energy * 0.042) * mul).toFixed(3)})`);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.arc(cx, cy, reach, a - spread, a + spread);
          ctx.closePath();
          ctx.fill();
        }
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

      // Diagonal daylight skylight slits with feathered penumbra carving across raw concrete & floor light pools
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const slits = 8, sw = (w * 0.76) / slits;
      for (let i = 0; i < slits; i++) {
        const sx = w * 0.12 + i * sw;
        const b = this.bands[Math.min(39, i * 5)];
        const alpha = 0.14 + b * 0.44;
        const slant = 95 + this.energy * 35;
        for (const [padTop, padBot, mul] of [[14, 24, 0.30], [0, 0, 0.82]]) {
          const g = ctx.createLinearGradient(sx, 0, sx + slant, floorY);
          g.addColorStop(0, `rgba(255, 251, 240, ${(alpha * 1.05 * mul).toFixed(3)})`);
          g.addColorStop(0.68, `rgba(226, 232, 240, ${(alpha * 0.34 * mul).toFixed(3)})`);
          g.addColorStop(1, 'rgba(226, 232, 240, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(sx - padTop, 0);
          ctx.lineTo(sx + sw * (0.20 + b * 0.22) + padTop, 0);
          ctx.lineTo(sx + sw * (0.28 + b * 0.25) + slant + padBot, floorY);
          ctx.lineTo(sx + slant - 18 - padBot, floorY);
          ctx.closePath();
          ctx.fill();
        }

        // Illuminated trapezoid light pool cast onto polished gallery floor with soft falloff
        const poolG = ctx.createLinearGradient(sx + slant, floorY, sx + slant + 36, h);
        poolG.addColorStop(0, `rgba(255, 250, 236, ${(0.10 + b * 0.28).toFixed(3)})`);
        poolG.addColorStop(0.65, `rgba(255, 250, 236, ${(0.04 + b * 0.12).toFixed(3)})`);
        poolG.addColorStop(1, 'rgba(255, 250, 236, 0)');
        ctx.fillStyle = poolG;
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
      // Yayoi Kusama Infinite Mirror Chamber — 1-Point Perspective Lattice, Glass Orbs & Wet Obsidian Reflections
      const horizonY = h * 0.56;
      const vpX = cx + Math.sin(t * 0.22) * (w * 0.02);
      const vpY = horizonY * 0.92;

      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#04040c');
      bg.addColorStop(0.50, '#0b091a');
      bg.addColorStop(0.56, '#151029');
      bg.addColorStop(1, '#020206');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Receding perspective corner seams & mirror panel lines converging at vanishing point
      ctx.strokeStyle = 'rgba(139, 92, 246, 0.14)';
      ctx.lineWidth = 1;
      for (const [ox, oy] of [[0, 0], [w, 0], [0, h], [w, h], [w * 0.25, 0], [w * 0.75, 0], [w * 0.25, h], [w * 0.75, h]]) {
        ctx.beginPath(); ctx.moveTo(vpX, vpY); ctx.lineTo(ox, oy); ctx.stroke();
      }
      for (let d = 1; d <= 10; d++) {
        const u = Math.pow(d / 10, 1.75);
        const rw = w * (0.06 + u * 0.98);
        const rh = h * (0.06 + u * 0.96);
        const rx = vpX - rw * 0.5;
        const ry = vpY - rh * 0.52;
        ctx.strokeStyle = `rgba(125, 211, 252, ${(0.04 + (1 - u) * 0.10 + this.bass * 0.05).toFixed(3)})`;
        ctx.lineWidth = 0.8 + u * 0.8;
        ctx.strokeRect(rx, ry, rw, rh);
      }

      // Faint dark horizon mirror line
      ctx.strokeStyle = `rgba(216, 180, 254, ${(0.18 + this.energy * 0.18).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(0, horizonY); ctx.lineTo(w, horizonY); ctx.stroke();

      // 3D lattice of suspended glowing glass light orbs projected via f / Z
      const f = Math.min(w, h) * 0.82;
      const orbList = [];
      const xCount = 7;
      const zLayers = 10;
      for (let iz = 0; iz < zLayers; iz++) {
        const baseZ = 1.35 + ((iz + (t * 0.16) % 1) / zLayers) * 12.2;
        for (let ix = 0; ix < xCount; ix++) {
          const lane = ix - (xCount - 1) * 0.5;
          const hash = ((iz * 37 + ix * 91) % 100) / 100;
          const X = lane * 0.98 + (hash - 0.5) * 0.34;
          const Y = 0.28 + ((ix * 19 + iz * 43) % 100) / 100 * 2.05 + Math.sin(t * 1.1 + ix + iz) * 0.08;
          const b = this.bands[(ix * 5 + iz * 3) % 40];
          const col = (ix + iz) % 3 === 0 ? '56, 189, 248' : (ix + iz) % 3 === 1 ? '232, 121, 249' : '251, 191, 36';
          orbList.push({ X, Y, Z: baseZ, b, col });
        }
      }
      orbList.sort((a, b) => b.Z - a.Z);

      for (let i = 0; i < orbList.length; i++) {
        const o = orbList[i];
        const sc = f / o.Z;
        const sx = vpX + o.X * sc * 0.58;
        const sy = horizonY - o.Y * sc * 0.42;
        if (sx < -60 || sx > w + 60 || sy < -60 || sy > horizonY + 10) continue;
        const r = Math.max(1.8, (0.085 + o.b * 0.042) * sc);
        const depthA = Math.min(1, 1.35 / Math.pow(o.Z * 0.38 + 0.5, 1.1));

        // Vertical hairline suspension wire from ceiling
        ctx.strokeStyle = `rgba(226, 232, 240, ${(0.08 * depthA).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.5, Math.min(1.2, r * 0.08));
        ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, sy - r * 0.9); ctx.stroke();

        // Mirrored wet obsidian floor reflection below horizonY (transform-feathered ellipse)
        const refY = horizonY + (horizonY - sy) * 0.88;
        if (refY < h + 80) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const refR = r * 2.2;
          ctx.translate(sx, refY);
          ctx.scale(refR * 0.85, refR * 1.25);
          const rg = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
          rg.addColorStop(0, `rgba(${o.col}, ${(0.28 * depthA + o.b * 0.16).toFixed(3)})`);
          rg.addColorStop(0.55, `rgba(${o.col}, ${(0.09 * depthA).toFixed(3)})`);
          rg.addColorStop(1, `rgba(${o.col}, 0)`);
          ctx.fillStyle = rg;
          ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }

        // Overhead glass orb bloom halo
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const haloR = r * (2.6 + o.b * 1.1);
        const hg = ctx.createRadialGradient(sx, sy, r * 0.1, sx, sy, haloR);
        hg.addColorStop(0, `rgba(255, 255, 255, ${(0.92 * depthA).toFixed(3)})`);
        hg.addColorStop(0.24, `rgba(${o.col}, ${(0.78 * depthA).toFixed(3)})`);
        hg.addColorStop(1, `rgba(${o.col}, 0)`);
        ctx.fillStyle = hg;
        ctx.beginPath(); ctx.arc(sx, sy, haloR, 0, Math.PI * 2); ctx.fill();
        ctx.restore();

        // Solid glass sphere + specular rim highlight
        ctx.fillStyle = `rgba(${o.col}, ${(0.88 * depthA).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.90 * depthA).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(sx - r * 0.28, sy - r * 0.30, Math.max(0.8, r * 0.34), 0, Math.PI * 2); ctx.fill();
      }

      // Cantilevered dark matte-black viewer walkway plinth jutting from bottom-center
      const wkTopY = h * 0.76;
      const wkBotW = w * 0.26;
      const wkTopW = w * 0.09;
      const wkG = ctx.createLinearGradient(0, wkTopY, 0, h);
      wkG.addColorStop(0, '#0a0a12');
      wkG.addColorStop(0.35, '#06060b');
      wkG.addColorStop(1, '#020205');
      ctx.fillStyle = wkG;
      ctx.beginPath();
      ctx.moveTo(cx - wkTopW * 0.5, wkTopY);
      ctx.lineTo(cx + wkTopW * 0.5, wkTopY);
      ctx.lineTo(cx + wkBotW * 0.5, h);
      ctx.lineTo(cx - wkBotW * 0.5, h);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(216, 180, 254, 0.30)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - wkBotW * 0.5, h);
      ctx.lineTo(cx - wkTopW * 0.5, wkTopY);
      ctx.lineTo(cx + wkTopW * 0.5, wkTopY);
      ctx.lineTo(cx + wkBotW * 0.5, h);
      ctx.stroke();
    } else if (mode === 'lit8-neontubes') {
      // Dan Flavin Monumental Gallery Light Corridor — 1-Point Perspective Board-Formed Concrete Room,
      // Recessed Shadow-Gap Baseboard, Anodized Ballast Channels, Multi-Bounce Wall Wash & Mirror Epoxy Floor
      const vpX = w * 0.5;
      const vpY = h * 0.48;
      // Back gallery portal rectangle in 1-point perspective
      const bW = w * 0.36;
      const bH = h * 0.44;
      const bL = vpX - bW * 0.5;
      const bR = vpX + bW * 0.5;
      const bT = vpY - bH * 0.52;
      const bB = vpY + bH * 0.48;

      // 1. Architectural Gallery Surfaces: Ceiling, Left Wall, Right Wall, Back Wall, Polished Epoxy Floor
      const ceilG = ctx.createLinearGradient(0, 0, 0, bT);
      ceilG.addColorStop(0, '#0a0c12');
      ceilG.addColorStop(1, '#141720');
      ctx.fillStyle = ceilG;
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(w, 0); ctx.lineTo(bR, bT); ctx.lineTo(bL, bT); ctx.closePath(); ctx.fill();

      const lWallG = ctx.createLinearGradient(0, vpY, bL, vpY);
      lWallG.addColorStop(0, '#12151f');
      lWallG.addColorStop(1, '#0c0e16');
      ctx.fillStyle = lWallG;
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(bL, bT); ctx.lineTo(bL, bB); ctx.lineTo(0, h); ctx.closePath(); ctx.fill();

      const rWallG = ctx.createLinearGradient(w, vpY, bR, vpY);
      rWallG.addColorStop(0, '#12151f');
      rWallG.addColorStop(1, '#0c0e16');
      ctx.fillStyle = rWallG;
      ctx.beginPath();
      ctx.moveTo(w, 0); ctx.lineTo(bR, bT); ctx.lineTo(bR, bB); ctx.lineTo(w, h); ctx.closePath(); ctx.fill();

      const backG = ctx.createLinearGradient(bL, bT, bR, bB);
      backG.addColorStop(0, '#0e111a');
      backG.addColorStop(0.5, '#131622');
      backG.addColorStop(1, '#0b0d14');
      ctx.fillStyle = backG;
      ctx.fillRect(bL, bT, bW, bH);

      const floorG = ctx.createLinearGradient(0, bB, 0, h);
      floorG.addColorStop(0, '#0a0d14');
      floorG.addColorStop(0.45, '#070910');
      floorG.addColorStop(1, '#04050a');
      ctx.fillStyle = floorG;
      ctx.beginPath();
      ctx.moveTo(bL, bB); ctx.lineTo(bR, bB); ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath(); ctx.fill();

      // Subtle architectural concrete formwork panel joints & floor expansion seams converging to vp
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
      ctx.lineWidth = 1;
      for (let d = 1; d <= 5; d++) {
        const u = Math.pow(d / 6, 1.35);
        const lx = bL * (1 - u);
        const rx = bR + (w - bR) * u;
        const ty = bT * (1 - u);
        const by = bB + (h - bB) * u;
        // Vertical concrete slab seams on side walls
        ctx.beginPath(); ctx.moveTo(lx, ty); ctx.lineTo(lx, by); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(rx, ty); ctx.lineTo(rx, by); ctx.stroke();
        // Horizontal floor expansion joints
        ctx.beginPath(); ctx.moveTo(lx, by); ctx.lineTo(rx, by); ctx.stroke();
      }
      // Subtle recessed shadow-gap reveal where walls meet floor & ceiling
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.72)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, h); ctx.lineTo(bL, bB); ctx.lineTo(bR, bB); ctx.lineTo(w, h);
      ctx.moveTo(0, 0); ctx.lineTo(bL, bT); ctx.lineTo(bR, bT); ctx.lineTo(w, 0);
      ctx.stroke();

      // Helper to render a realistic physical Dan Flavin fluorescent tube with anodized ballast housing, wall wash & floor reflection
      const drawTube = (x, yTop, yBot, thick, rgb, energy, floorYRef, isBack) => {
        const th = yBot - yTop;
        const midY = (yTop + yBot) * 0.5;
        // Multi-bounce diffused phosphor light wash across the concrete wall & ceiling
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const wRad = Math.max(48, th * 0.62);
        const wash = ctx.createRadialGradient(x, midY, thick * 0.6, x, midY, wRad);
        wash.addColorStop(0, `rgba(${rgb}, ${(0.28 + energy * 0.34).toFixed(3)})`);
        wash.addColorStop(0.42, `rgba(${rgb}, ${(0.10 + energy * 0.14).toFixed(3)})`);
        wash.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = wash;
        ctx.beginPath(); ctx.arc(x, midY, wRad, 0, Math.PI * 2); ctx.fill();

        // Mirror-like specular reflection stretching across the poured epoxy gallery floor
        const reflH = Math.min(h - floorYRef, th * 0.92);
        if (reflH > 4) {
          const rfG = ctx.createLinearGradient(x, floorYRef, x, floorYRef + reflH);
          rfG.addColorStop(0, `rgba(${rgb}, ${(0.34 + energy * 0.30).toFixed(3)})`);
          rfG.addColorStop(0.45, `rgba(${rgb}, ${(0.14 + energy * 0.14).toFixed(3)})`);
          rfG.addColorStop(1, `rgba(${rgb}, 0)`);
          ctx.fillStyle = rfG;
          ctx.fillRect(x - thick * 1.45, floorYRef, thick * 2.9, reflH);
          // Crisp hot reflection core near wall base
          const coreG = ctx.createLinearGradient(x, floorYRef, x, floorYRef + reflH * 0.55);
          coreG.addColorStop(0, `rgba(255, 255, 255, ${(0.26 + energy * 0.24).toFixed(3)})`);
          coreG.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = coreG;
          ctx.fillRect(x - thick * 0.45, floorYRef, thick * 0.9, reflH * 0.55);
        }
        ctx.restore();

        // Dark cast shadow slot behind the aluminum fixture channel
        ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
        ctx.fillRect(x + (isBack ? 2 : (x < vpX ? -thick * 0.9 : thick * 0.35)), yTop - 3, thick * 0.7, th + 6);

        // Brushed anodized aluminum ballast spine & end-cap fluorescent tombstone sockets
        const sockW = thick * 1.55;
        const sockH = Math.max(5, thick * 0.95);
        ctx.fillStyle = '#475569';
        ctx.fillRect(x - sockW * 0.5, yTop - sockH, sockW, sockH + 1);
        ctx.fillRect(x - sockW * 0.5, yBot - 1, sockW, sockH + 1);
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(x - sockW * 0.5, yTop - sockH, sockW, 1.4);
        ctx.fillRect(x - sockW * 0.5, yBot + sockH - 1.4, sockW, 1.4);

        // Saturated outer glass phosphor envelope + incandescent pure-white inner filament core
        ctx.fillStyle = `rgb(${rgb})`;
        ctx.fillRect(x - thick * 0.5, yTop, thick, th);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x - thick * 0.22, yTop + 1, thick * 0.44, Math.max(2, th - 2));
      };

      // 2. Back Gallery Portal Vertical Flavin Monument Array (7 tightly-spaced iconic tubes)
      const backCols = [
        '255, 42, 133', '253, 224, 71', '0, 240, 255', '248, 250, 252',
        '0, 240, 255', '253, 224, 71', '255, 42, 133',
      ];
      for (let i = 0; i < backCols.length; i++) {
        const u = (i + 0.5) / backCols.length;
        const x = bL + bW * (0.14 + u * 0.72);
        const b = this.bands[Math.min(39, i * 4 + 4)];
        const th = bH * (0.58 + b * 0.26);
        const yBot = bB - bH * 0.08;
        drawTube(x, yBot - th, yBot, Math.max(5.5, w * 0.0048), backCols[i], b, bB, true);
      }

      // 3. Receding Left & Right Perspective Side-Wall Fluorescent Ribs (5 depth bays per side)
      const sidePalette = ['0, 240, 255', '255, 42, 133', '253, 224, 71', '168, 85, 247', '0, 240, 255'];
      for (let d = 0; d < 5; d++) {
        const depth = Math.pow((d + 0.45) / 5.2, 1.32); // 0 = far near back wall, 1 = near viewer
        const lx = bL * (1 - depth);
        const rx = bR + (w - bR) * depth;
        const wallTop = bT * (1 - depth);
        const wallBot = bB + (h - bB) * depth;
        const wallH = wallBot - wallTop;
        const bLVal = this.bands[Math.min(39, d * 5 + 2)];
        const bRVal = this.bands[Math.min(39, d * 5 + 14)];
        const thick = (4.5 + depth * 6.5);
        const yBotL = wallBot - wallH * 0.09;
        const yTopL = wallTop + wallH * (0.14 - bLVal * 0.05);
        const yBotR = wallBot - wallH * 0.09;
        const yTopR = wallTop + wallH * (0.14 - bRVal * 0.05);
        drawTube(lx, yTopL, yBotL, thick, sidePalette[d], bLVal, wallBot, false);
        drawTube(rx, yTopR, yBotR, thick, sidePalette[(d + 2) % sidePalette.length], bRVal, wallBot, false);
      }

      // 4. Overhead Horizontal Neon Header Bar Framing the Back Gallery Threshold
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const barB = this.bands[10];
      const hg = ctx.createRadialGradient(vpX, bT + 8, 4, vpX, bT + 8, bW * 0.65);
      hg.addColorStop(0, `rgba(255, 42, 133, ${(0.28 + barB * 0.25).toFixed(3)})`);
      hg.addColorStop(0.5, 'rgba(0, 240, 255, 0.08)');
      hg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = hg;
      ctx.fillRect(bL - 60, bT - 40, bW + 120, 110);
      ctx.restore();
      ctx.fillStyle = '#ff2a85';
      ctx.fillRect(bL + bW * 0.08, bT + 6, bW * 0.84, 5.5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(bL + bW * 0.08 + 2, bT + 7.6, bW * 0.84 - 4, 2.2);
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

      // Swirling drifting theatrical haze clouds catching emerald/cyan laser light (transform-feathered)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let f = 0; f < 10; f++) {
        const fx = ((this.sparks[f * 5] + t * (0.015 + (f % 3) * 0.006)) % 1.2 - 0.1) * w;
        const fy = h * (0.28 + (f % 4) * 0.14);
        const fr = w * (0.14 + (f % 3) * 0.06);
        const rgb = f % 2 === 0 ? '16, 185, 129' : '56, 189, 248';
        ctx.save();
        ctx.translate(fx, fy);
        ctx.scale(fr, fr * 0.45);
        const fogG = ctx.createRadialGradient(0, 0, 0.04, 0, 0, 1);
        fogG.addColorStop(0, `rgba(${rgb}, ${(0.075 + this.energy * 0.085).toFixed(3)})`);
        fogG.addColorStop(0.55, `rgba(${rgb}, ${(0.025 + this.energy * 0.03).toFixed(3)})`);
        fogG.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = fogG;
        ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }

      // 14 Volumetric Crossing Laser Beams fanning from ceiling apertures down to polished concrete floor
      const beams = 14;
      for (let i = 0; i < beams; i++) {
        const u = i / (beams - 1);
        const sx = w * 0.10 + u * w * 0.80;
        const b = this.bands[Math.min(39, i * 2 + 2)];
        const sweep = Math.sin(t * (0.9 + (i % 3) * 0.25) + i * 0.65) * (w * 0.16);
        const ex = sx + sweep;
        const rgb = i % 2 === 0 ? '16, 185, 129' : '56, 189, 248';
        const fanW = 14 + b * 44;

        // Multi-pass feathered laser scatter fan + crisp inner beam
        for (const [topW, botMul, mul] of [[5, 1.55, 0.34], [2, 0.88, 0.78]]) {
          const lg = ctx.createLinearGradient(sx, 16, ex, floorY);
          lg.addColorStop(0, `rgba(${rgb}, ${((0.34 + b * 0.44) * mul).toFixed(3)})`);
          lg.addColorStop(0.75, `rgba(${rgb}, ${((0.11 + b * 0.20) * mul).toFixed(3)})`);
          lg.addColorStop(1, `rgba(${rgb}, 0)`);
          ctx.fillStyle = lg;
          ctx.beginPath();
          ctx.moveTo(sx - topW, 16); ctx.lineTo(sx + topW, 16);
          ctx.lineTo(ex + fanW * botMul, floorY); ctx.lineTo(ex - fanW * botMul, floorY);
          ctx.closePath();
          ctx.fill();
        }

        // Razor-sharp core laser ray
        ctx.strokeStyle = `rgba(220, 255, 248, ${(0.28 + b * 0.62).toFixed(3)})`;
        ctx.lineWidth = 1.2 + b * 1.4;
        ctx.beginPath(); ctx.moveTo(sx, 16); ctx.lineTo(ex, floorY); ctx.stroke();

        // Floor specular reflection pool (transform-feathered ellipse)
        ctx.save();
        ctx.translate(ex, floorY + 12);
        ctx.scale(fanW * 1.35, 22);
        const poolG = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
        poolG.addColorStop(0, `rgba(${rgb}, ${(0.28 + b * 0.42).toFixed(3)})`);
        poolG.addColorStop(0.55, `rgba(${rgb}, ${(0.09 + b * 0.14).toFixed(3)})`);
        poolG.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = poolG;
        ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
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

      // Upward feathered multi-pass volumetric holographic projection cone
      for (const [bMul, tMul, aMul] of [[0.70, 1.42, 0.34], [0.50, 1.04, 0.62], [0.28, 0.60, 0.85]]) {
        const coneG = ctx.createLinearGradient(cx, stageY, cx, h * 0.08);
        coneG.addColorStop(0, `rgba(34, 211, 238, ${((0.20 + this.bass * 0.18) * aMul).toFixed(3)})`);
        coneG.addColorStop(0.55, `rgba(168, 85, 247, ${((0.10 + this.mid * 0.13) * aMul).toFixed(3)})`);
        coneG.addColorStop(1, 'rgba(34, 211, 238, 0)');
        ctx.fillStyle = coneG;
        ctx.beginPath();
        ctx.moveTo(cx - plinthRx * bMul, stageY + 6);
        ctx.lineTo(cx + plinthRx * bMul, stageY + 6);
        ctx.lineTo(cx + plinthRx * tMul, h * 0.09);
        ctx.lineTo(cx - plinthRx * tMul, h * 0.09);
        ctx.closePath();
        ctx.fill();
      }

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
      // Grand 3D Multi-Tiered Baroque Swarovski Chandelier with Gilt-Bronze Rings, Candle Arms & Wall Prism Flecks
      const bg = ctx.createRadialGradient(cx, h * 0.30, 16, cx, h * 0.48, Math.max(w, h) * 0.74);
      bg.addColorStop(0, '#2a1d10');
      bg.addColorStop(0.45, '#110c08');
      bg.addColorStop(1, '#040304');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Drifting rainbow prismatic caustic flecks cast on dark surrounding walls
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 32; i++) {
        const px = this.sparks[i * 3] * w + Math.sin(t * 0.35 + i) * 20;
        const py = this.sparks[i * 3 + 1] * h + Math.cos(t * 0.28 + i) * 14;
        const b = this.bands[i % 40];
        const col = i % 3 === 0 ? '253, 224, 138' : i % 3 === 1 ? '186, 230, 253' : '244, 114, 182';
        ctx.fillStyle = `rgba(${col}, ${(0.08 + b * 0.22).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(px, py, 3 + b * 7, 1.8 + b * 4, i * 0.7 + t * 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Palace ceiling rosette medallion & heavy gilt-bronze suspension chain
      const rosRx = Math.min(w * 0.14, 120);
      ctx.save();
      ctx.translate(cx, 4);
      ctx.scale(rosRx, 18);
      const rosG = ctx.createRadialGradient(0, -0.2, 0.05, 0, 0, 1);
      rosG.addColorStop(0, '#f5d27a');
      rosG.addColorStop(0.55, '#85581b');
      rosG.addColorStop(1, '#261808');
      ctx.fillStyle = rosG;
      ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = '#d4af37';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(cx, 12); ctx.lineTo(cx, h * 0.14); ctx.stroke();

      // 4 concentric 3D foreshortened Baroque crystal tiers
      const maxR = Math.min(w * 0.35, h * 0.44);
      const tiers = [
        { y: h * 0.16, rx: maxR * 0.32, ry: maxR * 0.10, n: 10, candles: false },
        { y: h * 0.33, rx: maxR * 0.96, ry: maxR * 0.24, n: 16, candles: true },
        { y: h * 0.52, rx: maxR * 0.66, ry: maxR * 0.18, n: 12, candles: true },
        { y: h * 0.69, rx: maxR * 0.34, ry: maxR * 0.11, n: 8,  candles: false },
      ];

      const drawHalfRing = (tier, frontHalf) => {
        const startA = frontHalf ? 0 : Math.PI;
        const endA = frontHalf ? Math.PI : Math.PI * 2;
        const bTier = this.bands[Math.floor((tier.y / h) * 32) % 40];

        // Gilt-bronze hoop arc
        ctx.strokeStyle = frontHalf ? '#f5d27a' : '#78511b';
        ctx.lineWidth = frontHalf ? 4.2 : 2.6;
        ctx.beginPath();
        ctx.ellipse(cx, tier.y, tier.rx, tier.ry, 0, startA, endA);
        ctx.stroke();

        // Draped parabolic crystal bead festoons & hanging Swarovski teardrops
        const steps = tier.n;
        for (let i = 0; i < steps; i++) {
          const a0 = (i / steps) * Math.PI * 2 + t * 0.10;
          const a1 = ((i + 1) / steps) * Math.PI * 2 + t * 0.10;
          const isFront = Math.sin(a0) >= 0;
          if (isFront !== frontHalf) continue;
          const x0 = cx + Math.cos(a0) * tier.rx;
          const y0 = tier.y + Math.sin(a0) * tier.ry;
          const x1 = cx + Math.cos(a1) * tier.rx;
          const y1 = tier.y + Math.sin(a1) * tier.ry;
          const mx = (x0 + x1) * 0.5;
          const my = (y0 + y1) * 0.5 + 18 + bTier * 14;
          const b = this.bands[(i * 2 + Math.round(tier.y)) % 40];

          // Bead swag
          ctx.strokeStyle = frontHalf ? 'rgba(255, 250, 232, 0.55)' : 'rgba(255, 240, 200, 0.22)';
          ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(mx, my, x1, y1); ctx.stroke();

          // Faceted teardrop prism drop
          const dropLen = 14 + b * 22;
          const dropY = y0 + dropLen;
          ctx.strokeStyle = 'rgba(255, 248, 224, 0.35)';
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0, dropY); ctx.stroke();
          const tint = i % 3 === 0 ? '253, 224, 138' : i % 3 === 1 ? '186, 230, 253' : '251, 207, 232';
          ctx.fillStyle = `rgba(${tint}, ${(frontHalf ? 0.90 : 0.45).toFixed(2)})`;
          ctx.beginPath();
          ctx.moveTo(x0, dropY - 6); ctx.lineTo(x0 + 4 + b * 2.5, dropY);
          ctx.lineTo(x0, dropY + 9 + b * 4); ctx.lineTo(x0 - 4 - b * 2.5, dropY);
          ctx.closePath();
          ctx.fill();

          // Curved brass S-scroll candle-arm sconces with flickering warm flame bulbs
          if (tier.candles) {
            const armX = cx + Math.cos(a0) * (tier.rx * 1.14);
            const armY = tier.y + Math.sin(a0) * (tier.ry * 1.14) - 18;
            ctx.strokeStyle = frontHalf ? '#eab308' : '#714c17';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.quadraticCurveTo((x0 + armX) * 0.5, y0 + 12, armX, armY);
            ctx.stroke();

            ctx.fillStyle = '#fef3c7';
            ctx.fillRect(armX - 2, armY - 12, 4, 12);
            const flick = 0.8 + Math.sin(t * 9 + i * 2.3) * 0.16;
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            const fg = ctx.createRadialGradient(armX, armY - 15, 0.5, armX, armY - 15, (18 + b * 22) * flick);
            fg.addColorStop(0, '#ffffff');
            fg.addColorStop(0.25, 'rgba(253, 224, 138, 0.78)');
            fg.addColorStop(1, 'rgba(245, 158, 11, 0)');
            ctx.fillStyle = fg;
            ctx.beginPath(); ctx.arc(armX, armY - 15, (18 + b * 22) * flick, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
          }
        }
      };

      // Central crystal baluster column + hanging bottom finial sphere
      ctx.strokeStyle = 'rgba(253, 224, 138, 0.42)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx, h * 0.14); ctx.lineTo(cx, h * 0.78); ctx.stroke();

      for (const tier of tiers) drawHalfRing(tier, false);
      // Suspension chains sloping between upper crown and main tiers
      ctx.strokeStyle = 'rgba(253, 230, 138, 0.34)';
      ctx.lineWidth = 1.2;
      for (let s = 0; s < 8; s++) {
        const a = (s / 8) * Math.PI * 2 + t * 0.10;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * tiers[0].rx, tiers[0].y + Math.sin(a) * tiers[0].ry);
        ctx.lineTo(cx + Math.cos(a) * tiers[1].rx, tiers[1].y + Math.sin(a) * tiers[1].ry);
        ctx.stroke();
      }
      for (const tier of tiers) drawHalfRing(tier, true);

      // Final faceted bottom crystal orb
      const finR = 16 + this.bass * 9;
      const finG = ctx.createRadialGradient(cx - 4, h * 0.80 - 4, 1, cx, h * 0.80, finR * 2.2);
      finG.addColorStop(0, '#ffffff');
      finG.addColorStop(0.35, 'rgba(253, 224, 138, 0.85)');
      finG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = finG;
      ctx.beginPath(); ctx.arc(cx, h * 0.80, finR * 2.2, 0, Math.PI * 2); ctx.fill();
    } else {
      // lit8-anamorphic — Cinema Anamorphic Prime Optical Bench with 7-Blade Iris & 2.39:1 Streak Flares
      const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(w, h) * 0.72);
      bg.addColorStop(0, '#0a1220');
      bg.addColorStop(0.55, '#03060d');
      bg.addColorStop(1, '#010205');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Front-facing machined matte-anodized cinema anamorphic prime lens barrel
      const lensR = Math.min(w, h) * 0.25;
      const barrelG = ctx.createRadialGradient(cx - lensR * 0.25, cy - lensR * 0.25, lensR * 0.2, cx, cy, lensR * 1.15);
      barrelG.addColorStop(0, '#2b3342');
      barrelG.addColorStop(0.55, '#11161f');
      barrelG.addColorStop(1, '#05070b');
      ctx.fillStyle = barrelG;
      ctx.beginPath(); ctx.arc(cx, cy, lensR * 1.06, 0, Math.PI * 2); ctx.fill();

      // Knurled focus/iris gear ring teeth
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 2.0;
      for (let g = 0; g < 60; g++) {
        const a = (g / 60) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * lensR * 1.01, cy + Math.sin(a) * lensR * 1.01);
        ctx.lineTo(cx + Math.cos(a) * lensR * 1.06, cy + Math.sin(a) * lensR * 1.06);
        ctx.stroke();
      }
      // Subtle engraved lens markings
      ctx.fillStyle = 'rgba(226, 232, 240, 0.56)';
      ctx.font = `700 ${Math.max(8, Math.round(lensR * 0.085))}px monospace`;
      ctx.textAlign = 'center';
      ctx.fillText('50mm T1.5 · 2X ANAMORPHIC', cx, cy - lensR * 0.87);

      // Recessed cylindrical front anamorphic squeeze glass element with multi-coat sheen
      const glassR = lensR * 0.78;
      const gElem = ctx.createRadialGradient(cx - glassR * 0.25, cy - glassR * 0.22, 4, cx, cy, glassR);
      gElem.addColorStop(0, '#0ea5e955');
      gElem.addColorStop(0.45, '#1e1b4b');
      gElem.addColorStop(0.82, '#0b192c');
      gElem.addColorStop(1, '#020408');
      ctx.fillStyle = gElem;
      ctx.beginPath(); ctx.arc(cx, cy, glassR, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Audio-reactive 7-blade mechanical cinema iris
      const irisR = glassR * (0.42 + this.bass * 0.28);
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, glassR * 0.96, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = 'rgba(5, 8, 14, 0.88)';
      ctx.beginPath();
      ctx.arc(cx, cy, glassR, 0, Math.PI * 2);
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2 + t * 0.12;
        const px = cx + Math.cos(a) * irisR;
        const py = cy + Math.sin(a) * irisR;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill('evenodd');
      ctx.restore();

      // Curved cyan/magenta multi-coating glass arcs
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.arc(cx, cy, glassR * 0.72, -2.6, -1.7); ctx.stroke();
      ctx.strokeStyle = 'rgba(232, 121, 249, 0.35)';
      ctx.beginPath(); ctx.arc(cx, cy, glassR * 0.76, 0.45, 1.35); ctx.stroke();

      // Additive 2.39:1 horizontal anamorphic flares, vertical oval 2x-squeeze bokeh & AR ghost rings
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 14; i++) {
        const b = this.bands[i * 2];
        const py = h * 0.12 + (i / 13) * h * 0.76;
        const sw = w * (0.28 + b * 0.74);
        const g = ctx.createLinearGradient(cx - sw * 0.5, py, cx + sw * 0.5, py);
        const rgb = i % 3 === 0 ? '251, 191, 36' : '56, 189, 248';
        g.addColorStop(0, `rgba(${rgb}, 0)`);
        g.addColorStop(0.5, `rgba(${rgb}, ${(0.26 + b * 0.56).toFixed(3)})`);
        g.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = g;
        ctx.fillRect(cx - sw * 0.5, py - (1.0 + b * 3.2), sw, 2.0 + b * 6.4);
      }

      // Vertical oval 2x-squeezed anamorphic bokeh discs
      for (let hIdx = 0; hIdx < 6; hIdx++) {
        const hx = cx + (hIdx - 2.5) * w * 0.12 + Math.sin(t * 0.55 + hIdx) * 18;
        const hy = cy + Math.cos(t * 0.45 + hIdx) * 14;
        const hr = 11 + (hIdx % 3) * 8 + this.mid * 10;
        ctx.strokeStyle = hIdx % 2 === 0 ? 'rgba(56, 189, 248, 0.34)' : 'rgba(232, 121, 249, 0.28)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(hx, hy, hr, hr * 2.1, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Central incandescent streak core
      const mainSw = w * (0.72 + this.bass * 0.28);
      const mg = ctx.createLinearGradient(cx - mainSw * 0.5, cy, cx + mainSw * 0.5, cy);
      mg.addColorStop(0, 'rgba(56, 189, 248, 0)');
      mg.addColorStop(0.42, `rgba(56, 189, 248, ${(0.35 + this.bass * 0.45).toFixed(3)})`);
      mg.addColorStop(0.5, `rgba(255, 255, 255, ${(0.75 + this.bass * 0.25).toFixed(3)})`);
      mg.addColorStop(0.58, `rgba(56, 189, 248, ${(0.35 + this.bass * 0.45).toFixed(3)})`);
      mg.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = mg;
      ctx.fillRect(cx - mainSw * 0.5, cy - (2 + this.bass * 4), mainSw, 4 + this.bass * 8);

      const core = ctx.createRadialGradient(cx, cy, 2, cx, cy, 28 + this.bass * 38);
      core.addColorStop(0, '#ffffff');
      core.addColorStop(0.32, 'rgba(186, 230, 253, 0.72)');
      core.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = core;
      ctx.beginPath(); ctx.arc(cx, cy, 28 + this.bass * 38, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
}
