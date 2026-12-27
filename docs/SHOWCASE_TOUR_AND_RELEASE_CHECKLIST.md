# Sonora 9.2.0 — Showcase Tour & Windows Release Checklist

Concise operator tour and release-gate checklist for the **56-preset all-active flagship catalog** (`23 cinema3d` + `9 webgl2` + `24 hardware`, `0` archive; 100% T3 physical fidelity) shipped from `kinetic-baseline` as a clean, native inline standalone build and Windows x64 Desktop Suite.

---

## 1. Curated 56-Preset Flagship Catalog

- **Total Active Presets**: `56` (`0` archive presets; single-source registry synced with `docs/UPGRADE_QUEUE.json` via `buildTierAuditReport()`)

### `cinema3d` (`21` — 3D HDR Flagships)

| Group | Preset ID | Showcase Notes |
| --- | --- | --- |
| **Phase 10 Sound-Art Masterworks** | `cin3d-ikeda-test-pattern` | Quantized 64-column monochrome binary barcode light monolith, pre-fold derivative AA, downbeat register strobes, `2560×1440` wet-obsidian mirror (`barcodeBitDensity`, `pulseVelocity`, `contrastClamp`). |
| | `cin3d-henke-equation-manifold` | `16,384` volumetric laser capsule micro-segments (`2,048` soft GL) tracing coupled Clifford-Lissajous differential manifolds inside Mie chamber haze (`harmonicRatioMorph`, `laserPersistence`, `chamberHaze`). |
| | `cin3d-vogel-sonic-sculpture` | Matte-black anodized tension frame, 64 electromagnetic micro-solenoid strikers, 64 damped 4-overtone specular titanium strings (`stringExcursion`, `overtoneModeOrder`, `dampingDecay`). |
| **Phase 9 Masterplan 5K Flagships** | `cin3d-skunkworks-mach-plume` | SR-71 black-titanium aft nacelle + 20 articulated petals, Prandtl-Meyer supersonic Mach shock diamonds, `65,536` ember sparks (`12,288` soft GL), Schlieren heat shimmer (`afterburnerThrust`, `nozzlePressureRatio`, `schlierenShimmer`). |
| | `cin3d-lozano-voice-array` | Semicircular rotunda of 64 xenon/LED voice-keyed searchlights, Mie-scattering volumetric haze beams, OLED dark-room retuned `2560×1440` wet-obsidian planar mirror floor (`atriumHazeDensity`, `beamApertureFocus`, `formantElevationSpan`). |
| **Signature 5K Environments** | `cin3d-hokusai-woodblock-crest` | Nocturnal *Bero-Ai* Prussian-blue & twilight *bokashi* carved woodblock relief (`printEdition` default `0.15`, blends to warm *washi* ivory at `1.0`), `65,536` foam particles (`12,288` soft GL), stationary Mt. Fuji framing. |
| | `cin3d-wyland-abyssal-caustics` | Deep cobalt reef canyon with 3-wavelength Jacobian caustics, `262,144` ping-pong curl-advected bioluminescent plankton (`16,384` soft GL), `24` instanced Fresnel medusa bells + 4 live macros. |
| | `cin3d-kurokawa-unfold-nebula` | Molecular-cloud star-formation cradle, concentric protostellar accretion rings & polar shockwaves, `196,608` blackbody-mapped particles (`32,768` soft GL), zero whiteout + 3 live macros. |
| | `cin3d-biophony-spectral-tapestry` | 3D scrolling stratified spectral-niche tapestry (`65,536` / `16,384` soft GL) over a `2560×1440` GLSL3 planar-reflected wet-obsidian stage floor + 3 live macros. |
| **Rebuilt & Highlighted Cinema 3D** | `cin3d-ferrofluid-crown` | Zero-copper rebuild: matte-black anodized obsidian aluminum + CNC brushed gunmetal titanium, neutral platinum softbox rims (`0%` copper/brass/amber pixels at neutral tint). |
| | `cin3d-vector-highway` | Grounded twilight **Horizon Highway**: solid micro-aggregate asphalt, retroreflective AA edge/center striping, dark basalt ridges, natural dusk Rayleigh/Mie sky (`4` draws, 3 live macros). |
| | `cin3d-chromesthesia-glass-harp` | Optical glass harp prism blades & caustic ribbons (stationary camera lock, `5` draws). |
| **Core Kinetic & Sound-Art** | `cin3d-supernova-pulsar` | Supernova shockwave & pulsar nebula remnant. |
| | `cin3d-sony-turntable` | Sony PS-X75 direct-drive studio turntable (`platterRpmMode`, `quartzStrobeGlow`, `plinthRimLight`). |
| | `cin3d-kinetic-curl-accelerator` | Pure-GPU kinetic curl particle accelerator (`524K`, 3 live macros). |
| | `cin3d-cymatic-ferrofluid-plate` | Ferrofluid & Chladni cymatic resonance plate (`modalFrequencyOrder`, `spikeExcursion`, `rimGrazing`). |
| | `cin3d-deepweb-laser-matrix` | Deep Web kinetic laser optical node matrix. |
| | `cin3d-ikeda-acoustic-pyro` | High-velocity acoustic spectrum & pyro plasma matrix. |
| | `cin3d-wellenwanne-caustics` | Wellenwanne LFO mercury wave basin caustics (`waveAmplitude`, `causticDispersion`, `transducerDrive`). |
| | `cin3d-xy-vector-oscilloscope` | XY vector Lissajous phosphor CRT beam. |
| | `cin3d-synchromy-light-organ` | Synchromy 64-band optical soundtrack light organ. |

