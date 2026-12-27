# Sonora Architecture & Features Reference

Sonora (`v8.4.0`) is a **5K kinetic audiovisual instrument, real-time WebAudio mastering/DSP workstation, and photorealistic hardware deck simulator** packaged as both an Electron desktop studio (`app/`) and a self-extracting gzipped standalone web build (`sonora-standalone.html` + 3 lazy HTTP per-engine archive chunks).

- **Catalog Baseline:** `575` total presets — `68` active studio presets (`22 cinema3d`, `15 webgl2`, `31 hardware`) + `507` archived presets (`sonora-archive-webgl.js`, `sonora-archive-cinema.js`, `sonora-archive-canvas.js`).
- **Default Boot Hero:** `cin3d-kinetic-curl-accelerator` (*Kinetic Curl Particle Accelerator*, 131,072 GPU ping-pong curl-turbulence particles).
- **Render Engines:**
  1. **`cinema3d`** — Three.js `0.188.0` WebGL2 HDR (`RGBA16F`) post-processing pipeline with `UnrealBloomPass` (3-mip) and `CINEMA_OPTICAL_FINISH_SHADER` (`NaN`/`Inf` sanitizer + ACES + Color Tray tint + sRGB dither). Universal draw budget: `<= 26` total draws.
  2. **`webgl2`** — Custom GLSL fragment shader engine (`SonoraWebGLEngine`) with `OES_standard_derivatives` Euclidean AA (`aaLineDeriv()`), zero bare `fwidth()`, and 15 active 5K shaders plus `3d-custom-glsl` live editor.
  3. **`hardware`** — 31 cached photorealistic 2D Canvas hardware decks (`DeckPlateCache`, LRU `maxEntries = 6`, Stage 1 static faceplate + Stage 2 dynamic meters/VFDs, `<= 0.08ms` warm renders).

---

## 1. Windows 11 Inline Virtual-Cable System DSP Signal Flow

Sonora processes live Windows / Chrome system audio through an inline, feedback-interlocked virtual-cable loopback bridge powered by signed **VB-Audio Virtual Cable** (`CABLE Input` / `CABLE Output`), Windows Core Audio COM routing (`app/audio-router/win-audio-router.ps1`), and Electron main-process lifecycle guards (`app/main.js`).

### End-to-End Signal Flow Diagram

```mermaid
flowchart LR
  SRC["Chrome / Windows Apps\n(Default Playback)"] -->|"MMDevice / IPolicyConfig"| CI["CABLE Input\n(VB-Audio Virtual Cable)"]
  CI -->|"Kernel WaveRT Loopback\n(48 kHz)"| CO["CABLE Output\n(Raw Capture Endpoint)"]
  CO -->|"getUserMedia (echoCancel=false,\nnoiseSuppr=false, autoGain=false)"| DSP["Sonora InlineDspEngine\n48 kHz True-Stereo WebAudio"]
  DSP -->|"Hard Feedback-Loop Interlock\n(selectSafePhysicalOutputSink)"| SINK["ctx.setSinkId(Physical Device)\nSpeakers / USB DAC"]
  DSP -.->|"Pre / Post Tap Bus\n(sonora.analyserTapPos)"| VIZ["68 Active Visuals\nCinema3D · WebGL2 · 2D Decks"]
  MAIN["Electron app/main.js\n(before-quit / window-all-closed /\nSIGINT / SIGTERM / recover)"] -.->|"dsp-bridge-state.json\nAuto-Restore"| SRC
```

```text
Chrome / Windows Audio
        │  (Windows Default Playback switched via IPolicyConfig)
        ▼
  CABLE Input (VB-Audio Virtual Cable)
        │  (Signed WaveRT Loopback — zero extra hops)
        ▼
  CABLE Output (48 kHz Raw Capture — AEC/AGC/NS disabled)
        │
        ▼
  Sonora InlineDspEngine (inputGain -> EQ -> DBFB -> DSEE -> Tape -> Soundfield -> M/S -> Limiter -> A/B Dry)
        │
        ├──► Hard Feedback-Loop Interlock (blocks CABLE Input / VB-Audio Virtual Cable / empty '')
        │           │
        │           ▼
        │    setSinkId(Physical Speakers / USB DAC)
        │
        └──► Analyser & TransientWorklet Tap (Pre-DSP or Post-DSP) -> Visualizers
```

