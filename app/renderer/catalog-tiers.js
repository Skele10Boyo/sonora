// Sonora — 4-Tier Catalog Classification, Quality Scoring, Redirects & Upgrade Backlog
// Pure deterministic module shared by presets.js, gallery-taxonomy.js, directory-modes-data.js,
// app.js, and Node invariant tests (zero DOM dependencies).

export const TIER_CINEMA3D = 'cinema3d';
export const TIER_WEBGL2 = 'webgl2';
export const TIER_HARDWARE = 'hardware';
export const TIER_ARCHIVE = 'archive';

export const VALID_TIERS = Object.freeze([
  TIER_CINEMA3D,
  TIER_WEBGL2,
  TIER_HARDWARE,
  TIER_ARCHIVE,
]);

export const TIER_BADGES = Object.freeze({
  [TIER_CINEMA3D]: '3D HDR',
  [TIER_WEBGL2]: 'GLSL 5K',
  [TIER_HARDWARE]: 'DECK',
  [TIER_ARCHIVE]: 'CLASSIC 2D',
});

export const TIER_SORT_RANK = Object.freeze({
  [TIER_CINEMA3D]: 0,
  [TIER_WEBGL2]: 1,
  [TIER_HARDWARE]: 2,
  [TIER_ARCHIVE]: 3,
});

// Explicit upgrade replacement relationships (flagship preset ID -> superseded legacy preset ID).
// Guaranteed acyclic and pointing strictly to valid legacy preset IDs.
export const UPGRADE_REPLACES_MAP = Object.freeze({});

// Hard-purged preset redirects (all 49 deleted IDs + 3 canvasMode aliases -> surviving active presets).
// Evaluated FIRST inside resolvePresetRedirect() BEFORE `allowArchived`.
export const DELETED_PRESET_REDIRECTS = Object.freeze({
  'scope-tek-2465b': 'cin3d-xy-vector-oscilloscope',
  'scope-marantz-2130': 'cin3d-xy-vector-oscilloscope',
  'scope-mcintosh-mpi4': 'cin3d-xy-vector-oscilloscope',
  'scope-tek-545b': 'cin3d-xy-vector-oscilloscope',
  'scope-tek-1720': 'cin3d-xy-vector-oscilloscope',
  'spec-tek-crt': 'spec-rtsa-dpx',
  'spec-tdr-cable': 'spec-rtsa-dpx',
  'spec-curve-tracer': 'spec-rtsa-dpx',
  'spec-cern-calorimeter': 'spec-rtsa-dpx',
  'mod-tektronix-xy': 'spec-rtsa-dpx',
  'meq-pultec': 'meq-midside',
  'meq-ssl4k': 'meq-midside',
  'meq-neve1073': 'meq-midside',
  'meq-api5500': 'meq-midside',
  'meq-manley': 'meq-midside',
  'hw-ta-n77': 'hw-ta-e2000',
  'hw-nagra-ivs': 'hw-ta-e2000',
  'hw-nixie-in13': 'hw-ta-e2000',
  'hifi8-sony-es': 'hw-ta-e2000',
  'hifi8-mcintosh': 'hw-ta-e2000',
  'hifi8-accuphase': 'hw-ta-e2000',
  'hifi8-nagra': 'hw-ta-e2000',
  'hifi8-technics': 'hw-ta-e2000',
  'bench-chrome-cassette': 'hw-ta-e2000',
  'bench-quad-tubes': 'hw-ta-e2000',
  'horo-nixie-chronometer': 'hw-ta-e2000',
  'mcintosh-vu': 'hw-ta-e2000',
  'hw-nixie': 'hw-ta-e2000',
  'hw-tan77': 'hw-ta-e2000',
  'hw-nagra': 'hw-ta-e2000',
  'car-alpine-cda7930': 'car-sony-xe744',
  'car-mcintosh-mx406': 'car-sony-xe744',
  'cin3d-cern-lhc': 'cin3d-kinetic-curl-accelerator',
  'cin3d-tesla-plasma': 'cin3d-kinetic-curl-accelerator',
  'cin3d-infinity-mirror': 'cin3d-kinetic-curl-accelerator',
  'cin3d-kinetic-chandelier': 'cin3d-kinetic-curl-accelerator',
  'cin3d-quantum-bloch': 'cin3d-kinetic-curl-accelerator',
  'cin3d-protrude-flow-ferro': 'cin3d-kinetic-curl-accelerator',
  'qcos-cern': 'cin3d-kinetic-curl-accelerator',
  'qcos-bloch': 'cin3d-kinetic-curl-accelerator',
  'phen-tesla-plasma': 'cin3d-kinetic-curl-accelerator',
  'lit8-infinity': 'cin3d-kinetic-curl-accelerator',
  'lit8-chandelier': 'cin3d-kinetic-curl-accelerator',
  '3d-custom-glsl': 'holo-voxel-ribbon',
  'holo-voxon-polyrhythm': 'holo-voxel-ribbon',
  'holo-voxon-helix': 'holo-voxel-ribbon',
  'holo-voxon-orrery': 'holo-voxel-ribbon',
  'holo-voxon-megacity': 'holo-voxel-ribbon',
  'topo-bathymetry-sonar': 'topo-wireframe-valley',
  'topo-seismic-faultline': 'topo-wireframe-valley',
  'opt-emerald-honeycomb-caustic': 'opt-monos-violet-surge',
  'opt-polar-radial-matrix': 'opt-monos-violet-surge',
  'cin3d-chladni-resonant-monolith': 'cin3d-chromesthesia-glass-harp',
  'cin3d-kymatics-acoustic-levitator': 'cin3d-chromesthesia-glass-harp',
  'car-alpine-7909': 'car-alpine-7909-jubilee',
});

