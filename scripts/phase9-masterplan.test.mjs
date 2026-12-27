// Phase 9 Masterplan Integration & Regression Verification Suite
// Covers:
//   Gate 1 — Debloat & Evergreen Docs (no ban regexes, no fixed 43 count locks, deleted bloat docs, <= 80-line contract)
//   Gate 2 — Preset Macros, Bounds Clamping, MIDI Macro 1–4, Studio Scenes Round-Trip & Pure 3D Evaluators
//   Gate 3 — Reference Track Player (FLAC/ID3v2/WAV/peaks/transport) & Switchable Wet-Audio Capture Recorder
//   Gate 4 — 5 New Masterplan Presets (Catalog parity, Stationary Camera Lock 300 frames, 2D Hit-Boxes & NaN-free fuzz)

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import { PRESETS, WORLD_3D_PRESETS, CINEMA_3D_PRESETS } from '../app/renderer/presets.js';
import { buildTierAuditReport, DELETED_PRESET_REDIRECTS } from '../app/renderer/catalog-tiers.js';
import { GALLERY_REALMS, findOrphanCategories, computeSuiteCounts } from '../app/renderer/gallery-taxonomy.js';
import { buildDirectoryIndex } from '../app/renderer/directory-modes-data.js';
import { CINEMA_SCENE_MODES, buildCinemaScene } from '../app/renderer/cinema-scenes.js';
import {
  buildSkunkworksMachPlumeScene,
  buildLozanoVoiceArrayScene,
  evaluateSkunkworksMachPlume,
  evaluateLozanoSearchlightBeam,
} from '../app/renderer/cinema-scenes-soundart.js';
import {
  PRESET_MACRO_REGISTRY,
  getPresetMacros,
  hasPresetMacros,
  getMacroValues,
  setMacroValue,
  setMacroValueBySlot,
  resetPresetMacros,
  exportMacroSnapshot,
  exportAllMacrosSnapshot,
  importMacroSnapshot,
  importAllMacrosSnapshot,
} from '../app/renderer/preset-macros.js';
import { DEFAULT_MIDI_MAP, MIDI_TARGETS, MIDI_TARGET_GROUPS } from '../app/renderer/midi-controller.js';
import { createStudioScenesBank, normalizeStudioScene } from '../app/renderer/studio-scenes-bank.js';
import {
  SUPPORTED_AUDIO_EXTENSIONS,
  isSupportedAudioFile,
  parseAudioFileMetadata,
  decodeWavBuffer,
  computeWaveformPeaks,
  ReferenceTrackPlayer,
} from '../app/renderer/reference-track-player.js';
import { InlineDspEngine } from '../app/renderer/inline-dsp-engine.js';
import { selectSupportedCaptureMimeType, assembleWetCaptureTracks } from '../app/renderer/wet-capture-recorder.js';
import { HeritageDspDecks } from '../app/renderer/heritage-dsp-decks.js';
import { CarAudioDeckRenderer } from '../app/renderer/car-audio-decks.js';
import { LabSpectrometerSuite } from '../app/renderer/lab-spectrometer-suite.js';
import { buildShowcaseAudioFrame } from '../app/renderer/thumb-policy.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALL_PRESETS = [...PRESETS, ...WORLD_3D_PRESETS];

