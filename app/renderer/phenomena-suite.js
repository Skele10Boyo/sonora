// Sonora — Acoustic Phenomena & Real-Time Physics Visualizers Suite
// 8 awe-worthy interactive acoustic-physics visualizers:
// 1. Magnetic Ferrofluid Crown (phen-ferrofluid)
// 2. High-Voltage Tesla Plasma Sphere (phen-tesla-plasma)
// 3. Faraday Standing-Wave Water Dish (phen-cymatic-water)
// 4. Planetary Aurora Magnetosphere (phen-aurora-magnetosphere)
// 5. Relativistic Cloud Chamber (phen-quantum-chamber)
// 6. Gargantua Relativistic Accretion Disk (phen-blackhole-lensing)
// 7. Starling Murmuration Twilight Flock (phen-murmuration)
// 8. Supersonic Schlieren Mach Diamonds (phen-schlieren-shock)
// Strictly zero per-frame typed-array/gradient allocations, zero shadow Blur calls, monotonic silence decay.

const PHEN_FONT_UI = '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const PHEN_FONT_MONO = '"JetBrains Mono", "SF Mono", "Cascadia Mono", ui-monospace, monospace';

const PHEN_FERRO_PALS = [
  {
    name: 'LIQUID CHROME',
    bg0: '#0a101d', bg1: '#04070d', pool: '#050811',
    metalDark: '#0b1324', metalMid: '#38bdf8', metalHi: '#f8fafc',
    rim: '#7dd3fc', refl: 'rgba(125, 211, 252, 0.24)', ring: 'rgba(56, 189, 248, 0.32)',
  },
  {
    name: 'IRIDESCENT OIL',
    bg0: '#120a24', bg1: '#05030c', pool: '#080514',
    metalDark: '#1b0f36', metalMid: '#c084fc', metalHi: '#fdf4ff',
    rim: '#22d3ee', refl: 'rgba(192, 132, 252, 0.25)', ring: 'rgba(244, 114, 182, 0.34)',
  },
  {
    name: 'MOLTEN GOLD',
    bg0: '#181006', bg1: '#070402', pool: '#0d0803',
    metalDark: '#291805', metalMid: '#f59e0b', metalHi: '#fef9c3',
    rim: '#fde047', refl: 'rgba(251, 191, 36, 0.25)', ring: 'rgba(245, 158, 11, 0.34)',
  },
];

const PHEN_TESLA_PALS = [
  {
    name: 'XENON VIOLET',
    bg0: '#09061a', bg1: '#030208', glass: '#38bdf8',
    core0: '#ffffff', core1: '#e879f9', core2: '#6d28d9',
    arcOuter: 'rgba(168, 85, 247, 0.38)', arcMid: '#e879f9', arcCore: '#ffffff',
    pad: '#f472b6',
  },
  {
    name: 'ARGON CYAN',
    bg0: '#041222', bg1: '#01050c', glass: '#67e8f9',
    core0: '#ffffff', core1: '#22d3ee', core2: '#0284c7',
    arcOuter: 'rgba(34, 211, 238, 0.38)', arcMid: '#67e8f9', arcCore: '#ffffff',
    pad: '#34d399',
  },
  {
    name: 'HELIUM CRIMSON',
    bg0: '#1a060d', bg1: '#070204', glass: '#fda4af',
    core0: '#fffbeb', core1: '#fb7185', core2: '#be123c',
    arcOuter: 'rgba(244, 63, 94, 0.38)', arcMid: '#fb923c', arcCore: '#fef08a',
    pad: '#fbbf24',
  },
];

const PHEN_CYMATIC_PALS = [
  {
    name: 'SAPPHIRE LAB',
    bg0: '#051020', bg1: '#02060d', dish: '#071b34',
    crest: '#e0f2fe', mid: '#38bdf8', trough: 'rgba(14, 165, 233, 0.20)',
    bezel: '#64748b', accent: '#38bdf8',
  },
  {
    name: 'EMERALD CAUSTIC',
    bg0: '#041714', bg1: '#010807', dish: '#062822',
    crest: '#ecfdf5', mid: '#34d399', trough: 'rgba(16, 185, 129, 0.22)',
    bezel: '#64748b', accent: '#34d399',
  },
  {
    name: 'LIQUID MERCURY',
    bg0: '#11151e', bg1: '#05070b', dish: '#171d29',
    crest: '#ffffff', mid: '#cbd5e1', trough: 'rgba(148, 163, 184, 0.22)',
    bezel: '#94a3b8', accent: '#f8fafc',
  },
];

const PHEN_AURORA_PALS = [
  {
    name: 'TROMSØ EMERALD',
    sky0: '#020617', sky1: '#081b33', sky2: '#062932',
    curtLow: '#34d399', curtMid: '#22d3ee', curtTop: '#a855f7',
    mtn: '#040914', snow: 'rgba(186, 230, 253, 0.26)',
  },
  {
    name: 'SOLAR STORM',
    sky0: '#0b0314', sky1: '#220929', sky2: '#331026',
    curtLow: '#fb7185', curtMid: '#f43f5e', curtTop: '#fbbf24',
    mtn: '#09030d', snow: 'rgba(254, 205, 211, 0.24)',
  },
  {
    name: 'GEOMAGNETIC INDIGO',
    sky0: '#030418', sky1: '#0f173d', sky2: '#182452',
    curtLow: '#38bdf8', curtMid: '#818cf8', curtTop: '#f472b6',
    mtn: '#040614', snow: 'rgba(224, 231, 255, 0.26)',
  },
];

const PHEN_CHAMBER_PALS = [
  {
    name: 'CERENKOV BLUE',
    bg0: '#050c1a', bg1: '#02040a', grid: 'rgba(56, 189, 248, 0.11)',
    eMinus: '#38bdf8', ePlus: '#f472b6', alpha: '#e0f2fe', mist: 'rgba(125, 211, 252, 0.18)',
  },
  {
    name: 'RADIUM PHOSPHOR',
    bg0: '#04140d', bg1: '#010604', grid: 'rgba(52, 211, 153, 0.12)',
    eMinus: '#34d399', ePlus: '#fde047', alpha: '#ecfdf5', mist: 'rgba(110, 231, 183, 0.18)',
  },
  {
    name: 'GOLD COLLIDER',
    bg0: '#140d04', bg1: '#060401', grid: 'rgba(251, 191, 36, 0.12)',
    eMinus: '#fbbf24', ePlus: '#fb7185', alpha: '#fffbeb', mist: 'rgba(253, 224, 71, 0.18)',
  },
];

const PHEN_BH_PALS = [
  {
    name: 'INTERSTELLAR GOLD',
    bg0: '#09060d', bg1: '#020205',
    hot: '#fffbeb', mid: '#fb923c', outer: '#9a3412', doppler: '#fde047', jet: 'rgba(251, 191, 36, 0.25)',
  },
  {
    name: 'QUASAR CYAN',
    bg0: '#030b18', bg1: '#010308',
    hot: '#f0f9ff', mid: '#38bdf8', outer: '#1d4ed8', doppler: '#67e8f9', jet: 'rgba(56, 189, 248, 0.28)',
  },
  {
    name: 'HAWKING VIOLET',
    bg0: '#10051c', bg1: '#040109',
    hot: '#fdf4ff', mid: '#e879f9', outer: '#6d28d9', doppler: '#f472b6', jet: 'rgba(217, 70, 239, 0.26)',
  },
];

const PHEN_MURM_PALS = [
  {
    name: 'GOLDEN ESTUARY',
    sky0: '#1e1b4b', sky1: '#9d174d', sky2: '#fb923c', sky3: '#fde68a',
    water0: '#31102f', water1: '#0f172a', bird: '#090d16', birdHi: '#fde047',
  },
  {
    name: 'NORDIC DUSK',
    sky0: '#020617', sky1: '#0f2942', sky2: '#0284c7', sky3: '#bae6fd',
    water0: '#082036', water1: '#020617', bird: '#04070e', birdHi: '#7dd3fc',
  },
  {
    name: 'SAKURA DAWN',
    sky0: '#1f1235', sky1: '#701a75', sky2: '#f472b6', sky3: '#ffe4e6',
    water0: '#2d1236', water1: '#0f0718', bird: '#14081c', birdHi: '#fbcfe8',
  },
];

const PHEN_SCHLIEREN_PALS = [
  {
    name: 'SODIUM SCHLIEREN',
    bg0: '#181107', bg1: '#070502',
    shock: '#fffbeb', cell: '#fb923c', plume: 'rgba(245, 158, 11, 0.28)', nozzle: '#64748b',
  },
  {
    name: 'CRYO HYDROGEN',
    bg0: '#061322', bg1: '#02060c',
    shock: '#ffffff', cell: '#38bdf8', plume: 'rgba(56, 189, 248, 0.28)', nozzle: '#94a3b8',
  },
  {
    name: 'OPTICAL SHADOWGRAPH',
    bg0: '#181b22', bg1: '#07090d',
    shock: '#ffffff', cell: '#cbd5e1', plume: 'rgba(226, 232, 240, 0.24)', nozzle: '#94a3b8',
  },
];

