# Sonora Architecture & Features Reference

Sonora (`v9.2.0`) is a **5K kinetic audiovisual instrument, real-time 32-bit WebAudio mastering/DSP workstation, and photorealistic hardware deck simulator** packaged as both an Electron desktop studio (`app/`) and a clean, uncompressed native inline standalone build (`sonora-standalone.html`, zero archive chunks, zero byte-size caps, zero FOUC).

- **Catalog Baseline:** `56` active studio presets (`23 cinema3d`, `9 webgl2`, `24 hardware`, `0` archive; 100% T3 `physicalScaleTiers: { 1: 0, 2: 0, 3: 56 }`), synced dynamically with `docs/UPGRADE_QUEUE.json` via `buildTierAuditReport()`.
- **Default Boot Hero:** `cin3d-kinetic-curl-accelerator` (*Kinetic Curl Particle Accelerator*, `524,288` GPU ping-pong curl-turbulence particles in `reference-unleashed`).
- **Execution Profiles:** **`reference-unleashed`** (default on all physical desktop GPUs: `FrameTimeGovernor` locked off `mode: 'unleashed'`, smart native DPR caps `1.0` at `>=3840` / `1.25` at `>=3440` / `1.5` below, `4x MSAA`, `5`-mip half-res bloom `<= 2560×720`, `64.0` HDR ceiling, `256`-height `912`-vel/`1024`-dye `12`-Jacobi warm-started CFD, `<= 1920×720` planar reflections skipped when inactive) vs **`ci-software`** (auto-selected only on `SwiftShader`/`llvmpipe`/`Software` or `?profile=ci-software`, reflections `<= 640×360`).
- **Render Engines:**
  1. **`cinema3d`** — Three.js `0.188.0` WebGL2 HDR (`RGBA16F`, `4x MSAA`) post-processing pipeline with `UnrealBloomPass` (`5`-mip), `CINEMA_OPTICAL_FINISH_SHADER` (`NaN`/`Inf` sanitizer clamped to `[0.0, 64.0]` + C1 ACES highlight rolloff + filmic dithering + Color Tray tint), native `32:9` (`5120×1440`) ultrawide collimation (`computeUltrawideCameraFraming`), and non-blocking async **`KHR_parallel_shader_compile`** scene prewarm (`prewarmScenePrograms`). Zero-drift **`StudioCameraRig`** enforced across all `23` active scenes (`posDelta === 0` idle + damped Left-Drag orbit, Right/Middle/`Shift`+Left pan, wheel dolly, and `R` / double-click reset), including the CAD-overhauled Sony PS-X75 turntable (`0` runtime `texImage2D` uploads, analytic GLSL3 vinyl & VFD), Phase 11 SDK Harmonic Optics flagships (`cin3d-cqt-harmonic-orrery`, `cin3d-anisotropic-caustic-prism`), Phase 10 sound-art masterworks **`cin3d-ikeda-test-pattern`**, **`cin3d-henke-equation-manifold`**, and **`cin3d-vogel-sonic-sculpture`**, Phase 9 flagships **`cin3d-skunkworks-mach-plume`** and OLED-retuned **`cin3d-lozano-voice-array`**, plus nocturnal *Bero-Ai* Prussian-blue default (`printEdition = 0.15`) on **`cin3d-hokusai-woodblock-crest`**.
  2. **`webgl2`** — Native WebGL2 GLSL ES 3.00 fragment shader engine (`SonoraWebGLEngine`, WebGL1 fallback) with smart native DPR caps, live `uMacros` (`preset-macros.js`), `note84`/`azimuth16` audio texture packing, single-pass Euclidean derivative AA (`aaLineDeriv()`), zero bare `fwidth()`, and `9` active 5K shaders.
  3. **`hardware`** — `24` cached photorealistic 2D Canvas hardware decks, analyzers & lab instruments (`DeckPlateCache`, LRU `maxEntries = 48`, full physical DPR up to `4.0`, pre-baked glow sprites, Sony VFD hexagonal anode micro-mesh & glowing tungsten cathode filaments) including Phase 11 **`hw-sony-str-d1011s`** and **`hw-sony-mhc-99es`**, Phase 10 **`hw-sony-909es-stack`** (*Sony 909ES / SEQ-333ES Bi-Component VFD Stack* with 14-band stereo VFD, interactive 5-band EQ bay, motorized volume dial, and `HALL`/`OPERA`/`CHURCH`/`JAZZ`/`STADIUM`/`DBFB`/`CROSSFEED`/`SOURCE DIRECT / BYPASS` actuators), **`hw-sony-str-d2020`**, **`car-alpine-7909-jubilee`**, **`spec-mastering-rta64`**, **`TEKTRONIX RSA5126B` (`spec-rtsa-dpx`)**, `HeritageDspDecks`, and `LabR128Suite`.
- **Phase 10–13 Studio Subsystems:** Phase 13 Compositor-Fast Dark Anodized HUD (zero `backdrop-filter: blur(...)` readbacks), dynamic `R128`/Dual-FFT consumer gating (`setHeavyMeterConsumers`), `ambientBackdrop` suspension on GPU/hardware presets (`visibility: hidden`, zero idle rAF), integrated iGPU adapter warnings in `Shift+I` System Health modal, Phase 12 Audiophile Acoustic Reverb Worklet (`app/renderer/acoustic-reverb-worklet.js`, Moorer 18-tap ER + 4-stage allpass + `8×8` Hadamard FDN + Jot 3-band `T60(f)` damping), Cold-Boot `SOURCE DIRECT (DRY)` sanitizer (`sonora.restoreDspOnLaunch`), Anti-Double-Monitoring `VISUAL-ONLY` Speaker Interlock (`400 ms` fade-in ramp), `Shift+B` Panic Bypass / Source Direct (`#dspSafetyBadge`), Dual-Stage 32:9 Split Cockpit (`app/renderer/ultrawide-cockpit.js`, `Shift+D`), In-App System & Audio Diagnostics (`app/renderer/system-diagnostics.js`, `Shift+I` native `<dialog>`), Zero-Allocation Float64 Binaural Headphone Crossfeed (`off` / `monitors-60` / `nearfield-45`), Built-In Acoustic Calibration Signal Generator (`app/renderer/calibration-generator.js`, strict `<= -12 dBFS` clamp), Multi-Track Gapless Reference Queue & Sample-Accurate `A–B` Loop (`app/renderer/reference-track-player.js`), Per-Preset Macro Engine (`app/renderer/preset-macros.js`), 240 Hz 96-Dot Ultrawide Ambient Backdrop (`app/renderer/ambient-backdrop.js` with `darkRoomMode` & tray pause), and Wet-Audio 60 FPS Video Loop Recorder (`app/renderer/wet-capture-recorder.js`).

