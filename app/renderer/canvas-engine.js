import { dynamicsTuner } from './dynamics-tuner.js';
// Sonora — Zero-Allocation High-DPI 2D Acoustic, Mastering & Hardware Faceplate Engine
// Pre-allocated typed buffers eliminate GC pauses; inactive canvases shrink to 1x1 (0 wasted VRAM).

import { SonyDeckRenderer } from './sony-decks.js';
import { CarAudioDeckRenderer } from './car-audio-decks.js';
import { MasteringEqSuite } from './mastering-eq-suite.js';
import { LabSpectrometerSuite } from './lab-spectrometer-suite.js';
import { HeritageDspDecks } from './heritage-dsp-decks.js';
import { LabR128Suite } from './lab-r128-suite.js';
import { ambientBackdrop } from './ambient-backdrop.js';

// Module-level lazy registry for archived 2D suite constructors (including hifi8 & bench).
const _archivedSuiteCtors = Object.create(null);

// Precomputed 4096-entry 12-bit #rgb hex LUT: eliminates per-frame rgb(...) string allocations
export const HEX12_LUT = (() => {
  const arr = new Array(4096);
  for (let i = 0; i < 4096; i++) {
    arr[i] = `#${i.toString(16).padStart(3, '0')}`;
  }
  return arr;
})();

export function hex12(r, g, b) {
  const ri = r < 0 ? 0 : r > 255 ? 15 : (r >> 4);
  const gi = g < 0 ? 0 : g > 255 ? 15 : (g >> 4);
  const bi = b < 0 ? 0 : b > 255 ? 15 : (b >> 4);
  return HEX12_LUT[(ri << 8) | (gi << 4) | bi];
}

const PROQ_PTS = 256;
const PROQ_MIN_LOG = Math.log10(24);
const PROQ_MAX_LOG = Math.log10(20000);
const PROQ_EQ_FREQS = [60, 230, 910, 3600, 12000];
const SPEC_SPEED = 2;
const ZERO_EQ = Object.freeze([0, 0, 0, 0, 0]);
const SILK_PTS = 96;
const CHLADNI_COUNT = 3200;
const SPEC_MAP_NAMES = ['THERMAL', 'VIRIDIS', 'MAGMA', 'OKLAB OCEAN', 'MONO'];

export class SonoraCanvasEngine {
  static hasClassicArchive() {
    return !!SonoraCanvasEngine._classicArchiveInstalled;
  }

  static registerArchivedSuites(suiteConstructors) {
    if (!suiteConstructors || typeof suiteConstructors !== 'object') return 0;
    let added = 0;
    for (const [key, Ctor] of Object.entries(suiteConstructors)) {
      if (typeof Ctor === 'function') {
        _archivedSuiteCtors[key] = Ctor;
        added++;
      }
    }
    return added;
  }

