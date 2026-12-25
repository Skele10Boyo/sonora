// Sonora — Pure Directory Mode Metadata, Tiering, Ranking & Layout Math
// Zero DOM dependencies so all 6 directory experiences are deterministic and unit-tested.

import { GALLERY_REALMS, getRealmForCategory, getSuiteMeta } from './gallery-taxonomy.js';
import {
  TIER_CINEMA3D,
  TIER_WEBGL2,
  TIER_HARDWARE,
  TIER_ARCHIVE,
  TIER_BADGES,
  TIER_SORT_RANK,
  PRESET_SEARCH_ALIASES,
  isArchivedPreset,
} from './catalog-tiers.js';

export const DIRECTORY_MODES = [
  {
    id: 'constellation',
    name: 'Visual Constellation Atlas',
    shortName: 'Constellation',
    desc: '2D spatial star-chart plotting active Studio 3D, 5K shaders, and Hardware Decks in glowing named realms.',
  },
  {
    id: 'cinema',
    name: 'Cinema Spotlight & Cover-Flow Vault',
    shortName: 'Cinema Vault',
    desc: 'Wide live audition stage anchored on Cinema 3D HDR & 5K shader hero cards with an angled cover-flow deck.',
  },
  {
    id: 'splitdeck',
    name: 'Command Palette & Live Split-Deck',
    shortName: 'Split-Deck',
    desc: 'Instant search with tier filter chips (All Studio, 3D HDR, GLSL 5K, Hardware), color swatches & Similar Vibes.',
  },
  {
    id: 'mooddial',
    name: 'Tactile Studio Mood Dial & Vibe Pad',
    shortName: 'Mood Dial',
    desc: 'Hardware rotary Realm Selector and 2D XY Vibe Pad curating a focused 3×3 grid of flagship matches.',
  },
  {
    id: 'editorial',
    name: 'Editorial Contact Sheet & Floating Jump Bar',
    shortName: 'Editorial Sheet',
    desc: 'Curated Studio, Hardware Decks & opt-in Archive chapter strips with top lens tabs and quick-jump dock.',
  },
  {
    id: 'atlas',
    name: 'Classic Two-Pane Atlas',
    shortName: 'Classic Atlas',
    desc: 'Tier-organized suite tree sidebar (Cinema 3D, 5K Shaders, Hardware Decks & opt-in Archive) with grid/list views.',
  },
];

export const DEFAULT_DIRECTORY_MODE = 'editorial';

export const VALID_DIRECTORY_MODE_IDS = new Set(DIRECTORY_MODES.map((m) => m.id));

export function normalizeDirectoryMode(modeId) {
  return VALID_DIRECTORY_MODE_IDS.has(modeId) ? modeId : DEFAULT_DIRECTORY_MODE;
}

// 6 glowing nebulae used by Concept 1 (Constellation Atlas) & Concept 4 (Mood Dial)
export const CONSTELLATION_NEBULAE = [
  {
    id: 'hifi',
    name: 'Hi-Fi Hardware',
    tone: 'Warm Amber Gold',
    accent: '#e5b96e',
    cx: 0.18,
    cy: 0.28,
    realmIds: ['hifi'],
  },
  {
    id: 'worlds3d',
    name: '3D Worlds',
    tone: 'Deep Emerald Teal',
    accent: '#2dd4bf',
    cx: 0.50,
    cy: 0.26,
    realmIds: ['worlds3d', 'featured'],
  },
  {
    id: 'aerospace',
    name: 'Aerospace & Lab',
    tone: 'Ice Blue',
    accent: '#60a5fa',
    cx: 0.82,
    cy: 0.28,
    realmIds: ['science'],
  },
  {
    id: 'retro',
    name: 'Retro OS',
    tone: 'Cobalt Blue',
    accent: '#818cf8',
    cx: 0.18,
    cy: 0.72,
    realmIds: ['retro-os'],
  },
  {
    id: 'organic',
    name: 'Organic & Bio',
    tone: 'Jade Green',
    accent: '#34d399',
    cx: 0.50,
    cy: 0.74,
    realmIds: ['fine-art'],
  },
  {
    id: 'mastering',
    name: 'Mastering DSP',
    tone: 'Burnished Copper',
    accent: '#fb923c',
    cx: 0.82,
    cy: 0.72,
    realmIds: ['audio-eng'],
  },
];

