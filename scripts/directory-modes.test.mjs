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

test('buildDirectoryIndex classifies 100% of 487 presets into valid nebulae, color families, and bounded XY axes', () => {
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

test('Constellation layout populates all 6 nebulae and supports zoomed single-nebula view', () => {
  const overview = computeConstellationNodes(INDEX.items);
  assert.equal(overview.nebulae.length, 6);
  assert.equal(overview.totalMatched, ALL_PRESETS.length);
  for (const n of overview.nebulae) {
    assert.ok(n.count > 0, `Nebula ${n.id} should contain presets`);
  }
  for (const node of overview.nodes) {
    assert.ok(node.x >= 0 && node.x <= 1 && node.y >= 0 && node.y <= 1);
  }

  const zoomed = computeConstellationNodes(INDEX.items, { focusedNebulaId: 'hifi' });
  assert.equal(zoomed.nebulae.length, 1);
  assert.equal(zoomed.nebulae[0].id, 'hifi');
  assert.ok(zoomed.nodes.length > 0);
  assert.ok(zoomed.nodes.every((n) => n.nebulaId === 'hifi'));
});

test('Cinema Vault shelves cover every shelf cleanly and support instant search', () => {
  for (const shelf of CINEMA_SHELVES) {
    const items = getCinemaShelfPresets(INDEX.items, shelf.id);
    assert.ok(items.length > 0, `Cinema shelf ${shelf.id} should not be empty`);
  }
  const searchHit = getCinemaShelfPresets(INDEX.items, 'hardware', 'metro');
  assert.ok(searchHit.some((m) => m.preset.category === 'Windows 8 Metro'));
});

test('Split-Deck filtering and Similar Vibes ranking work across engine, vibe, color, and search', () => {
  const only3d = filterSplitDeckPresets(INDEX.items, { engine: '3d' });
  assert.ok(only3d.length > 0 && only3d.every((m) => m.preset.engine === 'webgl'));

  const warmHardware = filterSplitDeckPresets(INDEX.items, { vibe: 'hardware', colorFamily: 'amber' });
  assert.ok(warmHardware.length > 0);
  assert.ok(warmHardware.every((m) => m.isHardware && m.colorFamily === 'amber'));

  const target = INDEX.items[0];
  const similar = findSimilarVibes(target, INDEX.items, 4);
  assert.equal(similar.length, 4);
  assert.ok(similar.every((m) => m.id !== target.id));
});

test('Mood Dial & XY Vibe Pad curates 9 distinct matches and rotates cleanly on Reshuffle 9', () => {
  const page0 = scoreVibePadMatches(INDEX.items, { dialRealmId: 'hifi', x: 0.7, y: 0.2, shufflePage: 0, limit: 9 });
  const page1 = scoreVibePadMatches(INDEX.items, { dialRealmId: 'hifi', x: 0.7, y: 0.2, shufflePage: 1, limit: 9 });
  assert.equal(page0.items.length, 9);
  assert.equal(page1.items.length, 9);
  assert.ok(page0.items.every((m) => m.nebulaId === 'hifi'));
  assert.notEqual(page0.items[0].id, page1.items[0].id, 'Reshuffle 9 should surface a fresh batch');
});

test('Editorial Contact Sheet covers all 5 lenses with non-empty curated chapter strips', () => {
  const coveredSuites = new Set();
  for (const lens of EDITORIAL_LENSES) {
    const chapters = buildEditorialChapters(INDEX.items, lens.id);
    assert.ok(chapters.length > 0, `Editorial lens ${lens.id} should have chapters`);
    for (const ch of chapters) {
      assert.ok(ch.items.length > 0);
      coveredSuites.add(ch.id);
    }
  }
  assert.ok(coveredSuites.size >= 40, `Expected broad suite coverage across lenses, got ${coveredSuites.size}`);
});
