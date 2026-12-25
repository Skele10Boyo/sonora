import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MONORAIL_SPEC,
  MONORAIL_SKY_FRAGMENT_SHADER,
  MONORAIL_CABIN_WINDOW_FRAGMENT_SHADER,
  HEADLAMP_CONE_FRAGMENT_SHADER,
  STATION_BOARD_SPECTRUM_FRAGMENT_SHADER,
  WET_PLATFORM_FRAGMENT_SHADER,
  evalViaductCurve,
  evalTrackPoint,
  computeMonorailTrainKinematics,
  computeMonorailAudioDrive,
  updateMonorailSpectrumBands,
  computeMonorailCameraPose,
} from '../app/renderer/cinema-metro-monorail.js';
import { PRESETS, WORLD_3D_PRESETS } from '../app/renderer/presets.js';

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Monorail Corridor enforces ZERO ghosting/feedback smear buffers and ZERO blocky BoxGeometry primitives', () => {
  const src = read('app/renderer/cinema-metro-monorail.js');
  const rebuildsSrc = read('app/renderer/cinema-scenes-rebuilds.js');

  assert.doesNotMatch(
    rebuildsSrc,
    /export function buildMetroMonorailScene/,
    'Legacy inline buildMetroMonorailScene must be deleted from cinema-scenes-rebuilds.js'
  );
  assert.match(
    rebuildsSrc,
    /export\s*\{[\s\S]*buildMetroMonorailScene[\s\S]*\}\s*from\s*['"]\.\/cinema-metro-monorail\.js['"]/,
    'cinema-scenes-rebuilds.js must re-export buildMetroMonorailScene from cinema-metro-monorail.js'
  );

  const codeOnly = src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');

  const banned = [
    /preserveDrawingBuffer/,
    /AfterimagePass/i,
    /afterimage/i,
    /feedbackRT/i,
    /accumRT/i,
    /trailRT/i,
    /prevFrame/i,
    /autoClearColor\s*=\s*false/,
    /autoClear\s*=\s*false/,
    /BoxGeometry/,
  ];
  for (const re of banned) {
    assert.doesNotMatch(
      codeOnly,
      re,
      `cinema-metro-monorail.js must never contain ghosting/feedback buffers or blocky BoxGeometry: ${re}`
    );
  }

  assert.equal(MONORAIL_SPEC.hasFeedbackBuffer, false);
  assert.equal(MONORAIL_SPEC.usesMotionTrailSmear, false);
  assert.equal(MONORAIL_SPEC.inboundCarCount, 5);
  assert.equal(MONORAIL_SPEC.viaductLedSegments, 48);
  assert.equal(MONORAIL_SPEC.canopyLedSegments, 32);
});

test('Monorail Corridor metadata tracks archived cull tier, ARCHIVE badge, and physicalScaleTier 2', () => {
  const all = [...PRESETS, ...WORLD_3D_PRESETS];
  const preset = all.find((p) => p.id === 'cin3d-metro-monorail');
  assert.ok(preset, 'cin3d-metro-monorail must exist in catalog');
  assert.equal(preset.tier, 'archive');
  assert.equal(preset.engineBadge, 'CLASSIC 2D');
  assert.equal(preset.physicalScaleTier, 2);
  assert.equal(preset.cinemaMode, 'metro-monorail');
});

