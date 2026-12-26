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
import { CALIBRATED_GOVERNOR_THRESHOLDS, FrameTimeGovernor } from '../app/renderer/cinema-math.js';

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
