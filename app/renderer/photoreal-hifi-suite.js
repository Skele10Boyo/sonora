import { ambientBackdrop } from './ambient-backdrop.js';
import { extractLogBands } from './dynamics-tuner.js';
import { drawSonyLogo, drawSonyEsBadge, drawHardwareEmblem, drawMachinedChassis, drawOpticalGlassOverlay, computeAdaptiveDeckRect, drawChassisShadow, getSurfacePattern } from './brand-emblems.js';

const MONO_FONT = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

export class PhotorealHifiSuite {
  constructor() {
    this.time = 0;
    this.vuL = 0;
    this.vuR = 0;
    this.vuPkL = 0;
    this.vuPkR = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.bands = new Float32Array(24);
    this.peaks = new Float32Array(24);
    this.reelAngle = 0;
    this.cdCarriage = 0;
  }

  _update(data, dt) {
    const safeDt = Math.min(0.05, Math.max(0.0004, dt || 0.016));
    this.time += safeDt;
    const stats = extractLogBands(data, this.bands, this.peaks, safeDt, {
      minHz: 24, maxHz: 19000, attack: 38, release: 12, peakFall: 0.48,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;

    const lTgt = stats.active ? Math.min(1, Math.pow(data?.rmsL ?? data?.rmsLin ?? 0, 0.52) * 1.6 + stats.bass * 0.25) : 0;
    const rTgt = stats.active ? Math.min(1, Math.pow(data?.rmsR ?? data?.rmsLin ?? 0, 0.52) * 1.6 + stats.mid * 0.25) : 0;
    const att = 1 - Math.exp(-safeDt * 28);
    const rel = 1 - Math.exp(-safeDt * 12);
    this.vuL += (lTgt - this.vuL) * (lTgt > this.vuL ? att : rel);
    this.vuR += (rTgt - this.vuR) * (rTgt > this.vuR ? att : rel);
    this.vuPkL = stats.active ? Math.max(this.vuL, this.vuPkL - safeDt * 0.4) : this.vuPkL * Math.exp(-safeDt * 20);
    this.vuPkR = stats.active ? Math.max(this.vuR, this.vuPkR - safeDt * 0.4) : this.vuPkR * Math.exp(-safeDt * 20);

    this.reelAngle += safeDt * (stats.active ? (0.65 + this.energy * 2.6) : 0.12);
    this.cdCarriage = 0.5 + 0.5 * Math.sin(this.time * (stats.active ? 0.55 + this.energy * 0.7 : 0.25));
  }

  _drawAnalogVU(ctx, x, y, w, h, val, pk, bgCol, needleCol, label, isLightDial = false) {
    ctx.save();
    ctx.fillStyle = bgCol;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 6); ctx.fill();
    ctx.save(); ctx.clip();

    const fiber = getSurfacePattern(ctx, 'paper-fiber');
    if (fiber) {
      ctx.save();
      ctx.globalAlpha = isLightDial ? 0.28 : 0.16;
      ctx.fillStyle = fiber;
      ctx.fillRect(x, y, w, h);
      ctx.restore();
    }
    if (!this._vuBulbCache) this._vuBulbCache = new Map();
    const bKey = `${x | 0}:${y | 0}:${w | 0}:${h | 0}:${isLightDial ? 1 : 0}`;
    let pair = this._vuBulbCache.get(bKey);
    if (!pair) {
      if (this._vuBulbCache.size > 48) this._vuBulbCache.clear();
      const gL = ctx.createRadialGradient(x + w * 0.27, y + h * 0.04, 1, x + w * 0.27, y + h * 0.09, Math.max(24, w * 0.34));
      gL.addColorStop(0, isLightDial ? 'rgba(255, 242, 198, 0.38)' : 'rgba(255, 226, 160, 0.22)');
      gL.addColorStop(0.5, isLightDial ? 'rgba(255, 198, 108, 0.14)' : 'rgba(130, 210, 255, 0.08)');
      gL.addColorStop(1, 'rgba(0, 0, 0, 0)');
      const gR = ctx.createRadialGradient(x + w * 0.73, y + h * 0.04, 1, x + w * 0.73, y + h * 0.09, Math.max(24, w * 0.34));
      gR.addColorStop(0, isLightDial ? 'rgba(255, 242, 198, 0.38)' : 'rgba(255, 226, 160, 0.22)');
      gR.addColorStop(0.5, isLightDial ? 'rgba(255, 198, 108, 0.14)' : 'rgba(130, 210, 255, 0.08)');
      gR.addColorStop(1, 'rgba(0, 0, 0, 0)');
      pair = [gL, gR];
      this._vuBulbCache.set(bKey, pair);
    }
    ctx.fillStyle = pair[0]; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = pair[1]; ctx.fillRect(x, y, w, h);

    const cx = x + w * 0.5, cy = y + h * 1.06;
    const r = Math.min(w * 0.44, h * 0.86);

    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI * 0.78, -Math.PI * 0.22);
    ctx.strokeStyle = isLightDial ? 'rgba(15,23,42,0.55)' : 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2; ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI * 0.34, -Math.PI * 0.22);
    ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 4.5; ctx.stroke();

