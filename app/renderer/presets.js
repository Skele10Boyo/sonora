// Sonora — Optical Palettes, Photorealistic Hardware Decks, Mastering Analyzers,
// High-Precision On-Demand 3D Worlds, Workspace Layouts, and DSP Presets.
import { applyCatalogTiers } from './catalog-tiers.js';
import { getSdkPresets } from './preset-sdk.js';
import { registerSdkHeritageVfdPresets } from './sdk-heritage-vfd-suite.js';
import { registerSdkHarmonicOpticsPresets } from './sdk-harmonic-optics-suite.js';

registerSdkHeritageVfdPresets();
registerSdkHarmonicOpticsPresets();

function normalizeSdkPresetForCatalog(spec) {
  const isCinema = spec.engine === 'cinema3d';
  const rawCat = String(spec.category || '').trim();
  const category = isCinema && (rawCat === 'Cinema 3D Worlds' || !rawCat)
    ? 'Cinema 3D Showcase'
    : (rawCat || (isCinema ? 'Cinema 3D Showcase' : (spec.engine === 'webgl' ? 'Optical Matrix & Diffuser Light' : 'Hardware Decks')));
  return {
    id: spec.id,
    name: spec.name,
    category,
    tag: spec.tag || '',
    engine: spec.engine,
    ...(spec.canvasMode ? { canvasMode: spec.canvasMode } : {}),
    ...(spec.cinemaMode ? { cinemaMode: spec.cinemaMode } : {}),
    ...(spec.shaderMode ? { shaderMode: spec.shaderMode } : {}),
    accent: spec.accent || '#38bdf8',
    palette: Array.isArray(spec.palette) && spec.palette.length > 0
      ? [...spec.palette]
      : [spec.accent || '#38bdf8', '#0ea5e9', '#0a0f18'],
    tags: Array.isArray(spec.tags) ? [...spec.tags] : [],
    previewType: isCinema ? 'world-3d' : (spec.engine === 'webgl' ? 'shader-ps' : 'hardware'),
    isSdkPreset: true,
    options: {},
  };
}

export const GRADIENTS = {
  glacier: {
    bgColor: '#07090d',
    stops: ['#f4fbff', '#8be4ff', '#38bdf8', '#1d4ed8', '#0b2559'],
  },
  vfdMatrix: {
    bgColor: '#04080a',
    stops: ['#ff5738', '#ff9642', '#56f8e2', '#26c6b8', '#0c5c56'],
  },
  champagneGold: {
    bgColor: '#080705',
    stops: ['#fff5d6', '#f2cf7e', '#d4a244', '#8f621b', '#3d2608'],
  },
  tungsten: {
    bgColor: '#090705',
    stops: ['#fff6dc', '#ffd166', '#ff9f1c', '#d95d16', '#5e1f08'],
  },
  obsidian: {
    bgColor: '#07090d',
    stops: ['#ffffff', '#d8dbe2', '#8e95a3', '#494e5a', '#1e2128'],
  },
  obsidianLight: {
    bgColor: '#f3f4f7',
    stops: ['#0d0f14', '#262b36', '#525b6e', '#8b95a8', '#c8ced9'],
  },
  dieter: {
    bgColor: '#0a0a0c',
    stops: ['#ff5a1f', '#ff8c2e', '#f2c14e', '#c8ccd4', '#5c606a'],
  },
  solaris: {
    bgColor: '#0a0604',
    stops: ['#fff4cc', '#ffc966', '#ff7b3b', '#d93848', '#521024'],
  },
  biolum: {
    bgColor: '#030a0c',
    stops: ['#e0fff9', '#64f5db', '#14c8b4', '#0b7888', '#063247'],
  },
  coral: {
    bgColor: '#0c0606',
    stops: ['#fff0eb', '#ff9e85', '#ff644e', '#cf3640', '#5a1322'],
  },
  emerald: {
    bgColor: '#040906',
    stops: ['#e6fff0', '#70f5a8', '#22c56e', '#0e7a44', '#06331e'],
  },
  blueprint: {
    bgColor: '#050a12',
    stops: ['#eef7ff', '#9ad1ff', '#4b9cff', '#2063c4', '#0d2c66'],
  },
  champagne: {
    bgColor: '#0a0807',
    stops: ['#fff9ee', '#f5d6a7', '#e09b6c', '#b35c44', '#4d201c'],
  },
  hifi: {
    bgColor: '#050608',
    stops: ['#ff453a', '#ff9f0a', '#ffd60a', '#30d158', '#15803d'],
  },
  aero: {
    bgColor: '#03172d',
    stops: ['#f0fbff', '#7aeafe', '#0687db', '#00b050', '#92d050'],
  },
  viridis: {
    bgColor: '#06050c',
    stops: ['#fde725', '#5ec962', '#21918c', '#3b528b', '#440154'],
  },
  magma: {
    bgColor: '#07040a',
    stops: ['#fcfdbf', '#fe9f6d', '#de4968', '#8c2981', '#180f3d'],
  },
  oklabPrism: {
    bgColor: '#05080f',
    stops: ['#f8fafc', '#38e8ff', '#6366f1', '#ec4899', '#4c0519'],
  },
};

export const BASE = {
  mode: 2,
  gradient: 'glacier',
  radial: false,
  radialInvert: false,
  radius: 0.28,
  spinSpeed: 0,
  reflexRatio: 0.2,
  reflexAlpha: 0.24,
  reflexBright: 1,
  reflexFit: true,
  ledBars: false,
  lumiBars: false,
  alphaBars: false,
  outlineBars: false,
  roundBars: false,
  barSpace: 0.16,
  fillAlpha: 0.92,
  lineWidth: 0,
  mirror: 0,
  channelLayout: 'single',
  frequencyScale: 'log',
  noteLabels: false,
  showScaleX: true,
  showScaleY: false,
  showPeaks: true,
  peakLine: false,
  fadePeaks: false,
  gravity: 9.5,
  smoothing: 0.34,
  minDecibels: -78,
  maxDecibels: -22,
  fftSize: 4096,
  linearAmplitude: false,
  linearBoost: 1,
  splitGradient: false,
  trueLeds: false,
  colorMode: 'gradient',
  bgAlpha: 0,
  showBgColor: false,
  overlay: true,
  maxFPS: 0,
  loRes: false,
  volume: 1,
};

