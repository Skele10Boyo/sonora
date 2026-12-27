import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  VALID_EQ_MODES,
  EQ_MODE_META,
  EQ_BIN_COUNT,
  normalizeEqMode,
  resolveEqRouting,
  smoothSpectrumSavitzkyGolay,
  applyBallisticEqDamping,
  sampleCatmullRomCurve,
  extractLogSpectrumBins,
} from '../app/renderer/eq-engine.js';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Global HDR NaN/Inf Sanitizer is inline inside UnrealBloomPass high-pass filter before mip pyramid', () => {
  const src = read('app/renderer/cinema-engine.js');
  assert.match(src, /export const CINEMA_HDR_SANITIZER_SHADER\b/, 'CINEMA_HDR_SANITIZER_SHADER must remain exported');
  assert.match(src, /!\(c\.r == c\.r\)/, 'Sanitizer must detect NaN via !(c == c)');
  assert.match(src, /abs\(c\.r\) > 65000\.0/, 'Sanitizer must guard HalfFloat overflow > 65000.0');
  assert.match(src, /clamp\(clean,\s*vec3\(0\.0\),\s*vec3\(64\.0\)\)/, 'Sanitizer must clamp linear HDR radiance to [0.0, 64.0]');
  assert.match(src, /materialHighPassFilter\.fragmentShader/, 'Sanitizer must patch UnrealBloomPass high-pass shader inline');
  assert.match(src, /!\(rawTexel\.r == rawTexel\.r\) \|\| abs\(rawTexel\.r\) > 65000\.0/, 'Inline bloom sanitizer must guard NaN & HalfFloat overflow');
  assert.match(src, /this\._bloomSanitizerInjected = true/, 'Engine must flag inline bloom sanitizer active');

  const addRenderIdx = src.indexOf('this.composer.addPass(this.renderPass)');
  const addBloomIdx = src.indexOf('this.composer.addPass(this.bloomPass)');
  const addFinishIdx = src.indexOf('this.composer.addPass(this.finishPass)');
  assert.ok(addRenderIdx > 0 && addBloomIdx > addRenderIdx && addFinishIdx > addBloomIdx,
    'Consolidated composer pass order must be renderPass -> bloomPass -> finishPass');
});

