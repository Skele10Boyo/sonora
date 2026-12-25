# Sonora Phase 0 — Ruthless Catalog Cull & Empirical Benchmark Manifest

**Generated:** 2026-12-25 (Carbon Orchestrator Triage — Zero Grade Inflation)
**Source Bundle Audited:** `sonora-standalone.html` (baseline, `342` active presets: `41 cinema3d`, `137 webgl2`, `164 hardware`)
**Benchmark Environment:** Headless Chromium ANGLE Vulkan 1.3.0 SwiftShader (4-core CPU VM, synchronous `gl.finish()` + `1x1` `gl.readPixels` flush)
**Calibration:** Baseline fullscreen quad `640x240=1.0ms`, `1280x480=2.3ms`, `3840x1440=18.6ms`; empirical scaling exponents `cinema=0.846`, `webgl=0.902`, `divWGL=155.0`, `divCin=85.25`.

## Executive Cull Summary (Updated Post-Phase 2 Sunk-Cost Gate)

| Tier | Phase 0 Active | Phase 0 `CUT_TO_ARCHIVE` | Phase 2 Sunk-Cost Cuts | `NEW_KINETIC_FLAGSHIP` | **Final Active** |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `cinema3d` | 41 | 26 | 2 (`cin3d-abyssal-ink-gold`, `cin3d-fog-matrix`) | 4 | **17** |
| `webgl2` | 137 | 120 | 2 (`holo-voxel-tide`, `bench-neon-highway`) | 0 | **15** |
| `hardware` | 164 | 133 | 0 | 0 | **31** |
| **Total Active** | **342** | **279** | **4** | **4** | **63** |

> Total reduction: **342 -> 63 active presets** (**81.6% culled to `archive`**; **507 / 570** total presets safely archived with acyclic `replacesId` redirects and zero broken search/favorites references).

## Phase 2 Final Gate Outcome (Sunk-Cost Immunity Applied)
- **Demoted after 1:1 `512x512` pixel crop & calibrated FPS audit:**
  - `cin3d-abyssal-ink-gold` (`cinema3d` -> `archive`): Rework fell too dark/sparse (5 small yellow blobs on black; empty dark center crop).
  - `cin3d-fog-matrix` (`cinema3d` -> `archive`): Thick opaque-looking white beam cones in 1:1 crop (`37.62ms` est.); superseded by `cin3d-deepweb-laser-matrix`.
  - `holo-voxel-tide` (`webgl2` -> `archive`): Blown-out overexposed white crosshatch wash (`13.80ms` est.); weaker than `holo-voxel-ribbon` and `holo-voxon-polyrhythm`.
  - `bench-neon-highway` (`webgl2` -> `archive`): Improved `6.0x` (`1170.8ms` norm -> `195.3ms` `1280x480`, detached horizon slices eliminated via guaranteed-reach 26-step march), yet calibrated `3840x1440` est. remained `9.14ms` (`> 9.0ms` gate) with grazing wireframe stipple — cut cleanly per Sunk-Cost Fallback.
- **Measured Normalized Speedups (`1280x480` SwiftShader, Phase 0 vs. Phase 2):**
  - `cin3d-infinity-mirror`: `3485.3ms -> 239.2ms` (**14.6x**) · `cin3d-quantum-bloch`: `3342.2ms -> 307.8ms` (**10.9x**)
  - `scope-mcintosh-mpi4`: `1630.7ms -> 359.8ms` (**4.5x**) · `cin3d-sony-turntable`: `1727.3ms -> 402.7ms` (**4.3x**)
  - `cin3d-cern-lhc`: `1569.3ms -> 369.8ms` (**4.2x**) · `topo-wireframe-valley`: `849.6ms -> 209.7ms` (**4.1x**)
  - `scope-marantz-2130`: `499.3ms @640x240 -> 405.4ms` (**4.0x**) · `cin3d-tesla-plasma`: `1249.8ms -> 358.3ms` (**3.5x**)
  - `opt-monos-violet-surge`: `228.5ms -> 64.6ms` (**3.5x**) · `opt-prismatic-dichroic-ribbon`: `116.2ms -> 47.8ms` (**2.4x**)
  - Track D pure-GPU instruments: `cin3d-kinetic-curl-accelerator` (19 draws, `densityGain=0.044`, 10/10 ribbons @ `3840x1440`), `cin3d-cymatic-ferrofluid-plate` (18 draws), `cin3d-deepweb-laser-matrix` (25 draws, custom GLSL3 obsidian liquid-chrome spheres), `cin3d-ikeda-acoustic-pyro` (39 draws; `kin=100.0`, `trD=0.2800` — flagged `gw=True` strictly by heuristic ratio on its dense white barcode wall).
  - Calibration note: `rawSwiftMs` runs on CPU software rasterization (4-core VM); pure 2D Canvas hardware decks (`hw-*`/`car-*`) show software CPU timing rather than GPU fill rate. All 4 Track D scenes enforce `dpr: 1.0 (cap 1.5 >= 4K)`, `msaaSamples: 0`, `volumetricScale: 0.5`, `bloomScale: 0.5`, `hdrSanitizerActive: true`, `downgradeMs: 8.3`.
- **Global Assertions Verified:** `0` console/page errors, `0` top-bar overlaps/overflows (`390, 768, 1280, 1920, 3840, 5120px`), fresh boot opens `cin3d-kinetic-curl-accelerator`, `eq=off` suppresses bottom EQ immediately (`0.29423 -> 0.23386`), all 8 `#eqModePills` present, `isolatedNanBlack: 0` & `enclosedBlack: 0` across 8 high-HDR stress tests, `topHotFrac: 0`, `30x` rapid switch leak check `deltaGeometries: 0, deltaTextures: 0, contextLossCount: 0`, `113/113` unit tests + `verify-visuals.mjs` pass.

## Phase 0 Global Bugs Identified
1. **Missing 8th EQ Mode UI Pill:** `eq-engine.js` defines 8 `VALID_EQ_MODES` (`off`, `preset`, `silk`, `trace`, `horizon`, `mirror`, `bars`, `multiband`), while `index.html` `#eqModePills` renders only 7 (`bars` missing).
2. **Live EQ Toggle Stale Frame on Software GL (`webgl-engine.js:1473,14900`):** `setShowEqLine()` does not invalidate `this._lastSoftMode`, causing live `off -> preset` toggles to wait up to 360ms before redrawing.
3. **Top-Bar Narrow Viewport Truncation:** `#presetName` overflows `239-273px` at `390x844` and `80-117px` at `768x1024`; `.preset-chip` uses `flex: 0 1 auto` instead of responsive `flex: 1 1 auto; min-width: 0`.
4. **Jagged `step()` Aliasing:** `8` `step()` calls in `topo-shaders.js` (`topoLidarPointcloud3d`, `topoBathymetrySonar3d`, `topoWireframeValley3d`, `topoJapaneseSumiInk3d`, `topoMoonCraterLro3d`) and `1` in `optical-matrix-shaders.js` (`optDichroicDiamond3d:1037`).
5. **Top-Edge Drifting Bright Blobs (`y < 0.08 * h`):** Flagged on `opt-prismatic-dichroic-ribbon`, `opt-monos-violet-surge`, `cin3d-fog-matrix`, and `cin3d-infinity-mirror`; plus `ambient-backdrop.js` top radial wash at `y = -0.14*h`.
6. **Visual Defects Caught in 1:1 `512x512` Crops:**
   - `cin3d-abyssal-ink-gold`: flat muddy taupe-grey (`lum=149.3`) with 4 blurry smudges.
   - `cin3d-ferrofluid-crown`: overexposed white pudding spikes + un-beveled brown cylinders.
   - `scope-mcintosh-mpi4`: CRT bezel clips `MPI-4 MAXIMUM PERFORMANCE INDICATOR` + ghost echo on left header.
   - `scope-tek-2465b`: minor left `CRT` clip and `100%` overlapping `CH1`.
   - `cin3d-sony-turntable`: rim bloom hotspot + slider covering `PITCH CONTROL`.
   - `bench-neon-highway`: detached floating terrain triangle right of horizon road.
   - Copy-paste green corner CRT prop across `cin3d-cern-lhc`, `cin3d-tesla-plasma`, `cin3d-quantum-bloch` (and demoted Batch 6 scenes).
