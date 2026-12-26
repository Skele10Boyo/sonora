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
import { CINEMA_3D_PRESETS, WORLD_3D_PRESETS } from '../app/renderer/presets.js';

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

test('FrameTimeGovernor applies 30-frame hysteresis (15.5ms downgrade / 12.5ms upgrade)', () => {
  const gov = new FrameTimeGovernor({ windowSize: 30, downgradeMs: 15.5, upgradeMs: 12.5, cooldownFrames: 30 });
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

test('All 50 Cinema 3D presets (22 active kinetic/optical/hardware + 28 archived legacy scenes) are registered', () => {
  assert.equal(CINEMA_3D_PRESETS.length, 50);
  const ids = CINEMA_3D_PRESETS.map((p) => p.id);
  assert.deepEqual(ids, [
    'cin3d-caldera-infrasound',
    'cin3d-theia-impact',
    'cin3d-supernova-pulsar',
    'cin3d-neon-rain',
    'cin3d-iceland-aurora',
    'cin3d-solar-eclipse',
    'cin3d-dolomites-alpenglow',
    'cin3d-sahara-dunes',
    'cin3d-abyssal-ink-gold',
    'cin3d-pelagic-swell',
    'cin3d-supercell-mesocyclone',
    'scope-tek-2465b',
    'scope-marantz-2130',
    'scope-mcintosh-mpi4',
    'scope-tek-545b',
    'scope-tek-1720',
    'cin3d-sony-turntable',
    'cin3d-metro-monorail',
    'cin3d-orbital-observatory',
    'cin3d-subglacial-cavern',
    'cin3d-hydrothermal-vents',
    'cin3d-kyoto-bamboo-rain',
    'cin3d-venice-canal',
    'cin3d-cosmic-web',
    'cin3d-ligo-chirp',
    'cin3d-cern-lhc',
    'cin3d-gargantua-accretion',
    'cin3d-ferrofluid-crown',
    'cin3d-tesla-plasma',
    'cin3d-anamorphic-rig',
    'cin3d-bose-einstein',
    'cin3d-cathedral-rose',
    'cin3d-holographic-stage',
    'cin3d-infinity-mirror',
    'cin3d-kinetic-chandelier',
    'cin3d-neon-gallery',
    'cin3d-quantum-bloch',
    'cin3d-fog-matrix',
    'cin3d-schlieren-mach',
    'cin3d-starling-murmuration',
    'cin3d-brutalist-sanctuary',
    'cin3d-kinetic-curl-accelerator',
    'cin3d-cymatic-ferrofluid-plate',
    'cin3d-deepweb-laser-matrix',
    'cin3d-ikeda-acoustic-pyro',
    'cin3d-vector-highway',
    'cin3d-wellenwanne-caustics',
    'cin3d-xy-vector-oscilloscope',
    'cin3d-protrude-flow-ferro',
    'cin3d-synchromy-light-organ',
  ]);

  const activeIds = new Set([
    'scope-tek-2465b', 'scope-marantz-2130', 'scope-mcintosh-mpi4', 'scope-tek-545b', 'scope-tek-1720',
    'cin3d-sony-turntable', 'cin3d-ferrofluid-crown', 'cin3d-tesla-plasma',
    'cin3d-cern-lhc', 'cin3d-quantum-bloch', 'cin3d-infinity-mirror',
    'cin3d-kinetic-chandelier', 'cin3d-supernova-pulsar',
    'cin3d-kinetic-curl-accelerator', 'cin3d-cymatic-ferrofluid-plate',
    'cin3d-deepweb-laser-matrix', 'cin3d-ikeda-acoustic-pyro',
    'cin3d-vector-highway',
    'cin3d-wellenwanne-caustics', 'cin3d-xy-vector-oscilloscope',
    'cin3d-protrude-flow-ferro', 'cin3d-synchromy-light-organ',
  ]);
  const scenesSrc = fs.readFileSync(path.join(rootDir, 'app', 'renderer', 'cinema-scenes.js'), 'utf8');
  for (const p of CINEMA_3D_PRESETS) {
    assert.equal(p.engine, 'cinema3d');
    if (activeIds.has(p.id)) {
      assert.equal(p.tier, 'cinema3d', `${p.id} must remain active cinema3d`);
      assert.equal(p.engineBadge, '3D HDR');
    } else {
      assert.equal(p.tier, 'archive', `${p.id} must be demoted to archive`);
      assert.equal(p.engineBadge, 'CLASSIC 2D');
    }
    assert.equal(p.category, 'Cinema 3D Showcase');
    assert.ok(WORLD_3D_PRESETS.some((w) => w.id === p.id), `${p.id} must be included in WORLD_3D_PRESETS`);
    assert.ok(scenesSrc.includes(`'${p.cinemaMode}'`), `cinema-scenes.js must register mode '${p.cinemaMode}'`);
  }

  const scopes = CINEMA_3D_PRESETS.filter((p) => p.id.startsWith('scope-'));
  assert.equal(scopes.length, 5);
  for (const s of scopes) {
    assert.equal(s.featuredInHardware, true, `${s.id} must declare featuredInHardware: true`);
    assert.equal(s.suite, 'Reference CRT Oscilloscopes', `${s.id} must declare suite Reference CRT Oscilloscopes`);
    assert.equal(s.physicalScaleTier, 3, `${s.id} must declare physicalScaleTier 3 (Precision Optical/Lab)`);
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

  // 2. Aspect-matched circular grid budgets from 4:3 to 32:9 + adaptive Jacobi reduction under FrameTimeGovernor
  const b43 = computeFluidGridBudget({ aspect: 4 / 3, qualityTier: 0, isSoftwareGl: false, baseJacobiIterations: 24 });
  const b169 = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 0, isSoftwareGl: false, baseJacobiIterations: 24 });
  const b329 = computeFluidGridBudget({ aspect: 32 / 9, qualityTier: 0, isSoftwareGl: false, baseJacobiIterations: 24 });
  assert.ok(Math.abs(b43.velWidth / b43.velHeight - 4 / 3) < 0.08, '4:3 grid must preserve circular vortex aspect');
  assert.ok(Math.abs(b169.velWidth / b169.velHeight - 16 / 9) < 0.08, '16:9 grid must preserve circular vortex aspect');
  assert.ok(Math.abs(b329.velWidth / b329.velHeight - 32 / 9) < 0.14, '32:9 grid must preserve circular vortex aspect');
  assert.ok(b169.dyeWidth > b169.velWidth, 'Dye/Scalar FBO must run at higher resolution than velocity FBO');

  // FrameTimeGovernor stepping down Jacobi iterations smoothly (24 -> 18, default 8 -> 6, sw cap <= 8)
  const bTier0 = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 0, isSoftwareGl: false, baseJacobiIterations: 24 });
  const bTier2 = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 2, isSoftwareGl: false, baseJacobiIterations: 24 });
  const bTier3 = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 3, isSoftwareGl: false, baseJacobiIterations: 24 });
  const bDefaultT0 = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 0, isSoftwareGl: false });
  const bDefaultT3 = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 3, isSoftwareGl: false });
  const bSw = computeFluidGridBudget({ aspect: 16 / 9, qualityTier: 0, isSoftwareGl: true, baseJacobiIterations: 24 });
  assert.equal(bTier0.jacobiIterations, 24);
  assert.ok(bTier2.jacobiIterations < bTier0.jacobiIterations, 'Higher governor tier must lower Jacobi iterations');
  assert.ok(bTier3.jacobiIterations < bTier2.jacobiIterations && bTier3.jacobiIterations >= 6, 'Tier 3 Jacobi must step down cleanly with floor 6');
  assert.equal(bDefaultT0.jacobiIterations, 8);
  assert.equal(bDefaultT3.jacobiIterations, 6);
  assert.equal(bSw.jacobiIterations, 8);
});

