// Sonora — Pure Directory Mode Metadata, Classification, Ranking & Layout Math
// Zero DOM dependencies so all 5 directory experiences are deterministic and unit-tested.

import { GALLERY_REALMS, getRealmForCategory, getSuiteMeta } from './gallery-taxonomy.js';

export const DIRECTORY_MODES = [
  {
    id: 'constellation',
    name: 'Visual Constellation Atlas',
    shortName: 'Constellation',
    desc: '2D spatial star-chart clustering all 505 visuals into glowing named realms with floating live previews.',
  },
  {
    id: 'cinema',
    name: 'Cinema Spotlight & Cover-Flow Vault',
    shortName: 'Cinema Vault',
    desc: 'Wide live audition stage paired with an angled 3D vinyl-crate horizontal carousel and 5 realm tabs.',
  },
  {
    id: 'splitdeck',
    name: 'Command Palette & Live Split-Deck',
    shortName: 'Split-Deck',
    desc: 'Instant search with engine, vibe, and color swatches beside a live preview and Similar Vibes strip.',
  },
  {
    id: 'mooddial',
    name: 'Tactile Studio Mood Dial & Vibe Pad',
    shortName: 'Mood Dial',
    desc: 'Hardware rotary Realm Selector and 2D XY Vibe Pad curating a focused 3×3 grid of 9 matches.',
  },
  {
    id: 'editorial',
    name: 'Editorial Contact Sheet & Floating Jump Bar',
    shortName: 'Editorial Sheet',
    desc: 'Sidebar-free curated horizontal chapter strips with top lens tabs and a bottom quick-jump dock.',
  },
  {
    id: 'atlas',
    name: 'Classic Two-Pane Atlas',
    shortName: 'Classic Atlas',
    desc: 'Traditional suite tree sidebar with full grid and compact list browsing.',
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

// 5 streamlined shelves used by Concept 2 (Cinema Vault)
export const CINEMA_SHELVES = [
  { id: 'hardware', name: 'Analog Iron & Glass', realmIds: ['hifi', 'audio-eng'] },
  { id: 'worlds3d', name: '3D Worlds', realmIds: ['worlds3d', 'featured'] },
  { id: 'lab', name: 'Scientific Lab', realmIds: ['science'] },
  { id: 'retro', name: 'Retro OS', realmIds: ['retro-os'] },
  { id: 'organic', name: 'Organic Art', realmIds: ['fine-art'] },
];

// 5 top lenses used by Concept 5 (Editorial Contact Sheet)
export const EDITORIAL_LENSES = [
  { id: 'featured', name: 'Featured', realmIds: ['featured'] },
  { id: 'hardware', name: 'Hardware Decks', realmIds: ['hifi', 'audio-eng'] },
  { id: 'worlds3d', name: '3D Worlds', realmIds: ['worlds3d'] },
  { id: 'lab', name: 'Lab & Data', realmIds: ['science'] },
  { id: 'retro_art', name: 'Art & Retro', realmIds: ['retro-os', 'fine-art'] },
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
  { id: 'all', label: 'All Realms', angle: -135 },
  { id: 'worlds3d', label: '3D Worlds', angle: -90 },
  { id: 'mastering', label: 'Mastering', angle: -45 },
  { id: 'aerospace', label: 'Cosmos & Lab', angle: 0 },
  { id: 'hifi', label: 'Hi-Fi & Hardware', angle: 45 },
  { id: 'organic', label: 'Organic', angle: 90 },
  { id: 'retro', label: 'Retro OS', angle: 135 },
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

  // Warmth axis: 0 = Warm Analog (amber/tubes/wood/brass), 1 = Cool Sci-Fi (cyan/laser/quantum/lab)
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

  // Density axis: 0 = Minimal (clean lines, oscilloscopes, minimalist meters), 1 = Dense (3D worlds, cockpit racks, particles)
  let density = preset.engine === 'webgl' ? 0.72 : 0.44;
  if (/(minimal|clean|hairline|single|pure|mono|line|wave|scope|lissajous|calm|silk|zen|editorial)/.test(text)) {
    density -= 0.24;
  }
  if (/(3d|nebula|cockpit|matrix|multi|rack|complex|fractal|mandel|swarm|city|orchestra|symphony|dense|telemetry|spectrometer|dashboard)/.test(text)) {
    density += 0.22;
  }
  const jitterD = (hashString(`${preset.id}:d`) - 0.5) * 0.14;
  density = Math.max(0.04, Math.min(0.96, density + jitterD));

  const isHardware = realmId === 'hifi' || realmId === 'audio-eng' ||
    /(deck|amp|meter|vu|eq|rack|console|synth|eurorack|cockpit|receiver|tuner|tape|turntable|hardware|oscilloscope|spectrometer)/.test(text);

  const vibes = new Set();
  if (warmth <= 0.48) vibes.add('warm');
  if (warmth >= 0.52) vibes.add('cool');
  if (density <= 0.46) vibes.add('minimal');
  if (isHardware) vibes.add('hardware');

  return {
    id: preset.id,
    preset,
    realmId,
    realmName: realm ? realm.name : 'Collection',
    nebulaId,
    accent,
    colorFamily,
    warmth,
    density,
    isHardware,
    vibes: Array.from(vibes),
    searchHay: `${preset.name} ${preset.tag || ''} ${preset.category} ${preset.id} ${realm ? realm.name : ''} ${colorFamily} ${Array.from(vibes).join(' ')} ${preset.engine === 'webgl' ? '3d webgl' : '2d canvas'}`.toLowerCase(),
  };
}

export function buildDirectoryIndex(allPresets) {
  const items = allPresets.map(enrichPresetDirectoryMeta);
  const byId = new Map(items.map((m) => [m.id, m]));
  return { items, byId };
}

// Concept 1: Deterministic constellation layout across 6 nebulae + single-nebula zoomed ring
export function computeConstellationNodes(indexedItems, {
  moodFilter = 'all',
  query = '',
  focusedNebulaId = null,
} = {}) {
  const qTokens = (query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);

  const matchesItem = (m) => {
    if (moodFilter && moodFilter !== 'all') {
      if (moodFilter === 'warm' && m.warmth > 0.52) return false;
      else if (moodFilter === 'kinetic3d' && m.preset.engine !== 'webgl') return false;
      else if (moodFilter === 'lab' && m.nebulaId !== 'aerospace') return false;
      else if (moodFilter === 'retro' && m.nebulaId !== 'retro') return false;
      else if (moodFilter === 'organic' && m.nebulaId !== 'organic') return false;
      else if (moodFilter === 'mastering' && m.nebulaId !== 'mastering') return false;
    }
    if (qTokens.length > 0) {
      for (let i = 0; i < qTokens.length; i++) {
        if (!m.searchHay.includes(qTokens[i])) return false;
      }
    }
    return true;
  };

  const filtered = indexedItems.filter(matchesItem);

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
        size: ring === 0 ? 1.15 : ring === 1 ? 0.95 : 0.82,
      };
    });
    return { nebulae: [neb], nodes, totalMatched: nebItems.length };
  }

  // Overview mode: arrange representative stars cleanly on dual orbital rings around all 6 nebulae
  const nodes = [];
  const countsByNebula = {};
  for (const neb of CONSTELLATION_NEBULAE) {
    const nebItems = filtered.filter((m) => m.nebulaId === neb.id);
    countsByNebula[neb.id] = nebItems.length;
    // Cap rendered star dots per nebula in macro overview to 24 evenly sampled stars for visual clarity
    const maxStars = Math.min(nebItems.length, 24);
    const step = maxStars > 0 ? nebItems.length / maxStars : 1;
    for (let s = 0; s < maxStars; s++) {
      const m = nebItems[Math.min(nebItems.length - 1, Math.floor(s * step))];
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
        size: ring === 0 ? 1.05 : 0.85,
      });
    }
  }

  return {
    nebulae: CONSTELLATION_NEBULAE.map((n) => ({ ...n, count: countsByNebula[n.id] || 0 })),
    nodes,
    totalMatched: filtered.length,
  };
}

