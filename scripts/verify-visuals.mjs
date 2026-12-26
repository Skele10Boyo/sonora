#!/usr/bin/env node
// Sonora — Permanent Visual, Catalog & Dual-Build Verification Harness
// Run anytime with: node scripts/verify-visuals.mjs

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { PRESETS, WORLD_3D_PRESETS } from '../app/renderer/presets.js';
import {
  VALID_TIERS,
  TIER_BADGES,
  UPGRADE_REPLACES_MAP,
  buildTierAuditReport,
  resolvePresetRedirect,
  getPlaybackPool,
} from '../app/renderer/catalog-tiers.js';
import { filterAndSortPresets } from '../app/renderer/gallery-taxonomy.js';
import { buildDirectoryIndex, filterSplitDeckPresets } from '../app/renderer/directory-modes-data.js';

const rootDir = path.resolve(import.meta.dirname, '..');
const ALL_PRESETS = [...PRESETS, ...WORLD_3D_PRESETS];
const failures = [];

function check(cond, msg) {
  if (!cond) failures.push(msg);
}

// 1. Catalog 4-Tier Schema & Integrity
const idSet = new Set();
for (const p of ALL_PRESETS) {
  check(Boolean(p.id) && !idSet.has(p.id), `Duplicate or empty preset id: ${p.id}`);
  idSet.add(p.id);
  check(VALID_TIERS.includes(p.tier), `Invalid tier "${p.tier}" on ${p.id}`);
  check(p.engineBadge === TIER_BADGES[p.tier], `Mismatched engineBadge "${p.engineBadge}" on ${p.id}`);
  check(typeof p.qualityScore === 'number' && p.qualityScore >= 1.0 && p.qualityScore <= 10.0, `Invalid qualityScore on ${p.id}`);
  check(p.physicalScaleTier === 1 || p.physicalScaleTier === 2 || p.physicalScaleTier === 3, `Invalid physicalScaleTier on ${p.id}`);
  if (p.tier === 'archive') {
    check(['high', 'medium', 'low'].includes(p.upgradePriority), `Missing upgradePriority on archive preset ${p.id}`);
  }
}

// 2. Acyclic replacesId Graph & Transparent Redirects (never redirect into archive)
for (const [newId, oldId] of Object.entries(UPGRADE_REPLACES_MAP)) {
  check(idSet.has(newId), `UPGRADE_REPLACES_MAP target missing: ${newId}`);
  check(idSet.has(oldId), `UPGRADE_REPLACES_MAP legacy source missing: ${oldId}`);
  check(oldId !== newId, `Self-referential replacesId on ${newId}`);
  const targetPreset = ALL_PRESETS.find((p) => p.id === newId);
  const redir = resolvePresetRedirect(oldId, ALL_PRESETS);
  if (targetPreset?.tier !== 'archive') {
    check(redir.resolvedId === newId && redir.redirectedFrom === oldId, `Redirect failed for active ${oldId} -> expected ${newId}, got ${redir.resolvedId}`);
  } else {
    check(redir.resolvedId === oldId && redir.redirectedFrom === null, `Archived redirect must be blocked for ${oldId} -> ${newId}, got ${redir.resolvedId}`);
  }
}

// 3. Zero Archive Leakage & Search Ranking
const defaultPlayback = getPlaybackPool(ALL_PRESETS, { includeArchive: false });
check(defaultPlayback.length > 0 && defaultPlayback.every((p) => p.tier !== 'archive'), 'Default playback pool leaked archive presets');

const defaultGallery = filterAndSortPresets(ALL_PRESETS, { category: 'All', includeArchive: false });
check(defaultGallery.every((p) => p.tier !== 'archive'), 'Default gallery leaked archive presets');

const volcanoHidden = filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Volcano', includeArchive: false });
check(volcanoHidden.length === 0, 'Culled Volcano preset leaked into active Atlas search');
const volcanoArchive = filterAndSortPresets(ALL_PRESETS, { category: 'All', search: 'Volcano', includeArchive: true });
check(volcanoArchive[0]?.id === 'cin3d-caldera-infrasound', `Archive Atlas search "Volcano" ranked ${volcanoArchive[0]?.id} instead of cin3d-caldera-infrasound`);

