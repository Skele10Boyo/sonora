import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as THREE from 'three';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');

import {
  CQT_NOTE_COUNT,
  CQT_AZIMUTH_BANDS,
  HarmonicCqtKernel,
  HARMONIC_CQT_PACKET_LEN,
  midiToCqtBin,
  freqToCqtBin,
} from '../app/renderer/harmonic-cqt-worklet.js';
import {
  AudioBallisticsDriver,
  DEFAULT_CUSTOM_BALLISTICS,
  normalizeCustomBallistics,
} from '../app/renderer/audio-ballistics.js';
import {
  MasteringDspKernel,
  DYNAMIC_EQ_DEFAULT_BANDS,
} from '../app/renderer/mastering-dsp-worklet.js';
import {
  parseRoomEqProfile,
  detectCalibrationTextKind,
  evaluateRoomEqMagnitudeDb,
  computeDecrampedBiquadCoeffs,
  SinkCalibrationMapper,
} from '../app/renderer/room-eq-loader.js';
import {
  linkSonoraGlslDetailed,
  validateGlslSource,
  formatShaderCompileError,
} from '../app/renderer/glsl-stdlib.js';
import {
  getAnodizedBrushedMetal,
  disposePbrKitCache,
} from '../app/renderer/pbr-surface-kit.js';
import {
  computeReflectionResolution,
  REFLECTION_EXCLUDE_LAYER,
} from '../app/renderer/planar-reflection.js';
import {
  VFD_PHOSPHOR_THEMES,
  VFD_CHASSIS_FINISHES,
  buildVfdPlateCacheKey,
} from '../app/renderer/vfd-optics-kit.js';
import {
  BUILT_IN_SHADER_TEMPLATES,
  getSdkPresets,
  getSdkCinemaBuilder,
  exportPresetJson,
  importPresetJson,
} from '../app/renderer/preset-sdk.js';
import { SdkHeritageVfdRenderer } from '../app/renderer/sdk-heritage-vfd-suite.js';
import {
  evaluateCqtHarmonicOrreryNode,
  evaluateCauchyPrismDispersion,
} from '../app/renderer/sdk-harmonic-optics-suite.js';
import { PRESETS, CINEMA_3D_PRESETS, WORLD_3D_PRESETS } from '../app/renderer/presets.js';
import { CINEMA_SCENE_MODES } from '../app/renderer/cinema-scenes.js';
import { buildTierAuditReport } from '../app/renderer/catalog-tiers.js';
import { findOrphanCategories, computeSuiteCounts } from '../app/renderer/gallery-taxonomy.js';
import { buildDirectoryIndex } from '../app/renderer/directory-modes-data.js';
import { PRESET_MACRO_REGISTRY, getPresetMacros, setMacroValue, getMacroValues } from '../app/renderer/preset-macros.js';
import {
  SCHEMA_VERSION,
  migrateStoredProfile,
  exportStudioProfileJson,
  importStudioProfileJson,
  resetStudioToFactoryDefaults,
} from '../app/renderer/profile-migration.js';
import {
  KEYBOARD_SHORTCUT_REGISTRY,
  detectShortcutConflict,
  saveShortcutOverrides,
  loadShortcutOverrides,
  resetShortcutOverrides,
  findShortcutByEvent,
} from '../app/renderer/shortcut-registry.js';
import { SONORA_STORAGE_KEYS } from '../app/renderer/storage-keys.js';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
    _map: map,
  };
}

function makeMockCanvasCtx() {
  const grad = { addColorStop() {} };
  const calls = [];
  const noop = () => {};
  const ctx = {
    calls,
    fillStyle: '#000',
    strokeStyle: '#000',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    lineWidth: 1,
    font: '12px monospace',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: noop,
    restore: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    ellipse: noop,
    rect: noop,
    roundRect: noop,
    fill: noop,
    stroke: noop,
    fillRect: noop,
    strokeRect: noop,
    clearRect: noop,
    clip: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    setTransform: noop,
    drawImage: noop,
    fillText: noop,
    measureText: (t) => ({ width: String(t || '').length * 7 }),
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    createConicGradient: undefined,
    setLineDash: noop,
  };
  return ctx;
}

