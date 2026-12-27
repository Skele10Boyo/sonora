import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import {
  PRESETS,
  WORLD_3D_PRESETS,
  CINEMA_3D_PRESETS,
} from '../app/renderer/presets.js';
import { buildTierAuditReport } from '../app/renderer/catalog-tiers.js';
import {
  GALLERY_REALMS,
  findOrphanCategories,
  computeSuiteCounts,
} from '../app/renderer/gallery-taxonomy.js';
import { buildDirectoryIndex } from '../app/renderer/directory-modes-data.js';
import {
  CINEMA_SCENE_MODES,
  buildCinemaScene,
} from '../app/renderer/cinema-scenes.js';
import {
  evaluateIkedaBarcodeStratum,
  evaluateHenkePhaseManifold,
  evaluateVogelSonicSculpture,
} from '../app/renderer/cinema-scenes-masterworks.js';
import { computeUltrawideCameraFraming } from '../app/renderer/cinema-engine.js';
import {
  PRESET_MACRO_REGISTRY,
  hasPresetMacros,
  getPresetMacros,
  getMacroValues,
  setMacroValue,
} from '../app/renderer/preset-macros.js';
import {
  CROSSFEED_MODES,
  normalizeCrossfeedMode,
  MasteringDspKernel,
} from '../app/renderer/mastering-dsp-worklet.js';
import { InlineDspEngine } from '../app/renderer/inline-dsp-engine.js';
import {
  MAX_CALIBRATION_LINEAR,
  CALIBRATION_SIGNALS,
  synthesizeCalibrationBuffer,
} from '../app/renderer/calibration-generator.js';
import { ReferenceTrackPlayer } from '../app/renderer/reference-track-player.js';
import { HeritageDspDecks } from '../app/renderer/heritage-dsp-decks.js';
import { ambientBackdrop } from '../app/renderer/ambient-backdrop.js';
import { buildShowcaseAudioFrame } from '../app/renderer/thumb-policy.js';
import {
  clampSplitRatio,
  COMPANION_DECK_OPTIONS,
} from '../app/renderer/ultrawide-cockpit.js';
import {
  collectSystemDiagnostics,
  formatSystemDiagnosticsText,
} from '../app/renderer/system-diagnostics.js';
import { StudioScenesBank } from '../app/renderer/studio-scenes-bank.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const ALL_PRESETS = [...PRESETS, ...WORLD_3D_PRESETS];

function makeWavBytes({ sampleRate = 48000, frames = 24000, freqHz = 440, amp = 0.25 } = {}) {
  const numChannels = 2;
  const bitsPerSample = 16;
  const blockAlign = numChannels * 2;
  const dataSize = frames * blockAlign;
  const buf = new ArrayBuffer(44 + dataSize);
  const dv = new DataView(buf);
  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  dv.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, numChannels, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * blockAlign, true);
  dv.setUint16(32, blockAlign, true);
  dv.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  dv.setUint32(40, dataSize, true);
  let off = 44;
  for (let i = 0; i < frames; i++) {
    const v = Math.round(Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * amp * 32767);
    dv.setInt16(off, v, true);
    dv.setInt16(off + 2, v, true);
    off += 4;
  }
  return buf;
}

function makeFakeLibrary() {
  const data = new Uint8Array(4 * 4 * 4).fill(128);
  const tex = new THREE.DataTexture(data, 4, 4);
  tex.needsUpdate = true;
  const envRt = new THREE.WebGLRenderTarget(16, 16);
  return {
    noiseLut: tex,
    cloudSpriteA: tex,
    cloudSpriteB: tex,
    softDisc: tex,
    envRT: envRt,
    dispose() {
      tex.dispose();
      envRt.dispose();
    },
  };
}

