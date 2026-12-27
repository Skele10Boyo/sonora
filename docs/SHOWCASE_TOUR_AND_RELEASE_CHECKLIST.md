# Sonora 8.4.0 — Showcase Tour & Windows Release Checklist

Concise operator tour and release-gate checklist for the **48-preset all-active flagship catalog** (`18 cinema3d` + `9 webgl2` + `21 hardware`, `0` archive) shipped from `kinetic-baseline` as a clean, native inline standalone build and Windows x64 Desktop Suite.

---

## 1. Curated 48-Preset Flagship Catalog

- **Total Active Presets**: `48` (`0` archive presets; single-source registry synced with `docs/UPGRADE_QUEUE.json` via `buildTierAuditReport()`)

### `cinema3d` (`18` — 3D HDR Flagships)

| Group | Preset ID | Showcase Notes |
| --- | --- | --- |
| **Phase 9 Masterplan 5K Flagships** | `cin3d-skunkworks-mach-plume` | SR-71 black-titanium aft nacelle + 20 articulated petals, Prandtl-Meyer supersonic Mach shock diamonds, `65,536` ember sparks (`12,288` soft GL), Schlieren heat shimmer (`afterburnerThrust`, `nozzlePressureRatio`, `schlierenShimmer`). |
| | `cin3d-lozano-voice-array` | Semicircular rotunda of 64 xenon/LED voice-keyed searchlights, Mie-scattering volumetric haze beams, `2560×1440` wet-obsidian planar mirror floor (`atriumHazeDensity`, `beamApertureFocus`, `formantElevationSpan`). |
| **Signature 5K Environments** | `cin3d-hokusai-woodblock-crest` | Nocturnal *Bero-Ai* Prussian-blue & twilight *bokashi* carved woodblock relief (`printEdition` default `0.15`, blends to warm *washi* ivory at `1.0`), `65,536` foam particles (`12,288` soft GL), stationary Mt. Fuji framing. |
| | `cin3d-wyland-abyssal-caustics` | Deep cobalt reef canyon with 3-wavelength Jacobian caustics, `262,144` ping-pong curl-advected bioluminescent plankton (`16,384` soft GL), `24` instanced Fresnel medusa bells + 4 live macros. |
| | `cin3d-kurokawa-unfold-nebula` | Molecular-cloud star-formation cradle, concentric protostellar accretion rings & polar shockwaves, `196,608` blackbody-mapped particles (`32,768` soft GL), zero whiteout. |
| | `cin3d-biophony-spectral-tapestry` | 3D scrolling stratified spectral-niche tapestry (`65,536` / `16,384` soft GL) over a `2560x1440` GLSL3 planar-reflected wet-obsidian stage floor. |
| **Rebuilt & Highlighted Cinema 3D** | `cin3d-ferrofluid-crown` | Zero-copper rebuild: matte-black anodized obsidian aluminum + CNC brushed gunmetal titanium, neutral platinum softbox rims (`0%` copper/brass/amber pixels at neutral tint). |
| | `cin3d-vector-highway` | Grounded twilight **Horizon Highway**: solid micro-aggregate asphalt, retroreflective AA edge/center striping, dark basalt ridges, natural dusk Rayleigh/Mie sky (`4` draws, 3 live macros). |
| | `cin3d-chromesthesia-glass-harp` | Optical glass harp prism blades & caustic ribbons (stationary camera lock, `5` draws). |
| **Core Kinetic & Sound-Art** | `cin3d-supernova-pulsar` | Supernova shockwave & pulsar nebula remnant. |
| | `cin3d-sony-turntable` | Sony PS-X75 direct-drive studio turntable. |
| | `cin3d-kinetic-curl-accelerator` | Pure-GPU kinetic curl particle accelerator (`524K`, 3 live macros). |
| | `cin3d-cymatic-ferrofluid-plate` | Ferrofluid & Chladni cymatic resonance plate. |
| | `cin3d-deepweb-laser-matrix` | Deep Web kinetic laser optical node matrix. |
| | `cin3d-ikeda-acoustic-pyro` | High-velocity acoustic spectrum & pyro plasma matrix. |
| | `cin3d-wellenwanne-caustics` | Wellenwanne LFO mercury wave basin caustics. |
| | `cin3d-xy-vector-oscilloscope` | XY vector Lissajous phosphor CRT beam. |
| | `cin3d-synchromy-light-organ` | Synchromy 64-band optical soundtrack light organ. |

### `webgl2` (`9` — GLSL 5K Shaders)

- **`topo-wireframe-valley`** — **Tactical Vector · 3D Terrain Mesh** (rebuilt continuous 3D DEM & bathymetric survey: solid hidden-line occluded matte-obsidian relief, dual-scale hypsometric contour isolines with pre-fold AA, range-gated LiDAR sweep ring, stationary survey tripod).
- **`holo-voxel-ribbon`** — **Helix Strand Ribbon · Volumetric LED** (smooth `120 Hz` continuous `uTime` parallax background particles).
- `opt-monos-violet-surge`, `opt-prismatic-dichroic-ribbon`, `opt-orchid-dot-cascade`, `opt-glacial-cyan-matrix`, `opt-moire-interference-lattice`, `opt-neon-matrix-waterfall`, `opt-dichroic-diamond-quilt`.