// Curated shelves used by Concept 2 (Cinema Spotlight & Cover-Flow Vault)
// Anchors on Studio (cinema3d + webgl2) first, followed by Hardware Decks, Optical/Fluid 5K, 3D Worlds, and opt-in Classic Archive.
export const CINEMA_SHELVES = [
  { id: 'studio', name: 'Studio 3D & 5K', tiers: [TIER_CINEMA3D, TIER_WEBGL2] },
  { id: 'hardware', name: 'Hardware Decks', tiers: [TIER_HARDWARE] },
  { id: 'featured5k', name: 'Optical & Topo 5K', realmIds: ['featured'], tiers: [TIER_CINEMA3D, TIER_WEBGL2] },
  { id: 'worlds3d', name: '3D Worlds', realmIds: ['worlds3d'], tiers: [TIER_CINEMA3D, TIER_WEBGL2] },
  { id: 'archive', name: 'Classic 2D Archive', tiers: [TIER_ARCHIVE], optIn: true },
];

// Top-level curated lenses for Concept 5 (Editorial Contact Sheet) and unified browsing
export const EDITORIAL_LENSES = [
  {
    id: 'studio',
    name: 'Studio',
    desc: 'Cinema 3D Flagships & Precision 5K Shaders',
    tiers: [TIER_CINEMA3D, TIER_WEBGL2],
    realmIds: ['featured', 'worlds3d'],
    optIn: false,
  },
  {
    id: 'hardware',
    name: 'Hardware Decks',
    desc: 'Reference Vintage Hi-Fi, Mastering EQs, VFD Analyzers & Lab Spectrometers',
    tiers: [TIER_HARDWARE],
    realmIds: ['hifi', 'audio-eng', 'science'],
    optIn: false,
  },
  {
    id: 'archive',
    name: 'Classic Archive',
    desc: 'Legacy 2D Canvas scenes & archival visuals (opt-in)',
    tiers: [TIER_ARCHIVE],
    realmIds: ['retro-os', 'fine-art', 'science'],
    optIn: true,
  },
];

// Tier filter chips for Concept 3 (Command Palette & Live Split-Deck)
export const SPLIT_DECK_TIER_CHIPS = [
  { id: 'studio', label: 'All Studio' },
  { id: 'cinema3d', label: '3D HDR' },
  { id: 'webgl2', label: 'GLSL 5K' },
  { id: 'hardware', label: 'Hardware' },
  { id: 'archive', label: '+ Classic Archive' },
];

// 5 color mood swatches for Concept 3 (Command Palette & Live Split-Deck)
export const COLOR_MOOD_SWATCHES = [
  { id: 'amber', label: 'Warm Amber & Gold', hex: '#f59e0b' },
  { id: 'cyan', label: 'Glacier Cyan & Blue', hex: '#38bdf8' },
  { id: 'emerald', label: 'Biolum Emerald', hex: '#10b981' },
  { id: 'crimson', label: 'Solaris Rose & Red', hex: '#f43f5e' },
  { id: 'mono', label: 'Obsidian Monochrome', hex: '#cbd5e1' },
];

// 7 rotary dial stops for Concept 4 (Tactile Studio Mood Dial)
export const MOOD_DIAL_STOPS = [
  { id: 'all', label: 'All Studio', angle: -135 },
  { id: 'worlds3d', label: '3D Worlds', angle: -90 },
  { id: 'mastering', label: 'Mastering', angle: -45 },
  { id: 'aerospace', label: 'Lab & Specs', angle: 0 },
  { id: 'hifi', label: 'Hi-Fi Decks', angle: 45 },
  { id: 'organic', label: 'Organic', angle: 90 },
  { id: 'retro', label: 'Archive OS', angle: 135 },
];

function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h / 4294967295;
}

export function hexToHsl(hex) {
  const clean = String(hex || '').trim().replace(/^#/, '');
  let r = 56, g = 189, b = 248;
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    r = parseInt(clean.slice(0, 2), 16);
    g = parseInt(clean.slice(2, 4), 16);
    b = parseInt(clean.slice(4, 6), 16);
  } else if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    r = parseInt(clean[0] + clean[0], 16);
    g = parseInt(clean[1] + clean[1], 16);
    b = parseInt(clean[2] + clean[2], 16);
  }
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (d > 1e-5) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s, l };
}

export function classifyColorFamily(hex) {
  const { h, s } = hexToHsl(hex);
  if (s < 0.16) return 'mono';
  if (h >= 20 && h < 72) return 'amber';
  if (h >= 72 && h < 168) return 'emerald';
  if (h >= 168 && h < 268) return 'cyan';
  return 'crimson';
}

