import { ambientBackdrop } from './ambient-backdrop.js';
import { extractLogBands } from './dynamics-tuner.js';
import { drawMachinedChassis, drawHardwareEmblem, drawOpticalGlassOverlay, computeAdaptiveDeckRect, drawChassisShadow } from './brand-emblems.js';

const MONO_FONT = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

export class LuxuryAutomotiveSuite {
  constructor() {
    this.time = 0;
    this.rpm = 0.10;
    this.boost = 0;
    this.highLoad = 0;
    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
  }

  _update(data, dt) {
    const safeDt = Math.min(0.05, Math.max(0.0004, dt || 0.016));
    this.time += safeDt;
    const stats = extractLogBands(data, this.bands, this.peaks, safeDt, {
      minHz: 24, maxHz: 18500, attack: 38, release: 12, peakFall: 0.48,
    });
    const tRpm = stats.active ? Math.min(1, 0.14 + stats.energy * 1.45 + stats.bass * 0.35) : 0.08;
    const tBoost = stats.active ? Math.min(1, stats.bass * 1.35 + stats.energy * 0.25) : 0;
    const tHigh = stats.active ? Math.min(1, stats.high * 1.35) : 0;
    this.rpm += (tRpm - this.rpm) * (1 - Math.exp(-safeDt * 18));
    this.boost += (tBoost - this.boost) * (1 - Math.exp(-safeDt * 16));
    this.highLoad += (tHigh - this.highLoad) * (1 - Math.exp(-safeDt * 16));
  }

  _drawDial(ctx, cx, cy, r, val, accent, needleCol, title, maxNum, bgCol = '#090b10', lightFace = false) {
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = bgCol; ctx.fill();
    ctx.strokeStyle = lightFace ? 'rgba(15,23,42,0.38)' : 'rgba(226,232,240,0.32)'; ctx.lineWidth = 3; ctx.stroke();

    const startA = 0.75 * Math.PI, sweep = 1.5 * Math.PI;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.84, startA + sweep * 0.80, startA + sweep);
    ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 6; ctx.stroke();

