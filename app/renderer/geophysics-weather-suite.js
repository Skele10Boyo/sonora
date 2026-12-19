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
    // Supercell thunderhead storm over mountain ridge with forked atmospheric discharge
    const flash = Math.max(0, (this.bass - 0.36) * 1.45);
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, flash > 0.35 ? '#1c2642' : '#050814');
    sky.addColorStop(0.55, flash > 0.35 ? '#162038' : '#0a1020');
    sky.addColorStop(1, '#04060c');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Backlit layered cumulonimbus anvil clouds illuminated from inside by lightning
    for (let c = 0; c < 9; c++) {
      const cx = w * (0.08 + (c / 8) * 0.84) + Math.sin(this.time * 0.25 + c) * 18;
      const cy = h * (0.14 + (c % 3) * 0.055);
      const cr = Math.min(w, h) * (0.16 + (c % 2) * 0.06);
      const b = this.bands[(c * 3) % 32];
      const cg = ctx.createRadialGradient(cx, cy, cr * 0.1, cx, cy, cr);
      cg.addColorStop(0, `rgba(125, 211, 252, ${(0.08 + b * 0.34 + flash * 0.2).toFixed(3)})`);
      cg.addColorStop(0.55, 'rgba(30, 41, 66, 0.52)');
      cg.addColorStop(1, 'rgba(7, 10, 20, 0)');
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.arc(cx, cy, cr, 0, Math.PI * 2); ctx.fill();
    }

    // Slanted rain curtain streaks
    ctx.strokeStyle = 'rgba(148, 197, 255, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let r = 0; r < 48; r++) {
      const rx = ((r * 97 + this.time * 140) % (w + 80)) - 40;
      const ry = ((r * 131 + this.time * 520) % h);
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 8, ry + 26);
    }
    ctx.stroke();

    // Branching multi-layered plasma lightning bolts
    const bolts = 6;
    const ridgeY = h * 0.84;
    for (let bIdx = 0; bIdx < bolts; bIdx++) {
      const amp = this.bands[bIdx * 5];
      if (amp < 0.09) continue;
      const bx = w * (0.13 + (bIdx / (bolts - 1)) * 0.74);
      const pts = [[bx, h * 0.16]];
      let curX = bx;
      const segs = 12;
      for (let seg = 1; seg <= segs; seg++) {
        const y = h * 0.16 + (seg / segs) * (ridgeY - h * 0.16);
        const jit = Math.sin(seg * 5.1 + Math.floor(this.time * 14) * 1.9 + bIdx * 4.3) * (16 + amp * 42);
        curX = bx + jit;
        pts.push([curX, y]);
      }

      // Outer violet/cyan ionized plasma glow
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = `rgba(96, 165, 250, ${(0.22 + amp * 0.45).toFixed(3)})`;
      ctx.lineWidth = 7 + amp * 12;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();

      // Secondary stepped-leader branches
      ctx.strokeStyle = `rgba(186, 230, 253, ${(0.35 + amp * 0.55).toFixed(3)})`;
      ctx.lineWidth = 1.2 + amp * 1.6;
      for (let s = 3; s < segs - 2; s += 3) {
        const [sx, sy] = pts[s];
        const dir = (s + bIdx) % 2 === 0 ? 1 : -1;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        const mx = sx + dir * (22 + amp * 28), my = sy + 28;
        ctx.lineTo(mx, my);
        ctx.lineTo(mx + dir * 18, my + 32);
        ctx.stroke();
      }

      // Incandescent white-hot channel core
      ctx.strokeStyle = `rgba(248, 250, 252, ${(0.55 + amp * 0.45).toFixed(3)})`;
      ctx.lineWidth = 1.4 + amp * 2.8;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();
      ctx.restore();
    }

    // Dark mountain ridge silhouette at bottom with subtle lightning rim-glow
    ctx.fillStyle = '#060911';
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i <= 24; i++) {
      const u = i / 24;
      const py = ridgeY + Math.sin(u * 13.5) * 18 + Math.cos(u * 29.0) * 9 - (i % 5 === 2 ? 22 : 0);
      ctx.lineTo(u * w, py);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    ctx.font = `700 10px ${MONO}`;
    ctx.fillStyle = '#7dd3fc';
    ctx.textAlign = 'left';
    ctx.fillText(`LIGHTNING MAPPING ARRAY · E-FIELD ${(8 + this.energy * 92).toFixed(1)} kV/m · ${Math.round(14 + this.bass * 180)} kA`, 24, 26);
  }

  _drawOceanBuoy(ctx, w, h) {
    // Deep pelagic night sky + sunlit moonlit ocean horizon + NOAA NDBC discus buoy
    const horY = h * 0.44;
    const sky = ctx.createLinearGradient(0, 0, 0, horY);
    sky.addColorStop(0, '#020814');
    sky.addColorStop(0.65, '#071b30');
    sky.addColorStop(1, '#103554');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horY);

    // Subtle starry sky & distant moonlight glow
    for (let i = 0; i < 40; i++) {
      const s = this.stars[i];
      ctx.fillStyle = `rgba(224, 242, 254, ${(0.35 + 0.45 * Math.sin(this.time * 1.4 + s.tw)).toFixed(2)})`;
      ctx.beginPath(); ctx.arc(s.x * w, s.y * horY * 1.3, s.r, 0, Math.PI * 2); ctx.fill();
    }
    const moonG = ctx.createRadialGradient(w * 0.76, horY * 0.42, 4, w * 0.76, horY * 0.42, 110);
    moonG.addColorStop(0, 'rgba(224, 242, 254, 0.85)');
    moonG.addColorStop(0.2, 'rgba(125, 211, 252, 0.22)');
    moonG.addColorStop(1, 'rgba(14, 165, 233, 0)');
    ctx.fillStyle = moonG;
    ctx.beginPath(); ctx.arc(w * 0.76, horY * 0.42, 110, 0, Math.PI * 2); ctx.fill();

    // Deep abyssal sea backdrop
    const sea = ctx.createLinearGradient(0, horY, 0, h);
    sea.addColorStop(0, '#07243b');
    sea.addColorStop(0.45, '#041629');
    sea.addColorStop(1, '#020914');
    ctx.fillStyle = sea;
    ctx.fillRect(0, horY, w, h - horY);

    // Compute buoy surface elevation & pitch slope on primary swell layer (l === 2)
    const evalWave = (u, l) => {
      const b = this.bands[(Math.floor(u * 28) + l * 4) % 32];
      const base = horY + l * (h * 0.105);
      const amp = (10 + l * 4) + b * (24 + l * 10);
      return base + Math.sin(u * (8.5 - l * 0.8) + this.time * (1.8 + l * 0.35) + l * 1.4) * amp
        + Math.cos(u * 15 - this.time * 2.4 + l) * (4 + this.mid * 10);
    };

    // 5 layered translucent Gerstner ocean swell planes with buoy sandwiched naturally at layer 2
    const palette = [
      ['rgba(12, 54, 84, 0.92)', 'rgba(56, 189, 248, 0.35)'],
      ['rgba(10, 46, 74, 0.94)', 'rgba(56, 189, 248, 0.48)'],
      ['rgba(8, 38, 66, 0.96)', 'rgba(125, 211, 252, 0.78)'],
      ['rgba(5, 28, 52, 0.96)', 'rgba(56, 189, 248, 0.62)'],
      ['rgba(3, 18, 36, 0.98)', 'rgba(14, 165, 233, 0.48)'],
    ];
    for (let l = 0; l < 5; l++) {
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i <= 64; i++) {
        const u = i / 64;
        ctx.lineTo(u * w, evalWave(u, l));
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = palette[l][0];
      ctx.fill();

      // Foaming specular wave crest
      ctx.beginPath();
      for (let i = 0; i <= 64; i++) {
        const u = i / 64;
        const wy = evalWave(u, l);
        if (i === 0) ctx.moveTo(u * w, wy); else ctx.lineTo(u * w, wy);
      }
      ctx.strokeStyle = palette[l][1];
      ctx.lineWidth = l === 2 ? 2.4 : 1.5;
      ctx.stroke();

      // Render detailed NOAA NDBC 3-Meter Discus Buoy riding swell plane 2
      if (l === 2) {
        const bx = w * 0.5;
        const yC = evalWave(0.5, 2);
        const yL = evalWave(0.47, 2);
        const yR = evalWave(0.53, 2);
        const tilt = Math.atan2(yR - yL, w * 0.06);

        ctx.save();
        ctx.translate(bx, yC + 4);
        ctx.rotate(tilt * 0.85);

        // Aluminum instrument lattice mast
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(-14, -10); ctx.lineTo(-5, -62);
        ctx.moveTo(14, -10); ctx.lineTo(5, -62);
        ctx.moveTo(-10, -28); ctx.lineTo(10, -28);
        ctx.moveTo(-7, -46); ctx.lineTo(7, -46);
        ctx.stroke();

        // Solar panel wing & anemometer mast
        ctx.fillStyle = '#1e3a5f';
        ctx.strokeStyle = '#93c5fd';
        ctx.lineWidth = 1;
        ctx.fillRect(-13, -44, 26, 12);
        ctx.strokeRect(-13, -44, 26, 12);

        // Blinking amber maritime navigation beacon on top
        const blink = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(this.time * 4.5), 4) + this.high * 0.5;
        const bGlow = ctx.createRadialGradient(0, -68, 2, 0, -68, 28 + this.high * 18);
        bGlow.addColorStop(0, `rgba(254, 240, 138, ${Math.min(1, blink).toFixed(2)})`);
        bGlow.addColorStop(0.35, `rgba(245, 158, 11, ${(blink * 0.55).toFixed(2)})`);
        bGlow.addColorStop(1, 'rgba(245, 158, 11, 0)');
        ctx.fillStyle = bGlow;
        ctx.beginPath(); ctx.arc(0, -68, 32, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fef08a';
        ctx.beginPath(); ctx.arc(0, -68, 4.5, 0, Math.PI * 2); ctx.fill();

        // High-visibility NOAA yellow/orange discus hull with '46026' hull stencil
        const hullG = ctx.createLinearGradient(-34, -14, 34, 8);
        hullG.addColorStop(0, '#f59e0b');
        hullG.addColorStop(0.5, '#fbbf24');
        hullG.addColorStop(1, '#b45309');
        ctx.fillStyle = hullG;
        ctx.beginPath();
        ctx.moveTo(-34, -10);
        ctx.lineTo(34, -10);
        ctx.lineTo(26, 10);
        ctx.lineTo(-26, 10);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.font = `800 8px ${MONO}`;
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'center';
        ctx.fillText('NOAA 46026', 0, 2);
        ctx.restore();
      }
    }

    ctx.font = `700 10px ${MONO}`;
    ctx.fillStyle = '#7dd3fc';
    ctx.textAlign = 'left';
    ctx.fillText(`NDBC BUOY 46026 · SIG WAVE HT ${(1.2 + this.bass * 5.6).toFixed(1)}m · SWELL ${(7.4 + this.mid * 6.2).toFixed(1)}s`, 24, 26);
  }

  _drawVolcano(ctx, w, h) {
    // Twilight volcanic observatory cutaway — convective ash plume, ballistic lava fountain & subterranean magma chamber
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.72);
    sky.addColorStop(0, '#09040a');
    sky.addColorStop(0.55, '#1d090b');
    sky.addColorStop(1, '#36110c');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5, craterY = h * 0.42, baseY = h * 0.76;

    // Convective backlit ash & sulfur plume billowing upward
    for (let p = 0; p < 12; p++) {
      const pu = p / 11;
      const px = cx + Math.sin(this.time * 0.9 + p * 0.8) * (18 + pu * 65) + pu * 42;
      const py = craterY - 12 - pu * (h * 0.36);
      const pr = 28 + pu * 72 + this.bass * 26;
      const pg = ctx.createRadialGradient(px, py + pr * 0.3, pr * 0.1, px, py, pr);
      pg.addColorStop(0, `rgba(251, 146, 60, ${(Math.max(0.03, (0.34 - pu * 0.28) * (0.6 + this.bass))).toFixed(3)})`);
      pg.addColorStop(0.55, 'rgba(38, 22, 22, 0.52)');
      pg.addColorStop(1, 'rgba(12, 6, 8, 0)');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill();
    }

    // Incandescent ballistic volcanic bombs & glowing embers erupting from crater
    for (let i = 0; i < this.sparks.length; i++) {
      const sp = this.sparks[i];
      const t = (sp.phase + this.time * (0.45 + this.energy * 0.75)) % 1;
      const power = 0.55 + this.bass * 1.15;
      const sx = cx + sp.vx * t * 145 * power;
      const sy = craterY - (sp.vy * t * 230 * power - 190 * t * t);
      if (sy < baseY) {
        ctx.fillStyle = t < 0.35 ? '#fef08a' : t < 0.7 ? '#fb923c' : '#ef4444';
        ctx.beginPath(); ctx.arc(sx, sy, sp.size * (1 - t * 0.45), 0, Math.PI * 2); ctx.fill();
      }
    }

    // Crater magma throat glow
    const glow = ctx.createRadialGradient(cx, craterY, 8, cx, craterY, 130 + this.bass * 80);
    glow.addColorStop(0, `rgba(254, 240, 138, ${(0.55 + this.bass * 0.45).toFixed(2)})`);
    glow.addColorStop(0.4, `rgba(249, 115, 22, ${(0.38 + this.energy * 0.35).toFixed(2)})`);
    glow.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(cx, craterY, 140 + this.bass * 80, 0, Math.PI * 2); ctx.fill();

    // Stratified basalt stratovolcano silhouette & subterranean cutaway
    ctx.fillStyle = '#140908';
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, baseY);
    ctx.lineTo(w * 0.14, baseY - 12);
    ctx.lineTo(cx - 56, craterY);
    ctx.lineTo(cx - 28, craterY + 14);
    ctx.lineTo(cx + 28, craterY + 14);
    ctx.lineTo(cx + 56, craterY);
    ctx.lineTo(w * 0.86, baseY - 12);
    ctx.lineTo(w, baseY);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // Glowing molten magma conduit & pressurized subterranean chamber
    const conduitW = 14 + this.bass * 18;
    const magG = ctx.createLinearGradient(0, craterY, 0, h * 0.94);
    magG.addColorStop(0, '#fef08a');
    magG.addColorStop(0.35, '#f97316');
    magG.addColorStop(1, '#b91c1c');
    ctx.fillStyle = magG;
    ctx.beginPath();
    ctx.moveTo(cx - conduitW, craterY + 8);
    ctx.quadraticCurveTo(cx - conduitW * 1.4, h * 0.66, cx - 86 - this.bass * 24, h * 0.88);
    ctx.quadraticCurveTo(cx, h * 0.96, cx + 86 + this.bass * 24, h * 0.88);
    ctx.quadraticCurveTo(cx + conduitW * 1.4, h * 0.66, cx + conduitW, craterY + 8);
    ctx.closePath();
    ctx.fill();

    // Bottom harmonic tremor spectrum bars inlaid into bedrock cutaway
    const pad = w * 0.08, bw = (w * 0.84) / 32;
    for (let i = 0; i < 32; i++) {
      const bh = this.bands[i] * (h * 0.18);
      const bx = pad + i * bw + 2;
      ctx.fillStyle = this.bands[i] > 0.65 ? '#fde047' : i % 2 === 0 ? '#f97316' : '#ef4444';
      ctx.fillRect(bx, h - 22 - bh, Math.max(2, bw - 4), bh);
    }

    ctx.font = `700 10px ${MONO}`;
    ctx.fillStyle = '#fdba74';
    ctx.textAlign = 'left';
    ctx.fillText(`VOLCANIC HARMONIC TREMOR · CHAMBER ${(118 + this.bass * 94).toFixed(0)} MPa · SO₂ ${(420 + this.energy * 1850).toFixed(0)} t/d`, 24, 26);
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
