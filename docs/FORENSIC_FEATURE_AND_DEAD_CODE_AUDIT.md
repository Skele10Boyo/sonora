# Sonora Forensic Feature, Audio Routing & Dead-Code Audit (Phase 5)

- **Repository:** `/home/antigravity/Skele10Boyo/sonora`
- **Baseline Branch & Commit:** `kinetic-baseline` @ `51136257566e743c10a64ad520fec99a3f9c3ce4`
- **Catalog Baseline:** `575` total presets = `68` active (`22 cinema3d`, `15 webgl2`, `31 hardware`) + `507` archive
- **Bundle Baseline:** `sonora-standalone.html` = `1,211,242` B (gzipped Base64 `DecompressionStream('gzip')`) + 3 per-engine HTTP archive chunks (`sonora-archive-webgl.js`, `sonora-archive-cinema.js`, `sonora-archive-canvas.js`)

Classification tags:
- `[FIX_WINDOWS_DRIVER_BRIDGE]` — Windows virtual audio driver installer, `.bat`/`.ps1` parsing/CRLF, Authenticode verification, desktop speaker switching & crash/exit auto-restore, packaging.
- `[WIRE_INLINE_DSP]` — Real-time inline WebAudio DSP routing, procedural Sony Soundfield, `-0.3 dBFS` safety limiter, `A/B Dry`, `setSinkId` feedback interlock, and clickable on-deck hardware buttons.
- `[PURGE]` — Orphaned files/assets, redundant stubs, dead JS functions/exports/imports, ghost DOM IDs, unused CSS rules.
- `[CANONICALIZE]` — Centralized registries (`SONORA_STORAGE_KEYS`, `KEYBOARD_SHORTCUT_REGISTRY`), stale labels/counts/chunk references, 3-engine control parity badges, and optical framing/luminance calibration.

---

## 1. Windows Driver Installer, Desktop Shell & Redundant Transport Audit (Scanner 0A)

### 1.1 Line Endings & `.gitattributes`
- `[FIX_WINDOWS_DRIVER_BRIDGE]` All 5 Windows scripts (`Install-Sonora-Audio-Driver.bat`, `Install-Or-Upgrade-Sonora.bat`, `app/audio-router/install-virtual-driver.ps1`, `app/audio-router/win-audio-router.ps1`, `app/audio-router/driver/SonoraVirtualAudio.inf`) are LF-only (`crlf=0`), and `.gitattributes` is missing at repo root. Add `.gitattributes` (`*.bat text eol=crlf`, `*.cmd text eol=crlf`, `*.ps1 text eol=crlf`) and convert active Windows scripts to CRLF (`\r\n`).

### 1.2 Batch Launcher Bugs
- `[FIX_WINDOWS_DRIVER_BRIDGE]` `Install-Sonora-Audio-Driver.bat:7`: Unescaped `&` in `echo Auto-Downloads & Verifies Signed Virtual Audio Loopback` triggers `'Verifies' is not recognized as an internal or external command`.
- `[FIX_WINDOWS_DRIVER_BRIDGE]` `Install-Sonora-Audio-Driver.bat:29-36`: Unescaped `)` in `once.)` (line 32) and `%RC%).` (line 34) prematurely closes `if (...)` / `else (...)` blocks, crashing `cmd.exe` before `pause`. Switch to label-based `goto` flow and escape metacharacters.
- `[FIX_WINDOWS_DRIVER_BRIDGE]` `Install-Sonora-Audio-Driver.bat:2` & `Install-Or-Upgrade-Sonora.bat:2,21,27`: `setlocal enabledelayedexpansion` strips `!` from paths and `Done!`. Unquoted `%TARGET%` inside `if (...)` crashes on paths containing `(` / `)` (e.g. `Downloads\Sonora (1)` or `Program Files (x86)`). Switch to `setlocal disabledelayedexpansion`, use `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe`, detect both `Sonora-win32-x64\resources\app` and `win-unpacked\resources\app`, verify `main.js`, check `xcopy` exit codes, and copy `sonora-standalone.html` + the 3 `sonora-archive-{webgl,cinema,canvas}.js` chunks.

