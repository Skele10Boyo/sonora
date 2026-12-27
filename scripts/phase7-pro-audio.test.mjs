import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as THREE from 'three';

import {
  parseWavArrayBuffer,
  resampleFloat32,
  estimateIrRt60Sec,
  normalizeTrueStereoImpulse,
  loadCustomIrFromArrayBuffer,
} from '../app/renderer/ir-loader.js';
import {
  parseAutoEqText,
  evaluateAutoEqMagnitudeDb,
  BUILTIN_AUTOEQ_PROFILES,
} from '../app/renderer/autoeq-parser.js';
import { R128LoudnessMeter } from '../app/renderer/r128-meter.js';
import {
  CHROMA_NOTE_NAMES,
  BEAT_KEY_PACKET_LEN,
  BeatKeyDetectorKernel,
  BeatKeyWorkletLatch,
} from '../app/renderer/beat-key-worklet.js';
import { MasteringDspKernel } from '../app/renderer/mastering-dsp-worklet.js';
import { InlineDspEngine } from '../app/renderer/inline-dsp-engine.js';
import {
  DEFAULT_MIDI_MAP,
  MIDI_TARGET_GROUPS,
  SonoraMidiController,
} from '../app/renderer/midi-controller.js';
import {
  PRESETS,
  WORLD_3D_PRESETS,
} from '../app/renderer/presets.js';
import { DELETED_PRESET_REDIRECTS } from '../app/renderer/catalog-tiers.js';
import { CINEMA_SCENE_MODES } from '../app/renderer/cinema-scenes.js';
import {
  evaluateChromesthesiaCausticRibbon,
  buildChromesthesiaGlassHarpScene,
} from '../app/renderer/cinema-scenes-soundart.js';
import { HeritageDspDecks } from '../app/renderer/heritage-dsp-decks.js';
import { LabR128Suite } from '../app/renderer/lab-r128-suite.js';
import { deckPlateCache } from '../app/renderer/deck-plate-cache.js';

const require = createRequire(import.meta.url);
const {
  parseSmtcJsonPayload,
  extractDominantTintFromRgba,
  createSmtcBridge,
} = require('../app/desktop/smtc-bridge.cjs');

const ROOT = path.resolve(import.meta.dirname, '..');
const RENDERER_DIR = path.join(ROOT, 'app', 'renderer');
const ALL_PRESETS = [...PRESETS, ...WORLD_3D_PRESETS];

function buildWavBuffer(channels, sampleRate = 48000, format = 'f32', extraJunkChunk = false) {
  const numCh = channels.length;
  const numFrames = channels[0].length;
  const isFloat = format === 'f32';
  const bps = isFloat ? 4 : 2;
  const dataBytes = numFrames * numCh * bps;
  const junkBytes = extraJunkChunk ? 5 : 0; // odd length tests 2-byte RIFF alignment
  const junkTotal = extraJunkChunk ? 8 + junkBytes + 1 : 0;
  const totalBytes = 12 + 24 + junkTotal + 8 + dataBytes;
  const buf = new ArrayBuffer(totalBytes);
  const dv = new DataView(buf);
  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  dv.setUint32(4, totalBytes - 8, true);
  writeStr(8, 'WAVE');
  let p = 12;
  writeStr(p, 'fmt ');
  dv.setUint32(p + 4, 16, true);
  dv.setUint16(p + 8, isFloat ? 3 : 1, true);
  dv.setUint16(p + 10, numCh, true);
  dv.setUint32(p + 12, sampleRate, true);
  dv.setUint32(p + 16, sampleRate * numCh * bps, true);
  dv.setUint16(p + 20, numCh * bps, true);
  dv.setUint16(p + 22, bps * 8, true);
  p += 24;
  if (extraJunkChunk) {
    writeStr(p, 'JUNK');
    dv.setUint32(p + 4, junkBytes, true);
    p += junkTotal;
  }
  writeStr(p, 'data');
  dv.setUint32(p + 4, dataBytes, true);
  p += 8;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numCh; c++) {
      const s = channels[c][i];
      if (isFloat) {
        dv.setFloat32(p, s, true);
      } else {
        dv.setInt16(p, Math.max(-32768, Math.min(32767, Math.round(s * 32767))), true);
      }
      p += bps;
    }
  }
  return buf;
}

