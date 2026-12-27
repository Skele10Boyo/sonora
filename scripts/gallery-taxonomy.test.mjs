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

test('Topographical Atlas suite registers 18 unique 3D presets wired to 18 distinct WebGL shaders', () => {
  const topoPresets = WORLD_3D_PRESETS.filter((p) => p.category === 'Topographical Atlas');
  assert.equal(topoPresets.length, 18, 'Topographical Atlas must contain exactly 18 presets');

  const shaders = buildTopoShaders('');
  assert.equal(Object.keys(shaders).length, 18, 'topo-shaders.js must export exactly 18 shaders');

  const usedShaderModes = new Set();
  for (const p of topoPresets) {
    assert.equal(p.engine, 'webgl');
    assert.ok(shaders[p.shaderMode], `missing topo shader for ${p.id}: ${p.shaderMode}`);
    assert.equal(usedShaderModes.has(p.shaderMode), false, `duplicate topo shaderMode: ${p.shaderMode}`);
    usedShaderModes.add(p.shaderMode);
  }
});

test('Optical Matrix & Diffuser Light suite registers 18 unique 3D presets wired to 18 distinct WebGL shaders', () => {
  const optPresets = WORLD_3D_PRESETS.filter((p) => p.category === 'Optical Matrix & Diffuser Light');
  assert.equal(optPresets.length, 18, 'Optical Matrix & Diffuser Light must contain exactly 18 presets');

  const shaders = buildOpticalMatrixShaders('');
  assert.equal(Object.keys(shaders).length, 18, 'optical-matrix-shaders.js must export exactly 18 shaders');

  const usedShaderModes = new Set();
  for (const p of optPresets) {
    assert.equal(p.engine, 'webgl');
    assert.ok(shaders[p.shaderMode], `missing optical shader for ${p.id}: ${p.shaderMode}`);
    assert.ok(shaders[p.shaderMode].includes('void main()'), `optical shader ${p.shaderMode} missing main()`);
    assert.equal(usedShaderModes.has(p.shaderMode), false, `duplicate optical shaderMode: ${p.shaderMode}`);
    usedShaderModes.add(p.shaderMode);
  }
});

test('Spectrometers & Lab Instruments suite registers 27 unique lab instruments (26 LabSpectrometerSuite + 1 LabR128Suite)', () => {
  const labPresets = PRESETS.filter((p) => p.category === 'Spectrometers & Lab Instruments');
  assert.equal(labPresets.length, 27, 'Spectrometers & Lab Instruments must contain exactly 27 presets');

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
  assert.ok(GALLERY_REALMS.length >= 6 && GALLERY_REALMS.length <= 8);

  const counts = computeSuiteCounts(ALL_PRESETS, ['topo-swiss-alpine', 'spec-vna-smith'], ['spec-rtsa-dpx'], { includeArchive: true });
  assert.equal(counts.All, ALL_PRESETS.length);
  assert.equal(counts.Favorites, 2);
  assert.equal(counts.Recent, 1);
  assert.equal(counts['Cinema 3D Showcase'], 42);
  assert.equal(counts['Optical Matrix & Diffuser Light'], 18);
  assert.equal(counts['Topographical Atlas'], 18);
  assert.equal(counts['Spectrometers & Lab Instruments'], 27);
  assert.equal(counts['3D Worlds'], WORLD_3D_PRESETS.length);
});