### Hard Feedback-Loop Output-Sink Interlock

Routing `CABLE Output` back into `CABLE Input` (or an empty default sink while Windows default output is pointed at `CABLE Input`) causes an instant runaway acoustic howl. Sonora enforces a hard interlock via `validateOutputSinkForCapture` and `selectSafePhysicalOutputSink` (`app/renderer/inline-dsp-engine.js`):

- **Blocked when `bridgeActive: true` (or capturing `CABLE Output`):**
  - `CABLE Input (VB-Audio Virtual Cable)`
  - `VB-Audio Virtual Cable`
  - Empty default sink ID/label (`''`)
- **Accepted:** Physical hardware render endpoints only (e.g., `Speakers (Realtek(R) Audio)`, `Headphones (USB DAC)`).
- **Automatic Fallback:** `selectSafePhysicalOutputSink` enumerates outputs, skips every virtual bridge endpoint, and returns `{ safe: false }` (muting monitor output rather than howling) if only virtual cable outputs exist.

### Crash, Quit & Stale-Lock Speaker Auto-Restore

- **State Persistence:** `%APPDATA%\Sonora\dsp-bridge-state.json` records `previousDefaultId`, `previousDefaultName`, `virtualRenderId`, and `active = true` **only after** `IPolicyConfig.SetDefaultEndpoint` succeeds for Console (`0`), Multimedia (`1`), and Communications (`2`) roles.
- **x64 COM Memory Safety (`app/audio-router/win-audio-router.ps1`):** Declares `[StructLayout(LayoutKind.Explicit, Size = 24)]` on `PropVariant` (preventing an 8-byte stack overrun on x64 Windows), invokes `ole32.dll` `PropVariantClear` to release `pwszVal` strings, and matches symmetric bridge endpoints (`sonora dsp`, `sonora virtual`, `cable input`, `cable output`, `vb-audio virtual cable`, `voicemeeter input`, `voicemeeter out`, `voicemeeter aux`).
- **Startup & Shutdown Restore (`app/main.js`):**
  - Startup stale-lock recovery runs `-Action recover` if a prior crash left `dsp-bridge-state.json` active.
  - Synchronous `restoreWinAudioSync()` runs on `before-quit`, `window-all-closed`, `SIGINT`, `SIGTERM`, `uncaughtException`, `render-process-gone`, and before relaunch in `set-uncapped-fps`.

### Windows VB-Cable Installer Hardening & EV Authenticode Verification

- **Line Endings & `.gitattributes`:** `.gitattributes` enforces `eol=crlf` for `*.bat`, `*.cmd`, and `*.ps1`. All repo Windows scripts use pure `CRLF` (`\r\n`) endings with zero bare `\n` or `\r`.
- **Batch Launchers (`Install-Sonora-Audio-Driver.bat`, `Install-Or-Upgrade-Sonora.bat`):** Use `setlocal disabledelayedexpansion` (preserving `!` in user paths and messages), label-based `goto` control flow (no unescaped `(` / `)` inside `if (...)` / `else (...)` blocks), zero unescaped `&`, `|`, `<`, `>` on unquoted `echo` lines, and explicit `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe` invocation.
- **PowerShell Installer (`app/audio-router/install-virtual-driver.ps1`):**
  - Defaults to TLS 1.2 with guarded opt-in to TLS 1.3 (Windows 10 PS 5.1 safe) and `$ProgressPreference = 'SilentlyContinue'`.
  - Tries `winget install --id VB-Audio.Cable --exact --silent --disable-interactivity` first, falling back to official HTTPS `download.vb-audio.com` ZIP extraction with path-traversal protection (`Expand-ZipSafely`) and guaranteed temp cleanup.
  - Enforces **`Test-VbAudioAuthenticodeSignature`** requiring `Status -eq 'Valid'` **AND** matching VB-Audio's live French EV certificate (`CN=BUREL VINCENT Entrepreneur individuel`, `SERIALNUMBER=423 734 177`), legacy `CN=VB-Audio Software`, or `CN=Vincent Burel`.