function createMockCanvas2D(w = 1280, h = 720) {
  const bad = [];
  const checkNums = (vals, op) => {
    for (const v of vals) {
      if (typeof v === 'number' && !Number.isFinite(v)) bad.push(`${op}:${v}`);
    }
  };
  const makeGrad = () => ({ addColorStop() {} });
  const ctx = {
    canvas: { width: w, height: h },
    save() {}, restore() {},
    beginPath() {}, closePath() {},
    clip() {}, fill() {}, stroke() {},
    moveTo(x, y) { checkNums([x, y], 'moveTo'); },
    lineTo(x, y) { checkNums([x, y], 'lineTo'); },
    arc(x, y, r) { checkNums([x, y, r], 'arc'); },
    arcTo(x1, y1, x2, y2, r) { checkNums([x1, y1, x2, y2, r], 'arcTo'); },
    ellipse(x, y, rx, ry) { checkNums([x, y, rx, ry], 'ellipse'); },
    rect(x, y, rw, rh) { checkNums([x, y, rw, rh], 'rect'); },
    roundRect(x, y, rw, rh) { checkNums([x, y, rw, rh], 'roundRect'); },
    quadraticCurveTo(a, b, c, d) { checkNums([a, b, c, d], 'quad'); },
    bezierCurveTo(a, b, c, d, e, f) { checkNums([a, b, c, d, e, f], 'bezier'); },
    fillRect(x, y, rw, rh) { checkNums([x, y, rw, rh], 'fillRect'); },
    strokeRect(x, y, rw, rh) { checkNums([x, y, rw, rh], 'strokeRect'); },
    clearRect() {},
    fillText(t, x, y) { checkNums([x, y], 'fillText'); },
    strokeText(t, x, y) { checkNums([x, y], 'strokeText'); },
    measureText(t) { return { width: String(t || '').length * 7 }; },
    drawImage() {},
    createImageData(iw, ih) { return { width: iw, height: ih, data: new Uint8ClampedArray(iw * ih * 4) }; },
    putImageData() {},
    getImageData(_x, _y, iw, ih) { return { width: iw, height: ih, data: new Uint8ClampedArray(iw * ih * 4) }; },
    createLinearGradient: makeGrad,
    createRadialGradient: makeGrad,
    createConicGradient: makeGrad,
    createPattern() { return {}; },
    setTransform() {}, resetTransform() {}, transform() {},
    translate(x, y) { checkNums([x, y], 'translate'); },
    scale(x, y) { checkNums([x, y], 'scale'); },
    rotate(a) { checkNums([a], 'rotate'); },
    setLineDash() {},
    globalAlpha: 1, globalCompositeOperation: 'source-over',
    fillStyle: '#000', strokeStyle: '#000', lineWidth: 1,
    lineCap: 'butt', lineJoin: 'miter', font: '12px sans-serif',
    textAlign: 'left', textBaseline: 'alphabetic',
    shadowBlur: 0, shadowColor: 'transparent', shadowOffsetX: 0, shadowOffsetY: 0,
    filter: 'none', imageSmoothingEnabled: true, imageSmoothingQuality: 'high',
    getBadCoords() { return bad; },
  };
  return {
    width: w,
    height: h,
    getContext() { return ctx; },
    ctx,
  };
}

function makeFakeLibrary() {
  const lut = new THREE.DataTexture(new Uint8Array(64 * 64 * 4).fill(128), 64, 64);
  lut.needsUpdate = true;
  return {
    noiseLut: lut,
    cloudSpriteA: lut,
    cloudSpriteB: lut,
    envRT: { texture: lut },
    dispose() { lut.dispose(); },
  };
}

function makeMockAudioData(seed = 0.5) {
  const bands64 = new Float32Array(64);
  const transients64 = new Float32Array(64);
  const chroma12 = new Float32Array(12);
  for (let i = 0; i < 64; i++) {
    bands64[i] = Math.max(0, Math.min(1, seed * (0.4 + 0.5 * Math.sin(i * 0.23 + seed))));
    transients64[i] = i % 7 === 0 ? seed * 0.8 : 0;
  }
  for (let i = 0; i < 12; i++) chroma12[i] = (i === 9 || i === 0 || i === 4) ? 0.8 : 0.15;
  return {
    bands64,
    transients64,
    chroma12,
    freq: new Uint8Array(512).fill(Math.round(seed * 180)),
    freqMain: new Uint8Array(1024).fill(Math.round(seed * 180)),
    specSmooth: new Float32Array(1024).fill(seed * 0.55),
    bass: seed * 0.7,
    mid: seed * 0.6,
    high: seed * 0.5,
    rmsLin: seed * 0.4,
    peakDb: -6,
    bpm: 124,
  };
}