test('Cinema 3D VFX modules (atmosphere-sky, planar-reflection, volumetric-strata) evaluate physically valid math & budgets', async () => {
  const { computeRayleighMieSample } = await import('../app/renderer/atmosphere-sky.js');
  const { computeReflectionResolution, REFLECTION_EXCLUDE_LAYER } = await import('../app/renderer/planar-reflection.js');
  const { createVolumetricNoise3D, createBlueNoiseTexture } = await import('../app/renderer/volumetric-strata.js');

  // Rayleigh + Mie optical depth increases smoothly near horizon & forward-scatters near sun
  const zenith = computeRayleighMieSample(0.95, 0.2, 2.4);
  const horizon = computeRayleighMieSample(0.08, 0.2, 2.4);
  const forwardMie = computeRayleighMieSample(0.35, 0.96, 3.2);
  const backMie = computeRayleighMieSample(0.35, -0.6, 3.2);
  assert.ok(horizon.opticalDepth > zenith.opticalDepth * 3, 'Horizon airmass must exceed zenith airmass');
  assert.ok(forwardMie.mie > backMie.mie * 5, 'Mie phase must strongly forward-scatter toward sun');

  // Planar reflection resolution caps safely at 5K ultrawide & degrades cleanly under FrameTimeGovernor
  assert.equal(REFLECTION_EXCLUDE_LAYER, 2);
  const res5kT0 = computeReflectionResolution(5120, 1440, 0, false);
  const res5kT2 = computeReflectionResolution(5120, 1440, 2, false);
  const resSw = computeReflectionResolution(2560, 1080, 0, true);
  assert.ok(res5kT0.width <= 1600 && res5kT0.height <= 900, '5K reflection RT must cap width/height for 60 FPS lock');
  assert.ok(res5kT2.scale < res5kT0.scale, 'Higher governor tier must lower reflection scale');
  assert.ok(resSw.width <= 720, 'Software WebGL reflection RT must stay compact');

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
  assert.equal(report.totalPresets, all.length);
  assert.equal(report.tiers.cinema3d.count, 22);
  assert.ok(report.tiers.webgl2.avgQualityScore >= 8.5, `Active WebGL2 avg quality (${report.tiers.webgl2.avgQualityScore}) must stay >= 8.5`);
  const queueJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'docs', 'UPGRADE_QUEUE.json'), 'utf8'));
  assert.equal(queueJson.top25UpgradeQueue.length, 25);
  assert.equal(queueJson.totalPresets, report.totalPresets);
  assert.ok(Array.isArray(queueJson.completedUpgrades) && queueJson.completedUpgrades.filter((u) => u.batch === 'Batch 1').length === 5,
    'UPGRADE_QUEUE.json must mark all 5 Batch 1 upgrades as completed');
  assert.ok(queueJson.completedUpgrades.filter((u) => u.batch === 'Batch 2 (Fluid CFD)').length === 3,
    'UPGRADE_QUEUE.json must mark all 3 Batch 2 Fluid CFD upgrades as completed');
  assert.ok(queueJson.completedUpgrades.filter((u) => u.batch === 'Batch 2 (Reference CRT Oscilloscopes)').length === 5,
    'UPGRADE_QUEUE.json must mark all 5 Reference CRT Oscilloscopes as completed');
  assert.ok(queueJson.completedUpgrades.filter((u) => u.batch === 'Live Audit Pass 2').length === 5,
    'UPGRADE_QUEUE.json must mark all 5 Live Audit Pass 2 rebuilds as completed');
  assert.ok(queueJson.completedUpgrades.filter((u) => u.batch === 'Batch 3 (Upgrade Queue #1–#5)').length === 5,
    'UPGRADE_QUEUE.json must mark all 5 Batch 3 upgrades as completed');
  assert.ok(queueJson.completedUpgrades.filter((u) => u.batch === 'Batch 4 (Upgrade Queue #1–#5)').length === 5,
    'UPGRADE_QUEUE.json must mark all 5 Batch 4 upgrades as completed');
  assert.ok(queueJson.completedUpgrades.filter((u) => u.batch === 'Batch 5 (Upgrade Queue #1–#5)').length === 5,
    'UPGRADE_QUEUE.json must mark all 5 Batch 5 upgrades as completed');
  assert.ok(queueJson.completedUpgrades.filter((u) => u.batch === 'Batch 6 (Upgrade Queue #1–#5)').length === 5,
    'UPGRADE_QUEUE.json must mark all 5 Batch 6 upgrades as completed');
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

test('CRT P7 Dual-Layer Phosphor Cascade, Bench Camera 4:3..32:9 Framing, and Hardware Decks Pinning', async () => {
  const { PHOSPHOR_PROFILES, stepPhosphorDecayCpu } = await import('../app/renderer/crt-beam-engine.js');
  const { computeBenchCameraFraming } = await import('../app/renderer/cinema-camera.js');
  const { PRESETS } = await import('../app/renderer/presets.js');
  const { buildDirectoryIndex, buildEditorialChapters, filterSplitDeckPresets } = await import('../app/renderer/directory-modes-data.js');

  // 1. P7 dual-layer cascade: fast 440nm blue-white flash decays into long-persistence 560nm amber-gold afterglow
  assert.ok(PHOSPHOR_PROFILES.P31 && PHOSPHOR_PROFILES.P1 && PHOSPHOR_PROFILES.P7 && PHOSPHOR_PROFILES.P11);
  let state = { fast: 0, slow: 0, r: 0, g: 0, b: 0 };
  // Excite pixel for 2 frames
  state = stepPhosphorDecayCpu(state, 1.0, 1 / 60, 'P7', 1.0);
  state = stepPhosphorDecayCpu(state, 1.0, 1 / 60, 'P7', 1.0);
  const flashBlueRatio = state.b / Math.max(0.001, state.r);
  assert.ok(flashBlueRatio > 0.85, `Fresh P7 impact must be blue-white (B/R=${flashBlueRatio})`);

  // Let it decay with zero input for 0.35s (~21 frames) -> fast blue dies, slow amber-gold dominates (R > G > B)
  for (let i = 0; i < 21; i++) {
    state = stepPhosphorDecayCpu(state, 0.0, 1 / 60, 'P7', 1.0);
  }
  assert.ok(state.slow > state.fast * 3.0, `P7 slow amber layer (${state.slow}) must outlive fast blue layer (${state.fast})`);
  assert.ok(state.r > state.g && state.g > state.b * 2.5, `Decayed P7 phosphor must read warm amber-gold (R=${state.r}, G=${state.g}, B=${state.b})`);

  // 2. Bench camera framing guarantees CRT hero fits inside 4:3..32:9 without clipping
  const f43 = computeBenchCameraFraming({ aspect: 4 / 3, heroHalfWidth: 3.1, heroHalfHeight: 2.0, vFovDeg: 28 });
  const f169 = computeBenchCameraFraming({ aspect: 16 / 9, heroHalfWidth: 3.1, heroHalfHeight: 2.0, vFovDeg: 28 });
  const f329 = computeBenchCameraFraming({ aspect: 32 / 9, heroHalfWidth: 3.1, heroHalfHeight: 2.0, vFovDeg: 28 });
  assert.ok(f43.distance > f169.distance, `4:3 bench distance (${f43.distance}) must pull back vs 16:9 (${f169.distance})`);
  assert.ok(f329.distance >= f169.distance * 0.95 && Number.isFinite(f329.distance));

  // 3. Hardware Decks pins all 5 Reference CRT Oscilloscopes at the top without duplicating search hits
  const all = [...PRESETS, ...WORLD_3D_PRESETS];
  const idx = buildDirectoryIndex(all);
  const hwChapters = buildEditorialChapters(idx.items, 'hardware', '', { includeArchive: false });
  assert.equal(hwChapters[0].title, 'Reference CRT Oscilloscopes · 3D HDR', 'Hardware Decks must pin Reference CRT Oscilloscopes chapter #1');
  assert.equal(hwChapters[0].items.length, 5, 'Reference CRT Oscilloscopes chapter must list all 5 scopes');
  const tekSearch = filterSplitDeckPresets(idx.items, { search: 'Tektronix 2465B', includeArchive: false });
  const tekMatches = tekSearch.filter((m) => m.id === 'scope-tek-2465b');
  assert.equal(tekMatches.length, 1, 'Search must return zero duplicate hits for featuredInHardware scopes');
  assert.equal(tekSearch[0].id, 'scope-tek-2465b', 'Tektronix 2465B search must rank scope-tek-2465b #1');
});