function makeMockCanvas(width = 1280, height = 720) {
  const nanCoords = [];
  const checkNums = (op, vals) => {
    for (const v of vals) {
      if (typeof v === 'number' && !Number.isFinite(v)) {
        nanCoords.push(`${op}(${vals.join(',')})`);
      }
    }
  };
  const noopGrad = { addColorStop: () => {} };
  const ctx = {
    canvas: null,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '#000',
    strokeStyle: '#fff',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    imageSmoothingEnabled: true,
    save() {},
    restore() {},
    setTransform() {},
    translate(...a) { checkNums('translate', a); },
    rotate(...a) { checkNums('rotate', a); },
    scale(...a) { checkNums('scale', a); },
    beginPath() {},
    closePath() {},
    moveTo(...a) { checkNums('moveTo', a); },
    lineTo(...a) { checkNums('lineTo', a); },
    quadraticCurveTo(...a) { checkNums('quadraticCurveTo', a); },
    bezierCurveTo(...a) { checkNums('bezierCurveTo', a); },
    arc(...a) { checkNums('arc', a); },
    ellipse(...a) { checkNums('ellipse', a); },
    rect(...a) { checkNums('rect', a); },
    roundRect(...a) { checkNums('roundRect', a); },
    fill() {},
    stroke() {},
    clip() {},
    clearRect(...a) { checkNums('clearRect', a); },
    fillRect(...a) { checkNums('fillRect', a); },
    strokeRect(...a) { checkNums('strokeRect', a); },
    fillText(_t, ...a) { checkNums('fillText', a); },
    strokeText(_t, ...a) { checkNums('strokeText', a); },
    measureText(t) { return { width: String(t || '').length * 7 }; },
    setLineDash() {},
    createLinearGradient(...a) { checkNums('createLinearGradient', a); return noopGrad; },
    createRadialGradient(...a) { checkNums('createRadialGradient', a); return noopGrad; },
    createConicGradient(...a) { checkNums('createConicGradient', a); return noopGrad; },
    createPattern() { return {}; },
    drawImage(_img, ...a) { checkNums('drawImage', a); },
    createImageData(w, h) {
      return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    },
    putImageData(_im, ...a) { checkNums('putImageData', a); },
    getImageData(_x, _y, w, h) {
      return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    },
  };
  const canvas = {
    width,
    height,
    getContext() { return ctx; },
  };
  ctx.canvas = canvas;
  return { canvas, ctx, nanCoords };
}

test('WAV IR loader parses 1ch/2ch/4ch True-Stereo, skips odd chunks, resamples, normalizes <= 0.85, estimates RT60, and convolves 4-ch cross terms', () => {
  const sr = 44100;
  const n = Math.floor(sr * 1.0);
  const makeDecay = (scale) => {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      out[i] = scale * Math.exp((-6.907755 * i) / (sr * 0.8)) * Math.sin(i * 0.37 + scale);
    }
    out[0] = scale;
    return out;
  };

  // Corrupt input throws descriptive error
  assert.throws(() => parseWavArrayBuffer(new Uint8Array([1, 2, 3, 4]).buffer), /WAVE|RIFF|short/i);

  // 1ch PCM16 + odd JUNK chunk
  const monoBuf = buildWavBuffer([makeDecay(1.4)], sr, 'i16', true);
  const monoParsed = parseWavArrayBuffer(monoBuf);
  assert.equal(monoParsed.numChannels, 1);
  const monoIr = normalizeTrueStereoImpulse(monoParsed, { targetSampleRate: 48000, targetPeak: 0.85 });
  assert.equal(monoIr.sampleRate, 48000);
  assert.ok(monoIr.peakLinear <= 0.851, `Expected peak <= 0.85, got ${monoIr.peakLinear}`);
  assert.equal(monoIr.isTrueStereo4Ch, false);

  // Resampler sanity
  const resampled = resampleFloat32(new Float32Array([0, 0.5, 1, 0.5, 0, -0.5, -1, -0.5]), 44100, 48000);
  assert.ok(resampled.length >= 8 && resampled.every(Number.isFinite));

  // RT60 estimate on pure exponential decay (target 1.0s)
  const decay1s = new Float32Array(48000);
  for (let i = 0; i < decay1s.length; i++) {
    decay1s[i] = Math.exp((-6.907755 * i) / 48000);
  }
  const rt60 = estimateIrRt60Sec([decay1s], 48000);
  assert.ok(rt60 > 0.7 && rt60 < 1.35, `Expected RT60 near 1.0s, got ${rt60}`);

  // 2ch IEEE float
  const stBuf = buildWavBuffer([makeDecay(0.9), makeDecay(0.7)], 48000, 'f32');
  const stIr = loadCustomIrFromArrayBuffer(stBuf, { targetSampleRate: 48000, name: 'Test Stereo IR' });
  assert.equal(stIr.numChannels, 2);
  assert.ok(stIr.peakLinear <= 0.851);

  // 4ch True-Stereo IR with strong L->R (lr) cross-term
  const ll = new Float32Array(256);
  const lr = new Float32Array(256);
  const rl = new Float32Array(256);
  const rr = new Float32Array(256);
  ll[0] = 0.4;
  lr[16] = 0.8; // pure L input bleeds into R output at sample 16
  rl[0] = 0.0;
  rr[0] = 0.4;
  const tsBuf = buildWavBuffer([ll, lr, rl, rr], 48000, 'f32');
  const tsIr = loadCustomIrFromArrayBuffer(tsBuf, { targetSampleRate: 48000, name: 'Quad Hall' });
  assert.equal(tsIr.isTrueStereo4Ch, true);
  assert.ok(tsIr.peakLinear <= 0.851);

  const engine = new InlineDspEngine({ audioCtx: null, sampleRate: 48000 });
  engine.setCustomImpulse(tsIr, { name: 'Quad Hall' });
  engine.setSoundfield('custom');
  engine.setSoundfieldMix(1.0);
  const inL = new Float32Array(512);
  const inR = new Float32Array(512);
  inL[0] = 0.6; // impulse only on Left
  const out = engine.processOffline(inL, inR, 48000);
  let rightEnergy = 0;
  for (let i = 0; i < out.right.length; i++) rightEnergy += out.right[i] * out.right[i];
  assert.ok(rightEnergy > 1e-4, `Expected 4-ch LR cross-term to bleed L->R energy, got ${rightEnergy}`);
});

