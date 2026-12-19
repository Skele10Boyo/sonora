import { extractLogBands } from './dynamics-tuner.js';

const MONO = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';
const PROTO_TAGS = ['TLS', 'QUIC', 'HTTP3', 'DNS', 'BGP', 'gRPC', 'SSH', 'NTP', 'SIP', 'MQTT', 'WS', 'RTMP', 'SMB', 'IMAP', 'ICMP', 'IPv6'];
const ASN_LABELS = ['AS174', 'AS3356', 'AS13335', 'AS15169', 'AS2914', 'AS6939', 'AS3257', 'AS1299', 'AS701', 'AS7922', 'AS16509', 'AS8075'];
const OPCODES = ['MOV RAX, [RDI+0x18]', 'XORPS XMM0, XMM1', 'VFMADD231PS YMM2, YMM0', 'AESENC XMM4, XMM5', 'SHA256RNDS2 XMM1, XMM2', 'CMP RBX, 0x7FFF', 'CALL 0x401A80', 'SYSCALL // NET_TX'];

export class CyberNetopsSuite {
  constructor() {
    this.time = 0;
    this.energy = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.showEqLine = true;

    this.bands = new Float32Array(32);
    this.peaks = new Float32Array(32);
    this.flowBuf = new Float32Array(128);
    this.flowHead = 0;

    this.variants = {
      'net-packet-matrix': 0,
      'net-bgp-topology': 0,
      'net-ids-threatmap': 0,
      'net-hex-disasm': 0,
      'net-tls-handshake': 0,
      'net-ddos-mitigation': 0,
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

    this.flowHead = (this.flowHead + 1) % 128;
    this.flowBuf[this.flowHead] = this.energy;
  }

  _drawNocFrame(ctx, w, h, title, rightText, accent = '#22d3ee') {
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.4, 30, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    bg.addColorStop(0, '#0a1222');
    bg.addColorStop(0.65, '#050912');
    bg.addColorStop(1, '#020409');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle tactical NOC grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.05)';
    ctx.lineWidth = 1;
    for (let gx = 40; gx < w; gx += 48) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke(); }
    for (let gy = 40; gy < h; gy += 48) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke(); }

    // Top console telemetry strip
    ctx.fillStyle = 'rgba(10, 18, 34, 0.86)';
    ctx.fillRect(0, 0, w, 38);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 37, w, 1.5);
    ctx.font = `700 10.5px ${MONO}`;
    ctx.fillStyle = accent;
    ctx.textAlign = 'left';
    ctx.fillText(title, 22, 23);
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'right';
    ctx.fillText(rightText, w - 22, 23);
  }

  render(ctx, w, h, mode, binsOrData, dt) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    this.time += safeDt;
    this._updateAudio(binsOrData, safeDt);

    if (mode === 'net-packet-matrix') {
      this._drawPacketMatrix(ctx, w, h);
    } else if (mode === 'net-bgp-topology') {
      this._drawBgpTopology(ctx, w, h);
    } else if (mode === 'net-ids-threatmap') {
      this._drawIdsThreatmap(ctx, w, h);
    } else if (mode === 'net-hex-disasm') {
      this._drawHexDisasm(ctx, w, h);
    } else if (mode === 'net-tls-handshake') {
      this._drawTlsHandshake(ctx, w, h);
    } else {
      this._drawDdosMitigation(ctx, w, h);
    }
  }

  _drawPacketMatrix(ctx, w, h) {
    this._drawNocFrame(
      ctx, w, h,
      `DPI PACKET MATRIX // 16-LANE FLOW ANALYZER`,
      `${(this.energy * 112).toFixed(1)} Gbps · ${(this.energy * 84).toFixed(1)} Mpps · 0.4ms RTT`,
      '#22d3ee'
    );
    const cols = 16, rows = 16, padX = w * 0.06, padY = 58;
    const matW = w * 0.88, matH = h - 118;
    const cw = matW / cols, ch = matH / rows;

    for (let i = 0; i < cols; i++) {
      const val = this.bands[i * 2];
      const pk = this.peaks[i * 2];
      const litRows = Math.round(val * rows);
      const pkRow = Math.min(rows - 1, Math.round(pk * rows));
      const bx = padX + i * cw;

      for (let r = 0; r < rows; r++) {
        const y = padY + (rows - 1 - r) * ch;
        const on = r < litRows;
        const isPk = r === pkRow && pk > 0.03;
        if (isPk) {
          ctx.fillStyle = '#ffffff';
        } else if (on) {
          ctx.fillStyle = r >= rows - 3 ? '#f43f5e' : r >= rows - 6 ? '#facc15' : i % 3 === 0 ? '#22d3ee' : i % 3 === 1 ? '#38bdf8' : '#a855f7';
        } else {
          ctx.fillStyle = 'rgba(34, 211, 238, 0.055)';
        }
        ctx.beginPath();
        ctx.roundRect(bx + 3, y + 1.5, cw - 6, ch - 3, 2);
        ctx.fill();
      }
      ctx.font = `700 9px ${MONO}`;
      ctx.fillStyle = val > 0.45 ? '#e0f2fe' : '#64748b';
      ctx.textAlign = 'center';
      ctx.fillText(PROTO_TAGS[i], bx + cw * 0.5, padY + matH + 20);
    }

    // Optional live throughput sparkline along top of matrix
    if (this.showEqLine !== false) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < 128; i++) {
        const idx = (this.flowHead + i + 1) % 128;
        const fx = padX + (i / 127) * matW;
        const fy = padY + matH - this.flowBuf[idx] * (matH * 0.45);
        if (i === 0) ctx.moveTo(fx, fy); else ctx.lineTo(fx, fy);
      }
      ctx.stroke();
    }
  }

  _drawBgpTopology(ctx, w, h) {
    this._drawNocFrame(
      ctx, w, h,
      'BGP-4 GLOBAL AUTONOMOUS SYSTEM PEERING MESH',
      `PREFIXES 948,210 · CONVERGENCE ${(12 + this.mid * 38).toFixed(0)}ms`,
      '#38bdf8'
    );
    const cx = w * 0.5, cy = h * 0.53, R = Math.min(w, h) * 0.36;
    const nodes = 12;

    // Concentric IXP backbone topology rings
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.42, 0, Math.PI * 2); ctx.stroke();

    const pos = [];
    for (let i = 0; i < nodes; i++) {
      const a = (i / nodes) * Math.PI * 2 - Math.PI * 0.5 + Math.sin(this.time * 0.18) * 0.04;
      pos.push([cx + Math.cos(a) * R * 1.18, cy + Math.sin(a) * R * 0.92]);
    }

    // Curved peering edges & traveling BGP update packets
    for (let i = 0; i < nodes; i++) {
      const [x1, y1] = pos[i];
      const [x2, y2] = pos[(i + 5) % nodes];
      const [x3, y3] = pos[(i + 3) % nodes];
      const b = this.bands[(i * 2) % 32];

      ctx.strokeStyle = `rgba(56, 189, 248, ${(0.14 + b * 0.68).toFixed(2)})`;
      ctx.lineWidth = 1.2 + b * 2.6;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(cx, cy, x2, y2); ctx.stroke();

      ctx.strokeStyle = `rgba(168, 85, 247, ${(0.10 + b * 0.35).toFixed(2)})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x3, y3); ctx.stroke();

      // Glowing routed packet pulse traveling quadratic curve
      const t = (this.time * (0.55 + b * 1.35) + i * 0.19) % 1;
      const omt = 1 - t;
      const px = omt * omt * x1 + 2 * omt * t * cx + t * t * x2;
      const py = omt * omt * y1 + 2 * omt * t * cy + t * t * y2;
      ctx.fillStyle = '#fde047';
      ctx.beginPath(); ctx.arc(px, py, 2.5 + b * 4.5, 0, Math.PI * 2); ctx.fill();
    }

    // Core IXP Exchange Hub in center
    const coreG = ctx.createRadialGradient(cx, cy, 4, cx, cy, 34 + this.bass * 24);
    coreG.addColorStop(0, '#e0f2fe');
    coreG.addColorStop(0.4, 'rgba(56, 189, 248, 0.55)');
    coreG.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = coreG;
    ctx.beginPath(); ctx.arc(cx, cy, 36 + this.bass * 24, 0, Math.PI * 2); ctx.fill();
    ctx.font = `800 9px ${MONO}`;
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.fillText('IXP-CORE', cx, cy + 3);

    // Outer AS Node Badges
    for (let i = 0; i < nodes; i++) {
      const [nx, ny] = pos[i];
      const b = this.bands[(i * 2) % 32];
      ctx.fillStyle = '#0a1628';
      ctx.strokeStyle = b > 0.45 ? '#38bdf8' : '#334155';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(nx, ny, 9 + b * 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath(); ctx.arc(nx, ny, 3.2 + b * 2, 0, Math.PI * 2); ctx.fill();
      ctx.font = `700 8.5px ${MONO}`;
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(ASN_LABELS[i], nx, ny + 22);
    }
  }

  _drawIdsThreatmap(ctx, w, h) {
    this._drawNocFrame(
      ctx, w, h,
      'SOC GLOBAL IDS // LIVE INTRUSION TELEMETRY',
      `BLOCKED ${Math.round(1420 + this.energy * 9400)}/s · DEFCON ${this.bass > 0.55 ? '2' : '3'}`,
      '#f43f5e'
    );

    // Stylized dark tactical continent silhouettes for global spatial context
    ctx.fillStyle = 'rgba(30, 41, 59, 0.45)';
    ctx.strokeStyle = 'rgba(244, 63, 94, 0.18)';
    ctx.lineWidth = 1;
    const continents = [
      [[0.10, 0.24], [0.28, 0.22], [0.31, 0.44], [0.21, 0.52], [0.14, 0.42]], // N. America
      [[0.23, 0.55], [0.33, 0.58], [0.30, 0.84], [0.24, 0.80]],               // S. America
      [[0.44, 0.22], [0.60, 0.20], [0.64, 0.38], [0.46, 0.40]],               // Europe
      [[0.46, 0.44], [0.60, 0.45], [0.58, 0.78], [0.49, 0.76]],               // Africa
      [[0.62, 0.22], [0.86, 0.24], [0.84, 0.52], [0.66, 0.50]],               // Asia
      [[0.76, 0.64], [0.88, 0.66], [0.86, 0.82], [0.75, 0.78]],               // Oceania
    ];
    for (const poly of continents) {
      ctx.beginPath();
      poly.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px * w, py * h) : ctx.lineTo(px * w, py * h)));
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }

    // Ballistic cyber-attack arcs between global hubs with traveling plasma heads & impact rings
    const hubs = [
      [0.19, 0.34], [0.26, 0.38], [0.28, 0.68], [0.50, 0.31], [0.55, 0.36],
      [0.53, 0.58], [0.72, 0.35], [0.80, 0.42], [0.82, 0.73],
    ];
    for (let i = 0; i < 16; i++) {
      const [sx, sy] = hubs[i % hubs.length];
      const [ex, ey] = hubs[(i * 3 + 2) % hubs.length];
      const x1 = sx * w, y1 = sy * h, x2 = ex * w, y2 = ey * h;
      const mx = (x1 + x2) * 0.5, my = Math.min(y1, y2) - (38 + this.bands[i * 2] * 75);
      const b = this.bands[i * 2];

      ctx.strokeStyle = `rgba(244, 63, 94, ${(0.18 + b * 0.68).toFixed(2)})`;
      ctx.lineWidth = 1.1 + b * 2.4;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(mx, my, x2, y2); ctx.stroke();

      const t = (this.time * (0.65 + b * 1.2) + i * 0.23) % 1;
      const omt = 1 - t;
      const px = omt * omt * x1 + 2 * omt * t * mx + t * t * x2;
      const py = omt * omt * y1 + 2 * omt * t * my + t * t * y2;
      ctx.fillStyle = '#fde047';
      ctx.beginPath(); ctx.arc(px, py, 2.5 + b * 3.5, 0, Math.PI * 2); ctx.fill();

      if (t > 0.85) {
        const rPulse = (t - 0.85) * 180;
        ctx.strokeStyle = `rgba(244, 63, 94, ${((1 - t) * 5.5).toFixed(2)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(x2, y2, rPulse, 0, Math.PI * 2); ctx.stroke();
      }
    }

    for (const [hx, hy] of hubs) {
      ctx.fillStyle = '#fb7185';
      ctx.beginPath(); ctx.arc(hx * w, hy * h, 4.5, 0, Math.PI * 2); ctx.fill();
    }
  }

  _drawHexDisasm(ctx, w, h) {
    this._drawNocFrame(
      ctx, w, h,
      'x86-64 KERNEL DISASSEMBLER // LIVE OPCODE ENTROPY',
      `RIP 0x${Math.floor(0x401000 + this.time * 128).toString(16).toUpperCase()} · ENTROPY ${(this.energy * 7.99).toFixed(2)} b/B`,
      '#22c55e'
    );
    const pad = 26, topY = 54, midSplit = h * 0.48;

    // Upper live scrolling Hex & Disassembly pane
    ctx.font = `600 10px ${MONO}`;
    const lineCount = Math.max(5, Math.floor((midSplit - topY - 12) / 18));
    const scrollTick = Math.floor(this.time * 6);
    for (let l = 0; l < lineCount; l++) {
      const y = topY + 14 + l * 18;
      const b = this.bands[(l * 3) % 32];
      const addr = (0x401000 + (scrollTick + l) * 16).toString(16).toUpperCase().padStart(8, '0');
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'left';
      ctx.fillText(`0x${addr}`, pad, y);

      let hexStr = '';
      for (let hb = 0; hb < 8; hb++) {
        const val = Math.floor((this.bands[(l + hb * 3) % 32] * 255 + scrollTick * 13 + hb * 37) % 256);
        hexStr += val.toString(16).toUpperCase().padStart(2, '0') + ' ';
      }
      ctx.fillStyle = b > 0.5 ? '#fde047' : '#4ade80';
      ctx.fillText(hexStr, pad + 88, y);

      ctx.fillStyle = l === 0 ? '#ffffff' : 'rgba(134, 239, 172, 0.78)';
      ctx.fillText(OPCODES[(scrollTick + l) % OPCODES.length], pad + 295, y);
    }

    // Lower 32-band segmented instruction-entropy analyzer
    const cols = 32, bw = (w - pad * 2) / cols, specH = h - midSplit - 34;
    for (let i = 0; i < cols; i++) {
      const b = this.bands[i], segs = Math.round(b * 14);
      for (let r = 0; r < 14; r++) {
        const sy = h - 24 - (r + 1) * (specH / 14);
        ctx.fillStyle = r < segs ? (r >= 11 ? '#fde047' : r >= 8 ? '#4ade80' : '#16a34a') : 'rgba(34, 197, 94, 0.07)';
        ctx.fillRect(pad + i * bw + 2, sy, Math.max(2, bw - 4), (specH / 14) - 2.5);
      }
    }
  }

  _drawTlsHandshake(ctx, w, h) {
    this._drawNocFrame(
      ctx, w, h,
      'TLS 1.3 ECDHE-X25519 // AES-256-GCM CIPHER PIPELINE',
      `KEY ROTATE · 0-RTT ACTIVE · ${(this.energy * 96).toFixed(1)} Gbps`,
      '#10b981'
    );
    const lx = w * 0.16, rx = w * 0.84, cy = h * 0.34;
    const orbR = 38 + this.bass * 16;

    // Rotating cryptographic PKI rings around Client & Server
    for (const [ox, col, lbl, sub] of [[lx, '#38bdf8', 'CLIENT', 'X25519'], [rx, '#10b981', 'SERVER', 'AES-GCM']]) {
      ctx.save();
      ctx.translate(ox, cy);
      ctx.rotate(this.time * (ox === lx ? 0.8 : -0.8));
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([12, 6]);
      ctx.beginPath(); ctx.arc(0, 0, orbR + 10, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      ctx.fillStyle = '#071121';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.arc(ox, cy, orbR, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.font = `800 11px ${MONO}`; ctx.fillStyle = col; ctx.textAlign = 'center';
      ctx.fillText(lbl, ox, cy - 2);
      ctx.font = `600 8.5px ${MONO}`; ctx.fillStyle = '#94a3b8';
      ctx.fillText(sub, ox, cy + 12);
    }

    const stages = ['ClientHello + KeyShare', 'ServerHello + ECDHE', 'EncryptedExtensions', 'CertificateVerify', 'Finished MAC', 'AppData Stream'];
    for (let m = 0; m < 6; m++) {
      const y = h * 0.15 + m * (h * 0.072);
      const b = this.bands[m * 5];
      const dir = m % 2 === 0 ? 1 : -1;
      const t = (this.time * (0.85 + this.energy * 1.6) + m * 0.22) % 1;
      const x0 = lx + orbR + 22, x1 = rx - orbR - 22;
      const px = dir > 0 ? x0 + (x1 - x0) * t : x1 - (x1 - x0) * t;

      ctx.strokeStyle = `rgba(56, 189, 248, ${(0.22 + b * 0.65).toFixed(2)})`;
      ctx.lineWidth = 1.6 + b * 2.4;
      ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
      ctx.fillStyle = dir > 0 ? '#fde047' : '#34d399';
      ctx.beginPath(); ctx.arc(px, y, 4 + b * 5, 0, Math.PI * 2); ctx.fill();
      ctx.font = `600 8.5px ${MONO}`;
      ctx.fillStyle = '#cbd5e1';
      ctx.textAlign = 'center';
      ctx.fillText(stages[m], w * 0.5, y - 6);
    }

    // Bottom 32-band encrypted payload throughput spectrum
    const pad = 34, bw = (w - pad * 2) / 32, baseY = h * 0.92;
    for (let i = 0; i < 32; i++) {
      const bh = this.bands[i] * (h * 0.26);
      ctx.fillStyle = i % 2 ? '#10b981' : '#38bdf8';
      ctx.fillRect(pad + i * bw + 2, baseY - bh, Math.max(2, bw - 4), bh);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(pad + i * bw + 2, baseY - this.peaks[i] * (h * 0.26) - 3, Math.max(2, bw - 4), 2);
    }
  }

  _drawDdosMitigation(ctx, w, h) {
    this._drawNocFrame(
      ctx, w, h,
      'ANYCAST L7 SCRUBBING SHIELD // VOLUMETRIC MITIGATION',
      `DROPPED ${(this.bass * 4.8).toFixed(2)} Tbps · ORIGIN CLEAN 99.99%`,
      '#10b981'
    );
    const barX = w * 0.50;

    // Shimmering vertical hexagonal energy barrier wall
    const shieldG = ctx.createLinearGradient(barX - 28, 0, barX + 28, 0);
    shieldG.addColorStop(0, 'rgba(16, 185, 129, 0)');
    shieldG.addColorStop(0.5, `rgba(16, 185, 129, ${(0.24 + this.bass * 0.45).toFixed(2)})`);
    shieldG.addColorStop(1, 'rgba(16, 185, 129, 0)');
    ctx.fillStyle = shieldG;
    ctx.fillRect(barX - 28, 48, 56, h - 64);

    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(barX, 52); ctx.lineTo(barX, h - 22); ctx.stroke();

    // Incoming red flood vectors crashing & deflecting vs clean filtered green egress
    for (let i = 0; i < 28; i++) {
      const y = 64 + (i / 27) * (h - 98);
      const b = this.bands[i % 32];
      const waveY = y + Math.sin(this.time * 4.2 + i * 0.7) * (8 + b * 20);

      // Red DDoS botnet flood stream hitting left face of shield
      ctx.strokeStyle = `rgba(239, 68, 68, ${(0.35 + b * 0.65).toFixed(2)})`;
      ctx.lineWidth = 1.6 + b * 3.8;
      ctx.beginPath(); ctx.moveTo(24, y); ctx.lineTo(barX - 6, waveY); ctx.stroke();

      // Deflection impact spark on shield face
      if (b > 0.25) {
        ctx.fillStyle = '#fde047';
        ctx.beginPath(); ctx.arc(barX - 4, waveY, 2 + b * 4.5, 0, Math.PI * 2); ctx.fill();
      }

      // Clean scrubbed emerald traffic flowing safely to origin servers on right
      const cleanLen = (w * 0.42) * (0.18 + b * 0.82);
      ctx.strokeStyle = `rgba(34, 197, 94, ${(0.4 + b * 0.6).toFixed(2)})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(barX + 10, y); ctx.lineTo(barX + 10 + cleanLen, y); ctx.stroke();
      const pktX = barX + 10 + ((this.time * 240 + i * 31) % Math.max(24, cleanLen));
      ctx.fillStyle = '#86efac';
      ctx.beginPath(); ctx.arc(pktX, y, 2.5, 0, Math.PI * 2); ctx.fill();
    }
  }
}
