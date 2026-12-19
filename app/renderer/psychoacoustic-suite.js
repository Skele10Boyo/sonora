// Sonora — Museum-Grade Psychoacoustic & Acoustic Physics Laboratory Instruments
// 6 high-precision physical optics & acoustic instruments:
//   1. Chladni Acoustic Eigenmode Resonance Bench (phys-chladni-plate)
//   2. Neodymium Ferrofluid Rosensweig Instability Dish (phys-ferrofluid-magnet)
//   3. Optical Backlit Cymascope Faraday Wave Dish (phys-cymatics-water)
//   4. Z-Type Parabolic Mirror Schlieren Density-Gradient Optics (phys-schlieren-optics)
//   5. RTW Broadcast Mastering Goniometer & Phase Correlator (phys-vectorscope-goniometer)
//   6. Human Basilar Membrane Cochlea & 24-Bark Traveling Wave (phys-bark-cochlea)

import { extractLogBands } from './dynamics-tuner.js';

const MONO = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';
const SANS = '"Inter", -apple-system, BlinkMacSystemFont, sans-serif';

export class PsychoacousticSuite {
  constructor() {
    this.time = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.centroid = 0.35;
    this.showEqLine = true;

    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);

    // 2,400 silica sand grains with velocity persistence for crisp Chladni nodal lock
    this.grainCount = 2400;
    this.gx = new Float32Array(this.grainCount);
    this.gy = new Float32Array(this.grainCount);
    this.gs = new Float32Array(this.grainCount);
    for (let i = 0; i < this.grainCount; i++) {
      this.gx[i] = ((i * 73 % 997) / 997) * 2 - 1;
      this.gy[i] = ((i * 199 % 991) / 991) * 2 - 1;
      this.gs[i] = 1.2 + ((i * 37) % 100) * 0.014;
    }
    this.chladniN = 3;
    this.chladniM = 5;

    // 320-sample persistence stereo goniometer + L/R RMS ballistic meters
    this.gonioLen = 320;
    this.gonioL = new Float32Array(this.gonioLen);
    this.gonioR = new Float32Array(this.gonioLen);
    this.gonioHead = 0;
    this.correlation = 0.85;
    this.rmsL = 0;
    this.rmsR = 0;
    this.peakL = 0;
    this.peakR = 0;

    // 22 expanding Mach acoustic compression wavefronts for Z-Type Schlieren mirror
    this.shockCount = 22;
    this.shockR = new Float32Array(this.shockCount);
    this.shockA = new Float32Array(this.shockCount);
    this.shockHue = new Float32Array(this.shockCount);
    for (let i = 0; i < this.shockCount; i++) {
      this.shockR[i] = i / this.shockCount;
      this.shockA[i] = 0.25;
      this.shockHue[i] = (i * 0.17) % 1;
    }

    // Smooth traveling-wave envelope for Cochlea basilar membrane
    this.cochleaEnv = new Float32Array(96);

    this.variants = {
      'phys-chladni-plate': 0,
      'phys-ferrofluid-magnet': 0,
      'phys-cymatics-water': 0,
      'phys-schlieren-optics': 0,
      'phys-vectorscope-goniometer': 0,
      'phys-bark-cochlea': 0,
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

    let wSum = 0, bTotal = 0;
    for (let i = 0; i < 32; i++) {
      wSum += this.bands[i] * (i / 31);
      bTotal += this.bands[i];
    }
    if (bTotal > 0.01) this.centroid += ((wSum / bTotal) - this.centroid) * Math.min(1, dt * 8);

    this.chladniN = 2 + Math.floor(this.centroid * 6 + this.bass * 3);
    this.chladniM = 3 + Math.floor((1 - this.centroid) * 5 + this.high * 4);
    if (this.chladniN === this.chladniM) this.chladniM++;

    const tL = binsOrData?.timeL || binsOrData?.waveMain;
    const tR = binsOrData?.timeR;
    if (stats.active && tL && tL.length >= 64) {
      let lr = 0, ll = 0, rr = 0;
      for (let i = 0; i < 64; i++) {
        const idx = Math.floor((i / 64) * tL.length);
        const l = tL[idx] * 2.15;
        const r = tR && tR.length ? tR[idx] * 2.15 : l * 0.88;
        this.gonioHead = (this.gonioHead + 1) % this.gonioLen;
        this.gonioL[this.gonioHead] = l;
        this.gonioR[this.gonioHead] = r;
        lr += l * r; ll += l * l; rr += r * r;
      }
      this.correlation += (((ll + rr) > 1e-6 ? lr / Math.sqrt(ll * rr + 1e-6) : 1.0) - this.correlation) * Math.min(1, dt * 14);
      const curL = Math.min(1, Math.sqrt(ll / 64) * 1.15);
      const curR = Math.min(1, Math.sqrt(rr / 64) * 1.15);
      this.rmsL += (curL - this.rmsL) * Math.min(1, dt * 18);
      this.rmsR += (curR - this.rmsR) * Math.min(1, dt * 18);
    } else {
      for (let s = 0; s < 10; s++) {
        this.gonioHead = (this.gonioHead + 1) % this.gonioLen;
        const ph = this.time * 11 + s * 0.31;
        const ampL = stats.active ? 0.25 + this.bass * 0.72 : 0.14;
        const ampR = stats.active ? 0.25 + this.mid * 0.72 : 0.14;
        this.gonioL[this.gonioHead] = Math.sin(ph) * ampL + Math.sin(ph * 2.3) * ampL * 0.22;
        this.gonioR[this.gonioHead] = Math.sin(ph + 0.55 + this.high * 0.8) * ampR + Math.cos(ph * 1.7) * ampR * 0.22;
      }
      const targetL = stats.active ? Math.min(1, this.energy * 1.2) : 0.18;
      const targetR = stats.active ? Math.min(1, (this.mid * 0.65 + this.high * 0.55) * 1.2) : 0.16;
      this.rmsL += (targetL - this.rmsL) * Math.min(1, dt * 12);
      this.rmsR += (targetR - this.rmsR) * Math.min(1, dt * 12);
    }
    this.peakL = Math.max(this.rmsL, this.peakL - dt * 0.28);
    this.peakR = Math.max(this.rmsR, this.peakR - dt * 0.28);

    for (let i = 0; i < this.shockCount; i++) {
      this.shockR[i] = (this.shockR[i] + dt * (0.22 + this.energy * 0.56)) % 1;
      if (this.shockR[i] < 0.06) {
        this.shockA[i] = Math.max(0.32, this.bass * 0.9 + this.mid * 0.45);
        this.shockHue[i] = this.centroid;
      } else {
        this.shockA[i] *= Math.exp(-dt * 1.65);
      }
    }

    for (let i = 0; i < 96; i++) {
      const b = this.bands[Math.min(31, Math.floor((1 - i / 95) * 32))];
      this.cochleaEnv[i] += (b - this.cochleaEnv[i]) * Math.min(1, dt * 20);
    }
  }