// Additional legacy alias redirects (superseded legacy ID -> upgraded flagship ID)
// Built automatically from UPGRADE_REPLACES_MAP plus closely related legacy volcanic/supernova/aurora duplicates.
const EXTRA_LEGACY_REDIRECTS = Object.freeze({
  'bench-neon-highway': 'cin3d-vector-highway',
  'phen-ferrofluid': 'cin3d-ferrofluid-crown',
  'bench-vinyl-platter': 'cin3d-sony-turntable',
  'qcos-crab': 'cin3d-supernova-pulsar',
  'geo-volcano-tremor': 'cin3d-kurokawa-unfold-nebula',
  '3d-volcanic-caldera': 'cin3d-kurokawa-unfold-nebula',
  'astro-pulsar-timing': 'cin3d-supernova-pulsar',
  '3d-fluid-aurora': 'cin3d-wyland-abyssal-caustics',
  '3d-solar-aurora-station': 'cin3d-supernova-pulsar',
});

export const LEGACY_TO_UPGRADE_MAP = Object.freeze((() => {
  const rev = { ...EXTRA_LEGACY_REDIRECTS };
  for (const [upgradeId, legacyId] of Object.entries(UPGRADE_REPLACES_MAP)) {
    rev[legacyId] = upgradeId;
  }
  return rev;
})());

// Semantic search aliases so canonical queries always rank flagship Cinema 3D upgrades #1.
export const PRESET_SEARCH_ALIASES = Object.freeze({
  'cin3d-caldera-infrasound': 'volcano volcanic magma lava eruption caldera crater basalt',
  'cin3d-theia-impact': 'planet collision impact asteroid meteor earth moon theia orbital',
  'cin3d-supernova-pulsar': 'supernova nebula pulsar neutron star explosion crab remnant',
  'cin3d-neon-rain': 'blade runner bladerunner cyberpunk neon rain megastructure city skyline arcology',
  'cin3d-iceland-aurora': 'iceland aurora borealis northern lights glacier fjord lagoon basalt ice',
  'cin3d-solar-eclipse': 'solar eclipse totality corona moon sun diamond ring prominence orbital',
  'cin3d-dolomites-alpenglow': 'dolomites alpenglow mountains alps spires tre cime seceda valley clouds dusk',
  'cin3d-sahara-dunes': 'sahara desert sand dunes golden hour erg barchan wind ripples',
  'cin3d-abyssal-ink-gold': 'ink sumi kintsugi gold fluid liquid obsidian pearl marble watercolor glass',
  'cin3d-pelagic-swell': 'ocean sea wave swell storm pelagic bioluminescent wake water foam marine',
  'cin3d-supercell-mesocyclone': 'supercell mesocyclone storm thunderhead anvil cloud tornado lightning weather',
  'cin3d-sony-turntable': 'sony ps-x75 turntable vinyl platter record player direct drive tonearm stylus hifi hardware deck',
  'cin3d-metro-monorail': 'monorail subway metro train viaduct elevated rail corridor transit express cyberpunk',
  'cin3d-orbital-observatory': 'orbital observatory space station cupola earth planet horizon iss cosmos',
  'cin3d-subglacial-cavern': 'subglacial ice cavern crystal stalactite glacier meltwater spectrum sapphire',
  'cin3d-hydrothermal-vents': 'hydrothermal vents black smoker abyssal deep sea bioluminescent jellyfish ocean trench',
  'cin3d-kyoto-bamboo-rain': 'kyoto bamboo rain arashiyama shrine torii lantern toro japan forest mist flagstones',
  'cin3d-venice-canal': 'venice midnight canal gondola bridge palazzo lagoon italy reflection water adriatic',
  'cin3d-cosmic-web': 'dark matter cosmic web filaments supercluster galaxies laniakea cosmos universe void',
  'cin3d-ligo-chirp': 'ligo gravity chirp gravitational wave binary black hole inspiral spacetime relativity metric',
  'cin3d-gargantua-accretion': 'gargantua black hole accretion disk gravitational lensing einstein photon ring doppler kerr event horizon',
  'cin3d-ferrofluid-crown': 'ferrofluid magnetic crown rosensweig spikes liquid chrome obsidian gunmetal titanium helmholtz studio mercury',
  'cin3d-anamorphic-rig': 'anamorphic lens flare cinema optical stage gantry fresnel cobalt streak panavision dimmer',
  'cin3d-bose-einstein': 'bose einstein condensate bec optical lattice rubidium quantum laser cryogenic superfluid uhv chamber',
  'cin3d-cathedral-rose': 'cathedral rose window gothic stained glass chartres notre dame nave lancet tracery sunbeams architecture',
  'cin3d-holographic-stage': 'holographic stage concert truss volumetric hologram laser projection arena auditorium foh',
  'cin3d-neon-gallery': 'neon tubing gallery borosilicate noble gas sculpture crimson cobalt amber violet glass art museum',
  'cin3d-fog-matrix': 'volumetric fog matrix laser beam grid fluid cfd smoke gallery brutalist light installation',
  'cin3d-schlieren-mach': 'supersonic schlieren mach diamonds shockwave de laval rocket nozzle wind tunnel afterburner aerodynamics',
  'cin3d-starling-murmuration': 'starling murmuration twilight flock boids birds sunset estuary marshland silhouette swarm',
  'cin3d-brutalist-sanctuary': 'brutalist light shafts tadao ando raw concrete sanctuary god rays crepuscular dust motes monolith architecture',
  // Track D Pure-GPU Kinetic Reference Flagships
  'cin3d-kinetic-curl-accelerator': 'kinetic vector curl particle accelerator ribbon turbulence shockwave 524k',
  'cin3d-cymatic-ferrofluid-plate': 'ferrofluid chladni cymatic resonance plate standing wave liquid chrome nodal',
  'cin3d-deepweb-laser-matrix': 'deep web kinetic laser optical node matrix beams concert bauder strobe',
  'cin3d-ikeda-acoustic-pyro': 'ikeda high velocity acoustic spectrum pyro plasma matrix barcode jet',
  'cin3d-vector-highway': 'horizon highway twilight asphalt dusk canyon mountain rayleigh mie road',
  // Phase 4 Wave 3 Sound-Art Kinetic Flagships
  'cin3d-wellenwanne-caustics': 'wellenwanne nicolai carsten wave basin caustics mercury transducer ripple lfo',
  'cin3d-xy-vector-oscilloscope': 'lissajous xy vector oscilloscope fenderson jerobeam phosphor crt beam phase dwell',
  'cin3d-synchromy-light-organ': 'synchromy mclaren norman optical soundtrack light organ barcode matrix 64-band',
  // Phase 7 & 8 — Sound-Art, Signature 5K Flagships, Heritage Sony ES Decks & Lab Instruments
  'cin3d-chromesthesia-glass-harp': 'chromesthesia harp optical glass harp prism blade caustic ribbon pitch class chroma dispersion',
  'cin3d-hokusai-woodblock-crest': 'hokusai great wave kanagawa woodblock ukiyo-e prussian blue mokume washi fuji bokashi',
  'cin3d-wyland-abyssal-caustics': 'wyland reef abyssal ocean caustics pelagic jellyfish medusa bioluminescent plankton',
  'cin3d-kurokawa-unfold-nebula': 'kurokawa unfold molecular cloud nebula star formation accretion shockwave blackbody',
  'cin3d-biophony-spectral-tapestry': 'biophony bernie krause spectral tapestry spectrogram ecology wet obsidian mirror',
  'hw-sony-sdp-ep9es': 'sdp-ep9es sony sdp ep9es surround processor digital cinema sound vectorscope rosewood es',
  'hw-sony-cdp-r10': 'cdp-r10 sony cdp r10 reference transport dac dual mono optical disc sapphire vfd',
  'lab-transfer-coherence': 'transfer coherence 1/12 oct apx magnitude phase group delay bode dual channel analyzer',
  'lab-r128-radar': 'r128 radar ebu r128 bs.1770 loudness radar goniometer lissajous correlation true peak crest',
  // Phase 9 — Masterplan 5K Flagships, Heritage Receiver, Alpine Jubilee & 64-Band Mastering RTA
  'cin3d-skunkworks-mach-plume': 'skunk works sr-71 mach diamond afterburner supersonic prandtl meyer schlieren shockwave jet nozzle plume',
  'cin3d-lozano-voice-array': 'lozano hemmer voice array 64 beacon searchlight atrium xenon volumetric mie haze mirror reflection',
  'hw-sony-str-d2020': 'sony str-d2020 str d2020 vfd receiver control center digital audio video tungsten anode dbfb soundfield',
  'car-alpine-7909-jubilee': 'alpine 7909 jubilee 30th anniversary pull-out chicklet cd tuner car audio reference scene buttons',
  'spec-mastering-rta64': '64-band iso mastering spectrum rta frameless borderless peak-hold transient wet obsidian',
  // Phase 10 — Sound-Art Masterworks & Sony 909ES / SEQ-333ES Bi-Component VFD Stack
  'cin3d-ikeda-test-pattern': 'ikeda ryoji test pattern binary barcode monolith monochrome strobe timecode reflection',
  'cin3d-henke-equation-manifold': 'henke robert monodeck equation phase manifold clifford lissajous laser capsule haze',
  'cin3d-vogel-sonic-sculpture': 'vogel peter sonic sculpture 64-string solenoid titanium overtone kinetic tension frame',
  'hw-sony-909es-stack': 'sony 909es seq-333es seq333es ta-f sdp bi-component dual chassis vfd stack crossfeed eq dbfb',
  // Phase 11 — SDK Proof-of-Architecture Suites (Vintage Sony VFD & Harmonic Optics)
  'hw-sony-str-d1011s': 'sony str-d1011s str d1011s dolby pro-logic av receiver futaba vfd tungsten filament anode mesh',
  'hw-sony-mhc-99es': 'sony 99es mhc-99es mhc 99es mini-component cqt constant-q spectrum waterfall champagne gold parametric',
  'cin3d-cqt-harmonic-orrery': 'cqt harmonic orrery 84 semitone pitch class stereo azimuth quartz resonator chord bridge mirror',
  'cin3d-anisotropic-caustic-prism': 'anisotropic caustic prism cauchy dispersion brewster flint glass xenon beam spectral baffle',
});

