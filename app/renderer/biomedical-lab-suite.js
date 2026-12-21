import { extractLogBands } from './dynamics-tuner.js';
import { getSurfacePattern, drawChassisScrew, drawOpticalGlassOverlay } from './brand-emblems.js';

const MONO = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';

export class BiomedicalLabSuite {
  constructor() {
    this.time = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.showEqLine = true;

    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.ecgLen = 280;
    this.ecgLeads = Array.from({ length: 4 }, () => new Float32Array(this.ecgLen));
    this.spo2Buf = new Float32Array(this.ecgLen);
    this.abpBuf = new Float32Array(this.ecgLen);
    this.respBuf = new Float32Array(this.ecgLen);
    this.ecgHead = 0;

    this.eegLen = 240;
    this.eegBuf = Array.from({ length: 8 }, () => new Float32Array(this.eegLen));
    this.eegHead = 0;
    this.qrsPhase = 0;
    this.hrSmooth = 72;

    this.cells = Array.from({ length: 32 }, (_, i) => ({
      x: 0.18 + ((i * 67 + 13) % 64) / 100,
      y: 0.18 + ((i * 43 + 19) % 64) / 100,
      r: 16 + (i % 5) * 6,
      ph: i * 0.9,
      ch: i % 3,
    }));

    this.variants = {
      'bio-ecg-telemetry': 0,
      'bio-eeg-brainwaves': 0,
      'bio-dna-electrophoresis': 0,
      'bio-ultrasound-doppler': 0,
      'bio-mass-spectrometer': 0,
      'bio-confocal-microscope': 0,
    };

    // Pre-seed buffers so first frame / gallery thumbnails immediately display rich hospital telemetry
    for (let s = 0; s < this.ecgLen; s++) {
      this._stepBioSignals(0.0167, false, s * 0.0167);
    }
  }

  onAction(mode, idx) {
    if (mode in this.variants) this.variants[mode] = idx;
  }

  _gauss(x, mu, sigma) {
    const z = (x - mu) / sigma;
    return Math.exp(-0.5 * z * z);
  }

  _stepBioSignals(dt, active, tNow) {
    const bpmTarget = active ? (68 + this.bass * 54 + this.energy * 18) : 72;
    this.hrSmooth += (bpmTarget - this.hrSmooth) * Math.min(1, dt * 3.5);
    const freqHz = this.hrSmooth / 60;
    this.qrsPhase = (this.qrsPhase + dt * freqHz) % 1.0;
    const p = this.qrsPhase;

    // Physiologically accurate smooth Gaussian P-QRS-T cardiac complex
    const gain = active ? (0.68 + this.bass * 0.48) : 0.72;
    const pWave = 0.15 * this._gauss(p, 0.14, 0.024);
    const qDip  = -0.18 * this._gauss(p, 0.242, 0.0085);
    const rPeak = 1.02 * this._gauss(p, 0.268, 0.0115);
    const sDip  = -0.28 * this._gauss(p, 0.296, 0.0105);
    const tWave = 0.29 * this._gauss(p, 0.495, 0.044);
    const uWave = 0.045 * this._gauss(p, 0.61, 0.025);
    const baseline = 0.018 * Math.sin(tNow * 1.1) + (active ? (this.high - 0.15) * 0.04 * Math.sin(tNow * 38) : 0);

    const leadII = (pWave + qDip + rPeak + sDip + tWave + uWave) * gain + baseline;
    const leadI  = (pWave * 0.78 + qDip * 0.55 + rPeak * 0.74 + sDip * 0.45 + tWave * 0.82) * gain - baseline * 0.6;
    const leadV1 = (-pWave * 0.45 + rPeak * 0.28 - rPeak * 0.76 * this._gauss(p, 0.29, 0.014) - tWave * 0.35) * gain;
    const leadV5 = (pWave * 0.65 + qDip * 0.9 + rPeak * 0.96 + sDip * 0.22 + tWave * 1.05) * gain + baseline * 0.4;

    this.ecgHead = (this.ecgHead + 1) % this.ecgLen;
    this.ecgLeads[0][this.ecgHead] = leadII;
    this.ecgLeads[1][this.ecgHead] = leadI;
    this.ecgLeads[2][this.ecgHead] = leadV1;
    this.ecgLeads[3][this.ecgHead] = leadV5;

    // Realistic arterial dicrotic-notch plethysmograph (delayed ~140ms after R-peak)
    const pDel = (p + 0.84) % 1.0;
    const systolic = 0.92 * this._gauss(pDel, 0.18, 0.085);
    const dicrotic = 0.36 * this._gauss(pDel, 0.41, 0.095);
    const pleth = (systolic + dicrotic - 0.32) * (0.65 + this.energy * 0.48);
    this.spo2Buf[this.ecgHead] = pleth;

    // Invasive Arterial Blood Pressure (ABP) waveform with crisp dicrotic notch
    const abpSys = 0.95 * this._gauss(pDel, 0.15, 0.065);
    const abpDic = 0.44 * this._gauss(pDel, 0.34, 0.078);
    this.abpBuf[this.ecgHead] = (abpSys + abpDic - 0.36) * (0.62 + this.bass * 0.44);

    // Capnography (EtCO2) plateau respiration waveform
    const rPh = (tNow * 0.26) % 1.0;
    let resp = -0.55;
    if (rPh > 0.18 && rPh < 0.28) resp = -0.55 + ((rPh - 0.18) / 0.10) * 1.15;
    else if (rPh >= 0.28 && rPh < 0.68) resp = 0.60 + ((rPh - 0.28) / 0.40) * 0.18;
    else if (rPh >= 0.68 && rPh < 0.76) resp = 0.78 - ((rPh - 0.68) / 0.08) * 1.33;
    this.respBuf[this.ecgHead] = resp * (0.72 + this.mid * 0.32);

    // Realistic multi-harmonic 8-channel cortical EEG (Delta/Theta/Alpha/Beta/Gamma superposition)
    this.eegHead = (this.eegHead + 1) % this.eegLen;
    const chFreqs = [
      [1.8, 3.1, 6.2],   // FP1 Delta
      [3.9, 6.4, 9.5],   // FP2 Theta
      [8.8, 10.6, 12.1], // F3 Alpha
      [14.2, 19.5, 24.0],// F4 Beta
      [28.0, 34.5, 42.0],// C3 Gamma
      [9.4, 11.2, 20.5], // C4 Mu
      [12.4, 15.1, 18.8],// O1 SMR
      [7.6, 10.2, 16.4], // O2 VEP
    ];
    for (let ch = 0; ch < 8; ch++) {
      const b0 = this.bands[ch * 4] || 0.08;
      const b1 = this.bands[Math.min(31, ch * 4 + 2)] || 0.06;
      const [f1, f2, f3] = chFreqs[ch];
      const amp = active ? (0.24 + b0 * 0.62 + b1 * 0.26) : (0.26 + 0.14 * Math.sin(tNow * 0.9 + ch));
      const spindle = 0.68 + 0.32 * Math.sin(tNow * (1.2 + ch * 0.27) + ch * 1.7);
      const val = (
        0.52 * Math.sin(tNow * f1 * 1.15 + ch * 1.37)
        + 0.31 * Math.sin(tNow * f2 * 1.05 - ch * 0.83)
        + 0.17 * Math.cos(tNow * f3 * 0.92 + ch * 2.11)
      ) * amp * spindle;
      this.eegBuf[ch][this.eegHead] = Math.max(-0.98, Math.min(0.98, val));
    }
  }

  _updateAudio(binsOrData, dt) {
    const stats = extractLogBands(binsOrData, this.bands, this.peaks, dt, {
      minHz: 24, maxHz: 18500, attack: 38, release: 12, peakFall: 0.45,
    });
    this.energy = stats.energy;
    this.bass = stats.bass;
    this.mid = stats.mid;
    this.high = stats.high;

    this._stepBioSignals(dt, stats.active, this.time);
  }

  render(ctx, w, h, mode, binsOrData, dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.time += safeDt;
    this._updateAudio(binsOrData, safeDt);

    ctx.fillStyle = '#040811';
    ctx.fillRect(0, 0, w, h);

    if (mode === 'bio-ecg-telemetry') {
      this._drawEcgTelemetry(ctx, w, h);
    } else if (mode === 'bio-eeg-brainwaves') {
      this._drawEegBrainwaves(ctx, w, h);
    } else if (mode === 'bio-dna-electrophoresis') {
      this._drawDnaGel(ctx, w, h);
    } else if (mode === 'bio-ultrasound-doppler') {
      this._drawUltrasoundDoppler(ctx, w, h);
    } else if (mode === 'bio-mass-spectrometer') {
      this._drawMassSpec(ctx, w, h);
    } else {
      this._drawConfocal(ctx, w, h);
    }
  }

