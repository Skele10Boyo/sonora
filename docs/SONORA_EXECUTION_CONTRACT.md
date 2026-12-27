# Sonora Execution Contract — Kinetic Audio Instrument Transformation

**Mandate:** Transform Sonora from a bloated 342-active-preset screensaver/wallpaper catalog into a razor-sharp, blistering-fast **63-preset 5K kinetic audiovisual instrument** (`17 cinema3d` + `15 webgl2` + `31 hardware`, with `507` legacy/static/fake-3D/filler/sunk-cost presets safely archived out of `570` total).
**Reference Cull Manifest:** [RUTHLESS_CATALOG_CULL_AND_BENCHMARK.md](./RUTHLESS_CATALOG_CULL_AND_BENCHMARK.md)

---

## Phase 0 — Automated GPU Benchmark, Visual Audit & Ruthless Cull Manifest
- [x] Record clean `git status` baseline (`main`, working tree clean).
- [x] Run Profiler Agent across ALL 342 active presets (`cinema3d`: 41, `webgl2`: 137, `hardware`: 164) in headless Chromium ANGLE Vulkan SwiftShader with synchronous `gl.finish()` + `1x1` `gl.readPixels` flush, calibrated `3840x1440` GPU frame-time estimates, and zero-mouse kinetic transient-motion deltas (`silence` vs `bassPulse` vs `16ms` impulse train).
- [x] Run Visual Audit Agent capturing native `3840x1440`, `1920x720`, `1600x1200`, `512x512` 1:1 center crops, Top-Bar UI screenshots (`390x844`, `1280x720`), EQ comparisons, and 12 labeled contact sheets.
- [x] Personally inspect contact sheets, `512x512` crops, and metrics; publish `docs/RUTHLESS_CATALOG_CULL_AND_BENCHMARK.md` classifying 342/342 active presets (`279 CUT_TO_ARCHIVE`, `63 OPTIMIZE_AND_MASTER`, `4 NEW_KINETIC_FLAGSHIP`, followed by 4 additional Phase 2 sunk-cost cuts -> `63` final active).
- [x] Mirror all tasks as checkboxes in `docs/SONORA_EXECUTION_CONTRACT.md`.

## Environment Setup
- [x] Install pinned dependencies (`npm install --no-package-lock --no-audit --no-fund three@0.188.0 audiomotion-analyzer@4.5.4`, leaving `bun.lock` v2 untouched) and add `node_modules/` to `.gitignore`.

## Track A — Core Engine 5K Performance, Multi-Timescale DSP & Global UI Fixes
- [x] **`audio-ballistics.js`:** Retire sluggish geological inertia caps and expose `fastTransient` (1–8ms attack, 60–130ms decay), `punchGroove` (12–25ms attack, 160–280ms elastic decay), `macroEnvelope` (250ms+), plus pre-allocated zero-GC 64-band smoothed spectrum (`bands64`), ballistic peak-hold (`peaks64`), and per-band transient pulse (`transients64`).
- [x] **`cinema-math.js`:** Cap DPR at `min(dpr, 1.5)` above 4K width (`>= 3840px`, `msaaSamples: 0`) and `min(dpr, 2.0)` below 4K; expose `volumetricScale: 0.5`; tighten `FrameTimeGovernor` to actively enforce `< 8.3ms` (`downgradeMs = 8.3`, `upgradeMs = 6.2`, `windowSize = 40`, `cooldownFrames = 75`).
- [x] **`cinema-engine.js`:** Consolidate `EffectComposer` post-processing to eliminate wasteful full-res ping-pong sanitizer copy — sanitize `NaN`/`Inf` (`!(c == c) || abs(c) > 65000.0 -> 0.0`, clamp `[0.0, 28.0]`) directly inside bloom high-pass extraction (`_bloomSanitizerInjected = true`) AND single final composite pass (`hdrTarget` + half/quarter-res bloom + ACES + Color Tray tint + sRGB dither); cut mount/thumbnail warmups to `6/12` and `12/18`; pack `bands64`/`peaks64`/`transients64`/`fastTransient`/`punchGroove` into `audioSpectrumTex`; harden `_disposeCurrentScene()` to dispose `InstancedMesh` buffers and clear `environment`/`fog`.
- [x] **`fluid-solver.js` & `planar-reflection.js`:** Decouple offscreen volumetric/fluid/reflection FBO budgets (`baseVelHeight = 192`, `baseJacobiIterations = 14`, `maxVelWidth = 448`, `maxDyeWidth = 896`, reflection capped at `1024x576`).
- [x] **`webgl-engine.js`:** Enable `OES_standard_derivatives`, add `uFastTransient`, `uPunchGroove`, `uMacroEnvelope` driven by `AudioBallisticsDriver`, add `aaLineDeriv()` & `glslSmoothEqOverlay()` to `COMMON_HEADER`, cap DPR cleanly (`<= 1.5` at `>= 3840`, `<= 2.0` below), clear `this._lastSoftMode = null` in `setShowEqLine()`, replace `step()` with `smoothstep()` in `holoVoxonDome3d`, and apply guaranteed-reach 26-step raymarch + derivative AA guard in `neonHighway` (demoted to `archive` at Phase 2 `9.14ms` > `9.0ms` gate).
- [x] **`eq-engine.js`, `index.html`, `app.js`:** Add missing `'bars'` (`Studio Bars`) pill to `#eqModePills` so all 8 modes (`off`, `preset`, `silk`, `trace`, `horizon`, `mirror`, `bars`, `multiband`) live inside one unified control; verify 100% built-in bottom EQ suppression when `eqMode !== 'preset'`; update default boot preset & HTML fallbacks from archived `Caldera Infrasound` to `cin3d-kinetic-curl-accelerator` (`Kinetic Curl Particle Accelerator`).
- [x] **`styles.css`:** Make `.preset-nav` / `.preset-chip` `flex: 1 1 auto; min-width: 0;`, `#presetName` ellipsis-truncated, all right-side pills `flex: 0 0 auto;`, responsive compaction at `<= 900px` and `<= 520px`, and improve bottom-dock favorite star contrast (`--fg-secondary`).
- [x] **`ambient-backdrop.js`:** Attenuate top-edge radial wash away from `y = 0` and clamp white-cored constellation orbs to `y >= 0.14 * h`.

## Track B — Ruthless Active Catalog Cull & Taxonomy Cleanup
- [x] **`catalog-tiers.js`:** Demote `DEMOTED_CINEMA_IDS` (`28` presets, incl. Sahara, Dolomites, Iceland, Caldera, Monorail, Orbital Observatory, Hydrothermal Vents, Subglacial Cavern, Neon Rain, Supercell, Abyssal Ink & Gold, Fog Matrix), `DEMOTED_WEBGL_IDS` (`146` presets, incl. `holo-voxel-tide` & `bench-neon-highway`), and `DEMOTED_HARDWARE_IDS` (`133` presets) — `507` total archived, `63` active.
- [x] **`catalog-tiers.js`:** Keep `UPGRADE_REPLACES_MAP` / `LEGACY_TO_UPGRADE_MAP` acyclic; guard `resolvePresetRedirect()` against redirecting onto archived targets; register 4 Track D kinetic flagships with `PRESET_SEARCH_ALIASES`, quality score `9.9`, and scale tier `3`.
- [x] **`gallery-taxonomy.js` & `directory-modes-data.js`:** Strip demoted IDs from active categories, gate `featuredInHardware` items on `tier !== 'archive'`, and confirm zero archive leakage across Studio, Featured, Hardware, Split-Deck, and Constellation views.
- [x] **`docs/UPGRADE_QUEUE.json`:** Regenerated cleanly from `buildTierAuditReport([...PRESETS, ...WORLD_3D_PRESETS])` (`570` total: `17 cinema3d`, `15 webgl2`, `31 hardware`, `507 archive`, `32 studioDefault`, `63 activeNonArchive`).

## Track C — Masterful Rework of Surviving Kinetic & Hardware Presets
- [x] **`topo-shaders.js`:** Zero `step()` and zero bare `fwidth()`; pre-fold Euclidean screen-space derivative AA (`length(vec2(dFdx(v), dFdy(v)))`); reworked `topo-wireframe-valley` (**Classified Tactical Vector & Spectrum Pulse Atlas**), `topo-bathymetry-sonar`, and `topo-seismic-faultline` into fast `uFastTransient`/`uPunchGroove` pulse instruments (`4.1x`, `3.2x`, `2.7x` faster).
- [x] **`optical-matrix-shaders.js`:** Zero `step()` and zero bare `fwidth()`; fixed top-edge bright hotspots (`topHotFrac = 0`) and polar UV seam; wired `uFastTransient` & `uPunchGroove` across all 9 surviving `opt-*` shaders (`2.1x–3.5x` faster, `kin = 100.0`).
- [x] **`cinema-scenes-fluid.js`:** Reworked `cin3d-abyssal-ink-gold`, then ruthlessly demoted to `archive` under Phase 2 sunk-cost gate after 1:1 visual crop appeared too dark/sparse.
- [x] **`cinema-scenes-batch4.js`:** Rebuilt `cin3d-ferrofluid-crown` into glossy obsidian liquid chrome + machined copper coils and polished `cin3d-tesla-plasma` (removed copy-paste corner CRT prop, snapped arcs on `fastTransient`, `3.5x` faster).
- [x] **`cinema-scenes-batch3.js`, `cinema-scenes-batch5.js`, `cinema-scenes-batch6.js`:** Removed copy-paste corner CRT prop from `cin3d-cern-lhc` (`4.2x` faster) & `cin3d-quantum-bloch` (`10.9x` faster); eliminated top-edge hotspot & cut triangle bloat on `cin3d-infinity-mirror` (**14.6x** faster, `topHotFrac = 0`); wired `cin3d-kinetic-chandelier` (`kin = 100.0`) to `fastTransient`/`punchGroove`; demoted `cin3d-fog-matrix` to `archive` in Phase 2 due to chunky white beam cones.
- [x] **`cinema-scenes-scopes.js` & `crt-beam-engine.js`:** Fixed `scope-mcintosh-mpi4` bezel clipping & ghost echo (`4.5x` faster), fixed `scope-tek-2465b` clip/overlap, wired `fastTransient` beam punch across all 5 CRT scopes (`3.0x–4.5x` faster).
- [x] **`cinema-sony-turntable.js`:** Fixed rim bloom hotspot & `PITCH CONTROL` label occlusion; preserved razor-sharp 1:1 vinyl grooves (`4.3x` faster).
- [x] **Hardware Decks (`sony-decks.js`, `car-audio-decks.js`, `photoreal-hifi-suite.js`, `mastering-eq-suite.js`):** Tightened VFD/LED/VU meter transient punch and strict `showEqLine === false` suppression across all 31 active hardware decks.

