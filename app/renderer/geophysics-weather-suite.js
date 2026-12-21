import { extractLogBands } from './dynamics-tuner.js';

const MONO = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

export class GeophysicsWeatherSuite {
  constructor() {
    this.time = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.showEqLine = true;

    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.seisBuf = new Float32Array(220);
    for (let i = 0; i < 220; i++) {
      this.seisBuf[i] = Math.sin(i * 0.42) * 0.18 + Math.sin(i * 1.15) * 0.11;
    }
    this.seisHead = 0;
    this.magX = new Float32Array(96);
    this.magY = new Float32Array(96);
    this.magZ = new Float32Array(96);
    this.magHead = 0;

    // Pre-seeded deterministic sparks/stars for zero-GC rendering
    this.sparks = Array.from({ length: 42 }, (_, i) => ({
      phase: (i * 0.137) % 1,
      vx: (((i * 73) % 100) / 100 - 0.5) * 2.2,
      vy: 0.7 + ((i * 41) % 100) / 110,
      size: 1.4 + (i % 4) * 0.8,
    }));
    this.stars = Array.from({ length: 64 }, (_, i) => ({
      x: ((i * 197 + 31) % 997) / 997,
      y: ((i * 353 + 17) % 991) / 991 * 0.65,
      r: 0.6 + (i % 3) * 0.55,
      tw: (i * 1.37) % (Math.PI * 2),
    }));

    this.variants = {
      'geo-seismograph-drum': 0,
      'geo-isobar-synoptic': 0,
      'geo-lightning-strike': 0,
      'geo-ocean-buoy': 0,
      'geo-volcano-tremor': 0,
      'geo-aurora-magnetometer': 0,
    };
  }

  onAction(mode, idx) {
    if (mode in this.variants) this.variants[mode] = idx;
  }

