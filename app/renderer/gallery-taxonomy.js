// Sonora — Canonical Visuals Atlas Taxonomy, Realm Directory & Filter Engine
// Single source of truth for organizing all suites into logical Realms, computing counts,
// matching cross-engine categories, multi-token instant search, and deterministic sorting.
import { TIER_SORT_RANK, PRESET_SEARCH_ALIASES } from './catalog-tiers.js';

export const GALLERY_REALMS = [
  {
    id: 'featured',
    name: 'Featured & Flagship Suites',
    shortName: 'Featured',
    accent: '#38bdf8',
    suites: [
      {
        id: 'Cinema 3D Showcase',
        desc: 'Flagship Three.js HDR PBR 3D worlds with ACES filmic bloom, volumetric lighting & 30k–50k GPU particles',
        accent: '#ff7838',
      },
      {
        id: 'Studio Benchmark Suite',
        desc: '18 photorealistic 1:1 studio, mastering & cyberpunk neon highway reference visualizers',
        accent: '#f5b041',
      },
      {
        id: 'Optical Matrix & Diffuser Light',
        desc: '20 4K volumetric dot-matrix, hexagonal micro-dome & prismatic fluted glass diffuser shaders',
        accent: '#c084fc',
      },
      {
        id: 'Topographical Atlas',
        desc: '20 distinct 4K cartographic reliefs, LiDAR scans, bathymetry & holographic terrain shaders',
        accent: '#d9b982',
      },
      {
        id: 'Spectrometers & Lab Instruments',
        desc: '30 authentic optical, RF, VNA, oscilloscope, SEM, AFM & quantum lab instruments',
        accent: '#22d3ee',
      },
      {
        id: 'Holographic & Kinetic Light',
        desc: 'Volumetric holo-sculptures, laser phosphor installations & kinetic studio light rigs',
        accent: '#60a5fa',
      },
      {
        id: '4K Fluid Horizons',
        desc: 'Silk-smooth liquid caustics, aurora currents & atmospheric flow fields',
        accent: '#34d399',
      },
      {
        id: 'Cinematic Realms',
        desc: 'Multi-plane twilight panoramas, rainlit cities & alpine atmospheric landscapes',
        accent: '#f59e0b',
      },
    ],
  },
  {
    id: 'worlds3d',
    name: '3D Worlds & Shaders',
    shortName: '3D & Shaders',
    accent: '#818cf8',
    suites: [
      {
        id: '3D Worlds',
        desc: 'On-demand WebGL sanctuaries, orbital observatories, physics scenes & live GLSL studio',
        accent: '#818cf8',
      },
      {
        id: 'Fractal Geometry',
        desc: 'Raymarched Mandelbulbs, Julia sets, Apollonian gaskets & recursive manifolds',
        accent: '#c084fc',
      },
      {
        id: 'Quantum & Cosmos',
        desc: 'JWST deep-field nebulae, Dyson megastructures, pulsars & tokamak plasma rings',
        accent: '#6366f1',
      },
      {
        id: 'Kinetic Sculptures',
        desc: 'Pendulum matrices, ferrofluid spires, origami geometry & polyrhythmic automata',
        accent: '#f472b6',
      },
      {
        id: 'Stage & Architecture',
        desc: 'Concert light trusses, brutalist acoustic halls & anamorphic laser arrays',
        accent: '#fb923c',
      },
    ],
  },
  {
    id: 'hifi',
    name: 'Hi-Fi, Car Audio & Cockpits',
    shortName: 'Hi-Fi & Auto',
    accent: '#dda050',
    suites: [
      {
        id: 'Hardware Decks',
        desc: 'Machined anodized aluminum faceplates, rosewood cheeks & split-anode VFD meters',
        accent: '#dda050',
      },
      {
        id: 'Flagship Hi-Fi Decks',
        desc: 'Reference audiophile amplifiers, analog VU bridges & studio tape transports',
        accent: '#eab308',
      },
      {
        id: 'Car Audio & EQs',
        desc: 'Classic single-DIN & double-DIN OEL, VFD & motorized mobile audio head units',
        accent: '#38bdf8',
      },
      {
        id: 'Hypercar Cockpits',
        desc: 'Digital supercar telemetry clusters, carbon binnacles & live ECU tuning maps',
        accent: '#f43f5e',
      },
      {
        id: 'Modular Synth & Eurorack',
        desc: 'Patchable analog synth skiffs, wavetable scopes & step-sequencer matrices',
        accent: '#fbbf24',
      },
    ],
  },
  {
    id: 'audio-eng',
    name: 'Mastering & Audio Engineering',
    shortName: 'Mastering',
    accent: '#10b981',
    suites: [
      {
        id: 'Mastering Equalizers',
        desc: 'Photorealistic outboard tube, optical & parametric mastering EQ racks',
        accent: '#10b981',
      },
      {
        id: 'Mastering',
        desc: 'Pro-Q reference analyzer, ITU-R BS.1770 loudness radar & multi-band correlometer',
        accent: '#2dd4bf',
      },
      {
        id: 'Spectrum',
        desc: 'High-precision audioMotion real-time octave, linear & continuous RTA analyzers',
        accent: '#38bdf8',
      },
      {
        id: 'Stereo & Scope',
        desc: 'Analog CRT Lissajous vectorscopes, polar phase fields & RGB waveforms',
        accent: '#34d399',
      },
      {
        id: 'Next-Gen DSP',
        desc: 'Modern spatial analyzers, chord wheels, harmonic spirals & adaptive metering',
        accent: '#60a5fa',
      },
      {
        id: 'Acoustic Physics & Psychoacoustics',
        desc: 'Chladni plates, Bark critical-band models, cochlea maps & standing wave fields',
        accent: '#22d3ee',
      },
      {
        id: 'Sonic Architecture',
        desc: 'Radial waterfalls, binaural stages, vocal formants & precision patchbays',
        accent: '#a78bfa',
      },
      {
        id: 'Spectrum Circuitry',
        desc: 'Animated multi-layer PCB traces, SMD LED matrices & signal-bus schematics',
        accent: '#f43f5e',
      },
    ],
  },
  {
    id: 'science',
    name: 'Science, Aerospace & Telemetry',
    shortName: 'Science & Aero',
    accent: '#06b6d4',
    suites: [
      {
        id: 'Skunk Works Aerospace',
        desc: 'Mach-3 stealth telemetry HUDs, wind-tunnel schlieren & supersonic flight decks',
        accent: '#94a3b8',
      },
      {
        id: 'Astrophysics & Space',
        desc: 'Radio interferometers, gravitational-wave chirps & deep-space mission telemetry',
        accent: '#60a5fa',
      },
      {
        id: 'Broadcast & Telemetry',
        desc: 'Master control room scopes, vectorscopes, satellite uplinks & studio timing',
        accent: '#38bdf8',
      },
      {
        id: 'Biomedical & Lab',
        desc: 'Multi-lead ECG/EEG clinical monitors, acoustic Doppler & bio-signal scopes',
        accent: '#34d399',
      },
      {
        id: 'Geophysics & Weather',
        desc: 'Doppler storm radars, drum seismographs, atmospheric pressure & geomagnetic fields',
        accent: '#f59e0b',
      },
      {
        id: 'Cybersecurity & NetOps',
        desc: 'Real-time packet inspection waterfalls, threat topology & SOC telemetry walls',
        accent: '#10b981',
      },
      {
        id: 'Precision Horology & Automata',
        desc: 'Tourbillon escapements, astronomical complication dials & mechanical chronometers',
        accent: '#eab308',
      },
    ],
  },
  {
    id: 'retro-os',
    name: 'Consoles, Classic OS & Terminals',
    shortName: 'Retro & OS',
    accent: '#a855f7',
    suites: [
      {
        id: 'PlayStation Visualizers',
        desc: 'Classic console wave ribbons, harmonic orbs & iconic media player visualizers',
        accent: '#60a5fa',
      },
      {
        id: 'PlayStation Backgrounds',
        desc: 'Flowing XMB silk ribbons, stardust currents & atmospheric console backdrops',
        accent: '#818cf8',
      },
      {
        id: 'Frutiger Aero',
        desc: 'Luminous aqua glass, hydro biospheres, koi waterlenses & glossy 2000s skins',
        accent: '#22d3ee',
      },
      {
        id: 'Windows Vista',
        desc: 'Translucent Aero Glass media players, DreamScene & classic desktop gadgets',
        accent: '#38bdf8',
      },
      {
        id: 'Windows 8 Metro',
        desc: 'Bold geometric live tiles, Zune kinetic typography & neon lightsynth planes',
        accent: '#a855f7',
      },
      {
        id: 'Iconic GUIs',
        desc: 'Beloved desktop music players, MiniMeters quads & minimalist field recorders',
        accent: '#f59e0b',
      },
      {
        id: 'Retro Computing',
        desc: 'Amiga Boing, C64 SID, Atari vector CRT, IBM CGA, Game Boy & SGI IRIX workstations',
        accent: '#4ade80',
      },
      {
        id: 'Synthwave & Arcade',
        desc: 'Outrun horizon grids, CRT arcade cabinets & neon vector racing telemetry',
        accent: '#ec4899',
      },
      {
        id: 'Alien Terminals',
        desc: 'Cassette-futurist Sevastopol CRT terminals, motion trackers & bio-med monitors',
        accent: '#34d399',
      },
      {
        id: 'Fallout Terminals',
        desc: 'Atompunk phosphor termlinks, vacuum-tube decks & retro-futuristic wrist consoles',
        accent: '#4ade80',
      },
    ],
  },
  {
    id: 'fine-art',
    name: 'Fine Art, Nature & Generative',
    shortName: 'Art & Nature',
    accent: '#f472b6',
    suites: [
      {
        id: 'Abstract & Classic',
        desc: 'Detachable grille visualizers, strange attractors, epicycles & curl-noise flow fields',
        accent: '#f97316',
      },
      {
        id: 'Living Art',
        desc: 'Gold kintsugi fractures, stained-glass cathedrals, astrolabes & kinetic origami',
        accent: '#eab308',
      },
      {
        id: 'Living Bioluminescence',
        desc: 'Abyssal jellyfish, coral polyps, glowing mycelium networks & nautilus spirals',
        accent: '#2dd4bf',
      },
      {
        id: 'Acoustic Phenomena',
        desc: 'Tesla plasma arcs, ferrofluid spikes, cymatic water ripples & schlieren shockwaves',
        accent: '#38bdf8',
      },
      {
        id: 'Hokusai Ukiyo-e',
        desc: 'Animated woodblock prints inspired by The Great Wave, Red Fuji & Edo ink washes',
        accent: '#60a5fa',
      },
      {
        id: 'Wyland Ocean',
        desc: 'Luminous marine sanctuaries with humpback whales, sea turtles, dolphins & coral reefs',
        accent: '#0ea5e9',
      },
    ],
  },
];

