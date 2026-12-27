import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PRESETS, WORLD_3D_PRESETS, PRESET_CATEGORIES } from '../app/renderer/presets.js';
import { buildTopoShaders } from '../app/renderer/topo-shaders.js';
import { buildOpticalMatrixShaders } from '../app/renderer/optical-matrix-shaders.js';
import {
  GALLERY_REALMS,
  findOrphanCategories,
  matchesPresetCategory,
  computeSuiteCounts,
  filterAndSortPresets,
  getSuiteMeta,
} from '../app/renderer/gallery-taxonomy.js';

const ALL_PRESETS = [...PRESETS, ...WORLD_3D_PRESETS];
const rootDir = path.resolve(import.meta.dirname, '..');

test('all preset IDs are globally unique and every preset belongs to a listed category', () => {
  const seen = new Set();
  const catSet = new Set(PRESET_CATEGORIES);
  for (const p of ALL_PRESETS) {
    assert.ok(p.id && typeof p.id === 'string', 'preset must have a non-empty string id');
    assert.equal(seen.has(p.id), false, `duplicate preset id: ${p.id}`);
    seen.add(p.id);
    assert.equal(catSet.has(p.category), true, `unlisted category "${p.category}" on preset "${p.id}"`);
  }
});

test('Topographical Atlas suite registers 1 active 3D preset wired to topo-shaders.js (18 shaders defined)', () => {
  const topoPresets = WORLD_3D_PRESETS.filter((p) => p.category === 'Topographical Atlas');
  assert.equal(topoPresets.length, 1, 'Topographical Atlas must contain 1 active preset');

  const shaders = buildTopoShaders('');
  assert.equal(Object.keys(shaders).length, 18, 'topo-shaders.js must export 18 shaders');

  for (const p of topoPresets) {
    assert.equal(p.engine, 'webgl');
    assert.ok(shaders[p.shaderMode], `missing topo shader for ${p.id}: ${p.shaderMode}`);
  }
});

test('Optical Matrix & Diffuser Light suite registers 7 unique active 3D presets wired to optical-matrix-shaders.js', () => {
  const optPresets = WORLD_3D_PRESETS.filter((p) => p.category === 'Optical Matrix & Diffuser Light');
  assert.equal(optPresets.length, 7, 'Optical Matrix & Diffuser Light must contain 7 active presets');

  const shaders = buildOpticalMatrixShaders('');
  assert.equal(Object.keys(shaders).length, 18, 'optical-matrix-shaders.js must export 18 shaders');

  const usedShaderModes = new Set();
  for (const p of optPresets) {
    assert.equal(p.engine, 'webgl');
    assert.ok(shaders[p.shaderMode], `missing optical shader for ${p.id}: ${p.shaderMode}`);
    assert.ok(shaders[p.shaderMode].includes('void main()'), `optical shader ${p.shaderMode} missing main()`);
    assert.equal(usedShaderModes.has(p.shaderMode), false, `duplicate optical shaderMode: ${p.shaderMode}`);
    usedShaderModes.add(p.shaderMode);
  }
});

test('Spectrometers & Lab Instruments suite registers 4 unique active lab instruments (3 LabSpectrometerSuite + 1 LabR128Suite)', () => {
  const labPresets = PRESETS.filter((p) => p.category === 'Spectrometers & Lab Instruments');
  assert.equal(labPresets.length, 4, 'Spectrometers & Lab Instruments must contain 4 active presets');

  const labSrc = fs.readFileSync(path.join(rootDir, 'app', 'renderer', 'lab-spectrometer-suite.js'), 'utf8');
  const labR128Src = fs.readFileSync(path.join(rootDir, 'app', 'renderer', 'lab-r128-suite.js'), 'utf8');
  const usedModes = new Set();
  for (const p of labPresets) {
    assert.equal(p.engine, 'canvas');
    assert.equal(usedModes.has(p.canvasMode), false, `duplicate lab canvasMode: ${p.canvasMode}`);
    usedModes.add(p.canvasMode);
    if (p.canvasMode.startsWith('lab-')) {
      assert.ok(labR128Src.includes(`'${p.canvasMode}'`), `lab-r128-suite.js must implement ${p.canvasMode}`);
    } else {
      assert.ok(p.canvasMode.startsWith('spec-'), `expected spec-* mode for ${p.id}`);
      assert.ok(labSrc.includes(`'${p.canvasMode}'`), `lab-spectrometer-suite.js must implement ${p.canvasMode}`);
    }
  }
});

