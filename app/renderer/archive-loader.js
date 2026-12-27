// Sonora — Per-Engine Single-Flight Lazy Archive Loader
// Loads archived WebGL1 shaders, 28 archived Cinema 3D builders, and 29 archived 2D suites
// plus 3 archived car audio deck modules independently on demand per engine.
// In Studio Standalone builds, app/build-preview.mjs replaces this module with a split-chunk shim.

import { SonoraWebGLEngine } from './webgl-engine.js';
import { registerArchivedCinemaBuilders } from './cinema-scenes.js';
import { SonoraCanvasEngine } from './canvas-engine.js';
import { CarAudioDeckRenderer } from './car-audio-decks.js';

const _loaded = { webgl: false, cinema: false, canvas: false };
const _loading = { webgl: false, cinema: false, canvas: false };
const _promises = { webgl: null, cinema: null, canvas: null };

export function resolveArchiveEngineKind(presetOrEngine) {
  const raw = typeof presetOrEngine === 'string'
    ? presetOrEngine
    : (presetOrEngine && typeof presetOrEngine === 'object' ? presetOrEngine.engine : '');
  const eng = String(raw || '').trim().toLowerCase();
  if (eng === 'webgl' || eng === 'webgl2') return 'webgl';
  if (eng === 'cinema3d' || eng === 'cinema') return 'cinema';
  return 'canvas';
}

function normalizeKind(kind) {
  return resolveArchiveEngineKind(kind);
}

export function isArchiveAvailable() {
  return typeof window === 'undefined' ? true : window.__SONORA_ARCHIVE_BUNDLED__ !== false;
}

export function isArchiveEngineLoaded(kind) {
  return Boolean(_loaded[normalizeKind(kind)]);
}

export function isArchiveLoadedForPreset(presetOrEngine) {
  return isArchiveEngineLoaded(resolveArchiveEngineKind(presetOrEngine));
}

export function isArchiveEngineLoading(kind) {
  return Boolean(_loading[normalizeKind(kind)]);
}

export function isArchiveLoaded() {
  return _loaded.webgl && _loaded.cinema && _loaded.canvas;
}

export function isArchiveLoading() {
  return _loading.webgl || _loading.cinema || _loading.canvas;
}

function loadWebGLArchive() {
  return import('./webgl-shaders-archive.js').then((webglArchive) => {
    const { COMMON_HEADER, VOXEL_STRAND_GLSL } = SonoraWebGLEngine.getCommonShaderDeps();
    SonoraWebGLEngine.registerArchivedShaders(
      webglArchive.buildArchivedWebGLShaders(COMMON_HEADER, VOXEL_STRAND_GLSL)
    );
  });
}

function loadCinemaArchive() {
  return Promise.all([
    import('./cinema-scenes-archive-core.js'),
    import('./cinema-scenes-batch1.js'),
    import('./cinema-scenes-fluid.js'),
    import('./cinema-scenes-rebuilds.js'),
    import('./cinema-scenes-batch3.js'),
    import('./cinema-scenes-batch4.js'),
    import('./cinema-scenes-batch5.js'),
    import('./cinema-scenes-batch6.js'),
  ]).then(([
    cinCore,
    cinBatch1,
    cinFluid,
    cinRebuilds,
    cinBatch3,
    cinBatch4,
    cinBatch5,
    cinBatch6,
  ]) => {
    registerArchivedCinemaBuilders({
      'caldera-infrasound': cinCore.buildCalderaInfrasoundScene,
      'theia-impact': cinCore.buildTheiaImpactScene,
      'neon-rain': cinBatch1.buildNeonRainScene,
      'iceland-aurora': cinBatch1.buildIcelandAuroraScene,
      'solar-eclipse': cinBatch1.buildSolarEclipseScene,
      'dolomites-alpenglow': cinBatch1.buildDolomitesAlpenglowScene,
      'sahara-dunes': cinBatch1.buildSaharaDunesScene,
      'abyssal-ink-gold': cinFluid.buildAbyssalInkGoldScene,
      'pelagic-swell': cinFluid.buildPelagicSwellScene,
      'supercell-mesocyclone': cinFluid.buildSupercellMesocycloneScene,
      'metro-monorail': cinRebuilds.buildMetroMonorailScene,
      'orbital-observatory': cinRebuilds.buildOrbitalObservatoryScene,
      'subglacial-cavern': cinRebuilds.buildSubglacialCavernScene,
      'hydrothermal-vents': cinRebuilds.buildHydrothermalVentsScene,
      'kyoto-bamboo-rain': cinBatch3.buildKyotoBambooRainScene,
      'venice-canal': cinBatch3.buildVeniceCanalScene,
      'cosmic-web': cinBatch3.buildCosmicWebScene,
      'ligo-chirp': cinBatch3.buildLigoChirpScene,
      'gargantua-accretion': cinBatch4.buildGargantuaAccretionScene,
      'anamorphic-rig': cinBatch4.buildAnamorphicRigScene,
      'bose-einstein': cinBatch4.buildBoseEinsteinScene,
      'cathedral-rose': cinBatch5.buildCathedralRoseScene,
      'holographic-stage': cinBatch5.buildHolographicStageScene,
      'neon-gallery': cinBatch5.buildNeonGalleryScene,
      'fog-matrix': cinBatch6.buildFogMatrixScene,
      'schlieren-mach': cinBatch6.buildSchlierenMachScene,
      'starling-murmuration': cinBatch6.buildStarlingMurmurationScene,
      'brutalist-sanctuary': cinBatch6.buildBrutalistSanctuaryScene,
    });
  });
}

