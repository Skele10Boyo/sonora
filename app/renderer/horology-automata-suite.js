import { ambientBackdrop } from './ambient-backdrop.js';
import { extractLogBands } from './dynamics-tuner.js';
import { drawMachinedChassis, drawOpticalGlassOverlay, computeAdaptiveDeckRect, drawChassisShadow } from './brand-emblems.js';

const MONO = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';
const SERIF = '"Georgia", "Times New Roman", serif';

// Authentic IN-18 curved cathode digit polylines (normalized 0..1 box)
const NIXIE_GLYPHS = [
  [[0.5,0.06],[0.8,0.16],[0.84,0.5],[0.8,0.84],[0.5,0.94],[0.2,0.84],[0.16,0.5],[0.2,0.16],[0.5,0.06]], // 0
  [[0.36,0.18],[0.54,0.06],[0.54,0.94]], // 1
  [[0.2,0.24],[0.34,0.08],[0.68,0.08],[0.82,0.24],[0.78,0.44],[0.2,0.92],[0.84,0.92]], // 2
  [[0.22,0.12],[0.78,0.12],[0.52,0.46],[0.76,0.54],[0.82,0.74],[0.68,0.92],[0.32,0.92],[0.18,0.8]], // 3
  [[0.68,0.94],[0.68,0.08],[0.16,0.64],[0.86,0.64]], // 4
  [[0.78,0.08],[0.26,0.08],[0.22,0.46],[0.66,0.44],[0.82,0.62],[0.76,0.86],[0.5,0.94],[0.22,0.86]], // 5
  [[0.74,0.1],[0.46,0.08],[0.22,0.38],[0.2,0.76],[0.44,0.94],[0.74,0.88],[0.82,0.64],[0.64,0.46],[0.24,0.5]], // 6
  [[0.18,0.08],[0.84,0.08],[0.44,0.94]], // 7
  [[0.5,0.48],[0.24,0.34],[0.24,0.16],[0.5,0.06],[0.76,0.16],[0.76,0.34],[0.5,0.48],[0.2,0.64],[0.22,0.86],[0.5,0.94],[0.78,0.86],[0.8,0.64],[0.5,0.48]], // 8
  [[0.76,0.48],[0.36,0.52],[0.18,0.34],[0.26,0.12],[0.56,0.06],[0.8,0.24],[0.78,0.62],[0.54,0.92],[0.26,0.9]], // 9
];

const ROMAN = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
const ZODIAC = ['♈', '♉', '♊', '♋', '♌', '♍', '♎', '♏', '♐', '♑', '♒', '♓'];
const TEMPO_MARKS = [
  { bpm: '40', label: 'LARGO', u: 0.08 },
  { bpm: '60', label: 'LARGHETTO', u: 0.24 },
  { bpm: '76', label: 'ADAGIO', u: 0.39 },
  { bpm: '108', label: 'ANDANTE', u: 0.56 },
  { bpm: '132', label: 'ALLEGRO', u: 0.74 },
  { bpm: '176', label: 'PRESTO', u: 0.90 },
];

export class HorologyAutomataSuite {
  constructor() {
    this.time = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.showEqLine = true;

    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.toothVib = new Float32Array(32);
    this.harmX = new Float32Array(256);
    this.harmY = new Float32Array(256);
    this.harmHead = 0;

    this.cageAngle = 0;
    this.gearAngle = 0;
    this.cylAngle = 0;
    this.balancePhase = 0;
    this.pendulumPhase = 0;

    this.variants = {
      'horo-tourbillon': 0,
      'horo-astrarium': 0,
      'horo-nixie-chronometer': 0,
      'horo-antikythera': 0,
      'horo-metronome-pendulum': 0,
      'horo-music-box': 0,
    };
  }

  onAction(mode, idx) {
    if (mode in this.variants) this.variants[mode] = idx;
  }

