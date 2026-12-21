import { ambientBackdrop } from './ambient-backdrop.js';
import { extractLogBands } from './dynamics-tuner.js';
import {
  drawSonyLogo,
  drawMachinedChassis,
  drawOpticalGlassOverlay,
  computeAdaptiveDeckRect,
  drawChassisShadow,
  getSurfacePattern,
} from './brand-emblems.js';

const MONO_FONT = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

export class CyberArcadeSuite {
  constructor() {
    this.time = 0;
    this.reelPhase = 0;
    this.roadPhase = 0;
    this.tirePhase = 0;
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
      minHz: 24, maxHz: 18500, attack: 38, release: 12, peakFall: 0.48,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;
    // Monotonic smooth accumulators (zero backward jumps when energy fluctuates)
    this.reelPhase += safeDt * (1.5 + this.energy * 2.8);
    this.roadPhase += safeDt * (0.42 + this.energy * 0.92);
    this.tirePhase += safeDt * (22.0 + this.energy * 20.0);
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);

    if (
      mode === 'arc8-walkman' ||
      mode === 'arc8-minidisc' ||
      mode === 'arc8-trinitron' ||
      mode === 'arc8-gameboy' ||
      mode === 'arc8-laserdisc'
    ) {
      ambientBackdrop.render(ctx, w, h, this.energy, dt);
      const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: mode === 'arc8-gameboy' ? 1.85 : 2.18 });
      drawChassisShadow(ctx, rx, ry, rw, rh, 14);

      if (mode === 'arc8-walkman') {
        // 1979 Sony Walkman TPS-L2 Metallic Blue & Brushed Silver Split Chassis + Cassette Window
        drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: 'silver', screws: true, radius: 14 });
        // Iconic anodized metallic blue upper casing panel
        const blueG = ctx.createLinearGradient(rx, ry, rx, ry + rh * 0.48);
        blueG.addColorStop(0, '#1e3a8a');
        blueG.addColorStop(0.55, '#1d4ed8');
        blueG.addColorStop(1, '#1e40af');
        ctx.fillStyle = blueG;
        ctx.beginPath();
        ctx.roundRect(rx + 6, ry + 6, rw - 12, rh * 0.44, [10, 10, 2, 2]);
        ctx.fill();
        // Signature orange HOTLINE button inset on top-right
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.roundRect(rx + rw - 108, ry + 18, 78, 20, 4);
        ctx.fill();
        ctx.font = `800 9px ${MONO_FONT}`;
        ctx.fillStyle = '#fff7ed';
        ctx.textAlign = 'center';
        ctx.fillText('HOT LINE', rx + rw - 69, ry + 31);

        const sonyW = drawSonyLogo(ctx, rx + 28, ry + 34, 15, { finish: 'chrome' }) || 85;
        ctx.font = `700 10px ${MONO_FONT}`;
        ctx.fillStyle = '#dbeafe';
        ctx.textAlign = 'left';
        ctx.fillText('WALKMAN TPS-L2 · STEREO CASSETTE', rx + 28 + Math.ceil(sonyW) + 12, ry + 32);

        const sx = rx + 28, sy = ry + 54, sw = rw - 56, sh = rh - 80;
        ctx.fillStyle = '#070a10';
        ctx.beginPath();
        ctx.roundRect(sx, sy, sw, sh, 10);
        ctx.fill();
        ctx.strokeStyle = 'rgba(148,163,184,0.34)';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Cassette shell tape window + brown ferric oxide tape pancakes + 6-tooth sprockets
        const hubY = sy + sh * 0.38;
        const hubR = Math.min(sw * 0.115, sh * 0.25);
        for (let hIdx = 0; hIdx < 2; hIdx++) {
          const hx = sx + sw * (hIdx === 0 ? 0.30 : 0.70);
          // Ferric tape pack
          ctx.fillStyle = '#291711';
          ctx.beginPath();
          ctx.arc(hx, hubY, hubR * (hIdx === 0 ? 1.42 : 1.18), 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(120, 72, 48, 0.35)';
          ctx.lineWidth = 1;
          ctx.stroke();
          // Rotating sprocket hub
          ctx.save();
          ctx.translate(hx, hubY);
          ctx.rotate(this.reelPhase * (hIdx === 0 ? 1 : 1.18));
          ctx.fillStyle = '#f8fafc';
          ctx.beginPath();
          ctx.arc(0, 0, hubR * 0.85, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.arc(0, 0, hubR * 0.44, 0, Math.PI * 2);
          ctx.fill();
          for (let t = 0; t < 6; t++) {
            const a = (t / 6) * Math.PI * 2;
            ctx.fillStyle = '#e2e8f0';
            ctx.fillRect(Math.cos(a) * hubR * 0.44 - 2.5, Math.sin(a) * hubR * 0.44 - 2.5, 5, 5);
          }
          ctx.restore();
        }
        // Center tape scale bar
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(sx + sw * 0.40, hubY - 12, sw * 0.20, 24);
        ctx.font = `700 8px ${MONO_FONT}`;
        ctx.fillStyle = '#94a3b8';
        ctx.textAlign = 'center';
        ctx.fillText('100 · 50 · 0', sx + sw * 0.50, hubY + 3);

        // Warm amber/red stereo cassette level spectrum along lower deck window
        const bw = (sw - 44) / 24;
        for (let i = 0; i < 24; i++) {
          const bh = this.bands[i] * sh * 0.34;
          ctx.fillStyle = i > 18 ? '#ef4444' : '#fb923c';
          ctx.fillRect(sx + 22 + i * bw, sy + sh - 12 - bh, Math.max(2, bw - 4), bh);
        }
        drawOpticalGlassOverlay(ctx, sx, sy, sw, sh, 10, 0.11);
        return;
      }

      if (mode === 'arc8-minidisc') {
        drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: 'champagne', screws: true, radius: 14 });
        drawSonyLogo(ctx, rx + 28, ry + 36, 15, { finish: 'obsidian' });
        ctx.font = `700 10px ${MONO_FONT}`;
        ctx.fillStyle = '#1e293b';
        ctx.textAlign = 'right';
        ctx.fillText('MINIDISC MZ-R900 · MAGNETO-OPTICAL ATRAC', rx + rw - 28, ry + 34);
        const sx = rx + 28, sy = ry + 54, sw = rw - 56, sh = rh - 80;
        ctx.fillStyle = '#040a14';
        ctx.beginPath();
        ctx.roundRect(sx, sy, sw, sh, 10);
        ctx.fill();
        const dcx = sx + sw * 0.25, dcy = sy + sh * 0.50, dr = Math.min(sw * 0.19, sh * 0.39);
        ctx.save();
        ctx.translate(dcx, dcy);
        ctx.rotate(this.reelPhase * 1.4);
        const mdG = ctx.createRadialGradient(0, 0, dr * 0.18, 0, 0, dr);
        mdG.addColorStop(0, '#0f172a');
        mdG.addColorStop(0.55, '#1e3a5f');
        mdG.addColorStop(0.85, '#38bdf8');
        mdG.addColorStop(1, '#0f172a');
        ctx.beginPath();
        ctx.arc(0, 0, dr, 0, Math.PI * 2);
        ctx.fillStyle = mdG;
        ctx.fill();
        ctx.strokeStyle = 'rgba(186, 230, 253, 0.65)';
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, dr * 0.28, 0, Math.PI * 2);
        ctx.fillStyle = '#cbd5e1';
        ctx.fill();
        ctx.restore();
        const bx0 = sx + sw * 0.48, bbw = (sw * 0.48) / 20;
        for (let i = 0; i < 20; i++) {
          const bh = this.bands[i] * sh * 0.72;
          ctx.fillStyle = i % 2 ? '#38bdf8' : '#a5f3fc';
          ctx.fillRect(bx0 + i * bbw + 2, sy + sh - bh - 14, Math.max(2, bbw - 4), bh);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(bx0 + i * bbw + 2, sy + sh - this.peaks[i] * sh * 0.72 - 17, Math.max(2, bbw - 4), 2.5);
        }
        drawOpticalGlassOverlay(ctx, sx, sy, sw, sh, 10, 0.10);
        return;
      }

      if (mode === 'arc8-trinitron') {
        drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: 'obsidian', screws: true, radius: 14 });
        drawSonyLogo(ctx, rx + 28, ry + 36, 15, { finish: 'chrome' });
        ctx.font = `700 10px ${MONO_FONT}`;
        ctx.fillStyle = '#38bdf8';
        ctx.textAlign = 'right';
        ctx.fillText('TRINITRON PVM-20M4 · SMPTE APERTURE GRILLE CRT', rx + rw - 28, ry + 34);
        const sx = rx + 28, sy = ry + 54, sw = rw - 56, sh = rh - 80;
        ctx.fillStyle = '#040810';
        ctx.beginPath();
        ctx.roundRect(sx, sy, sw, sh, 10);
        ctx.fill();
        // Subtle top SMPTE calibration reference bar
        const smpte = ['#e2e8f0', '#facc15', '#22d3ee', '#22c55e', '#d946ef', '#ef4444', '#2563eb'];
        for (let c = 0; c < smpte.length; c++) {
          ctx.fillStyle = smpte[c];
          ctx.globalAlpha = 0.24;
          ctx.fillRect(sx + 16 + (c / smpte.length) * (sw - 32), sy + 10, (sw - 32) / smpte.length, 8);
        }
        ctx.globalAlpha = 1;
        const bw = (sw - 40) / 24;
        for (let i = 0; i < 24; i++) {
          const bh = this.bands[i] * sh * 0.62;
          ctx.fillStyle = i % 3 === 0 ? '#ef4444' : i % 3 === 1 ? '#22c55e' : '#38bdf8';
          ctx.fillRect(sx + 20 + i * bw + 2, sy + sh - bh - 14, Math.max(3, bw - 4), bh);
        }
        const tL = data?.timeL || data?.waveMain;
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        for (let i = 0; i < 72; i++) {
          const u = i / 71, samp = tL && tL.length ? tL[Math.floor(u * (tL.length - 1))] : 0;
          const wy = sy + sh * 0.30 + samp * sh * 0.20;
          if (i === 0) ctx.moveTo(sx + 20 + u * (sw - 40), wy); else ctx.lineTo(sx + 20 + u * (sw - 40), wy);
        }
        ctx.stroke();
        ctx.fillStyle = 'rgba(0,0,0,0.26)';
        for (let y = sy + 6; y < sy + sh; y += 5) ctx.fillRect(sx, y, sw, 1.5);
        drawOpticalGlassOverlay(ctx, sx, sy, sw, sh, 10, 0.11);
        return;
      }

      if (mode === 'arc8-laserdisc') {
        drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: 'obsidian', screws: true, radius: 14 });
        ctx.font = `800 13px ${MONO_FONT}`;
        ctx.fillStyle = '#fde047';
        ctx.textAlign = 'left';
        ctx.fillText('LASERDISC LD-S9 · ANALOG CAV OPTICAL RF', rx + 28, ry + 34);
        const sx = rx + 28, sy = ry + 54, sw = rw - 56, sh = rh - 80;
        ctx.fillStyle = '#05040d';
        ctx.beginPath();
        ctx.roundRect(sx, sy, sw, sh, 10);
        ctx.fill();
        const dcx = sx + sw * 0.28, dcy = sy + sh * 0.5, dr = Math.min(sw * 0.22, sh * 0.42);
        ctx.save();
        ctx.translate(dcx, dcy);
        ctx.rotate(this.reelPhase * 1.15);
        const lg = ctx.createRadialGradient(0, 0, dr * 0.15, 0, 0, dr);
        lg.addColorStop(0, '#38bdf8');
        lg.addColorStop(0.42, '#ec4899');
        lg.addColorStop(0.76, '#fde047');
        lg.addColorStop(1, '#1e293b');
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.arc(0, 0, dr, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#05040d';
        ctx.beginPath();
        ctx.arc(0, 0, dr * 0.18, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(dcx + dr * 0.92, dcy + dr * 0.58);
        ctx.lineTo(dcx + dr * (0.30 + this.high * 0.45), dcy);
        ctx.stroke();
        const rx0 = sx + sw * 0.56, rbw = (sw * 0.40) / 16;
        for (let i = 0; i < 16; i++) {
          const bh = this.bands[i * 2] * sh * 0.72;
          ctx.fillStyle = i % 2 ? '#ec4899' : '#fde047';
          ctx.fillRect(rx0 + i * rbw + 2, sy + sh - 14 - bh, Math.max(2, rbw - 4), bh);
        }
        drawOpticalGlassOverlay(ctx, sx, sy, sw, sh, 10, 0.10);
        return;
      }

      // arc8-gameboy — Authentic DMG-01 Olive Dot-Matrix Pocket LCD + Burgundy/Navy Stripe Bezel
      drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: 'silver', screws: true, radius: 14 });
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.roundRect(rx + 28, ry + 26, rw - 56, rh - 52, 12);
      ctx.fill();
      // Signature DMG-01 magenta & navy accent header bars
      ctx.fillStyle = '#9d174d';
      ctx.fillRect(rx + 46, ry + 34, rw - 92, 2.5);
      ctx.fillStyle = '#1e3a8a';
      ctx.fillRect(rx + 46, ry + 40, rw - 92, 2.5);
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(rx + 48, ry + rh * 0.48, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `800 8.5px ${MONO_FONT}`;
      ctx.fillStyle = '#cbd5e1';
      ctx.textAlign = 'center';
      ctx.fillText('DOT MATRIX WITH STEREO SOUND', rx + rw * 0.5, ry + 41);
      const gx = rx + 68, gy = ry + 54, gw = rw - 116, gh = rh - 82;
      ctx.fillStyle = '#8bac0f';
      ctx.fillRect(gx, gy, gw, gh);
      const bw = (gw - 24) / 16;
      for (let i = 0; i < 16; i++) {
        const segs = Math.round(this.bands[i * 2] * 12);
        const pk = Math.min(11, Math.round(this.peaks[i * 2] * 12));
        for (let r = 0; r < 12; r++) {
          const on = r < segs || (r === pk && this.peaks[i * 2] > 0.02);
          ctx.fillStyle = on ? (r >= 9 ? '#0f380f' : '#306230') : 'rgba(15,56,15,0.12)';
          ctx.fillRect(gx + 12 + i * bw + 2, gy + gh - 12 - (r + 1) * ((gh - 36) / 12), Math.max(3, bw - 5), ((gh - 36) / 12) - 2);
        }
      }
      const tL = data?.timeL || data?.waveMain;
      ctx.strokeStyle = '#0f380f';
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let i = 0; i < 48; i++) {
        const u = i / 47, samp = tL && tL.length ? tL[Math.floor(u * (tL.length - 1))] : 0;
        const wy = gy + 24 + samp * 16;
        if (i === 0) ctx.moveTo(gx + 12 + u * (gw - 24), wy); else ctx.lineTo(gx + 12 + u * (gw - 24), wy);
      }
      ctx.stroke();
      return;
    }

    if (mode === 'arc8-vectrex') {
      // 1982 GCE Vectrex High-Voltage Vector CRT — Recessed Matte Bezel, Tinted Overlay Gel & 3D Wireframe Starfighter
      ctx.fillStyle = '#06080b';
      ctx.fillRect(0, 0, w, h);

      // Molded matte-charcoal CRT cabinet surround & recessed viewport bevel
      const padX = Math.max(24, w * 0.08);
      const padY = Math.max(20, h * 0.06);
      const sw = w - padX * 2, sh = h - padY * 2;
      const sx = padX, sy = padY;
      const cx = sx + sw * 0.5, cy = sy + sh * 0.5;
      const rad = Math.min(sw, sh) * 0.40;

      const bezelG = ctx.createLinearGradient(sx, sy, sx, sy + sh);
      bezelG.addColorStop(0, '#1e242c');
      bezelG.addColorStop(0.5, '#0c0f14');
      bezelG.addColorStop(1, '#181e26');
      ctx.fillStyle = bezelG;
      ctx.beginPath();
      ctx.roundRect(sx - 12, sy - 12, sw + 24, sh + 24, 22);
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Deep P31 phosphor dark-emerald CRT screen interior with subtle color-gel overlay tint
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(sx, sy, sw, sh, 16);
      ctx.clip();
      const crtBg = ctx.createRadialGradient(cx, cy, rad * 0.05, cx, cy, Math.max(sw, sh) * 0.68);
      crtBg.addColorStop(0, '#051812');
      crtBg.addColorStop(0.65, '#020b09');
      crtBg.addColorStop(1, '#010404');
      ctx.fillStyle = crtBg;
      ctx.fillRect(sx, sy, sw, sh);

      // Acetate color-gel overlay calibration reticule (subtle amber outer ticks + cyan inner rings)
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.lineWidth = 1;
      for (let r = 1; r <= 4; r++) {
        ctx.beginPath();
        ctx.arc(cx, cy, rad * (r / 4), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(sx + 18, cy); ctx.lineTo(sx + sw - 18, cy);
      ctx.moveTo(cx, sy + 18); ctx.lineTo(cx, sy + sh - 18);
      ctx.stroke();

      // Helper for authentic multi-pass vector electron-beam glow + hot phosphor endpoints
      const drawBeam = (pts, strokeCol, glowCol, width = 2.0, closed = true) => {
        if (!pts.length) return;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
          else ctx.lineTo(pts[i][0], pts[i][1]);
        }
        if (closed) ctx.closePath();
        ctx.strokeStyle = glowCol;
        ctx.lineWidth = width * 3.8;
        ctx.stroke();
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = width;
        ctx.stroke();
        // Hot cathode beam dwell dots at every vertex
        ctx.fillStyle = '#ffffff';
        for (let i = 0; i < pts.length; i++) {
          ctx.beginPath();
          ctx.arc(pts[i][0], pts[i][1], Math.max(1.3, width * 0.8), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      };

      // Drifting wireframe vector asteroids around the arena perimeter
      for (let a = 0; a < 7; a++) {
        const orbitA = (a / 7) * Math.PI * 2 + this.time * (0.18 + (a % 3) * 0.06);
        const dist = rad * (0.76 + (a % 2) * 0.24);
        const ax = cx + Math.cos(orbitA) * dist * 1.18;
        const ay = cy + Math.sin(orbitA) * dist * 0.78;
        const ar = 12 + (a % 3) * 7 + this.bands[(a * 4) % 32] * 14;
        const rockPts = [];
        for (let k = 0; k < 7; k++) {
          const ka = (k / 7) * Math.PI * 2 + this.time * (a % 2 ? 0.9 : -0.7);
          const jag = 0.72 + ((a * 13 + k * 7) % 5) * 0.11;
          rockPts.push([ax + Math.cos(ka) * ar * jag, ay + Math.sin(ka) * ar * jag]);
        }
        drawBeam(rockPts, '#86efac', 'rgba(34, 197, 94, 0.26)', 1.4, true);
      }

      // 3D Projected Rotating Vector Starfighter (pitched & banked smoothly by audio)
      const yaw = this.time * 0.95;
      const pitch = Math.sin(this.time * 0.65) * 0.45 + this.bass * 0.22;
      const roll = Math.cos(this.time * 0.8) * 0.35;
      const sc = rad * (0.48 + this.bass * 0.14);
      const verts3D = [
        [0, 0, 1.35], [-0.95, -0.08, -0.65], [0.95, -0.08, -0.65],
        [0, 0.34, -0.45], [0, -0.22, -0.58], [-0.36, 0.04, 0.22], [0.36, 0.04, 0.22],
      ];
      const proj = verts3D.map(([x, y, z]) => {
        // Roll -> Pitch -> Yaw
        let x1 = x * Math.cos(roll) - y * Math.sin(roll);
        let y1 = x * Math.sin(roll) + y * Math.cos(roll);
        let y2 = y1 * Math.cos(pitch) - z * Math.sin(pitch);
        let z2 = y1 * Math.sin(pitch) + z * Math.cos(pitch);
        let x3 = x1 * Math.cos(yaw) + z2 * Math.sin(yaw);
        let z3 = -x1 * Math.sin(yaw) + z2 * Math.cos(yaw);
        const pScale = 2.6 / (3.4 - z3);
        return [cx + x3 * sc * pScale, cy - y2 * sc * pScale];
      });
      const edges = [
        [0, 1], [0, 2], [0, 3], [0, 4], [1, 3], [2, 3], [1, 4], [2, 4],
        [1, 2], [5, 1], [6, 2], [3, 4],
      ];
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const [i0, i1] of edges) {
        drawBeam([proj[i0], proj[i1]], '#e0f2fe', 'rgba(56, 189, 248, 0.32)', 1.9, false);
      }
      ctx.restore();

      // Outer 32-point radial audio radar crown
      const radarPts = [];
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * Math.PI * 2 + this.reelPhase * 0.18;
        const r = rad * (0.64 + this.bands[i] * 0.34);
        radarPts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
      }
      drawBeam(radarPts, '#bbf7d0', 'rgba(74, 222, 128, 0.28)', 1.7, true);

      // Dual-trace lower CRT phosphor oscilloscope waveform
      const tL = data?.timeL || data?.waveMain;
      const scopePts = [];
      for (let i = 0; i < 96; i++) {
        const u = i / 95;
        const samp = tL && tL.length ? tL[Math.floor(u * (tL.length - 1))] : 0;
        scopePts.push([sx + 28 + u * (sw - 56), sy + sh * 0.84 + samp * sh * 0.14]);
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath();
      for (let i = 0; i < scopePts.length; i++) {
        if (i === 0) ctx.moveTo(scopePts[i][0], scopePts[i][1]);
        else ctx.lineTo(scopePts[i][0], scopePts[i][1]);
      }
      ctx.strokeStyle = 'rgba(134, 239, 172, 0.30)';
      ctx.lineWidth = 6.0;
      ctx.stroke();
      ctx.strokeStyle = '#ecfdf5';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();

      // Curved CRT glass reflection highlight & vector overlay corner ticks
      const gloss = ctx.createLinearGradient(sx, sy, sx + sw * 0.45, sy + sh * 0.45);
      gloss.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
      gloss.addColorStop(0.5, 'rgba(255, 255, 255, 0.01)');
      gloss.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = gloss;
      ctx.fillRect(sx, sy, sw, sh);

      ctx.font = `700 11px ${MONO_FONT}`;
      ctx.fillStyle = 'rgba(134, 239, 172, 0.72)';
      ctx.textAlign = 'left';
      ctx.fillText('VECTREX HP-3000 · HIGH-VOLTAGE BEAM', sx + 22, sy + 26);
      ctx.textAlign = 'right';
      ctx.fillText(`DEFLECT ${Math.round(60 + this.energy * 40)}% · P31`, sx + sw - 22, sy + 26);
      ctx.restore();
    } else if (mode === 'arc8-outrun') {
      this._renderOutrun(ctx, w, h);
    } else if (mode === 'arc8-akihabara') {
      this._renderAkihabara(ctx, w, h);
    } else if (mode === 'arc8-tron') {
      this._renderTron(ctx, w, h);
    } else {
      this._renderDaytona(ctx, w, h);
    }
  }

  _drawCoastalPalmSprite(ctx, _palmUnused, baseX, baseY, treeH, u, idx, sunDir) {
    // High-craft botanical California Queen/Washingtonia palm: multi-depth arched pinnate fronds,
    // fibrous ringed trunk with shaggy petticoat crown collar, grounded embankment shadow & sunset rim light
    const distFade = Math.min(1, Math.max(0, (u - 0.06) * 2.5));
    if (distFade <= 0.01) return;

    const sway = Math.sin(this.time * 1.1 + idx * 1.85) * (0.020 + u * 0.016);
    const heightVar = 0.86 + ((idx * 37) % 10) * 0.034;
    const hDraw = treeH * heightVar;
    const leanDir = idx % 2 === 0 ? -1.05 : 0.42;
    const topX = baseX + hDraw * (0.105 * leanDir + sway * 1.15);
    const topY = baseY - hDraw * 0.86;
    const cpX = baseX + hDraw * (0.025 * leanDir + sway * 0.45);
    const cpY = baseY - hDraw * 0.46;

    const trunkPt = (tt) => {
      const it = 1 - tt;
      return [
        it * it * baseX + 2 * it * tt * cpX + tt * tt * topX,
        it * it * baseY + 2 * it * tt * cpY + tt * tt * topY,
      ];
    };

    ctx.save();
    ctx.globalAlpha = Math.min(0.99, 0.38 + distFade * 0.62);

    // Soft transform-feathered embankment shadow beneath palm base
    ctx.save();
    ctx.translate(baseX - sunDir * hDraw * 0.04, baseY + 2);
    ctx.scale(Math.max(10, hDraw * 0.17), Math.max(3, hDraw * 0.038));
    const bShG = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
    bShG.addColorStop(0, `rgba(4, 3, 10, ${(0.72 * distFade).toFixed(3)})`);
    bShG.addColorStop(1, 'rgba(4, 3, 10, 0)');
    ctx.fillStyle = bShG;
    ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // Organic continuous tapered palm trunk silhouette with flared root collar
    const segs = 16;
    const leftPts = [], rightPts = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const [px, py] = trunkPt(t);
      const flare = Math.pow(Math.max(0, 1 - t * 4.5), 2) * 0.022;
      const halfW = Math.max(1.0, hDraw * (0.025 - t * 0.0115 + flare));
      leftPts.push([px - halfW, py]);
      rightPts.push([px + halfW, py]);
    }
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(leftPts[0][0], leftPts[0][1]);
    for (let i = 1; i <= segs; i++) ctx.lineTo(leftPts[i][0], leftPts[i][1]);
    for (let i = segs; i >= 0; i--) ctx.lineTo(rightPts[i][0], rightPts[i][1]);
    ctx.closePath();

    const trkG = ctx.createLinearGradient(baseX - hDraw * 0.04, baseY, baseX + hDraw * 0.04, baseY);
    trkG.addColorStop(0.00, '#0d0916');
    trkG.addColorStop(0.45, '#1d1428');
    trkG.addColorStop(0.82, '#3a2234');
    trkG.addColorStop(1.00, '#6e3b42');
    ctx.fillStyle = trkG;
    ctx.fill();
    ctx.clip();

    // Fibrous annular leaf-scar rings & diamond bark texture along trunk
    const rings = Math.max(8, Math.round(12 + u * 18));
    for (let r = 1; r < rings; r++) {
      const t = r / rings;
      const [rx, ry] = trunkPt(t);
      const hw = Math.max(1.2, hDraw * (0.026 - t * 0.011));
      ctx.strokeStyle = 'rgba(7, 5, 13, 0.62)';
      ctx.lineWidth = Math.max(0.7, hDraw * 0.0048);
      ctx.beginPath();
      ctx.moveTo(rx - hw, ry - hw * 0.14);
      ctx.quadraticCurveTo(rx, ry + hw * 0.28, rx + hw, ry - hw * 0.10);
      ctx.stroke();

      if (u > 0.18) {
        ctx.strokeStyle = `rgba(251, 146, 108, ${(0.18 * distFade).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.5, hDraw * 0.0028);
        ctx.beginPath();
        ctx.moveTo(rx + sunDir * hw * 0.05, ry - hw * 0.12);
        ctx.lineTo(rx + sunDir * hw * 0.92, ry - hw * 0.24);
        ctx.stroke();
      }
    }
    ctx.restore();

    // Warm sunset specular rim edge grazing the sun-facing trunk side
    ctx.strokeStyle = `rgba(253, 186, 116, ${(0.34 * distFade).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.7, hDraw * 0.0045);
    ctx.beginPath();
    const rimPts = sunDir > 0 ? rightPts : leftPts;
    for (let i = 0; i <= segs; i++) {
      if (i === 0) ctx.moveTo(rimPts[i][0], rimPts[i][1]);
      else ctx.lineTo(rimPts[i][0], rimPts[i][1]);
    }
    ctx.stroke();

    // Dried golden-brown petticoat frond collar tucked cleanly beneath live crown
    const petH = hDraw * 0.068;
    const petW = hDraw * 0.042;
    ctx.fillStyle = '#1b111e';
    ctx.beginPath();
    ctx.moveTo(topX - petW * 0.55, topY + hDraw * 0.01);
    ctx.lineTo(topX + petW * 0.55, topY + hDraw * 0.01);
    ctx.lineTo(topX + petW * 0.95, topY + petH);
    ctx.lineTo(topX + petW * 0.25, topY + petH * 0.84);
    ctx.lineTo(topX, topY + petH * 1.08);
    ctx.lineTo(topX - petW * 0.30, topY + petH * 0.86);
    ctx.lineTo(topX - petW * 0.92, topY + petH);
    ctx.closePath();
    ctx.fill();

    // Helper: realistic arched pinnate palm frond with individual drooping blade leaflets
    const drawFrond = (ang, lenFrac, archFrac, droopFrac, layer) => {
      const fl = hDraw * lenFrac;
      const a = ang + sway * (0.8 + layer * 0.25);
      const cosA = Math.cos(a), sinA = Math.sin(a);
      const mx = topX + cosA * fl * 0.52;
      const my = topY + sinA * fl * 0.52 - hDraw * archFrac;
      const ex = topX + cosA * fl;
      const ey = topY + sinA * fl + hDraw * droopFrac;

      const isFront = layer === 2;
      const isMid = layer === 1;
      const stemCol = isFront ? '#1d162a' : isMid ? '#130e1f' : '#0b0814';
      const bladeCol = isFront ? '#181226' : isMid ? '#100c1b' : '#090712';

      // Main curving rachis spine
      ctx.strokeStyle = stemCol;
      ctx.lineWidth = Math.max(0.9, hDraw * (isFront ? 0.011 : 0.0085));
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(topX, topY);
      ctx.quadraticCurveTo(mx, my, ex, ey);
      ctx.stroke();

      // Sunset rim grazing upper rachis ridge
      if (layer >= 1) {
        ctx.strokeStyle = `rgba(253, 186, 116, ${((isFront ? 0.42 : 0.22) * distFade).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.55, hDraw * 0.004);
        ctx.beginPath();
        ctx.moveTo(topX, topY - 0.8);
        ctx.quadraticCurveTo(mx, my - 1.1, ex, ey - 0.5);
        ctx.stroke();
      }

      // Individual tapering gravity-draped pinnate leaflets along the frond spine
      const blades = u > 0.30 ? 15 : u > 0.16 ? 11 : 7;
      for (let b = 1; b < blades; b++) {
        const bt = b / blades;
        const it = 1 - bt;
        const bx = it * it * topX + 2 * it * bt * mx + bt * bt * ex;
        const by = it * it * topY + 2 * it * bt * my + bt * bt * ey;
        // Tangent direction along rachis
        const tx = 2 * it * (mx - topX) + 2 * bt * (ex - mx);
        const ty = 2 * it * (my - topY) + 2 * bt * (ey - my);
        const tLen = Math.hypot(tx, ty) || 1;
        const nX = -ty / tLen;
        const nY = tx / tLen;

        // Envelope peaks around mid-frond, tapers cleanly to needle tips
        const env = Math.sin(Math.pow(bt, 0.82) * Math.PI);
        const bLen = fl * (0.16 + env * 0.25);
        const bWidth = Math.max(0.9, hDraw * (0.006 + env * 0.010));
        const sweepDir = cosA >= 0 ? 1 : -1;

        // Lower gravity-draping leaflet blade (tapered ribbon polygon!)
        const tipX = bx + sweepDir * bLen * 0.42 + (tx / tLen) * bLen * 0.28;
        const tipY = by + bLen * (0.86 + bt * 0.24);
        const midX = (bx + tipX) * 0.5 + sweepDir * bLen * 0.12;
        const midY = (by + tipY) * 0.5 - bLen * 0.10;
        ctx.fillStyle = bladeCol;
        ctx.beginPath();
        ctx.moveTo(bx - (tx / tLen) * bWidth, by - (ty / tLen) * bWidth);
        ctx.quadraticCurveTo(midX, midY, tipX, tipY);
        ctx.quadraticCurveTo(midX - sweepDir * bWidth * 0.7, midY + bWidth * 0.9, bx + (tx / tLen) * bWidth * 0.7, by + (ty / tLen) * bWidth * 0.7);
        ctx.closePath();
        ctx.fill();

        // Subtle warm sunset translucency rim on outer/upper leaflets catching golden-pink sky
        if (layer >= 1 && b % 2 === 0) {
          const uTipX = bx + (tx / tLen) * bLen * 0.48 + nX * (nY < 0 ? 1 : -1) * bLen * 0.34;
          const uTipY = by + (ty / tLen) * bLen * 0.22 - bLen * 0.24;
          ctx.strokeStyle = `rgba(251, 146, 108, ${((isFront ? 0.34 : 0.18) * env * distFade).toFixed(3)})`;
          ctx.lineWidth = Math.max(0.55, bWidth * 0.42);
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.quadraticCurveTo((bx + uTipX) * 0.5, Math.min(by, uTipY) - bLen * 0.12, uTipX, uTipY);
          ctx.stroke();
        }
      }
    };

    // 13 Multi-depth layered fronds (back -> mid -> foreground rim-lit crown)
    const backFronds = [
      [-2.95, 0.42, 0.05, 0.22], [-2.20, 0.44, 0.08, 0.14],
      [-1.05, 0.44, 0.08, 0.14], [-0.28, 0.42, 0.05, 0.22],
    ];
    const midFronds = [
      [-3.32, 0.36, 0.02, 0.29], [-2.58, 0.49, 0.09, 0.19],
      [-1.68, 0.44, 0.11, 0.08], [-0.70, 0.49, 0.09, 0.19],
      [ 0.18, 0.36, 0.02, 0.29],
    ];
    const frontFronds = [
      [-2.82, 0.45, 0.06, 0.24], [-1.96, 0.41, 0.10, 0.12],
      [-1.24, 0.41, 0.10, 0.12], [-0.42, 0.45, 0.06, 0.24],
    ];
    for (const [a, l, ar, d] of backFronds) drawFrond(a, l, ar, d, 0);
    for (const [a, l, ar, d] of midFronds) drawFrond(a, l, ar, d, 1);
    for (const [a, l, ar, d] of frontFronds) drawFrond(a, l, ar, d, 2);

    // Crown heart + subtle coconut cluster tucked inside crownshaft shadow
    ctx.fillStyle = '#120c1a';
    ctx.beginPath();
    ctx.ellipse(topX, topY + hDraw * 0.015, Math.max(2.2, hDraw * 0.028), Math.max(3, hDraw * 0.036), sway, 0, Math.PI * 2);
    ctx.fill();
    if (u > 0.18) {
      const nutR = Math.max(1.6, hDraw * 0.017);
      for (const [nx, ny] of [[-0.020, 0.028], [0.018, 0.026], [-0.002, 0.038]]) {
        const cxN = topX + hDraw * nx, cyN = topY + hDraw * ny;
        ctx.fillStyle = '#22140d';
        ctx.beginPath(); ctx.arc(cxN, cyN, nutR, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = `rgba(251, 146, 108, ${(0.38 * distFade).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.5, nutR * 0.26);
        ctx.beginPath();
        ctx.arc(cxN, cyN, nutR * 0.82, sunDir > 0 ? -1.1 : Math.PI - 0.9, sunDir > 0 ? 0.9 : Math.PI + 1.1);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _drawHighwayLightStandard(ctx, lx, py, armX, armY, u, h) {
    // Architectural tapered galvanized-steel cobra-head coastal highway streetlamp + physically directional cone
    const distFade = Math.min(1, Math.max(0, (u - 0.08) * 2.5));
    if (distFade <= 0.01) return;

    const poleBaseW = Math.max(2.0, u * 6.8);
    const poleTopW = Math.max(0.9, u * 2.4);
    const kneeY = armY + (py - armY) * 0.14;

    ctx.save();
    // 1. Concrete pedestal base footing anchored cleanly behind left guardrail
    ctx.fillStyle = `rgba(34, 38, 52, ${(0.55 + u * 0.40).toFixed(3)})`;
    ctx.fillRect(lx - poleBaseW * 0.85, py - u * 5.5, poleBaseW * 1.7, u * 6.5);

    // 2. Tapered galvanized steel mast with subtle sunset metallic rim specular
    ctx.beginPath();
    ctx.moveTo(lx - poleBaseW * 0.5, py);
    ctx.lineTo(lx - poleTopW * 0.5, kneeY);
    ctx.lineTo(lx + poleTopW * 0.5, kneeY);
    ctx.lineTo(lx + poleBaseW * 0.5, py);
    ctx.closePath();
    const poleG = ctx.createLinearGradient(lx - poleBaseW, py, lx + poleBaseW, py);
    poleG.addColorStop(0, `rgba(18, 22, 34, ${(0.65 + u * 0.32).toFixed(3)})`);
    poleG.addColorStop(0.65, `rgba(68, 76, 98, ${(0.60 + u * 0.35).toFixed(3)})`);
    poleG.addColorStop(1, `rgba(215, 165, 132, ${(0.38 + u * 0.34).toFixed(3)})`);
    ctx.fillStyle = poleG;
    ctx.fill();

    // 3. Curved cantilevered gooseneck davit arm + sculpted aerodynamic cobra-head housing
    ctx.strokeStyle = `rgba(46, 54, 72, ${(0.62 + u * 0.36).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.2, poleTopW * 1.15);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(lx, kneeY + 1);
    ctx.quadraticCurveTo(lx, armY - u * 4, armX, armY);
    ctx.stroke();

    // Subtle sunset rim grazing top of gooseneck arm
    ctx.strokeStyle = `rgba(253, 186, 116, ${(0.28 * distFade).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.6, u * 1.0);
    ctx.beginPath();
    ctx.moveTo(lx + poleTopW * 0.4, kneeY);
    ctx.quadraticCurveTo(lx + poleTopW * 0.4, armY - u * 4.5, armX, armY - u * 0.8);
    ctx.stroke();

    // Angled die-cast aluminum cobra-head luminaire fixture housing
    const headW = Math.max(5.5, u * 22);
    const headH = Math.max(2.4, u * 7.2);
    ctx.fillStyle = `rgba(24, 30, 44, ${(0.82 * distFade).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(armX + headW * 0.16, armY, headW * 0.55, headH * 0.46, 0.08, 0, Math.PI * 2);
    ctx.fill();

    // Recessed warm amber glass refractor lens strictly on underside of luminaire
    const lensX = armX + headW * 0.22;
    const lensY = armY + headH * 0.34;
    ctx.fillStyle = `rgba(255, 245, 214, ${(0.95 * distFade).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(lensX, lensY, headW * 0.34, Math.max(1.2, headH * 0.26), 0.06, 0, Math.PI * 2);
    ctx.fill();

    // 4. Physically Realistic Transform-Feathered Volumetric Sodium Haze Cone (ZERO hard polygon edges!)
    ctx.globalCompositeOperation = 'lighter';
    const coneH = Math.max(28, (py - lensY) * 1.04);
    const coneRx = (26 + u * 84) * (1 + this.bass * 0.08);
    ctx.save();
    ctx.beginPath();
    ctx.rect(lensX - coneRx * 1.8, lensY, coneRx * 3.6, coneH + 12);
    ctx.clip();
    ctx.translate(lensX + u * 6, lensY + coneH * 0.34);
    ctx.rotate(-0.08);
    ctx.scale(coneRx, coneH * 0.62);
    const volG = ctx.createRadialGradient(0, -0.45, 0.03, 0, 0, 1);
    volG.addColorStop(0.00, `rgba(255, 238, 194, ${(0.24 * distFade * (1 + this.bass * 0.14)).toFixed(3)})`);
    volG.addColorStop(0.32, `rgba(251, 168, 72, ${(0.11 * distFade).toFixed(3)})`);
    volG.addColorStop(0.68, `rgba(245, 130, 48, ${(0.036 * distFade).toFixed(3)})`);
    volG.addColorStop(1.00, 'rgba(245, 130, 48, 0)');
    ctx.fillStyle = volG;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Crisp compact optical lens bloom & delicate anamorphic horizontal streak (tight, photorealistic)
    const bloomR = Math.max(5, u * 18) * (1 + this.bass * 0.15);
    const bg = ctx.createRadialGradient(lensX, lensY, 0.5, lensX, lensY, bloomR);
    bg.addColorStop(0, `rgba(255, 250, 232, ${(0.88 * distFade).toFixed(3)})`);
    bg.addColorStop(0.35, `rgba(251, 178, 86, ${(0.42 * distFade).toFixed(3)})`);
    bg.addColorStop(1, 'rgba(251, 146, 60, 0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(lensX, lensY, bloomR, 0, Math.PI * 2);
    ctx.fill();

    // Subtle cinema anamorphic horizontal flare glint across the sodium bulb
    const flareW = bloomR * 2.4;
    const fg = ctx.createLinearGradient(lensX - flareW, lensY, lensX + flareW, lensY);
    fg.addColorStop(0, 'rgba(255, 212, 138, 0)');
    fg.addColorStop(0.5, `rgba(255, 238, 198, ${(0.46 * distFade).toFixed(3)})`);
    fg.addColorStop(1, 'rgba(255, 212, 138, 0)');
    ctx.fillStyle = fg;
    ctx.fillRect(lensX - flareW, lensY - Math.max(0.8, u * 1.4), flareW * 2, Math.max(1.6, u * 2.8));

    // 5. Perspective-Stretched Wet-Asphalt Longitudinal Specular Reflection (soft transform-scaled elliptical sheen, ZERO hard polygon wedges!)
    const reflY0 = py + u * 2;
    const reflLen = Math.min(h - reflY0, (28 + u * 118) * (1 + this.energy * 0.16));
    if (reflLen > 6) {
      const reflRx = Math.max(6, u * 26);
      const reflCy = reflY0 + reflLen * 0.48;
      // Wide warm wet-asphalt reflection halo
      ctx.save();
      ctx.translate(lensX + u * 4, reflCy);
      ctx.scale(reflRx, reflLen * 0.52);
      const rg = ctx.createRadialGradient(0, -0.15, 0.02, 0, 0, 1);
      rg.addColorStop(0, `rgba(255, 214, 142, ${(0.24 * distFade).toFixed(3)})`);
      rg.addColorStop(0.42, `rgba(249, 144, 58, ${(0.12 * distFade).toFixed(3)})`);
      rg.addColorStop(0.78, `rgba(234, 108, 38, ${(0.04 * distFade).toFixed(3)})`);
      rg.addColorStop(1, 'rgba(234, 108, 38, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Tight inner wet-tarmac specular filament
      ctx.save();
      ctx.translate(lensX + u * 3, reflY0 + reflLen * 0.34);
      ctx.scale(reflRx * 0.34, reflLen * 0.36);
      const cg = ctx.createRadialGradient(0, 0, 0.02, 0, 0, 1);
      cg.addColorStop(0, `rgba(255, 240, 204, ${(0.26 * distFade).toFixed(3)})`);
      cg.addColorStop(0.55, `rgba(251, 178, 86, ${(0.09 * distFade).toFixed(3)})`);
      cg.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  _drawVehicleUnderbodySpeed(ctx, carW, carH, opts = {}) {
    // High-speed asphalt blur streaks rushing out beneath the chassis + grounded tire contact patches
    const accentRgb = opts.accentRgb || '255, 130, 90';
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let s = 0; s < 10; s++) {
      const phase = ((this.roadPhase * 9.5 + s * 0.37) % 1);
      const xOff = ((s / 9) - 0.5) * carW * 0.72;
      const yStart = -carH * 0.04 + phase * carH * 0.24;
      const sLen = (14 + phase * 38) * (0.75 + this.energy * 0.55);
      const alpha = Math.sin(phase * Math.PI) * (0.14 + this.energy * 0.14);
      const sg = ctx.createLinearGradient(xOff, yStart, xOff * 1.16, yStart + sLen);
      sg.addColorStop(0, `rgba(${accentRgb}, 0)`);
      sg.addColorStop(0.45, `rgba(${accentRgb}, ${alpha.toFixed(3)})`);
      sg.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.strokeStyle = sg;
      ctx.lineWidth = 1.0 + phase * 1.6;
      ctx.beginPath();
      ctx.moveTo(xOff, yStart);
      ctx.lineTo(xOff * 1.16, yStart + sLen);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawVehicleTireMotion(ctx, carW, carH, opts = {}) {
    // Physics-accurate rear-view spinning tire motion strictly clipped to exposed rear rubber below bumper/fender:
    // Viewed from behind a forward-moving vehicle, the rear face of each tire rotates UPWARD from road to arch!
    const xCenterFrac = opts.xCenterFrac || 0.408;
    const tireWFrac = opts.tireWFrac || 0.152;
    const tireHFrac = opts.tireHFrac || 0.165;
    const bottomOffsetFrac = opts.bottomOffsetFrac || 0.015;
    const isSlick = Boolean(opts.isSlick);
    const rimRgb = opts.rimRgb || '253, 186, 116';
    const wakeRgb = opts.wakeRgb || '220, 195, 210';

    const tW = carW * tireWFrac;
    const tH = carH * tireHFrac;
    const tireBotY = -carH * bottomOffsetFrac;
    const tireTopY = tireBotY - tH;

    for (const side of [-1, 1]) {
      const cx = side * carW * xCenterFrac;
      const x0 = cx - tW * 0.5;

      // 1. Tightly clipped spinning rubber tread & upward-moving specular tread ribs strictly over exposed black rubber
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x0 + 1, tireTopY + 1, tW - 2, tH - 1.5, [tW * 0.10, tW * 0.10, tW * 0.14, tW * 0.14]);
      ctx.clip();

      // Subtle motion-blur glaze softening static rubber grain into smooth radial rotation
      const blurG = ctx.createLinearGradient(x0, tireTopY, x0 + tW, tireTopY);
      blurG.addColorStop(0, 'rgba(6, 7, 11, 0.52)');
      blurG.addColorStop(0.28, 'rgba(14, 16, 22, 0.24)');
      blurG.addColorStop(0.50, 'rgba(20, 22, 28, 0.20)');
      blurG.addColorStop(0.72, 'rgba(14, 16, 22, 0.24)');
      blurG.addColorStop(1, 'rgba(6, 7, 11, 0.54)');
      ctx.fillStyle = blurG;
      ctx.fillRect(x0, tireTopY, tW, tH);

      // Rapidly scrolling UPWARD horizontal tread-block & rubber-sheen bands (unmistakable forward rotation!)
      const ribCount = isSlick ? 6 : 7;
      const spacing = tH / ribCount;
      const spinOff = (this.tirePhase * 4.6) % spacing;
      for (let r = -1; r <= ribCount + 1; r++) {
        // Subtracting spinOff moves bands UPWARD from contact patch (tireBotY) toward wheel arch (tireTopY)
        const ry = tireBotY - r * spacing - spinOff;
        if (ry < tireTopY - spacing || ry > tireBotY + 4) continue;
        const normY = Math.max(0, Math.min(1, (tireBotY - ry) / Math.max(1, tH)));
        const archFade = Math.sin(normY * Math.PI);
        const ribH = isSlick ? Math.max(1.3, spacing * 0.26) : Math.max(1.6, spacing * 0.36);

        // Dark tread shadow trough
        ctx.fillStyle = `rgba(2, 3, 6, ${(0.44 * archFade).toFixed(3)})`;
        ctx.fillRect(x0 + tW * 0.08, ry, tW * 0.84, ribH * 0.65);

        // Specular road-light catch on spinning tread crown edge (subtle, grounded rubber gloss)
        const hiG = ctx.createLinearGradient(x0, ry, x0 + tW, ry);
        hiG.addColorStop(0, `rgba(${rimRgb}, 0)`);
        hiG.addColorStop(0.24, `rgba(${rimRgb}, ${((isSlick ? 0.14 : 0.20) * archFade).toFixed(3)})`);
        hiG.addColorStop(0.52, `rgba(205, 214, 232, ${((isSlick ? 0.16 : 0.24) * archFade).toFixed(3)})`);
        hiG.addColorStop(0.80, `rgba(${rimRgb}, ${((isSlick ? 0.13 : 0.18) * archFade).toFixed(3)})`);
        hiG.addColorStop(1, `rgba(${rimRgb}, 0)`);
        ctx.fillStyle = hiG;
        ctx.fillRect(x0 + tW * 0.07, ry - ribH * 0.44, tW * 0.86, ribH * 0.52);
      }

      // Crisp longitudinal circumferential water channels on Pirelli P7 street tires (stays steady while blocks blur!)
      if (!isSlick) {
        ctx.fillStyle = 'rgba(3, 4, 8, 0.56)';
        for (const ch of [0.28, 0.50, 0.72]) {
          ctx.fillRect(x0 + tW * ch - 1.1, tireTopY, 2.2, tH);
        }
      } else {
        // Subtle flickering warm specular edge on outer shoulder of Goodyear racing slicks
        const outerX = side < 0 ? x0 + 1.5 : x0 + tW - 3.2;
        const pulse = 0.16 + 0.24 * Math.abs(Math.sin(this.tirePhase * 2.1 + side));
        ctx.fillStyle = `rgba(250, 204, 21, ${pulse.toFixed(3)})`;
        ctx.fillRect(outerX, tireTopY + tH * 0.20, 1.7, tH * 0.60);
      }

      // Soft top bumper occlusion & bottom contact-patch compression shadow
      const topG = ctx.createLinearGradient(0, tireTopY, 0, tireTopY + tH * 0.28);
      topG.addColorStop(0, 'rgba(2, 2, 6, 0.68)');
      topG.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = topG;
      ctx.fillRect(x0, tireTopY, tW, tH * 0.28);

      const botG = ctx.createLinearGradient(0, tireBotY - tH * 0.24, 0, tireBotY + 1);
      botG.addColorStop(0, 'rgba(0, 0, 0, 0)');
      botG.addColorStop(1, 'rgba(2, 2, 6, 0.70)');
      ctx.fillStyle = botG;
      ctx.fillRect(x0, tireBotY - tH * 0.24, tW, tH * 0.26);
      ctx.restore();

      // 2. Transform-Feathered Aerodynamic Tire Wake Mist / Road Spray Plume (ZERO hard elliptical cutoff!)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const wakeRx = tW * (0.92 + this.energy * 0.34);
      const wakeRy = tH * (0.58 + this.energy * 0.18);
      ctx.save();
      ctx.translate(cx + side * tW * 0.24, tireBotY - tH * 0.18);
      ctx.rotate(side * -0.16);
      ctx.scale(wakeRx, wakeRy);
      const wg = ctx.createRadialGradient(0, 0, 0.04, 0, 0, 1);
      wg.addColorStop(0, `rgba(${wakeRgb}, ${(0.11 + this.energy * 0.11).toFixed(3)})`);
      wg.addColorStop(0.45, `rgba(${rimRgb}, ${(0.045 + this.bass * 0.055).toFixed(3)})`);
      wg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = wg;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Fine flying micro-droplet / rubber-dust streaks kicking back off the bottom contact patch
      for (let d = 0; d < 4; d++) {
        const dp = ((this.tirePhase * 0.14 + d * 0.25 + (side > 0 ? 0.12 : 0)) % 1);
        const dx = cx + side * (tW * (0.16 + dp * 0.56));
        const dy = tireBotY - 1 - dp * tH * 0.65 + Math.sin(d * 3.1) * 3;
        const dAlpha = Math.sin(dp * Math.PI) * (0.28 + this.energy * 0.24);
        ctx.strokeStyle = `rgba(${wakeRgb}, ${dAlpha.toFixed(3)})`;
        ctx.lineWidth = Math.max(0.7, (1 - dp) * 1.5);
        ctx.beginPath();
        ctx.moveTo(dx, dy);
        ctx.lineTo(dx + side * (4 + dp * 10), dy - 3 - dp * 7);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _renderOutrun(ctx, w, h) {
    // 1986 Outrun Twilight Coastal Highway — Resolution-Independent Stylized 4K+ Ultrawide Horizon
    // (Iconic Sliced Synthwave Sun, Sculpted Coastal Headland Pass, Left Synthwave Bluff, Right Twilight Bay,
    //  Keyed Photorealistic Palms, Architectural Cobra-Head Lamps & Ultra-Realistic Testarossa Spider)
    const hy = h * 0.515;
    const curve = Math.sin(this.time * 0.52) * (w * 0.044 + this.bass * 10);
    const curveVel = Math.cos(this.time * 0.52);

    // 1. Crisp Native-Resolution Stylized Outrun Twilight Sky (scales losslessly to 4K / 21:9 ultrawide)
    const skyG = ctx.createLinearGradient(0, 0, 0, hy);
    skyG.addColorStop(0.00, '#040514');
    skyG.addColorStop(0.26, '#140a32');
    skyG.addColorStop(0.54, '#431458');
    skyG.addColorStop(0.76, '#9d1d5d');
    skyG.addColorStop(0.91, '#e84863');
    skyG.addColorStop(1.00, '#fb923c');
    ctx.fillStyle = skyG;
    ctx.fillRect(0, 0, w, hy + 2);

    // Crisp upper-zenith twilight starfield (independent hash scatter across full ultrawide sky)
    ctx.save();
    for (let s = 0; s < 84; s++) {
      const hx = Math.sin(s * 127.1 + 311.7) * 43758.5453;
      const hyHash = Math.sin(s * 269.5 + 183.3) * 43758.5453;
      const sx = (hx - Math.floor(hx)) * w;
      const sy = (hyHash - Math.floor(hyHash)) * (hy * 0.60);
      const twinkle = 0.28 + 0.72 * (0.5 + 0.5 * Math.sin(this.time * (1.3 + (s % 5) * 0.42) + s * 2.1));
      const r = (s % 9 === 0) ? 1.45 : (s % 3 === 0 ? 1.0 : 0.72);
      const fade = Math.max(0, 1 - sy / (hy * 0.60));
      ctx.fillStyle = `rgba(235, 240, 255, ${(twinkle * fade * (0.56 + this.high * 0.28)).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 2. Iconic Stylized Outrun Sliced Sunset Sun & Warm Atmospheric Corona
    const sunR = Math.min(w * 0.135, h * 0.215);
    const sunX = w * 0.50 + curve * 0.28;
    const sunY = hy - sunR * 0.20;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const corona = ctx.createRadialGradient(sunX, sunY, sunR * 0.25, sunX, sunY, sunR * (3.2 + this.bass * 0.45));
    corona.addColorStop(0.00, `rgba(255, 224, 148, ${(0.34 + this.bass * 0.20).toFixed(3)})`);
    corona.addColorStop(0.32, `rgba(249, 115, 22, ${(0.18 + this.mid * 0.14).toFixed(3)})`);
    corona.addColorStop(0.66, `rgba(236, 72, 153, ${(0.08 + this.energy * 0.08).toFixed(3)})`);
    corona.addColorStop(1.00, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = corona;
    ctx.fillRect(0, 0, w, hy + 4);
    ctx.restore();

    // Crisp Venetian-sliced Outrun Sun Disk (clamped cleanly above horizon)
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, hy);
    ctx.clip();

    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.clip();

    const sunDiskG = ctx.createLinearGradient(sunX, sunY - sunR, sunX, sunY + sunR * 0.85);
    sunDiskG.addColorStop(0.00, '#fff7cc');
    sunDiskG.addColorStop(0.28, '#fde047');
    sunDiskG.addColorStop(0.56, '#fb923c');
    sunDiskG.addColorStop(0.82, '#f43f5e');
    sunDiskG.addColorStop(1.00, '#be185d');
    ctx.fillStyle = sunDiskG;
    ctx.fillRect(sunX - sunR, sunY - sunR, sunR * 2, sunR * 2);

    // Progressive retro horizontal horizon-slices cleanly visible across lower half of the sun above the pass
    const sliceSkyG = ctx.createLinearGradient(0, sunY - sunR * 0.08, 0, hy);
    sliceSkyG.addColorStop(0, '#9d1d5d');
    sliceSkyG.addColorStop(0.55, '#d63368');
    sliceSkyG.addColorStop(1, '#f46c52');
    ctx.fillStyle = sliceSkyG;
    for (let sl = 0; sl < 6; sl++) {
      const frac = sl / 5;
      const slY = sunY + sunR * (-0.06 + frac * 0.62);
      const slH = Math.max(1.4, sunR * (0.012 + frac * 0.036));
      ctx.fillRect(sunX - sunR - 2, slY, sunR * 2 + 4, slH);
    }
    ctx.restore();

    // Soft transform-feathered twilight stratocumulus cloud ribbons catching magenta/peach sunset light
    ctx.save();
    for (let c = 0; c < 7; c++) {
      const cx = (((c * 0.17 + 0.06 + this.time * 0.0018 * (c % 2 === 0 ? 1 : -0.6)) % 1.24) - 0.12) * w;
      const cy = hy * (0.34 + (c % 4) * 0.13);
      const rx = w * (0.11 + (c % 3) * 0.045);
      const ry = h * (0.014 + (c % 2) * 0.008);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(rx, ry);
      const cg = ctx.createRadialGradient(0, 0.2, 0.05, 0, 0, 1);
      cg.addColorStop(0, `rgba(255, 190, 152, ${(0.18 + this.mid * 0.08).toFixed(3)})`);
      cg.addColorStop(0.52, 'rgba(186, 58, 128, 0.09)');
      cg.addColorStop(1, 'rgba(88, 28, 108, 0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // Silky audio-reactive twilight horizon spectral glow riding behind the distant coastal mountains
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const auroraG = ctx.createLinearGradient(0, hy, 0, hy - h * 0.14);
    auroraG.addColorStop(0, `rgba(251, 146, 60, ${(0.18 + this.bass * 0.14).toFixed(3)})`);
    auroraG.addColorStop(0.50, `rgba(236, 72, 153, ${(0.11 + this.mid * 0.11).toFixed(3)})`);
    auroraG.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = auroraG;
    ctx.beginPath();
    ctx.moveTo(0, hy);
    const sPts = 32;
    for (let i = 0; i < sPts; i++) {
      const u = i / (sPts - 1);
      const sx = u * w;
      const env = Math.sin(u * Math.PI);
      const sy = hy - (0.014 + this.bands[i] * 0.11) * h * (0.35 + env * 0.65);
      if (i === 0) {
        ctx.lineTo(sx, sy);
      } else {
        const pu = (i - 1) / (sPts - 1);
        const px = pu * w;
        const pEnv = Math.sin(pu * Math.PI);
        const py = hy - (0.014 + this.bands[i - 1] * 0.11) * h * (0.35 + pEnv * 0.65);
        ctx.quadraticCurveTo(px, py, (px + sx) * 0.5, (py + sy) * 0.5);
      }
    }
    ctx.lineTo(w, hy);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 3. Sculpted Stylized Coastal Mountains & Headland Pass (tall ridges left & behind highway pass, low distant peninsula on right)
    const vpX = w * 0.50 + curve * 0.72;
    const drawRidgeLayer = (pts, fillTop, fillBot, rimColor, rimW) => {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, hy + 1);
      for (const [fx, fy] of pts) {
        ctx.lineTo(fx * w + curve * 0.14, hy - fy * h);
      }
      ctx.lineTo(w, hy + 1);
      ctx.closePath();
      const rg = ctx.createLinearGradient(0, hy - h * 0.24, 0, hy);
      rg.addColorStop(0, fillTop);
      rg.addColorStop(1, fillBot);
      ctx.fillStyle = rg;
      ctx.fill();

      // Subtle warm sunset rim highlight tracing the stylized ridge crest
      ctx.strokeStyle = rimColor;
      ctx.lineWidth = rimW;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const [fx, fy] = pts[i];
        const rx = fx * w + curve * 0.14;
        const ry = hy - fy * h;
        if (i === 0) ctx.moveTo(rx, ry); else ctx.lineTo(rx, ry);
      }
      ctx.stroke();
      ctx.restore();
    };

    // Far violet-plum coastal range framing the glowing sun and dipping to the Pacific bay on the right
    drawRidgeLayer(
      [
        [-0.04, 0.15], [0.06, 0.205], [0.14, 0.16], [0.23, 0.225], [0.32, 0.145],
        [0.40, 0.115], [0.46, 0.052], [0.54, 0.048], [0.62, 0.088], [0.70, 0.046],
        [0.78, 0.024], [0.88, 0.014], [1.04, 0.008],
      ],
      '#31144d', '#190c30', 'rgba(251, 146, 110, 0.42)', 1.25
    );

    // Near stylized Malibu basalt cliffs on the left wrapping into a sunlit coastal headland right past the road vanishing point
    drawRidgeLayer(
      [
        [-0.04, 0.125], [0.05, 0.168], [0.13, 0.118], [0.21, 0.148], [0.30, 0.092],
        [0.39, 0.064], [0.46, 0.032], [0.535, 0.026], [0.60, 0.044], [0.66, 0.016],
        [0.72, 0.002], [1.04, 0.000],
      ],
      '#1a0d30', '#0a071a', 'rgba(244, 114, 182, 0.48)', 1.4
    );

    // 4. Lower-Half World Geometry: Left Synthwave Coastal Bluff Grid + Right Shimmering Twilight Pacific Bay
    const strips = 56;
    const roadStartU = 0.038;
    const roadHw = (u) => 10 + Math.pow(u, 1.06) * w * 0.355;
    const roadCx = (u) => {
      const blend = Math.pow(1 - u, 1.85);
      const sBend = Math.sin((1 - u) * Math.PI) * (w * 0.018 + curve * 0.24);
      return w * 0.50 * (1 - blend) + vpX * blend + sBend;
    };

    // 4a. Left Landward Coastal Shelf + Crisp Stylized Outrun Synthwave Perspective Grid
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, hy);
    ctx.lineTo(roadCx(roadStartU) - roadHw(roadStartU) * 1.06, hy);
    for (let i = 0; i <= strips; i++) {
      const u = roadStartU + (1 - roadStartU) * (i / strips);
      const y = hy + u * u * (h - hy);
      ctx.lineTo(roadCx(u) - roadHw(u) * 1.06, y);
    }
    ctx.lineTo(0, h);
    ctx.closePath();
    const landG = ctx.createLinearGradient(0, hy, 0, h);
    landG.addColorStop(0.00, '#1d0d36');
    landG.addColorStop(0.28, '#100922');
    landG.addColorStop(1.00, '#050610');
    ctx.fillStyle = landG;
    ctx.fill();
    ctx.clip();

    // Crisp resolution-independent synthwave grid receding along the left coastal shelf
    ctx.strokeStyle = `rgba(236, 72, 153, ${(0.24 + this.bass * 0.14).toFixed(3)})`;
    ctx.lineWidth = 1.05;
    for (let gl = 1; gl <= 14; gl++) {
      const z = ((gl / 14) + this.roadPhase * 1.8) % 1;
      const u = Math.pow(z, 1.85);
      const gy = hy + u * (h - hy);
      ctx.globalAlpha = 0.12 + u * 0.65;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }
    for (let gx = -1; gx >= -10; gx--) {
      const topX = vpX + gx * (w * 0.032);
      const botX = vpX + gx * (w * 0.24);
      ctx.globalAlpha = Math.max(0.08, 0.42 + gx * 0.032);
      ctx.beginPath();
      ctx.moveTo(topX, hy);
      ctx.lineTo(botX, h);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // 4b. Right Stylized Twilight Pacific Ocean Bay (strictly right of the highway guardrail!)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(w, hy);
    ctx.lineTo(roadCx(roadStartU) + roadHw(roadStartU) * 1.06, hy);
    for (let i = 0; i <= strips; i++) {
      const u = roadStartU + (1 - roadStartU) * (i / strips);
      const y = hy + u * u * (h - hy);
      ctx.lineTo(roadCx(u) + roadHw(u) * 1.06, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    const seaG = ctx.createLinearGradient(0, hy, 0, h);
    seaG.addColorStop(0.00, '#4a1b4d');
    seaG.addColorStop(0.18, '#23123b');
    seaG.addColorStop(0.55, '#0d102b');
    seaG.addColorStop(1.00, '#050816');
    ctx.fillStyle = seaG;
    ctx.fill();
    ctx.clip();

    // Soft staggered sunset shimmer ripples across the open twilight Pacific bay (zero ladder rungs!)
    ctx.globalCompositeOperation = 'lighter';
    for (let wv = 0; wv < 26; wv++) {
      const u = Math.pow((wv + 0.5) / 26, 1.85);
      const wy = hy + 4 + u * (h - hy - 10);
      const roadRight = roadCx(u) + roadHw(u) * 1.18;
      const baySpan = Math.max(40, w - roadRight);
      const hash = Math.sin(wv * 91.7 + 17.3) * 43758.5453;
      const randX = hash - Math.floor(hash);
      const waveShift = Math.sin(this.time * 1.8 + wv * 1.65) * (10 + u * 26);
      const glintCx = roadRight + baySpan * (0.24 + randX * 0.58) + waveShift;
      const glintW = Math.min(baySpan * 0.42, (28 + u * w * 0.14) * (0.65 + 0.40 * Math.sin(wv * 2.3 + this.time * 1.4)));
      const alpha = (1 - u * 0.62) * (0.16 + this.mid * 0.12);
      const wg = ctx.createLinearGradient(glintCx - glintW, wy, glintCx + glintW, wy);
      wg.addColorStop(0, 'rgba(236, 72, 153, 0)');
      wg.addColorStop(0.35, `rgba(251, 146, 60, ${(alpha * 0.68).toFixed(3)})`);
      wg.addColorStop(0.50, `rgba(254, 240, 138, ${alpha.toFixed(3)})`);
      wg.addColorStop(0.65, `rgba(251, 146, 60, ${(alpha * 0.68).toFixed(3)})`);
      wg.addColorStop(1, 'rgba(236, 72, 153, 0)');
      ctx.fillStyle = wg;
      ctx.fillRect(glintCx - glintW, wy, glintW * 2, Math.max(1.1, 0.9 + u * 2.4));
    }

    // Subtle soft coastal surf glow along the rocky right berm just outside the highway guardrail
    ctx.strokeStyle = `rgba(248, 225, 236, ${(0.18 + this.energy * 0.10).toFixed(3)})`;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 2; i <= strips; i++) {
      const u = roadStartU + (1 - roadStartU) * (i / strips);
      const y = hy + u * u * (h - hy);
      const foamOff = 12 + u * 44 + Math.sin(u * 18 - this.time * 3.0) * (2.5 + u * 8);
      const x = roadCx(u) + roadHw(u) * 1.11 + foamOff;
      if (i === 2) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();

    // Subtle glowing horizon seam line fusing sky, mountains, and sea cleanly
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const seamG = ctx.createLinearGradient(0, hy - 3, 0, hy + 8);
    seamG.addColorStop(0, 'rgba(251, 146, 60, 0)');
    seamG.addColorStop(0.35, `rgba(253, 186, 116, ${(0.34 + this.bass * 0.18).toFixed(3)})`);
    seamG.addColorStop(1, 'rgba(236, 72, 153, 0)');
    ctx.fillStyle = seamG;
    ctx.fillRect(0, hy - 3, w, 11);
    ctx.restore();

    // 5. Unified Smooth Wet Coastal Highway Polygon (curves cleanly into the coastal headland pass!)
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= strips; i++) {
      const u = roadStartU + (1 - roadStartU) * (i / strips);
      const y = hy + u * u * (h - hy);
      const x = roadCx(u) - roadHw(u) * 1.07;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    for (let i = strips; i >= 0; i--) {
      const u = roadStartU + (1 - roadStartU) * (i / strips);
      const y = hy + u * u * (h - hy);
      const x = roadCx(u) + roadHw(u) * 1.07;
      ctx.lineTo(x, y);
    }
    ctx.closePath();

    // Deep twilight tarmac gradient reflecting the warm violet-amber sky in the distance
    const aspG = ctx.createLinearGradient(0, hy, 0, h);
    aspG.addColorStop(0, '#361f42');
    aspG.addColorStop(0.16, '#1c172c');
    aspG.addColorStop(0.54, '#11121e');
    aspG.addColorStop(1, '#080911');
    ctx.fillStyle = aspG;
    ctx.fill();
    ctx.clip();

    // Subtle aggregate tarmac grain
    const tarmacGrain = getSurfacePattern(ctx, 'optical-slate');
    if (tarmacGrain) {
      ctx.globalAlpha = 0.52;
      ctx.fillStyle = tarmacGrain;
      ctx.fillRect(0, hy, w, h - hy);
      ctx.globalAlpha = 1;
    }

    // Soft sunset reflection path shimmering straight down the center-right damp tarmac
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 36; i++) {
      const u0 = roadStartU + (1 - roadStartU) * (i / 36);
      const u1 = roadStartU + (1 - roadStartU) * ((i + 1) / 36);
      const y0 = hy + u0 * u0 * (h - hy);
      const y1 = hy + u1 * u1 * (h - hy) + 1.2;
      const c0 = roadCx(u0) + roadHw(u0) * 0.08;
      const sw = roadHw(u0) * (0.42 + 0.08 * Math.sin(i * 1.9 + this.roadPhase * 16));
      const sheen = (1 - u0 * 0.72) * (0.14 + this.bass * 0.11);
      const sg = ctx.createLinearGradient(c0 - sw, y0, c0 + sw, y0);
      sg.addColorStop(0, 'rgba(236, 72, 153, 0)');
      sg.addColorStop(0.50, `rgba(251, 146, 60, ${sheen.toFixed(3)})`);
      sg.addColorStop(1, 'rgba(236, 72, 153, 0)');
      ctx.fillStyle = sg;
      ctx.fillRect(c0 - sw, y0, sw * 2, y1 - y0);
    }
    ctx.globalCompositeOperation = 'source-over';

    // Crisp shoulder fog lines & moving dashed amber California highway lane markers
    for (let i = 0; i < strips; i++) {
      const u0 = roadStartU + (1 - roadStartU) * (i / strips);
      const u1 = roadStartU + (1 - roadStartU) * ((i + 1) / strips);
      const y0 = hy + u0 * u0 * (h - hy);
      const y1 = hy + u1 * u1 * (h - hy) + 1.1;
      const cx0 = roadCx(u0), cx1 = roadCx(u1);
      const hw0 = roadHw(u0), hw1 = roadHw(u1);
      const distAlpha = Math.min(1, Math.max(0, (u0 - roadStartU) * 4.5));

      // Continuous solid white reflective edge fog lines
      ctx.fillStyle = `rgba(226, 232, 240, ${(0.46 * distAlpha).toFixed(3)})`;
      for (const side of [-0.91, 0.91]) {
        const lw0 = Math.max(0.5, hw0 * 0.020), lw1 = Math.max(0.8, hw1 * 0.020);
        ctx.beginPath();
        ctx.moveTo(cx0 + hw0 * side - lw0, y0); ctx.lineTo(cx0 + hw0 * side + lw0, y0);
        ctx.lineTo(cx1 + hw1 * side + lw1, y1); ctx.lineTo(cx1 + hw1 * side - lw1, y1);
        ctx.closePath();
        ctx.fill();
      }

      // Moving dashed amber highway lane dividers
      const zBand = Math.floor((1 / Math.max(0.055, u0) * 1.55) + this.roadPhase * 20);
      if ((zBand & 1) === 0) {
        ctx.fillStyle = `rgba(251, 191, 36, ${(0.76 * distAlpha).toFixed(3)})`;
        for (const lane of [-0.33, 0.33]) {
          const dw0 = Math.max(0.45, u0 * 2.1), dw1 = Math.max(0.75, u1 * 3.1);
          ctx.beginPath();
          ctx.moveTo(cx0 + hw0 * lane - dw0, y0); ctx.lineTo(cx0 + hw0 * lane + dw0, y0);
          ctx.lineTo(cx1 + hw1 * lane + dw1, y1); ctx.lineTo(cx1 + hw1 * lane - dw1, y1);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // Seamless twilight mist feather blending the distant highway tip cleanly into the glowing coastal pass
    const horHaze = ctx.createLinearGradient(0, hy, 0, hy + (h - hy) * 0.14);
    horHaze.addColorStop(0, 'rgba(96, 36, 78, 0.72)');
    horHaze.addColorStop(0.45, 'rgba(148, 56, 98, 0.24)');
    horHaze.addColorStop(1, 'rgba(148, 56, 98, 0)');
    ctx.fillStyle = horHaze;
    ctx.fillRect(0, hy, w, (h - hy) * 0.14);
    ctx.restore();

    // 6. Brushed Galvanized Steel Coastal W-Beam Guardrails along both shoulders
    for (const side of [-1, 1]) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.44)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 2; i <= strips; i++) {
        const u = roadStartU + (1 - roadStartU) * (i / strips);
        const y = hy + u * u * (h - hy) - u * 11;
        const x = roadCx(u) + side * (roadHw(u) * 1.09);
        if (i === 2) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(253, 186, 116, 0.38)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      for (let i = 2; i <= strips; i++) {
        const u = roadStartU + (1 - roadStartU) * (i / strips);
        const y = hy + u * u * (h - hy) - u * 12.2;
        const x = roadCx(u) + side * (roadHw(u) * 1.09);
        if (i === 2) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // 7. Perspective Rushing Procedural Coastal Palms & Architectural Cobra-Head Streetlamps (sorted far -> near)
    const propCount = 6;
    const props = [];
    for (let p = 0; p < propCount; p++) {
      const u = ((p / propCount) + this.roadPhase * 0.90) % 1;
      if (u >= 0.09) props.push({ u, idx: p });
    }
    props.sort((a, b) => a.u - b.u);
    for (const { u, idx } of props) {
      const py = hy + u * u * (h - hy);
      const rc = roadCx(u);
      const hw = roadHw(u);
      const treeH = 38 + u * h * 0.50;

      // Guardrail vertical steel support posts + reflector tabs on ocean-side guardrail
      ctx.strokeStyle = `rgba(28, 36, 52, ${(0.35 + u * 0.58).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.2, u * 3.6);
      for (const side of [-1, 1]) {
        const gx = rc + side * (hw * 1.09);
        ctx.beginPath(); ctx.moveTo(gx, py); ctx.lineTo(gx, py - u * 13); ctx.stroke();
      }
      const refX = rc + hw * 1.09;
      ctx.fillStyle = `rgba(251, 191, 36, ${(0.35 + u * 0.55).toFixed(3)})`;
      ctx.fillRect(refX - Math.max(1, u * 2), py - u * 11.5, Math.max(2, u * 4), Math.max(1.5, u * 3));

      // Procedural California palm rooted solidly on the left coastal bluff
      const palmX = rc - hw * 1.24 - u * 22;
      this._drawCoastalPalmSprite(ctx, null, palmX, py + u * 4, treeH, u, idx, 1);

      // Architectural cantilevered cobra-head streetlamp on alternating intervals (left cliffside shoulder)
      if (idx % 2 === 1) {
        const lx = rc - hw * 1.13;
        const poleH = treeH * 0.64;
        const armX = lx + hw * 0.25;
        const armY = py - poleH;
        this._drawHighwayLightStandard(ctx, lx, py, armX, armY, u, h);
      }
    }

    // 8. Studio-Grade Procedural 1986 Ferrari Testarossa Spider Rear Chase View (multi-plane clearcoat, recessed louvers, quad exhausts, ZERO red tire puddles!)
    const carX = w * 0.50 + Math.sin(this.time * 0.52 - 0.35) * (w * 0.028);
    const carBaseY = h * 0.945;
    const carLean = -curveVel * 0.020;
    const bounce = Math.sin(this.time * 18.0) * (0.65 + this.energy * 1.35);

    const targetW = Math.min(440, Math.max(260, w * 0.32));
    const targetH = targetW * 0.44;

    // Transform-feathered multi-stage ambient occlusion & grounded tire contact shadow on wet asphalt
    ctx.save();
    ctx.translate(carX, carBaseY);
    ctx.save();
    ctx.translate(0, -3);
    ctx.scale(targetW * 0.58, targetH * 0.18);
    const shG = ctx.createRadialGradient(0, 0, 0.08, 0, 0, 1);
    shG.addColorStop(0, 'rgba(2, 2, 7, 0.95)');
    shG.addColorStop(0.62, 'rgba(4, 3, 10, 0.65)');
    shG.addColorStop(1, 'rgba(4, 3, 10, 0)');
    ctx.fillStyle = shG;
    ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // Tight dark rubber contact patches strictly beneath rear Pirelli P7 tires
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(s * targetW * 0.408, -2);
      ctx.scale(targetW * 0.10, targetH * 0.045);
      const cpG = ctx.createRadialGradient(0, 0, 0.1, 0, 0, 1);
      cpG.addColorStop(0, 'rgba(0, 0, 2, 0.95)');
      cpG.addColorStop(1, 'rgba(0, 0, 2, 0)');
      ctx.fillStyle = cpG;
      ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // Subtle neutral slate high-speed asphalt motion streaks beneath center diffuser
    this._drawVehicleUnderbodySpeed(ctx, targetW, targetH, { accentRgb: '155, 168, 196' });

    ctx.translate(0, bounce);
    ctx.rotate(carLean);
    {
      const cw = targetW, ch = targetH;

      // 8a. Deep shadowed wheel-arch inner housings & wide Pirelli P7 315/35ZR17 rear tires
      for (const s of [-1, 1]) {
        const tx = s > 0 ? cw * 0.332 : -cw * 0.484;
        const tw = cw * 0.152;
        // Dark arch recess behind tire
        ctx.fillStyle = '#040509';
        ctx.beginPath();
        ctx.roundRect(tx - 3, -ch * 0.38, tw + 6, ch * 0.32, 8);
        ctx.fill();
        // Rounded rubber barrel with realistic shoulder specular falloff
        const tireG = ctx.createLinearGradient(tx, 0, tx + tw, 0);
        tireG.addColorStop(0.00, '#050609');
        tireG.addColorStop(0.16, '#141720');
        tireG.addColorStop(0.45, '#1e222e');
        tireG.addColorStop(0.76, '#13161f');
        tireG.addColorStop(1.00, '#050609');
        ctx.fillStyle = tireG;
        ctx.beginPath();
        ctx.roundRect(tx, -ch * 0.35, tw, ch * 0.335, [6, 6, 8, 8]);
        ctx.fill();
        // Subtle metallic brake-rotor / inner rim barrel glimpse on inboard edge
        ctx.fillStyle = 'rgba(148, 163, 184, 0.12)';
        ctx.fillRect(s > 0 ? tx + 1 : tx + tw - 4, -ch * 0.28, 3, ch * 0.18);
      }

      // 8b. Iconic 1986 high-mounted single left "Monospecchio" flying mirror on aerodynamic stalk
      ctx.save();
      const mirStalkG = ctx.createLinearGradient(-cw * 0.36, -ch * 0.89, -cw * 0.25, -ch * 0.82);
      mirStalkG.addColorStop(0, '#ef4444');
      mirStalkG.addColorStop(0.6, '#b91c1c');
      mirStalkG.addColorStop(1, '#7f1d1d');
      ctx.fillStyle = mirStalkG;
      ctx.beginPath();
      ctx.moveTo(-cw * 0.250, -ch * 0.862);
      ctx.lineTo(-cw * 0.348, -ch * 0.876);
      ctx.lineTo(-cw * 0.356, -ch * 0.840);
      ctx.lineTo(-cw * 0.260, -ch * 0.826);
      ctx.closePath();
      ctx.fill();
      // Mirror shell with sunset clearcoat catchlight
      const mirG = ctx.createLinearGradient(-cw * 0.415, -ch * 0.905, -cw * 0.415, -ch * 0.830);
      mirG.addColorStop(0, '#fca5a5');
      mirG.addColorStop(0.28, '#dc2626');
      mirG.addColorStop(0.85, '#7f1d1d');
      mirG.addColorStop(1, '#450a0a');
      ctx.fillStyle = mirG;
      ctx.beginPath();
      ctx.roundRect(-cw * 0.418, -ch * 0.902, cw * 0.080, ch * 0.070, 6);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 224, 214, 0.42)';
      ctx.lineWidth = 0.85;
      ctx.stroke();
      // Tinted mirror glass reflecting twilight sky & horizon
      const mgG = ctx.createLinearGradient(0, -ch * 0.892, 0, -ch * 0.842);
      mgG.addColorStop(0, '#312e81');
      mgG.addColorStop(0.5, '#fb923c');
      mgG.addColorStop(1, '#1e1b4b');
      ctx.fillStyle = mgG;
      ctx.beginPath();
      ctx.roundRect(-cw * 0.408, -ch * 0.890, cw * 0.058, ch * 0.044, 3);
      ctx.fill();
      ctx.restore();

      // 8c. Sculpted Spider Wraparound Windshield Frame, Tinted Glass Reflections & Connolly Tan Bucket Seats
      // Satin-black anodized A-pillar & windshield surround
      const frameG = ctx.createLinearGradient(0, -ch * 1.01, 0, -ch * 0.72);
      frameG.addColorStop(0, '#334155');
      frameG.addColorStop(0.3, '#111827');
      frameG.addColorStop(1, '#090d16');
      ctx.fillStyle = frameG;
      ctx.beginPath();
      ctx.moveTo(-cw * 0.288, -ch * 0.72);
      ctx.quadraticCurveTo(-cw * 0.258, -ch * 0.90, -cw * 0.214, -ch * 0.988);
      ctx.quadraticCurveTo(0, -ch * 1.018, cw * 0.214, -ch * 0.988);
      ctx.quadraticCurveTo(cw * 0.258, -ch * 0.90, cw * 0.288, -ch * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(253, 186, 116, 0.42)';
      ctx.lineWidth = 1.35;
      ctx.stroke();

      // Smoked sapphire-bronze curved windshield glass with diagonal sky reflection sweep
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-cw * 0.264, -ch * 0.735);
      ctx.quadraticCurveTo(-cw * 0.236, -ch * 0.885, -cw * 0.198, -ch * 0.962);
      ctx.quadraticCurveTo(0, -ch * 0.988, cw * 0.198, -ch * 0.962);
      ctx.quadraticCurveTo(cw * 0.236, -ch * 0.885, cw * 0.264, -ch * 0.735);
      ctx.closePath();
      const wsG = ctx.createLinearGradient(0, -ch * 0.985, 0, -ch * 0.72);
      wsG.addColorStop(0.00, 'rgba(253, 186, 116, 0.32)');
      wsG.addColorStop(0.28, 'rgba(236, 72, 153, 0.22)');
      wsG.addColorStop(0.58, 'rgba(30, 27, 75, 0.78)');
      wsG.addColorStop(1.00, 'rgba(9, 11, 20, 0.94)');
      ctx.fillStyle = wsG;
      ctx.fill();
      ctx.clip();
      // Diagonal Fresnel sky sheen across windshield
      ctx.fillStyle = 'rgba(255, 240, 224, 0.10)';
      ctx.beginPath();
      ctx.moveTo(-cw * 0.22, -ch * 0.98);
      ctx.lineTo(-cw * 0.04, -ch * 0.98);
      ctx.lineTo(-cw * 0.14, -ch * 0.72);
      ctx.lineTo(-cw * 0.28, -ch * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Center interior rearview mirror & stem
      ctx.fillStyle = '#090d16';
      ctx.fillRect(-1.2, -ch * 0.965, 2.4, ch * 0.032);
      ctx.beginPath();
      ctx.roundRect(-cw * 0.036, -ch * 0.942, cw * 0.072, ch * 0.030, 3);
      ctx.fill();
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.28)';
      ctx.lineWidth = 0.7;
      ctx.stroke();

      // Twin sculpted Connolly Cuoio Tan leather sports seats with bolsters & stitch quilting (NO cartoon stick heads!)
      for (const sx of [-0.118, 0.118]) {
        const bx = sx * cw;
        // Seat outer bolster shell
        const bolG = ctx.createLinearGradient(bx - cw * 0.056, -ch * 0.84, bx + cw * 0.056, -ch * 0.72);
        bolG.addColorStop(0.0, '#c0824c');
        bolG.addColorStop(0.35, '#8f582c');
        bolG.addColorStop(0.8, '#533015');
        bolG.addColorStop(1.0, '#2a1709');
        ctx.fillStyle = bolG;
        ctx.beginPath();
        ctx.moveTo(bx - cw * 0.054, -ch * 0.71);
        ctx.quadraticCurveTo(bx - cw * 0.056, -ch * 0.82, bx - cw * 0.036, -ch * 0.855);
        ctx.quadraticCurveTo(bx, -ch * 0.868, bx + cw * 0.036, -ch * 0.855);
        ctx.quadraticCurveTo(bx + cw * 0.056, -ch * 0.82, bx + cw * 0.054, -ch * 0.71);
        ctx.closePath();
        ctx.fill();
        // Top saddle-leather highlight rim
        ctx.strokeStyle = 'rgba(253, 210, 162, 0.38)';
        ctx.lineWidth = 0.9;
        ctx.stroke();
        // Quilted center headrest inset & horizontal leather ribs
        ctx.fillStyle = 'rgba(42, 22, 8, 0.42)';
        ctx.beginPath();
        ctx.roundRect(bx - cw * 0.028, -ch * 0.835, cw * 0.056, ch * 0.088, 3);
        ctx.fill();
        ctx.strokeStyle = 'rgba(218, 165, 114, 0.22)';
        ctx.lineWidth = 0.7;
        for (let rib = 0; rib < 3; rib++) {
          const ry = -ch * (0.815 - rib * 0.024);
          ctx.beginPath(); ctx.moveTo(bx - cw * 0.024, ry); ctx.lineTo(bx + cw * 0.024, ry); ctx.stroke();
        }
      }

      // Sculpted dark tan-trimmed tonneau deck collar behind the seats
      ctx.fillStyle = '#18111a';
      ctx.beginPath();
      ctx.moveTo(-cw * 0.29, -ch * 0.735);
      ctx.quadraticCurveTo(0, -ch * 0.755, cw * 0.29, -ch * 0.735);
      ctx.lineTo(cw * 0.275, -ch * 0.69);
      ctx.lineTo(-cw * 0.275, -ch * 0.69);
      ctx.closePath();
      ctx.fill();

      // 8d. Sculpted Pininfarina Rosso Corsa Widebody Rear Deck, Flared Haunches & Clearcoat Horizon Reflections
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-cw * 0.498, -ch * 0.415);
      ctx.quadraticCurveTo(-cw * 0.496, -ch * 0.625, -cw * 0.435, -ch * 0.682);
      ctx.quadraticCurveTo(-cw * 0.345, -ch * 0.742, -cw * 0.272, -ch * 0.782);
      ctx.lineTo(cw * 0.272, -ch * 0.782);
      ctx.quadraticCurveTo(cw * 0.345, -ch * 0.742, cw * 0.435, -ch * 0.682);
      ctx.quadraticCurveTo(cw * 0.496, -ch * 0.625, cw * 0.498, -ch * 0.415);
      ctx.quadraticCurveTo(cw * 0.494, -ch * 0.265, cw * 0.470, -ch * 0.205);
      ctx.lineTo(cw * 0.356, -ch * 0.152);
      ctx.lineTo(-cw * 0.356, -ch * 0.152);
      ctx.lineTo(-cw * 0.470, -ch * 0.205);
      ctx.quadraticCurveTo(-cw * 0.494, -ch * 0.265, -cw * 0.498, -ch * 0.415);
      ctx.closePath();

      // Multi-stop Rosso Corsa automotive clearcoat gradient (warm sky crown -> deep crimson body -> dark dusk under-lip)
      const bodyG = ctx.createLinearGradient(0, -ch * 0.79, 0, -ch * 0.14);
      bodyG.addColorStop(0.00, '#ff8a80');
      bodyG.addColorStop(0.10, '#f43f5e');
      bodyG.addColorStop(0.24, '#dc2626');
      bodyG.addColorStop(0.42, '#b91c1c');
      bodyG.addColorStop(0.68, '#881322');
      bodyG.addColorStop(0.88, '#540c16');
      bodyG.addColorStop(1.00, '#2a060c');
      ctx.fillStyle = bodyG;
      ctx.fill();
      ctx.clip();

      // Lateral 3D fender haunch curvature shading (brighter top crown, darker sculpted outer hips)
      const latG = ctx.createLinearGradient(-cw * 0.50, 0, cw * 0.50, 0);
      latG.addColorStop(0.00, 'rgba(18, 4, 12, 0.52)');
      latG.addColorStop(0.14, 'rgba(255, 198, 172, 0.14)');
      latG.addColorStop(0.32, 'rgba(255, 255, 255, 0.04)');
      latG.addColorStop(0.50, 'rgba(255, 224, 200, 0.10)');
      latG.addColorStop(0.68, 'rgba(255, 255, 255, 0.04)');
      latG.addColorStop(0.86, 'rgba(255, 198, 172, 0.14)');
      latG.addColorStop(1.00, 'rgba(18, 4, 12, 0.52)');
      ctx.fillStyle = latG;
      ctx.fillRect(-cw * 0.52, -ch * 0.80, cw * 1.04, ch * 0.68);

      // Recessed black anodized Pininfarina rear engine-deck cooling louver bay on upper decklid
      ctx.fillStyle = '#090910';
      ctx.beginPath();
      ctx.moveTo(-cw * 0.245, -ch * 0.768);
      ctx.lineTo(cw * 0.245, -ch * 0.768);
      ctx.lineTo(cw * 0.280, -ch * 0.692);
      ctx.lineTo(-cw * 0.280, -ch * 0.692);
      ctx.closePath();
      ctx.fill();
      // Individual slatted decklid ventilation ribs
      for (let r = 0; r < 5; r++) {
        const ry = -ch * (0.758 - r * 0.0145);
        const rhw = cw * (0.242 + r * 0.007);
        ctx.fillStyle = '#201e2b';
        ctx.fillRect(-rhw, ry, rhw * 2, ch * 0.0065);
        ctx.fillStyle = 'rgba(253, 186, 116, 0.22)';
        ctx.fillRect(-rhw, ry, rhw * 2, ch * 0.0022);
      }
      // Subtle center divider spine across engine deck
      ctx.fillStyle = '#991b1b';
      ctx.fillRect(-cw * 0.012, -ch * 0.770, cw * 0.024, ch * 0.080);

      // Pininfarina flying-buttress C-pillar shoulder fins sweeping onto rear haunches
      for (const s of [-1, 1]) {
        const finG = ctx.createLinearGradient(s * cw * 0.24, -ch * 0.785, s * cw * 0.44, -ch * 0.67);
        finG.addColorStop(0.0, '#fb7185');
        finG.addColorStop(0.4, '#dc2626');
        finG.addColorStop(1.0, '#6e101c');
        ctx.fillStyle = finG;
        ctx.beginPath();
        ctx.moveTo(s * cw * 0.245, -ch * 0.786);
        ctx.quadraticCurveTo(s * cw * 0.365, -ch * 0.742, s * cw * 0.442, -ch * 0.674);
        ctx.lineTo(s * cw * 0.352, -ch * 0.664);
        ctx.quadraticCurveTo(s * cw * 0.285, -ch * 0.702, s * cw * 0.222, -ch * 0.750);
        ctx.closePath();
        ctx.fill();
        // Crisp sunset specular ridge along buttress top
        ctx.strokeStyle = 'rgba(255, 232, 214, 0.52)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(s * cw * 0.248, -ch * 0.782);
        ctx.quadraticCurveTo(s * cw * 0.362, -ch * 0.738, s * cw * 0.436, -ch * 0.674);
        ctx.stroke();
      }

      // Pininfarina side-strake intake shadow slots carving into the wide rear quarters
      for (const s of [-1, 1]) {
        for (let k = 0; k < 5; k++) {
          const y0 = -ch * (0.728 - k * 0.023);
          const y1 = -ch * (0.672 - k * 0.022);
          ctx.strokeStyle = 'rgba(18, 4, 10, 0.78)';
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.moveTo(s * cw * 0.345, y0);
          ctx.lineTo(s * cw * 0.478, y1);
          ctx.stroke();
          ctx.strokeStyle = 'rgba(255, 200, 178, 0.30)';
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.moveTo(s * cw * 0.345, y0 - 1.4);
          ctx.lineTo(s * cw * 0.478, y1 - 1.4);
          ctx.stroke();
        }
      }

      // Crisp panel shutlines (decklid seam & lower rear bumper seam)
      ctx.strokeStyle = 'rgba(18, 4, 10, 0.62)';
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(-cw * 0.468, -ch * 0.410);
      ctx.lineTo(cw * 0.468, -ch * 0.410);
      ctx.stroke();

      // Razor-crisp sunset horizon clearcoat specular band across upper rear decklip
      const specG = ctx.createLinearGradient(-cw * 0.46, -ch * 0.67, cw * 0.46, -ch * 0.67);
      specG.addColorStop(0.00, 'rgba(255, 214, 180, 0.14)');
      specG.addColorStop(0.24, 'rgba(255, 232, 208, 0.56)');
      specG.addColorStop(0.50, 'rgba(255, 248, 236, 0.86)');
      specG.addColorStop(0.76, 'rgba(255, 232, 208, 0.56)');
      specG.addColorStop(1.00, 'rgba(255, 214, 180, 0.14)');
      ctx.strokeStyle = specG;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-cw * 0.445, -ch * 0.662);
      ctx.quadraticCurveTo(0, -ch * 0.692, cw * 0.445, -ch * 0.662);
      ctx.stroke();
      ctx.restore();

      // 8e. Deep Recessed Full-Width Black Anodized Pininfarina Taillight Grille & Sculpted Louver Slats
      const grX = -cw * 0.460, grY = -ch * 0.614, grW = cw * 0.920, grH = ch * 0.174;
      // Beveled recessed housing well
      ctx.fillStyle = '#07070c';
      ctx.beginPath();
      ctx.roundRect(grX, grY, grW, grH, 3);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 190, 170, 0.22)';
      ctx.lineWidth = 1.0;
      ctx.stroke();

      // Multi-chamber internal optical reflectors glowing behind the louvers (ruby brake, deep crimson tail, amber turn, smoked reverse)
      const glowA = 0.80 + this.bass * 0.20;
      for (const s of [-1, 1]) {
        const rx = s < 0 ? -cw * 0.432 : cw * 0.258;
        const rw = cw * 0.174;
        const tlG = ctx.createLinearGradient(rx, grY, rx + rw, grY);
        tlG.addColorStop(0, `rgba(190, 18, 60, ${(glowA * 0.85).toFixed(3)})`);
        tlG.addColorStop(0.5, `rgba(255, 42, 82, ${glowA.toFixed(3)})`);
        tlG.addColorStop(1, `rgba(225, 29, 72, ${(glowA * 0.90).toFixed(3)})`);
        ctx.fillStyle = tlG;
        ctx.fillRect(rx, grY + grH * 0.10, rw, grH * 0.78);
        // Hot internal brake filament core
        ctx.fillStyle = `rgba(255, 212, 218, ${(0.35 + this.bass * 0.45).toFixed(3)})`;
        ctx.fillRect(rx + rw * 0.24, grY + grH * 0.26, rw * 0.52, grH * 0.44);
        // Smoked amber turn lens block
        const ax = s < 0 ? -cw * 0.256 : cw * 0.208;
        ctx.fillStyle = 'rgba(245, 130, 32, 0.76)';
        ctx.fillRect(ax, grY + grH * 0.10, cw * 0.048, grH * 0.78);
        // Recessed frosted white reverse lens
        const vx = s < 0 ? -cw * 0.206 : cw * 0.174;
        ctx.fillStyle = 'rgba(226, 232, 240, 0.46)';
        ctx.fillRect(vx, grY + grH * 0.10, cw * 0.032, grH * 0.78);
      }

      // 7 razor-sharp 3D-beveled horizontal Pininfarina anodized louver slats spanning full width
      for (let slat = 0; slat < 7; slat++) {
        const sy = grY + grH * (0.04 + slat * 0.146);
        const sh = Math.max(1.4, grH * 0.064);
        ctx.fillStyle = '#0e0c14';
        ctx.fillRect(grX, sy, grW, sh);
        // Subtle metallic sunset catchlight along upper slat bevel
        ctx.fillStyle = 'rgba(255, 200, 180, 0.18)';
        ctx.fillRect(grX + 2, sy, grW - 4, Math.max(0.6, sh * 0.28));
      }

      // Sculpted satin-chrome Prancing Horse (Cavallino) silhouette centered on grille bridge
      ctx.save();
      ctx.translate(0, -ch * 0.527);
      const horseS = ch * 0.048;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
      ctx.beginPath();
      ctx.ellipse(0, 0, horseS * 0.85, horseS * 1.15, 0, 0, Math.PI * 2);
      ctx.fill();
      const chG = ctx.createLinearGradient(0, -horseS, 0, horseS);
      chG.addColorStop(0, '#ffffff');
      chG.addColorStop(0.55, '#cbd5e1');
      chG.addColorStop(1, '#64748b');
      ctx.fillStyle = chG;
      ctx.beginPath();
      ctx.moveTo(-horseS * 0.34, horseS * 0.78);
      ctx.quadraticCurveTo(-horseS * 0.48, horseS * 0.25, -horseS * 0.18, -horseS * 0.18);
      ctx.lineTo(-horseS * 0.38, -horseS * 0.46);
      ctx.lineTo(-horseS * 0.08, -horseS * 0.42);
      ctx.lineTo(horseS * 0.14, -horseS * 0.82);
      ctx.lineTo(horseS * 0.38, -horseS * 0.68);
      ctx.lineTo(horseS * 0.22, -horseS * 0.32);
      ctx.lineTo(horseS * 0.48, -horseS * 0.12);
      ctx.lineTo(horseS * 0.18, horseS * 0.08);
      ctx.lineTo(horseS * 0.42, horseS * 0.72);
      ctx.lineTo(horseS * 0.14, horseS * 0.78);
      ctx.lineTo(0, horseS * 0.32);
      ctx.lineTo(-horseS * 0.12, horseS * 0.78);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Brushed silver 'testarossa' metallic script badge on right lower fascia
      ctx.fillStyle = 'rgba(241, 245, 249, 0.80)';
      ctx.font = `italic 700 ${Math.max(5.5, Math.round(ch * 0.042))}px "Georgia", serif`;
      ctx.textAlign = 'right';
      ctx.fillText('testarossa', cw * 0.432, -ch * 0.415);

      // 8f. Matte Anthracite Lower Diffuser Valance, Aero Strakes, Italian Plate & Quad Stainless Exhausts
      const valG = ctx.createLinearGradient(0, -ch * 0.365, 0, -ch * 0.148);
      valG.addColorStop(0, '#181c26');
      valG.addColorStop(0.5, '#0d1018');
      valG.addColorStop(1, '#06070c');
      ctx.fillStyle = valG;
      ctx.beginPath();
      ctx.roundRect(-cw * 0.365, -ch * 0.365, cw * 0.730, ch * 0.214, 4);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 0.9;
      ctx.stroke();

      // Vertical diffuser strake fins with metallic edge highlights
      for (const sx of [-0.285, -0.145, 0.145, 0.285]) {
        ctx.fillStyle = '#07090f';
        ctx.fillRect(sx * cw - 2.2, -ch * 0.312, 4.4, ch * 0.155);
        ctx.fillStyle = 'rgba(148, 163, 184, 0.24)';
        ctx.fillRect(sx * cw - 0.8, -ch * 0.312, 1.4, ch * 0.155);
      }

      // Recessed Italian plate well (MO·86512) with warm downward overhead plate-lamp wash
      ctx.fillStyle = '#05060a';
      ctx.fillRect(-cw * 0.102, -ch * 0.412, cw * 0.204, ch * 0.098);
      const plLampG = ctx.createLinearGradient(0, -ch * 0.410, 0, -ch * 0.320);
      plLampG.addColorStop(0, 'rgba(255, 244, 214, 0.38)');
      plLampG.addColorStop(1, 'rgba(255, 244, 214, 0)');
      ctx.fillStyle = plLampG;
      ctx.fillRect(-cw * 0.095, -ch * 0.410, cw * 0.190, ch * 0.092);
      ctx.fillStyle = '#e5e7eb';
      ctx.fillRect(-cw * 0.088, -ch * 0.398, cw * 0.176, ch * 0.074);
      ctx.fillStyle = '#1e3a8a';
      ctx.fillRect(-cw * 0.088, -ch * 0.398, cw * 0.024, ch * 0.074);
      ctx.fillStyle = '#0f172a';
      ctx.font = `700 ${Math.max(5, Math.round(ch * 0.043))}px ${MONO_FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('MO·86512', cw * 0.012, -ch * 0.348);

      // Quad beveled double-walled polished stainless exhaust tips inside dark valance cutouts
      for (const ex of [-0.242, -0.188, 0.188, 0.242]) {
        const px = ex * cw, py = -ch * 0.248, er = cw * 0.0215;
        const rimG = ctx.createLinearGradient(px - er, py - er, px + er, py + er);
        rimG.addColorStop(0.0, '#f8fafc');
        rimG.addColorStop(0.45, '#94a3b8');
        rimG.addColorStop(0.80, '#475569');
        rimG.addColorStop(1.0, '#cbd5e1');
        ctx.fillStyle = rimG;
        ctx.beginPath(); ctx.arc(px, py, er, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1e293b';
        ctx.beginPath(); ctx.arc(px, py, er * 0.78, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#040508';
        ctx.beginPath(); ctx.arc(px, py, er * 0.62, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Physics-accurate UPWARD spinning Pirelli P7 rear tire tread motion (100% clean neutral rubber, ZERO red!)
    this._drawVehicleTireMotion(ctx, targetW, targetH, {
      xCenterFrac: 0.408,
      tireWFrac: 0.152,
      tireHFrac: 0.165,
      bottomOffsetFrac: 0.015,
      isSlick: false,
      rimRgb: '175, 185, 206',
      wakeRgb: '175, 186, 204',
    });

    // Live audio-reactive glowing crimson rear louver taillight optics (strictly on taillight housings, ZERO red on/under tires!)
    ctx.globalCompositeOperation = 'lighter';
    const tailY = -targetH * 0.528;
    for (const txFrac of [-0.345, 0.345]) {
      const lx = txFrac * targetW;
      const radX = targetW * (0.110 + this.bass * 0.045);
      const radY = targetH * (0.095 + this.bass * 0.038);
      ctx.save();
      ctx.translate(lx, tailY);
      ctx.scale(radX, radY);
      const lg = ctx.createRadialGradient(0, 0, 0.04, 0, 0, 1);
      lg.addColorStop(0.00, `rgba(255, 232, 236, ${(0.52 + this.bass * 0.38).toFixed(3)})`);
      lg.addColorStop(0.30, `rgba(255, 24, 72, ${(0.46 + this.bass * 0.38).toFixed(3)})`);
      lg.addColorStop(0.68, `rgba(225, 29, 72, ${(0.14 + this.bass * 0.18).toFixed(3)})`);
      lg.addColorStop(1.00, 'rgba(225, 29, 72, 0)');
      ctx.fillStyle = lg;
      ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // Subtle warm incandescent exhaust heat glint inside quad stainless bores on bass peaks
    if (this.bass > 0.36) {
      const exY = -targetH * 0.248;
      const exA = Math.min(0.82, (this.bass - 0.36) * 1.15);
      for (const exFrac of [-0.215, 0.215]) {
        ctx.save();
        ctx.translate(exFrac * targetW, exY);
        ctx.scale(targetW * 0.052, targetH * 0.048);
        const eg = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
        eg.addColorStop(0.0, `rgba(254, 243, 199, ${exA.toFixed(3)})`);
        eg.addColorStop(0.45, `rgba(249, 115, 22, ${(exA * 0.50).toFixed(3)})`);
        eg.addColorStop(1.0, 'rgba(249, 115, 22, 0)');
        ctx.fillStyle = eg;
        ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  _renderAkihabara(ctx, w, h) {
    // Rain-Soaked Neo-Akihabara Night Street Canyon — 4K Tokyo Street Plate, Live Holographic
    // Kanji Neon Lightboxes, Volumetric Mist Halos, Rippled Puddle Reflections & Multi-Depth Rain
    const hy = h * 0.725;
    const swayX = Math.sin(this.time * 0.32) * 10;
    const swayY = Math.cos(this.time * 0.24) * 4;

    // 1. Procedural Rain-Soaked Neo-Akihabara Night Skyscraper Canyon & Wet Reflective Street
    const sky = ctx.createLinearGradient(0, 0, 0, hy);
    sky.addColorStop(0, '#030510');
    sky.addColorStop(0.52, '#0c1229');
    sky.addColorStop(0.84, '#221536');
    sky.addColorStop(1, '#122238');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, hy + 2);

    // Distant city spire silhouettes & glowing haze core
    ctx.fillStyle = '#070b18';
    for (let i = 0; i < 16; i++) {
      const bw = w * (0.045 + ((i * 17) % 5) * 0.012);
      const bx = i * (w / 15) - bw * 0.3 + swayX * 0.15;
      const bh = hy * (0.34 + ((i * 29) % 7) * 0.085);
      ctx.fillRect(bx, hy - bh, bw, bh);
    }

    // Receding flanking tower canyons creating strong central 1-point street perspective
    const drawCanyonWall = (side) => {
      const tiers = 6;
      for (let t = 0; t < tiers; t++) {
        const d = 1 - t / tiers; // 1 = closest foreground, 0.16 = deepest
        const xOuter = side < 0 ? -20 : w + 20;
        const xInner = w * 0.5 + side * (w * (0.10 + d * 0.30)) + swayX * (0.25 + d * 0.75);
        const topY = Math.max(-20, hy - h * (0.34 + d * 0.44)) + swayY * d;
        const botY = hy + d * 28;
        const bCol = t % 2 === 0 ? '#060a14' : '#090e1c';
        ctx.fillStyle = bCol;
        ctx.beginPath();
        ctx.moveTo(xOuter, topY);
        ctx.lineTo(xInner, topY + (1 - d) * 18);
        ctx.lineTo(xInner, botY);
        ctx.lineTo(xOuter, botY);
        ctx.closePath();
        ctx.fill();

        // Neon facade edge strip running vertically down canyon corner
        const accent = (t + (side > 0 ? 1 : 0)) % 3 === 0 ? 'rgba(0, 240, 255, 0.45)' : (t % 2 === 0 ? 'rgba(255, 42, 133, 0.42)' : 'rgba(250, 204, 21, 0.34)');
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.2 + d * 1.4;
        ctx.beginPath();
        ctx.moveTo(xInner, topY + (1 - d) * 18);
        ctx.lineTo(xInner, botY);
        ctx.stroke();

        // Lit office/apartment window rows receding across facade
        const wSpan = Math.abs(xInner - xOuter);
        const cols = 4 + t;
        const rows = 8 + Math.floor(d * 6);
        for (let r = 1; r < rows; r++) {
          const wy = topY + (r / rows) * (botY - topY - 10);
          for (let c = 0; c < cols; c++) {
            const hash = (r * 31 + c * 17 + t * 13 + (side > 0 ? 7 : 0)) % 11;
            if (hash > 5) continue;
            const wf = (c + 0.3) / cols;
            const wx = side < 0 ? xOuter + wf * (xInner - xOuter) : xInner + wf * (xOuter - xInner);
            const ww = Math.max(2, (wSpan / cols) * 0.48);
            const wh = Math.max(2, ((botY - topY) / rows) * 0.36);
            ctx.fillStyle = hash === 0 ? 'rgba(0, 240, 255, 0.62)' : hash === 1 ? 'rgba(255, 42, 133, 0.56)' : hash === 2 ? 'rgba(254, 240, 138, 0.48)' : 'rgba(148, 197, 255, 0.24)';
            ctx.fillRect(wx - ww * 0.5, wy, ww, wh);
          }
        }
      }
    };
    drawCanyonWall(-1);
    drawCanyonWall(1);

    // Overhead Akihabara skybridge truss & sagging Tokyo power cables spanning the canyon
    ctx.fillStyle = '#050811';
    ctx.fillRect(w * 0.24 + swayX * 0.4, h * 0.28 + swayY * 0.4, w * 0.52, 14);
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.30)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(w * 0.24 + swayX * 0.4, h * 0.28 + swayY * 0.4, w * 0.52, 14);
    ctx.strokeStyle = 'rgba(8, 12, 22, 0.78)';
    ctx.lineWidth = 1.1;
    for (let k = 0; k < 4; k++) {
      const cy = h * (0.14 + k * 0.08);
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.quadraticCurveTo(w * 0.5 + swayX * 0.6, cy + 28 + k * 8, w, cy - 6);
      ctx.stroke();
    }

    // Wet mirror-asphalt street canyon floor with lane markings & neon streaks
    const roadG = ctx.createLinearGradient(0, hy, 0, h);
    roadG.addColorStop(0, '#10182b');
    roadG.addColorStop(0.42, '#070a14');
    roadG.addColorStop(1, '#02040a');
    ctx.fillStyle = roadG;
    ctx.fillRect(0, hy, w, h - hy);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.6;
    for (const s of [-0.4, 0, 0.4]) {
      ctx.beginPath();
      ctx.moveTo(w * 0.5 + s * 40 + swayX * 0.3, hy);
      ctx.lineTo(w * 0.5 + s * w * 0.65 + swayX, h);
      ctx.stroke();
    }

    // 2. Subtle Atmospheric Night Contrast Grade & Distant Canyon Volumetric Neon Fog
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const fogG = ctx.createRadialGradient(w * 0.5 + swayX * 0.5, hy * 0.82, 18, w * 0.5, hy * 0.82, w * 0.44);
    fogG.addColorStop(0, `rgba(56, 189, 248, ${(0.12 + this.mid * 0.16).toFixed(3)})`);
    fogG.addColorStop(0.45, `rgba(236, 72, 153, ${(0.08 + this.bass * 0.14).toFixed(3)})`);
    fogG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = fogG;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // 3. Perspective-Aligned Cantilevered Vertical Holographic Neon Lightboxes along Canyon Facades
    const signs = [
      { side: -1, depth: 0.92, glyphs: '電脳', hex: '#00f0ff', rgb: '0, 240, 255', band: 3 },
      { side:  1, depth: 0.88, glyphs: '音響', hex: '#ff2a85', rgb: '255, 42, 133', band: 7 },
      { side: -1, depth: 0.68, glyphs: '秋葉', hex: '#facc15', rgb: '250, 204, 21', band: 12 },
      { side:  1, depth: 0.64, glyphs: '光波', hex: '#38bdf8', rgb: '56, 189, 248', band: 16 },
      { side: -1, depth: 0.46, glyphs: '電子', hex: '#c084fc', rgb: '192, 132, 252', band: 21 },
      { side:  1, depth: 0.42, glyphs: '放送', hex: '#fb7185', rgb: '251, 113, 133', band: 26 },
    ];

    for (const s of signs) {
      const val = this.bands[s.band];
      const sx = w * 0.5 + s.side * (w * (0.11 + s.depth * 0.25)) + swayX * (0.4 + s.depth * 0.5);
      const sw = Math.max(16, 14 + s.depth * 24);
      const sh = Math.max(46, 44 + s.depth * 116);
      const sy = hy - sh - (h * (0.04 + s.depth * 0.14));

      // Volumetric rain-mist halo bleeding around neon tube sign
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const glow = ctx.createRadialGradient(sx, sy + sh * 0.5, 2, sx, sy + sh * 0.5, sh * (0.75 + val * 0.45));
      glow.addColorStop(0, `rgba(${s.rgb}, ${(0.24 + val * 0.36).toFixed(3)})`);
      glow.addColorStop(0.5, `rgba(${s.rgb}, ${(0.08 + val * 0.14).toFixed(3)})`);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(sx, sy + sh * 0.5, sh * (0.75 + val * 0.45), 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      // Frosted acrylic backlit sign housing + illuminated neon tube frame
      ctx.fillStyle = `rgba(6, 10, 20, ${(0.72 - val * 0.14).toFixed(3)})`;
      ctx.beginPath(); ctx.roundRect(sx - sw * 0.5, sy, sw, sh, 3); ctx.fill();
      ctx.strokeStyle = s.hex;
      ctx.lineWidth = Math.max(1.2, 1.0 + s.depth * 1.4);
      ctx.stroke();

      // Vertical Kanji neon lettering + live miniature equalizer VU strip along inner border
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.76 + val * 0.24).toFixed(3)})`;
      ctx.font = `700 ${Math.round(sw * 0.56)}px "Noto Sans JP", "Yu Gothic", sans-serif`;
      ctx.textAlign = 'center';
      for (let g = 0; g < s.glyphs.length; g++) {
        ctx.fillText(s.glyphs[g], sx, sy + sh * (0.38 + g * 0.36));
      }

      // Live vertical audio-reactive wet-asphalt puddle reflection streaked down the street below sign
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const refTop = hy + 6;
      const refLen = (h - hy - 8) * (0.45 + s.depth * 0.50);
      for (let r = 0; r < 14; r++) {
        const ru = r / 14;
        const ry = refTop + Math.pow(ru, 1.25) * refLen;
        const rip = Math.sin(this.time * 4.2 + r * 1.4 + s.band) * (3 + ru * 14);
        const rw = sw * (0.85 + ru * 1.35);
        ctx.fillStyle = `rgba(${s.rgb}, ${((1 - ru * 0.72) * (0.14 + val * 0.26)).toFixed(3)})`;
        ctx.fillRect(sx - rw * 0.5 + rip, ry, rw, Math.max(1.8, 1.8 + ru * 3.2));
      }
      ctx.restore();
    }

    // 4. Subtle Center-Street Audio Spectrum Light-Bar Reflected Across Wet Asphalt Vanishing Line
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const eqW = w * 0.36;
    const eqX0 = w * 0.5 - eqW * 0.5 + swayX * 0.35;
    for (let i = 0; i < 24; i++) {
      const v = this.bands[i];
      const bx = eqX0 + (i / 24) * eqW;
      const bh = 6 + v * (h - hy) * 0.52;
      const rgb = i % 3 === 0 ? '0, 240, 255' : i % 3 === 1 ? '255, 42, 133' : '250, 204, 21';
      const rg = ctx.createLinearGradient(bx, hy + 2, bx, hy + 2 + bh);
      rg.addColorStop(0, `rgba(${rgb}, ${(0.22 + v * 0.38).toFixed(3)})`);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(bx, hy + 2, Math.max(3, eqW / 28), bh);
    }
    ctx.restore();

    // 5. Multi-Depth Cinema Diagonal Rain Streaks catching neon light + wet asphalt splash rings
    for (let layer = 0; layer < 2; layer++) {
      const count = layer === 0 ? 55 : 42;
      ctx.lineWidth = layer === 0 ? 0.85 : 1.35;
      for (let r = 0; r < count; r++) {
        const speed = layer === 0 ? 440 : 720;
        const len = layer === 0 ? 14 : 26;
        const rx = ((r * 137 + this.time * (layer === 0 ? 95 : 165)) % (w + 80)) - 40;
        const ry = ((r * 97 + this.time * (speed + this.energy * 160)) % h);
        const tinted = r % 5 === 0 ? 'rgba(103, 232, 249, 0.34)'
          : r % 7 === 0 ? 'rgba(244, 114, 182, 0.28)'
          : `rgba(219, 234, 254, ${layer === 0 ? '0.20' : '0.32'})`;
        ctx.strokeStyle = tinted;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - (layer === 0 ? 3.2 : 6.2), ry + len);
        ctx.stroke();
      }
    }
  }

  _renderTron(ctx, w, h) {
    // TRON: Legacy Obsidian Mirror Grid — IMAX Dark Monolith Horizon Plate, Specular Wet-Glass Floor,
    // Volumetric Sculpted Recognizer + Dual Aerodynamic Light Cycles & Refracted Plasma Jet-Walls
    const hy = h * 0.50;
    const vpX = w * 0.5 + Math.sin(this.time * 0.35) * (w * 0.025);

    // 1. Procedural TRON: Legacy Obsidian Glass Mountain Range, Stepped End-of-Line Citadel & Wet Mirror Plain
    const par = -(vpX - w * 0.5) * 0.65;
    const sky = ctx.createLinearGradient(0, 0, 0, hy);
    sky.addColorStop(0, '#01030a');
    sky.addColorStop(0.52, '#041224');
    sky.addColorStop(0.86, '#0a2946');
    sky.addColorStop(1, '#145175');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, hy + 2);

    // Subtle atmospheric high-altitude grid clouds / cyan aurora veil
    ctx.save();
    const cldG = ctx.createLinearGradient(0, hy * 0.15, 0, hy);
    cldG.addColorStop(0, 'rgba(14, 165, 233, 0)');
    cldG.addColorStop(0.7, 'rgba(56, 189, 248, 0.08)');
    cldG.addColorStop(1, 'rgba(103, 232, 249, 0.22)');
    ctx.fillStyle = cldG;
    ctx.fillRect(0, hy * 0.15, w, hy * 0.85);
    ctx.restore();

    const drawObsidianHorizon = (scaleY, alpha) => {
      ctx.save();
      ctx.translate(par, hy);
      ctx.scale(1, scaleY);
      ctx.globalAlpha = alpha;

      // Far crystalline basalt monolith peaks
      const peaks = [
        { x: -0.04, w: 0.14, h: 0.26 },
        { x:  0.09, w: 0.16, h: 0.38 },
        { x:  0.22, w: 0.14, h: 0.24 },
        { x:  0.34, w: 0.12, h: 0.17 },
        { x:  0.66, w: 0.13, h: 0.18 },
        { x:  0.76, w: 0.16, h: 0.34 },
        { x:  0.89, w: 0.17, h: 0.44 },
        { x:  1.02, w: 0.14, h: 0.28 },
      ];
      for (const pk of peaks) {
        const px = pk.x * w;
        const pw = pk.w * w;
        const ph = pk.h * hy * 1.15;
        ctx.fillStyle = '#030812';
        ctx.beginPath();
        ctx.moveTo(px - pw * 0.55, 2);
        ctx.lineTo(px - pw * 0.18, -ph * 0.65);
        ctx.lineTo(px, -ph);
        ctx.lineTo(px + pw * 0.26, -ph * 0.58);
        ctx.lineTo(px + pw * 0.55, 2);
        ctx.closePath();
        ctx.fill();
        // Faceted cyan obsidian glass reflection face
        ctx.fillStyle = 'rgba(14, 165, 233, 0.14)';
        ctx.beginPath();
        ctx.moveTo(px, -ph);
        ctx.lineTo(px + pw * 0.26, -ph * 0.58);
        ctx.lineTo(px + pw * 0.08, 2);
        ctx.closePath();
        ctx.fill();
        // Thin glowing ice-cyan crest edge
        ctx.strokeStyle = 'rgba(103, 232, 249, 0.38)';
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.moveTo(px - pw * 0.55, 2);
        ctx.lineTo(px - pw * 0.18, -ph * 0.65);
        ctx.lineTo(px, -ph);
        ctx.lineTo(px + pw * 0.26, -ph * 0.58);
        ctx.stroke();
      }

      // Towering stepped End-of-Line Citadel monoliths flanking the vanishing point
      const towers = [
        { ox: -0.09, tw: 0.042, th: 0.44 },
        { ox: -0.042, tw: 0.036, th: 0.64 },
        { ox:  0.00, tw: 0.052, th: 0.88 }, // central spire
        { ox:  0.045, tw: 0.034, th: 0.56 },
        { ox:  0.092, tw: 0.040, th: 0.40 },
      ];
      for (const tw of towers) {
        const tx = w * 0.5 + tw.ox * w;
        const bw = tw.tw * w;
        const bh = tw.th * hy;
        ctx.fillStyle = '#02060e';
        ctx.fillRect(tx - bw * 0.5, -bh, bw, bh + 2);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.52)';
        ctx.lineWidth = 1.1;
        ctx.strokeRect(tx - bw * 0.5, -bh, bw, bh);
        // Vertical glowing architectural circuit channels
        ctx.strokeStyle = 'rgba(165, 243, 252, 0.62)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(tx, -bh + 8);
        ctx.lineTo(tx, -4);
        ctx.stroke();
        // Horizontal band accents
        ctx.fillStyle = 'rgba(56, 189, 248, 0.55)';
        ctx.fillRect(tx - bw * 0.42, -bh * 0.72, bw * 0.84, 2);
        ctx.fillRect(tx - bw * 0.42, -bh * 0.42, bw * 0.84, 2);
      }
      ctx.restore();
    };

    // Wet obsidian mirror floor base & reflected citadel silhouette
    const floorG = ctx.createLinearGradient(0, hy, 0, h);
    floorG.addColorStop(0, '#07223a');
    floorG.addColorStop(0.25, '#030e1c');
    floorG.addColorStop(1, '#010308');
    ctx.fillStyle = floorG;
    ctx.fillRect(0, hy, w, h - hy);

    ctx.save();
    ctx.beginPath(); ctx.rect(0, hy, w, h - hy); ctx.clip();
    drawObsidianHorizon(-0.85, 0.34);
    ctx.restore();

    drawObsidianHorizon(1, 0.98);

    // 2. Glacial-Cyan Horizon Atmospheric Backlight Pulse & Citadel Storm Flash
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const hBloom = ctx.createRadialGradient(vpX, hy, 10, vpX, hy, w * (0.48 + this.bass * 0.12));
    hBloom.addColorStop(0, `rgba(103, 232, 249, ${(0.24 + this.bass * 0.28).toFixed(3)})`);
    hBloom.addColorStop(0.42, `rgba(14, 165, 233, ${(0.10 + this.mid * 0.14).toFixed(3)})`);
    hBloom.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = hBloom;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // 3. Precision Anti-Aliased Volumetric Perspective Circuit Grid over the Wet Obsidian Mirror Plain
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, hy, w, h - hy);
    ctx.clip();
    ctx.globalCompositeOperation = 'lighter';

    // Longitudinal laser floor rails converging cleanly to vanishing point
    for (let i = -14; i <= 14; i++) {
      const topX = vpX + i * 16;
      const botX = vpX + i * 215;
      const isCenter = Math.abs(i) <= 2;
      const g = ctx.createLinearGradient(topX, hy, botX, h);
      g.addColorStop(0, 'rgba(0, 240, 255, 0)');
      g.addColorStop(0.18, `rgba(56, 189, 248, ${(isCenter ? 0.34 : 0.18).toFixed(3)})`);
      g.addColorStop(1, `rgba(0, 240, 255, ${(isCenter ? 0.62 : 0.36 + this.energy * 0.18).toFixed(3)})`);
      ctx.strokeStyle = g;
      ctx.lineWidth = isCenter ? 1.5 : 1.05;
      ctx.beginPath();
      ctx.moveTo(topX, hy); ctx.lineTo(botX, h);
      ctx.stroke();
    }

    // Transverse rushing horizon-receding grid pulses driven by roadPhase & audio bands
    for (let z = 0; z < 16; z++) {
      const u = ((z / 16) + this.roadPhase * 0.82) % 1;
      const y = hy + Math.pow(u, 2.05) * (h - hy);
      const b = this.bands[(z * 2) % 32];
      ctx.strokeStyle = `rgba(0, 240, 255, ${(u * (0.14 + b * 0.44)).toFixed(3)})`;
      ctx.lineWidth = 0.8 + u * 1.4;
      ctx.beginPath();
      ctx.moveTo(0, y); ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.restore();

    // 4. Sculpted Multi-Faceted Obsidian TRON Recognizer Hovering Above Citadel + Mirror Reflection
    const recY = hy - h * 0.20 + Math.sin(this.time * 0.85) * 9;
    const recW = Math.min(210, w * 0.165);
    const recH = recW * 0.66;
    const drawRecognizer = (centerY, flipY, alphaMul) => {
      ctx.save();
      ctx.translate(vpX, centerY);
      if (flipY) ctx.scale(1, -0.68);
      ctx.globalAlpha = alphaMul;

      // Sculpted multi-bevel obsidian Recognizer outer chassis with recessed under-arch & armored shoulders
      const hullG = ctx.createLinearGradient(-recW * 0.5, -recH * 0.52, recW * 0.5, recH * 0.5);
      hullG.addColorStop(0, '#1e2c42');
      hullG.addColorStop(0.32, '#0c1322');
      hullG.addColorStop(0.70, '#050811');
      hullG.addColorStop(1, '#02040a');
      ctx.fillStyle = hullG;
      ctx.beginPath();
      ctx.moveTo(-recW * 0.50, recH * 0.48);
      ctx.lineTo(-recW * 0.48, -recH * 0.22);
      ctx.lineTo(-recW * 0.42, -recH * 0.42);
      ctx.lineTo(-recW * 0.28, -recH * 0.52);
      ctx.lineTo(recW * 0.28, -recH * 0.52);
      ctx.lineTo(recW * 0.42, -recH * 0.42);
      ctx.lineTo(recW * 0.48, -recH * 0.22);
      ctx.lineTo(recW * 0.50, recH * 0.48);
      ctx.lineTo(recW * 0.32, recH * 0.48);
      ctx.lineTo(recW * 0.27, recH * 0.36);
      ctx.lineTo(recW * 0.24, -recH * 0.06);
      ctx.lineTo(recW * 0.16, -recH * 0.14);
      ctx.lineTo(-recW * 0.16, -recH * 0.14);
      ctx.lineTo(-recW * 0.24, -recH * 0.06);
      ctx.lineTo(-recW * 0.27, recH * 0.36);
      ctx.lineTo(-recW * 0.32, recH * 0.48);
      ctx.closePath();
      ctx.fill();

      // Inner chamfered titanium armor plates & recessed shadow bays
      ctx.fillStyle = 'rgba(30, 58, 88, 0.36)';
      ctx.beginPath();
      ctx.moveTo(-recW * 0.36, -recH * 0.46);
      ctx.lineTo(recW * 0.36, -recH * 0.46);
      ctx.lineTo(recW * 0.26, -recH * 0.38);
      ctx.lineTo(-recW * 0.26, -recH * 0.38);
      ctx.closePath();
      ctx.fill();

      // Storm-sky specular edge highlight along top & outer bevels
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.78)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Recessed leg armor ribs & glowing cyan vertical circuit seams
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
      ctx.lineWidth = 1.1;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * recW * 0.39, recH * 0.42);
        ctx.lineTo(s * recW * 0.36, -recH * 0.26);
        ctx.lineTo(s * recW * 0.24, -recH * 0.38);
        ctx.stroke();
        // Horizontal power conduit slits along lower pylon armor
        ctx.fillStyle = 'rgba(56, 189, 248, 0.55)';
        for (let k = 0; k < 3; k++) {
          ctx.fillRect(s * recW * 0.37 - 4, recH * (0.04 + k * 0.11), 8, 1.8);
        }
      }

      // Glowing amber-red central cockpit scanner visor + wide optical bloom
      ctx.globalCompositeOperation = 'lighter';
      const vGlow = ctx.createRadialGradient(0, -recH * 0.28, 2, 0, -recH * 0.28, recW * 0.34);
      vGlow.addColorStop(0, `rgba(255, 237, 213, ${(0.85 + this.bass * 0.15).toFixed(2)})`);
      vGlow.addColorStop(0.32, `rgba(249, 115, 22, ${(0.58 + this.bass * 0.35).toFixed(2)})`);
      vGlow.addColorStop(1, 'rgba(249, 115, 22, 0)');
      ctx.fillStyle = vGlow;
      ctx.fillRect(-recW * 0.36, -recH * 0.44, recW * 0.72, recH * 0.32);
      ctx.fillStyle = '#fff7ed';
      ctx.fillRect(-recW * 0.22, -recH * 0.30, recW * 0.44, 3.2 + this.bass * 2.2);

      // Antigrav blue thruster pads beneath twin pylons
      for (const leg of [-0.40, 0.40]) {
        const tg = ctx.createRadialGradient(leg * recW, recH * 0.48, 1, leg * recW, recH * 0.48, 26 + this.mid * 16);
        tg.addColorStop(0, 'rgba(224, 242, 254, 0.92)');
        tg.addColorStop(0.38, 'rgba(14, 165, 233, 0.42)');
        tg.addColorStop(1, 'rgba(14, 165, 233, 0)');
        ctx.fillStyle = tg;
        ctx.beginPath(); ctx.arc(leg * recW, recH * 0.48, 26 + this.mid * 16, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    };
    drawRecognizer(hy + (hy - recY) * 0.72, true, 0.24);
    drawRecognizer(recY, false, 0.96);

    // 5. Dual Aerodynamic TRON: Legacy Light Cycles with Hubless Glowing Wheels & Refracted Glass Jet-Walls
    const drawLightCycle = (side, hex, rgb, phaseOff) => {
      const swerve = Math.sin(this.time * 0.95 + phaseOff) * (w * 0.075);
      const startX = vpX + side * 38 + swerve * 0.22;
      const startY = hy + 10;
      const endX = vpX + side * (w * 0.245) + swerve;
      const endY = h * 0.84;
      const hStart = 10;
      const hEnd = 52 + this.bass * 24;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Obsidian mirror floor reflection directly beneath the plasma jet-wall
      const refG = ctx.createLinearGradient(0, endY, 0, endY + hEnd * 0.85);
      refG.addColorStop(0, `rgba(${rgb}, 0.34)`);
      refG.addColorStop(0.55, `rgba(${rgb}, 0.10)`);
      refG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = refG;
      ctx.beginPath();
      ctx.moveTo(startX, startY); ctx.lineTo(endX, endY);
      ctx.lineTo(endX, endY + hEnd * 0.72); ctx.lineTo(startX, startY + hStart * 0.65);
      ctx.closePath();
      ctx.fill();

      // Translucent refractive glass-plasma ribbon wall
      const wallG = ctx.createLinearGradient(startX, startY, endX, endY);
      wallG.addColorStop(0, `rgba(${rgb}, 0.08)`);
      wallG.addColorStop(0.45, `rgba(${rgb}, 0.34)`);
      wallG.addColorStop(1, `rgba(${rgb}, 0.64)`);
      ctx.fillStyle = wallG;
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(endX, endY);
      ctx.lineTo(endX, endY - hEnd);
      ctx.lineTo(startX, startY - hStart);
      ctx.closePath();
      ctx.fill();

      // Internal vertical refractive scan-ribs along jet-wall driven by audio bands
      ctx.strokeStyle = `rgba(255, 255, 255, 0.24)`;
      ctx.lineWidth = 1.0;
      for (let r = 1; r <= 12; r++) {
        const t = r / 13;
        const rx = startX + (endX - startX) * t;
        const ry = startY + (endY - startY) * t;
        const rh = hStart + (hEnd - hStart) * t;
        ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx, ry - rh); ctx.stroke();
      }

      // Incandescent top & bottom plasma border rails
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(startX, startY - hStart); ctx.lineTo(endX, endY - hEnd); ctx.stroke();
      ctx.strokeStyle = hex;
      ctx.lineWidth = 2.0;
      ctx.beginPath(); ctx.moveTo(startX, startY); ctx.lineTo(endX, endY); ctx.stroke();

      // Sculpted Aerodynamic Light-Cycle Cowl + Twin Hubless Glowing Ring Wheels
      ctx.globalCompositeOperation = 'source-over';
      ctx.translate(endX + side * 12, endY - 14);
      ctx.rotate(side * -0.11);

      // Dark obsidian glossy aerodynamic body fairing
      const bodyG = ctx.createLinearGradient(0, -18, 0, 14);
      bodyG.addColorStop(0, '#1e293b');
      bodyG.addColorStop(0.5, '#090d18');
      bodyG.addColorStop(1, '#02040a');
      ctx.fillStyle = bodyG;
      ctx.beginPath();
      ctx.moveTo(-34, 10);
      ctx.quadraticCurveTo(-28, -16, -2, -18);
      ctx.quadraticCurveTo(26, -18, 38, 4);
      ctx.lineTo(32, 13);
      ctx.lineTo(-32, 13);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = hex;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Twin hubless glowing neon wheels with rapidly spinning plasma stator arcs & tangential floor sparks
      ctx.globalCompositeOperation = 'lighter';
      const spinAng = this.tirePhase * 0.62 * (side < 0 ? 1 : -1);
      for (const wx of [-22, 22]) {
        ctx.strokeStyle = hex;
        ctx.lineWidth = 3.2;
        ctx.beginPath(); ctx.arc(wx, 5, 11, 0, Math.PI * 2); ctx.stroke();

        // Rotating segmented plasma stator arcs inside the hubless rim proving high-speed wheel rotation
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        for (let seg = 0; seg < 4; seg++) {
          const a0 = spinAng + seg * (Math.PI * 0.5);
          ctx.beginPath();
          ctx.arc(wx, 5, 8.6, a0, a0 + 0.62);
          ctx.stroke();
        }
        const wg = ctx.createRadialGradient(wx, 5, 2, wx, 5, 22 + this.bass * 12);
        wg.addColorStop(0, `rgba(${rgb}, 0.55)`);
        wg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = wg;
        ctx.beginPath(); ctx.arc(wx, 5, 22 + this.bass * 12, 0, Math.PI * 2); ctx.fill();
      }
      // Tangential friction spark streaks ejecting off rear hubless tire contact patch
      for (let sp = 0; sp < 4; sp++) {
        const spP = ((this.tirePhase * 0.16 + sp * 0.25) % 1);
        const sx0 = -22 - spP * 26;
        const sy0 = 15 - spP * 9;
        ctx.strokeStyle = `rgba(${rgb}, ${(Math.sin(spP * Math.PI) * 0.85).toFixed(3)})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(sx0, sy0);
        ctx.lineTo(sx0 - 10, sy0 - 3);
        ctx.stroke();
      }
      ctx.restore();
    };
    // Concentric antigrav downwash ripples on the wet mirror floor directly beneath Recognizer pylons
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let rp = 0; rp < 3; rp++) {
      const ph = ((this.time * 0.75 + rp / 3) % 1);
      const ry = hy + 18 + ph * 22;
      ctx.strokeStyle = `rgba(56, 189, 248, ${((1 - ph) * (0.28 + this.bass * 0.24)).toFixed(3)})`;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.ellipse(vpX, ry, recW * (0.35 + ph * 0.65), 4 + ph * 10, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    drawLightCycle(-1, '#00f0ff', '0, 240, 255', 0);
    drawLightCycle(1, '#fb923c', '251, 146, 60', 1.8);
  }

  _renderDaytona(ctx, w, h) {
    // 1994 Daytona Superspeedway — Golden-Hour 4K Speedway Panorama Plate, Motion-Blurred Banked Asphalt,
    // Steel Truss LED Scoring Gantry & Alpha-Keyed Photorealistic Stock Car with Exhaust Flame Pops
    const hy = h * 0.56;
    const bankCurve = Math.sin(this.time * 0.62) * (w * 0.085);
    const bankRoll = Math.cos(this.time * 0.62) * 0.032;

    // 1. Procedural Golden-Hour Daytona Superspeedway Panorama (cobalt-to-amber sky, cumulus clouds, grandstands, floodlights, banked asphalt)
    const par = -bankCurve * 0.22;
    const sky = ctx.createLinearGradient(0, 0, 0, hy);
    sky.addColorStop(0, '#092448');
    sky.addColorStop(0.36, '#1a528a');
    sky.addColorStop(0.68, '#d9773a');
    sky.addColorStop(0.90, '#f5a94c');
    sky.addColorStop(1, '#fde68a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, hy + 4);

    // Volumetric golden-hour cumulus clouds in properly transform-scaled local space
    ctx.save();
    for (let c = 0; c < 7; c++) {
      const cx = ((c * 0.17 + this.time * 0.005) % 1.25 - 0.12) * w + par * 0.25;
      const cy = hy * (0.20 + (c % 3) * 0.16);
      const cw = w * (0.11 + (c % 3) * 0.045);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(cw * 1.25, cw * 0.34);
      const cg = ctx.createRadialGradient(0, -0.22, 0.05, 0, 0, 1);
      cg.addColorStop(0.00, 'rgba(255, 248, 224, 0.68)');
      cg.addColorStop(0.42, 'rgba(253, 186, 116, 0.32)');
      cg.addColorStop(0.78, 'rgba(217, 119, 58, 0.08)');
      cg.addColorStop(1.00, 'rgba(217, 119, 58, 0)');
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // Tiered Daytona concrete superspeedway grandstands sweeping behind outer catch fence
    const standTop = hy - h * 0.14;
    const standG = ctx.createLinearGradient(0, standTop, 0, hy);
    standG.addColorStop(0, '#1e293b');
    standG.addColorStop(0.35, '#0f172a');
    standG.addColorStop(1, '#090e1a');
    ctx.fillStyle = standG;
    ctx.beginPath();
    ctx.moveTo(0, hy);
    ctx.lineTo(0, standTop - 6);
    ctx.quadraticCurveTo(w * 0.5 + par * 0.4, standTop + 18, w, standTop - 10);
    ctx.lineTo(w, hy);
    ctx.closePath();
    ctx.fill();

    // Subtle grandstand seating deck tiers & camera-flash crowd glints
    ctx.strokeStyle = 'rgba(253, 210, 140, 0.16)';
    ctx.lineWidth = 1.0;
    for (let tier = 1; tier <= 5; tier++) {
      const ty = standTop + (hy - standTop) * (tier / 6);
      ctx.beginPath();
      ctx.moveTo(0, ty);
      ctx.quadraticCurveTo(w * 0.5 + par * 0.4, ty + 14, w, ty - 4);
      ctx.stroke();
    }
    for (let sp = 0; sp < 48; sp++) {
      const sx = ((sp * 79.3) % 100) / 100 * w;
      const sy = standTop + 10 + ((sp * 43) % 38);
      const twinkle = 0.25 + 0.75 * Math.pow(Math.max(0, Math.sin(this.time * 2.8 + sp * 3.1)), 6);
      ctx.fillStyle = `rgba(255, 240, 198, ${(0.18 + twinkle * 0.45).toFixed(3)})`;
      ctx.fillRect(sx, sy, 2, 2);
    }

    // Towering Daytona Stadium Musco Floodlight Pylons & warm glowing bulb banks
    for (const fx of [0.10, 0.29, 0.71, 0.90]) {
      const tx = w * fx + par * 0.45;
      const baseT = standTop + 8;
      const topT = hy - h * 0.31;
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(tx, baseT); ctx.lineTo(tx, topT); ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(tx - 18, topT - 12, 36, 15);
      ctx.fillStyle = '#fffbeb';
      for (let b = 0; b < 5; b++) {
        ctx.fillRect(tx - 15 + b * 6.5, topT - 9, 4, 8);
      }
      const flG = ctx.createRadialGradient(tx, topT - 5, 2, tx, topT - 5, 62);
      flG.addColorStop(0, 'rgba(255, 244, 214, 0.42)');
      flG.addColorStop(1, 'rgba(253, 186, 116, 0)');
      ctx.fillStyle = flG;
      ctx.beginPath(); ctx.arc(tx, topT - 5, 62, 0, Math.PI * 2); ctx.fill();
    }

    // White concrete SAFER outer barrier & chain-link catch fence posts along horizon
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, hy - 14, w, 14);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(0, hy - 14, w, 3);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 26) {
      ctx.beginPath(); ctx.moveTo(x + (par % 26), hy - 14); ctx.lineTo(x + (par % 26), hy - 34); ctx.stroke();
    }

    // Dark weathered banked Daytona tri-oval asphalt tarmac & subtle grassy infield shoulder left
    const tarmacG = ctx.createLinearGradient(0, hy, 0, h);
    tarmacG.addColorStop(0, '#3e424c');
    tarmacG.addColorStop(0.28, '#262930');
    tarmacG.addColorStop(0.75, '#17191f');
    tarmacG.addColorStop(1, '#0e1015');
    ctx.fillStyle = tarmacG;
    ctx.fillRect(0, hy, w, h - hy);

    // Emerald infield turf wedge flanking inside apron bottom-left
    const infieldG = ctx.createLinearGradient(0, hy, w * 0.25, h);
    infieldG.addColorStop(0, '#1e3a1e');
    infieldG.addColorStop(1, '#0e1c0f');
    ctx.fillStyle = infieldG;
    ctx.beginPath();
    ctx.moveTo(0, hy);
    ctx.lineTo(w * 0.36 + bankCurve, hy);
    ctx.lineTo(-w * 0.14, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    // 2. Clean High-Speed Banked Track Motion Accents (preserves photographic 4K banked asphalt cleanly)
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, hy, w, h - hy);
    ctx.clip();

    // Subtle atmospheric dusk depth vignette near lower foreground (no opaque grey overlay hiding real asphalt)
    const trackShade = ctx.createLinearGradient(0, hy, 0, h);
    trackShade.addColorStop(0, 'rgba(14, 18, 26, 0)');
    trackShade.addColorStop(0.65, 'rgba(10, 14, 22, 0.16)');
    trackShade.addColorStop(1, 'rgba(6, 9, 15, 0.48)');
    ctx.fillStyle = trackShade;
    ctx.fillRect(0, hy, w, h - hy);

    // Perspective NASCAR double-yellow apron line & fast-moving lane markers fading organically into golden horizon mist
    const strips = 44;
    const trkCx = (u) => w * 0.5 + bankCurve * Math.pow(1 - u, 2.0);
    const trkHw = (u) => w * (0.14 + u * 0.44);
    for (let i = 2; i < strips; i++) {
      const u0 = i / strips, u1 = (i + 1) / strips;
      const y0 = hy + u0 * u0 * (h - hy);
      const y1 = hy + u1 * u1 * (h - hy) + 1.2;
      const cx0 = trkCx(u0), cx1 = trkCx(u1);
      const hw0 = trkHw(u0), hw1 = trkHw(u1);
      const fadeIn = Math.min(1, Math.pow(u0, 1.35) * 3.2);
      const seg = Math.floor((1 / Math.max(0.055, u0) * 1.65) + this.roadPhase * 26);
      const alt = (seg & 1) === 0;

      // Authentic NASCAR Double-Yellow Apron Boundary Line on left inside lane
      ctx.fillStyle = `rgba(250, 204, 21, ${(0.72 * fadeIn).toFixed(3)})`;
      for (const offset of [-0.74, -0.71]) {
        const lw0 = Math.max(0.6, hw0 * 0.010), lw1 = Math.max(0.9, hw1 * 0.010);
        ctx.beginPath();
        ctx.moveTo(cx0 + hw0 * offset - lw0, y0); ctx.lineTo(cx0 + hw0 * offset + lw0, y0);
        ctx.lineTo(cx1 + hw1 * offset + lw1, y1); ctx.lineTo(cx1 + hw1 * offset - lw1, y1);
        ctx.closePath();
        ctx.fill();
      }

      // Dashed white mid-banking lane markers
      if (alt) {
        ctx.fillStyle = `rgba(241, 245, 249, ${(0.52 * fadeIn).toFixed(3)})`;
        const dw0 = Math.max(0.5, u0 * 2.0), dw1 = Math.max(0.8, u1 * 3.1);
        ctx.beginPath();
        ctx.moveTo(cx0 - dw0, y0); ctx.lineTo(cx0 + dw0, y0);
        ctx.lineTo(cx1 + dw1, y1); ctx.lineTo(cx1 - dw1, y1);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Golden-hour stadium floodlight glare streaking softly across the right banking asphalt
    ctx.globalCompositeOperation = 'lighter';
    const glareG = ctx.createLinearGradient(w * 0.88, hy, w * 0.42, h);
    glareG.addColorStop(0, `rgba(254, 215, 130, ${(0.14 + this.energy * 0.10).toFixed(3)})`);
    glareG.addColorStop(1, 'rgba(254, 215, 130, 0)');
    ctx.fillStyle = glareG;
    ctx.fillRect(0, hy, w, h - hy);
    ctx.restore();

    // 3. Grounded Steel Start/Finish Truss Gantry Spanning Across Track into Infield & Outer Barrier Footings
    const gW = Math.min(w * 0.68, 960);
    const gH = Math.max(54, Math.min(80, h * 0.092));
    const gX = (w - gW) * 0.5 + bankCurve * 0.16;
    const gY = hy - gH - h * 0.145;
    const footY = hy + h * 0.055; // Anchored solidly below the track horizon into infield/wall bases

    // Steel truss support towers descending cleanly to concrete barrier footings
    for (const tx of [gX - 18, gX + gW]) {
      const colG = ctx.createLinearGradient(tx, gY, tx + 18, gY);
      colG.addColorStop(0, '#0a0f1c');
      colG.addColorStop(0.5, '#1e293b');
      colG.addColorStop(1, '#090d18');
      ctx.fillStyle = colG;
      ctx.fillRect(tx, gY - 4, 18, footY - gY + 4);
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.34)';
      ctx.lineWidth = 1.1;
      ctx.strokeRect(tx, gY - 4, 18, footY - gY + 4);
      for (let ty = gY + 6; ty < footY - 12; ty += 16) {
        ctx.beginPath();
        ctx.moveTo(tx, ty); ctx.lineTo(tx + 18, ty + 14);
        ctx.moveTo(tx + 18, ty); ctx.lineTo(tx, ty + 14);
        ctx.stroke();
      }
      // Concrete pylon base footing + grounded ambient shadow on tarmac
      ctx.fillStyle = '#334155';
      ctx.fillRect(tx - 4, footY - 8, 26, 10);
      ctx.fillStyle = 'rgba(2, 6, 16, 0.62)';
      ctx.beginPath();
      ctx.ellipse(tx + 9, footY + 3, 22, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Gantry Jumbotron Cabinet with Recessed Matte Anodized Frame & Warm Golden-Hour Rim Highlight
    const cabG = ctx.createLinearGradient(gX, gY, gX, gY + gH);
    cabG.addColorStop(0, '#1e293b');
    cabG.addColorStop(1, '#070b14');
    ctx.fillStyle = cabG;
    ctx.beginPath(); ctx.roundRect(gX, gY, gW, gH, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(253, 224, 171, 0.38)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Inner recessed SMD LED screen matrix (32-band audio spectrum + live speedway telemetry)
    const ledX = gX + 10, ledY = gY + 18, ledW = gW - 20, ledH = gH - 25;
    ctx.fillStyle = '#03060d';
    ctx.fillRect(ledX, ledY, ledW, ledH);
    const colStep = ledW / 32;
    for (let i = 0; i < 32; i++) {
      const v = this.bands[i];
      const segs = Math.max(1, Math.round(v * 8));
      const segH = (ledH - 4) / 8;
      for (let s = 0; s < segs; s++) {
        const col = s >= 6 ? '#ef4444' : s >= 4 ? '#facc15' : '#38bdf8';
        ctx.fillStyle = col;
        ctx.fillRect(ledX + i * colStep + 1.5, ledY + ledH - 2 - (s + 1) * segH + 1, Math.max(2, colStep - 3), Math.max(1.5, segH - 1.5));
      }
    }
    ctx.font = `700 9px ${MONO_FONT}`;
    ctx.fillStyle = '#fef08a';
    ctx.textAlign = 'left';
    ctx.fillText('DAYTONA INTERNATIONAL SPEEDWAY · 31° BANKING', gX + 12, gY + 13);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(`${Math.round(168 + this.energy * 42)} MPH · ${Math.round(5800 + this.bass * 3200)} RPM`, gX + gW - 12, gY + 13);

    // Subtle soft-feathered warm stadium under-gantry floodlights illuminating the banked start/finish tarmac below
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let fl = 0; fl < 4; fl++) {
      const fx = gX + gW * (0.18 + fl * 0.213);
      const fy = gY + gH;
      const beamH = (footY - fy) * 1.40;
      for (const flayer of [{ w: 1.25, a: 0.08 }, { w: 0.65, a: 0.11 }]) {
        const cg = ctx.createLinearGradient(fx, fy, fx, fy + beamH);
        cg.addColorStop(0, `rgba(255, 244, 214, ${((flayer.a + this.energy * 0.05)).toFixed(3)})`);
        cg.addColorStop(0.38, `rgba(253, 210, 130, ${((flayer.a * 0.40 + this.energy * 0.025)).toFixed(3)})`);
        cg.addColorStop(1, 'rgba(253, 210, 130, 0)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.moveTo(fx - 9 * flayer.w, fy);
        ctx.lineTo(fx + 9 * flayer.w, fy);
        ctx.lineTo(fx + 52 * flayer.w, fy + beamH);
        ctx.lineTo(fx - 52 * flayer.w, fy + beamH);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();

    // 4. Procedural 1994 NASCAR Stock Car Rear Chase Model + Spinning Slicks + Exhaust Flame Pops
    const carX = w * 0.5 + Math.sin(this.time * 0.62 - 0.3) * (w * 0.036);
    const carBaseY = h * 0.945;
    const bounce = Math.sin(this.time * 24.0) * (0.75 + this.energy * 1.45);

    const carW = Math.min(410, Math.max(240, w * 0.295));
    const carH = carW * 0.56;

    ctx.save();
    ctx.translate(carX, carBaseY);
    // Grounded transform-feathered underbody & tire contact shadow
    ctx.save();
    ctx.translate(0, -5);
    ctx.scale(carW * 0.56, carH * 0.16);
    const shG = ctx.createRadialGradient(0, 0, 0.08, 0, 0, 1);
    shG.addColorStop(0, 'rgba(2, 4, 10, 0.94)');
    shG.addColorStop(0.65, 'rgba(4, 6, 12, 0.62)');
    shG.addColorStop(1, 'rgba(4, 6, 12, 0)');
    ctx.fillStyle = shG;
    ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // High-speed asphalt motion streaks shooting beneath the rear axle & dual exhausts
    this._drawVehicleUnderbodySpeed(ctx, carW, carH, { accentRgb: '253, 224, 150' });

    ctx.translate(0, bounce);
    ctx.rotate(bankRoll);
    {
      const cw = carW, ch = carH;
      // Wide Goodyear Eagle racing slicks flush under outer flared fenders (±0.305, w=0.142)
      for (const s of [-1, 1]) {
        const tx = s > 0 ? cw * 0.234 : -cw * 0.376;
        const tw = cw * 0.142;
        const tg = ctx.createLinearGradient(tx, 0, tx + tw, 0);
        tg.addColorStop(0, '#06070a');
        tg.addColorStop(0.5, '#191d26');
        tg.addColorStop(1, '#06070a');
        ctx.fillStyle = tg;
        ctx.beginPath();
        ctx.roundRect(tx, -ch * 0.27, tw, ch * 0.25, 5);
        ctx.fill();
      }

      // Sculpted rounded 1994 Lumina / Monte Carlo greenhouse roof & C-pillars
      const roofG = ctx.createLinearGradient(0, -ch * 0.95, 0, -ch * 0.56);
      roofG.addColorStop(0, '#2563eb');
      roofG.addColorStop(0.32, '#1e3a8a');
      roofG.addColorStop(1, '#0f172a');
      ctx.fillStyle = roofG;
      ctx.beginPath();
      ctx.moveTo(-cw * 0.325, -ch * 0.56);
      ctx.quadraticCurveTo(-cw * 0.295, -ch * 0.80, -cw * 0.225, -ch * 0.925);
      ctx.quadraticCurveTo(0, -ch * 0.955, cw * 0.225, -ch * 0.925);
      ctx.quadraticCurveTo(cw * 0.295, -ch * 0.80, cw * 0.325, -ch * 0.56);
      ctx.closePath();
      ctx.fill();

      // Twin recessed NASCAR roof-flap outlines & roof-rail aero strakes
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.30)';
      ctx.lineWidth = 1.1;
      ctx.strokeRect(-cw * 0.14, -ch * 0.905, cw * 0.085, ch * 0.032);
      ctx.strokeRect(cw * 0.055, -ch * 0.905, cw * 0.085, ch * 0.032);
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.36)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-cw * 0.24, -ch * 0.90); ctx.lineTo(-cw * 0.305, -ch * 0.58);
      ctx.moveTo(cw * 0.24, -ch * 0.90); ctx.lineTo(cw * 0.305, -ch * 0.58);
      ctx.stroke();

      // Rear Lexan deck window with interior tubular steel roll-cage X-brace, driver helmet & safety net
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-cw * 0.268, -ch * 0.58);
      ctx.quadraticCurveTo(-cw * 0.24, -ch * 0.77, -cw * 0.195, -ch * 0.865);
      ctx.lineTo(cw * 0.195, -ch * 0.865);
      ctx.quadraticCurveTo(cw * 0.24, -ch * 0.77, cw * 0.268, -ch * 0.58);
      ctx.closePath();
      const lexG = ctx.createLinearGradient(0, -ch * 0.87, 0, -ch * 0.58);
      lexG.addColorStop(0, '#162038');
      lexG.addColorStop(0.55, '#090e1c');
      lexG.addColorStop(1, '#04060d');
      ctx.fillStyle = lexG;
      ctx.fill();
      ctx.clip();
      // Tubular steel roll-cage X-brace & main hoop
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-cw * 0.18, -ch * 0.855); ctx.lineTo(cw * 0.18, -ch * 0.585);
      ctx.moveTo(cw * 0.18, -ch * 0.855); ctx.lineTo(-cw * 0.18, -ch * 0.585);
      ctx.moveTo(-cw * 0.20, -ch * 0.72); ctx.lineTo(cw * 0.20, -ch * 0.72);
      ctx.stroke();
      // Driver white/red helmet silhouette on left side
      ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
      ctx.beginPath(); ctx.arc(-cw * 0.095, -ch * 0.775, cw * 0.028, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(-cw * 0.115, -ch * 0.785, cw * 0.04, ch * 0.015);
      // Left-side mesh window safety net webbing
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.28)';
      ctx.lineWidth = 1.0;
      for (let m = 0; m < 4; m++) {
        const my = -ch * (0.64 + m * 0.055);
        ctx.beginPath(); ctx.moveTo(-cw * 0.27, my); ctx.lineTo(-cw * 0.16, my - 3); ctx.stroke();
      }
      // 3 aluminum Lexan retaining straps
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.48)';
      ctx.lineWidth = 2.0;
      for (const lx of [-0.125, 0, 0.125]) {
        ctx.beginPath(); ctx.moveTo(lx * cw, -ch * 0.87); ctx.lineTo(lx * cw * 1.12, -ch * 0.58); ctx.stroke();
      }
      ctx.restore();

      // Wide sculpted 1994 Monte Carlo / Lumina flared rear quarter panels & steel decklid
      const bodyG = ctx.createLinearGradient(0, -ch * 0.62, 0, -ch * 0.12);
      bodyG.addColorStop(0, '#f87171');
      bodyG.addColorStop(0.18, '#ef4444');
      bodyG.addColorStop(0.48, '#b91c1c');
      bodyG.addColorStop(1, '#450a0a');
      ctx.fillStyle = bodyG;
      ctx.beginPath();
      ctx.moveTo(-cw * 0.405, -ch * 0.23);
      ctx.quadraticCurveTo(-cw * 0.40, -ch * 0.48, -cw * 0.355, -ch * 0.56);
      ctx.quadraticCurveTo(-cw * 0.32, -ch * 0.60, -cw * 0.275, -ch * 0.605);
      ctx.lineTo(cw * 0.275, -ch * 0.605);
      ctx.quadraticCurveTo(cw * 0.32, -ch * 0.60, cw * 0.355, -ch * 0.56);
      ctx.quadraticCurveTo(cw * 0.40, -ch * 0.48, cw * 0.405, -ch * 0.23);
      ctx.quadraticCurveTo(cw * 0.39, -ch * 0.145, cw * 0.355, -ch * 0.125);
      ctx.lineTo(-cw * 0.355, -ch * 0.125);
      ctx.quadraticCurveTo(-cw * 0.39, -ch * 0.145, -cw * 0.405, -ch * 0.23);
      ctx.closePath();
      ctx.fill();

      // Golden-hour metallic horizon specular band across rear decklid & quarter crowns
      const specG = ctx.createLinearGradient(-cw * 0.36, -ch * 0.56, cw * 0.36, -ch * 0.56);
      specG.addColorStop(0, 'rgba(253, 224, 150, 0.14)');
      specG.addColorStop(0.5, 'rgba(254, 243, 199, 0.72)');
      specG.addColorStop(1, 'rgba(253, 224, 150, 0.14)');
      ctx.strokeStyle = specG;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-cw * 0.35, -ch * 0.555);
      ctx.quadraticCurveTo(0, -ch * 0.578, cw * 0.35, -ch * 0.555);
      ctx.stroke();

      // Left-quarter dry-break racing fuel filler cap
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath(); ctx.arc(-cw * 0.335, -ch * 0.54, cw * 0.017, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath(); ctx.arc(-cw * 0.335, -ch * 0.54, cw * 0.011, 0, Math.PI * 2); ctx.fill();

      // High-downforce anodized aluminum NASCAR rear duckbill spoiler blade + rivets + turnbuckle struts
      const spG = ctx.createLinearGradient(0, -ch * 0.72, 0, -ch * 0.55);
      spG.addColorStop(0, '#f8fafc');
      spG.addColorStop(0.45, '#cbd5e1');
      spG.addColorStop(1, '#334155');
      ctx.fillStyle = spG;
      ctx.beginPath();
      ctx.moveTo(-cw * 0.34, -ch * 0.685);
      ctx.lineTo(cw * 0.34, -ch * 0.685);
      ctx.lineTo(cw * 0.36, -ch * 0.555);
      ctx.lineTo(-cw * 0.36, -ch * 0.555);
      ctx.closePath();
      ctx.fill();
      // Rivet dots & 4 Heim-joint turnbuckle struts
      ctx.fillStyle = 'rgba(15, 23, 42, 0.58)';
      for (let rv = -5; rv <= 5; rv++) {
        ctx.beginPath(); ctx.arc(rv * cw * 0.058, -ch * 0.575, 1.3, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.lineWidth = 1.6;
      for (const sx of [-0.23, -0.075, 0.075, 0.23]) {
        ctx.beginPath();
        ctx.moveTo(sx * cw, -ch * 0.675);
        ctx.lineTo(sx * cw, -ch * 0.558);
        ctx.stroke();
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath(); ctx.arc(sx * cw, -ch * 0.672, 1.8, 0, Math.PI * 2); ctx.fill();
      }

      // Tri-color red / gold / navy Hornet championship livery stripes
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-cw * 0.382, -ch * 0.37, cw * 0.764, ch * 0.095);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-cw * 0.382, -ch * 0.345, cw * 0.764, ch * 0.060);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(-cw * 0.382, -ch * 0.285, cw * 0.764, ch * 0.022);

      // Contingency sponsor color ticks along outer rear quarters
      const sponsorCols = ['#38bdf8', '#facc15', '#22c55e', '#f8fafc'];
      for (const s of [-1, 1]) {
        for (let k = 0; k < 4; k++) {
          ctx.fillStyle = sponsorCols[k];
          ctx.fillRect(s > 0 ? cw * (0.31 + k * 0.014) : -cw * (0.366 - k * 0.014), -ch * 0.495, cw * 0.011, ch * 0.028);
        }
      }

      // Stylized decal taillights & Daytona #94 rear bumper number
      ctx.fillStyle = '#dc2626';
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 1.2;
      ctx.fillRect(-cw * 0.328, -ch * 0.455, cw * 0.125, ch * 0.088);
      ctx.strokeRect(-cw * 0.328, -ch * 0.455, cw * 0.125, ch * 0.088);
      ctx.fillRect(cw * 0.203, -ch * 0.455, cw * 0.125, ch * 0.088);
      ctx.strokeRect(cw * 0.203, -ch * 0.455, cw * 0.125, ch * 0.088);

      ctx.font = `900 ${Math.round(ch * 0.15)}px ${MONO_FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0f172a';
      ctx.fillText('94', 2, -ch * 0.375 + 2);
      ctx.fillStyle = '#facc15';
      ctx.fillText('94', 1, -ch * 0.375 + 1);
      ctx.fillStyle = '#ffffff';
      ctx.fillText('94', 0, -ch * 0.375);

      // Lower steel bumper apron & dual exhaust dump ports
      ctx.fillStyle = '#111827';
      ctx.fillRect(-cw * 0.34, -ch * 0.215, cw * 0.68, ch * 0.095);
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath(); ctx.arc(-cw * 0.11, -ch * 0.145, cw * 0.019, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cw * 0.11, -ch * 0.145, cw * 0.019, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#05070b';
      ctx.beginPath(); ctx.arc(-cw * 0.11, -ch * 0.145, cw * 0.013, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cw * 0.11, -ch * 0.145, cw * 0.013, 0, Math.PI * 2); ctx.fill();
    }

    // Physics-accurate UPWARD spinning Goodyear rear racing slicks flush under flared rear quarters (±0.305)
    this._drawVehicleTireMotion(ctx, carW, carH, {
      xCenterFrac: 0.305,
      tireWFrac: 0.142,
      tireHFrac: 0.185,
      bottomOffsetFrac: 0.020,
      isSlick: true,
      rimRgb: '253, 224, 160',
      wakeRgb: '235, 225, 210',
    });

    // Live twin exhaust backfire flame pops + glowing rear rain-light beacon + warm tarmac reflections
    ctx.globalCompositeOperation = 'lighter';
    const beaconY = -carH * 0.285;
    const bg = ctx.createRadialGradient(0, beaconY, 1, 0, beaconY, carW * (0.065 + this.bass * 0.04));
    bg.addColorStop(0, `rgba(255, 228, 230, ${(0.55 + this.bass * 0.4).toFixed(2)})`);
    bg.addColorStop(0.4, `rgba(239, 68, 68, ${(0.45 + this.bass * 0.45).toFixed(2)})`);
    bg.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.arc(0, beaconY, carW * (0.065 + this.bass * 0.04), 0, Math.PI * 2); ctx.fill();

    // Soft transform-feathered warm tarmac reflection beneath center rear bumper (ZERO hard elliptical edge!)
    ctx.save();
    ctx.translate(0, 6);
    ctx.scale(carW * 0.28, 12);
    const poolG = ctx.createRadialGradient(0, 0, 0.04, 0, 0, 1);
    poolG.addColorStop(0.00, `rgba(251, 146, 60, ${(0.18 + this.bass * 0.16).toFixed(3)})`);
    poolG.addColorStop(0.50, `rgba(239, 68, 68, ${(0.08 + this.bass * 0.08).toFixed(3)})`);
    poolG.addColorStop(1.00, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = poolG;
    ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    if (this.bass > 0.30) {
      const exY = -carH * 0.145;
      const intensity = Math.min(1, (this.bass - 0.30) * 1.65);
      for (const ex of [-0.088, 0.088]) {
        const fx = ex * carW;
        const fr = carW * (0.045 + intensity * 0.045);
        const fg = ctx.createRadialGradient(fx, exY, 1, fx, exY, fr);
        fg.addColorStop(0, `rgba(255, 255, 255, ${(0.85 * intensity).toFixed(2)})`);
        fg.addColorStop(0.32, `rgba(253, 224, 71, ${(0.72 * intensity).toFixed(2)})`);
        fg.addColorStop(0.68, `rgba(249, 115, 22, ${(0.42 * intensity).toFixed(2)})`);
        fg.addColorStop(1, 'rgba(239, 68, 68, 0)');
        ctx.fillStyle = fg;
        ctx.beginPath(); ctx.arc(fx, exY, fr, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }
}