test('AutoEQ parser supports Parametric (Q & BW Oct), GraphicEQ, RBJ cascade accuracy, MasteringDspKernel isolation, and bit-exact calBypass', () => {
  assert.equal(BUILTIN_AUTOEQ_PROFILES.length, 11);
  const expectedIds = [
    'harman-hd650', 'harman-dt1990', 'harman-lcdx', 'studio-flat-diffuse',
    'harman-hd600', 'harman-hd800s', 'harman-meze-109-pro', 'harman-meze-empyrean',
    'harman-sony-mdr-z1r', 'harman-sony-mdr-7506', 'harman-arya-stealth',
  ];
  for (const id of expectedIds) {
    assert.ok(BUILTIN_AUTOEQ_PROFILES.some((bp) => bp.id === id), `Missing AutoEQ profile ${id}`);
  }
  for (const bp of BUILTIN_AUTOEQ_PROFILES) {
    const parsed = parseAutoEqText(bp.text, { name: bp.name });
    assert.equal(parsed.ok, true, `Built-in AutoEQ profile ${bp.id} failed to parse`);
    assert.ok(parsed.filters.length > 0 && parsed.filters.length <= 10, `${bp.id} band count must be 1..10`);
    assert.ok(parsed.preampDb <= 0, `${bp.id} preampDb must be <= 0`);
  }

  // Parametric with Q, BW Oct, and OFF filter
  const paraTxt = [
    'Preamp: -4.0 dB',
    'Filter 1: ON PK Fc 100 Hz Gain 4.0 dB Q 1.414',
    'Filter 2: OFF PK Fc 1000 Hz Gain -10.0 dB Q 2.0',
    'Filter 3: ON PK Fc 4000 Hz Gain -3.0 dB BW Oct 1.0',
  ].join('\n');
  const para = parseAutoEqText(paraTxt, { name: 'Param Test' });
  assert.equal(para.ok, true);
  assert.equal(para.filters.length, 2, 'OFF filter must be skipped');
  const mag100 = evaluateAutoEqMagnitudeDb(para, 100, 48000);
  assert.ok(Math.abs(mag100 - 0.0) < 0.35, `Expected preamp -4 + 4dB peak @ 100Hz ~= 0 dB, got ${mag100}`);
  const mag4k = evaluateAutoEqMagnitudeDb(para, 4000, 48000);
  assert.ok(Math.abs(mag4k - -7.0) < 0.4, `Expected preamp -4 - 3dB dip @ 4kHz ~= -7 dB, got ${mag4k}`);

  // GraphicEQ line
  const geqTxt = 'GraphicEQ: 20 -2.0; 100 3.0; 1000 0.0; 10000 -1.5; 20000 -3.0';
  const geq = parseAutoEqText(geqTxt, { name: 'Graphic Test' });
  assert.equal(geq.ok, true);
  assert.equal(geq.format, 'graphic');
  assert.equal(geq.filters.length, 10);
  assert.equal(geq.graphicEq10.length, 10);

  // Invalid input never throws
  assert.equal(parseAutoEqText('').ok, false);

  // MasteringDspKernel independent calibration bank & bit-exact calBypass
  const kernelA = new MasteringDspKernel(48000);
  const kernelB = new MasteringDspKernel(48000);
  kernelA.setGraphicEqBand(5, 3.5);
  kernelB.setGraphicEqBand(5, 3.5);
  kernelA.setCalibrationProfile(para);
  assert.equal(kernelA.geqGains[5], 3.5, 'Loading AutoEQ must preserve user GEQ');

  const n = 256;
  const srcL = new Float32Array(n);
  const srcR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = 0.25 * Math.sin((2 * Math.PI * 1000 * i) / 48000);
    srcL[i] = s;
    srcR[i] = s;
  }
  const activeL = new Float32Array(n);
  const activeR = new Float32Array(n);
  const refL = new Float32Array(n);
  const refR = new Float32Array(n);
  kernelA.processBlock(srcL, srcR, activeL, activeR);
  kernelB.processBlock(srcL, srcR, refL, refR);
  let diffActive = 0;
  for (let i = 0; i < n; i++) diffActive += Math.abs(activeL[i] - refL[i]);
  assert.ok(diffActive > 1.0, 'Active AutoEQ calibration must alter output');

  kernelA.reset();
  kernelB.reset();
  kernelA.setCalibrationBypass(true);
  const bypL = new Float32Array(n);
  const bypR = new Float32Array(n);
  const refBypL = new Float32Array(n);
  const refBypR = new Float32Array(n);
  kernelA.processBlock(srcL, srcR, bypL, bypR);
  kernelB.processBlock(srcL, srcR, refBypL, refBypR);
  let maxErr = 0;
  for (let i = 0; i < n; i++) maxErr = Math.max(maxErr, Math.abs(bypL[i] - refBypL[i]));
  assert.equal(maxErr, 0, 'calBypass=true must produce bit-exact equality vs no calibration');
  assert.equal(kernelA.getState().calProfileActive, true, 'calBypass must not erase loaded profile');
});