test('All 5 Monorail GLSL ES 1.00 shaders are free of isnan/isinf and inverted smoothstep', () => {
  const shaders = [
    ['Sky', MONORAIL_SKY_FRAGMENT_SHADER],
    ['CabinWindow', MONORAIL_CABIN_WINDOW_FRAGMENT_SHADER],
    ['HeadlampCone', HEADLAMP_CONE_FRAGMENT_SHADER],
    ['StationBoardSpectrum', STATION_BOARD_SPECTRUM_FRAGMENT_SHADER],
    ['WetPlatform', WET_PLATFORM_FRAGMENT_SHADER],
  ];

  for (const [name, glsl] of shaders) {
    assert.match(glsl, /precision highp float;/, `${name} shader must declare highp precision`);
    assert.doesNotMatch(glsl, /\bisnan\s*\(/, `${name} shader must not call WebGL2-only isnan() in GLSL ES 1.00`);
    assert.doesNotMatch(glsl, /\bisinf\s*\(/, `${name} shader must not call WebGL2-only isinf() in GLSL ES 1.00`);

    const matches = [...glsl.matchAll(/smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g)];
    for (const m of matches) {
      const lo = Number(m[1]);
      const hi = Number(m[2]);
      assert.ok(lo < hi, `${name} shader contains inverted smoothstep(${lo}, ${hi}, ...)`);
    }
  }
});

test('5-car inbound monorail train glides smoothly forward along curved straddle-beam across t = 0.0s, 0.25s, 0.50s', () => {
  assert.equal(MONORAIL_SPEC.initialTime, 0.0, 'Monorail initialTime must be 0.0s so literal t = 0.0, 0.25, 0.50 frame heroically');
  const k0 = computeMonorailTrainKinematics(0.0, 0, 1);
  const k1 = computeMonorailTrainKinematics(0.25, 0, 1);
  const k2 = computeMonorailTrainKinematics(0.50, 0, 1);

  assert.ok(k1.s > k0.s && k2.s > k1.s, 'Inbound lead car must advance monotonically along +s');
  assert.ok(Math.abs((k1.s - k0.s) - MONORAIL_SPEC.inboundCruiseSpeed * 0.25) < 1e-6);
  assert.ok(Math.abs((k2.s - k1.s) - MONORAIL_SPEC.inboundCruiseSpeed * 0.25) < 1e-6);
  assert.ok(k0.s > -20 && k2.s < -6, `Hero lead cab (${k0.s.toFixed(2)}..${k2.s.toFixed(2)}) must be framed in foreground`);

  // Verify 5-car articulation spacing and curve tangent alignment
  for (let c = 1; c < MONORAIL_SPEC.inboundCarCount; c++) {
    const prev = computeMonorailTrainKinematics(0.25, c - 1, 1);
    const curr = computeMonorailTrainKinematics(0.25, c, 1);
    assert.ok(Math.abs((prev.s - curr.s) - MONORAIL_SPEC.carSpacing) < 1e-6, 'Adjacent cars must maintain exact articulated spacing');
    const worldDist = Math.hypot(prev.x - curr.x, prev.z - curr.z);
    assert.ok(worldDist > 9.3 && worldDist < 10.1, `World inter-car distance (${worldDist}) must stay physically coupled`);
  }

  // Verify opposite-track outbound express train recedes smoothly toward -s past station
  const out0 = computeMonorailTrainKinematics(0.0, 0, -1);
  const out1 = computeMonorailTrainKinematics(0.25, 0, -1);
  assert.ok(out1.s < out0.s, 'Outbound express train must recede smoothly along -s');
  assert.ok(out0.s <= -20 && out1.s >= -35, `Outbound tail cab (${out0.s.toFixed(2)}..${out1.s.toFixed(2)}) must glide beside station`);
  assert.equal(out0.trackOffset, MONORAIL_SPEC.trackOffset);

  // Verify curve frame orthonormality
  const frame = evalViaductCurve(-25.0);
  const pt = evalTrackPoint(-25.0, MONORAIL_SPEC.trackOffset, 1.5);
  assert.ok(Math.abs(Math.hypot(frame.tx, frame.tz) - 1.0) < 1e-6);
  assert.ok(Math.abs(frame.tx * frame.nx + frame.tz * frame.nz) < 1e-6);
  assert.equal(pt.y, 1.5);
});

test('Demo Tone (energy 0.75) produces unmistakable delta over silent idle across viaduct bass ribs, canopy mid/treble bars & mist', () => {
  const silent = computeMonorailAudioDrive({
    energy: 0,
    subBass: 0,
    bass: 0,
    mid: 0,
    high: 0,
    incandescence: 0.18,
    spectralFlux: 0,
    idleBlend: 1.0,
  }, 0);

  const demoTone = computeMonorailAudioDrive({
    energy: 0.75,
    subBass: 0.78,
    bass: 0.75,
    mid: 0.62,
    high: 0.52,
    incandescence: 0.80,
    spectralFlux: 0.48,
    idleBlend: 0.0,
  }, 0);

  assert.ok(silent.bassPulse < 0.05, `Silent bassPulse (${silent.bassPulse}) must remain serene`);
  assert.ok(demoTone.bassPulse - silent.bassPulse >= 0.70, 'Demo Tone must drive warm amber-crimson viaduct bass ribs');
  assert.ok(demoTone.midCascade - silent.midCascade >= 0.60, 'Demo Tone must drive cyan-white station canopy mid/treble cascade');
  assert.ok(demoTone.mistGlow - silent.mistGlow >= 0.65, 'Sub-bass must swell atmospheric city mist luminance');
  assert.ok(demoTone.headlampBoost - silent.headlampBoost >= 0.60, 'Sub-bass & energy must boost headlamp volumetric scatter');
  assert.ok(demoTone.sparkFlash - silent.sparkFlash >= 0.50, 'Musical transients must trigger power-rail contact glints');

  const silentVia = new Float32Array(MONORAIL_SPEC.viaductLedSegments).fill(0.11);
  const silentCan = new Float32Array(MONORAIL_SPEC.canopyLedSegments).fill(0.12);
  const activeVia = new Float32Array(MONORAIL_SPEC.viaductLedSegments).fill(0.11);
  const activeCan = new Float32Array(MONORAIL_SPEC.canopyLedSegments).fill(0.12);
  const demoSpec = new Float32Array(128);
  for (let i = 0; i < 128; i++) demoSpec[i] = Math.max(0.18, 0.82 * Math.exp(-i / 52));

  let sStats;
  let aStats;
  for (let step = 0; step < 30; step++) {
    sStats = updateMonorailSpectrumBands({
      viaductBuf: silentVia,
      canopyBuf: silentCan,
      audioData: null,
      ballistics: { energy: 0, subBass: 0, bass: 0, mid: 0, high: 0, idleBlend: 1.0 },
      dt: 1 / 60,
      simTime: 3.35 + step * (1 / 60),
    });
    aStats = updateMonorailSpectrumBands({
      viaductBuf: activeVia,
      canopyBuf: activeCan,
      audioData: { specSmooth: demoSpec },
      ballistics: { energy: 0.75, subBass: 0.78, bass: 0.75, mid: 0.62, high: 0.52, idleBlend: 0.0 },
      dt: 1 / 60,
      simTime: 3.35 + step * (1 / 60),
    });
  }

  assert.ok(aStats.viaductMean - sStats.viaductMean >= 0.42, `Active viaduct LEDs (${aStats.viaductMean.toFixed(3)}) must clearly exceed silent (${sStats.viaductMean.toFixed(3)})`);
  assert.ok(aStats.canopyMean - sStats.canopyMean >= 0.36, `Active canopy LEDs (${aStats.canopyMean.toFixed(3)}) must clearly exceed silent (${sStats.canopyMean.toFixed(3)})`);
});

test('4:3 to 32:9 camera framing stays bounded and unobstructed under orbit drag', () => {
  const pose43 = computeMonorailCameraPose(0, 0, 3.35, 4 / 3);
  const pose169 = computeMonorailCameraPose(0, 0, 3.35, 16 / 9);
  const pose329 = computeMonorailCameraPose(0, 0, 3.35, 32 / 9);
  const extreme = computeMonorailCameraPose(99, -99, 3.35, 32 / 9);

  assert.ok(pose43.camZ > pose169.camZ && pose169.camZ > pose329.camZ, '4:3 must pull gently back while 32:9 draws slightly closer with locked vFov');
  for (const p of [pose43, pose169, pose329, extreme]) {
    assert.ok(Number.isFinite(p.camX) && Number.isFinite(p.camY) && Number.isFinite(p.camZ));
    assert.ok(p.camX >= -2.5 && p.camX <= 11.5);
    assert.ok(p.camY >= 1.9 && p.camY <= 8.6);
    assert.ok(p.camZ >= 11.5 && p.camZ <= 19.2);
  }
});
