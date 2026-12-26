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

export const TIER_LABELS = Object.freeze({
  [TIER_CINEMA3D]: 'Cinema 3D Flagships',
  [TIER_WEBGL2]: 'Precision 5K Shaders',
  [TIER_HARDWARE]: 'Reference Hardware Decks',
  [TIER_ARCHIVE]: 'Classic 2D Archive',
});

export const TIER_SORT_RANK = Object.freeze({
  [TIER_CINEMA3D]: 0,
  [TIER_WEBGL2]: 1,
  [TIER_HARDWARE]: 2,
  [TIER_ARCHIVE]: 3,
});

// Explicit upgrade replacement relationships (flagship preset ID -> superseded legacy preset ID).
// Guaranteed acyclic and pointing strictly to valid legacy preset IDs.
export const UPGRADE_REPLACES_MAP = Object.freeze({
  'cin3d-caldera-infrasound': 'cine-caldera',
  'cin3d-theia-impact': 'astro-magnetosphere',
  'cin3d-supernova-pulsar': 'qcos-crab',
  'cin3d-neon-rain': 'cine-bladerunner',
  'cin3d-iceland-aurora': 'cine-aurora',
  'cin3d-solar-eclipse': 'cine-eclipse',
  'cin3d-dolomites-alpenglow': 'cine-dolomites',
  'cin3d-sahara-dunes': 'cine-sahara',
  'cin3d-abyssal-ink-gold': 'art-kintsugi',
  'cin3d-pelagic-swell': 'viz-ocean-mist',
  'cin3d-supercell-mesocyclone': 'geo-lightning-strike',
  'cin3d-sony-turntable': 'bench-vinyl-platter',
  'cin3d-metro-monorail': '3d-cyberpunk-monorail',
  'cin3d-orbital-observatory': '3d-spacestation',
  'cin3d-subglacial-cavern': '3d-crystal-cavern',
  'cin3d-hydrothermal-vents': '3d-bioluminescent-abyss',
  'cin3d-kyoto-bamboo-rain': 'cine-kyoto',
  'cin3d-venice-canal': 'cine-venice',
  'cin3d-cosmic-web': 'qcos-cosmicweb',
  'cin3d-ligo-chirp': 'qcos-ligo',
  'cin3d-cern-lhc': 'qcos-cern',
  'cin3d-gargantua-accretion': 'phen-blackhole-lensing',
  'cin3d-ferrofluid-crown': 'phen-ferrofluid',
  'cin3d-tesla-plasma': 'phen-tesla-plasma',
  'cin3d-anamorphic-rig': 'lit8-anamorphic',
  'cin3d-bose-einstein': 'qcos-bec',
  'cin3d-cathedral-rose': 'lit8-rosewindow',
  'cin3d-holographic-stage': 'lit8-holostage',
  'cin3d-infinity-mirror': 'lit8-infinity',
  'cin3d-kinetic-chandelier': 'lit8-chandelier',
  'cin3d-neon-gallery': 'lit8-neontubes',
  'cin3d-quantum-bloch': 'qcos-bloch',
  'cin3d-fog-matrix': 'lit8-fogmatrix',
  'cin3d-schlieren-mach': 'phen-schlieren-shock',
  'cin3d-starling-murmuration': 'phen-murmuration',
  'cin3d-brutalist-sanctuary': 'lit8-brutalist',
  'cin3d-vector-highway': 'bench-neon-highway',
  '3d-blackhole-gargantua': 'qcos-gargantua',
  '3d-dyson-megastructure': 'qcos-dyson',
  '3d-plasma-tokamak': 'qcos-tokamak',
  '3d-pulsar-magnetosphere': 'qcos-pulsar',
  '3d-hokusai-wave': 'ukiyo-great-wave',
  '3d-wyland-reef': 'wyland-honu-reef',
  '3d-skunkworks-mach': 'jet-sr71-mach3',
  '3d-bioluminescent-trench': 'cine-abyss',
  '3d-symphony-pipe-organ': 'lit8-organpipes',
  '3d-mycelium': 'bio8-mycelium',
  '3d-cyber-tokyo-rain': 'cine-shibuya',
});