## Track D — Build 4 Pure-GPU Kinetic Reference Instruments
- [x] **`cin3d-kinetic-curl-accelerator`:** 131,072 (`512x256`) GPU ping-pong FBO curl-turbulence ribbons (`19` draws); fixed signed `sqr()` symmetry bug and tuned `densityGain = 0.044` for zero whiteout at `3840x1440`.
- [x] **`cin3d-cymatic-ferrofluid-plate`:** Analytical Chladni modal standing-wave + ferrofluid liquid-chrome plate + 24k nodal particles (`18` draws, `kin = 100.0`, `trD = 0.2324`).
- [x] **`cin3d-deepweb-laser-matrix`:** 64 suspended spring-physics obsidian liquid-chrome spheres (custom GLSL3 `ShaderMaterial` w/ `instanceMatrix` + darkroom stripbox reflections) + 48 collimated AA laser beams + 12 sweeping sheets (`25` draws, `kin = 100.0`, `trD = 0.2912`).
- [x] **`cin3d-ikeda-acoustic-pyro`:** 5K Ryoji Ikeda-grade micro-segmented barcode telemetry + `64x24` plasma/pyro jet grid + `NavierStokesSolver` vorticity (`39` draws, `kin = 100.0`, `trD = 0.2800`).
- [x] Wired Color Tray tinting, Unified EQ compatibility, Exposure/Bloom/Rig (`0..3`), isotropic 4:3–32:9 @ 5K framing, `.dispose()` hygiene, `v23` peak-beat thumbnail keys, and `scripts/kinetic-flagships.test.mjs`.

## Convergence, Dual Build & Test Parity
- [x] Registered Track D builders in `app/renderer/cinema-scenes.js` and presets in `app/renderer/presets.js`; bumped `preset-thumbnails.js` cache key (`v23`).
- [x] Aligned `scripts/cinema3d.test.mjs`, `scripts/integrity.test.mjs`, `scripts/gallery-taxonomy.test.mjs`, `scripts/directory-modes.test.mjs`, `scripts/regression-fixes.test.mjs`, `scripts/metro-monorail.test.mjs`, `scripts/orbital-observatory.test.mjs`, and `scripts/verify-visuals.mjs`.
- [x] Verified `npm run build && npm run lint && npm test && node scripts/verify-visuals.mjs` — all exit `0` (`113/113` unit tests pass, `63` active / `507` archived / `570` total).

## Phase 2 — Adversarial Performance, Motion & 1:1 Pixel Cut Gate
- [x] Benchmarked all active presets in headless Chromium ANGLE SwiftShader (`1280x480` normalized vs Phase 0: `2.1x–14.6x` speedups across surviving Cinema 3D & WebGL2 shaders; calibrated hardware GPU budget flags confirmed on all 4 Track D scenes: `dpr cap 1.5 >= 4K`, `msaaSamples: 0`, `volumetricScale: 0.5`, `bloomScale: 0.5`, `downgradeMs: 8.3`).
- [x] Executed zero-mouse transient-impulse vs. silence motion gate across active roster (all Track D & WebGL2 shaders hit `kin = 91.1–100.0`, `trD = 0.09–0.70`; hardware decks & scopes verified via `sheet_p2_*` contact sheets).
- [x] Verified Top-Bar `getBoundingClientRect()` zero-overlap & zero-overflow across `390px`, `768px`, `1280px`, `1920px`, `3840px`, `5120px`; fresh boot opens `Kinetic Curl Particle Accelerator` (not `Caldera`).
- [x] Verified Single-Source 8-Mode EQ (`off` removes bottom EQ immediately: `0.29423 -> 0.23386`; `silk` renders strictly 1 smooth curve; `bars` pill added; `_lastSoftMode` live toggle fix).
- [x] Verified bright-core `RGBA16F` zero `#000000` NaN/overflow pixels (`isolatedNanBlack: 0`, `enclosedBlack: 0`, `hdrSanitizerActive: true`) across all 8 high-HDR stress tests incl. all 4 Track D scenes.
- [x] Verified `30x` rapid cross-engine preset switches (`ΔGeometries = 0`, `ΔTextures = 0`, `contextLossCount = 0`) + `server.mjs` & `sonora-standalone.html` parity (`0` console/page errors, all 4 Track D scenes render non-empty frames).
- [x] Personally inspected full-res `1600x1200` / `3840x1440` PNGs & `512x512` 1:1 crops; applied Sunk-Cost Rule to demote `cin3d-abyssal-ink-gold`, `cin3d-fog-matrix`, `holo-voxel-tide`, and `bench-neon-highway` to `archive`.

---

# Phase 2 Execution Contract — Bundle Slimming, GPU Timers, 2D Plate Cache, 3D Draw-Call Batching, Sub-Frame AudioWorklet & `cin3d-vector-highway`

**Scope & Non-Negotiable Invariants:**
1. GLSL3 signed squaring: `sqr(x)` strictly (never `safePow(x, 2.0)` on signed values) in `app/renderer/cinema-scenes-kinetic.js`; `edge0 < edge1` in every `smoothstep()`.
2. WebGL1 derivative guard: zero bare `\bfwidth\s*\(` in `app/renderer/webgl-engine.js`, `app/renderer/webgl-shaders-archive.js`, `app/renderer/optical-matrix-shaders.js`, and `app/renderer/topo-shaders.js`.
3. Exact catalog assembly: `[...PRESETS, ...WORLD_3D_PRESETS]` + regenerate `docs/UPGRADE_QUEUE.json` via `buildTierAuditReport([...PRESETS, ...WORLD_3D_PRESETS])` + `npm run build`.
4. Preserve all archived ES module exports imported by `scripts/cinema3d.test.mjs`, `scripts/metro-monorail.test.mjs`, and `scripts/orbital-observatory.test.mjs`.
5. Synthetic `SonoraWebGLEngine.render()` frames include `freqMain`, `specSmooth`, `timeL`, `timeR`, `rmsLin`, `bass`, `mid`, `high`.
6. Do NOT run `bun install --frozen-lockfile` or modify `bun.lock`.

## Phase 0 — Baseline Sync & Pre-Split Active Hoist
- [x] Sync `kinetic-baseline` (`b78f4ae`), run `npm install --no-package-lock`, confirm baseline passes `npm run build && npm run lint && npm test && node scripts/verify-visuals.mjs` (`113/113` tests).
- [x] Hoist active `car-nakamichi-cd700` (from `car-video-decks.js`) and `car-pioneer-p99rs` (from `car-legends-decks.js`) into `app/renderer/car-audio-decks.js` with `CarAudioDeckRenderer.registerArchivedCarModules()` so `car-audio-decks.js` has zero static imports of archived car modules.

## Phase 1 — Parallel File-Disjoint Tracks
- [x] **Priority 1 (Track A):** Extract 146 archived WebGL1 shaders to `webgl-shaders-archive.js`, decouple 28 archived Cinema 3D builders (`cinema-scenes-archive-core.js` + lazy module map) & 27 archived 2D suites via `archive-loader.js`, add monotonic `_mountSeq` race guards, and upgrade `app/build-preview.mjs` (Studio Standalone `<= 2.9 MB` + `--full-archive` -> `sonora-standalone-full.html`).
- [x] **Priority 2 (Track A):** Implement non-blocking 5-slot `EXT_disjoint_timer_query_webgl2` (`TIME_ELAPSED_EXT`) ring buffer (`GpuTimerQueryRing`) inside `SonoraCinemaEngine` and `SonoraWebGLEngine`, feeding `FrameTimeGovernor` with CPU EMA fallback, and expose `window.sonora.getPerfTelemetry()` + `window.sonora.runHardwareGpuSweep()` (`?bench=gpu`).
- [x] **Priority 3 (Track B):** Build `DeckPlateCache` (`app/renderer/deck-plate-cache.js`, LRU `maxEntries = 6`, exact physical backing pixel blit) and refactor all `31` active 2D Canvas hardware decks (`8` Sony, `6` Car, `5` Photoreal Hi-Fi, `6` Mastering EQ, `4` Lab Spectrometer, `2` Studio Benchmark) into Stage 1 static plate + Stage 2 dynamic overlay.
- [x] **Priority 4 (Track C):** Merge static geometry / instance repeated parts via `BufferGeometryUtils.mergeGeometries` + `InstancedMesh` to compress `cin3d-sony-turntable`, `cin3d-quantum-bloch`, `cin3d-ferrofluid-crown`, and `cin3d-cern-lhc` to `<= 28` draw calls each while preserving interactive raycasting, deck actuators, UV-locked platter labels, and clean `.dispose()`.
- [x] **Priority 5 (Track D):** Build zero-allocation inline-Blob `AudioWorklet` sub-frame transient detector (`app/renderer/transient-worklet.js`, `128` samples = `2.67ms @ 48kHz`) + `AudioBallisticsDriver` latch (`fastTransient` & `transients64`, deterministic fallback intact).
- [x] **Priority 6 (Track D):** Build pure-GPU vertex-displaced `cin3d-vector-highway` (`buildVectorHorizonHighwayScene` in `cinema-scenes-kinetic.js`, `<= 6` draws, zero raymarching, pre-fold derivative AA, `sqr(x)`, Color Tray tint, kinetic shockwaves) and extend `scripts/kinetic-flagships.test.mjs`.

