import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  validateGpuTelemetry,
  evaluateGpuTelemetry,
  deriveCalibratedThresholds,
  renderBenchmarkMarkdown,
  formatCalibrationBlock,
} from './ingest-gpu-telemetry.mjs';
import {
  CALIBRATED_GOVERNOR_THRESHOLDS,
  FrameTimeGovernor,
  GPU_CALIBRATION_STORAGE_KEY,
  classifyResolutionTier,
  computeFloatPercentile,
  saveGpuCalibrationToStorage,
  loadGpuCalibrationFromStorage,
  GpuAutoCalibrator,
} from '../app/renderer/cinema-math.js';

const SCRIPT_PATH = path.resolve(import.meta.dirname, 'ingest-gpu-telemetry.mjs');

function makeReport(overrides = {}) {
  return {
    schemaVersion: 1,
    timestamp: '2026-12-26T02:00:00.000Z',
    renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 Direct3D11 vs_5_0 ps_5_0)',
    vendor: 'Google Inc. (NVIDIA)',
    userAgent: 'Mozilla/5.0',
    viewport: { width: 5120, height: 1440, dpr: 1 },
    width: 5120,
    height: 1440,
    framesPerPreset: 60,
    timingSource: 'gpu-timer',
    results: [
      {
        presetId: 'cin3d-kinetic-curl-accelerator',
        engine: 'cinema3d',
        tier: 'cinema3d',
        p50Ms: 2.8,
        p95Ms: 4.1,
        meanMs: 3.0,
        gpuMs: 3.0,
        cpuMs: 1.1,
        wallMs: 1.1,
        timingSource: 'gpu-timer',
        qualityLevel: 0,
        drawCalls: 42,
        sceneDrawCalls: 30,
        triangles: 140000,
      },
      {
        presetId: 'opt-monos-violet-surge',
        engine: 'webgl',
        tier: 'webgl2',
        p50Ms: 3.2,
        p95Ms: 5.4,
        meanMs: 3.6,
        gpuMs: 3.6,
        cpuMs: 0.9,
        wallMs: 0.9,
        timingSource: 'gpu-timer',
        qualityLevel: 0,
        drawCalls: 6,
        sceneDrawCalls: 4,
        triangles: 2,
      },
      {
        presetId: 'hw-deck-sample',
        engine: 'canvas',
        tier: 'hardware',
        p50Ms: 0.9,
        p95Ms: 1.4,
        meanMs: 1.0,
        gpuMs: 0,
        cpuMs: 1.0,
        wallMs: 1.0,
        timingSource: 'cpu-ema',
        qualityLevel: 0,
        drawCalls: 0,
        sceneDrawCalls: 0,
        triangles: 0,
      },
    ],
    ...overrides,
  };
}

function writeTempJson(obj) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sonora-gpu-test-'));
  const file = path.join(dir, 'sonora-gpu-telemetry.json');
  fs.writeFileSync(file, JSON.stringify(obj, null, 2));
  return { dir, file };
}

test('validateGpuTelemetry validates schema strictly and flags cpu-ema warnings', () => {
  const ok = validateGpuTelemetry(makeReport());
  assert.equal(ok.valid, true);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.warnings, []);

  const cpuOk = validateGpuTelemetry(makeReport({ timingSource: 'cpu-ema' }));
  assert.equal(cpuOk.valid, true);
  assert.equal(cpuOk.warnings.length, 1);

  const badSchema = validateGpuTelemetry(makeReport({
    schemaVersion: 2,
    renderer: '',
    timingSource: 'magic',
    results: [
      {
        presetId: 'bad-row',
        engine: 'cinema3d',
        tier: 'cinema3d',
        p50Ms: 7.0,
        p95Ms: 4.0,
        meanMs: -1,
        gpuMs: 2,
        cpuMs: 2,
        wallMs: 2,
        timingSource: 'gpu-timer',
        qualityLevel: 0,
        drawCalls: 10,
        sceneDrawCalls: 8,
        triangles: 100,
      },
    ],
  }));
  assert.equal(badSchema.valid, false);
  assert.ok(badSchema.errors.some((e) => e.includes('schemaVersion')));
  assert.ok(badSchema.errors.some((e) => e.includes('renderer')));
  assert.ok(badSchema.errors.some((e) => e.includes('timingSource')));
  assert.ok(badSchema.errors.some((e) => e.includes('meanMs')));
  assert.ok(badSchema.errors.some((e) => e.includes('p95Ms')));
});

