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

test('buildDirectoryIndex classifies 100% of active presets into valid nebulae, color families, and bounded XY axes', () => {
  const activeAll = ALL_PRESETS.filter((p) => p.tier !== 'archive');
  assert.ok(activeAll.length >= 30);
  assert.equal(INDEX.items.length, activeAll.length);
  assert.equal(INDEX.archiveCount, 0);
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

test('Constellation layout plots all active presets across 4 populated nebulae', () => {
  const activeAll = ALL_PRESETS.filter((p) => p.tier !== 'archive');
  const activeOnly = computeConstellationNodes(INDEX.items, { includeArchive: false });
  assert.equal(activeOnly.nebulae.length, 4);
  assert.equal(activeOnly.totalMatched, activeAll.length);
  assert.ok(activeOnly.nodes.length > 0);
  assert.ok(activeOnly.nodes.every((n) => n.meta.tier !== 'archive'));

  for (const node of activeOnly.nodes) {
    assert.ok(node.x >= 0 && node.x <= 1 && node.y >= 0 && node.y <= 1);
  }

  const zoomed = computeConstellationNodes(INDEX.items, { focusedNebulaId: 'hifi', includeArchive: false });
  assert.equal(zoomed.nebulae.length, 1);
  assert.equal(zoomed.nebulae[0].id, 'hifi');
  assert.ok(zoomed.nodes.length > 0);
  assert.ok(zoomed.nodes.every((n) => n.nebulaId === 'hifi' && n.meta.tier !== 'archive'));
});

test('Cinema Vault shelves anchor on Cinema 3D & Studio first with zero archive shelves', () => {
  assert.equal(CINEMA_SHELVES.some((s) => s.id === 'archive'), false);
  for (const shelf of CINEMA_SHELVES) {
    const items = getCinemaShelfPresets(INDEX.items, shelf.id, '', { includeArchive: false });
    assert.ok(items.length > 0, `Cinema shelf ${shelf.id} should not be empty`);
    assert.ok(items.every((m) => m.tier !== 'archive'), `Cinema shelf ${shelf.id} leaked archive preset`);
  }
  const studioShelf = getCinemaShelfPresets(INDEX.items, 'studio', '', { includeArchive: false });
  assert.equal(studioShelf[0].tier, 'cinema3d', 'Cinema Vault Studio shelf must anchor on Cinema 3D first');
});

test('Split-Deck ranks active Cinema 3D #1 and filters Similar Vibes cleanly', () => {
  const activeItems = INDEX.items.filter((m) => m.tier !== 'archive');
  const expected3d = activeItems.filter((m) => m.preset.engine === 'webgl' || m.preset.engine === 'cinema3d');

  const defaultStudio = filterSplitDeckPresets(INDEX.items, { tier: 'all', includeArchive: false });
  assert.equal(defaultStudio.length, activeItems.length);
  assert.ok(defaultStudio.every((m) => m.tier !== 'archive'));

  const supernova = filterSplitDeckPresets(INDEX.items, { search: 'Supernova', includeArchive: false });
  assert.equal(supernova[0]?.id, 'cin3d-supernova-pulsar', 'Active Split-Deck Supernova search must rank Cinema 3D #1');

  const only3d = filterSplitDeckPresets(INDEX.items, { engine: '3d', includeArchive: false });
  assert.equal(only3d.length, expected3d.length);
  assert.ok(only3d.every((m) => m.preset.engine === 'webgl' || m.preset.engine === 'cinema3d'));

  const warmHardware = filterSplitDeckPresets(INDEX.items, { vibe: 'hardware', colorFamily: 'amber', includeArchive: false });
  assert.ok(warmHardware.length > 0);
  assert.ok(warmHardware.every((m) => m.isHardware && m.colorFamily === 'amber' && m.tier !== 'archive'));

  const target = INDEX.items.find((m) => m.tier === 'cinema3d') || INDEX.items[0];
  const similar = findSimilarVibes(target, INDEX.items, 4, { includeArchive: false });
  assert.equal(similar.length, 4);
  assert.ok(similar.every((m) => m.id !== target.id && m.tier !== 'archive'));
});

test('Mood Dial & XY Vibe Pad curates non-archived matches dynamically and rotates cleanly on Reshuffle 9', () => {
  const hifiCount = INDEX.items.filter((m) => m.nebulaId === 'hifi' && m.tier !== 'archive').length;
  assert.ok(hifiCount > 0, 'Expected populated hifi nebula');
  const page0 = scoreVibePadMatches(INDEX.items, { dialRealmId: 'hifi', x: 0.7, y: 0.2, shufflePage: 0, limit: 9, includeArchive: false });
  const page1 = scoreVibePadMatches(INDEX.items, { dialRealmId: 'hifi', x: 0.7, y: 0.2, shufflePage: 1, limit: 9, includeArchive: false });
  assert.equal(page0.items.length, Math.min(9, hifiCount));
  assert.equal(page1.items.length, Math.min(9, hifiCount));
  assert.equal(page0.totalPool, hifiCount);
  assert.ok(page0.items.every((m) => m.nebulaId === 'hifi' && m.tier !== 'archive'));
  assert.ok(page1.items.every((m) => m.nebulaId === 'hifi' && m.tier !== 'archive'));
  if (hifiCount > 9) {
    assert.notEqual(page0.items[0].id, page1.items[0].id, 'Reshuffle 9 should surface a fresh batch');
  }
});

test('Editorial Contact Sheet leads with Studio & Hardware Decks with zero archive lenses', () => {
  assert.equal(EDITORIAL_LENSES.some((l) => l.id === 'archive'), false);
  const expectedCinemaCount = INDEX.items.filter((m) => m.tier === 'cinema3d').length;
  const expectedFeaturedHwCount = INDEX.items.filter((m) => m.tier !== 'archive' && Boolean(m.preset.featuredInHardware)).length;

  const studioChapters = buildEditorialChapters(INDEX.items, 'studio', '', { includeArchive: false });
  assert.ok(studioChapters.length > 0);
  assert.equal(studioChapters[0].title, 'Cinema 3D Flagships');
  assert.equal(studioChapters[0].items.length, expectedCinemaCount);
  for (const ch of studioChapters) {
    assert.ok(ch.items.every((m) => m.tier !== 'archive'), `Studio chapter ${ch.title} leaked archive presets`);
  }

  const hwChapters = buildEditorialChapters(INDEX.items, 'hardware', '', { includeArchive: false });
  assert.ok(hwChapters.length > 0);
  assert.equal(hwChapters[0].title, 'Reference Studio Decks · 3D HDR');
  assert.equal(hwChapters[0].items.length, expectedFeaturedHwCount);
  assert.ok(hwChapters[0].items.some((m) => m.id === 'cin3d-sony-turntable'));
  assert.ok(hwChapters.every((ch) => ch.items.every((m) => m.tier === 'hardware' || Boolean(m.preset.featuredInHardware))));

  const coveredSuites = new Set();
  for (const lens of EDITORIAL_LENSES) {
    const chapters = buildEditorialChapters(INDEX.items, lens.id, '', { includeArchive: false });
    assert.ok(chapters.length > 0, `Editorial lens ${lens.id} should have chapters`);
    for (const ch of chapters) {
      assert.ok(ch.items.length > 0);
      coveredSuites.add(ch.id);
    }
  }
  assert.ok(coveredSuites.size >= 8, `Expected rich chapter coverage across lenses, got ${coveredSuites.size}`);
});