---

## 1. Windows 11 Inline Virtual-Cable System DSP Signal Flow

Sonora processes live Windows / Chrome system audio through an inline, feedback-interlocked virtual-cable loopback bridge powered by signed **VB-Audio Virtual Cable** (`CABLE Input` / `CABLE Output`), Windows Core Audio COM routing (`app/audio-router/win-audio-router.ps1`), and Electron main-process lifecycle guards (`app/desktop/main.cjs`).

### End-to-End Signal Flow Diagram

```mermaid
flowchart LR
  SRC["Chrome / Windows Apps\n(Default Playback)"] -->|"MMDevice / IPolicyConfig"| CI["CABLE Input\n(VB-Audio Virtual Cable)"]
  CI -->|"Kernel WaveRT Loopback\n(48 kHz)"| CO["CABLE Output\n(Raw Capture Endpoint)"]
  CO -->|"getUserMedia (echoCancel=false,\nnoiseSuppr=false, autoGain=false)"| DSP["Sonora InlineDspEngine\n48 kHz True-Stereo WebAudio"]
  DSP -->|"Hard Feedback-Loop Interlock\n(selectSafePhysicalOutputSink)"| SINK["ctx.setSinkId(Physical Device)\nSpeakers / USB DAC"]
  DSP -.->|"Pre / Post Tap Bus\n(sonora.analyserTapPos)"| VIZ["56 Active Visuals\nCinema3D · WebGL2 · 2D Decks"]
  MAIN["Electron app/desktop/main.cjs\n(before-quit / window-all-closed /\nSIGINT / SIGTERM / recover)"] -.->|"audio-endpoint-sentinel.json\nAuto-Restore"| SRC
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
  Sonora InlineDspEngine (inputGain -> EQ -> DBFB -> DSEE -> Tape -> Soundfield -> M/S -> Crossfeed -> Limiter -> A/B Dry)
        │
        ├──► Hard Feedback-Loop Interlock (blocks CABLE Input / VB-Audio Virtual Cable / empty '')
        │           │
        │           ▼
        │    setSinkId(Physical Speakers / USB DAC)
        │
        └──► Analyser & TransientWorklet Tap (Pre-DSP or Post-DSP) -> Visualizers
```

### Hard Feedback-Loop Output-Sink & Anti-Double-Monitoring Interlock

Routing `CABLE Output` back into `CABLE Input` (or an empty default sink while Windows default output is pointed at `CABLE Input`) causes an instant runaway acoustic howl. Sonora enforces a hard interlock via `validateOutputSinkForCapture` and `selectSafePhysicalOutputSink` (`app/renderer/inline-dsp-engine.js`) plus `isSpeakerOutputPermitted()` (`app/renderer/audio-engine.js`):

- **Blocked when `bridgeActive: true` (or capturing `CABLE Output`):**
  - `CABLE Input (VB-Audio Virtual Cable)`
  - `VB-Audio Virtual Cable`
  - Empty default sink ID/label (`''`)
- **Accepted:** Physical hardware render endpoints only (e.g., `Speakers (Realtek(R) Audio)`, `Headphones (USB DAC)`).
- **Anti-Double-Monitoring `VISUAL-ONLY` Mode:** All non-suppressed live inputs (Mic, Stereo Mix, What U Hear, Desktop/WASAPI System Loopback) automatically lock speaker monitor output to muted (`VISUAL-ONLY (SPEAKER MONITOR MUTED)` in `#dspSafetyBadge` and `#inlineDspStatusPill`), refusing `setInputMonitor(true)` and disconnecting `speakerGain`. Direct speaker output is permitted strictly for local `file` playback, unmuted `synth`/calibration signals, tab-suppressed captures (`suppressLocalAudioPlayback === true`), or verified VB-Cable inline inserts pointing to a validated physical DAC/speaker sink — with a click-free **`400 ms` linear fade-in ramp** on speaker connect.
- **Automatic Fallback:** `selectSafePhysicalOutputSink` enumerates outputs, skips every virtual bridge endpoint, and returns `{ safe: false }` (muting monitor output rather than howling) if only virtual cable outputs exist.

### Crash, Quit & Stale-Lock Speaker Auto-Restore

- **State Persistence:** `%APPDATA%\Sonora\audio-endpoint-sentinel.json` records `previousDefaultId`, `previousDefaultName`, `virtualRenderId`, and `active = true` **only after** `IPolicyConfig.SetDefaultEndpoint` succeeds for Console (`0`), Multimedia (`1`), and Communications (`2`) roles.
- **x64 COM Memory Safety (`app/audio-router/win-audio-router.ps1`):** Declares `[StructLayout(LayoutKind.Explicit, Size = 24)]` on `PropVariant`, invokes `ole32.dll` `PropVariantClear`, and matches symmetric bridge endpoints.
- **Startup & Shutdown Restore (`app/desktop/main.cjs`):** Runs stale-lock recovery on startup and synchronous `restoreWinAudioSync()` on shutdown signals and `--restore-audio` CLI invocation.

### Windows VB-Cable Installer Hardening & EV Authenticode Verification

- **Line Endings & `.gitattributes`:** `.gitattributes` enforces `eol=crlf` for `*.bat`, `*.cmd`, and `*.ps1`.
- **PowerShell Installer (`app/audio-router/install-virtual-driver.ps1`):** Uses TLS 1.2 (guarded TLS 1.3), `winget` install first with HTTPS ZIP extraction fallback, and enforces `Test-VbAudioAuthenticodeSignature`.