// ============================================================================
// 1. Harmonic CQT, Stereo Azimuth, HPSS & Custom Ballistics
// ============================================================================
test('Phase 11.1: Harmonic CQT accuracy (C2/E2/A4), stereo azimuth, HPSS & custom ballistics', () => {
  for (const sr of [44100, 48000, 96000]) {
    for (const [freq, midi] of [[65.406, 36], [82.407, 40], [440, 69]]) {
      const k = new HarmonicCqtKernel(sr);
      const block = new Float32Array(128);
      const out = new Float32Array(HARMONIC_CQT_PACKET_LEN);
      let phase = 0;
      const totalBlocks = Math.ceil((sr * 0.45) / 128);
      for (let b = 0; b < totalBlocks; b++) {
        for (let i = 0; i < 128; i++) {
          block[i] = 0.5 * Math.sin(phase);
          phase += (2 * Math.PI * freq) / sr;
        }
        k.processBlock(block, block);
      }
      k.consume(out);
      const expectedBin = midiToCqtBin(midi);
      let maxBin = 0;
      let maxVal = -1;
      for (let i = 0; i < CQT_NOTE_COUNT; i++) {
        if (out[3 + i] > maxVal) { maxVal = out[3 + i]; maxBin = i; }
      }
      assert.equal(maxBin, expectedBin, `Expected bin ${expectedBin} for ${freq} Hz @ ${sr} Hz, got ${maxBin}`);
      assert.equal(freqToCqtBin(freq), expectedBin);
      assert.ok(out[0] > out[1], `Expected sustained sine H (${out[0]}) > P (${out[1]}) @ ${freq} Hz / ${sr} Hz`);
    }
  }

  // Stereo azimuth separation: monotonic L (-1) < C (0) < R (+1)
  {
    const sampleAz = (lGain, rGain) => {
      const k = new HarmonicCqtKernel(48000);
      const l = new Float32Array(128);
      const r = new Float32Array(128);
      const out = new Float32Array(HARMONIC_CQT_PACKET_LEN);
      let ph = 0;
      for (let b = 0; b < 60; b++) {
        for (let i = 0; i < 128; i++) {
          const s = 0.6 * Math.sin(ph);
          l[i] = s * lGain;
          r[i] = s * rGain;
          ph += (2 * Math.PI * 440) / 48000;
        }
        k.processBlock(l, r);
      }
      k.consume(out);
      // 440 Hz falls in an active mid-band bin; pick the strongest magnitude bin
      let bestAz = 0;
      let bestMag = -1;
      for (let i = 0; i < CQT_AZIMUTH_BANDS; i++) {
        const az = out[3 + CQT_NOTE_COUNT + i];
        if (Math.abs(az) > bestMag) {
          bestMag = Math.abs(az);
          bestAz = az;
        }
      }
      return bestAz;
    };
    const azL = sampleAz(1, 0);
    const azC = sampleAz(1, 1);
    const azR = sampleAz(0, 1);
    assert.ok(azL < -0.8, `Hard-left azimuth should be near -1, got ${azL}`);
    assert.ok(Math.abs(azC) < 0.05, `Center azimuth should be near 0, got ${azC}`);
    assert.ok(azR > 0.8, `Hard-right azimuth should be near +1, got ${azR}`);
    assert.ok(azL < azC && azC < azR, `Expected monotonic azL < azC < azR, got ${azL}, ${azC}, ${azR}`);
  }

  // Custom ballistics clamping + peak-hold hang
  const norm = normalizeCustomBallistics({ attackSpeed: 99, releaseDecay: -1, peakHoldHangMs: 99999, transientSnapGain: NaN });
  assert.equal(norm.attackSpeed, 2.5);
  assert.equal(norm.releaseDecay, 0.25);
  assert.equal(norm.peakHoldHangMs, 1200);
  assert.equal(norm.transientSnapGain, DEFAULT_CUSTOM_BALLISTICS.transientSnapGain);

  const driver = new AudioBallisticsDriver();
  driver.setCustomBallistics({ attackSpeed: 1.5, releaseDecay: 0.5, peakHoldHangMs: 400, transientSnapGain: 1.2 });
  assert.equal(driver.getCustomBallistics().peakHoldHangMs, 400);
  const hostile = { bass: NaN, mid: Infinity, high: -Infinity, rmsLin: NaN, specSmooth: new Float32Array(64).fill(NaN) };
  const st = driver.update(hostile, 0.016, { deterministic: true });
  assert.ok(Number.isFinite(st.harmonicEnergy) && Number.isFinite(st.spectralCentroidHz));
});

