# Sonora — Audio Spectrum Studio

Precision desktop & browser real-time audio spectrum analyzer, **ITU-R BS.1770-4 / EBU R128 mastering meter suite**, **photorealistic machined Hi-Fi hardware decks**, **scientific lab spectrometers**, **effortless system/app/browser audio capture**, and **on-demand 3D WebGL visual environments**.

## Architecture

- **Server & Entry**: `server.mjs` (local HTTP server on port 3000), `app/desktop/main.cjs` + `app/desktop/preload.cjs` + `app/desktop/smtc-bridge.cjs` (Electron desktop shell, Windows 11 SMTC & Pop-Out Control Deck), `app/build-preview.mjs` (standalone single-file offline HTML bundler).
- **Audio & DSP Pipeline**: `app/renderer/audio-engine.js` (multi-resolution FFT, `AudioWorklet`, 5-band parametric EQ, convolver, limiter), `app/renderer/ir-loader.js` (custom 1/2/4-ch True-Stereo `.wav` IR loader), `app/renderer/autoeq-parser.js` (AutoEQ parametric & GraphicEQ `.txt` calibration), `app/renderer/r128-meter.js` (BS.1770-4 / EBU R128 loudness, True Peak, correlation & crest), `app/renderer/beat-key-worklet.js` (real-time BPM & Krumhansl-Kessler key/chroma), `app/renderer/midi-controller.js` (`30`-target Web MIDI Learn), `app/renderer/wasm-dsp.js` (synchronous inlined WebAssembly SIMD128 kernel), `app/renderer/dynamics-tuner.js` (universal audio conditioning & sensitivity curve).
- **Rendering Engines**:
  - `audiomotion-analyzer` — Octave & continuous real-time RTA spectrums.
  - `app/renderer/canvas-engine.js` — Zero-allocation High-DPI 2D engine coordinating modular suites including `lab-spectrometer-suite.js` (`TEKTRONIX RSA5126B` `512×256` DPX), `lab-r128-suite.js` (`1/12-Oct Transfer & Coherence Lab`, `EBU R128 Loudness Radar & Goniometer`), `heritage-dsp-decks.js` (`SDP-EP9ES`, `CDP-R10`), `mastering-eq-suite.js`, `car-audio-decks.js`, `sony-decks.js`, and lazy-loaded archived suites.
  - `app/renderer/webgl-engine.js` + `app/renderer/topo-shaders.js` — On-demand 3D WebGL shader engine running 9 active RGSS-antialiased shaders.
  - `app/renderer/cinema-engine.js` + `app/renderer/cinema-scenes-soundart-v2.js` — Three.js HDR Cinema 3D engine running 14 active flagships.
- **Visuals Studio Atlas & Taxonomy**:
  - `app/renderer/presets.js` — Canonical registry of all **533** presets (`41` active / `492` archive: `14` Cinema 3D, `9` WebGL2, `18` Hardware Decks & Lab Instruments).
  - `app/renderer/gallery-taxonomy.js` — Pure taxonomy, 7-Realm hierarchy, multi-token instant search, engine filtering, and sorting logic.

## Commands

```bash
npm run dev       # Start local web server on http://localhost:3000
npm run build     # Build standalone offline bundle (sonora-standalone.html + 3 per-engine archive chunks: sonora-archive-webgl.js, sonora-archive-cinema.js, sonora-archive-canvas.js)
npm run lint      # Run Node syntax checks across all JS/MJS/CJS modules
npm test          # Run unit tests (integrity, cinema3d, taxonomy, Phase 7 pro-audio, desktop packaging)
```