function buildFlacBuffer({ artist, title, album, sampleRate = 48000, channels = 2, bitDepth = 24 }) {
  const enc = new TextEncoder();
  const si = new Uint8Array(34);
  // STREAMINFO packed bits: sampleRate (20 bits @ byte 10), channels-1 (3 bits), bps-1 (5 bits)
  si[10] = (sampleRate >>> 12) & 0xff;
  si[11] = (sampleRate >>> 4) & 0xff;
  si[12] = ((sampleRate & 0x0f) << 4) | (((channels - 1) & 0x07) << 1) | (((bitDepth - 1) >>> 4) & 0x01);
  si[13] = (((bitDepth - 1) & 0x0f) << 4);

  const vendor = enc.encode('SonoraTest');
  const comments = [
    enc.encode(`ARTIST=${artist}`),
    enc.encode(`TITLE=${title}`),
    enc.encode(`ALBUM=${album}`),
  ];
  let vcLen = 4 + vendor.length + 4;
  for (const c of comments) vcLen += 4 + c.length;
  const vc = new Uint8Array(vcLen);
  const dv = new DataView(vc.buffer);
  let off = 0;
  dv.setUint32(off, vendor.length, true); off += 4;
  vc.set(vendor, off); off += vendor.length;
  dv.setUint32(off, comments.length, true); off += 4;
  for (const c of comments) {
    dv.setUint32(off, c.length, true); off += 4;
    vc.set(c, off); off += c.length;
  }

  const out = new Uint8Array(4 + 4 + si.length + 4 + vc.length);
  out.set(enc.encode('fLaC'), 0);
  // Block 0: STREAMINFO (not last)
  out[4] = 0;
  out[5] = (si.length >>> 16) & 0xff;
  out[6] = (si.length >>> 8) & 0xff;
  out[7] = si.length & 0xff;
  out.set(si, 8);
  // Block 1: VORBIS_COMMENT (last = 0x80 | 4)
  const b1 = 8 + si.length;
  out[b1] = 0x84;
  out[b1 + 1] = (vc.length >>> 16) & 0xff;
  out[b1 + 2] = (vc.length >>> 8) & 0xff;
  out[b1 + 3] = vc.length & 0xff;
  out.set(vc, b1 + 4);
  return out.buffer;
}

function buildId3v2Buffer({ title, artist, album }) {
  const enc = new TextEncoder();
  const makeFrame = (id, text) => {
    const payload = enc.encode(text);
    const frame = new Uint8Array(10 + 1 + payload.length);
    frame.set(enc.encode(id), 0);
    const dv = new DataView(frame.buffer);
    dv.setUint32(4, 1 + payload.length, false); // ID3v2.3 big-endian size
    frame[10] = 3; // UTF-8
    frame.set(payload, 11);
    return frame;
  };
  const frames = [makeFrame('TIT2', title), makeFrame('TPE1', artist), makeFrame('TALB', album)];
  const bodyLen = frames.reduce((s, f) => s + f.length, 0);
  const out = new Uint8Array(10 + bodyLen);
  out.set(enc.encode('ID3'), 0);
  out[3] = 3; // v2.3
  out[4] = 0;
  out[5] = 0;
  // Synchsafe 28-bit size
  out[6] = (bodyLen >>> 21) & 0x7f;
  out[7] = (bodyLen >>> 14) & 0x7f;
  out[8] = (bodyLen >>> 7) & 0x7f;
  out[9] = bodyLen & 0x7f;
  let off = 10;
  for (const f of frames) {
    out.set(f, off);
    off += f.length;
  }
  return out.buffer;
}

function buildStereoWav16Buffer({ sampleRate = 48000, frames = 2400, freqHz = 440 }) {
  const numChannels = 2;
  const bytesPerSample = 2;
  const dataSize = frames * numChannels * bytesPerSample;
  const buf = new ArrayBuffer(44 + dataSize);
  const dv = new DataView(buf);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, 'RIFF');
  dv.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); // PCM
  dv.setUint16(22, numChannels, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  dv.setUint16(32, numChannels * bytesPerSample, true);
  dv.setUint16(34, 16, true);
  writeStr(36, 'data');
  dv.setUint32(40, dataSize, true);
  for (let i = 0; i < frames; i++) {
    const sL = Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 0.7;
    const sR = Math.cos((2 * Math.PI * freqHz * i) / sampleRate) * 0.5;
    dv.setInt16(44 + i * 4, Math.round(sL * 32767), true);
    dv.setInt16(44 + i * 4 + 2, Math.round(sR * 32767), true);
  }
  return buf;
}

// ============================================================================
// Gate 1 — Debloat & Evergreen Docs
// ============================================================================
test('Gate 1: Debloat hygiene, deleted audit docs, and concise evergreen contract', () => {
  const scriptsDir = path.join(ROOT, 'scripts');
  const scriptFiles = fs.readdirSync(scriptsDir).filter((f) => f.endsWith('.mjs') && f !== 'phase9-masterplan.test.mjs');
  const forbiddenTokens = ['BANNED_PRESET_PATTERNS', 'bannedIds', 'nixieRe'];
  for (const file of scriptFiles) {
    const src = fs.readFileSync(path.join(scriptsDir, file), 'utf8');
    for (const tok of forbiddenTokens) {
      assert.equal(src.includes(tok), false, `${file} must not contain stale ban token "${tok}"`);
    }
    assert.equal(/===\s*43\b/.test(src), false, `${file} must not lock catalog count === 43`);
    assert.equal(/,\s*43\)/.test(src), false, `${file} must not lock catalog count , 43)`);
  }

  assert.equal(fs.existsSync(path.join(ROOT, 'docs', 'FORENSIC_FEATURE_AND_DEAD_CODE_AUDIT.md')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'docs', 'RUTHLESS_CATALOG_CULL_AND_BENCHMARK.md')), false);

  const contractPath = path.join(ROOT, 'docs', 'SONORA_EXECUTION_CONTRACT.md');
  assert.equal(fs.existsSync(contractPath), true);
  const lines = fs.readFileSync(contractPath, 'utf8').trimEnd().split(/\r?\n/).length;
  assert.ok(lines > 10 && lines <= 80, `SONORA_EXECUTION_CONTRACT.md line count ${lines} must be <= 80`);
});