test('Shared shaders harden pow() against WebGL2 Apple-Metal zero/negative NaNs', () => {
  const crt = read('app/renderer/crt-beam-engine.js');
  assert.match(crt, /pow\(max\(1e-5,\s*mag\)/, 'crt-beam-engine must clamp pow base for mag');
  assert.match(crt, /pow\(max\(1e-5,\s*1\.0 - NdotV\)/, 'crt-beam-engine must clamp pow base for Fresnel');

  const particles = read('app/renderer/cinema-particles.js');
  assert.match(particles, /float safeLife = max\(1e-5,\s*life\)/, 'cinema-particles must clamp pow base for life');
});

test('Supernova Pulsar Cinema 3D scene eliminates all banned primitives and uses volumetric shaders', () => {
  const src = read('app/renderer/cinema-scenes.js');
  const start = src.indexOf('function buildSupernovaPulsarScene(');
  assert.ok(start > 0, 'buildSupernovaPulsarScene must exist');
  const nextFn = src.indexOf('\nfunction build', start + 40);
  const body = src.slice(start, nextFn > start ? nextFn : start + 25000);

  // Banned primitives from the regressed soap-bubble / dotted-ring implementation
  assert.doesNotMatch(body, /TorusGeometry/, 'Must not use TorusGeometry wisp ring');
  assert.doesNotMatch(body, /CylinderGeometry/, 'Must not use bare CylinderGeometry jets');
  assert.doesNotMatch(body, /createSupernovaParticleSystem/, 'Must not use 40k stippled point-sprite system');
  assert.doesNotMatch(body, /makeShockShell/, 'Must not use nested SphereGeometry soap-bubble shock shells');

  // Required physical & NaN-safe cinema elements
  assert.match(body, /safePow\(/, 'Supernova volumetric shader must use safePow()');
  assert.match(body, /safeNorm\(/, 'Supernova volumetric shader must use safeNorm()');
  assert.match(body, /CatmullRomCurve3/, 'Supernova scene must include 3D curved filament ribbons');
  assert.match(body, /createDeepStarfield/, 'Supernova scene must include crisp sub-pixel multi-temperature starfield');
  assert.match(body, /clamp\(accum \+ pulsarCoreCol,\s*vec3\(0\.0\),\s*vec3\(18\.0\)\)/, 'Volumetric shader must clamp HDR radiance');
});

test('Unified EQ Engine routing enforces single-source-of-truth with zero double lines', () => {
  assert.ok(VALID_EQ_MODES.includes('off'));
  assert.ok(VALID_EQ_MODES.includes('preset'));
  assert.ok(VALID_EQ_MODES.includes('silk'));
  assert.ok(VALID_EQ_MODES.includes('trace'));
  assert.ok(VALID_EQ_MODES.includes('horizon'));
  assert.ok(VALID_EQ_MODES.includes('mirror'));
  assert.ok(VALID_EQ_MODES.includes('multiband'));

  assert.equal(normalizeEqMode('precision'), 'trace', 'Legacy precision mode must map to trace');
  assert.equal(normalizeEqMode('unknown-junk'), 'preset', 'Unknown mode must default safely to preset');
  assert.equal(EQ_MODE_META.off.short, 'Off');

  // Mode: off => BOTH built-in and custom overlay suppressed
  const off = resolveEqRouting('off');
  assert.equal(off.allowPresetBuiltInEq, false);
  assert.equal(off.renderCustomOverlay, false);
  assert.equal(off.builtInSuppressed, true);

  // Mode: preset => ONLY native preset built-in EQ enabled
  const preset = resolveEqRouting('preset');
  assert.equal(preset.allowPresetBuiltInEq, true);
  assert.equal(preset.renderCustomOverlay, false);
  assert.equal(preset.builtInSuppressed, false);

  // Custom styles => 100% suppression of built-in preset EQ, ONLY custom HiDPI overlay renders
  for (const mode of ['silk', 'trace', 'horizon', 'mirror', 'bars', 'multiband']) {
    const r = resolveEqRouting(mode);
    assert.equal(r.allowPresetBuiltInEq, false, `${mode} must 100% suppress built-in preset EQ`);
    assert.equal(r.renderCustomOverlay, true, `${mode} must enable custom HiDPI overlay`);
    assert.equal(r.builtInSuppressed, true, `${mode} must flag builtInSuppressed=true`);
    assert.equal(r.eqMode, mode);
  }
});

test('Unified EQ Engine DSP smoothing & Catmull-Rom spline eliminate jagged bin spikes', () => {
  // Alternating jagged spike signal
  const jagged = new Float32Array(EQ_BIN_COUNT);
  for (let i = 0; i < jagged.length; i++) {
    jagged[i] = i % 2 === 0 ? 0.85 : 0.15;
  }
  const smoothed = smoothSpectrumSavitzkyGolay(jagged);

  const variance = (arr) => {
    let acc = 0;
    for (let i = 1; i < arr.length; i++) {
      const d = arr[i] - arr[i - 1];
      acc += d * d;
    }
    return acc / (arr.length - 1);
  };
  assert.ok(variance(smoothed) < variance(jagged) * 0.25,
    'Savitzky-Golay smoothing must dramatically reduce bin-to-bin jaggedness');

  // Ballistic damping: fast attack, smooth release
  const state = new Float32Array(8);
  applyBallisticEqDamping(new Float32Array(8).fill(1.0), state, 1 / 60);
  const afterAttack = state[0];
  assert.ok(afterAttack > 0.12 && afterAttack < 1.0, 'Fast attack should rise cleanly within one frame');
  applyBallisticEqDamping(new Float32Array(8).fill(0.0), state, 1 / 60);
  assert.ok(state[0] < afterAttack && state[0] > afterAttack * 0.5, 'Decay should release smoothly without snapping');

  // Catmull-Rom spline interpolation yields finite monotonic X samples
  const xs = new Float32Array(EQ_BIN_COUNT);
  const ys = new Float32Array(EQ_BIN_COUNT);
  for (let i = 0; i < EQ_BIN_COUNT; i++) {
    xs[i] = (i / (EQ_BIN_COUNT - 1)) * 800;
    ys[i] = 100 - smoothed[i] * 60;
  }
  const curve = sampleCatmullRomCurve(xs, ys, 4);
  assert.equal(curve.xs.length, (EQ_BIN_COUNT - 1) * 4 + 1);
  for (let i = 1; i < curve.xs.length; i++) {
    assert.ok(Number.isFinite(curve.xs[i]) && Number.isFinite(curve.ys[i]));
    assert.ok(curve.xs[i] >= curve.xs[i - 1], 'Spline X coordinates must be monotonically non-decreasing');
  }

  // Logarithmic spectrum extraction handles empty/live data cleanly
  const fakeFft = new Uint8Array(512);
  for (let i = 0; i < fakeFft.length; i++) fakeFft[i] = Math.min(255, Math.round(120 + 80 * Math.sin(i * 0.1)));
  const bins = extractLogSpectrumBins({ freqMain: fakeFft });
  assert.equal(bins.length, EQ_BIN_COUNT);
  assert.ok(bins.every((v) => Number.isFinite(v) && v >= 0 && v <= 1.25));
});

test('Consolidated UI removes duplicate EQ pills from Color Tray and uses Flexbox topbar', () => {
  const html = read('app/renderer/index.html');
  const colorStart = html.indexOf('id="colorTrayPopover"');
  const colorEnd = html.indexOf('id="btnOpenVisuals"', colorStart);
  const colorBlock = html.slice(colorStart, colorEnd);
  assert.doesNotMatch(colorBlock, /eqStylePills|EQ LINE OVERLAY/, 'Color Tray must NOT contain duplicate EQ controls');

  const eqPopStart = html.indexOf('id="eqLinePopover"');
  assert.ok(eqPopStart > 0, 'Unified #eqLinePopover must exist inside #dock');
  assert.match(html, /id="eqModePills"/, '#eqModePills must exist as the single EQ mode selector');
  const eqPillsStart = html.indexOf('id="eqModePills"');
  const eqPillsEnd = html.indexOf('</div>', eqPillsStart);
  const eqPillsBlock = html.slice(eqPillsStart, eqPillsEnd);
  for (const mode of VALID_EQ_MODES) {
    assert.ok(eqPillsBlock.includes(`data-eq-mode="${mode}"`), `#eqModePills must include data-eq-mode="${mode}"`);
  }

  const css = read('app/renderer/styles.css');
  const topbarMatch = css.match(/\.topbar\s*\{[^}]*\}/);
  assert.ok(topbarMatch, '.topbar rule must exist');
  assert.match(topbarMatch[0], /display:\s*flex/, '.topbar must use horizontal Flexbox');
  assert.doesNotMatch(topbarMatch[0], /grid-template-columns/, '.topbar must no longer use broken CSS Grid');
});
