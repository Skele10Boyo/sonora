# Sonora Architecture & Features Reference

Sonora (`v8.4.0`) is a **5K kinetic audiovisual instrument, real-time 32-bit WebAudio mastering/DSP workstation, and photorealistic hardware deck simulator** packaged as both an Electron desktop studio (`app/`) and a clean, uncompressed native inline standalone build (`sonora-standalone.html`, zero archive chunks, zero byte-size caps, zero FOUC).

- **Catalog Baseline:** `48` active studio presets (`18 cinema3d`, `9 webgl2`, `21 hardware`, `0` archive), synced dynamically with `docs/UPGRADE_QUEUE.json` via `buildTierAuditReport()`.
- **Default Boot Hero:** `cin3d-kinetic-curl-accelerator` (*Kinetic Curl Particle Accelerator*, `524,288` GPU ping-pong curl-turbulence particles in `reference-unleashed`).
- **Execution Profiles:** **`reference-unleashed`** (default on all physical desktop GPUs: `FrameTimeGovernor` locked off `mode: 'unleashed'`, native DPR up to `2.5` at 5K+, `4x MSAA`, `5`-mip bloom, `64.0` HDR ceiling, `512×1024`/`2048`-dye `24`-Jacobi CFD, `2560×1440–3840×1440` planar reflections) vs **`ci-software`** (auto-selected only on `SwiftShader`/`llvmpipe`/`Software` or `?profile=ci-software`).
- **Render Engines:**
  1. **`cinema3d`** — Three.js `0.188.0` WebGL2 HDR (`RGBA16F`, `4x MSAA`) post-processing pipeline with `UnrealBloomPass` (`5`-mip) and `CINEMA_OPTICAL_FINISH_SHADER` (`NaN`/`Inf` sanitizer clamped to `[0.0, 64.0]` + C1 ACES highlight rolloff + filmic dithering + Color Tray tint). Stationary Studio Camera Lock enforced across all `18` active scenes, including Phase 9 flagships **`cin3d-skunkworks-mach-plume`** (SR-71 aft nacelle + Prandtl-Meyer Mach shock diamonds + Schlieren heat shimmer) and **`cin3d-lozano-voice-array`** (64-beacon xenon voice searchlight atrium over a `2560×1440` wet-obsidian mirror floor), plus nocturnal *Bero-Ai* Prussian-blue default (`printEdition = 0.15`) on **`cin3d-hokusai-woodblock-crest`**.
  2. **`webgl2`** — Custom GLSL fragment shader engine (`SonoraWebGLEngine`) with `OES_standard_derivatives` Euclidean AA (`aaLineDeriv()`), zero bare `fwidth()`, 4x rotated-grid supersampling (`RGSS`), and `9` active 5K shaders.
  3. **`hardware`** — `21` cached photorealistic 2D Canvas hardware decks, analyzers & lab instruments (`DeckPlateCache`, LRU `maxEntries = 48`, full physical DPR up to `4.0`, pre-baked glow sprites, Sony VFD hexagonal anode micro-mesh & glowing tungsten cathode filaments) including **`hw-sony-str-d2020`** (*Sony STR-D2020 VFD Control Center*), **`car-alpine-7909-jubilee`** (*Alpine 7909 30th Anniversary Reference* with 6 turquoise-emerald Chicklet buttons triggering Studio Scenes `1–6`), **`spec-mastering-rta64`** (*Frameless 64-Band ISO Mastering Spectrum & Peak-Hold RTA* with dynamic Color Tray tinting), **`TEKTRONIX RSA5126B` (`spec-rtsa-dpx`)**, `HeritageDspDecks` (`SDP-EP9ES`, `CDP-R10`, `STR-D2020`), and `LabR128Suite` (`1/12-Oct Transfer & Coherence Lab`, `EBU R128 Loudness Radar & Goniometer`).
- **Masterplan Studio Subsystems:** Per-Preset Macro Engine (`app/renderer/preset-macros.js` + `#tcPresetMacrosCard` + MIDI `Macro 1–4` + Studio Scenes persistence), Local Reference Track Player (`app/renderer/reference-track-player.js` + collapsible `#refTrackPill` supporting FLAC/WAV/MP3/OGG/M4A/AAC metadata & waveform scrubbing), and Wet-Audio 60 FPS Video Loop Recorder (`app/renderer/wet-capture-recorder.js` + switchable post-limiter wet tap on `InlineDspEngine`).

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
  DSP -.->|"Pre / Post Tap Bus\n(sonora.analyserTapPos)"| VIZ["48 Active Visuals\nCinema3D · WebGL2 · 2D Decks"]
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

