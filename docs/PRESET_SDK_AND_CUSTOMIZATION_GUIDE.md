# Sonora Preset SDK & Customization Guide

Sonora includes a first-class, **public Preset Studio (`Shift+A` or topbar `Studio` button)** and **Preset SDK (`app/renderer/preset-sdk.js`)** so every user can customize visuals, recolor vintage VFD decks, author `#include <sonora/...>` GLSL shaders, tune audio ballistics, and share presets as portable `.sonora-preset.json` files.

## 1. Opening the Preset Studio (`Shift+A`)

- Click **Studio** in the top bar or press **`Shift+A`** (rebindable in `?` Shortcuts).
- **Customize & Variant**: Adjust live macro sliders, optical exposure/bloom/contrast/reactivity, VFD phosphor theme (`futaba-cyan`, `sony-ice-blue`, `es-amber`, `crimson-peak`, `alpine-emerald`, `phosphor-green`), and chassis finish (`obsidian`, `champagne-gold`, `brushed-silver`, `brushed-titanium`). Save changes as a reusable user variant (`sonora.userPresets`) or reset back to factory defaults.
- **Shader Workshop**: Start from `harmonic-raymarcher`, `cqt-ribbon`, or `caustic-field`, insert reusable `#include <sonora/...>` modules (`math`, `sdf_aa`, `noise_curl`, `optics_dispersion`, `blackbody`), click **Compile & Preview** for non-destructive live preview with line-mapped diagnostics (`role="alert"`), and save as a custom preset.
- **Share & Optics**: Export/import `.sonora-preset.json` files (drag-and-drop supported anywhere on the window) and monitor real-time Optical Balance telemetry (FPS, frame time, draw calls, memory, harmonic vs percussive energy).

## 2. Authoring Presets with `defineSonoraPreset()`

```js
import { defineSonoraPreset } from './preset-sdk.js';

defineSonoraPreset({
  id: 'custom-aurora-scope',
  name: 'Aurora Scope',
  engine: 'webgl', // 'canvas' | 'webgl' | 'cinema3d'
  category: 'Optical Matrix & Diffuser Light',
  tag: 'Custom GLSL harmonic scope',
  accent: '#38bdf8',
  stationaryCamera: true,
  macros: [
    { id: 'glowGain', label: 'Glow Gain', min: 0.2, max: 2.0, default: 1.0, step: 0.05, unit: 'x' },
  ],
  fragmentShader: `
    #include <sonora/blackbody>
    void main() {
      vec2 uv = gl_FragCoord.xy / max(vec2(1.0), uRes);
      float spec = fft(uv.x);
      vec3 col = sonoraBlackbody(1600.0 + spec * 4800.0) * (0.25 + uFastTransient * 0.8 + uPunchGroove * 0.4);
      gl_FragColor = vec4(acesToneMap(col), 1.0);
    }
  `,
});
```

### Reusable Building Blocks
- **VFD Optics Kit (`app/renderer/vfd-optics-kit.js`)**: Anodized chassis plates, recessed smoked acrylic windows, hexagonal anode micro-mesh & tungsten filaments, phosphor bar matrices, 7×5 dot-matrix bitmap text, and motorized volume dials (zero per-cell `shadowBlur`, `DeckPlateCache`-ready).
- **GLSL Stdlib (`app/renderer/glsl-stdlib.js`)**: `#include <sonora/...>` preprocessor with line-mapped compile error diagnostics, WebGL 1 safe derivative helpers, and NaN/Inf-immune HDR clamping.
- **PBR Surface Kit (`app/renderer/pbr-surface-kit.js`) & Planar Reflection (`app/renderer/planar-reflection.js`)**: Cached brushed metals, walnut woodgrain, grooved obsidian baffles, and crisp planar mirror floors.

## 3. Audio Calibration, Ballistics & Shortcuts

- **3-Band Dynamic EQ (`Shift+E`)**: Expand **Dynamic EQ (3-Band)** to control Low Boom (`85 Hz`), Presence (`4.2 kHz`), and Air Shelf (`11.5 kHz`) thresholds and dynamic range (`-12` to `+6 dB`).
- **Orthogonal Room / Speaker EQ (`Shift+E`)**: Import REW `.txt`, Equalizer APO, or JSON room calibration curves (12-biquad Nyquist-decramped bank). Runs independently alongside Headphone AutoEQ. Click **Bind to Device** to auto-recall per output sink (`sonora.sinkCalibrations`).
- **Smart Drag & Drop**: Drop any `.flac`/`.wav`/`.mp3`/`.ogg`/`.m4a`/`.aac`, `.sonora-preset.json`, `.sonora.json` studio backup, or REW/AutoEQ `.txt` calibration directly onto the Sonora window.
- **Interactive Hotkey Rebinding (`?`)**: Click any shortcut badge to capture a new chord. Duplicate bindings warn without clobbering existing shortcuts. Use **Reset Shortcuts** to restore factory defaults.
- **Studio Profile Backup (`.sonora.json`)**: Located under **Settings → System → Analyzer Ballistics & Profile Backup** (`Export .sonora.json`, `Import .sonora.json`, `Factory Reset`).
