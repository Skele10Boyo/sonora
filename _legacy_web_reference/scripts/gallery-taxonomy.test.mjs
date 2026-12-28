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

test('Topographical Atlas suite registers active 3D presets wired to topo-shaders.js', () => {
  const topoPresets = WORLD_3D_PRESETS.filter((p) => p.category === 'Topographical Atlas');
  assert.ok(topoPresets.length >= 1, 'Topographical Atlas must contain >= 1 active preset');

  const shaders = buildTopoShaders('');
  assert.ok(Object.keys(shaders).length >= 9, `topo-shaders.js must export >= 9 shaders, got ${Object.keys(shaders).length}`);

  for (const p of topoPresets) {
    assert.equal(p.engine, 'webgl');
    assert.ok(shaders[p.shaderMode], `missing topo shader for ${p.id}: ${p.shaderMode}`);
  }
});

test('Optical Matrix & Diffuser Light suite registers unique active 3D presets wired to optical-matrix-shaders.js', () => {
  const optPresets = WORLD_3D_PRESETS.filter((p) => p.category === 'Optical Matrix & Diffuser Light');
  assert.ok(optPresets.length >= 7, 'Optical Matrix & Diffuser Light must contain >= 7 active presets');

  const shaders = buildOpticalMatrixShaders('');
  assert.ok(Object.keys(shaders).length >= 9, `optical-matrix-shaders.js must export >= 9 shaders, got ${Object.keys(shaders).length}`);

  const usedShaderModes = new Set();
  for (const p of optPresets) {
    assert.equal(p.engine, 'webgl');
    assert.ok(shaders[p.shaderMode], `missing optical shader for ${p.id}: ${p.shaderMode}`);
    assert.ok(shaders[p.shaderMode].includes('void main()'), `optical shader ${p.shaderMode} missing main()`);
    assert.equal(usedShaderModes.has(p.shaderMode), false, `duplicate optical shaderMode: ${p.shaderMode}`);
    usedShaderModes.add(p.shaderMode);
  }
});

test('Spectrometers & Lab Instruments suite registers unique active lab instruments', () => {
  const labPresets = PRESETS.filter((p) => p.category === 'Spectrometers & Lab Instruments');
  assert.ok(labPresets.length >= 4, 'Spectrometers & Lab Instruments must contain >= 4 active presets');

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

  const activeAll = ALL_PRESETS.filter((p) => p.tier !== 'archive');
  const expectedCinema = activeAll.filter((p) => p.category === 'Cinema 3D Showcase').length;
  const expectedOpt = activeAll.filter((p) => p.category === 'Optical Matrix & Diffuser Light').length;
  const expectedTopo = activeAll.filter((p) => p.category === 'Topographical Atlas').length;
  const expectedLab = activeAll.filter((p) => p.category === 'Spectrometers & Lab Instruments').length;

  const counts = computeSuiteCounts(ALL_PRESETS, ['topo-wireframe-valley', 'spec-vna-smith'], ['spec-rtsa-dpx'], { includeArchive: false });
  assert.ok(ALL_PRESETS.length >= 30);
  assert.equal(counts.All, activeAll.length);
  assert.equal(counts.Favorites, 2);
  assert.equal(counts.Recent, 1);
  assert.equal(counts['Cinema 3D Showcase'], expectedCinema);
  assert.equal(counts['Optical Matrix & Diffuser Light'], expectedOpt);
  assert.equal(counts['Topographical Atlas'], expectedTopo);
  assert.equal(counts['Spectrometers & Lab Instruments'], expectedLab);
  assert.equal(counts.archiveTotal, 0);
});

test('filterAndSortPresets supports multi-token search, tier filtering, recents order, and flagship ranking', () => {
  const smithHits = filterAndSortPresets(ALL_PRESETS, { category: 'Spectrometers & Lab Instruments', search: 'smith vna' });
  assert.equal(smithHits.length, 1);
  assert.equal(smithHits[0].id, 'spec-vna-smith');

  const activeAll = ALL_PRESETS.filter((p) => p.tier !== 'archive');
  const expected3d = activeAll.filter((p) => p.engine === 'webgl' || p.engine === 'cinema3d');
  const expectedCinema = activeAll.filter((p) => p.engine === 'cinema3d');
  const expected2dActive = activeAll.filter((p) => p.tier === 'hardware');

  const defaultAll = filterAndSortPresets(ALL_PRESETS, { category: 'All' });
  assert.equal(defaultAll.length, activeAll.length);
  assert.ok(defaultAll.every((p) => p.tier !== 'archive'), 'Default gallery must have zero archive presets');

  const only3d = filterAndSortPresets(ALL_PRESETS, { category: 'All', engineFilter: 'webgl' });
  assert.equal(only3d.length, expected3d.length);
  assert.ok(only3d.every((p) => (p.engine === 'webgl' || p.engine === 'cinema3d') && p.tier !== 'archive'));

  const onlyCinema = filterAndSortPresets(ALL_PRESETS, { category: 'All', engineFilter: 'cinema3d' });
  assert.equal(onlyCinema.length, expectedCinema.length);
  assert.ok(onlyCinema.every((p) => p.engine === 'cinema3d'));

  // Active flagship search rankings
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

  const hh = ALL_PRESETS.find((p) => p.id === 'cin3d-vector-highway');
  assert.equal(hh?.name, 'Horizon Highway');

  const only2dActive = filterAndSortPresets(ALL_PRESETS, { category: 'All', engineFilter: 'canvas', includeArchive: false });
  assert.equal(only2dActive.length, expected2dActive.length);
  assert.ok(only2dActive.every((p) => p.tier === 'hardware'));

  const recents = ['spec-vna-smith', 'topo-wireframe-valley', 'spec-rtsa-dpx'];
  const recentList = filterAndSortPresets(ALL_PRESETS, { category: 'Recent', recents });
  assert.deepEqual(recentList.map((p) => p.id), recents);

  const az = filterAndSortPresets(ALL_PRESETS, { category: 'Topographical Atlas', sort: 'az' });
  assert.ok(az.length >= 1);

  assert.equal(matchesPresetCategory(WORLD_3D_PRESETS[0], '3D Worlds'), true);
  assert.equal(getSuiteMeta('Cinema 3D Showcase').realmId, 'featured');
  assert.equal(getSuiteMeta('Topographical Atlas').realmId, 'featured');
});
