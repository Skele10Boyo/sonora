import { extractLogBands } from './dynamics-tuner.js';

const MONO = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

export class AstrophysicsSpaceSuite {
  constructor() {
    this.time = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.showEqLine = true;

    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.pulseRows = 28;
    this.pulseCols = 48;
    this.pulseData = new Float32Array(this.pulseRows * this.pulseCols);
    this.pulseHead = 0;
    this.gwBuf = new Float32Array(200);
    this.gwHead = 0;
    this.transitBuf = new Float32Array(120).fill(1.0);
    this.transitHead = 0;

    this.stars = Array.from({ length: 110 }, (_, i) => ({
      x: ((i * 223 + 41) % 997) / 997,
      y: ((i * 389 + 73) % 991) / 991,
      r: 0.55 + (i % 4) * 0.45,
      tw: (i * 1.17) % (Math.PI * 2),
      hue: i % 5 === 0 ? '#bae6fd' : i % 7 === 0 ? '#fde68a' : '#f8fafc',
    }));

    this.variants = {
      'astro-pulsar-timing': 0,
      'astro-gw-chirp': 0,
      'astro-hr-diagram': 0,
      'astro-exoplanet-transit': 0,
      'astro-jwst-nirspec': 0,
      'astro-magnetosphere': 0,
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

    this.pulseHead = (this.pulseHead + 1) % this.pulseRows;
    const rowOff = this.pulseHead * this.pulseCols;
    for (let c = 0; c < this.pulseCols; c++) {
      const bIdx = Math.min(31, Math.floor((c / (this.pulseCols - 1)) * 31));
      const bNext = Math.min(31, bIdx + 1);
      const frac = ((c / (this.pulseCols - 1)) * 31) - bIdx;
      this.pulseData[rowOff + c] = this.bands[bIdx] * (1 - frac) + this.bands[bNext] * frac;
    }

    this.gwHead = (this.gwHead + 1) % 200;
    const phase = (this.time * 0.85) % 1.0;
    const env = phase < 0.78 ? Math.pow(phase / 0.78, 2.3) : Math.exp(-(phase - 0.78) * 16.0);
    this.gwBuf[this.gwHead] = Math.sin(phase * (16 + phase * 68)) * env * (stats.active ? 0.28 + this.energy * 0.85 : 0.08);
  }

  _drawStarfield(ctx, w, h, alphaScale = 0.75) {
    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i];
      const a = (0.28 + 0.52 * (0.5 + 0.5 * Math.sin(this.time * 1.4 + s.tw))) * alphaScale;
      ctx.globalAlpha = a;
      ctx.fillStyle = s.hue;
      ctx.beginPath(); ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  render(ctx, w, h, mode, binsOrData, dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.time += safeDt;
    this._updateAudio(binsOrData, safeDt);

    const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    bg.addColorStop(0, '#070d1c');
    bg.addColorStop(0.6, '#03060f');
    bg.addColorStop(1, '#010205');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    if (mode === 'astro-pulsar-timing') {
      this._drawPulsarTiming(ctx, w, h);
    } else if (mode === 'astro-gw-chirp') {
      this._drawGwChirp(ctx, w, h);
    } else if (mode === 'astro-hr-diagram') {
      this._drawHrDiagram(ctx, w, h);
    } else if (mode === 'astro-exoplanet-transit') {
      this._drawExoplanetTransit(ctx, w, h);
    } else if (mode === 'astro-jwst-nirspec') {
      this._drawJwstMirror(ctx, w, h);
    } else {
      this._drawMagnetosphere(ctx, w, h);
    }
  }

  _drawPulsarTiming(ctx, w, h) {
    this._drawStarfield(ctx, w, h, 0.35);
    const padX = w * 0.12, plotW = w * 0.76;
    const topY = h * 0.14, botY = h * 0.88;

    // Subtle Arecibo 430 MHz phase graticule
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.10)';
    ctx.lineWidth = 1;
    for (let c = 0; c <= 4; c++) {
      const gx = padX + (c / 4) * plotW;
      ctx.beginPath(); ctx.moveTo(gx, topY); ctx.lineTo(gx, botY); ctx.stroke();
    }

    // 28 stacked hidden-line-removed PSR B1919+21 radio pulse profiles
    for (let r = this.pulseRows - 1; r >= 0; r--) {
      const rIdx = (this.pulseHead - r + this.pulseRows) % this.pulseRows;
      const off = rIdx * this.pulseCols;
      const depth = r / (this.pulseRows - 1);
      const yBase = botY - depth * (botY - topY);
      const perspW = plotW * (1 - depth * 0.14);
      const xStart = (w - perspW) * 0.5;

      ctx.beginPath();
      ctx.moveTo(xStart, yBase);
      for (let c = 0; c < this.pulseCols; c++) {
        const u = c / (this.pulseCols - 1);
        const x = xStart + u * perspW;
        const bell = Math.exp(-Math.pow((u - 0.5) * 4.2, 2));
        const subPeak = Math.exp(-Math.pow((u - 0.36) * 8.5, 2)) * 0.45 + Math.exp(-Math.pow((u - 0.64) * 8.5, 2)) * 0.4;
        const amp = this.pulseData[off + c] * (38 + (bell + subPeak) * (h * 0.19));
        ctx.lineTo(x, yBase - amp);
      }
      ctx.lineTo(xStart + perspW, yBase);
      ctx.closePath();
      ctx.fillStyle = '#03060f';
      ctx.fill();

      ctx.strokeStyle = r === 0
        ? '#38bdf8'
        : `rgba(226, 232, 240, ${(0.82 - depth * 0.58).toFixed(2)})`;
      ctx.lineWidth = r === 0 ? 2.2 : 1.3;
      ctx.stroke();
    }

    ctx.font = `700 10px ${MONO}`;
    ctx.fillStyle = '#7dd3fc';
    ctx.textAlign = 'left';
    ctx.fillText('PSR B1919+21 (CP1919) · 430 MHz RADIO PULSE FOLD · P₀ = 1.3373 s', padX, 28);
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'right';
    ctx.fillText(`DM 12.43 pc/cm³ · SNR ${(18 + this.energy * 64).toFixed(1)}σ`, padX + plotW, 28);
  }