---

## 2. Acoustic Reverb Worklet, Bit-Transparent Mastering DSP, Crossfeed & Calibration Engine

`app/renderer/acoustic-reverb-worklet.js` (`'sonora-acoustic-reverb'`), `app/renderer/mastering-dsp-worklet.js` (`'sonora-mastering-dsp'`), and `app/renderer/inline-dsp-engine.js` deliver a **zero-noise, native-rate (`44.1 / 48 / 96 kHz`), zero-allocation `Float64` real-time WebAudio DSP engine** with cold-boot **`SOURCE DIRECT (DRY)`** safety (`sonora.restoreDspOnLaunch = false` by default). User-loaded custom `.wav` IRs (`soundfield === 'custom'`) are Parseval L2-normalized (`app/renderer/ir-loader.js`) and routed exclusively through `ConvolverNode` (`normalize = false`) / radix-2 `fftConvolveTrueStereo`.

### Signal Chain Stages

| Stage | Node / Algorithm | Specification |
| :--- | :--- | :--- |
| **Input Gain & Cold-Boot Sanitizer** | `GainNode` + `app.js` boot guard | Always boots **`SOURCE DIRECT (DRY)`** (`soundfield = 'bypass'`, flat EQ, DSP off, stale `'hall'` purged) unless `sonora.restoreDspOnLaunch` is explicitly enabled |
| **10-Band ISO Graphic EQ** | `MasteringDspKernel` (`Float64Array` DF2T) | `[31.25, 62.5, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]` Hz, `±12 dB`, `Q 1.414` (bypassed cleanly at `0 dB` for bit-exact unity) |
| **4-Band Parametric Mastering EQ** | `MasteringDspKernel` (`Float64Array` DF2T) | Low Shelf (`80 Hz`), Low-Mid Peak (`320 Hz`), High-Mid Peak (`2.8 kHz`), High Shelf (`10 kHz`) |
| **DBFB (Clean Linear Dynamic Bass)** | RMS-detector-controlled pole-anchored `Float64` 2nd-order resonant low-shelf | Zero `Math.tanh` distortion (`THD < 0.002%` / `-94 dB`); `fc = 56 Hz` default, `Q = 0.76`, 3-stage cascaded `220 ms` mean-square smoother, up to `+6.0 dB` below `-15 dBFS` tapering smoothly to `0 dB` at `-6 dBFS` |
| **DSEE Air** | High-shelf harmonic lift | `10.5 kHz` highshelf (`+3.8 dB`) restoring compressed digital air |
| **Tape Drive & Delay** | Optional waveshaper + stereo feedback delay | Default `0` (strictly bypassed when inactive; `sonora.tapeDrive`, `sonora.delayMix`, `sonora.delayTime`) |
| **Acoustic Reverb Worklet (`sonora-acoustic-reverb`)** | `app/renderer/acoustic-reverb-worklet.js` (`AcousticReverbKernel`) | Wet-send `115 Hz` Butterworth HPF + `65 Hz` sub-cut (`>= 6 dB` attenuation `< 90 Hz`) + preset LP -> power-of-two pre-delay -> **Moorer 18-tap 3D discrete ER** (9L + 9R asymmetric offsets + decorrelated lateral cross-feed + per-tap wall absorption) -> **4-stage cascaded allpass diffusers** (`g = [0.70, 0.70, 0.625, 0.625]`) -> **`8×8` Sylvester-Hadamard FDN** with cubic Hermite quadrature LFO modulation (`0.21–0.47 Hz`, `<= 0.0142%` pitch drift) & closed-form **Jot 3-band `T60(f)` damping** + Parseval loudness-matched wet/dry scaling (`±0.4 dB`) + `350 ms` activation ramp |
| **M/S Width Matrix** | Mid/Side encoder-decoder | Variable stereo image width (`sonora.stereoWidth`, bypassed at `1.0`) |
| **Binaural Headphone Crossfeed** | Zero-alloc `Float64` Bauer/Meier fractional delay + `700 Hz` head-shadow LP + `180 Hz` bass-conservation shelf | `CROSSFEED_MODES`: `'off'` (bit-exact unity), `'monitors-60'` (`300 µs`, `gCross=0.30`), `'nearfield-45'` (`260 µs`, `gCross=0.22`); synced with MIDI `CC 69`, `#tcCrossfeedPills`, Pop-Out Console, and `hw-sony-909es-stack` |
| **2× Oversampled Soft-Knee True-Peak Limiter** | `MasteringDspKernel` (`1.5ms` ring buffer) | Default ceiling **`-0.2 dBFS` (`0.977237`)** (`sonora.limiterCeiling`); strict linear unity passthrough (`y = x`, `THD+N < -100 dB`) inside `-0.50 dBFS` knee, engaging 2× polyphase soft-knee clamp only above knee |
| **A/B Dry & `Shift+B` Panic Bypass** | Delay-matched dry ring buffer + `#dspSafetyBadge` | `A` toggles click-free unity A/B compare; **`Shift+B`** (or clicking `#dspSafetyBadge`) resets Soundfield, EQ, DBFB, DSEE, Dynamics, Crossfeed & FX straight to `SOURCE DIRECT (DRY)` |
| **Acoustic Calibration Generator** | `app/renderer/calibration-generator.js` | 4 loop-ready lab signals (`pink-20dbfs`, `sweep-20-20k`, `tone-1k-14lufs`, `phase-polarity-pulse`), hard-clamped `<= -12.0 dBFS` (`0.251189`) |
| **Analyser Tap** | Selectable `pre` / `post` bus (`sonora.analyserTapPos`) | Feeds `audioMotion`, custom FFT analysers, `AudioBallisticsDriver`, and `128`-sample `TransientWorklet` |

### Sony Soundfield Modes (`ACOUSTIC_REVERB_PRESETS` & `SOUNDFIELD_PRESETS`)

