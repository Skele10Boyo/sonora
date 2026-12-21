import { ambientBackdrop } from './ambient-backdrop.js';
import { extractLogBands } from './dynamics-tuner.js';
import {
  drawMachinedChassis,
  drawHardwareEmblem,
  drawOpticalGlassOverlay,
  computeAdaptiveDeckRect,
  drawChassisShadow,
  drawAutoCrest,
  getSurfacePattern,
} from './brand-emblems.js';

const MONO_FONT = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

export class LuxuryAutomotiveSuite {
  constructor() {
    this.time = 0;
    this.gearPhase = 0;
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
    const tRpm = stats.active ? Math.min(1, 0.14 + stats.energy * 1.42 + stats.bass * 0.34) : 0.08;
    const tBoost = stats.active ? Math.min(1, stats.bass * 1.32 + stats.energy * 0.24) : 0;
    const tHigh = stats.active ? Math.min(1, stats.high * 1.32) : 0;
    this.rpm += (tRpm - this.rpm) * (1 - Math.exp(-safeDt * 16));
    this.boost += (tBoost - this.boost) * (1 - Math.exp(-safeDt * 15));
    this.highLoad += (tHigh - this.highLoad) * (1 - Math.exp(-safeDt * 15));
    // Monotonic integrated rotation phase for mechanical gear rims / escapements
    this.gearPhase += safeDt * (0.55 + this.rpm * 2.1);
  }

  _drawDial(ctx, cx, cy, r, val, accent, needleCol, title, maxNum, opts = {}) {
    const {
      bgCol = '#090b10',
      lightFace = false,
      scaleDiv = 10,
      redStart = 0.80,
      scaleUnit = 1,
      bezelFinish = 'dark',
      tickColor = null,
      numColor = null,
      compact = false,
      odometer = null,
    } = opts;

    ctx.save();
    // Deep recessed binnacle tunnel drop shadow
    const tunG = ctx.createRadialGradient(cx, cy + r * 0.06, r * 0.88, cx, cy + r * 0.06, r * 1.18);
    tunG.addColorStop(0, 'rgba(0,0,0,0.72)');
    tunG.addColorStop(0.62, 'rgba(0,0,0,0.34)');
    tunG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = tunG;
    ctx.beginPath();
    ctx.arc(cx, cy + r * 0.06, r * 1.18, 0, Math.PI * 2);
    ctx.fill();

    // Outer stepped metallic bezel ring
    const bezG = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    if (bezelFinish === 'chrome') {
      bezG.addColorStop(0, '#f8fafc');
      bezG.addColorStop(0.28, '#64748b');
      bezG.addColorStop(0.54, '#e2e8f0');
      bezG.addColorStop(0.82, '#475569');
      bezG.addColorStop(1, '#1e293b');
    } else if (bezelFinish === 'brass') {
      bezG.addColorStop(0, '#fef08a');
      bezG.addColorStop(0.32, '#92400e');
      bezG.addColorStop(0.62, '#fbbf24');
      bezG.addColorStop(0.88, '#78350f');
      bezG.addColorStop(1, '#451a03');
    } else {
      bezG.addColorStop(0, '#64748b');
      bezG.addColorStop(0.30, '#1e2430');
      bezG.addColorStop(0.62, '#334155');
      bezG.addColorStop(1, '#090c12');
    }
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.05, 0, Math.PI * 2);
    ctx.fillStyle = bezG;
    ctx.fill();

