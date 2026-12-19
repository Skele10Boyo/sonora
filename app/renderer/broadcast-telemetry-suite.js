import { extractLogBands } from './dynamics-tuner.js';

const MONO = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';
const CALLSIGNS = [
  'UAL418', 'DAL902', 'AAL114', 'BAW287', 'AFR066', 'DLH454', 'SWA831', 'JBU512',
  'KLM605', 'QFA012', 'ANA008', 'SIA032', 'CPA881', 'UAE215', 'ACA759', 'VIR024',
];

function infernoColor(v) {
  const t = Math.max(0, Math.min(1, v));
  if (t < 0.25) {
    const u = t / 0.25;
    return `rgb(${Math.round(8 + u * 38)}, ${Math.round(12 + u * 18)}, ${Math.round(32 + u * 88)})`;
  }
  if (t < 0.55) {
    const u = (t - 0.25) / 0.30;
    return `rgb(${Math.round(46 + u * 165)}, ${Math.round(30 + u * 35)}, ${Math.round(120 - u * 25)})`;
  }
  if (t < 0.82) {
    const u = (t - 0.55) / 0.27;
    return `rgb(${Math.round(211 + u * 44)}, ${Math.round(65 + u * 125)}, ${Math.round(95 - u * 75)})`;
  }
  const u = (t - 0.82) / 0.18;
  return `rgb(255, ${Math.round(190 + u * 65)}, ${Math.round(20 + u * 215)})`;
}

export class BroadcastTelemetrySuite {
  constructor() {
    this.time = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.showEqLine = true;

    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.traceA = new Float32Array(128);
    this.traceB = new Float32Array(128);
    this.traceC = new Float32Array(128);
    this.traceHead = 0;

    this.sweepAngle = 0;
    this.blipAngle = new Float32Array(16);
    this.blipDist = new Float32Array(16);
    this.blipAlpha = new Float32Array(16);
    this.blipFl = new Int16Array(16);
    this.blipSpd = new Int16Array(16);
    for (let i = 0; i < 16; i++) {
      this.blipAngle[i] = (i / 16) * Math.PI * 2 + 0.19;
      this.blipDist[i] = 0.22 + ((i * 37) % 68) / 100;
      this.blipFl[i] = 40 + ((i * 23) % 240);
      this.blipSpd[i] = 180 + ((i * 19) % 140);
    }

    this.wfCols = 64;
    this.wfRows = 56;
    this.wfData = new Float32Array(this.wfCols * this.wfRows);
    this.wfHead = 0;

    this.ppmL = 0;
    this.ppmR = 0;
    this.ppmPeakL = 0;
    this.ppmPeakR = 0;

    this.variants = {
      'tele-f1-pitwall': 0,
      'tele-bbc-pips': 0,
      'tele-apollo-capcom': 0,
      'tele-atc-radar': 0,
      'tele-weather-doppler': 0,
      'tele-sdr-waterfall': 0,
    };
  }

  onAction(mode, idx) {
    if (mode in this.variants) this.variants[mode] = idx;
  }