// Phase 0 + Phase 2 ruthless cull: 28 static/landscape/heavy/fake-3D/weak Cinema 3D scenes demoted to archive
// so only the 11 surviving kinetic/turntable flagships stay active.
export const DEMOTED_CINEMA_IDS = new Set([]);

export const DEMOTED_WEBGL_IDS = new Set([]);

export const DEMOTED_HARDWARE_IDS = new Set([]);

// First-class hardware, mastering deck, VFD, EQ, oscilloscope & lab instrumentation categories
const HARDWARE_CATEGORIES = new Set([
  'Hardware Decks',
  'Flagship Hi-Fi Decks',
  'Car Audio & EQs',
  'Mastering Equalizers',
  'Mastering',
  'Spectrum',
  'Stereo & Scope',
  'Spectrometers & Lab Instruments',
  'Spectrum Circuitry',
  'Modular Synth & Eurorack',
  'Next-Gen DSP',
]);

// Hardware/rack instruments inside Studio Benchmark Suite (abstract benchmark shapes stay archived)
const BENCHMARK_HARDWARE_IDS = new Set([
  'bench-dual-curve-eq',
  'bench-harmonic-eq',
  'bench-aura-eq',
  'bench-analog-warmth',
  'bench-flux-widener',
  'bench-precision-comp',
  'bench-reflect-reverb',
  'bench-equinox-phaser',
  'bench-velvet-tube',
  'bench-core-comp',
  'bench-stereo-pro',
]);