7. **Engine Bottlenecks:** 4-pass full-res `EffectComposer` with `4x MSAA`, `[0,32]` sanitizer copy pass, `64-78` step synchronous mount warmups, sluggish `SCALE_TIERS` geological inertia, and `webgl-engine.js` WebGL1 missing `OES_standard_derivatives`.

---

## 1. `NEW_KINETIC_FLAGSHIP` (4 Track D Pure-GPU Instruments)
| ID | Name | Architecture |
| :--- | :--- | :--- |
| `cin3d-kinetic-curl-accelerator` | Kinetic Vector & Curl Particle Accelerator | 131,072 GPU ping-pong curl-advected micro-ribbon particles (<6.5ms @ 3840x1440) |
| `cin3d-cymatic-ferrofluid-plate` | Ferrofluid & Chladni Cymatic Resonance Plate | Analytical Chladni standing-wave + ferrofluid liquid-chrome plate + 24k nodal particles |
| `cin3d-deepweb-laser-matrix` | Deep Web Kinetic Laser & Optical Node Matrix | 64 spring-physics spheres + 48 collimated volumetric laser beams + 12 sweeping sheets |
| `cin3d-ikeda-acoustic-pyro` | High-Velocity Acoustic Spectrum & Pyro/Plasma Matrix | 5K Ikeda barcode telemetry + 64x24 standing-wave plasma jets + Navier-Stokes vorticity |