  _updateAudio(binsOrData, dt) {
    const stats = extractLogBands(binsOrData, this.bands, this.peaks, dt, {
      minHz: 24, maxHz: 19000, attack: 40, release: 12, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;

    const lRaw = binsOrData?.rmsL ?? (this.bass * 0.7 + this.energy * 0.6);
    const rRaw = binsOrData?.rmsR ?? (this.mid * 0.7 + this.energy * 0.6);
    const att = 1 - Math.exp(-dt * 28);
    const rel = 1 - Math.exp(-dt * 6.0);
    const lTgt = stats.active ? Math.min(1, Math.pow(lRaw, 0.6) * 1.35) : 0;
    const rTgt = stats.active ? Math.min(1, Math.pow(rRaw, 0.6) * 1.35) : 0;
    this.ppmL += (lTgt - this.ppmL) * (lTgt > this.ppmL ? att : rel);
    this.ppmR += (rTgt - this.ppmR) * (rTgt > this.ppmR ? att : rel);
    this.ppmPeakL = Math.max(this.ppmL, this.ppmPeakL * Math.exp(-dt * 0.9));
    this.ppmPeakR = Math.max(this.ppmR, this.ppmPeakR * Math.exp(-dt * 0.9));

    this.traceHead = (this.traceHead + 1) % 128;
    const wMain = binsOrData?.timeL || binsOrData?.waveMain;
    this.traceA[this.traceHead] = stats.active ? (wMain ? Math.min(1, Math.abs(wMain[0]) * 2.2 + this.energy * 0.52) : this.bass) : 0;
    this.traceB[this.traceHead] = stats.active ? Math.min(1, this.high * 1.15) : 0;
    this.traceC[this.traceHead] = stats.active ? Math.min(1, this.mid * 1.05) : 0;

    this.sweepAngle = (this.sweepAngle + dt * (1.25 + this.energy * 1.1)) % (Math.PI * 2);
    const decBlip = Math.exp(-dt * 0.72);
    for (let i = 0; i < 16; i++) {
      // Brighten sharply when sweep passes target angle
      const diff = Math.abs(((this.sweepAngle - this.blipAngle[i] + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      const hit = diff < 0.14 ? 1.0 : 0;
      this.blipAlpha[i] = Math.max(hit, this.bands[i * 2] * 0.85, this.blipAlpha[i] * decBlip);
    }

    this.wfHead = (this.wfHead + 1) % this.wfRows;
    const rowOff = this.wfHead * this.wfCols;
    for (let c = 0; c < this.wfCols; c++) {
      const f = (c / (this.wfCols - 1)) * 31;
      const b0 = Math.floor(f), b1 = Math.min(31, b0 + 1), fr = f - b0;
      this.wfData[rowOff + c] = this.bands[b0] * (1 - fr) + this.bands[b1] * fr;
    }
  }

  _drawPpmMeter(ctx, x, y, w, h, level, peak, label) {
    // Classic BBC Type IIa black-face broadcast PPM
    ctx.fillStyle = '#07090d';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 8); ctx.fill();
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.22)'; ctx.lineWidth = 1.5; ctx.stroke();

    const cx = x + w * 0.5;
    const pivY = y + h * 1.12;
    const arcR = Math.min(w * 0.56, h * 0.94);

    // Calibrated 1..7 PPM scale arc
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, pivY, arcR, -Math.PI * 0.78, -Math.PI * 0.22);
    ctx.stroke();

    ctx.font = `700 10px ${MONO}`;
    ctx.textAlign = 'center';
    for (let n = 1; n <= 7; n++) {
      const u = (n - 1) / 6;
      const a = -Math.PI * 0.78 + u * (Math.PI * 0.56);
      const tx0 = cx + Math.cos(a) * (arcR - 6);
      const ty0 = pivY + Math.sin(a) * (arcR - 6);
      const tx1 = cx + Math.cos(a) * (arcR + 6);
      const ty1 = pivY + Math.sin(a) * (arcR + 6);
      ctx.strokeStyle = n >= 6 ? '#ef4444' : '#f8fafc';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(tx0, ty0); ctx.lineTo(tx1, ty1); ctx.stroke();
      ctx.fillStyle = n >= 6 ? '#f87171' : '#e2e8f0';
      ctx.fillText(String(n), cx + Math.cos(a) * (arcR - 17), pivY + Math.sin(a) * (arcR - 17) + 3);
    }

    // Peak marker tick
    const pkAng = -Math.PI * 0.78 + Math.min(1, peak) * (Math.PI * 0.56);
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(pkAng) * (arcR - 9), pivY + Math.sin(pkAng) * (arcR - 9));
    ctx.lineTo(cx + Math.cos(pkAng) * (arcR + 7), pivY + Math.sin(pkAng) * (arcR + 7));
    ctx.stroke();

    // Moving coil needle clipped inside meter face
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x + 2, y + 2, w - 4, h - 4, 6); ctx.clip();
    const ang = -Math.PI * 0.78 + Math.min(1, level) * (Math.PI * 0.56);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx, pivY);
    ctx.lineTo(cx + Math.cos(ang) * (arcR + 3), pivY + Math.sin(ang) * (arcR + 3));
    ctx.stroke();
    ctx.restore();