### 1.3 PowerShell VB-Cable Installer & Authenticode Bug
- `[FIX_WINDOWS_DRIVER_BRIDGE]` `app/audio-router/install-virtual-driver.ps1:227-231`: `$subject -notmatch 'VB-Audio|Vincent Burel'` rejected VB-Audio's live French EV certificate (`Status: Valid`, `Subject: CN=BUREL VINCENT Entrepreneur individuel, O=BUREL VINCENT Entrepreneur individuel, L=Prechac, C=FR, SERIALNUMBER=423 734 177, ...`) because surname precedes given name. Extract `Test-VbAudioAuthenticodeSignature` requiring `Status -eq 'Valid'` AND case-insensitive match on `BUREL\s+VINCENT`, `VINCENT\s+BUREL`, `VB-AUDIO`, or `SERIALNUMBER\s*=\s*423\s*734\s*177`.
- `[FIX_WINDOWS_DRIVER_BRIDGE]` `app/audio-router/install-virtual-driver.ps1:23`: Bare `SecurityProtocolType::Tls13` throws on Windows 10 PowerShell 5.1 builds lacking TLS 1.3 enum/support. Default to `Tls12`, opt into `Tls13` inside `try/catch`, and set `$ProgressPreference = 'SilentlyContinue'`.
- `[FIX_WINDOWS_DRIVER_BRIDGE]` `app/audio-router/install-virtual-driver.ps1:65-80,149-184`: Invoking user-scoped `WindowsApps\winget.exe` alias with `Start-Process -Verb RunAs` fails on Windows 10/11 and lacks `--disable-interactivity`. Invoke `winget` directly with `--id VB-Audio.Cable -e --silent --disable-interactivity --accept-package-agreements --accept-source-agreements` and fall back to official HTTPS `download.vb-audio.com` ZIP extraction with path-traversal guard and guaranteed temp cleanup.
- `[FIX_WINDOWS_DRIVER_BRIDGE]` `app/audio-router/install-virtual-driver.ps1:108`: Keep upfront detection of existing `VB-Audio Virtual Cable` (`CABLE Input` / `CABLE Output`) to skip redundant downloads.

### 1.4 `win-audio-router.ps1`, Electron Crash-Safe Speaker Restore & Packaging
- `[FIX_WINDOWS_DRIVER_BRIDGE]` `app/audio-router/win-audio-router.ps1:54-58,103-107`: x64 COM `PropVariant` struct lacks `Size = 24` (8-byte stack overrun!) and leaks `pwszVal` without `PropVariantClear`. Fix with `[StructLayout(LayoutKind.Explicit, Size = 24)]` and `ole32.dll` `PropVariantClear`.
- `[FIX_WINDOWS_DRIVER_BRIDGE]` `app/audio-router/win-audio-router.ps1:110-119`: Add symmetric capture matching (`voicemeeter out`, `voicemeeter aux`, `cable output`, `vb-audio virtual cable`).
- `[FIX_WINDOWS_DRIVER_BRIDGE]` `app/audio-router/win-audio-router.ps1:205-237`: Attempt `SetDefaultPlayback($virtualRender.Id)` inside `try/catch` before persisting `active = $true` to `%APPDATA%\Sonora\dsp-bridge-state.json`, preserve locked `previousDefaultId`/`previousDefaultName`, and add `-Action recover` for startup stale-lock recovery.
- `[FIX_WINDOWS_DRIVER_BRIDGE]` `app/main.js:16-19,55-65,322,377-381,565-568`:
  - Resolve `app.asar.unpacked` for `powershell.exe -File` scripts.
  - Detect and recover stale `%APPDATA%\Sonora\dsp-bridge-state.json` on app startup (`recoverDspBridge` IPC).
  - Run `restoreWinAudioSync()` (`timeout: 12000`) on `before-quit`, `window-all-closed`, `SIGINT`, `SIGTERM`, `uncaughtException`, `render-process-gone`, and before `app.exit(0)` in `set-uncapped-fps`.
  - Return both `thumb`/`thumbnail` and `icon`/`appIcon` from `list-capture-sources` (`main.js:400-401`) and guard `decodeURIComponent` (`main.js:328`).
- `[FIX_WINDOWS_DRIVER_BRIDGE]` `app/package.json`: Add `"three": "^0.188.0"` to `dependencies`, add `"asarUnpack": ["audio-router/**/*"]`, bundle `node_modules/three/{build,examples/jsm}/**/*`, switch `win.icon` to `assets/icon.ico`, and include `extraResources` for `sonora-standalone.html` + `sonora-archive-{webgl,cinema,canvas}.js`.
- `[CANONICALIZE]` Remove stale `sonora-archive-chunk.js` references from `server.mjs:31` (add `/sonora-standalone-full.html`), `scripts/ingest-gpu-telemetry.mjs:229`, `docs/HARDWARE_GPU_BENCHMARK.md`, and `app/README.md`.

