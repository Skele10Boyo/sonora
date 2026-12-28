import test from 'node:test';
import assert from 'node:assert/strict';
import {
  InlineDspEngine,
  INLINE_SOUNDFIELD_MODES,
  synthesizeSoundfieldImpulse,
  normalizeSoundfieldMode,
  validateOutputSinkForCapture,
  selectSafePhysicalOutputSink,
} from '../app/renderer/inline-dsp-engine.js';
import { MasteringDspKernel } from '../app/renderer/mastering-dsp-worklet.js';

const SAMPLE_RATE = 48000;

function rms(arr, start = 0, end = arr.length) {
  let sumSq = 0;
  const count = end - start;
  assert.ok(count > 0, 'RMS window must be non-empty');
  for (let i = start; i < end; i++) {
    const v = arr[i];
    assert.ok(Number.isFinite(v), `Non-finite sample detected at index ${i}: ${v}`);
    sumSq += v * v;
  }
  return Math.sqrt(sumSq / count);
}

function toDb(linear) {
  if (linear <= 0) return -Infinity;
  return 20 * Math.log10(linear);
}

function peakAbs(arr) {
  let peak = 0;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    assert.ok(Number.isFinite(v), `Non-finite sample detected at index ${i}: ${v}`);
    const av = Math.abs(v);
    if (av > peak) peak = av;
  }
  return peak;
}

function assertFiniteStereo(outL, outR) {
  assert.ok(outL && outR, 'Output stereo buffers must be present');
  assert.equal(outL.length, outR.length, 'Stereo channels must have equal length');
  for (let i = 0; i < outL.length; i++) {
    assert.ok(Number.isFinite(outL[i]), `Non-finite L sample at ${i}: ${outL[i]}`);
    assert.ok(Number.isFinite(outR[i]), `Non-finite R sample at ${i}: ${outR[i]}`);
  }
}

function unwrapStereo(result) {
  if (Array.isArray(result) && result.length >= 2) {
    return { outL: result[0], outR: result[1] };
  }
  if (result && typeof result === 'object') {
    const outL = result.outL ?? result.left ?? result.L ?? result.chL ?? result.channels?.[0];
    const outR = result.outR ?? result.right ?? result.R ?? result.chR ?? result.channels?.[1];
    if (outL && outR) return { outL, outR };
  }
  throw new Error('Unsupported stereo buffer return shape from InlineDspEngine / synthesizeSoundfieldImpulse');
}

function processOffline(engine, inL, inR, opts) {
  assert.equal(typeof engine.processOffline, 'function', 'InlineDspEngine must expose processOffline()');
  const res = engine.processOffline(inL, inR, opts);
  assert.ok(res && res.left && res.right, 'processOffline must return { left, right, peakLinear, sampleRate }');
  return { outL: res.left, outR: res.right, peakLinear: res.peakLinear };
}

function setEqBand(engine, bandIndex, gainDb) {
  const gains = [0, 0, 0, 0, 0];
  gains[bandIndex] = gainDb;
  engine.setEqBands(gains);
}

function makeSineStereo(freqHz, durationSec, amplitude) {
  const n = Math.floor(SAMPLE_RATE * durationSec);
  const inL = new Float32Array(n);
  const inR = new Float32Array(n);
  const omega = (2 * Math.PI * freqHz) / SAMPLE_RATE;
  for (let i = 0; i < n; i++) {
    const s = amplitude * Math.sin(omega * i);
    inL[i] = s;
    inR[i] = s;
  }
  return { inL, inR };
}

function totalEnergy(chL, chR) {
  let e = 0;
  for (let i = 0; i < chL.length; i++) e += chL[i] * chL[i];
  for (let i = 0; i < chR.length; i++) e += chR[i] * chR[i];
  return e;
}

function isSinkSafeResult(res) {
  assert.ok(res && typeof res.allowed === 'boolean', `Expected { allowed: boolean } from validateOutputSinkForCapture, got ${JSON.stringify(res)}`);
  return res.allowed;
}

