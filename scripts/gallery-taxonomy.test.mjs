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

test('Topographical Atlas suite registers 20 unique 3D presets wired to 20 distinct WebGL shaders', () => {
  const topoPresets = WORLD_3D_PRESETS.filter((p) => p.category === 'Topographical Atlas');
  assert.equal(topoPresets.length, 20, 'Topographical Atlas must contain exactly 20 presets');

  const shaders = buildTopoShaders('');
  assert.equal(Object.keys(shaders).length, 20, 'topo-shaders.js must export exactly 20 shaders');

  const usedShaderModes = new Set();
  for (const p of topoPresets) {
    assert.equal(p.engine, 'webgl');
    assert.ok(shaders[p.shaderMode], `missing topo shader for ${p.id}: ${p.shaderMode}`);
    assert.equal(usedShaderModes.has(p.shaderMode), false, `duplicate topo shaderMode: ${p.shaderMode}`);
    usedShaderModes.add(p.shaderMode);
  }
});

test('Optical Matrix & Diffuser Light suite registers 20 unique 3D presets wired to 20 distinct WebGL shaders', () => {
  const optPresets = WORLD_3D_PRESETS.filter((p) => p.category === 'Optical Matrix & Diffuser Light');
  assert.equal(optPresets.length, 20, 'Optical Matrix & Diffuser Light must contain exactly 20 presets');

  const shaders = buildOpticalMatrixShaders('');
  assert.equal(Object.keys(shaders).length, 20, 'optical-matrix-shaders.js must export exactly 20 shaders');

  const usedShaderModes = new Set();
  for (const p of optPresets) {
    assert.equal(p.engine, 'webgl');
    assert.ok(shaders[p.shaderMode], `missing optical shader for ${p.id}: ${p.shaderMode}`);
    assert.ok(shaders[p.shaderMode].includes('void main()'), `optical shader ${p.shaderMode} missing main()`);
    assert.equal(usedShaderModes.has(p.shaderMode), false, `duplicate optical shaderMode: ${p.shaderMode}`);
    usedShaderModes.add(p.shaderMode);
  }
});

test('Spectrometers & Lab Instruments suite registers 30 unique lab instruments wired to LabSpectrometerSuite', () => {
  const labPresets = PRESETS.filter((p) => p.category === 'Spectrometers & Lab Instruments');
  assert.equal(labPresets.length, 30, 'Spectrometers & Lab Instruments must contain exactly 30 presets');

  const labSrc = fs.readFileSync(path.join(rootDir, 'app', 'renderer', 'lab-spectrometer-suite.js'), 'utf8');
  const usedModes = new Set();
  for (const p of labPresets) {
    assert.equal(p.engine, 'canvas');
    assert.ok(p.canvasMode.startsWith('spec-'), `expected spec-* mode for ${p.id}`);
    assert.equal(usedModes.has(p.canvasMode), false, `duplicate lab canvasMode: ${p.canvasMode}`);
    usedModes.add(p.canvasMode);
    assert.ok(labSrc.includes(`'${p.canvasMode}'`), `lab-spectrometer-suite.js must implement ${p.canvasMode}`);
  }
});

test('GALLERY_REALMS covers 100% of PRESET_CATEGORIES with zero orphaned suites', () => {
  const orphans = findOrphanCategories(PRESET_CATEGORIES);
  assert.deepEqual(orphans, [], `orphaned categories not assigned to any Realm: ${orphans.join(', ')}`);
  assert.ok(GALLERY_REALMS.length >= 6 && GALLERY_REALMS.length <= 8);

  const counts = computeSuiteCounts(ALL_PRESETS, ['topo-swiss-alpine', 'spec-vna-smith'], ['spec-tek-crt']);
  assert.equal(counts.All, ALL_PRESETS.length);
  assert.equal(counts.Favorites, 2);
  assert.equal(counts.Recent, 1);
  assert.equal(counts['Optical Matrix & Diffuser Light'], 20);
  assert.equal(counts['Topographical Atlas'], 20);
  assert.equal(counts['Spectrometers & Lab Instruments'], 30);
  assert.equal(counts['3D Worlds'], WORLD_3D_PRESETS.length);
});

test('filterAndSortPresets supports multi-token search, engine filtering, Directory fallback, recents order, and sorting', () => {
  const lidarHits = filterAndSortPresets(ALL_PRESETS, { category: 'Directory', search: 'airborne lidar' });
  assert.ok(lidarHits.some((p) => p.id === 'topo-lidar-pointcloud'));

  const smithHits = filterAndSortPresets(ALL_PRESETS, { category: 'Spectrometers & Lab Instruments', search: 'smith vna' });
  assert.equal(smithHits.length, 1);
  assert.equal(smithHits[0].id, 'spec-vna-smith');

  const only3d = filterAndSortPresets(ALL_PRESETS, { category: 'All', engineFilter: 'webgl' });
  assert.equal(only3d.length, WORLD_3D_PRESETS.length);
  assert.ok(only3d.every((p) => p.engine === 'webgl'));

  const only2d = filterAndSortPresets(ALL_PRESETS, { category: 'All', engineFilter: 'canvas' });
  assert.equal(only2d.length, PRESETS.length);
  assert.ok(only2d.every((p) => p.engine !== 'webgl'));

  const recents = ['spec-vna-smith', 'topo-swiss-alpine', 'spec-tek-crt'];
  const recentList = filterAndSortPresets(ALL_PRESETS, { category: 'Recent', recents });
  assert.deepEqual(recentList.map((p) => p.id), recents);

  const az = filterAndSortPresets(ALL_PRESETS, { category: 'Topographical Atlas', sort: 'az' });
  assert.equal(az.length, 20);
  for (let i = 1; i < az.length; i++) {
    assert.ok(az[i - 1].name.localeCompare(az[i].name) <= 0);
  }

  assert.equal(matchesPresetCategory(WORLD_3D_PRESETS[0], '3D Worlds'), true);
  assert.equal(getSuiteMeta('Topographical Atlas').realmId, 'featured');
});
