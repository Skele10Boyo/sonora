import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SCALE_TIERS,
  AudioBallisticsDriver,
} from '../app/renderer/audio-ballistics.js';
import {
  computeAdaptiveCameraDistance,
  FrameTimeGovernor,
  tileableFbm2D,
  tileableVoronoi2D,
  evalVolcanoTerrain,
  evalBlackbodyHDR,
} from '../app/renderer/cinema-math.js';
import { PRESETS, CINEMA_3D_PRESETS, WORLD_3D_PRESETS } from '../app/renderer/presets.js';
import { CINEMA_SCENE_MODES } from '../app/renderer/cinema-scenes.js';

const rootDir = path.resolve(import.meta.dirname, '..');

test('AudioBallisticsDriver enforces Tier 1 geological/cosmic inertia cap and finite envelopes', () => {
  const driver = new AudioBallisticsDriver(SCALE_TIERS.TIER_1_COSMIC);

  // Quiet frames establish baseline
  for (let i = 0; i < 60; i++) {
    driver.update({ bass: 0.08, mid: 0.06, high: 0.04, energy: 0.07 }, 1 / 60);
  }
  const quietInc = driver.state.incandescence;
  assert.ok(driver.state.simRate >= 0.99 && driver.state.simRate <= 1.15);

  // Extreme drum/sub transient: internal energy rises, simRate strictly clamped (no arcade speedup)
  for (let i = 0; i < 12; i++) {
    driver.update({ bass: 1.0, mid: 0.92, high: 0.98, energy: 1.0 }, 1 / 60);
  }
  assert.ok(driver.state.incandescence > quietInc + 0.15, 'Incandescence must surge on bass peaks');
  assert.ok(driver.state.simRate <= 1.0 + SCALE_TIERS.TIER_1_COSMIC.maxSimSpeedBoost + 0.001,
    `Tier 1 simRate ${driver.state.simRate} must not exceed inertia cap`);
  assert.ok(driver.state.shockwaveCount >= 1, 'Strong bass onset should trigger a shockwave');
  assert.ok(driver.state.shockwavePhase >= 0 && driver.state.shockwavePhase <= 1);
  assert.ok(Number.isFinite(driver.state.tremorX) && Number.isFinite(driver.state.tremorY));

  // Subsequent hits inside cooldown must not spam shockwaves (0.45s Tier 1 kinetic cooldown)
  const countAfterFirst = driver.state.shockwaveCount;
  for (let i = 0; i < 10; i++) {
    driver.update({ bass: 1.0, mid: 0.9, high: 0.9, energy: 1.0 }, 1 / 60);
  }
  assert.equal(driver.state.shockwaveCount, countAfterFirst, 'Shockwave cooldown must prevent beat spam');

  // NaN / null audio inputs stay completely safe and finite
  driver.update({ bass: Number.NaN, mid: undefined, high: Number.POSITIVE_INFINITY, energy: -5 }, 1 / 60);
  for (const [k, v] of Object.entries(driver.state)) {
    if (v instanceof Float32Array) {
      assert.ok(v.every(Number.isFinite), `Ballistics array "${k}" must remain finite`);
    } else if (typeof v === 'string') {
      assert.ok(v.length > 0, `Ballistics string field "${k}" must remain non-empty`);
    } else {
      assert.ok(Number.isFinite(v), `Ballistics field "${k}" must remain finite, got ${v}`);
    }
  }
});

test('computeAdaptiveCameraDistance pulls back safely for 4:3 and holds panoramic framing on 32:9', () => {
  const dist4x3 = computeAdaptiveCameraDistance({ baseDist: 20, vFovDeg: 42, aspect: 4 / 3, heroHalfWidth: 7.5 });
  const dist16x9 = computeAdaptiveCameraDistance({ baseDist: 20, vFovDeg: 42, aspect: 16 / 9, heroHalfWidth: 7.5 });
  const dist21x9 = computeAdaptiveCameraDistance({ baseDist: 20, vFovDeg: 42, aspect: 21 / 9, heroHalfWidth: 7.5 });
  const dist32x9 = computeAdaptiveCameraDistance({ baseDist: 20, vFovDeg: 42, aspect: 32 / 9, heroHalfWidth: 7.5 });

  assert.ok(dist4x3 > dist16x9, `4:3 distance (${dist4x3}) must pull back compared to 16:9 (${dist16x9})`);
  assert.ok(dist16x9 >= dist21x9 && dist21x9 >= dist32x9, 'Ultrawide framing should hold or gently tighten');
  assert.ok(dist32x9 >= 20 * 0.93 && dist4x3 <= 20 * 1.47, 'Distances must remain within safe bounds');
});