export const PRESET_CATEGORIES = [
  "All",
  "Favorites",
  "Cinema 3D Showcase",
  "Optical Matrix & Diffuser Light",
  "Topographical Atlas",
  "Holographic & Kinetic Light",
  "Hardware Decks",
  "Flagship Hi-Fi Decks",
  "Car Audio & EQs",
  "Mastering Equalizers",
  "Mastering",
  "Spectrometers & Lab Instruments"
];

// Active Hardware Decks, Mastering EQs, Lab Spectrometers & Pro Instruments (22)
export const PRESETS = [
  {
    "id": "hw-ta-e2000",
    "name": "TA-E2000 Digital Preamp",
    "category": "Hardware Decks",
    "tag": "Rosewood & brushed black · dot-matrix EQ + 13-band VFD",
    "engine": "canvas",
    "canvasMode": "hw-e2000",
    "accent": "#ffa238",
    "palette": [
      "#58f2dc",
      "#ffa238",
      "#4d2014"
    ],
    "previewType": "hw-esd",
    "options": {}
  },
  {
    "id": "hw-ta-e9000",
    "name": "TA-E9000 Reference Preamp",
    "category": "Hardware Decks",
    "tag": "Satin champagne gold · 5.1 matrix + 18-band amber VFD",
    "engine": "canvas",
    "canvasMode": "hw-e9000",
    "accent": "#e5c47a",
    "palette": [
      "#ffb347",
      "#fff2cc",
      "#cbb997"
    ],
    "previewType": "hw-champagne",
    "options": {}
  },
  {
    "id": "hw-str-av850",
    "name": "STR-AV850 VFD Receiver",
    "category": "Hardware Decks",
    "tag": "Quartz tuner readout · 22-seg attenuator + 7-band VFD",
    "engine": "canvas",
    "canvasMode": "hw-av850",
    "accent": "#4bf7dc",
    "palette": [
      "#ff6438",
      "#4bf7dc",
      "#0c5c56"
    ],
    "previewType": "hw-deck",
    "options": {}
  },
  {
    "id": "hw-tc-k950",
    "name": "TC-K950 Reference Tape Deck",
    "category": "Hardware Decks",
    "tag": "3-head dual capstan · 28-seg peak bargraph + bias VFD",
    "engine": "canvas",
    "canvasMode": "hw-tck950",
    "accent": "#ffa036",
    "palette": [
      "#ff4f38",
      "#56f5de",
      "#4d2014"
    ],
    "previewType": "hw-esd",
    "options": {}
  },
  {
    "id": "hw-mds-jb940",
    "name": "MDS-JB940 Digital Deck",
    "category": "Hardware Decks",
    "tag": "Slot-load digital · 32-seg ice-blue meters + AMS jog",
    "engine": "canvas",
    "canvasMode": "hw-minidisc",
    "accent": "#a8ebff",
    "palette": [
      "#ff9f40",
      "#a8ebff",
      "#1b3648"
    ],
    "previewType": "hw-deck",
    "options": {}
  },
  {
    "id": "car-sony-xe744",
    "name": "Sony XE-744 Synthesized EQ",
    "category": "Car Audio & EQs",
    "tag": "20-col dual-pair FL spectrum · 70/120Hz sub · Amber/Cobalt & Emerald ILM",
    "engine": "canvas",
    "canvasMode": "car-sony-xe744",
    "accent": "#ffa72b",
    "palette": [
      "#ffa72b",
      "#3b82f6",
      "#b8ef42"
    ],
    "previewType": "car-xe744",
    "options": {}
  },
  {
    "id": "car-sony-xe8mk2",
    "name": "Sony XE-8MkII Graphic EQ",
    "category": "Car Audio & EQs",
    "tag": "7-band bold Cobalt/White/Vermilion VFD · peach backlit preset bar",
    "engine": "canvas",
    "canvasMode": "car-sony-xe8mk2",
    "accent": "#ef5324",
    "palette": [
      "#ef5324",
      "#f8fafc",
      "#2c6cf0"
    ],
    "previewType": "car-xe8",
    "options": {}
  },
  {
    "id": "car-sony-mobile-es",
    "name": "Sony XAV-9500ES Mobile ES EQ",
    "category": "Car Audio & EQs",
    "tag": "10.1\" floating glass touchscreen · 14-band gold capsule EQ & RTA",
    "engine": "canvas",
    "canvasMode": "car-sony-mobile-es",
    "accent": "#f4ca46",
    "palette": [
      "#f4ca46",
      "#38bdf8",
      "#090b10"
    ],
    "previewType": "car-mobile-es",
    "options": {}
  },
  {
    "id": "car-nakamichi-cd700",
    "name": "Nakamichi CD-700II Reference Deck",
    "category": "Car Audio & EQs",
    "tag": "Matte obsidian audiophile chassis · Amber/Green dual bargraph, VU & Phase Scope",
    "engine": "canvas",
    "canvasMode": "car-nakamichi-cd700",
    "accent": "#ffa828",
    "palette": [
      "#ffa828",
      "#4ef288",
      "#14171e"
    ],
    "previewType": "car-nakamichi-cd700",
    "options": {}
  },
  {
    "id": "car-pioneer-p99rs",
    "name": "Pioneer DEX-P99RS Reference DSP",
    "category": "Car Audio & EQs",
    "tag": "Pure-white 31-band OEL RTA · 4-way active X-Over · 10-band EQ sculptor & L/R bars",
    "engine": "canvas",
    "canvasMode": "car-pioneer-p99rs",
    "accent": "#e2f1ff",
    "palette": [
      "#e2f1ff",
      "#60a5fa",
      "#07090e"
    ],
    "previewType": "car-pioneer-p99rs",
    "options": {}
  },
  {
    "id": "meq-midside",
    "name": "Sonora Dynamic M/S",
    "category": "Mastering Equalizers",
    "tag": "Real-time mid-side stereo width & dynamic spectral sculptor",
    "engine": "canvas",
    "canvasMode": "meq-midside",
    "accent": "#a855f7",
    "palette": [
      "#a855f7",
      "#38bdf8",
      "#0a1120"
    ],
    "previewType": "meq",
    "options": {}
  },
  {
    "id": "spec-vna-smith",
    "name": "Keysight PNA-X · 67 GHz VNA Smith Chart",
    "category": "Spectrometers & Lab Instruments",
    "tag": "Dual-pane vector network analyzer · normalized impedance Smith Chart S11 sweep & S21 log magnitude",
    "engine": "canvas",
    "canvasMode": "spec-vna-smith",
    "accent": "#facc15",
    "palette": [
      "#facc15",
      "#38bdf8",
      "#13161b"
    ],
    "previewType": "lab-spec",
    "options": {}
  },
  {
    "id": "spec-rtsa-dpx",
    "name": "Tektronix RSA5126B · Real-Time DPX RF",
    "category": "Spectrometers & Lab Instruments",
    "tag": "Color-graded RF persistence bitmap · 2.44 GHz ISM hopping bursts & live spectrogram waterfall",
    "engine": "canvas",
    "canvasMode": "spec-rtsa-dpx",
    "accent": "#22d3ee",
    "palette": [
      "#22d3ee",
      "#f97316",
      "#11161d"
    ],
    "previewType": "lab-spec",
    "options": {}
  },
  {
    "id": "spec-eye-diagram",
    "name": "Keysight Infiniium UXR · 110 GHz Eye",
    "category": "Spectrometers & Lab Instruments",
    "tag": "224 Gbps PAM4 multi-level eye diagram · persistence mask compliance & picosecond jitter histogram",
    "engine": "canvas",
    "canvasMode": "spec-eye-diagram",
    "accent": "#4ade80",
    "palette": [
      "#4ade80",
      "#facc15",
      "#12151a"
    ],
    "previewType": "lab-spec",
    "options": {}
  },
  {
    "id": "hw-sony-sdp-ep9es",
    "name": "SDP-EP9ES Surround Processor",
    "category": "Hardware Decks",
    "tag": "24-bit digital cinema sound processor · rosewood ES cheeks · live ambience vectorscope & clickable soundfield matrix",
    "engine": "canvas",
    "canvasMode": "hw-sdp-ep9es",
    "accent": "#38bdf8",
    "palette": [
      "#bae6fd",
      "#38bdf8",
      "#0c1118"
    ],
    "previewType": "hardware",
    "options": {}
  },
  {
    "id": "hw-sony-cdp-r10",
    "name": "CDP-R10 Reference Transport & DAC",
    "category": "Flagship Hi-Fi Decks",
    "tag": "Dual-mono reference CD transport & DAC · sapphire optical bay · 40-segment VFD bargraphs & BPM/Key readout",
    "engine": "canvas",
    "canvasMode": "hw-cdp-r10",
    "accent": "#f5b041",
    "palette": [
      "#fde68a",
      "#f5b041",
      "#110f0b"
    ],
    "previewType": "hardware",
    "options": {}
  },
  {
    "id": "lab-transfer-coherence",
    "name": "1/12-Oct Transfer & Coherence Lab",
    "category": "Spectrometers & Lab Instruments",
    "tag": "Dual-channel APx transfer analyzer · ±18 dB Δ|H(f)| magnitude · ±180° phase · γ² coherence & group delay",
    "engine": "canvas",
    "canvasMode": "lab-transfer-coherence",
    "accent": "#22d3ee",
    "palette": [
      "#a5f3fc",
      "#22d3ee",
      "#071018"
    ],
    "previewType": "lab",
    "options": {}
  },
  {
    "id": "lab-r128-radar",
    "name": "EBU R128 Loudness Radar & Goniometer",
    "category": "Mastering",
    "tag": "ITU-R BS.1770-4 circular loudness radar · phosphor Lissajous goniometer · correlation dip-hold & True Peak tiles",
    "engine": "canvas",
    "canvasMode": "lab-r128-radar",
    "accent": "#2dd4bf",
    "palette": [
      "#99f6e4",
      "#2dd4bf",
      "#071014"
    ],
    "previewType": "lab",
    "options": {}
  },
  {
    "id": "hw-sony-str-d2020",
    "name": "Sony STR-D2020 · VFD Control Center",
    "category": "Hardware Decks",
    "tag": "Charcoal-anodized A/V receiver · hexagonal anode micro-mesh VFD · glowing tungsten cathode filaments & motorized volume knob",
    "engine": "canvas",
    "canvasMode": "hw-str-d2020",
    "accent": "#38bdf8",
    "palette": [
      "#bae6fd",
      "#38bdf8",
      "#13171e"
    ],
    "tags": ["sony", "str-d2020", "vfd", "receiver", "soundfield", "dbfb", "hifi"],
    "previewType": "hardware",
    "options": {}
  },
  {
    "id": "car-alpine-7909-jubilee",
    "name": "Alpine 7909 · 30th Anniversary Reference",
    "category": "Car Audio & EQs",
    "tag": "Single-DIN pull-out reference CD tuner · 6 backlit turquoise-emerald Chicklet buttons triggering Studio Scenes 1–6",
    "engine": "canvas",
    "canvasMode": "car-alpine-7909-jubilee",
    "accent": "#10b981",
    "palette": [
      "#6ee7b7",
      "#10b981",
      "#0b1412"
    ],
    "tags": ["alpine", "7909", "jubilee", "chicklet", "pull-out", "cd", "car", "reference"],
    "previewType": "car-pioneer-p99rs",
    "options": {}
  },
  {
    "id": "spec-mastering-rta64",
    "name": "64-Band ISO Mastering Spectrum & RTA",
    "category": "Spectrometers & Lab Instruments",
    "tag": "Frameless full-viewport 64-band ISO 1/6-oct analyzer · gravity peak-hold caps · transient crests & wet-obsidian reflection",
    "engine": "canvas",
    "canvasMode": "spec-mastering-rta64",
    "accent": "#38bdf8",
    "palette": [
      "#e0f2fe",
      "#38bdf8",
      "#06080d"
    ],
    "tags": ["rta", "64-band", "iso", "mastering", "spectrum", "peak-hold", "frameless"],
    "previewType": "lab-spec",
    "options": {}
  },
  {
    "id": "hw-sony-909es-stack",
    "name": "Sony 909ES / SEQ-333ES Bi-Component VFD Stack",
    "category": "Hardware Decks",
    "tag": "Twin-chassis ES reference stack · SEQ-333ES 14-band stereo VFD + interactive 5-band EQ · 909ES amp with Soundfield, DBFB & Crossfeed",
    "engine": "canvas",
    "canvasMode": "hw-sony-909es-stack",
    "accent": "#38bdf8",
    "palette": [
      "#bae6fd",
      "#38bdf8",
      "#12161d"
    ],
    "tags": ["sony", "909es", "seq-333es", "dual-chassis", "vfd", "stack", "crossfeed", "dbfb", "soundfield", "es"],
    "previewType": "hardware",
    "options": {}
  },
];