## 2. Procedural 32-Bit Mastering `AudioWorklet` & True-Stereo Soundfield DSP Engine

`app/renderer/inline-dsp-engine.js` paired with `app/renderer/mastering-dsp-worklet.js` (`'sonora-mastering-dsp'`) provides a **zero-asset, native-rate (`48 kHz` / `96 kHz`) true-stereo 4-channel (`LL, LR, RL, RR`) real-time WebAudio DSP & mastering engine** (plus deterministic offline radix-2 FFT overlap-add & `Float64` DF2T kernel processing when `audioCtx: null`).

### Signal Chain Stages

| Stage | Node / Algorithm | Specification |
| :--- | :--- | :--- |
| **Input Gain** | `GainNode` | Feeds both the processed DSP bus and the delay-matched unity `A/B Dry` bypass tap |
| **10-Band ISO Graphic EQ** | `MasteringDspKernel` (`Float64Array` DF2T) | `[31.25, 62.5, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]` Hz, `±12 dB`, `Q 1.414` (backward-compatible 5-band `setEqGains5`) |
| **4-Band Parametric Mastering EQ** | `MasteringDspKernel` (`Float64Array` DF2T) | Low Shelf (`80 Hz`), Low-Mid Peak (`320 Hz`), High-Mid Peak (`2.8 kHz`), High Shelf (`10 kHz`) |
| **DBFB (Dynamic Bass Feedback)** | RMS-compensated low-shelf + harmonic punch | Configurable `58/70/120 Hz`, soft asymmetric `tanh` sub-bass saturation + 1-pole DC blocker |
| **DSEE Air** | High-shelf harmonic lift | `10.5 kHz` highshelf (`+3.8 dB`) restoring compressed digital air |
| **Tape Drive & Delay** | Soft waveshaper + stereo feedback delay | Optional harmonic saturation (`sonora.tapeDrive`) and tempo/ms echo (`sonora.delayMix`, `sonora.delayTime`) |
| **True-Stereo Soundfield** | 4-channel (`LL, LR, RL, RR`) image-source + velvet-noise IRs + LFO chorus | Up to `4.2s` at native sample rate (`48/96 kHz`) with `0.35 Hz`/`0.52 Hz` quadrature stereo chorus modulation eliminating static metallic comb ringing |
| **M/S Width Matrix** | Mid/Side encoder-decoder | Variable stereo image width (`sonora.stereoWidth`, `0.0` mono to `1.8` wide) |
| **True-Peak Lookahead Limiter** | `MasteringDspKernel` (`1.5ms` ring buffer) | Configurable ceiling (`sonora.limiterCeiling`) backed by **`-0.2 dBFS` (`0.977237`)** 4-point inter-sample peak detection & monotonic sliding-window brickwall safety limiting |
| **A/B Dry Unity Bypass** | Delay-matched click-free crossfade (`setAbDry`) | Aligned `1.5ms` dry ring buffer with `10ms` ramp ensuring exact unity transparency |
| **Analyser Tap** | Selectable `pre` / `post` bus (`sonora.analyserTapPos`) | Feeds `audioMotion`, custom FFT analysers, `AudioBallisticsDriver`, and `128`-sample `TransientWorklet` |

### Sony Soundfield Modes (`INLINE_SOUNDFIELD_MODES` & `SOUNDFIELD_MODES`)

| Mode ID | Display Name | Decay / Pre-Delay | Acoustic Character | Legacy Alias |
| :--- | :--- | :--- | :--- | :--- |
| `off` | **Direct (Bypass)** | `0.00s` / `0ms` | Uncolored linear studio path (`0.0` tail RMS, `-Infinity dBFS`) | `bypass`, `direct`, `none` |
| `hall` | **Concert Hall** | `2.10s` / `26ms` | Wide symphony hall with lateral early reflections & `6.8 kHz` air absorption | — |
| `opera` | **Opera House** | `1.55s` / `18ms` | Tiered horseshoe balcony reflection cluster & vocal intimacy | — |
| `church` | **Cathedral / Church** | `3.90s` / `36ms` | Vaulted stone acoustic with deep modal bass bloom (`church > hall`) | `cathedral` |
| `jazz` | **Jazz Club** | `0.78s` / `10ms` | Intimate wood-and-velvet room with crisp early reflections | `club` |
| `stadium` | **Stadium / Arena** | `2.80s` / `44ms` | Open-air arena slapback cluster & expansive width | `arena` |
| `studio` | **Live Studio** | `0.48s` / `7ms` | Treated recording room bounce & tight stereo punch | `live`, `stage`, `plate`, `room` |