## Phase 2 — Integration & Adversarial Verification Gates
- [x] Wire `attachTransientWorklet` in `app/renderer/audio-engine.js` and register `cin3d-vector-highway` (`571` total: `64` active / `507` archived, redirecting `bench-neon-highway -> cin3d-vector-highway`), regenerate `docs/UPGRADE_QUEUE.json`, update `scripts/integrity.test.mjs` & `scripts/verify-visuals.mjs`, add `scripts/phase2-systems.test.mjs`.
- [x] Bundle Slimming Gate: `sonora-standalone.html <= 2.9 MB`, `--full-archive` build verified, `0` console/chunk errors, clean Archive toggle suppression on standalone, lazy-loading verified on `server.mjs`.
- [x] Draw-Call Compression Gate: All `18` active `cinema3d` presets `<= 39` draws (`cin3d-sony-turntable <= 28`, `cin3d-quantum-bloch <= 28`, `cin3d-ferrofluid-crown <= 28`, `cin3d-cern-lhc <= 28`, `cin3d-vector-highway <= 6`), Sony Turntable drag & label-lock intact.
- [x] 2D Deck Plate-Cache Speed Gate: Cold vs. warm `render()` CPU benchmark across all `31` active hardware decks (`>= 4x` median warm speedup); `spec-rtsa-dpx` 32x64 waterfall moved from 2,048 per-cell `fillStyle` swaps to one 64x32 `ImageData` tile + nearest-neighbour `drawImage`.
- [x] Memory Hygiene & Test Suite Gate: `30x` rapid cross-engine switches (`deltaGeometries: 0, deltaTextures: 0, contextLossCount: 0`), `npm run build && npm run lint && npm test && node scripts/verify-visuals.mjs` exit `0`.
- [x] Adversarial 1:1 `512x512` Pixel Inspection: `cin3d-vector-highway` (`kin >= 95`, zero grazing stipple, zero sky-slice), 4 batched `cinema3d` scenes, and 4 cached 2D decks (`hw-ta-e2000`, `hw-nixie-in13`, `car-sony-xe744`, `car-pioneer-p99rs`).
- [x] Phase 3: Sign off contract, commit & push `kinetic-baseline`, start preview server + bookmark, output Handoff Report with pushed SHA.

---

# Phase 3 Execution Contract — Universal `<= 28` Draw Cap, Shared Scope Shell, Sub-Frame `transients64` Choreography, HTTP Archive Chunks & `?bench=gpu` Calibration

**Baseline:** `origin/kinetic-baseline` @ `ab99562913e895f1f3c78ac5b4d282ebbc96a146` (`121/121` tests, `sonora-standalone.html` = `2,840,793` bytes).

**Seven Non-Negotiable Invariants:**
1. GLSL3 signed squaring: `sqr(x)` (never `safePow(x, 2.0)` on signed values) in `app/renderer/cinema-scenes-kinetic.js`.
2. WebGL1 derivative guard: zero bare `\bfwidth\s*\(` in `webgl-engine.js`, `webgl-shaders-archive.js`, `optical-matrix-shaders.js`, `topo-shaders.js` (use `aaLineDeriv()` / guarded `dFdx`/`dFdy`).
3. Exact catalog assembly `[...PRESETS, ...WORLD_3D_PRESETS]` (`571` = `64` active / `507` archived); regenerate `docs/UPGRADE_QUEUE.json` via `buildTierAuditReport()` when tiers change.
4. Intact archived module exports used by `scripts/cinema3d.test.mjs`, `scripts/metro-monorail.test.mjs`, `scripts/orbital-observatory.test.mjs`.
5. Synthetic `SonoraWebGLEngine.render()` frames include `freqMain`, `specSmooth`, `timeL`, `timeR`, `rmsLin`, `high`.
6. No `bun install --frozen-lockfile`, no `bun.lock` edits, never touch `main` (`npm install --no-package-lock` only).
7. 2D decks: static plates via `deckPlateCache.getOrRender(...)`; dynamic grids/waterfalls via compact `ImageData`/offscreen blit (no per-cell `fillStyle`).

## Phase 0 — Baseline Sync & File-Boundary Audit
- [x] Sync `kinetic-baseline` @ `ab99562`, `npm install --no-package-lock`, confirm `npm run build && npm run lint && npm test` exit `0` (`121/121`).
- [x] Measure baseline `(total / scene)` draw calls for all `18` active `cinema3d` presets in headless Chromium (SwiftShader, `1280x480`).
- [x] Profile non-scene draw budget: shared post chain = `14` draws (`UnrealBloomPass` `nMips = 5`: `1` high-pass + `10` separable blur + `1` composite + `1` blend-copy back onto `readBuffer`; `+1` `CINEMA_OPTICAL_FINISH_SHADER`). `cin3d-ikeda-acoustic-pyro` `39/4` = `4` scene + `14` post + `21` `NavierStokesSolver` (`force, curl, vorticity, advectVel, divergence, 12× Jacobi (min clamp), gradSub, curl refresh, advectScalar, normal`). `cin3d-tesla-plasma` `37/15` = `15` scene + `14` post + `8` pre-render. CRT scopes = scene + `14` post + `3` beam/phosphor passes.
- [x] Map exact owning files: `cin3d-tesla-plasma`, `cin3d-infinity-mirror`, `cin3d-kinetic-chandelier` → `app/renderer/cinema-scenes-active-legacy.js`; 5 CRT scopes → `app/renderer/cinema-scenes-scopes.js` (+ `crt-beam-engine.js`); `cin3d-vector-highway`, `cin3d-ikeda-acoustic-pyro` + Track D flagships → `app/renderer/cinema-scenes-kinetic.js`.

| Preset | Baseline total / scene |
|---|---|
| `cin3d-supernova-pulsar` | 25 / 11 |
| `scope-tek-2465b` | 31 / 14 |
| `scope-marantz-2130` | 29 / 12 |
| `scope-mcintosh-mpi4` | 32 / 15 |
| `scope-tek-545b` | 32 / 15 |
| `scope-tek-1720` | 34 / 17 |
| `cin3d-sony-turntable` | 28 / 14 |
| `cin3d-cern-lhc` | 26 / 11 |
| `cin3d-ferrofluid-crown` | 25 / 6 |
| `cin3d-tesla-plasma` | 37 / 15 |
| `cin3d-infinity-mirror` | 33 / 10 |
| `cin3d-kinetic-chandelier` | 31 / 15 |
| `cin3d-quantum-bloch` | 26 / 11 |
| `cin3d-kinetic-curl-accelerator` | 19 / 3 |
| `cin3d-cymatic-ferrofluid-plate` | 18 / 4 |
| `cin3d-deepweb-laser-matrix` | 25 / 6 |
| `cin3d-ikeda-acoustic-pyro` | 39 / 4 |
| `cin3d-vector-highway` | 18 / 4 |

**Disjoint File Ownership:**
- **Track A:** `app/renderer/cinema-engine.js`, `app/renderer/fluid-solver.js`, `app/renderer/cinema-scenes-active-legacy.js`, `scripts/cinema3d.test.mjs`, `scripts/regression-fixes.test.mjs`, `scripts/webgl-context-guard.test.mjs`, new `scripts/post-fluid-compression.test.mjs`.
- **Track B:** new `app/renderer/scope-instrument-shell.js`, `app/renderer/cinema-scenes-scopes.js`, `app/renderer/crt-beam-engine.js`, new `scripts/scope-instrument-shell.test.mjs`.
- **Track C:** `app/renderer/cinema-scenes-kinetic.js`, `app/renderer/webgl-engine.js`, `scripts/kinetic-flagships.test.mjs`, `scripts/integrity.test.mjs`.
- **Track D:** `app/build-preview.mjs`, `app/renderer/archive-loader.js`, `app/renderer/app.js`, `app/renderer/index.html`, `app/renderer/styles.css`, `app/renderer/cinema-math.js`, `scripts/phase2-systems.test.mjs`, `scripts/audio-router.test.mjs`, `scripts/verify-visuals.mjs`, new `scripts/ingest-gpu-telemetry.mjs`, new `scripts/gpu-telemetry.test.mjs`, new `docs/HARDWARE_GPU_BENCHMARK.md`, build outputs (`sonora-standalone.html`, archive chunk files).
- **Carbon:** `docs/SONORA_EXECUTION_CONTRACT.md`, `docs/UPGRADE_QUEUE.json`, integration fixes.