// ============================================================================
// Gate 2 — Preset Macros, Bounds Clamping, MIDI, Studio Scenes & Pure Evaluators
// ============================================================================
test('Gate 2: Preset macros registry, clamping, MIDI Macro 1-4, Studio Scenes round-trip, and evaluators', () => {
  const expectedMacroPresets = [
    'cin3d-wyland-abyssal-caustics',
    'cin3d-hokusai-woodblock-crest',
    'cin3d-skunkworks-mach-plume',
    'cin3d-lozano-voice-array',
    'cin3d-vector-highway',
    'cin3d-kinetic-curl-accelerator',
  ];
  assert.equal(Object.keys(PRESET_MACRO_REGISTRY).length, 6);
  for (const pid of expectedMacroPresets) {
    assert.equal(hasPresetMacros(pid), true, `${pid} must have preset macros`);
    const defs = getPresetMacros(pid);
    assert.ok(defs.length >= 3, `${pid} must define >= 3 macros`);
    const liveA = getMacroValues(pid);
    const liveB = getMacroValues(pid);
    assert.equal(liveA, liveB, `${pid} getMacroValues must return zero-GC stable reference`);

    for (let i = 0; i < defs.length; i++) {
      const m = defs[i];
      assert.equal(setMacroValue(pid, m.id, m.min - 999), m.min);
      assert.equal(setMacroValue(pid, m.id, m.max + 999), m.max);
      const afterNaN = setMacroValue(pid, m.id, NaN);
      assert.ok(Number.isFinite(afterNaN) && afterNaN >= m.min && afterNaN <= m.max);
      const midVal = setMacroValueBySlot(pid, i, 0.5);
      assert.ok(Math.abs(midVal - (m.min + m.max) * 0.5) < 0.05);
    }
    assert.equal(setMacroValueBySlot(pid, 9, 0.5), null);
    resetPresetMacros(pid);
    assert.equal(getMacroValues(pid)[defs[0].id], defs[0].default);
  }

  // Hokusai nocturnal Bero-Ai default
  assert.equal(getMacroValues('cin3d-hokusai-woodblock-crest').printEdition, 0.15);

  // Snapshot export / import round-trip
  setMacroValue('cin3d-skunkworks-mach-plume', 'afterburnerThrust', 1.75);
  const singleSnap = exportMacroSnapshot('cin3d-skunkworks-mach-plume');
  assert.equal(singleSnap.afterburnerThrust, 1.75);
  const allSnap = exportAllMacrosSnapshot();
  resetPresetMacros();
  assert.equal(getMacroValues('cin3d-skunkworks-mach-plume').afterburnerThrust, 1.0);
  importMacroSnapshot('cin3d-skunkworks-mach-plume', singleSnap);
  assert.equal(getMacroValues('cin3d-skunkworks-mach-plume').afterburnerThrust, 1.75);
  resetPresetMacros();
  importAllMacrosSnapshot(allSnap);
  assert.equal(getMacroValues('cin3d-skunkworks-mach-plume').afterburnerThrust, 1.75);
  resetPresetMacros();

  // MIDI targets macro1..macro4
  for (const key of ['macro1', 'macro2', 'macro3', 'macro4']) {
    assert.ok(DEFAULT_MIDI_MAP[key], `DEFAULT_MIDI_MAP missing ${key}`);
    assert.ok(MIDI_TARGETS[key], `MIDI_TARGETS missing ${key}`);
  }
  assert.ok(MIDI_TARGET_GROUPS.some((g) => g.keys.includes('macro1') && g.keys.includes('macro4')));

  // Studio Scenes Bank round-trips presetMacros cleanly
  let mem = null;
  const bank = createStudioScenesBank({ loadJson: () => mem, saveJson: (p) => { mem = p; } });
  const snap = bank.captureSnapshot({
    presetId: 'cin3d-skunkworks-mach-plume',
    presetMacros: { 'cin3d-skunkworks-mach-plume': { afterburnerThrust: 1.65, nozzlePressureRatio: 1.4 } },
  });
  bank.saveScene(2, snap, 'Mach Test');
  const reloaded = bank.getScene(2);
  assert.equal(reloaded.presetMacros['cin3d-skunkworks-mach-plume'].afterburnerThrust, 1.65);
  assert.equal(normalizeStudioScene({ slot: 0, presetId: 'cin3d-vector-highway' }).presetMacros && typeof normalizeStudioScene({ slot: 0 }).presetMacros, 'object');

  // Pure analytical evaluators monotonicity & fuzz safety
  const machLow = evaluateSkunkworksMachPlume({ afterburnerThrust: 0.4, nozzlePressureRatio: 0.6, axialDist: 2.0 });
  const machHigh = evaluateSkunkworksMachPlume({ afterburnerThrust: 1.8, nozzlePressureRatio: 1.6, axialDist: 2.0 });
  assert.ok(machHigh.plumeLength > machLow.plumeLength, 'plumeLength must grow monotonically with afterburnerThrust');
  assert.ok(machHigh.shockSpacing > machLow.shockSpacing, 'shockSpacing must grow monotonically with nozzlePressureRatio');
  assert.ok(machHigh.diamondPeakEnergy > machLow.diamondPeakEnergy, 'diamondPeakEnergy must grow with thrust');

  const lozLow = evaluateLozanoSearchlightBeam({ beamIndex: 32, atriumHazeDensity: 0.4, beamApertureFocus: 0.6, formantElevationSpan: 0.5, bandValue: 0.6, formantEnergy: 0.7 });
  const lozHigh = evaluateLozanoSearchlightBeam({ beamIndex: 32, atriumHazeDensity: 1.8, beamApertureFocus: 1.6, formantElevationSpan: 1.6, bandValue: 0.6, formantEnergy: 0.7 });
  assert.ok(lozHigh.hazeScatter > lozLow.hazeScatter, 'hazeScatter must rise with atriumHazeDensity');
  assert.ok(lozHigh.halfAngleRad < lozLow.halfAngleRad, 'beam divergence must narrow with beamApertureFocus');
  assert.ok(lozHigh.elevationRad > lozLow.elevationRad, 'elevation tilt must grow with formantElevationSpan');
});

