import { extractLogBands } from './dynamics-tuner.js';

const MONO = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

const HR_LANDMARKS = [
  { name: 'Rigel',        spec: 'B8Ia',  x: 0.16, y: 0.11, col: '#93c5fd', r: 5.6, align: 'left'  },
  { name: 'Deneb',        spec: 'A2Ia',  x: 0.30, y: 0.09, col: '#e0f2fe', r: 5.4, align: 'left'  },
  { name: 'Canopus',      spec: 'A9II',  x: 0.42, y: 0.19, col: '#f8fafc', r: 4.5, align: 'left'  },
  { name: 'Betelgeuse',   spec: 'M1Ia',  x: 0.87, y: 0.13, col: '#ff6b57', r: 7.2, align: 'right' },
  { name: 'Antares',      spec: 'M1Ib',  x: 0.89, y: 0.22, col: '#ef4444', r: 6.4, align: 'right' },
  { name: 'Polaris',      spec: 'F7Ib',  x: 0.51, y: 0.24, col: '#fef08a', r: 4.6, align: 'left'  },
  { name: 'Arcturus',     spec: 'K1III', x: 0.74, y: 0.37, col: '#fb923c', r: 5.0, align: 'right' },
  { name: 'Aldebaran',    spec: 'K5III', x: 0.81, y: 0.33, col: '#f97316', r: 5.2, align: 'left'  },
  { name: 'Spica',        spec: 'B1V',   x: 0.13, y: 0.24, col: '#60a5fa', r: 4.8, align: 'left'  },
  { name: 'Vega',         spec: 'A0V',   x: 0.33, y: 0.41, col: '#e0f2fe', r: 4.3, align: 'right' },
  { name: 'Sirius A',     spec: 'A1V',   x: 0.36, y: 0.47, col: '#dbeafe', r: 4.5, align: 'left'  },
  { name: 'Procyon',      spec: 'F5IV',  x: 0.51, y: 0.53, col: '#fef9c3', r: 3.9, align: 'left'  },
  { name: 'Sirius B',     spec: 'DA2',   x: 0.22, y: 0.81, col: '#bae6fd', r: 3.2, align: 'left'  },
  { name: 'Proxima Cen',  spec: 'M5Ve',  x: 0.91, y: 0.88, col: '#f87171', r: 3.0, align: 'right' },
];

function hrHash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function hrGauss(seed) {
  const u1 = Math.max(1e-4, hrHash(seed));
  const u2 = hrHash(seed + 19.37);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function hrTempColor(u) {
  // Continuous Planck blackbody chromaticity from 40,000K (u=0) -> 2,600K (u=1)
  const stops = [
    [0.00, [110, 168, 255]],
    [0.18, [162, 204, 255]],
    [0.34, [232, 242, 255]],
    [0.50, [255, 248, 212]],
    [0.64, [255, 224, 128]],
    [0.80, [255, 162,  76]],
    [1.00, [244,  88,  68]],
  ];
  const t = Math.max(0, Math.min(1, u));
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (t <= t1) {
      const f = (t - t0) / Math.max(1e-5, t1 - t0);
      const r = Math.round(c0[0] + (c1[0] - c0[0]) * f);
      const g = Math.round(c0[1] + (c1[1] - c0[1]) * f);
      const b = Math.round(c0[2] + (c1[2] - c0[2]) * f);
      return `rgb(${r},${g},${b})`;
    }
  }
  return 'rgb(244,88,68)';
}