test('FrameTimeGovernor defaults to unleashed (locked tier 0) and applies 30-frame hysteresis in adaptive mode', () => {
  // Default hardware governor stays locked at tier 0 in unleashed mode
  const defaultGov = new FrameTimeGovernor({ windowSize: 30, downgradeMs: 15.5, upgradeMs: 12.5, cooldownFrames: 30, isSoftwareGl: false });
  assert.equal(defaultGov.mode, 'unleashed');
  assert.equal(defaultGov.tier, 0);
  for (let i = 0; i < 60; i++) defaultGov.recordFrame(32.0);
  assert.equal(defaultGov.tier, 0, 'Unleashed governor must never downgrade on slow frames');

  // Explicit adaptive mode enforces 30-frame hysteresis
  const gov = new FrameTimeGovernor({ mode: 'adaptive', windowSize: 30, downgradeMs: 15.5, upgradeMs: 12.5, cooldownFrames: 30 });
  assert.equal(gov.mode, 'adaptive');
  assert.equal(gov.tier, 0);

  // Feed 29 slow frames: must not downgrade before full window
  for (let i = 0; i < 29; i++) gov.recordFrame(19.0);
  assert.equal(gov.tier, 0);

  // 30th slow frame triggers smooth step down to tier 1
  gov.recordFrame(19.0);
  assert.equal(gov.tier, 1);

  // Feed fast frames during cooldown: must stay at tier 1 until cooldown elapses
  for (let i = 0; i < 15; i++) gov.recordFrame(9.0);
  assert.equal(gov.tier, 1);

  // Sustained fast frames past cooldown step back up to tier 0
  for (let i = 0; i < 50; i++) gov.recordFrame(8.5);
  assert.equal(gov.tier, 0);

  // Software WebGL lock keeps deterministic budget without MSAA
  const swGov = new FrameTimeGovernor({ isSoftwareGl: true });
  swGov.recordFrame(25.0);
  const swBudget = swGov.getBudget(2, 2.0, 2560);
  assert.equal(swBudget.dpr, 1.0);
  assert.equal(swBudget.msaaSamples, 0);
});

test('Procedural tileable noise, Voronoi fissures, caldera terrain, and HDR blackbody ramp are mathematically valid', () => {
  // Seamless periodicity check on tileable fBm & Voronoi
  const f0 = tileableFbm2D(0.0, 0.37, 8, 4, 17);
  const f1 = tileableFbm2D(1.0, 0.37, 8, 4, 17);
  assert.ok(Math.abs(f0 - f1) < 1e-6, `tileableFbm2D must wrap seamlessly: ${f0} vs ${f1}`);

  const v0 = tileableVoronoi2D(0.25, 0.0, 6, 31);
  const v1 = tileableVoronoi2D(0.25, 1.0, 6, 31);
  assert.ok(Math.abs(v0.edge - v1.edge) < 1e-6, `tileableVoronoi2D must wrap seamlessly: ${v0.edge} vs ${v1.edge}`);
  assert.ok(v0.edge >= 0 && v0.f1 >= 0);

  // Caldera topography: crater rim rises above crater throat (centered at x=0, z=-4.5) and flanks extend across 32:9
  const throat = evalVolcanoTerrain(0, -4.5);
  const rim = evalVolcanoTerrain(4.4, -4.5);
  const flankFar = evalVolcanoTerrain(42.0, -4.5);
  assert.ok(rim.y > throat.y, `Caldera rim (${rim.y}) must rise above crater depression (${throat.y})`);
  assert.ok(throat.magma > 0.5, `Crater throat must be molten (magma=${throat.magma})`);
  assert.ok(Number.isFinite(flankFar.y), 'Distant 32:9 mountain flanks must evaluate cleanly');

  // HDR blackbody ramp exceeds 1.0 luminance at incandescent temperatures for selective bloom
  const [cr, cg] = evalBlackbodyHDR(0.1, 1.0);
  const [mr, mg] = evalBlackbodyHDR(0.95, 2.8);
  assert.ok(cr < 0.5 && cg < 0.2, 'Cool crust stays well below bloom threshold');
  assert.ok(mr > 2.0 && mg > 1.5, 'Incandescent magma core must exceed 1.0 HDR luminance');
});