### Interactive On-Deck Hardware Controls

Surviving photoreal Sony ES & Car Audio decks expose clickable, zero-GC faceplate hit-boxes wired bi-directionally to `InlineDspEngine` (preserving `DeckPlateCache` 48-slot full-DPR cached plates + hexagonal anode micro-mesh & glowing tungsten cathode filaments):

| Preset ID | Hardware Deck | Module | Interactive Controls |
| :--- | :--- | :--- | :--- |
| `hw-ta-e2000` | **Sony TA-E2000 Digital Preamp** | `app/renderer/sony-decks.js` | `HALL`, `OPERA`, `CHURCH`, `JAZZ`, `STADIUM`, `LIVE`, `STUDIO`, `DBFB`, `AIR HX`, `BYPASS`, `DISPLAY` |
| `hw-ta-e9000` | **Sony TA-E9000 Reference Preamp** | `app/renderer/sony-decks.js` | `HALL`, `OPERA`, `CHURCH`, `JAZZ`, `STADIUM`, `LIVE`, `STUDIO`, `BYPASS`, `DBFB`, `AIR HX`, `DISPLAY`, `PLAY / ‖` |
| `hw-str-av850` | **Sony STR-AV850 VFD Receiver** | `app/renderer/sony-decks.js` | 3×4 Soundfield & DSP matrix (`HALL`, `OPERA`, `CHURCH`, `JAZZ`, `STADIUM`, `STUDIO`, `LIVE`, `DIRECT`, `DBFB`, `AIR HX`, `BYPASS`, `MODE`) |
| `hw-tc-k950` / `hw-mds-jb940` | **TC-K950ES / MDS-JB940** | `app/renderer/sony-decks.js` | `DBFB`, `AIR HX`, `HALL`, `OPERA`, `JAZZ`, `STUDIO`, `BYPASS` |
| `car-sony-xe744` / `car-sony-mobile-es` | **Sony XE-744 / XAV-9500ES** | `app/renderer/car-audio-decks.js` | `HALL`, `OPERA`, `CHURCH`, `JAZZ`, `STADIUM`, `STUDIO`, `DBFB`, `BYPASS`, live EQ & volume controls |
| `car-nakamichi-cd700` / `car-pioneer-p99rs` | **Nakamichi CD-700II / Pioneer DEX-P99RS** | `app/renderer/car-audio-decks.js` | `DBFB`, `HALL`, `OPERA`, `JAZZ`, `STADIUM`, `STUDIO`, `BYPASS`, bi-directional EQ |
| `hw-sony-str-d2020` | **Sony STR-D2020 VFD Control Center** | `app/renderer/heritage-dsp-decks.js` | `HALL`, `JAZZ`, `STADIUM`, `SURROUND`, `DBFB`, `AIR HX`, `CAL EQ`, `A/B DRY`, `BYPASS`, motorized `MASTER VOLUME` knob |
| `car-alpine-7909-jubilee` | **Alpine 7909 30th Anniversary Reference** | `app/renderer/car-audio-decks.js` | Chicklets `1–6` (`recallStudioScene` `0–5`), `B.BOOST`, `HALL`, `JAZZ`, `BYPASS/DIRECT`, `PLAY`, `DIM`, rotary volume |
| `spec-mastering-rta64` | **64-Band ISO Mastering Spectrum & RTA** | `app/renderer/lab-spectrometer-suite.js` | Frameless full-viewport 1/6-oct analyzer, gravity peak-hold caps, transient crests, wet-obsidian reflection tinted by Color Tray accent |
| `spec-rtsa-dpx` | **TEKTRONIX RSA5126B (Protected)** | `app/renderer/lab-spectrometer-suite.js` | `512×256` Real-Time DPX Digital Phosphor persistence matrix + `512×180` scrolling spectrogram waterfall + Max-Hold/Avg |

---

## 3. 3-Engine Visual Control Parity Matrix

Every visual control surfaces an explicit applicability badge when not active on the current render engine, preventing silent no-ops across Sonora's three engines:

| Visual / Stage Control | `cinema3d` (Three.js HDR) | `webgl2` (GLSL 5K) | `hardware` (2D Canvas Decks) | UI Badge / Scope |
| :--- | :---: | :---: | :---: | :--- |
| **Render Profile** (`sonora.renderProfile`) | `reference-unleashed` / `ci-software` | Yes | Full DPR (`<= 4`) | Defaults to `reference-unleashed` on physical GPUs |
| **Adaptive Governor** (`sonora.adaptiveGovernor`) | Opt-in (`Off` default) | Opt-in | N/A | Locked off in `reference-unleashed` |
| **Scene Exposure** (`sonora.stageExp`) | Yes | Yes | N/A | `Cinema 3D · WebGL2` |
| **Optical Highlight Bloom** (`sonora.stageBloom`) | Yes (5-mip) | Yes | N/A | `Cinema 3D · WebGL2` |
| **Color Tray Tint** (`sonora.colorTintHex`) | Yes | Yes | Recolorable only | `Fixed Hardware Finish` on fixed-palette decks |
| **Tint Mix Strength** (`sonora.colorTintStrength`) | Yes | Yes | N/A | `Cinema 3D · WebGL2` |
| **3D Render Scale** (`sonora.glQuality`) | Yes (DPR `<= 2.5`) | Yes | N/A | `Cinema 3D · WebGL2` |
| **Stage Light Rig** (`sonora.lightRig`) | Yes | Yes | Backdrop only | Global (`Studio`, `Cinema`, `Dual Rim`, `Blackout`) |
| **Ballistics Mode** (`sonora.ballistics`) | Yes | Yes (`setBallisticsMode`) | Yes | All 3 Engines |
| **Unified 8-Mode EQ Overlay** (`sonora.eqMode`) | Yes | Yes | Yes (`showEqLine` suppressed when `!== 'preset'`) | All 3 Engines (`off`, `preset`, `silk`, `trace`, `horizon`, `mirror`, `bars`, `multiband`) |
| **Hover Frequency Crosshair** (`sonora.loupe`) | N/A | N/A | 2D Spectrum & RTA | `2D Spectrum & RTA` |
| **On-Deck Faceplate Controls** (`sonora.deckControls`) | Turntable only | N/A | Interactive Decks | `Interactive Hardware Decks` |
| **Live FPS / GPU Monitor** (`Shift+G`) | Yes | Yes | Yes | Zero-GC 4 Hz micro-pill |
| **Local 5K GPU Benchmark** (`?bench=gpu`) | Yes | Yes | Yes | 34-preset hardware sweep & calibration export |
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
| `Alt+1–8` | Recall Studio Showcase Scenes 1–8 (preset, EQ, Soundfield, AutoEQ, rig & tint) | Global |
| `V` | Open / close Visual Gallery | Global |
| `G` | Open / close Visual Gallery (alias) | Global |
| `W` | Jump to 3D Worlds & Shaders Gallery | Global |
| `/` | Open Spotlight Quick-Jump (or focus Gallery search when Gallery is open) | Global |
| `Ctrl+K` | Instant Spotlight command & preset launcher | Global |
| `?` | Toggle Studio Controls & Shortcuts Help modal (`#btnHelp`) | Global |
| `Esc` | Close active overlay / modal / palette or blur focused input | Modal |
| `I / ,` | Toggle Studio Settings, Audio DSP & MIDI Drawer (`I` or `,`) | Global |
| `U` | Cycle Workspace Shell (`Studio` / `Console` / `Meters` / `Minimal`) | Global |
| `M` | Toggle distraction-free Minimal Stage shell | Global |
| `F` | Toggle Fullscreen | Global |
| `T` | Toggle Always-on-Top (Electron desktop) | Global |
| `Shift+C` | Open / cycle Sony Soundfield acoustic console (`#soundfieldConsole`) | Global |
| `Shift+E` | Toggle 32-Bit Mastering & EQ Console (`#tuningConsole`) | Global |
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
| `Shift+P` | Detach or re-dock Mastering & Soundfield Control Deck for secondary monitor | Global |
| `S` | Save clean 1-frame chrome-hidden full-DPR PNG snapshot | Global |
| `Shift+V` | Save a quick borderless full-DPR 5K PNG snapshot | Global |
| `Ctrl+Shift+V` | Start / stop 60 fps wet-audio + video loop capture (continuous, 4s, or 8s) | Global |
| `Alt+Click` | Pin frequency/dB reference crosshair (pointer modifier) | Stage |

---

## 5. `SONORA_STORAGE_KEYS` (`localStorage`) Reference Table