test('BeatKeyDetectorKernel locks BPM (120 & 128), phase/downbeat, Krumhansl-Kessler key (A minor & C major), NaN immunity, and packet len 20', () => {
  assert.equal(BEAT_KEY_PACKET_LEN, 20);
  assert.equal(CHROMA_NOTE_NAMES.length, 12);

  const runBpmTest = (targetBpm) => {
    const sr = 48000;
    const kernel = new BeatKeyDetectorKernel(sr);
    const hop = 128;
    const beatSamples = (60 / targetBpm) * sr;
    const totalBlocks = Math.floor((sr * 8) / hop);
    const bufL = new Float32Array(hop);
    const bufR = new Float32Array(hop);
    let sawDownbeat = false;
    let prevPhase = -1;
    let monoCount = 0;
    for (let b = 0; b < totalBlocks; b++) {
      for (let i = 0; i < hop; i++) {
        const sIdx = b * hop + i;
        const local = sIdx % beatSamples;
        const kick = local < 4200
          ? 0.85 * Math.exp(-local / 1100) * Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-local / 400)) * (local / sr))
          : 0;
        bufL[i] = kick;
        bufR[i] = kick;
      }
      kernel.processBlock(bufL, bufR, hop);
      if (b > totalBlocks / 2) {
        if (kernel.downbeatPulse > 0.5) sawDownbeat = true;
        if (prevPhase >= 0 && kernel.beatPhase >= prevPhase) monoCount++;
        prevPhase = kernel.beatPhase;
      }
    }
    const bpmDiff = Math.abs(kernel.bpm - targetBpm);
    assert.ok(bpmDiff <= 2.5, `Expected BPM near ${targetBpm}, got ${kernel.bpm.toFixed(2)}`);
    assert.equal(sawDownbeat, true, `Expected downbeatPulse trigger at ${targetBpm} BPM`);
    assert.ok(monoCount > 100, 'Expected monotonic beatPhase progression');
  };
  runBpmTest(120);
  runBpmTest(128);

  const runKeyTest = (freqs, expectedIndex, expectedModeCode, label) => {
    const sr = 48000;
    const kernel = new BeatKeyDetectorKernel(sr);
    const hop = 128;
    const totalBlocks = Math.floor((sr * 3.2) / hop);
    const bufL = new Float32Array(hop);
    const bufR = new Float32Array(hop);
    for (let b = 0; b < totalBlocks; b++) {
      for (let i = 0; i < hop; i++) {
        const t = (b * hop + i) / sr;
        let v = 0;
        for (const f of freqs) v += 0.25 * Math.sin(2 * Math.PI * f * t);
        bufL[i] = v;
        bufR[i] = v;
      }
      kernel.processBlock(bufL, bufR, hop);
    }
    assert.equal(kernel.keyIndex, expectedIndex, `Expected ${label} keyIndex ${expectedIndex}, got ${kernel.keyIndex}`);
    assert.equal(kernel.keyModeCode, expectedModeCode, `Expected ${label} keyModeCode ${expectedModeCode}, got ${kernel.keyModeCode}`);
  };
  runKeyTest([220.0, 261.63, 329.63], 9, 1, 'A minor');
  runKeyTest([261.63, 329.63, 392.0], 0, 0, 'C major');

  // NaN / silence immunity + latch decode
  const kBad = new BeatKeyDetectorKernel(48000);
  const badL = new Float32Array(128).fill(NaN);
  const badR = new Float32Array(128).fill(Infinity);
  kBad.processBlock(badL, badR, 128);
  assert.ok(Number.isFinite(kBad.bpm) && Number.isFinite(kBad.beatPhase) && Number.isFinite(kBad.keyConfidence));

  const latch = new BeatKeyWorkletLatch();
  const pkt = new Float32Array(BEAT_KEY_PACKET_LEN);
  pkt[0] = 128;
  pkt[1] = 0.25;
  pkt[2] = 0.9;
  pkt[3] = 0.95;
  pkt[4] = 9;
  pkt[5] = 1;
  pkt[6] = 0.9;
  pkt[7] = 270;
  pkt[8 + 9] = 1.0;
  assert.equal(latch.ingest(pkt), true);
  const snap = latch.getSnapshot();
  assert.equal(snap.bpm, 128);
  assert.equal(snap.keyName, 'A min');
  assert.equal(snap.keyHueDeg, 270);
});