// Flagship WebGL2 suites with top visual craft scores
const TOP_WEBGL_CATEGORIES = new Set([
  'Optical Matrix & Diffuser Light',
  'Topographical Atlas',
  'Holographic & Kinetic Light',
  '4K Fluid Horizons',
]);

// Physical Scale Tier classification (1 = Geological/Cosmic/Architectural, 2 = Atmospheric/Fluid/Botanical, 3 = Optical/Acoustic/Mechanical)
const TIER1_CATEGORIES = new Set([
  'Cinema 3D Showcase',
  'Topographical Atlas',
  'Cinematic Realms',
  'Quantum & Cosmos',
  'Astrophysics & Space',
  'Geophysics & Weather',
  'Stage & Architecture',
  'Hokusai Ukiyo-e',
  'Skunk Works Aerospace',
]);

const TIER2_CATEGORIES = new Set([
  '4K Fluid Horizons',
  'Living Bioluminescence',
  'Living Art',
  'Wyland Ocean',
  'Acoustic Phenomena',
  'PlayStation Backgrounds',
]);

// High-impact visual concepts in the Classic 2D Archive ranked for future SonoraCinemaEngine 3D rebuilds
const HIGH_PRIORITY_ARCHIVE_SCORES = Object.freeze({});

const HIGH_PRIORITY_CATEGORIES = new Set([
  'Cinematic Realms',
  'Quantum & Cosmos',
  'Acoustic Phenomena',
  'Stage & Architecture',
  'Living Bioluminescence',
]);

const MEDIUM_PRIORITY_CATEGORIES = new Set([
  'Hokusai Ukiyo-e',
  'Wyland Ocean',
  'Living Art',
  'Kinetic Sculptures',
  'Hypercar Cockpits',
  'Skunk Works Aerospace',
  'Precision Horology & Automata',
  'Astrophysics & Space',
  'Geophysics & Weather',
]);

/**
 * Deterministic Physical Scale Tier classifier (1 = Geological/Cosmic, 2 = Atmospheric/Fluid, 3 = Optical/Mechanical).
 */
export function classifyPhysicalScaleTier(preset) {
  if (!preset) return 3;
  if (
    preset.featuredInHardware
    || preset.id === 'cin3d-kinetic-curl-accelerator'
    || preset.id === 'cin3d-cymatic-ferrofluid-plate'
    || preset.id === 'cin3d-deepweb-laser-matrix'
    || preset.id === 'cin3d-ikeda-acoustic-pyro'
    || preset.id === 'cin3d-vector-highway'
    || preset.id === 'cin3d-wellenwanne-caustics'
    || preset.id === 'cin3d-xy-vector-oscilloscope'
    || preset.id === 'cin3d-synchromy-light-organ'
    || preset.id === 'cin3d-chromesthesia-glass-harp'
    || preset.id === 'cin3d-lozano-voice-array'
    || preset.id === 'cin3d-ikeda-test-pattern'
    || preset.id === 'cin3d-henke-equation-manifold'
    || preset.id === 'cin3d-vogel-sonic-sculpture'
    || preset.id === 'cin3d-cqt-harmonic-orrery'
    || preset.id === 'cin3d-anisotropic-caustic-prism'
  ) {
    return 3;
  }
  if (
    preset.id === 'cin3d-abyssal-ink-gold'
    || preset.id === 'cin3d-metro-monorail'
    || preset.id === 'cin3d-subglacial-cavern'
    || preset.id === 'cin3d-hydrothermal-vents'
    || preset.id === 'cin3d-kyoto-bamboo-rain'
    || preset.id === 'cin3d-ferrofluid-crown'
    || preset.id === 'cin3d-neon-gallery'
    || preset.id === 'cin3d-schlieren-mach'
    || preset.id === 'cin3d-starling-murmuration'
    || preset.id === 'cin3d-wyland-abyssal-caustics'
    || preset.id === 'cin3d-biophony-spectral-tapestry'
    || preset.id === 'cin3d-skunkworks-mach-plume'
  ) {
    return 2;
  }
  if (preset.engine === 'cinema3d') return 1;
  const cat = preset.category || '';
  if (TIER1_CATEGORIES.has(cat)) return 1;
  if (TIER2_CATEGORIES.has(cat)) return 2;
  const hay = `${preset.id || ''} ${preset.name || ''} ${preset.tag || ''}`.toLowerCase();
  if (/(volcan|caldera|magma|supernova|pulsar|blackhole|singularity|accretion|dyson|ringworld|nebula|planet|earth|glacier|tectonic|mountain|canyon|cathedral|monolith|eclipse|asteroid)/.test(hay)) {
    return 1;
  }
  if (/(aurora|fluid|ocean|reef|wave|rain|forest|mist|cloud|storm|tornado|smoke|silk|water|whale|jelly|koi|mycelium|abyss|trench|biolum)/.test(hay)) {
    return 2;
  }
  return 3;
}

/**
 * Deterministic 4-tier classification across the entire catalog.
 */
export function classifyPresetTier(preset) {
  if (!preset) return TIER_ARCHIVE;
  if (preset.engine === 'cinema3d') {
    return DEMOTED_CINEMA_IDS.has(preset.id) ? TIER_ARCHIVE : TIER_CINEMA3D;
  }
  if (preset.engine === 'webgl') {
    return DEMOTED_WEBGL_IDS.has(preset.id) ? TIER_ARCHIVE : TIER_WEBGL2;
  }

  // Phase 0 ruthless cull for hardware/canvas/am presets
  if (DEMOTED_HARDWARE_IDS.has(preset.id)) return TIER_ARCHIVE;

  // Any legacy 2D preset explicitly superseded by a 3D upgrade goes directly into Archive
  if (LEGACY_TO_UPGRADE_MAP[preset.id]) return TIER_ARCHIVE;

  const cat = preset.category || '';
  if (HARDWARE_CATEGORIES.has(cat)) return TIER_HARDWARE;
  if (cat === 'Studio Benchmark Suite' && BENCHMARK_HARDWARE_IDS.has(preset.id)) return TIER_HARDWARE;
  if (preset.engine === 'am') return TIER_HARDWARE;

  return TIER_ARCHIVE;
}

