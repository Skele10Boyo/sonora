import { dynamicsTuner } from './dynamics-tuner.js';
import { drawHardwareEmblem } from './brand-emblems.js';
// Sonora — Zero-Allocation High-DPI 2D Acoustic, Mastering & Hardware Faceplate Engine
// Pre-allocated typed buffers eliminate GC pauses; inactive canvases shrink to 1x1 (0 wasted VRAM).

import { SonyDeckRenderer } from './sony-decks.js';
import { CarAudioDeckRenderer } from './car-audio-decks.js';
import { AeroSuiteEngine } from './aero-suite.js';
import { WindowsSuitesEngine } from './windows-suites.js';
import { ClassicAbstractVizEngine } from './classic-abstract-viz.js';
import { AlienDeckRenderer } from './alien-decks.js';
import { FalloutDeckRenderer } from './fallout-decks.js';
import { CreativeVizEngine } from './creative-viz.js';
import { HokusaiSuiteEngine } from './hokusai-suite.js';
import { WylandSuiteEngine } from './wyland-suite.js';
import { PhenomenaSuiteEngine } from './phenomena-suite.js';
import { SkunkWorksSuiteEngine } from './skunkworks-suite.js';
import { SonicArchitectSuiteEngine } from './sonic-architect-suite.js';
import { RetroComputingSuiteEngine } from './retro-computing-suite.js';
import { BroadcastTelemetrySuite } from './broadcast-telemetry-suite.js';
import { BiomedicalLabSuite } from './biomedical-lab-suite.js';
import { AstrophysicsSpaceSuite } from './astrophysics-space-suite.js';
import { CyberNetopsSuite } from './cyber-netops-suite.js';
import { GeophysicsWeatherSuite } from './geophysics-weather-suite.js';
import { HorologyAutomataSuite } from './horology-automata-suite.js';
import { ModularEurorackSuite } from './modular-eurorack-suite.js';
import { PsychoacousticSuite } from './psychoacoustic-suite.js';
import { MasteringEqSuite } from './mastering-eq-suite.js';
import { PhotorealHifiSuite } from './photoreal-hifi-suite.js';
import { CinematicWorldsSuite } from './cinematic-worlds-suite.js';
import { QuantumCosmosSuite } from './quantum-cosmos-suite.js';
import { OrganicBioSuite } from './organic-bio-suite.js';
import { CyberArcadeSuite } from './cyber-arcade-suite.js';
import { KineticSculptureSuite } from './kinetic-sculpture-suite.js';
import { LuxuryAutomotiveSuite } from './luxury-automotive-suite.js';
import { ArchitecturalLightSuite } from './architectural-light-suite.js';
import { NextGenDspSuite } from './nextgen-dsp-suite.js';
import { CircuitPcbSuite } from './circuit-pcb-suite.js';
import { LabSpectrometerSuite } from './lab-spectrometer-suite.js';
import { StudioBenchmarkSuite } from './studio-benchmark-suite.js';
import { ambientBackdrop } from './ambient-backdrop.js';
import { wasmDsp } from './wasm-dsp.js';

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

const FIFTHS_ORDER = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5];
const FIFTHS_LABELS = ['C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'D♭', 'A♭', 'E♭', 'B♭', 'F'];
const CHROMA_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const FIFTHS_COS = new Float32Array(12);
const FIFTHS_SIN = new Float32Array(12);
for (let i = 0; i < 12; i++) {
  const ang = (i / 12) * Math.PI * 2 - Math.PI / 2;
  FIFTHS_COS[i] = Math.cos(ang);
  FIFTHS_SIN[i] = Math.sin(ang);
}

const ISO_31 = [
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500,
  630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000,
  10000, 12500, 16000, 20000,
];
const ISO_31_LABELS = ISO_31.map((hz) => (hz >= 1000 ? `${hz / 1000}k` : `${hz}`));

const PROQ_PTS = 256;
const PROQ_MIN_LOG = Math.log10(24);
const PROQ_MAX_LOG = Math.log10(20000);
const PROQ_FREQS = [30, 50, 100, 200, 300, 500, 1000, 2000, 3000, 5000, 10000, 16000];
const PROQ_FREQ_LABELS = PROQ_FREQS.map((hz) => (hz >= 1000 ? `${hz / 1000}k` : `${hz}`));
const PROQ_DB_LINES = [12, 0, -12, -24, -36, -48];
const PROQ_DB_LABELS = PROQ_DB_LINES.map((db) => `${db > 0 ? '+' : ''}${db} dB`);
const PROQ_EQ_FREQS = [60, 230, 910, 3600, 12000];

const MC_TICKS = [
  [0.00, '-50', '0.02', false], [0.18, '-40', '0.2', false], [0.36, '-30', '2.0', false],
  [0.54, '-20', '20', false], [0.72, '-10', '100', false], [0.86, '0', '200', true], [1.00, '+3', '400', true],
];

// Precomputed Ridge alpha stroke tables (eliminates 42 rgba(...toFixed) strings per frame)
const RIDGE_STROKE_DARK = Array.from({ length: 64 }, (_, i) => `rgba(226, 236, 248, ${(0.12 + (i / 63) * 0.84).toFixed(3)})`);
const RIDGE_STROKE_LIGHT = Array.from({ length: 64 }, (_, i) => `rgba(15, 23, 42, ${(0.12 + (i / 63) * 0.84).toFixed(3)})`);

// Spectrogram constants (hoisted: zero per-frame array / string allocation)
const SPEC_SPEED = 2;
const SPEC_MIN_LOG = Math.log10(28);
const SPEC_MAX_LOG = Math.log10(16000);
const SPEC_MARKS = [50, 100, 250, 500, 1000, 2000, 4000, 8000, 12000];
const SPEC_MARK_LABELS = SPEC_MARKS.map((hz) => (hz >= 1000 ? `${hz / 1000}k` : `${hz}`));
const VECTOR_RINGS = [1, 0.66, 0.33];
const ZERO_EQ = Object.freeze([0, 0, 0, 0, 0]);

// Silk layer palettes: [fill, stroke, amp, phaseShift, binStart, binEnd]
const SILK_PTS = 96;
const SILK_LAYERS_LIGHT = [
  ['rgba(18, 108, 212, 0.28)', 'rgba(18, 108, 212, 0.78)', 1.05, 0, 2, 150],
  ['rgba(217, 119, 6, 0.20)',  'rgba(217, 119, 6, 0.72)',  0.85, 1.7, 24, 360],
  ['rgba(14, 159, 138, 0.16)', 'rgba(14, 159, 138, 0.65)', 0.65, 3.1, 80, 720],
];
const SILK_LAYERS_DARK = [
  ['rgba(100, 210, 255, 0.16)', 'rgba(140, 224, 255, 0.88)', 1.05, 0, 2, 150],
  ['rgba(255, 159, 10, 0.13)',  'rgba(255, 196, 102, 0.78)', 0.85, 1.7, 24, 360],
  ['rgba(48, 232, 204, 0.10)',  'rgba(128, 248, 230, 0.66)', 0.65, 3.1, 80, 720],
];

// Harmonic Pitch Spiral LUT (7 octaves: C1 32.7 Hz -> B7 3951 Hz, 336 polar nodes)
const SPIRAL_PTS = 336;
const SPIRAL_HZ = new Float32Array(SPIRAL_PTS);
const SPIRAL_COS = new Float32Array(SPIRAL_PTS);
const SPIRAL_SIN = new Float32Array(SPIRAL_PTS);
const SPIRAL_R_NORM = new Float32Array(SPIRAL_PTS);
for (let i = 0; i < SPIRAL_PTS; i++) {
  const oct = i / 48; // 48 steps per octave = 4 per semitone, 7 full turns
  SPIRAL_HZ[i] = 32.7032 * Math.pow(2, oct);
  const ang = oct * Math.PI * 2 - Math.PI * 0.5; // C aligned at 12 o'clock
  SPIRAL_COS[i] = Math.cos(ang);
  SPIRAL_SIN[i] = Math.sin(ang);
  SPIRAL_R_NORM[i] = 0.18 + (oct / 7) * 0.78;
}

const CHLADNI_COUNT = 3200;
const CRT_PTS = 160;
const CRT_HZ_LUT = new Float32Array(CRT_PTS);
for (let i = 0; i < CRT_PTS; i++) {
  CRT_HZ_LUT[i] = Math.pow(10, Math.log10(24) + (i / (CRT_PTS - 1)) * (Math.log10(20000) - Math.log10(24)));
}

const SPEC_MAP_NAMES = ['THERMAL', 'VIRIDIS', 'MAGMA', 'OKLAB OCEAN', 'MONO'];
const CORR_FREQ_MARKS = [30, 60, 120, 250, 500, 1000, 2500, 5000, 10000, 16000];
const CORR_AXIS_VALS = [1, 0.5, 0, -0.5, -1];
const CORR_AXIS_LABELS = ['+1.0 MONO', '+0.5', '0.0 WIDE', '-0.5', '-1.0 INV'];
const CORR_CHIP_DEFS = [
  ['corrBands', 0, 454, 96],
  ['corrMonitor', 'stereo', 350, 74],
  ['corrMonitor', 'mono', 270, 68],
  ['corrMonitor', 'side', 196, 82],
  ['corrReset', 0, 108, 72],
];
const CORR_CHIP_TITLES = ['', 'STEREO', 'MONO', 'SIDE L-R', 'CLR DIP'];
const TONNETZ_PC_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

export class SonoraCanvasEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true });
    this.mode = 'silk';
    this.isLight = false;
    this.active = false;
    this.suspended = true;
    this.dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 3);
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

    this.sony = new SonyDeckRenderer();
    this.car = new CarAudioDeckRenderer();
    this.aero = new AeroSuiteEngine();
    this.win = new WindowsSuitesEngine();
    this.cls = new ClassicAbstractVizEngine();
    this.alien = new AlienDeckRenderer();
    this.fallout = new FalloutDeckRenderer();
    this.art = new CreativeVizEngine();
    this.hokusai = new HokusaiSuiteEngine();
    this.wyland = new WylandSuiteEngine();
    this.phenomena = new PhenomenaSuiteEngine();
    this.skunk = new SkunkWorksSuiteEngine();
    this.arch = new SonicArchitectSuiteEngine();
    this.retro = new RetroComputingSuiteEngine();
    this.tele = new BroadcastTelemetrySuite();
    this.bio = new BiomedicalLabSuite();
    this.astro = new AstrophysicsSpaceSuite();
    this.net = new CyberNetopsSuite();
    this.geo = new GeophysicsWeatherSuite();
    this.horo = new HorologyAutomataSuite();
    this.mod = new ModularEurorackSuite();
    this.phys = new PsychoacousticSuite();
    this.meq = new MasteringEqSuite();
    this.hifi8 = new PhotorealHifiSuite();
    this.cine = new CinematicWorldsSuite();
    this.qcos = new QuantumCosmosSuite();
    this.bio8 = new OrganicBioSuite();
    this.arc8 = new CyberArcadeSuite();
    this.kin8 = new KineticSculptureSuite();
    this.auto8 = new LuxuryAutomotiveSuite();
    this.lit8 = new ArchitecturalLightSuite();
    this.ndsp = new NextGenDspSuite();
    this.pcb = new CircuitPcbSuite();
    this.labSpec = new LabSpectrometerSuite();
    this.bench = new StudioBenchmarkSuite();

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

    // Shared static background cache for Pro-Q, MiniMeters, McIntosh VU, Technics VFD, Polar, Radar, Tonal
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

    // McIntosh spring-needle physics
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
    this.onAction = null;      // (actionName, param) => void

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
      this.mode.startsWith('spec-')
    );
  }

  needsPreSpec() {
    return this.active && this.mode === 'proq';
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
    this.aero.reset();
    this.win.releaseCaches();
    this.cls.releaseCaches();
    this.art.releaseCaches();
    this.hokusai.releaseCaches();
    this.wyland.releaseCaches();
    this.phenomena.releaseCaches();
    this.skunk.releaseCaches();
    this.arch.releaseCaches();
    this.retro.releaseCaches();
    this.alien.releaseCaches();
    this.fallout.releaseCaches();
  }

  setMode(mode) {
    this.resume(mode);
  }

  setShowEqLine(on) {
    const v = !!on;
    this.showEqLine = v;
    const suites = [
      this.sony, this.car, this.aero, this.win, this.cls, this.alien, this.fallout,
      this.art, this.hokusai, this.wyland, this.phenomena, this.skunk, this.arch,
      this.retro, this.tele, this.bio, this.astro, this.net, this.geo, this.horo,
      this.mod, this.phys, this.meq, this.hifi8, this.cine, this.qcos, this.bio8,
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
        this.art.setAccentColor(null);
        this.hokusai.setAccentColor(null);
        this.wyland.setAccentColor(null);
        this.phenomena.setAccentColor(null);
        this.skunk.setAccentColor(null);
        this.arch.setAccentColor(null);
        this.retro.setAccentColor(null);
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
    this.art.setAccentColor(this.accentColor);
    this.hokusai.setAccentColor(this.accentColor);
    this.wyland.setAccentColor(this.accentColor);
    this.phenomena.setAccentColor(this.accentColor);
    this.skunk.setAccentColor(this.accentColor);
    this.arch.setAccentColor(this.accentColor);
    this.retro.setAccentColor(this.accentColor);
  }

  setTheme(isLight, themeId = '') {
    this.isLight = !!isLight;
    this.themeId = themeId || (this.isLight ? 'light' : 'dark');
    this._staticKey = '';
    ambientBackdrop.setTheme(this.isLight, this.themeId);
    const suites = [
      this.sony, this.car, this.aero, this.win, this.cls, this.alien, this.fallout,
      this.art, this.hokusai, this.wyland, this.phenomena, this.skunk, this.arch,
      this.retro, this.tele, this.bio, this.astro, this.net, this.geo, this.horo,
      this.mod, this.phys, this.meq, this.hifi8, this.cine, this.qcos, this.bio8,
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
    this.car.xe744Dspl = m;
    this.car.xe744Ilm = m;
    this.car.vfdSubMode = m;
    this.hifi8.vfdSubMode = m;
    this.meq.vfdSubMode = m;
    this.auto8.vfdSubMode = m;
    this.alien.vfdSubMode = m;
    this.fallout.vfdSubMode = m;
    this._staticKey = '';
    return ['Reference Peak Hold', 'Warm Tube / Trail Contour', 'High-Contrast Studio'][m];
  }

  cycleDeckDimmer() {
    this.dimmerIdx = ((this.dimmerIdx || 0) + 1) % 4;
    const d = this.dimmerIdx;
    this.sony.dimmerIdx = d < 3 ? d : 0;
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
    // Target crisp 4K-equivalent supersampling on 1x displays while capping backing pixels cleanly at 3840x2160
    const rawDpr = Math.max(window.devicePixelRatio || 1, this.w <= 1920 ? 1.75 : 1.25);
    const maxScaleW = 3840 / Math.max(1, this.w);
    const maxScaleH = 2160 / Math.max(1, this.h);
    this.dpr = Math.max(1, Math.min(rawDpr, 3, maxScaleW, maxScaleH));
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
    this.aero.reset();
    this.win.reset();
    this.cls.reset();
    this.art.reset();
    this.hokusai.reset();
    this.wyland.reset();
    this.phenomena.reset();
    this.skunk.reset();
    this.arch.reset();
    this.retro.reset();
    this.alien.reset();
    this.fallout.reset();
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

  _applyLegacyArchiveDamper(data, dt) {
    if (!data) return data;
    // Preserve crisp reference ballistics on Hardware Decks, Mastering EQs, Scopes & Spectrometers
    const isLegacyArchive = /^(cine-|qcos-|bio8-|arc8-|kin8-|lit8-|ukiyo-|wyland-|phen-|jet-|art-|astro-|geo-|horo-|auto8-|cls-|aero-|win-)/.test(this.mode || '');
    if (!isLegacyArchive) return data;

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

    // 1. Full-bleed Canvas suites that paint an opaque background over sovAmbientCanvas:
    // overlay non-destructive Cinema/Neon key-light washes & optional Ambient Orbs (O).
    const isFullBleedOpaqueSuite = /^(art-|ukiyo-|wyland-|phen-|jet-|tele-|bio-|astro-|net-|geo-|mod-|phys-|cine-|qcos-|bio8-|kin8-|lit8-|ndsp-|pcb-|spec-|ecu-)/.test(mode)
      || (mode.startsWith('arc8-') && mode !== 'arc8-pinball');
    if (isFullBleedOpaqueSuite) {
      const needRig = ambientBackdrop.lightingRig === 'cinema' || ambientBackdrop.lightingRig === 'neon';
      if (needRig || ambientBackdrop.enabled) {
        ambientBackdrop.renderOverlay(ctx, w, h, energy, this._dt, {
          drawRig: needRig,
          drawOrbs: ambientBackdrop.enabled,
        });
      }
    }

    // 2. Universal Hardware Deck Display Dimmer & High-Output Emissive Boost
    const isHardwareDeck = /^(hw-|sony-|car-|hifi8-|alien-|fallout-|meq-|auto8-|mcintosh$|vfd$|teenage$)/.test(mode);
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

    if (this.mode.startsWith('hw-') || this.mode.startsWith('sony-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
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
      this.aero.render(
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
      this.win.render(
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
      this.cls.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt);
      return;
    }

    if (this.mode.startsWith('art-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this.art.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt);
      return;
    }

    if (this.mode.startsWith('ukiyo-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this.hokusai.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt);
      return;
    }

    if (this.mode.startsWith('wyland-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this.wyland.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt);
      return;
    }

    if (this.mode.startsWith('phen-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this.phenomena.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt);
      return;
    }

    if (this.mode.startsWith('jet-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this.skunk.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt);
      return;
    }

    if (this.mode.startsWith('arch-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this.arch.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt);
      return;
    }

    if (this.mode.startsWith('retro-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this.retro.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt);
      return;
    }

    if (this.mode.startsWith('tele-')) {
      this.tele.render(this.ctx, this.w, this.h, this.mode, data, this._dt);
      return;
    }

    if (this.mode.startsWith('bio-')) {
      this.bio.render(this.ctx, this.w, this.h, this.mode, data, this._dt);
      return;
    }

    if (this.mode.startsWith('astro-')) {
      this.astro.render(this.ctx, this.w, this.h, this.mode, data, this._dt);
      return;
    }

    if (this.mode.startsWith('net-')) {
      this.net.render(this.ctx, this.w, this.h, this.mode, data, this._dt);
      return;
    }

    if (this.mode.startsWith('geo-')) {
      this.geo.render(this.ctx, this.w, this.h, this.mode, data, this._dt);
      return;
    }

    if (this.mode.startsWith('horo-')) {
      this.horo.render(this.ctx, this.w, this.h, this.mode, data, this._dt);
      return;
    }

    if (this.mode.startsWith('mod-')) {
      this.mod.render(this.ctx, this.w, this.h, this.mode, data, this._dt);
      return;
    }

    if (this.mode.startsWith('phys-')) {
      this.phys.render(this.ctx, this.w, this.h, this.mode, data, this._dt);
      return;
    }
    if (this.mode.startsWith('meq-')) {
      this.meq.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt, this.getEqGains(), this.getEqFreqs(), this.getEqQs());
      return;
    }
    if (this.mode.startsWith('hifi8-')) { this.hifi8.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('cine-')) { this.cine.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('qcos-')) { this.qcos.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('bio8-')) { this.bio8.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('arc8-')) { this.arc8.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('kin8-')) { this.kin8.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('auto8-')) { this.auto8.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('lit8-')) { this.lit8.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('ndsp-')) { this.ndsp.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('pcb-')) { this.pcb.showEqLine = this.showEqLine; this.pcb.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('spec-')) { this.labSpec.showEqLine = this.showEqLine; this.labSpec.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode.startsWith('bench-')) { this.bench.render(this.ctx, this.w, this.h, this.mode, data, this.getTrackTitle(), this._dt); return; }
    if (this.mode === 'ecu-tunebench') { this._drawTuneBenchEcu(this.ctx, this.w, this.h, data); return; }

    if (this.mode.startsWith('alien-')) {
      if (this.staticCanvas.width > 1) {
        this.staticCanvas.width = 1;
        this.staticCanvas.height = 1;
        this._staticKey = '';
      }
      this.alien.render(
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
      this.fallout.render(
        this.ctx, this.w, this.h, this.mode, data,
        this.getEqGains(), this.getEqFreqs(), this.getEqQs(),
        this.getTrackTitle(), this.getVolume(), this._dt, this.getIsPlaying()
      );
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
      case 'mcintosh':    this._drawMcIntoshVU(data); break;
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

  /* ========================================================================
     Pro-Q 4 Reference Analyzer + Pre-EQ Ghost + Draggable Limiter + Piano Roll
     ======================================================================== */
  _drawProQ(data) {
    const { ctx, w, h, dpr, isLight } = this;
    const { pianoH, plotTop, plotBot, plotH, eqZeroY, eqDbScale, limTopY, limSpanPx } = this._proqLayout();
    const pTop = plotBot + 4;
    const spanLog = PROQ_MAX_LOG - PROQ_MIN_LOG;
    const f = data.freqMain;
    const sFloat = data.specSmooth;
    const sPeaks = data.specPeaks;
    const sPre = data.specPre;
    const sr = data.sampleRate || 48000;
    const binHz = (sr / 2) / f.length;
    const preLen = sPre ? sPre.length : 1024;
    const preBinHz = (sr / 2) / preLen;
    const N = PROQ_PTS;

    // Rebuild frequency/piano LUTs + static background layer only on resize/theme/sampleRate change
    const staticKey = `proq2:${w}x${h}:${dpr}:${isLight}:${sr}:${f.length}`;
    if (this._staticKey !== staticKey) {
      this._staticKey = staticKey;
      const sctx = this._ensureStaticCanvas();
      sctx.clearRect(0, 0, w, h);

      sctx.font = '500 10px "SF Mono", ui-monospace, monospace';
      sctx.textAlign = 'center';
      sctx.strokeStyle = isLight ? 'rgba(15,23,42,0.07)' : 'rgba(255,255,255,0.065)';
      sctx.fillStyle = isLight ? 'rgba(15,23,42,0.46)' : 'rgba(255,255,255,0.40)';
      sctx.lineWidth = 1;
      sctx.beginPath();
      for (let i = 0; i < PROQ_FREQS.length; i++) {
        const x = ((Math.log10(PROQ_FREQS[i]) - PROQ_MIN_LOG) / spanLog) * w;
        sctx.moveTo(x, plotTop); sctx.lineTo(x, plotBot);
        sctx.fillText(PROQ_FREQ_LABELS[i], x, plotTop - 9);
      }
      sctx.stroke();

      // Dual Vertical Scales: Left = Spectrum dBFS (-12..-60), Right = Symmetric EQ Gain (+15..0..-15 dB)
      const eqMarks = [15, 9, 3, 0, -3, -9, -15];
      for (let idx = 0; idx < eqMarks.length; idx++) {
        const eqDb = eqMarks[idx];
        const y = Math.round(eqZeroY - eqDb * eqDbScale) + 0.5;
        sctx.strokeStyle = eqDb === 0
          ? (isLight ? 'rgba(2,132,199,0.28)' : 'rgba(56,189,248,0.26)')
          : (isLight ? 'rgba(15,23,42,0.06)' : 'rgba(255,255,255,0.05)');
        sctx.beginPath(); sctx.moveTo(0, y); sctx.lineTo(w, y); sctx.stroke();

        sctx.textAlign = 'right';
        sctx.fillStyle = eqDb === 0
          ? (isLight ? 'rgba(2,132,199,0.75)' : 'rgba(100,210,255,0.72)')
          : (isLight ? 'rgba(180,83,9,0.58)' : 'rgba(255,209,102,0.52)');
        sctx.fillText(eqDb > 0 ? `+${eqDb}` : `${eqDb}`, w - 12, y - 3);
      }

      const specMarks = [-12, -24, -36, -48, -60];
      sctx.textAlign = 'left';
      sctx.fillStyle = isLight ? 'rgba(15,23,42,0.34)' : 'rgba(148,163,184,0.38)';
      for (let idx = 0; idx < specMarks.length; idx++) {
        const sdb = specMarks[idx];
        const sy = plotBot - ((sdb + 72) / 72) * (plotH * 0.90);
        if (sy > plotTop + 22 && sy < plotBot - 8) {
          sctx.fillText(`${sdb}`, 10, sy - 2);
        }
      }

      // Precompute 256-point curve X & sub-bin float FFT indices
      for (let i = 0; i < N; i++) {
        this.proqX[i] = (i / (N - 1)) * w;
        this.proqExactBin[i] = Math.min(f.length - 1, Math.max(1, this.proqHz[i] / binHz));
        this.proqPreBin[i] = Math.min(preLen - 1, Math.max(1, this.proqHz[i] / preBinHz));
      }

      // Cached spectrum fill gradient (respects user Spectrum Color override if set)
      const ac = this.accentColor;
      const specGrad = ctx.createLinearGradient(0, plotTop, 0, plotBot);
      if (ac) {
        specGrad.addColorStop(0, ac.rgba34);
        specGrad.addColorStop(0.55, ac.rgba18);
        specGrad.addColorStop(1, 'rgba(0,0,0,0)');
      } else {
        specGrad.addColorStop(0, isLight ? 'rgba(217,119,6,0.30)' : 'rgba(255,196,86,0.25)');
        specGrad.addColorStop(0.55, isLight ? 'rgba(18,108,212,0.14)' : 'rgba(100,210,255,0.13)');
        specGrad.addColorStop(1, 'rgba(0,0,0,0)');
      }
      this._proqSpecGrad = specGrad;
      this._proqEqKey = '';

      // Precompute 88-key piano geometry & render static unlit keyboard onto staticCanvas
      sctx.fillStyle = isLight ? 'rgba(15,23,42,0.06)' : 'rgba(255,255,255,0.05)';
      sctx.fillRect(0, pTop, w, pianoH);
      for (let k = 0; k < 88; k++) {
        const midi = 21 + k;
        const hz = 440 * Math.pow(2, (midi - 69) / 12);
        const hzNext = 440 * Math.pow(2, (midi + 1 - 69) / 12);
        const x0 = ((Math.log10(hz) - PROQ_MIN_LOG) / spanLog) * w;
        const kw = Math.max(2, ((Math.log10(hzNext) - PROQ_MIN_LOG) / spanLog) * w - x0);
        this.pianoX0[k] = x0;
        this.pianoKW[k] = kw;
        this.pianoBin[k] = Math.min(f.length - 1, Math.max(1, Math.round(hz / binHz)));
        const pc = midi % 12;
        const isBlack = pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
        if (!isBlack) {
          sctx.fillStyle = isLight ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.11)';
          sctx.fillRect(x0 + 0.5, pTop, Math.max(1, kw - 1), pianoH);
        }
      }
      for (let k = 0; k < 88; k++) {
        const midi = 21 + k;
        const pc = midi % 12;
        const isBlack = pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
        if (isBlack) {
          sctx.fillStyle = isLight ? 'rgba(15,23,42,0.55)' : 'rgba(6,7,10,0.85)';
          sctx.fillRect(this.pianoX0[k], pTop, Math.max(1.5, this.pianoKW[k]), pianoH * 0.6);
        } else if (pc === 0) {
          sctx.fillStyle = isLight ? 'rgba(15,23,42,0.5)' : 'rgba(255,255,255,0.42)';
          sctx.font = '600 8.5px "SF Mono", ui-monospace, monospace';
          sctx.textAlign = 'left';
          sctx.fillText(`C${Math.floor(midi / 12) - 1}`, this.pianoX0[k] + 2, pTop + pianoH - 4);
        }
      }
    }

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.staticCanvas, 0, 0, w, h);

    const px = this.proqX, py = this.proqY, ppy = this.proqPY, preY = this.proqPreY;
    const pBin = this.proqExactBin, pTilt = this.proqTilt;
    let scaleMult = 1.0;
    const inv255 = 1 / 255;

    if (sFloat && sPeaks) {
      for (let i = 0; i < N; i++) {
        const eb = pBin[i];
        const sm = Math.min(1, this._sampleFloat(sFloat, eb));
        const pk = Math.min(1, Math.max(sm, this._sampleFloat(sPeaks, eb) * 0.96));
        this.proqSmooth[i] = sm;
        this.proqPeaks[i] = pk;
      }
    } else {
      const smAlpha = 1 - Math.exp(-this._dt * 26);
      const pkDecay = 0.22 * this._dt;
      for (let i = 0; i < N; i++) {
        const val = Math.min(1, f[pBin[i] | 0] * inv255 * pTilt[i]);
        const sm = this.proqSmooth[i] + (val - this.proqSmooth[i]) * smAlpha;
        this.proqSmooth[i] = sm;
        this.proqPeaks[i] = Math.max(sm, this.proqPeaks[i] - pkDecay);
      }
    }

    if (this.proqNormalize) {
      let maxSm = 0;
      for (let i = 4; i < N - 2; i++) {
        if (this.proqSmooth[i] > maxSm) maxSm = this.proqSmooth[i];
      }
      if (maxSm > 0.12) scaleMult = Math.min(4.2, Math.max(1.0, 0.92 / maxSm));
    }

    const scaleY = plotH * 0.88;
    for (let i = 0; i < N; i++) {
      py[i] = plotBot - Math.min(0.98, this.proqSmooth[i] * scaleMult) * scaleY;
      ppy[i] = plotBot - Math.min(0.99, this.proqPeaks[i] * scaleMult) * scaleY;
    }

    // Optional Pre-EQ Ghost Spectrum (renders input spectrum behind Post-DSP curve when EQ/DSP is active!)
    if (data.preActive && sPre) {
      const preBins = this.proqPreBin;
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const vPre = Math.min(0.98, this._sampleFloat(sPre, preBins[i]) * scaleMult);
        preY[i] = plotBot - vPre * scaleY;
        if (i === 0) ctx.moveTo(px[i], preY[i]); else ctx.lineTo(px[i], preY[i]);
      }
      ctx.strokeStyle = isLight ? 'rgba(71, 85, 105, 0.45)' : 'rgba(148, 163, 184, 0.42)';
      ctx.lineWidth = 1.3;
      ctx.setLineDash([3, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Optional Voxengo SPAN Phase-Accurate MID vs SIDE Dual Overlay (on-demand zero CPU cost when off)
    if (this.proqMsOverlay && data.msActive && data.specMid && data.specSide) {
      const sMid = data.specMid, sSide = data.specSide;
      const msScale = (sMid.length - 1) / Math.max(1, f.length - 1);

      // Side channel (Coral/Rose fill + crisp stroke)
      ctx.beginPath();
      ctx.moveTo(0, plotBot);
      for (let i = 0; i < N; i++) {
        const vS = Math.min(0.98, this._sampleFloat(sSide, pBin[i] * msScale) * scaleMult);
        const sy = plotBot - vS * scaleY;
        ctx.lineTo(px[i], sy);
      }
      ctx.lineTo(w, plotBot);
      ctx.closePath();
      ctx.fillStyle = isLight ? 'rgba(225, 29, 72, 0.12)' : 'rgba(251, 113, 133, 0.14)';
      ctx.fill();
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const vS = Math.min(0.98, this._sampleFloat(sSide, pBin[i] * msScale) * scaleMult);
        const sy = plotBot - vS * scaleY;
        if (i === 0) ctx.moveTo(px[i], sy); else ctx.lineTo(px[i], sy);
      }
      ctx.strokeStyle = isLight ? '#e11d48' : '#fb7185';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Mid channel (Cyan curve)
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const vM = Math.min(0.98, this._sampleFloat(sMid, pBin[i] * msScale) * scaleMult);
        const my = plotBot - vM * scaleY;
        if (i === 0) ctx.moveTo(px[i], my); else ctx.lineTo(px[i], my);
      }
      ctx.strokeStyle = isLight ? '#0284c7' : '#38bdf8';
      ctx.lineWidth = 1.65;
      ctx.stroke();
    }

    // Optional Mastering Target Reference Curve (-3 dB/oct Pink, Harman Target, or Studio Flat)
    if (this.refTargetMode && this.refTargetMode !== 'off') {
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const hz = this.proqHz[i];
        let refNorm = 0.62;
        if (this.refTargetMode === 'pink') {
          refNorm = 0.68 - Math.log2(hz / 100) * 0.042;
        } else if (this.refTargetMode === 'harman') {
          const subLift = 0.14 / (1 + Math.exp(Math.log2(hz / 115) * 2.1));
          const earDip = -0.05 * Math.exp(-Math.pow(Math.log2(hz / 2800), 2) * 1.4);
          const airRoll = -Math.max(0, Math.log2(hz / 1000)) * 0.036;
          refNorm = 0.58 + subLift + earDip + airRoll;
        }
        const ry = plotBot - Math.max(0.08, Math.min(0.95, refNorm)) * scaleY;
        if (i === 0) ctx.moveTo(px[i], ry); else ctx.lineTo(px[i], ry);
      }
      ctx.strokeStyle = isLight ? 'rgba(16, 185, 129, 0.72)' : 'rgba(52, 211, 153, 0.68)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Optional Frozen Reference Spectrum Snapshot (Voxengo SPAN / Pro-Q Freeze)
    if (data.frozenActive) {
      const ff = data.frozenFloat;
      const ffb = data.frozenFreq;
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const vF = ff ? this._sampleFloat(ff, pBin[i]) : ffb[pBin[i] | 0] * inv255 * pTilt[i];
        const fy = plotBot - Math.min(0.98, vF * scaleMult) * scaleY;
        if (i === 0) ctx.moveTo(px[i], fy); else ctx.lineTo(px[i], fy);
      }
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Peak hold envelope
    ctx.beginPath();
    ctx.moveTo(px[0], ppy[0]);
    for (let i = 1; i < N; i++) ctx.lineTo(px[i], ppy[i]);
    ctx.strokeStyle = this.accentColor ? this.accentColor.rgba34 : (isLight ? 'rgba(2, 132, 199, 0.30)' : 'rgba(100, 210, 255, 0.26)');
    ctx.lineWidth = 1.15;
    ctx.stroke();

    // Main smooth 256-pt sub-pixel spectrum curve
    ctx.beginPath();
    ctx.moveTo(0, plotBot);
    ctx.lineTo(px[0], py[0]);
    for (let i = 1; i < N; i++) {
      ctx.quadraticCurveTo(px[i - 1], py[i - 1], (px[i - 1] + px[i]) * 0.5, (py[i - 1] + py[i]) * 0.5);
    }
    ctx.lineTo(w, plotBot);
    ctx.closePath();
    ctx.fillStyle = this._proqSpecGrad;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(px[0], py[0]);
    for (let i = 1; i < N; i++) ctx.lineTo(px[i], py[i]);
    ctx.strokeStyle = this.accentColor ? this.accentColor.hex : (isLight ? '#b45309' : '#ffd166');
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Top-left Clickable Analyzer Utility Chips: [M/S] [NORM] [ZONES] [PEAKS]
    {
      const chips = [
        ['M/S', 48, 38, !!this.proqMsOverlay, '#38bdf8'],
        ['NORM', 91, 46, !!this.proqNormalize, '#fbbf24'],
        ['ZONES', 142, 50, this.showFreqZones !== false, '#34d399'],
        ['PEAKS', 197, 52, !!this.showPeakCallouts, '#38bdf8'],
      ];
      ctx.font = '700 8.5px "SF Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      for (let c = 0; c < chips.length; c++) {
        const [lbl, cx0, cw, active, col] = chips[c];
        const hov = this.proqHoverChip === c;
        ctx.fillStyle = active
          ? (isLight ? 'rgba(255,255,255,0.94)' : 'rgba(14,22,34,0.92)')
          : (isLight ? 'rgba(255,255,255,0.58)' : 'rgba(10,14,20,0.58)');
        ctx.strokeStyle = active ? col : (hov ? '#94a3b8' : (isLight ? 'rgba(15,23,42,0.16)' : 'rgba(255,255,255,0.14)'));
        ctx.lineWidth = active || hov ? 1.2 : 1;
        ctx.beginPath(); ctx.roundRect(cx0, 49, cw, 17, 999); ctx.fill(); ctx.stroke();
        ctx.fillStyle = active ? col : (isLight ? 'rgba(15,23,42,0.60)' : 'rgba(148,163,184,0.72)');
        ctx.fillText(lbl, cx0 + cw * 0.5, 60.5);
      }
      if (this.proqMsOverlay) {
        ctx.font = '700 8.5px "SF Mono", ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillStyle = isLight ? '#0284c7' : '#38bdf8';
        ctx.fillText('● MID', 258, 60.5);
        ctx.fillStyle = isLight ? '#e11d48' : '#fb7185';
        ctx.fillText('● SIDE', 298, 60.5);
      }
    }

    // Multi-Peak "Spectrum Grab" Resonance Callouts (up to Top-3 distinct peaks, high-contrast pills)
    if (this.showPeakCallouts) {
      const topI = this._topPeaksIdx, topV = this._topPeaksVal;
      topI[0] = -1; topI[1] = -1; topI[2] = -1;
      topV[0] = 0; topV[1] = 0; topV[2] = 0;
      const smArr = this.proqSmooth;
      for (let i = 6; i < N - 6; i++) {
        const v = smArr[i];
        if (v < 0.34) continue;
        if (v >= smArr[i - 1] && v >= smArr[i + 1] && v > smArr[i - 3] + 0.015 && v > smArr[i + 3] + 0.015) {
          let nearSlot = -1;
          for (let s = 0; s < 3; s++) {
            if (topI[s] >= 0 && Math.abs(i - topI[s]) < 34) { nearSlot = s; break; }
          }
          if (nearSlot >= 0) {
            if (v > topV[nearSlot]) { topI[nearSlot] = i; topV[nearSlot] = v; }
          } else {
            let minSlot = 0;
            if (topV[1] < topV[minSlot]) minSlot = 1;
            if (topV[2] < topV[minSlot]) minSlot = 2;
            if (v > topV[minSlot]) { topI[minSlot] = i; topV[minSlot] = v; }
          }
        }
      }
      ctx.font = '600 9.5px "SF Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      for (let s = 0; s < 3; s++) {
        const idx = topI[s];
        if (idx < 0) continue;
        const gx = px[idx], gy = py[idx];
        const hz = this.proqHz[idx];
        const midi = Math.round(69 + 12 * Math.log2(hz / 440));
        const noteStr = `${CHROMA_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
        const fTxt = hz >= 1000 ? `${(hz / 1000).toFixed(2)}k` : `${Math.round(hz)}Hz`;
        const lbl = `${noteStr} · ${fTxt}`;
        const pw = ctx.measureText(lbl).width + 12;
        const lx = Math.min(w - pw * 0.5 - 12, Math.max(pw * 0.5 + 12, gx));
        const ly = Math.max(plotTop + 26, gy - 14);
        ctx.fillStyle = isLight ? 'rgba(255,255,255,0.88)' : 'rgba(11,15,22,0.86)';
        ctx.strokeStyle = isLight ? 'rgba(2,132,199,0.40)' : 'rgba(56,189,248,0.42)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.roundRect(lx - pw * 0.5, ly - 10, pw, 15, 4); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(gx, gy, s === 0 ? 3.8 : 3, 0, Math.PI * 2);
        ctx.fillStyle = isLight ? '#0284c7' : '#38bdf8';
        ctx.fill();
        ctx.fillStyle = isLight ? '#0f172a' : '#e0f2fe';
        ctx.fillText(lbl, lx, ly + 0.5);
      }
    }

    // Live 5-Band Parametric EQ (Gain, Freq, Q) + DBFB/DSEE Composite Response Curve (Symmetric eqZeroY)
    const eqGains = this.getEqGains();
    const eqFreqs = this.getEqFreqs();
    const eqQs = this.getEqQs();
    const eqKey = `${plotTop}:${plotH}:${data.dbfb ? 1 : 0}:${data.dsee ? 1 : 0}:${data.eqAdaptiveQ ? 1 : 0}:${eqGains.join(',')}:${eqFreqs.join(',')}:${eqQs.join(',')}`;
    if (this._proqEqKey !== eqKey) {
      this._proqEqKey = eqKey;
      for (let i = 0; i < N; i++) {
        const hz = this.proqHz[i];
        let totalDb = 0;
        if (data.dbfb) totalDb += 5.5 * Math.exp(-Math.pow(Math.log2(hz / 58), 2) * 1.3);
        if (data.dsee && hz > 5000) totalDb += 3.8 / (1 + Math.exp(-Math.log2(hz / 10500) * 2.4));
        for (let idx = 0; idx < 5; idx++) {
          const g = eqGains[idx] || 0;
          if (Math.abs(g) < 0.05) continue;
          const f0 = eqFreqs[idx] || PROQ_EQ_FREQS[idx];
          const qBase = eqQs[idx] || 1.0;
          const qVal = data.eqAdaptiveQ ? Math.min(12, qBase * (1 + Math.abs(g) * 0.085)) : qBase;
          const oct = Math.log2(hz / f0);
          if (idx === 0) totalDb += g / (1 + Math.exp(oct * (1.8 + qVal * 0.6)));
          else if (idx === 4) totalDb += g / (1 + Math.exp(-oct * (1.8 + qVal * 0.6)));
          else totalDb += g * Math.exp(-(oct * oct) * (1.25 * qVal * qVal));
        }
        this.proqEqY[i] = Math.max(plotTop + 17, Math.min(plotBot - 4, eqZeroY - totalDb * eqDbScale));
      }
    }

    const activeBand = this.proqDragBand >= 0 ? this.proqDragBand : this.proqHoverBand;
    const bandColors = ['#ff6b4a', '#ff9f0a', '#ffd166', '#30e8cc', '#64d2ff'];

    // Optional Musical Frequency-Zone Cheat-Sheet Strip (Audio Issues EQ inspiration)
    if (this.showFreqZones !== false) {
      const zones = [
        ['SUB', 24, 60], ['BOOM', 60, 140], ['MUD', 140, 320], ['BOXY', 320, 700],
        ['NASAL', 700, 1500], ['PRESENCE', 1500, 3400], ['HARSH', 3400, 6200],
        ['SIBILANCE', 6200, 10500], ['AIR', 10500, 20000],
      ];
      const hotHz = activeBand >= 0 ? (eqFreqs[activeBand] || PROQ_EQ_FREQS[activeBand]) : -1;
      ctx.font = '600 8px "SF Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      for (let z = 0; z < zones.length; z++) {
        const [lbl, f0, f1] = zones[z];
        const x0 = ((Math.log10(f0) - PROQ_MIN_LOG) / spanLog) * w;
        const x1 = ((Math.log10(f1) - PROQ_MIN_LOG) / spanLog) * w;
        const zw = x1 - x0;
        if (zw < 26) continue;
        const isZoneHot = hotHz >= f0 && hotHz < f1;
        ctx.fillStyle = isZoneHot
          ? (isLight ? 'rgba(217,119,6,0.18)' : 'rgba(255,209,102,0.18)')
          : (isLight ? 'rgba(15,23,42,0.045)' : 'rgba(255,255,255,0.038)');
        ctx.fillRect(x0 + 1, plotTop + 2, zw - 2, 13);
        ctx.fillStyle = isZoneHot
          ? (isLight ? '#b45309' : '#ffd166')
          : (isLight ? 'rgba(15,23,42,0.48)' : 'rgba(148,163,184,0.58)');
        ctx.fillText(lbl, x0 + zw * 0.5, plotTop + 11.5);
      }
    }

    if (this.showEqLine) {
    // Translucent Colored Per-Band Bell/Shelf Fills for ALL active bands (Infinity EQ / Pro-Q / Ozone)
    for (let b = 0; b < 5; b++) {
      const gBand = eqGains[b] || 0;
      if (Math.abs(gBand) < 0.1) continue;
      const fBand = eqFreqs[b] || PROQ_EQ_FREQS[b];
      const qBase = eqQs[b] || 1.0;
      const qBand = data.eqAdaptiveQ ? Math.min(12, qBase * (1 + Math.abs(gBand) * 0.085)) : qBase;
      const isHotBand = b === activeBand;
      ctx.beginPath();
      ctx.moveTo(px[0], eqZeroY);
      for (let i = 0; i < N; i += 2) {
        const oct = Math.log2(this.proqHz[i] / fBand);
        let bDb = 0;
        if (b === 0) bDb = gBand / (1 + Math.exp(oct * (1.8 + qBand * 0.6)));
        else if (b === 4) bDb = gBand / (1 + Math.exp(-oct * (1.8 + qBand * 0.6)));
        else bDb = gBand * Math.exp(-(oct * oct) * (1.25 * qBand * qBand));
        ctx.lineTo(px[i], Math.max(plotTop + 17, Math.min(plotBot - 4, eqZeroY - bDb * eqDbScale)));
      }
      ctx.lineTo(px[N - 1], eqZeroY);
      ctx.closePath();
      ctx.fillStyle = `${bandColors[b]}${isHotBand ? '36' : '20'}`;
      ctx.fill();
    }

    // Live 3-Band Dynamic Resonance Suppressor ("Soothe" De-Harshing) Attenuation Dip Overlay
    if (data.sootheDepth > 0.005 && data.sootheReduction && data.sootheFreqs) {
      const sRed = data.sootheReduction;
      const sFrq = data.sootheFreqs;
      ctx.beginPath();
      ctx.moveTo(px[0], eqZeroY);
      for (let i = 0; i < N; i += 2) {
        const hz = this.proqHz[i];
        let dipDb = 0;
        for (let b = 0; b < 3; b++) {
          if (sRed[b] < -0.04) {
            const oct = Math.log2(hz / sFrq[b]);
            dipDb += sRed[b] * Math.exp(-(oct * oct) * 11.5);
          }
        }
        ctx.lineTo(px[i], eqZeroY - dipDb * eqDbScale);
      }
      ctx.lineTo(px[N - 1], eqZeroY);
      ctx.closePath();
      ctx.fillStyle = isLight ? 'rgba(2, 132, 199, 0.24)' : 'rgba(56, 189, 248, 0.26)';
      ctx.fill();
      ctx.strokeStyle = isLight ? '#0284c7' : '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Summed Master Parametric EQ Curve
    const eqY = this.proqEqY;
    ctx.beginPath();
    ctx.moveTo(px[0], eqY[0]);
    for (let i = 1; i < N; i++) ctx.lineTo(px[i], eqY[i]);
    ctx.strokeStyle = isLight ? '#d97706' : '#ffbf3c';
    ctx.lineWidth = 2.3;
    ctx.stroke();

    // Interactive Draggable Brickwall Limiter Ceiling Bar (genuinely alters master audio output!)
    {
      const ceilDb = Math.max(-36, Math.min(0, this.getLimiterCeiling()));
      const grDb = data.gainReduction || 0;
      const limY = limTopY + (-ceilDb / 36) * limSpanPx;
      const limHot = this.proqDragLimiter || this.proqHoverLimiter || grDb < -0.25;

      if (ceilDb < -1.5 || grDb < -0.2) {
        ctx.fillStyle = grDb < -0.4
          ? (isLight ? 'rgba(239, 68, 68, 0.08)' : 'rgba(255, 75, 58, 0.075)')
          : (isLight ? 'rgba(245, 158, 11, 0.045)' : 'rgba(255, 170, 56, 0.04)');
        ctx.fillRect(0, plotTop + 16, w, Math.max(0, limY - (plotTop + 16)));
      }

      ctx.save();
      ctx.strokeStyle = grDb < -0.35
        ? '#ff453a'
        : limHot
          ? (isLight ? '#ea580c' : '#ff9f43')
          : (isLight ? 'rgba(234, 88, 12, 0.55)' : 'rgba(255, 126, 71, 0.50)');
      ctx.lineWidth = limHot ? 1.8 : 1.25;
      ctx.setLineDash(limHot ? [8, 4] : [5, 5]);
      ctx.beginPath();
      ctx.moveTo(0, limY);
      ctx.lineTo(w, limY);
      ctx.stroke();
      ctx.setLineDash([]);

      if (grDb < -0.15) {
        const grPx = Math.min(plotBot - limY, Math.abs(grDb) * (limSpanPx / 36) * 1.35);
        ctx.fillStyle = 'rgba(255, 69, 58, 0.88)';
        ctx.fillRect(w - 8, limY, 5, grPx);
      }

      const limTxt = grDb < -0.15
        ? `LIMIT ${ceilDb.toFixed(1)} dB · GR ${grDb.toFixed(1)} dB`
        : `LIMITER ${ceilDb.toFixed(1)} dB ↕`;
      ctx.font = '600 9.5px "SF Mono", ui-monospace, monospace';
      const pillW = ctx.measureText(limTxt).width + 16;
      const pillX = w - pillW - 14;
      const pillY = Math.max(plotTop + 16, Math.min(plotBot - 20, limY - 9.5));
      ctx.fillStyle = isLight ? 'rgba(255,255,255,0.94)' : 'rgba(14,16,22,0.94)';
      ctx.strokeStyle = grDb < -0.35 ? '#ff453a' : limHot ? '#ff9f43' : 'rgba(255,126,71,0.58)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, 19, 999);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = grDb < -0.35 ? (isLight ? '#dc2626' : '#ff6961') : (isLight ? '#9a3412' : '#ffbe76');
      ctx.textAlign = 'center';
      ctx.fillText(limTxt, pillX + pillW * 0.5, pillY + 13);
      ctx.restore();
    }

    for (let idx = 0; idx < 5; idx++) {
      const g = eqGains[idx] || 0;
      const f0 = eqFreqs[idx] || PROQ_EQ_FREQS[idx];
      const qVal = eqQs[idx] || 1.0;
      const x = ((Math.log10(f0) - PROQ_MIN_LOG) / spanLog) * w;
      const y = eqZeroY - g * eqDbScale;
      const isHot = idx === activeBand;
      const isSolo = data.eqSoloBand === idx;
      const isSurf = idx === 2 && !!data.surfPitch;
      const bCol = bandColors[idx];

      if (Math.abs(g) > 0.15) {
        ctx.beginPath();
        ctx.moveTo(x, eqZeroY);
        ctx.lineTo(x, y);
        ctx.strokeStyle = `${bCol}66`;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      if (isSurf) {
        ctx.beginPath(); ctx.arc(x, y, 16, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (isHot || isSolo) {
        ctx.beginPath(); ctx.arc(x, y, isSolo ? 17 : 14, 0, Math.PI * 2);
        ctx.fillStyle = isSolo ? 'rgba(56,189,248,0.28)' : `${bCol}33`;
        ctx.fill();
      }
      ctx.beginPath(); ctx.arc(x, y, isHot || isSolo ? 7.5 : 5.5, 0, Math.PI * 2);
      ctx.fillStyle = isSolo ? '#38bdf8' : (isHot || Math.abs(g) > 0.1 ? bCol : (isLight ? '#475569' : '#8e95a3'));
      ctx.fill();
      ctx.strokeStyle = isLight ? '#fff' : '#06070a';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      if (isHot || isSolo) {
        const hzLbl = f0 >= 1000 ? `${(f0 / 1000).toFixed(2)} kHz` : `${Math.round(f0)} Hz`;
        const tag = isSolo ? 'SOLO ' : isSurf ? 'SURF ' : '';
        const txt = `${tag}B${idx + 1} · ${hzLbl} · ${g > 0 ? '+' : ''}${g.toFixed(1)} dB · Q ${qVal.toFixed(2)}`;
        ctx.font = '600 10.5px "SF Mono", ui-monospace, monospace';
        const tw = ctx.measureText(txt).width + 16;
        const bx = Math.min(w - tw * 0.5 - 8, Math.max(tw * 0.5 + 8, x));
        const by = Math.max(plotTop + 30, y - 22);
        ctx.fillStyle = isLight ? 'rgba(255,255,255,0.94)' : 'rgba(12,14,20,0.94)';
        ctx.strokeStyle = isSolo ? '#38bdf8' : bCol;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.roundRect(bx - tw * 0.5, by - 11, tw, 20, 999); ctx.fill(); ctx.stroke();
        ctx.fillStyle = isLight ? '#0f172a' : '#f8fafc';
        ctx.textAlign = 'center';
        ctx.fillText(txt, bx, by + 2.5);
      }
    }
    } // end showEqLine

    // Overdraw ONLY active lit keys on the 88-key piano roll
    let anyLit = false;
    for (let k = 0; k < 88; k++) {
      const energy = sFloat ? sFloat[this.pianoBin[k]] : f[this.pianoBin[k]] * inv255;
      if (energy > 0.36) {
        this.pianoLit[k] = 1;
        anyLit = true;
      } else {
        this.pianoLit[k] = 0;
      }
    }
    if (anyLit) {
      ctx.fillStyle = 'rgba(255, 196, 86, 0.65)';
      for (let k = 0; k < 88; k++) {
        if (!this.pianoLit[k]) continue;
        const midi = 21 + k;
        const pc = midi % 12;
        const isBlack = pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
        if (!isBlack) {
          ctx.fillStyle = 'rgba(255, 196, 86, 0.68)';
          ctx.fillRect(this.pianoX0[k] + 0.5, pTop, Math.max(1, this.pianoKW[k] - 1), pianoH);
          if (pc === 0) {
            ctx.fillStyle = isLight ? 'rgba(15,23,42,0.5)' : 'rgba(255,255,255,0.42)';
            ctx.font = '600 8.5px "SF Mono", ui-monospace, monospace';
            ctx.textAlign = 'left';
            ctx.fillText(`C${Math.floor(midi / 12) - 1}`, this.pianoX0[k] + 2, pTop + pianoH - 4);
          }
        }
      }
      for (let k = 0; k < 88; k++) {
        const midi = 21 + k;
        const pc = midi % 12;
        const isBlack = pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
        if (!isBlack) continue;
        const neighborLit = (k > 0 && this.pianoLit[k - 1]) || (k < 87 && this.pianoLit[k + 1]);
        if (this.pianoLit[k]) {
          ctx.fillStyle = 'rgba(100, 210, 255, 0.78)';
          ctx.fillRect(this.pianoX0[k], pTop, Math.max(1.5, this.pianoKW[k]), pianoH * 0.6);
        } else if (neighborLit) {
          ctx.fillStyle = isLight ? 'rgba(15,23,42,0.55)' : 'rgba(6,7,10,0.85)';
          ctx.fillRect(this.pianoX0[k], pTop, Math.max(1.5, this.pianoKW[k]), pianoH * 0.6);
        }
      }
    }
  }

  /* ========================================================================
     MiniMeters Quad Suite (Zero-GC Ring Buffer + Cached Glass Frames)
     ======================================================================== */
  _ensureMiniSpec() {
    if (this.miniSpec.width !== 480 || this.miniSpec.height !== 180) {
      this.miniSpec.width = 480;
      this.miniSpec.height = 180;
      this._miniSpecHead = 0;
    }
    if (!this._miniSpecPal) {
      const sh = 180;
      this._miniSpecLut = new Uint16Array(sh);
      for (let y = 0; y < sh; y++) {
        const norm = 1 - y / sh;
        this._miniSpecLut[y] = (2 + norm * norm * 840) | 0;
      }
      this._miniSpecPal = new Uint32Array(256);
      for (let i = 0; i < 256; i++) {
        const v = i / 255;
        const r = Math.min(255, (12 + v * 255) | 0);
        const g = Math.min(255, (16 + Math.pow(v, 1.4) * 195) | 0);
        const b = Math.min(255, (32 + (1 - v) * 65 + Math.pow(v, 2.2) * 190) | 0);
        this._miniSpecPal[i] = (0xFF000000 | (b << 16) | (g << 8) | r) >>> 0;
      }
      this._miniSpecCol = this.miniSpecCtx.createImageData(2, sh);
      this._miniSpecCol32 = new Uint32Array(this._miniSpecCol.data.buffer);
    }
  }

  _drawMiniMetersQuad(data) {
    const { ctx, w, h, dpr, isLight } = this;
    const padX = 20, padTop = 20, padBot = 20, gap = 12;
    const qw = (w - padX * 2 - gap) * 0.5;
    const qh = Math.max(90, (h - padTop - padBot - gap) * 0.5);

    const p0x = padX, p0y = padTop;
    const p1x = padX + qw + gap, p1y = padTop;
    const p2x = padX, p2y = padTop + qh + gap;
    const p3x = padX + qw + gap, p3y = padTop + qh + gap;
    const cx = p3x + qw * 0.5, cy = p3y + 28 + (qh - 56) * 0.5;
    const rad = Math.max(18, Math.min(qw * 0.38, (qh - 62) * 0.48));

    const staticKey = `mm:${w}x${h}:${dpr}:${isLight}`;
    if (this._staticKey !== staticKey) {
      this._staticKey = staticKey;
      const sctx = this._ensureStaticCanvas();
      sctx.clearRect(0, 0, w, h);

      const panelBg = isLight ? 'rgba(255,255,255,0.78)' : 'rgba(12,15,21,0.9)';
      const panelBorder = isLight ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.1)';
      const drawFrame = (px, py, title) => {
        sctx.fillStyle = panelBg; sctx.strokeStyle = panelBorder; sctx.lineWidth = 1;
        sctx.beginPath(); sctx.roundRect(px, py, qw, qh, 12); sctx.fill(); sctx.stroke();
        sctx.font = '600 9.5px "SF Mono", ui-monospace, monospace';
        sctx.fillStyle = isLight ? 'rgba(15,23,42,0.48)' : 'rgba(235,238,245,0.44)';
        sctx.textAlign = 'left';
        sctx.fillText(title, px + 14, py + 20);
      };
      drawFrame(p0x, p0y, 'WAVEFORM · RGB MULTIBAND');
      drawFrame(p1x, p1y, 'SPECTRUM · MID / SIDE');
      drawFrame(p2x, p2y, 'SPECTROGRAM · WATERFALL');
      drawFrame(p3x, p3y, 'STEREOMETER · LISSAJOUS + CORR');

      sctx.strokeStyle = isLight ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.1)';
      sctx.lineWidth = 1;
      sctx.beginPath(); sctx.arc(cx, cy, rad, 0, Math.PI * 2); sctx.stroke();
      sctx.beginPath();
      sctx.moveTo(cx - rad, cy); sctx.lineTo(cx + rad, cy);
      sctx.moveTo(cx, cy - rad); sctx.lineTo(cx, cy + rad);
      sctx.stroke();
      sctx.fillStyle = isLight ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.1)';
      sctx.fillRect(p3x + 28, p3y + qh - 18, qw - 56, 4);
    }

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.staticCanvas, 0, 0, w, h);

    // Panel 1: RGB Waveform from zero-GC circular buffer + zero-alloc hex12 LUT
    {
      const innerY = p0y + 30, innerH = qh - 40, midY = innerY + innerH * 0.5;
      const step = (qw - 16) / this.maxWaveCols;
      const barW = Math.max(1.2, step + 0.3);
      const start = (this.waveCursor - this.waveLen + this.maxWaveCols) % this.maxWaveCols;
      for (let i = 0; i < this.waveLen; i++) {
        const idx = (start + i) % this.maxWaveCols;
        const x = p0x + 8 + (this.maxWaveCols - this.waveLen + i) * step;
        const amp = this.waveAmp[idx];
        if (amp < 0.002) {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.18)';
          ctx.fillRect(x, midY - 0.5, barW, 1);
          continue;
        }
        const barH = Math.max(1.5, amp * innerH * 0.48);
        const r = (70 + this.waveBass[idx] * 240 + this.waveMid[idx] * 90) | 0;
        const g = (90 + this.waveMid[idx] * 185 + this.waveHigh[idx] * 120) | 0;
        const b = (110 + this.waveHigh[idx] * 230) | 0;
        ctx.fillStyle = hex12(r, g, b);
        ctx.fillRect(x, midY - barH, barW, barH * 2);
      }
    }

    // Panel 2: Mid / Side Spectrum (using precomputed mmMsBin LUT)
    {
      const ix = p1x + 12, iy = p1y + 32, iw = qw - 24, ih = qh - 44;
      const fL = data.freqL, fR = data.freqR, pts = 84;
      const binLut = this.mmMsBin;
      const stepX = iw / (pts - 1);
      const scaleH = ih * 0.92;
      ctx.beginPath(); ctx.moveTo(ix, iy + ih);
      for (let i = 0; i < pts; i++) {
        const bin = binLut[i];
        const midVal = (fL[bin] + fR[bin]) * (1 / 510);
        ctx.lineTo(ix + i * stepX, iy + ih - midVal * scaleH);
      }
      ctx.lineTo(ix + iw, iy + ih); ctx.closePath();
      ctx.fillStyle = isLight ? 'rgba(15,23,42,0.12)' : 'rgba(245,247,252,0.14)'; ctx.fill();
      ctx.strokeStyle = isLight ? '#111318' : '#f5f5f7'; ctx.lineWidth = 1.6; ctx.stroke();

      ctx.beginPath();
      for (let i = 0; i < pts; i++) {
        const bin = binLut[i];
        const sideVal = Math.abs(fL[bin] - fR[bin]) * (1 / 255);
        const x = ix + i * stepX, y = iy + ih - sideVal * scaleH;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.5; ctx.stroke();

      ctx.font = '600 11px "SF Mono", ui-monospace, monospace';
      ctx.fillStyle = '#ff9f0a'; ctx.textAlign = 'right';
      ctx.fillText(data.pitch.freq > 0 ? `${data.pitch.label} · ${data.pitch.freq.toFixed(0)} Hz` : '—', p1x + qw - 14, p1y + 20);
    }

    // Panel 3: Zero-Self-Copy Ring-Buffer Scrolling Spectrogram
    {
      this._ensureMiniSpec();
      const sw = 480, sh = 180;
      const f = data.freqMain;
      const maxBin = f.length - 1;
      const lut = this._miniSpecLut, pal = this._miniSpecPal, col = this._miniSpecCol32;
      for (let y = 0; y < sh; y += 2) {
        const bIdx = lut[y] <= maxBin ? lut[y] : maxBin;
        const px = pal[f[bIdx]];
        const o0 = y << 1, o1 = (y + 1) << 1;
        col[o0] = px; col[o0 + 1] = px;
        col[o1] = px; col[o1 + 1] = px;
      }
      if (this._miniSpecHead >= sw) this._miniSpecHead = 0;
      this.miniSpecCtx.putImageData(this._miniSpecCol, this._miniSpecHead, 0);
      this._miniSpecHead += 2;
      const head = this._miniSpecHead;
      const older = sw - head;
      const dx = p2x + 10, dy = p2y + 28, dw = qw - 20, dh = qh - 38;

      ctx.save();
      ctx.beginPath(); ctx.roundRect(dx, dy, dw, dh, 8); ctx.clip();
      const wOlder = (older / sw) * dw;
      if (older > 0) ctx.drawImage(this.miniSpec, head, 0, older, sh, dx, dy, wOlder, dh);
      if (head > 0) ctx.drawImage(this.miniSpec, 0, 0, head, sh, dx + wOlder, dy, dw - wOlder, dh);
      ctx.restore();
    }

    // Panel 4: Stereometer + Correlation
    {
      const tL = data.timeL, tR = data.timeR;
      const scale = 0.7071 * rad * 1.15;
      ctx.beginPath();
      for (let i = 0; i < tL.length; i += 3) {
        const l = tL[i], r = tR[i];
        const x = cx + (r - l) * scale;
        const y = cy - (l + r) * scale;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = hex12((80 + data.bass * 175) | 0, (190 + data.mid * 65) | 0, 255);
      ctx.lineWidth = 1.5; ctx.stroke();

      const bx = p3x + 28, bw = qw - 56, by = p3y + qh - 18;
      const cPos = bx + ((data.corr + 1) * 0.5) * bw;
      ctx.fillStyle = data.corr < 0 ? '#ff453a' : '#30d158';
      ctx.beginPath(); ctx.arc(cPos, by + 2, 4.5, 0, Math.PI * 2); ctx.fill();
    }
  }

  /* ========================================================================
     McIntosh MC-452 Fiber-Optic Black-Glass Dual VU Reference (Zero-Alloc)
     ======================================================================== */
  _drawMcIntoshVU(data) {
    const { ctx, w, h, dpr } = this;
    const silent = !data || (data.rmsLin || 0) <= 0.00025;

    const targetL = silent ? 0 : Math.max(0, Math.min(1.03, (data.dbL + 46) / 42));
    const targetR = silent ? 0 : Math.max(0, Math.min(1.03, (data.dbR + 46) / 42));
    if (silent) {
      const k = Math.exp(-this._dt * 28);
      this.vuPosL *= k; this.vuPosR *= k;
      this.vuVelL = 0; this.vuVelR = 0;
      if (this.vuPosL < 0.0015) this.vuPosL = 0;
      if (this.vuPosR < 0.0015) this.vuPosR = 0;
    } else {
      const subSteps = this._dt > 0.012 ? 2 : 1;
      const hDt = this._dt / subSteps;
      for (let s = 0; s < subSteps; s++) {
        this.vuVelL += ((targetL - this.vuPosL) * 760 - this.vuVelL * 36) * hDt;
        this.vuPosL = Math.max(0, Math.min(1.05, this.vuPosL + this.vuVelL * hDt));
        this.vuVelR += ((targetR - this.vuPosR) * 760 - this.vuVelR * 36) * hDt;
        this.vuPosR = Math.max(0, Math.min(1.05, this.vuPosR + this.vuVelR * hDt));
      }
    }

    const maxRackW = Math.min(w - 64, 1060);
    const meterGap = Math.min(32, Math.max(10, w * 0.03));
    const mw = Math.max(48, (maxRackW - meterGap - 36) * 0.5);
    const mh = Math.max(36, Math.min(h - 154, mw * 0.60));
    const rx = (w - (maxRackW + 36)) * 0.5;
    const rw = maxRackW + 36;
    const rh = mh + 124;
    const ry = Math.max(16, (h - rh) * 0.5);
    const startX = rx + 36;
    const startY = ry + 34;
    const startAng = -Math.PI * 0.735, endAng = -Math.PI * 0.265;

    const staticKey = `mc2:${w}x${h}:${dpr}`;
    if (this._staticKey !== staticKey) {
      this._staticKey = staticKey;
      const sctx = this._ensureStaticCanvas();
      const bgGrad = sctx.createRadialGradient(w * 0.5, h * 0.42, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
      bgGrad.addColorStop(0, '#131720');
      bgGrad.addColorStop(0.6, '#090b10');
      bgGrad.addColorStop(1, '#040507');
      sctx.fillStyle = bgGrad;
      sctx.fillRect(0, 0, w, h);

      // Console shelf edge
      const shelfY = ry + rh + 6;
      if (shelfY < h) {
        const dg = sctx.createLinearGradient(0, shelfY, 0, h);
        dg.addColorStop(0, '#171a22'); dg.addColorStop(1, '#050608');
        sctx.fillStyle = dg; sctx.fillRect(0, shelfY, w, h - shelfY);
        sctx.fillStyle = 'rgba(255,244,225,0.09)'; sctx.fillRect(0, shelfY, w, 1.2);
      }

      // Isolation feet + baked drop shadow
      for (const fx of [rx + 64, rx + rw - 140]) {
        sctx.fillStyle = '#050608'; sctx.fillRect(fx, ry + rh, 76, 6);
        sctx.fillStyle = '#a08c68'; sctx.fillRect(fx + 6, ry + rh + 4, 64, 2);
      }
      sctx.save();
      sctx.shadowColor = 'rgba(0,0,0,0.84)';
      sctx.shadowBlur = 38;
      sctx.shadowOffsetY = 16;
      sctx.fillStyle = '#07080b';
      sctx.beginPath(); sctx.roundRect(rx, ry, rw, rh, 6); sctx.fill();
      sctx.restore();

      // Piano-Black Optical Front Glass Chassis + Lower Satin Aluminum Chin Strip
      const glassGrad = sctx.createLinearGradient(rx, ry, rx, ry + rh - 54);
      glassGrad.addColorStop(0, '#151922');
      glassGrad.addColorStop(0.12, '#090b10');
      glassGrad.addColorStop(0.88, '#07090d');
      glassGrad.addColorStop(1, '#0f1219');
      sctx.fillStyle = glassGrad;
      sctx.beginPath(); sctx.roundRect(rx, ry, rw, rh, 6); sctx.fill();

      // Bottom Machined Satin Silver Chin Bar (McIntosh lower trim)
      const chinG = sctx.createLinearGradient(rx, ry + rh - 54, rx, ry + rh);
      chinG.addColorStop(0, '#cdd5e0');
      chinG.addColorStop(0.35, '#9ea8b6');
      chinG.addColorStop(1, '#58606d');
      sctx.fillStyle = chinG;
      sctx.fillRect(rx + 18, ry + rh - 54, rw - 36, 54);

      // Machined Aluminum Left/Right Rack End-Caps with hex socket screws
      const railG = sctx.createLinearGradient(rx, ry, rx + 20, ry);
      railG.addColorStop(0, '#464d59'); railG.addColorStop(0.3, '#e2e8f0'); railG.addColorStop(0.7, '#94a3b8'); railG.addColorStop(1, '#22262f');
      sctx.fillStyle = railG;
      sctx.fillRect(rx, ry, 20, rh);
      sctx.fillRect(rx + rw - 20, ry, 20, rh);

      for (const sx of [rx + 10, rx + rw - 10]) {
        for (const sy of [ry + 18, ry + rh - 18]) {
          sctx.fillStyle = '#181c24'; sctx.beginPath(); sctx.arc(sx, sy, 4.5, 0, Math.PI * 2); sctx.fill();
          sctx.fillStyle = '#64748b'; sctx.beginPath(); sctx.arc(sx - 0.5, sy - 0.5, 2.2, 0, Math.PI * 2); sctx.fill();
        }
      }

      // Upper Backlit Emerald Fiber-Optic Title
      drawHardwareEmblem(sctx, 'McIntosh', w * 0.5, ry + 20, 14, { align: 'center', finish: 'emerald' });
      sctx.font = '700 8px "Inter", sans-serif';
      sctx.fillStyle = '#7de8b8'; sctx.textAlign = 'center';
      sctx.fillText('MC452  QUAD BALANCED  ·  AUTOFORMER  OUTPUT', w * 0.5, ry + mh + 53);

      // Dual Lower Rotary Knobs (METER on Left, POWER on Right) on silver chin bar
      const drawChinKnob = (kx, ky, label) => {
        sctx.fillStyle = 'rgba(0,0,0,0.42)'; sctx.beginPath(); sctx.arc(kx + 1.5, ky + 3, 18, 0, Math.PI * 2); sctx.fill();
        const kG = sctx.createRadialGradient(kx - 4, ky - 4, 2, kx, ky, 17);
        kG.addColorStop(0, '#3e4452'); kG.addColorStop(0.7, '#181c24'); kG.addColorStop(1, '#090b10');
        sctx.fillStyle = kG; sctx.beginPath(); sctx.arc(kx, ky, 17, 0, Math.PI * 2); sctx.fill();
        const capG = sctx.createLinearGradient(kx - 10, ky - 10, kx + 10, ky + 10);
        capG.addColorStop(0, '#f1f5f9'); capG.addColorStop(0.5, '#cbd5e1'); capG.addColorStop(1, '#64748b');
        sctx.fillStyle = capG; sctx.beginPath(); sctx.arc(kx, ky, 10, 0, Math.PI * 2); sctx.fill();
        sctx.font = '700 8px "Inter", sans-serif'; sctx.fillStyle = '#0f172a'; sctx.textAlign = 'center';
        sctx.fillText(label, kx, ky - 21);
      };
      drawChinKnob(rx + 96, ry + rh - 24, 'METER  HOLD');
      drawChinKnob(rx + rw - 96, ry + rh - 24, 'POWER  ON');

      // Dual Ruby POWER GUARD Badges in center chin
      sctx.font = '700 8.5px "SF Mono", ui-monospace, monospace';
      sctx.fillStyle = '#0f172a'; sctx.textAlign = 'center';
      sctx.fillText('LEFT POWER GUARD', w * 0.5 - 92, ry + rh - 29);
      sctx.fillText('RIGHT POWER GUARD', w * 0.5 + 92, ry + rh - 29);

      const makeGlare = (gx, gy) => {
        const g = ctx.createLinearGradient(gx, gy, gx + mw * 0.42, gy + mh * 0.65);
        g.addColorStop(0, 'rgba(255,255,255,0.085)');
        g.addColorStop(0.42, 'rgba(255,255,255,0.02)');
        g.addColorStop(0.43, 'rgba(255,255,255,0)');
        return g;
      };
      this._mcGlareL = makeGlare(startX, startY);
      this._mcGlareR = makeGlare(startX + mw + meterGap, startY);

      const paintStaticMeter = (x, y, chLabel) => {
        sctx.save();
        const bev = 6;
        sctx.fillStyle = '#04060a';
        sctx.fillRect(x - bev, y - bev, mw + bev * 2, mh + bev * 2);
        sctx.strokeStyle = 'rgba(130, 195, 255, 0.28)';
        sctx.lineWidth = 1.2;
        sctx.strokeRect(x - bev + 0.5, y - bev + 0.5, mw + bev * 2 - 1, mh + bev * 2 - 1);

        sctx.beginPath(); sctx.rect(x, y, mw, mh); sctx.clip();
        const blueGrad = sctx.createRadialGradient(x + mw * 0.5, y + mh * 0.26, Math.max(1, mh * 0.04), x + mw * 0.5, y + mh * 0.58, Math.max(2, mw * 0.72));
        blueGrad.addColorStop(0, '#36adff');
        blueGrad.addColorStop(0.32, '#0c78ed');
        blueGrad.addColorStop(0.70, '#0544a3');
        blueGrad.addColorStop(1, '#021740');
        sctx.fillStyle = blueGrad;
        sctx.fillRect(x, y, mw, mh);

        const px = x + mw * 0.5, py = y + mh * 1.22, arcR = Math.max(12, mh * 0.94);
        const redSplit = startAng + (endAng - startAng) * 0.86;

        sctx.strokeStyle = 'rgba(215, 242, 255, 0.22)';
        sctx.lineWidth = 5;
        sctx.beginPath(); sctx.arc(px, py, Math.max(4, arcR - 4), startAng, endAng); sctx.stroke();

        sctx.strokeStyle = 'rgba(240,250,255,0.92)'; sctx.lineWidth = 1.6;
        sctx.beginPath(); sctx.arc(px, py, arcR, startAng, redSplit); sctx.stroke();
        sctx.strokeStyle = '#ff4d4d'; sctx.lineWidth = 2.4;
        sctx.beginPath(); sctx.arc(px, py, arcR, redSplit, endAng); sctx.stroke();

        for (let s = 0; s <= 48; s++) {
          const u = s / 48;
          const ang = startAng + u * (endAng - startAng);
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const fifth = (s % 4) === 0;
          sctx.strokeStyle = u >= 0.86 ? '#ff5e5e' : 'rgba(230,245,255,0.66)';
          sctx.lineWidth = fifth ? 1.2 : 0.75;
          sctx.beginPath();
          sctx.moveTo(px + ca * arcR, py + sa * arcR);
          sctx.lineTo(px + ca * (arcR + (fifth ? 6 : 3.5)), py + sa * (arcR + (fifth ? 6 : 3.5)));
          sctx.stroke();
        }

        for (let i = 0; i < MC_TICKS.length; i++) {
          const [p, db, wLbl, red] = MC_TICKS[i];
          const ang = startAng + p * (endAng - startAng);
          const ca = Math.cos(ang), sa = Math.sin(ang);
          sctx.strokeStyle = red ? '#ff6464' : '#ffffff';
          sctx.lineWidth = 1.8;
          sctx.beginPath(); sctx.moveTo(px + ca * (arcR - 8), py + sa * (arcR - 8)); sctx.lineTo(px + ca * (arcR + 8.5), py + sa * (arcR + 8.5)); sctx.stroke();
          sctx.font = '700 9.5px "SF Mono", ui-monospace, monospace';
          sctx.fillStyle = red ? '#ff8888' : '#f0f8ff'; sctx.textAlign = 'center';
          sctx.fillText(wLbl, px + ca * (arcR + 20), py + sa * (arcR + 20));
          sctx.font = '600 8px "SF Mono", ui-monospace, monospace';
          sctx.fillStyle = 'rgba(215,238,255,0.78)';
          sctx.fillText(db, px + ca * (arcR - 18), py + sa * (arcR - 18));
        }

        sctx.font = '700 8.5px "Inter", -apple-system, sans-serif';
        sctx.fillStyle = 'rgba(225,244,255,0.76)';
        sctx.fillText('WATTS', x + 38, y + 20);
        sctx.fillText('DECIBELS', x + mw - 44, y + 20);
        sctx.font = '700 10px "Inter", -apple-system, sans-serif';
        sctx.fillStyle = 'rgba(235,248,255,0.88)'; sctx.textAlign = 'center';
        sctx.fillText(`${chLabel}  CHANNEL`, px, y + mh - 34);

        const topShd = sctx.createLinearGradient(x, y, x, y + 14);
        topShd.addColorStop(0, 'rgba(0,0,0,0.62)'); topShd.addColorStop(1, 'rgba(0,0,0,0)');
        sctx.fillStyle = topShd; sctx.fillRect(x, y, mw, 14);
        sctx.restore();
      };

      paintStaticMeter(startX, startY, 'LEFT');
      paintStaticMeter(startX + mw + meterGap, startY, 'RIGHT');

      // Glass outer specular bezel seal
      sctx.strokeStyle = 'rgba(255,255,255,0.18)'; sctx.lineWidth = 1.2;
      sctx.beginPath(); sctx.roundRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1, 6); sctx.stroke();
    }

    ctx.drawImage(this.staticCanvas, 0, 0, w, h);

    // Live Amber POWER GUARD indicators on chin bar
    const pgL = !silent && data.dbPeakL > -3;
    const pgR = !silent && data.dbPeakR > -3;
    ctx.fillStyle = pgL ? '#ff881a' : '#2a1608';
    ctx.beginPath(); ctx.arc(w * 0.5 - 92, ry + rh - 18, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = pgR ? '#ff881a' : '#2a1608';
    ctx.beginPath(); ctx.arc(w * 0.5 + 92, ry + rh - 18, 4.5, 0, Math.PI * 2); ctx.fill();

    const drawNeedle = (x, y, level, peakDb, glareGrad) => {
      ctx.save();
      ctx.beginPath(); ctx.rect(x, y, mw, mh); ctx.clip();
      const px = x + mw * 0.5, py = y + mh * 1.22, arcR = mh * 0.94;
      const needleAng = startAng + Math.min(1.03, level) * (endAng - startAng);
      const c = Math.cos(needleAng), s = Math.sin(needleAng);
      const pxPerp = -s, pyPerp = c;
      const tipR = arcR + 13, baseR = 16;

      ctx.fillStyle = 'rgba(0, 8, 24, 0.45)';
      ctx.beginPath();
      ctx.moveTo(px + c * baseR + pxPerp * 1.6 + 3.5, py + s * baseR + pyPerp * 1.6 + 4);
      ctx.lineTo(px + c * tipR + 3.5, py + s * tipR + 4);
      ctx.lineTo(px + c * baseR - pxPerp * 1.6 + 3.5, py + s * baseR - pyPerp * 1.6 + 4);
      ctx.closePath(); ctx.fill();

      ctx.fillStyle = '#f8fbff';
      ctx.beginPath();
      ctx.moveTo(px + c * baseR + pxPerp * 1.5, py + s * baseR + pyPerp * 1.5);
      ctx.lineTo(px + c * (tipR * 0.82) + pxPerp * 0.65, py + s * (tipR * 0.82) + pyPerp * 0.65);
      ctx.lineTo(px + c * tipR, py + s * tipR);
      ctx.lineTo(px + c * (tipR * 0.82) - pxPerp * 0.65, py + s * (tipR * 0.82) - pyPerp * 0.65);
      ctx.lineTo(px + c * baseR - pxPerp * 1.5, py + s * baseR - pyPerp * 1.5);
      ctx.closePath(); ctx.fill();

      const capW = 108, capH = 20;
      ctx.fillStyle = '#0d1017';
      ctx.beginPath(); ctx.roundRect(px - capW * 0.5, y + mh - capH + 2, capW, capH, 4); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1; ctx.stroke();

      ctx.beginPath(); ctx.arc(x + mw - 20, y + mh - 18, 4, 0, Math.PI * 2);
      ctx.fillStyle = (!silent && peakDb > -3) ? '#ff453a' : 'rgba(255, 69, 58, 0.22)';
      ctx.fill();

      ctx.fillStyle = glareGrad;
      ctx.fillRect(x, y, mw, mh);
      ctx.restore();
    };

    drawNeedle(startX, startY, this.vuPosL, data.dbPeakL, this._mcGlareL);
    drawNeedle(startX + mw + meterGap, startY, this.vuPosR, data.dbPeakR, this._mcGlareR);
  }

  /* ========================================================================
     Teenage Engineering Field System (CNC Bead-Blasted Aluminum TP-7 / OP-1 Deck)
     ======================================================================== */
  _drawTeenageField(data) {
    const { ctx, w, h, dpr, isLight } = this;
    const silent = !data || (data.rmsLin || 0) <= 0.00025;

    const orange = '#ff5a1f', cyan = '#00b4d8', yellow = '#f4c430';
    const refW = 940, refH = 440;
    const sc = Math.min((w - 48) / refW, (h - 40) / refH, 1.15);
    const dw = refW * sc, dh = refH * sc;
    const dx = Math.round((w - dw) * 0.5), dy = Math.round((h - dh) * 0.5);

    const staticKey = `tf2:${w}x${h}:${dpr}:${isLight ? 1 : 0}`;
    if (this._staticKey !== staticKey) {
      this._staticKey = staticKey;
      const sctx = this._ensureStaticCanvas();
      // Studio tabletop backdrop
      const bg = sctx.createRadialGradient(w * 0.5, h * 0.42, 30, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      bg.addColorStop(0, isLight ? '#eef2f6' : '#161920');
      bg.addColorStop(1, isLight ? '#d8dee7' : '#08090c');
      sctx.fillStyle = bg; sctx.fillRect(0, 0, w, h);

      // Baked chassis drop shadow
      sctx.save();
      sctx.shadowColor = 'rgba(0,0,0,0.45)';
      sctx.shadowBlur = 32 * sc;
      sctx.shadowOffsetY = 14 * sc;
      sctx.fillStyle = '#0b0d12';
      sctx.beginPath(); sctx.roundRect(dx, dy, dw, dh, 14 * sc); sctx.fill();
      sctx.restore();

      // CNC Bead-Blasted Anodized Aluminum Body
      sctx.save();
      sctx.translate(dx, dy); sctx.scale(sc, sc);
      const bodyG = sctx.createLinearGradient(0, 0, 0, refH);
      bodyG.addColorStop(0, '#eef1f5');
      bodyG.addColorStop(0.5, '#dfe3ea');
      bodyG.addColorStop(1, '#c8cfd9');
      sctx.fillStyle = bodyG;
      sctx.beginPath(); sctx.roundRect(0, 0, refW, refH, 14); sctx.fill();
      sctx.strokeStyle = 'rgba(255,255,255,0.85)'; sctx.lineWidth = 1.6;
      sctx.stroke();

      // Countersunk corner Torx screws
      for (const [sx, sy] of [[18, 18], [refW - 18, 18], [18, refH - 18], [refW - 18, refH - 18]]) {
        sctx.fillStyle = '#9aa3b2'; sctx.beginPath(); sctx.arc(sx, sy, 5, 0, Math.PI * 2); sctx.fill();
        sctx.fillStyle = '#525b68'; sctx.beginPath(); sctx.arc(sx, sy, 2.2, 0, Math.PI * 2); sctx.fill();
      }

      // Upper-left perforated circular dot-matrix speaker grille
      const spX = 88, spY = 92;
      sctx.fillStyle = '#737c8c';
      for (let gx = -4; gx <= 4; gx++) {
        for (let gy = -4; gy <= 4; gy++) {
          if (gx * gx + gy * gy <= 18) {
            sctx.beginPath(); sctx.arc(spX + gx * 9.5, spY + gy * 9.5, 2.1, 0, Math.PI * 2); sctx.fill();
          }
        }
      }

      // Top Center Recessed Obsidian Glass OLED Display Housing
      sctx.fillStyle = '#07090d';
      sctx.beginPath(); sctx.roundRect(184, 34, 412, 114, 10); sctx.fill();
      sctx.strokeStyle = '#94a3b8'; sctx.lineWidth = 1.5; sctx.stroke();

      // Top-right 4 iconic Teenage color-coded anodized rotary encoders
      const knobs = [
        ['#d97706', '#fbbf24', 'GAIN'],
        ['#0284c7', '#38bdf8', 'FILT'],
        ['#ea580c', '#ff5a1f', 'DRIVE'],
        ['#475569', '#94a3b8', 'TAPE'],
      ];
      for (let k = 0; k < 4; k++) {
        const kx = 648 + k * 68, ky = 90;
        sctx.fillStyle = 'rgba(0,0,0,0.22)'; sctx.beginPath(); sctx.arc(kx + 1, ky + 3, 22, 0, Math.PI * 2); sctx.fill();
        sctx.fillStyle = '#cfd5df'; sctx.beginPath(); sctx.arc(kx, ky, 22, 0, Math.PI * 2); sctx.fill();
        sctx.fillStyle = knobs[k][0]; sctx.beginPath(); sctx.arc(kx, ky, 15, 0, Math.PI * 2); sctx.fill();
        sctx.fillStyle = knobs[k][1]; sctx.beginPath(); sctx.arc(kx - 2, ky - 2, 11, 0, Math.PI * 2); sctx.fill();
        sctx.fillStyle = '#ffffff'; sctx.fillRect(kx - 1, ky - 11, 2, 7);
        sctx.font = '700 8px "SF Mono", monospace'; sctx.fillStyle = '#475569'; sctx.textAlign = 'center';
        sctx.fillText(knobs[k][2], kx, ky + 34);
      }

      // Silkscreen badges + Side Rocker Track
      sctx.font = '700 10px "SF Mono", ui-monospace, monospace';
      sctx.fillStyle = '#334155'; sctx.textAlign = 'left';
      sctx.fillText('FIELD SYSTEM · TP-7 ULTRA', 42, refH - 22);
      sctx.textAlign = 'right';
      sctx.fillText('96kHz / 24-BIT ENGINE', refW - 42, refH - 22);
      sctx.restore();

      const pg = ctx.createLinearGradient(-116, -116, 116, 116);
      pg.addColorStop(0, '#f8fafc'); pg.addColorStop(0.5, '#d1d8e3'); pg.addColorStop(1, '#a2acb9');
      this._tfPlatG = pg;
    }

    ctx.drawImage(this.staticCanvas, 0, 0, w, h);

    ctx.save();
    ctx.translate(dx, dy);
    ctx.scale(sc, sc);

    // OLED Telemetry + Scope inside top black glass
    const olX = 198, olY = 46, olW = 384, olH = 90;
    ctx.fillStyle = '#030508'; ctx.fillRect(olX, olY, olW, olH);
    ctx.font = '700 9.5px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = orange; ctx.textAlign = 'left';
    ctx.fillText(data.pitch.freq > 0 ? `${data.pitch.label}  ${data.pitch.freq.toFixed(0)}Hz` : 'STANDBY', olX + 10, olY + 16);
    ctx.fillStyle = yellow; ctx.textAlign = 'center';
    ctx.fillText(`${data.bpm || '—'} BPM`, olX + olW * 0.5, olY + 16);
    ctx.fillStyle = cyan; ctx.textAlign = 'right';
    ctx.fillText(data.lufs > -68 ? `${data.lufs.toFixed(1)} LUFS` : '-∞ LUFS', olX + olW - 10, olY + 16);

    const tL = data.timeL;
    const scopeY = olY + 58;
    ctx.beginPath();
    for (let i = 0; i <= 96; i++) {
      const sx = olX + 12 + (i / 96) * (olW - 24);
      const amp = silent ? 0 : (tL[((i / 96) * 511) | 0] || 0) * 26;
      if (i === 0) ctx.moveTo(sx, scopeY - amp); else ctx.lineTo(sx, scopeY - amp);
    }
    ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 1.8; ctx.stroke();

    // Central Machined Silver Motorized Tape Platter
    const cx = refW * 0.5, cy = 288, reelR = 116;
    if (!silent) this.reelAngle += (1.1 + data.rmsLin * 8.4) * this._dt;

    // Platter outer well & cast shadow
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.arc(cx + 2, cy + 5, reelR + 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#9aa3b2';
    ctx.beginPath(); ctx.arc(cx, cy, reelR + 2, 0, Math.PI * 2); ctx.fill();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.reelAngle);
    ctx.fillStyle = this._tfPlatG || '#d1d8e3';
    ctx.beginPath(); ctx.arc(0, 0, reelR, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1.4; ctx.stroke();

    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      ctx.beginPath(); ctx.arc(0, 0, reelR * 0.64, a, a + 0.58);
      ctx.strokeStyle = i === 0 ? orange : '#1e293b'; ctx.lineWidth = 6.5; ctx.lineCap = 'round'; ctx.stroke();
    }
    // Hub cap + orange capstan
    ctx.fillStyle = '#334155'; ctx.beginPath(); ctx.arc(0, 0, 28, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = orange; ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(7, 0, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // Left & Right Recessed Precision 14-Bar Stereo Meters (zero-alloc via this.vfdBars + strict decay!)
    const sFloat = data.specSmooth;
    const f = data.freqMain, barCount = 14;
    const attA = 1 - Math.exp(-this._dt * 38), relA = 1 - Math.exp(-this._dt * 28);
    const colColors = [orange, cyan, '#1e293b', yellow];

    for (let i = 0; i < barCount; i++) {
      const bL = (4 + i * 7) | 0;
      const bR = Math.min(f.length - 1, 100 + i * 32);
      const rawL = silent ? 0 : (sFloat ? sFloat[bL] : (f[bL] || 0) / 255);
      const rawR = silent ? 0 : (sFloat ? sFloat[bR] : (f[bR] || 0) / 255);

      let curL = this.vfdBars[i];
      curL = silent ? curL * Math.exp(-this._dt * 28) : curL + (rawL - curL) * (rawL > curL ? attA : relA);
      if (curL < 0.0015) curL = 0;
      this.vfdBars[i] = curL;

      let curR = this.vfdBars[15 + i];
      curR = silent ? curR * Math.exp(-this._dt * 28) : curR + (rawR - curR) * (rawR > curR ? attA : relA);
      if (curR < 0.0015) curR = 0;
      this.vfdBars[15 + i] = curR;

      const bxL = 44 + i * 19.5;
      const bxR = cx + reelR + 52 + i * 19.5;
      const maxH = 144;
      const hL = curL * maxH, hR = curR * maxH;

      // Dark milled meter slot slots
      ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
      ctx.fillRect(bxL, cy - maxH * 0.5, 13, maxH);
      ctx.fillRect(bxR, cy - maxH * 0.5, 13, maxH);

      ctx.fillStyle = colColors[i % 4];
      if (hL > 1) ctx.fillRect(bxL, cy - hL * 0.5, 13, hL);
      if (hR > 1) ctx.fillRect(bxR, cy - hR * 0.5, 13, hR);
    }

    ctx.restore();
  }

  /* ========================================================================
     Technics SH-GE90 31-Band Digital Sound Processor VFD Rack Unit
     ======================================================================== */
  _drawTechnicsVFD(data) {
    const { ctx, w, h, dpr } = this;
    const silent = !data || (data.rmsLin || 0) <= 0.00025;

    const refW = 1080, refH = 420;
    const sc = Math.min((w - 40) / refW, (h - 32) / refH, 1.15);
    const ox = Math.round((w - refW * sc) * 0.5), oy = Math.round((h - refH * sc) * 0.5);

    const padX = ox + 52 * sc, padTop = oy + 76 * sc;
    const areaW = (refW - 224) * sc, areaH = (refH - 178) * sc;
    const f = data.freqMain, sFloat = data.specSmooth;
    const sr = data.sampleRate || 48000, binHz = (sr / 2) / f.length;
    const bands = 31, segs = 22, colW = areaW / bands, barW = Math.max(4, colW * 0.68);
    const segGap = 2.0 * sc, segH = (areaH - segGap * (segs - 1)) / segs;

    const staticKey = `vfd2:${w}x${h}:${dpr}:${sr}:${f.length}`;
    if (this._staticKey !== staticKey) {
      this._staticKey = staticKey;
      const sctx = this._ensureStaticCanvas();

      // Studio Rack Ambient Backdrop + Desk
      const bg = sctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#12151d'); bg.addColorStop(0.6, '#0a0c10'); bg.addColorStop(1, '#040507');
      sctx.fillStyle = bg; sctx.fillRect(0, 0, w, h);

      // Baked Drop Shadow
      sctx.save();
      sctx.shadowColor = 'rgba(0,0,0,0.85)'; sctx.shadowBlur = 34 * sc; sctx.shadowOffsetY = 14 * sc;
      sctx.fillStyle = '#06070a';
      sctx.beginPath(); sctx.roundRect(ox, oy, refW * sc, refH * sc, 6 * sc); sctx.fill();
      sctx.restore();

      // Machined Dark Anthracite Brushed Chassis
      sctx.save();
      sctx.translate(ox, oy); sctx.scale(sc, sc);
      const chG = sctx.createLinearGradient(0, 0, 0, refH);
      chG.addColorStop(0, '#272b34'); chG.addColorStop(0.15, '#1b1e26'); chG.addColorStop(0.85, '#15181f'); chG.addColorStop(1, '#0e1015');
      sctx.fillStyle = chG;
      sctx.beginPath(); sctx.roundRect(0, 0, refW, refH, 5); sctx.fill();
      sctx.fillStyle = 'rgba(255,255,255,0.18)'; sctx.fillRect(1, 0, refW - 2, 1.4);

      // Header Fascia ("Technics SH-GE90 DIGITAL SOUND PROCESSOR")
      drawHardwareEmblem(sctx, 'Technics', 36, 36, 17, { align: 'left', finish: 'chrome' });
      sctx.font = '700 10px "SF Mono", ui-monospace, monospace'; sctx.fillStyle = '#94a3b8'; sctx.textAlign = 'left';
      sctx.fillText('DIGITAL SOUND PROCESSOR  SH-GE90', 142, 34);
      sctx.textAlign = 'right';
      sctx.fillText('31-BAND 1/3 OCTAVE SPECTRUM ANALYZER', refW - 36, 34);
      sctx.fillStyle = 'rgba(255,255,255,0.08)'; sctx.fillRect(34, 46, refW - 68, 1);

      // 45° Beveled Smoked Acrylic VFD Aperture
      sctx.fillStyle = '#030609';
      sctx.beginPath(); sctx.roundRect(34, 58, refW - 186, refH - 134, 6); sctx.fill();
      sctx.strokeStyle = 'rgba(110, 235, 255, 0.25)'; sctx.lineWidth = 1.4; sctx.stroke();

      // Right Machined Jog Dial ("EQ CURVE / PARAMETER")
      const jx = refW - 86, jy = 200, jr = 46;
      sctx.fillStyle = 'rgba(0,0,0,0.58)'; sctx.beginPath(); sctx.arc(jx + 2, jy + 4, jr + 2, 0, Math.PI * 2); sctx.fill();
      const jG = sctx.createLinearGradient(jx - jr, jy - jr, jx + jr, jy + jr);
      jG.addColorStop(0, '#3e4554'); jG.addColorStop(0.5, '#1e222b'); jG.addColorStop(1, '#0e1117');
      sctx.fillStyle = jG; sctx.beginPath(); sctx.arc(jx, jy, jr, 0, Math.PI * 2); sctx.fill();
      sctx.strokeStyle = 'rgba(255,255,255,0.2)'; sctx.lineWidth = 1.4; sctx.stroke();
      sctx.fillStyle = '#12151c'; sctx.beginPath(); sctx.arc(jx - 16, jy - 12, 8, 0, Math.PI * 2); sctx.fill();
      sctx.font = '700 8.5px "Inter", sans-serif'; sctx.fillStyle = '#cbd5e1'; sctx.textAlign = 'center';
      sctx.fillText('JOG CONTROL', jx, jy - jr - 14);
      sctx.fillText('E.Q. CURVE', jx, jy + jr + 18);

      // Bottom Tactile Preset Switches (HEAVY / CLEAR / SOFT / VOCAL / HALL / LIVE / KARAOKE)
      const btns = ['HEAVY', 'CLEAR', 'SOFT', 'VOCAL', 'HALL', 'LIVE', '3D AI EQ', 'FLAT', 'DISPLAY'];
      const bw2 = (refW - 220) / btns.length;
      for (let i = 0; i < btns.length; i++) {
        const bx = 36 + i * bw2;
        sctx.fillStyle = '#161922';
        sctx.beginPath(); sctx.roundRect(bx, refH - 54, bw2 - 8, 28, 3); sctx.fill();
        sctx.strokeStyle = 'rgba(255,255,255,0.12)'; sctx.lineWidth = 1; sctx.stroke();
        sctx.font = '700 8px "Inter", sans-serif'; sctx.fillStyle = i === 6 ? '#38bdf8' : '#cbd5e1';
        sctx.fillText(btns[i], bx + (bw2 - 8) * 0.5, refH - 37);
      }

      // VFD Interior Top Annunciator Flags & Cathode Filament Lines
      sctx.fillStyle = 'rgba(255, 110, 70, 0.03)';
      for (let fy = 68; fy < refH - 80; fy += 14) sctx.fillRect(42, fy, refW - 202, 0.8);
      sctx.font = '700 8px "SF Mono", monospace';
      sctx.fillStyle = '#3bf2e6'; sctx.textAlign = 'left';
      sctx.fillText('3D AI EQ · S.F.C. SOUND FIELD CONTROL · DIGITAL MATRIX', 50, 70);
      sctx.fillStyle = '#ff4e50'; sctx.textAlign = 'right';
      sctx.fillText('PEAK HOLD  ON', refW - 164, 70);
      sctx.restore();

      // Precomputed unlit 31-band VFD segments + ISO 1/3-octave labels
      sctx.font = `600 ${Math.max(7, 8 * sc)}px "SF Mono", ui-monospace, monospace`;
      sctx.textAlign = 'center';
      sctx.fillStyle = 'rgba(180,215,212,0.05)';
      for (let i = 0; i < bands; i++) {
        this.vfdBinLut[i] = Math.min(f.length - 1, Math.max(1, Math.round(ISO_31[i] / binHz)));
        const x = padX + i * colW + (colW - barW) * 0.5;
        for (let s = 0; s < segs; s++) {
          sctx.fillRect(x, padTop + areaH - (s + 1) * (segH + segGap), barW, segH);
        }
      }
      sctx.fillStyle = 'rgba(145, 242, 236, 0.72)';
      for (let i = 0; i < bands; i++) {
        if (w > 1050 || (i & 1) === 0) {
          const x = padX + i * colW + (colW - barW) * 0.5;
          sctx.fillText(ISO_31_LABELS[i], x + barW * 0.5, padTop + areaH + 15 * sc);
        }
      }
    }

    ctx.drawImage(this.staticCanvas, 0, 0, w, h);

    const inv255 = 1 / 255;
    const attA = 1 - Math.exp(-this._dt * 42);
    const relA = 1 - Math.exp(-this._dt * 28);
    const pkDecay = 0.85 * this._dt;

    const vfdAc = this.accentColor;
    ctx.fillStyle = vfdAc ? vfdAc.rgba10 : 'rgba(59, 242, 230, 0.08)';
    for (let i = 0; i < bands; i++) {
      const bin = this.vfdBinLut[i];
      const raw = silent ? 0 : (sFloat ? sFloat[bin] : f[bin] * inv255);
      const prev = this.vfdBars[i];
      let bar = silent ? prev * Math.exp(-this._dt * 28) : prev + (raw - prev) * (raw > prev ? attA : relA);
      if (bar < 0.0015) bar = 0;
      this.vfdBars[i] = bar;

      let pk = silent
        ? Math.max(bar, this.vfdPeaks[i] * Math.exp(-this._dt * 26))
        : Math.max(bar, this.vfdPeaks[i] - pkDecay);
      if (pk < 0.0015) pk = 0;
      this.vfdPeaks[i] = pk;

      const litCount = Math.round(bar * segs);
      if (litCount > 0) {
        const x = padX + i * colW + (colW - barW) * 0.5;
        const bh = litCount * (segH + segGap);
        ctx.fillRect(x - 2, padTop + areaH - bh - 1, barW + 4, bh + 2);
      }
    }

    ctx.fillStyle = vfdAc ? vfdAc.hex : '#3bf2e6';
    for (let i = 0; i < bands; i++) {
      const litCount = Math.round(this.vfdBars[i] * segs);
      const peakIdx = Math.min(segs - 1, Math.round(this.vfdPeaks[i] * segs));
      const x = padX + i * colW + (colW - barW) * 0.5;
      const aquaEnd = Math.min(segs - 4, litCount);
      for (let s = 0; s < aquaEnd; s++) {
        ctx.fillRect(x, padTop + areaH - (s + 1) * (segH + segGap), barW, segH);
      }
      if (peakIdx < segs - 4 && peakIdx >= litCount && this.vfdPeaks[i] > 0.025) {
        ctx.fillRect(x, padTop + areaH - (peakIdx + 1) * (segH + segGap), barW, segH);
      }
    }

    ctx.fillStyle = '#ff4e50';
    for (let i = 0; i < bands; i++) {
      const litCount = Math.round(this.vfdBars[i] * segs);
      const peakIdx = Math.min(segs - 1, Math.round(this.vfdPeaks[i] * segs));
      if (litCount <= segs - 4 && (peakIdx < segs - 4 || this.vfdPeaks[i] <= 0.06)) continue;
      const x = padX + i * colW + (colW - barW) * 0.5;
      for (let s = segs - 4; s < segs; s++) {
        if (s < litCount || (s === peakIdx && this.vfdPeaks[i] > 0.06)) {
          ctx.fillRect(x, padTop + areaH - (s + 1) * (segH + segGap), barW, segH);
        }
      }
    }
  }

  /* ========================================================================
     RGB Multi-Band Scrolling Waveform (Zero-GC Ring Buffer + hex12 LUT)
     ======================================================================== */
  _drawRgbWaveform() {
    const { ctx, w, h, isLight } = this;
    ctx.clearRect(0, 0, w, h);

    // Subtle mastering deck studio backdrop gradient
    const bgG = ctx.createLinearGradient(0, 0, 0, h);
    if (isLight) {
      bgG.addColorStop(0, '#f4f6fa'); bgG.addColorStop(0.5, '#eef1f7'); bgG.addColorStop(1, '#e6ebf3');
    } else {
      bgG.addColorStop(0, '#070a10'); bgG.addColorStop(0.5, '#0b1019'); bgG.addColorStop(1, '#06080d');
    }
    ctx.fillStyle = bgG;
    ctx.fillRect(0, 0, w, h);

    const midY = h * 0.51, maxH = h * 0.35;
    // Calibrated dBFS studio grid & vertical beat-grid ruler
    ctx.strokeStyle = isLight ? 'rgba(15,23,42,0.065)' : 'rgba(148,163,184,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const beatCols = 16;
    for (let c = 1; c < beatCols; c++) {
      const gx = (w / beatCols) * c;
      ctx.moveTo(gx, midY - maxH - 18); ctx.lineTo(gx, midY + maxH + 18);
    }
    if (this.showEqLine) {
      for (const frac of [-1, -0.5, 0, 0.5, 1]) {
        const gy = midY + frac * maxH;
        ctx.moveTo(0, gy); ctx.lineTo(w, gy);
      }
    }
    ctx.stroke();

    // Subtle dB scale labels on left margin
    ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = isLight ? 'rgba(15,23,42,0.42)' : 'rgba(148,163,184,0.45)';
    ctx.textAlign = 'left';
    ctx.fillText('0 dB', 14, midY - maxH + 3);
    ctx.fillText('-6 dB', 14, midY - maxH * 0.5 + 3);
    ctx.fillText('-∞', 14, midY + 3);
    ctx.fillText('-6 dB', 14, midY + maxH * 0.5 + 3);

    const step = w / this.maxWaveCols;
    const barW = Math.max(1.8, step - 0.5);
    const coreW = Math.max(1.4, step - 0.6);
    const start = (this.waveCursor - this.waveLen + this.maxWaveCols) % this.maxWaveCols;
    const coreFill = isLight ? 'rgba(255,255,255,0.52)' : 'rgba(255,255,255,0.42)';

    let curBass = 0, curMid = 0, curHigh = 0;
    for (let i = 0; i < this.waveLen; i++) {
      const idx = (start + i) % this.maxWaveCols;
      const x = (this.maxWaveCols - this.waveLen + i) * step;
      const amp = this.waveAmp[idx];
      if (i === this.waveLen - 1) {
        curBass = this.waveBass[idx]; curMid = this.waveMid[idx]; curHigh = this.waveHigh[idx];
      }
      if (amp < 0.002) {
        ctx.fillStyle = isLight ? 'rgba(100, 116, 139, 0.22)' : 'rgba(148, 163, 184, 0.16)';
        ctx.fillRect(x, midY - 0.5, barW, 1);
        continue;
      }
      const bh = Math.max(2, amp * maxH);
      const r = (45 + this.waveBass[idx] * 255 + this.waveMid[idx] * 80) | 0;
      const g = (70 + this.waveMid[idx] * 210 + this.waveHigh[idx] * 90) | 0;
      const b = (90 + this.waveHigh[idx] * 255) | 0;
      const col = hex12(r, g, b);

      // Soft outer harmonic bloom halo
      ctx.fillStyle = col;
      ctx.globalAlpha = isLight ? 0.18 : 0.22;
      ctx.fillRect(x - 0.6, midY - bh * 1.16, barW + 1.2, bh * 2.32);

      // Primary frequency-colored waveform slice
      ctx.globalAlpha = 0.96;
      ctx.fillRect(x, midY - bh, barW, bh * 2);

      // Inner RMS luminance core
      ctx.fillStyle = coreFill;
      ctx.fillRect(x, midY - bh * 0.30, coreW, bh * 0.60);
    }
    ctx.globalAlpha = 1;

    // Crisp upper & lower specular peak-envelope contour lines
    if (this.waveLen > 4) {
      ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.38)' : 'rgba(241, 245, 249, 0.46)';
      ctx.lineWidth = 1.1;
      for (const dir of [-1, 1]) {
        ctx.beginPath();
        for (let i = 0; i < this.waveLen; i += 2) {
          const idx = (start + i) % this.maxWaveCols;
          const x = (this.maxWaveCols - this.waveLen + i) * step + barW * 0.5;
          const y = midY + dir * Math.max(1, this.waveAmp[idx] * maxH);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }

    // Playhead laser needle with soft radial glow
    const phX = w - 6;
    const phGlow = ctx.createLinearGradient(phX - 24, 0, phX + 4, 0);
    phGlow.addColorStop(0, 'rgba(56, 189, 248, 0)');
    phGlow.addColorStop(1, isLight ? 'rgba(15, 23, 42, 0.22)' : 'rgba(56, 189, 248, 0.35)');
    ctx.fillStyle = phGlow;
    ctx.fillRect(phX - 24, midY - maxH - 16, 28, (maxH + 16) * 2);

    ctx.strokeStyle = isLight ? '#0f172a' : '#f8fafc';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(phX, midY - maxH - 18); ctx.lineTo(phX, midY + maxH + 18); ctx.stroke();

    // Compact studio 3-band RGB telemetry legend (top right)
    const lx = w - 246, ly = 18;
    ctx.fillStyle = isLight ? 'rgba(255,255,255,0.75)' : 'rgba(9,13,22,0.72)';
    ctx.strokeStyle = isLight ? 'rgba(15,23,42,0.12)' : 'rgba(148,163,184,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(lx, ly, 224, 24, 6); ctx.fill(); ctx.stroke();

    const legend = [
      ['LOW', '#f97316', curBass],
      ['MID', '#22c55e', curMid],
      ['HIGH', '#38bdf8', curHigh],
    ];
    legend.forEach(([lbl, c, v], idx) => {
      const bx = lx + 12 + idx * 70;
      ctx.fillStyle = c;
      ctx.fillRect(bx, ly + 8, 7, 7);
      ctx.font = '700 9px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = isLight ? '#0f172a' : '#e2e8f0';
      ctx.fillText(lbl, bx + 11, ly + 15);
      // Mini live activity bar under label
      ctx.fillStyle = isLight ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.1)';
      ctx.fillRect(bx + 36, ly + 9, 24, 5);
      ctx.fillStyle = c;
      ctx.fillRect(bx + 36, ly + 9, Math.min(24, Math.max(2, v * 24)), 5);
    });
  }

  /* ========================================================================
     14 Acoustic, Mastering, Cymatic & Persistence Visualizers (Zero-Alloc)
     ======================================================================== */
  _drawSilk(data, t) {
    const { ctx, w, h, isLight } = this;
    ctx.clearRect(0, 0, w, h);
    this.silkPhase += (0.72 + data.bass * 1.5) * this._dt;

    const layers = isLight ? SILK_LAYERS_LIGHT : SILK_LAYERS_DARK;

    const cy = h * 0.52, pts = SILK_PTS, f = data.freqMain, sFloat = data.specSmooth;
    const tx = this.silkTopX, ty = this.silkTopY, bx = this.silkBotX, by = this.silkBotY;
    const sU = this.silkU, sEnv = this.silkEnv, sEnvPow = this.silkEnvPow;

    const sAc = this.accentColor;
    const sHex = sAc ? sAc.hex : '';
    if (this._silkGradH !== h || this._silkGradLight !== isLight || this._silkGradHex !== sHex) {
      this._silkGradH = h; this._silkGradLight = isLight; this._silkGradHex = sHex;
      const acFills = sAc ? [sAc.rgba28, sAc.rgba18, sAc.rgba10] : null;
      this._silkGrads = layers.map((L, idx) => {
        const cTop = acFills ? acFills[idx] : L[0];
        const g = ctx.createLinearGradient(0, cy - h * 0.32, 0, cy + h * 0.25);
        g.addColorStop(0, cTop); g.addColorStop(0.5, cTop); g.addColorStop(1, 'rgba(0,0,0,0)');
        return g;
      });
    }

    if (this.showEqLine) {
      ctx.strokeStyle = isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(w, cy); ctx.stroke();
    }

    const idleGain = 6 + data.bass * 18;
    const driftGain = 10 + data.mid * 24;
    const tSlow = t * 0.0009;
    const inv255 = 1 / 255;
    const acStrokes = sAc ? [sAc.core, sAc.hex, sAc.rgba65] : null;

    for (let li = 0; li < 3; li++) {
      const L = layers[li];
      const strokeCol = acStrokes ? acStrokes[li] : L[1], amp = L[2] * h * 0.31, shift = L[3];
      const binLut = this.silkBins[li];
      const phShift = this.silkPhase + shift;
      const tShift = tSlow + shift;

      for (let i = 0; i <= pts; i++) {
        const u = sU[i];
        const x = u * w;
        const mag = sFloat ? this._sampleFloat(sFloat, binLut[i]) : f[binLut[i] | 0] * inv255;
        const idleWave = Math.sin(u * 5.2 + phShift) * idleGain;
        const disp = (mag * amp + Math.abs(idleWave) * 0.35) * sEnvPow[i];
        const drift = Math.sin(u * 4 + tShift) * driftGain * sEnv[i];
        tx[i] = x; ty[i] = cy - disp + drift;
        bx[i] = x; by[i] = cy + disp * 0.62 + drift;
      }

      ctx.beginPath();
      ctx.moveTo(tx[0], ty[0]);
      for (let i = 1; i < pts; i++) {
        ctx.quadraticCurveTo(tx[i], ty[i], (tx[i] + tx[i + 1]) * 0.5, (ty[i] + ty[i + 1]) * 0.5);
      }
      ctx.lineTo(tx[pts], ty[pts]);
      for (let i = pts; i > 0; i--) {
        ctx.quadraticCurveTo(bx[i], by[i], (bx[i] + bx[i - 1]) * 0.5, (by[i] + by[i - 1]) * 0.5);
      }
      ctx.closePath();

      ctx.fillStyle = this._silkGrads[li];
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(tx[0], ty[0]);
      for (let i = 1; i < pts; i++) {
        ctx.quadraticCurveTo(tx[i], ty[i], (tx[i] + tx[i + 1]) * 0.5, (ty[i] + ty[i + 1]) * 0.5);
      }
      ctx.strokeStyle = strokeCol; ctx.lineWidth = li === 0 ? 1.8 : 1.2; ctx.stroke();
    }
  }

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

  _specPrepare(h, isLight, binCount, sr) {
    if (this._specLutH === h && this._specLutLight === isLight && this._specLutSr === sr && this._specLutMap === this.specMapIdx && this._specCol) return;
    this._specLutH = h; this._specLutLight = isLight; this._specLutSr = sr; this._specLutMap = this.specMapIdx;
    const minLog = SPEC_MIN_LOG, maxLog = SPEC_MAX_LOG, binHz = (sr / 2) / binCount;
    const useWasm = wasmDsp.active && h <= 4096;

    this._specBinLut = useWasm ? wasmDsp.specLut : new Uint16Array(h);
    for (let y = 0; y < h; y++) {
      const freq = Math.pow(10, minLog + (1 - y / h) * (maxLog - minLog));
      this._specBinLut[y] = Math.min(binCount - 1, Math.max(0, Math.round(freq / binHz)));
    }

    this._specPal = useWasm ? wasmDsp.specPal : new Uint32Array(256);
    const mapIdx = this.specMapIdx;
    const interpStops = (t, stops) => {
      const seg = t * (stops.length - 1);
      const idx = Math.min(stops.length - 2, seg | 0);
      const u = seg - idx;
      const a = stops[idx], b = stops[idx + 1];
      return [(a[0] + (b[0] - a[0]) * u) | 0, (a[1] + (b[1] - a[1]) * u) | 0, (a[2] + (b[2] - a[2]) * u) | 0];
    };
    const virStops = [[10, 6, 20], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37]];
    const magStops = [[8, 6, 18], [87, 16, 110], [187, 55, 84], [249, 142, 9], [252, 253, 191]];
    const ocnStops = [[5, 8, 16], [10, 56, 115], [14, 165, 233], [103, 232, 249], [248, 250, 252]];

    for (let i = 0; i < 256; i++) {
      const v = i / 255;
      let r, g, b, a = 255;
      if (isLight && mapIdx === 0) {
        r = (243 - v * 215) | 0; g = (244 - v * 175 + v * v * 80) | 0; b = (247 - v * 65) | 0;
        a = (255 * Math.min(1, 0.08 + v * 1.1)) | 0;
      } else if (mapIdx === 1) {
        [r, g, b] = interpStops(v, virStops);
      } else if (mapIdx === 2) {
        [r, g, b] = interpStops(v, magStops);
      } else if (mapIdx === 3) {
        [r, g, b] = interpStops(v, ocnStops);
      } else if (mapIdx === 4) {
        const lum = Math.pow(v, 0.85) * 255;
        r = lum | 0; g = lum | 0; b = lum | 0;
      } else {
        if (v < 0.25) {
          const k = v / 0.25; r = (6 + k * 14) | 0; g = (8 + k * 34) | 0; b = (14 + k * 76) | 0;
        } else if (v < 0.58) {
          const k = (v - 0.25) / 0.33; r = (20 + k * 195) | 0; g = (42 + k * 84) | 0; b = (90 - k * 25) | 0;
        } else if (v < 0.85) {
          const k = (v - 0.58) / 0.27; r = (215 + k * 40) | 0; g = (126 + k * 96) | 0; b = (65 + k * 45) | 0;
        } else {
          const k = (v - 0.85) / 0.15; r = 255; g = (222 + k * 33) | 0; b = (110 + k * 145) | 0;
        }
      }
      this._specPal[i] = ((a & 255) << 24 | (b & 255) << 16 | (g & 255) << 8 | (r & 255)) >>> 0;
    }

    if (useWasm) {
      this._specUseWasm = true;
      this._specCol = new ImageData(wasmDsp.viewSpecColBytes(SPEC_SPEED * h * 4), SPEC_SPEED, h);
      this._specCol32 = null;
    } else {
      this._specUseWasm = false;
      this._specCol = this.specCtx.createImageData(SPEC_SPEED, h);
      this._specCol32 = new Uint32Array(this._specCol.data.buffer);
    }
    if (!this._specColJs || this._specColJs.height !== h) {
      this._specColJs = this.specCtx.createImageData(SPEC_SPEED, h);
      this._specColJs32 = new Uint32Array(this._specColJs.data.buffer);
    }

    this._specMarkY = new Int16Array(SPEC_MARKS.length);
    for (let i = 0; i < SPEC_MARKS.length; i++) {
      this._specMarkY[i] = Math.round((1 - (Math.log10(SPEC_MARKS[i]) - minLog) / (maxLog - minLog)) * h);
    }
  }

  _drawSpectrogram(data) {
    const { ctx, specCtx, specCanvas, w, h, isLight } = this;
    const f = data.freqMain, sr = data.sampleRate || 48000;
    this._specPrepare(h, isLight, f.length, sr);

    const chMode = this.specChannelMode;
    if (chMode === 0 && this._specUseWasm) {
      wasmDsp.packSpectrogramColumn(h, SPEC_SPEED);
      const sw = specCanvas.width;
      if (this._specHead >= sw) this._specHead = 0;
      specCtx.putImageData(this._specCol, this._specHead, 0);
    } else if (chMode === 0) {
      const lut = this._specBinLut, pal = this._specPal, col = this._specCol32;
      for (let y = 0; y < h; y++) {
        const c = pal[f[lut[y]]];
        const o = y * SPEC_SPEED;
        col[o] = c; col[o + 1] = c;
      }
      const sw = specCanvas.width;
      if (this._specHead >= sw) this._specHead = 0;
      specCtx.putImageData(this._specCol, this._specHead, 0);
    } else {
      const msArr = chMode === 1 ? data.specMid : data.specSide;
      const msLen = msArr ? msArr.length : 512;
      const lut = this._specBinLut, pal = this._specPal, col = this._specColJs32;
      const msScale = (msLen - 1) / Math.max(1, f.length - 1);
      for (let y = 0; y < h; y++) {
        const b = Math.min(msLen - 1, (lut[y] * msScale) | 0);
        const val = msArr ? ((Math.min(1, Math.max(0, msArr[b])) * 255) | 0) : 0;
        const c = pal[val];
        const o = y * SPEC_SPEED;
        col[o] = c; col[o + 1] = c;
      }
      const sw = specCanvas.width;
      if (this._specHead >= sw) this._specHead = 0;
      specCtx.putImageData(this._specColJs, this._specHead, 0);
    }

    const sw = specCanvas.width;
    this._specHead += SPEC_SPEED;
    const head = this._specHead;

    ctx.clearRect(0, 0, w, h);
    const older = sw - head;
    if (older > 0) ctx.drawImage(specCanvas, head, 0, older, h, 0, 0, older, h);
    if (head > 0) ctx.drawImage(specCanvas, 0, 0, head, h, older, 0, head, h);

    ctx.font = '500 10px "SF Mono", ui-monospace, monospace';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = isLight ? 'rgba(0,0,0,0.42)' : 'rgba(255,255,255,0.48)';
    for (let i = 0; i < SPEC_MARKS.length; i++) {
      const y = this._specMarkY[i];
      ctx.fillRect(10, y, 8, 1);
      ctx.fillText(SPEC_MARK_LABELS[i], 24, y);
    }

    // Centered Interactive Map/Channel Chips + Horizontal dB Colorbar Pill
    const groupX = Math.max(84, Math.round(w * 0.5 - 236));
    const c1 = this._specChips[0];
    c1.x = groupX; c1.y = 14; c1.w = 148; c1.h = 26;
    const c2 = this._specChips[1];
    c2.x = groupX + 156; c2.y = 14; c2.w = 122; c2.h = 26;

    const drawChip = (c, label, hovered) => {
      ctx.fillStyle = hovered ? 'rgba(56, 189, 248, 0.25)' : 'rgba(7, 10, 18, 0.80)';
      ctx.strokeStyle = hovered ? '#38bdf8' : 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.roundRect(c.x, c.y, c.w, c.h, 13); ctx.fill(); ctx.stroke();
      ctx.font = '600 10px "SF Mono", ui-monospace, monospace';
      ctx.fillStyle = '#f8fafc'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, c.x + c.w * 0.5, c.y + c.h * 0.5 + 0.5);
    };
    drawChip(c1, `MAP: ${SPEC_MAP_NAMES[this.specMapIdx]}`, this._specHoverChip === 0);
    drawChip(c2, `CH: ${['STEREO', 'MID L+R', 'SIDE L-R'][this.specChannelMode]}`, this._specHoverChip === 1);

    // Sleek Horizontal dB Colorbar Pill beside chips (leaves right waterfall edge unobstructed)
    const lx = groupX + 286, ly = 14, lw = 186, lh = 26;
    ctx.fillStyle = 'rgba(7, 10, 18, 0.80)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(lx, ly, lw, lh, 13); ctx.fill(); ctx.stroke();
    const barX = lx + 42, barW = 104, barY = ly + 8, barH = 10;
    for (let k = 0; k < 32; k++) {
      const pIdx = ((k / 31) * 255) | 0;
      const pk = this._specPal[pIdx];
      ctx.fillStyle = hex12(pk & 255, (pk >> 8) & 255, (pk >> 16) & 255);
      ctx.fillRect(barX + (k / 32) * barW, barY, Math.ceil(barW / 32) + 0.5, barH);
    }
    ctx.font = '600 9px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = 'rgba(248, 250, 252, 0.82)';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right'; ctx.fillText('-88', barX - 6, ly + 13.5);
    ctx.textAlign = 'left'; ctx.fillText('0 dB', barX + barW + 6, ly + 13.5);
    ctx.textBaseline = 'alphabetic';
  }

  _drawVectorscope(data) {
    const { ctx, w, h, isLight } = this;
    const fadeA = Math.min(0.45, Math.max(0.10, 1 - Math.exp(-this._dt * 15)));
    ctx.fillStyle = isLight ? `rgba(243, 244, 247, ${fadeA.toFixed(2)})` : `rgba(6, 7, 10, ${fadeA.toFixed(2)})`;
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5, cy = h * 0.46, rad = Math.min(w, h) * 0.34;
    ctx.strokeStyle = isLight ? 'rgba(0,0,0,0.09)' : 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 1;
    for (let i = 0; i < VECTOR_RINGS.length; i++) {
      ctx.beginPath(); ctx.arc(cx, cy, rad * VECTOR_RINGS[i], 0, Math.PI * 2); ctx.stroke();
    }
    const diag = rad * 0.7071;
    ctx.beginPath();
    ctx.moveTo(cx - rad, cy); ctx.lineTo(cx + rad, cy);
    ctx.moveTo(cx, cy - rad); ctx.lineTo(cx, cy + rad);
    ctx.moveTo(cx - diag, cy - diag); ctx.lineTo(cx + diag, cy + diag);
    ctx.moveTo(cx + diag, cy - diag); ctx.lineTo(cx - diag, cy + diag);
    ctx.stroke();

    ctx.font = '600 11px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = isLight ? 'rgba(0,0,0,0.38)' : 'rgba(255,255,255,0.38)';
    ctx.textAlign = 'center';
    ctx.fillText('M (+)', cx, cy - rad - 12);
    ctx.fillText('L', cx - diag - 14, cy - diag - 6);
    ctx.fillText('R', cx + diag + 14, cy - diag - 6);
    ctx.fillText('S (Side)', cx + rad + 30, cy + 4);

    const tL = data.timeL, tR = data.timeR, scale = 0.7071 * rad * 1.12;
    ctx.beginPath();
    for (let i = 0; i < tL.length; i += 2) {
      const l = tL[i], r = tR[i];
      const x = cx + (r - l) * scale, y = cy - (l + r) * scale;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = this.accentColor ? this.accentColor.rgba88 : (isLight ? 'rgba(13, 148, 136, 0.85)' : 'rgba(64, 242, 214, 0.88)');
    ctx.lineWidth = 1.5; ctx.stroke();

    // Bottom Calibrated Correlometer (-1..+1) & L/R Balance Bars
    const barW = Math.min(200, Math.max(96, (w - 84) * 0.42));
    const barY = h - 30;
    const corX0 = cx - barW - 14;
    const balX0 = cx + 14;
    // Opaque backing fill prevents phosphor persistence fade from smearing digital meter readouts
    ctx.fillStyle = isLight ? '#f3f4f7' : '#06070a';
    ctx.fillRect(corX0 - 14, barY - 18, (balX0 + barW + 28) - (corX0 - 14), 32);

    const trackBg = isLight ? 'rgba(15, 23, 42, 0.10)' : 'rgba(255, 255, 255, 0.08)';
    const lblCol = isLight ? 'rgba(15, 23, 42, 0.62)' : 'rgba(203, 213, 225, 0.72)';

    // Phase Correlation Bar
    const corr = Math.max(-1, Math.min(1, data.corr || 0));
    const corrMid = corX0 + barW * 0.5;
    const corrPx = corX0 + ((corr + 1) * 0.5) * barW;
    ctx.fillStyle = trackBg;
    ctx.fillRect(corX0, barY, barW, 5);
    ctx.fillStyle = corr < -0.05 ? '#ff453a' : corr < 0.25 ? '#fbbf24' : '#34d399';
    if (corr >= 0) ctx.fillRect(corrMid, barY, corrPx - corrMid, 5);
    else ctx.fillRect(corrPx, barY, corrMid - corrPx, 5);
    ctx.fillRect(corrMid - 0.5, barY - 2, 1, 9);
    ctx.font = '600 9.5px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = lblCol;
    ctx.textAlign = 'left'; ctx.fillText('-1', corX0, barY - 5);
    ctx.textAlign = 'center'; ctx.fillText(`CORR ${corr >= 0 ? '+' : ''}${corr.toFixed(2)}`, corrMid, barY - 5);
    ctx.textAlign = 'right'; ctx.fillText('+1', corX0 + barW, barY - 5);

    // L/R Stereo Balance Bar
    const bal = Math.max(-1, Math.min(1, data.lrBalance || 0));
    const balMid = balX0 + barW * 0.5;
    const balPx = balX0 + ((bal + 1) * 0.5) * barW;
    ctx.fillStyle = trackBg;
    ctx.fillRect(balX0, barY, barW, 5);
    ctx.fillStyle = isLight ? '#0284c7' : '#38bdf8';
    ctx.fillRect(Math.min(balMid, balPx), barY, Math.abs(balPx - balMid), 5);
    ctx.fillRect(balMid - 0.5, barY - 2, 1, 9);
    ctx.beginPath(); ctx.arc(balPx, barY + 2.5, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = lblCol;
    const balLbl = Math.abs(bal) < 0.03 ? 'CENTER' : `${bal < 0 ? 'L' : 'R'} ${Math.round(Math.abs(bal) * 100)}%`;
    ctx.textAlign = 'left'; ctx.fillText('L', balX0, barY - 5);
    ctx.textAlign = 'center'; ctx.fillText(`BAL · ${balLbl}`, balMid, barY - 5);
    ctx.textAlign = 'right'; ctx.fillText('R', balX0 + barW, barY - 5);
  }

  _findSubSampleTrigger(buf) {
    // Sub-sample hysteresis rising zero-crossing trigger for rock-solid pitch-locked waveforms
    const half = buf.length >> 1;
    let bestIdx = 0;
    let maxSlope = -1;
    for (let i = 4; i < half; i++) {
      const y0 = buf[i - 1], y1 = buf[i];
      if (y0 <= 0 && y1 > 0 && buf[i - 3] < -0.005) {
        const slope = (y1 - y0) + (buf[i + 2] || 0) * 0.5;
        if (slope > maxSlope) {
          maxSlope = slope;
          bestIdx = i - 1;
          if (slope > 0.08) break;
        }
      }
    }
    const y0 = buf[bestIdx], y1 = buf[bestIdx + 1] || 0;
    const denom = y1 - y0;
    const frac = denom > 1e-6 ? Math.max(0, Math.min(1, -y0 / denom)) : 0;
    return { idx: bestIdx, frac };
  }

  _drawScope(data) {
    const { ctx, w, h, isLight } = this;
    const fadeA = Math.min(0.42, Math.max(0.14, 1 - Math.exp(-this._dt * 18)));
    ctx.fillStyle = isLight ? `rgba(241, 244, 248, ${fadeA.toFixed(2)})` : `rgba(4, 7, 11, ${fadeA.toFixed(2)})`;
    ctx.fillRect(0, 0, w, h);

    // Subtle calibrated oscilloscope graticule with 0.2-division center axis sub-ticks
    const padX = Math.max(18, w * 0.025), padY = Math.max(24, h * 0.04);
    const gw = w - padX * 2, gh = h - padY * 2;
    const midX = padX + gw * 0.5, midY = padY + gh * 0.5;

    ctx.strokeStyle = isLight ? 'rgba(15,23,42,0.08)' : 'rgba(148,163,184,0.09)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= 10; i++) {
      const x = padX + (gw / 10) * i;
      ctx.moveTo(x, padY); ctx.lineTo(x, padY + gh);
    }
    for (let j = 0; j <= 8; j++) {
      const y = padY + (gh / 8) * j;
      ctx.moveTo(padX, y); ctx.lineTo(padX + gw, y);
    }
    ctx.stroke();

    // Precision center crosshairs with 0.2-division calibration ticks
    ctx.strokeStyle = isLight ? 'rgba(15,23,42,0.18)' : 'rgba(148,163,184,0.22)';
    ctx.beginPath();
    ctx.moveTo(padX, midY); ctx.lineTo(padX + gw, midY);
    ctx.moveTo(midX, padY); ctx.lineTo(midX, padY + gh);
    for (let i = 0; i <= 50; i++) {
      const tx = padX + (gw / 50) * i;
      const tick = i % 5 === 0 ? 6 : 3;
      ctx.moveTo(tx, midY - tick); ctx.lineTo(tx, midY + tick);
    }
    for (let j = 0; j <= 40; j++) {
      const ty = padY + (gh / 40) * j;
      const tick = j % 5 === 0 ? 6 : 3;
      ctx.moveTo(midX - tick, ty); ctx.lineTo(midX + tick, ty);
    }
    ctx.stroke();

    const tL = data.timeL, tR = data.timeR;
    const { idx: trigger, frac } = this._findSubSampleTrigger(tL);

    // Measure live peak-to-peak amplitude for telemetry readout
    let minV = 1, maxV = -1;
    const sampleSpan = Math.min(512, tL.length - trigger - 1);
    for (let i = 0; i < sampleSpan; i++) {
      const v = tL[trigger + i];
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const vpp = Math.max(0, maxV - minV);

    const drawTrace = (buf, glowCol, coreCol, hotCol) => {
      const len = Math.min(512, buf.length - trigger - 1);
      if (len < 4) return;
      const stepX = gw / (len - 2);
      const xShift = -frac * stepX;
      const scaleY = gh * 0.40;

      const tracePath = () => {
        ctx.beginPath();
        for (let i = 0; i < len; i++) {
          const x = padX + i * stepX + xShift;
          const y = midY - buf[trigger + i] * scaleY;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
      };

      // Dual-pass phosphor bloom + razor-sharp hot core trace
      if (!isLight) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = glowCol;
        ctx.lineWidth = 7;
        ctx.lineJoin = 'round';
        tracePath(); ctx.stroke();
        ctx.restore();
      }
      ctx.strokeStyle = coreCol;
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      tracePath(); ctx.stroke();

      ctx.strokeStyle = hotCol;
      ctx.lineWidth = 0.9;
      tracePath(); ctx.stroke();
    };

    const scAc = this.accentColor;
    // Right channel (cyan / accent secondary)
    drawTrace(
      tR,
      scAc ? scAc.rgba24 : 'rgba(56, 189, 248, 0.22)',
      scAc ? scAc.rgba65 : (isLight ? 'rgba(2, 132, 199, 0.78)' : 'rgba(56, 189, 248, 0.82)'),
      isLight ? 'rgba(2, 132, 199, 0.95)' : 'rgba(224, 242, 254, 0.75)'
    );
    // Left channel (P31 emerald / primary accent)
    drawTrace(
      tL,
      scAc ? scAc.rgba45 : 'rgba(52, 211, 153, 0.26)',
      scAc ? scAc.core : (isLight ? 'rgba(5, 150, 105, 0.94)' : 'rgba(52, 211, 153, 0.96)'),
      isLight ? 'rgba(6, 95, 70, 0.95)' : '#ecfdf5'
    );

    // Rising-edge trigger lock triangle indicator on left graticule edge
    ctx.fillStyle = isLight ? '#d97706' : '#f59e0b';
    ctx.beginPath();
    ctx.moveTo(padX - 8, midY - 4); ctx.lineTo(padX, midY); ctx.lineTo(padX - 8, midY + 4);
    ctx.closePath(); ctx.fill();

    // Precision top telemetry strip (CH1 · CH2 · Timebase · Vpp)
    ctx.font = '700 9.5px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = isLight ? '#047857' : '#34d399';
    ctx.fillText('CH1 L  500mV/div', padX + 8, padY - 8);
    ctx.fillStyle = isLight ? '#0369a1' : '#38bdf8';
    ctx.fillText('CH2 R  500mV/div', padX + 132, padY - 8);
    ctx.textAlign = 'right';
    ctx.fillStyle = isLight ? '#334155' : '#94a3b8';
    ctx.fillText(`TRIG ↗ 0.00V  ·  Vpp ${vpp.toFixed(2)}  ·  1.07 ms/div`, padX + gw - 8, padY - 8);
  }

  _prepareChromaLut(binCount, sr) {
    if (this._chromaSr === sr && this._chromaLen === binCount) return;
    this._chromaSr = sr;
    this._chromaLen = binCount;
    const binHz = (sr / 2) / binCount;
    this._chromaMaxBin = Math.min(binCount, Math.ceil(4200 / binHz) + 1);
    const lut = wasmDsp.active ? wasmDsp.chromaBins : (this._chromaJsLut = new Uint16Array(binCount));
    lut.fill(0, 0, binCount);
    for (let bin = 3; bin < this._chromaMaxBin; bin++) {
      const freq = bin * binHz;
      if (freq < 60 || freq > 4200) continue;
      const midi = Math.round(69 + 12 * Math.log2(freq / 440));
      lut[bin] = (((midi % 12) + 12) % 12) + 1;
    }
  }

  _drawChromatic(data) {
    const { ctx, w, h, isLight } = this;
    ctx.clearRect(0, 0, w, h);

    const f = data.freqMain, sr = data.sampleRate || 48000;
    this._prepareChromaLut(f.length, sr);
    let raw;
    if (wasmDsp.active) {
      wasmDsp.computeChroma(this._chromaMaxBin);
      raw = wasmDsp.chromaOut;
    } else {
      raw = this.chromaRaw;
      raw.fill(0);
      const lut = this._chromaJsLut;
      const inv255 = 1 / 255;
      for (let bin = 3; bin < this._chromaMaxBin; bin++) {
        const tagged = lut[bin];
        if (tagged >= 1 && f[bin] >= 20) {
          const val = f[bin] * inv255;
          const pc = tagged - 1;
          if (val > raw[pc]) raw[pc] = val;
        }
      }
    }

    const cx = w * 0.5, cy = h * 0.5, outerR = Math.min(w, h) * 0.35, innerR = outerR * 0.44;
    const smAlpha = 1 - Math.exp(-this._dt * 15);
    for (let i = 0; i < 12; i++) {
      this.chromaSmooth[i] += (raw[i] - this.chromaSmooth[i]) * smAlpha;
    }

    ctx.strokeStyle = isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, innerR, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, (innerR + outerR) * 0.5, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, outerR, 0, Math.PI * 2); ctx.stroke();

    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const e = this.chromaSmooth[FIFTHS_ORDER[i]];
      const r = innerR + e * (outerR - innerR) * 0.92;
      this.chromaX[i] = cx + FIFTHS_COS[i] * r;
      this.chromaY[i] = cy + FIFTHS_SIN[i] * r;
      if (i === 0) ctx.moveTo(this.chromaX[i], this.chromaY[i]);
      else ctx.lineTo(this.chromaX[i], this.chromaY[i]);
    }
    ctx.closePath();

    const gradKey = `${w}x${h}:${isLight}`;
    if (this._chromaGradKey !== gradKey) {
      this._chromaGradKey = gradKey;
      const grad = ctx.createRadialGradient(cx, cy, innerR * 0.3, cx, cy, outerR);
      grad.addColorStop(0, isLight ? 'rgba(217,119,6,0.12)' : 'rgba(255,196,102,0.22)');
      grad.addColorStop(1, isLight ? 'rgba(18,108,212,0.28)' : 'rgba(100,210,255,0.34)');
      this._chromaGrad = grad;
    }
    ctx.fillStyle = this._chromaGrad; ctx.fill();
    ctx.strokeStyle = isLight ? 'rgba(18,108,212,0.8)' : 'rgba(255,209,102,0.88)';
    ctx.lineWidth = 1.8; ctx.stroke();

    ctx.strokeStyle = isLight ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const ca = FIFTHS_COS[i], sa = FIFTHS_SIN[i];
      ctx.moveTo(cx + ca * innerR, cy + sa * innerR);
      ctx.lineTo(cx + ca * outerR, cy + sa * outerR);
    }
    ctx.stroke();

    ctx.font = '600 13px -apple-system, BlinkMacSystemFont, "SF Pro Display", system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const actDot = isLight ? '#d97706' : '#ffd166';
    const dimDot = isLight ? 'rgba(18,108,212,0.55)' : 'rgba(100,210,255,0.65)';
    const actTxt = isLight ? '#0d0f14' : '#ffffff';
    const dimTxt = isLight ? 'rgba(0,0,0,0.42)' : 'rgba(255,255,255,0.42)';

    for (let i = 0; i < 12; i++) {
      const e = this.chromaSmooth[FIFTHS_ORDER[i]];
      const ca = FIFTHS_COS[i], sa = FIFTHS_SIN[i];
      ctx.beginPath(); ctx.arc(this.chromaX[i], this.chromaY[i], 3 + e * 5.5, 0, Math.PI * 2);
      ctx.fillStyle = e > 0.38 ? actDot : dimDot;
      ctx.fill();

      ctx.fillStyle = e > 0.32 ? actTxt : dimTxt;
      ctx.fillText(FIFTHS_LABELS[i], cx + ca * (outerR + 24), cy + sa * (outerR + 24));
    }

    ctx.fillStyle = isLight ? '#0d0f14' : '#f5f5f7';
    ctx.font = '600 28px -apple-system, BlinkMacSystemFont, "SF Pro Display", system-ui, sans-serif';
    ctx.fillText(data.pitch.label || '—', cx, cy - 6);
    ctx.fillStyle = isLight ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.5)';
    ctx.font = '500 11px "SF Mono", ui-monospace, monospace';
    ctx.fillText(data.pitch.freq > 0 ? `${data.pitch.freq.toFixed(1)} Hz` : 'CIRCLE OF FIFTHS', cx, cy + 18);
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

  _drawCorrelometer(data) {
    const { ctx, w, h, isLight } = this;
    ctx.clearRect(0, 0, w, h);

    const padL = 68, padR = 46, padT = 70, padB = 56;
    const pW = Math.max(120, w - padL - padR);
    const pH = Math.max(120, h - padT - padB);
    const midY = padT + pH * 0.5;
    const minLog = Math.log10(25), maxLog = Math.log10(18000), spanLog = maxLog - minLog;

    // Background Surface & Sub-Bass < 120 Hz Mono Safe Corridor
    ctx.fillStyle = isLight ? '#eef2f7' : '#090d14';
    ctx.beginPath(); ctx.roundRect(padL, padT, pW, pH, 10); ctx.fill();
    const x120 = padL + ((Math.log10(120) - minLog) / spanLog) * pW;
    ctx.fillStyle = isLight ? 'rgba(14, 165, 233, 0.08)' : 'rgba(56, 189, 248, 0.06)';
    ctx.fillRect(padL, padT, x120 - padL, pH);
    ctx.fillStyle = isLight ? 'rgba(239, 68, 68, 0.07)' : 'rgba(239, 68, 68, 0.07)';
    ctx.fillRect(padL, midY, pW, pH * 0.5);

    ctx.strokeStyle = isLight ? 'rgba(15,23,42,0.10)' : 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.font = '600 9.5px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = isLight ? '#475569' : '#94a3b8';
    ctx.textAlign = 'center';
    for (let i = 0; i < CORR_FREQ_MARKS.length; i++) {
      const hz = CORR_FREQ_MARKS[i];
      const gx = padL + ((Math.log10(hz) - minLog) / spanLog) * pW;
      ctx.beginPath(); ctx.moveTo(gx, padT); ctx.lineTo(gx, padT + pH); ctx.stroke();
      ctx.fillText(hz >= 1000 ? `${hz / 1000}k` : `${hz}`, gx, padT + pH + 18);
    }

    ctx.textAlign = 'right';
    for (let i = 0; i < CORR_AXIS_VALS.length; i++) {
      const v = CORR_AXIS_VALS[i];
      const gy = midY - v * (pH * 0.46);
      ctx.strokeStyle = v === 0
        ? (isLight ? 'rgba(15,23,42,0.30)' : 'rgba(255,255,255,0.34)')
        : (isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.06)');
      ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(padL + pW, gy); ctx.stroke();
      ctx.fillStyle = v < 0 ? (isLight ? '#dc2626' : '#f87171') : (isLight ? '#475569' : '#94a3b8');
      ctx.fillText(CORR_AXIS_LABELS[i], padL - 8, gy + 3);
    }

    // Per-Band Mid vs Side Power Correlation Calculation
    const nBands = this.corrBandCount;
    const dbMid = data.floatDbMid;
    const dbSide = data.floatDbSide;
    const nMs = dbMid ? dbMid.length : 512;
    const binHz = ((data.sampleRate || 48000) * 0.5) / nMs;
    const attA = 1 - Math.exp(-this._dt * 18);
    const relA = 1 - Math.exp(-this._dt * 20);
    const audioActive = (data.rmsLin || 0) > 0.00025;

    let minCorrVal = 1;
    let minCorrHz = 0;
    const colW = pW / nBands;
    const barW = Math.max(3, colW - (nBands > 32 ? 2 : 4));

    for (let i = 0; i < nBands; i++) {
      const f0 = Math.pow(10, minLog + (i / nBands) * spanLog);
      const f1 = Math.pow(10, minLog + ((i + 1) / nBands) * spanLog);
      const fc = Math.sqrt(f0 * f1);
      const bStart = Math.min(nMs - 1, Math.max(1, (f0 / binHz) | 0));
      const bEnd = Math.min(nMs - 1, Math.max(bStart, (f1 / binHz) | 0));

      let sumM = 0, sumS = 0, cnt = 0;
      if (audioActive && dbMid && dbSide) {
        for (let b = bStart; b <= bEnd; b++) {
          sumM += dbMid[b] > -120 ? dbMid[b] : -120;
          sumS += dbSide[b] > -120 ? dbSide[b] : -120;
          cnt++;
        }
      }
      const dM = cnt ? sumM / cnt : -100;
      const dS = cnt ? sumS / cnt : -100;
      const sigGate = audioActive && Math.max(dM, dS) > -78;
      const target = sigGate ? Math.tanh(0.11512925 * (dM - dS)) : 0;

      const prev = this.corrBands[i];
      let cur = prev + (target - prev) * (Math.abs(target) > Math.abs(prev) ? attA : relA);
      if (Math.abs(cur) < 0.004) cur = 0;
      this.corrBands[i] = cur;
      if (sigGate && cur < this.corrHolds[i]) this.corrHolds[i] = cur;
      else this.corrHolds[i] = Math.min(1, this.corrHolds[i] + this._dt * (sigGate ? 0.08 : 0.45));
      if (sigGate && cur < minCorrVal) { minCorrVal = cur; minCorrHz = fc; }

      const bx = padL + i * colW + (colW - barW) * 0.5;
      const bh = cur * (pH * 0.46);
      if (Math.abs(bh) >= 0.75) {
        ctx.fillStyle = cur >= 0.45 ? '#10b981' : cur >= 0.08 ? '#38bdf8' : cur >= -0.15 ? '#f59e0b' : '#ef4444';
        if (bh >= 0) ctx.fillRect(bx, midY - bh, barW, bh);
        else ctx.fillRect(bx, midY, barW, -bh);
      }

      // Negative Peak Dip Hold Line
      if (this.corrHolds[i] < 0.05) {
        const hy = midY - this.corrHolds[i] * (pH * 0.46);
        ctx.fillStyle = this.corrHolds[i] < -0.15 ? '#ff453a' : '#fbbf24';
        ctx.fillRect(bx, hy, barW, 2);
      }
    }

    // Header Summary & Phase Safety Alert
    ctx.font = '700 13px "Inter", system-ui, sans-serif';
    ctx.fillStyle = isLight ? '#0f172a' : '#f8fafc';
    ctx.textAlign = 'left';
    ctx.fillText(`MULTI-BAND STEREO CORRELOMETER (${nBands}-BAND)  ·  OVERALL ${(data.corr || 0).toFixed(2)}`, padL, 32);

    ctx.font = '600 10.5px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = minCorrVal < -0.1
      ? (isLight ? '#dc2626' : '#f87171')
      : (isLight ? '#059669' : '#34d399');
    ctx.fillText(
      minCorrVal < -0.1
        ? `PHASE ALERT: ${(minCorrHz >= 1000 ? `${(minCorrHz / 1000).toFixed(2)} kHz` : `${Math.round(minCorrHz)} Hz`)} = ${minCorrVal.toFixed(2)} (OUT OF PHASE)`
        : 'SUB < 120 Hz MONO SAFE  ·  PHASE COHERENCE OPTIMAL',
      padL, 52
    );

    // Interactive Top-Right Mode Chips (zero per-frame array allocation)
    this.corrChipCount = CORR_CHIP_DEFS.length;
    for (let i = 0; i < CORR_CHIP_DEFS.length; i++) {
      const [act, par, offX, cw0] = CORR_CHIP_DEFS[i];
      const c = this.corrChips[i];
      c.x = w - offX; c.y = 22; c.w = cw0; c.h = 26; c.act = act; c.param = par;
      const hov = this.corrHoverChip === i;
      const engaged = act === 'corrMonitor' && par === this.monitorMode;
      ctx.fillStyle = engaged
        ? (isLight ? '#0284c7' : 'rgba(14, 165, 233, 0.38)')
        : hov
          ? (isLight ? '#0369a1' : 'rgba(56, 189, 248, 0.28)')
          : (isLight ? 'rgba(15, 23, 42, 0.82)' : 'rgba(15, 23, 42, 0.85)');
      ctx.strokeStyle = engaged || hov ? '#38bdf8' : 'rgba(255,255,255,0.22)';
      ctx.lineWidth = engaged ? 1.5 : 1.2;
      ctx.beginPath(); ctx.roundRect(c.x, c.y, c.w, c.h, 13); ctx.fill(); ctx.stroke();
      ctx.font = '600 9.5px "SF Mono", ui-monospace, monospace';
      ctx.fillStyle = engaged ? '#ffffff' : '#f8fafc';
      ctx.textAlign = 'center';
      ctx.fillText(i === 0 ? `BANDS: ${nBands}` : CORR_CHIP_TITLES[i], c.x + c.w * 0.5, c.y + 16);
    }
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

  _drawTonnetz(data) {
    const { ctx, w, h, isLight } = this;
    ctx.clearRect(0, 0, w, h);

    // 1. Fold C2..B7 spectrum into 12-pitch-class Chroma energy vector
    const sFloat = data.specSmooth;
    const f = data.freqMain;
    const nBins = sFloat ? sFloat.length : f.length;
    const binHz = ((data.sampleRate || 48000) * 0.5) / nBins;
    const attA = 1 - Math.exp(-this._dt * 14);
    let maxPc = 0.001;

    for (let pc = 0; pc < 12; pc++) this.chromaRaw[pc] = 0;
    for (let oct = 2; oct <= 7; oct++) {
      for (let pc = 0; pc < 12; pc++) {
        const midi = (oct + 1) * 12 + pc;
        const hz = 440 * Math.pow(2, (midi - 69) / 12);
        const cBin = hz / binHz;
        const b0 = Math.max(1, (cBin * 0.94) | 0);
        const b1 = Math.min(nBins - 1, (cBin * 1.06) | 0);
        let pk = 0;
        for (let b = b0; b <= b1; b++) {
          const val = sFloat ? sFloat[b] : f[b] / 255;
          if (val > pk) pk = val;
        }
        this.chromaRaw[pc] += pk * (oct >= 3 && oct <= 5 ? 1.15 : 0.72);
      }
    }
    for (let pc = 0; pc < 12; pc++) if (this.chromaRaw[pc] > maxPc) maxPc = this.chromaRaw[pc];
    for (let pc = 0; pc < 12; pc++) {
      const n = Math.min(1, this.chromaRaw[pc] / maxPc);
      this.tonnetzNoteSmooth[pc] += (n - this.tonnetzNoteSmooth[pc]) * attA;
    }

    // 2. Score all 24 Major (0..11) and Minor (12..23) triads
    let bestIdx = this.activeChordIdx;
    let bestScore = 0;
    for (let r = 0; r < 12; r++) {
      const scMaj = this.tonnetzNoteSmooth[r] * 0.42 + this.tonnetzNoteSmooth[(r + 4) % 12] * 0.31 + this.tonnetzNoteSmooth[(r + 7) % 12] * 0.27;
      const scMin = this.tonnetzNoteSmooth[r] * 0.42 + this.tonnetzNoteSmooth[(r + 3) % 12] * 0.31 + this.tonnetzNoteSmooth[(r + 7) % 12] * 0.27;
      this.tonnetzTriadSmooth[r] += (scMaj - this.tonnetzTriadSmooth[r]) * attA;
      this.tonnetzTriadSmooth[12 + r] += (scMin - this.tonnetzTriadSmooth[12 + r]) * attA;
      if (this.tonnetzTriadSmooth[r] > bestScore) { bestScore = this.tonnetzTriadSmooth[r]; bestIdx = r; }
      if (this.tonnetzTriadSmooth[12 + r] > bestScore) { bestScore = this.tonnetzTriadSmooth[12 + r]; bestIdx = 12 + r; }
    }
    if (bestScore > (this.tonnetzTriadSmooth[this.activeChordIdx] || 0) * 1.08 + 0.02) {
      this.activeChordIdx = bestIdx;
    }

    const chordRoot = this.activeChordIdx % 12;
    const isMinor = this.activeChordIdx >= 12;
    const thirdPc = (chordRoot + (isMinor ? 3 : 4)) % 12;
    const fifthPc = (chordRoot + 7) % 12;

    // 3. Draw Isometric Euler Tonnetz Triangular Lattice
    const cols = 7, rows = 4;
    const padB = this.tonnetzShowBars ? 114 : 36;
    const cellW = Math.min(118, (w - 140) / (cols - 0.5));
    const cellH = Math.min(96, (h - 90 - padB) / (rows - 1));
    const gridW = (cols - 1) * cellW + cellW * 0.5;
    const startX = (w - gridW) * 0.5;
    const startY = 88;
    const pcAt = (r, c) => (((c * 7 - r * 4) % 12) + 12) % 12;

    // Shaded Major & Minor triad triangles
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const y0 = startY + r * cellH, y1 = startY + (r + 1) * cellH;
        const ox0 = (r % 2) * (cellW * 0.5), ox1 = ((r + 1) % 2) * (cellW * 0.5);
        const x0 = startX + c * cellW + ox0, x1 = startX + (c + 1) * cellW + ox0;
        const xb = startX + c * cellW + ox1;

        const pA = pcAt(r, c), pB = pcAt(r, c + 1), pC = pcAt(r + 1, c + (r % 2 === 0 ? 0 : 1));
        const pD = pcAt(r + 1, c + (r % 2 === 0 ? 1 : 0));

        // Triangle connecting (pA, pB, pC): Minor triad if pC is +3 from pA, else Major
        const eTri1 = (this.tonnetzNoteSmooth[pA] + this.tonnetzNoteSmooth[pB] + this.tonnetzNoteSmooth[pC]) / 3;
        const isAct1 = (pA === chordRoot && pB === fifthPc && pC === thirdPc) || (pA === chordRoot && pC === thirdPc);
        ctx.fillStyle = isAct1
          ? (isMinor ? 'rgba(56, 189, 248, 0.34)' : 'rgba(251, 191, 36, 0.34)')
          : `rgba(148, 163, 184, ${(0.03 + eTri1 * 0.14).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(x0, y0); ctx.lineTo(x1, y0);
        ctx.lineTo(r % 2 === 0 ? xb : xb + cellW, y1);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = isAct1 ? '#fbbf24' : 'rgba(148, 163, 184, 0.18)';
        ctx.lineWidth = isAct1 ? 2 : 1; ctx.stroke();

        // Adjacent inverted triangle
        const eTri2 = (this.tonnetzNoteSmooth[pB] + this.tonnetzNoteSmooth[pC] + this.tonnetzNoteSmooth[pD]) / 3;
        ctx.fillStyle = `rgba(56, 189, 248, ${(0.02 + eTri2 * 0.11).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(x1, y0); ctx.lineTo(xb, y1); ctx.lineTo(xb + cellW, y1);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
        ctx.lineWidth = 1; ctx.stroke();
      }
    }

    // Glowing Pitch-Class Nodes on the Lattice
    for (let r = 0; r < rows; r++) {
      const y = startY + r * cellH;
      const ox = (r % 2) * (cellW * 0.5);
      for (let c = 0; c < cols; c++) {
        const x = startX + c * cellW + ox;
        const pc = pcAt(r, c);
        const en = this.tonnetzNoteSmooth[pc];
        const inChord = pc === chordRoot || pc === thirdPc || pc === fifthPc;
        const nodeR = 15 + en * 7;

        ctx.fillStyle = pc === chordRoot ? '#fbbf24'
          : inChord ? '#38bdf8'
          : (isLight ? '#ffffff' : '#0f172a');
        ctx.beginPath(); ctx.arc(x, y, nodeR, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = inChord ? '#ffffff' : 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = inChord ? 2 : 1;
        ctx.stroke();

        ctx.font = '700 11px "Inter", system-ui, sans-serif';
        ctx.fillStyle = (pc === chordRoot || inChord) ? '#04060d' : (isLight ? '#0f172a' : '#e2e8f0');
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(TONNETZ_PC_NAMES[pc], x, y);
      }
    }

    // Top Header: Live Chord Readout + Interactive Chroma Bars Toggle Pill
    ctx.textBaseline = 'alphabetic';
    ctx.font = '700 16px "Inter", system-ui, sans-serif';
    ctx.fillStyle = isLight ? '#0f172a' : '#ffffff';
    ctx.textAlign = 'left';
    const chordName = `${TONNETZ_PC_NAMES[chordRoot]} ${isMinor ? 'MINOR' : 'MAJOR'}   (${TONNETZ_PC_NAMES[chordRoot]} · ${TONNETZ_PC_NAMES[thirdPc]} · ${TONNETZ_PC_NAMES[fifthPc]})`;
    ctx.fillText(`DETECTED HARMONY: ${chordName}`, 34, 38);

    ctx.font = '600 10.5px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(`FUNDAMENTAL PITCH: ${data.pitch?.label || '—'} (${data.pitch?.freq ? data.pitch.freq.toFixed(1) + ' Hz' : 'LISTENING'})   ·   HORIZONTAL: PERFECT 5THS`, 34, 58);

    const chp = this.tonnetzChip;
    chp.x = w - 178; chp.y = 20; chp.w = 148; chp.h = 26;
    ctx.fillStyle = this.tonnetzHoverChip ? 'rgba(56, 189, 248, 0.28)' : 'rgba(15, 23, 42, 0.85)';
    ctx.strokeStyle = this.tonnetzHoverChip ? '#38bdf8' : 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect(chp.x, chp.y, chp.w, chp.h, 13); ctx.fill(); ctx.stroke();
    ctx.font = '600 9.5px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = '#f8fafc'; ctx.textAlign = 'center';
    ctx.fillText(`CHROMA BARS: ${this.tonnetzShowBars ? 'ON' : 'OFF'}`, chp.x + chp.w * 0.5, chp.y + 17);

    // Optional Bottom 12-Semitone Chroma Energy Bar Strip
    if (this.tonnetzShowBars) {
      const bw0 = Math.min(w - 80, 760);
      const bx0 = (w - bw0) * 0.5;
      const by0 = h - 22;
      const colW = bw0 / 12;
      for (let pc = 0; pc < 12; pc++) {
        const en = this.tonnetzNoteSmooth[pc];
        const barH = en * 54;
        const x = bx0 + pc * colW + 4;
        const inChord = pc === chordRoot || pc === thirdPc || pc === fifthPc;
        if (barH >= 1) {
          ctx.fillStyle = pc === chordRoot ? '#fbbf24' : inChord ? '#38bdf8' : 'rgba(148, 163, 184, 0.45)';
          ctx.beginPath(); ctx.roundRect(x, by0 - barH - 14, colW - 8, barH, Math.min(3, barH * 0.5)); ctx.fill();
        }
        ctx.font = '600 9.5px "SF Mono", ui-monospace, monospace';
        ctx.fillStyle = inChord ? (isLight ? '#0f172a' : '#ffffff') : '#94a3b8';
        ctx.textAlign = 'center';
        ctx.fillText(TONNETZ_PC_NAMES[pc], bx0 + pc * colW + colW * 0.5, by0);
      }
    }
  }

  _drawRidge(data) {
    const { ctx, w, h, isLight } = this;
    ctx.clearRect(0, 0, w, h);

    // Subtle atmospheric depth backdrop gradient
    const skyG = ctx.createLinearGradient(0, 0, 0, h);
    if (isLight) {
      skyG.addColorStop(0, '#ebeff5'); skyG.addColorStop(0.5, '#f4f6fa'); skyG.addColorStop(1, '#e8edf4');
    } else {
      skyG.addColorStop(0, '#04060b'); skyG.addColorStop(0.42, '#080c15'); skyG.addColorStop(1, '#040508');
    }
    ctx.fillStyle = skyG;
    ctx.fillRect(0, 0, w, h);

    // Subtle reactive horizon aura behind distant ridge peaks
    const rAc = this.accentColor;
    const auraG = ctx.createRadialGradient(w * 0.5, h * 0.24, 12, w * 0.5, h * 0.26, Math.max(w, h) * 0.44);
    const auraAlpha = (isLight ? 0.08 : 0.14) + data.bass * 0.16;
    auraG.addColorStop(0, rAc ? rAc.rgba45 : (isLight ? `rgba(14, 116, 144, ${auraAlpha.toFixed(2)})` : `rgba(56, 189, 248, ${auraAlpha.toFixed(2)})`));
    auraG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = auraG;
    ctx.fillRect(0, 0, w, h);

    // Continuous sub-frame Z-advection at 30 ridges/sec (butter-smooth at 60, 144, and 240 FPS!)
    const cols = this.ridgeCols;
    const sFloat = data.specSmooth;
    const f = data.freqMain;
    const bLut = this.ridgeBinLut, wLut = this.ridgeWinLut;
    const inv255 = 1 / 255;

    this.ridgePhase += this._dt * 30;
    if (this.ridgeLen === 0 || this.ridgePhase >= 1) {
      const steps = this.ridgeLen === 0 ? 1 : Math.min(4, this.ridgePhase | 0);
      this.ridgePhase -= this.ridgeLen === 0 ? 0 : (this.ridgePhase | 0);
      for (let s = 0; s < steps; s++) {
        this.ridgeHead = (this.ridgeHead - 1 + this.maxRidgeRows) % this.maxRidgeRows;
        const row = this.ridgePool[this.ridgeHead];
        for (let i = 0; i < cols; i++) {
          const mag = sFloat ? this._sampleFloat(sFloat, bLut[i]) : f[bLut[i] | 0] * inv255;
          row[i] = mag * wLut[i];
        }
        if (this.ridgeLen < this.maxRidgeRows) this.ridgeLen++;
      }
    } else {
      const front = this.ridgePool[this.ridgeHead];
      for (let i = 0; i < cols; i++) {
        const mag = sFloat ? this._sampleFloat(sFloat, bLut[i]) : f[bLut[i] | 0] * inv255;
        front[i] = mag * wLut[i];
      }
    }

    const strokeLut = isLight ? RIDGE_STROKE_LIGHT : RIDGE_STROKE_DARK;
    const topY = h * 0.21, botY = h * 0.87;
    const invColsM1 = 1 / (cols - 1);

    for (let r = this.ridgeLen - 1; r >= 0; r--) {
      const row = this.ridgePool[(this.ridgeHead + r) % this.maxRidgeRows];
      const zOff = r === 0 ? 0 : (r - 1 + this.ridgePhase);
      const depth = Math.max(0, 1 - zOff / this.maxRidgeRows);
      const persp = Math.pow(depth, 1.42);
      const yBase = topY + persp * (botY - topY);
      const rowWidth = w * (0.44 + persp * 0.50);
      const xStart = (w - rowWidth) * 0.5;
      const stepX = rowWidth * invColsM1;
      const amp = 26 + persp * 124;

      // Smooth quadratic spline ridge path (eliminates jagged straight-segment corners)
      ctx.beginPath();
      ctx.moveTo(xStart, yBase);
      ctx.lineTo(xStart, yBase - row[0] * amp);
      for (let i = 1; i < cols - 1; i++) {
        const cx = xStart + i * stepX;
        const cy = yBase - row[i] * amp;
        const nx = xStart + (i + 1) * stepX;
        const ny = yBase - row[i + 1] * amp;
        ctx.quadraticCurveTo(cx, cy, (cx + nx) * 0.5, (cy + ny) * 0.5);
      }
      ctx.lineTo(xStart + rowWidth, yBase - row[cols - 1] * amp);
      ctx.lineTo(xStart + rowWidth, yBase + 40);
      ctx.lineTo(xStart, yBase + 40);
      ctx.closePath();

      // Atmospheric depth-graded occlusion fill
      const fillG = ctx.createLinearGradient(0, yBase - amp * 0.85, 0, yBase + 22);
      if (isLight) {
        fillG.addColorStop(0, `rgba(226, 232, 240, ${(0.88 + persp * 0.12).toFixed(2)})`);
        fillG.addColorStop(1, '#eef1f6');
      } else {
        const lum = Math.round(7 + persp * 10);
        fillG.addColorStop(0, `rgb(${lum + 4}, ${lum + 10}, ${lum + 22})`);
        fillG.addColorStop(1, '#04060a');
      }
      ctx.fillStyle = fillG;
      ctx.fill();

      // Smooth crest spline stroke
      ctx.beginPath();
      ctx.moveTo(xStart, yBase - row[0] * amp);
      for (let i = 1; i < cols - 1; i++) {
        const cx = xStart + i * stepX;
        const cy = yBase - row[i] * amp;
        const nx = xStart + (i + 1) * stepX;
        const ny = yBase - row[i + 1] * amp;
        ctx.quadraticCurveTo(cx, cy, (cx + nx) * 0.5, (cy + ny) * 0.5);
      }
      ctx.lineTo(xStart + rowWidth, yBase - row[cols - 1] * amp);

      // Luminous bloom pass on the active front ridge crest
      if (r === 0 && !isLight) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = rAc ? rAc.rgba45 : 'rgba(56, 189, 248, 0.36)';
        ctx.lineWidth = 6.5;
        ctx.stroke();
        ctx.restore();
      }
      ctx.strokeStyle = r === 0
        ? (rAc ? rAc.core : (isLight ? '#0f172a' : '#bae6fd'))
        : (rAc ? (persp > 0.52 ? rAc.rgba45 : rAc.rgba24) : strokeLut[Math.min(63, (persp * 63) | 0)]);
      ctx.lineWidth = r === 0 ? 2.1 : 0.95 + persp * 0.65;
      ctx.stroke();
    }

    // Precision front-edge logarithmic frequency ruler along the active ridge base
    const frontW = w * 0.94;
    const fx0 = (w - frontW) * 0.5;
    ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.48)' : 'rgba(148, 163, 184, 0.55)';
    ctx.textAlign = 'center';
    const freqs = [[0.06, '32 Hz'], [0.22, '125 Hz'], [0.40, '500 Hz'], [0.58, '2 kHz'], [0.76, '8 kHz'], [0.93, '16 kHz']];
    for (const [u, lbl] of freqs) {
      ctx.fillText(lbl, fx0 + frontW * u, botY + 20);
    }
  }

  _drawHalo(data) {
    const { ctx, w, h, isLight } = this;
    ctx.clearRect(0, 0, w, h);

    this.haloAngle += (0.12 + data.bass * 0.54) * this._dt;
    const cx = w * 0.5, cy = h * 0.5;
    const minDim = Math.min(w, h);
    const baseR = minDim * (0.21 + data.bass * 0.055);
    const f = data.freqMain, sFloat = data.specSmooth, spokes = 96;
    const uCos = this.haloUnitCos, uSin = this.haloUnitSin;
    const bOuter = this.haloBinOuter, bInner = this.haloBinInner;
    const inv255 = 1 / 255;

    // Cached radial glow (quantized to 16 energy steps -> 0 per-frame gradient allocations on steady levels)
    const hAc = this.accentColor;
    const hAcHex = hAc ? hAc.hex : '';
    const bassQ = Math.min(15, (data.bass * 15) | 0);
    const glowKey = `${w}x${h}:${isLight}:${bassQ}:${hAcHex}`;
    if (this._haloGlowKey !== glowKey) {
      this._haloGlowKey = glowKey;
      const bN = bassQ / 15;
      const glowR = minDim * (0.21 + bN * 0.055);
      const glow = ctx.createRadialGradient(cx, cy, glowR * 0.15, cx, cy, glowR * 2.1);
      if (hAc) {
        glow.addColorStop(0, `rgba(${hAc.r},${hAc.g},${hAc.b},${(0.10 + bN * 0.22).toFixed(2)})`);
        glow.addColorStop(0.55, `rgba(${hAc.r},${hAc.g},${hAc.b},${(0.04 + bN * 0.10).toFixed(2)})`);
      } else {
        glow.addColorStop(0, isLight ? `rgba(217,119,6,${(0.08 + bN * 0.18).toFixed(2)})` : `rgba(255,159,10,${(0.08 + bN * 0.22).toFixed(2)})`);
        glow.addColorStop(0.55, isLight ? `rgba(18,108,212,${(0.04 + bN * 0.10).toFixed(2)})` : `rgba(100,210,255,${(0.05 + bN * 0.12).toFixed(2)})`);
      }
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      this._haloGlow = glow;
    }
    ctx.fillStyle = this._haloGlow;
    ctx.fillRect(0, 0, w, h);

    const ca1 = Math.cos(this.haloAngle), sa1 = Math.sin(this.haloAngle);
    const rGain = minDim * 0.22;
    ctx.beginPath();
    for (let i = 0; i <= spokes; i++) {
      const idx = i === spokes ? 0 : i;
      const c = uCos[idx] * ca1 - uSin[idx] * sa1;
      const s = uSin[idx] * ca1 + uCos[idx] * sa1;
      const mag = sFloat ? this._sampleFloat(sFloat, bOuter[idx]) : f[bOuter[idx] | 0] * inv255;
      const r = baseR + mag * rGain;
      const x = cx + c * r, y = cy + s * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();

    const rFixed = minDim * 0.24;
    const ringKey = `${w}x${h}:${isLight}:${hAcHex}`;
    if (this._haloRingKey !== ringKey) {
      this._haloRingKey = ringKey;
      const ringGrad = ctx.createLinearGradient(cx - rFixed * 1.5, cy - rFixed, cx + rFixed * 1.5, cy + rFixed);
      if (hAc) {
        ringGrad.addColorStop(0, hAc.dark);
        ringGrad.addColorStop(0.5, hAc.hex);
        ringGrad.addColorStop(1, hAc.core);
      } else {
        ringGrad.addColorStop(0, isLight ? '#0284c7' : '#38bdf8');
        ringGrad.addColorStop(0.5, isLight ? '#d97706' : '#ffd166');
        ringGrad.addColorStop(1, isLight ? '#ea580c' : '#ff7b3b');
      }
      this._haloRingGrad = ringGrad;
    }
    ctx.strokeStyle = this._haloRingGrad; ctx.lineWidth = 2.2; ctx.stroke();

    // Batch 96 inner spokes into 3 intensity buckets (3 strokes instead of 96 strokes + 96 string allocs!)
    const ca2 = Math.cos(-this.haloAngle * 0.5), sa2 = Math.sin(-this.haloAngle * 0.5);
    const r0 = baseR * 0.94;
    ctx.lineWidth = 1.4;
    const bucketStyles = isLight
      ? ['rgba(15, 23, 42, 0.24)', 'rgba(15, 23, 42, 0.52)', 'rgba(15, 23, 42, 0.82)']
      : ['rgba(245, 247, 252, 0.22)', 'rgba(245, 247, 252, 0.54)', 'rgba(245, 247, 252, 0.88)'];
    for (let b = 0; b < 3; b++) {
      ctx.beginPath();
      let hasAny = false;
      for (let i = 0; i < spokes; i++) {
        const val = sFloat ? this._sampleFloat(sFloat, bInner[i]) : f[bInner[i] | 0] * inv255;
        const bIdx = val > 0.58 ? 2 : val > 0.24 ? 1 : 0;
        if (bIdx !== b) continue;
        hasAny = true;
        const c = uCos[i] * ca2 - uSin[i] * sa2;
        const s = uSin[i] * ca2 + uCos[i] * sa2;
        const r1 = baseR * (0.94 - val * 0.34);
        ctx.moveTo(cx + c * r0, cy + s * r0);
        ctx.lineTo(cx + c * r1, cy + s * r1);
      }
      if (hasAny) {
        ctx.strokeStyle = bucketStyles[b];
        ctx.stroke();
      }
    }
  }

  /* ========================================================================
     NEW 1: Harmonic Pitch Spiral (7-Octave Constant-Q Chromatic Archimedes Helix)
     ======================================================================== */
  _drawSpiral(data) {
    const { ctx, w, h, dpr, isLight } = this;
    const cx = w * 0.5, cy = h * 0.5;
    const maxR = Math.min(w, h) * 0.41;
    const f = data.freqMain, sFloat = data.specSmooth;
    const sr = data.sampleRate || 48000;
    const binHz = (sr * 0.5) / f.length;
    const inv255 = 1 / 255;

    const staticKey = `spiral:${w}x${h}:${dpr}:${isLight}`;
    if (this._staticKey !== staticKey) {
      this._staticKey = staticKey;
      const sctx = this._ensureStaticCanvas();
      sctx.clearRect(0, 0, w, h);

      // 12 Chromatic Radial Spokes (Octaves align radially along each note spoke)
      sctx.strokeStyle = isLight ? 'rgba(15,23,42,0.085)' : 'rgba(255,255,255,0.075)';
      sctx.lineWidth = 1;
      sctx.beginPath();
      for (let n = 0; n < 12; n++) {
        const a = (n / 12) * Math.PI * 2 - Math.PI * 0.5;
        const ca = Math.cos(a), sa = Math.sin(a);
        sctx.moveTo(cx + ca * (maxR * 0.16), cy + sa * (maxR * 0.16));
        sctx.lineTo(cx + ca * (maxR * 1.02), cy + sa * (maxR * 1.02));
      }
      sctx.stroke();

      sctx.font = '700 11px "SF Mono", ui-monospace, monospace';
      sctx.textAlign = 'center';
      sctx.textBaseline = 'middle';
      for (let n = 0; n < 12; n++) {
        const a = (n / 12) * Math.PI * 2 - Math.PI * 0.5;
        sctx.fillStyle = isLight ? 'rgba(15,23,42,0.58)' : 'rgba(226,232,240,0.58)';
        sctx.fillText(CHROMA_NAMES[n], cx + Math.cos(a) * (maxR * 1.11), cy + Math.sin(a) * (maxR * 1.11));
      }

      // Guide Archimedes spiral backbone
      sctx.strokeStyle = isLight ? 'rgba(15,23,42,0.11)' : 'rgba(255,255,255,0.09)';
      sctx.lineWidth = 1;
      sctx.beginPath();
      for (let i = 0; i < SPIRAL_PTS; i++) {
        const r = SPIRAL_R_NORM[i] * maxR;
        const x = cx + SPIRAL_COS[i] * r;
        const y = cy + SPIRAL_SIN[i] * r;
        if (i === 0) sctx.moveTo(x, y); else sctx.lineTo(x, y);
      }
      sctx.stroke();
    }

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.staticCanvas, 0, 0, w, h);

    // Translucent Harmonic Ribbon Fill between guide spiral and live Constant-Q envelope
    const stepR = maxR * 0.115;
    ctx.beginPath();
    for (let i = 0; i < SPIRAL_PTS; i++) {
      const eb = SPIRAL_HZ[i] / binHz;
      const mag = sFloat ? this._sampleFloat(sFloat, eb) : f[Math.min(f.length - 1, eb | 0)] * inv255;
      const r = SPIRAL_R_NORM[i] * maxR + mag * stepR;
      const x = cx + SPIRAL_COS[i] * r;
      const y = cy + SPIRAL_SIN[i] * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    for (let i = SPIRAL_PTS - 1; i >= 0; i--) {
      const r = SPIRAL_R_NORM[i] * maxR;
      ctx.lineTo(cx + SPIRAL_COS[i] * r, cy + SPIRAL_SIN[i] * r);
    }
    ctx.closePath();
    ctx.fillStyle = isLight ? 'rgba(2, 132, 199, 0.16)' : 'rgba(56, 189, 248, 0.18)';
    ctx.fill();

    // Crisp Constant-Q Harmonic Energy Ribbon Stroke
    ctx.beginPath();
    for (let i = 0; i < SPIRAL_PTS; i++) {
      const eb = SPIRAL_HZ[i] / binHz;
      const mag = sFloat ? this._sampleFloat(sFloat, eb) : f[Math.min(f.length - 1, eb | 0)] * inv255;
      const r = SPIRAL_R_NORM[i] * maxR + mag * stepR;
      const x = cx + SPIRAL_COS[i] * r;
      const y = cy + SPIRAL_SIN[i] * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = isLight ? '#0284c7' : '#38bdf8';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Highlight strong harmonic nodes (fundamental + aligned radial overtones!)
    for (let i = 2; i < SPIRAL_PTS - 2; i++) {
      const eb = SPIRAL_HZ[i] / binHz;
      const mag = sFloat ? this._sampleFloat(sFloat, eb) : f[Math.min(f.length - 1, eb | 0)] * inv255;
      if (mag < 0.36) continue;
      const r = SPIRAL_R_NORM[i] * maxR + mag * stepR;
      const x = cx + SPIRAL_COS[i] * r;
      const y = cy + SPIRAL_SIN[i] * r;
      ctx.fillStyle = mag > 0.64 ? '#ffd166' : 'rgba(56, 242, 214, 0.78)';
      ctx.beginPath();
      ctx.arc(x, y, 1.8 + mag * 3.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Center pitch & harmonic lock hub
    ctx.fillStyle = isLight ? 'rgba(248,250,252,0.92)' : 'rgba(7,9,13,0.86)';
    ctx.strokeStyle = isLight ? 'rgba(15,23,42,0.12)' : 'rgba(56,189,248,0.28)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(36, maxR * 0.145), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isLight ? '#0f172a' : '#f8fafc';
    ctx.font = '700 20px -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif';
    ctx.fillText(data.pitch.label || '—', cx, cy - 6);
    ctx.fillStyle = isLight ? 'rgba(15,23,42,0.58)' : 'rgba(148,163,184,0.82)';
    ctx.font = '600 9px "SF Mono", ui-monospace, monospace';
    ctx.fillText(data.pitch.freq > 0 ? `${data.pitch.freq.toFixed(1)} Hz` : '7-OCT HELIX', cx, cy + 12);
    ctx.textBaseline = 'alphabetic';
  }

  /* ========================================================================
     NEW 2: Polar Stereo Field (180° Azimuth Panning Goniometer + Out-of-Phase Arc)
     ======================================================================== */
  _drawPolar(data) {
    const { ctx, w, h, dpr, isLight } = this;
    const cx = w * 0.5;
    const cy = h * 0.68;
    const rad = Math.min(w * 0.42, h * 0.56);

    const staticKey = `polar:${w}x${h}:${dpr}:${isLight}`;
    if (this._staticKey !== staticKey) {
      this._staticKey = staticKey;
      const sctx = this._ensureStaticCanvas();
      sctx.clearRect(0, 0, w, h);

      const gridCol = isLight ? 'rgba(15,23,42,0.09)' : 'rgba(255,255,255,0.085)';
      sctx.strokeStyle = gridCol;
      sctx.lineWidth = 1;
      for (const [frac, dbLbl] of [[0.25, '-36'], [0.5, '-24'], [0.75, '-12'], [1.0, '0 dB']]) {
        sctx.beginPath();
        sctx.arc(cx, cy, rad * frac, Math.PI, Math.PI * 2);
        sctx.stroke();
        sctx.font = '600 8.5px "SF Mono", ui-monospace, monospace';
        sctx.fillStyle = isLight ? 'rgba(15,23,42,0.38)' : 'rgba(148,163,184,0.42)';
        sctx.textAlign = 'left';
        sctx.fillText(dbLbl, cx + 5, cy - rad * frac + 11);
      }
      // Lower out-of-phase reference arc
      sctx.strokeStyle = isLight ? 'rgba(220,38,38,0.18)' : 'rgba(255,69,58,0.20)';
      sctx.beginPath();
      sctx.arc(cx, cy, rad * 0.34, 0, Math.PI);
      sctx.stroke();

      // Azimuth pan rays (-90° L, -45° L-Mid, 0° Center, +45° R-Mid, +90° R)
      const rays = [
        [-90, '90° L'], [-60, '60°'], [-45, '45° L'], [-30, '30°'],
        [0, '0° MONO'], [30, '30°'], [45, '45° R'], [60, '60°'], [90, '90° R'],
      ];
      sctx.font = '600 10px "SF Mono", ui-monospace, monospace';
      sctx.textAlign = 'center';
      sctx.fillStyle = isLight ? 'rgba(15,23,42,0.48)' : 'rgba(226,232,240,0.46)';
      sctx.strokeStyle = gridCol;
      sctx.beginPath();
      for (const [deg, lbl] of rays) {
        const a = -Math.PI * 0.5 + (deg * Math.PI) / 180;
        const ca = Math.cos(a), sa = Math.sin(a);
        sctx.moveTo(cx, cy);
        sctx.lineTo(cx + ca * rad, cy + sa * rad);
        sctx.fillText(lbl, cx + ca * (rad + 20), cy + sa * (rad + 20));
      }
      sctx.stroke();
    }

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.staticCanvas, 0, 0, w, h);

    // Accumulate stereo samples into 64 azimuth sectors (-90° .. +90°) on a 48 dB logarithmic radial scale
    const bins = this.polarBins;
    const pkTmp = this.polarScratchPk, sqTmp = this.polarScratchSq, cntTmp = this.polarScratchCnt;
    pkTmp.fill(0); sqTmp.fill(0); cntTmp.fill(0);

    const tL = data.timeL, tR = data.timeR;
    let antiPhaseSum = 0;
    const invPi = 1 / Math.PI;
    const inv48 = 1 / 48;
    const polarActive = (data.rmsLin || 0) > 0.00025;
    if (polarActive) {
      for (let i = 0; i < tL.length; i++) {
        const l = tL[i], r = tR[i];
        const e2 = l * l + r * r;
        if (e2 < 1e-8) continue;
        const linAmp = Math.sqrt(e2) * 0.7071;
        const amp = Math.max(0, Math.min(1, (20 * Math.log10(linAmp + 1e-6) + 48) * inv48));
        const mid = Math.abs(l + r);
        const side = r - l;
        // Pan angle in [-PI/2 .. +PI/2] where -PI/2 is hard Left, 0 is Center, +PI/2 is hard Right
        const pan = Math.atan2(side, mid + 1e-6);
        const u = Math.max(0, Math.min(0.999, pan * invPi + 0.5));
        const b = (u * bins) | 0;
        if (amp > pkTmp[b]) pkTmp[b] = amp;
        sqTmp[b] += e2 * 0.5;
        cntTmp[b]++;
        if (l * r < 0) antiPhaseSum += Math.min(1, Math.abs(l - r) * 0.5);
      }
    }

    const attA = 1 - Math.exp(-this._dt * 32);
    const relA = 1 - Math.exp(-this._dt * 22);
    for (let b = 0; b < bins; b++) {
      let instRms = 0;
      if (cntTmp[b] > 0) {
        const rmsLin = Math.sqrt(sqTmp[b] / cntTmp[b]);
        instRms = Math.max(0, Math.min(1, (20 * Math.log10(rmsLin + 1e-6) + 48) * inv48));
      }
      // Subtle 3-tap angular smoothing across adjacent sectors so coherent stereo sources form sleek lobes
      const prevPk = pkTmp[b > 0 ? b - 1 : b];
      const nextPk = pkTmp[b < bins - 1 ? b + 1 : b];
      const instPk = Math.max(pkTmp[b], (prevPk + nextPk) * 0.46);
      let rVal = this.polarRms[b] + (instRms - this.polarRms[b]) * (instRms > this.polarRms[b] ? attA : relA);
      if (rVal < 0.002) rVal = 0;
      this.polarRms[b] = rVal;
      let pVal = polarActive
        ? (instPk >= this.polarPeak[b] ? instPk : Math.max(rVal, this.polarPeak[b] - 0.85 * this._dt))
        : Math.max(rVal, this.polarPeak[b] * (1 - relA));
      if (pVal < 0.002) pVal = 0;
      this.polarPeak[b] = pVal;
    }
    const instAnti = Math.min(1, (antiPhaseSum / Math.max(1, tL.length)) * 3.2);
    let op = this.polarOutPhase + (instAnti - this.polarOutPhase) * (1 - Math.exp(-this._dt * 18));
    if (op < 0.004) op = 0;
    this.polarOutPhase = op;

    // Plot Peak Azimuth Envelope
    const pAc = this.accentColor;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let b = 0; b < bins; b++) {
      const a = Math.PI + ((b + 0.5) / bins) * Math.PI;
      const r = this.polarPeak[b] * rad;
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fillStyle = pAc ? pAc.rgba18 : (isLight ? 'rgba(2, 132, 199, 0.16)' : 'rgba(56, 189, 248, 0.18)');
    ctx.fill();
    ctx.strokeStyle = pAc ? pAc.hex : (isLight ? '#0284c7' : '#38bdf8');
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Plot RMS Stereo Energy Core Lobe
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let b = 0; b < bins; b++) {
      const a = Math.PI + ((b + 0.5) / bins) * Math.PI;
      const r = this.polarRms[b] * rad;
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fillStyle = pAc ? pAc.rgba34 : (isLight ? 'rgba(16, 185, 129, 0.30)' : 'rgba(52, 211, 153, 0.32)');
    ctx.fill();
    ctx.strokeStyle = pAc ? pAc.core : (isLight ? '#059669' : '#34d399');
    ctx.lineWidth = 2.1;
    ctx.stroke();

    // Lower Out-of-Phase Warning Sector
    if (this.polarOutPhase > 0.02) {
      const opR = this.polarOutPhase * rad * 0.34;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, opR, Math.PI * 0.2, Math.PI * 0.8);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 69, 58, 0.28)';
      ctx.fill();
      ctx.strokeStyle = '#ff453a';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    const widthPct = Math.round(Math.max(0, Math.min(200, (1 - data.corr) * 100)));
    ctx.font = '600 11px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = isLight ? '#0f172a' : '#e2e8f0';
    ctx.textAlign = 'center';
    ctx.fillText(`STEREO WIDTH ${widthPct}%   ·   CORRELATION ${(data.corr >= 0 ? '+' : '') + data.corr.toFixed(2)}   ·   OUT-OF-PHASE ${Math.round(this.polarOutPhase * 100)}%`, cx, cy + rad * 0.34 + 28);
  }

  /* ========================================================================
     NEW 3: Tonal Balance Target (4 Macro Mastering Crest Corridors + Curve)
     ======================================================================== */
  _drawTonal(data) {
    const { ctx, w, h, dpr, isLight } = this;
    const padX = Math.max(36, w * 0.06), padT = 44, padB = 46;
    const plotW = w - padX * 2, plotH = Math.max(120, h - padT - padB);
    const plotBot = padT + plotH;
    const spanLog = PROQ_MAX_LOG - PROQ_MIN_LOG;
    const sr = data.sampleRate || 48000;
    const f = data.freqMain, sFloat = data.specSmooth;
    const binHz = (sr * 0.5) / f.length;

    const corridors = [
      { name: 'LOW · SUB & BASS', range: '24 – 250 Hz', f0: 24, f1: 250, lo: 0.44, hi: 0.72 },
      { name: 'LOW-MID · BODY',   range: '250 – 2k Hz', f0: 250, f1: 2000, lo: 0.40, hi: 0.66 },
      { name: 'HIGH-MID · PRESENCE', range: '2k – 8k Hz', f0: 2000, f1: 8000, lo: 0.36, hi: 0.62 },
      { name: 'AIR · BRILLIANCE', range: '8k – 20k Hz', f0: 8000, f1: 20000, lo: 0.26, hi: 0.54 },
    ];

    const staticKey = `tonal:${w}x${h}:${dpr}:${isLight}:${sr}:${f.length}`;
    if (this._staticKey !== staticKey) {
      this._staticKey = staticKey;
      const sctx = this._ensureStaticCanvas();
      sctx.clearRect(0, 0, w, h);

      for (let i = 0; i < PROQ_PTS; i++) {
        this.proqX[i] = padX + (i / (PROQ_PTS - 1)) * plotW;
        this.proqExactBin[i] = Math.min(f.length - 1, Math.max(1, this.proqHz[i] / binHz));
      }

      for (let c = 0; c < 4; c++) {
        const cor = corridors[c];
        const x0 = padX + ((Math.log10(cor.f0) - PROQ_MIN_LOG) / spanLog) * plotW;
        const x1 = padX + ((Math.log10(cor.f1) - PROQ_MIN_LOG) / spanLog) * plotW;
        const cw = x1 - x0 - 6;
        const yHi = plotBot - cor.hi * plotH;
        const yLo = plotBot - cor.lo * plotH;

        sctx.fillStyle = isLight ? 'rgba(15,23,42,0.035)' : 'rgba(255,255,255,0.025)';
        sctx.fillRect(x0 + 3, padT, cw, plotH);

        // Target Mastering Sweet-Spot Corridor Window
        sctx.fillStyle = isLight ? 'rgba(16, 185, 129, 0.14)' : 'rgba(52, 211, 153, 0.13)';
        sctx.strokeStyle = isLight ? 'rgba(16, 185, 129, 0.45)' : 'rgba(52, 211, 153, 0.42)';
        sctx.lineWidth = 1.2;
        sctx.beginPath();
        sctx.roundRect(x0 + 6, yHi, Math.max(10, cw - 6), yLo - yHi, 6);
        sctx.fill();
        sctx.stroke();

        sctx.font = '700 9.5px "SF Mono", ui-monospace, monospace';
        sctx.fillStyle = isLight ? 'rgba(15,23,42,0.68)' : 'rgba(226,232,240,0.72)';
        sctx.textAlign = 'center';
        sctx.fillText(cor.name, x0 + 3 + cw * 0.5, padT - 18);
        sctx.font = '500 8.5px "SF Mono", ui-monospace, monospace';
        sctx.fillStyle = isLight ? 'rgba(15,23,42,0.44)' : 'rgba(148,163,184,0.65)';
        sctx.fillText(cor.range, x0 + 3 + cw * 0.5, padT - 6);
      }
    }

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.staticCanvas, 0, 0, w, h);

    const attA = 1 - Math.exp(-this._dt * 10);
    const relA = 1 - Math.exp(-this._dt * 20);
    const inv255 = 1 / 255;
    for (let c = 0; c < 4; c++) {
      const cor = corridors[c];
      const b0 = Math.max(1, Math.floor(cor.f0 / binHz));
      const b1 = Math.min(f.length - 1, Math.ceil(cor.f1 / binHz));
      let sum = 0, cnt = 0;
      for (let b = b0; b <= b1; b++) {
        sum += sFloat ? sFloat[b] : f[b] * inv255;
        cnt++;
      }
      const avg = cnt > 0 ? sum / cnt : 0;
      const prev = this.tonalBands[c];
      let val = prev + (avg - prev) * (avg > prev ? attA : relA);
      if (val < 0.002) val = 0;
      this.tonalBands[c] = val;

      const x0 = padX + ((Math.log10(cor.f0) - PROQ_MIN_LOG) / spanLog) * plotW;
      const x1 = padX + ((Math.log10(cor.f1) - PROQ_MIN_LOG) / spanLog) * plotW;
      const cw = x1 - x0 - 18;
      const cy = plotBot - val * plotH;
      const silent = val < 0.004;
      const inZone = val >= cor.lo && val <= cor.hi;
      const col = silent ? '#64748b' : (inZone ? '#34d399' : (val > cor.hi ? '#ff9f43' : '#38bdf8'));

      ctx.fillStyle = col;
      ctx.fillRect(x0 + 9, cy - 2, Math.max(8, cw), 4);
      ctx.font = '600 9.5px "SF Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      if (silent) {
        ctx.fillText('SILENT', x0 + 9 + cw * 0.5, plotBot + 22);
      } else {
        const deltaDb = ((val - (cor.lo + cor.hi) * 0.5) * 48).toFixed(1);
        ctx.fillText(`${inZone ? 'BALANCED' : (val > cor.hi ? 'HOT' : 'LOW')} (${deltaDb > 0 ? '+' : ''}${deltaDb} dB)`, x0 + 9 + cw * 0.5, plotBot + 22);
      }
    }

    // Fine 256-pt Tonal Spectrum Curve Overlay
    ctx.beginPath();
    for (let i = 0; i < PROQ_PTS; i++) {
      const v = sFloat ? this._sampleFloat(sFloat, this.proqExactBin[i]) : f[this.proqExactBin[i] | 0] * inv255;
      const y = plotBot - Math.min(1, v) * plotH;
      if (i === 0) ctx.moveTo(this.proqX[i], y); else ctx.lineTo(this.proqX[i], y);
    }
    ctx.strokeStyle = isLight ? '#0f172a' : 'rgba(248, 250, 252, 0.88)';
    ctx.lineWidth = 1.7;
    ctx.stroke();
  }

  /* ========================================================================
     NEW 4: Broadcast Loudness Radar (360° Clarity-M Short-Term LUFS History)
     ======================================================================== */
  _drawRadar(data) {
    const { ctx, w, h, dpr, isLight } = this;
    const targets = [
      { label: 'SPOTIFY', lufs: -14, col: '#34d399' },
      { label: 'APPLE', lufs: -16, col: '#38bdf8' },
      { label: 'CLUB', lufs: -8, col: '#ff9f43' },
      { label: 'EBU R128', lufs: -23, col: '#a78bfa' },
    ];
    const tgt = targets[this.radarTargetIdx % targets.length];
    const cx = w * 0.5, cy = h * 0.49;
    const outerR = Math.min(w, h) * 0.35;
    const innerR = outerR * 0.16;

    const staticKey = `radar:${w}x${h}:${dpr}:${isLight}:${this.radarTargetIdx}`;
    if (this._staticKey !== staticKey) {
      this._staticKey = staticKey;
      const sctx = this._ensureStaticCanvas();
      sctx.clearRect(0, 0, w, h);

      const gridCol = isLight ? 'rgba(15,23,42,0.10)' : 'rgba(255,255,255,0.09)';
      sctx.strokeStyle = gridCol;
      sctx.lineWidth = 1;
      for (const [frac, lbl] of [[0.33, '-36'], [0.58, '-24'], [0.80, '-14 LUFS'], [0.94, '-9']]) {
        sctx.beginPath();
        sctx.arc(cx, cy, innerR + (outerR - innerR) * frac, 0, Math.PI * 2);
        sctx.stroke();
        sctx.font = '600 8.5px "SF Mono", ui-monospace, monospace';
        sctx.fillStyle = isLight ? 'rgba(15,23,42,0.45)' : 'rgba(226,232,240,0.45)';
        sctx.textAlign = 'left';
        sctx.fillText(lbl, cx + 6, cy - (innerR + (outerR - innerR) * frac) + 10);
      }
      // Dashed Reference Ring at Selected Loudness Target
      const tgtNorm = Math.max(0.08, Math.min(0.98, (tgt.lufs + 52) / 48));
      const tgtR = innerR + (outerR - innerR) * tgtNorm;
      sctx.strokeStyle = tgt.col;
      sctx.lineWidth = 1.3;
      sctx.setLineDash([4, 4]);
      sctx.beginPath();
      sctx.arc(cx, cy, tgtR, 0, Math.PI * 2);
      sctx.stroke();
      sctx.setLineDash([]);

      // Outer Momentary Ring Track
      sctx.strokeStyle = isLight ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.12)';
      sctx.lineWidth = 6;
      sctx.beginPath();
      sctx.arc(cx, cy, outerR + 14, 0, Math.PI * 2);
      sctx.stroke();
    }

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.staticCanvas, 0, 0, w, h);

    // Advance 12-second radar sweep continuously using dt (10 sectors/sec across 120 sectors)
    const prevIdx = this.radarCursor | 0;
    this.radarCursor = (this.radarCursor + this._dt * 10) % this.radarSectors;
    const curIdx = this.radarCursor | 0;
    const curLufs = data.lufsS > -90 ? data.lufsS : data.lufs;
    this.radarLufs[curIdx] = curLufs;
    if (curIdx !== prevIdx) {
      let s = (prevIdx + 1) % this.radarSectors;
      while (s !== (curIdx + 1) % this.radarSectors) {
        this.radarLufs[s] = curLufs;
        s = (s + 1) % this.radarSectors;
      }
    }

    const stepAng = (Math.PI * 2) / this.radarSectors;
    for (let i = 0; i < this.radarSectors; i++) {
      const lufs = this.radarLufs[i];
      if (lufs <= -58) continue;
      const u = Math.max(0.04, Math.min(1, (lufs + 52) / 48));
      const rEnd = innerR + u * (outerR - innerR);
      const a0 = (i / this.radarSectors) * Math.PI * 2 - Math.PI * 0.5;
      const age = ((curIdx - i + this.radarSectors) % this.radarSectors) / this.radarSectors;
      const col = lufs > -9 ? '#ff5238' : lufs > -14 ? '#ffd166' : lufs > -24 ? '#34d399' : '#0ea5e9';

      ctx.globalAlpha = Math.max(0.18, 1 - age * 0.78);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(cx, cy, rEnd, a0, a0 + stepAng * 0.88);
      ctx.arc(cx, cy, innerR, a0 + stepAng * 0.88, a0, true);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Rotating sweep arm
    const sweepA = (this.radarCursor / this.radarSectors) * Math.PI * 2 - Math.PI * 0.5;
    ctx.strokeStyle = isLight ? '#0f172a' : '#f8fafc';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(sweepA) * (outerR + 4), cy + Math.sin(sweepA) * (outerR + 4));
    ctx.stroke();

    // Outer Momentary Loudness Arc
    const momLufs = data.lufsM > -90 ? data.lufsM : data.lufs;
    const momNorm = Math.max(0, Math.min(1, (momLufs + 52) / 48));
    if (momNorm > 0.02) {
      ctx.strokeStyle = momLufs > -9 ? '#ff5238' : momLufs > -14 ? '#ffd166' : '#38bdf8';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy, outerR + 14, -Math.PI * 0.5, -Math.PI * 0.5 + momNorm * Math.PI * 2);
      ctx.stroke();
      ctx.lineCap = 'butt';
    }

    // Center Live Short-Term LUFS
    ctx.fillStyle = isLight ? '#0f172a' : '#f8fafc';
    ctx.font = '700 15px "SF Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(curLufs > -68 ? `${curLufs.toFixed(1)}` : '-∞', cx, cy + 5);

    // Top-Center Clickable Streaming / Broadcast Target Pill + Delta
    {
      const refLufs = data.lufsI > -68 ? data.lufsI : curLufs;
      const deltaStr = refLufs > -68 ? ` · Δ ${(refLufs - tgt.lufs) > 0 ? '+' : ''}${(refLufs - tgt.lufs).toFixed(1)} LU` : '';
      const pillTxt = `TARGET: ${tgt.label} ${tgt.lufs} LUFS${deltaStr}`;
      ctx.font = '700 9.5px "SF Mono", ui-monospace, monospace';
      const pw = Math.max(176, ctx.measureText(pillTxt).width + 20);
      ctx.fillStyle = isLight ? 'rgba(255,255,255,0.92)' : 'rgba(14,22,34,0.92)';
      ctx.strokeStyle = this.radarHoverTarget ? '#ffffff' : tgt.col;
      ctx.lineWidth = this.radarHoverTarget ? 1.5 : 1.1;
      ctx.beginPath(); ctx.roundRect(cx - pw * 0.5, 22, pw, 22, 999); ctx.fill(); ctx.stroke();
      ctx.fillStyle = tgt.col;
      ctx.textAlign = 'center';
      ctx.fillText(pillTxt, cx, 36.5);
    }

    // PLR / PSR Dynamic Range Verdict (ADPTR Metric AB style)
    const psr = data.psr || 0;
    const plr = data.plr || 0;
    const dynTag = psr <= 0.1 ? 'IDLE' : psr >= 11 ? 'DYNAMIC' : psr >= 7.5 ? 'BALANCED' : psr >= 5.0 ? 'COMPETITIVE' : 'SQUASHED';
    const dynCol = psr <= 0.1 ? (isLight ? '#64748b' : '#94a3b8') : psr >= 11 ? '#34d399' : psr >= 7.5 ? '#38bdf8' : psr >= 5.0 ? '#ffd166' : '#ff5238';

    const padC = 28;
    ctx.font = '700 12px "SF Mono", ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = isLight ? '#0f172a' : '#e2e8f0';
    ctx.fillText(`INTEGRATED  ${data.lufsI > -68 ? data.lufsI.toFixed(1) + ' LUFS' : '—'}`, padC, 38);
    ctx.fillStyle = dynCol;
    ctx.fillText(`PSR ${psr.toFixed(1)} · PLR ${plr.toFixed(1)} LU · ${dynTag}`, padC, 56);
    ctx.fillStyle = isLight ? '#0f172a' : '#e2e8f0';
    ctx.fillText(`LOUDNESS RANGE  ${data.lra.toFixed(1)} LU`, padC, h - 24);

    ctx.textAlign = 'right';
    ctx.fillText(`SHORT-TERM  ${curLufs > -68 ? curLufs.toFixed(1) + ' LUFS' : '—'}`, w - padC, 38);
    ctx.fillStyle = data.truePeak > -1.0 ? '#ff5238' : (isLight ? '#0f172a' : '#34d399');
    ctx.fillText(`TRUE PEAK  ${data.truePeak > -80 ? data.truePeak.toFixed(1) + ' dBTP' : '-∞'}`, w - padC, h - 24);

    // Bottom Center Youlean-Style 60-Second LUFS Scrolling History Strip
    const hist = data.lufsHistory;
    const hLen = data.lufsHistLen | 0;
    if (hist && w >= 620) {
      const stripW = Math.min(270, w - 450);
      const sx0 = cx - stripW * 0.5;
      const sy0 = h - 50;
      const sh = 32;
      ctx.fillStyle = isLight ? 'rgba(15,23,42,0.06)' : 'rgba(255,255,255,0.05)';
      ctx.strokeStyle = isLight ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.10)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(sx0, sy0, stripW, sh, 6); ctx.fill(); ctx.stroke();

      // Target guide inside strip
      const tY = sy0 + sh - Math.max(0.05, Math.min(0.95, (tgt.lufs + 48) / 42)) * sh;
      ctx.strokeStyle = tgt.col;
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(sx0 + 4, tY); ctx.lineTo(sx0 + stripW - 4, tY); ctx.stroke();
      ctx.setLineDash([]);

      if (hLen > 1) {
        const cap = hist.length;
        const head = data.lufsHistHead | 0;
        ctx.beginPath();
        for (let i = 0; i < hLen; i++) {
          const idx = (head - hLen + i + cap) % cap;
          const val = Math.max(-48, Math.min(-4, hist[idx]));
          const hx = sx0 + 4 + (i / (cap - 1)) * (stripW - 8);
          const hy = sy0 + sh - ((val + 48) / 44) * (sh - 4) - 2;
          if (i === 0) ctx.moveTo(hx, hy); else ctx.lineTo(hx, hy);
        }
        ctx.strokeStyle = isLight ? '#0284c7' : '#38bdf8';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.font = '700 8.5px "SF Mono", ui-monospace, monospace';
      ctx.fillStyle = isLight ? 'rgba(15,23,42,0.58)' : 'rgba(148,163,184,0.74)';
      ctx.textAlign = 'center';
      ctx.fillText('60s LUFS HISTORY', cx, sy0 - 5);
    }
  }

  /* ========================================================================
     NEW 5: Chladni Cymatic Plate (3,200 Zero-Alloc Quartz Nodal Sand Grains)
     ======================================================================== */
  _drawChladni(data) {
    const { ctx, w, h, isLight } = this;
    ctx.clearRect(0, 0, w, h);

    const plateSize = Math.min(w - 64, h - 64, 620);
    const half = plateSize * 0.5;
    const cx = w * 0.5, cy = h * 0.5;

    // Brushed Dark Acoustic Resonance Plate + Brass Mounting Studs
    ctx.fillStyle = isLight ? '#181c24' : '#0b0e14';
    ctx.strokeStyle = isLight ? 'rgba(15,23,42,0.35)' : 'rgba(229,196,122,0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cx - half - 8, cy - half - 8, plateSize + 16, plateSize + 16, 12);
    ctx.fill();
    ctx.stroke();

    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      ctx.fillStyle = '#d4af37';
      ctx.beginPath();
      ctx.arc(cx + sx * (half - 6), cy + sy * (half - 6), 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Derive target eigenmodes (n, m) from live dominant pitch / harmonic energy
    let targetN = 3, targetM = 5;
    if (data.pitch.freq > 35) {
      const semi = Math.round(12 * Math.log2(data.pitch.freq / 55));
      targetN = 1 + ((Math.abs(semi) % 6) + 1);
      targetM = targetN + 1 + ((Math.abs(semi * 3) % 5) + 1);
    } else if (data.peakBin.val > 0.18) {
      targetN = 2 + Math.min(6, Math.round(data.bass * 4 + data.mid * 3));
      targetM = targetN + 1 + Math.min(5, Math.round(data.high * 5 + 1));
    }
    const modeRate = 1 - Math.exp(-this._dt * 3.2);
    this.chladniN += (targetN - this.chladniN) * modeRate;
    this.chladniM += (targetM - this.chladniM) * modeRate;

    const nPi = this.chladniN * Math.PI;
    const mPi = this.chladniM * Math.PI;
    const energy = Math.min(1, 0.08 + data.rmsLin * 2.6 + data.bass * 0.4);
    const stepGrad = (0.042 + energy * 0.095) * Math.min(2.2, this._dt * 60);
    const jitterAmp = (0.004 + energy * 0.026) * Math.sqrt(Math.min(2.2, this._dt * 60));

    const gxArr = this.chladniX, gyArr = this.chladniY;
    ctx.fillStyle = '#f5e4c3';
    let rng = ((performance.now() * 1000) | 0) ^ 0x9e3779b9;

    for (let i = 0; i < CHLADNI_COUNT; i++) {
      let x = gxArr[i], y = gyArr[i];
      const cnx = Math.cos(nPi * x), snx = Math.sin(nPi * x);
      const cmy = Math.cos(mPi * y), smy = Math.sin(mPi * y);
      const cmx = Math.cos(mPi * x), smx = Math.sin(mPi * x);
      const cny = Math.cos(nPi * y), sny = Math.sin(nPi * y);

      // Chladni standing wave amplitude V(x,y) = cos(n*pi*x)cos(m*pi*y) - cos(m*pi*x)cos(n*pi*y)
      const V = cnx * cmy - cmx * cny;
      const dVx = -nPi * snx * cmy + mPi * smx * cny;
      const dVy = -mPi * cnx * smy + nPi * cmx * sny;

      // Fast LCG pseudo-random acoustic agitation proportional to local antinode amplitude |V|
      rng = (rng * 1664525 + 1013904223) | 0;
      const jx = ((rng & 0xffff) / 32768 - 1) * jitterAmp * (0.18 + Math.abs(V));
      rng = (rng * 1664525 + 1013904223) | 0;
      const jy = (((rng >>> 16) & 0xffff) / 32768 - 1) * jitterAmp * (0.18 + Math.abs(V));

      // Gradient descent down 0.5 * d(V^2) = V * grad(V) onto nodal lines where V(x,y) = 0
      const invGrad = 1 / (Math.hypot(dVx, dVy) + 0.35);
      x = x - V * dVx * invGrad * stepGrad + jx;
      y = y - V * dVy * invGrad * stepGrad + jy;

      if (x < -0.97) x = -0.97 + ( -0.97 - x ) * 0.5;
      else if (x > 0.97) x = 0.97 - (x - 0.97) * 0.5;
      if (y < -0.97) y = -0.97 + ( -0.97 - y ) * 0.5;
      else if (y > 0.97) y = 0.97 - (y - 0.97) * 0.5;

      gxArr[i] = x;
      gyArr[i] = y;
      ctx.fillRect(cx + x * half, cy + y * half, 1.65, 1.65);
    }

    ctx.font = '600 10px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = isLight ? '#334155' : 'rgba(229,196,122,0.78)';
    ctx.textAlign = 'center';
    ctx.fillText(`CYMATIC NODAL MODES  (n=${this.chladniN.toFixed(1)}, m=${this.chladniM.toFixed(1)})  ·  ${data.pitch.freq > 0 ? data.pitch.label + ' ' + data.pitch.freq.toFixed(1) + ' Hz' : 'CHLADNI RESONATOR'}`, cx, cy + half + 24);
  }

  /* ========================================================================
     NEW 6: Analog CRT Phosphor (Tektronix P31 Persistence RTA + Dual Scope)
     ======================================================================== */
  _drawCrt(data) {
    const { ctx, w, h, dpr } = this;
    const padX = Math.max(28, w * 0.04), padY = 24;
    const scrX = Math.round(padX), scrY = padY;
    const scrW = Math.max(120, Math.round(w - padX * 2));
    const scrH = Math.max(100, Math.round(h - padY * 2));

    // Ensure lazy persistence buffer matches CRT screen dimensions
    const cw = Math.max(1, Math.floor(scrW * dpr));
    const ch = Math.max(1, Math.floor(scrH * dpr));
    if (this.crtCanvas.width !== cw || this.crtCanvas.height !== ch) {
      this.crtCanvas.width = cw;
      this.crtCanvas.height = ch;
    }
    const pctx = this.crtCtx;
    pctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Exponential P31 phosphor decay on offscreen persistence layer
    const decay = Math.min(0.45, Math.max(0.08, 1 - Math.exp(-this._dt * 14)));
    pctx.save();
    pctx.globalCompositeOperation = 'destination-out';
    pctx.fillStyle = `rgba(0, 0, 0, ${decay.toFixed(3)})`;
    pctx.fillRect(0, 0, scrW, scrH);
    pctx.restore();

    const midSplit = scrH * 0.52;
    const f = data.freqMain, sFloat = data.specSmooth;
    const sr = data.sampleRate || 48000;
    const binHz = (sr * 0.5) / f.length;
    const inv255 = 1 / 255;

    // Top Beam: High-Persistence Log RTA Trace (zero Math.pow per frame via CRT_HZ_LUT)
    const rtaTop = 22, rtaBot = midSplit - 10, rtaH = rtaBot - rtaTop;
    const drawRtaBeam = (stroke, width) => {
      pctx.strokeStyle = stroke;
      pctx.lineWidth = width;
      pctx.beginPath();
      for (let i = 0; i < CRT_PTS; i++) {
        const u = i / (CRT_PTS - 1);
        const eb = CRT_HZ_LUT[i] / binHz;
        const mag = sFloat ? this._sampleFloat(sFloat, eb) : f[Math.min(f.length - 1, eb | 0)] * inv255;
        const x = 14 + u * (scrW - 28);
        const y = rtaBot - Math.min(1, mag) * rtaH;
        if (i === 0) pctx.moveTo(x, y); else pctx.lineTo(x, y);
      }
      pctx.stroke();
    };
    const crtAc = this.accentColor;
    drawRtaBeam(crtAc ? crtAc.rgba28 : 'rgba(46, 248, 154, 0.28)', 5.0);
    drawRtaBeam(crtAc ? crtAc.hex : '#38f89c', 1.8);
    drawRtaBeam(crtAc ? crtAc.core : '#dcfff0', 0.8);

    // Bottom Beam: Sub-Sample Triggered P31 Dual Oscilloscope Trace with Smooth Auto-Sensitivity
    const tL = data.timeL, tR = data.timeR;
    const { idx: trig, frac } = this._findSubSampleTrigger(tL);
    const scopeMid = midSplit + (scrH - midSplit) * 0.5;
    const maxHalfH = (scrH - midSplit) * 0.42;
    const len = Math.min(512, tL.length - trig - 1);
    const stepX = (scrW - 28) / (len - 2);
    const xShift = 14 - frac * stepX;

    let pkWave = 0.01;
    for (let i = 0; i < len; i += 2) {
      const aL = Math.abs(tL[trig + i]);
      const aR = Math.abs(tR[trig + i]);
      if (aL > pkWave) pkWave = aL;
      if (aR > pkWave) pkWave = aR;
    }
    const targetGain = pkWave > 0.015 ? Math.max(1.0, Math.min(5.5, 0.76 / pkWave)) : 1.8;
    this.crtScopeGain += (targetGain - this.crtScopeGain) * (1 - Math.exp(-this._dt * 5.5));
    const scopeAmp = maxHalfH * this.crtScopeGain;
    const minScopeY = midSplit + 6;
    const maxScopeY = scrH - 8;

    const drawScopeBeam = (buf, glowCol, coreCol) => {
      pctx.strokeStyle = glowCol;
      pctx.lineWidth = 4.2;
      pctx.beginPath();
      for (let i = 0; i < len; i++) {
        const x = i * stepX + xShift;
        const y = Math.max(minScopeY, Math.min(maxScopeY, scopeMid - buf[trig + i] * scopeAmp));
        if (i === 0) pctx.moveTo(x, y); else pctx.lineTo(x, y);
      }
      pctx.stroke();

      pctx.strokeStyle = coreCol;
      pctx.lineWidth = 1.5;
      pctx.stroke();
    };
    drawScopeBeam(tR, crtAc ? crtAc.rgba18 : 'rgba(64, 224, 208, 0.24)', crtAc ? crtAc.hex : '#56f2e2');
    drawScopeBeam(tL, crtAc ? crtAc.rgba34 : 'rgba(56, 248, 156, 0.32)', crtAc ? crtAc.core : '#b8ffd8');

    // Composite recessed Tektronix CRT bezel + Copper-Amber internal graticule + P31 Phosphor
    ctx.fillStyle = '#080a0d';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#020906';
    ctx.strokeStyle = 'rgba(110, 145, 130, 0.32)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(scrX - 4, scrY - 4, scrW + 8, scrH + 8, 14);
    ctx.fill();
    ctx.stroke();

    // Illuminated Copper-Amber Etched Internal Graticule (10 × 8 divisions + minor ticks)
    ctx.strokeStyle = 'rgba(215, 148, 68, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = 1; gx < 10; gx++) {
      const x = scrX + (scrW / 10) * gx;
      ctx.moveTo(x, scrY); ctx.lineTo(x, scrY + scrH);
    }
    for (let gy = 1; gy < 8; gy++) {
      const y = scrY + (scrH / 8) * gy;
      ctx.moveTo(scrX, y); ctx.lineTo(scrX + scrW, y);
    }
    const cxTick = scrX + scrW * 0.5;
    for (let m = 1; m < 40; m++) {
      const my = scrY + (scrH / 40) * m;
      ctx.moveTo(cxTick - 3, my); ctx.lineTo(cxTick + 3, my);
    }
    ctx.stroke();

    // Blit glowing P31 phosphor persistence buffer
    ctx.drawImage(this.crtCanvas, scrX, scrY, scrW, scrH);

    // CRT Readout Overlay (Authentic Tektronix Readout Font Placement; TRIG LOCK bottom-right clear of top-right color pill)
    ctx.font = '600 9.5px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = crtAc ? crtAc.core : 'rgba(162, 255, 208, 0.82)';
    ctx.textAlign = 'left';
    ctx.fillText(`CH1/CH2  VERT ×${this.crtScopeGain.toFixed(1)} AUTO  ·  LOG RTA 24Hz–20kHz`, scrX + 14, scrY + 15);
    ctx.textAlign = 'right';
    ctx.fillText(`TRIG LOCK  ${data.pitch.freq > 0 ? data.pitch.freq.toFixed(1) + ' Hz (' + data.pitch.label + ')' : 'AUTO'}  ·  ${crtAc ? 'CUSTOM PHOSPHOR' : 'P31 PHOSPHOR'}`, scrX + scrW - 14, scrY + scrH - 8);
  }

  _drawTuneBenchEcu(ctx, w, h, data) {
    if (w < 8 || h < 8) return;
    const isThumb = w < 300 || h < 180;
    const cols = 12;
    const rows = 13;
    const freqs = data.freq || [];
    const bass = data.bass || 0;
    const mid = data.mid || 0;
    const high = data.high || 0;
    const energy = data.energy || 0;
    const t = this.time || 0;

    // Dark precision ECU calibration bench canvas
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, '#0d111a');
    bgGrad.addColorStop(1, '#080b12');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Smooth thermal interpolation matching authentic TuneBench.org heatmap spectrum
    const heatColor = (norm) => {
      const stops = [
        [0.00, 48, 198, 212],  // Deep cyan-turquoise (19.40)
        [0.20, 96, 212, 168],  // Mint teal (24.65)
        [0.40, 174, 218, 108], // Chartreuse emerald (30.58)
        [0.58, 238, 206, 102], // Warm amber-gold (35.96)
        [0.76, 244, 146, 92],  // Tangerine orange (41.33)
        [1.00, 232, 82, 114],  // Vibrant coral-crimson (48.36)
      ];
      const v = Math.max(0, Math.min(1, norm));
      for (let i = 0; i < stops.length - 1; i++) {
        const a = stops[i], b = stops[i + 1];
        if (v >= a[0] && v <= b[0]) {
          const f = (v - a[0]) / Math.max(0.0001, b[0] - a[0]);
          const r = Math.round(a[1] + (b[1] - a[1]) * f);
          const g = Math.round(a[2] + (b[2] - a[2]) * f);
          const bl = Math.round(a[3] + (b[3] - a[3]) * f);
          return { fill: `rgb(${r},${g},${bl})`, lum: (r * 0.299 + g * 0.587 + bl * 0.114) };
        }
      }
      return { fill: 'rgb(232,82,114)', lum: 130 };
    };

    // Sample 12 logarithmic FFT frequency columns
    if (!this._ecuCols || this._ecuCols.length !== cols) {
      this._ecuCols = new Float32Array(cols);
    }
    let peakCol = 0;
    let peakVal = -1;
    const nBins = freqs.length || 64;
    for (let c = 0; c < cols; c++) {
      const u = c / (cols - 1);
      const binIdx = Math.min(nBins - 1, Math.floor(Math.pow(u, 1.55) * (nBins * 0.72) + 1));
      const raw = (freqs[binIdx] || 0) / 255;
      this._ecuCols[c] += (raw - this._ecuCols[c]) * 0.24;
      if (this._ecuCols[c] > peakVal) {
        peakVal = this._ecuCols[c];
        peakCol = c;
      }
    }
    const activeRow = Math.max(0, Math.min(rows - 1, Math.round((1 - Math.min(0.98, 0.14 + energy * 0.84)) * (rows - 1))));

    const rpmLabels = ['800', '1200', '1600', '2000', '2400', '2800', '3200', '3600', '4200', '4800', '5600', '6400'];
    const psiLabels = ['26.8', '24.5', '22.0', '19.6', '17.2', '14.8', '12.5', '10.4', '8.2', '6.4', '4.8', '3.4', '2.2'];

    // Responsive margins & cell sizing (scales cleanly from 16:9 to ultrawide!)
    const topHud = isThumb ? 4 : Math.max(46, Math.round(h * 0.082));
    const botPad = isThumb ? 4 : (this.showEqLine ? Math.max(38, Math.round(h * 0.068)) : 18);
    const sidePad = isThumb ? 6 : Math.max(22, Math.round(w * 0.032));
    const axisLeftW = isThumb ? 0 : Math.max(54, Math.round(w * 0.044));
    const axisTopH = isThumb ? 0 : 24;

    const gridX = sidePad + axisLeftW;
    const gridY = topHud + axisTopH;
    const gridW = Math.max(20, w - gridX - sidePad);
    const gridH = Math.max(20, h - gridY - botPad);
    const gap = isThumb ? 1.5 : Math.max(3, Math.min(6, Math.round(Math.min(gridW / cols, gridH / rows) * 0.08)));
    const cellW = (gridW - gap * (cols - 1)) / cols;
    const cellH = (gridH - gap * (rows - 1)) / rows;
    const rad = isThumb ? 2 : Math.max(4, Math.min(8, cellH * 0.18));

    // Top ECU Telemetry Header Bar (U.S. Imperial PSI / °F / RPM)
    if (!isThumb) {
      const liveRpm = Math.round(800 + (peakCol / (cols - 1)) * 5600 + bass * 420);
      const livePsi = (2.2 + (1 - activeRow / (rows - 1)) * 24.6 + bass * 2.1).toFixed(1);
      const liveSpark = (14.2 + mid * 16.5 + high * 4.8).toFixed(1);
      const liveAfr = (14.4 - energy * 2.1).toFixed(2);
      const liveIatF = Math.round(86 + energy * 38);

      ctx.save();
      ctx.font = `700 ${Math.max(12, Math.min(16, Math.round(w * 0.011)))}px "SF Mono", "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillStyle = '#f1f5f9';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('TUNEBENCH · MAIN VE / IGNITION CALIBRATION TABLE', sidePad, topHud * 0.48);

      ctx.font = `600 ${Math.max(11, Math.min(13, Math.round(w * 0.009)))}px "SF Mono", "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'right';
      ctx.fillText(
        `${liveRpm} RPM  ·  MAP ${livePsi} PSI  ·  SPARK ${liveSpark}° BTDC  ·  AFR ${liveAfr}:1  ·  IAT ${liveIatF}°F`,
        w - sidePad,
        topHud * 0.48
      );

      // RPM column axis headers
      ctx.font = '700 10.5px "SF Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      for (let c = 0; c < cols; c++) {
        const cx = gridX + c * (cellW + gap) + cellW * 0.5;
        ctx.fillStyle = c === peakCol ? '#38bdf8' : 'rgba(148, 163, 184, 0.78)';
        ctx.fillText(`${rpmLabels[c]}`, cx, topHud + axisTopH * 0.42);
      }

      // MAP PSI row axis headers
      ctx.textAlign = 'right';
      for (let r = 0; r < rows; r++) {
        const cy = gridY + r * (cellH + gap) + cellH * 0.5;
        ctx.fillStyle = r === activeRow ? '#fb7185' : 'rgba(148, 163, 184, 0.72)';
        ctx.fillText(`${psiLabels[r]} PSI`, gridX - 10, cy);
      }
      ctx.restore();
    }

    // Subtle rounded rectangle helper
    const rrect = (x, y, rw, rh, rr) => {
      const r = Math.min(rr, rw * 0.5, rh * 0.5);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + rw, y, x + rw, y + rh, r);
      ctx.arcTo(x + rw, y + rh, x, y + rh, r);
      ctx.arcTo(x, y + rh, x, y, r);
      ctx.arcTo(x, y, x + rw, y, r);
      ctx.closePath();
    };

    const fontSize = Math.max(9, Math.min(13.5, Math.min(cellW * 0.175, cellH * 0.38)));
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${fontSize.toFixed(1)}px "SF Mono", "JetBrains Mono", ui-monospace, monospace`;

    for (let r = 0; r < rows; r++) {
      const rowNorm = 1 - r / (rows - 1); // 0 bottom (low load) -> 1 top (WOT high load)
      for (let c = 0; c < cols; c++) {
        const colNorm = c / (cols - 1);
        const fEnergy = this._ecuCols[c];
        // Realistic smooth volumetric efficiency surface: rises with load & mid-high RPM + live FFT modulation
        const baseSurf = rowNorm * 0.72 + Math.sin(colNorm * Math.PI * 0.85 + 0.25) * 0.22;
        const waveMod = Math.sin(c * 0.65 - t * 2.2 + r * 0.35) * 0.035 * (0.3 + energy);
        const audioLift = fEnergy * (0.28 + 0.14 * Math.exp(-Math.abs(r - activeRow) * 0.45));
        const heatNorm = Math.max(0, Math.min(1, baseSurf * 0.88 + audioLift + waveMod));
        const veVal = 19.0 + heatNorm * 29.85;

        const x = gridX + c * (cellW + gap);
        const y = gridY + r * (cellH + gap);
        const hc = heatColor(heatNorm);

        rrect(x, y, cellW, cellH, rad);
        ctx.fillStyle = hc.fill;
        ctx.fill();

        // Subtle top inner glass bevel highlight matching TuneBench cells
        if (!isThumb) {
          ctx.fillStyle = 'rgba(255,255,255,0.14)';
          rrect(x + 1, y + 1, cellW - 2, Math.max(2, cellH * 0.26), rad * 0.7);
          ctx.fill();
        }

        // Crosshair subtle highlight on active column/row
        if (!isThumb && (c === peakCol || r === activeRow)) {
          rrect(x, y, cellW, cellH, rad);
          ctx.strokeStyle = 'rgba(255,255,255,0.34)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }

        // Crisp 4-decimal tabular value (exact TuneBench calibration aesthetic!)
        if (!isThumb && cellW >= 46 && cellH >= 16) {
          ctx.fillStyle = hc.lum > 158 ? '#111827' : '#ffffff';
          ctx.fillText(veVal.toFixed(4), x + cellW * 0.5, y + cellH * 0.52);
        }
      }
    }

    // Active Live ECU Tracer Cell Highlight (double-ring luminous cursor)
    if (!isThumb) {
      const tx = gridX + peakCol * (cellW + gap);
      const ty = gridY + activeRow * (cellH + gap);
      ctx.save();
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 14;
      rrect(tx - 1.5, ty - 1.5, cellW + 3, cellH + 3, rad + 1);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.restore();
    }

    // Optional live bottom spectrum trace (honors EQ Line toggle)
    if (!isThumb && this.showEqLine) {
      const eqY = h - botPad * 0.42;
      ctx.beginPath();
      for (let i = 0; i <= 96; i++) {
        const u = i / 96;
        const bIdx = Math.min(nBins - 1, Math.floor(Math.pow(u, 1.55) * (nBins * 0.72) + 1));
        const val = (freqs[bIdx] || 0) / 255;
        const px = gridX + u * gridW;
        const py = eqY - val * (botPad * 0.52);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      const eqGrad = ctx.createLinearGradient(gridX, 0, gridX + gridW, 0);
      eqGrad.addColorStop(0, '#38bdf8');
      eqGrad.addColorStop(0.5, '#facc15');
      eqGrad.addColorStop(1, '#fb7185');
      ctx.strokeStyle = eqGrad;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
  }
}

/* ---------------- Procedural Preset Thumbnail Renderer (All 60 Instruments) ---------------- */
export function drawPresetPreview(canvas, preset) {
  const ctx = canvas.getContext('2d');
  const w = 220, h = 96;
  ctx.save();
  ctx.scale((canvas.width || w) / w, (canvas.height || h) / h);
  const [c1 = '#38bdf8', c2 = '#818cf8', c3 = '#0f172a'] = preset.palette || [];
  const accent = preset.accent || c1 || '#38bdf8';

  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#0e1118'); bg.addColorStop(1, '#07090d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);

  const grad = ctx.createLinearGradient(0, h, 0, 8);
  grad.addColorStop(0, c3); grad.addColorStop(0.55, c2); grad.addColorStop(1, c1);

  const t = preset.previewType;
  if (t === 'hw-deck' || t === 'hw-esd' || t === 'hw-champagne') {
    const isChamp = t === 'hw-champagne';
    if (t === 'hw-esd' || isChamp) {
      ctx.fillStyle = '#471b0e';
      ctx.fillRect(6, 10, 6, h - 20);
      ctx.fillRect(w - 12, 10, 6, h - 20);
    }
    ctx.fillStyle = isChamp ? '#d6c5a3' : '#171a22';
    ctx.fillRect(13, 11, w - 26, h - 22);
    ctx.fillStyle = isChamp ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.18)';
    ctx.fillRect(13, 11, w - 26, 1);

    ctx.fillStyle = '#030608';
    ctx.fillRect(20, 22, w - 60, h - 40);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.strokeRect(20.5, 22.5, w - 61, h - 41);

    ctx.fillStyle = isChamp ? '#b8a27c' : '#282d38';
    ctx.beginPath(); ctx.arc(w - 25, h * 0.52, 9.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = isChamp ? '#f5ebd6' : '#4a5264';
    ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#ff4d38';
    ctx.beginPath(); ctx.arc(w - 25, h * 0.52 - 5.5, 1.5, 0, Math.PI * 2); ctx.fill();

    if (t === 'hw-esd') {
      for (let c = 0; c < 11; c++) {
        const dy = 42 - Math.sin(c * 0.5) * 10;
        ctx.fillStyle = c2;
        ctx.fillRect(25 + c * 5, dy, 3, 2.5);
      }
      for (let i = 0; i < 7; i++) {
        const segs = 3 + Math.round(Math.abs(Math.sin(i * 1.1 + 0.4)) * 7);
        for (let s = 0; s < segs; s++) {
          ctx.fillStyle = s >= segs - 1 ? c1 : c2;
          ctx.fillRect(90 + i * 9, h - 22 - s * 4.2, 6.5, 2.8);
        }
      }
    } else {
      for (let i = 0; i < 10; i++) {
        const segs = 3 + Math.round(Math.abs(Math.sin(i * 0.9 + 0.5)) * 7);
        for (let s = 0; s < segs; s++) {
          ctx.fillStyle = s >= segs - 1 ? c1 : c2;
          ctx.fillRect(25 + i * ((w - 86) / 10), h - 22 - s * 4.2, 7, 2.8);
        }
      }
    }
  } else if (t === 'hw-nagra') {
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(10, 11, w - 20, h - 22);
    ctx.fillStyle = '#07090d';
    ctx.beginPath(); ctx.arc(44, h * 0.5, 23, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(44, h * 0.5 + 14); ctx.lineTo(34, h * 0.5 - 12); ctx.stroke();
    ctx.strokeStyle = '#ff4d38';
    ctx.beginPath(); ctx.moveTo(44, h * 0.5 + 14); ctx.lineTo(55, h * 0.5 - 10); ctx.stroke();
    ctx.fillStyle = '#05080b'; ctx.fillRect(78, 20, w - 96, h - 38);
    for (let i = 0; i < 6; i++) {
      const bh = 8 + (i % 3) * 8;
      ctx.fillStyle = '#58f2dc';
      ctx.fillRect(84 + i * 11, h - 21 - bh, 7, bh);
    }
  } else if (t === 'hw-dorrough') {
    ctx.fillStyle = '#151820';
    ctx.fillRect(10, 11, w - 20, h - 22);
    const cx = w * 0.5, py = h + 92;
    for (const [rArc, pkI] of [[132, 16], [116, 14]]) {
      for (let i = 0; i < 18; i++) {
        const a = -Math.PI * 0.5 - 0.34 + (i / 17) * 0.68;
        ctx.fillStyle = i > 14 ? '#ff3328' : i > 10 ? '#ffaa2b' : '#2ee87a';
        ctx.globalAlpha = i <= 11 || i === pkI ? 1 : 0.2;
        ctx.fillRect(cx + Math.cos(a) * rArc - 2, py + Math.sin(a) * rArc - 4, 3.5, 7);
      }
    }
    ctx.globalAlpha = 1;
  } else if (t === 'hw-nixie') {
    ctx.fillStyle = '#471b0e';
    ctx.fillRect(6, 10, 6, h - 20); ctx.fillRect(w - 12, 10, 6, h - 20);
    ctx.fillStyle = '#14161d'; ctx.fillRect(13, 11, w - 26, h - 22);
    for (let i = 0; i < 10; i++) {
      const tx = 22 + i * 14;
      const bh = 10 + Math.abs(Math.sin(i * 0.8 + 0.4)) * (h - 42);
      ctx.fillStyle = 'rgba(255,110,35,0.22)'; ctx.fillRect(tx - 1, 18, 9, h - 34);
      ctx.fillStyle = '#ff7b29'; ctx.fillRect(tx + 1, h - 18 - bh, 5, bh);
      ctx.fillStyle = '#fff0d6'; ctx.fillRect(tx + 1, h - 19 - bh, 5, 2);
      ctx.fillStyle = '#cfa34e'; ctx.fillRect(tx, h - 18, 7, 4);
    }
  } else if (t === 'hw-vu') {
    ctx.fillStyle = '#471b0e';
    ctx.fillRect(6, 10, 6, h - 20); ctx.fillRect(w - 12, 10, 6, h - 20);
    ctx.fillStyle = '#15181f'; ctx.fillRect(13, 11, w - 26, h - 22);
    const mw = (w - 44) * 0.5, mh = h - 36;
    [18, 26 + mw].forEach((mx, idx) => {
      const vg = ctx.createRadialGradient(mx + mw * 0.5, 26, 4, mx + mw * 0.5, 20 + mh * 0.6, mw * 0.7);
      vg.addColorStop(0, '#ffca70'); vg.addColorStop(0.6, '#d97218'); vg.addColorStop(1, '#5e2206');
      ctx.fillStyle = vg; ctx.fillRect(mx, 18, mw, mh);
      ctx.strokeStyle = 'rgba(30,12,4,0.7)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(mx + mw * 0.5, 18 + mh * 1.15, mh * 0.85, -Math.PI * 0.72, -Math.PI * 0.28); ctx.stroke();
      ctx.strokeStyle = '#1c0b03'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(mx + mw * 0.5, 18 + mh); ctx.lineTo(mx + mw * (idx === 0 ? 0.7 : 0.58), 26); ctx.stroke();
    });
  } else if (t === 'hw-sliders') {
    ctx.fillStyle = '#161922';
    ctx.fillRect(10, 11, w - 20, h - 22);
    for (let i = 0; i < 5; i++) {
      const sx = 22 + i * 16;
      ctx.fillStyle = '#050608'; ctx.fillRect(sx, 22, 2.5, h - 40);
      const cy = 30 + Math.sin(i * 1.1) * 13 + 12;
      ctx.fillStyle = '#2a2f3b'; ctx.fillRect(sx - 4, cy, 10, 6);
      ctx.fillStyle = '#ff453a'; ctx.fillRect(sx - 2, cy + 2, 6, 2);
    }
    ctx.fillStyle = '#04070a'; ctx.fillRect(108, 20, w - 124, h - 36);
    for (let b = 0; b < 6; b++) {
      const bh = 8 + (0.4 + 0.6 * Math.abs(Math.sin(b * 1.2))) * (h - 46);
      ctx.fillStyle = b === 4 ? c1 : c2;
      ctx.fillRect(114 + b * 13, h - 19 - bh, 9, bh);
    }
  } else if (t === 'crt') {
    ctx.fillStyle = '#020a06'; ctx.fillRect(10, 8, w - 20, h - 16);
    ctx.strokeStyle = 'rgba(215,148,68,0.22)'; ctx.lineWidth = 1;
    ctx.strokeRect(10.5, 8.5, w - 21, h - 17);
    ctx.strokeStyle = '#38f89c'; ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let x = 14; x <= w - 14; x += 4) {
      const u = (x - 14) / (w - 28);
      const y = h * 0.5 + Math.sin(u * Math.PI * 5) * 18 * Math.sin(u * Math.PI);
      if (x === 14) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  } else if (t === 'spiral') {
    const cx = w * 0.5, cy = h * 0.5;
    ctx.strokeStyle = c2; ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i <= 90; i++) {
      const u = i / 90;
      const a = u * Math.PI * 6;
      const r = 4 + u * (h * 0.36) + Math.sin(i * 0.7) * 2.5;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  } else if (t === 'tonal') {
    for (let i = 0; i < 4; i++) {
      const bx = 14 + i * ((w - 24) / 4);
      const bw = (w - 24) / 4 - 6;
      ctx.fillStyle = 'rgba(52,211,153,0.18)';
      ctx.fillRect(bx, 22 + i * 3, bw, 20);
      ctx.fillStyle = i === 2 ? '#ffd166' : '#34d399';
      ctx.fillRect(bx + 2, 30 + i * 3, bw - 4, 3);
    }
  } else if (t === 'radar') {
    const cx = w * 0.5, cy = h * 0.5, r = h * 0.34;
    ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const sr = r * (0.45 + 0.5 * Math.abs(Math.sin(i * 0.7)));
      ctx.fillStyle = i > 12 ? c1 : c2;
      ctx.globalAlpha = 0.25 + (i / 16) * 0.7;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, sr, a, a + 0.32); ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (t === 'polar') {
    const cx = w * 0.5, cy = h * 0.76, r = h * 0.58;
    ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(52,211,153,0.34)'; ctx.strokeStyle = c2; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(cx, cy);
    for (let i = 0; i <= 24; i++) {
      const a = Math.PI + (i / 24) * Math.PI;
      const lr = r * (0.35 + 0.58 * Math.pow(Math.sin((i / 24) * Math.PI), 1.4));
      ctx.lineTo(cx + Math.cos(a) * lr, cy + Math.sin(a) * lr);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (t === 'chladni') {
    const cx = w * 0.5, cy = h * 0.5, s = h * 0.36;
    ctx.strokeStyle = '#f5e4c3'; ctx.lineWidth = 1.3;
    ctx.strokeRect(cx - s, cy - s, s * 2, s * 2);
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.68, 0, Math.PI * 2);
    ctx.moveTo(cx - s, cy); ctx.lineTo(cx + s, cy);
    ctx.moveTo(cx, cy - s); ctx.lineTo(cx, cy + s);
    ctx.stroke();
  } else if (t === 'shader-prism') {
    const cx = w * 0.44, cy = h * 0.54;
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(10, cy + 8); ctx.lineTo(cx - 10, cy); ctx.stroke();
    const specCols = ['#ff4d38', '#ffaa2b', '#ffd166', '#34d399', '#38bdf8'];
    specCols.forEach((col, i) => {
      ctx.strokeStyle = col; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(cx + 10, cy - 2 + i * 1.2); ctx.lineTo(w - 10, 16 + i * 12); ctx.stroke();
    });
    ctx.fillStyle = 'rgba(226,242,255,0.22)'; ctx.strokeStyle = '#bae6fd'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(cx, cy - 20); ctx.lineTo(cx + 20, cy + 16); ctx.lineTo(cx - 20, cy + 16); ctx.closePath();
    ctx.fill(); ctx.stroke();
  } else if (t === 'shader-singularity') {
    const cx = w * 0.5, cy = h * 0.5, r = h * 0.22;
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(cx, cy, r * 2.3, r * 0.62, -0.18, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#020305'; ctx.strokeStyle = '#ff9f43'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (t === 'shader-kinetic') {
    for (let gx = 0; gx < 7; gx++) {
      for (let gy = 0; gy < 3; gy++) {
        const x = 24 + gx * ((w - 48) / 6);
        const y = 20 + gy * 15 + Math.sin(gx * 0.9 + gy) * 6;
        ctx.fillStyle = (gx + gy) % 2 === 0 ? '#f5d08a' : '#cbd5e1';
        ctx.beginPath(); ctx.arc(x, y, 3.8, 0, Math.PI * 2); ctx.fill();
      }
    }
  } else if (t === 'shader-earth') {
    const cx = w * 0.5, cy = h * 0.5, r = h * 0.34;
    const atmo = ctx.createRadialGradient(cx, cy, r * 0.85, cx, cy, r * 1.45);
    atmo.addColorStop(0, 'rgba(56,189,248,0.45)'); atmo.addColorStop(1, 'rgba(7,9,13,0)');
    ctx.fillStyle = atmo; ctx.fillRect(0, 0, w, h);
    const pg = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.3, 3, cx, cy, r);
    pg.addColorStop(0, '#bae6fd'); pg.addColorStop(0.38, '#0284c7'); pg.addColorStop(0.72, '#065f46'); pg.addColorStop(1, '#020617');
    ctx.fillStyle = pg;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(125,211,252,0.75)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(cx, cy, r + 1, -1.2, 0.9); ctx.stroke();
  } else if (t === 'shader-orb') {
    const cx = w * 0.5, cy = h * 0.5, r = h * 0.28;
    const og = ctx.createRadialGradient(cx - 8, cy - 8, 2, cx, cy, r * 1.35);
    og.addColorStop(0, '#ffffff'); og.addColorStop(0.45, c2); og.addColorStop(0.85, '#0f172a'); og.addColorStop(1, '#07090d');
    ctx.fillStyle = og;
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const sr = r + Math.sin(a * 7) * 4.5 + Math.cos(a * 4) * 3;
      const x = cx + Math.cos(a) * sr, y = cy + Math.sin(a) * sr;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath(); ctx.fill();
  } else if (t === 'shader-monoliths') {
    ctx.fillStyle = 'rgba(56,189,248,0.08)';
    ctx.fillRect(0, h * 0.66, w, h * 0.34);
    for (let i = -4; i <= 4; i++) {
      const u = Math.abs(i) / 4;
      const bh = 16 + (1 - u * 0.55) * 34;
      const bx = w * 0.5 + i * 18 - 5;
      const by = h * 0.66 - bh;
      ctx.fillStyle = '#1e293b'; ctx.fillRect(bx, by, 10, bh);
      ctx.fillStyle = i % 2 === 0 ? c1 : c2; ctx.fillRect(bx + 3, by + 2, 4, bh * 0.65);
      ctx.globalAlpha = 0.24;
      ctx.fillRect(bx + 3, h * 0.66 + 2, 4, bh * 0.35);
      ctx.globalAlpha = 1;
    }
  } else if (t === 'shader-cymatics') {
    const cx = w * 0.5, cy = h * 0.52;
    for (let r = 1; r <= 5; r++) {
      ctx.strokeStyle = r % 2 === 0 ? c1 : c2;
      ctx.globalAlpha = 1 - r * 0.14;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 16, r * 8.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else if (t === 'shader-ribbons') {
    for (let l = 0; l < 4; l++) {
      ctx.beginPath();
      for (let x = 0; x <= w; x += 4) {
        const u = x / w;
        const y = h * 0.5 + Math.sin(u * 5 + l * 0.9) * 16 + Math.cos(u * 3 - l) * 6;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = l === 0 ? c1 : c2;
      ctx.globalAlpha = 0.85 - l * 0.16;
      ctx.lineWidth = 2 - l * 0.3;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else if (t === 'shader-aurora') {
    for (let x = 14; x < w - 14; x += 4) {
      const u = x / w;
      const top = 14 + Math.sin(u * 7) * 8;
      const len = 26 + Math.cos(u * 11) * 10;
      const ag = ctx.createLinearGradient(0, top, 0, top + len);
      ag.addColorStop(0, 'rgba(56,189,248,0)'); ag.addColorStop(0.5, c2); ag.addColorStop(1, 'rgba(16,185,129,0)');
      ctx.fillStyle = ag;
      ctx.fillRect(x, top, 2.5, len);
    }
    ctx.fillStyle = '#060a10';
    ctx.fillRect(0, h * 0.72, w, h * 0.28);
  } else if (t === 'shader-code') {
    ctx.strokeStyle = c2; ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let x = 18; x <= w - 18; x += 4) {
      const u = (x - 18) / (w - 36);
      const y = h * 0.52 + Math.sin(u * Math.PI * 4) * 18 * Math.sin(u * Math.PI);
      if (x === 18) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.font = '700 11px "SF Mono", ui-monospace, monospace';
    ctx.fillStyle = c1;
    ctx.fillText('GLSL', 14, 22);
  } else if (t === 'bars' || t === 'led' || t === 'outline' || t === 'lumi' || t === 'vfd') {
    const count = t === 'vfd' ? 22 : t === 'led' ? 14 : 20;
    const gap = t === 'vfd' ? 2 : 3;
    const bw = (w - 20 - gap * (count - 1)) / count;
    for (let i = 0; i < count; i++) {
      const u = i / (count - 1);
      const val = 0.22 + 0.72 * Math.sin(u * Math.PI) * (0.65 + 0.35 * Math.sin(i * 1.9 + 0.8));
      const bh = t === 'lumi' ? h - 18 : val * (h - 20);
      const x = 10 + i * (bw + gap), y = h - 10 - bh;
      if (t === 'outline') {
        ctx.strokeStyle = c2; ctx.fillStyle = `${c2}28`; ctx.lineWidth = 1.2;
        ctx.fillRect(x, y, bw, bh); ctx.strokeRect(x, y, bw, bh);
      } else if (t === 'led' || t === 'vfd') {
        const segs = Math.max(2, (bh / 5) | 0);
        for (let s = 0; s < segs; s++) {
          ctx.fillStyle = s > segs - 2 ? c1 : c2;
          ctx.fillRect(x, h - 10 - (s + 1) * 5, bw, 3.5);
        }
      } else {
        ctx.globalAlpha = t === 'lumi' ? Math.max(0.15, val) : 1;
        ctx.fillStyle = grad; ctx.fillRect(x, y, bw, bh); ctx.globalAlpha = 1;
      }
    }
  } else if (t === 'proq') {
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(10, h - 16, w - 20, 10);
    ctx.beginPath(); ctx.moveTo(10, h - 18);
    for (let x = 10; x <= w - 10; x += 5) {
      const u = (x - 10) / (w - 20);
      ctx.lineTo(x, h - 24 - Math.sin(u * Math.PI) * (32 + Math.sin(u * 10) * 14));
    }
    ctx.lineTo(w - 10, h - 18); ctx.closePath();
    ctx.fillStyle = `${c2}33`; ctx.fill();
    ctx.strokeStyle = c1; ctx.lineWidth = 1.7; ctx.stroke();
    ctx.beginPath(); ctx.arc(w * 0.44, h * 0.42, 4, 0, Math.PI * 2); ctx.fillStyle = c2; ctx.fill();
  } else if (t === 'quad') {
    const qw = (w - 24) * 0.5, qh = (h - 20) * 0.5;
    [[8, 7], [16 + qw, 7], [8, 13 + qh], [16 + qw, 13 + qh]].forEach(([x, y], idx) => {
      ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(x, y, qw, qh); ctx.strokeRect(x, y, qw, qh);
      ctx.strokeStyle = idx % 2 === 0 ? c2 : c1;
      ctx.beginPath();
      if (idx === 3) ctx.arc(x + qw * 0.5, y + qh * 0.5, qh * 0.32, 0, Math.PI * 2);
      else { ctx.moveTo(x + 4, y + qh * 0.65); ctx.lineTo(x + qw * 0.4, y + qh * 0.3); ctx.lineTo(x + qw - 4, y + qh * 0.45); }
      ctx.stroke();
    });
  } else if (t === 'mcintosh') {
    const mw = (w - 28) * 0.5, mh = h - 28;
    [10, 18 + mw].forEach((x, idx) => {
      const mg = ctx.createRadialGradient(x + mw * 0.5, 20, 4, x + mw * 0.5, 12 + mh * 0.6, mw * 0.7);
      mg.addColorStop(0, '#2ea4ff'); mg.addColorStop(1, '#031b47');
      ctx.fillStyle = mg; ctx.fillRect(x, 12, mw, mh);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x + mw * 0.5, 12 + mh); ctx.lineTo(x + mw * (idx === 0 ? 0.72 : 0.62), 22); ctx.stroke();
    });
  } else if (t === 'teenage') {
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, h * 0.28, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = c1; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 5, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 5; i++) {
      const bh = 14 + (i % 3) * 14;
      ctx.fillStyle = i % 2 === 0 ? c1 : c2;
      ctx.fillRect(16 + i * 9, h * 0.5 - bh * 0.5, 5, bh);
      ctx.fillRect(w - 60 + i * 9, h * 0.5 - bh * 0.5, 5, bh);
    }
  } else if (t === 'rgbwave') {
    for (let x = 10; x < w - 10; x += 3) {
      const u = (x - 10) / (w - 20);
      const bh = (6 + Math.abs(Math.sin(u * 14)) * 24) * Math.sin(u * Math.PI);
      ctx.fillStyle = u < 0.35 ? c1 : u < 0.7 ? c2 : c3;
      ctx.fillRect(x, h * 0.5 - bh, 2, bh * 2);
    }
  } else if (t === 'curve' || t === 'line' || t === 'silk') {
    const layers = t === 'silk' ? 3 : 1;
    for (let l = 0; l < layers; l++) {
      ctx.beginPath();
      const mid = t === 'silk' ? h * 0.52 : h * 0.72;
      for (let x = 0; x <= w; x += 4) {
        const u = x / w;
        const y = mid - Math.sin(u * Math.PI) * (20 + Math.sin(u * 9 + l * 1.6) * 12);
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = l === 0 ? c1 : l === 1 ? c2 : c3; ctx.lineWidth = 1.8; ctx.stroke();
    }
  } else if (t === 'radial' || t === 'halo' || t === 'wheel') {
    const cx = w * 0.5, cy = h * 0.5, r0 = h * 0.2, n = t === 'wheel' ? 12 : 36;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const len = 8 + (0.5 + 0.5 * Math.sin(i * 2.1)) * (h * 0.22);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * (r0 + len), cy + Math.sin(a) * (r0 + len));
      ctx.strokeStyle = i % 3 === 0 ? c1 : c2; ctx.lineWidth = t === 'wheel' ? 2.2 : 1.5; ctx.stroke();
    }
  } else if (t === 'stereo') {
    const mid = w * 0.5;
    for (let i = 0; i < 12; i++) {
      const bh = 10 + (0.4 + 0.6 * Math.sin(i * 0.6 + 0.4)) * (h * 0.55);
      ctx.fillStyle = c1; ctx.fillRect(mid - 6 - i * 6, h - 10 - bh, 4, bh);
      ctx.fillStyle = c2; ctx.fillRect(mid + 2 + i * 6, h - 10 - bh * 0.88, 4, bh * 0.88);
    }
  } else if (t === 'waterfall') {
    for (let x = 0; x < w; x += 4) {
      for (let y = 0; y < h; y += 6) {
        const v = Math.max(0, Math.sin((x * 0.05) + (y * 0.08)) * 0.5 + 0.35 - (y / h) * 0.4);
        ctx.fillStyle = v > 0.6 ? c1 : v > 0.3 ? c2 : c3;
        ctx.globalAlpha = Math.min(1, v * 1.1); ctx.fillRect(x, y, 4, 5);
      }
    }
    ctx.globalAlpha = 1;
  } else if (t === 'vector' || t === 'scope') {
    ctx.strokeStyle = c2; ctx.lineWidth = 1.6; ctx.beginPath();
    for (let i = 0; i <= 60; i++) {
      const u = i / 60;
      const x = t === 'vector' ? w * 0.5 + Math.sin(u * Math.PI * 6) * w * 0.24 : u * w;
      const y = t === 'vector' ? h * 0.5 + Math.cos(u * Math.PI * 4) * h * 0.32 : h * 0.5 + Math.sin(u * Math.PI * 6) * h * 0.28 * Math.sin(u * Math.PI);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  } else if (t === 'hw-8200') {
    ctx.fillStyle = '#d4dbe6'; ctx.fillRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = '#070a0f'; ctx.fillRect(14, 12, w - 28, h * 0.40);
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 1.8; ctx.beginPath();
    for (let x = 16; x <= w - 16; x += 4) {
      const u = (x - 16) / (w - 32);
      const y = 12 + h * 0.22 - Math.sin(u * Math.PI * 2.5) * 9;
      if (x === 16) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    // Cobalt center bay + 5 color-coded anodized knobs
    ctx.fillStyle = '#1e4ea8'; ctx.fillRect(w * 0.5 - 22, h * 0.56, 44, h * 0.34);
    const cols = ['#dc2626', '#eab308', '#16a34a', '#cbd5e1', '#2563eb'];
    const xs = [26, 52, 78, w - 54, w - 28];
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = cols[i];
      ctx.beginPath(); ctx.arc(xs[i], h * 0.74, 8, 0, Math.PI * 2); ctx.fill();
    }
  } else if (t === 'ridge') {
    for (let r = 0; r < 5; r++) {
      const yb = 20 + r * 12;
      ctx.beginPath();
      for (let x = 14; x <= w - 14; x += 6) {
        const u = (x - 14) / (w - 28);
        const y = yb - Math.sin(u * Math.PI) * (6 + Math.sin(u * 12 + r) * 5);
        if (x === 14) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = r === 4 ? c2 : 'rgba(255,255,255,0.42)'; ctx.stroke();
    }
  } else if (t === 'aero-wmp') {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#072a4f'); g.addColorStop(1, '#021224');
    ctx.fillStyle = g; ctx.fillRect(10, 8, w - 20, h - 16);
    ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fillRect(10, 8, w - 20, (h - 16) * 0.42);
    for (let i = 0; i < 12; i++) {
      const bh = 8 + (0.4 + 0.6 * Math.sin(i * 0.7)) * 30;
      ctx.fillStyle = i % 2 ? '#7aeafe' : '#0687db';
      ctx.fillRect(24 + i * 14, h * 0.64 - bh, 9, bh);
    }
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.79, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.76, 4.5, Math.PI, Math.PI * 2); ctx.fill();
  } else if (t === 'aero-aqua') {
    ctx.fillStyle = '#ddebf4'; ctx.fillRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = '#072544'; ctx.fillRect(16, 14, w - 32, h * 0.34);
    for (let i = 0; i < 6; i++) {
      const x = 30 + i * 28;
      ctx.fillStyle = 'rgba(6,135,219,0.28)'; ctx.fillRect(x, h * 0.54, 6, 30);
      ctx.fillStyle = i % 2 === 0 ? '#0687db' : '#00b050';
      const knobY = h * 0.62 + Math.sin(i * 1.4) * 7;
      ctx.beginPath(); ctx.arc(x + 3, knobY, 5, 0, Math.PI * 2); ctx.fill();
    }
  } else if (t === 'aero-alchemy') {
    for (let l = 0; l < 3; l++) {
      ctx.strokeStyle = l === 0 ? '#7aeafe' : l === 1 ? '#0687db' : '#92d050';
      ctx.lineWidth = 2; ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const u = (i / 40) * Math.PI * 2;
        const x = w * 0.5 + Math.sin(u * 2 + l) * (w * 0.36);
        const y = h * 0.5 + Math.cos(u * 3 + l * 0.8) * (h * 0.32);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1;
    for (const [bx, by, br] of [[50, 26, 6], [160, 62, 8], [130, 22, 4]]) {
      ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.stroke();
    }
  } else if (t === 'aero-bio') {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#4dd2ff'); bg.addColorStop(1, '#023c6b');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#92d050'; ctx.lineWidth = 2; ctx.beginPath();
    for (let x = 0; x <= w; x += 8) {
      const y = h * 0.28 + Math.sin(x * 0.06) * 5;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    for (const [bx, by, br] of [[40, 68, 7], [84, 48, 5], [140, 62, 9], [182, 42, 6]]) {
      ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  } else if (t === 'shader-aero') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#0468c8'); sg.addColorStop(0.55, '#9eefff'); sg.addColorStop(0.56, '#056d8c'); sg.addColorStop(1, '#023552');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#36c949';
    ctx.beginPath(); ctx.moveTo(0, h * 0.56); ctx.quadraticCurveTo(w * 0.35, h * 0.36, w, h * 0.56); ctx.fill();
    for (const [bx, by, br, fc] of [[w * 0.5, h * 0.44, 15, '#38e2ff'], [w * 0.28, h * 0.48, 8, '#6ef062'], [w * 0.72, h * 0.46, 8, '#66d8ff']]) {
      ctx.fillStyle = fc; ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.beginPath(); ctx.arc(bx - br * 0.3, by - br * 0.3, br * 0.28, 0, Math.PI * 2); ctx.fill();
    }
  } else if (t === 'aero-vista') {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#072c50'); bg.addColorStop(1, '#031528');
    ctx.fillStyle = bg; ctx.fillRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = '#093861'; ctx.fillRect(16, 14, 58, 34); ctx.fillRect(w - 74, 14, 58, 34);
    ctx.strokeStyle = '#a8ff78'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(45, 44); ctx.lineTo(58, 22); ctx.moveTo(w - 45, 44); ctx.lineTo(w - 32, 22); ctx.stroke();
    ctx.fillStyle = '#34d399'; ctx.beginPath(); ctx.arc(w * 0.5, 32, 11, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 12; i++) {
      const bh = 8 + Math.sin(i * 0.7 + 0.5) * 8 + 10;
      ctx.fillStyle = i % 2 ? '#7aeafe' : '#bef264';
      ctx.fillRect(22 + i * 15, h - 14 - bh, 9, bh);
    }
  } else if (t === 'aero-pond') {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#7aeafe'); bg.addColorStop(0.5, '#0ea5e9'); bg.addColorStop(1, '#033c73');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(70, 56, 22, 12, 0, 0, Math.PI * 2); ctx.ellipse(150, 38, 16, 9, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#4ade80'; ctx.beginPath(); ctx.arc(42, 30, 12, 0.3, Math.PI * 1.9); ctx.fill();
    ctx.fillStyle = '#ff6b35'; ctx.beginPath(); ctx.ellipse(115, 52, 12, 4.5, -0.2, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'alien-sevasto' || t === 'alien-apollo' || t === 'alien-muthur' || t === 'alien-tracker') {
    const phos = t === 'alien-apollo' ? '#ff9e2c' : t === 'alien-muthur' ? '#4dff9a' : '#18f078';
    ctx.fillStyle = t === 'alien-muthur' ? '#161b18' : t === 'alien-tracker' ? '#273026' : '#c8c4b4';
    ctx.fillRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = '#031209'; ctx.fillRect(18, 16, w - 36, h - 40);
    ctx.strokeStyle = phos; ctx.lineWidth = 2; ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const px = 22 + (i / 24) * (w - 44);
      const py = 46 - Math.sin(i * 0.45) * 14 - Math.cos(i * 0.25) * 6;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.fillStyle = t === 'alien-muthur' ? '#eab308' : '#1e293b';
    ctx.fillRect(22, h - 18, 42, 6);
  } else if (t === 'fo-robco' || t === 'fo-pipboy' || t === 'fo-vegas' || t === 'fo-rocket') {
    const phos = t === 'fo-vegas' ? '#ffc145' : t === 'fo-rocket' ? '#38e8ff' : '#22ff74';
    ctx.fillStyle = t === 'fo-rocket' ? '#a6141b' : t === 'fo-vegas' ? '#2c251d' : '#4a5244';
    ctx.fillRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = t === 'fo-vegas' ? '#180d02' : t === 'fo-rocket' ? '#021622' : '#031c0a';
    ctx.fillRect(18, 16, w - 36, h - 40);
    ctx.strokeStyle = phos; ctx.lineWidth = 2; ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const px = 22 + (i / 24) * (w - 44);
      const py = 48 - Math.abs(Math.sin(i * 0.36)) * 18;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.fillStyle = '#facc15'; ctx.fillRect(w - 58, 12, 34, 6);
  } else if (t === 'shader-solardome') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#0284c7'); sg.addColorStop(0.55, '#bae6fd'); sg.addColorStop(1, '#047857');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.65, 58, Math.PI, 0); ctx.stroke();
    ctx.fillStyle = '#4ade80'; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.85, 62, Math.PI, 0); ctx.fill();
  } else if (t === 'shader-treehouse') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#091428'); sg.addColorStop(0.6, '#1e3a5f'); sg.addColorStop(1, '#071019');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e0f2fe'; ctx.beginPath(); ctx.arc(70, 24, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#062018'; ctx.beginPath(); ctx.moveTo(0, h); ctx.lineTo(50, 44); ctx.lineTo(120, 62); ctx.lineTo(185, 42); ctx.lineTo(w, h); ctx.fill();
    ctx.fillStyle = '#fb923c'; ctx.beginPath(); ctx.arc(38, 36, 5, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'shader-mansion') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#1e1b4b'); sg.addColorStop(0.52, '#f97316'); sg.addColorStop(0.53, '#0284c7'); sg.addColorStop(1, '#082f49');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#18181b'; ctx.fillRect(0, 0, w, 16);
    ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.arc(44, h - 18, 9, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'shader-spacestation') {
    ctx.fillStyle = '#050814'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0284c7'; ctx.beginPath(); ctx.arc(w * 0.55, h * 0.9, 54, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#bae6fd'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(w * 0.55, h * 0.85, 76, 16, -0.25, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.65, 62, 0, Math.PI * 2); ctx.stroke();
  } else if (t === 'shader-lodge') {
    ctx.fillStyle = '#1e293b'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#451a03'; ctx.fillRect(0, 0, w, 14); ctx.fillRect(0, 0, 22, h); ctx.fillRect(w - 22, 0, 22, h);
    ctx.fillStyle = '#f97316'; ctx.beginPath(); ctx.arc(w * 0.5, h - 12, 22, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#fde047'; ctx.beginPath(); ctx.arc(w * 0.5, h - 12, 11, Math.PI, 0); ctx.fill();
  } else if (t === 'shader-ryokan') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#1e1b4b'); sg.addColorStop(0.5, '#6b21a8'); sg.addColorStop(0.51, '#082f49'); sg.addColorStop(1, '#021220');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(150, 24, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fb923c'; ctx.fillRect(36, 18, 12, 16); ctx.fillRect(w - 48, 18, 12, 16);
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.7)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.ellipse(90, 72, 22, 8, 0, 0, Math.PI * 2); ctx.stroke();
  } else if (t === 'shader-vault') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#1f2937'); sg.addColorStop(0.55, '#ea580c'); sg.addColorStop(1, '#431407');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#eab308'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 44, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#22ff74'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(30, h * 0.65); ctx.lineTo(w - 30, h * 0.65); ctx.stroke();
  } else if (t === 'vista-wmp' || t === 'vista-mc' || t === 'vista-bat' || t === 'vista-alch') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#072a52'); sg.addColorStop(1, '#020e1c');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(8, 8, w - 16, h * 0.35);
    if (t === 'vista-bat') {
      ctx.strokeStyle = '#7aeafe'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(w * 0.38, h * 0.52, 24, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#07223d'; ctx.fillRect(w * 0.68, 16, 44, h - 32);
    } else if (t === 'vista-alch') {
      ctx.strokeStyle = '#2dd4bf'; ctx.lineWidth = 2.2; ctx.beginPath();
      for (let x = 14; x <= w - 14; x += 6) {
        const y = h * 0.52 + Math.sin(x * 0.08) * 18;
        if (x === 14) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    } else {
      for (let i = 0; i < 14; i++) {
        const bh = 10 + Math.abs(Math.sin(i * 0.6)) * 34;
        ctx.fillStyle = t === 'vista-mc' ? '#38bdf8' : '#f59e0b';
        ctx.fillRect(18 + i * 13, h - 22 - bh, 8, bh);
      }
      ctx.fillStyle = t === 'vista-mc' ? '#10b981' : '#19b5fe';
      ctx.beginPath(); ctx.arc(w * 0.5, h - 14, 7, 0, Math.PI * 2); ctx.fill();
    }
  } else if (t === 'win8-tiles' || t === 'win8-zune' || t === 'win8-xbox' || t === 'win8-groove') {
    ctx.fillStyle = '#0e0e12'; ctx.fillRect(0, 0, w, h);
    if (t === 'win8-tiles') {
      const tc = ['#00aba9', '#1ba1e2', '#60a917', '#d80073', '#fa6800', '#aa00ff'];
      for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
        ctx.fillStyle = tc[r * 3 + c];
        ctx.fillRect(14 + c * 64, 14 + r * 36, 58, 30);
      }
    } else if (t === 'win8-xbox') {
      for (let k = 1; k <= 4; k++) {
        ctx.strokeStyle = k % 2 ? '#9bf00b' : '#00bcf2'; ctx.lineWidth = 1.6;
        ctx.strokeRect(w * 0.5 - k * 14, h * 0.5 - k * 9, k * 28, k * 18);
      }
    } else {
      for (let i = 0; i < 16; i++) {
        const bh = 8 + Math.abs(Math.cos(i * 0.55)) * 44;
        ctx.fillStyle = t === 'win8-zune' ? (i % 2 ? '#ff2e93' : '#ff7700') : '#1ba1e2';
        ctx.fillRect(14 + i * 12, h - 14 - bh, 8, bh);
      }
    }
  } else if (t === 'viz-fire' || t === 'viz-chrome' || t === 'viz-aurora' || t === 'viz-arctic' || t === 'viz-cyber' || t === 'viz-mist') {
    ctx.fillStyle = '#4b5058'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = (t === 'viz-aurora') ? '#261d48' : (t === 'viz-arctic') ? '#091d3a' : (t === 'viz-chrome') ? '#15181d' : '#030406';
    ctx.fillRect(8, 12, w - 16, h - 28);
    if (t === 'viz-aurora' || t === 'viz-arctic') {
      for (let x = 14; x < w - 14; x += 2) {
        const u = (x - 14) / (w - 28);
        const bh = (8 + Math.abs(Math.sin(u * 15)) * 24) * Math.sin(u * Math.PI);
        ctx.fillStyle = t === 'viz-arctic' ? '#38bdf8' : '#44f5a8';
        ctx.fillRect(x, h * 0.54 - bh, 1.5, bh);
        ctx.globalAlpha = 0.4; ctx.fillRect(x, h * 0.54, 1.5, bh * 0.5); ctx.globalAlpha = 1;
      }
    } else {
      for (let i = 0; i < 18; i++) {
        const bh = 8 + Math.abs(Math.sin(i * 0.7)) * 36;
        ctx.fillStyle = t === 'viz-chrome' ? '#cbd5e1' : t === 'viz-cyber' ? '#fb7185' : t === 'viz-mist' ? '#38bdf8' : '#ff9f0a';
        ctx.fillRect(14 + i * 10.5, h - 20 - bh, 7, bh);
        ctx.fillStyle = t === 'viz-chrome' ? '#f59e0b' : '#ffffff';
        ctx.fillRect(14 + i * 10.5, h - 24 - bh, 7, 2);
      }
    }
  } else if (t === 'abs-attr' || t === 'abs-epi' || t === 'abs-vor' || t === 'abs-harm') {
    ctx.fillStyle = '#04060d'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = c1; ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i <= 60; i++) {
      const a = (i / 60) * Math.PI * 4;
      const r = t === 'abs-attr' ? 28 * Math.sin(a * 1.5) : 32 * Math.cos(a * 0.5);
      const px = w * 0.5 + Math.cos(a) * (r + 12);
      const py = h * 0.5 + Math.sin(a * 1.5) * (r * 0.7 + 10);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  } else if (t === 'abs-flow' || t === 'abs-super') {
    ctx.fillStyle = '#04060d'; ctx.fillRect(0, 0, w, h);
    for (let k = 0; k < 4; k++) {
      ctx.strokeStyle = k % 2 ? c1 : c2; ctx.lineWidth = 1.6; ctx.beginPath();
      for (let i = 0; i <= 50; i++) {
        const a = (i / 50) * Math.PI * 2;
        const r = t === 'abs-flow' ? 22 + k * 7 : 20 + 16 * Math.abs(Math.cos(a * 2.5 + k));
        const px = w * 0.5 + Math.cos(a) * r;
        const py = h * 0.5 + Math.sin(a) * (r * 0.78);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  } else if (t === 'correlometer') {
    ctx.fillStyle = '#090d14'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(10, h * 0.5, w - 20, 1);
    for (let i = 0; i < 18; i++) {
      const v = Math.sin(i * 0.65) * 28;
      ctx.fillStyle = v >= 0 ? '#10b981' : '#ef4444';
      ctx.fillRect(14 + i * 11, v >= 0 ? h * 0.5 - v : h * 0.5, 7, Math.abs(v));
    }
  } else if (t === 'tonnetz') {
    ctx.fillStyle = '#06080f'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(148,163,184,0.3)'; ctx.lineWidth = 1.2;
    const pts = [[70, 32], [115, 32], [160, 32], [92, 68], [138, 68]];
    ctx.beginPath();
    ctx.moveTo(70, 32); ctx.lineTo(160, 32); ctx.moveTo(92, 68); ctx.lineTo(138, 68);
    ctx.moveTo(70, 32); ctx.lineTo(92, 68); ctx.lineTo(115, 32); ctx.lineTo(138, 68); ctx.lineTo(160, 32);
    ctx.stroke();
    for (let i = 0; i < pts.length; i++) {
      ctx.fillStyle = i < 3 ? '#fbbf24' : '#38bdf8';
      ctx.beginPath(); ctx.arc(pts[i][0], pts[i][1], 5, 0, Math.PI * 2); ctx.fill();
    }
  } else if (t === 'aero-bento' || t === 'aero-metro') {
    const sg = ctx.createLinearGradient(0, 0, w, h);
    sg.addColorStop(0, t === 'aero-bento' ? '#041d3d' : '#06332a'); sg.addColorStop(1, '#020b18');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = c1; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(42, 42, 16, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 12; i++) {
      const bh = 10 + Math.abs(Math.sin(i * 0.7)) * 28;
      ctx.fillStyle = i % 2 ? c1 : c2;
      ctx.fillRect(72 + i * 11, h - 14 - bh, 7, bh);
    }
  } else if (t === 'alien-tuner' || t === 'alien-nostromo' || t === 'fo-holotape' || t === 'fo-enclave') {
    const phos = t === 'fo-holotape' ? '#4ade80' : t === 'fo-enclave' ? '#4effb8' : t === 'alien-nostromo' ? '#eab308' : '#10f58c';
    ctx.fillStyle = t === 'alien-nostromo' ? '#cfc9b8' : t === 'fo-enclave' ? '#171a1f' : '#22312c';
    ctx.fillRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = '#03120b'; ctx.fillRect(20, 16, w - 40, h - 38);
    ctx.strokeStyle = phos; ctx.lineWidth = 2; ctx.beginPath();
    for (let i = 0; i <= 20; i++) {
      const px = 24 + (i / 20) * (w - 48);
      const py = 46 - Math.abs(Math.sin(i * 0.42)) * 18;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  } else if (t === 'shader-vistadream' || t === 'shader-win8' || t === 'shader-kaleid' || t === 'shader-wormhole' || t === 'shader-julia' || t === 'shader-abyssal' || t === 'shader-rainloft') {
    const sg = ctx.createLinearGradient(0, 0, w, h);
    sg.addColorStop(0, t === 'shader-win8' ? '#00aba9' : t === 'shader-kaleid' ? '#701a75' : t === 'shader-abyssal' ? '#083344' : t === 'shader-rainloft' ? '#1e1b4b' : '#041d3d');
    sg.addColorStop(1, t === 'shader-vistadream' ? '#10b981' : '#020612');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = c1; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 24, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = c2;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 36, 0, Math.PI * 1.5); ctx.stroke();
  } else if (t === 'art-jelly') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#02101e'); sg.addColorStop(1, '#032038');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    for (let j = 0; j < 2; j++) {
      const jx = j === 0 ? w * 0.36 : w * 0.68, jy = j === 0 ? 40 : 32, jr = j === 0 ? 18 : 13;
      ctx.fillStyle = j === 0 ? 'rgba(34,211,238,0.45)' : 'rgba(52,211,153,0.45)';
      ctx.beginPath(); ctx.arc(jx, jy, jr, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = j === 0 ? '#a5f3fc' : '#a7f3d0'; ctx.lineWidth = 1.3; ctx.stroke();
      for (let tI = -1; tI <= 1; tI++) {
        ctx.beginPath(); ctx.moveTo(jx + tI * 5, jy);
        ctx.quadraticCurveTo(jx + tI * 7 + 4, jy + 18, jx + tI * 5 - 3, jy + 34); ctx.stroke();
      }
    }
  } else if (t === 'art-astro') {
    ctx.fillStyle = '#060a16'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#d4a34a'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 34, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(212,163,74,0.45)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 22, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#38bdf8'; ctx.beginPath(); ctx.arc(w * 0.5 + 22, h * 0.5 - 6, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fb923c'; ctx.beginPath(); ctx.arc(w * 0.5 - 28, h * 0.5 + 16, 4, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'art-kintsugi') {
    ctx.fillStyle = '#0b0c10'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f59e0b'; ctx.beginPath(); ctx.arc(w * 0.72, 28, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1d222e'; ctx.beginPath(); ctx.moveTo(0, h); ctx.lineTo(w * 0.4, 46); ctx.lineTo(w, h); ctx.fill();
    ctx.strokeStyle = '#fef08a'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(28, 20); ctx.lineTo(74, 42); ctx.lineTo(118, 36); ctx.lineTo(164, 62); ctx.stroke();
    ctx.strokeStyle = 'rgba(226,232,240,0.45)'; ctx.beginPath(); ctx.moveTo(0, h - 18); ctx.quadraticCurveTo(w * 0.5, 58, w, h - 14); ctx.stroke();
  } else if (t === 'art-rose') {
    ctx.fillStyle = '#09080c'; ctx.fillRect(0, 0, w, h);
    const cols = ['#ef4444', '#3b82f6', '#fbbf24', '#10b981', '#a855f7', '#06b6d4'];
    for (let i = 0; i < 12; i++) {
      const a0 = (i / 12) * Math.PI * 2, a1 = ((i + 1) / 12) * Math.PI * 2;
      ctx.fillStyle = cols[i % 6];
      ctx.beginPath(); ctx.moveTo(w * 0.5, h * 0.5); ctx.arc(w * 0.5, h * 0.5, 36, a0, a1); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = '#08090d'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 36, 0, Math.PI * 2); ctx.arc(w * 0.5, h * 0.5, 16, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fde047'; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 7, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'shader-mycelium') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#021519'); sg.addColorStop(1, '#072b28');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    for (let m = 0; m < 3; m++) {
      const mx = w * (0.28 + m * 0.22), my = 50 - (m === 1 ? 10 : 0), mr = m === 1 ? 18 : 13;
      ctx.fillStyle = m === 1 ? '#5eead4' : '#818cf8';
      ctx.beginPath(); ctx.arc(mx, my, mr, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(204,251,241,0.5)'; ctx.fillRect(mx - 2, my, 4, h - my - 14);
    }
  } else if (t === 'shader-origami') {
    const sg = ctx.createLinearGradient(0, 0, w, h);
    sg.addColorStop(0, '#050814'); sg.addColorStop(1, '#1e1b4b');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(56,189,248,0.45)';
    ctx.beginPath(); ctx.moveTo(w * 0.5, 14); ctx.lineTo(w * 0.5 + 26, h * 0.5); ctx.lineTo(w * 0.5, h - 18); ctx.lineTo(w * 0.5 - 26, h * 0.5); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#e879f9'; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(w * 0.5 - 26, h * 0.5); ctx.lineTo(w * 0.5 + 26, h * 0.5); ctx.moveTo(w * 0.5, 14); ctx.lineTo(w * 0.5, h - 18); ctx.stroke();
  } else if (t === 'ukiyo-wave' || t === 'shader-hokusai') {
    ctx.fillStyle = '#e7dac2'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#344966'; ctx.beginPath(); ctx.moveTo(w * 0.45, 68); ctx.lineTo(w * 0.66, 40); ctx.lineTo(w * 0.88, 68); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f7f1e3'; ctx.beginPath(); ctx.moveTo(w * 0.60, 48); ctx.lineTo(w * 0.66, 40); ctx.lineTo(w * 0.72, 48); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#15325b';
    ctx.beginPath(); ctx.moveTo(0, h); ctx.lineTo(0, 42); ctx.quadraticCurveTo(60, 14, 118, 28); ctx.quadraticCurveTo(80, 48, 96, h); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#f7f1e3'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(10, 38); ctx.quadraticCurveTo(64, 16, 118, 28); ctx.stroke();
  } else if (t === 'ukiyo-fuji') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#12345e'); sg.addColorStop(1, '#c9d7e0');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d14328'; ctx.beginPath(); ctx.moveTo(28, h); ctx.quadraticCurveTo(105, 58, 134, 18); ctx.lineTo(154, 18); ctx.quadraticCurveTo(182, 58, w, h); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f7f3e8'; ctx.beginPath(); ctx.moveTo(126, 29); ctx.lineTo(134, 18); ctx.lineTo(154, 18); ctx.lineTo(162, 29); ctx.closePath(); ctx.fill();
  } else if (t === 'ukiyo-falls') {
    ctx.fillStyle = '#e5d8bc'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#2d3129'; ctx.fillRect(0, 0, 56, h); ctx.fillRect(w - 56, 0, 56, h);
    for (let i = 0; i < 6; i++) {
      ctx.strokeStyle = i % 2 === 0 ? '#163c6e' : '#3a74a8'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(80 + i * 11, 8); ctx.quadraticCurveTo(72 + i * 14, 48, 62 + i * 18, h - 10); ctx.stroke();
    }
    ctx.fillStyle = '#c83e2b'; ctx.beginPath(); ctx.arc(38, 16, 10, 0, Math.PI * 2); ctx.arc(w - 36, 18, 10, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'ukiyo-cranes') {
    ctx.fillStyle = '#ece1ca'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#dc2626'; ctx.beginPath(); ctx.arc(w * 0.72, 32, 16, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1f4d3a'; ctx.beginPath(); ctx.ellipse(42, 24, 34, 14, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(w * 0.56, 48, 14, 5, -0.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#9aaab8'; ctx.fillRect(0, h - 22, w, 22);
  } else if (t === 'wyland-whales' || t === 'shader-wyland') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#0891b2'); sg.addColorStop(1, '#041d3c');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#163554'; ctx.beginPath(); ctx.ellipse(w * 0.5, 44, 42, 13, -0.05, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7dd3fc'; ctx.beginPath(); ctx.moveTo(w * 0.54, 48); ctx.lineTo(w * 0.42, 74); ctx.lineTo(w * 0.48, 50); ctx.closePath(); ctx.fill();
  } else if (t === 'wyland-dolphins') {
    ctx.fillStyle = '#db2777'; ctx.fillRect(0, 0, w, 34);
    ctx.fillStyle = '#0891b2'; ctx.fillRect(0, 34, w, h - 34);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, 34); ctx.quadraticCurveTo(w * 0.5, 24, w, 34); ctx.stroke();
    ctx.fillStyle = '#1e293b'; ctx.beginPath(); ctx.ellipse(w * 0.45, 58, 20, 6, -0.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(w * 0.68, 66, 16, 5, 0.15, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'wyland-honu') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#0ea5e9'); sg.addColorStop(1, '#062c49');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#92400e'; ctx.beginPath(); ctx.ellipse(76, 48, 16, 10, -0.15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0f172a'; ctx.beginPath(); ctx.moveTo(160, 36); ctx.lineTo(136, 18); ctx.lineTo(132, 36); ctx.lineTo(138, 54); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fde047'; ctx.beginPath(); ctx.arc(54, 72, 3, 0, Math.PI * 2); ctx.arc(110, 70, 3, 0, Math.PI * 2); ctx.arc(165, 72, 3, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'wyland-orcas') {
    ctx.fillStyle = '#020617'; ctx.fillRect(0, 0, w, 38);
    ctx.fillStyle = 'rgba(52,211,153,0.45)'; ctx.beginPath(); ctx.moveTo(0, 38); ctx.quadraticCurveTo(w * 0.5, 6, w, 38); ctx.fill();
    ctx.fillStyle = '#062c49'; ctx.fillRect(0, 38, w, h - 38);
    ctx.fillStyle = '#070a10'; ctx.beginPath(); ctx.ellipse(w * 0.5, 62, 32, 9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(w * 0.46, 54); ctx.lineTo(w * 0.42, 34); ctx.lineTo(w * 0.50, 54); ctx.fill();
    ctx.fillStyle = '#f8fafc'; ctx.beginPath(); ctx.ellipse(w * 0.56, 60, 4, 2, 0, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'car-xe744' || t === 'car-xe8' || t === 'car-jdm-tower') {
    ctx.fillStyle = t === 'car-jdm-tower' ? '#c2a986' : '#12141a'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#181b22'; ctx.fillRect(14, 10, w - 28, h - 20);
    ctx.fillStyle = '#04070c'; ctx.fillRect(26, 18, w - 52, h - 38);
    const cols = t === 'car-xe8' ? 7 : 14;
    const bw = (w - 72) / cols;
    for (let i = 0; i < cols; i++) {
      const hh = 20 + Math.abs(Math.sin(i * 0.65)) * 26;
      const bx = 36 + i * bw;
      ctx.fillStyle = '#3b82f6'; ctx.fillRect(bx, h - 26 - hh * 0.45, bw - 3, hh * 0.45);
      ctx.fillStyle = '#fef08a'; ctx.fillRect(bx, h - 26 - hh * 0.55, bw - 3, 2);
      ctx.fillStyle = t === 'car-xe8' ? '#ef5324' : '#ffa72b'; ctx.fillRect(bx, h - 26 - hh, bw - 3, hh * 0.42);
    }
    if (t === 'car-jdm-tower') {
      ctx.fillStyle = '#38bdf8'; ctx.fillRect(42, h - 20, w - 84, 8);
    }
  } else if (t === 'car-xe90' || t === 'car-alp3331') {
    ctx.fillStyle = t === 'car-alp3331' ? '#252a32' : '#12141a'; ctx.fillRect(0, 0, w, h);
    const led = t === 'car-alp3331' ? '#4ef288' : '#ff7d1c';
    for (let i = 0; i < 9; i++) {
      const sx = 28 + i * 19;
      ctx.fillStyle = '#050608'; ctx.fillRect(sx, 18, 6, h - 36);
      const py = 30 + Math.sin(i * 0.7) * 18;
      ctx.fillStyle = '#1d222b'; ctx.fillRect(sx - 4, py, 14, 10);
      ctx.fillStyle = led; ctx.fillRect(sx - 2, py + 4, 10, 2.5);
    }
  } else if (t === 'car-alp7930') {
    ctx.fillStyle = '#252a32'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#66f59e'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(46, h * 0.5, 22, -Math.PI * 0.85, Math.PI * 0.65); ctx.stroke();
    ctx.fillStyle = '#06140c'; ctx.fillRect(92, 22, w - 108, h - 44);
    ctx.fillStyle = '#66f59e'; ctx.fillRect(104, 34, 60, 14);
    for (let i = 0; i < 8; i++) ctx.fillRect(104 + i * 12, h - 30 - (i % 3) * 6, 8, 8 + (i % 3) * 6);
  } else if (t === 'car-blackpanel') {
    ctx.fillStyle = '#080a0f'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#02050a'; ctx.fillRect(18, 18, w - 36, h - 36);
    ctx.strokeStyle = '#7dd3fc'; ctx.lineWidth = 2;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.fillStyle = '#93c5fd';
    for (let i = 0; i < 12; i++) {
      const hh = 12 + Math.abs(Math.cos(i * 0.7)) * 22;
      ctx.fillRect(48 + i * 10, h - 24 - hh, 7, hh);
    }
    ctx.fillStyle = '#ffffff'; ctx.fillRect(32, 28, 34, 12);
  } else if (t === 'car-xplod') {
    ctx.fillStyle = '#07090e'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#020714'; ctx.fillRect(14, 16, w - 28, h - 32);
    ctx.fillStyle = '#38bdf8';
    for (let i = 0; i < 4; i++) {
      const hh = 16 + i * 7;
      ctx.fillRect(20 + i * 7, h - 22 - hh, 5, hh);
      ctx.fillRect(w - 25 - i * 7, h - 22 - hh, 5, hh);
    }
    ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(w * 0.5 - 32, h * 0.5, 22, Math.PI * 0.65, Math.PI * 1.35); ctx.stroke();
    ctx.beginPath(); ctx.arc(w * 0.5 + 32, h * 0.5, 22, -Math.PI * 0.35, Math.PI * 0.35); ctx.stroke();
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(w * 0.5 - 24, 24, 12, 5); ctx.fillRect(w * 0.5 - 6, 24, 12, 5); ctx.fillRect(w * 0.5 + 12, 24, 12, 5);
    ctx.fillStyle = '#bfdbfe';
    for (let i = 0; i < 8; i++) {
      const hh = 8 + Math.abs(Math.sin(i * 0.85)) * 24;
      ctx.fillRect(w * 0.5 - 30 + i * 8, h - 22 - hh, 6, hh);
    }
  } else if (t === 'car-mobile-es') {
    ctx.fillStyle = '#080a0f'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0f131b'; ctx.fillRect(16, 12, w - 32, h - 26);
    for (let i = 0; i < 12; i++) {
      const py = 26 + (Math.sin(i * 0.55) * 18 + 18);
      ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(26 + i * 14, 24, 10, 48);
      ctx.fillStyle = '#f4ca46'; ctx.fillRect(26 + i * 14, py, 10, 6);
    }
    ctx.fillStyle = '#facc15'; ctx.fillRect(w - 28, h - 18, 10, 10);
  } else if (t === 'shader-carcockpit') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#040918'); sg.addColorStop(0.55, '#0b182e'); sg.addColorStop(1, '#07090d');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ffa72b'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(w * 0.45, 36); ctx.lineTo(24, h - 22); ctx.moveTo(w * 0.55, 36); ctx.lineTo(w - 24, h - 22); ctx.stroke();
    ctx.fillStyle = '#07090d'; ctx.fillRect(0, h - 26, w, 26);
    ctx.fillStyle = '#38bdf8'; ctx.fillRect(w * 0.52, h - 20, 64, 14);
  } else if (t === 'car-pioneer-oel') {
    ctx.fillStyle = '#94a3b8'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(30, h * 0.5, 16, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#02070e'; ctx.fillRect(56, 16, w - 76, h - 32);
    ctx.fillStyle = '#72f2ff';
    for (let i = 0; i < 12; i++) {
      const hh = 10 + Math.abs(Math.sin(i * 0.6)) * 26;
      ctx.fillRect(66 + i * 11, h - 22 - hh, 7, hh);
    }
    ctx.fillStyle = '#ffffff'; ctx.fillRect(88, 26, 26, 10);
  } else if (t === 'car-kenwood-kdc') {
    ctx.fillStyle = '#1e2430'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e11d48'; ctx.fillRect(10, 14, 5, h - 28);
    ctx.fillStyle = '#030812'; ctx.fillRect(24, 14, w - 40, h - 28);
    for (let r = 2; r >= 0; r--) {
      ctx.strokeStyle = r === 0 ? '#38bdf8' : (r === 1 ? '#4ade80' : '#f43f5e');
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let c = 0; c < 10; c++) {
        const px2 = 34 + c * 17;
        const py2 = h - 24 - r * 14 - Math.abs(Math.sin(c * 0.9 + r)) * 22;
        if (c === 0) ctx.moveTo(px2, py2); else ctx.lineTo(px2, py2);
      }
      ctx.stroke();
    }
  } else if (t === 'car-clarion-vrx') {
    ctx.fillStyle = '#161b22'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#64748b'; ctx.fillRect(24, 6, w - 48, h - 30);
    ctx.fillStyle = '#1e1b4b'; ctx.fillRect(32, 12, w - 64, h - 42);
    ctx.fillStyle = '#f97316'; ctx.beginPath(); ctx.arc(w * 0.5, 42, 16, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#38bdf8'; ctx.fillRect(32, 42, w - 64, 2);
    ctx.fillStyle = '#334155'; ctx.fillRect(24, h - 20, w - 48, 16);
  } else if (t === 'car-panasonic-tube') {
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(0, 0, w, h);
    for (let s = 0; s < 2; s++) {
      const cx2 = s === 0 ? 44 : w - 44;
      ctx.fillStyle = '#fef3c7'; ctx.beginPath(); ctx.arc(cx2, h * 0.48, 26, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx2, h * 0.56); ctx.lineTo(cx2 + 10, h * 0.30); ctx.stroke();
    }
    ctx.fillStyle = '#090705'; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.42, 22, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffb74d'; ctx.fillRect(w * 0.5 - 6, h * 0.32, 12, 20);
  } else if (t === 'car-jvc-kameleon') {
    ctx.fillStyle = '#090b10'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#94a3b8'; ctx.fillRect(14, 12, w - 28, 2);
    ctx.fillStyle = '#0369a1'; ctx.fillRect(24, 22, w - 58, h - 42);
    ctx.fillStyle = '#f97316'; ctx.fillRect(54, 42, 22, 10);
    ctx.fillStyle = '#facc15'; ctx.fillRect(110, 56, 20, 9);
    ctx.fillStyle = '#5eead4';
    for (let i = 0; i < 10; i++) ctx.fillRect(34 + i * 13, h - 32 - (i % 3) * 6, 8, 8 + (i % 3) * 6);
  } else if (t === 'car-clarion-eqs') {
    ctx.fillStyle = '#0b0e14'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#020814'; ctx.fillRect(24, 10, w - 48, 38);
    ctx.fillStyle = '#38bdf8';
    for (let i = 0; i < 12; i++) ctx.fillRect(32 + i * 13, 44 - ((i % 4) + 1) * 6, 8, ((i % 4) + 1) * 6);
    ctx.fillStyle = '#181e28'; ctx.fillRect(18, 56, w - 36, 46);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2;
    for (let k = 0; k < 7; k++) {
      ctx.beginPath(); ctx.arc(34 + k * 25, 79, 8, 0, Math.PI * 2); ctx.stroke();
    }
  } else if (t === 'car-eclipse-dsp') {
    ctx.fillStyle = '#1c212b'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#04070b'; ctx.fillRect(34, 14, w - 68, h - 28);
    ctx.strokeStyle = '#4ef288'; ctx.lineWidth = 1.6;
    ctx.strokeRect(46, 24, 46, h - 48);
    ctx.beginPath(); ctx.arc(69, h * 0.5, 14, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#4ef288';
    for (let i = 0; i < 8; i++) ctx.fillRect(104 + i * 10, h - 22 - (12 + (i % 4) * 8), 7, 12 + (i % 4) * 8);
  } else if (t === 'car-alpine-iva') {
    ctx.fillStyle = '#161b22'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#030b1a'; ctx.fillRect(20, 12, w - 40, h - 32);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(28, 48); ctx.bezierCurveTo(w * 0.35, 18, w * 0.65, 76, w - 28, 42); ctx.stroke();
    ctx.fillStyle = '#38bdf8';
    for (let i = 0; i < 6; i++) ctx.fillRect(24 + i * 30, h - 14, 22, 6);
  } else if (t === 'car-nakamichi-cd700') {
    ctx.fillStyle = '#0b0d12'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ffa828'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(24, h * 0.5, 13, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(w - 24, h * 0.5, 13, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#040507'; ctx.fillRect(46, 16, w - 92, h - 32);
    ctx.fillStyle = '#ffa828';
    ctx.fillRect(56, 26, 84, 7); ctx.fillRect(56, 38, 68, 7);
    for (let i = 0; i < 10; i++) ctx.fillRect(56 + i * 11, h - 22 - (8 + (i % 4) * 6), 8, 8 + (i % 4) * 6);
  } else if (t === 'shader-carvideo') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#04081a'); sg.addColorStop(0.55, '#120826'); sg.addColorStop(1, '#07090d');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(w * 0.44, 34); ctx.lineTo(22, h - 26); ctx.moveTo(w * 0.56, 34); ctx.lineTo(w - 22, h - 26); ctx.stroke();
    ctx.fillStyle = '#07090d'; ctx.fillRect(0, h - 30, w, 30);
    ctx.fillStyle = '#ec4899'; ctx.fillRect(w * 0.46, h - 26, 72, 18);
  } else if (t === 'car-pioneer-p99rs') {
    ctx.fillStyle = '#0a0c10'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e2e8f0'; ctx.fillRect(14, 12, w - 28, 2);
    ctx.fillStyle = '#020408'; ctx.fillRect(42, 20, w - 84, h - 40);
    ctx.fillStyle = '#e2f1ff';
    for (let i = 0; i < 16; i++) {
      const hh = 8 + Math.abs(Math.sin(i * 0.5)) * 28;
      ctx.fillRect(50 + i * 7.5, h - 24 - hh, 5, hh);
    }
  } else if (t === 'car-mcintosh-mx406') {
    ctx.fillStyle = '#06080c'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(4, 4, 14, h - 8); ctx.fillRect(w - 18, 4, 14, h - 8);
    ctx.fillStyle = '#1d4ed8'; ctx.fillRect(28, 12, 72, 34); ctx.fillRect(w - 100, 12, 72, 34);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(64, 42); ctx.lineTo(76, 20); ctx.moveTo(w - 64, 42); ctx.lineTo(w - 50, 20); ctx.stroke();
    ctx.fillStyle = '#4ef288';
    for (let i = 0; i < 6; i++) ctx.fillRect(42 + i * 24, h - 24, 16, 12);
  } else if (t === 'car-alpine-7909') {
    ctx.fillStyle = '#1d222b'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#041209'; ctx.fillRect(36, 12, w - 72, 24);
    ctx.fillStyle = '#4ef288';
    for (let i = 0; i < 6; i++) ctx.fillRect(36 + i * 26, 42, 18, 12);
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = '#050608'; ctx.fillRect(98 + i * 16, 60, 5, 28);
      ctx.fillStyle = '#4ef288'; ctx.fillRect(96 + i * 16, 68 + (i % 3) * 5, 9, 4);
    }
  } else if (t === 'car-pioneer-carrozzeria') {
    ctx.fillStyle = '#b4bcc8'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#020914'; ctx.fillRect(36, 12, w - 72, h - 24);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(72, 36, 16, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#facc15';
    ctx.beginPath(); ctx.arc(w - 72, 36, 16, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#38bdf8';
    for (let i = 0; i < 10; i++) ctx.fillRect(48 + i * 12, h - 20 - (6 + (i % 4) * 5), 8, 6 + (i % 4) * 5);
  } else if (t === 'car-cyber-kitt') {
    ctx.fillStyle = '#0f1217'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ef4444'; ctx.fillRect(62, 10, 96, 7);
    for (let c = 0; c < 3; c++) ctx.fillRect(30 + c * 16, 30, 10, 44);
    ctx.fillStyle = '#021208'; ctx.fillRect(90, 26, 80, 56);
    ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(96, 60); ctx.lineTo(116, 40); ctx.lineTo(136, 66); ctx.lineTo(164, 44); ctx.stroke();
    ctx.fillStyle = '#ef4444'; ctx.fillRect(w - 38, 28, 24, 24);
  } else if (t === 'car-cyber-hud') {
    ctx.fillStyle = '#050812'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(38, h * 0.5, 20, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(w - 38, h * 0.5, 20, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(68, 44); ctx.bezierCurveTo(96, 18, 124, 68, 152, 42); ctx.stroke();
    ctx.fillStyle = '#38bdf8';
    for (let i = 0; i < 10; i++) ctx.fillRect(68 + i * 8.5, h - 22 - (8 + (i % 4) * 4), 6, 8 + (i % 4) * 4);
  } else if (t === 'car-blaupunkt-bremen') {
    ctx.fillStyle = '#181b21'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#2563eb'; ctx.beginPath(); ctx.arc(20, 18, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1a0c02'; ctx.fillRect(36, 14, w - 72, 24);
    ctx.strokeStyle = '#ff8c1a'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(64, 26, 7, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(94, 26, 7, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = '#040507'; ctx.fillRect(36 + i * 20, 48, 5, 36);
      ctx.fillStyle = '#ff8c1a'; ctx.fillRect(33 + i * 20, 56 + (i % 3) * 6, 11, 5);
    }
  } else if (t === 'car-denon-dct') {
    ctx.fillStyle = '#d1d5db'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d97706'; ctx.fillRect(10, 10, w - 20, 4);
    ctx.fillStyle = '#050608'; ctx.fillRect(42, 20, w - 84, h - 40);
    ctx.fillStyle = '#ffb84d';
    for (let i = 0; i < 12; i++) ctx.fillRect(50 + i * 10, h - 24 - (10 + (i % 4) * 6), 7, 10 + (i % 4) * 6);
  } else if (t === 'shader-carsunset') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#4c1d95'); sg.addColorStop(0.55, '#f97316'); sg.addColorStop(1, '#09070d');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fde047'; ctx.beginPath(); ctx.arc(w * 0.36, 38, 16, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#09070d'; ctx.fillRect(0, h - 26, w, 26);
    ctx.fillStyle = '#f97316'; ctx.fillRect(w * 0.48, h - 22, 66, 16);
  } else if (t === 'shader-carcyber') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#020617'); sg.addColorStop(0.55, '#3b0764'); sg.addColorStop(1, '#050811');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2;
    ctx.strokeRect(w * 0.25, 14, w * 0.5, 42);
    ctx.fillStyle = '#050811'; ctx.fillRect(0, h - 28, w, 28);
    ctx.fillStyle = '#38bdf8'; ctx.fillRect(w * 0.24, h - 24, 112, 16);
  } else if (t === 'car-sony-cdx-m8800') {
    ctx.fillStyle = '#07090e'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#02091c'; ctx.fillRect(18, 16, w - 58, h - 32);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.6;
    ctx.strokeRect(w * 0.36, 28, 36, 22);
    ctx.fillStyle = '#7dd3fc';
    for (let i = 0; i < 12; i++) ctx.fillRect(26 + i * 10.5, h - 22 - (8 + (i % 5) * 4), 7, 8 + (i % 5) * 4);
    ctx.strokeStyle = '#38bdf8'; ctx.beginPath(); ctx.arc(w - 20, h * 0.5, 10, 0, Math.PI * 2); ctx.stroke();
  } else if (t === 'car-alpine-cda9887') {
    ctx.fillStyle = '#14171f'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(26, 36, 13, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#020408'; ctx.fillRect(50, 16, w - 70, h - 32);
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 10; i++) ctx.fillRect(56 + i * 7, h - 22 - (10 + (i % 4) * 6), 5, 10 + (i % 4) * 6);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.4; ctx.strokeRect(w - 60, 26, 30, 44);
  } else if (t === 'car-pioneer-deh-p9400mp') {
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#020a18'; ctx.fillRect(42, 16, w - 84, h - 32);
    ctx.strokeStyle = '#67e8f9'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(72, 48, 16, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#67e8f9';
    for (let i = 0; i < 8; i++) ctx.fillRect(100 + i * 8, h - 24 - (8 + (i % 4) * 6), 5, 8 + (i % 4) * 6);
  } else if (t === 'car-kenwood-kvt819') {
    ctx.fillStyle = '#070a12'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0b101b'; ctx.fillRect(18, 10, w - 36, 56);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(46, 38, 14, Math.PI * 0.75, Math.PI * 2.1); ctx.stroke();
    ctx.strokeStyle = '#f43f5e';
    ctx.beginPath(); ctx.arc(w - 46, 38, 14, Math.PI * 0.75, Math.PI * 2.1); ctx.stroke();
    ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.arc(w * 0.5, 34, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1e293b'; ctx.fillRect(18, 72, w - 36, 18);
    ctx.fillStyle = '#f43f5e'; ctx.fillRect(54, 77, w - 108, 3);
  } else if (t === 'car-clarion-drz9255') {
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d97706'; ctx.fillRect(10, 8, w - 20, 3); ctx.fillRect(10, h - 11, w - 20, 3);
    ctx.fillStyle = '#04060a'; ctx.fillRect(50, 18, w - 68, h - 36);
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 12; i++) ctx.fillRect(56 + i * 9.5, h - 24 - (8 + (i % 5) * 4), 6, 8 + (i % 5) * 4);
    ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(28, h * 0.5, 13, 0, Math.PI * 2); ctx.stroke();
  } else if (t === 'car-sony-xr-c900') {
    ctx.fillStyle = '#181b22'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#b45309'; ctx.fillRect(14, 10, w - 28, 2); ctx.fillRect(14, 52, w - 28, 2);
    ctx.fillStyle = '#080503'; ctx.fillRect(46, 16, 118, 28);
    ctx.fillStyle = '#ff9d2e'; ctx.beginPath(); ctx.arc(68, 30, 6, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(92, 30, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#04070d'; ctx.fillRect(16, 58, 92, 32);
    ctx.fillStyle = '#38bdf8'; for (let i = 0; i < 8; i++) ctx.fillRect(22 + i * 10, 86 - (6 + (i % 4) * 5), 7, 6 + (i % 4) * 5);
    ctx.fillStyle = '#ff9d2e'; for (let i = 0; i < 6; i++) ctx.fillRect(118 + i * 14, 62 + (i % 3) * 6, 8, 5);
  } else if (t === 'car-jdm-s2000-cluster') {
    ctx.fillStyle = '#06070a'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ff7b1c'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(32, 42); ctx.quadraticCurveTo(w * 0.5, 8, w - 32, 34); ctx.stroke();
    ctx.fillStyle = '#ef4444'; ctx.fillRect(w - 58, 22, 26, 8);
    ctx.fillStyle = '#ff7b1c'; ctx.fillRect(w * 0.5 - 24, 34, 48, 20);
    ctx.fillStyle = '#14171f'; ctx.fillRect(20, 64, w - 40, 28);
    ctx.fillStyle = '#ff7b1c'; for (let i = 0; i < 10; i++) ctx.fillRect(54 + i * 10, 88 - (6 + (i % 4) * 4), 6, 6 + (i % 4) * 4);
  } else if (t === 'car-audiocontrol-eqs') {
    ctx.fillStyle = '#283242'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#38bdf8'; ctx.fillRect(14, 10, w - 28, 2); ctx.fillRect(14, 52, w - 28, 2);
    ctx.fillStyle = '#04060a'; ctx.fillRect(16, 16, w - 32, 30);
    for (let i = 0; i < 18; i++) {
      ctx.fillStyle = i % 5 === 4 ? '#ef4444' : '#4ef288';
      ctx.fillRect(22 + i * 9.5, 42 - (8 + (i % 4) * 5), 6, 8 + (i % 4) * 5);
    }
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(34, 72, 10, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(64, 72, 10, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 6; i++) ctx.fillRect(96 + i * 16, 62 + (i % 3) * 6, 8, 5);
  } else if (t === 'shader-carrain') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#071222'); sg.addColorStop(0.55, '#0f283c'); sg.addColorStop(1, '#080605');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(125,211,252,0.7)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(w * 0.28, h - 22); ctx.lineTo(w * 0.54, 18); ctx.stroke();
    ctx.fillStyle = '#0b0a09'; ctx.fillRect(0, h - 26, w, 26);
    ctx.fillStyle = '#ff8c1a'; ctx.fillRect(w * 0.48, h - 22, 66, 16);
  } else if (t === 'shader-cararcade') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#1e1b4b'); sg.addColorStop(0.52, '#f97316'); sg.addColorStop(1, '#0c0914');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f43f5e'; ctx.fillRect(28, h - 42, 14, 18); ctx.fillStyle = '#ffffff'; ctx.fillRect(w - 42, h - 42, 14, 18);
    ctx.fillStyle = '#090910'; ctx.fillRect(0, h - 26, w, 26);
    ctx.fillStyle = '#4ef288'; ctx.fillRect(w * 0.48, h - 22, 68, 16);
  } else if (t === 'phen-ferrofluid') {
    ctx.fillStyle = '#070b14'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(56,189,248,0.28)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.54, 68, 22, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#0e1726';
    ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.58, 52, 16, 0, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 9; i++) {
      const sx = w * 0.5 + (i - 4) * 10;
      const sh = 26 - Math.abs(i - 4) * 4.2;
      ctx.fillStyle = '#1e293b';
      ctx.beginPath(); ctx.moveTo(sx - 5, h * 0.58); ctx.lineTo(sx, h * 0.58 - sh); ctx.lineTo(sx + 5, h * 0.58); ctx.fill();
      ctx.strokeStyle = '#7dd3fc'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(sx - 1.5, h * 0.56); ctx.lineTo(sx, h * 0.58 - sh + 2); ctx.stroke();
    }
  } else if (t === 'phen-tesla-plasma') {
    ctx.fillStyle = '#070312'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(232,121,249,0.42)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 38, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const ex = w * 0.5 + Math.cos(a) * 37, ey = h * 0.5 + Math.sin(a) * 37;
      ctx.strokeStyle = i % 2 === 0 ? '#e879f9' : '#a855f7'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(w * 0.5, h * 0.5);
      ctx.quadraticCurveTo(w * 0.5 + Math.cos(a + 0.35) * 20, h * 0.5 + Math.sin(a + 0.35) * 20, ex, ey);
      ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(ex, ey, 2.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#fdf4ff'; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 7, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'phen-cymatic-water') {
    ctx.fillStyle = '#04101f'; ctx.fillRect(0, 0, w, h);
    for (let r = 10; r <= 38; r += 9) {
      ctx.strokeStyle = r === 28 ? '#7dd3fc' : 'rgba(56,189,248,0.52)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, r, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(224,242,254,0.65)'; ctx.lineWidth = 1.1;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI;
      ctx.beginPath();
      ctx.moveTo(w * 0.5 - Math.cos(a) * 38, h * 0.5 - Math.sin(a) * 38);
      ctx.lineTo(w * 0.5 + Math.cos(a) * 38, h * 0.5 + Math.sin(a) * 38);
      ctx.stroke();
    }
  } else if (t === 'phen-aurora-magnetosphere') {
    ctx.fillStyle = '#030814'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(56,189,248,0.45)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(w * 0.56, h * 0.5, 40, Math.PI * 0.62, Math.PI * 1.38); ctx.stroke();
    ctx.strokeStyle = 'rgba(52,211,153,0.65)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.ellipse(w * 0.42, h * 0.5, 22, 26, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(w * 0.66, h * 0.5, 22, 26, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#0ea5e9'; ctx.beginPath(); ctx.arc(w * 0.54, h * 0.5, 13, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#34d399'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.ellipse(w * 0.54, h * 0.39, 8, 3, 0, 0, Math.PI * 2); ctx.stroke();
  } else if (t === 'phen-quantum-chamber') {
    ctx.fillStyle = '#050913'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(148,163,184,0.28)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 38, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(w * 0.42, h * 0.44, 15, 0, Math.PI * 1.65); ctx.stroke();
    ctx.strokeStyle = '#f472b6';
    ctx.beginPath(); ctx.arc(w * 0.59, h * 0.54, 13, Math.PI * 0.4, Math.PI * 2.1); ctx.stroke();
    ctx.strokeStyle = '#e0f2fe'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(26, h * 0.52); ctx.lineTo(w - 26, h * 0.46); ctx.stroke();
  } else if (t === 'phen-blackhole-lensing') {
    ctx.fillStyle = '#050308'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#fb923c'; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 22, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#fef3c7'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.52, 58, 9, -0.08, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#000000'; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 16, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fde68a'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 17, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
  } else if (t === 'phen-murmuration') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#1e1b4b'); sg.addColorStop(0.58, '#be185d'); sg.addColorStop(1, '#fb923c');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0f172a'; ctx.fillRect(0, h - 14, w, 14);
    ctx.fillStyle = '#090d16';
    for (let i = 0; i < 36; i++) {
      const t0 = i / 35;
      const bx = 34 + t0 * (w - 68);
      const by = h * 0.46 + Math.sin(t0 * 5.4) * 16 + ((i % 3) - 1) * 5;
      ctx.fillRect(bx, by, 3, 2);
    }
  } else if (t === 'phen-schlieren-shock') {
    ctx.fillStyle = '#0b101b'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#334155'; ctx.fillRect(14, h * 0.5 - 12, 22, 24);
    ctx.strokeStyle = 'rgba(226,232,240,0.45)'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(36, h * 0.5 - 12); ctx.lineTo(w - 16, 12);
    ctx.moveTo(36, h * 0.5 + 12); ctx.lineTo(w - 16, h - 12); ctx.stroke();
    for (let i = 0; i < 5; i++) {
      const dx = 54 + i * 28;
      ctx.fillStyle = i % 2 === 0 ? '#fb923c' : '#fef3c7';
      ctx.beginPath();
      ctx.moveTo(dx - 11, h * 0.5); ctx.lineTo(dx, h * 0.5 - 8);
      ctx.lineTo(dx + 11, h * 0.5); ctx.lineTo(dx, h * 0.5 + 8);
      ctx.closePath(); ctx.fill();
    }
  } else if (t === 'shader-icecavern') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#071529'); sg.addColorStop(0.55, '#0e3a5c'); sg.addColorStop(1, '#041221');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 7; i++) {
      const cx = 24 + i * 28, ch = 18 + (i % 3) * 10;
      ctx.fillStyle = i % 2 === 0 ? '#22d3ee' : '#a855f7';
      ctx.beginPath(); ctx.moveTo(cx - 8, 0); ctx.lineTo(cx, ch); ctx.lineTo(cx + 8, 0); ctx.fill();
      ctx.globalAlpha = 0.45;
      ctx.beginPath(); ctx.moveTo(cx - 7, h); ctx.lineTo(cx, h - ch * 0.8); ctx.lineTo(cx + 7, h); ctx.fill();
      ctx.globalAlpha = 1;
    }
  } else if (t === 'shader-dyson') {
    ctx.fillStyle = '#06040c'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.5, 58, 18, 0.32, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#fb923c'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.5, 44, 28, -0.45, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fde047'; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 14, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'shader-lotuspond') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#091024'); sg.addColorStop(0.55, '#0c2e2c'); sg.addColorStop(1, '#05141a');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e0f2fe'; ctx.beginPath(); ctx.arc(w * 0.76, 22, 9, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#34d399'; ctx.lineWidth = 1.6;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath(); ctx.moveTo(28 + i * 16, 0); ctx.quadraticCurveTo(24 + i * 16, 26, 30 + i * 16, 46); ctx.stroke();
    }
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = '#fb923c'; ctx.fillRect(46 + i * 38, h - 30 + (i % 2) * 7, 9, 11);
    }
  } else if (t === 'shader-organhall') {
    ctx.fillStyle = '#120d08'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(w * 0.5, 24, 12, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 15; i++) {
      const px = 26 + i * 12;
      const ph = 46 - Math.abs(i - 7) * 3.8;
      ctx.fillStyle = i % 2 === 0 ? '#fbbf24' : '#e2e8f0';
      ctx.fillRect(px, h - 18 - ph, 8, ph);
    }
    ctx.fillStyle = '#291d12'; ctx.fillRect(18, h - 18, w - 36, 10);
  } else if (t === 'jet-afterburner-side') {
    ctx.fillStyle = '#050b18'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1e293b';
    ctx.beginPath(); ctx.moveTo(0, h * 0.42); ctx.lineTo(54, h * 0.42); ctx.lineTo(54, h * 0.58); ctx.lineTo(0, h * 0.58); ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath(); ctx.moveTo(28, h * 0.42); ctx.lineTo(14, h * 0.22); ctx.lineTo(36, h * 0.22); ctx.lineTo(48, h * 0.42); ctx.fill();
    ctx.fillStyle = '#f97316';
    ctx.beginPath(); ctx.moveTo(54, h * 0.42); ctx.lineTo(w - 14, h * 0.5); ctx.lineTo(54, h * 0.58); ctx.fill();
    for (let i = 0; i < 5; i++) {
      const dx = 72 + i * 26;
      ctx.fillStyle = i < 2 ? '#e0f2fe' : '#fde047';
      ctx.beginPath(); ctx.moveTo(dx - 9, h * 0.5); ctx.lineTo(dx, h * 0.44); ctx.lineTo(dx + 9, h * 0.5); ctx.lineTo(dx, h * 0.56); ctx.fill();
    }
  } else if (t === 'jet-sr71-mach3') {
    ctx.fillStyle = '#07090d'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#03060a'; ctx.fillRect(66, 22, 88, 52);
    ctx.fillStyle = '#4ade80';
    for (let i = 0; i < 12; i++) ctx.fillRect(72 + i * 6.5, 68 - (10 + (i % 5) * 6), 4, 10 + (i % 5) * 6);
    ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(34, h * 0.5, 16, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(w - 34, h * 0.5, 16, 0, Math.PI * 2); ctx.stroke();
  } else if (t === 'jet-f117-stealth-rcs') {
    ctx.fillStyle = '#050811'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(34,211,238,0.45)'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 36, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#0f172a'; ctx.strokeStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 16); ctx.lineTo(w * 0.5 + 34, h * 0.65); ctx.lineTo(w * 0.5, h * 0.78); ctx.lineTo(w * 0.5 - 34, h * 0.65);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (t === 'jet-f22-vector-hud') {
    ctx.fillStyle = '#041222'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 24, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(w * 0.5 - 46, h * 0.5); ctx.lineTo(w * 0.5 - 28, h * 0.5);
    ctx.moveTo(w * 0.5 + 28, h * 0.5); ctx.lineTo(w * 0.5 + 46, h * 0.5); ctx.stroke();
  } else if (t === 'shader-skunkmach') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#020617'); sg.addColorStop(0.65, '#0c2d5c'); sg.addColorStop(1, '#081a38');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0f172a';
    ctx.beginPath(); ctx.moveTo(w * 0.5, 26); ctx.lineTo(w * 0.5 + 42, h - 22); ctx.lineTo(w * 0.5 - 42, h - 22); ctx.fill();
    ctx.fillStyle = '#38bdf8'; ctx.beginPath(); ctx.arc(w * 0.5 - 10, h - 20, 6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(w * 0.5 + 10, h - 20, 6, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'shader-stealthhangar') {
    ctx.fillStyle = '#070b14'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 1.3;
    for (let i = 0; i < 6; i++) {
      ctx.beginPath(); ctx.moveTo(16, 20 + i * 10); ctx.quadraticCurveTo(w * 0.5, 8 + i * 8, w - 16, 20 + i * 10); ctx.stroke();
    }
    ctx.fillStyle = '#1e293b';
    ctx.beginPath(); ctx.moveTo(w * 0.5 - 44, h * 0.62); ctx.lineTo(w * 0.5, h * 0.44); ctx.lineTo(w * 0.5 + 44, h * 0.62); ctx.fill();
  } else if (t === 'arch-radial-waterfall') {
    ctx.fillStyle = '#040a14'; ctx.fillRect(0, 0, w, h);
    for (let r = 12; r <= 38; r += 8) {
      ctx.strokeStyle = r > 28 ? '#22d3ee' : '#0ea5e9'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, r, 0, Math.PI * 2); ctx.stroke();
    }
  } else if (t === 'arch-binaural-stage') {
    ctx.fillStyle = '#050b16'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(148,163,184,0.35)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.78, 54, Math.PI, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#38bdf8'; ctx.beginPath(); ctx.arc(w * 0.5 - 18, h * 0.48, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#a855f7'; ctx.beginPath(); ctx.arc(w * 0.5 + 22, h * 0.42, 6, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'arch-harmonic-orbiter') {
    ctx.fillStyle = '#080604'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(245,158,11,0.45)'; ctx.lineWidth = 1.2;
    for (let r = 14; r <= 38; r += 12) { ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, r, 0, Math.PI * 2); ctx.stroke(); }
    ctx.fillStyle = '#fef08a'; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 6, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'arch-vocal-formant') {
    ctx.fillStyle = '#040914'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.3;
    for (let r = 0; r < 5; r++) {
      const y = 26 + r * 13;
      ctx.beginPath(); ctx.moveTo(26, y); ctx.quadraticCurveTo(w * 0.5, y - 16, w - 26, y); ctx.stroke();
    }
  } else if (t === 'arch-modular-patchbay') {
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#03080a'; ctx.fillRect(14, 14, 78, 52);
    ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(18, 40); ctx.quadraticCurveTo(52, 20, 88, 40); ctx.stroke();
    ctx.fillStyle = '#1e293b'; ctx.fillRect(102, 14, w - 116, 52);
    ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(42, 76); ctx.quadraticCurveTo(w * 0.5, 92, 142, 76); ctx.stroke();
  } else if (t === 'arch-tape-reel') {
    ctx.fillStyle = '#1c2028'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(62, 42, 24, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(w - 62, 42, 24, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fbbf24'; ctx.fillRect(w * 0.5 - 28, h - 24, 56, 14);
  } else if (t === 'shader-tokyorain') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#07091a'); sg.addColorStop(1, '#120822');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#22d3ee'; ctx.fillRect(22, 16, 26, 48);
    ctx.fillStyle = '#f43f5e'; ctx.fillRect(w - 48, 12, 26, 52);
    ctx.fillStyle = '#0f172a'; ctx.fillRect(0, h - 28, w, 28);
  } else if (t === 'shader-abyssal') {
    ctx.fillStyle = '#020812'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#2dd4bf'; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.42, 14, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#a855f7'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 32, 0, Math.PI * 2); ctx.stroke();
  } else if (t === 'retro-amiga-boing') {
    ctx.fillStyle = '#0b0e18'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#9333ea'; ctx.strokeRect(20, 14, w - 40, h - 28);
    ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.46, 22, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f8fafc'; ctx.fillRect(w * 0.5 - 10, h * 0.46 - 10, 10, 10); ctx.fillRect(w * 0.5, h * 0.46, 10, 10);
  } else if (t === 'retro-c64-sid') {
    ctx.fillStyle = '#6c5eb5'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#352879'; ctx.fillRect(16, 12, w - 32, h - 24);
    ctx.fillStyle = '#a599e9';
    for (let i = 0; i < 6; i++) ctx.fillRect(34, 24 + i * 9, w - 68, 5);
  } else if (t === 'retro-atari-vector') {
    ctx.fillStyle = '#02050a'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 1.5;
    for (let r = 12; r <= 36; r += 12) { ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, r, 0, Math.PI * 2); ctx.stroke(); }
  } else if (t === 'retro-ibm-cga') {
    ctx.fillStyle = '#0a0602'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ffb000'; ctx.strokeRect(14, 12, w - 28, h - 24);
    ctx.fillStyle = '#ffb000';
    for (let i = 0; i < 12; i++) ctx.fillRect(24 + i * 14, h - 22 - (10 + (i % 5) * 8), 10, 10 + (i % 5) * 8);
  } else if (t === 'retro-gameboy-lsdj') {
    ctx.fillStyle = '#64748b'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#9bbc0f'; ctx.fillRect(26, 14, w - 52, h - 28);
    ctx.fillStyle = '#0f380f';
    for (let i = 0; i < 4; i++) ctx.fillRect(42 + i * 36, 26 + (i % 2) * 14, 22, 42 - (i % 2) * 14);
  } else if (t === 'retro-sgi-irix') {
    ctx.fillStyle = '#2d5a68'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(22, 14, w - 44, h - 28);
    ctx.fillStyle = '#060912'; ctx.fillRect(28, 28, w - 56, h - 48);
    ctx.strokeStyle = '#38bdf8'; ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.54, 34, 16, 0, 0, Math.PI * 2); ctx.stroke();
  } else if (t === 'shader-vectorcanyon') {
    ctx.fillStyle = '#040814'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(20, h); ctx.lineTo(w * 0.5, h * 0.45); ctx.lineTo(w - 20, h); ctx.stroke();
    ctx.strokeStyle = '#fb923c'; ctx.strokeRect(w * 0.5 - 12, 20, 24, 24);
  } else if (t === 'shader-orbitalcupola') {
    ctx.fillStyle = '#020612'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#34d399'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(w * 0.5, h + 28, 72, Math.PI, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 40, 0, Math.PI * 2); ctx.stroke();
  } else if (t && t.startsWith('tele-')) {
    ctx.fillStyle = '#070b12'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = t === 'tele-bbc-pips' ? '#dc2626' : (t === 'tele-f1-pitwall' ? '#ff8000' : '#22c55e');
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.55, 26, Math.PI * 0.8, Math.PI * 2.2); ctx.stroke();
  } else if (t === 'shader-trench') {
    ctx.fillStyle = '#020814'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#14b8a6'; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 14, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'shader-ringworld') {
    ctx.fillStyle = '#030612'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.9, 64, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
  } else if (t && t.startsWith('bio-')) {
    ctx.fillStyle = '#05080b'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#22c55e'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(16, h * 0.5); ctx.lineTo(w * 0.4, h * 0.5); ctx.lineTo(w * 0.5, h * 0.25); ctx.lineTo(w * 0.6, h * 0.72); ctx.lineTo(w - 16, h * 0.5); ctx.stroke();
  } else if (t === 'shader-synapse') {
    ctx.fillStyle = '#03050f'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#38bdf8'; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 10, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'shader-quantum') {
    ctx.fillStyle = '#040610'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#34d399'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 22, 0, Math.PI * 2); ctx.stroke();
  } else if (t && t.startsWith('astro-')) {
    ctx.fillStyle = '#04060d'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 18, 0, Math.PI * 2); ctx.stroke();
  } else if (t === 'shader-pulsar') {
    ctx.fillStyle = '#02040d'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(20, h * 0.2); ctx.lineTo(w - 20, h * 0.8); ctx.stroke();
  } else if (t === 'shader-accretion') {
    ctx.fillStyle = '#030308'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#fb923c'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.5, 36, 12, 0, 0, Math.PI * 2); ctx.stroke();
  } else if (t && t.startsWith('net-')) {
    ctx.fillStyle = '#05080f'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 2;
    ctx.strokeRect(20, 20, w - 40, h - 40);
  } else if (t === 'shader-mainframe') {
    ctx.fillStyle = '#03060c'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#22d3ee'; ctx.fillRect(w * 0.45, 16, 10, h - 32);
  } else if (t === 'shader-satellite') {
    ctx.fillStyle = '#02040c'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#34d399'; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 8, 0, Math.PI * 2); ctx.fill();
  } else if (t && t.startsWith('geo-')) {
    ctx.fillStyle = '#040812'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(16, h * 0.5); ctx.lineTo(w * 0.4, h * 0.3); ctx.lineTo(w * 0.6, h * 0.7); ctx.lineTo(w - 16, h * 0.5); ctx.stroke();
  } else if (t === 'shader-tornado') {
    ctx.fillStyle = '#04060c'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(w * 0.3, 18); ctx.lineTo(w * 0.5, h - 18); ctx.lineTo(w * 0.7, 18); ctx.stroke();
  } else if (t === 'shader-caldera') {
    ctx.fillStyle = '#0b0404'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f97316'; ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.55, 28, 12, 0, 0, Math.PI * 2); ctx.fill();
  } else if (t && t.startsWith('horo-')) {
    ctx.fillStyle = '#090a0e'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 22, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#e11d48'; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 4, 0, Math.PI * 2); ctx.fill();
  } else if (t && t.startsWith('mod-')) {
    ctx.fillStyle = '#181c22'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(16, h * 0.6); ctx.quadraticCurveTo(w * 0.5, 16, w - 16, h * 0.6); ctx.stroke();
  } else if (t === 'shader-clockwork') {
    ctx.fillStyle = '#080502'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 24, 0, Math.PI * 2); ctx.stroke();
  } else if (t === 'shader-geode') {
    ctx.fillStyle = '#070312'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#a855f7'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 20, 0, Math.PI * 2); ctx.stroke();
  } else if (t === 'shader-monorail') {
    ctx.fillStyle = '#040312'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#f43f5e'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(18, h - 12); ctx.lineTo(w * 0.5, h * 0.4); ctx.lineTo(w - 18, h - 12); ctx.stroke();
  } else if (t === 'shader-solarsail') {
    ctx.fillStyle = '#02040d'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(w * 0.5, 14); ctx.lineTo(w - 22, h * 0.5); ctx.lineTo(w * 0.5, h - 14); ctx.lineTo(22, h * 0.5); ctx.closePath(); ctx.stroke();
  } else if (t && t.startsWith('phys-')) {
    ctx.fillStyle = '#07080b'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#fde68a'; ctx.lineWidth = 1.8;
    ctx.strokeRect(24, 16, w - 48, h - 32);
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 14, 0, Math.PI * 2); ctx.stroke();
  } else if (t === 'shader-gargantua') {
    ctx.fillStyle = '#020205'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#fb923c'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 16, 0, Math.PI * 2); ctx.stroke();
  } else if (t === 'shader-mandelbulb') {
    ctx.fillStyle = '#050812'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f43f5e'; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 16, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'shader-coralreef') {
    ctx.fillStyle = '#041224'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(30, 12); ctx.lineTo(50, h - 12); ctx.moveTo(w - 30, 12); ctx.lineTo(w - 50, h - 12); ctx.stroke();
  } else if (t === 'shader-tokamak') {
    ctx.fillStyle = '#05020d'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#a855f7'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 20, 0, Math.PI * 2); ctx.stroke();
  } else if (t === 'meq') {
    ctx.fillStyle = '#0b1018'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = accent; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(14, h * 0.68); ctx.bezierCurveTo(w * 0.35, h * 0.2, w * 0.65, h * 0.8, w - 14, h * 0.3); ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(28 + i * 36, h * 0.78, 5, 0, Math.PI * 2); ctx.fill(); }
  } else if (t === 'hifi8') {
    ctx.fillStyle = '#12161f'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#061524'; ctx.fillRect(16, 14, w * 0.42, h - 28); ctx.fillRect(w * 0.54, 14, w * 0.42 - 8, h - 28);
    ctx.strokeStyle = accent; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(w * 0.25, h - 18); ctx.lineTo(w * 0.36, 22); ctx.moveTo(w * 0.68, h - 18); ctx.lineTo(w * 0.78, 22); ctx.stroke();
  } else if (t === 'cine') {
    const sg = ctx.createLinearGradient(0, 0, 0, h);
    sg.addColorStop(0, '#070b18'); sg.addColorStop(0.6, '#1c1032'); sg.addColorStop(1, '#04060c');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.44, 14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#04060c'; ctx.fillRect(0, h * 0.58, w, 4);
  } else if (t === 'qcos') {
    ctx.fillStyle = '#03050a'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = accent; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.5, 42, 16, -0.25, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 10, 0, Math.PI * 2); ctx.fill();
  } else if (t === 'bio8') {
    ctx.fillStyle = '#020b0e'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = accent; ctx.lineWidth = 1.8;
    for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(w * 0.5, h * 0.5, 6 + i * 6, 0, Math.PI * 1.4 + i); ctx.stroke(); }
  } else if (t === 'arc8') {
    ctx.fillStyle = '#060314'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.46, 16, Math.PI, 0); ctx.fill();
    ctx.strokeStyle = '#00f0ff'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(12, h * 0.52); ctx.lineTo(w - 12, h * 0.52); ctx.moveTo(w * 0.5, h * 0.52); ctx.lineTo(14, h); ctx.moveTo(w * 0.5, h * 0.52); ctx.lineTo(w - 14, h); ctx.stroke();
  } else if (t === 'kin8') {
    ctx.fillStyle = '#07080d'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = accent; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.5, 34, 18, 0.5, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.5, 34, 18, -0.5, 0, Math.PI * 2); ctx.stroke();
  } else if (t === 'auto8') {
    ctx.fillStyle = '#07090e'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(w * 0.5, h * 0.54, 24, 0.75 * Math.PI, 2.25 * Math.PI); ctx.stroke();
    ctx.strokeStyle = accent; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(w * 0.5, h * 0.54); ctx.lineTo(w * 0.5 + 16, h * 0.54 - 14); ctx.stroke();
  } else if (t === 'lit8') {
    ctx.fillStyle = '#04050a'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = accent; ctx.lineWidth = 2.2;
    for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.moveTo(24 + i * 28, 6); ctx.lineTo(12 + i * 34, h - 6); ctx.stroke(); }
  } else if (t === 'ndsp') {
    ctx.fillStyle = '#05080f'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = accent; ctx.lineWidth = 1.6;
    for (let r = 0; r < 5; r++) {
      const y0 = h * 0.8 - r * 11;
      ctx.beginPath(); ctx.moveTo(14, y0); ctx.lineTo(w * 0.38, y0 - 8); ctx.lineTo(w * 0.58, y0 - 16); ctx.lineTo(w - 14, y0 - 4); ctx.stroke();
    }
  } else if (t === 'ecu-heatmap') {
    ctx.fillStyle = '#0b0e14'; ctx.fillRect(0, 0, w, h);
    const cols = 8, rows = 6, cw = (w - 20) / cols, ch = (h - 16) / rows;
    const pal = ['#30c6d4', '#60d4a8', '#aeda6c', '#eece66', '#f4925c', '#e85272'];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = Math.min(pal.length - 1, Math.floor(((rows - 1 - r) * 0.72 + (c / cols) * 0.35) / rows * pal.length));
        ctx.fillStyle = pal[Math.max(0, Math.min(pal.length - 1, Math.floor(((rows - 1 - r) / rows) * pal.length)))];
        ctx.fillRect(10 + c * cw + 1, 8 + r * ch + 1, cw - 2, ch - 2);
      }
    }
  }
  ctx.restore();
}