## Phase 1 — Four File-Disjoint Parallel Tracks
- [x] **Track A1:** Compress `SonoraCinemaEngine` post chain (3-mip `UnrealBloomPass` + direct `tBloom` sampling in `CINEMA_OPTICAL_FINISH_SHADER`, omitting additive blend-copy back into `readBuffer`: `14 -> 9` post draws; pre-bloom `NaN`/`Inf` + `[0.0, 28.0]` sanitizer intact).
- [x] **Track A2:** `NavierStokesSolver` warm-started pressure (`PRESSURE_WARM_START_DAMPING = 0.94`, folded into first Jacobi pass) with Jacobi `14 -> 8`, single curl pass, and on-demand scalar/normal gating; `cin3d-ikeda-acoustic-pyro` `39 -> 26` total draws.
- [x] **Track A3:** Merge/instance static hardware: `cin3d-tesla-plasma` `37/15 -> 20/8` (plus `aIsTip` contact-sphere `s = 1.0` fix), `cin3d-infinity-mirror` `33/10 -> 17/5`, `cin3d-kinetic-chandelier` `31/15 -> 19/8`.
- [x] **Track B:** `buildBatchedScopeChassis()` shared shell (`app/renderer/scope-instrument-shell.js`) + `fuseGraticuleIntoPhosphor` (`crt-beam-engine.js`) across all 5 CRT scopes → `17/5` to `18/6` draws (plus Marantz 2130 `H-POS` label clearance polish); clean `.dispose()` (`deltaGeometries: 0`, `deltaTextures: 0`).
- [x] **Track C1:** `cin3d-vector-highway` driven by sub-frame `transients64` (low → chevron shockwaves & curb rails, mid → per-Z canyon ridge ripples, high → sunset micro-strobe), `sqr(x)` only, exposure `0.96` / bloom threshold `1.38`, `13/4` draws (`<= 4` scene).
- [x] **Track C2:** Per-band `transients64` in curl-accelerator (`14/3`), cymatic-ferrofluid-plate (`13/4`), deepweb-laser-matrix (`20/6`), ikeda-pyro (`26/3` fused 2-quad `envMesh`); all `15` active WebGL fragment shaders respond to `uFastTransient` / `uPunchGroove` (zero bare `fwidth(`); step-response assertions in `scripts/kinetic-flagships.test.mjs` and `scripts/integrity.test.mjs`.
- [x] **Track D1:** Default `npm run build` emits `sonora-standalone.html` (`2,886,091` bytes / `2.75 MiB`, zero inline archive bytes) + sibling `sonora-archive-chunk.js` (`2,901,548` bytes / `2.77 MiB`, 53 archive-only modules); HTTP lazy fetch with loading indicator + `_mountSeq` race guard; `file://` / missing-chunk fallback hides Archive + redirects with zero console errors; `--full-archive` retained.
- [x] **Track D2:** `?bench=gpu` Hardware GPU Sweep HUD (renderer string, viewport/DPR, `gpu-timer` vs `cpu-ema`, 1-click 64-preset sweep, live progress, p50/p95 summary, JSON download, `&autorun=1`; `server.mjs` root `302` redirect fixed to preserve query string) + `scripts/ingest-gpu-telemetry.mjs` (`--dry-run`, `6.5ms` p95 flags, `timingSource` validation, governor calibration, `docs/HARDWARE_GPU_BENCHMARK.md`) with unit tests.

## Phase 2 — Carbon Integration & Adversarial Verification Gates
- [x] Universal Draw-Call Gate: all `18` active `cinema3d` presets `<= 26` total draws (cap `<= 28`): ikeda `26/3`, tesla `20/8`, infinity `17/5`, chandelier `19/8`, 5 scopes `17/5–18/6`, vector-highway `13/4`, `errors: 0`.
- [x] HTTP Lazy-Archive Gate: `sonora-standalone.html` `2,886,091 <= 2,900,000` bytes; `0` chunk requests at boot over HTTP; `1` chunk fetch on Archive open; archived `webgl2` (`3d-orbital-earth`), `cinema3d` (`cin3d-caldera-infrasound`), and `2d` (`hw-ta-e1000`) presets mount over HTTP with `0` console/network errors; `file://` boot hides Archive & redirects cleanly with `0` errors.
- [x] `transients64` & `?bench=gpu` Gate: vector-highway pixel diff (`meanAbsDiff: 106.321`, `changedPct: 96.56%`, `whiteoutPct: 0%`, `isolatedNanBlack: 0`, draws `13/4`); `?bench=gpu` HUD fast sweep (`64/64` presets, `framesPerPreset: 6`, `max draws: 26/14`) + exported JSON passes `node scripts/ingest-gpu-telemetry.mjs --dry-run`.
- [x] Adversarial 1:1 Pixel & Memory Gate: `3840x1440` / `1600x1200` / `900x1200` + `512x512` crops inspected for 5 scopes + ikeda/tesla/infinity/chandelier/highway; `30x` cross-engine switches (`deltaGeometries: 0`, `deltaTextures: 0`, `contextLossCount: 0`); `npm run build && npm run lint && npm test && node scripts/verify-visuals.mjs` exit `0` (`136/136` tests, `103` lint files).

## Phase 3 — Push & Handoff
- [x] Re-read contract, commit verified changes onto `kinetic-baseline`, `git push origin kinetic-baseline` (`main` + `bun.lock` untouched), output Agent Handoff & Next-Phase Inference Report.

---

# Overnight Phase 4 Marathon (Waves 1–5) — Gzip Standalone, Per-Engine Archive Chunks, Draw Compression, 4 Sound-Art Flagships, Full 68-Preset Audit & Chaos Soak

**Baseline:** `origin/kinetic-baseline` @ `04c006fa9142a4b8214e5ec270fdf0560d5a2ecf` (`136/136` tests, `571` total = `64` active / `507` archived, `main` = `1e6520572c73e4dc2771109f0a86c5f0dd4278d6`).

**Seven Locked Codebase Invariants:**
1. GLSL3 signed squaring: `sqr(x)` strictly (never `safePow(x, 2.0)` on signed values) in `cinema-scenes-kinetic.js` / `cinema-scenes-soundart*.js`; `edge0 < edge1` in every `smoothstep()`.
2. WebGL1 derivative guard: zero bare `\bfwidth\s*\(` in `webgl-engine.js`, `webgl-shaders-archive.js`, `optical-matrix-shaders.js`, `topo-shaders.js`.
3. Exact catalog assembly: `[...PRESETS, ...WORLD_3D_PRESETS]`; regenerate `docs/UPGRADE_QUEUE.json` via `buildTierAuditReport(...)` + `npm run build` after preset/tier changes.
4. Intact archived exports imported by `scripts/cinema3d.test.mjs`, `scripts/metro-monorail.test.mjs`, `scripts/orbital-observatory.test.mjs`.
5. Synthetic `SonoraWebGLEngine.render()` frames populate `freqMain`, `specSmooth`, `timeL`, `timeR`, `rmsLin`, `bass`, `mid`, `high`.
6. VM Lock & Branch Hygiene: no `bun install --frozen-lockfile`, no `bun.lock` edits, never touch `main` (`npm install --no-package-lock` only).
7. 2D Deck Plate-Cache & Bulk-Blit Rule: static faceplates via `deckPlateCache.getOrRender(...)`; dynamic matrices/waterfalls/VFDs via `ImageData` or offscreen sprite blits (no per-cell `fillStyle` / `shadowBlur` loops).

## Phase 0 — Baseline Sync & Contract
- [x] Sync `kinetic-baseline` @ `04c006fa9142a4b8214e5ec270fdf0560d5a2ecf` (`main` untouched @ `1e6520572c73e4dc2771109f0a86c5f0dd4278d6`).
- [x] Bootstrap `node_modules/` via `npm install --no-package-lock` and confirm `npm run build && npm run lint && npm test && node scripts/verify-visuals.mjs` exit `0` (`136/136`).
- [x] Add Overnight Phase 4 Marathon (Waves 1–5) checklist to `docs/SONORA_EXECUTION_CONTRACT.md`.

## Wave 1 — Standalone Gzip-Stream (`<= 1.45 MB`), 3 Per-Engine HTTP Archive Chunks & Zero Module Warnings
- [x] **Track 1A (`app/build-preview.mjs`):** Lexer-safe GLSL template-literal minifier (preserving `/*__SONORA_USER_GLSL__*/`, `#version 300 es`, and preprocessor newlines) + `zlib.gzipSync(..., { level: 9 })` Base64 self-extracting `DecompressionStream('gzip')` bootstrap exposing `window.__SONORA_BOOT_READY__` (**`1,146,054` bytes / `1.09 MiB`**, 60.3% smaller than `2,886,091`).
- [x] **Track 1B (`app/build-preview.mjs`, `app/renderer/archive-loader.js`, `app/renderer/preset-thumbnails.js`, `server.mjs`):** Split single `sonora-archive-chunk.js` into 3 independent HTTP chunks (`sonora-archive-webgl.js` `521,437 B`, `sonora-archive-cinema.js` `618,359 B`, `sonora-archive-canvas.js` `1,402,735 B`), `0` chunk bytes transferred when browsing/searching Archive (procedural archive thumbnails), single-engine lazy fetch on select with `_mountSeq` race guard, `file://` graceful hide/redirect.
- [x] **Track 1C (`app/package.json`, `app/main.js`, `app/renderer/app.js`, `scripts/verify-visuals.mjs`):** Add `"type": "module"` to `app/package.json`, update `app/main.js` to ESM with zero Node warnings, wire per-engine loader into `app.js`, update `verify-visuals.mjs` to gunzip & validate `#sonora-gz-payload` + 3 sibling chunks, `git rm -f sonora-archive-chunk.js`.
- [x] **Wave 1 Gate & Checkpoint:** Build/lint/test/verify-visuals exit `0` (`136/136`, `103` lint files), zero `MODULE_TYPELESS_PACKAGE_JSON` warnings, HTTP per-engine lazy-chunk Playwright gate (`browseReqs: []`, single-chunk fetches, `0` console/page/HTTP errors) + `file://` standalone boot gate passed, local commit on `kinetic-baseline`.

