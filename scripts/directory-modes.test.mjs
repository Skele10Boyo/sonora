import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, WORLD_3D_PRESETS } from '../app/renderer/presets.js';
import {
  DIRECTORY_MODES,
  DEFAULT_DIRECTORY_MODE,
  CONSTELLATION_NEBULAE,
  CINEMA_SHELVES,
  EDITORIAL_LENSES,
  normalizeDirectoryMode,
  classifyColorFamily,
  buildDirectoryIndex,
  computeConstellationNodes,
  getCinemaShelfPresets,
  filterSplitDeckPresets,
  findSimilarVibes,
  scoreVibePadMatches,
  buildEditorialChapters,
} from '../app/renderer/directory-modes-data.js';

const ALL_PRESETS = [...PRESETS, ...WORLD_3D_PRESETS];
const INDEX = buildDirectoryIndex(ALL_PRESETS);

test('DIRECTORY_MODES exposes all 5 new concepts plus Classic Atlas and validates mode IDs', () => {
  const ids = DIRECTORY_MODES.map((m) => m.id);
  for (const required of ['constellation', 'cinema', 'splitdeck', 'mooddial', 'editorial', 'atlas']) {
    assert.ok(ids.includes(required), `Missing required directory mode "${required}"`);
  }
  assert.equal(normalizeDirectoryMode('mooddial'), 'mooddial');
  assert.equal(normalizeDirectoryMode('nonexistent'), DEFAULT_DIRECTORY_MODE);
});

test('buildDirectoryIndex classifies 100% of 526 presets into valid nebulae, color families, and bounded XY axes', () => {
  assert.equal(INDEX.items.length, ALL_PRESETS.length);
  const nebulaIds = new Set(CONSTELLATION_NEBULAE.map((n) => n.id));
  const validColors = new Set(['amber', 'cyan', 'emerald', 'crimson', 'mono']);

  for (const m of INDEX.items) {
    assert.ok(nebulaIds.has(m.nebulaId), `Preset ${m.id} mapped to invalid nebula ${m.nebulaId}`);
    assert.ok(validColors.has(m.colorFamily), `Preset ${m.id} mapped to invalid color ${m.colorFamily}`);
    assert.ok(m.warmth >= 0 && m.warmth <= 1, `Warmth out of range for ${m.id}`);
    assert.ok(m.density >= 0 && m.density <= 1, `Density out of range for ${m.id}`);
  }

  assert.equal(classifyColorFamily('#f59e0b'), 'amber');
  assert.equal(classifyColorFamily('#38bdf8'), 'cyan');
  assert.equal(classifyColorFamily('#10b981'), 'emerald');
  assert.equal(classifyColorFamily('#f43f5e'), 'crimson');
  assert.equal(classifyColorFamily('#d1d5db'), 'mono');
});

test('Constellation layout excludes archive by default and includes all presets when opted in', () => {
  const activeOnly = computeConstellationNodes(INDEX.items, { includeArchive: false });
  assert.equal(activeOnly.nebulae.length, 4);
  assert.ok(activeOnly.nodes.length > 0);
  assert.ok(activeOnly.nodes.every((n) => n.tier !== 'archive'), 'Constellation default must exclude archive presets');

  const withArchive = computeConstellationNodes(INDEX.items, { includeArchive: true });
  assert.equal(withArchive.totalMatched, ALL_PRESETS.length);
  for (const n of withArchive.nebulae) {
    assert.ok(n.count > 0, `Nebula ${n.id} should contain presets`);
  }
  for (const node of withArchive.nodes) {
    assert.ok(node.x >= 0 && node.x <= 1 && node.y >= 0 && node.y <= 1);
  }

  const zoomed = computeConstellationNodes(INDEX.items, { focusedNebulaId: 'hifi', includeArchive: false });
  assert.equal(zoomed.nebulae.length, 1);
  assert.equal(zoomed.nebulae[0].id, 'hifi');
  assert.ok(zoomed.nodes.length > 0);
  assert.ok(zoomed.nodes.every((n) => n.nebulaId === 'hifi' && n.tier !== 'archive'));
});

test('Cinema Vault shelves anchor on Cinema 3D & Studio first with zero archive leakage by default', () => {
  for (const shelf of CINEMA_SHELVES) {
    if (shelf.id === 'archive') continue;
    const items = getCinemaShelfPresets(INDEX.items, shelf.id, '', { includeArchive: false });
    if (shelf.id === 'worlds3d') {
      // All surviving active cinema3d & webgl2 presets belong to the 'featured' realm; worlds3d realm presets are archived
      assert.equal(items.length, 0, 'Cinema shelf worlds3d should be empty while all worlds3d realm presets are archived');
    } else {
      assert.ok(items.length > 0, `Cinema shelf ${shelf.id} should not be empty`);
    }
    assert.ok(items.every((m) => m.tier !== 'archive'), `Cinema shelf ${shelf.id} leaked archive preset`);
  }
  const studioShelf = getCinemaShelfPresets(INDEX.items, 'studio', '', { includeArchive: false });
  assert.equal(studioShelf[0].tier, 'cinema3d', 'Cinema Vault Studio shelf must anchor on Cinema 3D first');

  const searchHit = getCinemaShelfPresets(INDEX.items, 'hardware', 'metro', { includeArchive: true });
  assert.ok(searchHit.some((m) => m.preset.category === 'Windows 8 Metro'));
});