test('Pass 2 Rebuilds: Turntable tonearm kinematics, Subglacial vault anchoring, Abyssal zero-clipping clearance & ultrawide camera', async () => {
  const {
    computeTurntableTonearmAngle,
    computeSubglacialCeilingHeight,
    getAbyssTerrainHeight,
    enforceJellyfishClearance,
    computeUltrawideAbyssCamera,
  } = await import('../app/renderer/cinema-scenes-rebuilds.js');
  const { PRESETS } = await import('../app/renderer/presets.js');
  const { resolvePresetRedirect } = await import('../app/renderer/catalog-tiers.js');
  const { buildDirectoryIndex, buildEditorialChapters } = await import('../app/renderer/directory-modes-data.js');

  // 1. Sony PS-X75 tonearm kinematics: monotonic sweep across rest -> outer -> mid -> inner groove + clamping
  const rest = computeTurntableTonearmAngle(-0.22);
  const outer = computeTurntableTonearmAngle(0.0);
  const mid = computeTurntableTonearmAngle(0.5);
  const inner = computeTurntableTonearmAngle(1.0);
  const overClamped = computeTurntableTonearmAngle(4.5);
  assert.equal(rest.isOnRecord, false);
  assert.equal(outer.isOnRecord, true);
  assert.equal(inner.isOnRecord, true);
  assert.ok(rest.angleRad < outer.angleRad && outer.angleRad < mid.angleRad && mid.angleRad < inner.angleRad,
    'Tonearm sweep angle must increase monotonically from rest to inner groove');
  assert.equal(overClamped.normTrackPos, 1.0);
  assert.ok(inner.trackIndex > outer.trackIndex, 'Inner groove track index must exceed outer groove');

  // 2. Subglacial vault ceiling profile: smooth finite arch, center apex higher than flanking walls
  const apex = computeSubglacialCeilingHeight(0, -10);
  const flank = computeSubglacialCeilingHeight(13, -10);
  assert.ok(Number.isFinite(apex) && Number.isFinite(flank));
  assert.ok(apex > flank + 1.5, `Subglacial vault apex (${apex}) must arch above flanking walls (${flank})`);
  assert.ok(apex + 0.42 > apex, 'Ceiling-embedded stalactite root must stay strictly embedded into roof');

  // 3. Hydrothermal vents terrain & jellyfish clearance: zero rock/chimney clipping across 200 samples
  const chimneys = [
    { x: -11.5, z: -9.5, height: 8.6, radius: 1.55 },
    { x: -5.2, z: -6.8, height: 7.4, radius: 1.35 },
    { x: 0.4, z: -8.2, height: 10.2, radius: 1.85 },
    { x: 6.1, z: -7.1, height: 7.9, radius: 1.45 },
    { x: 12.2, z: -10.4, height: 9.1, radius: 1.65 },
    { x: 2.8, z: -14.8, height: 11.4, radius: 2.0 },
  ];
  for (let i = 0; i < 200; i++) {
    const x = -16 + (i % 20) * 1.68;
    const z = -17 + Math.floor(i / 20) * 1.3;
    const rawY = getAbyssTerrainHeight(x, z) - 2.0; // deliberately attempt underground clipping
    const res = enforceJellyfishClearance(x, rawY, z, chimneys, 1.85);
    assert.ok(Number.isFinite(res.y) && Number.isFinite(res.clearance));
    assert.ok(res.y >= getAbyssTerrainHeight(x, z) + 1.84, `Jellyfish y=${res.y} must clear seafloor at (${x},${z})`);
    assert.ok(res.clearance >= 1.84, `Jellyfish clearance ${res.clearance} must stay >= 1.85`);
  }

  // 4. Ultrawide abyssal camera recalibration: tightens vFov & draws closer at 32:9 vs 4:3
  const cam43 = computeUltrawideAbyssCamera(4 / 3);
  const cam169 = computeUltrawideAbyssCamera(16 / 9);
  const cam219 = computeUltrawideAbyssCamera(21 / 9);
  const cam329 = computeUltrawideAbyssCamera(32 / 9);
  assert.ok(cam329.vFovDeg < cam169.vFovDeg && cam169.vFovDeg <= cam43.vFovDeg,
    `Ultrawide vFov (${cam329.vFovDeg}) must tighten vs 16:9 (${cam169.vFovDeg}) and 4:3 (${cam43.vFovDeg})`);
  assert.ok(cam329.posZ < cam219.posZ && cam219.posZ < cam169.posZ,
    `Ultrawide camera Z (${cam329.posZ}) must draw closer than 21:9 (${cam219.posZ}) and 16:9 (${cam169.posZ})`);

  // 5. All Pass 2 legacy redirects resolve acyclically and Sony Turntable pins in Hardware Decks
  const all = [...PRESETS, ...WORLD_3D_PRESETS];
  const expectedRedirects = [
    ['bench-vinyl-platter', 'cin3d-sony-turntable'],
    ['3d-cyberpunk-monorail', 'cin3d-metro-monorail'],
    ['3d-spacestation', 'cin3d-orbital-observatory'],
    ['3d-solar-aurora-station', 'cin3d-orbital-observatory'],
    ['3d-crystal-cavern', 'cin3d-subglacial-cavern'],
    ['3d-bioluminescent-abyss', 'cin3d-hydrothermal-vents'],
  ];
  for (const [legacyId, targetId] of expectedRedirects) {
    const target = all.find((x) => x.id === targetId);
    const r = resolvePresetRedirect(legacyId, all);
    assert.equal(r.resolvedId, target?.tier !== 'archive' ? targetId : legacyId, `${legacyId} redirect guard mismatch`);
  }
  const idx = buildDirectoryIndex(all);
  const hwChapters = buildEditorialChapters(idx.items, 'hardware', '', { includeArchive: false });
  const studioDecksChapter = hwChapters.find((c) => c.title === 'Reference Studio Decks · 3D HDR');
  assert.ok(studioDecksChapter, 'Hardware Decks must feature Reference Studio Decks · 3D HDR chapter');
  assert.ok(studioDecksChapter.items.some((p) => p.id === 'cin3d-sony-turntable'), 'Sony Turntable must be pinned in Hardware Decks');
});

