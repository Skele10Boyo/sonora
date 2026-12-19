// Pure, deterministic showcase audio generator and thumbnail warm-up policy.
// Separated from DOM/Canvas so both live thumbnail capture and Node unit tests share one source of truth.

export const THUMB_CANVAS_W = 896;
export const THUMB_CANVAS_H = 504; // True 16:9 prevents vertical clipping on tall Hi-Fi & avionics faceplates
export const THUMB_DISPLAY_W = 448;
export const THUMB_DISPLAY_H = 252;
export const THUMB_GL_W = 320;
export const THUMB_GL_H = 180;

const SCROLL_BUFFER_MODES = new Set(['spectrogram', 'rgbwave']);
const PERSISTENCE_MODES = new Set([
  'wave', 'waveform', 'ridge', 'crt', 'lufs', 'minimeters',
  'vectorscope', 'scope', 'chromatic', 'correlometer', 'tonnetz',
  'radar', 'chladni', 'silk', 'halo', 'polar', 'proq',
]);

/**
 * Returns how many warm-up frames and whether direct scroll-buffer seeding is needed
 * so a preset's thumbnail accurately reflects its full live appearance.
 */
export function getThumbnailWarmupPolicy(mode = '') {
  const m = String(mode || '');
  if (SCROLL_BUFFER_MODES.has(m)) {
    return { seedScrollBuffer: true, warmFrames: 4, dt: 0.033 };
  }
  if (m === 'ridge') {
    return { seedScrollBuffer: false, warmFrames: 26, dt: 0.045 };
  }
  if (PERSISTENCE_MODES.has(m)) {
    return { seedScrollBuffer: false, warmFrames: 16, dt: 0.038 };
  }
  return { seedScrollBuffer: false, warmFrames: 5, dt: 0.033 };
}

/**
 * Builds a rich, realistic, time-varying showcase telemetry frame for index `step` of `totalSteps`.
 * Populates every field read by Canvas 2D analyzers, Hi-Fi hardware decks, mastering suites, and WebGL shaders.
 */