| Mode ID | Display Name | `T60` / Pre-Delay / Default Wet | Acoustic Character | Legacy Alias |
| :--- | :--- | :--- | :--- | :--- |
| `off` | **Direct (Bypass)** | `0.00s` / `0ms` / `0%` | Bit-exact uncolored linear studio path (tank sleeps `< 1e-12`) | `bypass`, `direct`, `none` |
| `hall` | **Concert Hall** | `1.85s` / `24ms` / `16%` | Wide lateral reflections, `7.8 kHz` air absorption & modulated FDN tail | — |
| `opera` | **Opera House** | `1.32s` / `18ms` / `14%` | Tiered horseshoe balcony reflection cluster & vocal intimacy | — |
| `church` | **Cathedral / Church** | `3.15s` / `36ms` / `20%` | Vaulted stone acoustic with warm controlled modal bloom (`church > hall`) | `cathedral` |
| `jazz` | **Jazz Club** | `0.68s` / `11ms` / `13%` | Intimate wood-and-velvet room with crisp early reflections | `club` |
| `stadium` | **Stadium / Arena** | `2.05s` / `42ms` / `15%` | Open-air arena slapback cluster & expansive width | `arena` |
| `studio` | **Live Studio** | `0.42s` / `8ms` / `11%` | Treated recording room bounce & tight stereo punch | `live`, `stage`, `plate`, `room` |

### Interactive On-Deck Hardware Controls

Surviving photoreal Sony ES & Car Audio decks expose clickable, zero-GC faceplate hit-boxes wired bi-directionally to `InlineDspEngine` (and usable inside both primary stage and **Dual-Stage Split Cockpit** companion pane):

| Preset ID | Hardware Deck | Module | Interactive Controls |
| :--- | :--- | :--- | :--- |
| `hw-sony-909es-stack` | **Sony 909ES / SEQ-333ES Stack** | `app/renderer/heritage-dsp-decks.js` | Twin-chassis VFD stack: 14-band stereo spectrum, 5 draggable `eqBandDrag` nodes (`setEqBand`), motorized volume knob, `HALL`, `OPERA`, `CHURCH`, `JAZZ`, `STADIUM`, `DBFB`, `CROSSFEED` (`toggleCrossfeed`), `SOURCE DIRECT / BYPASS` |
| `hw-sony-str-d2020` | **Sony STR-D2020 VFD Control Center** | `app/renderer/heritage-dsp-decks.js` | `HALL`, `JAZZ`, `STADIUM`, `SURROUND`, `DBFB`, `AIR HX`, `CAL EQ`, `A/B DRY`, `BYPASS`, motorized `MASTER VOLUME` knob |
| `hw-ta-e2000` | **Sony TA-E2000 Digital Preamp** | `app/renderer/sony-decks.js` | `HALL`, `OPERA`, `CHURCH`, `JAZZ`, `STADIUM`, `LIVE`, `STUDIO`, `DBFB`, `AIR HX`, `BYPASS`, `DISPLAY` |
| `hw-ta-e9000` | **Sony TA-E9000 Reference Preamp** | `app/renderer/sony-decks.js` | `HALL`, `OPERA`, `CHURCH`, `JAZZ`, `STADIUM`, `LIVE`, `STUDIO`, `BYPASS`, `DBFB`, `AIR HX`, `DISPLAY`, `PLAY / ‖` |
| `hw-str-av850` | **Sony STR-AV850 VFD Receiver** | `app/renderer/sony-decks.js` | 3×4 Soundfield & DSP matrix (`HALL`, `OPERA`, `CHURCH`, `JAZZ`, `STADIUM`, `STUDIO`, `LIVE`, `DIRECT`, `DBFB`, `AIR HX`, `BYPASS`, `MODE`) |
| `hw-tc-k950` / `hw-mds-jb940` | **TC-K950ES / MDS-JB940** | `app/renderer/sony-decks.js` | `DBFB`, `AIR HX`, `HALL`, `OPERA`, `JAZZ`, `STUDIO`, `BYPASS` |
| `car-alpine-7909-jubilee` | **Alpine 7909 30th Anniversary Reference** | `app/renderer/car-audio-decks.js` | Chicklets `1–6` (`recallStudioScene` `0–5`), `B.BOOST`, `HALL`, `JAZZ`, `BYPASS/DIRECT`, `PLAY`, `DIM`, rotary volume |
| `car-sony-xe744` / `car-sony-mobile-es` | **Sony XE-744 / XAV-9500ES** | `app/renderer/car-audio-decks.js` | `HALL`, `OPERA`, `CHURCH`, `JAZZ`, `STADIUM`, `STUDIO`, `DBFB`, `BYPASS`, live EQ & volume controls |
| `car-nakamichi-cd700` / `car-pioneer-p99rs` | **Nakamichi CD-700II / Pioneer DEX-P99RS** | `app/renderer/car-audio-decks.js` | `DBFB`, `HALL`, `OPERA`, `JAZZ`, `STADIUM`, `STUDIO`, `BYPASS`, bi-directional EQ |
| `spec-mastering-rta64` | **64-Band ISO Mastering Spectrum & RTA** | `app/renderer/lab-spectrometer-suite.js` | Frameless full-viewport 1/6-oct analyzer, gravity peak-hold caps, transient crests, wet-obsidian reflection tinted by Color Tray accent |
| `spec-rtsa-dpx` | **TEKTRONIX RSA5126B (Protected)** | `app/renderer/lab-spectrometer-suite.js` | `512×256` Real-Time DPX Digital Phosphor persistence matrix + `512×180` scrolling spectrogram waterfall + Max-Hold/Avg |

---

## 3. 3-Engine Visual Control Parity Matrix

Every visual control surfaces an explicit applicability badge when not active on the current render engine, preventing silent no-ops across Sonora's three engines:

| Visual / Stage Control | `cinema3d` (Three.js HDR) | `webgl2` (GLSL 5K) | `hardware` (2D Canvas Decks) | UI Badge / Scope |
| :--- | :---: | :---: | :---: | :--- |
| **Render Profile** (`sonora.renderProfile`) | `reference-unleashed` / `ci-software` | Yes | Full DPR (`<= 4`) | Defaults to `reference-unleashed` on physical GPUs |
| **Adaptive Governor** (`sonora.adaptiveGovernor`) | Opt-in (`Off` default) | Opt-in | N/A | Locked off in `reference-unleashed` |
| **Dual-Stage Split Cockpit** (`Shift+D`) | Primary stage | Primary stage | Companion stage (8 flagship decks) | `50%–75%` resizable divider |
| **Async Shader Prewarm** (`KHR_parallel_shader_compile`) | Idle background warm-up | N/A | N/A | Auto-skipped on SwiftShader unless forced |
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
| **System & Audio Diagnostics** (`Shift+I`) | Yes | Yes | Yes | Native `<dialog>` telemetry snapshot |
| **Live FPS / GPU Monitor** (`Shift+G`) | Yes | Yes | Yes | Zero-GC 4 Hz micro-pill |
| **Local 5K GPU Benchmark** (`?bench=gpu`) | Yes | Yes | Yes | Hardware sweep & calibration export |
| **Ambient Chromatic Orbs** (`O`) | Dark-room `0.28×` auto-dim | Dark-room `0.28×` auto-dim | Full intensity (`96` dots at 32:9) | AudioMotion / 2D / WebGL2 |
| **Global DSP Rack** (`soothe`, `adaptiveQ`, `autoGain`, `surfPitch`, `analyserTapPos`, `crossfeedMode`) | Yes | Yes | Yes | Global Audio Chain (independent of `proq` preset) |

---

## 4. Keyboard Shortcut Reference (`KEYBOARD_SHORTCUT_REGISTRY`)

All keyboard bindings are centralized in `app/renderer/shortcut-registry.js` (`KEYBOARD_SHORTCUT_REGISTRY`), rendered dynamically into the `?` Shortcuts modal (`#keysGrid`), and guarded against editable inputs, modifiers, and open palettes.