## 2. `OPTIMIZE_AND_MASTER` (63 Surviving Active Presets)
| ID | Tier | Phase 0 `rawSwiftMs` | Phase 0 `gpu5kEstMs` | Phase 0 `kin` | `trD` | Optimization / Rework Mandate |
| :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| `cin3d-abyssal-ink-gold` | `cinema3d` | 235.5 | 60.85 | 17.8 | 0.0216 | Navier-Stokes CFD fluid; rebuild lighting/contrast from flat taupe-grey to deep obsidian + molten gold. |
| `cin3d-cern-lhc` | `cinema3d` | 485.7 | 168.45 | 37.9 | 0.0387 | Strong 32-sector diegetic calorimeter; drop copy-paste corner CRT, wire fastTransient Lorentz bursts. |
| `cin3d-ferrofluid-crown` | `cinema3d` | 339.2 | 85.68 | 45.5 | 0.0538 | Rebuild overexposed white spikes & plain brown cylinders into glossy black liquid chrome + machined coils. |
| `cin3d-fog-matrix` | `cinema3d` | 546.0 | 137.14 | 42.4 | 0.0510 | Strong 7x5 kinetic beam matrix; fix top-edge white hotspot, wire bands64 + fastTransient. |
| `cin3d-infinity-mirror` | `cinema3d` | 1078.7 | 266.19 | 39.7 | 0.0426 | Strong optical depth portals; fix top-edge bright hotspot, cut 520k tris for <6ms, wire fastTransient. |
| `cin3d-kinetic-chandelier` | `cinema3d` | 292.0 | 73.93 | 74.7 | 0.0930 | Clean kinetic LED wave matrix; wire fastTransient strobe chases & punchGroove wave ripples. |
| `cin3d-quantum-bloch` | `cinema3d` | 1034.4 | 292.83 | 33.3 | 0.0441 | Crisp cryo-gold quantum gimbal; drop copy-paste corner CRT, verify 4 dark ring pixels. |
| `cin3d-sony-turntable` | `cinema3d` | 534.6 | 133.31 | 21.6 | 0.0280 | 9.5+/10 vinyl grooves & UV label in 1:1 crop; fix rim bloom hotspot & PITCH label. |
| `cin3d-supernova-pulsar` | `cinema3d` | 440.7 | 121.71 | 34.6 | 0.0440 | Clean obsidian-void pulsar + NaN canary; wire fastTransient jet surges & filament glow. |
| `cin3d-tesla-plasma` | `cinema3d` | 386.8 | 97.08 | 39.5 | 0.0500 | Clean dielectric plasma sphere; drop copy-paste corner CRT, wire fastTransient arc snap. |
| `scope-marantz-2130` | `cinema3d` | 499.3 | 155.37 | 18.9 | 0.0230 | Crisp golden-era Lissajous CRT; boost transient trace punch. |
| `scope-mcintosh-mpi4` | `cinema3d` | 504.7 | 133.31 | 16.2 | 0.0198 | Fix bezel clipping MPI-4 label, remove ghost echo, refine L/R bars. |
| `scope-tek-1720` | `cinema3d` | 360.7 | 134.51 | 18.9 | 0.0229 | Razor-sharp broadcast polar vectorscope; boost fastTransient glow. |
| `scope-tek-2465b` | `cinema3d` | 367.8 | 120.90 | 22.4 | 0.0273 | Razor-sharp P31 dual-trace CRT; fix minor left CRT clip & CH1 overlap. |
| `scope-tek-545b` | `cinema3d` | 397.3 | 115.25 | 20.1 | 0.0241 | Razor-sharp P7 dual-phosphor CRT; boost fastTransient trace punch. |
| `3d-custom-glsl` | `webgl2` | 31.9 | 1.57 | 100.0 | 0.3832 | Live user GLSL Shader Studio sandbox (1.6ms est 5K, kin=100). |
| `bench-neon-highway` | `webgl2` | 335.3 | 68.00 | 100.0 | 0.4427 | High-speed vector horizon highway; fix detached floating triangle right of road. |
| `holo-voxel-ribbon` | `webgl2` | 336.2 | 58.96 | 100.0 | 0.2274 | Optimize march steps & boost helix ribbon fastTransient. |
| `holo-voxel-tide` | `webgl2` | 214.6 | 37.66 | 100.0 | 0.5475 | Optimize march steps & boost LED curtain edge contrast. |
| `holo-voxon-polyrhythm` | `webgl2` | 51.2 | 9.52 | 74.5 | 0.1051 | Fast 12-step volumetric polyrhythm dome (el=5.80); wire fastTransient. |
| `opt-dichroic-diamond-quilt` | `webgl2` | 153.0 | 7.24 | 100.0 | 0.1961 | Replace step() facet edge (line 1037) with derivative AA & boost kinetics. |
| `opt-emerald-honeycomb-caustic` | `webgl2` | 150.6 | 7.13 | 100.0 | 0.1763 | Crisp hex macro caustic (kin=100, el=2.13); wire fastTransient. |
| `opt-glacial-cyan-matrix` | `webgl2` | 131.4 | 6.23 | 100.0 | 0.1619 | Crisp cyan grid; boost contrast & fastTransient sweeps. |
| `opt-moire-interference-lattice` | `webgl2` | 108.3 | 5.15 | 68.8 | 0.0860 | Dual-plane optical moire; boost fastTransient velocity. |
| `opt-monos-violet-surge` | `webgl2` | 228.5 | 10.77 | 100.0 | 0.1817 | Crisp diffuser grid; fix top-edge hotspot & boost kinetic contrast. |
| `opt-neon-matrix-waterfall` | `webgl2` | 140.7 | 6.66 | 100.0 | 0.3761 | High-velocity vertical dot cascade (kin=100, el=2.61); wire fastTransient. |
| `opt-orchid-dot-cascade` | `webgl2` | 117.6 | 5.58 | 100.0 | 0.2083 | Kinetic magenta cascade (kin=100, el=1.72); wire fastTransient. |
| `opt-polar-radial-matrix` | `webgl2` | 72.7 | 3.48 | 100.0 | 0.2335 | Polish polar UV seam & boost fastTransient radial pulses. |
| `opt-prismatic-dichroic-ribbon` | `webgl2` | 116.2 | 5.52 | 100.0 | 0.1728 | Crisp dichroic wave; fix top-edge bright seam & wire fastTransient. |
| `topo-bathymetry-sonar` | `webgl2` | 264.5 | 12.46 | 100.0 | 0.5425 | Rework into crisp acoustic sonar pulse field (derivative AA, zero step()). |
| `topo-seismic-faultline` | `webgl2` | 158.4 | 7.49 | 100.0 | 0.5551 | Rework into fast P/S shockwave pulse field (derivative AA, zero step()). |
| `topo-wireframe-valley` | `webgl2` | 243.3 | 50.00 | 100.0 | 0.5788 | Rework into Classified Tactical Vector & Spectrum Pulse Atlas (<=38 steps, derivative AA, zero step()). |
| `bench-chrome-cassette` | `hardware` | 15.0 | 14.21 | 9.5 | 0.0122 | High-craft Type II Chrome Cassette; boost reel kinetics. |
| `bench-quad-tubes` | `hardware` | 19.0 | 18.00 | 36.4 | 0.0554 | High-craft Quad Nixie & Vacuum Tubes; boost glow pulse. |
| `car-alpine-cda7930` | `hardware` | 201.9 | 191.28 | 46.3 | 0.0658 | Iconic Alpine CDA-7930 green-display deck. |
| `car-nakamichi-cd700` | `hardware` | 278.1 | 263.47 | 100.0 | 0.1663 | Reference Nakamichi CD-700II amber deck. |
| `car-pioneer-p99rs` | `hardware` | 291.0 | 275.70 | 100.0 | 0.2349 | Reference Pioneer DEX-P99RS white-OEL DSP deck. |
| `car-sony-mobile-es` | `hardware` | 285.6 | 270.58 | 21.1 | 0.0299 | Modern Sony XAV-9500ES parametric EQ display. |
| `car-sony-xe744` | `hardware` | 316.3 | 299.67 | 100.0 | 0.1308 | Iconic Sony XE-744 synthesized graphic EQ. |
| `car-sony-xe8mk2` | `hardware` | 132.4 | 125.44 | 57.1 | 0.0770 | Crisp Sony XE-8MkII graphic EQ deck. |
| `hifi8-accuphase` | `hardware` | 23.4 | 22.17 | 83.2 | 0.1054 | Accuphase E-800 gold-face twin meter + bargraph. |
| `hifi8-mcintosh` | `hardware` | 30.5 | 28.90 | 65.8 | 0.0916 | Blue-eye McIntosh MA12000 VU + EQ deck. |
| `hifi8-nagra` | `hardware` | 13.3 | 12.60 | 69.4 | 0.0949 | Nagra IV-S reel deck with sharp dual meters. |
| `hifi8-sony-es` | `hardware` | 31.7 | 30.03 | 63.6 | 0.0888 | Brushed gold Sony TA-NR1 ESPRIT VU + bargraph. |
| `hifi8-technics` | `hardware` | 22.4 | 21.22 | 63.6 | 0.0906 | Technics SL-1200G dual meter + spectrum deck. |
| `hw-mds-jb940` | `hardware` | 32.1 | 30.41 | 100.0 | 0.2209 | Sharp MiniDisc digital deck with responsive spectrum. |
| `hw-nagra-ivs` | `hardware` | 220.0 | 208.43 | 63.2 | 0.0875 | Iconic silver Nagra twin modulometer reel deck. |
| `hw-nixie-in13` | `hardware` | 36.0 | 34.11 | 77.1 | 0.0974 | Warm plasma Nixie IN-13 bargraph column deck. |
| `hw-str-av850` | `hardware` | 14.3 | 13.55 | 70.7 | 0.0968 | Crisp cyan VFD receiver spectrum analyzer. |
| `hw-ta-e2000` | `hardware` | 16.8 | 15.92 | 63.3 | 0.0820 | Reference Sony ES digital preamp VFD. |
| `hw-ta-e9000` | `hardware` | 26.0 | 24.63 | 95.8 | 0.1188 | Reference brushed champagne Sony ES preamp VFD. |
| `hw-ta-n77` | `hardware` | 26.1 | 24.73 | 12.5 | 0.0191 | Reference Sony twin analog VU meter; boost needle ballistics. |
| `hw-tc-k950` | `hardware` | 26.3 | 24.92 | 100.0 | 0.1905 | Crisp cassette transport + amber VFD bargraph. |
| `meq-api5500` | `hardware` | 12.6 | 11.94 | 51.0 | 0.0712 | Classic API 5500 dual mastering EQ. |
| `meq-manley` | `hardware` | 19.4 | 18.38 | 48.9 | 0.0703 | Classic Manley Massive Passive gold EQ. |
| `meq-midside` | `hardware` | 6.0 | 5.68 | 48.6 | 0.0692 | Razor-sharp Sonora Dynamic M/S mastering EQ. |
| `meq-neve1073` | `hardware` | 9.5 | 9.00 | 47.3 | 0.0680 | Classic Neve 1073 Class-A EQ. |
| `meq-pultec` | `hardware` | 12.8 | 12.13 | 45.4 | 0.0662 | Classic Pultec EQP-1A tube mastering EQ. |
| `meq-ssl4k` | `hardware` | 13.4 | 12.70 | 42.3 | 0.0622 | Classic SSL 4000 G+ bus EQ. |
| `spec-eye-diagram` | `hardware` | 23.1 | 21.89 | 68.7 | 0.0887 | 110 GHz optical eye-diagram persistence analyzer. |
| `spec-rtsa-dpx` | `hardware` | 45.0 | 42.63 | 100.0 | 0.1691 | Real-time DPX RF phosphor persistence waterfall. |
| `spec-tek-crt` | `hardware` | 27.0 | 25.58 | 100.0 | 0.2371 | Fast crisp Tektronix 2465B lab CRT trace. |
| `spec-vna-smith` | `hardware` | 18.6 | 17.62 | 52.1 | 0.0729 | Keysight PNA-X 67 GHz VNA Smith Chart. |

## 3. `CUT_TO_ARCHIVE` (279 Demoted Presets)