  _updateAudio(binsOrData, dt) {
    const stats = extractLogBands(binsOrData, this.bands, this.peaks, dt, {
      minHz: 24, maxHz: 19000, attack: 38, release: 11, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;

    const vibDec = Math.exp(-dt * 7.2);
    for (let i = 0; i < 32; i++) {
      this.toothVib[i] = this.bands[i] > 0.12
        ? Math.max(this.toothVib[i], this.bands[i])
        : this.toothVib[i] * vibDec;
    }

    this.cageAngle += dt * (0.42 + this.energy * 1.9);
    this.gearAngle += dt * (0.28 + this.bass * 1.45);
    this.cylAngle += dt * (0.7 + this.mid * 1.65);
    this.balancePhase += dt * (5.6 + this.bass * 3.8);
    this.pendulumPhase += dt * (2.8 + this.bass * 1.6);

    this.harmHead = (this.harmHead + 1) % 256;
    const amp = 0.22 + this.energy * 0.78;
    this.harmX[this.harmHead] = Math.sin(this.time * 2.4 + this.bass * 1.5) * amp;
    this.harmY[this.harmHead] = Math.cos(this.time * 3.6 - this.high * 1.5) * amp;
  }

  _drawCotesDeGeneve(ctx, w, h, tint = 'dark') {
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.42, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
    if (tint === 'bronze') {
      bg.addColorStop(0, '#18140d');
      bg.addColorStop(0.55, '#0e0c08');
      bg.addColorStop(1, '#060503');
    } else if (tint === 'astral') {
      bg.addColorStop(0, '#0d1528');
      bg.addColorStop(0.6, '#070b16');
      bg.addColorStop(1, '#03050a');
    } else {
      bg.addColorStop(0, '#1c1d22');
      bg.addColorStop(0.55, '#0f1014');
      bg.addColorStop(1, '#07070a');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle vertical Côtes de Genève machined Geneva stripes
    const stripeW = 36;
    for (let x = 0; x < w; x += stripeW) {
      const sg = ctx.createLinearGradient(x, 0, x + stripeW, 0);
      sg.addColorStop(0, 'rgba(255,255,255,0.0)');
      sg.addColorStop(0.35, 'rgba(255,255,255,0.022)');
      sg.addColorStop(0.5, 'rgba(255,255,255,0.036)');
      sg.addColorStop(0.85, 'rgba(0,0,0,0.06)');
      sg.addColorStop(1, 'rgba(255,255,255,0.0)');
      ctx.fillStyle = sg;
      ctx.fillRect(x, 0, stripeW, h);
    }
  }

  _drawRubyJewel(ctx, cx, cy, r) {
    // Gold chaton setting
    const gold = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    gold.addColorStop(0, '#fef3c7');
    gold.addColorStop(0.45, '#d97706');
    gold.addColorStop(1, '#78350f');
    ctx.fillStyle = gold;
    ctx.beginPath(); ctx.arc(cx, cy, r * 1.38, 0, Math.PI * 2); ctx.fill();

    // Synthetic corundum ruby body
    const ruby = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.28, r * 0.1, cx, cy, r);
    ruby.addColorStop(0, '#ff6b9d');
    ruby.addColorStop(0.35, '#e11d48');
    ruby.addColorStop(0.8, '#881337');
    ruby.addColorStop(1, '#4c0519');
    ctx.fillStyle = ruby;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();

    // Steel pivot center & specular glint
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.28, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.arc(cx - r * 0.34, cy - r * 0.34, r * 0.2, 0, Math.PI * 2); ctx.fill();
  }

  _drawBluedScrew(ctx, cx, cy, r, angle = 0.6) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    const sg = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
    sg.addColorStop(0, '#93c5fd');
    sg.addColorStop(0.45, '#1d4ed8');
    sg.addColorStop(1, '#0f172a');
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = Math.max(1.2, r * 0.28);
    ctx.beginPath(); ctx.moveTo(-r * 0.78, 0); ctx.lineTo(r * 0.78, 0); ctx.stroke();
    ctx.restore();
  }

  _drawWatchGear(ctx, cx, cy, r, teeth, rot, palette = 'gold', spokes = 5) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);

    const outerR = r;
    const rootR = r * 0.87;
    const innerRimR = r * 0.72;
    const hubR = r * 0.22;

    const grad = ctx.createLinearGradient(-r, -r, r, r);
    if (palette === 'gold') {
      grad.addColorStop(0, '#fde68a');
      grad.addColorStop(0.35, '#d97706');
      grad.addColorStop(0.68, '#b45309');
      grad.addColorStop(1, '#fef08a');
    } else if (palette === 'steel') {
      grad.addColorStop(0, '#f1f5f9');
      grad.addColorStop(0.4, '#94a3b8');
      grad.addColorStop(0.75, '#475569');
      grad.addColorStop(1, '#e2e8f0');
    } else if (palette === 'verdigris') {
      grad.addColorStop(0, '#5eead4');
      grad.addColorStop(0.35, '#0f766e');
      grad.addColorStop(0.7, '#3f4f38');
      grad.addColorStop(1, '#115e59');
    } else {
      // aged bronze
      grad.addColorStop(0, '#d6a15c');
      grad.addColorStop(0.45, '#785028');
      grad.addColorStop(0.8, '#4a3219');
      grad.addColorStop(1, '#b07b40');
    }

    // Drop shadow for mechanical depth
    ctx.shadowColor = 'rgba(0,0,0,0.58)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;