Every persisted browser storage key is centralized in `app/renderer/storage-keys.js` (`SONORA_STORAGE_KEYS`). Direct raw string literals in `localStorage.getItem/setItem/removeItem` are prohibited across `app/renderer/*.js` and enforced by `scripts/feature-registry.test.mjs`.

| Key | Module | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `sonora.adaptiveGovernor` | `app.js` | `false` | Opt-in adaptive `FrameTimeGovernor` toggle (off in `reference-unleashed`) |
| `sonora.analyserTapPos` | `app.js` / `audio-engine.js` | `'post'` | Pre-DSP vs Post-DSP analyser & `TransientWorklet` tap selector |
| `sonora.ballistics` | `app.js` | `'precision'` | Visual meter/FFT ballistics profile |
| `sonora.calEqBypass` | `app.js` / `audio-engine.js` | `false` | Independent AutoEQ calibration bank bypass (preserves user EQ & loaded profile) |
| `sonora.calEqProfile` | `app.js` / `audio-engine.js` | `null` | Persisted AutoEQ headphone/room calibration profile (`{ id, name, text }`) |
| `sonora.captureLoopSec` | `app.js` | `0` | WebM capture duration (`0` = continuous, `4` = 4s loop, `8` = 8s loop) |
| `sonora.chainSnapshots` | `app.js` | `DEFAULT_SNAPSHOTS` | Saved DSP mastering chain A/B/C/D snapshots |
| `sonora.colorTintHex` | `app.js` | `''` / `null` | Active Stage Color Tint hex color |
| `sonora.colorTintStrength` | `app.js` | `0.42` | Active Stage Color Tint blend strength (`0..0.85`) |
| `sonora.dbfb` | `app.js` | `false` | Sony DBFB sub-bass contour enabled state |
| `sonora.dbfbAmount` | `app.js` / `mastering-dsp-worklet.js` | `1.0` | Sony DBFB dynamic sub-bass harmonic punch intensity |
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
| `sonora.eqBypass` | `app.js` | `false` | Non-destructive EQ bypass state |
| `sonora.eqFreqs` | `app.js` | `[60, 230, 910, 3600, 12000]` | 5-band parametric EQ center frequencies (Hz) |
| `sonora.eqGains` | `app.js` | `[0, 0, 0, 0, 0]` | 5-band parametric EQ gains (dB) |
| `sonora.eqLineStyle` | `app.js` | `'off'` / `'preset'` | Legacy EQ overlay line style (migrated into `sonora.studioState.v2`) |
| `sonora.eqMode` | `app.js` | `'preset'` | Unified 8-mode EQ overlay mode (`off`..`multiband`) |
| `sonora.eqPreset` | `app.js` | `'flat'` | Active named EQ curve preset ID |
| `sonora.eqQs` | `app.js` | `[0.7, 1.0, 1.1, 1.0, 0.7]` | 5-band parametric EQ Q factors |
| `sonora.favorites` | `app.js` | `DEFAULT_FAVORITES` | Starred favorite preset IDs |
| `sonora.gallerySort` | `app.js` | `'curated'` | Visual Gallery sort order |
| `sonora.galleryView` | `app.js` | `'grid'` | Visual Gallery grid vs list view |
| `sonora.glQuality` | `app.js` | `1.5` | 3D/WebGL render scale multiplier (`DPR <= 2.5` in unleashed) |
| `sonora.gpuCalibration.v1` | `cinema-math.js` | `null` | `GpuAutoCalibrator` hardware tier profile from `?bench=gpu` |
| `sonora.graphicEq10` | `app.js` / `mastering-dsp-worklet.js` | `Array(10).fill(0)` | 10-band ISO graphic EQ gains (`31.25 Hz..16 kHz`, `±12 dB`) |
| `sonora.keepAwake` | `app.js` | `true` | Prevent display sleep during playback (Electron desktop) |
| `sonora.keyHarmonicAutoTint` | `app.js` | `false` | Smoothly slew Stage Color Tint hue from live detected musical key & mode |
| `sonora.last2DPreset` | `app.js` | `'hw-ta-e2000'` | Last active 2D/hardware preset ID |
| `sonora.lightRig` | `app.js` | `'studio'` | Active stage lighting rig (`studio`, `cinema`, `neon`, `blackout`) |
| `sonora.limiterCeiling` | `app.js` | `-1.5` | Mastering limiter ceiling in dBFS (`-36..-0.2`) |
| `sonora.limiterMakeup` | `app.js` | `false` | Limiter automatic loudness makeup toggle |
| `sonora.liveProcessTab` | `app.js` | `true` | Live DSP tab routing preference |
| `sonora.loupe` | `app.js` | `true` | Interactive hover frequency/dB loupe crosshair |
| `sonora.lufsMode` | `app.js` | `'S'` | Loudness meter window mode (`M` / `S` / `I`) |
| `sonora.midiMap` | `app.js` | `null` | Persisted Web MIDI CC learn bindings (`34` targets incl. `macro1..macro4` on `CC 46–49`) |
| `sonora.monitor` | `app.js` | `'stereo'` | Stereo monitoring mode (`stereo`, `mid`, `side`, `mono`) |
| `sonora.outputSinkId` | `app.js` | `''` | Selected physical WebAudio `setSinkId` output device ID |
| `sonora.overrides` | `app.js` | `{}` | Per-preset user visual/gradient/color overrides |
| `sonora.parametricEq4` | `app.js` / `mastering-dsp-worklet.js` | `PARAMETRIC_DEFAULT_BANDS` | 4-band mastering parametric EQ (`freq`, `gainDb`, `q`) |
| `sonora.peakCallouts` | `app.js` | `true` | Peak frequency readout badges on spectrum overlay |
| `sonora.perfHud` | `app.js` | `false` | Detailed FPS/GPU/draw-call HUD (`P`) visibility |
| `sonora.preset` | `app.js` | `'cin3d-kinetic-curl-accelerator'` | Active preset ID (legacy key migrated to `sonora.studioState.v2`) |
| `sonora.presetMacros` | `app.js` / `preset-macros.js` | `{}` | Persisted per-preset visual macro values across macro-enabled 3D scenes & Studio Scenes |
| `sonora.proqMs` | `app.js` | `false` | Mid/Side dual-trace overlay toggle |
| `sonora.proqNorm` | `app.js` | `false` | Normalized spectrum display toggle |
| `sonora.recents` | `app.js` | `[]` | Recently launched preset IDs |
| `sonora.refTarget` | `app.js` | `'off'` | Reference tonal target overlay curve |
| `sonora.renderProfile` | `app.js` / `cinema-engine.js` | `'reference-unleashed'` | Active render profile (`reference-unleashed` vs `ci-software`) |
| `sonora.roomSize` | `app.js` | `0.5` | Sony Soundfield virtual chamber size (`0..1`) |
| `sonora.sfDecayScale` | `app.js` / `inline-dsp-engine.js` | `1.0` | Acoustic IR decay time multiplier |
| `sonora.sfEarlyLate` | `app.js` / `inline-dsp-engine.js` | `0.5` | Acoustic early-reflection vs late-tail balance |
| `sonora.sfHfDamping` | `app.js` / `inline-dsp-engine.js` | `0.5` | Acoustic wall air-absorption HF damping |
| `sonora.sfPreDelayMs` | `app.js` / `inline-dsp-engine.js` | `null` | Custom acoustic stage pre-delay override (ms) |
| `sonora.showEqLine` | `app.js` | `true` | Legacy built-in EQ visibility flag |
| `sonora.showFreqZones` | `app.js` | `true` | Frequency band region labels (Sub/Bass/Mid/High) |
| `sonora.smtcAutoTint` | `app.js` | `false` | Auto-match Stage Color Tint to Windows 11 SMTC album art dominant hex |
| `sonora.sonyControls` | `app.js` | `true` | Legacy alias for `sonora.deckControls` |
| `sonora.sootheDepth` | `app.js` | `0` | Dynamic resonance suppressor depth |
| `sonora.soundfield` | `app.js` | `'off'` | Active Sony Soundfield mode (`off`, `hall`, `opera`, `church`, `jazz`, `stadium`, `studio`, `custom`) |
| `sonora.soundfieldMix` | `app.js` | `0.32` | Sony Soundfield wet/dry reverb blend |
| `sonora.spectrumTilt` | `app.js` | `3.0` | Analyzer display slope tilt (dB/oct) |
| `sonora.stageBloom` | `app.js` | `1.0` | Optical highlight bloom multiplier (`0..2.0`) |
| `sonora.stageExp` | `app.js` | `1.0` | Stage HDR exposure multiplier (`0.4..2.0`) |
| `sonora.setlistDirectorBars` | `app.js` | `off` | Bar-Quantized Setlist Director interval (`off`, `8`, `16`, `32` bars) |
| `sonora.stereoWidth` | `app.js` | `1.0` | M/S stereo width multiplier (`0.0..1.8`) |
| `sonora.studioScenesBank` | `app.js` | `STUDIO_FACTORY_SCENES` | Persisted 8-slot Studio Showcase Scenes bank (`Alt+1–8`, incl. `presetMacros`) |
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