| Combo | Action | Context |
| :--- | :--- | :--- |
| `[ / ArrowLeft` | Previous visual preset (`[` or `ArrowLeft`) | Global |
| `] / ArrowRight` | Next visual preset (`]` or `ArrowRight`) | Global |
| `Shift+R` | Randomize / shuffle active visual preset | Global |
| `R` | Reset 3D StudioCameraRig orbit, pan, and zoom to centered home pose | Global |
| `D` | Toggle Auto-Drift slideshow | Global |
| `1–9` | Select presets 1–9 directly | Global |
| `Alt+1–8` | Recall Studio Showcase Scenes 1–8 (preset, EQ, Soundfield, Crossfeed, AutoEQ, rig & tint) | Global |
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
| `Shift+B` | Panic Bypass / Source Direct — instant reset of Soundfield, EQ, DBFB, DSEE, Dynamics & FX to dry Source Direct | Global |
| `B` | Toggle DBFB clean linear dynamic low-shelf contour (`+6.0 dB` max) | Global |
| `Q` | Open / close Audio Input, Capture & Virtual DSP Bridge Hub | Global |
| `H` | Show / hide Hardware Deck Faceplate controls | Global |
| `Space` | Play / pause audio file, live capture, or built-in test signal | Global |
| `X` | Freeze / unfreeze spectrum reference | Global |
| `C` | Toggle Stage Color Tint Tray | Global |
| `L` | Cycle UI Theme (`dark`, `light`, `aero-dark`, `aero-light`, `vista-glass`, `win8-metro`, `sevastopol-amber`, `pipboy-phos`) | Global |
| `O` | Toggle Ambient Chromatic Orbs backdrop | Global |
| `Shift+L` | Toggle Universal Dynamics & Stage Lighting drawer | Global |
| `Shift+D` | Toggle Dual-Stage Split Cockpit (primary stage + interactive companion deck) | Global |
| `Shift+I` | Open System & Audio Pipeline Diagnostics (`<dialog id="systemHealthModal">`) | Global |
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
| `sonora.calEqBypass` | `app.js` / `audio-engine.js` | `true` | Independent AutoEQ calibration bank bypass (preserves user EQ & loaded profile) |
| `sonora.calEqProfile` | `app.js` / `audio-engine.js` | `null` | Persisted AutoEQ headphone/room calibration profile (`{ id, name, text }`) |
| `sonora.captureLoopSec` | `app.js` | `0` | WebM capture duration (`0` = continuous, `4` = 4s loop, `8` = 8s loop) |
| `sonora.chainSnapshots` | `app.js` | `DEFAULT_SNAPSHOTS` | Saved DSP mastering chain A/B/C/D snapshots |
| `sonora.colorTintHex` | `app.js` | `''` / `null` | Active Stage Color Tint hex color |
| `sonora.colorTintStrength` | `app.js` | `0.42` | Active Stage Color Tint blend strength (`0..0.85`) |
| `sonora.crossfeedMode` | `app.js` / `audio-engine.js` | `'off'` | Binaural headphone crossfeed profile (`'off'`, `'monitors-60'`, `'nearfield-45'`) |
| `sonora.dbfb` | `app.js` | `false` | Sony DBFB clean linear dynamic low-shelf enabled state |
| `sonora.dbfbAmount` | `app.js` / `mastering-dsp-worklet.js` | `1.0` | Sony DBFB linear dynamic bass contour intensity (`0..1`, max `+6.0 dB`) |
| `sonora.dbfbFreq` | `app.js` / `inline-dsp-engine.js` | `56` | Sony DBFB center frequency (`56 Hz` default) |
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
| `sonora.limiterCeiling` | `app.js` | `-0.2` | Mastering limiter ceiling in dBFS (`-36..-0.2`) |
| `sonora.limiterMakeup` | `app.js` | `false` | Limiter automatic loudness makeup toggle |
| `sonora.liveProcessTab` | `app.js` | `true` | Live DSP tab routing preference |
| `sonora.loupe` | `app.js` | `true` | Interactive hover frequency/dB loupe crosshair |
| `sonora.lufsMode` | `app.js` | `'S'` | Loudness meter window mode (`M` / `S` / `I`) |
| `sonora.midiMap` | `app.js` | `null` | Persisted Web MIDI CC learn bindings (`35` targets incl. `crossfeed` on `CC 69` and `macro1..macro4` on `CC 46–49`) |
| `sonora.monitor` | `app.js` | `'stereo'` | Stereo monitoring mode (`stereo`, `mid`, `side`, `mono`) |
| `sonora.outputSinkId` | `app.js` | `''` | Selected physical WebAudio `setSinkId` output device ID |
| `sonora.overrides` | `app.js` | `{}` | Per-preset user visual/gradient/color overrides |
| `sonora.parametricEq4` | `app.js` / `mastering-dsp-worklet.js` | `PARAMETRIC_DEFAULT_BANDS` | 4-band mastering parametric EQ (`freq`, `gainDb`, `q`) |
| `sonora.peakCallouts` | `app.js` | `true` | Peak frequency readout badges on spectrum overlay |
| `sonora.perfHud` | `app.js` | `false` | Detailed FPS/GPU/draw-call HUD (`P`) visibility |
| `sonora.preset` | `app.js` | `'cin3d-kinetic-curl-accelerator'` | Active preset ID (legacy key migrated to `sonora.studioState.v2`) |
| `sonora.presetMacros` | `app.js` / `preset-macros.js` | `{}` | Persisted per-preset visual macro values across all `14` macro-enabled scenes & Studio Scenes |
| `sonora.proqMs` | `app.js` | `false` | Mid/Side dual-trace overlay toggle |
| `sonora.proqNorm` | `app.js` | `false` | Normalized spectrum display toggle |
| `sonora.recents` | `app.js` | `[]` | Recently launched preset IDs |
| `sonora.refQueueRepeat` | `app.js` / `reference-track-player.js` | `'off'` | Reference Track queue repeat mode (`'off'`, `'all'`, `'one'`) |
| `sonora.refQueueShuffle` | `app.js` / `reference-track-player.js` | `false` | Reference Track queue shuffle toggle |
| `sonora.refTarget` | `app.js` | `'off'` | Reference tonal target overlay curve |
| `sonora.renderProfile` | `app.js` / `cinema-engine.js` | `'reference-unleashed'` | Active render profile (`reference-unleashed` vs `ci-software`) |
| `sonora.restoreDspOnLaunch` | `app.js` / `audio-engine.js` | `false` | Opt-in toggle to restore persisted DSP/Soundfield settings on launch (`false` enforces cold-boot `SOURCE DIRECT (DRY)`) |
| `sonora.roomSize` | `app.js` | `0.5` | Sony Soundfield virtual chamber size (`0..1`) |
| `sonora.sfDecayScale` | `app.js` / `inline-dsp-engine.js` | `1.0` | Acoustic FDN decay time multiplier |
| `sonora.sfEarlyLate` | `app.js` / `inline-dsp-engine.js` | `0.46` | Acoustic early-reflection vs late-tail balance |
| `sonora.sfHfDamping` | `app.js` / `inline-dsp-engine.js` | `0.48` | Acoustic wall air-absorption HF damping |
| `sonora.sfPreDelayMs` | `app.js` / `inline-dsp-engine.js` | `null` | Custom acoustic stage pre-delay override (ms) |
| `sonora.showEqLine` | `app.js` | `true` | Legacy built-in EQ visibility flag |
| `sonora.showFreqZones` | `app.js` | `true` | Frequency band region labels (Sub/Bass/Mid/High) |
| `sonora.smtcAutoTint` | `app.js` | `false` | Auto-match Stage Color Tint to Windows 11 SMTC album art dominant hex |
| `sonora.sonyControls` | `app.js` | `true` | Legacy alias for `sonora.deckControls` |
| `sonora.sootheDepth` | `app.js` | `0` | Dynamic resonance suppressor depth |
| `sonora.soundfield` | `app.js` | `'bypass'` | Active Sony Soundfield mode (`bypass`/`off`, `hall`, `opera`, `church`, `jazz`, `stadium`, `studio`, `custom`) |
| `sonora.soundfieldMix` | `app.js` | `0.16` | Sony Soundfield wet/dry reverb blend |
| `sonora.spectrumTilt` | `app.js` | `3.0` | Analyzer display slope tilt (dB/oct) |
| `sonora.splitCockpitCompanion` | `app.js` / `ultrawide-cockpit.js` | `'hw-sony-909es-stack'` | Docked companion hardware deck or analyzer preset ID |
| `sonora.splitCockpitEnabled` | `app.js` / `ultrawide-cockpit.js` | `false` | Dual-Stage Split Cockpit (`Shift+D`) open state |
| `sonora.splitCockpitRatio` | `app.js` / `ultrawide-cockpit.js` | `0.64` | Split Cockpit primary stage width fraction (`0.50..0.75`) |
| `sonora.stageBloom` | `app.js` | `1.0` | Optical highlight bloom multiplier (`0..2.0`) |
| `sonora.stageExp` | `app.js` | `1.0` | Stage HDR exposure multiplier (`0.4..2.0`) |
| `sonora.setlistDirectorBars` | `app.js` | `off` | Bar-Quantized Setlist Director interval (`off`, `8`, `16`, `32` bars) |
| `sonora.stereoWidth` | `app.js` | `1.0` | M/S stereo width multiplier (`0.0..1.8`) |
| `sonora.studioScenesBank` | `app.js` | `STUDIO_FACTORY_SCENES` | Persisted 8-slot Studio Showcase Scenes bank (`Alt+1–8`, retuned `±2.5 dB`, `0.12–0.20` wet, `-0.2 dBFS`) |
| `sonora.studioState.v2` | `app.js` | `STUDIO_STATE_DEFAULTS` | Versioned v2 studio state blob (`presetId`, `colorTintHex`, `colorTintStrength`, `eqMode`, `exposure`, `bloom`) |
| `sonora.surfPitch` | `app.js` | `false` | Pitch-tracking dynamic EQ band surfing toggle |
| `sonora.tapeDrive` | `app.js` | `0` | Analog tape saturation drive |
| `sonora.targetFps` | `app.js` | `0` | Manual frame-rate cap (`0` = display native Hz) |
| `sonora.theme` | `app.js` | `'dark'` | Active UI shell theme ID |
| `sonora.ui` | `app.js` | `'studio'` | Active workspace layout (`studio`, `console`, `meters`, `minimal`) |
| `sonora.uncappedFps` | `app.js` | `false` | Uncapped FPS preference (desktop relaunch switch) |
| `sonora.userPresets` | `app.js` | `[]` | User-saved custom visual presets |
| `sonora.volume` | `app.js` | `0.85` | Master output volume (`0..1`) |
| `sonora.profileSchemaVersion` | `profile-migration.js` | `7` | Schema version stamp for storage migration and corruption healing |
| `sonora.shortcutOverrides` | `shortcut-registry.js` / `app.js` | `{}` | User-customized keyboard shortcut bindings with collision protection |
| `sonora.dynamicEq` | `app.js` / `audio-engine.js` | `{ enabled: false, bands: [...] }` | 3-band Dynamic Mastering EQ threshold/range settings |
| `sonora.roomEqProfile` | `app.js` / `room-eq-loader.js` | `null` | Orthogonal 12-biquad Nyquist-decramped REW / APO / JSON Room EQ profile |
| `sonora.sinkCalibrations` | `room-eq-loader.js` / `audio-engine.js` | `{}` | Per-output-device AutoEQ + Room EQ + Crossfeed + Dynamic EQ calibration recall map |
| `sonora.hudAutoHideSec` | `app.js` | `0` | Custom HUD auto-hide inactivity timer (`0` = pinned/off, `3`, `8`, `15` s) |
| `sonora.backdropDensity` | `app.js` / `ambient-backdrop.js` | `1.0` | Floating-dot ambient backdrop density multiplier (`0..2.0`) |
| `sonora.backdropOpacity` | `app.js` / `ambient-backdrop.js` | `1.0` | Floating-dot ambient backdrop opacity multiplier (`0..1.0`) |
| `sonora.ballisticsCustom` | `app.js` / `audio-ballistics.js` | `{ attackSpeed: 1, releaseDecay: 1, peakHoldHangMs: 120, transientSnapGain: 1 }` | User-tuned attack speed, release decay, peak-hold hang (ms), and transient snap gain |
| `sonora.vfdThemeOverrides` | `preset-sdk.js` / `vfd-optics-kit.js` | `{}` | Per-deck VFD phosphor theme and chassis finish overrides |
| `sonora.presetOpticalOverrides` | `preset-sdk.js` / `preset-studio.js` | `{}` | Per-preset optical grading overrides (exposure, bloom, contrast, reactivity, VFD theme, macros) |
| `sonora_v8_dynamics_tuner` | `dynamics-tuner.js` | — | Legacy migration key read when `sonora.dynamicsTuner` is absent |