for (const [query, expectedId] of [
  ['Supernova', 'cin3d-supernova-pulsar'],
  ['2465B', 'scope-tek-2465b'],
  ['Marantz 2130', 'scope-marantz-2130'],
  ['McIntosh MPI-4', 'scope-mcintosh-mpi4'],
  ['545B', 'scope-tek-545b'],
  ['1720', 'scope-tek-1720'],
  ['turntable', 'cin3d-sony-turntable'],
  ['CERN LHC', 'cin3d-cern-lhc'],
  ['Ferrofluid', 'cin3d-cymatic-ferrofluid-plate'],
  ['Tesla Plasma', 'cin3d-tesla-plasma'],
  ['Infinity Mirror', 'cin3d-infinity-mirror'],
  ['Kinetic LED Chandelier', 'cin3d-kinetic-chandelier'],
  ['Bloch Sphere', 'cin3d-quantum-bloch'],
  ['Curl Accelerator', 'cin3d-kinetic-curl-accelerator'],
  ['Cymatic Plate', 'cin3d-cymatic-ferrofluid-plate'],
  ['Deep Web Laser', 'cin3d-deepweb-laser-matrix'],
  ['Ikeda Pyro', 'cin3d-ikeda-acoustic-pyro'],
  ['Vector Horizon Highway', 'cin3d-vector-highway'],
  ['Wellenwanne', 'cin3d-wellenwanne-caustics'],
  ['XY Vector Lissajous', 'cin3d-xy-vector-oscilloscope'],
  ['Protrude Flow', 'cin3d-protrude-flow-ferro'],
  ['Synchromy', 'cin3d-synchromy-light-organ'],
]) {
  const hits = filterAndSortPresets(ALL_PRESETS, { category: 'All', search: query, includeArchive: false });
  check(hits[0]?.id === expectedId, `Atlas search "${query}" ranked ${hits[0]?.id} instead of ${expectedId}`);
}

const dirIdx = buildDirectoryIndex(ALL_PRESETS);
const supernovaSplit = filterSplitDeckPresets(dirIdx.items, { search: 'Supernova', includeArchive: false });
check(supernovaSplit[0]?.id === 'cin3d-supernova-pulsar', `Split-Deck search "Supernova" ranked ${supernovaSplit[0]?.id} instead of cin3d-supernova-pulsar`);

// 4. docs/UPGRADE_QUEUE.json Verification
const queuePath = path.join(rootDir, 'docs', 'UPGRADE_QUEUE.json');
check(fs.existsSync(queuePath), 'Missing docs/UPGRADE_QUEUE.json');
let queueDoc = null;
if (fs.existsSync(queuePath)) {
  queueDoc = JSON.parse(fs.readFileSync(queuePath, 'utf8'));
  check(Array.isArray(queueDoc.top25UpgradeQueue) && queueDoc.top25UpgradeQueue.length === 25,
    'docs/UPGRADE_QUEUE.json must contain exactly 25 ranked archive entries');
  check(Array.isArray(queueDoc.completedUpgrades) && queueDoc.completedUpgrades.filter((u) => u.batch === 'Batch 1').length === 5,
    'docs/UPGRADE_QUEUE.json must record all 5 Batch 1 upgrades as completed');
  check(queueDoc.completedUpgrades.filter((u) => u.batch === 'Batch 4 (Upgrade Queue #1–#5)').length === 5,
    'docs/UPGRADE_QUEUE.json must record all 5 Batch 4 upgrades as completed');
  check(queueDoc.completedUpgrades.filter((u) => u.batch === 'Batch 5 (Upgrade Queue #1–#5)').length === 5,
    'docs/UPGRADE_QUEUE.json must record all 5 Batch 5 upgrades as completed');
  check(queueDoc.completedUpgrades.filter((u) => u.batch === 'Batch 6 (Upgrade Queue #1–#5)').length === 5,
    'docs/UPGRADE_QUEUE.json must record all 5 Batch 6 upgrades as completed');
  check(queueDoc.completedUpgrades.filter((u) => u.batch === 'Kinetic Transformation (Track D)').length >= 4,
    'docs/UPGRADE_QUEUE.json must record Track D kinetic flagships as completed');
  check(queueDoc.completedUpgrades.filter((u) => u.batch === 'Phase 4 Wave 3 (Sound-Art Kinetic Flagships)').length === 4,
    'docs/UPGRADE_QUEUE.json must record all 4 Phase 4 Wave 3 sound-art kinetic flagships as completed');
  for (const entry of queueDoc.top25UpgradeQueue || []) {
    const p = ALL_PRESETS.find((x) => x.id === entry.id);
    check(Boolean(p && p.tier === 'archive'), `Upgrade queue entry ${entry.id} is not a valid archive preset`);
  }
}