## Wave 2 — Legacy Draw-Call Compression (`<= 18`), Zero-GC Hot-Loop Audit & Auto GPU Self-Calibration
- [x] **Track 2A:** Compressed `cin3d-sony-turntable` **`23/14 -> 15/6`** scene draws (UV-locked `1024px` label, `2048x1552` silkscreen atlas, tonearm drag `0.28 -> 0.72 rad`, clickable `startStop`/`speed33`/`speed45`/`cue`, strobe, `512x96` VFD meter), `cin3d-cern-lhc` **`21/11 -> 16/7`**, and `cin3d-quantum-bloch` **`21/11 -> 17/7`**.
- [x] **Track 2B:** Implemented `GpuAutoCalibrator` + `ultra-120hz` tier (`p95 < 4.2ms` @ `>= 3840px`, clamp `< 6.5ms`) persisted to `localStorage` (`sonora.gpuCalibration.v1`) + 1-click **"Export Calibrated Profile"** button (`#btnGpuExportCalibrated`) in `?bench=gpu` compatible with `scripts/ingest-gpu-telemetry.mjs`.
- [x] **Track 2C:** Zero-allocation `requestAnimationFrame` hot-path sweep across `cinema-engine.js`, `webgl-engine.js`, `audio-ballistics.js`, `eq-engine.js`, `app.js` + 120-frame warm zero-allocation unit test (`0` `Float32Array`/`Uint8Array` allocs).
- [x] **Wave 2 Gate & Checkpoint:** `143/143` tests passing, zero warnings, live SwiftShader draws verified, Turntable drag/buttons/label-lock & `512x512` crops inspected, `30x` switch leak check (`Δgeo = 0, Δtex = 0, contextLoss = 0`), local commit on `kinetic-baseline`.

## Wave 3 — Four New Pure-GPU Sound-Art Kinetic Flagships (`64 -> 68` Active Presets)
- [x] **`cin3d-wellenwanne-caustics`:** LFO Specular Wave Basin & Analytical Chromatic Jacobian Refractive Caustics (**`13/4` draws**, `whiteoutPct: 0.0%`, `isolatedNanBlack: 0`, `changedPct: 15.91%`, Round 1 obsidian darkroom polish).
- [x] **`cin3d-xy-vector-oscilloscope`:** Stereo XY Lissajous Electron-Beam Synthesizer (**`13/4` draws**, `4,096` Hermite capsule-SDF micro-segments, inverse velocity dwell, `whiteoutPct: 0.0%`, `isolatedNanBlack: 0`, `changedPct: 51.94%`).
- [x] **`cin3d-protrude-flow-ferro`:** Dual-Pole Breathing Obsidian-Chrome Ferrofluid Sculptures (**`14/5` draws**, `±2.95` separation, brushed bronze coils, `whiteoutPct: 0.0%`, `isolatedNanBlack: 0`, `changedPct: 36.46%`).
- [x] **`cin3d-synchromy-light-organ`:** 64-Band Optical Sound-on-Film Light Organ (**`14/4` draws** w/ `planar-reflection.js`, pre-fold Euclidean Nyquist AA, zero 5K moiré, `whiteoutPct: 0.0%`, `isolatedNanBlack: 0`, `changedPct: 36.34%`).
- [x] Wired into `cinema-scenes-soundart.js`, `cinema-scenes-kinetic.js`, `presets.js`, `catalog-tiers.js`, `cinema-scenes.js`, `preset-thumbnails.js`, `docs/UPGRADE_QUEUE.json`, `scripts/kinetic-flagships.test.mjs`, and catalog tests (`575` total = `68` active / `507` archived, `22` active `cinema3d`).
- [x] **Wave 3 Gate & Checkpoint:** `3840x1440` / `1600x1200` / `900x1200` + `512x512` crops personally inspected after Round 1 obsidian polish, `sonora-standalone.html` = `1,198,541` B (`1.14 MiB`), zero console/page/GL errors, local commit on `kinetic-baseline`.

## Wave 4 — Exhaustive 68-Preset Individualized Audit & Studio UX Polish
- [x] **Track 4A:** Audited & polished all `15/15` active `webgl2` shaders (`_lastSoftMode` redraw bug fixed on `resize`/`setColorTint`/`setStageLighting`/`setTheme`/`setQuality`/`mount` + `{ force }`; `3d-custom-glsl` `wo: 3.226% -> 0.000%`; `15/15` `wo = 0.000%`, `d = 18.76–73.19`, `opt-polar` `vP5: 63.3 -> 1.8`, `opt-moire` `34.3 -> 0.1`, `opt-glacial` `43.6 -> 1.8`, `0` bare `fwidth(`).
- [x] **Track 4B:** Optimized all `31/31` active 2D hardware decks (`1920x1080@2x`): **`31/31 <= 0.0650ms`** (**median `0.0350ms`**, max `0.0650ms`, `0` decks `> 0.15ms`!), contiguous `beginPath/rect/fill` + gap cutouts, LUTs, `Uint32Array.copyWithin` waterfall, cached glow sprites, zero `900x1200` clipping.
- [x] **Track 4C:** Tactile studio keyboard shortcuts (`[`, `]`, `ArrowLeft`/`ArrowRight`, `E` cycle, `C` Color Tray, `V` Gallery, `F` Fullscreen, `Shift+G` live zero-GC `4 Hz` telemetry micro-pill) with input-focus guards + hardened `sonora.studioState.v2` `localStorage` persistence (corrupt-JSON recovery verified).
- [x] **Wave 4 Gate & Checkpoint:** `150/150` tests passing, `0` warnings, `sonora-standalone.html` = `1,211,146` B (`1.16 MiB`), `31/31` decks `<= 0.0650ms`, keyboard/corrupt-storage/topbar `390px–5120px` zero-overlap Playwright tests passed, local commit on `kinetic-baseline`.

## Wave 5 — Chaos Fuzzing, 120-Switch Memory Soak, Contact Sheets & Final Push
- [x] Create `scripts/overnight-stress.test.mjs` pathological audio fuzzer (`5/5` pass: `0` NaNs across `TransientQuantumDetector`, `AudioBallisticsDriver`, Unified EQ, all `22` active `cinema3d` builders, `SonoraWebGLEngine`, and all `31` active 2D hardware decks; fixed real `NaN` bugs in `meq-midside` and `webgl-engine.js` uniform uploads) + 7-invariant programmatic audit + standalone/chunk bundle gate.
- [x] Run `120`-switch cross-engine/resize/EQ/tint Playwright soak (`68` active + `6` lazy HTTP archive presets across `390x844`/`1600x1200`/`3840x1440`; `geo 5->5 Δgeo = 0, tex 34->34 Δtex = 0, contextLoss = 0, consoleErrors = 0, pageErrors = 0, glWarnings = 0`; `22/22 <= 26` draws, **`21/22 <= 20` draws**, max `26/3`; standalone `1,211,242` B `<= 1,600,000` B; all 3 HTTP archive chunks verified `200` with `0` boot fetches).
- [x] Generate & personally inspect all 4 overview contact sheets (`68/68` active presets) + 7 representative `512x512` 1:1 crops (caught & fixed `hw-ta-e9000` `"SONORA STUDIO · UNDEFINED"` VFD label bug in `sony-decks.js` and visually re-verified clean `"SONORA STUDIO"`).
- [x] Clean final `npm run build && npm run lint && npm test && node scripts/verify-visuals.mjs`, confirm `main` + `bun.lock` untouched and clean `git status`, commit Wave 5, `git push origin kinetic-baseline`, and deliver full Handoff Report.

---

# Phase 5 Execution Contract — Windows VB-Cable Bridge, Inline Real-Time Sony Soundfield DSP, Dead-Code Purge, `16:9` CRT Framing & Wave 3 Luminance

**Baseline:** `origin/kinetic-baseline` @ `51136257566e743c10a64ad520fec99a3f9c3ce4` (`575` total = `68` active / `507` archived, `155/155` tests, `sonora-standalone.html` = `1,211,242` B).

## Phase 0 — Full-Repository Forensic Discovery
- [x] Sync `kinetic-baseline` @ `51136257566e743c10a64ad520fec99a3f9c3ce4`, bootstrap `node_modules/` via `npm install --no-package-lock`, confirm baseline `npm run build && npm run lint && npm test && node scripts/verify-visuals.mjs` exit `0` (`155/155`, zero warnings).
- [x] Complete 4 parallel read-only forensic scanners (`0A` Windows/Desktop/Assets, `0B` WebAudio/Soundfield/Deck DSP, `0C` Import Graph & DOM/JS/CSS Cross-Reference, `0D` Shortcuts/Storage/3-Engine Parity/Visuals).
- [x] Measure baseline headless Chromium `cin3d-cern-lhc` burst `whiteoutPct`, `cin3d-wellenwanne-caustics` & `cin3d-protrude-flow-ferro` `Mean Luma` / `meanAbsDiff`, and publish `docs/FORENSIC_FEATURE_AND_DEAD_CODE_AUDIT.md`.

