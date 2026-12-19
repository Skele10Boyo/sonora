// Sonora — Spectrum Analyzer PCB Circuitry Suite (5 Photoreal Electronic Circuit Boards)
// Live audio energy visibly propagates along 45°-mitered copper traces from audio input jacks
// through active bandpass op-amps, comparators & driver ICs to illuminate LED ladders & SMD parts.
// All board layouts use computeAdaptiveDeckRect for crisp scaling across 16:9 and 21:9/32:9 ultrawides,
// U.S. Imperial PCB dimensions (IN / MIL), and strictly honor `this.showEqLine`.

import { computeAdaptiveDeckRect } from './brand-emblems.js';

const BANDS_10_LABELS = ['31Hz', '63Hz', '125', '250', '500', '1kHz', '2kHz', '4kHz', '8kHz', '16k'];
const BANDS_7_LABELS  = ['63 Hz', '160 Hz', '400 Hz', '1 kHz', '2.5 kHz', '6.25 kHz', '16 kHz'];
const BANDS_12_LABELS = ['32', '64', '125', '250', '500', '1k', '2k', '3.5k', '5k', '8k', '12k', '16k'];
const BANDS_16_LABELS = ['31', '45', '63', '90', '125', '180', '250', '500', '1k', '1.8k', '2.8k', '4k', '6.3k', '9k', '12k', '16k'];

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export class CircuitPcbSuite {
  constructor() {
    this.time = 0;
    this.showEqLine = true;
    this.bandSmooth = new Float32Array(16);
    this.bandPeak = new Float32Array(16);
    this.bandPeakHold = new Float32Array(16);
    this.threeSmooth = new Float32Array(3);
    this.threePeak = new Float32Array(3);
    this.rmsSmooth = 0;
    this.pulsePhase = 0;
    this._weavePatterns = new Map();
  }

  _getFiberglassPattern(ctx, key, baseColor, lineA, lineB) {
    if (this._weavePatterns.has(key)) return this._weavePatterns.get(key);
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const g = c.getContext('2d');
    g.fillStyle = baseColor;
    g.fillRect(0, 0, 16, 16);
    g.fillStyle = lineA;
    g.fillRect(0, 0, 8, 2);
    g.fillRect(8, 8, 8, 2);
    g.fillStyle = lineB;
    g.fillRect(0, 0, 2, 8);
    g.fillRect(8, 8, 2, 8);
    const pat = ctx.createPattern(c, 'repeat');
    this._weavePatterns.set(key, pat);
    return pat;
  }

  _sampleAudio(data, dt) {
    const spec = data && data.spec ? data.spec : null;
    const len = spec ? spec.length : 0;
    const step = Math.max(0.004, Math.min(0.05, dt || 0.016));
    this.time += step;
    this.pulsePhase += step * 2.4;

    // Sample 16 log-spaced bands
    for (let i = 0; i < 16; i++) {
      let val = 0;
      if (len > 4) {
        const t0 = Math.pow(i / 16, 1.85);
        const t1 = Math.pow((i + 1) / 16, 1.85);
        const b0 = Math.max(1, Math.floor(t0 * (len * 0.72)));
        const b1 = Math.max(b0 + 1, Math.min(len - 1, Math.floor(t1 * (len * 0.72))));
        let sum = 0;
        let peak = 0;
        for (let b = b0; b < b1; b++) {
          const v = spec[b] / 255;
          sum += v;
          if (v > peak) peak = v;
        }
        val = clamp01((sum / Math.max(1, b1 - b0)) * 0.55 + peak * 0.62);
      }
      const prev = this.bandSmooth[i];
      const coeff = val > prev ? Math.min(1, step * 24) : Math.min(1, step * 7.5);
      this.bandSmooth[i] = prev + (val - prev) * coeff;
      if (this.bandSmooth[i] >= this.bandPeak[i]) {
        this.bandPeak[i] = this.bandSmooth[i];
        this.bandPeakHold[i] = 0.55;
      } else {
        this.bandPeakHold[i] -= step;
        if (this.bandPeakHold[i] <= 0) {
          this.bandPeak[i] = Math.max(this.bandSmooth[i], this.bandPeak[i] - step * 0.7);
        }
      }
    }

    // 3-band analog (Bass 100Hz, Mid 1kHz, Treble 10kHz)
    const bass = clamp01(
      (this.bandSmooth[0] * 0.35 + this.bandSmooth[1] * 0.4 + this.bandSmooth[2] * 0.25) * 1.15
      + ((data && data.bass) ? data.bass * 0.25 : 0)
    );
    const mid = clamp01(
      (this.bandSmooth[5] * 0.22 + this.bandSmooth[6] * 0.28 + this.bandSmooth[7] * 0.28 + this.bandSmooth[8] * 0.22) * 1.18
      + ((data && data.mid) ? data.mid * 0.22 : 0)
    );
    const treble = clamp01(
      (this.bandSmooth[11] * 0.25 + this.bandSmooth[12] * 0.28 + this.bandSmooth[13] * 0.27 + this.bandSmooth[14] * 0.20) * 1.25
      + ((data && data.high) ? data.high * 0.25 : 0)
    );
    const targets = [bass, mid, treble];
    for (let i = 0; i < 3; i++) {
      const p = this.threeSmooth[i];
      const a = targets[i] > p ? Math.min(1, step * 26) : Math.min(1, step * 6.5);
      this.threeSmooth[i] = p + (targets[i] - p) * a;
      this.threePeak[i] = Math.max(this.threeSmooth[i], this.threePeak[i] - step * 0.42);
    }

    const rms = data && typeof data.rms === 'number' ? data.rms : (bass + mid + treble) / 3;
    this.rmsSmooth += (clamp01(rms * 1.45) - this.rmsSmooth) * Math.min(1, step * 14);
  }

  _drawTracePath(ctx, pts, baseStroke, width, energy, glowColor, phaseOffset = 0, dashed = false) {
    if (!pts || pts.length < 2) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (dashed) ctx.setLineDash([4, 3]);

    // Base copper trace
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.strokeStyle = baseStroke;
    ctx.lineWidth = width;
    ctx.stroke();

    // Live energized trace glow + traveling electron pulse packet
    if (energy > 0.04) {
      ctx.strokeStyle = glowColor;
      ctx.globalAlpha = clamp01(energy * 0.85);
      ctx.lineWidth = width * (1.15 + energy * 0.55);
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = 4 + energy * 10;
      ctx.stroke();

      // Compute polyline total length for traveling signal pulse
      let totalLen = 0;
      const segLens = [];
      for (let i = 1; i < pts.length; i++) {
        const dx = pts[i][0] - pts[i - 1][0];
        const dy = pts[i][1] - pts[i - 1][1];
        const sl = Math.hypot(dx, dy);
        segLens.push(sl);
        totalLen += sl;
      }
      if (totalLen > 12) {
        const speed = 0.7 + energy * 1.3;
        const pNorm = (this.time * speed + phaseOffset) % 1;
        const targetDist = pNorm * totalLen;
        let acc = 0;
        let px = pts[0][0];
        let py = pts[0][1];
        for (let i = 0; i < segLens.length; i++) {
          if (acc + segLens[i] >= targetDist) {
            const f = segLens[i] > 0 ? (targetDist - acc) / segLens[i] : 0;
            px = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f;
            py = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f;
            break;
          }
          acc += segLens[i];
        }
        ctx.globalAlpha = clamp01(0.45 + energy * 0.55);
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = glowColor;
        ctx.shadowBlur = 10 + energy * 12;
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.8, width * 1.15), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  _drawVia(ctx, x, y, r, ringColor = '#e2c074', holeColor = '#0c1624') {
    ctx.fillStyle = ringColor;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = holeColor;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.48, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawMountingHole(ctx, x, y, r, label, style = 'kicad') {
    ctx.save();
    // Outer courtyard keepout ring
    ctx.strokeStyle = style === 'gold' ? 'rgba(232,196,110,0.45)' : 'rgba(186,104,200,0.55)';
    ctx.lineWidth = Math.max(1, r * 0.08);
    ctx.beginPath();
    ctx.arc(x, y, r * 1.38, 0, Math.PI * 2);
    ctx.stroke();

    // Copper/Cyan plated annular ring
    const ringGrad = ctx.createRadialGradient(x - r * 0.25, y - r * 0.25, r * 0.2, x, y, r);
    if (style === 'gold') {
      ringGrad.addColorStop(0, '#fae09b');
      ringGrad.addColorStop(0.65, '#cfa047');
      ringGrad.addColorStop(1, '#8c6522');
    } else {
      ringGrad.addColorStop(0, '#72f7ff');
      ringGrad.addColorStop(0.6, '#1cc5dc');
      ringGrad.addColorStop(1, '#0d738a');
    }
    ctx.fillStyle = ringGrad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    // Drilled through-hole
    ctx.fillStyle = '#09101a';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.56, 0, Math.PI * 2);
    ctx.fill();

    // Subtle metallic bevel highlight
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = Math.max(0.8, r * 0.06);
    ctx.beginPath();
    ctx.arc(x, y, r * 0.58, -Math.PI * 0.85, -Math.PI * 0.15);
    ctx.stroke();

    if (label) {
      ctx.fillStyle = 'rgba(220,235,250,0.82)';
      ctx.font = `600 ${Math.max(9, Math.round(r * 0.62))}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(label, x, y - r * 1.48);
    }
    ctx.restore();
  }

  _drawIcPackage(ctx, x, y, w, h, pinsPerSide, refDes, partNo, energy, glowHex, padColor = '#d6b46c') {
    ctx.save();
    // Courtyard silkscreen outline
    ctx.strokeStyle = 'rgba(186,120,210,0.42)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - w * 0.24, y - 3, w * 1.48, h + 6);

    // Gull-wing / DIP pins left & right
    const pinH = Math.max(2.2, (h * 0.78) / Math.max(1, pinsPerSide) * 0.52);
    const padW = w * 0.22;
    for (let i = 0; i < pinsPerSide; i++) {
      const py = y + h * 0.11 + (i / Math.max(1, pinsPerSide - 1)) * (h * 0.78) - pinH * 0.5;
      // Copper pad
      ctx.fillStyle = padColor;
      ctx.fillRect(x - padW, py - 0.6, padW, pinH + 1.2);
      ctx.fillRect(x + w, py - 0.6, padW, pinH + 1.2);
      // Tinned silver leg
      ctx.fillStyle = '#c8d4e0';
      ctx.fillRect(x - padW * 0.68, py, padW * 0.68, pinH);
      ctx.fillRect(x + w, py, padW * 0.68, pinH);
    }

    // Active thermal / logic halo when signal flows through IC
    if (energy > 0.08) {
      ctx.shadowColor = glowHex;
      ctx.shadowBlur = 8 + energy * 16;
    }

    // Molded epoxy IC body
    const bodyG = ctx.createLinearGradient(x, y, x + w, y + h);
    bodyG.addColorStop(0, '#2a303a');
    bodyG.addColorStop(0.5, '#191d24');
    bodyG.addColorStop(1, '#101319');
    ctx.fillStyle = bodyG;
    roundRectPath(ctx, x, y, w, h, 2.5);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.strokeStyle = energy > 0.15 ? glowHex : 'rgba(190,205,220,0.35)';
    ctx.globalAlpha = energy > 0.15 ? 0.35 + energy * 0.5 : 1;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Pin 1 semicircular notch & dot
    ctx.fillStyle = '#0c0f14';
    ctx.beginPath();
    ctx.arc(x + w * 0.5, y, Math.min(w * 0.18, 4.5), 0, Math.PI);
    ctx.fill();
    ctx.fillStyle = 'rgba(220,232,245,0.65)';
    ctx.beginPath();
    ctx.arc(x + w * 0.24, y + h * 0.16, Math.max(1.3, w * 0.06), 0, Math.PI * 2);
    ctx.fill();

    // Laser-etched IC markings
    ctx.fillStyle = 'rgba(218,228,240,0.85)';
    ctx.font = `700 ${Math.max(7.5, Math.round(w * 0.31))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(refDes, x + w * 0.5, y + h * (partNo ? 0.44 : 0.54));
    if (partNo) {
      ctx.fillStyle = 'rgba(165,185,205,0.72)';
      ctx.font = `500 ${Math.max(6.5, Math.round(w * 0.22))}px "JetBrains Mono", monospace`;
      ctx.fillText(partNo, x + w * 0.5, y + h * 0.68);
    }
    ctx.restore();
  }

  _drawSmdPart(ctx, x, y, w, h, vertical, type, label, energy = 0, glowHex = '#38bdf8', labelBelow = false) {
    ctx.save();
    const bw = vertical ? h : w;
    const bh = vertical ? w : h;
    const bx = x - bw * 0.5;
    const by = y - bh * 0.5;

    // Courtyard violet/silkscreen box
    ctx.strokeStyle = 'rgba(186,112,216,0.35)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(bx - 2, by - 2, bw + 4, bh + 4);

    // Solder end caps
    ctx.fillStyle = '#c9d4de';
    if (vertical) {
      ctx.fillRect(bx, by, bw, bh * 0.24);
      ctx.fillRect(bx, by + bh * 0.76, bw, bh * 0.24);
    } else {
      ctx.fillRect(bx, by, bw * 0.24, bh);
      ctx.fillRect(bx + bw * 0.76, by, bw * 0.24, bh);
    }

    // Body color (resistor = dark charcoal-blue, capacitor = warm ceramic tan)
    ctx.fillStyle = type === 'C' ? '#a67b4b' : '#1b2430';
    if (vertical) {
      ctx.fillRect(bx + 0.5, by + bh * 0.24, bw - 1, bh * 0.52);
    } else {
      ctx.fillRect(bx + bw * 0.24, by + 0.5, bw * 0.52, bh - 1);
    }

    if (energy > 0.22) {
      ctx.fillStyle = glowHex;
      ctx.globalAlpha = clamp01((energy - 0.15) * 0.55);
      ctx.fillRect(bx + 1, by + 1, bw - 2, bh - 2);
      ctx.globalAlpha = 1;
    }

    if (label) {
      ctx.fillStyle = 'rgba(205,224,242,0.78)';
      ctx.font = `600 ${Math.max(7, Math.round(Math.max(w, h) * 0.52))}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      if (labelBelow) {
        ctx.textBaseline = 'top';
        ctx.fillText(label, x, by + bh + 3.5);
      } else {
        ctx.textBaseline = 'bottom';
        ctx.fillText(label, x, by - 3.5);
      }
    }
    ctx.restore();
  }

  _drawThroughHoleLed(ctx, x, y, r, lit, rgb, label, isSquare = false) {
    ctx.save();
    const [cr, cg, cb] = rgb;
    const on = clamp01(lit);

    // PCB silkscreen outline & flat cathode chamfer
    ctx.strokeStyle = 'rgba(195,120,220,0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - r * 1.45, y - r * 1.45, r * 2.9, r * 2.9);

    ctx.strokeStyle = 'rgba(218,234,250,0.72)';
    ctx.lineWidth = Math.max(1, r * 0.12);
    ctx.beginPath();
    ctx.arc(x, y, r * 1.18, 0.25, Math.PI * 2 - 0.25);
    ctx.stroke();

    // Two solder through-hole pads underneath lens
    ctx.fillStyle = '#cfb06d';
    ctx.beginPath();
    ctx.arc(x - r * 0.42, y, r * 0.26, 0, Math.PI * 2);
    ctx.arc(x + r * 0.42, y, r * 0.26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0d1520';
    ctx.beginPath();
    ctx.arc(x - r * 0.42, y, r * 0.12, 0, Math.PI * 2);
    ctx.arc(x + r * 0.42, y, r * 0.12, 0, Math.PI * 2);
    ctx.fill();

    // Optical bloom when illuminated
    if (on > 0.04) {
      const bloom = ctx.createRadialGradient(x, y, r * 0.1, x, y, r * (2.2 + on * 2.6));
      bloom.addColorStop(0, `rgba(${cr},${cg},${cb},${(0.72 * on).toFixed(3)})`);
      bloom.addColorStop(0.4, `rgba(${cr},${cg},${cb},${(0.32 * on).toFixed(3)})`);
      bloom.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
      ctx.fillStyle = bloom;
      ctx.beginPath();
      ctx.arc(x, y, r * (2.2 + on * 2.6), 0, Math.PI * 2);
      ctx.fill();
    }

    // Translucent epoxy dome
    const dome = ctx.createRadialGradient(x - r * 0.28, y - r * 0.28, r * 0.08, x, y, r);
    const dim = 0.22 + on * 0.78;
    const hr = Math.min(255, Math.round(cr * dim + on * 155));
    const hg = Math.min(255, Math.round(cg * dim + on * 155));
    const hb = Math.min(255, Math.round(cb * dim + on * 155));
    dome.addColorStop(0, `rgba(${hr},${hg},${hb},${(0.55 + on * 0.45).toFixed(3)})`);
    dome.addColorStop(0.55, `rgba(${Math.round(cr * dim)},${Math.round(cg * dim)},${Math.round(cb * dim)},${(0.48 + on * 0.48).toFixed(3)})`);
    dome.addColorStop(1, `rgba(${Math.round(cr * 0.22)},${Math.round(cg * 0.22)},${Math.round(cb * 0.22)},0.78)`);

    ctx.fillStyle = dome;
    if (isSquare) {
      roundRectPath(ctx, x - r, y - r, r * 2, r * 2, r * 0.25);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crisp specular glass glint on dome
    ctx.fillStyle = `rgba(255,255,255,${(0.28 + on * 0.58).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(x - r * 0.3, y - r * 0.32, r * 0.26, r * 0.15, -0.6, 0, Math.PI * 2);
    ctx.fill();

    if (label) {
      ctx.fillStyle = 'rgba(218,234,250,0.88)';
      ctx.font = `600 ${Math.max(8, Math.round(r * 0.76))}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x - r * 1.72, y);
    }
    ctx.restore();
  }

  _drawOptionalScopeStrip(ctx, x, y, w, h, data, strokeColor) {
    if (this.showEqLine === false) return;
    const wave = data && data.wave ? data.wave : null;
    if (!wave || wave.length < 4) return;
    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 1.6;
    ctx.shadowColor = strokeColor;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    const samples = 96;
    for (let i = 0; i < samples; i++) {
      const idx = Math.floor((i / (samples - 1)) * (wave.length - 1));
      const v = (wave[idx] - 128) / 128;
      const px = x + (i / (samples - 1)) * w;
      const py = y + h * 0.5 + v * h * 0.44;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  /* =========================================================================
     PRESET 1: 3-Band Analog LED Spectrum Analyzer PCB (KiCad Blueprint Tribute)
     Faithful to the iconic blue FR-4 "ANALOG ONLY — NO MICROCONTROLLER — NO DSP" board
     ========================================================================= */
  _render3BandAnalog(ctx, w, h, data) {
    // Deep ESD workbench / KiCad dark navy backdrop with 0.050 IN imperial dot grid
    ctx.fillStyle = '#07111e';
    ctx.fillRect(0, 0, w, h);

    const gridStep = Math.max(18, Math.round(Math.min(w, h) * 0.028));
    ctx.fillStyle = 'rgba(130, 175, 225, 0.14)';
    for (let gx = (w % gridStep) * 0.5; gx < w; gx += gridStep) {
      for (let gy = (h % gridStep) * 0.5; gy < h; gy += gridStep) {
        ctx.fillRect(gx, gy, 1.4, 1.4);
      }
    }

    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 1.48, maxHeightRatio: 0.86 });
    const u = Math.min(rw / 920, rh / 660);

    // Subtle workbench drop shadow
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.72)';
    ctx.shadowBlur = 34 * u;
    ctx.shadowOffsetY = 12 * u;
    roundRectPath(ctx, rx, ry, rw, rh, 18 * u);
    ctx.fillStyle = '#234268';
    ctx.fill();
    ctx.restore();

    // Royal-blue FR-4 soldermask with subtle fiberglass weave & studio top light
    ctx.save();
    roundRectPath(ctx, rx, ry, rw, rh, 18 * u);
    ctx.clip();

    const pat = this._getFiberglassPattern(ctx, 'fr4-blue', '#25446b', 'rgba(255,255,255,0.025)', 'rgba(8,18,32,0.035)');
    ctx.fillStyle = pat || '#25446b';
    ctx.fillRect(rx, ry, rw, rh);

    const sheen = ctx.createLinearGradient(rx, ry, rx + rw, ry + rh);
    sheen.addColorStop(0, 'rgba(120,185,255,0.14)');
    sheen.addColorStop(0.45, 'rgba(30,65,110,0.0)');
    sheen.addColorStop(1, 'rgba(5,12,24,0.28)');
    ctx.fillStyle = sheen;
    ctx.fillRect(rx, ry, rw, rh);

    // Board edge cut & copper keepout margin
    ctx.strokeStyle = 'rgba(215,232,250,0.55)';
    ctx.lineWidth = Math.max(1.2, 1.8 * u);
    roundRectPath(ctx, rx + 2 * u, ry + 2 * u, rw - 4 * u, rh - 4 * u, 16 * u);
    ctx.stroke();

    // Mounting holes H1..H4
    const hm = 34 * u;
    const hr = 13.5 * u;
    this._drawMountingHole(ctx, rx + hm, ry + hm, hr, 'H1');
    this._drawMountingHole(ctx, rx + rw - hm, ry + hm, hr, 'H2');
    this._drawMountingHole(ctx, rx + hm, ry + rh - hm, hr, 'H3');
    this._drawMountingHole(ctx, rx + rw - hm, ry + rh - hm, hr, 'H4');

    // Crisp silkscreen header & footer
    ctx.fillStyle = 'rgba(226,238,252,0.92)';
    ctx.font = `700 ${Math.max(12, Math.round(18 * u))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('3-BAND LED SPECTRUM ANALYZER', rx + rw * 0.5, ry + 18 * u);

    ctx.fillStyle = 'rgba(196,218,242,0.78)';
    ctx.font = `600 ${Math.max(9, Math.round(11 * u))}px "JetBrains Mono", monospace`;
    ctx.fillText('PEAK LEVEL', rx + rw * 0.43, ry + 41 * u);

    ctx.fillStyle = 'rgba(214,230,248,0.82)';
    ctx.font = `600 ${Math.max(9, Math.round(11.5 * u))}px "JetBrains Mono", monospace`;
    ctx.textBaseline = 'bottom';
    ctx.fillText('ANALOG ONLY  —  NO MICROCONTROLLER  —  NO DSP  ·  5.50 × 4.00 IN', rx + rw * 0.5, ry + rh - 16 * u);

    // Horizontal silkscreen divider bus above J1 / J2
    const busY = ry + rh * 0.775;
    ctx.strokeStyle = 'rgba(210,228,248,0.58)';
    ctx.lineWidth = Math.max(1, 1.3 * u);
    ctx.beginPath();
    ctx.moveTo(rx + rw * 0.04, busY);
    ctx.lineTo(rx + rw * 0.96, busY);
    ctx.stroke();

    // Channel vertical silkscreen separators
    const sepY0 = ry + rh * 0.41;
    const sepY1 = busY - 6 * u;
    ctx.strokeStyle = 'rgba(210,228,248,0.34)';
    ctx.beginPath();
    ctx.moveTo(rx + rw * 0.355, sepY0);
    ctx.lineTo(rx + rw * 0.355, sepY1);
    ctx.moveTo(rx + rw * 0.655, sepY0);
    ctx.lineTo(rx + rw * 0.655, sepY1);
    ctx.stroke();

    // Silkscreen J1 AUDIO IN & J2 5 V DC labels
    ctx.fillStyle = 'rgba(222,236,250,0.86)';
    ctx.font = `600 ${Math.max(9, Math.round(11.5 * u))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('AUDIO IN', rx + rw * 0.125, busY - 5 * u);
    ctx.textAlign = 'right';
    ctx.fillText('5 V DC', rx + rw * 0.945, busY - 5 * u);

    // J1 3.5mm Audio Jack (bottom-left)
    const j1x = rx + rw * 0.145;
    const j1y = ry + rh * 0.875;
    ctx.strokeStyle = 'rgba(195,120,220,0.65)';
    ctx.lineWidth = 1.2 * u;
    ctx.strokeRect(j1x - 28 * u, j1y - 44 * u, 56 * u, 84 * u);
    // Metallic jack bushing
    const jackG = ctx.createRadialGradient(j1x - 4 * u, j1y - 4 * u, 2 * u, j1x, j1y, 16 * u);
    jackG.addColorStop(0, '#eef4fa');
    jackG.addColorStop(0.6, '#8ea0b2');
    jackG.addColorStop(1, '#394654');
    ctx.fillStyle = jackG;
    ctx.beginPath();
    ctx.arc(j1x, j1y, 14.5 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#070c14';
    ctx.beginPath();
    ctx.arc(j1x, j1y, 7.5 * u, 0, Math.PI * 2);
    ctx.fill();
    this._drawVia(ctx, j1x, j1y - 30 * u, 5.5 * u, '#d9b56c');
    this._drawVia(ctx, j1x, j1y + 28 * u, 5.5 * u, '#d9b56c');
    ctx.fillStyle = 'rgba(218,234,250,0.8)';
    ctx.font = `600 ${Math.max(8, Math.round(10 * u))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.fillText('J1', j1x - 26 * u, j1y - 34 * u);

    // J2 5 V DC USB-C / Power Port (bottom-right)
    const j2x = rx + rw * 0.89;
    const j2y = ry + rh * 0.865;
    ctx.strokeStyle = 'rgba(218,234,250,0.65)';
    ctx.lineWidth = 1.2 * u;
    ctx.strokeRect(j2x - 46 * u, j2y - 30 * u, 92 * u, 58 * u);
    // Power rail pads & glowing power LED
    ctx.fillStyle = '#5fa8ff';
    ctx.fillRect(j2x - 16 * u, j2y - 12 * u, 16 * u, 22 * u);
    ctx.fillRect(j2x + 22 * u, j2y - 12 * u, 16 * u, 22 * u);
    ctx.fillStyle = '#151d28';
    roundRectPath(ctx, j2x - 2 * u, j2y + 10 * u, 28 * u, 13 * u, 6 * u);
    ctx.fill();
    ctx.fillStyle = 'rgba(220,234,248,0.85)';
    ctx.font = `600 ${Math.max(8, Math.round(9.5 * u))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.fillText('J2 · DC IN', j2x, j2y - 16 * u);

    // 3 Channel Definitions (BASS 100 Hz, MID 1 kHz, TREBLE 10 kHz)
    const channels = [
      {
        name: 'BASS', freq: '100 Hz', cx: rx + rw * 0.205,
        energy: this.threeSmooth[0], peak: this.threePeak[0],
        traceGlow: '#38f2b8', icFilter: 'U1', icComp: 'U4',
        leds: ['D1', 'D2', 'D3', 'D4'], resBase: 16, rBase2: 46,
        ledColors: [[34, 240, 140], [160, 245, 70], [255, 190, 48], [255, 74, 88]],
      },
      {
        name: 'MID', freq: '1 kHz', cx: rx + rw * 0.505,
        energy: this.threeSmooth[1], peak: this.threePeak[1],
        traceGlow: '#52c8ff', icFilter: 'U2', icComp: 'U5',
        leds: ['D5', 'D6', 'D7', 'D8'], resBase: 26, rBase2: 50,
        ledColors: [[34, 240, 140], [160, 245, 70], [255, 190, 48], [255, 74, 88]],
      },
      {
        name: 'TREBLE', freq: '10 kHz', cx: rx + rw * 0.805,
        energy: this.threeSmooth[2], peak: this.threePeak[2],
        traceGlow: '#ff9640', icFilter: 'U3', icComp: 'U6',
        leds: ['D9', 'D10', 'D11', 'D12'], resBase: 36, rBase2: 54,
        ledColors: [[34, 240, 140], [160, 245, 70], [255, 190, 48], [255, 74, 88]],
      },
    ];

    const thresholds = [0.10, 0.25, 0.50, 0.75];
    const threshLabels = ['0.10 V', '0.25 V', '0.50 V', '0.75 V'];
    const ledYs = [
      ry + rh * 0.315, // 0.10 V (bottom LED)
      ry + rh * 0.245, // 0.25 V
      ry + rh * 0.175, // 0.50 V
      ry + rh * 0.105, // 0.75 V (top LED)
    ];

    // Draw threshold voltage silkscreen labels cleanly between BASS and MID columns
    ctx.fillStyle = 'rgba(218,235,250,0.88)';
    ctx.font = `600 ${Math.max(9, Math.round(12 * u))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let t = 0; t < 4; t++) {
      ctx.fillText(threshLabels[t], rx + rw * 0.455, ledYs[t]);
    }

    // Shared 5V power rail trace from J2 across bottom caps C2..C6 & voltage divider R2..R7
    const railY = ry + rh * 0.835;
    this._drawTracePath(
      ctx,
      [[j2x - 16 * u, j2y], [rx + rw * 0.62, railY + 26 * u], [rx + rw * 0.58, railY], [rx + rw * 0.22, railY]],
      'rgba(180,82,96,0.68)',
      2.1 * u,
      0.22 + this.rmsSmooth * 0.35,
      '#ff7084',
      0.15
    );

    // Bottom coupling & bias passives (C1, R1..R8, C2..C6)
    const inputParts = [
      [0.21, 0.835, 'C', 'C1'], [0.26, 0.835, 'R', 'R1'],
      [0.33, 0.835, 'R', 'R2'], [0.37, 0.835, 'R', 'R3'], [0.41, 0.835, 'R', 'R4'],
      [0.45, 0.835, 'R', 'R5'], [0.495, 0.835, 'R', 'R6'], [0.54, 0.835, 'R', 'R7'], [0.585, 0.835, 'R', 'R8'],
      [0.625, 0.885, 'C', 'C6'], [0.665, 0.885, 'C', 'C5'], [0.705, 0.885, 'C', 'C3'], [0.745, 0.885, 'C', 'C2'],
    ];
    for (let i = 0; i < inputParts.length; i++) {
      const [px, py, tp, lbl] = inputParts[i];
      this._drawSmdPart(ctx, rx + rw * px, ry + rh * py, 14 * u, 8 * u, true, tp, lbl, this.rmsSmooth * 0.45, '#52c8ff');
    }

    // Audio Input signal bus from J1 -> C1 -> U1, U2, U3 inputs (45-degree routed copper)
    for (let c = 0; c < channels.length; c++) {
      const ch = channels[c];
      const ic1X = ch.cx - 56 * u;
      const ic1Y = ry + rh * 0.635;
      const ic2X = ch.cx - 56 * u;
      const ic2Y = ry + rh * 0.450;
      const icW = 36 * u;
      const icH = 52 * u;

      // 1) Input feed copper trace from J1 -> U1/U2/U3 bandpass filter IC
      const feedPts = [
        [j1x, j1y - 30 * u],
        [rx + rw * 0.21, busY + 34 * u],
        [rx + rw * (0.26 + c * 0.05), busY + 12 * u],
        [ic1X - 18 * u, busY + 12 * u],
        [ic1X - 18 * u, ic1Y + icH * 0.72],
        [ic1X - 4 * u, ic1Y + icH * 0.72],
      ];
      this._drawTracePath(
        ctx, feedPts, 'rgba(176,84,96,0.72)', 2.0 * u,
        clamp01(this.rmsSmooth * 0.4 + ch.energy * 0.75), ch.traceGlow, c * 0.22
      );

      // 2) Active bandpass filter feedback & detector network traces (U1 -> RC cluster -> U4 comparator)
      const rcX = ch.cx + 12 * u;
      const rcY = ry + rh * 0.575;
      const filterPts1 = [
        [ic1X + icW + 6 * u, ic1Y + icH * 0.28],
        [rcX - 18 * u, ic1Y + icH * 0.28],
        [rcX, rcY],
        [rcX, ic2Y + icH * 0.78],
        [ic2X + icW + 6 * u, ic2Y + icH * 0.78],
      ];
      const filterPts2 = [
        [ic1X + icW + 6 * u, ic1Y + icH * 0.65],
        [rcX + 26 * u, ic1Y + icH * 0.65],
        [rcX + 26 * u, rcY - 12 * u],
        [ic2X + icW + 22 * u, ic2Y + icH * 0.55],
        [ic2X + icW + 6 * u, ic2Y + icH * 0.55],
      ];
      this._drawTracePath(ctx, filterPts1, 'rgba(18,32,52,0.88)', 2.4 * u, ch.energy * 0.92, ch.traceGlow, 0.1 + c * 0.31);
      this._drawTracePath(ctx, filterPts2, 'rgba(184,88,100,0.72)', 1.8 * u, ch.energy * 0.85, ch.traceGlow, 0.45 + c * 0.19);

      // Draw SMD filter resistors & capacitors around each op-amp channel
      for (let k = 0; k < 4; k++) {
        const sx = rcX - 14 * u + k * 24 * u;
        this._drawSmdPart(ctx, sx, rcY - 22 * u, 13 * u, 7.5 * u, true, k === 3 ? 'C' : 'R', `${k === 3 ? 'C' : 'R'}${10 + c * 10 + k}`, ch.energy * 0.65, ch.traceGlow, false);
        this._drawSmdPart(ctx, sx, rcY + 18 * u, 13 * u, 7.5 * u, true, k >= 2 ? 'C' : 'R', `${k >= 2 ? 'C' : 'R'}${19 + c * 4 + k}`, ch.energy * 0.55, ch.traceGlow, true);
      }

      // 3) Four parallel copper traces from Comparator (U4/U5/U6) -> 45° miter -> LEDs D1..D4 & limiting resistors
      const ledX = ch.cx;
      const resX = ch.cx + 62 * u;
      for (let t = 0; t < 4; t++) {
        const ly = ledYs[t];
        const segLit = clamp01((ch.energy * 1.42 - thresholds[t] * 0.62) / 0.28);
        const busX = ic2X + icW + 10 * u + t * 6.5 * u;
        const traceOut = [
          [ic2X + icW + 5 * u, ic2Y + 8 * u + t * 11 * u],
          [busX, ic2Y + 8 * u + t * 11 * u],
          [busX, ly + 10 * u],
          [ledX - 14 * u, ly],
          [ledX, ly],
        ];
        const ledRgb = ch.ledColors[t];
        const ledHex = `rgb(${ledRgb[0]},${ledRgb[1]},${ledRgb[2]})`;
        this._drawTracePath(ctx, traceOut, 'rgba(16,28,46,0.9)', 2.2 * u, segLit, ledHex, t * 0.18 + c * 0.27);

        // LED cathode -> current limiting SMD resistor -> ground via
        this._drawTracePath(
          ctx,
          [[ledX + 10 * u, ly], [resX, ly], [resX + 18 * u, ly]],
          'rgba(182,88,100,0.72)', 1.7 * u, segLit * 0.85, ledHex, t * 0.14
        );
        this._drawVia(ctx, resX + 18 * u, ly, 3.2 * u);

        // Pair of SMD resistors next to each LED (top label above, bottom label below — zero overlap)
        this._drawSmdPart(ctx, resX, ly - 6 * u, 15 * u, 6.5 * u, false, 'R', `R${ch.resBase + t}`, segLit * 0.65, ledHex, false);
        this._drawSmdPart(ctx, resX, ly + 9 * u, 15 * u, 6.5 * u, false, 'R', `R${ch.rBase2 + t}`, segLit * 0.45, ledHex, true);

        // Through-hole LED dome
        this._drawThroughHoleLed(ctx, ledX, ly, 11.5 * u, segLit, ledRgb, ch.leds[t]);
      }

      // Op-amp IC (U1..U3) and Comparator IC (U4..U6)
      this._drawIcPackage(ctx, ic1X, ic1Y, icW, icH, 7, ch.icFilter, 'TL074', ch.energy, ch.traceGlow);
      this._drawIcPackage(ctx, ic2X, ic2Y, icW, icH, 7, ch.icComp, 'LM339', ch.energy, ch.traceGlow);

      // Channel Silkscreen Label (BASS 100 Hz / MID 1 kHz / TREBLE 10 kHz)
      ctx.fillStyle = 'rgba(226,240,255,0.92)';
      ctx.font = `700 ${Math.max(11, Math.round(14.5 * u))}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(ch.name, ch.cx, ry + rh * 0.362);
      ctx.fillStyle = 'rgba(185,212,240,0.78)';
      ctx.font = `600 ${Math.max(9, Math.round(11 * u))}px "JetBrains Mono", monospace`;
      ctx.fillText(ch.freq, ch.cx, ry + rh * 0.391);
    }

    // Optional live analog signal probe waveform right on the bottom silkscreen bus (honors showEqLine)
    this._drawOptionalScopeStrip(ctx, rx + rw * 0.22, busY - 22 * u, rw * 0.56, 20 * u, data, 'rgba(110, 232, 255, 0.82)');

    ctx.restore();
  }

  /* =========================================================================
     PRESET 2: 10-Band LM3915 Classic Emerald-Green Graphic Analyzer PCB
     ========================================================================= */
  _render10BandLm3915(ctx, w, h, data) {
    ctx.fillStyle = '#07110d';
    ctx.fillRect(0, 0, w, h);

    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 1.82, maxHeightRatio: 0.84 });
    const u = Math.min(rw / 1120, rh / 620);

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = 32 * u;
    ctx.shadowOffsetY = 10 * u;
    roundRectPath(ctx, rx, ry, rw, rh, 14 * u);
    ctx.fillStyle = '#114d31';
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, rx, ry, rw, rh, 14 * u);
    ctx.clip();

    const pat = this._getFiberglassPattern(ctx, 'fr4-green', '#124e32', 'rgba(255,255,255,0.028)', 'rgba(0,0,0,0.045)');
    ctx.fillStyle = pat || '#124e32';
    ctx.fillRect(rx, ry, rw, rh);

    const gloss = ctx.createLinearGradient(rx, ry, rx + rw, ry + rh);
    gloss.addColorStop(0, 'rgba(140,255,190,0.12)');
    gloss.addColorStop(0.5, 'rgba(18,78,50,0)');
    gloss.addColorStop(1, 'rgba(0,15,8,0.32)');
    ctx.fillStyle = gloss;
    ctx.fillRect(rx, ry, rw, rh);

    // ENIG gold border trace
    ctx.strokeStyle = 'rgba(222,190,112,0.55)';
    ctx.lineWidth = Math.max(1.4, 2 * u);
    roundRectPath(ctx, rx + 5 * u, ry + 5 * u, rw - 10 * u, rh - 10 * u, 11 * u);
    ctx.stroke();

    // 4 ENIG gold mounting holes
    const hm = 28 * u;
    this._drawMountingHole(ctx, rx + hm, ry + hm, 12 * u, 'M1', 'gold');
    this._drawMountingHole(ctx, rx + rw - hm, ry + hm, 12 * u, 'M2', 'gold');
    this._drawMountingHole(ctx, rx + hm, ry + rh - hm, 12 * u, 'M3', 'gold');
    this._drawMountingHole(ctx, rx + rw - hm, ry + rh - hm, 12 * u, 'M4', 'gold');

    // Header silkscreen
    ctx.fillStyle = 'rgba(242,248,242,0.92)';
    ctx.font = `700 ${Math.max(12, Math.round(16.5 * u))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('10-BAND LM3915 LOGARITHMIC SPECTRUM ANALYZER · REV 3.1 (7.20 × 4.00 IN)', rx + rw * 0.5, ry + 16 * u);

    // Horizontal gold preamp distribution bus
    const busY = ry + rh * 0.84;
    const preX = rx + rw * 0.08;
    this._drawTracePath(
      ctx,
      [[preX, busY], [rx + rw * 0.93, busY]],
      'rgba(218,186,108,0.62)', 3.0 * u,
      0.2 + this.rmsSmooth * 0.75, '#68ffad', 0.05
    );
    // Input Preamp IC U0 (OPA2134)
    this._drawIcPackage(ctx, preX - 18 * u, busY - 22 * u, 36 * u, 44 * u, 4, 'U0', 'OPA2134', this.rmsSmooth, '#68ffad');

    // 10 Parallel LM3915 Columns
    const colStart = rx + rw * 0.145;
    const colEnd = rx + rw * 0.915;
    const colStep = (colEnd - colStart) / 9;

    for (let i = 0; i < 10; i++) {
      const cx = colStart + i * colStep;
      const bi = Math.min(15, Math.round((i / 9) * 14));
      const energy = this.bandSmooth[bi];
      const peak = this.bandPeak[bi];
      const icY = ry + rh * 0.61;
      const icW = 30 * u;
      const icH = 66 * u;

      // Copper feed from preamp bus -> bandpass cap -> LM3915 IC
      this._drawTracePath(
        ctx,
        [[cx, busY], [cx, icY + icH + 10 * u]],
        'rgba(215,185,110,0.65)', 2.1 * u,
        energy * 0.85, '#52ff9a', i * 0.13
      );
      this._drawSmdPart(ctx, cx, busY - 20 * u, 14 * u, 8 * u, false, 'C', `C${i + 1}`, energy * 0.5, '#52ff9a');

      // Dual parallel traces from LM3915 up into 10-segment LED ladder
      const ledBottom = ry + rh * 0.51;
      const ledTop = ry + rh * 0.135;
      this._drawTracePath(
        ctx,
        [[cx - 8 * u, icY], [cx - 8 * u, ledBottom + 8 * u]],
        'rgba(205,178,108,0.6)', 1.8 * u, energy, '#46ff96', i * 0.17
      );
      this._drawTracePath(
        ctx,
        [[cx + 8 * u, icY], [cx + 8 * u, ledBottom + 8 * u]],
        'rgba(205,178,108,0.6)', 1.8 * u, energy * 0.9, '#ffd04a', i * 0.17 + 0.3
      );

      // 10-segment rectangular LED bargraph housing
      const barW = Math.min(colStep * 0.54, 34 * u);
      const barH = ledBottom - ledTop;
      ctx.fillStyle = '#0d1411';
      roundRectPath(ctx, cx - barW * 0.5 - 3 * u, ledTop - 4 * u, barW + 6 * u, barH + 8 * u, 4 * u);
      ctx.fill();
      ctx.strokeStyle = 'rgba(230,240,235,0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();

      const segCount = 10;
      const segGap = 3.5 * u;
      const segH = (barH - segGap * (segCount - 1)) / segCount;
      for (let s = 0; s < segCount; s++) {
        const sy = ledBottom - (s + 1) * segH - s * segGap;
        const frac = (s + 1) / segCount;
        const isPeak = Math.abs(peak - frac) < 0.08 && peak > 0.12;
        const lit = energy >= frac - 0.06 ? 1 : (energy >= frac - 0.14 ? (energy - (frac - 0.14)) / 0.08 : 0);
        const rgb = s >= 8 ? [255, 68, 76] : s >= 6 ? [255, 198, 42] : [42, 245, 130];
        const on = Math.max(lit, isPeak ? 0.95 : 0);

        if (on > 0.08) {
          ctx.save();
          ctx.shadowColor = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
          ctx.shadowBlur = 10 * u * on;
          ctx.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
          roundRectPath(ctx, cx - barW * 0.5, sy, barW, segH, 2 * u);
          ctx.fill();
          ctx.restore();
        } else {
          ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.13)`;
          roundRectPath(ctx, cx - barW * 0.5, sy, barW, segH, 2 * u);
          ctx.fill();
        }
      }

      // LM3915 DIP-18 Driver IC
      this._drawIcPackage(ctx, cx - icW * 0.5, icY, icW, icH, 9, `U${i + 1}`, 'LM3915', energy, '#52ff9a');

      // Frequency band silkscreen label
      ctx.fillStyle = 'rgba(235,246,238,0.88)';
      ctx.font = `700 ${Math.max(8, Math.round(10.5 * u))}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(BANDS_10_LABELS[i], cx, ry + rh * 0.89);
    }

    this._drawOptionalScopeStrip(ctx, rx + rw * 0.14, ry + rh * 0.545, rw * 0.78, 22 * u, data, 'rgba(92, 255, 168, 0.78)');
    ctx.restore();
  }

  /* =========================================================================
     PRESET 3: 7-Band MSGEQ7 Matte-Black & Immersion-Gold SMD Board
     ========================================================================= */
  _renderMsgeq7Smd(ctx, w, h, data) {
    ctx.fillStyle = '#06070a';
    ctx.fillRect(0, 0, w, h);

    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 1.75, maxHeightRatio: 0.84 });
    const u = Math.min(rw / 1060, rh / 610);

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.82)';
    ctx.shadowBlur = 36 * u;
    roundRectPath(ctx, rx, ry, rw, rh, 14 * u);
    ctx.fillStyle = '#13161c';
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, rx, ry, rw, rh, 14 * u);
    ctx.clip();

    const pat = this._getFiberglassPattern(ctx, 'fr4-black', '#14171e', 'rgba(255,255,255,0.018)', 'rgba(0,0,0,0.05)');
    ctx.fillStyle = pat || '#14171e';
    ctx.fillRect(rx, ry, rw, rh);

    // Gold perimeter frame
    ctx.strokeStyle = 'rgba(232,192,102,0.65)';
    ctx.lineWidth = Math.max(1.4, 2 * u);
    roundRectPath(ctx, rx + 5 * u, ry + 5 * u, rw - 10 * u, rh - 10 * u, 11 * u);
    ctx.stroke();

    const hm = 28 * u;
    this._drawMountingHole(ctx, rx + hm, ry + hm, 11.5 * u, 'H1', 'gold');
    this._drawMountingHole(ctx, rx + rw - hm, ry + hm, 11.5 * u, 'H2', 'gold');
    this._drawMountingHole(ctx, rx + hm, ry + rh - hm, 11.5 * u, 'H3', 'gold');
    this._drawMountingHole(ctx, rx + rw - hm, ry + rh - hm, 11.5 * u, 'H4', 'gold');

    ctx.fillStyle = '#f2d388';
    ctx.font = `700 ${Math.max(12, Math.round(16 * u))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('MSGEQ7 7-BAND SWITCHED-CAPACITOR SMD ANALYZER · ENIG 4-LAYER', rx + rw * 0.5, ry + 16 * u);

    // Central MSGEQ7 DIP-8 & ATmega328P TQFP-32 rotated 45 deg on left/bottom zone
    const msgX = rx + rw * 0.21;
    const msgY = ry + rh * 0.67;
    const mcuX = rx + rw * 0.44;
    const mcuY = ry + rh * 0.72;

    // Gold differential bus from MSGEQ7 -> ATmega328P (STROBE / RESET / OUT)
    const busLabels = ['OUT', 'STROBE', 'RESET'];
    for (let b = 0; b < 3; b++) {
      const by = msgY + 10 * u + b * 14 * u;
      this._drawTracePath(
        ctx,
        [[msgX + 40 * u, by], [mcuX - 42 * u, by]],
        'rgba(218,180,94,0.62)', 2.2 * u,
        0.35 + this.rmsSmooth * 0.65,
        b === 0 ? '#38e8ff' : b === 1 ? '#f5b841' : '#d96bff',
        b * 0.31
      );
      ctx.fillStyle = 'rgba(232,202,135,0.75)';
      ctx.font = `600 ${Math.max(7.5, Math.round(9 * u))}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(busLabels[b], (msgX + 40 * u + mcuX - 42 * u) * 0.5, by - 4 * u);
    }

    // 7 High-Density RGB SMD LED Columns across top half
    const colStart = rx + rw * 0.13;
    const colEnd = rx + rw * 0.87;
    const colStep = (colEnd - colStart) / 6;
    const bandIdxs = [1, 3, 5, 7, 10, 12, 14];
    const colColors = [
      [255, 68, 124], [255, 118, 62], [255, 206, 56],
      [56, 245, 165], [46, 212, 255], [108, 138, 255], [198, 96, 255],
    ];

    for (let i = 0; i < 7; i++) {
      const cx = colStart + i * colStep;
      const energy = this.bandSmooth[bandIdxs[i]];
      const rgb = colColors[i];
      const hex = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;

      // High-speed SPI/Data trace from ATmega328P -> 45-deg fanout -> LED column base
      const fanY = ry + rh * 0.53 + Math.abs(i - 3) * 8 * u;
      this._drawTracePath(
        ctx,
        [[mcuX, mcuY - 28 * u], [mcuX + (i - 3) * 14 * u, fanY], [cx, fanY], [cx, ry + rh * 0.46]],
        'rgba(205,172,96,0.58)', 2.1 * u,
        energy, hex, i * 0.15
      );

      // 8 NeoPixel 5050 SMD LEDs per column
      const ledBot = ry + rh * 0.44;
      const ledTop = ry + rh * 0.13;
      const count = 8;
      for (let s = 0; s < count; s++) {
        const ly = ledBot - (s / (count - 1)) * (ledBot - ledTop);
        const frac = (s + 1) / count;
        const lit = clamp01((energy - frac * 0.82) / 0.18);

        // White 5050 ceramic package
        const sz = 15 * u;
        ctx.fillStyle = '#c8cfd6';
        roundRectPath(ctx, cx - sz * 0.5, ly - sz * 0.45, sz, sz * 0.9, 2 * u);
        ctx.fill();
        // Gold pads left/right
        ctx.fillStyle = '#dcb55a';
        ctx.fillRect(cx - sz * 0.64, ly - sz * 0.34, sz * 0.16, sz * 0.24);
        ctx.fillRect(cx - sz * 0.64, ly + sz * 0.1, sz * 0.16, sz * 0.24);
        ctx.fillRect(cx + sz * 0.48, ly - sz * 0.34, sz * 0.16, sz * 0.24);
        ctx.fillRect(cx + sz * 0.48, ly + sz * 0.1, sz * 0.16, sz * 0.24);

        // Emitting circular phosphor cup
        if (lit > 0.05) {
          const bloom = ctx.createRadialGradient(cx, ly, 1, cx, ly, sz * (1.2 + lit * 1.4));
          bloom.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(0.85 * lit).toFixed(3)})`);
          bloom.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
          ctx.fillStyle = bloom;
          ctx.beginPath();
          ctx.arc(cx, ly, sz * (1.2 + lit * 1.4), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = lit > 0.05
          ? `rgb(${Math.min(255, rgb[0] + Math.round(lit * 95))},${Math.min(255, rgb[1] + Math.round(lit * 95))},${Math.min(255, rgb[2] + Math.round(lit * 95))})`
          : '#252932';
        ctx.beginPath();
        ctx.arc(cx, ly, sz * 0.32, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = 'rgba(238,214,152,0.88)';
      ctx.font = `700 ${Math.max(8, Math.round(10.5 * u))}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(BANDS_7_LABELS[i], cx, ry + rh * 0.468);
    }

    // Draw MSGEQ7 IC
    this._drawIcPackage(ctx, msgX - 18 * u, msgY - 6 * u, 42 * u, 58 * u, 4, 'U1', 'MSGEQ7', this.rmsSmooth, '#38e8ff');

    // Draw 45-degree rotated TQFP-32 ATmega328P MCU
    ctx.save();
    ctx.translate(mcuX, mcuY);
    ctx.rotate(Math.PI / 4);
    const mq = 48 * u;
    for (let side = 0; side < 4; side++) {
      ctx.save();
      ctx.rotate((side * Math.PI) / 2);
      for (let p = 0; p < 8; p++) {
        const px = -mq * 0.36 + (p / 7) * mq * 0.72;
        ctx.fillStyle = '#dcb55a';
        ctx.fillRect(px - 1.5 * u, -mq * 0.5 - 8 * u, 3 * u, 8 * u);
      }
      ctx.restore();
    }
    ctx.fillStyle = '#181c24';
    ctx.strokeStyle = '#dcb55a';
    ctx.lineWidth = 1.2 * u;
    ctx.fillRect(-mq * 0.5, -mq * 0.5, mq, mq);
    ctx.strokeRect(-mq * 0.5, -mq * 0.5, mq, mq);
    ctx.rotate(-Math.PI / 4);
    ctx.fillStyle = '#f0d894';
    ctx.font = `700 ${Math.max(8, Math.round(9.5 * u))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ATMEGA', 0, -5 * u);
    ctx.fillText('328P', 0, 7 * u);
    ctx.restore();

    // 16 MHz Metallic Crystal Oscillator Y1 & USB-C port on right
    const xtalX = rx + rw * 0.64;
    const xtalY = ry + rh * 0.74;
    ctx.fillStyle = '#bcc6d0';
    roundRectPath(ctx, xtalX - 22 * u, xtalY - 10 * u, 44 * u, 20 * u, 7 * u);
    ctx.fill();
    ctx.fillStyle = '#1d2229';
    ctx.font = `700 ${Math.max(7.5, Math.round(9 * u))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('16.000M', xtalX, xtalY);

    this._drawOptionalScopeStrip(ctx, rx + rw * 0.68, ry + rh * 0.66, rw * 0.24, 54 * u, data, 'rgba(56, 232, 255, 0.85)');
    ctx.restore();
  }

  /* =========================================================================
     PRESET 4: Audiophile 12AX7 Tube & Heavy-Copper Crimson PCB
     ========================================================================= */
  _renderTubeHybrid(ctx, w, h, data) {
    ctx.fillStyle = '#0d0608';
    ctx.fillRect(0, 0, w, h);

    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 1.85, maxHeightRatio: 0.84 });
    const u = Math.min(rw / 1120, rh / 610);

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.82)';
    ctx.shadowBlur = 34 * u;
    roundRectPath(ctx, rx, ry, rw, rh, 14 * u);
    ctx.fillStyle = '#4a121c';
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, rx, ry, rw, rh, 14 * u);
    ctx.clip();

    const pat = this._getFiberglassPattern(ctx, 'fr4-red', '#4e141f', 'rgba(255,215,180,0.025)', 'rgba(0,0,0,0.05)');
    ctx.fillStyle = pat || '#4e141f';
    ctx.fillRect(rx, ry, rw, rh);

    ctx.strokeStyle = 'rgba(242,196,104,0.68)';
    ctx.lineWidth = Math.max(1.5, 2.2 * u);
    roundRectPath(ctx, rx + 5 * u, ry + 5 * u, rw - 10 * u, rh - 10 * u, 11 * u);
    ctx.stroke();

    const hm = 28 * u;
    this._drawMountingHole(ctx, rx + hm, ry + hm, 12 * u, 'H1', 'gold');
    this._drawMountingHole(ctx, rx + rw - hm, ry + hm, 12 * u, 'H2', 'gold');
    this._drawMountingHole(ctx, rx + hm, ry + rh - hm, 12 * u, 'H3', 'gold');
    this._drawMountingHole(ctx, rx + rw - hm, ry + rh - hm, 12 * u, 'H4', 'gold');

    ctx.fillStyle = '#fce4b4';
    ctx.font = `700 ${Math.max(12, Math.round(16 * u))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('CLASS-A 12AX7 TUBE BUFFER & 16-BAND HEAVY-COPPER ANALYZER · 2 OZ AU', rx + rw * 0.5, ry + 16 * u);

    // Twin Top-Down 12AX7 Vacuum Tube Ceramic Sockets on left & right
    const tubePos = [
      { x: rx + rw * 0.14, y: ry + rh * 0.44, lbl: 'V1 · 12AX7 L', val: this.threeSmooth[0] * 0.5 + this.rmsSmooth * 0.5 },
      { x: rx + rw * 0.86, y: ry + rh * 0.44, lbl: 'V2 · 12AX7 R', val: this.threeSmooth[2] * 0.5 + this.rmsSmooth * 0.5 },
    ];

    // Heavy gold-copper busbar connecting tubes to 16-band LED analyzer bank
    const busY = ry + rh * 0.77;
    this._drawTracePath(
      ctx,
      [[tubePos[0].x, tubePos[0].y + 52 * u], [tubePos[0].x, busY], [tubePos[1].x, busY], [tubePos[1].x, tubePos[1].y + 52 * u]],
      'rgba(224,180,92,0.72)', 4.2 * u,
      0.25 + this.rmsSmooth * 0.75, '#ffaa44', 0.1
    );

    for (const tb of tubePos) {
      const tr = 46 * u;
      // Ceramic socket ring & 9 gold pin lugs
      ctx.fillStyle = '#e5dfd2';
      ctx.beginPath();
      ctx.arc(tb.x, tb.y, tr, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#d4a64c';
      ctx.lineWidth = 2.5 * u;
      ctx.stroke();

      for (let p = 0; p < 9; p++) {
        const a = (p / 10) * Math.PI * 2 - Math.PI * 0.5;
        this._drawVia(ctx, tb.x + Math.cos(a) * tr * 0.78, tb.y + Math.sin(a) * tr * 0.78, 4.2 * u, '#f0c668', '#332218');
      }

      // Glass envelope & glowing orange cathode heater
      const glow = 0.42 + tb.val * 0.58;
      const hg = ctx.createRadialGradient(tb.x, tb.y, 2, tb.x, tb.y, tr * (0.95 + glow * 0.6));
      hg.addColorStop(0, `rgba(255,230,150,${glow.toFixed(3)})`);
      hg.addColorStop(0.35, `rgba(255,118,32,${(glow * 0.85).toFixed(3)})`);
      hg.addColorStop(1, 'rgba(255,80,10,0)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(tb.x, tb.y, tr * (0.95 + glow * 0.6), 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(22,16,14,0.72)';
      ctx.beginPath();
      ctx.arc(tb.x, tb.y, tr * 0.54, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255,154,54,${glow.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(tb.x - 6 * u, tb.y, 5.5 * u, 0, Math.PI * 2);
      ctx.arc(tb.x + 6 * u, tb.y, 5.5 * u, 0, Math.PI * 2);
      ctx.fill();

      // Nichicon gold electrolytic & WIMA red film cap below each tube
      ctx.fillStyle = '#d4a644';
      ctx.beginPath();
      ctx.arc(tb.x - 24 * u, tb.y + 78 * u, 16 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1b1410';
      ctx.beginPath();
      ctx.arc(tb.x - 24 * u, tb.y + 78 * u, 11 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d9262c';
      roundRectPath(ctx, tb.x + 6 * u, tb.y + 64 * u, 28 * u, 24 * u, 2 * u);
      ctx.fill();
      ctx.fillStyle = '#fff3f0';
      ctx.font = `700 ${Math.max(7, Math.round(8 * u))}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.fillText('WIMA', tb.x + 20 * u, tb.y + 78 * u);

      ctx.fillStyle = '#fce4b4';
      ctx.font = `700 ${Math.max(9, Math.round(10.5 * u))}px "JetBrains Mono", monospace`;
      ctx.fillText(tb.lbl, tb.x, tb.y - tr - 10 * u);
    }

    // 16-Band Warm Amber/Gold LED Ladder Array in Center
    const startX = rx + rw * 0.255;
    const endX = rx + rw * 0.745;
    const stepX = (endX - startX) / 15;
    const ledBot = ry + rh * 0.65;
    const ledTop = ry + rh * 0.145;

    for (let i = 0; i < 16; i++) {
      const cx = startX + i * stepX;
      const energy = this.bandSmooth[i];
      const traceCol = energy > 0.7 ? '#ff6448' : '#ffb844';
      this._drawTracePath(
        ctx,
        [[cx, busY], [cx, ledBot + 14 * u]],
        'rgba(220,178,94,0.6)', 2.0 * u, energy, traceCol, i * 0.09
      );

      const segs = 12;
      const ledR = Math.min(stepX * 0.31, 9 * u);
      for (let s = 0; s < segs; s++) {
        const ly = ledBot - (s / (segs - 1)) * (ledBot - ledTop);
        const frac = (s + 1) / segs;
        const lit = clamp01((energy - frac * 0.84) / 0.16);
        const rgb = s >= 10 ? [255, 78, 56] : [255, 186, 54];
        this._drawThroughHoleLed(ctx, cx, ly, ledR, lit, rgb, '');
      }

      if (i % 2 === 0) {
        ctx.fillStyle = 'rgba(250,224,174,0.84)';
        ctx.font = `600 ${Math.max(8, Math.round(9.5 * u))}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(BANDS_16_LABELS[i], cx, ry + rh * 0.82);
      }
    }

    this._drawOptionalScopeStrip(ctx, rx + rw * 0.25, ry + rh * 0.875, rw * 0.5, 24 * u, data, 'rgba(255, 194, 86, 0.86)');
    ctx.restore();
  }

  /* =========================================================================
     PRESET 5: KiCad Multi-Layer Copper X-Ray CAD Inspector (F.Cu / B.Cu / SilkS)
     ========================================================================= */
  _renderKicadXray(ctx, w, h, data) {
    ctx.fillStyle = '#070910';
    ctx.fillRect(0, 0, w, h);

    // 0.050 IN (50 MIL) CAD dot grid across entire canvas
    const gStep = Math.max(20, Math.round(Math.min(w, h) * 0.03));
    ctx.fillStyle = 'rgba(130, 155, 200, 0.22)';
    for (let x = gStep * 0.5; x < w; x += gStep) {
      for (let y = gStep * 0.5; y < h; y += gStep) {
        ctx.fillRect(x, y, 1.3, 1.3);
      }
    }

    const { rx, ry, rw, rh } = computeAdaptiveDeckRect(w, h, { maxAspect: 1.85, maxHeightRatio: 0.85 });
    const u = Math.min(rw / 1140, rh / 620);

    // Translucent PCB Outline (Edge.Cuts yellow-white CAD contour)
    ctx.save();
    roundRectPath(ctx, rx, ry, rw, rh, 8 * u);
    ctx.fillStyle = 'rgba(14, 24, 42, 0.78)';
    ctx.fill();
    ctx.strokeStyle = '#e5df6a';
    ctx.lineWidth = Math.max(1.5, 2 * u);
    ctx.stroke();

    // CAD Layer Legend Bar inside top of board
    ctx.fillStyle = 'rgba(220,234,252,0.92)';
    ctx.font = `700 ${Math.max(11, Math.round(14 * u))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('KICAD 8 PCB X-RAY · 12-NET SPECTRUM ANALYZER', rx + 22 * u, ry + 14 * u);

    const layers = [
      ['F.Cu', '#ff4d64'], ['B.Cu', '#3e96ff'], ['In1.GND', '#f0a63a'], ['F.SilkS', '#d8e4f5'], ['GRID 50 MIL', '#6ee7ff'],
    ];
    let lx = rx + rw - 22 * u;
    ctx.textAlign = 'right';
    ctx.font = `600 ${Math.max(9, Math.round(10.5 * u))}px "JetBrains Mono", monospace`;
    for (let i = layers.length - 1; i >= 0; i--) {
      const [lname, lcol] = layers[i];
      ctx.fillStyle = lcol;
      ctx.fillText(`■ ${lname}`, lx, ry + 16 * u);
      lx -= (lname.length * 7.5 + 26) * u;
    }

    // Main horizontal B.Cu (Blue) input distribution bus + F.Cu (Red) power bus
    const bBusY = ry + rh * 0.79;
    const fBusY = ry + rh * 0.855;
    this._drawTracePath(ctx, [[rx + 36 * u, bBusY], [rx + rw - 36 * u, bBusY]], 'rgba(54,142,255,0.68)', 2.8 * u, this.rmsSmooth, '#62d4ff', 0.1);
    this._drawTracePath(ctx, [[rx + 36 * u, fBusY], [rx + rw - 36 * u, fBusY]], 'rgba(255,74,98,0.68)', 2.4 * u, 0.25 + this.rmsSmooth * 0.5, '#ff788a', 0.4);

    // 12 Parallel Multi-Layer Active Nets
    const startX = rx + rw * 0.095;
    const endX = rx + rw * 0.905;
    const stepX = (endX - startX) / 11;

    for (let i = 0; i < 12; i++) {
      const cx = startX + i * stepX;
      const bi = Math.min(15, Math.round((i / 11) * 15));
      const energy = this.bandSmooth[bi];
      const icY = ry + rh * 0.56;
      const ledBot = ry + rh * 0.47;
      const ledTop = ry + rh * 0.135;

      // B.Cu (Blue bottom layer) signal net with 45° dogleg from bus -> via -> Filter IC
      this._drawTracePath(
        ctx,
        [[cx - 10 * u, bBusY], [cx - 10 * u, icY + 74 * u], [cx - 4 * u, icY + 62 * u], [cx - 4 * u, icY + 46 * u]],
        'rgba(52,140,255,0.72)', 2.2 * u, energy, '#4ee2ff', i * 0.11
      );
      this._drawVia(ctx, cx - 10 * u, bBusY, 3.6 * u, '#42f0ff');

      // F.Cu (Red top layer) power & output net from IC -> LED column
      this._drawTracePath(
        ctx,
        [[cx + 6 * u, fBusY], [cx + 6 * u, icY + 46 * u]],
        'rgba(255,76,102,0.68)', 1.9 * u, 0.2 + energy * 0.65, '#ff7a8c', i * 0.13 + 0.25
      );
      this._drawTracePath(
        ctx,
        [[cx, icY], [cx, ledBot + 6 * u]],
        'rgba(255,76,102,0.78)', 2.4 * u, energy, '#ff687c', i * 0.15
      );

      // Translucent CAD IC footprint
      this._drawIcPackage(ctx, cx - 14 * u, icY, 28 * u, 46 * u, 6, `U${i + 1}`, '', energy, '#52d6ff', '#ff546c');

      // 7 LEDs per net rendered with CAD pad crosshairs + live thermal glow
      const segs = 7;
      const ledR = Math.min(stepX * 0.24, 9.5 * u);
      for (let s = 0; s < segs; s++) {
        const ly = ledBot - (s / (segs - 1)) * (ledBot - ledTop);
        const frac = (s + 1) / segs;
        const lit = clamp01((energy - frac * 0.82) / 0.18);
        const rgb = s >= 5 ? [255, 76, 98] : s >= 3 ? [255, 206, 62] : [64, 232, 255];
        this._drawThroughHoleLed(ctx, cx, ly, ledR, lit, rgb, '');
      }

      // Net name silkscreen
      ctx.fillStyle = 'rgba(204,226,252,0.85)';
      ctx.font = `600 ${Math.max(8, Math.round(9.5 * u))}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(BANDS_12_LABELS[i], cx, ry + rh * 0.89);
    }

    // Bottom CAD imperial status coordinates
    ctx.fillStyle = 'rgba(130,224,255,0.78)';
    ctx.font = `600 ${Math.max(8.5, Math.round(10 * u))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`BOARD: 7.400 × 4.000 IN  ·  TRACE: 12 MIL  ·  RMS: ${(this.rmsSmooth * 1.41).toFixed(2)} VPK`, rx + 22 * u, ry + rh - 12 * u);

    this._drawOptionalScopeStrip(ctx, rx + rw * 0.08, ry + rh * 0.51, rw * 0.84, 18 * u, data, 'rgba(98, 224, 255, 0.85)');
    ctx.restore();
  }

  render(ctx, w, h, mode, data, _trackTitle, dt) {
    this._sampleAudio(data, dt);
    switch (mode) {
      case 'pcb-3band-analog':
        this._render3BandAnalog(ctx, w, h, data);
        break;
      case 'pcb-10band-lm3915':
        this._render10BandLm3915(ctx, w, h, data);
        break;
      case 'pcb-msgeq7-smd':
        this._renderMsgeq7Smd(ctx, w, h, data);
        break;
      case 'pcb-tube-opamp-hybrid':
        this._renderTubeHybrid(ctx, w, h, data);
        break;
      case 'pcb-kicad-xray':
      default:
        this._renderKicadXray(ctx, w, h, data);
        break;
    }
  }
}