  _ensureArchivedSuite(key) {
    if (this[key]) return this[key];
    const Ctor = _archivedSuiteCtors[key];
    if (typeof Ctor !== 'function') return null;
    const inst = new Ctor();
    if (this.showEqLine !== undefined) inst.showEqLine = !!this.showEqLine;
    if (this.isLight !== undefined && typeof inst.setTheme === 'function') {
      inst.setTheme(this.isLight, this.themeId || (this.isLight ? 'light' : 'dark'));
    }
    if (this.accentColor && typeof inst.setAccentColor === 'function') {
      inst.setAccentColor(this.accentColor);
    }
    if (this.vfdSubMode !== undefined && 'vfdSubMode' in inst) {
      inst.vfdSubMode = this.vfdSubMode;
    }
    if (this.onAction && 'onAction' in inst) inst.onAction = this.onAction;
    if (this.onEqDrag && 'onEqDrag' in inst) inst.onEqDrag = this.onEqDrag;
    if (this.onLimiterDrag && 'onLimiterDrag' in inst) inst.onLimiterDrag = this.onLimiterDrag;
    this[key] = inst;
    return inst;
  }

  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true });
    this.mode = 'silk';
    this.isLight = false;
    this.active = false;
    this.suspended = true;
    this.dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1.0), 4);
    this.w = 1;
    this.h = 1;
    this._dt = 0.01667;

    this.getEqGains = () => ZERO_EQ;
    this.getEqFreqs = () => PROQ_EQ_FREQS;
    this.getEqQs = () => [0.7, 1.0, 1.1, 1.0, 0.7];
    this.getTrackTitle = () => '';
    this.getVolume = () => 0.85;
    this.getLimiterCeiling = () => -1.0;
    this.getIsPlaying = () => false;

    // Active hardware deck, mastering & lab suites instantiated eagerly.
    this.sony = new SonyDeckRenderer();
    this.car = new CarAudioDeckRenderer();
    this.meq = new MasteringEqSuite();
    this.labSpec = new LabSpectrometerSuite();
    this.heritageDecks = new HeritageDspDecks();
    this.labR128 = new LabR128Suite();
    this.hifi8 = null;
    this.bench = null;

    // Archived 2D suites are registered via registerArchivedSuites() and instantiated on demand.
    this.aero = null;
    this.win = null;
    this.cls = null;
    this.alien = null;
    this.fallout = null;
    this.art = null;
    this.hokusai = null;
    this.wyland = null;
    this.phenomena = null;
    this.skunk = null;
    this.arch = null;
    this.retro = null;
    this.tele = null;
    this.bio = null;
    this.astro = null;
    this.net = null;
    this.geo = null;
    this.horo = null;
    this.mod = null;
    this.phys = null;
    this.cine = null;
    this.qcos = null;
    this.bio8 = null;
    this.arc8 = null;
    this.kin8 = null;
    this.auto8 = null;
    this.lit8 = null;
    this.ndsp = null;
    this.pcb = null;

    // Lazy scratch canvases (strictly 1x1 when dormant to save VRAM)
    this.specCanvas = document.createElement('canvas');
    this.specCanvas.width = 1;
    this.specCanvas.height = 1;
    this.specCtx = this.specCanvas.getContext('2d');
    this._specHead = 0;

    this.miniSpec = document.createElement('canvas');
    this.miniSpec.width = 1;
    this.miniSpec.height = 1;
    this.miniSpecCtx = this.miniSpec.getContext('2d');
    this._miniSpecHead = 0;

    this.crtCanvas = document.createElement('canvas');
    this.crtCanvas.width = 1;
    this.crtCanvas.height = 1;
    this.crtCtx = this.crtCanvas.getContext('2d');
    this.crtScopeGain = 1.8;

    // Shared static background cache for Pro-Q, MiniMeters, Technics VFD, Polar, Radar, Tonal
    this.staticCanvas = document.createElement('canvas');
    this.staticCanvas.width = 1;
    this.staticCanvas.height = 1;
    this.staticCtx = this.staticCanvas.getContext('2d');
    this._staticKey = '';

    // Zero-GC circular ring buffer for RGB Scrolling Waveforms (360 columns)
    this.maxWaveCols = 360;
    this.waveAmp = new Float32Array(this.maxWaveCols);
    this.waveBass = new Float32Array(this.maxWaveCols);
    this.waveMid = new Float32Array(this.maxWaveCols);
    this.waveHigh = new Float32Array(this.maxWaveCols);
    this.waveCursor = 0;
    this.waveLen = 0;

    // Pre-allocated 96-segment high-resolution Silk Ribbon buffers
    const sLen = SILK_PTS + 1;
    this.silkTopX = new Float32Array(sLen);
    this.silkTopY = new Float32Array(sLen);
    this.silkBotX = new Float32Array(sLen);
    this.silkBotY = new Float32Array(sLen);
    this.silkU = new Float32Array(sLen);
    this.silkEnv = new Float32Array(sLen);
    this.silkEnvPow = new Float32Array(sLen);
    this.silkBins = [new Float32Array(sLen), new Float32Array(sLen), new Float32Array(sLen)];
    for (let i = 0; i <= SILK_PTS; i++) {
      const u = i / SILK_PTS;
      const env = Math.sin(u * Math.PI);
      const up = Math.pow(u, 1.55);
      this.silkU[i] = u;
      this.silkEnv[i] = env;
      this.silkEnvPow[i] = Math.pow(env, 0.65);
      this.silkBins[0][i] = 2 + up * (150 - 2);
      this.silkBins[1][i] = 24 + up * (360 - 24);
      this.silkBins[2][i] = 80 + up * (720 - 80);
    }

    // Pre-allocated 256-point sub-bin interpolated Pro-Q & Tonal buffers
    this.proqPeaks = new Float32Array(PROQ_PTS);
    this.proqSmooth = new Float32Array(PROQ_PTS);
    this.proqPreY = new Float32Array(PROQ_PTS);
    this.proqX = new Float32Array(PROQ_PTS);
    this.proqY = new Float32Array(PROQ_PTS);
    this.proqPY = new Float32Array(PROQ_PTS);
    this.proqEqY = new Float32Array(PROQ_PTS);
    this.proqHz = new Float32Array(PROQ_PTS);
    this.proqTilt = new Float32Array(PROQ_PTS);
    this.proqExactBin = new Float32Array(PROQ_PTS);
    this.proqPreBin = new Float32Array(PROQ_PTS);
    for (let i = 0; i < PROQ_PTS; i++) {
      const u = i / (PROQ_PTS - 1);
      const hz = Math.pow(10, PROQ_MIN_LOG + u * (PROQ_MAX_LOG - PROQ_MIN_LOG));
      this.proqHz[i] = hz;
      this.proqTilt[i] = Math.max(0.75, Math.min(1.38, 1 + Math.log2(hz / 500) * 0.055));
    }
    this._proqEqKey = '';
    this._topPeaksIdx = new Int16Array(3);
    this._topPeaksVal = new Float32Array(3);

    this.pianoX0 = new Float32Array(88);
    this.pianoKW = new Float32Array(88);
    this.pianoBin = new Uint16Array(88);
    this.pianoLit = new Uint8Array(88);

    // MiniMeters precomputed LUTs
    this.mmMsBin = new Uint16Array(84);
    for (let i = 0; i < 84; i++) {
      this.mmMsBin[i] = (1 + Math.pow(i / 83, 1.75) * 380) | 0;
    }

    this.vfdBars = new Float32Array(31);
    this.vfdPeaks = new Float32Array(31);
    this.vfdBinLut = new Uint16Array(31);

    this.chromaRaw = new Float32Array(12);
    this.chromaSmooth = new Float32Array(12);
    this.chromaX = new Float32Array(12);
    this.chromaY = new Float32Array(12);

    // Polar Azimuth Stereo Goniometer (64 angular sectors)
    this.polarBins = 64;
    this.polarPeak = new Float32Array(64);
    this.polarRms = new Float32Array(64);
    this.polarScratchPk = new Float32Array(64);
    this.polarScratchSq = new Float32Array(64);
    this.polarScratchCnt = new Uint16Array(64);
    this.polarOutPhase = 0;

    // Tonal Balance 4-corridor state
    this.tonalBands = new Float32Array(4);

    // Broadcast Loudness Radar (120 sectors = 12s sweep)
    this.radarSectors = 120;
    this.radarLufs = new Float32Array(120);
    this.radarLufs.fill(-60);
    this.radarCursor = 0;

    // Chladni Cymatic Plate (3,200 pre-allocated quartz grains)
    this.chladniX = new Float32Array(CHLADNI_COUNT);
    this.chladniY = new Float32Array(CHLADNI_COUNT);
    this.chladniN = 3.0;
    this.chladniM = 5.0;
    let cSeed = 246813579;
    for (let i = 0; i < CHLADNI_COUNT; i++) {
      cSeed = (cSeed * 1664525 + 1013904223) >>> 0;
      this.chladniX[i] = ((cSeed & 0xffff) / 65535) * 2 - 1;
      cSeed = (cSeed * 1664525 + 1013904223) >>> 0;
      this.chladniY[i] = ((cSeed & 0xffff) / 65535) * 2 - 1;
    }

    // Analog VU spring-needle physics
    this.vuPosL = 0; this.vuVelL = 0;
    this.vuPosR = 0; this.vuVelR = 0;

    // Teenage Engineering platter angle
    this.reelAngle = 0;

    // Ridge Horizon pre-allocated pool (42 rows × 72 cols) + continuous dt Z-advection
    this.maxRidgeRows = 42;
    this.ridgeCols = 72;
    this.ridgePool = Array.from({ length: this.maxRidgeRows }, () => new Float32Array(this.ridgeCols));
    this.ridgeBinLut = new Float32Array(this.ridgeCols);
    this.ridgeWinLut = new Float32Array(this.ridgeCols);
    for (let i = 0; i < this.ridgeCols; i++) {
      const u = i / (this.ridgeCols - 1);
      this.ridgeBinLut[i] = 2 + Math.pow(u, 1.85) * 640;
      this.ridgeWinLut[i] = Math.pow(Math.sin(u * Math.PI), 0.45);
    }
    this.ridgeHead = 0;
    this.ridgeLen = 0;
    this.ridgePhase = 0;

    // Halo precomputed spoke LUTs
    this.haloSpokes = 96;
    this.haloBinOuter = new Float32Array(96);
    this.haloBinInner = new Float32Array(96);
    this.haloUnitCos = new Float32Array(96);
    this.haloUnitSin = new Float32Array(96);
    for (let i = 0; i < 96; i++) {
      const sym = i < 48 ? i / 48 : (96 - i) / 48;
      this.haloBinOuter[i] = 2 + Math.pow(sym, 1.55) * 520;
      this.haloBinInner[i] = 4 + Math.pow(sym, 1.45) * 400;
      const a = (i / 96) * Math.PI * 2;
      this.haloUnitCos[i] = Math.cos(a);
      this.haloUnitSin[i] = Math.sin(a);
    }

    this.silkPhase = 0;
    this.haloAngle = 0;

    // Start in 1x1 dormant state so no VRAM is wasted when audioMotion starts
    this.canvas.width = 1;
    this.canvas.height = 1;

    // Pro-Q Mastering Target Curve, Peak Callouts, Spectrum Grab, & Interactive Limiter Bar
    this.refTargetMode = 'off';
    this.showPeakCallouts = true;
    this.showEqLine = true;
    this.proqMsOverlay = false;
    this.accentColor = null;
    this.proqNormalize = false;
    this.proqHoverChip = -1;
    this.radarTargetIdx = 0; // 0: Spotify (-14), 1: Apple (-16), 2: Club (-8), 3: EBU (-23)
    this.radarHoverTarget = false;
    this.proqHoverBand = -1;
    this.proqDragBand = -1;
    this.proqHoverLimiter = false;
    this.proqDragLimiter = false;
    this.onEqDrag = null;      // (bandIdx, db, hz, q) => void
    this.onLimiterDrag = null; // (ceilingDb) => void
    this.onProqAction = null;  // (actionName) => void
    this._onAction = null;     // (actionName, param) => void
    this.smtcMeta = null;

    // Spectrogram Perceptual Color Maps & Mid/Side Channel Selection
    this.specMapIdx = 0;
    this.specChannelMode = 0; // 0: STEREO, 1: MID, 2: SIDE
    this._specLutMap = -1;
    this._specColJs = null;
    this._specColJs32 = null;
    this._specChips = [
      { x: 0, y: 0, w: 0, h: 0, act: 'specMap' },
      { x: 0, y: 0, w: 0, h: 0, act: 'specCh' },
    ];
    this._specHoverChip = -1;

    // Multi-Band Correlometer (16 / 32 / 64 log-spaced phase bands)
    this.monitorMode = 'stereo';
    this.corrBandCount = 32;
    this.corrBands = new Float32Array(64);
    this.corrHolds = new Float32Array(64);
    this.corrMidEnergy = new Float32Array(64);
    this.corrChips = Array.from({ length: 6 }, () => ({ x: 0, y: 0, w: 0, h: 0, act: '', param: 0 }));
    this.corrChipCount = 0;
    this.corrHoverChip = -1;

    // Euler Tonnetz Harmonic Lattice & 24-Triad Detector
    this.tonnetzShowBars = true;
    this.tonnetzTriadSmooth = new Float32Array(24);
    this.tonnetzNoteSmooth = new Float32Array(12);
    this.activeChordIdx = 0;
    this.tonnetzChip = { x: 0, y: 0, w: 0, h: 0 };
    this.tonnetzHoverChip = false;
  }

  _sampleFloat(arr, exactBin) {
    const maxIdx = arr.length - 1;
    const clamped = exactBin < 1 ? 1 : exactBin > maxIdx ? maxIdx : exactBin;
    const i0 = clamped | 0;
    const frac = clamped - i0;
    const v0 = arr[i0];
    const v1 = i0 < maxIdx ? arr[i0 + 1] : v0;
    return v0 + (v1 - v0) * frac;
  }

  needsStereoFreq() {
    return this.active && (
      this.mode === 'minimeters' ||
      this.mode === 'hw-seq711' ||
      this.mode === 'hw-seq333' ||
      this.mode === 'sony-seq711' ||
      this.mode === 'sony-seq333'
    );
  }

  needsWave() {
    if (!this.active) return false;
    return (
      this.mode === 'silk' ||
      this.mode === 'vectorscope' ||
      this.mode === 'scope' ||
      this.mode === 'minimeters' ||
      this.mode === 'teenage' ||
      this.mode === 'rgbwave' ||
      this.mode === 'polar' ||
      this.mode === 'crt' ||
      this.mode.startsWith('aero-') ||
      this.mode.startsWith('vista-') ||
      this.mode.startsWith('win8-') ||
      this.mode.startsWith('viz-') ||
      this.mode.startsWith('abs-') ||
      this.mode.startsWith('art-') ||
      this.mode.startsWith('ukiyo-') ||
      this.mode.startsWith('wyland-') ||
      this.mode.startsWith('alien-') ||
      this.mode.startsWith('fallout-') ||
      this.mode.startsWith('car-') ||
      this.mode.startsWith('hw-') ||
      this.mode.startsWith('sony-') ||
      this.mode.startsWith('arch-') ||
      this.mode.startsWith('retro-') ||
      this.mode.startsWith('phen-') ||
      this.mode.startsWith('skunk-') ||
      this.mode.startsWith('jet-') ||
      this.mode.startsWith('tele-') ||
      this.mode.startsWith('bio-') ||
      this.mode.startsWith('astro-') ||
      this.mode.startsWith('net-') ||
      this.mode.startsWith('geo-') ||
      this.mode.startsWith('horo-') ||
      this.mode.startsWith('mod-') ||
      this.mode.startsWith('phys-') ||
      this.mode.startsWith('meq-') ||
      this.mode.startsWith('hifi8-') ||
      this.mode.startsWith('cine-') ||
      this.mode.startsWith('qcos-') ||
      this.mode.startsWith('bio8-') ||
      this.mode.startsWith('arc8-') ||
      this.mode.startsWith('kin8-') ||
      this.mode.startsWith('auto8-') ||
      this.mode.startsWith('lit8-') ||
      this.mode.startsWith('ndsp-') ||
      this.mode.startsWith('pcb-') ||
      this.mode.startsWith('spec-') ||
      this.mode.startsWith('lab-')
    );
  }

  needsPreSpec() {
    return this.active && (this.mode === 'proq' || this.mode === 'lab-transfer-coherence');
  }

  needsMsSpec() {
    return this.active && (
      (this.mode === 'proq' && !!this.proqMsOverlay) ||
      this.mode === 'meq-midside' ||
      this.mode === 'correlometer' ||
      this.mode.startsWith('phys-') ||
      this.mode.startsWith('ndsp-') ||
      (this.mode === 'spectrogram' && this.specChannelMode > 0)
    );
  }

  _proqLayout() {
    const padT = 30, padB = 16, pianoH = 30;
    const plotTop = padT;
    const plotBot = this.h - padB - pianoH;
    const plotH = Math.max(100, plotBot - plotTop);
    // Symmetric EQ Gain scale: 0 dB centered at 52% of plot height, ±15 dB spans ±36% (never hits top zones or piano!)
    const eqZeroY = plotTop + plotH * 0.52;
    const eqDbScale = (plotH * 0.36) / 15;
    // Calibrated Brickwall Limiter Ceiling scale: 0 dBFS sits cleanly below zone strip; -36 dBFS at 82% of plot
    const limTopY = plotTop + 26;
    const limSpanPx = Math.max(48, plotH * 0.82 - 26);
    return { padT, padB, pianoH, plotTop, plotBot, plotH, eqZeroY, eqDbScale, limTopY, limSpanPx };
  }

  _proqChipAt(px, py) {
    const y0 = 49;
    if (py < y0 || py > y0 + 18) return -1;
    // Fixed crisp hit rects matching _drawProQ: [M/S, NORM, ZONES, PEAKS]
    const boxes = [
      [48, 86],   // 0: M/S
      [91, 137],  // 1: NORM
      [142, 192], // 2: ZONES
      [197, 249], // 3: PEAKS
    ];
    for (let i = 0; i < boxes.length; i++) {
      if (px >= boxes[i][0] && px <= boxes[i][1]) return i;
    }
    return -1;
  }

  _radarTargetHit(px, py) {
    return px >= this.w * 0.5 - 88 && px <= this.w * 0.5 + 88 && py >= 22 && py <= 44;
  }

  handleRadarPointerDown(px, py) {
    if (!this.active || this.mode !== 'radar') return false;
    if (!this._radarTargetHit(px, py)) return false;
    this.radarTargetIdx = (this.radarTargetIdx + 1) % 4;
    const names = ['Spotify (-14 LUFS)', 'Apple Music (-16 LUFS)', 'Club Master (-8 LUFS)', 'Broadcast EBU (-23 LUFS)'];
    this.onProqAction?.({ type: 'toast', message: `Target: ${names[this.radarTargetIdx]}` });
    return true;
  }

  handleRadarPointerMove(px, py) {
    if (!this.active || this.mode !== 'radar') return false;
    this.radarHoverTarget = this._radarTargetHit(px, py);
    return this.radarHoverTarget;
  }

  _proqLimiterY() {
    const { limTopY, limSpanPx } = this._proqLayout();
    const ceil = Math.max(-36, Math.min(0, this.getLimiterCeiling()));
    return limTopY + (-ceil / 36) * limSpanPx;
  }

  findProQBandAt(px, py) {
    return this._findProQBand(px, py);
  }

  handleProQPointerDown(px, py, shiftKey = false) {
    if (!this.active || this.mode !== 'proq') return false;

    // 0. Check top-left utility chips (M/S, NORM, ZONES, PEAKS)
    const chip = this._proqChipAt(px, py);
    if (chip >= 0) {
      if (chip === 0) {
        this.proqMsOverlay = !this.proqMsOverlay;
        this.onProqAction?.({ type: 'ms', value: this.proqMsOverlay });
      } else if (chip === 1) {
        this.proqNormalize = !this.proqNormalize;
        this.onProqAction?.({ type: 'norm', value: this.proqNormalize });
      } else if (chip === 2) {
        this.showFreqZones = this.showFreqZones === false;
        this.onProqAction?.({ type: 'zones', value: this.showFreqZones });
      } else if (chip === 3) {
        this.showPeakCallouts = !this.showPeakCallouts;
        this.onProqAction?.({ type: 'peaks', value: this.showPeakCallouts });
      }
      return true;
    }

    // 1. Check EQ node hit first
    const hit = this._findProQBand(px, py);
    if (hit >= 0) {
      this.proqDragBand = hit;
      this.proqDragLimiter = false;
      this._updateProQDrag(px, py);
      return true;
    }

    // 2. Check Interactive Brickwall Limiter Threshold Line / Handle
    const limY = this._proqLimiterY();
    const nearHandle = px >= this.w - 220 && Math.abs(py - limY) <= 13;
    const nearLine = Math.abs(py - limY) <= 7;
    if (!shiftKey && (nearHandle || nearLine)) {
      this.proqDragLimiter = true;
      this.proqDragBand = -1;
      this._updateProQLimiterDrag(py);
      return true;
    }

    // 3. Shift+Drag "Spectrum Grab" — snaps nearest EQ band directly to hovered frequency & gain!
    if (shiftKey) {
      const spanLog = PROQ_MAX_LOG - PROQ_MIN_LOG;
      const normX = Math.max(0.01, Math.min(0.99, px / Math.max(1, this.w)));
      const targetHz = Math.pow(10, PROQ_MIN_LOG + normX * spanLog);
      const eqFreqs = this.getEqFreqs();
      let nearest = 0, bestOct = 99;
      for (let i = 0; i < 5; i++) {
        const oct = Math.abs(Math.log2(targetHz / (eqFreqs[i] || PROQ_EQ_FREQS[i])));
        if (oct < bestOct) { bestOct = oct; nearest = i; }
      }
      this.proqDragBand = nearest;
      this.proqDragLimiter = false;
      this._updateProQDrag(px, py);
      return true;
    }

    return false;
  }

  handleProQPointerMove(px, py) {
    if (!this.active || this.mode !== 'proq') return false;
    if (this.proqDragLimiter) {
      this._updateProQLimiterDrag(py);
      return true;
    }
    if (this.proqDragBand >= 0) {
      this._updateProQDrag(px, py);
      return true;
    }
    this.proqHoverChip = this._proqChipAt(px, py);
    if (this.proqHoverChip >= 0) {
      this.proqHoverBand = -1;
      this.proqHoverLimiter = false;
      return true;
    }
    this.proqHoverBand = this._findProQBand(px, py);
    if (this.proqHoverBand >= 0) {
      this.proqHoverLimiter = false;
      return true;
    }
    const limY = this._proqLimiterY();
    this.proqHoverLimiter = Math.abs(py - limY) <= 8 || (px >= this.w - 220 && Math.abs(py - limY) <= 13);
    return this.proqHoverLimiter;
  }

  handleProQPointerUp() {
    this.proqDragBand = -1;
    this.proqDragLimiter = false;
  }

  handleProQDoubleClick(px, py) {
    if (!this.active || this.mode !== 'proq') return false;
    const hit = this._findProQBand(px, py);
    if (hit >= 0) {
      this.onEqDrag?.(hit, 0, PROQ_EQ_FREQS[hit], [0.7, 1.0, 1.1, 1.0, 0.7][hit]);
      return true;
    }
    const limY = this._proqLimiterY();
    if (Math.abs(py - limY) <= 12) {
      this.onLimiterDrag?.(-1.5);
      return true;
    }
    return false;
  }

  handleProQWheel(px, py, deltaY) {
    if (!this.active || this.mode !== 'proq') return false;
    const band = this.proqDragBand >= 0 ? this.proqDragBand : this._findProQBand(px, py);
    if (band < 0) return false;
    const qs = this.getEqQs();
    const curQ = qs[band] || 1.0;
    const nextQ = Math.max(0.3, Math.min(10.0, Math.round((curQ * (deltaY < 0 ? 1.14 : 0.88)) * 100) / 100));
    this.onEqDrag?.(band, null, null, nextQ);
    return true;
  }

  _findProQBand(px, py) {
    if (!this.showEqLine) return -1;
    const { eqZeroY, eqDbScale } = this._proqLayout();
    const spanLog = PROQ_MAX_LOG - PROQ_MIN_LOG;
    const eqGains = this.getEqGains();
    const eqFreqs = this.getEqFreqs();

    let bestIdx = -1;
    let bestDist = 20;
    for (let idx = 0; idx < 5; idx++) {
      const g = eqGains[idx] || 0;
      const hz = eqFreqs[idx] || PROQ_EQ_FREQS[idx];
      const bx = ((Math.log10(hz) - PROQ_MIN_LOG) / spanLog) * this.w;
      const by = eqZeroY - g * eqDbScale;
      const d = Math.hypot(px - bx, py - by);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    }
    return bestIdx;
  }

  _updateProQDrag(px, py) {
    if (this.proqDragBand < 0) return;
    const { eqZeroY, eqDbScale } = this._proqLayout();
    const spanLog = PROQ_MAX_LOG - PROQ_MIN_LOG;

    const rawDb = (eqZeroY - py) / eqDbScale;
    const clampedDb = Math.max(-12, Math.min(12, Math.round(rawDb * 2) / 2));

    const normX = Math.max(0.01, Math.min(0.99, px / Math.max(1, this.w)));
    const rawHz = Math.pow(10, PROQ_MIN_LOG + normX * spanLog);
    const bounds = [
      [25, 220],
      [80, 800],
      [280, 3400],
      [1000, 10500],
      [3800, 19000],
    ][this.proqDragBand];
    const clampedHz = Math.round(Math.max(bounds[0], Math.min(bounds[1], rawHz)));

    this.onEqDrag?.(this.proqDragBand, clampedDb, clampedHz, null);
  }

  _updateProQLimiterDrag(py) {
    const { limTopY, limSpanPx } = this._proqLayout();
    const norm = Math.max(0, Math.min(1, (py - limTopY) / limSpanPx));
    const clamped = Math.max(-36, Math.min(0, Math.round((-norm * 36) * 2) / 2));
    this.onLimiterDrag?.(clamped);
  }

  resume(mode) {
    const changed = this.mode !== mode;
    this.mode = mode;
    this.active = true;
    if (this.suspended) {
      this.suspended = false;
      this.resize();
    } else if (mode === 'spectrogram' && this.specCanvas.width !== this.w) {
      this._ensureSpecBuffer();
    }
    if (mode !== 'spectrogram' && this.specCanvas.width > 1) {
      this.specCanvas.width = 1;
      this.specCanvas.height = 1;
      this._specLutH = 0;
      this._specCol = null;
    }
    if (mode !== 'minimeters' && this.miniSpec.width > 1) {
      this.miniSpec.width = 1;
      this.miniSpec.height = 1;
    }
    if (mode !== 'crt' && this.crtCanvas.width > 1) {
      this.crtCanvas.width = 1;
      this.crtCanvas.height = 1;
    }
    if (changed) this.clear();
  }

  suspend() {
    this.active = false;
    if (this.suspended) return;
    this.suspended = true;
    // Shrink all backing buffers to 1x1 to free ~18MB+ RGBA GPU surfaces when not in use
    this.canvas.width = 1;
    this.canvas.height = 1;
    this.specCanvas.width = 1;
    this.specCanvas.height = 1;
    this.miniSpec.width = 1;
    this.miniSpec.height = 1;
    this.crtCanvas.width = 1;
    this.crtCanvas.height = 1;
    this.staticCanvas.width = 1;
    this.staticCanvas.height = 1;
    this._specLutH = 0;
    this._specCol = null;
    this._specHead = 0;
    this._miniSpecHead = 0;
    this._staticKey = '';
    this.sony.releaseCaches();
    this.car.releaseCaches();
    this.heritageDecks.releaseCaches();
    this.labR128.releaseCaches();
    this.aero?.reset?.();
    this.win?.releaseCaches?.();
    this.cls?.releaseCaches?.();
    this.art?.releaseCaches?.();
    this.hokusai?.releaseCaches?.();
    this.wyland?.releaseCaches?.();
    this.phenomena?.releaseCaches?.();
    this.skunk?.releaseCaches?.();
    this.arch?.releaseCaches?.();
    this.retro?.releaseCaches?.();
    this.alien?.releaseCaches?.();
    this.fallout?.releaseCaches?.();
    this.hifi8?.releaseCaches?.();
    this.bench?.releaseCaches?.();
  }

  setMode(mode) {
    this.resume(mode);
  }

  setShowEqLine(on) {
    const v = !!on;
    this.showEqLine = v;
    const suites = [
      this.sony, this.car, this.heritageDecks, this.labR128, this.aero, this.win, this.cls, this.alien, this.fallout,
      this.art, this.hokusai, this.wyland, this.phenomena, this.skunk, this.arch,
      this.retro, this.tele, this.bio, this.astro, this.net, this.geo, this.horo,
      this.mod, this.phys, this.meq, this.hifi8, this.bench, this.cine, this.qcos, this.bio8,
      this.arc8, this.kin8, this.auto8, this.lit8, this.ndsp, this.pcb, this.labSpec,
    ];
    for (let i = 0; i < suites.length; i++) {
      if (suites[i]) suites[i].showEqLine = v;
    }
  }

  setAccentColor(hex) {
    if (!hex) {
      if (this.accentColor !== null) {
        this.accentColor = null;
        this._staticKey = '';
        this._haloGlowKey = '';
        this._haloRingKey = '';
        this._silkGradHex = '';
        this.car.setAccentColor(null);
        this.art?.setAccentColor?.(null);
        this.hokusai?.setAccentColor?.(null);
        this.wyland?.setAccentColor?.(null);
        this.phenomena?.setAccentColor?.(null);
        this.skunk?.setAccentColor?.(null);
        this.arch?.setAccentColor?.(null);
        this.retro?.setAccentColor?.(null);
      }
      return;
    }
    if (this.accentColor && this.accentColor.hex === hex) return;
    const r = parseInt(hex.slice(1, 3), 16) || 56;
    const g = parseInt(hex.slice(3, 5), 16) || 189;
    const b = parseInt(hex.slice(5, 7), 16) || 248;
    const cr = Math.min(255, r + 115), cg = Math.min(255, g + 115), cb = Math.min(255, b + 115);
    const dr = (r * 0.42) | 0, dg = (g * 0.42) | 0, db = (b * 0.42) | 0;
    this.accentColor = {
      hex, r, g, b,
      rgba08: `rgba(${r},${g},${b},0.08)`,
      rgba10: `rgba(${r},${g},${b},0.10)`,
      rgba14: `rgba(${r},${g},${b},0.14)`,
      rgba18: `rgba(${r},${g},${b},0.18)`,
      rgba24: `rgba(${r},${g},${b},0.24)`,
      rgba28: `rgba(${r},${g},${b},0.28)`,
      rgba34: `rgba(${r},${g},${b},0.34)`,
      rgba45: `rgba(${r},${g},${b},0.45)`,
      rgba65: `rgba(${r},${g},${b},0.65)`,
      rgba88: `rgba(${r},${g},${b},0.88)`,
      dark: `rgb(${dr},${dg},${db})`,
      core: `rgb(${cr},${cg},${cb})`,
    };
    this._staticKey = '';
    this._haloGlowKey = '';
    this._haloRingKey = '';
    this._silkGradHex = '';
    this.car.setAccentColor(this.accentColor);
    this.art?.setAccentColor?.(this.accentColor);
    this.hokusai?.setAccentColor?.(this.accentColor);
    this.wyland?.setAccentColor?.(this.accentColor);
    this.phenomena?.setAccentColor?.(this.accentColor);
    this.skunk?.setAccentColor?.(this.accentColor);
    this.arch?.setAccentColor?.(this.accentColor);
    this.retro?.setAccentColor?.(this.accentColor);
  }

  setTheme(isLight, themeId = '') {
    this.isLight = !!isLight;
    this.themeId = themeId || (this.isLight ? 'light' : 'dark');
    this._staticKey = '';
    ambientBackdrop.setTheme(this.isLight, this.themeId);
    const suites = [
      this.sony, this.car, this.heritageDecks, this.labR128, this.aero, this.win, this.cls, this.alien, this.fallout,
      this.art, this.hokusai, this.wyland, this.phenomena, this.skunk, this.arch,
      this.retro, this.tele, this.bio, this.astro, this.net, this.geo, this.horo,
      this.mod, this.phys, this.meq, this.hifi8, this.bench, this.cine, this.qcos, this.bio8,
      this.arc8, this.kin8, this.auto8, this.lit8, this.ndsp, this.pcb, this.labSpec,
    ];
    for (let i = 0; i < suites.length; i++) {
      suites[i]?.setTheme?.(this.isLight, this.themeId);
    }
    if (this.mode === 'spectrogram' && this.specCanvas.width > 1) {
      this.specCtx.clearRect(0, 0, this.specCanvas.width, this.specCanvas.height);
      this._specHead = 0;
    }
  }

  cycleDeckVfdMode() {
    this.vfdSubMode = ((this.vfdSubMode || 0) + 1) % 3;
    const m = this.vfdSubMode;
    this.sony.vfdSubMode = m;
    this.heritageDecks.vfdSubMode = m;
    this.car.xe744Dspl = m;
    this.car.xe744Ilm = m;
    this.car.vfdSubMode = m;
    if (this.hifi8) this.hifi8.vfdSubMode = m;
    this.meq.vfdSubMode = m;
    if (this.auto8) this.auto8.vfdSubMode = m;
    if (this.alien) this.alien.vfdSubMode = m;
    if (this.fallout) this.fallout.vfdSubMode = m;
    this._staticKey = '';
    return ['Reference Peak Hold', 'Warm Tube / Trail Contour', 'High-Contrast Studio'][m];
  }

  cycleDeckDimmer() {
    this.dimmerIdx = ((this.dimmerIdx || 0) + 1) % 4;
    const d = this.dimmerIdx;
    this.sony.dimmerIdx = d < 3 ? d : 0;
    this.heritageDecks.dimmerIdx = d < 3 ? d : 0;
    this.car.dimmerIdx = d < 3 ? d : 0;
    ambientBackdrop.deckDimmerIdx = d;
    this._staticKey = '';
    return ['100% Full Output', '76% Studio Dim', '52% Night Reference', '122% High-Output Boost'][d];
  }

  _ensureSpecBuffer() {
    if (this.specCanvas.width !== this.w || this.specCanvas.height !== this.h) {
      this.specCanvas.width = Math.max(1, this.w);
      this.specCanvas.height = Math.max(1, this.h);
      this._specLutH = 0;
      this._specCol = null;
      this._specHead = 0;
    }
  }

  _ensureStaticCanvas() {
    const cw = Math.max(1, Math.floor(this.w * this.dpr));
    const ch = Math.max(1, Math.floor(this.h * this.dpr));
    if (this.staticCanvas.width !== cw || this.staticCanvas.height !== ch) {
      this.staticCanvas.width = cw;
      this.staticCanvas.height = ch;
      this._staticKey = '';
    }
    this.staticCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    return this.staticCtx;
  }

  resize() {
    if (this.suspended) return;
    const rect = this.canvas.getBoundingClientRect();
    this.w = Math.max(1, Math.floor(rect.width));
    this.h = Math.max(1, Math.floor(rect.height));
    // Preserve native physical DPR up to 4x with an 8K safety clamp
    const rawDpr = Math.min(Math.max(window.devicePixelRatio || 1, 1.0), 4);
    const maxScaleW = 7680 / Math.max(1, this.w);
    const maxScaleH = 4320 / Math.max(1, this.h);
    this.dpr = Math.max(1.0, Math.min(rawDpr, 4, maxScaleW, maxScaleH));
    const cw = Math.max(1, Math.floor(this.w * this.dpr));
    const ch = Math.max(1, Math.floor(this.h * this.dpr));
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
      this._staticKey = '';
    }
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.mode === 'spectrogram') this._ensureSpecBuffer();
  }

  clear() {
    if (!this.suspended) this.ctx.clearRect(0, 0, this.w, this.h);
    this.ridgeLen = 0;
    this.ridgePhase = 0;
    this.waveLen = 0;
    this.waveCursor = 0;
    this._specHead = 0;
    this._miniSpecHead = 0;
    this.proqPeaks.fill(0);
    this.proqSmooth.fill(0);
    this.vfdBars.fill(0);
    this.vfdPeaks.fill(0);
    this.polarPeak.fill(0);
    this.polarRms.fill(0);
    this.radarLufs.fill(-60);
    this.radarCursor = 0;
    this.corrBands.fill(0);
    this.corrHolds.fill(1);
    this.tonnetzTriadSmooth.fill(0);
    this.tonnetzNoteSmooth.fill(0);
    this.sony.reset();
    this.car.reset();
    this.heritageDecks.reset();
    this.labR128.reset();
    this.aero?.reset?.();
    this.win?.reset?.();
    this.cls?.reset?.();
    this.art?.reset?.();
    this.hokusai?.reset?.();
    this.wyland?.reset?.();
    this.phenomena?.reset?.();
    this.skunk?.reset?.();
    this.arch?.reset?.();
    this.retro?.reset?.();
    this.alien?.reset?.();
    this.fallout?.reset?.();
    if (this.specCanvas.width > 1) {
      this.specCtx.clearRect(0, 0, this.specCanvas.width, this.specCanvas.height);
    }
    if (this.miniSpec.width > 1) {
      this.miniSpecCtx.clearRect(0, 0, this.miniSpec.width, this.miniSpec.height);
    }
    if (this.crtCanvas.width > 1) {
      this.crtCtx.clearRect(0, 0, this.crtCanvas.width, this.crtCanvas.height);
    }
  }

  _pushWaveSample(data) {
    let peak = 0;
    const tL = data.timeL;
    for (let i = 0; i < tL.length; i += 4) {
      const a = tL[i] < 0 ? -tL[i] : tL[i];
      if (a > peak) peak = a;
    }
    const idx = this.waveCursor;
    this.waveAmp[idx] = Math.min(1, peak * 1.15);
    this.waveBass[idx] = data.bass;
    this.waveMid[idx] = data.mid;
    this.waveHigh[idx] = data.high;
    this.waveCursor = (idx + 1) % this.maxWaveCols;
    if (this.waveLen < this.maxWaveCols) this.waveLen++;
  }

  seedHistoryForThumbnail(getFrame) {
    if (this.mode === 'rgbwave') {
      const cols = this.maxWaveCols || 320;
      for (let i = 0; i < cols; i++) {
        this._pushWaveSample(getFrame(i, cols));
      }
    } else if (this.mode === 'spectrogram') {
      this._ensureSpecBuffer();
      const sw = this.specCanvas.width;
      const sh = this.specCanvas.height;
      const sample0 = getFrame(0, 1);
      if (typeof this._specPrepare !== 'function') return;
      this._specPrepare(sh, this.isLight, sample0.freqMain.length, sample0.sampleRate || 48000);
      const lut = this._specBinLut;
      const pal = this._specPal;
      const col = this._specColJs32 || this._specCol32;
      const colImg = this._specColJs || this._specCol;
      if (!lut || !pal || !col || !colImg) return;
      const steps = Math.ceil(sw / SPEC_SPEED);
      for (let s = 0; s < steps; s++) {
        const frame = getFrame(s, steps);
        const f = frame.freqMain;
        for (let y = 0; y < sh; y++) {
          const c = pal[f[lut[y]]];
          const o = y * SPEC_SPEED;
          col[o] = c;
          col[o + 1] = c;
        }
        const x = (s * SPEC_SPEED) % sw;
        this.specCtx.putImageData(colImg, x, 0);
      }
      this._specHead = 0;
    }
  }

  _getModeFlags(mode) {
    const key = mode || '';
    if (this._modeFlagsKey !== key) {
      this._modeFlagsKey = key;
      this._isLegacyArchiveMode = /^(cine-|qcos-|bio8-|arc8-|kin8-|lit8-|ukiyo-|wyland-|phen-|jet-|art-|astro-|geo-|horo-|auto8-|cls-|aero-|win-)/.test(key);
      this._isFullBleedOpaqueSuite = /^(art-|ukiyo-|wyland-|phen-|jet-|tele-|bio-|astro-|net-|geo-|mod-|phys-|cine-|qcos-|bio8-|kin8-|lit8-|ndsp-|pcb-|spec-|lab-|ecu-)/.test(key)
        || (key.startsWith('arc8-') && key !== 'arc8-pinball');
      this._isHardwareDeckMode = /^(hw-|hw-sdp-ep9es|hw-sony-sdp-ep9es|hw-cdp-r10|hw-sony-cdp-r10|sony-|car-|hifi8-|alien-|fallout-|meq-|auto8-|vfd$|teenage$)/.test(key);
    }
    return this;
  }

  _applyLegacyArchiveDamper(data, dt) {
    if (!data) return data;
    // Preserve crisp reference ballistics on Hardware Decks, Mastering EQs, Scopes & Spectrometers
    if (!this._getModeFlags(this.mode)._isLegacyArchiveMode) return data;

    if (!this._archiveDamper) {
      this._archiveDamper = {
        mode: '',
        bass: 0,
        mid: 0,
        high: 0,
        rmsLin: 0,
        proxy: {},
      };
    }
    const st = this._archiveDamper;
    if (st.mode !== this.mode) {
      st.mode = this.mode;
      st.bass = Math.min(0.82, data.bass || 0);
      st.mid = Math.min(0.82, data.mid || 0);
      st.high = Math.min(0.82, data.high || 0);
      st.rmsLin = Math.min(0.65, data.rmsLin || 0);
    }

    // Asymmetric smooth attack / dignified release safety clamp prevents frantic bass jitter
    const safeDt = Math.min(0.05, Math.max(0.004, dt || 0.01667));
    const clampEnv = (cur, target, atkRate, relRate, ceiling) => {
      const clamped = Math.min(ceiling, Math.max(0, Number(target) || 0));
      const rate = clamped > cur ? atkRate : relRate;
      const alpha = 1 - Math.exp(-safeDt * rate);
      return cur + (clamped - cur) * alpha;
    };

    st.bass = clampEnv(st.bass, data.bass, 6.2, 2.4, 0.86);
    st.mid = clampEnv(st.mid, data.mid, 7.5, 3.0, 0.86);
    st.high = clampEnv(st.high, data.high, 9.0, 3.8, 0.88);
    st.rmsLin = clampEnv(st.rmsLin, data.rmsLin, 5.5, 2.2, 0.68);

    // Zero-allocation reusable proxy shallow-copying data fields with damped envelopes
    const proxy = Object.assign(st.proxy, data);
    proxy.bass = st.bass;
    proxy.mid = st.mid;
    proxy.high = st.high;
    proxy.rmsLin = st.rmsLin;
    return proxy;
  }

  render(data, t, dt = 0.01667) {
    if (!this.active || this.suspended || this.w < 4 || this.h < 4) return;
    const rawDt = dt > 0.0004 && dt < 0.1 ? dt : 0.01667;
    if (data && data._isTuned) {
      this._dt = rawDt;
    } else {
      const tuned = dynamicsTuner.process(data, rawDt);
      data = tuned.data;
      this._dt = tuned.dt;
    }
    const safeData = this._applyLegacyArchiveDamper(data, this._dt);
    this._renderCore(safeData, t);
    this._applyStageLighting(safeData);
  }

  _applyStageLighting(data) {
    const { ctx, w, h, mode } = this;
    const energy = Math.min(1, (data?.rmsLin || 0) * 3.8 + (data?.bass || 0) * 0.25);
    const flags = this._getModeFlags(mode);

    // 1. Full-bleed Canvas suites that paint an opaque background over sovAmbientCanvas:
    // overlay non-destructive Cinema/Neon key-light washes & optional Ambient Orbs (O).
    if (flags._isFullBleedOpaqueSuite) {
      const needRig = ambientBackdrop.lightingRig === 'cinema' || ambientBackdrop.lightingRig === 'neon';
      if (needRig || ambientBackdrop.enabled) {
        ambientBackdrop.renderOverlay(ctx, w, h, energy, this._dt, {
          drawRig: needRig,
          drawOrbs: ambientBackdrop.enabled,
        });
      }
    }

    // 2. Universal Hardware Deck Display Dimmer & High-Output Emissive Boost
    const isHardwareDeck = flags._isHardwareDeckMode;
    const dim = this.dimmerIdx || 0;
    if (isHardwareDeck && dim !== 0) {
      const nativeDimmed = mode.startsWith('hw-') || mode.startsWith('sony-');
      ctx.save();
      if (dim === 3) {
        // 122% High-Output Emissive Specular Boost across all hardware faceplates
        ctx.globalCompositeOperation = 'lighter';
        const c0 = ambientBackdrop.curRgb[0];
        const bg = ctx.createRadialGradient(w * 0.5, h * 0.48, 12, w * 0.5, h * 0.5, Math.max(w, h) * 0.55);
        bg.addColorStop(0, `rgba(${Math.min(255, (c0[0] + 60) | 0)}, ${Math.min(255, (c0[1] + 60) | 0)}, ${Math.min(255, (c0[2] + 60) | 0)}, ${(0.095 + energy * 0.055).toFixed(3)})`);
        bg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
      } else if (!nativeDimmed) {
        // Smoked neutral-density optical display filter for decks without per-pixel VFD LUT dimming
        ctx.fillStyle = dim === 1 ? 'rgba(3, 5, 10, 0.22)' : 'rgba(2, 4, 8, 0.44)';
        ctx.fillRect(0, 0, w, h);
      }
      ctx.restore();
    }

    // 3. Global Stage Key-Light Exposure & Optical Bloom Pass
    const exp = ambientBackdrop.stageExposure;
    const bloom = ambientBackdrop.stageBloom;
    if (exp < 0.96) {
      ctx.save();
      ctx.fillStyle = `rgba(2, 3, 6, ${Math.min(0.55, (1.0 - exp) * 0.72).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    } else if (exp > 1.04 || bloom > 1.12) {
      const lift = Math.max(0, exp - 1.0) * 0.14 + Math.max(0, bloom - 1.0) * 0.085;
      if (lift > 0.006 && !this.isLight) {
        const c0 = ambientBackdrop.curRgb[0];
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const kg = ctx.createRadialGradient(w * 0.5, h * 0.44, 16, w * 0.5, h * 0.5, Math.max(w, h) * 0.62);
        kg.addColorStop(0, `rgba(${c0[0] | 0}, ${c0[1] | 0}, ${c0[2] | 0}, ${Math.min(0.24, lift * (0.75 + energy * 0.45)).toFixed(3)})`);
        kg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = kg;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
    }
  }

  _renderCore(data, t) {

    if (this.isHeritageDeckMode(this.mode)) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this.heritageDecks._hintCtx = this.ctx;
      this.heritageDecks._hintDpr = this.dpr;
      this.heritageDecks.showEqLine = this.showEqLine;
      this.heritageDecks.render(
        this.ctx, this.w, this.h, this.mode, data,
        this.getEqGains(), this.getTrackTitle(), this.getVolume(), this._dt,
        this.getEqFreqs(), this.getEqQs()
      );
      return;
    }

    if (this.mode.startsWith('hw-') || this.mode.startsWith('sony-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this.sony._hintCtx = this.ctx;
      this.sony._hintDpr = this.dpr;
      this.sony.render(
        this.ctx, this.w, this.h, this.mode, data,
        this.getEqGains(), this.getTrackTitle(), this.getVolume(), this._dt,
        this.getEqFreqs(), this.getEqQs()
      );
      return;
    }

    if (this.mode.startsWith('car-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this.car._hintCtx = this.ctx;
      this.car._hintDpr = this.dpr;
      this.car.render(
        this.ctx, this.w, this.h, this.mode, data,
        this.getEqGains(), this.getEqFreqs(), this.getEqQs(),
        this.getTrackTitle(), this.getVolume(), this._dt, this.getIsPlaying()
      );
      return;
    }

    if (this.mode.startsWith('aero-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this._ensureArchivedSuite('aero')?.render(
        this.ctx, this.w, this.h, this.mode, data,
        this.getEqGains(), this.getEqFreqs(), this.getEqQs(),
        this.getTrackTitle(), this.getVolume(), this._dt, this.getIsPlaying()
      );
      return;
    }

    if (this.mode.startsWith('vista-') || this.mode.startsWith('win8-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this._ensureArchivedSuite('win')?.render(
        this.ctx, this.w, this.h, this.mode, data,
        this.getEqGains(), this.getEqFreqs(), this.getEqQs(),
        this.getTrackTitle(), this.getVolume(), this._dt, this.getIsPlaying()
      );
      return;
    }

    if (this.mode.startsWith('viz-') || this.mode.startsWith('abs-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this._ensureArchivedSuite('cls')?.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt);
      return;
    }

    if (this.mode.startsWith('art-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this._ensureArchivedSuite('art')?.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt);
      return;
    }

    if (this.mode.startsWith('ukiyo-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this._ensureArchivedSuite('hokusai')?.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt);
      return;
    }

    if (this.mode.startsWith('wyland-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this._ensureArchivedSuite('wyland')?.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt);
      return;
    }

    if (this.mode.startsWith('phen-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this._ensureArchivedSuite('phenomena')?.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt);
      return;
    }

    if (this.mode.startsWith('jet-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this._ensureArchivedSuite('skunk')?.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt);
      return;
    }

    if (this.mode.startsWith('arch-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this._ensureArchivedSuite('arch')?.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt);
      return;
    }

    if (this.mode.startsWith('retro-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this._ensureArchivedSuite('retro')?.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt);
      return;
    }

    if (this.mode.startsWith('tele-')) {
      this._ensureArchivedSuite('tele')?.render(this.ctx, this.w, this.h, this.mode, data, this._dt);
      return;
    }

    if (this.mode.startsWith('bio-')) {
      this._ensureArchivedSuite('bio')?.render(this.ctx, this.w, this.h, this.mode, data, this._dt);
      return;
    }

    if (this.mode.startsWith('astro-')) {
      this._ensureArchivedSuite('astro')?.render(this.ctx, this.w, this.h, this.mode, data, this._dt);
      return;
    }

    if (this.mode.startsWith('net-')) {
      this._ensureArchivedSuite('net')?.render(this.ctx, this.w, this.h, this.mode, data, this._dt);
      return;
    }

    if (this.mode.startsWith('geo-')) {
      this._ensureArchivedSuite('geo')?.render(this.ctx, this.w, this.h, this.mode, data, this._dt);
      return;
    }

    if (this.mode.startsWith('horo-')) {
      this._ensureArchivedSuite('horo')?.render(this.ctx, this.w, this.h, this.mode, data, this._dt);
      return;
    }

    if (this.mode.startsWith('mod-')) {
      this._ensureArchivedSuite('mod')?.render(this.ctx, this.w, this.h, this.mode, data, this._dt);
      return;
    }

    if (this.mode.startsWith('phys-')) {
      this._ensureArchivedSuite('phys')?.render(this.ctx, this.w, this.h, this.mode, data, this._dt);
      return;
    }
    if (this.mode.startsWith('meq-')) {
      this.meq.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt, this.getEqGains(), this.getEqFreqs(), this.getEqQs());
      return;
    }
    if (this.mode.startsWith('hifi8-')) {
      this._ensureArchivedSuite('hifi8')?.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt);
      return;
    }
    if (this.mode.startsWith('cine-')) { this._ensureArchivedSuite('cine')?.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('qcos-')) { this._ensureArchivedSuite('qcos')?.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('bio8-')) { this._ensureArchivedSuite('bio8')?.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('arc8-')) { this._ensureArchivedSuite('arc8')?.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('kin8-')) { this._ensureArchivedSuite('kin8')?.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('auto8-')) { this._ensureArchivedSuite('auto8')?.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('lit8-')) { this._ensureArchivedSuite('lit8')?.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('ndsp-')) { this._ensureArchivedSuite('ndsp')?.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('pcb-')) { const s = this._ensureArchivedSuite('pcb'); if (s) { s.showEqLine = this.showEqLine; s.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); } return; }
    if (this.mode.startsWith('spec-')) { this.labSpec.showEqLine = this.showEqLine; this.labSpec.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('lab-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this.labR128._hintCtx = this.ctx;
      this.labR128._hintDpr = this.dpr;
      this.labR128.showEqLine = this.showEqLine;
      this.labR128.render(
        this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt,
        this.getEqGains(), this.getEqFreqs(), this.getEqQs()
      );
      return;
    }
    if (this.mode.startsWith('bench-')) {
      this._ensureArchivedSuite('bench')?.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt);
      return;
    }
    if (this.mode === 'ecu-tunebench') { if (typeof this._drawTuneBenchEcu === 'function') this._drawTuneBenchEcu(this.ctx, this.w, this.h, data); else this.ctx.clearRect(0, 0, this.w, this.h); return; }

    if (this.mode.startsWith('alien-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this._ensureArchivedSuite('alien')?.render(
        this.ctx, this.w, this.h, this.mode, data,
        this.getEqGains(), this.getEqFreqs(), this.getEqQs(),
        this.getTrackTitle(), this.getVolume(), this._dt, this.getIsPlaying()
      );
      return;
    }

    if (this.mode.startsWith('fallout-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this._ensureArchivedSuite('fallout')?.render(
        this.ctx, this.w, this.h, this.mode, data,
        this.getEqGains(), this.getEqFreqs(), this.getEqQs(),
        this.getTrackTitle(), this.getVolume(), this._dt, this.getIsPlaying()
      );
      return;
    }

    if (!SonoraCanvasEngine.hasClassicArchive()) {
      this.ctx.clearRect(0, 0, this.w, this.h);
      return;
    }

    if (this.mode === 'minimeters' || this.mode === 'rgbwave') {
      this._pushWaveSample(data);
    }

    switch (this.mode) {
      case 'silk':        this._drawSilk(data, t); break;
      case 'spectrogram': this._ensureSpecBuffer(); this._drawSpectrogram(data); break;
      case 'vectorscope': this._drawVectorscope(data); break;
      case 'scope':       this._drawScope(data); break;
      case 'chromatic':   this._drawChromatic(data); break;
      case 'ridge':       this._drawRidge(data); break;
      case 'halo':        this._drawHalo(data); break;
      case 'proq':        this._drawProQ(data); break;
      case 'minimeters':  this._drawMiniMetersQuad(data); break;
      case 'teenage':     this._drawTeenageField(data); break;
      case 'vfd':         this._drawTechnicsVFD(data); break;
      case 'rgbwave':     this._drawRgbWaveform(); break;
      case 'spiral':      this._drawSpiral(data, t); break;
      case 'polar':       this._drawPolar(data); break;
      case 'tonal':       this._drawTonal(data); break;
      case 'radar':       this._drawRadar(data); break;
      case 'chladni':     this._drawChladni(data); break;
      case 'crt':         this._drawCrt(data); break;
      case 'correlometer':this._drawCorrelometer(data); break;
      case 'tonnetz':     this._drawTonnetz(data); break;
      default:            this._drawSilk(data, t); break;
    }
  }

  /* Classic mode pointer handlers (kept on prototype for app.js delegation) */
  handleSpecPointerMove(px, py) {
    this._specHoverChip = -1;
    for (let i = 0; i < this._specChips.length; i++) {
      const c = this._specChips[i];
      if (px >= c.x && px <= c.x + c.w && py >= c.y && py <= c.y + c.h) {
        this._specHoverChip = i;
        return true;
      }
    }
    return false;
  }

  handleSpecPointerDown(px, py) {
    for (let i = 0; i < this._specChips.length; i++) {
      const c = this._specChips[i];
      if (px >= c.x && px <= c.x + c.w && py >= c.y && py <= c.y + c.h) {
        if (c.act === 'specMap') {
          this.specMapIdx = (this.specMapIdx + 1) % SPEC_MAP_NAMES.length;
          this.onAction?.('toast', `Spectrogram Palette: ${SPEC_MAP_NAMES[this.specMapIdx]}`);
        } else if (c.act === 'specCh') {
          this.specChannelMode = (this.specChannelMode + 1) % 3;
          this.onAction?.('toast', `Spectrogram Channel: ${['STEREO MIX', 'MID (L+R)', 'SIDE (L-R)'][this.specChannelMode]}`);
        }
        return true;
      }
    }
    return false;
  }

  /* ========================================================================
     Multi-Band Stereo Phase Correlometer (16 / 32 / 64 Log Frequency Bands)
     ======================================================================== */
  handleCorrelometerPointerMove(px, py) {
    this.corrHoverChip = -1;
    for (let i = 0; i < this.corrChipCount; i++) {
      const c = this.corrChips[i];
      if (px >= c.x && px <= c.x + c.w && py >= c.y && py <= c.y + c.h) {
        this.corrHoverChip = i;
        return true;
      }
    }
    return false;
  }

  handleCorrelometerPointerDown(px, py) {
    for (let i = 0; i < this.corrChipCount; i++) {
      const c = this.corrChips[i];
      if (px >= c.x && px <= c.x + c.w && py >= c.y && py <= c.y + c.h) {
        if (c.act === 'corrBands') {
          this.corrBandCount = this.corrBandCount === 16 ? 32 : this.corrBandCount === 32 ? 64 : 16;
          this.onAction?.('toast', `Correlometer Resolution: ${this.corrBandCount} Bands`);
        } else if (c.act === 'corrMonitor') {
          this.onAction?.('setMonitorMode', c.param);
        } else if (c.act === 'corrReset') {
          this.corrHolds.fill(1);
          this.onAction?.('toast', 'Phase Dip Holds Cleared');
        }
        return true;
      }
    }
    return false;
  }

  /* ========================================================================
     Euler Tonnetz Harmonic Torus Lattice & Live 24-Triad Chord Detector
     ======================================================================== */
  handleTonnetzPointerMove(px, py) {
    const c = this.tonnetzChip;
    this.tonnetzHoverChip = px >= c.x && px <= c.x + c.w && py >= c.y && py <= c.y + c.h;
    return this.tonnetzHoverChip;
  }

  handleTonnetzPointerDown(px, py) {
    const c = this.tonnetzChip;
    if (px >= c.x && px <= c.x + c.w && py >= c.y && py <= c.y + c.h) {
      this.tonnetzShowBars = !this.tonnetzShowBars;
      this.onAction?.('toast', `Chroma Bars: ${this.tonnetzShowBars ? 'ON' : 'OFF'}`);
      return true;
    }
    return false;
  }

  get onAction() {
    return this._onAction;
  }

  set onAction(fn) {
    this._onAction = typeof fn === 'function' ? fn : null;
    if (this.heritageDecks) this.heritageDecks.onAction = this._onAction;
  }

  isHeritageDeckMode(mode = this.mode) {
    const m = String(mode || '');
    return (
      m === 'hw-sdp-ep9es' ||
      m === 'hw-sony-sdp-ep9es' ||
      m === 'sony-sdp-ep9es' ||
      m === 'hw-cdp-r10' ||
      m === 'hw-sony-cdp-r10' ||
      m === 'sony-cdp-r10'
    );
  }

  setShowControls(on) {
    const v = !!on;
    this.sony?.setShowControls?.(v);
    this.heritageDecks?.setShowControls?.(v);
    this.labR128?.setShowControls?.(v);
  }

  releaseCaches() {
    this.sony?.releaseCaches?.();
    this.car?.releaseCaches?.();
    this.heritageDecks?.releaseCaches?.();
    this.labR128?.releaseCaches?.();
    this.labSpec?.releaseCaches?.();
    this.meq?.releaseCaches?.();
  }

  handleDeckPointerDown(px, py) {
    if (this.isHeritageDeckMode()) {
      return !!this.heritageDecks?.handlePointerDown(px, py);
    }
    return !!this.sony?.handlePointerDown(px, py);
  }

  handleDeckPointerMove(px, py) {
    if (this.isHeritageDeckMode()) {
      return !!this.heritageDecks?.handlePointerMove(px, py);
    }
    return !!this.sony?.handlePointerMove(px, py);
  }

  handleDeckPointerUp() {
    this.heritageDecks?.handlePointerUp?.();
    this.sony?.handlePointerUp?.();
  }

  getActiveDeckHitRegionsCss() {
    if (this.isHeritageDeckMode()) {
      return this.heritageDecks?.getHitRegionsCss?.() || [];
    }
    return this.sony?.getHitRegionsCss?.() || [];
  }

  setDeckDspState(st) {
    this.sony?.setDspState?.(st);
    this.heritageDecks?.setDspState?.(st);
    this.labR128?.setDspState?.(st);
  }

  setDeckSmtcMeta(meta) {
    this.smtcMeta = meta || null;
    this.heritageDecks?.setSmtcMeta?.(this.smtcMeta);
  }
}

SonoraCanvasEngine._classicArchiveInstalled = false;
