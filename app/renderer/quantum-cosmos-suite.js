import { extractLogBands } from './dynamics-tuner.js';

function _hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

export class QuantumCosmosSuite {
  constructor() {
    this.time = 0;
    this.orbitPhase = 0;
    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;

    // Deterministic deep-space starfield (zero per-frame alloc)
    this._starCount = 200;
    this._sx = new Float32Array(this._starCount);
    this._sy = new Float32Array(this._starCount);
    this._sr = new Float32Array(this._starCount);
    this._st = new Float32Array(this._starCount);
    this._sc = new Uint8Array(this._starCount);
    for (let i = 0; i < this._starCount; i++) {
      this._sx[i] = _hash(i * 3.17 + 0.11);
      this._sy[i] = _hash(i * 5.43 + 0.73);
      this._sr[i] = 0.55 + _hash(i * 7.91) * 1.65;
      this._st[i] = _hash(i * 2.13) * Math.PI * 2;
      this._sc[i] = i % 11 === 0 ? 1 : i % 13 === 0 ? 2 : 0;
    }

    // Gargantua hot plasma knots
    this._knotCount = 54;
    this._knotR = new Float32Array(this._knotCount);
    this._knotA = new Float32Array(this._knotCount);
    this._knotW = new Float32Array(this._knotCount);
    this._knotS = new Float32Array(this._knotCount);
    for (let i = 0; i < this._knotCount; i++) {
      const u = _hash(i * 11.3 + 4.1);
      this._knotR[i] = 1.24 + Math.pow(u, 1.3) * 2.45;
      this._knotA[i] = _hash(i * 19.7 + 1.9) * Math.PI * 2;
      this._knotW[i] = 1.65 / Math.pow(this._knotR[i], 1.35);
      this._knotS[i] = 0.7 + _hash(i * 23.1) * 1.4;
    }

    // Bloch sphere 3D state-vector trajectory ring buffer + smooth state angles
    this._blochLen = 96;
    this._blochX = new Float32Array(this._blochLen);
    this._blochY = new Float32Array(this._blochLen);
    this._blochZ = new Float32Array(this._blochLen);
    this._blochHead = 0;
    this._blochInit = false;
    this._blochTheta = Math.PI * 0.5;
    this._blochPhi = 0;

    // Cosmic Web organic void-clustered superclusters & filaments
    this._webNodes = [];
    this._webEdges = [];
    this._webGalaxies = [];
    this._initCosmicWeb();

    // BEC quantized Abrikosov lattice coordinates
    this._becVortices = [];
    const hexRings = 4;
    for (let q = -hexRings; q <= hexRings; q++) {
      for (let r = -hexRings; r <= hexRings; r++) {
        const s = -q - r;
        if (Math.abs(s) > hexRings) continue;
        const hx = q + r * 0.5;
        const hy = r * 0.8660254;
        const dist = Math.hypot(hx, hy);
        if (dist <= hexRings * 0.96) {
          this._becVortices.push({
            hx,
            hy,
            dist,
            phase: _hash((q + 10) * 31 + (r + 10) * 17) * Math.PI * 2,
          });
        }
      }
    }
  }