// Active Cinema 3D HDR Flagships & Signature Environments (21)
export const CINEMA_3D_PRESETS = [
  {
    "id": "cin3d-supernova-pulsar",
    "name": "Supernova Shockwave & Pulsar Nebula (Cinema 3D)",
    "category": "Cinema 3D Showcase",
    "tag": "Blazing HDR pulsar core · synchrotron torus · twin relativistic jets · 3D shockwave shells · 40k ionized filament knots",
    "engine": "cinema3d",
    "cinemaMode": "supernova-pulsar",
    "accent": "#7dd3fc",
    "palette": [
      "#e0f7ff",
      "#60a5fa",
      "#ff7a45"
    ],
    "previewType": "shader-fractal",
    "options": {}
  },
  {
    "id": "cin3d-sony-turntable",
    "name": "Sony PS-X75 — Direct-Drive Studio Turntable",
    "category": "Cinema 3D Showcase",
    "suite": "Reference Studio Decks",
    "featuredInHardware": true,
    "tag": "Interactive 3D draggable S-shaped tonearm & moving-coil cartridge · UV-locked rotating vinyl platter & label · pulsing amber stroboscope rim · brushed aluminum plinth",
    "engine": "cinema3d",
    "cinemaMode": "sony-turntable",
    "accent": "#ff6e28",
    "palette": [
      "#ff6e28",
      "#e6c48a",
      "#1c2028"
    ],
    "previewType": "hw-deck",
    "options": {}
  },
  {
    "id": "cin3d-ferrofluid-crown",
    "name": "Magnetic Ferrofluid Crown",
    "category": "Cinema 3D Showcase",
    "tag": "160×120 Rosensweig magnetic-instability crown · 7-pass GPU Navier-Stokes ripples · liquid-chrome GGX + RoomEnvironment IBL · matte-black anodized obsidian & brushed gunmetal titanium stator bench",
    "engine": "cinema3d",
    "cinemaMode": "ferrofluid-crown",
    "accent": "#7cc8ff",
    "palette": [
      "#dce8f8",
      "#7cc8ff",
      "#080c14"
    ],
    "previewType": "world-3d",
    "options": {}
  },
  {
    "id": "cin3d-kinetic-curl-accelerator",
    "name": "Kinetic Curl Particle Accelerator",
    "category": "Cinema 3D Showcase",
    "tag": "131k GPU ping-pong HalfFloat curl-turbulence particle ribbons · radial bass shockwave implosions · velocity-stretched additive motion streaks & instantaneous transient spark bursts",
    "engine": "cinema3d",
    "cinemaMode": "kinetic-curl-accelerator",
    "accent": "#38bdf8",
    "palette": [
      "#38bdf8",
      "#ffb060",
      "#020308"
    ],
    "previewType": "world-3d",
    "options": {}
  },
  {
    "id": "cin3d-cymatic-ferrofluid-plate",
    "name": "Ferrofluid & Chladni Cymatic Plate",
    "category": "Cinema 3D Showcase",
    "tag": "Analytical 2D/3D Chladni standing-wave interference & magnetic ferrofluid spikes · liquid dark-chrome softbox reflections with Cauchy dispersion & 24k nodal-line micro-grains",
    "engine": "cinema3d",
    "cinemaMode": "cymatic-ferrofluid-plate",
    "accent": "#22d3ee",
    "palette": [
      "#22d3ee",
      "#94a3b8",
      "#020408"
    ],
    "previewType": "world-3d",
    "options": {}
  },
  {
    "id": "cin3d-deepweb-laser-matrix",
    "name": "Deep Web Kinetic Laser Matrix",
    "category": "Cinema 3D Showcase",
    "tag": "48 collimated prism-split volumetric laser beams & 12 sweeping sheets intersecting 64 spring-physics chrome spheres · strobe chases & planar wet-slate floor reflection",
    "engine": "cinema3d",
    "cinemaMode": "deepweb-laser-matrix",
    "accent": "#e879f9",
    "palette": [
      "#e879f9",
      "#38bdf8",
      "#03040a"
    ],
    "previewType": "world-3d",
    "options": {}
  },
  {
    "id": "cin3d-ikeda-acoustic-pyro",
    "name": "Ikeda Acoustic Spectrum & Pyro Matrix",
    "category": "Cinema 3D Showcase",
    "tag": "Ryoji Ikeda-grade 64-band barcode telemetry wall with pre-fold Euclidean AA · 1,536 standing-wave plasma & tungsten pyro jets sheared by live GPU Navier-Stokes vorticity",
    "engine": "cinema3d",
    "cinemaMode": "ikeda-acoustic-pyro",
    "accent": "#fb923c",
    "palette": [
      "#fb923c",
      "#38bdf8",
      "#020306"
    ],
    "previewType": "world-3d",
    "options": {}
  },
  {
    "id": "cin3d-vector-highway",
    "name": "Horizon Highway",
    "category": "Cinema 3D Showcase",
    "tag": "Pure-GPU 320x160 nocturnal asphalt highway & twilight canyon relief · Rayleigh/Mie dusk sky · pre-fold AA lane markings & streaming mist particles",
    "engine": "cinema3d",
    "cinemaMode": "vector-highway",
    "accent": "#7cc4ff",
    "palette": [
      "#7cc4ff",
      "#e8a57a",
      "#060912"
    ],
    "previewType": "world-3d",
    "options": {}
  },
  {
    "id": "cin3d-wellenwanne-caustics",
    "name": "Wellenwanne LFO Wave Basin",
    "category": "Cinema 3D Showcase",
    "tag": "Carsten Nicolai-grade 192×192 liquid-mercury wave basin · 8-transducer capillary impulse wavelets · analytical chromatic Jacobian refractive caustics",
    "engine": "cinema3d",
    "cinemaMode": "wellenwanne-caustics",
    "accent": "#38bdf8",
    "palette": [
      "#38bdf8",
      "#e0f2fe",
      "#02040a"
    ],
    "previewType": "world-3d",
    "options": {}
  },
  {
    "id": "cin3d-xy-vector-oscilloscope",
    "name": "XY Vector Lissajous Beam",
    "category": "Cinema 3D Showcase",
    "tag": "Jerobeam Fenderson-grade stereo XY phase-space CRT stage · 4,096 Hermite capsule-SDF micro-segments · inverse beam-velocity phosphor dwell bloom",
    "engine": "cinema3d",
    "cinemaMode": "xy-vector-oscilloscope",
    "accent": "#34f5a6",
    "palette": [
      "#34f5a6",
      "#5ce1ff",
      "#020408"
    ],
    "previewType": "world-3d",
    "options": {}
  },
  {
    "id": "cin3d-synchromy-light-organ",
    "name": "Synchromy 64-Band Light Organ",
    "category": "Cinema 3D Showcase",
    "tag": "Norman McLaren-grade 64-column variable-density optical soundtrack matrix · pre-fold Euclidean Nyquist AA · planar wet-obsidian reflection",
    "engine": "cinema3d",
    "cinemaMode": "synchromy-light-organ",
    "accent": "#e2f1ff",
    "palette": [
      "#e2f1ff",
      "#38bdf8",
      "#020308"
    ],
    "previewType": "world-3d",
    "options": {}
  },
  {
    "id": "cin3d-chromesthesia-glass-harp",
    "name": "Chromesthesia Optical Glass Harp",
    "category": "Cinema 3D Showcase",
    "tag": "12 C–B crown-glass resonant prism blades · 36 Cauchy RGB caustic light ribbons · live pitch-class dispersion & 24K prism-dust motes",
    "engine": "cinema3d",
    "cinemaMode": "chromesthesia-glass-harp",
    "accent": "#c084fc",
    "palette": [
      "#f3e8ff",
      "#c084fc",
      "#020308"
    ],
    "previewType": "world-3d",
    "options": {}
  },
  {
    "id": "cin3d-hokusai-woodblock-crest",
    "name": "Kanagawa Carved Woodblock Wave Relief",
    "category": "Cinema 3D Showcase",
    "tag": "Ukiyo-e Prussian-blue & washi ivory carved woodblock relief · 384×192 breaking wave crest with mokume grain normals · 65K spray particles & Mt. Fuji bokashi horizon",
    "engine": "cinema3d",
    "cinemaMode": "hokusai-woodblock-crest",
    "accent": "#3b82f6",
    "palette": [
      "#f3ede0",
      "#1e3a8a",
      "#060d1f"
    ],
    "previewType": "world-3d",
    "options": {}
  },
  {
    "id": "cin3d-wyland-abyssal-caustics",
    "name": "Bioluminescent Pelagic Reef Cathedral",
    "category": "Cinema 3D Showcase",
    "tag": "Deep cobalt pelagic reef canyon · 3-wavelength refractive Jacobian caustics · 262K HalfFloat GPU curl-advected plankton & 24 Fresnel abyssal medusae",
    "engine": "cinema3d",
    "cinemaMode": "wyland-abyssal-caustics",
    "accent": "#22d3ee",
    "palette": [
      "#67e8f9",
      "#0284c7",
      "#030a18"
    ],
    "previewType": "world-3d",
    "options": {}
  },
  {
    "id": "cin3d-kurokawa-unfold-nebula",
    "name": "Unfold Molecular Cloud Nebula",
    "category": "Cinema 3D Showcase",
    "tag": "Astrophysical molecular-cloud star-formation cradle · 256×128 filamentary density manifold · concentric accretion shockwaves & 196K Planck blackbody stars",
    "engine": "cinema3d",
    "cinemaMode": "kurokawa-unfold-nebula",
    "accent": "#818cf8",
    "palette": [
      "#e0f2fe",
      "#6366f1",
      "#04060f"
    ],
    "previewType": "world-3d",
    "options": {}
  },
  {
    "id": "cin3d-biophony-spectral-tapestry",
    "name": "Biophony Spectral Tapestry",
    "category": "Cinema 3D Showcase",
    "tag": "3D stratified acoustic-niche spectrogram point-cloud & 64 ecological ribbons · geophony-to-avian canopy · 2560×1440 wet-obsidian planar mirror floor",
    "engine": "cinema3d",
    "cinemaMode": "biophony-spectral-tapestry",
    "accent": "#2dd4bf",
    "palette": [
      "#99f6e4",
      "#0f766e",
      "#04090c"
    ],
    "previewType": "world-3d",
    "options": {}
  },
  {
    "id": "cin3d-skunkworks-mach-plume",
    "name": "Skunk Works · Mach-Diamond Afterburner",
    "category": "Cinema 3D Showcase",
    "tag": "SR-71 black-titanium aft nacelle & 20 articulated petals · supersonic Prandtl-Meyer Mach shock diamonds · Schlieren heat shimmer & 65K embers",
    "engine": "cinema3d",
    "cinemaMode": "skunkworks-mach-plume",
    "accent": "#38bdf8",
    "palette": [
      "#e0f2fe",
      "#38bdf8",
      "#0b1220"
    ],
    "tags": ["skunk works", "mach diamond", "afterburner", "supersonic", "prandtl-meyer", "schlieren", "sr-71", "jet"],
    "previewType": "world-3d",
    "options": {}
  },
  {
    "id": "cin3d-lozano-voice-array",
    "name": "Lozano · 64-Beacon Voice Searchlight Atrium",
    "category": "Cinema 3D Showcase",
    "tag": "Semicircular rotunda of 64 xenon/LED voice-keyed searchlights · Mie-scattering volumetric haze beams · 2560×1440 wet-obsidian planar mirror floor",
    "engine": "cinema3d",
    "cinemaMode": "lozano-voice-array",
    "accent": "#e2e8f0",
    "palette": [
      "#f8fafc",
      "#94a3b8",
      "#05070c"
    ],
    "tags": ["lozano-hemmer", "voice array", "searchlight", "64-beacon", "volumetric", "mie", "atrium", "reflection"],
    "previewType": "world-3d",
    "options": {}
  },
  {
    "id": "cin3d-ikeda-test-pattern",
    "name": "Ikeda · Binary Barcode Monolith",
    "category": "Cinema 3D Showcase",
    "tag": "Quantized 64-column monochrome binary barcode light monolith · pre-fold derivative AA · downbeat register strobes & 2560×1440 wet-obsidian mirror",
    "engine": "cinema3d",
    "cinemaMode": "ikeda-test-pattern",
    "accent": "#e2e8f0",
    "palette": [
      "#f8fafc",
      "#94a3b8",
      "#010204"
    ],
    "tags": ["ikeda", "test pattern", "barcode", "binary", "monolith", "monochrome", "timecode", "strobe"],
    "previewType": "world-3d",
    "options": {}
  },
  {
    "id": "cin3d-henke-equation-manifold",
    "name": "Henke · Equation Phase Manifold",
    "category": "Cinema 3D Showcase",
    "tag": "16K volumetric laser capsule micro-segments · coupled Clifford-Lissajous differential manifolds · Mie chamber haze & planar mirror bounce",
    "engine": "cinema3d",
    "cinemaMode": "henke-equation-manifold",
    "accent": "#34d399",
    "palette": [
      "#a7f3d0",
      "#22d3ee",
      "#02060a"
    ],
    "tags": ["henke", "equation", "manifold", "clifford", "lissajous", "laser", "haze", "vector"],
    "previewType": "world-3d",
    "options": {}
  },
  {
    "id": "cin3d-vogel-sonic-sculpture",
    "name": "Vogel · 64-String Sonic Sculpture",
    "category": "Cinema 3D Showcase",
    "tag": "Matte-black anodized tension frame · 64 electromagnetic micro-solenoid strikers · damped 4-overtone titanium strings & planar obsidian mirror",
    "engine": "cinema3d",
    "cinemaMode": "vogel-sonic-sculpture",
    "accent": "#cbd5e1",
    "palette": [
      "#f1f5f9",
      "#64748b",
      "#04060a"
    ],
    "tags": ["vogel", "sonic sculpture", "64-string", "solenoid", "titanium", "overtone", "kinetic"],
    "previewType": "world-3d",
    "options": {}
  },
];