    ctx.font = `700 9px ${MONO}`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left';
    ctx.fillText(label, x + 12, y + h - 10);
    ctx.textAlign = 'right';
    ctx.fillStyle = level > 0.78 ? '#ef4444' : '#38bdf8';
    ctx.fillText(`PPM ${(1 + level * 6).toFixed(1)}`, x + w - 12, y + h - 10);
  }

  _renderF1Pitwall(ctx, w, h) {
    const pad = 24;
    ctx.fillStyle = '#060911';
    ctx.fillRect(0, 0, w, h);

    // Top FIA RPM Shift-Light Strip (15 LEDs: 5 green, 5 red, 5 purple)
    const ledCount = 15;
    const ledLit = Math.round(this.energy * ledCount);
    const stripW = Math.min(420, w * 0.42);
    const stripX = (w - stripW) * 0.5;
    for (let i = 0; i < ledCount; i++) {
      const lx = stripX + (i + 0.5) * (stripW / ledCount);
      const col = i < 5 ? '#22c55e' : i < 10 ? '#ef4444' : '#a855f7';
      const on = i < ledLit;
      ctx.fillStyle = on ? col : 'rgba(255,255,255,0.08)';
      ctx.beginPath(); ctx.arc(lx, 22, 5.5, 0, Math.PI * 2); ctx.fill();
      if (on) {
        ctx.fillStyle = col + '44';
        ctx.beginPath(); ctx.arc(lx, 22, 11, 0, Math.PI * 2); ctx.fill();
      }
    }

    const gear = 1 + Math.min(7, Math.floor(this.bass * 8));
    const kph = Math.round(112 + this.energy * 224);
    const rpm = Math.round(6800 + this.energy * 6400);
    ctx.font = `800 11px ${MONO}`; ctx.fillStyle = '#f8fafc'; ctx.textAlign = 'left';
    ctx.fillText('F1 PITWALL // LIVE CAR 01 TELEMETRY', pad, 26);
    ctx.textAlign = 'right'; ctx.fillStyle = '#ef4444';
    ctx.fillText(`DRS ${this.high > 0.4 ? 'OPEN' : 'ARMED'}  ·  ERS ${Math.round(45 + this.mid * 52)}%`, w - pad, 26);

    // Left panel: G-Force Friction Circle + 4 Thermal Tyres
    const leftW = Math.max(60, Math.min(230, w * 0.23));
    const topY = 44, panelH = Math.max(40, h - topY - pad);
    ctx.fillStyle = '#0b101c';
    ctx.beginPath(); ctx.roundRect(pad, topY, leftW, panelH, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(148,163,184,0.16)'; ctx.lineWidth = 1.2; ctx.stroke();

    const gCx = pad + leftW * 0.5, gCy = topY + Math.min(115, panelH * 0.28);
    const gR = Math.max(8, Math.min(leftW * 0.36, panelH * 0.21));
    ctx.strokeStyle = 'rgba(148,163,184,0.22)'; ctx.lineWidth = 1;
    [0.33, 0.66, 1].forEach((f) => { ctx.beginPath(); ctx.arc(gCx, gCy, gR * f, 0, Math.PI * 2); ctx.stroke(); });
    ctx.beginPath(); ctx.moveTo(gCx - gR, gCy); ctx.lineTo(gCx + gR, gCy); ctx.moveTo(gCx, gCy - gR); ctx.lineTo(gCx, gCy + gR); ctx.stroke();
    const gxDot = gCx + Math.sin(this.time * 2.1) * this.mid * gR * 0.85;
    const gyDot = gCy - (this.bass - this.high * 0.6) * gR * 0.85;
    ctx.fillStyle = '#ef4444';
    ctx.beginPath(); ctx.arc(gxDot, gyDot, 6, 0, Math.PI * 2); ctx.fill();
    ctx.font = `700 9px ${MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center';
    ctx.fillText(`G-LOAD ${(this.energy * 4.8).toFixed(1)}G`, gCx, gCy + gR + 16);

    // 4 Tyre thermal blocks
    const tyreTop = gCy + gR + 30;
    const tw = leftW * 0.24, th = Math.min(54, panelH * 0.14);
    const tyreTemps = [
      { id: 'FL', x: gCx - tw - 14, y: tyreTop, v: this.bands[2] },
      { id: 'FR', x: gCx + 14, y: tyreTop, v: this.bands[6] },
      { id: 'RL', x: gCx - tw - 14, y: tyreTop + th + 16, v: this.bands[12] },
      { id: 'RR', x: gCx + 14, y: tyreTop + th + 16, v: this.bands[18] },
    ];
    for (const ty of tyreTemps) {
      const degC = 82 + ty.v * 34;
      const degF = Math.round(degC * 9 / 5 + 32);
      const col = degF > 222 ? '#ef4444' : degF > 203 ? '#f59e0b' : '#22c55e';
      ctx.fillStyle = col + '33';
      ctx.beginPath(); ctx.roundRect(ty.x, ty.y, tw, th, 6); ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#f8fafc'; ctx.font = `700 10px ${MONO}`; ctx.textAlign = 'center';
      ctx.fillText(ty.id, ty.x + tw * 0.5, ty.y + th * 0.42);
      ctx.fillStyle = col; ctx.fillText(`${degF}°F`, ty.x + tw * 0.5, ty.y + th * 0.76);
    }

    // Big Gear + Speed + RPM readout at bottom of left panel
    const statY = topY + panelH - 70;
    const mph = Math.round(kph * 0.621371);
    ctx.fillStyle = '#f8fafc'; ctx.font = `800 34px ${MONO}`; ctx.textAlign = 'center';
    ctx.fillText(`G${gear}`, gCx, statY);
    ctx.fillStyle = '#38bdf8'; ctx.font = `700 12px ${MONO}`;
    ctx.fillText(`${mph} MPH`, gCx, statY + 22);
    ctx.fillStyle = '#94a3b8'; ctx.font = `700 10px ${MONO}`;
    ctx.fillText(`${rpm} RPM`, gCx, statY + 38);

    // Right main telemetry stage
    const mx = pad + leftW + 16, mw = w - mx - pad;
    const traceH = panelH * 0.44;
    ctx.fillStyle = '#080e1a';
    ctx.beginPath(); ctx.roundRect(mx, topY, mw, traceH, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(148,163,184,0.16)'; ctx.lineWidth = 1.2; ctx.stroke();

    // Grid lines
    ctx.strokeStyle = 'rgba(148,163,184,0.08)'; ctx.lineWidth = 1;
    for (let g = 1; g < 4; g++) {
      const gy = topY + (g / 4) * traceH;
      ctx.beginPath(); ctx.moveTo(mx + 10, gy); ctx.lineTo(mx + mw - 10, gy); ctx.stroke();
    }

    // Scrolling throttle / brake / ERS traces (respects showEqLine toggle)
    if (this.showEqLine !== false) {
      const traces = [
        { arr: this.traceA, col: '#22c55e', lw: 2.4 },
        { arr: this.traceB, col: '#ef4444', lw: 2.0 },
        { arr: this.traceC, col: '#38bdf8', lw: 1.6 },
      ];
      for (const tr of traces) {
        ctx.strokeStyle = tr.col; ctx.lineWidth = tr.lw; ctx.beginPath();
        for (let i = 0; i < 128; i++) {
          const idx = (this.traceHead - i + 128) % 128;
          const px = mx + mw - 12 - (i / 127) * (mw - 24);
          const py = topY + traceH - 14 - tr.arr[idx] * (traceH - 34);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    } else {
      // When horizontal traces are disabled, render crisp vertical channel telemetry bars
      const cols = 32, cw = (mw - 24) / cols;
      for (let i = 0; i < cols; i++) {
        const bh = this.bands[i] * (traceH - 36);
        ctx.fillStyle = i < 10 ? '#22c55e' : i < 22 ? '#38bdf8' : '#ef4444';
        ctx.fillRect(mx + 12 + i * cw + 2, topY + traceH - 14 - bh, Math.max(3, cw - 4), bh);
      }
    }
    ctx.font = `700 9px ${MONO}`; ctx.textAlign = 'left';
    ctx.fillStyle = '#22c55e'; ctx.fillText('■ THROTTLE', mx + 14, topY + 18);
    ctx.fillStyle = '#ef4444'; ctx.fillText('■ BRAKE', mx + 100, topY + 18);
    ctx.fillStyle = '#38bdf8'; ctx.fillText('■ MGU-K ERS', mx + 170, topY + 18);

    // Bottom 24-band aero & drivetrain load spectrum
    const botY = topY + traceH + 16, botH = panelH - traceH - 16;
    ctx.fillStyle = '#080e1a';
    ctx.beginPath(); ctx.roundRect(mx, botY, mw, botH, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(148,163,184,0.16)'; ctx.lineWidth = 1.2; ctx.stroke();

    const bw = (mw - 24) / 24;
    for (let i = 0; i < 24; i++) {
      const bh = this.bands[i] * (botH - 36);
      const bx = mx + 12 + i * bw + 3;
      const barW = Math.max(3, bw - 6);
      const grad = ctx.createLinearGradient(0, botY + botH - 14, 0, botY + 18);
      grad.addColorStop(0, '#0284c7');
      grad.addColorStop(0.55, '#facc15');
      grad.addColorStop(1, '#ef4444');
      ctx.fillStyle = grad;
      ctx.fillRect(bx, botY + botH - 14 - bh, barW, bh);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(bx, botY + botH - 17 - this.peaks[i] * (botH - 36), barW, 2.5);
    }
    ctx.font = `700 9px ${MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'left';
    ctx.fillText('AERO DOWNFORCE & POWERTRAIN HARMONIC SPECTRUM', mx + 14, botY + 18);
  }

  _renderBbcPips(ctx, w, h) {
    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, 0, w, h);

    // Left: Authentic BBC Broadcasting House 60-LED Studio Clock
    const cx = w * 0.27, cy = h * 0.50;
    const R = Math.min(w * 0.21, h * 0.37);

    // Clock bezel
    ctx.fillStyle = '#040508';
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.1, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 4; ctx.stroke();

    const secFloat = (this.time % 60);
    const secInt = Math.floor(secFloat);
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2 - Math.PI * 0.5;
      const lit = i <= secInt;
      const lx = cx + Math.cos(a) * R * 0.92, ly = cy + Math.sin(a) * R * 0.92;
      ctx.fillStyle = lit ? '#ef4444' : 'rgba(239, 68, 68, 0.14)';
      ctx.beginPath(); ctx.arc(lx, ly, i % 5 === 0 ? 4.2 : 2.8, 0, Math.PI * 2); ctx.fill();
      if (i % 5 === 0) {
        ctx.fillStyle = '#f87171';
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * R * 0.78, cy + Math.sin(a) * R * 0.78, 2.2, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Center digital clock readout + ON AIR tally badge
    const mins = String(Math.floor(this.time / 60) % 60).padStart(2, '0');
    const secs = String(secInt).padStart(2, '0');
    ctx.font = `800 ${Math.max(20, Math.round(R * 0.24))}px ${MONO}`;
    ctx.fillStyle = '#ef4444';
    ctx.textAlign = 'center';
    ctx.fillText(`19:${mins}:${secs}`, cx, cy + 4);

    const onAir = this.energy > 0.08;
    ctx.fillStyle = onAir ? '#dc2626' : '#3f1212';
    ctx.beginPath(); ctx.roundRect(cx - 46, cy + R * 0.22, 92, 24, 4); ctx.fill();
    ctx.font = `800 11px ${MONO}`;
    ctx.fillStyle = onAir ? '#ffffff' : '#991b1b';
    ctx.fillText('ON AIR', cx, cy + R * 0.22 + 16);

    // Right: Twin BBC Type IIa Analog PPM Broadcast Meters + 24-band Monitor
    const mx = w * 0.52, mw = w * 0.43;
    const ppmH = h * 0.25;
    this._drawPpmMeter(ctx, mx, h * 0.11, mw, ppmH, this.ppmL, this.ppmPeakL, 'BBC PPM IIa · LEFT / A');
    this._drawPpmMeter(ctx, mx, h * 0.11 + ppmH + 16, mw, ppmH, this.ppmR, this.ppmPeakR, 'BBC PPM IIa · RIGHT / B');

    // Bottom 24-band broadcast modulation analyzer
    const sy = h * 0.11 + (ppmH + 16) * 2;
    const sh = h * 0.89 - sy;
    ctx.fillStyle = '#070a12';
    ctx.beginPath(); ctx.roundRect(mx, sy, mw, sh, 8); ctx.fill();
    ctx.strokeStyle = 'rgba(226,232,240,0.16)'; ctx.lineWidth = 1.2; ctx.stroke();

    const bw = (mw - 20) / 24;
    for (let i = 0; i < 24; i++) {
      const b = this.bands[i];
      const bh = b * (sh - 28);
      ctx.fillStyle = b > 0.72 ? '#ef4444' : b > 0.45 ? '#fbbf24' : '#38bdf8';
      ctx.fillRect(mx + 10 + i * bw + 2, sy + sh - 10 - bh, Math.max(3, bw - 4), bh);
    }
    ctx.font = `700 9px ${MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'left';
    ctx.fillText('BROADCASTING HOUSE · 1kHz GREENWICH TIME SIGNAL & MODULATION', mx + 12, sy + 16);
  }

  _renderApolloCapcom(ctx, w, h) {
    // NASA Houston MOCR Green-Phosphor CRT Console
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
    bg.addColorStop(0, '#061d10');
    bg.addColorStop(0.65, '#021008');
    bg.addColorStop(1, '#010703');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle CRT phosphor grid
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.11)';
    ctx.lineWidth = 1;
    for (let gx = 40; gx < w; gx += 48) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke(); }
    for (let gy = 40; gy < h; gy += 48) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke(); }

    const pad = 28;
    // Header status bar
    ctx.font = `800 12px ${MONO}`; ctx.fillStyle = '#86efac'; ctx.textAlign = 'left';
    ctx.fillText('NASA MOCR HOUSTON // APOLLO CAPCOM S-BAND TELEMETRY', pad, 28);
    ctx.textAlign = 'right'; ctx.fillStyle = '#4ade80';
    ctx.fillText(`GET 072:14:${String(Math.floor(this.time) % 60).padStart(2, '0')}  ·  SIGNAL ${Math.round(62 + this.energy * 37)}%`, w - pad, 28);

    // Earth-to-Moon Trans-Lunar Trajectory Map
    const earthX = w * 0.14, earthY = h * 0.38, earthR = Math.min(w, h) * 0.085;
    const moonX = w * 0.84, moonY = h * 0.30, moonR = earthR * 0.42;

    // Shaded phosphor wireframe Earth
    ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(earthX, earthY, earthR, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.35)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(earthX, earthY, earthR * 0.48, earthR, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(earthX, earthY, earthR, earthR * 0.38, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.font = `700 9px ${MONO}`; ctx.fillStyle = '#86efac'; ctx.textAlign = 'center';
    ctx.fillText('EARTH · KSC', earthX, earthY + earthR + 14);

    // Moon disc
    ctx.strokeStyle = '#bbf7d0'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(134, 239, 172, 0.12)'; ctx.fill();
    ctx.fillText('LUNA · TRANQUILITY', moonX, moonY + moonR + 14);

    // Free-return trajectory arc (respects showEqLine toggle for the modulated audio line)
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.28)';
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(earthX + earthR, earthY);
    ctx.quadraticCurveTo(w * 0.5, h * 0.10, moonX - moonR, moonY);
    ctx.stroke();
    ctx.setLineDash([]);

    if (this.showEqLine !== false) {
      ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 2.4; ctx.beginPath();
      for (let i = 0; i <= 48; i++) {
        const u = i / 48;
        const px = earthX + earthR + u * (moonX - moonR - (earthX + earthR));
        const baseY = (1 - u) * earthY + u * moonY - Math.sin(u * Math.PI) * (h * 0.16);
        const py = baseY - this.bands[Math.floor(u * 31)] * 54;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Moving CSM spacecraft marker
    const shipU = (this.time * 0.06) % 1;
    const shipX = earthX + earthR + shipU * (moonX - moonR - (earthX + earthR));
    const shipY = (1 - shipU) * earthY + shipU * moonY - Math.sin(shipU * Math.PI) * (h * 0.16);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(shipX, shipY, 4.5 + this.bass * 3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(shipX, shipY, 11 + this.bass * 6, 0, Math.PI * 2); ctx.stroke();

    // Flight console telemetry cards
    const cardY = h * 0.55;
    const cards = [
      { k: 'EECOM O2', v: `${(88 + this.mid * 10).toFixed(1)} PSI` },
      { k: 'GUIDO VEL', v: `${(35.4 + this.energy * 2.8).toFixed(2)} kFT/S` },
      { k: 'FIDO APOGEE', v: `${Math.round(238400 + this.bass * 900)} NM` },
      { k: 'CABIN TEMP', v: `${(71.2 + this.high * 2.4).toFixed(1)} °F` },
    ];
    const cw = (w - pad * 2 - 36) / 4;
    cards.forEach((c, idx) => {
      const cxCard = pad + idx * (cw + 12);
      ctx.fillStyle = 'rgba(20, 83, 45, 0.24)';
      ctx.beginPath(); ctx.roundRect(cxCard, cardY, cw, 48, 6); ctx.fill();
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.35)'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.textAlign = 'left'; ctx.font = `700 9px ${MONO}`; ctx.fillStyle = '#4ade80';
      ctx.fillText(c.k, cxCard + 10, cardY + 17);
      ctx.font = `800 13px ${MONO}`; ctx.fillStyle = '#dcfce7';
      ctx.fillText(c.v, cxCard + 10, cardY + 37);
    });

    // Bottom 32-band S-Band carrier spectrum bars
    const bw = (w - pad * 2) / 32;
    const barBase = h - 24, maxBarH = h * 0.27;
    for (let i = 0; i < 32; i++) {
      const bh = this.bands[i] * maxBarH;
      ctx.fillStyle = this.bands[i] > 0.68 ? '#bbf7d0' : 'rgba(74, 222, 128, 0.78)';
      ctx.fillRect(pad + i * bw + 2, barBase - bh, Math.max(3, bw - 4), bh);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(pad + i * bw + 2, barBase - this.peaks[i] * maxBarH - 3, Math.max(3, bw - 4), 2);
    }
  }

  _renderAtcRadar(ctx, w, h) {
    ctx.fillStyle = '#030806';
    ctx.fillRect(0, 0, w, h);
    const cx = w * 0.5, cy = h * 0.5;
    const R = Math.min(w, h) * 0.42;

    // Radar CRT scope face
    const crt = ctx.createRadialGradient(cx, cy, 10, cx, cy, R);
    crt.addColorStop(0, '#072013');
    crt.addColorStop(0.75, '#04120b');
    crt.addColorStop(1, '#020805');
    ctx.fillStyle = crt;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();

    // 360° compass bezel markings
    ctx.strokeStyle = 'rgba(34, 197, 94, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    ctx.font = `700 9px ${MONO}`;
    ctx.fillStyle = 'rgba(134, 239, 172, 0.72)';
    ctx.textAlign = 'center';
    for (let deg = 0; deg < 360; deg += 30) {
      const a = (deg - 90) * (Math.PI / 180);
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * R * 0.94, cy + Math.sin(a) * R * 0.94);
      ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      ctx.stroke();
      ctx.fillText(String(deg).padStart(3, '0'), cx + Math.cos(a) * (R + 16), cy + Math.sin(a) * (R + 16) + 3);
    }

    // Concentric range rings (10/20/30/40 NM) & ILS runway centerline
    for (let ring = 1; ring <= 4; ring++) {
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.22)';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(cx, cy, R * (ring / 4), 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(74, 222, 128, 0.45)';
      ctx.fillText(`${ring * 10}NM`, cx + 18, cy - R * (ring / 4) + 12);
    }
    ctx.strokeStyle = 'rgba(34, 197, 94, 0.38)';
    ctx.setLineDash([8, 6]);
    ctx.beginPath(); ctx.moveTo(cx - R * 0.85, cy + R * 0.24); ctx.lineTo(cx + R * 0.85, cy - R * 0.24); ctx.stroke();
    ctx.setLineDash([]);

    // Rotating phosphor persistence sweep wedge (layered thin slices)
    const slices = 22;
    for (let s = 0; s < slices; s++) {
      const a0 = this.sweepAngle - (s / slices) * 0.72;
      const a1 = this.sweepAngle - ((s + 1) / slices) * 0.72;
      const alpha = (1 - s / slices) * 0.24;
      ctx.fillStyle = `rgba(34, 197, 94, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, R, a1, a0, false);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = '#86efac';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(this.sweepAngle) * R, cy + Math.sin(this.sweepAngle) * R);
    ctx.stroke();

    // 16 live aircraft blips + historical dots + 2-line ATC datablocks
    ctx.font = `700 9px ${MONO}`;
    ctx.textAlign = 'left';
    for (let i = 0; i < 16; i++) {
      const b = this.bands[i * 2];
      const a = this.blipAngle[i];
      const r = this.blipDist[i] * R * (0.86 + b * 0.24);
      const bx = cx + Math.cos(a) * r, by = cy + Math.sin(a) * r;
      const al = Math.min(1, 0.28 + this.blipAlpha[i] * 0.72);

      // Trail history dots
      for (let t = 1; t <= 3; t++) {
        ctx.fillStyle = `rgba(74, 222, 128, ${(al * (0.45 - t * 0.12)).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(bx - Math.cos(a + 1.4) * t * 6, by - Math.sin(a + 1.4) * t * 6, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      // Target diamond/dot
      ctx.fillStyle = `rgba(187, 247, 208, ${al.toFixed(3)})`;
      ctx.beginPath(); ctx.arc(bx, by, 3.2 + b * 4.5, 0, Math.PI * 2); ctx.fill();

      // Leader line + Flight datablock for brighter targets
      if (i % 2 === 0 || b > 0.25) {
        ctx.strokeStyle = `rgba(74, 222, 128, ${(al * 0.55).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(bx + 4, by - 4); ctx.lineTo(bx + 14, by - 12); ctx.stroke();
        ctx.fillStyle = `rgba(134, 239, 172, ${(al * 0.88).toFixed(3)})`;
        ctx.fillText(CALLSIGNS[i], bx + 16, by - 11);
        ctx.fillText(`FL${String(this.blipFl[i]).padStart(3, '0')} ${this.blipSpd[i]}KT`, bx + 16, by - 1);
      }
    }

    ctx.font = `700 10px ${MONO}`; ctx.fillStyle = '#4ade80'; ctx.textAlign = 'left';
    ctx.fillText('FAA STARS TRACON // ASR-11 TERMINAL RADAR', 24, 28);
  }

  _renderWeatherDoppler(ctx, w, h) {
    ctx.fillStyle = '#050914';
    ctx.fillRect(0, 0, w, h);
    const cx = w * 0.47, cy = h * 0.5;
    const R = Math.min(w * 0.39, h * 0.43);

    // Dark map radar circle
    ctx.fillStyle = '#081124';
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();

    // Stylized county/state geographic vector map inside radar scope
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1.2;
    for (let k = -3; k <= 3; k++) {
      ctx.beginPath();
      ctx.moveTo(cx - R, cy + k * R * 0.28);
      ctx.lineTo(cx + R, cy + k * R * 0.28 + 18);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + k * R * 0.30, cy - R);
      ctx.lineTo(cx + k * R * 0.30 - 14, cy + R);
      ctx.stroke();
    }

    // Volumetric NWS dBZ storm reflectivity cells driven by all 32 audio bands
    for (let i = 0; i < 32; i++) {
      const b = this.bands[i];
      if (b < 0.06) continue;
      const a = (i / 32) * Math.PI * 2 + this.time * 0.16;
      const dist = R * (0.18 + ((i * 29) % 62) / 100);
      const sx = cx + Math.cos(a) * dist;
      const sy = cy + Math.sin(a) * dist;
      const rad = R * (0.10 + b * 0.22);

      const g = ctx.createRadialGradient(sx, sy, 2, sx, sy, rad);
      if (b > 0.68) {
        g.addColorStop(0, 'rgba(232, 121, 249, 0.92)'); // Hail core magenta
        g.addColorStop(0.28, 'rgba(239, 68, 68, 0.85)');
        g.addColorStop(0.55, 'rgba(250, 204, 21, 0.65)');
        g.addColorStop(0.82, 'rgba(34, 197, 94, 0.35)');
        g.addColorStop(1, 'rgba(56, 189, 248, 0)');
      } else if (b > 0.38) {
        g.addColorStop(0, 'rgba(249, 115, 22, 0.85)');
        g.addColorStop(0.42, 'rgba(250, 204, 21, 0.68)');
        g.addColorStop(0.75, 'rgba(34, 197, 94, 0.36)');
        g.addColorStop(1, 'rgba(56, 189, 248, 0)');
      } else {
        g.addColorStop(0, 'rgba(34, 197, 94, 0.62)');
        g.addColorStop(0.6, 'rgba(56, 189, 248, 0.28)');
        g.addColorStop(1, 'rgba(56, 189, 248, 0)');
      }
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(sx, sy, rad, 0, Math.PI * 2); ctx.fill();
    }

    // Sweeping Doppler beam
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(this.sweepAngle) * R, cy + Math.sin(this.sweepAngle) * R);
    ctx.stroke();
    ctx.restore();

    // Range rings & outer border
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.30)';
    ctx.lineWidth = 1.2;
    for (let r = 1; r <= 4; r++) {
      ctx.beginPath(); ctx.arc(cx, cy, R * (r / 4), 0, Math.PI * 2); ctx.stroke();
    }

    // Right-hand Official NWS dBZ Colorbar Legend
    const legX = cx + R + 32, legY = cy - R * 0.72, legH = R * 1.44;
    if (legX + 64 < w) {
      const palette = ['#38bdf8', '#22c55e', '#84cc16', '#facc15', '#f97316', '#ef4444', '#d946ef', '#f8fafc'];
      const labels = ['10', '20', '30', '40', '50', '60', '65', '75 dBZ'];
      const sh = legH / palette.length;
      for (let k = 0; k < palette.length; k++) {
        const y0 = legY + legH - (k + 1) * sh;
        ctx.fillStyle = palette[k];
        ctx.fillRect(legX, y0, 18, sh - 2);
        ctx.font = `700 9px ${MONO}`; ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'left';
        ctx.fillText(labels[k], legX + 24, y0 + sh * 0.62);
      }
    }

    ctx.font = `800 11px ${MONO}`; ctx.fillStyle = '#38bdf8'; ctx.textAlign = 'left';
    ctx.fillText(`NEXRAD WSR-88D // BASE REFLECTIVITY 0.5° · MAX ${Math.round(25 + this.energy * 48)} dBZ`, 24, 28);
  }

  _renderSdrWaterfall(ctx, w, h) {
    ctx.fillStyle = '#040710';
    ctx.fillRect(0, 0, w, h);
    const pad = 26;
    const topY = 42, splitY = h * 0.43;

    // Header VFO tuner & S-Meter
    ctx.font = `800 12px ${MONO}`; ctx.fillStyle = '#38bdf8'; ctx.textAlign = 'left';
    ctx.fillText(`SDR PANADAPTER // VFO ${(144.800 + this.mid * 0.42).toFixed(3)} MHz  USB  BW 2.8 kHz`, pad, 26);
    ctx.textAlign = 'right'; ctx.fillStyle = '#facc15';
    ctx.fillText(`S9+${Math.round(this.energy * 40)} dB`, w - pad, 26);

    // Top FFT Panadapter box + tuned passband highlight
    const pw = w - pad * 2, ph = splitY - topY;
    ctx.fillStyle = '#060c1a';
    ctx.beginPath(); ctx.roundRect(pad, topY, pw, ph, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.20)'; ctx.lineWidth = 1.2; ctx.stroke();

    // Passband filter column highlight
    const vfoX = pad + pw * 0.46, vfoW = pw * 0.08;
    ctx.fillStyle = 'rgba(56, 189, 248, 0.10)';
    ctx.fillRect(vfoX, topY, vfoW, ph);
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.65)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(vfoX + vfoW * 0.5, topY); ctx.lineTo(vfoX + vfoW * 0.5, splitY); ctx.stroke();

    // dBm horizontal grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.10)';
    ctx.lineWidth = 1;
    for (let g = 1; g < 4; g++) {
      const gy = topY + (g / 4) * ph;
      ctx.beginPath(); ctx.moveTo(pad, gy); ctx.lineTo(pad + pw, gy); ctx.stroke();
    }

    // Vertical RF carrier spectrum bars
    const bw = pw / 32;
    for (let i = 0; i < 32; i++) {
      const bh = this.bands[i] * (ph - 16);
      const bx = pad + i * bw + 2;
      const g = ctx.createLinearGradient(0, splitY, 0, topY);
      g.addColorStop(0, 'rgba(14, 165, 233, 0.25)');
      g.addColorStop(0.6, 'rgba(56, 189, 248, 0.65)');
      g.addColorStop(1, 'rgba(250, 204, 21, 0.92)');
      ctx.fillStyle = g;
      ctx.fillRect(bx, splitY - 2 - bh, Math.max(2, bw - 4), bh);
    }

    // Live FFT & peak envelope curves (respects showEqLine)
    if (this.showEqLine !== false) {
      ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const x = pad + (i + 0.5) * bw, y = splitY - 2 - this.bands[i] * (ph - 16);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#7dd3fc'; ctx.lineWidth = 2.2; ctx.stroke();

      ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const x = pad + (i + 0.5) * bw, y = splitY - 2 - this.peaks[i] * (ph - 16);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.85)'; ctx.lineWidth = 1.4; ctx.stroke();
    }

    // Frequency scale ruler
    const rulerY = splitY + 14;
    ctx.font = `700 9px ${MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center';
    for (let f = 0; f <= 8; f++) {
      const fx = pad + (f / 8) * pw;
      ctx.fillText(`${(144.0 + f * 0.25).toFixed(2)} MHz`, fx, rulerY);
    }

    // Bottom high-resolution scrolling Inferno thermal RF waterfall
    const wfTop = splitY + 22, wfH = h - wfTop - 20;
    const rowH = wfH / this.wfRows;
    const colW = pw / this.wfCols;
    for (let r = 0; r < this.wfRows; r++) {
      const rIdx = (this.wfHead - r + this.wfRows) % this.wfRows;
      const off = rIdx * this.wfCols;
      const y = wfTop + r * rowH;
      for (let c = 0; c < this.wfCols; c++) {
        ctx.fillStyle = infernoColor(this.wfData[off + c]);
        ctx.fillRect(pad + c * colW, y, Math.ceil(colW), Math.ceil(rowH));
      }
    }
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)'; ctx.lineWidth = 1.2;
    ctx.strokeRect(pad, wfTop, pw, wfH);
  }

  render(ctx, w, h, mode, binsOrData, dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.time += safeDt;
    this._updateAudio(binsOrData, safeDt);

    if (mode === 'tele-f1-pitwall') {
      this._renderF1Pitwall(ctx, w, h);
    } else if (mode === 'tele-bbc-pips') {
      this._renderBbcPips(ctx, w, h);
    } else if (mode === 'tele-apollo-capcom') {
      this._renderApolloCapcom(ctx, w, h);
    } else if (mode === 'tele-atc-radar') {
      this._renderAtcRadar(ctx, w, h);
    } else if (mode === 'tele-weather-doppler') {
      this._renderWeatherDoppler(ctx, w, h);
    } else {
      this._renderSdrWaterfall(ctx, w, h);
    }
  }
}