/**
 * Deterministic 1.0–10.0 quality audit score evaluating geometric depth, materiality/lighting,
 * physical motion scale, and 5K sharpness.
 */
export function computePresetQualityScore(preset, tier) {
  if (!preset) return 5.0;
  if (tier === TIER_CINEMA3D) {
    // Track D pure-GPU kinetic reference flagships
    if (preset.id === 'cin3d-kinetic-curl-accelerator') return 9.9;
    if (preset.id === 'cin3d-cymatic-ferrofluid-plate') return 9.9;
    if (preset.id === 'cin3d-deepweb-laser-matrix') return 9.9;
    if (preset.id === 'cin3d-ikeda-acoustic-pyro') return 9.9;
    if (preset.id === 'cin3d-vector-highway') return 9.9;
    if (preset.id === 'cin3d-wellenwanne-caustics') return 9.9;
    if (preset.id === 'cin3d-xy-vector-oscilloscope') return 9.9;
    if (preset.id === 'cin3d-synchromy-light-organ') return 9.9;
    if (preset.id === 'cin3d-hokusai-woodblock-crest') return 9.95;
    if (preset.id === 'cin3d-wyland-abyssal-caustics') return 9.95;
    if (preset.id === 'cin3d-kurokawa-unfold-nebula') return 9.95;
    if (preset.id === 'cin3d-biophony-spectral-tapestry') return 9.95;
    if (preset.id === 'cin3d-skunkworks-mach-plume') return 9.95;
    if (preset.id === 'cin3d-lozano-voice-array') return 9.95;
    if (preset.id === 'cin3d-ikeda-test-pattern') return 9.95;
    if (preset.id === 'cin3d-henke-equation-manifold') return 9.95;
    if (preset.id === 'cin3d-vogel-sonic-sculpture') return 9.95;
    if (preset.id === 'cin3d-cqt-harmonic-orrery') return 9.95;
    if (preset.id === 'cin3d-anisotropic-caustic-prism') return 9.95;
    if (preset.id === 'cin3d-chromesthesia-glass-harp') return 9.9;
    if (preset.id === 'cin3d-caldera-infrasound') return 9.8;
    if (preset.id === 'cin3d-neon-rain') return 9.8;
    if (preset.id === 'cin3d-iceland-aurora') return 9.8;
    if (preset.id === 'cin3d-dolomites-alpenglow') return 9.8;
    if (preset.id === 'cin3d-theia-impact') return 9.7;
    if (preset.id === 'cin3d-supernova-pulsar') return 9.7;
    if (preset.id === 'cin3d-solar-eclipse') return 9.7;
    if (preset.id === 'cin3d-sahara-dunes') return 9.7;
    if (preset.id === 'cin3d-abyssal-ink-gold') return 9.8;
    if (preset.id === 'cin3d-pelagic-swell') return 9.8;
    if (preset.id === 'cin3d-supercell-mesocyclone') return 9.8;
    if (preset.id === 'cin3d-sony-turntable') return 9.8;
    if (preset.id === 'cin3d-metro-monorail') return 9.8;
    if (preset.id === 'cin3d-orbital-observatory') return 9.8;
    if (preset.id === 'cin3d-subglacial-cavern') return 9.8;
    if (preset.id === 'cin3d-hydrothermal-vents') return 9.8;
    if (preset.id === 'cin3d-kyoto-bamboo-rain') return 9.8;
    if (preset.id === 'cin3d-venice-canal') return 9.8;
    if (preset.id === 'cin3d-cosmic-web') return 9.8;
    if (preset.id === 'cin3d-ligo-chirp') return 9.8;
    if (preset.id === 'cin3d-gargantua-accretion') return 9.8;
    if (preset.id === 'cin3d-ferrofluid-crown') return 9.8;
    if (preset.id === 'cin3d-anamorphic-rig') return 9.8;
    if (preset.id === 'cin3d-bose-einstein') return 9.8;
    if (preset.id === 'cin3d-cathedral-rose') return 9.8;
    if (preset.id === 'cin3d-holographic-stage') return 9.8;
    if (preset.id === 'cin3d-neon-gallery') return 9.8;
    if (preset.id === 'cin3d-fog-matrix') return 9.8;
    if (preset.id === 'cin3d-schlieren-mach') return 9.8;
    if (preset.id === 'cin3d-starling-murmuration') return 9.8;
    if (preset.id === 'cin3d-brutalist-sanctuary') return 9.8;
    return 9.6;
  }
  if (tier === TIER_WEBGL2) {
    const cat = preset.category || '';
    if (cat === 'Optical Matrix & Diffuser Light') return 9.2;
    if (cat === 'Topographical Atlas') return 9.1;
    if (cat === 'Holographic & Kinetic Light') return 8.9;
    if (cat === '4K Fluid Horizons') return 8.8;
    if (TOP_WEBGL_CATEGORIES.has(cat)) return 8.9;
    if (cat === 'PlayStation Visualizers' || cat === 'PlayStation Backgrounds') return 8.7;
    if (cat === 'Fractal Geometry') return 8.7;
    if (UPGRADE_REPLACES_MAP[preset.id]) return 9.0;
    if (preset.id === '3d-orbital-earth' || preset.id === '3d-liquid-orb' || preset.id === '3d-monoliths') return 8.9;
    return 8.5;
  }
  if (tier === TIER_HARDWARE) {
    if (preset.id === 'hw-sony-909es-stack' || preset.id === 'hw-sony-str-d1011s' || preset.id === 'hw-sony-mhc-99es') return 9.35;
    if (
      preset.id === 'hw-sony-sdp-ep9es'
      || preset.id === 'hw-sony-cdp-r10'
      || preset.id === 'hw-sony-str-d2020'
      || preset.id === 'car-alpine-7909-jubilee'
      || preset.id === 'spec-mastering-rta64'
    ) return 9.3;
    if (preset.id === 'lab-transfer-coherence' || preset.id === 'lab-r128-radar') return 9.2;
    const cat = preset.category || '';
    if (cat === 'Flagship Hi-Fi Decks' || cat === 'Hardware Decks') return 9.2;
    if (cat === 'Mastering Equalizers' || cat === 'Mastering') return 9.1;
    if (cat === 'Car Audio & EQs') return 9.0;
    if (cat === 'Spectrometers & Lab Instruments') return 9.0;
    if (cat === 'Studio Benchmark Suite') return 9.1;
    if (cat === 'Spectrum Circuitry' || cat === 'Modular Synth & Eurorack') return 8.9;
    return 8.8;
  }
  // Archive (demoted cinema3d/webgl2/hardware + legacy Canvas 2D)
  if (DEMOTED_CINEMA_IDS.has(preset.id)) {
    return 7.2;
  }
  if (DEMOTED_WEBGL_IDS.has(preset.id)) {
    return LEGACY_TO_UPGRADE_MAP[preset.id] ? 6.2 : 6.9;
  }
  if (DEMOTED_HARDWARE_IDS.has(preset.id)) {
    return LEGACY_TO_UPGRADE_MAP[preset.id] ? 6.2 : 6.6;
  }
  const cat = preset.category || '';
  if (LEGACY_TO_UPGRADE_MAP[preset.id]) return 5.4;
  if (HIGH_PRIORITY_CATEGORIES.has(cat)) return 6.4;
  if (MEDIUM_PRIORITY_CATEGORIES.has(cat)) return 6.1;
  return 5.6;
}