- **Build & Lint:** `npm run build` (clean, uncompressed native inline HTML/CSS/JS `sonora-standalone.html` — zero Base64 gzip wrappers, zero GLSL stripping, zero byte-size caps), `npm run lint` (`scripts/syntax-check.mjs`).
- **Verification Suites:**
  - `scripts/windows-installer.test.mjs` — `.gitattributes`, CRLF enforcement across `.bat`/`.cmd`/`.ps1`, `cmd.exe` batch parsing safety, live French EV Authenticode regex validation, `win-audio-router.ps1` x64 `PropVariant` (`Size = 24`) / `PropVariantClear` / `recover` / endpoint matching, `app/desktop/main.cjs` & `app/desktop/windows-audio-endpoints.cjs` speaker auto-restore hooks, and orphaned bloat purge assertions.
  - `scripts/desktop-packaging.test.mjs` — repo-wide `.bat` purge & strict `Build-Sonora-Installer.cmd`/`Install-Audio-Driver.cmd` CRLF/browser-free hygiene, binary 7-resolution `build/icon.ico` validation (`256px` RGBA PNG + `16..128px` 32-bit DIBs), Electron security/GPU/tray/`--restore-audio` flags, `windows-audio-endpoints.cjs` sentinel & injection-guard unit tests, `validateWindowBounds`, `electron-builder.yml`, `build/installer.nsh`, `.gitignore`, and `.github/workflows/windows-desktop.yml`.
  - `scripts/inline-dsp-audio.test.mjs` — Offline `48 kHz` / `96 kHz` `InlineDspEngine` + `MasteringDspKernel` Dirac impulse reverb (`Hall` vs `Bypass`, 6 active non-bypass IRs incl. `opera` + `live`/`plate -> studio` aliases), 10-band ISO + 4-band parametric + 5-band EQ & DBFB response, M/S width, `-0.2 dBFS` `1.5ms` true-peak lookahead brickwall limiter (`<= 0.978`), delay-matched unity `A/B Dry` bypass, and hard feedback-loop output-sink interlock.
  - `scripts/phase9-masterplan.test.mjs` — Evergreen contract & debloat checks, Per-Preset Macro Engine bounds/MIDI/Studio Scenes round-trip, pure Mach-diamond & Lozano beam evaluator monotonicity, lossless FLAC/ID3v2/WAV/Ogg metadata + PCM decoder + `ReferenceTrackPlayer` + `InlineDspEngine` switchable wet tap + `WetCaptureRecorder`, and all 5 new Phase 9 presets (`cin3d-skunkworks-mach-plume`, `cin3d-lozano-voice-array`, `hw-sony-str-d2020`, `car-alpine-7909-jubilee`, `spec-mastering-rta64`).
  - `scripts/phase8-showcase.test.mjs` (dynamic active catalog, camera lock, 120 Hz continuity, zero-copper ferrofluid, dual-FFT transfer, EQ canvas, Studio Scenes) and `scripts/feature-registry.test.mjs` — `KEYBOARD_SHORTCUT_REGISTRY` uniqueness/collisions, 1:1 doc coverage of all shortcuts & `SONORA_STORAGE_KEYS`, zero raw `localStorage` literals, zero ghost static DOM IDs, zero orphaned `app/renderer/*.js` modules, `DELETED_PRESET_REDIRECTS`, `TEKTRONIX RSA5126B` (`512×256` DPX), `48`-slot `DeckPlateCache`, and Stationary Camera Lock.