## Phase 1 — Four Strictly File-Disjoint Parallel Tracks
- [x] **Track A:** Harden `.bat`/`.ps1` installers (`CRLF`, `.gitattributes`, zero unescaped metacharacters, `goto` labels, French EV `CN=BUREL VINCENT` / `SERIALNUMBER=423 734 177` Authenticode verification, safe TLS 1.2/1.3, quiet `winget` fallback), fix `win-audio-router.ps1` x64 `PropVariant` & `-Action recover`, add Electron crash/quit/stale-lock speaker auto-restore & `three`/`asarUnpack`/`extraResources` packaging, and purge `~77.6 MB` dead assets (`public/`, `src/`, `metadata.json`, fake `SonoraVirtualAudio.inf`, `/concepts` route, stale `sonora-archive-chunk.js`).
- [x] **Track B:** Build `app/renderer/inline-dsp-engine.js` (zero-asset `48 kHz` true-stereo procedural Sony Soundfield `Hall`/`Church`/`Jazz Club`/`Stadium`/`Live`/`Studio`/`Direct`, dual-convolver click-free crossfader, `-0.3 dBFS` soft-knee brickwall safety limiter, click-free `A/B Dry`, offline radix-2 FFT overlap-add path, hard `CABLE Input`/`CABLE Output` feedback interlock), integrate into `audio-engine.js`/`app.js`/`presets.js`, centralize `SONORA_STORAGE_KEYS` & `KEYBOARD_SHORTCUT_REGISTRY` + `?` top-bar modal, rename `"Telemetry"` UI copy, add honest 3-engine control badges, and purge ghost DOM/dead JS/dead CSS/unused exports.
- [x] **Track C:** Wire interactive on-deck clickable Soundfield/DBFB/EQ/Bypass buttons on `hw-ta-e2000`, `hw-ta-e9000`, `hw-str-av850`, `hifi8-sony-es`, `car-sony-xe744`, `car-sony-mobile-es`, and `car-pioneer-p99rs` (`<= 0.08ms` warm `DeckPlateCache` renders preserved), add `webglEngine.setBallisticsMode()`, pull back `16:9`/`21:9` framing on all 5 CRT oscilloscopes, trim `cin3d-cern-lhc` burst `whiteoutPct <= 0.12%`, and lift `cin3d-wellenwanne-caustics` & `cin3d-protrude-flow-ferro` (`Mean Luma 18–30`, `meanAbsDiff >= 15.0`, `0%` whiteout) + bump thumbnail cache `:v25`.
- [x] **Track D:** Add `scripts/windows-installer.test.mjs`, `scripts/inline-dsp-audio.test.mjs`, `scripts/feature-registry.test.mjs`, and comprehensive `docs/SONORA_ARCHITECTURE_AND_FEATURES.md`.

## Phase 2 — Carbon Integration & Adversarial Verification Gate
- [x] Run `npm run build && npm run lint && npm test && node scripts/verify-visuals.mjs` (exit `0`, zero module warnings, all 3 new suites passing; Phase 5 checkpoint `54455c7` reached `172/172` tests, superseded by Unleashed uncompressed build below with zero bundle byte-size caps).
- [x] Run Playwright interactive gate: clicked on-deck **`HALL`** and **`OPERA`** on `hw-ta-e2000` (24 hit regions, `InlineDspEngine` `'hall'` -> `'opera'`), toggled `A/B Dry` (`[False, True, False]`), verified `?` -> `#help` (`gridChildren: 4`), `Shift+C`, `Shift+E`, `Shift+G`, and top-bar zero-overlap & zero-overflow across `390x844`, `768x1024`, `1280x720`, `1920x1080`, and `3840x1440`.
- [x] Verify Phase 5/Unleashed framing & luminance gates: `cin3d-wellenwanne-caustics` verified at `meanLuma: 29.85`, `quiet->burst meanAbsDiff: 18.39 >= 15.0`, `whiteoutPct: 0.0%`; `30x` switch leak check held `deltaGeo: 0`, `deltaTex: 0`, `contextLossCount: 0`. (Note: the 5 CRT oscilloscopes, `cin3d-cern-lhc`, and `cin3d-protrude-flow-ferro` were subsequently hard-deleted under the Unleashed 28-rule + All-Nixie purge below while preserving `TEKTRONIX RSA5126B` / `spec-rtsa-dpx`.)

## Phase 3 — Push & Merge-Readiness Report
- [x] Confirm all `[x]` checkboxes, clean `git status` (`main` & `bun.lock` untouched), committed Phase 5 locally at `54455c7`, and pushed together with the Unleashed 5K Reference Rebuild on `kinetic-baseline`.

---

# Unleashed 5K Reference Rebuild & 28-Rule + All-Nixie Hard Purge

**Mandate:** Zero artificial file-size/byte caps, zero Base64 gzip-stream wrappers, zero deferred CSS injection, zero GLSL stripping, `reference-unleashed` default on physical GPUs (`ci-software` auto-selected strictly on software rasterizers or `?profile=ci-software`), Stationary Studio Camera Lock, 28-rule + All-Nixie hard purge (`TEKTRONIX RSA5126B` / `spec-rtsa-dpx` protected), maximum-density 3D/WebGL2/2D rebuilds, `512x256` DPX `RSA5126B`, and 32-bit `Float64` `AudioWorklet` mastering DSP.

## Phase 1 — Four File-Disjoint Parallel Tracks
- [x] **Track A (`app/build-preview.mjs`, `cinema-engine.js`, `cinema-math.js`, `fluid-solver.js`, `planar-reflection.js`):** Removed Base64 gzip wrapping, deferred CSS injection, and byte-size gates; emitted clean uncompressed native inline HTML/CSS/JS `sonora-standalone.html` (`3,785,469` B / `3.61 MB`, 59 modules) + 3 lazy HTTP archive chunks (`sonora-archive-webgl.js` `630,094` B, `sonora-archive-cinema.js` `976,796` B, `sonora-archive-canvas.js` `1,876,520` B). Upgraded hardware profile to `reference-unleashed` (`dpr <= 2.5`, `4x MSAA` HalfFloat HDR, `5`-mip `UnrealBloomPass` with `64.0` HDR ceiling + C1 ACES highlight rolloff + filmic dithering, `FrameTimeGovernor` locked `mode: 'unleashed'`), `512x1024` velocity / `2048` dye / `24`-Jacobi CFD with `setVorticityConfinement(scale)`, and `2560x1440–3840x1440` planar reflections.
- [x] **Track B (49-preset purge, `cinema-scenes-*`, `cinema-sony-turntable.js`, `webgl-engine.js`, `*-shaders.js`):** Hard-deleted 49 banned/Nixie presets (`575 -> 526` total = `11 cinema3d` + `9 webgl2` + `14 hardware` + `492 archive`; deleted `cinema-scenes-scopes.js`, `scope-instrument-shell.js`, `photoreal-hifi-suite.js`, `hw-nixie-in13`, `bench-quad-tubes`, `3d-custom-glsl`; protected `spec-rtsa-dpx`). Enforced Stationary Studio Camera Lock across all `11` `cinema3d` & `9` `webgl2` scenes (`posD=0.0000000`, `quatD=0.0000000`). Upgraded `cin3d-kinetic-curl-accelerator` (`1024x512` = `524,288` HalfFloat particles), `cin3d-xy-vector-oscilloscope` (`16,384` Hermite segments + dual-FBO P31/P45 persistence), `cin3d-wellenwanne-caustics` (`384x384` capillary-gravity wave mesh + 3-wavelength RGB Jacobian caustics), `cin3d-cymatic-ferrofluid-plate` & `cin3d-ferrofluid-crown` (`384x384` chrome meshes + `96,000` micro-droplets), `cin3d-vector-highway` (`320x160` displaced ridges), `cin3d-supernova-pulsar` (`160,000` particles), `cin3d-sony-turntable` (`4096x4096` vinyl PBR + `1024x256` VFD), and `4x RGSS` across all `9` surviving `webgl2` shaders.
- [x] **Track C (`deck-plate-cache.js`, `sony-decks.js`, `car-audio-decks.js`, `mastering-eq-suite.js`, `lab-spectrometer-suite.js`):** Unleashed `DeckPlateCache` (`maxEntries = 48`, full physical DPR + `getGlowSprite` atlas). Added Sony VFD hexagonal anode micro-mesh, glowing tungsten cathode filament strands, and clickable `OPERA`/Soundfield buttons. Rebuilt **`TEKTRONIX RSA5126B` (`spec-rtsa-dpx`)** with `512x256` DPX persistence histogram + `512x180` scrolling spectrogram waterfall (`ImageData` offscreen blits); upgraded `spec-vna-smith` (`512x512`) and `spec-eye-diagram` (`512x256`).
- [x] **Track D (`mastering-dsp-worklet.js`, `inline-dsp-engine.js`, `app.js`, `index.html`, `styles.css`, registries, tests, docs):** Built zero-allocation `Float64` `MasteringDspKernel` `AudioWorklet` (10-band ISO graphic + 4-band parametric EQ, DBFB, M/S width, `1.5ms` `-0.2 dBFS` true-peak lookahead limiter, delay-matched `A/B Dry`) and 7-mode 4-channel true-stereo (`LL/LR/RL/RR`) image-source + velvet-noise + `0.35/0.52 Hz` quadrature LFO chorus IRs (`direct`, `hall`, `opera`, `church`, `jazz`, `stadium`, `studio`). Added Render Profile / Adaptive Governor UI, fixed `app.js` boot profile precedence (`?profile=ci-software` & SwiftShader auto-detect preserved), removed bundle byte-size limits, and enforced 28-rule + Nixie purge CI guards.