test('filterAndSortPresets supports multi-token search, tier & archive filtering, Directory fallback, recents order, and active vs archive ranking', () => {
  const lidarHits = filterAndSortPresets(ALL_PRESETS, { category: 'Directory', search: 'airborne lidar', includeArchive: true });
  assert.ok(lidarHits.some((p) => p.id === 'topo-lidar-pointcloud'));

  const smithHits = filterAndSortPresets(ALL_PRESETS, { category: 'Spectrometers & Lab Instruments', search: 'smith vna' });
  assert.equal(smithHits.length, 1);
  assert.equal(smithHits[0].id, 'spec-vna-smith');

  // Default studio view excludes archive presets
  const defaultAll = filterAndSortPresets(ALL_PRESETS, { category: 'All' });
  assert.ok(defaultAll.length > 0);
  assert.ok(defaultAll.every((p) => p.tier !== 'archive'), 'Default gallery must exclude archive presets');

  // Culled Volcano stays out of active view and still ranks #1 inside archive
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Volcano' }).length, 0);
  const volcanoHits = filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Volcano', includeArchive: true });
  assert.equal(volcanoHits[0]?.id, 'cin3d-caldera-infrasound', 'Archive Volcano search must rank Caldera #1');

  const only3d = filterAndSortPresets(ALL_PRESETS, { category: 'All', engineFilter: 'webgl' });
  const active3dCount = WORLD_3D_PRESETS.filter((p) => p.tier !== 'archive').length;
  assert.equal(only3d.length, active3dCount);
  assert.ok(only3d.every((p) => (p.engine === 'webgl' || p.engine === 'cinema3d') && p.tier !== 'archive'));

  const only3dWithArchive = filterAndSortPresets(ALL_PRESETS, { category: 'All', engineFilter: 'webgl', includeArchive: true });
  assert.equal(only3dWithArchive.length, WORLD_3D_PRESETS.length);

  const onlyCinema = filterAndSortPresets(ALL_PRESETS, { category: 'All', engineFilter: 'cinema3d' });
  assert.equal(onlyCinema.length, 14);
  assert.ok(onlyCinema.every((p) => p.engine === 'cinema3d'));

  // Active surviving Cinema 3D + Wave 3 & Phase 7 sound-art flagship rankings
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'turntable' })[0]?.id, 'cin3d-sony-turntable');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Supernova' })[0]?.id, 'cin3d-supernova-pulsar');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Ferrofluid Crown' })[0]?.id, 'cin3d-ferrofluid-crown');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Ferrofluid' })[0]?.id, 'cin3d-cymatic-ferrofluid-plate');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Curl Accelerator' })[0]?.id, 'cin3d-kinetic-curl-accelerator');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Cymatic Plate' })[0]?.id, 'cin3d-cymatic-ferrofluid-plate');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Deep Web Laser' })[0]?.id, 'cin3d-deepweb-laser-matrix');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Ikeda Pyro' })[0]?.id, 'cin3d-ikeda-acoustic-pyro');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Vector Horizon Highway' })[0]?.id, 'cin3d-vector-highway');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Wellenwanne' })[0]?.id, 'cin3d-wellenwanne-caustics');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'XY Vector Lissajous' })[0]?.id, 'cin3d-xy-vector-oscilloscope');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Synchromy' })[0]?.id, 'cin3d-synchromy-light-organ');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Chladni Monolith' })[0]?.id, 'cin3d-chladni-resonant-monolith');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Kymatics Levitator' })[0]?.id, 'cin3d-kymatics-acoustic-levitator');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Chromesthesia Harp' })[0]?.id, 'cin3d-chromesthesia-glass-harp');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'SDP-EP9ES' })[0]?.id, 'hw-sony-sdp-ep9es');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'CDP-R10' })[0]?.id, 'hw-sony-cdp-r10');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Transfer Coherence' })[0]?.id, 'lab-transfer-coherence');
  assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'R128 Radar' })[0]?.id, 'lab-r128-radar');

  // Culled Cinema 3D searches remain accessible strictly with includeArchive: true
  for (const [q, id] of [
    ['Fog Matrix', 'cin3d-fog-matrix'],
    ['monorail', 'cin3d-metro-monorail'],
    ['hydrothermal', 'cin3d-hydrothermal-vents'],
    ['Kyoto Bamboo', 'cin3d-kyoto-bamboo-rain'],
    ['Venice Canal', 'cin3d-venice-canal'],
    ['Cosmic Web', 'cin3d-cosmic-web'],
    ['LIGO', 'cin3d-ligo-chirp'],
    ['Gargantua Accretion', 'cin3d-gargantua-accretion'],
    ['Anamorphic', 'cin3d-anamorphic-rig'],
    ['Bose-Einstein', 'cin3d-bose-einstein'],
    ['Rose Window', 'cin3d-cathedral-rose'],
    ['Holographic Stage', 'cin3d-holographic-stage'],
    ['Neon Tubing Gallery', 'cin3d-neon-gallery'],
    ['Schlieren Mach', 'cin3d-schlieren-mach'],
    ['Starling Murmuration', 'cin3d-starling-murmuration'],
    ['Brutalist Light Shafts', 'cin3d-brutalist-sanctuary'],
  ]) {
    assert.equal(filterAndSortPresets(ALL_PRESETS, { category: 'All', search: q, includeArchive: true })[0]?.id, id);
  }

  const only2dActive = filterAndSortPresets(ALL_PRESETS, { category: 'All', engineFilter: 'canvas', includeArchive: false });
  assert.ok(only2dActive.length > 0 && only2dActive.every((p) => p.tier === 'hardware'));

  const only2dFull = filterAndSortPresets(ALL_PRESETS, { category: 'All', engineFilter: 'canvas', includeArchive: true });
  assert.equal(only2dFull.length, PRESETS.length);
  assert.ok(only2dFull.every((p) => p.engine !== 'webgl' && p.engine !== 'cinema3d'));

  const recents = ['spec-vna-smith', 'topo-wireframe-valley', 'spec-rtsa-dpx'];
  const recentList = filterAndSortPresets(ALL_PRESETS, { category: 'Recent', recents });
  assert.deepEqual(recentList.map((p) => p.id), recents);

  const az = filterAndSortPresets(ALL_PRESETS, { category: 'Topographical Atlas', sort: 'az' });
  assert.equal(az.length, 1);
  for (let i = 1; i < az.length; i++) {
    assert.ok(az[i - 1].name.localeCompare(az[i].name) <= 0);
  }

  assert.equal(matchesPresetCategory(WORLD_3D_PRESETS[0], '3D Worlds'), true);
  assert.equal(getSuiteMeta('Cinema 3D Showcase').realmId, 'featured');
  assert.equal(getSuiteMeta('Topographical Atlas').realmId, 'featured');
});