### 3A. Demoted `cinema3d` (26)
| ID | Phase 0 `rawSwiftMs` | Phase 0 `gpu5kEstMs` | `kin` | Reason |
| :--- | ---: | ---: | ---: | :--- |
| `cin3d-anamorphic-rig` | 258.7 | 65.70 | 60.4 | Redundant/heavy/static rig or glowing wallpaper (kin=60.4, gw=False, 66ms 5K est) |
| `cin3d-bose-einstein` | 601.4 | 150.04 | 46.7 | Redundant/heavy/static rig or glowing wallpaper (kin=46.7, gw=False, 150ms 5K est) |
| `cin3d-brutalist-sanctuary` | 374.8 | 94.46 | 33.8 | Static landscape/scenery/passive Earth view (kin=33.8, 94ms 5K est) |
| `cin3d-caldera-infrasound` | 421.8 | 106.68 | 89.4 | Static landscape/scenery/passive Earth view (kin=89.4, 107ms 5K est) |
| `cin3d-cathedral-rose` | 423.7 | 106.52 | 28.6 | Static landscape/scenery/passive Earth view (kin=28.6, 107ms 5K est) |
| `cin3d-cosmic-web` | 569.4 | 140.63 | 73.7 | Redundant/heavy/static rig or glowing wallpaper (kin=73.7, gw=False, 141ms 5K est) |
| `cin3d-dolomites-alpenglow` | 3204.1 | 780.38 | 19.8 | Mandatory cull: static landscape raymarch hog (780ms 5K est / 3204ms Swift) |
| `cin3d-gargantua-accretion` | 880.7 | 216.97 | 94.4 | Redundant/heavy/static rig or glowing wallpaper (kin=94.4, gw=True, 217ms 5K est) |
| `cin3d-holographic-stage` | 525.8 | 130.98 | 35.4 | Redundant/heavy/static rig or glowing wallpaper (kin=35.4, gw=False, 131ms 5K est) |
| `cin3d-hydrothermal-vents` | 2287.4 | 559.69 | 26.0 | Fake-3D procedural environment/creature/tunnel (560ms 5K est) |
| `cin3d-iceland-aurora` | 7073.6 | 1720.17 | 32.7 | Mandatory cull: static landscape raymarch hog (1720ms 5K est / 7074ms Swift) |
| `cin3d-kyoto-bamboo-rain` | 772.8 | 191.61 | 60.3 | Static landscape/scenery/passive Earth view (kin=60.3, 192ms 5K est) |
| `cin3d-ligo-chirp` | 226.7 | 58.21 | 100.0 | Redundant/heavy/static rig or glowing wallpaper (kin=100.0, gw=False, 58ms 5K est) |
| `cin3d-metro-monorail` | 531.9 | 133.00 | 43.0 | Fake-3D procedural environment/creature/tunnel (133ms 5K est) |
| `cin3d-neon-gallery` | 487.1 | 121.48 | 23.5 | Redundant/heavy/static rig or glowing wallpaper (kin=23.5, gw=False, 121ms 5K est) |
| `cin3d-neon-rain` | 1298.9 | 318.92 | 96.1 | Fake-3D procedural environment/creature/tunnel (319ms 5K est) |
| `cin3d-orbital-observatory` | 393.8 | 98.06 | 19.4 | Static landscape/scenery/passive Earth view (kin=19.4, 98ms 5K est) |
| `cin3d-pelagic-swell` | 772.6 | 191.52 | 36.5 | Static landscape/scenery/passive Earth view (kin=36.5, 192ms 5K est) |
| `cin3d-sahara-dunes` | 4661.3 | 1134.30 | 32.9 | Mandatory cull: static landscape raymarch hog (1134ms 5K est / 4661ms Swift) |
| `cin3d-schlieren-mach` | 728.0 | 190.07 | 19.4 | Redundant/heavy/static rig or glowing wallpaper (kin=19.4, gw=False, 190ms 5K est) |
| `cin3d-solar-eclipse` | 306.0 | 76.65 | 28.0 | Static landscape/scenery/passive Earth view (kin=28.0, 77ms 5K est) |
| `cin3d-starling-murmuration` | 872.7 | 214.80 | 78.2 | Static landscape/scenery/passive Earth view (kin=78.2, 215ms 5K est) |
| `cin3d-subglacial-cavern` | 2408.3 | 587.11 | 35.3 | Fake-3D procedural environment/creature/tunnel (587ms 5K est) |
| `cin3d-supercell-mesocyclone` | 3128.2 | 763.38 | 61.8 | Heavy volumetric storm raymarch hog (763ms 5K est) |
| `cin3d-theia-impact` | 1567.2 | 384.72 | 44.5 | Static landscape/scenery/passive Earth view (kin=44.5, 385ms 5K est) |
| `cin3d-venice-canal` | 829.9 | 205.35 | 41.2 | Static landscape/scenery/passive Earth view (kin=41.2, 205ms 5K est) |