test('All active Cinema 3D presets (0 archive) are registered and match CINEMA_SCENE_MODES', () => {
  const all = [...PRESETS, ...WORLD_3D_PRESETS];
  const cinemaPresets = all.filter((p) => p.tier === 'cinema3d');
  assert.ok(cinemaPresets.length >= 16, `Expected >= 16 cinema3d presets, got ${cinemaPresets.length}`);
  assert.equal(CINEMA_3D_PRESETS.length, cinemaPresets.length);
  assert.equal(CINEMA_SCENE_MODES.length, cinemaPresets.length);

  const seenIds = new Set();
  const scenesSrc = fs.readFileSync(path.join(rootDir, 'app', 'renderer', 'cinema-scenes.js'), 'utf8');
  for (const p of CINEMA_3D_PRESETS) {
    assert.ok(p.id && !seenIds.has(p.id), `Unique cinema3d preset id required: ${p.id}`);
    seenIds.add(p.id);
    assert.equal(p.engine, 'cinema3d');
    assert.equal(p.tier, 'cinema3d', `${p.id} must remain active cinema3d`);
    assert.equal(p.engineBadge, '3D HDR');
    assert.ok(CINEMA_SCENE_MODES.includes(p.cinemaMode), `CINEMA_SCENE_MODES missing '${p.cinemaMode}' for ${p.id}`);
    assert.ok(scenesSrc.includes(`'${p.cinemaMode}'`), `cinema-scenes.js must register active mode '${p.cinemaMode}'`);
    assert.equal(p.category, 'Cinema 3D Showcase');
    assert.ok(WORLD_3D_PRESETS.some((w) => w.id === p.id), `${p.id} must be included in WORLD_3D_PRESETS`);
  }
});

