// Sonora Cinema 3D — Live Audit Pass 2: 5 Complete Ground-Up Flagship Rebuilds
// 1. cin3d-sony-turntable      — Vintage Sony PS-X75 Direct-Drive Turntable (Interactive Draggable Tonearm + UV-Locked Label)
// 2. cin3d-metro-monorail      — Elevated Metropolitan Monorail Corridor (Crisp Architecture, 5-Car Train, Zero Ghosting)
// 3. cin3d-orbital-observatory — Panoramic Orbital Observatory Deck (Unobstructed 3D PBR Earth + Cloud Shell + Clean Cupola)
// 4. cin3d-subglacial-cavern   — Crystalline Subglacial Ice Cavern (Anchored Stalactites, Planar Meltwater, 32 Spectrum Columns)
// 5. cin3d-hydrothermal-vents  — Hydrothermal Vents & Deep-Sea Bioluminescent Jellyfish (Ultrawide Framed, Zero Clipping/Popping)

// ============================================================================
// PURE EXPORTED MATH & INVARIANT HELPERS (UNIT-TESTABLE IN NODE, ZERO DOM)
// ============================================================================

// Re-export the rebuilt flagship Sony PS-X75 / PS-X70 Biotracer Direct-Drive Turntable
export { buildSonyTurntableScene, computeTurntableTonearmAngle } from './cinema-sony-turntable.js';

// Re-export the rebuilt Nocturnal Elevated Urban Monorail Viaduct & Station Corridor (Zero Ghosting)
export {
  buildMetroMonorailScene,
  MONORAIL_SPEC,
  evalViaductCurve,
  evalTrackPoint,
  computeMonorailTrainKinematics,
  computeMonorailAudioDrive,
  updateMonorailSpectrumBands,
  computeMonorailCameraPose,
} from './cinema-metro-monorail.js';

// Re-export the rebuilt ISS Cupola Panoramic Orbital Observatory Deck
export {
  buildOrbitalObservatoryScene,
  ORBITAL_CUPOLA_SPEC,
  computeOrbitalAudioDrive,
  computeOrbitalCameraPose,
  updateOrbitalSillHarmonics,
} from './cinema-orbital-observatory.js';

// Re-export the rebuilt zero-polygon GLSL3 raymarched Icelandic Blue-Ice Subglacial Cavern
export {
  buildSubglacialCavernScene,
  computeSubglacialCeilingHeight,
  getSubglacialTunnelCenterX,
  updateSubglacialSpectrumBands,
  computeSubglacialCamera,
  getSubglacialRaymarchBudget,
} from './cinema-subglacial-cavern.js';

// Re-export the rebuilt hybrid Raymarched + Navier-Stokes + 3D Bioluminescent Jellyfish Hydrothermal Vents
export {
  buildHydrothermalVentsScene,
  getAbyssTerrainHeight,
  getSeafloorAndVentHeight,
  enforceJellyfishClearance,
  computeUltrawideAbyssCamera,
} from './cinema-hydrothermal-vents.js';