### 1.5 Redundant Audio Stubs & Orphaned Binary Assets (`~77.6 MB`)
- `[PURGE]` `app/audio-router/driver/` (`SonoraVirtualAudio.inf` + `driver/README.md`) and Step 2 in `install-virtual-driver.ps1` — incomplete unsigned WaveRT `.inf` stub with no `.sys`/`.cat`. Update `scripts/audio-router.test.mjs`.
- `[PURGE]` `public/` (`7` files, `72.0 MB` unreferenced recordings/images).
- `[PURGE]` `src/` (`10` files, `5.59 MB` unreferenced/obsolete mockup images) and `/concepts` + `/concept-images/` route in `server.mjs:40-179,199-206,211-212`.
- `[PURGE]` `metadata.json` (`273 B`, unreferenced AI Studio metadata).
- `[PURGE]` `app/renderer/audio-engine.js:1577-1579` — unused alias `listMicDevices()`.
- `[CANONICALIZE]` Repurpose `window.desktop.listAudioOutputs()` (`app/preload.js:8`, `app/main.js:417`) so `startDspBridge("")` can match the current Windows physical playback endpoint name in WebAudio before switching default output to `CABLE Input`.

---

## 2. Live WebAudio DSP Graph, Soundfield & Deck Interactivity Audit (Scanner 0B)

### 2.1 Existing Graph & Confirmed Gaps
- `eq-engine.js` is 100% visual-only (`#stageEqOverlay`).
- `SonoraAudioEngine` (`app/renderer/audio-engine.js`) already contains a live inline WebAudio DSP graph (`inputGain -> 5-band Biquad EQ -> AutoGain -> Soothe -> DBFB -> DSEE -> Tape -> Soundfield Convolver + Delay -> M/S Matrix -> Limiter -> tapBus`), **but suffers from 6 critical routing/DSP gaps:**
  1. `[WIRE_INLINE_DSP]` `startDspBridge("")` (Auto Physical Speakers) switches Windows default output to `CABLE Input` and skips `ctx.setSinkId(...)` when `physicalSinkId` is empty, creating an immediate **`CABLE Input -> CABLE Output -> Sonora -> CABLE Input` feedback loop**!
  2. `[WIRE_INLINE_DSP]` Manual selection of `CABLE Output` via `startMic()` leaves `inputMonitor = false` (silence) and has zero feedback-loop interlock preventing `setSinkId` from pointing to `CABLE Input`.
  3. `[WIRE_INLINE_DSP]` Switching sources (`stopCurrent()`) does not stop/restore `dspBridgeActive`, stranding Windows playback on `CABLE Input`.
  4. `[WIRE_INLINE_DSP]` `app.js:5377` `#btnToggleDspBridge.onclick` checks only `audio.dspBridgeActive`, ignoring `st.bridgeActive` after reload/crash.
  5. `[WIRE_INLINE_DSP]` `audio-engine.js` uses a single `ConvolverNode` (buffer swap click), lacks `-0.3 dBFS` soft-knee brickwall WaveShaper safety ceiling behind the compressor, lacks `'live'` & `'studio'` procedural Soundfield modes (`SOUNDFIELD_MODES` has `'plate'` instead), lacks a click-free `A/B Dry` crossfader directly from `inputGain` to post-limiter output, lacks selectable pre/post analyser + `TransientWorklet` tap, and creates `AudioContext` without `{ latencyHint: 'interactive', sampleRate: 48000 }`.
  6. `[WIRE_INLINE_DSP]` `audio-engine.js:2237` assigns `out.sfMix = this.sfMix` (undefined) instead of `this.soundfieldMix`, and `dispatchFaceplateAction` lacks non-destructive `'toggleEqBypass'`, `'toggleMasterBypass'`, and `'setDbfbFreq'` actions.