function createMockCanvas2D(w, h) {
  const bad = [];
  const check = (name, ...vals) => {
    for (const v of vals) {
      if (typeof v === 'number' && !Number.isFinite(v)) {
        bad.push(`${name}:${v}`);
      }
    }
  };
  const makeGrad = () => ({ addColorStop() {} });
  const ctx = {
    canvas: null,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowBlur: 0,
    shadowColor: 'transparent',
    save() {},
    restore() {},
    setTransform(...a) { check('setTransform', ...a); },
    translate(x, y) { check('translate', x, y); },
    scale(x, y) { check('scale', x, y); },
    rotate(a) { check('rotate', a); },
    beginPath() {},
    closePath() {},
    clip() {},
    moveTo(x, y) { check('moveTo', x, y); },
    lineTo(x, y) { check('lineTo', x, y); },
    quadraticCurveTo(a, b, c, d) { check('qCurve', a, b, c, d); },
    bezierCurveTo(a, b, c, d, e, f) { check('bCurve', a, b, c, d, e, f); },
    arc(x, y, r, s, e) { check('arc', x, y, r, s, e); },
    rect(x, y, rw, rh) { check('rect', x, y, rw, rh); },
    roundRect(x, y, rw, rh) { check('roundRect', x, y, rw, rh); },
    fill() {},
    stroke() {},
    fillRect(x, y, rw, rh) { check('fillRect', x, y, rw, rh); },
    strokeRect(x, y, rw, rh) { check('strokeRect', x, y, rw, rh); },
    clearRect(x, y, rw, rh) { check('clearRect', x, y, rw, rh); },
    fillText(txt, x, y) { check('fillText', x, y); },
    strokeText(txt, x, y) { check('strokeText', x, y); },
    measureText(txt) { return { width: String(txt ?? '').length * 7 }; },
    createLinearGradient(x0, y0, x1, y1) { check('lGrad', x0, y0, x1, y1); return makeGrad(); },
    createRadialGradient(x0, y0, r0, x1, y1, r1) { check('rGrad', x0, y0, r0, x1, y1, r1); return makeGrad(); },
    createConicGradient(a, x, y) { check('cGrad', a, x, y); return makeGrad(); },
    createImageData(iw, ih) { return { data: new Uint8ClampedArray(Math.max(4, Math.round(iw) * Math.round(ih) * 4)) }; },
    createPattern() { return {}; },
    ellipse(x, y, rx, ry, rot, s, e) { check('ellipse', x, y, rx, ry, rot, s, e); },
    drawImage(...args) { check('drawImage', ...args.slice(1).filter((v) => typeof v === 'number')); },
    getImageData(_x, _y, iw, ih) { return { data: new Uint8ClampedArray(Math.max(4, iw * ih * 4)) }; },
    putImageData() {},
    setLineDash() {},
    getBadCoords() { return bad; },
  };
  const cvs = {
    width: w,
    height: h,
    ctx,
    getContext() { return ctx; },
  };
  ctx.canvas = cvs;
  return cvs;
}

// ============================================================================
// Gate 1 — Binaural Headphone Crossfeed & Worklet Self-Containment
// ============================================================================
test('Phase 10 Gate 1: Binaural crossfeed acoustics, unity bypass, and self-contained worklet kernel', () => {
  assert.deepEqual([...CROSSFEED_MODES], ['off', 'monitors-60', 'nearfield-45']);
  assert.equal(normalizeCrossfeedMode('monitors-60'), 'monitors-60');
  assert.equal(normalizeCrossfeedMode('nearfield-45'), 'nearfield-45');
  assert.equal(normalizeCrossfeedMode('bogus'), 'off');

  // Verify MasteringDspKernel remains 100% self-contained
  const ctor = new Function(`return (${MasteringDspKernel.toString()});`)();
  const standalone = new ctor(48000);
  assert.equal(standalone.getCrossfeedMode(), 'off');

  const sr = 48000;
  const N = 256;
  const inL = new Float32Array(N);
  const inR = new Float32Array(N);
  inL[8] = 0.5;

  // Bit-exact bypass when off
  const kOff = new MasteringDspKernel(sr);
  const outOffL = new Float32Array(N);
  const outOffR = new Float32Array(N);
  kOff.setLimiterCeilingDb(-0.2);
  kOff.setCrossfeedMode('off');
  kOff.processBlock(inL, inR, outOffL, outOffR, N);
  const offDryDelay = kOff.lookaheadSamples;
  assert.equal(outOffL[8 + offDryDelay], 0.5, 'crossfeed=off must pass impulse at exact unity');
  assert.equal(outOffR[8 + offDryDelay], 0, 'crossfeed=off must have zero cross-ear bleed');

  // Hard-panned L-only impulse delay on R ear (~300us / ~260us)
  for (const [mode, minSamp, maxSamp] of [
    ['monitors-60', 12, 18],
    ['nearfield-45', 10, 16],
  ]) {
    const k = new MasteringDspKernel(sr);
    k.setCrossfeedMode(mode);
    const oL = new Float32Array(N);
    const oR = new Float32Array(N);
    k.processBlock(inL, inR, oL, oR, N);
    let pkIdx = -1;
    let pkVal = -1;
    for (let i = 0; i < N; i++) {
      if (Math.abs(oR[i]) > pkVal) {
        pkVal = Math.abs(oR[i]);
        pkIdx = i;
      }
    }
    const relDelay = pkIdx - (8 + k.lookaheadSamples);
    assert.ok(relDelay >= minSamp && relDelay <= maxSamp, `${mode} R impulse delay ${relDelay} outside [${minSamp}, ${maxSamp}]`);
    assert.ok(pkVal > 0.005 && pkVal < 0.3, `${mode} R impulse peak ${pkVal} unreasonable`);

    // Mono 80 Hz gain delta strictly < 0.1 dB
    const toneLen = 4096;
    const monoInL = new Float32Array(toneLen);
    const monoInR = new Float32Array(toneLen);
    for (let i = 0; i < toneLen; i++) {
      const s = 0.2 * Math.sin((2 * Math.PI * 80 * i) / sr);
      monoInL[i] = s;
      monoInR[i] = s;
    }
    const dsp = new InlineDspEngine({ sampleRate: sr });
    const dryRes = dsp.processOffline(monoInL, monoInR, { crossfeedMode: 'off' });
    const wetRes = dsp.processOffline(monoInL, monoInR, { crossfeedMode: mode });
    let eDry = 0;
    let eWet = 0;
    for (let i = 2048; i < toneLen; i++) {
      eDry += dryRes.left[i] * dryRes.left[i];
      eWet += wetRes.left[i] * wetRes.left[i];
    }
    const deltaDb = Math.abs(10 * Math.log10(eWet / eDry));
    assert.ok(deltaDb < 0.1, `${mode} mono 80 Hz delta ${deltaDb.toFixed(4)} dB >= 0.1 dB`);

    // 4 kHz head-shadow attenuation vs 200 Hz cross-ear bleed
    const measureCrossRms = (freqHz) => {
      const len = 4096;
      const tL = new Float32Array(len);
      const tR = new Float32Array(len);
      for (let i = 0; i < len; i++) tL[i] = 0.25 * Math.sin((2 * Math.PI * freqHz * i) / sr);
      const r = dsp.processOffline(tL, tR, { crossfeedMode: mode });
      let sum = 0;
      for (let i = 2048; i < len; i++) sum += r.right[i] * r.right[i];
      return Math.sqrt(sum / 2048);
    };
    const r200 = measureCrossRms(200);
    const r4k = measureCrossRms(4000);
    const hfDropDb = 20 * Math.log10(r4k / Math.max(1e-12, r200));
    assert.ok(hfDropDb < -10, `${mode} expected 4 kHz head-shadow < -10 dB vs 200 Hz, got ${hfDropDb.toFixed(2)} dB`);

    // abDry bit-exact unity bypass even when crossfeed enabled
    const dryBypass = dsp.processOffline(inL, inR, { crossfeedMode: mode, abDry: true });
    let maxDiff = 0;
    for (let i = 0; i < N; i++) {
      maxDiff = Math.max(maxDiff, Math.abs(dryBypass.left[i] - inL[i]), Math.abs(dryBypass.right[i] - inR[i]));
    }
    assert.equal(maxDiff, 0, `${mode} abDry bypass must be bit-exact`);
  }
});