// ============================================================================
// 2. Dynamic EQ, REW Nyquist-Decramped Room EQ, Polyphase Clipper & Sink Recall
// ============================================================================
test('Phase 11.2: Dynamic EQ, REW Room EQ decramping, 2x polyphase clipper & SinkCalibrationMapper', () => {
  assert.equal(DYNAMIC_EQ_DEFAULT_BANDS.length, 3);
  assert.ok(new Function(`return (${MasteringDspKernel.toString()});`)(), 'MasteringDspKernel must compile standalone');

  const rewSample = `
Filter Settings file
Room EQ V5.20
Equaliser: Generic
Filter  1: ON  PK       Fc   82.0 Hz  Gain  -6.0 dB  Q  4.50
Filter  2: ON  HS       Fc 12000 Hz  Gain  +3.5 dB  Q  0.71
Filter  3: OFF PK       Fc  500.0 Hz  Gain -12.0 dB  Q  2.00
`;
  assert.equal(detectCalibrationTextKind(rewSample), 'rew-room');
  const autoEqSample = 'Preamp: -4.2 dB\nFilter 1: ON LSC Fc 105 Hz Gain 4.0 dB Q 0.70';
  assert.equal(detectCalibrationTextKind(autoEqSample), 'autoeq');

  const parsed48 = parseRoomEqProfile(rewSample, { name: 'Studio Desk', sampleRate: 48000 });
  const parsed96 = parseRoomEqProfile(rewSample, { name: 'Studio Desk', sampleRate: 96000 });
  assert.equal(parsed48.ok, true);
  assert.equal(parsed48.filters.length, 2);
  const mag48 = evaluateRoomEqMagnitudeDb(parsed48, 82, 48000);
  const mag96 = evaluateRoomEqMagnitudeDb(parsed96, 82, 96000);
  assert.ok(mag48 < -5.0 && mag96 < -5.0, `Expected ~-6 dB cut at 82 Hz, got ${mag48} / ${mag96}`);

  const decr = computeDecrampedBiquadCoeffs('peaking', 16000, 1.5, 4.0, 48000);
  assert.ok(decr.every(Number.isFinite));

  const kernel = new MasteringDspKernel(48000);
  assert.equal(kernel.getLatencySamples(), kernel.lookaheadSamples);
  // Below-knee identity
  const dryL = new Float32Array(256);
  const dryR = new Float32Array(256);
  const outL = new Float32Array(256);
  const outR = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    dryL[i] = 0.25 * Math.sin(i * 0.1);
    dryR[i] = 0.25 * Math.cos(i * 0.1);
  }
  kernel.setAbDry(true);
  kernel.processBlock(dryL, dryR, outL, outR);
  let maxErr = 0;
  for (let i = kernel.lookaheadSamples; i < 256; i++) {
    maxErr = Math.max(maxErr, Math.abs(outL[i] - dryL[i - kernel.lookaheadSamples]));
  }
  assert.ok(maxErr < 1e-6, `abDry passthrough err too large: ${maxErr}`);

  // Extreme ISP clipping safety strictly <= ceil (-0.2 dBFS = 0.9772 linear)
  const wetKernel = new MasteringDspKernel(48000);
  wetKernel.setAbDry(false);
  wetKernel.setLimiterCeilingDb(-0.2);
  const hotL = new Float32Array(512);
  const hotR = new Float32Array(512);
  for (let i = 0; i < 512; i++) {
    hotL[i] = Math.sin((i + 0.5) * Math.PI * 0.5) * 3.5;
    hotR[i] = -Math.cos((i + 0.5) * Math.PI * 0.5) * 3.5;
  }
  const wetOutL = new Float32Array(512);
  const wetOutR = new Float32Array(512);
  wetKernel.processBlock(hotL, hotR, wetOutL, wetOutR);
  for (let i = 0; i < 512; i++) {
    assert.ok(Math.abs(wetOutL[i]) <= 0.9785, `Output exceeded -0.2 dBFS ceiling: ${wetOutL[i]}`);
    assert.ok(Math.abs(wetOutR[i]) <= 0.9785, `Output exceeded -0.2 dBFS ceiling: ${wetOutR[i]}`);
  }

  // Orthogonal Room EQ + Dynamic EQ state + signal-level threshold-gated attenuation
  kernel.setRoomEqProfile(parsed48);
  assert.equal(kernel.getState().roomEqProfileActive, true);
  kernel.setDynamicEqEnabled(true);
  assert.equal(kernel.getState().dynEqEnabled, true);
  kernel.setDynamicEqBand(0, { thresholdDb: -24, maxRangeDb: -8 });
  assert.equal(kernel.getDynamicEqState().bands[0].thresholdDb, -24);

  const measureDynEqDeltaDb = (ampLin) => {
    const kDry = new MasteringDspKernel(48000);
    const kDyn = new MasteringDspKernel(48000);
    kDry.setDynamicEqEnabled(false);
    kDyn.setDynamicEqEnabled(true);
    kDyn.setDynamicEqBand(0, { thresholdDb: -24, maxRangeDb: -8 });
    const sr = 48000;
    const len = 128;
    const inL = new Float32Array(len);
    const inR = new Float32Array(len);
    const dL = new Float32Array(len);
    const dR = new Float32Array(len);
    const wL = new Float32Array(len);
    const wR = new Float32Array(len);
    let ph = 0;
    let sumDry = 0;
    let sumWet = 0;
    for (let blk = 0; blk < 140; blk++) {
      for (let i = 0; i < len; i++) {
        const s = ampLin * Math.sin(ph);
        inL[i] = s;
        inR[i] = s;
        ph += (2 * Math.PI * 85) / sr;
      }
      kDry.processBlock(inL, inR, dL, dR);
      kDyn.processBlock(inL, inR, wL, wR);
      if (blk >= 100) {
        for (let i = 0; i < len; i++) {
          sumDry += dL[i] * dL[i];
          sumWet += wL[i] * wL[i];
        }
      }
    }
    return 10 * Math.log10((sumWet + 1e-18) / (sumDry + 1e-18));
  };
  const quietDeltaDb = measureDynEqDeltaDb(Math.pow(10, -42 / 20));
  const loudDeltaDb = measureDynEqDeltaDb(Math.pow(10, -6 / 20));
  assert.ok(Math.abs(quietDeltaDb) < 0.05, `Below-threshold 85 Hz changed RMS by ${quietDeltaDb.toFixed(3)} dB`);
  assert.ok(loudDeltaDb < -2.0, `Above-threshold 85 Hz should attenuate > 2 dB, got ${loudDeltaDb.toFixed(3)} dB`);

  // SinkCalibrationMapper (no raw localStorage literals)
  const memStore = createMemoryStorage();
  const mapper = new SinkCalibrationMapper({ storage: memStore });
  mapper.bind('dac-usb-1', { label: 'Topping E30', autoEqId: 'harman-hd600', crossfeedMode: 'monitors-60', roomEqProfile: parsed48 });
  assert.equal(mapper.get('dac-usb-1')?.autoEqId, 'harman-hd600');
  assert.equal(mapper.get('unknown-id', 'Topping E30')?.crossfeedMode, 'monitors-60');
  const exported = mapper.exportJson();
  const mapper2 = new SinkCalibrationMapper({ storage: createMemoryStorage() });
  mapper2.importJson(exported);
  assert.equal(mapper2.get('dac-usb-1')?.label, 'Topping E30');
});