    for (let i = 0; i <= 10; i++) {
      const a = -Math.PI * 0.78 + (i / 10) * Math.PI * 0.56;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - 8), cy + Math.sin(a) * (r - 8));
      ctx.lineTo(cx + Math.cos(a) * (r + 2), cy + Math.sin(a) * (r + 2));
      ctx.strokeStyle = i >= 8 ? '#ef4444' : isLightDial ? 'rgba(15,23,42,0.75)' : 'rgba(255,255,255,0.68)';
      ctx.lineWidth = 1.5; ctx.stroke();
    }

    if (pk > 0.02) {
      const pa = -Math.PI * 0.78 + Math.min(1, pk) * Math.PI * 0.56;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(pa) * (r - 12), cy + Math.sin(pa) * (r - 12));
      ctx.lineTo(cx + Math.cos(pa) * (r + 4), cy + Math.sin(pa) * (r + 4));
      ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 1.8; ctx.stroke();
    }

    const na = -Math.PI * 0.78 + Math.min(1, Math.max(0, val)) * Math.PI * 0.56;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(na) * (r + 5), cy + Math.sin(na) * (r + 5));
    ctx.strokeStyle = needleCol; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.stroke();

    ctx.fillStyle = isLightDial ? '#cbd5e1' : '#090d14';
    ctx.beginPath(); ctx.arc(cx, y + h, Math.min(28, w * 0.12), Math.PI, 0); ctx.fill();

    ctx.font = `700 10px ${MONO_FONT}`;
    ctx.fillStyle = isLightDial ? '#1e293b' : 'rgba(255,255,255,0.84)';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, y + h - 22);
    ctx.restore();
    drawOpticalGlassOverlay(ctx, x, y, w, h, 6, 0.11);
    ctx.restore();
  }

  _drawTapeReel(ctx, cx, cy, r, angle, accent, flanges = 3) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = '#141820'; ctx.fill();
    ctx.strokeStyle = accent; ctx.lineWidth = 2.2; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, r * 0.86, 0, Math.PI * 2);
    ctx.fillStyle = '#252a35'; ctx.fill();
    for (let i = 0; i < flanges; i++) {
      const a = (i / flanges) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * 0.52, Math.sin(a) * r * 0.52, r * 0.21, 0, Math.PI * 2);
      ctx.fillStyle = '#07090d'; ctx.fill();
    }
    ctx.beginPath(); ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2);
    ctx.fillStyle = '#cbd5e1'; ctx.fill();
    ctx.restore();
  }

  _drawBottomBar(ctx, bx, by, bw, bh, barCol, clipCol = '#ef4444') {
    ctx.fillStyle = '#05080d';
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 6); ctx.fill();
    const colW = bw / 24;
    for (let i = 0; i < 24; i++) {
      const barH = this.bands[i] * (bh - 14);
      ctx.fillStyle = i > 19 ? clipCol : barCol;
      ctx.fillRect(bx + i * colW + 3, by + bh - barH - 7, Math.max(2, colW - 6), barH);
      if (this.peaks[i] > 0.015) {
        const pkY = by + bh - this.peaks[i] * (bh - 14) - 9;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(bx + i * colW + 3, pkY, Math.max(2, colW - 6), 2);
      }
    }
    drawOpticalGlassOverlay(ctx, bx, by, bw, bh, 6, 0.07);
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);
    ambientBackdrop.render(ctx, w, h, this.energy, dt);
    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 2.55 });
    drawChassisShadow(ctx, rx, ry, rw, rh, 10);

    const specs = {
      'hifi8-sony-es':   { finish: 'champagne', brand: 'SONY',        sub: 'TA-N9000ES CHAMPAGNE MONOBLOCK' },
      'hifi8-mcintosh':  { finish: 'obsidian',  brand: 'McIntosh',    sub: 'MA12000 HYBRID INTEGRATED · 350W' },
      'hifi8-accuphase': { finish: 'champagne', brand: 'Accuphase',   sub: 'E-800 PURE CLASS-A REFERENCE' },
      'hifi8-nagra':     { finish: 'silver',    brand: 'NAGRA IV-S',  sub: 'SWISS MODULOMETER FIELD DECK' },
      'hifi8-studer':    { finish: 'obsidian',  brand: 'STUDER A800', sub: '8-CHANNEL MASTERING METER BRIDGE' },
      'hifi8-beosound':  { finish: 'silver',    brand: 'B&O 9000',    sub: 'BEOSOUND VERTICAL 6-CD GLASS' },
      'hifi8-revox':     { finish: 'obsidian',  brand: 'REVOX B77',   sub: 'MKII NEXTEL STUDIO RECORDER' },
      'hifi8-luxman':    { finish: 'silver',    brand: 'LUXMAN',      sub: 'M-10X 300B TRIODE REFERENCE' },
      'hifi8-braun':     { finish: 'obsidian',  brand: 'BRAUN',       sub: 'ATELIER DIETER RAMS HI-FI' },
      'hifi8-technics':  { finish: 'obsidian',  brand: 'Technics',    sub: 'SE-A3MK2 PANORAMIC POWER AMP' },
    };
    const s = specs[mode] || specs['hifi8-sony-es'];
    const isLight = s.finish === 'silver' || s.finish === 'champagne';

    drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: s.finish, screws: true, radius: 10 });
    if (s.brand === 'SONY') {
      drawSonyLogo(ctx, rx + 28, ry + 36, 15, { finish: 'obsidian' });
      drawSonyEsBadge(ctx, rx + 112, ry + 22, 16, { finish: 'gold' });
    } else {
      drawHardwareEmblem(ctx, s.brand, rx + 28, ry + 36, 15, { finish: s.finish === 'champagne' ? 'gold' : isLight ? 'obsidian' : 'chrome' });
    }
    ctx.font = `700 9.5px ${MONO_FONT}`;
    ctx.fillStyle = isLight ? '#1e293b' : 'rgba(226,232,240,0.82)';
    ctx.textAlign = 'right';
    ctx.fillText(s.sub, rx + rw - 28, ry + 34);

    if (mode === 'hifi8-sony-es') {
      const vuW = rw * 0.42, vuH = rh * 0.43;
      this._drawAnalogVU(ctx, rx + rw * 0.055, ry + 54, vuW, vuH, this.vuL, this.vuPkL, '#06151c', '#fbbf24', 'CH-L POWER (WATTS)');
      this._drawAnalogVU(ctx, rx + rw * 0.525, ry + 54, vuW, vuH, this.vuR, this.vuPkR, '#06151c', '#38bdf8', 'CH-R POWER (WATTS)');
      this._drawBottomBar(ctx, rx + 28, ry + 54 + vuH + 14, rw - 56, rh - (54 + vuH + 30), '#fbbf24', '#ef4444');
    } else if (mode === 'hifi8-mcintosh') {
      const vuW = rw * 0.40, vuH = rh * 0.44;
      this._drawAnalogVU(ctx, rx + rw * 0.05, ry + 54, vuW, vuH, this.vuL, this.vuPkL, '#042246', '#e0f2fe', 'LEFT OUTPUT WATTS');
      this._drawAnalogVU(ctx, rx + rw * 0.55, ry + 54, vuW, vuH, this.vuR, this.vuPkR, '#042246', '#e0f2fe', 'RIGHT OUTPUT WATTS');
      for (let t = 0; t < 4; t++) {
        const tx = rx + rw * 0.5 + (t < 2 ? -20 : 20), ty = ry + 84 + (t % 2) * 54;
        const tg = ctx.createRadialGradient(tx, ty, 2, tx, ty, 16);
        tg.addColorStop(0, `rgba(110, 231, 183, ${(0.55 + this.energy * 0.42).toFixed(3)})`);
        tg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = tg; ctx.beginPath(); ctx.arc(tx, ty, 16, 0, Math.PI * 2); ctx.fill();
      }
      this._drawBottomBar(ctx, rx + 28, ry + 54 + vuH + 14, rw - 56, rh - (54 + vuH + 30), '#4ef288', '#ef4444');
    } else if (mode === 'hifi8-accuphase') {
      const vuW = rw * 0.42, vuH = rh * 0.40;
      this._drawAnalogVU(ctx, rx + rw * 0.055, ry + 54, vuW, vuH, this.vuL, this.vuPkL, '#2b200a', '#fde68a', 'LEFT CLASS-A dB');
      this._drawAnalogVU(ctx, rx + rw * 0.525, ry + 54, vuW, vuH, this.vuR, this.vuPkR, '#2b200a', '#fde68a', 'RIGHT CLASS-A dB');
      const gx = rx + rw * 0.5 - 90, gy = ry + 54 + vuH - 36;
      ctx.fillStyle = '#0c0804'; ctx.fillRect(gx, gy, 180, 28);
      ctx.font = `800 13px ${MONO_FONT}`; ctx.fillStyle = '#ef4444'; ctx.textAlign = 'center';
      ctx.fillText(`-${Math.max(0, ((1 - this.energy) * 48)).toFixed(1)} dB   48.0kHz`, rx + rw * 0.5, gy + 19);
      this._drawBottomBar(ctx, rx + 28, ry + 54 + vuH + 14, rw - 56, rh - (54 + vuH + 30), '#fbbf24', '#ef4444');
    } else if (mode === 'hifi8-nagra') {
      // Swiss Nagra IV-S Field Deck + Giant Coaxial Twin-Needle Modulometer
      const rr = Math.min(rw * 0.16, rh * 0.27);
      this._drawTapeReel(ctx, rx + rw * 0.24, ry + rh * 0.42, rr, this.reelAngle, '#f59e0b', 3);
      this._drawTapeReel(ctx, rx + rw * 0.76, ry + rh * 0.42, rr, this.reelAngle * 1.05, '#f59e0b', 3);
      const mx = rx + rw * 0.37, my = ry + 58, mw = rw * 0.26, mh = rh * 0.42;
      ctx.fillStyle = '#11161c'; ctx.beginPath(); ctx.roundRect(mx, my, mw, mh, 8); ctx.fill();
      const pivX = mx + mw * 0.5, pivY = my + mh * 0.9, mr = Math.min(mw * 0.44, mh * 0.72);
      ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(pivX, pivY, mr, -Math.PI * 0.8, -Math.PI * 0.2); ctx.stroke();
      const aL = -Math.PI * 0.8 + this.vuL * Math.PI * 0.6;
      const aR = -Math.PI * 0.8 + this.vuR * Math.PI * 0.6;
      ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(pivX, pivY); ctx.lineTo(pivX + Math.cos(aL) * mr, pivY + Math.sin(aL) * mr); ctx.stroke();
      ctx.strokeStyle = '#fef08a'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(pivX, pivY); ctx.lineTo(pivX + Math.cos(aR) * mr, pivY + Math.sin(aR) * mr); ctx.stroke();
      ctx.font = `700 8px ${MONO_FONT}`; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
      ctx.fillText('MODULOMETER L/R', pivX, my + mh - 8);
      drawOpticalGlassOverlay(ctx, mx, my, mw, mh, 8, 0.1);
      this._drawBottomBar(ctx, rx + 28, ry + rh * 0.72, rw - 56, rh * 0.22, '#f59e0b', '#ef4444');
    } else if (mode === 'hifi8-studer') {
      // Studer A800 — 8-Channel Studio Meter Bridge + Master NAB Reels
      const rr = Math.min(rw * 0.15, rh * 0.25);
      this._drawTapeReel(ctx, rx + rw * 0.22, ry + rh * 0.36, rr, this.reelAngle, '#fb923c', 4);
      this._drawTapeReel(ctx, rx + rw * 0.78, ry + rh * 0.36, rr, this.reelAngle * 1.03, '#fb923c', 4);
      ctx.fillStyle = '#0a0d12'; ctx.fillRect(rx + rw * 0.36, ry + rh * 0.28, rw * 0.28, rh * 0.14);
      ctx.font = `800 16px ${MONO_FONT}`; ctx.fillStyle = '#fb923c'; ctx.textAlign = 'center';
      ctx.fillText(`00:${String(Math.floor(this.time) % 60).padStart(2, '0')}:18 IPS`, rx + rw * 0.5, ry + rh * 0.37);
      const chW = (rw - 72) / 8;
      for (let c = 0; c < 8; c++) {
        this._drawAnalogVU(ctx, rx + 32 + c * chW, ry + rh * 0.60, chW - 8, rh * 0.30, this.bands[c * 3], this.peaks[c * 3], '#1c1914', '#fb923c', `TRK ${c + 1}`);
      }
    } else if (mode === 'hifi8-revox') {
      // Revox B77 MkII — Dark Nextel Grey Master Deck with Twin Oversized VU + Bargraph
      const rr = Math.min(rw * 0.16, rh * 0.27);
      this._drawTapeReel(ctx, rx + rw * 0.26, ry + rh * 0.39, rr, this.reelAngle, '#fcd34d', 3);
      this._drawTapeReel(ctx, rx + rw * 0.74, ry + rh * 0.39, rr, this.reelAngle * 1.06, '#fcd34d', 3);
      const vuW = rw * 0.28, vuH = rh * 0.26;
      this._drawAnalogVU(ctx, rx + rw * 0.06, ry + rh * 0.67, vuW, vuH, this.vuL, this.vuPkL, '#1e1b12', '#fcd34d', 'LEFT INPUT');
      this._drawAnalogVU(ctx, rx + rw * 0.66, ry + rh * 0.67, vuW, vuH, this.vuR, this.vuPkR, '#1e1b12', '#fcd34d', 'RIGHT INPUT');
      this._drawBottomBar(ctx, rx + rw * 0.36, ry + rh * 0.67, rw * 0.28, vuH, '#fcd34d', '#ef4444');
    } else if (mode === 'hifi8-beosound') {
      const gx = rx + 26, gy = ry + 54, gw = rw - 52, gh = rh - 76;
      ctx.fillStyle = '#06080d'; ctx.beginPath(); ctx.roundRect(gx, gy, gw, gh, 8); ctx.fill();
      const cdR = Math.min(gw / 14, gh * 0.31);
      for (let i = 0; i < 6; i++) {
        const cx = gx + (gw / 6) * (i + 0.5), cy = gy + gh * 0.42;
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(this.reelAngle * (1 + i * 0.08));
        ctx.beginPath(); ctx.arc(0, 0, cdR, 0, Math.PI * 2);
        ctx.fillStyle = '#1e293b'; ctx.fill();
        ctx.strokeStyle = i === Math.floor(this.cdCarriage * 5.9) ? '#22d3ee' : 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 2.2; ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, cdR * 0.25, 0, Math.PI * 2);
        ctx.fillStyle = '#05070a'; ctx.fill();
        ctx.restore();
      }
      this._drawBottomBar(ctx, gx + 14, gy + gh * 0.72, gw - 28, gh * 0.23, '#22d3ee', '#f472b6');
      drawOpticalGlassOverlay(ctx, gx, gy, gw, gh, 8, 0.09);
    } else if (mode === 'hifi8-luxman') {
      // Luxman M-10X Blasted White Silver + Warm Ivory Meters + 300B Vacuum Tube Glow
      const vuW = rw * 0.41, vuH = rh * 0.44;
      this._drawAnalogVU(ctx, rx + rw * 0.05, ry + 54, vuW, vuH, this.vuL, this.vuPkL, '#f6edd9', '#dc2626', 'LEFT CHANNEL dB', true);
      this._drawAnalogVU(ctx, rx + rw * 0.54, ry + 54, vuW, vuH, this.vuR, this.vuPkR, '#f6edd9', '#dc2626', 'RIGHT CHANNEL dB', true);
      for (let t = 0; t < 2; t++) {
        const tx = rx + rw * 0.5, ty = ry + 96 + t * 52;
        const tg = ctx.createRadialGradient(tx, ty, 2, tx, ty, 15);
        tg.addColorStop(0, `rgba(255, 190, 90, ${(0.55 + this.energy * 0.45).toFixed(3)})`);
        tg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = tg; ctx.beginPath(); ctx.arc(tx, ty, 15, 0, Math.PI * 2); ctx.fill();
      }
      this._drawBottomBar(ctx, rx + 28, ry + 54 + vuH + 14, rw - 56, rh - (54 + vuH + 30), '#f59e0b', '#dc2626');
    } else if (mode === 'hifi8-braun') {
      // Braun Atelier Dieter Rams Matte-Black LED Array + Swiss Frequency Grid
      const gx = rx + 28, gy = ry + 56, gw = rw - 56, gh = rh - 82;
      ctx.fillStyle = '#0b0d11'; ctx.beginPath(); ctx.roundRect(gx, gy, gw, gh, 6); ctx.fill();
      const cw = gw / 24;
      for (let i = 0; i < 24; i++) {
        const lit = Math.round(this.bands[i] * 14);
        const pk = Math.min(13, Math.round(this.peaks[i] * 14));
        for (let r = 0; r < 14; r++) {
          const on = r < lit || (r === pk && this.peaks[i] > 0.02);
          ctx.fillStyle = !on ? 'rgba(255,255,255,0.06)' : (r === pk ? '#ffffff' : (r >= 11 ? '#ef4444' : '#22c55e'));
          ctx.beginPath();
          ctx.arc(gx + i * cw + cw * 0.5, gy + gh - 24 - r * ((gh - 36) / 14), Math.min(5, cw * 0.28), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else {
      // hifi8-technics — Technics SE-A3MK2 Twin Panoramic Lit Wattmeters + Peak LEDs + Spectrum
      const vuW = rw * 0.43, vuH = rh * 0.46;
      this._drawAnalogVU(ctx, rx + rw * 0.045, ry + 54, vuW, vuH, this.vuL, this.vuPkL, '#2a2110', '#f8fafc', 'LEFT POWER WATTS');
      this._drawAnalogVU(ctx, rx + rw * 0.525, ry + 54, vuW, vuH, this.vuR, this.vuPkR, '#2a2110', '#f8fafc', 'RIGHT POWER WATTS');
      this._drawBottomBar(ctx, rx + 28, ry + 54 + vuH + 14, rw - 56, rh - (54 + vuH + 30), '#38bdf8', '#f43f5e');
    }
  }
}
