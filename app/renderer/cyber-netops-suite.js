import { extractLogBands } from './dynamics-tuner.js';

const MONO = '"JetBrains Mono", "SF Mono", ui-monospace, monospace';
const SANS = '"Inter", system-ui, -apple-system, sans-serif';

const PROTO_SPECS = [
  { tag: 'TLS 1.3', port: '443', col: '#22d3ee', grp: 'ENC' },
  { tag: 'QUIC',    port: '443', col: '#38bdf8', grp: 'UDP' },
  { tag: 'HTTP/3',  port: '443', col: '#0ea5e9', grp: 'WEB' },
  { tag: 'DNSSEC',  port: '53',  col: '#34d399', grp: 'RES' },
  { tag: 'BGP-4',   port: '179', col: '#a855f7', grp: 'RTE' },
  { tag: 'gRPC',    port: '5005',col: '#2dd4bf', grp: 'RPC' },
  { tag: 'SSH-2',   port: '22',  col: '#f59e0b', grp: 'ADM' },
  { tag: 'NTPv4',   port: '123', col: '#60a5fa', grp: 'CLK' },
  { tag: 'WireGrd', port: '5182',col: '#10b981', grp: 'VPN' },
  { tag: 'MQTT-S',  port: '8883',col: '#818cf8', grp: 'IOT' },
  { tag: 'WSS',     port: '443', col: '#22d3ee', grp: 'STR' },
  { tag: 'RTP/SRT', port: '9000',col: '#f472b6', grp: 'AV'  },
  { tag: 'SMBv3',   port: '445', col: '#fb923c', grp: 'FS'  },
  { tag: 'DoH',     port: '443', col: '#38bdf8', grp: 'RES' },
  { tag: 'ICMPv6',  port: '58',  col: '#c084fc', grp: 'CTL' },
  { tag: 'IPsec',   port: '500', col: '#34d399', grp: 'VPN' },
];

const ASN_NODES = [
  { asn: 'AS174',   org: 'COGENT',     pop: 'IAD', tier: 1 },
  { asn: 'AS3356',  org: 'LUMEN',      pop: 'DFW', tier: 1 },
  { asn: 'AS13335', org: 'CLOUDFLARE', pop: 'SJC', tier: 1 },
  { asn: 'AS15169', org: 'GOOGLE',     pop: 'FRA', tier: 1 },
  { asn: 'AS2914',  org: 'NTT-GIN',    pop: 'NRT', tier: 1 },
  { asn: 'AS6939',  org: 'HURRICANE',  pop: 'AMS', tier: 1 },
  { asn: 'AS3257',  org: 'GTT-NET',    pop: 'LHR', tier: 1 },
  { asn: 'AS1299',  org: 'ARELION',    pop: 'ARN', tier: 1 },
  { asn: 'AS701',   org: 'VERIZON',    pop: 'EWR', tier: 1 },
  { asn: 'AS16509', org: 'AWS-EDGE',   pop: 'SIN', tier: 1 },
  { asn: 'AS8075',  org: 'MSFT-WAN',   pop: 'SYD', tier: 1 },
  { asn: 'AS6453',  org: 'TATA-COMM',  pop: 'BOM', tier: 1 },
];

// High-resolution equirectangular world landmass coastlines (lon -180..180, lat -65..82)
const WORLD_COASTS = [
  // North & Central America
  [[-166,65],[-162,70],[-150,70],[-136,69],[-126,70],[-112,68],[-96,69],[-84,65],[-78,62],[-80,52],[-66,60],[-56,52],[-60,46],[-67,45],[-70,42],[-75,38],[-76,35],[-81,31],[-80,25],[-83,29],[-90,29],[-97,26],[-97,20],[-90,21],[-87,18],[-84,11],[-79,9],[-84,9],[-92,15],[-105,20],[-110,24],[-114,31],[-118,34],[-122,38],[-124,42],[-124,48],[-130,54],[-138,59],[-150,60],[-158,56],[-164,60]],
  // Greenland
  [[-44,60],[-34,66],[-22,71],[-18,78],[-28,82],[-46,82],[-60,78],[-56,70],[-51,64]],
  // South America
  [[-79,9],[-74,11],[-68,11],[-61,9],[-52,5],[-48,0],[-40,-3],[-35,-6],[-38,-14],[-41,-22],[-48,-26],[-53,-33],[-58,-38],[-65,-43],[-68,-52],[-72,-55],[-75,-48],[-73,-38],[-71,-30],[-70,-18],[-77,-12],[-81,-5],[-79,2]],
  // UK & Ireland
  [[-6,50],[-1,51],[1,53],[-2,56],[-5,58],[-6,55],[-4,52]],
  // Continental Europe & Scandinavia
  [[-9,37],[-9,43],[-2,43],[-4,48],[2,51],[6,53],[9,55],[10,57],[5,60],[6,63],[12,67],[19,70],[28,71],[32,69],[28,65],[21,63],[21,60],[28,60],[24,57],[19,54],[14,54],[19,50],[24,48],[29,46],[28,41],[24,38],[20,39],[18,42],[14,45],[12,44],[16,40],[14,38],[10,43],[5,43],[1,41],[-4,36]],
  // Africa
  [[-17,15],[-13,28],[-6,35],[3,37],[11,37],[11,33],[16,32],[25,31],[32,31],[35,24],[40,16],[43,12],[51,12],[48,4],[41,-2],[40,-11],[35,-20],[32,-28],[26,-34],[18,-34],[14,-22],[12,-10],[9,0],[9,4],[2,6],[-8,5],[-15,11]],
  // Madagascar
  [[44,-25],[47,-25],[50,-15],[48,-12],[44,-18]],
  // Arabia, Middle East, India & Eurasia
  [[32,31],[36,37],[28,41],[37,45],[41,47],[48,46],[52,54],[60,64],[68,71],[82,73],[102,77],[120,73],[138,71],[158,70],[176,66],[172,62],[162,60],[158,52],[142,54],[140,46],[132,42],[128,36],[122,38],[120,34],[122,28],[116,22],[109,20],[109,12],[104,10],[102,13],[100,6],[103,1],[98,8],[96,16],[90,22],[85,20],[80,12],[77,8],[73,16],[68,23],[62,25],[56,26],[59,22],[52,16],[44,13],[40,20],[35,28]],
  // Japan Archipelago
  [[130,31],[134,34],[139,35],[141,38],[141,41],[144,44],[140,43],[137,37],[132,34]],
  // Maritime SE Asia (Sumatra, Java, Borneo, Philippines)
  [[95,5],[100,1],[105,-5],[103,-6],[97,1]],
  [[106,-6],[114,-8],[114,-7],[106,-5]],
  [[109,1],[114,4],[118,6],[118,0],[115,-3],[110,-2]],
  [[120,18],[123,14],[126,8],[123,6],[120,12]],
  // Australia
  [[114,-22],[122,-18],[130,-12],[136,-12],[136,-16],[142,-11],[146,-18],[153,-26],[151,-34],[147,-38],[140,-38],[136,-34],[129,-32],[121,-34],[115,-34],[113,-27]],
  // New Zealand
  [[167,-46],[172,-43],[175,-41],[178,-37],[174,-35],[172,-40],[168,-44]],
];

const SOC_HUBS = [
  { name: 'IAD-VA', lon: -77, lat: 39, region: 'US-EAST' },
  { name: 'SJC-CA', lon: -122, lat: 37, region: 'US-WEST' },
  { name: 'GRU-BR', lon: -46, lat: -23, region: 'SA-EAST' },
  { name: 'LHR-UK', lon: 0, lat: 51, region: 'EU-WEST' },
  { name: 'FRA-DE', lon: 9, lat: 50, region: 'EU-CENT' },
  { name: 'JNB-ZA', lon: 28, lat: -26, region: 'AF-SOUTH' },
  { name: 'DXB-AE', lon: 55, lat: 25, region: 'ME-CENT' },
  { name: 'BOM-IN', lon: 73, lat: 19, region: 'AP-SOUTH' },
  { name: 'SIN-SG', lon: 104, lat: 1, region: 'AP-SE' },
  { name: 'NRT-JP', lon: 140, lat: 36, region: 'AP-NE' },
  { name: 'SYD-AU', lon: 151, lat: -34, region: 'OC-EAST' },
];

const THREAT_SIGS = [
  'CVE-2026-1094 SYN-FLOOD',
  'TLS-DOWNGRADE PROBE',
  'BGP ROUTE HIJACK /24',
  'DNS AMP 53/UDP BURST',
  'HTTP/2 RAPID-RESET',
  'SSH BRUTE-CRED SWEEP',
  'QUIC ZERO-RTT REPLAY',
  'L7 API CRED-STUFFING',
];