---

## 2. Procedural Sony TA-E2000ESD Inline DSP Engine

`app/renderer/inline-dsp-engine.js` provides a **zero-asset, `48 kHz` true-stereo real-time WebAudio DSP engine** (plus deterministic offline radix-2 FFT overlap-add processing for CI verification when `audioCtx: null`).

### Signal Chain Stages

| Stage | Node / Algorithm | Specification |
| :--- | :--- | :--- |
| **Input Gain** | `GainNode` | Feeds both the processed DSP bus and the unity `A/B Dry` bypass tap |
| **5-Band Parametric EQ** | Cascaded `BiquadFilterNode` | `60 Hz` lowshelf (`Q 0.7`), `230 Hz` peaking (`Q 1.0`), `910 Hz` peaking (`Q 1.1`), `3.6 kHz` peaking (`Q 1.0`), `12 kHz` highshelf (`Q 0.7`), adaptive-Q & auto-gain optional |
| **DBFB (Dynamic Bass Feedback)** | Peaking bass contour | Switchable sub-bass center frequency (`58 Hz` / `70 Hz` / `120 Hz`), clean `+5.5 dB` tactile sub boost |
| **DSEE Air** | High-shelf harmonic lift | `10.5 kHz` highshelf (`+3.8 dB`) restoring compressed digital air |
| **Tape Drive & Delay** | Soft waveshaper + stereo feedback delay | Optional harmonic saturation (`sonora.tapeDrive`) and tempo/ms echo (`sonora.delayMix`, `sonora.delayTime`) |
| **True-Stereo Soundfield** | Dual-convolver click-free crossfader + synthesized stereo IRs | Synthesizes decorrelated L/R impulse responses at `48 kHz` (`normalizeSoundfieldMode('plate') -> 'studio'`) |
| **M/S Width Matrix** | Mid/Side encoder-decoder | Variable stereo image width (`sonora.stereoWidth`) |
| **Safety Ceiling Limiter** | `DynamicsCompressorNode` + soft-knee brickwall `WaveShaperNode` | Configurable ceiling (`sonora.limiterCeiling`, default `-1.5 dBFS`) backed by a **`-0.3 dBFS` (`SAFETY_CEILING_LINEAR = 0.96605`) soft-knee brickwall safety ceiling** strictly clamping peak output `<= 1.0` |
| **A/B Dry Unity Bypass** | Click-free dual-gain crossfade (`setAbDry`) | Connects `inputGain` directly to post-limiter output with exact unity transparency (`max |out - in| < 1e-5`) |
| **Analyser Tap** | Selectable `pre` / `post` bus (`sonora.analyserTapPos`) | Feeds `audioMotion`, custom FFT analysers, `AudioBallisticsDriver`, and `128`-sample `TransientWorklet` (`2.67ms @ 48 kHz`) |

### Sony Soundfield Modes (`INLINE_SOUNDFIELD_MODES`)

| Mode ID | Display Name | RT60 / Pre-Delay | Acoustic Character | Legacy Alias |
| :--- | :--- | :--- | :--- | :--- |
| `off` | **Direct (Bypass)** | `0.00s` / `0ms` | Uncolored linear studio path (`0.0` tail RMS, `-Infinity dBFS`) | `bypass`, `direct`, `none` |
| `hall` | **Concert Hall** | `1.85s` / `24ms` | Symphony hall with 8 lateral early reflections & air damping | — |
| `church` | **Cathedral / Church** | `3.10s` / `34ms` | Diffused stone cathedral modal tail (highest tail energy: `church > hall`) | `cathedral` |
| `jazz` | **Jazz Club** | `0.65s` / `11ms` | Tight wood-paneled club ambience (`hall > jazz > studio`) | `club` |
| `stadium` | **Stadium** | `2.45s` / `42ms` | Open-air arena with discrete slapback echoes | `arena` |
| `live` | **Live Stage** | `1.25s` / `16ms` | Energetic stage bounce & presence ambience | `stage` |
| `studio` | **Studio** | `0.42s` / `6ms` | Tight control-room mastering ambience | `plate`, `room` |

