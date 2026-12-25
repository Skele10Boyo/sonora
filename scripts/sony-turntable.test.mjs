import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SONY_DECK_LAYOUT,
  computeTurntableTonearmAngle,
  solveTrackNormFromWorldPoint,
  computePlatterTargetOmega,
  computeSonyDeckCameraFraming,
} from '../app/renderer/cinema-sony-turntable.js';

import {
  computeTurntableTonearmAngle as reexportedTonearmAngle,
} from '../app/renderer/cinema-scenes-rebuilds.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('Sony PS-X75 tonearm kinematics: exact geometric stylus arc stays locked on vinyl grooves and clear of center label', () => {
  const { vinylRadius, labelRadius } = SONY_DECK_LAYOUT;

  const parked = computeTurntableTonearmAngle(-0.22);
  const outer = computeTurntableTonearmAngle(0.0);
  const mid = computeTurntableTonearmAngle(0.5);
  const inner = computeTurntableTonearmAngle(1.0);
  const overClamped = computeTurntableTonearmAngle(9.9);
  const underClamped = computeTurntableTonearmAngle(-9.9);
  const nanSafe = computeTurntableTonearmAngle(Number.NaN);

  // Parked rests outside the LP rim on the armrest cradle
  assert.equal(parked.isOnRecord, false);
  assert.equal(parked.trackIndex, 0);
  assert.ok(parked.stylusRadius > vinylRadius + 0.5, `Parked stylus radius (${parked.stylusRadius}) should clear LP rim (${vinylRadius})`);

  // Playable arc is strictly monotonic and stays inside vinyl outer rim and outside center paper label
  assert.equal(outer.isOnRecord, true);
  assert.equal(mid.isOnRecord, true);
  assert.equal(inner.isOnRecord, true);

  assert.ok(parked.angleRad < outer.angleRad && outer.angleRad < mid.angleRad && mid.angleRad < inner.angleRad);
  assert.ok(outer.stylusRadius < vinylRadius && outer.stylusRadius > 3.1, `Outer groove radius (${outer.stylusRadius}) should sit near lead-in`);
  assert.ok(mid.stylusRadius < outer.stylusRadius && mid.stylusRadius > inner.stylusRadius);
  assert.ok(inner.stylusRadius > labelRadius + 0.15, `Inner run-out groove (${inner.stylusRadius}) must stay outside center label (${labelRadius})`);
  assert.ok(inner.stylusRadius < 1.55, `Inner run-out groove (${inner.stylusRadius}) should reach inner deadwax`);

  assert.ok(inner.trackIndex > outer.trackIndex);
  assert.equal(overClamped.normTrackPos, 1.0);
  assert.equal(underClamped.normTrackPos, -0.22);
  assert.ok(Number.isFinite(nanSafe.angleRad) && Number.isFinite(nanSafe.stylusRadius));

  // Verify re-export contract from cinema-scenes-rebuilds.js
  assert.equal(reexportedTonearmAngle, computeTurntableTonearmAngle);
});

test('Sony PS-X75 inverse tonearm drag solver accurately recovers track position from world XZ stylus points', () => {
  const samples = [-0.22, -0.1, 0.0, 0.15, 0.35, 0.62, 0.85, 1.0];
  for (const expected of samples) {
    const fwd = computeTurntableTonearmAngle(expected);
    const recovered = solveTrackNormFromWorldPoint(fwd.stylusWorldX, fwd.stylusWorldZ);
    assert.ok(
      Math.abs(recovered - expected) < 1e-4,
      `Round-trip tonearm drag solver mismatch at ${expected}: got ${recovered}`,
    );
  }
});