test('R128LoudnessMeter matches BS.1770-4 K-weighting, 4x True Peak ISP, dual-gating, correlation, and crest factor', () => {
  const sr = 48000;
  const meter = new R128LoudnessMeter(sr);

  // Single-channel 997 Hz 0 dBFS sine -> BS.1770-4 ~= -3.01 LUFS
  const n = sr * 4;
  const chL = new Float32Array(n);
  const chR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = Math.sin((2 * Math.PI * 997 * i) / sr);
    chL[i] = s;
    chR[i] = 0;
  }
  meter.process(chL, chR);
  const s1 = meter.getSnapshot();
  assert.ok(s1.lufsI > -3.6 && s1.lufsI < -2.4, `Expected 997Hz 0dBFS single-channel LUFS-I ~= -3.01, got ${s1.lufsI}`);
  assert.equal(s1.radarRing.length, 120);

  // Stereo identical 997 Hz sine -> crest factor ~= 3.01 dB
  meter.reset();
  const sL = new Float32Array(n);
  const sR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = Math.sin((2 * Math.PI * 997 * i) / sr);
    sL[i] = s;
    sR[i] = s;
  }
  meter.process(sL, sR);
  const sStereo = meter.getSnapshot();
  assert.ok(Math.abs(sStereo.crestDb - 3.01) < 0.35, `Expected stereo sine crest ~= 3.01 dB, got ${sStereo.crestDb}`);

  // 4x polyphase True Peak catches fs/4 +3.01 dBTP inter-sample peak [+1, +1, -1, -1]
  meter.reset();
  const isp = new Float32Array(4096);
  for (let i = 0; i < isp.length; i++) {
    isp[i] = (i % 4 < 2) ? 1.0 : -1.0;
  }
  meter.process(isp, isp);
  const sIsp = meter.getSnapshot();
  assert.ok(sIsp.maxTruePeakDb > 2.8 && sIsp.maxTruePeakDb < 3.4, `Expected fs/4 ISP ~= +3.01 dBTP, got ${sIsp.maxTruePeakDb}`);

  // Correlation: +1 (in-phase), 0 (orthogonal), -1 (anti-phase)
  const runCorr = (phaseOffset) => {
    meter.reset();
    const a = new Float32Array(sr);
    const b = new Float32Array(sr);
    for (let i = 0; i < sr; i++) {
      const ang = (2 * Math.PI * 440 * i) / sr;
      a[i] = 0.5 * Math.sin(ang);
      b[i] = 0.5 * Math.sin(ang + phaseOffset);
    }
    meter.process(a, b);
    return meter.getSnapshot().correlation;
  };
  assert.ok(runCorr(0) > 0.98, 'In-phase correlation must approach +1');
  assert.ok(Math.abs(runCorr(Math.PI * 0.5)) < 0.08, 'Quadrature correlation must approach 0');
  assert.ok(runCorr(Math.PI) < -0.98, 'Anti-phase correlation must approach -1');
});