// Dedicated On-Demand 3D Graphics & Visual Environments (21 Cinema 3D + 9 Precision 5K Shaders = 30)
export const WORLD_3D_PRESETS = [
  ...CINEMA_3D_PRESETS,
  {
    "id": "holo-voxel-ribbon",
    "name": "Helix Strand Ribbon · Volumetric LED",
    "category": "Holographic & Kinetic Light",
    "tag": "Horizontal 3D double-helix silk waves & orbital filaments woven across tens of thousands of micro-LED beads",
    "engine": "webgl",
    "shaderMode": "holoVoxelRibbon3d",
    "accent": "#38bdf8",
    "palette": [
      "#f0f9ff",
      "#38bdf8",
      "#6366f1"
    ],
    "previewType": "shader-fractal",
    "options": {}
  },
  {
    "id": "topo-wireframe-valley",
    "name": "Tactical Vector · 3D Terrain Mesh",
    "category": "Topographical Atlas",
    "tag": "Hidden-line perspective wireframe topography · glowing emerald scan grid & elevation peak markers",
    "engine": "webgl",
    "shaderMode": "topoWireframeValley3d",
    "accent": "#10b981",
    "palette": [
      "#34d399",
      "#059669",
      "#030d09"
    ],
    "previewType": "shader-ps",
    "options": {}
  },
  {
    "id": "opt-monos-violet-surge",
    "name": "Monos Ultraviolet · Harmonic Surge",
    "category": "Optical Matrix & Diffuser Light",
    "tag": "Frosted square honeycomb matrix · rising ultraviolet-to-periwinkle surge & pulsing floating core orbs",
    "engine": "webgl",
    "shaderMode": "optMonosVioletSurge3d",
    "accent": "#8b5cf6",
    "palette": [
      "#e9d5ff",
      "#8b5cf6",
      "#1e1042"
    ],
    "previewType": "shader-ps",
    "options": {}
  },
  {
    "id": "opt-prismatic-dichroic-ribbon",
    "name": "Prismatic Dichroic · Sinuous Wave",
    "category": "Optical Matrix & Diffuser Light",
    "tag": "Micro-dimple lenticular bead diffuser · undulating orchid-magenta & seafoam-cyan 3D sculpted wave ribbons",
    "engine": "webgl",
    "shaderMode": "optPrismaticDichroic3d",
    "accent": "#ec4899",
    "palette": [
      "#f472b6",
      "#5eead4",
      "#180d22"
    ],
    "previewType": "shader-ps",
    "options": {}
  },
  {
    "id": "opt-orchid-dot-cascade",
    "name": "Orchid Matrix · Cascading Columns",
    "category": "Optical Matrix & Diffuser Light",
    "tag": "Dual-depth frosted square LED matrix · shimmering electric-orchid columns, white-hot cores & moire bloom",
    "engine": "webgl",
    "shaderMode": "optOrchidDotCascade3d",
    "accent": "#e879f9",
    "palette": [
      "#fdf4ff",
      "#d946ef",
      "#2e0836"
    ],
    "previewType": "shader-ps",
    "options": {}
  },
  {
    "id": "opt-glacial-cyan-matrix",
    "name": "Glacial Cyan · Volumetric Matrix",
    "category": "Optical Matrix & Diffuser Light",
    "tag": "Multi-layer aqua honeycomb diffuser · radiant electric-cyan LED columns with deep frosted parallax glow",
    "engine": "webgl",
    "shaderMode": "optGlacialCyanMatrix3d",
    "accent": "#22d3ee",
    "palette": [
      "#ecfeff",
      "#06b6d4",
      "#042330"
    ],
    "previewType": "shader-ps",
    "options": {}
  },
  {
    "id": "opt-moire-interference-lattice",
    "name": "Moire Lattice · Dual-Plane Matrix",
    "category": "Optical Matrix & Diffuser Light",
    "tag": "Counter-rotating depth-separated dot-matrix screens · hypnotic cobalt & periwinkle optical moire interference",
    "engine": "webgl",
    "shaderMode": "optMoireLattice3d",
    "accent": "#6366f1",
    "palette": [
      "#bae6fd",
      "#6366f1",
      "#0b102b"
    ],
    "previewType": "shader-ps",
    "options": {}
  },
  {
    "id": "opt-neon-matrix-waterfall",
    "name": "Phosphor Cascade · Vertical Dot Rain",
    "category": "Optical Matrix & Diffuser Light",
    "tag": "Frosted micro-square LED wall · falling violet, fuchsia & cyan phosphor trails with milky acrylic afterglow",
    "engine": "webgl",
    "shaderMode": "optPhosphorCascade3d",
    "accent": "#a855f7",
    "palette": [
      "#f5d0fe",
      "#a855f7",
      "#110924"
    ],
    "previewType": "shader-ps",
    "options": {}
  },
  {
    "id": "opt-dichroic-diamond-quilt",
    "name": "Dichroic Quilt · Beveled Diamond Lenses",
    "category": "Optical Matrix & Diffuser Light",
    "tag": "45-degree beveled pyramidal diamond lens grid · oblique sunset-coral & molten-gold chromatic refraction",
    "engine": "webgl",
    "shaderMode": "optDichroicDiamond3d",
    "accent": "#fb7185",
    "palette": [
      "#fde68a",
      "#fb7185",
      "#1f0824"
    ],
    "previewType": "shader-ps",
    "options": {}
  },
];