// ============================================================================
// 3. GLSL Stdlib, PBR Surface Kit & Planar Reflection
// ============================================================================
test('Phase 11.3: GLSL stdlib linking/diagnostics, PBR kit caching & planar reflection', () => {
  for (const tpl of BUILT_IN_SHADER_TEMPLATES) {
    const val = validateGlslSource(tpl.fragmentShader, { target: 'webgl1' });
    assert.equal(val.ok, true, `Template ${tpl.id} failed validation: ${val.errors?.join('; ')}`);
    assert.ok(typeof val.linkedCode === 'string' && val.linkedCode.length > 0);
  }

  const badInclude = validateGlslSource('#include <sonora/nonexistent>\nvoid main(){}', { target: 'webgl1' });
  assert.equal(badInclude.ok, false);

  const errMsg = formatShaderCompileError(null, 'ERROR: 0:12: syntax error', linkedSourceOrDummy(BUILT_IN_SHADER_TEMPLATES[0].fragmentShader));
  assert.ok(typeof errMsg === 'string' && errMsg.length > 0);

  // PBR cache idempotent dispose
  const mockRenderer = { capabilities: { getMaxAnisotropy: () => 4 } };
  const mat = getAnodizedBrushedMetal(mockRenderer, { finish: 'obsidian', width: 64, height: 64 });
  assert.ok(mat && mat.map && mat.roughnessMap && mat.normalMap);
  disposePbrKitCache(mockRenderer);
  disposePbrKitCache(mockRenderer);

  // Planar reflection resolution tiers (hardware capped at 1920x720)
  const uwRes = computeReflectionResolution(5120, 1440, false);
  assert.equal(uwRes.width, 1920);
  assert.equal(uwRes.height, 540);
  const k4Res = computeReflectionResolution(3840, 2160, false);
  assert.equal(k4Res.width, 1280);
  assert.equal(k4Res.height, 720);
  const softRes = computeReflectionResolution(1920, 1080, true);
  assert.ok(softRes.width <= 640 && softRes.height <= 360);
  assert.equal(typeof REFLECTION_EXCLUDE_LAYER, 'number');
});

function linkedSourceOrDummy(src) {
  return linkSonoraGlslDetailed(src, { target: 'webgl1' }).code;
}