test('Hall vs Bypass Dirac impulse reverberation produces true-stereo tail and distinct IR modes', () => {
  const n = 72000; // 1.5s @ 48 kHz
  const inL = new Float32Array(n);
  const inR = new Float32Array(n);
  inL[0] = 1.0;
  inR[0] = 1.0;

  const tailStart = 7200;  // 150ms
  const tailEnd = 57600;   // 1200ms

  // Hall reverb active
  const hallEngine = new InlineDspEngine({
    sampleRate: SAMPLE_RATE,
    audioCtx: null,
  });
  hallEngine.setSoundfield('hall');
  const hallOut = processOffline(hallEngine, inL, inR);
  assertFiniteStereo(hallOut.outL, hallOut.outR);

  const hallRmsL = rms(hallOut.outL, tailStart, tailEnd);
  const hallRmsR = rms(hallOut.outR, tailStart, tailEnd);
  const hallDbL = toDb(hallRmsL);
  const hallDbR = toDb(hallRmsR);

  assert.ok(hallDbL > -80 && hallDbL < -45, `Expected Parseval Hall L tail RMS in (-80, -45) dBFS, got ${hallDbL.toFixed(2)} dBFS`);
  assert.ok(hallDbR > -80 && hallDbR < -45, `Expected Parseval Hall R tail RMS in (-80, -45) dBFS, got ${hallDbR.toFixed(2)} dBFS`);

  let maxStereoDiff = 0;
  for (let i = tailStart; i < tailEnd; i++) {
    const diff = Math.abs(hallOut.outL[i] - hallOut.outR[i]);
    if (diff > maxStereoDiff) maxStereoDiff = diff;
  }
  assert.ok(
    maxStereoDiff > 1e-4,
    `Expected true-stereo decorrelation (max |L - R| > 1e-4), got ${maxStereoDiff}`
  );

  // Bypass / soundfield 'off'
  const offEngine = new InlineDspEngine({
    sampleRate: SAMPLE_RATE,
    audioCtx: null,
  });
  offEngine.setSoundfield('off');
  const offOut = processOffline(offEngine, inL, inR);
  assertFiniteStereo(offOut.outL, offOut.outR);

  const offRmsL = rms(offOut.outL, tailStart, tailEnd);
  const offRmsR = rms(offOut.outR, tailStart, tailEnd);
  assert.equal(offRmsL, 0.0, `Expected Bypass L tail RMS strictly 0.0, got ${offRmsL}`);
  assert.equal(offRmsR, 0.0, `Expected Bypass R tail RMS strictly 0.0, got ${offRmsR}`);
  assert.equal(toDb(offRmsL), -Infinity);
  assert.equal(toDb(offRmsR), -Infinity);

  // All 6 active non-bypass Soundfield IRs exist, are finite, stereo, and ordered in tail energy ('live' aliases 'studio')
  const expectedModes = ['hall', 'opera', 'church', 'jazz', 'stadium', 'studio'];
  const modeIds = INLINE_SOUNDFIELD_MODES.map((m) => (typeof m === 'string' ? m : m.id));
  for (const mode of expectedModes) {
    assert.ok(modeIds.includes(mode), `INLINE_SOUNDFIELD_MODES must include '${mode}'`);
  }

  const irTailEnergies = {};
  const irSignatures = new Set();
  for (const mode of expectedModes) {
    const { outL: irL, outR: irR } = unwrapStereo(synthesizeSoundfieldImpulse(mode, SAMPLE_RATE));
    assertFiniteStereo(irL, irR);
    assert.ok(irL.length > SAMPLE_RATE * 0.15, `IR for '${mode}' is unexpectedly short (${irL.length} samples)`);
    irTailEnergies[mode] = totalEnergy(irL, irR);
    const sig = `${irL.length}:${irL[Math.min(1200, irL.length - 1)].toFixed(6)}:${irR[Math.min(2400, irR.length - 1)].toFixed(6)}`;
    assert.ok(!irSignatures.has(sig), `IR for '${mode}' must be distinct from other Soundfield modes`);
    irSignatures.add(sig);
  }

  assert.ok(
    irTailEnergies.church > irTailEnergies.hall,
    `Expected church (${irTailEnergies.church.toFixed(3)}) > hall (${irTailEnergies.hall.toFixed(3)}) tail energy`
  );
  assert.ok(
    irTailEnergies.hall > irTailEnergies.opera,
    `Expected hall (${irTailEnergies.hall.toFixed(3)}) > opera (${irTailEnergies.opera.toFixed(3)}) tail energy`
  );
  assert.ok(
    irTailEnergies.opera > irTailEnergies.jazz,
    `Expected opera (${irTailEnergies.opera.toFixed(3)}) > jazz (${irTailEnergies.jazz.toFixed(3)}) tail energy`
  );
  assert.ok(
    irTailEnergies.jazz > irTailEnergies.studio,
    `Expected jazz (${irTailEnergies.jazz.toFixed(3)}) > studio (${irTailEnergies.studio.toFixed(3)}) tail energy`
  );

  assert.equal(normalizeSoundfieldMode('live'), 'studio', "Legacy 'live' mode must normalize to 'studio'");
  assert.equal(normalizeSoundfieldMode('plate'), 'studio', "Legacy 'plate' mode must normalize to 'studio'");
  assert.equal(normalizeSoundfieldMode('direct'), 'off', "'direct' mode must normalize to 'off'");
});