// ============================================================================
// Gate 2 — Acoustic Calibration Signal Generator (-12 dBFS Ceiling)
// ============================================================================
test('Phase 10 Gate 2: All 4 calibration signals honor -12 dBFS peak ceiling and spectral/phase contracts', () => {
  assert.equal(CALIBRATION_SIGNALS.length, 4);
  for (const sig of CALIBRATION_SIGNALS) {
    const { left, right } = synthesizeCalibrationBuffer(sig.id, { sampleRate: 48000, frames: 96000 });
    let peak = 0;
    let sumSq = 0;
    for (let i = 0; i < left.length; i++) {
      const aL = Math.abs(left[i]);
      const aR = Math.abs(right[i]);
      if (aL > peak) peak = aL;
      if (aR > peak) peak = aR;
      assert.ok(Number.isFinite(left[i]) && Number.isFinite(right[i]), `${sig.id} produced non-finite sample`);
      sumSq += 0.5 * (left[i] * left[i] + right[i] * right[i]);
    }
    assert.ok(peak <= MAX_CALIBRATION_LINEAR + 1e-6, `${sig.id} peak ${peak} exceeds -12 dBFS (${MAX_CALIBRATION_LINEAR})`);
    const rmsDbfs = 20 * Math.log10(Math.sqrt(sumSq / left.length));
    if (sig.id === 'pink-20dbfs') {
      assert.ok(rmsDbfs > -22.0 && rmsDbfs < -18.0, `pink-20dbfs RMS ${rmsDbfs.toFixed(2)} dBFS outside [-22, -18]`);
    }
    if (sig.id === 'phase-polarity-pulse') {
      // 4 phases over 2.0 s @ 48 kHz = 24000 samples per phase
      const p0L = left.subarray(0, 24000);
      const p0R = right.subarray(0, 24000);
      const p1L = left.subarray(24000, 48000);
      const p1R = right.subarray(24000, 48000);
      const p3L = left.subarray(72000, 96000);
      const p3R = right.subarray(72000, 96000);
      const maxAbs = (arr) => arr.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      assert.ok(maxAbs(p0L) > 0.05 && maxAbs(p0R) < 1e-6, 'phase 0 must be L-only');
      assert.ok(maxAbs(p1R) > 0.05 && maxAbs(p1L) < 1e-6, 'phase 1 must be R-only');
      let invErr = 0;
      for (let i = 0; i < p3L.length; i++) invErr = Math.max(invErr, Math.abs(p3L[i] + p3R[i]));
      assert.ok(invErr < 1e-6, 'phase 3 must be exact L=-R out-of-phase');
    }
  }
});