  _initCosmicWeb() {
    // 5 dramatic dark cosmic void centers so filaments naturally wrap around empty voids
    const voids = [
      { x: 0.27, y: 0.34, r: 0.19 },
      { x: 0.71, y: 0.29, r: 0.18 },
      { x: 0.50, y: 0.62, r: 0.21 },
      { x: 0.18, y: 0.76, r: 0.16 },
      { x: 0.84, y: 0.74, r: 0.17 },
    ];
    const targetNodes = 44;
    let seed = 17;
    while (this._webNodes.length < targetNodes && seed < 900) {
      seed++;
      let x = 0.05 + _hash(seed * 13.7) * 0.90;
      let y = 0.07 + _hash(seed * 29.3) * 0.86;
      const z = 0.25 + _hash(seed * 41.1) * 0.75; // depth 0.25 (far) .. 1.0 (near)
      // Push nodes gently out of cosmic voids to form crisp filamentary walls
      for (const v of voids) {
        const dx = x - v.x;
        const dy = y - v.y;
        const d = Math.hypot(dx, dy);
        if (d < v.r && d > 0.001) {
          const push = (v.r - d) * 1.15;
          x += (dx / d) * push;
          y += (dy / d) * push;
        }
      }
      x = Math.max(0.04, Math.min(0.96, x));
      y = Math.max(0.06, Math.min(0.94, y));
      // Avoid tight duplicates
      let tooClose = false;
      for (const n of this._webNodes) {
        if (Math.hypot(n.x - x, n.y - y) < 0.065) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      const mass = Math.pow(_hash(seed * 53.9), 2.1); // power-law halo mass distribution
      const sats = [];
      const satCount = mass > 0.45 ? 8 : mass > 0.18 ? 4 : 2;
      for (let k = 0; k < satCount; k++) {
        sats.push({
          a: _hash(seed * 71 + k * 13) * Math.PI * 2,
          r: 0.012 + _hash(seed * 89 + k * 7) * 0.032 * (0.6 + mass),
          tilt: _hash(seed * 97 + k * 19) * Math.PI,
          ecc: 0.35 + _hash(seed * 103 + k * 5) * 0.55,
          warm: k % 3 === 0,
        });
      }
      this._webNodes.push({
        x, y, z, mass,
        band: this._webNodes.length % 32,
        phase: _hash(seed * 61.3) * Math.PI * 2,
        warm: _hash(seed * 83.7) > 0.45,
        sats,
      });
    }
    // Sort far-to-near for proper depth layering
    this._webNodes.sort((a, b) => a.z - b.z);

    // Build sparse gravitational filament graph (each node connects to 2-4 nearest neighbors)
    const edgeSet = new Set();
    for (let i = 0; i < this._webNodes.length; i++) {
      const a = this._webNodes[i];
      const dists = [];
      for (let j = 0; j < this._webNodes.length; j++) {
        if (i === j) continue;
        const b = this._webNodes[j];
        const d = Math.hypot(a.x - b.x, a.y - b.y) + Math.abs(a.z - b.z) * 0.18;
        if (d < 0.31) dists.push({ j, d });
      }
      dists.sort((u, v) => u.d - v.d);
      const deg = a.mass > 0.5 ? 4 : 3;
      for (let k = 0; k < Math.min(deg, dists.length); k++) {
        const j = dists[k].j;
        const lo = Math.min(i, j);
        const hi = Math.max(i, j);
        const key = `${lo}-${hi}`;
        if (edgeSet.has(key)) continue;
        edgeSet.add(key);
        const bend = (_hash(lo * 37 + hi * 19) - 0.5) * 0.11;
        this._webEdges.push({
          i: lo,
          j: hi,
          bend,
          strength: 0.45 + 0.55 * Math.max(this._webNodes[lo].mass, this._webNodes[hi].mass),
          phase: _hash(lo * 59 + hi * 23) * Math.PI * 2,
          flowDir: this._webNodes[hi].mass > this._webNodes[lo].mass ? 1 : -1,
        });
      }
    }

    // 180 deep-field background spiral/elliptical galaxies
    for (let g = 0; g < 180; g++) {
      this._webGalaxies.push({
        x: _hash(g * 17.3 + 9.1),
        y: _hash(g * 31.7 + 4.3),
        rx: 1.0 + _hash(g * 47.1) * 2.8,
        ry: 0.5 + _hash(g * 59.3) * 1.3,
        rot: _hash(g * 71.9) * Math.PI,
        hue: g % 5 === 0 ? '253, 210, 140' : g % 3 === 0 ? '165, 195, 255' : '216, 180, 254',
        a: 0.16 + _hash(g * 83.1) * 0.34,
      });
    }
  }

  _update(data, dt) {
    const safeDt = Math.min(0.05, Math.max(0.0004, dt || 0.016));
    this.time += safeDt;
    const stats = extractLogBands(data, this.bands, this.peaks, safeDt, {
      minHz: 24, maxHz: 19000, attack: 38, release: 11, peakFall: 0.48,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;
    this.orbitPhase += safeDt * (0.28 + this.energy * 0.45);
  }

  _drawStars(ctx, w, h, alpha = 0.7) {
    for (let i = 0; i < this._starCount; i++) {
      const tw = 0.55 + 0.45 * Math.sin(this.time * (1.1 + (i % 4) * 0.5) + this._st[i]);
      const a = alpha * tw * (0.32 + (i % 5) * 0.15);
      ctx.fillStyle = this._sc[i] === 1
        ? `rgba(186, 224, 255, ${a.toFixed(3)})`
        : this._sc[i] === 2
          ? `rgba(255, 224, 178, ${a.toFixed(3)})`
          : `rgba(241, 245, 249, ${a.toFixed(3)})`;
      const r = this._sr[i];
      ctx.fillRect(this._sx[i] * w, this._sy[i] * h, r, r);
    }
  }

  _drawDysonMegastructure(ctx, w, h, cx, cy, R) {
    const panX = Math.sin(this.time * 0.14) * w * 0.016;
    const panY = Math.cos(this.time * 0.11) * h * 0.012;
    const starR = Math.min(w, h) * (0.195 + this.bass * 0.022);
    const starCx = cx + panX;
    const starCy = cy + panY;

    const bg = ctx.createRadialGradient(starCx, starCy, starR * 0.4, starCx, starCy, Math.max(w, h) * 0.78);
    bg.addColorStop(0, '#2a1306');
    bg.addColorStop(0.28, '#0c0d1a');
    bg.addColorStop(0.68, '#050711');
    bg.addColorStop(1, '#020308');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    this._drawStars(ctx, w, h, 0.88);

    const ringConfigs = [
      { rx: R * 1.48, ry: R * 0.44, tilt: -0.34, speed: 0.34, nNodes: 18, bandOffset: 0, col: '#fbbf24' },
      { rx: R * 1.18, ry: R * 0.34, tilt: 0.44, speed: -0.46, nNodes: 14, bandOffset: 8, col: '#38bdf8' },
      { rx: R * 1.76, ry: R * 0.56, tilt: -0.16, speed: 0.22, nNodes: 22, bandOffset: 16, col: '#fb923c' },
    ];
    for (const rc of ringConfigs) {
      ctx.save();
      ctx.translate(starCx, starCy);
      ctx.rotate(rc.tilt);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.ellipse(0, 0, rc.rx, rc.ry, 0, Math.PI, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.28)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(0, 0, rc.rx * 0.985, rc.ry * 0.985, 0, Math.PI, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const coronaG = ctx.createRadialGradient(starCx, starCy, starR * 0.78, starCx, starCy, starR * (1.72 + this.bass * 0.45));
    coronaG.addColorStop(0, `rgba(255, 232, 160, ${(0.34 + this.bass * 0.32).toFixed(3)})`);
    coronaG.addColorStop(0.38, `rgba(249, 115, 22, ${(0.18 + this.energy * 0.26).toFixed(3)})`);
    coronaG.addColorStop(0.75, `rgba(180, 50, 12, ${(0.06 + this.mid * 0.10).toFixed(3)})`);
    coronaG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = coronaG;
    ctx.beginPath();
    ctx.arc(starCx, starCy, starR * (1.72 + this.bass * 0.45), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(starCx, starCy, starR, 0, Math.PI * 2);
    ctx.clip();
    const sg = ctx.createRadialGradient(starCx - starR * 0.18, starCy - starR * 0.16, starR * 0.05, starCx, starCy, starR);
    sg.addColorStop(0, '#fffef4');
    sg.addColorStop(0.35, '#fde047');
    sg.addColorStop(0.72, '#f97316');
    sg.addColorStop(0.92, '#c2410c');
    sg.addColorStop(1, '#7c2d12');
    ctx.fillStyle = sg;
    ctx.fillRect(starCx - starR, starCy - starR, starR * 2, starR * 2);

    for (let g = 0; g < 36; g++) {
      const ang = (g * 2.39996) + this.orbitPhase * 0.18;
      const rad = Math.sqrt((g + 0.5) / 36) * starR * 0.88;
      const gx = starCx + Math.cos(ang) * rad;
      const gy = starCy + Math.sin(ang) * rad * 0.92;
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 2.4 + g * 1.7);
      const gr = starR * (0.08 + pulse * 0.07 + this.bands[g % 32] * 0.05);
      const cellG = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
      cellG.addColorStop(0, g % 5 === 0 ? 'rgba(124, 45, 18, 0.34)' : 'rgba(255, 251, 235, 0.34)');
      cellG.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.fillStyle = cellG;
      ctx.beginPath();
      ctx.arc(gx, gy, gr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 64; i++) {
      const b = this.bands[i % 32];
      if (b < 0.04) continue;
      const a = (i / 64) * Math.PI * 2 + this.orbitPhase * 0.16;
      const r0 = starR * 0.96;
      const r1 = r0 + starR * (0.08 + b * 0.42);
      const x0 = starCx + Math.cos(a) * r0;
      const y0 = starCy + Math.sin(a) * r0;
      const x1 = starCx + Math.cos(a) * r1;
      const y1 = starCy + Math.sin(a) * r1;
      const fg = ctx.createLinearGradient(x0, y0, x1, y1);
      fg.addColorStop(0, `rgba(255, 245, 200, ${(0.18 + b * 0.48).toFixed(3)})`);
      fg.addColorStop(0.6, `rgba(251, 146, 60, ${(0.10 + b * 0.32).toFixed(3)})`);
      fg.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.strokeStyle = fg;
      ctx.lineWidth = 2.2 + b * 3.2;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    ctx.restore();

    for (const rc of ringConfigs) {
      const cosT = Math.cos(rc.tilt);
      const sinT = Math.sin(rc.tilt);
      ctx.save();
      ctx.translate(starCx, starCy);
      ctx.rotate(rc.tilt);
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.42)';
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.ellipse(0, 0, rc.rx, rc.ry, 0, 0, Math.PI);
      ctx.stroke();
      ctx.strokeStyle = rc.col;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(0, 0, rc.rx * 0.985, rc.ry * 0.985, 0, 0, Math.PI);
      ctx.stroke();
      ctx.restore();

      for (let n = 0; n < rc.nNodes; n++) {
        const theta = (n / rc.nNodes) * Math.PI * 2 + this.orbitPhase * rc.speed;
        const depth = Math.sin(theta);
        const lx = Math.cos(theta) * rc.rx;
        const ly = depth * rc.ry;
        const px = starCx + lx * cosT - ly * sinT;
        const py = starCy + lx * sinT + ly * cosT;
        const distToStar = Math.hypot(px - starCx, py - starCy);
        if (depth < 0 && distToStar < starR * 0.98) continue;

        const b = this.bands[(rc.bandOffset + n) % 32];
        const scale = 0.68 + (depth + 1) * 0.28;
        const hexR = (5.5 + b * 6.5) * scale;

        if (b > 0.22 && depth > -0.2) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const bx0 = starCx + (px - starCx) * (starR / Math.max(starR, distToStar));
          const by0 = starCy + (py - starCy) * (starR / Math.max(starR, distToStar));
          const bg = ctx.createLinearGradient(bx0, by0, px, py);
          bg.addColorStop(0, `rgba(253, 224, 71, ${(b * 0.35).toFixed(3)})`);
          bg.addColorStop(0.6, `rgba(56, 189, 248, ${(b * 0.42).toFixed(3)})`);
          bg.addColorStop(1, 'rgba(56, 189, 248, 0.05)');
          ctx.strokeStyle = bg;
          ctx.lineWidth = 1.0 + b * 2.2;
          ctx.beginPath();
          ctx.moveTo(bx0, by0);
          ctx.lineTo(px, py);
          ctx.stroke();
          ctx.restore();
        }

        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(rc.tilt + theta * 0.25);
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const ha = (k / 6) * Math.PI * 2;
          const hx = Math.cos(ha) * hexR;
          const hy = Math.sin(ha) * hexR * 0.72;
          if (k === 0) ctx.moveTo(hx, hy); else ctx.lineTo(hx, hy);
        }
        ctx.closePath();
        ctx.fillStyle = depth > 0
          ? `rgba(24, 30, 44, ${(0.72 + scale * 0.2).toFixed(2)})`
          : 'rgba(15, 23, 42, 0.52)';
        ctx.fill();
        ctx.strokeStyle = b > 0.35 ? rc.col : 'rgba(251, 191, 36, 0.48)';
        ctx.lineWidth = 1.0 + b * 1.4;
        ctx.stroke();

        if (b > 0.14) {
          ctx.fillStyle = `rgba(255, 244, 214, ${(0.28 + b * 0.62).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(0, 0, Math.max(1.2, hexR * 0.28), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 1. GARGANTUA — Relativistic Kerr Black Hole with Einstein-Lensed Starfield,
  //    Back-Lensed Upper/Lower Photon Arches & Doppler-Beamed Spiraling Disk
  // ---------------------------------------------------------------------------
  _drawGargantua(ctx, w, h, cx, cy, R) {
    const bhR = R * 0.33;
    const einsteinR = bhR * 1.42;
    const diskTilt = -0.075;

    // 1. Deep cosmos backdrop + subtle interstellar dust band
    const bgG = ctx.createRadialGradient(cx - bhR * 0.25, cy, bhR * 0.5, cx, cy, Math.max(w, h) * 0.85);
    bgG.addColorStop(0, '#1c100a');
    bgG.addColorStop(0.28, '#0c0a14');
    bgG.addColorStop(0.62, '#04060d');
    bgG.addColorStop(1, '#010205');
    ctx.fillStyle = bgG;
    ctx.fillRect(0, 0, w, h);

    // Subtle diagonal Milky Way interstellar dust veil
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.42);
    const mwG = ctx.createLinearGradient(0, -h * 0.45, 0, h * 0.45);
    mwG.addColorStop(0, 'rgba(0,0,0,0)');
    mwG.addColorStop(0.38, 'rgba(56, 78, 128, 0.065)');
    mwG.addColorStop(0.50, 'rgba(217, 119, 6, 0.055)');
    mwG.addColorStop(0.62, 'rgba(49, 46, 129, 0.05)');
    mwG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = mwG;
    ctx.fillRect(-w, -h * 0.45, w * 2, h * 0.9);
    ctx.restore();

    // 2. Gravitationally Lensed Background Starfield (Einstein Ring Deflection)
    for (let i = 0; i < this._starCount; i++) {
      const rawX = this._sx[i] * w;
      const rawY = this._sy[i] * h;
      const dx = rawX - cx;
      const dy = rawY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist < 4) continue;
      // Relativistic gravitational deflection pushes apparent star radius outward around Einstein ring
      const lensedR = 0.5 * (dist + Math.sqrt(dist * dist + 4 * einsteinR * einsteinR * 0.52));
      const scale = lensedR / dist;
      const px = cx + dx * scale;
      const py = cy + dy * scale;
      if (px < -10 || px > w + 10 || py < -10 || py > h + 10) continue;
      const nearEinstein = Math.max(0, 1 - Math.abs(lensedR - einsteinR * 1.05) / (bhR * 0.85));
      const tw = 0.55 + 0.45 * Math.sin(this.time * (1.2 + (i % 4) * 0.5) + this._st[i]);
      const a = Math.min(0.95, (0.3 + (i % 5) * 0.14 + nearEinstein * 0.35) * tw);
      const col = this._sc[i] === 1
        ? `rgba(186, 230, 253, ${a.toFixed(3)})`
        : this._sc[i] === 2
          ? `rgba(255, 224, 178, ${a.toFixed(3)})`
          : `rgba(241, 245, 249, ${a.toFixed(3)})`;
      if (nearEinstein > 0.25) {
        // Tangentially sheared Einstein micro-arc near photon sphere
        const ang = Math.atan2(dy, dx);
        ctx.strokeStyle = col;
        ctx.lineWidth = this._sr[i] * 0.85;
        ctx.beginPath();
        ctx.arc(cx, cy, lensedR, ang - nearEinstein * 0.08, ang + nearEinstein * 0.08);
        ctx.stroke();
      } else {
        ctx.fillStyle = col;
        ctx.fillRect(px, py, this._sr[i], this._sr[i]);
      }
    }

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(diskTilt);

    // 3. Soft Volumetric Relativistic Glow Behind Event Horizon (Doppler-brighter left)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const haloG = ctx.createRadialGradient(-bhR * 0.48, 0, bhR * 0.4, 0, 0, bhR * (3.6 + this.bass * 0.45));
    haloG.addColorStop(0, `rgba(255, 230, 180, ${(0.22 + this.bass * 0.16).toFixed(3)})`);
    haloG.addColorStop(0.28, `rgba(251, 146, 60, ${(0.15 + this.energy * 0.12).toFixed(3)})`);
    haloG.addColorStop(0.62, `rgba(154, 52, 18, ${(0.06 + this.mid * 0.05).toFixed(3)})`);
    haloG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = haloG;
    ctx.beginPath();
    ctx.arc(0, 0, bhR * (3.6 + this.bass * 0.45), 0, Math.PI * 2);
    ctx.fill();

    // 4. Gravitationally Lensed Far-Side Accretion Disk (Seamless Volumetric Radial-Gradient Plasma!)
    // Helper to draw a seamless, gapless Doppler-beamed glowing plasma halo/annulus (zero concentric banding!)
    const drawVolumetricPlasmaRing = (yOff, rxOuter, ryOuter, innerRatio, boostAlpha, clipHalf) => {
      ctx.save();
      if (clipHalf === 'top') {
        ctx.beginPath();
        ctx.rect(-rxOuter * 1.2, -ryOuter * 1.3 + yOff, rxOuter * 2.4, ryOuter * 1.32);
        ctx.clip();
      } else if (clipHalf === 'bottom') {
        ctx.beginPath();
        ctx.rect(-rxOuter * 1.2, yOff - 2, rxOuter * 2.4, ryOuter * 1.32);
        ctx.clip();
      }
      // Base volumetric amber-orange thermal plasma disc (smooth continuous radial gradient)
      ctx.save();
      ctx.translate(0, yOff);
      ctx.scale(rxOuter, ryOuter);
      const rg = ctx.createRadialGradient(0, 0, innerRatio * 0.92, 0, 0, 1.0);
      rg.addColorStop(0.00, 'rgba(255, 250, 224, 0)');
      rg.addColorStop(0.08, `rgba(255, 244, 198, ${(0.72 * boostAlpha).toFixed(3)})`);
      rg.addColorStop(0.24, `rgba(251, 165, 72, ${(0.56 * boostAlpha).toFixed(3)})`);
      rg.addColorStop(0.54, `rgba(217, 78, 22, ${(0.30 * boostAlpha).toFixed(3)})`);
      rg.addColorStop(0.82, `rgba(124, 34, 12, ${(0.11 * boostAlpha).toFixed(3)})`);
      rg.addColorStop(1.00, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, 1.0, 0, Math.PI * 2);
      ctx.fill();

      // Relativistic Doppler beaming overlay: approaching left side intensely hotter & blue-white!
      const dopG = ctx.createRadialGradient(-0.48, 0.04, 0.04, -0.34, 0.02, 0.72);
      dopG.addColorStop(0.00, `rgba(235, 249, 255, ${(0.64 * boostAlpha).toFixed(3)})`);
      dopG.addColorStop(0.38, `rgba(255, 238, 172, ${(0.34 * boostAlpha).toFixed(3)})`);
      dopG.addColorStop(0.78, `rgba(249, 115, 22, ${(0.08 * boostAlpha).toFixed(3)})`);
      dopG.addColorStop(1.00, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = dopG;
      ctx.beginPath();
      ctx.arc(0, 0, 1.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.restore();
    };

    // Upper gravitationally lensed photon arch (back of disk bent smoothly over north pole)
    drawVolumetricPlasmaRing(-bhR * 0.02, bhR * (2.06 + this.bass * 0.14), bhR * (1.96 + this.bass * 0.14), 0.49, 0.92 + this.energy * 0.22, 'top');
    // Lower secondary gravitationally lensed arch (back of disk bent underneath south pole)
    drawVolumetricPlasmaRing(bhR * 0.05, bhR * (1.88 + this.bass * 0.10), bhR * (1.50 + this.bass * 0.10), 0.54, 0.72 + this.energy * 0.18, 'bottom');

    // Seamless full 360° equatorial volumetric accretion disk (behind event horizon — ZERO equator notch!)
    const eqRx = bhR * (4.15 + this.bass * 0.28);
    const eqRy = eqRx * 0.215;
    drawVolumetricPlasmaRing(bhR * 0.02, eqRx, eqRy, 0.26, 0.96 + this.energy * 0.24, 'all');

    // Subtle organic turbulent plasma wisps layered gently inside the seamless equatorial sheet
    for (let wisp = 0; wisp < 14; wisp++) {
      const u = wisp / 13;
      const b = this.bands[(wisp * 2) % 32];
      const radX = bhR * (1.28 + Math.pow(u, 1.15) * 2.55);
      const radY = radX * 0.215;
      const ang0 = (wisp * 1.93 + this.time * (0.48 - u * 0.24)) % (Math.PI * 2);
      const span = 0.85 + u * 0.65;
      const alpha = (0.09 + b * 0.08) * (1 - u * 0.55);
      const wg = ctx.createLinearGradient(-radX, 0, radX, 0);
      wg.addColorStop(0.0, `rgba(224, 246, 255, ${(alpha * 1.35).toFixed(3)})`);
      wg.addColorStop(0.35, `rgba(255, 236, 175, ${alpha.toFixed(3)})`);
      wg.addColorStop(0.75, `rgba(249, 115, 22, ${(alpha * 0.7).toFixed(3)})`);
      wg.addColorStop(1.0, 'rgba(124, 45, 18, 0.01)');
      ctx.strokeStyle = wg;
      ctx.lineWidth = 4.5 + (1 - u) * 8.0;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.ellipse(0, bhR * 0.02, radX, radY, 0, ang0, ang0 + span);
      ctx.stroke();
    }
    ctx.restore();

    // 5. Pitch-Black Kerr Event Horizon Shadow (cleanly occluding back of disk & lensed arches)
    const shadowG = ctx.createRadialGradient(bhR * 0.04, 0, bhR * 0.78, 0, 0, bhR * 1.03);
    shadowG.addColorStop(0, '#000000');
    shadowG.addColorStop(0.92, '#010103');
    shadowG.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = shadowG;
    ctx.beginPath();
    ctx.arc(0, 0, bhR * 1.02, 0, Math.PI * 2);
    ctx.fill();

    // Razor-thin asymmetric golden-white photon-ring caustic hugging the event horizon rim
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const phG = ctx.createLinearGradient(-bhR, 0, bhR, 0);
    phG.addColorStop(0, `rgba(255, 253, 245, ${(0.92 + this.bass * 0.08).toFixed(3)})`);
    phG.addColorStop(0.45, 'rgba(255, 226, 150, 0.68)');
    phG.addColorStop(1, 'rgba(234, 88, 12, 0.28)');
    ctx.strokeStyle = phG;
    ctx.lineWidth = 2.0 + this.bass * 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, bhR * 1.015, 0, Math.PI * 2);
    ctx.stroke();

    // Secondary ultra-fine inner lensed photon ring
    ctx.strokeStyle = 'rgba(255, 248, 224, 0.34)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(0, 0, bhR * 1.06, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 6. Front Equatorial Accretion Disk Bridge (crossing seamlessly IN FRONT of the black hole shadow with ZERO hard clip seams!)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let s = 0; s < 10; s++) {
      const u = s / 9;
      const radX = bhR * (1.18 + Math.pow(u, 1.05) * 2.15);
      const radY = radX * 0.215;
      const b = this.bands[(s * 3) % 32];
      const fall = Math.pow(1 - u, 0.72);
      const fg = ctx.createLinearGradient(-radX, 0, radX, 0);
      fg.addColorStop(0.00, 'rgba(218, 244, 255, 0)');
      fg.addColorStop(0.14, `rgba(228, 248, 255, ${(0.34 * fall + b * 0.08).toFixed(3)})`);
      fg.addColorStop(0.36, `rgba(255, 244, 198, ${(0.40 * fall + b * 0.09).toFixed(3)})`);
      fg.addColorStop(0.66, `rgba(251, 146, 60, ${(0.24 * fall + b * 0.05).toFixed(3)})`);
      fg.addColorStop(0.88, `rgba(180, 62, 18, ${(0.10 * fall).toFixed(3)})`);
      fg.addColorStop(1.00, 'rgba(124, 34, 12, 0)');
      ctx.strokeStyle = fg;
      ctx.lineWidth = bhR * (0.24 - u * 0.12);
      ctx.beginPath();
      ctx.ellipse(0, bhR * 0.02, radX, radY, 0, 0.08, Math.PI - 0.08);
      ctx.stroke();
    }

    // 7. Delicate Feathered Doppler-Shifted Relativistic Plasma Embers (soft radial micro-clouds!)
    for (let k = 0; k < this._knotCount; k++) {
      const ang = this._knotA[k] + this.time * this._knotW[k] * (0.68 + this.energy * 0.45);
      const sinA = Math.sin(ang);
      const cosA = Math.cos(ang);
      const rx = bhR * this._knotR[k];
      const ry = rx * 0.215;
      const px = cosA * rx;
      const py = sinA * ry + bhR * 0.02;
      if (sinA < 0 && Math.hypot(px, py) < bhR * 1.04) continue;
      const doppler = 0.52 - cosA * 0.48;
      const b = this.bands[k % 32];
      const tangentA = Math.atan2(cosA * ry, -sinA * rx);
      const len = (11 + doppler * 18 + b * 9) * this._knotS[k];
      const wid = (2.4 + doppler * 3.0) * this._knotS[k];
      const colRgb = doppler > 0.65 ? '224, 246, 255' : doppler > 0.35 ? '255, 224, 148' : '234, 88, 12';
      const a0 = Math.min(0.36, 0.09 + doppler * 0.16 + b * 0.08);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(tangentA);
      ctx.scale(len, wid);
      const kg = ctx.createRadialGradient(0, 0, 0.04, 0, 0, 1);
      kg.addColorStop(0, `rgba(${colRgb}, ${a0.toFixed(3)})`);
      kg.addColorStop(0.55, `rgba(${colRgb}, ${(a0 * 0.38).toFixed(3)})`);
      kg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = kg;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 2. CERN CMS / ATLAS — Architectural Transverse Detector Cutaway,
  //    Segmented Bolted Iron Yoke, 64-Crystal ECAL/HCAL Towers & Lorentz Jets
  // ---------------------------------------------------------------------------
  _drawCernDetector(ctx, w, h, cx, cy, R) {
    // 1. Deep Underground Experimental Cavern Backdrop + Subtle Precision Azimuth Reticle
    const cavG = ctx.createRadialGradient(cx, cy, R * 0.12, cx, cy, Math.max(w, h) * 0.78);
    cavG.addColorStop(0, '#0e172a');
    cavG.addColorStop(0.52, '#060a14');
    cavG.addColorStop(1, '#020409');
    ctx.fillStyle = cavG;
    ctx.fillRect(0, 0, w, h);

    // Subtle cavern steel support pillars framing the outer detector
    ctx.save();
    ctx.strokeStyle = 'rgba(71, 85, 105, 0.22)';
    ctx.lineWidth = 1.2;
    const outerHudR = R * 1.07;
    ctx.beginPath();
    ctx.arc(cx, cy, outerHudR, 0, Math.PI * 2);
    ctx.stroke();
    for (let deg = 0; deg < 72; deg++) {
      const a = (deg / 72) * Math.PI * 2;
      const major = deg % 9 === 0;
      const r0 = outerHudR;
      const r1 = outerHudR + (major ? 10 : 4);
      ctx.strokeStyle = major ? 'rgba(148, 163, 184, 0.45)' : 'rgba(100, 116, 139, 0.25)';
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }

    // 2. Outer CMS Octagonal Red-Iron Muon Return Yoke (3 Nested Heavy Structural Rings)
    const yokeLayers = [
      { rOut: R * 1.02, rIn: R * 0.91, fill0: '#4c161e', fill1: '#230a10', rim: 'rgba(248, 113, 113, 0.42)' },
      { rOut: R * 0.87, rIn: R * 0.78, fill0: '#3f131b', fill1: '#1d080d', rim: 'rgba(239, 68, 68, 0.34)' },
    ];
    for (const yl of yokeLayers) {
      for (let oct = 0; oct < 8; oct++) {
        const a0 = (oct / 8) * Math.PI * 2 + Math.PI / 8 + 0.022;
        const a1 = ((oct + 1) / 8) * Math.PI * 2 + Math.PI / 8 - 0.022;
        const midA = (a0 + a1) * 0.5;
        const gx0 = cx + Math.cos(midA) * yl.rIn;
        const gy0 = cy + Math.sin(midA) * yl.rIn;
        const gx1 = cx + Math.cos(midA) * yl.rOut;
        const gy1 = cy + Math.sin(midA) * yl.rOut;
        const yg = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
        yg.addColorStop(0, yl.fill1);
        yg.addColorStop(0.55, yl.fill0);
        yg.addColorStop(1, '#1a070b');

        ctx.fillStyle = yg;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a0) * yl.rIn, cy + Math.sin(a0) * yl.rIn);
        ctx.lineTo(cx + Math.cos(a0) * yl.rOut, cy + Math.sin(a0) * yl.rOut);
        ctx.lineTo(cx + Math.cos(a1) * yl.rOut, cy + Math.sin(a1) * yl.rOut);
        ctx.lineTo(cx + Math.cos(a1) * yl.rIn, cy + Math.sin(a1) * yl.rIn);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = yl.rim;
        ctx.lineWidth = 1.25;
        ctx.stroke();

        // Machined bolted flange rivets on each iron yoke cassette
        ctx.fillStyle = 'rgba(203, 213, 225, 0.32)';
        for (const t of [0.16, 0.5, 0.84]) {
          const ra = a0 + (a1 - a0) * t;
          const rm = (yl.rIn + yl.rOut) * 0.5;
          ctx.beginPath();
          ctx.arc(cx + Math.cos(ra) * rm, cy + Math.sin(ra) * rm, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 3. Interleaved Drift-Tube / RPC Muon Chambers (lighting up on high-energy muon hits)
    for (let oct = 0; oct < 8; oct++) {
      const a0 = (oct / 8) * Math.PI * 2 + Math.PI / 8 + 0.04;
      const a1 = ((oct + 1) / 8) * Math.PI * 2 + Math.PI / 8 - 0.04;
      const b = this.bands[(oct * 4) % 32];
      const lit = b > 0.36;
      const rMid = R * 0.89;
      ctx.strokeStyle = lit
        ? `rgba(250, 204, 21, ${(0.45 + b * 0.5).toFixed(3)})`
        : 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = lit ? 4.2 : 2.6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a0) * rMid, cy + Math.sin(a0) * rMid);
      ctx.lineTo(cx + Math.cos(a1) * rMid, cy + Math.sin(a1) * rMid);
      ctx.stroke();
    }

    // 4. Superconducting 3.8T Solenoid Cryostat Barrel (Brushed Titanium Ring)
    const solOut = R * 0.755;
    const solIn = R * 0.695;
    const solG = ctx.createRadialGradient(cx, cy, solIn, cx, cy, solOut);
    solG.addColorStop(0, '#1e293b');
    solG.addColorStop(0.45, '#64748b');
    solG.addColorStop(0.65, '#94a3b8');
    solG.addColorStop(1, '#0f172a');
    ctx.strokeStyle = solG;
    ctx.lineWidth = solOut - solIn;
    ctx.beginPath();
    ctx.arc(cx, cy, (solOut + solIn) * 0.5, 0, Math.PI * 2);
    ctx.stroke();

    // Inner dark vacuum bore
    const boreG = ctx.createRadialGradient(cx, cy, 4, cx, cy, solIn);
    boreG.addColorStop(0, '#0f172a');
    boreG.addColorStop(0.75, '#070c18');
    boreG.addColorStop(1, '#02040a');
    ctx.fillStyle = boreG;
    ctx.beginPath();
    ctx.arc(cx, cy, solIn, 0, Math.PI * 2);
    ctx.fill();

    // 5. 64-Module Segmented Lead-Tungstate ECAL & Brass HCAL Radial Calorimeter Towers
    const ecalIn = R * 0.455;
    const ecalOut = R * 0.545;
    const hcalIn = R * 0.555;
    const hcalMax = R * 0.688;
    for (let i = 0; i < 64; i++) {
      const a0 = (i / 64) * Math.PI * 2 + 0.009;
      const a1 = ((i + 1) / 64) * Math.PI * 2 - 0.009;
      const b = this.bands[i % 32];
      const pk = this.peaks[i % 32];

      // Subtle housing cell outlines for authentic calorimeter crystal architecture
      ctx.fillStyle = 'rgba(15, 32, 46, 0.58)';
      ctx.beginPath();
      ctx.arc(cx, cy, ecalOut, a0, a1);
      ctx.arc(cx, cy, ecalIn, a1, a0, true);
      ctx.closePath();
      ctx.fill();

      // Active ECAL electromagnetic shower bar (emerald-cyan crystal glow)
      const eH = ecalIn + (ecalOut - ecalIn) * Math.min(1, 0.14 + b * 0.92);
      ctx.fillStyle = b > 0.42
        ? `rgba(52, 211, 153, ${(0.55 + b * 0.42).toFixed(3)})`
        : `rgba(16, 185, 129, ${(0.22 + b * 0.45).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(cx, cy, eH, a0, a1);
      ctx.arc(cx, cy, ecalIn, a1, a0, true);
      ctx.closePath();
      ctx.fill();

      // Active HCAL hadronic calorimeter segmented tower (amber-gold / cyan stepped blocks)
      const hSegs = Math.max(1, Math.round((0.12 + pk * 0.88) * 5));
      for (let s = 0; s < hSegs; s++) {
        const sr0 = hcalIn + (s / 5) * (hcalMax - hcalIn) + 1.2;
        const sr1 = hcalIn + ((s + 1) / 5) * (hcalMax - hcalIn) - 1.2;
        ctx.fillStyle = s >= 3
          ? `rgba(250, 204, 21, ${(0.48 + b * 0.45).toFixed(3)})`
          : `rgba(56, 189, 248, ${(0.28 + b * 0.48).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(cx, cy, sr1, a0, a1);
        ctx.arc(cx, cy, sr0, a1, a0, true);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 6. Precision Concentric Silicon Pixel & Strip Tracker Layers (segmented wafer staves)
    const trackerRadii = [0.11, 0.17, 0.24, 0.31, 0.37, 0.43];
    for (let layer = 0; layer < trackerRadii.length; layer++) {
      const tr = R * trackerRadii[layer];
      const staves = 12 + layer * 8;
      ctx.strokeStyle = layer < 2 ? 'rgba(125, 211, 252, 0.36)' : 'rgba(56, 189, 248, 0.24)';
      ctx.lineWidth = layer < 2 ? 1.8 : 1.2;
      for (let s = 0; s < staves; s++) {
        const a0 = (s / staves) * Math.PI * 2 + 0.03;
        const a1 = ((s + 1) / staves) * Math.PI * 2 - 0.03;
        ctx.beginPath();
        ctx.arc(cx, cy, tr, a0, a1);
        ctx.stroke();
      }
    }

    // 7. Lorentz-Curved Particle Tracks, Collimated Jet Cones & Penetrating Muons
    ctx.globalCompositeOperation = 'lighter';
    // 3 Collimated high-energy hadron jet cones
    for (let j = 0; j < 3; j++) {
      const ja = (j / 3) * Math.PI * 2 + this.orbitPhase * 0.34 + 0.4;
      const jb = this.bands[(j * 10 + 2) % 32];
      const jLen = R * (0.58 + jb * 0.14);
      const jg = ctx.createRadialGradient(cx, cy, 4, cx, cy, jLen);
      jg.addColorStop(0, `rgba(254, 240, 138, ${(0.14 + jb * 0.22).toFixed(3)})`);
      jg.addColorStop(0.65, `rgba(56, 189, 248, ${(0.08 + jb * 0.16).toFixed(3)})`);
      jg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = jg;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, jLen, ja - 0.16, ja + 0.16);
      ctx.closePath();
      ctx.fill();
    }

    // 28 Curved Charged Particle Tracks inside 3.8T Magnetic Field + Silicon Hit Sparks
    for (let t = 0; t < 28; t++) {
      const b = this.bands[t % 32];
      const baseA = (t / 28) * Math.PI * 2 + this.orbitPhase * 0.48;
      const charge = t % 2 === 0 ? 1 : -1;
      const isMuon = t % 7 === 0 && b > 0.22;
      const maxR = isMuon ? R * 1.01 : R * (0.34 + b * 0.32);
      const curvature = isMuon ? 0.09 * charge : charge * (0.32 + (1 - b) * 0.62);

      const ex = cx + Math.cos(baseA + curvature * 0.55) * maxR;
      const ey = cy + Math.sin(baseA + curvature * 0.55) * maxR;
      const mx = cx + Math.cos(baseA + curvature * 1.05) * maxR * 0.52;
      const my = cy + Math.sin(baseA + curvature * 1.05) * maxR * 0.52;

      ctx.strokeStyle = isMuon
        ? `rgba(244, 63, 94, ${(0.62 + b * 0.38).toFixed(3)})`
        : t % 3 === 0
          ? `rgba(250, 204, 21, ${(0.42 + b * 0.52).toFixed(3)})`
          : `rgba(56, 189, 248, ${(0.38 + b * 0.50).toFixed(3)})`;
      ctx.lineWidth = isMuon ? 2.4 : 1.0 + b * 1.8;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.quadraticCurveTo(mx, my, ex, ey);
      ctx.stroke();

      // Glowing silicon tracker hit markers along active tracks
      if (b > 0.18) {
        ctx.fillStyle = isMuon ? '#fda4af' : '#fef08a';
        for (let l = 1; l <= 3; l++) {
          const u = l * 0.24;
          const inv = 1 - u;
          const hx = inv * inv * cx + 2 * inv * u * mx + u * u * ex;
          const hy = inv * inv * cy + 2 * inv * u * my + u * u * ey;
          ctx.beginPath();
          ctx.arc(hx, hy, 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Calorimeter impact shower bloom
      if (b > 0.34) {
        const sg = ctx.createRadialGradient(ex, ey, 0, ex, ey, 8 + b * 14);
        sg.addColorStop(0, '#ffffff');
        sg.addColorStop(0.4, isMuon ? 'rgba(244, 63, 94, 0.72)' : 'rgba(250, 204, 21, 0.65)');
        sg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(ex, ey, 8 + b * 14, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 8. Central Beryllium Beam Pipe Collar & Proton-Proton Collision Vertex Flash
    const ipG = ctx.createRadialGradient(cx, cy, 0, cx, cy, 24 + this.bass * 28);
    ipG.addColorStop(0, '#ffffff');
    ipG.addColorStop(0.32, 'rgba(254, 240, 138, 0.82)');
    ipG.addColorStop(0.68, 'rgba(56, 189, 248, 0.35)');
    ipG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = ipG;
    ctx.beginPath();
    ctx.arc(cx, cy, 24 + this.bass * 28, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.75)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.048, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 3. BLOCH SPHERE — True 3D Depth-Sorted Translucent Quantum Glass Sphere,
  //    Hilbert Probability Wave Cloud, 3D State Trajectory Ribbon & Basis Kets
  // ---------------------------------------------------------------------------
  _drawBlochSphere(ctx, w, h, cx, cy, R) {
    const sphereR = R * 0.90;
    const scy = cy - R * 0.04;
    const camYaw = this.orbitPhase * 0.36;
    const camPitch = 0.31;
    const cosY = Math.cos(camYaw), sinY = Math.sin(camYaw);
    const cosP = Math.cos(camPitch), sinP = Math.sin(camPitch);

    const project = (x, y, z) => {
      // Y-up mathematical convention -> rotate around Y (yaw) then X (pitch)
      const rx = x * cosY - z * sinY;
      const rz1 = x * sinY + z * cosY;
      const ry = y * cosP - rz1 * sinP;
      const rz = y * sinP + rz1 * cosP;
      const persp = 3.2 / (3.2 - rz * 0.75);
      return {
        x: cx + rx * sphereR * persp,
        y: scy - ry * sphereR * persp,
        z: rz,
        s: persp,
      };
    };

    // 1. Optical Quantum Table Stage & Pedestal Floor Reflection
    const bgG = ctx.createRadialGradient(cx, scy, sphereR * 0.1, cx, scy, Math.max(w, h) * 0.82);
    bgG.addColorStop(0, '#131632');
    bgG.addColorStop(0.45, '#070a18');
    bgG.addColorStop(1, '#020308');
    ctx.fillStyle = bgG;
    ctx.fillRect(0, 0, w, h);
    this._drawStars(ctx, w, h, 0.42);

    // Subtle holographic optical base ring beneath sphere
    const baseY = scy + sphereR * 1.15;
    ctx.save();
    const floorGlow = ctx.createRadialGradient(cx, baseY, 4, cx, baseY, sphereR * 1.1);
    floorGlow.addColorStop(0, `rgba(56, 189, 248, ${(0.18 + this.energy * 0.14).toFixed(3)})`);
    floorGlow.addColorStop(0.55, 'rgba(99, 102, 241, 0.06)');
    floorGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = floorGlow;
    ctx.beginPath();
    ctx.ellipse(cx, baseY, sphereR * 1.08, sphereR * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    for (let r = 0; r < 2; r++) {
      ctx.strokeStyle = r === 0 ? 'rgba(56, 189, 248, 0.34)' : 'rgba(139, 92, 246, 0.22)';
      ctx.lineWidth = r === 0 ? 1.5 : 1.0;
      ctx.beginPath();
      ctx.ellipse(cx, baseY, sphereR * (0.72 + r * 0.24), sphereR * (0.14 + r * 0.05), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Update smoothly evolving quantum state vector |ψ(t)⟩ = cos(θ/2)|0⟩ + e^(iφ)sin(θ/2)|1⟩
    // Pure analytic geodesic precession driven continuously by orbitPhase (guaranteed 100% kink-free!)
    const theta = Math.PI * 0.5 + Math.sin(this.orbitPhase * 0.72) * 0.88;
    const phi = this.orbitPhase * 1.75;
    if (!this._blochInit) {
      for (let i = 0; i < this._blochLen; i++) {
        const back = this._blochLen - 1 - i;
        const pPast = this.orbitPhase - back * 0.022;
        const bt = Math.PI * 0.5 + Math.sin(pPast * 0.72) * 0.88;
        const bp = pPast * 1.75;
        this._blochX[i] = Math.sin(bt) * Math.cos(bp);
        this._blochY[i] = Math.cos(bt);
        this._blochZ[i] = Math.sin(bt) * Math.sin(bp);
      }
      this._blochHead = this._blochLen - 1;
      this._blochInit = true;
    } else {
      this._blochHead = (this._blochHead + 1) % this._blochLen;
      this._blochX[this._blochHead] = Math.sin(theta) * Math.cos(phi);
      this._blochY[this._blochHead] = Math.cos(theta);
      this._blochZ[this._blochHead] = Math.sin(theta) * Math.sin(phi);
    }
    const qx = Math.sin(theta) * Math.cos(phi);
    const qy = Math.cos(theta);
    const qz = Math.sin(theta) * Math.sin(phi);

    // Helper to stroke 3D curve split cleanly into back (z < 0) or front (z >= 0) pass
    const drawSphereCurve = (pts, frontPass, style, lineW) => {
      ctx.strokeStyle = style;
      ctx.lineWidth = lineW;
      ctx.beginPath();
      let drawing = false;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const ok = frontPass ? p.z >= -0.02 : p.z < 0.02;
        if (ok) {
          if (!drawing) {
            ctx.moveTo(p.x, p.y);
            drawing = true;
          } else {
            ctx.lineTo(p.x, p.y);
          }
        } else {
          drawing = false;
        }
      }
      ctx.stroke();
    };

    // Precompute latitude & longitude 3D wireframe points once for back/front passes
    const latCurves = [];
    for (const deg of [-60, -30, 0, 30, 60]) {
      const lat = (deg * Math.PI) / 180;
      const cr = Math.cos(lat);
      const sy = Math.sin(lat);
      const arr = [];
      for (let s = 0; s <= 72; s++) {
        const a = (s / 72) * Math.PI * 2;
        arr.push(project(cr * Math.cos(a), sy, cr * Math.sin(a)));
      }
      latCurves.push({ deg, arr });
    }
    const lonCurves = [];
    for (let m = 0; m < 6; m++) {
      const lon = (m / 6) * Math.PI;
      const arr = [];
      for (let s = 0; s <= 72; s++) {
        const a = (s / 72) * Math.PI * 2;
        arr.push(project(Math.sin(a) * Math.cos(lon), Math.cos(a), Math.sin(a) * Math.sin(lon)));
      }
      lonCurves.push({ m, arr });
    }

    // 2. Back-Hemisphere Glass Interior & Occluded Geodesic Graticule
    const backGlass = ctx.createRadialGradient(cx - sphereR * 0.32, scy - sphereR * 0.34, sphereR * 0.06, cx, scy, sphereR * 1.06);
    backGlass.addColorStop(0, 'rgba(99, 102, 241, 0.16)');
    backGlass.addColorStop(0.58, 'rgba(15, 23, 52, 0.28)');
    backGlass.addColorStop(0.92, 'rgba(56, 189, 248, 0.18)');
    backGlass.addColorStop(1, 'rgba(56, 189, 248, 0.02)');
    ctx.fillStyle = backGlass;
    ctx.beginPath();
    ctx.arc(cx, scy, sphereR * 1.03, 0, Math.PI * 2);
    ctx.fill();

    for (const lc of latCurves) {
      drawSphereCurve(lc.arr, false, lc.deg === 0 ? 'rgba(56, 189, 248, 0.20)' : 'rgba(139, 92, 246, 0.13)', lc.deg === 0 ? 1.5 : 0.9);
    }
    for (const mc of lonCurves) {
      drawSphereCurve(mc.arr, false, 'rgba(139, 92, 246, 0.12)', 0.9);
    }

    // 3. Inner Volumetric Hilbert Probability-Amplitude Standing Wave Cloud (Smooth Spherical Harmonics)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const coreCloud = ctx.createRadialGradient(cx, scy, 4, cx, scy, sphereR * 0.56);
    coreCloud.addColorStop(0, `rgba(125, 211, 252, ${(0.18 + this.energy * 0.14).toFixed(3)})`);
    coreCloud.addColorStop(0.55, `rgba(139, 92, 246, ${(0.10 + this.mid * 0.10).toFixed(3)})`);
    coreCloud.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = coreCloud;
    ctx.beginPath();
    ctx.arc(cx, scy, sphereR * 0.56, 0, Math.PI * 2);
    ctx.fill();

    for (let wv = 0; wv < 3; wv++) {
      const mVal = wv === 0 ? this.bass : wv === 1 ? this.mid : this.high;
      const rotW = wv * 1.047 + this.orbitPhase * 0.45;
      const cosW = Math.cos(rotW), sinW = Math.sin(rotW);
      ctx.beginPath();
      for (let s = 0; s <= 96; s++) {
        const a = (s / 96) * Math.PI * 2;
        // Pure periodic spherical-harmonic Fourier wave (zero array-wrap discontinuities!)
        const harmonic = 0.14 * Math.sin(a * (2 + wv) + this.time * (1.8 + wv * 0.5))
          + 0.08 * Math.cos(a * (4 + wv) - this.time * 1.3);
        const amp = 0.34 + mVal * 0.18 + harmonic;
        const lx = Math.cos(a) * amp;
        const ly = Math.sin(a * 2 + this.time * 1.4 + wv) * amp * 0.46;
        const lz = Math.sin(a) * amp;
        const wx = lx * cosW - lz * sinW;
        const wz = lx * sinW + lz * cosW;
        const p = project(wx, ly, wz);
        if (s === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.strokeStyle = wv === 0
        ? `rgba(34, 211, 238, ${(0.24 + this.energy * 0.24).toFixed(3)})`
        : wv === 1
          ? `rgba(192, 132, 252, ${(0.22 + this.mid * 0.22).toFixed(3)})`
          : `rgba(244, 114, 182, ${(0.18 + this.high * 0.22).toFixed(3)})`;
      ctx.lineWidth = 1.65;
      ctx.stroke();
    }
    ctx.restore();

    // 4. 3D Principal Axes (X, Y, Z) + Equatorial Phase Wedge + State Vector |ψ⟩
    const origin = project(0, 0, 0);
    const axes = [
      { v: [0, 1.18, 0], label: '|0⟩', col: '#38bdf8' },
      { v: [0, -1.18, 0], label: '|1⟩', col: '#f472b6' },
      { v: [1.16, 0, 0], label: '|+⟩', col: '#a78bfa' },
      { v: [-1.16, 0, 0], label: '|-⟩', col: '#a78bfa' },
      { v: [0, 0, 1.16], label: '|+i⟩', col: '#34d399' },
      { v: [0, 0, -1.16], label: '|-i⟩', col: '#34d399' },
    ];
    for (let i = 0; i < 3; i++) {
      const pA = project(...axes[i * 2].v);
      const pB = project(...axes[i * 2 + 1].v);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.stroke();
    }

    // Equatorial phase angle φ sector wedge on Y=0 plane
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(origin.x, origin.y);
    const phiSteps = 22;
    const normPhi = ((phi % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    for (let s = 0; s <= phiSteps; s++) {
      const a = (s / phiSteps) * normPhi;
      const p = project(Math.cos(a) * Math.sin(theta), 0, Math.sin(a) * Math.sin(theta));
      ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(34, 211, 238, 0.13)';
    ctx.fill();
    ctx.restore();

    // State vector projection drop-line to equatorial plane
    const tip = project(qx, qy, qz);
    const eqProj = project(qx, 0, qz);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(eqProj.x, eqProj.y);
    ctx.lineTo(origin.x, origin.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // 5. Smooth Quadratic-Bezier Geodesic Trajectory Ribbon (Back & Front Passes)
    const trailPts = new Array(this._blochLen);
    for (let i = 0; i < this._blochLen; i++) {
      const idx = (this._blochHead + 1 + i) % this._blochLen;
      trailPts[i] = project(this._blochX[idx], this._blochY[idx], this._blochZ[idx]);
    }
    const drawTrail = (frontPass) => {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 1; i < this._blochLen - 1; i++) {
        const pPrev = trailPts[i - 1];
        const pCurr = trailPts[i];
        const pNext = trailPts[i + 1];
        const isFront = pCurr.z >= 0;
        if (isFront !== frontPass) continue;
        const age = i / this._blochLen;
        const alpha = age * age * (frontPass ? 0.90 : 0.30);
        const mx0 = (pPrev.x + pCurr.x) * 0.5;
        const my0 = (pPrev.y + pCurr.y) * 0.5;
        const mx1 = (pCurr.x + pNext.x) * 0.5;
        const my1 = (pCurr.y + pNext.y) * 0.5;
        ctx.strokeStyle = age > 0.62
          ? `rgba(34, 211, 238, ${alpha.toFixed(3)})`
          : `rgba(192, 132, 252, ${alpha.toFixed(3)})`;
        ctx.lineWidth = (0.9 + age * 3.2) * (frontPass ? 1 : 0.72);
        ctx.beginPath();
        ctx.moveTo(mx0, my0);
        ctx.quadraticCurveTo(pCurr.x, pCurr.y, mx1, my1);
        ctx.stroke();
      }
      ctx.restore();
    };
    drawTrail(false);

    // 6. Glowing 3D State Vector Arrow |ψ⟩
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const vecG = ctx.createLinearGradient(origin.x, origin.y, tip.x, tip.y);
    vecG.addColorStop(0, 'rgba(167, 139, 250, 0.75)');
    vecG.addColorStop(1, '#67e8f9');
    ctx.strokeStyle = vecG;
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(origin.x, origin.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.stroke();

    // Arrowhead cone at tip
    const ang = Math.atan2(tip.y - origin.y, tip.x - origin.x);
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(tip.x - Math.cos(ang - 0.32) * 12, tip.y - Math.sin(ang - 0.32) * 12);
    ctx.lineTo(tip.x - Math.cos(ang + 0.32) * 12, tip.y - Math.sin(ang + 0.32) * 12);
    ctx.closePath();
    ctx.fill();

    // Luminous qubit state bloom
    const tipG = ctx.createRadialGradient(tip.x, tip.y, 0, tip.x, tip.y, 20 + this.energy * 18);
    tipG.addColorStop(0, '#ffffff');
    tipG.addColorStop(0.35, 'rgba(34, 211, 238, 0.85)');
    tipG.addColorStop(1, 'rgba(34, 211, 238, 0)');
    ctx.fillStyle = tipG;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, 20 + this.energy * 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 7. Front-Hemisphere Geodesic Graticule, Front Trajectory & Fresnel Glass Shell
    for (const lc of latCurves) {
      drawSphereCurve(lc.arr, true, lc.deg === 0 ? 'rgba(56, 189, 248, 0.62)' : 'rgba(167, 139, 250, 0.30)', lc.deg === 0 ? 2.1 : 1.1);
    }
    for (const mc of lonCurves) {
      drawSphereCurve(mc.arr, true, 'rgba(167, 139, 250, 0.24)', 1.0);
    }
    // Crisp degree tick marks along the front equator
    for (let t = 0; t < 36; t++) {
      const a = (t / 36) * Math.PI * 2;
      const p0 = project(Math.cos(a) * 0.96, 0, Math.sin(a) * 0.96);
      const p1 = project(Math.cos(a) * 1.02, 0, Math.sin(a) * 1.02);
      if (p0.z < 0) continue;
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
      ctx.lineWidth = t % 3 === 0 ? 1.6 : 0.9;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    drawTrail(true);

    // Outer glass Fresnel rim + curved upper-left specular reflection highlight
    ctx.save();
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.42)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(cx, scy, sphereR * 1.03, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, scy, sphereR * 0.95, Math.PI * 1.12, Math.PI * 1.40);
    ctx.stroke();
    ctx.restore();

    // 8. Crisp 3D Basis Ket Labels (sorted & radially offset so they never clip)
    ctx.save();
    ctx.font = '700 12px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const ax of axes) {
      const p = project(...ax.v);
      const pEnd = project(ax.v[0] * 0.85, ax.v[1] * 0.85, ax.v[2] * 0.85);
      const alpha = p.z > -0.2 ? 0.94 : 0.45;
      ctx.fillStyle = ax.col;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(pEnd.x, pEnd.y, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f1f5f9';
      ctx.fillText(ax.label, p.x, p.y);
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 4. LIGO 4KM LASER INTERFEROMETER — 3D Perspective Warped Spacetime Lattice,
  //    Architectural Blast-Enclosure Beamlines, 45° Beam Splitter & Suspended Mirrors
  // ---------------------------------------------------------------------------
  _drawLigoInterferometer(ctx, w, h, cx, cy, R) {
    // 1. Deep Night Observatory Sky + Binary Black Hole Inspiral Horizon Wavefront
    const skyG = ctx.createLinearGradient(0, 0, 0, h);
    skyG.addColorStop(0, '#020510');
    skyG.addColorStop(0.36, '#071024');
    skyG.addColorStop(0.58, '#050b18');
    skyG.addColorStop(1, '#02040a');
    ctx.fillStyle = skyG;
    ctx.fillRect(0, 0, w, h);
    this._drawStars(ctx, w, h, 0.72);

    // Distant cosmic binary black-hole inspiral source in upper-right sky
    const srcX = cx + w * 0.24;
    const srcY = h * 0.17;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let wv = 0; wv < 5; wv++) {
      const phase = ((this.time * 0.55 + wv * 0.2) % 1);
      const wr = 18 + phase * R * 0.78;
      ctx.strokeStyle = `rgba(99, 102, 241, ${((1 - phase) * (0.28 + this.bass * 0.24)).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(srcX, srcY, wr * 1.35, wr * 0.48, -0.22, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Orbiting binary merger dots
    const binA = this.time * 4.2;
    for (const s of [-1, 1]) {
      const bx = srcX + Math.cos(binA) * 9 * s;
      const by = srcY + Math.sin(binA) * 4 * s;
      const bg = ctx.createRadialGradient(bx, by, 0, bx, by, 10);
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(0.4, 'rgba(165, 180, 252, 0.85)');
      bg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(bx, by, 10, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Isometric / Perspective 3D Ground Plane Projection
    // Corner Station LVEA at (u=0, v=0); X-Arm along +u (0..1); Y-Arm along +v (0..1)
    const originX = cx;
    const originY = h * 0.78;
    const strainAmp = 0.032 + this.bass * 0.055;
    const wavePhase = this.time * 3.4;

    const projectGround = (u, v, zLift = 0) => {
      // Quadrupole gravitational wave strain (h_+ stretches u while squeezing v!)
      const rDist = Math.hypot(u - 0.35, v - 0.35);
      const wave = Math.sin(rDist * 9.5 - wavePhase);
      const du = u * strainAmp * wave;
      const dv = -v * strainAmp * wave;
      const uu = u + du;
      const vv = v + dv;
      const depth = uu + vv; // increases away from viewer toward horizon
      const persp = 1 / (1 + depth * 0.56);
      const sx = originX + (uu - vv) * w * 0.44 * persp;
      const sy = originY - depth * h * 0.38 * persp - zLift * h * 0.35 * persp;
      return { x: sx, y: sy, s: persp, wave };
    };

    // 2. Warped 3D Quadrupole Spacetime Metric Lattice across the Observatory Plain
    const gridN = 20;
    const minG = -0.35, maxG = 1.42;
    ctx.save();
    for (let i = 0; i <= gridN; i++) {
      const f = minG + (i / gridN) * (maxG - minG);
      // Lines of constant u
      ctx.beginPath();
      for (let j = 0; j <= gridN; j++) {
        const g = minG + (j / gridN) * (maxG - minG);
        const rippleZ = Math.sin(Math.hypot(f - 0.35, g - 0.35) * 9.5 - wavePhase) * (0.018 + this.bass * 0.035);
        const p = projectGround(f, g, rippleZ);
        if (j === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      }
      const b = this.bands[i % 32];
      ctx.strokeStyle = `rgba(56, 189, 248, ${(0.09 + b * 0.14).toFixed(3)})`;
      ctx.lineWidth = 1.0;
      ctx.stroke();

      // Lines of constant v
      ctx.beginPath();
      for (let j = 0; j <= gridN; j++) {
        const g = minG + (j / gridN) * (maxG - minG);
        const rippleZ = Math.sin(Math.hypot(g - 0.35, f - 0.35) * 9.5 - wavePhase) * (0.018 + this.bass * 0.035);
        const p = projectGround(g, f, rippleZ);
        if (j === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = `rgba(99, 102, 241, ${(0.09 + b * 0.14).toFixed(3)})`;
      ctx.stroke();
    }
    ctx.restore();

    // 3. Architectural 4km Concrete Blast-Enclosure Beamlines + Flange Ribs + Standing-Wave Lasers
    const drawArm = (isXArm) => {
      const p0 = projectGround(isXArm ? 0.08 : 0, isXArm ? 0 : 0.08, 0.035);
      const p1 = projectGround(isXArm ? 1.02 : 0, isXArm ? 0 : 1.02, 0.035);
      const g0 = projectGround(isXArm ? 0.08 : 0, isXArm ? 0 : 0.08, 0.0);
      const g1 = projectGround(isXArm ? 1.02 : 0, isXArm ? 0 : 1.02, 0.0);

      // Ground concrete slab shadow beneath beamline enclosure
      ctx.strokeStyle = 'rgba(2, 6, 16, 0.72)';
      ctx.lineWidth = 22;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(g0.x, g0.y + 4);
      ctx.lineTo(g1.x, g1.y + 2);
      ctx.stroke();

      // Tapered concrete & brushed steel blast-enclosure tube (drawn in perspective segments)
      const segs = 18;
      for (let s = 0; s < segs; s++) {
        const t0 = 0.08 + (s / segs) * 0.94;
        const t1 = 0.08 + ((s + 1) / segs) * 0.94;
        const a = projectGround(isXArm ? t0 : 0, isXArm ? 0 : t0, 0.036);
        const b = projectGround(isXArm ? t1 : 0, isXArm ? 0 : t1, 0.036);
        const tubeW = 24 * ((a.s + b.s) * 0.5);

        // Outer metallic vacuum housing wall
        ctx.strokeStyle = s % 2 === 0 ? 'rgba(51, 65, 85, 0.82)' : 'rgba(30, 41, 59, 0.86)';
        ctx.lineWidth = tubeW;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();

        // Top specular ridge along vacuum cylinder
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
        ctx.lineWidth = Math.max(1.2, tubeW * 0.14);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y - tubeW * 0.34);
        ctx.lineTo(b.x, b.y - tubeW * 0.34);
        ctx.stroke();

        // Cutaway dark-glass window channel revealing the internal laser cavity
        ctx.strokeStyle = 'rgba(4, 14, 24, 0.90)';
        ctx.lineWidth = tubeW * 0.42;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();

        // Expansion-joint steel flange ring at segment boundary
        ctx.strokeStyle = 'rgba(203, 213, 225, 0.48)';
        ctx.lineWidth = 2.0 * a.s;
        ctx.beginPath();
        ctx.moveTo(a.x - tubeW * 0.32, a.y - tubeW * 0.54);
        ctx.lineTo(a.x + tubeW * 0.32, a.y + tubeW * 0.54);
        ctx.stroke();
      }

      // 1064nm Fabry-Pérot Standing-Wave Laser Beam inside Vacuum Tube
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(16, 185, 129, ${(0.35 + this.energy * 0.42).toFixed(3)})`;
      ctx.lineWidth = 8.5;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();

      ctx.strokeStyle = '#a7f3d0';
      ctx.lineWidth = 2.4 + this.energy * 1.8;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();

      // Standing-wave optical interference antinode pulses racing along the 4km cavity
      for (let n = 0; n < 14; n++) {
        const u = 0.12 + (n / 14) * 0.86;
        const np = projectGround(isXArm ? u : 0, isXArm ? 0 : u, 0.036);
        const b = this.bands[(n * 2 + (isXArm ? 0 : 1)) % 32];
        const pulse = 0.5 + 0.5 * Math.sin(u * 26 - this.time * (isXArm ? 7.5 : -7.5));
        const pr = (3.5 + b * 7.5 * pulse) * np.s;
        const ng = ctx.createRadialGradient(np.x, np.y, 0, np.x, np.y, pr * 2.1);
        ng.addColorStop(0, '#ffffff');
        ng.addColorStop(0.4, `rgba(52, 211, 153, ${(0.55 + b * 0.4).toFixed(3)})`);
        ng.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = ng;
        ctx.beginPath();
        ctx.arc(np.x, np.y, pr * 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Suspended Quadruple-Pendulum End Test-Mass Station (ETMX / ETMY)
      const endP = projectGround(isXArm ? 1.04 : 0, isXArm ? 0 : 1.04, 0.036);
      const sw = 28 * endP.s;
      const sh = 38 * endP.s;
      ctx.save();
      // Stainless isolation chamber frame
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.62)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(endP.x - sw, endP.y - sh, sw * 2, sh * 1.45, 5);
      ctx.fill();
      ctx.stroke();

      // Silica suspension fibers holding the glowing fused-silica test-mass mirror
      const osc = Math.sin(wavePhase) * (isXArm ? 1 : -1) * (2.5 + this.bass * 4.5);
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.65)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(endP.x - sw * 0.38, endP.y - sh * 0.82);
      ctx.lineTo(endP.x - sw * 0.34 + osc, endP.y - sh * 0.1);
      ctx.moveTo(endP.x + sw * 0.38, endP.y - sh * 0.82);
      ctx.lineTo(endP.x + sw * 0.34 + osc, endP.y - sh * 0.1);
      ctx.stroke();

      // Coated sapphire/quartz end mirror cylinder
      const mG = ctx.createLinearGradient(endP.x - 10, endP.y - 12, endP.x + 10, endP.y + 12);
      mG.addColorStop(0, '#e0f2fe');
      mG.addColorStop(0.5, '#38bdf8');
      mG.addColorStop(1, '#1e3a8a');
      ctx.fillStyle = mG;
      ctx.beginPath();
      ctx.ellipse(endP.x + osc, endP.y, sw * 0.44, sh * 0.28, isXArm ? -0.35 : 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    };

    drawArm(true);
    drawArm(false);

    // 4. Central Corner Station (LVEA) Octagonal Vacuum Chamber & 45° Dichroic Beam Splitter
    const cP = projectGround(0, 0, 0.036);
    const chR = R * 0.21;
    ctx.save();
    // Chamber steel base shadow
    ctx.fillStyle = 'rgba(2, 6, 16, 0.78)';
    ctx.beginPath();
    ctx.ellipse(cP.x, cP.y + chR * 0.42, chR * 1.18, chR * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();

    // Glass-domed octagonal central vacuum chamber
    const domeG = ctx.createRadialGradient(cP.x - chR * 0.28, cP.y - chR * 0.32, 4, cP.x, cP.y, chR * 1.05);
    domeG.addColorStop(0, 'rgba(30, 58, 108, 0.62)');
    domeG.addColorStop(0.68, 'rgba(15, 23, 42, 0.84)');
    domeG.addColorStop(1, 'rgba(56, 189, 248, 0.36)');
    ctx.fillStyle = domeG;
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
      const px = cP.x + Math.cos(a) * chR;
      const py = cP.y + Math.sin(a) * chR * 0.74;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.65)';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // 45° Optical Quartz Beam Splitter Plate catching the green laser intersection
    ctx.globalCompositeOperation = 'lighter';
    const splG = ctx.createRadialGradient(cP.x, cP.y, 0, cP.x, cP.y, chR * 0.65);
    splG.addColorStop(0, '#ffffff');
    splG.addColorStop(0.35, 'rgba(52, 211, 153, 0.72)');
    splG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = splG;
    ctx.beginPath();
    ctx.arc(cP.x, cP.y, chR * 0.65, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(cP.x - chR * 0.36, cP.y + chR * 0.14);
    ctx.lineTo(cP.x + chR * 0.36, cP.y - chR * 0.14);
    ctx.stroke();

    // Precision Chirp Strain Fringe Readout Ribbon along bottom center
    const waveW = Math.min(w * 0.44, 420);
    const wy = h * 0.915;
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i <= 96; i++) {
      const u = i / 96;
      const sx = cx - waveW * 0.5 + u * waveW;
      const env = Math.sin(u * Math.PI);
      const chirp = Math.sin(u * u * 34 - this.time * 8.5) * env * (8 + this.bass * 18 + this.bands[i % 32] * 12);
      if (i === 0) ctx.moveTo(sx, wy + chirp); else ctx.lineTo(sx, wy + chirp);
    }
    ctx.stroke();
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 5. BOSE-EINSTEIN CONDENSATE — Ultra-Cold Magneto-Optical Trap (MOT)
  //    UHV Chamber, 6 Counter-Propagating Cooling Lasers & Abrikosov Vortex Lattice
  // ---------------------------------------------------------------------------
  _drawBoseEinstein(ctx, w, h, cx, cy, R) {
    // 1. Dark Cryogenic Optical Lab Backdrop
    const bgG = ctx.createRadialGradient(cx, cy, R * 0.08, cx, cy, Math.max(w, h) * 0.78);
    bgG.addColorStop(0, '#0a162c');
    bgG.addColorStop(0.50, '#040814');
    bgG.addColorStop(1, '#010308');
    ctx.fillStyle = bgG;
    ctx.fillRect(0, 0, w, h);

    const portR = R * 1.04;

    // 2. Machined Anodized Titanium Octagonal UHV Science Chamber Flange
    ctx.save();
    const flOut = portR * 1.24;
    const flG = ctx.createLinearGradient(cx - flOut, cy - flOut, cx + flOut, cy + flOut);
    flG.addColorStop(0, '#334155');
    flG.addColorStop(0.45, '#1e293b');
    flG.addColorStop(1, '#0f172a');
    ctx.fillStyle = flG;
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
      const px = cx + Math.cos(a) * flOut;
      const py = cy + Math.sin(a) * flOut;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Inner dark cryogenic viewport recess
    const vpG = ctx.createRadialGradient(cx, cy, portR * 0.1, cx, cy, portR);
    vpG.addColorStop(0, '#07152e');
    vpG.addColorStop(0.76, '#030816');
    vpG.addColorStop(1, '#01030a');
    ctx.fillStyle = vpG;
    ctx.beginPath();
    ctx.arc(cx, cy, portR, 0, Math.PI * 2);
    ctx.fill();

    // 16 Socket-head flange bolts around the UHV viewport perimeter
    for (let b = 0; b < 16; b++) {
      const a = (b / 16) * Math.PI * 2;
      const bx = cx + Math.cos(a) * (portR * 1.11);
      const by = cy + Math.sin(a) * (portR * 1.11);
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.arc(bx, by, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(bx, by, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Clip interior optical trap phenomena cleanly to the circular sapphire viewport
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, portR * 0.99, 0, Math.PI * 2);
    ctx.clip();

    // 3. Upper & Lower Copper-Wound Helmholtz Magnetic Trap Coils + Flux Lines
    for (const dir of [-1, 1]) {
      const coilY = cy + dir * portR * 0.74;
      const cg = ctx.createLinearGradient(cx - portR * 0.56, coilY, cx + portR * 0.56, coilY);
      cg.addColorStop(0, '#451a03');
      cg.addColorStop(0.35, '#b45309');
      cg.addColorStop(0.55, '#f59e0b');
      cg.addColorStop(1, '#451a03');
      ctx.strokeStyle = cg;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.ellipse(cx, coilY, portR * 0.54, portR * 0.13, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(254, 215, 170, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Magnetic quadrupole field lines curving between the Helmholtz coils
    ctx.strokeStyle = `rgba(99, 102, 241, ${(0.18 + this.mid * 0.18).toFixed(3)})`;
    ctx.lineWidth = 1.2;
    for (let fl = -3; fl <= 3; fl++) {
      if (fl === 0) continue;
      const spread = fl * portR * 0.24;
      ctx.beginPath();
      ctx.moveTo(cx + fl * portR * 0.08, cy - portR * 0.74);
      ctx.bezierCurveTo(
        cx + spread * 1.35, cy - portR * 0.30,
        cx + spread * 1.35, cy + portR * 0.30,
        cx + fl * portR * 0.08, cy + portR * 0.74,
      );
      ctx.stroke();
    }

    // 4. Six Counter-Propagating Optical Molasses Cooling Lasers (780nm Rubidium-87 Red + Cyan Trap)
    ctx.globalCompositeOperation = 'lighter';
    const laserAngles = [0, Math.PI / 3, (2 * Math.PI) / 3, Math.PI, (4 * Math.PI) / 3, (5 * Math.PI) / 3];
    for (let i = 0; i < 6; i++) {
      const a = laserAngles[i];
      const b = this.bands[(i * 5) % 32];
      const lx = cx + Math.cos(a) * portR;
      const ly = cy + Math.sin(a) * portR;
      const isTrap = i % 2 === 0;
      const beamG = ctx.createLinearGradient(lx, ly, cx, cy);
      beamG.addColorStop(0, isTrap ? `rgba(244, 63, 94, ${(0.34 + b * 0.28).toFixed(3)})` : `rgba(56, 189, 248, ${(0.28 + b * 0.26).toFixed(3)})`);
      beamG.addColorStop(0.75, isTrap ? 'rgba(251, 113, 133, 0.14)' : 'rgba(125, 211, 252, 0.14)');
      beamG.addColorStop(1, 'rgba(255,255,255,0.02)');
      ctx.strokeStyle = beamG;
      ctx.lineWidth = 7 + b * 6;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(cx, cy);
      ctx.stroke();

      // Razor inner laser core
      ctx.strokeStyle = isTrap ? 'rgba(254, 205, 211, 0.65)' : 'rgba(224, 242, 254, 0.65)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(cx, cy);
      ctx.stroke();
    }

    // 5. Thermal Atomic Halo + Dense Coherent Thomas-Fermi Superfluid Condensate Cloud
    const condR = R * (0.64 + this.bass * 0.05);
    // Warm violet outer thermal atomic cloud
    const thermG = ctx.createRadialGradient(cx, cy, condR * 0.4, cx, cy, condR * 1.42);
    thermG.addColorStop(0, 'rgba(99, 102, 241, 0.28)');
    thermG.addColorStop(0.55, 'rgba(139, 92, 246, 0.16)');
    thermG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = thermG;
    ctx.beginPath();
    ctx.arc(cx, cy, condR * 1.42, 0, Math.PI * 2);
    ctx.fill();

    // Dense icy-cyan/pearl coherent Bose-Einstein condensate droplet
    const becG = ctx.createRadialGradient(cx, cy, condR * 0.04, cx, cy, condR);
    becG.addColorStop(0, `rgba(224, 249, 255, ${(0.82 + this.energy * 0.16).toFixed(3)})`);
    becG.addColorStop(0.45, `rgba(56, 189, 248, ${(0.64 + this.energy * 0.22).toFixed(3)})`);
    becG.addColorStop(0.82, `rgba(37, 99, 235, ${(0.34 + this.bass * 0.18).toFixed(3)})`);
    becG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = becG;
    ctx.beginPath();
    ctx.arc(cx, cy, condR, 0, Math.PI * 2);
    ctx.fill();

    // 6. Rotating Abrikosov Quantized Vortex Lattice (Authentic Dark Density Pinhole Cores + Superfluid Swirl Rings!)
    const rot = this.orbitPhase * 0.58;
    const cosR = Math.cos(rot), sinR = Math.sin(rot);
    const spacing = condR * 0.215;

    for (let i = 0; i < this._becVortices.length; i++) {
      const v = this._becVortices[i];
      const rx = (v.hx * cosR - v.hy * sinR) * spacing;
      const ry = (v.hx * sinR + v.hy * cosR) * spacing;
      const px = cx + rx;
      const py = cy + ry;
      const b = this.bands[i % 32];
      const radialFade = Math.max(0.18, 1 - (v.dist / 4.2));
      const coreR = (3.4 + b * 3.8) * (0.75 + radialFade * 0.45);

      // Dark quantized superfluid core pinhole (authentic zero-density phase singularity!)
      ctx.globalCompositeOperation = 'source-over';
      const darkG = ctx.createRadialGradient(px, py, 0, px, py, coreR * 1.45);
      darkG.addColorStop(0, `rgba(3, 12, 32, ${(0.92 * radialFade).toFixed(3)})`);
      darkG.addColorStop(0.55, `rgba(7, 25, 62, ${(0.58 * radialFade).toFixed(3)})`);
      darkG.addColorStop(1, 'rgba(7, 25, 62, 0)');
      ctx.fillStyle = darkG;
      ctx.beginPath();
      ctx.arc(px, py, coreR * 1.45, 0, Math.PI * 2);
      ctx.fill();

      // Bright quantized circulation streamline halo spinning around each vortex core
      ctx.globalCompositeOperation = 'lighter';
      const spin = this.time * 4.2 + v.phase;
      ctx.strokeStyle = `rgba(186, 230, 253, ${(0.48 * radialFade + b * 0.36).toFixed(3)})`;
      ctx.lineWidth = 1.4 + b * 1.2;
      ctx.beginPath();
      ctx.arc(px, py, coreR * 1.55, spin, spin + Math.PI * 1.45);
      ctx.stroke();

      ctx.strokeStyle = `rgba(165, 180, 252, ${(0.28 * radialFade).toFixed(3)})`;
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.arc(px, py, coreR * 2.15, spin + Math.PI, spin + Math.PI * 2.2);
      ctx.stroke();
    }

    ctx.restore(); // end circular viewport clip

    // 7. Machined Sapphire Viewport Bezel & Curved Anti-Reflective Glass Sheen
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.58)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(cx, cy, portR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(186, 230, 253, 0.22)';
    ctx.lineWidth = 5.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, portR * 0.93, Math.PI * 1.12, Math.PI * 1.38);
    ctx.stroke();
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 6. COSMIC WEB — Millennium Simulation Void-Clustered Dark Matter Web,
  //    Multi-Strand Braided Baryonic Filaments, Infall Streams & Superclusters
  // ---------------------------------------------------------------------------
  _drawCosmicWeb(ctx, w, h, cx, cy, R) {
    // 1. Deep Cosmological Background with Void Depth Contrast
    const bgG = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, Math.max(w, h) * 0.85);
    bgG.addColorStop(0, '#090617');
    bgG.addColorStop(0.55, '#04030c');
    bgG.addColorStop(1, '#010105');
    ctx.fillStyle = bgG;
    ctx.fillRect(0, 0, w, h);

    // 2. 180 Deep-Field Distant Spiral & Elliptical Background Galaxies
    for (let g = 0; g < this._webGalaxies.length; g++) {
      const gal = this._webGalaxies[g];
      ctx.save();
      ctx.translate(gal.x * w, gal.y * h);
      ctx.rotate(gal.rot);
      ctx.fillStyle = `rgba(${gal.hue}, ${gal.a.toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, gal.rx, gal.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Compute live gently drifting positions for the 44 supercluster nodes
    const live = new Array(this._webNodes.length);
    for (let i = 0; i < this._webNodes.length; i++) {
      const n = this._webNodes[i];
      const drift = 8 * n.z;
      live[i] = {
        x: n.x * w + Math.sin(this.time * 0.22 + n.phase) * drift,
        y: n.y * h + Math.cos(this.time * 0.19 + n.phase * 1.3) * drift,
        z: n.z,
        mass: n.mass,
        b: this.bands[n.band],
        warm: n.warm,
        sats: n.sats,
      };
    }

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // 3. Multi-Strand Curved Dark-Matter & Warm-Hot Intergalactic Gas Filaments
    for (let e = 0; e < this._webEdges.length; e++) {
      const edge = this._webEdges[e];
      const a = live[edge.i];
      const b = live[edge.j];
      const depth = (a.z + b.z) * 0.5;
      const bv = (a.b + b.b) * 0.5;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = -dy / dist;
      const ny = dx / dist;
      const bendPx = edge.bend * Math.min(w, h) + Math.sin(this.time * 0.45 + edge.phase) * 7;
      const mx = (a.x + b.x) * 0.5 + nx * bendPx;
      const my = (a.y + b.y) * 0.5 + ny * bendPx;

      // Pass A: Wide translucent purple/indigo dark-matter halo sheath
      ctx.strokeStyle = `rgba(99, 60, 214, ${(0.075 * depth + bv * 0.11).toFixed(3)})`;
      ctx.lineWidth = (9 + edge.strength * 14 + bv * 8) * depth;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(mx, my, b.x, b.y);
      ctx.stroke();

      // Pass B: Dual braided baryonic plasma tendrils (warm amber/magenta & ionized blue-violet)
      for (const strand of [-1, 1]) {
        const smx = mx + nx * strand * (5.5 + edge.strength * 6) * depth;
        const smy = my + ny * strand * (5.5 + edge.strength * 6) * depth;
        const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
        if (strand < 0) {
          grad.addColorStop(0, `rgba(251, 191, 36, ${(0.18 * depth + bv * 0.34).toFixed(3)})`);
          grad.addColorStop(0.5, `rgba(217, 70, 239, ${(0.16 * depth + bv * 0.28).toFixed(3)})`);
          grad.addColorStop(1, `rgba(168, 85, 247, ${(0.18 * depth + bv * 0.32).toFixed(3)})`);
        } else {
          grad.addColorStop(0, `rgba(129, 140, 248, ${(0.14 * depth + bv * 0.28).toFixed(3)})`);
          grad.addColorStop(0.5, `rgba(56, 189, 248, ${(0.16 * depth + bv * 0.26).toFixed(3)})`);
          grad.addColorStop(1, `rgba(192, 132, 252, ${(0.14 * depth + bv * 0.28).toFixed(3)})`);
        }
        ctx.strokeStyle = grad;
        ctx.lineWidth = (1.1 + edge.strength * 1.9 + bv * 1.8) * depth;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(smx, smy, b.x, b.y);
        ctx.stroke();
      }

      // Pass C: Luminous Gravitational-Infall Matter Streams Flowing into Superclusters
      const pCount = edge.strength > 0.7 ? 3 : 2;
      for (let p = 0; p < pCount; p++) {
        let u = (this.time * (0.14 + bv * 0.16) + edge.phase + p / pCount) % 1;
        if (edge.flowDir < 0) u = 1 - u;
        const inv = 1 - u;
        const px = inv * inv * a.x + 2 * inv * u * mx + u * u * b.x;
        const py = inv * inv * a.y + 2 * inv * u * my + u * u * b.y;
        const pr = (1.6 + bv * 2.2) * depth;
        ctx.fillStyle = `rgba(255, 244, 214, ${(0.42 + bv * 0.45).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 4. Galaxy Supercluster Nodes: X-Ray Halo, Accretion Shock Fronts & Satellite Galaxies
    for (let i = 0; i < live.length; i++) {
      const n = live[i];
      const baseR = (10 + n.mass * 28 + n.b * 22) * n.z;

      // Outer X-ray / dark-matter supercluster halo
      const haloG = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, baseR * 2.1);
      haloG.addColorStop(0, 'rgba(255, 251, 235, 0.94)');
      haloG.addColorStop(0.22, n.warm ? 'rgba(251, 191, 36, 0.72)' : 'rgba(192, 132, 252, 0.72)');
      haloG.addColorStop(0.55, n.warm ? 'rgba(217, 70, 239, 0.24)' : 'rgba(99, 102, 241, 0.24)');
      haloG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = haloG;
      ctx.beginPath();
      ctx.arc(n.x, n.y, baseR * 2.1, 0, Math.PI * 2);
      ctx.fill();

      // Accretion shock-front arcs around massive superclusters
      if (n.mass > 0.42) {
        ctx.strokeStyle = `rgba(253, 186, 116, ${(0.18 + n.b * 0.26).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(n.x, n.y, baseR * 1.15, n.phase, n.phase + 1.45);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(n.x, n.y, baseR * 1.28, n.phase + Math.PI, n.phase + Math.PI + 1.3);
        ctx.stroke();
      }

      // Orbiting miniature satellite galaxy disks inside the cluster halo
      for (const sat of n.sats) {
        const sa = sat.a + this.time * 0.14;
        const sx = n.x + Math.cos(sa) * sat.r * Math.min(w, h) * n.z;
        const sy = n.y + Math.sin(sa) * sat.r * Math.min(w, h) * n.z;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(sat.tilt);
        ctx.fillStyle = sat.warm ? 'rgba(254, 240, 138, 0.78)' : 'rgba(186, 230, 253, 0.75)';
        ctx.beginPath();
        ctx.ellipse(0, 0, 2.8 * n.z, 2.8 * sat.ecc * n.z, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 7. ITER TOKAMAK — True 3D Perspective Toroidal Cutaway, First-Wall Tungsten
  //    Blanket Armor Tiles, Ribbed Nb3Sn D-Coils, Central Solenoid & Helical D-T Plasma
  // ---------------------------------------------------------------------------
  _drawIterTokamak(ctx, w, h, cx, cy, R) {
    // 1. Industrial Reactor Hall Backdrop
    const bgG = ctx.createRadialGradient(cx, cy, R * 0.12, cx, cy, Math.max(w, h) * 0.80);
    bgG.addColorStop(0, '#190c20');
    bgG.addColorStop(0.42, '#090b16');
    bgG.addColorStop(1, '#020308');
    ctx.fillStyle = bgG;
    ctx.fillRect(0, 0, w, h);

    // 3D Torus Projection Parameters (tilted elevated view looking down into the cutaway vessel)
    const majorR = R * 0.88;
    const minorR = R * 0.42;
    const pitch = 0.44 + Math.sin(this.time * 0.25) * 0.03;
    const cosP = Math.cos(pitch), sinP = Math.sin(pitch);
    const camZ = 4.2;

    // Project a point on the D-shaped ITER torus: phi = toroidal angle, theta = poloidal angle
    const projTorus = (phi, theta, rScale = 1.0, elongation = 1.38, triangularity = 0.34) => {
      const a = minorR * rScale;
      // Authentic Miller D-shaped plasma/chamber cross-section
      const rad = majorR + a * Math.cos(theta + triangularity * Math.sin(theta));
      const y3 = a * elongation * Math.sin(theta);
      const x3 = rad * Math.cos(phi);
      const z3 = rad * Math.sin(phi);
      // Tilt camera by pitch around X axis
      const ry = y3 * cosP - z3 * sinP;
      const rz = y3 * sinP + z3 * cosP;
      const persp = camZ / (camZ - (rz / R) * 0.82);
      return {
        x: cx + x3 * persp,
        y: cy - ry * persp,
        z: rz,
        s: persp,
      };
    };

    const drawTorusCoil = (phi, isBack) => {
      const steps = 56;
      const outer = [];
      const inner = [];
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (let i = 0; i <= steps; i++) {
        const th = (i / steps) * Math.PI * 2;
        const po = projTorus(phi, th, 1.20, 1.44, 0.35);
        const pi = projTorus(phi, th, 1.05, 1.38, 0.34);
        outer.push(po);
        inner.push(pi);
        if (po.x < minX) minX = po.x;
        if (po.x > maxX) maxX = po.x;
        if (po.y < minY) minY = po.y;
        if (po.y > maxY) maxY = po.y;
      }
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        if (i === 0) ctx.moveTo(outer[i].x, outer[i].y); else ctx.lineTo(outer[i].x, outer[i].y);
      }
      for (let i = steps; i >= 0; i--) {
        ctx.lineTo(inner[i].x, inner[i].y);
      }
      ctx.closePath();
      const cg = ctx.createLinearGradient(minX, minY, maxX, maxY);
      if (isBack) {
        cg.addColorStop(0, 'rgba(22, 30, 46, 0.78)');
        cg.addColorStop(0.5, 'rgba(34, 44, 64, 0.72)');
        cg.addColorStop(1, 'rgba(15, 22, 36, 0.80)');
      } else {
        cg.addColorStop(0, 'rgba(38, 50, 72, 0.94)');
        cg.addColorStop(0.45, 'rgba(20, 28, 44, 0.96)');
        cg.addColorStop(0.82, 'rgba(54, 34, 62, 0.92)'); // magenta plasma bounce on inner steel bevel
        cg.addColorStop(1, 'rgba(15, 23, 38, 0.95)');
      }
      ctx.fillStyle = cg;
      ctx.fill();
      ctx.strokeStyle = isBack ? 'rgba(100, 116, 139, 0.32)' : 'rgba(148, 163, 184, 0.48)';
      ctx.lineWidth = isBack ? 1.0 : 1.4;
      ctx.stroke();

      // Subtle inner plasma-reflected rim highlight along inner D-coil lip
      if (!isBack) {
        ctx.strokeStyle = `rgba(244, 114, 182, ${(0.24 + this.energy * 0.22).toFixed(3)})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          if (i === 0) ctx.moveTo(inner[i].x, inner[i].y); else ctx.lineTo(inner[i].x, inner[i].y);
        }
        ctx.stroke();
      }
      ctx.restore();
    };

    // 2. Back-Half Superconducting Toroidal Field (TF) D-Coils (sin(phi) < 0 -> behind center)
    const numCoils = 18;
    for (let c = 0; c < numCoils; c++) {
      const phi = (c / numCoils) * Math.PI * 2 + 0.17;
      if (Math.sin(phi) < 0) drawTorusCoil(phi, true);
    }

    // 3. Back-Half Interior Tungsten-Beryllium First-Wall Blanket Armor Tiles
    // (Visible inside the rear curve of the vacuum vessel, catching magenta-amber plasma bounce light!)
    const phiSegs = 28;
    const thSegs = 12;
    for (let i = 0; i < phiSegs; i++) {
      const phi0 = Math.PI + (i / phiSegs) * Math.PI; // back half: PI .. 2*PI
      const phi1 = Math.PI + ((i + 1) / phiSegs) * Math.PI;
      const b = this.bands[i % 32];
      for (let j = 0; j < thSegs; j++) {
        const th0 = -Math.PI * 0.62 + (j / thSegs) * Math.PI * 1.24;
        const th1 = -Math.PI * 0.62 + ((j + 1) / thSegs) * Math.PI * 1.24;
        const p00 = projTorus(phi0, th0, 1.02, 1.38, 0.34);
        const p10 = projTorus(phi1, th0, 1.02, 1.38, 0.34);
        const p11 = projTorus(phi1, th1, 1.02, 1.38, 0.34);
        const p01 = projTorus(phi0, th1, 1.02, 1.38, 0.34);

        const isDivertor = j <= 1;
        const shade = 0.45 + 0.55 * Math.cos(th0);
        const plasmaBounce = 0.18 + b * 0.34;
        ctx.fillStyle = isDivertor
          ? `rgba(${Math.round(52 + plasmaBounce * 90)}, ${Math.round(48 + plasmaBounce * 45)}, ${Math.round(68 + plasmaBounce * 55)}, 0.92)`
          : `rgba(${Math.round(28 + shade * 38 + plasmaBounce * 75)}, ${Math.round(32 + shade * 32 + plasmaBounce * 24)}, ${Math.round(48 + shade * 42 + plasmaBounce * 55)}, 0.88)`;
        ctx.beginPath();
        ctx.moveTo(p00.x, p00.y);
        ctx.lineTo(p10.x, p10.y);
        ctx.lineTo(p11.x, p11.y);
        ctx.lineTo(p01.x, p01.y);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = isDivertor ? 'rgba(251, 146, 60, 0.35)' : 'rgba(148, 163, 184, 0.22)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }

    // Helper to draw back or front half of the 3D Helical D-T Fusion Plasma Torus
    const drawFusionPlasmaHalf = (isFront) => {
      const phiStart = isFront ? 0.0 : Math.PI;
      const phiEnd = isFront ? Math.PI : Math.PI * 2;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Volumetric glowing D-shaped 150M-Kelvin plasma core (wide lush multi-layered glow shells!)
      const shells = [
        { yOff: 0.0, col: '190, 24, 93', w: 54, alpha: 0.14 + this.bass * 0.10 },
        { yOff: 0.04, col: '219, 39, 119', w: 38, alpha: 0.22 + this.energy * 0.14 },
        { yOff: -0.02, col: '244, 114, 182', w: 24, alpha: 0.30 + this.energy * 0.18 },
        { yOff: 0.0, col: '216, 180, 254', w: 13, alpha: 0.42 + this.energy * 0.22 },
        { yOff: 0.0, col: '248, 250, 252', w: 5.5, alpha: 0.72 + this.energy * 0.22 },
      ];
      for (const sh of shells) {
        ctx.strokeStyle = `rgba(${sh.col}, ${Math.min(0.95, sh.alpha).toFixed(3)})`;
        ctx.lineWidth = sh.w * (isFront ? 1.12 : 0.84);
        ctx.lineCap = 'round';
        ctx.beginPath();
        const steps = 56;
        for (let s = 0; s <= steps; s++) {
          const phi = phiStart + (s / steps) * (phiEnd - phiStart);
          const p = projTorus(phi, sh.yOff + Math.sin(phi * 2 + this.time * 2.4) * 0.06, 0.08);
          if (s === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }

      // 12 Tightly Confined Helical Magnetic Flux Lines (q=3 winding hugging the plasma body cleanly!)
      for (let f = 0; f < 12; f++) {
        const thOffset = (f / 12) * Math.PI * 2;
        const b = this.bands[(f * 2) % 32];
        const rFlux = 0.20 + (f % 3) * 0.11 + b * 0.04;
        ctx.strokeStyle = f % 3 === 0
          ? `rgba(125, 211, 252, ${(0.22 + b * 0.28).toFixed(3)})`
          : f % 2 === 0
            ? `rgba(249, 168, 212, ${(0.24 + b * 0.28).toFixed(3)})`
            : `rgba(254, 215, 170, ${(0.18 + b * 0.24).toFixed(3)})`;
        ctx.lineWidth = (0.85 + b * 0.85) * (isFront ? 1.10 : 0.75);
        ctx.beginPath();
        const steps = 64;
        for (let s = 0; s <= steps; s++) {
          const phi = phiStart + (s / steps) * (phiEnd - phiStart);
          const theta = thOffset + phi * 3.0 + this.orbitPhase * 3.6;
          const elmRipple = 1 + Math.sin(phi * 6 - this.time * 7.5 + f) * (0.03 + b * 0.05);
          const p = projTorus(phi, theta, rFlux * elmRipple, 1.32, 0.32);
          if (s === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }

      // Lower Divertor Exhaust Strike-Point Glow (warm tungsten-amber helium ash scrubbing arc)
      ctx.strokeStyle = `rgba(251, 146, 60, ${(0.22 + this.bass * 0.26).toFixed(3)})`;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      for (let s = 0; s <= 40; s++) {
        const phi = phiStart + (s / 40) * (phiEnd - phiStart);
        const p = projTorus(phi, -Math.PI * 0.52, 0.84, 1.38, 0.34);
        if (s === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      ctx.restore();
    };

    // 4. Back-Half D-T Fusion Plasma (properly behind Central Solenoid!)
    drawFusionPlasmaHalf(false);

    // 5. Towering Central Solenoid (CS) Cryogenic Steel Column
    const csTop = projTorus(Math.PI * 0.5, Math.PI * 0.5, 0, 1.0, 0);
    const csR = R * 0.31;
    const csH = R * 0.92;
    const csY0 = cy - csH * 0.54;
    const csY1 = cy + csH * 0.52;
    ctx.save();
    const csG = ctx.createLinearGradient(cx - csR, cy, cx + csR, cy);
    csG.addColorStop(0.00, '#4a1d3a'); // magenta plasma bounce on left edge
    csG.addColorStop(0.18, '#1e293b');
    csG.addColorStop(0.46, '#475569');
    csG.addColorStop(0.72, '#1e293b');
    csG.addColorStop(1.00, '#3b1d4a'); // plasma bounce on right edge
    ctx.fillStyle = csG;
    ctx.beginPath();
    ctx.moveTo(cx - csR, csY0);
    ctx.lineTo(cx - csR, csY1);
    ctx.ellipse(cx, csY1, csR, csR * 0.34, 0, Math.PI, 0, true);
    ctx.lineTo(cx + csR, csY0);
    ctx.ellipse(cx, csY0, csR, csR * 0.34, 0, 0, Math.PI, true);
    ctx.closePath();
    ctx.fill();

    // Horizontal stacked superconducting pancake-coil module bands on the solenoid column
    for (let k = 0; k < 7; k++) {
      const yy = csY0 + ((k + 0.6) / 7) * (csY1 - csY0);
      ctx.strokeStyle = k % 2 === 0 ? 'rgba(148, 163, 184, 0.34)' : 'rgba(244, 114, 182, 0.22)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(cx, yy, csR * 0.99, csR * 0.31, 0, 0, Math.PI);
      ctx.stroke();
    }
    // Top cap of central solenoid
    const capG = ctx.createRadialGradient(cx - csR * 0.2, csY0 - 4, 2, cx, csY0, csR);
    capG.addColorStop(0, '#64748b');
    capG.addColorStop(0.7, '#1e293b');
    capG.addColorStop(1, '#0f172a');
    ctx.fillStyle = capG;
    ctx.beginPath();
    ctx.ellipse(cx, csY0, csR, csR * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // Avoid unused warning on csTop
    if (csTop.s < 0) ctx.stroke();
    ctx.restore();

    // 6. Front-Half D-T Fusion Plasma (blazing cleanly in FRONT of the Central Solenoid!)
    drawFusionPlasmaHalf(true);

    // 7. Front Cutaway Flanking D-Coils (left & right architectural frame leaving center fusion chamber wide open!)
    for (let c = 0; c < numCoils; c++) {
      const phi = (c / numCoils) * Math.PI * 2 + 0.17;
      if (Math.sin(phi) >= 0 && Math.abs(Math.cos(phi)) > 0.78) {
        drawTorusCoil(phi, false);
      }
    }
  }

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);
    const cx = w * 0.5;
    const cy = h * 0.5;
    const R = Math.min(w, h) * 0.39;

    if (mode === 'qcos-dyson') {
      this._drawDysonMegastructure(ctx, w, h, cx, cy, R);
      return;
    }
    if (mode === 'qcos-gargantua') {
      this._drawGargantua(ctx, w, h, cx, cy, R);
      return;
    }
    if (mode === 'qcos-cern') {
      this._drawCernDetector(ctx, w, h, cx, cy, R);
      return;
    }
    if (mode === 'qcos-bloch') {
      this._drawBlochSphere(ctx, w, h, cx, cy, R);
      return;
    }
    if (mode === 'qcos-ligo') {
      this._drawLigoInterferometer(ctx, w, h, cx, cy, R);
      return;
    }
    if (mode === 'qcos-bec') {
      this._drawBoseEinstein(ctx, w, h, cx, cy, R);
      return;
    }
    if (mode === 'qcos-cosmicweb') {
      this._drawCosmicWeb(ctx, w, h, cx, cy, R);
      return;
    }
    if (mode === 'qcos-tokamak') {
      this._drawIterTokamak(ctx, w, h, cx, cy, R);
      return;
    }

    // Remaining deep-field nebula & pulsar visualizers (`qcos-crab`, `qcos-pulsar`)
    const bgG = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, Math.max(w, h) * 0.72);
    bgG.addColorStop(0, '#0a1020');
    bgG.addColorStop(0.55, '#040710');
    bgG.addColorStop(1, '#020307');
    ctx.fillStyle = bgG;
    ctx.fillRect(0, 0, w, h);
    this._drawStars(ctx, w, h, 0.78);

    if (mode === 'qcos-crab') {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.sin(this.time * 0.08) * 0.045);
      const nebR = Math.max(w, h) * (0.48 + this.bass * 0.05);
      const lobeDefs = [
        { ox: -0.22, oy: -0.14, r: 0.56, c0: 'rgba(234, 88, 12, 0.34)', c1: 'rgba(124, 45, 18, 0.14)' },
        { ox:  0.24, oy:  0.12, r: 0.58, c0: 'rgba(249, 115, 22, 0.30)', c1: 'rgba(153, 27, 27, 0.12)' },
        { ox: -0.16, oy:  0.18, r: 0.50, c0: 'rgba(190, 24, 93, 0.22)', c1: 'rgba(67, 20, 7, 0.08)' },
        { ox:  0.18, oy: -0.18, r: 0.48, c0: 'rgba(14, 165, 233, 0.32)', c1: 'rgba(30, 58, 138, 0.14)' },
        { ox:  0.00, oy:  0.00, r: 0.42, c0: 'rgba(125, 211, 252, 0.44)', c1: 'rgba(37, 99, 235, 0.18)' },
      ];
      ctx.globalCompositeOperation = 'screen';
      for (const lb of lobeDefs) {
        ctx.save();
        ctx.translate(lb.ox * nebR, lb.oy * nebR);
        ctx.rotate(-0.38);
        ctx.scale(lb.r * nebR * 1.15, lb.r * nebR * 0.85);
        const lg = ctx.createRadialGradient(0, 0, 0.04, 0, 0, 1);
        lg.addColorStop(0, lb.c0);
        lg.addColorStop(0.52, lb.c1);
        lg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.arc(0, 0, 1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      for (let f = 0; f < 18; f++) {
        const ang = (f / 18) * Math.PI * 2 + this.time * 0.025;
        const rr = R * (0.48 + (f % 4) * 0.18);
        const mx = Math.cos(ang + 0.32) * rr * 0.65;
        const my = Math.sin(ang + 0.32) * rr * 0.48;
        const ex = Math.cos(ang) * rr * 1.18;
        const ey = Math.sin(ang) * rr * 0.86;
        ctx.strokeStyle = f % 3 === 0 ? 'rgba(56, 189, 248, 0.16)' : f % 2 === 0 ? 'rgba(251, 146, 60, 0.22)' : 'rgba(244, 63, 94, 0.14)';
        ctx.lineWidth = 8 + (f % 3) * 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang - 0.18) * rr * 0.16, Math.sin(ang - 0.18) * rr * 0.12);
        ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.stroke();
      }
      ctx.restore();
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let p = 0; p < 16; p++) {
        const a = (p / 16) * Math.PI * 2 + this.orbitPhase * 0.12;
        const b = this.bands[p * 2];
        const dist = R * (0.28 + (p % 3) * 0.24) + b * 24;
        const px = cx + Math.cos(a) * dist * 1.25;
        const py = cy + Math.sin(a) * dist * 0.85;
        const rad = R * (0.34 + b * 0.24);
        const cg = ctx.createRadialGradient(px, py, 2, px, py, rad);
        const inner = p % 2 === 0 ? 'rgba(56, 189, 248, 0.16)' : 'rgba(249, 115, 22, 0.16)';
        cg.addColorStop(0, inner);
        cg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * Math.PI * 2 + this.orbitPhase * 0.15;
        const b = this.bands[i];
        const len = R * (0.48 + b * 0.92);
        const mx = cx + Math.cos(a + 0.35) * len * 0.58;
        const my = cy + Math.sin(a + 0.35) * len * 0.45;
        const ex = cx + Math.cos(a) * len * 1.15;
        const ey = cy + Math.sin(a) * len * 0.82;
        ctx.strokeStyle = i % 2 ? `rgba(251, 146, 60, ${(0.24 + b * 0.58).toFixed(3)})` : `rgba(56, 189, 248, ${(0.24 + b * 0.58).toFixed(3)})`;
        ctx.lineWidth = 1.4 + b * 2.8;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.stroke();
      }
      for (let r = 0; r < 3; r++) {
        ctx.strokeStyle = `rgba(186, 230, 253, ${(0.48 - r * 0.12 + this.bass * 0.25).toFixed(3)})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(cx, cy, R * (0.20 + r * 0.11 + this.bass * 0.06), R * (0.09 + r * 0.05), -0.45, 0, Math.PI * 2);
        ctx.stroke();
      }
      const coreG = ctx.createRadialGradient(cx, cy, 0, cx, cy, 26 + this.energy * 22);
      coreG.addColorStop(0, '#ffffff');
      coreG.addColorStop(0.35, 'rgba(125, 211, 252, 0.85)');
      coreG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = coreG;
      ctx.beginPath();
      ctx.arc(cx, cy, 26 + this.energy * 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(this.orbitPhase * 0.04);
      ctx.globalCompositeOperation = 'screen';
      const pNebR = Math.max(w, h) * (0.44 + this.energy * 0.05);
      for (const lobe of [
        { x: -0.20, y: -0.10, c: 'rgba(14, 165, 233, 0.20)' },
        { x:  0.22, y:  0.08, c: 'rgba(99, 102, 241, 0.18)' },
        { x:  0.00, y:  0.00, c: 'rgba(56, 189, 248, 0.22)' },
        { x: -0.08, y:  0.16, c: 'rgba(234, 88, 12, 0.10)' },
      ]) {
        ctx.save();
        ctx.translate(lobe.x * pNebR, lobe.y * pNebR);
        ctx.rotate(0.28);
        ctx.scale(pNebR * 0.72, pNebR * 0.48);
        const ng = ctx.createRadialGradient(0, 0, 0.04, 0, 0, 1);
        ng.addColorStop(0, lobe.c);
        ng.addColorStop(0.55, 'rgba(15, 23, 42, 0.08)');
        ng.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = ng;
        ctx.beginPath();
        ctx.arc(0, 0, 1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let l = 1; l <= 5; l++) {
        const b = this.bands[l * 5];
        const rx2 = R * (0.18 + l * 0.15) + b * 16;
        const ry2 = R * (0.22 + l * 0.12);
        ctx.strokeStyle = `rgba(56, 189, 248, ${(0.18 + b * 0.42).toFixed(3)})`;
        ctx.lineWidth = 1.2 + b * 2;
        ctx.beginPath();
        ctx.ellipse(cx - rx2 * 0.88, cy, rx2, ry2, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(cx + rx2 * 0.88, cy, rx2, ry2, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      const jetAngle = this.orbitPhase * 2.2;
      for (const s of [-1, 1]) {
        const a = jetAngle + (s < 0 ? Math.PI : 0);
        const len = Math.max(w, h) * (0.46 + this.bass * 0.25);
        const jetLayers = [
          { spread: 0.22, a0: 0.20, a1: 0.11, col: '99, 102, 241' },
          { spread: 0.12, a0: 0.46, a1: 0.24, col: '56, 189, 248' },
          { spread: 0.042, a0: 0.92, a1: 0.48, col: '240, 249, 255' },
        ];
        for (const jl of jetLayers) {
          const jg = ctx.createLinearGradient(cx, cy, cx + Math.cos(a) * len, cy + Math.sin(a) * len);
          jg.addColorStop(0, `rgba(${jl.col}, ${jl.a0})`);
          jg.addColorStop(0.32, `rgba(${jl.col}, ${jl.a1})`);
          jg.addColorStop(0.75, `rgba(${jl.col}, ${(jl.a1 * 0.26).toFixed(3)})`);
          jg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = jg;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(a - jl.spread) * len, cy + Math.sin(a - jl.spread) * len);
          ctx.lineTo(cx + Math.cos(a + jl.spread) * len, cy + Math.sin(a + jl.spread) * len);
          ctx.closePath();
          ctx.fill();
        }
      }
      const nG = ctx.createRadialGradient(cx, cy, 0, cx, cy, 34 + this.bass * 24);
      nG.addColorStop(0, '#ffffff');
      nG.addColorStop(0.3, '#bae6fd');
      nG.addColorStop(0.7, 'rgba(56, 189, 248, 0.25)');
      nG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = nG;
      ctx.beginPath();
      ctx.arc(cx, cy, 34 + this.bass * 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}