test('5-band parametric EQ and DBFB deliver accurate flat, boost, and cut frequency response', () => {
  const testBands = [
    { freq: 30, band: 0, label: '30 Hz sub (60 Hz lowshelf passband)' },
    { freq: 910, band: 2, label: '910 Hz mid' },
    { freq: 16000, band: 4, label: '16 kHz air (12 kHz highshelf passband)' },
  ];
  const amplitude = 0.25;
  const durationSec = 0.25;
  const dryRms = amplitude / Math.SQRT2;
  const steadyStart = Math.floor(SAMPLE_RATE * 0.10);
  const steadyEnd = Math.floor(SAMPLE_RATE * durationSec);

  for (const { freq, band, label } of testBands) {
    const { inL, inR } = makeSineStereo(freq, durationSec, amplitude);

    // Flat EQ
    const flatEngine = new InlineDspEngine({ sampleRate: SAMPLE_RATE, audioCtx: null });
    flatEngine.setSoundfield('off');
    setEqBand(flatEngine, band, 0);
    const flatOut = processOffline(flatEngine, inL, inR);
    const flatRms = rms(flatOut.outL, steadyStart, steadyEnd);
    const flatErrDb = toDb(flatRms / dryRms);
    assert.ok(
      Math.abs(flatErrDb) <= 0.2,
      `Flat EQ error at ${label} expected within ±0.2 dB, got ${flatErrDb.toFixed(3)} dB`
    );

    // +9 dB boost
    const boostEngine = new InlineDspEngine({ sampleRate: SAMPLE_RATE, audioCtx: null });
    boostEngine.setSoundfield('off');
    setEqBand(boostEngine, band, 9);
    const boostOut = processOffline(boostEngine, inL, inR);
    const boostDeltaDb = toDb(rms(boostOut.outL, steadyStart, steadyEnd) / flatRms);
    assert.ok(
      boostDeltaDb > 6.0,
      `+9 dB boost at ${label} expected > +6 dB vs flat, got ${boostDeltaDb.toFixed(2)} dB`
    );

    // -9 dB cut
    const cutEngine = new InlineDspEngine({ sampleRate: SAMPLE_RATE, audioCtx: null });
    cutEngine.setSoundfield('off');
    setEqBand(cutEngine, band, -9);
    const cutOut = processOffline(cutEngine, inL, inR);
    const cutDeltaDb = toDb(rms(cutOut.outL, steadyStart, steadyEnd) / flatRms);
    assert.ok(
      cutDeltaDb < -6.0,
      `-9 dB cut at ${label} expected < -6 dB vs flat, got ${cutDeltaDb.toFixed(2)} dB`
    );
  }

  // DBFB sub boost at 60 Hz
  const { inL: subL, inR: subR } = makeSineStereo(60, durationSec, amplitude);
  const dbfbOffEngine = new InlineDspEngine({ sampleRate: SAMPLE_RATE, audioCtx: null });
  dbfbOffEngine.setSoundfield('off');
  const dbfbOffOut = processOffline(dbfbOffEngine, subL, subR);
  const dbfbOffRms = rms(dbfbOffOut.outL, steadyStart, steadyEnd);

  const dbfbOnEngine = new InlineDspEngine({ sampleRate: SAMPLE_RATE, audioCtx: null });
  dbfbOnEngine.setSoundfield('off');
  dbfbOnEngine.setDbfb(true);

  const dbfbOnOut = processOffline(dbfbOnEngine, subL, subR);
  const dbfbDeltaDb = toDb(rms(dbfbOnOut.outL, steadyStart, steadyEnd) / dbfbOffRms);
  assert.ok(
    dbfbDeltaDb > 3.0,
    `Expected DBFB to boost 60 Hz RMS by > +3 dB, got ${dbfbDeltaDb.toFixed(2)} dB`
  );
});

