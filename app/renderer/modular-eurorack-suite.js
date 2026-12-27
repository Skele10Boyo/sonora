import { extractLogBands } from './dynamics-tuner.js';
import { getSurfacePattern, drawChassisScrew, drawOpticalGlassOverlay } from './brand-emblems.js';

const MONO = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

export class ModularEurorackSuite {
  constructor() {
    this.time = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.centroid = 0.38;
    this.showEqLine = true;

    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.stepIdx = 0;
    this.stepTimer = 0;

    this.cmiRows = 24;
    this.cmiData = new Float32Array(this.cmiRows * 32);
    this.cmiHead = 0;

    this.xyX = new Float32Array(192);
    this.xyY = new Float32Array(192);
    this.xyHead = 0;

    this.grains = Array.from({ length: 72 }, (_, i) => ({
      ang: (i / 72) * Math.PI * 2,
      rad: 0.16 + ((i * 37) % 100) / 100 * 0.72,
      spd: 0.25 + ((i * 53) % 100) / 140,
      hue: i % 3,
    }));

    this.variants = {
      'mod-buchla-200e': 0,
      'mod-moog-system55': 0,
      'mod-tb303-acid': 0,
      'mod-eurorack-clouds': 0,
      'mod-fairlight-cmi': 0,
    };
  }

  onAction(mode, idx) {
    if (mode in this.variants) this.variants[mode] = idx;
  }