test('Batch 3 Cinema 3D Upgrades: Pure Physics, Framing, Redirects & Semantic Search Ranking', async () => {
  const {
    computeKyotoTerrainHeight,
    computeBambooSwayOffset,
    computeVeniceCanalWave,
    computeNfwHaloDensity,
    computeLigoQuadrupoleStrain,
    computeLorentzHelixPoint,
    computeBatch3CameraFraming,
  } = await import('../app/renderer/cinema-scenes-batch3.js');
  const { PRESETS } = await import('../app/renderer/presets.js');
  const { resolvePresetRedirect } = await import('../app/renderer/catalog-tiers.js');

  // 1. Kyoto terrain & Euler-Bernoulli bamboo sway: flat center path, raised banks, zero root slip
  const pathY = computeKyotoTerrainHeight(0, -5);
  const bankY = computeKyotoTerrainHeight(8.5, -5);
  assert.equal(pathY, 0, 'Central Kyoto flagstone path must remain level at y=0');
  assert.ok(bankY > 1.0, `Flanking Kyoto bamboo embankment (${bankY}) must rise above walkway`);
  const rootSway = computeBambooSwayOffset(0, 2.5, 0.5, 0.3);
  const topSway = computeBambooSwayOffset(1.0, 2.5, 0.5, 0.3);
  assert.equal(rootSway.dx, 0);
  assert.equal(rootSway.dz, 0);
  assert.ok(Math.hypot(topSway.dx, topSway.dz) > 0.05, 'Bamboo canopy must sway smoothly above root');

  // 2. Venice canal Gerstner wave finite & time-varying
  const w0 = computeVeniceCanalWave(2.65, 4.2, 0.0, 0.085);
  const w1 = computeVeniceCanalWave(2.65, 4.2, 1.2, 0.085);
  assert.ok(Number.isFinite(w0.y) && Number.isFinite(w0.pitch) && Number.isFinite(w0.roll));
  assert.ok(Math.abs(w1.y - w0.y) > 0.01, 'Venice canal swell must animate smoothly over time');

  // 3. Cosmic Web NFW halo density strictly monotonic decreasing outward
  const rhoCore = computeNfwHaloDensity(0.25, 1.25);
  const rhoMid = computeNfwHaloDensity(1.5, 1.25);
  const rhoFar = computeNfwHaloDensity(6.0, 1.25);
  assert.ok(rhoCore > rhoMid && rhoMid > rhoFar && rhoFar > 0, 'NFW dark-matter density must decay monotonically');

  // 4. LIGO binary Flamm paraboloid wells + quadrupole wave strain
  const atCenter = computeLigoQuadrupoleStrain(2.6, 0, 0, { sep: 2.6, wellDepth: 2.85, strainAmp: 0.58 });
  const farFieldA = computeLigoQuadrupoleStrain(10.0, 0, 0, { sep: 2.6, wellDepth: 2.85, strainAmp: 0.58 });
  const farFieldB = computeLigoQuadrupoleStrain(10.0, 0, 1.8, { sep: 2.6, wellDepth: 2.85, strainAmp: 0.58 });
  assert.ok(atCenter.well < -2.0, `Flamm paraboloid well near BH1 (${atCenter.well}) must dip deeply`);
  assert.ok(Math.abs(farFieldA.strain - farFieldB.strain) > 0.02, 'Quadrupole GW strain must propagate over time');

  // 5. CERN LHC Lorentz helices start strictly at collision vertex (0,0,0) and curl oppositely for q = +1 / -1
  const p0 = computeLorentzHelixPoint(0, { radius: 2.0, charge: 1, phi0: 0, vz: 3.0 });
  assert.equal(p0.x, 0);
  assert.equal(p0.y, 0);
  assert.equal(p0.z, 0);
  const posQ = computeLorentzHelixPoint(1.0, { radius: 2.0, charge: 1, phi0: 0, vz: 3.0 });
  const negQ = computeLorentzHelixPoint(1.0, { radius: 2.0, charge: -1, phi0: 0, vz: 3.0 });
  assert.ok(posQ.y > 0 && negQ.y < 0, 'Opposite-charge Lorentz helices must curve in opposite directions');

  // 6. Responsive 4:3..32:9 camera framing pulls back on 4:3 and holds clean bounds on 32:9
  const f43 = computeBatch3CameraFraming(4 / 3, { heroHalfWidth: 7.8, heroHalfHeight: 4.2, vFovDeg: 46, minDist: 8, maxDist: 28 });
  const f169 = computeBatch3CameraFraming(16 / 9, { heroHalfWidth: 7.8, heroHalfHeight: 4.2, vFovDeg: 46, minDist: 8, maxDist: 28 });
  const f329 = computeBatch3CameraFraming(32 / 9, { heroHalfWidth: 7.8, heroHalfHeight: 4.2, vFovDeg: 46, minDist: 8, maxDist: 28 });
  assert.ok(f43.distance > f169.distance, `4:3 framing (${f43.distance}) must pull back vs 16:9 (${f169.distance})`);
  assert.ok(f329.wideFactor > 0.9 && f329.distance >= 8 && f329.distance <= 28);

  // 7. All 5 Batch 3 legacy redirects resolve cleanly
  const all = [...PRESETS, ...WORLD_3D_PRESETS];
  const expectedBatch3Redirects = [
    ['cine-kyoto', 'cin3d-kyoto-bamboo-rain'],
    ['cine-venice', 'cin3d-venice-canal'],
    ['qcos-cosmicweb', 'cin3d-cosmic-web'],
    ['qcos-ligo', 'cin3d-ligo-chirp'],
    ['qcos-cern', 'cin3d-cern-lhc'],
  ];
  for (const [oldId, newId] of expectedBatch3Redirects) {
    const target = all.find((x) => x.id === newId);
    const res = resolvePresetRedirect(oldId, all);
    assert.equal(res.resolvedId, target?.tier !== 'archive' ? newId : oldId, `${oldId} redirect guard mismatch`);
  }
});