test('Split-Deck excludes archive by default, ranks active Cinema 3D #1, and filters Similar Vibes cleanly', () => {
  const defaultStudio = filterSplitDeckPresets(INDEX.items, { tier: 'all', includeArchive: false });
  assert.ok(defaultStudio.length > 0 && defaultStudio.every((m) => m.tier !== 'archive'));

  const volcanoHidden = filterSplitDeckPresets(INDEX.items, { search: 'Volcano', includeArchive: false });
  assert.equal(volcanoHidden.length, 0, 'Archived Volcano preset must stay hidden when includeArchive is false');
  const volcanoArchived = filterSplitDeckPresets(INDEX.items, { search: 'Volcano', includeArchive: true });
  assert.equal(volcanoArchived[0]?.id, 'cin3d-caldera-infrasound', 'Archive Split-Deck Volcano search must still rank Caldera #1');
  const supernova = filterSplitDeckPresets(INDEX.items, { search: 'Supernova', includeArchive: false });
  assert.equal(supernova[0]?.id, 'cin3d-supernova-pulsar', 'Active Split-Deck Supernova search must rank Cinema 3D #1');

  const only3d = filterSplitDeckPresets(INDEX.items, { engine: '3d', includeArchive: false });
  assert.ok(only3d.length > 0 && only3d.every((m) => m.preset.engine === 'webgl' || m.preset.engine === 'cinema3d'));

  const warmHardware = filterSplitDeckPresets(INDEX.items, { vibe: 'hardware', colorFamily: 'amber', includeArchive: false });
  assert.ok(warmHardware.length > 0);
  assert.ok(warmHardware.every((m) => m.isHardware && m.colorFamily === 'amber' && m.tier !== 'archive'));

  const target = INDEX.items.find((m) => m.tier === 'cinema3d') || INDEX.items[0];
  const similar = findSimilarVibes(target, INDEX.items, 4, { includeArchive: false });
  assert.equal(similar.length, 4);
  assert.ok(similar.every((m) => m.id !== target.id && m.tier !== 'archive'));
});

test('Mood Dial & XY Vibe Pad curates 9 non-archived matches by default and rotates cleanly on Reshuffle 9', () => {
  const page0 = scoreVibePadMatches(INDEX.items, { dialRealmId: 'hifi', x: 0.7, y: 0.2, shufflePage: 0, limit: 9, includeArchive: false });
  const page1 = scoreVibePadMatches(INDEX.items, { dialRealmId: 'hifi', x: 0.7, y: 0.2, shufflePage: 1, limit: 9, includeArchive: false });
  assert.equal(page0.items.length, 9);
  assert.equal(page1.items.length, 9);
  assert.ok(page0.items.every((m) => m.nebulaId === 'hifi' && m.tier !== 'archive'));
  assert.ok(page1.items.every((m) => m.nebulaId === 'hifi' && m.tier !== 'archive'));
  assert.notEqual(page0.items[0].id, page1.items[0].id, 'Reshuffle 9 should surface a fresh batch');
});

test('Editorial Contact Sheet leads with Studio & Hardware Decks and keeps Classic Archive opt-in', () => {
  const studioChapters = buildEditorialChapters(INDEX.items, 'studio', '', { includeArchive: false });
  assert.ok(studioChapters.length > 0);
  assert.equal(studioChapters[0].title, 'Cinema 3D Flagships');
  for (const ch of studioChapters) {
    assert.ok(ch.items.every((m) => m.tier !== 'archive'), `Studio chapter ${ch.title} leaked archive presets`);
  }

  const hwChapters = buildEditorialChapters(INDEX.items, 'hardware', '', { includeArchive: false });
  assert.ok(hwChapters.length > 0);
  assert.equal(hwChapters[0].title, 'Reference Studio Decks · 3D HDR');
  assert.equal(hwChapters[0].items.length, 1);
  assert.equal(hwChapters[0].items[0].id, 'cin3d-sony-turntable');
  assert.ok(hwChapters.every((ch) => ch.items.every((m) => m.tier === 'hardware' || Boolean(m.preset.featuredInHardware))));

  const coveredSuites = new Set();
  for (const lens of EDITORIAL_LENSES) {
    const chapters = buildEditorialChapters(INDEX.items, lens.id, '', { includeArchive: true });
    assert.ok(chapters.length > 0, `Editorial lens ${lens.id} should have chapters`);
    for (const ch of chapters) {
      assert.ok(ch.items.length > 0);
      coveredSuites.add(ch.id);
    }
  }
  assert.ok(coveredSuites.size >= 10, `Expected rich chapter coverage across lenses, got ${coveredSuites.size}`);
});
