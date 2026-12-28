import { initSovereignUX } from './sovereign-ux.js';
import { dynamicsTuner } from './dynamics-tuner.js';
import { ambientBackdrop } from './ambient-backdrop.js';
// Sonora — Audio Spectrum Studio
// Master Application Controller (Zero-Allocation Up-to-240fps Loop, Live WebAudio DSP & Convolver,
// Effortless Audio Capture Hub, Photorealistic Hardware Decks, and On-Demand 3D Worlds)

import AudioMotionAnalyzer from '../node_modules/audiomotion-analyzer/src/audioMotion-analyzer.js';
import {
  PRESETS, WORLD_3D_PRESETS, BASE, GRADIENTS, UI_SHELLS,
  LEGACY_PRESET_MAP, LEGACY_SHELL_MAP,
  EQ_BANDS, EQ_PRESETS, SOUNDFIELD_MODES,
} from './presets.js';
import {
  ATLAS_TIER_GROUPS, getSuiteMeta, computeSuiteCounts, filterAndSortPresets,
} from './gallery-taxonomy.js';
import {
  resolvePresetRedirect, getPlaybackPool, buildTierAuditReport,
  dedupeAndRankUpgrades, PRESET_SEARCH_ALIASES,
} from './catalog-tiers.js';
import {
  DIRECTORY_MODES, DEFAULT_DIRECTORY_MODE, normalizeDirectoryMode,
} from './directory-modes-data.js';
import { createDirectoryModesController } from './directory-modes.js';
import { wasmDsp } from './wasm-dsp.js';
import { SonoraAudioEngine, freqToNote } from './audio-engine.js';
import { SONORA_STORAGE_KEYS } from './storage-keys.js';
import {
  KEYBOARD_SHORTCUT_REGISTRY,
  SHORTCUT_CATEGORIES,
  isRebindableShortcut,
  getEffectiveShortcutBinding,
  buildBindingFromKeyboardEvent,
  detectShortcutConflict,
  loadShortcutOverrides,
  saveShortcutOverrides,
  resetShortcutOverrides,
  findShortcutByEvent,
} from './shortcut-registry.js';
import {
  isVirtualCableOutputDevice,
  SOUNDFIELD_PRESETS,
  ISO_GRAPHIC_FREQS,
  PARAMETRIC_DEFAULT_BANDS,
  DYNAMIC_EQ_DEFAULT_BANDS,
  normalizeSoundfieldMode,
  CROSSFEED_MODES,
  normalizeCrossfeedMode,
} from './inline-dsp-engine.js';
import { SonoraCanvasEngine, hex12 } from './canvas-engine.js';
import {
  enqueuePresetThumbnail,
  prioritizeVisibleThumbnails,
  resetGalleryThumbnails,
  pauseGalleryThumbnails,
} from './preset-thumbnails.js';
import { buildShowcaseAudioFrame } from './thumb-policy.js';
import { SonoraWebGLEngine } from './webgl-engine.js';
import { SonoraCinemaEngine } from './cinema-engine.js';
import { createEqCanvasController } from './eq-canvas-interaction.js';
import { createStudioScenesBank, BarQuantizedSetlistDirector } from './studio-scenes-bank.js';
import { SonoraMidiController, MIDI_TARGET_GROUPS } from './midi-controller.js';
import { DEFAULT_MIDI_MAP } from './midi-engine.js';
import { BUILTIN_AUTOEQ_PROFILES } from './autoeq-parser.js';
import {
  SONY_SVG_PATH,
  PLAYSTATION_SVG_PATH,
  PLAYSTATION_COLOR_PATHS,
} from './brand-emblems.js';
import {
  VALID_EQ_MODES,
  EQ_MODE_META,
  EQ_BIN_COUNT,
  normalizeEqMode,
  resolveEqRouting,
  applyBallisticEqDamping,
  extractLogSpectrumBins,
  renderUnifiedEqOverlay,
} from './eq-engine.js';
import {
  getPresetMacros,
  hasPresetMacros,
  getMacroValues,
  setMacroValue,
  setMacroValueBySlot,
  resetPresetMacros,
  exportAllMacrosSnapshot,
  importAllMacrosSnapshot,
  registerDynamicPresetMacros,
  unregisterDynamicPresetMacros,
} from './preset-macros.js';
import { WetCaptureRecorder } from './wet-capture-recorder.js';
import { isSupportedAudioFile } from './reference-track-player.js';
import { SplitCockpitController, COMPANION_DECK_OPTIONS } from './ultrawide-cockpit.js';
import { collectSystemDiagnostics, collectSystemHealthSnapshot, formatSystemDiagnosticsText } from './system-diagnostics.js';
import {
  getUserPresetVariants,
  onUserPresetsChanged,
  importPresetJson,
  getPresetOpticalOverrides,
  setPresetOpticalOverrides,
  getSdkMacrosForPreset,
} from './preset-sdk.js';
import { createPresetStudio } from './preset-studio.js';
import {
  migrateStoredProfile,
  exportStudioProfileJson,
  importStudioProfileJson,
  resetStudioToFactoryDefaults,
  DEFAULT_WORKSPACE_PREFS,
  STUDIO_PROFILE_FILE_EXT,
} from './profile-migration.js';
import { detectCalibrationTextKind, parseRoomEqProfile } from './room-eq-loader.js';
import { DEFAULT_CUSTOM_BALLISTICS, normalizeCustomBallistics } from './audio-ballistics.js';

const $ = (id) => document.getElementById(id);

const desktopBridge = window.sonoraDesktop || window.desktop || null;
const isDesktopApp = Boolean(window.sonoraDesktop?.isDesktopApp || window.desktop?.isElectron);
const isPopoutConsole = typeof window !== 'undefined'
  && new URLSearchParams(window.location.search).get('popout') === 'console';
if (isDesktopApp) {
  document.documentElement.classList.add('is-desktop-app');
  document.body?.classList.add('is-desktop-app');
  if (document.body) {
    document.body.dataset.platform = desktopBridge?.platform || 'win32';
  }
}
if (isPopoutConsole) {
  document.documentElement.classList.add('is-popout-console');
  document.body?.classList.add('is-popout-console');
}

// Precomputed zero-allocation CSS transform & percentage LUTs for 240 FPS telemetry
const SCALE_X_LUT = new Array(201);
const SCALE_Y_LUT = new Array(201);
const PCT_LUT = new Array(201);
for (let i = 0; i <= 200; i++) {
  const s = (i * 0.005).toFixed(3);
  SCALE_X_LUT[i] = `scaleX(${s})`;
  SCALE_Y_LUT[i] = `scaleY(${s})`;
  PCT_LUT[i] = `${(i * 0.5).toFixed(1)}%`;
}
function scaleXStr(norm) {
  const idx = norm <= 0 ? 0 : norm >= 1 ? 200 : ((norm * 200 + 0.5) | 0);
  return SCALE_X_LUT[idx];
}
function scaleYStr(norm) {
  const idx = norm <= 0 ? 0 : norm >= 1 ? 200 : ((norm * 200 + 0.5) | 0);
  return SCALE_Y_LUT[idx];
}
function pctStr(norm) {
  const idx = norm <= 0 ? 0 : norm >= 1 ? 200 : ((norm * 200 + 0.5) | 0);
  return PCT_LUT[idx];
}

const store = {
  get(k, fallback) {
    try {
      const raw = localStorage.getItem(k);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(k, val) {
    try {
      localStorage.setItem(k, JSON.stringify(val));
    } catch {}
  },
};

// Phase 11 schema migration & self-healing for corrupt persisted payloads (v7)
const _profileMigrationReport = migrateStoredProfile();
let presetStudio = null;
let _rebindCapturingId = null;
let _sdkPresetEntries = [];

function setText(el, text) {
  if (el && el._t !== text) {
    el._t = text;
    el.textContent = text;
  }
}

function setStyle(el, prop, val) {
  if (!el) return;
  const k = `_s_${prop}`;
  if (el[k] !== val) {
    el[k] = val;
    el.style[prop] = val;
  }
}

/* ---------------- Crisp Studio Vector Icons ---------------- */
const ICONS = {
  camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.2a2 2 0 0 0 1.7-.95l.4-.65A1.5 1.5 0 0 1 11 3.7h2a1.5 1.5 0 0 1 1.2.7l.4.65A2 2 0 0 0 16.3 6h1.2A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5Z"/><circle cx="12" cy="12.3" r="3.2"/></svg>',
  record: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5" fill="currentColor" stroke="none"/></svg>',
  freeze: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v20M4.9 6l14.2 12M19.1 6L4.9 18"/><path d="M9.5 4L12 6.5 14.5 4M9.5 20L12 17.5 14.5 20"/></svg>',
  help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.2 1-1.2 1.9"/><circle cx="12" cy="16.6" r=".9" fill="currentColor" stroke="none"/></svg>',
  sliders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"><path d="M5 7h14M5 12h14M5 17h14"/><circle cx="9" cy="7" r="2.2" fill="var(--bg)"/><circle cx="15" cy="12" r="2.2" fill="var(--bg)"/><circle cx="8" cy="17" r="2.2" fill="var(--bg)"/></svg>',
  expand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 15v5h-5M20 9V4h-5M4 15v5h5"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  drift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a9 9 0 1 0 9 9"/><path d="M12 7v5l3 2"/><path d="M18 3v4h4"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="7" y="5" width="3.6" height="14" rx="1.2"/><rect x="13.4" y="5" width="3.6" height="14" rx="1.2"/></svg>',
  prev: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zM18 6l-8.5 6L18 18z"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16 6h2v12h-2zM6 6l8.5 6L6 18z"/></svg>',
  chevLeft: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>',
  chevRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>',
  sparkles: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8Z"/></svg>',
  desktop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>',
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.4"/></svg>',
  eqLine: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 13h3.5l2.5-5.5 3.2 9 2.6-6.5 2.2 3h5"/></svg>',
};

function paintIcons(root = document) {
  if (!root) return;
  root.querySelectorAll('[data-icon]').forEach((el) => {
    const svg = ICONS[el.dataset.icon];
    if (svg) el.innerHTML = svg;
  });
}

function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function askStudioName(title, defaultValue = '') {
  return new Promise((resolve) => {
    const overlay = $('nameOverlay');
    const titleEl = $('nameModalTitle');
    const input = $('nameModalInput');
    const btnOk = $('btnNameConfirm');
    const btnCancel = $('btnNameCancel');
    if (!overlay || !input || !btnOk || !btnCancel) {
      resolve(defaultValue || null);
      return;
    }
    if (titleEl) titleEl.textContent = title;
    input.value = defaultValue;
    overlay.classList.add('open');

    const finish = (val) => {
      overlay.classList.remove('open');
      input.blur();
      btnOk.onclick = null;
      btnCancel.onclick = null;
      overlay.onclick = null;
      input.onkeydown = null;
      resolve(val);
    };

    btnOk.onclick = () => finish(input.value.trim() || null);
    btnCancel.onclick = () => finish(null);
    overlay.onclick = (e) => { if (e.target === overlay) finish(null); };
    input.onkeydown = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(input.value.trim() || null); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null); }
    };
    setTimeout(() => { input.focus(); input.select(); }, 20);
  });
}

/* ---------------- Initialize Visual & Audio Engines ---------------- */
let audioCtx;
try {
  audioCtx = new AudioContext({ latencyHint: 'interactive' });
} catch {
  audioCtx = new AudioContext();
}
const analyzer = new AudioMotionAnalyzer($('stageAM'), {
  audioCtx,
  ...BASE,
  loRes: true,
  radial: false,
  reflexRatio: 0,
  showScaleX: false,
  gradient: 'classic',
  connectSpeakers: false,
  showFPS: false,
});

Object.entries(GRADIENTS).forEach(([name, g]) => {
  analyzer.registerGradient(name, {
    bgColor: g.bgColor,
    colorStops: g.stops.map((color, i) => ({ pos: i / (g.stops.length - 1), color })),
  });
});

const audio = new SonoraAudioEngine(analyzer);
const canvasEngine = new SonoraCanvasEngine($('stageCanvas'));
const webglEngine = new SonoraWebGLEngine($('stageGLWrap'));
const cinemaEngine = new SonoraCinemaEngine($('stageCinemaWrap'));
const midi = new SonoraMidiController(store.get(SONORA_STORAGE_KEYS.MIDI_MAP, null));

function reset3DCameraView() {
  if (activePreset?.engine === 'cinema3d' || cinemaEngine.isMounted) {
    cinemaEngine.resetCameraView?.(true);
  }
  if (webglEngine.active || webglEngine.isMounted) {
    webglEngine.targetCamX = 0;
    webglEngine.targetCamY = 0;
  }
}

cinemaEngine.onCameraOffsetChange = (isOffset) => {
  $('btnResetCameraView')?.classList.toggle('hidden', !(isOffset && activePreset?.engine === 'cinema3d'));
};
$('btnResetCameraView')?.addEventListener('click', () => reset3DCameraView());
const RECOLORABLE_CANVAS_MODES = new Set([
  'proq', 'vfd', 'crt', 'vectorscope', 'scope', 'ridge', 'halo', 'polar', 'silk',
  'art-jellyfish', 'art-astrolabe', 'art-kintsugi', 'art-cathedral',
  'ukiyo-great-wave', 'ukiyo-red-fuji', 'ukiyo-waterfall', 'ukiyo-cranes-pine',
  'wyland-humpbacks', 'wyland-dolphins', 'wyland-honu-reef', 'wyland-orca-aurora',
  'car-sony-xe744', 'car-sony-xe8mk2', 'car-alpine-cda7930', 'car-sony-blackpanel',
  'car-sony-xplod-m630', 'car-sony-mobile-es', 'car-jdm-tower',
  'car-pioneer-oel', 'car-kenwood-kdc', 'car-clarion-vrx', 'car-panasonic-tube',
  'car-jvc-kameleon', 'car-clarion-eqs', 'car-eclipse-dsp', 'car-alpine-iva', 'car-nakamichi-cd700',
  'car-pioneer-p99rs', 'car-mcintosh-mx406', 'car-alpine-7909', 'car-alpine-7909-jubilee', 'car-pioneer-carrozzeria',
  'car-cyber-kitt', 'car-cyber-hud', 'car-blaupunkt-bremen', 'car-denon-dct',
  'car-sony-cdx-m8800', 'car-alpine-cda9887', 'car-pioneer-deh-p9400mp', 'car-kenwood-kvt819',
  'car-clarion-drz9255', 'car-sony-xr-c900', 'car-jdm-s2000-cluster', 'car-audiocontrol-eqs',
  'spec-mastering-rta64',
  'phen-ferrofluid', 'phen-tesla-plasma', 'phen-cymatic-water', 'phen-aurora-magnetosphere',
  'phen-quantum-chamber', 'phen-blackhole-lensing', 'phen-murmuration', 'phen-schlieren-shock',
  'jet-afterburner-side', 'jet-sr71-mach3', 'jet-f117-stealth-rcs', 'jet-f22-vector-hud',
  'arch-radial-waterfall', 'arch-binaural-stage', 'arch-harmonic-orbiter', 'arch-vocal-formant',
  'arch-modular-patchbay', 'arch-tape-reel',
  'retro-amiga-boing', 'retro-c64-sid', 'retro-atari-vector', 'retro-ibm-cga',
  'retro-gameboy-lsdj', 'retro-sgi-irix',
]);

/* ---------------- Cached High-Frequency DOM Nodes (Zero Lookups in tick) ---------------- */
const DOM = {
  stageWrap: $('stageWrap'),
  stageAM: $('stageAM'),
  stageCanvas: $('stageCanvas'),
  stageGLWrap: $('stageGLWrap'),
  stageCinemaWrap: $('stageCinemaWrap'),
  stageEqOverlay: $('stageEqOverlay'),
  metersBar: $('metersBar'),
  sourceModal: $('sourceModal'),
  loupe: $('loupe'),
  loupeV: $('loupe').querySelector('.loupe-vline'),
  loupeH: $('loupe').querySelector('.loupe-hline'),
  loupeBadge: $('loupe').querySelector('.loupe-badge'),
  loupeFreq: $('loupeFreq'),
  loupeNote: $('loupeNote'),
  loupeDb: $('loupeDb'),
  pinMarker: $('pinMarker'),
  pinV: $('pinMarker').querySelector('.pin-vline'),
  pinH: $('pinMarker').querySelector('.pin-hline'),
  pinLabel: $('pinLabel'),
  perfHud: $('perfHud'),
  perfFps: $('perfFps'),
  perfEngine: $('perfEngine'),
  perfGpu: $('perfGpu'),
  liveTelemetryPill: $('liveTelemetryPill'),
  brandBars: Array.from(document.querySelectorAll('#topbar .brand-glyph i')),
  topInputMeter: $('topInputMeter'),
  statusDot: $('statusDot'),
  dockMeterL: $('dockMeterL'),
  dockMeterR: $('dockMeterR'),
  compactMeterL: $('compactMeterL'),
  compactMeterR: $('compactMeterR'),
  vuFillL: $('vuFillL'),
  vuFillR: $('vuFillR'),
  vuPeakL: $('vuPeakL'),
  vuPeakR: $('vuPeakR'),
  teleNote: $('teleNote'),
  teleFreq: $('teleFreq'),
  teleCents: $('teleCents'),
  teleBpm: $('teleBpm'),
  teleLufsLabel: $('teleLufsLabel'),
  teleLufs: $('teleLufs'),
  telePeak: $('telePeak'),
  teleCrest: $('teleCrest'),
  telePhase: $('telePhase'),
  tcGrFill: $('tcGrFill'),
  tcGrVal: $('tcGrVal'),
  tcLufsM: $('tcLufsM'),
  tcLufsS: $('tcLufsS'),
  tcLufsI: $('tcLufsI'),
  tcLra: $('tcLra'),
  tcTruePeak: $('tcTruePeak'),
  tcCorr: $('tcCorr'),
  tcCrest: $('tcCrest'),
  tcBpmKey: $('tcBpmKey'),
  seekFill: $('seekFill'),
  seek: $('seek'),
  timeReadout: $('timeReadout'),
  mbWave: $('mbWave'),
  mbSpec: $('mbSpec'),
  mbStereo: $('mbStereo'),
  mbLufs: $('mbLufs'),
  mbLufsI: $('mbLufsI'),
  mbPeak: $('mbPeak'),
  mbPitch: $('mbPitch'),
  mbStatusDot: $('mbStatusDot'),
  srcLiveDot: $('srcLiveDot'),
  srcActiveLabel: $('srcActiveLabel'),
  srcSilenceHint: $('srcSilenceHint'),
  srcMeterL: $('srcMeterL'),
  srcMeterR: $('srcMeterR'),
  srcDbReadout: $('srcDbReadout'),
};

const mbWaveCtx = DOM.mbWave.getContext('2d');
const mbSpecCtx = DOM.mbSpec.getContext('2d');
const mbStereoCtx = DOM.mbStereo.getContext('2d');
const stageEqCtx = DOM.stageEqOverlay ? DOM.stageEqOverlay.getContext('2d') : null;

/* ---------------- Migrate Legacy Saved State Cleanly ---------------- */
const DEFAULT_HERO_PRESET_ID = 'cin3d-kinetic-curl-accelerator';

function normalizePresetId(id) {
  if (!id) return DEFAULT_HERO_PRESET_ID;
  return LEGACY_PRESET_MAP[id] || id;
}

function normalizeShellId(id) {
  if (UI_SHELLS.some((s) => s.id === id)) return id;
  return LEGACY_SHELL_MAP[id] || 'studio';
}

const DEFAULT_FAVORITES = [
  'cin3d-kinetic-curl-accelerator', 'cin3d-wellenwanne-caustics', 'cin3d-sony-turntable', 'spec-rtsa-dpx',
  'hw-ta-e2000', 'meq-midside', 'holo-voxel-ribbon',
];

const DEFAULT_SNAPSHOTS = [
  {
    id: 'snap-pure',
    name: 'Direct Pure',
    gains: [0, 0, 0, 0, 0],
    freqs: [60, 230, 910, 3600, 12000],
    qs: [0.7, 1.0, 1.1, 1.0, 0.7],
    dbfb: false, dsee: false, sf: 'off', sfMix: 0.32, tape: 0, delay: 0, width: 1.0, ceiling: -1.5,
  },
  {
    id: 'snap-ref-hifi',
    name: 'Reference Hi-Fi',
    gains: [2.5, -0.5, 1.0, 2.5, 3.5],
    freqs: [58, 220, 950, 3800, 12500],
    qs: [0.8, 1.1, 1.0, 1.1, 0.75],
    dbfb: true, dsee: true, sf: 'hall', sfMix: 0.24, tape: 0.22, delay: 0, width: 1.18, ceiling: -1.0,
  },
  {
    id: 'snap-jazz-tape',
    name: 'Analog Tape Club',
    gains: [3.0, 1.5, -1.0, 1.5, -1.5],
    freqs: [62, 240, 880, 3200, 11000],
    qs: [0.75, 0.9, 1.2, 1.0, 0.7],
    dbfb: false, dsee: false, sf: 'jazz', sfMix: 0.34, tape: 0.55, delay: 0.14, width: 1.12, ceiling: -1.5,
  },
  {
    id: 'snap-arena-wide',
    name: 'Wide Stage Echo',
    gains: [4.5, 1.0, -1.5, 2.0, 3.0],
    freqs: [55, 210, 900, 4000, 13000],
    qs: [0.85, 1.1, 1.3, 1.0, 0.7],
    dbfb: true, dsee: true, sf: 'stadium', sfMix: 0.40, tape: 0.30, delay: 0.28, width: 1.45, ceiling: -1.0,
  },
];

const rawFavs = store.get(SONORA_STORAGE_KEYS.FAVORITES, DEFAULT_FAVORITES);
const migratedFavs = Array.from(new Set((Array.isArray(rawFavs) ? rawFavs : DEFAULT_FAVORITES).map(normalizePresetId)));

const rawSnaps = store.get(SONORA_STORAGE_KEYS.CHAIN_SNAPSHOTS, DEFAULT_SNAPSHOTS);
const migratedSnaps = (Array.isArray(rawSnaps) && rawSnaps.length ? rawSnaps : DEFAULT_SNAPSHOTS).map((s) => ({
  ...s,
  name: String(s.name || 'Chain').replace(/\bSony\s*ES\b/gi, 'Reference').replace(/\bSony\b/gi, 'Studio').trim(),
}));

const VALID_THEMES = ['dark', 'light', 'aero-dark', 'aero-light', 'vista-glass', 'win8-metro', 'sevastopol-amber', 'pipboy-phos'];
const rawInitTheme = store.get(SONORA_STORAGE_KEYS.THEME, 'dark');

function readPresetFromHash() {
  try {
    const raw = String(window.location.hash || '').replace(/^#/, '');
    if (!raw) return null;
    const match = raw.match(/(?:^|&)preset=([^&]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

const STUDIO_STATE_STORAGE_KEY = SONORA_STORAGE_KEYS.STUDIO_STATE_V2;
const STUDIO_STATE_DEFAULTS = Object.freeze({
  schemaVersion: 2,
  presetId: DEFAULT_HERO_PRESET_ID,
  colorTintHex: null,
  colorTintStrength: 0.42,
  eqMode: 'preset',
  exposure: 1.0,
  bloom: 1.0,
});

function sanitizeStudioColorHex(val) {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(trimmed) ? trimmed : null;
}

function validateStudioNumber(val, min, max, fallback) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  if (val < min || val > max) return fallback;
  return val;
}

function clampStudioNumber(val, min, max, fallback) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function normalizeStudioEqModeStrict(raw, legacyShowEqLine = null) {
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase();
    if (clean === 'precision') return 'trace';
    if (VALID_EQ_MODES.includes(clean)) {
      if (clean === 'off' && legacyShowEqLine === true) return 'preset';
      return clean;
    }
  }
  if (legacyShowEqLine === false) return 'off';
  return STUDIO_STATE_DEFAULTS.eqMode;
}

function loadStudioStateV2() {
  try {
    const raw = localStorage.getItem(STUDIO_STATE_STORAGE_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || parsed.schemaVersion !== 2) {
        return { ...STUDIO_STATE_DEFAULTS };
      }
      const presetRaw = typeof parsed.presetId === 'string' && parsed.presetId.trim().length > 0
        ? parsed.presetId.trim()
        : null;
      return {
        schemaVersion: 2,
        presetId: presetRaw ? normalizePresetId(presetRaw) : STUDIO_STATE_DEFAULTS.presetId,
        colorTintHex: sanitizeStudioColorHex(parsed.colorTintHex),
        colorTintStrength: validateStudioNumber(parsed.colorTintStrength, 0, 0.85, STUDIO_STATE_DEFAULTS.colorTintStrength),
        eqMode: normalizeStudioEqModeStrict(parsed.eqMode),
        exposure: validateStudioNumber(parsed.exposure, 0.4, 2.0, STUDIO_STATE_DEFAULTS.exposure),
        bloom: validateStudioNumber(parsed.bloom, 0, 2.0, STUDIO_STATE_DEFAULTS.bloom),
      };
    }

    // Migrate smoothly from legacy sonora.* keys when sonora.studioState.v2 is absent
    const legacyPreset = store.get(SONORA_STORAGE_KEYS.PRESET, null);
    const legacyPresetStr = typeof legacyPreset === 'string' && legacyPreset.trim().length > 0
      ? legacyPreset.trim()
      : null;
    const legacyMode = store.get(SONORA_STORAGE_KEYS.EQ_MODE, null);
    const legacyStyle = store.get(SONORA_STORAGE_KEYS.EQ_LINE_STYLE, 'off');
    const legacyShowRaw = store.get(SONORA_STORAGE_KEYS.SHOW_EQ_LINE, true);
    const legacyShow = typeof legacyShowRaw === 'boolean' ? legacyShowRaw : null;
    const migratedEqMode = (typeof legacyMode === 'string' && legacyMode.trim().length > 0)
      ? normalizeStudioEqModeStrict(legacyMode)
      : normalizeStudioEqModeStrict(legacyStyle, legacyShow);

    return {
      schemaVersion: 2,
      presetId: legacyPresetStr ? normalizePresetId(legacyPresetStr) : STUDIO_STATE_DEFAULTS.presetId,
      colorTintHex: sanitizeStudioColorHex(store.get(SONORA_STORAGE_KEYS.COLOR_TINT_HEX, null)),
      colorTintStrength: validateStudioNumber(store.get(SONORA_STORAGE_KEYS.COLOR_TINT_STRENGTH, STUDIO_STATE_DEFAULTS.colorTintStrength), 0, 0.85, STUDIO_STATE_DEFAULTS.colorTintStrength),
      eqMode: migratedEqMode,
      exposure: validateStudioNumber(store.get(SONORA_STORAGE_KEYS.STAGE_EXP, STUDIO_STATE_DEFAULTS.exposure), 0.4, 2.0, STUDIO_STATE_DEFAULTS.exposure),
      bloom: validateStudioNumber(store.get(SONORA_STORAGE_KEYS.STAGE_BLOOM, STUDIO_STATE_DEFAULTS.bloom), 0, 2.0, STUDIO_STATE_DEFAULTS.bloom),
    };
  } catch {
    return { ...STUDIO_STATE_DEFAULTS };
  }
}

function saveStudioStateV2() {
  try {
    const presetRaw = typeof state.presetId === 'string' && state.presetId.trim().length > 0
      ? normalizePresetId(state.presetId.trim())
      : STUDIO_STATE_DEFAULTS.presetId;
    const payload = {
      schemaVersion: 2,
      presetId: presetRaw,
      colorTintHex: sanitizeStudioColorHex(state.colorTintHex),
      colorTintStrength: clampStudioNumber(state.colorTintStrength, 0, 0.85, STUDIO_STATE_DEFAULTS.colorTintStrength),
      eqMode: normalizeStudioEqModeStrict(state.eqMode),
      exposure: clampStudioNumber(state.stageExp, 0.4, 2.0, STUDIO_STATE_DEFAULTS.exposure),
      bloom: clampStudioNumber(state.stageBloom, 0, 2.0, STUDIO_STATE_DEFAULTS.bloom),
    };
    localStorage.setItem(STUDIO_STATE_STORAGE_KEY, JSON.stringify(payload));
    return payload;
  } catch {
    return null;
  }
}

const hashInitPreset = readPresetFromHash();
const studioStateV2 = loadStudioStateV2();
const initialPresetId = hashInitPreset
  ? normalizePresetId(hashInitPreset)
  : studioStateV2.presetId;

const restoreDspOnLaunch = Boolean(store.get(SONORA_STORAGE_KEYS.RESTORE_DSP_ON_LAUNCH, false));
if (!restoreDspOnLaunch) {
  store.set(SONORA_STORAGE_KEYS.SOUNDFIELD, 'bypass');
}

const state = {
  presetId: initialPresetId,
  last2DPresetId: normalizePresetId(store.get(SONORA_STORAGE_KEYS.LAST_2D_PRESET, 'hw-ta-e2000')),
  ui: normalizeShellId(store.get(SONORA_STORAGE_KEYS.UI_SHELL, 'studio')),
  theme: VALID_THEMES.includes(rawInitTheme) ? rawInitTheme : 'dark',
  overrides: store.get(SONORA_STORAGE_KEYS.OVERRIDES, {}),
  userPresets: store.get(SONORA_STORAGE_KEYS.USER_PRESETS, []),
  favorites: migratedFavs,
  volume: store.get(SONORA_STORAGE_KEYS.VOLUME, 0.85),
  restoreDspOnLaunch,
  eqPreset: restoreDspOnLaunch ? store.get(SONORA_STORAGE_KEYS.EQ_PRESET, 'flat') : 'flat',
  eqGains: restoreDspOnLaunch ? store.get(SONORA_STORAGE_KEYS.EQ_GAINS, [0, 0, 0, 0, 0]) : [0, 0, 0, 0, 0],
  eqFreqs: store.get(SONORA_STORAGE_KEYS.EQ_FREQS, EQ_BANDS.map((b) => b.freq)),
  eqQs: store.get(SONORA_STORAGE_KEYS.EQ_QS, EQ_BANDS.map((b) => b.q)),
  eqBypass: store.get(SONORA_STORAGE_KEYS.EQ_BYPASS, false),
  dbfb: restoreDspOnLaunch ? Boolean(store.get(SONORA_STORAGE_KEYS.DBFB, false)) : false,
  dbfbFreq: restoreDspOnLaunch ? store.get(SONORA_STORAGE_KEYS.DBFB_FREQ, 56) : 56,
  dbfbAmount: restoreDspOnLaunch ? store.get(SONORA_STORAGE_KEYS.DBFB_AMOUNT, 1.0) : 1.0,
  dsee: restoreDspOnLaunch ? Boolean(store.get(SONORA_STORAGE_KEYS.DSEE, false)) : false,
  soundfield: restoreDspOnLaunch ? store.get(SONORA_STORAGE_KEYS.SOUNDFIELD, 'bypass') : 'bypass',
  soundfieldMix: restoreDspOnLaunch ? store.get(SONORA_STORAGE_KEYS.SOUNDFIELD_MIX, 0.16) : 0.16,
  roomSize: store.get(SONORA_STORAGE_KEYS.ROOM_SIZE, 0.5),
  sfDecayScale: store.get(SONORA_STORAGE_KEYS.SF_DECAY_SCALE, 1.0),
  sfPreDelayMs: store.get(SONORA_STORAGE_KEYS.SF_PREDELAY_MS, null),
  sfEarlyLate: store.get(SONORA_STORAGE_KEYS.SF_EARLY_LATE, 0.46),
  sfHfDamping: store.get(SONORA_STORAGE_KEYS.SF_HF_DAMPING, 0.48),
  graphicEq10: restoreDspOnLaunch ? store.get(SONORA_STORAGE_KEYS.GRAPHIC_EQ_10, new Array(10).fill(0)) : new Array(10).fill(0),
  parametricEq4: restoreDspOnLaunch
    ? store.get(SONORA_STORAGE_KEYS.PARAMETRIC_EQ_4, PARAMETRIC_DEFAULT_BANDS.map((b) => ({ ...b })))
    : PARAMETRIC_DEFAULT_BANDS.map((b) => ({ ...b })),
  tapeDrive: restoreDspOnLaunch ? store.get(SONORA_STORAGE_KEYS.TAPE_DRIVE, 0) : 0,
  delayMix: restoreDspOnLaunch ? store.get(SONORA_STORAGE_KEYS.DELAY_MIX, 0) : 0,
  delayTime: store.get(SONORA_STORAGE_KEYS.DELAY_TIME, 0.34),
  stereoWidth: restoreDspOnLaunch ? store.get(SONORA_STORAGE_KEYS.STEREO_WIDTH, 1.0) : 1.0,
  limiterCeiling: restoreDspOnLaunch ? store.get(SONORA_STORAGE_KEYS.LIMITER_CEILING, -0.2) : -0.2,
  limiterMakeup: restoreDspOnLaunch ? Boolean(store.get(SONORA_STORAGE_KEYS.LIMITER_MAKEUP, false)) : false,
  liveProcessTab: store.get(SONORA_STORAGE_KEYS.LIVE_PROCESS_TAB, true),
  outputSinkId: store.get(SONORA_STORAGE_KEYS.OUTPUT_SINK_ID, ''),
  analyserTapPos: store.get(SONORA_STORAGE_KEYS.ANALYSER_TAP_POS, 'post'),
  targetFps: store.get(SONORA_STORAGE_KEYS.TARGET_FPS, 0),
  uncappedFps: store.get(SONORA_STORAGE_KEYS.UNCAPPED_FPS, false),
  renderProfile: store.get(SONORA_STORAGE_KEYS.RENDER_PROFILE, null),
  adaptiveGovernor: store.get(SONORA_STORAGE_KEYS.ADAPTIVE_GOVERNOR, false),
  ballistics: store.get(SONORA_STORAGE_KEYS.BALLISTICS, 'precision'),
  spectrumTilt: store.get(SONORA_STORAGE_KEYS.SPECTRUM_TILT, 3.0),
  peakCallouts: store.get(SONORA_STORAGE_KEYS.PEAK_CALLOUTS, true),
  showFreqZones: store.get(SONORA_STORAGE_KEYS.SHOW_FREQ_ZONES, true),
  proqMsOverlay: store.get(SONORA_STORAGE_KEYS.PROQ_MS, false),
  proqNormalize: store.get(SONORA_STORAGE_KEYS.PROQ_NORM, false),
  eqAutoGain: store.get(SONORA_STORAGE_KEYS.EQ_AUTO_GAIN, false),
  eqAdaptiveQ: store.get(SONORA_STORAGE_KEYS.EQ_ADAPTIVE_Q, true),
  calEqProfile: store.get(SONORA_STORAGE_KEYS.CAL_EQ_PROFILE, null),
  calEqBypass: restoreDspOnLaunch ? store.get(SONORA_STORAGE_KEYS.CAL_EQ_BYPASS, true) : true,
  surfPitch: store.get(SONORA_STORAGE_KEYS.SURF_PITCH, false),
  sootheDepth: restoreDspOnLaunch ? store.get(SONORA_STORAGE_KEYS.SOOTHE_DEPTH, 0) : 0,
  lufsMode: store.get(SONORA_STORAGE_KEYS.LUFS_MODE, 'S'),
  masterBypass: false,
  crossfeedMode: restoreDspOnLaunch ? normalizeCrossfeedMode(store.get(SONORA_STORAGE_KEYS.CROSSFEED_MODE, 'off')) : 'off',
  splitCockpitEnabled: Boolean(store.get(SONORA_STORAGE_KEYS.SPLIT_COCKPIT_ENABLED, false)),
  splitCockpitRatio: Number(store.get(SONORA_STORAGE_KEYS.SPLIT_COCKPIT_RATIO, 0.64)) || 0.64,
  splitCockpitCompanion: String(store.get(SONORA_STORAGE_KEYS.SPLIT_COCKPIT_COMPANION, 'hw-sony-909es-stack')),
  refQueueRepeat: String(store.get(SONORA_STORAGE_KEYS.REF_QUEUE_REPEAT, 'off')),
  refQueueShuffle: Boolean(store.get(SONORA_STORAGE_KEYS.REF_QUEUE_SHUFFLE, false)),
  tuningOpen: false,
  soundfieldConsoleOpen: false,
  popoutOpen: false,
  tcEqTab: 'eq5',
  chainSnapshots: migratedSnaps,
  refTarget: store.get(SONORA_STORAGE_KEYS.REF_TARGET, 'off'),
  deckControls: store.get(SONORA_STORAGE_KEYS.DECK_CONTROLS, store.get(SONORA_STORAGE_KEYS.LEGACY_SONY_CONTROLS, true)),
  monitorMode: store.get(SONORA_STORAGE_KEYS.MONITOR, 'stereo'),
  glQuality: store.get(SONORA_STORAGE_KEYS.GL_QUALITY, 1.5),
  lightRig: store.get(SONORA_STORAGE_KEYS.LIGHT_RIG, 'studio'),
  stageExp: studioStateV2.exposure,
  stageBloom: studioStateV2.bloom,
  colorTintHex: studioStateV2.colorTintHex || '',
  colorTintStrength: studioStateV2.colorTintStrength,
  smtcAutoTint: store.get(SONORA_STORAGE_KEYS.SMTC_AUTO_TINT, false),
  keyHarmonicAutoTint: store.get(SONORA_STORAGE_KEYS.KEY_HARMONIC_AUTO_TINT, false),
  setlistDirectorBars: store.get(SONORA_STORAGE_KEYS.SETLIST_DIRECTOR_BARS, 'off'),
  activeStudioSceneSlot: -1,
  captureLoopSec: Number(store.get(SONORA_STORAGE_KEYS.CAPTURE_LOOP_SEC, 0)) || 0,
  smtcState: {
    active: false,
    title: '',
    artist: '',
    album: '',
    playbackStatus: '',
    sourceAppId: '',
    tintHex: '',
  },
  eqMode: studioStateV2.eqMode,
  eqLineStyle: 'preset',
  loupeEnabled: store.get(SONORA_STORAGE_KEYS.LOUPE, true),
  showEqLine: true,
  perfHudOn: store.get(SONORA_STORAGE_KEYS.PERF_HUD, false),
  liveTelemetryPillOn: false,
  keepAwake: store.get(SONORA_STORAGE_KEYS.KEEP_AWAKE, true),
  driftOn: false,
  driftSeconds: store.get(SONORA_STORAGE_KEYS.DRIFT_SEC, 30),
  category: 'Directory',
  engineFilter: 'all',
  tierFilter: 'all',

  directoryMode: normalizeDirectoryMode(store.get(SONORA_STORAGE_KEYS.DIRECTORY_MODE, DEFAULT_DIRECTORY_MODE)),
  galleryView: store.get(SONORA_STORAGE_KEYS.GALLERY_VIEW, 'grid'),
  gallerySort: store.get(SONORA_STORAGE_KEYS.GALLERY_SORT, 'curated'),
  recents: store.get(SONORA_STORAGE_KEYS.RECENTS, []),
  hudAutoHideSec: Number(store.get(SONORA_STORAGE_KEYS.HUD_AUTO_HIDE_SEC, DEFAULT_WORKSPACE_PREFS.hudAutoHideSec)) || 0,
  backdropDensity: Number.isFinite(Number(store.get(SONORA_STORAGE_KEYS.BACKDROP_DENSITY, DEFAULT_WORKSPACE_PREFS.backdropDensity)))
    ? Math.max(0, Math.min(2, Number(store.get(SONORA_STORAGE_KEYS.BACKDROP_DENSITY, DEFAULT_WORKSPACE_PREFS.backdropDensity))))
    : DEFAULT_WORKSPACE_PREFS.backdropDensity,
  backdropOpacity: Number.isFinite(Number(store.get(SONORA_STORAGE_KEYS.BACKDROP_OPACITY, DEFAULT_WORKSPACE_PREFS.backdropOpacity)))
    ? Math.max(0, Math.min(1, Number(store.get(SONORA_STORAGE_KEYS.BACKDROP_OPACITY, DEFAULT_WORKSPACE_PREFS.backdropOpacity))))
    : DEFAULT_WORKSPACE_PREFS.backdropOpacity,
  ballisticsCustom: normalizeCustomBallistics(store.get(SONORA_STORAGE_KEYS.BALLISTICS_CUSTOM, DEFAULT_CUSTOM_BALLISTICS)),
  shortcutOverrides: loadShortcutOverrides(null, SONORA_STORAGE_KEYS.SHORTCUT_OVERRIDES),
  dynEqEnabled: restoreDspOnLaunch ? Boolean(store.get(SONORA_STORAGE_KEYS.DYNAMIC_EQ, null)?.enabled) : false,
  dynEqBands: Array.isArray(store.get(SONORA_STORAGE_KEYS.DYNAMIC_EQ, null)?.bands)
    ? store.get(SONORA_STORAGE_KEYS.DYNAMIC_EQ, null).bands.slice(0, 3)
    : DYNAMIC_EQ_DEFAULT_BANDS.map((b) => ({ ...b })),
  roomEqProfile: store.get(SONORA_STORAGE_KEYS.ROOM_EQ_PROFILE, null),
  roomEqBypass: restoreDspOnLaunch ? Boolean(store.get(SONORA_STORAGE_KEYS.ROOM_EQ_PROFILE, null)?.bypass) : true,
  suiteFilter: '',
  collapsedRealms: {},
  search: '',
  selectedMicId: '',
  ghost: false,
  lastCaptureOpts: {},
  deterministicFrozen: false,
  desktopVisualsPaused: false,
};

const APP_ZERO_EQ = Object.freeze([0, 0, 0, 0, 0]);
const PITCH_CANVAS_MODES = new Set([
  'minimeters', 'teenage', 'chromatic', 'spiral', 'chladni', 'crt', 'tonnetz',
  'hw-av850', 'hw-minidisc', 'sony-av850', 'sony-mds940', 'sony-tck950',
  'aero-wmp11', 'aero-biosphere', 'win8-start-tiles', 'win8-zune-twist',
  'alien-sevastolink', 'alien-tuner',
  'fallout-pipboy3000', 'fallout-amber-vegas', 'fallout-enclave',
  'art-astrolabe', 'phen-cymatic-water', 'ndsp-chordwheel',
]);
const HIDE_LOUPE_MODES = new Set([
  'vectorscope', 'chromatic', 'halo', 'minimeters', 'mcintosh', 'teenage', 'rgbwave',
  'spiral', 'polar', 'radar', 'chladni', 'crt', 'correlometer', 'tonnetz',
  'aero-wmp11', 'aero-aqua-eq', 'aero-alchemy', 'aero-biosphere', 'aero-vista-orb', 'aero-eco-pond', 'aero-winamp-modern', 'aero-frutiger-metro',
  'vista-aero-player', 'vista-media-center', 'vista-battery-orb', 'vista-alchemy',
  'win8-start-tiles', 'win8-zune-twist', 'win8-xbox-neon', 'win8-groove-eq',
  'viz-fire-peaks', 'viz-chrome-bars', 'viz-aurora-mirror', 'viz-arctic-mirror', 'viz-cyber-ember', 'viz-ocean-mist',
  'abs-clifford-attractor', 'abs-fourier-epicycles', 'abs-voronoi-caustics', 'abs-harmonograph', 'abs-flow-field', 'abs-superformula',
  'art-jellyfish', 'art-astrolabe', 'art-kintsugi', 'art-cathedral',
  'ukiyo-great-wave', 'ukiyo-red-fuji', 'ukiyo-waterfall', 'ukiyo-cranes-pine',
  'wyland-humpbacks', 'wyland-dolphins', 'wyland-honu-reef', 'wyland-orca-aurora',
  'phen-ferrofluid', 'phen-tesla-plasma', 'phen-cymatic-water', 'phen-aurora-magnetosphere',
  'phen-quantum-chamber', 'phen-blackhole-lensing', 'phen-murmuration', 'phen-schlieren-shock',
  'jet-afterburner-side', 'jet-sr71-mach3', 'jet-f117-stealth-rcs', 'jet-f22-vector-hud',
  'arch-radial-waterfall', 'arch-binaural-stage', 'arch-harmonic-orbiter', 'arch-vocal-formant',
  'arch-modular-patchbay', 'arch-tape-reel',
  'retro-amiga-boing', 'retro-c64-sid', 'retro-atari-vector', 'retro-ibm-cga',
  'retro-gameboy-lsdj', 'retro-sgi-irix',
  'alien-sevastolink', 'alien-apollo', 'alien-muthur', 'alien-tracker', 'alien-tuner', 'alien-nostromo',
  'fallout-robco', 'fallout-pipboy3000', 'fallout-amber-vegas', 'fallout-redrocket', 'fallout-holotape', 'fallout-enclave',
  'car-sony-xe744', 'car-sony-xe8mk2', 'car-sony-xe90mk2', 'car-alpine-3331', 'car-alpine-cda7930',
  'car-sony-blackpanel', 'car-sony-xplod-m630', 'car-sony-mobile-es', 'car-jdm-tower',
  'car-pioneer-oel', 'car-kenwood-kdc', 'car-clarion-vrx', 'car-panasonic-tube',
  'car-jvc-kameleon', 'car-clarion-eqs', 'car-eclipse-dsp', 'car-alpine-iva', 'car-nakamichi-cd700',
  'car-pioneer-p99rs', 'car-mcintosh-mx406', 'car-alpine-7909', 'car-alpine-7909-jubilee', 'car-pioneer-carrozzeria',
  'car-cyber-kitt', 'car-cyber-hud', 'car-blaupunkt-bremen', 'car-denon-dct',
  'car-sony-cdx-m8800', 'car-alpine-cda9887', 'car-pioneer-deh-p9400mp', 'car-kenwood-kvt819',
  'car-clarion-drz9255', 'car-sony-xr-c900', 'car-jdm-s2000-cluster', 'car-audiocontrol-eqs',
]);

// Hydrate persisted per-preset visual macro overrides on boot
importAllMacrosSnapshot(store.get(SONORA_STORAGE_KEYS.PRESET_MACROS, null));

let activePreset = PRESETS[0];
let activePresetNeedsPitch = false;
let activeHideLoupe = false;
let amWakeFrames = 4;
let stageRect = null;
let lastSignalMs = 0;
let sourceConnectedMs = 0;
let sovereignUX = null;

function isLightTheme() {
  return state.theme === 'light' || state.theme === 'aero-light';
}

function isHardwareDeckMode(mode) {
  return typeof mode === 'string' && (mode.startsWith('hw-') || mode.startsWith('sony-'));
}

function isCarAudioMode(mode) {
  return typeof mode === 'string' && mode.startsWith('car-');
}

function isAeroMode(mode) {
  return typeof mode === 'string' && mode.startsWith('aero-');
}

function isWinMode(mode) {
  return typeof mode === 'string' && (mode.startsWith('vista-') || mode.startsWith('win8-'));
}

function isClassicAbsMode(mode) {
  return typeof mode === 'string' && (mode.startsWith('viz-') || mode.startsWith('abs-'));
}

function isArtMode(mode) {
  return typeof mode === 'string' && mode.startsWith('art-');
}

function isHokusaiMode(mode) {
  return typeof mode === 'string' && mode.startsWith('ukiyo-');
}

function isWylandMode(mode) {
  return typeof mode === 'string' && mode.startsWith('wyland-');
}

function isPhenomenaMode(mode) {
  return typeof mode === 'string' && mode.startsWith('phen-');
}

function isSkunkWorksMode(mode) {
  return typeof mode === 'string' && mode.startsWith('jet-');
}

function isSonicArchMode(mode) {
  return typeof mode === 'string' && mode.startsWith('arch-');
}

function isRetroMode(mode) {
  return typeof mode === 'string' && mode.startsWith('retro-');
}

function isAlienMode(mode) {
  return typeof mode === 'string' && mode.startsWith('alien-');
}

function isFalloutMode(mode) {
  return typeof mode === 'string' && mode.startsWith('fallout-');
}

const HIDE_LOUPE_CATEGORIES = new Set([
  'Hardware Decks', 'Car Audio & EQs', 'Mastering Equalizers', 'Flagship Hi-Fi Decks',
  'Cinematic Realms', 'Quantum & Cosmos', 'Living Bioluminescence', 'Synthwave & Arcade',
  'Kinetic Sculptures', 'Hypercar Cockpits', 'Stage & Architecture',
  'Spectrum Circuitry', 'Fractal Geometry', 'PlayStation Visualizers', 'PlayStation Backgrounds',
  '4K Fluid Horizons', 'Holographic & Kinetic Light',
]);

function refreshActivePresetFlags(p) {
  activePreset = p;
  activePresetNeedsPitch = PITCH_CANVAS_MODES.has(p.canvasMode);
  activeHideLoupe = p.engine === 'webgl'
    || p.engine === 'cinema3d'
    || HIDE_LOUPE_CATEGORIES.has(p.category)
    || (p.engine === 'am' && !!analyzer.radial)
    || HIDE_LOUPE_MODES.has(p.canvasMode);
}

function wakeAmEngine(frames = 3) {
  amWakeFrames = Math.max(amWakeFrames, frames);
  if (!document.hidden && activePreset.engine === 'am' && !analyzer.isOn) {
    analyzer.toggleAnalyzer(true);
  }
}

/* ---------------- Dynamic HiDPI Sizing for Non-Clipping Stage & Meters Bar ---------------- */
function isMetersBarSuspended() {
  if (state.ui !== 'meters') return true;
  if (typeof document === 'undefined') return false;
  if (document.body?.classList?.contains('idle')) return true;
  const bar = DOM.metersBar;
  if (!bar || bar.classList?.contains('hidden')) return true;
  if (document.fullscreenElement && (document.body?.classList?.contains('idle') || state.ui === 'minimal')) return true;
  if (bar.offsetParent === null) {
    const r = bar.getBoundingClientRect?.();
    if (!r || r.height <= 0) return true;
  }
  return false;
}

function syncHeavyAudioConsumers() {
  const splitState = splitCockpit?.getState?.() || null;
  const splitOn = Boolean(splitState?.enabled);
  const splitId = splitOn ? String(splitState?.companionPresetId || '') : '';
  const isIdle = Boolean(typeof document !== 'undefined' && document.body?.classList?.contains('idle'));
  const metersVisible = state.ui === 'meters' && !isIdle;
  const r128Active = Boolean(
    activePreset?.id === 'lab-r128-radar'
    || splitId === 'lab-r128-radar'
    || state.ui === 'console'
    || metersVisible
    || state.tuningOpen
    || state.popoutOpen
  );
  const transferCoherenceActive = Boolean(
    activePreset?.id === 'lab-transfer-coherence'
    || splitId === 'lab-transfer-coherence'
  );
  audio.setHeavyMeterConsumers?.({ r128Active, transferCoherenceActive });
}

function syncMetersBarCanvasSizes() {
  if (isMetersBarSuspended()) return;
  const dpr = 1;
  for (const c of [DOM.mbWave, DOM.mbSpec, DOM.mbStereo]) {
    if (!c || !c.parentElement) continue;
    const r = c.parentElement.getBoundingClientRect();
    const w = Math.max(2, Math.round(r.width * dpr));
    const h = Math.max(2, Math.round(r.height * dpr));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
  }
}

let splitCockpit = null;
let _splitResizeGuard = false;
let _shaderPrewarmScheduled = false;

function handleStageLayoutResize() {
  if (_splitResizeGuard) return;
  _splitResizeGuard = true;
  try {
    stageRect = null;
    canvasEngine.resize();
    webglEngine.resize();
    cinemaEngine.resize();
    splitCockpit?.resize?.();
    syncMetersBarCanvasSizes();
    wakeAmEngine(4);
  } finally {
    _splitResizeGuard = false;
  }
}

if (typeof ResizeObserver !== 'undefined') {
  const ro = new ResizeObserver(() => handleStageLayoutResize());
  if (DOM.stageWrap) ro.observe(DOM.stageWrap);
  if (DOM.metersBar) ro.observe(DOM.metersBar);
}

/* ---------------- Parametric EQ & Canvas Callbacks ---------------- */
function setEqBandValue(band, db = null, hz = null, q = null) {
  if (db !== null && db !== undefined) {
    const clamped = Math.max(-12, Math.min(12, Math.round(Number(db) * 2) / 2));
    state.eqGains[band] = clamped;
    store.set(SONORA_STORAGE_KEYS.EQ_GAINS, state.eqGains);
    audio.setEqGain(band, clamped);
    const sl = document.querySelector(`#eqBank input[data-eq="${band}"]`);
    if (sl) { sl.value = clamped; paintRange(sl); }
    const lbl = $(`eqDb${band}`);
    if (lbl) lbl.textContent = `${clamped > 0 ? '+' : ''}${clamped.toFixed(1)}`;
  }
  if (hz !== null && hz !== undefined) {
    state.eqFreqs[band] = Math.round(Number(hz));
    store.set(SONORA_STORAGE_KEYS.EQ_FREQS, state.eqFreqs);
    audio.setEqFreq(band, state.eqFreqs[band]);
    const flbl = document.querySelectorAll('#eqBank .eq-freq')[band];
    if (flbl) {
      const f0 = state.eqFreqs[band];
      flbl.textContent = f0 >= 1000 ? `${(f0 / 1000).toFixed(1)}k` : `${f0}Hz`;
    }
  }
  if (q !== null && q !== undefined) {
    state.eqQs[band] = Math.round(Number(q) * 100) / 100;
    store.set(SONORA_STORAGE_KEYS.EQ_QS, state.eqQs);
    audio.setEqQ(band, state.eqQs[band]);
  }
  state.eqPreset = 'custom';
  store.set(SONORA_STORAGE_KEYS.EQ_PRESET, 'custom');
  syncEqPresetPills();
  syncDspSafetyBadge();
  if (state.tuningOpen && (isPopoutConsole || state.deterministicFrozen)) {
    renderTuningConsoleGraph(null, { skipTelemetry: true });
  }
}

canvasEngine.getEqGains = () => ((state.eqBypass || state.masterBypass) ? APP_ZERO_EQ : state.eqGains);
canvasEngine.getEqFreqs = () => (state.surfPitch ? audio.eqFreqs : state.eqFreqs);
canvasEngine.getEqQs = () => state.eqQs;
canvasEngine.getLimiterCeiling = () => state.limiterCeiling;
canvasEngine.getTrackTitle = () => {
  const smtc = state.smtcState;
  const isLocalFile = audio.sourceKind === 'file' || audio.kind === 'file';
  if (smtc?.active && !isLocalFile) {
    const label = smtc.artist && smtc.title
      ? `${smtc.artist} — ${smtc.title}`
      : (smtc.title || smtc.artist);
    if (label) return label;
  }
  if (isLocalFile) {
    const refTitle = audio.getReferenceTrackTitle?.();
    if (refTitle) return refTitle;
  }
  return audio.subLabel || 'SONORA STUDIO';
};
canvasEngine.getVolume = () => state.volume;
canvasEngine.getIsPlaying = () => audio.isPlaying();
canvasEngine.refTargetMode = state.refTarget;
canvasEngine.showPeakCallouts = state.peakCallouts;
canvasEngine.showFreqZones = state.showFreqZones;
canvasEngine.proqMsOverlay = !!state.proqMsOverlay;
canvasEngine.proqNormalize = !!state.proqNormalize;
const initialEqRouting = resolveEqRouting(state.eqMode);
state.eqMode = initialEqRouting.eqMode;
state.eqLineStyle = initialEqRouting.eqMode;
state.showEqLine = initialEqRouting.allowPresetBuiltInEq;
canvasEngine.setShowEqLine?.(initialEqRouting.allowPresetBuiltInEq);
webglEngine.setShowEqLine?.(initialEqRouting.allowPresetBuiltInEq);
cinemaEngine.setShowEqLine?.(initialEqRouting.allowPresetBuiltInEq);
cinemaEngine.setEqLineStyle?.(initialEqRouting.eqMode);
canvasEngine.onEqDrag = (band, db, hz, q) => setEqBandValue(band, db, hz, q);
canvasEngine.onLimiterDrag = (db) => setLimiterCeiling(db, { silent: true });
canvasEngine.onProqAction = (ev) => {
  if (!ev) return;
  if (ev.type === 'ms') {
    setProqMsOverlay(ev.value);
  } else if (ev.type === 'norm') {
    setProqNormalize(ev.value);
  } else if (ev.type === 'zones') {
    setShowFreqZones(ev.value);
  } else if (ev.type === 'peaks') {
    setPeakCallouts(ev.value);
  } else if (ev.type === 'toast' && ev.message) {
    toast(ev.message);
  }
};

// Wire Web MIDI Hardware Controller actions
midi.onLearnComplete = (_key, binding) => {
  store.set(SONORA_STORAGE_KEYS.MIDI_MAP, midi.exportBindings());
  syncMidiLearnUI();
  toast(`MIDI Bound: ${binding.label} → ${binding.type.toUpperCase()} ${binding.num}`);
};
midi.onStateChange = () => {
  syncMidiLearnUI();
  renderMidiSection();
};
midi.onAction = (targetKey, norm) => {
  if (targetKey.startsWith('macro')) {
    const slotIdx = Number(targetKey.slice(5)) - 1;
    if (Number.isInteger(slotIdx) && slotIdx >= 0 && slotIdx < 4) {
      const updated = setMacroValueBySlot(state.presetId, slotIdx, norm);
      if (updated !== null) {
        store.set(SONORA_STORAGE_KEYS.PRESET_MACROS, exportAllMacrosSnapshot());
        renderPresetMacrosUI();
        if (!_applyingRemoteSync) broadcastConsoleState('preset-macros');
      }
    }
    return;
  }
  if (targetKey.startsWith('eq')) {
    const band = Number(targetKey.slice(2));
    const db = Math.round(((norm * 24) - 12) * 2) / 2;
    setEqBandValue(band, db);
    return;
  }
  if (targetKey.startsWith('geq')) {
    const band = Number(targetKey.slice(3));
    const db = Math.round(((norm * 24) - 12) * 2) / 2;
    const clamped = setGraphicEqBand(band, db);
    const geqHost = $('tcGeq10Grid');
    if (geqHost) {
      const inp = geqHost.querySelector(`input[data-geq="${band}"]`);
      if (inp) inp.value = String(clamped);
      const em = geqHost.querySelector(`em[data-geqval="${band}"]`);
      if (em) em.textContent = `${clamped > 0 ? '+' : ''}${clamped.toFixed(1)}`;
    }
    return;
  }
  switch (targetKey) {
    case 'volume': {
      state.volume = Math.round(norm * 100) / 100;
      store.set(SONORA_STORAGE_KEYS.VOLUME, state.volume);
      audio.setVolume(state.volume);
      const vs = $('volSlider');
      if (vs) { vs.value = state.volume; paintRange(vs); }
      const vv = $('volVal');
      if (vv) vv.textContent = `${Math.round(state.volume * 100)}%`;
      break;
    }
    case 'sfMix':
      setSoundfieldMix(norm, { silent: true });
      break;
    case 'sfDecay':
      setAcousticParams({ decayScale: Math.round((0.4 + norm * 1.2) * 50) / 50 }, { silent: true });
      break;
    case 'stageExp':
      setStageLighting({ exposure: Math.round((0.5 + norm * 1.15) * 100) / 100 }, { silent: true });
      break;
    case 'stageBloom':
      setStageLighting({ bloom: Math.round(norm * 1.6 * 100) / 100 }, { silent: true });
      break;
    case 'tapeDrive':
      setTapeDrive(norm, { silent: true });
      break;
    case 'stereoWidth':
      setStereoWidth(Math.round(norm * 200) / 100, { silent: true });
      break;
    case 'dbfb':
      setDBFB(!state.dbfb);
      break;
    case 'dsee':
      setDSEE(!state.dsee);
      break;
    case 'sfCycle':
      cycleSoundfield();
      break;
    case 'calBypass':
      setCalibrationBypass(!state.calEqBypass);
      break;
    case 'crossfeed':
      cycleCrossfeedMode();
      break;
    case 'masterAB':
      setMasterBypass(!state.masterBypass);
      break;
    case 'prevPres':
      stepPreset(-1);
      break;
    case 'nextPres':
      stepPreset(1);
      break;
    case 'playPause':
      if (!audio.togglePlayPause()) { audio.startSynth('nocturne'); dismissEmptyCue(); }
      break;
  }
};

function dispatchFaceplateAction(action, param) {
  switch (action) {
    case 'toast':
      toast(String(param));
      break;
    case 'recallStudioScene':
      recallStudioScene(Number(param));
      break;
    case 'dbfb':
      setDBFB(!state.dbfb);
      break;
    case 'setDbfbFreq':
      setDbfbFrequency(Number(param));
      break;
    case 'toggleEqBypass':
      setEqBypass(!state.eqBypass);
      break;
    case 'toggleCalBypass':
      setCalibrationBypass(!state.calEqBypass);
      break;
    case 'toggleMasterBypass':
      setMasterBypass(!state.masterBypass);
      break;
    case 'toggleCrossfeed':
      cycleCrossfeedMode();
      break;
    case 'dsee':
      setDSEE(!state.dsee);
      break;
    case 'setSoundfield':
      setSoundfield(param || 'off');
      break;
    case 'setSfMix':
      setSoundfieldMix(Number(param), { silent: true });
      break;
    case 'setRoomSize':
      setRoomSize(Number(param), { silent: true });
      break;
    case 'setTapeDrive':
      setTapeDrive(Number(param), { silent: true });
      break;
    case 'setDelayMix':
      setDelayMix(Number(param), { silent: true });
      break;
    case 'toggleAutoGain':
      setEqAutoGain(!state.eqAutoGain);
      break;
    case 'toggleAdaptiveQ':
      setEqAdaptiveQ(!state.eqAdaptiveQ);
      break;
    case 'setSootheDepth':
      setSootheDepth(Number(param), { silent: true });
      break;
    case 'eqPreset':
      applyEqPresetByKey(param || 'flat');
      break;
    case 'eqBand':
      setEqBandValue(param.band, param.db);
      break;
    case 'setEqBand':
      setEqBandValue(param.band, param.db);
      break;
    case 'eqBandFull':
      setEqBandValue(param.band, param.db, param.hz);
      break;
    case 'pink':
      audio.startSynth('pink');
      dismissEmptyCue();
      break;
    case 'playPause':
      if (!audio.togglePlayPause()) { audio.startSynth('nocturne'); dismissEmptyCue(); }
      break;
    case 'prev':
      audio.prevTrack();
      break;
    case 'next':
      audio.nextTrack();
      break;
    case 'prevPreset':
      stepPreset(-1);
      break;
    case 'nextPreset':
      stepPreset(1);
      break;
    case 'randViz': {
      const pool = getPlaybackPool(allPresets(), {
        includeArchive: false,
        currentPreset: activePreset,
      });
      const pick = pool[(Math.random() * pool.length) | 0];
      if (pick) applyPreset(pick.id);
      break;
    }
    case 'cycleAeroTheme':
      setTheme(state.theme === 'aero-light' ? 'aero-dark' : 'aero-light');
      break;
    case 'volStep': {
      const nv = Math.max(0, Math.min(1, state.volume + Number(param)));
      state.volume = nv;
      store.set(SONORA_STORAGE_KEYS.VOLUME, nv);
      audio.setVolume(nv);
      const vs = $('volSlider');
      if (vs) { vs.value = nv; paintRange(vs); }
      const vv = $('volVal');
      if (vv) vv.textContent = `${Math.round(nv * 100)}%`;
      toast(`Master Volume: ${Math.round(nv * 100)}%`);
      break;
    }
    case 'setMonitorMode':
      setMonitorMode(param || 'stereo');
      break;
    case 'setVolume': {
      const nv = Math.max(0, Math.min(1, Number(param)));
      state.volume = nv;
      store.set(SONORA_STORAGE_KEYS.VOLUME, nv);
      audio.setVolume(nv);
      const vs = $('volSlider');
      if (vs) { vs.value = nv; paintRange(vs); }
      const vv = $('volVal');
      if (vv) vv.textContent = `${Math.round(nv * 100)}%`;
      break;
    }
  }
}

canvasEngine.onAction = dispatchFaceplateAction;
canvasEngine.sony.onAction = dispatchFaceplateAction;
if (canvasEngine.heritageDecks) canvasEngine.heritageDecks.onAction = dispatchFaceplateAction;
canvasEngine.car.onAction = dispatchFaceplateAction;
if (canvasEngine.hifi8) canvasEngine.hifi8.onAction = dispatchFaceplateAction;
if (canvasEngine.aero) canvasEngine.aero.onAction = dispatchFaceplateAction;
if (canvasEngine.win) {
  canvasEngine.win.onAction = dispatchFaceplateAction;
  canvasEngine.win.onEqDrag = canvasEngine.onEqDrag;
}
if (canvasEngine.cls) canvasEngine.cls.onAction = dispatchFaceplateAction;
if (canvasEngine.art) canvasEngine.art.onAction = dispatchFaceplateAction;
if (canvasEngine.hokusai) canvasEngine.hokusai.onAction = dispatchFaceplateAction;
if (canvasEngine.wyland) canvasEngine.wyland.onAction = dispatchFaceplateAction;
if (canvasEngine.phenomena) canvasEngine.phenomena.onAction = dispatchFaceplateAction;
if (canvasEngine.skunk) canvasEngine.skunk.onAction = dispatchFaceplateAction;
if (canvasEngine.arch) canvasEngine.arch.onAction = dispatchFaceplateAction;
if (canvasEngine.retro) canvasEngine.retro.onAction = dispatchFaceplateAction;
if (canvasEngine.alien) {
  canvasEngine.alien.onAction = dispatchFaceplateAction;
  canvasEngine.alien.onEqDrag = canvasEngine.onEqDrag;
  canvasEngine.alien.onLimiterDrag = canvasEngine.onLimiterDrag;
}
if (canvasEngine.fallout) {
  canvasEngine.fallout.onAction = dispatchFaceplateAction;
  canvasEngine.fallout.onEqDrag = canvasEngine.onEqDrag;
  canvasEngine.fallout.onLimiterDrag = canvasEngine.onLimiterDrag;
}

function normalizeUserVariantForCatalog(spec) {
  if (!spec || typeof spec !== 'object' || !spec.id) return null;
  const isCinema = spec.engine === 'cinema3d';
  const isWebgl = spec.engine === 'webgl';
  const rawCat = String(spec.category || '').trim();
  const category = (rawCat === 'Cinema 3D Worlds' || !rawCat)
    ? (isCinema ? 'Cinema 3D Showcase' : (isWebgl ? 'Optical Matrix & Diffuser Light' : 'Hardware Decks'))
    : rawCat;
  const tier = isCinema ? 'cinema3d' : (isWebgl ? 'webgl2' : 'hardware');
  const engineBadge = isCinema ? '3D HDR' : (isWebgl ? 'GLSL 5K' : 'DECK');
  return {
    id: spec.id,
    name: spec.name || spec.id,
    category,
    tag: spec.tag || 'Custom Preset Variant',
    engine: spec.engine || 'webgl',
    tier,
    engineBadge,
    qualityScore: 9.5,
    physicalScaleTier: 3,
    canvasMode: spec.canvasMode || null,
    cinemaMode: spec.cinemaMode || null,
    shaderMode: spec.shaderMode || (isWebgl ? spec.id : null),
    fragmentShader: spec.fragmentShader || null,
    accent: spec.accent || '#38bdf8',
    palette: Array.isArray(spec.palette) && spec.palette.length > 0 ? spec.palette : [spec.accent || '#38bdf8', '#0ea5e9', '#0a0f18'],
    tags: ['custom', 'variant', ...(Array.isArray(spec.tags) ? spec.tags : [])],
    basePresetId: spec.basePresetId || null,
    isUserVariant: true,
    updatedAt: spec.updatedAt || '',
    opticalOverrides: spec.opticalOverrides || null,
    macros: Array.isArray(spec.macros) ? spec.macros : [],
    options: {},
  };
}

function syncUserVariantsFromSdk() {
  const prevIds = new Set(_sdkPresetEntries.map((p) => p.id));
  const rawVariants = getUserPresetVariants();
  const next = [];
  const nextIds = new Set();
  for (const v of rawVariants) {
    const entry = normalizeUserVariantForCatalog(v);
    if (!entry || nextIds.has(entry.id)) continue;
    nextIds.add(entry.id);
    next.push(entry);
    const macros = getSdkMacrosForPreset(entry.id);
    if (macros && macros.length > 0) {
      registerDynamicPresetMacros(entry.id, macros);
    } else if (entry.macros?.length) {
      registerDynamicPresetMacros(entry.id, entry.macros);
    }
  }
  for (const oldId of prevIds) {
    if (!nextIds.has(oldId)) unregisterDynamicPresetMacros(oldId);
  }
  _sdkPresetEntries = next;
  return _sdkPresetEntries;
}

function all2DPresets() {
  const user2d = _sdkPresetEntries.filter((p) => p.engine === 'canvas');
  return [...PRESETS, ...state.userPresets, ...user2d];
}

function allPresets() {
  const existing = new Set([...PRESETS, ...state.userPresets, ...WORLD_3D_PRESETS].map((p) => p.id));
  const extraVariants = _sdkPresetEntries.filter((p) => !existing.has(p.id));
  return [...PRESETS, ...state.userPresets, ...WORLD_3D_PRESETS, ...extraVariants];
}

function presetById(id) {
  const norm = normalizePresetId(id);
  return PRESETS.find((p) => p.id === norm)
    || state.userPresets.find((p) => p.id === norm)
    || WORLD_3D_PRESETS.find((p) => p.id === norm)
    || _sdkPresetEntries.find((p) => p.id === norm)
    || PRESETS[0];
}

function optionsFor(preset) {
  const userOv = state.overrides[preset.id] || {};
  const globalMaxFps = state.targetFps >= 240 ? 0 : state.targetFps;
  const merged = { ...BASE, ...(preset.options || {}), maxFPS: globalMaxFps, ...userOv };
  const dp = dynamicsTuner.params;
  if (dp) {
    const sensGain = Math.max(0.25, dp.sensitivity * dp.rangeScale);
    const dbLift = 20 * Math.log10(sensGain) + (1 - dp.gamma) * 14;
    const baseMax = typeof merged.maxDecibels === 'number' ? merged.maxDecibels : -22;
    const baseMin = typeof merged.minDecibels === 'number' ? merged.minDecibels : -78;
    merged.maxDecibels = Math.max(-52, Math.min(-4, Math.round(baseMax - dbLift * 0.72)));
    merged.minDecibels = Math.max(-108, Math.min(merged.maxDecibels - 16, Math.round(baseMin - dp.noiseFloor * 24)));
    if (typeof userOv.smoothing !== 'number') {
      const baseSm = typeof merged.smoothing === 'number' ? merged.smoothing : 0.34;
      merged.smoothing = Math.max(0.05, Math.min(0.92, baseSm * 0.55 + dp.smoothing * 0.55));
    }
    if (typeof merged.spinSpeed === 'number' && merged.spinSpeed !== 0) {
      merged.spinSpeed = Number((merged.spinSpeed * dp.motionSpeed).toFixed(2));
    }
    if (typeof merged.linearBoost === 'number') {
      merged.linearBoost = Number(Math.max(0.5, Math.min(4, merged.linearBoost * sensGain)).toFixed(2));
    }
  }
  if (isLightTheme() && merged.gradient === 'obsidian') {
    merged.gradient = 'obsidianLight';
  }
  const eqRouting = resolveEqRouting(state.eqMode);
  if (!eqRouting.allowPresetBuiltInEq) {
    merged.lineWidth = 0;
    merged.outlineBars = false;
    merged.showPeakLine = false;
    if (merged.mode === 10 && (!merged.fillAlpha || merged.fillAlpha <= 0)) {
      merged.fillAlpha = 0.24;
    }
  }
  return merged;
}

const eqOverlaySmooth = new Float32Array(EQ_BIN_COUNT);
const eqOverlayRaw = new Float32Array(EQ_BIN_COUNT);
const eqOverlayFiltered = new Float32Array(EQ_BIN_COUNT);
const eqOverlayOpts = { rgb: [56, 189, 248] };
const eqDampOpts = { deterministic: false };
const DEFAULT_EQ_STAGE_RECT = { width: 1280, height: 720 };
let _lastEqTintHex = '';
let _eqOverlayVisible = null;

function parseTintHex(hex, out = null) {
  let r = 56, g = 189, b = 248;
  if (hex && typeof hex === 'string') {
    let h = hex.trim().replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    if (!Number.isNaN(n) && h.length === 6) {
      r = (n >> 16) & 255;
      g = (n >> 8) & 255;
      b = n & 255;
    }
  }
  if (out) {
    out[0] = r;
    out[1] = g;
    out[2] = b;
    return out;
  }
  return [r, g, b];
}

function setColorTint(hex = '', strength = null, { silent = false } = {}) {
  const cleanHex = sanitizeStudioColorHex(hex) || '';
  const str = strength !== null && Number.isFinite(Number(strength))
    ? Math.max(0, Math.min(0.80, Number(strength)))
    : state.colorTintStrength;
  state.colorTintHex = cleanHex;
  state.colorTintStrength = str;
  store.set(SONORA_STORAGE_KEYS.COLOR_TINT_HEX, state.colorTintHex);
  store.set(SONORA_STORAGE_KEYS.COLOR_TINT_STRENGTH, state.colorTintStrength);
  saveStudioStateV2();

  const effStrength = state.colorTintHex ? state.colorTintStrength : 0;
  cinemaEngine.setColorTint?.(state.colorTintHex || null, effStrength);
  webglEngine.setColorTint?.(state.colorTintHex || null, effStrength);
  if (activePreset && activePreset.engine === 'canvas') {
    const canRecolorCanvas = RECOLORABLE_CANVAS_MODES.has(activePreset.canvasMode);
    canvasEngine.setAccentColor(state.colorTintHex || (canRecolorCanvas ? (state.overrides[activePreset.id]?.canvasColor || null) : null));
  }

  const dot = $('colorTrayDot');
  if (dot) {
    dot.style.background = state.colorTintHex
      ? state.colorTintHex
      : 'conic-gradient(from 0deg, #e6c48a, #38bdf8, #10b981, #8b5cf6, #f43f5e, #e6c48a)';
  }
  const btn = $('btnColorTray');
  if (btn) btn.classList.toggle('active', Boolean(state.colorTintHex && effStrength > 0.01));

  const sl = $('colorTintStrength');
  if (sl && Number(sl.value) !== state.colorTintStrength) sl.value = String(state.colorTintStrength);
  setText($('colorTintStrengthVal'), `${Math.round(state.colorTintStrength * 100)}%`);

  const sw = $('colorTintSwatches');
  if (sw) {
    let matchedSwatch = false;
    sw.querySelectorAll('.ct-swatch').forEach((b) => {
      const match = (b.dataset.tint || '').toLowerCase() === state.colorTintHex.toLowerCase();
      b.classList.toggle('active', match);
      if (match) matchedSwatch = true;
    });
    const customLbl = sw.querySelector('.ct-custom');
    if (customLbl) customLbl.classList.toggle('active', Boolean(state.colorTintHex && !matchedSwatch));
  }
  if (!silent) {
    toast(state.colorTintHex ? `Stage Color Tint: ${state.colorTintHex.toUpperCase()}` : 'Stage Color Tint: Original Palette');
  }
  return { hex: state.colorTintHex || null, strength: effStrength };
}

const studioScenesBank = createStudioScenesBank({
  loadJson: () => store.get(SONORA_STORAGE_KEYS.STUDIO_SCENES_BANK, null),
  saveJson: (payload) => store.set(SONORA_STORAGE_KEYS.STUDIO_SCENES_BANK, payload),
});
const setlistDirector = new BarQuantizedSetlistDirector({
  intervalBars: state.setlistDirectorBars,
  slotCount: 8,
});

let _khHueDeg = null;
let _khLastApplyMs = 0;

function hslToHex(hDeg, sPct, lPct) {
  const h = ((Number(hDeg) % 360) + 360) % 360;
  const s = Math.max(0, Math.min(1, sPct));
  const l = Math.max(0, Math.min(1, lPct));
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c * 0.5;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; }
  else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; }
  else { r = c; b = x; }
  const toH = (v) => Math.round(Math.max(0, Math.min(255, (v + m) * 255))).toString(16).padStart(2, '0');
  return `#${toH(r)}${toH(g)}${toH(b)}`;
}

function updateKeyHarmonicAutoTint(data, nowMs) {
  if (!state.keyHarmonicAutoTint || state.smtcAutoTint) return;
  const conf = Number(data?.keyConfidence) || 0;
  const targetHue = Number(data?.keyHueDeg);
  if (conf < 0.25 || !Number.isFinite(targetHue)) return;
  if (_khHueDeg === null) {
    _khHueDeg = targetHue;
  } else {
    let diff = ((targetHue - _khHueDeg + 540) % 360) - 180;
    _khHueDeg = ((_khHueDeg + diff * 0.08) % 360 + 360) % 360;
  }
  if (nowMs - _khLastApplyMs < 120) return;
  _khLastApplyMs = nowMs;
  const isMinor = String(data?.keyMode || '').toLowerCase() === 'minor';
  const hex = hslToHex(_khHueDeg, isMinor ? 0.68 : 0.78, isMinor ? 0.56 : 0.62);
  const strength = Math.max(0.18, Math.min(0.42, (state.colorTintStrength || 0.28) * Math.min(1, conf * 1.15)));
  cinemaEngine.setColorTint?.(hex, strength);
  webglEngine.setColorTint?.(hex, strength);
  if (activePreset && activePreset.engine === 'canvas') {
    canvasEngine.setAccentColor(hex);
  }
  const dot = $('colorTrayDot');
  if (dot) dot.style.background = hex;
}

function setKeyHarmonicAutoTint(on, { silent = false } = {}) {
  state.keyHarmonicAutoTint = Boolean(on);
  store.set(SONORA_STORAGE_KEYS.KEY_HARMONIC_AUTO_TINT, state.keyHarmonicAutoTint);
  const chk = $('chkKeyHarmonicAutoTint');
  if (chk) chk.checked = state.keyHarmonicAutoTint;
  if (!state.keyHarmonicAutoTint) {
    _khHueDeg = null;
    setColorTint(state.colorTintHex, state.colorTintStrength, { silent: true });
  }
  if (!silent) {
    toast(state.keyHarmonicAutoTint ? 'Key-Harmonic Auto-Tint enabled' : 'Key-Harmonic Auto-Tint disabled');
  }
}

function renderStudioScenesBar() {
  const host = $('tcScenePads');
  if (host) {
    const scenes = studioScenesBank.getAllScenes();
    host.innerHTML = scenes.map((sc, idx) => (
      `<button type="button" class="tc-scene-pad${state.activeStudioSceneSlot === idx ? ' active' : ''}" data-scene-slot="${idx}" title="Alt+${idx + 1}: ${escHtml(sc.name)} — ${escHtml(sc.desc || sc.presetId)}">${idx + 1} · ${escHtml(sc.shortLabel || sc.name)}</button>`
    )).join('');
    host.querySelectorAll('[data-scene-slot]').forEach((btn) => {
      btn.onclick = () => recallStudioScene(Number(btn.dataset.sceneSlot));
    });
  }
  const dirSel = $('tcSetlistDirectorSelect');
  if (dirSel) dirSel.value = String(setlistDirector.intervalBars);
}

function recallStudioScene(slotIdx, { silent = false } = {}) {
  const scene = studioScenesBank.getScene(slotIdx);
  if (!scene) return null;
  state.activeStudioSceneSlot = slotIdx;
  setlistDirector.nextSlotIdx = slotIdx;
  if (scene.presetId && presetById(scene.presetId)) {
    applyPreset(scene.presetId, { silent: true });
  }
  if (Array.isArray(scene.eqGains)) {
    scene.eqGains.forEach((db, i) => {
      setEqBandValue(i, db, scene.eqFreqs?.[i] ?? EQ_BANDS[i].freq, scene.eqQs?.[i] ?? EQ_BANDS[i].q);
    });
  }
  if (Array.isArray(scene.parametricEq4)) {
    setParametricEq4(scene.parametricEq4);
  }
  if (typeof scene.soundfield === 'string') setSoundfield(scene.soundfield, { silent: true });
  if (Number.isFinite(Number(scene.soundfieldMix))) setSoundfieldMix(Number(scene.soundfieldMix), { silent: true });
  if (typeof scene.dbfb === 'boolean') setDBFB(scene.dbfb, { silent: true });
  if (Number.isFinite(Number(scene.dbfbAmount))) setDbfbAmount(Number(scene.dbfbAmount), { silent: true });
  if (typeof scene.dsee === 'boolean') setDSEE(scene.dsee, { silent: true });
  if (Number.isFinite(Number(scene.tapeDrive))) setTapeDrive(Number(scene.tapeDrive), { silent: true });
  if (Number.isFinite(Number(scene.delayMix))) setDelayMix(Number(scene.delayMix), { silent: true });
  if (typeof scene.crossfeedMode === 'string') setCrossfeedMode(scene.crossfeedMode, { silent: true });
  if (Number.isFinite(Number(scene.limiterCeiling))) setLimiterCeiling(Number(scene.limiterCeiling), { silent: true });
  if (scene.eqMode && VALID_EQ_MODES?.has?.(scene.eqMode)) setEqMode(scene.eqMode, { silent: true });
  if (scene.splitCockpit && typeof scene.splitCockpit === 'object') {
    if (scene.splitCockpit.companionId) setSplitCompanionPreset(scene.splitCockpit.companionId, { silent: true });
    if (Number.isFinite(Number(scene.splitCockpit.ratio))) setSplitCockpitRatio(Number(scene.splitCockpit.ratio), { silent: true });
    if (typeof scene.splitCockpit.enabled === 'boolean') toggleSplitCockpit(scene.splitCockpit.enabled, { silent: true });
  }
  if (scene.calEqProfileId) {
    const prof = BUILTIN_AUTOEQ_PROFILES.find((p) => p.id === scene.calEqProfileId);
    if (prof) applyAutoEqProfileText(prof.text, prof.name, prof.id, { silent: true });
  } else {
    clearAutoEqProfileUI({ silent: true });
  }
  if (scene.presetMacros && typeof scene.presetMacros === 'object') {
    importAllMacrosSnapshot(scene.presetMacros);
    store.set(SONORA_STORAGE_KEYS.PRESET_MACROS, exportAllMacrosSnapshot());
  }
  setColorTint(scene.colorTintHex || '', scene.colorTintStrength ?? 0, { silent: true });
  renderStudioScenesBar();
  renderPresetMacrosUI();
  syncTuningConsoleUI();
  syncDspSafetyBadge();
  if (!_applyingRemoteSync) broadcastConsoleState('studio-scene');
  if (!silent) toast(`Scene ${slotIdx + 1}: ${scene.name}`);
  return scene;
}

function formatMacroReadout(val, desc) {
  const step = Number(desc?.step) || 0.01;
  const decimals = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  return `${Number(val).toFixed(decimals)}${desc?.unit || ''}`;
}

function renderPresetMacrosUI() {
  const card = $('tcPresetMacrosCard');
  const titleEl = $('tcPresetMacrosTitle');
  const listEl = $('tcPresetMacrosList');
  if (!card || !listEl) return;
  const pid = state.presetId;
  if (!hasPresetMacros(pid)) {
    card.classList.add('hidden');
    return;
  }
  const defs = getPresetMacros(pid);
  const vals = getMacroValues(pid);
  card.classList.remove('hidden');
  if (titleEl) {
    setText(titleEl, `Preset Macros · ${activePreset?.name || pid}`);
  }
  // Rebuild slider rows only when active preset changes so live MIDI/drag keeps smooth focus
  if (listEl.dataset.presetId !== pid) {
    listEl.dataset.presetId = pid;
    listEl.innerHTML = defs.map((m, idx) => {
      const slot = idx + 1;
      const cur = Number.isFinite(vals[m.id]) ? vals[m.id] : m.default;
      const inputId = `tcMacroSlider${slot}`;
      return (
        `<div class="tc-macro-row">`
        + `<label for="${inputId}" title="${escHtml(m.label)}">${escHtml(m.label)}</label>`
        + `<input class="studio-range" type="range" id="${inputId}" min="${m.min}" max="${m.max}" step="${m.step}" value="${cur}" data-macro-id="${escHtml(m.id)}" data-midi-target="macro${slot}">`
        + `<em class="mono" data-macro-val="${escHtml(m.id)}">${escHtml(formatMacroReadout(cur, m))}</em>`
        + `</div>`
      );
    }).join('');
    listEl.querySelectorAll('input[data-macro-id]').forEach((inp) => {
      const macroId = inp.dataset.macroId;
      const def = defs.find((d) => d.id === macroId);
      paintRange(inp);
      inp.oninput = (e) => {
        const clamped = setMacroValue(pid, macroId, Number(e.target.value));
        paintRange(inp);
        const em = listEl.querySelector(`em[data-macro-val="${macroId}"]`);
        if (em) setText(em, formatMacroReadout(clamped, def));
        store.set(SONORA_STORAGE_KEYS.PRESET_MACROS, exportAllMacrosSnapshot());
        if (!_applyingRemoteSync) broadcastConsoleState('preset-macros');
      };
    });
    syncMidiLearnUI();
  } else {
    defs.forEach((m) => {
      const cur = Number.isFinite(vals[m.id]) ? vals[m.id] : m.default;
      const inp = listEl.querySelector(`input[data-macro-id="${m.id}"]`);
      if (inp && document.activeElement !== inp) {
        inp.value = String(cur);
        paintRange(inp);
      }
      const em = listEl.querySelector(`em[data-macro-val="${m.id}"]`);
      if (em) setText(em, formatMacroReadout(cur, m));
    });
  }
}

function saveCurrentToStudioScene(slotIdx = null) {
  const target = (Number.isInteger(slotIdx) && slotIdx >= 0 && slotIdx < 8)
    ? slotIdx
    : (state.activeStudioSceneSlot >= 0 ? state.activeStudioSceneSlot : 0);
  const snap = studioScenesBank.captureSnapshot({
    presetId: state.presetId,
    colorTintHex: state.colorTintHex,
    colorTintStrength: state.colorTintStrength,
    eqMode: state.eqMode,
    soundfield: state.soundfield,
    soundfieldMix: state.soundfieldMix,
    eqPreset: state.eqPreset,
    eqGains: state.eqGains,
    eqFreqs: state.eqFreqs,
    eqQs: state.eqQs,
    parametricEq4: state.parametricEq4,
    calEqProfile: state.calEqProfile,
    dbfb: state.dbfb,
    dbfbAmount: state.dbfbAmount,
    dsee: state.dsee,
    crossfeedMode: state.crossfeedMode,
    limiterCeiling: state.limiterCeiling,
    presetMacros: exportAllMacrosSnapshot(),
    splitCockpit: state.splitCockpitEnabled ? {
      enabled: true,
      ratio: state.splitCockpitRatio,
      companionId: state.splitCockpitCompanion,
    } : undefined,
  });
  const saved = studioScenesBank.saveScene(target, snap, activePreset?.name?.slice(0, 18) || `Scene ${target + 1}`);
  state.activeStudioSceneSlot = target;
  renderStudioScenesBar();
  toast(`Saved Scene ${target + 1}: ${saved?.name || 'Updated'}`);
  return saved;
}

function setSetlistDirectorBars(val, { silent = false } = {}) {
  const next = setlistDirector.setIntervalBars(val);
  state.setlistDirectorBars = next;
  store.set(SONORA_STORAGE_KEYS.SETLIST_DIRECTOR_BARS, next);
  setlistDirector.reset(state.activeStudioSceneSlot >= 0 ? state.activeStudioSceneSlot : 0);
  renderStudioScenesBar();
  if (!silent) toast(next === 'off' ? 'Setlist Director: Off' : `Setlist Director: Advance every ${next} bars`);
  return next;
}

window.addEventListener('sonora:webgl-context-restored', () => {
  const effStr = state.colorTintHex ? state.colorTintStrength : 0;
  cinemaEngine.setColorTint?.(state.colorTintHex || null, effStr);
  webglEngine.setColorTint?.(state.colorTintHex || null, effStr);
  cinemaEngine.setStageLighting?.(state.stageExp, state.stageBloom, state.lightRig);
  webglEngine.setStageLighting?.(state.stageExp, state.stageBloom, state.lightRig);
  webglEngine.setShowEqLine?.(Boolean(state.showEqLine));
  cinemaEngine.setQuality?.(state.glQuality);
  webglEngine.setQuality?.(state.glQuality);
});

function setColorTrayOpen(open) {
  const btnColorTray = $('btnColorTray');
  const colorPopover = $('colorTrayPopover');
  if (!btnColorTray || !colorPopover) return false;
  const willOpen = Boolean(open);
  colorPopover.classList.toggle('hidden', !willOpen);
  btnColorTray.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
  return willOpen;
}

function toggleColorTray() {
  const colorPopover = $('colorTrayPopover');
  if (!colorPopover) return false;
  return setColorTrayOpen(colorPopover.classList.contains('hidden'));
}

function setEqMode(mode = 'preset', { silent = false } = {}) {
  const routing = resolveEqRouting(mode);
  const clean = routing.eqMode;
  state.eqMode = clean;
  state.eqLineStyle = clean;
  state.showEqLine = routing.allowPresetBuiltInEq;

  store.set(SONORA_STORAGE_KEYS.EQ_MODE, clean);
  store.set(SONORA_STORAGE_KEYS.EQ_LINE_STYLE, clean);
  store.set(SONORA_STORAGE_KEYS.SHOW_EQ_LINE, routing.allowPresetBuiltInEq);
  saveStudioStateV2();

  // Single-source-of-truth engine routing:
  // built-in preset bottom EQ lines render ONLY when eqMode === 'preset' (100% suppressed for 'off' & custom styles!)
  canvasEngine.setShowEqLine?.(routing.allowPresetBuiltInEq);
  webglEngine.setShowEqLine?.(routing.allowPresetBuiltInEq);
  cinemaEngine.setShowEqLine?.(routing.allowPresetBuiltInEq);
  cinemaEngine.setEqLineStyle?.(clean);

  const overlay = DOM.stageEqOverlay;
  if (overlay) {
    overlay.classList.toggle('hidden', !routing.renderCustomOverlay);
    _eqOverlayVisible = routing.renderCustomOverlay;
    if (!routing.renderCustomOverlay && stageEqCtx) {
      stageEqCtx.clearRect(0, 0, overlay.width, overlay.height);
    }
  }

  const meta = EQ_MODE_META[clean] || EQ_MODE_META.preset;
  setText($('eqStyleReadout'), meta.label);
  setText($('eqLineModeBadge'), meta.short);

  const btn = $('btnEqLine');
  if (btn) {
    btn.classList.toggle('active', clean !== 'off');
    btn.title = `EQ Line: ${meta.label} — click to switch mode`;
  }

  const pills = $('eqModePills');
  if (pills) {
    pills.querySelectorAll('.eq-mode-opt').forEach((opt) => {
      const isAct = opt.dataset.eqMode === clean;
      opt.classList.toggle('active', isAct);
      opt.setAttribute('aria-checked', isAct ? 'true' : 'false');
    });
  }

  if (activePreset && activePreset.engine === 'am') {
    try { analyzer.setOptions(optionsFor(activePreset)); } catch {}
    wakeAmEngine(6);
  }
  if (!silent) {
    toast(`EQ Line: ${meta.label}`);
  }
  return clean;
}

function cycleEqMode() {
  const cur = normalizeEqMode(state.eqMode);
  const idx = VALID_EQ_MODES.indexOf(cur);
  const nextMode = VALID_EQ_MODES[(idx + 1) % VALID_EQ_MODES.length];
  setEqMode(nextMode, { silent: true });
  const meta = EQ_MODE_META[nextMode] || EQ_MODE_META.preset;
  toast(`EQ Line: ${meta.label}`);
  return nextMode;
}

function setEqLineStyle(style = 'off', opts = {}) {
  return setEqMode(style, opts);
}

function renderStageEqOverlay(data, dtSec = 0.01667, opts = null) {
  const canvas = DOM.stageEqOverlay;
  if (!canvas) return;
  const mode = normalizeEqMode(state.eqMode);
  if (mode === 'off' || mode === 'preset') {
    if (_eqOverlayVisible !== false) {
      _eqOverlayVisible = false;
      canvas.classList.add('hidden');
    }
    return;
  }
  if (_eqOverlayVisible !== true) {
    _eqOverlayVisible = true;
    canvas.classList.remove('hidden');
  }

  const rect = stageRect || (DOM.stageWrap ? getStageBounds() : DEFAULT_EQ_STAGE_RECT);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const targetW = Math.max(64, Math.round(rect.width * dpr));
  const targetH = Math.max(64, Math.round(rect.height * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  if (!stageEqCtx) return;
  stageEqCtx.clearRect(0, 0, targetW, targetH);

  const smoothed = extractLogSpectrumBins(data, eqOverlayRaw, eqOverlayFiltered);
  eqDampOpts.deterministic = Boolean(opts && opts.deterministic);
  applyBallisticEqDamping(smoothed, eqOverlaySmooth, dtSec, eqDampOpts);
  const tintHex = state.colorTintHex || activePreset?.accent || '#38bdf8';
  if (tintHex !== _lastEqTintHex) {
    _lastEqTintHex = tintHex;
    parseTintHex(tintHex, eqOverlayOpts.rgb);
  }
  renderUnifiedEqOverlay(stageEqCtx, targetW, targetH, dpr, mode, eqOverlaySmooth, eqOverlayOpts);
}

function getEqDiagnostics() {
  const routing = resolveEqRouting(state.eqMode);
  const overlay = $('stageEqOverlay');
  return {
    eqMode: routing.eqMode,
    allowPresetBuiltInEq: routing.allowPresetBuiltInEq,
    builtInSuppressed: routing.builtInSuppressed,
    renderCustomOverlay: routing.renderCustomOverlay,
    webglShowEqLine: Boolean(webglEngine.showEqLine),
    canvasShowEqLine: Boolean(canvasEngine.showEqLine),
    cinemaShowEqLine: Boolean(cinemaEngine.showEqLine),
    overlayVisible: Boolean(overlay && !overlay.classList.contains('hidden')),
  };
}

dynamicsTuner.onChange(() => {
  if (activePreset && activePreset.engine === 'am') {
    analyzer.setOptions(optionsFor(activePreset));
    wakeAmEngine(4);
  }
});

/* ---------------- Toast ---------------- */
let toastTimer = null;
function toast(msg) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2300);
}

audio.onToast = toast;

/* ---------------- Preset Application & Optical Crossfade Engine Switcher ---------------- */
let engineSuspendTimer = 0;

function suspendInactiveEngines(keepEngine) {
  if (keepEngine !== 'webgl' && webglEngine.isMounted) {
    webglEngine.suspend();
  }
  if (keepEngine !== 'cinema3d' && cinemaEngine.isMounted) {
    cinemaEngine.suspend();
  }
  if (keepEngine !== 'canvas') {
    canvasEngine.suspend();
  }
  if (keepEngine !== 'am') {
    analyzer.toggleAnalyzer(false);
  }
  sync3DStatusUI();
  updatePerfHudLabels();
}

let applyMountSeq = 0;

function applyPreset(id, { silent = false, immediate = false } = {}) {
  const all = allPresets();
  const normalizedId = normalizePresetId(id);
  const resolved = resolvePresetRedirect(normalizedId, all, { allowArchived: false });
  const p = presetById(resolved.resolvedId) || presetById('cin3d-kinetic-curl-accelerator');

  const mountSeq = ++applyMountSeq;
  state.presetId = p.id;
  store.set(SONORA_STORAGE_KEYS.PRESET, p.id);
  saveStudioStateV2();

  // Track up to 24 most recently launched visuals for Quick Access in Visuals Atlas
  if (!Array.isArray(state.recents)) state.recents = [];
  const nextRecents = [p.id, ...state.recents.filter((rid) => rid !== p.id)].slice(0, 24);
  state.recents = nextRecents;
  store.set(SONORA_STORAGE_KEYS.RECENTS, nextRecents);

  if (p.engine !== 'webgl' && p.engine !== 'cinema3d') {
    state.last2DPresetId = p.id;
    store.set(SONORA_STORAGE_KEYS.LAST_2D_PRESET, p.id);
  }

  const accent = p.accent || '#38bdf8';
  document.documentElement.style.setProperty('--accent', accent);
  const swatch = $('chipSwatch');
  if (swatch) {
    swatch.style.background = accent;
    swatch.style.boxShadow = `0 0 8px ${accent}`;
  }

  if (engineSuspendTimer) {
    clearTimeout(engineSuspendTimer);
    engineSuspendTimer = 0;
  }

  const light = isLightTheme();
  let mountedEngine = p.engine;

  const eqRouting = resolveEqRouting(state.eqMode);
  if (p.engine === 'cinema3d') {
    cinemaEngine.setQuality(state.glQuality);
    cinemaEngine.setTheme(light);
    cinemaEngine.setShowEqLine?.(eqRouting.allowPresetBuiltInEq);
    cinemaEngine.setEqLineStyle?.(eqRouting.eqMode);
    cinemaEngine.setBallisticsMode?.(state.ballistics);
    cinemaEngine.setTargetFps?.(state.targetFps);
    cinemaEngine.setStageLighting(state.stageExp, state.stageBloom, ambientBackdrop.getRigIndex());
    const cinSeq = cinemaEngine.allocateMountSeq?.() ?? null;
    const mounted = cinemaEngine.mount(p.cinemaMode || 'kinetic-curl-accelerator', { seq: cinSeq, presetId: p.id });
    if (mountSeq !== applyMountSeq) return;
    if (mounted) {
      const urlProf = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('profile') : null;
      if (!urlProf && !store.get(SONORA_STORAGE_KEYS.RENDER_PROFILE, null) && cinemaEngine.renderProfile) {
        state.renderProfile = cinemaEngine.renderProfile;
        const sA = $('selRenderProfile');
        if (sA) sA.value = state.renderProfile;
        const sB = $('selWorldsRenderProfile');
        if (sB) sB.value = state.renderProfile;
      }
      DOM.stageAM.classList.add('hidden-layer');
      DOM.stageCanvas.classList.add('hidden-layer');
      DOM.stageGLWrap.classList.add('hidden-layer');
      DOM.stageCinemaWrap?.classList.remove('hidden-layer');
    } else {
      mountedEngine = 'canvas';
      DOM.stageCinemaWrap?.classList.add('hidden-layer');
      DOM.stageGLWrap.classList.add('hidden-layer');
      DOM.stageAM.classList.add('hidden-layer');
      DOM.stageCanvas.classList.remove('hidden-layer');
      canvasEngine.setTheme(light);
      canvasEngine.setShowEqLine?.(eqRouting.allowPresetBuiltInEq);
      canvasEngine.resume('silk');
    }
  } else if (p.engine === 'webgl') {
    webglEngine.setQuality(state.glQuality);
    webglEngine.setTheme(light);
    webglEngine.setShowEqLine?.(eqRouting.allowPresetBuiltInEq);
    webglEngine.setBallisticsMode?.(state.ballistics);
    webglEngine.setStageLighting(state.stageExp, state.stageBloom, ambientBackdrop.getRigIndex());
    webglEngine.setPresetId?.(p.id);
    const mounted = webglEngine.mount(p.shaderMode || 'holoVoxonDome3d', p.id);
    if (mounted) {
      DOM.stageAM.classList.add('hidden-layer');
      DOM.stageCanvas.classList.add('hidden-layer');
      DOM.stageCinemaWrap?.classList.add('hidden-layer');
      DOM.stageGLWrap.classList.remove('hidden-layer');
    } else {
      mountedEngine = 'canvas';
      DOM.stageGLWrap.classList.add('hidden-layer');
      DOM.stageCinemaWrap?.classList.add('hidden-layer');
      DOM.stageAM.classList.add('hidden-layer');
      DOM.stageCanvas.classList.remove('hidden-layer');
      canvasEngine.setTheme(light);
      canvasEngine.setShowEqLine?.(eqRouting.allowPresetBuiltInEq);
      canvasEngine.resume('silk');
    }
  } else if (p.engine === 'canvas') {
    canvasEngine.setTheme(light);
    canvasEngine.setShowEqLine?.(eqRouting.allowPresetBuiltInEq);
    canvasEngine.resume(p.canvasMode || 'silk');
    DOM.stageAM.classList.add('hidden-layer');
    DOM.stageGLWrap.classList.add('hidden-layer');
    DOM.stageCinemaWrap?.classList.add('hidden-layer');
    DOM.stageCanvas.classList.remove('hidden-layer');
  } else {
    analyzer.setOptions(optionsFor(p));
    amWakeFrames = 8;
    if (!document.hidden) {
      analyzer.toggleAnalyzer(true);
      try { analyzer.start?.(); } catch {}
    }
    DOM.stageCanvas.classList.add('hidden-layer');
    DOM.stageGLWrap.classList.add('hidden-layer');
    DOM.stageCinemaWrap?.classList.add('hidden-layer');
    DOM.stageAM.classList.remove('hidden-layer');
  }

  // Suspend outgoing engine after the 220ms optical crossfade (or immediately for deterministic renders)
  if (immediate) {
    suspendInactiveEngines(mountedEngine);
  } else {
    engineSuspendTimer = setTimeout(() => {
      engineSuspendTimer = 0;
      suspendInactiveEngines(mountedEngine);
    }, 240);
  }

  refreshActivePresetFlags(p);
  syncHeavyAudioConsumers();
  if (p.engine !== 'cinema3d') {
    $('btnResetCameraView')?.classList.add('hidden');
  } else {
    $('btnResetCameraView')?.classList.toggle('hidden', !cinemaEngine.cameraRig?.isOffset);
  }
  ambientBackdrop.setDarkRoomMode?.(p.engine === 'cinema3d' || p.engine === 'webgl');
  ambientBackdrop.setSuspended?.(Boolean(p.engine === 'cinema3d' || p.engine === 'webgl' || (p.engine === 'canvas' && p.tier === 'hardware')));
  if (p.engine === 'cinema3d' && !_shaderPrewarmScheduled && cinemaEngine.isMounted && !state.deterministicFrozen) {
    _shaderPrewarmScheduled = true;
    const scheduleWarm = () => {
      if (cinemaEngine.isMounted && !state.deterministicFrozen && !state.desktopVisualsPaused) {
        cinemaEngine.prewarmScenePrograms?.();
      }
    };
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(scheduleWarm, { timeout: 2200 });
    } else {
      window.setTimeout(scheduleWarm, 1200);
    }
  }
  syncStageBrandMark(p);
  if (typeof sovereignUX !== 'undefined') { sovereignUX?.syncAmbientPalette?.(p.id); }

  setText($('presetName'), p.name);
  setText($('presetCatBadge'), p.category);
  setText($('compactPresetName'), p.name);
  setText($('mbPreset'), p.name);
  setText($('drawerTitle'), p.name);
  presetStudio?.setActivePreset?.(p);

  // Show contextual Faceplate toggle only when a Hardware Deck is active
  $('btnDeckPanel')?.classList.toggle('hidden', p.category !== 'Hardware Decks');

  // Show discreet top-right Spectrum Color Switcher on audioMotion spectrums & recolorable 2D canvas instruments
  const canRecolorCanvas = p.engine === 'canvas' && RECOLORABLE_CANVAS_MODES.has(p.canvasMode);
  canvasEngine.setAccentColor(state.colorTintHex || (canRecolorCanvas ? (state.overrides[p.id]?.canvasColor || null) : null));
  $('colorTrayFinishNote')?.classList.toggle('hidden', !(p.engine === 'canvas' && !canRecolorCanvas));
  const colorPill = $('spectrumColorPill');
  if (colorPill) {
    colorPill.classList.toggle('hidden', p.engine !== 'am' && !canRecolorCanvas);
    colorPill.classList.toggle('proq-row', p.engine === 'canvas' && p.canvasMode === 'proq');
    const hasCustomColor = Boolean(state.overrides[p.id]?.gradient || state.overrides[p.id]?.canvasColor);
    $('spectrumColorReset')?.classList.toggle('hidden', !hasCustomColor);
    if (p.engine === 'am') {
      const curGrad = (state.overrides[p.id]?.gradient) || p.options?.gradient || 'glacier';
      colorPill.querySelectorAll('.spec-swatch').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.grad === curGrad);
      });
    } else if (canRecolorCanvas) {
      const curGrad = state.overrides[p.id]?.canvasGrad || '';
      colorPill.querySelectorAll('.spec-swatch').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.grad === curGrad);
      });
    }
  }

  updateChipDirty();
  updateGallerySelection();
  syncAtlasNowPlaying();
  syncFavButton();
  sync3DStatusUI();
  syncVisualControls();
  renderPresetMacrosUI();
  updatePerfHudLabels();
  if (!silent) {
    toast(resolved.redirectedFrom
      ? `Upgraded to ${p.name} (${p.engineBadge}) — EQ & DSP preserved`
      : `${p.name} — ${p.tag}`);
  }
}

function syncStageBrandMark(p) {
  const el = $('stageBrandMark');
  if (!el) return;
  const isPlayStation = p?.category === 'PlayStation Visualizers' || p?.category === 'PlayStation Backgrounds';
  if (!isPlayStation) {
    el.classList.add('hidden');
    el.innerHTML = '';
    return;
  }
  const classicColorIds = new Set([
    'ps1-soundscope',
    'ps5-30th-anniversary',
    'ps5-30th-ps1',
    'ps4-20th-anniversary',
  ]);
  const lightSurfaceIds = new Set([
    'ps5-30th-anniversary',
    'ps5-dualsense-symbols',
    'ps5-30th-ps1',
    'ps4-20th-anniversary',
  ]);
  const useColor = classicColorIds.has(p.id);
  const isLightSurface = lightSurfaceIds.has(p.id);
  el.classList.toggle('is-light', isLightSurface);

  const psMarkup = useColor
    ? `<svg class="brand-ps-svg" viewBox="0 0 24 24" role="img" aria-label="PlayStation">
        <defs>
          <linearGradient id="psMarkRight" x1="13.5" y1="17" x2="23.5" y2="16" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#00a99d"/>
            <stop offset="30%" stop-color="#007bc1"/>
            <stop offset="100%" stop-color="#2e6db4"/>
          </linearGradient>
          <linearGradient id="psMarkLeft" x1="0.4" y1="17" x2="8.4" y2="16" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#f3c300"/>
            <stop offset="56%" stop-color="#e5b800"/>
            <stop offset="86%" stop-color="#00a99d"/>
            <stop offset="100%" stop-color="#00968c"/>
          </linearGradient>
          <linearGradient id="psMarkP" x1="9" y1="2.6" x2="18.8" y2="21.4" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#ed1c2e"/>
            <stop offset="55%" stop-color="#df0024"/>
            <stop offset="100%" stop-color="#b5001c"/>
          </linearGradient>
        </defs>
        <path fill="url(#psMarkRight)" d="${PLAYSTATION_COLOR_PATHS.sRight}"/>
        <path fill="url(#psMarkLeft)" d="${PLAYSTATION_COLOR_PATHS.sLeft}"/>
        <path fill="url(#psMarkP)" d="${PLAYSTATION_COLOR_PATHS.p}"/>
      </svg>`
    : `<svg class="brand-ps-svg" viewBox="0 0 24 24" role="img" aria-label="PlayStation">
        <path fill="currentColor" d="${PLAYSTATION_SVG_PATH}"/>
      </svg>`;

  const sonyMarkup = `<svg class="brand-sony-svg" viewBox="0 9.4 24 5.2" role="img" aria-label="Sony">
      <path fill="currentColor" d="${SONY_SVG_PATH}"/>
    </svg>`;

  el.innerHTML = `${psMarkup}<span class="brand-mark-divider"></span>${sonyMarkup}`;
  el.classList.remove('hidden');
}

function unload3DEngine() {
  if (engineSuspendTimer) {
    clearTimeout(engineSuspendTimer);
    engineSuspendTimer = 0;
  }
  webglEngine.dispose();
  cinemaEngine.dispose();
  const target = state.last2DPresetId || 'hw-ta-e2000';
  applyPreset(target, { silent: true, immediate: true });
  sync3DStatusUI();
  toast('3D GPU Engine unloaded — 0 MB VRAM');
}

function sync3DStatusUI() {
  const cinemaActive = cinemaEngine.active && cinemaEngine.isMounted;
  const webglActive = webglEngine.active && webglEngine.isMounted;
  const mounted = cinemaActive || webglActive || webglEngine.isMounted || cinemaEngine.isMounted;
  $('btnOpenVisuals')?.classList.toggle('active', cinemaActive || webglActive);
  $('worldsDot')?.classList.toggle('mounted', cinemaActive || webglActive);
  $('btnUnload3D')?.classList.toggle('hidden', !mounted);
  const toolbar = $('worldsToolbar');
  if (toolbar) {
    const showToolbar = mounted || state.category === '3D Worlds' || state.category === 'Cinema 3D Showcase';
    toolbar.classList.toggle('hidden', !showToolbar);
    toolbar.classList.toggle('mounted', cinemaActive || webglActive);
  }
  const selWorldsRp = $('selWorldsRenderProfile');
  if (selWorldsRp) selWorldsRp.value = state.renderProfile;
  const chkWorldsGov = $('chkWorldsAdaptiveGov');
  if (chkWorldsGov) chkWorldsGov.checked = !!state.adaptiveGovernor;

  const titleEl = $('worldsStatusTitle');
  const subEl = $('worldsStatusSub');
  if (titleEl && subEl) {
    if (cinemaActive) {
      titleEl.textContent = `Cinema 3D HDR Engine Active · ${activePreset.name} (${state.glQuality}× Scale)`;
      subEl.textContent = 'Three.js HDR PBR + ACES Filmic Bloom reusing a single persistent WebGL2 context. Drag on stage to orbit camera; double-click to recenter. Click "Unload 3D GPU" to release 100% of VRAM.';
    } else if (webglActive) {
      titleEl.textContent = `Precision 5K Shader Engine Active · ${activePreset.name} (${state.glQuality}× Scale)`;
      subEl.textContent = 'WebGL2 shader pipeline active on persistent GPU context. Drag on stage to orbit camera; double-click to recenter. Click "Unload 3D GPU" to release VRAM.';
    } else if (mounted) {
      titleEl.textContent = '3D GPU Context Warm (Scene Disposed)';
      subEl.textContent = 'Scene geometry and textures were disposed cleanly while keeping the GPU context warm for instant 220ms optical crossfades. Click "Unload 3D GPU" to fully release the context.';
    } else {
      titleEl.textContent = '3D GPU Engine Dormant (0 MB VRAM)';
      subEl.textContent = '3D environments mount WebGL2 on demand with optical crossfades and clean resource disposal.';
    }
  }

  document.querySelectorAll('#glQualityPills button').forEach((b) => {
    b.classList.toggle('active', Math.abs(Number(b.dataset.q) - state.glQuality) < 0.02);
  });
}

function updateChipDirty() {
  const dirty = !!(state.overrides[state.presetId] && Object.keys(state.overrides[state.presetId]).length);
  $('presetChip')?.classList.toggle('dirty', dirty);
}

function getActivePlaybackList() {
  return getPlaybackPool(allPresets(), {
    includeArchive: false,
    currentPreset: activePreset,
  });
}

function stepPreset(delta) {
  const list = getActivePlaybackList();
  if (!list.length) return;
  const idx = list.findIndex((p) => p.id === state.presetId);
  const nextIdx = ((idx >= 0 ? idx : 0) + delta + list.length) % list.length;
  applyPreset(list[nextIdx].id);
}

function shufflePreset() {
  const list = getActivePlaybackList();
  if (!list.length) return;
  let idx = Math.floor(Math.random() * list.length);
  if (list.length > 1 && list[idx].id === state.presetId) idx = (idx + 1) % list.length;
  applyPreset(list[idx].id);
}

/* ---------------- Auto-Drift Slideshow ---------------- */
let driftTimer = null;
function setDrift(on) {
  state.driftOn = !!on;
  clearInterval(driftTimer);
  if (state.driftOn) {
    driftTimer = setInterval(() => {
      if (document.hidden || state.deterministicFrozen) return;
      const list = getActivePlaybackList();
      if (!list.length) return;
      const favPool = list.filter((p) => state.favorites.includes(p.id));
      const pool = favPool.length >= 2 ? favPool : list;
      const idx = pool.findIndex((p) => p.id === state.presetId);
      const next = pool[(idx + 1) % pool.length] || list[0];
      applyPreset(next.id, { silent: true });
    }, state.driftSeconds * 1000);
    toast(`Auto-Drift enabled (every ${state.driftSeconds}s)`);
  } else {
    toast('Auto-Drift disabled');
  }
}

/* ---------------- 4 Streamlined Workspace Layouts & Theme ---------------- */
async function setUIShell(shellId, { silent = false } = {}) {
  const valid = normalizeShellId(shellId);
  state.ui = valid;
  store.set(SONORA_STORAGE_KEYS.UI_SHELL, valid);
  document.body.dataset.ui = valid;

  document.querySelectorAll('.shell-card').forEach((c) => {
    c.classList.toggle('active', c.dataset.shell === valid);
  });

  // Trigger synchronous & next-frame layout measurement so canvases match exact new stage height
  handleStageLayoutResize();
  syncHeavyAudioConsumers();
  requestAnimationFrame(() => handleStageLayoutResize());

  wake();
  if (!silent) {
    const meta = UI_SHELLS.find((s) => s.id === valid);
    if (meta) toast(`Workspace: ${meta.name}`);
  }
}

function cycleUIShell() {
  const idx = UI_SHELLS.findIndex((s) => s.id === state.ui);
  setUIShell(UI_SHELLS[(idx + 1) % UI_SHELLS.length].id);
}

const THEME_LABELS = {
  dark: 'Obsidian Dark Studio',
  light: 'Porcelain Light Studio',
  'aero-dark': 'Aero Night Glass',
  'aero-light': 'Aero Aqua Sky',
  'vista-glass': 'Windows Vista Glass',
  'win8-metro': 'Windows 8 Metro Tile',
  'sevastopol-amber': 'Sevastopol Amber CRT',
  'pipboy-phos': 'Vault-Tec Phosphor',
};

function setTheme(theme, { silent = false } = {}) {
  state.theme = VALID_THEMES.includes(theme) ? theme : 'dark';
  store.set(SONORA_STORAGE_KEYS.THEME, state.theme);
  document.body.dataset.theme = state.theme;
  document.querySelectorAll('#themePills button').forEach((b) => {
    b.classList.toggle('active', b.dataset.theme === state.theme);
  });
  const light = isLightTheme();
  desktopBridge?.setTitleBarOverlayColors?.(
    light
      ? { color: '#f1f5f9', symbolColor: '#0f172a', height: 46 }
      : { color: '#0b0e14', symbolColor: '#e2e8f0', height: 46 },
  );
  ambientBackdrop.setTheme(light, state.theme);
  canvasEngine.setTheme(light, state.theme);
  webglEngine.setTheme(light);
  cinemaEngine.setTheme(light);
  sovereignUX?.syncTheme?.(light, state.theme);
  if (activePreset.engine === 'am') {
    analyzer.setOptions(optionsFor(activePreset));
    wakeAmEngine(6);
  }
  if (!silent) toast(THEME_LABELS[state.theme] || 'Obsidian Dark Studio');
}

const LIGHT_RIG_LABELS = {
  studio: 'Studio Key-Light Rig',
  cinema: 'Cinema Volumetric Beam',
  neon: 'Dual Edge Rim Wash',
  blackout: 'Mastering Reference Blackout',
};

function setStageLighting(opts = {}, { silent = false } = {}) {
  if (opts.rig && LIGHT_RIG_LABELS[opts.rig]) {
    state.lightRig = opts.rig;
    store.set(SONORA_STORAGE_KEYS.LIGHT_RIG, state.lightRig);
  }
  let syncStudioState = false;
  if (typeof opts.exposure === 'number' && !Number.isNaN(opts.exposure)) {
    state.stageExp = Math.max(0.5, Math.min(1.65, opts.exposure));
    store.set(SONORA_STORAGE_KEYS.STAGE_EXP, state.stageExp);
    syncStudioState = true;
  }
  if (typeof opts.bloom === 'number' && !Number.isNaN(opts.bloom)) {
    state.stageBloom = Math.max(0, Math.min(1.6, opts.bloom));
    store.set(SONORA_STORAGE_KEYS.STAGE_BLOOM, state.stageBloom);
    syncStudioState = true;
  }
  if (syncStudioState) saveStudioStateV2();
  ambientBackdrop.setStageLighting({
    rig: state.lightRig,
    exposure: state.stageExp,
    bloom: state.stageBloom,
  });
  webglEngine.setStageLighting(state.stageExp, state.stageBloom, ambientBackdrop.getRigIndex());
  cinemaEngine.setStageLighting(state.stageExp, state.stageBloom, ambientBackdrop.getRigIndex());
  sovereignUX?.syncStageLighting?.();
  document.querySelectorAll('#stageRigPills button').forEach((b) => {
    b.classList.toggle('active', b.dataset.rig === state.lightRig);
  });
  const expSl = $('stageExpSlider');
  if (expSl && Number(expSl.value) !== state.stageExp) {
    expSl.value = state.stageExp;
    paintRange(expSl);
  }
  const expVal = $('stageExpVal');
  if (expVal) expVal.textContent = `${Math.round(state.stageExp * 100)}%`;
  const blmSl = $('stageBloomSlider');
  if (blmSl && Number(blmSl.value) !== state.stageBloom) {
    blmSl.value = state.stageBloom;
    paintRange(blmSl);
  }
  const blmVal = $('stageBloomVal');
  if (blmVal) blmVal.textContent = `${Math.round(state.stageBloom * 100)}%`;
  wakeAmEngine(4);
  if (!silent && opts.rig) toast(LIGHT_RIG_LABELS[state.lightRig] || 'Studio Key-Light Rig');
}

function cycleTheme() {
  const idx = VALID_THEMES.indexOf(state.theme);
  setTheme(VALID_THEMES[(idx + 1) % VALID_THEMES.length]);
}

/* ---------------- Precision DSP & Mastering Controls ---------------- */
function setRestoreDspOnLaunch(on, { silent = false } = {}) {
  state.restoreDspOnLaunch = Boolean(on);
  store.set(SONORA_STORAGE_KEYS.RESTORE_DSP_ON_LAUNCH, state.restoreDspOnLaunch);
  audio.restoreDspOnLaunch = state.restoreDspOnLaunch;
  const chk = $('chkRestoreDspOnLaunch');
  if (chk) chk.checked = state.restoreDspOnLaunch;
  if (!silent) {
    toast(state.restoreDspOnLaunch
      ? 'DSP Restore on Launch: Enabled'
      : 'DSP Restore on Launch: Off (boots Source Direct Dry)');
  }
  return state.restoreDspOnLaunch;
}

function setDBFB(on, { silent = false } = {}) {
  state.dbfb = audio.setDBFB(on);
  store.set(SONORA_STORAGE_KEYS.DBFB, state.dbfb);
  $('btnDBFB')?.classList.toggle('active', state.dbfb);
  const chk = $('chkDBFB');
  if (chk) chk.checked = state.dbfb;
  syncDeckDspState();
  pushDesktopDspState();
  syncDspSafetyBadge();
  if (!silent) toast(state.dbfb ? `Bass Contour Active (+6.0 dB max @ ${state.dbfbFreq || 56} Hz)` : 'Bass Contour Off');
}

function setDbfbFrequency(hz, { silent = false } = {}) {
  state.dbfbFreq = audio.setDbfbFrequency(hz);
  store.set(SONORA_STORAGE_KEYS.DBFB_FREQ, state.dbfbFreq);
  if (!silent) toast(`Bass Contour Frequency: ${state.dbfbFreq} Hz`);
  return state.dbfbFreq;
}

function setEqBypass(bypass, { silent = false } = {}) {
  state.eqBypass = Boolean(bypass);
  store.set(SONORA_STORAGE_KEYS.EQ_BYPASS, state.eqBypass);
  audio.setEqBypass(state.eqBypass);
  const chk = $('eqBypassChk');
  if (chk) chk.checked = state.eqBypass;
  syncDspSafetyBadge();
  if (!silent) toast(state.eqBypass ? 'EQ bypassed' : 'EQ active');
  return state.eqBypass;
}

function setAnalyserTapPosition(pos, { silent = false } = {}) {
  state.analyserTapPos = audio.setAnalyserTapPosition(pos);
  store.set(SONORA_STORAGE_KEYS.ANALYSER_TAP_POS, state.analyserTapPos);
  const sel = $('selAnalyserTap');
  if (sel) sel.value = state.analyserTapPos;
  if (!silent) toast(state.analyserTapPos === 'pre' ? 'Analyser Tap: Pre-DSP (Raw Input)' : 'Analyser Tap: Post-DSP (Processed)');
  return state.analyserTapPos;
}

function setDSEE(on, { silent = false } = {}) {
  state.dsee = audio.setDSEE(on);
  store.set(SONORA_STORAGE_KEYS.DSEE, state.dsee);
  $('btnDSEE')?.classList.toggle('active', state.dsee);
  const chk = $('chkDSEE');
  if (chk) chk.checked = state.dsee;
  syncDeckDspState();
  pushDesktopDspState();
  syncDspSafetyBadge();
  if (!silent) toast(state.dsee ? 'Harmonic Air Shelf Active (+3.8 dB @ 10.5 kHz)' : 'Harmonic Air Off');
}

function setRenderProfile(profile, { silent = false, persist = true } = {}) {
  const next = profile === 'ci-software' ? 'ci-software' : 'reference-unleashed';
  state.renderProfile = next;
  if (persist) store.set(SONORA_STORAGE_KEYS.RENDER_PROFILE, next);
  cinemaEngine.setRenderProfile?.(next);
  const selA = $('selRenderProfile');
  if (selA) selA.value = next;
  const selB = $('selWorldsRenderProfile');
  if (selB) selB.value = next;
  sync3DStatusUI();
  updatePerfHudLabels();
  if (!silent) {
    toast(next === 'ci-software'
      ? 'Render Profile: CI Software'
      : 'Render Profile: Reference Unleashed · Native 5K · 4× MSAA · Ultra CFD');
  }
  return next;
}

function setAdaptiveGovernor(on, { silent = false } = {}) {
  state.adaptiveGovernor = Boolean(on);
  store.set(SONORA_STORAGE_KEYS.ADAPTIVE_GOVERNOR, state.adaptiveGovernor);
  cinemaEngine.setGovernorMode?.(
    state.adaptiveGovernor
      ? 'adaptive'
      : (cinemaEngine.renderProfile === 'ci-software' ? 'ci-software' : 'unleashed')
  );
  const chkA = $('chkAdaptiveGovernor');
  if (chkA) chkA.checked = state.adaptiveGovernor;
  const chkB = $('chkWorldsAdaptiveGov');
  if (chkB) chkB.checked = state.adaptiveGovernor;
  updatePerfHudLabels();
  if (!silent) {
    toast(state.adaptiveGovernor ? 'Adaptive Governor: ON' : 'Adaptive Governor: OFF (Unleashed)');
  }
  return state.adaptiveGovernor;
}

function setDbfbAmount(amount, { silent = true } = {}) {
  const n = Number(amount);
  state.dbfbAmount = Math.max(0, Math.min(1, Number.isFinite(n) ? n : 1.0));
  store.set(SONORA_STORAGE_KEYS.DBFB_AMOUNT, state.dbfbAmount);
  audio.setDbfbAmount?.(state.dbfbAmount);
  const sl = $('tcDbfbAmount');
  if (sl) { sl.value = state.dbfbAmount; paintRange(sl); }
  setText($('tcDbfbAmountVal'), `${Math.round(state.dbfbAmount * 100)}%`);
  if (!silent) toast(`DBFB Punch: ${Math.round(state.dbfbAmount * 100)}%`);
  return state.dbfbAmount;
}

function setGraphicEqBand(idx, db) {
  if (idx < 0 || idx >= 10) return 0;
  if (!Array.isArray(state.graphicEq10) || state.graphicEq10.length !== 10) {
    state.graphicEq10 = new Array(10).fill(0);
  }
  const clamped = Math.max(-12, Math.min(12, Math.round(Number(db) * 2) / 2));
  state.graphicEq10[idx] = clamped;
  store.set(SONORA_STORAGE_KEYS.GRAPHIC_EQ_10, state.graphicEq10);
  audio.setGraphicEqBand?.(idx, clamped);
  syncDspSafetyBadge();
  return clamped;
}

function setGraphicEq10(gains) {
  if (!Array.isArray(gains)) return state.graphicEq10;
  state.graphicEq10 = Array.from({ length: 10 }, (_, i) => Math.max(-12, Math.min(12, Number(gains[i]) || 0)));
  store.set(SONORA_STORAGE_KEYS.GRAPHIC_EQ_10, state.graphicEq10);
  audio.setGraphicEq10?.(state.graphicEq10);
  buildTcGeq10();
  syncDspSafetyBadge();
  return state.graphicEq10;
}

function setParametricBand(idx, cfg = {}) {
  if (idx < 0 || idx >= 4) return null;
  if (!Array.isArray(state.parametricEq4) || state.parametricEq4.length !== 4) {
    state.parametricEq4 = PARAMETRIC_DEFAULT_BANDS.map((b) => ({ ...b }));
  }
  const next = { ...state.parametricEq4[idx], ...cfg };
  state.parametricEq4[idx] = next;
  store.set(SONORA_STORAGE_KEYS.PARAMETRIC_EQ_4, state.parametricEq4);
  audio.setParametricBand?.(idx, next);
  syncDspSafetyBadge();
  return next;
}

function setParametricEq4(bands) {
  if (!Array.isArray(bands)) return state.parametricEq4;
  state.parametricEq4 = PARAMETRIC_DEFAULT_BANDS.map((def, i) => ({ ...def, ...(bands[i] || {}) }));
  store.set(SONORA_STORAGE_KEYS.PARAMETRIC_EQ_4, state.parametricEq4);
  audio.setParametricEq4?.(state.parametricEq4);
  buildTcPeq4();
  syncDspSafetyBadge();
  return state.parametricEq4;
}

function setTcEqTab(tab) {
  const mode = tab === 'geq10' || tab === 'peq4' ? tab : 'eq5';
  state.tcEqTab = mode;
  $('btnTcTabEq5')?.classList.toggle('active', mode === 'eq5');
  $('btnTcTabEq5')?.setAttribute('aria-selected', String(mode === 'eq5'));
  $('btnTcTabGeq10')?.classList.toggle('active', mode === 'geq10');
  $('btnTcTabGeq10')?.setAttribute('aria-selected', String(mode === 'geq10'));
  $('btnTcTabPeq4')?.classList.toggle('active', mode === 'peq4');
  $('btnTcTabPeq4')?.setAttribute('aria-selected', String(mode === 'peq4'));
  $('tcEqCanvas')?.classList.toggle('hidden', mode === 'geq10');
  $('tcGeq10Grid')?.classList.toggle('hidden', mode !== 'geq10');
  $('tcPeq4Grid')?.classList.toggle('hidden', mode !== 'peq4');
  if (tcEqController && (mode === 'eq5' || mode === 'peq4')) {
    tcEqController.setMode(mode);
    tcEqController.resize();
  }
  if (mode === 'eq5') setText($('tcActiveBandReadout'), 'Drag nodes: Freq × Gain · Red line: Limiter · Shift+Drag/Wheel: Q');
  else if (mode === 'geq10') setText($('tcActiveBandReadout'), '10-Band ISO Graphic EQ (31.25 Hz–16 kHz, ±12 dB)');
  else setText($('tcActiveBandReadout'), '4-Band Master PEQ Canvas + Fine Controls · Shift+Drag/Wheel: Q');
}

function buildTcGeq10() {
  const host = $('tcGeq10Grid');
  if (!host) return;
  const gains = Array.isArray(state.graphicEq10) && state.graphicEq10.length === 10
    ? state.graphicEq10
    : new Array(10).fill(0);
  host.innerHTML = ISO_GRAPHIC_FREQS.map((hz, i) => {
    const lbl = hz >= 1000 ? `${hz / 1000}k` : (hz < 100 ? hz.toFixed(hz % 1 === 0 ? 0 : 1) : String(hz));
    const v = Number(gains[i]) || 0;
    return `<div class="tc-geq-col">
      <em class="mono" data-geqval="${i}">${v > 0 ? '+' : ''}${v.toFixed(1)}</em>
      <input type="range" min="-12" max="12" step="0.5" value="${v}" data-geq="${i}" aria-label="${lbl} Hz">
      <span class="mono">${lbl}</span>
    </div>`;
  }).join('');
  host.querySelectorAll('input[data-geq]').forEach((inp) => {
    inp.oninput = (e) => {
      const idx = Number(e.target.dataset.geq);
      const val = setGraphicEqBand(idx, Number(e.target.value));
      const em = host.querySelector(`em[data-geqval="${idx}"]`);
      if (em) em.textContent = `${val > 0 ? '+' : ''}${val.toFixed(1)}`;
    };
  });
}

function buildTcPeq4() {
  const host = $('tcPeq4Grid');
  if (!host) return;
  const labels = ['Low Shelf', 'Low-Mid', 'High-Mid', 'High Shelf'];
  const bands = Array.isArray(state.parametricEq4) && state.parametricEq4.length === 4
    ? state.parametricEq4
    : PARAMETRIC_DEFAULT_BANDS;
  host.innerHTML = bands.map((b, i) => `
    <div class="tc-peq-row mono">
      <strong>${labels[i]}</strong>
      <label class="tc-peq-cell"><span>Freq (${Math.round(b.freq)}Hz)</span><input type="range" class="studio-range" min="${i === 0 ? 20 : i === 1 ? 80 : i === 2 ? 600 : 2500}" max="${i === 0 ? 450 : i === 1 ? 1800 : i === 2 ? 9000 : 18000}" step="5" value="${b.freq}" data-peq-f="${i}"></label>
      <label class="tc-peq-cell"><span>Gain (${b.gainDb > 0 ? '+' : ''}${Number(b.gainDb).toFixed(1)}dB)</span><input type="range" class="studio-range" min="-12" max="12" step="0.5" value="${b.gainDb}" data-peq-g="${i}"></label>
      <label class="tc-peq-cell"><span>Q (${Number(b.q).toFixed(2)})</span><input type="range" class="studio-range" min="0.25" max="8" step="0.05" value="${b.q}" data-peq-q="${i}"></label>
    </div>
  `).join('');
  host.querySelectorAll('input[data-peq-f]').forEach((inp) => {
    paintRange(inp);
    inp.oninput = (e) => {
      const i = Number(e.target.dataset.peqF);
      const val = Number(e.target.value);
      setParametricBand(i, { freq: val });
      const sp = e.target.parentElement?.querySelector('span');
      if (sp) sp.textContent = `Freq (${Math.round(val)}Hz)`;
      paintRange(e.target);
    };
  });
  host.querySelectorAll('input[data-peq-g]').forEach((inp) => {
    paintRange(inp);
    inp.oninput = (e) => {
      const i = Number(e.target.dataset.peqG);
      const val = Number(e.target.value);
      setParametricBand(i, { gainDb: val });
      const sp = e.target.parentElement?.querySelector('span');
      if (sp) sp.textContent = `Gain (${val > 0 ? '+' : ''}${val.toFixed(1)}dB)`;
      paintRange(e.target);
    };
  });
  host.querySelectorAll('input[data-peq-q]').forEach((inp) => {
    paintRange(inp);
    inp.oninput = (e) => {
      const i = Number(e.target.dataset.peqQ);
      const val = Number(e.target.value);
      setParametricBand(i, { q: val });
      const sp = e.target.parentElement?.querySelector('span');
      if (sp) sp.textContent = `Q (${val.toFixed(2)})`;
      paintRange(e.target);
    };
  });
}

function toggleSoundfieldConsole(force) {
  state.soundfieldConsoleOpen = typeof force === 'boolean' ? force : !state.soundfieldConsoleOpen;
  if (state.soundfieldConsoleOpen && !isPopoutConsole && state.tuningOpen) {
    toggleTuningConsole(false);
  }
  $('soundfieldConsole')?.classList.toggle('hidden', !state.soundfieldConsoleOpen);
  if (state.soundfieldConsoleOpen) {
    syncSoundfieldConsoleUI();
    wake();
  }
}

function syncSoundfieldConsoleUI() {
  const pills = $('sfcModePills');
  const curNorm = normalizeSoundfieldMode(state.soundfield);
  const curMeta = curNorm === 'custom'
    ? { name: 'Custom IR', desc: audio.getCustomIrMeta?.()?.name ? `Custom True-Stereo IR: ${audio.getCustomIrMeta().name}` : 'Loaded custom .wav impulse response' }
    : (SOUNDFIELD_PRESETS.find((m) => normalizeSoundfieldMode(m.id) === curNorm) || SOUNDFIELD_PRESETS[0]);
  if (pills) {
    pills.innerHTML = SOUNDFIELD_PRESETS.map((m) => {
      const mNorm = normalizeSoundfieldMode(m.id);
      const lbl = m.id === 'direct' ? 'Direct' : (m.shortLabel ? m.shortLabel[0] + m.shortLabel.slice(1).toLowerCase() : escHtml(m.name));
      return `<button type="button" class="mini-pill ${mNorm === curNorm ? 'active' : ''}" data-sfc="${m.canonicalId || m.id}" title="${escHtml(m.desc)}">${lbl}</button>`;
    }).join('');
    pills.querySelectorAll('button').forEach((b) => {
      b.onclick = () => setSoundfield(b.dataset.sfc);
    });
  }
  setText($('sfcModeDesc'), curMeta.desc);
  const dSl = $('sfcDecayScale');
  if (dSl) { dSl.value = state.sfDecayScale; paintRange(dSl); setText($('sfcDecayScaleVal'), `${Number(state.sfDecayScale).toFixed(2)}×`); }
  const preEff = state.sfPreDelayMs !== null ? state.sfPreDelayMs : Math.round((curMeta.preDelayMs || 0) * state.sfDecayScale);
  const pSl = $('sfcPreDelay');
  if (pSl) { pSl.value = preEff; paintRange(pSl); setText($('sfcPreDelayVal'), `${Math.round(preEff)}ms`); }
  const eSl = $('sfcEarlyLate');
  if (eSl) { eSl.value = state.sfEarlyLate; paintRange(eSl); setText($('sfcEarlyLateVal'), `${Math.round(state.sfEarlyLate * 100)}%`); }
  const hSl = $('sfcHfDamping');
  if (hSl) { hSl.value = state.sfHfDamping; paintRange(hSl); setText($('sfcHfDampingVal'), `${Math.round(state.sfHfDamping * 100)}%`); }
  const wSl = $('sfcWetMix');
  if (wSl) { wSl.value = state.soundfieldMix; paintRange(wSl); setText($('sfcWetMixVal'), `${Math.round(state.soundfieldMix * 100)}%`); }
  syncCustomIrUI();
}

function setAcousticParams(params = {}, { silent = true } = {}) {
  if (params.decayScale !== undefined && Number.isFinite(Number(params.decayScale))) {
    state.sfDecayScale = Math.max(0.4, Math.min(1.6, Number(params.decayScale)));
    state.roomSize = Math.max(0, Math.min(1, (state.sfDecayScale - 0.65) / 0.70));
    store.set(SONORA_STORAGE_KEYS.SF_DECAY_SCALE, state.sfDecayScale);
    store.set(SONORA_STORAGE_KEYS.ROOM_SIZE, state.roomSize);
  }
  if (params.preDelayMs !== undefined) {
    state.sfPreDelayMs = params.preDelayMs === null ? null : Math.max(0, Math.min(160, Number(params.preDelayMs)));
    store.set(SONORA_STORAGE_KEYS.SF_PREDELAY_MS, state.sfPreDelayMs);
  }
  if (params.earlyLateBalance !== undefined && Number.isFinite(Number(params.earlyLateBalance))) {
    state.sfEarlyLate = Math.max(0, Math.min(1, Number(params.earlyLateBalance)));
    store.set(SONORA_STORAGE_KEYS.SF_EARLY_LATE, state.sfEarlyLate);
  }
  if (params.hfDamping !== undefined && Number.isFinite(Number(params.hfDamping))) {
    state.sfHfDamping = Math.max(0, Math.min(1, Number(params.hfDamping)));
    store.set(SONORA_STORAGE_KEYS.SF_HF_DAMPING, state.sfHfDamping);
  }
  audio.setAcousticParams?.({
    decayScale: state.sfDecayScale,
    preDelayMs: state.sfPreDelayMs,
    earlyLateBalance: state.sfEarlyLate,
    hfDamping: state.sfHfDamping,
  });
  syncSoundfieldConsoleUI();
  const tcRoom = $('tcRoomSize');
  if (tcRoom) { tcRoom.value = state.roomSize; paintRange(tcRoom); setText($('tcRoomSizeVal'), `${Math.round(state.roomSize * 100)}%`); }
  const drRoom = $('sfRoomSlider');
  if (drRoom) { drRoom.value = state.roomSize; paintRange(drRoom); setText($('sfRoomVal'), `${Math.round(state.roomSize * 100)}%`); }
  broadcastConsoleState?.('acoustic');
  if (!silent) toast('Acoustic parameters updated');
}

function setSoundfield(modeId, { silent = false, preserveMix = false } = {}) {
  state.soundfield = audio.setSoundfield(modeId, { preserveMix });
  if (Number.isFinite(Number(audio.soundfieldMix))) {
    state.soundfieldMix = audio.soundfieldMix;
    if (!preserveMix) store.set(SONORA_STORAGE_KEYS.SOUNDFIELD_MIX, state.soundfieldMix);
    const sl = $('sfMixSlider');
    if (sl) { sl.value = state.soundfieldMix; paintRange(sl); }
    setText($('sfMixVal'), `${Math.round(state.soundfieldMix * 100)}%`);
    const tcSl = $('tcSfMix');
    if (tcSl) { tcSl.value = state.soundfieldMix; paintRange(tcSl); setText($('tcSfMixVal'), `${Math.round(state.soundfieldMix * 100)}%`); }
  }
  store.set(SONORA_STORAGE_KEYS.SOUNDFIELD, state.soundfield);
  const curNorm = normalizeSoundfieldMode(state.soundfield);
  const meta = curNorm === 'custom'
    ? { name: 'Custom IR', desc: audio.getCustomIrMeta?.()?.name ? `Custom True-Stereo IR: ${audio.getCustomIrMeta().name}` : 'Loaded custom .wav impulse response' }
    : (SOUNDFIELD_PRESETS.find((m) => normalizeSoundfieldMode(m.id) === curNorm) || SOUNDFIELD_PRESETS[0]);
  document.querySelectorAll('#soundfieldPills button').forEach((b) => {
    b.classList.toggle('active', normalizeSoundfieldMode(b.dataset.sf) === curNorm);
  });
  const subEl = $('sfDescSub');
  if (subEl) subEl.textContent = meta.desc;
  if (state.tuningOpen) syncTuningConsoleUI();
  syncSoundfieldConsoleUI();
  updateInlineDspStatusPill();
  syncDeckDspState();
  pushDesktopDspState();
  syncDspSafetyBadge();
  broadcastConsoleState?.('soundfield');
  if (!silent) {
    toast(curNorm === 'off' ? 'Acoustic Space: Direct / Bypass' : `Acoustic Space: ${meta.name}`);
  }
}

function cycleSoundfield() {
  const curNorm = normalizeSoundfieldMode(state.soundfield);
  const idx = SOUNDFIELD_PRESETS.findIndex((m) => normalizeSoundfieldMode(m.id) === curNorm);
  const next = SOUNDFIELD_PRESETS[(idx + 1) % SOUNDFIELD_PRESETS.length];
  setSoundfield(next.canonicalId || next.id);
}

function setSoundfieldMix(val, { silent = false } = {}) {
  state.soundfieldMix = audio.setSoundfieldMix(val);
  store.set(SONORA_STORAGE_KEYS.SOUNDFIELD_MIX, state.soundfieldMix);
  const sl = $('sfMixSlider');
  if (sl) { sl.value = state.soundfieldMix; paintRange(sl); }
  const lbl = $('sfMixVal');
  if (lbl) lbl.textContent = `${Math.round(state.soundfieldMix * 100)}%`;
  const tcSl = $('tcSfMix');
  if (tcSl) { tcSl.value = state.soundfieldMix; paintRange(tcSl); setText($('tcSfMixVal'), `${Math.round(state.soundfieldMix * 100)}%`); }
  const sfcSl = $('sfcWetMix');
  if (sfcSl) { sfcSl.value = state.soundfieldMix; paintRange(sfcSl); setText($('sfcWetMixVal'), `${Math.round(state.soundfieldMix * 100)}%`); }
  syncDspSafetyBadge();
  broadcastConsoleState?.('sfMix');
  if (!silent) toast(`Space Mix: ${Math.round(state.soundfieldMix * 100)}%`);
}

/* ---------------- Phase 10: Binaural Crossfeed, Split Cockpit & System Diagnostics ---------------- */
const CROSSFEED_LABELS = Object.freeze({
  off: 'Off',
  'monitors-60': '60° Monitors',
  'nearfield-45': '45° Nearfield',
});

function syncCrossfeedUI() {
  const cur = normalizeCrossfeedMode(state.crossfeedMode);
  const host = $('tcCrossfeedPills');
  if (host) {
    host.querySelectorAll('[data-xf]').forEach((btn) => {
      const active = btn.dataset.xf === cur;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }
}

function getCrossfeedMode() {
  return normalizeCrossfeedMode(state.crossfeedMode);
}

function setCrossfeedMode(mode, { silent = false } = {}) {
  const next = normalizeCrossfeedMode(mode);
  state.crossfeedMode = next;
  store.set(SONORA_STORAGE_KEYS.CROSSFEED_MODE, next);
  audio.setCrossfeedMode?.(next);
  syncCrossfeedUI();
  syncDeckDspState();
  syncDspSafetyBadge();
  splitCockpit?.setDspState?.(_deckDspState);
  if (!_applyingRemoteSync) broadcastConsoleState?.('crossfeed');
  if (!silent) toast(`Binaural Crossfeed: ${CROSSFEED_LABELS[next] || next}`);
  return next;
}

function cycleCrossfeedMode({ silent = false } = {}) {
  const idx = CROSSFEED_MODES.indexOf(getCrossfeedMode());
  const next = CROSSFEED_MODES[(idx + 1) % CROSSFEED_MODES.length];
  return setCrossfeedMode(next, { silent });
}

function ensureSplitCockpit() {
  if (splitCockpit) return splitCockpit;
  const stageRowEl = $('stageRow');
  const primaryStageEl = $('stageWrap');
  const dividerEl = $('splitCockpitDivider');
  const companionPaneEl = $('splitCompanionPane');
  const companionCanvasEl = $('splitCompanionCanvas');
  const companionSelectEl = $('splitCompanionSelect');
  if (!stageRowEl || !primaryStageEl || !companionPaneEl || !companionCanvasEl) return null;

  splitCockpit = new SplitCockpitController({
    stageRowEl,
    primaryStageEl,
    dividerEl,
    companionPaneEl,
    companionCanvasEl,
    companionSelectEl,
    createCanvasEngine: (cvs) => {
      const eng = new SonoraCanvasEngine(cvs);
      eng.getEqGains = () => state.eqGains;
      eng.getEqFreqs = () => state.eqFreqs;
      eng.getEqQs = () => state.eqQs;
      eng.getTrackTitle = () => canvasEngine.getTrackTitle();
      eng.getVolume = () => state.volume;
      eng.getLimiterCeiling = () => state.limiterCeiling;
      eng.getIsPlaying = () => audio.isPlaying();
      eng.onEqDrag = (band, db, hz, q) => setEqBandValue(band, db, hz, q);
      eng.onLimiterDrag = (db) => setLimiterCeiling(db, { silent: true });
      eng.onAction = dispatchFaceplateAction;
      return eng;
    },
    resolvePresetById: (id) => presetById(id),
    onAction: dispatchFaceplateAction,
    onPrimaryResize: () => {
      handleStageLayoutResize();
    },
    onStateChange: (scState) => {
      if (!scState) return;
      state.splitCockpitEnabled = Boolean(scState.enabled);
      state.splitCockpitRatio = Number(scState.splitRatio) || 0.64;
      state.splitCockpitCompanion = String(scState.companionPresetId || 'hw-sony-909es-stack');
      store.set(SONORA_STORAGE_KEYS.SPLIT_COCKPIT_ENABLED, state.splitCockpitEnabled);
      store.set(SONORA_STORAGE_KEYS.SPLIT_COCKPIT_RATIO, state.splitCockpitRatio);
      store.set(SONORA_STORAGE_KEYS.SPLIT_COCKPIT_COMPANION, state.splitCockpitCompanion);
      $('btnSplitCockpit')?.classList.toggle('active', state.splitCockpitEnabled);
    },
  });

  splitCockpit.setCompanionPreset(state.splitCockpitCompanion);
  splitCockpit.setSplitRatio(state.splitCockpitRatio);
  splitCockpit.setTheme(isLightTheme(), state.theme);
  splitCockpit.setShowControls(Boolean(state.deckControls));
  splitCockpit.setDspState(_deckDspState);
  splitCockpit.setSmtcMeta(state.smtcState);
  return splitCockpit;
}

function toggleSplitCockpit(force, { silent = false } = {}) {
  const sc = ensureSplitCockpit();
  if (!sc) return null;
  const target = typeof force === 'boolean' ? force : !sc.getState().enabled;
  sc.setEnabled(target);
  if (target) {
    syncDeckDspState();
    sc.setDspState(_deckDspState);
    sc.setSmtcMeta(state.smtcState);
    sc.setTheme(isLightTheme(), state.theme);
    sc.setShowControls(Boolean(state.deckControls));
  }
  handleStageLayoutResize();
  syncHeavyAudioConsumers();
  $('btnSplitCockpit')?.classList.toggle('active', Boolean(target));
  if (!silent) toast(target ? 'Split Cockpit: ON' : 'Split Cockpit: OFF');
  return sc.getState();
}

function setSplitCockpitRatio(ratio, { silent = true } = {}) {
  const sc = ensureSplitCockpit();
  if (!sc) return state.splitCockpitRatio;
  sc.setSplitRatio(ratio);
  handleStageLayoutResize();
  if (!silent) toast(`Split Ratio: ${Math.round(sc.getState().splitRatio * 100)}%`);
  return sc.getState().splitRatio;
}

function setSplitCompanionPreset(presetId, { silent = false } = {}) {
  const sc = ensureSplitCockpit();
  if (!sc) return state.splitCockpitCompanion;
  sc.setCompanionPreset(presetId);
  syncHeavyAudioConsumers();
  if (!silent) {
    const opt = COMPANION_DECK_OPTIONS.find((o) => o.id === presetId);
    toast(`Companion Deck: ${opt?.label || presetId}`);
  }
  return sc.getState().companionPresetId;
}

function getSplitCockpitState() {
  const sc = splitCockpit;
  if (sc) return sc.getState();
  return {
    enabled: Boolean(state.splitCockpitEnabled),
    splitRatio: Number(state.splitCockpitRatio) || 0.64,
    companionPresetId: String(state.splitCockpitCompanion || 'hw-sony-909es-stack'),
  };
}

function getCompanionHitRegions() {
  return splitCockpit?.getCompanionHitRegions?.() || [];
}

let _lastSystemDiagSnapshot = null;

function renderSystemHealthCards(snap) {
  const host = $('sysHealthGrid');
  if (!host || !snap) return;
  const g = snap.gpu || {};
  const disp = snap.display || {};
  const sp = snap.shaderPrewarm || {};
  const ft = snap.frameTimes || {};
  const au = snap.audio || {};
  const sc = snap.splitCockpit || {};
  const desk = snap.desktop || null;
  const kv = (k, v) => `<div class="sys-health-kv"><span>${escHtml(k)}</span><strong class="mono">${escHtml(String(v ?? '—'))}</strong></div>`;
  const warningHtml = g.adapterWarning
    ? `<div class="sys-health-kv" role="alert" style="color:#fbbf24"><span>Adapter Warning</span><strong>${escHtml(g.adapterWarning)}</strong></div>`
    : '';
  const cpuJs = Number(ft.cpuJsMs ?? snap.cpuJsMs ?? ft.meanMs ?? 0);
  const gpuMs = Number(ft.gpuRenderMs ?? snap.gpuRenderMs ?? 0);
  const cards = [
    `<div class="sys-health-card"><h3>GPU &amp; Viewport</h3>`
      + kv('Renderer', g.renderer || snap.gpuRenderer || '—')
      + warningHtml
      + kv('Profile', snap.renderProfile || '—')
      + kv('Viewport', `${disp.cssWidth ?? snap.cssWidth ?? '—'}×${disp.cssHeight ?? snap.cssHeight ?? '—'} (${disp.aspectLabel ?? snap.aspectLabel ?? '—'})`)
      + kv('Physical', `${disp.physicalWidth ?? snap.physicalWidth ?? '—'}×${disp.physicalHeight ?? snap.physicalHeight ?? '—'} @ ${disp.dpr ?? snap.dpr ?? 1}×`)
      + kv('Effective Res', disp.effectiveResolution || snap.effectiveResolution || '—')
      + kv('MSAA / HDR', `${snap.msaaSamples ?? 0}× / ${snap.hdrHalfFloat ? 'RGBA16F' : 'RGBA8'}`)
      + `</div>`,
    `<div class="sys-health-card"><h3>Shaders &amp; Performance</h3>`
      + kv('Parallel Compile', snap.khrParallelShaderCompile ? 'Supported' : 'Fallback')
      + kv('Prewarm', `Q:${sp.queued ?? 0} · InFlight:${sp.inflight ?? 0} · Done:${sp.finalized ?? 0}`)
      + kv('FPS / Mean', `${ft.fps ?? 0} FPS · ${ft.meanMs ?? 0} ms`)
      + kv('CPU JS / GPU ms', `${cpuJs.toFixed(2)} ms / ${gpuMs.toFixed(2)} ms`)
      + kv('p50 / p95', `${ft.p50Ms ?? 0} / ${ft.p95Ms ?? 0} ms`)
      + kv('Draws / Geo / Tex', `${ft.drawCalls ?? 0} / ${ft.geometries ?? 0} / ${ft.textures ?? 0}`)
      + `</div>`,
    `<div class="sys-health-card"><h3>Audio DSP Pipeline</h3>`
      + kv('State / Rate', `${au.state || 'suspended'} · ${au.sampleRate || 48000} Hz`)
      + kv('Latency (base/out)', `${au.baseLatencyMs ?? 0} / ${au.outputLatencyMs ?? 0} ms`)
      + kv('Limiter Lookahead', `${au.limiterLookaheadMs ?? 1.5} ms`)
      + kv('Source / Sink', `${au.activeInputSource || 'idle'} · ${au.outputSinkLabel || 'default'}`)
      + kv('Crossfeed / SF', `${au.crossfeedMode || state.crossfeedMode} · ${au.soundfieldMode || state.soundfield}`)
      + kv('A/B Dry / Bridge', `${au.abDry ? 'DRY' : 'WET'} · ${au.vbCableBridgeStatus || 'n/a'}`)
      + `</div>`,
    `<div class="sys-health-card"><h3>Cockpit &amp; Runtime</h3>`
      + kv('Split Cockpit', sc.enabled ? `ON (${Math.round((sc.splitRatio ?? 0.64) * 100)}%)` : 'OFF')
      + kv('Companion Deck', sc.companionPresetId || state.splitCockpitCompanion)
      + kv('App Version', desk?.appVersion || '9.2.0')
      + kv('Runtime', desk ? `Electron ${desk.electronVersion} · Chrome ${desk.chromeVersion}` : 'Browser Standalone')
      + kv('Platform', desk ? `${desk.platform} / ${desk.arch}` : 'Web')
      + `</div>`,
  ];
  host.innerHTML = cards.join('');
}

async function refreshSystemHealthModal() {
  const snap = await collectSystemHealthSnapshot({
    cinemaEngine,
    webglEngine,
    canvasEngine,
    audio,
    desktopBridge,
    perfTelemetry: getPerfTelemetry(),
    splitCockpit,
    ambientBackdrop,
  });
  _lastSystemDiagSnapshot = snap;
  renderSystemHealthCards(snap);
  return snap;
}

async function openSystemHealthModal() {
  const dlg = $('systemHealthModal');
  if (!dlg) return null;
  if (typeof dlg.showModal === 'function' && !dlg.open) {
    dlg.showModal();
  } else if (!dlg.hasAttribute('open')) {
    dlg.setAttribute('open', '');
  }
  return refreshSystemHealthModal();
}

function closeSystemHealthModal() {
  const dlg = $('systemHealthModal');
  if (!dlg) return;
  if (typeof dlg.close === 'function' && dlg.open) {
    dlg.close();
  } else {
    dlg.removeAttribute('open');
  }
}

/* ---------------- Phase 7: Custom WAV IR, AutoEQ, MIDI Learn, SMTC & Pop-Out Sync ---------------- */
const POPOUT_CHANNEL_NAME = 'sonora-control-deck-v1';
let _popoutChannel = null;
let _popoutWinRef = null;
let _applyingRemoteSync = false;
let _popoutTelemetryTimer = 0;

function syncCustomIrUI() {
  const badge = $('sfcIrMetaBadge');
  const clearBtn = $('btnClearCustomIr');
  const meta = audio.getCustomIrMeta?.() || null;
  if (meta) {
    const chLabel = meta.isTrueStereo4Ch ? '4ch TS' : `${meta.numChannels || 2}ch`;
    const rt = Number.isFinite(meta.rt60Sec) ? `RT60 ${meta.rt60Sec.toFixed(2)}s` : '';
    setText(badge, `${meta.name || 'Custom IR'} · ${chLabel}${rt ? ` · ${rt}` : ''}`);
    clearBtn?.classList.remove('hidden');
  } else {
    setText(badge, 'Drop 1/2/4-ch .wav IR or browse');
    clearBtn?.classList.add('hidden');
  }
}

async function loadCustomIrFile(file) {
  if (!file) return null;
  try {
    const buf = await file.arrayBuffer();
    const meta = audio.loadCustomIrArrayBuffer(buf, file.name || 'Custom IR');
    state.soundfield = 'custom';
    store.set(SONORA_STORAGE_KEYS.SOUNDFIELD, 'custom');
    syncSoundfieldConsoleUI();
    syncCustomIrUI();
    syncDeckDspState();
    pushDesktopDspState();
    syncDspSafetyBadge();
    broadcastConsoleState('customIr');
    toast(`Loaded IR: ${meta?.name || file.name} (${meta?.isTrueStereo4Ch ? '4-ch True-Stereo' : `${meta?.numChannels || 2}-ch`})`);
    return meta;
  } catch (err) {
    toast(err?.message || 'Failed to parse .wav impulse response');
    return null;
  }
}

function clearCustomIrUI() {
  audio.clearCustomIr?.();
  if (state.soundfield === 'custom') {
    state.soundfield = 'bypass';
    store.set(SONORA_STORAGE_KEYS.SOUNDFIELD, 'bypass');
  }
  syncSoundfieldConsoleUI();
  syncCustomIrUI();
  syncDeckDspState();
  pushDesktopDspState();
  syncDspSafetyBadge();
  broadcastConsoleState('clearIr');
  toast('Custom IR cleared');
}

function syncAutoEqUI() {
  const sel = $('tcAutoEqPresetSelect');
  const badge = $('tcAutoEqBadge');
  const bypassBtn = $('btnCalBypass');
  if (sel) {
    const existingBuiltin = sel.querySelector('option[data-builtin="1"]');
    if (!existingBuiltin) {
      for (const prof of BUILTIN_AUTOEQ_PROFILES) {
        const opt = document.createElement('option');
        opt.value = prof.id;
        opt.textContent = prof.name;
        opt.dataset.builtin = '1';
        sel.appendChild(opt);
      }
    }
    let customOpt = sel.querySelector('option[value="custom"]');
    if (state.calEqProfile?.id === 'custom') {
      if (!customOpt) {
        customOpt = document.createElement('option');
        customOpt.value = 'custom';
        sel.appendChild(customOpt);
      }
      customOpt.textContent = `Custom: ${state.calEqProfile.name || 'Imported .txt'}`;
      sel.value = 'custom';
    } else {
      if (customOpt) customOpt.remove();
      sel.value = state.calEqProfile?.id || '';
    }
  }
  if (bypassBtn) {
    const bp = Boolean(state.calEqBypass);
    bypassBtn.setAttribute('aria-pressed', bp ? 'true' : 'false');
    bypassBtn.classList.toggle('active', bp);
  }
  if (badge) {
    const st = audio.getAutoEqState?.();
    if (state.calEqProfile?.name) {
      const pre = st?.preampDb ? ` · ${st.preampDb.toFixed(1)} dB` : '';
      const bands = st?.bandCount ? ` · ${st.bandCount}b` : '';
      setText(badge, `${state.calEqBypass ? '[BYP] ' : ''}${state.calEqProfile.name}${bands}${pre}`);
    } else {
      setText(badge, 'No profile');
    }
  }
}

function applyAutoEqProfileText(text, name = 'AutoEQ Profile', id = 'custom', { silent = false } = {}) {
  const res = audio.applyAutoEqProfile?.(text, name);
  if (!res || res.ok === false) {
    if (!silent) toast(res?.error || 'Could not parse AutoEQ .txt profile');
    return res;
  }
  state.calEqProfile = { id, name: res.name || name, text };
  store.set(SONORA_STORAGE_KEYS.CAL_EQ_PROFILE, state.calEqProfile);
  syncDeckDspState();
  syncAutoEqUI();
  broadcastConsoleState('calEq');
  if (!silent) toast(`AutoEQ Active: ${res.name || name} (${res.filters?.length || 0} bands)`);
  return res;
}

function clearAutoEqProfileUI({ silent = false } = {}) {
  audio.clearAutoEqProfile?.();
  state.calEqProfile = null;
  store.set(SONORA_STORAGE_KEYS.CAL_EQ_PROFILE, null);
  syncDeckDspState();
  syncAutoEqUI();
  broadcastConsoleState('calEq');
  if (!silent) toast('AutoEQ Calibration cleared');
}

function setCalibrationBypass(on, { silent = false } = {}) {
  state.calEqBypass = Boolean(audio.setCalibrationBypass ? audio.setCalibrationBypass(on) : on);
  store.set(SONORA_STORAGE_KEYS.CAL_EQ_BYPASS, state.calEqBypass);
  syncAutoEqUI();
  syncDeckDspState();
  syncDspSafetyBadge();
  broadcastConsoleState('calBypass');
  if (!silent) toast(state.calEqBypass ? 'AutoEQ Calibration Bypassed' : 'AutoEQ Calibration Active');
  return state.calEqBypass;
}

async function importAutoEqFile(file) {
  if (!file) return null;
  try {
    const text = await file.text();
    const label = String(file.name || 'Imported AutoEQ').replace(/\.txt$/i, '');
    return applyAutoEqProfileText(text, label, 'custom');
  } catch {
    toast('Could not read AutoEQ .txt file');
    return null;
  }
}

/* ---------------- Phase 11: Dynamic EQ, Room EQ & Per-Sink Recall ---------------- */
function persistDynamicEq() {
  store.set(SONORA_STORAGE_KEYS.DYNAMIC_EQ, {
    enabled: Boolean(state.dynEqEnabled),
    bands: state.dynEqBands.map((b) => ({ ...b })),
  });
}

function syncDynamicEqUI() {
  const chk = $('chkDynEqEnabled');
  const badge = $('tcDynEqBadge');
  if (chk) chk.checked = Boolean(state.dynEqEnabled);
  if (badge) setText(badge, state.dynEqEnabled ? 'Active · 3-Band' : 'Off');
  for (let i = 0; i < 3; i++) {
    const b = state.dynEqBands[i] || DYNAMIC_EQ_DEFAULT_BANDS[i];
    const thr = $(`tcDynEqThr${i}`);
    const thrV = $(`tcDynEqThrVal${i}`);
    const rng = $(`tcDynEqRng${i}`);
    const rngV = $(`tcDynEqRngVal${i}`);
    if (thr) { thr.value = String(b.thresholdDb ?? -18); paintRange(thr); }
    if (thrV) setText(thrV, `${Math.round(b.thresholdDb ?? -18)}dB`);
    if (rng) { rng.value = String(b.maxRangeDb ?? -6); paintRange(rng); }
    if (rngV) setText(rngV, `${Number(b.maxRangeDb ?? -6).toFixed(1)}dB`);
  }
}

function setDynamicEqEnabled(on, { silent = false } = {}) {
  state.dynEqEnabled = Boolean(audio.setDynamicEqEnabled ? audio.setDynamicEqEnabled(on) : on);
  persistDynamicEq();
  syncDynamicEqUI();
  syncDspSafetyBadge();
  broadcastConsoleState('dynEq');
  if (!silent) toast(state.dynEqEnabled ? 'Dynamic EQ (3-Band) Enabled' : 'Dynamic EQ Off');
  return state.dynEqEnabled;
}

function setDynamicEqBandParam(idx, partial) {
  const i = Number(idx);
  if (!Number.isInteger(i) || i < 0 || i > 2) return;
  const prev = state.dynEqBands[i] || { ...DYNAMIC_EQ_DEFAULT_BANDS[i] };
  const next = { ...prev, ...partial };
  state.dynEqBands[i] = next;
  audio.setDynamicEqBand?.(i, next);
  persistDynamicEq();
  syncDynamicEqUI();
  broadcastConsoleState('dynEq');
}

function persistRoomEq() {
  store.set(SONORA_STORAGE_KEYS.ROOM_EQ_PROFILE, state.roomEqProfile
    ? { ...state.roomEqProfile, bypass: Boolean(state.roomEqBypass) }
    : null);
}

function syncRoomEqUI() {
  const badge = $('tcRoomEqBadge');
  const bpBtn = $('btnRoomEqBypass');
  if (bpBtn) {
    const bp = Boolean(state.roomEqBypass);
    bpBtn.setAttribute('aria-pressed', bp ? 'true' : 'false');
    bpBtn.classList.toggle('active', bp);
  }
  if (badge) {
    if (state.roomEqProfile?.name) {
      const cnt = state.roomEqProfile.filters?.length ?? audio.getRoomEqState?.()?.bandCount ?? 0;
      const pre = Number.isFinite(state.roomEqProfile.preampDb) && state.roomEqProfile.preampDb !== 0
        ? ` · ${state.roomEqProfile.preampDb.toFixed(1)} dB`
        : '';
      setText(badge, `${state.roomEqBypass ? '[BYP] ' : ''}${state.roomEqProfile.name} (${cnt}b)${pre}`);
    } else {
      setText(badge, 'No profile');
    }
  }
}

function applyRoomEqProfileText(text, name = 'Room EQ Profile', { silent = false } = {}) {
  const res = typeof text === 'string'
    ? audio.applyRoomEqProfile?.(text, name) || parseRoomEqProfile(text, { name, sampleRate: audio.ctx?.sampleRate || 48000 })
    : audio.applyRoomEqProfile?.(text, name);
  if (!res || !res.ok) {
    if (!silent) toast(res?.error || 'Could not parse Room EQ calibration file');
    return res;
  }
  state.roomEqProfile = {
    name: res.name || name,
    format: res.format || 'rew',
    preampDb: res.preampDb ?? 0,
    text: typeof text === 'string' ? text : (state.roomEqProfile?.text || ''),
    filters: res.filters || [],
  };
  persistRoomEq();
  syncRoomEqUI();
  broadcastConsoleState('roomEq');
  if (!silent) toast(`Room EQ Active: ${state.roomEqProfile.name} (${res.filters?.length || 0} biquads)`);
  return res;
}

function clearRoomEqProfileUI({ silent = false } = {}) {
  audio.clearRoomEqProfile?.();
  state.roomEqProfile = null;
  state.roomEqBypass = false;
  persistRoomEq();
  syncRoomEqUI();
  broadcastConsoleState('roomEq');
  if (!silent) toast('Room / Speaker EQ cleared');
}

function setRoomEqBypass(on, { silent = false } = {}) {
  state.roomEqBypass = Boolean(audio.setRoomEqBypass ? audio.setRoomEqBypass(on) : on);
  persistRoomEq();
  syncRoomEqUI();
  syncDspSafetyBadge();
  broadcastConsoleState('roomEq');
  if (!silent) toast(state.roomEqBypass ? 'Room EQ Bypassed' : 'Room EQ Active');
  return state.roomEqBypass;
}

function applyCustomBallistics(partial, { silent = false } = {}) {
  const next = normalizeCustomBallistics({ ...state.ballisticsCustom, ...partial });
  state.ballisticsCustom = next;
  store.set(SONORA_STORAGE_KEYS.BALLISTICS_CUSTOM, next);
  cinemaEngine.ballistics?.setCustomBallistics?.(next);
  webglEngine.ballistics?.setCustomBallistics?.(next);
  if (!silent) toast('Analyzer ballistics updated');
  return next;
}

function setBackdropDensity(val, { persist = true } = {}) {
  const v = Math.max(0, Math.min(2.0, Number.isFinite(Number(val)) ? Number(val) : 1.0));
  state.backdropDensity = v;
  ambientBackdrop.setBackdropDensity?.(v);
  if (persist) store.set(SONORA_STORAGE_KEYS.BACKDROP_DENSITY, v);
  return v;
}

function setBackdropOpacity(val, { persist = true } = {}) {
  const v = Math.max(0, Math.min(1.0, Number.isFinite(Number(val)) ? Number(val) : 1.0));
  state.backdropOpacity = v;
  ambientBackdrop.setBackdropOpacity?.(v);
  if (persist) store.set(SONORA_STORAGE_KEYS.BACKDROP_OPACITY, v);
  return v;
}

function setHudAutoHideSec(sec, { persist = true } = {}) {
  const v = Math.max(0, Math.min(300, Number.isFinite(Number(sec)) ? Number(sec) : 0));
  state.hudAutoHideSec = v;
  if (persist) store.set(SONORA_STORAGE_KEYS.HUD_AUTO_HIDE_SEC, v);
  wake();
  return v;
}

function bindCurrentCalibrationToActiveSink() {
  const sinkId = state.outputSinkId || audio.outputSinkId || 'default';
  const label = audio.outputSinkLabel || sinkId;
  const bound = audio.bindActiveCalibrationToSink?.(sinkId, label);
  if (bound) {
    toast(`Calibration bound to ${label}`);
  }
  return bound;
}

function applySinkCalibrationIfPresent(sinkId, sinkLabel = '') {
  const cal = audio.getCalibrationForSink?.(sinkId, sinkLabel);
  if (!cal) return false;
  if (cal.autoEqProfile?.text) {
    applyAutoEqProfileText(cal.autoEqProfile.text, cal.autoEqProfile.name || 'AutoEQ', cal.autoEqId || 'custom', { silent: true });
  }
  if (cal.roomEqProfile?.text || cal.roomEqProfile?.filters?.length) {
    applyRoomEqProfileText(cal.roomEqProfile.text || cal.roomEqProfile, cal.roomEqProfile.name || 'Room EQ', { silent: true });
  }
  if (typeof cal.crossfeedMode === 'string') {
    setCrossfeedMode(cal.crossfeedMode, { silent: true });
  }
  if (cal.dynEqState && typeof cal.dynEqState === 'object') {
    if (Array.isArray(cal.dynEqState.bands)) {
      state.dynEqBands = cal.dynEqState.bands.slice(0, 3);
      audio.setDynamicEqBands?.(state.dynEqBands);
    }
    setDynamicEqEnabled(Boolean(cal.dynEqState.enabled), { silent: true });
  }
  toast(`Recalled calibration for ${cal.label || sinkLabel || sinkId}`);
  return true;
}

function downloadStudioProfileBackup() {
  const json = exportStudioProfileJson({ appVersion: '9.2.0' });
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `sonora-studio-profile${STUDIO_PROFILE_FILE_EXT}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`Exported studio profile (${STUDIO_PROFILE_FILE_EXT})`);
}

function applyImportedProfilePayload(rawJson) {
  const res = importStudioProfileJson(rawJson);
  if (!res.ok) {
    toast(res.error || 'Invalid studio profile JSON');
    return res;
  }
  // Re-hydrate immediate live settings without requiring a hard reload
  state.hudAutoHideSec = Number(store.get(SONORA_STORAGE_KEYS.HUD_AUTO_HIDE_SEC, 0)) || 0;
  setBackdropDensity(store.get(SONORA_STORAGE_KEYS.BACKDROP_DENSITY, 1.0), { persist: false });
  setBackdropOpacity(store.get(SONORA_STORAGE_KEYS.BACKDROP_OPACITY, 1.0), { persist: false });
  applyCustomBallistics(store.get(SONORA_STORAGE_KEYS.BALLISTICS_CUSTOM, DEFAULT_CUSTOM_BALLISTICS), { silent: true });
  state.shortcutOverrides = loadShortcutOverrides(null, SONORA_STORAGE_KEYS.SHORTCUT_OVERRIDES);
  buildShortcutsSheet();
  syncUserVariantsFromSdk();
  renderGalleryGrid();
  const nextTheme = store.get(SONORA_STORAGE_KEYS.THEME, state.theme);
  if (nextTheme) setTheme(nextTheme, { silent: true });
  toast(`Imported Studio Profile (${res.appliedKeys.length} keys)`);
  return res;
}

function refreshAfterUserVariantChange(preferredId = null) {
  syncUserVariantsFromSdk();
  resetGalleryThumbnails?.();
  if ($('gallery')?.classList.contains('open')) renderGalleryGrid();
  if (preferredId) {
    applyPreset(preferredId);
  }
}

async function handlePowerStateChange(st) {
  const phase = String(st?.phase || st?.state || '').toLowerCase();
  if (phase === 'suspend' || phase === 'lock-screen' || st?.suspended) {
    handleDesktopVisibilityState({ pauseVisuals: true });
    try { await audio.ctx?.suspend?.(); } catch {}
    return;
  }
  if (phase === 'resume' || phase === 'unlock-screen' || st?.suspended === false) {
    try {
      const outputs = await audio.listAudioOutputs();
      const targetSink = state.outputSinkId || '';
      if (targetSink && outputs.some((d) => d.deviceId === targetSink && !isVirtualCableOutputDevice(d.label))) {
        await audio.setOutputDevice(targetSink);
        applySinkCalibrationIfPresent(targetSink, outputs.find((d) => d.deviceId === targetSink)?.label || '');
      }
      if (audio.ctx?.state === 'suspended') {
        await audio.ctx.resume();
      }
    } catch {}
    handleDesktopVisibilityState({ pauseVisuals: false });
  }
}

async function handleGpuProcessReset(info) {
  try {
    toast(`GPU process reset (${info?.reason || 'recovered'}) — restoring renderer`);
    if (activePreset?.engine === 'cinema3d') {
      cinemaEngine.dispose?.();
      applyPreset(activePreset.id, { silent: true, immediate: true });
    } else if (activePreset?.engine === 'webgl') {
      webglEngine.dispose?.();
      applyPreset(activePreset.id, { silent: true, immediate: true });
    }
  } catch {}
}

async function handleAudioDevicesChanged(outputs) {
  if (!Array.isArray(outputs)) return;
  const activeSink = state.outputSinkId || '';
  if (!activeSink) return;
  const hit = outputs.find((d) => d.deviceId === activeSink);
  if (hit && !isVirtualCableOutputDevice(hit.label)) {
    applySinkCalibrationIfPresent(hit.deviceId, hit.label);
  }
}

function syncMidiLearnUI() {
  const btn = $('btnTcMidiLearn');
  if (btn) {
    const active = Boolean(midi.learnModeActive);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.classList.toggle('active', active);
  }
  const armed = midi.learningTarget || '';
  document.querySelectorAll('[data-midi-target]').forEach((el) => {
    el.classList.toggle('midi-learn-armed', Boolean(armed && el.dataset.midiTarget === armed));
  });
}

function toggleMidiLearnMode(force) {
  const next = typeof force === 'boolean' ? force : !midi.learnModeActive;
  midi.setLearnMode?.(next);
  if (next && midi.supported && !midi.enabled) {
    midi.enable().catch(() => {});
  }
  syncMidiLearnUI();
  toast(next
    ? 'MIDI Learn armed — click a highlighted control, then turn a hardware knob'
    : 'MIDI Learn off');
  return next;
}

function applySmtcUpdate(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const title = typeof s.title === 'string' ? s.title.trim() : '';
  const artist = typeof s.artist === 'string' ? s.artist.trim() : '';
  const album = typeof s.album === 'string' ? s.album.trim() : '';
  const tintHex = sanitizeStudioColorHex(s.tintHex) || '';
  const active = Boolean(s.active || title || artist);
  state.smtcState = {
    active,
    title,
    artist,
    album,
    playbackStatus: typeof s.playbackStatus === 'string' ? s.playbackStatus : '',
    sourceAppId: typeof s.sourceAppId === 'string' ? s.sourceAppId : '',
    tintHex,
  };

  const badge = $('smtcNowPlayingBadge');
  const txt = $('smtcBadgeText');
  const dot = $('smtcBadgeDot');
  if (badge) {
    if (active && (title || artist)) {
      const label = artist && title ? `${artist} — ${title}` : (title || artist);
      setText(txt, label);
      badge.title = album ? `${label} · ${album}` : label;
      if (dot && tintHex) dot.style.background = tintHex;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }
  canvasEngine.setDeckSmtcMeta?.(state.smtcState);
  if (state.smtcAutoTint && active && tintHex) {
    setColorTint(tintHex, state.colorTintStrength, { silent: true });
  }
  return state.smtcState;
}

function initSmtcListener() {
  desktopBridge?.onSmtcUpdate?.((payload) => applySmtcUpdate(payload));
  desktopBridge?.getSmtcMedia?.()?.then?.((payload) => {
    if (payload && (payload.active || payload.title || payload.artist)) {
      applySmtcUpdate(payload);
    }
  })?.catch?.(() => {});
  if (typeof navigator !== 'undefined' && navigator.mediaSession?.metadata) {
    const m = navigator.mediaSession.metadata;
    if (!state.smtcState.active && (m.title || m.artist)) {
      applySmtcUpdate({ active: true, title: m.title || '', artist: m.artist || '', album: m.album || '' });
    }
  }
}

function collectConsoleSyncState() {
  return {
    presetId: state.presetId,
    presetMacros: exportAllMacrosSnapshot(),
    eqGains: state.eqGains,
    eqFreqs: state.eqFreqs,
    eqQs: state.eqQs,
    eqBypass: Boolean(state.eqBypass),
    graphicEq10: state.graphicEq10,
    parametricEq4: state.parametricEq4,
    dbfb: Boolean(state.dbfb),
    dbfbFreq: state.dbfbFreq,
    dbfbAmount: state.dbfbAmount,
    dsee: Boolean(state.dsee),
    soundfield: state.soundfield,
    soundfieldMix: state.soundfieldMix,
    roomSize: state.roomSize,
    sfDecayScale: state.sfDecayScale,
    sfPreDelayMs: state.sfPreDelayMs,
    sfEarlyLate: state.sfEarlyLate,
    sfHfDamping: state.sfHfDamping,
    tapeDrive: state.tapeDrive,
    delayMix: state.delayMix,
    delayTime: state.delayTime,
    stereoWidth: state.stereoWidth,
    crossfeedMode: state.crossfeedMode,
    limiterCeiling: state.limiterCeiling,
    limiterMakeup: Boolean(state.limiterMakeup),
    masterBypass: Boolean(state.masterBypass),
    calEqBypass: Boolean(state.calEqBypass),
    calEqProfile: state.calEqProfile,
    dynEqEnabled: Boolean(state.dynEqEnabled),
    dynEqBands: state.dynEqBands,
    roomEqProfile: state.roomEqProfile,
    roomEqBypass: Boolean(state.roomEqBypass),
    smtcState: state.smtcState,
  };
}

function postPopoutPayload(msg) {
  try { _popoutChannel?.postMessage(msg); } catch {}
  try { desktopBridge?.sendPopoutMessage?.(msg); } catch {}
  if (isPopoutConsole) {
    try { window.opener?.postMessage(msg, window.location.origin); } catch {}
  } else if (_popoutWinRef && !_popoutWinRef.closed) {
    try { _popoutWinRef.postMessage(msg, window.location.origin); } catch {}
  }
}

function broadcastConsoleState(reason = 'sync') {
  if (_applyingRemoteSync) return;
  postPopoutPayload({
    source: isPopoutConsole ? 'popout' : 'primary',
    type: 'sonora-console-state',
    reason,
    state: collectConsoleSyncState(),
  });
}

function applyRemoteConsoleState(msg) {
  if (!msg || msg.type !== 'sonora-console-state' || !msg.state) return;
  const src = msg.source;
  if ((isPopoutConsole && src === 'popout') || (!isPopoutConsole && src === 'primary')) return;
  const s = msg.state;
  _applyingRemoteSync = true;
  try {
    if (typeof s.presetId === 'string' && s.presetId && isPopoutConsole && s.presetId !== state.presetId) {
      state.presetId = s.presetId;
      activePreset = presetById(s.presetId);
    }
    if (s.presetMacros && typeof s.presetMacros === 'object') {
      importAllMacrosSnapshot(s.presetMacros);
      store.set(SONORA_STORAGE_KEYS.PRESET_MACROS, exportAllMacrosSnapshot());
    }
    if (Array.isArray(s.eqGains)) s.eqGains.forEach((db, i) => setEqBandValue(i, db, s.eqFreqs?.[i] ?? null, s.eqQs?.[i] ?? null));
    if (Array.isArray(s.graphicEq10)) setGraphicEq10(s.graphicEq10);
    if (Array.isArray(s.parametricEq4)) setParametricEq4(s.parametricEq4);
    if (typeof s.dbfb === 'boolean') setDBFB(s.dbfb, { silent: true });
    if (Number.isFinite(Number(s.dbfbFreq))) setDbfbFrequency(Number(s.dbfbFreq), { silent: true });
    if (Number.isFinite(Number(s.dbfbAmount))) setDbfbAmount(Number(s.dbfbAmount), { silent: true });
    if (typeof s.dsee === 'boolean') setDSEE(s.dsee, { silent: true });
    if (typeof s.soundfield === 'string') setSoundfield(s.soundfield, { silent: true });
    if (Number.isFinite(Number(s.soundfieldMix))) setSoundfieldMix(Number(s.soundfieldMix), { silent: true });
    if (Number.isFinite(Number(s.roomSize))) setRoomSize(Number(s.roomSize), { silent: true });
    setAcousticParams({
      decayScale: s.sfDecayScale,
      preDelayMs: s.sfPreDelayMs,
      earlyLateBalance: s.sfEarlyLate,
      hfDamping: s.sfHfDamping,
    }, { silent: true });
    if (Number.isFinite(Number(s.tapeDrive))) setTapeDrive(Number(s.tapeDrive), { silent: true });
    if (Number.isFinite(Number(s.delayMix))) setDelayMix(Number(s.delayMix), { silent: true });
    if (Number.isFinite(Number(s.delayTime))) setDelayTime(Number(s.delayTime), { silent: true });
    if (Number.isFinite(Number(s.stereoWidth))) setStereoWidth(Number(s.stereoWidth), { silent: true });
    if (typeof s.crossfeedMode === 'string') setCrossfeedMode(s.crossfeedMode, { silent: true });
    if (Number.isFinite(Number(s.limiterCeiling))) setLimiterCeiling(Number(s.limiterCeiling), { silent: true });
    if (typeof s.limiterMakeup === 'boolean') setLimiterAutoMakeup(s.limiterMakeup, { silent: true });
    if (typeof s.masterBypass === 'boolean') setMasterBypass(s.masterBypass, { silent: true });
    if (typeof s.calEqBypass === 'boolean') setCalibrationBypass(s.calEqBypass, { silent: true });
    if (s.calEqProfile && s.calEqProfile.text) {
      applyAutoEqProfileText(s.calEqProfile.text, s.calEqProfile.name, s.calEqProfile.id || 'custom', { silent: true });
    } else if (s.calEqProfile === null && state.calEqProfile !== null) {
      clearAutoEqProfileUI({ silent: true });
    }
    if (Array.isArray(s.dynEqBands)) {
      state.dynEqBands = s.dynEqBands.slice(0, 3);
      audio.setDynamicEqBands?.(state.dynEqBands);
    }
    if (typeof s.dynEqEnabled === 'boolean') setDynamicEqEnabled(s.dynEqEnabled, { silent: true });
    if (typeof s.roomEqBypass === 'boolean') setRoomEqBypass(s.roomEqBypass, { silent: true });
    if (s.roomEqProfile && (s.roomEqProfile.text || s.roomEqProfile.filters?.length)) {
      applyRoomEqProfileText(s.roomEqProfile.text || s.roomEqProfile, s.roomEqProfile.name || 'Room EQ', { silent: true });
    } else if (s.roomEqProfile === null && state.roomEqProfile !== null) {
      clearRoomEqProfileUI({ silent: true });
    }
    if (s.smtcState) applySmtcUpdate(s.smtcState);
    renderPresetMacrosUI();
    syncTuningConsoleUI();
    syncSoundfieldConsoleUI();
    syncAutoEqUI();
    syncDynamicEqUI();
    syncRoomEqUI();
  } finally {
    _applyingRemoteSync = false;
  }
}

function applyRemoteTelemetry(msg) {
  if (!isPopoutConsole || !msg || msg.type !== 'sonora-console-telemetry') return;
  const t = msg.telemetry || {};
  setStyle(DOM.tcGrFill, 'transform', scaleXStr(Math.min(18, Math.abs(t.gr || 0)) / 14));
  setText(DOM.tcGrVal, t.gr > 0.05 ? `-${Number(t.gr).toFixed(1)} dB` : '0.0 dB');
  setText(DOM.tcLufsM, t.lufsM > -69.5 ? Number(t.lufsM).toFixed(1) : '-∞');
  setText(DOM.tcLufsS, t.lufsS > -69.5 ? Number(t.lufsS).toFixed(1) : '-∞');
  setText(DOM.tcLufsI, t.lufsI > -69.5 ? Number(t.lufsI).toFixed(1) : '-∞');
  setText(DOM.tcLra, Number(t.lra || 0).toFixed(1));
  setText(DOM.tcTruePeak, t.truePeak > -80 ? Number(t.truePeak).toFixed(1) : '-∞');
  const corr = Number(t.corr || 0);
  setText(DOM.tcCorr, `${corr >= 0 ? '+' : ''}${corr.toFixed(2)}`);
  setText(DOM.tcCrest, Number(t.crest || 0).toFixed(1));
  const bpmLbl = t.bpm > 30 ? Math.round(t.bpm) : '—';
  const keyLbl = t.keyName || '—';
  setText(DOM.tcBpmKey, `${bpmLbl} · ${keyLbl}`);
  if (Array.isArray(t.rta89) && t.rta89.length > 0) {
    if (!_popoutRtaBuf || _popoutRtaBuf.length !== t.rta89.length) {
      _popoutRtaBuf = new Float32Array(t.rta89.length);
    }
    for (let i = 0; i < t.rta89.length; i++) {
      _popoutRtaBuf[i] = Math.max(0, Math.min(1, (Number(t.rta89[i]) || 0) / 255));
    }
    if (state.tuningOpen && state.tcEqTab !== 'geq10') {
      renderTuningConsoleGraph({ specSmooth: _popoutRtaBuf, sampleRate: Number(t.sampleRate) || 48000 }, { skipTelemetry: true });
    }
  }
}

function setPopoutUiStatus(open) {
  state.popoutOpen = Boolean(open);
  if (!isPopoutConsole) {
    if (state.popoutOpen) {
      state.tuningOpen = false;
      state.soundfieldConsoleOpen = false;
      $('tuningConsole')?.classList.add('hidden');
      $('soundfieldConsole')?.classList.add('hidden');
      $('btnStudioConsole')?.classList.remove('active');
      if (!_popoutTelemetryTimer) {
        _popoutTelemetryTimer = window.setInterval(() => {
          if (!state.popoutOpen) return;
          const r = audio.r128Meter?.getSnapshot?.();
          postPopoutPayload({
            source: 'primary',
            type: 'sonora-console-telemetry',
            telemetry: {
              gr: Math.abs(audio._telemetry?.gainReduction || 0),
              lufsM: audio._telemetry?.lufsM ?? r?.lufsM ?? -100,
              lufsS: audio._telemetry?.lufsS ?? r?.lufsS ?? -100,
              lufsI: audio._telemetry?.lufsI ?? r?.lufsI ?? -100,
              lra: audio._telemetry?.lra ?? r?.lra ?? 0,
              truePeak: audio._telemetry?.truePeak ?? r?.truePeakDb ?? -100,
              corr: r?.correlation ?? audio._telemetry?.r128?.correlation ?? 0,
              crest: r?.crestDb ?? audio._telemetry?.r128?.crestDb ?? 0,
              bpm: audio._telemetry?.bpm || 0,
              keyName: audio._telemetry?.keyName || '',
              sampleRate: audio._telemetry?.sampleRate || 48000,
              rta89: (() => {
                const src = audio._telemetry?.specSmooth;
                const out = new Array(89);
                if (!src || !src.length) { out.fill(0); return out; }
                const last = src.length - 1;
                for (let i = 0; i < 89; i++) {
                  const idx = Math.min(last, Math.round((i / 88) * last));
                  out[i] = Math.max(0, Math.min(255, Math.round((src[idx] || 0) * 255)));
                }
                return out;
              })(),
            },
          });
        }, 125);
      }
      broadcastConsoleState('popout-open');
    } else if (_popoutTelemetryTimer) {
      clearInterval(_popoutTelemetryTimer);
      _popoutTelemetryTimer = 0;
    }
  }
  const btn = $('btnPopoutConsole');
  if (btn) btn.textContent = state.popoutOpen ? 'Re-Dock Deck' : 'Pop Out Deck';
  const sfcBtn = $('btnSfcPopout');
  if (sfcBtn) sfcBtn.textContent = state.popoutOpen ? 'Re-Dock' : 'Pop Out';
  syncHeavyAudioConsumers();
}

async function togglePopoutConsole(force) {
  if (isPopoutConsole) {
    window.close();
    return false;
  }
  const wantOpen = typeof force === 'boolean' ? force : !state.popoutOpen;
  if (desktopBridge?.openPopoutConsole && desktopBridge?.closePopoutConsole) {
    if (wantOpen) {
      const res = await desktopBridge.openPopoutConsole().catch(() => null);
      setPopoutUiStatus(Boolean(res?.open ?? true));
      toast(res?.onSecondaryDisplay ? 'Control Deck popped out to secondary display' : 'Control Deck popped out');
    } else {
      await desktopBridge.closePopoutConsole().catch(() => {});
      setPopoutUiStatus(false);
      toast('Control Deck re-docked');
    }
    return state.popoutOpen;
  }
  if (wantOpen) {
    const url = new URL(window.location.href);
    url.searchParams.set('popout', 'console');
    _popoutWinRef = window.open(url.toString(), 'sonora-control-deck', 'width=1080,height=740,resizable=yes');
    if (_popoutWinRef) {
      setPopoutUiStatus(true);
      const pollClose = window.setInterval(() => {
        if (!_popoutWinRef || _popoutWinRef.closed) {
          clearInterval(pollClose);
          _popoutWinRef = null;
          setPopoutUiStatus(false);
        }
      }, 500);
      toast('Control Deck popped out');
    } else {
      toast('Pop-out window blocked by browser');
    }
  } else {
    try { _popoutWinRef?.close(); } catch {}
    _popoutWinRef = null;
    setPopoutUiStatus(false);
    toast('Control Deck re-docked');
  }
  return state.popoutOpen;
}

function initPopoutConsoleSync() {
  if (typeof BroadcastChannel !== 'undefined' && !_popoutChannel) {
    try {
      _popoutChannel = new BroadcastChannel(POPOUT_CHANNEL_NAME);
      _popoutChannel.onmessage = (ev) => {
        const d = ev.data;
        if (!d) return;
        if (d.type === 'sonora-console-state') applyRemoteConsoleState(d);
        else if (d.type === 'sonora-console-telemetry') applyRemoteTelemetry(d);
        else if (d.type === 'sonora-popout-ready' && !isPopoutConsole) broadcastConsoleState('hello');
      };
    } catch {}
  }
  window.addEventListener('message', (ev) => {
    if (ev.origin !== window.location.origin) return;
    const d = ev.data;
    if (!d) return;
    if (d.type === 'sonora-console-state') applyRemoteConsoleState(d);
    else if (d.type === 'sonora-console-telemetry') applyRemoteTelemetry(d);
    else if (d.type === 'sonora-popout-ready' && !isPopoutConsole) broadcastConsoleState('hello');
  });
  desktopBridge?.onPopoutMessage?.((d) => {
    if (!d) return;
    if (d.type === 'sonora-console-state') applyRemoteConsoleState(d);
    else if (d.type === 'sonora-console-telemetry') applyRemoteTelemetry(d);
    else if (d.type === 'sonora-popout-ready' && !isPopoutConsole) broadcastConsoleState('hello');
  });
  desktopBridge?.onPopoutStatus?.((st) => setPopoutUiStatus(Boolean(st?.open)));
  if (isPopoutConsole) {
    postPopoutPayload({ source: 'popout', type: 'sonora-popout-ready' });
  }
}

function setRoomSize(val, { silent = true } = {}) {
  state.roomSize = audio.setRoomSize(val);
  state.sfDecayScale = 0.65 + state.roomSize * 0.70;
  store.set(SONORA_STORAGE_KEYS.ROOM_SIZE, state.roomSize);
  store.set(SONORA_STORAGE_KEYS.SF_DECAY_SCALE, state.sfDecayScale);
  const sl = $('sfRoomSlider');
  if (sl) { sl.value = state.roomSize; paintRange(sl); }
  const lbl = $('sfRoomVal');
  if (lbl) lbl.textContent = `${Math.round(state.roomSize * 100)}%`;
  const tcSl = $('tcRoomSize');
  if (tcSl) { tcSl.value = state.roomSize; paintRange(tcSl); setText($('tcRoomSizeVal'), `${Math.round(state.roomSize * 100)}%`); }
  if (state.soundfieldConsoleOpen) syncSoundfieldConsoleUI();
  if (!silent) toast(`Acoustic Room Size: ${Math.round(state.roomSize * 100)}%`);
}

function setLimiterAutoMakeup(on, { silent = false } = {}) {
  state.limiterMakeup = audio.setLimiterAutoMakeup(on);
  store.set(SONORA_STORAGE_KEYS.LIMITER_MAKEUP, state.limiterMakeup);
  $('btnAutoMakeup')?.classList.toggle('active', state.limiterMakeup);
  const chk = $('chkDrawerMakeup');
  if (chk) chk.checked = state.limiterMakeup;
  if (!silent) {
    toast(state.limiterMakeup
      ? 'Limiter Auto-Makeup ON — Ceiling drag audibly drives density & punch'
      : 'Limiter Auto-Makeup OFF — Pure brickwall peak clamp');
  }
}

function setTargetFps(fps, { silent = false } = {}) {
  const n = Number(fps);
  state.targetFps = Number.isFinite(n) ? Math.max(0, Math.min(240, Math.round(n))) : 0;
  store.set(SONORA_STORAGE_KEYS.TARGET_FPS, state.targetFps);

  // Sync audioMotion maxFPS (0 = unthrottled native VSync up to 240Hz+)
  const amMax = state.targetFps >= 240 ? 0 : state.targetFps;
  if (!(state.overrides[state.presetId] && 'maxFPS' in state.overrides[state.presetId])) {
    analyzer.maxFPS = amMax;
  }

  // Propagate FPS budget to Cinema 3D FrameTimeGovernor
  cinemaEngine.setTargetFps?.(state.targetFps);

  // Engage 128-sample (375 Hz quantum) AudioWorklet telemetry for 120-240+ FPS motion
  audio.setHighRateTelemetry(state.targetFps === 0 || state.targetFps >= 120);
  desktopBridge?.setFrameRate?.(state.targetFps > 0 ? state.targetFps : 240);

  document.querySelectorAll('#fpsTargetPills button').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.fps) === state.targetFps);
  });
  updatePerfHudLabels();
  if (!silent) {
    toast(state.targetFps === 0
      ? 'Frame Rate: Auto Native VSync (up to 240Hz+)'
      : `Frame Rate Target: ${state.targetFps} FPS`);
  }
}

function setBallistics(mode, { silent = false } = {}) {
  state.ballistics = audio.setBallistics(mode);
  store.set(SONORA_STORAGE_KEYS.BALLISTICS, state.ballistics);
  cinemaEngine.setBallisticsMode?.(state.ballistics);
  webglEngine.setBallisticsMode?.(state.ballistics);
  const smoothingMap = { fast: 0.34, precision: 0.54, smooth: 0.74, analog: 0.62 };
  if (activePreset.engine === 'am' && !(state.overrides[state.presetId] && 'smoothing' in state.overrides[state.presetId])) {
    analyzer.smoothing = smoothingMap[state.ballistics] ?? 0.54;
  }
  document.querySelectorAll('#ballisticsPills button').forEach((b) => {
    b.classList.toggle('active', b.dataset.bal === state.ballistics);
  });
  if (!silent) {
    const names = {
      fast: 'Fast Transient (21ms Multi-Res Snap)',
      precision: 'Precision Mastering',
      smooth: 'Silky Smooth',
      analog: 'Analog Meter Inertia',
    };
    toast(`Ballistics: ${names[state.ballistics] || state.ballistics}`);
  }
}

function setSpectrumTilt(tiltDb, { silent = false } = {}) {
  state.spectrumTilt = audio.setSpectrumTilt(tiltDb);
  store.set(SONORA_STORAGE_KEYS.SPECTRUM_TILT, state.spectrumTilt);
  document.querySelectorAll('#tiltPills button').forEach((b) => {
    b.classList.toggle('active', Math.abs(Number(b.dataset.tilt) - state.spectrumTilt) < 0.05);
  });
  if (!silent) {
    toast(`Spectral Tilt: ${state.spectrumTilt > 0 ? '+' : ''}${state.spectrumTilt} dB/oct`);
  }
}

function setPeakCallouts(on, { silent = false } = {}) {
  state.peakCallouts = !!on;
  store.set(SONORA_STORAGE_KEYS.PEAK_CALLOUTS, state.peakCallouts);
  canvasEngine.showPeakCallouts = state.peakCallouts;
  const chk = $('chkPeakCallouts');
  if (chk) chk.checked = state.peakCallouts;
  if (!silent) toast(state.peakCallouts ? 'Pro-Q Peak Resonance Callouts: Shown' : 'Pro-Q Peak Callouts: Hidden');
}

function setShowFreqZones(on, { silent = false } = {}) {
  state.showFreqZones = !!on;
  store.set(SONORA_STORAGE_KEYS.SHOW_FREQ_ZONES, state.showFreqZones);
  canvasEngine.showFreqZones = state.showFreqZones;
  const chk = $('chkFreqZones');
  if (chk) chk.checked = state.showFreqZones;
  if (!silent) toast(state.showFreqZones ? 'Musical Frequency Zones (SUB..AIR): Shown' : 'Musical Frequency Zones: Hidden');
}

function setProqMsOverlay(on, { silent = false } = {}) {
  state.proqMsOverlay = !!on;
  store.set(SONORA_STORAGE_KEYS.PROQ_MS, state.proqMsOverlay);
  canvasEngine.proqMsOverlay = state.proqMsOverlay;
  const chk = $('chkProqMs');
  if (chk) chk.checked = state.proqMsOverlay;
  if (!silent) toast(state.proqMsOverlay ? 'Mid/Side Spectrum Overlay: ON (Cyan Mid / Rose Side)' : 'Mid/Side Spectrum Overlay: OFF');
}

function setProqNormalize(on, { silent = false } = {}) {
  state.proqNormalize = !!on;
  store.set(SONORA_STORAGE_KEYS.PROQ_NORM, state.proqNormalize);
  canvasEngine.proqNormalize = state.proqNormalize;
  const chk = $('chkProqNorm');
  if (chk) chk.checked = state.proqNormalize;
  if (!silent) toast(state.proqNormalize ? '0 dB Peak Normalize Scale: ON' : 'Calibrated dBFS Scale');
}

function setEqAutoGain(on, { silent = false } = {}) {
  state.eqAutoGain = audio.setEqAutoGain(on);
  store.set(SONORA_STORAGE_KEYS.EQ_AUTO_GAIN, state.eqAutoGain);
  const chk = $('chkEqAutoGain');
  if (chk) chk.checked = state.eqAutoGain;
  if (!silent) toast(state.eqAutoGain ? 'EQ Auto-Gain ON — Loudness-matched sculpting' : 'EQ Auto-Gain OFF');
}

function setEqAdaptiveQ(on, { silent = false } = {}) {
  state.eqAdaptiveQ = audio.setEqAdaptiveQ(on);
  store.set(SONORA_STORAGE_KEYS.EQ_ADAPTIVE_Q, state.eqAdaptiveQ);
  const chk = $('chkEqAdaptiveQ');
  if (chk) chk.checked = state.eqAdaptiveQ;
  if (!silent) toast(state.eqAdaptiveQ ? 'Adaptive Proportional Q ON (Analog Console Curve)' : 'Constant Q Mode');
}

function setSurfPitch(on, { silent = false } = {}) {
  state.surfPitch = audio.setSurfPitch(on);
  store.set(SONORA_STORAGE_KEYS.SURF_PITCH, state.surfPitch);
  const chk = $('chkSurfPitch');
  if (chk) chk.checked = state.surfPitch;
  if (!silent) toast(state.surfPitch ? 'Surf Pitch ON — Band 3 tracks live musical pitch' : 'Surf Pitch OFF');
}

function setSootheDepth(val, { silent = true } = {}) {
  state.sootheDepth = audio.setSootheDepth(val);
  store.set(SONORA_STORAGE_KEYS.SOOTHE_DEPTH, state.sootheDepth);
  const sl = $('sootheSlider');
  if (sl) { sl.value = state.sootheDepth; paintRange(sl); }
  const lbl = $('sootheVal');
  if (lbl) lbl.textContent = `${Math.round(state.sootheDepth * 100)}%`;
  syncDspSafetyBadge();
  if (!silent) toast(`Dynamic Resonance Suppressor: ${Math.round(state.sootheDepth * 100)}%`);
}

function setRefTarget(mode, { silent = false } = {}) {
  state.refTarget = mode;
  store.set(SONORA_STORAGE_KEYS.REF_TARGET, mode);
  canvasEngine.refTargetMode = mode;
  document.querySelectorAll('#refTargetPills button').forEach((b) => {
    b.classList.toggle('active', b.dataset.ref === mode);
  });
  if (!silent) {
    const names = { off: 'Off', pink: '-3 dB/oct Pink Reference', harman: 'Harman Target Curve', flat: 'Studio Flat' };
    toast(`Target Curve: ${names[mode] || mode}`);
  }
}

function setDeckPanel(on, { silent = false } = {}) {
  state.deckControls = !!on;
  store.set(SONORA_STORAGE_KEYS.DECK_CONTROLS, state.deckControls);
  canvasEngine.sony.setShowControls(state.deckControls);
  $('btnDeckPanel')?.classList.toggle('active', state.deckControls);
  const chk = $('chkDeckPanel');
  if (chk) chk.checked = state.deckControls;
  if (!state.deckControls) DOM.stageCanvas.style.cursor = '';
  if (!silent) {
    toast(state.deckControls
      ? 'Hardware Faceplate Controls: Shown'
      : 'Pure Display Mode (Faceplate Controls Hidden)');
  }
}

function setMonitorMode(mode, { silent = false } = {}) {
  state.monitorMode = audio.setMonitorMode(mode);
  canvasEngine.monitorMode = state.monitorMode;
  store.set(SONORA_STORAGE_KEYS.MONITOR, state.monitorMode);
  document.querySelectorAll('#monitorPills button').forEach((b) => {
    b.classList.toggle('active', b.dataset.mon === state.monitorMode);
  });
  if (!silent) toast(`Monitor Matrix: ${state.monitorMode.toUpperCase()}`);
}

function toggleFreeze() {
  const on = audio.toggleFreeze();
  toast(on ? 'Spectrum Reference Frozen (press X to clear)' : 'Spectrum Reference Cleared');
}

/* ---------------- Dedicated Audio Input & System Capture Hub ---------------- */
async function triggerQuickSystemCapture() {
  if (audio.kind === 'system') {
    openSourceModal();
    return;
  }
  const isElectron = isDesktopApp;
  const opts = isElectron ? {} : { surface: 'browser' };
  state.lastCaptureOpts = opts;
  const ok = await audio.startSystem(opts);
  if (ok) {
    dismissEmptyCue();
  } else {
    openSourceModal();
  }
}

audio.onCaptureIssue = (reason, opts = {}) => {
  const banner = $('captureIssueBanner');
  const titleEl = $('captureIssueTitle');
  const descEl = $('captureIssueDesc');
  if (!banner || !titleEl || !descEl) return;

  if (!reason || reason === 'cancelled') {
    banner.classList.add('hidden');
    return;
  }

  state.lastCaptureOpts = opts || {};
  banner.classList.remove('hidden');

  if (reason === 'no-audio-track') {
    titleEl.textContent = 'No Audio Track Was Shared';
    descEl.textContent = isDesktopApp
      ? 'Select a screen or application with audio enabled, or click "Capture Full System Audio" to use direct WASAPI desktop loopback.'
      : 'In your browser picker, toggle ON "Also share tab audio" (for Browser Tabs) or "Share system audio" (for Entire Screen) before clicking Share.';
  } else if (reason === 'unsupported') {
    titleEl.textContent = 'Browser Stream Capture Unavailable';
    descEl.textContent = 'Use a Chromium browser (Chrome, Edge, Brave) for tab/screen audio capture, or select a Loopback / Audio Interface device below.';
  } else {
    titleEl.textContent = 'System Audio Capture Needs Source Selection';
    descEl.textContent = isDesktopApp
      ? 'Pick a display or open application window below, or use "OS Native Picker…" to route desktop audio.'
      : 'Choose Browser Tab Audio, Entire Screen Audio, or a Loopback / Audio Interface below.';
  }

  if (!DOM.sourceModal.classList.contains('open')) {
    openSourceModal();
  }
};

async function refreshCaptureSources() {
  const isElectron = isDesktopApp;
  $('electronCaptureSec')?.classList.toggle('hidden', !isElectron);
  $('browserCaptureSec')?.classList.toggle('hidden', isElectron);
  if (!isElectron || !desktopBridge?.listCaptureSources) return;

  const grid = $('captureSourceGrid');
  if (!grid) return;
  grid.innerHTML = '<div class="choice-sub" style="padding:6px 2px">Scanning open displays and application windows…</div>';

  const sources = await desktopBridge.listCaptureSources();
  grid.innerHTML = '';
  if (!sources || !sources.length) {
    grid.innerHTML = '<div class="choice-sub" style="padding:6px 2px">No enumerable displays found — use "Capture Full System Audio" or "OS Native Picker…" above.</div>';
    return;
  }

  const frag = document.createDocumentFragment();
  sources.forEach((src) => {
    const isActive = audio.kind === 'system' && (
      audio.captureTargetId === src.id || (!audio.captureTargetId && src.kind === 'screen' && sources[0].id === src.id)
    );
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cap-src-card' + (isActive ? ' active' : '');
    const safeThumb = typeof src.thumbnail === 'string' && src.thumbnail.startsWith('data:image/') ? escHtml(src.thumbnail) : '';
    const safeIcon = typeof src.appIcon === 'string' && src.appIcon.startsWith('data:image/') ? escHtml(src.appIcon) : '';
    btn.innerHTML = `
      <div class="cap-src-thumb">
        ${safeThumb ? `<img src="${safeThumb}" alt="">` : ''}
        <span class="cap-src-kind">${src.kind === 'screen' ? 'DISPLAY · FULL AUDIO' : 'APP WINDOW'}</span>
      </div>
      <div class="cap-src-meta">
        ${safeIcon ? `<img class="cap-src-icon" src="${safeIcon}" alt="">` : ''}
        <span class="cap-src-name">${escHtml(src.name)}</span>
      </div>
    `;
    btn.onclick = async () => {
      const opts = { sourceId: src.id, sourceName: src.name };
      state.lastCaptureOpts = opts;
      const ok = await audio.startSystem(opts);
      if (ok) {
        dismissEmptyCue();
        refreshCaptureSources();
      }
    };
    frag.appendChild(btn);
  });
  grid.appendChild(frag);
}

async function refreshAudioInputDevices(requestPermission = false) {
  const host = $('audioInputList');
  if (!host) return;
  const devices = await audio.listAudioInputs(requestPermission);
  host.innerHTML = '';

  // Always offer Default System Input card first
  const allDevs = devices.length
    ? devices
    : [{ deviceId: '', label: 'Default Audio Input / Microphone', unlocked: false, isLoopback: false }];

  const frag = document.createDocumentFragment();
  allDevs.forEach((dev) => {
    const isActive = audio.kind === 'mic' && (state.selectedMicId === dev.deviceId || (!state.selectedMicId && dev === allDevs[0]));
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'device-card'
      + (dev.isLoopback ? ' loopback' : '')
      + (isActive ? ' active' : '');
    const sub = dev.isLoopback
      ? 'Desktop / Virtual Loopback Feed'
      : (dev.unlocked ? 'Direct 32-bit Unprocessed Input' : 'Click "Scan / Unlock Devices" to reveal hardware names');
    btn.innerHTML = `
      <div style="min-width:0">
        <div class="device-name">${escHtml(dev.label)}</div>
        <div class="device-sub">${escHtml(sub)}</div>
      </div>
      ${dev.isLoopback ? '<span class="loopback-tag">LOOPBACK</span>' : '<span class="mono muted" style="font-size:10.5px">INPUT</span>'}
    `;
    btn.onclick = async () => {
      state.selectedMicId = dev.deviceId;
      const ok = await audio.startMic(dev.deviceId, dev.unlocked ? dev.label : '');
      if (ok) {
        dismissEmptyCue();
        refreshAudioInputDevices(false);
      }
    };
    frag.appendChild(btn);
  });
  host.appendChild(frag);
}

function syncDspSafetyBadge() {
  const badge = $('dspSafetyBadge');
  if (!badge) return;
  const textEl = $('dspSafetyBadgeText');
  const safety = audio.getDspSafetyStatus?.() || {
    status: 'source-direct',
    hasActiveDsp: Boolean(audio.hasActiveDsp?.()),
    visualOnlyMuted: Boolean(audio.visualOnlyMonitorMuted),
  };
  const curNorm = normalizeSoundfieldMode(state.soundfield);
  let stateAttr = 'source-direct';
  let label = 'SOURCE DIRECT (DRY)';
  let title = 'DSP Signal Path Status — Click or press Shift+B for instant Source Direct (Dry) bypass';

  if (safety.status === 'visual-only' || safety.visualOnlyMuted) {
    stateAttr = 'visual-only';
    label = 'VISUAL-ONLY (SPEAKER MONITOR MUTED)';
    title = audio.safeMonitorBlockedReason || 'Visual-Only Analyzer Mode: Speaker monitor muted to prevent double-monitoring / feedback';
  } else if (state.masterBypass || !safety.hasActiveDsp) {
    stateAttr = 'source-direct';
    label = 'SOURCE DIRECT (DRY)';
    title = state.masterBypass
      ? 'Master A/B Dry bypass engaged — Click or press Shift+B to reset all DSP to Source Direct'
      : 'Linear unity path — Click or press Shift+B for instant Source Direct (Dry) bypass';
  } else if (curNorm !== 'off') {
    const meta = curNorm === 'custom'
      ? { shortLabel: 'CUSTOM IR' }
      : (SOUNDFIELD_PRESETS.find((m) => normalizeSoundfieldMode(m.id) === curNorm) || SOUNDFIELD_PRESETS[0]);
    const roomLbl = (meta?.shortLabel || curNorm).toUpperCase();
    const wetDb = Math.round(20 * Math.log10(Math.max(1e-3, Number(state.soundfieldMix) || 0)));
    stateAttr = 'dsp-active';
    label = `DSP ACTIVE: ${roomLbl} (${wetDb} dB Wet)`;
    title = `Soundfield ${roomLbl} active (${Math.round((Number(state.soundfieldMix) || 0) * 100)}% / ${wetDb} dB wet) — Click or press Shift+B for Source Direct bypass`;
  } else {
    stateAttr = 'dsp-active';
    label = 'DSP ACTIVE: MASTERING EQ';
    title = 'Mastering EQ / DSP processing active — Click or press Shift+B for instant Source Direct (Dry) bypass';
  }

  badge.dataset.safetyState = stateAttr;
  badge.title = title;
  badge.setAttribute('aria-label', label);
  if (textEl) textEl.textContent = label;
  else badge.textContent = label;
}

function triggerPanicSourceDirectBypass({ silent = false } = {}) {
  state.masterBypass = false;
  audio.setMasterBypass(false);
  $('btnMasterAB')?.classList.remove('active');
  $('btnTcBypass')?.classList.remove('active');

  setSoundfield('bypass', { silent: true });
  setSoundfieldMix(0.16, { silent: true });

  EQ_BANDS.forEach((b, i) => {
    state.eqGains[i] = 0;
    audio.setEqGain(i, 0);
    const sl = document.querySelector(`#eqBank input[data-eq="${i}"]`);
    if (sl) { sl.value = 0; paintRange(sl); }
    const lbl = $(`eqDb${i}`);
    if (lbl) lbl.textContent = '0.0';
  });
  store.set(SONORA_STORAGE_KEYS.EQ_GAINS, state.eqGains);
  state.eqPreset = 'flat';
  store.set(SONORA_STORAGE_KEYS.EQ_PRESET, 'flat');
  syncEqPresetPills();

  setGraphicEq10(new Array(10).fill(0));
  setParametricEq4(PARAMETRIC_DEFAULT_BANDS.map((b) => ({ ...b })));
  setDBFB(false, { silent: true });
  setDSEE(false, { silent: true });
  setDynamicEqEnabled(false, { silent: true });
  setSootheDepth(0, { silent: true });
  setTapeDrive(0, { silent: true });
  setDelayMix(0, { silent: true });
  setCrossfeedMode('off', { silent: true });
  setStereoWidth(1.0, { silent: true });
  setCalibrationBypass(true, { silent: true });
  setRoomEqBypass(true, { silent: true });
  state.activeStudioSceneSlot = -1;

  renderStudioScenesBar?.();
  if (state.tuningOpen) syncTuningConsoleUI();
  syncSoundfieldConsoleUI();
  syncDeckDspState();
  pushDesktopDspState();
  updateInlineDspStatusPill();
  broadcastConsoleState?.('panic-bypass');
  if (!silent) {
    toast('SOURCE DIRECT (DRY) — All Soundfield & EQ processing bypassed');
  }
}

function updateInlineDspStatusPill() {
  syncDspSafetyBadge();
  const pill = $('inlineDspStatusPill');
  if (!pill) return;
  pill.classList.remove('active', 'blocked');
  if (audio.visualOnlyMonitorMuted) {
    pill.classList.add('blocked');
    pill.textContent = 'VISUAL-ONLY (MONITOR MUTED)';
    pill.title = audio.safeMonitorBlockedReason || 'Speaker monitor muted to prevent double-monitoring / feedback';
  } else if (audio.safeMonitorBlockedReason) {
    pill.classList.add('blocked');
    pill.textContent = 'Muted: Feedback Guard';
    pill.title = audio.safeMonitorBlockedReason;
  } else if (state.masterBypass) {
    pill.textContent = 'Direct / Bypass';
    pill.title = 'Master A/B Dry bypass is engaged';
  } else if (audio.hasActiveDsp()) {
    pill.classList.add('active');
    const srKhz = Math.round((audio.ctx?.sampleRate || 48000) / 1000);
    pill.textContent = `Inline DSP Active · ${srKhz}kHz`;
    pill.title = `Soundfield: ${state.soundfield} · Tap: ${state.analyserTapPos}`;
  } else {
    pill.textContent = 'Direct / Bypass';
    pill.title = 'Linear unity path (enable EQ, Soundfield, DBFB, or DSEE to activate DSP)';
  }
}

async function refreshDspBridgeUI() {
  const sel = $('dspPhysicalOutputSelect');
  const srcOutSel = $('sourceOutputSelect');
  const tapSel = $('selAnalyserTap');
  const btn = $('btnToggleDspBridge');
  const installBtn = $('btnInstallDspDriver');
  const txt = $('dspBridgeStatusText');
  updateInlineDspStatusPill();
  if (tapSel) tapSel.value = state.analyserTapPos || 'post';

  const outputs = await audio.listAudioOutputs();
  const physical = outputs.filter((d) =>
    d.deviceId !== 'default'
    && d.deviceId !== 'communications'
    && !isVirtualCableOutputDevice(d.label)
  );
  if (srcOutSel) {
    const prevSrc = srcOutSel.value || state.outputSinkId || '';
    srcOutSel.innerHTML = '<option value="">System Default Speaker</option>';
    physical.forEach((d) => {
      const opt = document.createElement('option');
      opt.value = d.deviceId;
      opt.textContent = d.label;
      srcOutSel.appendChild(opt);
    });
    if (prevSrc && physical.some((d) => d.deviceId === prevSrc)) srcOutSel.value = prevSrc;
  }
  if (!sel || !btn || !txt) return;

  const prevVal = sel.value || state.dspPhysicalSinkId || '';
  sel.innerHTML = '<option value="">Auto Physical Speakers / Headphones</option>';
  physical.forEach((d) => {
    const opt = document.createElement('option');
    opt.value = d.deviceId;
    opt.textContent = d.label;
    sel.appendChild(opt);
  });
  if (prevVal && physical.some((d) => d.deviceId === prevVal)) sel.value = prevVal;

  const isElectronWin = !!(isDesktopApp && desktopBridge?.platform === 'win32');
  if (!isElectronWin) {
    if (installBtn) installBtn.style.display = 'none';
    btn.textContent = audio.dspBridgeActive ? 'Stop Bridge & Restore Output' : 'Enable Live Chrome DSP Bridge';
    txt.textContent = 'Windows Desktop feature: auto-downloads the signed virtual audio driver via Install-Audio-Driver.cmd (or 1-click in the Windows desktop app) and routes Chrome & Windows playback silently through Sonora EQ to your speakers. (In browser preview, use "Browser Tab Audio" with "Live DSP on Tab Audio" ON above.)';
    return;
  }

  const st = await desktopBridge?.getDspBridgeStatus?.().catch(() => null);
  const active = !!(audio.dspBridgeActive || st?.bridgeActive);
  const driverReady = !!(st?.driverInstalled || active);
  if (installBtn) installBtn.style.display = driverReady ? 'none' : '';
  btn.textContent = active ? 'Stop Bridge & Restore Output' : 'Enable Live Chrome DSP Bridge';
  if (active) {
    txt.textContent = `ACTIVE — Chrome/Windows playback is routed via "${st?.virtualRenderName || 'Sonora DSP Bridge'}" → Sonora Live DSP → your selected physical speakers.`;
  } else if (st?.driverInstalled) {
    txt.textContent = `Ready ("${st.virtualRenderName}" detected). Select your physical speakers/headphones and click Enable to process live Chrome audio with minimal latency.`;
  } else {
    txt.textContent = 'Virtual audio driver not yet installed. Click "Install Virtual Audio Driver" to automatically download, verify, and install the signed driver (or place a WHQL-signed SonoraVirtualAudio.sys beside the bundled INF).';
  }
}

function openSourceModal() {
  closeGallery();
  closeDrawer();
  closeCmdPalette();
  closeHelp();
  DOM.sourceModal.classList.add('open');
  refreshCaptureSources();
  refreshAudioInputDevices(false);
  refreshDspBridgeUI();
  refreshSourcesUI();
  wake();
}

function closeSourceModal() {
  DOM.sourceModal.classList.remove('open');
  if (DOM.sourceModal.contains(document.activeElement)) document.activeElement.blur();
  wake();
}

/* ---------------- Visuals Studio Atlas (Two-Pane Realm Navigator & Preset Browser) ---------------- */
let lastFilteredGalleryItems = [];

function setAtlasSidebarOpen(open) {
  const isOpen = Boolean(open);
  const shell = document.querySelector('#gallery .atlas-shell');
  const sb = $('atlasSidebar');
  const bd = $('atlasSidebarBackdrop');
  const btn = $('btnToggleAtlasNav');
  if (shell) shell.classList.toggle('nav-open', isOpen);
  if (sb) sb.classList.toggle('mobile-open', isOpen);
  if (bd) bd.classList.toggle('open', isOpen);
  if (btn) btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
}

let directoryModesCtrl = null;
function getDirectoryModesController() {
  if (!directoryModesCtrl) {
    directoryModesCtrl = createDirectoryModesController({
      hostEl: $('atlasModesStage'),
      getAllPresets: () => allPresets(),
      getActivePresetId: () => state.presetId,
      getFavorites: () => state.favorites,
      isLightTheme: () => isLightTheme(),
      getShowArchive: () => false,
      setShowArchive: () => {},
      getDirectoryMode: () => state.directoryMode,
      setDirectoryMode: (modeId) => setDirectoryMode(modeId),
      onPickPreset: (preset, evt, opts) => handlePresetPick(preset, evt, opts),
      onToggleFavorite: (presetId) => toggleFavorite(presetId),
      onClose: () => closeGallery(),
      onShuffle: () => {
        const pool = getPlaybackPool(allPresets(), {
          includeArchive: false,
          currentPreset: activePreset,
        });
        if (!pool.length) return;
        let pick = pool[Math.floor(Math.random() * pool.length)];
        if (pool.length > 1 && pick.id === state.presetId) {
          pick = pool[(pool.indexOf(pick) + 1) % pool.length];
        }
        applyPreset(pick.id);
        closeGallery();
      },
      enqueueThumbnail: (canvas, preset, light) => enqueuePresetThumbnail(canvas, preset, light),
      prioritizeThumbnails: (root) => prioritizeVisibleThumbnails(root),
      resetThumbnails: () => resetGalleryThumbnails(),
    });
  }
  return directoryModesCtrl;
}

function syncDirectoryModeSelectors() {
  document.querySelectorAll('.dir-mode-card').forEach((card) => {
    const active = card.dataset.dirMode === state.directoryMode;
    card.classList.toggle('active', active);
    card.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  const quickSel = $('atlasQuickModeSelect');
  if (quickSel) {
    if (!quickSel.options.length) {
      quickSel.innerHTML = DIRECTORY_MODES.map((m) => (
        `<option value="${m.id}">${escHtml(m.shortName)}</option>`
      )).join('');
    }
    quickSel.value = state.directoryMode;
  }
}

function syncGalleryModeVisibility() {
  const isClassic = state.directoryMode === 'atlas';
  const shell = document.querySelector('#gallery .atlas-shell');
  const stage = $('atlasModesStage');
  if (shell) shell.classList.toggle('hidden', !isClassic);
  if (stage) stage.classList.toggle('hidden', isClassic);
}

function setDirectoryMode(modeId, { openGalleryNow = false, silent = false } = {}) {
  const next = normalizeDirectoryMode(modeId);
  state.directoryMode = next;
  store.set(SONORA_STORAGE_KEYS.DIRECTORY_MODE, next);
  syncDirectoryModeSelectors();
  syncGalleryModeVisibility();

  const meta = DIRECTORY_MODES.find((m) => m.id === next);
  const galleryWasOpen = Boolean($('gallery')?.classList.contains('open'));
  if (openGalleryNow) {
    openGallery();
  } else if (galleryWasOpen) {
    if (next === 'atlas') {
      renderAtlasSidebar();
      renderGalleryGrid();
    } else {
      getDirectoryModesController().render();
    }
  }
  if (!silent && !galleryWasOpen && meta) {
    toast(`Directory style: ${meta.name}`);
  }
}

function createDirectoryModeSettingsSection() {
  const sec = document.createElement('div');
  sec.className = 'section dir-mode-settings-section';
  const activeCount = allPresets().length;
  sec.innerHTML = `
    <div class="dir-mode-section-head">
      <div>
        <div class="section-title" style="margin-bottom:2px">Directory Browser Style</div>
        <div class="choice-sub">Choose how ${activeCount} studio visuals, decks &amp; 3D worlds are organized</div>
      </div>
      <button type="button" class="ghost-btn sm dir-mode-open-btn" data-open-dir-preview>Open Directory</button>
    </div>
    <div class="shell-cards dir-mode-list" role="radiogroup" aria-label="Directory browser style">
      ${DIRECTORY_MODES.map((m) => `
        <button type="button"
          class="choice-card dir-mode-card ${m.id === state.directoryMode ? 'active' : ''}"
          data-dir-mode="${m.id}"
          aria-pressed="${m.id === state.directoryMode ? 'true' : 'false'}">
          <div>
            <div class="choice-title">${escHtml(m.name)}</div>
            <div class="choice-sub">${escHtml(m.desc)}</div>
          </div>
        </button>
      `).join('')}
    </div>
  `;
  sec.querySelectorAll('.dir-mode-card').forEach((btn) => {
    btn.onclick = () => setDirectoryMode(btn.dataset.dirMode);
  });
  sec.querySelector('[data-open-dir-preview]')?.addEventListener('click', () => {
    openGallery();
  });
  return sec;
}

function selectAtlasCategory(cat, { clearSearch = false } = {}) {
  state.category = cat;
  if (clearSearch && state.search) {
    state.search = '';
    const inp = $('presetSearch');
    if (inp) inp.value = '';
  }
  setAtlasSidebarOpen(false);
  sync3DStatusUI();
  renderAtlasSidebar();
  renderGalleryGrid();
  const grid = $('galleryGrid');
  if (grid) grid.scrollTop = 0;
}

function syncAtlasNowPlaying() {
  const p = presetById(state.presetId);
  if (!p) return;
  const sw = $('atlasNowSwatch');
  if (sw) {
    const c = p.accent || '#38bdf8';
    sw.style.background = c;
    sw.style.boxShadow = `0 0 8px ${c}`;
  }
  setText($('atlasNowName'), p.name);
  const suiteBtn = $('atlasNowSuiteBtn');
  if (suiteBtn) {
    suiteBtn.textContent = p.category;
    suiteBtn.dataset.suite = p.category;
  }
  const favNow = $('btnAtlasFavNow');
  if (favNow) {
    const isFav = state.favorites.includes(p.id);
    favNow.textContent = isFav ? '★' : '☆';
    favNow.classList.toggle('active', isFav);
  }
}

function renderAtlasSidebar() {
  const quickEl = $('atlasQuickNav');
  const treeEl = $('atlasRealmTree');
  if (!quickEl || !treeEl) return;

  const all = allPresets();
  const visiblePool = all;
  const counts = computeSuiteCounts(visiblePool, state.favorites, state.recents, { includeArchive: false });
  setText($('atlasTotalCount'), String(visiblePool.length));

  const visibleSuiteIds = new Set(visiblePool.map((p) => p.category));
  const quickViews = [
    { id: 'Directory', label: 'Suite Directory', count: `${visibleSuiteIds.size} suites` },
    { id: 'All', label: 'All Studio & Decks', count: String(counts.All) },
    { id: 'Favorites', label: 'Favorites', count: String(counts.Favorites) },
    { id: 'Recent', label: 'Recently Used', count: String(counts.Recent) },
  ];

  quickEl.innerHTML = '';
  quickViews.forEach((item) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'atlas-nav-btn' + (state.category === item.id ? ' active' : '');
    b.dataset.cat = item.id;
    b.innerHTML = `<span class="atlas-nav-label">${escHtml(item.label)}</span><span class="atlas-nav-count mono">${escHtml(item.count)}</span>`;
    b.onclick = () => selectAtlasCategory(item.id, { clearSearch: item.id === 'Directory' });
    quickEl.appendChild(b);
  });

  const sf = (state.suiteFilter || '').trim().toLowerCase();
  treeEl.innerHTML = '';

  ATLAS_TIER_GROUPS.forEach((tierGroup) => {

    const tierPresets = visiblePool.filter((p) => p.tier === tierGroup.id);
    if (!tierPresets.length) return;

    const suiteMap = new Map();
    for (const p of tierPresets) {
      if (!suiteMap.has(p.category)) {
        const meta = getSuiteMeta(p.category);
        suiteMap.set(p.category, {
          id: p.category,
          desc: meta.desc || '',
          accent: meta.accent || tierGroup.accent,
          count: 0,
        });
      }
      suiteMap.get(p.category).count++;
    }

    const matchingSuites = Array.from(suiteMap.values()).filter((s) => {
      if (!sf) return true;
      return s.id.toLowerCase().includes(sf)
        || s.desc.toLowerCase().includes(sf)
        || tierGroup.label.toLowerCase().includes(sf);
    });
    if (!matchingSuites.length) return;

    const group = document.createElement('div');
    const isCollapsed = !sf && Boolean(state.collapsedRealms[tierGroup.id]);
    group.className = 'atlas-realm-group' + (isCollapsed ? ' collapsed' : '');

    const hdr = document.createElement('button');
    hdr.type = 'button';
    hdr.className = 'atlas-realm-head atlas-tier-head';
    hdr.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
    const tierTotal = matchingSuites.reduce((sum, s) => sum + s.count, 0);
    hdr.innerHTML = `
      <span class="atlas-realm-head-left">
        <span class="atlas-realm-chev" aria-hidden="true">▾</span>
        <span class="atlas-nav-label">${escHtml(tierGroup.label)}</span>
      </span>
      <span class="atlas-nav-count mono">${tierTotal}</span>
    `;
    hdr.onclick = () => {
      state.collapsedRealms[tierGroup.id] = !state.collapsedRealms[tierGroup.id];
      renderAtlasSidebar();
    };
    group.appendChild(hdr);

    const list = document.createElement('div');
    list.className = 'atlas-realm-list';
    matchingSuites.forEach((suite) => {
      const sb = document.createElement('button');
      sb.type = 'button';
      sb.className = 'atlas-nav-btn' + (state.category === suite.id ? ' active' : '');
      sb.dataset.cat = suite.id;
      sb.style.setProperty('--nav-accent', suite.accent || tierGroup.accent || '#38bdf8');
      sb.innerHTML = `
        <span class="atlas-nav-label">${escHtml(suite.id)}</span>
        <span class="atlas-nav-count mono">${suite.count}</span>
      `;
      sb.onclick = () => selectAtlasCategory(suite.id, { clearSearch: true });
      list.appendChild(sb);
    });
    group.appendChild(list);

    treeEl.appendChild(group);
  });

  if (!treeEl.children.length) {
    treeEl.innerHTML = '<div class="atlas-sidebar-empty">No matching suites</div>';
  }
}

function handlePresetPick(picked, evt, opts = {}) {
  applyPreset(picked.id);
  if (!(evt && evt.shiftKey)) {
    closeGallery();
  }
}

function createPresetCard(p, onPick) {
  const isFav = state.favorites.includes(p.id);
  const badgeLbl = p.engineBadge || (p.engine === 'cinema3d' ? '3D HDR' : p.engine === 'webgl' ? 'GLSL 5K' : 'CLASSIC 2D');
  const tierCls = `tier-${p.tier || 'archive'}`;
  const card = document.createElement('div');
  card.className = 'preset-card' + (p.id === state.presetId ? ' active' : '');
  card.setAttribute('role', 'button');
  card.tabIndex = 0;
  card.setAttribute('aria-label', `${p.name} — ${p.category}`);
  card.dataset.id = p.id;
  card.dataset.tier = p.tier || 'archive';
  card.style.setProperty('--card-accent', p.accent || '#38bdf8');
  card.innerHTML = `
    <div class="card-thumb-wrap">
      <canvas width="448" height="252"></canvas>
      <span class="tier-corner-tag ${escHtml(tierCls)}">${escHtml(badgeLbl)}</span>
      <button type="button" class="card-fav ${isFav ? 'fav' : ''}" title="Favorite visual" aria-label="Favorite ${escHtml(p.name)}">${isFav ? '★' : '☆'}</button>
    </div>
    <div class="card-meta">
      <div class="card-head-row">
        <div class="card-name">${escHtml(p.name)}</div>
        <span class="card-cat mono">${escHtml(p.category)}</span>
      </div>
      <div class="card-tag">${escHtml(p.tag)}</div>
    </div>
  `;

  enqueuePresetThumbnail(card.querySelector('canvas'), p, isLightTheme());

  card.querySelector('.card-fav').onclick = (e) => {
    e.stopPropagation();
    toggleFavorite(p.id);
    if ($('gallery').classList.contains('open')) {
      renderAtlasSidebar();
      renderGalleryGrid();
    }
  };

  card.onclick = (e) => onPick(p, e, { allowArchived: p.tier === 'archive' });
  card.onkeydown = (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('button')) {
      e.preventDefault();
      onPick(p, e, { allowArchived: p.tier === 'archive' });
    }
  };
  return card;
}

function createPresetRow(p, onPick) {
  const isFav = state.favorites.includes(p.id);
  const badgeLbl = p.engineBadge || (p.engine === 'cinema3d' ? '3D HDR' : p.engine === 'webgl' ? 'GLSL 5K' : 'CLASSIC 2D');
  const row = document.createElement('div');
  row.className = 'preset-row' + (p.id === state.presetId ? ' active' : '');
  row.setAttribute('role', 'button');
  row.tabIndex = 0;
  row.setAttribute('aria-label', `${p.name} — ${p.category}`);
  row.dataset.id = p.id;
  row.dataset.tier = p.tier || 'archive';
  row.style.setProperty('--card-accent', p.accent || '#38bdf8');
  row.innerHTML = `
    <div class="preset-row-thumb"><canvas width="224" height="126"></canvas></div>
    <div class="preset-row-main">
      <div class="preset-row-name">${escHtml(p.name)}</div>
      <div class="preset-row-tag">${escHtml(p.tag)}</div>
    </div>
    <span class="preset-row-suite">${escHtml(p.category)}</span>
    <span class="preset-row-eng mono">${escHtml(badgeLbl)}</span>
    <button type="button" class="preset-row-fav ${isFav ? 'fav' : ''}" title="Favorite visual" aria-label="Favorite ${escHtml(p.name)}">${isFav ? '★' : '☆'}</button>
  `;

  enqueuePresetThumbnail(row.querySelector('canvas'), p, isLightTheme());

  row.querySelector('.preset-row-fav').onclick = (e) => {
    e.stopPropagation();
    toggleFavorite(p.id);
    if ($('gallery').classList.contains('open')) {
      renderAtlasSidebar();
      renderGalleryGrid();
    }
  };

  row.onclick = (e) => onPick(p, e, { allowArchived: p.tier === 'archive' });
  row.onkeydown = (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('button')) {
      e.preventDefault();
      onPick(p, e, { allowArchived: p.tier === 'archive' });
    }
  };
  return row;
}

function renderDirectoryView(grid, visiblePool) {
  grid.classList.add('view-directory');
  grid.classList.remove('view-list');

  const activePresetObj = presetById(state.presetId);
  const frag = document.createDocumentFragment();

  ATLAS_TIER_GROUPS.forEach((tierGroup) => {
    const tierPresets = visiblePool.filter((p) => p.tier === tierGroup.id);
    if (!tierPresets.length) return;

    const suiteMap = new Map();
    for (const p of tierPresets) {
      if (!suiteMap.has(p.category)) {
        const meta = getSuiteMeta(p.category);
        suiteMap.set(p.category, {
          id: p.category,
          desc: meta.desc || tierGroup.desc,
          accent: meta.accent || tierGroup.accent,
          items: [],
        });
      }
      suiteMap.get(p.category).items.push(p);
    }
    const suites = Array.from(suiteMap.values());

    const section = document.createElement('section');
    section.className = 'atlas-dir-realm';

    const header = document.createElement('div');
    header.className = 'atlas-dir-realm-head';
    header.innerHTML = `
      <h3>${escHtml(tierGroup.label)}</h3>
      <span class="atlas-dir-realm-count mono">${suites.length} ${suites.length === 1 ? 'suite' : 'suites'} · ${tierPresets.length} visuals</span>
    `;
    section.appendChild(header);

    const cardsWrap = document.createElement('div');
    cardsWrap.className = 'atlas-dir-cards';

    suites.forEach((suite) => {
      const isActiveSuite = activePresetObj && activePresetObj.category === suite.id;
      const sampleNames = suite.items.slice(0, 3).map((p) => p.name);

      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'atlas-suite-card' + (isActiveSuite ? ' has-active' : '');
      card.dataset.cat = suite.id;
      card.style.setProperty('--suite-accent', suite.accent || tierGroup.accent || '#38bdf8');
      card.innerHTML = `
        <div class="atlas-suite-card-head">
          <span class="atlas-suite-card-title">${escHtml(suite.id)}</span>
          <span class="atlas-suite-card-count mono">${suite.items.length}</span>
        </div>
        <p class="atlas-suite-card-desc">${escHtml(suite.desc)}</p>
        ${sampleNames.length ? `<div class="atlas-suite-card-samples">${escHtml(sampleNames.join(' · '))}</div>` : ''}
      `;
      card.onclick = () => selectAtlasCategory(suite.id, { clearSearch: true });
      cardsWrap.appendChild(card);
    });

    section.appendChild(cardsWrap);
    frag.appendChild(section);
  });

  grid.appendChild(frag);
}

function renderGalleryGrid() {
  const grid = $('galleryGrid');
  if (!grid) return;
  resetGalleryThumbnails();
  grid.innerHTML = '';

  const all = allPresets();
  const visiblePool = all;
  const q = state.search.trim();
  const showDirectory = state.category === 'Directory' && !q && state.tierFilter === 'all' && state.engineFilter === 'all';

  $('btnClearPresetSearch')?.classList.toggle('hidden', !q);

  const titleEl = $('atlasViewTitle');
  const descEl = $('atlasViewDesc');
  const badgeEl = $('galleryCountBadge');

  if (showDirectory) {
    lastFilteredGalleryItems = visiblePool;
    const suiteCount = new Set(visiblePool.map((p) => p.category)).size;
    setText(titleEl, 'Suite Directory');
    setText(descEl, '18 Cinema 3D HDR flagships, 9 precision 5K shaders, and 21 reference hardware decks.');
    setText(badgeEl, `${visiblePool.length} visuals · ${suiteCount} suites`);
    renderDirectoryView(grid, visiblePool);
    return;
  }

  grid.classList.remove('view-directory');
  const isList = state.galleryView === 'list';
  grid.classList.toggle('view-list', isList);

  const items = filterAndSortPresets(all, {
    category: state.category,
    engineFilter: state.tierFilter === 'all' ? state.engineFilter : 'all',
    tierFilter: state.tierFilter,
    includeArchive: false,
    search: q,
    sort: state.gallerySort,
    favorites: state.favorites,
    recents: state.recents,
  });

  lastFilteredGalleryItems = items;

  if (q) {
    const scopeLabel = state.category === 'Directory' || state.category === 'All'
      ? 'Studio & Hardware Catalog'
      : state.category;
    setText(titleEl, `Search: "${q}"`);
    setText(descEl, `Filtering across ${scopeLabel}. Press Shift+Click on any item to audition without closing.`);
  } else if (state.category === 'All') {
    setText(titleEl, 'Studio & Hardware Decks');
    setText(descEl, '18 Cinema 3D HDR flagships, 9 precision 5K shaders, and 21 reference hardware decks.');
  } else if (state.category === 'Favorites') {
    setText(titleEl, 'Favorites');
    setText(descEl, 'Your starred visualizers and instruments saved across sessions.');
  } else if (state.category === 'Recent') {
    setText(titleEl, 'Recently Used');
    setText(descEl, 'Most recently launched visualizers in reverse chronological order.');
  } else {
    const meta = getSuiteMeta(state.category);
    setText(titleEl, state.category);
    setText(descEl, meta.desc);
  }
  setText(badgeEl, `${items.length} ${items.length === 1 ? 'visual' : 'visuals'}`);

  if (!items.length) {
    const emptyMsg = state.category === 'Favorites' && !q
      ? 'No favorite visuals yet. Click the ☆ star on any visual to pin it here.'
      : state.category === 'Recent' && !q
        ? 'No recently used visuals yet. Launch any visualizer to populate your history.'
        : 'No matching visuals or instruments.';
    grid.innerHTML = `<div class="atlas-empty-state"><p>${escHtml(emptyMsg)}</p>${q ? '<button type="button" class="ghost-btn sm" id="btnResetAtlasFilter">Clear Search</button>' : ''}</div>`;
    const rst = $('btnResetAtlasFilter');
    if (rst) {
      rst.onclick = () => {
        state.search = '';
        const inp = $('presetSearch');
        if (inp) inp.value = '';
        renderGalleryGrid();
      };
    }
    return;
  }

  const frag = document.createDocumentFragment();
  items.forEach((p) => {
    frag.appendChild(isList ? createPresetRow(p, handlePresetPick) : createPresetCard(p, handlePresetPick));
  });
  grid.appendChild(frag);
  requestAnimationFrame(() => prioritizeVisibleThumbnails(grid));
}

function syncFavButton() {
  const btn = $('btnFavActive');
  if (btn) {
    const isFav = state.favorites.includes(state.presetId);
    btn.textContent = isFav ? '★' : '☆';
    btn.classList.toggle('fav', isFav);
  }
  syncAtlasNowPlaying();
}

function toggleFavorite(id) {
  const i = state.favorites.indexOf(id);
  if (i >= 0) state.favorites.splice(i, 1);
  else state.favorites.push(id);
  store.set(SONORA_STORAGE_KEYS.FAVORITES, state.favorites);
  if (id === state.presetId) syncFavButton();
}

function updateGallerySelection() {
  document.querySelectorAll('.preset-card, .preset-row').forEach((card) => {
    card.classList.toggle('active', card.dataset.id === state.presetId);
  });
}

/* ---------------- Streamlined 3-Tab Settings Drawer ---------------- */
const MODES = [
  ['0', 'Discrete'], ['1', '1/24 Octave'], ['2', '1/12 Octave'], ['3', '1/8 Octave'],
  ['4', '1/6 Octave'], ['5', '1/4 Octave'], ['6', '1/3 Octave'], ['7', 'Half Octave'],
  ['8', 'Octave'], ['10', 'Continuous Graph'],
];
const GRADIENT_LIST = [
  ...Object.keys(GRADIENTS),
  'classic', 'prism', 'steelblue', 'orangered',
];
const LAYOUTS = [
  ['single', 'Single'], ['dual-combined', 'Dual Combined'],
  ['dual-horizontal', 'Dual Horizontal'], ['dual-vertical', 'Dual Vertical'],
];
const SCALES = [
  ['log', 'Logarithmic'], ['linear', 'Linear'], ['bark', 'Bark'], ['mel', 'Mel'],
];

const VISUAL_SCHEMA = [
  {
    title: 'Spectrum Geometry',
    items: [
      { key: 'mode', label: 'Band Resolution', type: 'select', numeric: true, options: MODES },
      { key: 'gradient', label: 'Optical Palette', type: 'select', options: GRADIENT_LIST.map((g) => [g, g[0].toUpperCase() + g.slice(1)]) },
      { key: 'channelLayout', label: 'Stereo Layout', type: 'select', options: LAYOUTS },
      { key: 'frequencyScale', label: 'Frequency Scale', type: 'select', options: SCALES },
      { key: 'mirror', label: 'Mirror Axis', type: 'select', numeric: true, options: [['-1', 'Left'], ['0', 'Off'], ['1', 'Right']] },
      { key: 'radial', label: 'Radial Geometry', type: 'toggle' },
      { key: 'reflexRatio', label: 'Floor Reflection', type: 'range', min: 0, max: 0.5, step: 0.01, format: (v) => `${Math.round(v * 100)}%` },
      { key: 'barSpace', label: 'Bar Spacing', type: 'range', min: 0, max: 0.85, step: 0.01, format: (v) => `${Math.round(v * 100)}%` },
    ],
  },
  {
    title: 'Material & Detail',
    items: [
      { key: 'ledBars', label: 'Segmented LEDs', type: 'toggle' },
      { key: 'lumiBars', label: 'Luminance Columns', type: 'toggle' },
      { key: 'outlineBars', label: 'Architectural Outline', type: 'toggle' },
      { key: 'roundBars', label: 'Rounded Caps', type: 'toggle' },
      { key: 'alphaBars', label: 'Opacity Falloff', type: 'toggle' },
      { key: 'showPeaks', label: 'Peak Holds', type: 'toggle' },
      { key: 'showScaleX', label: 'Frequency Axis', type: 'toggle' },
      { key: 'noteLabels', label: 'Musical Note Axis', type: 'toggle' },
    ],
  },
  {
    title: 'Ballistics & Analysis',
    items: [
      { key: 'smoothing', label: 'Smoothing', type: 'range', min: 0, max: 0.95, step: 0.01, format: (v) => v.toFixed(2) },
      { key: 'fftSize', label: 'FFT Window', type: 'select', numeric: true, options: ['1024', '2048', '4096', '8192', '16384', '32768'].map((v) => [v, v]) },
      { key: 'minDecibels', label: 'Noise Floor', type: 'range', min: -100, max: -45, step: 1, format: (v) => `${v} dB` },
      { key: 'maxDecibels', label: 'Ceiling', type: 'range', min: -40, max: 0, step: 1, format: (v) => `${v} dB` },
      { key: 'maxFPS', label: 'Preset Frame Cap', type: 'select', numeric: true, options: [['0', 'Native VSync'], ['30', '30 fps'], ['60', '60 fps'], ['120', '120 fps'], ['144', '144 fps'], ['240', '240 fps']] },
    ],
  },
];

const visualControls = [];

function paintRange(input) {
  if (!input) return;
  const min = Number(input.min), max = Number(input.max), val = Number(input.value);
  const pct = max === min ? 0 : ((val - min) / (max - min)) * 100;
  input.style.setProperty('--p', `${pct}%`);
}

function buildVisualTab() {
  const host = $('tabVisual');
  if (!host) return;
  host.innerHTML = '';
  visualControls.length = 0;
  const isElectron = isDesktopApp;

  // Directory Browser Style Selector — choose between all 5 curated concepts + Classic Atlas
  host.appendChild(createDirectoryModeSettingsSection());

  // Global Motion & Precision Engine Card — applies across ALL 526 2D, Hardware Deck & 3D visuals
  const motionSec = document.createElement('div');
  motionSec.id = 'motionEngineControls';
  motionSec.className = 'section';
  motionSec.innerHTML = `
    <div class="section-title">Motion, Render Profile &amp; Precision Engine</div>
    <div class="ctrl-row" style="margin-bottom:8px">
      <div>
        <label for="selRenderProfile">Render Profile</label>
        <div class="choice-sub">Default unleashed fidelity on hardware GPUs</div>
      </div>
      <select id="selRenderProfile" class="render-profile-select" aria-label="Render Profile">
        <option value="reference-unleashed">Reference Unleashed · Native 5K · 4× MSAA · Ultra CFD</option>
        <option value="ci-software">CI Software</option>
      </select>
    </div>
    <div class="ctrl-row" style="margin-bottom:10px">
      <div>
        <label>Adaptive Governor</label>
        <div class="choice-sub">Opt-in dynamic resolution scaling (Off by default)</div>
      </div>
      <label class="switch"><input type="checkbox" id="chkAdaptiveGovernor" ${state.adaptiveGovernor ? 'checked' : ''}><span></span></label>
    </div>
    <div class="choice-sub" style="margin-bottom:6px">Frame Rate Target · Continuous Δt Sub-Pixel Interpolation</div>
    <div class="pill-grid" id="fpsTargetPills">
      <button class="mini-pill" data-fps="0" title="Lock to native monitor refresh rate (60Hz / 120Hz / 144Hz / 240Hz+)">Auto VSync</button>
      <button class="mini-pill" data-fps="60">60 FPS</button>
      <button class="mini-pill" data-fps="120">120 FPS</button>
      <button class="mini-pill" data-fps="144">144 FPS</button>
      <button class="mini-pill" data-fps="240" title="Maximum high-rate 375Hz quantum telemetry &amp; 240 FPS pacing">240 FPS</button>
    </div>
    ${isElectron ? `
    <div class="ctrl-row" style="margin-top:8px">
      <div>
        <label>Uncapped 240+ GPU Mode</label>
        <div class="choice-sub">Bypass OS VSync frame cap on next launch</div>
      </div>
      <label class="switch"><input type="checkbox" id="chkUncappedFps" ${state.uncappedFps ? 'checked' : ''}><span></span></label>
    </div>` : ''}
    <div class="choice-sub" style="margin:10px 0 6px">Ballistics Response (Multi-Resolution Float FFT)</div>
    <div class="pill-grid" id="ballisticsPills">
      <button class="mini-pill" data-bal="fast" title="21ms transient attack + crisp decay">Fast</button>
      <button class="mini-pill" data-bal="precision" title="Balanced mastering transient &amp; harmonic clarity">Precision</button>
      <button class="mini-pill" data-bal="smooth" title="Silky fluid integration">Smooth</button>
      <button class="mini-pill" data-bal="analog" title="Classic analog meter &amp; VFD inertia">Analog</button>
    </div>
    <div class="choice-sub" style="margin:10px 0 6px">Spectral Tilt Compensation</div>
    <div class="pill-grid" id="tiltPills">
      <button class="mini-pill" data-tilt="0">Flat 0 dB</button>
      <button class="mini-pill" data-tilt="3">+3 dB/oct Pink</button>
      <button class="mini-pill" data-tilt="4.5">+4.5 dB Master</button>
      <button class="mini-pill" data-tilt="-3">-3 dB Warm</button>
    </div>
  `;
  host.appendChild(motionSec);

  const selRp = motionSec.querySelector('#selRenderProfile');
  if (selRp) {
    selRp.value = state.renderProfile;
    selRp.onchange = (e) => setRenderProfile(e.target.value);
  }
  const chkGov = motionSec.querySelector('#chkAdaptiveGovernor');
  if (chkGov) {
    chkGov.onchange = (e) => setAdaptiveGovernor(e.target.checked);
  }

  motionSec.querySelectorAll('#fpsTargetPills button').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.fps) === state.targetFps);
    b.onclick = () => setTargetFps(Number(b.dataset.fps));
  });
  if (isElectron) {
    const chkUncap = motionSec.querySelector('#chkUncappedFps');
    if (chkUncap) {
      chkUncap.onchange = async (e) => {
        state.uncappedFps = !!e.target.checked;
        store.set(SONORA_STORAGE_KEYS.UNCAPPED_FPS, state.uncappedFps);
        await desktopBridge?.setUncappedFps?.(state.uncappedFps, false);
        toast(state.uncappedFps
          ? 'Uncapped 240+ GPU flag saved — relaunch Sonora to bypass VSync'
          : 'Native VSync restored on next launch');
      };
    }
  }
  motionSec.querySelectorAll('#ballisticsPills button').forEach((b) => {
    b.classList.toggle('active', b.dataset.bal === state.ballistics);
    b.onclick = () => setBallistics(b.dataset.bal);
  });
  motionSec.querySelectorAll('#tiltPills button').forEach((b) => {
    b.classList.toggle('active', Math.abs(Number(b.dataset.tilt) - state.spectrumTilt) < 0.05);
    b.onclick = () => setSpectrumTilt(Number(b.dataset.tilt));
  });

  // Global Stage Lighting & Optical Bloom Rig — applies across AudioMotion, 2D Canvas, Hardware Decks & 3D Worlds
  const lightSec = document.createElement('div');
  lightSec.id = 'stageLightingControls';
  lightSec.className = 'section';
  lightSec.innerHTML = `
    <div class="section-title">Stage Lighting &amp; Optical Bloom Rig</div>
    <div class="pill-grid" id="stageRigPills">
      <button class="mini-pill" data-rig="studio" title="Balanced Studio Desk Key-Light">Studio Rig</button>
      <button class="mini-pill" data-rig="cinema" title="Overhead Anamorphic Volumetric Key-Light">Cinema Beam</button>
      <button class="mini-pill" data-rig="neon" title="Complementary Dual-Edge Rim Washes">Dual Rim</button>
      <button class="mini-pill" data-rig="blackout" title="Deep Mastering Reference Blackout">Blackout</button>
    </div>
    <div class="slider-row" style="margin-top:8px">
      <div class="slider-head"><span>Key-Light Exposure</span><span class="val" id="stageExpVal">${Math.round(state.stageExp * 100)}%</span></div>
      <input class="studio-range" type="range" id="stageExpSlider" min="0.50" max="1.65" step="0.05" value="${state.stageExp}">
    </div>
    <div class="slider-row" style="margin-top:6px">
      <div class="slider-head"><span>Optical Highlight Bloom <small class="ctx-badge">Cinema 3D · WebGL2</small></span><span class="val" id="stageBloomVal">${Math.round(state.stageBloom * 100)}%</span></div>
      <input class="studio-range" type="range" id="stageBloomSlider" min="0" max="1.60" step="0.05" value="${state.stageBloom}">
    </div>
    <div class="ctrl-row" style="margin-top:6px">
      <div>
        <label>Ambient Chromatic Orbs (O)</label>
        <div class="choice-sub">Palette-synced bokeh constellation across ultrawide &amp; studio stages</div>
      </div>
      <label class="switch"><input type="checkbox" id="chkVisStageOrbs" ${ambientBackdrop.enabled ? 'checked' : ''}><span></span></label>
    </div>
  `;
  host.appendChild(lightSec);
  lightSec.querySelectorAll('#stageRigPills button').forEach((b) => {
    b.classList.toggle('active', b.dataset.rig === state.lightRig);
    b.onclick = () => setStageLighting({ rig: b.dataset.rig });
  });
  const expSl = lightSec.querySelector('#stageExpSlider');
  paintRange(expSl);
  expSl.oninput = () => {
    paintRange(expSl);
    setStageLighting({ exposure: Number(expSl.value) }, { silent: true });
  };
  const blmSl = lightSec.querySelector('#stageBloomSlider');
  paintRange(blmSl);
  blmSl.oninput = () => {
    paintRange(blmSl);
    setStageLighting({ bloom: Number(blmSl.value) }, { silent: true });
  };
  lightSec.querySelector('#chkVisStageOrbs').onchange = (e) => {
    sovereignUX?.setAmbientOrbs?.(e.target.checked);
  };

  const note = document.createElement('div');
  note.id = 'canvasPresetNote';
  note.className = 'section hidden';
  note.innerHTML = `<div style="display:flex;flex-direction:column;gap:4px"><div class="choice-title" id="customNoteTitle">Custom Instrument Engine</div><div class="choice-sub" id="customNoteDesc">Precision hardware faceplate or 3D environment.</div></div>`;
  host.appendChild(note);

  const proqSec = document.createElement('div');
  proqSec.id = 'proqVisualControls';
  proqSec.className = 'section hidden';
  proqSec.innerHTML = `
    <div class="section-title">Pro-Q Display Overlays &amp; Target Curve</div>
    <div class="pill-grid" id="refTargetPills">
      <button class="mini-pill" data-ref="off">Off</button>
      <button class="mini-pill" data-ref="pink">-3 dB/oct Pink</button>
      <button class="mini-pill" data-ref="harman">Harman Curve</button>
      <button class="mini-pill" data-ref="flat">Studio Flat</button>
    </div>
    <div class="ctrl-row" style="margin-top:6px">
      <div><label>Mid / Side Dual Spectrum (M/S)</label><div class="choice-sub">Overlay Cyan Mid &amp; Rose Side channels (SPAN mode)</div></div>
      <label class="switch"><input type="checkbox" id="chkProqMs" ${state.proqMsOverlay ? 'checked' : ''}><span></span></label>
    </div>
    <div class="ctrl-row">
      <div><label>0 dB Peak Normalize Scale</label><div class="choice-sub">Auto-fit vertical spectrum peak for clear curve comparison</div></div>
      <label class="switch"><input type="checkbox" id="chkProqNorm" ${state.proqNormalize ? 'checked' : ''}><span></span></label>
    </div>
    <div class="ctrl-row">
      <div><label>Musical Frequency Zones</label><div class="choice-sub">SUB · BOOM · MUD · BOXY · NASAL · HARSH · AIR</div></div>
      <label class="switch"><input type="checkbox" id="chkFreqZones" ${state.showFreqZones ? 'checked' : ''}><span></span></label>
    </div>
    <div class="ctrl-row">
      <div><label>Top-3 Peak Resonance Callouts</label><div class="choice-sub">Auto-label dominant spectral peaks (Hz + Note)</div></div>
      <label class="switch"><input type="checkbox" id="chkPeakCallouts" ${state.peakCallouts ? 'checked' : ''}><span></span></label>
    </div>
    <div class="choice-sub" style="margin-top:8px">Drag 5 EQ nodes · <strong>Right-Click</strong> node to Solo Audition · <strong>Shift+Drag</strong> for Spectrum Grab · Drag red <strong>LIMITER</strong> line to clamp output. Global Soothe / Smart EQ controls live in <strong>Audio &amp; MIDI</strong>.</div>
  `;
  host.appendChild(proqSec);
  proqSec.querySelectorAll('#refTargetPills button').forEach((b) => {
    b.classList.toggle('active', b.dataset.ref === state.refTarget);
    b.onclick = () => setRefTarget(b.dataset.ref);
  });
  proqSec.querySelector('#chkProqMs').onchange = (e) => setProqMsOverlay(e.target.checked);
  proqSec.querySelector('#chkProqNorm').onchange = (e) => setProqNormalize(e.target.checked);
  proqSec.querySelector('#chkFreqZones').onchange = (e) => setShowFreqZones(e.target.checked);
  proqSec.querySelector('#chkPeakCallouts').onchange = (e) => setPeakCallouts(e.target.checked);

  const deckSec = document.createElement('div');
  deckSec.id = 'deckVisualControls';
  deckSec.className = 'section hidden';
  deckSec.innerHTML = `
    <div class="section-title">Hardware Faceplate Illumination &amp; Display</div>
    <div class="ctrl-row">
      <div>
        <label>Physical Switches, Knobs &amp; Faders (H)</label>
        <div class="choice-sub">Show interactive DSP controls around display</div>
      </div>
      <label class="switch"><input type="checkbox" id="chkDeckPanel" ${state.deckControls ? 'checked' : ''}><span></span></label>
    </div>
    <div class="pill-grid" style="margin-top:10px">
      <button class="mini-pill" id="btnInspVfdMode">Cycle Display / VFD Mode</button>
      <button class="mini-pill" id="btnInspDimmer">Cycle Backlight Dimmer</button>
    </div>
  `;
  host.appendChild(deckSec);
  deckSec.querySelector('#chkDeckPanel').onchange = (e) => setDeckPanel(e.target.checked);
  deckSec.querySelector('#btnInspVfdMode').onclick = () => {
    const lbl = canvasEngine.cycleDeckVfdMode();
    toast(`Display Mode: ${lbl}`);
  };
  deckSec.querySelector('#btnInspDimmer').onclick = () => {
    const lbl = canvasEngine.cycleDeckDimmer();
    toast(`Faceplate Backlight: ${lbl}`);
  };

  const controlsWrap = document.createElement('div');
  controlsWrap.id = 'amControlsWrap';
  controlsWrap.style.display = 'flex';
  controlsWrap.style.flexDirection = 'column';
  controlsWrap.style.gap = '14px';

  VISUAL_SCHEMA.forEach((sec) => {
    const wrap = document.createElement('div');
    wrap.className = 'section';
    wrap.innerHTML = `<div class="section-title">${sec.title}</div>`;
    sec.items.forEach((item) => {
      if (item.type === 'toggle') {
        const row = document.createElement('div');
        row.className = 'ctrl-row';
        row.innerHTML = `<label>${item.label}</label><label class="switch"><input type="checkbox"><span></span></label>`;
        const inp = row.querySelector('input');
        inp.onchange = () => setVisualOpt(item.key, inp.checked);
        visualControls.push({ item, input: inp });
        wrap.appendChild(row);
      } else if (item.type === 'select') {
        const row = document.createElement('div');
        row.className = 'ctrl-row';
        row.innerHTML = `<label>${item.label}</label><div class="select-wrap"><select>${item.options.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></div>`;
        const sel = row.querySelector('select');
        sel.onchange = () => setVisualOpt(item.key, item.numeric ? Number(sel.value) : sel.value);
        visualControls.push({ item, input: sel });
        wrap.appendChild(row);
      } else {
        const box = document.createElement('div');
        box.className = 'slider-row';
        box.innerHTML = `<div class="slider-head"><span>${item.label}</span><span class="val"></span></div><input class="studio-range" type="range" min="${item.min}" max="${item.max}" step="${item.step}">`;
        const inp = box.querySelector('input');
        const valEl = box.querySelector('.val');
        inp.oninput = () => {
          const v = Number(inp.value);
          setVisualOpt(item.key, v);
          valEl.textContent = item.format ? item.format(v) : v;
          paintRange(inp);
        };
        visualControls.push({ item, input: inp, valEl });
        wrap.appendChild(box);
      }
    });
    controlsWrap.appendChild(wrap);
  });

  host.appendChild(controlsWrap);
}

function setVisualOpt(key, val) {
  if (key === 'maxDecibels' && val <= analyzer.minDecibels) val = analyzer.minDecibels + 1;
  if (key === 'minDecibels' && val >= analyzer.maxDecibels) val = analyzer.maxDecibels - 1;
  analyzer[key] = (key === 'maxFPS' && Number(val) >= 240) ? 0 : val;
  if (!state.overrides[state.presetId]) state.overrides[state.presetId] = {};
  state.overrides[state.presetId][key] = val;
  store.set(SONORA_STORAGE_KEYS.OVERRIDES, state.overrides);
  refreshActivePresetFlags(activePreset);
  wakeAmEngine(6);
  updateChipDirty();
}

function syncVisualControls() {
  const p = activePreset;
  const isCustom = p.engine !== 'am';
  const cm = String(p.canvasMode || '');
  const isDeck = p.engine === 'canvas' && (
    p.category === 'Hardware Decks'
    || p.category === 'Mastering Equalizers'
    || p.category === 'Hypercar Cockpits'
    || /^(hw-|sony-|car-|hifi8-|alien-|fallout-|meq-|auto8-|mcintosh$|vfd$|teenage$)/.test(cm)
  );
  const isProQ = p.canvasMode === 'proq';
  $('canvasPresetNote')?.classList.toggle('hidden', !isCustom);
  $('deckVisualControls')?.classList.toggle('hidden', !isDeck);
  $('proqVisualControls')?.classList.toggle('hidden', !isProQ);
  $('amControlsWrap')?.classList.toggle('hidden', isCustom);
  $('btnSaveCustom')?.classList.toggle('hidden', isCustom);

  if (isCustom) {
    const titleEl = $('customNoteTitle');
    const descEl = $('customNoteDesc');
    if (titleEl && descEl) {
      if (p.engine === 'cinema3d') {
        titleEl.textContent = `Cinema 3D HDR · ${p.name}`;
        descEl.textContent = 'Three.js WebGL2 HDR PBR pipeline with ACES Filmic bloom, volumetric lighting, and GPU particle physics. Drag on stage to orbit camera; double-click to recenter.';
      } else if (p.engine === 'webgl') {
        titleEl.textContent = `3D Environment · ${p.name}`;
        descEl.textContent = 'Drag on stage to orbit camera; double-click to recenter. Open Visuals → 3D Worlds (W) to adjust render scale, select Render Profile, or unload VRAM.';
      } else if (isDeck) {
        titleEl.textContent = `Hardware Deck · ${p.name}`;
        descEl.textContent = 'Buttons, rotary knobs, and faders on this faceplate genuinely alter live sound (Hall/Church/Jazz/Arena/Plate reverb, Tape Drive, EQ & Volume).';
      } else if (isAeroMode(p.canvasMode)) {
        titleEl.textContent = `Frutiger Aero Skin · ${p.name}`;
        descEl.textContent = 'Translucent Aqua glass transport, draggable EQ/Volume gel sliders, and theme toggles genuinely shape live DSP audio and Aero themes.';
      } else if (isWinMode(p.canvasMode)) {
        titleEl.textContent = `${p.category} · ${p.name}`;
        descEl.textContent = 'Interactive Aero glass / Metro flat tiles, Live Transport, 5-Band Parametric Sliders (drag or scroll Q), and instant theme switchers.';
      } else if (isClassicAbsMode(p.canvasMode)) {
        titleEl.textContent = `${p.category} · ${p.name}`;
        descEl.textContent = 'Click Reattach/Detach bezel chrome, cycle Styles, morph Chaos Attractors, or switch live detachable controls directly on stage.';
      } else if (isAlienMode(p.canvasMode)) {
        titleEl.textContent = `Seegson / Weyland-Yutani Deck · ${p.name}`;
        descEl.textContent = 'Drag live CRT EQ nodes (mouse wheel Q, Shift+Click Spectrum Grab, double-click reset), drag Limiter ceiling, or toggle DSP keys on faceplate.';
      } else if (isFalloutMode(p.canvasMode)) {
        titleEl.textContent = `RobCo / Vault-Tec Deck · ${p.name}`;
        descEl.textContent = 'Drag live phosphor CRT EQ nodes (mouse wheel Q, Shift+Click Spectrum Grab, double-click reset), Limiter ceiling, and tactile audio switches.';
      } else {
        titleEl.textContent = `Precision Analyzer · ${p.name}`;
        descEl.textContent = 'Zero-allocation 32-bit float studio instrument with continuous Δt motion.';
      }
    }
    return;
  }

  const presetOv = state.overrides[state.presetId] || {};
  visualControls.forEach(({ item, input, valEl }) => {
    const cur = (item.key === 'maxFPS' && 'maxFPS' in presetOv) ? presetOv.maxFPS : analyzer[item.key];
    if (item.type === 'toggle') input.checked = !!cur;
    else if (item.type === 'select') input.value = String(cur);
    else {
      input.value = cur;
      if (valEl) valEl.textContent = item.format ? item.format(Number(cur)) : cur;
      paintRange(input);
    }
  });
}

async function refreshAudioOutputDevices() {
  const sel = $('selOutputDevice');
  if (!sel) return;
  const outs = await audio.listAudioOutputs();
  sel.innerHTML = '<option value="">System Default Speaker</option>' + outs
    .filter((d) => d.deviceId && d.deviceId !== 'default')
    .map((d) => `<option value="${escHtml(d.deviceId)}">${escHtml(d.label)}</option>`)
    .join('');
  sel.value = state.outputSinkId || '';
}

function buildAudioTab() {
  const host = $('tabAudio');
  if (!host) return;
  const curSfNorm = normalizeSoundfieldMode(state.soundfield);
  const curSf = SOUNDFIELD_PRESETS.find((m) => normalizeSoundfieldMode(m.id) === curSfNorm) || SOUNDFIELD_PRESETS[0];
  const sinkSupported = typeof AudioContext !== 'undefined' && typeof AudioContext.prototype.setSinkId === 'function';

  host.innerHTML = `
    <div class="section">
      <div class="ctrl-row" style="padding:0">
        <div>
          <div class="choice-title">Audio Input &amp; Capture Hub</div>
          <div class="choice-sub">Select Desktop Audio, App Window, Browser Tab, Loopback, or Mic</div>
        </div>
        <button class="primary-pill sm-pill" id="btnDrawerOpenHub">Inputs…</button>
      </div>
    </div>

    <div class="section">
      <div class="section-title">Contour &amp; Harmonic Air</div>
      <div class="ctrl-row">
        <div>
          <label>Sub-Bass Contour (B)</label>
          <div class="choice-sub">Clean linear dynamic low-shelf (+6.0 dB max @ 56 Hz)</div>
        </div>
        <label class="switch"><input type="checkbox" id="chkDBFB" ${state.dbfb ? 'checked' : ''}><span></span></label>
      </div>
      <div class="ctrl-row" style="margin-top:4px">
        <div>
          <label>Harmonic Air Restorer</label>
          <div class="choice-sub">+3.8 dB high-shelf @ 10.5 kHz</div>
        </div>
        <label class="switch"><input type="checkbox" id="chkDSEE" ${state.dsee ? 'checked' : ''}><span></span></label>
      </div>
      <div class="ctrl-row" style="margin-top:4px">
        <div>
          <label for="chkRestoreDspOnLaunch">Restore DSP &amp; Soundfield on Launch</label>
          <div class="choice-sub">Off by default — cold boots always start Source Direct (Dry)</div>
        </div>
        <label class="switch"><input type="checkbox" id="chkRestoreDspOnLaunch" ${state.restoreDspOnLaunch ? 'checked' : ''}><span></span></label>
      </div>
    </div>

    <div class="section">
      <div class="ctrl-row" style="padding:0 0 6px">
        <div class="section-title" style="margin:0">Acoustic Space Convolver (Shift+C)</div>
        <button type="button" class="ghost-btn sm" id="btnAudioOpenSfConsole">Console…</button>
      </div>
      <div class="pill-grid" id="soundfieldPills">
        ${SOUNDFIELD_PRESETS.map((m) => `<button class="mini-pill ${normalizeSoundfieldMode(m.id) === normalizeSoundfieldMode(state.soundfield) ? 'active' : ''}" data-sf="${m.canonicalId || m.id}">${escHtml(m.name)}</button>`).join('')}
      </div>
      <div class="choice-sub" id="sfDescSub" style="margin-top:6px">${curSf.desc}</div>
      <div class="slider-row" style="margin-top:4px">
        <div class="slider-head"><span>Acoustic Wet Balance</span><span class="val" id="sfMixVal">${Math.round(state.soundfieldMix * 100)}%</span></div>
        <input class="studio-range" type="range" id="sfMixSlider" min="0" max="1" step="0.01" value="${state.soundfieldMix}">
      </div>
      <div class="slider-row" style="margin-top:4px">
        <div class="slider-head"><span>Venue Room Size &amp; Decay</span><span class="val" id="sfRoomVal">${Math.round(state.roomSize * 100)}%</span></div>
        <input class="studio-range" type="range" id="sfRoomSlider" min="0" max="1" step="0.01" value="${state.roomSize}">
      </div>
    </div>

    <div class="section">
      <div class="ctrl-row">
        <span class="section-title" style="margin:0">5-Band Parametric EQ</span>
        <label style="display:flex;align-items:center;gap:8px;font-size:11.5px;color:var(--fg-muted)">
          Bypass <label class="switch"><input type="checkbox" id="eqBypassChk"><span></span></label>
        </label>
      </div>
      <div class="eq-bank" id="eqBank"></div>
      <div class="pill-grid" id="eqPresetPills"></div>
    </div>

    <div class="section">
      <div class="section-title">Dynamic De-Harsh &amp; Smart EQ</div>
      <div class="slider-row">
        <div class="slider-head"><span>Dynamic De-Harsh (Soothe)</span><span class="val" id="sootheVal">${Math.round(state.sootheDepth * 100)}%</span></div>
        <input class="studio-range" type="range" id="sootheSlider" min="0" max="1" step="0.01" value="${state.sootheDepth}">
      </div>
      <div class="ctrl-row" style="margin-top:6px">
        <div><label>Adaptive Console Q</label><div class="choice-sub">Proportional Q tightens as boost/cut deepens</div></div>
        <label class="switch"><input type="checkbox" id="chkEqAdaptiveQ" ${state.eqAdaptiveQ ? 'checked' : ''}><span></span></label>
      </div>
      <div class="ctrl-row">
        <div><label>EQ Auto-Gain Match</label><div class="choice-sub">Maintain matched loudness while sculpting</div></div>
        <label class="switch"><input type="checkbox" id="chkEqAutoGain" ${state.eqAutoGain ? 'checked' : ''}><span></span></label>
      </div>
      <div class="ctrl-row">
        <div><label>Surf Pitch (Band 3 Tracks Note)</label><div class="choice-sub">Mid EQ band dynamically follows live melody pitch</div></div>
        <label class="switch"><input type="checkbox" id="chkSurfPitch" ${state.surfPitch ? 'checked' : ''}><span></span></label>
      </div>
    </div>

    <div class="section">
      <div class="section-title">Mastering Monitor Matrix &amp; Limiter</div>
      <div class="pill-grid" id="monitorPills">
        <button class="mini-pill" data-mon="stereo">Stereo</button>
        <button class="mini-pill" data-mon="mono">Mono Sum</button>
        <button class="mini-pill" data-mon="mid">Mid (M)</button>
        <button class="mini-pill" data-mon="side">Side (S)</button>
      </div>
      <div class="ctrl-row" style="margin-top:8px">
        <div>
          <label>Limiter Auto-Makeup Slam</label>
          <div class="choice-sub">Boost into Limiter Ceiling for audible density</div>
        </div>
        <label class="switch"><input type="checkbox" id="chkDrawerMakeup" ${state.limiterMakeup ? 'checked' : ''}><span></span></label>
      </div>
    </div>

    <div class="section">
      <div class="ctrl-row">
        <div>
          <div class="section-title" style="margin:0">Web MIDI Hardware Controller</div>
          <div class="choice-sub" id="midiStatusSub">Bind physical MIDI knobs &amp; faders</div>
        </div>
        <button class="ghost-btn sm" id="btnToggleMidi">Connect MIDI</button>
      </div>
      <div id="midiBindingsWrap" class="midi-list hidden"></div>
    </div>

    <div class="section">
      <div class="section-title">Master Speaker Output</div>
      <div class="slider-row">
        <div class="slider-head"><span>Speaker Volume</span><span class="val" id="volVal">85%</span></div>
        <input class="studio-range" type="range" id="volSlider" min="0" max="1" step="0.01" value="${state.volume}">
      </div>
      ${sinkSupported ? `
      <div class="ctrl-row" style="margin-top:8px">
        <label>Output Device</label>
        <div class="select-wrap"><select id="selOutputDevice"><option value="">System Default Speaker</option></select></div>
      </div>` : ''}
      <div class="choice-sub" style="margin-top:4px">Applies to local audio files, test signals, monitored inputs, and Live DSP Browser Tabs.</div>
    </div>
  `;

  $('btnDrawerOpenHub').onclick = () => openSourceModal();
  $('chkDBFB').onchange = (e) => setDBFB(e.target.checked);
  $('chkDSEE').onchange = (e) => setDSEE(e.target.checked);
  const restoreChk = $('chkRestoreDspOnLaunch');
  if (restoreChk) restoreChk.onchange = (e) => setRestoreDspOnLaunch(e.target.checked);

  $('btnAudioOpenSfConsole')?.addEventListener('click', () => { closeDrawer(); toggleSoundfieldConsole(true); });
  $('soundfieldPills').querySelectorAll('button').forEach((b) => {
    b.onclick = () => setSoundfield(b.dataset.sf);
  });
  const sfMix = $('sfMixSlider');
  paintRange(sfMix);
  sfMix.oninput = () => setSoundfieldMix(Number(sfMix.value), { silent: true });

  const sfRoom = $('sfRoomSlider');
  paintRange(sfRoom);
  sfRoom.oninput = () => setRoomSize(Number(sfRoom.value), { silent: true });

  const sootheAudioSl = $('sootheSlider');
  if (sootheAudioSl) {
    paintRange(sootheAudioSl);
    sootheAudioSl.oninput = () => setSootheDepth(Number(sootheAudioSl.value), { silent: true });
  }
  const adqChk = $('chkEqAdaptiveQ');
  if (adqChk) adqChk.onchange = (e) => setEqAdaptiveQ(e.target.checked);
  const agChk = $('chkEqAutoGain');
  if (agChk) agChk.onchange = (e) => setEqAutoGain(e.target.checked);
  const spChk = $('chkSurfPitch');
  if (spChk) spChk.onchange = (e) => setSurfPitch(e.target.checked);

  $('chkDrawerMakeup').onchange = (e) => setLimiterAutoMakeup(e.target.checked);

  $('btnToggleMidi').onclick = async () => {
    if (midi.enabled) {
      midi.disable();
      toast('MIDI Controller disconnected');
    } else {
      const res = await midi.enable();
      if (!res.ok) toast(res.reason);
      else toast(res.count ? `Connected ${res.count} MIDI controller(s)` : 'MIDI active — plug in any USB/BLE MIDI controller');
    }
    renderMidiSection();
  };
  renderMidiSection();

  $('monitorPills').querySelectorAll('button').forEach((b) => {
    b.classList.toggle('active', b.dataset.mon === state.monitorMode);
    b.onclick = () => setMonitorMode(b.dataset.mon);
  });

  const bank = $('eqBank');
  EQ_BANDS.forEach((b, idx) => {
    const col = document.createElement('div');
    col.className = 'eq-band';
    const g = state.eqGains[idx] || 0;
    col.innerHTML = `
      <span class="eq-db mono" id="eqDb${idx}">${g > 0 ? '+' : ''}${g.toFixed(1)}</span>
      <div class="eq-slider-wrap">
        <input class="studio-range" type="range" min="-12" max="12" step="0.5" value="${g}" data-eq="${idx}">
      </div>
      <span class="eq-freq">${b.label}</span>
    `;
    const slider = col.querySelector('input');
    paintRange(slider);
    slider.oninput = () => setEqBandValue(idx, Number(slider.value));
    bank.appendChild(col);
  });

  const pills = $('eqPresetPills');
  Object.entries(EQ_PRESETS).forEach(([key, preset]) => {
    const btn = document.createElement('button');
    btn.className = 'mini-pill';
    btn.dataset.eqp = key;
    btn.textContent = preset.name;
    btn.onclick = () => applyEqPresetByKey(key);
    pills.appendChild(btn);
  });
  syncEqPresetPills();

  const bypass = $('eqBypassChk');
  bypass.checked = state.eqBypass;
  bypass.onchange = () => {
    state.eqBypass = bypass.checked;
    store.set(SONORA_STORAGE_KEYS.EQ_BYPASS, state.eqBypass);
    audio.setEqBypass(state.eqBypass);
    toast(state.eqBypass ? 'EQ bypassed' : 'EQ active');
  };

  const vol = $('volSlider');
  paintRange(vol);
  $('volVal').textContent = `${Math.round(state.volume * 100)}%`;
  vol.oninput = () => {
    state.volume = Number(vol.value);
    store.set(SONORA_STORAGE_KEYS.VOLUME, state.volume);
    audio.setVolume(state.volume);
    $('volVal').textContent = `${Math.round(state.volume * 100)}%`;
    paintRange(vol);
  };

  if (sinkSupported) {
    refreshAudioOutputDevices();
    const outSel = $('selOutputDevice');
    if (outSel) {
      outSel.onchange = async () => {
        const id = outSel.value;
        const ok = await audio.setOutputDevice(id);
        if (ok) {
          state.outputSinkId = id;
          store.set(SONORA_STORAGE_KEYS.OUTPUT_SINK_ID, id);
          toast(id ? 'Routed audio output to selected device' : 'Audio output: System Default');
        } else {
          toast('Could not switch audio output device');
        }
      };
    }
  }
}

function renderMidiSection() {
  const btn = $('btnToggleMidi');
  const sub = $('midiStatusSub');
  const wrap = $('midiBindingsWrap');
  if (!btn || !sub || !wrap) return;

  btn.textContent = midi.enabled ? 'Disconnect' : 'Connect MIDI';
  if (!midi.supported) {
    sub.textContent = 'Web MIDI API unavailable in this browser';
    wrap.classList.add('hidden');
    return;
  }
  if (!midi.enabled) {
    sub.textContent = 'Bind physical USB/BLE MIDI faders & knobs';
    wrap.classList.add('hidden');
    return;
  }

  const devNames = midi.inputs.map((d) => d.name).join(', ') || 'Waiting for MIDI device…';
  sub.textContent = midi.learningTarget
    ? 'Move any physical MIDI knob, fader, or button now…'
    : `${devNames}${midi.lastActivity ? ` · Last: ${midi.lastActivity}` : ''}`;

  wrap.classList.remove('hidden');
  wrap.innerHTML = '';
  for (const group of MIDI_TARGET_GROUPS) {
    const gHead = document.createElement('div');
    gHead.className = 'choice-sub';
    gHead.style.marginTop = '6px';
    gHead.style.fontWeight = '600';
    gHead.textContent = group.label;
    wrap.appendChild(gHead);
    for (const key of group.keys) {
      const b = midi.bindings[key];
      if (!b) continue;
      const row = document.createElement('div');
      row.className = 'midi-row';
      const isLearning = midi.learningTarget === key;
      row.innerHTML = `
        <span>${escHtml(b.label)}</span>
        <button type="button" class="midi-learn-btn ${isLearning ? 'learning' : ''}">${isLearning ? 'LEARN…' : `${b.type.toUpperCase()} ${b.num}`}</button>
      `;
      row.querySelector('button').onclick = () => midi.startLearn(key);
      wrap.appendChild(row);
    }
  }
  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'ghost-btn sm';
  resetBtn.style.marginTop = '6px';
  resetBtn.textContent = `Reset Default MIDI Map (${Object.keys(DEFAULT_MIDI_MAP).length} targets)`;
  resetBtn.onclick = () => {
    midi.resetDefaults();
    store.set(SONORA_STORAGE_KEYS.MIDI_MAP, midi.exportBindings());
    syncMidiLearnUI();
    toast('MIDI CC map reset to defaults');
  };
  wrap.appendChild(resetBtn);
}

function syncEqPresetPills() {
  document.querySelectorAll('#eqPresetPills button').forEach((b) => {
    b.classList.toggle('active', b.dataset.eqp === state.eqPreset);
  });
}

function refreshSourcesUI() {
  document.querySelectorAll('#synthList [data-synth]').forEach((b) => {
    b.classList.toggle('active', audio.kind === 'synth' && audio.synthMode === b.dataset.synth && audio.synthPlaying);
  });
  const activeCal = audio.getActiveCalibrationSignal?.() || null;
  document.querySelectorAll('#synthList [data-cal]').forEach((b) => {
    b.classList.toggle('active', activeCal === b.dataset.cal && audio.isPlaying?.());
  });

  const stopBtn = $('btnStopSource');
  if (stopBtn) stopBtn.classList.toggle('hidden', !audio.kind);

  const chkMon = $('chkInputMonitor');
  if (chkMon) chkMon.checked = !!audio.inputMonitor;

  const ql = $('queueList');
  if (!ql) return;
  if (!audio.queue.length) {
    ql.innerHTML = '<div class="choice-sub" style="padding:8px 2px">No files queued yet. Click "+ Open Files" or drop audio anywhere.</div>';
    return;
  }
  ql.innerHTML = '';
  audio.queue.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'queue-item' + (audio.kind === 'file' && idx === audio.queueIndex ? ' active' : '');
    row.innerHTML = `<span class="queue-name">${idx + 1}. ${escHtml(item.name)}</span><button class="queue-del" title="Remove">✕</button>`;
    row.onclick = () => { audio.playQueueIndex(idx); dismissEmptyCue(); };
    row.querySelector('.queue-del').onclick = (e) => {
      e.stopPropagation();
      audio.removeQueueItem(idx);
    };
    ql.appendChild(row);
  });
}

function buildWindowTab() {
  const host = $('tabWindow');
  if (!host) return;
  const isElectron = isDesktopApp;

  host.innerHTML = `
    <div class="section">
      <div class="section-title">Workspace Layouts (U)</div>
      <div class="shell-cards" id="shellCards">
        ${UI_SHELLS.map((s) => `
          <button class="choice-card shell-card ${s.id === state.ui ? 'active' : ''}" data-shell="${s.id}">
            <div><div class="choice-title">${s.name}</div><div class="choice-sub">${s.desc}</div></div>
          </button>
        `).join('')}
      </div>
    </div>

    <div class="section">
      <div class="section-title">Studio Tools &amp; Capture</div>
      <div class="pill-grid">
        <button class="ghost-btn sm" id="btnDrawerFreeze"><span class="ico" data-icon="freeze"></span><span>Freeze Ref (X)</span></button>
        <button class="ghost-btn sm" id="btnDrawerRec"><span class="ico" data-icon="record"></span><span>Record Wet A/V (Ctrl+Shift+V)</span></button>
        <button class="ghost-btn sm" id="btnDrawerShot"><span class="ico" data-icon="camera"></span><span>PNG Snapshot (S)</span></button>
        <button class="ghost-btn sm" id="btnDrawerDrift"><span class="ico" data-icon="drift"></span><span>Auto-Drift (D)</span></button>
        <button class="ghost-btn sm" id="btnDrawerDynamics"><span class="ico" data-icon="sliders"></span><span>Dynamics Tuner (Shift+L)</span></button>
        <button class="ghost-btn sm" id="btnDrawerSystemHealth"><span class="ico" data-icon="sliders"></span><span>System Health (Shift+I)</span></button>
        <button class="ghost-btn sm" id="btnDrawerCmd"><span class="ico" data-icon="search"></span><span>Search (Ctrl+K)</span></button>
        <button class="ghost-btn sm" id="btnDrawerKeys"><span class="ico" data-icon="help"></span><span>Shortcuts (?)</span></button>
      </div>
    </div>

    <div class="section">
      <div class="section-title">Studio Appearance &amp; HUD</div>
      <div style="margin-bottom:8px">
        <div class="choice-sub" style="margin-bottom:6px">Studio Theme (Cycle with <strong>L</strong>)</div>
        <div class="pill-grid" id="themePills">
          <button class="mini-pill ${state.theme === 'dark' ? 'active' : ''}" data-theme="dark">Warm Studio</button>
          <button class="mini-pill ${state.theme === 'light' ? 'active' : ''}" data-theme="light">Porcelain Light</button>
          <button class="mini-pill ${state.theme === 'aero-dark' ? 'active' : ''}" data-theme="aero-dark">Aero Night Glass</button>
          <button class="mini-pill ${state.theme === 'aero-light' ? 'active' : ''}" data-theme="aero-light">Aero Aqua Sky</button>
          <button class="mini-pill ${state.theme === 'vista-glass' ? 'active' : ''}" data-theme="vista-glass">Vista Glass</button>
          <button class="mini-pill ${state.theme === 'win8-metro' ? 'active' : ''}" data-theme="win8-metro">Win8 Metro</button>
          <button class="mini-pill ${state.theme === 'sevastopol-amber' ? 'active' : ''}" data-theme="sevastopol-amber">Sevastopol Amber</button>
          <button class="mini-pill ${state.theme === 'pipboy-phos' ? 'active' : ''}" data-theme="pipboy-phos">Vault-Tec Phos</button>
        </div>
      </div>
      <div class="ctrl-row">
        <label>Ambient Floating Orbs (O)</label>
        <label class="switch"><input type="checkbox" id="chkAmbientOrbs"><span></span></label>
      </div>
      <div class="ctrl-row">
        <label>Hover Frequency Crosshair <small class="ctx-badge">2D Spectrum &amp; RTA</small></label>
        <label class="switch"><input type="checkbox" id="chkLoupe" ${state.loupeEnabled ? 'checked' : ''}><span></span></label>
      </div>
      <div class="ctrl-row">
        <label>Live FPS &amp; GPU HUD (P)</label>
        <label class="switch"><input type="checkbox" id="chkPerfHud" ${state.perfHudOn ? 'checked' : ''}><span></span></label>
      </div>
      <div class="ctrl-row">
        <label>Auto-Drift Interval</label>
        <div class="select-wrap">
          <select id="selDriftSec">
            <option value="15">15 seconds</option>
            <option value="30">30 seconds</option>
            <option value="60">60 seconds</option>
            <option value="120">2 minutes</option>
          </select>
        </div>
      </div>
      <div class="ctrl-row">
        <label>HUD Auto-Hide Timer</label>
        <div class="select-wrap">
          <select id="selHudAutoHide">
            <option value="0">Pinned / Off</option>
            <option value="3">3 seconds</option>
            <option value="8">8 seconds</option>
            <option value="15">15 seconds</option>
          </select>
        </div>
      </div>
      <div class="slider-row" style="margin-top:6px">
        <div class="slider-head"><span>Backdrop Dot Density</span><span class="val" id="backdropDensityVal">${Math.round(state.backdropDensity * 100)}%</span></div>
        <input class="studio-range" type="range" id="backdropDensitySlider" min="0" max="2" step="0.05" value="${state.backdropDensity}">
      </div>
      <div class="slider-row" style="margin-top:6px">
        <div class="slider-head"><span>Backdrop Dot Opacity</span><span class="val" id="backdropOpacityVal">${Math.round(state.backdropOpacity * 100)}%</span></div>
        <input class="studio-range" type="range" id="backdropOpacitySlider" min="0" max="1" step="0.05" value="${state.backdropOpacity}">
      </div>
    </div>

    <div class="section">
      <div class="section-title">Analyzer Ballistics &amp; Profile Backup</div>
      <div class="slider-row">
        <div class="slider-head"><span>Attack Speed</span><span class="val" id="balAtkVal">${state.ballisticsCustom.attackSpeed.toFixed(2)}×</span></div>
        <input class="studio-range" type="range" id="balAtkSlider" min="0.25" max="2.5" step="0.05" value="${state.ballisticsCustom.attackSpeed}">
      </div>
      <div class="slider-row">
        <div class="slider-head"><span>Release Decay</span><span class="val" id="balRelVal">${state.ballisticsCustom.releaseDecay.toFixed(2)}×</span></div>
        <input class="studio-range" type="range" id="balRelSlider" min="0.25" max="2.5" step="0.05" value="${state.ballisticsCustom.releaseDecay}">
      </div>
      <div class="slider-row">
        <div class="slider-head"><span>Peak-Hold Hang</span><span class="val" id="balHoldVal">${Math.round(state.ballisticsCustom.peakHoldHangMs)}ms</span></div>
        <input class="studio-range" type="range" id="balHoldSlider" min="0" max="1200" step="20" value="${state.ballisticsCustom.peakHoldHangMs}">
      </div>
      <div class="slider-row">
        <div class="slider-head"><span>Transient Snap Gain</span><span class="val" id="balSnapVal">${state.ballisticsCustom.transientSnapGain.toFixed(2)}×</span></div>
        <input class="studio-range" type="range" id="balSnapSlider" min="0.2" max="2.5" step="0.05" value="${state.ballisticsCustom.transientSnapGain}">
      </div>
      <div class="pill-grid" style="margin-top:10px">
        <button type="button" class="ghost-btn sm" id="btnExportStudioProfile">Export .sonora.json</button>
        <button type="button" class="ghost-btn sm" id="btnImportStudioProfile">Import .sonora.json</button>
        <input type="file" id="studioProfileFileInput" accept=".json,application/json" hidden>
        <button type="button" class="ghost-btn sm danger-ghost" id="btnFactoryResetStudio">Factory Reset</button>
      </div>
    </div>

    ${isElectron ? `
    <div class="section">
      <div class="section-title">Desktop Window</div>
      <div class="ctrl-row"><label>Always on Top (T)</label><label class="switch"><input type="checkbox" id="chkPin"><span></span></label></div>
      <div class="ctrl-row"><label>Ghost Click-Through (Ctrl+Shift+G)</label><label class="switch"><input type="checkbox" id="chkGhost"><span></span></label></div>
      <div class="ctrl-row"><label>Keep Display Awake</label><label class="switch"><input type="checkbox" id="chkAwake" ${state.keepAwake ? 'checked' : ''}><span></span></label></div>
      <div class="ctrl-row"><label>Launch at Login</label><label class="switch"><input type="checkbox" id="chkLogin"><span></span></label></div>
      <div class="slider-row">
        <div class="slider-head"><span>Window Opacity</span><span class="val" id="opacVal">100%</span></div>
        <input class="studio-range" type="range" id="opacSlider" min="0.35" max="1" step="0.02" value="1">
      </div>
    </div>` : ''}
  `;

  paintIcons(host);

  // Insert Directory Browser Style list at the top of System tab too for easy discovery
  host.prepend(createDirectoryModeSettingsSection());

  host.querySelectorAll('.shell-card').forEach((card) => {
    card.onclick = () => setUIShell(card.dataset.shell);
  });

  $('btnDrawerFreeze').onclick = () => { toggleFreeze(); };
  $('btnDrawerRec').onclick = () => { closeDrawer(); toggleVideoRecord(); };
  $('btnDrawerShot').onclick = () => { closeDrawer(); takeSnapshot(); };
  $('btnDrawerDrift').onclick = () => { setDrift(!state.driftOn); };
  $('btnDrawerDynamics').onclick = () => { closeDrawer(); sovereignUX?.toggleDynamics?.(); };
  $('btnDrawerSystemHealth').onclick = () => { closeDrawer(); openSystemHealthModal(); };
  $('btnDrawerCmd').onclick = () => { closeDrawer(); openCmdPalette(); };
  $('btnDrawerKeys').onclick = () => { closeDrawer(); openHelp(); };

  host.querySelectorAll('#themePills button').forEach((b) => {
    b.onclick = () => setTheme(b.dataset.theme);
  });
  $('chkAmbientOrbs').onchange = (e) => {
    sovereignUX?.setAmbientOrbs?.(e.target.checked);
  };
  $('chkLoupe').onchange = (e) => {
    state.loupeEnabled = e.target.checked;
    store.set(SONORA_STORAGE_KEYS.LOUPE, state.loupeEnabled);
    if (!state.loupeEnabled) DOM.loupe.classList.add('hidden');
  };
  $('chkPerfHud').onchange = (e) => setPerfHud(e.target.checked);

  const driftSel = $('selDriftSec');
  driftSel.value = String(state.driftSeconds);
  driftSel.onchange = () => {
    state.driftSeconds = Number(driftSel.value);
    store.set(SONORA_STORAGE_KEYS.DRIFT_SEC, state.driftSeconds);
    if (state.driftOn) setDrift(true);
  };

  const hudHideSel = $('selHudAutoHide');
  if (hudHideSel) {
    hudHideSel.value = String(state.hudAutoHideSec || 0);
    hudHideSel.onchange = () => setHudAutoHideSec(Number(hudHideSel.value));
  }
  const bdDens = $('backdropDensitySlider');
  if (bdDens) {
    paintRange(bdDens);
    bdDens.oninput = () => {
      paintRange(bdDens);
      const v = setBackdropDensity(Number(bdDens.value));
      setText($('backdropDensityVal'), `${Math.round(v * 100)}%`);
    };
  }
  const bdOp = $('backdropOpacitySlider');
  if (bdOp) {
    paintRange(bdOp);
    bdOp.oninput = () => {
      paintRange(bdOp);
      const v = setBackdropOpacity(Number(bdOp.value));
      setText($('backdropOpacityVal'), `${Math.round(v * 100)}%`);
    };
  }
  const bindBalSlider = (id, valId, key, fmt) => {
    const sl = $(id);
    if (!sl) return;
    paintRange(sl);
    sl.oninput = () => {
      paintRange(sl);
      const next = applyCustomBallistics({ [key]: Number(sl.value) }, { silent: true });
      setText($(valId), fmt(next[key]));
    };
  };
  bindBalSlider('balAtkSlider', 'balAtkVal', 'attackSpeed', (v) => `${v.toFixed(2)}×`);
  bindBalSlider('balRelSlider', 'balRelVal', 'releaseDecay', (v) => `${v.toFixed(2)}×`);
  bindBalSlider('balHoldSlider', 'balHoldVal', 'peakHoldHangMs', (v) => `${Math.round(v)}ms`);
  bindBalSlider('balSnapSlider', 'balSnapVal', 'transientSnapGain', (v) => `${v.toFixed(2)}×`);

  const btnExpProf = $('btnExportStudioProfile');
  if (btnExpProf) btnExpProf.onclick = () => downloadStudioProfileBackup();
  const btnImpProf = $('btnImportStudioProfile');
  const profInput = $('studioProfileFileInput');
  if (btnImpProf && profInput) {
    btnImpProf.onclick = () => profInput.click();
    profInput.onchange = async () => {
      const f = profInput.files?.[0];
      if (f) applyImportedProfilePayload(await f.text());
      profInput.value = '';
    };
  }
  const btnFactoryReset = $('btnFactoryResetStudio');
  if (btnFactoryReset) {
    btnFactoryReset.onclick = () => {
      resetStudioToFactoryDefaults();
      state.shortcutOverrides = {};
      buildShortcutsSheet();
      setBackdropDensity(1.0);
      setBackdropOpacity(1.0);
      setHudAutoHideSec(0);
      applyCustomBallistics(DEFAULT_CUSTOM_BALLISTICS, { silent: true });
      clearAutoEqProfileUI({ silent: true });
      clearRoomEqProfileUI({ silent: true });
      syncUserVariantsFromSdk();
      renderGalleryGrid();
      toast('Factory defaults restored');
    };
  }

  if (isElectron && desktopBridge) {
    desktopBridge.isAlwaysOnTop?.().then((on) => { const el = $('chkPin'); if (el) el.checked = !!on; });
    desktopBridge.getLogin?.().then((on) => { const el = $('chkLogin'); if (el) el.checked = !!on; });
    $('chkPin').onchange = async (e) => {
      const on = await desktopBridge.toggleAlwaysOnTop?.(e.target.checked);
      e.target.checked = !!on;
      toast(on ? 'Pinned Always on Top' : 'Always on Top disabled');
    };
    $('chkGhost').onchange = async (e) => {
      state.ghost = await desktopBridge.setGhostMode?.(e.target.checked);
      toast(state.ghost ? 'Ghost Mode on — press Ctrl+Shift+G to exit' : 'Ghost Mode off');
    };
    $('chkAwake').onchange = (e) => {
      state.keepAwake = e.target.checked;
      store.set(SONORA_STORAGE_KEYS.KEEP_AWAKE, state.keepAwake);
      desktopBridge.keepAwake?.(state.keepAwake);
    };
    $('chkLogin').onchange = async (e) => {
      const on = await desktopBridge.setLogin?.(e.target.checked);
      e.target.checked = !!on;
      toast(on ? 'Sonora will launch at login' : 'Removed from login items');
    };
    const op = $('opacSlider');
    paintRange(op);
    op.oninput = () => {
      const v = Number(op.value);
      $('opacVal').textContent = `${Math.round(v * 100)}%`;
      paintRange(op);
      desktopBridge.setOpacity?.(v);
    };
  }
}

/* ---------------- Performance & VRAM Telemetry HUD ---------------- */
function setPerfHud(on, { silent = false } = {}) {
  state.perfHudOn = !!on;
  store.set(SONORA_STORAGE_KEYS.PERF_HUD, state.perfHudOn);
  DOM.perfHud.classList.toggle('hidden', !state.perfHudOn);
  const chk = $('chkPerfHud');
  if (chk) chk.checked = state.perfHudOn;
  updatePerfHudLabels();
  if (!silent) toast(state.perfHudOn ? 'Performance HUD enabled' : 'Performance HUD hidden');
}

let _lastPerfGpuClass = '';

function updatePerfHudLabels() {
  const p = activePreset;
  const baseName = p.engine === 'cinema3d' ? 'Cinema 3D HDR'
    : p.engine === 'webgl' ? 'WebGL 3D'
    : p.category === 'Hardware Decks' ? 'Hardware VFD'
    : p.engine === 'canvas' ? 'Studio 2D' : 'audioMotion';
  const threadTag = audio.workletActive
    ? (audio.highRateTelemetry ? 'Worklet 375Hz + SIMD' : 'Worklet + SIMD')
    : (wasmDsp.active ? 'Rust SIMD' : 'JS');
  setText(DOM.perfEngine, `${baseName} · ${threadTag}`);

  if (cinemaEngine.isMounted) {
    const tel = cinemaEngine.getTelemetry();
    setText(DOM.perfGpu, `Cinema 3D GPU: ${tel.calls} calls · ${(tel.triangles / 1000).toFixed(0)}k tris`);
    if (_lastPerfGpuClass !== 'perf-active-gpu') {
      _lastPerfGpuClass = 'perf-active-gpu';
      DOM.perfGpu.className = 'perf-active-gpu';
    }
  } else if (webglEngine.isMounted) {
    setText(DOM.perfGpu, `3D GPU: Active (${state.glQuality}×)`);
    if (_lastPerfGpuClass !== 'perf-active-gpu') {
      _lastPerfGpuClass = 'perf-active-gpu';
      DOM.perfGpu.className = 'perf-active-gpu';
    }
  } else {
    setText(DOM.perfGpu, '3D GPU: Dormant (0 MB)');
    if (_lastPerfGpuClass !== 'perf-dormant') {
      _lastPerfGpuClass = 'perf-dormant';
      DOM.perfGpu.className = 'perf-dormant';
    }
  }
}

/* ---------------- Parametric EQ & Mastering Rack (#tuningConsole) ---------------- */
const tcEqCanvas = $('tcEqCanvas');
const tcEqCtx = tcEqCanvas ? tcEqCanvas.getContext('2d') : null;
let _popoutRtaBuf = null;
let tcEqController = null;
function initEqCanvasController() {
  if (tcEqController || !tcEqCanvas) return tcEqController;
  tcEqController = createEqCanvasController(tcEqCanvas, {
    mode: state.tcEqTab === 'peq4' ? 'peq4' : 'eq5',
    getState: () => ({
      eqFreqs: state.eqFreqs,
      eqGains: state.eqGains,
      eqQs: state.eqQs,
      parametricEq4: state.parametricEq4,
      eqBypass: state.eqBypass,
      masterBypass: state.masterBypass,
      calEqProfile: state.calEqProfile,
      calEqBypass: state.calEqBypass,
      dbfb: state.dbfb,
      dsee: state.dsee,
      limiterCeiling: state.limiterCeiling,
    }),
    onMidiLearnCheck: (idx) => {
      if (!midi.learnModeActive) return false;
      midi.armTarget?.(`eq${idx}`);
      syncMidiLearnUI();
      toast(`MIDI Learn: Move a hardware knob for ${midi.bindings[`eq${idx}`]?.label || `EQ Band ${idx + 1}`}`);
      return true;
    },
    onBandChange: ({ mode, index, freq, gainDb, q }) => {
      if (mode === 'peq4') {
        setParametricBand(index, { freq, gainDb, q });
        buildTcPeq4();
      } else {
        setEqBandValue(index, gainDb, freq, q);
      }
      if (!_applyingRemoteSync) broadcastConsoleState('eq-canvas');
    },
    onBandReset: ({ mode, index, freq, gainDb, q }) => {
      if (mode === 'peq4') {
        setParametricBand(index, { freq, gainDb, q });
        buildTcPeq4();
      } else {
        setEqBandValue(index, gainDb, freq, q);
      }
      if (!_applyingRemoteSync) broadcastConsoleState('eq-canvas');
    },
    onLimiterChange: (ceilDb) => {
      setLimiterCeiling(ceilDb, { silent: true });
      if (!_applyingRemoteSync) broadcastConsoleState('eq-canvas');
    },
    onReadout: (text) => setText($('tcActiveBandReadout'), text),
  });
  return tcEqController;
}
const TC_MIN_LOG = Math.log10(24);
const TC_SPAN_LOG = Math.log10(20000) - TC_MIN_LOG;
const TC_BAND_COLORS = ['#fb7185', '#f59e0b', '#fbbf24', '#2dd4bf', '#38bdf8'];

// Precomputed log-frequency & log2 LUTs for zero-Math.pow / zero-Math.log2 per-frame curve rendering
const TC_GRAPH_HZ_88 = new Float32Array(89);
for (let i = 0; i <= 88; i++) TC_GRAPH_HZ_88[i] = Math.pow(10, TC_MIN_LOG + (i / 88) * TC_SPAN_LOG);
const TC_GRAPH_HZ_96 = new Float32Array(97);
const TC_GRAPH_LOG2_96 = new Float32Array(97);
for (let i = 0; i <= 96; i++) {
  const hz = Math.pow(10, TC_MIN_LOG + (i / 96) * TC_SPAN_LOG);
  TC_GRAPH_HZ_96[i] = hz;
  TC_GRAPH_LOG2_96[i] = Math.log2(hz);
}
const TC_LOG2_58 = Math.log2(58);
const TC_LOG2_10500 = Math.log2(10500);
const tcBandLog2 = new Float32Array(5);

let tcDragBand = -1;
let tcHoverBand = -1;
let tcDragLimiter = false;
let tcHoverLimiter = false;

function tcCeilToY(db, h) {
  return 8 + (Math.max(0, Math.min(36, -db)) / 36) * (h - 16);
}
function tcYToCeil(y, h) {
  const norm = Math.max(0, Math.min(1, (y - 8) / Math.max(1, h - 16)));
  return Math.round((-norm * 36) * 2) / 2;
}

function setMasterBypass(bypass, { silent = false } = {}) {
  state.masterBypass = audio.setMasterBypass(bypass);
  $('btnMasterAB')?.classList.toggle('active', state.masterBypass);
  $('btnTcBypass')?.classList.toggle('active', state.masterBypass);
  updateInlineDspStatusPill();
  syncDeckDspState();
  pushDesktopDspState();
  if (!silent) {
    toast(state.masterBypass ? 'A/B Compare: DRY UNCOLORED SIGNAL' : 'A/B Compare: EQ & DSP ACTIVE');
  }
}

function toggleTuningConsole(force) {
  state.tuningOpen = typeof force === 'boolean' ? force : !state.tuningOpen;
  if (state.tuningOpen && !isPopoutConsole && state.soundfieldConsoleOpen) {
    toggleSoundfieldConsole(false);
  }
  $('tuningConsole')?.classList.toggle('hidden', !state.tuningOpen);
  $('btnStudioConsole')?.classList.toggle('active', state.tuningOpen);
  syncHeavyAudioConsumers();
  if (state.tuningOpen) {
    initEqCanvasController();
    tcEqController?.resize?.();
    renderStudioScenesBar();
    syncTuningConsoleUI();
    wake();
  }
}

function setTapeDrive(val, { silent = true } = {}) {
  state.tapeDrive = audio.setTapeDrive(val);
  store.set(SONORA_STORAGE_KEYS.TAPE_DRIVE, state.tapeDrive);
  const sl = $('tcTapeDrive');
  if (sl) { sl.value = state.tapeDrive; paintRange(sl); }
  setText($('tcTapeVal'), `${Math.round(state.tapeDrive * 100)}%`);
  syncDspSafetyBadge();
  if (!silent) toast(`Analog Tape Drive: ${Math.round(state.tapeDrive * 100)}%`);
}

function setDelayMix(val, { silent = true } = {}) {
  state.delayMix = audio.setDelayMix(val);
  store.set(SONORA_STORAGE_KEYS.DELAY_MIX, state.delayMix);
  const sl = $('tcDelayMix');
  if (sl) { sl.value = state.delayMix; paintRange(sl); }
  setText($('tcDelayMixVal'), `${Math.round(state.delayMix * 100)}%`);
  syncDspSafetyBadge();
  if (!silent) toast(`Stereo Echo Mix: ${Math.round(state.delayMix * 100)}%`);
}

function setDelayTime(val, { silent = true } = {}) {
  state.delayTime = audio.setDelayTime(val);
  store.set(SONORA_STORAGE_KEYS.DELAY_TIME, state.delayTime);
  const sl = $('tcDelayTime');
  if (sl) { sl.value = state.delayTime; paintRange(sl); }
  setText($('tcDelayTimeVal'), `${Math.round(state.delayTime * 1000)}ms`);
  if (!silent) toast(`Echo Time: ${Math.round(state.delayTime * 1000)} ms`);
}

function setStereoWidth(val, { silent = true } = {}) {
  state.stereoWidth = audio.setStereoWidth(val);
  store.set(SONORA_STORAGE_KEYS.STEREO_WIDTH, state.stereoWidth);
  const sl = $('tcStereoWidth');
  if (sl) { sl.value = state.stereoWidth; paintRange(sl); }
  setText($('tcWidthVal'), `${Math.round(state.stereoWidth * 100)}%`);
  syncDspSafetyBadge();
  if (!silent) toast(`M/S Stereo Width: ${Math.round(state.stereoWidth * 100)}%`);
}

function setLimiterCeiling(db, { silent = true } = {}) {
  state.limiterCeiling = audio.setLimiterCeiling(db);
  store.set(SONORA_STORAGE_KEYS.LIMITER_CEILING, state.limiterCeiling);
  const sl = $('tcCeiling');
  if (sl) { sl.value = state.limiterCeiling; paintRange(sl); }
  setText($('tcCeilingVal'), `${state.limiterCeiling.toFixed(1)}dB`);
  if (!silent) toast(`Limiter Ceiling: ${state.limiterCeiling.toFixed(1)} dB`);
  if (state.tuningOpen && (isPopoutConsole || state.deterministicFrozen)) {
    renderTuningConsoleGraph(null, { skipTelemetry: true });
  }
}

function applyChainSnapshot(snap) {
  if (!snap) return;
  if (state.masterBypass) setMasterBypass(false, { silent: true });
  snap.gains.forEach((db, i) => setEqBandValue(i, db, snap.freqs?.[i] ?? EQ_BANDS[i].freq, snap.qs?.[i] ?? EQ_BANDS[i].q));
  setDBFB(!!snap.dbfb, { silent: true });
  setDSEE(!!snap.dsee, { silent: true });
  setSoundfield(snap.sf || 'off', { silent: true });
  setSoundfieldMix(snap.sfMix ?? 0.32, { silent: true });
  setRoomSize(snap.roomSize ?? 0.5, { silent: true });
  setTapeDrive(snap.tape ?? 0, { silent: true });
  setDelayMix(snap.delay ?? 0, { silent: true });
  setDelayTime(snap.delayTime ?? 0.34, { silent: true });
  setStereoWidth(snap.width ?? 1.0, { silent: true });
  setLimiterCeiling(snap.ceiling ?? -1.5, { silent: true });
  setLimiterAutoMakeup(!!snap.makeup, { silent: true });
  syncTuningConsoleUI();
  toast(`Mastering Chain: ${snap.name}`);
}

async function saveChainSnapshot() {
  const name = await askStudioName('Save Mastering & DSP Chain', `Custom Chain ${state.chainSnapshots.length + 1}`);
  if (!name) return;
  const snap = {
    id: `snap-${Date.now()}`,
    name,
    gains: [...state.eqGains],
    freqs: [...state.eqFreqs],
    qs: [...state.eqQs],
    dbfb: state.dbfb,
    dsee: state.dsee,
    sf: state.soundfield,
    sfMix: state.soundfieldMix,
    roomSize: state.roomSize,
    tape: state.tapeDrive,
    delay: state.delayMix,
    delayTime: state.delayTime,
    width: state.stereoWidth,
    ceiling: state.limiterCeiling,
    makeup: state.limiterMakeup,
  };
  state.chainSnapshots.push(snap);
  store.set(SONORA_STORAGE_KEYS.CHAIN_SNAPSHOTS, state.chainSnapshots);
  syncTuningConsoleUI();
  toast(`Saved Chain "${snap.name}"`);
}

function syncTuningConsoleUI() {
  const sfHost = $('tcSfPills');
  const curSfNorm = normalizeSoundfieldMode(state.soundfield);
  if (sfHost) {
    sfHost.innerHTML = SOUNDFIELD_PRESETS.map((m) => {
      const mNorm = normalizeSoundfieldMode(m.id);
      const label = m.id === 'direct' ? 'Direct' : (m.shortLabel ? m.shortLabel[0] + m.shortLabel.slice(1).toLowerCase() : escHtml(m.name.split(' ')[0]));
      return `<button class="mini-pill ${mNorm === curSfNorm ? 'active' : ''}" data-tcsf="${m.canonicalId || m.id}" title="${escHtml(m.desc)}">${label}</button>`;
    }).join('');
    sfHost.querySelectorAll('button').forEach((b) => {
      b.onclick = () => { setSoundfield(b.dataset.tcsf); syncTuningConsoleUI(); };
    });
  }

  const snapHost = $('tcChainSnapshots');
  if (snapHost) {
    snapHost.innerHTML = state.chainSnapshots.map((s, idx) =>
      `<button class="mini-pill" data-snap="${idx}" title="${idx >= 4 ? 'Click to recall · Shift+Click to delete' : 'Click to recall factory chain'}">${escHtml(s.name)}</button>`
    ).join('');
    snapHost.querySelectorAll('button').forEach((b) => {
      const idx = Number(b.dataset.snap);
      b.onclick = (e) => {
        if (e.shiftKey && idx >= 4) {
          const removed = state.chainSnapshots.splice(idx, 1)[0];
          store.set(SONORA_STORAGE_KEYS.CHAIN_SNAPSHOTS, state.chainSnapshots);
          syncTuningConsoleUI();
          if (removed) toast(`Deleted Chain "${removed.name}"`);
          return;
        }
        applyChainSnapshot(state.chainSnapshots[idx]);
      };
    });
  }

  setTcEqTab(state.tcEqTab || 'eq5');
  buildTcGeq10();
  buildTcPeq4();

  const sfMix = $('tcSfMix');
  if (sfMix) { sfMix.value = state.soundfieldMix; paintRange(sfMix); setText($('tcSfMixVal'), `${Math.round(state.soundfieldMix * 100)}%`); }
  const rSize = $('tcRoomSize');
  if (rSize) { rSize.value = state.roomSize; paintRange(rSize); setText($('tcRoomSizeVal'), `${Math.round(state.roomSize * 100)}%`); }
  const dMix = $('tcDelayMix');
  if (dMix) { dMix.value = state.delayMix; paintRange(dMix); setText($('tcDelayMixVal'), `${Math.round(state.delayMix * 100)}%`); }
  const dTime = $('tcDelayTime');
  if (dTime) { dTime.value = state.delayTime; paintRange(dTime); setText($('tcDelayTimeVal'), `${Math.round(state.delayTime * 1000)}ms`); }
  const dbfbAmt = $('tcDbfbAmount');
  if (dbfbAmt) { dbfbAmt.value = state.dbfbAmount; paintRange(dbfbAmt); setText($('tcDbfbAmountVal'), `${Math.round(state.dbfbAmount * 100)}%`); }
  const tDrv = $('tcTapeDrive');
  if (tDrv) { tDrv.value = state.tapeDrive; paintRange(tDrv); setText($('tcTapeVal'), `${Math.round(state.tapeDrive * 100)}%`); }
  const sWid = $('tcStereoWidth');
  if (sWid) { sWid.value = state.stereoWidth; paintRange(sWid); setText($('tcWidthVal'), `${Math.round(state.stereoWidth * 100)}%`); }
  const ceil = $('tcCeiling');
  if (ceil) { ceil.value = Math.min(-0.2, state.limiterCeiling); paintRange(ceil); setText($('tcCeilingVal'), `${Math.min(-0.2, state.limiterCeiling).toFixed(1)}dB`); }
  $('btnAutoMakeup')?.classList.toggle('active', state.limiterMakeup);

  setText($('tcDspBadge'), audio.masteringWorkletActive
    ? 'AudioWorklet · Float64 10+4 EQ · -0.2 dBTP'
    : (audio.workletActive
      ? 'WebAudio Fallback + SIMD128 · 4× True Peak'
      : 'WebAudio Fallback · Float32 · 4× True Peak'));
  syncAutoEqUI();
  syncCrossfeedUI();
  syncMidiLearnUI();
  renderPresetMacrosUI();
  renderTuningConsoleGraph(null, { skipTelemetry: true });
}

const TC_GRID_HZ = [60, 250, 1000, 4000, 12000];
const TC_BAND_GLOW_COLORS = ['#fb718538', '#f59e0b38', '#fbbf2438', '#2dd4bf38', '#38bdf838'];
let _lastTcPeakWarn = null;
let _lastTcGrTenths = -1;
let _lastTcLufsMTenths = -9999;
let _lastTcLufsSTenths = -9999;
let _lastTcLufsITenths = -9999;
let _lastTcLraTenths = -1;
let _lastTcTruePeakTenths = -9999;
let _lastTcCorrHundredths = -999;
let _lastTcCrestTenths = -1;
let _lastTcBpmKeyStr = '';

function renderTuningConsoleGraph(data, { skipTelemetry = false } = {}) {
  if (!state.tuningOpen || !tcEqCtx || !tcEqCanvas) return;
  const d = data || {};
  const w = tcEqCanvas.width;
  const h = tcEqCanvas.height;
  const ctx = tcEqCtx;
  const isLight = isLightTheme();
  ctx.clearRect(0, 0, w, h);

  if (state.tcEqTab !== 'geq10') {
    const ctrl = initEqCanvasController();
    ctrl?.render(state, d, { isLight: isLightTheme(), dtSec: 1 / 60 });
  }

  if (!skipTelemetry) {
    const gr = Math.min(18, Math.abs(d.gainReduction || 0));
    setStyle(DOM.tcGrFill, 'transform', scaleXStr(gr / 14));
    const grTenths = gr > 0.05 ? Math.round(gr * 10) : 0;
    if (grTenths !== _lastTcGrTenths) {
      _lastTcGrTenths = grTenths;
      setText(DOM.tcGrVal, grTenths > 0 ? `-${(grTenths * 0.1).toFixed(1)} dB` : '0.0 dB');
    }
    const mT = d.lufsM > -69.5 ? Math.round(d.lufsM * 10) : -999;
    if (mT !== _lastTcLufsMTenths) {
      _lastTcLufsMTenths = mT;
      setText(DOM.tcLufsM, mT > -999 ? (mT * 0.1).toFixed(1) : '-∞');
    }
    const sT = d.lufsS > -69.5 ? Math.round(d.lufsS * 10) : -999;
    if (sT !== _lastTcLufsSTenths) {
      _lastTcLufsSTenths = sT;
      setText(DOM.tcLufsS, sT > -999 ? (sT * 0.1).toFixed(1) : '-∞');
    }
    const iT = d.lufsI > -69.5 ? Math.round(d.lufsI * 10) : -999;
    if (iT !== _lastTcLufsITenths) {
      _lastTcLufsITenths = iT;
      setText(DOM.tcLufsI, iT > -999 ? (iT * 0.1).toFixed(1) : '-∞');
    }
    const lraT = Math.round((d.lra || 0) * 10);
    if (lraT !== _lastTcLraTenths) {
      _lastTcLraTenths = lraT;
      setText(DOM.tcLra, (lraT * 0.1).toFixed(1));
    }
    const tpT = d.truePeak > -80 ? Math.round(d.truePeak * 10) : -999;
    if (tpT !== _lastTcTruePeakTenths) {
      _lastTcTruePeakTenths = tpT;
      setText(DOM.tcTruePeak, tpT > -999 ? (tpT * 0.1).toFixed(1) : '-∞');
    }
    const warn = d.truePeak > -1.0;
    if (DOM.tcTruePeak && warn !== _lastTcPeakWarn) {
      _lastTcPeakWarn = warn;
      DOM.tcTruePeak.classList.toggle('warn', warn);
    }
    const corrRaw = Number.isFinite(d.r128?.correlation)
      ? d.r128.correlation
      : (Number.isFinite(d.correlation) ? d.correlation : 0);
    const corrH = Math.round(Math.max(-1, Math.min(1, corrRaw)) * 100);
    if (corrH !== _lastTcCorrHundredths) {
      _lastTcCorrHundredths = corrH;
      setText(DOM.tcCorr, `${corrH >= 0 ? '+' : ''}${(corrH * 0.01).toFixed(2)}`);
    }
    const crestRaw = Number.isFinite(d.r128?.crestDb)
      ? d.r128.crestDb
      : (Number.isFinite(d.crestDb) ? d.crestDb : 0);
    const crestT = Math.max(0, Math.round(crestRaw * 10));
    if (crestT !== _lastTcCrestTenths) {
      _lastTcCrestTenths = crestT;
      setText(DOM.tcCrest, (crestT * 0.1).toFixed(1));
    }
    const bpmVal = Number(d.bpm || 0);
    const bpmLbl = bpmVal > 30 ? String(Math.round(bpmVal)) : '—';
    const keyLbl = d.keyName || '—';
    const bkStr = `${bpmLbl} · ${keyLbl}`;
    if (bkStr !== _lastTcBpmKeyStr) {
      _lastTcBpmKeyStr = bkStr;
      setText(DOM.tcBpmKey, bkStr);
    }
  }
}

/* ---------------- Instant Command Palette (Ctrl+K / ⌘K) ---------------- */
let cmdFiltered = [];
let cmdIndex = 0;

function getCommandEntries() {
  const list = [
    { label: 'Capture System / Desktop Audio', kind: 'Audio Input', run: () => triggerQuickSystemCapture() },
    { label: 'Open Audio Input & Capture Hub (Choose App, Tab, Loopback, Mic)', kind: 'Audio Input', run: () => openSourceModal() },
    { label: 'Browse Car Audio Receivers, OEL Video Decks & EQs', kind: 'Car Audio & EQs', run: () => openGallery('Car Audio & EQs') },
    { label: 'Theme: Obsidian Dark Studio', kind: 'Appearance', run: () => setTheme('dark') },
    { label: 'Theme: Porcelain Light Studio', kind: 'Appearance', run: () => setTheme('light') },
    { label: 'Theme: Aero Night Glass (Dark Frutiger Aero)', kind: 'Appearance', run: () => setTheme('aero-dark') },
    { label: 'Theme: Aero Aqua Sky (Light Frutiger Aero)', kind: 'Appearance', run: () => setTheme('aero-light') },
    { label: 'Pro-Q: Toggle Mid / Side Dual Spectrum Overlay', kind: 'Mastering', run: () => setProqMsOverlay(!state.proqMsOverlay) },
    { label: 'Pro-Q: Toggle 0 dB Peak Normalize Scale', kind: 'Mastering', run: () => setProqNormalize(!state.proqNormalize) },
    { label: 'Set Motion Engine: 240 FPS Ultra-Smooth (375Hz Quantum)', kind: 'Motion Engine', run: () => setTargetFps(240) },
    { label: 'Set Motion Engine: Auto Native VSync (60–240Hz+)', kind: 'Motion Engine', run: () => setTargetFps(0) },
    { label: 'Ballistics: Fast Transient (21ms Multi-Res Snap)', kind: 'Ballistics', run: () => setBallistics('fast') },
    { label: 'Ballistics: Precision Mastering', kind: 'Ballistics', run: () => setBallistics('precision') },
    { label: 'Ballistics: Classic Analog Meter Inertia', kind: 'Ballistics', run: () => setBallistics('analog') },
    { label: 'Toggle Limiter Auto-Makeup Slam (Audible Ceiling Drive)', kind: 'Mastering', run: () => setLimiterAutoMakeup(!state.limiterMakeup) },
    { label: 'Play -3 dB/oct Pink Noise RTA Calibration', kind: 'Test Signal', run: () => { audio.startSynth('pink'); dismissEmptyCue(); } },
    { label: 'Play 1.00 kHz Reference Sine Tone', kind: 'Test Signal', run: () => { audio.startSynth('tone1k'); dismissEmptyCue(); } },
    { label: 'Play Nocturne Ambient Synth', kind: 'Test Signal', run: () => { audio.startSynth('nocturne'); dismissEmptyCue(); } },
  ];
  const cmdPool = dedupeAndRankUpgrades(allPresets(), { includeArchive: false, query: '' });
  cmdPool.forEach((p) => {
    const alias = PRESET_SEARCH_ALIASES[p.id] ? ` ${PRESET_SEARCH_ALIASES[p.id]}` : '';
    list.push({
      label: `${p.name} — ${p.tag}`,
      searchText: `${p.name} ${p.tag || ''} ${p.category || ''} ${p.engineBadge || ''} ${p.id}${alias}`.toLowerCase(),
      kind: p.engineBadge || p.category,
      run: () => applyPreset(p.id),
    });
  });
  UI_SHELLS.forEach((s) => {
    list.push({
      label: `Workspace: ${s.name} — ${s.desc}`,
      kind: 'Layout',
      run: () => setUIShell(s.id),
    });
  });
  SOUNDFIELD_PRESETS.forEach((sf) => {
    list.push({
      label: `Acoustic Space: ${sf.name} — ${sf.desc}`,
      kind: 'DSP',
      run: () => setSoundfield(sf.canonicalId || sf.id),
    });
  });
  state.chainSnapshots.forEach((snap) => {
    list.push({
      label: `Mastering Chain: ${snap.name}`,
      kind: 'Chain',
      run: () => applyChainSnapshot(snap),
    });
  });
  list.push(
    { label: 'Toggle Mastering EQ & DSP Rack (Shift+E)', kind: 'DSP', run: () => toggleTuningConsole() },
    { label: 'Open True-Stereo Soundfield Console (Shift+C)', kind: 'DSP', run: () => toggleSoundfieldConsole(true) },
    { label: 'Render Profile: Reference Unleashed (Native 5K · 4× MSAA · Ultra CFD)', kind: '3D Engine', run: () => setRenderProfile('reference-unleashed') },
    { label: 'Render Profile: CI Software', kind: '3D Engine', run: () => setRenderProfile('ci-software') },
    { label: 'Master A/B Compare: Delay-Matched Dry vs Processed (A)', kind: 'Mastering', run: () => setMasterBypass(!state.masterBypass) },
    { label: 'Reset EBU R128 Loudness, LRA & 4× True Peak', kind: 'Metering', run: () => { audio.resetPeakHold(); audio.resetLoudness(); toast('Reset EBU R128 Loudness & 4× True Peak'); } },
    { label: 'Toggle Hardware Deck Faceplate Controls (H)', kind: 'Hardware Deck', run: () => setDeckPanel(!state.deckControls) },
    { label: 'Unload 3D GPU Engine & Free VRAM', kind: 'Performance', run: unload3DEngine },
    { label: 'Freeze / Unfreeze Spectrum Reference Curve (X)', kind: 'Mastering', run: toggleFreeze },
    { label: 'Toggle Dark / Porcelain Light Studio (L)', kind: 'System', run: () => setTheme(state.theme === 'light' ? 'dark' : 'light') },
    { label: 'Toggle Live FPS & GPU HUD (P)', kind: 'System', run: () => setPerfHud(!state.perfHudOn) },
    { label: 'Save Clean PNG Snapshot (S)', kind: 'Capture', run: takeSnapshot },
    { label: 'Quick 5K Snapshot (Shift+V)', kind: 'Capture', run: takeSnapshot },
    { label: 'Record Wet A/V Loop (Ctrl+Shift+V)', kind: 'Capture', run: toggleVideoRecord },
  );
  return list;
}

function applyEqPresetByKey(key) {
  const preset = EQ_PRESETS[key];
  if (!preset) return;
  state.eqPreset = key;
  state.eqGains = [...preset.gains];
  state.eqFreqs = EQ_BANDS.map((b) => b.freq);
  state.eqQs = EQ_BANDS.map((b) => b.q);
  store.set(SONORA_STORAGE_KEYS.EQ_PRESET, key);
  store.set(SONORA_STORAGE_KEYS.EQ_GAINS, state.eqGains);
  store.set(SONORA_STORAGE_KEYS.EQ_FREQS, state.eqFreqs);
  store.set(SONORA_STORAGE_KEYS.EQ_QS, state.eqQs);
  state.eqGains.forEach((db, i) => {
    audio.setEqGain(i, db);
    audio.setEqFreq(i, state.eqFreqs[i]);
    audio.setEqQ(i, state.eqQs[i]);
    const sl = document.querySelector(`#eqBank input[data-eq="${i}"]`);
    if (sl) { sl.value = db; paintRange(sl); }
    const lbl = $(`eqDb${i}`);
    if (lbl) lbl.textContent = `${db > 0 ? '+' : ''}${db.toFixed(1)}`;
    const flbl = document.querySelectorAll('#eqBank .eq-freq')[i];
    if (flbl) flbl.textContent = EQ_BANDS[i].label;
  });
  syncEqPresetPills();
  toast(`EQ: ${preset.name}`);
}

function openCmdPalette() {
  $('cmdOverlay').classList.add('open');
  const inp = $('cmdInput');
  inp.value = '';
  cmdIndex = 0;
  renderCmdList('');
  setTimeout(() => inp.focus(), 20);
  wake();
}

function closeCmdPalette() {
  $('cmdOverlay').classList.remove('open');
  $('cmdInput').blur();
  wake();
}

function renderCmdList(query) {
  const q = query.trim().toLowerCase();
  const entries = getCommandEntries();
  cmdFiltered = (q
    ? entries.filter((e) => (e.searchText || `${e.label} ${e.kind}`.toLowerCase()).includes(q))
    : entries
  ).slice(0, 30);
  cmdIndex = Math.min(cmdIndex, Math.max(0, cmdFiltered.length - 1));

  const host = $('cmdList');
  host.innerHTML = '';
  if (!cmdFiltered.length) {
    host.innerHTML = '<div style="padding:18px;text-align:center;color:var(--fg-muted);font-size:12.5px">No matching commands</div>';
    return;
  }

  cmdFiltered.forEach((item, i) => {
    const btn = document.createElement('button');
    btn.className = 'cmd-item' + (i === cmdIndex ? ' selected' : '');
    btn.innerHTML = `<span>${escHtml(item.label)}</span><span class="cmd-kind">${escHtml(item.kind)}</span>`;
    btn.onclick = () => {
      closeCmdPalette();
      item.run();
    };
    host.appendChild(btn);
  });
}

/* ---------------- Custom Preset Save / Import / Export ---------------- */
async function saveCustomPreset() {
  const cur = presetById(state.presetId);
  if (cur.engine !== 'am') {
    toast('Custom parameter saving applies to Spectrum analyzers');
    return;
  }
  const name = await askStudioName('Save Custom Spectrum Preset', `${cur.name} Custom`);
  if (!name) return;
  const custom = {
    id: `user-${Date.now()}`,
    name,
    category: cur.category,
    tag: 'Custom user calibration',
    engine: 'am',
    accent: cur.accent,
    palette: cur.palette,
    previewType: cur.previewType,
    options: optionsFor(cur),
  };
  state.userPresets.push(custom);
  store.set(SONORA_STORAGE_KEYS.USER_PRESETS, state.userPresets);
  renderGalleryGrid();
  applyPreset(custom.id, { silent: true });
  toast(`Saved "${custom.name}"`);
}

function exportPresetsJson() {
  const payload = {
    app: 'Sonora — Audio Spectrum Studio',
    version: '5.0.0',
    favorites: state.favorites,
    overrides: state.overrides,
    userPresets: state.userPresets,
    chainSnapshots: state.chainSnapshots,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'sonora-studio-presets.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('Exported presets & chains JSON');
}

function importPresetsJson(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result));
      if (Array.isArray(data.userPresets)) {
        state.userPresets = [...state.userPresets, ...data.userPresets];
        store.set(SONORA_STORAGE_KEYS.USER_PRESETS, state.userPresets);
      }
      if (data.overrides && typeof data.overrides === 'object') {
        state.overrides = { ...state.overrides, ...data.overrides };
        store.set(SONORA_STORAGE_KEYS.OVERRIDES, state.overrides);
      }
      if (Array.isArray(data.favorites)) {
        state.favorites = Array.from(new Set([...state.favorites, ...data.favorites.map(normalizePresetId)]));
        store.set(SONORA_STORAGE_KEYS.FAVORITES, state.favorites);
      }
      if (Array.isArray(data.chainSnapshots) && data.chainSnapshots.length) {
        const existingIds = new Set(state.chainSnapshots.map((s) => s.id));
        for (const s of data.chainSnapshots) {
          if (s && s.name && Array.isArray(s.gains) && !existingIds.has(s.id)) {
            state.chainSnapshots.push(s);
          }
        }
        store.set(SONORA_STORAGE_KEYS.CHAIN_SNAPSHOTS, state.chainSnapshots);
        syncTuningConsoleUI();
      }
      renderGalleryGrid();
      toast('Imported studio presets & chains');
    } catch {
      toast('Invalid preset JSON file');
    }
  };
  reader.readAsText(file);
}

/* ---------------- Clean PNG Snapshot & 60fps WebM Video Capture ---------------- */
function getActiveCanvas() {
  const p = activePreset;
  if (p.engine === 'cinema3d' && cinemaEngine.isMounted && cinemaEngine.canvas) return cinemaEngine.canvas;
  if (p.engine === 'webgl' && webglEngine.isMounted && webglEngine.canvas) return webglEngine.canvas;
  if (p.engine === 'canvas') return DOM.stageCanvas;
  return DOM.stageAM.querySelector('canvas');
}

async function takeSnapshot() {
  const srcCanvas = getActiveCanvas();
  if (!srcCanvas || srcCanvas.width <= 1) return null;
  document.body.classList.add('capture-clean-frame');
  let dataUrl = '';
  try {
    if (activePreset.engine === 'cinema3d' && cinemaEngine.isMounted) {
      cinemaEngine.renderForSnapshot();
    } else if (activePreset.engine === 'webgl' && webglEngine.isMounted) {
      webglEngine.renderForSnapshot();
    }

    const out = document.createElement('canvas');
    out.width = srcCanvas.width;
    out.height = srcCanvas.height;
    const ctx = out.getContext('2d');
    ctx.fillStyle = state.theme === 'aero-light'
      ? '#e3f3fc'
      : state.theme === 'aero-dark'
        ? '#04111f'
        : isLightTheme()
          ? '#f3f5f8'
          : '#07090d';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(srcCanvas, 0, 0);
    dataUrl = out.toDataURL('image/png');
  } finally {
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    document.body.classList.remove('capture-clean-frame');
  }

  if (desktopBridge?.screenshot) {
    const res = await desktopBridge.screenshot(dataUrl);
    if (res?.saved) toast('Saved clean PNG snapshot');
  } else {
    const a = document.createElement('a');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    a.href = dataUrl;
    a.download = `Sonora-${state.presetId}-${stamp}.png`;
    a.click();
    toast('Downloaded clean PNG snapshot');
  }
  return { width: srcCanvas.width, height: srcCanvas.height, dataUrl };
}

const wetCaptureRecorder = new WetCaptureRecorder({
  audioEngine: audio,
  inlineDsp: audio.inlineDsp,
  fps: 60,
  onTick: (elapsedSec, loopSec) => {
    const sec = Math.floor(elapsedSec);
    setText($('recTimer'), loopSec > 0 ? `${fmtTime(sec)} / ${loopSec}s` : fmtTime(sec));
  },
  onStop: async ({ blob, filename }) => {
    $('recBadge')?.classList.add('hidden');
    const btnWet = $('btnWetRecord');
    if (btnWet) {
      btnWet.classList.remove('recording');
      setText(btnWet, 'Record Wet A/V');
    }
    if (!blob) return;
    if (desktopBridge?.saveVideo) {
      const buf = await blob.arrayBuffer();
      const res = await desktopBridge.saveVideo(buf, filename);
      if (res?.saved) toast('Saved wet-audio 60fps clip');
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      toast('Downloaded wet-audio 60fps clip');
    }
  },
  onError: (err) => {
    $('recBadge')?.classList.add('hidden');
    const btnWet = $('btnWetRecord');
    if (btnWet) {
      btnWet.classList.remove('recording');
      setText(btnWet, 'Record Wet A/V');
    }
    toast(err?.message ? `Capture error: ${err.message}` : 'Could not start wet A/V recording');
  },
});

function toggleVideoRecord() {
  if (wetCaptureRecorder.isRecording()) {
    wetCaptureRecorder.stop();
    return;
  }

  const canvas = getActiveCanvas();
  if (!canvas || typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
    toast('Video recording unavailable in this runtime');
    return;
  }

  const loopSec = Number(state.captureLoopSec) || 0;
  const started = wetCaptureRecorder.start({
    canvas,
    loopSec,
    fps: 60,
    filenamePrefix: `Sonora-${state.presetId}`,
  });
  if (started) {
    $('recBadge')?.classList.remove('hidden');
    setText($('recTimer'), loopSec > 0 ? `0:00 / ${loopSec}s` : '0:00');
    const btnWet = $('btnWetRecord');
    if (btnWet) {
      btnWet.classList.add('recording');
      setText(btnWet, 'Stop Recording');
    }
    toast(loopSec > 0 ? `Recording ${loopSec}s 60fps wet-audio loop…` : 'Recording 60fps wet-audio clip…');
  }
}

/* ---------------- Collapsible Local Reference Track Transport Pill ---------------- */
const _refStateScratch = {
  loaded: false,
  playing: false,
  loop: false,
  currentTime: 0,
  duration: 0,
  progress: 0,
  title: '',
  artist: '',
  album: '',
  displayTitle: '',
  format: '',
  sampleRate: 0,
  bitDepth: 0,
  channels: 0,
  waveformPeaks: null,
  queueLength: 0,
  queueIndex: -1,
  shuffle: false,
  repeatMode: 'off',
  loopA: null,
  loopB: null,
  abLoopActive: false,
};
let _refWaveCtx = null;
let _refWaveDrag = false;
let _refLastSec = -1;
let _refLastDurSec = -1;
let _refLastProgQ = -1;
let _refLastPlaying = null;
let _refLastLoop = null;
let _refLastTitle = '';
let _refLastQueueSig = '';
let _refLastLoopSig = '';
let _refLastShuf = null;
let _refLastRepeat = '';

function formatRefMetaBadge(st) {
  if (!st || !st.loaded) return '—';
  const parts = [];
  if (st.format) parts.push(st.format);
  if (st.sampleRate > 0) parts.push(`${(st.sampleRate / 1000).toFixed(st.sampleRate % 1000 === 0 ? 0 : 1)} kHz`);
  if (st.bitDepth > 0) parts.push(`${st.bitDepth}-bit`);
  return parts.join(' · ') || 'AUDIO';
}

function drawRefWaveform(st) {
  const cvs = $('refWaveCanvas');
  if (!cvs) return;
  if (!_refWaveCtx) _refWaveCtx = cvs.getContext('2d');
  const ctx = _refWaveCtx;
  if (!ctx) return;
  const w = cvs.width;
  const h = cvs.height;
  ctx.clearRect(0, 0, w, h);
  const peaks = st?.waveformPeaks;
  const midY = h * 0.5;
  const prog = Math.max(0, Math.min(1, st?.progress || 0));
  const playX = prog * w;
  const dur = Number(st?.duration) || 0;
  const hasA = dur > 0 && st?.loopA !== null && Number.isFinite(Number(st.loopA));
  const hasB = dur > 0 && st?.loopB !== null && Number.isFinite(Number(st.loopB));
  const ax = hasA ? Math.max(0, Math.min(w, (Number(st.loopA) / dur) * w)) : -1;
  const bx = hasB ? Math.max(0, Math.min(w, (Number(st.loopB) / dur) * w)) : -1;

  if (hasA && hasB && bx > ax) {
    ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.fillRect(ax, 0, bx - ax, h);
  }

  if (!peaks || !peaks.length) {
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(0, midY - 1, w, 2);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(0, midY - 1, playX, 2);
  } else {
    const count = peaks.length;
    const step = w / count;
    const barW = Math.max(1, step - 0.8);
    for (let i = 0; i < count; i++) {
      const x = i * step;
      const amp = Math.max(0.08, Math.min(1, peaks[i] || 0));
      const bh = amp * (h - 4);
      ctx.fillStyle = x <= playX ? '#38bdf8' : 'rgba(226, 232, 240, 0.28)';
      ctx.fillRect(x, midY - bh * 0.5, barW, bh);
    }
  }

  if (hasA) {
    ctx.fillStyle = '#34d399';
    ctx.fillRect(Math.min(w - 2, ax), 0, 2, h);
    ctx.font = 'bold 8px ui-monospace, monospace';
    ctx.fillText('A', Math.min(w - 8, ax + 3), 9);
  }
  if (hasB) {
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(Math.max(0, bx - 2), 0, 2, h);
    ctx.font = 'bold 8px ui-monospace, monospace';
    ctx.fillText('B', Math.max(2, bx - 9), 9);
  }

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(Math.min(w - 2, Math.max(0, playX - 0.75)), 0, 1.5, h);
}

function renderRefQueueList() {
  const host = $('refQueueList');
  if (!host) return;
  const q = audio.getReferenceQueue?.() || { items: [], queueIndex: -1 };
  const items = Array.isArray(q.items) ? q.items : [];
  if (!items.length) {
    host.innerHTML = '<div class="choice-sub" style="padding:6px 4px">Queue empty — drop audio files or click + Add.</div>';
    return;
  }
  host.innerHTML = items.map((item, idx) => {
    const label = item.displayTitle || item.title || item.fileName || `Track ${idx + 1}`;
    const active = idx === q.queueIndex;
    return (
      `<div class="ref-queue-item${active ? ' active' : ''}" data-rq-idx="${idx}">`
      + `<span class="mono muted">${idx + 1}</span>`
      + `<span class="ref-queue-item-name" title="${escHtml(label)}">${escHtml(label)}</span>`
      + `<button type="button" class="ref-queue-item-rm" data-rq-rm="${idx}" title="Remove track" aria-label="Remove ${escHtml(label)}">×</button>`
      + `</div>`
    );
  }).join('');
  host.querySelectorAll('[data-rq-idx]').forEach((row) => {
    row.onclick = async () => {
      const idx = Number(row.dataset.rqIdx);
      await audio.jumpToReferenceTrack?.(idx, { autoPlay: true });
      syncRefTrackPill(true);
    };
  });
  host.querySelectorAll('[data-rq-rm]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.rqRm);
      audio.removeReferenceTrack?.(idx);
      syncRefTrackPill(true);
    };
  });
}

function syncRefTrackPill(force = false) {
  const pill = $('refTrackPill');
  if (!pill) return;
  const st = audio.getReferenceTrackState?.(_refStateScratch);
  if (!st || !st.loaded) {
    pill.classList.add('hidden');
    $('refQueuePopover')?.classList.add('hidden');
    $('btnRefQueueToggle')?.setAttribute('aria-expanded', 'false');
    _refLastTitle = '';
    _refLastQueueSig = '';
    return;
  }
  pill.classList.remove('hidden');
  const title = st.displayTitle || st.title || audio.getReferenceTrackTitle?.() || 'Reference Track';
  if (force || title !== _refLastTitle) {
    _refLastTitle = title;
    setText($('refTrackTitle'), title);
    setText($('refTrackMeta'), formatRefMetaBadge(st));
  }
  const playing = Boolean(st.playing);
  if (force || playing !== _refLastPlaying) {
    _refLastPlaying = playing;
    setText($('btnRefPlay'), playing ? '❚❚' : '▶');
  }
  const loop = Boolean(st.loop);
  if (force || loop !== _refLastLoop) {
    _refLastLoop = loop;
    const btnLoop = $('btnRefLoop');
    if (btnLoop) {
      btnLoop.classList.toggle('active', loop);
      btnLoop.setAttribute('aria-pressed', loop ? 'true' : 'false');
    }
  }
  const shuf = Boolean(st.shuffle);
  if (force || shuf !== _refLastShuf) {
    _refLastShuf = shuf;
    const btnShuf = $('btnRefShuffle');
    if (btnShuf) {
      btnShuf.classList.toggle('active', shuf);
      btnShuf.setAttribute('aria-pressed', shuf ? 'true' : 'false');
    }
  }
  const rep = String(st.repeatMode || 'off');
  if (force || rep !== _refLastRepeat) {
    _refLastRepeat = rep;
    const btnRep = $('btnRefRepeatMode');
    if (btnRep) {
      const label = rep === 'one' ? 'Rep: 1' : rep === 'all' ? 'Rep: All' : 'Rep: Off';
      setText(btnRep, label);
      btnRep.classList.toggle('active', rep !== 'off');
    }
  }
  const loopSig = `${st.loopA ?? ''}:${st.loopB ?? ''}:${st.abLoopActive ? 1 : 0}`;
  const loopChanged = loopSig !== _refLastLoopSig;
  if (force || loopChanged) {
    _refLastLoopSig = loopSig;
    const hasA = st.loopA !== null && Number.isFinite(Number(st.loopA));
    const hasB = st.loopB !== null && Number.isFinite(Number(st.loopB));
    const btnA = $('btnRefLoopA');
    const btnB = $('btnRefLoopB');
    const btnClr = $('btnRefLoopClear');
    if (btnA) {
      btnA.classList.toggle('active', hasA);
      btnA.setAttribute('aria-pressed', hasA ? 'true' : 'false');
    }
    if (btnB) {
      btnB.classList.toggle('active', hasB);
      btnB.setAttribute('aria-pressed', hasB ? 'true' : 'false');
    }
    btnClr?.classList.toggle('hidden', !hasA && !hasB);
  }
  const qLen = Math.max(1, Number(st.queueLength) || 1);
  const qIdx = Math.max(0, Number(st.queueIndex) || 0);
  const qSig = `${qIdx}/${qLen}`;
  if (force || qSig !== _refLastQueueSig) {
    _refLastQueueSig = qSig;
    setText($('btnRefQueueToggle'), `${qIdx + 1}/${qLen}`);
    renderRefQueueList();
  }
  const curSec = Math.max(0, st.currentTime | 0);
  const durSec = Math.max(0, st.duration | 0);
  if (force || curSec !== _refLastSec || durSec !== _refLastDurSec) {
    _refLastSec = curSec;
    _refLastDurSec = durSec;
    setText($('refTimeReadout'), `${fmtTime(curSec)} / ${fmtTime(durSec)}`);
  }
  const progQ = Math.round(Math.max(0, Math.min(1, st.progress || 0)) * 240);
  if (force || progQ !== _refLastProgQ || loopChanged) {
    _refLastProgQ = progQ;
    drawRefWaveform(st);
  }
}

async function handleIncomingAudioFiles(fileList) {
  const files = Array.from(fileList || []).filter(Boolean);
  if (!files.length) return;
  const audioFiles = [];
  for (const f of files) {
    const lowerName = String(f.name || '').toLowerCase();
    if (lowerName.endsWith('.sonora-preset.json')) {
      try {
        const res = importPresetJson(await f.text());
        if (res && res.ok && res.preset) {
          refreshAfterUserVariantChange(res.preset.id);
          toast(`Imported Preset: ${res.preset.name}`);
        } else {
          toast(res?.error || 'Could not import preset JSON');
        }
      } catch {
        toast('Could not read preset file');
      }
      continue;
    }
    if (lowerName.endsWith('.sonora.json')) {
      try {
        applyImportedProfilePayload(await f.text());
      } catch {
        toast('Could not read studio profile file');
      }
      continue;
    }
    if (lowerName.endsWith('.txt')) {
      try {
        const text = await f.text();
        const kind = detectCalibrationTextKind(text);
        const label = String(f.name || 'Calibration').replace(/\.txt$/i, '');
        if (kind === 'rew-room') {
          applyRoomEqProfileText(text, label);
        } else if (kind === 'autoeq') {
          applyAutoEqProfileText(text, label, 'custom');
        } else {
          const roomAttempt = applyRoomEqProfileText(text, label, { silent: true });
          if (!roomAttempt?.ok) {
            applyAutoEqProfileText(text, label, 'custom');
          } else {
            toast(`Room EQ Active: ${roomAttempt.name}`);
          }
        }
      } catch {
        toast('Could not read calibration .txt file');
      }
      continue;
    }
    audioFiles.push(f);
  }
  if (!audioFiles.length) return;
  const supported = audioFiles.filter((f) => isSupportedAudioFile(f));
  if (supported.length > 0 && typeof audio.enqueueReferenceTracks === 'function') {
    try {
      await audio.enqueueReferenceTracks(supported, { autoPlay: true, replace: false });
      syncRefTrackPill(true);
      dismissEmptyCue();
      return;
    } catch {
      // Fall back cleanly to single-track loader or streaming queue element
    }
  }
  const primary = supported[0] || audioFiles[0];
  const extras = audioFiles.filter((f) => f !== primary);
  if (typeof audio.loadReferenceTrack === 'function' && isSupportedAudioFile(primary)) {
    try {
      await audio.loadReferenceTrack(primary, { autoPlay: true });
      if (extras.length) audio.addFiles(extras, false);
      syncRefTrackPill(true);
      dismissEmptyCue();
      return;
    } catch {
      // Fall back cleanly to streaming queue element if decodeAudioData rejects
    }
  }
  audio.addFiles(audioFiles, true);
  syncRefTrackPill(true);
  dismissEmptyCue();
}

/* ---------------- Zero-Alloc Stage Frequency Loupe & Alt+Click Reference Pin ---------------- */
const pointerPos = { x: -1, y: -1, w: 1, h: 1, inside: false };
const loupeNoteScratch = { name: '—', octave: '', cents: 0, midi: -1, label: '—', freq: 0 };
const pinState = { active: false, x: 0, y: 0 };
const MIN_LOG_FREQ = Math.log10(28);
const SPAN_LOG_FREQ = Math.log10(16000) - MIN_LOG_FREQ;

function getStageBounds() {
  if (!stageRect) stageRect = DOM.stageWrap.getBoundingClientRect();
  return stageRect;
}

const loupeResultScratch = { freq: 0, noteLabel: '—', db: -86 };
let _loupeVisible = null;
let _lastLoupeX = -1;
let _lastLoupeY = -1;
let _lastLoupeW = -1;
let _lastLoupeFreqKey = -1;
let _lastLoupeDb = -999;

function cursorToFreqDb(x, y, w, h, telemetry) {
  const sw = Math.max(1, w);
  const sh = Math.max(1, h);
  const norm = activePreset.canvasMode === 'spectrogram' ? (1 - y / sh) : (x / sw);
  const freq = Math.pow(10, MIN_LOG_FREQ + Math.max(0, Math.min(1, norm)) * SPAN_LOG_FREQ);
  freqToNote(freq, loupeNoteScratch);

  const binHz = (telemetry.sampleRate / 2) / telemetry.freqMain.length;
  const bin = Math.min(telemetry.freqMain.length - 1, Math.max(0, Math.round(freq / binHz)));
  const amp = telemetry.freqMain[bin] / 255;
  const db = amp > 0.005 ? Math.round(-86 + amp * 86) : -86;
  loupeResultScratch.freq = freq;
  loupeResultScratch.noteLabel = loupeNoteScratch.label;
  loupeResultScratch.db = db;
  return loupeResultScratch;
}

function updateLoupe(telemetry) {
  if (!state.loupeEnabled || activeHideLoupe || !pointerPos.inside || isOverlayOpen() || state.tuningOpen) {
    if (_loupeVisible !== false) {
      _loupeVisible = false;
      DOM.loupe.classList.add('hidden');
    }
    return;
  }

  if (_loupeVisible !== true) {
    _loupeVisible = true;
    DOM.loupe.classList.remove('hidden');
  }
  const x = pointerPos.x;
  const y = pointerPos.y;
  const w = pointerPos.w;

  const xChanged = x !== _lastLoupeX;
  const wChanged = w !== _lastLoupeW;
  if (xChanged) {
    _lastLoupeX = x;
    setStyle(DOM.loupeV, 'left', `${x}px`);
  }
  if (y !== _lastLoupeY) {
    _lastLoupeY = y;
    setStyle(DOM.loupeH, 'top', `${y}px`);
    setStyle(DOM.loupeBadge, 'top', `${Math.max(40, y)}px`);
  }
  if (xChanged || wChanged) {
    _lastLoupeW = w;
    setStyle(DOM.loupeBadge, 'left', `${Math.min(x, w - 185)}px`);
  }

  const info = cursorToFreqDb(x, y, w, pointerPos.h, telemetry);
  const freqKey = info.freq >= 1000 ? Math.round(info.freq * 0.1) + 100000 : Math.round(info.freq);
  if (freqKey !== _lastLoupeFreqKey) {
    _lastLoupeFreqKey = freqKey;
    setText(DOM.loupeFreq, info.freq >= 1000 ? `${(info.freq / 1000).toFixed(2)} kHz` : `${Math.round(info.freq)} Hz`);
  }
  setText(DOM.loupeNote, info.noteLabel);
  if (info.db !== _lastLoupeDb) {
    _lastLoupeDb = info.db;
    setText(DOM.loupeDb, `${info.db} dB`);
  }
}

function togglePinAt(x, y, w, h) {
  if (pinState.active && Math.hypot(pinState.x - x, pinState.y - y) < 28) {
    clearPinMarker();
    return;
  }
  pinState.active = true;
  pinState.x = x;
  pinState.y = y;
  DOM.pinMarker.classList.remove('hidden');
  DOM.pinV.style.left = `${x}px`;
  DOM.pinH.style.top = `${y}px`;
  DOM.pinLabel.style.left = `${Math.min(x, w - 210)}px`;
  DOM.pinLabel.style.top = `${Math.max(40, y)}px`;

  const info = cursorToFreqDb(x, y, w, h, audio._telemetry);
  const fStr = info.freq >= 1000 ? `${(info.freq / 1000).toFixed(2)} kHz` : `${Math.round(info.freq)} Hz`;
  setText(DOM.pinLabel, `PIN · ${fStr} · ${info.noteLabel} · ${info.db} dB`);
  toast(`Pinned reference at ${fStr} (${info.noteLabel})`);
}

function clearPinMarker() {
  pinState.active = false;
  DOM.pinMarker.classList.add('hidden');
}

/* ---------------- Chrome State & Overlay Management ---------------- */
function dismissEmptyCue() {
  $('emptyCue')?.classList.add('dismissed');
}

function isOverlayOpen() {
  return $('drawer').classList.contains('open')
    || $('gallery').classList.contains('open')
    || DOM.sourceModal.classList.contains('open')
    || $('cmdOverlay').classList.contains('open')
    || $('help').classList.contains('open');
}

function openDrawer(tabName) {
  closeGallery();
  closeSourceModal();
  $('drawer').classList.add('open');
  $('scrim').classList.add('open');
  if (tabName) switchDrawerTab(tabName);
  wake();
}

function closeDrawer() {
  const dr = $('drawer');
  dr.classList.remove('open');
  $('scrim').classList.remove('open');
  if (dr.contains(document.activeElement)) document.activeElement.blur();
  wake();
}

function switchDrawerTab(tab) {
  const target = tab === 'sources' ? 'audio' : tab;
  document.querySelectorAll('#drawerTabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === target));
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
  const map = { visual: 'tabVisual', audio: 'tabAudio', window: 'tabWindow' };
  $(map[target])?.classList.add('active');
}

function openGallery(category = null) {
  closeSourceModal();
  closeDrawer();
  if (category) {
    state.category = category;
  }
  setAtlasSidebarOpen(false);
  syncDirectoryModeSelectors();
  syncGalleryModeVisibility();
  $('gallery').classList.add('open');

  if (state.directoryMode !== 'atlas') {
    const ctrl = getDirectoryModesController();
    if (category) ctrl.focusCategory(category);
    ctrl.render();
    wake();
    return;
  }

  sync3DStatusUI();
  syncAtlasNowPlaying();
  renderAtlasSidebar();
  const sortSel = $('presetSortSelect');
  if (sortSel) sortSel.value = state.gallerySort || 'curated';
  $('atlasViewToggle')?.querySelectorAll('button').forEach((b) => {
    b.classList.toggle('active', (b.dataset.view || 'grid') === state.galleryView);
  });
  renderGalleryGrid();
  requestAnimationFrame(() => {
    document.querySelector('#atlasSidebar button.active')?.scrollIntoView({ block: 'nearest' });
    document.querySelector('#galleryGrid .preset-card.active, #galleryGrid .preset-row.active')?.scrollIntoView({ block: 'nearest' });
    if (state.galleryView !== 'list') prioritizeVisibleThumbnails($('galleryGrid'));
  });
  wake();
}

function closeGallery() {
  setAtlasSidebarOpen(false);
  const gal = $('gallery');
  gal.classList.remove('open');
  pauseGalleryThumbnails();
  if (gal.contains(document.activeElement)) document.activeElement.blur();
  wake();
}

function openHelp() { $('help').classList.add('open'); wake(); }
function closeHelp() {
  const h = $('help');
  h.classList.remove('open');
  if (h.contains(document.activeElement)) document.activeElement.blur();
  wake();
}

function closeAllOverlays() {
  closeGallery();
  closeSourceModal();
  closeCmdPalette();
  closeHelp();
  closeDrawer();
  toggleTuningConsole(false);
  toggleSoundfieldConsole(false);
  setColorTrayOpen(false);
  closeSystemHealthModal();
  $('refQueuePopover')?.classList.add('hidden');
  $('btnRefQueueToggle')?.setAttribute('aria-expanded', 'false');
}

let idleTimer = null;
function wake() {
  const wasIdle = document.body.classList.contains('idle');
  document.body.classList.remove('idle');
  if (wasIdle) syncHeavyAudioConsumers();
  clearTimeout(idleTimer);
  const customSec = Number(state.hudAutoHideSec) || 0;
  if (customSec > 0 && !isOverlayOpen() && !state.tuningOpen && !presetStudio?.isOpen?.()) {
    idleTimer = setTimeout(() => {
      document.body.classList.add('idle');
      syncHeavyAudioConsumers();
    }, customSec * 1000);
  } else if (state.ui === 'minimal' && !isOverlayOpen() && !state.tuningOpen && audio.kind) {
    idleTimer = setTimeout(() => {
      document.body.classList.add('idle');
      syncHeavyAudioConsumers();
    }, 4500);
  }
}
document.addEventListener('fullscreenchange', () => syncHeavyAudioConsumers());

function syncABLoopButton() {
  const btn = $('btnABLoop');
  if (!btn) return;
  btn.classList.toggle('hidden', audio.kind !== 'file');
  if (audio.abPointA !== null && audio.abPointB !== null) {
    btn.classList.add('active');
    btn.textContent = 'A↻B';
  } else if (audio.abPointA !== null) {
    btn.classList.add('active');
    btn.textContent = 'A…';
  } else {
    btn.classList.remove('active');
    btn.textContent = 'A-B';
  }
}

/* ---------------- Sync Source & Transport UI ---------------- */
function syncSourceUI() {
  const live = !!audio.kind && audio.isPlaying();
  if (live && !sourceConnectedMs) {
    sourceConnectedMs = performance.now();
    lastSignalMs = sourceConnectedMs;
  } else if (!live) {
    sourceConnectedMs = 0;
  }

  DOM.statusDot?.classList.toggle('live', live);
  DOM.statusDot?.classList.toggle('armed', false);
  DOM.mbStatusDot?.classList.toggle('live', live);

  const label = audio.subLabel || 'Select Audio Input…';
  setText($('sourceStatusText'), label);
  setText($('mbSourceLabel'), audio.subLabel || 'Audio Input…');
  updateInlineDspStatusPill?.();

  const isFile = audio.kind === 'file';
  $('transport')?.classList.remove('hidden');
  $('seekWrap')?.classList.toggle('hidden', !isFile);
  $('btnPrevTrack')?.classList.toggle('hidden', !isFile);
  $('btnNextTrack')?.classList.toggle('hidden', !isFile);
  syncABLoopButton();

  const playing = audio.isPlaying();
  const btnPlay = $('btnPlay');
  const btnCompactPlay = $('btnCompactPlay');
  if (btnPlay) {
    btnPlay.dataset.icon = playing ? 'pause' : 'play';
    btnPlay.title = audio.kind ? 'Play / Pause (Space)' : 'Start built-in test signal (Space)';
  }
  if (btnCompactPlay) btnCompactPlay.dataset.icon = playing ? 'pause' : 'play';
  paintIcons($('transport'));
  paintIcons($('compactBar'));

  if (audio.kind) {
    dismissEmptyCue();
    wakeAmEngine(8);
  }
  refreshSourcesUI();
  if (DOM.sourceModal.classList.contains('open')) {
    refreshCaptureSources();
    refreshAudioInputDevices(false);
  }
}

audio.onChange = syncSourceUI;

function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/* ---------------- Keyboard Shortcuts (Driven by KEYBOARD_SHORTCUT_REGISTRY) ---------------- */
function setShortcutConflictMessage(msg = '') {
  const banner = $('shortcutConflictBanner');
  if (!banner) return;
  if (msg) {
    banner.textContent = msg;
    banner.classList.remove('hidden');
  } else {
    banner.textContent = '';
    banner.classList.add('hidden');
  }
}

const SHORTCUT_ACTION_DISPATCH = {
  'nav-prev-bracket': () => stepPreset(-1),
  'nav-next-bracket': () => stepPreset(1),
  'nav-random': () => shufflePreset(),
  'nav-drift': () => setDrift(!state.driftOn),
  'view-gallery-v': () => ($('gallery').classList.contains('open') ? closeGallery() : openGallery()),
  'view-gallery-g': () => ($('gallery').classList.contains('open') ? closeGallery() : openGallery()),
  'view-worlds': () => (($('gallery').classList.contains('open') && state.category === '3D Worlds') ? closeGallery() : openGallery('3D Worlds')),
  'view-search': () => { if ($('gallery').classList.contains('open')) $('presetSearch')?.focus(); else openCmdPalette(); },
  'view-spotlight': () => { if (sovereignUX?.togglePalette) sovereignUX.togglePalette(); else ($('cmdOverlay').classList.contains('open') ? closeCmdPalette() : openCmdPalette()); },
  'view-help': () => ($('help').classList.contains('open') ? closeHelp() : openHelp()),
  'view-settings': () => ($('drawer').classList.contains('open') ? closeDrawer() : openDrawer('visual')),
  'view-layout': () => cycleUIShell(),
  'view-minimal': () => setUIShell(state.ui === 'minimal' ? 'studio' : 'minimal'),
  'view-fullscreen': () => toggleFullscreen(),
  'view-ontop': () => desktopBridge?.toggleAlwaysOnTop?.(),
  'view-split-cockpit': () => toggleSplitCockpit(),
  'view-system-health': () => { const dlg = $('systemHealthModal'); if (dlg?.open) closeSystemHealthModal(); else openSystemHealthModal(); },
  'view-popout-console': () => togglePopoutConsole(),
  'view-preset-studio': () => presetStudio?.toggle?.(),
  'dsp-soundfield': () => { cycleSoundfield(); toggleSoundfieldConsole(true); },
  'dsp-eq-rack': () => toggleTuningConsole(),
  'dsp-eq-overlay': () => cycleEqMode(),
  'dsp-ab-dry': () => setMasterBypass(!state.masterBypass),
  'dsp-panic-bypass': () => triggerPanicSourceDirectBypass(),
  'dsp-dbfb': () => setDBFB(!state.dbfb),
  'dsp-source-hub': () => (DOM.sourceModal.classList.contains('open') ? closeSourceModal() : openSourceModal()),
  'dsp-deck-controls': () => setDeckPanel(!state.deckControls),
  'dsp-play-pause': () => { if (!audio.togglePlayPause()) { audio.startSynth('nocturne'); dismissEmptyCue(); } },
  'dsp-freeze': () => toggleFreeze(),
  'vis-color-tray': () => toggleColorTray(),
  'vis-theme': () => cycleTheme(),
  'vis-orbs': () => sovereignUX?.setAmbientOrbs?.(!ambientBackdrop.enabled),
  'vis-dynamics': () => sovereignUX?.toggleDynamics?.(),
  'vis-reset-camera': () => reset3DCameraView(),
  'vis-perf-hud': () => setPerfHud(!state.perfHudOn),
  'vis-gpu-monitor': () => setLiveTelemetryPill(!state.liveTelemetryPillOn),
  'vis-snapshot': () => takeSnapshot(),
  'vis-quick-snapshot': () => takeSnapshot(),
  'vis-record': () => toggleVideoRecord(),
};

function buildShortcutsSheet() {
  const grid = $('keysGrid');
  if (!grid) return;
  const groupsHtml = SHORTCUT_CATEGORIES.map((category) => {
    const entries = KEYBOARD_SHORTCUT_REGISTRY.filter((item) => item.category === category);
    if (!entries.length) return '';
    const rows = entries.map((item) => {
      const eff = getEffectiveShortcutBinding(item, state.shortcutOverrides);
      const canRebind = isRebindableShortcut(item);
      const isCap = _rebindCapturingId === item.id;
      const cls = canRebind
        ? `key-rebind-btn${isCap ? ' is-capturing' : ''}${eff?.isCustom ? ' is-custom' : ''}`
        : '';
      const badgeLabel = isCap ? 'Press key…' : (eff?.combo || item.combo);
      const kbdHtml = canRebind
        ? `<kbd class="${cls}" role="button" tabindex="0" data-shortcut-id="${escHtml(item.id)}" title="Click to rebind shortcut">${escHtml(badgeLabel)}</kbd>`
        : `<kbd>${escHtml(badgeLabel)}</kbd>`;
      return `<div class="key-row" title="${escHtml(item.desc)}"><span>${escHtml(item.label)}</span>${kbdHtml}</div>`;
    }).join('');
    return `<div class="key-group"><div class="key-group-title">${escHtml(category)}</div>${rows}</div>`;
  }).join('');
  grid.innerHTML = groupsHtml;
  grid.querySelectorAll('.key-rebind-btn').forEach((el) => {
    const startCapture = () => {
      _rebindCapturingId = el.dataset.shortcutId || null;
      setShortcutConflictMessage('');
      buildShortcutsSheet();
    };
    el.onclick = startCapture;
    el.onkeydown = (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        ev.stopPropagation();
        startCapture();
      }
    };
  });
}

window.addEventListener('keydown', (e) => {
  if (_rebindCapturingId) {
    if (!$('help')?.classList.contains('open')) {
      _rebindCapturingId = null;
    } else {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        _rebindCapturingId = null;
        setShortcutConflictMessage('');
        buildShortcutsSheet();
        return;
      }
      const cand = buildBindingFromKeyboardEvent(e);
      if (!cand) return;
      const check = detectShortcutConflict(_rebindCapturingId, cand, state.shortcutOverrides);
      if (check.error) {
        setShortcutConflictMessage(check.error);
        return;
      }
      if (check.conflict) {
        setShortcutConflictMessage(`"${cand.combo}" is already bound to "${check.conflictWithLabel}". Existing binding preserved.`);
        return;
      }
      state.shortcutOverrides = saveShortcutOverrides({
        ...state.shortcutOverrides,
        [_rebindCapturingId]: cand,
      }, null, SONORA_STORAGE_KEYS.SHORTCUT_OVERRIDES);
      const changedId = _rebindCapturingId;
      _rebindCapturingId = null;
      setShortcutConflictMessage('');
      buildShortcutsSheet();
      const entry = KEYBOARD_SHORTCUT_REGISTRY.find((x) => x.id === changedId);
      toast(`Shortcut updated: ${entry?.label || changedId} → ${cand.combo}`);
      return;
    }
  }

  if ($('nameOverlay')?.classList.contains('open')) {
    if (e.key === 'Escape') { e.preventDefault(); $('btnNameCancel')?.click(); }
    else if (e.key === 'Enter' && document.activeElement !== $('btnNameCancel')) { e.preventDefault(); $('btnNameConfirm')?.click(); }
    return;
  }

  // Honor custom user-rebound shortcuts cleanly before default handlers
  if (state.shortcutOverrides && Object.keys(state.shortcutOverrides).length > 0) {
    const aeChk = document.activeElement;
    const tagChk = aeChk?.tagName;
    const editableChk = Boolean(aeChk?.isContentEditable || aeChk?.getAttribute?.('contenteditable') === '' || aeChk?.getAttribute?.('contenteditable') === 'true');
    if (tagChk !== 'INPUT' && tagChk !== 'SELECT' && tagChk !== 'TEXTAREA' && !editableChk) {
      for (const [ovId] of Object.entries(state.shortcutOverrides)) {
        const ovEntry = KEYBOARD_SHORTCUT_REGISTRY.find((x) => x.id === ovId);
        if (!ovEntry) continue;
        if (findShortcutByEvent(e, { [ovId]: state.shortcutOverrides[ovId] })?.id === ovId) {
          const fn = SHORTCUT_ACTION_DISPATCH[ovId];
          if (fn) {
            e.preventDefault();
            fn();
            return;
          }
        }
      }
    }
  }

  if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
    e.preventDefault();
    if (sovereignUX?.togglePalette) sovereignUX.togglePalette();
    else if (sovereignUX) sovereignUX.openPalette();
    else ($('cmdOverlay').classList.contains('open') ? closeCmdPalette() : openCmdPalette());
    return;
  }

  if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key === 'v' || e.key === 'V')) {
    e.preventDefault();
    toggleVideoRecord();
    return;
  }

  if ($('sovereignPalette') && !$('sovereignPalette').classList.contains('hidden')) {
    return;
  }

  if ($('cmdOverlay').classList.contains('open')) {
    if (e.key === 'Escape') { e.preventDefault(); closeCmdPalette(); return; }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (cmdFiltered.length) {
        cmdIndex = (cmdIndex + 1) % cmdFiltered.length;
        document.querySelectorAll('#cmdList .cmd-item').forEach((el, i) => el.classList.toggle('selected', i === cmdIndex));
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (cmdFiltered.length) {
        cmdIndex = (cmdIndex - 1 + cmdFiltered.length) % cmdFiltered.length;
        document.querySelectorAll('#cmdList .cmd-item').forEach((el, i) => el.classList.toggle('selected', i === cmdIndex));
      }
      return;
    }
    if (e.key === 'Enter' && cmdFiltered[cmdIndex]) {
      e.preventDefault();
      const item = cmdFiltered[cmdIndex];
      closeCmdPalette();
      item.run();
      return;
    }
  }

  if (e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[1-8]$/.test(e.code)) {
    const aeAlt = document.activeElement;
    const altTag = aeAlt?.tagName;
    const altEditable = Boolean(aeAlt?.isContentEditable || aeAlt?.getAttribute?.('contenteditable') === '' || aeAlt?.getAttribute?.('contenteditable') === 'true');
    if (altTag !== 'INPUT' && altTag !== 'TEXTAREA' && altTag !== 'SELECT' && !altEditable) {
      e.preventDefault();
      recallStudioScene(Number(e.code.slice(5)) - 1);
      return;
    }
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;

  let ae = document.activeElement;
  if (ae && ae !== document.body && ae.closest('.overlay:not(.open), .drawer:not(.open), .hidden')) {
    ae.blur();
    ae = document.activeElement;
  }
  const tag = ae?.tagName;
  const isEditable = Boolean(ae?.isContentEditable || ae?.getAttribute?.('contenteditable') === '' || ae?.getAttribute?.('contenteditable') === 'true');
  const nonText = tag === 'INPUT' && /^(range|checkbox|radio|button|color)$/.test(ae.type);
  if (nonText) {
    if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End' || e.key === 'PageUp' || e.key === 'PageDown') return;
    if (e.key === 'Escape') { ae.blur(); return; }
    if (e.key === ' ') ae.blur();
  } else if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || isEditable) {
    if (e.key === 'Escape') ae.blur();
    return;
  }

  if (e.key >= '1' && e.key <= '9') {
    const p = all2DPresets()[Number(e.key) - 1];
    if (p) applyPreset(p.id);
    return;
  }

  // Skip default switch if that exact action was rebound to a different chord
  const isOverridden = (id) => Boolean(state.shortcutOverrides && Object.prototype.hasOwnProperty.call(state.shortcutOverrides, id));

  switch (e.key) {
    case '[':
    case 'ArrowLeft':
      if (!isOverridden('nav-prev-bracket')) stepPreset(-1);
      break;
    case ']':
    case 'ArrowRight':
      if (!isOverridden('nav-next-bracket')) stepPreset(1);
      break;
    case 'u': case 'U': if (!isOverridden('view-layout')) cycleUIShell(); break;
    case 'g': case 'G':
      if (e.shiftKey) {
        if (!isOverridden('vis-gpu-monitor')) setLiveTelemetryPill(!state.liveTelemetryPillOn);
      } else if (!isOverridden('view-gallery-g')) {
        $('gallery').classList.contains('open') ? closeGallery() : openGallery();
      }
      break;
    case 'w': case 'W':
      if (!isOverridden('view-worlds')) {
        ($('gallery').classList.contains('open') && state.category === '3D Worlds')
          ? closeGallery()
          : openGallery('3D Worlds');
      }
      break;
    case 'e': case 'E':
      if (e.shiftKey) {
        if (!isOverridden('dsp-eq-rack')) toggleTuningConsole();
      } else if (!isOverridden('dsp-eq-overlay')) {
        cycleEqMode();
      }
      break;
    case 'a': case 'A':
      if (e.shiftKey) {
        if (!isOverridden('view-preset-studio')) presetStudio?.toggle?.();
      } else if (!isOverridden('dsp-ab-dry')) {
        setMasterBypass(!state.masterBypass);
      }
      break;
    case 'c': case 'C':
      if (e.shiftKey) {
        if (!isOverridden('dsp-soundfield')) { cycleSoundfield(); toggleSoundfieldConsole(true); }
      } else if (!isOverridden('vis-color-tray')) {
        toggleColorTray();
      }
      break;
    case 'h': case 'H': if (!isOverridden('dsp-deck-controls')) setDeckPanel(!state.deckControls); break;
    case 'i': case 'I':
      if (e.shiftKey) {
        if (!isOverridden('view-system-health')) {
          const dlg = $('systemHealthModal');
          if (dlg?.open) closeSystemHealthModal();
          else openSystemHealthModal();
        }
      } else if (!isOverridden('view-settings')) {
        $('drawer').classList.contains('open') ? closeDrawer() : openDrawer('visual');
      }
      break;
    case ',': if (!isOverridden('view-settings')) ($('drawer').classList.contains('open') ? closeDrawer() : openDrawer('visual')); break;
    case 'q': case 'Q': if (!isOverridden('dsp-source-hub')) (DOM.sourceModal.classList.contains('open') ? closeSourceModal() : openSourceModal()); break;
    case 'b': case 'B':
      if (e.shiftKey) {
        if (!isOverridden('dsp-panic-bypass')) triggerPanicSourceDirectBypass();
      } else if (!isOverridden('dsp-dbfb')) {
        setDBFB(!state.dbfb);
      }
      break;
    case 'x': case 'X': if (!isOverridden('dsp-freeze')) toggleFreeze(); break;
    case 'p': case 'P':
      if (e.shiftKey) {
        if (!isOverridden('view-popout-console')) togglePopoutConsole();
      } else if (!isOverridden('vis-perf-hud')) {
        setPerfHud(!state.perfHudOn);
      }
      break;
    case 'l': case 'L':
      if (!e.shiftKey && !isOverridden('vis-theme')) cycleTheme();
      break;
    case 'r': case 'R':
      if (e.shiftKey) {
        if (!isOverridden('nav-random')) shufflePreset();
      } else if (!isOverridden('vis-reset-camera')) {
        reset3DCameraView();
      }
      break;
    case 'd': case 'D':
      if (e.shiftKey) {
        if (!isOverridden('view-split-cockpit')) toggleSplitCockpit();
      } else if (!isOverridden('nav-drift')) {
        setDrift(!state.driftOn);
      }
      break;
    case ' ': if (!isOverridden('dsp-play-pause')) { e.preventDefault(); if (!audio.togglePlayPause()) { audio.startSynth('nocturne'); dismissEmptyCue(); } } break;
    case 's': case 'S': if (!isOverridden('vis-snapshot')) takeSnapshot(); break;
    case 'v': case 'V':
      if (e.shiftKey) {
        if (!isOverridden('vis-quick-snapshot')) takeSnapshot();
      } else if (!isOverridden('view-gallery-v')) {
        $('gallery').classList.contains('open') ? closeGallery() : openGallery();
      }
      break;
    case 't': case 'T': if (!isOverridden('view-ontop')) desktopBridge?.toggleAlwaysOnTop?.(); break;
    case 'm': case 'M': if (!isOverridden('view-minimal')) setUIShell(state.ui === 'minimal' ? 'studio' : 'minimal'); break;
    case 'f': case 'F':
      if (!e.shiftKey && !isOverridden('view-fullscreen')) toggleFullscreen();
      break;
    case '?': if (!isOverridden('view-help')) ($('help').classList.contains('open') ? closeHelp() : openHelp()); break;
    case '/':
      if ($('gallery').classList.contains('open')) {
        e.preventDefault();
        $('presetSearch')?.focus();
      }
      break;
    case 'Escape': closeAllOverlays(); break;
  }
});

function toggleFullscreen() {
  if (desktopBridge?.toggleFullscreen) {
    desktopBridge.toggleFullscreen();
  } else if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
}

/* ---------------- Wire All Event Listeners ---------------- */
let seekDragging = false;

function wireUI() {
  paintIcons();
  buildVisualTab();
  buildAudioTab();
  buildWindowTab();
  buildShortcutsSheet();

  $('dspSafetyBadge')?.addEventListener('click', () => triggerPanicSourceDirectBypass());

  // Launchpad Quick-Start Actions
  $('cueSystem').onclick = () => triggerQuickSystemCapture();
  $('cueSourceHub').onclick = () => openSourceModal();
  $('cueFile').onclick = () => $('fileInput').click();
  $('cueBrowseVisuals').onclick = () => {
    dismissEmptyCue();
    openGallery();
  };
  $('cueSynth').onclick = () => {
    audio.startSynth('nocturne');
    dismissEmptyCue();
  };

  // Discreet Top-Right Spectrum Color Switcher (audioMotion spectrums + Pro-Q / VFD 31 / Analog CRT / Vectorscope)
  const specColorPill = $('spectrumColorPill');
  if (specColorPill) {
    const SWATCH_HEX = {
      glacier: '#38bdf8',
      emerald: '#10b981',
      amber: '#f59e0b',
      rose: '#f43f5e',
      violet: '#8b5cf6',
      crimson: '#ef4444',
    };
    const isCanvasColorable = () => activePreset && activePreset.engine === 'canvas' &&
      RECOLORABLE_CANVAS_MODES.has(activePreset.canvasMode);

    const applySpectrumGradient = (gradName, customHex = null) => {
      if (!activePreset) return;
      if (activePreset.engine === 'am') {
        if (!state.overrides[state.presetId]) state.overrides[state.presetId] = {};
        state.overrides[state.presetId].gradient = gradName;
        store.set(SONORA_STORAGE_KEYS.OVERRIDES, state.overrides);
        analyzer.gradient = gradName;
      } else if (isCanvasColorable()) {
        const hex = customHex || SWATCH_HEX[gradName] || '#38bdf8';
        if (!state.overrides[state.presetId]) state.overrides[state.presetId] = {};
        state.overrides[state.presetId].canvasColor = hex;
        state.overrides[state.presetId].canvasGrad = gradName;
        store.set(SONORA_STORAGE_KEYS.OVERRIDES, state.overrides);
        canvasEngine.setAccentColor(hex);
      } else {
        return;
      }
      specColorPill.querySelectorAll('.spec-swatch').forEach((b) => {
        b.classList.toggle('active', b.dataset.grad === gradName);
      });
      $('spectrumColorReset')?.classList.remove('hidden');
      updateChipDirty();
    };
    specColorPill.querySelectorAll('.spec-swatch').forEach((btn) => {
      btn.onclick = () => {
        applySpectrumGradient(btn.dataset.grad);
        toast(`Spectrum Color: ${btn.title}`);
      };
    });
    const customInput = $('spectrumCustomColor');
    if (customInput) {
      customInput.oninput = () => {
        const hex = customInput.value || '#38bdf8';
        if (isCanvasColorable()) {
          applySpectrumGradient('custom-user', hex);
          return;
        }
        const r = parseInt(hex.slice(1, 3), 16) || 56;
        const g = parseInt(hex.slice(3, 5), 16) || 189;
        const b = parseInt(hex.slice(5, 7), 16) || 248;
        const hi = `rgb(${Math.min(255, r + 90)}, ${Math.min(255, g + 90)}, ${Math.min(255, b + 90)})`;
        const lo = `rgb(${Math.max(8, (r * 0.35) | 0)}, ${Math.max(8, (g * 0.35) | 0)}, ${Math.max(8, (b * 0.35) | 0)})`;
        try {
          analyzer.registerGradient('custom-user', {
            colorStops: [
              { pos: 0, color: lo },
              { pos: 0.52, color: hex },
              { pos: 1, color: hi },
            ],
          });
          applySpectrumGradient('custom-user', hex);
        } catch {}
      };
    }

    const resetBtn = $('spectrumColorReset');
    if (resetBtn) {
      resetBtn.onclick = () => {
        if (!activePreset) return;
        const pid = state.presetId || activePreset.id;
        const ov = state.overrides[pid];
        if (ov) {
          delete ov.gradient;
          delete ov.canvasColor;
          delete ov.canvasGrad;
          if (Object.keys(ov).length === 0) delete state.overrides[pid];
        }
        store.set(SONORA_STORAGE_KEYS.OVERRIDES, state.overrides);
        if (isCanvasColorable()) {
          canvasEngine.setAccentColor(null);
          specColorPill.querySelectorAll('.spec-swatch').forEach((b) => b.classList.remove('active'));
        } else if (activePreset.engine === 'am') {
          const defGrad = activePreset.options?.gradient || 'glacier';
          try { analyzer.setOptions({ gradient: defGrad }); } catch {}
          specColorPill.querySelectorAll('.spec-swatch').forEach((b) => {
            b.classList.toggle('active', b.dataset.grad === defGrad);
          });
        }
        resetBtn.classList.add('hidden');
        updateChipDirty();
        toast('Spectrum Color: Default');
      };
    }
  }

  // Top Studio Bar
  $('btnBrand').onclick = () => openGallery();
  $('sourceStatusPill').onclick = () => openSourceModal();
  $('btnOpenVisuals').onclick = () => openGallery();
  $('btnStudioConsole').onclick = () => toggleTuningConsole();
  const btnPresetStudio = $('btnPresetStudio');
  if (btnPresetStudio) btnPresetStudio.onclick = () => presetStudio?.toggle?.();
  const btnResetShortcuts = $('btnResetShortcuts');
  if (btnResetShortcuts) {
    btnResetShortcuts.onclick = () => {
      state.shortcutOverrides = resetShortcutOverrides(null, SONORA_STORAGE_KEYS.SHORTCUT_OVERRIDES);
      _rebindCapturingId = null;
      setShortcutConflictMessage('');
      buildShortcutsSheet();
      toast('Keyboard shortcuts reset to defaults');
    };
  }
  $('btnStopRec').onclick = toggleVideoRecord;
  if ($('btnHelp')) $('btnHelp').onclick = () => ($('help').classList.contains('open') ? closeHelp() : openHelp());
  $('btnInspector').onclick = () => ($('drawer').classList.contains('open') ? closeDrawer() : openDrawer());
  $('btnFull').onclick = toggleFullscreen;

  // Dedicated Audio Input & Capture Hub Modal
  $('btnCloseSourceModal').onclick = closeSourceModal;
  DOM.sourceModal.onclick = (e) => { if (e.target === DOM.sourceModal) closeSourceModal(); };
  $('btnStopSource').onclick = () => {
    audio.stopCurrent();
    toast('Audio input stopped');
  };
  $('chkInputMonitor').onchange = (e) => {
    const on = audio.setInputMonitor(e.target.checked);
    toast(on ? 'Speaker monitoring ON (watch for feedback on open mics)' : 'Speaker monitoring OFF');
  };
  const chkLiveTab = $('chkLiveProcessTab');
  if (chkLiveTab) {
    chkLiveTab.checked = !!state.liveProcessTab;
    chkLiveTab.onchange = (e) => {
      state.liveProcessTab = audio.setLiveProcessTab(e.target.checked);
      store.set(SONORA_STORAGE_KEYS.LIVE_PROCESS_TAB, state.liveProcessTab);
      toast(state.liveProcessTab
        ? 'Live Tab DSP ON — Captured browser tabs mute original & route through Sonora EQ, Space & Limiter'
        : 'Live Tab DSP OFF — Measure-only mode on next tab capture');
    };
  }
  $('btnRetryCapture').onclick = () => {
    audio.startSystem(state.lastCaptureOpts || {}).then((ok) => {
      if (ok) dismissEmptyCue();
    });
  };
  $('btnCaptureFullSystem').onclick = () => {
    state.lastCaptureOpts = {};
    audio.startSystem({}).then((ok) => {
      if (ok) { dismissEmptyCue(); refreshCaptureSources(); }
    });
  };
  $('btnCaptureOsPicker').onclick = () => {
    const opts = { useSystemPicker: true };
    state.lastCaptureOpts = opts;
    audio.startSystem(opts).then((ok) => {
      if (ok) { dismissEmptyCue(); refreshCaptureSources(); }
    });
  };
  $('btnRefreshCaptureSources').onclick = () => refreshCaptureSources();

  $('btnBrowserTabAudio').onclick = () => {
    const opts = { surface: 'browser', sourceName: 'Browser Tab' };
    state.lastCaptureOpts = opts;
    audio.startSystem(opts).then((ok) => { if (ok) { dismissEmptyCue(); closeSourceModal(); } });
  };
  $('btnBrowserScreenAudio').onclick = () => {
    const opts = { surface: 'monitor', sourceName: 'Screen Audio' };
    state.lastCaptureOpts = opts;
    audio.startSystem(opts).then((ok) => { if (ok) { dismissEmptyCue(); closeSourceModal(); } });
  };
  $('btnBrowserWindowAudio').onclick = () => {
    const opts = { surface: 'window', sourceName: 'App Window' };
    state.lastCaptureOpts = opts;
    audio.startSystem(opts).then((ok) => { if (ok) { dismissEmptyCue(); closeSourceModal(); } });
  };

  const btnInstallDriver = $('btnInstallDspDriver');
  if (btnInstallDriver) {
    btnInstallDriver.onclick = async () => {
      if (!desktopBridge?.installDspDriver) {
        toast('Run Install-Audio-Driver.cmd on Windows to download and install the signed virtual audio driver.');
        return;
      }
      const prevLabel = btnInstallDriver.textContent;
      btnInstallDriver.disabled = true;
      btnInstallDriver.textContent = 'Installing Driver…';
      try {
        const res = await desktopBridge.installDspDriver();
        if (res && res.ok) {
          toast(res.message || 'Signed virtual audio driver installed.');
        } else {
          toast((res && res.error) || 'Driver installation did not complete.');
        }
      } catch (err) {
        toast(err?.message || 'Driver installation failed.');
      } finally {
        btnInstallDriver.disabled = false;
        btnInstallDriver.textContent = prevLabel;
        await refreshAudioInputDevices(false);
        await refreshDspBridgeUI();
      }
    };
  }

  const btnBridge = $('btnToggleDspBridge');
  if (btnBridge) {
    btnBridge.onclick = async () => {
      const status = await desktopBridge?.getDspBridgeStatus?.().catch(() => null);
      if (audio.dspBridgeActive || status?.bridgeActive) {
        await audio.stopDspBridge();
        refreshDspBridgeUI();
        return;
      }
      const sinkId = $('dspPhysicalOutputSelect')?.value || $('sourceOutputSelect')?.value || '';
      state.dspPhysicalSinkId = sinkId;
      if (!desktopBridge?.startDspBridge) {
        toast('In browser mode, click "Browser Tab Audio" above with "Live DSP on Tab Audio" enabled to process Chrome audio in real time');
        return;
      }
      const res = await audio.startDspBridge(sinkId);
      if (res && res.ok) {
        dismissEmptyCue();
      } else if (res && res.error) {
        toast(res.error);
      }
      refreshDspBridgeUI();
    };
  }

  const srcOutSel = $('sourceOutputSelect');
  if (srcOutSel) {
    srcOutSel.onchange = async () => {
      const id = srcOutSel.value;
      const ok = await audio.setOutputDevice(id);
      if (ok) {
        state.outputSinkId = id;
        state.dspPhysicalSinkId = id;
        store.set(SONORA_STORAGE_KEYS.OUTPUT_SINK_ID, id);
        toast(id ? 'Routed speaker output to selected device' : 'Speaker output: System Default');
      } else if (audio.safeMonitorBlockedReason) {
        srcOutSel.value = audio.outputSinkId || '';
      } else {
        toast('Could not switch speaker output device');
      }
      refreshDspBridgeUI();
    };
  }
  const tapSel = $('selAnalyserTap');
  if (tapSel) {
    tapSel.value = state.analyserTapPos || 'post';
    tapSel.onchange = () => setAnalyserTapPosition(tapSel.value);
  }

  $('btnUnlockDevices').onclick = () => refreshAudioInputDevices(true);
  $('btnAddQueue').onclick = () => $('fileInput').click();
  $('ratePills').querySelectorAll('button').forEach((b) => {
    b.onclick = () => {
      const r = Number(b.dataset.rate);
      audio.setPlaybackRate(r);
      $('ratePills').querySelectorAll('button').forEach((x) => x.classList.toggle('active', Number(x.dataset.rate) === r));
    };
  });
  $('synthList').querySelectorAll('[data-synth]').forEach((btn) => {
    btn.onclick = () => {
      audio.startSynth(btn.dataset.synth);
      dismissEmptyCue();
      refreshSourcesUI();
    };
  });
  $('synthList').querySelectorAll('[data-cal]').forEach((btn) => {
    btn.onclick = async () => {
      await audio.startCalibrationSignal?.(btn.dataset.cal);
      dismissEmptyCue();
      refreshSourcesUI();
    };
  });

  // Console Telemetry Interactive Cells
  $('btnTapBpm').onclick = () => {
    const bpm = audio.tapTempo();
    if (bpm) toast(`Tempo: ${bpm} BPM`);
  };
  const syncLufsModeLabel = () => {
    if (DOM.teleLufsLabel) {
      DOM.teleLufsLabel.textContent = state.lufsMode === 'LRA' ? 'LRA (LU)' : `LUFS-${state.lufsMode}`;
    }
  };
  syncLufsModeLabel();
  $('btnCycleLufs').onclick = (e) => {
    if (e.shiftKey) {
      audio.resetLoudness();
      audio.resetPeakHold();
      toast('Reset EBU R128 Loudness & 4× True Peak');
      return;
    }
    const order = ['S', 'I', 'M', 'LRA'];
    state.lufsMode = order[(order.indexOf(state.lufsMode) + 1) % order.length];
    store.set(SONORA_STORAGE_KEYS.LUFS_MODE, state.lufsMode);
    syncLufsModeLabel();
    const names = { S: 'Short-Term (3s)', I: 'Integrated (Gated)', M: 'Momentary (400ms)', LRA: 'Loudness Range (EBU Tech 3342)' };
    toast(`Loudness Meter: ${names[state.lufsMode]}`);
  };
  $('btnResetPeak').onclick = (e) => {
    audio.resetPeakHold();
    if (e.shiftKey) {
      audio.resetLoudness();
      toast('Reset True Peak & EBU R128 Loudness');
    } else {
      toast('4× True Peak hold reset');
    }
  };

  // Minimal Bar & Meters Bar Controls
  $('btnCompactExpand').onclick = () => setUIShell('studio');
  $('btnCompactAudio').onclick = () => openSourceModal();
  $('btnCompactPrev').onclick = () => stepPreset(-1);
  $('btnCompactNext').onclick = () => stepPreset(1);
  $('btnCompactPlay').onclick = () => {
    if (!audio.togglePlayPause()) { audio.startSynth('nocturne'); dismissEmptyCue(); }
  };
  $('mbPrev').onclick = () => stepPreset(-1);
  $('mbNext').onclick = () => stepPreset(1);
  $('mbPreset').onclick = () => openGallery();
  $('mbAudioBtn').onclick = () => openSourceModal();

  // Bottom Studio Dock & Mastering Rack Controls
  $('btnDBFB').onclick = () => setDBFB(!state.dbfb);
  $('btnDSEE').onclick = () => setDSEE(!state.dsee);
  const btnSlam = $('btnAutoMakeup');
  if (btnSlam) btnSlam.onclick = () => setLimiterAutoMakeup(!state.limiterMakeup);
  $('btnMasterAB').onclick = () => setMasterBypass(!state.masterBypass);
  $('btnDeckPanel').onclick = () => setDeckPanel(!state.deckControls);
  $('btnCloseTuning').onclick = () => toggleTuningConsole(false);
  $('btnTcBypass').onclick = () => setMasterBypass(!state.masterBypass);
  $('btnSaveChainSnap').onclick = saveChainSnapshot;
  $('btnResetLoudness').onclick = () => {
    audio.resetLoudness();
    audio.resetPeakHold();
    toast('Reset EBU R128 Loudness & 4× True Peak');
  };

  $('tcSfMix').oninput = (e) => setSoundfieldMix(Number(e.target.value), { silent: true });
  const tcRoom = $('tcRoomSize');
  if (tcRoom) tcRoom.oninput = (e) => setRoomSize(Number(e.target.value), { silent: true });
  $('tcDelayMix').oninput = (e) => setDelayMix(Number(e.target.value), { silent: true });
  $('tcDelayTime').oninput = (e) => setDelayTime(Number(e.target.value), { silent: true });
  const tcDbfbAmt = $('tcDbfbAmount');
  if (tcDbfbAmt) tcDbfbAmt.oninput = (e) => setDbfbAmount(Number(e.target.value), { silent: true });
  $('tcTapeDrive').oninput = (e) => setTapeDrive(Number(e.target.value), { silent: true });
  $('tcStereoWidth').oninput = (e) => setStereoWidth(Number(e.target.value), { silent: true });
  $('tcCeiling').oninput = (e) => setLimiterCeiling(Number(e.target.value), { silent: true });

  const btnOpenSfc = $('btnOpenSfConsole');
  if (btnOpenSfc) btnOpenSfc.onclick = () => toggleSoundfieldConsole(true);
  const btnCloseSfc = $('btnCloseSoundfieldConsole');
  if (btnCloseSfc) btnCloseSfc.onclick = () => toggleSoundfieldConsole(false);

  const btnPopout = $('btnPopoutConsole');
  if (btnPopout) btnPopout.onclick = () => togglePopoutConsole();
  const btnSfcPopout = $('btnSfcPopout');
  if (btnSfcPopout) btnSfcPopout.onclick = () => togglePopoutConsole();

  const btnMidiLearn = $('btnTcMidiLearn');
  if (btnMidiLearn) btnMidiLearn.onclick = () => toggleMidiLearnMode();

  const btnCleanPng = $('btnCleanPng');
  if (btnCleanPng) btnCleanPng.onclick = () => { closeDrawer(); takeSnapshot(); };
  const btnWetRecord = $('btnWetRecord');
  if (btnWetRecord) btnWetRecord.onclick = () => { closeDrawer(); toggleVideoRecord(); };
  const btnResetMacros = $('btnResetPresetMacros');
  if (btnResetMacros) {
    btnResetMacros.onclick = () => {
      if (!hasPresetMacros(state.presetId)) return;
      resetPresetMacros(state.presetId);
      store.set(SONORA_STORAGE_KEYS.PRESET_MACROS, exportAllMacrosSnapshot());
      const listEl = $('tcPresetMacrosList');
      if (listEl) listEl.dataset.presetId = '';
      renderPresetMacrosUI();
      if (!_applyingRemoteSync) broadcastConsoleState('preset-macros');
      toast('Preset macros reset to defaults');
    };
  }
  const btnRefPlay = $('btnRefPlay');
  if (btnRefPlay) {
    btnRefPlay.onclick = () => {
      if (audio.referencePlayer?.loaded) {
        audio.referencePlayer.togglePlayPause();
      } else {
        audio.togglePlayPause();
      }
      syncRefTrackPill(true);
    };
  }
  const btnRefLoop = $('btnRefLoop');
  if (btnRefLoop) {
    btnRefLoop.onclick = () => {
      const rp = audio.referencePlayer;
      if (!rp?.loaded) return;
      const next = !rp.loop;
      rp.setLoop(next);
      syncRefTrackPill(true);
      toast(next ? 'Reference Track Loop: ON' : 'Reference Track Loop: OFF');
    };
  }
  const btnRefCollapse = $('btnRefCollapse');
  if (btnRefCollapse) {
    btnRefCollapse.onclick = () => {
      $('refTrackPill')?.classList.toggle('collapsed');
    };
  }
  $('btnRefPrev')?.addEventListener('click', async () => {
    await audio.prevReferenceTrack?.({ autoPlay: true });
    syncRefTrackPill(true);
  });
  $('btnRefNext')?.addEventListener('click', async () => {
    await audio.nextReferenceTrack?.({ autoPlay: true });
    syncRefTrackPill(true);
  });
  $('btnRefLoopA')?.addEventListener('click', () => {
    const res = audio.setReferenceLoopA?.();
    syncRefTrackPill(true);
    if (res !== undefined) toast(`A-B Loop Start (A) set`);
  });
  $('btnRefLoopB')?.addEventListener('click', () => {
    const res = audio.setReferenceLoopB?.();
    syncRefTrackPill(true);
    if (res !== undefined) toast(`A-B Loop End (B) set`);
  });
  $('btnRefLoopClear')?.addEventListener('click', () => {
    audio.clearReferenceABLoop?.();
    syncRefTrackPill(true);
    toast('A-B Loop Cleared');
  });
  $('btnRefShuffle')?.addEventListener('click', () => {
    const next = !state.refQueueShuffle;
    state.refQueueShuffle = next;
    store.set(SONORA_STORAGE_KEYS.REF_QUEUE_SHUFFLE, next);
    audio.setReferenceShuffle?.(next);
    syncRefTrackPill(true);
    toast(next ? 'Reference Queue Shuffle: ON' : 'Reference Queue Shuffle: OFF');
  });
  $('btnRefRepeatMode')?.addEventListener('click', () => {
    const order = ['off', 'all', 'one'];
    const idx = order.indexOf(state.refQueueRepeat);
    const next = order[(idx + 1) % order.length];
    state.refQueueRepeat = next;
    store.set(SONORA_STORAGE_KEYS.REF_QUEUE_REPEAT, next);
    audio.setReferenceRepeatMode?.(next);
    syncRefTrackPill(true);
  });
  $('btnRefQueueToggle')?.addEventListener('click', () => {
    const pop = $('refQueuePopover');
    const btn = $('btnRefQueueToggle');
    if (!pop) return;
    const willOpen = pop.classList.contains('hidden');
    pop.classList.toggle('hidden', !willOpen);
    btn?.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    if (willOpen) renderRefQueueList();
  });
  $('btnRefQueueAdd')?.addEventListener('click', () => $('fileInput')?.click());

  $('tcCrossfeedPills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-xf]');
    if (!btn) return;
    setCrossfeedMode(btn.dataset.xf);
  });

  $('btnSplitCockpit')?.addEventListener('click', () => {
    toggleSplitCockpit();
  });
  $('btnSplitCompanionClose')?.addEventListener('click', () => {
    toggleSplitCockpit(false);
  });

  $('btnCloseSystemHealth')?.addEventListener('click', () => closeSystemHealthModal());
  $('btnRefreshSystemHealth')?.addEventListener('click', () => refreshSystemHealthModal());
  $('btnCopySystemHealth')?.addEventListener('click', async () => {
    const snap = _lastSystemDiagSnapshot || await refreshSystemHealthModal();
    const text = formatSystemDiagnosticsText(snap);
    try {
      await navigator.clipboard.writeText(text);
      toast('Diagnostics copied to clipboard');
    } catch {
      toast('Clipboard unavailable — open DevTools to copy');
    }
  });
  const sysDlg = $('systemHealthModal');
  if (sysDlg && !('closedBy' in HTMLDialogElement.prototype)) {
    const isOutside = (e) => {
      const r = sysDlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    sysDlg.addEventListener('pointerdown', (e) => { pressedOutside = isOutside(e); });
    sysDlg.addEventListener('pointerup', (e) => { if (pressedOutside && isOutside(e)) sysDlg.close(); });
  }
  const refWave = $('refWaveCanvas');
  if (refWave) {
    const seekWaveAt = (clientX) => {
      const rp = audio.referencePlayer;
      if (!rp?.loaded) return;
      const rect = refWave.getBoundingClientRect();
      if (rect.width <= 0) return;
      const norm = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      rp.seekNormalized(norm);
      syncRefTrackPill(true);
    };
    refWave.addEventListener('pointerdown', (e) => {
      _refWaveDrag = true;
      refWave.setPointerCapture?.(e.pointerId);
      seekWaveAt(e.clientX);
    });
    refWave.addEventListener('pointermove', (e) => {
      if (_refWaveDrag) seekWaveAt(e.clientX);
    });
    refWave.addEventListener('pointerup', () => { _refWaveDrag = false; });
    refWave.addEventListener('pointercancel', () => { _refWaveDrag = false; });
  }
  const captureLoopSel = $('captureLoopSelect');
  if (captureLoopSel) {
    captureLoopSel.value = String(state.captureLoopSec || 0);
    captureLoopSel.onchange = () => {
      state.captureLoopSec = Number(captureLoopSel.value) || 0;
      store.set(SONORA_STORAGE_KEYS.CAPTURE_LOOP_SEC, state.captureLoopSec);
      toast(state.captureLoopSec > 0 ? `WebM Loop Duration: ${state.captureLoopSec}s` : 'WebM Capture: Continuous');
    };
  }

  const autoEqSel = $('tcAutoEqPresetSelect');
  if (autoEqSel) {
    autoEqSel.onchange = () => {
      const val = autoEqSel.value;
      if (!val) {
        clearAutoEqProfileUI();
        return;
      }
      if (val === 'custom') return;
      const prof = BUILTIN_AUTOEQ_PROFILES.find((p) => p.id === val);
      if (prof) applyAutoEqProfileText(prof.text, prof.name, prof.id);
    };
  }
  const btnImportAutoEq = $('btnImportAutoEq');
  const autoEqFileInput = $('tcAutoEqFileInput');
  if (btnImportAutoEq && autoEqFileInput) {
    btnImportAutoEq.onclick = () => autoEqFileInput.click();
    autoEqFileInput.onchange = async () => {
      const f = autoEqFileInput.files?.[0];
      if (f) await importAutoEqFile(f);
      autoEqFileInput.value = '';
    };
  }
  const btnCalBypass = $('btnCalBypass');
  if (btnCalBypass) {
    btnCalBypass.onclick = () => setCalibrationBypass(!state.calEqBypass);
  }

  // Phase 11: Dynamic EQ (3-Band) & Room / Speaker EQ controls
  const chkDynEq = $('chkDynEqEnabled');
  if (chkDynEq) {
    chkDynEq.onchange = (e) => setDynamicEqEnabled(e.target.checked);
  }
  for (let i = 0; i < 3; i++) {
    const thr = $(`tcDynEqThr${i}`);
    const rng = $(`tcDynEqRng${i}`);
    if (thr) thr.oninput = () => setDynamicEqBandParam(i, { thresholdDb: Number(thr.value) });
    if (rng) rng.oninput = () => setDynamicEqBandParam(i, { maxRangeDb: Number(rng.value) });
  }
  const btnImpRoom = $('btnImportRoomEq');
  const roomFileIn = $('tcRoomEqFileInput');
  if (btnImpRoom && roomFileIn) {
    btnImpRoom.onclick = () => roomFileIn.click();
    roomFileIn.onchange = async () => {
      const f = roomFileIn.files?.[0];
      if (f) {
        try {
          const text = await f.text();
          const label = String(f.name || 'Room EQ').replace(/\.(txt|json)$/i, '');
          applyRoomEqProfileText(text, label);
        } catch {
          toast('Could not read Room EQ file');
        }
      }
      roomFileIn.value = '';
    };
  }
  const btnBindRoom = $('btnBindRoomEqSink');
  if (btnBindRoom) btnBindRoom.onclick = () => bindCurrentCalibrationToActiveSink();
  const btnRoomBp = $('btnRoomEqBypass');
  if (btnRoomBp) btnRoomBp.onclick = () => setRoomEqBypass(!state.roomEqBypass);
  const btnClearRoom = $('btnClearRoomEq');
  if (btnClearRoom) btnClearRoom.onclick = () => clearRoomEqProfileUI();

  const irDropzone = $('sfcIrDropzone');
  const irFileInput = $('sfcIrFileInput');
  const btnLoadIr = $('btnLoadCustomIr');
  const btnClearIr = $('btnClearCustomIr');
  if (btnLoadIr && irFileInput) {
    btnLoadIr.onclick = (e) => { e.stopPropagation(); irFileInput.click(); };
  }
  if (btnClearIr) {
    btnClearIr.onclick = (e) => { e.stopPropagation(); clearCustomIrUI(); };
  }
  if (irFileInput) {
    irFileInput.onchange = async () => {
      const f = irFileInput.files?.[0];
      if (f) await loadCustomIrFile(f);
      irFileInput.value = '';
    };
  }
  if (irDropzone && irFileInput) {
    irDropzone.onclick = (e) => {
      if (e.target.closest?.('button')) return;
      irFileInput.click();
    };
    irDropzone.ondragover = (e) => {
      e.preventDefault();
      irDropzone.classList.add('is-dragover');
    };
    irDropzone.ondragleave = () => irDropzone.classList.remove('is-dragover');
    irDropzone.ondrop = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      irDropzone.classList.remove('is-dragover');
      const f = e.dataTransfer?.files?.[0];
      if (f) await loadCustomIrFile(f);
    };
  }

  // Click-to-arm MIDI Learn targets inside Mastering & Soundfield Consoles
  const armMidiTargetFromClick = (e) => {
    if (!midi.learnModeActive) return;
    const targetEl = e.target.closest?.('[data-midi-target], input[data-geq]');
    if (!targetEl) return;
    const key = targetEl.dataset.midiTarget
      || (targetEl.dataset.geq !== undefined ? `geq${targetEl.dataset.geq}` : '');
    if (!key) return;
    midi.armTarget?.(key);
    syncMidiLearnUI();
    toast(`MIDI Learn: Move a hardware knob for ${midi.bindings[key]?.label || key}`);
  };
  $('tuningConsole')?.addEventListener('pointerdown', armMidiTargetFromClick, { capture: true });
  $('soundfieldConsole')?.addEventListener('pointerdown', armMidiTargetFromClick, { capture: true });

  // Sync manual console changes bidirectionally across primary and pop-out windows
  const notifyConsoleEdited = () => {
    if (!_applyingRemoteSync) {
      window.setTimeout(() => broadcastConsoleState('ui-edit'), 0);
    }
  };
  $('tuningConsole')?.addEventListener('change', notifyConsoleEdited);
  $('soundfieldConsole')?.addEventListener('change', notifyConsoleEdited);

  const btnEq5 = $('btnTcTabEq5');
  const btnGeq10 = $('btnTcTabGeq10');
  const btnPeq4 = $('btnTcTabPeq4');
  if (btnEq5) btnEq5.onclick = () => setTcEqTab('eq5');
  if (btnGeq10) btnGeq10.onclick = () => setTcEqTab('geq10');
  if (btnPeq4) btnPeq4.onclick = () => setTcEqTab('peq4');

  const sfcDecay = $('sfcDecayScale');
  if (sfcDecay) sfcDecay.oninput = (e) => setAcousticParams({ decayScale: Number(e.target.value) }, { silent: true });
  const sfcPre = $('sfcPreDelay');
  if (sfcPre) sfcPre.oninput = (e) => setAcousticParams({ preDelayMs: Number(e.target.value) }, { silent: true });
  const sfcEl = $('sfcEarlyLate');
  if (sfcEl) sfcEl.oninput = (e) => setAcousticParams({ earlyLateBalance: Number(e.target.value) }, { silent: true });
  const sfcHf = $('sfcHfDamping');
  if (sfcHf) sfcHf.oninput = (e) => setAcousticParams({ hfDamping: Number(e.target.value) }, { silent: true });
  const sfcWet = $('sfcWetMix');
  if (sfcWet) sfcWet.oninput = (e) => setSoundfieldMix(Number(e.target.value), { silent: true });
  syncAutoEqUI();
  syncCustomIrUI();
  syncMidiLearnUI();

  initEqCanvasController();
  renderStudioScenesBar();
  $('btnSaveStudioScene')?.addEventListener('click', () => saveCurrentToStudioScene());
  $('btnResetStudioScenes')?.addEventListener('click', () => {
    studioScenesBank.resetAll();
    state.activeStudioSceneSlot = -1;
    renderStudioScenesBar();
    toast('Studio Scenes reset to 8 factory defaults');
  });
  const dirSel = $('tcSetlistDirectorSelect');
  if (dirSel) {
    dirSel.value = String(setlistDirector.intervalBars);
    dirSel.onchange = () => setSetlistDirectorBars(dirSel.value);
  }

  // Interactive Hardware Decks, Frutiger Aero Skins, Pro-Q 2D Sculpting, & Loudness Radar Target Selector
  DOM.stageCanvas.addEventListener('contextmenu', (e) => {
    if (canvasEngine.active && (canvasEngine.mode === 'proq' || isAlienMode(canvasEngine.mode) || isFalloutMode(canvasEngine.mode))) {
      e.preventDefault();
    }
  });
  DOM.stageCanvas.addEventListener('pointerdown', (e) => {
    if (e.altKey || !canvasEngine.active) return;
    const rect = getStageBounds();
    const px = e.clientX - rect.left, py = e.clientY - rect.top;
    if (canvasEngine.mode === 'proq') {
      if (e.button === 2) {
        const hit = canvasEngine.findProQBandAt?.(px, py) ?? canvasEngine.proqHoverBand;
        if (hit >= 0) {
          audio.setEqSoloBand(hit);
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      if (canvasEngine.handleProQPointerDown(px, py, e.shiftKey)) {
        e.stopPropagation();
        return;
      }
    }
    if (canvasEngine.mode === 'radar' && canvasEngine.handleRadarPointerDown(px, py)) {
      e.stopPropagation();
      return;
    }
    if (canvasEngine.mode === 'spectrogram' && canvasEngine.handleSpecPointerDown(px, py)) {
      e.stopPropagation();
      return;
    }
    if (canvasEngine.mode === 'correlometer' && canvasEngine.handleCorrelometerPointerDown(px, py)) {
      e.stopPropagation();
      return;
    }
    if (canvasEngine.mode === 'tonnetz' && canvasEngine.handleTonnetzPointerDown(px, py)) {
      e.stopPropagation();
      return;
    }
    if (isAeroMode(canvasEngine.mode) && canvasEngine.aero?.handlePointerDown(px, py)) {
      e.stopPropagation();
      return;
    }
    if (isWinMode(canvasEngine.mode) && canvasEngine.win?.handlePointerDown(px, py)) {
      e.stopPropagation();
      return;
    }
    if (isClassicAbsMode(canvasEngine.mode) && canvasEngine.cls?.handlePointerDown(px, py)) {
      e.stopPropagation();
      return;
    }
    if (isArtMode(canvasEngine.mode) && canvasEngine.art?.handlePointerDown(px, py)) {
      e.stopPropagation();
      return;
    }
    if (isHokusaiMode(canvasEngine.mode) && canvasEngine.hokusai?.handlePointerDown(px, py)) {
      e.stopPropagation();
      return;
    }
    if (isWylandMode(canvasEngine.mode) && canvasEngine.wyland?.handlePointerDown(px, py)) {
      e.stopPropagation();
      return;
    }
    if (isPhenomenaMode(canvasEngine.mode) && canvasEngine.phenomena?.handlePointerDown(px, py)) {
      e.stopPropagation();
      return;
    }
    if (isSkunkWorksMode(canvasEngine.mode) && canvasEngine.skunk?.handlePointerDown(px, py)) {
      e.stopPropagation();
      return;
    }
    if (isSonicArchMode(canvasEngine.mode) && canvasEngine.arch?.handlePointerDown(px, py)) {
      e.stopPropagation();
      return;
    }
    if (isRetroMode(canvasEngine.mode) && canvasEngine.retro?.handlePointerDown(px, py)) {
      e.stopPropagation();
      return;
    }
    if (e.button === 2 && (isAlienMode(canvasEngine.mode) || isFalloutMode(canvasEngine.mode))) {
      const band = isAlienMode(canvasEngine.mode)
        ? (canvasEngine.alien?.findEqBandAt(px, py) ?? -1)
        : (canvasEngine.fallout?.findEqBandAt(px, py) ?? -1);
      if (band >= 0) {
        audio.setEqSoloBand(band);
        const rel = () => {
          audio.setEqSoloBand(-1);
          window.removeEventListener('pointerup', rel);
          window.removeEventListener('pointercancel', rel);
        };
        window.addEventListener('pointerup', rel);
        window.addEventListener('pointercancel', rel);
        e.stopPropagation();
        return;
      }
    }
    if (isAlienMode(canvasEngine.mode) && canvasEngine.alien?.handlePointerDown(px, py, e.shiftKey)) {
      e.stopPropagation();
      return;
    }
    if (isFalloutMode(canvasEngine.mode) && canvasEngine.fallout?.handlePointerDown(px, py, e.shiftKey)) {
      e.stopPropagation();
      return;
    }
    if (String(canvasEngine.mode || '').startsWith('hifi8-') && canvasEngine.hifi8?.handlePointerDown?.(px, py)) {
      e.stopPropagation();
      return;
    }
    if (canvasEngine.isHeritageDeckMode?.(canvasEngine.mode) && canvasEngine.handleDeckPointerDown?.(px, py)) {
      e.stopPropagation();
      return;
    }
    if (isHardwareDeckMode(canvasEngine.mode) && canvasEngine.sony.handlePointerDown(px, py)) {
      e.stopPropagation();
      return;
    }
    if (isCarAudioMode(canvasEngine.mode) && canvasEngine.car.handlePointerDown(px, py)) {
      e.stopPropagation();
    }
  });
  DOM.stageCanvas.addEventListener('dblclick', (e) => {
    if (!canvasEngine.active) return;
    const rect = getStageBounds();
    const px = e.clientX - rect.left, py = e.clientY - rect.top;
    if (canvasEngine.mode === 'proq') {
      canvasEngine.handleProQDoubleClick(px, py);
    } else if (isCarAudioMode(canvasEngine.mode)) {
      canvasEngine.car.handleDoubleClick(px, py);
    } else if (isWinMode(canvasEngine.mode)) {
      canvasEngine.win?.handleDoubleClick(px, py);
    } else if (isAlienMode(canvasEngine.mode)) {
      canvasEngine.alien?.handleDoubleClick(px, py);
    } else if (isFalloutMode(canvasEngine.mode)) {
      canvasEngine.fallout?.handleDoubleClick(px, py);
    }
  });
  DOM.stageCanvas.addEventListener('wheel', (e) => {
    if (!canvasEngine.active) return;
    const rect = getStageBounds();
    const px = e.clientX - rect.left, py = e.clientY - rect.top;
    let handled = false;
    if (canvasEngine.mode === 'proq') {
      handled = canvasEngine.handleProQWheel(px, py, e.deltaY);
    } else if (isCarAudioMode(canvasEngine.mode)) {
      handled = canvasEngine.car.handleWheel(px, py, e.deltaY);
    } else if (isWinMode(canvasEngine.mode)) {
      handled = Boolean(canvasEngine.win?.handleWheel(px, py, e.deltaY));
    } else if (isAlienMode(canvasEngine.mode)) {
      handled = Boolean(canvasEngine.alien?.handleWheel(px, py, e.deltaY));
    } else if (isFalloutMode(canvasEngine.mode)) {
      handled = Boolean(canvasEngine.fallout?.handleWheel(px, py, e.deltaY));
    }
    if (handled) e.preventDefault();
  }, { passive: false });
  window.addEventListener('pointermove', (e) => {
    if (!canvasEngine.active) return;
    const rect = getStageBounds();
    const px = e.clientX - rect.left, py = e.clientY - rect.top;
    if (canvasEngine.mode === 'proq') {
      const over = canvasEngine.handleProQPointerMove(px, py);
      const isLim = canvasEngine.proqDragLimiter || canvasEngine.proqHoverLimiter;
      const isChip = canvasEngine.proqHoverChip >= 0;
      setStyle(DOM.stageCanvas, 'cursor', isChip ? 'pointer' : isLim ? 'ns-resize' : (over || canvasEngine.proqDragBand >= 0 ? 'grab' : ''));
      return;
    }
    if (canvasEngine.mode === 'radar') {
      const over = canvasEngine.handleRadarPointerMove(px, py);
      setStyle(DOM.stageCanvas, 'cursor', over ? 'pointer' : '');
      return;
    }
    if (canvasEngine.mode === 'spectrogram') {
      const over = canvasEngine.handleSpecPointerMove(px, py);
      setStyle(DOM.stageCanvas, 'cursor', over ? 'pointer' : '');
      return;
    }
    if (canvasEngine.mode === 'correlometer') {
      const over = canvasEngine.handleCorrelometerPointerMove(px, py);
      setStyle(DOM.stageCanvas, 'cursor', over ? 'pointer' : '');
      return;
    }
    if (canvasEngine.mode === 'tonnetz') {
      const over = canvasEngine.handleTonnetzPointerMove(px, py);
      setStyle(DOM.stageCanvas, 'cursor', over ? 'pointer' : '');
      return;
    }
    if (isCarAudioMode(canvasEngine.mode)) {
      const over = canvasEngine.car.handlePointerMove(px, py);
      setStyle(DOM.stageCanvas, 'cursor', canvasEngine.car.dragHitIdx >= 0 ? 'grabbing' : (over ? 'pointer' : ''));
      return;
    }
    if (isAeroMode(canvasEngine.mode)) {
      const over = canvasEngine.aero?.handlePointerMove(px, py);
      setStyle(DOM.stageCanvas, 'cursor', over ? 'pointer' : '');
      return;
    }
    if (isWinMode(canvasEngine.mode)) {
      const wSuite = canvasEngine.win;
      const over = wSuite?.handlePointerMove(px, py);
      setStyle(DOM.stageCanvas, 'cursor', (wSuite && (wSuite.eqDragSlider >= 0 || wSuite.dragHitIdx >= 0)) ? 'grabbing' : (over ? 'pointer' : ''));
      return;
    }
    if (isClassicAbsMode(canvasEngine.mode)) {
      const over = canvasEngine.cls?.handlePointerMove(px, py);
      setStyle(DOM.stageCanvas, 'cursor', over ? 'pointer' : '');
      return;
    }
    if (isArtMode(canvasEngine.mode)) {
      const over = canvasEngine.art?.handlePointerMove(px, py);
      setStyle(DOM.stageCanvas, 'cursor', over ? 'pointer' : '');
      return;
    }
    if (isHokusaiMode(canvasEngine.mode)) {
      const over = canvasEngine.hokusai?.handlePointerMove(px, py);
      setStyle(DOM.stageCanvas, 'cursor', over ? 'pointer' : '');
      return;
    }
    if (isWylandMode(canvasEngine.mode)) {
      const over = canvasEngine.wyland?.handlePointerMove(px, py);
      setStyle(DOM.stageCanvas, 'cursor', over ? 'pointer' : '');
      return;
    }
    if (isPhenomenaMode(canvasEngine.mode)) {
      const over = canvasEngine.phenomena?.handlePointerMove(px, py);
      setStyle(DOM.stageCanvas, 'cursor', over ? 'pointer' : '');
      return;
    }
    if (isSkunkWorksMode(canvasEngine.mode)) {
      const over = canvasEngine.skunk?.handlePointerMove(px, py);
      setStyle(DOM.stageCanvas, 'cursor', over ? 'pointer' : '');
      return;
    }
    if (isSonicArchMode(canvasEngine.mode)) {
      const over = canvasEngine.arch?.handlePointerMove(px, py);
      setStyle(DOM.stageCanvas, 'cursor', over ? 'pointer' : '');
      return;
    }
    if (isRetroMode(canvasEngine.mode)) {
      const over = canvasEngine.retro?.handlePointerMove(px, py);
      setStyle(DOM.stageCanvas, 'cursor', over ? 'pointer' : '');
      return;
    }
    if (isAlienMode(canvasEngine.mode)) {
      const a = canvasEngine.alien;
      const over = a?.handlePointerMove(px, py);
      const c = !a ? ''
        : (a.dragEqBand >= 0 || a.hoverEqBand >= 0) ? 'grab'
        : (a.dragLimiter || a.hoverLimiter) ? 'ns-resize'
        : (over || a.dragHitIdx >= 0) ? 'pointer' : '';
      setStyle(DOM.stageCanvas, 'cursor', c);
      return;
    }
    if (isFalloutMode(canvasEngine.mode)) {
      const f = canvasEngine.fallout;
      const over = f?.handlePointerMove(px, py);
      const c = !f ? ''
        : (f.eqDragBand >= 0 || f.eqHoverBand >= 0) ? 'grab'
        : (f._eqLimDrag || f._eqLimHover) ? 'ns-resize'
        : (over || f.dragHitIdx >= 0) ? 'pointer' : '';
      setStyle(DOM.stageCanvas, 'cursor', c);
      return;
    }
    if (String(canvasEngine.mode || '').startsWith('hifi8-')) {
      const over = canvasEngine.hifi8?.handlePointerMove?.(px, py);
      setStyle(DOM.stageCanvas, 'cursor', over || (canvasEngine.hifi8?.dragHitIdx ?? -1) >= 0 ? 'pointer' : '');
      return;
    }
    if (!isHardwareDeckMode(canvasEngine.mode) || !state.deckControls) {
      setStyle(DOM.stageCanvas, 'cursor', '');
      return;
    }
    if (canvasEngine.isHeritageDeckMode?.(canvasEngine.mode)) {
      const over = canvasEngine.handleDeckPointerMove?.(px, py);
      setStyle(DOM.stageCanvas, 'cursor', over || (canvasEngine.heritageDecks?.dragHitIdx ?? -1) >= 0 ? 'pointer' : '');
      return;
    }
    const over = canvasEngine.sony.handlePointerMove(px, py);
    setStyle(DOM.stageCanvas, 'cursor', over || canvasEngine.sony.dragHitIdx >= 0 ? 'pointer' : '');
  }, { passive: true });
  window.addEventListener('pointerup', () => {
    canvasEngine.handleDeckPointerUp?.();
    canvasEngine.sony.handlePointerUp();
    canvasEngine.car.handlePointerUp();
    canvasEngine.hifi8?.handlePointerUp?.();
    canvasEngine.aero?.handlePointerUp();
    canvasEngine.win?.handlePointerUp();
    canvasEngine.alien?.handlePointerUp();
    canvasEngine.fallout?.handlePointerUp();
    canvasEngine.handleProQPointerUp();
    if (audio.eqSoloBand >= 0) audio.setEqSoloBand(-1);
  }, { passive: true });

  $('btnPrevPreset').onclick = () => stepPreset(-1);
  $('btnNextPreset').onclick = () => stepPreset(1);
  $('presetChip').onclick = () => openGallery();
  const catBadgeEl = $('presetCatBadge');
  if (catBadgeEl) {
    catBadgeEl.title = 'Open Visuals Gallery filtered to this category';
    catBadgeEl.onclick = (e) => {
      e.stopPropagation();
      openGallery(activePreset?.category || 'All');
    };
  }
  const favDockBtn = $('btnFavActive');
  if (favDockBtn) {
    favDockBtn.onclick = () => {
      toggleFavorite(state.presetId);
      const isFav = state.favorites.includes(state.presetId);
      toast(isFav ? `Starred "${activePreset?.name || state.presetId}"` : `Removed "${activePreset?.name || state.presetId}" from Favorites`);
      if ($('gallery').classList.contains('open')) renderGalleryGrid();
    };
  }

  // Audio Transport + Horizontal EQ Line Toggle + Seamless A-B Section Loop
  $('btnPlay').onclick = () => {
    if (!audio.kind) {
      audio.startSynth('nocturne');
      dismissEmptyCue();
    } else if (!audio.togglePlayPause()) {
      audio.startSynth('nocturne');
      dismissEmptyCue();
    }
  };
  // Unified Single-Source-of-Truth EQ Line Popover (Bottom Dock)
  const btnEqLine = $('btnEqLine');
  const eqLinePopover = $('eqLinePopover');
  if (btnEqLine && eqLinePopover) {
    const closeEqPopover = () => {
      eqLinePopover.classList.add('hidden');
      btnEqLine.setAttribute('aria-expanded', 'false');
    };
    btnEqLine.onclick = (e) => {
      e.stopPropagation();
      const willOpen = eqLinePopover.classList.contains('hidden');
      eqLinePopover.classList.toggle('hidden', !willOpen);
      btnEqLine.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    };
    eqLinePopover.onclick = (e) => e.stopPropagation();
    document.addEventListener('pointerdown', (e) => {
      if (!eqLinePopover.classList.contains('hidden') && !e.target.closest?.('#eqLineWrap')) {
        closeEqPopover();
      }
    });
    $('eqModePills')?.querySelectorAll('.eq-mode-opt').forEach((opt) => {
      opt.onclick = () => {
        setEqMode(opt.dataset.eqMode || 'preset');
        closeEqPopover();
      };
    });
    setEqMode(state.eqMode, { silent: true });
  }

  // Global Top-Bar Color Tint & Palette Tray (Strictly Stage Color Tint)
  const btnColorTray = $('btnColorTray');
  const colorPopover = $('colorTrayPopover');
  if (btnColorTray && colorPopover) {
    btnColorTray.onclick = (e) => {
      e.stopPropagation();
      toggleColorTray();
    };
    colorPopover.onclick = (e) => e.stopPropagation();
    document.addEventListener('pointerdown', (e) => {
      if (!colorPopover.classList.contains('hidden') && !e.target.closest?.('#colorTrayWrap')) {
        setColorTrayOpen(false);
      }
    });
    $('colorTintSwatches')?.querySelectorAll('.ct-swatch').forEach((btn) => {
      btn.onclick = () => {
        const hex = btn.dataset.tint || '';
        setColorTint(hex, hex ? Math.max(0.28, state.colorTintStrength || 0.42) : 0);
      };
    });
    const customIn = $('colorTintCustom');
    if (customIn) {
      customIn.oninput = () => setColorTint(customIn.value, Math.max(0.28, state.colorTintStrength || 0.42), { silent: true });
    }
    const strSl = $('colorTintStrength');
    if (strSl) {
      strSl.oninput = () => {
        const val = Number(strSl.value) || 0;
        const hex = state.colorTintHex || $('colorTintCustom')?.value || '#38bdf8';
        setColorTint(val > 0.01 ? hex : '', val, { silent: true });
      };
    }
    const rstBtn = $('btnColorTintReset');
    if (rstBtn) {
      rstBtn.onclick = () => setColorTint('', 0.42);
    }
    const chkMatch = $('chkMatchAlbumArtTint');
    if (chkMatch) {
      chkMatch.checked = Boolean(state.smtcAutoTint);
      chkMatch.onchange = () => {
        state.smtcAutoTint = Boolean(chkMatch.checked);
        store.set(SONORA_STORAGE_KEYS.SMTC_AUTO_TINT, state.smtcAutoTint);
        if (state.smtcAutoTint && state.smtcState?.active && state.smtcState?.tintHex) {
          setColorTint(state.smtcState.tintHex, state.colorTintStrength, { silent: true });
          toast(`Matched album art tint: ${state.smtcState.tintHex.toUpperCase()}`);
        } else {
          toast(state.smtcAutoTint ? 'Album Art Tint Matching enabled' : 'Album Art Tint Matching disabled');
        }
      };
    }
    const chkKh = $('chkKeyHarmonicAutoTint');
    if (chkKh) {
      chkKh.checked = Boolean(state.keyHarmonicAutoTint);
      chkKh.onchange = () => setKeyHarmonicAutoTint(chkKh.checked);
    }
    setColorTint(state.colorTintHex, state.colorTintStrength, { silent: true });
  }
  $('btnPrevTrack').onclick = () => audio.prevTrack();
  $('btnNextTrack').onclick = () => audio.nextTrack();
  $('btnABLoop').onclick = () => {
    const mode = audio.toggleABLoop();
    syncABLoopButton();
    if (mode === 'A') toast(`Loop Point A set at ${fmtTime(audio.abPointA)}`);
    else if (mode === 'AB') toast(`Seamless A-B Loop: ${fmtTime(audio.abPointA)} → ${fmtTime(audio.abPointB)}`);
    else toast('A-B Loop cleared');
  };
  DOM.seek.oninput = () => {
    if (audio.audioEl && isFinite(audio.audioEl.duration)) {
      audio.audioEl.currentTime = (Number(DOM.seek.value) / 1000) * audio.audioEl.duration;
    }
  };
  document.addEventListener('pointerdown', (e) => { if (e.target.id === 'seek') seekDragging = true; });
  document.addEventListener('pointerup', () => { seekDragging = false; });

  // Settings Drawer
  $('drawerTabs').querySelectorAll('button').forEach((b) => {
    b.onclick = () => switchDrawerTab(b.dataset.tab);
  });
  $('btnCloseDrawer').onclick = closeDrawer;
  $('scrim').onclick = closeDrawer;
  $('btnSaveCustom').onclick = saveCustomPreset;
  $('btnResetPreset').onclick = () => {
    delete state.overrides[state.presetId];
    store.set(SONORA_STORAGE_KEYS.OVERRIDES, state.overrides);
    applyPreset(state.presetId, { silent: true });
    toast('Visual restored to factory calibration');
  };

  // Visuals Studio Atlas (Two-Pane Suite Navigator & Preset Browser)
  $('btnCloseGallery').onclick = closeGallery;
  $('gallery').onclick = (e) => { if (e.target.id === 'gallery') closeGallery(); };
  $('presetSearch').oninput = (e) => { state.search = e.target.value; renderGalleryGrid(); };
  const suiteFilterInp = $('suiteFilterInput');
  if (suiteFilterInp) {
    suiteFilterInp.oninput = (e) => {
      state.suiteFilter = e.target.value;
      renderAtlasSidebar();
    };
  }
  const btnClearSearch = $('btnClearPresetSearch');
  if (btnClearSearch) {
    btnClearSearch.onclick = () => {
      const inp = $('presetSearch');
      if (inp) inp.value = '';
      state.search = '';
      renderGalleryGrid();
      inp?.focus();
    };
  }
  const sortSel = $('presetSortSelect');
  if (sortSel) {
    sortSel.value = state.gallerySort || 'curated';
    sortSel.onchange = (e) => {
      state.gallerySort = e.target.value || 'curated';
      store.set(SONORA_STORAGE_KEYS.GALLERY_SORT, state.gallerySort);
      if (state.category === 'Directory') state.category = 'All';
      renderAtlasSidebar();
      renderGalleryGrid();
    };
  }
  const viewToggle = $('atlasViewToggle');
  if (viewToggle) {
    viewToggle.querySelectorAll('button').forEach((b) => {
      b.onclick = () => {
        state.galleryView = b.dataset.view || 'grid';
        store.set(SONORA_STORAGE_KEYS.GALLERY_VIEW, state.galleryView);
        viewToggle.querySelectorAll('button').forEach((el) => el.classList.toggle('active', el === b));
        if (state.category === 'Directory') state.category = 'All';
        renderAtlasSidebar();
        renderGalleryGrid();
      };
    });
  }
  const btnToggleNav = $('btnToggleAtlasNav');
  if (btnToggleNav) {
    btnToggleNav.onclick = () => {
      const shell = document.querySelector('#gallery .atlas-shell');
      const isCurrentlyOpen = Boolean(shell?.classList.contains('nav-open') || $('atlasSidebar')?.classList.contains('mobile-open'));
      setAtlasSidebarOpen(!isCurrentlyOpen);
    };
  }
  const btnCloseNav = $('btnCloseAtlasNav');
  if (btnCloseNav) btnCloseNav.onclick = () => setAtlasSidebarOpen(false);
  const sbBackdrop = $('atlasSidebarBackdrop');
  if (sbBackdrop) sbBackdrop.onclick = () => setAtlasSidebarOpen(false);

  const quickModeSel = $('atlasQuickModeSelect');
  if (quickModeSel) {
    syncDirectoryModeSelectors();
    quickModeSel.onchange = () => setDirectoryMode(quickModeSel.value);
  }

  const btnAtlasPrev = $('btnAtlasPrev');
  if (btnAtlasPrev) btnAtlasPrev.onclick = () => stepPreset(-1);
  const btnAtlasNext = $('btnAtlasNext');
  if (btnAtlasNext) btnAtlasNext.onclick = () => stepPreset(1);
  const btnAtlasFavNow = $('btnAtlasFavNow');
  if (btnAtlasFavNow) {
    btnAtlasFavNow.onclick = () => {
      toggleFavorite(state.presetId);
      renderAtlasSidebar();
      renderGalleryGrid();
    };
  }
  const btnNowSuite = $('atlasNowSuiteBtn');
  if (btnNowSuite) {
    btnNowSuite.onclick = () => {
      const cur = presetById(state.presetId);
      if (cur?.category) selectAtlasCategory(cur.category, { clearSearch: true });
    };
  }
  const btnSurprise = $('btnGallerySurprise');
  if (btnSurprise) {
    btnSurprise.onclick = () => {
      const candidatePool = lastFilteredGalleryItems.length ? lastFilteredGalleryItems : [];
      const pool = candidatePool.length ? candidatePool : getActivePlaybackList();
      if (!pool.length) return;
      let pick = pool[Math.floor(Math.random() * pool.length)];
      if (pool.length > 1 && pick.id === state.presetId) {
        pick = pool[(pool.indexOf(pick) + 1) % pool.length];
      }
      applyPreset(pick.id);
      closeGallery();
    };
  }
  const engPills = $('engineFilterPills');
  if (engPills) {
    engPills.querySelectorAll('button').forEach((b) => {
      b.onclick = () => {
        state.tierFilter = b.dataset.tier || 'all';
        state.engineFilter = b.dataset.eng || 'all';
        engPills.querySelectorAll('button').forEach((el) => el.classList.toggle('active', el === b));
        if (state.category === 'Directory' && state.tierFilter !== 'all') {
          state.category = 'All';
          renderAtlasSidebar();
        }
        renderGalleryGrid();
      };
    });
  }
  $('btnExportPresets').onclick = exportPresetsJson;
  $('btnImportPresets').onclick = () => $('importInput').click();
  $('btnUnload3D').onclick = unload3DEngine;
  $('glQualityPills').querySelectorAll('button').forEach((b) => {
    b.onclick = () => {
      state.glQuality = Number(b.dataset.q);
      store.set(SONORA_STORAGE_KEYS.GL_QUALITY, state.glQuality);
      webglEngine.setQuality(state.glQuality);
      cinemaEngine.setQuality(state.glQuality);
      sync3DStatusUI();
      updatePerfHudLabels();
      toast(`3D Render Scale: ${state.glQuality}×`);
    };
  });

  const selWorldsRp = $('selWorldsRenderProfile');
  if (selWorldsRp) {
    selWorldsRp.value = state.renderProfile;
    selWorldsRp.onchange = (e) => setRenderProfile(e.target.value);
  }
  const chkWorldsGov = $('chkWorldsAdaptiveGov');
  if (chkWorldsGov) {
    chkWorldsGov.checked = !!state.adaptiveGovernor;
    chkWorldsGov.onchange = (e) => setAdaptiveGovernor(e.target.checked);
  }

  // Command Palette & Shortcuts
  $('cmdOverlay').onclick = (e) => { if (e.target.id === 'cmdOverlay') closeCmdPalette(); };
  $('cmdInput').oninput = (e) => { cmdIndex = 0; renderCmdList(e.target.value); };
  $('btnCloseHelp').onclick = closeHelp;
  $('help').onclick = (e) => { if (e.target.id === 'help') closeHelp(); };

  // Alt+Click Reference Crosshair Pinning
  DOM.stageWrap.addEventListener('click', (e) => {
    if (e.altKey) {
      e.preventDefault();
      const r = getStageBounds();
      togglePinAt(e.clientX - r.left, e.clientY - r.top, r.width, r.height);
    }
  });
  DOM.pinLabel.onclick = clearPinMarker;

  // File Inputs
  $('fileInput').onchange = (e) => {
    handleIncomingAudioFiles(e.target.files);
    e.target.value = '';
  };
  $('importInput').onchange = (e) => {
    importPresetsJson(e.target.files[0]);
    e.target.value = '';
  };

  // Drag & Drop anywhere
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth++;
    $('dropZone').classList.add('active');
  });
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) $('dropZone').classList.remove('active');
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    $('dropZone').classList.remove('active');
    const files = Array.from(e.dataTransfer?.files || []);
    if (!files.length) return;
    handleIncomingAudioFiles(files);
  });

  // Pointer Wake + Stage-Relative Frequency Loupe
  window.addEventListener('mousemove', (e) => {
    wake();
    const r = getStageBounds();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    pointerPos.x = x;
    pointerPos.y = y;
    pointerPos.w = r.width;
    pointerPos.h = r.height;
    pointerPos.inside = x >= 0 && y >= 0 && x <= r.width && y <= r.height;
  }, { passive: true });
  window.addEventListener('mouseleave', () => {
    pointerPos.inside = false;
    DOM.loupe.classList.add('hidden');
  });
  window.addEventListener('mousedown', wake, { passive: true });
  window.addEventListener('resize', () => handleStageLayoutResize(), { passive: true });

  // Zero-CPU Background Sleep when minimized or tab hidden
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      analyzer.toggleAnalyzer(false);
    } else if (!state.desktopVisualsPaused) {
      lastRenderMs = performance.now();
      if (activePreset.engine === 'am') wakeAmEngine(3);
      scheduleNextTick();
    }
  });

  // Desktop Visibility State (pause visual rAF while keeping audio DSP output live)
  desktopBridge?.onVisibilityState?.((vis) => handleDesktopVisibilityState(vis));
  desktopBridge?.getVisibilityState?.()?.then?.((vis) => {
    if (vis) handleDesktopVisibilityState(vis);
  })?.catch?.(() => {});
  // Phase 11 Session Resilience: Sleep/Wake & GPU Process Reset Recovery
  desktopBridge?.onPowerState?.((st) => handlePowerStateChange(st));
  desktopBridge?.onGpuProcessReset?.((info) => handleGpuProcessReset(info));

  // Electron System Tray DSP Commands (bidirectional sync)
  desktopBridge?.onTrayDspCommand?.((cmd) => {
    handleTrayDspCommand(cmd, { fromLegacy: false });
  });

  // Electron System Tray Commands
  desktopBridge?.onTrayCommand?.((cmd) => {
    if (cmd === 'capture-system') triggerQuickSystemCapture();
    else if (cmd === 'open-sources') openSourceModal();
    else if (cmd === 'next-preset') stepPreset(1);
    else if (cmd === 'shuffle-preset') shufflePreset();
    else if (cmd === 'cycle-ui') cycleUIShell();
    else if (cmd === 'toggle-mini') setUIShell(state.ui === 'minimal' ? 'studio' : 'minimal');
    else if (cmd === 'toggle-ab-dry') handleTrayDspCommand({ type: 'toggle-ab-dry' }, { fromLegacy: true });
    else if (cmd === 'setup-vbcable') handleTrayDspCommand({ type: 'setup-vbcable' }, { fromLegacy: true });
    else if (cmd === 'restore-speakers') handleTrayDspCommand({ type: 'restore-speakers' }, { fromLegacy: true });
    else if (typeof cmd === 'string' && cmd.startsWith('soundfield:')) {
      handleTrayDspCommand({ type: 'set-soundfield', value: cmd.slice('soundfield:'.length) }, { fromLegacy: true });
    }
  });
}

/* ---------------- Zero-Allocation Precision Meters Dock Renderer ---------------- */
const MB_COLS = 130;
const mbAmp = new Float32Array(MB_COLS);
const mbBass = new Float32Array(MB_COLS);
const mbMid = new Float32Array(MB_COLS);
const mbHigh = new Float32Array(MB_COLS);
const MB_SPEC_BINS = new Uint16Array(65);
for (let i = 0; i <= 64; i++) {
  MB_SPEC_BINS[i] = (1 + Math.pow(i / 64, 1.8) * 380) | 0;
}
let mbCursor = 0;
let mbLen = 0;

function renderMetersBar(data) {
  if (isMetersBarSuspended()) return;
  let pk = 0;
  const tL = data.timeL;
  for (let i = 0; i < tL.length; i += 8) {
    const a = Math.abs(tL[i]);
    if (a > pk) pk = a;
  }
  mbAmp[mbCursor] = Math.min(1, pk * 1.15);
  mbBass[mbCursor] = data.bass;
  mbMid[mbCursor] = data.mid;
  mbHigh[mbCursor] = data.high;
  mbCursor = (mbCursor + 1) % MB_COLS;
  if (mbLen < MB_COLS) mbLen++;

  const isLight = isLightTheme();
  const dpr = 1;

  // 1. RGB Transient Waveform
  const wW = DOM.mbWave.width, wH = DOM.mbWave.height;
  mbWaveCtx.clearRect(0, 0, wW, wH);
  mbWaveCtx.fillStyle = isLight ? 'rgba(15,23,42,0.06)' : 'rgba(255,255,255,0.05)';
  mbWaveCtx.fillRect(0, Math.round(wH * 0.5), wW, 1);

  const step = wW / MB_COLS;
  const startIdx = (mbCursor - mbLen + MB_COLS) % MB_COLS;
  for (let i = 0; i < mbLen; i++) {
    const idx = (startIdx + i) % MB_COLS;
    const x = (MB_COLS - mbLen + i) * step;
    const bh = Math.max(dpr, mbAmp[idx] * (wH * 0.44));
    const r = Math.min(255, (65 + mbBass[idx] * 240 + mbMid[idx] * 80) | 0);
    const g = Math.min(255, (95 + mbMid[idx] * 185 + mbHigh[idx] * 110) | 0);
    const b = Math.min(255, (130 + mbHigh[idx] * 220) | 0);
    mbWaveCtx.fillStyle = hex12(r, g, b);
    mbWaveCtx.fillRect(x, wH * 0.5 - bh, Math.max(1.1 * dpr, step - 0.5), bh * 2);
  }

  // 2. RTA Spectrum Curve (32-bit float smoothed)
  const sW = DOM.mbSpec.width, sH = DOM.mbSpec.height;
  mbSpecCtx.clearRect(0, 0, sW, sH);
  mbSpecCtx.beginPath();
  mbSpecCtx.moveTo(0, sH - 1);
  const spec = data.specSmooth;
  const xStep = sW / 64;
  const maxBarH = Math.max(4, sH - 4 * dpr);
  if (spec) {
    for (let i = 0; i <= 64; i++) {
      const y = (sH - 1) - (spec[MB_SPEC_BINS[i]] || 0) * maxBarH;
      mbSpecCtx.lineTo(i * xStep, y);
    }
  } else {
    const f = data.freqMain;
    for (let i = 0; i <= 64; i++) {
      const y = (sH - 1) - ((f[MB_SPEC_BINS[i]] || 0) / 255) * maxBarH;
      mbSpecCtx.lineTo(i * xStep, y);
    }
  }
  mbSpecCtx.lineTo(sW, sH - 1);
  mbSpecCtx.closePath();
  mbSpecCtx.fillStyle = isLight ? 'rgba(2,132,199,0.20)' : 'rgba(56,189,248,0.22)';
  mbSpecCtx.fill();
  mbSpecCtx.strokeStyle = isLight ? '#0284c7' : '#38bdf8';
  mbSpecCtx.lineWidth = 1.35 * dpr;
  mbSpecCtx.stroke();

  // 3. True 1:1 Unclipped Stereo Lissajous Phase Scope
  const stW = DOM.mbStereo.width, stH = DOM.mbStereo.height;
  mbStereoCtx.clearRect(0, 0, stW, stH);
  const cx = stW * 0.5, cy = stH * 0.5;
  const rad = Math.max(6, Math.min(cx, cy) - 2.5 * dpr);
  mbStereoCtx.strokeStyle = isLight ? 'rgba(15,23,42,0.16)' : 'rgba(255,255,255,0.15)';
  mbStereoCtx.lineWidth = 1 * dpr;
  mbStereoCtx.beginPath();
  mbStereoCtx.arc(cx, cy, rad, 0, Math.PI * 2);
  mbStereoCtx.moveTo(cx, cy - rad);
  mbStereoCtx.lineTo(cx, cy + rad);
  mbStereoCtx.moveTo(cx - rad, cy);
  mbStereoCtx.lineTo(cx + rad, cy);
  mbStereoCtx.stroke();

  mbStereoCtx.save();
  mbStereoCtx.beginPath();
  mbStereoCtx.arc(cx, cy, rad, 0, Math.PI * 2);
  mbStereoCtx.clip();

  mbStereoCtx.beginPath();
  const tR = data.timeR;
  for (let i = 0; i < tL.length; i += 8) {
    const l = tL[i], r = tR[i];
    const x = cx + (r - l) * 0.7071 * rad * 0.92;
    const y = cy - (l + r) * 0.7071 * rad * 0.92;
    if (i === 0) mbStereoCtx.moveTo(x, y); else mbStereoCtx.lineTo(x, y);
  }
  mbStereoCtx.strokeStyle = '#10b981';
  mbStereoCtx.lineWidth = 1.25 * dpr;
  mbStereoCtx.stroke();
  mbStereoCtx.restore();

  setText(DOM.mbLufs, data.lufs > -68 ? data.lufs.toFixed(1) : '-∞');
  setText(DOM.mbLufsI, data.lufsI > -68 ? data.lufsI.toFixed(1) : '-∞');
  setText(DOM.mbPeak, data.truePeak > -80 ? data.truePeak.toFixed(1) : '-∞');
  setText(DOM.mbPitch, data.pitch.label);
}

/* ---------------- Live Audio Input Hub Meters & Silence Guidance ---------------- */
let _lastStatusLive = null;
let _lastStatusArmed = null;
let _lastSrcLive = null;
let _lastSrcArmed = null;
let _lastSrcDbTenths = -9999;
let _lastSrcRateTenths = -1;
let _lastSrcHintKind = -1;

function renderSourceHubMeters(data, t) {
  const peakMax = Math.max(data.dbPeakL, data.dbPeakR);
  if (peakMax > -75) {
    lastSignalMs = t;
  }

  const isLiveSource = !!audio.kind && audio.isPlaying();
  const waitingForAudio = audio.kind === 'system' && isLiveSource && (t - lastSignalMs > 3000);

  if (isLiveSource) {
    const liveOn = !waitingForAudio;
    if (_lastStatusLive !== liveOn) {
      _lastStatusLive = liveOn;
      DOM.statusDot.classList.toggle('live', liveOn);
    }
    if (_lastStatusArmed !== waitingForAudio) {
      _lastStatusArmed = waitingForAudio;
      DOM.statusDot.classList.toggle('armed', waitingForAudio);
    }
  }

  if (!DOM.sourceModal.classList.contains('open')) return;

  const normL = dbToNorm(data.dbPeakL);
  const normR = dbToNorm(data.dbPeakR);
  setStyle(DOM.srcMeterL, 'transform', scaleXStr(normL));
  setStyle(DOM.srcMeterR, 'transform', scaleXStr(normR));
  const dbTenths = peakMax > -85 ? Math.round(peakMax * 10) : -999;
  if (dbTenths !== _lastSrcDbTenths) {
    _lastSrcDbTenths = dbTenths;
    setText(DOM.srcDbReadout, dbTenths > -999 ? `${(dbTenths * 0.1).toFixed(1)} dB` : '-∞ dB');
  }

  const srcLiveOn = isLiveSource && !waitingForAudio;
  if (_lastSrcLive !== srcLiveOn) {
    _lastSrcLive = srcLiveOn;
    DOM.srcLiveDot.classList.toggle('live', srcLiveOn);
  }
  if (_lastSrcArmed !== waitingForAudio) {
    _lastSrcArmed = waitingForAudio;
    DOM.srcLiveDot.classList.toggle('armed', waitingForAudio);
  }
  setText(DOM.srcActiveLabel, audio.subLabel || 'No Active Input');

  if (!audio.kind) {
    if (_lastSrcHintKind !== 0) {
      _lastSrcHintKind = 0;
      setText(DOM.srcSilenceHint, 'Choose desktop audio, a browser tab, an audio interface, or a local track below.');
    }
  } else if (waitingForAudio) {
    if (_lastSrcHintKind !== 1) {
      _lastSrcHintKind = 1;
      setText(DOM.srcSilenceHint, 'Connected — waiting for audio signal. Start playback in your target app/tab, or select a different window or loopback device below.');
    }
  } else {
    const rateTenths = Math.round(data.sampleRate * 0.01);
    if (_lastSrcHintKind !== 2 || rateTenths !== _lastSrcRateTenths) {
      _lastSrcHintKind = 2;
      _lastSrcRateTenths = rateTenths;
      setText(DOM.srcSilenceHint, `Live stereo signal · ${(rateTenths * 0.1).toFixed(1)} kHz · 32-bit float DSP`);
    }
  }
}

/* ---------------- Master Zero-Allocation Up-to-240fps Render Loop ---------------- */
const BRAND_WEIGHTS = [0.55, 1.0, 0.78, 0.45];
let rafPending = false;
let rafId = 0;
let _lastTrayDspAbAt = 0;
let lastRenderMs = performance.now();
let fpsFrames = 0;
let fpsLastStamp = performance.now();
let _telePillFrames = 0;
let _telePillLastStamp = performance.now();
let _telePillLastFps = 60;
let _lastTelePillText = '';

function updateLiveTelemetryPill(nowMs = performance.now()) {
  const el = DOM.liveTelemetryPill;
  if (!el || !state.liveTelemetryPillOn) return;
  const elapsed = nowMs - _telePillLastStamp;
  if (elapsed >= 250 && _telePillFrames > 0) {
    _telePillLastFps = Math.round((_telePillFrames * 1000) / elapsed);
    _telePillFrames = 0;
    _telePillLastStamp = nowMs;
  } else if (elapsed > 1500) {
    _telePillFrames = 0;
    _telePillLastStamp = nowMs;
  }
  const tel = getPerfTelemetry();
  const isGpuTimer = tel.timingSource === 'gpu-timer';
  const msVal = isGpuTimer ? tel.gpuMs : tel.cpuMs;
  const gpuOrCpuLabel = `${Number(msVal || 0).toFixed(1)}ms ${isGpuTimer ? 'gpu' : 'cpu'}`;
  const tier = tel.qualityTierLabel || 'native-sharp';
  const text = `${_telePillLastFps} FPS · ${gpuOrCpuLabel} · ${tel.drawCalls} draws · ${tier}`;
  if (text !== _lastTelePillText) {
    _lastTelePillText = text;
    el.textContent = text;
  }
}

function setLiveTelemetryPill(on, { silent = false } = {}) {
  state.liveTelemetryPillOn = Boolean(on);
  const el = DOM.liveTelemetryPill;
  if (el) {
    el.classList.toggle('hidden', !state.liveTelemetryPillOn);
  }
  if (state.liveTelemetryPillOn) {
    _telePillFrames = 0;
    _telePillLastStamp = performance.now();
    updateLiveTelemetryPill(_telePillLastStamp);
  }
  if (!silent) {
    toast(state.liveTelemetryPillOn ? 'Live FPS / GPU Monitor: ON' : 'Live FPS / GPU Monitor: OFF');
  }
  return state.liveTelemetryPillOn;
}
let _lastTeleFreqTenths = -999;
let _lastTeleBpmVal = -1;
let _lastTeleLufsMode = '';
let _lastTeleLufsTenths = -9999;
let _lastTelePeakTenths = -9999;
let _lastTeleCrestTenths = -9999;
let _lastSeekVal = -1;
let _lastSeekSec = -1;

const _deckDspState = {
  soundfield: 'off',
  dbfb: false,
  dbfbFreq: 56,
  dsee: false,
  masterBypass: false,
  eqBypass: false,
  soundfieldMix: 0.16,
  roomSize: 0.5,
};

function syncDeckDspState(frameData = null) {
  const normSf = normalizeSoundfieldMode(state.soundfield);
  _deckDspState.soundfield = normSf;
  _deckDspState.dbfb = state.dbfb;
  _deckDspState.dbfbFreq = state.dbfbFreq;
  _deckDspState.dsee = state.dsee;
  _deckDspState.masterBypass = state.masterBypass;
  _deckDspState.eqBypass = state.eqBypass;
  _deckDspState.calBypass = Boolean(state.calEqBypass);
  _deckDspState.autoEqActive = Boolean(state.calEqProfile);
  _deckDspState.autoEqName = state.calEqProfile?.name || '';
  _deckDspState.soundfieldMix = state.soundfieldMix;
  _deckDspState.roomSize = state.roomSize;
  _deckDspState.sfDecayScale = state.sfDecayScale;
  _deckDspState.sfPreDelayMs = state.sfPreDelayMs;
  _deckDspState.crossfeedMode = normalizeCrossfeedMode(state.crossfeedMode);
  _deckDspState.customIrMeta = audio.getCustomIrMeta?.() || null;
  _deckDspState.smtcMeta = state.smtcState;
  canvasEngine.dspState = _deckDspState;
  canvasEngine.setDeckDspState?.(_deckDspState);
  canvasEngine.setDeckSmtcMeta?.(state.smtcState);
  splitCockpit?.setDspState?.(_deckDspState);
  splitCockpit?.setSmtcMeta?.(state.smtcState);
  if (canvasEngine.sony) canvasEngine.sony.dspState = _deckDspState;
  if (canvasEngine.car) canvasEngine.car.dspState = _deckDspState;
  if (canvasEngine.hifi8) canvasEngine.hifi8.dspState = _deckDspState;
  if (frameData && typeof frameData === 'object') {
    frameData.soundfield = state.masterBypass ? 'off' : normSf;
    frameData.dbfb = state.dbfb && !state.masterBypass;
    frameData.dbfbFreq = state.dbfbFreq;
    frameData.dsee = state.dsee && !state.masterBypass;
    frameData.crossfeedMode = state.masterBypass ? 'off' : normalizeCrossfeedMode(state.crossfeedMode);
    frameData.masterBypass = state.masterBypass;
    frameData.eqBypass = state.eqBypass;
    frameData.calBypass = Boolean(state.calEqBypass);
  }
}

function pushDesktopDspState() {
  desktopBridge?.notifyDspState?.({
    soundfield: normalizeSoundfieldMode(state.soundfield),
    abDry: Boolean(state.masterBypass),
    masterBypass: Boolean(state.masterBypass),
    dbfb: Boolean(state.dbfb),
    dsee: Boolean(state.dsee),
    crossfeedMode: normalizeCrossfeedMode(state.crossfeedMode),
    presetId: state.presetId,
  });
}

async function restoreSpeakersFromTray() {
  try {
    if (typeof audio.stopWindowsDspBridge === 'function') {
      await audio.stopWindowsDspBridge();
    } else if (typeof audio.stopDspBridge === 'function') {
      await audio.stopDspBridge();
    } else if (desktopBridge?.restoreSpeakersNow) {
      await desktopBridge.restoreSpeakersNow();
    }
    await refreshDspBridgeUI();
    toast('Physical Windows speakers restored');
  } catch (err) {
    toast(err?.message || 'Could not restore speakers automatically');
  }
}

function handleTrayDspCommand(cmd, { fromLegacy = false } = {}) {
  if (!cmd || typeof cmd !== 'object') return;
  const { type, value } = cmd;
  if (type === 'toggle-ab-dry') {
    if (fromLegacy && performance.now() - _lastTrayDspAbAt < 50) return;
    if (!fromLegacy) _lastTrayDspAbAt = performance.now();
    setMasterBypass(!state.masterBypass);
  } else if (type === 'set-ab-dry') {
    if (!fromLegacy) _lastTrayDspAbAt = performance.now();
    setMasterBypass(Boolean(value));
  } else if (type === 'set-soundfield') {
    setSoundfield(typeof value === 'string' && value ? value : 'off');
  } else if (type === 'setup-vbcable') {
    openSourceModal();
    $('dspBridgeSec')?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    toast('Use Install Virtual Audio Driver or run Install-Audio-Driver.cmd to set up VB-Cable.');
  } else if (type === 'restore-speakers') {
    restoreSpeakersFromTray();
  }
}

function handleDesktopVisibilityState(vis) {
  const nextPaused = Boolean(vis?.pauseVisuals);
  const wasPaused = Boolean(state.desktopVisualsPaused);
  state.desktopVisualsPaused = nextPaused;
  ambientBackdrop.setSystemTrayPaused?.(nextPaused);
  if (nextPaused) {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    rafPending = false;
    if (activePreset.engine === 'am') {
      analyzer.toggleAnalyzer(false);
    }
    return;
  }
  if (wasPaused || !rafPending) {
    lastRenderMs = performance.now();
    if (activePreset.engine === 'am') {
      wakeAmEngine(4);
    }
    scheduleNextTick();
  }
}

function dbToNorm(db) {
  return Math.max(0, Math.min(1, (db + 60) / 60));
}

function scheduleNextTick() {
  if (!rafPending && !document.hidden && !state.deterministicFrozen && !state.desktopVisualsPaused) {
    rafPending = true;
    rafId = requestAnimationFrame(tick);
  }
}

function tick(t) {
  rafPending = false;
  rafId = 0;
  if (document.hidden || state.deterministicFrozen || state.desktopVisualsPaused) return;

  // Drift-compensated frame pacing when user selects a specific cap < 240 FPS;
  // when targetFps === 0 (Auto VSync) or 240, render every single rAF natively up to 240Hz+
  if (state.targetFps > 0 && state.targetFps < 240) {
    const minDelta = (1000 / state.targetFps) - 0.75;
    if (t - lastRenderMs < minDelta) {
      scheduleNextTick();
      return;
    }
  }

  const rawDt = (t - lastRenderMs) * 0.001;
  const dtSec = rawDt > 0 ? Math.min(0.1, Math.max(0.001, rawDt)) : (1 / 60);
  lastRenderMs = t;

  const needPitch = activePresetNeedsPitch || state.surfPitch || state.ui === 'console' || (state.ui === 'meters' && !isMetersBarSuspended()) || state.keyHarmonicAutoTint;
  const needWave = canvasEngine.needsWave() || webglEngine.active || cinemaEngine.active || state.ui === 'meters';
  let data = audio.sample(t, canvasEngine.needsStereoFreq(), needPitch, needWave, dtSec, canvasEngine.needsPreSpec(), canvasEngine.needsMsSpec());
  if (activePreset?.id === 'lab-transfer-coherence' && audio.ctx?.state !== 'running' && !audio.isPlaying() && typeof audio.synthesizeTransferShowcaseTelemetry === 'function') {
    const tf = audio.synthesizeTransferShowcaseTelemetry({
      eqGains: state.eqGains,
      eqFreqs: state.eqFreqs,
      eqQs: state.eqQs,
      eqBypass: state.eqBypass,
      graphicEq10: state.graphicEq10,
      parametricEq4: state.parametricEq4,
      calEqProfile: state.calEqProfile,
      calBypass: state.calEqBypass,
      dbfb: state.dbfb,
      dbfbFreq: state.dbfbFreq,
      dbfbAmount: state.dbfbAmount,
      dsee: state.dsee,
      soundfield: state.soundfield,
      soundfieldMix: state.soundfieldMix,
      masterBypass: state.masterBypass,
    }, t * 0.001);
    data = { ...data, ...tf };
  }
  updateKeyHarmonicAutoTint(data, t);
  if (setlistDirector.intervalBars !== 'off') {
    const stepRes = setlistDirector.step({
      beatPhase: data.beatPhase,
      downbeatPulse: data.downbeatPulse,
      nowMs: t,
      currentSlotIdx: state.activeStudioSceneSlot >= 0 ? state.activeStudioSceneSlot : 0,
    });
    if (stepRes.triggeredSlotIdx !== null) {
      recallStudioScene(stepRes.triggeredSlotIdx, { silent: true });
    }
  }

  if (activePreset.engine === 'am') {
    if (audio.ctx.state === 'running' || audio.isPlaying() || analyzer.spinSpeed) {
      if (!analyzer.isOn) analyzer.toggleAnalyzer(true);
    } else if (amWakeFrames > 0) {
      amWakeFrames--;
    } else if (analyzer.isOn && data.peakHoldL <= -95 && data.peakHoldR <= -95) {
      let amStillUp = false;
      const bars = analyzer.getBars ? analyzer.getBars() : null;
      if (bars) {
        for (let i = 0; i < bars.length; i++) {
          const v = bars[i].value;
          if ((Array.isArray(v) ? (v[0] > 0.002 || v[1] > 0.002) : v > 0.002) || (bars[i].peak && bars[i].peak > 0.002)) {
            amStillUp = true;
            break;
          }
        }
      }
      if (!amStillUp) analyzer.toggleAnalyzer(false);
    }
  } else if (analyzer.isOn) {
    analyzer.toggleAnalyzer(false);
  }

  const tuned = (canvasEngine.active || (webglEngine.active && webglEngine.isMounted) || (cinemaEngine.active && cinemaEngine.isMounted))
    ? dynamicsTuner.process(data, dtSec)
    : null;
  if (canvasEngine.active) {
    syncDeckDspState(tuned.data);
    canvasEngine.render(tuned.data, t, tuned.dt);
  } else if (cinemaEngine.active && cinemaEngine.isMounted) {
    cinemaEngine.render(tuned.data, t, tuned.dt);
  } else if (webglEngine.active && webglEngine.isMounted) {
    webglEngine.render(tuned.data, t, tuned.dt);
  } else {
    const dp = dynamicsTuner.params;
    const rawRms = (data.rmsLin || 0) * dp.sensitivity * dp.rangeScale;
    const amE = rawRms > 0.0002 ? Math.min(1, Math.pow(rawRms, dp.gamma) * 3.2) : 0;
    const rate = amE > dynamicsTuner.liveEnergy ? 24 : 10;
    dynamicsTuner.liveEnergy += (amE - dynamicsTuner.liveEnergy) * (1 - Math.exp(-dtSec * rate));
    if (dynamicsTuner.liveEnergy < 0.001) dynamicsTuner.liveEnergy = 0;
  }

  ambientBackdrop.setSubBass?.(data.bass ?? 0);
  if (splitCockpit?.getState?.().enabled) {
    syncDeckDspState(tuned ? tuned.data : data);
    splitCockpit.render(tuned ? tuned.data : data, t, tuned ? tuned.dt : dtSec);
  }
  renderStageEqOverlay(tuned ? tuned.data : data, dtSec);

  if (!isMetersBarSuspended()) {
    renderMetersBar(data);
  }

  if (state.tuningOpen) {
    renderTuningConsoleGraph(data);
  }

  renderSourceHubMeters(data, t);

  // GPU-composited brand glyph bars (zero string allocations via LUT)
  const energy = Math.min(1, data.rmsLin * 4.2);
  for (let i = 0; i < DOM.brandBars.length; i++) {
    const sy = Math.max(0.2, Math.min(1, 0.22 + BRAND_WEIGHTS[i] * (0.24 + energy * 0.85)));
    setStyle(DOM.brandBars[i], 'transform', scaleYStr(sy));
  }

  // GPU-composited stereo meters + topbar input level bar
  const normL = dbToNorm(data.dbL);
  const normR = dbToNorm(data.dbR);
  const normMax = normL > normR ? normL : normR;
  setStyle(DOM.topInputMeter, 'transform', scaleXStr(normMax));

  const sxL = scaleXStr(normL);
  const sxR = scaleXStr(normR);
  setStyle(DOM.dockMeterL, 'transform', sxL);
  setStyle(DOM.dockMeterR, 'transform', sxR);
  if (state.ui === 'minimal') {
    setStyle(DOM.compactMeterL, 'transform', sxL);
    setStyle(DOM.compactMeterR, 'transform', sxR);
  }

  // Console Mastering Telemetry & Docked VU Bridge
  if (state.ui === 'console') {
    setStyle(DOM.vuFillL, 'transform', scaleYStr(normL));
    setStyle(DOM.vuFillR, 'transform', scaleYStr(normR));
    setStyle(DOM.vuPeakL, 'bottom', pctStr(dbToNorm(data.peakHoldL)));
    setStyle(DOM.vuPeakR, 'bottom', pctStr(dbToNorm(data.peakHoldR)));

    setText(DOM.teleNote, data.pitch.label);
    const freqTenths = data.pitch.freq > 0 ? Math.round(data.pitch.freq * 10) : -1;
    if (freqTenths !== _lastTeleFreqTenths) {
      _lastTeleFreqTenths = freqTenths;
      setText(DOM.teleFreq, freqTenths > 0 ? `${(freqTenths * 0.1).toFixed(1)} Hz` : '— Hz');
    }
    const centsNorm = (50 + Math.max(-50, Math.min(50, data.pitch.cents))) * 0.01;
    setStyle(DOM.teleCents, 'left', pctStr(centsNorm));

    const bpmInt = data.bpm > 0 ? data.bpm : 0;
    if (bpmInt !== _lastTeleBpmVal) {
      _lastTeleBpmVal = bpmInt;
      setText(DOM.teleBpm, bpmInt > 0 ? String(bpmInt) : '—');
    }
    if (state.lufsMode === 'LRA') {
      const lraTenths = Math.round((data.lra || 0) * 10);
      if (state.lufsMode !== _lastTeleLufsMode || lraTenths !== _lastTeleLufsTenths) {
        _lastTeleLufsMode = state.lufsMode;
        _lastTeleLufsTenths = lraTenths;
        setText(DOM.teleLufs, (lraTenths * 0.1).toFixed(1));
      }
    } else {
      const luVal = state.lufsMode === 'I' ? data.lufsI : state.lufsMode === 'M' ? data.lufsM : data.lufs;
      const luTenths = luVal > -69.5 ? Math.round(luVal * 10) : -999;
      if (state.lufsMode !== _lastTeleLufsMode || luTenths !== _lastTeleLufsTenths) {
        _lastTeleLufsMode = state.lufsMode;
        _lastTeleLufsTenths = luTenths;
        setText(DOM.teleLufs, luTenths > -999 ? (luTenths * 0.1).toFixed(1) : '-∞');
      }
    }
    const peakTenths = data.truePeak > -80 ? Math.round(data.truePeak * 10) : -999;
    if (peakTenths !== _lastTelePeakTenths) {
      _lastTelePeakTenths = peakTenths;
      setText(DOM.telePeak, peakTenths > -999 ? (peakTenths * 0.1).toFixed(1) : '-∞');
    }
    const crestTenths = Math.round(data.crest * 10);
    if (crestTenths !== _lastTeleCrestTenths) {
      _lastTeleCrestTenths = crestTenths;
      setText(DOM.teleCrest, (crestTenths * 0.1).toFixed(1));
    }

    setStyle(DOM.telePhase, 'left', pctStr((data.corr + 1) * 0.5));
    setStyle(DOM.telePhase, 'background', data.corr < -0.15 ? 'var(--danger)' : data.corr < 0.2 ? 'var(--accent-warm)' : 'var(--success)');
  }

  // File transport scrubber (supports both queue audioEl and ReferenceTrackPlayer)
  if (audio.kind === 'file' && audio.referencePlayer?.loaded) {
    const refSt = audio.getReferenceTrackState(_refStateScratch);
    if (refSt && refSt.duration > 0) {
      setStyle(DOM.seekFill, 'width', pctStr(refSt.progress));
      const seekVal = (refSt.progress * 1000 + 0.5) | 0;
      if (!seekDragging && seekVal !== _lastSeekVal) {
        _lastSeekVal = seekVal;
        DOM.seek.value = seekVal;
      }
      const curSec = refSt.currentTime | 0;
      if (curSec !== _lastSeekSec) {
        _lastSeekSec = curSec;
        setText(DOM.timeReadout, fmtTime(curSec));
      }
    }
    syncRefTrackPill(false);
  } else {
    if (audio.kind === 'file' && audio.audioEl && isFinite(audio.audioEl.duration) && audio.audioEl.duration > 0) {
      const frac = audio.audioEl.currentTime / audio.audioEl.duration;
      setStyle(DOM.seekFill, 'width', pctStr(frac));
      const seekVal = (frac * 1000 + 0.5) | 0;
      if (!seekDragging && seekVal !== _lastSeekVal) {
        _lastSeekVal = seekVal;
        DOM.seek.value = seekVal;
      }
      const curSec = audio.audioEl.currentTime | 0;
      if (curSec !== _lastSeekSec) {
        _lastSeekSec = curSec;
        setText(DOM.timeReadout, fmtTime(curSec));
      }
    }
    if (_refLastTitle) syncRefTrackPill(false);
  }

  updateLoupe(data);

  if (state.perfHudOn) {
    fpsFrames++;
    if (t - fpsLastStamp >= 450) {
      const elapsed = t - fpsLastStamp;
      const fps = Math.round((fpsFrames * 1000) / elapsed);
      const ms = (elapsed / Math.max(1, fpsFrames)).toFixed(1);
      setText(DOM.perfFps, `${fps} FPS · ${ms} ms`);
      updatePerfHudLabels();
      fpsFrames = 0;
      fpsLastStamp = t;
    }
  }

  if (state.liveTelemetryPillOn) {
    _telePillFrames++;
    if (t - _telePillLastStamp >= 250) {
      updateLiveTelemetryPill(t);
    }
  }

  scheduleNextTick();
}

/* ---------------- Permanent Deterministic Frame Harness ---------------- */
function scaleShowcaseAudioFrame(baseFrame, energy = 0.85) {
  const rawE = Number(energy);
  const e = Number.isFinite(rawE) ? Math.max(0.0, Math.min(1.5, rawE)) : 0.85;
  const scaled = {
    ...baseFrame,
    specSmooth: new Float32Array(baseFrame.specSmooth.length),
    specFloat: new Float32Array(baseFrame.specFloat.length),
    specPeaks: new Float32Array(baseFrame.specPeaks.length),
    freqMain: new Uint8Array(baseFrame.freqMain.length),
    timeL: new Float32Array(baseFrame.timeL ? baseFrame.timeL.length : 1024),
    timeR: new Float32Array(baseFrame.timeR ? baseFrame.timeR.length : 1024),
    bass: Math.min(1, baseFrame.bass * e),
    mid: Math.min(1, baseFrame.mid * e),
    high: Math.min(1, baseFrame.high * e),
    rmsL: Math.min(1, baseFrame.rmsL * e),
    rmsR: Math.min(1, baseFrame.rmsR * e),
    rmsLin: Math.min(1, baseFrame.rmsLin * e),
    dbL: e <= 0.001 ? -60 : baseFrame.dbL,
    dbR: e <= 0.001 ? -60 : baseFrame.dbR,
  };
  for (let i = 0; i < baseFrame.specSmooth.length; i++) {
    const v = Math.min(1, baseFrame.specSmooth[i] * e);
    scaled.specSmooth[i] = v;
    scaled.specFloat[i] = Math.min(1, baseFrame.specFloat[i] * e);
    scaled.specPeaks[i] = Math.min(1, baseFrame.specPeaks[i] * e);
    scaled.freqMain[i] = Math.min(255, Math.round(v * 255));
  }
  if (baseFrame.timeL) {
    for (let i = 0; i < baseFrame.timeL.length; i++) {
      scaled.timeL[i] = baseFrame.timeL[i] * e;
      scaled.timeR[i] = (baseFrame.timeR ? baseFrame.timeR[i] : baseFrame.timeL[i]) * e;
    }
  }
  return scaled;
}

function renderDeterministicFrame(presetId, {
  width = 0,
  height = 0,
  energy = 0.85,
  t = 3.2,
  freeze = true,
  allowArchived = true,
  resetBallistics = true,
  warmupSteps = null,
  debugPass = null,
  macros = null,
} = {}) {
  state.deterministicFrozen = Boolean(freeze);
  const targetId = presetId || state.presetId;
  if (targetId && (targetId !== state.presetId || engineSuspendTimer)) {
    applyPreset(targetId, { silent: true, allowArchived, immediate: true });
  } else {
    suspendInactiveEngines(activePreset.engine);
  }
  dismissEmptyCue();

  // Temporarily apply opts.macros without mutating persisted/live state after capture
  const savedMacros = (macros && typeof macros === 'object' && hasPresetMacros(activePreset.id))
    ? { ...getMacroValues(activePreset.id) }
    : null;
  if (savedMacros) {
    for (const [k, v] of Object.entries(macros)) {
      setMacroValue(activePreset.id, k, v);
    }
  }

  try {
    const timeSec = Math.max(0, Number(t) || 0);
    const stepPhase = Math.floor(timeSec * 12) % 24;
    const frame = scaleShowcaseAudioFrame(buildShowcaseAudioFrame(stepPhase, 24), energy);
    const bpmDet = 124;
    const beatPhaseDet = (timeSec * (bpmDet / 60)) % 1;
    const downbeatDet = Math.exp(-beatPhaseDet * 6.5) * Math.max(0.25, energy);
    if (!frame.chroma12) {
      const c12 = new Float32Array(12);
      c12[9] = 0.92 * energy; // A
      c12[0] = 0.78 * energy; // C
      c12[4] = 0.68 * energy; // E
      c12[7] = 0.34 * energy; // G
      c12[2] = 0.28 * energy; // D
      c12[11] = 0.24 * energy; // B
      for (let k = 0; k < 12; k++) {
        c12[k] = Math.min(1, c12[k] + 0.08 * (0.5 + 0.5 * Math.sin(timeSec * 1.4 + k * 0.9)) * energy);
      }
      frame.chroma12 = c12;
    }
    frame.bpm = frame.bpm || bpmDet;
    frame.beatPhase = Number.isFinite(frame.beatPhase) ? frame.beatPhase : beatPhaseDet;
    frame.downbeatPulse = Number.isFinite(frame.downbeatPulse) ? frame.downbeatPulse : downbeatDet;
    frame.beatConfidence = frame.beatConfidence ?? 0.92;
    frame.keyIndex = frame.keyIndex ?? 9;
    frame.keyMode = frame.keyMode || 'minor';
    frame.rootNote = frame.rootNote || 'A';
    frame.keyName = frame.keyName || 'A min';
    frame.keyHueDeg = frame.keyHueDeg ?? 270;
    frame.keyConfidence = frame.keyConfidence ?? 0.88;
    if (!frame.r128) {
      const radarRing = new Float32Array(120);
      for (let i = 0; i < 120; i++) {
        radarRing[i] = -24 + 10.5 * energy * (0.5 + 0.5 * Math.sin(i * 0.19 + timeSec * 1.2));
      }
      frame.r128 = {
        lufsM: -11.4,
        lufsS: -13.2,
        lufsI: -14.0,
        lra: 6.4,
        truePeakDb: -1.1,
        maxTruePeakDb: -0.6,
        correlation: 0.78,
        crestDb: 9.2,
        radarRing,
        radarCursor: Math.floor(timeSec * 10) % 120,
      };
    }
    frame.lufsM = frame.r128.lufsM;
    frame.lufsS = frame.r128.lufsS;
    frame.lufsI = frame.r128.lufsI;
    frame.lra = frame.r128.lra;
    frame.truePeak = frame.r128.truePeakDb;
    frame.corr = frame.r128.correlation;
    frame.crest = frame.r128.crestDb;
    const timeMs = timeSec * 1000;
    const dt = 1 / 60;

    let ballisticsSnap = null;
    let telemetry = null;

    if (activePreset.engine === 'cinema3d' && cinemaEngine.isMounted) {
      if (width > 0 && height > 0) {
        cinemaEngine.renderer?.setSize(width, height, false);
        cinemaEngine.composer?.setSize(width, height);
        if (cinemaEngine.camera) {
          cinemaEngine.camera.aspect = width / height;
          cinemaEngine.camera.updateProjectionMatrix();
        }
        if (cinemaEngine.bloomPass?.setSize) {
          cinemaEngine.bloomPass.setSize(Math.max(128, Math.floor(width)), Math.max(128, Math.floor(height)));
          if (cinemaEngine.finishPass?.uniforms?.tBloom && cinemaEngine.bloomPass.renderTargetsHorizontal?.[0]) {
            cinemaEngine.finishPass.uniforms.tBloom.value = cinemaEngine.bloomPass.renderTargetsHorizontal[0].texture;
          }
        }
        if (cinemaEngine.finishPass?.uniforms?.uResolution?.value) {
          cinemaEngine.finishPass.uniforms.uResolution.value.set(width, height);
        }
      } else {
        cinemaEngine.resize();
      }
      if (resetBallistics) {
        cinemaEngine.ballistics.reset(Math.max(0, timeSec - dt * 2));
        const steps = warmupSteps !== null ? Number(warmupSteps) : 52;
        if (steps > 0) {
          cinemaEngine.warmupScene(steps, frame);
        }
        cinemaEngine.render(frame, Math.max(0, timeMs - 16.67), dt, { force: true, debugPass: 'beauty' });
      } else if (warmupSteps && Number(warmupSteps) > 0) {
        cinemaEngine.warmupScene(Number(warmupSteps), frame);
      }
      cinemaEngine.render(frame, timeMs, dt, { force: true, debugPass });
      ballisticsSnap = { ...cinemaEngine.ballistics.state };
      telemetry = cinemaEngine.getTelemetry();
    } else if (activePreset.engine === 'webgl' && webglEngine.isMounted) {
      if (width > 0 && height > 0) {
        const targetW = Math.max(1, Math.round(width));
        const targetH = Math.max(1, Math.round(height));
        if (webglEngine.canvas) {
          webglEngine.canvas.width = targetW;
          webglEngine.canvas.height = targetH;
        }
        webglEngine.gl?.viewport(0, 0, targetW, targetH);
      } else {
        webglEngine.resize();
      }
      webglEngine._lastSoftMode = null;
      webglEngine.render(frame, timeMs, dt, { force: true });
      telemetry = { engine: 'webgl', shaderMode: activePreset.shaderMode, isMounted: webglEngine.isMounted };
    } else if (activePreset.engine === 'canvas') {
      canvasEngine.resize();
      syncHeavyAudioConsumers();
      if (activePreset?.id === 'lab-transfer-coherence' && typeof audio.synthesizeTransferShowcaseTelemetry === 'function') {
        const tf = audio.synthesizeTransferShowcaseTelemetry({
          eqGains: state.eqGains,
          eqFreqs: state.eqFreqs,
          eqQs: state.eqQs,
          eqBypass: state.eqBypass,
          graphicEq10: state.graphicEq10,
          parametricEq4: state.parametricEq4,
          calEqProfile: state.calEqProfile,
          calBypass: state.calEqBypass,
          dbfb: state.dbfb,
          dbfbFreq: state.dbfbFreq,
          dbfbAmount: state.dbfbAmount,
          dsee: state.dsee,
          soundfield: state.soundfield,
          soundfieldMix: state.soundfieldMix,
          masterBypass: state.masterBypass,
        }, timeSec);
        Object.assign(frame, tf);
      }
      syncDeckDspState(frame);
      canvasEngine.render(frame, timeMs, dt);
      telemetry = { engine: 'canvas', canvasMode: activePreset.canvasMode, active: canvasEngine.active };
    } else {
      telemetry = { engine: 'am', active: true };
    }

    if (splitCockpit?.getState?.().enabled) {
      syncDeckDspState(frame);
      splitCockpit.resize();
      splitCockpit.render(frame, timeMs, dt);
    }
    renderStageEqOverlay(frame, dt, { deterministic: true });
    if (state.tuningOpen) renderTuningConsoleGraph(frame);

    return {
      presetId: activePreset.id,
      name: activePreset.name,
      tier: activePreset.tier,
      engineBadge: activePreset.engineBadge,
      engine: activePreset.engine,
      physicalScaleTier: activePreset.physicalScaleTier,
      t: timeSec,
      energy,
      debugPass: debugPass || cinemaEngine.debugPass,
      frozen: state.deterministicFrozen,
      ballistics: ballisticsSnap,
      telemetry,
    };
  } finally {
    if (savedMacros) {
      for (const [k, v] of Object.entries(savedMacros)) {
        setMacroValue(activePreset.id, k, v);
      }
    }
  }
}

function unfreezeDeterministicLoop() {
  state.deterministicFrozen = false;
  scheduleNextTick();
}

function getPerfTelemetry() {
  const eng = activePreset?.engine || 'canvas';
  let perf = null;
  if (eng === 'cinema3d' && cinemaEngine.isMounted) {
    perf = cinemaEngine.getPerfTelemetry();
  } else if (eng === 'webgl' && webglEngine.isMounted) {
    perf = webglEngine.getPerfTelemetry();
  }
  return {
    gpuMs: perf?.gpuMs ?? 0,
    cpuMs: perf?.cpuMs ?? 0,
    timingSource: perf?.timingSource === 'gpu-timer' ? 'gpu-timer' : 'cpu-ema',
    qualityLevel: perf?.qualityLevel ?? (eng === 'cinema3d' ? (cinemaEngine.governor?.tier ?? 0) : 0),
    qualityTierLabel: perf?.qualityTierLabel ?? (eng === 'cinema3d' ? (cinemaEngine.governor?.qualityTierLabel ?? 'native-sharp') : 'native-sharp'),
    ultra120Active: Boolean(perf?.ultra120Active ?? (eng === 'cinema3d' ? cinemaEngine.governor?.ultra120Active : false)),
    calibration: perf?.calibration ?? null,
    drawCalls: perf?.drawCalls ?? 0,
    sceneDrawCalls: perf?.sceneDrawCalls ?? 0,
    triangles: perf?.triangles ?? 0,
    engine: eng,
    presetId: activePreset?.id || state.presetId,
  };
}

let lastGpuSweepReport = null;
let gpuSweepInFlight = false;

function computePercentile(values, pct) {
  if (!Array.isArray(values) || values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const rank = Math.max(0, Math.min(1, pct)) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return sorted[lo];
  const w = rank - lo;
  return sorted[lo] * (1 - w) + sorted[hi] * w;
}

function detectGpuInfo() {
  const gl = cinemaEngine.renderer?.getContext?.() || webglEngine.gl || null;
  if (!gl) {
    return { renderer: 'No active WebGL context', vendor: 'Unknown' };
  }
  let renderer = '';
  let vendor = '';
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
      vendor = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || '');
    }
  } catch {}
  if (!renderer) {
    try { renderer = String(gl.getParameter(gl.RENDERER) || 'Unknown WebGL Renderer'); } catch { renderer = 'Unknown WebGL Renderer'; }
  }
  if (!vendor) {
    try { vendor = String(gl.getParameter(gl.VENDOR) || 'Unknown Vendor'); } catch { vendor = 'Unknown Vendor'; }
  }
  return { renderer, vendor };
}

function detectActiveTimingSource() {
  return (cinemaEngine.timerRing?.supported || webglEngine.timerRing?.supported)
    ? 'gpu-timer'
    : 'cpu-ema';
}

function updateGpuBenchHudMeta() {
  const hud = $('gpuBenchHud');
  if (!hud || hud.classList.contains('hidden')) return;
  const info = detectGpuInfo();
  const timing = detectActiveTimingSource();
  setText($('gpuHudRenderer'), info.renderer);
  const vpW = window.innerWidth;
  const vpH = window.innerHeight;
  const dpr = (window.devicePixelRatio || 1).toFixed(2);
  setText($('gpuHudViewport'), `${vpW}×${vpH} @ ${dpr}x`);
  const badge = $('gpuHudTimingSource');
  if (badge) {
    badge.textContent = timing;
    badge.classList.toggle('is-gpu', timing === 'gpu-timer');
    badge.classList.toggle('is-cpu', timing !== 'gpu-timer');
  }
}

function downloadJsonFile(report, filename) {
  if (!report) return;
  const json = JSON.stringify(report, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadGpuTelemetryReport(report) {
  downloadJsonFile(report, 'sonora-gpu-telemetry.json');
}

function exportCalibratedGpuProfile({ download = true } = {}) {
  let report = null;
  try {
    const calibrated = cinemaEngine.exportCalibratedGpuProfile?.();
    if (calibrated && Array.isArray(calibrated.results) && calibrated.results.length > 0) {
      report = calibrated;
    }
  } catch {}
  if (!report && lastGpuSweepReport && Array.isArray(lastGpuSweepReport.results) && lastGpuSweepReport.results.length > 0) {
    report = lastGpuSweepReport;
  }
  if (!report) {
    const gpuInfo = detectGpuInfo();
    const tel = getPerfTelemetry();
    const vw = Math.max(1, Math.round(window.innerWidth || 1920));
    const vh = Math.max(1, Math.round(window.innerHeight || 1080));
    const dpr = Math.max(0.5, Number(window.devicePixelRatio) || 1);
    const activeMs = Math.max(0.001, Number((tel.timingSource === 'gpu-timer' ? tel.gpuMs : tel.cpuMs) || 0.001));
    report = {
      schemaVersion: 1,
      timestamp: new Date().toISOString(),
      renderer: gpuInfo.renderer,
      vendor: gpuInfo.vendor,
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'Sonora-AutoCalibrator',
      viewport: { width: vw, height: vh, dpr },
      width: Math.max(1, Math.round(vw * dpr)),
      height: Math.max(1, Math.round(vh * dpr)),
      framesPerPreset: 1,
      timingSource: detectActiveTimingSource(),
      warnings: ['No calibrated gpu-timer samples captured yet; exported current snapshot'],
      results: [
        {
          presetId: tel.presetId || state.presetId,
          engine: tel.engine || activePreset?.engine || 'cinema3d',
          tier: activePreset?.tier || tel.engine || 'cinema3d',
          p50Ms: Number(activeMs.toFixed(3)),
          p95Ms: Number(activeMs.toFixed(3)),
          meanMs: Number(activeMs.toFixed(3)),
          gpuMs: Number((tel.gpuMs || 0).toFixed(3)),
          cpuMs: Number((tel.cpuMs || 0).toFixed(3)),
          wallMs: Number((tel.cpuMs || 0).toFixed(3)),
          timingSource: tel.timingSource === 'gpu-timer' ? 'gpu-timer' : 'cpu-ema',
          qualityLevel: tel.qualityLevel ?? 0,
          drawCalls: tel.drawCalls ?? 0,
          sceneDrawCalls: tel.sceneDrawCalls ?? 0,
          triangles: tel.triangles ?? 0,
        },
      ],
    };
  }
  if (download && typeof document !== 'undefined') {
    downloadJsonFile(report, 'sonora-gpu-calibration.json');
  }
  return report;
}

async function runHardwareGpuSweep({ width = 5120, height = 1440, framesPerPreset = 60, onProgress = null } = {}) {
  if (gpuSweepInFlight && lastGpuSweepReport) return lastGpuSweepReport;
  gpuSweepInFlight = true;
  const runBtn = $('btnGpuSweepRun');
  const dlBtn = $('btnGpuSweepDownload');
  const progEl = $('gpuSweepProgress');
  const fillEl = $('gpuSweepBarFill');
  const sumEl = $('gpuSweepSummary');
  const hudVisible = () => {
    const h = $('gpuBenchHud');
    return Boolean(h && !h.classList.contains('hidden'));
  };

  if (runBtn) runBtn.disabled = true;
  if (dlBtn) dlBtn.disabled = true;

  const targets = allPresets().filter((p) => p.tier !== 'archive');
  const prevPresetId = activePreset?.id || state.presetId;
  const prevFrozen = state.deterministicFrozen;
  const prevCanvasW = canvasEngine.canvas?.width || 0;
  const prevCanvasH = canvasEngine.canvas?.height || 0;
  const prevGlW = webglEngine.canvas?.width || 0;
  const prevGlH = webglEngine.canvas?.height || 0;
  const prevCinW = cinemaEngine.canvas?.width || 0;
  const prevCinH = cinemaEngine.canvas?.height || 0;

  state.deterministicFrozen = true;
  const results = [];
  const dt = 1 / 60;
  const skipFirstFrame = framesPerPreset > 2;

  try {
    for (let idx = 0; idx < targets.length; idx++) {
      const p = targets[idx];
      applyPreset(p.id, { silent: true, immediate: true });
      suspendInactiveEngines(p.engine);

      const wallSamples = [];
      const gpuSamples = [];
      const setupStartMs = performance.now();

      for (let fIdx = 0; fIdx < framesPerPreset; fIdx++) {
        const frame = buildShowcaseAudioFrame(fIdx, framesPerPreset);
        const fStartMs = performance.now();
        const nowMs = setupStartMs + fIdx * 16.6667;
        if (p.engine === 'cinema3d' && cinemaEngine.isMounted) {
          if (fIdx === 0) {
            cinemaEngine.renderer?.setPixelRatio?.(1);
            cinemaEngine.renderer?.setSize?.(width, height, false);
            cinemaEngine.composer?.setPixelRatio?.(1);
            cinemaEngine.composer?.setSize?.(width, height);
            if (cinemaEngine.camera) {
              cinemaEngine.camera.aspect = width / Math.max(1, height);
              cinemaEngine.camera.updateProjectionMatrix();
            }
            if (cinemaEngine.bloomPass?.setSize) {
              cinemaEngine.bloomPass.setSize(Math.max(64, Math.floor(width * 0.5)), Math.max(64, Math.floor(height * 0.5)));
            }
            cinemaEngine.finishPass?.uniforms?.uResolution?.value?.set?.(width, height);
            cinemaEngine.timerRing?.reset?.();
          }
          cinemaEngine.render(frame, nowMs, dt, { force: true, debugPass: 'beauty' });
          cinemaEngine.timerRing?.poll?.();
          if ((!skipFirstFrame || fIdx > 0) && cinemaEngine.timerRing?.timingSource === 'gpu-timer' && cinemaEngine.timerRing.hasSample && cinemaEngine.timerRing.lastRawGpuMs > 0) {
            gpuSamples.push(cinemaEngine.timerRing.lastRawGpuMs);
          }
        } else if (p.engine === 'webgl' && webglEngine.isMounted) {
          if (fIdx === 0 && webglEngine.canvas && webglEngine.gl) {
            webglEngine.canvas.width = width;
            webglEngine.canvas.height = height;
            webglEngine.gl.viewport(0, 0, width, height);
            webglEngine.timerRing?.reset?.();
          }
          webglEngine.render(frame, nowMs, dt);
          webglEngine.timerRing?.poll?.();
          if ((!skipFirstFrame || fIdx > 0) && webglEngine.timerRing?.timingSource === 'gpu-timer' && webglEngine.timerRing.hasSample && webglEngine.timerRing.lastRawGpuMs > 0) {
            gpuSamples.push(webglEngine.timerRing.lastRawGpuMs);
          }
        } else if (p.engine === 'canvas') {
          if (fIdx === 0 && canvasEngine.canvas) {
            canvasEngine.canvas.width = width;
            canvasEngine.canvas.height = height;
            canvasEngine.w = width;
            canvasEngine.h = height;
            canvasEngine.dpr = 1;
            canvasEngine.ctx?.setTransform?.(1, 0, 0, 1, 0, 0);
          }
          canvasEngine.render(frame, nowMs, dt);
        }
        const fDurMs = performance.now() - fStartMs;
        if (!skipFirstFrame || fIdx > 0) {
          wallSamples.push(fDurMs);
        }
      }

      if (p.engine === 'cinema3d' && cinemaEngine.isMounted) {
        cinemaEngine.timerRing?.poll?.();
        if (cinemaEngine.timerRing?.timingSource === 'gpu-timer' && cinemaEngine.timerRing.hasSample && cinemaEngine.timerRing.lastRawGpuMs > 0) {
          gpuSamples.push(cinemaEngine.timerRing.lastRawGpuMs);
        }
      } else if (p.engine === 'webgl' && webglEngine.isMounted) {
        webglEngine.timerRing?.poll?.();
        if (webglEngine.timerRing?.timingSource === 'gpu-timer' && webglEngine.timerRing.hasSample && webglEngine.timerRing.lastRawGpuMs > 0) {
          gpuSamples.push(webglEngine.timerRing.lastRawGpuMs);
        }
      }

      const tel = getPerfTelemetry();
      const useGpuSamples = gpuSamples.length > 0 && tel.timingSource === 'gpu-timer';
      const primarySamples = useGpuSamples ? gpuSamples : wallSamples;
      const meanOf = (arr) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
      const p50Ms = Number(computePercentile(primarySamples, 0.5).toFixed(3));
      const p95Ms = Number(computePercentile(primarySamples, 0.95).toFixed(3));
      const meanMs = Number(meanOf(primarySamples).toFixed(3));
      const wallMeanMs = Number(meanOf(wallSamples).toFixed(3));
      const gpuMeanMs = useGpuSamples ? Number(meanOf(gpuSamples).toFixed(3)) : Number((tel.gpuMs || 0).toFixed(3));
      const cpuMeanMs = Number((wallMeanMs || tel.cpuMs || 0).toFixed(3));

      results.push({
        presetId: p.id,
        engine: p.engine,
        tier: p.tier,
        p50Ms,
        p95Ms,
        meanMs,
        gpuMs: gpuMeanMs,
        cpuMs: cpuMeanMs,
        wallMs: wallMeanMs,
        timingSource: useGpuSamples ? 'gpu-timer' : tel.timingSource,
        qualityLevel: tel.qualityLevel,
        drawCalls: tel.drawCalls,
        sceneDrawCalls: tel.sceneDrawCalls,
        triangles: tel.triangles,
      });

      const progressPayload = { index: idx + 1, total: targets.length, presetId: p.id };
      if (typeof onProgress === 'function') {
        try { onProgress(progressPayload); } catch {}
      }
      if (hudVisible()) {
        if (progEl) progEl.textContent = `${progressPayload.index}/${progressPayload.total} — ${p.id}`;
        if (fillEl) fillEl.style.width = `${((progressPayload.index / Math.max(1, progressPayload.total)) * 100).toFixed(1)}%`;
        updateGpuBenchHudMeta();
      }
      await new Promise((r) => setTimeout(r, 0));
    }
  } finally {
    gpuSweepInFlight = false;
    if (runBtn) runBtn.disabled = false;
    if (cinemaEngine.isMounted && prevCinW > 0 && prevCinH > 0) cinemaEngine.resize();
    if (webglEngine.isMounted && prevGlW > 0 && prevGlH > 0) webglEngine.resize();
    if (canvasEngine.canvas && prevCanvasW > 0 && prevCanvasH > 0) canvasEngine.resize();
    applyPreset(prevPresetId, { silent: true, immediate: true });
    state.deterministicFrozen = prevFrozen;
    if (!prevFrozen) scheduleNextTick();
  }

  const gpuInfo = detectGpuInfo();
  const gpuMeasured = results.filter((r) => r.engine === 'cinema3d' || r.engine === 'webgl');
  const timingSource = (gpuMeasured.length > 0 && gpuMeasured.every((r) => r.timingSource === 'gpu-timer'))
    ? 'gpu-timer'
    : 'cpu-ema';

  const p50Arr = results.map((r) => r.p50Ms);
  const p95Arr = results.map((r) => r.p95Ms);
  const meanArr = results.map((r) => r.meanMs);
  const summary = {
    presetCount: results.length,
    p50Ms: Number(computePercentile(p50Arr, 0.5).toFixed(3)),
    p95Ms: Number(computePercentile(p95Arr, 0.95).toFixed(3)),
    meanMs: Number((meanArr.reduce((a, b) => a + b, 0) / Math.max(1, meanArr.length)).toFixed(3)),
    maxP95Ms: Number(Math.max(0, ...p95Arr).toFixed(3)),
    maxDrawCalls: Math.max(0, ...results.map((r) => r.drawCalls || 0)),
    maxSceneDrawCalls: Math.max(0, ...results.map((r) => r.sceneDrawCalls || 0)),
    maxTriangles: Math.max(0, ...results.map((r) => r.triangles || 0)),
    overBudgetCount: results.filter((r) => r.p95Ms > 6.5).length,
    gpuTimerPresets: results.filter((r) => r.timingSource === 'gpu-timer').length,
  };

  const report = {
    schemaVersion: 1,
    timestamp: new Date().toISOString(),
    renderer: gpuInfo.renderer,
    vendor: gpuInfo.vendor,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    viewport: {
      width: window.innerWidth,
      height: window.innerHeight,
      dpr: window.devicePixelRatio || 1,
    },
    width,
    height,
    framesPerPreset,
    timingSource,
    summary,
    results,
  };

  lastGpuSweepReport = report;
  if (hudVisible()) {
    updateGpuBenchHudMeta();
    if (progEl) progEl.textContent = `Complete — ${results.length}/${results.length} presets (${timingSource})`;
    if (fillEl) fillEl.style.width = '100%';
    if (sumEl) {
      sumEl.textContent = `p50: ${summary.p50Ms.toFixed(2)}ms · p95: ${summary.p95Ms.toFixed(2)}ms · max draws: ${summary.maxDrawCalls}/${summary.maxSceneDrawCalls}`;
    }
    if (dlBtn) dlBtn.disabled = false;
  }
  console.table(results);
  return report;
}

function initGpuBenchHud() {
  let params;
  try {
    params = new URLSearchParams(window.location.search);
  } catch {
    return;
  }
  if (params.get('bench') !== 'gpu') return;
  const hud = $('gpuBenchHud');
  if (!hud) return;
  hud.classList.remove('hidden');
  updateGpuBenchHudMeta();
  window.addEventListener('resize', updateGpuBenchHudMeta);

  const closeBtn = $('btnGpuSweepClose');
  if (closeBtn) {
    closeBtn.onclick = () => hud.classList.add('hidden');
  }
  const dlBtn = $('btnGpuSweepDownload');
  if (dlBtn) {
    dlBtn.onclick = () => downloadGpuTelemetryReport(lastGpuSweepReport);
  }
  const calBtn = $('btnGpuExportCalibrated');
  if (calBtn) {
    calBtn.onclick = () => exportCalibratedGpuProfile();
  }
  const runBtn = $('btnGpuSweepRun');
  const startSweep = () => {
    window.sonora.runHardwareGpuSweep({ framesPerPreset: 60 }).catch((err) => {
      const progEl = $('gpuSweepProgress');
      if (progEl) progEl.textContent = `Sweep error: ${err?.message || err}`;
      console.warn('[Sonora GPU Sweep] Failed:', err?.message || err);
    });
  };
  if (runBtn) {
    runBtn.onclick = startSweep;
  }
  if (params.get('autorun') === '1') {
    window.setTimeout(startSweep, 180);
  }
}

/* ---------------- Expose Public Studio Handle ---------------- */
window.sonora = {
  analyzer,
  audio,
  canvasEngine,
  webglEngine,
  cinemaEngine,
  midi,
  wasmDsp,
  state,
  applyPreset: (id, opts) => applyPreset(id, { silent: true, ...opts }),
  stepPreset,
  shufflePreset,
  setUIShell: (id, opts) => setUIShell(id, { silent: true, ...opts }),
  setStageLighting: (opts, meta) => setStageLighting(opts, { silent: true, ...meta }),
  setTargetFps: (fps, opts) => setTargetFps(fps, { silent: true, ...opts }),
  setBallistics: (mode, opts) => setBallistics(mode, { silent: true, ...opts }),
  setSpectrumTilt: (db, opts) => setSpectrumTilt(db, { silent: true, ...opts }),
  setSoundfield: (mode, opts) => setSoundfield(mode, { silent: true, ...opts }),
  setAcousticParams: (params, opts) => setAcousticParams(params, { silent: true, ...opts }),
  toggleSoundfieldConsole: (force) => toggleSoundfieldConsole(force),
  setEqBandValue: (band, db, hz, q) => setEqBandValue(band, db, hz, q),
  setGraphicEq10: (gains) => setGraphicEq10(gains),
  setParametricEq4: (bands) => setParametricEq4(bands),
  setDbfbAmount: (amt, opts) => setDbfbAmount(amt, { silent: true, ...opts }),
  setRenderProfile: (profile, opts) => setRenderProfile(profile, { silent: true, ...opts }),
  setAdaptiveGovernor: (on, opts) => setAdaptiveGovernor(on, { silent: true, ...opts }),
  setDbfbFrequency: (hz, opts) => setDbfbFrequency(hz, { silent: true, ...opts }),
  setAnalyserTapPosition: (pos, opts) => setAnalyserTapPosition(pos, { silent: true, ...opts }),
  setLimiterCeiling: (db, opts) => setLimiterCeiling(db, { silent: true, ...opts }),
  setSootheDepth: (val, opts) => setSootheDepth(val, { silent: true, ...opts }),
  setSurfPitch: (on, opts) => setSurfPitch(on, { silent: true, ...opts }),
  setEqAutoGain: (on, opts) => setEqAutoGain(on, { silent: true, ...opts }),
  setEqAdaptiveQ: (on, opts) => setEqAdaptiveQ(on, { silent: true, ...opts }),
  setShowFreqZones: (on, opts) => setShowFreqZones(on, { silent: true, ...opts }),
  setProqMsOverlay: (on, opts) => setProqMsOverlay(on, { silent: true, ...opts }),
  setProqNormalize: (on, opts) => setProqNormalize(on, { silent: true, ...opts }),
  setTheme: (id, opts) => setTheme(id, { silent: true, ...opts }),
  setPerfHud: (on, opts) => setPerfHud(on, { silent: true, ...opts }),
  setLiveTelemetryPill: (on, opts) => setLiveTelemetryPill(on, { silent: true, ...opts }),
  setDirectoryMode: (modeId, opts) => setDirectoryMode(modeId, { silent: true, ...opts }),
  setDebugPass: (pass) => cinemaEngine.setDebugPass(pass),
  setColorTint: (hex, strength, opts) => setColorTint(hex, strength, { silent: true, ...opts }),
  setEqMode: (mode, opts) => setEqMode(mode, { silent: true, ...opts }),
  getEqMode: () => state.eqMode,
  getEqDiagnostics,
  inlineDsp: audio.inlineDsp,
  getInlineDspState: () => ({
    ...audio.inlineDsp.getState(),
    masterBypass: state.masterBypass,
    eqBypass: state.eqBypass,
    soundfield: state.soundfield,
    soundfieldMode: audio.soundfieldMode,
    hasActiveDsp: Boolean(audio.hasActiveDsp?.()),
    restoreDspOnLaunch: Boolean(state.restoreDspOnLaunch),
    crossfeedMode: normalizeCrossfeedMode(state.crossfeedMode),
    speakerConnected: audio.speakerConnected,
    outputSinkId: audio.outputSinkId,
    safeMonitorBlockedReason: audio.safeMonitorBlockedReason,
    analyserTapPos: state.analyserTapPos,
  }),
  getDspSafetyStatus: () => audio.getDspSafetyStatus?.() || null,
  hasActiveDsp: () => Boolean(audio.hasActiveDsp?.()),
  triggerPanicSourceDirectBypass: (opts) => triggerPanicSourceDirectBypass(opts),
  setRestoreDspOnLaunch: (on, opts) => setRestoreDspOnLaunch(on, { silent: true, ...opts }),
  setCrossfeedMode: (mode, opts) => setCrossfeedMode(mode, { silent: true, ...opts }),
  getCrossfeedMode: () => getCrossfeedMode(),
  cycleCrossfeedMode: (opts) => cycleCrossfeedMode({ silent: true, ...opts }),
  startCalibrationSignal: async (signalId) => {
    const res = await audio.startCalibrationSignal?.(signalId);
    dismissEmptyCue();
    refreshSourcesUI();
    return res;
  },
  stopCalibrationSignal: () => {
    audio.stopCalibrationSignal?.();
    refreshSourcesUI();
  },
  toggleSplitCockpit: (force, opts) => toggleSplitCockpit(force, { silent: true, ...opts }),
  setSplitCockpitRatio: (ratio, opts) => setSplitCockpitRatio(ratio, { silent: true, ...opts }),
  setSplitCompanionPreset: (presetId, opts) => setSplitCompanionPreset(presetId, { silent: true, ...opts }),
  getSplitCockpitState: () => getSplitCockpitState(),
  getCompanionHitRegions: () => getCompanionHitRegions(),
  reset3DCameraView: () => reset3DCameraView(),
  openSystemHealthModal: () => openSystemHealthModal(),
  closeSystemHealthModal: () => closeSystemHealthModal(),
  collectSystemDiagnostics: (overrides = {}) => collectSystemDiagnostics({
    cinemaEngine,
    webglEngine,
    canvasEngine,
    audio,
    desktopBridge,
    perfTelemetry: getPerfTelemetry(),
    splitCockpit,
    ambientBackdrop,
    ...overrides,
  }),
  enqueueReferenceTracks: async (filesOrItems, opts = {}) => {
    const res = await audio.enqueueReferenceTracks?.(filesOrItems, opts);
    syncRefTrackPill(true);
    return res;
  },
  setReferenceLoopA: (timeSec) => {
    const res = audio.setReferenceLoopA?.(timeSec);
    syncRefTrackPill(true);
    return res;
  },
  setReferenceLoopB: (timeSec) => {
    const res = audio.setReferenceLoopB?.(timeSec);
    syncRefTrackPill(true);
    return res;
  },
  clearReferenceABLoop: () => {
    audio.clearReferenceABLoop?.();
    syncRefTrackPill(true);
  },
  getDeckHitRegions: () => {
    const cm = String(activePreset?.canvasMode || '');
    if (canvasEngine.isHeritageDeckMode?.(cm)) return canvasEngine.getActiveDeckHitRegionsCss?.() || [];
    if (isHardwareDeckMode(cm)) return canvasEngine.sony.getHitRegionsCss?.() || [];
    if (isCarAudioMode(cm)) return canvasEngine.car.getHitRegionsCss?.() || [];
    return [];
  },
  getPerfTelemetry,
  exportCalibratedGpuProfile,
  runHardwareGpuSweep,
  getLastGpuSweepReport: () => lastGpuSweepReport,
  recallStudioScene,
  saveCurrentToStudioScene,
  setSetlistDirectorBars,
  setKeyHarmonicAutoTint,
  getEqCanvasController: () => tcEqController,
  getStudioScenesBank: () => studioScenesBank,
  getSetlistDirector: () => setlistDirector,
  getPresetMacros,
  getMacroValues,
  setMacroValue: (presetId, macroId, value) => {
    const pid = presetId || state.presetId;
    const clamped = setMacroValue(pid, macroId, value);
    store.set(SONORA_STORAGE_KEYS.PRESET_MACROS, exportAllMacrosSnapshot());
    renderPresetMacrosUI();
    if (!_applyingRemoteSync) broadcastConsoleState('preset-macros');
    return clamped;
  },
  resetPresetMacros: (presetId) => {
    const pid = presetId || state.presetId;
    const out = resetPresetMacros(pid);
    store.set(SONORA_STORAGE_KEYS.PRESET_MACROS, exportAllMacrosSnapshot());
    const listEl = $('tcPresetMacrosList');
    if (listEl) listEl.dataset.presetId = '';
    renderPresetMacrosUI();
    if (!_applyingRemoteSync) broadcastConsoleState('preset-macros');
    return out;
  },
  loadReferenceTrack: async (fileOrBuffer, opts = {}) => {
    const res = await audio.loadReferenceTrack(fileOrBuffer, opts);
    syncRefTrackPill(true);
    return res;
  },
  getReferenceTrackState: (outObj = null) => audio.getReferenceTrackState(outObj),
  toggleVideoRecord,
  simulateWebglContextLossForTest: () => cinemaEngine.simulateContextLossForTest?.(),
  setEqLineStyle: (style, opts) => setEqLineStyle(style, { silent: true, ...opts }),
  dragTurntableTonearm: (normTrackPos) => cinemaEngine.invokeSceneAction('dragTonearm', normTrackPos),
  invokeSceneAction: (action, payload) => cinemaEngine.invokeSceneAction(action, payload),
  openGallery,
  closeGallery,
  openSourceModal,
  closeSourceModal,
  refreshCaptureSources,
  refreshAudioInputDevices,
  renderDeterministicFrame,
  unfreeze: unfreezeDeterministicLoop,
  getCatalogSummary: () => buildTierAuditReport(allPresets()),
  getSmtcState: () => ({ ...state.smtcState }),
  setSmtcMockForTest: (payload) => {
    desktopBridge?.setSmtcMock?.(payload);
    return applySmtcUpdate(payload);
  },
  isPopoutConsole: () => isPopoutConsole,
  takeCleanSnapshot: () => takeSnapshot(),
  togglePopoutConsole,
  setCalibrationBypass,
  applyAutoEqProfile: (text, name = 'AutoEQ Profile', id = 'custom') => applyAutoEqProfileText(text, name, id, { silent: true }),
  clearAutoEqProfile: () => clearAutoEqProfileUI({ silent: true }),
  getDesktopState: () => ({
    isDesktopApp,
    desktopVisualsPaused: Boolean(state.desktopVisualsPaused),
    rafPending,
    soundfield: state.soundfield,
    masterBypass: Boolean(state.masterBypass),
    audioContextState: audio?.ctx?.state || 'suspended',
  }),
  setDesktopVisibilityForTest: (vis) => handleDesktopVisibilityState(vis),
  openPresetStudio: (tabId) => presetStudio?.open?.(tabId),
  closePresetStudio: () => presetStudio?.close?.(),
  togglePresetStudio: (tabId) => presetStudio?.toggle?.(tabId),
  getPresetStudio: () => presetStudio,
  getUserPresets: () => [..._sdkPresetEntries],
  refreshUserVariants: (id) => refreshAfterUserVariantChange(id),
  getShortcutOverrides: () => ({ ...state.shortcutOverrides }),
  setDynamicEqEnabled,
  getDynamicEqState: () => ({ enabled: state.dynEqEnabled, bands: state.dynEqBands.map((b) => ({ ...b })) }),
  applyRoomEqProfile: (text, name = 'Room EQ') => applyRoomEqProfileText(text, name, { silent: true }),
  clearRoomEqProfile: () => clearRoomEqProfileUI({ silent: true }),
  setRoomEqBypass,
  getRoomEqState: () => audio.getRoomEqState?.() || { active: Boolean(state.roomEqProfile), bypass: state.roomEqBypass },
  exportStudioProfile: () => exportStudioProfileJson({ appVersion: '9.2.0' }),
  importStudioProfile: (raw) => applyImportedProfilePayload(raw),
  getMemoryTelemetry: () => ({
    cinemaInfo: cinemaEngine.renderer?.info?.memory
      ? { geometries: cinemaEngine.renderer.info.memory.geometries, textures: cinemaEngine.renderer.info.memory.textures }
      : { geometries: 0, textures: 0 },
    cinemaContextLossCount: cinemaEngine.contextLossCount || 0,
    webglContextLossCount: webglEngine.contextLossCount || 0,
    cinemaMounted: Boolean(cinemaEngine.isMounted),
    webglMounted: Boolean(webglEngine.isMounted),
    activePresetId: state.presetId,
  }),
  getMigrationReport: () => _profileMigrationReport,
};
window.audioMotion = analyzer;

window.addEventListener('hashchange', () => {
  const hashPreset = readPresetFromHash();
  if (hashPreset) {
    applyPreset(hashPreset);
  }
});

let _psMetricsTimer = 0;
function mountPublicPresetStudio() {
  if (presetStudio || isPopoutConsole) return presetStudio;
  presetStudio = createPresetStudio({
    activePreset: presetById(state.presetId),
    getActivePresetMacros: (pid) => getPresetMacros(pid),
    onToast: (msg) => toast(msg),
    onMacroChange: (pid, macroId, val) => {
      setMacroValue(pid, macroId, val);
      store.set(SONORA_STORAGE_KEYS.PRESET_MACROS, exportAllMacrosSnapshot());
      renderPresetMacrosUI();
      if (!_applyingRemoteSync) broadcastConsoleState('preset-macros');
    },
    onOverridesChange: (pid, merged) => {
      if (pid === state.presetId && merged && activePreset?.engine === 'canvas') {
        canvasEngine.sdkVfd?.setThemeOverride?.(pid, merged);
      }
      if (!_applyingRemoteSync) broadcastConsoleState('optical-overrides');
    },
    onSaveVariant: (preset) => {
      refreshAfterUserVariantChange(preset?.id || null);
    },
    onDeleteVariant: () => {
      refreshAfterUserVariantChange(null);
      if (!allPresets().some((x) => x.id === state.presetId)) {
        applyPreset(DEFAULT_HERO_PRESET_ID);
      }
    },
    onApplyPreset: (preset) => {
      if (preset?.id) {
        refreshAfterUserVariantChange(preset.id);
      }
    },
    onCompileShader: async ({ id, fragmentShader, source }) => {
      const code = fragmentShader || source || '';
      const targetMode = id || state.presetId || 'ps-preview';
      return webglEngine.compileCustomFragmentShader(targetMode, code);
    },
    onOpen: () => {
      wake();
      if (!_psMetricsTimer) {
        _psMetricsTimer = window.setInterval(() => {
          if (!presetStudio?.isOpen?.()) return;
          const mem = cinemaEngine.renderer?.info?.memory;
          const perf = getPerfTelemetry?.() || {};
          const tel = audio._telemetry || {};
          presetStudio.updateOpticalMetrics?.({
            fps: perf.fps || 60,
            frameMs: perf.frameMs || perf.gpuMs || 0,
            drawCalls: perf.drawCalls || 0,
            geometries: mem?.geometries || 0,
            textures: mem?.textures || 0,
            rmsLin: tel.rmsLin || 0,
            bass: tel.bass || 0,
            high: tel.high || 0,
            crest: tel.crest || 0,
            harmonicEnergy: tel.harmonicEnergy || 0,
            percussiveEnergy: tel.percussiveEnergy || 0,
          });
        }, 250);
      }
    },
    onClose: () => {
      if (_psMetricsTimer) {
        clearInterval(_psMetricsTimer);
        _psMetricsTimer = 0;
      }
      wake();
    },
  });
  return presetStudio;
}

/* ---------------- Boot Sequence ---------------- */
if (isPopoutConsole) {
  syncUserVariantsFromSdk();
  wireUI();
  setTheme(state.theme, { silent: true });
  state.tuningOpen = true;
  state.soundfieldConsoleOpen = true;
  $('tuningConsole')?.classList.remove('hidden');
  $('soundfieldConsole')?.classList.remove('hidden');
  syncTuningConsoleUI();
  syncSoundfieldConsoleUI();
  syncAutoEqUI();
  syncDynamicEqUI();
  syncRoomEqUI();
  syncCustomIrUI();
  initSmtcListener();
  initPopoutConsoleSync();
  if (typeof window.__SONORA_BOOT_READY__ === 'undefined') {
    window.__SONORA_BOOT_READY__ = Promise.resolve(window.sonora);
  }
} else {
  syncUserVariantsFromSdk();
  onUserPresetsChanged(() => {
    syncUserVariantsFromSdk();
    if ($('gallery')?.classList.contains('open')) renderGalleryGrid();
  });
  wireUI();
  mountPublicPresetStudio();
  setTheme(state.theme, { silent: true });
  setUIShell(state.ui, { silent: true });
  audio.setVolume(state.volume);
  audio.setLiveProcessTab(state.liveProcessTab);
  setAnalyserTapPosition(state.analyserTapPos, { silent: true });
  if (state.outputSinkId) audio.setOutputDevice(state.outputSinkId);
  state.eqGains.forEach((db, i) => {
    audio.setEqGain(i, db);
    audio.setEqFreq(i, state.eqFreqs[i] ?? EQ_BANDS[i].freq);
    audio.setEqQ(i, state.eqQs[i] ?? EQ_BANDS[i].q);
  });
  if (Array.isArray(state.graphicEq10) && state.graphicEq10.length === 10) {
    audio.setGraphicEq10(state.graphicEq10);
  }
  if (Array.isArray(state.parametricEq4) && state.parametricEq4.length === 4) {
    audio.setParametricEq4(state.parametricEq4);
  }
  audio.setEqBypass(state.eqBypass);
  if (state.calEqProfile?.text) {
    audio.applyAutoEqProfile?.(state.calEqProfile.text, state.calEqProfile.name || 'AutoEQ Profile');
  }
  audio.setCalibrationBypass?.(Boolean(state.calEqBypass));
  syncAutoEqUI();
  // Restore Phase 11 Dynamic EQ & Room / Speaker EQ
  if (Array.isArray(state.dynEqBands)) {
    audio.setDynamicEqBands?.(state.dynEqBands);
  }
  audio.setDynamicEqEnabled?.(Boolean(state.dynEqEnabled));
  syncDynamicEqUI();
  if (state.roomEqProfile?.text || state.roomEqProfile?.filters?.length) {
    audio.applyRoomEqProfile?.(state.roomEqProfile.text || state.roomEqProfile, state.roomEqProfile.name || 'Room EQ');
  }
  audio.setRoomEqBypass?.(Boolean(state.roomEqBypass));
  syncRoomEqUI();
  // Attach Harmonic CQT AudioWorklet latch & USB-DAC hot-plug monitor
  audio.onCqtLatchReady?.((latch) => {
    cinemaEngine.ballistics?.attachHarmonicCqtLatch?.(latch);
    webglEngine.ballistics?.attachHarmonicCqtLatch?.(latch);
  });
  audio.attachDeviceChangeMonitor?.((outputs) => handleAudioDevicesChanged(outputs));
  setBackdropDensity(state.backdropDensity, { persist: false });
  setBackdropOpacity(state.backdropOpacity, { persist: false });
  applyCustomBallistics(state.ballisticsCustom, { silent: true });
  setDbfbFrequency(state.dbfbFreq, { silent: true });
  setDbfbAmount(state.dbfbAmount, { silent: true });
  setDBFB(state.dbfb, { silent: true });
  setDSEE(state.dsee, { silent: true });
  audio.restoreDspOnLaunch = Boolean(state.restoreDspOnLaunch);
  setSoundfield(state.soundfield, { silent: true, preserveMix: true });
  setSoundfieldMix(state.soundfieldMix, { silent: true });
  setRoomSize(state.roomSize, { silent: true });
  setAcousticParams({
    decayScale: state.sfDecayScale,
    preDelayMs: state.sfPreDelayMs,
    earlyLateBalance: state.sfEarlyLate,
    hfDamping: state.sfHfDamping,
  }, { silent: true });
  setTapeDrive(state.tapeDrive, { silent: true });
  setDelayMix(state.delayMix, { silent: true });
  setDelayTime(state.delayTime, { silent: true });
  setStereoWidth(state.stereoWidth, { silent: true });
  setCrossfeedMode(state.crossfeedMode, { silent: true });
  audio.setReferenceShuffle?.(Boolean(state.refQueueShuffle));
  audio.setReferenceRepeatMode?.(String(state.refQueueRepeat || 'off'));
  setLimiterCeiling(state.limiterCeiling, { silent: true });
  setLimiterAutoMakeup(state.limiterMakeup, { silent: true });
  const bootUrlProfile = typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('profile')
    : null;
  if (bootUrlProfile === 'ci-software' || bootUrlProfile === 'reference-unleashed') {
    setRenderProfile(bootUrlProfile, { silent: true, persist: false });
  } else if (state.renderProfile === 'ci-software' || state.renderProfile === 'reference-unleashed') {
    setRenderProfile(state.renderProfile, { silent: true, persist: true });
  } else {
    state.renderProfile = cinemaEngine.renderProfile || null;
  }
  setAdaptiveGovernor(state.adaptiveGovernor, { silent: true });
  setTargetFps(state.targetFps, { silent: true });
  setBallistics(state.ballistics, { silent: true });
  setSpectrumTilt(state.spectrumTilt, { silent: true });
  setPeakCallouts(state.peakCallouts, { silent: true });
  setShowFreqZones(state.showFreqZones, { silent: true });
  setProqMsOverlay(state.proqMsOverlay, { silent: true });
  setProqNormalize(state.proqNormalize, { silent: true });
  setEqAutoGain(state.eqAutoGain, { silent: true });
  setEqAdaptiveQ(state.eqAdaptiveQ, { silent: true });
  setSurfPitch(state.surfPitch, { silent: true });
  setSootheDepth(state.sootheDepth, { silent: true });
  setDeckPanel(state.deckControls, { silent: true });
  setMonitorMode(state.monitorMode, { silent: true });
  setPerfHud(state.perfHudOn, { silent: true });
  sovereignUX = initSovereignUX(
    (id) => applyPreset(id),
    () => state.presetId,
  );
  sovereignUX?.setOnLightingChange?.((opts) => setStageLighting(opts));
  sovereignUX?.syncTheme?.(isLightTheme(), state.theme);
  setStageLighting({ rig: state.lightRig, exposure: state.stageExp, bloom: state.stageBloom }, { silent: true });
  applyPreset(state.presetId, { silent: true, immediate: true });
  if (state.splitCockpitEnabled) {
    toggleSplitCockpit(true, { silent: true });
  }
  pushDesktopDspState();
  syncDspSafetyBadge();
  initSmtcListener();
  initPopoutConsoleSync();
  desktopBridge?.keepAwake?.(state.keepAwake);
  scheduleNextTick();
  wake();
  initGpuBenchHud();
  if (typeof window.__SONORA_BOOT_READY__ === 'undefined') {
    window.__SONORA_BOOT_READY__ = Promise.resolve(window.sonora);
  }
}