function loadCanvasArchive() {
  return Promise.all([
    import('./car-video-decks.js'),
    import('./car-legends-decks.js'),
    import('./car-icons-decks.js'),
    import('./aero-suite.js'),
    import('./windows-suites.js'),
    import('./classic-abstract-viz.js'),
    import('./alien-decks.js'),
    import('./fallout-decks.js'),
    import('./creative-viz.js'),
    import('./hokusai-suite.js'),
    import('./wyland-suite.js'),
    import('./phenomena-suite.js'),
    import('./skunkworks-suite.js'),
    import('./sonic-architect-suite.js'),
    import('./retro-computing-suite.js'),
    import('./broadcast-telemetry-suite.js'),
    import('./biomedical-lab-suite.js'),
    import('./astrophysics-space-suite.js'),
    import('./cyber-netops-suite.js'),
    import('./geophysics-weather-suite.js'),
    import('./horology-automata-suite.js'),
    import('./modular-eurorack-suite.js'),
    import('./psychoacoustic-suite.js'),
    import('./cinematic-worlds-suite.js'),
    import('./quantum-cosmos-suite.js'),
    import('./organic-bio-suite.js'),
    import('./cyber-arcade-suite.js'),
    import('./kinetic-sculpture-suite.js'),
    import('./luxury-automotive-suite.js'),
    import('./architectural-light-suite.js'),
    import('./nextgen-dsp-suite.js'),
    import('./circuit-pcb-suite.js'),
    import('./studio-benchmark-suite.js'),
    import('./canvas-classic-archive.js'),
  ]).then(([
    carVideo,
    carLegends,
    carIcons,
    aeroMod,
    winMod,
    clsMod,
    alienMod,
    falloutMod,
    artMod,
    hokusaiMod,
    wylandMod,
    phenomenaMod,
    skunkMod,
    archMod,
    retroMod,
    teleMod,
    bioMod,
    astroMod,
    netMod,
    geoMod,
    horoMod,
    modMod,
    physMod,
    cineMod,
    qcosMod,
    bio8Mod,
    arc8Mod,
    kin8Mod,
    auto8Mod,
    lit8Mod,
    ndspMod,
    pcbMod,
    benchMod,
    classicCanvasMod,
  ]) => {
    CarAudioDeckRenderer.registerArchivedCarModules({
      video: carVideo,
      legends: carLegends,
      icons: carIcons,
    });

    classicCanvasMod.installClassicCanvasArchive(SonoraCanvasEngine);

    SonoraCanvasEngine.registerArchivedSuites({
      aero: aeroMod.AeroSuiteEngine,
      win: winMod.WindowsSuitesEngine,
      cls: clsMod.ClassicAbstractVizEngine,
      alien: alienMod.AlienDeckRenderer,
      fallout: falloutMod.FalloutDeckRenderer,
      art: artMod.CreativeVizEngine,
      hokusai: hokusaiMod.HokusaiSuiteEngine,
      wyland: wylandMod.WylandSuiteEngine,
      phenomena: phenomenaMod.PhenomenaSuiteEngine,
      skunk: skunkMod.SkunkWorksSuiteEngine,
      arch: archMod.SonicArchitectSuiteEngine,
      retro: retroMod.RetroComputingSuiteEngine,
      tele: teleMod.BroadcastTelemetrySuite,
      bio: bioMod.BiomedicalLabSuite,
      astro: astroMod.AstrophysicsSpaceSuite,
      net: netMod.CyberNetopsSuite,
      geo: geoMod.GeophysicsWeatherSuite,
      horo: horoMod.HorologyAutomataSuite,
      mod: modMod.ModularEurorackSuite,
      phys: physMod.PsychoacousticSuite,
      cine: cineMod.CinematicWorldsSuite,
      qcos: qcosMod.QuantumCosmosSuite,
      bio8: bio8Mod.OrganicBioSuite,
      arc8: arc8Mod.CyberArcadeSuite,
      kin8: kin8Mod.KineticSculptureSuite,
      auto8: auto8Mod.LuxuryAutomotiveSuite,
      lit8: lit8Mod.ArchitecturalLightSuite,
      ndsp: ndspMod.NextGenDspSuite,
      pcb: pcbMod.CircuitPcbSuite,
      bench: benchMod.StudioBenchmarkSuite,
    });
  });
}

export function loadArchiveEngine(kind) {
  const k = normalizeKind(kind);
  if (_loaded[k]) return Promise.resolve(true);
  if (!isArchiveAvailable()) return Promise.resolve(false);
  if (_promises[k]) return _promises[k];

  _loading[k] = true;
  const loaderPromise = k === 'webgl'
    ? loadWebGLArchive()
    : k === 'cinema'
      ? loadCinemaArchive()
      : loadCanvasArchive();

  _promises[k] = loaderPromise
    .then(() => {
      _loaded[k] = true;
      _loading[k] = false;
      return true;
    })
    .catch((err) => {
      _loading[k] = false;
      _promises[k] = null;
      console.warn(`[Sonora Archive] Failed to lazy-load ${k} archive modules:`, err?.message || err);
      return false;
    });

  return _promises[k];
}

export function ensureArchiveForPreset(presetOrEngine) {
  return loadArchiveEngine(resolveArchiveEngineKind(presetOrEngine));
}

export function ensureArchiveLoaded() {
  return Promise.all([
    loadArchiveEngine('webgl'),
    loadArchiveEngine('cinema'),
    loadArchiveEngine('canvas'),
  ]).then((arr) => arr.every(Boolean));
}