  _drawGwChirp(ctx, w, h) {
    this._drawStarfield(ctx, w, h, 0.55);
    const cx = w * 0.5, cy = h * 0.38;
    const R = Math.min(w, h) * 0.32;
    const phase = (this.time * 0.85) % 1.0;
    const sep = R * (0.48 * Math.max(0.06, 1.0 - phase * 0.88));
    const ang = this.time * (2.6 + phase * 9.5);

    // Expanding quadrupole gravitational spacetime ripples
    for (let k = 1; k <= 8; k++) {
      const rr = ((k * 34 + this.time * 78) % (R * 1.45)) + 16;
      const alpha = Math.max(0, (1 - rr / (R * 1.45)) * (0.18 + this.bass * 0.45));
      ctx.strokeStyle = `rgba(52, 211, 153, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let i = 0; i <= 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        const quad = 1 + Math.cos(a * 2 - ang * 2) * (0.08 + this.energy * 0.14);
        const px = cx + Math.cos(a) * rr * quad * 1.25;
        const py = cy + Math.sin(a) * rr * quad * 0.68;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }

    // Binary black hole tidal spiral trails & event horizons
    for (let b = 0; b < 2; b++) {
      const ba = ang + b * Math.PI;
      const bx = cx + Math.cos(ba) * sep * 1.2;
      const by = cy + Math.sin(ba) * sep * 0.65;
      const bhR = (b === 0 ? 18 : 14) + this.bass * 6;

      // Relativistic Einstein photon ring
      const glow = ctx.createRadialGradient(bx, by, bhR * 0.8, bx, by, bhR * 2.5);
      glow.addColorStop(0, 'rgba(110, 231, 183, 0.85)');
      glow.addColorStop(0.35, 'rgba(56, 189, 248, 0.32)');
      glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(bx, by, bhR * 2.5, 0, Math.PI * 2); ctx.fill();

      ctx.fillStyle = '#010205';
      ctx.strokeStyle = '#a7f3d0';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(bx, by, bhR, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // Lower LIGO Strain Panel h(t) × 10^-21
    const py0 = h * 0.72, ph = h * 0.21;
    ctx.fillStyle = 'rgba(4, 12, 22, 0.82)';
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.26)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(28, py0, w - 56, ph, 8); ctx.fill(); ctx.stroke();

    if (this.showEqLine !== false) {
      const midY = py0 + ph * 0.5;
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.16)';
      ctx.beginPath(); ctx.moveTo(38, midY); ctx.lineTo(w - 38, midY); ctx.stroke();

      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let i = 0; i < 200; i++) {
        const idx = (this.gwHead + i) % 200;
        const x = 38 + (i / 199) * (w - 76);
        const y = midY - this.gwBuf[idx] * (ph * 0.42);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    ctx.font = `700 10px ${MONO}`;
    ctx.fillStyle = '#6ee7b7';
    ctx.textAlign = 'left';
    ctx.fillText(`LIGO GW150914 · BINARY INSPIRAL 36M☉ + 29M☉ · STRAIN ${(this.energy * 1.4).toFixed(2)}×10⁻²¹`, 28, 28);
  }

  _drawHrDiagram(ctx, w, h) {
    this._drawStarfield(ctx, w, h, 0.25);
    const px = 76, py = 58, pw = w - 114, ph = h - 108;

    // Calibrated Gaia DR3 H-R Diagram Frame & Spectral Class Bands
    const specClasses = [
      ['O', '30,000K', '#60a5fa'], ['B', '15,000K', '#93c5fd'], ['A', '9,000K', '#e0f2fe'],
      ['F', '6,800K', '#fef9c3'], ['G', '5,800K', '#fde047'], ['K', '4,400K', '#fb923c'], ['M', '3,000K', '#ef4444'],
    ];
    for (let c = 0; c < 7; c++) {
      const x0 = px + (c / 7) * pw;
      const cw = pw / 7;
      ctx.fillStyle = `${specClasses[c][2]}0d`;
      ctx.fillRect(x0, py, cw, ph);
      ctx.strokeStyle = 'rgba(148,163,184,0.14)';
      ctx.beginPath(); ctx.moveTo(x0, py); ctx.lineTo(x0, py + ph); ctx.stroke();
      ctx.font = `700 10px ${MONO}`;
      ctx.fillStyle = specClasses[c][2];
      ctx.textAlign = 'center';
      ctx.fillText(`${specClasses[c][0]}  ${specClasses[c][1]}`, x0 + cw * 0.5, py - 10);
    }

    // Luminosity grid lines
    const lumLbls = ['10⁶ L☉', '10⁴', '10²', '1 L☉', '10⁻²', '10⁻⁴'];
    ctx.font = `600 9px ${MONO}`;
    ctx.textAlign = 'right';
    for (let r = 0; r < lumLbls.length; r++) {
      const gy = py + (r / (lumLbls.length - 1)) * ph;
      ctx.strokeStyle = 'rgba(148,163,184,0.12)';
      ctx.beginPath(); ctx.moveTo(px, gy); ctx.lineTo(px + pw, gy); ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(lumLbls[r], px - 10, gy + 3);
    }

    const drawStar = (sx, sy, rad, col, amp) => {
      const g = ctx.createRadialGradient(sx, sy, 0.5, sx, sy, rad * (2.6 + amp * 1.8));
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.32, col);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(sx, sy, rad * (2.6 + amp * 1.8), 0, Math.PI * 2); ctx.fill();
    };

    // Main Sequence diagonal band (96 audio-pulsing stars)
    for (let i = 0; i < 96; i++) {
      const t = i / 95;
      const scatter = Math.sin(i * 12.7) * 0.042;
      const sx = px + (0.04 + t * 0.90) * pw;
      const sy = py + (0.08 + Math.pow(t, 1.15) * 0.78 + scatter) * ph;
      const b = this.bands[i % 32];
      const col = specClasses[Math.min(6, Math.floor(t * 7))][2];
      drawStar(sx, sy, 2.0 + (1 - t) * 2.2 + b * 3.2, col, b);
    }
    // Red Giants & Supergiants branch (upper right)
    for (let i = 0; i < 24; i++) {
      const t = i / 23;
      const sx = px + (0.58 + t * 0.36) * pw;
      const sy = py + (0.14 + Math.sin(i * 3.1) * 0.09 + (1 - t) * 0.16) * ph;
      const b = this.bands[(i * 3) % 32];
      drawStar(sx, sy, 3.2 + b * 4.5, i < 10 ? '#fb923c' : '#ef4444', b);
    }
    // White Dwarfs branch (lower left)
    for (let i = 0; i < 16; i++) {
      const t = i / 15;
      const sx = px + (0.12 + t * 0.32) * pw;
      const sy = py + (0.76 + t * 0.14 + Math.sin(i * 4.7) * 0.03) * ph;
      const b = this.bands[(i * 2 + 12) % 32];
      drawStar(sx, sy, 1.8 + b * 2.4, '#bae6fd', b);
    }

    // Solar reference crosshair ☉
    const sunX = px + 0.61 * pw, sunY = py + 0.58 * ph;
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(sunX, sunY, 8, 0, Math.PI * 2); ctx.stroke();
    ctx.font = `700 9px ${MONO}`;
    ctx.fillStyle = '#fef08a';
    ctx.textAlign = 'left';
    ctx.fillText('☉ SOL (G2V)', sunX + 12, sunY + 3);
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('GAIA DR3 · HERTZSPRUNG-RUSSELL STELLAR CLASSIFICATION', px, 24);
  }

  _drawExoplanetTransit(ctx, w, h) {
    this._drawStarfield(ctx, w, h, 0.72);
    const cx = w * 0.5, cy = h * 0.40;
    const starR = Math.min(w, h) * (0.24 + this.bass * 0.018);

    // Stellar corona outer halo
    const cor = ctx.createRadialGradient(cx, cy, starR * 0.85, cx, cy, starR * 1.75);
    cor.addColorStop(0, 'rgba(251, 191, 36, 0.55)');
    cor.addColorStop(0.45, 'rgba(249, 115, 22, 0.18)');
    cor.addColorStop(1, 'rgba(234, 88, 12, 0)');
    ctx.fillStyle = cor;
    ctx.beginPath(); ctx.arc(cx, cy, starR * 1.75, 0, Math.PI * 2); ctx.fill();

    // Limb-darkened convective host star disc
    const starG = ctx.createRadialGradient(cx - starR * 0.18, cy - starR * 0.16, starR * 0.08, cx, cy, starR);
    starG.addColorStop(0, '#fffbeb');
    starG.addColorStop(0.45, '#fde047');
    starG.addColorStop(0.82, '#f59e0b');
    starG.addColorStop(1, '#b45309');
    ctx.fillStyle = starG;
    ctx.beginPath(); ctx.arc(cx, cy, starR, 0, Math.PI * 2); ctx.fill();

    // Transiting Hot-Jupiter exoplanet with backlit atmospheric transmission limb ring
    const orbPhase = Math.sin(this.time * 0.55);
    const px = cx + orbPhase * starR * 1.65;
    const py = cy + Math.sin(orbPhase * 0.6) * starR * 0.12;
    const pR = starR * 0.24;
    const dist = Math.hypot(px - cx, py - cy);
    const overlap = Math.max(0, Math.min(1, (starR + pR - dist) / (pR * 2)));

    this.transitHead = (this.transitHead + 1) % 120;
    this.transitBuf[this.transitHead] = 1.0 - overlap * 0.018 - this.energy * 0.002 * overlap;

    // Glowing cyan/amber backlit planetary atmosphere ring when crossing star
    if (overlap > 0.02) {
      ctx.strokeStyle = `rgba(56, 189, 248, ${(0.35 + overlap * 0.65).toFixed(2)})`;
      ctx.lineWidth = 2.6 + this.mid * 2.4;
      ctx.beginPath(); ctx.arc(px, py, pR + 1.5, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = '#03050a';
    ctx.beginPath(); ctx.arc(px, py, pR, 0, Math.PI * 2); ctx.fill();

    // Bottom split telemetry: Photometric Flux Light Curve + Atmospheric Transmission Spectrum
    const boxY = h * 0.71, boxH = h * 0.23;
    const leftW = (w - 72) * 0.52;
    ctx.fillStyle = 'rgba(5, 11, 22, 0.85)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.beginPath(); ctx.roundRect(28, boxY, leftW, boxH, 8); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(44 + leftW, boxY, (w - 72) - leftW, boxH, 8); ctx.fill(); ctx.stroke();

    if (this.showEqLine !== false) {
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      for (let i = 0; i < 120; i++) {
        const idx = (this.transitHead + i + 1) % 120;
        const fx = 40 + (i / 119) * (leftW - 24);
        const norm = (this.transitBuf[idx] - 0.975) / 0.03;
        const fy = boxY + boxH - 16 - Math.max(0, Math.min(1, norm)) * (boxH - 36);
        if (i === 0) ctx.moveTo(fx, fy); else ctx.lineTo(fx, fy);
      }
      ctx.stroke();
    }
    ctx.font = `700 8.5px ${MONO}`;
    ctx.fillStyle = '#fde68a';
    ctx.textAlign = 'left';
    ctx.fillText(`RELATIVE FLUX ${(this.transitBuf[this.transitHead]).toFixed(4)}`, 40, boxY + 15);

    const rx = 56 + leftW, rw = (w - 72) - leftW - 24;
    const bw = rw / 32;
    for (let i = 0; i < 32; i++) {
      const bh = this.bands[i] * (boxH - 34);
      ctx.fillStyle = i < 10 ? '#38bdf8' : i < 22 ? '#2dd4bf' : '#fb923c';
      ctx.fillRect(rx + i * bw + 1, boxY + boxH - 12 - bh, Math.max(1.5, bw - 2.5), bh);
    }
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText('ATMOSPHERIC TRANSMISSION (H₂O / CO₂ / Na)', rx, boxY + 15);
    ctx.fillText('TESS / KEPLER PHOTOMETRIC TRANSIT · WASP-39b', 28, 26);
  }

  _drawJwstMirror(ctx, w, h) {
    this._drawStarfield(ctx, w, h, 0.78);
    const cx = w * 0.5, cy = h * 0.44;
    const hexR = Math.min(w, h) * 0.068;
    const dx = hexR * 1.77, dy = hexR * 1.53;
    const coords = [
      // Inner 6 ring (around empty central aft-optics baffle)
      [1, 0], [-1, 0], [0.5, 1], [-0.5, 1], [0.5, -1], [-0.5, -1],
      // Outer 12 ring (18 total beryllium-gold hexagons)
      [2, 0], [-2, 0], [1.5, 1], [-1.5, 1], [1.5, -1], [-1.5, -1],
      [1, 2], [-1, 2], [0, 2], [1, -2], [-1, -2], [0, -2],
    ];

    // Dark carbon-composite mirror backplane shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
    ctx.beginPath(); ctx.arc(cx, cy, hexR * 4.45, 0, Math.PI * 2); ctx.fill();

    // 18 Beveled Gold-Coated Beryllium Primary Mirror Hexagons
    coords.forEach(([ox, oy], idx) => {
      const hx = cx + ox * dx;
      const hy = cy + oy * dy;
      const b = this.bands[(idx * 2) % 32];
      const hg = ctx.createLinearGradient(hx - hexR, hy - hexR, hx + hexR, hy + hexR);
      hg.addColorStop(0, `rgba(254, 240, 138, ${(0.52 + b * 0.48).toFixed(2)})`);
      hg.addColorStop(0.45, `rgba(245, 158, 11, ${(0.48 + b * 0.52).toFixed(2)})`);
      hg.addColorStop(1, `rgba(146, 64, 14, ${(0.58 + b * 0.35).toFixed(2)})`);
      ctx.fillStyle = hg;
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
        const vx = hx + Math.cos(a) * (hexR * 0.94);
        const vy = hy + Math.sin(a) * (hexR * 0.94);
        if (k === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });

    // Central dark aft-optics subsystem baffle + 3-strut secondary mirror tripod spider
    ctx.fillStyle = '#090d16';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
      const vx = cx + Math.cos(a) * (hexR * 0.88);
      const vy = cy + Math.sin(a) * (hexR * 0.88);
      if (k === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();

    // 3 Tripod Struts meeting at Secondary Mirror Housing
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 5;
    for (const sa of [-Math.PI / 2, Math.PI * 0.22, Math.PI * 0.78]) {
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(sa) * hexR * 4.5, cy + Math.sin(sa) * hexR * 4.5); ctx.stroke();
    }
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy, hexR * 0.42, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // Bottom NIRSpec Infrared Dispersion Bar (0.6 - 5.3 μm)
    const barX = w * 0.12, barW = w * 0.76, barY = h * 0.84, barH = h * 0.09;
    const bw = barW / 32;
    for (let i = 0; i < 32; i++) {
      const u = i / 31;
      const bh = this.bands[i] * barH;
      ctx.fillStyle = `hsl(${Math.round(45 - u * 42)}, 92%, ${Math.round(52 + this.bands[i] * 24)}%)`;
      ctx.fillRect(barX + i * bw + 1, barY + barH - bh, Math.max(2, bw - 2.5), bh);
    }
    ctx.font = `700 10px ${MONO}`;
    ctx.fillStyle = '#fde68a';
    ctx.textAlign = 'left';
    ctx.fillText('JWST · 6.5m BERYLLIUM-GOLD PRIMARY MIRROR & NIRSpec (0.6–5.3 μm)', 26, 26);
  }

  _drawMagnetosphere(ctx, w, h) {
    this._drawStarfield(ctx, w, h, 0.65);
    const cx = w * 0.54, cy = h * 0.50;
    const R = Math.min(w, h) * 0.34;
    const compress = 1.0 - this.bass * 0.16;

    // Animated incoming Solar Wind stream lines from left
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.22)';
    ctx.lineWidth = 1.3;
    for (let s = -5; s <= 5; s++) {
      const sy = cy + s * (h * 0.075);
      ctx.beginPath();
      for (let i = 0; i <= 30; i++) {
        const u = i / 30;
        const x = u * (cx - R * 0.65 * compress);
        const deflect = Math.pow(u, 3.2) * (s === 0 ? 0 : Math.sign(s) * 42);
        const y = sy + deflect + Math.sin(u * 8 - this.time * 4 + s) * (3 + this.high * 6);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Parabolic Bow Shock & Magnetopause boundary compressing with solar-wind bass pressure
    ctx.strokeStyle = `rgba(251, 146, 60, ${(0.55 + this.bass * 0.45).toFixed(2)})`;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (let t = -1.35; t <= 1.35; t += 0.05) {
      const x = (cx - R * 0.92 * compress) + t * t * R * 1.28;
      const y = cy + t * R * 1.18;
      if (t <= -1.34) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Dipolar Van Allen Radiation Belts & Geomagnetic Flux Tubes (compressed sunward, stretched magnetotail)
    for (let l = 1; l <= 6; l++) {
      const b = this.bands[(l * 4) % 32];
      const col = l % 2 === 0 ? `rgba(168, 85, 247, ${(0.28 + b * 0.65).toFixed(2)})` : `rgba(56, 189, 248, ${(0.32 + b * 0.65).toFixed(2)})`;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.6 + b * 2.6;
      // Compressed sunward (left) dipole lobe
      ctx.beginPath();
      ctx.ellipse(cx - l * 18 * compress, cy, l * 21 * compress, l * 26, 0, 0, Math.PI * 2);
      ctx.stroke();
      // Stretched magnetotail (right) dipole lobe
      ctx.beginPath();
      ctx.ellipse(cx + l * 34, cy, l * 40, l * 27, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Shaded Earth globe (sunlit day left, night shadow right) + glowing polar auroral ovals
    const eR = R * 0.24;
    const eG = ctx.createRadialGradient(cx - eR * 0.45, cy - eR * 0.15, eR * 0.1, cx, cy, eR);
    eG.addColorStop(0, '#38bdf8');
    eG.addColorStop(0.55, '#0369a1');
    eG.addColorStop(1, '#081426');
    ctx.fillStyle = eG;
    ctx.beginPath(); ctx.arc(cx, cy, eR, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Polar green aurora rings
    ctx.strokeStyle = `rgba(52, 211, 153, ${(0.55 + this.high * 0.45).toFixed(2)})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.ellipse(cx, cy - eR * 0.78, eR * 0.36, eR * 0.12, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(cx, cy + eR * 0.78, eR * 0.36, eR * 0.12, 0, 0, Math.PI * 2); ctx.stroke();

    ctx.font = `700 10px ${MONO}`;
    ctx.fillStyle = '#7dd3fc';
    ctx.textAlign = 'left';
    ctx.fillText(`EARTH MAGNETOSPHERE · SOLAR WIND ${Math.round((380 + this.bass * 480) * 0.621371)} MI/S · BOW SHOCK ${(10.5 - this.bass * 3.2).toFixed(1)} Rₑ`, 26, 26);
  }
}