export function mapRealmIdToNebulaId(realmId, category) {
  if (category === 'Cinema 3D Showcase') return 'worlds3d';
  if (category === 'Spectrometers & Lab Instruments') return 'aerospace';
  if (category === 'Optical Matrix & Diffuser Light') return 'worlds3d';
  if (category === 'Topographical Atlas') return 'worlds3d';
  if (category === 'Holographic & Kinetic Light') return 'worlds3d';
  if (category === '4K Fluid Horizons' || category === 'Cinematic Realms') return 'worlds3d';
  if (realmId === 'hifi') return 'hifi';
  if (realmId === 'audio-eng') return 'mastering';
  if (realmId === 'science') return 'aerospace';
  if (realmId === 'retro-os') return 'retro';
  if (realmId === 'fine-art') return 'organic';
  return 'worlds3d';
}

export function enrichPresetDirectoryMeta(preset) {
  const realm = getRealmForCategory(preset.category);
  const realmId = realm ? realm.id : 'worlds3d';
  const suiteMeta = getSuiteMeta(preset.category);
  const accent = preset.accent || suiteMeta.accent || '#38bdf8';
  const colorFamily = classifyColorFamily(accent);
  const nebulaId = mapRealmIdToNebulaId(realmId, preset.category);
  const text = `${preset.name || ''} ${preset.tag || ''} ${preset.category || ''}`.toLowerCase();

  const tier = preset.tier || (preset.engine === 'cinema3d' ? TIER_CINEMA3D : preset.engine === 'webgl' ? TIER_WEBGL2 : TIER_ARCHIVE);
  const engineBadge = preset.engineBadge || TIER_BADGES[tier] || 'CLASSIC 2D';
  const qualityScore = typeof preset.qualityScore === 'number' ? preset.qualityScore : 7.0;
  const physicalScaleTier = preset.physicalScaleTier || 3;
  const isArchived = tier === TIER_ARCHIVE;

  let warmth = 0.5;
  if (colorFamily === 'amber') warmth -= 0.28;
  else if (colorFamily === 'crimson') warmth -= 0.14;
  else if (colorFamily === 'cyan') warmth += 0.26;
  else if (colorFamily === 'emerald') warmth += 0.10;

  if (/(tube|analog|vu|brass|gold|walnut|rosewood|cassette|vinyl|tape|warm|amber|vintage|ukiyo|sunset|outboard|mcintosh|marantz|pultec)/.test(text)) {
    warmth -= 0.24;
  }
  if (/(quantum|cyber|laser|sci-fi|holo|stealth|radar|aero|glacier|ice|neon|plasma|nebula|orbit|space|lidar|terminal|crt|matrix)/.test(text)) {
    warmth += 0.24;
  }
  const jitterW = (hashString(`${preset.id}:w`) - 0.5) * 0.12;
  warmth = Math.max(0.04, Math.min(0.96, warmth + jitterW));

  const is3D = preset.engine === 'webgl' || preset.engine === 'cinema3d';
  let density = preset.engine === 'cinema3d' ? 0.86 : (preset.engine === 'webgl' ? 0.72 : 0.44);
  if (/(minimal|clean|hairline|single|pure|mono|line|wave|scope|lissajous|calm|silk|zen|editorial)/.test(text)) {
    density -= 0.24;
  }
  if (/(3d|nebula|cockpit|matrix|multi|rack|complex|fractal|mandel|swarm|city|orchestra|symphony|dense|telemetry|spectrometer|dashboard)/.test(text)) {
    density += 0.22;
  }
  const jitterD = (hashString(`${preset.id}:d`) - 0.5) * 0.14;
  density = Math.max(0.04, Math.min(0.96, density + jitterD));

  const isHardware = tier === TIER_HARDWARE || realmId === 'hifi' || realmId === 'audio-eng' ||
    /(deck|amp|meter|vu|eq|rack|console|synth|eurorack|cockpit|receiver|tuner|tape|turntable|hardware|oscilloscope|spectrometer)/.test(text);

  const vibes = new Set();
  if (warmth <= 0.48) vibes.add('warm');
  if (warmth >= 0.52) vibes.add('cool');
  if (density <= 0.46) vibes.add('minimal');
  if (isHardware) vibes.add('hardware');

  const alias = PRESET_SEARCH_ALIASES[preset.id] || '';

  return {
    id: preset.id,
    preset,
    tier,
    engineBadge,
    qualityScore,
    physicalScaleTier,
    replacesId: preset.replacesId || null,
    isArchived,
    realmId,
    realmName: realm ? realm.name : 'Collection',
    nebulaId,
    accent,
    colorFamily,
    warmth,
    density,
    isHardware,
    vibes: Array.from(vibes),
    searchHay: `${preset.name} ${preset.tag || ''} ${preset.category} ${preset.id} ${engineBadge} ${tier} ${alias} ${realm ? realm.name : ''} ${colorFamily} ${Array.from(vibes).join(' ')} ${preset.engine === 'cinema3d' ? '3d cinema3d threejs hdr webgl' : (is3D ? '3d webgl glsl 5k' : '2d canvas')}`.toLowerCase(),
  };
}