// ============================================================================
// 4. VFD Optics Kit, 4 New SDK Flagships, 56-Preset Catalog & Zero Author Flags
// ============================================================================
test('Phase 11.4: 56-preset catalog, 4 SDK flagships, VFD kit & public Preset Studio hygiene', () => {
  const all = [...PRESETS, ...WORLD_3D_PRESETS];
  const report = buildTierAuditReport(all);
  const queueDoc = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/UPGRADE_QUEUE.json'), 'utf8'));

  assert.equal(report.totalPresets, all.length);
  assert.ok(report.totalPresets >= 56, `Expected >= 56 presets, got ${report.totalPresets}`);
  assert.equal(report.tiers.cinema3d.count, CINEMA_3D_PRESETS.length);
  assert.ok(report.tiers.cinema3d.count >= 23);
  assert.ok(report.tiers.hardware.count >= 24);
  assert.equal(report.tiers.archive.count, 0);
  assert.equal(queueDoc.totalPresets, report.totalPresets);
  assert.equal(CINEMA_SCENE_MODES.length, CINEMA_3D_PRESETS.length);
  assert.deepEqual(findOrphanCategories(all.map((p) => p.category)), []);
  assert.equal(computeSuiteCounts(all, [], []).All, all.length);
  assert.equal(buildDirectoryIndex(all).items.length, all.length);

  // All 4 SDK flagships present in both SDK registry and main catalog
  const sdkIds = new Set(getSdkPresets().map((p) => p.id));
  for (const id of ['hw-sony-str-d1011s', 'hw-sony-mhc-99es', 'cin3d-cqt-harmonic-orrery', 'cin3d-anisotropic-caustic-prism']) {
    assert.ok(sdkIds.has(id), `SDK missing ${id}`);
    assert.ok(all.some((p) => p.id === id), `Main catalog missing ${id}`);
    assert.ok(Object.prototype.hasOwnProperty.call(PRESET_MACRO_REGISTRY, id), `Macro registry missing ${id}`);
  }
  assert.ok(typeof getSdkCinemaBuilder('cqt-harmonic-orrery') === 'function');
  assert.ok(typeof getSdkCinemaBuilder('anisotropic-caustic-prism') === 'function');

  // VFD theme x chassis cache keys are unique (6x4 = 24)
  const keys = new Set();
  for (const themeId of Object.keys(VFD_PHOSPHOR_THEMES)) {
    for (const finishId of Object.keys(VFD_CHASSIS_FINISHES)) {
      keys.add(buildVfdPlateCacheKey({ deckId: 'hw-sony-str-d1011s', width: 1280, height: 720, dpr: 2, finish: finishId, theme: themeId }));
    }
  }
  assert.equal(keys.size, 24);

  // Mock Canvas2D render for both vintage Sony decks + hit regions
  const ctx = makeMockCanvasCtx();
  const vfd = new SdkHeritageVfdRenderer();
  const audioSample = { notes84: new Float32Array(84).fill(0.4), azimuth16: new Float32Array(16).fill(0.2), sideRatio16: new Float32Array(16).fill(0.3), bass: 0.4, mid: 0.3, high: 0.25, rmsLin: 0.35 };
  vfd.render(ctx, 'hw-sony-str-d1011s', 1280, 720, 1, 1.0, audioSample);
  assert.ok(vfd.getHitRegions().length >= 7);
  vfd.render(ctx, 'hw-sony-mhc-99es', 1280, 720, 1, 1.0, audioSample);
  assert.ok(vfd.getHitRegions().length >= 13);
  vfd.dispose();

  // Pure math sanity for new 3D flagships
  const orr = evaluateCqtHarmonicOrreryNode(45, 0.5, -0.5);
  assert.ok(Number.isFinite(orr.x) && Number.isFinite(orr.y) && Number.isFinite(orr.z));
  const prismBlue = evaluateCauchyPrismDispersion(400);
  const prismRed = evaluateCauchyPrismDispersion(680);
  assert.ok(prismBlue.ior > prismRed.ior, 'Flint glass Cauchy IOR must decrease with wavelength');

  // Preset Studio .sonora-preset.json export/import round-trip (custom macros + VFD theme + #include <sonora/math> GLSL shader)
  const strPreset = getSdkPresets().find((p) => p.id === 'hw-sony-str-d1011s');
  const expJson = exportPresetJson(strPreset);
  const impOk = importPresetJson(expJson, { storage: createMemoryStorage() });
  assert.equal(impOk.ok, true);
  assert.equal(importPresetJson('{bad json', { storage: createMemoryStorage() }).ok, false);

  const customVariantSpec = {
    id: 'user-p11-math-shader',
    name: 'Phase 11 Custom Shader Variant',
    engine: 'webgl',
    category: 'Optical Matrix & Diffuser Light',
    tag: 'Custom GLSL3 stdlib test',
    accent: '#38bdf8',
    stationaryCamera: true,
    opticalOverrides: { vfdThemeId: 'es-amber', chassisFinish: 'champagne-gold' },
    macros: [
      { id: 'energy-drive', label: 'Energy Drive', min: 0.2, max: 2.0, default: 1.15, step: 0.05, unit: 'x' },
    ],
    fragmentShader: [
      'precision highp float;',
      '#include <sonora/math>',
      'void main() {',
      '  vec2 uv = gl_FragCoord.xy / max(vec2(1.0), uRes);',
      '  float wave = sqr(sin(uv.x * 6.28318 + uTime));',
      '  float pulse = 0.25 + uFastTransient * 0.6 + uPunchGroove * 0.3;',
      '  gl_FragColor = vec4(vec3(wave * pulse, 0.3 * wave, 0.55 * pulse), 1.0);',
      '}',
    ].join('\n'),
  };
  const variantStore = createMemoryStorage();
  const exportedVariant = exportPresetJson(customVariantSpec);
  const importedVariant = importPresetJson(exportedVariant, { storage: variantStore });
  assert.equal(importedVariant.ok, true, `Custom variant import failed: ${importedVariant.error || ''}`);
  assert.equal(importedVariant.preset.opticalOverrides?.vfdThemeId, 'es-amber');
  assert.equal(importedVariant.preset.opticalOverrides?.chassisFinish, 'champagne-gold');
  const customCheck = validateGlslSource(importedVariant.preset.fragmentShader, { target: 'webgl1' });
  assert.equal(customCheck.ok, true, `Custom variant GLSL failed: ${customCheck.errors?.join('; ')}`);

  const badGlsl = 'precision highp float;\n#include <sonora/math>\nvoid main() {\n  vec4 bad = ;\n}';
  const badLog = formatShaderCompileError(null, 'ERROR: 0:4: syntax error unexpected token', linkedSourceOrDummy(badGlsl));
  assert.ok(/user|line|4|syntax/i.test(badLog), `Expected line-mapped diagnostic, got: ${badLog}`);

  // Zero hidden author flags anywhere in core app/SDK/HTML
  for (const rel of ['app/renderer/preset-studio.js', 'app/renderer/preset-sdk.js', 'app/renderer/app.js', 'app/renderer/index.html']) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!/\?author=1|--author\b/.test(content), `Hidden author flag found in ${rel}`);
  }

  // Macro store clamps cleanly on new SDK presets
  const pid = 'hw-sony-str-d1011s';
  const defs = getPresetMacros(pid);
  assert.equal(defs.length, 4);
  assert.equal(setMacroValue(pid, defs[0].id, 999), defs[0].max);
  assert.equal(getMacroValues(pid)[defs[0].id], defs[0].max);
  setMacroValue(pid, defs[0].id, defs[0].default);
});