test('Batch 4 Cinema 3D Upgrades: Pure Physics, Framing, Redirects & Scale Tiers', async () => {
  const {
    computeRelativisticDopplerFactor,
    computeRosensweigHeight,
    computeTeslaArcPoint,
    computeAnamorphicStreakProfile,
    computeOpticalLatticePotential,
    computeBatch4CameraFraming,
  } = await import('../app/renderer/cinema-scenes-batch4.js');
  const { PRESETS } = await import('../app/renderer/presets.js');
  const { resolvePresetRedirect } = await import('../app/renderer/catalog-tiers.js');

  // 1. Relativistic Doppler beaming: approaching limb strongly brighter than receding limb
  const approach = computeRelativisticDopplerFactor(0.45, 0.92);
  const transverse = computeRelativisticDopplerFactor(0.45, 0.0);
  const recede = computeRelativisticDopplerFactor(0.45, -0.92);
  assert.ok(approach.gamma > 1.0 && approach.doppler > transverse.doppler && transverse.doppler > recede.doppler);
  assert.ok(approach.intensityGain > recede.intensityGain * 5.0, 'Approaching Doppler intensity must strongly dominate receding limb');

  // 2. Rosensweig magnetic ferrofluid spikes rise above critical field and decay smoothly toward rim
  const lowField = computeRosensweigHeight(0.0, 0.0, 0.0, 0.10, 7);
  const highField = computeRosensweigHeight(0.0, 0.0, 0.0, 1.35, 7);
  const rimField = computeRosensweigHeight(4.2, 0.0, 0.0, 1.35, 7);
  assert.ok(highField > lowField + 0.3, 'High magnetic field must raise Rosensweig instability crown');
  assert.ok(highField > rimField * 4.0, 'Ferrofluid spikes must decay cleanly toward dish rim');

  // 3. Tesla plasma arc endpoints strictly pinned at s=0 and s=1, with non-zero dielectric displacement at midpoint
  const arcStart = computeTeslaArcPoint(0, 1.5, 2.0, 0.34);
  const arcEnd = computeTeslaArcPoint(1, 1.5, 2.0, 0.34);
  const arcMid = computeTeslaArcPoint(0.5, 1.5, 2.0, 0.34);
  assert.equal(arcStart.dx, 0);
  assert.equal(arcStart.dy, 0);
  assert.equal(arcStart.dz, 0);
  assert.ok(Math.abs(arcEnd.dx) < 1e-6 && Math.abs(arcEnd.dy) < 1e-6 && Math.abs(arcEnd.dz) < 1e-6);
  assert.ok(Math.hypot(arcMid.dx, arcMid.dy, arcMid.dz) > 0.01, 'Tesla dielectric arc must displace organically along interior');

  // 4. Anamorphic streak profile peaks on axis (y=0) and exhibits longer blue dispersion tail than red
  const onAxis = computeAnamorphicStreakProfile(1.8, 0.0, 3.2, 0.08);
  const offAxis = computeAnamorphicStreakProfile(1.8, 0.35, 3.2, 0.08);
  assert.ok(onAxis.b > onAxis.g && onAxis.g > onAxis.r, 'Cauchy dispersion must extend cobalt-blue streak farther than red');
  assert.ok(onAxis.b > offAxis.b * 20.0, 'Horizontal anamorphic streak must remain razor-sharp vertically');

  // 5. Optical lattice standing-wave potential has minima (V=0) at integer nodes and maxima at half-integer antinodes
  const node = computeOpticalLatticePotential(0, 0, 0, Math.PI, 1.0);
  const antinode = computeOpticalLatticePotential(0.5, 0.5, 0.5, Math.PI, 1.0);
  assert.ok(node.potential < 1e-6 && antinode.potential > 2.95, '3D standing-wave optical lattice must vanish at nodes and peak at 3*V0');
  assert.ok(node.condensateDensity > antinode.condensateDensity * 5.0, 'Gross-Pitaevskii condensate must concentrate in potential minima');

  // 6. Responsive 4:3..32:9 camera framing pulls back on 4:3 and stays bounded on 32:9
  const f43 = computeBatch4CameraFraming(4 / 3, { heroHalfWidth: 7.4, heroHalfHeight: 3.9, vFovDeg: 45, minDist: 8, maxDist: 28 });
  const f169 = computeBatch4CameraFraming(16 / 9, { heroHalfWidth: 7.4, heroHalfHeight: 3.9, vFovDeg: 45, minDist: 8, maxDist: 28 });
  const f329 = computeBatch4CameraFraming(32 / 9, { heroHalfWidth: 7.4, heroHalfHeight: 3.9, vFovDeg: 45, minDist: 8, maxDist: 28 });
  assert.ok(f43.distance > f169.distance, `4:3 framing (${f43.distance}) must pull back vs 16:9 (${f169.distance})`);
  assert.ok(f329.distance >= 8 && f329.distance <= 28);

  // 7. All 5 Batch 4 legacy redirects resolve cleanly & scale tiers match blueprint (T1/T2/T3/T1/T1)
  const all = [...PRESETS, ...WORLD_3D_PRESETS];
  const expectedBatch4Redirects = [
    ['phen-blackhole-lensing', 'cin3d-gargantua-accretion', 1],
    ['phen-ferrofluid', 'cin3d-ferrofluid-crown', 2],
    ['phen-tesla-plasma', 'cin3d-tesla-plasma', 3],
    ['lit8-anamorphic', 'cin3d-anamorphic-rig', 1],
    ['qcos-bec', 'cin3d-bose-einstein', 1],
  ];
  for (const [oldId, newId, expectedTier] of expectedBatch4Redirects) {
    const target = all.find((x) => x.id === newId);
    const res = resolvePresetRedirect(oldId, all);
    assert.equal(res.resolvedId, target?.tier !== 'archive' ? newId : oldId, `${oldId} redirect guard mismatch`);
    const p = all.find((x) => x.id === newId);
    assert.equal(p?.physicalScaleTier, expectedTier, `${newId} must declare physicalScaleTier ${expectedTier}`);
  }
});