test('evaluateGpuTelemetry flags presets exceeding 6.5ms p95 and derives calibrated governor thresholds', () => {
  const report = makeReport();
  report.results.push({
    presetId: 'cin3d-heavy-scene',
    engine: 'cinema3d',
    tier: 'cinema3d',
    p50Ms: 6.2,
    p95Ms: 8.9,
    meanMs: 6.8,
    gpuMs: 6.8,
    cpuMs: 2.0,
    wallMs: 2.0,
    timingSource: 'gpu-timer',
    qualityLevel: 0,
    drawCalls: 210,
    sceneDrawCalls: 185,
    triangles: 980000,
  });

  const evalRes = evaluateGpuTelemetry(report, { p95LimitMs: 6.5 });
  assert.equal(evalRes.totalPresets, 4);
  assert.equal(evalRes.passingPresets, 3);
  assert.equal(evalRes.flaggedPresets.length, 1);
  assert.equal(evalRes.flaggedPresets[0].presetId, 'cin3d-heavy-scene');
  assert.equal(evalRes.flaggedPresets[0].overshootMs, 2.4);
  assert.equal(evalRes.overall.maxDrawCalls, 210);
  assert.equal(evalRes.overall.maxSceneDrawCalls, 185);

  const thresholds = deriveCalibratedThresholds(evalRes);
  // webgl2 and hardware stayed <= 6.5ms so they retain default 8.3/6.2 headroom
  assert.deepEqual(thresholds.webgl2, { downgradeMs: 8.3, upgradeMs: 6.2 });
  assert.deepEqual(thresholds.hardware, { downgradeMs: 8.3, upgradeMs: 6.2 });
  // cinema3d exceeded 6.5ms so downgradeMs tightens with safe hysteresis band
  assert.ok(thresholds.cinema3d.downgradeMs < 8.3 && thresholds.cinema3d.downgradeMs >= 6.0);
  assert.ok(thresholds.cinema3d.upgradeMs < thresholds.cinema3d.downgradeMs - 1.0);

  const block = formatCalibrationBlock(thresholds);
  assert.match(block, /BEGIN_GPU_CALIBRATION/);
  assert.match(block, /CALIBRATED_GOVERNOR_THRESHOLDS/);
  assert.match(block, /END_GPU_CALIBRATION/);

  const md = renderBenchmarkMarkdown(report, evalRes, thresholds);
  assert.match(md, /RTX 5080/);
  assert.match(md, /gpu-timer/);
  assert.match(md, /cin3d-heavy-scene/);
});

test('FrameTimeGovernor preserves 8.3/6.2 defaults and supports applyCalibratedTier()', () => {
  const gov = new FrameTimeGovernor();
  assert.equal(gov.downgradeMs, 8.3);
  assert.equal(gov.upgradeMs, 6.2);
  assert.equal(CALIBRATED_GOVERNOR_THRESHOLDS.default.downgradeMs, 8.3);
  assert.equal(CALIBRATED_GOVERNOR_THRESHOLDS.default.upgradeMs, 6.2);

  const applied = gov.applyCalibratedTier('cinema3d');
  assert.equal(applied.downgradeMs, CALIBRATED_GOVERNOR_THRESHOLDS.cinema3d.downgradeMs);
  assert.equal(applied.upgradeMs, CALIBRATED_GOVERNOR_THRESHOLDS.cinema3d.upgradeMs);

  const fallback = gov.applyCalibratedTier('nonexistent-tier');
  assert.equal(fallback.downgradeMs, CALIBRATED_GOVERNOR_THRESHOLDS.default.downgradeMs);
});