// Explicit cross-engine companion presets so browsing a thematic suite also surfaces its 3D counterpart
const CROSS_CATEGORY_IDS = {
  'Car Audio & EQs': new Set([
    '3d-car-cockpit', '3d-tokyo-drift-dash', '3d-synthwave-convertible',
    '3d-cyber-hypercar', '3d-rainy-midnight-cockpit', '3d-outrun-arcade-cockpit',
  ]),
  'Windows Vista': new Set(['3d-vista-dreamscene']),
  'Windows 8 Metro': new Set(['3d-win8-metro']),
  'Abstract & Classic': new Set(['3d-kaleidoscope', '3d-wormhole-tunnel', '3d-julia-fractal']),
  'Living Art': new Set(['3d-mycelium', '3d-origami']),
  'Acoustic Phenomena': new Set([
    '3d-crystal-cavern', '3d-dyson-megastructure',
    '3d-bioluminescent-forest', '3d-symphony-pipe-organ',
  ]),
  'Skunk Works Aerospace': new Set(['3d-skunkworks-mach', '3d-stealth-hangar']),
  'Hokusai Ukiyo-e': new Set(['3d-hokusai-wave']),
  'Wyland Ocean': new Set(['3d-wyland-reef']),
  'Fallout Terminals': new Set(['3d-vault-atrium']),
  'Synthwave & Arcade': new Set(['bench-neon-highway']),
  'Mastering Equalizers': new Set([
    'bench-aura-eq', 'bench-dual-curve-eq', 'bench-harmonic-eq',
    'bench-precision-comp', 'bench-core-comp', 'bench-analog-warmth',
    'bench-flux-widener', 'bench-stereo-pro', 'bench-reflect-reverb',
    'bench-equinox-phaser', 'bench-velvet-tube',
  ]),
  'Flagship Hi-Fi Decks': new Set(['bench-chrome-cassette', 'bench-vinyl-platter', 'bench-quad-tubes']),
  'Geophysics & Weather': new Set(['cin3d-caldera-infrasound']),
  'Quantum & Cosmos': new Set(['cin3d-theia-impact', 'cin3d-supernova-pulsar']),
  'Astrophysics & Space': new Set(['cin3d-theia-impact', 'cin3d-supernova-pulsar']),
};