// ============================================================================
// Gate 3 — Reference Track Player & Wet Capture Recorder
// ============================================================================
test('Gate 3: Metadata parsers, WAV PCM decode, ReferenceTrackPlayer, InlineDsp wet tap & WetCaptureRecorder', async () => {
  assert.ok(SUPPORTED_AUDIO_EXTENSIONS.includes('.flac'));
  assert.equal(isSupportedAudioFile('track.FLAC'), true);
  assert.equal(isSupportedAudioFile('notes.txt'), false);

  const flacMeta = parseAudioFileMetadata(
    buildFlacBuffer({ artist: 'Miles Davis', title: 'So What', album: 'Kind of Blue', sampleRate: 96000, channels: 2, bitDepth: 24 }),
    '01 - placeholder.flac',
  );
  assert.equal(flacMeta.format, 'FLAC');
  assert.equal(flacMeta.displayTitle, 'Miles Davis — So What');
  assert.equal(flacMeta.sampleRate, 96000);
  assert.equal(flacMeta.bitDepth, 24);
  assert.equal(flacMeta.channels, 2);

  const id3Meta = parseAudioFileMetadata(
    buildId3v2Buffer({ artist: 'Daft Punk', title: 'Veridis Quo', album: 'Discovery' }),
    'track.mp3',
  );
  assert.equal(id3Meta.displayTitle, 'Daft Punk — Veridis Quo');
  assert.equal(id3Meta.album, 'Discovery');

  const wavBuf = buildStereoWav16Buffer({ sampleRate: 48000, frames: 2400, freqHz: 440 });
  const decoded = decodeWavBuffer(wavBuf);
  assert.equal(decoded.sampleRate, 48000);
  assert.equal(decoded.numberOfChannels, 2);
  assert.equal(decoded.length, 2400);

  const peaks = computeWaveformPeaks(decoded.channels, 120);
  assert.equal(peaks.length, 120);
  assert.ok(peaks[10] > 0.5 && peaks[10] <= 1.0);

  // ReferenceTrackPlayer mock AudioContext routing, seek & loop
  const createdSources = [];
  const connectedDests = [];
  const mockCtx = {
    currentTime: 10,
    sampleRate: 48000,
    decodeAudioData: async () => { throw new Error('use JS WAV fallback'); },
    createBuffer: (ch, len, sr) => ({
      numberOfChannels: ch,
      length: len,
      sampleRate: sr,
      duration: len / sr,
      _data: Array.from({ length: ch }, () => new Float32Array(len)),
      getChannelData(i) { return this._data[i]; },
    }),
    createBufferSource: () => {
      const node = {
        buffer: null,
        loop: false,
        playbackRate: { value: 1 },
        onended: null,
        connect(dest) { connectedDests.push(dest); },
        disconnect() {},
        start() {},
        stop() {},
      };
      createdSources.push(node);
      return node;
    },
  };
  const mockDest = { id: 'inputGain' };
  const player = new ReferenceTrackPlayer({ audioCtx: mockCtx, destinationNode: mockDest });
  const st = await player.loadArrayBuffer(wavBuf, { fileName: 'Sonora - Sine.wav', autoPlay: true });
  assert.equal(st.loaded, true);
  assert.equal(st.playing, true);
  assert.equal(st.displayTitle, 'Sonora — Sine');
  assert.equal(connectedDests[0], mockDest);
  player.setLoop(true);
  player.seekNormalized(0.5);
  const scratch = {};
  player.getState(scratch);
  assert.equal(scratch.loop, true);
  assert.ok(Math.abs(scratch.progress - 0.5) < 0.05);
  player.dispose();

  // InlineDspEngine switchable post-limiter wet tap
  let tapConn = 0;
  let tapDisc = 0;
  const fakeStream = { getAudioTracks: () => [{ kind: 'audio', id: 'wet-1' }] };
  const mockTapSource = {
    connect() { tapConn++; },
    disconnect() { tapDisc++; },
  };
  const mockDspCtx = {
    sampleRate: 48000,
    currentTime: 0,
    createGain: () => ({ gain: { value: 1, setTargetAtTime() {}, setValueAtTime() {} }, connect() {}, disconnect() {} }),
    createBiquadFilter: () => ({ type: 'peaking', frequency: { value: 1000, setTargetAtTime() {} }, gain: { value: 0, setTargetAtTime() {} }, Q: { value: 1, setTargetAtTime() {} }, connect() {}, disconnect() {} }),
    createDelay: () => ({ delayTime: { value: 0, setTargetAtTime() {} }, connect() {}, disconnect() {} }),
    createWaveShaper: () => ({ curve: null, oversample: 'none', connect() {}, disconnect() {} }),
    createConvolver: () => ({ buffer: null, normalize: false, connect() {}, disconnect() {} }),
    createChannelSplitter: () => ({ connect() {}, disconnect() {} }),
    createChannelMerger: () => ({ connect() {}, disconnect() {} }),
    createDynamicsCompressor: () => ({ threshold: { value: -1 }, knee: { value: 0 }, ratio: { value: 20 }, attack: { value: 0.001 }, release: { value: 0.05 }, connect() {}, disconnect() {} }),
    createBuffer: (ch, len, sr) => ({ numberOfChannels: ch, length: len, sampleRate: sr, getChannelData: () => new Float32Array(len) }),
    createMediaStreamDestination: () => ({ stream: fakeStream }),
  };
  const dsp = new InlineDspEngine({ audioCtx: mockDspCtx, sampleRate: 48000 });
  dsp.attachPostLimiterTapSource(mockTapSource);
  assert.equal(dsp.wetCaptureEnabled, false);
  dsp.setWetCaptureTapEnabled(true);
  assert.equal(dsp.wetCaptureEnabled, true);
  assert.equal(tapConn, 1);
  assert.equal(dsp.getWetCaptureStream(), fakeStream);
  dsp.setWetCaptureTapEnabled(false);
  assert.equal(dsp.wetCaptureEnabled, false);
  assert.ok(tapDisc >= 1);

  // WetCaptureRecorder pure helpers
  assert.equal(selectSupportedCaptureMimeType((m) => m.includes('vp8')), 'video/webm;codecs=vp8,opus');
  assert.equal(selectSupportedCaptureMimeType(() => false), 'video/webm');
  const vTrack = { kind: 'video', id: 'v1' };
  const aTrack = { kind: 'audio', id: 'a1' };
  const muxed = assembleWetCaptureTracks(
    { getVideoTracks: () => [vTrack] },
    { getAudioTracks: () => [aTrack] },
  );
  assert.deepEqual(muxed, [vTrack, aTrack]);
});