// Seamless migration maps for any previously saved localStorage IDs
export const LEGACY_PRESET_MAP = {
  "sony-ta-e2000esd": "hw-ta-e2000",
  "sony-ta-n77es": "hw-ta-e2000",
  "sony-ta-e1000esd": "hw-ta-e2000",
  "sony-ta-e9000es": "hw-ta-e9000",
  "sony-str-av850": "hw-str-av850",
  "sony-str-d2020": "hw-sony-str-d2020",
  "sony-sdp-777es": "hw-sony-sdp-ep9es",
  "sony-seq711": "hw-ta-e2000",
  "sony-seq333es": "hw-ta-e2000",
  "sony-seq411": "hw-ta-e2000",
  "sony-tck950es": "hw-tc-k950",
  "sony-mds-jb940": "hw-mds-jb940",
  "sony-ta-av650": "hw-str-av850",
  "sony-seq-v902": "hw-ta-e2000",
  "sony-seq50": "hw-ta-e2000",
  "sony-lbt-d707": "hw-str-av850",
  "sony-cdx-c90": "hw-mds-jb940",
  "sony-xplod-m600": "car-sony-xe744",
  "sony-walkman-wm1z": "hw-tc-k950",
  "aether-drift": "holo-voxel-ribbon",
  "3d-gaia-ps3": "cin3d-supernova-pulsar",
  "3d-bravia-cathedral": "opt-prismatic-dichroic-ribbon",
  "3d-cyber-shibuya": "opt-orchid-dot-cascade",
  "3d-milkdrop-warp": "cin3d-kinetic-curl-accelerator",
  "3d-solar-horizon": "cin3d-vector-highway",
  "3d-sevastopol-kg348": "spec-rtsa-dpx",
  "scope-tek-2465b": "cin3d-xy-vector-oscilloscope",
  "scope-marantz-2130": "cin3d-xy-vector-oscilloscope",
  "scope-mcintosh-mpi4": "cin3d-xy-vector-oscilloscope",
  "scope-tek-545b": "cin3d-xy-vector-oscilloscope",
  "scope-tek-1720": "cin3d-xy-vector-oscilloscope",
  "spec-tek-crt": "spec-rtsa-dpx",
  "spec-tdr-cable": "spec-rtsa-dpx",
  "spec-curve-tracer": "spec-rtsa-dpx",
  "spec-cern-calorimeter": "spec-rtsa-dpx",
  "mod-tektronix-xy": "spec-rtsa-dpx",
  "meq-pultec": "meq-midside",
  "meq-ssl4k": "meq-midside",
  "meq-neve1073": "meq-midside",
  "meq-api5500": "meq-midside",
  "meq-manley": "meq-midside",
  "hw-ta-n77": "hw-ta-e2000",
  "hw-nagra-ivs": "hw-ta-e2000",
  "hw-nixie-in13": "hw-ta-e2000",
  "hifi8-sony-es": "hw-ta-e2000",
  "hifi8-mcintosh": "hw-ta-e2000",
  "hifi8-accuphase": "hw-ta-e2000",
  "hifi8-nagra": "hw-ta-e2000",
  "hifi8-technics": "hw-ta-e2000",
  "bench-chrome-cassette": "hw-ta-e2000",
  "bench-quad-tubes": "hw-ta-e2000",
  "horo-nixie-chronometer": "hw-ta-e2000",
  "mcintosh-vu": "hw-ta-e2000",
  "hw-nixie": "hw-ta-e2000",
  "hw-tan77": "hw-ta-e2000",
  "hw-nagra": "hw-ta-e2000",
  "car-alpine-cda7930": "car-sony-xe744",
  "car-alpine-7909": "car-alpine-7909-jubilee",
  "car-mcintosh-mx406": "car-sony-xe744",
  "cin3d-cern-lhc": "cin3d-kinetic-curl-accelerator",
  "cin3d-tesla-plasma": "cin3d-kinetic-curl-accelerator",
  "cin3d-infinity-mirror": "cin3d-kinetic-curl-accelerator",
  "cin3d-kinetic-chandelier": "cin3d-kinetic-curl-accelerator",
  "cin3d-quantum-bloch": "cin3d-kinetic-curl-accelerator",
  "cin3d-protrude-flow-ferro": "cin3d-kinetic-curl-accelerator",
  "qcos-cern": "cin3d-kinetic-curl-accelerator",
  "qcos-bloch": "cin3d-kinetic-curl-accelerator",
  "phen-tesla-plasma": "cin3d-kinetic-curl-accelerator",
  "lit8-infinity": "cin3d-kinetic-curl-accelerator",
  "lit8-chandelier": "cin3d-kinetic-curl-accelerator",
  "3d-custom-glsl": "holo-voxel-ribbon",
  "holo-voxon-polyrhythm": "holo-voxel-ribbon",
  "holo-voxon-helix": "holo-voxel-ribbon",
  "holo-voxon-orrery": "holo-voxel-ribbon",
  "holo-voxon-megacity": "holo-voxel-ribbon",
  "topo-bathymetry-sonar": "topo-wireframe-valley",
  "topo-seismic-faultline": "topo-wireframe-valley",
  "opt-emerald-honeycomb-caustic": "opt-monos-violet-surge",
  "opt-polar-radial-matrix": "opt-monos-violet-surge",
  "cin3d-chladni-resonant-monolith": "cin3d-chromesthesia-glass-harp",
  "cin3d-kymatics-acoustic-levitator": "cin3d-chromesthesia-glass-harp"
};