// Additional legacy alias redirects (superseded legacy ID -> upgraded flagship ID)
// Built automatically from UPGRADE_REPLACES_MAP plus closely related legacy volcanic/supernova/aurora duplicates.
const EXTRA_LEGACY_REDIRECTS = Object.freeze({
  'geo-volcano-tremor': 'cin3d-caldera-infrasound',
  '3d-volcanic-caldera': 'cin3d-caldera-infrasound',
  'astro-pulsar-timing': 'cin3d-supernova-pulsar',
  '3d-fluid-aurora': 'cin3d-iceland-aurora',
  '3d-solar-aurora-station': 'cin3d-orbital-observatory',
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
  'scope-tek-2465b': 'tektronix 2465b oscilloscope crt p31 dual trace analog lab 400mhz hardware deck',
  'scope-marantz-2130': 'marantz 2130 4400 oscilloscope crt p1 lissajous hifi vintage champagne gold tuner hardware deck',
  'scope-mcintosh-mpi4': 'mcintosh mpi4 mpi-4 oscilloscope crt p1 black glass spectrum audiophile hardware deck',
  'scope-tek-545b': 'tektronix 545b oscilloscope crt p7 dual phosphor amber blue cascade vacuum tube hardware deck',
  'scope-tek-1720': 'tektronix 1720 vectorscope oscilloscope crt p11 broadcast polar stereo rack hardware deck',
  'cin3d-sony-turntable': 'sony ps-x75 turntable vinyl platter record player direct drive tonearm stylus hifi hardware deck',
  'cin3d-metro-monorail': 'monorail subway metro train viaduct elevated rail corridor transit express cyberpunk',
  'cin3d-orbital-observatory': 'orbital observatory space station cupola earth planet horizon iss cosmos',
  'cin3d-subglacial-cavern': 'subglacial ice cavern crystal stalactite glacier meltwater spectrum sapphire',
  'cin3d-hydrothermal-vents': 'hydrothermal vents black smoker abyssal deep sea bioluminescent jellyfish ocean trench',
  'cin3d-kyoto-bamboo-rain': 'kyoto bamboo rain arashiyama shrine torii lantern toro japan forest mist flagstones',
  'cin3d-venice-canal': 'venice midnight canal gondola bridge palazzo lagoon italy reflection water adriatic',
  'cin3d-cosmic-web': 'dark matter cosmic web filaments supercluster galaxies laniakea cosmos universe void',
  'cin3d-ligo-chirp': 'ligo gravity chirp gravitational wave binary black hole inspiral spacetime relativity metric',
  'cin3d-cern-lhc': 'cern lhc collision large hadron collider atlas cms particle detector calorimeter superconductivity',
  'cin3d-gargantua-accretion': 'gargantua black hole accretion disk gravitational lensing einstein photon ring doppler kerr event horizon',
  'cin3d-ferrofluid-crown': 'ferrofluid magnetic crown rosensweig spikes liquid chrome electromagnet helmholtz studio mercury',
  'cin3d-tesla-plasma': 'tesla plasma sphere globe high voltage dielectric lightning arcs borosilicate glass coil electrode',
  'cin3d-anamorphic-rig': 'anamorphic lens flare cinema optical stage gantry fresnel cobalt streak panavision dimmer',
  'cin3d-bose-einstein': 'bose einstein condensate bec optical lattice rubidium quantum laser cryogenic superfluid uhv chamber',
  'cin3d-cathedral-rose': 'cathedral rose window gothic stained glass chartres notre dame nave lancet tracery sunbeams architecture',
  'cin3d-holographic-stage': 'holographic stage concert truss volumetric hologram laser projection arena auditorium foh',
  'cin3d-infinity-mirror': 'infinity mirror room kusama recursive reflection portal led filaments obsidian chamber optical depth',
  'cin3d-kinetic-chandelier': 'kinetic led chandelier crystal pendants brass sculpture wave choreography atrium gallery lighting',
  'cin3d-neon-gallery': 'neon tubing gallery borosilicate noble gas sculpture crimson cobalt amber violet glass art museum',
  'cin3d-quantum-bloch': 'quantum bloch sphere qubit spinor rabi precession dilution refrigerator cryogenic gold gimbal tomography',
  'cin3d-fog-matrix': 'volumetric fog matrix laser beam grid fluid cfd smoke gallery brutalist light installation',
  'cin3d-schlieren-mach': 'supersonic schlieren mach diamonds shockwave de laval rocket nozzle wind tunnel afterburner aerodynamics',
  'cin3d-starling-murmuration': 'starling murmuration twilight flock boids birds sunset estuary marshland silhouette swarm',
  'cin3d-brutalist-sanctuary': 'brutalist light shafts tadao ando raw concrete sanctuary god rays crepuscular dust motes monolith architecture',
  // Track D Pure-GPU Kinetic Reference Flagships
  'cin3d-kinetic-curl-accelerator': 'kinetic vector curl particle accelerator ribbon turbulence shockwave 131k',
  'cin3d-cymatic-ferrofluid-plate': 'ferrofluid chladni cymatic resonance plate standing wave liquid chrome nodal',
  'cin3d-deepweb-laser-matrix': 'deep web kinetic laser optical node matrix beams concert bauder strobe',
  'cin3d-ikeda-acoustic-pyro': 'ikeda high velocity acoustic spectrum pyro plasma matrix barcode jet',
  'cin3d-vector-highway': 'vector horizon highway neon outrun synthwave canyon grid sunset wireframe',
  // Phase 4 Wave 3 Sound-Art Kinetic Flagships
  'cin3d-wellenwanne-caustics': 'wellenwanne nicolai carsten wave basin caustics mercury transducer ripple lfo',
  'cin3d-xy-vector-oscilloscope': 'lissajous xy vector oscilloscope fenderson jerobeam phosphor crt beam phase dwell',
  'cin3d-protrude-flow-ferro': 'protrude flow kodama sachiko ferrofluid towers phyllotaxis magnetic thorns spires',
  'cin3d-synchromy-light-organ': 'synchromy mclaren norman optical soundtrack light organ barcode matrix 64-band',
});