  _drawBenchChrome(ctx, w, h, accent, title, subtitle, readout) {
    // Deep optical bench surface with subtle architectural vignette & corner hex fasteners
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.48, 24, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    bg.addColorStop(0, '#0e1420');
    bg.addColorStop(0.55, '#070a11');
    bg.addColorStop(1, '#020306');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Fine optical table breadboard M6 tapped-hole grid (subtle laboratory bench realism)
    ctx.fillStyle = 'rgba(148, 163, 184, 0.065)';
    const gridStep = Math.max(28, Math.round(Math.min(w, h) * 0.048));
    for (let x = gridStep * 0.5; x < w; x += gridStep) {
      for (let y = gridStep * 0.5; y < h; y += gridStep) {
        ctx.fillRect(x - 1, y - 1, 2, 2);
      }
    }

    // Precision instrument bezel border
    const pad = 16;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(pad, pad, w - pad * 2, h - pad * 2, 12);
    ctx.stroke();

    // Corner machined hex screws
    for (const [sx, sy] of [[pad + 12, pad + 12], [w - pad - 12, pad + 12], [pad + 12, h - pad - 12], [w - pad - 12, h - pad - 12]]) {
      const sg = ctx.createRadialGradient(sx - 1.5, sy - 1.5, 0.5, sx, sy, 5);
      sg.addColorStop(0, '#cbd5e1');
      sg.addColorStop(0.6, '#475569');
      sg.addColorStop(1, '#0f172a');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.arc(sx, sy, 4.2, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.75)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(sx - 2.2, sy); ctx.lineTo(sx + 2.2, sy); ctx.stroke();
    }

    // Clean top-left lab nomenclature + top-right live telemetry readout
    ctx.textAlign = 'left';
    ctx.font = `700 10.5px ${MONO}`;
    ctx.fillStyle = accent;
    ctx.fillText(title, pad + 26, pad + 21);
    ctx.font = `500 9.5px ${MONO}`;
    ctx.fillStyle = 'rgba(148, 163, 184, 0.76)';
    ctx.fillText(subtitle, pad + 26, pad + 35);

    ctx.textAlign = 'right';
    ctx.font = `600 10px ${MONO}`;
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(readout, w - pad - 26, pad + 21);
  }

  _drawMiniSpectrumBar(ctx, x, y, width, height, color) {
    ctx.save();
    ctx.fillStyle = 'rgba(2, 6, 14, 0.72)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(x, y, width, height, 6); ctx.fill(); ctx.stroke();

    const innerW = width - 16;
    const innerH = height - 14;
    const bw = innerW / 32;
    for (let i = 0; i < 32; i++) {
      const v = this.bands[i];
      const bh = Math.max(2, v * innerH);
      const bx = x + 8 + i * bw;
      const by = y + height - 7 - bh;
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.35 + v * 0.65;
      ctx.fillRect(bx + 1, by, Math.max(1.5, bw - 2), bh);
      // Peak cap
      const pkY = y + height - 7 - Math.max(2, this.peaks[i] * innerH);
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(bx + 1, pkY - 1, Math.max(1.5, bw - 2), 1.4);
    }
    ctx.restore();
  }

  render(ctx, w, h, mode, binsOrData, dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.time += safeDt;
    this._updateAudio(binsOrData, safeDt);

    const cx = w * 0.5, cy = h * 0.51, R = Math.min(w * 0.38, h * 0.385);

    if (mode === 'phys-chladni-plate') {
      this._drawChladniPlate(ctx, w, h, cx, cy, R);
    } else if (mode === 'phys-ferrofluid-magnet') {
      this._drawFerrofluid(ctx, w, h, cx, cy, R);
    } else if (mode === 'phys-cymatics-water') {
      this._drawCymaticsWater(ctx, w, h, cx, cy, R);
    } else if (mode === 'phys-schlieren-optics') {
      this._drawSchlieren(ctx, w, h, cx, cy, R);
    } else if (mode === 'phys-vectorscope-goniometer') {
      this._drawVectorscope(ctx, w, h, cx, cy, R);
    } else {
      this._drawBarkCochlea(ctx, w, h, cx, cy, R);
    }
  }