    // Inner bevel chamfer lip (reverse angle for 3D machined thickness)
    const inBezG = ctx.createLinearGradient(cx + r * 0.8, cy + r * 0.8, cx - r * 0.8, cy - r * 0.8);
    inBezG.addColorStop(0, bezelFinish === 'chrome' ? '#cbd5e1' : bezelFinish === 'brass' ? '#fde68a' : '#475569');
    inBezG.addColorStop(0.5, '#0b0e14');
    inBezG.addColorStop(1, '#020305');
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.995, 0, Math.PI * 2);
    ctx.fillStyle = inBezG;
    ctx.fill();

    // Concave dial face with subtle depth shading & radial instrument grain
    const faceG = ctx.createRadialGradient(cx, cy - r * 0.25, r * 0.08, cx, cy, r);
    if (lightFace) {
      faceG.addColorStop(0, '#ffffff');
      faceG.addColorStop(0.74, '#e2e8f0');
      faceG.addColorStop(0.94, '#cbd5e1');
      faceG.addColorStop(1, '#94a3b8');
    } else {
      faceG.addColorStop(0, bgCol);
      faceG.addColorStop(0.76, '#07090e');
      faceG.addColorStop(1, '#020305');
    }
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.94, 0, Math.PI * 2);
    ctx.fillStyle = faceG;
    ctx.fill();

    // Subtle backlit instrument illumination halo inside dark faces
    if (!lightFace) {
      const backG = ctx.createRadialGradient(cx, cy, r * 0.56, cx, cy, r * 0.93);
      backG.addColorStop(0, 'rgba(0,0,0,0)');
      backG.addColorStop(0.78, accent + (val > 0.72 ? '26' : '14'));
      backG.addColorStop(1, 'rgba(0,0,0,0.45)');
      ctx.fillStyle = backG;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.94, 0, Math.PI * 2);
      ctx.fill();
    }

    // Concentric machined guilloche tracks
    ctx.strokeStyle = lightFace ? 'rgba(15,23,42,0.11)' : 'rgba(255,255,255,0.065)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.87, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.46, 0, Math.PI * 2);
    ctx.strokeStyle = lightFace ? 'rgba(15,23,42,0.07)' : 'rgba(255,255,255,0.04)';
    ctx.stroke();

    const startA = 0.75 * Math.PI;
    const sweep = 1.5 * Math.PI;

    // Redline warning arc
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.84, startA + sweep * redStart, startA + sweep);
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = Math.max(2.5, r * 0.068);
    ctx.stroke();

    // Minor + major scale ticks & crisp printed numerals
    const majorCount = Math.max(4, Math.min(10, scaleDiv));
    const totalTicks = compact ? majorCount * 2 : majorCount * 4;
    const baseTickCol = tickColor || (lightFace ? '#1e293b' : '#e2e8f0');
    const baseNumCol = numColor || (lightFace ? '#0f172a' : '#e2e8f0');

    for (let i = 0; i <= totalTicks; i++) {
      const frac = i / totalTicks;
      const a = startA + frac * sweep;
      const isMajor = (i % (totalTicks / majorCount)) === 0;
      const inRed = frac >= redStart - 0.001;
      const innerR = isMajor ? r * 0.72 : r * 0.79;
      const outerR = r * 0.89;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * innerR, cy + Math.sin(a) * innerR);
      ctx.lineTo(cx + Math.cos(a) * outerR, cy + Math.sin(a) * outerR);
      ctx.strokeStyle = inRed ? '#ef4444' : baseTickCol;
      ctx.lineWidth = isMajor ? Math.max(1.5, r * 0.028) : Math.max(0.8, r * 0.013);
      ctx.stroke();

      if (isMajor && !compact && r >= 44) {
        const numVal = Math.round((frac * maxNum) / scaleUnit);
        const nr = r * 0.59;
        ctx.font = `700 ${Math.max(8, Math.round(r * 0.132))}px ${MONO_FONT}`;
        ctx.fillStyle = inRed ? '#ef4444' : baseNumCol;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(numVal), cx + Math.cos(a) * nr, cy + Math.sin(a) * nr);
      }
    }
    ctx.textBaseline = 'alphabetic';

    // Optional recessed mechanical odometer drum window placed cleanly in open upper cavity
    if (odometer && r >= 54) {
      const ow = r * 0.50;
      const oh = Math.max(11, r * 0.138);
      const ox = cx - ow * 0.5;
      const oy = cy - r * 0.37;
      const odoG = ctx.createLinearGradient(ox, oy, ox, oy + oh);
      odoG.addColorStop(0, '#020305');
      odoG.addColorStop(0.5, '#11151d');
      odoG.addColorStop(1, '#020305');
      ctx.fillStyle = odoG;
      ctx.fillRect(ox, oy, ow, oh);
      ctx.strokeStyle = 'rgba(148,163,184,0.34)';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(ox, oy, ow, oh);
      // Individual digit roller dividers
      const nDig = odometer.length;
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      for (let d = 1; d < nDig; d++) {
        const dx = ox + (d / nDig) * ow;
        ctx.beginPath(); ctx.moveTo(dx, oy + 1); ctx.lineTo(dx, oy + oh - 1); ctx.stroke();
      }
      ctx.font = `700 ${Math.max(8, Math.round(oh * 0.72))}px ${MONO_FONT}`;
      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = 'center';
      ctx.fillText(odometer, cx, oy + oh * 0.77);
    }

    // Legend & digital readout centered cleanly in lower dial well
    ctx.font = `700 ${Math.max(7, Math.round(r * (compact ? 0.15 : 0.078)))}px ${MONO_FONT}`;
    ctx.fillStyle = lightFace ? '#475569' : (numColor || '#94a3b8');
    ctx.textAlign = 'center';
    ctx.fillText(title, cx, cy + r * (compact ? 0.44 : 0.36));

    if (!compact) {
      ctx.font = `800 ${Math.max(10, Math.round(r * 0.175))}px ${MONO_FONT}`;
      ctx.fillStyle = lightFace ? '#0f172a' : '#f8fafc';
      ctx.fillText(String(Math.round(val * maxNum)), cx, cy + r * 0.65);
    }

    // Tapered instrument needle with counterweight, luminous spine & parallax drop shadow
    const clamped = Math.min(1, Math.max(0, val));
    const na = startA + clamped * sweep;
    const tipX = cx + Math.cos(na) * r * 0.81;
    const tipY = cy + Math.sin(na) * r * 0.81;
    const tailX = cx - Math.cos(na) * r * 0.19;
    const tailY = cy - Math.sin(na) * r * 0.19;
    const perpX = -Math.sin(na);
    const perpY = Math.cos(na);

    // Offset shadow on recessed dial face
    ctx.fillStyle = 'rgba(0,0,0,0.54)';
    ctx.beginPath();
    ctx.moveTo(tipX + 2.4, tipY + 3.4);
    ctx.lineTo(tailX + perpX * r * 0.044 + 2.4, tailY + perpY * r * 0.044 + 3.4);
    ctx.lineTo(tailX - perpX * r * 0.044 + 2.4, tailY - perpY * r * 0.044 + 3.4);
    ctx.closePath();
    ctx.fill();

    // Luminous tapered needle body
    ctx.fillStyle = needleCol;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tailX + perpX * r * 0.038, tailY + perpY * r * 0.038);
    ctx.lineTo(tailX - perpX * r * 0.038, tailY - perpY * r * 0.038);
    ctx.closePath();
    ctx.fill();

    // Fine white-hot backlit acrylic needle center spine
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = Math.max(0.7, r * 0.011);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    // Machined center hub cap with metallic ring
    const hubG = ctx.createRadialGradient(cx - r * 0.035, cy - r * 0.035, 1, cx, cy, r * 0.135);
    hubG.addColorStop(0, '#f8fafc');
    hubG.addColorStop(0.42, accent);
    hubG.addColorStop(0.85, '#1e293b');
    hubG.addColorStop(1, '#090b10');
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.125, 0, Math.PI * 2);
    ctx.fillStyle = hubG;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // Deep inset rim occlusion shadow cast by bezel overhang onto dial face
    const insetG = ctx.createRadialGradient(cx, cy + r * 0.05, r * 0.78, cx, cy, r * 0.95);
    insetG.addColorStop(0, 'rgba(0,0,0,0)');
    insetG.addColorStop(0.72, 'rgba(0,0,0,0.08)');
    insetG.addColorStop(1, 'rgba(0,0,0,0.62)');
    ctx.fillStyle = insetG;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.94, 0, Math.PI * 2);
    ctx.fill();

    // Curved anti-reflective sapphire instrument glass highlight + top specular arc
    const glG = ctx.createLinearGradient(cx - r * 0.72, cy - r * 0.88, cx + r * 0.45, cy + r * 0.35);
    glG.addColorStop(0, 'rgba(255,255,255,0.16)');
    glG.addColorStop(0.36, 'rgba(255,255,255,0.035)');
    glG.addColorStop(0.50, 'rgba(255,255,255,0)');
    glG.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.93, 0, Math.PI * 2);
    ctx.fillStyle = glG;
    ctx.fill();

    // Top studio catchlight specular rim arc
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.03, Math.PI * 1.16, Math.PI * 1.72);
    ctx.stroke();

    ctx.restore();
  }

  _drawShiftStrip(ctx, rx, ry, rw, accent) {
    const ledW = rw * 0.40;
    const lx = rx + (rw - ledW) * 0.5;
    const ly = ry + 48;
    ctx.save();
    // Recessed chamfered titanium/carbon shift-light trough
    const trG = ctx.createLinearGradient(lx, ly - 11, lx, ly + 11);
    trG.addColorStop(0, '#04060a');
    trG.addColorStop(0.5, '#0b0e16');
    trG.addColorStop(1, '#1a202c');
    ctx.fillStyle = trG;
    ctx.beginPath();
    ctx.roundRect(lx - 14, ly - 11, ledW + 28, 22, 11);
    ctx.fill();
    ctx.strokeStyle = 'rgba(148,163,184,0.28)';
    ctx.lineWidth = 1;
    ctx.stroke();

    for (let i = 0; i < 12; i++) {
      const lit = (i / 12) < this.rpm;
      const col = !lit ? '#19202c' : i < 6 ? '#22c55e' : i < 9 ? accent : '#ef4444';
      const px = lx + (i / 11) * ledW;

      // Subtle LED bloom halo when active
      if (lit) {
        const bg = ctx.createRadialGradient(px, ly, 1, px, ly, 12);
        bg.addColorStop(0, col + '99');
        bg.addColorStop(0.45, col + '33');
        bg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(px, ly, 12, 0, Math.PI * 2);
        ctx.fill();
      }

      // Recessed LED bezel socket
      ctx.fillStyle = '#05070c';
      ctx.beginPath();
      ctx.arc(px, ly, 5.4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(px, ly, 4.3, 0, Math.PI * 2);
      ctx.fill();
      if (lit) {
        ctx.fillStyle = 'rgba(255,255,255,0.72)';
        ctx.beginPath();
        ctx.arc(px - 1.2, ly - 1.2, 1.45, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);
    ambientBackdrop.render(ctx, w, h, this.rpm, dt);
    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 2.55 });
    const cx = rx + rw * 0.5;
    const cy = ry + rh * 0.5;
    drawChassisShadow(ctx, rx, ry, rw, rh, 12);

    const meta = {
      'auto8-f40':        { finish: 'obsidian',  title: 'FERRARI F40 VEGLIA', accent: '#facc15', crest: 'ferrari' },
      'auto8-gt3rs':      { finish: 'obsidian',  title: '911 GT3 RS CHRONO',  accent: '#f59e0b', crest: 'porsche' },
      'auto8-huayra':     { finish: 'silver',    title: 'PAGANI HUAYRA',      accent: '#38bdf8', crest: 'pagani' },
      'auto8-mclarenf1':  { finish: 'champagne', title: 'MCLAREN F1 GTR',     accent: '#f97316', crest: 'mclaren' },
      'auto8-r34mfd':     { finish: 'obsidian',  title: 'SKYLINE R34 MFD',    accent: '#38bdf8', crest: 'gtr' },
      'auto8-lfa':        { finish: 'obsidian',  title: 'LEXUS LFA V10 TFT',  accent: '#22d3ee', crest: 'lexus' },
      'auto8-countach':   { finish: 'obsidian',  title: 'COUNTACH LP5000 QV', accent: '#fb923c', crest: 'lamborghini' },
      'auto8-valkyrie':   { finish: 'obsidian',  title: 'ASTON VALKYRIE',     accent: '#22c55e', crest: 'astonmartin' },
      'auto8-tourbillon': { finish: 'silver',    title: 'BUGATTI TOURBILLON', accent: '#fbbf24', crest: 'bugatti' },
      'auto8-f1halo':     { finish: 'obsidian',  title: 'F1 HALO TELEMETRY',  accent: '#ef4444', crest: null },
    }[mode] || { finish: 'obsidian', title: 'SONORA GT CLUSTER', accent: '#38bdf8', crest: null };

    drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: meta.finish, screws: true, radius: 12 });
    drawHardwareEmblem(ctx, meta.title, rx + 28, ry + 34, 13, { finish: meta.finish === 'obsidian' ? 'chrome' : 'obsidian' });
    if (meta.crest) {
      drawAutoCrest(ctx, meta.crest, rx + rw - 38, ry + 28, 17);
    }

    const r = Math.min(rw * 0.165, rh * 0.305);
    const carbonPat = getSurfacePattern(ctx, 'carbon-weave');
    const leatherPat = getSurfacePattern(ctx, 'wrinkle-coat');

    if (mode === 'auto8-f40') {
      // Ferrari F40 Veglia Borletti symmetric 3-pod Kevlar/matte-black cluster (U.S. Imperial)
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(rx + 18, ry + 56, rw - 36, rh - 72, 10);
      ctx.fillStyle = '#0a0b0f';
      ctx.fill();
      if (leatherPat) {
        ctx.fillStyle = leatherPat;
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.22)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();

      const podY = ry + rh * 0.56;
      this._drawDial(ctx, cx, podY - rh * 0.02, r * 1.18, this.rpm, '#ef4444', '#facc15', 'RPM x1000', 10000, {
        bgCol: '#090a0e', scaleDiv: 10, scaleUnit: 1000, redStart: 0.78, odometer: '004281',
      });
      this._drawDial(ctx, cx - rw * 0.285, podY + rh * 0.01, r * 0.86, this.boost, '#ef4444', '#f8fafc', 'TURBO PSI', 25, {
        bgCol: '#090a0e', scaleDiv: 5, scaleUnit: 1, redStart: 0.80,
      });
      this._drawDial(ctx, cx + rw * 0.285, podY + rh * 0.01, r * 0.86, this.highLoad, '#ef4444', '#facc15', 'OIL TEMP °F', 300, {
        bgCol: '#090a0e', scaleDiv: 6, scaleUnit: 1, redStart: 0.82,
      });
      this._drawShiftStrip(ctx, rx, ry, rw, '#facc15');
    } else if (mode === 'auto8-gt3rs') {
      // Porsche 911 GT3 RS symmetric 5-dial overlapping cluster with stitched Alcantara binnacle
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(rx + 16, ry + 56, rw - 32, rh - 72, 12);
      ctx.fillStyle = '#0c0e14';
      ctx.fill();
      if (carbonPat) {
        ctx.fillStyle = carbonPat;
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.24)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();

      const podY = ry + rh * 0.56;
      const sr = r * 0.70;
      this._drawDial(ctx, cx - rw * 0.355, podY + rh * 0.02, sr, this.boost, '#ef4444', '#ef4444', 'OIL PSI', 120, {
        bgCol: '#11161f', scaleDiv: 4, compact: true,
      });
      this._drawDial(ctx, cx - rw * 0.195, podY, sr * 1.14, this.rpm * 0.92, '#ef4444', '#f8fafc', 'MPH', 200, {
        bgCol: '#11161f', scaleDiv: 5, scaleUnit: 1, redStart: 0.88,
      });
      this._drawDial(ctx, cx + rw * 0.355, podY + rh * 0.02, sr, this.bands[10], '#38bdf8', '#f8fafc', 'WATER °F', 250, {
        bgCol: '#11161f', scaleDiv: 4, compact: true,
      });
      this._drawDial(ctx, cx + rw * 0.195, podY, sr * 1.14, this.highLoad, '#f59e0b', '#ef4444', 'G-LOAD', 20, {
        bgCol: '#11161f', scaleDiv: 5, scaleUnit: 10, redStart: 0.82,
      });
      // Center dial drawn last for authentic Porsche overlapping pod bezel
      this._drawDial(ctx, cx, podY - rh * 0.02, r * 1.16, this.rpm, '#f59e0b', '#ef4444', '9000 RPM', 9000, {
        lightFace: true, bezelFinish: 'chrome', scaleDiv: 9, scaleUnit: 1000, redStart: 0.88,
      });
      this._drawShiftStrip(ctx, rx, ry, rw, '#f59e0b');
    } else if (mode === 'auto8-huayra') {
      // Pagani Huayra billet-aluminum Swiss horological chronographs + smooth integrated gear rings
      const podY = ry + rh * 0.54;
      for (const side of [-1, 1]) {
        const px = cx + side * rw * 0.27;
        ctx.save();
        ctx.translate(px, podY);
        ctx.rotate(this.gearPhase * side);
        ctx.strokeStyle = 'rgba(56,189,248,0.42)';
        ctx.lineWidth = 5;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.arc(0, 0, r * 1.13, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      this._drawDial(ctx, cx - rw * 0.27, podY, r * 1.0, this.rpm, '#38bdf8', '#f8fafc', 'RPM x1000', 8500, {
        bgCol: '#121824', bezelFinish: 'chrome', scaleDiv: 8, scaleUnit: 1000, redStart: 0.82,
      });
      this._drawDial(ctx, cx + rw * 0.27, podY, r * 1.0, this.boost, '#38bdf8', '#ef4444', 'MPH', 240, {
        bgCol: '#121824', bezelFinish: 'chrome', scaleDiv: 6, scaleUnit: 1, redStart: 0.85,
      });
      const sw = rw * 0.19;
      const sx = cx - sw * 0.5;
      const sy = ry + 62;
      const sh = rh - 86;
      ctx.fillStyle = '#040812';
      ctx.beginPath();
      ctx.roundRect(sx, sy, sw, sh, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(148,163,184,0.42)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      const bw = (sw - 18) / 12;
      for (let i = 0; i < 12; i++) {
        const bh = this.bands[i * 2] * (sh - 34);
        const bg = ctx.createLinearGradient(0, sy + sh - bh - 12, 0, sy + sh - 12);
        bg.addColorStop(0, '#bae6fd');
        bg.addColorStop(0.5, '#38bdf8');
        bg.addColorStop(1, '#0284c7');
        ctx.fillStyle = bg;
        ctx.fillRect(sx + 9 + i * bw, sy + sh - bh - 12, Math.max(2, bw - 3), bh);
      }
      ctx.font = `700 9px ${MONO_FONT}`;
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'center';
      ctx.fillText('AMG V12 · TELEMETRIA', cx, sy + 16);
    } else if (mode === 'auto8-mclarenf1') {
      // McLaren F1 GTR dead-center S70/2 V12 tach flanked by symmetric proportional gold-foil telemetry panels
      const pad = rw * 0.036;
      const panelW = rw * 0.26;
      const py = ry + 66;
      const ph = rh - 92;
      for (let side = 0; side < 2; side++) {
        const px = side === 0 ? rx + pad : rx + rw - pad - panelW;
        ctx.fillStyle = '#0b0c10';
        ctx.beginPath();
        ctx.roundRect(px, py, panelW, ph, 8);
        ctx.fill();
        if (carbonPat) {
          ctx.save();
          ctx.clip();
          ctx.fillStyle = carbonPat;
          ctx.fillRect(px, py, panelW, ph);
          ctx.restore();
        }
        ctx.strokeStyle = 'rgba(249, 115, 22, 0.40)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        const cols = 10;
        const bw = (panelW - 22) / cols;
        for (let b = 0; b < cols; b++) {
          const val = this.bands[side === 0 ? b : b + 12];
          const bh = val * (ph - 44);
          ctx.fillStyle = val > 0.72 ? '#fde047' : '#f97316';
          ctx.fillRect(px + 11 + b * bw, py + ph - 14 - bh, Math.max(3, bw - 4), bh);
        }
        ctx.font = `700 9.5px ${MONO_FONT}`;
        ctx.fillStyle = '#fdba74';
        ctx.textAlign = 'center';
        ctx.fillText(side === 0 ? 'GOLD FOIL BAY THERMAL' : 'AERO DOWNFORCE LOAD', px + panelW * 0.5, py + 19);
      }
      this._drawDial(ctx, cx, ry + rh * 0.55, r * 1.18, this.rpm, '#f97316', '#f97316', 'BMW S70 RPM', 8500, {
        bgCol: '#090a0e', bezelFinish: 'brass', scaleDiv: 8, scaleUnit: 1000, redStart: 0.82,
      });
      this._drawShiftStrip(ctx, rx, ry, rw, '#f97316');
    } else if (mode === 'auto8-r34mfd') {
      // Xanavi Nismo R34 GT-R Multi-Function Display LCD with carbon bezel & 4-channel sub-telemetry sidebar
      const sx = rx + 26, sy = ry + 50, sw = rw - 52, sh = rh - 74;
      // Outer carbon-fiber MFD dash surround
      ctx.save();
      ctx.fillStyle = '#070a10';
      ctx.beginPath();
      ctx.roundRect(sx - 6, sy - 6, sw + 12, sh + 12, 10);
      ctx.fill();
      if (carbonPat) {
        ctx.fillStyle = carbonPat;
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(148,163,184,0.28)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Recessed matte blue-black TFT panel
      const lcdG = ctx.createLinearGradient(sx, sy, sx, sy + sh);
      lcdG.addColorStop(0, '#041422');
      lcdG.addColorStop(0.5, '#030d18');
      lcdG.addColorStop(1, '#020810');
      ctx.fillStyle = lcdG;
      ctx.beginPath();
      ctx.roundRect(sx, sy, sw, sh, 7);
      ctx.fill();
      ctx.strokeStyle = 'rgba(56,189,248,0.38)';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Left Nismo 4-channel real-time engine bar monitors (BOOST / OIL / H2O / TORQ)
      const sideW = Math.min(185, sw * 0.25);
      const specX = sx + sideW + 14;
      const specW = sw - sideW - 28;
      ctx.fillStyle = 'rgba(8, 22, 38, 0.72)';
      ctx.beginPath();
      ctx.roundRect(sx + 10, sy + 36, sideW - 8, sh - 48, 5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(56,189,248,0.20)';
      ctx.lineWidth = 1;
      ctx.stroke();

      const chs = [
        { lbl: 'BOOST', val: this.boost, txt: `${(this.boost * 26.8).toFixed(1)} PSI`, col: '#38bdf8' },
        { lbl: 'TORQ', val: this.rpm * 0.88 + this.boost * 0.12, txt: `${Math.round((this.rpm * 0.88 + this.boost * 0.12) * 52)}% F`, col: '#fbbf24' },
        { lbl: 'OIL P', val: 0.35 + this.rpm * 0.55, txt: `${Math.round(35 + this.rpm * 65)} PSI`, col: '#22c55e' },
        { lbl: 'INJ', val: this.highLoad, txt: `${(this.highLoad * 95).toFixed(0)}%`, col: '#f43f5e' },
      ];
      const chStep = (sh - 62) / chs.length;
      for (let c = 0; c < chs.length; c++) {
        const ch = chs[c];
        const cyRow = sy + 48 + c * chStep;
        ctx.font = `700 9.5px ${MONO_FONT}`;
        ctx.fillStyle = '#94a3b8';
        ctx.textAlign = 'left';
        ctx.fillText(ch.lbl, sx + 18, cyRow + 10);
        ctx.fillStyle = '#e2e8f0';
        ctx.textAlign = 'right';
        ctx.fillText(ch.txt, sx + sideW - 6, cyRow + 10);
        const barW = sideW - 24;
        ctx.fillStyle = 'rgba(15,23,42,0.9)';
        ctx.fillRect(sx + 18, cyRow + 16, barW, 8);
        ctx.fillStyle = ch.col;
        ctx.fillRect(sx + 18, cyRow + 16, barW * Math.min(1, Math.max(0.03, ch.val)), 8);
      }

      // Main right-side segmented FFT telemetry analyzer
      ctx.strokeStyle = 'rgba(56,189,248,0.12)';
      ctx.lineWidth = 1;
      for (let g = 1; g < 4; g++) {
        const gy = sy + 40 + (g / 4) * (sh - 62);
        ctx.beginPath(); ctx.moveTo(specX, gy); ctx.lineTo(specX + specW, gy); ctx.stroke();
      }
      const bw = specW / 24;
      const maxH = sh - 66;
      const segs = 14;
      const segStep = maxH / segs;
      for (let i = 0; i < 24; i++) {
        const lit = Math.round(this.bands[i] * segs);
        const pk = Math.min(segs - 1, Math.round(this.peaks[i] * segs));
        const bx = specX + i * bw + 1.5;
        const barW = Math.max(3, bw - 3.5);
        for (let s = 0; s < segs; s++) {
          const isLit = s < lit || (s === pk && this.peaks[i] > 0.03);
          ctx.fillStyle = isLit
            ? (s >= 11 ? '#ef4444' : s >= 7 ? '#fbbf24' : '#38bdf8')
            : 'rgba(56, 189, 248, 0.08)';
          ctx.fillRect(bx, sy + sh - 18 - (s + 1) * segStep, barW, Math.max(1.8, segStep - 2.2));
        }
      }
      ctx.font = `800 11.5px ${MONO_FONT}`;
      ctx.fillStyle = '#7dd3fc';
      ctx.textAlign = 'center';
      ctx.fillText(`RB26DETT ATTESA E-TS PRO  ·  ${Math.round(this.rpm * 8500)} RPM  ·  ${(this.boost * 26.8).toFixed(1)} PSI`, cx, sy + 24);
      ctx.restore();
    } else if (mode === 'auto8-lfa') {
      // -----------------------------------------------------------------------
      // 2012 LEXUS LFA V10 — WOVEN CARBON/ALCANTARA COWL + PHYSICALLY SLIDING TFT BEZEL RING
      // -----------------------------------------------------------------------
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(rx + 6, ry + 42, rw - 12, rh - 48, 10);
      ctx.clip();
      const lfaBg = ctx.createLinearGradient(rx, ry + 42, rx, ry + rh);
      lfaBg.addColorStop(0, '#121824');
      lfaBg.addColorStop(0.28, '#0b0f17');
      lfaBg.addColorStop(1, '#04060b');
      ctx.fillStyle = lfaBg;
      ctx.fillRect(rx + 4, ry + 30, rw - 8, rh - 26);
      if (carbonPat) {
        ctx.fillStyle = carbonPat;
        ctx.fillRect(rx + 6, ry + 42, rw - 12, rh - 48);
      }
      // Sculpted upper Alcantara binnacle eyebrow highlight
      const browG = ctx.createRadialGradient(cx, ry + 56, 20, cx, ry + 64, rw * 0.48);
      browG.addColorStop(0, 'rgba(56, 189, 248, 0.14)');
      browG.addColorStop(0.6, 'rgba(30, 41, 59, 0.08)');
      browG.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = browG;
      ctx.fillRect(rx + 6, ry + 42, rw - 12, rh * 0.30);
      ctx.restore();

      // Recessed matte pitch-black TFT screen bay cleanly nested inside the Alcantara & carbon cowl
      const bayW = rw * 0.74;
      const bayH = rh * 0.66;
      const bayX = cx - bayW * 0.5;
      const bayY = ry + rh * 0.22;
      ctx.save();
      ctx.fillStyle = '#03060c';
      ctx.beginPath();
      ctx.roundRect(bayX, bayY, bayW, bayH, 16);
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.36)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.clip();

      // Machined horizontal titanium slide rails behind the motorized LFA bezel ring
      const tcy = bayY + bayH * 0.52;
      for (const railOff of [-bayH * 0.37, bayH * 0.37]) {
        const railG = ctx.createLinearGradient(bayX, tcy + railOff - 4, bayX, tcy + railOff + 4);
        railG.addColorStop(0, '#1e293b');
        railG.addColorStop(0.45, '#94a3b8');
        railG.addColorStop(1, '#0f172a');
        ctx.fillStyle = railG;
        ctx.fillRect(bayX + 18, tcy + railOff - 3, bayW - 36, 6);
      }

      // Smooth physically-actuated horizontal shift: ring slides rightward on high RPM to expose left telemetry!
      const slideFrac = Math.max(0, Math.min(1, (this.rpm - 0.32) * 1.65));
      const slidePx = slideFrac * bayW * 0.14;
      const tcx = cx + slidePx;
      const rr = Math.min(bayH * 0.41, bayW * 0.21);

      // Left TFT Auxiliary Telemetry Wing (widens cleanly as motorized bezel ring slides right!)
      const leftW = Math.max(bayW * 0.20, (tcx - rr - 20) - (bayX + 16));
      const wingH = bayH * 0.76;
      const wingY = bayY + bayH * 0.12;
      ctx.fillStyle = 'rgba(6, 14, 26, 0.90)';
      ctx.beginPath();
      ctx.roundRect(bayX + 14, wingY, leftW, wingH, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.26)';
      ctx.lineWidth = 1;
      ctx.stroke();
      const lCols = 10;
      const lbw = (leftW - 18) / lCols;
      for (let i = 0; i < lCols; i++) {
        const val = this.bands[i];
        const bh = val * (wingH - 36);
        ctx.fillStyle = val > 0.78 ? '#ef4444' : '#22d3ee';
        ctx.fillRect(bayX + 23 + i * lbw, wingY + wingH - 12 - bh, Math.max(2.5, lbw - 3), bh);
      }
      ctx.font = `700 8.5px ${MONO_FONT}`;
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'center';
      ctx.fillText(slideFrac > 0.35 ? 'SPORT · SPECTRUM' : '1LR-GUE · SPECTRUM', bayX + 14 + leftW * 0.5, wingY + 15);

      // Right TFT Wing (harmonic load + oil/water bar)
      const rightX = tcx + rr + 18;
      const rightW = (bayX + bayW - 14) - rightX;
      if (rightW > 46) {
        ctx.fillStyle = 'rgba(6, 14, 26, 0.90)';
        ctx.beginPath();
        ctx.roundRect(rightX, wingY, rightW, wingH, 8);
        ctx.fill();
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.26)';
        ctx.stroke();
        const rCols = 6;
        const rbw = (rightW - 14) / rCols;
        for (let i = 0; i < rCols; i++) {
          const val = this.bands[16 + i * 2];
          const bh = val * (wingH - 36);
          ctx.fillStyle = '#f97316';
          ctx.fillRect(rightX + 7 + i * rbw, wingY + wingH - 12 - bh, Math.max(2, rbw - 3), bh);
        }
        ctx.font = `700 8px ${MONO_FONT}`;
        ctx.fillStyle = '#94a3b8';
        ctx.textAlign = 'center';
        ctx.fillText('V10 LOAD', rightX + rightW * 0.5, wingY + 15);
      }

      // Motorized CNC-Machined Brushed Titanium LFA Center Bezel Ring + Carriage Brackets
      ctx.fillStyle = '#475569';
      ctx.fillRect(tcx - 10, tcy - bayH * 0.38, 20, bayH * 0.76);
      const inRed = this.rpm > 0.78;
      const ringGlow = inRed ? '#ef4444' : (this.rpm > 0.62 ? '#f59e0b' : '#38bdf8');
      const bezG = ctx.createLinearGradient(tcx - rr, tcy - rr, tcx + rr, tcy + rr);
      bezG.addColorStop(0, '#f8fafc');
      bezG.addColorStop(0.32, '#475569');
      bezG.addColorStop(0.68, '#cbd5e1');
      bezG.addColorStop(1, '#1e293b');
      ctx.fillStyle = bezG;
      ctx.beginPath();
      ctx.arc(tcx, tcy, rr + 8.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#030711';
      ctx.beginPath();
      ctx.arc(tcx, tcy, rr, 0, Math.PI * 2);
      ctx.fill();

      // Dynamic LFA Redline Halo Flood inside ring when approaching 9000 RPM
      if (this.rpm > 0.60) {
        const haloG = ctx.createRadialGradient(tcx, tcy, rr * 0.2, tcx, tcy, rr);
        haloG.addColorStop(0, 'rgba(0,0,0,0)');
        haloG.addColorStop(0.75, inRed ? 'rgba(239, 68, 68, 0.26)' : 'rgba(245, 158, 11, 0.16)');
        haloG.addColorStop(1, inRed ? 'rgba(239, 68, 68, 0.45)' : 'rgba(245, 158, 11, 0.25)');
        ctx.fillStyle = haloG;
        ctx.beginPath();
        ctx.arc(tcx, tcy, rr, 0, Math.PI * 2);
        ctx.fill();
      }

      // Segmented 9000 RPM Digital Tachometer Arc + Crisp Numerals
      const sweepStart = 0.74 * Math.PI;
      const totalSweep = 1.52 * Math.PI;
      const sweepEnd = sweepStart + this.rpm * totalSweep;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.arc(tcx, tcy, rr * 0.82, sweepStart, sweepStart + totalSweep);
      ctx.stroke();

      ctx.strokeStyle = ringGlow;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.arc(tcx, tcy, rr * 0.82, sweepStart, sweepEnd);
      ctx.stroke();

      for (let t = 0; t <= 9; t++) {
        const a = sweepStart + (t / 9) * totalSweep;
        const tx = tcx + Math.cos(a) * rr * 0.64;
        const ty = tcy + Math.sin(a) * rr * 0.64;
        ctx.font = `700 ${Math.max(8, Math.round(rr * 0.13))}px ${MONO_FONT}`;
        ctx.fillStyle = t >= 8 ? '#ef4444' : '#cbd5e1';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(t), tx, ty);
      }
      ctx.textBaseline = 'alphabetic';

      // Center Gear Box + Digital MPH + concise RPM (positioned cleanly clear of '0' & '9' numerals)
      const gear = 1 + Math.min(5, Math.floor(this.rpm * 6));
      ctx.font = `900 ${Math.max(24, Math.round(rr * 0.42))}px ${MONO_FONT}`;
      ctx.fillStyle = inRed ? '#fca5a5' : '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(String(gear), tcx, tcy + rr * 0.06);
      ctx.font = `800 ${Math.max(10, Math.round(rr * 0.16))}px ${MONO_FONT}`;
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(`${Math.round(this.rpm * 202)} MPH`, tcx, tcy + rr * 0.30);
      ctx.font = `700 ${Math.max(8, Math.round(rr * 0.105))}px ${MONO_FONT}`;
      ctx.fillStyle = ringGlow;
      ctx.fillText(`${Math.round(this.rpm * 9000)} RPM`, tcx, tcy + rr * 0.74);
      ctx.restore();
    } else if (mode === 'auto8-countach') {
      // -----------------------------------------------------------------------
      // 1985 LAMBORGHINI COUNTACH LP5000 QV — DEAD-CENTER SYMMETRIC WEDGE DASH
      // Procedural stitched Italian pebble-grain leather surround + centered
      // Bertone matte-black gauge fascia + Veglia Borletti 200 MPH & 9000 RPM +
      // 4 aux gauges + authentic rectangular Italian warning check-panel + V12 EQ
      // -----------------------------------------------------------------------
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(rx + 6, ry + 42, rw - 12, rh - 48, 10);
      ctx.clip();
      const cBg = ctx.createLinearGradient(rx, ry + 42, rx, ry + rh);
      cBg.addColorStop(0, '#1e1612');
      cBg.addColorStop(0.24, '#100d0c');
      cBg.addColorStop(1, '#060506');
      ctx.fillStyle = cBg;
      ctx.fillRect(rx + 4, ry + 32, rw - 8, rh - 30);
      if (leatherPat) {
        ctx.fillStyle = leatherPat;
        ctx.fillRect(rx + 6, ry + 42, rw - 12, rh - 48);
      }
      // Warm amber sunset reflection grazing upper Bertone leather cowl
      const ambG = ctx.createRadialGradient(cx, ry + 54, 18, cx, ry + 64, rw * 0.52);
      ambG.addColorStop(0, 'rgba(251, 146, 60, 0.15)');
      ambG.addColorStop(0.55, 'rgba(180, 83, 9, 0.055)');
      ambG.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = ambG;
      ctx.fillRect(rx + 6, ry + 42, rw - 12, rh * 0.34);
      // Fine saddle-leather stitched seam accents down flanking side bolsters
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.28)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(rx + 28, ry + 48); ctx.lineTo(rx + 18, ry + rh - 14);
      ctx.moveTo(rx + rw - 28, ry + 48); ctx.lineTo(rx + rw - 18, ry + rh - 14);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      const bTop = ry + 50;
      const bBot = ry + rh - 18;
      const bTopHalf = rw * 0.425;
      const bBotHalf = rw * 0.468;

      // 1. Symmetric Trapezoidal Stitched Black Leather Wedge Hood Bezel (perfectly centered on cx)
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx - bTopHalf, bTop);
      ctx.lineTo(cx + bTopHalf, bTop);
      ctx.lineTo(cx + bBotHalf, bBot);
      ctx.lineTo(cx - bBotHalf, bBot);
      ctx.closePath();
      const hoodG = ctx.createLinearGradient(cx, bTop, cx, bBot);
      hoodG.addColorStop(0, 'rgba(28, 28, 34, 0.94)');
      hoodG.addColorStop(0.16, 'rgba(12, 13, 17, 0.96)');
      hoodG.addColorStop(1, 'rgba(5, 6, 8, 0.98)');
      ctx.fillStyle = hoodG;
      ctx.fill();
      if (leatherPat) {
        ctx.save();
        ctx.clip();
        ctx.fillStyle = leatherPat;
        ctx.fillRect(cx - bBotHalf, bTop, bBotHalf * 2, bBot - bTop);
        ctx.restore();
      }
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.46)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Inner recessed matte-anodized Bertone aluminum gauge fascia (strictly symmetric)
      const inTop = bTop + 12;
      const inBot = bBot - 10;
      const inTopHalf = bTopHalf - 16;
      const inBotHalf = bBotHalf - 18;
      ctx.beginPath();
      ctx.moveTo(cx - inTopHalf, inTop);
      ctx.lineTo(cx + inTopHalf, inTop);
      ctx.lineTo(cx + inBotHalf, inBot);
      ctx.lineTo(cx - inBotHalf, inBot);
      ctx.closePath();
      const fasG = ctx.createLinearGradient(cx, inTop, cx, inBot);
      fasG.addColorStop(0, '#090b0f');
      fasG.addColorStop(0.5, '#050609');
      fasG.addColorStop(1, '#080a0e');
      ctx.fillStyle = fasG;
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Authentic Countach orange double-stitching along top binnacle brow
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.42)';
      ctx.lineWidth = 1.05;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(cx - bTopHalf + 14, bTop + 5);
      ctx.lineTo(cx + bTopHalf - 14, bTop + 5);
      ctx.stroke();
      ctx.setLineDash([]);

      // 2. Twin Primary Recessed Veglia Borletti Orange-on-Black Dials (U.S. Imperial, proportional ultrawide scaling)
      const mainR = Math.min(rw * 0.148, rh * 0.324);
      const mainOffX = rw * 0.278;
      const mainY = (inTop + inBot) * 0.51;
      const speedVal = Math.min(1, this.rpm * 0.94 + this.boost * 0.06);

      this._drawDial(ctx, cx - mainOffX, mainY, mainR, speedVal, '#fb923c', '#ff5a1f', 'MPH · VEGLIA', 200, {
        bgCol: '#050507',
        scaleDiv: 5,
        scaleUnit: 1,
        redStart: 0.85,
        tickColor: '#fb923c',
        numColor: '#fdba74',
        odometer: '019854',
      });
      this._drawDial(ctx, cx + mainOffX, mainY, mainR, this.rpm, '#fb923c', '#ff5a1f', 'RPM x1000', 9000, {
        bgCol: '#050507',
        scaleDiv: 9,
        scaleUnit: 1000,
        redStart: 0.82,
        tickColor: '#fb923c',
        numColor: '#fdba74',
      });

      // 3. Four Symmetric Center Auxiliary Veglia Gauges (2x2 grid dead-center between primary pods, U.S. Imperial)
      const auxR = Math.min(mainR * 0.34, rw * 0.049);
      const auxGapX = Math.min((mainOffX - mainR * 1.12) - auxR * 1.16, auxR * 1.38);
      const auxY1 = inTop + (inBot - inTop) * 0.24;
      const auxY2 = inTop + (inBot - inTop) * 0.49;

      this._drawDial(ctx, cx - auxGapX, auxY1, auxR, this.boost, '#fb923c', '#fb923c', 'OIL PSI', 120, {
        bgCol: '#050507', scaleDiv: 4, compact: true, tickColor: '#fb923c', numColor: '#fdba74',
      });
      this._drawDial(ctx, cx + auxGapX, auxY1, auxR, this.highLoad, '#fb923c', '#fb923c', 'OIL °F', 300, {
        bgCol: '#050507', scaleDiv: 4, compact: true, tickColor: '#fb923c', numColor: '#fdba74',
      });
      this._drawDial(ctx, cx - auxGapX, auxY2, auxR, 0.42 + this.rpm * 0.45, '#fb923c', '#fb923c', 'H2O °F', 250, {
        bgCol: '#050507', scaleDiv: 4, compact: true, tickColor: '#fb923c', numColor: '#fdba74',
      });
      this._drawDial(ctx, cx + auxGapX, auxY2, auxR, 0.55 + this.bands[6] * 0.35, '#fb923c', '#fb923c', 'VOLT', 16, {
        bgCol: '#050507', scaleDiv: 4, compact: true, tickColor: '#fb923c', numColor: '#fdba74',
      });

      // 4. Authentic 1985 Countach Square Colored Warning Check-Panel Strip (between aux dials & EQ)
      const chkW = (mainOffX - mainR) * 1.66;
      const chkH = Math.max(16, Math.round(rh * 0.025));
      const chkX = cx - chkW * 0.5;
      const chkY = inTop + (inBot - inTop) * 0.64;
      const lamps = [
        { lbl: 'OIL', col: '#ef4444', lit: this.boost > 0.72 },
        { lbl: 'GEN', col: '#ef4444', lit: false },
        { lbl: 'FAN', col: '#22c55e', lit: this.rpm > 0.30 },
        { lbl: 'HI-B', col: '#38bdf8', lit: this.highLoad > 0.52 },
        { lbl: 'FUEL', col: '#f59e0b', lit: this.boost > 0.55 },
        { lbl: 'BRK', col: '#ef4444', lit: this.rpm > 0.84 },
      ];
      const lStep = chkW / lamps.length;
      for (let i = 0; i < lamps.length; i++) {
        const lx = chkX + i * lStep + 1.5;
        const lw = lStep - 3;
        ctx.fillStyle = lamps[i].lit ? lamps[i].col : 'rgba(20, 24, 32, 0.92)';
        ctx.fillRect(lx, chkY, lw, chkH);
        if (lamps[i].lit) {
          const lg = ctx.createLinearGradient(lx, chkY, lx, chkY + chkH);
          lg.addColorStop(0, 'rgba(255,255,255,0.28)');
          lg.addColorStop(0.5, 'rgba(255,255,255,0)');
          lg.addColorStop(1, 'rgba(0,0,0,0.22)');
          ctx.fillStyle = lg;
          ctx.fillRect(lx, chkY, lw, chkH);
        }
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
        ctx.lineWidth = 0.8;
        ctx.strokeRect(lx, chkY, lw, chkH);
        ctx.font = `800 ${Math.max(7, Math.round(chkH * 0.48))}px ${MONO_FONT}`;
        ctx.fillStyle = lamps[i].lit ? '#020408' : 'rgba(148, 163, 184, 0.55)';
        ctx.textAlign = 'center';
        ctx.fillText(lamps[i].lbl, lx + lw * 0.5, chkY + chkH * 0.72);
      }

      // 5. Dead-Center Symmetric 16-Band Orange/Red V12 Acoustic Bargraph Strip (lower center bridge)
      const eqW = chkW;
      const eqH = Math.max(34, (inBot - (chkY + chkH)) - 16);
      const eqX = cx - eqW * 0.5;
      const eqY = inBot - eqH - 8;
      ctx.fillStyle = '#030406';
      ctx.beginPath();
      ctx.roundRect(eqX, eqY, eqW, eqH, 5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.36)';
      ctx.lineWidth = 1;
      ctx.stroke();

      const nBars = 16;
      const segRows = 8;
      const innerPad = 8;
      const barStep = (eqW - innerPad * 2) / nBars;
      const barW = Math.max(3, barStep - 3);
      const segStep = (eqH - 12) / segRows;
      const segH = Math.max(1.6, segStep - 1.4);
      for (let i = 0; i < nBars; i++) {
        const val = this.bands[i * 2];
        const lit = Math.round(val * segRows);
        const pk = Math.min(segRows - 1, Math.round(this.peaks[i * 2] * segRows));
        const bx = eqX + innerPad + i * barStep + (barStep - barW) * 0.5;
        for (let s = 0; s < segRows; s++) {
          const isLit = s < lit || (s === pk && this.peaks[i * 2] > 0.03);
          ctx.fillStyle = isLit
            ? (s >= 6 ? '#ef4444' : s >= 4 ? '#fb923c' : '#f59e0b')
            : 'rgba(251, 146, 60, 0.10)';
          ctx.fillRect(bx, eqY + eqH - 6 - (s + 1) * segStep, barW, segH);
        }
      }

      // Centered header telemetry legend + Lamborghini Raging Bull Crest with generous non-overlapping gap
      const hdrText = `BERTONE V12  ·  ${Math.round(speedVal * 200)} MPH  ·  ${Math.round(this.rpm * 9000)} RPM`;
      const hdrFontPx = Math.max(10, Math.round(rh * 0.017));
      ctx.font = `800 ${hdrFontPx}px ${MONO_FONT}`;
      const hdrW = ctx.measureText(hdrText).width;
      const crestSize = Math.max(10, Math.round(hdrFontPx * 0.95));
      const crestGap = 12;
      const totalHdrW = crestSize * 2 + crestGap + hdrW;
      const startHdrX = cx - totalHdrW * 0.5;
      drawAutoCrest(ctx, 'lamborghini', startHdrX + crestSize, inTop + 14, crestSize);
      ctx.fillStyle = '#fb923c';
      ctx.textAlign = 'left';
      ctx.fillText(hdrText, startHdrX + crestSize * 2 + crestGap, inTop + 18);
      ctx.restore();
    } else if (mode === 'auto8-valkyrie') {
      // Aston Martin Valkyrie Sculpted Carbon-Fiber F1 Steering Wheel + Rotary Dials + Cosworth V12 11.1k OLED
      const wheelW = rw * 0.86;
      const wheelH = rh - 66;
      const wx = cx - wheelW * 0.5;
      const wy = ry + 48;

      ctx.save();
      // Sculpted carbon-fiber butterfly F1 yoke body
      ctx.beginPath();
      ctx.roundRect(wx, wy, wheelW, wheelH, 24);
      const wG = ctx.createLinearGradient(wx, wy, wx, wy + wheelH);
      wG.addColorStop(0, '#171d26');
      wG.addColorStop(0.5, '#0b0e14');
      wG.addColorStop(1, '#06080c');
      ctx.fillStyle = wG;
      ctx.fill();
      if (carbonPat) {
        ctx.save();
        ctx.clip();
        ctx.fillStyle = carbonPat;
        ctx.fillRect(wx, wy, wheelW, wheelH);
        ctx.restore();
      }
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.36)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Flanking sculpted Alcantara thumb grips & anodized CNC rotary encoders (TC / ERS / DIFF / MAP)
      const gripW = wheelW * 0.13;
      const rotaryColors = ['#22c55e', '#facc15', '#38bdf8', '#ef4444'];
      const rotaryLbls = ['TC', 'ERS', 'DIFF', 'MAP'];
      for (let side = 0; side < 2; side++) {
        const gx = side === 0 ? wx + 12 : wx + wheelW - gripW - 12;
        ctx.fillStyle = '#090b10';
        ctx.beginPath();
        ctx.roundRect(gx, wy + 18, gripW, wheelH - 36, 14);
        ctx.fill();
        ctx.strokeStyle = 'rgba(148,163,184,0.22)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // 2 CNC anodized rotary switches per side
        for (let k = 0; k < 2; k++) {
          const idx = side * 2 + k;
          const kx = gx + gripW * 0.5;
          const ky = wy + wheelH * (k === 0 ? 0.34 : 0.68);
          const kr = Math.min(18, gripW * 0.28);
          const knG = ctx.createRadialGradient(kx - kr * 0.3, ky - kr * 0.3, 1, kx, ky, kr);
          knG.addColorStop(0, rotaryColors[idx]);
          knG.addColorStop(0.65, '#1e293b');
          knG.addColorStop(1, '#090b10');
          ctx.fillStyle = knG;
          ctx.beginPath();
          ctx.arc(kx, ky, kr, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = rotaryColors[idx];
          ctx.lineWidth = 1.4;
          ctx.stroke();
          // Indicator notch
          const notchA = -Math.PI * 0.5 + (k === 0 ? this.rpm : this.boost) * 1.8 - 0.9;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(kx, ky);
          ctx.lineTo(kx + Math.cos(notchA) * kr * 0.78, ky + Math.sin(notchA) * kr * 0.78);
          ctx.stroke();
          ctx.font = `700 8px ${MONO_FONT}`;
          ctx.fillStyle = '#94a3b8';
          ctx.textAlign = 'center';
          ctx.fillText(rotaryLbls[idx], kx, ky + kr + 11);
        }
      }

      // Recessed center OLED telemetry screen
      const sx = wx + gripW + 26;
      const sw = wheelW - (gripW + 26) * 2;
      const sy = wy + 16;
      const sh = wheelH - 32;
      ctx.fillStyle = '#030806';
      ctx.beginPath();
      ctx.roundRect(sx, sy, sw, sh, 10);
      ctx.fill();
      ctx.strokeStyle = 'rgba(34,197,94,0.42)';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Glowing 16-LED Cosworth 11.1k RPM shift strip
      const ledStep = (sw - 36) / 16;
      for (let i = 0; i < 16; i++) {
        const lit = (i / 15) < this.rpm;
        const col = i > 11 ? '#ef4444' : i > 6 ? '#22d3ee' : '#22c55e';
        const lx = sx + 18 + i * ledStep;
        if (lit) {
          ctx.fillStyle = col + '36';
          ctx.fillRect(lx - 2, sy + 9, ledStep, 16);
        }
        ctx.fillStyle = lit ? col : '#122019';
        ctx.fillRect(lx, sy + 12, ledStep - 4, 10);
      }

      // Segmented OLED harmonic spectrum
      const bw = (sw - 40) / 24;
      const maxH = sh - 82;
      const segs = 12;
      const segStep = maxH / segs;
      for (let i = 0; i < 24; i++) {
        const lit = Math.round(this.bands[i] * segs);
        const bx = sx + 20 + i * bw;
        for (let s = 0; s < segs; s++) {
          ctx.fillStyle = s < lit ? (i > 18 ? '#22d3ee' : s > 9 ? '#fde047' : '#22c55e') : 'rgba(34,197,94,0.08)';
          ctx.fillRect(bx, sy + sh - 18 - (s + 1) * segStep, Math.max(3, bw - 4.5), Math.max(1.8, segStep - 2.2));
        }
      }
      ctx.font = `800 11.5px ${MONO_FONT}`;
      ctx.fillStyle = '#86efac';
      ctx.textAlign = 'center';
      ctx.fillText(`COSWORTH V12 · ERS ${(this.boost * 100).toFixed(0)}% · ${Math.round(this.rpm * 11100)} RPM`, cx, sy + 44);
      ctx.restore();
    } else if (mode === 'auto8-tourbillon') {
      // Bugatti Tourbillon skeletonized Swiss horological titanium bridge + jewel bearings & chamfered escapement
      const podY = ry + rh * 0.54;
      const brW = rw * 0.72;
      ctx.save();
      // Beveled CNC titanium structural bridge bar
      const brG = ctx.createLinearGradient(cx, podY - 12, cx, podY + 12);
      brG.addColorStop(0, '#e2e8f0');
      brG.addColorStop(0.5, '#64748b');
      brG.addColorStop(1, '#1e293b');
      ctx.fillStyle = brG;
      ctx.beginPath();
      ctx.roundRect(cx - brW * 0.5, podY - 9, brW, 18, 9);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.34)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Synthetic ruby horological jewel bearings along bridge
      for (const jOff of [-rw * 0.145, rw * 0.145]) {
        const jg = ctx.createRadialGradient(cx + jOff - 1.5, podY - 1.5, 0.8, cx + jOff, podY, 6.5);
        jg.addColorStop(0, '#fda4af');
        jg.addColorStop(0.5, '#e11d48');
        jg.addColorStop(1, '#4c0519');
        ctx.fillStyle = jg;
        ctx.beginPath();
        ctx.arc(cx + jOff, podY, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      // Rotating skeletonized brass escapement gear wheel behind center dial
      ctx.translate(cx, podY);
      ctx.rotate(this.gearPhase * 1.4);
      const gearR = r * 1.24;
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(0, 0, gearR, 0, Math.PI * 2);
      ctx.stroke();
      // Gear teeth around perimeter
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 3.2;
      for (let t = 0; t < 36; t++) {
        const a = (t / 36) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * gearR, Math.sin(a) * gearR);
        ctx.lineTo(Math.cos(a) * (gearR + 5.5), Math.sin(a) * (gearR + 5.5));
        ctx.stroke();
      }
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 2.6;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * gearR, Math.sin(a) * gearR);
        ctx.stroke();
      }
      ctx.restore();

      this._drawDial(ctx, cx - rw * 0.28, podY, r * 0.92, this.rpm, '#fbbf24', '#f8fafc', 'V16 NAT-ASP', 9500, {
        bgCol: '#0f172a', bezelFinish: 'brass', scaleDiv: 9, scaleUnit: 1000,
      });
      this._drawDial(ctx, cx, podY, r * 1.08, this.highLoad, '#fbbf24', '#fbbf24', 'MPH · HP', 275, {
        bgCol: '#161e2e', bezelFinish: 'chrome', scaleDiv: 5, scaleUnit: 1,
      });
      this._drawDial(ctx, cx + rw * 0.28, podY, r * 0.92, this.boost, '#fbbf24', '#ef4444', 'ELECTRIC HP', 800, {
        bgCol: '#0f172a', bezelFinish: 'brass', scaleDiv: 8, scaleUnit: 1,
      });
    } else {
      // auto8-f1halo — F1 Broadcast Carbon Halo Visor Telemetry Overlay
      const sx = rx + 26, sy = ry + 50, sw = rw - 52, sh = rh - 74;
      ctx.save();
      ctx.fillStyle = '#04060b';
      ctx.beginPath();
      ctx.roundRect(sx, sy, sw, sh, 10);
      ctx.fill();
      ctx.clip();

      // Subtle visor perspective speed-tunnel horizon lines
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
      ctx.lineWidth = 1;
      for (let k = -4; k <= 4; k++) {
        ctx.beginPath();
        ctx.moveTo(cx + k * 24, sy + sh * 0.34);
        ctx.lineTo(cx + k * 140, sy + sh);
        ctx.stroke();
      }

      // Sculpted Carbon-Fiber F1 Halo Arch + Red Racing Pinstripe
      ctx.strokeStyle = '#181c26';
      ctx.lineWidth = 18;
      ctx.beginPath();
      ctx.arc(cx, sy + sh + 56, sh * 1.15, Math.PI * 1.16, Math.PI * 1.84);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(239,68,68,0.68)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(cx, sy + sh + 56, sh * 1.15 - 8, Math.PI * 1.17, Math.PI * 1.83);
      ctx.stroke();

      // Live audio G-force telemetry waveform
      const tL = data?.timeL || data?.waveMain;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let i = 0; i < 64; i++) {
        const u = i / 63;
        const samp = tL && tL.length ? tL[Math.floor(u * (tL.length - 1))] : 0;
        const wy = sy + sh * 0.36 + samp * 36 * (0.4 + this.rpm);
        if (i === 0) ctx.moveTo(sx + 24 + u * (sw - 48), wy);
        else ctx.lineTo(sx + 24 + u * (sw - 48), wy);
      }
      ctx.stroke();

      // 32-band segmented ERS/Aero harmonic spectrum
      const bw = (sw - 48) / 32;
      for (let i = 0; i < 32; i++) {
        const bh = this.bands[i] * (sh * 0.42);
        const col = i > 24 ? '#ef4444' : i > 14 ? '#fbbf24' : '#38bdf8';
        ctx.fillStyle = col;
        ctx.fillRect(sx + 24 + i * bw, sy + sh - 18 - bh, Math.max(2, bw - 3), bh);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(sx + 24 + i * bw, sy + sh - 21 - this.peaks[i] * (sh * 0.42), Math.max(2, bw - 3), 2);
      }
      ctx.font = `800 12.5px ${MONO_FONT}`;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(`DRS OPEN  ·  ${Math.round(this.rpm * 13500)} RPM  ·  ${Math.round(85 + this.rpm * 135)} MPH`, cx, sy + 26);
      ctx.restore();
    }

    if (this.vfdSubMode === 1 || this.vfdSubMode === 2) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(rx, ry, rw, rh, 12);
      ctx.clip();
      ctx.globalCompositeOperation = 'lighter';
      const lg = ctx.createRadialGradient(cx, cy, 10, cx, cy, rw * 0.55);
      lg.addColorStop(0, this.vfdSubMode === 1
        ? `rgba(255, 148, 48, ${(0.10 + this.rpm * 0.08).toFixed(3)})`
        : `rgba(34, 211, 238, ${(0.10 + this.rpm * 0.08).toFixed(3)})`);
      lg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = lg;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.restore();
    }

    drawOpticalGlassOverlay(ctx, rx, ry, rw, rh, 12, 0.05);
  }
}