// Phase 0 + Phase 2 ruthless cull: 28 static/landscape/heavy/fake-3D/weak Cinema 3D scenes demoted to archive
// so only the 13 surviving kinetic/CRT/turntable flagships (+ 4 new Track D flagships = 17) stay active.
export const DEMOTED_CINEMA_IDS = new Set([
  'cin3d-abyssal-ink-gold',
  'cin3d-anamorphic-rig',
  'cin3d-bose-einstein',
  'cin3d-brutalist-sanctuary',
  'cin3d-caldera-infrasound',
  'cin3d-cathedral-rose',
  'cin3d-cosmic-web',
  'cin3d-dolomites-alpenglow',
  'cin3d-fog-matrix',
  'cin3d-gargantua-accretion',
  'cin3d-holographic-stage',
  'cin3d-hydrothermal-vents',
  'cin3d-iceland-aurora',
  'cin3d-kyoto-bamboo-rain',
  'cin3d-ligo-chirp',
  'cin3d-metro-monorail',
  'cin3d-neon-gallery',
  'cin3d-neon-rain',
  'cin3d-orbital-observatory',
  'cin3d-pelagic-swell',
  'cin3d-sahara-dunes',
  'cin3d-schlieren-mach',
  'cin3d-solar-eclipse',
  'cin3d-starling-murmuration',
  'cin3d-subglacial-cavern',
  'cin3d-supercell-mesocyclone',
  'cin3d-theia-impact',
  'cin3d-venice-canal',
]);

// Audited bottom-tier / simplistic / superseded / Phase-0 + Phase-2-culled WebGL shaders cleanly
// demoted to Classic Archive so only the 15 surviving high-velocity shaders stay in active webgl2.
export const DEMOTED_WEBGL_IDS = new Set([
  'bench-neon-highway',        // Phase 2 sunk-cost gate: 9.14ms est 3840x1440 (>9.0ms) & grazing wireframe stipple
  // Existing 24 demoted legacy WebGL shaders
  '3d-volcanic-caldera',       // Superseded by Cinema 3D cin3d-caldera-infrasound
  '3d-fluid-aurora',           // Superseded by Cinema 3D cin3d-iceland-aurora
  '3d-cyberpunk-monorail',     // Superseded by Cinema 3D cin3d-metro-monorail (Pass 2 rebuild)
  '3d-spacestation',           // Superseded by Cinema 3D cin3d-orbital-observatory (Pass 2 rebuild)
  '3d-solar-aurora-station',   // Superseded by Cinema 3D cin3d-orbital-observatory (Pass 2 rebuild)
  '3d-crystal-cavern',         // Superseded by Cinema 3D cin3d-subglacial-cavern (Pass 2 rebuild)
  '3d-bioluminescent-abyss',   // Superseded by Cinema 3D cin3d-hydrothermal-vents (Pass 2 rebuild)
  '3d-cyber-hypercar',         // Dated low-detail WebGL1 cockpit frame (Studio sweep)
  '3d-rainy-midnight-cockpit', // Dated low-detail WebGL1 cockpit frame (Studio sweep)
  '3d-outrun-arcade-cockpit',  // Dated low-detail WebGL1 cockpit frame (Studio sweep)
  '3d-synth-grid-canyon',      // Dated aliased grid canyon (Studio sweep)
  '3d-kaleidoscope',           // Flat 2D polar mirror shader (sub-7.5)
  '3d-wormhole-tunnel',        // Dated arcade tunnel ring shader (sub-7.5)
  '3d-cyber-mainframe',        // Simplistic wireframe tunnel (sub-7.5)
  '3d-win8-metro',             // Flat 2D metro tile gradient (sub-7.5)
  '3d-vista-dreamscene',       // Simplistic 2D ribbon gradient (sub-7.5)
  '3d-aero-frutiger',          // Flat glossy 2D wave vignette (sub-7.5)
  '3d-aero-solarpunk',         // Simplistic 2D dome vignette (sub-7.5)
  '3d-cymatics',               // Flat 2D nodal pattern (sub-7.5)
  '3d-xmb-wave',               // Minimalist sine wave ribbon (sub-7.5)
  '3d-kinetic-wave',           // Minimalist ribbon waves (sub-7.5)
  '3d-car-cockpit',            // Dated low-detail cockpit frame (sub-7.5)
  '3d-tokyo-drift-dash',       // Dated low-detail dashboard frame (sub-7.5)
  '3d-synthwave-convertible',  // Dated low-detail outrun dashboard (sub-7.5)
  // Phase 0 ruthless cull (120 additional WebGL shaders)
  '3d-abyssal-sanctuary',
  '3d-accretion-torus',
  '3d-bioluminescent-forest',
  '3d-bioluminescent-reef',
  '3d-bioluminescent-trench',
  '3d-blackhole-gargantua',
  '3d-clockwork-cathedral',
  '3d-crystalline-geode',
  '3d-cyber-penthouse',
  '3d-cyber-tokyo-rain',
  '3d-dispersion-prism',
  '3d-dyson-megastructure',
  '3d-event-horizon',
  '3d-hokusai-wave',
  '3d-julia-fractal',
  '3d-liquid-orb',
  '3d-lodge',
  '3d-mandelbulb-cathedral',
  '3d-mansion',
  '3d-monoliths',
  '3d-mycelium',
  '3d-neural-synapse',
  '3d-orbital-earth',
  '3d-orbital-ringworld',
  '3d-orbital-satellite',
  '3d-origami',
  '3d-plasma-tokamak',
  '3d-pulsar-magnetosphere',
  '3d-quantum-lattice',
  '3d-ryokan',
  '3d-skunkworks-mach',
  '3d-solar-sail-voyager',
  '3d-stealth-hangar',
  '3d-supercell-tornado',
  '3d-symphony-pipe-organ',
  '3d-treehouse',
  '3d-vault-atrium',
  '3d-wyland-reef',
  'fluid4k-amber-solar',
  'fluid4k-borealis-rift',
  'fluid4k-kyoto-sakura',
  'fluid4k-liquid-mercury',
  'fluid4k-mirror-rift',
  'fluid4k-obsidian-oled',
  'fractal-apollonian',
  'fractal-julia-electric',
  'fractal-kali-nebula',
  'fractal-mandelbrot-deep',
  'fractal-mandelbulb',
  'fractal-menger-cathedral',
  'gt3rs-liquid-livery',
  'holo-cymatic-faraday',
  'holo-cymatic-macro',
  'holo-glass-plates',
  'holo-laser-matrix',
  'holo-laser-pyramid',
  'holo-laurids-gallery',
  'holo-liquid-bloom',
  'holo-liquid-laser-el',
  'holo-liquid-tiles',
  'holo-resin-vein',
  'holo-voxel-aurora',
  'holo-voxel-pulse',
  'holo-voxel-tide',
  'holo-voxon-helix',
  'holo-voxon-megacity',
  'holo-voxon-orrery',
  'lumas-opart-sculpture',
  'marine-specimen-trio',
  'nasa-t38-freedom250',
  'neon-string-polyhedron',
  'opt-amber-honeycomb-hive',
  'opt-biolum-jelly-ribs',
  'opt-champagne-fluted-reed',
  'opt-crimson-ember-diffuser',
  'opt-emerald-lattice-pulse',
  'opt-ice-fresnel-rings',
  'opt-monos-dual-optics',
  'opt-obsidian-prism-halo',
  'opt-opalescent-gyroid-beads',
  'opt-prism-refraction-curtain',
  'opt-ultraviolet-lissajous-grid',
  'ps1-soundscope',
  'ps2-bios-clock',
  'ps2-towers-orbs',
  'ps3-canyon-waves',
  'ps3-gaia-earth',
  'ps3-horizon-amber',
  'ps3-xmb-autumn',
  'ps3-xmb-classic',
  'ps3-xmb-obsidian',
  'ps4-20th-anniversary',
  'ps4-flow-curtain',
  'ps5-30th-anniversary',
  'ps5-30th-ps1',
  'ps5-30th-ps2',
  'ps5-30th-ps3',
  'ps5-30th-ps4',
  'ps5-cosmic-nebula',
  'ps5-dualsense-symbols',
  'ps5-golden-stardust',
  'ps5-midnight-edge',
  'psp-liquid-silk',
  'psvita-aqua-wave',
  'topo-blueprint-survey',
  'topo-copper-engraving',
  'topo-coral-atoll',
  'topo-emerald-terraces',
  'topo-glacier-icesheet',
  'topo-gold-leaf-relief',
  'topo-hologram-table',
  'topo-japanese-sumi',
  'topo-karst-canyon',
  'topo-kinetic-sandtable',
  'topo-lidar-pointcloud',
  'topo-lunar-crater',
  'topo-martian-canyon',
  'topo-solar-photosphere',
  'topo-stepped-wood-model',
  'topo-swiss-alpine',
  'topo-volcanic-caldera',
]);