  _drawMonitorChassis(ctx, w, h, title, rightMeta, accentHex) {
    // Deep ambient clinical studio backdrop
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * 0.1, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    bg.addColorStop(0, '#0d1522');
    bg.addColorStop(1, '#03060c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const padX = Math.max(14, Math.min(34, w * 0.024));
    const padY = Math.max(12, Math.min(26, h * 0.030));
    const fw = w - padX * 2;
    const fh = h - padY * 2;

    // Outer anodized hospital display housing
    const chGrad = ctx.createLinearGradient(padX, padY, padX, padY + fh);
    chGrad.addColorStop(0, '#1e2736');
    chGrad.addColorStop(1, '#0e141e');
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = chGrad;
    ctx.beginPath();
    ctx.roundRect(padX, padY, fw, fh, 12);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(padX + 0.5, padY + 0.5, fw - 1, fh - 1, 11.5);
    ctx.stroke();

    // Inner recessed dark medical glass viewport
    const sx = padX + 12;
    const sy = padY + 12;
    const sw = fw - 24;
    const sh = fh - 24;
    ctx.fillStyle = '#050912';
    ctx.beginPath();
    ctx.roundRect(sx, sy, sw, sh, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Clinical telemetry top header bar inside screen
    const hdrH = 34;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(sx, sy, sw, sh, 8);
    ctx.clip();
    ctx.fillStyle = 'rgba(12, 20, 34, 0.96)';
    ctx.fillRect(sx, sy, sw, hdrH);
    ctx.fillStyle = accentHex;
    ctx.fillRect(sx, sy + hdrH - 1.5, sw, 1.5);

    ctx.font = `700 ${Math.max(10, Math.min(12, sw * 0.01))}px ${MONO}`;
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'left';
    ctx.fillText(title, sx + 14, sy + 21);

    ctx.fillStyle = accentHex;
    ctx.textAlign = 'right';
    ctx.fillText(rightMeta, sx + sw - 14, sy + 21);
    ctx.restore();

    return { sx, sy: sy + hdrH, sw, sh: sh - hdrH, fullY: sy, fullH: sh };
  }

  _drawEcgTelemetry(ctx, w, h) {
    const hr = Math.round(this.hrSmooth);
    const { sx, sy, sw, sh } = this._drawMonitorChassis(
      ctx, w, h,
      'INTELLIVUE MX850 · ICU BED-04 · 7-CHANNEL CARDIAC TELEMETRY',
      `25 mm/s · 10 mm/mV · FILTER 0.5–40 Hz · ${hr} BPM`,
      '#22c55e',
    );

    const vitalsW = Math.min(256, Math.max(176, sw * 0.24));
    const waveX = sx + 12;
    const waveW = sw - vitalsW - 34;
    const waveY = sy + 8;
    const waveH = sh - 18;

    // Authentic clinical ECG minor (1mm) & major (5mm) precision graticule
    const majorStep = Math.max(28, Math.round(waveW / 24));
    const minorStep = majorStep / 5;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(waveX, waveY, waveW, waveH, 6);
    ctx.clip();

    ctx.fillStyle = '#030811';
    ctx.fillRect(waveX, waveY, waveW, waveH);

    ctx.strokeStyle = 'rgba(34, 197, 94, 0.045)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (let x = waveX; x <= waveX + waveW; x += minorStep) { ctx.moveTo(x, waveY); ctx.lineTo(x, waveY + waveH); }
    for (let y = waveY; y <= waveY + waveH; y += minorStep) { ctx.moveTo(waveX, y); ctx.lineTo(waveX + waveW, y); }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(34, 197, 94, 0.11)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = waveX; x <= waveX + waveW; x += majorStep) { ctx.moveTo(x, waveY); ctx.lineTo(x, waveY + waveH); }
    for (let y = waveY; y <= waveY + waveH; y += majorStep) { ctx.moveTo(waveX, y); ctx.lineTo(waveX + waveW, y); }
    ctx.stroke();

    // 7 synchronized hospital telemetry channels (4 ECG leads + SpO2 Pleth + ABP + EtCO2 Capnography)
    const channels = [
      { buf: this.ecgLeads[0], col: '#22c55e', glow: 'rgba(34,197,94,0.45)', label: 'II',    scale: '1.0 mV', gain: 0.44 },
      { buf: this.ecgLeads[1], col: '#4ade80', glow: 'rgba(74,222,128,0.40)', label: 'I',     scale: '1.0 mV', gain: 0.40 },
      { buf: this.ecgLeads[2], col: '#34d399', glow: 'rgba(52,211,153,0.40)', label: 'V1',    scale: '1.0 mV', gain: 0.38 },
      { buf: this.ecgLeads[3], col: '#10b981', glow: 'rgba(16,185,129,0.40)', label: 'V5',    scale: '1.0 mV', gain: 0.42 },
      { buf: this.spo2Buf,     col: '#38bdf8', glow: 'rgba(56,189,248,0.45)', label: 'PLETH', scale: 'SpO₂',   gain: 0.38 },
      { buf: this.abpBuf,      col: '#f43f5e', glow: 'rgba(244,63,94,0.45)',  label: 'ABP',   scale: 'mmHg',   gain: 0.38 },
      { buf: this.respBuf,     col: '#facc15', glow: 'rgba(250,204,21,0.42)', label: 'CO₂',   scale: 'EtCO₂',  gain: 0.34 },
    ];

    const laneH = (waveH - 12) / channels.length;
    const len = this.ecgLen;
    const gap = 10;
    const calW = 14;

    channels.forEach((ch, idx) => {
      const topY = waveY + 6 + idx * laneH;
      const cy = topY + laneH * 0.54;
      const amp = laneH * ch.gain;

      // Subtle lane divider
      if (idx > 0) {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(waveX, topY);
        ctx.lineTo(waveX + waveW, topY);
        ctx.stroke();
      }

      // Left channel badge & 1 mV square calibration pulse
      ctx.font = `700 10px ${MONO}`;
      ctx.fillStyle = ch.col;
      ctx.textAlign = 'left';
      ctx.fillText(ch.label, waveX + 10, topY + 14);
      ctx.font = `600 8.5px ${MONO}`;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
      ctx.fillText(ch.scale, waveX + 10, topY + 25);

      const traceX0 = waveX + 58;
      const traceW = waveW - 70;
      if (idx < 4) {
        ctx.strokeStyle = ch.col;
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(traceX0 - calW - 6, cy);
        ctx.lineTo(traceX0 - calW - 2, cy);
        ctx.lineTo(traceX0 - calW - 2, cy - amp * 0.78);
        ctx.lineTo(traceX0 - 6, cy - amp * 0.78);
        ctx.lineTo(traceX0 - 6, cy);
        ctx.lineTo(traceX0 - 2, cy);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      if (this.showEqLine !== false) {
        // Phosphor under-glow pass
        ctx.save();
        ctx.strokeStyle = ch.glow;
        ctx.lineWidth = 4.2;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        let penUp = true;
        for (let i = 0; i < len; i++) {
          const dist = (i - this.ecgHead + len) % len;
          if (dist > 0 && dist < gap) { penUp = true; continue; }
          const x = traceX0 + (i / (len - 1)) * traceW;
          const y = cy - ch.buf[i] * amp;
          if (penUp) { ctx.moveTo(x, y); penUp = false; } else ctx.lineTo(x, y);
        }
        ctx.stroke();

        // Crisp core waveform trace
        ctx.strokeStyle = ch.col;
        ctx.lineWidth = 1.85;
        ctx.stroke();
        ctx.restore();

        // Sweeping phosphor raster beam dot
        const hx = traceX0 + (this.ecgHead / (len - 1)) * traceW;
        const hy = cy - ch.buf[this.ecgHead] * amp;
        const beamG = ctx.createRadialGradient(hx, hy, 1, hx, hy, 9);
        beamG.addColorStop(0, '#ffffff');
        beamG.addColorStop(0.4, ch.col);
        beamG.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = beamG;
        ctx.beginPath(); ctx.arc(hx, hy, 9, 0, Math.PI * 2); ctx.fill();
      }
    });
    ctx.restore();

    // Right Clinical Vitals Telemetry Column (Large Tabular Numerals + Alarm Bounds + Live Heartbeat Indicator)
    const vx = waveX + waveW + 12;
    const spo2 = Math.min(100, Math.round(98 + (this.energy > 0.35 ? 1 : 0)));
    const sys = Math.round(118 + this.bass * 16);
    const dia = Math.round(74 + this.mid * 8);
    const map = Math.round((sys + 2 * dia) / 3);
    const respRate = Math.round(14 + this.mid * 5);
    const etco2 = Math.round(37 + this.mid * 4);
    const stElev = (this.bass * 0.08 - 0.02).toFixed(2);
    const beatPulse = this.qrsPhase > 0.24 && this.qrsPhase < 0.36 ? 1 : 0;

    const cards = [
      { k: 'HR  bpm', v: String(hr), col: '#22c55e', lo: '50', hi: '120', sub: `NSR · ST-II ${stElev} mV`, pulse: beatPulse },
      { k: 'SpO₂  %', v: String(spo2), col: '#38bdf8', lo: '92', hi: '100', sub: `PERF ${(3.8 + this.energy * 1.6).toFixed(1)} · PULSE ${hr}` },
      { k: 'ABP  mmHg', v: `${sys}/${dia}`, col: '#f43f5e', lo: '90', hi: '150', sub: `MEAN (${map}) · ART LINE` },
      { k: 'EtCO₂  mmHg', v: String(etco2), col: '#facc15', lo: '30', hi: '45', sub: `awRR ${respRate} /min · CAPNO` },
    ];
    const gapY = 8;
    const cardH = (waveH - gapY * (cards.length - 1)) / cards.length;
    cards.forEach((c, idx) => {
      const cy = waveY + idx * (cardH + gapY);
      ctx.fillStyle = 'rgba(11, 18, 30, 0.92)';
      ctx.strokeStyle = `${c.col}44`;
      ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.roundRect(vx, cy, vitalsW, cardH, 7); ctx.fill(); ctx.stroke();

      // Top colored accent strip
      ctx.fillStyle = c.col;
      ctx.fillRect(vx + 10, cy + 8, 3, 14);

      ctx.font = `700 10px ${MONO}`;
      ctx.fillStyle = c.col;
      ctx.textAlign = 'left';
      ctx.fillText(c.k, vx + 18, cy + 19);

      // Alarm range bounds (upper/lower clinical limits)
      ctx.font = `600 8.5px ${MONO}`;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
      ctx.textAlign = 'right';
      ctx.fillText(`${c.hi}/${c.lo}`, vx + vitalsW - 12, cy + 19);

      // Large crisp tabular vital readout
      const numSize = Math.min(38, Math.max(22, Math.round(cardH * 0.44)));
      ctx.font = `800 ${numSize}px ${MONO}`;
      ctx.fillStyle = c.col;
      ctx.textAlign = 'right';
      ctx.fillText(c.v, vx + vitalsW - 12, cy + cardH * 0.68);

      // Cardiac beat flash glyph on HR card
      if (c.pulse) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(vx + 22, cy + cardH * 0.56, 4.2, 0, Math.PI * 2); ctx.fill();
      }

      ctx.font = `600 8.5px ${MONO}`;
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'left';
      ctx.fillText(c.sub, vx + 12, cy + cardH - 10);
    });
  }

  _drawEegBrainwaves(ctx, w, h) {
    const { sx, sy, sw, sh } = this._drawMonitorChassis(
      ctx, w, h,
      'NIHON KOHDEN EEG-1200 · 8-CHANNEL CORTICAL POLYGRAPH (10-20 SYSTEM)',
      '50 μV/div · 30 mm/s · LFF 0.5 Hz · HFF 70 Hz · 256 Hz',
      '#38bdf8',
    );

    const leftW = Math.min(300, Math.max(210, sw * 0.28));
    const leftX = sx + 12;
    const panelY = sy + 10;
    const panelH = sh - 20;

    // --- Left Panel: 10-20 International Cortical Topographic Heatmap + Spectral Band Power Bars ---
    ctx.fillStyle = '#040914';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(leftX, panelY, leftW, panelH, 7); ctx.fill(); ctx.stroke();

    const mapAreaH = panelH * 0.58;
    const cx = leftX + leftW * 0.5;
    const cy = panelY + mapAreaH * 0.52;
    const headR = Math.min(leftW * 0.36, mapAreaH * 0.37);

    // Subtle polar reference grid behind scalp outline
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.10)';
    ctx.lineWidth = 1;
    for (const rMul of [0.5, 1.0]) {
      ctx.beginPath(); ctx.arc(cx, cy, headR * rMul, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - headR * 1.15, cy); ctx.lineTo(cx + headR * 1.15, cy);
    ctx.moveTo(cx, cy - headR * 1.15); ctx.lineTo(cx, cy + headR * 1.15);
    ctx.stroke();

    // Anatomical Ears (Left & Right) + Nasion nose triangle
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(cx - headR - 3, cy, 5, headR * 0.22, 0, Math.PI * 0.5, Math.PI * 1.5); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(cx + headR + 3, cy, 5, headR * 0.22, 0, -Math.PI * 0.5, Math.PI * 0.5); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - headR * 0.14, cy - headR + 1);
    ctx.lineTo(cx, cy - headR - headR * 0.18);
    ctx.lineTo(cx + headR * 0.14, cy - headR + 1);
    ctx.stroke();

    // Clipped interior cortical potential heatmap inside the scalp contour
    const elec = [
      { id: 'FP1', band: 'DELTA', ox: -0.34, oy: -0.68, col: '#38bdf8', rgb: '56,189,248' },
      { id: 'FP2', band: 'THETA', ox:  0.34, oy: -0.68, col: '#a855f7', rgb: '168,85,247' },
      { id: 'F3',  band: 'ALPHA', ox: -0.44, oy: -0.26, col: '#22d3ee', rgb: '34,211,238' },
      { id: 'F4',  band: 'BETA',  ox:  0.44, oy: -0.26, col: '#c084fc', rgb: '192,132,252' },
      { id: 'C3',  band: 'GAMMA', ox: -0.52, oy:  0.14, col: '#2dd4bf', rgb: '45,212,191' },
      { id: 'C4',  band: 'MU',    ox:  0.52, oy:  0.14, col: '#e879f9', rgb: '232,121,249' },
      { id: 'O1',  band: 'SMR',   ox: -0.34, oy:  0.64, col: '#34d399', rgb: '52,211,153' },
      { id: 'O2',  band: 'VEP',   ox:  0.34, oy:  0.64, col: '#818cf8', rgb: '129,140,248' },
    ];

    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, headR, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#081224';
    ctx.fillRect(cx - headR, cy - headR, headR * 2, headR * 2);

    // Smooth cortical dipole topography glow per electrode (strictly clipped inside cranium)
    elec.forEach((el, ch) => {
      const ex = cx + el.ox * headR;
      const ey = cy + el.oy * headR;
      const b = Math.min(1, 0.22 + this.bands[ch * 4] * 0.95);
      const rad = headR * (0.34 + b * 0.28);
      const hg = ctx.createRadialGradient(ex, ey, 2, ex, ey, rad);
      hg.addColorStop(0, `rgba(${el.rgb}, ${(0.48 + b * 0.42).toFixed(2)})`);
      hg.addColorStop(0.55, `rgba(${el.rgb}, ${(0.16 + b * 0.22).toFixed(2)})`);
      hg.addColorStop(1, `rgba(${el.rgb}, 0)`);
      ctx.fillStyle = hg;
      ctx.beginPath(); ctx.arc(ex, ey, rad, 0, Math.PI * 2); ctx.fill();
    });

    // Inter-hemispheric coherence lines connecting symmetric pairs
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.16)';
    ctx.lineWidth = 1;
    for (let ch = 0; ch < 8; ch += 2) {
      const a = elec[ch], b = elec[ch + 1];
      ctx.beginPath();
      ctx.moveTo(cx + a.ox * headR, cy + a.oy * headR);
      ctx.lineTo(cx + b.ox * headR, cy + b.oy * headR);
      ctx.stroke();
    }
    ctx.restore();