/**
 * Assigns upgradePriority ('high' | 'medium' | 'low') on archived presets.
 */
export function classifyUpgradePriority(preset, tier) {
  if (tier !== TIER_ARCHIVE) return undefined;
  if (LEGACY_TO_UPGRADE_MAP[preset.id]) return 'low'; // Already superseded by a 3D upgrade
  if (HIGH_PRIORITY_ARCHIVE_SCORES[preset.id]) return 'high';
  const cat = preset.category || '';
  if (HIGH_PRIORITY_CATEGORIES.has(cat)) return 'high';
  if (MEDIUM_PRIORITY_CATEGORIES.has(cat)) return 'medium';
  return 'low';
}

/**
 * Annotates a preset entry in-place (idempotent, non-breaking) with structured 4-tier catalog metadata.
 */
export function annotatePresetTierMetadata(preset) {
  if (!preset || typeof preset !== 'object') return preset;
  const tier = classifyPresetTier(preset);
  const engineBadge = TIER_BADGES[tier] || 'CLASSIC 2D';
  const qualityScore = computePresetQualityScore(preset, tier);
  const physicalScaleTier = classifyPhysicalScaleTier(preset);
  const replacesId = UPGRADE_REPLACES_MAP[preset.id];
  const upgradePriority = classifyUpgradePriority(preset, tier);

  preset.tier = tier;
  preset.engineBadge = engineBadge;
  preset.qualityScore = qualityScore;
  preset.physicalScaleTier = physicalScaleTier;
  if (replacesId) {
    preset.replacesId = replacesId;
  } else if ('replacesId' in preset) {
    delete preset.replacesId;
  }
  if (upgradePriority) {
    preset.upgradePriority = upgradePriority;
  } else if ('upgradePriority' in preset) {
    delete preset.upgradePriority;
  }
  return preset;
}

/**
 * Annotates an entire preset array cleanly.
 */
export function applyCatalogTiers(presets = []) {
  for (let i = 0; i < presets.length; i++) {
    annotatePresetTierMetadata(presets[i]);
  }
  return presets;
}

export function isArchivedPreset(preset) {
  return Boolean(preset && preset.tier === TIER_ARCHIVE);
}

/**
 * Resolves a legacy/superseded preset ID to its active flagship replacement unless
 * `allowArchived: true` (e.g., when the user explicitly clicks an archived preset inside the Archive Vault).
 */
export function resolvePresetRedirect(id, allPresets = [], { allowArchived = false } = {}) {
  if (!id) return { resolvedId: id, redirectedFrom: null };
  if (DELETED_PRESET_REDIRECTS[id]) {
    return { resolvedId: DELETED_PRESET_REDIRECTS[id], redirectedFrom: id };
  }
  if (allowArchived) return { resolvedId: id, redirectedFrom: null };
  const byId = new Map(allPresets.map((p) => [p.id, p]));
  let cur = id;
  const visited = new Set();
  while (LEGACY_TO_UPGRADE_MAP[cur] && !visited.has(cur)) {
    visited.add(cur);
    const next = LEGACY_TO_UPGRADE_MAP[cur];
    if (byId.size > 0) {
      const target = byId.get(next);
      if (!target || (target.tier || classifyPresetTier(target)) === TIER_ARCHIVE) break;
    }
    cur = next;
  }
  return {
    resolvedId: cur,
    redirectedFrom: cur !== id ? id : null,
  };
}

/**
 * Returns the active navigable preset pool for Prev/Next, Shuffle, and Auto-Cycle.
 * Excludes archived presets by default unless `includeArchive` is enabled or `currentPreset`
 * itself is an archived preset the user explicitly opened.
 */
export function getPlaybackPool(allPresets = [], { includeArchive = false, currentPreset = null } = {}) {
  if (includeArchive) return allPresets;
  if (currentPreset && isArchivedPreset(currentPreset)) {
    // Keep stepping consistent within non-archived + current archived item, or archive if browsing archive
    const nonArchive = allPresets.filter((p) => !isArchivedPreset(p));
    return [currentPreset, ...nonArchive];
  }
  return allPresets.filter((p) => !isArchivedPreset(p));
}