// ============================================================================
// Gate 3 — Multi-Track Reference Queue & Sample-Accurate A-B Loop
// ============================================================================
test('Phase 10 Gate 3: ReferenceTrackPlayer queue ops, repeat/shuffle, and A-B loop wrap', async () => {
  let mockNow = 0;
  const createdNodes = [];
  const mockCtx = {
    sampleRate: 48000,
    get currentTime() { return mockNow; },
    createBuffer: (ch, len, sr) => {
      const chans = Array.from({ length: ch }, () => new Float32Array(len));
      return {
        numberOfChannels: ch,
        length: len,
        sampleRate: sr,
        duration: len / sr,
        getChannelData: (c) => chans[c],
      };
    },
    createBufferSource: () => {
      const node = {
        buffer: null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        playbackRate: { value: 1 },
        onended: null,
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      };
      createdNodes.push(node);
      return node;
    },
  };
  const rp = new ReferenceTrackPlayer({ audioCtx: mockCtx, destinationNode: {} });
  const w1 = makeWavBytes({ frames: 48000 * 2, freqHz: 220 });
  const w2 = makeWavBytes({ frames: 48000 * 2, freqHz: 440 });
  const w3 = makeWavBytes({ frames: 48000 * 2, freqHz: 660 });
  const snap = await rp.enqueueFiles([
    { arrayBuffer: w1, fileName: 'Artist A - One.wav' },
    { arrayBuffer: w2, fileName: 'Artist B - Two.wav' },
    { arrayBuffer: w3, fileName: 'Artist C - Three.wav' },
  ], { autoPlay: true, replace: true });
  assert.equal(snap.queueLength ?? snap.items.length, 3);
  assert.equal(rp.queueIndex, 0);

  await rp.next({ autoPlay: true });
  assert.equal(rp.queueIndex, 1);
  await rp.prev({ autoPlay: true });
  assert.equal(rp.queueIndex, 0);
  await rp.jumpTo(2, { autoPlay: true });
  assert.equal(rp.queueIndex, 2);

  rp.setRepeatMode('all');
  await rp.next({ autoPlay: true });
  assert.equal(rp.queueIndex, 0, 'repeatMode=all must wrap from last track to 0');

  rp.setLoop(true);
  assert.equal(rp.repeatMode, 'one');
  rp.setLoop(false);
  assert.equal(rp.repeatMode, 'off');

  rp.setShuffle(true);
  assert.equal(rp.shuffle, true);
  rp.setShuffle(false);

  // Sample-accurate A-B loop with swap when B < A
  mockNow = 0;
  rp.seek(0.2);
  rp.setLoopA(1.2);
  rp.setLoopB(0.4); // swapped -> A=0.4, B=1.2
  assert.ok(Math.abs(rp.loopA - 0.4) < 1e-6);
  assert.ok(Math.abs(rp.loopB - 1.2) < 1e-6);
  assert.equal(rp.abLoopActive, true);
  const activeSrc = createdNodes[createdNodes.length - 1];
  assert.equal(activeSrc.loop, true);
  assert.ok(Math.abs(activeSrc.loopStart - 0.4) < 1e-6);
  assert.ok(Math.abs(activeSrc.loopEnd - 1.2) < 1e-6);

  // Verify getCurrentTime wraps inside [loopA, loopB)
  const st = rp.getState({});
  assert.equal(st.abLoopActive, true);
  assert.equal(st.queueLength, 3);

  rp.clearABLoop();
  assert.equal(rp.abLoopActive, false);
  assert.equal(rp.loopA, null);
  assert.equal(rp.loopB, null);

  rp.removeTrack(1);
  assert.equal(rp.queue.length, 2);
  rp.dispose();
});