### `webgl2` (`9` — GLSL 5K Shaders)

- **`topo-wireframe-valley`** — **Tactical Vector · 3D Terrain Mesh** (continuous 3D DEM & bathymetric survey: solid hidden-line occluded matte-obsidian relief, dual-scale hypsometric contour isolines with pre-fold AA, range-gated LiDAR sweep ring, stationary survey tripod).
- **`holo-voxel-ribbon`** — **Helix Strand Ribbon · Volumetric LED** (smooth `120 Hz` continuous `uTime` parallax background particles).
- `opt-monos-violet-surge`, `opt-prismatic-dichroic-ribbon`, `opt-orchid-dot-cascade`, `opt-glacial-cyan-matrix`, `opt-moire-interference-lattice`, `opt-neon-matrix-waterfall`, `opt-dichroic-diamond-quilt`.

### `hardware` (`22` — Decks, EQs & Lab Instruments)

- **Phase 10 Addition**:
  - **`hw-sony-909es-stack`** — **Sony 909ES / SEQ-333ES Bi-Component VFD Stack** (twin-chassis ES reference stack with `SEQ-333ES` 14-band stereo VFD spectrum & interactive 5-band EQ curve, plus lower `TA-F / SDP 909ES` integrated amp with motorized volume dial and `HALL`, `OPERA`, `CHURCH`, `JAZZ`, `STADIUM`, `DBFB`, `CROSSFEED`, `SOURCE DIRECT / BYPASS` actuators).
- **Phase 9 Additions**:
  - **`hw-sony-str-d2020`** — **Sony STR-D2020 · VFD Control Center** (charcoal-anodized receiver, hexagonal anode micro-mesh VFD + tungsten cathode filaments, motorized volume knob, clickable `HALL`/`JAZZ`/`STADIUM`/`SURROUND`/`DBFB`/`BYPASS`).
  - **`car-alpine-7909-jubilee`** — **Alpine 7909 · 30th Anniversary Reference** (single-DIN pull-out CD tuner, 6 backlit turquoise-emerald Chicklet preset buttons triggering Studio Scenes `1–6`).
  - **`spec-mastering-rta64`** — **64-Band ISO Mastering Spectrum & RTA** (frameless full-viewport 1/6-octave analyzer, gravity peak-hold caps, transient crests, wet-obsidian reflection tinted by active Color Tray accent).
- **Precision Lab Instruments**: `spec-rtsa-dpx` (**TEKTRONIX RSA5126B · Real-Time DPX RF**), `spec-vna-smith`, `spec-eye-diagram`, `lab-transfer-coherence`, `lab-r128-radar`.
- **Sony ES & Studio Hardware Decks**: `hw-ta-e2000`, `hw-ta-e9000`, `hw-str-av850`, `hw-tc-k950`, `hw-mds-jb940`, `hw-sony-sdp-ep9es`, `hw-sony-cdp-r10`, `meq-midside`.
- **Automotive Audio Head Units**: `car-sony-xe744`, `car-sony-xe8mk2`, `car-sony-mobile-es`, `car-nakamichi-cd700`, `car-pioneer-p99rs`.

