# Sonora — Audio Spectrum Studio

Precision desktop & browser real-time audio spectrum analyzer, **ITU-R BS.1770-4 / EBU R128 mastering meter suite**, **photorealistic machined Hi-Fi hardware decks**, **scientific lab spectrometers**, **effortless system/app/browser audio capture**, and **on-demand 3D WebGL visual environments**.

## Architecture

- **Server & Entry**: `server.mjs` (local HTTP server on port 3000), `app/main.js` + `app/preload.js` (Electron desktop shell), `app/build-preview.mjs` (standalone single-file offline HTML bundler).
- **Audio & DSP Pipeline**: `app/renderer/audio-engine.js` (multi-resolution FFT, `AudioWorklet`, 5-band parametric EQ, convolver, limiter), `app/renderer/wasm-dsp.js` (synchronous inlined WebAssembly SIMD128 kernel), `app/renderer/dynamics-tuner.js` (universal audio conditioning & sensitivity curve).
- **Rendering Engines**:
  - `audiomotion-analyzer` — Octave & continuous real-time RTA spectrums.
  - `app/renderer/canvas-engine.js` — Zero-allocation High-DPI 2D engine coordinating 35+ modular suites including `lab-spectrometer-suite.js` (30 laboratory spectrometers & instruments), `photoreal-hifi-suite.js`, `mastering-eq-suite.js`, `car-audio-decks.js`, `cinematic-worlds-suite.js`, `skunkworks-suite.js`, `luxury-automotive-suite.js`, `circuit-pcb-suite.js`, and more.
  - `app/renderer/webgl-engine.js` + `app/renderer/topo-shaders.js` — Strict on-demand 3D WebGL shader engine (0 MB VRAM when dormant) including the 20-preset **Topographical Atlas**, **Holographic & Kinetic Light**, **4K Fluid Horizons**, **Fractal Geometry**, and live **Custom GLSL Shader Studio**.
- **Visuals Studio Atlas & Taxonomy**:
  - `app/renderer/presets.js` — Canonical registry of all **483** presets (`347` 2D/AudioMotion + `136` 3D WebGL) across **46** curated suites.
  - `app/renderer/gallery-taxonomy.js` — Pure taxonomy, 7-Realm hierarchy, multi-token instant search, engine filtering, and sorting logic.
  - `app/renderer/scene-plates.js` + `app/renderer/plates/` — High-resolution photographic & art plate loader with studio alpha-keying.

## Commands

```bash
npm run dev       # Start local web server on http://localhost:3000
npm run build     # Build standalone offline bundle (sonora-standalone.html)
npm run lint      # Run Node syntax checks across all JS/MJS modules
npm test          # Run unit tests (taxonomy, visual helpers, audio router)
```