---

## 6. Verification Suites & Build Commands

- **Build & Lint:** `npm run build` (clean, uncompressed native inline HTML/CSS/JS `sonora-standalone.html` — zero Base64 gzip wrappers, zero GLSL stripping, zero byte-size caps), `npm run lint` (`scripts/syntax-check.mjs`).
- **Verification Suites:**
  - `scripts/phase12-acoustic-quality.test.mjs` — Cold-boot `SOURCE DIRECT (DRY)` Chromium test with legacy v9.0.0 pre-seeded `localStorage` + `Shift+B` panic bypass, `MasteringDspKernel` THD+N (`< -100 dB` flat / `< -94 dB` DBFB), `AcousticReverbKernel` Moorer/Hadamard echo density (`> 2000/s`), Jot `T60(f)` HF damping & `< 90 Hz` sub-cut, and wet/dry loudness parity (`±0.4 dB`).
  - `scripts/phase11-foundation.test.mjs` — Harmonic CQT 84-semitone resonator accuracy (`C2`, `E2`, `A4`), 16-band stereo azimuth, HPSS, Dynamic EQ, REW Nyquist-decramped Room EQ, 2× polyphase clipper, GLSL stdlib & PBR kit, Planar Reflection mirror clamping, VFD Optics Kit, public `Shift+A` Preset Studio & SDK, profile migration/healing, hotkey conflict protection, 4 new SDK flagships (56-preset catalog), Smart Dropzone, and headless Chromium visual/soak verification.
  - `scripts/phase10-rc.test.mjs` — Binaural Crossfeed acoustics & bit-exact bypass, Calibration Signal `-12 dBFS` clamp & pink slope, `ReferenceTrackPlayer` multi-track queue & `A–B` loop wrap, macro engine, stationary lock & non-NaN renders on `cin3d-ikeda-test-pattern` / `cin3d-henke-equation-manifold` / `cin3d-vogel-sonic-sculpture` / `hw-sony-909es-stack`, plus headless Chromium `5120×1440` Split Cockpit live click dispatch, System Health (`Shift+I`), queue/A-B UI, and `390px–5120px` overflow checks.
  - `scripts/windows-installer.test.mjs`, `scripts/desktop-packaging.test.mjs`, `scripts/inline-dsp-audio.test.mjs`, `scripts/phase9-masterplan.test.mjs`, `scripts/phase8-showcase.test.mjs`, and `scripts/feature-registry.test.mjs`.
- **Full Suite:** `npm test` (`node --test scripts/*.test.mjs`) and `node scripts/verify-visuals.mjs`.

---

## 7. Native Windows 11 Desktop Suite & Installer (Phase 6–12)

Sonora ships as a native Windows 11 Electron x64 desktop suite (`app/desktop/main.cjs`, `app/desktop/preload.cjs`, `app/desktop/session-resilience.cjs`, `app/desktop/windows-audio-endpoints.cjs`) with zero browser launchers and zero legacy `.bat` scripts:

- **Distributables (`electron-builder.yml` — `compression: normal`, `electronLanguages: ["en-US"]`, strict runtime `files:` whitelist):**
  - **`Sonora-Setup-9.2.0-x64.exe`** — Single-pass per-user NSIS installer (`oneClick: false`, configurable install directory, Desktop & Start Menu shortcuts, 7-resolution `build/icon.ico`, `asarUnpack: ["app/audio-router/**/*"]`).
  - **`dist/win-unpacked/Sonora.exe`** — Fast unpacked x64 desktop executable (`npm run dist:win:fast` / `Build-Sonora-Installer.cmd --fast`).
  - **`Sonora-Portable-9.2.0-x64.exe`** — Optional self-contained x64 portable executable (`npm run dist:win:portable`).