test('GALLERY_REALMS covers 100% of PRESET_CATEGORIES with zero orphaned suites', () => {
  const orphans = findOrphanCategories(PRESET_CATEGORIES);
  assert.deepEqual(orphans, [], `orphaned categories not assigned to any Realm: ${orphans.join(', ')}`);
  assert.ok(GALLERY_REALMS.length >= 3 && GALLERY_REALMS.length <= 8);

  const counts = computeSuiteCounts(ALL_PRESETS, ['topo-wireframe-valley', 'spec-vna-smith'], ['spec-rtsa-dpx'], { includeArchive: false });
  assert.equal(counts.All, 43);
  assert.equal(counts.Favorites, 2);
  assert.equal(counts.Recent, 1);
  assert.equal(counts['Cinema 3D Showcase'], 16);
  assert.equal(counts['Optical Matrix & Diffuser Light'], 7);
  assert.equal(counts['Topographical Atlas'], 1);
  assert.equal(counts['Spectrometers & Lab Instruments'], 4);
  assert.equal(counts.archiveTotal, 0);
});

test('filterAndSortPresets supports multi-token search, tier filtering, recents order, and flagship ranking', () => {
  const smithHits = filterAndSortPresets(ALL_PRESETS, { category: 'Spectrometers & Lab Instruments', search: 'smith vna' });
  assert.equal(smithHits.length, 1);
  assert.equal(smithHits[0].id, 'spec-vna-smith');

  const defaultAll = filterAndSortPresets(ALL_PRESETS, { category: 'All' });
  assert.equal(defaultAll.length, 43);
  assert.ok(defaultAll.every((p) => p.tier !== 'archive'), 'Default gallery must have zero archive presets');

  const only3d = filterAndSortPresets(ALL_PRESETS, { category: 'All', engineFilter: 'webgl' });
  assert.equal(only3d.length, 25);
  assert.ok(only3d.every((p) => (p.engine === 'webgl' || p.engine === 'cinema3d') && p.tier !== 'archive'));

  const onlyCinema = filterAndSortPresets(ALL_PRESETS, { category: 'All', engineFilter: 'cinema3d' });
  assert.equal(onlyCinema.length, 16);
  assert.ok(onlyCinema.every((p) => p.engine === 'cinema3d'));

  // Active surviving Cinema 3D + Wave 3 + Phase 7/8 signature flagship rankings
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'turntable' })[0]?.id, 'cin3d-sony-turntable');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Supernova' })[0]?.id, 'cin3d-supernova-pulsar');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Ferrofluid Crown' })[0]?.id, 'cin3d-ferrofluid-crown');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Curl Accelerator' })[0]?.id, 'cin3d-kinetic-curl-accelerator');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Cymatic Plate' })[0]?.id, 'cin3d-cymatic-ferrofluid-plate');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Deep Web Laser' })[0]?.id, 'cin3d-deepweb-laser-matrix');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Ikeda Pyro' })[0]?.id, 'cin3d-ikeda-acoustic-pyro');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Horizon Highway' })[0]?.id, 'cin3d-vector-highway');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Wellenwanne' })[0]?.id, 'cin3d-wellenwanne-caustics');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'XY Vector Lissajous' })[0]?.id, 'cin3d-xy-vector-oscilloscope');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Synchromy' })[0]?.id, 'cin3d-synchromy-light-organ');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Chromesthesia Harp' })[0]?.id, 'cin3d-chromesthesia-glass-harp');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Hokusai' })[0]?.id, 'cin3d-hokusai-woodblock-crest');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Wyland' })[0]?.id, 'cin3d-wyland-abyssal-caustics');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Kurokawa' })[0]?.id, 'cin3d-kurokawa-unfold-nebula');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Biophony' })[0]?.id, 'cin3d-biophony-spectral-tapestry');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'SDP-EP9ES' })[0]?.id, 'hw-sony-sdp-ep9es');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'CDP-R10' })[0]?.id, 'hw-sony-cdp-r10');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Transfer Coherence' })[0]?.id, 'lab-transfer-coherence');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'R128 Radar' })[0]?.id, 'lab-r128-radar');

  // Verify Horizon Highway title/tag/subtitle/desc contain zero "Vector"
  const hh = ALL_PRESETS.find((p) => p.id === 'cin3d-vector-highway');
  assert.equal(hh.name, 'Horizon Highway');
  assert.equal(/vector/i.test(`${hh.name} ${hh.tag || ''} ${hh.subtitle || ''} ${hh.desc || ''}`), false);

  const only2dActive = filterAndSortPresets(ALL_PRESETS, { category: 'All', engineFilter: 'canvas', includeArchive: false });
  assert.equal(only2dActive.length, 18);
  assert.ok(only2dActive.every((p) => p.tier === 'hardware'));

  const recents = ['spec-vna-smith', 'topo-wireframe-valley', 'spec-rtsa-dpx'];
  const recentList = filterAndSortPresets(ALL_PRESETS, { category: 'Recent', recents });
  assert.deepEqual(recentList.map((p) => p.id), recents);

  const az = filterAndSortPresets(ALL_PRESETS, { category: 'Topographical Atlas', sort: 'az' });
  assert.equal(az.length, 1);

  assert.equal(matchesPresetCategory(WORLD_3D_PRESETS[0], '3D Worlds'), true);
  assert.equal(getSuiteMeta('Cinema 3D Showcase').realmId, 'featured');
  assert.equal(getSuiteMeta('Topographical Atlas').realmId, 'featured');
});