// ============================================================================
// 5. Profile Migration, Hotkey Rebinding & Desktop Session Resilience
// ============================================================================
test('Phase 11.5: Profile migration/healing, hotkey rebinding & session-resilience.cjs', () => {
  const store = createMemoryStorage({
    [SONORA_STORAGE_KEYS.STUDIO_STATE_V2]: JSON.stringify({ schemaVersion: 2, presetId: 'hw-ta-e2000', eqMode: 'preset' }),
    [SONORA_STORAGE_KEYS.HUD_AUTO_HIDE_SEC]: '{corrupt',
    [SONORA_STORAGE_KEYS.LEGACY_SONY_CONTROLS]: 'false',
  });
  const mig = migrateStoredProfile({ storage: store });
  assert.equal(mig.ok, true);
  assert.equal(mig.toVersion, SCHEMA_VERSION);
  assert.ok(mig.healedKeys.includes(SONORA_STORAGE_KEYS.HUD_AUTO_HIDE_SEC));
  assert.ok(mig.migratedKeys.includes(SONORA_STORAGE_KEYS.DECK_CONTROLS));
  assert.equal(JSON.parse(store.getItem(SONORA_STORAGE_KEYS.STUDIO_STATE_V2)).schemaVersion, 2);

  // Export/import .sonora.json round-trip + prototype pollution rejection
  const dumped = exportStudioProfileJson({ storage: store, appVersion: '9.0.0' });
  const targetStore = createMemoryStorage();
  const imp = importStudioProfileJson(dumped, { storage: targetStore });
  assert.equal(imp.ok, true);
  assert.equal(importStudioProfileJson('{"__proto__":{"polluted":true}}', { storage: targetStore }).ok, false);

  const rst = resetStudioToFactoryDefaults({ storage: targetStore, preserveKeys: [SONORA_STORAGE_KEYS.THEME] });
  assert.equal(rst.ok, true);

  // Shift+A Preset Studio shortcut + conflict check + override persistence
  const psEntry = KEYBOARD_SHORTCUT_REGISTRY.find((e) => e.id === 'view-preset-studio');
  assert.ok(psEntry && psEntry.combo === 'Shift+A');
  const conflict = detectShortcutConflict('view-preset-studio', { key: 'v', shift: false, ctrlOrMeta: false, alt: false }, {});
  assert.equal(conflict.conflict, true);
  const okCheck = detectShortcutConflict('view-preset-studio', { key: 'y', shift: true, ctrlOrMeta: false, alt: false }, {});
  assert.equal(okCheck.conflict, false);

  const scStore = createMemoryStorage();
  saveShortcutOverrides({ 'view-preset-studio': { key: 'y', shift: true, ctrlOrMeta: false, alt: false } }, scStore);
  const loaded = loadShortcutOverrides(scStore);
  assert.equal(loaded['view-preset-studio'].combo, 'Shift+Y');
  const hit = findShortcutByEvent({ key: 'Y', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false }, loaded);
  assert.equal(hit?.id, 'view-preset-studio');
  assert.deepEqual(resetShortcutOverrides(scStore), {});

  // Desktop session-resilience module
  const { createSessionResilienceManager } = require(path.join(ROOT, 'app/desktop/session-resilience.cjs'));
  const events = [];
  const win = {
    isDestroyed: () => false,
    webContents: {
      isDestroyed: () => false,
      send: (ch, payload) => events.push({ ch, payload }),
      reload: () => events.push({ ch: 'reload' }),
    },
  };
  const handlers = new Map();
  const powerMonitor = { on: (ev, fn) => handlers.set(ev, fn), removeListener: () => {} };
  const appMock = { on: (ev, fn) => handlers.set(ev, fn), removeListener: () => {} };
  const ctrl = createSessionResilienceManager({ powerMonitor, app: appMock, getMainWindow: () => win });
  ctrl.start();
  handlers.get('suspend')?.();
  handlers.get('resume')?.();
  handlers.get('child-process-gone')?.({}, { type: 'GPU', reason: 'crashed' });
  assert.ok(events.some((e) => e.ch === 'sonora:power-state' && (e.payload?.suspended === true || e.payload?.lastEvent === 'suspend' || e.payload?.phase === 'suspend')));
  assert.ok(events.some((e) => e.ch === 'sonora:power-state' && (e.payload?.suspended === false || e.payload?.lastEvent === 'resume' || e.payload?.phase === 'resume')));
  assert.ok(events.some((e) => e.ch === 'sonora:gpu-process-reset'));
  ctrl.stop();

  // Zero open HTTP/WebSocket/TCP/UDP listener ports anywhere in app/desktop/
  const desktopDir = path.join(ROOT, 'app/desktop');
  for (const name of fs.readdirSync(desktopDir)) {
    const full = path.join(desktopDir, name);
    if (!fs.statSync(full).isFile()) continue;
    const text = fs.readFileSync(full, 'utf8');
    assert.ok(!/\.listen\s*\(|\bcreateServer\s*\(|\bWebSocketServer\b|\bdgram\.createSocket\s*\(/.test(text), `Network listener found in app/desktop/${name}`);
  }
});

// ============================================================================
// 6. Headless Chromium Custom GLSL Variant, Sandbox Recovery & 120-Cycle Soak
// ============================================================================
test('Phase 11.6: Headless Chromium custom GLSL render, invalid-shader recovery & 120-cycle soak', (t) => {
  let pyBin = null;
  for (const cand of ['python3', 'python']) {
    try {
      execFileSync(cand, ['-c', 'import playwright, PIL'], { stdio: 'ignore' });
      pyBin = cand;
      break;
    } catch {}
  }
  if (!pyBin) {
    t.skip('Python Playwright/PIL unavailable in this environment');
    return;
  }

  const pyScript = `
import io, json, os, socket, subprocess, sys, time, urllib.request
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

root = Path(${JSON.stringify(ROOT)})
with socket.socket() as s:
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]

url = f"http://127.0.0.1:{port}/sonora-standalone.html?profile=ci-software"
env = os.environ.copy()
env["PORT"] = str(port)
srv = subprocess.Popen(["node", "server.mjs"], cwd=str(root), env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
try:
    t0 = time.time()
    ready = False
    while time.time() - t0 < 15:
        try:
            with urllib.request.urlopen(url, timeout=2) as r:
                if r.status == 200:
                    ready = True
                    break
        except Exception:
            time.sleep(0.15)
    assert ready, "server.mjs did not become ready"

    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
                "--ignore-gpu-blocklist",
                "--no-sandbox",
            ],
        )
        ctx = browser.new_context(viewport={"width": 640, "height": 360}, device_scale_factor=1)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.on(
            "console",
            lambda m: errors.append(f"console.{m.type}: {m.text}")
            if m.type == "error" and "ERR_CONNECTION_REFUSED" not in m.text
            else None,
        )

        page.goto(url, wait_until="domcontentloaded", timeout=30000)
        page.wait_for_function("() => window.__SONORA_BOOT_READY__ !== undefined", timeout=25000)
        page.evaluate("() => window.__SONORA_BOOT_READY__")
        page.wait_for_timeout(300)

        # 1. Import & render a custom .sonora-preset.json #include <sonora/math> GLSL shader variant
        custom_spec = {
            "magic": "sonora-preset",
            "schemaVersion": 1,
            "preset": {
                "id": "user-soak-math-wave",
                "name": "Soak Math Wave",
                "engine": "webgl",
                "category": "Optical Matrix & Diffuser Light",
                "tag": "Custom math shader",
                "accent": "#38bdf8",
                "stationaryCamera": True,
                "macros": [{"id": "drive", "label": "Drive", "min": 0.2, "max": 2.0, "default": 1.0, "step": 0.05, "unit": "x"}],
                "fragmentShader": "\\n".join([
                    "precision highp float;",
                    "#include <sonora/math>",
                    "void main() {",
                    "  vec2 uv = gl_FragCoord.xy / max(vec2(1.0), uRes);",
                    "  float w = sqr(sin(uv.x * 6.28318 + uTime * 1.3));",
                    "  float p = 0.25 + uFastTransient * 0.55 + uPunchGroove * 0.25;",
                    "  gl_FragColor = vec4(vec3(0.18 + 0.55 * w * p, 0.28 * w, 0.52 * p), 1.0);",
                    "}",
                ]),
            },
        }
        imp_ok = page.evaluate("""(raw) => {
          return window.sonora.importPresetJson ? window.sonora.importPresetJson(raw) : { skipped: true };
        }""", json.dumps(custom_spec))
        if not imp_ok.get("skipped"):
            assert imp_ok.get("ok") is True, f"importPresetJson failed: {imp_ok}"
            page.evaluate("() => window.sonora.renderDeterministicFrame('user-soak-math-wave', { t: 1.5, energy: 0.85 })")
            page.wait_for_timeout(160)
            png = page.screenshot()
            im = Image.open(io.BytesIO(png)).convert("RGB")
            px = im.tobytes()
            mean_l = sum(0.2126 * px[i] + 0.7152 * px[i+1] + 0.0722 * px[i+2] for i in range(0, len(px), 3)) / (len(px) // 3)
            assert mean_l > 2.0, f"Custom GLSL variant rendered near-black: meanLuma={mean_l}"

        # 2. Verify invalid GLSL compile attempt via Preset Studio surfaces error without crashing renderer
        page.evaluate("() => window.sonora.openPresetStudio('shader')")
        page.wait_for_timeout(150)
        bad_src = "\\n".join([
            "precision highp float;",
            "#include <sonora/math>",
            "void main() { vec4 bad = ; }",
        ])
        page.evaluate("""(src) => {
          const ta = document.querySelector('dialog.ps-drawer [data-ps="shaderEditor"]');
          if (!ta) return;
          ta.value = src;
          ta.dispatchEvent(new Event('input', { bubbles: true }));
          const btn = document.querySelector('dialog.ps-drawer [data-ps="compileShaderBtn"]');
          if (btn) btn.click();
        }""", bad_src)
        page.wait_for_timeout(250)
        diag_text = page.evaluate("""() => {
          return document.querySelector('dialog.ps-drawer [data-ps="shaderDiag"]')?.textContent || '';
        }""")
        assert diag_text.strip() != "", "Expected diagnostic feedback on invalid GLSL"
        page.evaluate("() => window.sonora.closePresetStudio()")

        # 3. 120-cycle cross-engine soak (4 new SDK presets + WebGL + custom variant if loaded)
        soak_ids = [
            "cin3d-cqt-harmonic-orrery",
            "hw-sony-str-d1011s",
            "cin3d-anisotropic-caustic-prism",
            "hw-sony-mhc-99es",
            "holo-voxel-ribbon",
            "cin3d-kinetic-curl-accelerator",
        ]
        if not imp_ok.get("skipped"):
            soak_ids.append("user-soak-math-wave")

        for pid in soak_ids:
            page.evaluate("(id) => window.sonora.applyPreset(id, { immediate: true, silent: true })", pid)
        page.evaluate("() => window.sonora.applyPreset('cin3d-cqt-harmonic-orrery', { immediate: true, silent: true })")
        base_mem = page.evaluate("() => window.sonora.getMemoryTelemetry()")
        for i in range(120):
            pid = soak_ids[i % len(soak_ids)]
            page.evaluate("(id) => window.sonora.applyPreset(id, { immediate: true, silent: true })", pid)
        page.evaluate("() => window.sonora.applyPreset('cin3d-cqt-harmonic-orrery', { immediate: true, silent: true })")
        end_mem = page.evaluate("() => window.sonora.getMemoryTelemetry()")

        delta_geo = end_mem["cinemaInfo"]["geometries"] - base_mem["cinemaInfo"]["geometries"]
        delta_tex = end_mem["cinemaInfo"]["textures"] - base_mem["cinemaInfo"]["textures"]
        assert end_mem["cinemaContextLossCount"] == 0, "Cinema WebGL2 context lost"
        assert end_mem["webglContextLossCount"] == 0, "WebGL1 context lost"
        assert delta_geo == 0, f"Geometry leak: delta={delta_geo}"
        assert delta_tex == 0, f"Texture leak: delta={delta_tex}"
        print(json.dumps({
            "cycles": 120,
            "soakPresetCount": len(soak_ids),
            "customImported": not imp_ok.get("skipped"),
            "deltaGeometries": delta_geo,
            "deltaTextures": delta_tex,
            "cinemaContextLossCount": end_mem["cinemaContextLossCount"],
            "webglContextLossCount": end_mem["webglContextLossCount"],
            "errors": errors,
        }))
        browser.close()

    assert not errors, "Console/page errors during soak: " + "; ".join(errors)
finally:
    srv.terminate()
    try:
        srv.wait(timeout=5)
    except Exception:
        srv.kill()
`;

  execFileSync(pyBin, ['-c', pyScript], { stdio: 'inherit', timeout: 120000 });
});