// Precomputed trig lookup tables (zero Math.cos/sin in dense inner loops where fixed)
const PHEN_COS72 = new Float32Array(72);
const PHEN_SIN72 = new Float32Array(72);
for (let i = 0; i < 72; i++) {
  const a = (i / 72) * Math.PI * 2;
  PHEN_COS72[i] = Math.cos(a);
  PHEN_SIN72[i] = Math.sin(a);
}

export class PhenomenaSuiteEngine {
  constructor() {
    this.isLight = false;
    this.accentColor = null;
    this.onAction = null;

    this._dt = 1 / 60;
    this._time = 0;
    this._grads = new Map();
    this._gradDims = '';

    // Palette indices for each of the 8 visualizers
    this.ferroPal = 0;
    this.teslaPal = 0;
    this.cymaticPal = 0;
    this.auroraPal = 0;
    this.chamberPal = 0;
    this.bhPal = 0;
    this.murmPal = 0;
    this.schlierenPal = 0;

    // Interactive pointer tracking (attracts Tesla arc, steers Murmuration, perturbs Faraday dish)
    this._ptrX = -1;
    this._ptrY = -1;
    this._ptrInside = false;

    // Hitboxes for bottom palette pills
    this.hits = Array.from({ length: 16 }, () => ({
      x: 0, y: 0, w: 0, h: 0, action: '', param: 0,
    }));
    this.hitCount = 0;
    this.hoverIdx = -1;

    // Strict zero-allocation audio & physics state buffers
    this._spec64 = new Float32Array(64);
    this._peak64 = new Float32Array(64);
    this._spec36 = new Float32Array(36);
    this._spec24 = new Float32Array(24);
    this._energy = 0;
    this._bass = 0;
    this._mid = 0;
    this._high = 0;
    this._balance = 0;
    this._corr = 1;

    // Starling Murmuration SOA buffers (240 birds — zero GC)
    this._birdCount = 240;
    this._bx = new Float32Array(240);
    this._by = new Float32Array(240);
    this._bvx = new Float32Array(240);
    this._bvy = new Float32Array(240);
    this._bPhase = new Float32Array(240);
    this._seedBirds();

    // Starfield / Chamber droplet static seeds (96 SOA)
    this._starCount = 96;
    this._sx = new Float32Array(96);
    this._sy = new Float32Array(96);
    this._ssz = new Float32Array(96);
    this._sph = new Float32Array(96);
    for (let i = 0; i < 96; i++) {
      this._sx[i] = (i * 0.6180339887 + 0.07) % 1;
      this._sy[i] = (i * 0.7548776662 + 0.13) % 1;
      this._ssz[i] = 0.9 + (i % 4) * 0.55;
      this._sph[i] = i * 1.19;
    }

    // Quantum Cloud Chamber 18 spiral/alpha track slots (deterministic & monotonically decaying!)
    this._trkCount = 18;
    this._trkAmp = new Float32Array(18);
    this._trkAng = new Float32Array(18);
    this._trkChir = new Float32Array(18);
    for (let i = 0; i < 18; i++) {
      this._trkAng[i] = (i / 18) * Math.PI * 2 + 0.21;
      this._trkChir[i] = (i % 2 === 0) ? 1 : -1;
    }
  }

  _seedBirds() {
    for (let i = 0; i < this._birdCount; i++) {
      const a = (i / this._birdCount) * Math.PI * 2;
      const r = 0.06 + (i % 17) * 0.011;
      this._bx[i] = 0.5 + Math.cos(a) * r;
      this._by[i] = 0.36 + Math.sin(a) * r * 0.65;
      this._bvx[i] = -Math.sin(a) * 0.08;
      this._bvy[i] = Math.cos(a) * 0.05;
      this._bPhase[i] = i * 0.57;
    }
  }

  reset() {
    this._spec64.fill(0);
    this._peak64.fill(0);
    this._spec36.fill(0);
    this._spec24.fill(0);
    this._trkAmp.fill(0);
    this._energy = 0;
    this._bass = 0;
    this._mid = 0;
    this._high = 0;
    this._balance = 0;
    this._corr = 1;
    this.hitCount = 0;
    this.hoverIdx = -1;
  }

  releaseCaches() {
    this._grads.clear();
    this._gradDims = '';
    this.reset();
  }

  setTheme(isLight) {
    this.isLight = !!isLight;
    this._grads.clear();
  }

  setAccentColor(ac) {
    this.accentColor = ac || null;
    this._grads.clear();
  }

  _lgrad(ctx, key, x0, y0, x1, y1, stops) {
    let g = this._grads.get(key);
    if (!g) {
      if (this._grads.size > 190) this._grads.clear();
      g = ctx.createLinearGradient(x0, y0, x1, y1);
      for (let i = 0; i < stops.length; i += 2) g.addColorStop(stops[i], stops[i + 1]);
      this._grads.set(key, g);
    }
    return g;
  }

  _rgrad(ctx, key, x0, y0, r0, x1, y1, r1, stops) {
    let g = this._grads.get(key);
    if (!g) {
      if (this._grads.size > 190) this._grads.clear();
      g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
      for (let i = 0; i < stops.length; i += 2) g.addColorStop(stops[i], stops[i + 1]);
      this._grads.set(key, g);
    }
    return g;
  }

  _addHit(x, y, w, h, action, param = 0) {
    if (this.hitCount >= this.hits.length) return;
    const o = this.hits[this.hitCount++];
    o.x = x; o.y = y; o.w = w; o.h = h;
    o.action = action; o.param = param;
  }

  _findHit(px, py) {
    for (let i = this.hitCount - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (px >= h.x && px <= h.x + h.w && py >= h.y && py <= h.y + h.h) return i;
    }
    return -1;
  }

  handlePointerMove(px, py) {
    this._ptrX = px;
    this._ptrY = py;
    this._ptrInside = true;
    this.hoverIdx = this._findHit(px, py);
    return this.hoverIdx >= 0;
  }

  handlePointerDown(px, py) {
    this._ptrX = px;
    this._ptrY = py;
    this._ptrInside = true;
    const idx = this._findHit(px, py);
    if (idx < 0) return false;
    const h = this.hits[idx];
    switch (h.action) {
      case 'ferroPal':
        this.ferroPal = h.param % PHEN_FERRO_PALS.length;
        this.onAction?.('toast', `Ferrofluid Suspension: ${PHEN_FERRO_PALS[this.ferroPal].name}`);
        return true;
      case 'teslaPal':
        this.teslaPal = h.param % PHEN_TESLA_PALS.length;
        this.onAction?.('toast', `Noble Gas Fill: ${PHEN_TESLA_PALS[this.teslaPal].name}`);
        return true;
      case 'cymaticPal':
        this.cymaticPal = h.param % PHEN_CYMATIC_PALS.length;
        this.onAction?.('toast', `Faraday Medium: ${PHEN_CYMATIC_PALS[this.cymaticPal].name}`);
        return true;
      case 'auroraPal':
        this.auroraPal = h.param % PHEN_AURORA_PALS.length;
        this.onAction?.('toast', `Magnetosphere Band: ${PHEN_AURORA_PALS[this.auroraPal].name}`);
        return true;
      case 'chamberPal':
        this.chamberPal = h.param % PHEN_CHAMBER_PALS.length;
        this.onAction?.('toast', `Detector Vapor: ${PHEN_CHAMBER_PALS[this.chamberPal].name}`);
        return true;
      case 'bhPal':
        this.bhPal = h.param % PHEN_BH_PALS.length;
        this.onAction?.('toast', `Relativistic Spectrum: ${PHEN_BH_PALS[this.bhPal].name}`);
        return true;
      case 'murmPal':
        this.murmPal = h.param % PHEN_MURM_PALS.length;
        this.onAction?.('toast', `Estuary Sky: ${PHEN_MURM_PALS[this.murmPal].name}`);
        return true;
      case 'schlierenPal':
        this.schlierenPal = h.param % PHEN_SCHLIEREN_PALS.length;
        this.onAction?.('toast', `Optical Knife-Edge: ${PHEN_SCHLIEREN_PALS[this.schlierenPal].name}`);
        return true;
      default:
        this.onAction?.(h.action, h.param);
        return true;
    }
  }