const KERNEL_ASM = [
  { mnem: 'MOV',       ops: 'RAX, QWORD PTR [RDI+0x18]',     cmt: '; fetch ring-buf head' },
  { mnem: 'VFMADD231', ops: 'YMM2, YMM0, YMM1',              cmt: '; avx2 spectral dot' },
  { mnem: 'AESENC',    ops: 'XMM4, XMM5',                    cmt: '; gcm round key mix' },
  { mnem: 'SHA256MSG', ops: 'XMM1, XMM2',                    cmt: '; hmac-sha256 block' },
  { mnem: 'XORPS',     ops: 'XMM0, XMM3',                    cmt: '; mask entropy lane' },
  { mnem: 'CMP',       ops: 'RBX, 0x00007FFF',               cmt: '; check mtu ceiling' },
  { mnem: 'JAE',       ops: '0x00401E40 <drop_frame>',       cmt: '; branch mitigation' },
  { mnem: 'LOCK XADD', ops: 'DWORD PTR [RSI+0x04], ECX',     cmt: '; atomic pkt counter' },
  { mnem: 'PREFETCHT0',ops: '[R8+RDX*8+0x40]',               cmt: '; warm l1d cacheline' },
  { mnem: 'SYSCALL',   ops: 'SYS_SENDMMSG // NET_TX',        cmt: '; flush zero-copy tx' },
];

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
    this.entropyGrid = new Float32Array(64);
    this.sparkParticles = Array.from({ length: 48 }, (_, i) => ({
      phase: (i * 0.173) % 1,
      lane: i % 24,
      vy: (((i * 67) % 100) / 100 - 0.5) * 90,
      vx: 35 + ((i * 43) % 85),
      size: 1.2 + (i % 3) * 0.85,
    }));
    this.sboxVals = new Float32Array(16);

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

    for (let i = 0; i < 64; i++) {
      const target = this.bands[i % 32] * 0.72 + Math.abs(Math.sin(this.time * 2.2 + i * 0.61)) * (0.14 + this.high * 0.25);
      this.entropyGrid[i] += (target - this.entropyGrid[i]) * Math.min(1, dt * 14);
    }
    for (let i = 0; i < 16; i++) {
      const target = this.bands[(i * 2) % 32];
      this.sboxVals[i] += (target - this.sboxVals[i]) * Math.min(1, dt * 18);
    }
  }

  _drawPanel(ctx, x, y, pw, ph, accent = '#22d3ee', title = '', rightLbl = '') {
    ctx.save();
    // Recessed brushed carbon-glass telemetry module
    const bg = ctx.createLinearGradient(x, y, x, y + ph);
    bg.addColorStop(0, 'rgba(11, 20, 36, 0.92)');
    bg.addColorStop(0.5, 'rgba(7, 13, 25, 0.94)');
    bg.addColorStop(1, 'rgba(4, 8, 16, 0.96)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(x, y, pw, ph, 8);
    ctx.fill();

    // Machined rim highlight & subtle accent border
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Top inner specular highlight
    const spec = ctx.createLinearGradient(x + 8, y, x + pw - 8, y);
    spec.addColorStop(0, 'rgba(255,255,255,0)');
    spec.addColorStop(0.5, 'rgba(255,255,255,0.14)');
    spec.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = spec;
    ctx.fillRect(x + 8, y + 0.5, pw - 16, 1);

    // Corner precision bracket ticks
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 1.4;
    const cl = 8;
    ctx.beginPath();
    ctx.moveTo(x + 1, y + cl); ctx.lineTo(x + 1, y + 1); ctx.lineTo(x + cl, y + 1);
    ctx.moveTo(x + pw - cl, y + 1); ctx.lineTo(x + pw - 1, y + 1); ctx.lineTo(x + pw - 1, y + cl);
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (title) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.fillRect(x + 1, y + 1, pw - 2, 24);
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(x + 12, y + 13, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `700 9.5px ${MONO}`;
      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = 'left';
      ctx.fillText(title, x + 22, y + 16);
      if (rightLbl) {
        ctx.fillStyle = '#94a3b8';
        ctx.textAlign = 'right';
        ctx.fillText(rightLbl, x + pw - 12, y + 16);
      }
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.beginPath();
      ctx.moveTo(x + 1, y + 25);
      ctx.lineTo(x + pw - 1, y + 25);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawNocFrame(ctx, w, h, title, rightText, accent = '#22d3ee') {
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.35, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    bg.addColorStop(0, '#0c1629');
    bg.addColorStop(0.55, '#060c18');
    bg.addColorStop(1, '#02040a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Architectural micro-dot & hairline tactical matrix
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.038)';
    ctx.lineWidth = 1;
    const step = 44;
    for (let gx = step; gx < w; gx += step) {
      ctx.beginPath(); ctx.moveTo(gx, 38); ctx.lineTo(gx, h); ctx.stroke();
    }
    for (let gy = 38 + step; gy < h; gy += step) {
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
    }

    // Top anodized command strip
    const topG = ctx.createLinearGradient(0, 0, 0, 38);
    topG.addColorStop(0, '#0f1b30');
    topG.addColorStop(1, '#070e1c');
    ctx.fillStyle = topG;
    ctx.fillRect(0, 0, w, 38);

    const lineG = ctx.createLinearGradient(0, 0, w, 0);
    lineG.addColorStop(0, accent);
    lineG.addColorStop(0.5, 'rgba(148, 163, 184, 0.35)');
    lineG.addColorStop(1, accent);
    ctx.fillStyle = lineG;
    ctx.fillRect(0, 37, w, 1.5);

    // Pulsing optical status LED
    const ledR = 4;
    const ledG = ctx.createRadialGradient(20, 19, 1, 20, 19, 10);
    ledG.addColorStop(0, '#ffffff');
    ledG.addColorStop(0.35, accent);
    ledG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = ledG;
    ctx.beginPath(); ctx.arc(20, 19, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.arc(20, 19, ledR * 0.75, 0, Math.PI * 2); ctx.fill();

    ctx.font = `700 10.5px ${MONO}`;
    ctx.fillStyle = '#f1f5f9';
    ctx.textAlign = 'left';
    ctx.fillText(title, 34, 23);

    ctx.font = `600 10px ${MONO}`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'right';
    ctx.fillText(rightText, w - 20, 23);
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

  // 1. DEEP PACKET INSPECTION OPTICAL MATRIX RACK
  _drawPacketMatrix(ctx, w, h) {
    const gbps = (14.2 + this.energy * 118.4).toFixed(1);
    const mpps = (9.6 + this.energy * 86.2).toFixed(1);
    this._drawNocFrame(
      ctx, w, h,
      'DPI PACKET MATRIX // 100GbE OPTICAL FLOW ANALYZER',
      `${gbps} Gbps · ${mpps} Mpps · JITTER ${(0.18 + this.high * 0.92).toFixed(2)} ms`,
      '#22d3ee'
    );

    const pad = 18;
    const topY = 50;
    const sideW = Math.min(280, Math.max(210, w * 0.22));
    const showSide = w >= 860;
    const mainW = showSide ? w - pad * 3 - sideW : w - pad * 2;
    const mainH = h - topY - pad;

    this._drawPanel(ctx, pad, topY, mainW, mainH, '#22d3ee', 'L4–L7 PROTOCOL SPECTRUM MATRIX', '16 CLASSIFIERS · ZERO-LOSS TAP');

    // Matrix interior bounds
    const mx = pad + 18;
    const my = topY + 38;
    const mw = mainW - 36;
    const mh = mainH - 122;
    const cols = 16;
    const rows = 18;
    const cw = mw / cols;
    const ch = mh / rows;

    // Background optical glass reflection on matrix bay
    const glass = ctx.createLinearGradient(mx, my, mx + mw * 0.45, my + mh);
    glass.addColorStop(0, 'rgba(56, 189, 248, 0.05)');
    glass.addColorStop(0.45, 'rgba(255, 255, 255, 0.015)');
    glass.addColorStop(1, 'rgba(0, 0, 0, 0.25)');
    ctx.fillStyle = glass;
    ctx.beginPath(); ctx.roundRect(mx - 6, my - 6, mw + 12, mh + 12, 6); ctx.fill();

    for (let i = 0; i < cols; i++) {
      const spec = PROTO_SPECS[i];
      const val = this.bands[i * 2];
      const pk = this.peaks[i * 2];
      const litRows = Math.round(val * rows);
      const pkRow = Math.min(rows - 1, Math.round(pk * rows));
      const bx = mx + i * cw;
      const cellW = Math.max(6, cw - 6);

      // Subtle vertical optical column backlight glow when hot
      if (val > 0.28) {
        const colGlow = ctx.createLinearGradient(0, my + mh - val * mh, 0, my + mh);
        colGlow.addColorStop(0, `${spec.col}26`);
        colGlow.addColorStop(1, `${spec.col}05`);
        ctx.fillStyle = colGlow;
        ctx.fillRect(bx + 2, my + mh - val * mh, cellW + 2, val * mh);
      }

      for (let r = 0; r < rows; r++) {
        const y = my + (rows - 1 - r) * ch;
        const cellH = Math.max(3, ch - 3.5);
        const on = r < litRows;
        const isPk = r === pkRow && pk > 0.04;

        if (isPk) {
          ctx.shadowColor = '#ffffff';
          ctx.shadowBlur = 8;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath(); ctx.roundRect(bx + 3, y + 1.5, cellW, cellH, 2); ctx.fill();
          ctx.shadowBlur = 0;
        } else if (on) {
          const ledCol = r >= rows - 2 ? '#f43f5e' : r >= rows - 5 ? '#facc15' : spec.col;
          const cg = ctx.createLinearGradient(bx + 3, y + 1.5, bx + 3, y + 1.5 + cellH);
          cg.addColorStop(0, '#ffffff');
          cg.addColorStop(0.22, ledCol);
          cg.addColorStop(1, `${ledCol}99`);
          ctx.fillStyle = cg;
          ctx.beginPath(); ctx.roundRect(bx + 3, y + 1.5, cellW, cellH, 2); ctx.fill();
        } else {
          ctx.fillStyle = 'rgba(30, 41, 59, 0.55)';
          ctx.beginPath(); ctx.roundRect(bx + 3, y + 1.5, cellW, cellH, 2); ctx.fill();
          ctx.fillStyle = 'rgba(148, 163, 184, 0.08)';
          ctx.fillRect(bx + 4, y + 2, cellW - 2, 1);
        }
      }

      // Protocol tag + port badge below column
      ctx.font = `700 8.5px ${MONO}`;
      ctx.fillStyle = val > 0.42 ? '#f8fafc' : '#94a3b8';
      ctx.textAlign = 'center';
      ctx.fillText(spec.tag, bx + cw * 0.5, my + mh + 18);
      ctx.font = `600 7.5px ${MONO}`;
      ctx.fillStyle = val > 0.42 ? spec.col : '#475569';
      ctx.fillText(`:${spec.port}`, bx + cw * 0.5, my + mh + 30);
    }

    // Bottom real-time throughput waveform strip inside main panel
    const stripY = my + mh + 42;
    const stripH = Math.max(30, topY + mainH - stripY - 12);
    ctx.fillStyle = 'rgba(3, 8, 18, 0.85)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(mx - 4, stripY, mw + 8, stripH, 5); ctx.fill(); ctx.stroke();

    if (this.showEqLine !== false) {
      const areaG = ctx.createLinearGradient(0, stripY, 0, stripY + stripH);
      areaG.addColorStop(0, 'rgba(34, 211, 238, 0.36)');
      areaG.addColorStop(1, 'rgba(34, 211, 238, 0.02)');
      ctx.beginPath();
      ctx.moveTo(mx, stripY + stripH - 2);
      for (let i = 0; i < 128; i++) {
        const idx = (this.flowHead + i + 1) % 128;
        const fx = mx + (i / 127) * mw;
        const fy = stripY + stripH - 4 - this.flowBuf[idx] * (stripH - 10);
        ctx.lineTo(fx, fy);
      }
      ctx.lineTo(mx + mw, stripY + stripH - 2);
      ctx.closePath();
      ctx.fillStyle = areaG;
      ctx.fill();

      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let i = 0; i < 128; i++) {
        const idx = (this.flowHead + i + 1) % 128;
        const fx = mx + (i / 127) * mw;
        const fy = stripY + stripH - 4 - this.flowBuf[idx] * (stripH - 10);
        if (i === 0) ctx.moveTo(fx, fy); else ctx.lineTo(fx, fy);
      }
      ctx.stroke();
    }
    ctx.font = `700 8px ${MONO}`;
    ctx.fillStyle = '#7dd3fc';
    ctx.textAlign = 'left';
    ctx.fillText('AGGREGATE WIRE THROUGHPUT (LINE RATE 100G)', mx + 8, stripY + 12);

    // Right-hand side telemetry rack (MTU distribution + live packet stream)
    if (showSide) {
      const sx = pad * 2 + mainW;
      const topCardH = mainH * 0.44;
      this._drawPanel(ctx, sx, topY, sideW, topCardH, '#38bdf8', 'PACKET SIZE HISTOGRAM', 'BYTES');

      const buckets = ['64B', '128B', '256B', '512B', '1024B', '1500B', 'JUMBO'];
      const bY0 = topY + 38;
      const rowStep = (topCardH - 50) / buckets.length;
      for (let b = 0; b < buckets.length; b++) {
        const v = this.bands[(b * 4 + 1) % 32];
        const ry = bY0 + b * rowStep;
        ctx.font = `700 8.5px ${MONO}`;
        ctx.fillStyle = '#94a3b8';
        ctx.textAlign = 'left';
        ctx.fillText(buckets[b], sx + 12, ry + 11);

        const barX = sx + 62;
        const barW = sideW - 110;
        ctx.fillStyle = 'rgba(30, 41, 59, 0.72)';
        ctx.beginPath(); ctx.roundRect(barX, ry + 3, barW, 10, 3); ctx.fill();
        const bg2 = ctx.createLinearGradient(barX, 0, barX + barW, 0);
        bg2.addColorStop(0, '#0284c7');
        bg2.addColorStop(1, '#22d3ee');
        ctx.fillStyle = bg2;
        ctx.beginPath(); ctx.roundRect(barX, ry + 3, Math.max(4, barW * v), 10, 3); ctx.fill();

        ctx.fillStyle = '#e2e8f0';
        ctx.textAlign = 'right';
        ctx.fillText(`${Math.round(v * 100)}%`, sx + sideW - 12, ry + 11);
      }

      const botY = topY + topCardH + 12;
      const botH = mainH - topCardH - 12;
      this._drawPanel(ctx, sx, botY, sideW, botH, '#a855f7', 'LIVE FLOW INSPECTOR', 'BPF');
      const tick = Math.floor(this.time * 5.5);
      const maxRows = Math.max(4, Math.floor((botH - 38) / 22));
      for (let r = 0; r < maxRows; r++) {
        const idx = (tick + r) % PROTO_SPECS.length;
        const sp = PROTO_SPECS[idx];
        const amp = this.bands[(idx * 2) % 32];
        const ry = botY + 42 + r * 22;
        ctx.fillStyle = sp.col;
        ctx.fillRect(sx + 12, ry - 8, 3, 12);
        ctx.font = `700 8.5px ${MONO}`;
        ctx.fillStyle = '#e2e8f0';
        ctx.textAlign = 'left';
        ctx.fillText(`${sp.tag.padEnd(7)} 10.${(tick + r * 7) % 240}.${(r * 31) % 250}.${(idx * 17) % 254}`, sx + 22, ry);
        ctx.fillStyle = amp > 0.45 ? '#fde047' : '#64748b';
        ctx.textAlign = 'right';
        ctx.fillText(`${Math.round(64 + amp * 1436)}B`, sx + sideW - 12, ry);
      }
    }
  }

  // 2. BGP-4 GLOBAL AUTONOMOUS SYSTEM PEERING MESH (3D Orbital Ring + Routing Table)
  _drawBgpTopology(ctx, w, h) {
    this._drawNocFrame(
      ctx, w, h,
      'BGP-4 GLOBAL AUTONOMOUS SYSTEM PEERING FABRIC',
      `IPv4 952,418 · IPv6 218,904 · CONVERGENCE ${(9 + this.mid * 28).toFixed(1)} ms`,
      '#38bdf8'
    );

    const pad = 18;
    const topY = 50;
    const showSide = w >= 920;
    const sideW = showSide ? Math.min(290, w * 0.24) : 0;
    const mainW = showSide ? w - pad * 3 - sideW : w - pad * 2;
    const mainH = h - topY - pad;

    this._drawPanel(ctx, pad, topY, mainW, mainH, '#38bdf8', 'TIER-1 INTER-DOMAIN PEERING TOPOLOGY', 'DE-CIX / EQUINIX IXP');

    const cx = pad + mainW * 0.5;
    const cy = topY + mainH * 0.53;
    const rx = Math.min(mainW * 0.40, mainH * 0.46 * 1.24);
    const ry = Math.min(mainH * 0.39, rx * 0.76);

    // Subtle 3D glowing optical globe wireframe beneath the peering mesh
    const globeR = Math.min(rx, ry) * 0.72;
    const gHalo = ctx.createRadialGradient(cx, cy, globeR * 0.15, cx, cy, globeR * 1.45);
    gHalo.addColorStop(0, 'rgba(56, 189, 248, 0.14)');
    gHalo.addColorStop(0.55, 'rgba(14, 165, 233, 0.05)');
    gHalo.addColorStop(1, 'rgba(14, 165, 233, 0)');
    ctx.fillStyle = gHalo;
    ctx.beginPath(); ctx.arc(cx, cy, globeR * 1.45, 0, Math.PI * 2); ctx.fill();

    // Concentric optical backbone rings & meridian arcs
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.lineWidth = 1;
    for (const f of [0.38, 0.68, 1.0]) {
      ctx.beginPath(); ctx.ellipse(cx, cy, rx * f, ry * f, 0, 0, Math.PI * 2); ctx.stroke();
    }
    for (let m = 0; m < 6; m++) {
      const a = (m / 6) * Math.PI + this.time * 0.06;
      ctx.beginPath();
      ctx.ellipse(cx, cy, globeR * Math.abs(Math.cos(a)), globeR, 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
      ctx.stroke();
    }

    const nodes = ASN_NODES.length;
    const pos = [];
    for (let i = 0; i < nodes; i++) {
      const a = (i / nodes) * Math.PI * 2 - Math.PI * 0.5 + Math.sin(this.time * 0.14) * 0.04;
      pos.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, a]);
    }

    // Sub-sea & terrestrial curved fiber peering links with comet-tail BGP UPDATE packets
    for (let i = 0; i < nodes; i++) {
      const [x1, y1] = pos[i];
      const [x2, y2] = pos[(i + 5) % nodes];
      const [x3, y3] = pos[(i + 2) % nodes];
      const b = this.bands[(i * 2) % 32];

      // Primary trans-IXP fiber arc
      ctx.strokeStyle = `rgba(56, 189, 248, ${(0.12 + b * 0.62).toFixed(2)})`;
      ctx.lineWidth = 1.0 + b * 2.5;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(cx, cy, x2, y2); ctx.stroke();

      // Secondary regional peer ring chord
      ctx.strokeStyle = `rgba(168, 85, 247, ${(0.10 + b * 0.34).toFixed(2)})`;
      ctx.lineWidth = 0.9 + b * 1.1;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x3, y3); ctx.stroke();

      // Glowing BGP UPDATE packet with multi-step comet tail
      const tHead = (this.time * (0.48 + b * 1.15) + i * 0.17) % 1;
      for (let s = 4; s >= 0; s--) {
        const t = Math.max(0, tHead - s * 0.022);
        const omt = 1 - t;
        const px = omt * omt * x1 + 2 * omt * t * cx + t * t * x2;
        const py = omt * omt * y1 + 2 * omt * t * cy + t * t * y2;
        ctx.fillStyle = s === 0 ? '#fef08a' : `rgba(56, 189, 248, ${(0.55 - s * 0.11).toFixed(2)})`;
        ctx.beginPath(); ctx.arc(px, py, (s === 0 ? 3.2 : 2.1 - s * 0.25) + b * 2.6, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Core IXP Route-Server Optical Switch Hub
    const coreR = 32 + this.bass * 12;
    const coreGlow = ctx.createRadialGradient(cx, cy, 4, cx, cy, coreR * 2.1);
    coreGlow.addColorStop(0, 'rgba(224, 242, 254, 0.92)');
    coreGlow.addColorStop(0.32, 'rgba(56, 189, 248, 0.45)');
    coreGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = coreGlow;
    ctx.beginPath(); ctx.arc(cx, cy, coreR * 2.1, 0, Math.PI * 2); ctx.fill();

    // Rotating outer telemetry ring around IXP core
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.time * 0.45);
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([8, 6]);
    ctx.beginPath(); ctx.arc(0, 0, coreR + 8, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    const hubGrad = ctx.createRadialGradient(cx - 8, cy - 8, 2, cx, cy, coreR);
    hubGrad.addColorStop(0, '#1e3a5f');
    hubGrad.addColorStop(1, '#07101f');
    ctx.fillStyle = hubGrad;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, coreR, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    ctx.font = `800 9.5px ${MONO}`;
    ctx.fillStyle = '#e0f2fe';
    ctx.textAlign = 'center';
    ctx.fillText('IXP-RS1', cx, cy - 1);
    ctx.font = `600 7.5px ${MONO}`;
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText(`${(this.energy * 18.4).toFixed(1)} Tbps`, cx, cy + 11);

    // Beveled Glass Router Medallions for each Tier-1 AS
    for (let i = 0; i < nodes; i++) {
      const [nx, ny, ang] = pos[i];
      const info = ASN_NODES[i];
      const b = this.bands[(i * 2) % 32];
      const nr = 11 + b * 5;

      // Radial load arc around node
      ctx.strokeStyle = b > 0.48 ? '#fde047' : '#38bdf8';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(nx, ny, nr + 4, -Math.PI * 0.5, -Math.PI * 0.5 + b * Math.PI * 2);
      ctx.stroke();

      const ng = ctx.createRadialGradient(nx - 3, ny - 3, 1, nx, ny, nr);
      ng.addColorStop(0, '#1e293b');
      ng.addColorStop(1, '#070f1e');
      ctx.fillStyle = ng;
      ctx.strokeStyle = b > 0.42 ? '#38bdf8' : '#475569';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(nx, ny, nr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      ctx.fillStyle = b > 0.5 ? '#fde047' : '#38bdf8';
      ctx.beginPath(); ctx.arc(nx, ny, 3.2 + b * 1.8, 0, Math.PI * 2); ctx.fill();

      // Outward radial label placement so ZERO labels collide with links or nodes
      const lx = nx + Math.cos(ang) * (nr + 24);
      const ly = ny + Math.sin(ang) * (nr + 20);
      ctx.font = `700 8.5px ${MONO}`;
      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = Math.cos(ang) > 0.25 ? 'left' : Math.cos(ang) < -0.25 ? 'right' : 'center';
      ctx.fillText(`${info.asn} · ${info.pop}`, lx, ly);
      ctx.font = `600 7.5px ${MONO}`;
      ctx.fillStyle = '#64748b';
      ctx.fillText(info.org, lx, ly + 10);
    }

    // Right-hand Live BGP RIB & AS-PATH Table
    if (showSide) {
      const sx = pad * 2 + mainW;
      this._drawPanel(ctx, sx, topY, sideW, mainH, '#a855f7', 'LIVE BGP-4 RIB UPDATES', 'RPKI VALID');
      const tick = Math.floor(this.time * 2.8);
      const rows = Math.max(8, Math.floor((mainH - 46) / 36));
      for (let r = 0; r < rows; r++) {
        const idx = (tick + r) % ASN_NODES.length;
        const n1 = ASN_NODES[idx];
        const n2 = ASN_NODES[(idx + 4) % ASN_NODES.length];
        const b = this.bands[(idx * 2) % 32];
        const ry = topY + 38 + r * 36;
        if (ry + 28 > topY + mainH) break;

        ctx.fillStyle = r === 0 ? 'rgba(56, 189, 248, 0.12)' : 'rgba(15, 23, 42, 0.45)';
        ctx.beginPath(); ctx.roundRect(sx + 10, ry, sideW - 20, 30, 4); ctx.fill();

        const isWithdraw = (tick + r) % 7 === 0;
        ctx.font = `700 8px ${MONO}`;
        ctx.fillStyle = isWithdraw ? '#fb7185' : '#34d399';
        ctx.textAlign = 'left';
        ctx.fillText(isWithdraw ? 'WDR' : 'ANN', sx + 16, ry + 12);

        ctx.fillStyle = '#e2e8f0';
        ctx.fillText(`${104 + (idx * 11) % 110}.${(tick * 3 + r * 19) % 254}.${(r * 41) % 240}.0/24`, sx + 44, ry + 12);

        ctx.fillStyle = '#7dd3fc';
        ctx.font = `600 7.5px ${MONO}`;
        ctx.fillText(`PATH: ${n1.asn} → ${n2.asn} · MED ${Math.round(10 + b * 90)}`, sx + 16, ry + 24);
      }
    }
  }

  // 3. SOC GLOBAL IDS THREATMAP (Accurate World Coastlines + Ballistic Plasma Arcs + Intel Feed)
  _drawIdsThreatmap(ctx, w, h) {
    const blocked = Math.round(2840 + this.energy * 14800);
    const defcon = this.bass > 0.62 ? '2' : this.bass > 0.32 ? '3' : '4';
    this._drawNocFrame(
      ctx, w, h,
      'SOC GLOBAL IDS // REAL-TIME CYBER THREAT COMMAND',
      `BLOCKED ${blocked.toLocaleString()}/s · DEFCON ${defcon} · ZERO-DAY GUARD ON`,
      '#f43f5e'
    );

    const pad = 16;
    const topY = 48;
    const showFeed = w >= 980;
    const feedW = showFeed ? Math.min(280, w * 0.23) : 0;
    const mapX = pad;
    const mapY = topY;
    const mapW = showFeed ? w - pad * 3 - feedW : w - pad * 2;
    const mapH = h - topY - pad;

    this._drawPanel(ctx, mapX, mapY, mapW, mapH, '#f43f5e', 'GLOBAL SENSOR TELEMETRY PROJECTION', 'WGS-84 · 11 EDGE POPS');

    const innerX = mapX + 14;
    const innerY = mapY + 34;
    const innerW = mapW - 28;
    const innerH = mapH - 48;

    const project = (lon, lat) => [
      innerX + ((lon + 180) / 360) * innerW,
      innerY + ((84 - lat) / 146) * innerH,
    ];

    // Tactical lat/lon graticule + Tropic & Equator hairlines
    ctx.save();
    ctx.beginPath(); ctx.rect(innerX, innerY, innerW, innerH); ctx.clip();

    ctx.strokeStyle = 'rgba(244, 63, 94, 0.08)';
    ctx.lineWidth = 1;
    for (let lon = -150; lon <= 150; lon += 30) {
      const [gx] = project(lon, 0);
      ctx.beginPath(); ctx.moveTo(gx, innerY); ctx.lineTo(gx, innerY + innerH); ctx.stroke();
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      const [, gy] = project(0, lat);
      ctx.strokeStyle = lat === 0 ? 'rgba(244, 63, 94, 0.16)' : 'rgba(244, 63, 94, 0.08)';
      ctx.beginPath(); ctx.moveTo(innerX, gy); ctx.lineTo(innerX + innerW, gy); ctx.stroke();
    }

    // Sweeping horizontal global threat radar scanbeam
    const scanX = innerX + ((this.time * 0.14) % 1) * innerW;
    const scanG = ctx.createLinearGradient(scanX - 90, 0, scanX + 4, 0);
    scanG.addColorStop(0, 'rgba(244, 63, 94, 0)');
    scanG.addColorStop(0.85, 'rgba(244, 63, 94, 0.08)');
    scanG.addColorStop(1, 'rgba(251, 113, 133, 0.32)');
    ctx.fillStyle = scanG;
    ctx.fillRect(scanX - 90, innerY, 94, innerH);

    // High-resolution world continents with subtle topographic fill & crisp crimson-slate coastline glow
    const landGrad = ctx.createLinearGradient(0, innerY, 0, innerY + innerH);
    landGrad.addColorStop(0, 'rgba(30, 41, 59, 0.78)');
    landGrad.addColorStop(0.5, 'rgba(22, 33, 52, 0.82)');
    landGrad.addColorStop(1, 'rgba(15, 23, 42, 0.86)');
    ctx.fillStyle = landGrad;
    ctx.strokeStyle = 'rgba(244, 63, 94, 0.36)';
    ctx.lineWidth = 1.15;
    ctx.lineJoin = 'round';

    for (const poly of WORLD_COASTS) {
      ctx.beginPath();
      for (let i = 0; i < poly.length; i++) {
        const [px, py] = project(poly[i][0], poly[i][1]);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Ballistic cyber-attack arcs between real global SOC PoP hubs with volumetric comet heads & shockwaves
    for (let i = 0; i < 18; i++) {
      const h1 = SOC_HUBS[i % SOC_HUBS.length];
      const h2 = SOC_HUBS[(i * 4 + 3) % SOC_HUBS.length];
      const [x1, y1] = project(h1.lon, h1.lat);
      const [x2, y2] = project(h2.lon, h2.lat);
      const b = this.bands[(i * 2) % 32];
      const dist = Math.hypot(x2 - x1, y2 - y1);
      const mx = (x1 + x2) * 0.5;
      const my = Math.min(y1, y2) - Math.min(innerH * 0.32, dist * 0.24 + b * 48);

      const isCrit = i % 3 === 0;
      const arcCol = isCrit ? '244, 63, 94' : i % 3 === 1 ? '249, 115, 22' : '56, 189, 248';
      ctx.strokeStyle = `rgba(${arcCol}, ${(0.14 + b * 0.55).toFixed(2)})`;
      ctx.lineWidth = 1.0 + b * 2.1;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(mx, my, x2, y2); ctx.stroke();

      // Multi-segment luminous projectile along quadratic curve
      const tHead = (this.time * (0.52 + b * 1.05) + i * 0.19) % 1;
      for (let s = 4; s >= 0; s--) {
        const t = Math.max(0, tHead - s * 0.02);
        const omt = 1 - t;
        const px = omt * omt * x1 + 2 * omt * t * mx + t * t * x2;
        const py = omt * omt * y1 + 2 * omt * t * my + t * t * y2;
        ctx.fillStyle = s === 0 ? '#fef08a' : `rgba(${arcCol}, ${(0.72 - s * 0.14).toFixed(2)})`;
        ctx.beginPath(); ctx.arc(px, py, (s === 0 ? 3.0 : 2.0 - s * 0.28) + b * 2.4, 0, Math.PI * 2); ctx.fill();
      }

      // Expanding concentric impact shockwave when payload hits target PoP
      if (tHead > 0.80) {
        const u = (tHead - 0.80) / 0.20;
        const rPulse = 6 + u * (34 + b * 26);
        ctx.strokeStyle = `rgba(${arcCol}, ${((1 - u) * 0.88).toFixed(2)})`;
        ctx.lineWidth = 2.0 * (1 - u * 0.5);
        ctx.beginPath(); ctx.arc(x2, y2, rPulse, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = `rgba(254, 240, 138, ${((1 - u) * 0.65).toFixed(2)})`;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(x2, y2, rPulse * 0.55, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // Glowing Global PoP Sensor Nodes with clean non-overlapping labels
    for (let i = 0; i < SOC_HUBS.length; i++) {
      const hub = SOC_HUBS[i];
      const [hx, hy] = project(hub.lon, hub.lat);
      const b = this.bands[(i * 3) % 32];
      const hg = ctx.createRadialGradient(hx, hy, 1, hx, hy, 14 + b * 10);
      hg.addColorStop(0, '#ffffff');
      hg.addColorStop(0.3, '#fb7185');
      hg.addColorStop(1, 'rgba(244, 63, 94, 0)');
      ctx.fillStyle = hg;
      ctx.beginPath(); ctx.arc(hx, hy, 14 + b * 10, 0, Math.PI * 2); ctx.fill();

      ctx.fillStyle = '#fff1f2';
      ctx.beginPath(); ctx.arc(hx, hy, 3.2, 0, Math.PI * 2); ctx.fill();

      ctx.font = `700 8px ${MONO}`;
      ctx.fillStyle = '#fda4af';
      let lx = hx, ly = hy + 13;
      if (hub.name === 'LHR-UK') {
        ctx.textAlign = 'right';
        lx = hx - 6;
        ly = hy - 7;
      } else if (hub.name === 'FRA-DE') {
        ctx.textAlign = 'left';
        lx = hx + 7;
        ly = hy + 12;
      } else {
        ctx.textAlign = 'center';
      }
      ctx.fillText(hub.name, lx, ly);
    }
    ctx.restore();

    // Right-hand SOC Threat Intelligence Feed & Severity Meter
    if (showFeed) {
      const fx = pad * 2 + mapW;
      const topH = 128;
      this._drawPanel(ctx, fx, topY, feedW, topH, '#fb7185', 'THREAT SEVERITY INDEX', `DEFCON ${defcon}`);

      const gaugeW = feedW - 28;
      const segs = 18;
      const lit = Math.round(Math.min(1, 0.25 + this.energy * 0.85) * segs);
      for (let s = 0; s < segs; s++) {
        const sw = gaugeW / segs;
        ctx.fillStyle = s < lit
          ? (s >= 14 ? '#f43f5e' : s >= 9 ? '#f59e0b' : '#22c55e')
          : 'rgba(30, 41, 59, 0.72)';
        ctx.beginPath();
        ctx.roundRect(fx + 14 + s * sw + 1, topY + 42, sw - 2.5, 18, 2);
        ctx.fill();
      }
      ctx.font = `700 9px ${MONO}`;
      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = 'left';
      ctx.fillText(`ANOMALY SCORE: ${(this.energy * 9.8).toFixed(1)} / 10`, fx + 14, topY + 80);
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(`ACTIVE RULES : 48,920 WAF/IDS`, fx + 14, topY + 98);
      ctx.fillStyle = '#34d399';
      ctx.fillText(`AUTO-MITIGATE: ENGAGED (0.2ms)`, fx + 14, topY + 114);

      const botY = topY + topH + 12;
      const botH = mapH - topH - 12;
      this._drawPanel(ctx, fx, botY, feedW, botH, '#f43f5e', 'LIVE SIGNATURE TELEMETRY', 'SIEM');
      const tick = Math.floor(this.time * 2.4);
      const rows = Math.max(5, Math.floor((botH - 40) / 42));
      for (let r = 0; r < rows; r++) {
        const sIdx = (tick + r) % THREAT_SIGS.length;
        const h1 = SOC_HUBS[(tick + r * 2) % SOC_HUBS.length];
        const h2 = SOC_HUBS[(tick + r * 5 + 3) % SOC_HUBS.length];
        const ry = botY + 34 + r * 42;
        if (ry + 36 > botY + botH) break;

        ctx.fillStyle = r === 0 ? 'rgba(244, 63, 94, 0.16)' : 'rgba(15, 23, 42, 0.55)';
        ctx.beginPath(); ctx.roundRect(fx + 10, ry, feedW - 20, 35, 5); ctx.fill();
        ctx.fillStyle = sIdx % 2 === 0 ? '#f43f5e' : '#f97316';
        ctx.fillRect(fx + 10, ry + 4, 3, 27);

        ctx.font = `700 8.5px ${MONO}`;
        ctx.fillStyle = '#ffe4e6';
        ctx.textAlign = 'left';
        ctx.fillText(THREAT_SIGS[sIdx], fx + 20, ry + 14);
        ctx.font = `600 7.5px ${MONO}`;
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(`${h1.name} → ${h2.name} · DROPPED`, fx + 20, ry + 27);
      }
    }
  }

  // 4. x86-64 KERNEL DISASSEMBLER & SHANNON ENTROPY WORKSTATION
  _drawHexDisasm(ctx, w, h) {
    const ripHex = Math.floor(0x401000 + this.time * 96).toString(16).toUpperCase().padStart(8, '0');
    this._drawNocFrame(
      ctx, w, h,
      'x86-64 KERNEL DISASSEMBLER // LIVE OPCODE & ENTROPY ENGINE',
      `RIP 0x${ripHex} · SHANNON ${(2.4 + this.energy * 5.55).toFixed(2)} bits/B · RING-0`,
      '#22c55e'
    );

    const pad = 16;
    const topY = 48;
    const splitY = topY + (h - topY - pad) * 0.57;
    const upperH = splitY - topY - 12;
    const lowerH = h - splitY - pad;
    const showReg = w >= 940;
    const regW = showReg ? Math.min(310, w * 0.27) : 0;
    const disW = showReg ? w - pad * 3 - regW : w - pad * 2;

    // Upper-left: Recessed Phosphor Disassembly & Hex/ASCII Pane
    this._drawPanel(ctx, pad, topY, disW, upperH, '#22c55e', 'KERNEL .TEXT DISASSEMBLY & HEX STREAM', 'AVX2 / AES-NI');

    const lineCount = Math.max(6, Math.floor((upperH - 42) / 21));
    const scrollTick = Math.floor(this.time * 4.5);
    const hexX = pad + 92;
    const asmX = pad + Math.min(disW * 0.44, 305);
    const showCmt = disW > 560;

    for (let l = 0; l < lineCount; l++) {
      const y = topY + 42 + l * 21;
      const b = this.bands[(l * 3) % 32];
      const isHot = l === 1;
      if (isHot) {
        ctx.fillStyle = 'rgba(34, 197, 94, 0.14)';
        ctx.fillRect(pad + 8, y - 13, disW - 16, 19);
        ctx.fillStyle = '#4ade80';
        ctx.fillRect(pad + 8, y - 13, 3, 19);
      }

      const addr = (0x401000 + (scrollTick + l) * 16).toString(16).toUpperCase().padStart(8, '0');
      ctx.font = `600 9.5px ${MONO}`;
      ctx.fillStyle = isHot ? '#86efac' : '#64748b';
      ctx.textAlign = 'left';
      ctx.fillText(`0x${addr}`, pad + 18, y);

      let hexStr = '';
      for (let hb = 0; hb < 6; hb++) {
        const val = Math.floor((this.bands[(l + hb * 4) % 32] * 255 + scrollTick * 17 + hb * 41) % 256);
        hexStr += val.toString(16).toUpperCase().padStart(2, '0') + ' ';
      }
      ctx.fillStyle = b > 0.52 ? '#fde047' : '#34d399';
      ctx.fillText(hexStr, hexX, y);

      const inst = KERNEL_ASM[(scrollTick + l) % KERNEL_ASM.length];
      ctx.font = `700 9.5px ${MONO}`;
      ctx.fillStyle = isHot ? '#ffffff' : '#38bdf8';
      ctx.fillText(inst.mnem, asmX, y);
      ctx.font = `600 9.5px ${MONO}`;
      ctx.fillStyle = isHot ? '#dcfce7' : '#cbd5e1';
      ctx.fillText(inst.ops, asmX + 78, y);
      if (showCmt) {
        ctx.fillStyle = '#475569';
        ctx.fillText(inst.cmt, asmX + 245, y);
      }
    }

    // Upper-right: Live Register Bank & 8x8 Memory Page Entropy Heatmap
    if (showReg) {
      const rx = pad * 2 + disW;
      this._drawPanel(ctx, rx, topY, regW, upperH, '#38bdf8', 'CPU REGISTER STATE & PAGE HEATMAP', 'x86_64');
      const regs = ['RAX', 'RBX', 'RCX', 'RDX', 'RSI', 'RDI', 'RSP', 'RBP'];
      const half = Math.floor((upperH - 42) * 0.56);
      const colW = (regW - 24) * 0.5;
      for (let i = 0; i < regs.length; i++) {
        const b = this.bands[(i * 4) % 32];
        const col = i % 2;
        const row = Math.floor(i / 2);
        const ry = topY + 42 + row * Math.min(26, half / 4);
        const x0 = rx + 12 + col * colW;
        const vHex = Math.floor((b * 0xFFFF + this.time * 1200 + i * 9187) % 0xFFFFFF).toString(16).toUpperCase().padStart(6, '0');
        ctx.font = `700 8.5px ${MONO}`;
        ctx.fillStyle = '#38bdf8';
        ctx.textAlign = 'left';
        ctx.fillText(regs[i], x0, ry);
        ctx.fillStyle = b > 0.5 ? '#fde047' : '#e2e8f0';
        ctx.fillText(`0x00${vHex}`, x0 + 30, ry);
      }

      // 8x8 Shannon Memory Page Heatmap
      const hmY = topY + 34 + half + 6;
      const hmH = Math.max(44, topY + upperH - hmY - 12);
      const hmW = regW - 24;
      const cw = hmW / 16, ch = hmH / 4;
      for (let i = 0; i < 64; i++) {
        const c = i % 16, r = Math.floor(i / 16);
        const v = this.entropyGrid[i];
        ctx.fillStyle = v > 0.65 ? `rgba(250, 204, 21, ${(0.35 + v * 0.6).toFixed(2)})`
          : `rgba(34, 197, 94, ${(0.12 + v * 0.78).toFixed(2)})`;
        ctx.fillRect(rx + 12 + c * cw + 1, hmY + r * ch + 1, cw - 2, ch - 2);
      }
    }

    // Lower Full-Width Phosphor Instruction-Entropy Spectrum Analyzer
    this._drawPanel(ctx, pad, splitY, w - pad * 2, lowerH, '#22c55e', '32-LANE OPCODE ENTROPY & BRANCH DISTRIBUTION', 'PHOSPHOR PERSISTENCE');
    const sx = pad + 18, sy = splitY + 36, sw = w - pad * 2 - 36, sh = lowerH - 52;
    const cols = 32, segs = 16;
    const bw = sw / cols, shSeg = sh / segs;

    for (let i = 0; i < cols; i++) {
      const b = this.bands[i];
      const pk = this.peaks[i];
      const lit = Math.round(b * segs);
      const pkR = Math.min(segs - 1, Math.round(pk * segs));
      const bx = sx + i * bw + 2;
      const barW = Math.max(4, bw - 4);

      for (let r = 0; r < segs; r++) {
        const yy = sy + (segs - 1 - r) * shSeg;
        if (r === pkR && pk > 0.04) {
          ctx.fillStyle = '#ffffff';
        } else if (r < lit) {
          ctx.fillStyle = r >= 13 ? '#f43f5e' : r >= 10 ? '#fde047' : r >= 5 ? '#4ade80' : '#15803d';
        } else {
          ctx.fillStyle = 'rgba(34, 197, 94, 0.075)';
        }
        ctx.beginPath(); ctx.roundRect(bx, yy + 1, barW, Math.max(2, shSeg - 2.5), 1.5); ctx.fill();
      }
    }
  }

  // 5. TLS 1.3 ECDHE-X25519 / AES-256-GCM CRYPTOGRAPHIC HSM PIPELINE
  _drawTlsHandshake(ctx, w, h) {
    this._drawNocFrame(
      ctx, w, h,
      'TLS 1.3 ECDHE-X25519 // AES-256-GCM HARDWARE CIPHER PIPELINE',
      `PFS EPHEMERAL KEYS · 0-RTT ACTIVE · ${(22 + this.energy * 94).toFixed(1)} Gbps`,
      '#10b981'
    );

    const pad = 16;
    const topY = 48;
    const splitY = topY + (h - topY - pad) * 0.62;
    const pipeH = splitY - topY - 12;
    const specH = h - splitY - pad;

    const showBoxes = w >= 960;
    const sideW = showBoxes ? Math.min(240, w * 0.20) : 0;
    const midX = showBoxes ? pad * 2 + sideW : pad;
    const midW = showBoxes ? w - pad * 4 - sideW * 2 : w - pad * 2;

    // Left Module: Elliptic Curve X25519 Phase-Space Key Exchange Plot
    if (showBoxes) {
      this._drawPanel(ctx, pad, topY, sideW, pipeH, '#38bdf8', 'CURVE25519 ECDHE', 'MONTGOMERY');
      const ecx = pad + sideW * 0.5;
      const ecy = topY + pipeH * 0.54;
      const sc = Math.min(sideW, pipeH) * 0.32;

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(pad + 14, ecy); ctx.lineTo(pad + sideW - 14, ecy); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ecx, topY + 34); ctx.lineTo(ecx, topY + pipeH - 14); ctx.stroke();

      // Plotting smooth elliptic curve y^2 = x^3 + ax + b with pulsing generator points
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      for (const sgn of [-1, 1]) {
        ctx.beginPath();
        let started = false;
        for (let t = -1.15; t <= 1.45; t += 0.04) {
          const rhs = t * t * t - 1.15 * t + 0.55 + this.bass * 0.25;
          if (rhs < 0) continue;
          const px = ecx + t * sc * 0.72;
          const py = ecy + sgn * Math.sqrt(rhs) * sc * 0.78;
          if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      // Animated scalar multiplication chord
      const tP = -0.75 + Math.sin(this.time * 1.1) * 0.35;
      const tQ = 0.65 + Math.cos(this.time * 0.9) * 0.35;
      const yP = Math.sqrt(Math.max(0.05, tP * tP * tP - 1.15 * tP + 0.55 + this.bass * 0.25));
      const yQ = Math.sqrt(Math.max(0.05, tQ * tQ * tQ - 1.15 * tQ + 0.55 + this.bass * 0.25));
      const p1 = [ecx + tP * sc * 0.72, ecy - yP * sc * 0.78];
      const p2 = [ecx + tQ * sc * 0.72, ecy + yQ * sc * 0.78];
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.78)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke();
      for (const pt of [p1, p2]) {
        ctx.fillStyle = '#fde047';
        ctx.beginPath(); ctx.arc(pt[0], pt[1], 4 + this.mid * 3, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Center Module: Full TLS 1.3 Cryptographic Handshake Swimlanes
    this._drawPanel(ctx, midX, topY, midW, pipeH, '#10b981', 'TLS 1.3 HANDSHAKE & KEY SCHEDULE', 'RFC 8446');
    const lx = midX + 68;
    const rx = midX + midW - 68;
    const cy = topY + pipeH * 0.53;
    const orbR = Math.min(34, pipeH * 0.14) + this.bass * 6;

    // Client & Server HSM Endpoint Medallions
    for (const [ox, col, lbl, sub] of [[lx, '#38bdf8', 'CLIENT', 'X25519'], [rx, '#10b981', 'SERVER', 'HSM-01']]) {
      ctx.save();
      ctx.translate(ox, cy);
      ctx.rotate(this.time * (ox === lx ? 0.7 : -0.7));
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([10, 5]);
      ctx.beginPath(); ctx.arc(0, 0, orbR + 9, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      const og = ctx.createRadialGradient(ox - 6, cy - 6, 2, ox, cy, orbR);
      og.addColorStop(0, '#162840');
      og.addColorStop(1, '#060e1a');
      ctx.fillStyle = og;
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(ox, cy, orbR, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      ctx.font = `800 10px ${MONO}`; ctx.fillStyle = col; ctx.textAlign = 'center';
      ctx.fillText(lbl, ox, cy - 2);
      ctx.font = `600 8px ${MONO}`; ctx.fillStyle = '#94a3b8';
      ctx.fillText(sub, ox, cy + 11);
    }

    const stages = [
      { lbl: '1. ClientHello + X25519 KeyShare', dir: 1,  enc: false },
      { lbl: '2. ServerHello + Ephemeral ECDHE', dir: -1, enc: false },
      { lbl: '3. EncryptedExtensions (HKDF)',    dir: -1, enc: true },
      { lbl: '4. CertificateVerify (Ed25519)',   dir: -1, enc: true },
      { lbl: '5. Finished HMAC-SHA384',          dir: 1,  enc: true },
      { lbl: '6. AES-256-GCM AppData Tunnel',    dir: 1,  enc: true },
    ];
    const x0 = lx + orbR + 20;
    const x1 = rx - orbR - 20;
    const laneTop = topY + 46;
    const laneStep = (pipeH - 64) / stages.length;

    for (let m = 0; m < stages.length; m++) {
      const st = stages[m];
      const y = laneTop + m * laneStep + laneStep * 0.5;
      const b = this.bands[(m * 5) % 32];
      const t = (this.time * (0.72 + this.energy * 1.15) + m * 0.19) % 1;
      const px = st.dir > 0 ? x0 + (x1 - x0) * t : x1 - (x1 - x0) * t;
      const laneCol = st.enc ? '#10b981' : '#38bdf8';

      ctx.strokeStyle = `${laneCol}${Math.round((0.18 + b * 0.55) * 255).toString(16).padStart(2, '0')}`;
      ctx.lineWidth = 1.4 + b * 2.0;
      ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();

      // Traveling illuminated packet capsule
      const pGlow = ctx.createRadialGradient(px, y, 1, px, y, 14 + b * 8);
      pGlow.addColorStop(0, '#ffffff');
      pGlow.addColorStop(0.35, st.enc ? '#34d399' : '#fde047');
      pGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = pGlow;
      ctx.beginPath(); ctx.arc(px, y, 14 + b * 8, 0, Math.PI * 2); ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.roundRect(px - 6, y - 3, 12, 6, 3); ctx.fill();

      ctx.font = `700 8.5px ${MONO}`;
      ctx.fillStyle = st.enc ? '#a7f3d0' : '#bae6fd';
      ctx.textAlign = 'center';
      ctx.fillText(st.lbl, (x0 + x1) * 0.5, y - 8);
    }

    // Right Module: Live AES-256-GCM 4x4 S-Box State Matrix
    if (showBoxes) {
      const rxBox = pad * 3 + sideW + midW;
      this._drawPanel(ctx, rxBox, topY, sideW, pipeH, '#10b981', 'AES-256-GCM S-BOX', '14 ROUNDS');
      const boxPad = 16;
      const gridSz = Math.min(sideW - boxPad * 2, pipeH - 72);
      const gx0 = rxBox + (sideW - gridSz) * 0.5;
      const gy0 = topY + 40;
      const cs = gridSz / 4;
      const tick = Math.floor(this.time * 6);

      for (let i = 0; i < 16; i++) {
        const c = i % 4, r = Math.floor(i / 4);
        const v = this.sboxVals[i];
        const cxCell = gx0 + c * cs;
        const cyCell = gy0 + r * cs;
        ctx.fillStyle = `rgba(16, 185, 129, ${(0.12 + v * 0.72).toFixed(2)})`;
        ctx.strokeStyle = v > 0.45 ? '#6ee7b7' : 'rgba(16, 185, 129, 0.28)';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.roundRect(cxCell + 2, cyCell + 2, cs - 4, cs - 4, 4); ctx.fill(); ctx.stroke();

        const byteVal = Math.floor((v * 255 + tick * 29 + i * 53) % 256).toString(16).toUpperCase().padStart(2, '0');
        ctx.font = `700 10px ${MONO}`;
        ctx.fillStyle = v > 0.5 ? '#ffffff' : '#a7f3d0';
        ctx.textAlign = 'center';
        ctx.fillText(byteVal, cxCell + cs * 0.5, cyCell + cs * 0.5 + 4);
      }
      ctx.font = `700 8px ${MONO}`;
      ctx.fillStyle = '#6ee7b7';
      ctx.textAlign = 'center';
      ctx.fillText(`AUTH TAG: ${(0xA4F0 + tick * 13).toString(16).toUpperCase()}...`, rxBox + sideW * 0.5, gy0 + gridSz + 18);
    }

    // Bottom Full-Width Encrypted Cipherstream Payload Spectrum
    this._drawPanel(ctx, pad, splitY, w - pad * 2, specH, '#38bdf8', 'ENCRYPTED RECORD-LAYER PAYLOAD THROUGHPUT', 'AEAD CHACHA / GCM');
    const bx0 = pad + 18, by0 = splitY + 34, bwTot = w - pad * 2 - 36, bhTot = specH - 46;
    const bw = bwTot / 32;
    for (let i = 0; i < 32; i++) {
      const lv = this.bands[i];
      const pk = this.peaks[i];
      const bh = lv * bhTot;
      const x = bx0 + i * bw + 2;
      const barW = Math.max(4, bw - 4);

      const g = ctx.createLinearGradient(0, by0 + bhTot, 0, by0);
      if (i % 2 === 0) {
        g.addColorStop(0, '#065f46'); g.addColorStop(0.6, '#10b981'); g.addColorStop(1, '#a7f3d0');
      } else {
        g.addColorStop(0, '#075985'); g.addColorStop(0.6, '#38bdf8'); g.addColorStop(1, '#bae6fd');
      }
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.roundRect(x, by0 + bhTot - bh, barW, bh, [3, 3, 0, 0]); ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, by0 + bhTot - pk * bhTot - 3, barW, 2);
    }
  }

  // 6. ANYCAST L7 SCRUBBING SHIELD (Curved Hexagonal Plasma Forcefield + Deflection Physics + Origin Rack)
  _drawDdosMitigation(ctx, w, h) {
    const droppedTbps = (1.12 + this.bass * 5.4).toFixed(2);
    this._drawNocFrame(
      ctx, w, h,
      'ANYCAST L7 VOLUMETRIC SCRUBBING SHIELD // EDGE MITIGATION',
      `DROPPED ${droppedTbps} Tbps · BOTNET NODES 412K · ORIGIN HEALTH 99.998%`,
      '#10b981'
    );

    const topY = 48;
    const stageH = h - topY - 14;
    const cy = topY + stageH * 0.50;
    const shieldCx = w * 0.51;
    const shieldRx = Math.min(w * 0.085, 86);
    const shieldRy = stageH * 0.44;

    // Left Attack Zone ambient crimson aura vs Right Clean Origin emerald aura
    const leftGlow = ctx.createRadialGradient(w * 0.14, cy, 20, w * 0.14, cy, w * 0.36);
    leftGlow.addColorStop(0, `rgba(239, 68, 68, ${(0.08 + this.bass * 0.14).toFixed(3)})`);
    leftGlow.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = leftGlow;
    ctx.fillRect(0, topY, w * 0.55, stageH);

    const rightGlow = ctx.createRadialGradient(w * 0.84, cy, 20, w * 0.84, cy, w * 0.34);
    rightGlow.addColorStop(0, `rgba(16, 185, 129, ${(0.08 + this.mid * 0.12).toFixed(3)})`);
    rightGlow.addColorStop(1, 'rgba(16, 185, 129, 0)');
    ctx.fillStyle = rightGlow;
    ctx.fillRect(w * 0.45, topY, w * 0.55, stageH);

    // Helper: curved shield outer-left impact boundary X at given vertical fraction u (-1..1)
    const shieldXAt = (u) => shieldCx - Math.cos(u * Math.PI * 0.46) * shieldRx;

    // 1. Incoming Chaotic Crimson Botnet Flood Streams arcing from left edge onto curved shield face
    for (let i = 0; i < 24; i++) {
      const u = (i / 23) * 2 - 1;
      const yStart = cy + u * (stageH * 0.43);
      const b = this.bands[(i * 3) % 32];
      const yHit = cy + u * (shieldRy * 0.90) + Math.sin(this.time * 3.8 + i * 0.85) * (6 + b * 14);
      const xHit = shieldXAt(u);
      const ctrlX = w * 0.24 + Math.sin(this.time * 2.1 + i) * 34;
      const ctrlY = (yStart + yHit) * 0.5 + Math.cos(this.time * 2.7 + i * 1.1) * (16 + b * 24);

      const atkG = ctx.createLinearGradient(16, yStart, xHit, yHit);
      atkG.addColorStop(0, 'rgba(220, 38, 38, 0.12)');
      atkG.addColorStop(0.6, `rgba(239, 68, 68, ${(0.32 + b * 0.55).toFixed(2)})`);
      atkG.addColorStop(1, `rgba(251, 146, 60, ${(0.65 + b * 0.35).toFixed(2)})`);
      ctx.strokeStyle = atkG;
      ctx.lineWidth = 1.2 + b * 3.2;
      ctx.beginPath();
      ctx.moveTo(16, yStart);
      ctx.quadraticCurveTo(ctrlX, ctrlY, xHit - 3, yHit);
      ctx.stroke();

      // Traveling crimson flood packet projectile
      const tP = (this.time * (0.9 + b * 1.2) + i * 0.13) % 1;
      const omt = 1 - tP;
      const px = omt * omt * 16 + 2 * omt * tP * ctrlX + tP * tP * (xHit - 3);
      const py = omt * omt * yStart + 2 * omt * tP * ctrlY + tP * tP * yHit;
      ctx.fillStyle = '#fca5a5';
      ctx.beginPath(); ctx.arc(px, py, 2.0 + b * 2.5, 0, Math.PI * 2); ctx.fill();

      // Shield impact flare on high-energy hits
      if (b > 0.24) {
        const flG = ctx.createRadialGradient(xHit, yHit, 1, xHit, yHit, 12 + b * 22);
        flG.addColorStop(0, '#fef08a');
        flG.addColorStop(0.35, `rgba(249, 115, 22, ${(0.45 + b * 0.45).toFixed(2)})`);
        flG.addColorStop(1, 'rgba(249, 115, 22, 0)');
        ctx.fillStyle = flG;
        ctx.beginPath(); ctx.arc(xHit, yHit, 12 + b * 22, 0, Math.PI * 2); ctx.fill();
      }
    }

    // 2. Deflected ricochet sparks bouncing off the hexagonal barrier back toward the left
    for (let i = 0; i < this.sparkParticles.length; i++) {
      const sp = this.sparkParticles[i];
      const u = (sp.lane / 23) * 2 - 1;
      const b = this.bands[(sp.lane * 3) % 32];
      const t = (sp.phase + this.time * (0.85 + b * 0.9)) % 1;
      const x0 = shieldXAt(u);
      const y0 = cy + u * (shieldRy * 0.88);
      const sx = x0 - sp.vx * t * (0.55 + b);
      const sy = y0 + sp.vy * t + 38 * t * t;
      ctx.fillStyle = `rgba(253, 224, 71, ${((1 - t) * (0.4 + b * 0.6)).toFixed(2)})`;
      ctx.beginPath(); ctx.arc(sx, sy, sp.size * (1 - t * 0.5), 0, Math.PI * 2); ctx.fill();
    }

    // 3. Curved Illuminated Hexagonal Forcefield Barrier Dome
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(shieldCx + shieldRx * 0.45, cy, shieldRx * 1.45, shieldRy, 0, Math.PI * 0.52, Math.PI * 1.48);
    ctx.ellipse(shieldCx + shieldRx * 0.92, cy, shieldRx * 0.95, shieldRy * 0.94, 0, Math.PI * 1.48, Math.PI * 0.52, true);
    ctx.closePath();
    const domeFill = ctx.createLinearGradient(shieldCx - shieldRx, cy, shieldCx + shieldRx * 0.4, cy);
    domeFill.addColorStop(0, `rgba(16, 185, 129, ${(0.24 + this.bass * 0.28).toFixed(2)})`);
    domeFill.addColorStop(0.5, 'rgba(6, 78, 59, 0.36)');
    domeFill.addColorStop(1, 'rgba(16, 185, 129, 0.06)');
    ctx.fillStyle = domeFill;
    ctx.fill();
    ctx.clip();

    // Honeycomb hexagonal lattice tiled inside the curved barrier dome
    const hexR = 14;
    const dx = hexR * 1.5;
    const dy = hexR * Math.sqrt(3);
    for (let gx = shieldCx - shieldRx - 16; gx < shieldCx + shieldRx * 0.5; gx += dx) {
      const colI = Math.round(gx / dx);
      for (let gy = cy - shieldRy - 16; gy < cy + shieldRy + 16; gy += dy) {
        const hy = gy + (colI % 2 === 0 ? 0 : dy * 0.5);
        const bandV = this.bands[Math.abs(Math.floor((hy - topY) / 26)) % 32];
        const pulse = 0.22 + bandV * 0.72 + Math.sin(this.time * 4 + hy * 0.05) * 0.12;
        ctx.strokeStyle = `rgba(52, 211, 153, ${Math.min(0.95, pulse).toFixed(2)})`;
        ctx.lineWidth = 1.0 + bandV * 0.9;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          const vx = gx + Math.cos(a) * (hexR - 1.5);
          const vy = hy + Math.sin(a) * (hexR - 1.5);
          if (k === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }
    ctx.restore();

    // Outer glowing plasma rim along the leading edge of the forcefield
    ctx.strokeStyle = '#6ee7b7';
    ctx.lineWidth = 2.8 + this.bass * 1.8;
    ctx.shadowColor = '#10b981';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.ellipse(shieldCx + shieldRx * 0.45, cy, shieldRx * 1.45, shieldRy, 0, Math.PI * 0.54, Math.PI * 1.46);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // 4. Right Origin Server Cluster Rack + Clean Multiplexed Emerald Optical Lanes
    const rackW = Math.min(200, Math.max(145, w * 0.16));
    const rackX = w - rackW - 22;
    const rackY = topY + stageH * 0.10;
    const rackH = stageH * 0.80;

    // Clean scrubbed fiber ribbons flowing from shield back face into Origin Cluster
    const laneCount = 16;
    for (let i = 0; i < laneCount; i++) {
      const u = (i / (laneCount - 1)) * 2 - 1;
      const y0 = cy + u * (shieldRy * 0.76);
      const y1 = rackY + 38 + (i / (laneCount - 1)) * (rackH - 54);
      const x0 = shieldCx + 10;
      const b = this.bands[(i * 2) % 32];

      ctx.strokeStyle = `rgba(52, 211, 153, ${(0.22 + b * 0.58).toFixed(2)})`;
      ctx.lineWidth = 1.4 + b * 1.6;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.bezierCurveTo(x0 + (rackX - x0) * 0.45, y0, x0 + (rackX - x0) * 0.55, y1, rackX, y1);
      ctx.stroke();

      const tC = (this.time * (0.85 + b * 0.7) + i * 0.15) % 1;
      const px = x0 + (rackX - x0) * tC;
      const py = y0 + (y1 - y0) * (tC * tC * (3 - 2 * tC));
      ctx.fillStyle = '#a7f3d0';
      ctx.beginPath(); ctx.arc(px, py, 2.6 + b * 1.5, 0, Math.PI * 2); ctx.fill();
    }

    // Precision Origin Server Cluster Blade Rack
    this._drawPanel(ctx, rackX, rackY, rackW, rackH, '#10b981', 'ORIGIN CLUSTER', 'CLEAN');
    const blades = 8;
    const bladeH = (rackH - 46) / blades;
    for (let bIdx = 0; bIdx < blades; bIdx++) {
      const by = rackY + 34 + bIdx * bladeH;
      const load = this.bands[(bIdx * 4) % 32];
      ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(rackX + 10, by + 2, rackW - 20, bladeH - 6, 4); ctx.fill(); ctx.stroke();

      // Blinking green status LED + clean load bar
      ctx.fillStyle = '#34d399';
      ctx.beginPath(); ctx.arc(rackX + 20, by + bladeH * 0.5 - 1, 3, 0, Math.PI * 2); ctx.fill();
      ctx.font = `700 8px ${MONO}`;
      ctx.fillStyle = '#cbd5e1';
      ctx.textAlign = 'left';
      ctx.fillText(`NODE-0${bIdx + 1}`, rackX + 29, by + bladeH * 0.5 + 2);

      const mbW = rackW - 102;
      if (mbW > 20) {
        ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
        ctx.fillRect(rackX + 82, by + bladeH * 0.5 - 4, mbW, 6);
        ctx.fillStyle = '#10b981';
        ctx.fillRect(rackX + 82, by + bladeH * 0.5 - 4, mbW * (0.2 + load * 0.65), 6);
      }
    }

    // Bottom floating status callout badges
    ctx.font = `700 9px ${MONO}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fca5a5';
    ctx.fillText(`INGRESS FLOOD: ${(1.8 + this.bass * 6.2).toFixed(2)} Tbps`, 22, h - 18);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#6ee7b7';
    ctx.fillText('L3/L4/L7 SCRUBBING BARRIER · 99.9% SYN/UDP DROPPED', shieldCx, h - 18);
  }
}