### Interactive On-Deck Hardware Controls

Seven flagship hardware decks expose clickable, zero-GC faceplate hit-boxes wired bi-directionally to `InlineDspEngine` (preserving `DeckPlateCache` warm frame times `<= 0.08ms`):

| Preset ID | Hardware Deck | Module | Interactive Controls |
| :--- | :--- | :--- | :--- |
| `hw-ta-e2000` | **Sony TA-E2000 Digital Preamp** | `app/renderer/sony-decks.js` | Full Soundfield bank (`Hall`, `Church`, `Jazz`, `Stadium`, `Live`, `Studio`, `Direct`), `DBFB`, `DSEE`, `sfMix`, `roomSize`, non-destructive `FLAT` bypass |
| `hw-ta-e9000` | **Sony TA-E9000 Reference Preamp** | `app/renderer/sony-decks.js` | Full 6-mode Soundfield bank (`Hall`–`Studio` + `Direct`), EQ & bypass toggles |
| `hw-str-av850` | **Sony STR-AV850 VFD Receiver** | `app/renderer/sony-decks.js` | Soundfield & bypass actuators with live VFD/LED status updates |
| `hifi8-sony-es` | **Sony TA-NR1 ESPRIT** | `app/renderer/photoreal-hifi-suite.js` | `DeckPlateCache` `entry.meta.hits` replay, `HALL`/`JAZZ`/`STADIUM`/`LIVE`/`STUDIO`/`DIRECT`/`DBFB` controls |
| `car-sony-xe744` | **Sony XE-744 Synthesized EQ** | `app/renderer/car-audio-decks.js` | `CAR_XE744_CURVES` EQ curves, live `70Hz` / `120Hz` `setDbfbFreq` switching, Soundfield buttons |
| `car-sony-mobile-es` | **Sony XAV-9500ES Mobile ES EQ** | `app/renderer/car-audio-decks.js` | Bi-directional EQ sync, split `VOL -` / `VOL +`, `DBFB`, `BYPASS`, Soundfield buttons |
| `car-pioneer-p99rs` | **Pioneer DEX-P99RS Reference DSP** | `app/renderer/car-audio-decks.js` | Bi-directional EQ sync, `4-WAY X-OVER / FLAT`, live `timeL` `SCOPE`/`RTA` feed, Soundfield & bypass toggles |

---

## 3. 3-Engine Visual Control Parity Matrix

Every visual control surfaces an explicit applicability badge when not active on the current render engine, preventing silent no-ops across Sonora's three engines:

| Visual / Stage Control | `cinema3d` (Three.js HDR) | `webgl2` (GLSL 5K) | `hardware` (2D Canvas Decks) | UI Badge / Scope |
| :--- | :---: | :---: | :---: | :--- |
| **Scene Exposure** (`sonora.stageExp`) | Yes | Yes | N/A | `Cinema 3D · WebGL2` |
| **Optical Highlight Bloom** (`sonora.stageBloom`) | Yes | Yes | N/A | `Cinema 3D · WebGL2` |
| **Color Tray Tint** (`sonora.colorTintHex`) | Yes | Yes | Recolorable only | `Fixed Hardware Finish` on fixed-palette decks |
| **Tint Mix Strength** (`sonora.colorTintStrength`) | Yes | Yes | N/A | `Cinema 3D · WebGL2` |
| **3D Render Scale** (`sonora.glQuality`) | Yes | Yes | N/A | `Cinema 3D · WebGL2` |
| **Stage Light Rig** (`sonora.lightRig`) | Yes | Yes | Backdrop only | Global (`Studio`, `Cinema`, `Dual Rim`, `Blackout`) |
| **Ballistics Mode** (`sonora.ballistics`) | Yes | Yes (`setBallisticsMode`) | Yes | All 3 Engines |
| **Unified 8-Mode EQ Overlay** (`sonora.eqMode`) | Yes | Yes | Yes (`showEqLine` suppressed when `!== 'preset'`) | All 3 Engines (`off`, `preset`, `silk`, `trace`, `horizon`, `mirror`, `bars`, `multiband`) |
| **Hover Frequency Crosshair** (`sonora.loupe`) | N/A | N/A | 2D Spectrum & RTA | `2D Spectrum & RTA` |
| **On-Deck Faceplate Controls** (`sonora.deckControls`) | Turntable only | N/A | Interactive Decks | `Interactive Hardware Decks` |
| **Live FPS / GPU Monitor** (`Shift+G`) | Yes | Yes | Yes | Zero-GC 4 Hz micro-pill |
| **Local 5K GPU Benchmark** (`?bench=gpu`) | Yes | Yes | Yes | 68-preset hardware sweep & calibration export |
| **Ambient Chromatic Orbs** (`O`) | Opt-in (auto-off) | Yes | Yes | AudioMotion / 2D / WebGL2 |
| **Global DSP Rack** (`soothe`, `adaptiveQ`, `autoGain`, `surfPitch`, `analyserTapPos`) | Yes | Yes | Yes | Global Audio Chain (independent of `proq` preset) |

---

## 4. Keyboard Shortcut Reference (`KEYBOARD_SHORTCUT_REGISTRY`)

All keyboard bindings are centralized in `app/renderer/shortcut-registry.js` (`KEYBOARD_SHORTCUT_REGISTRY`), rendered dynamically into the `?` Shortcuts modal (`#keysGrid`), and guarded against editable inputs, modifiers, and open palettes.

| Combo | Action | Context |
| :--- | :--- | :--- |
| `[ / ArrowLeft` | Previous visual preset (`[` or `ArrowLeft`) | Global |
| `] / ArrowRight` | Next visual preset (`]` or `ArrowRight`) | Global |
| `R` | Randomize / shuffle active visual preset | Global |
| `D` | Toggle Auto-Drift slideshow | Global |
| `1–9` | Select presets 1–9 directly | Global |
| `V` | Open / close Visual Gallery | Global |
| `G` | Open / close Visual Gallery (alias) | Global |
| `W` | Jump to 3D Worlds & GLSL Studio | Global |
| `/` | Open Spotlight Quick-Jump (or focus Gallery search when Gallery is open) | Global |
| `Ctrl+K` | Instant Spotlight command & preset launcher | Global |
| `?` | Toggle Studio Controls & Shortcuts Help modal (`#btnHelp`) | Global |
| `Esc` | Close active overlay / modal / palette or blur focused input | Modal |
| `I / ,` | Toggle Studio Settings, Audio DSP & MIDI Drawer (`I` or `,`) | Global |
| `U` | Cycle Workspace Shell (`Studio` / `Console` / `Meters` / `Minimal`) | Global |
| `M` | Toggle distraction-free Minimal Stage shell | Global |
| `F` | Toggle Fullscreen | Global |
| `T` | Toggle Always-on-Top (Electron desktop) | Global |
| `Shift+C` | Cycle Sony Soundfield acoustic convolver mode | Global |
| `Shift+E` | Toggle Parametric EQ & Mastering Rack | Global |
| `E` | Cycle Unified 8-Mode EQ Line Mode | Global |
| `A` | Toggle Master `A/B Dry` unity bypass vs processed DSP compare | Global |
| `B` | Toggle DBFB sub-bass contour (`+5.5 dB`) | Global |
| `Q` | Open / close Audio Input, Capture & Virtual DSP Bridge Hub | Global |
| `H` | Show / hide Hardware Deck Faceplate controls | Global |
| `Space` | Play / pause audio file, live capture, or built-in test signal | Global |
| `X` | Freeze / unfreeze spectrum reference | Global |
| `C` | Toggle Stage Color Tint Tray | Global |
| `L` | Cycle UI Theme (`dark`, `light`, `aero-dark`, `aero-light`, `vista-glass`, `win8-metro`, `sevastopol-amber`, `pipboy-phos`) | Global |
| `O` | Toggle Ambient Chromatic Orbs backdrop | Global |
| `Shift+D` | Toggle Universal Dynamics & Stage Lighting drawer | Global |
| `P` | Toggle Live FPS, Engine & VRAM HUD overlay | Global |
| `Shift+G` | Toggle Live FPS / GPU Monitor micro-pill (`4 Hz`, zero-GC) | Global |
| `S` | Save PNG snapshot | Global |
| `Shift+V` | Start / stop 60 fps WebM video recording | Global |
| `Alt+Click` | Pin frequency/dB reference crosshair (pointer modifier) | Stage |
| `Ctrl+Enter` | Compile & run Custom GLSL shader (`#glslEditor`) | GLSL Editor |