const SUITE_META_MAP = new Map();
const SUITE_TO_REALM_MAP = new Map();
for (const realm of GALLERY_REALMS) {
  for (const suite of realm.suites) {
    SUITE_META_MAP.set(suite.id, { ...suite, realmId: realm.id, realmName: realm.name });
    SUITE_TO_REALM_MAP.set(suite.id, realm);
  }
}

export function getSuiteMeta(suiteId) {
  return SUITE_META_MAP.get(suiteId) || {
    id: suiteId,
    desc: 'Curated visualizers and acoustic instruments',
    accent: '#38bdf8',
    realmId: 'other',
    realmName: 'Collection',
  };
}

export function getRealmForCategory(category) {
  return SUITE_TO_REALM_MAP.get(category) || null;
}

export function findOrphanCategories(presetCategories) {
  const virtual = new Set(['All', 'Favorites', 'Directory', 'Recent']);
  return presetCategories.filter((c) => !virtual.has(c) && !SUITE_META_MAP.has(c));
}

export const ATLAS_TIER_GROUPS = Object.freeze([
  { id: 'cinema3d', label: 'Cinema 3D Flagships', badge: '3D HDR', accent: '#ff6a2b', optIn: false },
  { id: 'webgl2', label: 'Precision 5K Shaders', badge: 'GLSL 5K', accent: '#38bdf8', optIn: false },
  { id: 'hardware', label: 'Reference Hardware Decks', badge: 'DECK', accent: '#dda050', optIn: false },
  { id: 'archive', label: 'Classic 2D Archive', badge: 'CLASSIC 2D', accent: '#94a3b8', optIn: true },
]);