function buildGaiaHrCatalog() {
  const stars = [];
  let s = 1;
  // 1. Dense Main Sequence (V): 1,850 resolved stars with realistic ZAMS -> TAMS thickness
  for (let i = 0; i < 1850; i++) {
    const u = Math.pow(hrHash(s++), 0.88); // slightly richer toward G/K/M like real Gaia DR3
    const x = 0.045 + u * 0.905 + hrGauss(s++) * 0.016;
    const msCurve = 0.075 + Math.pow(u, 1.08) * 0.825 + Math.sin(u * Math.PI * 2.0) * 0.024;
    const spread = (0.018 + (1 - Math.abs(u - 0.55)) * 0.016);
    const y = msCurve + hrGauss(s++) * spread;
    if (x < 0.015 || x > 0.985 || y < 0.02 || y > 0.97) continue;
    const mag = hrHash(s++);
    stars.push({ x, y, r: 0.45 + Math.pow(mag, 2.4) * 1.95, a: 0.28 + mag * 0.68, col: hrTempColor(x), band: i % 32, live: i % 14 === 0 });
  }
  // 2. Subgiant Branch (IV) + Red Giant Branch (III) + Red Clump: 540 stars
  for (let i = 0; i < 540; i++) {
    const t = hrHash(s++);
    const isClump = i < 130;
    let x, y;
    if (isClump) {
      x = 0.725 + hrGauss(s++) * 0.042;
      y = 0.405 + hrGauss(s++) * 0.024;
    } else {
      // Sweeps gracefully from G turn-off (0.58, 0.54) up into K/M Red Giant tip (0.89, 0.25)
      x = 0.57 + t * 0.32 + hrGauss(s++) * 0.024;
      y = 0.55 - Math.pow(t, 0.78) * 0.30 + hrGauss(s++) * 0.032;
    }
    if (x < 0.02 || x > 0.98 || y < 0.02 || y > 0.97) continue;
    const mag = hrHash(s++);
    stars.push({ x, y, r: 0.55 + Math.pow(mag, 2.1) * 2.1, a: 0.32 + mag * 0.64, col: hrTempColor(x), band: (i * 3) % 32, live: i % 10 === 0 });
  }
  // 3. Horizontal Branch + Asymptotic Giant & Supergiant Loci (Ia/Ib/II): 210 stars
  for (let i = 0; i < 210; i++) {
    const isSuper = i < 120;
    const u = hrHash(s++);
    const x = isSuper ? (0.10 + u * 0.83) : (0.34 + u * 0.38);
    const y = isSuper
      ? (0.075 + Math.sin(u * Math.PI) * 0.055 + hrGauss(s++) * 0.048)
      : (0.39 + (u - 0.5) * 0.04 + hrGauss(s++) * 0.022);
    if (x < 0.02 || x > 0.98 || y < 0.02 || y > 0.97) continue;
    const mag = hrHash(s++);
    stars.push({ x, y, r: (isSuper ? 0.95 : 0.65) + Math.pow(mag, 1.9) * 2.4, a: 0.38 + mag * 0.60, col: hrTempColor(x), band: (i * 5) % 32, live: i % 6 === 0 });
  }
  // 4. True Diagonal White Dwarf Cooling Sequence (DA/DB/DC): 200 stars (astrophysically accurate diagonal!)
  for (let i = 0; i < 200; i++) {
    const t = hrHash(s++);
    const x = 0.11 + t * 0.38 + hrGauss(s++) * 0.018;
    const y = 0.71 + t * 0.21 + hrGauss(s++) * 0.018;
    if (x < 0.02 || x > 0.98 || y < 0.02 || y > 0.97) continue;
    const mag = hrHash(s++);
    stars.push({ x, y, r: 0.45 + Math.pow(mag, 2.3) * 1.55, a: 0.34 + mag * 0.62, col: hrTempColor(x * 0.65), band: (i * 2 + 8) % 32, live: i % 12 === 0 });
  }
  return stars;
}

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
    this.pulseRows = 34;
    this.pulseCols = 56;
    this.pulseData = new Float32Array(this.pulseRows * this.pulseCols);
    this.pulseHead = 0;
    this.gwBuf = new Float32Array(220);
    for (let i = 0; i < 220; i++) {
      const u = i / 219;
      const env = Math.pow(u, 1.9) * (0.14 + 0.36 * Math.sin(u * Math.PI));
      this.gwBuf[i] = Math.sin(u * u * 72) * env;
    }
    this.gwHead = 0;
    this.gwSpec = Array.from({ length: 48 }, () => new Float32Array(18));
    this.gwSpecHead = 0;
    this.transitBuf = new Float32Array(140).fill(1.0);
    this.transitHead = 0;

    // Pre-seeded deep-field star catalog with realistic B-V blackbody spectral colors
    this.stars = Array.from({ length: 190 }, (_, i) => ({
      x: ((i * 223 + 41) % 997) / 997,
      y: ((i * 389 + 73) % 991) / 991,
      r: 0.45 + (i % 5) * 0.38,
      tw: (i * 1.17) % (Math.PI * 2),
      spike: i % 17 === 0,
      hue: i % 7 === 0 ? '#93c5fd' : i % 9 === 0 ? '#fde68a' : i % 13 === 0 ? '#fca5a5' : '#f8fafc',
    }));

    // Deterministic solar granulation cells for convective photosphere
    this.granules = Array.from({ length: 58 }, (_, i) => {
      const a = i * 2.39996;
      const rr = Math.sqrt((i + 0.5) / 58) * 0.86;
      return {
        x: Math.cos(a) * rr,
        y: Math.sin(a) * rr,
        r: 0.08 + (i % 5) * 0.028,
        ph: i * 0.83,
      };
    });

    // Deterministic trapped Van Allen & solar-wind particles
    this.windParticles = Array.from({ length: 52 }, (_, i) => ({
      phase: (i * 0.137) % 1,
      lane: ((i * 29) % 100) / 100 * 2 - 1,
      speed: 0.45 + (i % 5) * 0.14,
      size: 1.1 + (i % 3) * 0.65,
    }));

    this.variants = {
      'astro-pulsar-timing': 0,
      'astro-gw-chirp': 0,
      'astro-hr-diagram': 0,
      'astro-exoplanet-transit': 0,
      'astro-jwst-nirspec': 0,
      'astro-magnetosphere': 0,
    };

    // High-density 2,800-star Gaia DR3 astrophysical catalog + offscreen DPR-cached static plot
    this._hrCatalog = buildGaiaHrCatalog();
    this._hrCache = null;
    this._hrCacheKey = '';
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
      const pos = (c / (this.pulseCols - 1)) * 31;
      const bIdx = Math.min(31, Math.floor(pos));
      const bNext = Math.min(31, bIdx + 1);
      const frac = pos - bIdx;
      this.pulseData[rowOff + c] = this.bands[bIdx] * (1 - frac) + this.bands[bNext] * frac;
    }

    // Relativistic gravitational-wave inspiral -> merger -> ringdown strain h(t) + Q-transform column
    this.gwHead = (this.gwHead + 1) % 220;
    const phase = (this.time * 0.68) % 1.0;
    const env = phase < 0.78 ? Math.pow(phase / 0.78, 2.2) : Math.exp(-(phase - 0.78) * 15.0);
    const freqNorm = phase < 0.78 ? 0.12 + Math.pow(phase / 0.78, 2.4) * 0.82 : 0.94 * Math.exp(-(phase - 0.78) * 4.5);
    this.gwBuf[this.gwHead] = Math.sin(phase * (18 + phase * 76)) * env * (stats.active ? 0.34 + this.energy * 0.85 : 0.16);

    this.gwSpecHead = (this.gwSpecHead + 1) % 48;
    const col = this.gwSpec[this.gwSpecHead];
    for (let f = 0; f < 18; f++) {
      const fu = f / 17;
      const track = Math.exp(-Math.pow((fu - freqNorm) * 5.2, 2)) * env * (0.55 + this.energy * 0.65);
      const harmonic = Math.exp(-Math.pow((fu - Math.min(0.98, freqNorm * 1.45)) * 6.5, 2)) * env * 0.32;
      col[f] = Math.min(1, track + harmonic + this.bands[Math.min(31, f * 2)] * 0.22);
    }
  }

  _drawDeepSpaceBackdrop(ctx, w, h, nebulaTintA = 'rgba(30, 58, 138, 0.18)', nebulaTintB = 'rgba(88, 28, 135, 0.12)', starAlpha = 0.8) {
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.44, 30, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    bg.addColorStop(0, '#070e20');
    bg.addColorStop(0.55, '#030712');
    bg.addColorStop(1, '#010206');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle diagonal Milky Way interstellar dust nebula wash
    ctx.save();
    const neb1 = ctx.createRadialGradient(w * 0.28, h * 0.32, 10, w * 0.28, h * 0.32, Math.max(w, h) * 0.48);
    neb1.addColorStop(0, nebulaTintA);
    neb1.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = neb1;
    ctx.fillRect(0, 0, w, h);

    const neb2 = ctx.createRadialGradient(w * 0.74, h * 0.62, 10, w * 0.74, h * 0.62, Math.max(w, h) * 0.44);
    neb2.addColorStop(0, nebulaTintB);
    neb2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = neb2;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // Multi-magnitude deep-field star catalog with 4-point optical diffraction spikes on bright stars
    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i];
      const sx = s.x * w;
      const sy = s.y * h;
      const tw = 0.32 + 0.68 * (0.5 + 0.5 * Math.sin(this.time * 1.3 + s.tw));
      const a = tw * starAlpha;
      ctx.globalAlpha = a;
      ctx.fillStyle = s.hue;
      ctx.beginPath();
      ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
      ctx.fill();

      if (s.spike) {
        const sp = s.r * (4.2 + tw * 3.0);
        ctx.strokeStyle = s.hue;
        ctx.lineWidth = 0.65;
        ctx.beginPath();
        ctx.moveTo(sx - sp, sy); ctx.lineTo(sx + sp, sy);
        ctx.moveTo(sx, sy - sp); ctx.lineTo(sx, sy + sp);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  _drawObsPanel(ctx, x, y, pw, ph, accent = '#38bdf8', title = '', meta = '') {
    ctx.save();
    const g = ctx.createLinearGradient(x, y, x, y + ph);
    g.addColorStop(0, 'rgba(7, 14, 28, 0.88)');
    g.addColorStop(1, 'rgba(3, 7, 16, 0.94)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(x, y, pw, ph, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();

    if (title) {
      ctx.fillStyle = accent;
      ctx.fillRect(x + 12, y + 10, 3, 10);
      ctx.font = `700 9px ${MONO}`;
      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = 'left';
      ctx.fillText(title, x + 20, y + 18);
      if (meta) {
        ctx.fillStyle = '#94a3b8';
        ctx.textAlign = 'right';
        ctx.fillText(meta, x + pw - 12, y + 18);
      }
    }
    ctx.restore();
  }

  _drawHudHeader(ctx, w, leftText, rightText, accent = '#7dd3fc') {
    ctx.font = `700 10px ${MONO}`;
    ctx.fillStyle = accent;
    ctx.textAlign = 'left';
    ctx.fillText(leftText, 24, 24);
    if (rightText) {
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'right';
      ctx.fillText(rightText, w - 24, 24);
    }
  }

  render(ctx, w, h, mode, binsOrData, dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.time += safeDt;
    this._updateAudio(binsOrData, safeDt);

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

  // 1. PSR B1919+21 RADIO PULSAR WATERFALL & ROTATING MAGNETIZED NEUTRON STAR
  _drawPulsarTiming(ctx, w, h) {
    this._drawDeepSpaceBackdrop(ctx, w, h, 'rgba(14, 165, 233, 0.14)', 'rgba(99, 102, 241, 0.12)', 0.52);

    const showStar = w >= 920;
    const starPaneW = showStar ? Math.min(340, w * 0.30) : 0;
    const padX = 32;
    const plotW = showStar ? w - padX * 2 - starPaneW - 20 : w - padX * 2;
    const topY = 58;
    const botY = h - 42;

    // Arecibo 430 MHz Dispersion-Measure Phase Graticule
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.10)';
    ctx.lineWidth = 1;
    const phaseLbls = ['φ 0.00', 'φ 0.25', 'φ 0.50 (MAIN)', 'φ 0.75', 'φ 1.00'];
    for (let c = 0; c <= 4; c++) {
      const gx = padX + (c / 4) * plotW;
      ctx.beginPath(); ctx.moveTo(gx, topY); ctx.lineTo(gx, botY); ctx.stroke();
      ctx.font = `600 8.5px ${MONO}`;
      ctx.fillStyle = c === 2 ? '#38bdf8' : '#64748b';
      ctx.textAlign = 'center';
      ctx.fillText(phaseLbls[c], gx, botY + 18);
    }

    // 34 Hidden-Line-Removed Stacked Radio Pulse Profiles with Phosphor Glow
    for (let r = this.pulseRows - 1; r >= 0; r--) {
      const rIdx = (this.pulseHead - r + this.pulseRows) % this.pulseRows;
      const off = rIdx * this.pulseCols;
      const depth = r / (this.pulseRows - 1);
      const yBase = botY - depth * (botY - topY);
      const perspW = plotW * (1 - depth * 0.15);
      const xStart = padX + (plotW - perspW) * 0.5;

      ctx.beginPath();
      ctx.moveTo(xStart, yBase);
      for (let c = 0; c < this.pulseCols; c++) {
        const u = c / (this.pulseCols - 1);
        const x = xStart + u * perspW;
        const mainBell = Math.exp(-Math.pow((u - 0.50) * 5.4, 2));
        const subL = Math.exp(-Math.pow((u - 0.37) * 9.5, 2)) * 0.48;
        const subR = Math.exp(-Math.pow((u - 0.63) * 9.5, 2)) * 0.42;
        const ripple = Math.sin(u * 42 + r * 0.7) * 0.04;
        const raw = Math.max(0, this.pulseData[off + c] + ripple);
        const amp = raw * (24 + (mainBell + subL + subR) * (h * 0.21));
        ctx.lineTo(x, yBase - amp);
      }
      ctx.lineTo(xStart + perspW, yBase);
      ctx.closePath();

      const fillG = ctx.createLinearGradient(0, yBase - h * 0.18, 0, yBase);
      fillG.addColorStop(0, r < 3 ? 'rgba(56, 189, 248, 0.24)' : 'rgba(14, 165, 233, 0.06)');
      fillG.addColorStop(0.55, 'rgba(3, 7, 18, 0.94)');
      fillG.addColorStop(1, '#02050d');
      ctx.fillStyle = fillG;
      ctx.fill();

      ctx.strokeStyle = r === 0
        ? '#7dd3fc'
        : r < 4
          ? `rgba(56, 189, 248, ${(0.92 - r * 0.14).toFixed(2)})`
          : `rgba(226, 232, 240, ${(0.76 - depth * 0.56).toFixed(2)})`;
      ctx.lineWidth = r === 0 ? 2.4 : r < 4 ? 1.6 : 1.15;
      ctx.stroke();
    }

    // Right Observatory View: Live 3D Rotating Magnetized Neutron Star & Relativistic Synchrotron Jets
    if (showStar) {
      const sx = padX + plotW + 20;
      const sy = 44;
      const sh = h - 68;
      this._drawObsPanel(ctx, sx, sy, starPaneW, sh, '#38bdf8', 'NEUTRON STAR MAGNETOSPHERE', 'B ≈ 10¹² G');

      const ncx = sx + starPaneW * 0.5;
      const ncy = sy + sh * 0.48;
      const R = Math.min(starPaneW, sh) * 0.34;
      const spin = this.time * 2.4;
      const tilt = 0.52 + Math.sin(spin) * 0.36;

      ctx.save();
      ctx.beginPath(); ctx.roundRect(sx + 2, sy + 28, starPaneW - 4, sh - 30, 6); ctx.clip();

      // Rotating dipolar magnetic field arcs
      ctx.save();
      ctx.translate(ncx, ncy);
      ctx.rotate(tilt);
      for (let l = 1; l <= 4; l++) {
        const rx = R * (0.32 + l * 0.24);
        const ry = R * (0.45 + l * 0.22);
        const b = this.bands[(l * 6) % 32];
        ctx.strokeStyle = `rgba(129, 140, 248, ${(0.20 + b * 0.55).toFixed(2)})`;
        ctx.lineWidth = 1.1 + b * 1.4;
        ctx.beginPath(); ctx.ellipse(-rx * 0.85, 0, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.ellipse( rx * 0.85, 0, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
      }

      // Twin relativistic collimated synchrotron lighthouse beams sweeping from magnetic poles
      const beamLen = sh * 0.48;
      const beamSpread = 22 + this.bass * 26;
      for (const dir of [-1, 1]) {
        const bg = ctx.createLinearGradient(0, 0, 0, dir * beamLen);
        bg.addColorStop(0, `rgba(224, 242, 254, ${(0.75 + this.energy * 0.25).toFixed(2)})`);
        bg.addColorStop(0.25, `rgba(56, 189, 248, ${(0.45 + this.bass * 0.4).toFixed(2)})`);
        bg.addColorStop(0.7, 'rgba(99, 102, 241, 0.12)');
        bg.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.moveTo(-4, 0);
        ctx.lineTo(-beamSpread, dir * beamLen);
        ctx.lineTo(beamSpread, dir * beamLen);
        ctx.lineTo(4, 0);
        ctx.closePath();
        ctx.fill();
      }

      // Incandescent 20km Neutron Star Core with blazing polar hot-spots
      const coreR = 16 + this.bass * 5;
      const coreGlow = ctx.createRadialGradient(0, 0, coreR * 0.3, 0, 0, coreR * 3.4);
      coreGlow.addColorStop(0, '#ffffff');
      coreGlow.addColorStop(0.28, 'rgba(125, 211, 252, 0.85)');
      coreGlow.addColorStop(0.65, 'rgba(99, 102, 241, 0.22)');
      coreGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = coreGlow;
      ctx.beginPath(); ctx.arc(0, 0, coreR * 3.4, 0, Math.PI * 2); ctx.fill();

      ctx.fillStyle = '#f0f9ff';
      ctx.beginPath(); ctx.arc(0, 0, coreR, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.restore();

      ctx.font = `700 8.5px ${MONO}`;
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'center';
      ctx.fillText(`SPIN PERIOD 1.3373 s · DM 12.43 pc/cm³`, ncx, sy + sh - 16);
    }

    this._drawHudHeader(
      ctx, w,
      'PSR B1919+21 (CP1919) · 430 MHz RADIO PULSAR TIMING ARRAY',
      `SNR ${(24 + this.energy * 68).toFixed(1)}σ · FOLDED EPOCH J2000`,
      '#7dd3fc'
    );
  }

  // 2. RELATIVISTIC BINARY BLACK HOLE MERGER & LIGO INTERFEROMETER STUDIO
  _drawGwChirp(ctx, w, h) {
    this._drawDeepSpaceBackdrop(ctx, w, h, 'rgba(16, 185, 129, 0.14)', 'rgba(14, 165, 233, 0.12)', 0.65);

    const cx = w * 0.5;
    const cy = h * 0.37;
    const R = Math.min(w * 0.42, h * 0.36);
    const phase = (this.time * 0.68) % 1.0;
    const sep = R * (0.46 * Math.max(0.08, 1.0 - phase * 0.84));
    const ang = this.time * (2.2 + phase * 8.5);
    const bh1 = { x: cx + Math.cos(ang) * sep * 1.25, y: cy + Math.sin(ang) * sep * 0.54, r: 21 + this.bass * 6 };
    const bh2 = { x: cx - Math.cos(ang) * sep * 1.25, y: cy - Math.sin(ang) * sep * 0.54, r: 16 + this.bass * 5 };

    // 1. Warped 3D Gravitational Spacetime Curvature Fabric dipping into both moving gravity wells
    const cols = 34, rows = 16;
    const gridW = w * 0.90, gridH = h * 0.54;
    const gx0 = (w - gridW) * 0.5, gy0 = h * 0.12;
    const warpPt = (u, v) => {
      const px = gx0 + u * gridW;
      const py = gy0 + v * gridH;
      const d1 = Math.hypot((px - bh1.x) * 0.85, (py - bh1.y) * 1.35) + 22;
      const d2 = Math.hypot((px - bh2.x) * 0.85, (py - bh2.y) * 1.35) + 22;
      const distC = Math.hypot((px - cx) * 0.78, (py - cy) * 1.35);
      const wave = Math.sin(distC * 0.048 - this.time * 5.2 - Math.atan2(py - cy, px - cx) * 2) * (4 + this.energy * 11) * Math.exp(-distC * 0.0028);
      const dip = (1450 / d1 + 1150 / d2) * (0.75 + this.bass * 0.35);
      return [px, py + Math.min(72, dip) + wave];
    };

    ctx.lineWidth = 0.85;
    for (let r = 0; r <= rows; r++) {
      const v = r / rows;
      ctx.strokeStyle = `rgba(52, 211, 153, ${(0.07 + (1 - Math.abs(v - 0.5) * 2) * 0.14).toFixed(3)})`;
      ctx.beginPath();
      for (let c = 0; c <= cols; c++) {
        const [px, py] = warpPt(c / cols, v);
        if (c === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    for (let c = 0; c <= cols; c += 2) {
      const u = c / cols;
      ctx.strokeStyle = `rgba(56, 189, 248, ${(0.06 + (1 - Math.abs(u - 0.5) * 2) * 0.11).toFixed(3)})`;
      ctx.beginPath();
      for (let r = 0; r <= rows; r++) {
        const [px, py] = warpPt(u, r / rows);
        if (r === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // 2. Luminous Dual-Arm Quadrupole Gravitational-Wave Spiral Ripples
    for (let arm = 0; arm < 2; arm++) {
      ctx.beginPath();
      for (let i = 0; i <= 90; i++) {
        const u = i / 90;
        const a = ang + arm * Math.PI - u * Math.PI * 3.4;
        const rad = sep * 0.95 + u * R * 1.48;
        const px = cx + Math.cos(a) * rad * 1.32;
        const py = cy + Math.sin(a) * rad * 0.56;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      const spG = ctx.createRadialGradient(cx, cy, sep * 0.5, cx, cy, R * 1.6);
      spG.addColorStop(0, `rgba(110, 231, 183, ${(0.65 + this.bass * 0.35).toFixed(2)})`);
      spG.addColorStop(0.5, 'rgba(56, 189, 248, 0.32)');
      spG.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.strokeStyle = spG;
      ctx.lineWidth = 4.5 + this.bass * 4.5;
      ctx.stroke();
    }

    // 3. Relativistic Binary Black Holes with Einstein Lensing Photon Rings & Accretion Glow
    for (const bh of [bh1, bh2]) {
      const aura = ctx.createRadialGradient(bh.x, bh.y, bh.r * 0.85, bh.x, bh.y, bh.r * 3.2);
      aura.addColorStop(0, 'rgba(209, 250, 229, 0.95)');
      aura.addColorStop(0.22, 'rgba(52, 211, 153, 0.68)');
      aura.addColorStop(0.55, 'rgba(14, 165, 233, 0.22)');
      aura.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = aura;
      ctx.beginPath(); ctx.arc(bh.x, bh.y, bh.r * 3.2, 0, Math.PI * 2); ctx.fill();

      // Tilted relativistic Doppler-beamed accretion halo
      ctx.strokeStyle = 'rgba(167, 243, 208, 0.78)';
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.ellipse(bh.x, bh.y, bh.r * 1.75, bh.r * 0.58, 0.18, 0, Math.PI * 2); ctx.stroke();

      // Schwarzschild event horizon shadow + razor-thin photon ring
      ctx.fillStyle = '#010205';
      ctx.strokeStyle = '#ecfdf5';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(bh.x, bh.y, bh.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // 4. Bottom Dual LIGO Observatory Panels: Strain h(t) + Q-Transform Time-Frequency Chirp Spectrogram
    const py0 = h * 0.70, ph = h * 0.25;
    const pad = 22;
    const leftW = (w - pad * 3) * 0.56;
    const rightX = pad * 2 + leftW;
    const rightW = (w - pad * 3) - leftW;

    this._drawObsPanel(ctx, pad, py0, leftW, ph, '#34d399', 'LIGO HANFORD/LIVINGSTON STRAIN h(t) × 10⁻²¹', '4 km LASER ARM');
    if (this.showEqLine !== false) {
      const midY = py0 + 28 + (ph - 36) * 0.5;
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(pad + 14, midY); ctx.lineTo(pad + leftW - 14, midY); ctx.stroke();

      // Glowing dual-pass laser strain trace
      ctx.save();
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.28)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      for (let i = 0; i < 220; i++) {
        const idx = (this.gwHead + i) % 220;
        const x = pad + 14 + (i / 219) * (leftW - 28);
        const y = midY - this.gwBuf[idx] * (ph * 0.34);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.strokeStyle = '#6ee7b7';
      ctx.lineWidth = 2.0;
      ctx.stroke();
      ctx.restore();
    }

    // Q-Transform Chirp Spectrogram Heatmap (smooth overlapping bilinear thermal plumes)
    this._drawObsPanel(ctx, rightX, py0, rightW, ph, '#38bdf8', 'Q-TRANSFORM CHIRP SPECTROGRAM', '35–350 Hz');
    const sx = rightX + 12, sy = py0 + 30, sw = rightW - 24, sh = ph - 40;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(sx, sy, sw, sh, 4);
    ctx.clip();
    const specBg = ctx.createLinearGradient(0, sy, 0, sy + sh);
    specBg.addColorStop(0, '#071329');
    specBg.addColorStop(1, '#040a18');
    ctx.fillStyle = specBg;
    ctx.fillRect(sx, sy, sw, sh);

    // Subtle scientific frequency-time graticule
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    for (let g = 1; g < 4; g++) {
      const gy = sy + (g / 4) * sh;
      ctx.beginPath(); ctx.moveTo(sx, gy); ctx.lineTo(sx + sw, gy); ctx.stroke();
    }

    ctx.globalCompositeOperation = 'screen';
    const cw = sw / 47, ch = sh / 17;
    for (let c = 0; c < 48; c++) {
      const hIdx = (this.gwSpecHead + c + 1) % 48;
      const col = this.gwSpec[hIdx];
      const cxP = sx + c * cw;
      for (let f = 0; f < 18; f++) {
        const v = col[f];
        if (v < 0.08) continue;
        const cyP = sy + (17 - f) * ch;
        const rad = Math.max(cw, ch) * (1.25 + v * 0.9);
        const r = Math.min(255, Math.round(v > 0.62 ? 255 : v * 150));
        const g = Math.min(255, Math.round(v > 0.42 ? 170 + (v - 0.42) * 145 : v * 290));
        const b = Math.min(255, Math.round(95 + (1 - Math.abs(v - 0.42)) * 160));
        const pg = ctx.createRadialGradient(cxP, cyP, 0, cxP, cyP, rad);
        pg.addColorStop(0, `rgba(${r},${g},${b},${(v * 0.58).toFixed(2)})`);
        pg.addColorStop(0.55, `rgba(${r},${g},${b},${(v * 0.18).toFixed(2)})`);
        pg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = pg;
        ctx.beginPath(); ctx.arc(cxP, cyP, rad, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();

    this._drawHudHeader(
      ctx, w,
      'LIGO GW150914 · BINARY BLACK HOLE MERGER (36M☉ + 29M☉ → 62M☉)',
      `PEAK STRAIN ${(0.8 + this.energy * 1.45).toFixed(2)}×10⁻²¹ · RADIATED 3.0M☉c²`,
      '#6ee7b7'
    );
  }

  // 3. GAIA DR3 HERTZSPRUNG-RUSSELL STELLAR EVOLUTION ATLAS (2,800-Star Deep-Field Observatory Plate)
  _ensureHrStaticLayer(w, h, px, py, pw, ph) {
    const dpr = Math.min(Math.max(typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1, 1.5), 2.5);
    const key = `${w}x${h}:${px}:${py}:${pw}:${ph}:${dpr.toFixed(2)}`;
    if (this._hrCache && this._hrCacheKey === key) return this._hrCache;
    if (typeof document === 'undefined') return null;

    if (!this._hrCache) this._hrCache = document.createElement('canvas');
    const c = this._hrCache;
    c.width = Math.max(1, Math.floor(w * dpr));
    c.height = Math.max(1, Math.floor(h * dpr));
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    // 1. Deep-Space Observatory Backdrop with subtle Galactic Plane Nebula Wash
    const bgG = g.createLinearGradient(px, py, px + pw, py + ph);
    bgG.addColorStop(0.00, '#040916');
    bgG.addColorStop(0.42, '#060c18');
    bgG.addColorStop(0.75, '#0b0a14');
    bgG.addColorStop(1.00, '#0d070c');
    g.fillStyle = bgG;
    g.fillRect(px, py, pw, ph);

    g.save();
    g.beginPath();
    g.rect(px, py, pw, ph);
    g.clip();

    // Subtle astrophysical density contour clouds (Main Sequence + Red Giant Branch + White Dwarf locus)
    const addLocusCloud = (x0, y0, x1, y1, rCol, widthFrac) => {
      const grad = g.createLinearGradient(px + x0 * pw, py + y0 * ph, px + x1 * pw, py + y1 * ph);
      for (const [stop, col] of rCol) grad.addColorStop(stop, col);
      g.strokeStyle = grad;
      g.lineWidth = Math.min(pw, ph) * widthFrac;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(px + x0 * pw, py + y0 * ph);
      g.bezierCurveTo(
        px + (x0 + (x1 - x0) * 0.35) * pw, py + (y0 + (y1 - y0) * 0.42) * ph,
        px + (x0 + (x1 - x0) * 0.68) * pw, py + (y0 + (y1 - y0) * 0.66) * ph,
        px + x1 * pw, py + y1 * ph
      );
      g.stroke();
    };
    addLocusCloud(0.05, 0.08, 0.94, 0.91, [
      [0.00, 'rgba(96, 165, 250, 0.14)'],
      [0.35, 'rgba(224, 242, 254, 0.12)'],
      [0.62, 'rgba(253, 224, 71, 0.12)'],
      [1.00, 'rgba(239, 68, 68, 0.14)'],
    ], 0.13);
    addLocusCloud(0.58, 0.54, 0.88, 0.25, [
      [0.00, 'rgba(251, 191, 36, 0.06)'],
      [0.55, 'rgba(249, 115, 22, 0.14)'],
      [1.00, 'rgba(239, 68, 68, 0.11)'],
    ], 0.11);
    addLocusCloud(0.11, 0.71, 0.48, 0.92, [
      [0.00, 'rgba(125, 211, 252, 0.12)'],
      [1.00, 'rgba(186, 230, 253, 0.07)'],
    ], 0.065);

    // 2. Diagonal Iso-Radius Contours (L = 4π R² σ T⁴ -> crisp constant-radius reference lines!)
    const isoRadii = [
      { label: '1000 R☉', x0: 0.40, y0: 0.00, x1: 1.00, y1: 0.36 },
      { label: '100 R☉',  x0: 0.16, y0: 0.00, x1: 1.00, y1: 0.52 },
      { label: '10 R☉',   x0: 0.00, y0: 0.09, x1: 1.00, y1: 0.70 },
      { label: '1 R☉',    x0: 0.00, y0: 0.29, x1: 1.00, y1: 0.90 },
      { label: '0.1 R☉',  x0: 0.00, y0: 0.49, x1: 0.85, y1: 1.00 },
      { label: '0.01 R☉', x0: 0.00, y0: 0.69, x1: 0.52, y1: 1.00 },
    ];
    g.save();
    g.setLineDash([4, 5]);
    g.lineWidth = 0.85;
    for (const iso of isoRadii) {
      const ax = px + iso.x0 * pw, ay = py + iso.y0 * ph;
      const bx = px + iso.x1 * pw, by = py + iso.y1 * ph;
      g.strokeStyle = iso.label === '1 R☉' ? 'rgba(253, 224, 71, 0.20)' : 'rgba(148, 163, 184, 0.13)';
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      const lx = ax + (bx - ax) * 0.14;
      const ly = ay + (by - ay) * 0.14;
      const ang = Math.atan2(by - ay, bx - ax);
      g.save();
      g.translate(lx, ly);
      g.rotate(ang);
      g.font = `600 8px ${MONO}`;
      g.fillStyle = iso.label === '1 R☉' ? 'rgba(253, 224, 71, 0.55)' : 'rgba(148, 163, 184, 0.42)';
      g.textAlign = 'left';
      g.fillText(iso.label, 4, -3);
      g.restore();
    }
    g.restore();

    // 3. Cepheid / RR Lyrae Instability Strip (Crisp hatched observatory boundaries)
    g.fillStyle = 'rgba(250, 204, 21, 0.045)';
    g.beginPath();
    g.moveTo(px + pw * 0.39, py);
    g.lineTo(px + pw * 0.50, py);
    g.lineTo(px + pw * 0.60, py + ph);
    g.lineTo(px + pw * 0.49, py + ph);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(250, 204, 21, 0.22)';
    g.lineWidth = 0.9;
    g.setLineDash([3, 4]);
    g.beginPath();
    g.moveTo(px + pw * 0.39, py); g.lineTo(px + pw * 0.49, py + ph);
    g.moveTo(px + pw * 0.50, py); g.lineTo(px + pw * 0.60, py + ph);
    g.stroke();
    g.setLineDash([]);

    // 4. Precision Spectral & Luminosity Graticule Grid (Minor + Major Logarithmic Sub-Ticks)
    for (let c = 0; c <= 28; c++) {
      const gx = px + (c / 28) * pw;
      const isMaj = c % 4 === 0;
      g.strokeStyle = isMaj ? 'rgba(148, 163, 184, 0.15)' : 'rgba(148, 163, 184, 0.045)';
      g.lineWidth = isMaj ? 0.9 : 0.6;
      g.beginPath(); g.moveTo(gx, py); g.lineTo(gx, py + ph); g.stroke();
    }
    for (let r = 0; r <= 20; r++) {
      const gy = py + (r / 20) * ph;
      const isMaj = r % 4 === 0;
      g.strokeStyle = isMaj ? 'rgba(148, 163, 184, 0.15)' : 'rgba(148, 163, 184, 0.045)';
      g.lineWidth = isMaj ? 0.9 : 0.6;
      g.beginPath(); g.moveTo(px, gy); g.lineTo(px + pw, gy); g.stroke();
    }

    // 5. Stellar Evolution Life Tracks (1 M☉ Solar Track, 5 M☉ Cepheid Loop, 15 M☉ Massive Supergiant)
    const drawTrack = (pts, col, label) => {
      g.save();
      g.strokeStyle = col;
      g.lineWidth = 1.15;
      g.setLineDash([6, 4]);
      g.beginPath();
      g.moveTo(px + pts[0][0] * pw, py + pts[0][1] * ph);
      for (let i = 1; i < pts.length; i++) {
        g.lineTo(px + pts[i][0] * pw, py + pts[i][1] * ph);
      }
      g.stroke();
      g.setLineDash([]);
      const midPt = pts[Math.floor(pts.length * 0.45)];
      g.font = `700 8px ${MONO}`;
      g.fillStyle = col;
      g.textAlign = 'left';
      g.fillText(label, px + midPt[0] * pw + 5, py + midPt[1] * ph - 4);
      g.restore();
    };
    // 1 M☉ track: ZAMS Sol -> Subgiant -> RGB tip -> Horizontal Branch -> AGB -> Planetary Nebula -> WD
    drawTrack([
      [0.62, 0.58], [0.68, 0.54], [0.76, 0.45], [0.85, 0.28], [0.73, 0.40], [0.86, 0.22], [0.35, 0.22], [0.16, 0.72], [0.30, 0.85]
    ], 'rgba(253, 224, 71, 0.42)', '1 M☉ TRACK');
    // 5 M☉ track: B5V -> Blue Loop through Instability Strip -> AGB
    drawTrack([
      [0.24, 0.31], [0.55, 0.30], [0.78, 0.26], [0.46, 0.24], [0.84, 0.19]
    ], 'rgba(96, 165, 250, 0.44)', '5 M☉ CEPHEID LOOP');
    // 15 M☉ track: O9V -> Red Supergiant
    drawTrack([
      [0.12, 0.14], [0.38, 0.13], [0.68, 0.14], [0.88, 0.15]
    ], 'rgba(248, 113, 113, 0.44)', '15 M☉ SUPERGIANT');

    // 6. Render ALL 2,800 Resolved Gaia DR3 Catalog Stars with True Optical PSF Halos + White Pinpoint Cores!
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this._hrCatalog.length; i++) {
      const st = this._hrCatalog[i];
      const sx = px + st.x * pw;
      const sy = py + st.y * ph;
      // Soft optical halo
      g.globalAlpha = st.a * 0.24;
      g.fillStyle = st.col;
      g.beginPath();
      g.arc(sx, sy, st.r * 2.5, 0, Math.PI * 2);
      g.fill();
      // Mid stellar disc
      g.globalAlpha = st.a * 0.62;
      g.beginPath();
      g.arc(sx, sy, st.r * 1.05, 0, Math.PI * 2);
      g.fill();
      // Razor-sharp white-hot photosphere core
      g.globalAlpha = Math.min(1, st.a * 0.95);
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(sx, sy, Math.max(0.45, st.r * 0.42), 0, Math.PI * 2);
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.restore();

    // 7. Top Planck Blackbody Continuous Spectral Bar with Authentic Fraunhofer Absorption Lines!
    const specBarY = py - 15;
    const specBarH = 7;
    const plGrad = g.createLinearGradient(px, 0, px + pw, 0);
    plGrad.addColorStop(0.00, '#5b9bff');
    plGrad.addColorStop(0.18, '#93c5fd');
    plGrad.addColorStop(0.34, '#e0f2fe');
    plGrad.addColorStop(0.50, '#fef9c3');
    plGrad.addColorStop(0.66, '#fde047');
    plGrad.addColorStop(0.82, '#fb923c');
    plGrad.addColorStop(1.00, '#ef4444');
    g.fillStyle = plGrad;
    g.fillRect(px, specBarY, pw, specBarH);
    // Dark Fraunhofer spectral absorption lines (Ca II, Hδ, Hγ, Hβ, Mg b, Na D, Hα, TiO)
    const fraunhofer = [0.09, 0.17, 0.24, 0.33, 0.45, 0.56, 0.68, 0.77, 0.85, 0.92, 0.95];
    g.fillStyle = 'rgba(4, 7, 14, 0.78)';
    for (const fu of fraunhofer) {
      g.fillRect(px + fu * pw, specBarY, 1.4, specBarH);
    }
    g.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    g.lineWidth = 0.8;
    g.strokeRect(px, specBarY, pw, specBarH);

    this._hrCacheKey = key;
    return c;
  }

  _drawHrDiagram(ctx, w, h) {
    this._drawDeepSpaceBackdrop(ctx, w, h, 'rgba(59, 130, 246, 0.12)', 'rgba(234, 88, 12, 0.08)', 0.28);

    const px = 76;
    const py = 74;
    const pw = Math.max(220, w - 144);
    const ph = Math.max(160, h - 124);
    this._drawObsPanel(ctx, px - 6, py - 6, pw + 12, ph + 12, '#38bdf8');

    // Blit cached 2,800-star high-DPI observatory plate
    const cache = this._ensureHrStaticLayer(w, h, px, py, pw, ph);
    if (cache) ctx.drawImage(cache, 0, 0, w, h);

    const specClasses = [
      ['O', '33,000K', '#60a5fa'], ['B', '18,000K', '#93c5fd'], ['A', '9,500K', '#e0f2fe'],
      ['F', '7,000K', '#fef9c3'],  ['G', '5,800K', '#fde047'],  ['K', '4,500K', '#fb923c'], ['M', '3,100K', '#ef4444'],
    ];
    for (let c = 0; c < 7; c++) {
      const x0 = px + (c / 7) * pw;
      const cw = pw / 7;
      ctx.font = `800 10.5px ${MONO}`;
      ctx.fillStyle = specClasses[c][2];
      ctx.textAlign = 'center';
      ctx.fillText(specClasses[c][0], x0 + cw * 0.5, py - 31);
      ctx.font = `600 8px ${MONO}`;
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(specClasses[c][1], x0 + cw * 0.5, py - 20);
    }

    // Left Axis: Luminosity (L☉) & Right Axis: Absolute Visual Magnitude (M_V)
    const lumLbls = ['10⁶ L☉', '10⁴', '10²', '1 L☉', '10⁻²', '10⁻⁴'];
    const magLbls = ['-10 Mᵥ', '-5', '0', '+5', '+10', '+15'];
    ctx.font = `600 9px ${MONO}`;
    for (let r = 0; r < lumLbls.length; r++) {
      const gy = py + (r / (lumLbls.length - 1)) * ph;
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'right';
      ctx.fillText(lumLbls[r], px - 12, gy + 3);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#64748b';
      ctx.fillText(magLbls[r], px + pw + 12, gy + 3);
    }

    // Bottom Axis: B-V Color Index & Live Spectral Flux Distribution Histogram
    const bvTicks = ['-0.3', '0.0', '+0.3', '+0.6', '+0.9', '+1.2', '+1.5', '+1.8'];
    ctx.font = `600 8.5px ${MONO}`;
    ctx.textAlign = 'center';
    for (let b = 0; b < bvTicks.length; b++) {
      const bx = px + (b / (bvTicks.length - 1)) * pw;
      ctx.fillStyle = '#64748b';
      ctx.fillText(`B−V ${bvTicks[b]}`, bx, py + ph + 18);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, pw, ph);
    ctx.clip();

    // Live Cepheid Asteroseismic Acoustic Pulse Waves inside the Instability Strip
    const cepX = px + pw * 0.495;
    const cepY = py + ph * 0.34;
    const pulsePhase = (this.time * 0.65) % 1;
    for (let ring = 0; ring < 3; ring++) {
      const rp = (pulsePhase + ring / 3) % 1;
      const rad = 12 + rp * Math.min(pw, ph) * (0.14 + this.mid * 0.12);
      ctx.strokeStyle = `rgba(253, 224, 71, ${((1 - rp) * (0.16 + this.energy * 0.28)).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(cepX, cepY, rad, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Helper for razor-sharp JWST/Hubble optical diffraction-spiked stars
    const drawOpticalStar = (sx, sy, rad, col, amp, withSpikes = false) => {
      const hr = rad * (2.8 + amp * 1.9);
      const g = ctx.createRadialGradient(sx, sy, 0.3, sx, sy, hr);
      g.addColorStop(0.00, '#ffffff');
      g.addColorStop(0.24, col);
      g.addColorStop(0.62, `${col}44`);
      g.addColorStop(1.00, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sx, sy, hr, 0, Math.PI * 2);
      ctx.fill();
      if (withSpikes) {
        const sp = rad * (4.2 + amp * 4.4);
        const spDiag = sp * 0.46;
        ctx.save();
        ctx.strokeStyle = col;
        ctx.globalAlpha = 0.62 + amp * 0.28;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(sx - sp, sy); ctx.lineTo(sx + sp, sy);
        ctx.moveTo(sx, sy - sp); ctx.lineTo(sx, sy + sp);
        ctx.stroke();
        ctx.globalAlpha = 0.32 + amp * 0.20;
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(sx - spDiag, sy - spDiag); ctx.lineTo(sx + spDiag, sy + spDiag);
        ctx.moveTo(sx - spDiag, sy + spDiag); ctx.lineTo(sx + spDiag, sy - spDiag);
        ctx.stroke();
        ctx.restore();
      }
    };

    // Live audio-reactive shimmering subset of Gaia catalog stars (additive brilliance)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this._hrCatalog.length; i++) {
      const st = this._hrCatalog[i];
      if (!st.live) continue;
      const b = this.bands[st.band];
      if (b < 0.06) continue;
      const sx = px + st.x * pw;
      const sy = py + st.y * ph;
      const glowR = st.r * (2.6 + b * 4.2);
      const rg = ctx.createRadialGradient(sx, sy, 0.2, sx, sy, glowR);
      rg.addColorStop(0, '#ffffff');
      rg.addColorStop(0.35, st.col);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.35 + b * 0.62;
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(sx, sy, glowR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Live subtle spectral luminosity distribution curve along bottom edge of H-R frame
    if (this.showEqLine) {
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const bx = px + (i / 31) * pw;
        const by = py + ph - 4 - this.bands[i] * ph * 0.085;
        if (i === 0) ctx.moveTo(bx, by);
        else ctx.lineTo(bx, by);
      }
      const eqG = ctx.createLinearGradient(px, 0, px + pw, 0);
      eqG.addColorStop(0, 'rgba(96,165,250,0.58)');
      eqG.addColorStop(0.5, 'rgba(253,224,71,0.58)');
      eqG.addColorStop(1, 'rgba(248,113,113,0.58)');
      ctx.strokeStyle = eqG;
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.restore();
    }

    // Landmark Catalog Stars with Crisp Diffraction Spikes & Observatory Leader Callouts
    for (let i = 0; i < HR_LANDMARKS.length; i++) {
      const lm = HR_LANDMARKS[i];
      const b = this.bands[(i * 3) % 32];
      const sx = px + lm.x * pw;
      const sy = py + lm.y * ph;
      drawOpticalStar(sx, sy, lm.r + b * 2.2, lm.col, b, true);

      const dir = lm.align === 'left' ? 1 : -1;
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.36)';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(sx + dir * (lm.r + 3), sy);
      ctx.lineTo(sx + dir * (lm.r + 12), sy);
      ctx.stroke();

      ctx.font = `700 8.5px ${MONO}`;
      ctx.fillStyle = '#f1f5f9';
      ctx.textAlign = lm.align;
      ctx.fillText(lm.name, sx + dir * (lm.r + 15), sy + 2.5);
      ctx.font = `500 7.2px ${MONO}`;
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(lm.spec, sx + dir * (lm.r + 15), sy + 11.5);
    }

    // Astrophysical Region & Luminosity Class Captions
    ctx.font = `700 8.5px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(251, 146, 60, 0.78)';
    ctx.fillText('SUPERGIANT & HYPERGIANT LOCUS (Ia / Ib)', px + pw * 0.56, py + ph * 0.055);
    ctx.fillText('RED GIANT BRANCH (III) · RED CLUMP', px + pw * 0.81, py + ph * 0.49);
    ctx.fillStyle = 'rgba(253, 224, 71, 0.65)';
    ctx.fillText('INSTABILITY STRIP', px + pw * 0.495, py + ph * 0.16);
    ctx.fillStyle = 'rgba(186, 230, 253, 0.80)';
    ctx.fillText('WHITE DWARF COOLING SEQUENCE (VII)', px + pw * 0.29, py + ph * 0.955);
    ctx.save();
    ctx.translate(px + pw * 0.43, py + ph * 0.54);
    ctx.rotate(Math.atan2(ph * 0.78, pw * 0.88));
    ctx.fillStyle = 'rgba(226, 232, 240, 0.45)';
    ctx.fillText('ZERO-AGE MAIN SEQUENCE (V) · HYDROGEN FUSION', 0, 14);
    ctx.restore();

    // Solar Reference Reticle ☉ SOL (G2V · 5,778 K · 1.00 L☉)
    const sunX = px + 0.62 * pw, sunY = py + 0.58 * ph;
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.arc(sunX, sunY, 9.5 + this.bass * 3, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(sunX, sunY, 2.4, 0, Math.PI * 2); ctx.fillStyle = '#fef08a'; ctx.fill();
    ctx.font = `800 9px ${MONO}`;
    ctx.fillStyle = '#fef08a';
    ctx.textAlign = 'left';
    ctx.fillText('☉ SOL (G2V · 1 L☉)', sunX + 14, sunY + 3);
    ctx.restore();

    this._drawHudHeader(
      ctx, w,
      'GAIA DR3 · HERTZSPRUNG–RUSSELL STELLAR EVOLUTION ATLAS',
      `2,800 RESOLVED LOCI · ISO-RADIUS · FRAUNHOFER O–M`,
      '#fde68a'
    );
  }

  // 4. TESS / JWST PHOTOMETRIC EXOPLANET TRANSIT (Convective Photosphere, Coronal Loops, Atmospheric Crescent)
  _drawExoplanetTransit(ctx, w, h) {
    this._drawDeepSpaceBackdrop(ctx, w, h, 'rgba(234, 88, 12, 0.14)', 'rgba(14, 165, 233, 0.12)', 0.76);

    const cx = w * 0.5;
    const cy = h * 0.38;
    const starR = Math.min(w, h) * (0.245 + this.bass * 0.015);

    // 1. Multi-layered Volumetric Solar Corona & Equatorial Streamer Rays
    const corOuter = ctx.createRadialGradient(cx, cy, starR * 0.82, cx, cy, starR * 2.15);
    corOuter.addColorStop(0, 'rgba(254, 240, 138, 0.62)');
    corOuter.addColorStop(0.28, 'rgba(251, 146, 60, 0.28)');
    corOuter.addColorStop(0.62, 'rgba(234, 88, 12, 0.09)');
    corOuter.addColorStop(1, 'rgba(234, 88, 12, 0)');
    ctx.fillStyle = corOuter;
    ctx.beginPath(); ctx.arc(cx, cy, starR * 2.15, 0, Math.PI * 2); ctx.fill();

    // Magnetic Coronal Prominence Loops erupting off the stellar limb
    for (let p = 0; p < 5; p++) {
      const a = p * 1.28 + 0.35 + Math.sin(this.time * 0.22 + p) * 0.08;
      const b = this.bands[(p * 6) % 32];
      const hLoop = starR * (0.16 + b * 0.18);
      const a1 = a - 0.14, a2 = a + 0.14;
      const x1 = cx + Math.cos(a1) * starR * 0.96, y1 = cy + Math.sin(a1) * starR * 0.96;
      const x2 = cx + Math.cos(a2) * starR * 0.96, y2 = cy + Math.sin(a2) * starR * 0.96;
      const mx = cx + Math.cos(a) * (starR + hLoop), my = cy + Math.sin(a) * (starR + hLoop);
      ctx.strokeStyle = `rgba(251, 146, 60, ${(0.32 + b * 0.52).toFixed(2)})`;
      ctx.lineWidth = 2.4 + b * 3.2;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(mx, my, x2, y2); ctx.stroke();
      ctx.strokeStyle = `rgba(254, 240, 138, ${(0.25 + b * 0.45).toFixed(2)})`;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }

    // 2. Limb-Darkened Convective Host Star Photosphere with Boiling Granulation & Sunspot Groups
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, starR, 0, Math.PI * 2); ctx.clip();

    const starG = ctx.createRadialGradient(cx - starR * 0.16, cy - starR * 0.14, starR * 0.05, cx, cy, starR);
    starG.addColorStop(0, '#fffef2');
    starG.addColorStop(0.42, '#fde047');
    starG.addColorStop(0.78, '#f59e0b');
    starG.addColorStop(0.95, '#c2410c');
    starG.addColorStop(1, '#7c2d12');
    ctx.fillStyle = starG;
    ctx.fillRect(cx - starR, cy - starR, starR * 2, starR * 2);

    // Convective plasma granulation cells drifting across solar rotation
    const rotShift = (this.time * 0.04) % 1;
    for (let i = 0; i < this.granules.length; i++) {
      const g = this.granules[i];
      const gx = cx + ((g.x + rotShift * 2 + 1) % 2 - 1) * starR * 0.95;
      const gy = cy + g.y * starR;
      const gr = g.r * starR;
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 1.8 + g.ph);
      const cellG = ctx.createRadialGradient(gx, gy, 1, gx, gy, gr);
      cellG.addColorStop(0, `rgba(255, 251, 235, ${(0.12 + pulse * 0.14).toFixed(2)})`);
      cellG.addColorStop(0.7, 'rgba(234, 88, 12, 0.08)');
      cellG.addColorStop(1, 'rgba(180, 83, 9, 0)');
      ctx.fillStyle = cellG;
      ctx.beginPath(); ctx.arc(gx, gy, gr, 0, Math.PI * 2); ctx.fill();
    }

    // Active magnetic sunspot pair (penumbra + dark umbra)
    for (const [ox, oy, sr] of [[0.24, -0.18, 0.055], [0.32, -0.14, 0.032], [-0.34, 0.22, 0.042]]) {
      const sx = cx + ox * starR, sy = cy + oy * starR, rad = sr * starR;
      ctx.fillStyle = 'rgba(124, 45, 18, 0.65)';
      ctx.beginPath(); ctx.arc(sx, sy, rad * 1.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(42, 14, 6, 0.85)';
      ctx.beginPath(); ctx.arc(sx, sy, rad, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    // 3. Transiting Hot Jupiter WASP-39b with Atmospheric Limb Scattering & Nightside Thermal Glow
    const orbPhase = Math.sin(this.time * 0.42);
    const px = cx + orbPhase * starR * 1.62;
    const py = cy + Math.sin(orbPhase * 0.65) * starR * 0.14;
    const pR = starR * 0.245;
    const dist = Math.hypot(px - cx, py - cy);
    const overlap = Math.max(0, Math.min(1, (starR + pR - dist) / (pR * 2)));

    this.transitHead = (this.transitHead + 1) % 140;
    this.transitBuf[this.transitHead] = 1.0 - overlap * 0.019 - this.energy * 0.002 * overlap;

    // Backlit Rayleigh + Na/H2O transmission atmosphere halo
    if (overlap > 0.02) {
      const atmoG = ctx.createRadialGradient(px, py, pR * 0.94, px, py, pR * 1.26);
      atmoG.addColorStop(0, `rgba(125, 211, 252, ${(0.55 + overlap * 0.45).toFixed(2)})`);
      atmoG.addColorStop(0.45, `rgba(251, 146, 60, ${(0.28 + overlap * 0.35).toFixed(2)})`);
      atmoG.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = atmoG;
      ctx.beginPath(); ctx.arc(px, py, pR * 1.26, 0, Math.PI * 2); ctx.fill();
    }

    // Planet sphere with subtle infrared nightside cloud-band glow
    ctx.save();
    ctx.beginPath(); ctx.arc(px, py, pR, 0, Math.PI * 2); ctx.clip();
    const pGrad = ctx.createRadialGradient(px - pR * 0.25, py - pR * 0.25, pR * 0.1, px, py, pR);
    pGrad.addColorStop(0, '#101624');
    pGrad.addColorStop(0.75, '#050811');
    pGrad.addColorStop(1, '#1c120d');
    ctx.fillStyle = pGrad;
    ctx.fillRect(px - pR, py - pR, pR * 2, pR * 2);
    // Faint warm nightside equatorial jetstream bands
    ctx.strokeStyle = 'rgba(234, 88, 12, 0.16)';
    ctx.lineWidth = pR * 0.14;
    for (const by of [-0.32, 0.04, 0.36]) {
      ctx.beginPath(); ctx.moveTo(px - pR, py + by * pR); ctx.lineTo(px + pR, py + by * pR); ctx.stroke();
    }
    ctx.restore();

    // Crisp backlit sunlit crescent rim
    ctx.strokeStyle = overlap > 0.1 ? '#7dd3fc' : 'rgba(251, 191, 36, 0.55)';
    ctx.lineWidth = 1.8 + this.mid * 1.4;
    ctx.beginPath(); ctx.arc(px, py, pR, 0, Math.PI * 2); ctx.stroke();

    // 4. Bottom Dual Photometry + Molecular Transmission Spectroscopy Panels
    const boxY = h * 0.70, boxH = h * 0.25;
    const pad = 22;
    const leftW = (w - pad * 3) * 0.50;
    const rx = pad * 2 + leftW;
    const rw = (w - pad * 3) - leftW;

    this._drawObsPanel(ctx, pad, boxY, leftW, boxH, '#fbbf24', 'TESS PHOTOMETRIC TRANSIT LIGHT CURVE', `FLUX ${this.transitBuf[this.transitHead].toFixed(4)}`);
    if (this.showEqLine !== false) {
      const lx0 = pad + 14, lw = leftW - 28, ly0 = boxY + 34, lh = boxH - 48;
      // Baseline 1.000 reference dash
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.22)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(lx0, ly0 + 8); ctx.lineTo(lx0 + lw, ly0 + 8); ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let i = 0; i < 140; i++) {
        const idx = (this.transitHead + i + 1) % 140;
        const fx = lx0 + (i / 139) * lw;
        const norm = (this.transitBuf[idx] - 0.974) / 0.030;
        const fy = ly0 + lh - Math.max(0, Math.min(1, norm)) * (lh - 8);
        if (i === 0) ctx.moveTo(fx, fy); else ctx.lineTo(fx, fy);
      }
      ctx.stroke();
    }

    this._drawObsPanel(ctx, rx, boxY, rw, boxH, '#38bdf8', 'TRANSMISSION SPECTRUM (Na · H₂O · SO₂ · CO₂)', 'JWST PRISM');
    const sx0 = rx + 14, sw = rw - 28, sy0 = boxY + 32, sh = boxH - 50;
    const bw = sw / 32;
    for (let i = 0; i < 32; i++) {
      const lv = this.bands[i];
      const bh = lv * sh;
      const col = i < 8 ? '#38bdf8' : i < 16 ? '#2dd4bf' : i < 24 ? '#fbbf24' : '#fb7185';
      const g = ctx.createLinearGradient(0, sy0 + sh, 0, sy0);
      g.addColorStop(0, `${col}33`); g.addColorStop(1, col);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.roundRect(sx0 + i * bw + 1, sy0 + sh - bh, Math.max(2, bw - 2.5), bh, [2, 2, 0, 0]); ctx.fill();
    }
    ctx.font = `700 8px ${MONO}`;
    ctx.textAlign = 'center';
    for (const [u, lbl, col] of [[0.14, 'Na 0.59μm', '#7dd3fc'], [0.40, 'H₂O 1.4μm', '#5eead4'], [0.68, 'SO₂ 4.0μm', '#fde047'], [0.88, 'CO₂ 4.3μm', '#fda4af']]) {
      ctx.fillStyle = col;
      ctx.fillText(lbl, sx0 + u * sw, boxY + boxH - 8);
    }

    this._drawHudHeader(
      ctx, w,
      'TESS / JWST EXOPLANET TRANSIT SPECTROPHOTOMETRY · WASP-39b',
      `TRANSIT DEPTH ${(overlap * 1.92).toFixed(2)}% · P = 4.055 d`,
      '#fde68a'
    );
  }

  // 5. JAMES WEBB SPACE TELESCOPE (JWST) — 5-Layer Kapton Sunshield + 18 Beveled Beryllium-Gold Hex Mirrors + NIRSpec
  _drawJwstMirror(ctx, w, h) {
    this._drawDeepSpaceBackdrop(ctx, w, h, 'rgba(180, 83, 9, 0.14)', 'rgba(99, 102, 241, 0.12)', 0.82);

    const cx = w * 0.5;
    const cy = h * 0.42;
    const hexR = Math.min(w * 0.056, h * 0.068);
    const dx = hexR * 1.78, dy = hexR * 1.54;

    // 1. Iconic 5-Layer Silver-Rose Kapton Tennis-Court Diamond Sunshield fanning below the primary mirror
    for (let layer = 4; layer >= 0; layer--) {
      const ly = cy + hexR * 2.55 + layer * 10;
      const lw = hexR * (6.8 - layer * 0.25);
      const lh = hexR * (1.55 - layer * 0.08);
      const kg = ctx.createLinearGradient(cx - lw, ly, cx + lw, ly);
      kg.addColorStop(0, `rgba(148, 163, 184, ${(0.18 + (4 - layer) * 0.06).toFixed(2)})`);
      kg.addColorStop(0.32, `rgba(226, 200, 224, ${(0.28 + (4 - layer) * 0.09).toFixed(2)})`);
      kg.addColorStop(0.50, `rgba(248, 226, 236, ${(0.34 + (4 - layer) * 0.10).toFixed(2)})`);
      kg.addColorStop(0.68, `rgba(192, 164, 198, ${(0.24 + (4 - layer) * 0.08).toFixed(2)})`);
      kg.addColorStop(1, `rgba(100, 116, 139, ${(0.14 + (4 - layer) * 0.05).toFixed(2)})`);
      ctx.fillStyle = kg;
      ctx.strokeStyle = layer === 0 ? 'rgba(248, 250, 252, 0.48)' : 'rgba(203, 213, 225, 0.24)';
      ctx.lineWidth = layer === 0 ? 1.4 : 0.9;
      ctx.beginPath();
      ctx.moveTo(cx, ly - lh * 0.65);
      ctx.lineTo(cx + lw, ly + lh * 0.12);
      ctx.lineTo(cx, ly + lh * 0.95);
      ctx.lineTo(cx - lw, ly + lh * 0.12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // 2. Dark Carbon-Composite Optical Telescope Element (OTE) Backplane Structure
    const bpG = ctx.createRadialGradient(cx, cy, hexR * 1.2, cx, cy, hexR * 4.55);
    bpG.addColorStop(0, '#111827');
    bpG.addColorStop(0.85, '#090e1a');
    bpG.addColorStop(1, 'rgba(3, 6, 14, 0)');
    ctx.fillStyle = bpG;
    ctx.beginPath(); ctx.arc(cx, cy, hexR * 4.55, 0, Math.PI * 2); ctx.fill();

    // 3. 18 Precision-Beveled Gold-Coated Beryllium Hexagonal Primary Mirror Segments
    const coords = [
      [1, 0], [-1, 0], [0.5, 1], [-0.5, 1], [0.5, -1], [-0.5, -1],
      [2, 0], [-2, 0], [1.5, 1], [-1.5, 1], [1.5, -1], [-1.5, -1],
      [1, 2], [-1, 2], [0, 2], [1, -2], [-1, -2], [0, -2],
    ];

    coords.forEach(([ox, oy], idx) => {
      const hx = cx + ox * dx;
      const hy = cy + oy * dy;
      const b = this.bands[(idx * 2) % 32];
      const shimmer = 0.5 + 0.5 * Math.sin(this.time * 1.2 + idx * 0.72);
      const segR = hexR * 0.945;

      // Outer beveled dark-gold titanium rim
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
        const vx = hx + Math.cos(a) * segR;
        const vy = hy + Math.sin(a) * segR;
        if (k === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
      }
      ctx.closePath();

      // Specular brushed gold metallic gradient reacting to audio energy & shimmer sweep
      const angG = 0.6 + shimmer * 0.5;
      const hg = ctx.createLinearGradient(
        hx - Math.cos(angG) * segR, hy - Math.sin(angG) * segR,
        hx + Math.cos(angG) * segR, hy + Math.sin(angG) * segR
      );
      hg.addColorStop(0, `rgba(255, 251, 212, ${(0.58 + b * 0.42).toFixed(2)})`);
      hg.addColorStop(0.28, `rgba(251, 191, 36, ${(0.72 + b * 0.28).toFixed(2)})`);
      hg.addColorStop(0.62, `rgba(217, 119, 6, ${(0.76 + b * 0.24).toFixed(2)})`);
      hg.addColorStop(1, `rgba(120, 53, 15, ${(0.82 + b * 0.18).toFixed(2)})`);
      ctx.fillStyle = hg;
      ctx.fill();

      // Inner bevel highlight & subtle reflected nebula sheen inside each segment
      ctx.strokeStyle = b > 0.42 ? '#fef9c3' : 'rgba(253, 224, 71, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
        const vx = hx + Math.cos(a) * (segR * 0.84);
        const vy = hy + Math.sin(a) * (segR * 0.84);
        if (k === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
      ctx.stroke();

      // Tiny gold-mirror reflection glint dot
      if (b > 0.35) {
        ctx.fillStyle = `rgba(255, 255, 255, ${(b * 0.55).toFixed(2)})`;
        ctx.beginPath(); ctx.arc(hx - segR * 0.24, hy - segR * 0.22, 2.2 + b * 2.4, 0, Math.PI * 2); ctx.fill();
      }
    });

    // 4. Central Aft-Optics Subsystem (AOS) Baffle + Sculpted 3-Strut Carbon-Composite Secondary Tripod
    ctx.fillStyle = '#050811';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
      const vx = cx + Math.cos(a) * (hexR * 0.90);
      const vy = cy + Math.sin(a) * (hexR * 0.90);
      if (k === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();

    const strutAngles = [-Math.PI * 0.5, Math.PI * 0.24, Math.PI * 0.76];
    for (const sa of strutAngles) {
      const ex = cx + Math.cos(sa) * hexR * 4.55;
      const ey = cy + Math.sin(sa) * hexR * 4.55;
      // Drop shadow cast on gold mirror
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.lineWidth = 7.5;
      ctx.beginPath(); ctx.moveTo(cx + 4, cy + 5); ctx.lineTo(ex + 4, ey + 5); ctx.stroke();
      // Carbon-fiber strut body
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 5.5;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ex, ey); ctx.stroke();
      // Specular metallic highlight ridge along strut
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ex, ey); ctx.stroke();
    }

    // Secondary Mirror Housing & Iconic 6-Point JWST Optical Diffraction Starburst
    const secR = hexR * 0.46;
    const secG = ctx.createRadialGradient(cx - secR * 0.3, cy - secR * 0.3, 2, cx, cy, secR);
    secG.addColorStop(0, '#475569');
    secG.addColorStop(1, '#0f172a');
    ctx.fillStyle = secG;
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(cx, cy, secR, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // Subtle 6-spike gold infrared diffraction star centered on mirror focus
    const spLen = hexR * (2.6 + this.energy * 2.2);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI + Math.PI / 6;
      const lg = ctx.createLinearGradient(cx - Math.cos(a) * spLen, cy - Math.sin(a) * spLen, cx + Math.cos(a) * spLen, cy + Math.sin(a) * spLen);
      lg.addColorStop(0, 'rgba(251, 191, 36, 0)');
      lg.addColorStop(0.5, `rgba(254, 240, 138, ${(0.22 + this.high * 0.35).toFixed(2)})`);
      lg.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.strokeStyle = lg;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - Math.cos(a) * spLen, cy - Math.sin(a) * spLen);
      ctx.lineTo(cx + Math.cos(a) * spLen, cy + Math.sin(a) * spLen);
      ctx.stroke();
    }
    ctx.restore();

    // 5. Bottom Precision NIRSpec Infrared Dispersion Bar (0.6 – 5.3 μm)
    const panX = w * 0.09, panW = w * 0.82, panY = h * 0.77, panH = h * 0.18;
    this._drawObsPanel(ctx, panX, panY, panW, panH, '#fbbf24', 'NIRSpec MULTI-SHUTTER INFRARED DISPERSION (0.6 – 5.3 μm)', 'L2 HALO · 42 K CRYOGENIC');
    const bx0 = panX + 16, bwTot = panW - 32, by0 = panY + 30, bhTot = panH - 48;
    const bw = bwTot / 32;
    for (let i = 0; i < 32; i++) {
      const u = i / 31;
      const lv = this.bands[i];
      const bh = lv * bhTot;
      const g = ctx.createLinearGradient(0, by0 + bhTot, 0, by0);
      g.addColorStop(0, `hsla(${Math.round(48 - u * 44)}, 90%, 34%, 0.45)`);
      g.addColorStop(1, `hsl(${Math.round(52 - u * 46)}, 96%, ${Math.round(58 + lv * 24)}%)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.roundRect(bx0 + i * bw + 1.5, by0 + bhTot - bh, Math.max(2, bw - 3), bh, [2, 2, 0, 0]); ctx.fill();
    }
    ctx.font = `700 8px ${MONO}`;
    ctx.fillStyle = '#fde68a';
    ctx.textAlign = 'center';
    for (const [u, lbl] of [[0.08, '0.66μm Hα'], [0.34, '1.87μm Paα'], [0.62, '3.3μm PAH'], [0.88, '4.3μm CO₂']]) {
      ctx.fillText(lbl, bx0 + u * bwTot, panY + panH - 7);
    }

    this._drawHudHeader(
      ctx, w,
      'JAMES WEBB SPACE TELESCOPE · 6.5m BERYLLIUM-GOLD PRIMARY MIRROR',
      `18 HEX SEGMENTS · WAVEFRONT RMS ${(22 + this.mid * 18).toFixed(1)} nm`,
      '#fde68a'
    );
  }

  // 6. EARTH MAGNETOSPHERE, VAN ALLEN BELTS & SOLAR WIND BOW SHOCK
  _drawMagnetosphere(ctx, w, h) {
    this._drawDeepSpaceBackdrop(ctx, w, h, 'rgba(245, 158, 11, 0.10)', 'rgba(14, 165, 233, 0.14)', 0.72);

    const cx = w * 0.52;
    const cy = h * 0.50;
    const R = Math.min(w * 0.36, h * 0.40);
    const compress = 1.0 - this.bass * 0.15;
    const bowX0 = cx - R * 0.94 * compress;

    // 1. Incoming Interplanetary Solar Wind Plasma Streamlines & Glowing CME Particles
    for (let s = -6; s <= 6; s++) {
      const sy = cy + s * (h * 0.068);
      const b = this.bands[(Math.abs(s) * 4) % 32];
      ctx.strokeStyle = `rgba(251, 191, 36, ${(0.12 + b * 0.22).toFixed(2)})`;
      ctx.lineWidth = 1.1 + b * 0.8;
      ctx.beginPath();
      for (let i = 0; i <= 36; i++) {
        const u = i / 36;
        const x = u * (bowX0 + R * 0.42);
        const nearBow = Math.max(0, (x - (bowX0 - R * 0.35)) / (R * 0.85));
        const deflect = Math.pow(nearBow, 2.4) * (s === 0 ? 0 : Math.sign(s) * (54 + Math.abs(s) * 14));
        const y = sy + deflect + Math.sin(u * 9 - this.time * 4.2 + s) * (2.5 + this.high * 5);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Glowing solar wind proton stream particles deflecting around bow shock
    for (let i = 0; i < this.windParticles.length; i++) {
      const wp = this.windParticles[i];
      const t = (wp.phase + this.time * wp.speed * (0.65 + this.bass * 0.6)) % 1;
      const x = t * w * 0.96;
      const baseY = cy + wp.lane * h * 0.42;
      const dxBow = x - bowX0;
      const deflect = dxBow > -R * 0.25 ? Math.sign(wp.lane || 1) * Math.min(R * 0.72, Math.max(0, dxBow + R * 0.25) * 0.45) : 0;
      const py = baseY + deflect;
      const inSheath = Math.abs(dxBow) < R * 0.32;
      ctx.fillStyle = inSheath ? '#fde047' : 'rgba(251, 146, 60, 0.72)';
      ctx.beginPath(); ctx.arc(x, py, wp.size * (inSheath ? 1.45 : 1), 0, Math.PI * 2); ctx.fill();
    }

    // 2. Turbulent Glowing Parabolic Bow Shock & Magnetosheath Plasma Envelope
    ctx.save();
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass === 0
        ? `rgba(251, 146, 60, ${(0.22 + this.bass * 0.25).toFixed(2)})`
        : `rgba(254, 215, 170, ${(0.62 + this.bass * 0.35).toFixed(2)})`;
      ctx.lineWidth = pass === 0 ? 12 + this.bass * 8 : 2.2;
      ctx.beginPath();
      for (let t = -1.42; t <= 1.42; t += 0.04) {
        const x = bowX0 + t * t * R * 1.12;
        const y = cy + t * R * 1.15;
        if (t <= -1.41) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();

    // 3. Trapped Van Allen Radiation Belt Crescents (Inner Proton + Outer Electron Torus Cross-Sections)
    for (const [distF, col] of [[0.46, 'rgba(168, 85, 247, 0.28)'], [0.76, 'rgba(56, 189, 248, 0.24)']]) {
      for (const sgn of [-1, 1]) {
        const vx = cx + sgn * R * distF * (sgn < 0 ? compress : 1.18);
        const vg = ctx.createRadialGradient(vx, cy, 4, vx, cy, R * 0.26);
        vg.addColorStop(0, col);
        vg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = vg;
        ctx.beginPath(); ctx.ellipse(vx, cy, R * 0.16, R * 0.34, 0, 0, Math.PI * 2); ctx.fill();
      }
    }

    // 4. Mathematically True Dipolar Geomagnetic Flux Lines (r = L cos^2(lambda)) + Stretched Magnetotail Reconnection
    const eR = R * 0.25;
    for (let l = 1; l <= 7; l++) {
      const b = this.bands[(l * 4) % 32];
      const L = eR * (1.55 + l * 0.62);
      const col = l % 2 === 0
        ? `rgba(168, 85, 247, ${(0.28 + b * 0.65).toFixed(2)})`
        : `rgba(56, 189, 248, ${(0.34 + b * 0.62).toFixed(2)})`;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.3 + b * 2.2;

      // Dayside compressed dipole loop (left)
      ctx.beginPath();
      for (let i = 0; i <= 48; i++) {
        const lam = -Math.PI * 0.46 + (i / 48) * Math.PI * 0.92;
        const rVal = L * Math.cos(lam) * Math.cos(lam);
        const px = cx - rVal * Math.cos(lam) * compress * 0.86;
        const py = cy + rVal * Math.sin(lam) * 1.05;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Nightside stretched magnetotail flux loops (right)
      ctx.beginPath();
      for (let i = 0; i <= 48; i++) {
        const lam = -Math.PI * 0.46 + (i / 48) * Math.PI * 0.92;
        const rVal = L * Math.cos(lam) * Math.cos(lam);
        const stretch = 1.25 + l * 0.16;
        const px = cx + rVal * Math.cos(lam) * stretch;
        const py = cy + rVal * Math.sin(lam) * (1.02 - l * 0.03);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Glowing Nightside Neutral Plasma Sheet & Magnetic Reconnection X-Point
    const recX = cx + R * 1.15;
    const sheetG = ctx.createLinearGradient(cx + eR, cy, w, cy);
    sheetG.addColorStop(0, 'rgba(56, 189, 248, 0.05)');
    sheetG.addColorStop(0.45, `rgba(192, 132, 252, ${(0.22 + this.mid * 0.42).toFixed(2)})`);
    sheetG.addColorStop(1, 'rgba(168, 85, 247, 0)');
    ctx.fillStyle = sheetG;
    ctx.fillRect(cx + eR, cy - 10, w - cx - eR, 20);
    if (this.bass > 0.22) {
      const xg = ctx.createRadialGradient(recX, cy, 2, recX, cy, 24 + this.bass * 26);
      xg.addColorStop(0, '#ffffff');
      xg.addColorStop(0.35, 'rgba(192, 132, 252, 0.72)');
      xg.addColorStop(1, 'rgba(168, 85, 247, 0)');
      ctx.fillStyle = xg;
      ctx.beginPath(); ctx.arc(recX, cy, 24 + this.bass * 26, 0, Math.PI * 2); ctx.fill();
    }

    // 5. Detailed Sunlit / Nightside Earth Globe with Continents, Clouds, Terminator & Polar Aurora Ovals
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, eR, 0, Math.PI * 2); ctx.clip();
    const oceanG = ctx.createRadialGradient(cx - eR * 0.55, cy - eR * 0.2, eR * 0.08, cx, cy, eR * 1.15);
    oceanG.addColorStop(0, '#38bdf8');
    oceanG.addColorStop(0.48, '#0284c7');
    oceanG.addColorStop(0.75, '#0c2748');
    oceanG.addColorStop(1, '#040b18');
    ctx.fillStyle = oceanG;
    ctx.fillRect(cx - eR, cy - eR, eR * 2, eR * 2);

    // Stylized sunlit continents & nightside terminator shadow
    ctx.fillStyle = 'rgba(34, 197, 94, 0.52)';
    const rot = (this.time * 0.14) % (Math.PI * 2);
    for (const [a0, lat0, rxC, ryC] of [[0.3, -0.22, 0.34, 0.26], [1.9, 0.18, 0.28, 0.34], [3.6, -0.10, 0.42, 0.28], [5.1, 0.26, 0.24, 0.18]]) {
      const lx = cx + Math.sin(a0 + rot) * eR * 0.78;
      const ly = cy + lat0 * eR;
      if (Math.cos(a0 + rot) > -0.25) {
        ctx.beginPath(); ctx.ellipse(lx, ly, eR * rxC * Math.max(0.2, Math.cos(a0 + rot)), eR * ryC, 0.2, 0, Math.PI * 2); ctx.fill();
      }
    }
    // Swirling atmospheric cloud wisps
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.32)';
    ctx.lineWidth = eR * 0.09;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx - eR * 0.18, cy - eR * 0.15, eR * 0.55, 0.4, 1.8);
    ctx.stroke();

    // Crisp Day/Night Terminator & Golden Nightside City Lights
    const termG = ctx.createLinearGradient(cx - eR * 0.15, cy, cx + eR * 0.52, cy);
    termG.addColorStop(0, 'rgba(2, 6, 18, 0)');
    termG.addColorStop(0.5, 'rgba(2, 6, 18, 0.72)');
    termG.addColorStop(1, 'rgba(2, 6, 18, 0.94)');
    ctx.fillStyle = termG;
    ctx.fillRect(cx - eR, cy - eR, eR * 2, eR * 2);

    ctx.fillStyle = 'rgba(253, 224, 71, 0.72)';
    for (let k = 0; k < 14; k++) {
      const lx = cx + eR * (0.28 + ((k * 37) % 100) / 100 * 0.52);
      const ly = cy + (((k * 53) % 100) / 100 - 0.5) * eR * 1.1;
      ctx.beginPath(); ctx.arc(lx, ly, 1.3, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    // Rayleigh Atmospheric Limb Rim + Shimmering Green/Violet Polar Auroral Ovals
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
    ctx.lineWidth = 2.0;
    ctx.beginPath(); ctx.arc(cx, cy, eR, 0, Math.PI * 2); ctx.stroke();

    for (const sgn of [-1, 1]) {
      ctx.strokeStyle = `rgba(52, 211, 153, ${(0.58 + this.high * 0.42).toFixed(2)})`;
      ctx.lineWidth = 2.8;
      ctx.beginPath(); ctx.ellipse(cx, cy + sgn * eR * 0.78, eR * 0.40, eR * 0.13, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = `rgba(192, 132, 252, ${(0.35 + this.mid * 0.45).toFixed(2)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.ellipse(cx, cy + sgn * eR * 0.84, eR * 0.34, eR * 0.10, 0, 0, Math.PI * 2); ctx.stroke();
    }

    this._drawHudHeader(
      ctx, w,
      'EARTH MAGNETOSPHERE & VAN ALLEN RADIATION BELTS',
      `SOLAR WIND ${Math.round((390 + this.bass * 480) * 0.621371)} MI/S · STANDOFF ${(10.4 - this.bass * 3.1).toFixed(1)} Rₑ`,
      '#7dd3fc'
    );
  }
}