test('ingest-gpu-telemetry CLI enforces --dry-run, schema errors, and gpu-timer gating', () => {
  const tmpGpu = writeTempJson(makeReport({ timingSource: 'gpu-timer' }));
  const tmpCpu = writeTempJson(makeReport({ timingSource: 'cpu-ema' }));
  const tmpBad = writeTempJson({ schemaVersion: 99, results: [] });

  try {
    // 1. Valid gpu-timer with --dry-run exits 0
    const res1 = spawnSync(process.execPath, [SCRIPT_PATH, tmpGpu.file, '--dry-run'], { encoding: 'utf8' });
    assert.equal(res1.status, 0, res1.stderr);
    assert.match(res1.stdout, /\[DRY-RUN\]/);

    // 2. Valid cpu-ema with --dry-run warns clearly and exits 0
    const res2 = spawnSync(process.execPath, [SCRIPT_PATH, tmpCpu.file, '--dry-run'], { encoding: 'utf8' });
    assert.equal(res2.status, 0, res2.stderr);
    assert.match(res2.stderr, /cpu-ema/i);
    assert.match(res2.stderr, /DRY-RUN WARNING/i);

    // 3. Invalid schema with --dry-run exits 1
    const res3 = spawnSync(process.execPath, [SCRIPT_PATH, tmpBad.file, '--dry-run'], { encoding: 'utf8' });
    assert.equal(res3.status, 1);
    assert.match(res3.stderr, /Invalid GPU telemetry schema/);

    // 4. Non-dry-run with cpu-ema (without --allow-cpu-ema) exits 1 without mutating repo files
    const mathBefore = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'app', 'renderer', 'cinema-math.js'), 'utf8');
    const res4 = spawnSync(process.execPath, [SCRIPT_PATH, tmpCpu.file], { encoding: 'utf8' });
    assert.equal(res4.status, 1);
    assert.match(res4.stderr, /Refusing to calibrate/);
    const mathAfter = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'app', 'renderer', 'cinema-math.js'), 'utf8');
    assert.equal(mathAfter, mathBefore);
  } finally {
    fs.rmSync(tmpGpu.dir, { recursive: true, force: true });
    fs.rmSync(tmpCpu.dir, { recursive: true, force: true });
    fs.rmSync(tmpBad.dir, { recursive: true, force: true });
  }
});

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    _raw: map,
  };
}

test('classifyResolutionTier and computeFloatPercentile handle boundary and unsorted inputs', () => {
  assert.equal(classifyResolutionTier(5120), '5k-ultrawide');
  assert.equal(classifyResolutionTier(3840), '5k-ultrawide');
  assert.equal(classifyResolutionTier(3839), 'qhd-4k');
  assert.equal(classifyResolutionTier(2560), 'qhd-4k');
  assert.equal(classifyResolutionTier(2559), 'hd');
  assert.equal(classifyResolutionTier(1920), 'hd');
  assert.equal(classifyResolutionTier(undefined), 'hd');

  assert.equal(computeFloatPercentile([], 0, 0.5), 0);
  assert.equal(computeFloatPercentile(new Float32Array([3.25]), 1, 0.95), 3.25);

  const unsorted = new Float32Array([9, 1, 5, 3, 7]);
  assert.equal(computeFloatPercentile(unsorted, 5, 0.5), 5);
  assert.ok(Math.abs(computeFloatPercentile(unsorted, 5, 0.95) - 8.6) < 1e-4);
  // Original array must not be mutated
  assert.equal(unsorted[0], 9);

  // Larger than 120 scratch buffer still computes accurately
  const large = new Float32Array(150);
  for (let i = 0; i < 150; i++) large[i] = 150 - i;
  assert.ok(Math.abs(computeFloatPercentile(large, 150, 0.5) - 75.5) < 1e-4);
});