export function buildDirectoryIndex(allPresets) {
  const items = allPresets.map(enrichPresetDirectoryMeta);
  const byId = new Map(items.map((m) => [m.id, m]));
  const archiveCount = items.filter((m) => m.isArchived).length;
  return { items, byId, archiveCount };
}

function compareByTierAndQuality(a, b) {
  const ra = TIER_SORT_RANK[a.tier] ?? 9;
  const rb = TIER_SORT_RANK[b.tier] ?? 9;
  if (ra !== rb) return ra - rb;
  if (b.qualityScore !== a.qualityScore) return b.qualityScore - a.qualityScore;
  return 0;
}

// Concept 1: Deterministic constellation layout — plots ONLY active non-archived presets by default
export function computeConstellationNodes(indexedItems, {
  moodFilter = 'all',
  query = '',
  focusedNebulaId = null,
  includeArchive = false,
} = {}) {
  const qTokens = (query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);

  const matchesItem = (m) => {
    if (!includeArchive && m.isArchived) return false;
    if (moodFilter && moodFilter !== 'all') {
      if (moodFilter === 'warm' && m.warmth > 0.52) return false;
      else if (moodFilter === 'kinetic3d' && m.preset.engine !== 'webgl' && m.preset.engine !== 'cinema3d') return false;
      else if (moodFilter === 'lab' && m.nebulaId !== 'aerospace') return false;
      else if (moodFilter === 'retro' && m.nebulaId !== 'retro') return false;
      else if (moodFilter === 'organic' && m.nebulaId !== 'organic') return false;
      else if (moodFilter === 'mastering' && m.nebulaId !== 'mastering') return false;
      else if (moodFilter === 'studio' && m.tier !== TIER_CINEMA3D && m.tier !== TIER_WEBGL2) return false;
      else if (moodFilter === 'hardware' && m.tier !== TIER_HARDWARE && !(m.preset.featuredInHardware && m.tier !== TIER_ARCHIVE)) return false;
    }
    if (qTokens.length > 0) {
      for (let i = 0; i < qTokens.length; i++) {
        if (!m.searchHay.includes(qTokens[i])) return false;
      }
    }
    return true;
  };

  const filtered = indexedItems.filter(matchesItem).sort(compareByTierAndQuality);

  if (focusedNebulaId) {
    const neb = CONSTELLATION_NEBULAE.find((n) => n.id === focusedNebulaId) || CONSTELLATION_NEBULAE[0];
    const nebItems = filtered.filter((m) => m.nebulaId === neb.id);
    const nodes = nebItems.map((m, i) => {
      const ring = i % 3;
      const ringCount = Math.ceil((nebItems.length - ring) / 3);
      const posInRing = Math.floor(i / 3);
      const angle = (posInRing / Math.max(1, ringCount)) * Math.PI * 2 - Math.PI / 2 + ring * 0.31;
      const radiusX = 0.16 + ring * 0.115;
      const radiusY = 0.19 + ring * 0.11;
      return {
        meta: m,
        nebulaId: neb.id,
        x: Math.max(0.06, Math.min(0.94, 0.5 + Math.cos(angle) * radiusX)),
        y: Math.max(0.10, Math.min(0.90, 0.5 + Math.sin(angle) * radiusY)),
        size: m.tier === TIER_CINEMA3D ? 1.35 : (ring === 0 ? 1.15 : ring === 1 ? 0.95 : 0.82),
      };
    });
    return { nebulae: [{ ...neb, count: nebItems.length }], nodes, totalMatched: nebItems.length };
  }

  // Overview mode: plot ONLY nebulae that contain active presets (hides empty archive-only clusters cleanly!)
  const nodes = [];
  const countsByNebula = {};
  const activeNebulae = [];

  for (const neb of CONSTELLATION_NEBULAE) {
    const nebItems = filtered.filter((m) => m.nebulaId === neb.id);
    countsByNebula[neb.id] = nebItems.length;
    if (nebItems.length === 0 && !includeArchive) continue;
    activeNebulae.push(neb);
  }

  // Re-distribute coordinates gently when fewer than 6 nebulae are populated so the star-chart stays balanced
  const positioned = activeNebulae.map((neb, idx) => {
    if (activeNebulae.length === 6) return { ...neb };
    const cols = Math.min(3, activeNebulae.length);
    const rows = Math.ceil(activeNebulae.length / cols);
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cx = cols === 1 ? 0.5 : (0.20 + (col / (cols - 1)) * 0.60);
    const cy = rows === 1 ? 0.5 : (0.29 + (row / (rows - 1)) * 0.42);
    return { ...neb, cx, cy };
  });

  for (const neb of positioned) {
    const nebItems = filtered.filter((m) => m.nebulaId === neb.id);
    const maxStars = Math.min(nebItems.length, 24);
    const step = maxStars > 0 ? nebItems.length / maxStars : 1;
    for (let s = 0; s < maxStars; s++) {
      // Pin Cinema 3D stars explicitly in the inner hero slots
      const idx = s < 3 && nebItems[s]?.tier === TIER_CINEMA3D
        ? s
        : Math.min(nebItems.length - 1, Math.floor(s * step));
      const m = nebItems[idx];
      const ring = s % 2;
      const idxInRing = Math.floor(s / 2);
      const countInRing = Math.ceil((maxStars - ring) / 2);
      const angle = (idxInRing / Math.max(1, countInRing)) * Math.PI * 2 + ring * 0.26 + hashString(m.id) * 0.18;
      const rx = ring === 0 ? 0.082 : 0.112;
      const ry = ring === 0 ? 0.118 : 0.158;
      nodes.push({
        meta: m,
        nebulaId: neb.id,
        x: Math.max(0.03, Math.min(0.97, neb.cx + Math.cos(angle) * rx)),
        y: Math.max(0.06, Math.min(0.94, neb.cy + Math.sin(angle) * ry)),
        size: m.tier === TIER_CINEMA3D ? 1.30 : (ring === 0 ? 1.05 : 0.85),
      });
    }
  }

  return {
    nebulae: positioned.map((n) => ({ ...n, count: countsByNebula[n.id] || 0 })),
    nodes,
    totalMatched: filtered.length,
  };
}