  _updateAudio(data) {
    const silent = !data || (data.rmsLin || 0) <= 0.00012;
    const dec = Math.exp(-this._dt * 28);

    if (silent) {
      this._energy *= dec;
      this._bass *= dec;
      this._mid *= dec;
      this._high *= dec;
      this._balance *= dec;
      if (this._energy < 0.0015) this._energy = 0;
      if (this._bass < 0.0015) this._bass = 0;
      if (this._mid < 0.0015) this._mid = 0;
      if (this._high < 0.0015) this._high = 0;
      if (Math.abs(this._balance) < 0.0015) this._balance = 0;

      for (let i = 0; i < 64; i++) {
        let v = this._spec64[i] * dec;
        if (v < 0.0015) v = 0;
        this._spec64[i] = v;
        let pk = Math.max(v, this._peak64[i] * dec);
        if (pk < 0.0015) pk = 0;
        this._peak64[i] = pk;
      }
      for (let i = 0; i < 36; i++) {
        let v = this._spec36[i] * dec;
        this._spec36[i] = v < 0.0015 ? 0 : v;
      }
      for (let i = 0; i < 24; i++) {
        let v = this._spec24[i] * dec;
        this._spec24[i] = v < 0.0015 ? 0 : v;
      }
      for (let i = 0; i < this._trkCount; i++) {
        let v = this._trkAmp[i] * dec;
        this._trkAmp[i] = v < 0.0015 ? 0 : v;
      }
      return;
    }

    const att = 1 - Math.exp(-this._dt * 32);
    const rel = 1 - Math.exp(-this._dt * 20);
    const eTgt = Math.min(1, (data.rmsLin || 0) * 3.8);
    this._energy += (eTgt - this._energy) * (eTgt > this._energy ? att : rel);
    this._bass += ((data.bass || 0) - this._bass) * att;
    this._mid += ((data.mid || 0) - this._mid) * att;
    this._high += ((data.high || 0) - this._high) * att;
    this._balance += ((data.lrBalance || 0) - this._balance) * (1 - Math.exp(-this._dt * 10));
    this._corr += ((data.corr ?? 1) - this._corr) * (1 - Math.exp(-this._dt * 10));

    const sFloat = data.specSmooth;
    const fBytes = data.freqMain;
    const nBins = sFloat ? sFloat.length : (fBytes ? fBytes.length : 1024);
    const binHz = ((data.sampleRate || 48000) * 0.5) / Math.max(1, nBins);
    const minLog = Math.log10(26);
    const spanLog = Math.log10(17500) - minLog;
    const inv255 = 1 / 255;
    const pkFall = 0.85 * this._dt;

    for (let i = 0; i < 64; i++) {
      const f0 = Math.pow(10, minLog + (i / 64) * spanLog);
      const f1 = Math.pow(10, minLog + ((i + 1) / 64) * spanLog);
      const b0 = Math.min(nBins - 1, Math.max(1, (f0 / binHz) | 0));
      const b1 = Math.min(nBins - 1, Math.max(b0, (f1 / binHz) | 0));
      let pk = 0, sum = 0, cnt = 0;
      for (let b = b0; b <= b1; b++) {
        const val = sFloat ? sFloat[b] : (fBytes ? fBytes[b] * inv255 : 0);
        if (val > pk) pk = val;
        sum += val;
        cnt++;
      }
      const tgt = cnt ? Math.min(1, Math.pow(pk * 0.62 + (sum / cnt) * 0.38, 0.82) * (1.05 + (i / 64) * 0.38)) : 0;
      const prev = this._spec64[i];
      const next = prev + (tgt - prev) * (tgt > prev ? att : rel);
      this._spec64[i] = next < 0.0015 ? 0 : next;
      this._peak64[i] = Math.max(this._spec64[i], this._peak64[i] - pkFall);
    }

    for (let i = 0; i < 36; i++) {
      const idx = ((i / 36) * 63) | 0;
      this._spec36[i] = this._spec64[idx];
    }
    for (let i = 0; i < 24; i++) {
      const idx = ((i / 24) * 63) | 0;
      this._spec24[i] = this._spec64[idx];
    }
    for (let i = 0; i < this._trkCount; i++) {
      const bandVal = this._spec64[(i * 3 + 2) % 64];
      const prev = this._trkAmp[i];
      this._trkAmp[i] = prev + (bandVal - prev) * (bandVal > prev ? att : rel);
    }
  }

  _drawBottomPills(ctx, w, h, list, activeIdx, action, accentHex) {
    const pillW = 144;
    const pillH = 24;
    const gap = 8;
    const totalW = list.length * pillW + (list.length - 1) * gap;
    const startX = w * 0.5 - totalW * 0.5;
    const py = h - 40;
    ctx.font = `700 9.5px ${PHEN_FONT_UI}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < list.length; i++) {
      const px = startX + i * (pillW + gap);
      const lit = i === activeIdx;
      this._addHit(px, py, pillW, pillH, action, i);
      ctx.fillStyle = this.isLight ? 'rgba(241, 245, 249, 0.86)' : 'rgba(8, 12, 22, 0.78)';
      ctx.beginPath();
      ctx.roundRect(px, py, pillW, pillH, 12);
      ctx.fill();
      if (lit) {
        ctx.save();
        ctx.globalAlpha = 0.26;
        ctx.fillStyle = accentHex;
        ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = lit ? accentHex : (this.isLight ? 'rgba(15, 23, 42, 0.22)' : 'rgba(255, 255, 255, 0.20)');
      ctx.lineWidth = lit ? 1.5 : 1;
      ctx.stroke();
      ctx.fillStyle = lit ? (this.isLight ? '#0f172a' : '#ffffff') : (this.isLight ? '#334155' : 'rgba(226, 232, 240, 0.86)');
      ctx.fillText(list[i].name, px + pillW * 0.5, py + pillH * 0.5 + 0.5);
    }
    ctx.textBaseline = 'alphabetic';
  }

  _drawCornerCaption(ctx, w, title, sub, accentHex) {
    ctx.font = `700 10px ${PHEN_FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = accentHex;
    ctx.fillText(title, 24, 30);
    ctx.font = `600 9.5px ${PHEN_FONT_MONO}`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.65)';
    ctx.fillText(sub, 24, 46);
  }

  render(ctx, w, h, mode, data, trackTitle, dt) {
    this._dt = Math.min(0.05, Math.max(0.001, dt || (1 / 60)));
    this._time += this._dt;
    this.hitCount = 0;

    const dims = `${w | 0}x${h | 0}:${mode}:${this.ferroPal}:${this.teslaPal}:${this.cymaticPal}:${this.auroraPal}:${this.chamberPal}:${this.bhPal}:${this.murmPal}:${this.schlierenPal}:${this.accentColor?.hex || ''}`;
    if (this._gradDims !== dims) {
      this._gradDims = dims;
      this._grads.clear();
    }

    this._updateAudio(data);

    switch (mode) {
      case 'phen-ferrofluid':           this._drawFerrofluid(ctx, w, h, data); break;
      case 'phen-tesla-plasma':         this._drawTeslaPlasma(ctx, w, h, data); break;
      case 'phen-cymatic-water':        this._drawCymaticWater(ctx, w, h, data); break;
      case 'phen-aurora-magnetosphere': this._drawAuroraMagnetosphere(ctx, w, h, data); break;
      case 'phen-quantum-chamber':      this._drawQuantumChamber(ctx, w, h, data); break;
      case 'phen-blackhole-lensing':    this._drawBlackHoleLensing(ctx, w, h, data); break;
      case 'phen-murmuration':          this._drawMurmuration(ctx, w, h, data); break;
      case 'phen-schlieren-shock':      this._drawSchlierenShock(ctx, w, h, data); break;
      default:                          this._drawFerrofluid(ctx, w, h, data); break;
    }
  }