test('FrameTimeGovernor unleashed defaults, adaptive ultra-120hz unlock, hysteresis, exit guards, and budget caps', () => {
  // Default mode is 'unleashed': tier locked at 0, full native quality budgets
  const unleashedGov = new FrameTimeGovernor({ cooldownFrames: 10 });
  assert.equal(unleashedGov.mode, 'unleashed');
  assert.equal(unleashedGov.unthrottled, true);
  assert.equal(unleashedGov.tier, 0);
  assert.equal(unleashedGov.ultra120Active, false);
  assert.equal(unleashedGov.qualityTierLabel, 'native-sharp');

  const unleashedBudget = unleashedGov.getBudget(2.0, 2.0, 5120);
  assert.equal(unleashedBudget.mode, 'unleashed');
  assert.equal(unleashedBudget.unthrottled, true);
  assert.equal(unleashedBudget.tier, 0);
  assert.equal(unleashedBudget.dpr, 2.5);
  assert.equal(unleashedBudget.msaaSamples, 4);
  assert.equal(unleashedBudget.bloomScale, 1.0);
  assert.equal(unleashedBudget.reflectionScale, 0.75);

  // Heavy frames never downgrade while in unleashed mode
  for (let i = 0; i < 45; i++) unleashedGov.recordFrame(12.0);
  assert.equal(unleashedGov.tier, 0);

  // Switching to adaptive mode via setMode('adaptive') enables hysteresis downgrades
  unleashedGov.setMode('adaptive');
  assert.equal(unleashedGov.mode, 'adaptive');
  assert.equal(unleashedGov.unthrottled, false);
  unleashedGov.recordFrame(12.0);
  assert.equal(unleashedGov.tier, 1);

  // Fresh adaptive governor for ultra-120hz unlock, hysteresis, and downgrade guards
  const gov = new FrameTimeGovernor({ mode: 'adaptive', cooldownFrames: 10 });
  assert.equal(gov.mode, 'adaptive');
  assert.equal(gov.unthrottled, false);
  assert.equal(gov.ultra120Active, false);
  assert.equal(gov.qualityTierLabel, 'native-sharp');

  // Cannot unlock on cpu-ema, < 3840px, < 60 samples, or p95/avg >= 4.2ms
  assert.equal(gov.updateUltra120({ timingSource: 'cpu-ema', viewportWidth: 5120, sampleCount: 90, p95Ms: 3.1, avgMs: 2.8 }), false);
  assert.equal(gov.updateUltra120({ timingSource: 'gpu-timer', viewportWidth: 3440, sampleCount: 90, p95Ms: 3.1, avgMs: 2.8 }), false);
  assert.equal(gov.updateUltra120({ timingSource: 'gpu-timer', viewportWidth: 5120, sampleCount: 59, p95Ms: 3.1, avgMs: 2.8 }), false);
  assert.equal(gov.updateUltra120({ timingSource: 'gpu-timer', viewportWidth: 5120, sampleCount: 90, p95Ms: 4.2, avgMs: 3.1 }), false);
  assert.equal(gov.updateUltra120({ timingSource: 'gpu-timer', viewportWidth: 5120, sampleCount: 90, p95Ms: 3.9, avgMs: 4.2 }), false);

  // Software GL defaults to ci-software and can never unlock ultra-120hz
  const swGov = new FrameTimeGovernor({ isSoftwareGl: true });
  assert.equal(swGov.mode, 'ci-software');
  swGov.tier = 0;
  assert.equal(swGov.updateUltra120({ timingSource: 'gpu-timer', viewportWidth: 5120, sampleCount: 120, p95Ms: 2.5, avgMs: 2.2 }), false);
  assert.equal(swGov.getBudget(2, 2.0, 5120).ultra120Active, false);

  // Unlocks on qualified 5K gpu-timer telemetry
  assert.equal(gov.updateUltra120({ timingSource: 'gpu-timer', viewportWidth: 5120, sampleCount: 60, p95Ms: 3.9, avgMs: 3.2 }), true);
  assert.equal(gov.qualityTierLabel, 'ultra-120hz');

  // Budget boosts visual sharpness while preserving DPR <= 1.5 and msaaSamples === 0 at >= 3840px
  const ultraBudget5k = gov.getBudget(2.0, 2.0, 5120);
  assert.equal(ultraBudget5k.ultra120Active, true);
  assert.equal(ultraBudget5k.qualityTierLabel, 'ultra-120hz');
  assert.equal(ultraBudget5k.bloomScale, 0.65);
  assert.equal(ultraBudget5k.volumetricScale, 0.62);
  assert.equal(ultraBudget5k.reflectionScale, 0.75);
  assert.equal(ultraBudget5k.fluidSharpnessScale, 1.25);
  assert.equal(ultraBudget5k.msaaSamples, 0);
  assert.ok(ultraBudget5k.dpr <= 1.5);

  const ultraBudget4k = gov.getBudget(2.0, 2.0, 3840);
  assert.equal(ultraBudget4k.ultra120Active, true);
  assert.equal(ultraBudget4k.msaaSamples, 0);
  assert.ok(ultraBudget4k.dpr <= 1.5);

  // Below 3840px width, getBudget never applies ultra-120hz boost even before updateUltra120 runs
  const hdBudget = gov.getBudget(2.0, 1.5, 1920);
  assert.equal(hdBudget.ultra120Active, false);
  assert.equal(hdBudget.reflectionScale, 0.5);
  assert.equal(hdBudget.fluidSharpnessScale, 1.0);

  // Hysteresis holds between 4.2ms and exit thresholds (p95 < 6.5 and avg <= 5.8)
  assert.equal(gov.updateUltra120({ timingSource: 'gpu-timer', viewportWidth: 5120, sampleCount: 60, p95Ms: 5.4, avgMs: 5.1 }), true);

  // Exits immediately on p95 >= 6.5ms
  assert.equal(gov.updateUltra120({ timingSource: 'gpu-timer', viewportWidth: 5120, sampleCount: 60, p95Ms: 6.5, avgMs: 4.5 }), false);
  assert.equal(gov.qualityTierLabel, 'native-sharp');
  const standardBudget = gov.getBudget(2.0, 1.5, 5120);
  assert.equal(standardBudget.ultra120Active, false);
  assert.equal(standardBudget.qualityTierLabel, 'native-sharp');
  assert.equal(standardBudget.reflectionScale, 0.5);
  assert.equal(standardBudget.fluidSharpnessScale, 1.0);

  // Re-unlock with avgMs omitted, then exit on avgMs > 5.8ms
  assert.equal(gov.updateUltra120({ timingSource: 'gpu-timer', viewportWidth: 3840, sampleCount: 75, p95Ms: 4.0 }), true);
  assert.equal(gov.updateUltra120({ timingSource: 'gpu-timer', viewportWidth: 3840, sampleCount: 75, p95Ms: 5.0, avgMs: 5.81 }), false);

  // Re-unlock, then exit on viewport < 3840 and cpu-ema
  assert.equal(gov.updateUltra120({ timingSource: 'gpu-timer', viewportWidth: 5120, sampleCount: 75, p95Ms: 3.8, avgMs: 3.1 }), true);
  assert.equal(gov.updateUltra120({ timingSource: 'gpu-timer', viewportWidth: 2560, sampleCount: 75, p95Ms: 3.8, avgMs: 3.1 }), false);
  assert.equal(gov.updateUltra120({ timingSource: 'gpu-timer', viewportWidth: 5120, sampleCount: 75, p95Ms: 3.8, avgMs: 3.1 }), true);
  assert.equal(gov.updateUltra120({ timingSource: 'cpu-ema', viewportWidth: 5120, sampleCount: 75, p95Ms: 3.8, avgMs: 3.1 }), false);

  // Re-unlock, then tier downgrade via recordFrame clears ultra120Active and updates qualityTierLabel
  assert.equal(gov.updateUltra120({ timingSource: 'gpu-timer', viewportWidth: 5120, sampleCount: 75, p95Ms: 3.8, avgMs: 3.1 }), true);
  for (let i = 0; i < 45; i++) gov.recordFrame(12.0);
  assert.equal(gov.tier, 1);
  assert.equal(gov.ultra120Active, false);
  assert.equal(gov.qualityTierLabel, 'high');
  assert.equal(gov.updateUltra120({ timingSource: 'gpu-timer', viewportWidth: 5120, sampleCount: 90, p95Ms: 3.0, avgMs: 2.5 }), false);
});