// Concept 2: Cinema Spotlight & Cover-Flow Vault — anchors on cinema3d & webgl2 hero cards first, zero archive leakage
export function getCinemaShelfPresets(indexedItems, shelfId = 'studio', query = '', { includeArchive = false } = {}) {
  const shelf = CINEMA_SHELVES.find((s) => s.id === shelfId) || CINEMA_SHELVES[0];
  const allowArchive = includeArchive || shelf.id === 'archive';
  const tierSet = shelf.tiers ? new Set(shelf.tiers) : null;
  const realmSet = shelf.realmIds ? new Set(shelf.realmIds) : null;
  const qTokens = (query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);

  const items = indexedItems.filter((m) => {
    if (!allowArchive && m.isArchived) return false;
    if (qTokens.length === 0) {
      if (tierSet) {
        const allowFeaturedHw = shelf.id === 'hardware' && Boolean(m.preset.featuredInHardware) && m.tier !== TIER_ARCHIVE;
        if (!tierSet.has(m.tier) && !allowFeaturedHw) return false;
      }
      if (realmSet && !realmSet.has(m.realmId)) return false;
    }
    for (let i = 0; i < qTokens.length; i++) {
      if (!m.searchHay.includes(qTokens[i])) return false;
    }
    return true;
  });

  // Anchor Cinema 3D HDR flagships first, then highest-quality 5K shaders / Hardware Decks
  return items.slice().sort(compareByTierAndQuality);
}