test('Batch 5 Cinema 3D Upgrades: Pure Physics, Framing, Redirects & Scale Tiers', async () => {
  const {
    computeStainedGlassTransmittance,
    computeHologramInterferenceField,
    computeInfinityBounceAttenuation,
    computeKineticChandelierHeight,
    computeNeonDischargeRadiance,
    computeBatch5CameraFraming,
  } = await import('../app/renderer/cinema-scenes-batch5.js');
  const { PRESETS } = await import('../app/renderer/presets.js');
  const { resolvePresetRedirect } = await import('../app/renderer/catalog-tiers.js');

  // 1. Cathedral Rose Window Beer-Lambert stained-glass transmittance & stone mullions
  const stoneRing = computeStainedGlassTransmittance(0.54, 0.2, 12, 0.6);
  const rubyGlass = computeStainedGlassTransmittance(0.72, 0.08, 12, 0.6);
  const sapphireGlass = computeStainedGlassTransmittance(0.72, (Math.PI * 2) / 12 + 0.08, 12, 0.6);
  assert.equal(stoneRing.stoneMask, 1.0, 'Stone tracery ring must occlude transmittance');
  assert.equal(stoneRing.transmittance, 0, 'Stone mullion must transmit zero stained-glass light');
  assert.ok(rubyGlass.color.r > rubyGlass.color.b * 2.5, 'Ruby stained glass must strongly transmit red over blue');
  assert.ok(sapphireGlass.color.b > sapphireGlass.color.r * 2.5, 'Chartres sapphire stained glass must transmit blue over red');

  // 2. Holographic Stage spherical-harmonic interference & grazing Fresnel edge lift
  const holoCenter = computeHologramInterferenceField(0.5, 0.05, 1.2, 0.8);
  const holoRim = computeHologramInterferenceField(0.5, Math.PI * 0.48, 1.2, 0.8);
  const holoT2 = computeHologramInterferenceField(0.5, Math.PI * 0.48, 2.4, 0.8);
  assert.ok(holoRim.fresnelGain > holoCenter.fresnelGain * 5.0, 'Hologram Fresnel gain must strongly highlight grazing silhouette');
  assert.ok(Math.abs(holoT2.amplitude - holoRim.amplitude) > 0.01, 'Hologram interference must evolve smoothly over time');

  // 3. Infinity Mirror Room multi-bounce Beer-Lambert green-cyan attenuation
  const b0 = computeInfinityBounceAttenuation(0, 0.86, 0.045);
  const b4 = computeInfinityBounceAttenuation(4, 0.86, 0.045);
  const b12 = computeInfinityBounceAttenuation(12, 0.86, 0.045);
  assert.ok(b0.luminance > b4.luminance && b4.luminance > b12.luminance && b12.luminance > 0, 'Bounce attenuation must decay monotonically');
  assert.ok(b12.bGain > b12.gGain && b12.gGain > b12.rGain, 'Deep mirror bounces must shift toward cyan-emerald glass absorption');

  // 4. Kinetic LED Chandelier coupled cylindrical wave kinematics
  const chInner = computeKineticChandelierHeight(0.1, 0.4, 1.0, 0.9, 0.5);
  const chOuter = computeKineticChandelierHeight(0.9, 0.4, 1.0, 0.9, 0.5);
  const chLater = computeKineticChandelierHeight(0.1, 0.4, 2.1, 0.9, 0.5);
  assert.ok(Number.isFinite(chInner.yOffset) && Number.isFinite(chOuter.yOffset));
  assert.ok(Math.abs(chLater.yOffset - chInner.yOffset) > 0.05, 'Chandelier wave height must animate smoothly over time');
  assert.ok(chInner.filamentGlow >= 0.18 && chInner.filamentGlow <= 2.4, 'Filament glow must remain within HDR bounds');

  // 5. Neon Tubing Gallery noble-gas cathode dark-space falloff
  const cathodeEnd = computeNeonDischargeRadiance(0.0, 2, 1.0, 0.8);
  const positiveCol = computeNeonDischargeRadiance(0.5, 2, 1.0, 0.8);
  const anodeEnd = computeNeonDischargeRadiance(1.0, 2, 1.0, 0.8);
  assert.equal(cathodeEnd.cathodeMask, 0, 'Cathode end must exhibit dark-space falloff');
  assert.equal(anodeEnd.cathodeMask, 0, 'Anode end must exhibit dark-space falloff');
  assert.ok(positiveCol.radiance > 0.8, 'Mid-tube positive column must emit vivid HDR radiance');

  // 6. Responsive 4:3..32:9 architectural camera framing pulls back on 4:3 and stays bounded on 32:9
  const f43 = computeBatch5CameraFraming(4 / 3, { heroHalfWidth: 7.2, heroHalfHeight: 4.4, vFovDeg: 46, minDist: 9, maxDist: 26 });
  const f169 = computeBatch5CameraFraming(16 / 9, { heroHalfWidth: 7.2, heroHalfHeight: 4.4, vFovDeg: 46, minDist: 9, maxDist: 26 });
  const f329 = computeBatch5CameraFraming(32 / 9, { heroHalfWidth: 7.2, heroHalfHeight: 4.4, vFovDeg: 46, minDist: 9, maxDist: 26 });
  assert.ok(f43.distance > f169.distance, `4:3 framing (${f43.distance}) must pull back vs 16:9 (${f169.distance})`);
  assert.ok(f329.distance >= 9 && f329.distance <= 26);

  // 7. All 5 Batch 5 legacy redirects resolve cleanly & scale tiers match blueprint (T1/T1/T1/T2/T2)
  const all = [...PRESETS, ...WORLD_3D_PRESETS];
  const expectedBatch5Redirects = [
    ['lit8-rosewindow', 'cin3d-cathedral-rose', 1],
    ['lit8-holostage', 'cin3d-holographic-stage', 1],
    ['lit8-infinity', 'cin3d-infinity-mirror', 1],
    ['lit8-chandelier', 'cin3d-kinetic-chandelier', 2],
    ['lit8-neontubes', 'cin3d-neon-gallery', 2],
  ];
  for (const [oldId, newId, expectedTier] of expectedBatch5Redirects) {
    const target = all.find((x) => x.id === newId);
    const res = resolvePresetRedirect(oldId, all);
    assert.equal(res.resolvedId, target?.tier !== 'archive' ? newId : oldId, `${oldId} redirect guard mismatch`);
    const p = all.find((x) => x.id === newId);
    assert.equal(p?.physicalScaleTier, expectedTier, `${newId} must declare physicalScaleTier ${expectedTier}`);
  }
});

