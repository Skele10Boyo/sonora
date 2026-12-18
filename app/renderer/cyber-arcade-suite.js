import { ambientBackdrop } from './ambient-backdrop.js';
import { extractLogBands } from './dynamics-tuner.js';
import { drawSonyLogo, drawMachinedChassis, drawOpticalGlassOverlay, computeAdaptiveDeckRect, drawChassisShadow } from './brand-emblems.js';

const MONO_FONT = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

export class CyberArcadeSuite {
  constructor() {
    this.time = 0;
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
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);

    if (mode === 'arc8-walkman' || mode === 'arc8-minidisc' || mode === 'arc8-trinitron' || mode === 'arc8-gameboy' || mode === 'arc8-laserdisc') {
      ambientBackdrop.render(ctx, w, h, this.energy, dt);
      const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: mode === 'arc8-gameboy' ? 1.85 : 2.18 });
      drawChassisShadow(ctx, rx, ry, rw, rh, 14);

      if (mode === 'arc8-walkman') {
        drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: 'silver', screws: true, radius: 14 });
        ctx.fillStyle = 'rgba(29, 78, 216, 0.20)';
        ctx.beginPath(); ctx.roundRect(rx + 6, ry + 6, rw - 12, rh * 0.45, 10); ctx.fill();
        drawSonyLogo(ctx, rx + 28, ry + 36, 15, { finish: 'obsidian' });
        ctx.font = `700 10px ${MONO_FONT}`; ctx.fillStyle = '#1e293b'; ctx.textAlign = 'right';
        ctx.fillText('WALKMAN TPS-L2 · HOTLINE CASSETTE DECK', rx + rw - 28, ry + 34);
        const sx = rx + 28, sy = ry + 54, sw = rw - 56, sh = rh - 80;
        ctx.fillStyle = '#060910'; ctx.beginPath(); ctx.roundRect(sx, sy, sw, sh, 10); ctx.fill();
        for (let hIdx = 0; hIdx < 2; hIdx++) {
          const hx = sx + sw * (hIdx === 0 ? 0.30 : 0.70), hy = sy + sh * 0.40, hr = Math.min(sw * 0.13, sh * 0.27);
          ctx.save(); ctx.translate(hx, hy); ctx.rotate(this.time * (1.8 + this.energy * 4.5));
          ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(0, 0, hr, 0, Math.PI * 2); ctx.stroke();
          for (let t = 0; t < 6; t++) {
            const a = (t / 6) * Math.PI * 2;
            ctx.fillStyle = '#f8fafc'; ctx.fillRect(Math.cos(a) * hr * 0.45 - 3, Math.sin(a) * hr * 0.45 - 3, 6, 6);
          }
          ctx.restore();
        }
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
        ctx.font = `700 10px ${MONO_FONT}`; ctx.fillStyle = '#1e293b'; ctx.textAlign = 'right';
        ctx.fillText('MINIDISC MZ-R900 · MAGNETO-OPTICAL ATRAC', rx + rw - 28, ry + 34);
        const sx = rx + 28, sy = ry + 54, sw = rw - 56, sh = rh - 80;
        ctx.fillStyle = '#040a14'; ctx.beginPath(); ctx.roundRect(sx, sy, sw, sh, 10); ctx.fill();
        const cx = sx + sw * 0.26, cy = sy + sh * 0.5, dr = Math.min(sw * 0.19, sh * 0.38);
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(this.time * (3.2 + this.energy * 5));
        ctx.beginPath(); ctx.arc(0, 0, dr, 0, Math.PI * 2); ctx.fillStyle = '#0f172a'; ctx.fill();
        ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 3; ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, dr * 0.25, 0, Math.PI * 2); ctx.fillStyle = '#e2e8f0'; ctx.fill();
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
        ctx.font = `700 10px ${MONO_FONT}`; ctx.fillStyle = '#38bdf8'; ctx.textAlign = 'right';
        ctx.fillText('TRINITRON PVM-20M4 · SMPTE APERTURE GRILLE CRT', rx + rw - 28, ry + 34);
        const sx = rx + 28, sy = ry + 54, sw = rw - 56, sh = rh - 80;
        ctx.fillStyle = '#040810'; ctx.beginPath(); ctx.roundRect(sx, sy, sw, sh, 10); ctx.fill();
        const bw = (sw - 40) / 24;
        for (let i = 0; i < 24; i++) {
          const bh = this.bands[i] * sh * 0.68;
          ctx.fillStyle = i % 3 === 0 ? '#ef4444' : i % 3 === 1 ? '#22c55e' : '#38bdf8';
          ctx.fillRect(sx + 20 + i * bw + 2, sy + sh - bh - 14, Math.max(3, bw - 4), bh);
        }
        const tL = data?.timeL || data?.waveMain;
        ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 2.2; ctx.beginPath();
        for (let i = 0; i < 72; i++) {
          const u = i / 71, samp = tL && tL.length ? tL[Math.floor(u * (tL.length - 1))] : 0;
          const wy = sy + sh * 0.28 + samp * sh * 0.22;
          if (i === 0) ctx.moveTo(sx + 20 + u * (sw - 40), wy); else ctx.lineTo(sx + 20 + u * (sw - 40), wy);
        }
        ctx.stroke();
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        for (let y = sy + 6; y < sy + sh; y += 5) ctx.fillRect(sx, y, sw, 1.5);
        drawOpticalGlassOverlay(ctx, sx, sy, sw, sh, 10, 0.11);
        return;
      }

      if (mode === 'arc8-laserdisc') {
        drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: 'obsidian', screws: true, radius: 14 });
        ctx.font = `800 13px ${MONO_FONT}`; ctx.fillStyle = '#fde047'; ctx.textAlign = 'left';
        ctx.fillText('LASERDISC LD-S9 · ANALOG CAV OPTICAL RF', rx + 28, ry + 34);
        const sx = rx + 28, sy = ry + 54, sw = rw - 56, sh = rh - 80;
        ctx.fillStyle = '#05040d'; ctx.beginPath(); ctx.roundRect(sx, sy, sw, sh, 10); ctx.fill();
        const cx = sx + sw * 0.30, cy = sy + sh * 0.5, dr = Math.min(sw * 0.22, sh * 0.42);
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(this.time * (2.6 + this.energy * 4.0));
        const lg = ctx.createRadialGradient(0, 0, dr * 0.15, 0, 0, dr);
        lg.addColorStop(0, '#38bdf8'); lg.addColorStop(0.45, '#ec4899'); lg.addColorStop(0.8, '#fde047'); lg.addColorStop(1, '#1e293b');
        ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(0, 0, dr, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#05040d'; ctx.beginPath(); ctx.arc(0, 0, dr * 0.18, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(cx + dr * 0.9, cy + dr * 0.6); ctx.lineTo(cx + dr * (0.28 + this.high * 0.5), cy); ctx.stroke();
        const rx0 = sx + sw * 0.58, rbw = (sw * 0.38) / 16;
        for (let i = 0; i < 16; i++) {
          const bh = this.bands[i * 2] * sh * 0.72;
          ctx.fillStyle = i % 2 ? '#ec4899' : '#fde047';
          ctx.fillRect(rx0 + i * rbw + 2, sy + sh - 14 - bh, Math.max(2, rbw - 4), bh);
        }
        drawOpticalGlassOverlay(ctx, sx, sy, sw, sh, 10, 0.10);
        return;
      }

      // arc8-gameboy — Authentic DMG-01 Olive Dot-Matrix Pocket LCD + Battery LED
      drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: 'silver', screws: true, radius: 14 });
      ctx.fillStyle = '#1e293b'; ctx.beginPath(); ctx.roundRect(rx + 28, ry + 26, rw - 56, rh - 52, 12); ctx.fill();
      ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(rx + 46, ry + rh * 0.45, 5, 0, Math.PI * 2); ctx.fill();
      ctx.font = `800 9px ${MONO_FONT}`; ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'left';
      ctx.fillText('DOT MATRIX WITH STEREO SOUND · BATTERY', rx + 46, ry + 42);
      const gx = rx + 68, gy = ry + 54, gw = rw - 116, gh = rh - 82;
      ctx.fillStyle = '#8bac0f'; ctx.fillRect(gx, gy, gw, gh);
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
      ctx.strokeStyle = '#0f380f'; ctx.lineWidth = 3; ctx.beginPath();
      for (let i = 0; i < 48; i++) {
        const u = i / 47, samp = tL && tL.length ? tL[Math.floor(u * (tL.length - 1))] : 0;
        const wy = gy + 24 + samp * 16;
        if (i === 0) ctx.moveTo(gx + 12 + u * (gw - 24), wy); else ctx.lineTo(gx + 12 + u * (gw - 24), wy);
      }
      ctx.stroke();
      return;
    }

    if (mode === 'arc8-vectrex') {
      // Vectrex monochrome green vector CRT + wireframe starfighter + radial ring + scope
      ctx.fillStyle = '#020804'; ctx.fillRect(0, 0, w, h);
      const cx = w * 0.5, cy = h * 0.5, rad = Math.min(w, h) * 0.34;
      ctx.strokeStyle = 'rgba(134, 239, 172, 0.25)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#86efac'; ctx.lineWidth = 2.4; ctx.beginPath();
      for (let i = 0; i <= 32; i++) {
        const a = (i / 32) * Math.PI * 2 + this.time * 0.5;
        const r = rad * (0.48 + this.bands[i % 32] * 0.65);
        if (i === 0) ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); else ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      ctx.stroke();
      const tL = data?.timeL || data?.waveMain;
      ctx.strokeStyle = '#bbf7d0'; ctx.lineWidth = 2; ctx.beginPath();
      for (let i = 0; i < 120; i++) {
        const u = i / 119, samp = tL && tL.length ? tL[Math.floor(u * (tL.length - 1))] : 0;
        const y = cy + samp * h * 0.35;
        if (i === 0) ctx.moveTo(w * 0.1 + u * w * 0.8, y); else ctx.lineTo(w * 0.1 + u * w * 0.8, y);
      }
      ctx.stroke();
    } else if (mode === 'arc8-outrun') {
      // 1986 OutRun curving sunset highway + palm silhouettes + sliced chrome sun + 32 FFT
      const hy = h * 0.54;
      ctx.fillStyle = '#0a041a'; ctx.fillRect(0, 0, w, h);
      const sunR = Math.min(w, h) * (0.20 + this.bass * 0.06);
      const sg = ctx.createLinearGradient(0, hy - sunR * 2, 0, hy);
      sg.addColorStop(0, '#fef08a'); sg.addColorStop(1, '#ec4899');
      ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(w * 0.5, hy - sunR * 0.5, sunR, 0, Math.PI * 2); ctx.fill();
      for (let s = 0; s < 5; s++) {
        ctx.fillStyle = '#0a041a'; ctx.fillRect(w * 0.5 - sunR, hy - s * (sunR * 0.24), sunR * 2, 3 + s * 1.2);
      }
      const curve = Math.sin(this.time * 1.4) * (35 + this.bass * 90);
      ctx.fillStyle = '#120826'; ctx.fillRect(0, hy, w, h - hy);
      ctx.strokeStyle = '#ff2a85'; ctx.lineWidth = 2.4;
      for (let side of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(w * 0.5 + side * 24 + curve * 0.25, hy); ctx.lineTo(w * 0.5 + side * w * 0.36, h); ctx.stroke();
      }
      for (let z = 0; z < 10; z++) {
        const u = ((z / 10) + this.time * (0.4 + this.energy * 1.4)) % 1;
        const y = hy + (u * u) * (h - hy);
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.55)'; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }
      const bw = w / 32;
      for (let i = 0; i < 32; i++) {
        const bh = this.bands[i] * hy * 0.52;
        ctx.fillStyle = i % 2 ? '#00f0ff' : '#ff2a85';
        ctx.fillRect(i * bw + 3, hy - bh, Math.max(2, bw - 6), bh);
      }
    } else if (mode === 'arc8-akihabara') {
      // Rain-slicked Akihabara neon skyscraper EQ valley + wet street reflection
      const hy = h * 0.62;
      ctx.fillStyle = '#050614'; ctx.fillRect(0, 0, w, h);
      const blds = 18, bw = w / blds;
      const neons = ['#ec4899', '#22d3ee', '#facc15', '#a855f7', '#4ade80'];
      for (let i = 0; i < blds; i++) {
        const val = this.bands[Math.floor((i / blds) * 32)];
        const bh = (0.18 + val * 0.72) * hy;
        const col = neons[i % neons.length];
        ctx.fillStyle = col + '28'; ctx.fillRect(i * bw + 6, hy - bh, bw - 12, bh);
        ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.strokeRect(i * bw + 6, hy - bh, bw - 12, bh);
        ctx.fillStyle = col + '35'; ctx.fillRect(i * bw + 6, hy + 4, bw - 12, bh * 0.35);
      }
      ctx.strokeStyle = 'rgba(186,230,253,0.32)'; ctx.lineWidth = 1;
      for (let r = 0; r < 40; r++) {
        const rx2 = ((r * 97 + this.time * 120) % w), ry2 = ((r * 61 + this.time * 480) % h);
        ctx.beginPath(); ctx.moveTo(rx2, ry2); ctx.lineTo(rx2 - 4, ry2 + 14); ctx.stroke();
      }
    } else if (mode === 'arc8-tron') {
      // 1982 TRON isometric glowing arena + dueling light cycles + horizon EQ
      const hy = h * 0.50;
      ctx.fillStyle = '#020714'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.38)'; ctx.lineWidth = 1.4;
      for (let i = -10; i <= 10; i++) {
        ctx.beginPath(); ctx.moveTo(w * 0.5 + i * 24, hy); ctx.lineTo(w * 0.5 + i * 190, h); ctx.stroke();
      }
      for (let z = 0; z < 10; z++) {
        const u = ((z / 10) + this.time * (0.3 + this.energy * 1.1)) % 1;
        const y = hy + (u * u) * (h - hy);
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }
      // Dueling cyan vs orange light cycle trails
      const cx1 = w * (0.3 + Math.sin(this.time * 1.2) * 0.15), cx2 = w * (0.7 + Math.cos(this.time * 1.1) * 0.15);
      ctx.strokeStyle = '#00f0ff'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(cx1, hy + 24); ctx.lineTo(cx1 - 90, h - 20); ctx.stroke();
      ctx.strokeStyle = '#fb923c'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(cx2, hy + 24); ctx.lineTo(cx2 + 90, h - 20); ctx.stroke();
      const bw = w / 32;
      for (let i = 0; i < 32; i++) {
        const bh = this.bands[i] * hy * 0.72;
        ctx.fillStyle = i % 2 ? '#00f0ff' : '#fb923c';
        ctx.fillRect(i * bw + 3, hy - bh, Math.max(2, bw - 6), bh);
      }
    } else {
      // arc8-daytona — 1994 Daytona USA Model-2 Arcade Cockpit + Banked Sky/Checkers
      const hy = h * 0.48;
      ctx.fillStyle = '#0c4a6e'; ctx.fillRect(0, 0, w, hy);
      ctx.fillStyle = '#1f2937'; ctx.fillRect(0, hy, w, h - hy);
      ctx.fillStyle = '#facc15';
      for (let i = 0; i < 6; i++) {
        const u = ((i / 6) + this.time * (0.6 + this.energy * 1.8)) % 1;
        ctx.fillRect(w * 0.5 - 6, hy + (u * u) * (h - hy), 12, 16 + u * 28);
      }
      const bw = w / 24;
      for (let i = 0; i < 24; i++) {
        const bh = this.bands[i] * hy * 0.66;
        ctx.fillStyle = i % 2 === 0 ? '#ef4444' : '#facc15';
        ctx.fillRect(i * bw + 4, hy - bh, Math.max(3, bw - 8), bh);
      }
      ctx.font = `900 18px ${MONO_FONT}`; ctx.fillStyle = '#fef08a'; ctx.textAlign = 'center';
      ctx.fillText(`HORNET #41 · ${Math.round(145 + this.energy * 65)} MPH · ${Math.round(4500 + this.bass * 3500)} RPM`, w * 0.5, h - 26);
    }
  }
}