## Phase 2 — Optical Calibration, Adversarial 1:1 Inspection & Verification Gates
- [x] Fixed `UnrealBloomPass.setSize()` double-halving in `cinema-engine.js` and replaced `bloomPass.resolution.set(...)` with `bloomPass.setSize(...)` in `app.js` `renderDeterministicFrame()` (`bloomMip0` verified at exact half viewport: `960x360` at `1920x720`, `640x240` at `1280x480`).
- [x] Recalibrated HDR/bloom on `cin3d-vector-highway` (`meanLuma: 175.52 -> 68.71`, `whiteoutPct: 0.0%`, `calls: 17/4`), `cin3d-wellenwanne-caustics` (`meanLuma: 37.53 -> 29.85`, `quiet->burst meanAbsDiff: 18.39 >= 15.0`, `whiteoutPct: 0.0%`, `calls: 17/4`), and `cin3d-kinetic-curl-accelerator` (band-dominant spectrum, tighter toroidal confinement & cylindrical hollow aperture; `meanLuma: 18.13`, `whiteoutPct: 0.0%`, `calls: 18/3`, vivid cobalt/cyan/violet-magenta nebula around crisp cyan halo).
- [x] Final build & CI gate: `npm run build && npm run lint && npm test && node scripts/verify-visuals.mjs` exited `0` with `0` warnings (`107` lint files, **`169/169` tests passing**, `526` presets: `11 cinema3d` [`9.86/10`] + `9 webgl2` [`9.16/10`] + `14 hardware` [`9.08/10`] + `492 archive` [`6.37/10`]).
- [x] Playwright & 1:1 visual gates: `file://` standalone boot (`0` errors, `hasStyleTag: true`, `hasGzPayload: false`), deleted-preset redirects (`hw-nixie-in13 -> hw-ta-e2000`, `scope-tek-2465b -> cin3d-xy-vector-oscilloscope`, `3d-custom-glsl -> holo-voxel-ribbon`), lazy HTTP chunks (`sonora-archive-{webgl,cinema,canvas}.js`), `hw-ta-e2000` interactive `HALL`/`OPERA`/`A/B Dry`, `?` -> `#help` (`gridChildren: 4`), top-bar zero-overlap `390x844..3840x1440`, `11/11` Stationary Studio Camera Lock (`0.0000000`), `30x` soak (`deltaGeo: 0`, `deltaTex: 0`, `contextLossCount: 0`), and visual inspection of `hw-ta-e2000`, `car-sony-xe744`, `spec-rtsa-dpx`, `cin3d-cymatic-ferrofluid-plate`, `cin3d-sony-turntable`, `cin3d-xy-vector-oscilloscope`, `cin3d-ikeda-acoustic-pyro`, `cin3d-vector-highway`, `cin3d-wellenwanne-caustics`, and `cin3d-kinetic-curl-accelerator`.

## Phase 3 — Commit, Push & Handoff Report
- [x] Clean `git status` (`main` & `bun.lock` untouched), committed on `kinetic-baseline`, pushed to `origin/kinetic-baseline`, and delivered Unleashed Reference Rebuild Handoff Report.

---

# Phase 6 Execution Contract — Native Windows 11 Desktop Suite & Installer

**Mandate:** Replace legacy browser-oriented `.bat` launchers with a native Windows 11 Electron x64 desktop suite (`Sonora-Setup-8.4.0-x64.exe` NSIS installer + `Sonora-Portable-8.4.0-x64.exe`), frameless `titleBarOverlay` Snap Layouts, System Tray background Speaker-DSP mode, crash-safe `%APPDATA%\Sonora\audio-endpoint-sentinel.json` recovery with `--restore-audio` uninstall safety, 7-resolution `build/icon.ico`, and automated `windows-latest` CI/release packaging.

## Track A — Electron Desktop Runtime & Endpoint Sentinel (`app/desktop/*`)
- [x] Create `app/desktop/windows-audio-endpoints.cjs` (atomic `audio-endpoint-sentinel.json` + legacy `dsp-bridge-state.json` recovery, `SAFE_ENDPOINT_ID_RE` injection guard, `validateWindowBounds`, mocked-testable `createWindowsAudioEndpointManager`).
- [x] Create `app/desktop/preload.cjs` exposing one frozen API on both `window.sonoraDesktop` and `window.desktop`.
- [x] Create `app/desktop/main.cjs` (early `--restore-audio` exit, 7 GPU/pro-audio Chromium switches, `com.sonora.audiostudio` AppUserModelId, single-instance lock, frameless `titleBarOverlay`, zero-prompt permissions, System Tray `Soundfield Mode` radio submenu + `A/B Dry` bypass + `sonora:visibility-state` pause/resume, exit/signal speaker auto-restore) and delete `app/main.js` and `app/preload.js`.

## Track B — Renderer Desktop Integration & Frameless Chrome (`app/renderer/*`)
- [x] Update `app/renderer/app.js` (`desktopBridge` / `isDesktopApp` detection, `is-desktop-app` class, `titleBarOverlay` theme sync, bidirectional `pushDesktopDspState()` / `onTrayDspCommand`, `handleDesktopVisibilityState()` pausing rAF while keeping WebAudio DSP live, `window.sonora.getDesktopState` / `setDesktopVisibilityForTest`).
- [x] Update `app/renderer/index.html` (`#desktopDragStrip`) and `app/renderer/styles.css` (`-webkit-app-region: drag/no-drag`, `>= 142px` right-side caption button clearance across `900px`–`5120px`, Minimal mode drag strip, HUD offset).

## Track C — Assets, Packaging Config & Pure-CRLF `.cmd` Launchers
- [x] Create `scripts/generate-desktop-assets.mjs` (pure Node.js `4×4` supersampled rasterizer) and generate 7-resolution `build/icon.ico` (`256px` RGBA PNG + `16..128px` 32-bit BGRA DIBs).
- [x] Create `build/installer.nsh` (`!macro customUnInstall` calling `"$INSTDIR\Sonora.exe" --restore-audio`) and `electron-builder.yml` (`nsis` `Sonora-Setup-${version}-x64.${ext}`, `portable` `Sonora-Portable-${version}-x64.${ext}`, `asarUnpack: ["app/audio-router/**/*"]`).
- [x] Update root `package.json`, `app/package.json`, and `.gitignore` (`dist/`, `*.exe`, `*.blockmap`, `*.nsis.7z`).
- [x] Delete legacy `Install-Or-Upgrade-Sonora.bat` / `Install-Sonora-Audio-Driver.bat` and create pure-CRLF, `disabledelayedexpansion`, browser-free `Build-Sonora-Installer.cmd` & `Install-Audio-Driver.cmd`.

## Track D — CI Workflow, Tests & Documentation
- [x] Create `.github/workflows/windows-desktop.yml` (`windows-latest`, build/assets/lint/test/verify-visuals, `electron-builder --win nsis portable --x64 --publish never`, PowerShell non-empty `.exe` check, `actions/upload-artifact@v4`, tag-triggered `softprops/action-gh-release@v2`).
- [x] Create `scripts/desktop-packaging.test.mjs` and update `scripts/syntax-check.mjs`, `scripts/windows-installer.test.mjs`, and `scripts/audio-router.test.mjs`.
- [x] Update `docs/SONORA_ARCHITECTURE_AND_FEATURES.md` (preserving 1:1 `KEYBOARD_SHORTCUT_REGISTRY` and `SONORA_STORAGE_KEYS` tables) and append this Phase 6 checklist to `docs/SONORA_EXECUTION_CONTRACT.md`.

## Coordinator Integration, Verification & Push Gate
- [x] Installed `electron` & `electron-builder` via `npm install --no-package-lock` (`bun.lock` untouched, zero root `package-lock.json`); removed deprecated `build` block from `app/package.json` and added `directories.app: .` to `electron-builder.yml` so `app/desktop/*`, `app/renderer/*`, `app/audio-router/*`, `build/icon.ico`, and root `node_modules/{audiomotion-analyzer,three}` pack cleanly.
- [x] Verified `npx electron-builder --win dir --x64 --publish never -c.win.signAndEditExecutable=false` (Linux VM has no `wine`/`makensis`): confirmed `dist/win-unpacked/Sonora.exe`, `app.asar` (`17M` w/ `desktop`, `renderer`, `audio-router`, `icon.ico`, `three`, `audiomotion-analyzer`), `app.asar.unpacked/app/audio-router/*.ps1`, `resources/sonora-standalone.html`, 3 `sonora-archive-*.js` chunks, and `Install-Audio-Driver.cmd`; cleaned `dist/` and `app/dist/`.
- [x] Verified headless Chromium desktop UI & DSP (`0` console/page errors): `is-desktop-app` class, `topbar` `drag` / buttons `no-drag`, Windows 11 caption clearance `150px` (`900x700`) and `162px` (`1280x720..5120x1440`) with `0` overlaps & `0` overflow, bidirectional Tray <-> `hw-ta-e2000` sync (`opera`, `A/B Dry`, canvas click `HALL`), and `sonora:visibility-state` visual pause (`rafCallsWhileHidden: 0`, `audioContextState: 'running'`, resumed cleanly).
- [x] Ran `npm run build && npm run lint && npm test && node scripts/verify-visuals.mjs` (exit `0`, `0` warnings, `109` lint files, **`174/174` tests passing**), committed onto `kinetic-baseline`, and pushed to `origin/kinetic-baseline`.

---

# Phase 7 Execution Contract — Pro-Audio DSP, Sound-Art v2 Flagships, Heritage ES Decks, R128 Lab Suite & Windows 11 Integration

**Mandate:** Elevate Sonora to `533` total presets (`41` active: `14 cinema3d` + `9 webgl2` + `18 hardware`, `492 archive`), adding real-time True-Stereo `.wav` IR loading, AutoEQ calibration bank, BS.1770-4 / EBU R128 metering, `AudioWorklet` BPM/key/chroma detection, 3 new Sound-Art v2 Cinema 3D flagships, 2 Heritage Sony ES DSP decks, 2 mastering lab instruments, Windows 11 SMTC album-art tint matching, 30-target Web MIDI Learn, secondary-monitor Pop-Out Control Deck (`Shift+P`), clean 1-frame chrome-hidden PNG capture (`S`), and 60 fps WebM loop capture (`Shift+V`).