- **Full Suite:** `npm test` (`node --test scripts/*.test.mjs`) and `node scripts/verify-visuals.mjs`.

---

## 7. Native Windows 11 Desktop Suite & Installer (Phase 6)

Sonora ships as a native Windows 11 Electron x64 desktop suite (`app/desktop/main.cjs`, `app/desktop/preload.cjs`, `app/desktop/windows-audio-endpoints.cjs`) with zero browser launchers and zero legacy `.bat` scripts:

- **Distributables (`electron-builder.yml`):**
  - **`Sonora-Setup-8.4.0-x64.exe`** — Per-user NSIS installer (`oneClick: false`, configurable install directory, Desktop & Start Menu shortcuts, 7-resolution `build/icon.ico`, `asarUnpack: ["app/audio-router/**/*"]`).
  - **`Sonora-Portable-8.4.0-x64.exe`** — Self-contained x64 portable executable sharing the same unpacked virtual-cable router resources and app icon.
- **Custom 7-Resolution Icon (`scripts/generate-desktop-assets.mjs` -> `build/icon.ico`):** Pure Node.js `4×4` supersampled rasterizer emitting `256×256` 32-bit RGBA PNG + `128, 64, 48, 32, 24, 16` 32-bit BGRA DIB payloads.
- **Frameless Windows 11 Chrome & Snap Layouts:**
  - `titleBarStyle: 'hidden'` paired with `titleBarOverlay` (`color`/`symbolColor` dynamically synced to dark/light themes, `height: 46`) enables native Windows 11 Snap Layouts.
  - Renderer detects `window.sonoraDesktop` / `window.desktop`, toggles `is-desktop-app`, exposes `#desktopDragStrip` in Minimal mode, and reserves `>= 142px` right-side clearance on `#topbar` via `padding-right: max(150px, calc(100vw - env(titlebar-area-width, calc(100vw - 150px)) + 12px))`.