### 3B. Demoted `webgl2` (120)
| ID | Phase 0 `rawSwiftMs` | Phase 0 `gpu5kEstMs` | `kin` | Reason |
| :--- | ---: | ---: | ---: | :--- |
| `3d-abyssal-sanctuary` | 216.8 | 10.79 | 77.3 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (11ms 5K est) |
| `3d-accretion-torus` | 443.6 | 85.88 | 61.5 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (86ms 5K est) |
| `3d-bioluminescent-forest` | 247.3 | 12.81 | 72.2 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (13ms 5K est) |
| `3d-bioluminescent-reef` | 58.1 | 10.44 | 56.8 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (10ms 5K est) |
| `3d-bioluminescent-trench` | 157.6 | 32.83 | 75.6 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (33ms 5K est) |
| `3d-blackhole-gargantua` | 378.6 | 74.80 | 98.1 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (75ms 5K est) |
| `3d-clockwork-cathedral` | 255.0 | 55.07 | 95.6 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (55ms 5K est) |
| `3d-crystalline-geode` | 67.0 | 13.13 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (13ms 5K est) |
| `3d-cyber-penthouse` | 227.0 | 11.30 | 69.9 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (11ms 5K est) |
| `3d-cyber-tokyo-rain` | 621.3 | 30.67 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (31ms 5K est) |
| `3d-dispersion-prism` | 103.8 | 24.09 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (24ms 5K est) |
| `3d-dyson-megastructure` | 312.1 | 14.69 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (15ms 5K est) |
| `3d-event-horizon` | 427.9 | 89.00 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (89ms 5K est) |
| `3d-hokusai-wave` | 73.1 | 12.98 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (13ms 5K est) |
| `3d-julia-fractal` | 29.5 | 6.36 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (6ms 5K est) |
| `3d-liquid-orb` | 247.8 | 50.93 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (51ms 5K est) |
| `3d-lodge` | 430.4 | 22.48 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (22ms 5K est) |
| `3d-mandelbulb-cathedral` | 199.3 | 42.02 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (42ms 5K est) |
| `3d-mansion` | 164.3 | 7.77 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (8ms 5K est) |
| `3d-monoliths` | 295.0 | 66.97 | 79.6 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (67ms 5K est) |
| `3d-mycelium` | 51.0 | 9.04 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (9ms 5K est) |
| `3d-neural-synapse` | 725.6 | 138.53 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (139ms 5K est) |
| `3d-orbital-earth` | 427.5 | 20.25 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (20ms 5K est) |
| `3d-orbital-ringworld` | 111.4 | 5.29 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (5ms 5K est) |
| `3d-orbital-satellite` | 81.4 | 16.14 | 19.5 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (16ms 5K est) |
| `3d-origami` | 94.7 | 17.53 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (18ms 5K est) |
| `3d-plasma-tokamak` | 884.8 | 170.07 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (170ms 5K est) |
| `3d-pulsar-magnetosphere` | 1112.0 | 210.81 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (211ms 5K est) |
| `3d-quantum-lattice` | 549.7 | 122.57 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (123ms 5K est) |
| `3d-ryokan` | 397.8 | 20.26 | 98.8 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (20ms 5K est) |
| `3d-skunkworks-mach` | 75.8 | 15.24 | 93.5 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (15ms 5K est) |
| `3d-solar-sail-voyager` | 77.3 | 3.70 | 68.9 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (4ms 5K est) |
| `3d-stealth-hangar` | 115.4 | 23.16 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (23ms 5K est) |
| `3d-supercell-tornado` | 658.9 | 126.67 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (127ms 5K est) |
| `3d-symphony-pipe-organ` | 201.9 | 9.76 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (10ms 5K est) |
| `3d-treehouse` | 165.5 | 29.60 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (30ms 5K est) |
| `3d-vault-atrium` | 133.3 | 6.32 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (6ms 5K est) |
| `3d-wyland-reef` | 450.0 | 93.00 | 79.6 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (93ms 5K est) |
| `fluid4k-amber-solar` | 57.1 | 11.72 | 66.7 | Heavy 62-64 step passive fluid wallpaper (12ms 5K est) |
| `fluid4k-borealis-rift` | 82.8 | 16.96 | 100.0 | Heavy 62-64 step passive fluid wallpaper (17ms 5K est) |
| `fluid4k-kyoto-sakura` | 222.8 | 45.50 | 43.4 | Heavy 62-64 step passive fluid wallpaper (46ms 5K est) |
| `fluid4k-liquid-mercury` | 79.5 | 16.29 | 48.0 | Heavy 62-64 step passive fluid wallpaper (16ms 5K est) |
| `fluid4k-mirror-rift` | 80.3 | 16.45 | 100.0 | Heavy 62-64 step passive fluid wallpaper (16ms 5K est) |
| `fluid4k-obsidian-oled` | 96.3 | 19.84 | 100.0 | Heavy 62-64 step passive fluid wallpaper (20ms 5K est) |
| `fractal-apollonian` | 351.4 | 75.86 | 100.0 | Heavy 76-200 step fractal raymarch hog (76ms 5K est, gw=False) |
| `fractal-julia-electric` | 61.7 | 16.21 | 100.0 | Heavy 76-200 step fractal raymarch hog (16ms 5K est, gw=True) |
| `fractal-kali-nebula` | 350.4 | 76.79 | 100.0 | Heavy 76-200 step fractal raymarch hog (77ms 5K est, gw=False) |
| `fractal-mandelbrot-deep` | 88.9 | 23.32 | 100.0 | Heavy 76-200 step fractal raymarch hog (23ms 5K est, gw=True) |
| `fractal-mandelbulb` | 192.1 | 38.12 | 100.0 | Heavy 76-200 step fractal raymarch hog (38ms 5K est, gw=False) |
| `fractal-menger-cathedral` | 152.9 | 32.65 | 100.0 | Heavy 76-200 step fractal raymarch hog (33ms 5K est, gw=False) |
| `gt3rs-liquid-livery` | 214.3 | 43.21 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (43ms 5K est) |
| `holo-cymatic-faraday` | 93.4 | 18.76 | 100.0 | Heavy/redundant holographic shader (19ms 5K est) |
| `holo-cymatic-macro` | 117.8 | 23.94 | 100.0 | Heavy/redundant holographic shader (24ms 5K est) |
| `holo-glass-plates` | 247.9 | 12.24 | 50.9 | Heavy/redundant holographic shader (12ms 5K est) |
| `holo-laser-matrix` | 392.1 | 19.02 | 100.0 | Heavy/redundant holographic shader (19ms 5K est) |
| `holo-laser-pyramid` | 408.0 | 19.63 | 100.0 | Heavy/redundant holographic shader (20ms 5K est) |
| `holo-laurids-gallery` | 146.8 | 30.39 | 100.0 | Heavy/redundant holographic shader (30ms 5K est) |
| `holo-liquid-bloom` | 95.5 | 4.55 | 54.0 | Heavy/redundant holographic shader (5ms 5K est) |
| `holo-liquid-laser-el` | 203.5 | 42.10 | 100.0 | Heavy/redundant holographic shader (42ms 5K est) |
| `holo-liquid-tiles` | 73.0 | 3.50 | 100.0 | Heavy/redundant holographic shader (4ms 5K est) |
| `holo-resin-vein` | 151.8 | 31.03 | 98.3 | Heavy/redundant holographic shader (31ms 5K est) |
| `holo-voxel-aurora` | 351.9 | 61.71 | 100.0 | Heavy/redundant holographic shader (62ms 5K est) |
| `holo-voxel-pulse` | 120.4 | 21.17 | 100.0 | Heavy/redundant holographic shader (21ms 5K est) |
| `holo-voxon-helix` | 27.7 | 4.89 | 45.5 | Heavy/redundant holographic shader (5ms 5K est) |
| `holo-voxon-megacity` | 149.6 | 7.08 | 35.3 | Heavy/redundant holographic shader (7ms 5K est) |
| `holo-voxon-orrery` | 111.3 | 5.41 | 39.2 | Heavy/redundant holographic shader (5ms 5K est) |
| `lumas-opart-sculpture` | 608.0 | 112.92 | 67.3 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (113ms 5K est) |
| `marine-specimen-trio` | 361.6 | 19.10 | 100.0 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (19ms 5K est) |
| `nasa-t38-freedom250` | 81.0 | 16.28 | 60.6 | Procedural fake-3D world/prop/vehicle or heavy raymarcher (16ms 5K est) |
| `neon-string-polyhedron` | 219.1 | 10.70 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `opt-amber-honeycomb-hive` | 127.0 | 6.02 | 100.0 | Redundant/overexposed Optical Matrix diffuser variant (gw=True) |
| `opt-biolum-jelly-ribs` | 119.6 | 5.68 | 85.2 | Redundant/overexposed Optical Matrix diffuser variant (gw=True) |
| `opt-champagne-fluted-reed` | 153.6 | 7.27 | 100.0 | Redundant/overexposed Optical Matrix diffuser variant (gw=True) |
| `opt-crimson-ember-diffuser` | 133.7 | 6.34 | 100.0 | Redundant/overexposed Optical Matrix diffuser variant (gw=True) |
| `opt-emerald-lattice-pulse` | 154.1 | 7.29 | 100.0 | Redundant/overexposed Optical Matrix diffuser variant (gw=True) |
| `opt-ice-fresnel-rings` | 229.9 | 10.84 | 100.0 | Redundant/overexposed Optical Matrix diffuser variant (gw=True) |
| `opt-monos-dual-optics` | 93.6 | 4.46 | 72.2 | Redundant/overexposed Optical Matrix diffuser variant (gw=True) |
| `opt-obsidian-prism-halo` | 111.7 | 5.31 | 100.0 | Redundant/overexposed Optical Matrix diffuser variant (gw=True) |
| `opt-opalescent-gyroid-beads` | 142.9 | 6.77 | 67.3 | Redundant/overexposed Optical Matrix diffuser variant (gw=True) |
| `opt-prism-refraction-curtain` | 130.7 | 6.20 | 80.1 | Redundant/overexposed Optical Matrix diffuser variant (gw=True) |
| `opt-ultraviolet-lissajous-grid` | 153.3 | 28.73 | 100.0 | Redundant/overexposed Optical Matrix diffuser variant (gw=True) |
| `ps1-soundscope` | 360.6 | 18.57 | 100.0 | Passive console wallpaper / low-contrast ribbons (19ms 5K est) |
| `ps2-bios-clock` | 445.5 | 21.93 | 97.2 | Passive console wallpaper / low-contrast ribbons (22ms 5K est) |
| `ps2-towers-orbs` | 272.8 | 53.92 | 100.0 | Passive console wallpaper / low-contrast ribbons (54ms 5K est) |
| `ps3-canyon-waves` | 129.2 | 26.93 | 90.5 | Passive console wallpaper / low-contrast ribbons (27ms 5K est) |
| `ps3-gaia-earth` | 650.7 | 30.53 | 82.9 | Passive console wallpaper / low-contrast ribbons (31ms 5K est) |
| `ps3-horizon-amber` | 141.6 | 29.32 | 74.4 | Passive console wallpaper / low-contrast ribbons (29ms 5K est) |
| `ps3-xmb-autumn` | 182.6 | 9.00 | 100.0 | Passive console wallpaper / low-contrast ribbons (9ms 5K est) |
| `ps3-xmb-classic` | 243.7 | 11.99 | 100.0 | Passive console wallpaper / low-contrast ribbons (12ms 5K est) |
| `ps3-xmb-obsidian` | 174.6 | 8.61 | 100.0 | Passive console wallpaper / low-contrast ribbons (9ms 5K est) |
| `ps4-20th-anniversary` | 83.2 | 4.04 | 100.0 | Passive console wallpaper / low-contrast ribbons (4ms 5K est) |
| `ps4-flow-curtain` | 98.1 | 17.32 | 62.7 | Passive console wallpaper / low-contrast ribbons (17ms 5K est) |
| `ps5-30th-anniversary` | 143.0 | 6.93 | 42.8 | Passive console wallpaper / low-contrast ribbons (7ms 5K est) |
| `ps5-30th-ps1` | 57.3 | 2.80 | 87.3 | Passive console wallpaper / low-contrast ribbons (3ms 5K est) |
| `ps5-30th-ps2` | 300.2 | 15.08 | 81.9 | Passive console wallpaper / low-contrast ribbons (15ms 5K est) |
| `ps5-30th-ps3` | 186.4 | 9.22 | 100.0 | Passive console wallpaper / low-contrast ribbons (9ms 5K est) |
| `ps5-30th-ps4` | 309.2 | 14.90 | 74.8 | Passive console wallpaper / low-contrast ribbons (15ms 5K est) |
| `ps5-cosmic-nebula` | 126.0 | 5.98 | 100.0 | Passive console wallpaper / low-contrast ribbons (6ms 5K est) |
| `ps5-dualsense-symbols` | 110.3 | 5.30 | 75.1 | Passive console wallpaper / low-contrast ribbons (5ms 5K est) |
| `ps5-golden-stardust` | 221.6 | 10.87 | 100.0 | Passive console wallpaper / low-contrast ribbons (11ms 5K est) |
| `ps5-midnight-edge` | 161.6 | 7.85 | 100.0 | Passive console wallpaper / low-contrast ribbons (8ms 5K est) |
| `psp-liquid-silk` | 218.5 | 10.80 | 100.0 | Passive console wallpaper / low-contrast ribbons (11ms 5K est) |
| `psvita-aqua-wave` | 169.9 | 8.57 | 64.2 | Passive console wallpaper / low-contrast ribbons (9ms 5K est) |
| `topo-blueprint-survey` | 200.1 | 9.44 | 100.0 | Static cartographic relief map / redundant Atlas shader (9ms 5K est) |
| `topo-copper-engraving` | 181.5 | 8.57 | 100.0 | Static cartographic relief map / redundant Atlas shader (9ms 5K est) |
| `topo-coral-atoll` | 203.8 | 9.62 | 89.7 | Static cartographic relief map / redundant Atlas shader (10ms 5K est) |
| `topo-emerald-terraces` | 157.0 | 7.43 | 100.0 | Static cartographic relief map / redundant Atlas shader (7ms 5K est) |
| `topo-glacier-icesheet` | 251.8 | 11.86 | 100.0 | Static cartographic relief map / redundant Atlas shader (12ms 5K est) |
| `topo-gold-leaf-relief` | 221.7 | 10.45 | 100.0 | Static cartographic relief map / redundant Atlas shader (10ms 5K est) |
| `topo-hologram-table` | 485.7 | 98.47 | 100.0 | Static cartographic relief map / redundant Atlas shader (98ms 5K est) |
| `topo-japanese-sumi` | 274.3 | 12.92 | 99.0 | Static cartographic relief map / redundant Atlas shader (13ms 5K est) |
| `topo-karst-canyon` | 193.6 | 9.14 | 100.0 | Static cartographic relief map / redundant Atlas shader (9ms 5K est) |
| `topo-kinetic-sandtable` | 211.7 | 9.99 | 100.0 | Static cartographic relief map / redundant Atlas shader (10ms 5K est) |
| `topo-lidar-pointcloud` | 398.6 | 81.87 | 100.0 | Static cartographic relief map / redundant Atlas shader (82ms 5K est) |
| `topo-lunar-crater` | 164.7 | 7.79 | 52.9 | Static cartographic relief map / redundant Atlas shader (8ms 5K est) |
| `topo-martian-canyon` | 352.7 | 71.99 | 100.0 | Static cartographic relief map / redundant Atlas shader (72ms 5K est) |
| `topo-solar-photosphere` | 160.4 | 7.59 | 100.0 | Static cartographic relief map / redundant Atlas shader (8ms 5K est) |
| `topo-stepped-wood-model` | 219.8 | 10.37 | 100.0 | Static cartographic relief map / redundant Atlas shader (10ms 5K est) |
| `topo-swiss-alpine` | 284.2 | 13.38 | 100.0 | Static cartographic relief map / redundant Atlas shader (13ms 5K est) |
| `topo-volcanic-caldera` | 224.8 | 46.21 | 100.0 | Static cartographic relief map / redundant Atlas shader (46ms 5K est) |

