# Hardware GPU Benchmark & Governor Calibration

Sonora includes a turnkey `?bench=gpu` hardware sweep HUD (`#gpuBenchHud`) that benchmarks every active non-archive studio preset at 5K ultrawide (`5120×1440`, 60 frames/preset, skipping frame 0 setup) and exports `sonora-gpu-telemetry.json` for deterministic `FrameTimeGovernor` calibration.

## 1. Prerequisites

- Desktop Chromium browser (Chrome or Edge) with **hardware GPU acceleration enabled** (target reference: **NVIDIA GeForce RTX 5080** driving `5120×1440`).
- Sonora served over HTTP/HTTPS (never `file://`), using either `npm run dev` or hosting `sonora-standalone.html` alongside `sonora-archive-webgl.js`, `sonora-archive-cinema.js`, and `sonora-archive-canvas.js`.
- WebGL2 `EXT_disjoint_timer_query_webgl2` support so the HUD reports `gpu-timer` rather than `cpu-ema`.

## 2. Capture Telemetry via `?bench=gpu`

1. Start Sonora:
   ```bash
   npm run dev
   ```
2. Open the benchmark URL in Chrome/Edge:
   ```text
   http://127.0.0.1:3000/?bench=gpu
   ```
   *(Optional: append `&autorun=1` to launch the sweep automatically 180 ms after boot.)*
3. Confirm the top-right **Hardware GPU Sweep** HUD (`#gpuBenchHud`) displays:
   - **Renderer**: your unmasked GPU string via `WEBGL_debug_renderer_info` (e.g., `ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 ...)`).
   - **Viewport**: active browser resolution and DPR (`width×height @ dprx`).
   - **Timing**: `gpu-timer` badge (green). If it reads `cpu-ema` (amber), check `chrome://gpu` for WebGL2 timer query support or software rendering fallback.
4. Click **Run 68-Preset GPU Sweep**. Progress displays live (`12/68 — preset-id`), yielding to the browser between presets so the UI stays responsive.
5. Inspect the HUD summary (`p50`, `p95`, and `max total/scene draw calls`), then click **Download `sonora-gpu-telemetry.json`**.

## 3. Validate & Ingest Telemetry

First inspect the captured report without editing any repository files:

```bash
node scripts/ingest-gpu-telemetry.mjs ~/Downloads/sonora-gpu-telemetry.json --dry-run
```

Apply calibrated governor thresholds to `app/renderer/cinema-math.js` (`// BEGIN_GPU_CALIBRATION` .. `// END_GPU_CALIBRATION`) and overwrite this document with the measured report:

```bash
node scripts/ingest-gpu-telemetry.mjs ~/Downloads/sonora-gpu-telemetry.json --p95-limit 6.5
```

### CLI Flags

| Flag | Default | Purpose |
| :--- | :--- | :--- |
| `--dry-run` | `false` | Validates schema, flags `p95Ms > p95-limit`, prints proposed thresholds, warns on `cpu-ema`, and exits `0` without writing files. |
| `--allow-cpu-ema` | `false` | Permits non-dry-run calibration when `timingSource` is `"cpu-ema"` (not recommended for hardware GPU tuning). |
| `--p95-limit <ms>` | `6.5` | p95 frame-time budget threshold used to flag presets and tighten governor downgrade triggers. |

## 4. Current Baseline Governor Thresholds (Pre-Hardware Capture)

No hardware `gpu-timer` capture has been ingested into this branch yet. `CALIBRATED_GOVERNOR_THRESHOLDS` in `app/renderer/cinema-math.js` remains locked at the conservative default 60/120 Hz headroom profile:

| Tier | `downgradeMs` | `upgradeMs` | Hysteresis Band |
| :--- | ---: | ---: | ---: |
| `default` | 8.30 | 6.20 | 2.10 ms |
| `cinema3d` | 8.30 | 6.20 | 2.10 ms |
| `webgl2` | 8.30 | 6.20 | 2.10 ms |
| `hardware` | 8.30 | 6.20 | 2.10 ms |

## 5. Telemetry Schema (`schemaVersion: 1`)

```json
{
  "schemaVersion": 1,
  "timestamp": "2026-12-26T00:00:00.000Z",
  "renderer": "ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 ...)",
  "vendor": "Google Inc. (NVIDIA)",
  "userAgent": "...",
  "viewport": { "width": 5120, "height": 1440, "dpr": 1 },
  "width": 5120,
  "height": 1440,
  "framesPerPreset": 60,
  "timingSource": "gpu-timer",
  "summary": { "presetCount": 68, "p50Ms": 2.4, "p95Ms": 4.9, "maxDrawCalls": 180, "maxSceneDrawCalls": 120 },
  "results": [
    {
      "presetId": "cin3d-kinetic-curl-accelerator",
      "engine": "cinema3d",
      "tier": "cinema3d",
      "p50Ms": 2.6,
      "p95Ms": 4.1,
      "meanMs": 2.8,
      "gpuMs": 2.8,
      "cpuMs": 1.2,
      "wallMs": 1.2,
      "timingSource": "gpu-timer",
      "qualityLevel": 0,
      "drawCalls": 42,
      "sceneDrawCalls": 30,
      "triangles": 128000
    }
  ]
}
```