test('GPU Navier-Stokes fluid-solver profiles pass 300-frame peak-audio stability, divergence reduction & 4:3-to-32:9 adaptive budgets', async () => {
  const {
    FLUID_PROFILES,
    computeFluidGridBudget,
    runCpuNavierStokesStabilityCheck,
  } = await import('../app/renderer/fluid-solver.js');

  // 1. All 4 physical profiles exist and pass 300-frame peak-audio (1.0) zero-NaN bounded stability + divergence reduction
  for (const profileName of ['magma', 'ink', 'ocean', 'storm']) {
    assert.ok(FLUID_PROFILES[profileName], `Missing fluid profile: ${profileName}`);
    const res = runCpuNavierStokesStabilityCheck({
      profileName,
      steps: 300,
      width: 24,
      height: 16,
      peakAudio: 1.0,
    });
    assert.equal(res.nanCount, 0, `${profileName} produced NaN/Infinity over 300 peak-audio frames`);
    assert.ok(Number.isFinite(res.maxSpeed) && res.maxSpeed <= res.maxVelocityCap + 1e-4,
      `${profileName} velocity ${res.maxSpeed} exceeded cap ${res.maxVelocityCap}`);
    assert.ok(Number.isFinite(res.maxDye) && res.maxDye > 0.05 && res.maxDye <= 2.01,
      `${profileName} scalar dye ${res.maxDye} out of healthy bounded range`);
    assert.ok(res.divergenceReduced,
      `${profileName} pressure projection must reduce divergence (${res.maxDivAfterProj} < ${res.maxDivBeforeProj})`);
    assert.ok(res.totalEnergy > 0.001, `${profileName} fluid energy must remain alive under audio excitation`);
  }

  // 2. Aspect-matched circular grid budgets from 4:3 to 32:9 + Smart Native defaults (velH 256, velW 912, dyeW 1024 ultrawide, Jacobi 12)
  const b43 = computeFluidGridBudget({ aspect: 4 / 3, qualityTier: 0, isSoftwareGl: false, baseJacobiIterations: 12 });
  const b169 = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 0, isSoftwareGl: false, baseJacobiIterations: 12 });
  const b329 = computeFluidGridBudget({ aspect: 32 / 9, qualityTier: 0, isSoftwareGl: false, baseJacobiIterations: 12 });
  assert.ok(Math.abs(b43.velWidth / b43.velHeight - 4 / 3) < 0.08, '4:3 grid must preserve circular vortex aspect');
  assert.ok(Math.abs(b169.velWidth / b169.velHeight - 16 / 9) < 0.08, '16:9 grid must preserve circular vortex aspect');
  assert.ok(Math.abs(b329.velWidth / b329.velHeight - 32 / 9) < 0.14, '32:9 grid must preserve circular vortex aspect');
  assert.equal(b169.velHeight, 256, 'Smart Native 16:9 velocity height must default to 256');
  assert.equal(b329.velWidth, 912, 'Smart Native 32:9 velocity width must cap at 912');
  assert.equal(b329.dyeWidth, 1024, 'Smart Native 32:9 ultrawide dye width must cap at 1024');
  assert.ok(b169.dyeWidth > b169.velWidth, 'Dye/Scalar FBO must run at higher resolution than velocity FBO');

  // FrameTimeGovernor stepping down Jacobi iterations smoothly under adaptive tiers; software capped <= 144 / <= 512 / <= 8
  const bTier0 = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 0, isSoftwareGl: false, baseJacobiIterations: 12 });
  const bTier2 = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 2, isSoftwareGl: false, baseJacobiIterations: 12 });
  const bTier3 = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 3, isSoftwareGl: false, baseJacobiIterations: 12 });
  const bDefaultT0 = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 0, isSoftwareGl: false });
  const bDefaultT3 = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 3, isSoftwareGl: false });
  const bSw = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 0, isSoftwareGl: true, baseJacobiIterations: 12 });
  assert.equal(bTier0.jacobiIterations, 12);
  assert.ok(bTier2.jacobiIterations < bTier0.jacobiIterations, 'Higher governor tier must lower Jacobi iterations');
  assert.ok(bTier3.jacobiIterations < bTier2.jacobiIterations && bTier3.jacobiIterations >= 6, 'Tier 3 Jacobi must step down cleanly with floor 6');
  assert.equal(bDefaultT0.jacobiIterations, 12);
  assert.equal(bDefaultT3.jacobiIterations, 6);
  assert.ok(bSw.velHeight <= 144, `Software velHeight ${bSw.velHeight} must be <= 144`);
  assert.ok(bSw.dyeWidth <= 512, `Software dyeWidth ${bSw.dyeWidth} must be <= 512`);
  assert.ok(bSw.jacobiIterations <= 8, `Software jacobiIterations ${bSw.jacobiIterations} must be <= 8`);
});

test('Cinema 3D VFX modules (planar-reflection, volumetric-strata) evaluate physically valid math & budgets', async () => {
  const { computeReflectionResolution, REFLECTION_EXCLUDE_LAYER } = await import('../app/renderer/planar-reflection.js');
  const { createVolumetricNoise3D, createBlueNoiseTexture } = await import('../app/renderer/volumetric-strata.js');

  // Planar reflection resolution Smart Native budgets: cap 1920x720 (4K/5K 16:9 -> 1280x720, 5K 32:9 -> 1920x540), software -> 640x360
  assert.equal(REFLECTION_EXCLUDE_LAYER, 2);
  const res4k169 = computeReflectionResolution(3840, 2160, 0, false);
  const res5k169 = computeReflectionResolution(5120, 2880, 0, false);
  const res5kT0 = computeReflectionResolution(5120, 1440, 0, false);
  const res5kT2 = computeReflectionResolution(5120, 1440, 2, false);
  const resSw169 = computeReflectionResolution(1920, 1080, 0, true);
  const resSwWide = computeReflectionResolution(2560, 1080, 0, true);
  assert.deepEqual({ w: res4k169.width, h: res4k169.height }, { w: 1280, h: 720 }, '4K 16:9 reflection RT must cap at 1280x720');
  assert.deepEqual({ w: res5k169.width, h: res5k169.height }, { w: 1280, h: 720 }, '5K 16:9 reflection RT must cap at 1280x720');
  assert.deepEqual({ w: res5kT0.width, h: res5kT0.height }, { w: 1920, h: 540 }, '5K 32:9 reflection RT must cap at 1920x540');
  assert.ok(res5kT2.scale < res5kT0.scale, 'Higher governor tier must lower reflection scale');
  assert.deepEqual({ w: resSw169.width, h: resSw169.height }, { w: 640, h: 360 }, 'Software 16:9 reflection RT must cap at 640x360');
  assert.ok(resSwWide.width <= 640 && resSwWide.height <= 360, 'Software ultrawide reflection RT must stay within 640x360');

  // 3D volumetric Data3DTexture & blue-noise texture synthesize deterministically
  const n3d = createVolumetricNoise3D(16);
  const bn = createBlueNoiseTexture(32);
  assert.equal(n3d.image.width, 16);
  assert.equal(n3d.image.depth, 16);
  assert.equal(n3d.image.data.length, 16 * 16 * 16 * 4);
  assert.equal(bn.image.width, 32);
  assert.equal(bn.image.data.length, 32 * 32 * 4);
  n3d.dispose();
  bn.dispose();
});