### 3C. Demoted `hardware` (133)
| ID | Phase 0 `rawSwiftMs` | Phase 0 `gpu5kEstMs` | `kin` | Reason |
| :--- | ---: | ---: | ---: | :--- |
| `bench-analog-warmth` | 5.4 | 5.12 | 32.8 | Curated cull — redundant/filler hardware/chart variant (kin=32.8) |
| `bench-aura-eq` | 7.3 | 6.92 | 40.4 | Curated cull — redundant/filler hardware/chart variant (kin=40.4) |
| `bench-core-comp` | 1.7 | 1.61 | 100.0 | Low kinetic / glowing wallpaper (kin=100.0, trD=0.5683) |
| `bench-dual-curve-eq` | 3.7 | 3.51 | 38.7 | Curated cull — redundant/filler hardware/chart variant (kin=38.7) |
| `bench-equinox-phaser` | 3.0 | 2.84 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `bench-flux-widener` | 5.4 | 5.12 | 13.3 | Low kinetic / glowing wallpaper (kin=13.3, trD=0.0181) |
| `bench-harmonic-eq` | 4.0 | 3.79 | 38.0 | Curated cull — redundant/filler hardware/chart variant (kin=38.0) |
| `bench-precision-comp` | 4.1 | 3.88 | 55.0 | Curated cull — redundant/filler hardware/chart variant (kin=55.0) |
| `bench-reflect-reverb` | 6.0 | 5.68 | 31.9 | Curated cull — redundant/filler hardware/chart variant (kin=31.9) |
| `bench-stereo-pro` | 5.7 | 5.40 | 21.2 | Curated cull — redundant/filler hardware/chart variant (kin=21.2) |
| `bench-velvet-tube` | 7.9 | 7.48 | 5.7 | Low kinetic / glowing wallpaper (kin=5.7, trD=0.0054) |
| `bifrost` | 3.7 | 3.70 | 0.0 | Bare-bones/blank AudioMotion spectrum preset without hardware craft |
| `blueprint` | 3.4 | 3.40 | 0.0 | Bare-bones/blank AudioMotion spectrum preset without hardware craft |
| `car-alpine-3331` | 144.6 | 137.00 | 9.1 | Low kinetic / glowing wallpaper (kin=9.1, trD=0.0118) |
| `car-alpine-7909` | 2185.0 | 2070.09 | 46.4 | Sluggish Skia Canvas 2D car deck (2185ms raw SwiftShader) |
| `car-alpine-cda9887` | 257.0 | 243.48 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `car-alpine-iva` | 500.5 | 474.18 | 79.8 | Curated cull — redundant/filler hardware/chart variant (kin=79.8) |
| `car-audiocontrol-eqs` | 303.7 | 287.73 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `car-blaupunkt-bremen` | 243.7 | 230.88 | 37.3 | Curated cull — redundant/filler hardware/chart variant (kin=37.3) |
| `car-clarion-drz9255` | 1117.3 | 1058.54 | 100.0 | Sluggish Skia Canvas 2D car deck (1117ms raw SwiftShader) |
| `car-clarion-eqs` | 235.4 | 223.02 | 68.1 | Curated cull — redundant/filler hardware/chart variant (kin=68.1) |
| `car-clarion-vrx` | 220.9 | 209.28 | 60.0 | Curated cull — redundant/filler hardware/chart variant (kin=60.0) |
| `car-cyber-hud` | 487.6 | 461.96 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `car-cyber-kitt` | 154.9 | 146.75 | 76.1 | Curated cull — redundant/filler hardware/chart variant (kin=76.1) |
| `car-denon-dct` | 313.2 | 296.73 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `car-eclipse-dsp` | 1068.3 | 1012.12 | 98.5 | Sluggish Skia Canvas 2D car deck (1068ms raw SwiftShader) |
| `car-jdm-s2000-cluster` | 234.7 | 222.36 | 64.2 | Curated cull — redundant/filler hardware/chart variant (kin=64.2) |
| `car-jdm-tower` | 2172.8 | 2058.53 | 47.0 | Sluggish Skia Canvas 2D car deck (2173ms raw SwiftShader) |
| `car-jvc-kameleon` | 1307.7 | 1238.93 | 45.8 | Sluggish Skia Canvas 2D car deck (1308ms raw SwiftShader) |
| `car-kenwood-kdc` | 331.2 | 313.78 | 79.3 | Curated cull — redundant/filler hardware/chart variant (kin=79.3) |
| `car-kenwood-kvt819` | 247.5 | 234.48 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `car-mcintosh-mx406` | 674.2 | 638.74 | 47.6 | Sluggish Skia Canvas 2D car deck (674ms raw SwiftShader) |
| `car-panasonic-tube` | 1205.9 | 1142.48 | 31.0 | Sluggish Skia Canvas 2D car deck (1206ms raw SwiftShader) |
| `car-pioneer-carrozzeria` | 281.4 | 266.60 | 70.8 | Curated cull — redundant/filler hardware/chart variant (kin=70.8) |
| `car-pioneer-deh-p9400mp` | 608.8 | 576.78 | 87.0 | Sluggish Skia Canvas 2D car deck (609ms raw SwiftShader) |
| `car-pioneer-oel` | 1209.9 | 1146.27 | 96.8 | Sluggish Skia Canvas 2D car deck (1210ms raw SwiftShader) |
| `car-sony-blackpanel` | 651.4 | 617.14 | 87.3 | Sluggish Skia Canvas 2D car deck (651ms raw SwiftShader) |
| `car-sony-cdx-m8800` | 165.8 | 157.08 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `car-sony-xe90mk2` | 112.8 | 106.87 | 7.8 | Low kinetic / glowing wallpaper (kin=7.8, trD=0.0107) |
| `car-sony-xplod-m630` | 1493.3 | 1414.77 | 89.2 | Sluggish Skia Canvas 2D car deck (1493ms raw SwiftShader) |
| `car-sony-xr-c900` | 232.9 | 220.65 | 58.1 | Curated cull — redundant/filler hardware/chart variant (kin=58.1) |
| `chladni-plate` | 2.4 | 2.27 | 33.4 | Curated cull — redundant/filler hardware/chart variant (kin=33.4) |
| `chromatic-wheel` | 0.8 | 0.76 | 0.0 | Low kinetic / glowing wallpaper (kin=0.0, trD=0.0000) |
| `classic-hifi` | 2.4 | 2.40 | 0.0 | Bare-bones/blank AudioMotion spectrum preset without hardware craft |
| `deep-current` | 5.1 | 5.10 | 0.0 | Bare-bones/blank AudioMotion spectrum preset without hardware craft |
| `dieter` | 2.2 | 2.20 | 0.0 | Bare-bones/blank AudioMotion spectrum preset without hardware craft |
| `ember-glow` | 2.5 | 2.50 | 0.0 | Bare-bones/blank AudioMotion spectrum preset without hardware craft |
| `emerald-lab` | 14.4 | 14.40 | 0.0 | Bare-bones/blank AudioMotion spectrum preset without hardware craft |
| `glacier` | 8.6 | 8.60 | 0.0 | Bare-bones/blank AudioMotion spectrum preset without hardware craft |
| `harmonic-spiral` | 67.4 | 63.86 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `hifi8-beosound` | 25.3 | 23.97 | 66.6 | Curated cull — redundant/filler hardware/chart variant (kin=66.6) |
| `hifi8-braun` | 12.3 | 11.65 | 74.0 | Curated cull — redundant/filler hardware/chart variant (kin=74.0) |
| `hifi8-luxman` | 18.4 | 17.43 | 62.0 | Curated cull — redundant/filler hardware/chart variant (kin=62.0) |
| `hifi8-revox` | 14.2 | 13.45 | 40.6 | Curated cull — redundant/filler hardware/chart variant (kin=40.6) |
| `hifi8-studer` | 39.0 | 36.95 | 28.6 | Curated cull — redundant/filler hardware/chart variant (kin=28.6) |
| `horizon-line` | 10.5 | 10.50 | 0.0 | Bare-bones/blank AudioMotion spectrum preset without hardware craft |
| `hw-dorrough-40a` | 555.3 | 526.10 | 13.0 | Low kinetic / glowing wallpaper (kin=13.0, trD=0.0195) |
| `hw-model-8200` | 244.2 | 231.36 | 35.9 | Curated cull — redundant/filler hardware/chart variant (kin=35.9) |
| `hw-sdp-777` | 168.6 | 159.73 | 78.7 | Curated cull — redundant/filler hardware/chart variant (kin=78.7) |
| `hw-seq-333` | 16.6 | 15.73 | 0.0 | Low kinetic / glowing wallpaper (kin=0.0, trD=0.0000) |
| `hw-seq-411` | 11.9 | 11.27 | 72.4 | Curated cull — redundant/filler hardware/chart variant (kin=72.4) |
| `hw-seq-711` | 15.1 | 14.31 | 0.0 | Low kinetic / glowing wallpaper (kin=0.0, trD=0.0000) |
| `hw-str-d2020` | 13.2 | 12.51 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `hw-ta-e1000` | 17.4 | 16.48 | 71.3 | Curated cull — redundant/filler hardware/chart variant (kin=71.3) |
| `liquid-silk` | 3.1 | 2.94 | 100.0 | Low kinetic / glowing wallpaper (kin=100.0, trD=0.4043) |
| `loudness-radar` | 1.1 | 1.04 | 11.1 | Low kinetic / glowing wallpaper (kin=11.1, trD=0.0190) |
| `melodic-bloom` | 2.0 | 2.00 | 0.0 | Bare-bones/blank AudioMotion spectrum preset without hardware craft |
| `meq-atmos` | 17.2 | 16.30 | 76.4 | Curated cull — redundant/filler hardware/chart variant (kin=76.4) |
| `meq-baxandall` | 11.0 | 10.42 | 57.0 | Curated cull — redundant/filler hardware/chart variant (kin=57.0) |
| `meq-klark31` | 8.2 | 7.77 | 61.6 | Curated cull — redundant/filler hardware/chart variant (kin=61.6) |
| `meq-weiss` | 10.6 | 10.04 | 57.0 | Curated cull — redundant/filler hardware/chart variant (kin=57.0) |
| `mod-buchla-200e` | 7.8 | 7.39 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `mod-eurorack-clouds` | 13.2 | 12.51 | 93.2 | Curated cull — redundant/filler hardware/chart variant (kin=93.2) |
| `mod-fairlight-cmi` | 11.2 | 10.61 | 45.5 | Curated cull — redundant/filler hardware/chart variant (kin=45.5) |
| `mod-moog-system55` | 2.3 | 2.18 | 75.0 | Curated cull — redundant/filler hardware/chart variant (kin=75.0) |
| `mod-tb303-acid` | 3.4 | 3.22 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `mod-tektronix-xy` | 24.6 | 23.31 | 14.8 | Low kinetic / glowing wallpaper (kin=14.8, trD=0.0231) |
| `multiband-correlometer` | 1.0 | 0.95 | 13.1 | Low kinetic / glowing wallpaper (kin=13.1, trD=0.0238) |
| `ndsp-cepstrum` | 7.1 | 6.73 | 53.4 | Curated cull — redundant/filler hardware/chart variant (kin=53.4) |
| `ndsp-chordwheel` | 7.8 | 7.39 | 44.3 | Curated cull — redundant/filler hardware/chart variant (kin=44.3) |
| `ndsp-dynhist` | 15.5 | 14.68 | 51.8 | Curated cull — redundant/filler hardware/chart variant (kin=51.8) |
| `ndsp-iso226` | 9.3 | 8.81 | 82.2 | Curated cull — redundant/filler hardware/chart variant (kin=82.2) |
| `ndsp-overtones` | 8.1 | 7.67 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `ndsp-polarfield` | 11.5 | 10.90 | 69.1 | Curated cull — redundant/filler hardware/chart variant (kin=69.1) |
| `ndsp-stems` | 22.0 | 20.84 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `ndsp-transient` | 8.7 | 8.24 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `ndsp-waterfall` | 15.2 | 14.40 | 55.2 | Curated cull — redundant/filler hardware/chart variant (kin=55.2) |
| `ndsp-wavelet` | 21.0 | 19.90 | 66.8 | Curated cull — redundant/filler hardware/chart variant (kin=66.8) |
| `obsidian` | 3.6 | 3.60 | 0.0 | Bare-bones/blank AudioMotion spectrum preset without hardware craft |
| `orbital-halo` | 3.5 | 3.32 | 100.0 | Low kinetic / glowing wallpaper (kin=100.0, trD=0.2018) |
| `pcb-10band-lm3915` | 11.9 | 11.27 | 1.7 | Flat static schematic PCB diagram (kin=1.7, gw=True) |
| `pcb-3band-analog` | 15.5 | 14.68 | 5.7 | Flat static schematic PCB diagram (kin=5.7, gw=True) |
| `pcb-kicad-xray` | 4.8 | 4.55 | 3.2 | Flat static schematic PCB diagram (kin=3.2, gw=True) |
| `pcb-msgeq7-smd` | 9.2 | 8.72 | 1.3 | Flat static schematic PCB diagram (kin=1.3, gw=True) |
| `pcb-tube-opamp-hybrid` | 23.5 | 22.26 | 2.6 | Flat static schematic PCB diagram (kin=2.6, gw=True) |
| `phosphor-scope` | 2.4 | 2.27 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `polar-stereo` | 1.7 | 1.61 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `prism-silk` | 5.9 | 5.90 | 0.0 | Bare-bones/blank AudioMotion spectrum preset without hardware craft |
| `ridge-horizon` | 5.8 | 5.49 | 87.7 | Curated cull — redundant/filler hardware/chart variant (kin=87.7) |
| `solaris` | 2.3 | 2.30 | 0.0 | Bare-bones/blank AudioMotion spectrum preset without hardware craft |
| `spec-afm-topo` | 11.7 | 11.08 | 99.3 | Curated cull — redundant/filler hardware/chart variant (kin=99.3) |
| `spec-bode-fra` | 19.0 | 18.00 | 59.2 | Curated cull — redundant/filler hardware/chart variant (kin=59.2) |
| `spec-cern-calorimeter` | 25.5 | 24.16 | 81.2 | Curated cull — redundant/filler hardware/chart variant (kin=81.2) |
| `spec-chromatograph-gc` | 9.8 | 9.28 | 34.6 | Curated cull — redundant/filler hardware/chart variant (kin=34.6) |
| `spec-cryo-qubit` | 19.0 | 18.00 | 50.0 | Curated cull — redundant/filler hardware/chart variant (kin=50.0) |
| `spec-curve-tracer` | 12.9 | 12.22 | 90.6 | Curated cull — redundant/filler hardware/chart variant (kin=90.6) |
| `spec-echelle-astro` | 10.5 | 9.95 | 12.5 | Low kinetic / glowing wallpaper (kin=12.5, trD=0.0173) |
| `spec-emi-receiver` | 14.0 | 13.26 | 55.1 | Curated cull — redundant/filler hardware/chart variant (kin=55.1) |
| `spec-fluorescence` | 11.0 | 10.42 | 68.9 | Low kinetic / glowing wallpaper (kin=68.9, trD=0.0880) |
| `spec-ftir` | 10.1 | 9.57 | 52.2 | Curated cull — redundant/filler hardware/chart variant (kin=52.2) |
| `spec-gamma-mca` | 10.2 | 9.66 | 65.0 | Curated cull — redundant/filler hardware/chart variant (kin=65.0) |
| `spec-icp-oes` | 9.6 | 9.10 | 79.5 | Low kinetic / glowing wallpaper (kin=79.5, trD=0.1109) |
| `spec-impedance-lcr` | 17.0 | 16.11 | 65.4 | Curated cull — redundant/filler hardware/chart variant (kin=65.4) |
| `spec-interferometer` | 29.8 | 28.23 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `spec-lockin-amp` | 11.2 | 10.61 | 44.0 | Curated cull — redundant/filler hardware/chart variant (kin=44.0) |
| `spec-logic-state` | 18.4 | 17.43 | 34.2 | Curated cull — redundant/filler hardware/chart variant (kin=34.2) |
| `spec-mass-tof` | 18.5 | 17.53 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `spec-mso-mixed` | 21.1 | 19.99 | 100.0 | Curated cull — redundant/filler hardware/chart variant (kin=100.0) |
| `spec-nmr` | 19.2 | 18.19 | 43.6 | Curated cull — redundant/filler hardware/chart variant (kin=43.6) |
| `spec-phase-noise` | 18.1 | 17.15 | 37.5 | Curated cull — redundant/filler hardware/chart variant (kin=37.5) |
| `spec-raman` | 12.5 | 11.84 | 63.6 | Curated cull — redundant/filler hardware/chart variant (kin=63.6) |
| `spec-rf-constellation` | 17.3 | 16.39 | 44.6 | Curated cull — redundant/filler hardware/chart variant (kin=44.6) |
| `spec-sem-microscope` | 11.6 | 10.99 | 37.8 | Low kinetic / glowing wallpaper (kin=37.8, trD=0.0468) |
| `spec-tdr-cable` | 18.2 | 17.24 | 48.6 | Curated cull — redundant/filler hardware/chart variant (kin=48.6) |
| `spec-uvvis` | 16.0 | 15.16 | 69.5 | Curated cull — redundant/filler hardware/chart variant (kin=69.5) |
| `spec-xrd` | 23.9 | 22.64 | 55.4 | Curated cull — redundant/filler hardware/chart variant (kin=55.4) |
| `spectrogram` | 1.7 | 1.61 | 1.3 | Near-black idle output (lum=0.4) & low kinetic score (1.29) |
| `stereo-cascade` | 3.4 | 3.40 | 0.0 | Bare-bones/blank AudioMotion spectrum preset without hardware craft |
| `tonal-balance` | 1.4 | 1.33 | 63.9 | Overexposed clipped white frame (55.5% highlight clip) |
| `tonnetz-harmony` | 1.8 | 1.71 | 50.7 | Curated cull — redundant/filler hardware/chart variant (kin=50.7) |
| `tungsten` | 2.8 | 2.80 | 0.0 | Bare-bones/blank AudioMotion spectrum preset without hardware craft |
| `vectorscope` | 1.0 | 0.95 | 65.8 | Curated cull — redundant/filler hardware/chart variant (kin=65.8) |
| `velvet-pulse` | 1.7 | 1.70 | 0.0 | Bare-bones/blank AudioMotion spectrum preset without hardware craft |