  /* ========================================================================
     1. MAGNETIC FERROFLUID CROWN — ROSENSWEIG NORMAL-FIELD INSTABILITY
     ======================================================================== */
  _drawFerrofluid(ctx, w, h, data) {
    const pal = PHEN_FERRO_PALS[this.ferroPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.metalMid;

    ctx.fillStyle = this._rgrad(ctx, 'ffbg', w * 0.5, h * 0.44, 24, w * 0.5, h * 0.46, Math.max(w, h) * 0.72, [
      0, pal.bg0, 1, pal.bg1,
    ]);
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5, cy = h * 0.46;
    const minDim = Math.min(w, h);
    const baseR = minDim * (0.16 + this._bass * 0.035);

    // Magnetic Flux Dipole Field Arcs
    ctx.lineWidth = 1.1;
    for (let f = 1; f <= 4; f++) {
      const fr = baseR * (1.28 + f * 0.24) + this._spec36[f * 4] * 18;
      ctx.strokeStyle = pal.ring;
      ctx.beginPath();
      ctx.ellipse(cx, cy, fr * (1 + Math.abs(this._balance) * 0.12), fr * 0.84, this._time * 0.08 * (f % 2 ? 1 : -1), 0, Math.PI * 2);
      ctx.stroke();
    }

    // Specular Dark Pool Reflection Floor Beneath Suspension
    const poolY = h * 0.80;
    ctx.fillStyle = this._lgrad(ctx, 'ffpool', 0, poolY - 24, 0, h, [
      0, 'rgba(0,0,0,0)', 0.25, pal.pool, 1, pal.bg1,
    ]);
    ctx.fillRect(0, poolY - 24, w, h - poolY + 24);
    ctx.strokeStyle = pal.refl;
    for (let r = 0; r < 5; r++) {
      const rw = baseR * (1.1 + r * 0.42) + this._bass * 36;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(cx, poolY + r * 11, rw, 5 + r * 2.4, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 36 Harmonic Rosensweig Ferrofluid Spikes (Smooth Bezier Crown)
    const N = 36;
    const rot = this._time * 0.16;
    ctx.fillStyle = this._rgrad(ctx, 'ffbody', cx - baseR * 0.25, cy - baseR * 0.28, baseR * 0.1, cx, cy, baseR * 2.4, [
      0, pal.metalHi, 0.24, ac, 0.62, pal.metalDark, 1, '#020409',
    ]);

    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      const a0 = rot + (i / N) * Math.PI * 2;
      const aMid = rot + ((i + 0.5) / N) * Math.PI * 2;
      const a1 = rot + ((i + 1) / N) * Math.PI * 2;
      const band = this._spec36[i];
      const spikeR = baseR + band * minDim * 0.22 + (this._energy > 0.002 ? Math.sin(this._time * 4.2 + i * 0.9) * 3.5 * this._energy : 0);
      const troughR = baseR * (0.90 + band * 0.08);

      const x0 = cx + Math.cos(a0) * troughR;
      const y0 = cy + Math.sin(a0) * troughR;
      const xTip = cx + Math.cos(aMid) * spikeR;
      const yTip = cy + Math.sin(aMid) * spikeR;
      const x1 = cx + Math.cos(a1) * troughR;
      const y1 = cy + Math.sin(a1) * troughR;

      if (i === 0) ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(xTip, yTip, x1, y1);
    }
    ctx.closePath();
    ctx.fill();

    // Rim Specular Chrome Highlight & Tip Droplet Beads
    ctx.strokeStyle = pal.metalHi;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    for (let i = 0; i < N; i++) {
      const band = this._spec36[i];
      if (band < 0.08) continue;
      const aMid = rot + ((i + 0.5) / N) * Math.PI * 2;
      const tipR = baseR + band * minDim * 0.20;
      const tx = cx + Math.cos(aMid) * tipR;
      const ty = cy + Math.sin(aMid) * tipR;
      ctx.fillStyle = pal.metalHi;
      ctx.beginPath();
      ctx.arc(tx, ty, 1.6 + band * 2.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Inner Glossy Core Meniscus
    ctx.fillStyle = this._rgrad(ctx, 'ffcore', cx - baseR * 0.28, cy - baseR * 0.28, 4, cx, cy, baseR * 0.88, [
      0, 'rgba(255,255,255,0.68)', 0.28, 'rgba(255,255,255,0.10)', 1, 'rgba(0,0,0,0)',
    ]);
    ctx.beginPath();
    ctx.arc(cx, cy, baseR * 0.82, 0, Math.PI * 2);
    ctx.fill();

    this._drawCornerCaption(
      ctx, w,
      'ROSENSWEIG FERROFLUID HARMONIC CROWN',
      `36-POLE MAGNETIC FLUX  ·  CORR ${(this._corr >= 0 ? '+' : '')}${this._corr.toFixed(2)}`,
      ac
    );
    this._drawBottomPills(ctx, w, h, PHEN_FERRO_PALS, this.ferroPal, 'ferroPal', ac);
  }

  /* ========================================================================
     2. HIGH-VOLTAGE TESLA PLASMA SPHERE — LICHTENBERG NOBLE-GAS ARCS
     ======================================================================== */
  _drawTeslaPlasma(ctx, w, h, data) {
    const pal = PHEN_TESLA_PALS[this.teslaPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.arcMid;

    ctx.fillStyle = this._rgrad(ctx, 'tpbg', w * 0.5, h * 0.46, 18, w * 0.5, h * 0.46, Math.max(w, h) * 0.72, [
      0, pal.bg0, 1, pal.bg1,
    ]);
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5, cy = h * 0.46;
    const R = Math.min(w, h) * 0.35;
    const coreR = R * (0.12 + this._bass * 0.045);

    // Pedestal Ceramic Collar Beneath Sphere
    ctx.fillStyle = '#090d16';
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.34, cy + R * 0.94);
    ctx.lineTo(cx + R * 0.34, cy + R * 0.94);
    ctx.lineTo(cx + R * 0.46, h);
    ctx.lineTo(cx - R * 0.46, h);
    ctx.closePath();
    ctx.fill();

    // Borosilicate Sphere Interior Noble-Gas Glow
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = this._rgrad(ctx, 'tpgas', cx, cy, coreR * 0.4, cx, cy, R, [
      0, pal.core1, 0.25, pal.arcOuter, 0.82, 'rgba(6, 8, 22, 0.35)', 1, 'rgba(120, 200, 255, 0.16)',
    ]);
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

    // 24 Articulated Lichtenberg Plasma Filaments Driven by 24 Spectral Bands
    const nArcs = 24;
    for (let i = 0; i < nArcs; i++) {
      const band = this._spec24[i];
      const baseAng = (i / nArcs) * Math.PI * 2 + Math.sin(this._time * 0.55 + i) * 0.16 + this._time * 0.12;
      const reach = R * (0.28 + band * 0.71);
      if (band < 0.004 && this._energy < 0.002) continue;

      const segs = 9;
      // Outer plasma sheath + bright ionized core
      for (let pass = 0; pass < 2; pass++) {
        ctx.strokeStyle = pass === 0 ? pal.arcOuter : (band > 0.52 ? pal.arcCore : ac);
        ctx.lineWidth = pass === 0 ? (3.2 + band * 4.5) : (1.1 + band * 1.8);
        ctx.beginPath();
        let lx = cx + Math.cos(baseAng) * coreR * 0.85;
        let ly = cy + Math.sin(baseAng) * coreR * 0.85;
        ctx.moveTo(lx, ly);

        for (let s = 1; s <= segs; s++) {
          const u = s / segs;
          const r = coreR + (reach - coreR) * u;
          const wriggle = Math.sin(u * 8.5 - this._time * 9.5 + i * 2.3) * (0.14 * (1 - u * 0.45)) * (0.35 + band);
          const ang = baseAng + wriggle;
          lx = cx + Math.cos(ang) * r;
          ly = cy + Math.sin(ang) * r;
          ctx.lineTo(lx, ly);

          // High-frequency corona fork at 65% radius
          if (pass === 1 && s === 6 && band > 0.28) {
            const fAng = ang + (i % 2 ? 0.32 : -0.32);
            const fR = Math.min(R * 0.98, r + R * 0.22 * band);
            ctx.moveTo(lx, ly);
            ctx.lineTo(cx + Math.cos(fAng) * fR, cy + Math.sin(fAng) * fR);
            ctx.moveTo(lx, ly);
          }
        }
        ctx.stroke();
      }

      // Glowing Capacitive Contact Pad where filament kisses the inner glass wall
      if (reach > R * 0.84) {
        const endAng = baseAng + Math.sin(8.5 - this._time * 9.5 + i * 2.3) * 0.07 * (0.35 + band);
        const px = cx + Math.cos(endAng) * (R - 3);
        const py = cy + Math.sin(endAng) * (R - 3);
        ctx.fillStyle = pal.pad;
        ctx.beginPath();
        ctx.arc(px, py, 2.5 + band * 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(px, py, 1.4 + band * 2.0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Sympathetic Pointer Touch Arc when hovering near/inside glass sphere!
    if (this._ptrInside && this._energy > 0.005) {
      const dx = this._ptrX - cx, dy = this._ptrY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > 12 && dist < R * 1.35) {
        const tAng = Math.atan2(dy, dx);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        for (let s = 0; s <= 10; s++) {
          const u = s / 10;
          const r = coreR + (R - 3 - coreR) * u;
          const a = tAng + Math.sin(u * 10 - this._time * 14) * 0.08 * (1 - u);
          const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
          if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }

    // Central High-Frequency Thorium Electrode Core
    ctx.fillStyle = this._rgrad(ctx, 'tpcore', cx, cy, 2, cx, cy, coreR * 1.45, [
      0, pal.core0, 0.45, pal.core1, 0.85, pal.core2, 1, 'rgba(0,0,0,0)',
    ]);
    ctx.beginPath();
    ctx.arc(cx, cy, coreR * 1.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Specular Borosilicate Glass Rim & Curved Studio Window Reflection
    ctx.strokeStyle = pal.glass;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(cx, cy, R - 7, -Math.PI * 0.78, -Math.PI * 0.46);
    ctx.stroke();

    this._drawCornerCaption(
      ctx, w,
      'HIGH-VOLTAGE TESLA NOBLE-GAS PLASMA SPHERE',
      '24 HARMONIC CORONA FILAMENTS  ·  MOVE CURSOR OVER GLASS TO DRAW ARC',
      ac
    );
    this._drawBottomPills(ctx, w, h, PHEN_TESLA_PALS, this.teslaPal, 'teslaPal', ac);
  }

  /* ========================================================================
     3. FARADAY STANDING-WAVE WATER DISH — BESSEL CYMATIC CAUSTICS
     ======================================================================== */
  _drawCymaticWater(ctx, w, h, data) {
    const pal = PHEN_CYMATIC_PALS[this.cymaticPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.accent;

    ctx.fillStyle = this._rgrad(ctx, 'cwbg', w * 0.5, h * 0.46, 20, w * 0.5, h * 0.46, Math.max(w, h) * 0.7, [
      0, pal.bg0, 1, pal.bg1,
    ]);
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5, cy = h * 0.46;
    const R = Math.min(w, h) * 0.36;

    // Machined Brushed Laboratory Transducer Ring Bezel
    ctx.strokeStyle = pal.bezel;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(cx, cy, R + 7, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = this._rgrad(ctx, 'cwdish', cx, cy, 8, cx, cy, R, [
      0, pal.dish, 0.85, pal.bg0, 1, '#020408',
    ]);
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();

    // Derive Azimuthal Symmetry Mode m (3..10) & Radial Wavenumber from Live Pitch / Spectrum
    const pitchHz = data?.pitch?.freq || 0;
    const mSym = pitchHz > 55 ? (3 + (Math.round(Math.log2(pitchHz / 55) * 3) % 7)) : (4 + ((this._mid * 6) | 0));
    const amp = this._energy;

    // 18 Concentric Standing-Wave Interference Rings Modulated by Azimuthal Bessel Mode
    for (let rIdx = 1; rIdx <= 18; rIdx++) {
      const u = rIdx / 19;
      const band = this._spec24[rIdx];
      const baseRingR = u * R * 0.94;
      const waveDisp = amp > 0.0015
        ? (band * 13 + this._bass * 6) * Math.cos(u * Math.PI * 5 - this._time * 4.2)
        : 0;

      ctx.strokeStyle = rIdx % 2 === 0 ? pal.crest : ac;
      ctx.globalAlpha = 0.22 + band * 0.72;
      ctx.lineWidth = 1.1 + band * 2.1;
      ctx.beginPath();
      for (let s = 0; s <= 72; s++) {
        const idx = s % 72;
        const c = PHEN_COS72[idx], sn = PHEN_SIN72[idx];
        const theta = (idx / 72) * Math.PI * 2;
        const nodal = Math.cos(mSym * theta + this._time * 0.6) * waveDisp;
        const harm2 = Math.sin((mSym * 2) * theta - this._time * 1.1) * (this._high * 5.5 * u);
        const rr = Math.max(4, baseRingR + nodal + harm2);
        const px = cx + c * rr, py = cy + sn * rr;
        if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Radial Caustic Nodal Spokes
    if (this._energy > 0.01) {
      ctx.strokeStyle = pal.trough;
      ctx.lineWidth = 1.3;
      const spokes = mSym * 2;
      for (let k = 0; k < spokes; k++) {
        const a = (k / spokes) * Math.PI * 2 + this._time * 0.6 / mSym;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * (R * 0.08), cy + Math.sin(a) * (R * 0.08));
        ctx.lineTo(cx + Math.cos(a) * (R * 0.93), cy + Math.sin(a) * (R * 0.93));
        ctx.stroke();
      }
    }

    // Outer Meniscus Glass Rim Highlight
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();

    const pNote = (pitchHz > 30 && data?.pitch?.label) ? `${data.pitch.label} (${pitchHz.toFixed(1)} Hz)` : 'BROADBAND';
    this._drawCornerCaption(
      ctx, w,
      'FARADAY STANDING-WAVE CYMATIC WATER VESSEL',
      `BESSEL MODE m=${mSym}  ·  FUNDAMENTAL: ${pNote}`,
      ac
    );
    this._drawBottomPills(ctx, w, h, PHEN_CYMATIC_PALS, this.cymaticPal, 'cymaticPal', ac);
  }

  /* ========================================================================
     4. PLANETARY AURORA MAGNETOSPHERE — 557.7nm ARCTIC FJORD CURTAINS
     ======================================================================== */
  _drawAuroraMagnetosphere(ctx, w, h, data) {
    const pal = PHEN_AURORA_PALS[this.auroraPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.curtLow;
    const horY = h * 0.68;

    // Sub-Arctic Night Sky
    ctx.fillStyle = this._lgrad(ctx, 'aubg', 0, 0, 0, horY, [
      0, pal.sky0, 0.58, pal.sky1, 1, pal.sky2,
    ]);
    ctx.fillRect(0, 0, w, horY);

    // Pinpoint Polar Stars
    for (let i = 0; i < this._starCount; i++) {
      const sy = this._sy[i] * horY * 0.88;
      const sx = this._sx[i] * w;
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(this._time * 1.1 + this._sph[i]));
      ctx.globalAlpha = tw * 0.78;
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(sx, sy, this._ssz[i], this._ssz[i]);
    }
    ctx.globalAlpha = 1;

    // 2 Layered 64-Ray Geomagnetic Aurora Curtains Across Sky
    for (let layer = 0; layer < 2; layer++) {
      const baseY = horY * (layer === 0 ? 0.56 : 0.40);
      const rayCol = layer === 0 ? ac : pal.curtTop;
      for (let i = 0; i < 64; i++) {
        const u = i / 63;
        const band = this._spec64[i];
        const fold = Math.sin(u * 7.5 + this._time * (0.45 + layer * 0.2) + layer * 1.8) * 34;
        const sway = Math.cos(u * 13.0 - this._time * 0.32) * 18;
        const x = w * (0.04 + u * 0.92) + sway * 0.5;
        const yBot = baseY + fold + Math.sin(u * Math.PI) * 24;
        const rayH = 26 + band * horY * (layer === 0 ? 0.48 : 0.36);

        ctx.globalAlpha = (0.14 + band * 0.62) * (layer === 0 ? 1 : 0.72);
        ctx.fillStyle = rayCol;
        ctx.fillRect(x - (w / 72), yBot - rayH, (w / 52), rayH);
        if (band > 0.12) {
          ctx.fillStyle = '#ffffff';
          ctx.globalAlpha = band * 0.42;
          ctx.fillRect(x - (w / 80), yBot - 5, (w / 58), 5);
        }
      }
    }
    ctx.globalAlpha = 1;

    // Snow-Dusted Fjord Mountain Silhouette
    ctx.fillStyle = pal.mtn;
    ctx.beginPath();
    ctx.moveTo(0, horY);
    for (let k = 0; k <= 32; k++) {
      const u = k / 32;
      const ridge = Math.abs(Math.sin(u * 5.2 + 0.4)) * 58 + Math.abs(Math.cos(u * 11.3)) * 22;
      ctx.lineTo(u * w, horY - ridge * (0.35 + Math.sin(u * Math.PI) * 0.85));
    }
    ctx.lineTo(w, horY);
    ctx.closePath();
    ctx.fill();

    // Fjord Water Mirror Reflection
    ctx.fillStyle = this._lgrad(ctx, 'aufjord', 0, horY, 0, h, [
      0, pal.sky2, 0.5, pal.sky1, 1, pal.sky0,
    ]);
    ctx.fillRect(0, horY, w, h - horY);

    for (let i = 0; i < 64; i += 2) {
      const u = i / 63;
      const band = this._spec64[i];
      const x = w * (0.04 + u * 0.92);
      const reflH = 14 + band * (h - horY) * 0.72;
      ctx.globalAlpha = 0.08 + band * 0.28;
      ctx.fillStyle = ac;
      ctx.fillRect(x - 6, horY + 3, 14, reflH);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(0, horY, w, 1.2);

    this._drawCornerCaption(
      ctx, w,
      'PLANETARY MAGNETOSPHERE AURORA BOREALIS',
      '64 GEOMAGNETIC FIELD-LINE CURTAINS  ·  FJORD WATER REFLECTION',
      ac
    );
    this._drawBottomPills(ctx, w, h, PHEN_AURORA_PALS, this.auroraPal, 'auroraPal', ac);
  }

  /* ========================================================================
     5. RELATIVISTIC CLOUD CHAMBER — PAIR-PRODUCTION & IONIZATION TRACKS
     ======================================================================== */
  _drawQuantumChamber(ctx, w, h, data) {
    const pal = PHEN_CHAMBER_PALS[this.chamberPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.eMinus;

    ctx.fillStyle = this._rgrad(ctx, 'qcbg', w * 0.5, h * 0.48, 18, w * 0.5, h * 0.48, Math.max(w, h) * 0.72, [
      0, pal.bg0, 1, pal.bg1,
    ]);
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.475;
    const chamberR = Math.min(w * 0.43, h * 0.41);
    const scale = chamberR * 0.88;

    // 1. Machined Pressurized Wilson Chamber Outer Housing & Clamping Bolts
    ctx.save();
    const bezelG = ctx.createLinearGradient(cx - chamberR, cy - chamberR, cx + chamberR, cy + chamberR);
    bezelG.addColorStop(0, '#475569');
    bezelG.addColorStop(0.28, '#1e293b');
    bezelG.addColorStop(0.62, '#334155');
    bezelG.addColorStop(1, '#0b111c');
    ctx.beginPath();
    ctx.arc(cx, cy, chamberR * 1.075, 0, Math.PI * 2);
    ctx.fillStyle = bezelG;
    ctx.fill();
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.24)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 12 radial stainless-steel chamber viewport flange bolts
    for (let b = 0; b < 12; b++) {
      const ba = (b / 12) * Math.PI * 2 + 0.13;
      const bx = cx + Math.cos(ba) * chamberR * 1.038;
      const by = cy + Math.sin(ba) * chamberR * 1.038;
      ctx.beginPath();
      ctx.arc(bx, by, Math.max(2.6, chamberR * 0.015), 0, Math.PI * 2);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Chilled Black Velvet Condensation Plate Interior (clipped cleanly to viewport glass)
    ctx.beginPath();
    ctx.arc(cx, cy, chamberR, 0, Math.PI * 2);
    const plateG = ctx.createRadialGradient(cx, cy, chamberR * 0.05, cx, cy, chamberR);
    plateG.addColorStop(0, '#070c16');
    plateG.addColorStop(0.76, '#04070e');
    plateG.addColorStop(1, '#020408');
    ctx.fillStyle = plateG;
    ctx.fill();
    ctx.clip();

    // Dual Collimated Side-Lamp Tyndall Illumination Cones (illuminating supersaturated alcohol mist)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const side of [-1, 1]) {
      const lx = cx + side * chamberR * 1.05;
      const lampG = ctx.createRadialGradient(lx, cy, 4, cx + side * chamberR * 0.15, cy, chamberR * 1.35);
      lampG.addColorStop(0, side < 0 ? 'rgba(186, 230, 253, 0.16)' : 'rgba(254, 243, 199, 0.12)');
      lampG.addColorStop(0.45, 'rgba(56, 189, 248, 0.045)');
      lampG.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = lampG;
      ctx.fillRect(cx - chamberR, cy - chamberR, chamberR * 2, chamberR * 2);
    }
    ctx.restore();

    // Precision Optical Calibration Grid, Concentric B-Field Reticle & Fiducial Crosses
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 0.85;
    for (let r = 1; r <= 4; r++) {
      ctx.beginPath();
      ctx.arc(cx, cy, (chamberR * r) / 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Fine angular radial spokes (every 30 deg)
    ctx.globalAlpha = 0.45;
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * chamberR * 0.25, cy + Math.sin(a) * chamberR * 0.25);
      ctx.lineTo(cx + Math.cos(a) * chamberR, cy + Math.sin(a) * chamberR);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Fiducial photographic measurement crosses (+) on the chilled dark plate
    const stepF = Math.max(58, Math.round(chamberR * 0.32));
    for (let gx = cx - stepF * 3; gx <= cx + stepF * 3; gx += stepF) {
      for (let gy = cy - stepF * 3; gy <= cy + stepF * 3; gy += stepF) {
        if ((gx - cx) * (gx - cx) + (gy - cy) * (gy - cy) > (chamberR * 0.88) ** 2) continue;
        ctx.beginPath();
        ctx.moveTo(gx - 4.5, gy); ctx.lineTo(gx + 4.5, gy);
        ctx.moveTo(gx, gy - 4.5); ctx.lineTo(gx, gy + 4.5);
        ctx.stroke();
      }
    }

    // 2. Drifting Supersaturated Isopropyl Alcohol Vapor Mist & Convection Wisps
    for (let i = 0; i < 64; i++) {
      const band = this._spec64[i];
      const angle = this._sx[i] * Math.PI * 2 + this._time * 0.06 * ((i % 2) ? 1 : -1);
      const rad = Math.sqrt(this._sy[i]) * chamberR * 0.94;
      const mx = cx + Math.cos(angle) * rad + Math.sin(this._time * 0.5 + i) * 6;
      const my = cy + Math.sin(angle) * rad + Math.cos(this._time * 0.4 + i) * 5;
      const dR = 0.9 + band * 2.1;
      ctx.fillStyle = pal.mist;
      ctx.globalAlpha = 0.22 + band * 0.45;
      ctx.beginPath();
      ctx.arc(mx, my, dR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 3. Silky-Smooth High-Resolution Relativistic e-/e+ Pair-Production Spirals
    // Physically accurate tangent-emergent Bethe-Bloch cyclotron trajectories sampled at
    // 72 segments per full revolution (zero polygon facets or boxy kinks!)
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = 0; i < this._trkCount; i++) {
      const amp = this._trkAmp[i];
      if (amp < 0.015) continue;

      const ang0 = this._trkAng[i] + this._time * 0.095 * this._trkChir[i];
      const vtxR = scale * (0.10 + (i % 5) * 0.135);
      const vx = cx + Math.cos(ang0) * vtxR;
      const vy = cy + Math.sin(ang0) * vtxR;

      // Subtle gamma-ray conversion spark flash at pair-production vertex
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = pal.alpha;
      ctx.globalAlpha = Math.min(0.85, amp * 0.9);
      ctx.beginPath();
      ctx.arc(vx, vy, 1.8 + amp * 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Twin opposite-chirality electron (e-) & positron (e+) Bethe-Bloch spirals
      // Both tracks emerge strictly TANGENT to incoming photon direction ang0, then curve
      // in opposite Lorentz-force directions as radiative energy loss shrinks Larmor radius!
      for (let pair = -1; pair <= 1; pair += 2) {
        const col = pair < 0 ? ac : pal.ePlus;
        const turns = 1.65 + amp * 2.35; // 1.65 to 4.0 full revolutions
        const totalAngle = turns * Math.PI * 2;
        const steps = Math.max(120, Math.min(280, Math.round(turns * 72))); // 72 segments per 360 deg!
        const R0 = scale * (0.085 + amp * 0.195) * (pair < 0 ? 1.0 : 0.88);
        const decay = 0.56 + (i % 4) * 0.08; // smooth Bethe-Bloch momentum decay rate

        // Integrate smooth tangent-continuous cyclotron curve with decaying curvature radius
        let px = vx;
        let py = vy;
        const dTheta = totalAngle / steps;
        const ptsX = [];
        const ptsY = [];
        ptsX.push(px);
        ptsY.push(py);
        for (let s = 1; s <= steps; s++) {
          const u = s / steps;
          const curR = R0 * Math.exp(-u * decay * turns);
          const heading = ang0 + pair * (s - 0.5) * dTheta;
          const ds = curR * dTheta;
          px += Math.cos(heading) * ds;
          py += Math.sin(heading) * ds;
          ptsX.push(px);
          ptsY.push(py);
        }

        // Pass A: Soft supersaturated vapor condensation halo
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = col;
        ctx.globalAlpha = Math.min(0.32, amp * 0.30);
        ctx.lineWidth = 4.4 + amp * 2.6;
        ctx.beginPath();
        ctx.moveTo(ptsX[0], ptsY[0]);
        for (let s = 1; s < ptsX.length; s++) ctx.lineTo(ptsX[s], ptsY[s]);
        ctx.stroke();

        // Pass B: Razor-smooth luminous ionized track core
        ctx.strokeStyle = col;
        ctx.globalAlpha = Math.min(0.95, 0.28 + amp * 0.78);
        ctx.lineWidth = 1.15 + amp * 1.15;
        ctx.beginPath();
        ctx.moveTo(ptsX[0], ptsY[0]);
        for (let s = 1; s < ptsX.length; s++) ctx.lineTo(ptsX[s], ptsY[s]);
        ctx.stroke();

        // Pass C: Crisp incandescent white-vapor micro-droplet beading along track
        ctx.fillStyle = '#f8fafc';
        const beadStep = Math.max(4, Math.floor(steps / 32));
        for (let s = 2; s < ptsX.length; s += beadStep) {
          const fade = 1 - (s / ptsX.length) * 0.65;
          ctx.globalAlpha = Math.min(0.88, amp * 0.85 * fade);
          const br = 0.85 + (s % 3 === 0 ? 0.55 : 0) * amp;
          ctx.beginPath();
          ctx.arc(ptsX[s], ptsY[s], br, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 4. Heavy Straight Ionizing Alpha-Particle Recoil Streaks from Left Emitter Needle
      if (i % 3 === 0 && amp > 0.14) {
        const srcX = cx - chamberR * 0.90;
        const srcY = cy + Math.sin(i * 1.7) * chamberR * 0.04;
        const spread = ((i / this._trkCount) - 0.5) * 1.15 + Math.sin(this._time * 0.4 + i) * 0.08;
        const len = chamberR * (0.38 + amp * 0.95);
        const ex = srcX + Math.cos(spread) * len;
        const ey = srcY + Math.sin(spread) * len;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        // Soft dense alpha cloud sheath
        ctx.strokeStyle = pal.alpha;
        ctx.globalAlpha = amp * 0.28;
        ctx.lineWidth = 5.5;
        ctx.beginPath();
        ctx.moveTo(srcX, srcY);
        ctx.lineTo(ex, ey);
        ctx.stroke();

        // Bright thick dense ionization core
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = Math.min(0.92, amp * 0.88);
        ctx.lineWidth = 1.9;
        ctx.beginPath();
        ctx.moveTo(srcX, srcY);
        ctx.lineTo(ex, ey);
        ctx.stroke();

        // Bragg peak burst at stopping range tip
        ctx.fillStyle = pal.alpha;
        ctx.globalAlpha = amp * 0.82;
        ctx.beginPath();
        ctx.arc(ex, ey, 2.2 + amp * 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Subtle Radioactive Source Pin Needle Mounted on Left Chamber Wall
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(cx - chamberR, cy - 3, chamberR * 0.10, 6);
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(cx - chamberR * 0.90, cy, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // Subtle Anti-Reflective Curved Glass Specular Rim Inside Chamber
    const glassG = ctx.createRadialGradient(cx - chamberR * 0.28, cy - chamberR * 0.32, chamberR * 0.1, cx, cy, chamberR);
    glassG.addColorStop(0, 'rgba(255, 255, 255, 0.055)');
    glassG.addColorStop(0.62, 'rgba(255, 255, 255, 0.01)');
    glassG.addColorStop(0.93, 'rgba(0, 0, 0, 0.18)');
    glassG.addColorStop(1, 'rgba(0, 0, 0, 0.55)');
    ctx.fillStyle = glassG;
    ctx.fillRect(cx - chamberR, cy - chamberR, chamberR * 2, chamberR * 2);
    ctx.restore();

    // Crisp inner glass viewport chamfer ring
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.28)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, chamberR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;

    this._drawCornerCaption(
      ctx, w,
      'WILSON SUPERSATURATED RELATIVISTIC CLOUD CHAMBER',
      'SMOOTH BETHE-BLOCH e⁻/e⁺ PAIR-PRODUCTION SPIRALS  ·  B = 1.85 TESLA',
      ac
    );
    this._drawBottomPills(ctx, w, h, PHEN_CHAMBER_PALS, this.chamberPal, 'chamberPal', ac);
  }

  /* ========================================================================
     6. GARGANTUA RELATIVISTIC ACCRETION DISK — GRAVITATIONAL LENSING
     ======================================================================== */
  _drawBlackHoleLensing(ctx, w, h, data) {
    const pal = PHEN_BH_PALS[this.bhPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.mid;

    ctx.fillStyle = this._rgrad(ctx, 'bhbg', w * 0.5, h * 0.47, 16, w * 0.5, h * 0.47, Math.max(w, h) * 0.75, [
      0, pal.bg0, 1, pal.bg1,
    ]);
    ctx.fillRect(0, 0, w, h);

    // Background Starfield
    for (let i = 0; i < this._starCount; i++) {
      ctx.fillStyle = 'rgba(248, 250, 252, 0.55)';
      ctx.fillRect(this._sx[i] * w, this._sy[i] * h, this._ssz[i], this._ssz[i]);
    }

    const cx = w * 0.5, cy = h * 0.47;
    const rs = Math.min(w, h) * (0.115 + this._bass * 0.018);
    const tilt = -0.18 + this._balance * 0.22;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tilt);

    // Relativistic Polar Jets Driven by Sub-Bass
    if (this._bass > 0.01 || this._energy > 0.01) {
      const jetLen = rs * (2.2 + this._bass * 3.4);
      ctx.fillStyle = pal.jet;
      ctx.beginPath();
      ctx.moveTo(-rs * 0.16, 0); ctx.lineTo(-rs * 0.52, -jetLen); ctx.lineTo(rs * 0.52, -jetLen); ctx.lineTo(rs * 0.16, 0);
      ctx.moveTo(-rs * 0.16, 0); ctx.lineTo(-rs * 0.52, jetLen); ctx.lineTo(rs * 0.52, jetLen); ctx.lineTo(rs * 0.16, 0);
      ctx.fill();
    }

    // Upper & Lower Gravitationally Lensed Halo (Far Side of Disk Bent Over Event Horizon!)
    for (let k = 0; k < 18; k++) {
      const band = this._spec36[k * 2];
      const hr = rs * (1.10 + (k / 18) * 0.65);
      ctx.strokeStyle = k < 5 ? pal.hot : ac;
      ctx.globalAlpha = 0.16 + band * 0.65;
      ctx.lineWidth = 1.4 + band * 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, hr, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Event Horizon Shadow Core + Razor-Sharp Photon Sphere Ring
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#010103';
    ctx.beginPath();
    ctx.arc(0, 0, rs, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = pal.hot;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, rs * 1.03, 0, Math.PI * 2);
    ctx.stroke();

    // Foreground Equatorial Accretion Disk (32 Log-Frequency Rings with Relativistic Doppler Beaming)
    for (let i = 0; i < 32; i++) {
      const u = i / 31;
      const band = this._spec64[i * 2];
      const rx = rs * (1.28 + u * 2.55);
      const ry = rx * 0.21;
      // Approaching left side Doppler-boosted brighter
      ctx.strokeStyle = i < 7 ? pal.hot : (i < 19 ? ac : pal.outer);
      ctx.globalAlpha = 0.20 + band * 0.74;
      ctx.lineWidth = 1.5 + band * 2.6;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, -0.12, Math.PI + 0.12);
      ctx.stroke();

      // Doppler beaming hot arc on approaching limb
      if (band > 0.08) {
        ctx.strokeStyle = pal.doppler;
        ctx.globalAlpha = band * 0.72;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, Math.PI * 0.62, Math.PI * 1.04);
        ctx.stroke();
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    this._drawCornerCaption(
      ctx, w,
      'KERR RELATIVISTIC BLACK HOLE & PHOTON RING',
      '32 DOPPLER-BEAMED ACCRETION HARMONIC ORBITS  ·  GRAVITATIONAL LENSING',
      ac
    );
    this._drawBottomPills(ctx, w, h, PHEN_BH_PALS, this.bhPal, 'bhPal', ac);
  }

  /* ========================================================================
     7. STARLING MURMURATION TWILIGHT FLOCK — 240-BIRD SOA VORTEX RIBBON
     ======================================================================== */
  _drawMurmuration(ctx, w, h, data) {
    const pal = PHEN_MURM_PALS[this.murmPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.birdHi;
    const horY = h * 0.74;

    ctx.fillStyle = this._lgrad(ctx, 'mmbg', 0, 0, 0, horY, [
      0, pal.sky0, 0.45, pal.sky1, 0.80, pal.sky2, 1, pal.sky3,
    ]);
    ctx.fillRect(0, 0, w, horY);

    // Low Horizon Twilight Sun Glow
    const sunX = w * (0.5 + this._balance * 0.18);
    ctx.fillStyle = this._rgrad(ctx, 'mmsun', w * 0.5, horY, 8, w * 0.5, horY, w * 0.35, [
      0, pal.sky3, 0.35, 'rgba(251, 146, 60, 0.25)', 1, 'rgba(0,0,0,0)',
    ]);
    ctx.fillRect(0, horY - w * 0.35, w, w * 0.35);

    // Estuary Water Horizon + Distant Reed Headland
    ctx.fillStyle = this._lgrad(ctx, 'mmwat', 0, horY, 0, h, [
      0, pal.water0, 1, pal.water1,
    ]);
    ctx.fillRect(0, horY, w, h - horY);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(0, horY, w, 1.2);

    // Update 240 Starlings (Cohesive Lissajous Vortex Attractor Modulated by Audio, Decays Smoothly on Silence)
    const activeMotion = 0.18 + this._energy * 1.45;
    const attX = 0.5 + Math.sin(this._time * 0.55) * 0.24 + this._balance * 0.16;
    const attY = 0.36 + Math.cos(this._time * 0.41) * 0.13 - this._bass * 0.06;
    const dt = this._dt;

    for (let i = 0; i < this._birdCount; i++) {
      const band = this._spec64[i & 63];
      const ph = this._bPhase[i];
      // Ribbon stream offset along flock spine
      const ribbonT = (i / this._birdCount - 0.5) * 2.2;
      const tx = attX + Math.cos(this._time * 0.7 + ribbonT * 1.6) * (0.14 + band * 0.10);
      const ty = attY + Math.sin(this._time * 0.9 + ribbonT * 1.9) * (0.09 + this._mid * 0.08);

      let vx = this._bvx[i] + (tx - this._bx[i]) * (1.8 + activeMotion) * dt;
      let vy = this._bvy[i] + (ty - this._by[i]) * (1.8 + activeMotion) * dt;
      // Swirl curl component
      vx += -(this._by[i] - attY) * 0.55 * dt * activeMotion;
      vy += (this._bx[i] - attX) * 0.38 * dt * activeMotion;

      const damp = Math.exp(-dt * 2.2);
      vx *= damp;
      vy *= damp;
      this._bvx[i] = vx;
      this._bvy[i] = vy;
      this._bx[i] = Math.max(0.05, Math.min(0.95, this._bx[i] + vx * dt * 2.8));
      this._by[i] = Math.max(0.08, Math.min(0.68, this._by[i] + vy * dt * 2.8));

      const px = this._bx[i] * w;
      const py = this._by[i] * h;
      const bank = Math.atan2(vy, vx);
      const flap = Math.sin(this._time * (7.5 + this._energy * 8) + ph) * (3.5 + band * 4.5);
      const span = 5.2 + (i % 3) * 1.4;

      // Crisp V-wing Starling Silhouette
      const c = Math.cos(bank), s = Math.sin(bank);
      ctx.strokeStyle = band > 0.52 ? ac : pal.bird;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(px - s * span - c * 2, py + c * span - flap);
      ctx.lineTo(px + c * 3, py + s * 3);
      ctx.lineTo(px + s * span - c * 2, py - c * span - flap);
      ctx.stroke();

      // Subtle Estuary Water Reflection for Low-Flying Starlings
      if (i % 3 === 0) {
        const ry = horY + (horY - py) * 0.36;
        if (ry < h - 44) {
          ctx.fillStyle = 'rgba(15, 23, 42, 0.36)';
          ctx.fillRect(px - 3, ry, 6, 1.5);
        }
      }
    }

    this._drawCornerCaption(
      ctx, w,
      'STARLING MURMURATION ESTUARY VORTEX',
      `240-AGENT COHESIVE FLOCK  ·  STEREO TILT ${(sunX / w * 100 - 50).toFixed(0)}%`,
      ac
    );
    this._drawBottomPills(ctx, w, h, PHEN_MURM_PALS, this.murmPal, 'murmPal', ac);
  }

  /* ========================================================================
     8. SUPERSONIC SCHLIEREN MACH DIAMONDS — OPTICAL REFRACTIVE PLUME
     ======================================================================== */
  _drawSchlierenShock(ctx, w, h, data) {
    const pal = PHEN_SCHLIEREN_PALS[this.schlierenPal];
    const ac = this.accentColor ? this.accentColor.hex : pal.cell;

    ctx.fillStyle = this._lgrad(ctx, 'scbg', 0, 0, w, 0, [
      0, pal.bg1, 0.38, pal.bg0, 1, pal.bg1,
    ]);
    ctx.fillRect(0, 0, w, h);

    const cy = h * 0.47;
    const nozX = w * 0.14;
    const nozR = Math.min(w, h) * 0.082;

    // Optical Wind-Tunnel Schlieren Knife-Edge Striations
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.lineWidth = 1;
    for (let y = 36; y < h - 54; y += 22) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // De Laval Converging-Diverging Supersonic Rocket Nozzle Profile
    ctx.fillStyle = this._lgrad(ctx, 'scnoz', 0, cy - nozR * 1.4, 0, cy + nozR * 1.4, [
      0, '#1e293b', 0.35, pal.nozzle, 0.5, '#f8fafc', 0.7, '#334155', 1, '#0f172a',
    ]);
    ctx.beginPath();
    ctx.moveTo(0, cy - nozR * 1.25);
    ctx.lineTo(nozX * 0.52, cy - nozR * 0.68);
    ctx.lineTo(nozX, cy - nozR);
    ctx.lineTo(nozX, cy + nozR);
    ctx.lineTo(nozX * 0.52, cy + nozR * 0.68);
    ctx.lineTo(0, cy + nozR * 1.25);
    ctx.closePath();
    ctx.fill();

    // Supersonic Exhaust Plume Envelope & 8 Standing Mach Shock Diamonds
    const thrust = this._energy;
    const plumeLen = (w - nozX - 48) * (0.18 + thrust * 0.80);

    if (thrust > 0.002) {
      ctx.fillStyle = this._lgrad(ctx, 'scplume', nozX, cy, w * 0.9, cy, [
        0, pal.shock, 0.18, ac, 0.65, pal.plume, 1, 'rgba(0,0,0,0)',
      ]);
      ctx.globalAlpha = Math.min(0.85, 0.15 + thrust * 0.85);
      ctx.beginPath();
      ctx.moveTo(nozX, cy - nozR * 0.92);
      for (let s = 1; s <= 24; s++) {
        const u = s / 24;
        const env = nozR * (0.92 + Math.sin(u * Math.PI * 8) * 0.18 * (1 - u * 0.5) + u * 0.28 * this._high);
        ctx.lineTo(nozX + u * plumeLen, cy - env);
      }
      for (let s = 24; s >= 1; s--) {
        const u = s / 24;
        const env = nozR * (0.92 + Math.sin(u * Math.PI * 8) * 0.18 * (1 - u * 0.5) + u * 0.28 * this._high);
        ctx.lineTo(nozX + u * plumeLen, cy + env);
      }
      ctx.lineTo(nozX, cy + nozR * 0.92);
      ctx.closePath();
      ctx.fill();

      // Standing X-Shaped Oblique Shock Waves & Bright Mach Disks
      const nCells = 8;
      const cellW = plumeLen / nCells;
      for (let c = 0; c < nCells; c++) {
        const band = this._spec24[c * 2];
        const x0 = nozX + c * cellW;
        const xm = x0 + cellW * 0.5;
        const x1 = x0 + cellW;
        const hCell = nozR * (0.86 - (c / nCells) * 0.34) * (0.75 + band * 0.55);

        ctx.globalAlpha = (1 - c / (nCells + 1.5)) * Math.min(1, thrust * 1.4);
        ctx.fillStyle = c < 2 ? pal.shock : ac;
        ctx.beginPath();
        ctx.moveTo(x0 + 2, cy);
        ctx.lineTo(xm, cy - hCell * 0.68);
        ctx.lineTo(x1 - 2, cy);
        ctx.lineTo(xm, cy + hCell * 0.68);
        ctx.closePath();
        ctx.fill();

        // Crisp Prandtl-Meyer Oblique Shock Lines
        ctx.strokeStyle = pal.shock;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x0, cy - hCell);
        ctx.lineTo(x1, cy + hCell);
        ctx.moveTo(x0, cy + hCell);
        ctx.lineTo(x1, cy - hCell);
        ctx.stroke();
      }

      // Acoustic Shear-Layer Mach Wave Ripples Radiating Into Ambient Air
      ctx.strokeStyle = pal.plume;
      ctx.lineWidth = 1.2;
      for (let wIdx = 0; wIdx < 12; wIdx++) {
        const band = this._spec24[wIdx + 8];
        if (band < 0.06) continue;
        const wx = nozX + (wIdx / 12) * plumeLen;
        const len = 36 + band * 95;
        ctx.globalAlpha = band * 0.55;
        ctx.beginPath();
        ctx.moveTo(wx, cy - nozR * 1.1);
        ctx.lineTo(wx + len * 0.85, cy - nozR * 1.1 - len);
        ctx.moveTo(wx, cy + nozR * 1.1);
        ctx.lineTo(wx + len * 0.85, cy + nozR * 1.1 + len);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    const mach = thrust > 0.002 ? (1.05 + thrust * 2.45).toFixed(2) : '0.00';
    this._drawCornerCaption(
      ctx, w,
      'SUPERSONIC SCHLIEREN & STANDING MACH SHOCK DIAMONDS',
      `OPTICAL REFRACTIVE GRADIENT  ·  JET MACH ${mach}`,
      ac
    );
    this._drawBottomPills(ctx, w, h, PHEN_SCHLIEREN_PALS, this.schlierenPal, 'schlierenPal', ac);
  }
}