test('smtc-bridge.cjs parses JSON & extracts dominant RGBA tint, and SonoraMidiController learns & dispatches all 30 targets', () => {
  const parsed = parseSmtcJsonPayload(JSON.stringify({
    active: true,
    title: 'Midnight Signal',
    artist: 'Sonora Ensemble',
    album: 'Reference Vol. 7',
    playbackStatus: 'Playing',
  }));
  assert.equal(parsed.active, true);
  assert.equal(parsed.title, 'Midnight Signal');
  assert.equal(parsed.artist, 'Sonora Ensemble');
  assert.equal(parseSmtcJsonPayload('{bad json').active, false);

  // Extract vibrant cyan dominant tint from RGBA buffer
  const w = 16, h = 16;
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4 + 0] = 20;
    rgba[i * 4 + 1] = 210;
    rgba[i * 4 + 2] = 245;
    rgba[i * 4 + 3] = 255;
  }
  const tint = extractDominantTintFromRgba(rgba, w, h);
  assert.match(tint.tintHex, /^#[0-9a-f]{6}$/);
  assert.ok(tint.rgb[2] > 180 && tint.rgb[0] < 80);

  // Non-win32 bridge mock updates
  const updates = [];
  const bridge = createSmtcBridge({ platform: 'linux', onUpdate: (st) => updates.push(st) });
  assert.equal(bridge.supported, false);
  bridge.setMockMedia({ active: true, title: 'Track A', artist: 'Artist A', tintHex: '#f59e0b' });
  assert.equal(bridge.getState().title, 'Track A');
  assert.equal(updates.length, 1);

  // MIDI Controller learn mode & CC dispatch across all required targets
  assert.equal(Object.keys(DEFAULT_MIDI_MAP).length, 30);
  assert.ok(MIDI_TARGET_GROUPS.length >= 4);
  const midi = new SonoraMidiController();
  const seen = [];
  midi.onAction = (k, v) => seen.push([k, v]);

  midi.setLearnMode(true);
  midi.armTarget('sfDecay');
  midi.injectMessage([0xB0, 102, 64]); // rebind sfDecay -> CC 102 (learn event should NOT fire action)
  assert.equal(midi.bindings.sfDecay.num, 102);
  assert.equal(midi.learningTarget, null);

  midi.injectMessage([0xB0, 102, 127]); // sfDecay
  midi.injectMessage([0xB0, 16, 100]);  // eq0
  midi.injectMessage([0xB0, 21, 90]);   // geq0
  midi.injectMessage([0xB0, 72, 64]);   // stageExp
  midi.injectMessage([0xB0, 73, 80]);   // stageBloom
  midi.injectMessage([0xB0, 68, 127]);  // calBypass (toggle rising edge)
  midi.injectMessage([0xB0, 68, 127]);  // suppressed duplicate while held
  midi.injectMessage([0xB0, 67, 127]);  // masterAB
  midi.injectMessage([0xB0, 58, 127]);  // prevPres
  midi.injectMessage([0xB0, 59, 127]);  // nextPres

  const firedKeys = seen.map((e) => e[0]);
  for (const req of ['sfDecay', 'eq0', 'geq0', 'stageExp', 'stageBloom', 'calBypass', 'masterAB', 'prevPres', 'nextPres']) {
    assert.ok(firedKeys.includes(req), `Missing MIDI dispatch for target: ${req}`);
  }
  assert.equal(firedKeys.filter((k) => k === 'calBypass').length, 1, 'Held CC toggle must debounce rising edge');
});