- **Single-Instance & Discrete GPU / Pro-Audio Runtime:**
  - `app.setAppUserModelId('com.sonora.audiostudio')` and `requestSingleInstanceLock()` ensure taskbar grouping and single-instance focus restoration.
  - Pre-ready Chromium flags: `force_high_performance_gpu`, `ignore-gpu-blocklist`, `enable-gpu-rasterization`, `enable-zero-copy`, `disable-renderer-backgrounding`, `disable-background-timer-throttling`, `autoplay-policy=no-user-gesture-required`.
  - Window bounds validated against connected displays (`validateWindowBounds`), clamping and centering onto primary display `workArea` after monitor unplug.
  - Preload exposes one frozen API on both `window.sonoraDesktop` and `window.desktop` with `contextIsolation: true`, `nodeIntegration: false`, `backgroundThrottling: false`, and zero-prompt `media` / `audioCapture` / `speaker-selection` permissions.
- **System Tray Background Speaker-DSP Mode:**
  - `closeToTray` (default `true` on `win32`) hides to tray on close while emitting **`sonora:visibility-state`** (`pauseVisuals: true, keepAudioDspLive: true`) so `rAF`/Canvas rendering pauses while `AudioContext`, `InlineDspEngine`, `MasteringDspWorklet`, and `setSinkId` physical speaker routing stay 100% live.
  - Native tray menu provides bi-directional sync with `InlineDspEngine` and on-deck Sony ES / Car Audio VFDs: **`A/B Dry` Bypass** checkbox, 7-mode **`Soundfield Mode`** radio submenu (`off`, `hall`, `opera`, `church`, `jazz`, `stadium`, `studio`), `VB-Cable Driver Setup…`, `Restore Physical Speakers`, `Close Button Minimizes to Tray`, and `Quit Sonora`.
- **Crash-Safe Endpoint Sentinel & `--restore-audio` Uninstall Hook:**
  - **`%APPDATA%\Sonora\audio-endpoint-sentinel.json`** (atomic temp-file rename, superseding legacy `dsp-bridge-state.json`) tracks active virtual-cable redirection; corrupt JSON fails safe to recovery on startup, and endpoint IDs are strictly validated against `SAFE_ENDPOINT_ID_RE` before passing `-TargetId`.
  - **`--restore-audio`** CLI flag triggers an early synchronous `restoreWinAudioSync({ force: true })` and `app.exit(0)` prior to `requestSingleInstanceLock()` or window creation.
  - **`build/installer.nsh`** `!macro customUnInstall` executes `"$INSTDIR\Sonora.exe" --restore-audio` before removing installed files so uninstalling never strands Windows audio on `CABLE Input`.
- **Pure-CRLF `.cmd` Launchers & Automated CI Builds:**
  - **`Build-Sonora-Installer.cmd`** — Builds standalone assets, generates `build/icon.ico`, and packages `Sonora-Setup-8.4.0-x64.exe` & `Sonora-Portable-8.4.0-x64.exe`.
  - **`Install-Audio-Driver.cmd`** — Locates `install-virtual-driver.ps1` across dev and unpacked ASAR layouts and runs signed VB-Cable setup.
  - **`.github/workflows/windows-desktop.yml`** — Builds, lints, tests, runs `verify-visuals.mjs`, packages both x64 `.exe` targets on `windows-latest`, verifies non-empty outputs, uploads `Sonora-Windows-x64-Desktop-Suite` (incl. `latest.yml`), and publishes GitHub Releases on `v*` tags.