test('Ballistics response modes scale attack/release while strictly preserving Tier 1 mass inertia cap', () => {
  const fastDriver = new AudioBallisticsDriver(SCALE_TIERS.TIER_1_COSMIC, 'fast');
  const smoothDriver = new AudioBallisticsDriver(SCALE_TIERS.TIER_1_COSMIC, 'smooth');

  for (let i = 0; i < 6; i++) {
    fastDriver.update({ bass: 0.95, mid: 0.7, high: 0.6, energy: 0.9 }, 1 / 60);
    smoothDriver.update({ bass: 0.95, mid: 0.7, high: 0.6, energy: 0.9 }, 1 / 60);
  }
  assert.ok(fastDriver.state.incandescence > smoothDriver.state.incandescence,
    'Fast ballistics must ramp internal energy quicker than Smooth mode');
  assert.ok(fastDriver.state.simRate <= 1.0 + SCALE_TIERS.TIER_1_COSMIC.maxSimSpeedBoost + 0.001,
    'Fast ballistics must NEVER break Tier 1 mass simRate cap');

  fastDriver.setResponseMode('analog');
  assert.equal(fastDriver.responseMode, 'analog');
});

test('FrameTimeGovernor.setTargetFps dynamically adjusts frame-time budgets', () => {
  const gov = new FrameTimeGovernor();
  gov.setTargetFps(120);
  assert.ok(gov.downgradeMs < 8.4 && gov.upgradeMs < gov.downgradeMs, '120 FPS target should tighten frame budgets');
  gov.setTargetFps(60);
  assert.ok(gov.downgradeMs <= 8.3 && gov.upgradeMs <= 6.2, '60 FPS target must enforce <= 8.3ms GPU target');
  gov.setTargetFps(0);
  assert.equal(gov.targetFps, 0);
});