export function buildShowcaseAudioFrame(step = 0, totalSteps = 1) {
  const phase = totalSteps > 1 ? (step / Math.max(1, totalSteps - 1)) : 0.5;
  const beat = Math.sin(phase * Math.PI * 6.0);
  const pulse = 0.5 + 0.5 * Math.sin(phase * Math.PI * 10.0 + 0.4);
  const swell = 0.5 + 0.5 * Math.cos(phase * Math.PI * 3.0);

  const nSpec = 1024;
  const specSmooth = new Float32Array(nSpec);
  const specFloat = new Float32Array(nSpec);
  const specPeaks = new Float32Array(nSpec);
  const specPreSmooth = new Float32Array(nSpec);
  const specMid = new Float32Array(nSpec);
  const specSide = new Float32Array(nSpec);
  const freqMain = new Uint8Array(nSpec);
  const freqL = new Uint8Array(nSpec);
  const freqR = new Uint8Array(nSpec);
  const freqPre = new Uint8Array(nSpec);
  const freqMid = new Uint8Array(nSpec);
  const freqSide = new Uint8Array(nSpec);
  const dbRaw = new Float32Array(nSpec);
  const floatDbMid = new Float32Array(nSpec);
  const floatDbSide = new Float32Array(nSpec);
  const frozenFreq = new Uint8Array(nSpec);
  const frozenFloat = new Float32Array(nSpec);
  const lufsHistory = new Float32Array(240);

  for (let i = 0; i < 240; i++) {
    lufsHistory[i] = -14.2 + 3.4 * Math.sin((i + step * 3) * 0.085) + 1.1 * Math.cos(i * 0.21);
  }

  // Musical harmonic centers (A2=110, E3=165, A3=220, C#4=277, E4=330, A4=440, C#5=554, E5=659)
  // so Chromatic Wheel, Tonnetz, and Spectrogram display clear musical chord structure.
  const kickCenter = 0.028 + 0.008 * Math.sin(phase * Math.PI * 4);
  const formCenter = 0.14 + 0.04 * Math.sin(phase * Math.PI * 5);
  const presCenter = 0.34 + 0.06 * Math.cos(phase * Math.PI * 4);

  for (let i = 0; i < nSpec; i++) {
    const u = i / (nSpec - 1);
    const kick = Math.exp(-Math.pow((u - kickCenter) / 0.026, 2)) * (0.72 + 0.24 * pulse);
    const warm = Math.exp(-Math.pow((u - formCenter) / 0.085, 2)) * (0.56 + 0.20 * swell);
    const presence = Math.exp(-Math.pow((u - presCenter) / 0.13, 2)) * (0.48 + 0.18 * (0.5 + 0.5 * beat));
    const sparkle = Math.exp(-Math.pow((u - 0.66) / 0.16, 2)) * (0.34 + 0.18 * pulse);
    const ripple = 0.055 * Math.sin(i * 0.37 + phase * 8.0) + 0.038 * Math.cos(i * 0.91 - phase * 6.0);

    // Subtle A-major chord peaks at exact FFT bins (sr=48000 -> binHz = 23.4375 Hz)
    const hz = i * (24000 / nSpec);
    let chordBoost = 0;
    if (hz > 90 && hz < 2200) {
      const midi = 69 + 12 * Math.log2(hz / 440);
      const nearest = Math.round(midi);
      const pc = ((nearest % 12) + 12) % 12; // A=9, C#=1, E=4
      if ((pc === 9 || pc === 1 || pc === 4) && Math.abs(midi - nearest) < 0.24) {
        chordBoost = 0.26;
      }
    }

    const v = Math.max(0.03, Math.min(0.97, 0.10 * (1 - u * 0.68) + kick + warm + presence + sparkle + chordBoost + ripple));
    const pk = Math.min(1.0, v + 0.08 + 0.04 * Math.sin(i * 0.5 + phase * 4));
    const midV = v * (0.86 + 0.10 * Math.cos(u * 4.0 + phase * 2));
    // Give multi-band correlometer genuine positive & occasional wide-stereo contrast
    const sideRatio = u < 0.02 ? 0.12 : (0.28 + 0.42 * Math.sin(u * Math.PI * 2.2 + phase * 2.0) * Math.sin(u * Math.PI * 2.2 + phase * 2.0));
    const side = Math.min(0.95, v * sideRatio);

    specSmooth[i] = v;
    specFloat[i] = Math.min(1, v * 1.04);
    specPeaks[i] = pk;
    specPreSmooth[i] = v * 0.85;
    specMid[i] = midV;
    specSide[i] = side;
    freqMain[i] = Math.min(255, (v * 255) | 0);
    freqL[i] = Math.min(255, (v * (0.94 + 0.06 * Math.sin(i * 0.2 + phase * 5)) * 255) | 0);
    freqR[i] = Math.min(255, (v * (0.90 + 0.08 * Math.cos(i * 0.25 - phase * 4)) * 255) | 0);
    freqPre[i] = Math.min(255, (v * 0.85 * 255) | 0);
    freqMid[i] = Math.min(255, (midV * 255) | 0);
    freqSide[i] = Math.min(255, (side * 255) | 0);
    dbRaw[i] = -78 + v * 72;
    floatDbMid[i] = -68 + midV * 58;
    floatDbSide[i] = -74 + side * 56;
    frozenFreq[i] = freqMain[i];
    frozenFloat[i] = v;
  }

  const timeL = new Float32Array(2048);
  const timeR = new Float32Array(2048);
  const ampMod = 0.54 + 0.36 * pulse;
  const phOff = phase * Math.PI * 3.5;
  for (let i = 0; i < 2048; i++) {
    const a = (i / 2048) * Math.PI * 2 * 5 + phOff;
    const env = 0.72 + 0.28 * Math.sin((i / 2048) * Math.PI * 2 + phase * 4);
    timeL[i] = Math.max(-1, Math.min(1, ampMod * env * (0.58 * Math.sin(a) + 0.28 * Math.sin(a * 2.5 + 0.4) + 0.14 * Math.cos(a * 6.0))));
    timeR[i] = Math.max(-1, Math.min(1, ampMod * env * (0.54 * Math.sin(a + 0.72) + 0.27 * Math.cos(a * 2.5 - 0.3) + 0.15 * Math.sin(a * 5.0))));
  }

  const sootheFreqs = new Float32Array([320, 2400, 6800]);
  const sootheReduction = new Float32Array([-1.2, -2.4, -1.6]);

  const bass = Math.min(0.95, 0.44 + 0.44 * pulse);
  const mid = Math.min(0.92, 0.38 + 0.34 * swell);
  const high = Math.min(0.88, 0.28 + 0.32 * (0.5 + 0.5 * beat));

  return {
    _isTuned: true,
    specSmooth,
    specFloat,
    specPeaks,
    specPre: specPreSmooth,
    specPreSmooth,
    specMid,
    specSide,
    freqMain,
    freqL,
    freqR,
    freqPre,
    freqMid,
    freqSide,
    dbRaw,
    floatDbMid,
    floatDbSide,
    frozenFreq,
    frozenFloat,
    timeL,
    timeR,
    rmsL: 0.28 + 0.22 * pulse,
    rmsR: 0.26 + 0.20 * swell,
    rmsLin: 0.28 + 0.20 * pulse,
    dbL: -8.2 + 4.4 * pulse,
    dbR: -8.8 + 4.2 * swell,
    dbPeakL: -2.6 + 1.8 * pulse,
    dbPeakR: -3.1 + 1.8 * swell,
    peakHoldL: -1.1,
    peakHoldR: -1.5,
    truePeak: -0.8,
    lufs: -12.4 + 2.2 * pulse,
    lufsM: -11.4 + 2.0 * pulse,
    lufsS: -12.1,
    lufsI: -12.6,
    lra: 6.4,
    plr: 9.8,
    psr: 8.2,
    crest: 10.6,
    corr: 0.72 + 0.14 * Math.sin(phase * Math.PI * 2),
    lrBalance: 0.04 * Math.sin(phase * Math.PI * 3),
    bass,
    mid,
    high,
    bpm: 124,
    pitch: { freq: 440, name: 'A', octave: '4', cents: -3, midi: 69, label: 'A4' },
    peakBin: { freq: 440, name: 'A', octave: '4', cents: -3, midi: 69, label: 'A4', bin: 19, val: 0.88 },
    msActive: true,
    preActive: true,
    frozenActive: false,
    lufsHistory,
    lufsHistHead: 180,
    lufsHistLen: 180,
    dbfb: true,
    dsee: true,
    soundfield: 'concert-hall',
    sfMix: 0.38,
    roomSize: 0.62,
    tapeDrive: 0.24,
    delayMix: 0.16,
    limiterCeiling: -1.0,
    gainReduction: -1.8,
    sootheDepth: 0.32,
    sootheFreqs,
    sootheReduction,
    eqSoloBand: -1,
    eqAutoGain: true,
    eqAdaptiveQ: false,
    surfPitch: false,
    workletActive: false,
    sampleRate: 48000,
    pitchHz: 440,
    pitchCents: -3,
    pitchMidi: 69,
    pitchNote: 'A4',
    pitchActive: true,
  };
}
