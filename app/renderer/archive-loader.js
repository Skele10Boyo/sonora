// Sonora — Single-Flight Lazy Archive Loader
// Loads all archived WebGL1 shaders, 28 archived Cinema 3D builders, 29 archived 2D suites,
// and 3 archived car audio deck modules strictly on demand when the user unlocks/opens Archive.
// In Studio Standalone builds, app/build-preview.mjs replaces this module with a zero-byte stub.

import { SonoraWebGLEngine } from './webgl-engine.js';
import { registerArchivedCinemaBuilders } from './cinema-scenes.js';
import { SonoraCanvasEngine } from './canvas-engine.js';
import { CarAudioDeckRenderer } from './car-audio-decks.js';

let _archiveLoaded = false;
let _archiveLoading = false;
let _loadPromise = null;

export function isArchiveAvailable() {
  return typeof window === 'undefined' ? true : window.__SONORA_ARCHIVE_BUNDLED__ !== false;
}

export function isArchiveLoaded() {
  return _archiveLoaded;
}

export function isArchiveLoading() {
  return _archiveLoading;
}

export function ensureArchiveLoaded() {
  if (_archiveLoaded) return Promise.resolve(true);
  if (!isArchiveAvailable()) return Promise.resolve(false);
  if (_loadPromise) return _loadPromise;

  _archiveLoading = true;
  _loadPromise = Promise.all([
    import('./webgl-shaders-archive.js'),
    import('./cinema-scenes-archive-core.js'),
    import('./cinema-scenes-batch1.js'),
    import('./cinema-scenes-fluid.js'),
    import('./cinema-scenes-rebuilds.js'),
    import('./cinema-scenes-batch3.js'),
    import('./cinema-scenes-batch4.js'),
    import('./cinema-scenes-batch5.js'),
    import('./cinema-scenes-batch6.js'),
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
    import('./canvas-classic-archive.js'),
  ])
    .then(([
      webglArchive,
      cinCore,
      cinBatch1,
      cinFluid,
      cinRebuilds,
      cinBatch3,
      cinBatch4,
      cinBatch5,
      cinBatch6,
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
      classicCanvasMod,
    ]) => {
      const { COMMON_HEADER, VOXEL_STRAND_GLSL } = SonoraWebGLEngine.getCommonShaderDeps();
      SonoraWebGLEngine.registerArchivedShaders(
        webglArchive.buildArchivedWebGLShaders(COMMON_HEADER, VOXEL_STRAND_GLSL)
      );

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
      });

      _archiveLoaded = true;
      _archiveLoading = false;
      return true;
    })
    .catch((err) => {
      _archiveLoading = false;
      _loadPromise = null;
      console.warn('[Sonora Archive] Failed to lazy-load archived modules:', err?.message || err);
      return false;
    });

  return _loadPromise;
}