### `hardware` (`21` — Decks, EQs & Lab Instruments)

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

- [ ] **Per-Preset Macro Knobs (`#tcPresetMacrosCard`) & MIDI `Macro 1–4` (`CC 46–49`)**:
  - Open any macro-enabled preset (`cin3d-wyland-abyssal-caustics`, `cin3d-hokusai-woodblock-crest`, `cin3d-skunkworks-mach-plume`, `cin3d-lozano-voice-array`, `cin3d-vector-highway`, `cin3d-kinetic-curl-accelerator`).
  - Open `Shift+E` (or `Shift+P` Pop-Out Console) and adjust macro sliders; confirm `sonora.presetMacros` persists across reload, **Reset Macros** restores defaults, and MIDI Learn binds `macro1..macro4` cleanly.
  - On `cin3d-hokusai-woodblock-crest`, verify default `printEdition = 0.15` opens in Nocturnal *Bero-Ai* Prussian-blue twilight, and sliding toward `1.0` smoothly transitions to warm *washi* ivory paper.
- [ ] **Alpine 7909 Chicklets `1–6` & Sony STR-D2020 Faceplate**:
  - On `car-alpine-7909-jubilee`, click Chicklet buttons `1–6` and verify Studio Scenes `1–6` recall cleanly (including saved `presetMacros`).
  - On `hw-sony-str-d2020`, click `HALL`, `JAZZ`, `STADIUM`, `DBFB`, `BYPASS`, and drag the motorized volume knob.
- [ ] **Local Lossless FLAC / WAV Reference Track Player (`#refTrackPill`)**:
  - Drop or open a `.flac`, `.wav`, `.mp3`, `.ogg`, `.m4a`, or `.aac` file; confirm the collapsible `#refTrackPill` appears with parsed `Artist — Title`, format badge (`FLAC · 48 kHz · 24-bit`), Play/Pause, Loop toggle, live waveform scrub canvas, and `elapsed / duration` readout.
  - Confirm track title routes onto Sony/Alpine VFD displays when SMTC is inactive.
- [ ] **Quick 5K Snapshot (`Shift+V` / `S`) & Wet-Audio 60 FPS Video Loop Capture (`Ctrl+Shift+V`)**:
  - Press `S` or `Shift+V` to capture a clean chrome-hidden full-DPR PNG snapshot.
  - Press `Ctrl+Shift+V` (or click **Record Wet A/V** in the Settings drawer) to record 60 FPS canvas video muxed with live post-limiter wet DSP audio (`REC · WET DSP` timer pill + auto-stop loop selector).
- [ ] **Interactive Pro-Q `#tcEqCanvas`** (`Shift+E` inline or `Shift+P` Pop-Out Console):
  - Toggle cleanly between `5-Band Interactive` (`eq5`) and `4-Band Mastering PEQ` (`peq4`).
  - **Drag** a band node to sweep frequency (`20 Hz–20 kHz`) and gain (`dB`).
  - **Shift+Drag** or **Mouse Wheel** over a node to adjust `Q` (`0.25–12.0`).
  - **Double-click** a node to reset to `0 dB` / default freq & `Q` (or double-click the Limiter ceiling line to reset to `-1.5 dB`).
  - Verify the clamped **Frequency · Musical Note · dB · Q** readout pill stays inside canvas bounds during edge drags.
- [ ] **8 Studio Showcase Scenes (`Alt+1`..`Alt+8`)**:
  - Trigger each factory showcase slot via `Alt+1` through `Alt+8` and confirm preset, `presetMacros`, color tint, EQ overlay, Soundfield, Mastering EQ, AutoEQ, and DBFB apply together.
  - Save and restore a custom slot edit, then verify reset restores the factory slot.
- [ ] **Bar-Quantized Setlist Director (`Off | 8 | 16 | 32` bars)**:
  - Switch interval between `Off`, `8`, `16`, and `32` bars.
  - Confirm transitions fire cleanly on 4-beat downbeat bar boundaries with zero double-triggers.
- [ ] **Key-Harmonic Auto-Tint**:
  - Feed tonal / chordal material and confirm dominant `chroma12` key shifts tint smoothly without overriding manual neutral `0%` mix when disabled.