### 2.2 Target Hardware, Hi-Fi & Car Decks
- `[WIRE_INLINE_DSP]` `hw-ta-e2000` (`sony-decks.js`): has `hall`/`church`/`jazz`/`plate`, `dbfb`, `dsee`, `sfMix`, `roomSize`, but lacks `stadium`/`live`/`studio` and `FLAT` destructively zeroes EQ instead of toggling non-destructive bypass.
- `[WIRE_INLINE_DSP]` `hw-ta-e9000` (`sony-decks.js`): only `hall` & `plate` — expand to full Soundfield bank (`hall`, `church`, `jazz`, `stadium`, `live`, `studio`) + bypass/EQ.
- `[WIRE_INLINE_DSP]` `hw-str-av850` (`sony-decks.js`): zero Soundfield buttons — add clickable Soundfield & bypass actuators while preserving `<= 0.065ms` `DeckPlateCache` warm renders (dynamic LED/VFD indicators in Stage 2).
- `[WIRE_INLINE_DSP]` `hifi8-sony-es` (`photoreal-hifi-suite.js`): **0 hit-boxes, 0 pointer handlers, 0 `onAction` wiring** — add `DeckPlateCache` `entry.meta.hits` replay, pointer handlers, `canvasEngine.hifi8.onAction`, and live `HALL`/`JAZZ`/`STADIUM`/`LIVE`/`STUDIO`/`DIRECT`/`DBFB` controls.
- `[WIRE_INLINE_DSP]` `car-sony-xe744` (`car-audio-decks.js`): `EQ` hardcodes `'sonyClear'`, `70Hz/120Hz` is visual-only (`setDbfbFreq` missing), `CAR_XE744_CURVES` is unused, no Soundfield buttons.
- `[WIRE_INLINE_DSP]` `car-sony-mobile-es` (`car-audio-decks.js`): `Save` clobbers custom EQ with `'sonyClear'`, lacks bi-directional EQ sync, lacks `VOL -`/`VOL +` split, `DBFB`, `BYPASS`, and Soundfield buttons.
- `[WIRE_INLINE_DSP]` `car-pioneer-p99rs` (`car-audio-decks.js`): `4-WAY X-OVER / FLAT` is visual-only, `SCOPE`/`RTA` reads non-existent `data?.waveMain` instead of `data?.timeL` (lines `3221, 3365, 3402`), lacks bi-directional EQ sync & live Soundfield/bypass toggles.

---

## 3. Import Graph, Orphaned Code & DOM/JS/CSS Cross-Reference (Scanner 0C)

- **Main vs Archive Module Graph:** `49` main + `53` lazy archive = `102/102` reachable (keep `app/renderer/assets/logos/{sony,playstation}.svg` and `CINEMA_SCENE_MODES` for `scripts/integrity.test.mjs`).
- `[PURGE]` `app/renderer/canvas-classic-archive.js:3901-5563` — dead `drawPresetPreview()` (`1,663` lines, ~90 KB raw).
- `[PURGE]` Unused exported helpers: `crt-beam-engine.js` `createInstancedParts`, `brand-emblems.js` `drawSonyXplodBadge`, `preset-thumbnails.js` `clearThumbnailCache`, `cinema-scenes.js` `hasCinemaSceneBuilder`, `catalog-tiers.js` `TIER_LABELS`/`isStudioPreset`/`isHardwarePreset`, `cinema-subglacial-cavern.js` `SUBGLACIAL_COL_START_Z`/`SUBGLACIAL_COL_STEP_Z`.
- `[PURGE]` Unused ES imports in `app.js`, `directory-modes-data.js`, `car-legends-decks.js`, `car-video-decks.js`, `cinema-scenes-batch1.js`, `cinema-scenes-batch3.js`, `cinema-scenes-fluid.js`.
- `[PURGE]` 9 ghost DOM IDs (16 call sites): `btnDrift`, `uiSwitcher`, `btnFreeze`, `btnRecord`, `segSource`, `btnQuickSystem`, `quickSystemLabel`, `btnShuffle`, `stage3D`.
- `[PURGE]` Dead `app.js` helpers/icons: `setShowEqLine`, `buildCategoryStrip`, `ICONS.{pin,shuffle,sun,moon}`.
- `[PURGE]` 17 dead CSS rule blocks (`115` lines) + dead multi-selector branches (`aero-*`, `vista-glass`, `win8-metro`, `#quickSystemLabel`, dead thumbnails) + `[CANONICALIZE]` 4 duplicate top-level selectors (`.atlas-topbar`, `.atlas-title-group`, `.dm-split-topbar`, `.dm-split-facets`).
- `[CANONICALIZE]` Stale hardcoded counts in `index.html:648,673,698` (`329`/`199` -> `68`/`507`), `DEFAULT_FAVORITES` (6 of 8 archived), `normalizePresetId` fallback (`'glacier'` -> `'cin3d-kinetic-curl-accelerator'`), 0-preset palette filters in `sovereign-ux.js:58` & `app.js:4268,4270`, and `#btnSaveCustom` visibility when `engine !== 'am'`.