export const UI_SHELLS = [
  { id: 'studio',  name: 'Studio',  desc: 'Clean full-stage workspace with streamlined input & preset bar' },
  { id: 'console', name: 'Console', desc: 'Adds EBU R128 / 4× True Peak telemetry rail & calibrated VU bridge' },
  { id: 'meters',  name: 'Meters',  desc: 'Full stage + bottom multi-meter dock (Waveform, RTA, Phase, LUFS)' },
  { id: 'minimal', name: 'Minimal', desc: 'Pure distraction-free stage with auto-hiding floating pill' },
];

export const LEGACY_SHELL_MAP = {
  pixel: 'studio',
  'sony-es': 'studio',
  liquid: 'studio',
  studio: 'console',
  minimeters: 'meters',
  ambient: 'minimal',
  compact: 'minimal',
};

export const EQ_BANDS = [
  { id: 'sub', label: '60 Hz', freq: 60, type: 'lowshelf', q: 0.7 },
  { id: 'low', label: '230 Hz', freq: 230, type: 'peaking', q: 1.0 },
  { id: 'mid', label: '910 Hz', freq: 910, type: 'peaking', q: 1.1 },
  { id: 'pres', label: '3.6 kHz', freq: 3600, type: 'peaking', q: 1.0 },
  { id: 'air', label: '12 kHz', freq: 12000, type: 'highshelf', q: 0.7 },
];