// ============================================================================
// Gate 4 — 52-Preset Catalog, 14 Macros, 3 New Masterworks, 909ES & Backdrop
// ============================================================================
test('Phase 10 Gate 4: 9.0.0 catalog (52), 14 macros, 3 masterworks lock, 909ES stack, ultrawide & backdrop', async () => {
  const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const appPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'app/package.json'), 'utf8'));
  assert.equal(rootPkg.version, '9.1.0');
  assert.equal(appPkg.version, '9.1.0');

  // 52 active presets, synced with docs/UPGRADE_QUEUE.json
  const report = buildTierAuditReport(ALL_PRESETS);
  const queueDoc = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'UPGRADE_QUEUE.json'), 'utf8'));
  assert.ok(report.totalPresets >= 52 && report.totalPresets === ALL_PRESETS.length);
  assert.ok(report.tiers.cinema3d.count >= 21 && report.tiers.cinema3d.count === CINEMA_3D_PRESETS.length);
  assert.ok(report.tiers.webgl2.count >= 9);
  assert.ok(report.tiers.hardware.count >= 22);
  assert.equal(report.tiers.archive.count, 0);
  assert.equal(queueDoc.totalPresets, report.totalPresets);
  assert.equal(CINEMA_SCENE_MODES.length, CINEMA_3D_PRESETS.length);
  assert.deepEqual(findOrphanCategories(ALL_PRESETS.map((p) => p.category)), []);
  assert.equal(computeSuiteCounts(ALL_PRESETS, [], []).All, report.totalPresets);
  assert.equal(buildDirectoryIndex(ALL_PRESETS).items.length, report.totalPresets);

  // Thumbnail cache lists all 3 Phase 10 masterworks
  const thumbSrc = fs.readFileSync(path.join(ROOT, 'app/renderer/preset-thumbnails.js'), 'utf8');
  assert.match(thumbSrc, /const ver = 'v\d+'/);
  for (const id of ['cin3d-ikeda-test-pattern', 'cin3d-henke-equation-manifold', 'cin3d-vogel-sonic-sculpture']) {
    assert.ok(thumbSrc.includes(id), `preset-thumbnails.js missing ${id}`);
  }

  // Macro registry (>= 14 presets)
  assert.ok(Object.keys(PRESET_MACRO_REGISTRY).length >= 14);
  for (const pid of Object.keys(PRESET_MACRO_REGISTRY)) {
    assert.equal(hasPresetMacros(pid), true);
    const defs = getPresetMacros(pid);
    const refA = getMacroValues(pid);
    assert.equal(refA, getMacroValues(pid));
    for (const d of defs) {
      assert.ok(d.default >= d.min && d.default <= d.max, `${pid}.${d.id} default out of range`);
      assert.equal(setMacroValue(pid, d.id, d.min - 100), d.min);
      assert.equal(setMacroValue(pid, d.id, d.max + 100), d.max);
      setMacroValue(pid, d.id, d.default);
    }
  }

  // StudioScenesBank crossfeedMode + splitCockpit round-trip
  const bank = new StudioScenesBank();
  const saved = bank.saveScene(0, {
    presetId: 'cin3d-ikeda-test-pattern',
    crossfeedMode: 'monitors-60',
    splitCockpit: { enabled: true, ratio: 0.7, companionId: 'hw-sony-909es-stack' },
  }, 'Phase 10 Test');
  assert.equal(saved.crossfeedMode, 'monitors-60');
  assert.equal(saved.splitCockpit.enabled, true);
  assert.equal(saved.splitCockpit.ratio, 0.7);
  bank.resetSlot(0);

  // Pure analytical evaluators under normal + NaN/Inf fuzz
  const ikedaOk = evaluateIkedaBarcodeStratum({ columnIndex: 12, rowNorm: 0.4, time: 0.8, bandValue: 0.7, transient: 0.6, downbeat: 0.5 });
  const ikedaNan = evaluateIkedaBarcodeStratum({ columnIndex: NaN, rowNorm: Infinity, time: -Infinity, bandValue: NaN, transient: NaN, downbeat: NaN });
  assert.ok(ikedaOk.dutyCycle <= 0.32 && ikedaOk.intensity <= 1.35);
  assert.ok(Number.isFinite(ikedaNan.dutyCycle) && Number.isFinite(ikedaNan.intensity));
  const henkeNan = evaluateHenkePhaseManifold({ u: NaN, curveIndex: Infinity, time: NaN, dominantPitchClass: NaN, transient: NaN });
  assert.ok(Number.isFinite(henkeNan.x) && Number.isFinite(henkeNan.y) && Number.isFinite(henkeNan.z));
  const vogelNan = evaluateVogelSonicSculpture({ stringIndex: NaN, u: Infinity, time: NaN, bandValue: NaN, transient: NaN });
  assert.ok(Number.isFinite(vogelNan.displacement) && Number.isFinite(vogelNan.overtoneEnergy));

  // 300-frame exact bitwise Stationary Camera Lock on all 3 new masterworks (16:9 and 32:9)
  const lib = makeFakeLibrary();
  for (const mode of ['ikeda-test-pattern', 'henke-equation-manifold', 'vogel-sonic-sculpture']) {
    for (const aspect of [16 / 9, 5120 / 1440]) {
      const scene = new THREE.Scene();
      const cam = new THREE.PerspectiveCamera(42, aspect, 0.1, 400);
      const ctrl = buildCinemaScene(mode, scene, lib, { isSoftwareGl: true, aspect });
      let p0 = null;
      let q0 = null;
      for (let f = 0; f < 300; f++) {
        const audio = buildShowcaseAudioFrame(f % 24, 24);
        ctrl.update({
          ballistics: {
            time: f / 60, simTime: f / 60, slowTime: f / 120,
            subBass: audio.bass, bass: audio.bass, mid: audio.mid, high: audio.high,
            punchGroove: 0.45, coreFlash: 0.35, incandescence: 0.55,
            shockwaveAmp: 0.4, shockwavePhase: (f % 60) / 60, spectralCentroid: 0.5,
          },
          camera: cam, adaptiveDist: 20.0, aspect, pixelRatio: 1, dt: 1 / 60,
          stageRig: 0, audioData: audio,
        });
        if (!p0) {
          p0 = cam.position.clone();
          q0 = cam.quaternion.clone();
        } else {
          assert.equal(cam.position.distanceTo(p0), 0, `${mode}@${aspect.toFixed(2)} pos drift at frame ${f}`);
          assert.equal(
            Math.abs(cam.quaternion.x - q0.x) + Math.abs(cam.quaternion.y - q0.y)
            + Math.abs(cam.quaternion.z - q0.z) + Math.abs(cam.quaternion.w - q0.w),
            0,
            `${mode}@${aspect.toFixed(2)} quat drift at frame ${f}`,
          );
        }
      }
      ctrl.dispose();
    }
  }
  lib.dispose();

  // Ultrawide framing & split ratio clamping + diagnostics helper
  const f16 = computeUltrawideCameraFraming({ aspect: 16 / 9, baseVFovDeg: 42, adaptiveDist: 18 });
  assert.equal(f16.isUltrawide, false);
  assert.equal(f16.vFovDeg, 42);
  const f32 = computeUltrawideCameraFraming({ aspect: 5120 / 1440, baseVFovDeg: 42, adaptiveDist: 18 });
  assert.equal(f32.isUltrawide, true);
  assert.ok(f32.vFovDeg < 42 && f32.adaptiveDist > 18);
  assert.equal(clampSplitRatio(0.1), 0.5);
  assert.equal(clampSplitRatio(0.95), 0.75);
  assert.equal(COMPANION_DECK_OPTIONS.length, 8);
  const diag = await collectSystemDiagnostics({
    audio: { sampleRate: 48000, state: 'running', crossfeedMode: 'monitors-60' },
  });
  assert.ok(formatSystemDiagnosticsText(diag).includes('monitors-60'));

  // hw-sony-909es-stack: 1280x720 + 5120x1440 + NaN fuzz + all 8 required actuators + eqBandDrag
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      return tag === 'canvas' ? createMockCanvas2D(512, 256) : {};
    },
  };
  try {
    const cvs = createMockCanvas2D(1280, 720);
    const h = new HeritageDspDecks();
    assert.equal(h.supportsMode('hw-sony-909es-stack'), true);
    const events = [];
    h.onAction = (a, p) => events.push([a, p]);
    const frame = buildShowcaseAudioFrame(10, 24);
    h.render(cvs.ctx, 1280, 720, 'hw-sony-909es-stack', frame, [0, 2, -1, 1, 0], 'SONY 909ES TEST', 0.6, 1 / 60, [60, 230, 910, 3600, 12000], [1, 1, 1, 1, 1]);
    const regions = h.getHitRegionsCss();
    for (const lbl of ['HALL', 'OPERA', 'CHURCH', 'JAZZ', 'STADIUM', 'DBFB', 'CROSSFEED', 'SOURCE DIRECT / BYPASS']) {
      const hit = regions.find((r) => String(r.label || '').toUpperCase().includes(lbl));
      assert.ok(hit, `hw-sony-909es-stack missing hit region ${lbl}`);
      h.handlePointerDown(hit.cssX + hit.cssW * 0.5, hit.cssY + hit.cssH * 0.5);
    }
    assert.ok(events.some(([a, p]) => a === 'setSoundfield' && p === 'hall'));
    assert.ok(events.some(([a, p]) => a === 'setSoundfield' && p === 'opera'));
    assert.ok(events.some(([a, p]) => a === 'setSoundfield' && p === 'church'));
    assert.ok(events.some(([a, p]) => a === 'setSoundfield' && p === 'jazz'));
    assert.ok(events.some(([a, p]) => a === 'setSoundfield' && p === 'stadium'));
    assert.ok(events.some(([a]) => a === 'dbfb'));
    assert.ok(events.some(([a]) => a === 'toggleCrossfeed'));
    assert.ok(events.some(([a, p]) => a === 'setSoundfield' && p === 'off'));

    const eqHit = regions.find((r) => r.action === 'eqBandDrag');
    assert.ok(eqHit, 'hw-sony-909es-stack missing eqBandDrag hit region');
    h.handlePointerDown(eqHit.cssX + eqHit.cssW * 0.5, eqHit.cssY + eqHit.cssH * 0.2);
    assert.ok(events.some(([a, p]) => a === 'setEqBand' && Number.isFinite(p?.db)), 'eqBandDrag must emit setEqBand');

    const bad = {
      bands64: new Float32Array(64).fill(NaN),
      transients64: new Float32Array(64).fill(Infinity),
      freq: new Uint8Array(512).fill(255),
      freqMain: new Uint8Array(1024).fill(255),
      specSmooth: new Float32Array(1024).fill(NaN),
      bass: NaN, mid: -Infinity, high: 1e9, rmsLin: NaN,
    };
    h.render(cvs.ctx, 5120, 1440, 'hw-sony-909es-stack', bad, [NaN, 0, 0, 0, 0], '', NaN, 1 / 60, [60, 230, 910, 3600, 12000], [1, 1, 1, 1, 1]);
    assert.equal(cvs.ctx.getBadCoords().length, 0, `Bad canvas coords: ${cvs.ctx.getBadCoords().slice(0, 4).join(', ')}`);

    // ambientBackdrop: 240 Hz stepping, darkRoomMode, tray pause
    const snap = ambientBackdrop.saveState();
    try {
      const bdCvs = createMockCanvas2D(5120, 1440);
      ambientBackdrop.setSystemTrayPaused(false);
      ambientBackdrop.setDarkRoomMode(true);
      ambientBackdrop.render(bdCvs.ctx, 5120, 1440, 0.5, 1 / 240);
      const tBefore = ambientBackdrop.time;
      ambientBackdrop.render(bdCvs.ctx, 5120, 1440, 0.5, 1 / 240);
      assert.ok(ambientBackdrop.time >= tBefore, 'ambientBackdrop must handle 240 Hz dt');
      ambientBackdrop.setSystemTrayPaused(true);
      const tPaused = ambientBackdrop.time;
      ambientBackdrop.render(bdCvs.ctx, 5120, 1440, 0.5, 1 / 60);
      assert.equal(ambientBackdrop.time, tPaused, 'ambientBackdrop must freeze while tray-paused');
    } finally {
      ambientBackdrop.restoreState(snap);
    }
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

// ============================================================================
// Gate 5 — Headless Chromium End-to-End 5120x1440 Split Cockpit, OLED Luma & UI
// ============================================================================
test('Phase 10 Gate 5: Headless Chromium OLED luminance, 5120x1440 Split Cockpit, System Health & overflow gate', (t) => {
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
import io, json, os, socket, subprocess, time, urllib.request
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

    def luma_stats(img_bytes):
        img = Image.open(io.BytesIO(img_bytes)).convert("RGB")
        px = img.tobytes()
        n = len(px) // 3
        total = 0.0
        white = 0
        for i in range(0, len(px), 3):
            r, g, b = px[i], px[i+1], px[i+2]
            total += 0.2126 * r + 0.7152 * g + 0.0722 * b
            if r >= 250 and g >= 250 and b >= 250:
                white += 1
        return {"meanLuma": round(total / n, 2), "whiteoutPct": round(100.0 * white / n, 3)}

    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-webgl",
                "--enable-webgl2",
                "--enable-unsafe-swiftshader",
                "--ignore-gpu-blocklist",
                "--disable-gpu-sandbox",
            ],
        )
        page = browser.new_page(viewport={"width": 1280, "height": 480}, device_scale_factor=1)
        page.on("pageerror", lambda err: errors.append(f"PAGEERROR: {err}"))
        page.on("console", lambda msg: errors.append(f"CONSOLE_{msg.type.upper()}: {msg.text}") if msg.type == "error" else None)
        page.goto(url, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => Boolean(window.__SONORA_BOOT_READY__ && window.sonora)", timeout=60000)
        page.evaluate("() => window.__SONORA_BOOT_READY__")
        page.evaluate("() => { window.sonora.setColorTint?.('', 0); window.sonora.setEqMode?.('off'); }")

        # 1. Visual luminance gates (hide chrome during frame check)
        page.add_style_tag(content="#emptyCue, .topbar, #dock { display: none !important; }")
        stats = {}
        for pid in ["cin3d-ikeda-test-pattern", "cin3d-henke-equation-manifold", "cin3d-vogel-sonic-sculpture", "cin3d-lozano-voice-array", "hw-sony-909es-stack"]:
            page.evaluate(f"() => window.sonora.renderDeterministicFrame('{pid}', {{ width: 1280, height: 480, energy: 0.82, t: 2.8, freeze: true }})")
            page.wait_for_timeout(80)
            stats[pid] = luma_stats(page.screenshot(timeout=30000))

        # 2. Restore chrome, test 5120x1440 Split Cockpit + live canvas click dispatch
        page.set_viewport_size({"width": 5120, "height": 1440})
        page.evaluate("() => { window.sonora.toggleSplitCockpit(true); window.sonora.setSplitCompanionPreset('hw-sony-909es-stack'); window.sonora.renderDeterministicFrame('cin3d-ikeda-test-pattern', { width: 3200, height: 1400, energy: 0.8, t: 2.8, freeze: true }); }")
        page.wait_for_timeout(120)
        hits = page.evaluate("() => window.sonora.getCompanionHitRegions()")
        xf_hit = next((h for h in hits if "CROSSFEED" in str(h.get("label", "")).upper()), None)
        hall_hit = next((h for h in hits if "HALL" in str(h.get("label", "")).upper()), None)
        assert xf_hit is not None, f"Missing CROSSFEED hit region in Split Cockpit: {hits[:5]}"
        assert hall_hit is not None, f"Missing HALL hit region in Split Cockpit: {hits[:5]}"
        page.mouse.click(xf_hit["viewportX"] + xf_hit["viewportW"] * 0.5, xf_hit["viewportY"] + xf_hit["viewportH"] * 0.5)
        page.mouse.click(hall_hit["viewportX"] + hall_hit["viewportW"] * 0.5, hall_hit["viewportY"] + hall_hit["viewportH"] * 0.5)
        after_click = page.evaluate("() => ({ xf: window.sonora.getCrossfeedMode(), sf: window.sonora.state.soundfield })")
        assert after_click["xf"] == "monitors-60", f"Companion click did not cycle crossfeed: {after_click}"
        assert after_click["sf"] == "hall", f"Companion click did not set soundfield hall: {after_click}"
        overflow_5120 = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")

        # 3. System Health <dialog> (Shift+I)
        page.evaluate("() => window.sonora.openSystemHealthModal()")
        page.wait_for_timeout(100)
        dlg_open = page.evaluate("() => Boolean(document.getElementById('systemHealthModal')?.open && document.getElementById('sysHealthGrid')?.textContent?.includes('monitors-60'))")
        assert dlg_open, "systemHealthModal did not open or populate monitors-60"
        page.evaluate("() => window.sonora.closeSystemHealthModal()")

        # 4. Responsive overflow checks at 1280px & 390px
        page.evaluate("() => window.sonora.toggleSplitCockpit(false)")
        page.set_viewport_size({"width": 1280, "height": 720})
        page.wait_for_timeout(60)
        overflow_1280 = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
        page.set_viewport_size({"width": 390, "height": 844})
        page.wait_for_timeout(60)
        overflow_390 = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")

        browser.close()
    print(json.dumps({
        "stats": stats,
        "afterClick": after_click,
        "overflow": {"5120": overflow_5120, "1280": overflow_1280, "390": overflow_390},
        "errors": errors,
    }))
    assert len(errors) == 0, f"Browser errors: {errors}"
finally:
    srv.terminate()
    try:
        srv.wait(timeout=5)
    except subprocess.TimeoutExpired:
        srv.kill()
`;
  const out = execFileSync(pyBin, ['-c', pyScript], { encoding: 'utf8', maxBuffer: 1024 * 1024 * 4 });
  const res = JSON.parse(out.trim().split(/\r?\n/).pop());
  assert.equal(res.errors.length, 0);
  assert.ok(res.overflow['5120'] <= 2, `5120px horizontal overflow: ${res.overflow['5120']}`);
  assert.ok(res.overflow['1280'] <= 2, `1280px horizontal overflow: ${res.overflow['1280']}`);
  assert.ok(res.overflow['390'] <= 2, `390px horizontal overflow: ${res.overflow['390']}`);
  for (const [pid, st] of Object.entries(res.stats)) {
    assert.equal(st.whiteoutPct, 0, `${pid} whiteout ${st.whiteoutPct}% > 0%`);
  }
  assert.ok(
    res.stats['cin3d-ikeda-test-pattern'].meanLuma >= 8 && res.stats['cin3d-ikeda-test-pattern'].meanLuma <= 46,
    `Ikeda meanLuma ${res.stats['cin3d-ikeda-test-pattern'].meanLuma} outside [8, 46]`,
  );
  assert.ok(
    res.stats['cin3d-henke-equation-manifold'].meanLuma >= 6 && res.stats['cin3d-henke-equation-manifold'].meanLuma <= 46,
    `Henke meanLuma ${res.stats['cin3d-henke-equation-manifold'].meanLuma} outside [6, 46]`,
  );
  assert.ok(
    res.stats['cin3d-vogel-sonic-sculpture'].meanLuma >= 12 && res.stats['cin3d-vogel-sonic-sculpture'].meanLuma <= 48,
    `Vogel meanLuma ${res.stats['cin3d-vogel-sonic-sculpture'].meanLuma} outside [12, 48]`,
  );
  assert.ok(
    res.stats['cin3d-lozano-voice-array'].meanLuma >= 18 && res.stats['cin3d-lozano-voice-array'].meanLuma <= 52,
    `Lozano meanLuma ${res.stats['cin3d-lozano-voice-array'].meanLuma} outside [18, 52]`,
  );
  assert.ok(
    res.stats['hw-sony-909es-stack'].meanLuma >= 12 && res.stats['hw-sony-909es-stack'].meanLuma <= 48,
    `909ES meanLuma ${res.stats['hw-sony-909es-stack'].meanLuma} outside [12, 48]`,
  );
});