test('GpuAutoCalibrator ignores cpu-ema, skips warmup, buckets by (renderer, resolutionTier), persists & recovers cleanly', () => {
  const storage = createMemoryStorage();
  const cal = new GpuAutoCalibrator({ bucketCapacity: 80, warmupFrames: 5 });
  cal.setContext({
    renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 Direct3D11 vs_5_0 ps_5_0)',
    vendor: 'Google Inc. (NVIDIA)',
    viewportWidth: 5120,
    viewportHeight: 1440,
    dpr: 1,
    timingSource: 'gpu-timer',
  });

  // cpu-ema and invalid gpuMs are ignored without consuming warmup
  for (let i = 0; i < 10; i++) {
    assert.equal(cal.recordSample(2.5, { timingSource: 'cpu-ema' }).recorded, false);
  }
  assert.equal(cal.recordSample(0).recorded, false);
  assert.equal(cal.recordSample(-1).recorded, false);
  assert.equal(cal.recordSample(200).recorded, false);
  assert.equal(cal.recordSample(Number.NaN).recorded, false);

  // Exact 5 warmup frames skipped
  for (let i = 0; i < 5; i++) {
    const r = cal.recordSample(3.0);
    assert.equal(r.recorded, false);
    assert.equal(r.sampleCount, 0);
  }

  // Record 60 fast gpu-timer frames at 5K ultrawide
  let last = null;
  for (let i = 0; i < 60; i++) {
    last = cal.recordSample(3.0 + (i % 5) * 0.2, {
      presetId: 'cin3d-kinetic-curl-accelerator',
      engine: 'cinema3d',
      tier: 'cinema3d',
      cpuMs: 1.0,
      wallMs: 1.2,
      drawCalls: 42,
      sceneDrawCalls: 30,
      triangles: 140000,
    });
    assert.equal(last.recorded, true);
  }
  assert.equal(last.sampleCount, 60);
  assert.equal(last.ultra120Eligible, true);

  // Preset change resets warmup frames
  cal.onPresetChange();
  for (let i = 0; i < 5; i++) {
    assert.equal(cal.recordSample(5.0).recorded, false);
  }

  // Separate bucket for same GPU at HD (1920px) and different GPU at 5K (5120px)
  cal.setContext({ viewportWidth: 1920, viewportHeight: 1080 });
  for (let i = 0; i < 10; i++) cal.recordSample(2.1);
  assert.equal(cal.getBucketSummary('ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 Direct3D11 vs_5_0 ps_5_0)', 1920).sampleCount, 10);
  assert.equal(cal.getBucketSummary('ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 Direct3D11 vs_5_0 ps_5_0)', 1920).ultra120Eligible, false);

  cal.setContext({
    renderer: 'ANGLE (AMD, Radeon RX 7900 XTX)',
    vendor: 'Google Inc. (AMD)',
    viewportWidth: 5120,
    viewportHeight: 1440,
  });
  for (let i = 0; i < 10; i++) cal.recordSample(4.9);
  assert.equal(cal.getAllBuckets().length, 3);

  // Persist and restore into a fresh calibrator instance
  assert.equal(cal.save(storage), true);
  assert.ok(storage._raw.has(GPU_CALIBRATION_STORAGE_KEY));

  const restored = new GpuAutoCalibrator();
  assert.equal(restored.load(storage), true);
  const restored5k = restored.getBucketSummary(
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 Direct3D11 vs_5_0 ps_5_0)',
    5120
  );
  assert.ok(restored5k);
  assert.equal(restored5k.resolutionTier, '5k-ultrawide');
  assert.equal(restored5k.sampleCount, 60);
  assert.equal(restored5k.ultra120Eligible, true);

  // Corrupt JSON, invalid schemaVersion, bad buckets, and throwing storage recover gracefully
  const badStorage = createMemoryStorage();
  badStorage.setItem(GPU_CALIBRATION_STORAGE_KEY, '{corrupt json');
  assert.equal(loadGpuCalibrationFromStorage(badStorage), null);
  assert.equal(new GpuAutoCalibrator().load(badStorage), false);

  badStorage.setItem(GPU_CALIBRATION_STORAGE_KEY, JSON.stringify({ schemaVersion: 2, buckets: {} }));
  assert.equal(loadGpuCalibrationFromStorage(badStorage), null);

  badStorage.setItem(GPU_CALIBRATION_STORAGE_KEY, JSON.stringify({
    schemaVersion: 1,
    buckets: {
      bad: {
        renderer: 'RTX 5080',
        resolutionTier: '5k-ultrawide',
        sampleCount: 60,
        p50Ms: 6.0,
        p95Ms: 4.0,
        meanMs: 5.0,
      },
    },
  }));
  assert.equal(loadGpuCalibrationFromStorage(badStorage), null);

  badStorage.setItem(GPU_CALIBRATION_STORAGE_KEY, JSON.stringify({
    schemaVersion: 1,
    buckets: {
      badTier: {
        renderer: 'RTX 5080',
        resolutionTier: '8k-dream',
        sampleCount: 60,
        p50Ms: 3.0,
        p95Ms: 4.0,
        meanMs: 3.2,
      },
    },
  }));
  assert.equal(loadGpuCalibrationFromStorage(badStorage), null);

  const throwingStorage = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('quota'); },
  };
  assert.equal(saveGpuCalibrationToStorage({ schemaVersion: 1, buckets: {} }, throwingStorage), false);
  assert.equal(loadGpuCalibrationFromStorage(throwingStorage), null);
});

