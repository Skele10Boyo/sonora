#!/usr/bin/env node
// Sonora — Hardware GPU Telemetry Validator, Evaluator & Governor Calibrator
// Usage:
//   node scripts/ingest-gpu-telemetry.mjs <sonora-gpu-telemetry.json> [--dry-run] [--allow-cpu-ema] [--p95-limit 6.5]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const CINEMA_MATH_PATH = path.join(ROOT_DIR, 'app', 'renderer', 'cinema-math.js');
const BENCHMARK_DOC_PATH = path.join(ROOT_DIR, 'docs', 'HARDWARE_GPU_BENCHMARK.md');
const VALID_TIMING_SOURCES = new Set(['gpu-timer', 'cpu-ema']);

const round2 = (n) => Math.round(n * 100) / 100;
const round3 = (n) => Math.round(n * 1000) / 1000;
const clamp = (lo, hi, v) => Math.max(lo, Math.min(hi, v));

function percentile(values, pct) {
  if (!Array.isArray(values) || values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const rank = clamp(0, 1, pct) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return sorted[lo];
  return sorted[lo] * (1 - (rank - lo)) + sorted[hi] * (rank - lo);
}

function isNonNegFinite(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

function isPosFinite(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

export function validateGpuTelemetry(report) {
  const errors = [];
  const warnings = [];

  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    return { valid: false, errors: ['Report must be a JSON object'], warnings };
  }
  if (report.schemaVersion !== 1) {
    errors.push(`schemaVersion must equal 1 (got ${JSON.stringify(report.schemaVersion)})`);
  }
  if (typeof report.timestamp !== 'string' || !report.timestamp.trim() || Number.isNaN(Date.parse(report.timestamp))) {
    errors.push('timestamp must be a valid ISO-8601 string');
  }
  if (typeof report.renderer !== 'string' || !report.renderer.trim()) {
    errors.push('renderer must be a non-empty string');
  }
  if (typeof report.vendor !== 'string' || !report.vendor.trim()) {
    errors.push('vendor must be a non-empty string');
  }
  if (!report.viewport || typeof report.viewport !== 'object') {
    errors.push('viewport object is required');
  } else {
    if (!isPosFinite(report.viewport.width)) errors.push('viewport.width must be > 0');
    if (!isPosFinite(report.viewport.height)) errors.push('viewport.height must be > 0');
    if (!isPosFinite(report.viewport.dpr)) errors.push('viewport.dpr must be > 0');
  }
  if (!Number.isInteger(report.width) || report.width <= 0) {
    errors.push('width must be a positive integer');
  }
  if (!Number.isInteger(report.height) || report.height <= 0) {
    errors.push('height must be a positive integer');
  }
  if (!Number.isInteger(report.framesPerPreset) || report.framesPerPreset <= 0) {
    errors.push('framesPerPreset must be a positive integer');
  }
  if (!VALID_TIMING_SOURCES.has(report.timingSource)) {
    errors.push(`timingSource must be "gpu-timer" or "cpu-ema" (got ${JSON.stringify(report.timingSource)})`);
  } else if (report.timingSource !== 'gpu-timer') {
    warnings.push('timingSource is "cpu-ema" — software/CPU timing cannot calibrate hardware GPU thresholds without --allow-cpu-ema');
  }

  if (!Array.isArray(report.results) || report.results.length === 0) {
    errors.push('results must be a non-empty array');
  } else {
    const seen = new Set();
    report.results.forEach((row, i) => {
      const prefix = `results[${i}]`;
      if (!row || typeof row !== 'object') {
        errors.push(`${prefix} must be an object`);
        return;
      }
      if (typeof row.presetId !== 'string' || !row.presetId.trim()) {
        errors.push(`${prefix}.presetId must be a non-empty string`);
      } else if (seen.has(row.presetId)) {
        errors.push(`${prefix}.presetId duplicates "${row.presetId}"`);
      } else {
        seen.add(row.presetId);
      }
      if (typeof row.engine !== 'string' || !row.engine.trim()) {
        errors.push(`${prefix}.engine must be a non-empty string`);
      }
      if (typeof row.tier !== 'string' || !row.tier.trim()) {
        errors.push(`${prefix}.tier must be a non-empty string`);
      }
      for (const field of ['p50Ms', 'p95Ms', 'meanMs', 'gpuMs', 'cpuMs', 'wallMs', 'qualityLevel', 'drawCalls', 'sceneDrawCalls', 'triangles']) {
        if (!isNonNegFinite(row[field])) {
          errors.push(`${prefix}.${field} must be a finite number >= 0`);
        }
      }
      if (isNonNegFinite(row.p50Ms) && isNonNegFinite(row.p95Ms) && row.p95Ms < row.p50Ms - 1e-6) {
        errors.push(`${prefix}.p95Ms (${row.p95Ms}) cannot be less than p50Ms (${row.p50Ms})`);
      }
      if (!VALID_TIMING_SOURCES.has(row.timingSource)) {
        errors.push(`${prefix}.timingSource must be "gpu-timer" or "cpu-ema"`);
      }
    });
  }

  return { valid: errors.length === 0, errors, warnings };
}

function summarizeGroup(rows, p95LimitMs) {
  if (!rows.length) {
    return {
      count: 0,
      p50Ms: 0,
      p95Ms: 0,
      meanMs: 0,
      maxP95Ms: 0,
      maxDrawCalls: 0,
      maxSceneDrawCalls: 0,
      maxTriangles: 0,
      flaggedCount: 0,
    };
  }
  const p50s = rows.map((r) => r.p50Ms);
  const p95s = rows.map((r) => r.p95Ms);
  const means = rows.map((r) => r.meanMs);
  return {
    count: rows.length,
    p50Ms: round3(percentile(p50s, 0.5)),
    p95Ms: round3(percentile(p95s, 0.95)),
    meanMs: round3(means.reduce((a, b) => a + b, 0) / means.length),
    maxP95Ms: round3(Math.max(...p95s)),
    maxDrawCalls: Math.max(...rows.map((r) => r.drawCalls)),
    maxSceneDrawCalls: Math.max(...rows.map((r) => r.sceneDrawCalls)),
    maxTriangles: Math.max(...rows.map((r) => r.triangles)),
    flaggedCount: rows.filter((r) => r.p95Ms > p95LimitMs).length,
  };
}

export function evaluateGpuTelemetry(report, { p95LimitMs = 6.5 } = {}) {
  const limit = isPosFinite(p95LimitMs) ? p95LimitMs : 6.5;
  const rows = Array.isArray(report?.results) ? report.results : [];
  const flaggedPresets = rows
    .filter((r) => r.p95Ms > limit)
    .sort((a, b) => b.p95Ms - a.p95Ms)
    .map((r) => ({
      presetId: r.presetId,
      engine: r.engine,
      tier: r.tier,
      p50Ms: r.p50Ms,
      p95Ms: r.p95Ms,
      meanMs: r.meanMs,
      overshootMs: round3(r.p95Ms - limit),
      drawCalls: r.drawCalls,
      sceneDrawCalls: r.sceneDrawCalls,
      timingSource: r.timingSource,
    }));

  const tierNames = ['cinema3d', 'webgl2', 'hardware'];
  const byTier = {};
  for (const t of tierNames) {
    byTier[t] = summarizeGroup(rows.filter((r) => r.tier === t), limit);
  }
  const overall = summarizeGroup(rows, limit);

  return {
    p95LimitMs: limit,
    timingSource: report.timingSource,
    isGpuTimer: report.timingSource === 'gpu-timer',
    totalPresets: rows.length,
    passingPresets: rows.length - flaggedPresets.length,
    flaggedPresets,
    overall,
    byTier,
  };
}

function deriveTierThreshold(stats, p95LimitMs) {
  if (!stats || stats.count === 0 || stats.p95Ms <= p95LimitMs) {
    return { downgradeMs: 8.3, upgradeMs: 6.2 };
  }
  const overshoot = stats.p95Ms - p95LimitMs;
  const downgradeMs = round2(clamp(6.0, 8.3, 8.3 - overshoot * 0.6));
  const upgradeMs = round2(clamp(4.2, downgradeMs - 1.2, downgradeMs * 0.74));
  return { downgradeMs, upgradeMs };
}

export function deriveCalibratedThresholds(evaluation) {
  const limit = isPosFinite(evaluation?.p95LimitMs) ? evaluation.p95LimitMs : 6.5;
  return {
    default: deriveTierThreshold(evaluation?.overall, limit),
    cinema3d: deriveTierThreshold(evaluation?.byTier?.cinema3d, limit),
    webgl2: deriveTierThreshold(evaluation?.byTier?.webgl2, limit),
    hardware: deriveTierThreshold(evaluation?.byTier?.hardware, limit),
  };
}

export function formatCalibrationBlock(thresholds) {
  const fmt = (t) => `Object.freeze({ downgradeMs: ${Number(t.downgradeMs).toFixed(2).replace(/\.?0+$/, '')}, upgradeMs: ${Number(t.upgradeMs).toFixed(2).replace(/\.?0+$/, '')} })`;
  return [
    '// BEGIN_GPU_CALIBRATION',
    'export const CALIBRATED_GOVERNOR_THRESHOLDS = Object.freeze({',
    `  default: ${fmt(thresholds.default)},`,
    `  cinema3d: ${fmt(thresholds.cinema3d)},`,
    `  webgl2: ${fmt(thresholds.webgl2)},`,
    `  hardware: ${fmt(thresholds.hardware)},`,
    '});',
    '// END_GPU_CALIBRATION',
  ].join('\n');
}

export function renderBenchmarkMarkdown(report, evaluation, thresholds) {
  const lines = [
    '# Hardware GPU Benchmark & Governor Calibration',
    '',
    'Sonora includes a turnkey `?bench=gpu` hardware sweep HUD (`#gpuBenchHud`) that renders every active non-archive studio preset at 5K ultrawide (`5120×1440`, 60 frames/preset, skipping frame 0 setup) and exports `sonora-gpu-telemetry.json`.',
    '',
    '## Capture Workflow (RTX 5080 / 5K Desktop Browser)',
    '',
    '1. Serve Sonora over HTTP (`npm run dev`, or host `sonora-standalone.html` + `sonora-archive-webgl.js` + `sonora-archive-cinema.js` + `sonora-archive-canvas.js` over HTTP/HTTPS).',
    '2. Open `http://127.0.0.1:3000/?bench=gpu` in Chrome/Edge with hardware acceleration enabled (append `&autorun=1` to auto-start immediately after boot).',
    '3. Verify the HUD displays your unmasked GPU renderer (e.g., `NVIDIA GeForce RTX 5080`) and `gpu-timer` (`EXT_disjoint_timer_query_webgl2`).',
    '4. Click **Run 68-Preset GPU Sweep** and wait for completion.',
    '5. Click **Download `sonora-gpu-telemetry.json`**.',
    '6. Validate without modifying repo files:',
    '   ```bash',
    '   node scripts/ingest-gpu-telemetry.mjs ~/Downloads/sonora-gpu-telemetry.json --dry-run',
    '   ```',
    '7. Apply hardware-verified governor thresholds and update this document:',
    '   ```bash',
    '   node scripts/ingest-gpu-telemetry.mjs ~/Downloads/sonora-gpu-telemetry.json --p95-limit 6.5',
    '   ```',
    '   > Note: Non-dry-run ingestion requires `timingSource: "gpu-timer"` unless `--allow-cpu-ema` is explicitly passed. Reports exported via **Export Calibrated Profile** (`GpuAutoCalibrator` / `sonora.gpuCalibration.v1`) use the same `schemaVersion: 1` format and pass `validateGpuTelemetry()` and `--dry-run`; autonomous `ultra-120hz` unlocks at `>= 3840px` (`gpu-timer`, `>= 60` samples, `p95 < 4.2ms`, `avg < 4.2ms`) and exits at `p95 >= 6.5ms` or `avg > 5.8ms`.',
    '',
    '## Latest Ingested Run',
    '',
    `- **Timestamp**: \`${report.timestamp}\``,
    `- **Renderer**: \`${report.renderer}\``,
    `- **Vendor**: \`${report.vendor}\``,
    `- **Timing Source**: \`${report.timingSource}\`${evaluation.isGpuTimer ? ' (hardware timer verified)' : ' (CPU EMA fallback)'}`,
    `- **Sweep Target**: \`${report.width}×${report.height}\` · \`${report.framesPerPreset}\` frames/preset`,
    `- **Browser Viewport**: \`${report.viewport.width}×${report.viewport.height} @ ${report.viewport.dpr}x\``,
    `- **Pass / Flagged (\`p95 <= ${evaluation.p95LimitMs}ms\`)**: **${evaluation.passingPresets} / ${evaluation.totalPresets}** passing · **${evaluation.flaggedPresets.length}** flagged`,
    '',
    '### Overall & Per-Tier Summary',
    '',
    '| Tier | Presets | p50 (ms) | p95 (ms) | Mean (ms) | Max p95 (ms) | Max Draws (Total / Scene) | Flagged |',
    '| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    `| Overall | ${evaluation.overall.count} | ${evaluation.overall.p50Ms.toFixed(3)} | ${evaluation.overall.p95Ms.toFixed(3)} | ${evaluation.overall.meanMs.toFixed(3)} | ${evaluation.overall.maxP95Ms.toFixed(3)} | ${evaluation.overall.maxDrawCalls} / ${evaluation.overall.maxSceneDrawCalls} | ${evaluation.overall.flaggedCount} |`,
  ];

  for (const tierName of ['cinema3d', 'webgl2', 'hardware']) {
    const s = evaluation.byTier[tierName];
    lines.push(
      `| ${tierName} | ${s.count} | ${s.p50Ms.toFixed(3)} | ${s.p95Ms.toFixed(3)} | ${s.meanMs.toFixed(3)} | ${s.maxP95Ms.toFixed(3)} | ${s.maxDrawCalls} / ${s.maxSceneDrawCalls} | ${s.flaggedCount} |`
    );
  }

  lines.push(
    '',
    '### Calibrated `FrameTimeGovernor` Thresholds',
    '',
    '| Tier | `downgradeMs` | `upgradeMs` | Hysteresis Band |',
    '| :--- | ---: | ---: | ---: |'
  );
  for (const tierName of ['default', 'cinema3d', 'webgl2', 'hardware']) {
    const t = thresholds[tierName];
    lines.push(`| ${tierName} | ${t.downgradeMs.toFixed(2)} | ${t.upgradeMs.toFixed(2)} | ${(t.downgradeMs - t.upgradeMs).toFixed(2)} ms |`);
  }

  lines.push('', `### Flagged Presets (\`p95Ms > ${evaluation.p95LimitMs}ms\`)`, '');
  if (evaluation.flaggedPresets.length === 0) {
    lines.push(`All ${evaluation.totalPresets} presets satisfied the ${evaluation.p95LimitMs} ms p95 budget.`);
  } else {
    lines.push(
      '| Preset ID | Engine | Tier | p50 (ms) | p95 (ms) | Overshoot (ms) | Draws (Total / Scene) | Timing |',
      '| :--- | :--- | :--- | ---: | ---: | ---: | ---: | :--- |'
    );
    for (const f of evaluation.flaggedPresets) {
      lines.push(
        `| \`${f.presetId}\` | ${f.engine} | ${f.tier} | ${f.p50Ms.toFixed(3)} | ${f.p95Ms.toFixed(3)} | +${f.overshootMs.toFixed(3)} | ${f.drawCalls} / ${f.sceneDrawCalls} | \`${f.timingSource}\` |`
      );
    }
  }

  lines.push(
    '',
    '### Full Preset Telemetry',
    '',
    '| Preset ID | Engine | Tier | p50 (ms) | p95 (ms) | Mean (ms) | GPU (ms) | CPU (ms) | Draws (Total / Scene) | Triangles | Timing |',
    '| :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |'
  );
  for (const r of report.results) {
    lines.push(
      `| \`${r.presetId}\` | ${r.engine} | ${r.tier} | ${r.p50Ms.toFixed(3)} | ${r.p95Ms.toFixed(3)} | ${r.meanMs.toFixed(3)} | ${r.gpuMs.toFixed(3)} | ${r.cpuMs.toFixed(3)} | ${r.drawCalls} / ${r.sceneDrawCalls} | ${r.triangles} | \`${r.timingSource}\` |`
    );
  }
  lines.push('');
  return lines.join('\n');
}

function parseArgs(argv) {
  const opts = {
    inputPath: null,
    dryRun: false,
    allowCpuEma: false,
    p95LimitMs: 6.5,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--allow-cpu-ema') {
      opts.allowCpuEma = true;
    } else if (arg === '--p95-limit' && argv[i + 1]) {
      opts.p95LimitMs = Number(argv[++i]);
    } else if (arg.startsWith('--p95-limit=')) {
      opts.p95LimitMs = Number(arg.slice('--p95-limit='.length));
    } else if (!arg.startsWith('-')) {
      opts.inputPath = arg;
    }
  }
  return opts;
}

function runCli() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.inputPath) {
    console.error('Usage: node scripts/ingest-gpu-telemetry.mjs <sonora-gpu-telemetry.json> [--dry-run] [--allow-cpu-ema] [--p95-limit 6.5]');
    process.exit(1);
  }
  const absInput = path.resolve(process.cwd(), opts.inputPath);
  if (!fs.existsSync(absInput)) {
    console.error(`Telemetry file not found: ${absInput}`);
    process.exit(1);
  }
  let report;
  try {
    report = JSON.parse(fs.readFileSync(absInput, 'utf8'));
  } catch (err) {
    console.error(`Failed to parse JSON telemetry: ${err.message}`);
    process.exit(1);
  }

  const validation = validateGpuTelemetry(report);
  for (const w of validation.warnings) {
    console.warn(`[WARN] ${w}`);
  }
  if (!validation.valid) {
    console.error('[ERROR] Invalid GPU telemetry schema:');
    for (const e of validation.errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  const evaluation = evaluateGpuTelemetry(report, { p95LimitMs: opts.p95LimitMs });
  const thresholds = deriveCalibratedThresholds(evaluation);

  console.log(
    `Validated ${evaluation.totalPresets} presets from "${report.renderer}" (${report.timingSource}) — ${evaluation.passingPresets} pass / ${evaluation.flaggedPresets.length} flagged (> ${evaluation.p95LimitMs}ms p95)`
  );
  console.log('Proposed CALIBRATED_GOVERNOR_THRESHOLDS:', JSON.stringify(thresholds));

  if (opts.dryRun) {
    if (!evaluation.isGpuTimer) {
      console.warn('[DRY-RUN WARNING] timingSource is not "gpu-timer". Non-dry-run calibration requires hardware gpu-timer (or --allow-cpu-ema).');
    }
    console.log('[DRY-RUN] No files modified.');
    return;
  }

  if (!evaluation.isGpuTimer && !opts.allowCpuEma) {
    console.error(
      `[ERROR] Refusing to calibrate governor thresholds from timingSource="${report.timingSource}". Capture with EXT_disjoint_timer_query_webgl2 ("gpu-timer") or pass --allow-cpu-ema.`
    );
    process.exit(1);
  }

  const mathSrc = fs.readFileSync(CINEMA_MATH_PATH, 'utf8');
  const blockRe = /\/\/ BEGIN_GPU_CALIBRATION[\s\S]*?\/\/ END_GPU_CALIBRATION/;
  if (!blockRe.test(mathSrc)) {
    console.error('[ERROR] Could not locate BEGIN_GPU_CALIBRATION..END_GPU_CALIBRATION markers in app/renderer/cinema-math.js');
    process.exit(1);
  }
  const updatedMathSrc = mathSrc.replace(blockRe, () => formatCalibrationBlock(thresholds));
  fs.writeFileSync(CINEMA_MATH_PATH, updatedMathSrc);

  const md = renderBenchmarkMarkdown(report, evaluation, thresholds);
  fs.writeFileSync(BENCHMARK_DOC_PATH, md);

  console.log(`Updated ${path.relative(ROOT_DIR, CINEMA_MATH_PATH)} and ${path.relative(ROOT_DIR, BENCHMARK_DOC_PATH)}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli();
}