// Concept 2: Cinema Vault shelf filtering
export function getCinemaShelfPresets(indexedItems, shelfId, query = '') {
  const shelf = CINEMA_SHELVES.find((s) => s.id === shelfId) || CINEMA_SHELVES[0];
  const realmSet = new Set(shelf.realmIds);
  const qTokens = (query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  return indexedItems.filter((m) => {
    if (qTokens.length === 0 && !realmSet.has(m.realmId)) return false;
    for (let i = 0; i < qTokens.length; i++) {
      if (!m.searchHay.includes(qTokens[i])) return false;
    }
    return true;
  });
}

// Concept 3: Command Palette & Live Split-Deck filtering + Similar Vibes discovery
export function filterSplitDeckPresets(indexedItems, {
  query = '',
  engine = 'all',
  vibe = 'all',
  colorFamily = 'all',
} = {}) {
  const qTokens = (query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  return indexedItems.filter((m) => {
    if (engine === '2d' && m.preset.engine === 'webgl') return false;
    if (engine === '3d' && m.preset.engine !== 'webgl') return false;
    if (vibe !== 'all' && !m.vibes.includes(vibe)) return false;
    if (colorFamily !== 'all' && m.colorFamily !== colorFamily) return false;
    for (let i = 0; i < qTokens.length; i++) {
      if (!m.searchHay.includes(qTokens[i])) return false;
    }
    return true;
  });
}

export function findSimilarVibes(targetMeta, indexedItems, limit = 4) {
  if (!targetMeta) return [];
  const scored = [];
  for (let i = 0; i < indexedItems.length; i++) {
    const m = indexedItems[i];
    if (m.id === targetMeta.id) continue;
    let dist = Math.hypot(m.density - targetMeta.density, m.warmth - targetMeta.warmth);
    if (m.preset.category === targetMeta.preset.category) dist -= 0.18;
    else if (m.nebulaId === targetMeta.nebulaId) dist -= 0.12;
    if (m.colorFamily === targetMeta.colorFamily) dist -= 0.10;
    if (m.preset.engine === targetMeta.preset.engine) dist -= 0.05;
    scored.push({ meta: m, dist });
  }
  scored.sort((a, b) => a.dist - b.dist);
  return scored.slice(0, limit).map((s) => s.meta);
}

// Concept 4: Tactile Studio Mood Dial & XY Vibe Pad ranking (top 9 curated matches)
export function scoreVibePadMatches(indexedItems, {
  dialRealmId = 'all',
  x = 0.5, // 0 = Minimal, 1 = Dense
  y = 0.5, // 0 = Warm Analog, 1 = Cool Sci-Fi
  shufflePage = 0,
  limit = 9,
} = {}) {
  const clampedX = Math.max(0, Math.min(1, Number(x) || 0));
  const clampedY = Math.max(0, Math.min(1, Number(y) || 0));

  const pool = dialRealmId && dialRealmId !== 'all'
    ? indexedItems.filter((m) => m.nebulaId === dialRealmId)
    : indexedItems;

  const ranked = pool
    .map((m) => ({
      meta: m,
      dist: Math.hypot(m.density - clampedX, m.warmth - clampedY),
    }))
    .sort((a, b) => a.dist - b.dist);

  if (ranked.length === 0) return { items: [], totalPool: 0, page: 0, totalPages: 0 };

  const totalPages = Math.max(1, Math.ceil(ranked.length / limit));
  const safePage = ((Math.floor(shufflePage) % totalPages) + totalPages) % totalPages;
  const start = safePage * limit;
  let slice = ranked.slice(start, start + limit).map((r) => r.meta);

  // If the final page has fewer than `limit` items and the pool is bigger, pad from top ranked without duplicates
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
export function buildEditorialChapters(indexedItems, lensId = 'featured', query = '') {
  const qTokens = (query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);

  if (qTokens.length > 0) {
    const matches = indexedItems.filter((m) => {
      for (let i = 0; i < qTokens.length; i++) {
        if (!m.searchHay.includes(qTokens[i])) return false;
      }
      return true;
    });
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
        items,
      };
    });
  }

  const lens = EDITORIAL_LENSES.find((l) => l.id === lensId) || EDITORIAL_LENSES[0];
  const chapters = [];
  for (const rId of lens.realmIds) {
    const realm = GALLERY_REALMS.find((r) => r.id === rId);
    if (!realm) continue;
    for (const suite of realm.suites) {
      const items = indexedItems.filter((m) => m.preset.category === suite.id);
      if (items.length === 0) continue;
      chapters.push({
        id: suite.id,
        title: suite.id,
        desc: suite.desc,
        accent: suite.accent || realm.accent,
        items,
      });
    }
  }
  return chapters;
}