    // Involute-style gear teeth silhouette
    ctx.beginPath();
    const step = (Math.PI * 2) / teeth;
    for (let i = 0; i < teeth; i++) {
      const a0 = i * step;
      const a1 = a0 + step * 0.16;
      const a2 = a0 + step * 0.28;
      const a3 = a0 + step * 0.56;
      const a4 = a0 + step * 0.68;
      if (i === 0) ctx.moveTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);
      else ctx.lineTo(Math.cos(a0) * rootR, Math.sin(a0) * rootR);
      ctx.lineTo(Math.cos(a1) * rootR, Math.sin(a1) * rootR);
      ctx.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
      ctx.lineTo(Math.cos(a3) * outerR, Math.sin(a3) * outerR);
      ctx.lineTo(Math.cos(a4) * rootR, Math.sin(a4) * rootR);
    }
    ctx.closePath();

    // Cut out windows between spokes (evenodd winding)
    const spokeAng = (Math.PI * 2) / spokes;
    const spokeHalf = Math.min(0.18, 0.45 / spokes);
    for (let s = 0; s < spokes; s++) {
      const sa0 = s * spokeAng + spokeHalf;
      const sa1 = (s + 1) * spokeAng - spokeHalf;
      if (sa1 > sa0 + 0.05) {
        ctx.moveTo(Math.cos(sa0) * innerRimR, Math.sin(sa0) * innerRimR);
        ctx.arc(0, 0, innerRimR, sa0, sa1, false);
        ctx.lineTo(Math.cos(sa1) * hubR, Math.sin(sa1) * hubR);
        ctx.arc(0, 0, hubR, sa1, sa0, true);
        ctx.closePath();
      }
    }
    ctx.fillStyle = grad;
    ctx.fill('evenodd');

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Chamfered rim highlight
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(0, 0, (rootR + innerRimR) * 0.5, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath(); ctx.arc(0, 0, rootR * 0.99, 0, Math.PI * 2); ctx.stroke();

    ctx.restore();
  }

  _drawNixieTube(ctx, x, y, w, h, digitIdx, energy) {
    // Brass base socket collar
    const baseH = h * 0.11;
    const baseGrad = ctx.createLinearGradient(x, y + h - baseH, x + w, y + h - baseH);
    baseGrad.addColorStop(0, '#5c3c16');
    baseGrad.addColorStop(0.35, '#d4a14c');
    baseGrad.addColorStop(0.65, '#8a5d22');
    baseGrad.addColorStop(1, '#42290e');
    ctx.fillStyle = baseGrad;
    ctx.beginPath();
    ctx.roundRect(x - 2, y + h - baseH, w + 4, baseH + 4, [3, 3, 6, 6]);
    ctx.fill();

    // Borosilicate glass dome envelope + top exhaust pip
    ctx.save();
    const domeR = w * 0.44;
    const glassGrad = ctx.createLinearGradient(x, y, x + w, y);
    glassGrad.addColorStop(0, '#16110e');
    glassGrad.addColorStop(0.2, '#0b0806');
    glassGrad.addColorStop(0.5, '#070504');
    glassGrad.addColorStop(0.85, '#120d0a');
    glassGrad.addColorStop(1, '#261c15');
    ctx.fillStyle = glassGrad;
    ctx.beginPath();
    ctx.roundRect(x, y + 6, w, h - baseH - 4, [domeR, domeR, 6, 6]);
    ctx.fill();

    // Exhaust glass pip at top
    ctx.fillStyle = '#241b15';
    ctx.beginPath();
    ctx.moveTo(x + w * 0.43, y + 7);
    ctx.quadraticCurveTo(x + w * 0.5, y - 4, x + w * 0.57, y + 7);
    ctx.fill();

    // Clip interior
    ctx.clip();

    // Warm internal neon plasma background bloom
    const glow = ctx.createRadialGradient(
      x + w * 0.5, y + h * 0.48, w * 0.06,
      x + w * 0.5, y + h * 0.48, w * 0.75
    );
    glow.addColorStop(0, `rgba(255, 115, 20, ${(0.34 + energy * 0.36).toFixed(3)})`);
    glow.addColorStop(0.55, `rgba(234, 88, 12, ${(0.12 + energy * 0.16).toFixed(3)})`);
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x, y, w, h);

    // Fine hexagonal anode wire mesh
    ctx.strokeStyle = 'rgba(255, 195, 130, 0.09)';
    ctx.lineWidth = 0.8;
    const step = 8;
    for (let my = y + 12; my < y + h - baseH; my += step) {
      ctx.beginPath();
      for (let mx = x + 4; mx < x + w - 4; mx += step) {
        const zig = ((Math.floor(mx / step) + Math.floor(my / step)) % 2) * 3;
        if (mx === x + 4) ctx.moveTo(mx, my + zig);
        else ctx.lineTo(mx, my + zig);
      }
      ctx.stroke();
    }

    // Dimmed inactive cathode wire silhouettes stacked behind
    const padX = x + w * 0.2, padY = y + h * 0.17;
    const gw = w * 0.6, gh = h * 0.62;
    const ghostDigits = [(digitIdx + 3) % 10, (digitIdx + 7) % 10];
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const gd of ghostDigits) {
      const pts = NIXIE_GLYPHS[gd];
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const px = padX + pts[i][0] * gw, py = padY + pts[i][1] * gh;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = 'rgba(180, 120, 75, 0.12)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Active glowing neon cathode digit
    const pts = NIXIE_GLYPHS[Math.max(0, Math.min(9, digitIdx))];
    const traceDigit = () => {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const px = padX + pts[i][0] * gw, py = padY + pts[i][1] * gh;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
    };
    traceDigit();
    ctx.strokeStyle = `rgba(255, 85, 0, ${(0.38 + energy * 0.35).toFixed(3)})`;
    ctx.lineWidth = Math.max(9, w * 0.17);
    ctx.stroke();

    traceDigit();
    ctx.strokeStyle = '#ff6d14';
    ctx.lineWidth = Math.max(4.2, w * 0.085);
    ctx.stroke();

    traceDigit();
    ctx.strokeStyle = '#fff3c4';
    ctx.lineWidth = Math.max(1.8, w * 0.036);
    ctx.stroke();

    // Specular curved glass highlight streak along left/right rim
    const specL = ctx.createLinearGradient(x + w * 0.08, 0, x + w * 0.24, 0);
    specL.addColorStop(0, 'rgba(255,255,255,0)');
    specL.addColorStop(0.5, 'rgba(255,255,255,0.22)');
    specL.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = specL;
    ctx.fillRect(x + w * 0.08, y + 12, w * 0.16, h - baseH - 18);

    ctx.restore();

    // Glass rim stroke
    ctx.strokeStyle = 'rgba(253, 224, 171, 0.28)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.roundRect(x, y + 6, w, h - baseH - 4, [domeR, domeR, 6, 6]);
    ctx.stroke();
  }

  _renderTourbillon(ctx, w, h) {
    this._drawCotesDeGeneve(ctx, w, h, 'dark');
    const cx = w * 0.5, cy = h * 0.5;
    const R = Math.min(w, h) * 0.42;

    // Machined satin sapphire-bezel watch case
    const caseGrad = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    caseGrad.addColorStop(0, '#e2e8f0');
    caseGrad.addColorStop(0.3, '#64748b');
    caseGrad.addColorStop(0.7, '#1e293b');
    caseGrad.addColorStop(1, '#cbd5e1');
    ctx.fillStyle = caseGrad;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.07, 0, Math.PI * 2); ctx.fill();

    // Recessed movement mainplate
    const plateGrad = ctx.createRadialGradient(cx, cy - R * 0.2, R * 0.1, cx, cy, R);
    plateGrad.addColorStop(0, '#1e2028');
    plateGrad.addColorStop(0.75, '#111319');
    plateGrad.addColorStop(1, '#08090c');
    ctx.fillStyle = plateGrad;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.99, 0, Math.PI * 2); ctx.fill();

    // Perimeter 32-band harmonic chapter ring
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2 - Math.PI * 0.5;
      const b = this.bands[i];
      const r0 = R * 0.87;
      const r1 = R * (0.91 + b * 0.08);
      ctx.strokeStyle = b > 0.55 ? '#fef08a' : `rgba(217, 119, 6, ${(0.35 + b * 0.65).toFixed(3)})`;
      ctx.lineWidth = i % 4 === 0 ? 3.2 : 1.8;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }

    // Offset planetary train gears in the movement
    this._drawWatchGear(ctx, cx - R * 0.44, cy - R * 0.34, R * 0.34, 24, this.gearAngle * 0.8, 'gold', 5);
    this._drawWatchGear(ctx, cx + R * 0.45, cy + R * 0.33, R * 0.30, 20, -this.gearAngle * 0.95, 'steel', 4);
    this._drawWatchGear(ctx, cx + R * 0.46, cy - R * 0.32, R * 0.22, 16, this.gearAngle * 1.4, 'gold', 4);
    this._drawRubyJewel(ctx, cx - R * 0.44, cy - R * 0.34, R * 0.045);
    this._drawRubyJewel(ctx, cx + R * 0.45, cy + R * 0.33, R * 0.04);
    this._drawRubyJewel(ctx, cx + R * 0.46, cy - R * 0.32, R * 0.035);

    // Main outer escape gear wheel
    this._drawWatchGear(ctx, cx, cy, R * 0.62, 30, this.gearAngle * 0.5, 'gold', 6);

    // Tourbillon recessed circular aperture
    ctx.fillStyle = '#090a0f';
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.46, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Breathing Breguet overcoil blue hairspring
    const breath = 1 + Math.sin(this.balancePhase) * (0.12 + this.bass * 0.14);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.cageAngle * 0.35);
    ctx.strokeStyle = '#60a5fa';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    for (let i = 0; i <= 140; i++) {
      const t = i / 140;
      const a = t * Math.PI * 2 * 5.2;
      const rr = R * (0.06 + t * 0.24 * breath);
      const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();

    // Oscillating balance wheel with gold inertia timing screws
    const balAng = Math.sin(this.balancePhase) * (0.95 + this.bass * 0.55);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(balAng);
    const balR = R * 0.38;
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 4.5;
    ctx.beginPath(); ctx.arc(0, 0, balR, 0, Math.PI * 2); ctx.stroke();
    for (let s = 0; s < 12; s++) {
      const a = (s / 12) * Math.PI * 2;
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath(); ctx.arc(Math.cos(a) * (balR + 4), Math.sin(a) * (balR + 4), 2.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = '#d97706'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(-balR, 0); ctx.lineTo(balR, 0); ctx.stroke();
    ctx.restore();

    // Rotating 3-arm Flying Tourbillon steel carriage bridge
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-this.cageAngle);
    const bridgeGrad = ctx.createLinearGradient(-R * 0.5, -R * 0.5, R * 0.5, R * 0.5);
    bridgeGrad.addColorStop(0, '#f8fafc');
    bridgeGrad.addColorStop(0.5, '#94a3b8');
    bridgeGrad.addColorStop(1, '#cbd5e1');
    ctx.strokeStyle = bridgeGrad;
    ctx.lineWidth = 5;
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * R * 0.12, Math.sin(a) * R * 0.12);
      ctx.lineTo(Math.cos(a) * R * 0.44, Math.sin(a) * R * 0.44);
      ctx.stroke();
      this._drawBluedScrew(ctx, Math.cos(a) * R * 0.42, Math.sin(a) * R * 0.42, R * 0.032, a);
    }
    ctx.restore();

    // Central faceted ruby pivot cap
    this._drawRubyJewel(ctx, cx, cy, R * 0.068);

    // Subtle watch crystal reflection arc
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.94, -Math.PI * 0.85, -Math.PI * 0.35);
    ctx.stroke();

    // Engraved calibre label
    ctx.font = `700 10px ${MONO}`;
    ctx.fillStyle = 'rgba(253, 230, 138, 0.72)';
    ctx.textAlign = 'center';
    ctx.fillText(`CALIBRE 28,800 VPH · FLYING TOURBILLON · ${(2.5 + this.bass * 3.5).toFixed(1)} Hz`, cx, h - 18);
  }

  _renderAstrarium(ctx, w, h) {
    this._drawCotesDeGeneve(ctx, w, h, 'astral');
    const cx = w * 0.5, cy = h * 0.5;
    const R = Math.min(w, h) * 0.42;

    // Ornate brass outer bezel ring
    const bezel = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    bezel.addColorStop(0, '#fef08a');
    bezel.addColorStop(0.35, '#ca8a04');
    bezel.addColorStop(0.7, '#713f12');
    bezel.addColorStop(1, '#facc15');
    ctx.fillStyle = bezel;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.05, 0, Math.PI * 2); ctx.fill();

    // Midnight enamel celestial dial
    const sky = ctx.createRadialGradient(cx, cy, R * 0.06, cx, cy, R);
    sky.addColorStop(0, '#1e3a8a');
    sky.addColorStop(0.42, '#0f172a');
    sky.addColorStop(0.78, '#090d1e');
    sky.addColorStop(1, '#040610');
    ctx.fillStyle = sky;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.98, 0, Math.PI * 2); ctx.fill();

    // Stereographic latitude / tropic brass circles (Cancer, Equator, Capricorn)
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.28)';
    ctx.lineWidth = 1.2;
    [0.34, 0.56, 0.78].forEach((f) => {
      ctx.beginPath(); ctx.arc(cx, cy, R * f, 0, Math.PI * 2); ctx.stroke();
    });

    // 32-band golden celestial frequency rays
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2 - Math.PI * 0.5;
      const b = this.bands[i];
      const r0 = R * 0.24;
      const r1 = R * (0.28 + b * 0.48);
      ctx.strokeStyle = `rgba(253, 224, 71, ${(0.18 + b * 0.72).toFixed(3)})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }

    // Outer Roman numeral chapter ring
    ctx.font = `700 ${Math.max(11, Math.round(R * 0.08))}px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 - Math.PI * 0.5;
      ctx.fillStyle = '#fef3c7';
      ctx.fillText(ROMAN[i], cx + Math.cos(a) * R * 0.89, cy + Math.sin(a) * R * 0.89);
    }

    // Eccentric rotating Brass Ecliptic Zodiac Ring
    const eclCx = cx + Math.cos(this.gearAngle * 0.4) * R * 0.11;
    const eclCy = cy + Math.sin(this.gearAngle * 0.4) * R * 0.11;
    const eclR = R * 0.62;
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = R * 0.09;
    ctx.beginPath(); ctx.arc(eclCx, eclCy, eclR, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(eclCx, eclCy, eclR + R * 0.045, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(eclCx, eclCy, eclR - R * 0.045, 0, Math.PI * 2); ctx.stroke();

    ctx.font = `700 ${Math.max(10, Math.round(R * 0.068))}px ${SERIF}`;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + this.gearAngle * 0.4;
      const b = this.bands[i * 2];
      const zx = eclCx + Math.cos(a) * eclR;
      const zy = eclCy + Math.sin(a) * eclR;
      ctx.fillStyle = b > 0.32 ? '#ffffff' : '#1e1b4b';
      ctx.fillText(ZODIAC[i], zx, zy);
    }

    // Gilded Sun Hand + radiant orb
    const sunA = this.cageAngle * 0.65;
    const sunDist = R * 0.72;
    const sx = cx + Math.cos(sunA) * sunDist, sy = cy + Math.sin(sunA) * sunDist;
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(sx, sy); ctx.stroke();
    const sunGlow = ctx.createRadialGradient(sx, sy, 2, sx, sy, 18 + this.bass * 12);
    sunGlow.addColorStop(0, '#fffbeb');
    sunGlow.addColorStop(0.45, '#f59e0b');
    sunGlow.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = sunGlow;
    ctx.beginPath(); ctx.arc(sx, sy, 18 + this.bass * 12, 0, Math.PI * 2); ctx.fill();

    // Counter-orbiting Half-Silver / Half-Obsidian Moon Phase Hand
    const moonA = -this.cageAngle * 0.42 + 1.4;
    const mx = cx + Math.cos(moonA) * R * 0.48, my = cy + Math.sin(moonA) * R * 0.48;
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(mx, my); ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath(); ctx.arc(mx, my, 10 + this.mid * 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath(); ctx.arc(mx, my, 10 + this.mid * 4, -Math.PI * 0.5, Math.PI * 0.5); ctx.fill();
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(mx, my, 10 + this.mid * 4, 0, Math.PI * 2); ctx.stroke();

    // Central Earth globe medallion
    const earth = ctx.createRadialGradient(cx - 5, cy - 5, 2, cx, cy, R * 0.14);
    earth.addColorStop(0, '#60a5fa');
    earth.addColorStop(0.55, '#1d4ed8');
    earth.addColorStop(1, '#0f172a');
    ctx.fillStyle = earth;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.14, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2; ctx.stroke();

    ctx.textBaseline = 'alphabetic';
    ctx.font = `700 10px ${MONO}`;
    ctx.fillStyle = 'rgba(253, 230, 138, 0.72)';
    ctx.fillText('PRAGUE ORLOJ ASTRARIUM · ECLIPTIC HARMONIC DIAL', cx, h - 18);
  }

  _renderAntikythera(ctx, w, h) {
    this._drawCotesDeGeneve(ctx, w, h, 'bronze');
    const cx = w * 0.5, cy = h * 0.5;
    const R = Math.min(w, h) * 0.42;

    // Corroded bronze fragment backplate with verdigris patina
    const plateW = Math.min(w * 0.78, R * 2.15), plateH = Math.min(h * 0.76, R * 1.85);
    const px = cx - plateW * 0.5, py = cy - plateH * 0.5;
    const pat = ctx.createLinearGradient(px, py, px + plateW, py + plateH);
    pat.addColorStop(0, '#2a2216');
    pat.addColorStop(0.45, '#1d2b24');
    pat.addColorStop(1, '#19140d');
    ctx.fillStyle = pat;
    ctx.beginPath(); ctx.roundRect(px, py, plateW, plateH, 16); ctx.fill();
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.25)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Engraved spiral Metonic / Saros calendar grooves
    ctx.strokeStyle = 'rgba(214, 161, 92, 0.18)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i <= 180; i++) {
      const t = i / 180;
      const a = t * Math.PI * 2 * 4;
      const rr = R * (0.28 + t * 0.62);
      const sx = cx + Math.cos(a) * rr, sy = cy + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Interlocking bronze & verdigris epicyclic gear train
    this._drawWatchGear(ctx, cx - R * 0.44, cy + R * 0.04, R * 0.50, 26, this.gearAngle, 'verdigris', 5);
    this._drawWatchGear(ctx, cx + R * 0.42, cy + R * 0.06, R * 0.44, 22, -this.gearAngle * (26 / 22) + 0.12, 'bronze', 4);
    this._drawWatchGear(ctx, cx + R * 0.02, cy - R * 0.44, R * 0.32, 18, this.gearAngle * 1.44, 'gold', 4);
    this._drawWatchGear(ctx, cx - R * 0.06, cy + R * 0.36, R * 0.25, 14, -this.cageAngle * 1.2, 'verdigris', 3);

    // 24-band verdigris/gold resonance ticks around the Metonic dial
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 - Math.PI * 0.5;
      const b = this.bands[Math.floor((i / 24) * 32)];
      const r0 = R * 0.78, r1 = R * (0.81 + b * 0.14);
      ctx.strokeStyle = b > 0.48 ? '#5eead4' : '#d6a15c';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }

    // Bronze center bridge & rivets
    ctx.strokeStyle = '#b07b40';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.44, cy + R * 0.04);
    ctx.lineTo(cx + R * 0.42, cy + R * 0.06);
    ctx.stroke();
    [
      [cx - R * 0.44, cy + R * 0.04],
      [cx + R * 0.42, cy + R * 0.06],
      [cx + R * 0.02, cy - R * 0.44],
      [cx - R * 0.06, cy + R * 0.36],
    ].forEach(([rx, ry]) => {
      ctx.fillStyle = '#5eead4';
      ctx.beginPath(); ctx.arc(rx, ry, 5.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#3f2a14'; ctx.lineWidth = 2; ctx.stroke();
    });

    ctx.font = `700 10px ${MONO}`;
    ctx.fillStyle = 'rgba(94, 234, 212, 0.74)';
    ctx.textAlign = 'center';
    ctx.fillText('ANTIKYTHERA MECHANISM · c. 100 BCE · METONIC / SAROS EPICYCLIC TRAIN', cx, py + plateH - 14);
  }

  _renderMetronome(ctx, w, h) {
    this._drawCotesDeGeneve(ctx, w, h, 'bronze');
    const cx = w * 0.5;
    const topY = h * 0.11, botY = h * 0.89;
    const caseH = botY - topY;
    const halfBot = Math.min(w * 0.24, caseH * 0.42);
    const halfTop = halfBot * 0.22;

    // 24-band warm brass acoustic fan behind the mahogany pyramid
    for (let i = 0; i < 24; i++) {
      const u = (i / 23) * 2 - 1;
      const a = -Math.PI * 0.5 + u * 1.15;
      const b = this.bands[Math.floor((i / 24) * 32)];
      const r0 = caseH * 0.44;
      const r1 = caseH * (0.48 + b * 0.28);
      ctx.strokeStyle = `rgba(251, 191, 36, ${(0.18 + b * 0.65).toFixed(3)})`;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, botY - caseH * 0.15 + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, botY - caseH * 0.15 + Math.sin(a) * r1);
      ctx.stroke();
    }

    // Mahogany pyramid outer body
    const wood = ctx.createLinearGradient(cx - halfBot, topY, cx + halfBot, botY);
    wood.addColorStop(0, '#6b2714');
    wood.addColorStop(0.32, '#4a180b');
    wood.addColorStop(0.62, '#7c2d12');
    wood.addColorStop(1, '#310f06');
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = wood;
    ctx.beginPath();
    ctx.moveTo(cx - halfTop, topY);
    ctx.lineTo(cx + halfTop, topY);
    ctx.lineTo(cx + halfBot, botY);
    ctx.lineTo(cx - halfBot, botY);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Brass edge molding
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx - halfTop, topY);
    ctx.lineTo(cx + halfTop, topY);
    ctx.lineTo(cx + halfBot, botY);
    ctx.lineTo(cx - halfBot, botY);
    ctx.closePath();
    ctx.stroke();

    // Recessed ivory tempo plate
    const recTop = topY + caseH * 0.08, recBot = botY - caseH * 0.20;
    const recHalfTop = halfTop * 0.72, recHalfBot = halfBot * 0.56;
    const ivory = ctx.createLinearGradient(cx, recTop, cx, recBot);
    ivory.addColorStop(0, '#fef3c7');
    ivory.addColorStop(1, '#e7d5b0');
    ctx.fillStyle = ivory;
    ctx.beginPath();
    ctx.moveTo(cx - recHalfTop, recTop);
    ctx.lineTo(cx + recHalfTop, recTop);
    ctx.lineTo(cx + recHalfBot, recBot);
    ctx.lineTo(cx - recHalfBot, recBot);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 1.6; ctx.stroke();

    // Tempo markings on ivory plate
    ctx.font = `700 9px ${MONO}`;
    for (const tm of TEMPO_MARKS) {
      const ty = recTop + tm.u * (recBot - recTop);
      ctx.strokeStyle = 'rgba(120, 53, 15, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx - 26, ty); ctx.lineTo(cx + 26, ty); ctx.stroke();
      ctx.fillStyle = '#451a03';
      ctx.textAlign = 'right';
      ctx.fillText(tm.bpm, cx - 30, ty + 3);
      ctx.textAlign = 'left';
      ctx.fillText(tm.label, cx + 30, ty + 3);
    }

    // Swinging polished steel pendulum rod + sliding beveled brass bob
    const pivY = botY - caseH * 0.16;
    const rodLen = caseH * 0.78;
    const sw = Math.sin(this.pendulumPhase) * (0.38 + this.bass * 0.34);
    const tipX = cx + Math.sin(sw) * rodLen;
    const tipY = pivY - Math.cos(sw) * rodLen;

    // Motion blur arc at top
    ctx.strokeStyle = `rgba(253, 224, 71, ${(0.18 + this.bass * 0.42).toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, pivY, rodLen * 0.78, -Math.PI * 0.5 - 0.7, -Math.PI * 0.5 + 0.7);
    ctx.stroke();

    // Steel rod
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx, pivY); ctx.lineTo(tipX, tipY); ctx.stroke();

    // Sliding trapezoidal brass counterweight
    const bobFrac = 0.58 - this.energy * 0.22;
    const bx = cx + Math.sin(sw) * rodLen * bobFrac;
    const by = pivY - Math.cos(sw) * rodLen * bobFrac;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(sw);
    const bobGrad = ctx.createLinearGradient(-16, -14, 16, 14);
    bobGrad.addColorStop(0, '#fef08a');
    bobGrad.addColorStop(0.5, '#d97706');
    bobGrad.addColorStop(1, '#78350f');
    ctx.fillStyle = bobGrad;
    ctx.beginPath();
    ctx.moveTo(-14, -13); ctx.lineTo(14, -13);
    ctx.lineTo(10, 14); ctx.lineTo(-10, 14);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#fef3c7'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.restore();

    // Brass lower escutcheon plate
    ctx.fillStyle = '#b45309';
    ctx.beginPath(); ctx.roundRect(cx - halfBot * 0.7, botY - caseH * 0.14, halfBot * 1.4, caseH * 0.10, 4); ctx.fill();
    ctx.font = `700 10px ${MONO}`;
    ctx.fillStyle = '#fef3c7';
    ctx.textAlign = 'center';
    ctx.fillText(`MAELZEL PYRAMID · ${Math.round(72 + this.energy * 96)} BPM`, cx, botY - caseH * 0.08);
  }

  _renderMusicBox(ctx, w, h) {
    // Rich burled rosewood interior box
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#23120b');
    bg.addColorStop(0.5, '#160b07');
    bg.addColorStop(1, '#0d0604');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const padX = w * 0.08;
    const boxW = w - padX * 2;

    // Brass mounting plate
    ctx.fillStyle = '#1b1410';
    ctx.beginPath(); ctx.roundRect(padX - 18, h * 0.12, boxW + 36, h * 0.76, 14); ctx.fill();
    ctx.strokeStyle = 'rgba(217, 119, 6, 0.45)'; ctx.lineWidth = 2; ctx.stroke();

    // Rotating brushed-brass pinned cylinder across top half
    const cylY = h * 0.20, cylH = h * 0.22;
    const cylGrad = ctx.createLinearGradient(0, cylY, 0, cylY + cylH);
    cylGrad.addColorStop(0, '#784812');
    cylGrad.addColorStop(0.22, '#fcd34d');
    cylGrad.addColorStop(0.45, '#fef3c7');
    cylGrad.addColorStop(0.75, '#b45309');
    cylGrad.addColorStop(1, '#451a03');
    ctx.fillStyle = cylGrad;
    ctx.beginPath(); ctx.roundRect(padX, cylY, boxW, cylH, 10); ctx.fill();

    // End brass axle hubs & worm governor gear on right
    this._drawWatchGear(ctx, padX + boxW + 10, cylY + cylH * 0.5, cylH * 0.34, 16, this.cylAngle * 2.2, 'gold', 4);

    // Scrolling steel melody pins embedded on rotating brass cylinder
    const bw = boxW / 32;
    for (let i = 0; i < 32; i++) {
      for (let p = 0; p < 5; p++) {
        const phase = (this.cylAngle * 0.9 + p * 1.256 + i * 0.47) % (Math.PI * 2);
        if (phase < Math.PI) {
          const py = cylY + (Math.sin(phase - Math.PI * 0.5) * 0.5 + 0.5) * (cylH - 12) + 6;
          const glint = Math.sin(phase);
          ctx.fillStyle = `rgba(255, 250, 235, ${(0.35 + glint * 0.65).toFixed(3)})`;
          ctx.fillRect(padX + i * bw + bw * 0.42, py, 3.2, 4.5);
        }
      }
    }

    // Heavy machined brass comb bed along bottom
    const bedY = h * 0.72, bedH = h * 0.11;
    const bedGrad = ctx.createLinearGradient(0, bedY, 0, bedY + bedH);
    bedGrad.addColorStop(0, '#eab308');
    bedGrad.addColorStop(0.5, '#a16207');
    bedGrad.addColorStop(1, '#422006');
    ctx.fillStyle = bedGrad;
    ctx.beginPath(); ctx.roundRect(padX - 6, bedY, boxW + 12, bedH, 6); ctx.fill();

    // 32 tapered blued-steel comb tines (longer bass left -> shorter treble right)
    for (let i = 0; i < 32; i++) {
      const v = this.toothVib[i];
      const vib = Math.sin(this.time * (38 + i * 2.1) + i) * v * 6.5;
      const tipY = cylY + cylH + 6 + (i / 31) * (h * 0.08);
      const tx = padX + i * bw + 3;
      const tw = Math.max(4, bw - 6);

      // Vibrating glow bloom when plucked
      if (v > 0.18) {
        const tg = ctx.createRadialGradient(tx + tw * 0.5, tipY, 2, tx + tw * 0.5, tipY, 22 + v * 20);
        tg.addColorStop(0, `rgba(254, 240, 138, ${(v * 0.65).toFixed(3)})`);
        tg.addColorStop(1, 'rgba(254, 240, 138, 0)');
        ctx.fillStyle = tg;
        ctx.beginPath(); ctx.arc(tx + tw * 0.5, tipY, 22 + v * 20, 0, Math.PI * 2); ctx.fill();
      }

      const steel = ctx.createLinearGradient(tx, tipY, tx, bedY);
      steel.addColorStop(0, v > 0.28 ? '#fef08a' : '#cbd5e1');
      steel.addColorStop(0.45, v > 0.28 ? '#93c5fd' : '#64748b');
      steel.addColorStop(1, '#334155');
      ctx.fillStyle = steel;
      ctx.beginPath();
      ctx.moveTo(tx + vib, tipY);
      ctx.lineTo(tx + tw + vib, tipY);
      ctx.lineTo(tx + tw, bedY + 2);
      ctx.lineTo(tx, bedY + 2);
      ctx.closePath();
      ctx.fill();
    }

    // Slotted blued mounting screws across comb bed
    for (let s = 0; s < 5; s++) {
      this._drawBluedScrew(ctx, padX + 24 + (s / 4) * (boxW - 48), bedY + bedH * 0.5, 7, 0.35 + s * 0.4);
    }

    ctx.font = `700 10px ${MONO}`;
    ctx.fillStyle = 'rgba(253, 230, 138, 0.72)';
    ctx.textAlign = 'center';
    ctx.fillText('SWISS 32-TINE CYLINDER MUSIC BOX · TEMPERED STEEL COMB', w * 0.5, h * 0.155);
  }

  render(ctx, w, h, mode, binsOrData, dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.time += safeDt;
    this._updateAudio(binsOrData, safeDt);

    if (mode === 'horo-nixie-chronometer') {
      ambientBackdrop.render(ctx, w, h, this.energy, safeDt);
      const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 2.55 });
      drawChassisShadow(ctx, rx, ry, rw, rh, 14);
      drawMachinedChassis(ctx, rx, ry, rw, rh, { finish: 'pultec', screws: true, radius: 14 });

      // Brass nameplate header
      ctx.font = `800 11px ${MONO}`; ctx.fillStyle = '#fbbf24'; ctx.textAlign = 'left';
      ctx.fillText('IN-18 NIXIE CHRONOMETER · REAL-TIME PEAK & HARMONIC METER', rx + 28, ry + 30);
      ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(253, 230, 138, 0.65)';
      ctx.fillText('HV 170V DC · COLD CATHODE', rx + rw - 28, ry + 30);

      const tubeAreaW = rw - 72;
      const tubeW = Math.min(92, (tubeAreaW - 92) / 6);
      const tubeH = rh * 0.52;
      const totalRowW = tubeW * 6 + 6 * 12 + 24;
      const startX = rx + (rw - totalRowW) * 0.5;
      const tubeY = ry + 44;

      const dbVal = Math.round(Math.max(0, Math.min(99, this.energy * 98)));
      const hzBand = Math.round(20 + this.bass * 79);
      const secVal = Math.floor(this.time) % 60;
      const digits = [Math.floor(dbVal / 10), dbVal % 10, Math.floor(hzBand / 10), hzBand % 10, Math.floor(secVal / 10), secVal % 10];
      for (let i = 0; i < 6; i++) {
        const tx = startX + i * (tubeW + 12) + (i >= 2 ? 12 : 0) + (i >= 4 ? 12 : 0);
        this._drawNixieTube(ctx, tx, tubeY, tubeW, tubeH, digits[i], this.bands[i * 5]);
        // Twin neon colon bulbs between pairs
        if (i === 1 || i === 3) {
          const cxDot = tx + tubeW + 12;
          const pulse = 0.45 + this.bass * 0.55;
          [0.38, 0.62].forEach((f) => {
            const cyDot = tubeY + tubeH * f;
            const g = ctx.createRadialGradient(cxDot, cyDot, 1, cxDot, cyDot, 10);
            g.addColorStop(0, '#fff3c4');
            g.addColorStop(0.4, `rgba(255, 115, 20, ${pulse.toFixed(3)})`);
            g.addColorStop(1, 'rgba(255, 115, 20, 0)');
            ctx.fillStyle = g;
            ctx.beginPath(); ctx.arc(cxDot, cyDot, 10, 0, Math.PI * 2); ctx.fill();
          });
        }
      }

      // IN-13 Glowing warm plasma 24-band bargraph bank underneath
      const bx = rx + 28, by = tubeY + tubeH + 18, bw = rw - 56, bh = rh - (tubeY + tubeH - ry) - 34;
      ctx.fillStyle = '#090604';
      ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 8); ctx.fill();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.25)'; ctx.lineWidth = 1.2; ctx.stroke();

      const cw = (bw - 16) / 24;
      for (let i = 0; i < 24; i++) {
        const b = this.bands[i], barH = Math.max(2, b * (bh - 16));
        const px = bx + 8 + i * cw + 2;
        const barW = Math.max(3, cw - 5);
        const bg = ctx.createLinearGradient(0, by + bh - 8, 0, by + 8);
        bg.addColorStop(0, '#c2410c');
        bg.addColorStop(0.65, '#ff7b1c');
        bg.addColorStop(1, '#fff3c4');
        ctx.fillStyle = bg;
        ctx.fillRect(px, by + bh - 8 - barH, barW, barH);
        const pkY = by + bh - 8 - this.peaks[i] * (bh - 16);
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(px, pkY - 2, barW, 2);
      }
      drawOpticalGlassOverlay(ctx, bx, by, bw, bh, 8, 0.08);
      return;
    }

    if (mode === 'horo-tourbillon') {
      this._renderTourbillon(ctx, w, h);
    } else if (mode === 'horo-astrarium') {
      this._renderAstrarium(ctx, w, h);
    } else if (mode === 'horo-antikythera') {
      this._renderAntikythera(ctx, w, h);
    } else if (mode === 'horo-metronome-pendulum') {
      this._renderMetronome(ctx, w, h);
    } else {
      this._renderMusicBox(ctx, w, h);
    }
  }
}