test('4-Tier Catalog Schema, acyclic replacesId redirects, playback pool, and UPGRADE_QUEUE.json invariants hold', async () => {
  const { PRESETS } = await import('../app/renderer/presets.js');
  const {
    VALID_TIERS,
    TIER_BADGES,
    UPGRADE_REPLACES_MAP,
    resolvePresetRedirect,
    getPlaybackPool,
    buildTierAuditReport,
  } = await import('../app/renderer/catalog-tiers.js');

  const all = [...PRESETS, ...WORLD_3D_PRESETS];
  const ids = new Set();
  for (const p of all) {
    assert.ok(p.id && !ids.has(p.id), `Unique preset ID required: ${p.id}`);
    ids.add(p.id);
    assert.ok(VALID_TIERS.includes(p.tier), `Valid tier required on ${p.id}`);
    assert.equal(p.engineBadge, TIER_BADGES[p.tier], `Badge mismatch on ${p.id}`);
    assert.ok(p.qualityScore >= 1.0 && p.qualityScore <= 10.0, `Quality score out of range on ${p.id}`);
    assert.ok([1, 2, 3].includes(p.physicalScaleTier), `Physical scale tier invalid on ${p.id}`);
    if (p.tier === 'archive') {
      assert.ok(['high', 'medium', 'low'].includes(p.upgradePriority), `Archive upgradePriority required on ${p.id}`);
    }
  }

  // Acyclic replacesId & transparent redirects (never redirect into archive)
  for (const [upgradeId, legacyId] of Object.entries(UPGRADE_REPLACES_MAP)) {
    assert.ok(ids.has(upgradeId), `Upgrade target missing: ${upgradeId}`);
    assert.ok(ids.has(legacyId), `Legacy ID missing: ${legacyId}`);
    assert.notEqual(legacyId, upgradeId);
    const target = all.find((x) => x.id === upgradeId);
    const r = resolvePresetRedirect(legacyId, all);
    if (target?.tier !== 'archive') {
      assert.equal(r.resolvedId, upgradeId);
      assert.equal(r.redirectedFrom, legacyId);
    } else {
      assert.equal(r.resolvedId, legacyId);
      assert.equal(r.redirectedFrom, null);
    }
    const rExplicit = resolvePresetRedirect(legacyId, all, { allowArchived: true });
    assert.equal(rExplicit.resolvedId, legacyId);
    assert.equal(rExplicit.redirectedFrom, null);
  }

  // Default playback pool excludes archive
  const pool = getPlaybackPool(all, { includeArchive: false });
  assert.ok(pool.length > 0 && pool.every((p) => p.tier !== 'archive'), 'Playback pool must exclude archive by default');

  // Audit report + UPGRADE_QUEUE.json parity + active WebGL2 pool quality >= 8.5
  const report = buildTierAuditReport(all);
  const activePresets = all.filter((p) => p.tier !== 'archive');
  const cinemaCount = all.filter((p) => p.tier === 'cinema3d').length;
  const webglCount = all.filter((p) => p.tier === 'webgl2').length;
  const hwCount = all.filter((p) => p.tier === 'hardware').length;
  const archiveCount = all.filter((p) => p.tier === 'archive').length;
  assert.ok(all.length >= 30, `Expected >= 30 active presets, got ${all.length}`);
  assert.equal(archiveCount, 0, 'Catalog must contain zero archive presets');
  assert.equal(cinemaCount + webglCount + hwCount + archiveCount, all.length);
  assert.ok(cinemaCount >= 16);
  assert.ok(webglCount >= 9);
  assert.ok(hwCount >= 18);
  assert.equal(report.totalPresets, all.length);
  assert.equal(report.activeNonArchiveCount, activePresets.length);
  assert.equal(report.tiers.cinema3d.count, cinemaCount);
  assert.equal(report.tiers.webgl2.count, webglCount);
  assert.equal(report.tiers.hardware.count, hwCount);
  assert.equal(report.tiers.archive.count, archiveCount);
  assert.ok(report.tiers.webgl2.avgQualityScore >= 8.5, `Active WebGL2 avg quality (${report.tiers.webgl2.avgQualityScore}) must stay >= 8.5`);
  const queueJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'docs', 'UPGRADE_QUEUE.json'), 'utf8'));
  assert.equal(queueJson.top25UpgradeQueue.length, 0);
  assert.equal(queueJson.totalPresets, all.length);
  assert.equal(queueJson.activeNonArchiveCount, activePresets.length);
  assert.equal(queueJson.tiers.cinema3d.count, cinemaCount);
  assert.equal(queueJson.tiers.webgl2.count, webglCount);
  assert.equal(queueJson.tiers.hardware.count, hwCount);
  assert.equal(queueJson.tiers.archive.count, 0);
  assert.ok(Array.isArray(queueJson.completedUpgrades), 'UPGRADE_QUEUE.json completedUpgrades must be an array');
});