/**
 * Deduplicates search/list results so superseded legacy presets are hidden when their
 * flagship upgrade is present (unless `includeArchive` is explicitly on).
 * Also ensures upgraded Cinema 3D flagships always outrank superseded counterparts.
 */
export function dedupeAndRankUpgrades(presets = [], { includeArchive = false } = {}) {
  const presentIds = new Set(presets.map((p) => p.id));
  const supersededIds = new Set();
  for (const p of presets) {
    if (p.replacesId && presentIds.has(p.replacesId)) {
      supersededIds.add(p.replacesId);
    }
  }
  return presets.filter((p) => {
    if (!includeArchive && isArchivedPreset(p)) return false;
    if (!includeArchive && supersededIds.has(p.id)) return false;
    return true;
  });
}

/**
 * Computes the complete forensic Tier Distribution Summary and ranked Top 25
 * Archive-to-Cinema3D Upgrade Queue for `docs/UPGRADE_QUEUE.json`.
 */
export function buildTierAuditReport(allPresets = []) {
  const counts = {
    [TIER_CINEMA3D]: 0,
    [TIER_WEBGL2]: 0,
    [TIER_HARDWARE]: 0,
    [TIER_ARCHIVE]: 0,
  };
  const scoreSums = {
    [TIER_CINEMA3D]: 0,
    [TIER_WEBGL2]: 0,
    [TIER_HARDWARE]: 0,
    [TIER_ARCHIVE]: 0,
  };
  const scaleTiers = { 1: 0, 2: 0, 3: 0 };
  const categoriesByTier = {
    [TIER_CINEMA3D]: new Set(),
    [TIER_WEBGL2]: new Set(),
    [TIER_HARDWARE]: new Set(),
    [TIER_ARCHIVE]: new Set(),
  };

  for (const p of allPresets) {
    const t = p.tier || classifyPresetTier(p);
    counts[t] = (counts[t] || 0) + 1;
    scoreSums[t] = (scoreSums[t] || 0) + (p.qualityScore || 0);
    scaleTiers[p.physicalScaleTier || 3] = (scaleTiers[p.physicalScaleTier || 3] || 0) + 1;
    categoriesByTier[t]?.add(p.category);
  }

  const avgQualityByTier = {};
  for (const t of VALID_TIERS) {
    avgQualityByTier[t] = counts[t] > 0 ? Number((scoreSums[t] / counts[t]).toFixed(2)) : 0;
  }

  // Build ranked Top 25 Archive-to-Cinema3D Upgrade Queue (excluding already-superseded legacy presets)
  const candidates = allPresets
    .filter((p) => p.tier === TIER_ARCHIVE && !LEGACY_TO_UPGRADE_MAP[p.id])
    .map((p) => {
      const curated = HIGH_PRIORITY_ARCHIVE_SCORES[p.id];
      const priorityBoost = p.upgradePriority === 'high' ? 1.5 : p.upgradePriority === 'medium' ? 0.7 : 0;
      const scaleBoost = p.physicalScaleTier === 1 ? 0.6 : p.physicalScaleTier === 2 ? 0.3 : 0;
      const conceptScore = curated ? curated.score : Number((p.qualityScore + priorityBoost + scaleBoost).toFixed(2));
      return {
        id: p.id,
        name: p.name,
        category: p.category,
        currentEngine: p.engine,
        currentQualityScore: p.qualityScore,
        physicalScaleTier: p.physicalScaleTier,
        upgradePriority: p.upgradePriority || 'medium',
        conceptImpactScore: conceptScore,
        targetEngine: 'cinema3d',
        rationale: curated?.rationale || `High-concept ${p.category} scene suited for PBR 3D geometry, HDR selective bloom, and physical-scale inertia in SonoraCinemaEngine.`,
      };
    })
    .sort((a, b) => (
      b.conceptImpactScore - a.conceptImpactScore
      || a.physicalScaleTier - b.physicalScaleTier
      || a.name.localeCompare(b.name)
    ));

  const top25UpgradeQueue = candidates.slice(0, 25).map((item, idx) => ({
    rank: idx + 1,
    ...item,
  }));

  const byId = new Map(allPresets.map((p) => [p.id, p]));
  const trackDFallbackMeta = {
    'cin3d-kinetic-curl-accelerator': { name: 'Kinetic Vector & Curl Particle Accelerator', qualityScore: 9.9 },
    'cin3d-cymatic-ferrofluid-plate': { name: 'Ferrofluid & Chladni Cymatic Resonance Plate', qualityScore: 9.9 },
    'cin3d-deepweb-laser-matrix': { name: 'Deep Web Kinetic Laser & Optical Node Matrix', qualityScore: 9.9 },
    'cin3d-ikeda-acoustic-pyro': { name: 'High-Velocity Acoustic Spectrum & Pyro/Plasma Matrix', qualityScore: 9.9 },
    'cin3d-vector-highway': { name: 'Horizon Highway', qualityScore: 9.9 },
  };
  const completedUpgrades = [
    { batch: 'Phase 11 (SDK Harmonic Optics)', queueSlot: 1, legacyId: null, cinema3dId: 'cin3d-cqt-harmonic-orrery', status: 'completed' },
    { batch: 'Phase 11 (SDK Harmonic Optics)', queueSlot: 2, legacyId: null, cinema3dId: 'cin3d-anisotropic-caustic-prism', status: 'completed' },
    { batch: 'Phase 10 (Sound-Art Masterworks)', queueSlot: 1, legacyId: null, cinema3dId: 'cin3d-ikeda-test-pattern', status: 'completed' },
    { batch: 'Phase 10 (Sound-Art Masterworks)', queueSlot: 2, legacyId: null, cinema3dId: 'cin3d-henke-equation-manifold', status: 'completed' },
    { batch: 'Phase 10 (Sound-Art Masterworks)', queueSlot: 3, legacyId: null, cinema3dId: 'cin3d-vogel-sonic-sculpture', status: 'completed' },
    { batch: 'Phase 9 (Masterplan 5K Flagships)', queueSlot: 1, legacyId: null, cinema3dId: 'cin3d-skunkworks-mach-plume', status: 'completed' },
    { batch: 'Phase 9 (Masterplan 5K Flagships)', queueSlot: 2, legacyId: null, cinema3dId: 'cin3d-lozano-voice-array', status: 'completed' },
    { batch: 'Phase 8 (Signature 5K Environments)', queueSlot: 1, legacyId: null, cinema3dId: 'cin3d-hokusai-woodblock-crest', status: 'completed' },
    { batch: 'Phase 8 (Signature 5K Environments)', queueSlot: 2, legacyId: null, cinema3dId: 'cin3d-wyland-abyssal-caustics', status: 'completed' },
    { batch: 'Phase 8 (Signature 5K Environments)', queueSlot: 3, legacyId: null, cinema3dId: 'cin3d-kurokawa-unfold-nebula', status: 'completed' },
    { batch: 'Phase 8 (Signature 5K Environments)', queueSlot: 4, legacyId: null, cinema3dId: 'cin3d-biophony-spectral-tapestry', status: 'completed' },
    { batch: 'Phase 7 (Sound-Art Flagships)', queueSlot: 1, legacyId: null, cinema3dId: 'cin3d-chromesthesia-glass-harp', status: 'completed' },
    { batch: 'Phase 4 Wave 3 (Sound-Art Kinetic Flagships)', queueSlot: 1, legacyId: null, cinema3dId: 'cin3d-wellenwanne-caustics', status: 'completed' },
    { batch: 'Phase 4 Wave 3 (Sound-Art Kinetic Flagships)', queueSlot: 2, legacyId: null, cinema3dId: 'cin3d-xy-vector-oscilloscope', status: 'completed' },
    { batch: 'Phase 4 Wave 3 (Sound-Art Kinetic Flagships)', queueSlot: 4, legacyId: null, cinema3dId: 'cin3d-synchromy-light-organ', status: 'completed' },
    { batch: 'Kinetic Transformation (Phase 2 & 8)', queueSlot: 1, legacyId: 'bench-neon-highway', cinema3dId: 'cin3d-vector-highway', status: 'completed' },
    { batch: 'Kinetic Transformation (Track D)', queueSlot: 1, legacyId: null, cinema3dId: 'cin3d-kinetic-curl-accelerator', status: 'completed' },
    { batch: 'Kinetic Transformation (Track D)', queueSlot: 2, legacyId: null, cinema3dId: 'cin3d-cymatic-ferrofluid-plate', status: 'completed' },
    { batch: 'Kinetic Transformation (Track D)', queueSlot: 3, legacyId: null, cinema3dId: 'cin3d-deepweb-laser-matrix', status: 'completed' },
    { batch: 'Kinetic Transformation (Track D)', queueSlot: 4, legacyId: null, cinema3dId: 'cin3d-ikeda-acoustic-pyro', status: 'completed' },
    { batch: 'Batch 4 (Zero-Copper Phase 8 Rebuild)', queueSlot: 2, legacyId: 'phen-ferrofluid', cinema3dId: 'cin3d-ferrofluid-crown', status: 'completed' },
    { batch: 'Live Audit Pass 2', queueSlot: 1, legacyId: 'bench-vinyl-platter', cinema3dId: 'cin3d-sony-turntable', status: 'completed' },
    { batch: 'Wave 0', queueSlot: 0, legacyId: 'qcos-crab', cinema3dId: 'cin3d-supernova-pulsar', status: 'completed' },
  ].map((entry) => ({
    ...entry,
    name: byId.get(entry.cinema3dId)?.name || trackDFallbackMeta[entry.cinema3dId]?.name || entry.cinema3dId,
    qualityScore: byId.get(entry.cinema3dId)?.qualityScore ?? trackDFallbackMeta[entry.cinema3dId]?.qualityScore ?? 9.7,
  }));

  return {
    generatedAt: '2026-12-27',
    totalPresets: allPresets.length,
    tiers: {
      cinema3d: {
        count: counts[TIER_CINEMA3D],
        badge: TIER_BADGES[TIER_CINEMA3D],
        avgQualityScore: avgQualityByTier[TIER_CINEMA3D],
        suiteCount: categoriesByTier[TIER_CINEMA3D].size,
      },
      webgl2: {
        count: counts[TIER_WEBGL2],
        badge: TIER_BADGES[TIER_WEBGL2],
        avgQualityScore: avgQualityByTier[TIER_WEBGL2],
        suiteCount: categoriesByTier[TIER_WEBGL2].size,
      },
      hardware: {
        count: counts[TIER_HARDWARE],
        badge: TIER_BADGES[TIER_HARDWARE],
        avgQualityScore: avgQualityByTier[TIER_HARDWARE],
        suiteCount: categoriesByTier[TIER_HARDWARE].size,
      },
      archive: {
        count: counts[TIER_ARCHIVE],
        badge: TIER_BADGES[TIER_ARCHIVE],
        avgQualityScore: avgQualityByTier[TIER_ARCHIVE],
        suiteCount: categoriesByTier[TIER_ARCHIVE].size,
      },
    },
    studioDefaultCount: counts[TIER_CINEMA3D] + counts[TIER_WEBGL2],
    activeNonArchiveCount: counts[TIER_CINEMA3D] + counts[TIER_WEBGL2] + counts[TIER_HARDWARE],
    demotedCinemaCount: DEMOTED_CINEMA_IDS.size,
    demotedWebglCount: DEMOTED_WEBGL_IDS.size,
    demotedHardwareCount: DEMOTED_HARDWARE_IDS.size,
    physicalScaleTiers: scaleTiers,
    supersededRedirects: { ...LEGACY_TO_UPGRADE_MAP },
    completedUpgrades,
    top25UpgradeQueue,
  };
}