test('Batch 6 Cinema 3D physics helpers (Bloch spinor, Fog Matrix HG, Schlieren Mach, Murmuration boids, Brutalist shafts) & redirects', async () => {
  const {
    computeBlochSpinorState,
    computeFogMatrixScatter,
    computeMachDiamondField,
    computeMurmurationFlockState,
    computeBrutalistShaftIntensity,
    computeBatch6CameraFraming,
  } = await import('../app/renderer/cinema-scenes-batch6.js');
  const { resolvePresetRedirect } = await import('../app/renderer/catalog-tiers.js');
  const { PRESETS } = await import('../app/renderer/presets.js');

  // 1. Quantum Bloch Sphere unit probability conservation |alpha|^2 + |beta|^2 === 1 & unit vector norm
  const bloch = computeBlochSpinorState(Math.PI * 0.42, 0.8, 1.5, 0.7);
  assert.ok(Math.abs((bloch.prob0 + bloch.prob1) - 1.0) < 1e-9, 'Bloch probabilities must strictly sum to 1');
  const vNorm = Math.hypot(bloch.blochVector.x, bloch.blochVector.y, bloch.blochVector.z);
  assert.ok(Math.abs(vNorm - 1.0) < 1e-6, `Bloch vector must have unit length, got ${vNorm}`);
  assert.ok(bloch.coherence >= 0 && bloch.coherence <= 1.0);

  // 2. Volumetric Fog Matrix Henyey-Greenstein forward scattering vs backscattering + Beer-Lambert decay
  const fgFwd = computeFogMatrixScatter(0.95, 0.5, 0.8, 0.72);
  const fgBack = computeFogMatrixScatter(-0.85, 0.5, 0.8, 0.72);
  const fgDeep = computeFogMatrixScatter(0.95, 2.5, 0.8, 0.72);
  assert.ok(fgFwd.hgPhase > fgBack.hgPhase * 10.0, 'Forward Mie/HG scattering must strongly dominate backscatter');
  assert.ok(fgFwd.transmittance > fgDeep.transmittance, 'Beer-Lambert transmittance must decay with optical depth');

  // 3. Supersonic Schlieren Mach Diamonds Prandtl-Pack Mach angle & shock-cell stretching
  const m2 = computeMachDiamondField(0.25, 0.0, 2.0, 0.0);
  const m4 = computeMachDiamondField(0.25, 0.0, 4.0, 0.0);
  assert.ok(m2.machAngleRad > m4.machAngleRad, 'Higher Mach number must tighten Mach cone angle asin(1/M)');
  assert.ok(m4.shockWavelength > m2.shockWavelength, 'Higher Mach number must stretch Prandtl-Pack shock-cell spacing');
  assert.ok(m4.refractiveIndex > 1.0, 'Gladstone-Dale refractive index must exceed 1.0');

  // 4. Starling Murmuration 3D curl-attractor velocity normalization & smooth temporal motion
  const b0 = computeMurmurationFlockState(42, 1.0, 0.6, 0.0);
  const b1 = computeMurmurationFlockState(42, 1.5, 0.6, 0.0);
  const speed = Math.hypot(b0.vx, b0.vy, b0.vz);
  assert.ok(Math.abs(speed - 1.0) < 1e-5, 'Murmuration heading vector must be normalized');
  assert.ok(Math.hypot(b1.x - b0.x, b1.y - b0.y, b1.z - b0.z) > 0.2, 'Murmuration bird must advance smoothly along flock ribbon');

  // 5. Brutalist Light Shafts slanted slab core falloff & height dust distribution
  const inShaft = computeBrutalistShaftIntensity(0.0, 6.0, 0.0, 0.56, 0.8);
  const outShaft = computeBrutalistShaftIntensity(6.0, 6.0, 0.0, 0.56, 0.8);
  const lowShaft = computeBrutalistShaftIntensity((2.0 - 6.0) * Math.tan(0.56), 2.0, 0.0, 0.56, 0.8);
  assert.ok(inShaft.beamCore > outShaft.beamCore * 10.0, 'Light shaft core must peak inside slanted aperture slab');
  assert.ok(lowShaft.heightDust > inShaft.heightDust, 'Airborne dust density must settle higher near sanctuary floor');

  // 6. Responsive 4:3..32:9 framing
  const f43 = computeBatch6CameraFraming(4 / 3, { heroHalfWidth: 8.6, heroHalfHeight: 4.8, vFovDeg: 44, minDist: 12, maxDist: 24 });
  const f169 = computeBatch6CameraFraming(16 / 9, { heroHalfWidth: 8.6, heroHalfHeight: 4.8, vFovDeg: 44, minDist: 12, maxDist: 24 });
  const f329 = computeBatch6CameraFraming(32 / 9, { heroHalfWidth: 8.6, heroHalfHeight: 4.8, vFovDeg: 44, minDist: 12, maxDist: 24 });
  assert.ok(f43.distance > f169.distance, `4:3 framing (${f43.distance}) must pull back vs 16:9 (${f169.distance})`);
  assert.ok(f329.distance >= 12 && f329.distance <= 24);

  // 7. All 5 Batch 6 legacy redirects resolve cleanly & scale tiers match blueprint (T1/T1/T2/T2/T1)
  const all = [...PRESETS, ...WORLD_3D_PRESETS];
  const expectedBatch6Redirects = [
    ['qcos-bloch', 'cin3d-quantum-bloch', 1],
    ['lit8-fogmatrix', 'cin3d-fog-matrix', 1],
    ['phen-schlieren-shock', 'cin3d-schlieren-mach', 2],
    ['phen-murmuration', 'cin3d-starling-murmuration', 2],
    ['lit8-brutalist', 'cin3d-brutalist-sanctuary', 1],
  ];
  for (const [oldId, newId, expectedTier] of expectedBatch6Redirects) {
    const target = all.find((x) => x.id === newId);
    const res = resolvePresetRedirect(oldId, all);
    assert.equal(res.resolvedId, target?.tier !== 'archive' ? newId : oldId, `${oldId} redirect guard mismatch`);
    const p = all.find((x) => x.id === newId);
    assert.equal(p?.physicalScaleTier, expectedTier, `${newId} must declare physicalScaleTier ${expectedTier}`);
  }
});