  _updateAudio(binsOrData, dt) {
    const stats = extractLogBands(binsOrData, this.bands, this.peaks, dt, {
      minHz: 24, maxHz: 19000, attack: 38, release: 12, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;
    let wSum = 0, bSum = 0;
    for (let i = 0; i < 32; i++) { wSum += this.bands[i] * (i / 31); bSum += this.bands[i]; }
    if (bSum > 0.01) this.centroid += ((wSum / bSum) - this.centroid) * Math.min(1, dt * 8);

    this.stepTimer += dt * (stats.active ? (5.0 + this.energy * 6.5) : 2.2);
    if (this.stepTimer >= 1) {
      this.stepTimer = 0;
      this.stepIdx = (this.stepIdx + 1) % 16;
    }

    this.cmiHead = (this.cmiHead + 1) % this.cmiRows;
    const off = this.cmiHead * 32;
    for (let i = 0; i < 32; i++) this.cmiData[off + i] = this.bands[i];

    const tL = binsOrData?.timeL || binsOrData?.waveMain;
    const tR = binsOrData?.timeR;
    if (stats.active && tL && tL.length >= 32) {
      for (let s = 0; s < 16; s++) {
        this.xyHead = (this.xyHead + 1) % 192;
        const idx = Math.floor((s / 16) * tL.length);
        this.xyX[this.xyHead] = tL[idx] * 1.7;
        this.xyY[this.xyHead] = tR && tR.length ? tR[idx] * 1.7 : tL[(idx + 12) % tL.length] * 1.7;
      }
    } else {
      for (let s = 0; s < 6; s++) {
        this.xyHead = (this.xyHead + 1) % 192;
        const ph = this.time * 6.5 + s * 0.14;
        this.xyX[this.xyHead] = Math.sin(ph * 2.0) * (0.14 + this.bass * 0.78);
        this.xyY[this.xyHead] = Math.cos(ph * 3.0 + this.mid * 2.4) * (0.14 + this.high * 0.78);
      }
    }
  }

  _drawKnob(ctx, x, y, r, val, label, style = 'moog') {
    const v = Math.max(0, Math.min(1, val));
    const startA = (-135) * (Math.PI / 180) - Math.PI * 0.5;
    const spanA = 270 * (Math.PI / 180);
    const a = startA + v * spanA;
    const isSilver = style === 'silver';
    const isSilverCap = isSilver || style === 'tek-sm';
    const isTek = style === 'tek';

    ctx.save();
    // 1. Calibrated radial dial scale ticks (-135° .. +135°)
    const tickCount = r >= 18 ? 11 : 7;
    ctx.strokeStyle = isSilver ? 'rgba(30, 41, 59, 0.48)' : 'rgba(203, 213, 225, 0.45)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (let t = 0; t < tickCount; t++) {
      const ta = startA + (t / (tickCount - 1)) * spanA;
      const major = t === 0 || t === tickCount - 1 || t === ((tickCount - 1) >> 1);
      const r0 = r + 2.5;
      const r1 = r + (major ? 6.2 : 4.3);
      ctx.moveTo(x + Math.cos(ta) * r0, y + Math.sin(ta) * r0);
      ctx.lineTo(x + Math.cos(ta) * r1, y + Math.sin(ta) * r1);
    }
    ctx.stroke();

    // 2. Multi-stage directional 45° cast drop shadow (soft penumbra + contact shadow)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
    ctx.beginPath(); ctx.arc(x + r * 0.16, y + r * 0.22, r * 1.12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath(); ctx.arc(x + r * 0.08, y + r * 0.13, r * 1.03, 0, Math.PI * 2); ctx.fill();

    // 3. Recessed panel collar well
    ctx.fillStyle = isSilver ? '#475569' : '#020617';
    ctx.beginPath(); ctx.arc(x, y, r + 1.4, 0, Math.PI * 2); ctx.fill();

    // 4. Tactile 3D skirt geometry: scalloped Moog/Bakelite flutes OR diamond-knurled aluminum/Tektronix cylinder
    if (style === 'moog') {
      const flutes = 10;
      ctx.fillStyle = '#090d16';
      ctx.beginPath();
      for (let i = 0; i <= flutes * 4; i++) {
        const fa = (i / (flutes * 4)) * Math.PI * 2 + a;
        const rad = r * (0.93 + 0.07 * Math.cos(i * Math.PI * 0.5));
        const px = x + Math.cos(fa) * rad;
        const py = y + Math.sin(fa) * rad;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    } else {
      const skirtG = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
      if (isSilverCap) {
        skirtG.addColorStop(0, '#f1f5f9'); skirtG.addColorStop(0.5, '#94a3b8'); skirtG.addColorStop(1, '#334155');
      } else {
        skirtG.addColorStop(0, '#5a6b82'); skirtG.addColorStop(0.5, '#253142'); skirtG.addColorStop(1, '#0b111b');
      }
      ctx.fillStyle = skirtG;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();

      // Directional knurling lines around cylindrical skirt
      const flutes = Math.max(18, Math.round(r * 1.2));
      const knIn = r * 0.80, knOut = r - 0.3;
      ctx.lineWidth = 0.9;
      ctx.strokeStyle = isSilverCap ? 'rgba(255,255,255,0.52)' : 'rgba(226,232,240,0.22)';
      ctx.beginPath();
      for (let f = 0; f < flutes; f++) {
        const fa = (f / flutes) * Math.PI * 2;
        if (Math.cos(fa + 0.8) >= 0) {
          ctx.moveTo(x + Math.cos(fa) * knIn, y + Math.sin(fa) * knIn);
          ctx.lineTo(x + Math.cos(fa) * knOut, y + Math.sin(fa) * knOut);
        }
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.34)';
      ctx.beginPath();
      for (let f = 0; f < flutes; f++) {
        const fa = (f / flutes) * Math.PI * 2;
        if (Math.cos(fa + 0.8) < 0) {
          ctx.moveTo(x + Math.cos(fa) * knIn, y + Math.sin(fa) * knIn);
          ctx.lineTo(x + Math.cos(fa) * knOut, y + Math.sin(fa) * knOut);
        }
      }
      ctx.stroke();
    }

    // 5. Machined 45° beveled crown + brushed metallic top cap
    const capR = r * 0.78;
    const capG = ctx.createRadialGradient(x - capR * 0.34, y - capR * 0.34, capR * 0.08, x, y, capR);
    if (isSilverCap) {
      capG.addColorStop(0, '#ffffff'); capG.addColorStop(0.55, '#cbd5e1'); capG.addColorStop(1, '#64748b');
    } else if (isTek) {
      capG.addColorStop(0, '#64748b'); capG.addColorStop(0.5, '#2b3648'); capG.addColorStop(1, '#0f172a');
    } else {
      capG.addColorStop(0, '#475569'); capG.addColorStop(0.5, '#172033'); capG.addColorStop(1, '#050810');
    }
    ctx.fillStyle = capG;
    ctx.beginPath(); ctx.arc(x, y, capR, 0, Math.PI * 2); ctx.fill();

    // Specular upper-left chamfer highlight arc
    ctx.strokeStyle = isSilverCap ? 'rgba(255,255,255,0.82)' : 'rgba(226,232,240,0.32)';
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.arc(x, y, capR, -Math.PI * 0.9, -Math.PI * 0.15); ctx.stroke();

    // Spun metallic center insert (Moog aluminum inlay / Tektronix crimson variable vernier)
    if (style === 'moog' || isTek) {
      const inR = capR * (isTek ? 0.44 : 0.48);
      const inG = ctx.createLinearGradient(x - inR, y - inR, x + inR, y + inR);
      if (isTek) {
        inG.addColorStop(0, '#fca5a5'); inG.addColorStop(0.5, '#b91c1c'); inG.addColorStop(1, '#450a0a');
      } else {
        inG.addColorStop(0, '#f8fafc'); inG.addColorStop(0.5, '#94a3b8'); inG.addColorStop(1, '#475569');
      }
      ctx.fillStyle = inG;
      ctx.beginPath(); ctx.arc(x, y, inR, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.38)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // 6. Recessed pointer line with subtle drop-shadow trench
    const ca = Math.cos(a), sa = Math.sin(a);
    const p0x = x + ca * (capR * 0.28), p0y = y + sa * (capR * 0.28);
    const p1x = x + ca * (r * 0.90), p1y = y + sa * (r * 0.90);
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 3.0;
    ctx.beginPath(); ctx.moveTo(p0x + 0.6, p0y + 0.8); ctx.lineTo(p1x + 0.6, p1y + 0.8); ctx.stroke();
    ctx.strokeStyle = isSilverCap ? '#0f172a' : '#f8fafc';
    ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.moveTo(p0x, p0y); ctx.lineTo(p1x, p1y); ctx.stroke();

    if (label) {
      ctx.font = `700 8px ${MONO}`;
      ctx.fillStyle = isSilver ? '#1e293b' : '#cbd5e1';
      ctx.textAlign = 'center';
      ctx.fillText(label, x, y + r + 15);
    }
    ctx.restore();
  }

  _drawBncJack(ctx, x, y, r, label) {
    ctx.save();
    // Cast shadow
    ctx.fillStyle = 'rgba(0,0,0,0.52)';
    ctx.beginPath(); ctx.arc(x + 1.5, y + 2.2, r + 1.2, 0, Math.PI * 2); ctx.fill();
    // Outer nickel-plated hex mounting nut
    const nutG = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
    nutG.addColorStop(0, '#f1f5f9'); nutG.addColorStop(0.5, '#94a3b8'); nutG.addColorStop(1, '#334155');
    ctx.fillStyle = nutG;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const px = x + Math.cos(a) * (r * 1.05), py = y + Math.sin(a) * (r * 1.05);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
    // Locking bayonet lugs (left & right pins)
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(x - r * 1.15, y - 1.5, r * 2.3, 3.0);
    // Cylindrical coaxial barrel + PTFE white insulator + gold center pin
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath(); ctx.arc(x, y, r * 0.76, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1e293b';
    ctx.beginPath(); ctx.arc(x, y, r * 0.56, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath(); ctx.arc(x, y, r * 0.36, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.arc(x, y, r * 0.16, 0, Math.PI * 2); ctx.fill();
    if (label) {
      ctx.font = `700 7.5px ${MONO}`;
      ctx.fillStyle = '#cbd5e1';
      ctx.textAlign = 'center';
      ctx.fillText(label, x, y + r + 13);
    }
    ctx.restore();
  }

  _drawPatchCable(ctx, x1, y1, x2, y2, col, sag = 68) {
    const mx = (x1 + x2) * 0.5;
    const my = Math.max(y1, y2) + sag + Math.sin(this.time * 1.4 + x1 * 0.01) * (3 + this.bass * 8);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x1, y1 + 4); ctx.quadraticCurveTo(mx, my + 6, x2, y2 + 4); ctx.stroke();

    ctx.strokeStyle = col;
    ctx.lineWidth = 4.2;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(mx, my, x2, y2); ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(x1, y1 - 1); ctx.quadraticCurveTo(mx, my - 1.5, x2, y2 - 1); ctx.stroke();
  }

  render(ctx, w, h, mode, binsOrData, dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.time += safeDt;
    this._updateAudio(binsOrData, safeDt);

    if (mode === 'mod-buchla-200e') {
      this._drawBuchla200e(ctx, w, h, binsOrData);
    } else if (mode === 'mod-moog-system55') {
      this._drawMoog55(ctx, w, h);
    } else if (mode === 'mod-tb303-acid') {
      this._drawTb303(ctx, w, h);
    } else if (mode === 'mod-eurorack-clouds') {
      this._drawClouds(ctx, w, h);
    } else if (mode === 'mod-fairlight-cmi') {
      this._drawFairlightCmi(ctx, w, h);
    }
  }

  _drawBuchla200e(ctx, w, h, binsOrData) {
    // Buchla 200e brushed silver-anodized modular panel with banana jacks & complex wavefolder display
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0a0e16'); bg.addColorStop(1, '#05070c');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);

    const mx = w * 0.06, my = h * 0.07, mw = w * 0.88, mh = h * 0.86;
    const panel = ctx.createLinearGradient(mx, my, mx, my + mh);
    panel.addColorStop(0, '#1e293b'); panel.addColorStop(0.5, '#172030'); panel.addColorStop(1, '#0f172a');
    ctx.fillStyle = panel;
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(mx, my, mw, mh, 10); ctx.fill(); ctx.stroke();

    // Header badge
    ctx.font = `800 11.5px ${MONO}`;
    ctx.fillStyle = '#38bdf8';
    ctx.textAlign = 'left';
    ctx.fillText('BUCHLA 200e · 259e TWISTED WAVEFORM GENERATOR & 292e QUAD LPG', mx + 22, my + 26);

    // Recessed OLED Wavefolder Oscilloscope Window
    const sx = mx + 22, sy = my + 42, sw = mw - 44, sh = mh * 0.34;
    ctx.fillStyle = '#03060c';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(sx, sy, sw, sh, 8); ctx.fill(); ctx.stroke();

    if (this.showEqLine !== false) {
      const tL = binsOrData?.timeL || binsOrData?.waveMain;
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i < 96; i++) {
        const u = i / 95;
        const raw = (tL && tL.length) ? tL[Math.floor(u * (tL.length - 1))] : Math.sin(u * 12 + this.time * 4.5) * (0.2 + this.energy);
        // West-Coast wavefolding transfer function
        const folded = Math.sin(raw * (3.2 + this.bass * 5.8)) * Math.cos(raw * (1.2 + this.mid * 2.2));
        const y = sy + sh * 0.5 + folded * (sh * 0.42);
        if (i === 0) ctx.moveTo(sx + 10 + u * (sw - 20), y); else ctx.lineTo(sx + 10 + u * (sw - 20), y);
      }
      ctx.stroke();
    }

    // Middle Row: 16-Band Vactrol LPG Decay Bars
    const ly = sy + sh + 18, lh = mh * 0.28;
    const bw = sw / 16;
    for (let i = 0; i < 16; i++) {
      const bh = this.bands[i * 2] * (lh - 12);
      const col = i % 4 === 0 ? '#ef4444' : i % 4 === 1 ? '#38bdf8' : i % 4 === 2 ? '#fbbf24' : '#2dd4bf';
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      ctx.fillRect(sx + i * bw + 4, ly, bw - 8, lh);
      ctx.fillStyle = col;
      ctx.fillRect(sx + i * bw + 4, ly + lh - bh, bw - 8, bh);
    }

    // Bottom Banana Patchbay Row (Red/Blue/Yellow/White Buchla color-coded jacks + draping cables)
    const jy = ly + lh + (mh - (ly + lh - my)) * 0.52;
    const jackCols = ['#ef4444', '#38bdf8', '#fbbf24', '#e2e8f0', '#22c55e', '#a855f7', '#38bdf8', '#ef4444'];
    const jPos = [];
    for (let j = 0; j < 8; j++) {
      const jx = sx + (j + 0.5) * (sw / 8);
      jPos.push([jx, jy]);
      ctx.fillStyle = '#020617';
      ctx.strokeStyle = jackCols[j];
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(jx, jy, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.beginPath(); ctx.arc(jx, jy, 4, 0, Math.PI * 2); ctx.fill();
    }
    this._drawPatchCable(ctx, jPos[0][0], jPos[0][1], jPos[3][0], jPos[3][1], '#ef4444', 44);
    this._drawPatchCable(ctx, jPos[1][0], jPos[1][1], jPos[5][0], jPos[5][1], '#38bdf8', 56);
    this._drawPatchCable(ctx, jPos[2][0], jPos[2][1], jPos[7][0], jPos[7][1], '#fbbf24', 36);
  }

  _drawMoog55(ctx, w, h) {
    // Classic Walnut-Cheeked Moog System 55 Modular Cabinet + 904A 24dB/oct Ladder Filter
    ctx.fillStyle = '#090705';
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.06, cy = h * 0.08, cw = w * 0.88, ch = h * 0.84;
    const cheekW = Math.max(18, cw * 0.032);

    // Rich American walnut wood cabinet cheeks left & right
    for (const wx of [cx, cx + cw - cheekW]) {
      const wg = ctx.createLinearGradient(wx, cy, wx + cheekW, cy);
      wg.addColorStop(0, '#3a2010'); wg.addColorStop(0.5, '#6b3e22'); wg.addColorStop(1, '#2a160a');
      ctx.fillStyle = wg;
      ctx.fillRect(wx, cy, cheekW, ch);
    }

    // Matte black anodized Moog modular aluminum chassis
    const px = cx + cheekW, pw = cw - cheekW * 2;
    ctx.fillStyle = '#111318';
    ctx.fillRect(px, cy, pw, ch);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(px, cy, pw, ch);

    ctx.font = `800 12px ${MONO}`;
    ctx.fillStyle = '#fef3c7';
    ctx.textAlign = 'left';
    ctx.fillText('MOOG SYSTEM 55 · 904A VOLTAGE-CONTROLLED LOWPASS LADDER FILTER', px + 22, cy + 28);

    // Recessed Filter Response & Harmonic Analyzer Window
    const vx = px + 22, vy = cy + 44, vw = pw - 44, vh = ch * 0.48;
    ctx.fillStyle = '#05070a';
    ctx.strokeStyle = '#475569';
    ctx.beginPath(); ctx.roundRect(vx, vy, vw, vh, 6); ctx.fill(); ctx.stroke();

    // Live 32-band warm amber ladder spectrum bars
    const bw = (vw - 20) / 32;
    const cutoffIdx = 6 + this.bass * 18 + this.mid * 6;
    for (let i = 0; i < 32; i++) {
      const roll = i > cutoffIdx ? Math.exp(-(i - cutoffIdx) * 0.22) : 1.0;
      const bh = this.bands[i] * roll * (vh - 28);
      ctx.fillStyle = i < cutoffIdx ? 'rgba(251, 191, 36, 0.42)' : 'rgba(245, 158, 11, 0.16)';
      ctx.fillRect(vx + 10 + i * bw + 1.5, vy + vh - 10 - bh, Math.max(2, bw - 3), bh);
    }

    // Glowing 24dB/oct resonant ladder filter transfer curve (obeys showEqLine)
    if (this.showEqLine !== false) {
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      for (let i = 0; i <= 80; i++) {
        const u = i / 80;
        const binPos = u * 31;
        const slope = binPos > cutoffIdx ? Math.max(-0.55, -(binPos - cutoffIdx) * 0.048) : 0;
        const resPeak = Math.exp(-Math.pow((binPos - cutoffIdx) * 0.45, 2)) * (0.24 + this.energy * 0.48);
        const y = vy + vh * 0.56 - (slope + resPeak) * (vh * 0.72);
        const clampedY = Math.max(vy + 12, Math.min(vy + vh - 12, y));
        if (i === 0) ctx.moveTo(vx + 10 + u * (vw - 20), clampedY);
        else ctx.lineTo(vx + 10 + u * (vw - 20), clampedY);
      }
      ctx.stroke();
    }

    // Bottom Row: 6 Iconic Black-Fluted Silver-Cap Moog Knobs + Patch Jacks
    const ky = vy + vh + (ch - (vy + vh - cy)) * 0.44;
    const kr = Math.min(26, Math.max(15, ch * 0.075));
    const labels = ['CUTOFF', 'REGEN', 'RANGE', 'CONTOUR', '921B DETUNE', 'CP3 MIX'];
    const vals = [cutoffIdx / 31, 0.4 + this.energy * 0.55, 0.62, 0.35 + this.bass * 0.6, 0.5 + Math.sin(this.time) * 0.15, 0.78];
    for (let k = 0; k < 6; k++) {
      this._drawKnob(ctx, vx + (k + 0.5) * (vw / 6), ky, kr, vals[k], labels[k], 'moog');
    }
  }

  _drawTb303(ctx, w, h) {
    // Roland TB-303 Silver Brushed Aluminum Bass Line Acid Synth
    ctx.fillStyle = '#070a0f';
    ctx.fillRect(0, 0, w, h);

    const mx = w * 0.07, my = h * 0.08, mw = w * 0.86, mh = h * 0.84;
    const silver = ctx.createLinearGradient(mx, my, mx, my + mh);
    silver.addColorStop(0, '#d8dee6'); silver.addColorStop(0.5, '#bcc6d2'); silver.addColorStop(1, '#98a4b4');
    ctx.fillStyle = silver;
    ctx.beginPath(); ctx.roundRect(mx, my, mw, mh, 10); ctx.fill();
    ctx.strokeStyle = '#475569'; ctx.lineWidth = 2; ctx.stroke();

    // Dark charcoal upper knob bezel strip
    ctx.fillStyle = '#1e242d';
    ctx.fillRect(mx + 14, my + 14, mw - 28, mh * 0.25);

    ctx.font = `800 13px ${MONO}`;
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'left';
    ctx.fillText('TB-303 COMPUTER CONTROLLED BASS LINE', mx + 28, my + 38);
    ctx.fillStyle = '#4ade80';
    ctx.textAlign = 'right';
    ctx.fillText(`STEP ${String(this.stepIdx + 1).padStart(2, '0')} · ACID RESO ${Math.round(this.bass * 100)}%`, mx + mw - 28, my + 38);

    // 6 Classic Acid Control Knobs inside dark strip
    const kLabs = ['TUNING', 'CUTOFF', 'RESONANCE', 'ENV MOD', 'DECAY', 'ACCENT'];
    const kVals = [0.5, 0.25 + this.mid * 0.7, 0.45 + this.bass * 0.5, 0.4 + this.energy * 0.55, 0.52, 0.3 + this.high * 0.65];
    const kr = Math.min(20, Math.max(12, mh * 0.048));
    for (let k = 0; k < 6; k++) {
      this._drawKnob(ctx, mx + 28 + (k + 0.5) * ((mw - 56) / 6), my + mh * 0.145 + 12, kr, kVals[k], kLabs[k], 'moog');
    }

    // Center Recessed Dark Glass Acid Spectrum Bay
    const gx = mx + 24, gy = my + mh * 0.29, gw = mw - 48, gh = mh * 0.42;
    ctx.fillStyle = '#060c09';
    ctx.beginPath(); ctx.roundRect(gx, gy, gw, gh, 6); ctx.fill();
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 1.5; ctx.stroke();

    const bw = (gw - 20) / 32;
    for (let i = 0; i < 32; i++) {
      const bh = this.bands[i] * (gh - 20);
      ctx.fillStyle = this.bands[i] > 0.72 ? '#fde047' : '#22c55e';
      ctx.fillRect(gx + 10 + i * bw + 1.5, gy + gh - 10 - bh, Math.max(2, bw - 3), bh);
      if (this.peaks[i] > 0.02) {
        ctx.fillStyle = '#bbf7d0';
        ctx.fillRect(gx + 10 + i * bw + 1.5, gy + gh - 12 - this.peaks[i] * (gh - 20), Math.max(2, bw - 3), 2);
      }
    }

    // Bottom 16-Step Roland Acid Key Pad Row with Glowing Red Step LEDs
    const sy = gy + gh + 18, sh = mh - (sy - my) - 20;
    const stepW = gw / 16;
    for (let i = 0; i < 16; i++) {
      const sx = gx + i * stepW + 3;
      const active = i === this.stepIdx;
      const isBlack = [1, 3, 6, 8, 10, 13, 15].includes(i);
      ctx.fillStyle = isBlack ? '#1e293b' : '#f1f5f9';
      ctx.strokeStyle = active ? '#ef4444' : '#64748b';
      ctx.lineWidth = active ? 2 : 1;
      ctx.beginPath(); ctx.roundRect(sx, sy + 18, stepW - 6, sh - 22, 4); ctx.fill(); ctx.stroke();

      // Red step LED above each key
      ctx.fillStyle = active ? '#ef4444' : '#450a0a';
      ctx.beginPath(); ctx.arc(sx + (stepW - 6) * 0.5, sy + 8, 4.5, 0, Math.PI * 2); ctx.fill();
    }
  }

  _drawClouds(ctx, w, h) {
    // Mutable Instruments Clouds (18HP Eurorack Granular Texture Synthesizer) — Brushed Aluminum Panel + Optical Granular Cloud Buffer
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 24, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    bg.addColorStop(0, '#101828');
    bg.addColorStop(0.65, '#070b14');
    bg.addColorStop(1, '#020408');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Eurorack anodized aluminum module enclosure with wood studio cheek accents
    const padX = Math.max(24, w * 0.065), padY = Math.max(22, h * 0.065);
    const mw = w - padX * 2, mh = h - padY * 2;
    const panelG = ctx.createLinearGradient(padX, padY, padX + mw, padY + mh);
    panelG.addColorStop(0, '#e2e8f0');
    panelG.addColorStop(0.45, '#cbd5e1');
    panelG.addColorStop(0.85, '#94a3b8');
    panelG.addColorStop(1, '#cbd5e1');
    ctx.fillStyle = panelG;
    ctx.beginPath(); ctx.roundRect(padX, padY, mw, mh, 12); ctx.fill();
    ctx.strokeStyle = '#475569'; ctx.lineWidth = 2; ctx.stroke();

    // Bead-blasted anodized aluminum micro-grain (subtle Mutable Instruments Eurorack finish)
    const matte = getSurfacePattern(ctx, 'anodized-matte');
    if (matte) {
      ctx.save();
      ctx.beginPath(); ctx.roundRect(padX, padY, mw, mh, 12); ctx.clip();
      ctx.fillStyle = matte;
      ctx.fillRect(padX, padY, mw, mh);
      ctx.restore();
    }

    // Eurorack M3 knurled mounting screws in 4 corners
    for (const [sx, sy] of [[padX + 16, padY + 14], [padX + mw - 16, padY + 14], [padX + 16, padY + mh - 14], [padX + mw - 16, padY + mh - 14]]) {
      drawChassisScrew(ctx, sx, sy, 5.2, 'silver');
    }

    // Authentic silkscreened top nameplate
    ctx.textAlign = 'left';
    ctx.font = `800 13px ${MONO}`; ctx.fillStyle = '#0f172a';
    ctx.fillText('MUTABLE INSTRUMENTS · CLOUDS', padX + 34, padY + 26);
    ctx.font = `600 9.5px ${MONO}`; ctx.fillStyle = '#475569';
    ctx.fillText('GRANULAR TEXTURE SYNTHESIZER · 16-BIT 32kHz STEREO BUFFER', padX + 34, padY + 41);

    // 4-LED buffer level / blend mode ladder (top right)
    const ledX0 = padX + mw - 142, ledY = padY + 22;
    const ledCols = ['#22c55e', '#22c55e', '#f59e0b', '#ef4444'];
    for (let k = 0; k < 4; k++) {
      const lit = this.energy > k * 0.22;
      ctx.fillStyle = lit ? ledCols[k] : '#334155';
      ctx.beginPath(); ctx.arc(ledX0 + k * 24, ledY, 5.5, 0, Math.PI * 2); ctx.fill();
      if (lit) {
        ctx.fillStyle = ledCols[k]; ctx.globalAlpha = 0.28;
        ctx.beginPath(); ctx.arc(ledX0 + k * 24, ledY, 12, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }
    }

    // Central recessed glass granular cloud display window
    const winX = padX + 26, winY = padY + 54;
    const winW = mw - 52, winH = mh * 0.56;
    const winG = ctx.createRadialGradient(winX + winW * 0.5, winY + winH * 0.5, 16, winX + winW * 0.5, winY + winH * 0.5, Math.max(winW, winH) * 0.65);
    winG.addColorStop(0, '#0d1a34');
    winG.addColorStop(0.65, '#050b18');
    winG.addColorStop(1, '#02040a');
    ctx.fillStyle = winG;
    ctx.beginPath(); ctx.roundRect(winX, winY, winW, winH, 10); ctx.fill();
    ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 2.5; ctx.stroke();

    ctx.save();
    ctx.beginPath(); ctx.roundRect(winX + 2, winY + 2, winW - 4, winH - 4, 8); ctx.clip();

    const cx = winX + winW * 0.5, cy = winY + winH * 0.5;
    const R = Math.min(winW * 0.34, winH * 0.42);

    // Subtle polar stereo buffer reticle + freeze-window audio waveform ribbon
    for (let k = 1; k <= 3; k++) {
      ctx.strokeStyle = `rgba(56, 189, 248, ${(0.10 + this.bass * 0.16).toFixed(2)})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(cx, cy, R * (0.34 * k), 0, Math.PI * 2); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.10)';
    ctx.beginPath();
    ctx.moveTo(winX, cy); ctx.lineTo(winX + winW, cy);
    ctx.moveTo(cx, winY); ctx.lineTo(cx, winY + winH);
    ctx.stroke();

    // Live stereo grain buffer ribbon across the center horizon
    ctx.beginPath();
    for (let i = 0; i < 32; i++) {
      const gx = winX + 14 + (i / 31) * (winW - 28);
      const gy = cy - (this.bands[i] - 0.18) * (winH * 0.42) * Math.sin(this.time * 4 + i * 0.5);
      if (i === 0) ctx.moveTo(gx, gy); else ctx.lineTo(gx, gy);
    }
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.38)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 72 shimmering micro-grains orbiting with luminous pastel-cyan/violet/mint bokeh halos
    ctx.globalCompositeOperation = 'lighter';
    const cols = ['#38bdf8', '#c084fc', '#2dd4bf'];
    for (let i = 0; i < this.grains.length; i++) {
      const g = this.grains[i];
      const b = this.bands[i % 32];
      const a = g.ang + this.time * (0.26 + g.spd * 0.44 + this.mid * 0.32);
      const rad = R * g.rad + Math.sin(this.time * 2.1 + i) * (10 + b * 44);
      const px = cx + Math.cos(a) * rad * 1.48;
      const py = cy + Math.sin(a) * rad * 0.84;
      const gr = 2.8 + b * 14;

      // Subtle motion trail behind grain
      const pa = a - 0.14;
      const tx = cx + Math.cos(pa) * rad * 1.48;
      const ty = cy + Math.sin(pa) * rad * 0.84;
      ctx.strokeStyle = cols[g.hue];
      ctx.globalAlpha = 0.16 + b * 0.32;
      ctx.lineWidth = 1.2 + b * 2.2;
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(px, py); ctx.stroke();
      ctx.globalAlpha = 1;

      const gg = ctx.createRadialGradient(px, py, 0.5, px, py, gr * 2.3);
      gg.addColorStop(0, '#ffffff');
      gg.addColorStop(0.32, cols[g.hue]);
      gg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gg;
      ctx.beginPath(); ctx.arc(px, py, gr * 2.3, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    // Bottom Eurorack tactile control strip: 5 signature Mutable Instruments knobs + CV patch jacks
    const ctrlY = winY + winH + (mh - (winY - padY) - winH) * 0.52;
    const knobSpecs = [
      ['POSITION', 0.25 + this.centroid * 0.65, '#38bdf8'],
      ['SIZE', 0.35 + this.bass * 0.58, '#c084fc'],
      ['PITCH', 0.50 + (this.mid - 0.3) * 0.45, '#2dd4bf'],
      ['DENSITY', 0.28 + this.energy * 0.66, '#f59e0b'],
      ['TEXTURE', 0.30 + this.high * 0.64, '#f472b6'],
    ];
    const spacing = (mw - 90) / knobSpecs.length;
    const knobR = Math.max(15, Math.min(26, mh * 0.068));
    knobSpecs.forEach(([label, val, col], idx) => {
      const kx = padX + 45 + spacing * (idx + 0.5);
      this._drawKnob(ctx, kx, ctrlY - 6, knobR, Math.max(0.05, Math.min(0.95, val)), label, 'silver');
      // Subtle colored Mutable Instruments encoder halo ring
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(kx, ctrlY - 6, knobR + 3.5, Math.PI * 0.75, Math.PI * (0.75 + Math.max(0.05, Math.min(0.95, val)) * 1.5)); ctx.stroke();
      ctx.globalAlpha = 1;
      // 3.5mm Eurorack CV jack nut underneath each knob
      const jy = ctrlY + knobR + 24;
      if (jy < padY + mh - 14) {
        ctx.fillStyle = '#475569'; ctx.beginPath(); ctx.arc(kx, jy, 7.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#090d16'; ctx.beginPath(); ctx.arc(kx, jy, 4.2, 0, Math.PI * 2); ctx.fill();
      }
    });

    // Draped live-pulsing modular patch cable connecting POSITION -> DENSITY CV jacks
    const j1x = padX + 45 + spacing * 0.5;
    const j2x = padX + 45 + spacing * 3.5;
    const jy = Math.min(padY + mh - 18, ctrlY + knobR + 24);
    this._drawPatchCable(ctx, j1x, jy, j2x, jy, '#0284c7', 26);
  }

  _drawFairlightCmi(ctx, w, h) {
    // 1979 Fairlight CMI Series IIx — Beveled Studio CRT Monitor + Glowing P31 Green-Phosphor Page D 3D Harmonic Waterfall
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 30, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    bg.addColorStop(0, '#14171c');
    bg.addColorStop(0.65, '#0b0d11');
    bg.addColorStop(1, '#040507');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Classic Australian studio putty/charcoal CRT monitor bezel housing
    const padX = Math.max(24, w * 0.055), padY = Math.max(20, h * 0.055);
    const monW = w - padX * 2, monH = h - padY * 2;
    const bezelG = ctx.createLinearGradient(padX, padY, padX, padY + monH);
    bezelG.addColorStop(0, '#363b42');
    bezelG.addColorStop(0.5, '#23272d');
    bezelG.addColorStop(1, '#15181d');
    ctx.fillStyle = bezelG;
    ctx.beginPath(); ctx.roundRect(padX, padY, monW, monH, 18); ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'; ctx.lineWidth = 1.5; ctx.stroke();

    // Recessed curved glass P31 green-phosphor CRT screen
    const scrX = padX + 24, scrY = padY + 24;
    const scrW = monW - 48, scrH = monH - 64;
    const crtG = ctx.createRadialGradient(scrX + scrW * 0.5, scrY + scrH * 0.5, 20, scrX + scrW * 0.5, scrY + scrH * 0.5, Math.max(scrW, scrH) * 0.65);
    crtG.addColorStop(0, '#04190a');
    crtG.addColorStop(0.7, '#020d05');
    crtG.addColorStop(1, '#010502');
    ctx.fillStyle = crtG;
    ctx.beginPath(); ctx.roundRect(scrX, scrY, scrW, scrH, 14); ctx.fill();
    ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 4; ctx.stroke();

    ctx.save();
    ctx.beginPath(); ctx.roundRect(scrX + 2, scrY + 2, scrW - 4, scrH - 4, 12); ctx.clip();

    // Page D Header & Right-Side Fairlight CMI Harmonic Telemetry Column
    const showSidebar = scrW > 640;
    const sideW = showSidebar ? 185 : 0;
    const plotX = scrX + 26, plotY = scrY + 52;
    const plotW = scrW - 52 - sideW, plotH = scrH - 76;

    // Subtle P31 grid axes
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = 0; gx <= 8; gx++) {
      const x = plotX + (gx / 8) * plotW;
      ctx.moveTo(x, plotY); ctx.lineTo(x, plotY + plotH);
    }
    ctx.stroke();

    // 3D Page D Harmonic Waterfall with glowing P31 phosphor bloom
    const topY = plotY + plotH * 0.10, botY = plotY + plotH * 0.96;
    for (let r = this.cmiRows - 1; r >= 0; r--) {
      const hIdx = (this.cmiHead - r + this.cmiRows) % this.cmiRows;
      const off = hIdx * 32;
      const depth = r / (this.cmiRows - 1);
      const yBase = botY - depth * (botY - topY);
      const rowW = plotW * (1 - depth * 0.22);
      const x0 = plotX + (plotW - rowW) * 0.5 + depth * 18;

      ctx.beginPath();
      ctx.moveTo(x0, yBase);
      for (let i = 0; i < 32; i++) {
        const px = x0 + (i / 31) * rowW;
        const py = yBase - this.cmiData[off + i] * (plotH * 0.34 * (1 - depth * 0.28));
        ctx.lineTo(px, py);
      }
      ctx.lineTo(x0 + rowW, yBase);
      ctx.closePath();
      ctx.fillStyle = '#020b04';
      ctx.fill();

      // Outer phosphor bloom on near slices
      if (r < 6) {
        ctx.strokeStyle = `rgba(34, 197, 94, ${(0.24 - r * 0.03).toFixed(2)})`;
        ctx.lineWidth = 4.5;
        ctx.stroke();
      }
      ctx.strokeStyle = r === 0 ? '#dcfce7' : `rgba(74, 222, 128, ${(0.88 - depth * 0.66).toFixed(2)})`;
      ctx.lineWidth = r === 0 ? 2.2 : 1.25;
      ctx.stroke();
    }

    // Harmonic index labels along front edge
    ctx.font = `700 9px ${MONO}`; ctx.fillStyle = 'rgba(74, 222, 128, 0.72)'; ctx.textAlign = 'center';
    for (const hNum of [1, 4, 8, 12, 16, 20, 24, 28, 32]) {
      const hx = plotX + ((hNum - 1) / 31) * plotW;
      ctx.fillText(`H${hNum}`, hx, botY + 14);
    }

    // Right-hand authentic Fairlight CMI IIx Page D Parameter Matrix + Light-Pen cursor
    if (showSidebar) {
      const sx = scrX + scrW - sideW - 12;
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.28)';
      ctx.lineWidth = 1;
      ctx.strokeRect(sx, plotY, sideW - 8, plotH);

      ctx.textAlign = 'left';
      ctx.font = `700 10px ${MONO}`; ctx.fillStyle = '#86efac';
      ctx.fillText('PAGE D · 3D VIEW', sx + 12, plotY + 20);
      ctx.font = `600 9.5px ${MONO}`; ctx.fillStyle = '#4ade80';
      const rows = [
        `VOICE : ORCH5.VC`,
        `SRATE : 30.2 kHz`,
        `BITS  : 8-BIT PCM`,
        `FUND  : ${Math.round(110 + this.bass * 330)} Hz`,
        `PEAK  : ${Math.round(this.energy * 100)}%`,
        `LOW   : ${(this.bass * 100).toFixed(0).padStart(2, '0')}%`,
        `MID   : ${(this.mid * 100).toFixed(0).padStart(2, '0')}%`,
        `HIGH  : ${(this.high * 100).toFixed(0).padStart(2, '0')}%`,
        `PEN   : TRACKING`,
      ];
      rows.forEach((line, idx) => {
        ctx.fillText(line, sx + 12, plotY + 44 + idx * 19);
      });

      // Live vertical harmonic bar meter inside Page D sidebar
      const mbY = plotY + plotH - 64;
      ctx.fillStyle = 'rgba(34, 197, 94, 0.16)';
      ctx.fillRect(sx + 12, mbY, sideW - 32, 46);
      for (let i = 0; i < 16; i++) {
        const v = this.bands[i * 2];
        const bh = Math.max(2, v * 40);
        ctx.fillStyle = v > 0.7 ? '#dcfce7' : '#4ade80';
        ctx.fillRect(sx + 15 + i * ((sideW - 38) / 16), mbY + 43 - bh, 5, bh);
      }
    }

    // Subtle CRT horizontal phosphor scanlines & curved glass glare
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    for (let y = scrY; y < scrY + scrH; y += 3) {
      ctx.fillRect(scrX, y, scrW, 1);
    }
    const glare = ctx.createLinearGradient(scrX, scrY, scrX + scrW * 0.45, scrY + scrH * 0.4);
    glare.addColorStop(0, 'rgba(187, 247, 208, 0.08)');
    glare.addColorStop(1, 'rgba(187, 247, 208, 0)');
    ctx.fillStyle = glare;
    ctx.fillRect(scrX, scrY, scrW, scrH);

    // Top CRT command line banner
    ctx.textAlign = 'left';
    ctx.font = `700 10.5px ${MONO}`; ctx.fillStyle = '#86efac';
    ctx.fillText('FAIRLIGHT CMI SERIES IIx · PAGE D HARMONIC ANALYZER', scrX + 20, scrY + 26);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(134, 239, 172, 0.75)';
    ctx.fillText('SYDNEY 1979 · P31 PHOSPHOR', scrX + scrW - 20, scrY + 26);
    ctx.restore();

    // Bottom monitor bezel nameplate & green power jewel LED
    ctx.textAlign = 'left';
    ctx.font = `800 11px ${MONO}`; ctx.fillStyle = '#cbd5e1';
    ctx.fillText('FAIRLIGHT  CMI  IIx', padX + 28, padY + monH - 16);
    ctx.fillStyle = '#22c55e';
    ctx.beginPath(); ctx.arc(padX + monW - 34, padY + monH - 20, 4.5, 0, Math.PI * 2); ctx.fill();
  }

}