  /* -------------------------------------------------------------------------
     1. CHLADNI ACOUSTIC EIGENMODE RESONANCE BENCH
     ------------------------------------------------------------------------- */
  _drawChladniPlate(ctx, w, h, cx, cy, R) {
    const n = this.chladniN, m = this.chladniM, PI = Math.PI;
    const estHz = Math.round(140 + this.centroid * 1680);
    this._drawBenchChrome(
      ctx, w, h, '#fde68a',
      'CHLADNI ACOUSTIC RESONANCE BENCH',
      `ERNST CHLADNI · STANDING-WAVE EIGENMODE (n=${n}, m=${m})`,
      `DRIVER ${estHz} Hz · EXCITATION ${Math.round(this.energy * 100)}%`
    );

    // Subtle cast drop shadow beneath the suspended steel resonance plate
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
    ctx.beginPath(); ctx.roundRect(cx - R - 4, cy - R + 10, R * 2 + 12, R * 2 + 8, 8); ctx.fill();

    // Machined brushed-brass outer frame + chamfered dark anodized spring-steel plate
    const brassFrame = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    brassFrame.addColorStop(0, '#fef08a');
    brassFrame.addColorStop(0.32, '#ca8a04');
    brassFrame.addColorStop(0.68, '#713f12');
    brassFrame.addColorStop(1, '#eab308');
    ctx.fillStyle = brassFrame;
    ctx.beginPath(); ctx.roundRect(cx - R - 7, cy - R - 7, R * 2 + 14, R * 2 + 14, 7); ctx.fill();

    const plateG = ctx.createRadialGradient(cx - R * 0.25, cy - R * 0.25, R * 0.08, cx, cy, R * 1.45);
    plateG.addColorStop(0, '#1e2128');
    plateG.addColorStop(0.55, '#101218');
    plateG.addColorStop(1, '#08090d');
    ctx.fillStyle = plateG;
    ctx.beginPath(); ctx.roundRect(cx - R, cy - R, R * 2, R * 2, 3); ctx.fill();

    // Clip interior for eigenmode heatmap + silica sand physics
    ctx.beginPath(); ctx.roundRect(cx - R, cy - R, R * 2, R * 2, 3); ctx.clip();

    // Subtle acoustic anti-node heat luminance field (shows nodal lines cleanly underneath sand)
    const cells = 34;
    const cellW = (R * 2) / cells;
    for (let iy = 0; iy < cells; iy++) {
      const ny = ((iy + 0.5) / cells) * 2 - 1;
      for (let ix = 0; ix < cells; ix++) {
        const nx = ((ix + 0.5) / cells) * 2 - 1;
        const val = Math.cos(n * PI * nx) * Math.cos(m * PI * ny) - Math.cos(m * PI * nx) * Math.cos(n * PI * ny);
        const nodal = Math.exp(-Math.abs(val) * 6.5);
        if (nodal > 0.28) {
          ctx.fillStyle = `rgba(251, 191, 36, ${(nodal * (0.07 + this.energy * 0.14)).toFixed(3)})`;
          ctx.fillRect(cx - R + ix * cellW, cy - R + iy * cellW, cellW + 0.6, cellW + 0.6);
        }
      }
    }

    // Fine calibrated millimeter etchings along plate edge
    ctx.strokeStyle = 'rgba(253, 230, 138, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let t = -8; t <= 8; t++) {
      const off = (t / 8) * R * 0.92;
      const tick = t % 2 === 0 ? 7 : 4;
      ctx.moveTo(cx + off, cy - R); ctx.lineTo(cx + off, cy - R + tick);
      ctx.moveTo(cx + off, cy + R); ctx.lineTo(cx + off, cy + R - tick);
      ctx.moveTo(cx - R, cy + off); ctx.lineTo(cx - R + tick, cy + off);
      ctx.moveTo(cx + R, cy + off); ctx.lineTo(cx + R - tick, cy + off);
    }
    ctx.stroke();

    // 2,400 physically settling quartz silica grains migrating along the Chladni gradient
    for (let i = 0; i < this.grainCount; i++) {
      let x = this.gx[i], y = this.gy[i];
      const f = Math.cos(n * PI * x) * Math.cos(m * PI * y) - Math.cos(m * PI * x) * Math.cos(n * PI * y);
      const dfx = -n * PI * Math.sin(n * PI * x) * Math.cos(m * PI * y) + m * PI * Math.sin(m * PI * x) * Math.cos(n * PI * y);
      const dfy = -m * PI * Math.cos(n * PI * x) * Math.sin(m * PI * y) + n * PI * Math.cos(m * PI * x) * Math.sin(n * PI * y);
      const gradScale = 0.0022 + this.energy * 0.0045;
      const vib = (0.006 + this.energy * 0.045) * Math.abs(f);
      x += Math.sin(i * 1.7 + this.time * 26) * vib - Math.sign(f) * dfx * gradScale;
      y += Math.cos(i * 2.3 + this.time * 23) * vib - Math.sign(f) * dfy * gradScale;
      if (x > 0.96 || x < -0.96) x *= -0.82;
      if (y > 0.96 || y < -0.96) y *= -0.82;
      this.gx[i] = x; this.gy[i] = y;

      const settled = Math.max(0, 1 - Math.abs(f) * 1.3);
      ctx.fillStyle = settled > 0.65 ? '#fef9c3' : (settled > 0.3 ? '#fde047' : 'rgba(217, 119, 6, 0.72)');
      const sz = this.gs[i];
      ctx.fillRect(cx + x * R * 0.94, cy + y * R * 0.94, sz, sz);
    }

    // Center turned-brass acoustic transducer hex stud with collar reflection
    const collarG = ctx.createRadialGradient(cx, cy, 4, cx, cy, 22);
    collarG.addColorStop(0, 'rgba(250, 204, 21, 0.35)');
    collarG.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = collarG;
    ctx.beginPath(); ctx.arc(cx, cy, 22, 0, Math.PI * 2); ctx.fill();

    const boltG = ctx.createRadialGradient(cx - 4, cy - 4, 1, cx, cy, 13);
    boltG.addColorStop(0, '#fef9c3');
    boltG.addColorStop(0.5, '#ca8a04');
    boltG.addColorStop(1, '#422006');
    ctx.fillStyle = boltG;
    ctx.beginPath(); ctx.arc(cx, cy, 11.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const hx = cx + Math.cos(a) * 6.5, hy = cy + Math.sin(a) * 6.5;
      if (k === 0) ctx.moveTo(hx, hy); else ctx.lineTo(hx, hy);
    }
    ctx.closePath(); ctx.stroke();
    ctx.restore();