export const EQ_PRESETS = {
  flat:       { name: 'Flat',            gains: [0, 0, 0, 0, 0] },
  sonyClear:  { name: 'Reference Clear', gains: [2.5, -0.5, 1.0, 2.5, 3.5] },
  warm:       { name: 'Warm Analog',     gains: [3.5, 2, -0.5, -1, 1.5] },
  vocal:      { name: 'Vocal Presence',  gains: [-2, -1, 2.5, 3.5, 1] },
  sub:        { name: 'Sub Contour',     gains: [5.5, 2.0, -1, 0.5, 1.5] },
  lateNight:       { name: 'Late Night',       gains: [-3, 1.5, 2, 1, -2] },
  pultecTrick:     { name: 'Pultec Trick',     gains: [4.5, -2.5, 0.5, 2.5, 3.0] },
  sslBusPunch:     { name: 'SSL Bus Punch',    gains: [2.5, -1.0, 1.5, 3.0, 2.0] },
  neveTransformer: { name: 'Neve Class-A',     gains: [3.0, 1.5, 1.0, -0.5, 2.0] },
  harmanTarget:    { name: 'Harman Target',    gains: [4.0, 0.5, 0.0, 1.5, -1.0] },
  fletcherLoudness:{ name: 'ISO Loudness',     gains: [5.0, 1.0, -1.5, 1.5, 4.0] },
  vinylMaster:     { name: 'Vinyl Master',     gains: [2.0, 2.5, 0.5, -1.0, -2.0] },
  atmosCinema:     { name: 'Atmos Cinema',     gains: [5.5, 0.0, 1.5, 2.0, 2.5] },
  clubSub:         { name: 'Club Sub 32Hz',    gains: [6.5, 1.5, -1.0, 2.0, 3.0] },
  vocalAir:        { name: 'Broadcast Air',    gains: [-2.5, -0.5, 2.0, 3.5, 4.5] },
  triodeWarmth:    { name: '300B Triode',      gains: [3.0, 2.5, 1.0, -1.0, 0.5] },
  jdmContour:      { name: 'JDM Mobile ES',    gains: [4.0, -1.0, 0.5, 3.0, 4.0] },
  clarityTilt:     { name: 'Mastering Tilt',   gains: [-1.5, -0.5, 0.5, 2.0, 3.5] },
};