// 5. Dual-Build Artifact Parity (server.mjs + sonora-standalone.html)
const serverPath = path.join(rootDir, 'server.mjs');
const bundlePath = path.join(rootDir, 'sonora-standalone.html');
check(fs.existsSync(serverPath), 'Missing server.mjs');
if (fs.existsSync(bundlePath)) {
  const html = fs.readFileSync(bundlePath, 'utf8');
  const gzMatch = html.match(/<script\b(?=[^>]*\bid=["']sonora-gz-payload["'])(?=[^>]*\btype=["']text\/plain["'])[^>]*>([\s\S]*?)<\/script>/i);
  let inspectSrc = html;
  if (gzMatch) {
    check(html.includes('window.__SONORA_BOOT_READY__'), 'sonora-standalone.html missing window.__SONORA_BOOT_READY__ in gzipped wrapper');
    check(html.includes('DecompressionStream'), 'sonora-standalone.html missing DecompressionStream bootstrap in gzipped wrapper');
    const b64 = gzMatch[1].replace(/\s+/g, '');
    try {
      inspectSrc = zlib.gunzipSync(Buffer.from(b64, 'base64')).toString('utf8');
    } catch (err) {
      check(false, `sonora-standalone.html failed to decompress #sonora-gz-payload: ${err.message}`);
      inspectSrc = '';
    }
  }

  if (inspectSrc) {
    const hasBareThree = /^\s*import\s+[^;\n]*from\s+['"]three(?:\/addons\/[^'"]+)?['"]/m.test(inspectSrc);
    check(!hasBareThree, 'sonora-standalone.html contains unresolved bare "three" specifier');
    for (const flagId of [
      'cin3d-supernova-pulsar',
      'scope-tek-2465b',
      'scope-marantz-2130',
      'scope-mcintosh-mpi4',
      'scope-tek-545b',
      'scope-tek-1720',
      'cin3d-sony-turntable',
      'cin3d-cern-lhc',
      'cin3d-ferrofluid-crown',
      'cin3d-tesla-plasma',
      'cin3d-infinity-mirror',
      'cin3d-kinetic-chandelier',
      'cin3d-quantum-bloch',
      'cin3d-kinetic-curl-accelerator',
      'cin3d-cymatic-ferrofluid-plate',
      'cin3d-deepweb-laser-matrix',
      'cin3d-ikeda-acoustic-pyro',
      'cin3d-vector-highway',
      'cin3d-wellenwanne-caustics',
      'cin3d-xy-vector-oscilloscope',
      'cin3d-protrude-flow-ferro',
      'cin3d-synchromy-light-organ',
    ]) {
      check(inspectSrc.includes(flagId), `sonora-standalone.html missing active Cinema 3D preset ${flagId}`);
    }
    check(inspectSrc.includes('NavierStokesSolver'), 'sonora-standalone.html missing GPU NavierStokesSolver');
    check(inspectSrc.includes('CrtBeamEngine'), 'sonora-standalone.html missing GPU CrtBeamEngine');
    check(inspectSrc.includes('renderDeterministicFrame'), 'sonora-standalone.html missing deterministic harness');
  }

  const bundleBytes = Buffer.byteLength(html);
  check(bundleBytes <= 1_450_000, `sonora-standalone.html (${bundleBytes} bytes) exceeds 1,450,000 byte cap`);

  for (const chunkName of [
    'sonora-archive-webgl.js',
    'sonora-archive-cinema.js',
    'sonora-archive-canvas.js',
  ]) {
    const chunkPath = path.join(rootDir, chunkName);
    check(fs.existsSync(chunkPath), `Missing ${chunkName} alongside sonora-standalone.html`);
    if (fs.existsSync(chunkPath)) {
      const chunkSrc = fs.readFileSync(chunkPath, 'utf8');
      try {
        new vm.Script(chunkSrc, { filename: chunkName });
      } catch (err) {
        check(false, `${chunkName} failed syntax validation: ${err.message}`);
      }
    }
  }
} else {
  console.warn('[verify-visuals] Note: sonora-standalone.html not built yet (run npm run build).');
}

const report = buildTierAuditReport(ALL_PRESETS);
console.log('\n=== Sonora Catalog Tier Distribution Summary ===');
console.log(`Total Presets: ${report.totalPresets}`);
for (const tier of VALID_TIERS) {
  const t = report.tiers[tier];
  console.log(`  - ${tier.padEnd(9)} (${t.badge.padEnd(10)}): ${String(t.count).padStart(3)} presets · avg quality ${t.avgQualityScore.toFixed(2)}/10`);
}
console.log(`  - Curated Studio Default (cinema3d + webgl2): ${report.studioDefaultCount}`);
console.log(`  - Active Non-Archive Pool:                    ${report.activeNonArchiveCount}`);
console.log(`  - Physical Scale Tiers: T1=${report.physicalScaleTiers[1]}, T2=${report.physicalScaleTiers[2]}, T3=${report.physicalScaleTiers[3]}`);
if (queueDoc?.top25UpgradeQueue) {
  console.log('\nTop 5 Archive-to-Cinema3D Upgrade Queue:');
  for (const item of queueDoc.top25UpgradeQueue.slice(0, 5)) {
    console.log(`  ${item.rank}. ${item.id} (${item.name}) — score ${item.conceptImpactScore} [${item.category}]`);
  }
}

if (failures.length) {
  console.error('\n[verify-visuals] FAILED checks:');
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}

console.log('\n[verify-visuals] All catalog, tiering, redirect, queue, and dual-build checks PASSED.\n');