    // Compact bottom-right excitation harmonic spectrum readout
    if (w > 640) {
      this._drawMiniSpectrumBar(ctx, w - 214, h - 74, 184, 44, '#fbbf24');
    }
  }

  /* -------------------------------------------------------------------------
     2. NEODYMIUM FERROFLUID ROSENSWEIG INSTABILITY DISH
     ------------------------------------------------------------------------- */
  _drawFerrofluid(ctx, w, h, cx, cy, R) {
    const fluxT = (0.38 + this.bass * 1.18).toFixed(2);
    this._drawBenchChrome(
      ctx, w, h, '#e2e8f0',
      'FERROFLUID ROSENSWEIG INSTABILITY CELL',
      'COLLOIDAL MAGNETITE SUSPENSION · SUPERCONDUCTING HELMHOLTZ COIL',
      `FLUX ${fluxT} T · SUSCEPTIBILITY χ=${(2.4 + this.energy * 3.1).toFixed(1)}`
    );

    // Subtle radial magnetic field lines emanating across the optical bench
    ctx.save();
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2 + this.time * 0.08;
      const b = this.bands[k % 32];
      const len = R * (1.16 + b * 0.34);
      const lg = ctx.createLinearGradient(cx + Math.cos(a) * R * 1.05, cy + Math.sin(a) * R * 1.05, cx + Math.cos(a) * len, cy + Math.sin(a) * len);
      lg.addColorStop(0, `rgba(148, 163, 184, ${(0.22 + b * 0.45).toFixed(2)})`);
      lg.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.strokeStyle = lg;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * R * 1.04, cy + Math.sin(a) * R * 1.04);
      ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
      ctx.stroke();
    }

    // Outer anodized Helmholtz coil copper-wound ring & machined titanium dish bezel
    const copperG = ctx.createRadialGradient(cx, cy, R * 1.02, cx, cy, R * 1.17);
    copperG.addColorStop(0, '#78350f');
    copperG.addColorStop(0.42, '#d97706');
    copperG.addColorStop(0.75, '#92400e');
    copperG.addColorStop(1, '#1c1917');
    ctx.fillStyle = copperG;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.15, 0, Math.PI * 2); ctx.fill();

    // Brushed CNC stainless lab petri bezel
    const dishG = ctx.createRadialGradient(cx - R * 0.28, cy - R * 0.28, R * 0.12, cx, cy, R * 1.08);
    dishG.addColorStop(0, '#f8fafc');
    dishG.addColorStop(0.55, '#64748b');
    dishG.addColorStop(0.88, '#1e293b');
    dishG.addColorStop(1, '#94a3b8');
    ctx.fillStyle = dishG;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.06, 0, Math.PI * 2); ctx.fill();

    // Deep glossy optical carrier fluid basin
    const poolG = ctx.createRadialGradient(cx - R * 0.16, cy - R * 0.18, R * 0.04, cx, cy, R * 0.96);
    poolG.addColorStop(0, '#273549');
    poolG.addColorStop(0.48, '#0b1019');
    poolG.addColorStop(1, '#020408');
    ctx.fillStyle = poolG;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.96, 0, Math.PI * 2); ctx.fill();

    ctx.beginPath(); ctx.arc(cx, cy, R * 0.955, 0, Math.PI * 2); ctx.clip();

    // 7 concentric sculpted liquid-obsidian Rosensweig crowns with dual studio softbox reflections
    for (let ring = 6; ring >= 0; ring--) {
      const baseR = R * (0.12 + ring * 0.115);
      const spikes = 7 + ring * 3;
      const dir = ring % 2 === 0 ? 1 : -1;
      const rot = this.time * (0.65 - ring * 0.06) * dir;

      ctx.beginPath();
      const steps = 144;
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const b = this.bands[(Math.floor((i / steps) * 32) + ring * 4) % 32];
        const lobe = Math.pow(Math.max(0, 0.5 + 0.5 * Math.sin(a * spikes + rot)), 2.6);
        const spk = lobe * (12 + b * 48 + this.bass * 18);
        const px = cx + Math.cos(a) * (baseR + spk);
        const py = cy + Math.sin(a) * (baseR + spk);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();

      // Liquid-chrome obsidian shading with cyan-amber rim reflection
      const fg = ctx.createRadialGradient(cx - R * 0.24, cy - R * 0.24, baseR * 0.08, cx, cy, baseR + 48);
      fg.addColorStop(0, '#94a3b8');
      fg.addColorStop(0.22, '#334155');
      fg.addColorStop(0.58, '#070a10');
      fg.addColorStop(0.84, '#1e293b');
      fg.addColorStop(1, '#e2e8f0');
      ctx.fillStyle = fg;
      ctx.fill();

      // Specular crown ridge highlight
      ctx.strokeStyle = ring === 0
        ? '#ffffff'
        : (ring % 2 === 0 ? `rgba(226, 232, 240, ${(0.72 - ring * 0.08).toFixed(2)})` : `rgba(125, 211, 252, ${(0.52 - ring * 0.06).toFixed(2)})`);
      ctx.lineWidth = ring === 0 ? 2.4 : 1.35;
      ctx.stroke();

      // Pinpoint studio softbox specular glint on every spike apex
      if (ring <= 4) {
        for (let s = 0; s < spikes; s++) {
          const sa = ((s + 0.25) / spikes) * Math.PI * 2 - rot / spikes;
          const sb = this.bands[(s * 3 + ring * 5) % 32];
          if (sb < 0.14) continue;
          const sr = baseR + (10 + sb * 44 + this.bass * 15);
          const gx = cx + Math.cos(sa) * sr;
          const gy = cy + Math.sin(sa) * sr;
          ctx.fillStyle = `rgba(248, 250, 252, ${(0.35 + sb * 0.65).toFixed(2)})`;
          ctx.beginPath(); ctx.arc(gx, gy, 1.4 + sb * 2.2, 0, Math.PI * 2); ctx.fill();
        }
      }
    }

    // Curved overhead studio softbox glass reflection across the meniscus
    const softbox = ctx.createLinearGradient(cx - R * 0.65, cy - R * 0.85, cx + R * 0.2, cy - R * 0.1);
    softbox.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
    softbox.addColorStop(0.45, 'rgba(255, 255, 255, 0.03)');
    softbox.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = softbox;
    ctx.beginPath(); ctx.ellipse(cx - R * 0.25, cy - R * 0.45, R * 0.52, R * 0.22, -0.42, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    if (w > 640) {
      this._drawMiniSpectrumBar(ctx, w - 214, h - 74, 184, 44, '#94a3b8');
    }
  }

  /* -------------------------------------------------------------------------
     3. OPTICAL BACKLIT CYMASCOPE FARADAY STANDING-WAVE DISH
     ------------------------------------------------------------------------- */
  _drawCymaticsWater(ctx, w, h, cx, cy, R) {
    const sym = 6 + Math.floor(this.centroid * 6) * 2;
    this._drawBenchChrome(
      ctx, w, h, '#7dd3fc',
      'OPTICAL CYMASCOPE · FARADAY WAVE INTERFEROMETER',
      `COLLIMATED RING-LIGHT · BESSEL J_${sym}(kr) SURFACE CAVITATION`,
      `SYMMETRY ${sym}-FOLD · PHASE ${Math.round((this.time * 90) % 360)}°`
    );

    ctx.save();
    // Outer ring-light LED halo cast onto the optical bench
    const halo = ctx.createRadialGradient(cx, cy, R * 0.92, cx, cy, R * 1.24);
    halo.addColorStop(0, `rgba(56, 189, 248, ${(0.22 + this.bass * 0.26).toFixed(2)})`);
    halo.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.24, 0, Math.PI * 2); ctx.fill();

    // Precision machined dark-titanium optical housing with degree reticle
    const rimG = ctx.createRadialGradient(cx - R * 0.2, cy - R * 0.2, R * 0.85, cx, cy, R * 1.11);
    rimG.addColorStop(0, '#0f172a');
    rimG.addColorStop(0.65, '#475569');
    rimG.addColorStop(0.88, '#1e293b');
    rimG.addColorStop(1, '#020617');
    ctx.fillStyle = rimG;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.09, 0, Math.PI * 2); ctx.fill();

    // Degree markings around the optical bezel
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.35)';
    ctx.lineWidth = 1;
    for (let deg = 0; deg < 360; deg += 15) {
      const a = (deg * Math.PI) / 180;
      const major = deg % 45 === 0;
      const r0 = R * 1.01, r1 = R * (major ? 1.075 : 1.045);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }

    // Deep sapphire backlit water cuvette
    const waterG = ctx.createRadialGradient(cx, cy, 4, cx, cy, R);
    waterG.addColorStop(0, '#0e4f7a');
    waterG.addColorStop(0.45, '#072a49');
    waterG.addColorStop(0.85, '#03152a');
    waterG.addColorStop(1, '#010812');
    ctx.fillStyle = waterG;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();

    ctx.beginPath(); ctx.arc(cx, cy, R * 0.99, 0, Math.PI * 2); ctx.clip();

    // Radiant inner caustic interference web (spoke rays + counter-rotating Bessel rings)
    ctx.globalCompositeOperation = 'lighter';
    for (let s = 0; s < sym; s++) {
      const a = (s / sym) * Math.PI * 2 + this.time * 0.14;
      const b = this.bands[(s * 2) % 32];
      const grad = ctx.createLinearGradient(cx, cy, cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      grad.addColorStop(0, `rgba(186, 230, 253, ${(0.18 + b * 0.35).toFixed(2)})`);
      grad.addColorStop(0.65, `rgba(56, 189, 248, ${(0.08 + b * 0.22).toFixed(2)})`);
      grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.5 + b * 3;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); ctx.stroke();
    }

    // 16 dual-pass glowing Faraday standing-wave caustic contours
    for (let r = 1; r <= 16; r++) {
      const frac = r / 16.5;
      const b = this.bands[(r * 2) % 32];
      const baseR = R * frac;
      const phaseShift = (r % 2 === 0 ? 0 : Math.PI / sym) + this.time * (r % 2 === 0 ? 0.28 : -0.22);

      ctx.beginPath();
      for (let i = 0; i <= 128; i++) {
        const a = (i / 128) * Math.PI * 2;
        const faraday = Math.cos(a * sym + phaseShift) * (3 + b * 15) * (0.45 + frac * 0.7);
        const harmonic = Math.cos(a * sym * 2 - phaseShift * 1.5) * (1.2 + this.high * 5.5);
        const ripple = Math.sin(this.time * 4.5 - r * 0.65) * (1.5 + this.bass * 6.5);
        const rad = baseR + faraday + harmonic + ripple;
        const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();

      // Soft outer water caustic bloom
      ctx.strokeStyle = `rgba(14, 165, 233, ${(0.10 + b * 0.24).toFixed(2)})`;
      ctx.lineWidth = 4.2 + b * 4.0;
      ctx.stroke();

      // Razor-sharp bright specular meniscus crest
      ctx.strokeStyle = r % 2 === 0
        ? `rgba(224, 242, 254, ${(0.34 + b * 0.64).toFixed(2)})`
        : `rgba(56, 189, 248, ${(0.28 + b * 0.62).toFixed(2)})`;
      ctx.lineWidth = 1.15 + b * 1.6;
      ctx.stroke();
    }

    // Luminous central cymatic focal antinode
    const coreG = ctx.createRadialGradient(cx, cy, 1, cx, cy, R * 0.22);
    coreG.addColorStop(0, `rgba(240, 249, 255, ${(0.55 + this.bass * 0.45).toFixed(2)})`);
    coreG.addColorStop(0.45, `rgba(56, 189, 248, ${(0.25 + this.energy * 0.35).toFixed(2)})`);
    coreG.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = coreG;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.22, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    if (w > 640) {
      this._drawMiniSpectrumBar(ctx, w - 214, h - 74, 184, 44, '#38bdf8');
    }
  }

  /* -------------------------------------------------------------------------
     4. Z-TYPE PARABOLIC MIRROR SCHLIEREN DENSITY-GRADIENT OPTICS
     ------------------------------------------------------------------------- */
  _drawSchlieren(ctx, w, h, cx, cy, R) {
    const mach = (0.85 + this.energy * 1.45).toFixed(2);
    const deltaRho = (this.energy * 1.85).toFixed(2);
    this._drawBenchChrome(
      ctx, w, h, '#e2e8f0',
      'Z-TYPE PARABOLIC MIRROR SCHLIEREN OPTICS',
      'RAINBOW KNIFE-EDGE REFRACTIVE GRADIENT ∂n/∂x · AERODYNAMIC ACOUSTIC FIELD',
      `MACH ${mach} · Δρ ${deltaRho} kg/m³`
    );

    ctx.save();
    // Heavy cast-aluminum parabolic mirror gimbal ring with micrometer adjustment knobs
    const mountG = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.86, cx, cy, R * 1.14);
    mountG.addColorStop(0, '#94a3b8');
    mountG.addColorStop(0.45, '#334155');
    mountG.addColorStop(0.85, '#0f172a');
    mountG.addColorStop(1, '#475569');
    ctx.fillStyle = mountG;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.11, 0, Math.PI * 2); ctx.fill();

    // Top/right brass micrometer vernier adjusters on the gimbal
    for (const ang of [-Math.PI * 0.25, Math.PI * 0.75]) {
      const mx = cx + Math.cos(ang) * R * 1.12;
      const my = cy + Math.sin(ang) * R * 1.12;
      ctx.fillStyle = '#d97706';
      ctx.beginPath(); ctx.arc(mx, my, 8, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fef3c7'; ctx.lineWidth = 1.2; ctx.stroke();
    }

    // Clip to aluminized parabolic optical mirror aperture
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.02, 0, Math.PI * 2); ctx.clip();

    // Rainbow-filter Schlieren optical background (authentic Settles color-schlieren amber/cobalt gradient)
    const mirG = ctx.createLinearGradient(cx - R, cy - R * 0.4, cx + R, cy + R * 0.4);
    mirG.addColorStop(0, '#0f2942');
    mirG.addColorStop(0.28, '#1e4e6e');
    mirG.addColorStop(0.50, '#7c8ea0');
    mirG.addColorStop(0.74, '#b88446');
    mirG.addColorStop(1, '#451a03');
    ctx.fillStyle = mirG;
    ctx.fillRect(cx - R * 1.05, cy - R * 1.05, R * 2.1, R * 2.1);

    // Subtle acoustic turbulence plumes streaming right from the supersonic transducer nozzle
    for (let p = 0; p < 16; p++) {
      const b = this.bands[(p * 2) % 32];
      const px0 = cx + 10 + p * (R * 0.062);
      const spread = 12 + p * (5.5 + this.bass * 4.5);
      const wobble = Math.sin(this.time * 7.5 - p * 0.7) * (4 + b * 14);
      const pg = ctx.createRadialGradient(px0, cy + wobble, 2, px0, cy + wobble, spread);
      pg.addColorStop(0, `rgba(254, 240, 138, ${(0.14 + b * 0.28).toFixed(2)})`);
      pg.addColorStop(0.55, `rgba(56, 189, 248, ${(0.08 + b * 0.16).toFixed(2)})`);
      pg.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.arc(px0, cy + wobble, spread, 0, Math.PI * 2); ctx.fill();
    }

    // Expanding spherical Mach acoustic compression (warm bright) & rarefaction (deep cobalt-black) knife-edge fringes
    for (let i = 0; i < this.shockCount; i++) {
      const rad = this.shockR[i] * R * 1.18;
      const a = Math.min(1, 0.16 + this.shockA[i] * 0.78);
      const b = this.bands[i % 32];

      // Warm leading compression bow shock (positive ∂n/∂x)
      ctx.strokeStyle = `rgba(255, 247, 214, ${(a * 0.92).toFixed(2)})`;
      ctx.lineWidth = 2.4 + b * 4.2;
      ctx.beginPath(); ctx.arc(cx, cy, rad, -Math.PI * 0.68, Math.PI * 0.42); ctx.stroke();

      // Secondary amber chromatic dispersion fringe
      ctx.strokeStyle = `rgba(245, 158, 11, ${(a * 0.46).toFixed(2)})`;
      ctx.lineWidth = 4.6 + b * 3.8;
      ctx.beginPath(); ctx.arc(cx, cy, rad + 2.5, -Math.PI * 0.62, Math.PI * 0.36); ctx.stroke();

      // Dark cobalt trailing rarefaction trough (negative ∂n/∂x)
      ctx.strokeStyle = `rgba(6, 16, 32, ${(a * 0.88).toFixed(2)})`;
      ctx.lineWidth = 2.4 + b * 3.8;
      ctx.beginPath(); ctx.arc(cx, cy, Math.max(2, rad - 4), Math.PI * 0.32, Math.PI * 1.48); ctx.stroke();
    }

    // Supersonic oblique Mach shock-cone rays from nozzle tip
    const machAngle = Math.max(0.32, Math.min(1.15, 1.02 - this.energy * 0.48));
    ctx.strokeStyle = `rgba(254, 249, 195, ${(0.35 + this.high * 0.55).toFixed(2)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(machAngle) * R * 1.1, cy - Math.sin(machAngle) * R * 1.1);
    ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(machAngle) * R * 1.1, cy + Math.sin(machAngle) * R * 1.1);
    ctx.stroke();

    // Precision optical crosshair reticle & concentric millimeter scale
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.20)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
    ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
    ctx.stroke();

    // Machined ultrasonic Schlieren emitter probe entering from left
    ctx.fillStyle = '#090d16';
    ctx.fillRect(cx - R * 1.05, cy - 8, R * 1.05 - 6, 16);
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy - 8); ctx.lineTo(cx + 8, cy - 3); ctx.lineTo(cx + 8, cy + 3); ctx.lineTo(cx - 8, cy + 8);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1.2; ctx.stroke();

    // Subtle spherical optical lens vignette
    const vig = ctx.createRadialGradient(cx, cy, R * 0.65, cx, cy, R * 1.03);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(2,6,23,0.52)');
    ctx.fillStyle = vig;
    ctx.fillRect(cx - R * 1.05, cy - R * 1.05, R * 2.1, R * 2.1);
    ctx.restore();

    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.02, 0, Math.PI * 2); ctx.stroke();

    if (w > 640) {
      this._drawMiniSpectrumBar(ctx, w - 214, h - 74, 184, 44, '#f59e0b');
    }
  }

  /* -------------------------------------------------------------------------
     5. RTW BROADCAST MASTERING GONIOMETER & PHASE CORRELATOR
     ------------------------------------------------------------------------- */
  _drawVectorscope(ctx, w, h, cx, cy, R) {
    const corrStr = `${this.correlation >= 0 ? '+' : ''}${this.correlation.toFixed(2)}`;
    const widthPct = Math.round(Math.max(0, Math.min(200, (1 - this.correlation) * 100)));
    this._drawBenchChrome(
      ctx, w, h, '#38bdf8',
      'RTW TM9 · MASTERING GONIOMETER & PHASE CORRELATOR',
      'ITU-R BS.1770 STEREO FIELD VECTOR · M/S LISSAJOUS PERSISTENCE CRT',
      `CORR ${corrStr} · WIDTH ${widthPct}%`
    );

    const scopeY = cy - 12;
    const scR = R * 0.90;

    // Recessed matte-black broadcast instrument panel housing
    const rackW = Math.min(w - 56, scR * 3.15);
    const rackH = Math.min(h - 92, scR * 2.38);
    const rx = cx - rackW * 0.5, ry = scopeY - rackH * 0.48;
    const panelG = ctx.createLinearGradient(rx, ry, rx, ry + rackH);
    panelG.addColorStop(0, '#141923');
    panelG.addColorStop(0.5, '#0b0f17');
    panelG.addColorStop(1, '#070a10');
    ctx.fillStyle = panelG;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(rx, ry, rackW, rackH, 12); ctx.fill(); ctx.stroke();

    // Recessed circular CRT phosphor viewport
    const crtG = ctx.createRadialGradient(cx, scopeY, 8, cx, scopeY, scR);
    crtG.addColorStop(0, '#071726');
    crtG.addColorStop(0.75, '#030b14');
    crtG.addColorStop(1, '#010409');
    ctx.fillStyle = crtG;
    ctx.beginPath(); ctx.arc(cx, scopeY, scR, 0, Math.PI * 2); ctx.fill();

    // Calibrated RTW Stereo Reticle (concentric dB rings, L/R ±45°, M/S axes)
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.20)';
    ctx.lineWidth = 1;
    for (const frac of [0.25, 0.5, 0.75, 1.0]) {
      ctx.beginPath(); ctx.arc(cx, scopeY, scR * frac, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - scR, scopeY); ctx.lineTo(cx + scR, scopeY);
    ctx.moveTo(cx, scopeY - scR); ctx.lineTo(cx, scopeY + scR);
    const d = scR * 0.707;
    ctx.moveTo(cx - d, scopeY - d); ctx.lineTo(cx + d, scopeY + d);
    ctx.moveTo(cx + d, scopeY - d); ctx.lineTo(cx - d, scopeY + d);
    ctx.stroke();

    // Degree tick ring on outer edge
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.32)';
    for (let deg = 0; deg < 360; deg += 15) {
      const a = (deg * Math.PI) / 180;
      const r0 = scR * (deg % 45 === 0 ? 0.91 : 0.95);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, scopeY + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * scR, scopeY + Math.sin(a) * scR);
      ctx.stroke();
    }

    ctx.font = `700 9.5px ${MONO}`; ctx.fillStyle = '#7dd3fc'; ctx.textAlign = 'center';
    ctx.fillText('+M (MONO)', cx, scopeY - scR - 7);
    ctx.fillText('L', cx - d - 12, scopeY - d - 4);
    ctx.fillText('R', cx + d + 12, scopeY - d - 4);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
    ctx.fillText('-S', cx - scR - 14, scopeY + 3);
    ctx.fillText('+S', cx + scR + 14, scopeY + 3);

    // Multi-pass phosphor persistence Lissajous cloud (clipped cleanly to CRT circle)
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, scopeY, scR - 2, 0, Math.PI * 2); ctx.clip();
    ctx.globalCompositeOperation = 'lighter';

    const drawLissajous = (strokeStyle, lineWidth) => {
      ctx.beginPath();
      for (let i = 0; i < this.gonioLen; i++) {
        const idx = (this.gonioHead + i) % this.gonioLen;
        const l = this.gonioL[idx], r = this.gonioR[idx];
        const px = cx + (r - l) * scR * 0.48;
        const py = scopeY - (l + r) * scR * 0.48;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    };
    drawLissajous('rgba(14, 165, 233, 0.14)', 10);
    drawLissajous('rgba(56, 189, 248, 0.34)', 4.2);
    drawLissajous('#e0f2fe', 1.45);

    // Phosphor sample scintillation nodes (newest 48 samples brighter)
    for (let i = this.gonioLen - 48; i < this.gonioLen; i++) {
      const idx = (this.gonioHead + i) % this.gonioLen;
      const l = this.gonioL[idx], r = this.gonioR[idx];
      const px = cx + (r - l) * scR * 0.48;
      const py = scopeY - (l + r) * scR * 0.48;
      const age = (i - (this.gonioLen - 48)) / 48;
      ctx.fillStyle = `rgba(186, 230, 253, ${(age * 0.85).toFixed(2)})`;
      ctx.fillRect(px - 1, py - 1, 2.2, 2.2);
    }
    ctx.restore();

    // Outer metallic scope bezel ring
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, scopeY, scR, 0, Math.PI * 2); ctx.stroke();

    // Dual flanking broadcast PPM bargraph meters (L & R channels) when width allows
    if (rackW > scR * 2.55) {
      const drawMeter = (mx, label, val, peak) => {
        const mh = scR * 1.72;
        const my = scopeY - mh * 0.5;
        const mw = 18;
        ctx.fillStyle = '#02060d';
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.roundRect(mx, my, mw, mh, 4); ctx.fill(); ctx.stroke();

        const segs = 28;
        const segH = (mh - 8) / segs;
        for (let s = 0; s < segs; s++) {
          const frac = s / (segs - 1);
          const lit = frac <= val;
          const isPeak = Math.abs(frac - peak) < (1 / segs);
          let col = frac > 0.86 ? '#ef4444' : (frac > 0.68 ? '#f59e0b' : '#22c55e');
          ctx.fillStyle = lit || isPeak ? col : 'rgba(51, 65, 85, 0.25)';
          const sy = my + mh - 4 - (s + 1) * segH;
          ctx.fillRect(mx + 3, sy + 1, mw - 6, Math.max(1.5, segH - 2));
        }
        ctx.font = `700 9.5px ${MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center';
        ctx.fillText(label, mx + mw * 0.5, my + mh + 15);
      };
      drawMeter(rx + 24, 'CH L', this.rmsL, this.peakL);
      drawMeter(rx + rackW - 42, 'CH R', this.rmsR, this.peakR);
    }

    // Bottom Calibrated Phase Correlation Bar (-1 .. 0 .. +1)
    const barW = Math.min(360, rackW * 0.62), bx = cx - barW * 0.5, by = ry + rackH - 28;
    ctx.fillStyle = '#02060d';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect(bx, by, barW, 14, 7); ctx.fill(); ctx.stroke();

    const normC = (Math.max(-1, Math.min(1, this.correlation)) + 1) * 0.5;
    const fillX = Math.min(cx, bx + normC * barW);
    const fillW = Math.abs((normC - 0.5) * barW);
    const barGrad = ctx.createLinearGradient(bx, by, bx + barW, by);
    barGrad.addColorStop(0, '#ef4444');
    barGrad.addColorStop(0.5, '#f59e0b');
    barGrad.addColorStop(1, '#22c55e');
    ctx.fillStyle = barGrad;
    ctx.fillRect(fillX, by + 2.5, fillW, 9);

    // Center 0 tick & live pointer
    ctx.fillStyle = 'rgba(226, 232, 240, 0.5)';
    ctx.fillRect(cx - 0.5, by - 2, 1, 18);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(bx + normC * barW - 2, by - 2, 4, 18);

    ctx.font = `700 9px ${MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'left';
    ctx.fillText('-1', bx - 18, by + 10);
    ctx.textAlign = 'right';
    ctx.fillText('+1', bx + barW + 18, by + 10);
    ctx.textAlign = 'center'; ctx.fillStyle = '#e2e8f0';
    ctx.fillText(`PHASE CORRELATION  ${corrStr}`, cx, by - 6);
  }

  /* -------------------------------------------------------------------------
     6. HUMAN BASILAR MEMBRANE COCHLEA & 24-BARK TRAVELING WAVE
     ------------------------------------------------------------------------- */
  _drawBarkCochlea(ctx, w, h, cx, cy, R) {
    const domBand = Math.round(this.centroid * 23) + 1;
    this._drawBenchChrome(
      ctx, w, h, '#fde68a',
      'HUMAN COCHLEA · BASILAR MEMBRANE TONOTOPIC SPIRAL',
      'VON BÉKÉSY TRAVELING WAVE · 24 BARK CRITICAL BANDS (20 Hz APEX → 16 kHz BASE)',
      `PEAK CRITICAL BAND #${domBand} · GAIN ${(this.energy * 96).toFixed(0)} dB SPL`
    );

    ctx.save();
    // Subtle translucent cochlear bony labyrinth outer glow
    const labG = ctx.createRadialGradient(cx, cy, R * 0.06, cx, cy, R * 1.12);
    labG.addColorStop(0, `rgba(251, 191, 36, ${(0.14 + this.bass * 0.18).toFixed(2)})`);
    labG.addColorStop(0.55, `rgba(14, 165, 233, ${(0.08 + this.mid * 0.14).toFixed(2)})`);
    labG.addColorStop(1, 'rgba(2, 6, 23, 0)');
    ctx.fillStyle = labG;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.12, 0, Math.PI * 2); ctx.fill();

    // Glowing osseous spiral lamina & perilymph channel (dual-pass luminous glass tube)
    const turns = Math.PI * 4.9;
    const baseRot = this.time * 0.11;
    const traceSpiral = (radOffset) => {
      ctx.beginPath();
      for (let i = 0; i <= 160; i++) {
        const u = i / 160;
        const a = u * turns + baseRot;
        const waveDisp = Math.sin(u * 26 - this.time * 7.5) * this.cochleaEnv[Math.min(95, Math.floor(u * 95))] * 9;
        const rad = R * (0.14 + u * 0.80) + radOffset + waveDisp;
        const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
    };

    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.10)'; ctx.lineWidth = 24; traceSpiral(0); ctx.stroke();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)'; ctx.lineWidth = 11; traceSpiral(0); ctx.stroke();
    ctx.strokeStyle = 'rgba(254, 243, 199, 0.35)'; ctx.lineWidth = 2.0; traceSpiral(0); ctx.stroke();

    // Synaptic auditory nerve fibers routing inward to the central modiolus trunk
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 96; i++) {
      const u = i / 95;
      const a = u * turns + baseRot;
      const b = this.cochleaEnv[i];
      const waveDisp = Math.sin(u * 26 - this.time * 7.5) * b * 9;
      const rad = R * (0.14 + u * 0.80) + waveDisp;
      const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
      const ox = cx + Math.cos(a) * (rad + 7 + b * 40), oy = cy + Math.sin(a) * (rad + 7 + b * 40);
      const hue = Math.round(32 + u * 168);
      const col = `hsl(${hue}, 96%, ${Math.round(52 + b * 28)}%)`;

      // Firing action-potential impulse inward along spiral ganglion dendrite
      if (b > 0.24 && i % 3 === 0) {
        ctx.strokeStyle = `hsla(${hue}, 95%, 68%, ${(b * 0.32).toFixed(2)})`;
        ctx.lineWidth = 1.0 + b * 1.4;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(px, py); ctx.stroke();
      }

      // Outer hair-cell stereocilia bundle + luminous synaptic tip
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.5 + b * 2.6;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(ox, oy); ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = 0.25 + b * 0.75;
      ctx.beginPath(); ctx.arc(ox, oy, 1.8 + b * 4.2, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Central Modiolus Auditory Nerve Trunk (CN VIII)
    const coreG = ctx.createRadialGradient(cx, cy, 1, cx, cy, R * 0.14);
    coreG.addColorStop(0, '#fef9c3');
    coreG.addColorStop(0.45, `rgba(245, 158, 11, ${(0.55 + this.bass * 0.45).toFixed(2)})`);
    coreG.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = coreG;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.14, 0, Math.PI * 2); ctx.fill();

    // Tonotopic frequency landmark labels along the spiral (60 Hz apex → 12 kHz base)
    ctx.globalCompositeOperation = 'source-over';
    ctx.font = `700 9px ${MONO}`;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.textAlign = 'center';
    const landmarks = [
      [0.10, '60 Hz'], [0.28, '250 Hz'], [0.48, '1 kHz'],
      [0.68, '3.5 kHz'], [0.85, '8 kHz'], [0.98, '16 kHz'],
    ];
    for (const [u, lbl] of landmarks) {
      const a = u * turns + baseRot;
      const rL = R * (0.14 + u * 0.80) - 18;
      ctx.fillText(lbl, cx + Math.cos(a) * rL, cy + Math.sin(a) * rL);
    }
    ctx.restore();

    if (w > 640) {
      this._drawMiniSpectrumBar(ctx, w - 214, h - 74, 184, 44, '#fbbf24');
    }
  }
}
