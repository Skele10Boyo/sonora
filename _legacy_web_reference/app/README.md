# Sonora — Audio Spectrum Studio

Precision desktop & browser real-time audio spectrum analyzer, **ITU-R BS.1770-4 / EBU R128 mastering meter suite**, **photorealistic machined Hi-Fi hardware decks**, **scientific lab spectrometers**, **effortless system/app/browser audio capture**, and **on-demand 3D WebGL visual environments**.

## Architecture

- **Server & Entry**: `server.mjs` (local HTTP server on port 3000), `app/desktop/main.cjs` + `app/desktop/preload.cjs` + `app/desktop/smtc-bridge.cjs` (Electron desktop shell, Windows 11 SMTC & Pop-Out Control Deck), `app/build-preview.mjs` (standalone single-file offline HTML bundler).
- **Audio & DSP Pipeline**: `app/renderer/audio-engine.js` (multi-resolution FFT, `AudioWorklet`, 5-band parametric EQ, convolver, limiter), `app/renderer/ir-loader.js` (custom 1/2/4-ch True-Stereo `.wav` IR loader), `app/renderer/autoeq-parser.js` (AutoEQ parametric & GraphicEQ `.txt` calibration), `app/renderer/r128-meter.js` (BS.1770-4 / EBU R128 loudness, True Peak, correlation & crest), `app/renderer/beat-key-worklet.js` (real-time BPM & Krumhansl-Kessler key/chroma), `app/renderer/midi-controller.js` (`30`-target Web MIDI Learn), `app/renderer/wasm-dsp.js` (synchronous inlined WebAssembly SIMD128 kernel), `app/renderer/dynamics-tuner.js` (universal audio conditioning & sensitivity curve).
- **Rendering Engines**:
  - `audiomotion-analyzer` — Octave & continuous real-time RTA spectrums.
  - `app/renderer/canvas-engine.js` — Zero-allocation High-DPI 2D engine coordinating 6 active suites: `lab-spectrometer-suite.js` (`TEKTRONIX RSA5126B` `512×256` DPX), `lab-r128-suite.js` (`1/12-Oct Transfer & Coherence Lab`, `EBU R128 Loudness Radar & Goniometer`), `heritage-dsp-decks.js` (`SDP-EP9ES`, `CDP-R10`), `mastering-eq-suite.js`, `car-audio-decks.js`, and `sony-decks.js`.
  - `app/renderer/webgl-engine.js` + `app/renderer/topo-shaders.js` + `app/renderer/optical-matrix-shaders.js` — On-demand 3D WebGL shader engine running 9 active RGSS-antialiased 5K shaders (including hidden-line occluded DEM `topo-wireframe-valley` and continuous 60–240 Hz `holo-voxel-ribbon`).
  - `app/renderer/cinema-engine.js` + `app/renderer/cinema-scenes-signature.js` + `app/renderer/cinema-scenes-soundart.js` — Three.js HDR Cinema 3D engine running 16 active flagships (including 4 new signature 5K environments, zero-copper `ferrofluid-crown`, and grounded twilight `Horizon Highway`).
- **Visuals Studio Atlas & Taxonomy**:
  - `app/renderer/presets.js` — Canonical registry of all **43** active presets (`16` Cinema 3D, `9` WebGL2, `18` Hardware Decks & Lab Instruments, `0` archive).
  - `app/renderer/gallery-taxonomy.js` — Pure taxonomy, 3-Realm hierarchy, multi-token instant search, engine filtering, and sorting logic.
  - `app/renderer/eq-canvas-interaction.js` & `app/renderer/studio-scenes-bank.js` — Interactive Pro-Q EQ canvas (`eq5` & `peq4`) and 8 Studio Showcase Scenes (`Alt+1–8`) with Bar-Quantized Setlist Director.

## Commands

```bash
npm run dev       # Start local web server on http://localhost:3000
npm run build     # Build clean native inline standalone bundle (sonora-standalone.html)
npm run lint      # Run Node syntax checks across all JS/MJS/CJS modules
npm test          # Run unit tests (integrity, cinema3d, taxonomy, Phase 7 & 8, desktop packaging)
```