---

## 2. Interactive Studio DSP & Showcase Tour

Walk through each feature live (audio playing or synthetic showcase signal active):

- [ ] **Dual-Stage 32:9 Split Cockpit (`Shift+D`)**:
  - Press `Shift+D` (or click **Split Cockpit** in the drawer) to pair the primary `cinema3d` stage with an interactive companion hardware deck (`hw-sony-909es-stack`, `spec-rtsa-dpx`, `lab-r128-radar`, etc.).
  - Drag the divider between `50%` and `75%` (or use `ArrowLeft`/`ArrowRight`), double-click to reset to `64%`, switch companion presets via `#splitCompanionSelect`, and click `HALL` / `CROSSFEED` directly on `#splitCompanionCanvas`.
- [ ] **Binaural Headphone Crossfeed (`#tcCrossfeedPills`, MIDI `CC 69`, `909ES` `CROSSFEED`)**:
  - Toggle `Off` / `60° Monitors` (`300 µs`) / `45° Nearfield` (`260 µs`) inside `#tuningConsole`, Pop-Out Console (`Shift+P`), or directly on `hw-sony-909es-stack`; confirm persistence in `sonora.crossfeedMode` and bit-exact unity bypass when `Off` or `A/B Dry`.
- [ ] **In-App System & Audio Diagnostics (`Shift+I`)**:
  - Press `Shift+I` to open the native `<dialog id="systemHealthModal">` displaying GPU renderer, render profile, `KHR_parallel_shader_compile` prewarm status, frame-time percentiles, audio latency, crossfeed state, and desktop bridge status. Verify **Refresh** and **Copy Diagnostics**, light-dismiss, and `Esc` close.
- [ ] **Built-In Acoustic Calibration Signal Generator (`#sourceModal` `#synthList`)**:
  - Trigger all 4 calibration quick-test cards (`pink-20dbfs`, `sweep-20-20k`, `tone-1k-14lufs`, `phase-polarity-pulse`) and confirm strict `<= -12 dBFS` peak ceiling across all modes.
- [ ] **Per-Preset Macro Knobs (`14` flagship scenes in `#tcPresetMacrosCard`) & MIDI `Macro 1–4` (`CC 46–49`)**:
  - Open any of the 14 macro-enabled scenes (including `cin3d-ikeda-test-pattern`, `cin3d-henke-equation-manifold`, `cin3d-vogel-sonic-sculpture`, `cin3d-wellenwanne-caustics`, `cin3d-cymatic-ferrofluid-plate`, `cin3d-sony-turntable`, `cin3d-biophony-spectral-tapestry`, `cin3d-kurokawa-unfold-nebula`).
  - Confirm `sonora.presetMacros` persists across reload, **Reset Macros** restores defaults, and MIDI Learn binds `macro1..macro4` cleanly.
  - On `cin3d-hokusai-woodblock-crest`, verify default `printEdition = 0.15` opens in Nocturnal *Bero-Ai* Prussian-blue twilight, and sliding toward `1.0` smoothly transitions to warm *washi* ivory paper.
- [ ] **Alpine 7909 Chicklets `1–6`, Sony 909ES Stack & STR-D2020 Faceplate**:
  - On `car-alpine-7909-jubilee`, click Chicklet buttons `1–6` and verify Studio Scenes `1–6` recall cleanly (including saved `presetMacros`).
  - On `hw-sony-909es-stack`, drag the 5 EQ nodes inside the `SEQ-333ES` VFD bay and click all 8 actuators (`HALL`, `OPERA`, `CHURCH`, `JAZZ`, `STADIUM`, `DBFB`, `CROSSFEED`, `SOURCE DIRECT / BYPASS`).
- [ ] **Local Lossless FLAC / WAV Multi-Track Queue & Sample-Accurate A–B Loop (`#refTrackPill`)**:
  - Drop multiple `.flac`, `.wav`, `.mp3`, `.ogg`, `.m4a`, or `.aac` files; confirm `#refTrackPill` shows `1/N` queue counter, Prev/Next, Shuffle, Repeat (`Off`/`All`/`One`), collapsible `#refQueuePopover`, and `A` / `B` / `×` loop markers drawn over `#refWaveCanvas`.