export function matchesPresetCategory(preset, category, favorites = [], recents = []) {
  if (!category || category === 'All' || category === 'Directory') return true;
  if (category === 'Favorites') return favorites.includes(preset.id);
  if (category === 'Recent') return recents.includes(preset.id);
  if (category === '3D Worlds') return preset.engine === 'webgl' || preset.engine === 'cinema3d';
  if (category === 'Frutiger Aero') {
    return preset.category === 'Frutiger Aero' || preset.id.startsWith('3d-aero-');
  }
  const extra = CROSS_CATEGORY_IDS[category];
  if (extra) {
    return preset.category === category || extra.has(preset.id);
  }
  return preset.category === category;
}

export function computeSuiteCounts(allPresets, favorites = [], recents = [], { includeArchive = true } = {}) {
  const pool = includeArchive ? allPresets : allPresets.filter((p) => p.tier !== 'archive');
  const counts = {
    All: pool.length,
    Favorites: pool.filter((p) => favorites.includes(p.id)).length,
    Recent: recents.filter((id) => pool.some((p) => p.id === id)).length,
    archiveTotal: allPresets.filter((p) => p.tier === 'archive').length,
  };
  for (const realm of GALLERY_REALMS) {
    for (const suite of realm.suites) {
      let n = 0;
      for (let i = 0; i < pool.length; i++) {
        if (matchesPresetCategory(pool[i], suite.id, favorites, recents)) n++;
      }
      counts[suite.id] = n;
    }
  }
  return counts;
}