test('Audio DSP Intelligence: Spectral Flux, Centroid, Macro-Phrase Breakdown/Drop, Living Idle, Trigger & Hilbert Quadrature', async () => {
  const { extractTriggeredScopeFrame } = await import('../app/renderer/audio-ballistics.js');
  const driver = new AudioBallisticsDriver(SCALE_TIERS.TIER_3_OPTICAL);

  // 1. Silent idle raises idleBlend cleanly without NaNs
  const zeroBins = new Uint8Array(128);
  for (let i = 0; i < 90; i++) {
    driver.update({ bass: 0, mid: 0, high: 0, energy: 0, bins: zeroBins }, 1 / 60);
  }
  assert.ok(driver.state.idleBlend > 0.7, `Silent idle must engage idleBlend, got ${driver.state.idleBlend}`);

  // 2. Build macro-phrase baseline, drop into breakdown, then fire a bright transient drop
  const warmBins = new Uint8Array(128);
  for (let i = 0; i < 128; i++) warmBins[i] = i < 20 ? 180 : 30;
  for (let i = 0; i < 180; i++) {
    driver.update({ bass: 0.72, mid: 0.55, high: 0.25, energy: 0.65, bins: warmBins }, 1 / 60);
  }
  const warmCentroid = driver.state.spectralCentroid;
  assert.ok(driver.state.macroRms > 0.25, 'Macro-phrase rolling RMS must accumulate');

  // Breakdown dip
  for (let i = 0; i < 40; i++) {
    driver.update({ bass: 0.1, mid: 0.12, high: 0.08, energy: 0.1, bins: zeroBins }, 1 / 60);
  }
  assert.ok(driver.state.isBreakdown > 0.4, `Breakdown detector must engage during quiet trough, got ${driver.state.isBreakdown}`);

  // Sudden bright drop -> high spectral flux, higher centroid, dropEnergy burst
  const brightBins = new Uint8Array(128);
  for (let i = 0; i < 128; i++) brightBins[i] = i > 40 ? 235 : 190;
  driver.update({ bass: 0.96, mid: 0.88, high: 0.95, energy: 0.94, bins: brightBins }, 1 / 60);
  assert.ok(driver.state.spectralFlux > 0.15, `Sudden onset must spike spectralFlux, got ${driver.state.spectralFlux}`);
  assert.ok(driver.state.spectralCentroid > warmCentroid, 'Bright spectrum must lift spectralCentroid');
  assert.ok(driver.state.dropEnergy > 0.3, `Post-breakdown slam must trigger dropEnergy, got ${driver.state.dropEnergy}`);

  // 3. Rising-edge zero-crossing trigger + 9-tap FIR Hilbert quadrature R synthesis on mono input
  const N = 1024;
  const SRC = 2048;
  const monoSine = new Float32Array(SRC);
  for (let i = 0; i < SRC; i++) {
    // Phase-shifted sine wave so trigger must find rising zero crossing
    monoSine[i] = Math.sin((i / N) * Math.PI * 2 * 6 + 1.37);
  }
  const outL = new Float32Array(N);
  const outR = new Float32Array(N);
  const holdoff = { lastTriggerIdx: 0, triggered: false };
  const res = extractTriggeredScopeFrame(
    { timeL: monoSine, timeR: monoSine }, // identical mono source -> triggers Hilbert 90-degree quadrature synthesis
    outL,
    outR,
    1.2,
    0,
    holdoff
  );
  assert.equal(res.isMono, true, 'Identical L/R mono signal must be detected as mono and trigger Hilbert synthesis');
  assert.equal(res.triggered, true, 'Rising-edge zero-crossing trigger must lock on periodic waveform');
  assert.ok(Math.abs(outL[0]) < 0.22, `Triggered waveform must start near zero crossing, got ${outL[0]}`);
  assert.ok(outL[2] > outL[0], 'Triggered waveform must start on rising slope');

  // Verify quadrature orthogonality: dot(outL, outR) should be near 0 while outR carries strong RMS energy
  let dot = 0;
  let energyL = 0;
  let energyR = 0;
  for (let i = 16; i < N - 16; i++) {
    dot += outL[i] * outR[i];
    energyL += outL[i] * outL[i];
    energyR += outR[i] * outR[i];
  }
  const corr = Math.abs(dot) / (Math.sqrt(energyL * energyR) + 1e-6);
  assert.ok(energyR > energyL * 0.25, 'Synthesized Hilbert R channel must have substantial signal energy');
  assert.ok(corr < 0.25, `Hilbert quadrature R channel must be ~90deg out of phase with L (corr=${corr})`);

  // 4. Living Idle baseline synthesizes smooth non-zero trace at energy: 0
  const idleRes = extractTriggeredScopeFrame(null, outL, outR, 0.5, 1.0, holdoff);
  assert.equal(idleRes.effectiveIdle, 1.0);
  let idlePeak = 0;
  for (let i = 0; i < N; i++) idlePeak = Math.max(idlePeak, Math.abs(outL[i]), Math.abs(outR[i]));
  assert.ok(idlePeak > 0.15 && idlePeak < 0.75, `Living Idle must synthesize graceful breathing baseline, got peak=${idlePeak}`);
});

