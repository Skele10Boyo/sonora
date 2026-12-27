# Sonora Evergreen Engineering Contract

Active engineering invariants governing Sonora's runtime, shaders, catalog, registries, and Windows 11 packaging.

## Execution Profiles & Rendering Quality
- **`reference-unleashed` (physical-GPU default):** Smart native DPR caps (`>=3840 -> 1.0`, `>=3440 -> 1.25`, `<3440 -> 1.5`), 4× MSAA `HalfFloatType` HDR render target, 5-mip half-res selective bloom (`<= 2560×720` at 5K 32:9), optical `64.0` HDR ceiling clamp, `256`-height (`912` vel / `1024` dye / `12` Jacobi) warm-started CFD Navier-Stokes solver, and `<= 1920×720` planar reflections skipped when no reflector is active. `FrameTimeGovernor` defaults to unlocked Tier 0 (`mode: 'unleashed'`).
- **`ci-software` (automatic fallback):** Engaged strictly when WebGL reports a software rasterizer (`SwiftShader`, `llvmpipe`, or `Software`) or when `?profile=ci-software` is requested; clamps DPR to `1.0`, disables MSAA, and applies bounded software FBO budgets (`<= 640×360` reflections).
- **Compositor-fast HUD & zero ambient idle waste:** Always-on bars/pills use opaque/semi-opaque dark anodized gradients with zero `backdrop-filter: blur(...)`; `ambientBackdrop` suspends with `visibility: hidden` and zero rAF loops on `cinema3d`, `webgl2`, and full-viewport `hardware` presets.
- **No artificial byte-size or compression hacks:** `sonora-standalone.html` is emitted as clean, uncompressed native HTML with inline `<style>` and JS.

## Zero-Drift Studio Camera Rig (`StudioCameraRig`)
- Every `cinema3d` scene exhibits **zero autonomous idle camera drift** (`posDelta === 0` and `quatDelta === 0` without pointer input).
- User click-and-drag **`StudioCameraRig`** provides damped Left-Drag orbit, Right/Middle/`Shift`+Left view-plane pan, clamped wheel dolly `[0.35, 2.6] × baseDist`, and `R` / double-click reset (revealing `#btnResetCameraView`), yielding cleanly to interactive 3D hardware hit proxies (e.g., PS-X75 tonearm, switches, pitch fader).

## Shader Math & Anti-Aliasing Hygiene
- **GLSL3 (`cinema3d`):** Use `sqr(x)` for signed squaring (never `safePow(..., 2.0)` on signed values), enforce strict `edge0 < edge1` in every `smoothstep()`, and sanitize optical output against `NaN`/`Inf` clamped to `[0.0, 64.0]` prior to bloom/tone-mapping.
- **WebGL1 (`webgl2`):** Guard derivative AA behind `#ifdef GL_OES_standard_derivatives` using Euclidean `length(vec2(dFdx(v), dFdy(v)))` helpers; zero bare `fwidth(` calls.
- **Soft-mode invalidation:** Any state mutator, resize, tint, lighting, theme, quality, or mount change in `SonoraWebGLEngine` clears `_lastSoftMode = null` so updates redraw immediately.
- **Resource disposal:** Every 3D scene builder implements idempotent `.dispose()` covering geometries, materials, textures, and `InstancedMesh` buffers.

## 2D Instrument Caching & Blit Discipline
- Static instrument faceplates render through `DeckPlateCache` (48-slot LRU, physical DPR up to `4.0`, warm blit `<= 0.12 ms`).
- Dense dynamic displays (DPX persistence histograms, waterfalls, vectorscopes, VFD matrices) use `ImageData` / `Uint32Array` offscreen blits with zero per-cell `fillStyle` or `shadowBlur` loops.
- Every hardware deck guards against non-finite audio inputs and stays zero-`NaN` on canvas coordinates.

## Catalog & Single-Source-of-Truth Registries
- Canonical preset pool: `[...PRESETS, ...WORLD_3D_PRESETS]`, containing only active non-archive presets (`tier !== 'archive'`).
- `docs/UPGRADE_QUEUE.json` stays synchronized with `buildTierAuditReport([...PRESETS, ...WORLD_3D_PRESETS])`.
- Every active `cinema3d` preset's `cinemaMode` maps 1:1 to `CINEMA_SCENE_MODES`; every active `webgl2` preset registers a valid shader responding to `uFastTransient` and `uPunchGroove`.
- Keyboard bindings live exclusively in `KEYBOARD_SHORTCUT_REGISTRY` (`shortcut-registry.js`), persistence keys exclusively in `SONORA_STORAGE_KEYS` (`storage-keys.js`, zero raw `localStorage` string literals), and preset macro definitions in `preset-macros.js` when present; `docs/SONORA_ARCHITECTURE_AND_FEATURES.md` documents shortcuts and storage keys 1:1.
- Renderer modules use **named ES exports only** for compatibility with `app/build-preview.mjs` bundling.
- Zero orphaned modules in `app/renderer/` (all reachable from `app.js`) and zero ghost static DOM ID lookups.
- `DELETED_PRESET_REDIRECTS` entries remain absent from the active catalog and resolve deterministically to active presets regardless of `allowArchived`.

## Audio DSP Safety & Windows 11 Packaging Hygiene
- Hard VB-Cable feedback-loop output-sink interlock prevents routing monitor output back into the capture cable.
- Atomic `%APPDATA%\Sonora\audio-endpoint-sentinel.json` + `--restore-audio` early exit guarantee safe default speaker recovery on crash, quit, or uninstall.
- Windows batch/PowerShell scripts (`*.cmd`, `*.ps1`) maintain pure CRLF line endings.
- Do not modify `bun.lock` or introduce lockfile drift.
- Real-time audio hot paths (`AudioWorklet` kernels, `AudioBallisticsDriver`, `R128LoudnessMeter`, `BeatKeyDetectorKernel`) remain allocation-free and finite under hostile (`NaN`/`Inf`/clip/silence) inputs.