---

## 4. Shortcuts, Storage Keys, 3-Engine Parity & Visual Outliers (Scanner 0D)

- `[CANONICALIZE]` Consolidate all keyboard listeners into `app/renderer/shortcut-registry.js` (`KEYBOARD_SHORTCUT_REGISTRY`), render `#help` dynamically from it, add `#btnHelp` in `.top-icons` (`index.html:87-90`) + `class="pill-label"` on `#btnOpenVisuals span` (`index.html:80`) for zero overlap across `390px–3840px`.
- `[CANONICALIZE]` Fix `Shift+D` collision (`app.js:5112` missing `!e.shiftKey`), `sovereign-ux.js` modifier/modal guards (`L160,333,431`), and 3 stale UI shortcut hints (`app.js:3427` `Shift+C`, `3705` `Shift+V`, `4322` `Shift+E`).
- `[CANONICALIZE]` Consolidate all `localStorage` keys into `app/renderer/storage-keys.js` (`SONORA_STORAGE_KEYS`), eliminating every raw `'sonora.*'` / `'sonora_v8_dynamics_tuner'` string literal across `app.js`, `cinema-math.js`, and `dynamics-tuner.js`.
- `[CANONICALIZE]` Rename user-facing `"Telemetry"` text (`Shift+G` -> **"Live FPS / GPU Monitor"**, `?bench=gpu` -> **"Local 5K GPU Benchmark"**) while preserving `sonora-gpu-telemetry.json` and `'Broadcast & Telemetry'` category ID.
- `[CANONICALIZE]` 3-Engine Control Parity:
  - Wire `webglEngine.setBallisticsMode(mode)` (`app.js:1518,2009`).
  - Fix `app.js:1582` 2D Color Tint wipe bug (`state.colorTintHex || state.overrides[p.id]?.canvasColor || null`).
  - Surface contextual applicability badges on `Optical Highlight Bloom` (`Cinema 3D · WebGL2`), `Tint Mix` (`Cinema 3D · WebGL2`), `3D Render Scale` (`Cinema 3D · WebGL2`), `Hover Frequency Crosshair` (`2D Spectrum & RTA`), and `Color Tray` (`Fixed Hardware Finish` on fixed-palette decks).
  - Relocate/expose global audio DSP controls (`sootheSlider`, `chkEqAdaptiveQ`, `chkEqAutoGain`, `chkSurfPitch`) & pre/post analyser tap switch outside `proq`-only panel.
- `[CANONICALIZE]` Track C Optical & Framing Targets:
  - All 5 CRT Oscilloscopes (`scope-tek-2465b`, `scope-marantz-2130`, `scope-mcintosh-mpi4`, `scope-tek-545b`, `scope-tek-1720`): `heroHalfWidth` only covered CRT bezel (`3.70–4.25`), cropping 34% of cabinets/meters/Gyro-Touch wheel at `16:9` and shaving endcaps/walnut cheeks at `21:9`. Pull back `CinemaCameraRig` using true instrument half-widths (`11.25–12.18`) and `targetX: 0, lookOffsetX: 0`.
  - `cin3d-cern-lhc` (`cinema-scenes-active-legacy.js`): returns `bloomConfig` (ignored — engine reads `bloom`) & `cameraConfig.fov: 46` (ignored — engine reads top-level `vFovDeg`), plus 5-way additive HDR stacking at `(0,0,0)` + strong radial god-rays causing burst `whiteoutPct = 0.5182%`. Target `<= 0.12%`.
  - `cin3d-wellenwanne-caustics` (`cinema-scenes-soundart-a.js`) & `cin3d-protrude-flow-ferro` (`cinema-scenes-soundart-b.js`): ultra-low `exposure` (`0.84` / `0.86`), darkroom ambient/softbox levels, high caustic threshold & low Fresnel `F0 = 0.08` producing `Mean Luma` `9.98` / `9.62`. Lift into **`Mean Luma 18–30`**, **`Quiet->Burst meanAbsDiff >= 15.0`**, **`0%` whiteout**, preserving GLSL3 Invariant #1 (`sqr()`, `edge0 < edge1` in `smoothstep()`).