    for (let i = 0; i <= 10; i++) {
      const a = startA + (i / 10) * sweep;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r * 0.70, cy + Math.sin(a) * r * 0.70);
      ctx.lineTo(cx + Math.cos(a) * r * 0.88, cy + Math.sin(a) * r * 0.88);
      ctx.strokeStyle = i >= 8 ? '#ef4444' : lightFace ? '#1e293b' : '#e2e8f0';
      ctx.lineWidth = 2; ctx.stroke();
    }

    const na = startA + Math.min(1, Math.max(0, val)) * sweep;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(na) * r * 0.78, cy + Math.sin(na) * r * 0.78);
    ctx.strokeStyle = needleCol; ctx.lineWidth = 3.5; ctx.lineCap = 'round'; ctx.stroke();

    ctx.beginPath(); ctx.arc(cx, cy, r * 0.12, 0, Math.PI * 2);
    ctx.fillStyle = accent; ctx.fill();

    ctx.font = `700 9.5px ${MONO_FONT}`;
    ctx.fillStyle = lightFace ? '#475569' : '#94a3b8'; ctx.textAlign = 'center';
    ctx.fillText(title, cx, cy + r * 0.42);
    ctx.font = `800 14px ${MONO_FONT}`;
    ctx.fillStyle = lightFace ? '#0f172a' : '#f8fafc';
    ctx.fillText(Math.round(val * maxNum).toString(), cx, cy + r * 0.66);
    ctx.restore();
  }

  _drawShiftStrip(ctx, rx, ry, rw, accent) {
    const ledW = rw * 0.42, lx = rx + (rw - ledW) * 0.5;
    for (let i = 0; i < 12; i++) {
      const lit = (i / 12) < this.rpm;
      ctx.fillStyle = !lit ? '#1e2430' : i < 6 ? '#22c55e' : i < 9 ? accent : '#ef4444';
      ctx.beginPath(); ctx.arc(lx + (i / 11) * ledW, ry + 54, 5, 0, Math.PI * 2); ctx.fill();
    }
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);
    ambientBackdrop.render(ctx, w, h, this.rpm, dt);
    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 2.55 });
    drawChassisShadow(ctx, rx, ry, rw, rh, 12);

    const meta = {
      'auto8-f40':        { finish: 'obsidian',  title: 'FERRARI F40 VEGLIA', accent: '#facc15' },
      'auto8-gt3rs':      { finish: 'obsidian',  title: '911 GT3 RS CHRONO',  accent: '#f59e0b' },
      'auto8-huayra':     { finish: 'silver',    title: 'PAGANI HUAYRA',      accent: '#38bdf8' },
      'auto8-mclarenf1':  { finish: 'champagne', title: 'MCLAREN F1 GTR',     accent: '#f97316' },
      'auto8-r34mfd':     { finish: 'obsidian',  title: 'SKYLINE R34 MFD',    accent: '#38bdf8' },
      'auto8-lfa':        { finish: 'obsidian',  title: 'LEXUS LFA V10 TFT',  accent: '#22d3ee' },
      'auto8-countach':   { finish: 'obsidian',  title: 'COUNTACH LP5000',    accent: '#fb923c' },
      'auto8-valkyrie':   { finish: 'obsidian',  title: 'ASTON VALKYRIE',     accent: '#22c55e' },
      'auto8-tourbillon': { finish: 'silver',    title: 'BUGATTI TOURBILLON', accent: '#fbbf24' },
      'auto8-f1halo':     { finish: 'obsidian',  title: 'F1 HALO TELEMETRY',  accent: '#ef4444' },
    }[mode] || { finish: 'obsidian', title: 'SONORA GT CLUSTER', accent: '#38bdf8' };

    drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: meta.finish, screws: true, radius: 12 });
    drawHardwareEmblem(ctx, meta.title, rx + 28, ry + 34, 13, { finish: meta.finish === 'obsidian' ? 'chrome' : 'obsidian' });

    const r = Math.min(rw * 0.18, rh * 0.32);

    if (mode === 'auto8-f40') {
      // Veglia Borletti: iconic yellow needle center 10k tach + turbo pressure bar + oil/water + 16 shift LEDs
      this._drawDial(ctx, rx + rw * 0.5, ry + rh * 0.52, r * 1.18, this.rpm, '#ef4444', '#facc15', 'GIRI x1000', 10000, '#07080a', false);
      this._drawDial(ctx, rx + rw * 0.21, ry + rh * 0.54, r * 0.84, this.boost, '#ef4444', '#ffffff', 'TURBO BAR', 18, '#07080a', false);
      this._drawDial(ctx, rx + rw * 0.79, ry + rh * 0.54, r * 0.84, this.highLoad, '#ef4444', '#facc15', 'OIL TEMP C', 150, '#07080a', false);
      this._drawShiftStrip(ctx, rx, ry, rw, '#facc15');
    } else if (mode === 'auto8-gt3rs') {
      // Porsche 5-Dial White-Faced Tach + Twin Telemetry TFTs
      const sr = r * 0.68;
      this._drawDial(ctx, rx + rw * 0.14, ry + rh * 0.56, sr, this.boost, '#ef4444', '#ef4444', 'OIL PSI', 90, '#11161f', false);
      this._drawDial(ctx, rx + rw * 0.30, ry + rh * 0.54, sr * 1.12, this.rpm * 0.9, '#ef4444', '#f8fafc', 'SPEED KM/H', 330, '#11161f', false);
      this._drawDial(ctx, rx + rw * 0.50, ry + rh * 0.52, r * 1.15, this.rpm, '#f59e0b', '#ef4444', '9000 RPM', 9000, '#f1f5f9', true);
      this._drawDial(ctx, rx + rw * 0.70, ry + rh * 0.54, sr * 1.12, this.highLoad, '#f59e0b', '#ef4444', 'G-LAT', 2, '#11161f', false);
      this._drawDial(ctx, rx + rw * 0.86, ry + rh * 0.56, sr, this.bands[10], '#38bdf8', '#ffffff', 'WATER C', 120, '#11161f', false);
      this._drawShiftStrip(ctx, rx, ry, rw, '#f59e0b');
    } else if (mode === 'auto8-huayra') {
      // Pagani Huayra billet-aluminum Swiss horological chronographs + gear-tooth rims
      for (const cx of [rx + rw * 0.25, rx + rw * 0.75]) {
        ctx.save(); ctx.translate(cx, ry + rh * 0.52); ctx.rotate(this.time * (0.6 + this.rpm * 1.8));
        ctx.strokeStyle = 'rgba(56,189,248,0.42)'; ctx.lineWidth = 5; ctx.setLineDash([6, 6]);
        ctx.beginPath(); ctx.arc(0, 0, r * 1.08, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      this._drawDial(ctx, rx + rw * 0.25, ry + rh * 0.52, r * 0.98, this.rpm, '#38bdf8', '#f8fafc', 'GIRI RPM', 8500, '#141923', false);
      this._drawDial(ctx, rx + rw * 0.75, ry + rh * 0.52, r * 0.98, this.boost, '#38bdf8', '#ef4444', 'KM/H', 380, '#141923', false);
      const sx = rx + rw * 0.41, sy = ry + 64, sw = rw * 0.18, sh = rh - 88;
      ctx.fillStyle = '#040812'; ctx.beginPath(); ctx.roundRect(sx, sy, sw, sh, 8); ctx.fill();
      const bw = (sw - 16) / 12;
      for (let i = 0; i < 12; i++) {
        const bh = this.bands[i * 2] * (sh - 24);
        ctx.fillStyle = '#38bdf8'; ctx.fillRect(sx + 8 + i * bw, sy + sh - bh - 12, Math.max(2, bw - 3), bh);
      }
    } else if (mode === 'auto8-mclarenf1') {
      // McLaren F1 GTR central S70/2 V12 tachometer flanked by twin papaya/gold-foil bay telemetry panels
      this._drawDial(ctx, rx + rw * 0.5, ry + rh * 0.53, r * 1.22, this.rpm, '#f97316', '#f97316', 'BMW S70 RPM', 8500, '#0a0b0e', false);
      for (let side = 0; side < 2; side++) {
        const px = side === 0 ? rx + 30 : rx + rw - 230, py = ry + 62, pw = 200, ph = rh - 86;
        ctx.fillStyle = '#0c0d11';
        ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 8); ctx.fill();
        ctx.strokeStyle = 'rgba(249, 115, 22, 0.35)'; ctx.lineWidth = 1.2; ctx.stroke();
        const cols = 10, bw = (pw - 24) / cols;
        for (let b = 0; b < cols; b++) {
          const val = this.bands[side === 0 ? b : b + 12];
          const bh = val * (ph - 44);
          ctx.fillStyle = val > 0.72 ? '#fde047' : '#f97316';
          ctx.fillRect(px + 12 + b * bw, py + ph - 16 - bh, Math.max(4, bw - 4), bh);
        }
        ctx.font = `700 10px ${MONO_FONT}`; ctx.fillStyle = '#fdba74'; ctx.textAlign = 'left';
        ctx.fillText(side === 0 ? 'GOLD FOIL BAY THERMAL' : 'AERODYNAMIC LOAD TELEM', px + 12, py + 20);
      }
      this._drawShiftStrip(ctx, rx, ry, rw, '#f97316');
    } else if (mode === 'auto8-r34mfd') {
      // Xanavi Nismo MFD LCD Telemetry
      const sx = rx + 28, sy = ry + 52, sw = rw - 56, sh = rh - 78;
      ctx.fillStyle = '#04121e'; ctx.beginPath(); ctx.roundRect(sx, sy, sw, sh, 8); ctx.fill();
      const bw = (sw - 40) / 24;
      for (let i = 0; i < 24; i++) {
        const bh = this.bands[i] * (sh * 0.65);
        ctx.fillStyle = i < 8 ? '#38bdf8' : i < 16 ? '#fbbf24' : '#ef4444';
        ctx.fillRect(sx + 20 + i * bw, sy + sh - bh - 26, Math.max(3, bw - 4), bh);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(sx + 20 + i * bw, sy + sh - this.peaks[i] * (sh * 0.65) - 29, Math.max(3, bw - 4), 2.5);
      }
      ctx.font = `800 13px ${MONO_FONT}`; ctx.fillStyle = '#7dd3fc'; ctx.textAlign = 'left';
      ctx.fillText(`BOOST ${(this.boost * 1.85).toFixed(2)} BAR  ·  RPM ${Math.round(this.rpm * 8500)}  ·  INJ ${(this.highLoad * 95).toFixed(0)}%`, sx + 22, sy + 30);
    } else if (mode === 'auto8-lfa') {
      // Lexus LFA — Motorized Sliding Metallic Tach Ring + Digital Cyan/Red 9000 RPM Arc + Gear
      const shiftX = (this.rpm - 0.5) * rw * 0.08;
      const cx = rx + rw * 0.5 + shiftX, cy = ry + rh * 0.54, rr = r * 1.24;
      ctx.fillStyle = '#040914'; ctx.beginPath(); ctx.arc(cx, cy, rr + 10, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 5; ctx.stroke();
      const sweepStart = 0.72 * Math.PI, sweepEnd = sweepStart + this.rpm * 1.56 * Math.PI;
      ctx.strokeStyle = this.rpm > 0.78 ? '#ef4444' : '#22d3ee'; ctx.lineWidth = 10;
      ctx.beginPath(); ctx.arc(cx, cy, rr * 0.82, sweepStart, sweepEnd); ctx.stroke();
      ctx.font = `900 42px ${MONO_FONT}`; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
      ctx.fillText(`${1 + Math.min(5, Math.floor(this.rpm * 6))}`, cx, cy + 12);
      ctx.font = `700 11px ${MONO_FONT}`; ctx.fillStyle = '#22d3ee';
      ctx.fillText(`${Math.round(this.rpm * 9000)} RPM · 1LR-GUE V10`, cx, cy + rr * 0.52);
      // Flanking TFT 12-band wing bars
      for (let side = 0; side < 2; side++) {
        const bx0 = side === 0 ? rx + 36 : rx + rw - 176;
        for (let i = 0; i < 8; i++) {
          const val = this.bands[side === 0 ? i : 16 + i];
          ctx.fillStyle = side === 0 ? '#22d3ee' : '#ef4444';
          ctx.fillRect(bx0 + i * 16, ry + rh - 36 - val * (rh * 0.6), 11, val * (rh * 0.6));
        }
      }
    } else if (mode === 'auto8-countach') {
      // 1985 Lamborghini Countach angled orange-on-black Veglia wedge cluster
      const sx = rx + 28, sy = ry + 54, sw = rw - 56, sh = rh - 80;
      ctx.fillStyle = '#050507'; ctx.beginPath(); ctx.roundRect(sx, sy, sw, sh, 8); ctx.fill();
      const bw = (sw - 48) / 24;
      for (let i = 0; i < 24; i++) {
        const skew = i * 2.5;
        const segCount = Math.round(this.bands[i] * 12);
        for (let s = 0; s < 12; s++) {
          ctx.fillStyle = s < segCount ? (s > 8 ? '#ef4444' : '#fb923c') : 'rgba(251,146,60,0.09)';
          ctx.fillRect(sx + 24 + i * bw + (11 - s) * 1.4, sy + sh - 22 - s * ((sh - 62) / 12) - skew * 0.15, Math.max(4, bw - 5), ((sh - 62) / 12) - 3);
        }
      }
      ctx.font = `800 16px ${MONO_FONT}`; ctx.fillStyle = '#fb923c'; ctx.textAlign = 'center';
      ctx.fillText(`${Math.round(this.rpm * 295)} KM/H  //  V12 ${Math.round(this.rpm * 8500)} RPM`, rx + rw * 0.5, sy + 28);
    } else if (mode === 'auto8-valkyrie') {
      // Aston Martin Valkyrie F1 Carbon Steering Wheel OLED + Cosworth V12 11.1k Rev Strip
      const sx = rx + 34, sy = ry + 52, sw = rw - 68, sh = rh - 76;
      ctx.fillStyle = '#040a07'; ctx.beginPath(); ctx.roundRect(sx, sy, sw, sh, 12); ctx.fill();
      for (let i = 0; i < 16; i++) {
        ctx.fillStyle = (i / 15) < this.rpm ? (i > 11 ? '#ef4444' : i > 6 ? '#22d3ee' : '#22c55e') : '#14201a';
        ctx.fillRect(sx + 24 + i * ((sw - 48) / 16), sy + 14, ((sw - 48) / 16) - 4, 10);
      }
      const bw = (sw - 56) / 24;
      for (let i = 0; i < 24; i++) {
        const bh = this.bands[i] * (sh - 86);
        ctx.fillStyle = '#22c55e'; ctx.fillRect(sx + 28 + i * bw, sy + sh - 22 - bh, bw - 5, bh);
      }
      ctx.font = `800 13px ${MONO_FONT}`; ctx.fillStyle = '#86efac'; ctx.textAlign = 'center';
      ctx.fillText(`ERS KERS ${(this.boost * 100).toFixed(0)}%   |   ${Math.round(this.rpm * 11100)} RPM`, rx + rw * 0.5, sy + 46);
    } else if (mode === 'auto8-tourbillon') {
      // Bugatti Tourbillon skeletonized 3-dial Swiss mechanical bridge + rotating balance wheel
      ctx.fillStyle = '#94a3b8'; ctx.fillRect(rx + rw * 0.16, ry + rh * 0.51, rw * 0.68, 6);
      // Exposed rotating escapement balance wheel
      const bx = rx + rw * 0.5, by = ry + rh * 0.52;
      ctx.save(); ctx.translate(bx, by); ctx.rotate(this.time * (2.5 + this.rpm * 6));
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, r * 1.18, 0, Math.PI * 2); ctx.stroke();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r * 1.16, Math.sin(a) * r * 1.16); ctx.stroke();
      }
      ctx.restore();
      this._drawDial(ctx, rx + rw * 0.22, ry + rh * 0.52, r * 0.90, this.rpm, '#fbbf24', '#f8fafc', 'V16 NAT-ASP', 9500, '#0f172a', false);
      this._drawDial(ctx, rx + rw * 0.50, ry + rh * 0.52, r * 1.05, this.highLoad, '#fbbf24', '#fbbf24', 'KM/H · CV', 445, '#1e293b', false);
      this._drawDial(ctx, rx + rw * 0.78, ry + rh * 0.52, r * 0.90, this.boost, '#fbbf24', '#ef4444', 'ELECTRIC KW', 590, '#0f172a', false);
    } else {
      // auto8-f1halo — F1 Broadcast Halo Visor Telemetry Overlay + Throttle/Brake Wave + 32-Band Rev Bar
      const sx = rx + 26, sy = ry + 50, sw = rw - 52, sh = rh - 74;
      ctx.fillStyle = '#05070c'; ctx.beginPath(); ctx.roundRect(sx, sy, sw, sh, 10); ctx.fill();
      ctx.strokeStyle = 'rgba(239,68,68,0.45)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(sx + sw * 0.5, sy + sh + 60, sh * 1.15, Math.PI * 1.18, Math.PI * 1.82); ctx.stroke();
      const tL = data?.timeL || data?.waveMain;
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.4; ctx.beginPath();
      for (let i = 0; i < 64; i++) {
        const u = i / 63, samp = tL && tL.length ? tL[Math.floor(u * (tL.length - 1))] : 0;
        const wy = sy + sh * 0.34 + samp * 36 * (0.4 + this.rpm);
        if (i === 0) ctx.moveTo(sx + 24 + u * (sw - 48), wy); else ctx.lineTo(sx + 24 + u * (sw - 48), wy);
      }
      ctx.stroke();
      const bw = (sw - 48) / 32;
      for (let i = 0; i < 32; i++) {
        const bh = this.bands[i] * (sh * 0.44);
        ctx.fillStyle = i > 24 ? '#ef4444' : i > 14 ? '#fbbf24' : '#38bdf8';
        ctx.fillRect(sx + 24 + i * bw, sy + sh - 18 - bh, Math.max(2, bw - 3), bh);
      }
      ctx.font = `800 13px ${MONO_FONT}`; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
      ctx.fillText(`DRS OPEN  ·  ${Math.round(this.rpm * 13500)} RPM  ·  ${Math.round(140 + this.rpm * 215)} KM/H`, sx + sw * 0.5, sy + 26);
    }

    drawOpticalGlassOverlay(ctx, rx, ry, rw, rh, 12, 0.05);
  }
}