export function filterAndSortPresets(allPresets, {
  category = 'All',
  engineFilter = 'all',
  tierFilter = 'all',
  includeArchive = false,
  search = '',
  sort = 'curated',
  favorites = [],
  recents = [],
} = {}) {
  const tokens = (search || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const is3D = (p) => p.engine === 'webgl' || p.engine === 'cinema3d';
  const showArchive = includeArchive || tierFilter === 'archive';

  // Build superseded legacy set so upgraded presets cleanly deduplicate when archive is off
  const supersededIds = new Set();
  for (let i = 0; i < allPresets.length; i++) {
    if (allPresets[i].replacesId) supersededIds.add(allPresets[i].replacesId);
  }

  let items = allPresets.filter((p) => {
    if (!showArchive && p.tier === 'archive') return false;
    if (!showArchive && supersededIds.has(p.id)) return false;
    if (tierFilter === 'studio' && p.tier !== 'cinema3d' && p.tier !== 'webgl2') return false;
    if (tierFilter === 'cinema3d' && p.tier !== 'cinema3d') return false;
    if (tierFilter === 'webgl2' && p.tier !== 'webgl2') return false;
    if (tierFilter === 'hardware' && p.tier !== 'hardware') return false;
    if (tierFilter === 'archive' && p.tier !== 'archive') return false;

    // When searching from Directory view, search across ALL active presets automatically
    const effectiveCat = (category === 'Directory' && tokens.length > 0) ? 'All' : category;
    if (!matchesPresetCategory(p, effectiveCat, favorites, recents)) return false;
    if (engineFilter === 'webgl' && !is3D(p)) return false;
    if (engineFilter === 'cinema3d' && p.engine !== 'cinema3d') return false;
    if (engineFilter === 'canvas' && is3D(p)) return false;

    if (tokens.length > 0) {
      const realm = getRealmForCategory(p.category);
      const engTokens = p.engine === 'cinema3d'
        ? '3d cinema3d threejs hdr pbr webgl shader 3d hdr'
        : (p.engine === 'webgl' ? '3d webgl shader glsl 5k' : '2d canvas deck');
      const alias = PRESET_SEARCH_ALIASES[p.id] || '';
      const hay = `${p.name} ${p.tag || ''} ${p.category} ${p.id} ${p.engineBadge || ''} ${p.tier || ''} ${alias} ${engTokens} ${realm ? realm.name : ''}`.toLowerCase();
      for (let i = 0; i < tokens.length; i++) {
        if (!hay.includes(tokens[i])) return false;
      }
    }
    return true;
  });

  if (tokens.length > 0 && sort === 'curated') {
    // Pin upgraded Cinema 3D flagships #1 over legacy/shader counterparts on search
    items = items.slice().sort((a, b) => {
      const ra = TIER_SORT_RANK[a.tier] ?? 9;
      const rb = TIER_SORT_RANK[b.tier] ?? 9;
      if (ra !== rb) return ra - rb;
      return (b.qualityScore || 0) - (a.qualityScore || 0);
    });
  } else if (category === 'Recent' && sort === 'curated') {
    const order = new Map(recents.map((id, idx) => [id, idx]));
    items = items.slice().sort((a, b) => (order.get(a.id) ?? 9999) - (order.get(b.id) ?? 9999));
  } else if (sort === 'curated') {
    items = items.slice().sort((a, b) => {
      const ra = TIER_SORT_RANK[a.tier] ?? 9;
      const rb = TIER_SORT_RANK[b.tier] ?? 9;
      if (ra !== rb) return ra - rb;
      return 0;
    });
  } else if (sort === 'az') {
    items = items.slice().sort((a, b) => a.name.localeCompare(b.name));
  } else if (sort === 'za') {
    items = items.slice().sort((a, b) => b.name.localeCompare(a.name));
  } else if (sort === '3d-first') {
    items = items.slice().sort((a, b) => (is3D(b) ? 1 : 0) - (is3D(a) ? 1 : 0));
  } else if (sort === '2d-first') {
    items = items.slice().sort((a, b) => (is3D(a) ? 1 : 0) - (is3D(b) ? 1 : 0));
  } else if (sort === 'favorites-first') {
    const favSet = new Set(favorites);
    items = items.slice().sort((a, b) => (favSet.has(b.id) ? 1 : 0) - (favSet.has(a.id) ? 1 : 0));
  }

  return items;
}
