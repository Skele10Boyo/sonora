import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  THUMB_CANVAS_W,
  THUMB_CANVAS_H,
  THUMB_DISPLAY_W,
  THUMB_DISPLAY_H,
  THUMB_GL_W,
  THUMB_GL_H,
  getThumbnailWarmupPolicy,
  buildShowcaseAudioFrame,
} from '../app/renderer/thumb-policy.js';
import {
  SCENE_PLATE_FILES,
  hasScenePlateKey,
} from '../app/renderer/scene-plates.js';

test('thumbnail dimensions maintain exact 16:9 aspect ratios without vertical clipping', () => {
  assert.equal(THUMB_CANVAS_W * 9, THUMB_CANVAS_H * 16);
  assert.equal(THUMB_DISPLAY_W * 9, THUMB_DISPLAY_H * 16);
  assert.equal(THUMB_GL_W * 9, THUMB_GL_H * 16);
  assert.ok(THUMB_CANVAS_W >= 640, 'capture width should be high enough for legible hardware bezels');
});

test('scroll-buffer modes trigger direct horizontal history seeding', () => {
  for (const mode of ['spectrogram', 'rgbwave']) {
    const policy = getThumbnailWarmupPolicy(mode);
    assert.equal(policy.seedScrollBuffer, true, `${mode} should seed full scroll history`);
    assert.ok(policy.warmFrames >= 2);
  }
});

test('persistence modes run extended warm-up passes while hardware decks stay lightweight', () => {
  const ridge = getThumbnailWarmupPolicy('ridge');
  const vec = getThumbnailWarmupPolicy('vectorscope');
  const tonnetz = getThumbnailWarmupPolicy('tonnetz');
  const deck = getThumbnailWarmupPolicy('hw-ta-e2000');

  assert.equal(ridge.seedScrollBuffer, false);
  assert.ok(ridge.warmFrames >= 20, 'ridge plot needs stacked history rows');
  assert.ok(vec.warmFrames >= 12, 'vectorscope needs phosphor trail accumulation');
  assert.ok(tonnetz.warmFrames >= 12);
  assert.ok(deck.warmFrames >= 3 && deck.warmFrames <= 8);
});

test('buildShowcaseAudioFrame emits finite, non-silent, stereo-varied telemetry', () => {
  const f0 = buildShowcaseAudioFrame(0, 24);
  const f1 = buildShowcaseAudioFrame(9, 24);

  assert.equal(f0.specSmooth.length, 1024);
  assert.equal(f0.timeL.length, 2048);
  assert.equal(f0.timeR.length, 2048);
  assert.equal(f0.floatDbMid.length, 1024);
  assert.equal(f0.floatDbSide.length, 1024);

  let maxSpec = 0;
  let maxSide = 0;
  for (let i = 0; i < f0.specSmooth.length; i++) {
    assert.ok(Number.isFinite(f0.specSmooth[i]));
    assert.ok(Number.isFinite(f0.floatDbMid[i]));
    assert.ok(Number.isFinite(f0.floatDbSide[i]));
    if (f0.specSmooth[i] > maxSpec) maxSpec = f0.specSmooth[i];
    if (f0.specSide[i] > maxSide) maxSide = f0.specSide[i];
  }
  assert.ok(maxSpec > 0.7, 'spectrum should have strong musical peaks');
  assert.ok(maxSide > 0.15, 'side channel should carry stereo width for correlometer/vectorscope');

  // Time-varying frames should not be identical
  assert.notEqual(f0.bass, f1.bass);
  assert.notEqual(f0.timeL[100], f1.timeL[100]);

  // Verify A4=440Hz harmonic bin (index ~19 at 48kHz / 2048) has elevated amplitude
  const bin440 = Math.round(440 / (24000 / 1024));
  assert.ok(f0.specSmooth[bin440] > 0.5, 'A4 harmonic bin should be energized for chromatic/tonnetz views');
});

test('high-resolution scene plate registry maps all flagship worlds to real high-res files', () => {
  const expectedKeys = [
    'solardome',
    'treehouse',
    'mansion',
    'hokusai3d',
    'ukiyo-great-wave',
    'prism',
    'ryokan',
    'dyson3d',
    'qcos-dyson',
    'organhall3d',
    'icecavern3d',
    'stealthhangar3d',
  ];
  const platesDir = path.resolve(import.meta.dirname, '../app/renderer/plates');
  for (const key of expectedKeys) {
    assert.equal(hasScenePlateKey(key), true, `expected scene plate key "${key}"`);
    const filename = SCENE_PLATE_FILES[key];
    const fullPath = path.join(platesDir, filename);
    assert.ok(fs.existsSync(fullPath), `expected plate file on disk: ${fullPath}`);
    const stat = fs.statSync(fullPath);
    assert.ok(stat.size > 100_000, `plate "${filename}" should be high-resolution (>100KB), got ${stat.size}`);
  }
  assert.equal(hasScenePlateKey('nonexistent-preset'), false);
});