test('Sony PS-X75 direct-drive platter angular velocity handles 33 1/3 RPM, 45 RPM, quartz lock, pitch fader, and stop', () => {
  const omegaStopped = computePlatterTargetOmega({ isPlaying: false, speedRpm: 33.3333 });
  assert.equal(omegaStopped, 0);

  const omega33 = computePlatterTargetOmega({ isPlaying: true, speedRpm: 33.3333, quartzLock: true, pitchPercent: 6 });
  const expected33 = (33.3333 * Math.PI * 2) / 60;
  assert.ok(Math.abs(omega33 - expected33) < 1e-5, 'Quartz lock must lock platter speed to exact 33 1/3 RPM ignoring pitch slider');

  const omega45 = computePlatterTargetOmega({ isPlaying: true, speedRpm: 45, quartzLock: true });
  const expected45 = (45 * Math.PI * 2) / 60;
  assert.ok(Math.abs(omega45 - expected45) < 1e-5);
  assert.ok(omega45 > omega33 * 1.3);

  const omegaPitchPlus = computePlatterTargetOmega({ isPlaying: true, speedRpm: 33.3333, quartzLock: false, pitchPercent: 8 });
  const omegaPitchMinus = computePlatterTargetOmega({ isPlaying: true, speedRpm: 33.3333, quartzLock: false, pitchPercent: -8 });
  assert.ok(omegaPitchPlus > omega33 * 1.075 && omegaPitchPlus < omega33 * 1.085);
  assert.ok(omegaPitchMinus < omega33 * 0.925 && omegaPitchMinus > omega33 * 0.915);
});

test('Sony PS-X75 camera framing adapts cleanly across narrow mobile, 4:3, 16:9, 21:9, and 32:9 aspects', () => {
  const aspects = [
    { name: 'narrow-400x720', aspect: 400 / 720 },
    { name: 'mobile-390x844', aspect: 390 / 844 },
    { name: '4:3', aspect: 4 / 3 },
    { name: '16:9', aspect: 16 / 9 },
    { name: '21:9', aspect: 21 / 9 },
    { name: '32:9', aspect: 32 / 9 },
  ];

  const results = {};
  for (const entry of aspects) {
    const frame = computeSonyDeckCameraFraming(entry.aspect, { vFovDeg: 34 });
    results[entry.name] = frame;
    assert.ok(Number.isFinite(frame.posX) && Number.isFinite(frame.posY) && Number.isFinite(frame.posZ));
    assert.ok(Number.isFinite(frame.lookX) && Number.isFinite(frame.lookY) && Number.isFinite(frame.lookZ));
    assert.ok(frame.posY > 4.0, `${entry.name} camera should remain elevated above the platter`);
    assert.ok(frame.distance >= 12.8 && frame.distance <= 38.0, `${entry.name} distance ${frame.distance} out of bounds`);
  }

  // Narrow portrait viewports must pull camera back further than 16:9 so the entire deck fits without clipping
  assert.ok(results['mobile-390x844'].distance > results['16:9'].distance + 6.0);
  assert.ok(results['narrow-400x720'].distance > results['4:3'].distance + 4.0);
});

test('Sony PS-X75 anti-cheat structural invariants: UV-locked 1024px vinyl label, PMREM studio reflections, PBR materials, zero detached DOM overlays', () => {
  const src = fs.readFileSync(path.join(ROOT, 'app/renderer/cinema-sony-turntable.js'), 'utf8');

  // Must use dedicated studio softbox PMREMGenerator reflections & MeshPhysicalMaterial
  assert.match(src, /PMREMGenerator/, 'Must generate studio softbox HDR environment via PMREMGenerator');
  assert.match(src, /MeshPhysicalMaterial/, 'Must use MeshPhysicalMaterial for authentic brushed aluminum, vinyl & chrome');

  // Must bake 1024x1024 UV-locked vinyl + center label maps directly onto rotating 3D disc
  assert.match(src, /const SIZE = 1024;[\s\S]*?makeCanvasTex\(SIZE,\s*SIZE/, 'Center vinyl label + grooves must be baked at 1024x1024');
  assert.match(src, /drawSonyLogo/, 'Must draw authentic Clarendon slab-serif SONY vector wordmark on plinth silkscreen');
  assert.match(src, /library\.brushedMetal/, 'Must consume procedural brushed-metal PBR maps from procedural-pbr.js');

  // Anti-cheat: zero detached DOM overlays or HTML elements for the vinyl center label
  assert.doesNotMatch(src, /createElement\(['"](div|span|p|label)['"]\)/, 'Must never create DOM elements for record labels');
  assert.doesNotMatch(src, /innerHTML|appendChild/, 'Must never attach DOM overlays inside turntable scene');

  // Must expose interactive pointer drag handlers and deck telemetry
  assert.match(src, /onPointerDown\(/);
  assert.match(src, /onPointerMove\(/);
  assert.match(src, /onPointerUp\(/);
  assert.match(src, /getSceneMetrics\(/);
});
