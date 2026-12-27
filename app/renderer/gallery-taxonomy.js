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
        desc: '23 Three.js HDR kinetic instruments, CQT harmonic orrery, caustic prism, sound-art masterworks (Ikeda, Henke, Vogel), Mach-diamond plume & Sony turntable',
        accent: '#ff7838',
      },
      {
        id: 'Optical Matrix & Diffuser Light',
        desc: '5K volumetric dot-matrix, moire interference & prismatic fluted glass diffuser shaders',
        accent: '#c084fc',
      },
      {
        id: 'Topographical Atlas',
        desc: 'Hidden-line occluded 3D DEM hypsometric contours & range-gated LiDAR terrain relief',
        accent: '#d9b982',
      },
      {
        id: 'Spectrometers & Lab Instruments',
        desc: '64-band ISO mastering RTA, RF DPX, 110 GHz eye-diagram, VNA Smith chart & dual-FFT transfer coherence lab',
        accent: '#22d3ee',
      },
      {
        id: 'Holographic & Kinetic Light',
        desc: 'Continuous 60–240 Hz volumetric helix strand ribbon & kinetic studio light sculpture',
        accent: '#60a5fa',
      },
    ],
  },
  {
    id: 'hifi',
    name: 'Hi-Fi & Car Audio Decks',
    shortName: 'Hi-Fi & Auto',
    accent: '#dda050',
    suites: [
      {
        id: 'Hardware Decks',
        desc: 'Machined anodized aluminum faceplates, 909ES / SEQ-333ES dual-chassis stack, STR-D2020 control center, rosewood cheeks & split-anode VFD meters',
        accent: '#dda050',
      },
      {
        id: 'Flagship Hi-Fi Decks',
        desc: 'Reference audiophile transports, DACs & studio control decks',
        accent: '#eab308',
      },
      {
        id: 'Car Audio & EQs',
        desc: 'Classic single-DIN & double-DIN OEL, VFD & Alpine 7909 pull-out reference head units',
        accent: '#38bdf8',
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
        desc: 'Interactive Dynamic M/S mastering equalizer & analyzer console',
        accent: '#10b981',
      },
      {
        id: 'Mastering',
        desc: 'ITU-R BS.1770 loudness radar, true-peak ballistics & goniometer',
        accent: '#2dd4bf',
      },
    ],
  },
];

// Explicit cross-engine companion presets so browsing a thematic suite also surfaces its active 3D/reference counterpart
const CROSS_CATEGORY_IDS = {};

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
  const showArchive = false; void includeArchive;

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