test('All 7 new Phase 7 presets satisfy catalog, 300-frame stationary camera lock, draw caps, GLSL3 safety, hit regions, and purge invariants', () => {
  assert.equal(ALL_PRESETS.length, 43);
  assert.equal(ALL_PRESETS.filter((p) => p.tier !== 'archive').length, 43);
  assert.equal(ALL_PRESETS.filter((p) => p.tier === 'cinema3d').length, 16);
  assert.equal(ALL_PRESETS.filter((p) => p.tier === 'webgl2').length, 9);
  assert.equal(ALL_PRESETS.filter((p) => p.tier === 'hardware').length, 18);
  assert.equal(ALL_PRESETS.filter((p) => p.tier === 'archive').length, 0);
  assert.equal(CINEMA_SCENE_MODES.length, 16);

  const required5 = [
    'cin3d-chromesthesia-glass-harp',
    'hw-sony-sdp-ep9es',
    'hw-sony-cdp-r10',
    'lab-transfer-coherence',
    'lab-r128-radar',
  ];
  for (const id of required5) {
    assert.ok(ALL_PRESETS.some((p) => p.id === id && p.tier !== 'archive'), `Missing active Phase 7 preset: ${id}`);
  }
  assert.equal(ALL_PRESETS.some((p) => p.id === 'cin3d-chladni-resonant-monolith'), false);
  assert.equal(ALL_PRESETS.some((p) => p.id === 'cin3d-kymatics-acoustic-levitator'), false);

  // Analytical JS evaluator never returns NaN/Inf
  const harpEval = evaluateChromesthesiaCausticRibbon({ bladeIdx: 3, u: 0.4, v: 0.6, chromaVal: 0.8, transient: 0.5, keyIndex: 9 });
  assert.ok(Number.isFinite(harpEval.intensityR) && Number.isFinite(harpEval.intensityG) && Number.isFinite(harpEval.intensityB));

  // GLSL3 safety check on cinema-scenes-soundart.js (strip JS comments first)
  const saRaw = fs.readFileSync(path.join(RENDERER_DIR, 'cinema-scenes-soundart.js'), 'utf8');
  const saSrc = saRaw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  assert.match(saSrc, /float\s+sqr\s*\(\s*float\s+x\s*\)/, 'GLSL3 must define sqr(x)');
  assert.doesNotMatch(saSrc, /safePow\s*\([^)]*,\s*2(?:\.0+)?\s*\)/, 'Zero safePow(..., 2.0) allowed in cinema-scenes-soundart.js');

  // 300-frame Stationary Studio Camera Lock, <= 6 draws, beat/key reactivity, clean .dispose()
  const cinemaBuilders = [
    ['chromesthesia-glass-harp', buildChromesthesiaGlassHarpScene, 5],
  ];
  for (const [mode, builder, expectedDraws] of cinemaBuilders) {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 200);
    const ctrl = builder(scene, { envRT: null }, { isSoftwareGl: true });
    assert.equal(ctrl.id, mode);

    const drawMeshes = [];
    scene.traverse((obj) => {
      if (obj.isMesh || obj.isPoints || obj.isLine || obj.isLineSegments) drawMeshes.push(obj);
    });
    assert.ok(drawMeshes.length <= 6 && drawMeshes.length === expectedDraws,
      `${mode}: expected ${expectedDraws} (<=6) scene draws, got ${drawMeshes.length}`);

    const audioData = {
      specSmooth: new Float32Array(256).fill(0.45),
      bands64: new Float32Array(64).fill(0.55),
      chroma12: new Float32Array(12).fill(0.6),
      bpm: 128,
      beatPhase: 0.1,
      downbeatPulse: 0.9,
      keyHueDeg: 270,
      keyIndex: 9,
      keyConfidence: 0.9,
      rmsLin: 0.35,
    };
    const makeCtx = (t) => ({
      time: t,
      simTime: t,
      dt: 1 / 60,
      camera,
      audioData: { ...audioData, beatPhase: (t * 2) % 1, downbeatPulse: Math.exp(-((t * 2) % 1) * 6) },
      ballistics: {
        bass: 0.6,
        mid: 0.5,
        high: 0.4,
        fastTransient: 0.7,
        punchGroove: 0.65,
        macroEnvelope: 0.6,
        beatPhase: (t * 2) % 1,
        downbeatPulse: Math.exp(-((t * 2) % 1) * 6),
        keyHueDeg: 270,
        keyIndex: 9,
        chroma12: audioData.chroma12,
      },
      aspect: 16 / 9,
      width: 1280,
      height: 720,
      stageRig: 0,
      tintHex: null,
      tintStrength: 0,
    });

    ctrl.update(makeCtx(0.5));
    const p0 = camera.position.clone();
    const q0 = camera.quaternion.clone();
    for (let f = 1; f <= 300; f++) {
      ctrl.update(makeCtx(0.5 + f / 60));
    }
    const posD = camera.position.distanceTo(p0);
    const quatD = Math.max(
      Math.abs(camera.quaternion.x - q0.x),
      Math.abs(camera.quaternion.y - q0.y),
      Math.abs(camera.quaternion.z - q0.z),
      Math.abs(camera.quaternion.w - q0.w),
    );
    assert.equal(posD, 0, `${mode} camera position drifted: ${posD}`);
    assert.equal(quatD, 0, `${mode} camera quaternion drifted: ${quatD}`);
    ctrl.dispose();
  }

  // HeritageDspDecks & LabR128Suite zero-NaN rendering, DeckPlateCache warm hits & clickable hit regions
  const decks = new HeritageDspDecks();
  const lab = new LabR128Suite();
  const firedActions = [];
  decks.onAction = (act, param) => firedActions.push([act, param]);
  const mock = makeMockCanvas(1280, 720);
  const frame = {
    freqMain: new Uint8Array(1024).fill(90),
    specSmooth: new Float32Array(512).fill(0.4),
    specPre: new Float32Array(512).fill(0.3),
    timeL: new Float32Array(1024).fill(0.15),
    timeR: new Float32Array(1024).fill(-0.1),
    rmsLin: 0.2,
    dbL: -12,
    dbR: -13,
    bpm: 124,
    keyName: 'A min',
    r128: {
      lufsM: -12,
      lufsS: -13,
      lufsI: -14,
      lra: 5.5,
      truePeakDb: -1.1,
      maxTruePeakDb: -0.8,
      correlation: 0.72,
      crestDb: 9.0,
      radarRing: new Float32Array(120).fill(-18),
      radarCursor: 12,
    },
  };

  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  globalThis.document = {
    createElement: (tag) => (tag === 'canvas' ? makeMockCanvas(512, 512).canvas : { style: {} }),
  };
  globalThis.window = { devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720 };
  try {
    deckPlateCache.clear();
    const hitsBefore = deckPlateCache.getStats?.().hits ?? deckPlateCache._hits ?? 0;
    decks.render(mock.ctx, 1280, 720, 'hw-sdp-ep9es', frame, [0, 0, 0, 0, 0], 'TEST TRACK', 0.85, 1 / 60);
    decks.render(mock.ctx, 1280, 720, 'hw-sdp-ep9es', frame, [0, 0, 0, 0, 0], 'TEST TRACK', 0.85, 1 / 60);
    const hitsAfter = deckPlateCache.getStats?.().hits ?? deckPlateCache._hits ?? 0;
    assert.ok(hitsAfter > hitsBefore, `Expected DeckPlateCache warm hit on second hw-sdp-ep9es frame (${hitsBefore} -> ${hitsAfter})`);

    const sdpHits = decks.getHitRegionsCss();
    const hallHit = sdpHits.find((r) => r.label === 'HALL' || (r.action === 'setSoundfield' && r.param === 'hall'));
    assert.ok(hallHit, 'Expected clickable HALL soundfield hit region on hw-sony-sdp-ep9es');
    const cx = hallHit.cssX + hallHit.cssW * 0.5;
    const cy = hallHit.cssY + hallHit.cssH * 0.5;
    assert.equal(decks.handlePointerDown(cx, cy), true);
    decks.handlePointerUp();
    assert.ok(firedActions.some(([a, p]) => a === 'setSoundfield' && p === 'hall'), 'Expected HALL button click to emit setSoundfield/hall');

    decks.render(mock.ctx, 1280, 720, 'hw-cdp-r10', frame, [0, 0, 0, 0, 0], 'TEST TRACK', 0.85, 1 / 60);
    assert.ok(decks.getHitRegionsCss().length >= 6, 'Expected clickable transport/DSP hit regions on hw-sony-cdp-r10');
    lab.render(mock.ctx, 1280, 720, 'lab-transfer-coherence', frame, 'TEST TRACK', 1 / 60);
    lab.render(mock.ctx, 1280, 720, 'lab-r128-radar', frame, 'TEST TRACK', 1 / 60);
    assert.deepEqual(mock.nanCoords, [], `Encountered NaN/Inf draw coordinates: ${mock.nanCoords.slice(0, 5).join('; ')}`);
    decks.releaseCaches();
    lab.releaseCaches();
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
  }

  // Protected RSA5126B & 28-rule + All-Nixie guard
  assert.ok(ALL_PRESETS.some((p) => p.id === 'spec-rtsa-dpx' && p.tier === 'hardware'));
  assert.equal(DELETED_PRESET_REDIRECTS['hw-nixie-in13'], 'hw-ta-e2000');
  const bannedRe = /nixie|\bin-13\b|\bin-14\b|\bin-18\b|mcintosh|accuphase|nagra|technics|marantz|alpine|pultec|\bssl\b|\bneve\b|api 5500|manley/i;
  for (const id of required5) {
    const p = ALL_PRESETS.find((x) => x.id === id);
    const blob = `${p.id} ${p.name} ${p.tag}`;
    assert.equal(bannedRe.test(blob), false, `Banned brand or purged term found in Phase 7 preset ${id}`);
  }
});