// Concept 3: Command Palette & Live Split-Deck — tier filter chips + replacesId deduplication + Cinema 3D #1 ranking
export function filterSplitDeckPresets(indexedItems, {
  query = '',
  search = '',
  tier = 'studio',
  engine = 'all',
  vibe = 'all',
  colorFamily = 'all',
  includeArchive = false,
} = {}) {
  const qTokens = (query || search || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const showArchive = includeArchive || tier === 'archive';

  // Build superseded legacy set from upgrades present in catalog
  const supersededIds = new Set();
  for (let i = 0; i < indexedItems.length; i++) {
    if (indexedItems[i].replacesId) supersededIds.add(indexedItems[i].replacesId);
  }

  const matched = indexedItems.filter((m) => {
    if (!showArchive && m.isArchived) return false;
    if (!showArchive && supersededIds.has(m.id)) return false;

    if (tier === 'cinema3d' && m.tier !== TIER_CINEMA3D) return false;
    else if (tier === 'webgl2' && m.tier !== TIER_WEBGL2) return false;
    else if (tier === 'hardware' && m.tier !== TIER_HARDWARE && !(m.preset.featuredInHardware && m.tier !== TIER_ARCHIVE)) return false;
    else if (tier === 'archive' && m.tier !== TIER_ARCHIVE) return false;
    // 'studio' or 'all' includes all non-archived tiers (or all tiers if includeArchive is true)

    if (engine === '2d' && (m.preset.engine === 'webgl' || m.preset.engine === 'cinema3d')) return false;
    if (engine === '3d' && m.preset.engine !== 'webgl' && m.preset.engine !== 'cinema3d') return false;
    if (vibe !== 'all' && !m.vibes.includes(vibe)) return false;
    if (colorFamily !== 'all' && m.colorFamily !== colorFamily) return false;
    for (let i = 0; i < qTokens.length; i++) {
      if (!m.searchHay.includes(qTokens[i])) return false;
    }
    return true;
  });

  return matched.slice().sort(compareByTierAndQuality);
}

export function findSimilarVibes(targetMeta, indexedItems, limit = 4, { includeArchive = false } = {}) {
  if (!targetMeta) return [];
  const scored = [];
  for (let i = 0; i < indexedItems.length; i++) {
    const m = indexedItems[i];
    if (m.id === targetMeta.id) continue;
    if (!includeArchive && m.isArchived) continue;
    let dist = Math.hypot(m.density - targetMeta.density, m.warmth - targetMeta.warmth);
    if (m.preset.category === targetMeta.preset.category) dist -= 0.18;
    else if (m.nebulaId === targetMeta.nebulaId) dist -= 0.12;
    if (m.colorFamily === targetMeta.colorFamily) dist -= 0.10;
    if (m.preset.engine === targetMeta.preset.engine) dist -= 0.05;
    if (m.tier === TIER_CINEMA3D) dist -= 0.08;
    scored.push({ meta: m, dist });
  }
  scored.sort((a, b) => a.dist - b.dist);
  return scored.slice(0, limit).map((s) => s.meta);
}

// Concept 4: Tactile Studio Mood Dial & XY Vibe Pad — strictly excludes archive by default
export function scoreVibePadMatches(indexedItems, {
  dialRealmId = 'all',
  x = 0.5, // 0 = Minimal, 1 = Dense
  y = 0.5, // 0 = Warm Analog, 1 = Cool Sci-Fi
  shufflePage = 0,
  limit = 9,
  includeArchive = false,
} = {}) {
  const clampedX = Math.max(0, Math.min(1, Number(x) || 0));
  const clampedY = Math.max(0, Math.min(1, Number(y) || 0));

  const nonArchived = includeArchive ? indexedItems : indexedItems.filter((m) => !m.isArchived);
  let pool = dialRealmId && dialRealmId !== 'all'
    ? nonArchived.filter((m) => m.nebulaId === dialRealmId)
    : nonArchived;

  // If a realm stop has 0 non-archived items (e.g. Retro OS when Archive is off), fall back cleanly to non-archived pool
  if (pool.length === 0 && !includeArchive) {
    pool = nonArchived;
  }

  const ranked = pool
    .map((m) => ({
      meta: m,
      dist: Math.hypot(m.density - clampedX, m.warmth - clampedY) - (m.tier === TIER_CINEMA3D ? 0.06 : 0),
    }))
    .sort((a, b) => a.dist - b.dist);

  if (ranked.length === 0) return { items: [], totalPool: 0, page: 0, totalPages: 0 };

  const totalPages = Math.max(1, Math.ceil(ranked.length / limit));
  const safePage = ((Math.floor(shufflePage) % totalPages) + totalPages) % totalPages;
  const start = safePage * limit;
  let slice = ranked.slice(start, start + limit).map((r) => r.meta);

  if (slice.length < limit && ranked.length >= limit) {
    const seen = new Set(slice.map((m) => m.id));
    for (let i = 0; i < ranked.length && slice.length < limit; i++) {
      if (!seen.has(ranked[i].meta.id)) {
        seen.add(ranked[i].meta.id);
        slice.push(ranked[i].meta);
      }
    }
  }

  return {
    items: slice,
    totalPool: ranked.length,
    page: safePage,
    totalPages,
  };
}

// Concept 5: Editorial Contact Sheet horizontal chapter strips
// Default lens = 'studio' starting with "Cinema 3D Flagships", "Precision 5K Shaders",
// plus dedicated "Hardware Decks" lens ("Reference Hardware Decks") and opt-in "Classic 2D Archive".
export function buildEditorialChapters(indexedItems, lensId = 'studio', query = '', { includeArchive = false } = {}) {
  const qTokens = (query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const showArchive = includeArchive || lensId === 'archive';

  const supersededIds = new Set();
  for (let i = 0; i < indexedItems.length; i++) {
    if (indexedItems[i].replacesId) supersededIds.add(indexedItems[i].replacesId);
  }

  if (qTokens.length > 0) {
    const matches = indexedItems
      .filter((m) => {
        if (!showArchive && (m.isArchived || supersededIds.has(m.id))) return false;
        for (let i = 0; i < qTokens.length; i++) {
          if (!m.searchHay.includes(qTokens[i])) return false;
        }
        return true;
      })
      .sort(compareByTierAndQuality);

    const byCat = new Map();
    for (const m of matches) {
      if (!byCat.has(m.preset.category)) byCat.set(m.preset.category, []);
      byCat.get(m.preset.category).push(m);
    }
    return Array.from(byCat.entries()).map(([cat, items]) => {
      const meta = getSuiteMeta(cat);
      return {
        id: cat,
        title: cat,
        desc: meta.desc,
        accent: meta.accent,
        tier: items[0]?.tier || TIER_WEBGL2,
        items,
      };
    });
  }

  const chapters = [];

  if (lensId === 'studio' || lensId === 'featured') {
    // Chapter 1: Cinema 3D Flagships (always pinned first!)
    const cinemaItems = indexedItems.filter((m) => m.tier === TIER_CINEMA3D);
    if (cinemaItems.length > 0) {
      chapters.push({
        id: 'Cinema 3D Flagships',
        title: 'Cinema 3D Flagships',
        desc: 'High-speed Three.js WebGL2 HDR kinetic instruments, volumetric laser rigs, analytical Chladni plates & reference CRT oscilloscopes.',
        accent: '#ff6a2b',
        tier: TIER_CINEMA3D,
        items: cinemaItems,
      });
    }

    // Chapter 2+: Precision 5K Shaders grouped by flagship GLSL suites
    const webglSuiteOrder = [
      { id: 'Optical Matrix & Diffuser Light', title: 'Precision 5K Shaders · Optical Matrix & Diffuser Light' },
      { id: 'Topographical Atlas', title: 'Precision 5K Shaders · Topographical Atlas' },
      { id: 'Holographic & Kinetic Light', title: 'Holographic & Kinetic Light 5K' },
      { id: '4K Fluid Horizons', title: '4K Fluid Horizons' },
      { id: '3D Worlds', title: 'Raymarched 3D Worlds' },
      { id: 'PlayStation Visualizers', title: 'PlayStation 5K Visualizers' },
      { id: 'PlayStation Backgrounds', title: 'PlayStation Wave & System Backdrops' },
      { id: 'Fractal Geometry', title: 'Fractal Geometry 5K' },
    ];
    const coveredWebgl = new Set();
    for (const entry of webglSuiteOrder) {
      const items = indexedItems.filter((m) => m.tier === TIER_WEBGL2 && m.preset.category === entry.id);
      if (items.length === 0) continue;
      items.forEach((m) => coveredWebgl.add(m.id));
      const meta = getSuiteMeta(entry.id);
      chapters.push({
        id: entry.id,
        title: entry.title,
        desc: meta.desc,
        accent: meta.accent,
        tier: TIER_WEBGL2,
        items,
      });
    }
    const extraWebgl = indexedItems.filter((m) => m.tier === TIER_WEBGL2 && !coveredWebgl.has(m.id));
    if (extraWebgl.length > 0) {
      chapters.push({
        id: 'Bespoke 5K Shader Editions',
        title: 'Bespoke 5K Shader Editions',
        desc: 'Special-edition WebGL2 showcase visuals across automotive, marine, kinetic & op-art suites.',
        accent: '#38bdf8',
        tier: TIER_WEBGL2,
        items: extraWebgl,
      });
    }

    // Quick curated strip of Reference Hardware Decks at bottom of Studio lens
    const topHardware = indexedItems
      .filter((m) => m.tier === TIER_HARDWARE)
      .sort((a, b) => b.qualityScore - a.qualityScore)
      .slice(0, 14);
    if (topHardware.length > 0) {
      chapters.push({
        id: 'Reference Hardware Decks',
        title: 'Reference Hardware Decks',
        desc: 'Flagship vintage Sony & Alpine decks, mastering EQs, VFD analyzers, and precision lab spectrometers.',
        accent: '#dda050',
        tier: TIER_HARDWARE,
        items: topHardware,
      });
    }

    // Opt-in collapsed Classic 2D Archive section only when Archive is toggled on
    if (includeArchive) {
      const archItems = indexedItems.filter((m) => m.tier === TIER_ARCHIVE);
      if (archItems.length > 0) {
        chapters.push({
          id: 'Classic 2D Archive',
          title: `Classic 2D Archive (${archItems.length})`,
          desc: 'Legacy Canvas 2D environments and classic visualizers preserved for archival playback and future Cinema 3D rebuilds.',
          accent: '#94a3b8',
          tier: TIER_ARCHIVE,
          collapsible: true,
          items: archItems,
        });
      }
    }
    return chapters;
  }

  if (lensId === 'hardware') {
    // Pin Reference CRT Oscilloscopes and Reference 3D HDR Studio Decks at the very top of Hardware Decks!
    const featuredScopes = indexedItems
      .filter((m) => Boolean(m.preset.featuredInHardware) && m.tier !== TIER_ARCHIVE && m.preset.suite === 'Reference CRT Oscilloscopes')
      .sort(compareByTierAndQuality);
    if (featuredScopes.length > 0) {
      chapters.push({
        id: 'Reference CRT Oscilloscopes',
        title: 'Reference CRT Oscilloscopes · 3D HDR',
        desc: 'Physically replicated 3D HDR analog laboratory, Hi-Fi & broadcast CRT oscilloscopes with GPU electron-beam persistence (P31, P1, P7 cascade, P11).',
        accent: '#2ef598',
        tier: TIER_CINEMA3D,
        items: featuredScopes,
      });
    }

    const featuredStudioDecks = indexedItems
      .filter((m) => Boolean(m.preset.featuredInHardware) && m.tier !== TIER_ARCHIVE && m.preset.suite !== 'Reference CRT Oscilloscopes')
      .sort(compareByTierAndQuality);
    if (featuredStudioDecks.length > 0) {
      chapters.push({
        id: 'Reference Studio Decks',
        title: 'Reference Studio Decks · 3D HDR',
        desc: 'Interactive 3D HDR audiophile reference decks with tactile controls and physical PBR finishes.',
        accent: '#ff6e28',
        tier: TIER_CINEMA3D,
        items: featuredStudioDecks,
      });
    }

    const hwOrder = [
      'Hardware Decks',
      'Flagship Hi-Fi Decks',
      'Car Audio & EQs',
      'Mastering Equalizers',
      'Mastering',
      'Spectrometers & Lab Instruments',
      'Studio Benchmark Suite',
      'Stereo & Scope',
      'Spectrum',
      'Modular Synth & Eurorack',
      'Spectrum Circuitry',
      'Next-Gen DSP',
    ];
    for (const suiteId of hwOrder) {
      const items = indexedItems.filter((m) => m.tier === TIER_HARDWARE && m.preset.category === suiteId);
      if (items.length === 0) continue;
      const meta = getSuiteMeta(suiteId);
      chapters.push({
        id: suiteId,
        title: suiteId === 'Hardware Decks' ? 'Reference Hardware Decks' : suiteId,
        desc: meta.desc,
        accent: meta.accent,
        tier: TIER_HARDWARE,
        items,
      });
    }
    return chapters;
  }

  // Archive Vault lens (explicit opt-in)
  if (lensId === 'archive') {
    const byCat = new Map();
    for (const m of indexedItems) {
      if (m.tier !== TIER_ARCHIVE) continue;
      if (!byCat.has(m.preset.category)) byCat.set(m.preset.category, []);
      byCat.get(m.preset.category).push(m);
    }
    for (const [cat, items] of byCat.entries()) {
      const meta = getSuiteMeta(cat);
      chapters.push({
        id: cat,
        title: cat,
        desc: meta.desc,
        accent: meta.accent,
        tier: TIER_ARCHIVE,
        items,
      });
    }
    return chapters;
  }

  return chapters;
}