- **Custom 7-Resolution Icon (`scripts/generate-desktop-assets.mjs` -> `build/icon.ico`):** Pure Node.js `4×4` supersampled rasterizer emitting `256×256` 32-bit RGBA PNG + `128, 64, 48, 32, 24, 16` 32-bit BGRA DIB payloads.
- **System Diagnostics IPC (`sonora:get-system-diagnostics`):** Read-only Electron handler exposed via `window.sonoraDesktop.getSystemDiagnostics()` powering the native `<dialog id="systemHealthModal">` (`Shift+I`).
- **Session Resilience (`app/desktop/session-resilience.cjs`):** `powerMonitor` suspend/resume/lock/unlock and GPU crash/reset IPC recovery (`sonora:power-state`, `sonora:gpu-process-reset`), safe USB-DAC hot-plug monitoring, and renderer WebGL recovery.
- **Frameless Windows 11 Chrome & Snap Layouts:** `titleBarStyle: 'hidden'` + dynamic `titleBarOverlay` (`height: 46`).
- **System Tray Background Speaker-DSP Mode:** `closeToTray` pauses visuals (`ambientBackdrop.setSystemTrayPaused(true)`) while keeping WebAudio DSP and `setSinkId` live.
- **Crash-Safe Endpoint Sentinel & `--restore-audio` Uninstall Hook:** Atomic `%APPDATA%\Sonora\audio-endpoint-sentinel.json` + `build/installer.nsh` invoking `"$INSTDIR\Sonora.exe" --restore-audio`.
- **Pure-CRLF `.cmd` Launchers & Automated CI Builds:**
  - **`Build-Sonora-Installer.cmd`** — Fast single-pass builder (`Sonora v9.2.0 - Windows 11 Desktop Suite Builder`) with smart dependency skip (skips `npm install` when `electron.exe` and `electron-builder.cmd` are already installed), `--fast` (unpacked `dist\win-unpacked\Sonora.exe`), `--reinstall` (forces clean `npm install`), and `--no-pause` flags; builds `Sonora-Setup-9.2.0-x64.exe` with `compression: normal` and `electronLanguages: ["en-US"]`.
  - **`Install-Audio-Driver.cmd`** — Locates `install-virtual-driver.ps1` across dev and unpacked ASAR layouts and runs signed VB-Cable setup.
  - **`.github/workflows/windows-desktop.yml`** — Builds, lints, tests, runs `verify-visuals.mjs`, packages x64 targets on `windows-latest`, and publishes GitHub Releases on `v*` tags.

---

## 8. Phase 11–12 — Flagship Platform, Acoustic Worklet, Room EQ & Public Preset Studio

- **Public Preset Studio (`Shift+A` / topbar `Studio` button):** Open to every user with zero hidden flags (`app/renderer/preset-studio.js` + `app/renderer/preset-sdk.js`). Three tabs: Customize & Variant, Shader Workshop (`#include <sonora/...>` live compiler with line-mapped diagnostics), and Share & Optics (`.sonora-preset.json` export/import + Optical Balance Meter).
- **84-Semitone Harmonic CQT & 16-Band Azimuth (`app/renderer/harmonic-cqt-worklet.js`):** Stereo 2-stage cascaded complex damped resonator bank (`C1`..`B7`), HPSS harmonic vs percussive energy separation, M/S width & azimuth `[-1, +1]`, and custom ballistics scaling (`attackSpeed`, `releaseDecay`, `peakHoldHangMs`, `transientSnapGain`).
- **3-Band Dynamic EQ, 12-Biquad Nyquist-Decramped Room EQ & 2× Polyphase Soft-Knee Clipper (`app/renderer/mastering-dsp-worklet.js`, `app/renderer/room-eq-loader.js`):** Orthogonal speaker/room correction coexisting simultaneously with headphone AutoEQ, REW `.txt`/APO/JSON parsing, and per-output-sink calibration recall (`sonora.sinkCalibrations`).
- **Phase 12 Audiophile Acoustic & Safety Architecture (`app/renderer/acoustic-reverb-worklet.js`, `app/renderer/app.js`):**
  - Zero-noise Moorer 18-tap ER + 4-stage cascaded allpass diffusers + `8×8` Hadamard FDN with closed-form Jot 3-band `T60(f)` damping and Parseval energy normalization.
  - Clean linear RMS-servo Sony `DBFB` (`< 0.002%` THD) + true bit-transparent flat path (`< -100 dB` THD+N).
  - Cold-boot `SOURCE DIRECT (DRY)` sanitizer (`sonora.restoreDspOnLaunch`), topbar `#dspSafetyBadge`, `Shift+B` Panic Bypass / Source Direct, and anti-double-monitoring `VISUAL-ONLY` interlock with `400 ms` fade-in ramp.
- **4 SDK Proof-of-Architecture Flagships (56-Preset Catalog):**
  - `hw-sony-str-d1011s` — Sony STR-D1011S Dolby Pro-Logic AV Receiver (`vfd-optics-kit.js` + `DeckPlateCache`).
  - `hw-sony-mhc-99es` — Sony 99ES Reference Mini-Component CQT Waterfall Deck (`notes84` + `azimuth16`).
  - `cin3d-cqt-harmonic-orrery` — CQT Harmonic Orrery (84-node quartz resonator spiral, 310 chord bridges, wet-obsidian mirror floor).
  - `cin3d-anisotropic-caustic-prism` — Anisotropic Caustic Prism (Cauchy dispersion flint prisms, collimated xenon beam, grooved baffles).
- **See [`docs/PRESET_SDK_AND_CUSTOMIZATION_GUIDE.md`](PRESET_SDK_AND_CUSTOMIZATION_GUIDE.md) for SDK and customization details.**