    // Crisp scalp outer border
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, headR, 0, Math.PI * 2); ctx.stroke();

    // Electrode nodes & crisp labels
    elec.forEach((el, ch) => {
      const ex = cx + el.ox * headR;
      const ey = cy + el.oy * headR;
      const b = this.bands[ch * 4];
      ctx.fillStyle = '#030712';
      ctx.beginPath(); ctx.arc(ex, ey, 5.2, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = el.col;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = b > 0.35 ? '#ffffff' : el.col;
      ctx.beginPath(); ctx.arc(ex, ey, 2.3, 0, Math.PI * 2); ctx.fill();
      ctx.font = `700 8.5px ${MONO}`;
      ctx.fillStyle = '#f1f5f9';
      ctx.textAlign = 'center';
      ctx.fillText(el.id, ex, ey + 15);
    });

    ctx.font = `700 9px ${MONO}`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.fillText('10-20 CORTICAL TOPOGRAPHY · Cz REF', cx, panelY + 18);

    // Lower Left: Quantitative EEG Spectral Band Power Bars (Delta / Theta / Alpha / Beta / Gamma)
    const specTop = panelY + mapAreaH + 8;
    const specH = panelH - mapAreaH - 20;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.beginPath(); ctx.moveTo(leftX + 12, specTop - 4); ctx.lineTo(leftX + leftW - 12, specTop - 4); ctx.stroke();

    ctx.font = `700 9px ${MONO}`;
    ctx.fillStyle = '#7dd3fc';
    ctx.textAlign = 'left';
    ctx.fillText('SPECTRAL BAND POWER (μV²/Hz)', leftX + 14, specTop + 12);

    const qBands = [
      { name: 'δ DELTA  0.5-4Hz',  val: this.bass * 0.85 + 0.12, col: '#38bdf8' },
      { name: 'θ THETA    4-8Hz',  val: this.bands[6] * 0.9 + 0.10, col: '#a855f7' },
      { name: 'α ALPHA   8-13Hz',  val: this.mid * 0.88 + 0.14,  col: '#2dd4bf' },
      { name: 'β BETA   13-30Hz',  val: this.bands[18] * 0.9 + 0.10, col: '#c084fc' },
      { name: 'γ GAMMA  30-80Hz',  val: this.high * 0.9 + 0.08,  col: '#34d399' },
    ];
    const barRowH = Math.max(18, (specH - 24) / qBands.length);
    qBands.forEach((qb, i) => {
      const by = specTop + 22 + i * barRowH;
      const pct = Math.max(0.06, Math.min(1, qb.val));
      ctx.font = `600 8.5px ${MONO}`;
      ctx.fillStyle = '#cbd5e1';
      ctx.textAlign = 'left';
      ctx.fillText(qb.name, leftX + 14, by + 8);
      ctx.textAlign = 'right';
      ctx.fillStyle = qb.col;
      ctx.fillText(`${Math.round(pct * 100)}%`, leftX + leftW - 14, by + 8);

      const bx = leftX + 14;
      const bw = leftW - 28;
      ctx.fillStyle = 'rgba(30, 41, 59, 0.72)';
      ctx.beginPath(); ctx.roundRect(bx, by + 11, bw, 5, 2.5); ctx.fill();
      ctx.fillStyle = qb.col;
      ctx.beginPath(); ctx.roundRect(bx, by + 11, bw * pct, 5, 2.5); ctx.fill();
    });

    // --- Right Panel: 8-Channel Clinical Bipolar EEG Polygraph Strip with Sweeping Phosphor Beam ---
    const polyX = leftX + leftW + 12;
    const polyW = sx + sw - polyX - 12;
    const labelW = 104;
    const traceX = polyX + labelW;
    const traceW = polyW - labelW - 12;

    ctx.save();
    ctx.beginPath(); ctx.roundRect(polyX, panelY, polyW, panelH, 7);
    ctx.fillStyle = '#030812';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.clip();

    // Calibrated 1-second & 200ms vertical time-base clinical grid
    const secStep = traceW / 8;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.05)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let x = traceX; x <= traceX + traceW; x += secStep / 5) {
      ctx.moveTo(x, panelY); ctx.lineTo(x, panelY + panelH);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = traceX; x <= traceX + traceW; x += secStep) {
      ctx.moveTo(x, panelY); ctx.lineTo(x, panelY + panelH);
    }
    ctx.stroke();

    // Left channel label gutter background
    ctx.fillStyle = 'rgba(10, 17, 30, 0.92)';
    ctx.fillRect(polyX, panelY, labelW - 4, panelH);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.beginPath(); ctx.moveTo(polyX + labelW - 4, panelY); ctx.lineTo(polyX + labelW - 4, panelY + panelH); ctx.stroke();

    const rowH = panelH / 8;
    const len = this.eegLen;
    const gap = 8;

    elec.forEach((el, ch) => {
      const topY = panelY + ch * rowH;
      const cyRow = topY + rowH * 0.52;
      const uvPeak = Math.round(14 + this.bands[ch * 4] * 78);

      if (ch > 0) {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.09)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(polyX, topY); ctx.lineTo(polyX + polyW, topY); ctx.stroke();
      }

      // Isoelectric baseline
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
      ctx.setLineDash([3, 5]);
      ctx.beginPath(); ctx.moveTo(traceX, cyRow); ctx.lineTo(traceX + traceW, cyRow); ctx.stroke();
      ctx.setLineDash([]);

      // Channel montage & live μV badge
      ctx.fillStyle = el.col;
      ctx.fillRect(polyX + 8, topY + rowH * 0.24, 3, rowH * 0.52);
      ctx.font = `700 10px ${MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText(`${el.id}-Cz`, polyX + 16, cyRow - 2);
      ctx.font = `600 8px ${MONO}`;
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(`${el.band} · ${uvPeak} μV`, polyX + 16, cyRow + 11);

      if (this.showEqLine !== false) {
        ctx.save();
        ctx.strokeStyle = `rgba(${el.rgb}, 0.34)`;
        ctx.lineWidth = 3.8;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        let penUp = true;
        for (let i = 0; i < len; i++) {
          const dist = (i - this.eegHead + len) % len;
          if (dist > 0 && dist < gap) { penUp = true; continue; }
          const x = traceX + (i / (len - 1)) * traceW;
          const y = cyRow - this.eegBuf[ch][i] * (rowH * 0.42);
          if (penUp) { ctx.moveTo(x, y); penUp = false; } else ctx.lineTo(x, y);
        }
        ctx.stroke();

        ctx.strokeStyle = el.col;
        ctx.lineWidth = 1.65;
        ctx.stroke();
        ctx.restore();

        const hx = traceX + (this.eegHead / (len - 1)) * traceW;
        const hy = cyRow - this.eegBuf[ch][this.eegHead] * (rowH * 0.42);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(hx, hy, 2.4, 0, Math.PI * 2); ctx.fill();
      }
    });
    ctx.restore();
  }

  _drawDnaGel(ctx, w, h) {
    // UVP GelDoc-It 302nm UV-Transilluminated Agarose Gel Electrophoresis Imaging Bench
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    bg.addColorStop(0, '#101428');
    bg.addColorStop(0.65, '#070914');
    bg.addColorStop(1, '#020308');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const padX = Math.max(24, w * 0.055), padY = Math.max(20, h * 0.06);
    const frameW = w - padX * 2, frameH = h - padY * 2;

    // Powder-coated steel darkroom transilluminator deck housing
    const chG = ctx.createLinearGradient(padX, padY, padX, padY + frameH);
    chG.addColorStop(0, '#1e2436');
    chG.addColorStop(0.5, '#131724');
    chG.addColorStop(1, '#0b0e18');
    ctx.fillStyle = chG;
    ctx.beginPath(); ctx.roundRect(padX, padY, frameW, frameH, 12); ctx.fill();
    const powder = getSurfacePattern(ctx, 'powder-coat');
    if (powder) {
      ctx.save();
      ctx.beginPath(); ctx.roundRect(padX, padY, frameW, frameH, 12); ctx.clip();
      ctx.fillStyle = powder;
      ctx.fillRect(padX, padY, frameW, frameH);
      ctx.restore();
    }
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.roundRect(padX, padY, frameW, frameH, 12); ctx.stroke();

    for (const [sx, sy] of [
      [padX + 14, padY + 14], [padX + frameW - 14, padY + 14],
      [padX + 14, padY + frameH - 14], [padX + frameW - 14, padY + frameH - 14],
    ]) {
      drawChassisScrew(ctx, sx, sy, 4.2, 'dark');
    }

    // Recessed UV quartz transilluminator platen
    const gx = padX + 74, gy = padY + 42, gw = frameW - 102, gh = frameH - 76;
    ctx.fillStyle = '#03040d';
    ctx.beginPath(); ctx.roundRect(gx - 4, gy - 4, gw + 8, gh + 8, 8); ctx.fill();

    const uvPlaten = ctx.createRadialGradient(gx + gw * 0.5, gy + gh * 0.45, 20, gx + gw * 0.5, gy + gh * 0.5, gw * 0.68);
    uvPlaten.addColorStop(0, `rgba(67, 56, 202, ${(0.24 + this.energy * 0.14).toFixed(3)})`);
    uvPlaten.addColorStop(0.65, 'rgba(23, 21, 58, 0.72)');
    uvPlaten.addColorStop(1, 'rgba(6, 7, 22, 0.96)');
    ctx.fillStyle = uvPlaten;
    ctx.beginPath(); ctx.roundRect(gx, gy, gw, gh, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(129, 140, 248, 0.42)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Left Molecular Weight Ladder Scale (10 kb .. 100 bp) + subtle horizontal guide ticks
    const bps = ['10 kb', '5 kb', '3 kb', '1.5 kb', '1 kb', '500 bp', '250 bp', '100 bp'];
    ctx.font = `600 8.5px ${MONO}`;
    ctx.textAlign = 'right';
    bps.forEach((lbl, idx) => {
      const ly = gy + 44 + (idx / (bps.length - 1)) * (gh - 66);
      ctx.fillStyle = '#a5b4fc';
      ctx.fillText(lbl, gx - 12, ly + 3);
      ctx.strokeStyle = 'rgba(129, 140, 248, 0.12)';
      ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(gx, ly); ctx.lineTo(gx + gw, ly); ctx.stroke();
    });

    // Agarose lanes + molded comb wells + glowing SYBR Safe / Ethidium Bromide DNA fragments
    const lanes = 16, lw = gw / lanes;
    ctx.save();
    ctx.beginPath(); ctx.roundRect(gx, gy, gw, gh, 6); ctx.clip();
    for (let l = 0; l < lanes; l++) {
      const lx = gx + l * lw;
      const b = this.bands[l * 2];

      // Subtle vertical agarose lane channel highlight
      ctx.fillStyle = l % 2 === 0 ? 'rgba(99, 102, 241, 0.035)' : 'rgba(15, 23, 42, 0.06)';
      ctx.fillRect(lx, gy, lw, gh);

      // Molded agarose sample loading well at top with recessed bevel
      ctx.fillStyle = 'rgba(2, 4, 14, 0.92)';
      ctx.fillRect(lx + 6, gy + 12, lw - 12, 10);
      ctx.strokeStyle = 'rgba(165, 180, 252, 0.48)';
      ctx.lineWidth = 0.9;
      ctx.strokeRect(lx + 6, gy + 12, lw - 12, 10);

      // Lane label
      ctx.font = `600 7.5px ${MONO}`;
      ctx.fillStyle = l === 0 ? '#6ee7b7' : 'rgba(148, 163, 184, 0.65)';
      ctx.textAlign = 'center';
      ctx.fillText(l === 0 ? 'M' : `L${l}`, lx + lw * 0.5, gy + 9);

      for (let band = 0; band < 8; band++) {
        const amp = this.bands[(l * 2 + band) % 32];
        const y = gy + 44 + band * ((gh - 66) / 7) + (l === 0 ? 0 : b * 14);
        const bw = lw - 14;
        const glowH = 10 + amp * 16;
        const bgGrad = ctx.createLinearGradient(0, y - glowH * 0.5, 0, y + glowH * 0.5);
        const col = l === 0 ? '110, 231, 183' : (band > 5 ? '244, 114, 182' : '56, 224, 248');
        bgGrad.addColorStop(0, `rgba(${col}, 0)`);
        bgGrad.addColorStop(0.5, `rgba(${col}, ${(0.20 + amp * 0.80).toFixed(2)})`);
        bgGrad.addColorStop(1, `rgba(${col}, 0)`);
        ctx.fillStyle = bgGrad;
        ctx.fillRect(lx + 7, y - glowH * 0.5, bw, glowH);

        // Bright sharp DNA migration core line
        if (amp > 0.18 || l === 0) {
          ctx.fillStyle = `rgba(240, 253, 255, ${(0.22 + amp * 0.65).toFixed(2)})`;
          ctx.fillRect(lx + 9, y - 1.0, bw - 4, 2.0);
        }
      }
    }
    ctx.restore();

    drawOpticalGlassOverlay(ctx, gx, gy, gw, gh, 6, 0.08);

    ctx.font = `700 10px ${MONO}`; ctx.fillStyle = '#67e8f9'; ctx.textAlign = 'left';
    ctx.fillText('UVP GELDOC-IT · AGAROSE ELECTROPHORESIS · 302 nm UV TRANSILLUMINATOR', gx, padY + 26);
    ctx.font = `600 9px ${MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'right';
    ctx.fillText(`120 V DC · ${(42 + this.energy * 38).toFixed(0)} mA · 1.2% TAE GEL`, gx + gw, padY + frameH - 12);
  }

  _drawUltrasoundDoppler(ctx, w, h) {
    // GE Vivid E95 Clinical Phased-Array Color-Flow Doppler Echocardiogram Workstation
    const padX = Math.max(20, w * 0.04), padY = Math.max(16, h * 0.045);
    const monW = w - padX * 2, monH = h - padY * 2;

    // Powder-coated clinical cart monitor bezel
    const bezelG = ctx.createLinearGradient(padX, padY, padX, padY + monH);
    bezelG.addColorStop(0, '#1e2736');
    bezelG.addColorStop(0.5, '#121822');
    bezelG.addColorStop(1, '#0a0e15');
    ctx.fillStyle = bezelG;
    ctx.beginPath(); ctx.roundRect(padX, padY, monW, monH, 12); ctx.fill();
    const powder = getSurfacePattern(ctx, 'powder-coat');
    if (powder) {
      ctx.save();
      ctx.beginPath(); ctx.roundRect(padX, padY, monW, monH, 12); ctx.clip();
      ctx.fillStyle = powder;
      ctx.fillRect(padX, padY, monW, monH);
      ctx.restore();
    }
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.26)';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.roundRect(padX, padY, monW, monH, 12); ctx.stroke();

    // Recessed dark clinical viewport screen
    const sx = padX + 16, sy = padY + 34, sw = monW - 32, sh = monH - 50;
    ctx.fillStyle = '#02050b';
    ctx.beginPath(); ctx.roundRect(sx, sy, sw, sh, 8); ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.20)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Upper acoustic fan sector (reserves bottom 22% for PW Doppler spectral trace)
    const cx = sx + sw * 0.47;
    const cy = sy + 18;
    const R = Math.min(sw * 0.56, sh * 0.72);
    const a0 = Math.PI * 0.22, a1 = Math.PI * 0.78;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, R, a0, a1);
    ctx.closePath();
    const bgG = ctx.createRadialGradient(cx, cy, 10, cx, cy, R);
    bgG.addColorStop(0, '#152033');
    bgG.addColorStop(0.55, '#090f1b');
    bgG.addColorStop(1, '#02050a');
    ctx.fillStyle = bgG;
    ctx.fill();
    ctx.clip();

    // Subtle tissue acoustic speckle grain inside sector
    const slate = getSurfacePattern(ctx, 'optical-slate');
    if (slate) {
      ctx.globalAlpha = 0.65;
      ctx.fillStyle = slate;
      ctx.fillRect(cx - R, cy, R * 2, R);
      ctx.globalAlpha = 1;
    }

    // B-Mode Acoustic Tissue Depth Arcs + Organic Myocardial Wall Backscatter
    for (let i = 1; i <= 28; i++) {
      const r = R * (0.12 + (i / 28) * 0.85);
      const b = this.bands[i % 32];
      // Modulate along azimuth segments for authentic acoustic tissue speckle rather than uniform geometric bands
      const segs = 12;
      for (let s = 0; s < segs; s++) {
        const sa0 = a0 + (s / segs) * (a1 - a0);
        const sa1 = sa0 + ((a1 - a0) / segs) * 0.86;
        const tissue = 0.5 + 0.5 * Math.sin(i * 1.9 + s * 2.7 + this.time * 0.6);
        const alpha = (0.04 + b * 0.16) * (0.45 + tissue * 0.85);
        ctx.strokeStyle = `rgba(186, 202, 224, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.1 + b * 1.7 * tissue;
        ctx.beginPath(); ctx.arc(cx, cy, r, sa0, sa1); ctx.stroke();
      }
    }

    // Color-Flow Doppler ROI Sector Box (dashed yellow-white clinical gate)
    const roiR0 = R * 0.25, roiR1 = R * 0.76;
    const roiA0 = Math.PI * 0.34, roiA1 = Math.PI * 0.66;

    // Clipped Color-Flow Doppler Laminar + Turbulent Blood-Flow Plumes inside ROI
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, roiR0, roiA0, roiA1);
    ctx.arc(cx, cy, roiR1, roiA1, roiA0, true);
    ctx.closePath();
    ctx.clip();

    const jetY = cy + R * 0.48;
    const jetR = R * (0.20 + this.bass * 0.16);
    const jetG = ctx.createRadialGradient(cx - 6, jetY - 8, 3, cx, jetY, jetR * 1.25);
    jetG.addColorStop(0, `rgba(254, 249, 195, ${(0.56 + this.bass * 0.42).toFixed(2)})`);
    jetG.addColorStop(0.28, `rgba(239, 68, 68, ${(0.54 + this.bass * 0.42).toFixed(2)})`);
    jetG.addColorStop(0.62, `rgba(14, 165, 233, ${(0.36 + this.mid * 0.46).toFixed(2)})`);
    jetG.addColorStop(1, 'rgba(30, 58, 138, 0)');
    ctx.fillStyle = jetG;
    ctx.fillRect(cx - R, cy, R * 2, R);

    // Secondary retrograde blue outflow plume on lower-right ventricle side
    const blueX = cx + R * 0.12, blueY = cy + R * 0.58;
    const blueR = R * (0.14 + this.mid * 0.13);
    const blueG = ctx.createRadialGradient(blueX, blueY, 2, blueX, blueY, blueR);
    blueG.addColorStop(0, `rgba(103, 232, 249, ${(0.42 + this.mid * 0.44).toFixed(2)})`);
    blueG.addColorStop(0.45, `rgba(2, 132, 199, ${(0.34 + this.mid * 0.40).toFixed(2)})`);
    blueG.addColorStop(1, 'rgba(12, 39, 77, 0)');
    ctx.fillStyle = blueG;
    ctx.beginPath(); ctx.arc(blueX, blueY, blueR, 0, Math.PI * 2); ctx.fill();

    // Organic pulsed Doppler flow mosaic speckles driven by 32 frequency bands
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 24; i++) {
      const b = this.bands[i % 32];
      const fracR = 0.08 + ((i + 0.5) / 24) * 0.86;
      const rr = roiR0 + fracR * (roiR1 - roiR0);
      const drift = Math.sin(this.time * 2.4 + i * 0.85) * 0.065;
      const ang = (roiA0 + roiA1) * 0.5 + drift + ((i % 5) - 2) * 0.042;
      const px = cx + Math.cos(ang) * rr;
      const py = cy + Math.sin(ang) * rr;
      const pr = 8 + b * 20;
      const isToward = fracR < 0.52;
      const pg = ctx.createRadialGradient(px, py, 1, px, py, pr);
      if (isToward) {
        pg.addColorStop(0, `rgba(252, 165, 165, ${(0.22 + b * 0.48).toFixed(2)})`);
        pg.addColorStop(0.55, `rgba(220, 38, 38, ${(0.12 + b * 0.28).toFixed(2)})`);
        pg.addColorStop(1, 'rgba(220, 38, 38, 0)');
      } else {
        pg.addColorStop(0, `rgba(103, 232, 249, ${(0.22 + b * 0.46).toFixed(2)})`);
        pg.addColorStop(0.55, `rgba(14, 165, 233, ${(0.12 + b * 0.28).toFixed(2)})`);
        pg.addColorStop(1, 'rgba(14, 165, 233, 0)');
      }
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    // Doppler sampling cursor line through center of sector
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.58)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, cy + R); ctx.stroke();
    ctx.setLineDash([]);
    // Sample gate brackets
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx - 7, jetY - 6); ctx.lineTo(cx + 7, jetY - 6);
    ctx.moveTo(cx - 7, jetY + 6); ctx.lineTo(cx + 7, jetY + 6);
    ctx.stroke();

    // ROI outline
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.42)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, roiR0, roiA0, roiA1);
    ctx.arc(cx, cy, roiR1, roiA1, roiA0, true);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    // Sector outline & depth cm ruler ticks along right arc
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, a0, a1); ctx.closePath(); ctx.stroke();
    ctx.font = `600 8px ${MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'left';
    for (let cm = 2; cm <= 16; cm += 2) {
      const rr = (cm / 16) * R;
      const tx = cx + Math.cos(a0) * rr;
      const ty = cy + Math.sin(a0) * rr;
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx + 5, ty); ctx.stroke();
      if (cm % 4 === 0) ctx.fillText(`${cm}cm`, tx + 8, ty + 3);
    }

    // Right-side Calibrated BART Nyquist Velocity Colorbar (+80 .. 0 .. -80 cm/s)
    const cbX = sx + sw - 54, cbY = sy + 28, cbW = 14, cbH = Math.min(180, sh * 0.44);
    const cbG = ctx.createLinearGradient(0, cbY, 0, cbY + cbH);
    cbG.addColorStop(0, '#fef08a');
    cbG.addColorStop(0.24, '#ef4444');
    cbG.addColorStop(0.48, '#450a0a');
    cbG.addColorStop(0.5, '#020617');
    cbG.addColorStop(0.52, '#0c274d');
    cbG.addColorStop(0.76, '#0284c7');
    cbG.addColorStop(1, '#67e8f9');
    ctx.fillStyle = cbG;
    ctx.fillRect(cbX, cbY, cbW, cbH);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(cbX, cbY, cbW, cbH);
    ctx.font = `600 8px ${MONO}`; ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'left';
    ctx.fillText('+80', cbX + cbW + 5, cbY + 7);
    ctx.fillText('0', cbX + cbW + 5, cbY + cbH * 0.5 + 3);
    ctx.fillText('-80', cbX + cbW + 5, cbY + cbH);
    ctx.fillText('cm/s', cbX - 2, cbY - 8);

    // Bottom Pulsed-Wave (PW) Doppler Spectral Envelope Strip with Clinical Velocity Grid & Density Shading
    const pwX = sx + 22, pwY = sy + sh - Math.max(66, sh * 0.21), pwW = sw - 44, pwH = Math.max(52, sh * 0.18);
    ctx.fillStyle = 'rgba(5, 10, 20, 0.92)';
    ctx.fillRect(pwX, pwY, pwW, pwH);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.lineWidth = 1;
    ctx.strokeRect(pwX, pwY, pwW, pwH);

    // Calibrated velocity/time grid inside PW strip
    const zeroY = pwY + pwH * 0.74;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.11)';
    ctx.beginPath();
    for (let g = 1; g <= 3; g++) {
      const gy = pwY + (g / 4) * pwH;
      ctx.moveTo(pwX, gy); ctx.lineTo(pwX + pwW, gy);
    }
    for (let g = 1; g < 10; g++) {
      const gx = pwX + (g / 10) * pwW;
      ctx.moveTo(gx, pwY); ctx.lineTo(gx, pwY + pwH);
    }
    ctx.stroke();

    // Zero-velocity clinical baseline
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
    ctx.beginPath(); ctx.moveTo(pwX, zeroY); ctx.lineTo(pwX + pwW, zeroY); ctx.stroke();

    // Vertical spectral density gradient (bright Doppler modal ridge fading into acoustic interior)
    const pwFill = ctx.createLinearGradient(0, pwY + 6, 0, zeroY);
    pwFill.addColorStop(0, 'rgba(224, 242, 254, 0.82)');
    pwFill.addColorStop(0.28, 'rgba(56, 189, 248, 0.56)');
    pwFill.addColorStop(0.75, 'rgba(14, 116, 144, 0.24)');
    pwFill.addColorStop(1, 'rgba(8, 47, 73, 0.08)');
    ctx.fillStyle = pwFill;
    ctx.beginPath();
    ctx.moveTo(pwX, zeroY);
    for (let i = 0; i < 64; i++) {
      const x = pwX + (i / 63) * pwW;
      const b = this.bands[i % 32];
      const y = zeroY - (0.08 + b * 0.82) * (pwH * 0.64);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(pwX + pwW, zeroY);
    ctx.closePath();
    ctx.fill();

    // Crisp modal velocity envelope trace
    ctx.strokeStyle = '#bae6fd';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < 64; i++) {
      const x = pwX + (i / 63) * pwW;
      const b = this.bands[i % 32];
      const y = zeroY - (0.08 + b * 0.82) * (pwH * 0.64);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // PW strip header & velocity axis scale
    ctx.font = `600 7.5px ${MONO}`; ctx.fillStyle = '#7dd3fc'; ctx.textAlign = 'left';
    ctx.fillText('PW DOPPLER · MITRAL INFLOW · 50 mm/s', pwX + 8, pwY + 11);
    ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'right';
    ctx.fillText('+120 cm/s', pwX + pwW - 6, pwY + 11);
    ctx.fillText('0', pwX + pwW - 6, zeroY - 3);

    drawOpticalGlassOverlay(ctx, sx, sy, sw, sh, 8, 0.06);

    ctx.font = `700 10px ${MONO}`; ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'left';
    ctx.fillText(`VIVID E95 DOPPLER ECHO · 3.5 MHz PHASED ARRAY · VEL ${(0.6 + this.bass * 2.4).toFixed(2)} m/s`, sx, padY + 23);
    ctx.textAlign = 'right'; ctx.fillStyle = '#38bdf8';
    ctx.fillText(`HR ${Math.round(this.hrSmooth)} BPM · MI 0.8 · TIS 0.4`, sx + sw, padY + 23);
  }

  _drawMassSpec(ctx, w, h) {
    // Thermo Orbitrap Exploris High-Resolution TOF Mass Spectrometer Workstation
    const padX = Math.max(20, w * 0.04), padY = Math.max(16, h * 0.045);
    const frameW = w - padX * 2, frameH = h - padY * 2;

    // Bead-blasted anodized aluminum lab workstation bezel
    const chG = ctx.createLinearGradient(padX, padY, padX, padY + frameH);
    chG.addColorStop(0, '#1e2534');
    chG.addColorStop(0.5, '#121722');
    chG.addColorStop(1, '#090c14');
    ctx.fillStyle = chG;
    ctx.beginPath(); ctx.roundRect(padX, padY, frameW, frameH, 12); ctx.fill();
    const matte = getSurfacePattern(ctx, 'anodized-matte');
    if (matte) {
      ctx.save();
      ctx.beginPath(); ctx.roundRect(padX, padY, frameW, frameH, 12); ctx.clip();
      ctx.fillStyle = matte;
      ctx.fillRect(padX, padY, frameW, frameH);
      ctx.restore();
    }
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.26)';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.roundRect(padX, padY, frameW, frameH, 12); ctx.stroke();

    const px = padX + 58, py = padY + 46, pw = frameW - 86, ph = frameH - 86;
    const baseY = py + ph;

    // Recessed analytical spectrum screen
    ctx.fillStyle = '#030711';
    ctx.beginPath(); ctx.roundRect(px - 6, py - 8, pw + 14, ph + 14, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Horizontal relative abundance grid lines (0% .. 100%)
    ctx.lineWidth = 0.9;
    for (let r = 0; r <= 4; r++) {
      const gy = py + (r / 4) * ph;
      ctx.strokeStyle = r === 4 ? 'rgba(148, 163, 184, 0.45)' : 'rgba(56, 189, 248, 0.11)';
      ctx.beginPath(); ctx.moveTo(px, gy); ctx.lineTo(px + pw, gy); ctx.stroke();
      ctx.font = `600 8.5px ${MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'right';
      ctx.fillText(`${100 - r * 25}%`, px - 12, gy + 3);
    }

    // Smooth Gaussian-broadened continuum profile envelope behind sharp centroid stems
    const bw = pw / 32;
    let maxIdx = 0, maxVal = 0;
    for (let i = 0; i < 32; i++) {
      if (this.bands[i] > maxVal) { maxVal = this.bands[i]; maxIdx = i; }
    }

    const profG = ctx.createLinearGradient(0, py, 0, baseY);
    profG.addColorStop(0, 'rgba(56, 189, 248, 0.34)');
    profG.addColorStop(0.65, 'rgba(56, 189, 248, 0.08)');
    profG.addColorStop(1, 'rgba(56, 189, 248, 0.0)');
    ctx.fillStyle = profG;
    ctx.beginPath();
    ctx.moveTo(px, baseY);
    for (let i = 0; i < 32; i++) {
      const x = px + (i + 0.5) * bw;
      const pkH = this.bands[i] * ph * 0.92;
      ctx.lineTo(x - bw * 0.35, baseY - pkH * 0.18);
      ctx.lineTo(x, baseY - pkH);
      ctx.lineTo(x + bw * 0.35, baseY - pkH * 0.18);
    }
    ctx.lineTo(px + pw, baseY);
    ctx.closePath();
    ctx.fill();

    // Upper-right mini TIC (Total Ion Current) Sparkline Inset bounds (computed early for peak-label collision guard)
    const ticW = Math.min(180, pw * 0.24), ticH = 44;
    const ticX = px + pw - ticW - 6, ticY = py + 6;
    const peakLabels = [];

    // Centroid mass stems + M+1 / M+2 isotopic clusters + base-peak reticle
    for (let i = 0; i < 32; i++) {
      const x = px + (i + 0.5) * bw;
      const pkH = this.bands[i] * ph * 0.92;
      const mz = Math.round(68 + i * 28.4);
      const isBase = i === maxIdx && maxVal > 0.12;

      // M+1 and M+2 isotopic daughter peaks
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.36)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(x + 4, baseY); ctx.lineTo(x + 4, baseY - pkH * 0.34);
      ctx.moveTo(x + 7.5, baseY); ctx.lineTo(x + 7.5, baseY - pkH * 0.14);
      ctx.stroke();

      // Main centroid stem with subtle vertical luminance gradient
      const sg = ctx.createLinearGradient(0, baseY - pkH, 0, baseY);
      sg.addColorStop(0, isBase ? '#fef08a' : (i > 21 ? '#fb7185' : '#67e8f9'));
      sg.addColorStop(1, i > 21 ? 'rgba(244, 63, 94, 0.35)' : 'rgba(56, 189, 248, 0.32)');
      ctx.strokeStyle = sg;
      ctx.lineWidth = isBase ? 3.2 : 2.2;
      ctx.beginPath(); ctx.moveTo(x, baseY); ctx.lineTo(x, baseY - pkH); ctx.stroke();

      ctx.fillStyle = isBase ? '#fef08a' : '#e0f2fe';
      ctx.beginPath(); ctx.arc(x, baseY - pkH, isBase ? 4.2 : 2.6, 0, Math.PI * 2); ctx.fill();

      if (isBase) {
        ctx.strokeStyle = 'rgba(254, 240, 138, 0.65)';
        ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.arc(x, baseY - pkH, 9.5, 0, Math.PI * 2); ctx.stroke();
      }

      if (i % 4 === 0) {
        ctx.font = `600 8.5px ${MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'center';
        ctx.fillText(String(mz), x, baseY + 18);
      }
      if (this.bands[i] > 0.52 || isBase) {
        peakLabels.push({
          text: `m/z ${mz}.1`,
          x,
          y: Math.max(py + 12, baseY - pkH - 11),
          isBase,
          amp: this.bands[i] + (isBase ? 2 : 0),
        });
      }
    }

    // Draw non-overlapping peak labels (highest amplitude / base peak prioritized)
    peakLabels.sort((a, b) => b.amp - a.amp);
    const placedBoxes = [{ x1: ticX - 6, y1: ticY - 4, x2: ticX + ticW + 6, y2: ticY + ticH + 8 }];
    ctx.font = `700 8.5px ${MONO}`;
    ctx.textAlign = 'center';
    for (const pl of peakLabels) {
      const lw = ctx.measureText(pl.text).width;
      const box = { x1: pl.x - lw * 0.5 - 4, y1: pl.y - 10, x2: pl.x + lw * 0.5 + 4, y2: pl.y + 3 };
      const collides = placedBoxes.some((b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2));
      if (!collides) {
        placedBoxes.push(box);
        ctx.fillStyle = pl.isBase ? '#fef08a' : '#bae6fd';
        ctx.fillText(pl.text, pl.x, pl.y);
      }
    }

    // Upper-right mini TIC (Total Ion Current) Sparkline Inset
    ctx.fillStyle = 'rgba(8, 15, 28, 0.86)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(ticX, ticY, ticW, ticH, 4); ctx.fill(); ctx.stroke();
    ctx.font = `600 7.5px ${MONO}`; ctx.fillStyle = '#67e8f9'; ctx.textAlign = 'left';
    ctx.fillText(`TIC ${(1.2 + this.energy * 8.4).toFixed(2)}e7`, ticX + 6, ticY + 11);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let k = 0; k < 24; k++) {
      const tx = ticX + 6 + (k / 23) * (ticW - 12);
      const ty = ticY + ticH - 5 - this.bands[(k + Math.floor(this.time * 8)) % 32] * (ticH - 18);
      if (k === 0) ctx.moveTo(tx, ty); else ctx.lineTo(tx, ty);
    }
    ctx.stroke();

    drawOpticalGlassOverlay(ctx, px - 6, py - 8, pw + 14, ph + 14, 6, 0.06);

    ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, baseY); ctx.lineTo(px + pw, baseY); ctx.stroke();
    ctx.font = `700 10px ${MONO}`; ctx.fillStyle = '#38bdf8'; ctx.textAlign = 'left';
    ctx.fillText(`ORBITRAP EXPLORIS TOF-MS · BASE PEAK m/z ${Math.round(68 + maxIdx * 28.4)}.14 · 120,000 FWHM`, px - 6, padY + 26);
    ctx.font = `600 8.5px ${MONO}`; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'right';
    ctx.fillText('m/z (DALTONS / CHARGE)', px + pw, baseY + 32);
  }

  _drawConfocal(ctx, w, h) {
    // Zeiss LSM 980 Laser-Scanning Confocal Fluorescence Microscope Objective Bench
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    bg.addColorStop(0, '#0f1626');
    bg.addColorStop(0.65, '#070b14');
    bg.addColorStop(1, '#020408');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const matte = getSurfacePattern(ctx, 'anodized-matte');
    if (matte) {
      ctx.save();
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = matte;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    const cx = w * 0.48, cy = h * 0.51;
    const R = Math.min(w * 0.37, h * 0.415);

    // Machined Knurled Microscope Objective Turret Bezel Collar
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath(); ctx.arc(cx + 4, cy + 6, R + 22, 0, Math.PI * 2); ctx.fill();

    const bezelG = ctx.createLinearGradient(cx - R - 20, cy - R - 20, cx + R + 20, cy + R + 20);
    bezelG.addColorStop(0, '#3a4456');
    bezelG.addColorStop(0.5, '#191f2b');
    bezelG.addColorStop(1, '#080b12');
    ctx.fillStyle = bezelG;
    ctx.beginPath(); ctx.arc(cx, cy, R + 20, 0, Math.PI * 2); ctx.fill();

    // Knurled objective grip ticks around outer rim
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.16)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let k = 0; k < 72; k++) {
      const a = (k / 72) * Math.PI * 2;
      ctx.moveTo(cx + Math.cos(a) * (R + 12), cy + Math.sin(a) * (R + 12));
      ctx.lineTo(cx + Math.cos(a) * (R + 19), cy + Math.sin(a) * (R + 19));
    }
    ctx.stroke();

    // Anodized color-code oil-immersion objective band (black/white Zeiss oil ring)
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.arc(cx, cy, R + 6, 0, Math.PI * 2); ctx.stroke();

    // Circular Objective Optical Field
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#02040a';
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

    // Subtle optical micrometer reticle crosshair inside field
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.10)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
    ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
    ctx.stroke();

    // FITC emerald actin cytoskeleton filament web connecting adjacent cells
    ctx.strokeStyle = `rgba(16, 185, 129, ${(0.20 + this.mid * 0.42).toFixed(2)})`;
    ctx.lineWidth = 1.4;
    for (let i = 0; i < this.cells.length; i++) {
      const a = this.cells[i];
      const ax = cx + (a.x - 0.5) * R * 2.0 + Math.sin(this.time * 0.55 + a.ph) * 8;
      const ay = cy + (a.y - 0.5) * R * 2.0 + Math.cos(this.time * 0.45 + a.ph) * 8;
      for (let j = i + 1; j < this.cells.length; j++) {
        const b = this.cells[j];
        const bx = cx + (b.x - 0.5) * R * 2.0 + Math.sin(this.time * 0.55 + b.ph) * 8;
        const by = cy + (b.y - 0.5) * R * 2.0 + Math.cos(this.time * 0.45 + b.ph) * 8;
        const dist = Math.hypot(ax - bx, ay - by);
        if (dist < R * 0.44) {
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.quadraticCurveTo((ax + bx) * 0.5 + 6, (ay + by) * 0.5 - 6, bx, by);
          ctx.stroke();
        }
      }
    }

    // Multi-channel fluorescent cells (DAPI Cyan nuclei + TRITC Magenta cytoplasm + FITC organelles)
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i];
      const amp = this.bands[i % 32];
      const px = cx + (c.x - 0.5) * R * 2.0 + Math.sin(this.time * 0.55 + c.ph) * 8;
      const py = cy + (c.y - 0.5) * R * 2.0 + Math.cos(this.time * 0.45 + c.ph) * 8;
      const rad = c.r + amp * 30;
      const col = c.ch === 0 ? '56, 189, 248' : c.ch === 1 ? '244, 63, 94' : '52, 211, 153';
      const cg = ctx.createRadialGradient(px, py, 1.5, px, py, rad);
      cg.addColorStop(0, `rgba(${col}, ${(0.82 + amp * 0.18).toFixed(2)})`);
      cg.addColorStop(0.35, `rgba(${col}, ${(0.30 + amp * 0.36).toFixed(2)})`);
      cg.addColorStop(1, `rgba(${col}, 0)`);
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2); ctx.fill();

      // Nuclear membrane ring + nucleolus chromatin core
      ctx.fillStyle = '#e0f2fe';
      ctx.beginPath(); ctx.arc(px, py, 2.8 + amp * 4.2, 0, Math.PI * 2); ctx.fill();
    }

    // Live Confocal Laser Raster Scan Line
    const scanY = cy - R + ((this.time * 0.38) % 1) * (R * 2);
    const scanG = ctx.createLinearGradient(0, scanY - 16, 0, scanY + 4);
    scanG.addColorStop(0, 'rgba(56, 189, 248, 0)');
    scanG.addColorStop(0.85, `rgba(103, 232, 249, ${(0.18 + this.high * 0.35).toFixed(2)})`);
    scanG.addColorStop(1, 'rgba(224, 242, 254, 0)');
    ctx.fillStyle = scanG;
    ctx.fillRect(cx - R, scanY - 16, R * 2, 20);

    // Objective lens peripheral vignette + curved optical glass specular crescent
    ctx.globalCompositeOperation = 'source-over';
    const vig = ctx.createRadialGradient(cx, cy, R * 0.72, cx, cy, R);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.68)');
    ctx.fillStyle = vig;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, R - 8, -Math.PI * 0.85, -Math.PI * 0.38); ctx.stroke();
    ctx.restore();

    // Right-side 3-Channel Confocal Laser Excitation Panel (405nm DAPI / 488nm FITC / 561nm TRITC)
    const pX = Math.min(w - 156, cx + R + 44);
    const pY = cy - 72;
    if (w - (cx + R) > 175) {
      ctx.fillStyle = 'rgba(10, 15, 26, 0.84)';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(pX, pY, 132, 144, 8); ctx.fill(); ctx.stroke();
      ctx.font = `700 8.5px ${MONO}`; ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'left';
      ctx.fillText('LASER CHANNELS', pX + 12, pY + 20);
      const chs = [
        { name: '405 nm DAPI', col: '#38bdf8', val: this.bass },
        { name: '488 nm FITC', col: '#34d399', val: this.mid },
        { name: '561 nm TRITC', col: '#f43f5e', val: this.high },
      ];
      chs.forEach((ch, idx) => {
        const y0 = pY + 42 + idx * 34;
        ctx.font = `600 8px ${MONO}`; ctx.fillStyle = ch.col;
        ctx.fillText(ch.name, pX + 12, y0);
        ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
        ctx.fillRect(pX + 12, y0 + 6, 108, 7);
        ctx.fillStyle = ch.col;
        ctx.fillRect(pX + 12, y0 + 6, Math.max(4, 108 * Math.min(1, 0.15 + ch.val * 0.85)), 7);
      });
    }

    // Calibrated 20 μm scale bar + header
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(cx + R - 78, cy + R - 22, 56, 3);
    ctx.font = `700 9px ${MONO}`; ctx.textAlign = 'center';
    ctx.fillText('20 μm', cx + R - 50, cy + R - 28);
    ctx.textAlign = 'left'; ctx.fillStyle = '#7dd3fc';
    ctx.fillText('ZEISS LSM 980 CONFOCAL · PLAN-APO 63×/1.40 OIL DIC · DAPI / FITC / TRITC', 24, 28);
  }
}
