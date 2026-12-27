#!/usr/bin/env node
// Sonora — Permanent Visual, Catalog & Dual-Build Verification Harness
// Run anytime with: node scripts/verify-visuals.mjs

import fs from 'node:fs';
import path from 'node:path';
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
const ACTIVE_PRESETS = ALL_PRESETS.filter((p) => p.tier !== 'archive');
const failures = [];

function check(cond, msg) {
  if (!cond) failures.push(msg);
}

// 1. Catalog 4-Tier Schema & Integrity
check(ALL_PRESETS.length >= 30, `Expected >= 30 presets in catalog, got ${ALL_PRESETS.length}`);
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
check(
  defaultPlayback.length === ACTIVE_PRESETS.length && defaultPlayback.every((p) => p.tier !== 'archive'),
  `Expected ${ACTIVE_PRESETS.length} active presets in playback pool, got ${defaultPlayback.length}`
);

const defaultGallery = filterAndSortPresets(ALL_PRESETS, { category: 'All', includeArchive: false });
check(
  defaultGallery.length === ACTIVE_PRESETS.length && defaultGallery.every((p) => p.tier !== 'archive'),
  `Expected ${ACTIVE_PRESETS.length} active presets in gallery, got ${defaultGallery.length}`
);

const zeroArchive = ALL_PRESETS.filter((p) => p.tier === 'archive');
check(zeroArchive.length === 0, `Expected 0 archive presets, found ${zeroArchive.length}`);

for (const [query, expectedId] of [
  ['Supernova', 'cin3d-supernova-pulsar'],
  ['turntable', 'cin3d-sony-turntable'],
  ['Ferrofluid Crown', 'cin3d-ferrofluid-crown'],
  ['Curl Accelerator', 'cin3d-kinetic-curl-accelerator'],
  ['Cymatic Plate', 'cin3d-cymatic-ferrofluid-plate'],
  ['Deep Web Laser', 'cin3d-deepweb-laser-matrix'],
  ['Ikeda Pyro', 'cin3d-ikeda-acoustic-pyro'],
  ['Horizon Highway', 'cin3d-vector-highway'],
  ['Wellenwanne', 'cin3d-wellenwanne-caustics'],
  ['XY Vector Lissajous', 'cin3d-xy-vector-oscilloscope'],
  ['Synchromy', 'cin3d-synchromy-light-organ'],
  ['Chromesthesia Harp', 'cin3d-chromesthesia-glass-harp'],
  ['Hokusai', 'cin3d-hokusai-woodblock-crest'],
  ['Wyland', 'cin3d-wyland-abyssal-caustics'],
  ['Kurokawa', 'cin3d-kurokawa-unfold-nebula'],
  ['Biophony', 'cin3d-biophony-spectral-tapestry'],
  ['RSA5126B', 'spec-rtsa-dpx'],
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
  const expectedCinema = ALL_PRESETS.filter((p) => p.tier === 'cinema3d').length;
  const expectedWebgl = ALL_PRESETS.filter((p) => p.tier === 'webgl2').length;
  const expectedHw = ALL_PRESETS.filter((p) => p.tier === 'hardware').length;
  check(queueDoc.totalPresets === ALL_PRESETS.length, `docs/UPGRADE_QUEUE.json totalPresets must be ${ALL_PRESETS.length}, got ${queueDoc.totalPresets}`);
  check(queueDoc.activeNonArchiveCount === ACTIVE_PRESETS.length, `docs/UPGRADE_QUEUE.json activeNonArchiveCount must be ${ACTIVE_PRESETS.length}, got ${queueDoc.activeNonArchiveCount}`);
  check(queueDoc.tiers?.cinema3d?.count === expectedCinema, `docs/UPGRADE_QUEUE.json cinema3d count must be ${expectedCinema}, got ${queueDoc.tiers?.cinema3d?.count}`);
  check(queueDoc.tiers?.webgl2?.count === expectedWebgl, `docs/UPGRADE_QUEUE.json webgl2 count must be ${expectedWebgl}, got ${queueDoc.tiers?.webgl2?.count}`);
  check(queueDoc.tiers?.hardware?.count === expectedHw, `docs/UPGRADE_QUEUE.json hardware count must be ${expectedHw}, got ${queueDoc.tiers?.hardware?.count}`);
  check(queueDoc.tiers?.archive?.count === 0, `docs/UPGRADE_QUEUE.json archive count must be 0, got ${queueDoc.tiers?.archive?.count}`);
  check(Array.isArray(queueDoc.top25UpgradeQueue) && queueDoc.top25UpgradeQueue.length === 0,
    'docs/UPGRADE_QUEUE.json top25UpgradeQueue must be empty [] in 0-archive catalog');
  check(Array.isArray(queueDoc.completedUpgrades) && queueDoc.completedUpgrades.every((u) => u && u.cinema3dId),
    'docs/UPGRADE_QUEUE.json completedUpgrades must be a valid array');
}

// 5. Dual-Build Artifact Parity (server.mjs + clean uncompressed native sonora-standalone.html)
const serverPath = path.join(rootDir, 'server.mjs');
const bundlePath = path.join(rootDir, 'sonora-standalone.html');
check(fs.existsSync(serverPath), 'Missing server.mjs');
if (fs.existsSync(bundlePath)) {
  const html = fs.readFileSync(bundlePath, 'utf8');
  check(!html.includes('sonora-gz-payload'), 'sonora-standalone.html must NOT use Base64 gzip payload wrapping');
  check(!html.includes('DecompressionStream'), 'sonora-standalone.html must NOT use DecompressionStream wrapping');
  check(html.includes('<style>') && html.includes('window.__SONORA_BOOT_READY__'), 'sonora-standalone.html must inline native <style> and boot readiness promise');

  const hasBareThree = /^\s*import\s+[^;\n]*from\s+['"]three(?:\/addons\/[^'"]+)?['"]/m.test(html);
  check(!hasBareThree, 'sonora-standalone.html contains unresolved bare "three" specifier');
  for (const p of ACTIVE_PRESETS) {
    check(html.includes(p.id), `sonora-standalone.html missing active preset ${p.id}`);
  }
  check(html.includes('NavierStokesSolver'), 'sonora-standalone.html missing GPU NavierStokesSolver');
  check(html.includes('renderDeterministicFrame'), 'sonora-standalone.html missing deterministic harness');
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

if (failures.length) {
  console.error('\n[verify-visuals] FAILED checks:');
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}

console.log('\n[verify-visuals] All catalog, tiering, redirect, queue, and standalone build checks PASSED.\n');