// Phase 0 ruthless cull: 133 sluggish/filler/redundant hardware, AudioMotion & chart presets
// demoted to archive so only the 31 iconic reference decks remain in active hardware.
export const DEMOTED_HARDWARE_IDS = new Set([
  'bench-analog-warmth',
  'bench-aura-eq',
  'bench-core-comp',
  'bench-dual-curve-eq',
  'bench-equinox-phaser',
  'bench-flux-widener',
  'bench-harmonic-eq',
  'bench-precision-comp',
  'bench-reflect-reverb',
  'bench-stereo-pro',
  'bench-velvet-tube',
  'bifrost',
  'blueprint',
  'car-alpine-3331',
  'car-alpine-7909',
  'car-alpine-cda9887',
  'car-alpine-iva',
  'car-audiocontrol-eqs',
  'car-blaupunkt-bremen',
  'car-clarion-drz9255',
  'car-clarion-eqs',
  'car-clarion-vrx',
  'car-cyber-hud',
  'car-cyber-kitt',
  'car-denon-dct',
  'car-eclipse-dsp',
  'car-jdm-s2000-cluster',
  'car-jdm-tower',
  'car-jvc-kameleon',
  'car-kenwood-kdc',
  'car-kenwood-kvt819',
  'car-mcintosh-mx406',
  'car-panasonic-tube',
  'car-pioneer-carrozzeria',
  'car-pioneer-deh-p9400mp',
  'car-pioneer-oel',
  'car-sony-blackpanel',
  'car-sony-cdx-m8800',
  'car-sony-xe90mk2',
  'car-sony-xplod-m630',
  'car-sony-xr-c900',
  'chladni-plate',
  'chromatic-wheel',
  'classic-hifi',
  'deep-current',
  'dieter',
  'ember-glow',
  'emerald-lab',
  'glacier',
  'harmonic-spiral',
  'hifi8-beosound',
  'hifi8-braun',
  'hifi8-luxman',
  'hifi8-revox',
  'hifi8-studer',
  'horizon-line',
  'hw-dorrough-40a',
  'hw-model-8200',
  'hw-sdp-777',
  'hw-seq-333',
  'hw-seq-411',
  'hw-seq-711',
  'hw-str-d2020',
  'hw-ta-e1000',
  'liquid-silk',
  'loudness-radar',
  'melodic-bloom',
  'meq-atmos',
  'meq-baxandall',
  'meq-klark31',
  'meq-weiss',
  'mod-buchla-200e',
  'mod-eurorack-clouds',
  'mod-fairlight-cmi',
  'mod-moog-system55',
  'mod-tb303-acid',
  'mod-tektronix-xy',
  'multiband-correlometer',
  'ndsp-cepstrum',
  'ndsp-chordwheel',
  'ndsp-dynhist',
  'ndsp-iso226',
  'ndsp-overtones',
  'ndsp-polarfield',
  'ndsp-stems',
  'ndsp-transient',
  'ndsp-waterfall',
  'ndsp-wavelet',
  'obsidian',
  'orbital-halo',
  'pcb-10band-lm3915',
  'pcb-3band-analog',
  'pcb-kicad-xray',
  'pcb-msgeq7-smd',
  'pcb-tube-opamp-hybrid',
  'phosphor-scope',
  'polar-stereo',
  'prism-silk',
  'ridge-horizon',
  'solaris',
  'spec-afm-topo',
  'spec-bode-fra',
  'spec-cern-calorimeter',
  'spec-chromatograph-gc',
  'spec-cryo-qubit',
  'spec-curve-tracer',
  'spec-echelle-astro',
  'spec-emi-receiver',
  'spec-fluorescence',
  'spec-ftir',
  'spec-gamma-mca',
  'spec-icp-oes',
  'spec-impedance-lcr',
  'spec-interferometer',
  'spec-lockin-amp',
  'spec-logic-state',
  'spec-mass-tof',
  'spec-mso-mixed',
  'spec-nmr',
  'spec-phase-noise',
  'spec-raman',
  'spec-rf-constellation',
  'spec-sem-microscope',
  'spec-tdr-cable',
  'spec-uvvis',
  'spec-xrd',
  'spectrogram',
  'stereo-cascade',
  'tonal-balance',
  'tonnetz-harmony',
  'tungsten',
  'vectorscope',
  'velvet-pulse',
]);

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
  'bench-chrome-cassette',
  'bench-quad-tubes',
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
const HIGH_PRIORITY_ARCHIVE_SCORES = Object.freeze({
  'cine-bladerunner': { score: 9.8, rationale: 'Flagship rain-soaked cyberpunk megastructure; ideal for volumetric fog, wet PBR reflections & raymarched holographic signage in Cinema 3D.' },
  'cine-aurora': { score: 9.7, rationale: 'Icelandic glacial fjord & magnetospheric aurora curtains; ideal for Three.js ice PBR refraction + volumetric curtain shaders.' },
  'cine-eclipse': { score: 9.6, rationale: 'Total solar eclipse & magnetic corona streamers; natural Tier 1 cosmic HDR showcase with ACES selective bloom.' },
  'cine-dolomites': { score: 9.5, rationale: 'Alpine alpenglow limestone spires & drifting valley cloud sea; strong terrain-displacement Cinema 3D candidate.' },
  'cine-sahara': { score: 9.4, rationale: 'Sculpted erg sand dunes & golden-hour atmospheric scattering + GPU wind-blown sand particles.' },
  'cine-kyoto': { score: 9.3, rationale: 'Moonlit Kyoto bamboo grove in rain with volumetric mist & wet stone lantern reflections.' },
  'cine-venice': { score: 9.2, rationale: 'Venetian midnight canal with physically based water reflections & warm tungsten architectural lighting.' },
  'qcos-cosmicweb': { score: 9.1, rationale: 'Large-scale dark matter filamentary cosmic web with 60k GPU galactic nodes and deep parallax.' },
  'qcos-ligo': { score: 9.0, rationale: 'Binary black hole inspiral & spacetime metric ripple distortion mesh in HDR 3D.' },
  'qcos-cern': { score: 8.9, rationale: 'Superconducting detector cavern & relativistic particle shower trajectories in volumetric 3D.' },
  'phen-blackhole-lensing': { score: 8.8, rationale: 'Gravitational lensing accretion disk with true Doppler beaming & HDR photon ring.' },
  'phen-ferrofluid': { score: 8.7, rationale: 'High-resolution magnetic Rosensweig spikes with PMREM chrome reflections and acoustic field modulation.' },
  'phen-tesla-plasma': { score: 8.6, rationale: 'Glass plasma globe with 3D branching dielectric arcs & internal volumetric glow.' },
  'phen-schlieren-shock': { score: 8.5, rationale: 'Supersonic Mach diamond shockwave cones with optical density-gradient refraction.' },
  'phen-murmuration': { score: 8.4, rationale: 'GPU boids murmuration of 20k twilight starlings silhouetted over dusk horizon.' },
  'lit8-brutalist': { score: 8.3, rationale: 'Monumental brutalist concrete sanctuary with volumetric god-ray light shafts & dust motes.' },
  'lit8-cathedral': { score: 8.2, rationale: 'Gothic stained-glass rose window casting colored volumetric caustic beams.' },
  'lit8-arena': { score: 8.1, rationale: 'Concert arena volumetric laser truss rig with realistic haze scattering.' },
  'bio8-combjelly': { score: 8.0, rationale: 'Translucent deep-sea ctenophore with iridescent comb-row bioluminescence & subsurface scattering.' },
  'bio8-coral': { score: 7.9, rationale: 'Sunlit reef cathedral with animated underwater caustics & volumetric light shafts.' },
  'kin8-orrery': { score: 7.8, rationale: 'Machined brass celestial orrery with PBR metallic bevels, gear trains & warm rim light.' },
  'kin8-prism': { score: 7.7, rationale: 'Optical crown-glass dispersion prism splitting coherent beams into spectral caustics.' },
  'wyland-humpbacks': { score: 7.6, rationale: 'Deep Pacific humpback sanctuary with volumetric sunbeams & fluid marine particulates.' },
  'ukiyo-red-fuji': { score: 7.5, rationale: 'Sculpted volcanic Mt. Fuji massif in stylized dawn atmospheric lighting.' },
  'auto8-valkyrie': { score: 7.4, rationale: 'Carbon-monocoque hypercar cockpit HUD with real-time 3D telemetry reflection.' },
  'horo-tourbillon': { score: 7.3, rationale: 'Macro Swiss flying tourbillon escapement with brushed steel, ruby jewels & optical depth of field.' },
  'art-cathedral': { score: 7.2, rationale: 'Architectural stained glass rose dome with backlit HDR radiance.' },
  'geo-lightning-strike': { score: 7.1, rationale: 'Orbital supercell thunderhead anvil with internal volumetric sheet lightning.' },
  'cine-caldera': { score: 7.0, rationale: 'Superseded by cin3d-caldera-infrasound (completed Cinema 3D flagship).' },
});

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
    || preset.suite === 'Reference CRT Oscilloscopes'
    || String(preset.id || '').startsWith('scope-')
    || preset.id === 'cin3d-tesla-plasma'
    || preset.id === 'cin3d-kinetic-curl-accelerator'
    || preset.id === 'cin3d-cymatic-ferrofluid-plate'
    || preset.id === 'cin3d-deepweb-laser-matrix'
    || preset.id === 'cin3d-ikeda-acoustic-pyro'
    || preset.id === 'cin3d-vector-highway'
    || preset.id === 'cin3d-wellenwanne-caustics'
    || preset.id === 'cin3d-xy-vector-oscilloscope'
    || preset.id === 'cin3d-protrude-flow-ferro'
    || preset.id === 'cin3d-synchromy-light-organ'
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
    || preset.id === 'cin3d-kinetic-chandelier'
    || preset.id === 'cin3d-neon-gallery'
    || preset.id === 'cin3d-schlieren-mach'
    || preset.id === 'cin3d-starling-murmuration'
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
    if (preset.id === 'cin3d-protrude-flow-ferro') return 9.9;
    if (preset.id === 'cin3d-synchromy-light-organ') return 9.9;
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
    if (preset.id === 'scope-tek-2465b') return 9.8;
    if (preset.id === 'scope-marantz-2130') return 9.8;
    if (preset.id === 'scope-mcintosh-mpi4') return 9.8;
    if (preset.id === 'scope-tek-545b') return 9.8;
    if (preset.id === 'scope-tek-1720') return 9.8;
    if (preset.id === 'cin3d-sony-turntable') return 9.8;
    if (preset.id === 'cin3d-metro-monorail') return 9.8;
    if (preset.id === 'cin3d-orbital-observatory') return 9.8;
    if (preset.id === 'cin3d-subglacial-cavern') return 9.8;
    if (preset.id === 'cin3d-hydrothermal-vents') return 9.8;
    if (preset.id === 'cin3d-kyoto-bamboo-rain') return 9.8;
    if (preset.id === 'cin3d-venice-canal') return 9.8;
    if (preset.id === 'cin3d-cosmic-web') return 9.8;
    if (preset.id === 'cin3d-ligo-chirp') return 9.8;
    if (preset.id === 'cin3d-cern-lhc') return 9.8;
    if (preset.id === 'cin3d-gargantua-accretion') return 9.8;
    if (preset.id === 'cin3d-ferrofluid-crown') return 9.8;
    if (preset.id === 'cin3d-tesla-plasma') return 9.8;
    if (preset.id === 'cin3d-anamorphic-rig') return 9.8;
    if (preset.id === 'cin3d-bose-einstein') return 9.8;
    if (preset.id === 'cin3d-cathedral-rose') return 9.8;
    if (preset.id === 'cin3d-holographic-stage') return 9.8;
    if (preset.id === 'cin3d-infinity-mirror') return 9.8;
    if (preset.id === 'cin3d-kinetic-chandelier') return 9.8;
    if (preset.id === 'cin3d-neon-gallery') return 9.8;
    if (preset.id === 'cin3d-quantum-bloch') return 9.8;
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