// ============================================================================
// Gate 4 — 5 New Masterplan Presets: Catalog, Camera Lock & 2D Rendering
// ============================================================================
test('Gate 4: 5 new presets registered, 300-frame stationary camera lock, and clean 2D hit-boxes', () => {
  const newIds = [
    'cin3d-skunkworks-mach-plume',
    'cin3d-lozano-voice-array',
    'hw-sony-str-d2020',
    'car-alpine-7909-jubilee',
    'spec-mastering-rta64',
  ];
  const byId = new Map(ALL_PRESETS.map((p) => [p.id, p]));
  for (const id of newIds) {
    assert.ok(byId.has(id), `Missing preset ${id} in ALL_PRESETS`);
    assert.notEqual(byId.get(id).tier, 'archive', `${id} must not be archived`);
  }
  assert.equal(DELETED_PRESET_REDIRECTS['car-alpine-7909'], 'car-alpine-7909-jubilee');

  // Dynamic audit + docs/UPGRADE_QUEUE.json parity
  const report = buildTierAuditReport(ALL_PRESETS);
  const queueDoc = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'UPGRADE_QUEUE.json'), 'utf8'));
  assert.equal(queueDoc.totalPresets, report.totalPresets);
  assert.equal(queueDoc.activeNonArchiveCount, ALL_PRESETS.length);
  assert.equal(queueDoc.tiers.cinema3d.count, CINEMA_3D_PRESETS.length);
  assert.equal(CINEMA_SCENE_MODES.length, CINEMA_3D_PRESETS.length);
  assert.ok(report.totalPresets >= 48);

  // Taxonomy & Directory index cover every preset
  const suiteIds = new Set(GALLERY_REALMS.flatMap((r) => r.suites.map((s) => s.id)));
  assert.deepEqual(findOrphanCategories(ALL_PRESETS.map((p) => p.category)), []);
  const counts = computeSuiteCounts(ALL_PRESETS, [], []);
  assert.equal(counts.All, ALL_PRESETS.length);
  for (const id of newIds) assert.ok(suiteIds.has(byId.get(id).category));
  const dirIdx = buildDirectoryIndex(ALL_PRESETS);
  for (const id of newIds) assert.ok(dirIdx.byId.has(id));

  // Thumbnail cache version bumped and new cinema modes referenced
  const thumbSrc = fs.readFileSync(path.join(ROOT, 'app/renderer/preset-thumbnails.js'), 'utf8');
  assert.ok(thumbSrc.includes('cin3d-skunkworks-mach-plume') && thumbSrc.includes('cin3d-lozano-voice-array'));
  assert.equal(/const ver = 'v28'/.test(thumbSrc), false, 'preset-thumbnails.js version should be bumped past v28');

  // 300-frame Stationary Studio Camera Lock on both new 3D scenes
  const lib = makeFakeLibrary();
  for (const mode of ['skunkworks-mach-plume', 'lozano-voice-array']) {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 400);
    const ctrl = buildCinemaScene(mode, scene, lib, { isSoftwareGl: true });
    let pos0 = null;
    let quat0 = null;
    for (let f = 0; f < 300; f++) {
      const audio = makeMockAudioData(0.3 + 0.5 * Math.sin(f * 0.09));
      ctrl.update({
        ballistics: {
          time: f / 60, simTime: f / 60, slowTime: f / 120,
          subBass: audio.bass, bass: audio.bass, mid: audio.mid, high: audio.high,
          punchGroove: 0.4, coreFlash: 0.3, incandescence: 0.5, shockwaveAmp: 0.4,
          shockwavePhase: (f % 60) / 60, spectralCentroid: 0.5,
        },
        camera: cam, adaptiveDist: 22.0, aspect: 16 / 9, pixelRatio: 1, dt: 1 / 60,
        stageRig: 0, audioData: audio,
      });
      if (!pos0) {
        pos0 = cam.position.clone();
        quat0 = cam.quaternion.clone();
      } else {
        assert.equal(cam.position.distanceTo(pos0), 0, `${mode} camera position drifted at frame ${f}`);
        assert.equal(
          Math.abs(cam.quaternion.x - quat0.x)
          + Math.abs(cam.quaternion.y - quat0.y)
          + Math.abs(cam.quaternion.z - quat0.z)
          + Math.abs(cam.quaternion.w - quat0.w),
          0,
          `${mode} camera quaternion drifted at frame ${f}`,
        );
      }
    }
    ctrl.dispose();
  }
  assert.equal(typeof buildSkunkworksMachPlumeScene, 'function');
  assert.equal(typeof buildLozanoVoiceArrayScene, 'function');
  lib.dispose();

  // 2D Instruments: STR-D2020, Alpine 7909 Chicklets 1..6, RTA-64 setAccentColor + zero NaN coords
  const cvs = createMockCanvas2D(1280, 720);
  const frame = buildShowcaseAudioFrame(10, 24);

  const heritage = new HeritageDspDecks();
  assert.equal(heritage.supportsMode('hw-str-d2020'), true);
  assert.equal(heritage.supportsMode('hw-sony-str-d2020'), true);
  assert.equal(heritage.supportsMode('sony-str-d2020'), true);
  const strActions = [];
  heritage.onAction = (act, param) => strActions.push([act, param]);
  heritage.render(cvs.ctx, 1280, 720, 'hw-str-d2020', frame, [0, 0, 0, 0, 0], 'TEST TRACK', 0.25, 1 / 60, [60, 230, 910, 3600, 12000], [1, 1, 1, 1, 1]);
  const strRegions = heritage.getHitRegionsCss();
  for (const label of ['HALL', 'DBFB', 'BYPASS']) {
    const r = strRegions.find((h) => String(h.label || h.id || '').toUpperCase().includes(label));
    assert.ok(r, `STR-D2020 missing hit region for ${label}`);
    heritage.handlePointerDown(r.cssX + r.cssW * 0.5, r.cssY + r.cssH * 0.5);
  }
  assert.ok(strActions.some(([a, p]) => a === 'setSoundfield' && p === 'hall'));
  assert.ok(strActions.some(([a]) => a === 'dbfb'));
  assert.ok(strActions.some(([a, p]) => a === 'setSoundfield' && p === 'off'));

  const prevDocument = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      if (tag === 'canvas') return createMockCanvas2D(512, 256);
      return {};
    },
  };
  try {
    const car = new CarAudioDeckRenderer();
    const carActions = [];
    car.onAction = (act, param) => carActions.push([act, param]);
    car.render(cvs.ctx, 1280, 720, 'car-alpine-7909-jubilee', frame, [0, 0, 0, 0, 0], [60, 230, 910, 3600, 12000], [1, 1, 1, 1, 1], 'ALPINE TEST', 0.5, 1 / 60, true);
    const carRegions = car.getHitRegionsCss();
    for (let slot = 0; slot < 6; slot++) {
      const r = carRegions.find((h) => h.action === 'recallStudioScene' && Number(h.param) === slot);
      assert.ok(r, `Alpine 7909 missing Chicklet hit region for scene slot ${slot}`);
      car.handlePointerDown(r.cssX + r.cssW * 0.5, r.cssY + r.cssH * 0.5);
    }
    assert.deepEqual(
      carActions.filter(([a]) => a === 'recallStudioScene').map(([, p]) => p),
      [0, 1, 2, 3, 4, 5],
    );

    const lab = new LabSpectrometerSuite();
    lab.setAccentColor('#f59e0b');
    lab.setTheme(false, 'dark');
    lab.render(cvs.ctx, 1280, 720, 'spec-mastering-rta64', frame, 'RTA TEST', 1 / 60);
    // Hostile NaN/Infinity audio fuzz
    const badAudio = {
      bands64: new Float32Array(64).fill(NaN),
      transients64: new Float32Array(64).fill(Infinity),
      freq: new Uint8Array(512).fill(255),
      freqMain: new Uint8Array(1024).fill(255),
      specSmooth: new Float32Array(1024).fill(NaN),
      bass: NaN, mid: -Infinity, high: 1e9, rmsLin: NaN,
    };
    heritage.render(cvs.ctx, 1280, 720, 'hw-str-d2020', badAudio, [NaN, 0, 0, 0, 0], '', NaN, 1 / 60, [60, 230, 910, 3600, 12000], [1, 1, 1, 1, 1]);
    car.render(cvs.ctx, 1280, 720, 'car-alpine-7909-jubilee', badAudio, [NaN, 0, 0, 0, 0], [60, 230, 910, 3600, 12000], [1, 1, 1, 1, 1], '', NaN, 1 / 60, false);
    lab.render(cvs.ctx, 1280, 720, 'spec-mastering-rta64', badAudio, '', 1 / 60);
  } finally {
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }

  assert.equal(cvs.ctx.getBadCoords().length, 0, `Unexpected NaN/Inf coords: ${cvs.ctx.getBadCoords().slice(0, 5).join(', ')}`);
});