  _updateAudio(binsOrData, dt) {
    const stats = extractLogBands(binsOrData, this.bands, this.peaks, dt, {
      minHz: 22, maxHz: 18500, attack: 40, release: 12, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;

    this.seisHead = (this.seisHead + 1) % 220;
    const wPts = binsOrData?.timeL || binsOrData?.waveMain;
    const raw = (stats.active && wPts && wPts.length)
      ? (wPts[0] * 1.45 + Math.sin(this.time * 24) * this.bass * 0.55)
      : Math.sin(this.time * 22) * (this.bass * 0.72 + this.mid * 0.35);
    this.seisBuf[this.seisHead] = Math.max(-1, Math.min(1, raw));

    this.magHead = (this.magHead + 1) % 96;
    this.magX[this.magHead] = Math.sin(this.time * 2.1) * 0.25 + (this.bass - 0.2) * 1.25;
    this.magY[this.magHead] = Math.cos(this.time * 2.9) * 0.25 + (this.mid - 0.2) * 1.25;
    this.magZ[this.magHead] = Math.sin(this.time * 3.7 + 1.2) * 0.22 + (this.high - 0.15) * 1.35;
  }

  render(ctx, w, h, mode, binsOrData, dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.time += safeDt;
    this._updateAudio(binsOrData, safeDt);

    if (mode === 'geo-seismograph-drum') {
      this._drawSeismograph(ctx, w, h);
    } else if (mode === 'geo-isobar-synoptic') {
      this._drawIsobar(ctx, w, h);
    } else if (mode === 'geo-lightning-strike') {
      this._drawLightning(ctx, w, h);
    } else if (mode === 'geo-ocean-buoy') {
      this._drawOceanBuoy(ctx, w, h);
    } else if (mode === 'geo-volcano-tremor') {
      this._drawVolcano(ctx, w, h);
    } else {
      this._drawAuroraMagnetometer(ctx, w, h);
    }
  }

  _drawSeismograph(ctx, w, h) {
    // Warm observatory dark desk + cylindrical brass-capped helicorder paper drum
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0d0c0a');
    bg.addColorStop(0.5, '#171410');
    bg.addColorStop(1, '#080706');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const drumX = w * 0.09, drumW = w * 0.82;
    const drumY = h * 0.14, drumH = h * 0.72;

    // Cylindrical paper shading (brighter center, curved top/bottom shadow)
    const paper = ctx.createLinearGradient(0, drumY, 0, drumY + drumH);
    paper.addColorStop(0, '#5a5347');
    paper.addColorStop(0.14, '#cfc5b0');
    paper.addColorStop(0.46, '#f4ecd8');
    paper.addColorStop(0.54, '#f8f2e2');
    paper.addColorStop(0.86, '#c7bda8');
    paper.addColorStop(1, '#4c463c');
    ctx.fillStyle = paper;
    ctx.beginPath();
    ctx.roundRect(drumX, drumY, drumW, drumH, 6);
    ctx.fill();

    // Left & right machined brass drum end-flanges
    for (const fx of [drumX - 18, drumX + drumW]) {
      const brass = ctx.createLinearGradient(0, drumY, 0, drumY + drumH);
      brass.addColorStop(0, '#4a3717');
      brass.addColorStop(0.35, '#d4a84f');
      brass.addColorStop(0.55, '#f2d388');
      brass.addColorStop(1, '#3b2b10');
      ctx.fillStyle = brass;
      ctx.fillRect(fx, drumY - 4, 18, drumH + 8);
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(fx, drumY - 4, 18, drumH + 8);
    }

    // Millimeter observatory chart graticule clipped inside drum
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(drumX, drumY, drumW, drumH, 6);
    ctx.clip();

    const cols = 24;
    ctx.strokeStyle = 'rgba(180, 92, 54, 0.16)';
    ctx.lineWidth = 1;
    for (let c = 1; c < cols; c++) {
      const gx = drumX + (c / cols) * drumW;
      ctx.beginPath(); ctx.moveTo(gx, drumY); ctx.lineTo(gx, drumY + drumH); ctx.stroke();
    }
    const rows = 9;
    for (let r = 1; r < rows; r++) {
      const gy = drumY + (r / rows) * drumH;
      ctx.beginPath(); ctx.moveTo(drumX, gy); ctx.lineTo(drumX + drumW, gy); ctx.stroke();
    }

    // 7 stacked helicorder traces (6 archived ink tracks + live active crimson-black ink needle trace)
    for (let line = -3; line <= 3; line++) {
      const isLive = line === 0;
      const y0 = drumY + drumH * 0.5 + line * (drumH * 0.115);
      const ampScale = isLive ? drumH * 0.19 : drumH * 0.068;
      ctx.strokeStyle = isLive ? '#991b1b' : `rgba(28, 34, 46, ${(0.55 - Math.abs(line) * 0.11).toFixed(2)})`;
      ctx.lineWidth = isLive ? 2.1 : 1.15;
      ctx.beginPath();
      const maxI = isLive ? 196 : 219;
      let penX = drumX, penY = y0;
      for (let i = 0; i <= maxI; i++) {
        const idx = (this.seisHead + i + 1 - line * 22 + 440) % 220;
        const u = i / 219;
        const px = drumX + u * drumW;
        const liveEx = isLive
          ? Math.sin(i * 0.42 - this.time * 4.5) * this.bands[i % 32] * 0.42 * (0.25 + 0.75 * u)
          : Math.sin(i * 0.31 + line * 2) * this.bands[(i + Math.abs(line) * 5) % 32] * 0.25;
        const sVal = this.seisBuf[idx] + liveEx;
        const py = y0 - sVal * ampScale;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        penX = px; penY = py;
      }
      ctx.stroke();

      // Mechanical stainless-steel stylus arm & ink-pen nib tracking the live active trace
      if (isLive) {
        const pivotX = drumX + drumW + 44;
        const pivotY = drumY + drumH * 0.5;
        ctx.strokeStyle = 'rgba(0,0,0,0.22)';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(pivotX, pivotY + 6); ctx.lineTo(penX + 2, penY + 5); ctx.stroke();
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(pivotX, pivotY); ctx.lineTo(penX, penY); ctx.stroke();
        ctx.fillStyle = '#dc2626';
        ctx.beginPath(); ctx.arc(penX, penY, 4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fef2f2';
        ctx.beginPath(); ctx.arc(penX - 1, penY - 1, 1.5, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();

    // Top observatory instrument placard + Richter M readout
    const mag = 1.4 + this.bass * 5.8 + this.energy * 1.1;
    ctx.font = `700 10.5px ${MONO}`;
    ctx.fillStyle = '#fbbf24';
    ctx.textAlign = 'left';
    ctx.fillText(`USGS HELICORDER · STA ANMO-BHZ · M${mag.toFixed(1)}`, drumX, drumY - 14);
    ctx.fillStyle = mag > 5.0 ? '#ef4444' : '#94a3b8';
    ctx.textAlign = 'right';
    ctx.fillText(`PGA ${(this.bass * 0.85).toFixed(2)}g · P/S-WAVE LOCK`, drumX + drumW, drumY - 14);
  }

  _drawIsobar(ctx, w, h) {
    // NOAA / ECMWF Synoptic Barometric Chart
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    bg.addColorStop(0, '#0a192f');
    bg.addColorStop(0.6, '#061121');
    bg.addColorStop(1, '#02060d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle lat/lon meteorological graticule
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    for (let x = w * 0.1; x < w; x += w * 0.1) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = h * 0.12; y < h; y += h * 0.12) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    const cx = w * 0.5, cy = h * 0.51;
    const R = Math.min(w, h) * 0.44;
    const coreHpa = Math.round(1012 - this.bass * 52);

    // Subtle Doppler precipitation radar return bloom around cyclone eye
    const radG = ctx.createRadialGradient(cx, cy, R * 0.08, cx, cy, R * 0.92);
    radG.addColorStop(0, `rgba(244, 63, 94, ${(0.12 + this.bass * 0.24).toFixed(3)})`);
    radG.addColorStop(0.35, `rgba(250, 204, 21, ${(0.08 + this.mid * 0.14).toFixed(3)})`);
    radG.addColorStop(0.65, `rgba(34, 197, 94, ${(0.06 + this.energy * 0.12).toFixed(3)})`);
    radG.addColorStop(1, 'rgba(14, 165, 233, 0)');
    ctx.fillStyle = radG;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.95, 0, Math.PI * 2); ctx.fill();

    // 9 nested smooth synoptic pressure isobars with millibar labels
    for (let ring = 1; ring <= 9; ring++) {
      const hpa = coreHpa + ring * 4;
      ctx.beginPath();
      let lx = cx, ly = cy;
      for (let i = 0; i <= 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        const b = this.bands[(Math.floor((i / 72) * 32) + ring * 2) % 32];
        const deform = Math.sin(a * 2 + this.time * 0.55 + ring * 0.4) * (10 + b * 24)
          + Math.cos(a * 3 - this.time * 0.4 + ring) * (6 + this.mid * 18);
        const rad = R * (ring / 9.2) + deform;
        const x = cx + Math.cos(a) * rad * 1.24;
        const y = cy + Math.sin(a) * rad * 0.84;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        if (i === (ring * 7) % 72) { lx = x; ly = y; }
      }
      ctx.closePath();
      ctx.strokeStyle = ring <= 3
        ? `rgba(251, 113, 133, ${(0.88 - ring * 0.12).toFixed(2)})`
        : `rgba(56, 189, 248, ${(0.72 - (ring - 3) * 0.07).toFixed(2)})`;
      ctx.lineWidth = ring % 2 === 0 ? 1.8 : 1.15;
      ctx.stroke();

      if (ring % 2 === 1) {
        ctx.fillStyle = '#061121';
        ctx.fillRect(lx - 18, ly - 7, 36, 13);
        ctx.font = `700 8.5px ${MONO}`;
        ctx.fillStyle = ring <= 3 ? '#fda4af' : '#7dd3fc';
        ctx.textAlign = 'center';
        ctx.fillText(String(hpa), lx, ly + 3);
      }
    }

    // Meteorological Cold Front (blue triangles) & Warm Front (red semicircles) curving from eye
    const drawFront = (isWarm) => {
      ctx.strokeStyle = isWarm ? '#f43f5e' : '#38bdf8';
      ctx.fillStyle = isWarm ? '#f43f5e' : '#38bdf8';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      const pts = [];
      for (let i = 0; i <= 24; i++) {
        const u = i / 24;
        const ang = (isWarm ? -0.35 : 2.15) + u * (isWarm ? 0.85 : 1.1) + Math.sin(this.time * 0.35) * 0.08;
        const rad = R * (0.14 + u * 0.92);
        const fx = cx + Math.cos(ang) * rad * 1.18;
        const fy = cy + Math.sin(ang) * rad * 0.82;
        pts.push([fx, fy]);
        if (i === 0) ctx.moveTo(fx, fy); else ctx.lineTo(fx, fy);
      }
      ctx.stroke();
      for (let i = 4; i < pts.length - 1; i += 4) {
        const [x0, y0] = pts[i];
        const [x1, y1] = pts[i + 1];
        const ta = Math.atan2(y1 - y0, x1 - x0);
        ctx.save();
        ctx.translate(x0, y0);
        ctx.rotate(ta);
        ctx.beginPath();
        if (isWarm) {
          ctx.arc(0, 0, 5.5, Math.PI, 0, false);
        } else {
          ctx.moveTo(-5, 0); ctx.lineTo(5, 0); ctx.lineTo(0, -8);
        }
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    };
    drawFront(true);
    drawFront(false);

    // Tangential wind-barb vectors around the cyclone
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.lineWidth = 1.2;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2 + this.time * 0.14;
      const rad = R * (k % 2 === 0 ? 0.62 : 0.86);
      const bx = cx + Math.cos(a) * rad * 1.15;
      const by = cy + Math.sin(a) * rad * 0.78;
      const ta = a + Math.PI * 0.52;
      const len = 14 + this.bands[k * 2] * 14;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(ta) * len, by + Math.sin(ta) * len);
      ctx.lineTo(bx + Math.cos(ta) * len + Math.cos(ta - 1.1) * 6, by + Math.sin(ta) * len + Math.sin(ta - 1.1) * 6);
      ctx.stroke();
    }

    // Center Low-Pressure 'L' badge
    ctx.font = `800 26px ${MONO}`;
    ctx.fillStyle = '#fb7185';
    ctx.textAlign = 'center';
    ctx.fillText('L', cx, cy + 4);
    ctx.font = `700 10px ${MONO}`;
    ctx.fillStyle = '#fda4af';
    ctx.fillText(`${(coreHpa * 0.02953).toFixed(2)} inHg`, cx, cy + 20);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText(`SYNOPTIC SURFACE ANALYSIS · MAX GUST ${Math.round((28 + this.energy * 94) * 1.15078)} MPH`, 24, 26);
  }

  _drawLightning(ctx, w, h) {
    // Supercell thunderhead storm over layered alpine ridges with fractal branching discharge & LMA E-field strip
    const flash = Math.max(0, Math.min(1, (this.bass - 0.30) * 1.55 + this.high * 0.45));
    const ridgeBaseY = h * 0.80;

    // 1. Deep nocturnal storm sky with sheet-lightning atmospheric scatter
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, flash > 0.35 ? '#162040' : '#030611');
    sky.addColorStop(0.38, flash > 0.35 ? '#1b2848' : '#081022');
    sky.addColorStop(0.76, flash > 0.35 ? '#1a2742' : '#0b152a');
    sky.addColorStop(1, '#03050a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Distant twilight / horizon moisture glow
    const horGlow = ctx.createLinearGradient(0, ridgeBaseY - h * 0.16, 0, ridgeBaseY + 20);
    horGlow.addColorStop(0, 'rgba(30, 58, 110, 0)');
    horGlow.addColorStop(0.7, `rgba(56, 110, 178, ${(0.08 + flash * 0.16).toFixed(3)})`);
    horGlow.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = horGlow;
    ctx.fillRect(0, ridgeBaseY - h * 0.16, w, h * 0.22);

    // 2. Cohesive billowing cumulonimbus supercell anvil deck + internal sheet-lightning scatter
    const anvilBase = ctx.createLinearGradient(0, 0, 0, h * 0.31);
    anvilBase.addColorStop(0, '#070c1b');
    anvilBase.addColorStop(0.55, flash > 0.35 ? '#172340' : '#0d152a');
    anvilBase.addColorStop(1, 'rgba(8, 14, 28, 0)');
    ctx.fillStyle = anvilBase;
    ctx.fillRect(0, 0, w, h * 0.31);

    // Overlapping soft dark storm billows (outer volumetric mass)
    for (let c = 0; c < 18; c++) {
      const u = c / 17;
      const cx = w * (-0.05 + u * 1.10) + Math.sin(this.time * 0.16 + c * 1.3) * 14;
      const cy = h * (0.06 + (c % 3) * 0.048 + Math.sin(u * Math.PI) * 0.045);
      const cr = Math.max(w * 0.11, h * 0.13) * (0.85 + (c % 3) * 0.16);
      const b = this.bands[(c * 2) % 32];
      const charge = Math.min(1, b * 0.55 + flash * 0.40);
      const cg = ctx.createRadialGradient(cx, cy + cr * 0.18, cr * 0.08, cx, cy, cr);
      cg.addColorStop(0, `rgba(125, 175, 245, ${(0.04 + charge * 0.22).toFixed(3)})`);
      cg.addColorStop(0.45, `rgba(22, 32, 54, ${(0.62 + (c % 2) * 0.14).toFixed(2)})`);
      cg.addColorStop(1, 'rgba(6, 10, 22, 0)');
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.arc(cx, cy, cr, 0, Math.PI * 2); ctx.fill();
    }

    // Soft feathered atmospheric rain-curtain mist (zero hard edges)
    for (let s = 0; s < 5; s++) {
      const sx = w * (0.14 + s * 0.18) + Math.sin(this.time * 0.14 + s) * 16;
      const sr = w * 0.14;
      const mistG = ctx.createRadialGradient(sx, h * 0.48, 8, sx, h * 0.48, sr);
      mistG.addColorStop(0, `rgba(96, 140, 200, ${(0.05 + flash * 0.05).toFixed(3)})`);
      mistG.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx.fillStyle = mistG;
      ctx.beginPath(); ctx.ellipse(sx, h * 0.48, sr, h * 0.34, -0.08, 0, Math.PI * 2); ctx.fill();
    }

    // Deterministic midpoint-displacement fractal lightning channel generator
    const hash = (n) => {
      const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
      return x - Math.floor(x);
    };
    const buildFractalPath = (x0, y0, x1, y1, displace, depth, seed) => {
      let pts = [[x0, y0], [x1, y1]];
      let d = displace;
      for (let lvl = 0; lvl < depth; lvl++) {
        const next = [pts[0]];
        for (let i = 0; i < pts.length - 1; i++) {
          const [ax, ay] = pts[i];
          const [bx, by] = pts[i + 1];
          const mx = (ax + bx) * 0.5 + (hash(seed + lvl * 97 + i * 19) - 0.5) * 2 * d;
          const my = (ay + by) * 0.5 + (hash(seed + lvl * 131 + i * 23) - 0.5) * 0.35 * d;
          next.push([mx, my], [bx, by]);
        }
        pts = next;
        d *= 0.54;
      }
      return pts;
    };

    const strikeImpacts = [];
    const stepTick = Math.floor(this.time * 11);
    const boltSlots = 5;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let bIdx = 0; bIdx < boltSlots; bIdx++) {
      const bandIdx = Math.min(31, bIdx * 6 + 1);
      const amp = this.bands[bandIdx];
      if (amp < 0.14) continue;

      const slotU = 0.14 + (bIdx / (boltSlots - 1)) * 0.72;
      const seed = stepTick * 17.3 + bIdx * 101.7;
      const startX = w * slotU + (hash(seed + 1) - 0.5) * w * 0.07;
      const startY = h * (0.17 + hash(seed + 2) * 0.05);
      const endX = startX + (hash(seed + 3) - 0.5) * w * 0.16;
      const isCloudToGround = amp > 0.24 || bIdx % 2 === 1;
      const endY = isCloudToGround ? (ridgeBaseY - 6 + hash(seed + 4) * 14) : h * (0.54 + hash(seed + 5) * 0.14);

      const mainPts = buildFractalPath(startX, startY, endX, endY, 34 + amp * 36, 4, seed);
      if (isCloudToGround) strikeImpacts.push({ x: endX, y: endY, amp });

      // Cloud exit burst bloom
      const cBloom = ctx.createRadialGradient(startX, startY, 4, startX, startY, 68 + amp * 80);
      cBloom.addColorStop(0, `rgba(219, 234, 254, ${(0.28 + amp * 0.42).toFixed(3)})`);
      cBloom.addColorStop(0.35, `rgba(129, 140, 248, ${(0.14 + amp * 0.22).toFixed(3)})`);
      cBloom.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = cBloom;
      ctx.beginPath(); ctx.arc(startX, startY, 68 + amp * 80, 0, Math.PI * 2); ctx.fill();

      // Secondary & tertiary stepped-leader branches
      const branches = [];
      for (let k = 0; k < 4; k++) {
        const idx = 3 + Math.floor(hash(seed + 40 + k * 7) * (mainPts.length - 7));
        const [bx, by] = mainPts[idx];
        const dir = hash(seed + 60 + k * 11) > 0.5 ? 1 : -1;
        const lenX = dir * (32 + hash(seed + 70 + k * 13) * 85) * (0.7 + amp * 0.5);
        const lenY = 48 + hash(seed + 80 + k * 17) * 95;
        const br = buildFractalPath(bx, by, bx + lenX, Math.min(ridgeBaseY - 4, by + lenY), 16 + amp * 14, 3, seed + 200 + k * 37);
        branches.push(br);
      }

      const strokePoly = (pts) => {
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
          else ctx.lineTo(pts[i][0], pts[i][1]);
        }
        ctx.stroke();
      };

      // Pass 1: Wide ionized violet/indigo atmospheric halo
      ctx.strokeStyle = `rgba(129, 140, 248, ${(0.16 + amp * 0.30).toFixed(3)})`;
      ctx.lineWidth = 10 + amp * 14;
      strokePoly(mainPts);

      // Pass 2: Electric cyan plasma sheath (main + branches)
      ctx.strokeStyle = `rgba(96, 185, 255, ${(0.34 + amp * 0.45).toFixed(3)})`;
      ctx.lineWidth = 3.8 + amp * 5.2;
      strokePoly(mainPts);
      ctx.lineWidth = 1.6 + amp * 2.0;
      for (const br of branches) strokePoly(br);

      // Pass 3: White-hot incandescent plasma channel core
      ctx.strokeStyle = `rgba(248, 250, 255, ${(0.72 + amp * 0.28).toFixed(3)})`;
      ctx.lineWidth = 1.4 + amp * 2.2;
      strokePoly(mainPts);
      ctx.strokeStyle = `rgba(224, 242, 254, ${(0.55 + amp * 0.40).toFixed(3)})`;
      ctx.lineWidth = 0.8 + amp * 0.9;
      for (const br of branches) strokePoly(br);

      // Ground strike ionization flash
      if (isCloudToGround) {
        const gFlash = ctx.createRadialGradient(endX, endY, 2, endX, endY, 44 + amp * 68);
        gFlash.addColorStop(0, `rgba(255, 255, 255, ${(0.75 + amp * 0.25).toFixed(3)})`);
        gFlash.addColorStop(0.22, `rgba(147, 197, 253, ${(0.45 + amp * 0.35).toFixed(3)})`);
        gFlash.addColorStop(0.6, `rgba(99, 102, 241, ${(0.16 + amp * 0.18).toFixed(3)})`);
        gFlash.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = gFlash;
        ctx.beginPath(); ctx.arc(endX, endY, 44 + amp * 68, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();

    // 3. Multi-layered atmospheric depth-fogged mountain ranges
    const drawMountainRange = (yBase, ampH, freqSeed, fillTop, fillBot, rimAlpha) => {
      const segs = 64;
      const ridgePts = [];
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const elev = Math.sin(u * 9.2 + freqSeed) * ampH * 0.55
          + Math.cos(u * 21.7 + freqSeed * 2.1) * ampH * 0.28
          + Math.sin(u * 43.3 + freqSeed * 3.7) * ampH * 0.12
          + Math.abs(Math.sin(u * 14.5 + freqSeed * 1.4)) * ampH * 0.32;
        ridgePts.push([u * w, yBase - elev]);
      }

      const mg = ctx.createLinearGradient(0, yBase - ampH * 1.3, 0, h);
      mg.addColorStop(0, fillTop);
      mg.addColorStop(1, fillBot);
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (const [x, y] of ridgePts) ctx.lineTo(x, y);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Lightning rim-light along crest
      if (rimAlpha > 0.02) {
        ctx.strokeStyle = `rgba(147, 197, 253, ${rimAlpha.toFixed(3)})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let i = 0; i < ridgePts.length; i++) {
          if (i === 0) ctx.moveTo(ridgePts[i][0], ridgePts[i][1]);
          else ctx.lineTo(ridgePts[i][0], ridgePts[i][1]);
        }
        ctx.stroke();
      }
    };

    // Far hazy peaks, mid serrated alpine range, foreground dark craggy silhouette
    drawMountainRange(ridgeBaseY - 10, h * 0.10, 1.2, flash > 0.3 ? '#1e2c48' : '#10192b', '#070c17', 0.06 + flash * 0.14);
    drawMountainRange(ridgeBaseY + 12, h * 0.085, 3.8, flash > 0.3 ? '#131d33' : '#0a101d', '#04070e', 0.10 + flash * 0.26);
    drawMountainRange(ridgeBaseY + 34, h * 0.06, 6.4, '#050810', '#020408', 0.14 + flash * 0.34);

    // 4. Dual-depth wind-driven rain sheets
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.11)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let r = 0; r < 75; r++) {
      const rx = ((r * 83 + this.time * 180) % (w + 100)) - 50;
      const ry = ((r * 127 + this.time * 620) % h);
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 9, ry + 26);
    }
    ctx.stroke();

    // 5. Recessed bottom-right Lightning Mapping Array E-Field Telemetry Strip
    const hudW = Math.min(350, w * 0.36);
    const hudH = 54;
    const hudX = w - hudW - 22;
    const hudY = h - hudH - 18;
    ctx.fillStyle = 'rgba(4, 9, 20, 0.78)';
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(hudX, hudY, hudW, hudH, 8);
    ctx.fill();
    ctx.stroke();

    ctx.font = `700 8.5px ${MONO}`;
    ctx.fillStyle = '#93c5fd';
    ctx.textAlign = 'left';
    ctx.fillText('LMA E-FIELD MILL (kV/m)', hudX + 12, hudY + 15);
    ctx.textAlign = 'right';
    ctx.fillStyle = strikeImpacts.length > 0 ? '#fde047' : '#7dd3fc';
    ctx.fillText(`${strikeImpacts.length} ACTIVE CH · ${Math.round(18 + this.bass * 195)} kA`, hudX + hudW - 12, hudY + 15);

    // Crisp E-field oscilloscope trace inside HUD
    const oscX = hudX + 12, oscW = hudW - 24, oscMidY = hudY + 37;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.2)';
    ctx.beginPath(); ctx.moveTo(oscX, oscMidY); ctx.lineTo(oscX + oscW, oscMidY); ctx.stroke();
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < 64; i++) {
      const idx = (this.seisHead - 63 + i + 220) % 220;
      const x = oscX + (i / 63) * oscW;
      const y = oscMidY - this.seisBuf[idx] * 14;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Top-left clean observatory header
    ctx.font = `700 10px ${MONO}`;
    ctx.fillStyle = '#93c5fd';
    ctx.textAlign = 'left';
    ctx.fillText(`LIGHTNING MAPPING ARRAY · E-FIELD ${(8.4 + this.energy * 91.6).toFixed(1)} kV/m · SUPERCELL VHF LOCK`, 24, 26);
  }

  _drawOceanBuoy(ctx, w, h) {
    // Pelagic nocturnal ocean swells, lunar shimmer track, subsurface wave translucency & detailed NOAA NDBC 3m Discus Buoy
    const horY = h * 0.42;

    // 1. Deep pelagic night sky with twilight atmospheric horizon band
    const sky = ctx.createLinearGradient(0, 0, 0, horY);
    sky.addColorStop(0, '#020612');
    sky.addColorStop(0.55, '#061529');
    sky.addColorStop(0.86, '#0c2944');
    sky.addColorStop(1, '#164264');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horY + 2);

    // Multi-magnitude twinkling celestial starfield
    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i];
      const sy = s.y * horY * 1.25;
      if (sy > horY - 12) continue;
      const alpha = (0.28 + 0.58 * (0.5 + 0.5 * Math.sin(this.time * 1.5 + s.tw))) * (1 - sy / horY);
      ctx.fillStyle = `rgba(224, 242, 254, ${Math.max(0.05, alpha).toFixed(2)})`;
      ctx.beginPath(); ctx.arc(s.x * w, sy, s.r, 0, Math.PI * 2); ctx.fill();
    }

    // Moon disc with realistic mare shading + atmospheric lunar corona
    const moonX = w * 0.74, moonY = horY * 0.37;
    const moonHalo = ctx.createRadialGradient(moonX, moonY, 8, moonX, moonY, 155);
    moonHalo.addColorStop(0, 'rgba(224, 242, 254, 0.52)');
    moonHalo.addColorStop(0.22, 'rgba(125, 211, 252, 0.20)');
    moonHalo.addColorStop(0.58, 'rgba(56, 189, 248, 0.06)');
    moonHalo.addColorStop(1, 'rgba(14, 165, 233, 0)');
    ctx.fillStyle = moonHalo;
    ctx.beginPath(); ctx.arc(moonX, moonY, 155, 0, Math.PI * 2); ctx.fill();

    const moonR = 20;
    const moonDisc = ctx.createRadialGradient(moonX - 5, moonY - 5, 2, moonX, moonY, moonR);
    moonDisc.addColorStop(0, '#f8fafc');
    moonDisc.addColorStop(0.65, '#e0f2fe');
    moonDisc.addColorStop(1, '#93c5fd');
    ctx.fillStyle = moonDisc;
    ctx.beginPath(); ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2); ctx.fill();
    // Subtle lunar mare craters
    ctx.fillStyle = 'rgba(100, 116, 139, 0.22)';
    ctx.beginPath(); ctx.arc(moonX + 5, moonY - 3, 6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(moonX - 6, moonY + 5, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(moonX + 2, moonY + 7, 3.5, 0, Math.PI * 2); ctx.fill();

    // High-altitude moonlit nocturnal stratocumulus wisps
    for (let c = 0; c < 6; c++) {
      const cx = ((c * 0.21 * w + this.time * 6) % (w + 260)) - 130;
      const cy = horY * (0.28 + (c % 3) * 0.21);
      const cw = 150 + (c % 3) * 65;
      const ch = 16 + (c % 2) * 10;
      const distMoon = Math.abs(cx - moonX) / w;
      const rim = Math.max(0.05, 0.22 - distMoon * 0.25);
      const clG = ctx.createRadialGradient(cx, cy, 4, cx, cy, cw * 0.6);
      clG.addColorStop(0, `rgba(148, 197, 240, ${rim.toFixed(3)})`);
      clG.addColorStop(0.55, 'rgba(15, 35, 58, 0.32)');
      clG.addColorStop(1, 'rgba(6, 21, 41, 0)');
      ctx.fillStyle = clG;
      ctx.beginPath();
      ctx.ellipse(cx, cy, cw * 0.6, ch, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Deep abyssal sea backdrop
    const sea = ctx.createLinearGradient(0, horY, 0, h);
    sea.addColorStop(0, '#0b3252');
    sea.addColorStop(0.35, '#06203a');
    sea.addColorStop(0.75, '#031224');
    sea.addColorStop(1, '#010812');
    ctx.fillStyle = sea;
    ctx.fillRect(0, horY, w, h - horY);

    // Horizon mist sheen
    const horLine = ctx.createLinearGradient(0, horY - 4, 0, horY + 18);
    horLine.addColorStop(0, 'rgba(186, 230, 253, 0.26)');
    horLine.addColorStop(1, 'rgba(14, 165, 233, 0)');
    ctx.fillStyle = horLine;
    ctx.fillRect(0, horY - 4, w, 22);

    // Multi-harmonic Gerstner-style wave evaluator
    const evalWave = (u, l) => {
      const b = this.bands[(Math.floor(u * 26) + l * 3) % 32];
      const depth = l / 5;
      const base = horY + 12 + Math.pow(depth, 1.18) * (h - horY - 56);
      const amp = (5 + l * 3.8) + b * (14 + l * 7.5);
      const ph1 = u * (11.5 - l * 1.15) + this.time * (1.45 + l * 0.28) + l * 1.7;
      const ph2 = u * (19.0 - l * 1.4) - this.time * (2.1 + l * 0.22) + l * 2.9;
      // Sharpened trochoidal wave crests
      const trochoid = Math.sin(ph1) - 0.22 * Math.cos(ph1 * 2);
      return base + trochoid * amp + Math.sin(ph2) * (2.5 + this.mid * 7.5);
    };

    // 6 layered volumetric ocean swells with subsurface turquoise crest glow, moonlight glitter & buoy at layer 3
    for (let l = 0; l < 6; l++) {
      const pts = [];
      const steps = 84;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        pts.push([u * w, evalWave(u, l)]);
      }

      // Compute vertical gradient for realistic translucent water volume
      let minY = h;
      for (const p of pts) if (p[1] < minY) minY = p[1];
      const depth = l / 5;
      const wg = ctx.createLinearGradient(0, minY, 0, minY + 95 + l * 28);
      // Subsurface turquoise-cyan translucency near the crest transitioning into deep abyssal blue
      wg.addColorStop(0, l >= 2 ? `rgba(14, 116, 144, ${(0.72 + depth * 0.22).toFixed(2)})` : 'rgba(13, 74, 110, 0.90)');
      wg.addColorStop(0.24, `rgba(${Math.round(10 - depth * 6)}, ${Math.round(54 - depth * 28)}, ${Math.round(86 - depth * 42)}, 0.96)`);
      wg.addColorStop(1, `rgba(${Math.round(4 - depth * 3)}, ${Math.round(24 - depth * 14)}, ${Math.round(44 - depth * 24)}, 0.99)`);

      ctx.beginPath();
      ctx.moveTo(0, h);
      for (const [x, y] of pts) ctx.lineTo(x, y);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = wg;
      ctx.fill();

      // Moonlight specular shimmer ribbons across the swell plane beneath moonX
      const spreadW = 48 + depth * 185;
      for (let m = 0; m < 7; m++) {
        const mu = (moonX + Math.sin(this.time * 1.9 + l * 2.3 + m * 1.7) * spreadW * 0.45) / w;
        if (mu < 0.05 || mu > 0.95) continue;
        const idx = Math.min(steps, Math.max(0, Math.round(mu * steps)));
        const mx = pts[idx][0];
        const my = pts[idx][1] + 4 + m * (3.5 + depth * 4.5);
        const mw = (18 + depth * 42) * (1 - m * 0.10);
        ctx.fillStyle = `rgba(224, 242, 254, ${(0.12 + (1 - m / 7) * 0.28).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(mx, my, mw, 1.4 + depth * 1.2, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Specular backlit crest edge + organic breaking whitecap foam on steep ridges
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
        else ctx.lineTo(pts[i][0], pts[i][1]);
      }
      ctx.strokeStyle = l === 3 ? 'rgba(186, 230, 253, 0.72)' : `rgba(103, 232, 249, ${(0.24 + depth * 0.30).toFixed(2)})`;
      ctx.lineWidth = l === 3 ? 2.2 : 1.3;
      ctx.stroke();

      // Breaking whitecap foam streaks & sea-spray droplets on local peaks
      for (let i = 2; i < steps - 2; i += 2) {
        if (pts[i][1] < pts[i - 2][1] - 1.5 && pts[i][1] < pts[i + 2][1] - 1.5) {
          const foamW = 14 + depth * 26 + this.bass * 16;
          ctx.fillStyle = `rgba(224, 242, 254, ${(0.26 + depth * 0.36).toFixed(2)})`;
          ctx.beginPath();
          ctx.ellipse(pts[i][0], pts[i][1] + 1.5, foamW, 2.0 + depth * 1.6, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 3. Detailed NOAA NDBC 3-Meter Discus Buoy riding swell plane 3
      if (l === 3) {
        const bx = w * 0.44;
        const uB = bx / w;
        const yC = evalWave(uB, 3);
        const yL = evalWave(uB - 0.032, 3);
        const yR = evalWave(uB + 0.032, 3);
        const tilt = Math.atan2(yR - yL, w * 0.064);

        ctx.save();
        ctx.translate(bx, yC + 3);
        ctx.rotate(tilt * 0.82);

        const blink = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(this.time * 4.2), 5) + this.high * 0.55;

        // Warm amber strobe reflection cast onto surrounding water crest
        const wRef = ctx.createRadialGradient(0, 14, 4, 0, 14, 72);
        wRef.addColorStop(0, `rgba(251, 191, 36, ${(blink * 0.28).toFixed(3)})`);
        wRef.addColorStop(1, 'rgba(245, 158, 11, 0)');
        ctx.fillStyle = wRef;
        ctx.beginPath(); ctx.ellipse(0, 14, 72, 16, 0, 0, Math.PI * 2); ctx.fill();

        // Brushed aluminum 3-bay lattice mast tower with diagonal cross-bracing
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(-22, -16); ctx.lineTo(-9, -98);
        ctx.moveTo(22, -16); ctx.lineTo(9, -98);
        ctx.moveTo(0, -16); ctx.lineTo(0, -104);
        ctx.stroke();

        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        // Horizontal rungs
        ctx.moveTo(-18, -38); ctx.lineTo(18, -38);
        ctx.moveTo(-14, -62); ctx.lineTo(14, -62);
        ctx.moveTo(-11, -86); ctx.lineTo(11, -86);
        // X-bracing
        ctx.moveTo(-20, -18); ctx.lineTo(16, -38);
        ctx.moveTo(20, -18); ctx.lineTo(-16, -38);
        ctx.moveTo(-16, -38); ctx.lineTo(13, -62);
        ctx.moveTo(16, -38); ctx.lineTo(-13, -62);
        ctx.stroke();

        // Dual angled photovoltaic solar panel arrays with cell gridlines
        for (const side of [-1, 1]) {
          ctx.save();
          ctx.translate(side * 16, -50);
          ctx.rotate(side * 0.14);
          const spG = ctx.createLinearGradient(-13, -10, 13, 10);
          spG.addColorStop(0, '#1e3a5f');
          spG.addColorStop(0.5, '#1d4ed8');
          spG.addColorStop(1, '#0f172a');
          ctx.fillStyle = spG;
          ctx.fillRect(-13, -9, 26, 18);
          ctx.strokeStyle = '#93c5fd';
          ctx.lineWidth = 1;
          ctx.strokeRect(-13, -9, 26, 18);
          ctx.strokeStyle = 'rgba(147, 197, 253, 0.35)';
          ctx.beginPath();
          ctx.moveTo(-13, 0); ctx.lineTo(13, 0);
          ctx.moveTo(-4, -9); ctx.lineTo(-4, 9);
          ctx.moveTo(4, -9); ctx.lineTo(4, 9);
          ctx.stroke();
          ctx.restore();
        }

        // Octagonal metallic radar reflector + anemometer crossbar + VHF whip antenna
        ctx.fillStyle = '#e2e8f0';
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, -84); ctx.lineTo(9, -74); ctx.lineTo(0, -64); ctx.lineTo(-9, -74); ctx.closePath();
        ctx.fill(); ctx.stroke();

        // Anemometer boom & spinning cups
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-24, -94); ctx.lineTo(24, -94);
        ctx.moveTo(-22, -94); ctx.lineTo(-22, -104);
        ctx.moveTo(22, -94); ctx.lineTo(22, -104);
        ctx.stroke();
        const cupSpan = 4 + Math.abs(Math.sin(this.time * (8 + this.energy * 14))) * 4;
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath(); ctx.arc(-22 - cupSpan, -104, 2.2, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(-22 + cupSpan, -104, 2.2, 0, Math.PI * 2); ctx.fill();
        // Wind vane fin
        ctx.beginPath(); ctx.moveTo(22, -104); ctx.lineTo(30, -107); ctx.lineTo(30, -101); ctx.closePath(); ctx.fill();

        // VHF telemetry whip antenna
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(8, -98); ctx.lineTo(13, -130); ctx.stroke();

        // Amber Fresnel Maritime Strobe Beacon with anamorphic flare rays
        const bGlow = ctx.createRadialGradient(0, -108, 2, 0, -108, 42 + blink * 28);
        bGlow.addColorStop(0, `rgba(255, 251, 235, ${Math.min(1, blink).toFixed(2)})`);
        bGlow.addColorStop(0.28, `rgba(251, 191, 36, ${(blink * 0.65).toFixed(2)})`);
        bGlow.addColorStop(1, 'rgba(245, 158, 11, 0)');
        ctx.fillStyle = bGlow;
        ctx.beginPath(); ctx.arc(0, -108, 42 + blink * 28, 0, Math.PI * 2); ctx.fill();

        // Horizontal lens flare ray on peak flash
        if (blink > 0.55) {
          const flareG = ctx.createLinearGradient(-56, -108, 56, -108);
          flareG.addColorStop(0, 'rgba(254, 240, 138, 0)');
          flareG.addColorStop(0.5, `rgba(254, 240, 138, ${((blink - 0.45) * 0.8).toFixed(2)})`);
          flareG.addColorStop(1, 'rgba(254, 240, 138, 0)');
          ctx.fillStyle = flareG;
          ctx.fillRect(-56, -109.5, 112, 3);
        }
        ctx.fillStyle = '#fef9c3';
        ctx.beginPath(); ctx.arc(0, -108, 4.8, 0, Math.PI * 2); ctx.fill();

        // High-visibility NOAA 3-Meter Chamfered Discus Hull
        const hullG = ctx.createLinearGradient(-54, -18, 54, 14);
        hullG.addColorStop(0, '#b45309');
        hullG.addColorStop(0.25, '#f59e0b');
        hullG.addColorStop(0.55, '#fde047');
        hullG.addColorStop(0.85, '#d97706');
        hullG.addColorStop(1, '#78350f');
        ctx.fillStyle = hullG;
        ctx.beginPath();
        ctx.moveTo(-54, -14);
        ctx.lineTo(-42, -20);
        ctx.lineTo(42, -20);
        ctx.lineTo(54, -14);
        ctx.lineTo(42, 12);
        ctx.lineTo(-42, 12);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Black marine rubber rub-rail bumper along upper chine
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(-54, -14, 108, 4.5);

        // Stenciled hull designation
        ctx.font = `800 9.5px ${MONO}`;
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'center';
        ctx.fillText('NOAA  46026', 0, 3);

        // Animated waterline foam collar hugging the hull
        ctx.fillStyle = 'rgba(224, 242, 254, 0.65)';
        for (let f = -3; f <= 3; f++) {
          const fx = f * 14 + Math.sin(this.time * 4 + f) * 3;
          const fr = 6 + Math.abs(Math.sin(this.time * 3.2 + f * 1.4)) * 5;
          ctx.beginPath();
          ctx.ellipse(fx, 11, fr, 2.4, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // 4. Clean Recessed NDBC Swell Spectral Telemetry Bar at Bottom
    const hudH = 44;
    const hudY = h - hudH - 16;
    const hudX = 22;
    const hudW = w - 44;
    ctx.fillStyle = 'rgba(3, 12, 24, 0.78)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(hudX, hudY, hudW, hudH, 8);
    ctx.fill();
    ctx.stroke();

    const sigWave = (1.4 + this.bass * 5.8).toFixed(1);
    const period = (7.2 + this.mid * 6.8).toFixed(1);
    const gustKt = Math.round(14 + this.energy * 38);
    ctx.font = `700 9.5px ${MONO}`;
    ctx.fillStyle = '#bae6fd';
    ctx.textAlign = 'left';
    ctx.fillText(`NDBC 46026 · SAN FRANCISCO BUOY`, hudX + 14, hudY + 18);
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText(`Hs ${sigWave}m  ·  Tp ${period}s  ·  WIND ${gustKt} kt  ·  SST 13.4°C`, hudX + 14, hudY + 34);

    // Compact live directional wave-energy density spectrum on right side of bar
    const spW = Math.min(260, hudW * 0.34);
    const spX = hudX + hudW - spW - 14;
    const barW = spW / 24;
    for (let i = 0; i < 24; i++) {
      const v = this.bands[i];
      const bh = Math.max(2, v * 26);
      ctx.fillStyle = v > 0.6 ? '#67e8f9' : '#0284c7';
      ctx.fillRect(spX + i * barW + 1, hudY + 36 - bh, Math.max(2, barW - 2), bh);
    }

    ctx.font = `700 10px ${MONO}`;
    ctx.fillStyle = '#7dd3fc';
    ctx.textAlign = 'left';
    ctx.fillText(`NOAA PELAGIC TELEMETRY · 37.759°N 122.833°W · SWELL ENERGY SPECTROMETER`, 24, 26);
  }

  _drawVolcano(ctx, w, h) {
    // Stratovolcano eruption & subterranean magma cutaway — pyroclastic plume with dirty lightning, lava rivers & tremor seismogram
    const cx = w * 0.50;
    const craterY = h * 0.38;
    const baseY = h * 0.72;

    // 1. Ember-lit volcanic twilight sky with distant atmospheric sulfur haze
    const sky = ctx.createLinearGradient(0, 0, 0, baseY + 40);
    sky.addColorStop(0, '#070309');
    sky.addColorStop(0.45, '#19080c');
    sky.addColorStop(0.78, '#36120c');
    sky.addColorStop(1, '#521a0f');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Ambient eruption sky bounce glow
    const skyGlow = ctx.createRadialGradient(cx, craterY, 16, cx, craterY, Math.max(w, h) * 0.56);
    skyGlow.addColorStop(0, `rgba(254, 215, 102, ${(0.34 + this.bass * 0.36).toFixed(3)})`);
    skyGlow.addColorStop(0.28, `rgba(234, 88, 12, ${(0.24 + this.energy * 0.24).toFixed(3)})`);
    skyGlow.addColorStop(0.65, 'rgba(127, 29, 29, 0.12)');
    skyGlow.addColorStop(1, 'rgba(10, 4, 8, 0)');
    ctx.fillStyle = skyGlow;
    ctx.fillRect(0, 0, w, baseY + 60);

    // 2. Multi-layered turbulent pyroclastic ash plume billowing from caldera
    const plumeNodes = [];
    for (let p = 0; p < 22; p++) {
      const pu = p / 21;
      const sway = Math.sin(this.time * 0.85 + p * 0.65) * (12 + pu * 68) + pu * w * 0.10;
      const spread = ((p % 3) - 1) * (14 + pu * 58);
      const px = cx + sway + spread;
      const py = craterY - 14 - Math.pow(pu, 0.88) * (h * 0.37);
      const pr = 26 + pu * 84 + this.bass * 24;
      plumeNodes.push([px, py, pr]);

      // Outer dark charcoal ash cauliflower puff
      const pg = ctx.createRadialGradient(px, py + pr * 0.38, pr * 0.08, px, py, pr);
      const heat = Math.max(0.02, (0.48 - pu * 0.44) * (0.6 + this.bass * 0.75));
      pg.addColorStop(0, `rgba(251, 146, 60, ${heat.toFixed(3)})`);
      pg.addColorStop(0.35, `rgba(74, 30, 24, ${(0.55 - pu * 0.18).toFixed(2)})`);
      pg.addColorStop(0.72, `rgba(24, 15, 17, ${(0.72 - pu * 0.22).toFixed(2)})`);
      pg.addColorStop(1, 'rgba(10, 6, 8, 0)');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill();
    }

    // Volcanic "dirty lightning" crackling inside the ash column on high-frequency transients
    if (this.high > 0.20) {
      const tick = Math.floor(this.time * 12);
      ctx.save();
      ctx.lineCap = 'round';
      for (let d = 0; d < 2; d++) {
        const nA = plumeNodes[3 + ((tick + d * 5) % 8)];
        const nB = plumeNodes[11 + ((tick + d * 3) % 8)];
        ctx.strokeStyle = `rgba(196, 181, 253, ${(0.35 + this.high * 0.55).toFixed(2)})`;
        ctx.lineWidth = 3.2;
        const drawDirtyArc = () => {
          ctx.beginPath();
          ctx.moveTo(nA[0], nA[1]);
          for (let s = 1; s < 7; s++) {
            const u = s / 7;
            const jx = Math.sin(s * 7.3 + tick * 2.1 + d * 9) * 26;
            const jy = Math.cos(s * 5.9 + tick * 1.7 + d * 4) * 14;
            ctx.lineTo(nA[0] + (nB[0] - nA[0]) * u + jx, nA[1] + (nB[1] - nA[1]) * u + jy);
          }
          ctx.lineTo(nB[0], nB[1]);
          ctx.stroke();
        };
        drawDirtyArc();
        ctx.strokeStyle = 'rgba(255, 251, 235, 0.88)';
        ctx.lineWidth = 1.1;
        drawDirtyArc();
      }
      ctx.restore();
    }

    // 3. Ballistic volcanic lava bombs & glowing arc trails erupting from the caldera
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < this.sparks.length; i++) {
      const sp = this.sparks[i];
      const t = (sp.phase + this.time * (0.42 + this.energy * 0.65)) % 1;
      const tPrev = Math.max(0, t - 0.045);
      const power = 0.62 + this.bass * 1.15;
      const evalBomb = (tau) => [
        cx + sp.vx * tau * 175 * power,
        craterY - (sp.vy * tau * 245 * power - 210 * tau * tau),
      ];
      const [sx, sy] = evalBomb(t);
      const [px, py] = evalBomb(tPrev);
      if (sy < baseY + 12) {
        ctx.strokeStyle = t < 0.35 ? 'rgba(254, 240, 138, 0.85)' : t < 0.72 ? 'rgba(249, 115, 22, 0.72)' : 'rgba(220, 38, 38, 0.45)';
        ctx.lineWidth = sp.size * (1.15 - t * 0.55);
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(sx, sy); ctx.stroke();
        ctx.fillStyle = t < 0.35 ? '#fef9c3' : '#fb923c';
        ctx.beginPath(); ctx.arc(sx, sy, sp.size * (0.85 - t * 0.35), 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();

    // Distant flanking volcanic ridge silhouettes
    ctx.fillStyle = '#180a0b';
    ctx.beginPath();
    ctx.moveTo(0, baseY + 20);
    ctx.lineTo(w * 0.12, baseY - 46);
    ctx.lineTo(w * 0.24, baseY - 18);
    ctx.lineTo(w * 0.76, baseY - 22);
    ctx.lineTo(w * 0.88, baseY - 58);
    ctx.lineTo(w, baseY - 12);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    // 4. Jagged Stratified Caldera Stratovolcano & Geological Bedrock Cutaway
    const conePts = [
      [0, baseY + 8],
      [w * 0.08, baseY - 6],
      [w * 0.16, baseY - 14],
      [w * 0.25, baseY - 48],
      [w * 0.32, h * 0.56],
      [w * 0.38, h * 0.47],
      [cx - 72, craterY + 14],
      [cx - 56, craterY - 4],
      [cx - 34, craterY + 12],
      [cx + 34, craterY + 12],
      [cx + 58, craterY - 6],
      [cx + 76, craterY + 16],
      [w * 0.63, h * 0.48],
      [w * 0.70, h * 0.57],
      [w * 0.78, baseY - 38],
      [w * 0.88, baseY - 10],
      [w, baseY + 6],
    ];

    const rockG = ctx.createLinearGradient(0, craterY, 0, h);
    rockG.addColorStop(0, '#22100f');
    rockG.addColorStop(0.42, '#160b0c');
    rockG.addColorStop(0.75, '#11090c');
    rockG.addColorStop(1, '#090507');
    ctx.fillStyle = rockG;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (const [x, y] of conePts) ctx.lineTo(x, y);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // Subtle geological strata bands & crater rim glow clipped to the mountain mass
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (const [x, y] of conePts) ctx.lineTo(x, y);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.clip();

    // Layered basalt & tuff strata lines across the subterranean cutaway
    for (let st = 0; st < 7; st++) {
      const sy = h * (0.50 + st * 0.072);
      ctx.strokeStyle = st % 2 === 0 ? 'rgba(120, 62, 48, 0.18)' : 'rgba(251, 146, 60, 0.08)';
      ctx.lineWidth = 2 + (st % 2);
      ctx.beginPath();
      for (let i = 0; i <= 32; i++) {
        const u = i / 32;
        const arch = Math.exp(-Math.pow((u - 0.5) * 4.2, 2)) * 28;
        const y = sy - arch + Math.sin(u * 18 + st * 1.4) * 5;
        if (i === 0) ctx.moveTo(u * w, y); else ctx.lineTo(u * w, y);
      }
      ctx.stroke();
    }

    // Organic meandering molten lava rivers snaking naturally down craggy flanks
    const drawLavaRiver = (pts, widthMul = 1.0) => {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const trace = () => {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length - 1; i++) {
          const mx = (pts[i][0] + pts[i + 1][0]) * 0.5;
          const my = (pts[i][1] + pts[i + 1][1]) * 0.5;
          ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
        }
        ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
      };
      trace();
      ctx.strokeStyle = `rgba(220, 38, 38, ${(0.28 + this.bass * 0.28).toFixed(2)})`;
      ctx.lineWidth = (11 + this.bass * 4) * widthMul;
      ctx.stroke();
      trace();
      ctx.strokeStyle = '#ea580c';
      ctx.lineWidth = (4.2 + this.bass * 1.4) * widthMul;
      ctx.stroke();
      trace();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.3 * widthMul;
      ctx.stroke();
      ctx.restore();
    };
    drawLavaRiver([
      [cx - 38, craterY + 10], [cx - 62, craterY + 26], [cx - 88, h * 0.45],
      [cx - 122, h * 0.49], [cx - 144, h * 0.55], [cx - 188, h * 0.60], [cx - 232, baseY - 2],
    ], 1.0);
    drawLavaRiver([
      [cx - 88, h * 0.45], [cx - 102, h * 0.52], [cx - 134, h * 0.58], [cx - 158, h * 0.65],
    ], 0.58);
    drawLavaRiver([
      [cx + 42, craterY + 11], [cx + 68, craterY + 22], [cx + 98, h * 0.47],
      [cx + 138, h * 0.52], [cx + 162, h * 0.59], [cx + 214, baseY - 6],
    ], 0.88);

    // 5. Pressurized Magma Chamber, Central Conduit & Branching Feeder Dikes
    const conduitW = 13 + this.bass * 16;
    const chRadiusX = 115 + this.bass * 36;
    const chCenterY = h * 0.78;

    // Outer thermal rock-heating halo around magma chamber
    const heatHalo = ctx.createRadialGradient(cx, chCenterY, 24, cx, chCenterY, chRadiusX * 1.9);
    heatHalo.addColorStop(0, `rgba(249, 115, 22, ${(0.42 + this.bass * 0.32).toFixed(2)})`);
    heatHalo.addColorStop(0.5, 'rgba(185, 28, 28, 0.16)');
    heatHalo.addColorStop(1, 'rgba(127, 29, 29, 0)');
    ctx.fillStyle = heatHalo;
    ctx.beginPath(); ctx.ellipse(cx, chCenterY, chRadiusX * 1.9, h * 0.17, 0, 0, Math.PI * 2); ctx.fill();

    // Branching lateral feeder sills/dikes radiating into bedrock
    ctx.strokeStyle = `rgba(249, 115, 22, ${(0.55 + this.mid * 0.40).toFixed(2)})`;
    ctx.lineWidth = 2.6;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + dir * conduitW * 0.8, h * 0.56);
      ctx.quadraticCurveTo(cx + dir * 74, h * 0.59, cx + dir * 134, h * 0.55);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + dir * chRadiusX * 0.65, chCenterY - 12);
      ctx.quadraticCurveTo(cx + dir * (chRadiusX + 55), chCenterY - 28, cx + dir * (chRadiusX + 125), chCenterY - 10);
      ctx.stroke();
    }

    // Molten conduit + subterranean pressurized magma reservoir
    const magG = ctx.createRadialGradient(cx, chCenterY - 18, 12, cx, chCenterY, chRadiusX * 1.15);
    magG.addColorStop(0, '#fef9c3');
    magG.addColorStop(0.28, '#fde047');
    magG.addColorStop(0.58, '#f97316');
    magG.addColorStop(0.88, '#dc2626');
    magG.addColorStop(1, '#7f1d1d');
    ctx.fillStyle = magG;
    ctx.beginPath();
    ctx.moveTo(cx - conduitW, craterY + 6);
    ctx.bezierCurveTo(cx - conduitW * 1.3, h * 0.56, cx - chRadiusX * 1.05, h * 0.67, cx - chRadiusX, chCenterY);
    ctx.quadraticCurveTo(cx - chRadiusX * 0.65, chCenterY + h * 0.085, cx, chCenterY + h * 0.075);
    ctx.quadraticCurveTo(cx + chRadiusX * 0.65, chCenterY + h * 0.085, cx + chRadiusX, chCenterY);
    ctx.bezierCurveTo(cx + chRadiusX * 1.05, h * 0.67, cx + conduitW * 1.3, h * 0.56, cx + conduitW, craterY + 6);
    ctx.closePath();
    ctx.fill();

    // Glowing thermal convection filaments surging upward inside the magma conduit
    ctx.save();
    ctx.lineCap = 'round';
    for (let f = -1; f <= 1; f++) {
      ctx.strokeStyle = f === 0 ? 'rgba(255, 251, 235, 0.42)' : 'rgba(253, 224, 71, 0.28)';
      ctx.lineWidth = f === 0 ? 3.2 : 1.8;
      ctx.beginPath();
      for (let s = 0; s <= 16; s++) {
        const u = s / 16;
        const fy = chCenterY - u * (chCenterY - craterY - 10);
        const fx = cx + f * (conduitW * 0.36 + (1 - u) * 24) + Math.sin(u * 9 - this.time * 4.2 + f * 1.7) * (6 + (1 - u) * 10);
        if (s === 0) ctx.moveTo(fx, fy); else ctx.lineTo(fx, fy);
      }
      ctx.stroke();
    }
    ctx.restore();
    ctx.restore();

    // Bright incandescent rim-light outlining the upper crater lips
    ctx.strokeStyle = `rgba(253, 186, 116, ${(0.45 + this.bass * 0.45).toFixed(2)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 72, craterY + 14);
    ctx.lineTo(cx - 56, craterY - 4);
    ctx.lineTo(cx - 34, craterY + 12);
    ctx.lineTo(cx + 34, craterY + 12);
    ctx.lineTo(cx + 58, craterY - 6);
    ctx.lineTo(cx + 76, craterY + 16);
    ctx.stroke();

    // 6. Recessed USGS Harmonic Tremor Seismogram & Spectral Cutaway Bar
    const panX = 24, panW = w - 48, panH = 66, panY = h - panH - 16;
    ctx.fillStyle = 'rgba(8, 4, 6, 0.84)';
    ctx.strokeStyle = 'rgba(249, 115, 22, 0.32)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(panX, panY, panW, panH, 8);
    ctx.fill();
    ctx.stroke();

    // Left half: live harmonic tremor seismogram
    const waveX = panX + 14, waveW = panW * 0.46, waveMidY = panY + 38;
    ctx.font = `700 8.5px ${MONO}`;
    ctx.fillStyle = '#fdba74';
    ctx.textAlign = 'left';
    ctx.fillText('HARMONIC TREMOR · STA KILA-HHZ (1–8 Hz)', waveX, panY + 15);
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.16)';
    ctx.beginPath(); ctx.moveTo(waveX, waveMidY); ctx.lineTo(waveX + waveW, waveMidY); ctx.stroke();
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 88; i++) {
      const idx = (this.seisHead - 87 + i + 220) % 220;
      const x = waveX + (i / 87) * waveW;
      const y = waveMidY - this.seisBuf[idx] * 20;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Right half: 32-band volcanic infrasound & tremor spectrum
    const specX = panX + panW * 0.52, specW = panW * 0.46;
    ctx.fillStyle = '#fca5a5';
    ctx.fillText(`CHAMBER ${(124 + this.bass * 96).toFixed(0)} MPa · SO₂ ${(460 + this.energy * 1940).toFixed(0)} t/d · VEI ${Math.min(6, 2 + Math.floor(this.bass * 4.2))}`, specX, panY + 15);
    const bw = specW / 32;
    for (let i = 0; i < 32; i++) {
      const bh = Math.max(2, this.bands[i] * 34);
      const bx = specX + i * bw + 1;
      const bgCol = this.bands[i] > 0.65 ? '#fde047' : this.bands[i] > 0.35 ? '#f97316' : '#dc2626';
      ctx.fillStyle = bgCol;
      ctx.fillRect(bx, panY + panH - 10 - bh, Math.max(2, bw - 2), bh);
    }

    ctx.font = `700 10px ${MONO}`;
    ctx.fillStyle = '#fdba74';
    ctx.textAlign = 'left';
    ctx.fillText(`USGS VOLCANO OBSERVATORY · CALDERA HARMONIC TREMOR & MAGMA PRESSURE CUTAWAY`, 24, 26);
  }

  _drawAuroraMagnetometer(ctx, w, h) {
    // High-latitude boreal night sky with shimmering aurora curtains + 3-Axis Fluxgate Magnetometer strip
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.62);
    sky.addColorStop(0, '#020612');
    sky.addColorStop(0.65, '#041222');
    sky.addColorStop(1, '#071d2c');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i];
      ctx.fillStyle = `rgba(226, 232, 240, ${(0.3 + 0.55 * Math.sin(this.time * 1.6 + s.tw)).toFixed(2)})`;
      ctx.beginPath(); ctx.arc(s.x * w, s.y * h * 0.85, s.r, 0, Math.PI * 2); ctx.fill();
    }

    // Living undulating emerald/cyan/violet auroral curtains driven by 32 FFT bands
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let r = 0; r < 3; r++) {
      const baseY = h * (0.24 + r * 0.085);
      for (let i = 0; i < 64; i++) {
        const u = i / 63;
        const x = u * w;
        const b = this.bands[Math.min(31, (i >> 1) + r * 2) % 32];
        const yBot = baseY + Math.sin(u * 5.2 + this.time * (0.48 + r * 0.14) + r * 1.7) * 34;
        const curH = 48 + b * (h * 0.24);
        const colG = ctx.createLinearGradient(0, yBot - curH, 0, yBot);
        if (r === 0) {
          colG.addColorStop(0, 'rgba(192, 132, 252, 0)');
          colG.addColorStop(0.35, `rgba(168, 85, 247, ${(0.12 + b * 0.34).toFixed(3)})`);
          colG.addColorStop(0.85, `rgba(52, 211, 153, ${(0.28 + b * 0.52).toFixed(3)})`);
          colG.addColorStop(1, 'rgba(16, 185, 129, 0)');
        } else {
          colG.addColorStop(0, 'rgba(56, 189, 248, 0)');
          colG.addColorStop(0.5, `rgba(56, 189, 248, ${(0.12 + b * 0.28).toFixed(3)})`);
          colG.addColorStop(0.88, `rgba(52, 211, 153, ${(0.22 + b * 0.48).toFixed(3)})`);
          colG.addColorStop(1, 'rgba(16, 185, 129, 0)');
        }
        ctx.fillStyle = colG;
        ctx.fillRect(x, yBot - curH, w / 60 + 2, curH);
      }
    }
    ctx.restore();

    // Lower Observatory Glass Magnetometer Panel (3-Axis Fluxgate X/Y/Z + Planetary Kp Index)
    const panY = h * 0.56, panH = h * 0.40;
    ctx.fillStyle = 'rgba(4, 10, 20, 0.84)';
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.24)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(22, panY, w - 44, panH, 10); ctx.fill(); ctx.stroke();

    const cols = ['#34d399', '#38bdf8', '#c084fc'];
    const axes = ['Bx NORTH', 'By EAST', 'Bz VERT'];
    const bufs = [this.magX, this.magY, this.magZ];
    const plotX = 112, plotW = w - 210;

    if (this.showEqLine !== false) {
      for (let a = 0; a < 3; a++) {
        const cy = panY + panH * (0.20 + a * 0.30);
        ctx.font = `700 9.5px ${MONO}`;
        ctx.fillStyle = cols[a];
        ctx.textAlign = 'left';
        ctx.fillText(axes[a], 36, cy + 3);
        ctx.strokeStyle = 'rgba(148,163,184,0.12)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(plotX, cy); ctx.lineTo(plotX + plotW, cy); ctx.stroke();

        ctx.strokeStyle = cols[a];
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < 96; i++) {
          const idx = (this.magHead + i + 1) % 96;
          const x = plotX + (i / 95) * plotW;
          const y = cy - bufs[a][idx] * (panH * 0.11);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }

    // Right-hand Planetary Kp Geomagnetic Storm Bar Meter (Kp 1..9)
    const kp = Math.min(9, Math.max(1, Math.round(1.5 + this.energy * 8.2)));
    const kpX = w - 82;
    ctx.font = `700 9px ${MONO}`;
    ctx.fillStyle = kp >= 6 ? '#f43f5e' : '#34d399';
    ctx.textAlign = 'center';
    ctx.fillText(`Kp ${kp}`, kpX + 24, panY + 20);
    for (let k = 1; k <= 9; k++) {
      const ky = panY + panH - 14 - k * ((panH - 42) / 9);
      ctx.fillStyle = k <= kp ? (k >= 7 ? '#ef4444' : k >= 5 ? '#f59e0b' : '#34d399') : 'rgba(148,163,184,0.12)';
      ctx.fillRect(kpX + 8, ky, 32, ((panH - 42) / 9) - 3);
    }

    ctx.font = `700 10px ${MONO}`;
    ctx.fillStyle = '#6ee7b7';
    ctx.textAlign = 'left';
    ctx.fillText(`TROMSØ FLUXGATE MAGNETOMETER · Bz ${(-2 - this.bass * 18).toFixed(1)} nT · G${Math.max(0, kp - 4)} STORM`, 24, 26);
  }
}