- [ ] **Quick 5K Snapshot (`Shift+V` / `S`) & Wet-Audio 60 FPS Video Loop Capture (`Ctrl+Shift+V`)**:
  - Press `S` or `Shift+V` to capture a clean chrome-hidden full-DPR PNG snapshot.
  - Press `Ctrl+Shift+V` (or click **Record Wet A/V** in the Settings drawer) to record 60 FPS canvas video muxed with live post-limiter wet DSP audio (`REC · WET DSP` timer pill + auto-stop loop selector).
- [ ] **Interactive Pro-Q `#tcEqCanvas`** (`Shift+E` inline or `Shift+P` Pop-Out Console):
  - Toggle cleanly between `5-Band Interactive` (`eq5`), `10-Band ISO` (`geq10`), and `4-Band Mastering PEQ` (`peq4`).
  - Drag frequency × gain, `Shift+Drag` / wheel for `Q`, double-click to reset, and verify clamped readout pill.
- [ ] **8 Studio Showcase Scenes (`Alt+1`..`Alt+8`) & Bar-Quantized Setlist Director**:
  - Confirm scenes recall preset, `presetMacros`, `crossfeedMode`, optional `splitCockpit`, color tint, EQ overlay, Soundfield, AutoEQ, and DBFB together; verify `8 / 16 / 32` bar director advances cleanly.
- [ ] **Dynamics & Stage Lighting Drawer (`Shift+L`)**:
  - Confirm `Shift+L` opens/closes Dynamics & Stage Lighting (rebound cleanly from `Shift+D`, which now toggles Split Cockpit).
- [ ] **11-Model Harman AutoEQ Reference Bank & Live Dual-FFT `lab-transfer-coherence`**:
  - Confirm each profile overlays dashed target curve on `#tcEqCanvas` and `A/B Dry` (`A`) flattens transfer response to `0.0 dB`, `0.0°`, and `1.00` coherence.

---

## 3. Secondary-Monitor Pop-Out Console (`Shift+P`) Checklist

- [ ] Press `Shift+P` with a secondary monitor attached; confirm Pop-Out Console opens centered on the secondary display with dark Windows 11 `titleBarOverlay` (`height: 42`).
- [ ] Cycle the studio UI theme (`L`); confirm `titleBarOverlay` colors stay synced across both windows with no errors.
- [ ] Confirm bidirectional DSP, Crossfeed, & macro sync (EQ drag, `crossfeedMode`, `presetMacros`, `A/B Dry`, Soundfield, AutoEQ) and live SMTC media updates between main and pop-out windows.
- [ ] Verify hot-plug recovery and clean teardown with zero zombie windows or processes.

---

## 4. Windows x64 Packaging & Uninstall (`--restore-audio`) Release Gate

Target artifacts (`version` `9.2.0` in `package.json` and `app/package.json`, built by `electron-builder.yml` with `compression: normal` and `electronLanguages: ["en-US"]`):

- **`dist/Sonora-Setup-9.2.0-x64.exe`** (single-pass NSIS installer; default `npm run dist:win` / `Build-Sonora-Installer.cmd`)
- **`dist/win-unpacked/Sonora.exe`** (fast unpacked desktop build; `npm run dist:win:fast` / `Build-Sonora-Installer.cmd --fast`)
- **`dist/Sonora-Portable-9.2.0-x64.exe`** (optional portable standalone executable; `npm run dist:win:portable`)
- **`dist/latest.yml`**

Verify before tagging `v9.2.0`:

- [ ] `electron-builder.yml` sets `compression: normal`, `electronLanguages: ["en-US"]`, omits `directories.app: .`, keeps `asarUnpack: ["app/audio-router/**/*"]`, `nsis.artifactName: "Sonora-Setup-${version}-x64.${ext}"`, `portable.artifactName: "Sonora-Portable-${version}-x64.${ext}"`, restricts `files:` to runtime essentials, and `extraResources` contains **only** `sonora-standalone.html` and `Install-Audio-Driver.cmd` (zero legacy archive JS chunks).
- [ ] `Build-Sonora-Installer.cmd` runs smart dependency skip (reinstalling only with `--reinstall` or missing Electron binaries), supports `--fast` and `--no-pause`, and uses pure `CRLF` without UTF-8 BOM.
- [ ] `app://` protocol handler resolves external fallback strictly for `sonora-standalone.html`.
- [ ] `Sonora-Setup-9.2.0-x64.exe` and `dist/win-unpacked/Sonora.exe` exist, are non-empty, launch cleanly on Windows 11 x64, and `dist/win-unpacked/resources` contains zero loose `.js` chunk files.
- [ ] **Cold-Boot `SOURCE DIRECT (DRY)` & Anti-Double-Monitoring**: verify fresh launch starts bypassed (`sonora.restoreDspOnLaunch = false`), `#dspSafetyBadge` reports `SOURCE DIRECT (DRY)`, `Shift+B` resets all active DSP, and non-suppressed live inputs lock speaker monitor output muted (`VISUAL-ONLY`).
- [ ] **NSIS Uninstall Audio Recovery (`--restore-audio`)**: verify `build/installer.nsh` invokes `"$INSTDIR\Sonora.exe" --restore-audio` and restores the physical speaker endpoint cleanly.

---

## 5. CI & Local Verification Command Checklist

These match `.github/workflows/windows-desktop.yml`:

```bash
# 1. Install dependencies (no root package-lock.json)
npm install --no-package-lock

# 2. Build clean native inline standalone (zero archive chunks)
npm run build

# 3. Generate Windows 11 desktop icon asset
node scripts/generate-desktop-assets.mjs

# 4. Syntax lint across renderer, desktop, and build scripts
npm run lint

# 5. Full unit, packaging & Phase 10 RC test suite
npm test

# 6. Visual catalog & standalone artifact integrity gate
node scripts/verify-visuals.mjs

# 7. Package Windows x64 NSIS & Portable executables (on windows-latest)
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --win nsis portable --x64 --publish never
```

Quick desktop-file sanity check:

```bash
node --check app/desktop/main.cjs
node --check app/desktop/preload.cjs
node --check app/desktop/session-resilience.cjs
node --check app/desktop/smtc-bridge.cjs
```

---

## 6. Phase 11 Showcase Tour & Customization Checklist

- [ ] **Sony STR-D1011S (`hw-sony-str-d1011s`)** — Toggle VFD phosphor themes (`futaba-cyan`, `es-amber`, `crimson-peak`) and chassis finishes (`obsidian`, `champagne-gold`, `brushed-silver`, `brushed-titanium`) live in Preset Studio (`Shift+A`).
- [ ] **Sony 99ES (`hw-sony-mhc-99es`)** — Verify 42-column CQT phosphor waterfall, 16-band stereo azimuth shimmer, and 5-band parametric EQ bay drag.
- [ ] **CQT Harmonic Orrery (`cin3d-cqt-harmonic-orrery`)** — Verify 84-semitone spiral quartz resonators, chord bridges reacting to harmonics, and planar obsidian mirror reflection.
- [ ] **Anisotropic Caustic Prism (`cin3d-anisotropic-caustic-prism`)** — Verify Cauchy spectral ray fan dispersion, xenon beam aperture macro, and grooved obsidian baffles.
- [ ] **Public Preset Studio (`Shift+A` / `Studio` topbar button)** — Customize macros & optical grading, compile a `#include <sonora/blackbody>` WebGL shader in Shader Workshop, export/import `.sonora-preset.json`.
- [ ] **Dynamic EQ & Room / Speaker EQ (`Shift+E`)** — Enable 3-band Dynamic EQ, import a REW `.txt` Room EQ profile alongside Headphone AutoEQ, and bind calibration to an output device.
- [ ] **Hotkey Rebinding (`?`)** — Click any shortcut badge to rebind, confirm conflict banner blocks duplicate chords without clobbering, and test `Reset Shortcuts`.
- [ ] **Smart Dropzone & Studio Profile Backup (`.sonora.json`)** — Drop audio, `.sonora-preset.json`, `.sonora.json`, and REW/AutoEQ `.txt` files directly onto the stage; verify Export / Import / Factory Reset in System Settings.