- [ ] **11-Model Harman AutoEQ Reference Bank** (`<= 10` biquad bands, `preampDb <= 0` each):
  - `harman-hd650` — Sennheiser HD 650 (Harman Over-Ear) (`-6.4 dB`)
  - `harman-dt1990` — Beyerdynamic DT 1990 Pro (Harman Over-Ear) (`-5.8 dB`)
  - `harman-lcdx` — Audeze LCD-X (Harman Over-Ear) (`-7.2 dB`)
  - `harman-hd600` — Sennheiser HD 600 (Harman Over-Ear) (`-6.8 dB`)
  - `harman-hd800s` — Sennheiser HD 800 S (Harman Over-Ear) (`-6.2 dB`)
  - `harman-meze-109-pro` — Meze 109 Pro (Harman Over-Ear) (`-4.8 dB`)
  - `harman-meze-empyrean` — Meze Empyrean (Harman Over-Ear) (`-5.5 dB`)
  - `harman-sony-mdr-z1r` — Sony MDR-Z1R (Harman Over-Ear) (`-6.0 dB`)
  - `harman-sony-mdr-7506` — Sony MDR-7506 (Harman Over-Ear) (`-5.2 dB`)
  - `harman-arya-stealth` — Hifiman Arya Stealth (Harman Over-Ear) (`-5.8 dB`)
  - `studio-flat-diffuse` — Studio Flat (Diffuse-Field) (`-3.2 dB`)
  - Confirm selecting each profile overlays the dashed target curve on `#tcEqCanvas` and applies preamp headroom with zero clipping.
- [ ] **Live Dual-FFT `lab-transfer-coherence` (`A/B Dry` Flat Check)**:
  - Open `lab-transfer-coherence` and apply an obvious EQ boost/cut (`+6 dB` bell or DBFB `B`) + AutoEQ profile; verify measured 1/12-octave `Δ|H(f)|` tracks the analytical curve smoothly with `1.5 ms` lookahead alignment (`72` samples @ `48 kHz`).
  - Toggle `A/B Dry` (`A`) to engage `masterBypass`; verify live dual-FFT mode stays active (`>= 8` bins above `-85 dBFS`) and flattens to **`0.0 dB`**, **`0.0°`**, and **`1.00` coherence** with no synthetic comb overlay.
  - Engage a Soundfield mode (`Shift+C`, e.g., `Concert Hall`); verify coherence drops realistically with diffuse `soundfieldMix` / RT60.

---

## 3. Secondary-Monitor Pop-Out Console (`Shift+P`) Checklist

- [ ] Press `Shift+P` with a secondary monitor attached; confirm the Pop-Out Console (`app://local/renderer/index.html?popout=console`) opens centered on the secondary display with `darkTheme: true`, `#07090d` background, and dark Windows 11 `titleBarOverlay` (`height: 42`).
- [ ] Cycle the studio UI theme (`L`); confirm `titleBarOverlay` colors stay synced across both the main window and the Pop-Out Console with no errors.
- [ ] Verify smooth high-refresh rendering on the Pop-Out Console (`backgroundThrottling: false`, `setFrameRate` matched to the target display refresh rate up to `240 Hz` or `bootUncappedFps`).
- [ ] Confirm bidirectional DSP & macro sync (EQ drag, `presetMacros`, `A/B Dry`, Soundfield, AutoEQ) and live SMTC media updates between main and pop-out windows.
- [ ] **Hot-plug recovery**: disconnect the secondary monitor (or change display scaling/resolution) while the Pop-Out Console is open; confirm both `popoutWin` and `win` re-clamp cleanly inside live visible work areas and never strand off-screen.
- [ ] **Teardown hygiene**: close the Pop-Out Console via `Shift+P` or `X`, then reopen cleanly; close the main window / quit Sonora (with Close-to-Tray disabled and enabled) and verify zero lingering zombie child windows or background processes.

---

## 4. Windows x64 Packaging & Uninstall (`--restore-audio`) Release Gate

Target artifacts (`version` `8.4.0` in `package.json`, built by `electron-builder.yml` on `windows-latest`):

- **`dist/Sonora-Setup-8.4.0-x64.exe`** (NSIS installer)
- **`dist/Sonora-Portable-8.4.0-x64.exe`** (Portable standalone executable)
- **`dist/latest.yml`**

Verify before tagging `v8.4.0`:

- [ ] `electron-builder.yml` keeps `directories.app: .`, `asarUnpack: ["app/audio-router/**/*"]`, `nsis.artifactName: "Sonora-Setup-${version}-x64.${ext}"`, `portable.artifactName: "Sonora-Portable-${version}-x64.${ext}"`, and `extraResources` contains **only** `sonora-standalone.html` and `Install-Audio-Driver.cmd` (zero legacy archive JS chunks).
- [ ] `app://` protocol handler resolves external fallback strictly for `sonora-standalone.html`.
- [ ] Both `Sonora-Setup-8.4.0-x64.exe` and `Sonora-Portable-8.4.0-x64.exe` exist, are non-empty, launch cleanly on Windows 11 x64, and `dist/win-unpacked/resources` contains zero loose `.js` chunk files.
- [ ] **NSIS Uninstall Audio Recovery (`--restore-audio`)**:
  - Route Windows audio through the Virtual DSP Bridge (`CABLE Input`) inside Sonora.
  - Run the uninstaller (confirming `build/installer.nsh` invokes `"$INSTDIR\Sonora.exe" --restore-audio` via `customUnInstall` before removing files).
  - Verify Windows default playback automatically restores to the physical speaker endpoint and leaves zero stranded/muted audio state.
  - Verify standalone CLI recovery (`Sonora.exe --restore-audio`) exits `0` immediately without opening UI or acquiring the single-instance lock.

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

# 5. Full unit & packaging test suite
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
node --check app/desktop/smtc-bridge.cjs
```