## Track A — Pro-Audio DSP & Worklet Telemetry
- [x] `app/renderer/ir-loader.js`: RIFF/WAVE PCM (`8u/16s/24s/32s`), IEEE Float (`32f/64f`), `WAVE_FORMAT_EXTENSIBLE` (`0xFFFE`), 1/2/4-ch True-Stereo mapping, Hermite cubic resampler, Schroeder `T20*3` RT60, DC removal, onset safety ramp (preserving Dirac transients), 12 ms tail fade, peak/RMS normalization.
- [x] `app/renderer/autoeq-parser.js`: EqualizerAPO/AutoEQ parametric (`Q` & `BW Oct`) & `GraphicEQ:` parser, RBJ cascade magnitude evaluator, and 4 built-in profiles (`harman-hd650`, `harman-dt1990`, `harman-lcdx`, `studio-flat-diffuse`).
- [x] `app/renderer/r128-meter.js`: Zero-alloc BS.1770-4 K-weighting (`< 1e-6`), 100 ms sub-blocks, `lufsM`/`lufsS`/`lufsI`/`lra`, 4× polyphase Kaiser-sinc True Peak ISP, stereo phase correlation, crest factor, `radarRing(120)`.
- [x] `app/renderer/beat-key-worklet.js`: Zero-GC `BeatKeyDetectorKernel` (`BEAT_KEY_PACKET_LEN === 20`), 60..185 BPM autocorrelation tracker, phase-locked `beatPhase` & `downbeatPulse`, 36-semitone Goertzel chroma -> Krumhansl-Kessler key lock, `BeatKeyWorkletLatch`.
- [x] Wired into `mastering-dsp-worklet.js` (independent 10-band Float64 AutoEQ bank), `inline-dsp-engine.js` (4-ch `'custom'` IR crossfade), `audio-engine.js`, and `audio-ballistics.js`.

## Track B — Sound-Art v2 Cinema 3D Flagships
- [x] `app/renderer/cinema-scenes-soundart-v2.js` (re-exported via `cinema-scenes-soundart.js`, registered in `cinema-scenes.js` bringing `CINEMA_SCENE_MODES` to **14**):
  - `cin3d-chladni-resonant-monolith` (`chladni-resonant-monolith`, **4 draws**, 20/12 beveled smoked-glass plates, 48K/10K particles)
  - `cin3d-kymatics-acoustic-levitator` (`kymatics-acoustic-levitator`, **5 draws**, 64-horn dual opposed transducers, 128/64 oblate liquid-chrome droplets, 32K/8K mist)
  - `cin3d-chromesthesia-glass-harp` (`chromesthesia-glass-harp`, **5 draws**, 12 C–B crown-glass prism blades, 36 Cauchy RGB caustic ribbons, 24K/6K motes)
- [x] Stationary Studio Camera Lock (`posD = 0`, `quatD = 0`), GLSL3 `sqr(x)`, `edge0 < edge1`, `clampHdr`, constant-index `uChroma` sampling, zero per-frame allocations, complete `.dispose()`.

## Track C — Heritage Sony ES DSP Decks & Mastering Lab Suite
- [x] `app/renderer/heritage-dsp-decks.js`: `hw-sony-sdp-ep9es` (`hw-sdp-ep9es` — clickable 11-pad soundfield/DSP matrix, `240×144` ambience vectorscope, 14-band VFD RTA, SMTC dot-matrix title) and `hw-sony-cdp-r10` (`hw-cdp-r10` — spinning sapphire disc bay, 40-seg Dual-Mono VFD bargraphs, BPM/Key readout, 6 clickable transport/DSP pads).
- [x] `app/renderer/lab-r128-suite.js`: `lab-transfer-coherence` (`120` 1/12-oct centers, Δ|H(f)|, ∠H(f), γ² coherence, group delay) and `lab-r128-radar` (`384×384` BS.1770-4 circular loudness radar, `256×256` phosphor Lissajous goniometer, correlation dip-hold, 6 telemetry tiles).
- [x] Integrated into `app/renderer/canvas-engine.js` with `isHeritageDeckMode`, `handleDeckPointerDown/Move/Up`, `getActiveDeckHitRegionsCss`, `setDeckDspState`, `setDeckSmtcMeta`, `setShowControls`, `releaseCaches`.

## Track D1 — Windows 11 SMTC, Pop-Out Control Deck IPC & Web MIDI Controller
- [x] `app/desktop/smtc-bridge.cjs`: safe JSON parsing, 24-bin saturation-weighted RGBA dominant tint extraction, WinRT PowerShell snippet, single-in-flight polling, mock injection.
- [x] `app/desktop/main.cjs` & `app/desktop/preload.cjs`: SMTC IPC (`sonora:get-smtc`, `sonora:set-smtc-mock`, `sonora:smtc-update`), secondary-monitor Pop-Out Control Deck (`?popout=console`, `sonora:open-popout-deck`, `sonora:close-popout-deck`, `sonora:get-popout-state`, `sonora:popout-status`, `sonora:popout-message`).
- [x] `app/renderer/midi-controller.js` (+ `midi-engine.js` barrel): 30 unique CC targets grouped in `MIDI_TARGET_GROUPS`, `learnModeActive`, `armTarget`, `injectMessage`, per-channel 16×128 CC rising-edge debounce.

## Track D2 — Integration, UI, Registries, Tests & Verification Gate
- [x] Updated `storage-keys.js`, `shortcut-registry.js`, `presets.js` (**533** total), `catalog-tiers.js`, `preset-thumbnails.js` (`v27`), `index.html`, `styles.css`, `app.js`, `scripts/syntax-check.mjs`, `docs/UPGRADE_QUEUE.json`, `docs/SONORA_ARCHITECTURE_AND_FEATURES.md`, `app/README.md`.
- [x] Updated count-coupled test suites (`integrity.test.mjs`, `cinema3d.test.mjs`, `feature-registry.test.mjs`, `gallery-taxonomy.test.mjs`, `directory-modes.test.mjs`, `overnight-stress.test.mjs`).
- [x] Created `scripts/phase7-pro-audio.test.mjs` covering WAV IR, AutoEQ, Beat/Key, R128, SMTC, MIDI, all 7 new presets (camera lock, draw counts, GLSL3 safety, hit-regions, 28-rule/All-Nixie purge, `TEKTRONIX RSA5126B` protection).

---

# Phase 8 Execution Contract — Zero-Archive 43-Preset Studio, 4 Signature 5K Environments, Dual-FFT Transfer Lab & Pro-Q Console

**Mandate:** Permanently delete all 70 archive-only files (57 renderer modules + 3 root `sonora-archive-*.js` chunks + 10 archive-only test files) and `cinema-scenes-soundart-v2.js`, remove `kymatics`/`chladni`, deliver an all-active **`43`-preset catalog (`16 cinema3d` + `9 webgl2` + `18 hardware`, `0` archive)** with clean native inline `sonora-standalone.html`, rebuild `ferrofluid-crown` zero-copper and `vector-highway` into grounded twilight `Horizon Highway`, add 4 signature 5K GLSL3 environments, expand AutoEQ to 11 Harman/reference profiles, wire true Dual-FFT `lab-transfer-coherence`, rebuild `topo-wireframe-valley` as a hidden-line occluded DEM, fix 120 Hz particle continuity in `holo-voxel-ribbon`, and integrate interactive `#tcEqCanvas`, 8 Studio Showcase Scenes (`Alt+1–8`) with Bar-Quantized Setlist Director, Key-Harmonic Auto-Tint, and WebGL context-loss recovery.

- [x] **Track A**: Deleted 70 archive files; stripped `app/build-preview.mjs` to native inline `sonora-standalone.html`; expanded `BUILTIN_AUTOEQ_PROFILES` to 11 profiles (`<= 10` bands, negative preamp); wired dedicated matched-2048 `analyserPost`, `floatDbPre`/`floatDbPost`/`timePre`/`timePost`, `synthesizeTransferShowcaseTelemetry`, `InlineDspEngine.evaluateAnalyticalTransferSpectrum`, and Hann-windowed lookahead-aligned Welch coherence γ²(f) + phase ∠H(f) in `lab-r128-suite.js`.
- [x] **Track B**: Deleted `cinema-scenes-soundart-v2.js`; migrated `chromesthesia-glass-harp` to `cinema-scenes-soundart.js`; rebuilt `cin3d-ferrofluid-crown` zero-copper (obsidian + gunmetal titanium, 6 draws); rebuilt `cin3d-vector-highway` into grounded twilight `Horizon Highway` (`4` draws, 0 fragment loops, pre-fold AA); created `cinema-scenes-signature.js` (`hokusai-woodblock-crest`, `wyland-abyssal-caustics`, `kurokawa-unfold-nebula`, `biophony-spectral-tapestry` — all 5 draws, GLSL3, 300f camera lock).
- [x] **Track C**: Rebuilt `topoWireframeValley3d` as hidden-line occluded 3D DEM + LiDAR sweep; fixed `holoVoxelRibbon3d` bokeh to continuous 60–240 Hz advection; threaded `uDownbeatPulse` & `uBeatPhase` across `topo-shaders.js`, `webgl-engine.js`, and `optical-matrix-shaders.js`; hardened WebGL context-loss recovery; created `eq-canvas-interaction.js` and `studio-scenes-bank.js`.
- [x] **Track D**: Removed `sonora-archive-*` from `electron-builder.yml`, `.github/workflows/windows-desktop.yml`, and `app/desktop/main.cjs`; hardened Pop-Out Console display hot-plug re-clamping, refresh-rate sync, and listener teardown; authored `docs/SHOWCASE_TOUR_AND_RELEASE_CHECKLIST.md`.
- [x] **Track E**: Finalized `43`-active / `0`-archive catalog across `presets.js`, `catalog-tiers.js`, `gallery-taxonomy.js`, `directory-modes-data.js`, `directory-modes.js`, `sovereign-ux.js`, `preset-thumbnails.js` (`v28`), `cinema-scenes.js` (`16` modes), `canvas-engine.js`, `car-audio-decks.js`, `server.mjs`, `storage-keys.js`, `shortcut-registry.js`, `index.html`, `styles.css`, `app.js`, and regenerated `docs/UPGRADE_QUEUE.json` (`totalPresets: 43`, `archive: 0`, `top25UpgradeQueue: []`).