---

## 5. `SONORA_STORAGE_KEYS` (`localStorage`) Reference Table

Every persisted browser storage key is centralized in `app/renderer/storage-keys.js` (`SONORA_STORAGE_KEYS`). Direct raw string literals in `localStorage.getItem/setItem/removeItem` are prohibited across `app/renderer/*.js` and enforced by `scripts/feature-registry.test.mjs`.

| Key | Module | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `sonora.analyserTapPos` | `app.js` / `audio-engine.js` | `'post'` | Pre-DSP vs Post-DSP analyser & `TransientWorklet` tap selector |
| `sonora.ballistics` | `app.js` | `'precision'` | Visual meter/FFT ballistics profile |
| `sonora.chainSnapshots` | `app.js` | `DEFAULT_SNAPSHOTS` | Saved DSP mastering chain A/B/C/D snapshots |
| `sonora.colorTintHex` | `app.js` | `''` / `null` | Active Stage Color Tint hex color |
| `sonora.colorTintStrength` | `app.js` | `0.42` | Active Stage Color Tint blend strength (`0..0.85`) |
| `sonora.customGlsl` | `app.js` | `DEFAULT_CUSTOM_GLSL` | User-authored live WebGL fragment shader source |
| `sonora.dbfb` | `app.js` | `false` | Sony DBFB sub-bass contour enabled state |
| `sonora.dbfbFreq` | `app.js` / `inline-dsp-engine.js` | `58` | Sony DBFB sub-bass center frequency (`58`, `70`, or `120` Hz) |
| `sonora.deckControls` | `app.js` | `true` | Show/hide interactive hardware faceplate overlay controls |
| `sonora.delayMix` | `app.js` | `0` | Stereo feedback delay wet mix |
| `sonora.delayTime` | `app.js` | `0.34` | Stereo delay time in seconds |
| `sonora.directoryMode` | `app.js` | `DEFAULT_DIRECTORY_MODE` | Visual Directory layout mode |
| `sonora.driftSec` | `app.js` | `30` | Auto-Drift slideshow interval (seconds) |
| `sonora.dsee` | `app.js` | `false` | Sony DSEE `10.5 kHz` air exciter enabled state |
| `sonora.dynamicsTuner` | `dynamics-tuner.js` | `DYNAMICS_PRESETS.balanced` | Universal motion/sensitivity dynamics tuner profile |
| `sonora.eqAdaptiveQ` | `app.js` | `true` | Proportional/adaptive Q scaling for parametric EQ bands |
| `sonora.eqAutoGain` | `app.js` | `false` | Automatic EQ loudness compensation |
| `sonora.eqBypass` | `app.js` | `false` | Non-destructive 5-band EQ bypass state |
| `sonora.eqFreqs` | `app.js` | `[60, 230, 910, 3600, 12000]` | 5-band parametric EQ center frequencies (Hz) |
| `sonora.eqGains` | `app.js` | `[0, 0, 0, 0, 0]` | 5-band parametric EQ gains (dB) |
| `sonora.eqLineStyle` | `app.js` | `'off'` / `'preset'` | Legacy EQ overlay line style (migrated into `sonora.studioState.v2`) |
| `sonora.eqMode` | `app.js` | `'preset'` | Unified 8-mode EQ overlay mode (`off`..`multiband`) |
| `sonora.eqPreset` | `app.js` | `'flat'` | Active named EQ curve preset ID |
| `sonora.eqQs` | `app.js` | `[0.7, 1.0, 1.1, 1.0, 0.7]` | 5-band parametric EQ Q factors |
| `sonora.favorites` | `app.js` | `DEFAULT_FAVORITES` | Starred favorite preset IDs |
| `sonora.gallerySort` | `app.js` | `'curated'` | Visual Gallery sort order |
| `sonora.galleryView` | `app.js` | `'grid'` | Visual Gallery grid vs list view |
| `sonora.glQuality` | `app.js` | `1.5` | 3D/WebGL render scale multiplier |
| `sonora.gpuCalibration.v1` | `cinema-math.js` | `null` | `GpuAutoCalibrator` hardware tier profile from `?bench=gpu` |
| `sonora.includeArchiveInPlayback` | `app.js` | `false` | Include archived presets in `[` / `]` / Drift cycling |
| `sonora.keepAwake` | `app.js` | `true` | Prevent display sleep during playback (Electron desktop) |
| `sonora.last2DPreset` | `app.js` | `'hw-ta-e2000'` | Last active 2D/hardware preset ID |
| `sonora.lightRig` | `app.js` | `'studio'` | Active stage lighting rig (`studio`, `cinema`, `neon`, `blackout`) |
| `sonora.limiterCeiling` | `app.js` | `-1.5` | Mastering limiter ceiling in dBFS (`-36..0`) |
| `sonora.limiterMakeup` | `app.js` | `false` | Limiter automatic loudness makeup toggle |
| `sonora.liveProcessTab` | `app.js` | `true` | Live DSP tab routing preference |
| `sonora.loupe` | `app.js` | `true` | Interactive hover frequency/dB loupe crosshair |
| `sonora.lufsMode` | `app.js` | `'S'` | Loudness meter window mode (`M` / `S` / `I`) |
| `sonora.midiMap` | `app.js` | `null` | Persisted Web MIDI CC learn bindings |
| `sonora.monitor` | `app.js` | `'stereo'` | Stereo monitoring mode (`stereo`, `mid`, `side`, `mono`) |
| `sonora.outputSinkId` | `app.js` | `''` | Selected physical WebAudio `setSinkId` output device ID |
| `sonora.overrides` | `app.js` | `{}` | Per-preset user visual/gradient/color overrides |
| `sonora.peakCallouts` | `app.js` | `true` | Peak frequency readout badges on spectrum overlay |
| `sonora.perfHud` | `app.js` | `false` | Detailed FPS/GPU/draw-call HUD (`P`) visibility |
| `sonora.preset` | `app.js` | `'cin3d-kinetic-curl-accelerator'` | Active preset ID (legacy key migrated to `sonora.studioState.v2`) |
| `sonora.proqMs` | `app.js` | `false` | Mid/Side dual-trace overlay toggle |
| `sonora.proqNorm` | `app.js` | `false` | Normalized spectrum display toggle |
| `sonora.recents` | `app.js` | `[]` | Recently launched preset IDs |
| `sonora.refTarget` | `app.js` | `'off'` | Reference tonal target overlay curve |
| `sonora.roomSize` | `app.js` | `0.5` | Sony Soundfield virtual chamber size (`0..1`) |
| `sonora.showArchive` | `app.js` | `false` | Show 507 archived legacy presets in Gallery/Palette |
| `sonora.showEqLine` | `app.js` | `true` | Legacy built-in EQ visibility flag |
| `sonora.showFreqZones` | `app.js` | `true` | Frequency band region labels (Sub/Bass/Mid/High) |
| `sonora.sonyControls` | `app.js` | `true` | Legacy alias for `sonora.deckControls` |
| `sonora.sootheDepth` | `app.js` | `0` | Dynamic resonance suppressor depth |
| `sonora.soundfield` | `app.js` | `'off'` | Active Sony Soundfield mode (`off`, `hall`, `church`, `jazz`, `stadium`, `live`, `studio`) |
| `sonora.soundfieldMix` | `app.js` | `0.32` | Sony Soundfield wet/dry reverb blend |
| `sonora.spectrumTilt` | `app.js` | `3.0` | Analyzer display slope tilt (dB/oct) |
| `sonora.stageBloom` | `app.js` | `1.0` | Optical highlight bloom multiplier (`0..2.0`) |
| `sonora.stageExp` | `app.js` | `1.0` | Stage HDR exposure multiplier (`0.4..2.0`) |
| `sonora.stereoWidth` | `app.js` | `1.0` | M/S stereo width multiplier |
| `sonora.studioState.v2` | `app.js` | `STUDIO_STATE_DEFAULTS` | Versioned v2 studio state blob (`presetId`, `colorTintHex`, `colorTintStrength`, `eqMode`, `exposure`, `bloom`) |
| `sonora.surfPitch` | `app.js` | `false` | Pitch-tracking dynamic EQ band surfing toggle |
| `sonora.tapeDrive` | `app.js` | `0` | Analog tape saturation drive |
| `sonora.targetFps` | `app.js` | `0` | Manual frame-rate cap (`0` = display native Hz) |
| `sonora.theme` | `app.js` | `'dark'` | Active UI shell theme ID |
| `sonora.ui` | `app.js` | `'studio'` | Active workspace layout (`studio`, `console`, `meters`, `minimal`) |
| `sonora.uncappedFps` | `app.js` | `false` | Uncapped FPS preference (desktop relaunch switch) |
| `sonora.userPresets` | `app.js` | `[]` | User-saved custom visual presets |
| `sonora.volume` | `app.js` | `0.85` | Master output volume (`0..1`) |
| `sonora_v8_dynamics_tuner` | `dynamics-tuner.js` | — | Legacy migration key read when `sonora.dynamicsTuner` is absent |