test('brickwall safety limiter clamps extreme +12 dB hot input <= 1.0 and A/B Dry bypass is unity transparent', () => {
  const n = 24000; // 0.5s @ 48 kHz
  const hotL = new Float32Array(n);
  const hotR = new Float32Array(n);
  const amp = 3.98; // ~ +12 dBFS

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const sub = Math.sin(2 * Math.PI * 52 * t) * Math.exp(-((i % 6000) / 4000));
    const spike = (i % 1200 === 0) ? (i % 2400 === 0 ? 1.0 : -1.0) : 0.0;
    hotL[i] = amp * (0.85 * sub + 0.5 * spike);
    hotR[i] = amp * (0.85 * sub - 0.5 * spike);
  }

  const hotEngine = new InlineDspEngine({
    sampleRate: SAMPLE_RATE,
    audioCtx: null,
  });
  hotEngine.setSoundfield('hall');
  const hotOut = processOffline(hotEngine, hotL, hotR);
  assertFiniteStereo(hotOut.outL, hotOut.outR);

  const peakL = peakAbs(hotOut.outL);
  const peakR = peakAbs(hotOut.outR);
  assert.ok(peakL <= 1.0, `Brickwall limiter L peak must be <= 1.0, got ${peakL}`);
  assert.ok(peakR <= 1.0, `Brickwall limiter R peak must be <= 1.0, got ${peakR}`);
  assert.ok(peakL > 0.7 && peakR > 0.7, `Hot limited signal should remain energetic (got L=${peakL.toFixed(3)}, R=${peakR.toFixed(3)})`);

  // A/B Dry unity bypass
  const dryEngine = new InlineDspEngine({
    sampleRate: SAMPLE_RATE,
    audioCtx: null,
  });
  dryEngine.setSoundfield('hall');
  setEqBand(dryEngine, 0, 9);
  setEqBand(dryEngine, 4, -9);
  dryEngine.setDbfb(true);
  dryEngine.setAbDry(true);

  const { inL: nomL, inR: nomR } = makeSineStereo(440, 0.1, 0.35);
  const dryOut = processOffline(dryEngine, nomL, nomR);
  assertFiniteStereo(dryOut.outL, dryOut.outR);

  let maxErrL = 0;
  let maxErrR = 0;
  for (let i = 0; i < nomL.length; i++) {
    maxErrL = Math.max(maxErrL, Math.abs(dryOut.outL[i] - nomL[i]));
    maxErrR = Math.max(maxErrR, Math.abs(dryOut.outR[i] - nomR[i]));
  }
  assert.ok(maxErrL < 1e-5, `A/B Dry L error must be < 1e-5, got ${maxErrL}`);
  assert.ok(maxErrR < 1e-5, `A/B Dry R error must be < 1e-5, got ${maxErrR}`);
});