test('GpuAutoCalibrator exported telemetry report passes validateGpuTelemetry() and --dry-run', () => {
  // 1. Export with per-preset telemetry
  const calWithPresets = new GpuAutoCalibrator({ bucketCapacity: 120, warmupFrames: 0 });
  calWithPresets.setContext({
    renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 Direct3D11 vs_5_0 ps_5_0)',
    vendor: 'Google Inc. (NVIDIA)',
    viewportWidth: 5120,
    viewportHeight: 1440,
    dpr: 1,
    timingSource: 'gpu-timer',
  });
  for (let i = 0; i < 60; i++) {
    calWithPresets.recordSample(2.8 + (i % 4) * 0.25, {
      presetId: 'cin3d-kinetic-curl-accelerator',
      engine: 'cinema3d',
      tier: 'cinema3d',
      cpuMs: 0.9,
      wallMs: 1.0,
      drawCalls: 38,
      sceneDrawCalls: 26,
      triangles: 120000,
    });
  }
  const presetReport = calWithPresets.exportCalibratedTelemetryReport({ userAgent: 'SonoraTest/1.0' });
  const presetVal = validateGpuTelemetry(presetReport);
  assert.equal(presetVal.valid, true, presetVal.errors.join('; '));
  assert.equal(presetReport.timingSource, 'gpu-timer');
  assert.equal(presetReport.results.length, 1);

  // 2. Export with bucket-level fallback (no presetId supplied)
  const calBucketOnly = new GpuAutoCalibrator({ bucketCapacity: 120, warmupFrames: 0 });
  calBucketOnly.setContext({
    renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 Direct3D11 vs_5_0 ps_5_0)',
    vendor: 'Google Inc. (NVIDIA)',
    viewportWidth: 5120,
    viewportHeight: 1440,
    dpr: 1,
    timingSource: 'gpu-timer',
  });
  for (let i = 0; i < 65; i++) {
    calBucketOnly.recordSample(3.1 + (i % 3) * 0.2);
  }
  const bucketReport = calBucketOnly.exportCalibratedTelemetryReport();
  const bucketVal = validateGpuTelemetry(bucketReport);
  assert.equal(bucketVal.valid, true, bucketVal.errors.join('; '));
  assert.equal(bucketReport.timingSource, 'gpu-timer');
  assert.equal(bucketReport.results.length, 1);

  const tmpPreset = writeTempJson(presetReport);
  const tmpBucket = writeTempJson(bucketReport);
  try {
    const cli1 = spawnSync(process.execPath, [SCRIPT_PATH, tmpPreset.file, '--dry-run'], { encoding: 'utf8' });
    assert.equal(cli1.status, 0, cli1.stderr);
    assert.match(cli1.stdout, /\[DRY-RUN\]/);

    const cli2 = spawnSync(process.execPath, [SCRIPT_PATH, tmpBucket.file, '--dry-run'], { encoding: 'utf8' });
    assert.equal(cli2.status, 0, cli2.stderr);
    assert.match(cli2.stdout, /\[DRY-RUN\]/);
  } finally {
    fs.rmSync(tmpPreset.dir, { recursive: true, force: true });
    fs.rmSync(tmpBucket.dir, { recursive: true, force: true });
  }
});
