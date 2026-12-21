import { extractLogBands } from './dynamics-tuner.js';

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
    this._starCount = 120;
    this._sx = new Float32Array(120);
    this._sy = new Float32Array(120);
    this._sr = new Float32Array(120);
    this._st = new Float32Array(120);
    for (let i = 0; i < 120; i++) {
      this._sx[i] = (i * 0.6180339887 + 0.17) % 1;
      this._sy[i] = (i * 0.7548776662 + 0.23) % 1;
      this._sr[i] = 0.6 + (i % 4) * 0.45;
      this._st[i] = (i * 1.91) % 6.283;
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
      const tw = 0.55 + 0.45 * Math.sin(this.time * (1.2 + (i % 3) * 0.6) + this._st[i]);
      const a = alpha * tw * (0.35 + (i % 5) * 0.14);
      ctx.fillStyle = i % 9 === 0
        ? `rgba(186, 224, 255, ${a.toFixed(3)})`
        : i % 11 === 0
          ? `rgba(255, 228, 186, ${a.toFixed(3)})`
          : `rgba(241, 245, 249, ${a.toFixed(3)})`;
      ctx.fillRect(this._sx[i] * w, this._sy[i] * h, this._sr[i], this._sr[i]);
    }
  }

  _drawDysonMegastructure(ctx, w, h, cx, cy, R) {
    // 1. Deep Interstellar Cosmos & Subtle Galactic Dust Backdrop (100% live, zero static plate)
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

    // 2. Back-Half Orbital Dyson Truss Rings (properly occluded BEHIND the blazing star!)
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

    // 3. Living Blazing Convective G-Type Star (boiling photosphere plasma cells + limb darkening)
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

    // Solid photosphere sphere with limb darkening & animated convective granulation cells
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

    // Animated boiling convection granules & sunspot magnetic loops rotating across star surface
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

    // 4. Audio-Driven Solar Corona & Magnetic Prominence Spectrum Arches around the Star Limb
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // 64-spoke solar magnetic prominence frequency crown around the star's limb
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

    // 5. Front-Half Orbital Dyson Collector Truss Rings + Hexagonal Collector Nodes
    for (const rc of ringConfigs) {
      const cosT = Math.cos(rc.tilt);
      const sinT = Math.sin(rc.tilt);

      // Front half of orbital truss rail (0 .. PI) passing cleanly in front of the blazing star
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

      // Orbiting hexagonal solar collector arrays & audio-driven microwave power harvesting beams
      for (let n = 0; n < rc.nNodes; n++) {
        const theta = (n / rc.nNodes) * Math.PI * 2 + this.orbitPhase * rc.speed;
        const depth = Math.sin(theta); // > 0 in front of star, < 0 behind star
        const lx = Math.cos(theta) * rc.rx;
        const ly = depth * rc.ry;
        const px = starCx + lx * cosT - ly * sinT;
        const py = starCy + lx * sinT + ly * cosT;

        // Proper occlusion: skip collectors passing directly behind the star disk
        const distToStar = Math.hypot(px - starCx, py - starCy);
        if (depth < 0 && distToStar < starR * 0.98) continue;

        const b = this.bands[(rc.bandOffset + n) % 32];
        const scale = 0.68 + (depth + 1) * 0.28;
        const hexR = (5.5 + b * 6.5) * scale;

        // Energy-harvesting microwave transmission beam from collector toward central power relay on peaks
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

        // Shaded 3D hexagonal photovoltaic sail facet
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

        // Solar specular glint on the star-facing edge of the collector panel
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

  render(ctx, w, h, mode, data, trackTitle, dt = 0.016) {
    this._update(data, dt);
    const cx = w * 0.5;
    const cy = h * 0.5;
    const R = Math.min(w, h) * 0.39;

    if (mode === 'qcos-dyson') {
      this._drawDysonMegastructure(ctx, w, h, cx, cy, R);
      return;
    }

    // Deep cosmic background gradient + stars for all remaining Quantum Cosmos visualizers
    const bgG = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, Math.max(w, h) * 0.72);
    bgG.addColorStop(0, '#0a1020');
    bgG.addColorStop(0.55, '#040710');
    bgG.addColorStop(1, '#020307');
    ctx.fillStyle = bgG;
    ctx.fillRect(0, 0, w, h);
    this._drawStars(ctx, w, h, 0.78);

    if (mode === 'qcos-gargantua') {
      // Relativistic Kerr Black Hole: Back-lensed Einstein arch + Doppler-beamed Accretion Disk + Event Horizon
      const bhR = R * 0.30;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      // Upper/lower gravitationally lensed photon arch
      for (let i = 0; i < 6; i++) {
        const b = this.bands[i * 4];
        const archR = bhR * (1.12 + i * 0.085) + b * 18;
        const lg = ctx.createLinearGradient(cx - archR, cy, cx + archR, cy);
        lg.addColorStop(0, 'rgba(186, 230, 253, 0.72)');
        lg.addColorStop(0.42, 'rgba(253, 224, 71, 0.58)');
        lg.addColorStop(1, 'rgba(234, 88, 12, 0.26)');
        ctx.strokeStyle = lg;
        ctx.lineWidth = 2.8 + b * 4.5;
        ctx.beginPath();
        ctx.arc(cx, cy, archR, Math.PI * 1.02, Math.PI * 1.98);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, archR * 0.94, 0.08, Math.PI - 0.08);
        ctx.stroke();
      }
      ctx.restore();

      // Pitch-black Schwarzschild event horizon shadow
      ctx.fillStyle = '#000000';
      ctx.beginPath();
      ctx.arc(cx, cy, bhR, 0, Math.PI * 2);
      ctx.fill();

      // Front equatorial relativistic accretion disk (Doppler-bright left side)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let ring = 0; ring < 14; ring++) {
        const u = ring / 13;
        const b = this.bands[(ring * 2) % 32];
        const radX = bhR * (1.35 + u * 2.25) + b * 24;
        const radY = radX * 0.24;
        const dg = ctx.createLinearGradient(cx - radX, cy, cx + radX, cy);
        dg.addColorStop(0, `rgba(224, 242, 254, ${(0.55 - u * 0.3 + b * 0.35).toFixed(3)})`);
        dg.addColorStop(0.32, `rgba(254, 240, 138, ${(0.62 - u * 0.32 + b * 0.3).toFixed(3)})`);
        dg.addColorStop(0.70, `rgba(249, 115, 22, ${(0.45 - u * 0.25 + b * 0.25).toFixed(3)})`);
        dg.addColorStop(1, `rgba(154, 52, 18, ${(0.18 + b * 0.2).toFixed(3)})`);
        ctx.strokeStyle = dg;
        ctx.lineWidth = 2.2 + (1 - u) * 3.5 + b * 3.2;
        ctx.beginPath();
        ctx.ellipse(cx, cy + 4, radX, radY, -0.05, 0.05, Math.PI - 0.05);
        ctx.stroke();
      }
      // Crisp golden photon sphere rim
      ctx.strokeStyle = `rgba(255, 248, 220, ${(0.72 + this.bass * 0.28).toFixed(3)})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(cx, cy, bhR * 1.03, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (mode === 'qcos-cern') {
      // CERN CMS / ATLAS Transverse Detector Slice + Calorimeter Towers + Magnetic Collision Tracks
      // Outer octagonal iron muon return yoke
      ctx.save();
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.28)';
      ctx.fillStyle = 'rgba(30, 18, 24, 0.45)';
      ctx.lineWidth = 2;
      for (let layer = 0; layer < 2; layer++) {
        const yr = R * (0.98 - layer * 0.14);
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
          const px = cx + Math.cos(a) * yr, py = cy + Math.sin(a) * yr;
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      // Concentric silicon tracker rings
      for (let tr = 1; tr <= 4; tr++) {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.14 * tr, 0, Math.PI * 2);
        ctx.stroke();
      }
      // 32 ECAL / HCAL calorimeter energy deposit wedges
      for (let i = 0; i < 32; i++) {
        const a0 = (i / 32) * Math.PI * 2;
        const a1 = ((i + 0.78) / 32) * Math.PI * 2;
        const val = this.bands[i];
        const rIn = R * 0.62;
        const rOut = rIn + 10 + val * R * 0.38;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(52, 211, 153, 0.78)' : 'rgba(56, 189, 248, 0.78)';
        ctx.beginPath();
        ctx.arc(cx, cy, rOut, a0, a1);
        ctx.arc(cx, cy, rIn, a1, a0, true);
        ctx.closePath();
        ctx.fill();
      }
      // Curved helical particle tracks inside 3.8T solenoid field
      ctx.globalCompositeOperation = 'lighter';
      for (let t = 0; t < 24; t++) {
        const b = this.bands[t % 32];
        const a = (t / 24) * Math.PI * 2 + this.orbitPhase * 0.65;
        const len = R * (0.36 + b * 0.56);
        const curve = (t % 2 === 0 ? 1 : -1) * (0.35 + (1 - b) * 0.45);
        ctx.strokeStyle = t % 3 === 0 ? '#facc15' : t % 3 === 1 ? '#38bdf8' : '#f43f5e';
        ctx.lineWidth = 1.2 + b * 2.4;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.quadraticCurveTo(
          cx + Math.cos(a + curve) * len * 0.55,
          cy + Math.sin(a + curve) * len * 0.55,
          cx + Math.cos(a) * len,
          cy + Math.sin(a) * len,
        );
        ctx.stroke();
      }
      // Interaction point flash
      const ipG = ctx.createRadialGradient(cx, cy, 0, cx, cy, 24 + this.bass * 26);
      ipG.addColorStop(0, '#ffffff');
      ipG.addColorStop(0.35, 'rgba(250, 204, 21, 0.65)');
      ipG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = ipG;
      ctx.beginPath();
      ctx.arc(cx, cy, 24 + this.bass * 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (mode === 'qcos-bloch') {
      // Translucent 3D Quantum Bloch Sphere + Meridians + State Vector |ψ⟩
      const sg = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.08, cx, cy, R);
      sg.addColorStop(0, 'rgba(139, 92, 246, 0.22)');
      sg.addColorStop(0.72, 'rgba(30, 27, 75, 0.14)');
      sg.addColorStop(1, 'rgba(56, 189, 248, 0.34)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(167, 139, 250, 0.30)';
      ctx.lineWidth = 1.2;
      for (let m = 0; m < 6; m++) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, Math.max(4, R * Math.abs(Math.cos((m / 6) * Math.PI + this.orbitPhase * 0.45))), R, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (const lat of [-0.5, 0, 0.5]) {
        const lr = Math.sqrt(1 - lat * lat) * R;
        ctx.beginPath();
        ctx.ellipse(cx, cy + lat * R, lr, lr * 0.28, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Principal Bloch axes & ket labels
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.beginPath();
      ctx.moveTo(cx, cy - R * 1.12); ctx.lineTo(cx, cy + R * 1.12);
      ctx.moveTo(cx - R * 1.12, cy); ctx.lineTo(cx + R * 1.12, cy);
      ctx.stroke();
      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = 'center';
      ctx.fillText('|0⟩', cx, cy - R * 1.17);
      ctx.fillText('|1⟩', cx, cy + R * 1.24);

      // Rotating 3D state vector |ψ⟩
      const theta = 0.65 + Math.sin(this.orbitPhase * 1.1) * 0.85 + this.bass * 0.4;
      const phi = this.orbitPhase * 1.8 + this.high * 1.4;
      const vx = cx + Math.sin(theta) * Math.cos(phi) * R * 0.94;
      const vy = cy - Math.cos(theta) * R * 0.94;
      // Equatorial projection shadow
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.42)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(vx, vy);
      ctx.lineTo(vx, cy);
      ctx.lineTo(cx, cy);
      ctx.stroke();
      ctx.setLineDash([]);
      // Glowing state arrow
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(vx, vy);
      ctx.stroke();
      const vg = ctx.createRadialGradient(vx, vy, 0, vx, vy, 18 + this.energy * 18);
      vg.addColorStop(0, '#ffffff');
      vg.addColorStop(0.4, 'rgba(34, 211, 238, 0.85)');
      vg.addColorStop(1, 'rgba(34, 211, 238, 0)');
      ctx.fillStyle = vg;
      ctx.beginPath();
      ctx.arc(vx, vy, 18 + this.energy * 18, 0, Math.PI * 2);
      ctx.fill();
    } else if (mode === 'qcos-crab') {
      // Crab Nebula M1 — Procedural Deep-Field Synchrotron Nebula + Hydrogen-Alpha Filamentary Gas Clouds
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.sin(this.time * 0.08) * 0.045);
      const nebR = Math.max(w, h) * (0.48 + this.bass * 0.05);
      // Outer deep-field supernova halo & ionized gas cloud lobes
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
      // Subtle swirling ionized tendrils (Rayleigh-Taylor supernova ejecta webbing)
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
      // Branching supernova remnant filaments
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
      // Inner pulsar wind nebula shock rings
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
    } else if (mode === 'qcos-pulsar') {
      // Magnetized Neutron Star Pulsar: Procedural Wind Nebula Backdrop + Dipole Field Shells + Twin Relativistic Lighthouse Jets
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
        // 3-pass feathered relativistic plasma lighthouse cone (outer synchrotron sheath -> cyan beam -> razor white core)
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
    } else if (mode === 'qcos-ligo') {
      // LIGO 4km Laser Interferometer + Quadrupole Spacetime Strain Ripples
      ctx.save();
      for (let ring = 0; ring < 9; ring++) {
        const b = this.bands[ring * 3];
        const rad = R * (0.18 + ring * 0.135) + b * 24;
        ctx.beginPath();
        for (let i = 0; i <= 72; i++) {
          const a = (i / 72) * Math.PI * 2;
          const dr = Math.sin(a * 2 + this.time * 3.2 - ring * 0.7) * (10 + this.bass * 36);
          const px = cx + Math.cos(a) * (rad + dr);
          const py = cy + Math.sin(a) * (rad - dr);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.strokeStyle = `rgba(56, 189, 248, ${(0.18 + (1 - ring / 9) * 0.36 + b * 0.32).toFixed(3)})`;
        ctx.lineWidth = 1.4 + b * 2.2;
        ctx.stroke();
      }
      // Orthogonal 4km vacuum beamline arms + suspended test-mass mirrors
      const ox = cx - R * 0.72;
      const oy = cy + R * 0.62;
      const armLen = R * 1.44;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(ox, oy); ctx.lineTo(ox + armLen, oy);
      ctx.moveTo(ox, oy); ctx.lineTo(ox, oy - armLen * 0.85);
      ctx.stroke();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2.6 + this.energy * 2.5;
      ctx.beginPath();
      ctx.moveTo(ox, oy); ctx.lineTo(ox + armLen, oy);
      ctx.moveTo(ox, oy); ctx.lineTo(ox, oy - armLen * 0.85);
      ctx.stroke();
      // Beam splitter & end-mirror optic blocks
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(ox + armLen - 4, oy - 12, 8, 24);
      ctx.fillRect(ox - 12, oy - armLen * 0.85 - 4, 24, 8);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(ox - 12, oy + 12); ctx.lineTo(ox + 12, oy - 12);
      ctx.stroke();
      ctx.restore();
    } else if (mode === 'qcos-bec') {
      // Bose-Einstein Condensate — Ultra-Cold Optical Trap + Abrikosov Quantized Vortex Lattice
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const cloudG = ctx.createRadialGradient(cx, cy, R * 0.05, cx, cy, R * 1.15);
      cloudG.addColorStop(0, `rgba(125, 211, 252, ${(0.24 + this.energy * 0.25).toFixed(3)})`);
      cloudG.addColorStop(0.55, `rgba(99, 102, 241, ${(0.16 + this.bass * 0.22).toFixed(3)})`);
      cloudG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cloudG;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.15, 0, Math.PI * 2);
      ctx.fill();

      // Hexagonal Abrikosov quantized vortex lattice rotating smoothly
      const rings = 4;
      let idx = 0;
      for (let r = 0; r <= rings; r++) {
        const count = r === 0 ? 1 : r * 6;
        const dist = r * (R * 0.23);
        for (let k = 0; k < count; k++) {
          const a = (k / count) * Math.PI * 2 + this.orbitPhase * 0.55 + r * 0.15;
          const b = this.bands[idx++ % 32];
          const px = cx + Math.cos(a) * dist;
          const py = cy + Math.sin(a) * dist;
          const vr = 5 + b * 14;
          const vg = ctx.createRadialGradient(px, py, 1, px, py, vr * 1.8);
          vg.addColorStop(0, '#e0f2fe');
          vg.addColorStop(0.45, b > 0.35 ? 'rgba(56, 189, 248, 0.72)' : 'rgba(129, 140, 248, 0.58)');
          vg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = vg;
          ctx.beginPath();
          ctx.arc(px, py, vr * 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    } else if (mode === 'qcos-cosmicweb') {
      // Cosmic Dark Matter Filament Web + Supercluster Halos
      const nodes = 34;
      const pts = [];
      for (let i = 0; i < nodes; i++) {
        const nx = (0.08 + ((i * 73) % 84) / 100) * w + Math.sin(this.time * 0.38 + i) * 16;
        const ny = (0.10 + ((i * 41) % 80) / 100) * h + Math.cos(this.time * 0.32 + i * 1.3) * 14;
        pts.push({ x: nx, y: ny, b: this.bands[i % 32] });
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < nodes; i++) {
        for (let j = i + 1; j < nodes; j++) {
          const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
          if (d < Math.min(w, h) * 0.34) {
            const fade = 1 - d / (Math.min(w, h) * 0.34);
            const bv = (pts[i].b + pts[j].b) * 0.5;
            ctx.strokeStyle = i % 2 === 0
              ? `rgba(192, 132, 252, ${(fade * (0.16 + bv * 0.48)).toFixed(3)})`
              : `rgba(96, 165, 250, ${(fade * (0.16 + bv * 0.48)).toFixed(3)})`;
            ctx.lineWidth = 0.8 + fade * (1.2 + bv * 2.5);
            ctx.beginPath();
            ctx.moveTo(pts[i].x, pts[i].y);
            ctx.lineTo(pts[j].x, pts[j].y);
            ctx.stroke();
          }
        }
      }
      for (let i = 0; i < nodes; i++) {
        const p = pts[i];
        const hr = 8 + p.b * 26;
        const hg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, hr);
        hg.addColorStop(0, '#ffffff');
        hg.addColorStop(0.32, i % 2 === 0 ? 'rgba(192, 132, 252, 0.72)' : 'rgba(96, 165, 250, 0.72)');
        hg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = hg;
        ctx.beginPath();
        ctx.arc(p.x, p.y, hr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else {
      // qcos-tokamak — ITER Tokamak Vacuum Vessel + Toroidal Magnet Coils + D-T Fusion Plasma Core
      ctx.save();
      // Metallic toroidal blanket outer chamber wall
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.ellipse(cx, cy, R * 1.18, R * 0.88, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // 18 radial superconducting D-coil ribs
      for (let c = 0; c < 18; c++) {
        const a = (c / 18) * Math.PI * 2;
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.38)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * R * 0.42, cy + Math.sin(a) * R * 0.32);
        ctx.lineTo(cx + Math.cos(a) * R * 1.18, cy + Math.sin(a) * R * 0.88);
        ctx.stroke();
      }

      // Radiant D-T fusion plasma flux surfaces
      ctx.globalCompositeOperation = 'lighter';
      for (let s = 0; s < 10; s++) {
        const u = s / 9;
        const radX = R * (0.48 + u * 0.56);
        const radY = radX * 0.75;
        ctx.beginPath();
        for (let i = 0; i <= 72; i++) {
          const a = (i / 72) * Math.PI * 2;
          const b = this.bands[i % 32];
          const warp = Math.sin(a * 4 + this.orbitPhase * 4.5 + s) * (6 + b * 22);
          const px = cx + Math.cos(a) * (radX + warp);
          const py = cy + Math.sin(a) * (radY + warp * 0.7);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.strokeStyle = s % 2 === 0
          ? `rgba(244, 114, 182, ${(0.24 + this.energy * 0.48).toFixed(3)})`
          : `rgba(56, 189, 248, ${(0.24 + this.energy * 0.48).toFixed(3)})`;
        ctx.lineWidth = 2.0 + (1 - Math.abs(u - 0.5) * 2) * 3.5;
        ctx.stroke();
      }
      // Central solenoid steel column
      const solG = ctx.createRadialGradient(cx, cy, 4, cx, cy, R * 0.36);
      solG.addColorStop(0, '#0f172a');
      solG.addColorStop(0.85, '#1e293b');
      solG.addColorStop(1, '#475569');
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = solG;
      ctx.beginPath();
      ctx.ellipse(cx, cy, R * 0.36, R * 0.27, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}