test('hard feedback-loop interlock rejects virtual cable/empty sinks and selects physical DAC/speakers', () => {
  const captureLabel = 'CABLE Output (VB-Audio Virtual Cable)';

  const rejectedSinks = [
    { sinkId: 'cable-in', sinkLabel: 'CABLE Input (VB-Audio Virtual Cable)' },
    { sinkId: 'vb-cable', sinkLabel: 'VB-Audio Virtual Cable' },
    { sinkId: '', sinkLabel: '' },
  ];

  for (const s of rejectedSinks) {
    const res = validateOutputSinkForCapture({
      sinkId: s.sinkId,
      sinkLabel: s.sinkLabel,
      captureLabel,
      bridgeActive: true,
    });
    assert.equal(
      isSinkSafeResult(res),
      false,
      `Expected feedback interlock to REJECT sink '${s.sinkLabel || '(default empty)'}' during bridge capture`
    );
  }

  const acceptedSinks = [
    { sinkId: 'realtek-1', sinkLabel: 'Speakers (Realtek(R) Audio)' },
    { sinkId: 'usb-dac-1', sinkLabel: 'Headphones (USB DAC)' },
  ];

  for (const s of acceptedSinks) {
    const res = validateOutputSinkForCapture({
      sinkId: s.sinkId,
      sinkLabel: s.sinkLabel,
      captureLabel,
      bridgeActive: true,
    });
    assert.equal(
      isSinkSafeResult(res),
      true,
      `Expected feedback interlock to ACCEPT physical sink '${s.sinkLabel}'`
    );
  }

  // selectSafePhysicalOutputSink skips CABLE Input and selects physical speaker/DAC
  const mixedOutputs = [
    { deviceId: 'default', label: 'Default - CABLE Input (VB-Audio Virtual Cable)' },
    { deviceId: 'cable-in', label: 'CABLE Input (VB-Audio Virtual Cable)' },
    { deviceId: 'usb-dac', label: 'Headphones (USB DAC)' },
    { deviceId: 'realtek', label: 'Speakers (Realtek(R) Audio)' },
  ];
  const picked = selectSafePhysicalOutputSink(mixedOutputs, { captureLabel, bridgeActive: true });
  assert.equal(picked.safe, true, 'Expected selectSafePhysicalOutputSink to find a safe physical sink');
  const pickedLabel = picked.device?.label || picked.label || picked.sinkLabel || '';
  assert.ok(
    /Headphones \(USB DAC\)|Speakers \(Realtek\(R\) Audio\)/i.test(pickedLabel),
    `Expected physical speaker/DAC selection, got '${pickedLabel}'`
  );

  // Only virtual cable outputs available -> safe: false
  const virtualOnlyOutputs = [
    { deviceId: 'default', label: 'CABLE Input (VB-Audio Virtual Cable)' },
    { deviceId: 'vb-aux', label: 'VB-Audio Virtual Cable' },
  ];
  const blocked = selectSafePhysicalOutputSink(virtualOnlyOutputs, { captureLabel, bridgeActive: true });
  assert.equal(
    blocked.safe,
    false,
    'Expected { safe: false } when only virtual cable outputs exist'
  );
});