---

## 6. Verification Suites & Build Commands

- **Build & Lint:** `npm run build` (`sonora-standalone.html` gzipped Base64 self-extracting payload + 3 per-engine HTTP archive chunks), `npm run lint` (`scripts/syntax-check.mjs`).
- **New Phase 5 Verification Suites:**
  - `scripts/windows-installer.test.mjs` — `.gitattributes`, CRLF enforcement across `.bat`/`.cmd`/`.ps1`, `cmd.exe` batch parsing safety, live French EV Authenticode regex validation, `win-audio-router.ps1` x64 `PropVariant` (`Size = 24`) / `PropVariantClear` / `recover` / endpoint matching, `app/main.js` speaker auto-restore hooks, and orphaned bloat purge assertions.
  - `scripts/inline-dsp-audio.test.mjs` — Offline `48 kHz` `InlineDspEngine` Dirac impulse reverb (`Hall` vs `Bypass`, true-stereo decorrelation, 6 active IRs + `plate -> studio`), 5-band parametric EQ & DBFB frequency response, extreme `+12 dB` brickwall safety limiter (`<= 1.0`), unity `A/B Dry` bypass (`< 1e-5`), and hard feedback-loop output-sink interlock.
  - `scripts/feature-registry.test.mjs` — `KEYBOARD_SHORTCUT_REGISTRY` uniqueness/collisions, 1:1 doc coverage of all shortcuts & `SONORA_STORAGE_KEYS`, zero raw `localStorage` literals, zero ghost static DOM IDs, zero orphaned `app/renderer/*.js` modules, and `Live FPS / GPU Monitor` / `Local 5K GPU Benchmark` copy assertions.
- **Full Suite:** `npm test` (`node --test scripts/*.test.mjs`) and `node scripts/verify-visuals.mjs`.