export function isStudioPreset(preset) {
  return Boolean(preset && (preset.tier === TIER_CINEMA3D || preset.tier === TIER_WEBGL2));
}

export function isHardwarePreset(preset) {
  return Boolean(preset && preset.tier === TIER_HARDWARE);
}

/**
 * Resolves a legacy/superseded preset ID to its active flagship replacement unless
 * `allowArchived: true` (e.g., when the user explicitly clicks an archived preset inside the Archive Vault).
 */
export function resolvePresetRedirect(id, allPresets = [], { allowArchived = false } = {}) {
  if (!id || allowArchived) return { resolvedId: id, redirectedFrom: null };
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
    'cin3d-vector-highway': { name: 'Vector Horizon Highway', qualityScore: 9.9 },
  };
  const completedUpgrades = [
    { batch: 'Kinetic Transformation (Phase 2)', queueSlot: 1, legacyId: 'bench-neon-highway', cinema3dId: 'cin3d-vector-highway', status: 'completed' },
    { batch: 'Kinetic Transformation (Track D)', queueSlot: 1, legacyId: null, cinema3dId: 'cin3d-kinetic-curl-accelerator', status: 'completed' },
    { batch: 'Kinetic Transformation (Track D)', queueSlot: 2, legacyId: null, cinema3dId: 'cin3d-cymatic-ferrofluid-plate', status: 'completed' },
    { batch: 'Kinetic Transformation (Track D)', queueSlot: 3, legacyId: null, cinema3dId: 'cin3d-deepweb-laser-matrix', status: 'completed' },
    { batch: 'Kinetic Transformation (Track D)', queueSlot: 4, legacyId: null, cinema3dId: 'cin3d-ikeda-acoustic-pyro', status: 'completed' },
    { batch: 'Batch 6 (Upgrade Queue #1–#5)', queueSlot: 1, legacyId: 'qcos-bloch', cinema3dId: 'cin3d-quantum-bloch', status: 'completed' },
    { batch: 'Batch 6 (Upgrade Queue #1–#5)', queueSlot: 2, legacyId: 'lit8-fogmatrix', cinema3dId: 'cin3d-fog-matrix', status: 'completed' },
    { batch: 'Batch 6 (Upgrade Queue #1–#5)', queueSlot: 3, legacyId: 'phen-schlieren-shock', cinema3dId: 'cin3d-schlieren-mach', status: 'completed' },
    { batch: 'Batch 6 (Upgrade Queue #1–#5)', queueSlot: 4, legacyId: 'phen-murmuration', cinema3dId: 'cin3d-starling-murmuration', status: 'completed' },
    { batch: 'Batch 6 (Upgrade Queue #1–#5)', queueSlot: 5, legacyId: 'lit8-brutalist', cinema3dId: 'cin3d-brutalist-sanctuary', status: 'completed' },
    { batch: 'Batch 5 (Upgrade Queue #1–#5)', queueSlot: 1, legacyId: 'lit8-rosewindow', cinema3dId: 'cin3d-cathedral-rose', status: 'completed' },
    { batch: 'Batch 5 (Upgrade Queue #1–#5)', queueSlot: 2, legacyId: 'lit8-holostage', cinema3dId: 'cin3d-holographic-stage', status: 'completed' },
    { batch: 'Batch 5 (Upgrade Queue #1–#5)', queueSlot: 3, legacyId: 'lit8-infinity', cinema3dId: 'cin3d-infinity-mirror', status: 'completed' },
    { batch: 'Batch 5 (Upgrade Queue #1–#5)', queueSlot: 4, legacyId: 'lit8-chandelier', cinema3dId: 'cin3d-kinetic-chandelier', status: 'completed' },
    { batch: 'Batch 5 (Upgrade Queue #1–#5)', queueSlot: 5, legacyId: 'lit8-neontubes', cinema3dId: 'cin3d-neon-gallery', status: 'completed' },
    { batch: 'Batch 4 (Upgrade Queue #1–#5)', queueSlot: 1, legacyId: 'phen-blackhole-lensing', cinema3dId: 'cin3d-gargantua-accretion', status: 'completed' },
    { batch: 'Batch 4 (Upgrade Queue #1–#5)', queueSlot: 2, legacyId: 'phen-ferrofluid', cinema3dId: 'cin3d-ferrofluid-crown', status: 'completed' },
    { batch: 'Batch 4 (Upgrade Queue #1–#5)', queueSlot: 3, legacyId: 'phen-tesla-plasma', cinema3dId: 'cin3d-tesla-plasma', status: 'completed' },
    { batch: 'Batch 4 (Upgrade Queue #1–#5)', queueSlot: 4, legacyId: 'lit8-anamorphic', cinema3dId: 'cin3d-anamorphic-rig', status: 'completed' },
    { batch: 'Batch 4 (Upgrade Queue #1–#5)', queueSlot: 5, legacyId: 'qcos-bec', cinema3dId: 'cin3d-bose-einstein', status: 'completed' },
    { batch: 'Batch 3 (Upgrade Queue #1–#5)', queueSlot: 1, legacyId: 'cine-kyoto', cinema3dId: 'cin3d-kyoto-bamboo-rain', status: 'completed' },
    { batch: 'Batch 3 (Upgrade Queue #1–#5)', queueSlot: 2, legacyId: 'cine-venice', cinema3dId: 'cin3d-venice-canal', status: 'completed' },
    { batch: 'Batch 3 (Upgrade Queue #1–#5)', queueSlot: 3, legacyId: 'qcos-cosmicweb', cinema3dId: 'cin3d-cosmic-web', status: 'completed' },
    { batch: 'Batch 3 (Upgrade Queue #1–#5)', queueSlot: 4, legacyId: 'qcos-ligo', cinema3dId: 'cin3d-ligo-chirp', status: 'completed' },
    { batch: 'Batch 3 (Upgrade Queue #1–#5)', queueSlot: 5, legacyId: 'qcos-cern', cinema3dId: 'cin3d-cern-lhc', status: 'completed' },
    { batch: 'Live Audit Pass 2', queueSlot: 1, legacyId: 'bench-vinyl-platter', cinema3dId: 'cin3d-sony-turntable', status: 'completed' },
    { batch: 'Live Audit Pass 2', queueSlot: 2, legacyId: '3d-cyberpunk-monorail', cinema3dId: 'cin3d-metro-monorail', status: 'completed' },
    { batch: 'Live Audit Pass 2', queueSlot: 3, legacyId: '3d-spacestation', cinema3dId: 'cin3d-orbital-observatory', status: 'completed' },
    { batch: 'Live Audit Pass 2', queueSlot: 4, legacyId: '3d-crystal-cavern', cinema3dId: 'cin3d-subglacial-cavern', status: 'completed' },
    { batch: 'Live Audit Pass 2', queueSlot: 5, legacyId: '3d-bioluminescent-abyss', cinema3dId: 'cin3d-hydrothermal-vents', status: 'completed' },
    { batch: 'Batch 2 (Reference CRT Oscilloscopes)', queueSlot: 1, legacyId: null, cinema3dId: 'scope-tek-2465b', status: 'completed' },
    { batch: 'Batch 2 (Reference CRT Oscilloscopes)', queueSlot: 2, legacyId: null, cinema3dId: 'scope-marantz-2130', status: 'completed' },
    { batch: 'Batch 2 (Reference CRT Oscilloscopes)', queueSlot: 3, legacyId: null, cinema3dId: 'scope-mcintosh-mpi4', status: 'completed' },
    { batch: 'Batch 2 (Reference CRT Oscilloscopes)', queueSlot: 4, legacyId: null, cinema3dId: 'scope-tek-545b', status: 'completed' },
    { batch: 'Batch 2 (Reference CRT Oscilloscopes)', queueSlot: 5, legacyId: null, cinema3dId: 'scope-tek-1720', status: 'completed' },
    { batch: 'Batch 2 (Fluid CFD)', queueSlot: 1, legacyId: 'art-kintsugi', cinema3dId: 'cin3d-abyssal-ink-gold', status: 'completed' },
    { batch: 'Batch 2 (Fluid CFD)', queueSlot: 2, legacyId: 'viz-ocean-mist', cinema3dId: 'cin3d-pelagic-swell', status: 'completed' },
    { batch: 'Batch 2 (Fluid CFD)', queueSlot: 3, legacyId: 'geo-lightning-strike', cinema3dId: 'cin3d-supercell-mesocyclone', status: 'completed' },
    { batch: 'Batch 1', queueSlot: 1, legacyId: 'cine-bladerunner', cinema3dId: 'cin3d-neon-rain', status: 'completed' },
    { batch: 'Batch 1', queueSlot: 2, legacyId: 'cine-aurora', cinema3dId: 'cin3d-iceland-aurora', status: 'completed' },
    { batch: 'Batch 1', queueSlot: 3, legacyId: 'cine-eclipse', cinema3dId: 'cin3d-solar-eclipse', status: 'completed' },
    { batch: 'Batch 1', queueSlot: 4, legacyId: 'cine-dolomites', cinema3dId: 'cin3d-dolomites-alpenglow', status: 'completed' },
    { batch: 'Batch 1', queueSlot: 5, legacyId: 'cine-sahara', cinema3dId: 'cin3d-sahara-dunes', status: 'completed' },
    { batch: 'Wave 0', queueSlot: 0, legacyId: 'cine-caldera', cinema3dId: 'cin3d-caldera-infrasound', status: 'completed' },
    { batch: 'Wave 0', queueSlot: 0, legacyId: 'astro-magnetosphere', cinema3dId: 'cin3d-theia-impact', status: 'completed' },
    { batch: 'Wave 0', queueSlot: 0, legacyId: 'qcos-crab', cinema3dId: 'cin3d-supernova-pulsar', status: 'completed' },
    { batch: 'Phase 4 Wave 3 (Sound-Art Kinetic Flagships)', queueSlot: 1, legacyId: null, cinema3dId: 'cin3d-wellenwanne-caustics', status: 'completed' },
    { batch: 'Phase 4 Wave 3 (Sound-Art Kinetic Flagships)', queueSlot: 2, legacyId: null, cinema3dId: 'cin3d-xy-vector-oscilloscope', status: 'completed' },
    { batch: 'Phase 4 Wave 3 (Sound-Art Kinetic Flagships)', queueSlot: 3, legacyId: null, cinema3dId: 'cin3d-protrude-flow-ferro', status: 'completed' },
    { batch: 'Phase 4 Wave 3 (Sound-Art Kinetic Flagships)', queueSlot: 4, legacyId: null, cinema3dId: 'cin3d-synchromy-light-organ', status: 'completed' },
  ].map((entry) => ({
    ...entry,
    name: byId.get(entry.cinema3dId)?.name || trackDFallbackMeta[entry.cinema3dId]?.name || entry.cinema3dId,
    qualityScore: byId.get(entry.cinema3dId)?.qualityScore ?? trackDFallbackMeta[entry.cinema3dId]?.qualityScore ?? 9.7,
  }));

  return {
    generatedAt: '2026-12-25',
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