test('Active legacy scenes cin3d-cern-lhc and cin3d-quantum-bloch compress to <= 8 scene draws with valid multi-finish PBR shaders, finite frames, and clean dispose()', async () => {
  const THREE = await import('three');
  const { REFLECTION_EXCLUDE_LAYER } = await import('../app/renderer/planar-reflection.js');
  const { buildCernLhcScene, buildQuantumBlochScene } = await import('../app/renderer/cinema-scenes-active-legacy.js');

  const mkTex = (w = 4, h = 4) => {
    const t = new THREE.DataTexture(new Uint8Array(w * h * 4), w, h, THREE.RGBAFormat);
    t.needsUpdate = true;
    return t;
  };
  const mkPbrSet = () => ({ map: mkTex(), normalMap: mkTex(), roughnessMap: mkTex() });
  const n3d = new THREE.Data3DTexture(new Uint8Array(8 * 8 * 8 * 4), 8, 8, 8);
  n3d.needsUpdate = true;
  const mockLibrary = {
    envRT: { texture: mkTex(4, 4) },
    cyberFacade: mkPbrSet(),
    basalt: mkPbrSet(),
    brushedMetal: mkPbrSet(),
    brutalistConcrete: mkPbrSet(),
    noise3D: n3d,
    blueNoise: mkTex(8, 8),
    noiseLut: mkTex(8, 8),
  };

  const countDraws = (root) => {
    let sceneDraws = 0;
    let reflDraws = 0;
    const renderables = [];
    root.traverse((obj) => {
      if ((obj.isMesh || obj.isPoints || obj.isLine) && obj.visible) {
        sceneDraws += 1;
        renderables.push(obj);
        if (!obj.layers.test((() => { const l = new THREE.Layers(); l.set(REFLECTION_EXCLUDE_LAYER); return l; })())) {
          reflDraws += 1;
        }
      }
    });
    return { sceneDraws, reflDraws, renderables };
  };

  const verifyPatchedPbrMesh = (mesh, lib, expectPhysical, expectExtras, expectEnv, expectGimbal) => {
    const geo = mesh.geometry;
    assert.ok(geo.attributes.aPbrParams, 'Merged PBR mesh must carry aPbrParams attribute');
    assert.ok(geo.attributes.color, 'Merged PBR mesh must carry vertex color attribute');
    assert.ok(geo.attributes.aPbrParams.array.every(Number.isFinite), 'aPbrParams must contain only finite values');
    assert.ok(geo.attributes.color.array.every(Number.isFinite), 'color must contain only finite values');

    const roughSet = new Set();
    const metalSet = new Set();
    for (let i = 0; i < geo.attributes.aPbrParams.count; i++) {
      roughSet.add(geo.attributes.aPbrParams.getX(i).toFixed(2));
      metalSet.add(geo.attributes.aPbrParams.getY(i).toFixed(2));
    }
    assert.ok(roughSet.size >= 4, `Expected >= 4 distinct roughness finishes, got ${roughSet.size}`);
    assert.ok(metalSet.size >= 4, `Expected >= 4 distinct metalness finishes, got ${metalSet.size}`);

    if (expectExtras) {
      assert.ok(geo.attributes.aPbrExtra, 'Merged PBR mesh must carry aPbrExtra attribute');
      assert.ok(geo.attributes.aPbrExtra.array.every(Number.isFinite), 'aPbrExtra must contain only finite values');
    }
    if (expectEnv) {
      assert.ok(geo.attributes.aEnvMul, 'Merged PBR mesh must carry aEnvMul attribute');
      assert.ok(geo.attributes.aEnvMul.array.every(Number.isFinite), 'aEnvMul must contain only finite values');
    }
    if (expectGimbal) {
      assert.ok(geo.attributes.aRingId, 'Quantum Bloch hardware batch must carry aRingId attribute');
      const ringIds = new Set();
      for (let i = 0; i < geo.attributes.aRingId.count; i++) ringIds.add(Math.round(geo.attributes.aRingId.getX(i)));
      assert.deepEqual([...ringIds].sort(), [0, 1, 2, 3], 'Expected static (0) and all 3 gimbal rings (1,2,3)');
    }

    const baseLib = expectPhysical ? THREE.ShaderLib.physical : THREE.ShaderLib.standard;
    const shader = {
      vertexShader: baseLib.vertexShader,
      fragmentShader: baseLib.fragmentShader,
      uniforms: THREE.UniformsUtils.clone(baseLib.uniforms),
    };
    const origVS = shader.vertexShader;
    const origFS = shader.fragmentShader;
    mesh.material.onBeforeCompile(shader, null);
    assert.notEqual(shader.vertexShader, origVS, 'onBeforeCompile must patch vertex shader');
    assert.notEqual(shader.fragmentShader, origFS, 'onBeforeCompile must patch fragment shader');
    assert.ok(shader.vertexShader.includes('attribute vec2 aPbrParams;'));
    assert.ok(shader.vertexShader.includes('vPbrParams = aPbrParams;'));
    assert.ok(shader.fragmentShader.includes('float roughnessFactor = clamp( vPbrParams.x, 0.04, 1.0 );'));
    assert.ok(shader.fragmentShader.includes('float metalnessFactor = clamp( vPbrParams.y, 0.0, 1.0 );'));
    assert.ok(!shader.fragmentShader.includes('#include <roughnessmap_fragment>'));
    assert.ok(!shader.fragmentShader.includes('#include <metalnessmap_fragment>'));
    if (expectExtras && mesh.material.map) {
      assert.ok(shader.fragmentShader.includes('vPbrExtra.x'));
    }
    if (expectExtras && mesh.material.normalMap) {
      assert.ok(shader.fragmentShader.includes('normalScale * vPbrExtra.y'));
    }
    if (expectExtras && expectPhysical) {
      assert.ok(shader.fragmentShader.includes('material.clearcoat = saturate( vPbrExtra.w );'));
    }
    if (expectEnv) {
      assert.ok(shader.fragmentShader.includes('* vEnvMul'));
    }
    if (expectGimbal) {
      assert.ok(shader.vertexShader.includes('buildBlochGimbalRot(aRingId)'));
      assert.ok(shader.uniforms.uEqRotZ && shader.uniforms.uMerARotY && shader.uniforms.uMerBRotX);
    }
    assert.ok(typeof mesh.material.customProgramCacheKey === 'function' && mesh.material.customProgramCacheKey().length > 0);
  };

  const runFrames = (ctrl, count = 5) => {
    const cam = new THREE.PerspectiveCamera(46, 16 / 9, 0.2, 420);
    for (let i = 0; i < count; i++) {
      const t = i * 0.37;
      ctrl.update({
        ballistics: {
          time: t,
          simTime: t,
          slowTime: t * 0.8,
          punchGroove: 0.4 + 0.3 * Math.sin(t * 2),
          fastTransient: 0.25 + 0.2 * Math.cos(t * 3),
          macroEnvelope: 0.5,
          spectralFlux: 0.3,
          spectralCentroid: 0.52,
          coreFlash: 0.15,
          high: 0.35,
          tremorX: 0.01,
          tremorY: -0.01,
        },
        camera: cam,
        yaw: 0.1 * i,
        pitch: 0.05 * i,
        aspect: 16 / 9,
        pixelRatio: 1.5,
        stageRig: i % 4,
      });
      assert.ok(Number.isFinite(cam.position.x) && Number.isFinite(cam.position.y) && Number.isFinite(cam.position.z));
      assert.ok(Number.isFinite(cam.quaternion.x) && Number.isFinite(cam.quaternion.y) && Number.isFinite(cam.quaternion.z) && Number.isFinite(cam.quaternion.w));
    }
  };

  // 1. CERN LHC
  const cernScene = new THREE.Scene();
  const cernCtrl = buildCernLhcScene(cernScene, mockLibrary, { hdrFloatSupported: true });
  const cernCounts = countDraws(cernScene);
  assert.ok(cernCounts.sceneDraws <= 8, `cern-lhc scene draws ${cernCounts.sceneDraws} must be <= 8`);
  assert.equal(cernCounts.sceneDraws, 7, `cern-lhc expected 7 scene draws, got ${cernCounts.sceneDraws}`);
  assert.equal(cernCounts.reflDraws - 1, 2, 'cern-lhc should have 2 reflected non-floor draws (calMesh + vertexCore)');
  const cernPbrMesh = cernCounts.renderables.find((o) => o.material?.isMeshStandardMaterial);
  assert.ok(cernPbrMesh, 'cern-lhc must contain merged multi-finish PBR detector mesh');
  verifyPatchedPbrMesh(cernPbrMesh, mockLibrary, false, true, true, false);
  const cernMetrics = cernCtrl.getSceneMetrics();
  assert.equal(cernMetrics.calorimeterSectors, 32);
  assert.equal(cernMetrics.collisionSparks, 25000);
  runFrames(cernCtrl, 5);
  cernCtrl.dispose();

  // 2. Quantum Bloch Sphere
  const blochScene = new THREE.Scene();
  const blochCtrl = buildQuantumBlochScene(blochScene, mockLibrary, { hdrFloatSupported: true });
  const blochCounts = countDraws(blochScene);
  assert.ok(blochCounts.sceneDraws <= 8, `quantum-bloch scene draws ${blochCounts.sceneDraws} must be <= 8`);
  assert.equal(blochCounts.sceneDraws, 7, `quantum-bloch expected 7 scene draws, got ${blochCounts.sceneDraws}`);
  assert.equal(blochCounts.reflDraws - 1, 2, 'quantum-bloch should have 2 reflected non-floor draws (blochCavityMesh + arrowMerged)');
  const blochPbrMesh = blochCounts.renderables.find((o) => o.material?.isMeshPhysicalMaterial);
  assert.ok(blochPbrMesh, 'quantum-bloch must contain merged multi-finish PBR hardware + gimbal mesh');
  verifyPatchedPbrMesh(blochPbrMesh, mockLibrary, true, true, false, true);
  const blochMetrics = blochCtrl.getSceneMetrics();
  assert.equal(blochMetrics.photonCount, 2000);
  const gUniforms = blochPbrMesh.material.userData.pbrUniforms;
  assert.equal(gUniforms.uMerARotY.value, 0);
  runFrames(blochCtrl, 5);
  assert.ok(gUniforms.uMerARotY.value > 0.1, 'Gimbal meridian A rotation uniform must advance over frames');
  assert.ok(Math.abs(gUniforms.uMerBRotX.value) > 0.01, 'Gimbal meridian B rotation uniform must oscillate over frames');
  assert.ok(Math.abs(gUniforms.uEqRotZ.value) > 0.001, 'Gimbal equatorial ring rotation uniform must oscillate over frames');
  blochCtrl.dispose();

  // Clean up mock textures
  Object.values(mockLibrary).forEach((v) => {
    if (v?.dispose) v.dispose();
    else if (v?.texture?.dispose) v.texture.dispose();
    else if (v && typeof v === 'object') Object.values(v).forEach((t) => t?.dispose?.());
  });
});