test('MasteringDspKernel at 96 kHz: 10-band ISO GEQ, 4-band PEQ, DBFB, M/S width, +18 dB true-peak limiter <= 0.978, and delay-matched A/B Dry bypass', () => {
  const SR = 96000;
  const BLOCK = 128;

  const runKernel = (kernel, inL, inR) => {
    const outL = new Float32Array(inL.length);
    const outR = new Float32Array(inR.length);
    for (let offset = 0; offset < inL.length; offset += BLOCK) {
      const end = Math.min(inL.length, offset + BLOCK);
      kernel.processBlock(
        inL.subarray(offset, end),
        inR.subarray(offset, end),
        outL.subarray(offset, end),
        outR.subarray(offset, end),
      );
    }
    assertFiniteStereo(outL, outR);
    return { outL, outR };
  };

  const makeSine96 = (freqHz, durationSec, ampL, ampR = ampL, phaseR = 0) => {
    const n = Math.floor(SR * durationSec);
    const inL = new Float32Array(n);
    const inR = new Float32Array(n);
    const w = (2 * Math.PI * freqHz) / SR;
    for (let i = 0; i < n; i++) {
      inL[i] = ampL * Math.sin(w * i);
      inR[i] = ampR * Math.sin(w * i + phaseR);
    }
    return { inL, inR };
  };

  // Latency & ceiling constants at 96 kHz
  const base = new MasteringDspKernel(SR);
  const lookahead = base.getLatencySamples();
  assert.equal(base.sampleRate, SR);
  assert.equal(lookahead, Math.round(SR * 0.0015)); // 144 samples @ 96 kHz
  assert.ok(base.ceilingLinear <= 0.978);

  // 1. 10-band ISO graphic EQ (flat, +9 dB boost, -9 dB cut)
  const durationSec = 0.25;
  const amp = 0.2;
  const dryRms = amp / Math.SQRT2;
  const steadyStart = Math.floor(SR * 0.08);
  const steadyEnd = Math.floor(SR * durationSec);

  for (const [bandIdx, freqHz] of [[1, 62.5], [5, 1000], [9, 16000]]) {
    const { inL, inR } = makeSine96(freqHz, durationSec, amp);

    const kFlat = new MasteringDspKernel(SR);
    kFlat.setGraphicEqBand(bandIdx, 0);
    const flatOut = runKernel(kFlat, inL, inR);
    const flatRms = rms(flatOut.outL, steadyStart, steadyEnd);
    assert.ok(Math.abs(toDb(flatRms / dryRms)) <= 0.2, `GEQ flat error at ${freqHz} Hz exceeded ±0.2 dB`);

    const kBoost = new MasteringDspKernel(SR);
    kBoost.setGraphicEqBand(bandIdx, 9);
    const boostOut = runKernel(kBoost, inL, inR);
    const boostDb = toDb(rms(boostOut.outL, steadyStart, steadyEnd) / flatRms);
    assert.ok(boostDb > 6.5, `GEQ +9 dB boost at ${freqHz} Hz expected > +6.5 dB, got ${boostDb.toFixed(2)} dB`);

    const kCut = new MasteringDspKernel(SR);
    kCut.setGraphicEqBand(bandIdx, -9);
    const cutOut = runKernel(kCut, inL, inR);
    const cutDb = toDb(rms(cutOut.outL, steadyStart, steadyEnd) / flatRms);
    assert.ok(cutDb < -6.5, `GEQ -9 dB cut at ${freqHz} Hz expected < -6.5 dB, got ${cutDb.toFixed(2)} dB`);
  }

  // 2. 4-band parametric EQ
  for (const [bandIdx, cfg, testFreq, expectedSign] of [
    [0, { type: 'lowshelf', freq: 80, gainDb: 8, q: 0.707 }, 40, 1],
    [1, { type: 'peaking', freq: 320, gainDb: 8, q: 1.0 }, 320, 1],
    [2, { type: 'peaking', freq: 2800, gainDb: -8, q: 1.0 }, 2800, -1],
    [3, { type: 'highshelf', freq: 10000, gainDb: 8, q: 0.707 }, 16000, 1],
  ]) {
    const { inL, inR } = makeSine96(testFreq, durationSec, amp);
    const kFlat = new MasteringDspKernel(SR);
    const flatRms = rms(runKernel(kFlat, inL, inR).outL, steadyStart, steadyEnd);

    const kPeq = new MasteringDspKernel(SR);
    kPeq.setParametricBand(bandIdx, cfg);
    const peqDb = toDb(rms(runKernel(kPeq, inL, inR).outL, steadyStart, steadyEnd) / flatRms);
    if (expectedSign > 0) {
      assert.ok(peqDb > 5.0, `PEQ band ${bandIdx} boost at ${testFreq} Hz expected > +5 dB, got ${peqDb.toFixed(2)} dB`);
    } else {
      assert.ok(peqDb < -5.0, `PEQ band ${bandIdx} cut at ${testFreq} Hz expected < -5 dB, got ${peqDb.toFixed(2)} dB`);
    }
  }

  // 3. DBFB punch at 96 kHz
  const { inL: subL, inR: subR } = makeSine96(62, durationSec, amp);
  const kDbfbOff = new MasteringDspKernel(SR);
  const dbfbOffRms = rms(runKernel(kDbfbOff, subL, subR).outL, steadyStart, steadyEnd);
  const kDbfbOn = new MasteringDspKernel(SR);
  kDbfbOn.setDbfb(true);
  const dbfbDb = toDb(rms(runKernel(kDbfbOn, subL, subR).outL, steadyStart, steadyEnd) / dbfbOffRms);
  assert.ok(dbfbDb > 3.0, `DBFB at 96 kHz expected > +3 dB boost at 62 Hz, got ${dbfbDb.toFixed(2)} dB`);

  // 4. M/S stereo width: 0.0 (mono collapse) vs 1.0 (unity) vs 1.8 (wide)
  const { inL: stL, inR: stR } = makeSine96(1000, 0.2, 0.25, 0.15, Math.PI * 0.5);
  const sideRms = (outL, outR, s, e) => {
    let sumSq = 0;
    for (let i = s; i < e; i++) {
      const d = 0.5 * (outL[i] - outR[i]);
      sumSq += d * d;
    }
    return Math.sqrt(sumSq / (e - s));
  };
  const kMono = new MasteringDspKernel(SR);
  kMono.setStereoWidth(0.0);
  const monoOut = runKernel(kMono, stL, stR);
  let maxMonoDiff = 0;
  for (let i = lookahead + 200; i < monoOut.outL.length; i++) {
    maxMonoDiff = Math.max(maxMonoDiff, Math.abs(monoOut.outL[i] - monoOut.outR[i]));
  }
  assert.ok(maxMonoDiff < 1e-5, `M/S width 0.0 must collapse to mono (< 1e-5), got ${maxMonoDiff}`);

  const kUnity = new MasteringDspKernel(SR);
  kUnity.setStereoWidth(1.0);
  const unityOut = runKernel(kUnity, stL, stR);
  const unitySide = sideRms(unityOut.outL, unityOut.outR, lookahead + 200, unityOut.outL.length);

  const kWide = new MasteringDspKernel(SR);
  kWide.setStereoWidth(1.8);
  const wideOut = runKernel(kWide, stL, stR);
  const wideSide = sideRms(wideOut.outL, wideOut.outR, lookahead + 200, wideOut.outL.length);
  const widthRatio = wideSide / unitySide;
  assert.ok(Math.abs(widthRatio - 1.8) < 0.05, `M/S width 1.8 expected ~1.8x side energy, got ${widthRatio.toFixed(3)}x`);

  // 5. True-peak lookahead brickwall limiter clamping +18 dB bursts strictly <= 0.978 with zero NaNs
  const burstLen = Math.floor(SR * 0.35);
  const hotL = new Float32Array(burstLen);
  const hotR = new Float32Array(burstLen);
  const plus18 = Math.pow(10, 18 / 20); // ~7.943
  for (let i = 0; i < burstLen; i++) {
    const t = i / SR;
    const burst = Math.sin(2 * Math.PI * 55 * t) * ((i % 9600) < 4800 ? 1.0 : 0.25);
    const isp = (i % 64 < 32) ? (i % 2 === 0 ? 1.0 : -0.95) : 0.0;
    hotL[i] = plus18 * (0.75 * burst + 0.35 * isp);
    hotR[i] = plus18 * (0.75 * burst - 0.35 * isp);
  }
  const kLim = new MasteringDspKernel(SR);
  kLim.setGraphicEqBand(1, 6);
  kLim.setDbfb(true);
  const limOut = runKernel(kLim, hotL, hotR);
  const limPeakL = peakAbs(limOut.outL);
  const limPeakR = peakAbs(limOut.outR);
  assert.ok(limPeakL <= 0.978 && limPeakR <= 0.978, `96 kHz limiter exceeded 0.978 ceiling: L=${limPeakL}, R=${limPeakR}`);
  assert.ok(limPeakL > 0.7 && limPeakR > 0.7, `96 kHz limited bursts should stay energetic: L=${limPeakL.toFixed(3)}, R=${limPeakR.toFixed(3)}`);

  // Hostile NaN / Infinity inputs are sanitized cleanly with zero NaNs emitted
  const kNan = new MasteringDspKernel(SR);
  const nanL = new Float32Array([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0.5]);
  const nanR = new Float32Array([Number.NEGATIVE_INFINITY, Number.NaN, 0.5, Number.POSITIVE_INFINITY]);
  runKernel(kNan, nanL, nanR);

  // 6. Delay-matched A/B Dry unity bypass after lookaheadSamples
  const { inL: dryInL, inR: dryInR } = makeSine96(440, 0.05, 0.4, 0.22, 0.9);
  const kDry = new MasteringDspKernel(SR);
  kDry.setGraphicEqBand(0, 12);
  kDry.setGraphicEqBand(9, -12);
  kDry.setParametricBand(1, { type: 'peaking', freq: 440, gainDb: 12, q: 1.0 });
  kDry.setDbfb(true);
  kDry.setDsee(true);
  kDry.setStereoWidth(1.8);
  kDry.setAbDry(true, { snap: true });
  const dryOut = runKernel(kDry, dryInL, dryInR);

  let maxDryErrL = 0;
  let maxDryErrR = 0;
  for (let i = lookahead; i < dryInL.length; i++) {
    maxDryErrL = Math.max(maxDryErrL, Math.abs(dryOut.outL[i] - dryInL[i - lookahead]));
    maxDryErrR = Math.max(maxDryErrR, Math.abs(dryOut.outR[i] - dryInR[i - lookahead]));
  }
  assert.ok(maxDryErrL < 1e-6, `96 kHz delay-matched A/B Dry L error >= 1e-6: ${maxDryErrL}`);
  assert.ok(maxDryErrR < 1e-6, `96 kHz delay-matched A/B Dry R error >= 1e-6: ${maxDryErrR}`);
});