export const SOUNDFIELD_MODES = [
  { id: 'off',     code: 0, name: 'Direct (Bypass)',    desc: 'Uncolored linear studio path',                                                   sec: 0 },
  { id: 'hall',    code: 1, name: 'Concert Hall',       desc: 'Symphony hall with 8 lateral early reflections & air damping (1.85s RT60)',     sec: 2.05 },
  { id: 'church',  code: 2, name: 'Cathedral / Church', desc: 'Diffused stone cathedral modal tail (3.10s RT60)',                              sec: 3.30 },
  { id: 'jazz',    code: 3, name: 'Jazz Club',          desc: 'Tight wood-paneled club ambience (0.65s RT60)',                                 sec: 0.80 },
  { id: 'stadium', code: 4, name: 'Stadium',            desc: 'Open-air arena with discrete slapback echoes (2.45s RT60)',                     sec: 2.65 },
  { id: 'live',    code: 5, name: 'Live Stage',         desc: 'Energetic live stage bounce & presence ambience (1.25s RT60)',                  sec: 1.45 },
  { id: 'studio',  code: 6, name: 'Studio',             desc: 'Tight control-room mastering ambience (0.42s RT60)',                            sec: 0.55 },
  { id: 'opera',   code: 7, name: 'Opera House',        desc: 'Warm horseshoe auditorium with plush balcony absorption (1.55s RT60)',          sec: 1.75 },
];

// Merge built-in SDK proof-of-architecture presets (canvas decks -> PRESETS, cinema3d -> CINEMA_3D_PRESETS & WORLD_3D_PRESETS)
const _sdkRegistered = getSdkPresets().filter((p) => p && !p.isUserVariant);
const _existingPresetIds = new Set([...PRESETS, ...CINEMA_3D_PRESETS, ...WORLD_3D_PRESETS].map((p) => p.id));
for (const rawSpec of _sdkRegistered) {
  if (_existingPresetIds.has(rawSpec.id)) continue;
  const entry = normalizeSdkPresetForCatalog(rawSpec);
  _existingPresetIds.add(entry.id);
  if (entry.engine === 'cinema3d') {
    CINEMA_3D_PRESETS.push(entry);
    WORLD_3D_PRESETS.push(entry);
  } else if (entry.engine === 'webgl') {
    WORLD_3D_PRESETS.push(entry);
  } else {
    PRESETS.push(entry);
  }
}

// Deterministically annotate every preset across all registries with 4-tier catalog metadata
applyCatalogTiers(PRESETS);
applyCatalogTiers(CINEMA_3D_PRESETS);
applyCatalogTiers(WORLD_3D_PRESETS);

